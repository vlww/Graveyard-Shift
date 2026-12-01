// Formation layout, sway/bob, and diver selection for the pure 2D shooter.
//
// PURE TypeScript: no DOM imports, no Three.js imports. This module produces and
// reads only plain game data. The enemy-update task (5.1) advances the entry
// swoop and sway using the fields set here; nothing here mutates per frame.
// See `.kiro/specs/graveyard-shift/design.md` (waves.ts) and requirements 13.1
// (grid layout, kinds by row/night) and 13.2 (swoop-in over 1.3 s, staggered;
// sway `sin(0.7t) * 18` with a slight bob).

import type { Enemy, EnemyKind, GameState, Vec2 } from "./types";
import { nextUint32 } from "./rng";

// -- Formation geometry constants (requirement 13.1) -------------------------

/** Number of rows in the formation grid. */
export const FORMATION_ROWS = 4;
/** Number of columns in the formation grid. */
export const FORMATION_COLS = 8;

/** Home x for column `c`: `69 + 26*c` (cols 0..7 -> 69..251). */
export const HOME_X0 = 69;
export const HOME_X_STEP = 26;
/** Home y for row `r`: `34 + 19*r` (rows 0..3 -> 34..91). */
export const HOME_Y0 = 34;
export const HOME_Y_STEP = 19;

// -- Entry swoop constants (requirement 13.2) --------------------------------

/**
 * Time, in seconds, each enemy takes to interpolate from its off-screen entry
 * point to its home slot. The enemy-update task advances `pathT` by
 * `dt / ENTRY_DURATION`; the entry is complete (mode -> "formation") once
 * `pathT >= 1`.
 */
export const ENTRY_DURATION = 1.3;

/**
 * Per-enemy stagger step, in seconds. Enemy `i` begins its swoop after
 * `i * ENTRY_STAGGER_STEP` seconds. This is encoded as a negative initial
 * `pathT` (a pre-delay in path-progress units) so the update task needs no
 * extra field: it simply advances `pathT` toward 1 and treats `pathT <= 0` as
 * "still waiting at the entry point". The spread is kept well under
 * `ENTRY_DURATION` so the whole wave is seated shortly after the last enemy
 * starts moving.
 */
export const ENTRY_STAGGER_STEP = 0.045;

/** Off-screen entry x for enemies swooping in from the left edge. */
export const ENTRY_X_LEFT = -30;
/** Off-screen entry x for enemies swooping in from the right edge. */
export const ENTRY_X_RIGHT = 350;

// -- Sway / bob constants (requirement 13.2) ---------------------------------

/** Horizontal sway: `x = sin(SWAY_FREQ * time) * SWAY_AMP`. */
export const SWAY_FREQ = 0.7;
export const SWAY_AMP = 18;
/**
 * Vertical bob: a small-amplitude bounce layered on the sway so the formation
 * breathes without drifting into the HUD. Runs at a different frequency from
 * the sway so the two never lock into an obvious ellipse.
 */
export const BOB_FREQ = 1.3;
export const BOB_AMP = 2;

// -- Home-position helpers ---------------------------------------------------

/** Home x coordinate for a formation column. */
export function homeX(col: number): number {
  return HOME_X0 + HOME_X_STEP * col;
}

/** Home y coordinate for a formation row. */
export function homeY(row: number): number {
  return HOME_Y0 + HOME_Y_STEP * row;
}

/**
 * Kind of enemy occupying `row` on the given `wave` (night). Rows 2 and 3 are
 * ghosts; row 1 is bats. Row 0 is bats on night 1 and skulls from night 2 on
 * (requirement 13.1).
 */
function kindForRow(row: number, wave: number): EnemyKind {
  if (row >= 2) return "ghost";
  if (row === 1) return "bat";
  // Row 0.
  return wave >= 2 ? "skull" : "bat";
}

/** Hit points for an enemy kind: skulls take 2 hits, everything else 1. */
function hpForKind(kind: EnemyKind): number {
  return kind === "skull" ? 2 : 1;
}

/**
 * Build the full 4x8 formation for the given `wave`.
 *
 * Each enemy starts in mode `"entering"` at its home slot position (`pos` is
 * seeded to the home slot so collision/render code always has a valid point);
 * the enemy-update task reads `homeCol`/`homeRow` plus the entry fields below to
 * drive the swoop. Entry data encoded here (all in existing `Enemy` fields):
 *
 * - `homeCol` / `homeRow`: the destination slot. The off-screen entry x is
 *   derived from the column parity (even columns swoop in from the left edge,
 *   odd from the right) so no extra field is needed; the entry y matches the
 *   home y (a horizontal swoop into the slot).
 * - `pathT`: entry progress. Seeded negative to encode the per-enemy stagger
 *   (`-i * ENTRY_STAGGER_STEP / ENTRY_DURATION`). The update task advances it by
 *   `dt / ENTRY_DURATION` each frame; `pathT <= 0` means the enemy is still
 *   waiting at its entry point, `pathT >= 1` means the swoop is done.
 * - `zigzag`: phase accumulator for the dive wobble, varied per index so divers
 *   do not wobble in lockstep.
 * - `flashT` / `fireT`: hit-flash and aimed-shot timers, both 0 at spawn.
 *
 * Enemies are returned in row-major order (row 0 first, then by column), and the
 * stagger index is the array index so entry order reads left-to-right, top row
 * first.
 */
export function buildFormation(wave: number): Enemy[] {
  const enemies: Enemy[] = [];
  let index = 0;

  for (let row = 0; row < FORMATION_ROWS; row++) {
    for (let col = 0; col < FORMATION_COLS; col++) {
      const kind = kindForRow(row, wave);
      enemies.push({
        kind,
        hp: hpForKind(kind),
        // Seed pos to the home slot: a valid point before the swoop starts and
        // the exact point the entry interpolation lands on.
        pos: { x: homeX(col), y: homeY(row) },
        homeCol: col,
        homeRow: row,
        mode: "entering",
        flashT: 0,
        fireT: 0,
        // Negative pre-delay encodes the stagger in path-progress units.
        pathT: -(index * ENTRY_STAGGER_STEP) / ENTRY_DURATION,
        // Vary the wobble phase per enemy so dives desynchronize.
        zigzag: index * 0.37,
      });
      index++;
    }
  }

  return enemies;
}

/**
 * Off-screen entry x for an enemy, derived from its home column parity: even
 * columns swoop in from the left edge, odd columns from the right. The
 * enemy-update task uses this as the start point of the entry interpolation.
 */
export function entryX(homeCol: number): number {
  return homeCol % 2 === 0 ? ENTRY_X_LEFT : ENTRY_X_RIGHT;
}

/**
 * Formation sway/bob offset at `time` seconds (requirement 13.2). The whole
 * formation is translated by this vector:
 *
 * - x: `sin(SWAY_FREQ * time) * SWAY_AMP` — a slow ±18 px horizontal sway.
 * - y: `sin(BOB_FREQ * time) * BOB_AMP` — a slight ±2 px vertical bob at a
 *   different frequency so the motion reads as a gentle bounce, not a circle.
 */
export function formationOffset(time: number): Vec2 {
  return {
    x: Math.sin(SWAY_FREQ * time) * SWAY_AMP,
    y: Math.sin(BOB_FREQ * time) * BOB_AMP,
  };
}

/**
 * Select the index of a formation-mode enemy to send diving, or `null` if none
 * are available (e.g. all enemies are still entering, already diving, or
 * returning). Draws from `state.rng`, mutating it in place so the selection is
 * deterministic for a given state.
 */
export function pickDiver(state: GameState): number | null {
  const { enemies } = state;

  // Collect the indices of enemies currently seated in the formation.
  const candidates: number[] = [];
  for (let i = 0; i < enemies.length; i++) {
    if (enemies[i].mode === "formation") candidates.push(i);
  }

  if (candidates.length === 0) return null;

  // Uniformly pick one candidate using the deterministic PRNG. Using the raw
  // 32-bit output with a modulo keeps the draw independent of float rounding.
  const pick = nextUint32(state.rng) % candidates.length;
  return candidates[pick];
}
