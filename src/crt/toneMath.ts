/**
 * Soft_Knee highlight compression (Requirement 27.17-27.18, design "Fix D.3").
 * Pure; mirrored in the CRT fragment shader (`crtMaterial.ts`), which applies
 * it to the brightest channel of each pixel and scales all three channels by
 * the same factor (hue kept).
 *
 * Identity up to `KNEE`; above it, `knee + e * c / (c + e)` with
 * `e = x - knee`, `c = ceiling - knee`: continuous, slope 1 at the knee,
 * strictly increasing, and always below `ceiling`. No Three.js, no DOM.
 */
export const KNEE = 0.8;
export const KNEE_CEILING = 1.25;
/** Non-finite or negative input -> 0. */
function guard(x: number): number {
  return Number.isFinite(x) && x > 0 ? x : 0;
}
/** Soft-knee compressed value of `x`; finite, >= 0 (-0 becomes +0), below `ceiling` when `ceiling > knee`. */
export function softKnee(x: number, knee: number = KNEE, ceiling: number = KNEE_CEILING): number {
  const v = guard(x);
  if (v <= knee) return v;
  const e = v - knee;
  const c = ceiling - knee;
  if (!(c > 0)) return knee;
  return knee + (e * c) / (c + e);
}
/**
 * Scale factor applied to all channels for a pixel whose brightest channel is
 * `peak`: 1 at or below the knee, else `softKnee(peak) / peak`, in (0, 1].
 * Non-finite or negative peak -> 1 (the shader clamps such pixels first).
 */
export function softKneeScale(peak: number): number {
  const p = guard(peak);
  if (p <= KNEE) return 1;
  return softKnee(p) / p;
}
