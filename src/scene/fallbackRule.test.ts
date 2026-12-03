import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { PHONE_SHORT_SIDE, SMALL_HEIGHT, SMALL_WIDTH, shouldShowFallback } from "./fallbackRule";

const dimArb = fc.oneof(
  fc.integer({ min: 0, max: 4000 }),
  fc.integer({ min: -4000, max: -1 }),
  fc.constantFrom(NaN, Infinity, -Infinity, 0),
  fc.double({ min: 1, max: 4000, noNaN: true }),
);

describe("shouldShowFallback", () => {
  // Feature: graveyard-shift, Property 55: The fallback rule matches its thresholds
  // **Validates: Requirements 57.11, 57.12**
  it("Property 55: matches its thresholds", () => {
    fc.assert(
      fc.property(fc.boolean(), dimArb, dimArb, fc.boolean(), (webgl, width, height, coarsePointer) => {
        const got = shouldShowFallback({ webgl, width, height, coarsePointer });
        if (!webgl) return got === "webgl";
        const w = Number.isFinite(width) && width > 0 ? width : Infinity;
        const h = Number.isFinite(height) && height > 0 ? height : Infinity;
        const small =
          w < SMALL_WIDTH || h < SMALL_HEIGHT || (coarsePointer && Math.min(w, h) < PHONE_SHORT_SIDE);
        return got === (small ? "small" : "none");
      }),
      { numRuns: 300 },
    );
  });

  it("desktop 1280x800 with a fine pointer shows nothing", () => {
    expect(shouldShowFallback({ webgl: true, width: 1280, height: 800, coarsePointer: false })).toBe("none");
  });
  it("a 390x844 phone is small", () => {
    expect(shouldShowFallback({ webgl: true, width: 390, height: 844, coarsePointer: true })).toBe("small");
  });
  it("a 1024x768 tablet with a coarse pointer plays", () => {
    expect(shouldShowFallback({ webgl: true, width: 1024, height: 768, coarsePointer: true })).toBe("none");
  });
  it("no WebGL wins at any size", () => {
    expect(shouldShowFallback({ webgl: false, width: 1920, height: 1080, coarsePointer: false })).toBe("webgl");
    expect(shouldShowFallback({ webgl: false, width: 390, height: 844, coarsePointer: true })).toBe("webgl");
  });
  it("unreadable dimensions never block", () => {
    expect(shouldShowFallback({ webgl: true, width: NaN, height: 0, coarsePointer: false })).toBe("none");
  });
});
