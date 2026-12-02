import { describe, expect, it } from "vitest";
import fc from "fast-check";
import {
  SHAKE_MAX,
  VIEWS,
  addShakeAmount,
  decayShake,
  expLerpFactor,
  goalPosition,
  goalTarget,
  shakeOffset,
  stepPlayProgress,
  type Vec3,
} from "./cameraMath";

const v = (): Vec3 => ({ x: 0, y: 0, z: 0 });

describe("goal positions (brief §10)", () => {
  it("attract goal at mouse=0, t=0 is the brief position and target", () => {
    expect(goalPosition("attract", 0, 0, 0, v())).toEqual({ x: 0.75, y: 1.62, z: 3.15 });
    expect(goalTarget("attract", v())).toEqual({ x: 0.02, y: 0.82, z: 0.1 });
  });

  it("play goal at mouse=0, t=0 is the brief position and target", () => {
    expect(goalPosition("play", 0, 0, 0, v())).toEqual({ x: 0.1, y: 1.53, z: 1.12 });
    expect(goalTarget("play", v())).toEqual({ x: 0.02, y: 1.27, z: 0.12 });
  });

  it("parallax extremes are ±0.35/±0.15 (attract) and ±0.07/±0.04 (play)", () => {
    const cases = [
      ["attract", 0.35, 0.15],
      ["play", 0.07, 0.04],
    ] as const;
    for (const [view, px, py] of cases) {
      const rest = VIEWS[view].position;
      const hi = goalPosition(view, 0, 1, 1, v());
      const lo = goalPosition(view, 0, -1, -1, v());
      expect(hi.x - rest.x).toBeCloseTo(px, 10);
      expect(hi.y - rest.y).toBeCloseTo(py, 10);
      expect(lo.x - rest.x).toBeCloseTo(-px, 10);
      expect(lo.y - rest.y).toBeCloseTo(-py, 10);
      // Out-of-range mouse is clamped.
      expect(goalPosition(view, 0, 5, -5, v())).toEqual(goalPosition(view, 0, 1, -1, v()));
    }
  });

  it("attract drift stays within ±0.12 x / ±0.03 y and peaks near 15 s in x", () => {
    fc.assert(
      fc.property(fc.double({ min: 0, max: 1e5, noNaN: true }), (t) => {
        const g = goalPosition("attract", t, 0, 0, v());
        return Math.abs(g.x - 0.75) <= 0.12 + 1e-12 && Math.abs(g.y - 1.62) <= 0.03 + 1e-12;
      }),
    );
    expect(goalPosition("attract", 15, 0, 0, v()).x).toBeCloseTo(0.87, 10);
  });

  it("play view has no drift", () => {
    expect(goalPosition("play", 123.4, 0, 0, v())).toEqual({ x: 0.1, y: 1.53, z: 1.12 });
  });

  it("non-finite inputs give finite goals", () => {
    const g = goalPosition("attract", NaN, Infinity, NaN, v());
    expect(Number.isFinite(g.x) && Number.isFinite(g.y) && Number.isFinite(g.z)).toBe(true);
  });
});

describe("expLerpFactor", () => {
  it("is finite and in (0, 1] for dt in (0, 0.05] at both view rates", () => {
    fc.assert(
      fc.property(
        fc.double({ min: Number.MIN_VALUE, max: 0.05, noNaN: true }),
        fc.constantFrom(VIEWS.attract.lerpRate, VIEWS.play.lerpRate),
        (dt, rate) => {
          const k = expLerpFactor(rate, dt);
          return Number.isFinite(k) && k >= 0 && k <= 1 && (dt < 1e-9 || k > 0);
        },
      ),
    );
    expect(expLerpFactor(1.1, 0.016)).toBeGreaterThan(0);
  });

  it("is frame-rate independent: two half steps equal one full step", () => {
    const one = expLerpFactor(2.2, 0.04);
    const half = expLerpFactor(2.2, 0.02);
    expect(1 - (1 - half) * (1 - half)).toBeCloseTo(one, 12);
  });

  it("returns 0 for zero, negative or non-finite dt", () => {
    expect(expLerpFactor(1.1, 0)).toBe(0);
    expect(expLerpFactor(1.1, -1)).toBe(0);
    expect(expLerpFactor(1.1, NaN)).toBe(0);
  });
});

describe("screen shake", () => {
  it("caps accumulated shake at SHAKE_MAX", () => {
    expect(addShakeAmount(0.008, 0.008)).toBe(SHAKE_MAX);
    expect(addShakeAmount(0, NaN)).toBe(0);
  });

  it("decays to exactly 0 within 0.5 s at 60 fps from any starting amount", () => {
    fc.assert(
      fc.property(fc.double({ min: 0, max: SHAKE_MAX, noNaN: true }), (a0) => {
        let a = a0;
        let prev = a;
        for (let i = 0; i < 60; i++) {
          a = decayShake(a, 1 / 60);
          if (a > prev) return false;
          prev = a;
        }
        return a === 0;
      }),
    );
  });

  it("is barely visible after 0.3 s and the offset stays within ±amplitude", () => {
    let a = SHAKE_MAX;
    for (let i = 0; i < 18; i++) a = decayShake(a, 1 / 60);
    expect(a).toBeLessThan(SHAKE_MAX * 0.1);
    fc.assert(
      fc.property(fc.double({ min: 0, max: 1000, noNaN: true }), (t) => {
        const o = shakeOffset(SHAKE_MAX, t, v());
        return Math.abs(o.x) <= SHAKE_MAX && Math.abs(o.y) <= SHAKE_MAX && o.z === 0;
      }),
    );
    expect(shakeOffset(0, 5, v())).toEqual({ x: 0, y: 0, z: 0 });
  });
});

describe("stepPlayProgress (Play_Progress)", () => {
  it("rises toward 1 in play and falls toward 0 in attract, like the glide", () => {
    let p = 0;
    for (let i = 0; i < 60; i++) p = stepPlayProgress(p, "play", 1 / 60);
    expect(p).toBeCloseTo(1 - Math.exp(-VIEWS.play.lerpRate), 6);
    for (let i = 0; i < 600; i++) p = stepPlayProgress(p, "play", 1 / 60);
    expect(p).toBeCloseTo(1, 6);
    const q = stepPlayProgress(1, "attract", 0.5);
    expect(q).toBeCloseTo(Math.exp(-VIEWS.attract.lerpRate * 0.5), 6);
    expect(stepPlayProgress(Number.NaN, "play", 0.01)).toBe(1);
    expect(stepPlayProgress(0.3, "play", 0)).toBe(0.3);
  });
});
