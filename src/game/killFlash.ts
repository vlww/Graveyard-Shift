// Warm kill-flash timing for the 2D game image (Requirement 24.1, 24.2). PURE:
// no DOM, no Three.js. An enemy kill only gives a faint warm tint on the game
// image; the strong red wash stays reserved for player hits (hitFlash.ts).
// render2d keeps the level locally, pokes it to 1 on an `explosionFlash`
// event, and decays it here using the `state.time` delta (seconds).

/** Overlay alpha of the warm tint at full level. */
export const KILL_FLASH_MAX_ALPHA = 0.08;
/** Seconds for a full-level flash to fade to nothing. */
export const KILL_FLASH_DURATION = 0.15;

function clamp01(v: number): number {
  return Number.isFinite(v) ? (v < 0 ? 0 : v > 1 ? 1 : v) : 0;
}

/**
 * Restart the flash. Always returns full level 1: repeat pokes restart the
 * fade instead of stacking, so the overlay still ends within
 * KILL_FLASH_DURATION of the latest kill.
 */
export function pokeKillFlash(_level: number): number {
  return 1;
}

/**
 * Decay `level` linearly by `dt` seconds over KILL_FLASH_DURATION, floored at
 * 0. A negative or non-finite `dt` holds; a non-finite level gives 0. Result
 * in [0, 1].
 */
export function decayKillFlash(level: number, dt: number): number {
  const l = clamp01(level);
  const d = Number.isFinite(dt) && dt > 0 ? dt : 0;
  return Math.max(0, l - d / KILL_FLASH_DURATION);
}

/** Overlay alpha for `level`: `clamp(level, 0, 1) * 0.08`, NaN -> 0. */
export function killFlashAlpha(level: number): number {
  return clamp01(level) * KILL_FLASH_MAX_ALPHA;
}
