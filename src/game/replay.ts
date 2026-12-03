// Quick replay after game over (polish brief 3 §9, Requirement 54).
//
// PURE: no DOM, no Three.js. One timer, `gameOverT`, starts at
// `REPLAY.timeout` (8 s) when GAME OVER appears (again after Initials_Entry).
// Its first `REPLAY.lockout` (1 s) is the Replay_Lockout: restart edges are
// dropped, never queued. After it, an `insertCoin` edge (Enter, Space, 1, or a
// replay click on the hero machine) starts a new game through the same coin
// path as attract. With no edge, the timer running out returns to attract.
//
// Held keys never restart: `insertCoin` is an edge (a fresh, non-repeat
// keydown, see src/input/keymap.ts), and `fire` is not read here at all, so
// fire held from the death through the lockout does nothing (Requirement
// 54.10). A fresh press after the lockout is required.
//
// Help pause: `step` returns before calling `stepGameOver` while help is
// open, so the timer freezes with the rest of the sim.
import type { GameEvent, GameState, InputCommand } from "./types";
import { createInitialState } from "./state";
import { updatePower } from "./power";

/** Replay timings, in seconds. */
export const REPLAY = { lockout: 1, timeout: 8 } as const;

/** Coin-insert delay before the first wave starts (requirement 18.4). */
export const COIN_DELAY = 0.65;

/** The blinking prompt drawn under the final score once input is accepted. */
export const REPLAY_PROMPT = "PRESS SPACE TO PLAY AGAIN";

/** Seconds since GAME OVER appeared: `timeout - gameOverT`, clamped to [0, timeout]. */
export function gameOverAge(s: GameState): number {
  const t = s.gameOverT;
  if (!Number.isFinite(t)) return REPLAY.timeout;
  const age = REPLAY.timeout - t;
  return age < 0 ? 0 : age > REPLAY.timeout ? REPLAY.timeout : age;
}

/** In game over and past the Replay_Lockout: a restart edge is accepted. */
export function replayReady(s: GameState): boolean {
  return s.phase === "gameOver" && gameOverAge(s) >= REPLAY.lockout;
}

/**
 * The blinking prompt is on: only while `replayReady`, at 1 Hz, starting
 * visible the moment the lockout ends (on for 0.5 s, off for 0.5 s).
 */
export function replayPromptOn(s: GameState): boolean {
  if (!replayReady(s)) return false;
  return Math.floor((gameOverAge(s) - REPLAY.lockout) * 2) % 2 === 0;
}

/** A fresh attract-phase state after game over, keeping the rng, clock, table, and night flag. */
export function resetToAttract(s: GameState): GameState {
  // Carry the (already-advanced) rng and hiScore forward so the attract screen
  // does not replay an identical sequence and the best score survives.
  const fresh = createInitialState(s.hiScore, undefined, s.hiTable);
  fresh.rng = s.rng;
  fresh.time = s.time;
  fresh.nightWindow = s.nightWindow;
  return fresh;
}

/** Insert a coin: `coinInserted` with the coin delay and a `coin` event. MUTATES `s` and `events`. */
export function startCoin(s: GameState, events: GameEvent[]): GameState {
  s.phase = "coinInserted";
  s.coinT = COIN_DELAY;
  events.push({ kind: "coin" });
  return s;
}

/**
 * One game-over step. `s` is the caller's working copy (MUTATED). Returns `s`
 * while game over continues, or a new state (attract, or `coinInserted` for a
 * quick replay) when it ends. The lockout is decided before this step's time
 * advances, so an edge on the step that crosses 1 s is still dropped.
 */
export function stepGameOver(s: GameState, input: InputCommand, dt: number, events: GameEvent[]): GameState {
  // Let the final hit's brownout play out (power recovers toward 1); lives
  // are 0 here, so no self-brownout dips start.
  updatePower(s, dt);
  const ready = gameOverAge(s) >= REPLAY.lockout;
  const t = Number.isFinite(s.gameOverT) ? Math.min(s.gameOverT, REPLAY.timeout) : 0;
  s.gameOverT = t - dt;
  if (ready && input.insertCoin) return startCoin(resetToAttract(s), events);
  if (s.gameOverT <= 0) return resetToAttract(s);
  return s;
}
