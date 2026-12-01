// Power / brownout for the pure 2D shooter simulation.
//
// PURE TypeScript: no DOM imports, no Three.js imports. `updatePower` mutates
// the passed-in state (it is called from inside `step` on an already-cloned
// state). The render loop reads `state.power` to dim the CRT, screen-driven
// lights, marquee, and buttons together — the brownout is a single
// gameplay-visible signal, not several unrelated visual tweaks. See
// `.kiro/specs/graveyard-shift/design.md` (Power / brownout) and requirements
// 17.3, 17.4.

import type { GameState } from "./types";
import { randomBetween, roll } from "./rng";

/** Hit-brownout flicker duration (seconds); active after the player is hit. */
export const BROWNOUT_TIME = 0.7;
/** Per-dip duration (seconds) of a last-life self-brownout. */
export const DIP_TIME = 0.18;
/** Average rate (per second) at which the last life browns out on its own. */
export const SELF_BROWNOUT_RATE = 0.6;
/** Brownout flicker floor — power dips no lower than 15%. */
export const FLICKER_LOW = 0.15;
/** Brownout flicker ceiling — power recovers up to 100%. */
export const FLICKER_HIGH = 1.0;
/** Smoothing rate (per second) used when power recovers toward 1. */
export const SMOOTH_RATE = 10;

/**
 * Clamp `v` to `[lo, hi]`. Any non-finite input collapses to `lo` so power can
 * never become NaN/Infinite (hard invariant: `power ∈ [0, 1]`).
 */
function clamp(v: number, lo: number, hi: number): number {
  if (!Number.isFinite(v)) return lo;
  if (v < lo) return lo;
  if (v > hi) return hi;
  return v;
}

/**
 * Move `current` a fraction `rate` of the way toward `target` (a clamped lerp).
 * `rate` is clamped to `[0, 1]`, and a non-finite `rate` or `current` is
 * treated as 0 / `target` so the result is always finite. Pure helper.
 */
export function smoothToward(current: number, target: number, rate: number): number {
  const r = Number.isFinite(rate) ? clamp(rate, 0, 1) : 0;
  const c = Number.isFinite(current) ? current : target;
  return c + (target - c) * r;
}

/**
 * Trigger the hit-brownout flicker: the cabinet and room power flicker between
 * 15% and 100% for `BROWNOUT_TIME` seconds. Collision resolution calls this
 * when the player is hit. MUTATES `state` in place.
 *
 * (Shared helper so `collision.ts` / `update.ts` can set the timer the same
 * way; `collision.ts` currently sets `brownoutT` inline and is unchanged.)
 */
export function triggerBrownout(state: GameState): void {
  state.brownoutT = BROWNOUT_TIME;
}

/** CRT glitch amount while a last-life self-brownout dip is active. */
export const DIP_GLITCH = 0.3;

/**
 * CRT glitch amount (tearing / static / aberration) in [0, 1] for this frame,
 * derived from the same timers that drive `power`:
 *   `max(brownoutT / 0.7, dip active ? 0.3 : 0)`, clamped to [0, 1].
 * A hit gives full glitch that decays linearly over the 0.7 s brownout; a
 * last-life self-brownout (`lives === 1 && dipT > 0`) gives a light 0.3. The
 * `lives === 1` guard ignores a stale `dipT` frozen after the last life is
 * lost. Non-finite timers count as 0. Pure; never mutates.
 */
export function glitchAmount(s: Pick<GameState, "brownoutT" | "dipT" | "lives">): number {
  const hit = Number.isFinite(s.brownoutT) ? clamp(s.brownoutT / BROWNOUT_TIME, 0, 1) : 0;
  const dip = s.lives === 1 && Number.isFinite(s.dipT) && s.dipT > 0 ? DIP_GLITCH : 0;
  return hit > dip ? hit : dip;
}

/**
 * Advance the power/brownout level by `dt`, mutating the already-cloned `state`.
 *
 * Behavior (design pseudocode):
 *   - Hit brownout active (`brownoutT > 0`): count it down and flicker power
 *     uniformly in `[0.15, 1.0]` each step for ~0.7 s.
 *   - Last life (`lives === 1`): the machine browns out on its own at about
 *     0.6 times/sec for 0.18 s each. While a dip is active (`dipT > 0`) count
 *     it down and flicker; otherwise either start a dip (`roll < 0.6 * dt`) or
 *     smooth power back toward 1.
 *   - Otherwise: smooth power toward 1 at rate `dt * 10`.
 *
 * Postcondition: `power ∈ [0, 1]` and finite (clamped at the end).
 */
export function updatePower(state: GameState, dt: number): void {
  if (state.brownoutT > 0) {
    state.brownoutT -= dt;
    state.power = randomBetween(state.rng, FLICKER_LOW, FLICKER_HIGH);
  } else if (state.lives === 1) {
    // Last life: the machine browns out on its own (~0.6/s, 0.18 s each).
    if (state.dipT > 0) {
      state.dipT -= dt;
      state.power = randomBetween(state.rng, FLICKER_LOW, FLICKER_HIGH);
    } else if (roll(state.rng) < SELF_BROWNOUT_RATE * dt) {
      state.dipT = DIP_TIME;
    } else {
      state.power = smoothToward(state.power, 1, dt * SMOOTH_RATE);
    }
  } else {
    state.power = smoothToward(state.power, 1, dt * SMOOTH_RATE);
  }

  // Hard invariant: power is always a finite value in [0, 1].
  state.power = clamp(state.power, 0, 1);
}
