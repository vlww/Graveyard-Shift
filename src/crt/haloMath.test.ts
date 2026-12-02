import { describe, expect, it } from "vitest";
import fc from "fast-check";
import {
  GLOW_ATTRACT_GAIN,
  GLOW_FAR_WEIGHT,
  GLOW_FAR_WIDTH,
  GLOW_GAIN,
  GLOW_MAX,
  GLOW_NEAR_WIDTH,
  OPENING_HALF_X,
  OPENING_HALF_Y,
  OPENING_RADIUS,
  glowFalloff,
  glowLevel,
  glowViewGain,
  sdRoundRect,
} from "./haloMath";
import { HALO_FRAGMENT, createScreenHalo } from "./screenHalo";
const sd = (x: number, y: number): number => sdRoundRect(x, y, OPENING_HALF_X, OPENING_HALF_Y, OPENING_RADIUS);
const junk = fc.constantFrom(Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY);
describe("sdRoundRect", () => {
  it("is negative inside, zero on the straight edges, positive outside", () => {
    expect(sd(0, 0)).toBeCloseTo(-OPENING_HALF_Y);
    expect(sd(OPENING_HALF_X, 0)).toBeCloseTo(0);
    expect(sd(0, OPENING_HALF_Y + 0.01)).toBeCloseTo(0.01);
    // Rounded corner: the bounding-box corner is outside the opening.
    expect(sd(OPENING_HALF_X, OPENING_HALF_Y)).toBeGreaterThan(0);
  });
});
describe("glowFalloff", () => {
  it("is 0 inside, ~1 at the edge, <= far weight past 8 cm, 0 past 25 cm", () => {
    expect(glowFalloff(-0.01)).toBe(0);
    expect(glowFalloff(0)).toBe(0);
    expect(glowFalloff(1e-9)).toBeCloseTo(1, 6);
    expect(glowFalloff(GLOW_NEAR_WIDTH)).toBeLessThanOrEqual(GLOW_FAR_WEIGHT);
    expect(glowFalloff(GLOW_NEAR_WIDTH)).toBeGreaterThan(0);
    expect(glowFalloff(GLOW_FAR_WIDTH)).toBe(0);
    expect(glowFalloff(Number.NaN)).toBe(0);
    expect(glowFalloff(Number.POSITIVE_INFINITY)).toBe(0);
  });
  // Feature: graveyard-shift, Property 14: Two-part glow falloff in [0, 1], finite, zero inside, non-increasing
  // **Validates: Requirements 27.2, 27.3, 27.4, 27.5, 27.6, 27.7**
  it("Property 14: falloff finite in [0, 1], 0 inside, non-increasing; level finite and bounded", () => {
    const hx = OPENING_HALF_X + GLOW_FAR_WIDTH + 0.05;
    const hy = OPENING_HALF_Y + GLOW_FAR_WIDTH + 0.05;
    const coord = (h: number) =>
      fc.oneof(
        // Inside the opening, around its edge, and out past the plane.
        fc.double({ min: -h, max: h, noNaN: true }),
        fc.double({ min: -0.1, max: 0.1, noNaN: true }),
        junk,
      );
    const anyNum = fc.oneof(fc.double({ noNaN: false }), junk);
    fc.assert(
      fc.property(
        coord(hx),
        coord(hy),
        fc.double({ min: 0, max: 0.3, noNaN: true }),
        anyNum,
        anyNum,
        (x, y, extra, intensity, progress) => {
          const d = sd(x, y);
          const w = glowFalloff(d);
          expect(Number.isFinite(w)).toBe(true);
          expect(w).toBeGreaterThanOrEqual(0);
          expect(w).toBeLessThanOrEqual(1);
          if (!(d > 0)) expect(w).toBe(0);
          if (d >= GLOW_FAR_WIDTH) expect(w).toBe(0);
          if (d >= GLOW_NEAR_WIDTH) expect(w).toBeLessThanOrEqual(GLOW_FAR_WEIGHT + 1e-12);
          if (d > 0) expect(glowFalloff(d + extra)).toBeLessThanOrEqual(w);
          const g = glowViewGain(progress);
          expect(Number.isFinite(g)).toBe(true);
          expect(g).toBeGreaterThanOrEqual(GLOW_ATTRACT_GAIN);
          expect(g).toBeLessThanOrEqual(1);
          const l = glowLevel(intensity, progress);
          expect(Number.isFinite(l)).toBe(true);
          expect(l).toBeGreaterThanOrEqual(0);
          expect(l).toBeLessThanOrEqual(GLOW_MAX);
          // The output the shader writes: color in [0,1] x level x weight.
          const out = l * w;
          expect(Number.isFinite(out)).toBe(true);
          expect(out).toBeLessThanOrEqual(GLOW_MAX);
        },
      ),
      { numRuns: 200 },
    );
  });
});
describe("glowViewGain / glowLevel", () => {
  it("rises from the attract gain to 1 with Play_Progress", () => {
    expect(GLOW_ATTRACT_GAIN).toBeLessThanOrEqual(0.4);
    expect(glowViewGain(0)).toBeCloseTo(GLOW_ATTRACT_GAIN);
    expect(glowViewGain(1)).toBe(1);
    expect(glowViewGain(Number.NaN)).toBeCloseTo(GLOW_ATTRACT_GAIN);
    expect(glowLevel(2, 1)).toBeCloseTo(2 * GLOW_GAIN);
    expect(glowLevel(Number.NaN, 1)).toBe(0);
    expect(glowLevel(-1, 1)).toBe(0);
    expect(glowLevel(Number.POSITIVE_INFINITY, 1)).toBe(0);
  });
});
describe("ScreenHalo material", () => {
  it("never samples the game texture", () => {
    const halo = createScreenHalo();
    const uniforms = halo.material.uniforms;
    for (const k of Object.keys(uniforms)) {
      const v = uniforms[k]!.value as { isTexture?: boolean } | null;
      expect(v !== null && typeof v === "object" && v.isTexture === true).toBe(false);
    }
    expect(HALO_FRAGMENT).not.toMatch(/sampler2D|texture2D|texture\(/);
    expect(halo.material.fragmentShader).not.toMatch(/texture2D|texture\(/);
  });
  it("setFrame writes finite uniforms for junk input", () => {
    const halo = createScreenHalo();
    halo.setFrame({ r: Number.NaN, g: 2, b: -1 }, Number.NaN, Number.POSITIVE_INFINITY);
    const c = halo.material.uniforms["uColor"]!.value as { r: number; g: number; b: number };
    expect([c.r, c.g, c.b]).toEqual([0, 1, 0]);
    expect(halo.material.uniforms["uLevel"]!.value).toBe(0);
  });
});
