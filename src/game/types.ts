// Core data model for the pure 2D shooter simulation.
//
// This file is PURE TypeScript: no DOM imports, no Three.js imports. It declares
// only data shapes (types/interfaces). Rendering, audio, and scene layers
// consume these shapes but are never imported here. See
// `.kiro/specs/graveyard-shift/design.md` (Data Models, Components) and
// requirements 2.1, 2.2, 14.1.

// -- Vectors and geometry helpers --------------------------------------------

export interface Vec2 {
  x: number;
  y: number;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Linear-space RGB (0..~N), used by the lighting/sampler layers. */
export interface RgbLinear {
  r: number;
  g: number;
  b: number;
}

// -- Deterministic PRNG state ------------------------------------------------

/**
 * State for the deterministic xoshiro128-style PRNG (implemented in rng.ts,
 * task 2.2). Kept here as pure data so the simulation is reproducible for
 * property tests. Four 32-bit words.
 */
export interface RngState {
  s0: number;
  s1: number;
  s2: number;
  s3: number;
}

// -- Game phases -------------------------------------------------------------

export type Phase =
  | "attract"
  | "coinInserted"
  | "night"
  | "playing"
  | "gameOver"
  /** Entering initials after a qualifying game over (Requirement 36.8). */
  | "initials";

// -- High scores (feature brief 2 §6, Requirement 36) ----------------------

/** One high-score table entry. `initials` is exactly 3 chars from A-Z, space, "?". */
export interface HiEntry {
  initials: string;
  score: number;
}

/** The initials-entry screen's state (non-null only in the "initials" phase). */
export interface InitialsState {
  /** The three letters, each one char from A-Z, space, "?". */
  slots: [string, string, string];
  /** Selected slot. */
  cursor: 0 | 1 | 2;
  /** Seconds since the last action; at 25 s the entry auto-confirms. */
  idleT: number;
  /** Seconds since the phase began (input is locked for the first 0.6 s). */
  t: number;
  /** Set by "confirm"; the sim then records the entry and leaves the phase. */
  done: boolean;
}

// -- Enemies -----------------------------------------------------------------

export type EnemyKind = "ghost" | "bat" | "skull";
export type EnemyMode = "entering" | "formation" | "diving" | "returning";

export interface Enemy {
  kind: EnemyKind;
  /** Hit points: skull = 2, otherwise 1. */
  hp: number;
  pos: Vec2;
  /** Slot in the 4x8 formation. */
  homeCol: number;
  homeRow: number;
  mode: EnemyMode;
  /** White-flash-on-hit timer (seconds remaining). */
  flashT: number;
  /** Per-diver aimed-shot timer (seconds remaining). */
  fireT: number;
  /**
   * Entry/dive progress parameter in [0, 1]. Used while `mode === "entering"`
   * to interpolate the swoop-in path, and reused to time a dive/return.
   */
  pathT: number;
  /** Phase accumulator for the diving zig-zag/homing wobble. */
  zigzag: number;
}

// -- Player and projectiles --------------------------------------------------

export interface Player {
  /** y is fixed at 214; x is clamped to [10, 310]. */
  pos: Vec2;
  /** Fire cooldown remaining in seconds (0.26 s between shots). */
  cooldown: number;
}

/** A player shot. Travels up at 250 px/s; at most 3 on screen. */
export interface Bolt {
  pos: Vec2;
}

/** An enemy shot: aimed (fired by a diver) or straight-down (formation fire). */
export interface Shot {
  pos: Vec2;
  vel: Vec2;
  kind: "aimed" | "straight";
}

// -- Transient render data (plain data the renderer reads later) -------------

/** Floating "+points" popup spawned on a kill. */
export interface ScorePopup {
  pos: Vec2;
  value: number;
  /** Lifetime remaining in seconds. */
  t: number;
}

/** A single pixel-burst particle from a kill. */
export interface Burst {
  pos: Vec2;
  vel: Vec2;
  /** Lifetime remaining in seconds. */
  t: number;
  color: string;
}

// -- Top-level game state ----------------------------------------------------

export interface GameState {
  phase: Phase;
  score: number;
  hiScore: number;
  /** "NIGHT n" wave number. */
  wave: number;
  /** Starts at 3. */
  lives: number;

  player: Player;
  bolts: Bolt[];
  enemyShots: Shot[];
  enemies: Enemy[];

  /** [0,1] — drives the ghost-in-the-glass warning. */
  danger: number;
  /** [0,1] — brownout / power level. */
  power: number;
  /** Seconds of blinking invulnerability remaining. */
  invuln: number;

  /** "NIGHT n" banner timer (seconds remaining). */
  bannerT: number;
  /** Game-over screen timer (seconds remaining). */
  gameOverT: number;

  // --- transition timers the step algorithm needs ---
  /** Coin-insert delay before the first wave starts (~0.65 s). */
  coinT: number;
  /** Active hit-brownout flicker timer (~0.7 s). */
  brownoutT: number;
  /** Last-life self-brownout dip timer (~0.18 s). */
  dipT: number;

  // --- enemy-behavior timers (enemies.ts, task 5.1) ---
  /**
   * Seconds remaining until the next dive is scheduled. Set to a fresh
   * randomized interval whenever it fires; counts down in `scheduleDives`.
   */
  diveTimer: number;
  /**
   * Seconds remaining until the next formation (straight-down) shot. Set to a
   * fresh randomized interval whenever it fires; counts down in
   * `scheduleFormationFire`.
   */
  fireTimer: number;

  // --- transient particle/popup data for the renderer (plain data) ---
  scorePopups: ScorePopup[];
  bursts: Burst[];

  /** Deterministic PRNG state. */
  rng: RngState;
  /** Accumulated simulation time in seconds. */
  time: number;
  /**
   * Help_Controller pause flag (feature brief 2 §4, Requirement 30). A boolean
   * overlay on top of `phase`: while true, `step` is frozen (advances no time,
   * no timers, no spawns, no collisions) and the renderer draws the HOW TO
   * PLAY page. Timers that live outside the sim (creep, figure) must advance
   * by `simDt(state, dt)` from `help.ts`, which is 0 while help is open.
   */
  help: boolean;
  /**
   * Help_Warning (polish brief 3 §4, Requirement 49.7, 49.9): help was opened
   * by the Deterrent_Counter, so the page shows a blinking red "PLAY WITH YOUR
   * KEYBOARD!". Invariant: `helpWarning` implies `help`; closing help clears it.
   */
  helpWarning: boolean;
  /**
   * Night window (feature brief 2 §5, Requirement 35.6), set by the main loop
   * from `src/atmosphere/nightWindow.ts` (the sim never reads the clock). A
   * game whose first wave starts while this is true shows the
   * "YOUR SHIFT / HAS BEGUN" intro before the NIGHT 1 banner.
   */
  nightWindow: boolean;
  /**
   * Seconds left in the "YOUR SHIFT / HAS BEGUN" intro (0 = none). Only set on
   * wave 1 of a night-window game. While positive the phase is "night", the
   * NIGHT 1 banner timer waits, and the playfield is held (no enemy movement,
   * fire or collisions), so the intro costs the player nothing.
   */
  shiftIntroT: number;
  /**
   * The high-score table (≤ 3 entries, sorted descending). Seeded by the
   * caller from persistence (`hiscore.ts`); the sim only updates it through
   * `insertScore` when initials are confirmed. HUD "HI" = top entry
   * (`hiScore` mirrors it, rising live while a game beats it).
   */
  hiTable: HiEntry[];
  /** Initials entry; non-null only while `phase === "initials"`. */
  initials: InitialsState | null;
}

// -- Step result and events --------------------------------------------------

export interface StepResult {
  /** Next state (a new object; the input state is not mutated). */
  state: GameState;
  /** Side-effect requests for the audio/light layers to consume. */
  events: GameEvent[];
}

export type GameEvent =
  | { kind: "coin" }
  | { kind: "shoot" }
  | { kind: "kill"; diving: boolean }
  | { kind: "skullHit" }
  | { kind: "playerHit" }
  | { kind: "waveStart"; wave: number }
  | { kind: "gameOver" }
  | { kind: "explosionFlash" }
  /** The night-window "YOUR SHIFT / HAS BEGUN" intro started (low tone). */
  | { kind: "shiftBegins" }
  /** Help was toggled (button click sound + 3 mm press). `open` is the new state. */
  | { kind: "helpToggle"; open: boolean }
  /** A qualifying game-over score opened the initials entry (fanfare). */
  | { kind: "initialsStart" }
  /** A letter cycled or the slot cursor moved (tick). */
  | { kind: "initialsTick" }
  /**
   * Initials confirmed: `table` is the new table (persist it), `rank` the new
   * entry's index (the note writes it in by hand).
   */
  | { kind: "hiscoreEntered"; entry: HiEntry; rank: number; table: HiEntry[] };

// -- Sprites (pure string-grid pixel art data) -------------------------------

export interface SpriteDef {
  w: number;
  h: number;
  /** One or more animation frames; each frame is `h` rows of `w`-char strings. */
  frames: string[][];
  /** Maps a frame character to a CSS color string. */
  palette: Record<string, string>;
}

// -- Input -------------------------------------------------------------------

export interface InputCommand {
  moveLeft: boolean;
  moveRight: boolean;
  fire: boolean;
  insertCoin: boolean;
  toggleCamera: boolean;
  /** Edge: H, "?", or the cabinet's help button. Toggles help. */
  toggleHelp: boolean;
  /** Edge: Escape. Closes help when it is open; ignored otherwise. */
  closeHelp: boolean;
  /**
   * Edge from the Deterrent_Counter (Requirement 49.7): open help with the
   * Help_Warning set. Ignored while help is already open.
   */
  openHelpWarning: boolean;
  /**
   * Edge: F (Requirement 50.4). main.ts toggles Reduce_Flashing on it outside
   * Initials_Entry; the sim ignores it.
   */
  toggleFlash: boolean;
  /**
   * Edges for the initials entry (Requirement 36.9), produced in every phase
   * but read by the sim only while `phase === "initials"`, so they never
   * change gameplay elsewhere. Keyboard: ArrowUp/KeyW/KeyD -> cycleUp,
   * ArrowDown/KeyS/KeyA -> cycleDown, ArrowLeft -> slotLeft, ArrowRight ->
   * slotRight, a fresh fire press (Space/Z/X/Enter) -> confirm.
   */
  cycleUp: boolean;
  cycleDown: boolean;
  slotLeft: boolean;
  slotRight: boolean;
  confirm: boolean;
}
