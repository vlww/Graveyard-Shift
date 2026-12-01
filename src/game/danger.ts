// Danger — the ghost-in-the-glass warning signal for the pure 2D shooter.
//
// PURE TypeScript: no DOM imports, no Three.js imports. `updateDanger` mutates
// the passed-in state (it is called from inside `step` on an already-cloned
// state). The render loop reads `state.danger ∈ [0, 1]` to fade a pale ghost
// face into the CRT glass (strength `0.3 * danger`). See
// `.kiro/specs/graveyard-shift/design.md` (Danger — ghost-in-the-glass warning)
// and requirements 17.1 and 22.7 (Property 7: danger stays in `[0, 1]`).

import type { GameState, Enemy, Player } from "./types";
import { smoothToward } from "./power";

/**
 * Smoothing rate (per second) at which `danger` eases toward its target. The
 * effective lerp fraction per step is `dt * SMOOTH`, so danger rises and fades
 * smoothly instead of snapping — a diver that passes the player leaves a brief
 * afterglow rather than an instant cut.
 */
export const SMOOTH = 8;

/** Horizontal window (px): a diver this close to the player's column counts. */
export const X_WINDOW = 70;
/** Vertical falloff (px): danger reaches 1 as the diver closes this gap. */
export const Y_FALLOFF = 110;

/**
 * Clamp `v` to `[lo, hi]`. Any non-finite input collapses to `lo` so danger can
 * never become NaN/Infinite (hard invariant: `danger ∈ [0, 1]`, Property 7).
 */
export function clamp(v: number, lo: number, hi: number): number {
  if (!Number.isFinite(v)) return lo;
  if (v < lo) return lo;
  if (v > hi) return hi;
  return v;
}

/**
 * Whether a diving enemy is approaching the player.
 *
 * The `Enemy` type stores no velocity for divers, but divers always descend
 * (they swoop down from the formation toward the player, who sits at the bottom
 * at `y = 214`). So "approaching" reduces to "still above the player": the
 * enemy is closing the vertical gap as long as `enemy.pos.y < player.pos.y`.
 * Once a diver has passed below the player it is no longer a threat and stops
 * contributing to danger. Pure and deterministic.
 */
function approaching(enemy: Enemy, player: Player): boolean {
  return enemy.pos.y < player.pos.y;
}

/**
 * Recompute the danger signal for this step and ease `state.danger` toward it,
 * mutating the already-cloned `state`.
 *
 * Target danger is the strongest threat among all diving enemies that are near
 * the player's column (`|Δx| < X_WINDOW`) and approaching (above the player).
 * For each such diver the candidate is `1 - (playerY - enemyY) / Y_FALLOFF`,
 * clamped to `[0, 1]` — it approaches 1 as the diver bears down on the player.
 * `state.danger` is then smoothed toward that target at rate `dt * SMOOTH` and
 * clamped to `[0, 1]`.
 *
 * Postcondition: `danger ∈ [0, 1]` and finite (hard invariant, Property 7).
 */
export function updateDanger(state: GameState, dt: number): void {
  const player = state.player;
  let d = 0;

  for (const enemy of state.enemies) {
    if (enemy.mode !== "diving") continue;
    if (Math.abs(enemy.pos.x - player.pos.x) >= X_WINDOW) continue;
    if (!approaching(enemy, player)) continue;

    const cand = 1 - (player.pos.y - enemy.pos.y) / Y_FALLOFF;
    const c = clamp(cand, 0, 1);
    if (c > d) d = c;
  }

  state.danger = smoothToward(state.danger, d, dt * SMOOTH);

  // Hard invariant: danger is always a finite value in [0, 1] (Property 7).
  state.danger = clamp(state.danger, 0, 1);
}
