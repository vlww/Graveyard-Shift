import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { BLOOM, FILM, FilmShader, MAX_PIXEL_RATIO, capPixelRatio } from "./renderer";

describe("capPixelRatio", () => {
  it("passes through ratios at or below the cap and caps higher ones", () => {
    expect(capPixelRatio(1)).toBe(1);
    expect(capPixelRatio(1.5)).toBe(1.5);
    expect(capPixelRatio(2)).toBe(1.75);
    expect(capPixelRatio(3)).toBe(1.75);
  });

  it("falls back to 1 for invalid input", () => {
    expect(capPixelRatio(NaN)).toBe(1);
    expect(capPixelRatio(0)).toBe(1);
    expect(capPixelRatio(-2)).toBe(1);
    expect(capPixelRatio(Infinity)).toBe(1);
  });

  it("always returns a positive ratio no greater than the cap", () => {
    fc.assert(
      fc.property(fc.double(), (dpr) => {
        const r = capPixelRatio(dpr);
        return Number.isFinite(r) && r > 0 && r <= MAX_PIXEL_RATIO;
      }),
    );
  });
});

describe("post-processing configuration", () => {
  it("uses the brief's bloom and film parameters", () => {
    expect(BLOOM).toEqual({ strength: 0.55, radius: 0.65, threshold: 0.82 });
    expect(FilmShader.uniforms.grain.value).toBe(FILM.grain);
    expect(FILM.grain).toBe(0.035);
    expect(FilmShader.uniforms.vignetteEdge.value).toBe(0.45);
    // Atmosphere corner darkening is off until the controller enables it.
    expect(FilmShader.uniforms.cornerDarken.value).toBe(0);
  });

  it("film shader guards NaN and clamps its output", () => {
    const fs = FilmShader.fragmentShader;
    expect(fs).toContain("isnan(col)");
    expect(fs).toContain("pow(max(");
    expect(fs).toMatch(/col = clamp\(col, 0\.0, 1\.0\);\s*col = mix\(col, vec3\(0\.0\), vec3\(isnan\(col\)\)\);\s*gl_FragColor/);
  });
});
