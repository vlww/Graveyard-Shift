/**
 * Pure math for the Screen_Halo (Requirement 27, design "Fix D.1"). It mirrors
 * the GLSL in `screenHalo.ts` so the falloff can be property-tested.
 * No Three.js, no DOM.
 *
 * The halo is a featureless glow: it never samples the game image. Its weight
 * is a two-part rounded-rect distance falloff (a near part over ~8 cm and a
 * much fainter far part over ~25 cm), its color is the smoothed screen-light
 * color, and its level is the smoothed screen intensity `I` scaled by
 * `GLOW_GAIN` and the Glow_View_Gain (mainly visible in the play view).
 *
 * Coordinates are halo-plane-local metres with the origin at the centre of the
 * screen opening (0.47 x 0.355, corner radius 0.02).
 */
/** Half-size of the screen opening, metres. */
export const OPENING_HALF_X = 0.235;
export const OPENING_HALF_Y = 0.1775;
export const OPENING_RADIUS = 0.02;
/** Near falloff reaches 0 this far past the opening edge, metres. */
export const GLOW_NEAR_WIDTH = 0.08;
/** Far falloff reaches 0 this far past the opening edge, metres. */
export const GLOW_FAR_WIDTH = 0.25;
/** Share of the far part at the opening edge (the near part gets the rest). */
export const GLOW_FAR_WEIGHT = 0.15;
/** Glow_View_Gain at Play_Progress 0 (attract view). Tuned at checkpoint 24.7. */
export const GLOW_ATTRACT_GAIN = 0.35;
/** Scales the smoothed `I` (about 0.35..5.85) into halo units. Tuned at checkpoint 24.7. */
export const GLOW_GAIN = 0.25;
/** Output clamp (linear HDR), keeps the bloom input bounded. */
export const GLOW_MAX = 4;
/**
 * Signed distance from `(px, py)` to a rounded rectangle centred at the origin
 * with half-size `(hx, hy)` and corner radius `r`: < 0 inside, 0 on the edge,
 * > 0 outside. Non-finite input gives NaN (callers guard it).
 */
export function sdRoundRect(px: number, py: number, hx: number, hy: number, r: number): number {
  const qx = Math.abs(px) - (hx - r);
  const qy = Math.abs(py) - (hy - r);
  const ox = Math.max(qx, 0);
  const oy = Math.max(qy, 0);
  return Math.hypot(ox, oy) + Math.min(Math.max(qx, qy), 0) - r;
}
function clamp01(v: number): number {
  return Number.isFinite(v) ? (v < 0 ? 0 : v > 1 ? 1 : v) : 0;
}
/** `t'²` with `t' = clamp(t, 0, 1)`; NaN -> 0. */
function smooth(t: number): number {
  const c = clamp01(t);
  return c * c;
}
/**
 * Glow_Falloff for signed distance `d` past the opening edge:
 * 0 inside the opening (`d <= 0`, and NaN), otherwise
 * `(1 - FAR_WEIGHT) * near + FAR_WEIGHT * far` with
 * `near = (1 - d / 0.08)²` and `far = (1 - d / 0.25)²` (each clamped to [0, 1]).
 * 1 as `d -> 0+`, at most 0.15 for `d >= 0.08`, 0 for `d >= 0.25`; always
 * finite, in [0, 1], and non-increasing in `d`.
 */
export function glowFalloff(d: number): number {
  if (!(d > 0)) return 0;
  if (d === Number.POSITIVE_INFINITY) return 0;
  const near = smooth(1 - d / GLOW_NEAR_WIDTH);
  const far = smooth(1 - d / GLOW_FAR_WIDTH);
  return (1 - GLOW_FAR_WEIGHT) * near + GLOW_FAR_WEIGHT * far;
}
/**
 * Glow_View_Gain: `GLOW_ATTRACT_GAIN + (1 - GLOW_ATTRACT_GAIN) * q` with
 * `q = clamp(p, 0, 1)` (non-finite -> 0). In [GLOW_ATTRACT_GAIN, 1].
 */
export function glowViewGain(p: number): number {
  return GLOW_ATTRACT_GAIN + (1 - GLOW_ATTRACT_GAIN) * clamp01(p);
}
/**
 * Halo level for the shader uniform: `max(I, 0) * GLOW_GAIN * glowViewGain(p)`,
 * capped at `GLOW_MAX`. Non-finite `I` counts as 0. Always finite, in
 * [0, GLOW_MAX].
 */
export function glowLevel(intensity: number, p: number): number {
  const i = Number.isFinite(intensity) && intensity > 0 ? intensity : 0;
  const v = i * GLOW_GAIN * glowViewGain(p);
  return v > GLOW_MAX ? GLOW_MAX : v;
}
