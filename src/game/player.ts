// Player movement and firing for the pure 2D shooter simulation.
//
// Pure TypeScript: no DOM imports, no Three.js imports. These helpers mutate an
// already-cloned GameState (the clone happens in the step algorithm) and
// surface side effects as GameEvents. See
// `.kiro/specs/graveyard-shift/design.md` (Step algorithm, Player) and
// requirements 12.1 (move), 12.2 (clamp), 12.3 (fire cooldown / bolt cap),
// 12.4 (bolts travel up). The x-clamp is a hard invariant (Property 3) and the
// 3-bolt cap is a hard invariant (Property 4).

import type { GameState, InputCommand, GameEvent } from "./types";

/** Horizontal move speed in px/s. */
export const PLAYER_SPEED = 125;
/** Seconds between shots. */
export const FIRE_COOLDOWN = 0.26;
/** Maximum player bolts on screen at once. */
export const MAX_BOLTS = 3;
/** Bolt travel speed in px/s (upward). */
export const BOLT_SPEED = 250;
/** Fixed player y position. */
export const PLAYER_Y = 214;
/** Inclusive lower clamp bound for player x. */
export const PLAYER_X_MIN = 10;
/** Inclusive upper clamp bound for player x. */
export const PLAYER_X_MAX = 310;

/**
 * Move the player horizontally based on input and clamp into bounds.
 *
 * Mutates `state`. The y position is held at `PLAYER_Y`. The x position is
 * clamped to `[PLAYER_X_MIN, PLAYER_X_MAX]` AFTER moving, which is a hard
 * invariant (Property 3). Requirements 12.1, 12.2.
 */
export function movePlayer(
  state: GameState,
  input: InputCommand,
  dt: number,
): void {
  const player = state.player;

  let dir = 0;
  if (input.moveLeft) dir -= 1;
  if (input.moveRight) dir += 1;

  player.pos.x += dir * PLAYER_SPEED * dt;

  // Hard invariant: keep x within bounds regardless of dt or input.
  if (player.pos.x < PLAYER_X_MIN) player.pos.x = PLAYER_X_MIN;
  else if (player.pos.x > PLAYER_X_MAX) player.pos.x = PLAYER_X_MAX;

  player.pos.y = PLAYER_Y;

  // Advance the fire cooldown here, floored at 0. `tryFire` has no `dt`
  // parameter (its signature is fixed by the step algorithm in design.md), so
  // the per-frame decrement lives alongside the other dt-driven player update.
  if (player.cooldown > 0) {
    player.cooldown -= dt;
    if (player.cooldown < 0) player.cooldown = 0;
  }
}

/**
 * Fire a bolt when the fire input is held, the cooldown has elapsed, and fewer
 * than `MAX_BOLTS` bolts are on screen.
 *
 * Mutates `state` and pushes a `{ kind: "shoot" }` event when a bolt spawns.
 * Expects the cooldown to already have been advanced for this frame (see
 * `movePlayer`). The bolt count never exceeds `MAX_BOLTS` (hard invariant,
 * Property 4). Requirements 12.3, 12.4.
 */
export function tryFire(
  state: GameState,
  input: InputCommand,
  events: GameEvent[],
): void {
  const player = state.player;

  if (
    input.fire &&
    player.cooldown <= 0 &&
    state.bolts.length < MAX_BOLTS
  ) {
    state.bolts.push({
      pos: { x: player.pos.x, y: player.pos.y - 6 },
    });
    player.cooldown = FIRE_COOLDOWN;
    events.push({ kind: "shoot" });
  }
}

/**
 * Move all player bolts upward and cull any that leave the top of the screen.
 *
 * Mutates `state`. Each bolt moves up at `BOLT_SPEED` px/s; bolts with `y < 0`
 * are removed. Requirement 12.4.
 */
export function moveBolts(state: GameState, dt: number): void {
  const bolts = state.bolts;
  let write = 0;
  for (let read = 0; read < bolts.length; read++) {
    const bolt = bolts[read];
    bolt.pos.y -= BOLT_SPEED * dt;
    if (bolt.pos.y >= 0) {
      bolts[write++] = bolt;
    }
  }
  bolts.length = write;
}
