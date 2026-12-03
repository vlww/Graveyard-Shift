// Help_Controller (feature brief 2 §4, Requirement 30): the pure pause flag.
//
// PURE TypeScript: no DOM, no Three.js. `help` is a boolean overlay on top of
// the current phase. `step` (update.ts) consults `helpRequested` first, flips
// the flag with `toggleHelp`, and while `state.help` is true returns the state
// unchanged, so score, lives, positions, timers, danger, power, and the rng are
// frozen and closing help resumes at the exact paused state.
//
// Hook for timers that live OUTSIDE the sim (creep, figure, joystick twitch in
// later tasks): advance them by `simDt(state, dt)` instead of the raw frame dt.
// It is 0 while help is open, so those timers freeze with the sim.

import type { GameState, InputCommand } from "./types";

/**
 * Flip the help flag. Closing also clears the Help_Warning (Requirement 49.9);
 * opening leaves it false. Nothing else changes, so for every state without
 * the warning applying it twice is identity.
 */
export function toggleHelp(state: GameState): GameState {
  return state.help ? { ...state, help: false, helpWarning: false } : { ...state, help: true };
}

/**
 * Open help with the Help_Warning set (the Deterrent_Counter fired,
 * Requirement 49.7). Pauses the sim exactly as `toggleHelp` opening does.
 */
export function openHelpWithWarning(state: GameState): GameState {
  return { ...state, help: true, helpWarning: true };
}

/**
 * True when this frame's input toggles help: the toggle edge (H, "?", the
 * button, the marker) always does; Escape only closes an open help page.
 */
export function helpRequested(state: GameState, input: InputCommand): boolean {
  return input.toggleHelp === true || (input.closeHelp === true && state.help);
}

/**
 * The timestep that sim-driven timers outside `step` must use: 0 while help is
 * open (they freeze with the sim), otherwise `dt` unchanged.
 */
export function simDt(state: GameState, dt: number): number {
  return state.help ? 0 : dt;
}
