import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { averageScreenColor, srgbToLinear } from "./screenColor";

const N = 48; // 8x6 sample buffer

/** Build an RGBA buffer from a list of [r,g,b] pixels (alpha 255). */
function frame(pixels: ReadonlyArray<readonly [number, number, number]>): Uint8ClampedArray {
  const out = new Uint8ClampedArray(pixels.length * 4);
  pixels.forEach(([r, g, b], i) => {
    out[i * 4] = r;
    out[i * 4 + 1] = g;
    out[i * 4 + 2] = b;
    out[i * 4 + 3] = 255;
  });
  return out;
}
const uniform = (r: number, g: number, b: number) =>
  frame(Array.from({ length: N }, () => [r, g, b] as const));

describe("srgbToLinear", () => {
  it("maps the endpoints and a mid value through the sRGB EOTF", () => {
    expect(srgbToLinear(0)).toBe(0);
    expect(srgbToLinear(255)).toBeCloseTo(1, 6);
    // 128/255 = 0.50196 -> 0.21586 (0.2140 is the value for exactly 0.5)
    expect(srgbToLinear(128)).toBeCloseTo(0.21586, 4);
    // linear segment below 0.04045
    expect(srgbToLinear(10)).toBeCloseTo(10 / 255 / 12.92, 6);
  });
});

describe("averageScreenColor", () => {
  it("pure red frame -> color (1,0,0), luminance 0.2126", () => {
    const s = averageScreenColor(uniform(255, 0, 0));
    expect(s.color.r).toBeCloseTo(1, 6);
    expect(s.color.g).toBe(0);
    expect(s.color.b).toBe(0);
    expect(s.luminance).toBeCloseTo(0.2126, 4);
  });

  it("uniform grey -> neutral color (1,1,1)", () => {
    const s = averageScreenColor(uniform(100, 100, 100));
    expect(s.color.r).toBeCloseTo(1, 6);
    expect(s.color.g).toBeCloseTo(1, 6);
    expect(s.color.b).toBeCloseTo(1, 6);
    expect(s.luminance).toBeCloseTo(srgbToLinear(100), 5);
  });

  it("mixed pixels average in linear space before normalizing", () => {
    // Half orange (255,128,0), half black: avg = (0.5, 0.5*0.21586, 0)
    const px = Array.from({ length: N }, (_, i) =>
      i % 2 === 0 ? ([255, 128, 0] as const) : ([0, 0, 0] as const),
    );
    const s = averageScreenColor(frame(px));
    expect(s.color.r).toBeCloseTo(1, 6);
    expect(s.color.g).toBeCloseTo(0.21586, 4);
    expect(s.color.b).toBe(0);
    expect(s.luminance).toBeCloseTo(0.2126 * 0.5 + 0.7152 * 0.5 * 0.21586, 4);
  });

  it("all-black frame -> neutral white color, luminance 0, no NaN", () => {
    const s = averageScreenColor(uniform(0, 0, 0));
    expect(s.color).toEqual({ r: 1, g: 1, b: 1 });
    expect(s.luminance).toBe(0);
  });

  it("writes into and returns the provided output object", () => {
    const out = { color: { r: 0, g: 0, b: 0 }, luminance: 0 };
    const color = out.color;
    expect(averageScreenColor(uniform(0, 255, 0), out)).toBe(out);
    expect(out.color).toBe(color);
    expect(out.color.g).toBeCloseTo(1, 6);
  });

  it("property: outputs finite, max channel 1, luminance in [0,1]", () => {
    const px = fc.tuple(
      fc.integer({ min: 0, max: 255 }),
      fc.integer({ min: 0, max: 255 }),
      fc.integer({ min: 0, max: 255 }),
    );
    fc.assert(
      fc.property(fc.array(px, { minLength: N, maxLength: N }), (pixels) => {
        const s = averageScreenColor(frame(pixels));
        const { r, g, b } = s.color;
        for (const v of [r, g, b, s.luminance]) expect(Number.isFinite(v)).toBe(true);
        for (const v of [r, g, b]) {
          expect(v).toBeGreaterThanOrEqual(0);
          expect(v).toBeLessThanOrEqual(1 + 1e-12);
        }
        expect(Math.max(r, g, b)).toBeCloseTo(1, 9);
        expect(s.luminance).toBeGreaterThanOrEqual(0);
        expect(s.luminance).toBeLessThanOrEqual(1);
      }),
    );
  });
});
