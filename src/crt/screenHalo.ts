/**
 * Screen_Halo (Requirement 27, design "Fix D.1"): a featureless additive glow
 * around the screen opening, so the tube seems to light the bezel and the dark
 * air around it, mainly in the close-up play view.
 *
 * - The halo never samples the game texture (or any copy of it), so no
 *   sprite, text or shape can appear outside the screen.
 * - The plane is `(0.47 + 2 * 0.25) x (0.355 + 2 * 0.25)` = 0.97 x 0.855 m, a
 *   child of the cabinet's bezel group, centred on the opening and 1.5 mm in
 *   front of the bezel face. Additive, `depthWrite` off, `depthTest` on (the
 *   side panels and marquee housing occlude the parts behind them).
 * - Each fragment takes the signed distance to the rounded opening
 *   (`sdRoundRect`) and weights it with the two-part `glowFalloff`: 0 inside
 *   the opening, 1 at its edge, a near part over 8 cm plus a faint far part
 *   over 25 cm.
 * - Color is the smoothed screen-light color (before the Room_Pulse tint);
 *   level is `glowLevel(I, playProgress)`, computed on the CPU, so the shader
 *   only receives finite values. The result is NaN-guarded and clamped to
 *   `[0, GLOW_MAX]` before the bloom pass (brief §13).
 *
 * `haloMath.ts` mirrors the shader math for tests. `setFrame()` copies into
 * the existing uniforms and allocates nothing.
 */
import * as THREE from "three";
import { SCREEN } from "../scene/cabinetParts";
import {
  GLOW_FAR_WEIGHT,
  GLOW_FAR_WIDTH,
  GLOW_MAX,
  GLOW_NEAR_WIDTH,
  OPENING_HALF_X,
  OPENING_HALF_Y,
  OPENING_RADIUS,
  glowLevel,
} from "./haloMath";
/** Distance in front of the bezel face, metres. */
export const HALO_Z = 0.0015;
/** Halo plane size, metres: the opening plus the far falloff on every side. */
export const HALO_PLANE = {
  w: SCREEN.width + 2 * GLOW_FAR_WIDTH,
  h: SCREEN.height + 2 * GLOW_FAR_WIDTH,
} as const;
/** Minimal color shape read by `setFrame` (a THREE.Color fits). */
export interface GlowColor {
  readonly r: number;
  readonly g: number;
  readonly b: number;
}
export interface ScreenHalo {
  /** Child of the bezel group (the caller adds it). */
  readonly mesh: THREE.Mesh;
  readonly material: THREE.ShaderMaterial;
  /**
   * Per-frame drive: the smoothed screen-light color (linear), the smoothed
   * screen intensity `I` (already including power and boot), and the camera
   * Play_Progress in [0, 1].
   */
  setFrame(color: GlowColor, intensity: number, playProgress: number): void;
}
const f = (n: number): string => n.toFixed(6);
const VERTEX = /* glsl */ `
varying vec2 vPos;
void main() {
  vPos = position.xy;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;
export const HALO_FRAGMENT = /* glsl */ `
uniform vec3 uColor;
uniform float uLevel;
varying vec2 vPos;
void main() {
  const vec2 h = vec2(${f(OPENING_HALF_X)}, ${f(OPENING_HALF_Y)});
  const float r = ${f(OPENING_RADIUS)};
  // Signed distance to the rounded opening (> 0 outside), as sdRoundRect.
  vec2 q = abs(vPos) - (h - r);
  float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
  vec3 col = vec3(0.0);
  // glowFalloff: zero inside the opening (and for NaN d).
  if (d > 0.0) {
    float tn = clamp(1.0 - d / ${f(GLOW_NEAR_WIDTH)}, 0.0, 1.0);
    float tf = clamp(1.0 - d / ${f(GLOW_FAR_WIDTH)}, 0.0, 1.0);
    float w = ${f(1 - GLOW_FAR_WEIGHT)} * tn * tn + ${f(GLOW_FAR_WEIGHT)} * tf * tf;
    col = max(uColor, vec3(0.0)) * (max(uLevel, 0.0) * w);
  }
  if (any(isnan(col)) || any(isinf(col)) || col.r != col.r || col.g != col.g || col.b != col.b) {
    col = vec3(0.0);
  }
  col = clamp(col, 0.0, ${f(GLOW_MAX)});
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;
function finite01(v: number): number {
  return Number.isFinite(v) ? (v < 0 ? 0 : v > 1 ? 1 : v) : 0;
}
export function createScreenHalo(): ScreenHalo {
  const material = new THREE.ShaderMaterial({
    name: "ScreenHaloMaterial",
    vertexShader: VERTEX,
    fragmentShader: HALO_FRAGMENT,
    uniforms: {
      uColor: { value: new THREE.Color(0, 0, 0) },
      uLevel: { value: 0 },
    },
    blending: THREE.AdditiveBlending,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    toneMapped: true,
    fog: false,
  });
  const uColor = material.uniforms["uColor"]!.value as THREE.Color;
  const uLevel = material.uniforms["uLevel"]!;
  const geom = new THREE.PlaneGeometry(HALO_PLANE.w, HALO_PLANE.h);
  const mesh = new THREE.Mesh(geom, material);
  mesh.name = "ScreenHalo";
  mesh.position.set(0, SCREEN.offsetY, HALO_Z);
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.frustumCulled = true;
  return {
    mesh,
    material,
    setFrame(color: GlowColor, intensity: number, playProgress: number): void {
      uColor.setRGB(finite01(color.r), finite01(color.g), finite01(color.b));
      uLevel.value = glowLevel(intensity, playProgress);
    },
  };
}
