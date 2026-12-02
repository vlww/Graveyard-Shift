import { describe, expect, it } from "vitest";
import fc from "fast-check";
import {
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
