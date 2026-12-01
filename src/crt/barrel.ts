// Pure JS mirrors of the CRT shader's geometric/time curves
// (src/crt/crtMaterial.ts). The GLSL is the source of truth at runtime; these
// mirrors exist so the curves can be unit- and property-tested in Node, and
// they MUST stay in lock-step with the shader code that cites them.

/** Barrel strength divisors, brief §6: `uv += uv * (abs(uv.yx)/vec2(5.5,4.5))^2`. */
export const BARREL_K: readonly [number, number] = [5.5, 4.5];

/**
 * Mirror of shader stage 1 (barrel distortion). Maps an unwarped screen UV in
 * [0,1]^2 to the game-texture UV. Results outside [0,1]^2 are rendered black
 * by the shader, which forms the rounded tube corners.
 */
export function barrel(u: number, v: number): [number, number] {
  const x = u * 2 - 1;
  const y = v * 2 - 1;
  // abs() keeps the pow base non-negative (brief §13: never feed pow a
  // negative base). Note the swizzle: x is scaled by |y|, y by |x|.
  const ax = Math.abs(y) / BARREL_K[0];
  const ay = Math.abs(x) / BARREL_K[1];
  const wx = x + x * ax * ax;
  const wy = y + y * ay * ay;
  return [wx * 0.5 + 0.5, wy * 0.5 + 0.5];
}

/** True when a warped UV falls inside the picture (shader draws the tube). */
export function insideTube(uv: readonly [number, number]): boolean {
  return uv[0] >= 0 && uv[0] <= 1 && uv[1] >= 0 && uv[1] <= 1;
}

/**
 * Rounded picture-corner radius and soft-edge width, in game texels (of the
 * 320x240 texture). Tuning deviation (design "Tuning deviations (r187)").
 */
export const CORNER_RADIUS = 7;
export const CORNER_SOFT = 1.5;
/**
 * Rounded corner of the glass layer (stage 8) on the UNWARPED uv, in texels.
 * Larger than the picture radius so the glass face follows the tube shape and
 * the area outside both stays black instead of showing a square glass sheen.
 */
export const GLASS_CORNER_RADIUS = 12;
export const GLASS_CORNER_SOFT = 2;

/**
 * Mirror of the shader's rounded-rect corner mask (stages 6b and 8): a 0..1
 * multiplier, 1 away from the corners, 0 outside the rounded edge. `u`, `v`
 * in [0,1]; `radius`/`soft` and `w`, `h` in texels of the 320x240 picture.
 */
export function cornerMask(
  u: number,
  v: number,
  radius = CORNER_RADIUS,
  soft = CORNER_SOFT,
  w = 320,
  h = 240,
): number {
  const qx = Math.abs(u * w - 0.5 * w) - (0.5 * w - radius);
  const qy = Math.abs(v * h - 0.5 * h) - (0.5 * h - radius);
  const d = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - radius;
  return 1 - smoothstep(-soft, 0, d);
}

/** Duration of the power-on reveal, seconds (brief §6 stage 6). */
export const BOOT_DURATION = 1.4;

/** Thin-line half height at the very start of the reveal (fraction of picture). */
export const BOOT_LINE_HALF = 0.004;

/** Peak extra brightness multiplier at the start of the reveal. */
export const BOOT_FLASH = 2.5;

export interface PowerOnCurve {
  /** Half height of the visible band around the picture's centre line, in UV. */
  halfHeight: number;
  /** Brightness multiplier (> 1 early, exactly 1 once complete). */
  boost: number;
  /** 0..1 mix toward white for the early bright line (0 once complete). */
  white: number;
  /** True once the full picture is shown (boot >= BOOT_DURATION). */
  done: boolean;
}

/**
 * Mirror of shader stage 6 (power-on). `boot` is SECONDS since power-on.
 * Negative input is treated as 0 (start of the reveal). Non-finite input is
 * treated as complete, so a bad value shows the picture instead of a black or
 * NaN screen.
 *
 * Shape: progress p = clamp(boot / 1.4, 0, 1), eased e = p^2 (slow start so
 * the thin line lingers). The band half height goes from BOOT_LINE_HALF to
 * 0.56 (> 0.5 plus the soft edge, so the whole picture is visible at p = 1).
 * Boost decays as (1 - p)^2 from 1 + BOOT_FLASH to 1; white fades out over the
 * first 35%.
 */
export function powerOnCurve(boot: number): PowerOnCurve {
  if (!Number.isFinite(boot) || boot >= BOOT_DURATION) {
    return { halfHeight: 0.56, boost: 1, white: 0, done: true };
  }
  const p = Math.min(Math.max(boot / BOOT_DURATION, 0), 1);
  const e = p * p;
  const q = 1 - p;
  const halfHeight = BOOT_LINE_HALF + (0.56 - BOOT_LINE_HALF) * e;
  const boost = 1 + BOOT_FLASH * q * q;
  const w = 1 - smoothstep(0, 0.35, p);
  return { halfHeight, boost, white: w, done: false };
}

/**
 * Screen-light level during power-on, 0..1, so the room light comes up with
 * the picture (brief §5 `bootLight`). It is the visible picture fraction
 * (band height / full height) times the boot brightness boost, capped at 1:
 * about 0.03 at the thin line, ~0.46 halfway, 1 from ~85% of the reveal on.
 * Same input handling as `powerOnCurve` (negative -> 0, non-finite -> done).
 * Allocation-free (called every frame).
 */
export function bootLightLevel(boot: number): number {
  if (!Number.isFinite(boot) || boot >= BOOT_DURATION) return 1;
  const p = Math.min(Math.max(boot / BOOT_DURATION, 0), 1);
  const q = 1 - p;
  const halfHeight = BOOT_LINE_HALF + (0.56 - BOOT_LINE_HALF) * p * p;
  // The fading boost makes the raw product dip slightly in the first few
  // percent; floor it at the starting value so the level never decreases.
  const start = 2 * BOOT_LINE_HALF * (1 + BOOT_FLASH);
  const level = Math.max(start, 2 * halfHeight * (1 + BOOT_FLASH * q * q));
  return level < 1 ? level : 1;
}

/** GLSL smoothstep. */
export function smoothstep(e0: number, e1: number, x: number): number {
  const t = Math.min(Math.max((x - e0) / (e1 - e0), 0), 1);
  return t * t * (3 - 2 * t);
}

/**
 * Mirror of the stage-4 moiré guard: scanline/aperture contrast multiplier
 * given `fwidth(uv.y * 240)` (scanline periods per pixel). 1 when lines are
 * well resolved, 0 once a pixel spans most of a line period.
 */
export function scanlineFade(fw: number): number {
  if (!Number.isFinite(fw)) return 0;
  return 1 - smoothstep(0.35, 0.9, fw);
}
