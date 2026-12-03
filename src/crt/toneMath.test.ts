import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { KNEE, KNEE_CEILING, softKnee, softKneeScale } from "./toneMath";
const junk = fc.constantFrom(Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY);
describe("softKnee", () => {
  it("is identity up to 0.8 and rolls off below 1.25 above it", () => {
    expect(KNEE).toBe(0.8);
    expect(KNEE_CEILING).toBe(1.25);
    expect(softKnee(0.5)).toBe(0.5);
    expect(softKnee(KNEE)).toBe(KNEE);
    expect(softKnee(1)).toBeGreaterThan(KNEE);
    expect(softKnee(1)).toBeLessThan(1);
    expect(softKnee(100)).toBeLessThan(KNEE_CEILING);
    expect(softKnee(Number.NaN)).toBe(0);
    expect(softKnee(-1)).toBe(0);
    expect(softKneeScale(0.3)).toBe(1);
    expect(softKneeScale(2)).toBeCloseTo(softKnee(2) / 2);
  });
  // Feature: graveyard-shift, Property 15: Soft knee is identity below the knee, monotone, bounded, finite
  // **Validates: Requirements 27.17, 27.18**
  it("Property 15: identity <= knee, monotone, < ceiling, finite; scale in (0, 1]", () => {
    const value = fc.oneof(
      fc.double({ min: 0, max: KNEE, noNaN: true }),
      fc.double({ min: KNEE, max: 10, noNaN: true }),
      fc.double({ min: -10, max: 1e6, noNaN: true }),
      junk,
    );
    fc.assert(
      fc.property(value, value, (a, b) => {
        const ka = softKnee(a);
        expect(Number.isFinite(ka)).toBe(true);
        expect(ka).toBeGreaterThanOrEqual(0);
        expect(ka).toBeLessThan(KNEE_CEILING);
        // softKnee maps -0 to +0; compare by value so a -0 input is not a ±0 mismatch.
        if (Number.isFinite(a) && a >= 0 && a <= KNEE) expect(ka === a).toBe(true);
        if (Number.isFinite(a) && Number.isFinite(b) && a >= 0 && b >= a) {
          expect(softKnee(b)).toBeGreaterThanOrEqual(ka);
        }
        if (Number.isFinite(a) && a > 0) expect(ka).toBeLessThanOrEqual(a);
        const s = softKneeScale(a);
        expect(Number.isFinite(s)).toBe(true);
        expect(s).toBeGreaterThan(0);
        expect(s).toBeLessThanOrEqual(1);
      }),
      { numRuns: 300 },
    );
  });
});
