import { describe, expect, it } from "vitest";
import fc from "fast-check";
import {
  AMBIENT_VIEW,
  ambientViewMix,
  CREAK_GLIDE,
  DRONE,
  creakDuration,
  creakGlide,
  creakPitch,
  makeRng,
  nextCreakInterval,
} from "./ambientSpec";

describe("ambientSpec", () => {
  it("drone is two detuned sines near 55 and 55.7 Hz, quiet", () => {
    expect(DRONE.freqs).toEqual([55, 55.7]);
    const combined = DRONE.gainEach * DRONE.freqs.length;
    expect(combined).toBeGreaterThanOrEqual(0.05);
    expect(combined).toBeLessThanOrEqual(0.08);
  });

  it("creak glide rises then falls (180 -> 320 -> 140 Hz)", () => {
    expect(CREAK_GLIDE.map((g) => g.freq)).toEqual([180, 320, 140]);
    const pts = creakGlide(1, 1);
    expect(pts[0]).toEqual({ time: 0, freq: 180 });
    expect(pts[2]!.time).toBe(1);
    const out: { time: number; freq: number }[] = [];
    expect(creakGlide(0.8, 1.1, out)).toBe(out);
  });

  it("maps edge and invalid draws into range", () => {
    expect(nextCreakInterval(0)).toBe(25);
    expect(nextCreakInterval(1)).toBe(50);
    expect(nextCreakInterval(Number.NaN)).toBe(25);
    expect(creakDuration(2)).toBe(1.2);
  });

  // **Validates: Requirements 20.4**
  it("property: creak intervals are always in [25, 50] s", () => {
    fc.assert(
      fc.property(fc.double({ noDefaultInfinity: false }), (r) => {
        const v = nextCreakInterval(r);
        return v >= 25 && v <= 50;
      }),
    );
    fc.assert(
      fc.property(fc.integer(), fc.integer({ min: 1, max: 200 }), (seed, n) => {
        const rng = makeRng(seed);
        for (let i = 0; i < n; i++) {
          const v = nextCreakInterval(rng());
          if (!(v >= 25 && v <= 50)) return false;
        }
        return true;
      }),
    );
  });

  // **Validates: Requirements 20.4**
  it("property: creak duration and pitch stay in range; glide spans the duration", () => {
    fc.assert(
      fc.property(fc.double(), fc.double(), (a, b) => {
        const d = creakDuration(a);
        const p = creakPitch(b);
        const g = creakGlide(d, p);
        return (
          d >= 0.6 && d <= 1.2 && p >= 0.85 && p <= 1.15 &&
          g[0]!.time === 0 && Math.abs(g[g.length - 1]!.time - d) < 1e-12 &&
          g.every((x) => x.freq > 0)
        );
      }),
    );
  });

  it("view mix: wide 0.58 / send 0.22, play 1 / send 0.12, NaN -> play", () => {
    const o = { gain: 0, send: 0 };
    expect(ambientViewMix(0, o)).toBe(o);
    expect(o).toEqual({ gain: 0.58, send: 0.22 });
    expect(ambientViewMix(1, o)).toEqual({ gain: 1, send: 0.12 });
    expect(ambientViewMix(Number.NaN, o)).toEqual({ gain: 1, send: 0.12 });
    expect(AMBIENT_VIEW.wideGain).toBeGreaterThanOrEqual(0.55);
    expect(AMBIENT_VIEW.wideGain).toBeLessThanOrEqual(0.6);
  });

  // Property 49: Ambient view mix is bounded, monotone, and smooth
  // **Validates: Requirements 53.2, 53.3, 53.4, 53.5**
  it("property 49: view mix is bounded, monotone, and smooth", () => {
    const o = { gain: 0, send: 0 };
    const anyP = fc.oneof(
      fc.double({ noDefaultInfinity: false }),
      fc.constantFrom(Number.NaN, Infinity, -Infinity),
    );
    fc.assert(
      fc.property(anyP, (p) => {
        ambientViewMix(p, o);
        if (!Number.isFinite(o.gain) || !Number.isFinite(o.send)) return false;
        if (o.gain < 0.58 || o.gain > 1 || o.send < 0.12 - 1e-12 || o.send > 0.22) return false;
        if (!Number.isFinite(p)) return o.gain === 1 && Math.abs(o.send - 0.12) < 1e-12;
        return true;
      }),
      { numRuns: 200 },
    );
    const unit = fc.double({ min: 0, max: 1, noNaN: true });
    fc.assert(
      fc.property(unit, unit, (a, b) => {
        const p1 = Math.min(a, b);
        const p2 = Math.max(a, b);
        const { gain: g1, send: s1 } = ambientViewMix(p1, o);
        const { gain: g2, send: s2 } = ambientViewMix(p2, o);
        return g1 <= g2 && s1 >= s2 && Math.abs(g2 - g1) <= 0.42 * (p2 - p1) + 1e-12;
      }),
      { numRuns: 200 },
    );
  });

  it("makeRng is deterministic and in [0, 1)", () => {
    const a = makeRng(42);
    const b = makeRng(42);
    for (let i = 0; i < 100; i++) {
      const x = a();
      expect(x).toBe(b());
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThan(1);
    }
  });
});
