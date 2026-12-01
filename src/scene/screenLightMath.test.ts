import { describe, expect, it } from "vitest";
import fc from "fast-check";

import {
  FLICKER_GAP_MAX,
  FLICKER_GAP_MIN,
  FlickerMode,
  createMarqueeFlicker,
  screenIntensity,
  smoothFactor,
  smoothToward,
} from "./screenLightMath";

const anyNumber = fc.oneof(
  fc.double({ noNaN: false }),
  fc.constantFrom(Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY),
);
const frameDt = fc.double({ min: 1e-6, max: 0.05, noNaN: true });

describe("screenIntensity", () => {
  it("matches I = (0.35 + luminance*5.5) * power * bootLight", () => {
    expect(screenIntensity(0, 1, 1)).toBeCloseTo(0.35);
    expect(screenIntensity(1, 1, 1)).toBeCloseTo(5.85);
    expect(screenIntensity(0.2, 0.5, 1)).toBeCloseTo((0.35 + 1.1) * 0.5);
    expect(screenIntensity(0.5, 1, 0)).toBe(0);
  });

  it("turns NaN inputs into a finite, non-negative value", () => {
    expect(screenIntensity(Number.NaN, 1, 1)).toBeCloseTo(0.35);
    expect(screenIntensity(0.5, Number.NaN, 1)).toBe(0);
    fc.assert(
      fc.property(anyNumber, anyNumber, anyNumber, (l, p, b) => {
        const i = screenIntensity(l, p, b);
        return Number.isFinite(i) && i >= 0 && i <= 5.85 + 1e-9;
      }),
    );
  });
});

describe("smoothing", () => {
  it("uses k = min(1, dt*10)", () => {
    expect(smoothFactor(0.016)).toBeCloseTo(0.16);
    expect(smoothFactor(0.5)).toBe(1);
    expect(smoothFactor(Number.NaN)).toBe(0);
    expect(smoothFactor(-1)).toBe(0);
  });

  it("converges toward the target and stays finite for any dt in (0, 0.05]", () => {
    fc.assert(
      fc.property(
        fc.double({ min: 0, max: 10, noNaN: true }),
        fc.double({ min: 0, max: 10, noNaN: true }),
        fc.array(frameDt, { minLength: 1, maxLength: 400 }),
        (start, target, dts) => {
          let cur = start;
          let prevGap = Math.abs(target - start);
          for (const dt of dts) {
            cur = smoothToward(cur, target, smoothFactor(dt));
            const gap = Math.abs(target - cur);
            if (!Number.isFinite(cur) || gap > prevGap + 1e-12) return false;
            prevGap = gap;
          }
          return true;
        },
      ),
    );
    // About 2 s at 60 fps closes the gap almost completely.
    let cur = 0;
    for (let i = 0; i < 120; i++) cur = smoothToward(cur, 4, smoothFactor(1 / 60));
    expect(cur).toBeCloseTo(4, 3);
  });

  it("never produces a non-finite value from NaN inputs", () => {
    fc.assert(
      fc.property(anyNumber, anyNumber, anyNumber, (c, t, k) => Number.isFinite(smoothToward(c, t, k))),
    );
  });
});

describe("marquee flicker", () => {
  it("stays within [0.15, 1] and keeps the steady gap within 2-9 s", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 0xffffffff }),
        fc.array(frameDt, { minLength: 200, maxLength: 2000 }),
        (seed, dts) => {
          const f = createMarqueeFlicker(seed);
          let t = 0;
          let steadySince = 0;
          let prevMode: FlickerMode = f.mode;
          for (const dt of dts) {
            const v = f.step(dt);
            t += dt;
            if (!(v >= 0.15 && v <= 1)) return false;
            if (f.gap < FLICKER_GAP_MIN || f.gap > FLICKER_GAP_MAX) return false;
            if (prevMode !== FlickerMode.Steady && f.mode === FlickerMode.Steady) steadySince = t;
            if (prevMode === FlickerMode.Steady && f.mode === FlickerMode.Low) {
              // Observed at frame granularity: allow one frame either side.
              const gap = t - steadySince;
              if (gap < FLICKER_GAP_MIN - 0.05 || gap > FLICKER_GAP_MAX + 0.05) return false;
            }
            prevMode = f.mode;
          }
          return true;
        },
      ),
      { numRuns: 60 },
    );
  });

  it("drops to 15-50% at least once within 9 s and recovers to full", () => {
    const f = createMarqueeFlicker(1234);
    let minSeen = 1;
    let t = 0;
    for (; t < 9.1; t += 1 / 60) minSeen = Math.min(minSeen, f.step(1 / 60));
    expect(minSeen).toBeGreaterThanOrEqual(0.15);
    expect(minSeen).toBeLessThanOrEqual(0.5);
    for (let i = 0; i < 60 && f.mode !== FlickerMode.Steady; i++) f.step(1 / 60);
    expect(f.factor).toBe(1);
  });

  it("ignores NaN and negative dt", () => {
    const f = createMarqueeFlicker(7);
    const timer = f.timer;
    expect(f.step(Number.NaN)).toBe(1);
    expect(f.step(-3)).toBe(1);
    expect(f.timer).toBe(timer);
  });
});
