/**
 * Pure math for the Screen_Halo (Requirement 25, design "Change B"). It
 * mirrors the GLSL in `screenHalo.ts` so the falloff can be property-tested.
 * No Three.js, no DOM.
 *
 * Coordinates are halo-plane-local metres with the origin at the centre of the
 * screen opening (0.47 x 0.355, corner radius 0.02).
 */

/** Half-size of the screen opening, metres. */
export const OPENING_HALF_X = 0.235;
export const OPENING_HALF_Y = 0.1775;
export const OPENING_RADIUS = 0.02;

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

/**
 * Halo weight for signed distance `d` past the opening edge:
 * 0 inside the opening (`d <= 0`), `(1 - d / width)²` outside, reaching 0 at
 * `d >= width`. Always finite and in [0, 1]; NaN / non-positive width -> 0.
 */
export function haloFalloff(d: number, width: number): number {
  if (!(d > 0) || !(width > 0) || !Number.isFinite(width)) return 0;
  const t = 1 - d / width;
  if (!(t > 0)) return 0;
  const c = t > 1 ? 1 : t;
  return c * c;
}

/**
 * Game-image UV of the opening point nearest to `(px, py)`: the point is
 * clamped into the opening's bounding box and mapped to [0, 1] (v up).
 * Non-finite coordinates map to the centre (0.5). Writes into `out`.
 */
export function haloSampleUv(
  px: number,
  py: number,
  out: { u: number; v: number },
): { u: number; v: number } {
  const x = Number.isFinite(px) ? Math.min(Math.max(px, -OPENING_HALF_X), OPENING_HALF_X) : 0;
  const y = Number.isFinite(py) ? Math.min(Math.max(py, -OPENING_HALF_Y), OPENING_HALF_Y) : 0;
  out.u = x / (2 * OPENING_HALF_X) + 0.5;
  out.v = y / (2 * OPENING_HALF_Y) + 0.5;
  return out;
}
