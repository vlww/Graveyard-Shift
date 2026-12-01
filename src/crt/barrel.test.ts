import { describe, expect, it } from "vitest";
import fc from "fast-check";
import {
  barrel,
  BOOT_DURATION,
  bootLightLevel,
  cornerMask,
  GLASS_CORNER_RADIUS,
  GLASS_CORNER_SOFT,
  insideTube,
  powerOnCurve,
  scanlineFade,
} from "./barrel";

const unit = fc.double({ min: 0, max: 1, noNaN: true });

describe("barrel", () => {
  it("keeps the centre fixed", () => {
    expect(barrel(0.5, 0.5)).toEqual([0.5, 0.5]);
  });

  it("pushes all four corners outside [0,1]^2 (rounded tube corners)", () => {
    for (const [u, v] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) {
      expect(insideTube(barrel(u, v))).toBe(false);
    }
  });

  it("keeps edge midpoints on the picture edge and the inner area inside", () => {
    expect(barrel(0, 0.5)[0]).toBeCloseTo(0, 12);
    expect(barrel(0.5, 1)[1]).toBeCloseTo(1, 12);
    expect(insideTube(barrel(0.1, 0.1))).toBe(true);
  });

  it("is finite and never pulls a point toward the centre", () => {
    fc.assert(
      fc.property(unit, unit, (u, v) => {
        const [x, y] = barrel(u, v);
        expect(Number.isFinite(x) && Number.isFinite(y)).toBe(true);
        expect(Math.abs(x - 0.5)).toBeGreaterThanOrEqual(Math.abs(u - 0.5) - 1e-12);
        expect(Math.abs(y - 0.5)).toBeGreaterThanOrEqual(Math.abs(v - 0.5) - 1e-12);
      }),
    );
  });
});

describe("powerOnCurve", () => {
  it("starts as a thin, extra-bright line", () => {
    const c = powerOnCurve(0);
    expect(c.halfHeight).toBeLessThan(0.01);
    expect(c.boost).toBeGreaterThan(2);
    expect(c.white).toBe(1);
    expect(c.done).toBe(false);
  });

  it("shows the full picture at nominal brightness from 1.4 s on", () => {
    for (const t of [BOOT_DURATION, 2, 100, Number.NaN, Infinity]) {
      const c = powerOnCurve(t);
      expect(c).toEqual({ halfHeight: 0.56, boost: 1, white: 0, done: true });
    }
  });

  it("expands monotonically and dims monotonically while booting", () => {
    fc.assert(
      fc.property(
        fc.double({ min: 0, max: BOOT_DURATION, noNaN: true }),
        fc.double({ min: 0, max: BOOT_DURATION, noNaN: true }),
        (a, b) => {
          const [t0, t1] = a <= b ? [a, b] : [b, a];
          const c0 = powerOnCurve(t0);
          const c1 = powerOnCurve(t1);
          expect(c1.halfHeight).toBeGreaterThanOrEqual(c0.halfHeight);
          expect(c1.boost).toBeLessThanOrEqual(c0.boost);
          expect(c1.halfHeight).toBeLessThanOrEqual(0.56);
          expect(c1.boost).toBeGreaterThanOrEqual(1);
        },
      ),
    );
  });

  it("treats negative time as the start of the reveal", () => {
    expect(powerOnCurve(-3)).toEqual(powerOnCurve(0));
  });
});

describe("bootLightLevel", () => {
  it("starts near 0, is 1 once the picture is complete, and handles bad input", () => {
    expect(bootLightLevel(0)).toBeLessThan(0.05);
    expect(bootLightLevel(BOOT_DURATION)).toBe(1);
    expect(bootLightLevel(Number.NaN)).toBe(1);
    expect(bootLightLevel(-1)).toBe(bootLightLevel(0));
  });
  it("is non-decreasing and within [0, 1] over the reveal", () => {
    let prev = 0;
    for (let i = 0; i <= 200; i++) {
      const v = bootLightLevel((i / 200) * BOOT_DURATION * 1.2);
      expect(v).toBeGreaterThanOrEqual(prev);
      expect(v).toBeLessThanOrEqual(1);
      prev = v;
    }
  });
});
describe("scanlineFade", () => {
  it("is full when lines are resolved and zero when a pixel spans a line", () => {
    expect(scanlineFade(0.1)).toBe(1);
    expect(scanlineFade(1)).toBe(0);
    expect(scanlineFade(Number.NaN)).toBe(0);
    expect(scanlineFade(0.6)).toBeGreaterThan(0);
    expect(scanlineFade(0.6)).toBeLessThan(1);
  });
});

describe("cornerMask", () => {
  it("is 1 at the centre and just inside edge midpoints, 0 at the corners", () => {
    expect(cornerMask(0.5, 0.5)).toBe(1);
    expect(cornerMask(2 / 320, 0.5)).toBe(1);
    expect(cornerMask(0.5, 1 - 2 / 240)).toBe(1);
    for (const [u, v] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) {
      expect(cornerMask(u, v)).toBe(0);
      expect(cornerMask(u, v, GLASS_CORNER_RADIUS, GLASS_CORNER_SOFT)).toBe(0);
    }
  });

  it("stays within [0,1] everywhere", () => {
    fc.assert(
      fc.property(unit, unit, (u, v) => {
        const m = cornerMask(u, v);
        expect(m).toBeGreaterThanOrEqual(0);
        expect(m).toBeLessThanOrEqual(1);
      }),
    );
  });
});
