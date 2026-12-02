import { describe, expect, it } from "vitest";
import fc from "fast-check";
import {
  OPENING_HALF_X,
  OPENING_HALF_Y,
  OPENING_RADIUS,
  haloFalloff,
  haloSampleUv,
  sdRoundRect,
} from "./haloMath";
import { HALO_WIDTH } from "./screenHalo";

const sd = (x: number, y: number): number => sdRoundRect(x, y, OPENING_HALF_X, OPENING_HALF_Y, OPENING_RADIUS);
const uv = (): { u: number; v: number } => ({ u: 0, v: 0 });

describe("sdRoundRect", () => {
  it("is negative inside, zero on the straight edges, positive outside", () => {
    expect(sd(0, 0)).toBeCloseTo(-OPENING_HALF_Y);
    expect(sd(OPENING_HALF_X, 0)).toBeCloseTo(0);
    expect(sd(0, OPENING_HALF_Y + 0.01)).toBeCloseTo(0.01);
    // Rounded corner: the bounding-box corner is outside the opening.
    expect(sd(OPENING_HALF_X, OPENING_HALF_Y)).toBeGreaterThan(0);
  });
});

describe("haloFalloff", () => {
  it("is 0 inside, ~1 at the edge, 0 at the plane border", () => {
    expect(haloFalloff(-0.01, HALO_WIDTH)).toBe(0);
    expect(haloFalloff(0, HALO_WIDTH)).toBe(0);
    expect(haloFalloff(1e-9, HALO_WIDTH)).toBeCloseTo(1, 6);
    expect(haloFalloff(HALO_WIDTH / 2, HALO_WIDTH)).toBeCloseTo(0.25);
    expect(haloFalloff(HALO_WIDTH, HALO_WIDTH)).toBe(0);
    expect(haloFalloff(Number.NaN, HALO_WIDTH)).toBe(0);
    expect(haloFalloff(0.01, 0)).toBe(0);
  });

  // Property 12: Halo falloff in [0, 1], finite, zero inside the opening
  // **Validates: Requirements 25.7, 25.8**
  it("Property 12: finite, in [0, 1], 0 inside the opening, non-increasing outward", () => {
    const hx = OPENING_HALF_X + HALO_WIDTH;
    const hy = OPENING_HALF_Y + HALO_WIDTH;
    const coord = (h: number) =>
      fc.oneof(
        fc.double({ min: -h, max: h, noNaN: true }),
        fc.constantFrom(Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY),
      );
    fc.assert(
      fc.property(coord(hx), coord(hy), fc.double({ min: 0, max: 0.1, noNaN: true }), (x, y, extra) => {
        const d = sd(x, y);
        const w = haloFalloff(d, HALO_WIDTH);
        expect(Number.isFinite(w)).toBe(true);
        expect(w).toBeGreaterThanOrEqual(0);
        expect(w).toBeLessThanOrEqual(1);
        if (d <= 0) expect(w).toBe(0);
        if (d > 0) expect(haloFalloff(d + extra, HALO_WIDTH)).toBeLessThanOrEqual(w);
        const s = haloSampleUv(x, y, uv());
        expect(s.u).toBeGreaterThanOrEqual(0);
        expect(s.u).toBeLessThanOrEqual(1);
        expect(s.v).toBeGreaterThanOrEqual(0);
        expect(s.v).toBeLessThanOrEqual(1);
      }),
    );
  });
});

describe("haloSampleUv", () => {
  it("maps the centre to 0.5 and clamps outside points to the nearest edge", () => {
    expect(haloSampleUv(0, 0, uv())).toEqual({ u: 0.5, v: 0.5 });
    expect(haloSampleUv(1, -1, uv())).toEqual({ u: 1, v: 0 });
    expect(haloSampleUv(Number.NaN, 0.05, uv()).u).toBe(0.5);
  });
});
