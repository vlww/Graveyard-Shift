import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { BOOT_DONE, CRT_FRAGMENT_SHADER, createCrtMaterial, TIME_WRAP } from "./crtMaterial";

function makeTex(): THREE.Texture {
  return new THREE.DataTexture(new Uint8Array(320 * 240 * 4), 320, 240);
}

describe("CRT fragment shader source", () => {
  const src = CRT_FRAGMENT_SHADER;

  it("guards NaN/Inf and clamps the output", () => {
    expect(src).toMatch(/isnan\(col\)/);
    expect(src).toMatch(/isinf\(col\)/);
    expect(src).toMatch(/clamp\(col, 0\.0, 8\.0\)/);
    // The guard runs after the last colour contribution and before output.
    expect(src.indexOf("isnan(col)")).toBeGreaterThan(src.indexOf("col += glass"));
    expect(src.indexOf("clamp(col, 0.0, 8.0)")).toBeLessThan(src.indexOf("gl_FragColor ="));
  });

  it("fades scanlines with fwidth", () => {
    expect(src).toMatch(/fwidth\(sl\)/);
    expect(src).toMatch(/smoothstep\(0\.35, 0\.9, fw\)/);
  });

  it("applies the stages in brief §6 order", () => {
    const marks = [
      "1. Barrel",
      "2. Glitch",
      "3. Chromatic",
      "4. 240 scanlines",
      "5. Vignette",
      "6. Power-on",
      "7. Brightness",
      "8. Glass",
    ].map((m) => src.indexOf(m));
    expect(marks.every((i) => i >= 0)).toBe(true);
    expect([...marks].sort((a, b) => a - b)).toEqual(marks);
    expect(src).toContain("1.55 * uPower");
  });

  it("includes three's tone-mapping and colorspace chunks", () => {
    expect(src).toContain("#include <tonemapping_fragment>");
    expect(src).toContain("#include <colorspace_fragment>");
  });
});

describe("createCrtMaterial", () => {
  it("configures the game texture and material flags", () => {
    const tex = makeTex();
    const m = createCrtMaterial(tex);
    expect(tex.colorSpace).toBe(THREE.SRGBColorSpace);
    expect(tex.minFilter).toBe(THREE.LinearFilter);
    expect(tex.magFilter).toBe(THREE.LinearFilter);
    expect(tex.generateMipmaps).toBe(false);
    expect(m.toneMapped).toBe(true);
    expect(m.fog).toBe(false);
    expect(m.transparent).toBe(false);
    expect(m.depthWrite).toBe(true);
    expect(m.uniforms.uTex!.value).toBe(tex);
    expect((m.uniforms.uRes!.value as THREE.Vector2).toArray()).toEqual([320, 240]);
    expect(m.uniforms.uBoot!.value).toBe(BOOT_DONE);
    expect(m.uniforms.uGhost!.value).toBe(0);
  });

  it("setFrame writes uniforms and sanitises non-finite input", () => {
    const m = createCrtMaterial(makeTex());
    m.setFrame(12.5, 0.4, 0.3, 0.7);
    expect(m.uniforms.uTime!.value).toBe(12.5);
    expect(m.uniforms.uPower!.value).toBe(0.4);
    expect(m.uniforms.uGlitch!.value).toBe(0.3);
    expect(m.uniforms.uBoot!.value).toBe(0.7);
    m.setFrame(Number.NaN, Number.NaN, Infinity, Number.NaN);
    for (const k of ["uTime", "uPower", "uGlitch", "uBoot"]) {
      expect(Number.isFinite(m.uniforms[k]!.value)).toBe(true);
    }
    m.setFrame(TIME_WRAP + 1, 5, -1, -2);
    expect(m.uniforms.uTime!.value).toBeCloseTo(1);
    expect(m.uniforms.uPower!.value).toBe(2);
    expect(m.uniforms.uGlitch!.value).toBe(0);
    expect(m.uniforms.uBoot!.value).toBe(0);
  });

  it("setReduceFlashing removes tearing, caps static and softens the frame flicker", () => {
    const m = createCrtMaterial(makeTex());
    m.setFrame(1, 1, 0.8, BOOT_DONE);
    expect(m.uniforms.uGlitch!.value).toBe(0.8);
    expect(m.uniforms.uStatic!.value).toBe(0.8);
    expect(m.uniforms.uFlicker!.value).toBe(0.04);
    m.setReduceFlashing(true);
    m.setFrame(1, 1, 0.8, BOOT_DONE);
    expect(m.uniforms.uGlitch!.value).toBe(0);
    expect(m.uniforms.uStatic!.value).toBeCloseTo(0.8 * 0.35, 10);
    expect(m.uniforms.uFlicker!.value).toBe(0.01);
    m.setReduceFlashing(false);
    m.setFrame(1, 1, 0.8, BOOT_DONE);
    expect(m.uniforms.uGlitch!.value).toBe(0.8);
    expect(m.uniforms.uFlicker!.value).toBe(0.04);
  });
  it("setGhost binds a texture and falls back to a black texture with zero strength", () => {
    const m = createCrtMaterial(makeTex());
    const ghost = makeTex();
    m.setGhost(ghost, 0.24);
    expect(m.uniforms.uGhostTex!.value).toBe(ghost);
    expect(m.uniforms.uGhost!.value).toBe(0.24);
    m.setGhost(null, 0.5);
    expect(m.uniforms.uGhostTex!.value).not.toBeNull();
    expect(m.uniforms.uGhost!.value).toBe(0);
  });

  it("setMarqueeReflection scales a warm linear colour", () => {
    const m = createCrtMaterial(makeTex());
    m.setMarqueeReflection(0.5);
    const v = m.uniforms.uMarquee!.value as THREE.Vector3;
    expect(v.x).toBeGreaterThan(v.y);
    expect(v.y).toBeGreaterThan(v.z);
    expect(v.x).toBeCloseTo(0.5, 5); // 0xff red channel = 1.0 linear
    m.setMarqueeReflection(0);
    expect(v.length()).toBe(0);
  });
});
