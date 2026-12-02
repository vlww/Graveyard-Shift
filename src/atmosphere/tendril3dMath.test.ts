import { describe, expect, it } from "vitest";
import fc from "fast-check";

import { TENDRIL_REACH, TENDRIL_TUBES } from "./config";
import { footprintDistance, swayOffset, tipScale, tubeDrawCount, tubeGrowth, tubeRadius } from "./tendril3dMath";

const unit = fc.double({ min: 0, max: 1, noNaN: true });
const anyNum = fc.oneof(fc.double(), fc.constantFrom(NaN, Infinity, -Infinity, 0, 1));
const start = fc.double({ min: 0, max: 0.6, noNaN: true });
const span = fc.double({ min: 0.01, max: 0.6, noNaN: true });
const share = fc.double({ min: 0, max: 1, noNaN: true });

describe("tubeGrowth", () => {
  it("is 0 at creep 0 and full at creep 1 for ordinary tubes", () => {
    for (const t of TENDRIL_TUBES.tubes) {
      expect(tubeGrowth(0, 1, t.start, t.span, 0.6)).toBe(0);
      if (t.start + t.span <= 1) expect(tubeGrowth(1, 0, t.start, t.span)).toBe(1);
    }
  });

  it("reaches only its reach share without the last life", () => {
    expect(tubeGrowth(1, 0, 0.05, 0.45, 0.6)).toBeCloseTo(0.6, 12);
    expect(tubeGrowth(1, 1, 0.05, 0.45, 0.6)).toBe(1);
  });

  // Growth in [0, 1], 0 at creep 0, monotone in creep and in lastLife.
  // **Validates: Requirements 33.2, 33.5**
  it("property: in [0, 1], 0 at creep 0, non-decreasing in creep and lastLife", () => {
    fc.assert(
      fc.property(unit, unit, unit, unit, start, span, share, (c1, c2, l1, l2, s, w, r) => {
        const [lo, hi] = c1 <= c2 ? [c1, c2] : [c2, c1];
        const [llo, lhi] = l1 <= l2 ? [l1, l2] : [l2, l1];
        const a = tubeGrowth(lo, llo, s, w, r);
        const b = tubeGrowth(hi, llo, s, w, r);
        const c = tubeGrowth(lo, lhi, s, w, r);
        return a >= 0 && b <= 1 && a <= b && a <= c && tubeGrowth(0, l1, s, w, r) === 0;
      }),
      { numRuns: 200 },
    );
  });

  it("property: finite in [0, 1] for any input", () => {
    fc.assert(
      fc.property(anyNum, anyNum, anyNum, anyNum, anyNum, (c, l, s, w, r) => {
        const g = tubeGrowth(c, l, s, w, r);
        return Number.isFinite(g) && g >= 0 && g <= 1;
      }),
      { numRuns: 200 },
    );
  });
});

describe("tubeDrawCount", () => {
  it("is 0 at 0 and the full index count at 1", () => {
    expect(tubeDrawCount(0, 100, 8)).toBe(0);
    expect(tubeDrawCount(1, 100, 8)).toBe(100 * 8 * 6);
    expect(tubeDrawCount(0.001, 100, 8)).toBe(8 * 6);
  });

  // Draw-range index count: multiple of 6, in bounds, monotone.
  // **Validates: Requirements 33.2**
  it("property: multiple of 6, within [0, total], non-decreasing in fraction", () => {
    fc.assert(
      fc.property(anyNum, unit, fc.integer({ min: 1, max: 400 }), fc.integer({ min: 3, max: 16 }), (f, g, tub, rad) => {
        const n = tubeDrawCount(f, tub, rad);
        const total = tub * rad * 6;
        const ok = Number.isInteger(n) && n % 6 === 0 && n >= 0 && n <= total;
        const [lo, hi] = [Math.min(g, Number.isFinite(f) ? Math.min(1, Math.max(0, f)) : 0), Math.max(g, Number.isFinite(f) ? Math.min(1, Math.max(0, f)) : 0)];
        return ok && tubeDrawCount(lo, tub, rad) <= tubeDrawCount(hi, tub, rad);
      }),
      { numRuns: 200 },
    );
  });
});

describe("tubeRadius and tipScale", () => {
  it("tapers from ~1.8 cm at the base to ~0.2 cm at the tip", () => {
    expect(tubeRadius(0, 1.5, 0.7)).toBeCloseTo(TENDRIL_REACH.tubeRadiusStart, 9);
    expect(tubeRadius(1, 1.5, 0.7)).toBeCloseTo(TENDRIL_REACH.tubeRadiusEnd, 9);
    expect(tubeRadius(0.5, 1.5, 0.7)).toBeLessThan(TENDRIL_REACH.tubeRadiusStart);
  });

  it("tip scale is 1 behind the tip and 0 at and beyond it", () => {
    expect(tipScale(0, 1)).toBe(1);
    expect(tipScale(1, 1)).toBe(0);
    expect(tipScale(1.2, 1)).toBe(0);
    expect(tipScale(0.96, 1)).toBeGreaterThan(0);
    expect(tipScale(0.96, 1)).toBeLessThan(1);
  });
});

describe("swayOffset", () => {
  it("is 0 at the anchored base", () => {
    const o = swayOffset(0, 1, 12.3, 0.4, { x: 1, y: 1, z: 1 });
    expect(Math.hypot(o.x, o.y, o.z)).toBe(0);
  });

  // Sway bend never exceeds 1 cm and never pushes down.
  // **Validates: Requirements 33.4**
  it("property: |offset| <= tubeSway (<= 0.01 m), y >= 0, finite for any input", () => {
    const out = { x: 0, y: 0, z: 0 };
    fc.assert(
      fc.property(anyNum, anyNum, anyNum, anyNum, (s, g, t, p) => {
        swayOffset(s, g, t, p, out);
        const len = Math.hypot(out.x, out.y, out.z);
        return (
          Number.isFinite(len) && len <= TENDRIL_REACH.tubeSway + 1e-12 && TENDRIL_REACH.tubeSway <= 0.01 && out.y >= 0
        );
      }),
      { numRuns: 300 },
    );
  });
});

describe("footprintDistance", () => {
  it("is 0 inside a cabinet and the gap outside, respecting yaw", () => {
    expect(footprintDistance(0, 0, { x: 0, z: 0, yaw: 0 })).toBe(0);
    expect(footprintDistance(0.44, 0, { x: 0, z: 0, yaw: 0 })).toBeCloseTo(0.1, 12);
    expect(footprintDistance(0, 0.31, { x: 0, z: 0, yaw: 0 })).toBeCloseTo(0.1, 12);
    // Yawed 90 deg: the front (+z local) faces +x world.
    expect(footprintDistance(0.31, 0, { x: 0, z: 0, yaw: Math.PI / 2 })).toBeCloseTo(0.1, 9);
  });
});
