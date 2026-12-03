// Reduce_Flashing display mappings (Requirement 28.6-28.8). PURE: no DOM, no
// Three.js. The sim (src/game/power.ts) keeps its deterministic random
// brownout flicker; these helpers map the sim's values to what the CRT, lights,
// marquee and atmosphere SHOW. With the setting off every mapping returns its
// input (clamped), so the original look is unchanged.
import { BROWNOUT_TIME, DIP_TIME } from "../game/power";
import { REDUCE_FLASHING } from "./config";

function clamp01(v: number): number {
  return Number.isFinite(v) ? (v < 0 ? 0 : v > 1 ? 1 : v) : 0;
}

/**
 * One smooth dip: 1 outside `[0, duration)`, otherwise
 * `1 - depth * (0.5 - 0.5 cos(2π e / duration))` — a raised cosine that falls
 * monotonically to `1 - depth` at mid-dip and rises monotonically back to 1,
 * with zero slope at both ends. Non-finite input gives 1. Result in [1 - depth, 1].
 */
export function smoothDip(elapsed: number, duration: number, depth: number): number {
  if (!(duration > 0) || !Number.isFinite(duration)) return 1;
  if (!(elapsed >= 0) || !(elapsed < duration)) return 1;
  const d = clamp01(depth);
  // Divide first: the phase is in [0, 1), so 2π·phase can't overflow even when
  // elapsed and duration are both near Number.MAX_VALUE (2π·elapsed would).
  const phase = elapsed / duration;
  const v = 1 - d * (0.5 - 0.5 * Math.cos(2 * Math.PI * phase));
  return Number.isFinite(v) ? (v < 1 - d ? 1 - d : v > 1 ? 1 : v) : 1;
}

/**
 * Displayed power for this frame.
 * - Off: the sim's `power`, clamped to [0, 1] (non-finite -> 1).
 * - On: the strobing flicker is replaced by timer-driven smooth dips: a hit
 *   (`brownoutT` counting down from BROWNOUT_TIME) gives one dip over
 *   REDUCE_FLASHING.dipSeconds; a last-life self-brownout (`lives === 1`,
 *   `dipT` counting down from DIP_TIME) gives a shallow dip over DIP_TIME.
 *   The sim's random power is ignored, so no strobe reaches the screen.
 * Always finite and in [0, 1].
 */
export function displayPower(power: number, brownoutT: number, dipT: number, lives: number, on: boolean): number {
  if (!on) return Number.isFinite(power) ? clamp01(power) : 1;
  let p = 1;
  if (Number.isFinite(brownoutT) && brownoutT > 0) {
    p = smoothDip(BROWNOUT_TIME - brownoutT, REDUCE_FLASHING.dipSeconds, REDUCE_FLASHING.dipDepth);
  }
  if (lives === 1 && Number.isFinite(dipT) && dipT > 0) {
    const s = smoothDip(DIP_TIME - dipT, DIP_TIME, REDUCE_FLASHING.selfDipDepth);
    if (s < p) p = s;
  }
  return clamp01(p);
}

/** CRT tearing / aberration amount: the glitch when off, none when on. In [0, 1]. */
export function glitchTear(glitch: number, on: boolean): number {
  return on ? 0 : clamp01(glitch);
}

/** CRT static amount: the glitch when off, a gentle capped share when on. In [0, 1]. */
export function glitchStatic(glitch: number, on: boolean): number {
  const g = clamp01(glitch);
  return on ? g * REDUCE_FLASHING.staticCap : g;
}

/** CRT frame-to-frame brightness flicker amplitude. */
export function crtFlicker(on: boolean): number {
  return on ? REDUCE_FLASHING.crtFlickerReduced : REDUCE_FLASHING.crtFlicker;
}

/**
 * Marquee failing-tube target level: the flicker factor when off; when on the
 * drop keeps only REDUCE_FLASHING.marqueeDepth of its depth (callers also
 * low-pass it at marqueeSmoothRate). In [0, 1].
 */
export function marqueeLevel(factor: number, on: boolean): number {
  const f = Number.isFinite(factor) ? clamp01(factor) : 1;
  return on ? 1 - (1 - f) * REDUCE_FLASHING.marqueeDepth : f;
}

/**
 * Gentle EXIT-sign buzz (on only): one smooth dim to `1 - exitDipDepth` over
 * the buzz, 1 outside it. `hold` (debug) pins the bottom of the dim. In [0, 1].
 */
export function gentleExitLevel(t: number, duration: number, hold: boolean): number {
  if (hold) return 1 - REDUCE_FLASHING.exitDipDepth;
  return smoothDip(t, duration, REDUCE_FLASHING.exitDipDepth);
}

/**
 * Gentle dead-screen haunt envelope (on only): one smooth swell
 * `level * sin(π t / duration)` with no stepped gating, 0 outside
 * `[0, duration)`. Used for both static and the ghost face. In [0, 1].
 */
export function gentleHaunt(t: number, duration: number, level: number): number {
  if (!(duration > 0) || !Number.isFinite(duration)) return 0;
  if (!(t >= 0) || !(t < duration)) return 0;
  return clamp01(clamp01(level) * Math.sin(Math.PI * (t / duration)));
}
