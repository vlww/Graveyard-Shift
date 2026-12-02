// Ghost-in-the-glass strength (brief §8). Pure math, no DOM / Three.js, so the
// target and smoothing can be unit-tested. The ghost face texture itself is
// drawn by ghostFace.ts and composited in the CRT shader's glass layer (stage 8,
// unwarped uv), which keeps it a reflection on the glass rather than part of
// the game image.
import type { Phase } from "../game/types";

/** Blend strength per unit of danger (brief §8: 0.3 x danger). */
export const GHOST_DANGER_GAIN = 0.3;
/** Strength held for the whole game-over screen: the face lingers in the glass. */
export const GHOST_LINGER = GHOST_DANGER_GAIN * 0.8;
/** Exponential smoothing rates, 1/s. Fades in quicker than it fades out. */
export const GHOST_RISE_RATE = 3.5;
export const GHOST_FALL_RATE = 1.2;

/** Target ghost strength for a phase and the sim's (already smoothed) danger. */
export function ghostTarget(phase: Phase, danger: number): number {
  switch (phase) {
    case "night":
    case "playing": {
      const d = Number.isFinite(danger) ? Math.min(Math.max(danger, 0), 1) : 0;
      return GHOST_DANGER_GAIN * d;
    }
    case "gameOver":
    // The face lingers in the glass while the player writes their initials.
    case "initials":
      return GHOST_LINGER;
    default:
      return 0;
  }
}

/**
 * Move `current` toward `target` by exponential smoothing over `dt` seconds,
 * rising at GHOST_RISE_RATE and falling at GHOST_FALL_RATE. Always returns a
 * finite value in [0, 1]; non-finite inputs fall back to 0.
 */
export function smoothGhost(current: number, target: number, dt: number): number {
  const c = Number.isFinite(current) ? Math.min(Math.max(current, 0), 1) : 0;
  const t = Number.isFinite(target) ? Math.min(Math.max(target, 0), 1) : 0;
  const d = Number.isFinite(dt) ? Math.max(dt, 0) : 0;
  const rate = t > c ? GHOST_RISE_RATE : GHOST_FALL_RATE;
  const k = 1 - Math.exp(-rate * d);
  return c + (t - c) * k;
}
