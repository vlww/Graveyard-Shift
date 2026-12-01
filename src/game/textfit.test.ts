// Unit + property tests for fitText (task 7.9).
//
// fitText depends only on the abstract TextMeasurer, so we drive it with a fake
// whose width is linear in size: measureWidth(text) = text.length * sizePx * k.
// That makes the "largest fitting size" analytically predictable, so we can
// assert exact results without a canvas. See design "Text-fitting helper".

import { describe, it, expect } from "vitest";
import fc from "fast-check";

import { fitText, type TextMeasurer } from "./textfit";

/**
 * A deterministic fake measurer: width = text.length * currentSizePx * k.
 * It records the last font string so tests can assert the chosen size is left
 * applied on return.
 */
function makeFakeMeasurer(k: number): TextMeasurer & {
  lastFont: string;
  currentSize: number;
} {
  const m = {
    lastFont: "",
    currentSize: 0,
    setFont(font: string): void {
      m.lastFont = font;
      // Font is "<size>px <family>"; parse the leading integer.
      m.currentSize = parseInt(font, 10);
    },
    measureWidth(text: string): number {
      return text.length * m.currentSize * k;
    },
  };
  return m;
}

describe("fitText — unit (Validates: Requirements 16.1)", () => {
  it("returns the maximal integer size <= startPx whose width <= maxWidth", () => {
    const k = 0.6;
    const text = "GRAVEYARD"; // length 9
    const startPx = 100;
    const maxWidth = 200;
    const m = makeFakeMeasurer(k);

    const size = fitText(m, text, maxWidth, "Creepster", startPx);

    // width(size) = 9 * size * 0.6 = 5.4*size <= 200  =>  size <= 37.03
    // Largest integer size <= startPx satisfying that is 37.
    expect(size).toBe(37);
    // Result width never exceeds maxWidth.
    expect(text.length * size * k).toBeLessThanOrEqual(maxWidth);
    // One pixel larger would overflow.
    expect(text.length * (size + 1) * k).toBeGreaterThan(maxWidth);
  });

  it("returns startPx when the text already fits at the start size", () => {
    const m = makeFakeMeasurer(0.1);
    // width = 4 * 20 * 0.1 = 8 <= 1000, fits immediately.
    const size = fitText(m, "SHIFT".slice(0, 4), 1000, "Creepster", 20);
    expect(size).toBe(20);
  });

  it("floors at 1 when nothing fits", () => {
    const m = makeFakeMeasurer(1000);
    // Even at size 1, width = length * 1 * 1000 is far over any small maxWidth.
    const size = fitText(m, "WIDE", 5, "Creepster", 48);
    expect(size).toBe(1);
  });

  it("leaves the measurer's font set to the chosen size on return", () => {
    const m = makeFakeMeasurer(0.6);
    const size = fitText(m, "GRAVEYARD", 200, "Creepster", 100);
    expect(m.lastFont).toBe(`${size}px Creepster`);
    expect(m.currentSize).toBe(size);
  });

  it("leaves the font set to 1px when it floors at 1", () => {
    const m = makeFakeMeasurer(1000);
    const size = fitText(m, "WIDE", 5, "Creepster", 48);
    expect(size).toBe(1);
    expect(m.lastFont).toBe("1px Creepster");
  });

  it("floors a fractional startPx before counting down", () => {
    const m = makeFakeMeasurer(0.0001);
    // Fits immediately; Math.floor(42.9) = 42 is the start size.
    const size = fitText(m, "AB", 1000, "Creepster", 42.9);
    expect(size).toBe(42);
  });
});

describe("fitText — property (Validates: Requirements 16.1)", () => {
  const measurerArb = fc.record({
    k: fc.double({ min: 0.01, max: 5, noNaN: true }),
    textLen: fc.integer({ min: 1, max: 20 }),
    maxWidth: fc.double({ min: 1, max: 2000, noNaN: true }),
    startPx: fc.integer({ min: 1, max: 300 }),
  });

  it("the result never measures wider than maxWidth, and is maximal", () => {
    fc.assert(
      fc.property(measurerArb, ({ k, textLen, maxWidth, startPx }) => {
        const text = "x".repeat(textLen);
        const m = makeFakeMeasurer(k);
        const size = fitText(m, text, maxWidth, "F", startPx);

        // Bounds: 1 <= size <= startPx.
        expect(size).toBeGreaterThanOrEqual(1);
        expect(size).toBeLessThanOrEqual(startPx);

        const widthAt = (px: number) => textLen * px * k;

        // Either the chosen size fits, or it is the floor value 1 (nothing fit).
        if (size > 1) {
          expect(widthAt(size)).toBeLessThanOrEqual(maxWidth);
          // Maximal: any larger size up to startPx would overflow.
          if (size < startPx) {
            expect(widthAt(size + 1)).toBeGreaterThan(maxWidth);
          }
        } else {
          // size === 1: either 1 genuinely fits, or nothing down to 2 fit.
          const startFloor = Math.floor(startPx);
          if (startFloor >= 2) {
            expect(widthAt(2)).toBeGreaterThan(maxWidth);
          }
        }

        // Font left set to the chosen size.
        expect(m.lastFont).toBe(`${size}px F`);
      }),
      { numRuns: 500 },
    );
  });
});
