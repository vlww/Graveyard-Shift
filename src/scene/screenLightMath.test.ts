import { describe, expect, it } from "vitest";
import fc from "fast-check";

import {
  FLICKER_GAP_MAX,
  FLICKER_GAP_MIN,
  FlickerMode,
  PULSE_DURATION,
  createMarqueeFlicker,
  pulseFactor,
  pulseIntensityScale,
  tintToward,
  tintTowardTwo,
  PULSE_COLOR_MIX,
  PULSE_WHITE_MIX,
  PULSE_WHITE_HEX,
  PULSE_COLOR_HEX,
  PULSE_INTENSITY_GAIN,
  EDGE_GAIN,
  edgeIntensity,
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

describe("Room_Pulse math", () => {
  const RED = { r: 1, g: 0.0423, b: 0.0232 };

  it("starts at 1, is 0 at 0.25 s, and scales intensity by up to 15%", () => {
    expect(pulseFactor(PULSE_DURATION)).toBe(1);
    expect(pulseFactor(PULSE_DURATION / 2)).toBeCloseTo(0.25);
    expect(pulseFactor(0)).toBe(0);
    expect(pulseFactor(Number.NaN)).toBe(0);
    expect(pulseIntensityScale(1)).toBeCloseTo(1.15);
    expect(pulseIntensityScale(0)).toBe(1);
  });

  it("tints 25% of the way toward red at mix 0.25", () => {
    const out = { r: 0, g: 0, b: 0 };
    tintToward({ r: 0.2, g: 0.6, b: 1 }, RED, 0.25, out);
    expect(out.r).toBeCloseTo(0.2 + 0.8 * 0.25);
    expect(out.g).toBeCloseTo(0.6 + (0.0423 - 0.6) * 0.25);
    expect(out.b).toBeCloseTo(1 + (0.0232 - 1) * 0.25);
  });

  // Feature: graveyard-shift, Property 10: Pulse factor decays within 0.25 s and stays in [0, 1]
  // **Validates: Requirements 24.3, 24.4, 24.6**
  it("Property 10: pulse factor in [0, 1], monotone, 0 at/after 0.25 s; scale in [1, 1.15]; tint identity at 0", () => {
    fc.assert(
      fc.property(
        fc.array(fc.double({ min: 0, max: 0.1, noNaN: true }), { minLength: 1, maxLength: 40 }),
        anyNumber,
        fc.record({
          r: fc.double({ min: 0, max: 1, noNaN: true }),
          g: fc.double({ min: 0, max: 1, noNaN: true }),
          b: fc.double({ min: 0, max: 1, noNaN: true }),
        }),
        (dts, junk, base) => {
          // Simulate the light update: trigger sets remaining = 0.25, then decay.
          let remaining = PULSE_DURATION;
          let prev = pulseFactor(remaining);
          expect(prev).toBe(1);
          let elapsed = 0;
          for (const dt of dts) {
            remaining = Math.max(0, remaining - dt);
            elapsed += dt;
            const f = pulseFactor(remaining);
            expect(f).toBeGreaterThanOrEqual(0);
            expect(f).toBeLessThanOrEqual(1);
            expect(f).toBeLessThanOrEqual(prev);
            if (elapsed >= PULSE_DURATION + 1e-9) expect(f).toBe(0);
            const k = pulseIntensityScale(f);
            expect(k).toBeGreaterThanOrEqual(1);
            expect(k).toBeLessThanOrEqual(1.15 + 1e-12);
            prev = f;
          }
          // Arbitrary input stays bounded and finite.
          const fj = pulseFactor(junk);
          expect(fj >= 0 && fj <= 1).toBe(true);
          const kj = pulseIntensityScale(junk);
          expect(kj >= 1 && kj <= 1.15 + 1e-12).toBe(true);
          // Tint is the identity at factor 0.
          const out = { r: -1, g: -1, b: -1 };
          tintToward(base, RED, 0, out);
          expect(out).toEqual(base);
        },
      ),
      { numRuns: 300 },
    );
  });
});

describe("edgeIntensity (Edge_Lights)", () => {
  it("is EDGE_GAIN x I for ordinary values and 0 for bad ones", () => {
    expect(edgeIntensity(2)).toBeCloseTo(EDGE_GAIN * 2);
    expect(edgeIntensity(0)).toBe(0);
    expect(edgeIntensity(-1)).toBe(0);
    expect(edgeIntensity(Number.NaN)).toBe(0);
    expect(edgeIntensity(Number.POSITIVE_INFINITY)).toBe(0);
  });

  // Property 11: Edge-light intensity is finite and non-negative
  // **Validates: Requirements 25.2, 25.4**
  it("Property 11: is finite and >= 0 for every input", () => {
    fc.assert(
      fc.property(anyNumber, (i) => {
        const v = edgeIntensity(i);
        expect(Number.isFinite(v)).toBe(true);
        expect(v).toBeGreaterThanOrEqual(0);
      }),
    );
  });
});

describe("tintTowardTwo (Room_Pulse, Requirement 27.10)", () => {
  const WHITE = { r: 1, g: 0.88, b: 0.79 };
  const RED = { r: 1, g: 0.04, b: 0.02 };
  it("uses 20% warm white + 8% red at full pulse, x1.15 over 0.25 s", () => {
    expect(PULSE_WHITE_HEX).toBe(0xfff1e6);
    expect(PULSE_COLOR_HEX).toBe(0xff3b2a);
    expect(PULSE_WHITE_MIX).toBe(0.2);
    expect(PULSE_COLOR_MIX).toBe(0.08);
    expect(PULSE_INTENSITY_GAIN).toBe(0.15);
    expect(PULSE_DURATION).toBe(0.25);
    const out = tintTowardTwo({ r: 0, g: 0, b: 0 }, WHITE, RED, 1, { r: 0, g: 0, b: 0 });
    expect(out.r).toBeCloseTo(0.2 * 1 + 0.08 * 1);
    expect(out.g).toBeCloseTo(0.2 * 0.88 + 0.08 * 0.04);
    expect(out.b).toBeCloseTo(0.2 * 0.79 + 0.08 * 0.02);
    const base = { r: 0.3, g: 0.2, b: 0.6 };
    expect(tintTowardTwo(base, WHITE, RED, Number.NaN, { r: 9, g: 9, b: 9 })).toEqual(base);
    // Aliasing out = base works.
    const a = { r: 0, g: 0, b: 0 };
    tintTowardTwo(a, WHITE, RED, 1, a);
    expect(a.r).toBeCloseTo(0.28);
  });
  // Feature: graveyard-shift, Property 16: Two-target pulse tint is a convex blend
  // **Validates: Requirements 27.10**
  it("Property 16: each channel stays between the min and max of base, white and red; identity at 0", () => {
    const unit = fc.double({ min: 0, max: 1, noNaN: true });
    const rgb = fc.record({ r: unit, g: unit, b: unit });
    fc.assert(
      fc.property(rgb, rgb, rgb, fc.oneof(fc.double({ min: -1, max: 2, noNaN: true }), anyNumber), (base, white, red, f) => {
        const out = tintTowardTwo(base, white, red, f, { r: 0, g: 0, b: 0 });
        for (const k of ["r", "g", "b"] as const) {
          const lo = Math.min(base[k], white[k], red[k]);
          const hi = Math.max(base[k], white[k], red[k]);
          expect(Number.isFinite(out[k])).toBe(true);
          expect(out[k]).toBeGreaterThanOrEqual(lo - 1e-12);
          expect(out[k]).toBeLessThanOrEqual(hi + 1e-12);
        }
        expect(tintTowardTwo(base, white, red, 0, { r: 0, g: 0, b: 0 })).toEqual(base);
      }),
      { numRuns: 200 },
    );
  });
});
