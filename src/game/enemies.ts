// Enemy formation motion, dive scheduling, diver behavior, and enemy fire.
//
// PURE TypeScript: no DOM imports, no Three.js imports. Every function here
// MUTATES an already-cloned `GameState` (the clone happens once in `step`) and,
// where it produces projectiles, appends only plain data — never a side-effect
// event (enemy fire is data the collision/render layers read; the audio layer
// reacts to kills/hits, not to individual enemy shots). All randomness is drawn
// from `state.rng` so the simulation stays deterministic and property-testable;
// `Math.random` is never used. See
// `.kiro/specs/graveyard-shift/design.md` (Step algorithm, Components) and
// requirements 13.3 (dives: interval, speed, bats 1.35x, homing, one aimed shot
// at 95 px/s, return to formation) and 13.5 (formation fire: interval, a
// straight-down ectoplasm shot at 70 + 6*wave px/s).

import type { Enemy, GameEvent, GameState, Shot, Vec2 } from "./types";
import { nextUint32, randomBetween } from "./rng";
import {
  ENTRY_DURATION,
  entryX,
  formationOffset,
  homeX,
  homeY,
  pickDiver,
} from "./waves";

// -- Playfield geometry ------------------------------------------------------
//
// The 2D game is drawn in a 320x240 space (see sprites/collision). The player
// sits at y = 214; the bottom edge is y = 240. These bounds bracket the dive
// wrap-around and the enemy-shot culling.

/** Bottom edge of the playfield; shots and divers past this are recycled. */
export const PLAYFIELD_BOTTOM = 240;
/** y a diver (or returning enemy) is parked at when it wraps over the top. */
export const RETURN_TOP_Y = -14;
/** Left/right cull bounds for enemy shots (a little slack past the edges). */
export const PLAYFIELD_LEFT = -8;
export const PLAYFIELD_RIGHT = 328;

// -- Dive tuning (requirement 13.3) ------------------------------------------

/** Base dive interval before the per-fire random multiplier, per wave. */
function diveInterval(wave: number): number {
  return Math.max(0.7, 2.4 - 0.25 * wave);
}
/** Downward dive speed in px/s for the given wave. */
function diveSpeed(wave: number): number {
  return 78 + 9 * wave;
}
/** Bats dive faster and wobble wider than ghosts/skulls. */
const BAT_SPEED_MULT = 1.35;
/** Homing strength: fraction of the x gap to the player closed per second. */
const DIVE_HOMING = 2.2;
/** Zig-zag wobble: phase advance (rad/s) and horizontal amplitude (px/s). */
const ZIGZAG_FREQ = 9;
const ZIGZAG_AMP = 26;
/** Bats zig-zag wider. */
const BAT_ZIGZAG_MULT = 1.7;
/** Aimed-shot muzzle speed in px/s. */
export const AIMED_SHOT_SPEED = 95;
/**
 * Seconds into a dive at which the single aimed shot is fired. Each diver fires
 * exactly once per dive: `fireT` counts down from here and the shot is emitted
 * when it crosses zero, after which `fireT` is parked negative so it cannot
 * fire again.
 */
const DIVE_FIRE_DELAY = 0.35;

// -- Formation-fire tuning (requirement 13.5) --------------------------------

/** Base formation-fire interval before the per-fire random multiplier. */
function formationFireInterval(wave: number): number {
  return Math.max(0.35, 1.6 - 0.15 * wave);
}
/** Straight-down ectoplasm shot speed in px/s for the given wave. */
function formationShotSpeed(wave: number): number {
  return 70 + 6 * wave;
}

// -- Entry path --------------------------------------------------------------

/**
 * Off-screen entry point for an entering enemy: the x comes from its home
 * column parity (left/right edge) and the y is held near the top of the
 * playfield so the swoop reads as sweeping in from a side and dropping into the
 * grid. Returns a fresh vector.
 */
function entryPoint(e: Enemy): Vec2 {
  return { x: entryX(e.homeCol), y: RETURN_TOP_Y };
}

/** The swaying home slot for an enemy at the given time (home + offset). */
function homeSlot(e: Enemy, time: number): Vec2 {
  const off = formationOffset(time);
  return { x: homeX(e.homeCol) + off.x, y: homeY(e.homeRow) + off.y };
}

/** Linear interpolation between two points. */
function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/**
 * Advance entering and returning enemies, and hold formation-mode enemies in
 * their swaying slots (requirement 13.2, driven here each frame).
 *
 * - `entering`: `pathT` advances by `dt / ENTRY_DURATION`. While `pathT <= 0`
 *   the enemy waits at its off-screen entry point (this encodes the staggered
 *   start seeded in `buildFormation`). For `0 < pathT < 1` the position is
 *   interpolated from the entry point to the swaying home slot. At `pathT >= 1`
 *   the enemy snaps to its home slot and becomes `"formation"`.
 * - `formation`: position is the home slot + sway/bob offset for `state.time`.
 * - `returning`: the enemy (just wrapped over the top after a dive) flies up to
 *   the top band and then across to its home slot, becoming `"formation"` on
 *   arrival.
 */
export function updateFormation(state: GameState, dt: number): void {
  const time = state.time;

  for (const e of state.enemies) {
    switch (e.mode) {
      case "entering": {
        e.pathT += dt / ENTRY_DURATION;
        if (e.pathT <= 0) {
          // Still waiting out the stagger: park at the entry point.
          const p = entryPoint(e);
          e.pos.x = p.x;
          e.pos.y = p.y;
        } else if (e.pathT < 1) {
          const from = entryPoint(e);
          const to = homeSlot(e, time);
          e.pos.x = lerp(from.x, to.x, e.pathT);
          e.pos.y = lerp(from.y, to.y, e.pathT);
        } else {
          e.pathT = 1;
          e.mode = "formation";
          const slot = homeSlot(e, time);
          e.pos.x = slot.x;
          e.pos.y = slot.y;
        }
        break;
      }

      case "formation": {
        const slot = homeSlot(e, time);
        e.pos.x = slot.x;
        e.pos.y = slot.y;
        break;
      }

      case "returning": {
        const slot = homeSlot(e, time);
        // First climb into the top band, then slide toward the home slot.
        const climbSpeed = 150;
        const slideSpeed = 180;
        if (e.pos.y > slot.y + 1) {
          e.pos.y -= climbSpeed * dt;
          if (e.pos.y < slot.y) e.pos.y = slot.y;
        } else {
          e.pos.y = slot.y;
        }
        const dx = slot.x - e.pos.x;
        const step = slideSpeed * dt;
        if (Math.abs(dx) <= step) {
          e.pos.x = slot.x;
        } else {
          e.pos.x += Math.sign(dx) * step;
        }
        if (e.pos.x === slot.x && e.pos.y === slot.y) {
          e.mode = "formation";
          e.pathT = 1;
        }
        break;
      }

      default:
        break;
    }
  }
}

/**
 * Count down the dive timer and, when it fires, send one formation-mode enemy
 * diving (requirement 13.3). The interval is
 * `max(0.7, 2.4 - 0.25*wave) * random(0.6..1.2)`, drawn from `state.rng`. When
 * a diver is chosen its dive path params reset and a fresh aimed-shot timer is
 * armed so it fires exactly one aimed shot mid-dive.
 */
export function scheduleDives(state: GameState, dt: number): void {
  state.diveTimer -= dt;
  if (state.diveTimer > 0) return;

  // Re-arm the timer regardless of whether a diver is available, so an empty
  // formation does not cause a burst of dives the instant one becomes free.
  state.diveTimer =
    diveInterval(state.wave) * randomBetween(state.rng, 0.6, 1.2);

  const index = pickDiver(state);
  if (index === null) return;

  const e = state.enemies[index];
  e.mode = "diving";
  e.pathT = 0; // reused as elapsed dive time (seconds)
  e.fireT = DIVE_FIRE_DELAY; // one aimed shot armed for mid-dive
  // Keep the per-enemy wobble phase from spawn; nudge it so repeat dives differ.
  e.zigzag += 0.5;
}

/**
 * Move diving enemies down-and-homing, fire their single aimed shot, and wrap
 * any that pass the bottom edge back to the top as `"returning"`
 * (requirement 13.3).
 *
 * Dive speed is `78 + 9*wave` px/s, with bats 1.35x faster and a wider zig-zag.
 * The horizontal motion blends a homing term (close the gap to the player) with
 * a sine zig-zag on `enemy.zigzag`. Each diver fires ONE aimed shot at the
 * player at 95 px/s when `fireT` elapses; the shot is appended as plain data
 * (no sound event is emitted here). Diving itself does not score — collisions
 * handle that; the `"diving"` mode merely marks the kill as worth double.
 */
export function updateDivers(
  state: GameState,
  dt: number,
  _events: GameEvent[],
): void {
  const baseSpeed = diveSpeed(state.wave);
  const player = state.player.pos;

  for (const e of state.enemies) {
    if (e.mode !== "diving") continue;

    const isBat = e.kind === "bat";
    const vy = baseSpeed * (isBat ? BAT_SPEED_MULT : 1);

    // Vertical descent and elapsed-time accumulation.
    e.pos.y += vy * dt;
    e.pathT += dt;

    // Horizontal: homing toward the player plus a sine zig-zag wobble.
    e.zigzag += ZIGZAG_FREQ * dt;
    const homing = (player.x - e.pos.x) * DIVE_HOMING * dt;
    const amp = ZIGZAG_AMP * (isBat ? BAT_ZIGZAG_MULT : 1);
    const wobble = Math.sin(e.zigzag) * amp * dt;
    e.pos.x += homing + wobble;

    // Fire exactly one aimed shot when the fire timer elapses.
    if (e.fireT >= 0) {
      e.fireT -= dt;
      if (e.fireT < 0) {
        state.enemyShots.push(aimedShotAt(e.pos, player));
      }
    }

    // Wrap off the bottom: return to formation via the top.
    if (e.pos.y > PLAYFIELD_BOTTOM) {
      e.mode = "returning";
      e.pos.y = RETURN_TOP_Y;
      e.fireT = 0;
      e.pathT = 0;
    }
  }
}

/** Build an aimed enemy shot from `origin` toward `target` at AIMED_SHOT_SPEED. */
function aimedShotAt(origin: Vec2, target: Vec2): Shot {
  const dx = target.x - origin.x;
  const dy = target.y - origin.y;
  const len = Math.hypot(dx, dy) || 1;
  return {
    pos: { x: origin.x, y: origin.y },
    vel: {
      x: (dx / len) * AIMED_SHOT_SPEED,
      y: (dy / len) * AIMED_SHOT_SPEED,
    },
    kind: "aimed",
  };
}

/**
 * Count down the formation-fire timer and, when it fires, spawn a straight-down
 * ectoplasm shot from a random formation-mode enemy (requirement 13.5). The
 * interval is `max(0.35, 1.6 - 0.15*wave) * random(0.6..1.3)` and the shot
 * speed is `70 + 6*wave` px/s. Appends plain data only; no sound event.
 */
export function scheduleFormationFire(
  state: GameState,
  dt: number,
  _events: GameEvent[],
): void {
  state.fireTimer -= dt;
  if (state.fireTimer > 0) return;

  state.fireTimer =
    formationFireInterval(state.wave) * randomBetween(state.rng, 0.6, 1.3);

  // Gather formation-mode enemies and pick one uniformly from the PRNG.
  const shooters: number[] = [];
  for (let i = 0; i < state.enemies.length; i++) {
    if (state.enemies[i].mode === "formation") shooters.push(i);
  }
  if (shooters.length === 0) return;

  const pick = nextUint32(state.rng) % shooters.length;
  const e = state.enemies[shooters[pick]];
  state.enemyShots.push({
    pos: { x: e.pos.x, y: e.pos.y },
    vel: { x: 0, y: formationShotSpeed(state.wave) },
    kind: "straight",
  });
}

/**
 * Advance every enemy shot by its velocity and cull shots that leave the
 * playfield (past the bottom, or off either side). Mutates `state.enemyShots`
 * in place.
 */
export function moveEnemyShots(state: GameState, dt: number): void {
  const shots = state.enemyShots;
  let write = 0;
  for (let read = 0; read < shots.length; read++) {
    const s = shots[read];
    s.pos.x += s.vel.x * dt;
    s.pos.y += s.vel.y * dt;
    const onScreen =
      s.pos.y <= PLAYFIELD_BOTTOM &&
      s.pos.x >= PLAYFIELD_LEFT &&
      s.pos.x <= PLAYFIELD_RIGHT;
    if (onScreen) shots[write++] = s;
  }
  shots.length = write;
}
