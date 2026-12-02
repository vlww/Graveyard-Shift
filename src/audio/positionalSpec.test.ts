import { describe, expect, it } from "vitest";
import fc from "fast-check";

import { POSITIONAL_AUDIO as PA } from "../atmosphere/config";
import {
  createListenerPose,
  fillImpulse,
  irEnvelope,
  irLowpassCoef,
  listenerFromMatrix,
  listenerOffset,
  wetMix,
} from "./positionalSpec";

describe("wetMix", () => {
  it("is 0.35 wide, 0.15 in play, linear between, and finite for any input", () => {
    expect(wetMix(0)).toBeCloseTo(0.35, 12);
    expect(wetMix(1)).toBeCloseTo(0.15, 12);
    expect(wetMix(0.5)).toBeCloseTo(0.25, 12);
    expect(wetMix(Number.NaN)).toBeCloseTo(0.35, 12);
    fc.assert(
      fc.property(fc.double(), (p) => {
        const w = wetMix(p);
        expect(w).toBeGreaterThanOrEqual(PA.wetPlay - 1e-12);
        expect(w).toBeLessThanOrEqual(PA.wetWide + 1e-12);
      }),
      { numRuns: 200 },
    );
  });
});

describe("impulse response", () => {
  it("envelope fades in, decays to about -60 dB, and ends at exactly 0", () => {
    const L = PA.irSeconds;
    expect(L).toBe(2.8);
    expect(irEnvelope(0)).toBe(0);
    expect(irEnvelope(PA.irFadeIn)).toBeGreaterThan(0.99);
    expect(irEnvelope(L * 0.5)).toBeCloseTo(Math.exp(-Math.log(1000) * 0.5), 6);
    expect(irEnvelope(L * 0.94)).toBeLessThan(0.0021);
    expect(irEnvelope(L)).toBe(0);
    expect(irEnvelope(-1)).toBe(0);
    expect(irEnvelope(Number.NaN)).toBe(0);
    let prev = Infinity;
    for (let t = 0.01; t < L; t += 0.01) {
      const v = irEnvelope(t);
      expect(v).toBeLessThanOrEqual(prev + 1e-12);
      prev = v;
    }
  });

  it("low-pass darkens over the tail", () => {
    expect(irLowpassCoef(0)).toBeCloseTo(PA.irLowpassStart, 12);
    expect(irLowpassCoef(PA.irSeconds)).toBeCloseTo(PA.irLowpassEnd, 12);
    expect(irLowpassCoef(Number.NaN)).toBeCloseTo(PA.irLowpassStart, 12);
    expect(PA.irLowpassEnd).toBeLessThan(PA.irLowpassStart);
  });

  it("fills decorrelated stereo channels within [-1, 1] whose energy decays", () => {
    const rate = 8000;
    const n = Math.floor(rate * PA.irSeconds);
    const l = new Float32Array(n);
    const r = new Float32Array(n);
    let seed = 99;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    fillImpulse(l, r, rate, rand);
    const energy = (a: Float32Array, from: number, to: number) => {
      let e = 0;
      for (let i = from; i < to; i++) e += a[i]! * a[i]!;
      return e;
    };
    let same = true;
    for (let i = 0; i < n; i++) {
      expect(Number.isFinite(l[i]!)).toBe(true);
      expect(Math.abs(l[i]!)).toBeLessThanOrEqual(1);
      expect(Math.abs(r[i]!)).toBeLessThanOrEqual(1);
      if (l[i] !== r[i]) same = false;
    }
    expect(same).toBe(false);
    const q = Math.floor(n / 4);
    expect(energy(l, 0, q)).toBeGreaterThan(100 * energy(l, 3 * q, n));
    expect(l[n - 1]).toBe(0);
    expect(r[n - 1]).toBe(0);
  });
});

describe("listener math", () => {
  it("reads position, forward (-Z column) and up from a column-major matrix", () => {
    // Identity rotation at (1, 2, 3): forward -Z, up +Y.
    const m = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 1, 2, 3, 1];
    const p = listenerFromMatrix(m, createListenerPose());
    expect([p.px, p.py, p.pz]).toEqual([1, 2, 3]);
    expect([p.fx, p.fy, p.fz]).toEqual([-0, -0, -1]);
    expect([p.ux, p.uy, p.uz]).toEqual([0, 1, 0]);
    // Yaw 90° left (camera looks down -X): columns x' = (0,0,-1), z' = (1,0,0).
    const yaw = [0, 0, -1, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1];
    listenerFromMatrix(yaw, p);
    expect(p.fx).toBeCloseTo(-1, 12);
    expect(p.fz).toBeCloseTo(0, 12);
  });

  it("puts a point left and forward of the listener in its own frame", () => {
    const p = listenerFromMatrix([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0.1, 1.5, 1.1, 1], createListenerPose());
    const out: [number, number, number] = [0, 0, 0];
    listenerOffset(p, -0.35, -0.05, 0.2, out);
    expect(out[0]).toBeCloseTo(0.1 - 0.35, 12); // left
    expect(out[1]).toBeCloseTo(1.45, 12);
    expect(out[2]).toBeCloseTo(1.1 - 0.2, 12); // forward = -Z
  });

  it("stays finite and unit-length for any matrix", () => {
    fc.assert(
      fc.property(fc.array(fc.double(), { minLength: 0, maxLength: 16 }), (m) => {
        const p = listenerFromMatrix(m, createListenerPose());
        for (const v of [p.px, p.py, p.pz, p.fx, p.fy, p.fz, p.ux, p.uy, p.uz]) expect(Number.isFinite(v)).toBe(true);
        expect(Math.hypot(p.fx, p.fy, p.fz)).toBeCloseTo(1, 6);
        expect(Math.hypot(p.ux, p.uy, p.uz)).toBeCloseTo(1, 6);
        const out: [number, number, number] = [0, 0, 0];
        listenerOffset(p, -0.35, 0, 0.2, out);
        for (const v of out) expect(Number.isFinite(v)).toBe(true);
      }),
      { numRuns: 200 },
    );
  });
});
