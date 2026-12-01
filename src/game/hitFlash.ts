// Red hit-flash timing for the 2D game image (brief §8 "the game image flashes
// red"). PURE: no DOM, no Three.js. render2d keeps the intensity locally, sets
// it to 1 when the main loop reports a `playerHit`, and decays it here using
// the `state.time` delta (seconds) between frames.

/** Seconds for a full-strength red flash to fade to nothing. */
export const HIT_FLASH_SECONDS = 0.3;
/** Overlay alpha of the red tint at full intensity. */
export const HIT_FLASH_MAX_ALPHA = 0.5;
/** Largest per-frame time step honored (a tab-restore gap can't skip ahead more). */
export const HIT_FLASH_MAX_DT = 0.1;

/**
 * Decay `intensity` (0..1) linearly by `dt` seconds over HIT_FLASH_SECONDS.
 * `dt` is clamped to [0, HIT_FLASH_MAX_DT] (a negative delta, e.g. a reset to
 * attract, holds). Non-finite inputs give 0 / hold. Result in [0, 1].
 */
export function decayHitFlash(intensity: number, dt: number): number {
  const i = Number.isFinite(intensity) ? Math.min(1, Math.max(0, intensity)) : 0;
  const d = Number.isFinite(dt) ? Math.min(HIT_FLASH_MAX_DT, Math.max(0, dt)) : 0;
  return Math.max(0, i - d / HIT_FLASH_SECONDS);
}

/** Overlay alpha for `intensity`, in [0, HIT_FLASH_MAX_ALPHA]. */
export function hitFlashAlpha(intensity: number): number {
  const i = Number.isFinite(intensity) ? Math.min(1, Math.max(0, intensity)) : 0;
  return i * HIT_FLASH_MAX_ALPHA;
}
