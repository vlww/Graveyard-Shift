import * as THREE from "three";
import {
  BOOT_DURATION,
  BOOT_FLASH,
  BOOT_LINE_HALF,
  CORNER_RADIUS,
  CORNER_SOFT,
  GLASS_CORNER_RADIUS,
  GLASS_CORNER_SOFT,
} from "./barrel";
import { KNEE, KNEE_CEILING } from "./toneMath";
import { crtFlicker, glitchStatic, glitchTear } from "../atmosphere/flashing";

// The CRT screen shader (brief §6, design "CRT shader stages").
//
// A standard ShaderMaterial (not Raw): three r187 compiles it as GLSL ES 3.00
// (`#version 300 es`), injects precision, maps `gl_FragColor` to the output,
// and prepends the tone-mapping / output-colorspace functions used by the
// `<tonemapping_fragment>` and `<colorspace_fragment>` chunks at the end.
//
// Color: the game texture is an sRGB CanvasTexture of UNSIGNED_BYTE RGBA, so
// three uploads it as SRGB8_ALPHA8 (WebGLTextures.getInternalFormat) and the
// GPU decodes to LINEAR on sample. The shader works in linear light and outputs
// linear color; tone mapping and output encoding are applied by the chunks
// exactly as for the other materials (inside the EffectComposer the render
// target is linear and OutputPass does the final tone map + encode).
//
// Uniforms:
//   uTex       game texture (320x240, sRGB, linear filtering, no mipmaps)
//   uRes       game texture resolution in texels (vec2 320x240)
//   uTime      seconds, wrapped (see TIME_WRAP) to keep hash precision
//   uPower     brightness multiplier, 1 = nominal, < 1 during a brownout
//   uGlitch    0..1 tearing / aberration amount
//   uStatic    0..1 glitch static amount (equals uGlitch unless Reduce_Flashing)
//   uFlicker   frame-to-frame brightness flicker amplitude (0.04; 0.01 reduced)
//   uBoot      SECONDS since power-on. >= 1.4 shows the full picture. The
//              default (BOOT_DONE) is already complete.
//   uGhostTex  ghost-face reflection texture (task 16); a 1x1 black texture by default
//   uGhost     ghost reflection strength (caller passes 0.3 * danger); default 0
//   uMarquee   marquee reflection color * strength (linear RGB)

/** uTime is wrapped to this many seconds so hashes keep float precision. */
export const TIME_WRAP = 3600;

/** A uBoot value meaning "power-on finished". */
export const BOOT_DONE = 10;

/** Warm marquee reflection color (sRGB hex) and default strength. */
export const MARQUEE_COLOR = 0xff9a50;
export const MARQUEE_STRENGTH = 0.06;

export interface CrtMaterialOptions {
  /** Game texture resolution in texels. Default 320x240. */
  width?: number;
  height?: number;
  /** Marquee reflection color (sRGB hex) and strength. */
  marqueeColor?: number;
  marqueeStrength?: number;
}

export interface CrtMaterial extends THREE.ShaderMaterial {
  /**
   * Per-frame inputs. `time` seconds; `power` brightness (1 nominal);
   * `glitch` 0..1; `boot` seconds since power-on (>= 1.4 = full picture).
   * Non-finite values fall back to safe defaults so no NaN reaches the GPU.
   */
  setFrame(time: number, power: number, glitch: number, boot: number): void;
  /**
   * Reduce_Flashing (Requirement 28.8): when on, `glitch` drives no tearing or
   * aberration, only gentle capped static, and the frame flicker is reduced.
   * Off (default) keeps the original look.
   */
  setReduceFlashing(on: boolean): void;
  /** Ghost reflection texture (null = none) and strength (0.3 * danger). */
  setGhost(texture: THREE.Texture | null, strength: number): void;
  /** Marquee reflection strength and optional color (sRGB hex). */
  setMarqueeReflection(strength: number, color?: number): void;
}

const GLSL_BOOT_DURATION = BOOT_DURATION.toFixed(4);
const GLSL_BOOT_LINE_HALF = BOOT_LINE_HALF.toFixed(4);
const GLSL_BOOT_FLASH = BOOT_FLASH.toFixed(4);
const GLSL_CORNER_RADIUS = CORNER_RADIUS.toFixed(4);
const GLSL_KNEE = KNEE.toFixed(4);
const GLSL_KNEE_RANGE = (KNEE_CEILING - KNEE).toFixed(4);
const GLSL_CORNER_SOFT = CORNER_SOFT.toFixed(4);
const GLSL_GLASS_CORNER_RADIUS = GLASS_CORNER_RADIUS.toFixed(4);
const GLSL_GLASS_CORNER_SOFT = GLASS_CORNER_SOFT.toFixed(4);

export const CRT_VERTEX_SHADER = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

export const CRT_FRAGMENT_SHADER = /* glsl */ `
uniform sampler2D uTex;
uniform sampler2D uGhostTex;
uniform vec2 uRes;
uniform float uTime;
uniform float uPower;
uniform float uGlitch;
uniform float uStatic;
uniform float uFlicker;
uniform float uBoot;
uniform float uGhost;
uniform vec3 uMarquee;

varying vec2 vUv;

const float TAU = 6.28318530718;

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

// Explicit LOD 0: the texture has no mipmaps, and this avoids implicit
// derivatives inside the non-uniform "inside the tube" branch.
vec3 sampleTex(vec2 uv) {
  return textureLod(uTex, uv, 0.0).rgb;
}

// Rounded-rect corner mask in texel space (mirrored by cornerMask() in
// barrel.ts): 1 inside, 0 outside, soft edge of width soft texels.
float cornerMask(vec2 p01, float radius, float soft) {
  vec2 q = abs(p01 * uRes - 0.5 * uRes) - (0.5 * uRes - radius);
  float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - radius;
  return 1.0 - smoothstep(-soft, 0.0, d);
}

void main() {
  vec3 col = vec3(0.0);

  // 1. Barrel distortion. abs() keeps the pow base non-negative (brief §13).
  vec2 uv = vUv * 2.0 - 1.0;
  uv += uv * pow(max(abs(uv.yx) / vec2(5.5, 4.5), vec2(0.0)), vec2(2.0));
  uv = uv * 0.5 + 0.5;
  bool inside = uv.x >= 0.0 && uv.x <= 1.0 && uv.y >= 0.0 && uv.y <= 1.0;

  // Scanline coordinate and its screen-space rate (moire guard, stage 4).
  // Computed outside the branch so derivatives are well defined.
  float sl = uv.y * 240.0;
  float fw = fwidth(sl);
  float lineFade = 1.0 - smoothstep(0.35, 0.9, fw);

  if (inside) {
    // 2. Glitch: horizontal tearing in 70 bands, re-rolled ~12x per second.
    float band = floor(uv.y * 70.0);
    float tick = floor(uTime * 12.0);
    float tearOn = step(1.0 - 0.7 * uGlitch, hash12(vec2(band, tick + 17.0)));
    float tear = (hash12(vec2(band, tick)) - 0.5) * 0.09 * uGlitch * tearOn;
    tear += sin(uv.y * 31.0 + uTime * 23.0) * 0.0025 * uGlitch;
    vec2 guv = vec2(uv.x + tear, uv.y);

    // 3. Chromatic aberration + 4-tap phosphor bleed at 0.45.
    float ca = 0.0014 + 0.012 * uGlitch;
    col.r = sampleTex(guv + vec2(ca, 0.0)).r;
    col.g = sampleTex(guv).g;
    col.b = sampleTex(guv - vec2(ca, 0.0)).b;
    vec2 tx = 1.0 / uRes;
    vec3 bleed = sampleTex(guv + vec2(tx.x, 0.0)) + sampleTex(guv - vec2(tx.x, 0.0))
               + sampleTex(guv + vec2(0.0, tx.y)) + sampleTex(guv - vec2(0.0, tx.y));
    col += bleed * 0.25 * 0.45;

    // 4. 240 scanlines (phase shifted by half a line so texel centres are
    //    bright), faded out as fwidth grows to avoid moire; RGB aperture mask
    //    at 35% from gl_FragCoord.x, faded the same way.
    float s = 0.5 + 0.5 * cos((sl - 0.5) * TAU);
    col *= mix(1.0, s, 0.6 * lineFade);
    float m = mod(gl_FragCoord.x, 3.0);
    vec3 mask = vec3(step(m, 1.0), step(1.0, m) * step(m, 2.0), step(2.0, m));
    col *= mix(vec3(1.0), mask, 0.35 * lineFade);

    // 5. Vignette, 4% flicker, slow rolling band (5%), static.
    float vig = pow(clamp(16.0 * uv.x * uv.y * (1.0 - uv.x) * (1.0 - uv.y), 0.0, 1.0), 0.22);
    col *= vig;
    col *= (1.0 - uFlicker) + uFlicker * hash12(vec2(floor(uTime * 30.0), 3.7));
    float roll = max(sin((uv.y - uTime * 0.12) * 3.14159265), 0.0);
    col *= 1.0 + 0.05 * pow(roll, 8.0);
    float n = hash12(uv * uRes * 1.37 + vec2(fract(uTime * 7.13) * 431.0, fract(uTime * 3.71) * 173.0)) - 0.5;
    col += vec3(n * (0.032 + 0.22 * uStatic));
    col = max(col, vec3(0.0));

    // 6. Power-on: uBoot is seconds since power-on. A thin bright line at the
    //    centre expands vertically to the full picture by ${GLSL_BOOT_DURATION} s.
    if (uBoot < ${GLSL_BOOT_DURATION}) {
      float p = clamp(uBoot / ${GLSL_BOOT_DURATION}, 0.0, 1.0);
      float halfH = ${GLSL_BOOT_LINE_HALF} + (0.56 - ${GLSL_BOOT_LINE_HALF}) * p * p;
      float reveal = 1.0 - smoothstep(halfH, halfH + 0.01, abs(uv.y - 0.5));
      float q = 1.0 - p;
      float white = 1.0 - smoothstep(0.0, 0.35, p);
      col = mix(col, vec3(0.9), white) * (1.0 + ${GLSL_BOOT_FLASH} * q * q) * reveal;
    }

    // 6b. Rounded picture corners (tuning deviation, design "Tuning deviations
    //     (r187)"): the brief's barrel only bows the edges by ~1.6-2.4% at the
    //     corners, which reads as square at the play camera. A soft
    //     rounded-rect mask in game-texel space on the warped uv rounds the
    //     picture corners like reference 03. Mirrored by cornerMask() in barrel.ts.
    col *= cornerMask(uv, ${GLSL_CORNER_RADIUS}, ${GLSL_CORNER_SOFT});

    // 7. Brightness so the picture crosses the bloom threshold.
    col *= 1.55 * uPower;
  }

  // 8. Glass layer on the UNWARPED uv (also over the black tube corners).
  vec3 glass = vec3(0.006, 0.007, 0.009);
  float diag = vUv.x + (1.0 - vUv.y);
  glass += vec3(0.75, 0.82, 1.0) * 0.035 * (1.0 - smoothstep(0.0, 0.14, abs(diag - 0.42)));
  glass += vec3(0.75, 0.82, 1.0) * 0.008 * (1.0 - smoothstep(0.0, 0.9, diag));
  float mx = abs(vUv.x - 0.5) * 2.0;
  glass += uMarquee * smoothstep(0.82, 1.0, vUv.y) * (1.0 - 0.6 * mx * mx);
  // Ghost face (src/crt/ghostFace.ts): drawn into the upper-left of uGhostTex,
  // sampled at the UNWARPED vUv so it sits on the glass like a reflection (not
  // barrel-warped, not part of the game image or the screen-light sample).
  // Explicit LOD 0 (no mipmaps); strength clamped so it can never blow up.
  glass += clamp(textureLod(uGhostTex, vUv, 0.0).rgb, 0.0, 1.0) * clamp(uGhost, 0.0, 1.0);
  // The glass face follows the rounded tube (tuning deviation): outside it the
  // corners stay black, as in reference 03.
  col += glass * cornerMask(vUv, ${GLSL_GLASS_CORNER_RADIUS}, ${GLSL_GLASS_CORNER_SOFT});

  // Final NaN / Inf guard (brief §13): one bad pixel becomes a black hole
  // under bloom. Replace non-finite with 0, then clamp.
  if (any(isnan(col)) || any(isinf(col)) || col.r != col.r || col.g != col.g || col.b != col.b) {
    col = vec3(0.0);
  }
  // Soft_Knee (Requirement 27.17-27.18, src/crt/toneMath.ts): above the knee
  // the brightest channel rolls off toward the ceiling, and all channels get
  // the same factor so the hue is kept. Midtones (<= knee) are unchanged.
  col = max(col, vec3(0.0));
  float kneePeak = max(col.r, max(col.g, col.b));
  if (kneePeak > ${GLSL_KNEE}) {
    float kneeE = kneePeak - ${GLSL_KNEE};
    col *= (${GLSL_KNEE} + kneeE * ${GLSL_KNEE_RANGE} / (${GLSL_KNEE_RANGE} + kneeE)) / kneePeak;
  }
  col = clamp(col, 0.0, 8.0);

  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

function finiteOr(x: number, fallback: number): number {
  return Number.isFinite(x) ? x : fallback;
}

function clamp(x: number, lo: number, hi: number): number {
  return Math.min(Math.max(x, lo), hi);
}

/** 1x1 black texture so the ghost sampler is always bound to something valid. */
function createBlackTexture(): THREE.DataTexture {
  const t = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
  t.needsUpdate = true;
  return t;
}

/**
 * Ensure the game texture matches the design: sRGB, linear filters, no
 * mipmaps (brief §6). Sets `needsUpdate` only if something changed.
 */
function configureGameTexture(tex: THREE.Texture): void {
  let changed = false;
  if (tex.colorSpace !== THREE.SRGBColorSpace) {
    tex.colorSpace = THREE.SRGBColorSpace;
    changed = true;
  }
  if (tex.minFilter !== THREE.LinearFilter) {
    tex.minFilter = THREE.LinearFilter;
    changed = true;
  }
  if (tex.magFilter !== THREE.LinearFilter) {
    tex.magFilter = THREE.LinearFilter;
    changed = true;
  }
  if (tex.generateMipmaps) {
    tex.generateMipmaps = false;
    changed = true;
  }
  if (changed) tex.needsUpdate = true;
}

export function createCrtMaterial(gameTexture: THREE.Texture, opts: CrtMaterialOptions = {}): CrtMaterial {
  configureGameTexture(gameTexture);
  const blackTex = createBlackTexture();
  const marqueeColor = new THREE.Color(); // linear working space
  const marquee = new THREE.Vector3();

  const mat = new THREE.ShaderMaterial({
    name: "CrtMaterial",
    vertexShader: CRT_VERTEX_SHADER,
    fragmentShader: CRT_FRAGMENT_SHADER,
    uniforms: {
      uTex: { value: gameTexture },
      uGhostTex: { value: blackTex },
      uRes: { value: new THREE.Vector2(opts.width ?? 320, opts.height ?? 240) },
      uTime: { value: 0 },
      uPower: { value: 1 },
      uGlitch: { value: 0 },
      uStatic: { value: 0 },
      uFlicker: { value: crtFlicker(false) },
      uBoot: { value: BOOT_DONE },
      uGhost: { value: 0 },
      uMarquee: { value: marquee },
    },
    toneMapped: true,
    fog: false,
    transparent: false,
    depthWrite: true,
    depthTest: true,
  }) as CrtMaterial;
  let reduceFlashing = false;

  const u = mat.uniforms as {
    uGhostTex: { value: THREE.Texture };
    uTime: { value: number };
    uPower: { value: number };
    uGlitch: { value: number };
    uStatic: { value: number };
    uFlicker: { value: number };
    uBoot: { value: number };
    uGhost: { value: number };
  };

  mat.setFrame = (time, power, glitch, boot) => {
    const t = finiteOr(time, 0);
    u.uTime.value = ((t % TIME_WRAP) + TIME_WRAP) % TIME_WRAP;
    u.uPower.value = clamp(finiteOr(power, 1), 0, 2);
    const g = clamp(finiteOr(glitch, 0), 0, 1);
    u.uGlitch.value = glitchTear(g, reduceFlashing);
    u.uStatic.value = glitchStatic(g, reduceFlashing);
    u.uBoot.value = Math.max(finiteOr(boot, BOOT_DONE), 0);
  };

  mat.setReduceFlashing = (on) => {
    reduceFlashing = on === true;
    u.uFlicker.value = crtFlicker(reduceFlashing);
  };
  mat.setGhost = (texture, strength) => {
    u.uGhostTex.value = texture ?? blackTex;
    u.uGhost.value = texture ? clamp(finiteOr(strength, 0), 0, 1) : 0;
  };

  let mColor = opts.marqueeColor ?? MARQUEE_COLOR;
  mat.setMarqueeReflection = (strength, color) => {
    if (color !== undefined) mColor = color;
    marqueeColor.setHex(mColor, THREE.SRGBColorSpace); // -> linear
    const s = clamp(finiteOr(strength, 0), 0, 1);
    marquee.set(marqueeColor.r * s, marqueeColor.g * s, marqueeColor.b * s);
  };
  mat.setMarqueeReflection(opts.marqueeStrength ?? MARQUEE_STRENGTH);

  const baseDispose = mat.dispose.bind(mat);
  mat.dispose = () => {
    blackTex.dispose();
    baseDispose();
  };

  return mat;
}
