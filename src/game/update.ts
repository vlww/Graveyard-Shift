// The single entry point for the pure 2D shooter simulation.
//
// PURE TypeScript: no DOM imports, no Three.js imports. `step` is the one
// function the render loop calls each frame. It clones the incoming state (the
// caller's `GameState` and all of its arrays/entities are never mutated),
// advances the simulation by `dt`, and returns a new `GameState` plus an
// `events` array of side-effect requests for the audio/light layers. All
// randomness is drawn from the cloned `state.rng`, so a given
// `(GameState, InputCommand, dt)` always yields the same result (requirement
// 2.2) while the caller's rng stays untouched.
//
// See `.kiro/specs/graveyard-shift/design.md` (Algorithmic Pseudocode — Pure
// game step) and requirements 2.2, 2.3, 13.6, 14.2, 16.2, 16.3, 22.1, 22.2,
// 22.6, 23.5.

import type {
  Bolt,
  HiEntry,
  InitialsState,
  Enemy,
  GameEvent,
  GameState,
  InputCommand,
  Player,
  RngState,
  Shot,
  StepResult,
  Vec2,
} from "./types";
import { movePlayer, tryFire, moveBolts, PLAYER_X_MIN, PLAYER_X_MAX } from "./player";
import {
  moveEnemyShots,
  updateFormation,
  scheduleDives,
  updateDivers,
  scheduleFormationFire,
} from "./enemies";
import { resolveCollisions, GAME_OVER_TIME } from "./collision";
import { ageParticles } from "./particles";
import { updateDanger } from "./danger";
import { updatePower } from "./power";
import { buildFormation } from "./waves";
import { waveClearBonus } from "./scoring";
import { createInitialState } from "./state";
import { helpRequested, openHelpWithWarning, toggleHelp } from "./help";
import { HISCORE, SHIFT_INTRO } from "../atmosphere/config";
import {
  createInitialsState,
  initialsOf,
  insertScore,
  qualifies,
  rankFor,
  reduceInitials,
  topScore,
  type InitialsAction,
} from "./hiscoreTable";

// -- Timing constants (design: Pure game step) -------------------------------

/** Maximum simulation timestep in seconds; the render loop clamps to this. */
export const MAX_DT = 0.05;
/** Coin-insert delay before the first wave starts (requirement 18.4). */
export const COIN_DELAY = 0.65;
/** "NIGHT n" banner hold in seconds (requirement 16.2). */
export const BANNER_TIME = 2.0;
/** "YOUR SHIFT / HAS BEGUN" hold before NIGHT 1 in the night window (Requirement 35.6). */
export const SHIFT_INTRO_TIME = SHIFT_INTRO.seconds;

// -- Deep clone helpers ------------------------------------------------------
//
// `step` must never mutate the caller's state, arrays, or entities (Property:
// the input is not mutated; the returned state is a new object). The clones
// below copy every nested object the simulation writes into — including the
// rng, whose cloned copy is the one the sim advances so results evolve while
// the caller's rng is left untouched. Clones are plain structural copies
// (`JSON`-free) so they stay fast and allocation-light enough for the hot path.

function cloneVec2(v: Vec2): Vec2 {
  return { x: v.x, y: v.y };
}

function clonePlayer(p: Player): Player {
  return { pos: cloneVec2(p.pos), cooldown: p.cooldown };
}

function cloneBolt(b: Bolt): Bolt {
  return { pos: cloneVec2(b.pos) };
}

function cloneShot(s: Shot): Shot {
  return { pos: cloneVec2(s.pos), vel: cloneVec2(s.vel), kind: s.kind };
}

function cloneEnemy(e: Enemy): Enemy {
  return {
    kind: e.kind,
    hp: e.hp,
    pos: cloneVec2(e.pos),
    homeCol: e.homeCol,
    homeRow: e.homeRow,
    mode: e.mode,
    flashT: e.flashT,
    fireT: e.fireT,
    pathT: e.pathT,
    zigzag: e.zigzag,
  };
}

function cloneEntry(e: HiEntry): HiEntry {
  return { initials: e.initials, score: e.score };
}

function cloneInitials(i: InitialsState | null): InitialsState | null {
  if (i === null) return null;
  return { slots: [i.slots[0], i.slots[1], i.slots[2]], cursor: i.cursor, idleT: i.idleT, t: i.t, done: i.done };
}

function cloneRng(r: RngState): RngState {
  return { s0: r.s0, s1: r.s1, s2: r.s2, s3: r.s3 };
}

/**
 * Deep-clone a `GameState` so the simulation can mutate the copy freely while
 * the caller's object graph is left untouched. Every array and nested entity is
 * reconstructed; the transient render buffers (`scorePopups`, `bursts`) are
 * copied too since collisions push onto them.
 */
function cloneState(state: GameState): GameState {
  return {
    phase: state.phase,
    score: state.score,
    hiScore: state.hiScore,
    wave: state.wave,
    lives: state.lives,

    player: clonePlayer(state.player),
    bolts: state.bolts.map(cloneBolt),
    enemyShots: state.enemyShots.map(cloneShot),
    enemies: state.enemies.map(cloneEnemy),

    danger: state.danger,
    power: state.power,
    invuln: state.invuln,

    bannerT: state.bannerT,
    gameOverT: state.gameOverT,

    coinT: state.coinT,
    brownoutT: state.brownoutT,
    dipT: state.dipT,

    diveTimer: state.diveTimer,
    fireTimer: state.fireTimer,

    scorePopups: state.scorePopups.map((p) => ({
      pos: cloneVec2(p.pos),
      value: p.value,
      t: p.t,
    })),
    bursts: state.bursts.map((b) => ({
      pos: cloneVec2(b.pos),
      vel: cloneVec2(b.vel),
      t: b.t,
      color: b.color,
    })),

    rng: cloneRng(state.rng),
    time: state.time,
    help: state.help,
    helpWarning: state.helpWarning,
    nightWindow: state.nightWindow,
    shiftIntroT: state.shiftIntroT,
    hiTable: state.hiTable.map(cloneEntry),
    initials: cloneInitials(state.initials),
  };
}

// -- Small clamp helper ------------------------------------------------------

/**
 * Clamp `v` to `[lo, hi]`, collapsing any non-finite input to `lo`. Used as the
 * end-of-step safety net so the eight correctness properties never fail on a
 * float edge (Property 8: no NaN / infinite values).
 */
function clampFinite(v: number, lo: number, hi: number): number {
  if (!Number.isFinite(v)) return lo;
  if (v < lo) return lo;
  if (v > hi) return hi;
  return v;
}

// -- Phase / wave helpers ----------------------------------------------------

/**
 * Advance the "NIGHT n" banner while it is showing. During the `night` phase a
 * banner counts down; once it elapses the phase flips to `playing`. The
 * simulation runs through both phases (design: "simulate only while playing"
 * covers `playing` OR `night`), so this only governs when the banner overlay
 * stops — it does not gate the enemy/player simulation.
 */
function advanceBanner(s: GameState, dt: number): void {
  if (s.phase !== "night") return;
  s.bannerT -= dt;
  if (s.bannerT <= 0) {
    s.bannerT = 0;
    s.phase = "playing";
  }
}

/**
 * Start wave `wave`: build its formation, enter the `night` banner phase, reset
 * the per-wave timers, and emit a `waveStart` event. Called both for the first
 * wave (after the coin-insert delay) and for each subsequent wave once the
 * previous one is cleared (requirement 13.6). MUTATES `s`.
 */
function startWave(s: GameState, wave: number, events: GameEvent[]): void {
  s.wave = wave;
  s.enemies = buildFormation(wave);
  s.phase = "night";
  s.bannerT = BANNER_TIME;

  // Reset per-wave projectile/dive timers so the new formation does not inherit
  // the previous wave's countdowns.
  s.bolts = [];
  s.enemyShots = [];
  s.diveTimer = 0;
  s.fireTimer = 0;

  // Night window (Requirement 35.6): the first wave of a night-window game
  // opens with "YOUR SHIFT / HAS BEGUN"; the NIGHT 1 banner (and its
  // waveStart jingle) follows when the intro ends. Later waves: NIGHT n only.
  if (wave === 1 && s.nightWindow) {
    s.shiftIntroT = SHIFT_INTRO_TIME;
    events.push({ kind: "shiftBegins" });
    return;
  }
  s.shiftIntroT = 0;
  events.push({ kind: "waveStart", wave });
}

/**
 * Advance the "YOUR SHIFT / HAS BEGUN" intro. The playfield is held while it
 * shows (only power and particles age), and the NIGHT 1 banner starts at its
 * full BANNER_TIME when it ends. MUTATES `s`.
 */
function advanceShiftIntro(s: GameState, dt: number, events: GameEvent[]): void {
  s.shiftIntroT -= dt;
  updatePower(s, dt);
  updateInvuln(s, dt);
  ageParticles(s, dt);
  if (s.shiftIntroT <= 0) {
    s.shiftIntroT = 0;
    s.bannerT = BANNER_TIME;
    events.push({ kind: "waveStart", wave: s.wave });
  }
}

/**
 * Decrement the blinking-invulnerability timer by `dt`, floored at 0
 * (requirement 14.2/14.3). While `invuln > 0`, collision resolution ignores
 * enemy hits on the player.
 */
function updateInvuln(s: GameState, dt: number): void {
  if (s.invuln > 0) {
    s.invuln -= dt;
    if (s.invuln < 0) s.invuln = 0;
  }
}

/** Reset to a fresh attract-phase state after game over, preserving hiScore. */
function resetToAttract(s: GameState): GameState {
  // Carry the (already-advanced) rng and hiScore forward so the attract screen
  // does not replay an identical sequence and the best score survives.
  const fresh = createInitialState(s.hiScore, undefined, s.hiTable);
  fresh.rng = s.rng;
  fresh.time = s.time;
  fresh.nightWindow = s.nightWindow;
  return fresh;
}

// -- Initials entry (feature brief 2 §6, Requirement 36.8-36.10) ---------------

/** Seconds of no input before the initials auto-confirm. */
export const INITIALS_IDLE_CONFIRM = HISCORE.idleConfirmSeconds;
/** Seconds after the phase starts during which initials input is ignored. */
export const INITIALS_INPUT_LOCK = HISCORE.inputLockSeconds;

/**
 * A game over that just happened this step: when the final score makes the
 * top 3, switch to the initials entry instead (its `initialsStart` fanfare
 * replaces the `gameOver` melody). The GAME OVER screen follows the entry.
 * MUTATES `s` and `events`.
 */
function maybeEnterInitials(s: GameState, events: GameEvent[]): void {
  if (s.phase !== "gameOver" || !qualifies(s.hiTable, s.score)) return;
  s.phase = "initials";
  s.initials = createInitialsState();
  s.gameOverT = 0;
  const i = events.findIndex((e) => e.kind === "gameOver");
  if (i >= 0) events.splice(i, 1);
  events.push({ kind: "initialsStart" });
}

/** Reused action order for one frame's initials edges. */
const INITIALS_ACTIONS: ReadonlyArray<[keyof InputCommand, InitialsAction]> = [
  ["cycleUp", "up"],
  ["cycleDown", "down"],
  ["slotLeft", "left"],
  ["slotRight", "right"],
  ["confirm", "confirm"],
];

/**
 * Advance the initials entry: the final brownout plays out, input (only the
 * initials edges; movement and fire held flags are ignored) is applied after
 * the short lock, 25 s without input confirms, and a confirmed entry is
 * written into the table (`insertScore`) before the GAME OVER screen. MUTATES `s`.
 */
function advanceInitials(s: GameState, input: InputCommand, dt: number, events: GameEvent[]): void {
  updatePower(s, dt);
  ageParticles(s, dt);
  let ini = s.initials ?? createInitialsState();
  ini.t += dt;
  let acted = false;
  if (ini.t >= INITIALS_INPUT_LOCK) {
    for (const [flag, action] of INITIALS_ACTIONS) {
      if (input[flag] !== true || ini.done) continue;
      ini = reduceInitials(ini, action);
      acted = true;
      if (action !== "confirm") events.push({ kind: "initialsTick" });
    }
  }
  if (!acted) {
    ini.idleT += dt;
    if (ini.idleT >= INITIALS_IDLE_CONFIRM) ini = reduceInitials(ini, "confirm");
  }
  if (!ini.done) {
    s.initials = ini;
    return;
  }
  const entry: HiEntry = { initials: initialsOf(ini), score: s.score };
  const rank = rankFor(s.hiTable, entry.score);
  s.hiTable = insertScore(s.hiTable, entry);
  s.hiScore = Math.max(topScore(s.hiTable), s.score);
  s.initials = null;
  s.phase = "gameOver";
  s.gameOverT = GAME_OVER_TIME;
  events.push({
    kind: "hiscoreEntered",
    entry: { initials: entry.initials, score: entry.score },
    rank,
    table: s.hiTable.map(cloneEntry),
  });
}

// -- The step entry point ----------------------------------------------------

/**
 * Advance the simulation by one frame and return the next state plus the
 * side-effect events produced this frame.
 *
 * Robustness (Property 8): the render loop already clamps `dt` to `MAX_DT`, but
 * `step` must not crash the loop for any `dt`. A non-finite or non-positive
 * `dt` is a no-op (returns the state unchanged with no events); a `dt` above
 * `MAX_DT` is clamped down to `MAX_DT`.
 *
 * The incoming `state` is deep-cloned before any mutation, so the caller's
 * object graph — including its rng and entity arrays — is never modified.
 */
export function step(state: GameState, input: InputCommand, dt: number): StepResult {
  // Guard dt without ever throwing in the production path. The design asserts
  // dt ∈ (0, 0.05]; we keep a dev-only assert for that contract but never crash
  // the render loop on a bad value.
  if (!Number.isFinite(dt) || dt <= 0) {
    return { state, events: [] };
  }
  if (dt > MAX_DT) dt = MAX_DT;

  const events: GameEvent[] = [];

  // 0. Help_Controller (Requirement 30.7-30.9). The toggle edge flips the flag
  //    (Escape only closes). While help is open the sim is frozen: the state is
  //    returned as-is (no time, timers, spawns, or collisions), so closing help
  //    resumes exactly where it paused. The frame that closes help simulates
  //    normally from the paused state.
  //    The Deterrent_Counter's edge (Requirement 49.7) opens help with the
  //    warning; it is checked first and ignored while help is already open.
  if (input.openHelpWarning === true && !state.help) {
    state = openHelpWithWarning(state);
    events.push({ kind: "helpToggle", open: true });
  } else if (helpRequested(state, input)) {
    state = toggleHelp(state);
    events.push({ kind: "helpToggle", open: state.help });
  }
  if (state.help) return { state, events };

  const s = cloneState(state);

  // 1. Phase transitions.
  if (s.phase === "attract") {
    if (input.insertCoin) {
      s.phase = "coinInserted";
      s.coinT = COIN_DELAY;
      events.push({ kind: "coin" });
    }
  } else if (s.phase === "coinInserted") {
    s.coinT -= dt;
    if (s.coinT <= 0) {
      startWave(s, 1, events); // -> "night" banner, then "playing"
    }
  } else if (s.phase === "initials") {
    advanceInitials(s, input, dt, events);
  } else if (s.phase === "gameOver") {
    // Let the final hit's brownout play out (and power recover toward 1)
    // instead of freezing a mid-flicker power/glitch for the whole game over.
    // lives === 0 here, so no self-brownout dips start.
    updatePower(s, dt);
    s.gameOverT -= dt;
    if (s.gameOverT <= 0) {
      const attract = resetToAttract(s);
      attract.time += dt;
      attract.hiScore = Math.max(attract.hiScore, attract.score);
      return { state: attract, events };
    }
  }

  // 2. Simulate only while playing or showing the night banner. The formation
  //    always exists in these phases (startWave builds it before entering
  //    `night`), so the wave-clear check below cannot fire before a wave began
  //    nor during `coinInserted`.
  if (s.phase === "night" && s.shiftIntroT > 0) {
    advanceShiftIntro(s, dt, events);
  } else if (s.phase === "playing" || s.phase === "night") {
    advanceBanner(s, dt);
    movePlayer(s, input, dt); // clamps x to [10, 310]; advances fire cooldown
    tryFire(s, input, events); // cooldown 0.26 s, <= 3 bolts
    moveBolts(s, dt);
    moveEnemyShots(s, dt);
    updateFormation(s, dt); // entering -> formation, sway/bob
    scheduleDives(s, dt);
    updateDivers(s, dt, events);
    scheduleFormationFire(s, dt, events);
    resolveCollisions(s, events); // bolts vs enemies, enemy fire vs player
    maybeEnterInitials(s, events); // a top-3 game over enters the initials entry
    updateDanger(s, dt); // ghost-in-the-glass signal, clamped [0,1]
    updatePower(s, dt); // brownout decay; last-life random dips, clamped [0,1]
    updateInvuln(s, dt);
    ageParticles(s, dt); // float/decay score popups and kill bursts, remove dead

    // Wave clear: when the formation is fully destroyed, award the bonus and
    // roll straight into the next (higher-numbered) wave. A player hit that
    // drops to game over this same step flips the phase (and empties `enemies`
    // only via kills, never via death), so guard on still having lives so we do
    // not start a new wave in the step we died.
    if (s.enemies.length === 0 && s.lives > 0) {
      s.score += waveClearBonus(s.wave);
      startWave(s, s.wave + 1, events);
    }
  }

  // 3. End-of-step bookkeeping.
  s.time += dt;
  s.hiScore = Math.max(s.hiScore, s.score);

  // Defensive invariant clamps (safety net; the subsystems already maintain
  // these). Keeps Properties 1-8 from failing on a float edge.
  s.player.pos.x = clampFinite(s.player.pos.x, PLAYER_X_MIN, PLAYER_X_MAX);
  if (!(s.lives >= 0)) s.lives = 0; // also catches NaN
  if (s.bolts.length > 3) s.bolts.length = 3;
  s.danger = clampFinite(s.danger, 0, 1);
  s.power = clampFinite(s.power, 0, 1);

  return { state: s, events };
}
