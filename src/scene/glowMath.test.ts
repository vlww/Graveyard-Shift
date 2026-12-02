import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { BLOOM_ATTRACT, BLOOM_PLAY, BLOOM_THRESHOLD, bloomForProgress } from "./glowMath";
import { stepPlayProgress, type CameraView } from "./cameraMath";

const anyNumber = fc.oneof(
  fc.double({ noNaN: false }),
  fc.constantFrom(Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY),
);
const out = (): { strength: number; radius: number } => ({ strength: 0, radius: 0 });

describe("BLOOM_THRESHOLD", () => {
  it("is 0.9 and the play bloom is capped at 0.6 / 0.7 (Requirements 27.19-27.20)", () => {
    expect(BLOOM_THRESHOLD).toBe(0.9);
    expect(BLOOM_PLAY).toEqual({ strength: 0.6, radius: 0.7 });
  });
});
describe("bloomForProgress", () => {
  it("gives the attract values at 0, the play values at 1, and the midpoint at 0.5", () => {
    expect(bloomForProgress(0, out())).toEqual({ ...BLOOM_ATTRACT });
    expect(bloomForProgress(1, out())).toEqual({ ...BLOOM_PLAY });
    const m = bloomForProgress(0.5, out());
    expect(m.strength).toBeCloseTo(0.575);
    expect(m.radius).toBeCloseTo(0.675);
    expect(bloomForProgress(Number.NaN, out())).toEqual({ ...BLOOM_ATTRACT });
  });

  // Property 13: Bloom blend stays between attract and play values
  // **Validates: Requirements 25.9, 25.10, 27.20**
  it("Property 13: stays within [attract, play] and Play_Progress stays in [0, 1]", () => {
    const eps = 1e-12;
    fc.assert(
      fc.property(anyNumber, (p) => {
        const b = bloomForProgress(p, out());
        expect(b.strength).toBeGreaterThanOrEqual(0.55 - eps);
        expect(b.strength).toBeLessThanOrEqual(0.6 + eps);
        expect(b.radius).toBeGreaterThanOrEqual(0.65 - eps);
        expect(b.radius).toBeLessThanOrEqual(0.7 + eps);
        if (p <= 0 || Number.isNaN(p)) expect(b).toEqual({ ...BLOOM_ATTRACT });
        if (p >= 1) expect(b).toEqual({ ...BLOOM_PLAY });
      }),
    );
    fc.assert(
      fc.property(
        anyNumber,
        fc.constantFrom<CameraView>("attract", "play"),
        fc.oneof(fc.double({ min: 0, max: 10, noNaN: true }), fc.constant(Number.POSITIVE_INFINITY)),
        (p, view, dt) => {
          const q = stepPlayProgress(p, view, dt);
          expect(Number.isFinite(q)).toBe(true);
          expect(q).toBeGreaterThanOrEqual(0);
          expect(q).toBeLessThanOrEqual(1);
        },
      ),
    );
  });
});
