// Creeping darkness: the creep value (feature brief 2 §1.1, Requirement 31).
//
// PURE: no DOM, no Three.js. `stepCreep` advances one frame of the creep value
// from the screen luminance, lives, phase, night window and kill count. The
// tendril visuals (tasks 29/30) read `displayCreep`, the smoothed follower.
//
// Modes (the game-over sequence is a small state machine so "rise, hold, ease
// back to 0.15, then grow normally" is explicit):
//
//   "normal"  growth +0.006/s (x1.6 in the night window), minus light recoil
//             max(0, lum - 0.12) x 0.9 per second, minus 0.04 per kill.
//   "rise"    entered when the phase becomes "gameOver": creep goes from its
//             value at entry to 1.0 over 2 s (ease-out, so it rises quickly),
//             then holds at 1.0 for the rest of the game-over screen.
//   "ease"    entered when the phase leaves "gameOver" (mode "rise") for any
//             phase except "initials": "attract", or "coinInserted" for a
//             quick replay (Requirement 54.9). Creep goes from its value at
//             entry (1.0) to 0.15 over 6 s (smoothstep). When the 6 s are up
//             the mode returns to "normal" and creep grows normally from 0.15.
//             The ease runs to completion in every phase except "gameOver"
//             (a coin during the ease keeps easing; design conflict 13).
//
// Light and kills are ignored during "rise" and "ease" (scripted curves).
//
// Per-lives floor: after every branch creep is raised to `livesMinimum(lives)`
// (3 -> 0, 2 -> 0.30, 1 -> 0.65). It applies in EVERY phase. In real play the
// floor never fights the scripted curves: attract always has 3 lives (floor 0,
// below the 0.15 ease target) and game over has 0 lives, which maps to the
// 1-life floor 0.65, below the rise toward 1.0.
//
// Help pause: callers pass `simDt(state, dt)` (src/game/help.ts), which is 0
// while help is open. A `dt <= 0` step advances nothing (no growth, no kill
// recoil, no timer advance, no mode change, no display follow; only the floor
// is enforced), so creep, displayCreep and the game-over timers freeze with the
// sim and resume exactly.
//
// `reduceFlashing` is accepted but does not change the creep value: the rules
// stay the same for every player (fairness), and the visible flinch is already
// a 0.6 s exponential follow rather than a jump.

import type { Phase } from "../game/types";
import { CREEP } from "./config";

export type CreepMode = "normal" | "rise" | "ease";

export interface CreepInputs {
  /** Average screen luminance, 0-1, from the screen sampler. */
  screenLuminance: number;
  /** Lives left (the sim's `state.lives`). */
  lives: number;
  /** The sim's phase. */
  phase: Phase;
  /** True inside the night window (§5): growth x1.6. */
  isNightWindow: boolean;
  /** Reduce_Flashing setting (does not change the creep value; see header). */
  reduceFlashing: boolean;
  /** Number of enemy kills this frame (each subtracts 0.04 at once). */
  kills: number;
}

export interface CreepState {
  /** Creep value in [0, 1]. */
  creep: number;
  /** Follows `creep` with time constant CREEP.displayTau; drives visuals. */
  displayCreep: number;
  /** Current mode (see header). */
  mode: CreepMode;
  /** Seconds into the current "rise" or "ease" (0 in "normal"). */
  modeT: number;
  /** Creep at the start of the current "rise" or "ease". */
  modeFrom: number;
}

/** Largest step the update integrates; larger dt is clamped. */
export const CREEP_MAX_DT = 0.05;

export function createCreepState(): CreepState {
  return { creep: 0, displayCreep: 0, mode: "normal", modeT: 0, modeFrom: 0 };
}

function clamp01(v: number): number {
  return Number.isFinite(v) ? (v < 0 ? 0 : v > 1 ? 1 : v) : 0;
}

/**
 * Minimum creep for `lives`: 3+ -> 0, 2 -> 0.30, 1 or fewer (game over has 0)
 * -> 0.65. Non-integer lives round down; non-finite lives -> 0.
 */
export function livesMinimum(lives: number): number {
  if (!Number.isFinite(lives)) return 0;
  const l = Math.floor(lives);
  const key = l >= 3 ? 3 : l <= 1 ? 1 : 2;
  return CREEP.livesMin[key] ?? 0;
}

/** Ease-out quad, u in [0, 1]. */
function easeOut(u: number): number {
  return 1 - (1 - u) * (1 - u);
}

/** Smoothstep, u in [0, 1]. */
function smooth(u: number): number {
  return u * u * (3 - 2 * u);
}

/**
 * Advance the creep by one frame. Returns `out` (a fresh object by default;
 * pass a reused object, which may be `state` itself, to avoid per-frame
 * allocation). `dt` is clamped to [0, CREEP_MAX_DT]; non-finite inputs are
 * sanitized, so the result is always finite and within [0, 1].
 */
export function stepCreep(
  state: CreepState,
  dt: number,
  inputs: CreepInputs,
  out: CreepState = createCreepState(),
): CreepState {
  const h = Number.isFinite(dt) ? (dt < 0 ? 0 : dt > CREEP_MAX_DT ? CREEP_MAX_DT : dt) : 0;
  let c = clamp01(state.creep);
  let disp = clamp01(state.displayCreep);
  let mode: CreepMode = state.mode === "rise" || state.mode === "ease" ? state.mode : "normal";
  let t = Number.isFinite(state.modeT) && state.modeT > 0 ? state.modeT : 0;
  let from = clamp01(state.modeFrom);

  if (h > 0) {
    const phase = inputs.phase;
    // Mode transitions.
    if (phase === "gameOver") {
      if (mode !== "rise") {
        mode = "rise";
        t = 0;
        from = c;
      }
    } else if (mode === "rise") {
      // Leaving game over ends it, to attract or straight into a quick replay
      // (Requirement 54.9): ease back to 0.15. Initials_Entry is not an end.
      if (phase !== "initials") {
        mode = "ease";
        t = 0;
        from = c;
      } else {
        mode = "normal";
      }
    }
    // An ease runs to completion in every phase except gameOver (which
    // re-enters the rise above), so a coin or a replay keeps easing.

    if (mode === "rise") {
      t = Math.min(t + h, CREEP.gameOverRiseSeconds);
      c = from + (CREEP.gameOverRise - from) * easeOut(t / CREEP.gameOverRiseSeconds);
    } else if (mode === "ease") {
      t = Math.min(t + h, CREEP.attractEaseSeconds);
      c = from + (CREEP.attractEase - from) * smooth(t / CREEP.attractEaseSeconds);
      if (t >= CREEP.attractEaseSeconds) {
        mode = "normal";
        t = 0;
      }
    } else {
      const growth = CREEP.baseGrowth * (inputs.isNightWindow === true ? CREEP.nightMultiplier : 1);
      const lum = clamp01(inputs.screenLuminance);
      const recoil = Math.max(0, lum - CREEP.recoilLumKnee) * CREEP.recoilGain;
      c += (growth - recoil) * h;
      const k = inputs.kills;
      if (Number.isFinite(k) && k > 0) c -= CREEP.killRecoil * k;
    }
  }

  // The floor is not a timer, so it applies even on a frozen (dt = 0) step.
  c = clamp01(Math.max(c, livesMinimum(inputs.lives)));
  if (h > 0) disp = clamp01(disp + (c - disp) * (1 - Math.exp(-h / CREEP.displayTau)));

  out.creep = c;
  out.displayCreep = disp;
  out.mode = mode;
  out.modeT = t;
  out.modeFrom = from;
  return out;
}
