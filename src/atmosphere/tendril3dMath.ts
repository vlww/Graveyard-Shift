// 3D floor tendrils: the pure parts (feature brief 2 §1.3, Requirement 33).
//
// PURE: no DOM, no Three.js. src/scene/tendrils3d.ts builds the tubes and
// mirrors `tipScale` and `swayOffset` in GLSL; this module decides:
//
// - `tubeGrowth`: share of a tube's full length that is grown, from
//   Display_Creep and the last-life factor (33.2, 33.5).
// - `tubeDrawCount`: the `setDrawRange` index count for a grown length (33.2).
// - `tubeRadius`: the baked taper (~0.018 m base -> ~0.002 m tip) (33.1).
// - `tipScale`: the growing tip narrows to a point (no blunt pipe ends).
// - `swayOffset`: the vertex bend, at most `TENDRIL_REACH.tubeSway` (33.4).
import { TENDRIL_REACH, TENDRIL_TUBES } from "./config";

function finiteOr(x: number, fallback: number): number {
  return Number.isFinite(x) ? x : fallback;
}
function clamp01(x: number): number {
  const v = finiteOr(x, 0);
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/**
 * Grown share of a tube's full length, in [0, 1].
 *
 *   ramp = smoothstep(start, start + span, clamp(creep, 0, 1))
 *   f    = ramp x (reachShare + (1 - reachShare) x clamp(lastLife, 0, 1))
 *
 * `reachShare` is the share of the path reachable without the last life (1 for
 * ordinary tubes; < 1 for the two that hook the hero's legs). With
 * `start >= 0` this is 0 at creep 0, and it is non-decreasing in creep and in
 * lastLife. Non-finite inputs count as 0 (span <= 0 acts as a step at start).
 */
export function tubeGrowth(displayCreep: number, lastLife: number, start: number, span: number, reachShare = 1): number {
  const c = clamp01(displayCreep);
  const s = Math.max(0, finiteOr(start, 0));
  const w = finiteOr(span, 0);
  let ramp: number;
  if (!(w > 0)) ramp = c > s ? 1 : 0;
  else {
    const t = clamp01((c - s) / w);
    ramp = t * t * (3 - 2 * t);
  }
  if (c <= 0) ramp = 0;
  const r = clamp01(finiteOr(reachShare, 1));
  return clamp01(ramp * (r + (1 - r) * clamp01(lastLife)));
}

/**
 * `setDrawRange` index count for a tube built as `TubeGeometry(…, tubular,
 * …, radial)` (6 indices per quad, rings in order from the base): enough whole
 * segments to cover `fraction` of the length, rounded up. A multiple of 6, in
 * [0, tubular x radial x 6]; 0 when fraction <= 0; non-decreasing in fraction.
 */
export function tubeDrawCount(fraction: number, tubular: number, radial: number): number {
  const tub = Math.max(0, Math.floor(finiteOr(tubular, 0)));
  const rad = Math.max(0, Math.floor(finiteOr(radial, 0)));
  const f = clamp01(fraction);
  if (f <= 0 || tub === 0 || rad === 0) return 0;
  const segs = Math.min(tub, Math.ceil(f * tub - 1e-9));
  return Math.max(0, segs) * rad * 6;
}

/**
 * Baked radius at arc share u in [0, 1] along a tube of `length` meters:
 * `end + (start - end)(1 - u)^taperPow`, times a knotty bulge that is 0 at both
 * ends. Exactly ~`tubeRadiusStart` at u = 0 and `tubeRadiusEnd` at u = 1;
 * always > 0 and finite.
 */
export function tubeRadius(u: number, length: number, phase: number): number {
  const t = clamp01(u);
  const s = t * Math.max(0, finiteOr(length, 0));
  const p = finiteOr(phase, 0);
  const r0 = TENDRIL_REACH.tubeRadiusStart;
  const r1 = TENDRIL_REACH.tubeRadiusEnd;
  const base = r1 + (r0 - r1) * Math.pow(1 - t, TENDRIL_TUBES.taperPow);
  const env = 4 * t * (1 - t);
  const knot = 0.6 * Math.sin(s * 23 + p) + 0.4 * Math.sin(s * 41 + 2 * p);
  // Fine annular ribbing (~5 cm), so the glint breaks up like a worm's skin.
  const rib = Math.sin(s * TENDRIL_TUBES.ribWave + 3 * p);
  return base * (1 + TENDRIL_TUBES.bulge * env * knot + TENDRIL_TUBES.rib * env * rib);
}

/**
 * Radius multiplier at arc length `s` (m) when `grown` meters are grown: 1
 * well behind the tip, easing to 0 at the tip and beyond. In [0, 1].
 * GLSL mirror in src/scene/tendrils3d.ts.
 */
export function tipScale(s: number, grown: number, tipLength: number = TENDRIL_TUBES.tipLength): number {
  const L = Math.max(1e-4, finiteOr(tipLength, 1e-4));
  const k = clamp01((finiteOr(grown, 0) - finiteOr(s, 0)) / L);
  return k * (2 - k);
}

/** A machine's floor pose (world x, z; yaw about +Y as in Object3D.rotation.y). */
export interface FloorPose {
  x: number;
  z: number;
  yaw: number;
}

/**
 * Horizontal distance (m) from world (x, z) to a cabinet's floor footprint
 * (TENDRIL_TUBES.footprint in its local frame); 0 inside. Non-finite -> 0.
 */
export function footprintDistance(x: number, z: number, pose: FloorPose): number {
  const F = TENDRIL_TUBES.footprint;
  const dx = finiteOr(x, 0) - finiteOr(pose.x, 0);
  const dz = finiteOr(z, 0) - finiteOr(pose.z, 0);
  const yaw = finiteOr(pose.yaw, 0);
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  // Inverse of the yaw rotation (local -> world is x = lx c + lz s, z = -lx s + lz c).
  const lx = dx * c - dz * s;
  const lz = dx * s + dz * c;
  const ex = Math.max(Math.abs(lx) - F.halfWidth, 0);
  const ez = Math.max(F.zMin - lz, lz - F.zMax, 0);
  return Math.hypot(ex, ez);
}

export interface Vec3Out {
  x: number;
  y: number;
  z: number;
}

/**
 * Sway offset (m) at arc length `s` of a tube with `grown` meters grown, at
 * time `t` (s), written into `out` (no allocation). Amplitude
 * `tubeSway x (s / grown)^1.5` (0 at the anchored base), direction
 * `(0.9 cos a, 0.2 (1 + sin b), 0.9 sin a)`, whose length is <= sqrt(0.81 +
 * 0.16) < 1, so |offset| <= tubeSway; y >= 0 (never pushed into the floor).
 * Non-finite inputs give 0 offsets. GLSL mirror in src/scene/tendrils3d.ts.
 */
export function swayOffset(s: number, grown: number, t: number, phase: number, out: Vec3Out): Vec3Out {
  const g = Math.max(1e-3, finiteOr(grown, 0));
  const ss = finiteOr(s, 0);
  const u = clamp01(ss / g);
  const amp = TENDRIL_REACH.tubeSway * u * Math.sqrt(u);
  const tt = finiteOr(t, 0);
  const p = finiteOr(phase, 0);
  // Huge finite inputs can overflow the angles to Infinity (cos -> NaN).
  const a = finiteOr(tt * TENDRIL_TUBES.swayRate + ss * TENDRIL_TUBES.swayWave + p, 0);
  const b = finiteOr(tt * TENDRIL_TUBES.swayRate2 + ss * 2.3 + 1.7 * p, 0);
  out.x = amp * 0.9 * Math.cos(a);
  out.y = amp * 0.2 * (1 + Math.sin(b));
  out.z = amp * 0.9 * Math.sin(a);
  return out;
}
