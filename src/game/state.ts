// Initial-state factory for the pure game simulation.
//
// PURE TypeScript: no DOM, no Three.js. `createInitialState` accepts the high
// score as a parameter rather than reading localStorage itself — the
// persistence lives in the separate hiscore module (task 3.2) so this layer
// stays DOM-free. See requirements 2.1, 2.2, 14.1.

import type { GameState, Player } from "./types";
import { DEFAULT_SEED, seedRng } from "./rng";

// `seedRng` lives in `rng.ts` (task 2.2) so the PRNG seeding has a single
// source of truth; re-export it here for callers that still import it from the
// state module.
export { seedRng } from "./rng";

/** Default high score when nothing is persisted (design: Data Models). */
export const DEFAULT_HI_SCORE = 12340;

function createPlayer(): Player {
  return {
    pos: { x: 160, y: 214 },
    cooldown: 0,
  };
}

/**
 * Build a fresh `GameState` in the "attract" phase.
 *
 * @param hiScore Seeded from persistence by the caller (hiscore module). This
 *                layer must not read localStorage, so the value is passed in.
 * @param seed    Optional PRNG seed for deterministic/reproducible runs.
 */
export function createInitialState(
  hiScore: number = DEFAULT_HI_SCORE,
  seed: number = DEFAULT_SEED,
): GameState {
  return {
    phase: "attract",
    score: 0,
    hiScore,
    wave: 1,
    lives: 3,

    player: createPlayer(),
    bolts: [],
    enemyShots: [],
    enemies: [],

    danger: 0,
    power: 1,
    invuln: 0,

    bannerT: 0,
    gameOverT: 0,

    coinT: 0,
    brownoutT: 0,
    dipT: 0,

    diveTimer: 0,
    fireTimer: 0,

    scorePopups: [],
    bursts: [],

    rng: seedRng(seed),
    time: 0,
    help: false,
    nightWindow: false,
    shiftIntroT: 0,
  };
}
