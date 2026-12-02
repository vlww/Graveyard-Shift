/**
 * Screen_Halo (Requirement 25, design "Change B"): an additive plane just in
 * front of the bezel that lets the picture's light bleed a few centimetres
 * past the screen opening onto the bezel, so the close-up play view reads as
 * a glowing tube.
 *
 * - The plane is `(0.47 + 2W) x (0.355 + 2W)`, a child of the cabinet's bezel
 *   group, centred on the opening and 1.5 mm in front of the bezel face.
 * - Each fragment takes the signed distance to the rounded opening
 *   (`sdRoundRect`), weights it with `haloFalloff` (0 inside the opening, 1 at
 *   its edge, 0 at the plane's border) and colours it from a 40x30 copy of
 *   the game image sampled at the nearest opening point. The copy is made by
 *   one smoothed canvas `drawImage` (no `getImageData`), and the linear
 *   magnification of its texture gives the blur.
 * - The output is multiplied by `power x bootLight`, so the halo browns out
 *   and boots with the CRT. `pow` inputs are clamped and the result is
 *   NaN/Inf-guarded and clamped, so nothing invalid reaches the bloom pass
 *   (brief §13).
 *
 * `haloMath.ts` mirrors the shader math for tests. `refresh()` and
 * `setFrame()` are allocation-free.
 */
import * as THREE from "three";

import { SCREEN } from "../scene/cabinetParts";
import { OPENING_HALF_X, OPENING_HALF_Y, OPENING_RADIUS } from "./haloMath";

/** Halo reach past the opening edge, metres (the bezel border is 0.065-0.075 m). */
export const HALO_WIDTH = 0.04;
/** Halo brightness at the opening edge relative to the game image. Tuned at checkpoint 21.9. */
export const HALO_GAIN = 0.6;
/** Size of the blurred game-image copy. */
export const HALO_TEX = { w: 40, h: 30 } as const;
/** Distance in front of the bezel face, metres. */
export const HALO_Z = 0.0015;
/** Output clamp (linear HDR), keeps the bloom input bounded. */
export const HALO_MAX = 4;

export interface ScreenHalo {
  /** Child of the bezel group (the caller adds it). */
  readonly mesh: THREE.Mesh;
  readonly material: THREE.ShaderMaterial;
  /** Copy the game canvas into the 40x30 halo texture. */
  refresh(): void;
  /** Brownout and boot level for this frame. */
  setFrame(power: number, bootLight: number): void;
}

const f = (n: number): string => n.toFixed(6);

const VERTEX = /* glsl */ `
varying vec2 vPos;
void main() {
  vPos = position.xy;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const FRAGMENT = /* glsl */ `
uniform sampler2D uHaloTex;
uniform float uLevel;
uniform float uGain;
uniform float uWidth;
varying vec2 vPos;

void main() {
  const vec2 h = vec2(${f(OPENING_HALF_X)}, ${f(OPENING_HALF_Y)});
  const float r = ${f(OPENING_RADIUS)};
  // Signed distance to the rounded opening (> 0 outside), as sdRoundRect.
  vec2 q = abs(vPos) - (h - r);
  float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
  // haloFalloff: 0 inside, (1 - d/W)^2 outside; pow input clamped >= 0.
  float t = clamp(1.0 - d / max(uWidth, 1e-4), 0.0, 1.0);
  float w = d > 0.0 ? pow(max(t, 0.0), 2.0) : 0.0;
  // haloSampleUv: nearest opening point, mapped to the game image.
  vec2 uv = clamp(vPos, -h, h) / (2.0 * h) + 0.5;
  vec3 c = texture2D(uHaloTex, uv).rgb;
  vec3 col = c * (w * max(uGain, 0.0) * clamp(uLevel, 0.0, 1.0));
  if (any(isnan(col)) || any(isinf(col)) || col.r != col.r || col.g != col.g || col.b != col.b) {
    col = vec3(0.0);
  }
  col = clamp(col, 0.0, ${f(HALO_MAX)});
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

function clamp01(v: number): number {
  return Number.isFinite(v) ? (v < 0 ? 0 : v > 1 ? 1 : v) : 0;
}

export function createScreenHalo(gameCanvas: HTMLCanvasElement): ScreenHalo {
  const canvas = document.createElement("canvas");
  canvas.width = HALO_TEX.w;
  canvas.height = HALO_TEX.h;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.name = "ScreenHaloTex";
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.generateMipmaps = false;

  const material = new THREE.ShaderMaterial({
    name: "ScreenHaloMaterial",
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    uniforms: {
      uHaloTex: { value: tex },
      uLevel: { value: 0 },
      uGain: { value: HALO_GAIN },
      uWidth: { value: HALO_WIDTH },
    },
    blending: THREE.AdditiveBlending,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    toneMapped: true,
    fog: false,
  });
  const uLevel = material.uniforms["uLevel"]!;

  const geom = new THREE.PlaneGeometry(SCREEN.width + 2 * HALO_WIDTH, SCREEN.height + 2 * HALO_WIDTH);
  const mesh = new THREE.Mesh(geom, material);
  mesh.name = "ScreenHalo";
  mesh.position.set(0, SCREEN.offsetY, HALO_Z);
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.frustumCulled = true;

  return {
    mesh,
    material,
    refresh(): void {
      if (!ctx) return;
      ctx.drawImage(gameCanvas, 0, 0, HALO_TEX.w, HALO_TEX.h);
      tex.needsUpdate = true;
    },
    setFrame(power: number, bootLight: number): void {
      uLevel.value = clamp01(power) * clamp01(bootLight);
    },
  };
}
