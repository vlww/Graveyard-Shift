// Property-based tests for the pure game step (task 7, Properties 1-8).
//
// These exercise `step` over randomized InputCommand sequences and dt values,
// using fast-check. Because `src/game/` is pure and seeded by `RngState`, a
// given (seed, inputs, dts) always yields the same run, so counterexamples
// shrink and reproduce. See the design "Correctness Properties" section.

import { describe, it, expect } from "vitest";
import fc from "fast-check";

import { step, COIN_DELAY, BANNER_TIME, SHIFT_INTRO_TIME, INITIALS_INPUT_LOCK } from "./update";
import { createInitialState } from "./state";
import { waveClearBonus } from "./scoring";
import { helpRequested, openHelpWithWarning, simDt, toggleHelp } from "./help";
import type { GameState, InputCommand } from "./types";

// -- Helpers -----------------------------------------------------------------

const MAX_DT = 0.05;

/** A no-op input (nothing pressed). */
function idleInput(): InputCommand {
  return {
    moveLeft: false,
    moveRight: false,
    fire: false,
    insertCoin: false,
    toggleCamera: false,
    toggleHelp: false,
    closeHelp: false,
    openHelpWarning: false,
    toggleFlash: false,
    initialsKeys: "",
  };
}

/**
 * Drive a fresh state from "attract" into "playing" deterministically for the
 * given seed. Insert a coin, step past the coin delay into the NIGHT banner,
 * then past the banner into "playing". Returns a state whose phase is
 * "playing" with a live formation.
 */
function freshPlaying(seed: number): GameState {
  let s = createInitialState(12340, seed);

  // attract -> coinInserted
  s = step(s, { ...idleInput(), insertCoin: true }, MAX_DT).state;
  expect(s.phase).toBe("coinInserted");

  // Step through the coin delay (coinT = COIN_DELAY) until the first wave
  // starts (phase -> "night").
  let guard = 0;
  while (s.phase === "coinInserted" && guard++ < 1000) {
    s = step(s, idleInput(), MAX_DT).state;
  }
  expect(s.phase).toBe("night");

  // Step through the NIGHT banner (bannerT = BANNER_TIME) into "playing".
  guard = 0;
  while (s.phase === "night" && guard++ < 1000) {
    s = step(s, idleInput(), MAX_DT).state;
  }
  expect(s.phase).toBe("playing");
  return s;
}

/**
 * A state on its last life with a top-3 score, one frame before a fatal hit:
 * an enemy shot sits on the player. Stepping it ends the game for real.
 */
function lastLifeQualifying(seed: number, score = 30000): GameState {
  const s = freshPlaying(seed);
  return {
    ...s,
    lives: 1,
    invuln: 0,
    score,
    enemyShots: [{ pos: { x: s.player.pos.x, y: s.player.pos.y }, vel: { x: 0, y: 0 }, kind: "straight" }],
  };
}

/** A state in the "initials" phase, reached through a real fatal hit. */
function freshInitials(seed: number): GameState {
  const s = step(lastLifeQualifying(seed), idleInput(), MAX_DT).state;
  expect(s.phase).toBe("initials");
  return s;
}

type StartKind = "play" | "initials" | "lastLife";
function freshStart(seed: number, kind: StartKind): GameState {
  if (kind === "initials") return freshInitials(seed);
  if (kind === "lastLife") return { ...lastLifeQualifying(seed), enemyShots: [] };
  return freshPlaying(seed);
}

// -- fast-check arbitraries --------------------------------------------------

/** A 32-bit seed. */
const seedArb = fc.integer({ min: 0, max: 0xffffffff });

/**
 * A rare edge (~1 in 8). Help toggles use it so `help = true` states are
 * reachable in every sequence without freezing most of the run (Properties
 * 1-8 must keep holding in, and around, the paused states).
 */
const rareArb = fc.integer({ min: 0, max: 7 }).map((n) => n === 0);

/** A single InputCommand. */
const inputArb: fc.Arbitrary<InputCommand> = fc.record({
  moveLeft: fc.boolean(),
  moveRight: fc.boolean(),
  fire: fc.boolean(),
  insertCoin: fc.boolean(),
  toggleCamera: fc.boolean(),
  toggleHelp: rareArb,
  closeHelp: rareArb,
  // The Deterrent_Counter's edge (Requirement 49.7): reachable states include
  // help opened with the warning.
  openHelpWarning: rareArb,
  toggleFlash: rareArb,
  // Initials key codes (read only in the "initials" phase). Enter is rare so
  // the entry screen survives long enough to be exercised.
  initialsKeys: fc
    .array(fc.oneof(fc.constantFrom("A", "Z", "7", "\b", " ", "^", "v", "<", ">", "?"), rareArb.map((r) => (r ? "\n" : ""))), {
      maxLength: 3,
    })
    .map((ks) => ks.join("").slice(0, 8)),
});

/** An InputCommand that never opens, toggles, or closes help. */
const noToggleInputArb: fc.Arbitrary<InputCommand> = inputArb.map((i) => ({
  ...i,
  toggleHelp: false,
  closeHelp: false,
  openHelpWarning: false,
  toggleFlash: false,
}));

/** A dt strictly in (0, 0.05]. */
const dtArb = fc
  .double({ min: Number.MIN_VALUE, max: MAX_DT, noNaN: true })
  .filter((d) => d > 0 && d <= MAX_DT);

/**
 * A starting state: live play, the initials entry (Requirement 36.8), or the
 * last life with a qualifying score, so Properties 1-8 are checked in and
 * around the initials phase too.
 */
const startArb: fc.Arbitrary<GameState> = fc
  .tuple(seedArb, fc.constantFrom<StartKind>("play", "initials", "lastLife"))
  .map(([seed, kind]) => freshStart(seed, kind));

/** A sequence of (input, dt) steps. */
const sequenceArb = fc.array(fc.tuple(inputArb, dtArb), {
  minLength: 1,
  maxLength: 80,
});

// -- Numeric walkers (for Property 8) ----------------------------------------

/** True if any number reachable in `value` is NaN or non-finite. */
function hasBadNumber(value: unknown, seen = new Set<unknown>()): boolean {
  if (typeof value === "number") return !Number.isFinite(value);
  if (value === null || typeof value !== "object") return false;
  if (seen.has(value)) return false;
  seen.add(value);
  for (const v of Object.values(value as Record<string, unknown>)) {
    if (hasBadNumber(v, seen)) return true;
  }
  return false;
}

/** Assert the shared invariants hold on a post-step state. */
function assertInvariants(s: GameState): void {
  // Property 3: player x in [10, 310].
  expect(s.player.pos.x).toBeGreaterThanOrEqual(10);
  expect(s.player.pos.x).toBeLessThanOrEqual(310);
  // Property 4: bolt cap.
  expect(s.bolts.length).toBeLessThanOrEqual(3);
  // Property 5: no dead enemy lingers.
  expect(s.enemies.every((e) => e.hp > 0)).toBe(true);
  // Property 7: danger in [0, 1].
  expect(s.danger).toBeGreaterThanOrEqual(0);
  expect(s.danger).toBeLessThanOrEqual(1);
  // Lives floor.
  expect(s.lives).toBeGreaterThanOrEqual(0);
}

// ---------------------------------------------------------------------------

describe("step — Property 1: score monotonicity (Validates: Requirements 22.1)", () => {
  it("score never decreases across a step, except when a game resets to attract", () => {
    fc.assert(
      fc.property(startArb, sequenceArb, (start, seq) => {
        let s = start;
        for (const [input, dt] of seq) {
          const prevScore = s.score;
          const prevPhase = s.phase;
          const next = step(s, input, dt).state;
          // The only paths that lower score leave game over: the reset to
          // attract and the quick replay (Requirement 54), both of which
          // rebuild a fresh state (score 0). Within a single game score is
          // monotonic.
          const resetToAttract =
            prevPhase === "gameOver" && (next.phase === "attract" || next.phase === "coinInserted");
          if (!resetToAttract) {
            expect(next.score).toBeGreaterThanOrEqual(prevScore);
          }
          s = next;
        }
      }),
      { numRuns: 300 },
    );
  });
});

describe("step — Property 2: lives floor and game-over trigger (Validates: Requirements 22.2)", () => {
  it("lives >= 0 always, and gameOver holds exactly when lives hit 0", () => {
    fc.assert(
      fc.property(startArb, sequenceArb, (start, seq) => {
        let s = start;
        for (const [input, dt] of seq) {
          const next = step(s, input, dt).state;
          expect(next.lives).toBeGreaterThanOrEqual(0);

          // While actively playing with lives remaining, we must not be in
          // gameOver. When lives reach 0 during play, the phase must be
          // gameOver (the hit that drops lives to 0 flips the phase in the same
          // step). Note the gameOver screen later resets to a fresh attract
          // state (lives 3), so only assert the biconditional for the play /
          // night / gameOver phases driven by the simulation.
          if (next.phase === "playing" || next.phase === "night") {
            expect(next.lives).toBeGreaterThan(0);
          }
          if (next.phase === "gameOver" || next.phase === "initials") {
            expect(next.lives).toBe(0);
          }
          // The entry state exists exactly in the initials phase.
          expect(next.initials !== null).toBe(next.phase === "initials");
          s = next;
        }
      }),
      { numRuns: 300 },
    );
  });
});

describe("step — Property 3: player bounds (Validates: Requirements 22.3)", () => {
  it("player.pos.x stays within [10, 310] after any step", () => {
    fc.assert(
      fc.property(startArb, sequenceArb, (start, seq) => {
        let s = start;
        for (const [input, dt] of seq) {
          s = step(s, input, dt).state;
          expect(s.player.pos.x).toBeGreaterThanOrEqual(10);
          expect(s.player.pos.x).toBeLessThanOrEqual(310);
        }
      }),
      { numRuns: 300 },
    );
  });
});

describe("step — Property 4: bolt cap (Validates: Requirements 22.4)", () => {
  it("bolts.length never exceeds 3 after any step", () => {
    fc.assert(
      fc.property(startArb, sequenceArb, (start, seq) => {
        let s = start;
        for (const [input, dt] of seq) {
          s = step(s, input, dt).state;
          expect(s.bolts.length).toBeLessThanOrEqual(3);
        }
      }),
      { numRuns: 300 },
    );
  });
});

describe("step — Property 5: no dead enemies linger (Validates: Requirements 22.5)", () => {
  it("no enemy with hp <= 0 remains after any step", () => {
    fc.assert(
      fc.property(startArb, sequenceArb, (start, seq) => {
        let s = start;
        for (const [input, dt] of seq) {
          s = step(s, input, dt).state;
          expect(s.enemies.every((e) => e.hp > 0)).toBe(true);
        }
      }),
      { numRuns: 300 },
    );
  });
});

describe("step — Property 6: wave progression (Validates: Requirements 22.6)", () => {
  it("clearing all enemies awards waveClearBonus(wave) and starts wave+1", () => {
    fc.assert(
      fc.property(seedArb, dtArb, (seed, dt) => {
        const base = freshPlaying(seed);
        // Force an empty formation to model a cleared wave. step reads enemies
        // via the public API; we mutate a copy's enemies to [] and step once.
        const cleared: GameState = {
          ...base,
          enemies: [],
          bolts: [],
          enemyShots: [],
        };
        const prevWave = cleared.wave;
        const prevScore = cleared.score;

        const next = step(cleared, idleInput(), dt).state;

        // Wave advances by exactly 1 and the bonus for the previous wave is
        // awarded. startWave then enters the NIGHT banner for the next wave.
        expect(next.wave).toBe(prevWave + 1);
        expect(next.score).toBe(prevScore + waveClearBonus(prevWave));
        expect(next.enemies.length).toBeGreaterThan(0);
      }),
      { numRuns: 200 },
    );
  });

  it("a wave with enemies remaining does not advance the wave number", () => {
    fc.assert(
      fc.property(seedArb, dtArb, (seed, dt) => {
        const s = freshPlaying(seed);
        // The fresh formation still has enemies, so the wave must not advance.
        expect(s.enemies.length).toBeGreaterThan(0);
        const next = step(s, idleInput(), dt).state;
        if (next.enemies.length > 0) {
          expect(next.wave).toBe(s.wave);
        }
      }),
      { numRuns: 200 },
    );
  });
});

describe("step — Property 7: danger range (Validates: Requirements 22.7)", () => {
  it("danger stays within [0, 1] after any step", () => {
    fc.assert(
      fc.property(startArb, sequenceArb, (start, seq) => {
        let s = start;
        for (const [input, dt] of seq) {
          s = step(s, input, dt).state;
          expect(s.danger).toBeGreaterThanOrEqual(0);
          expect(s.danger).toBeLessThanOrEqual(1);
        }
      }),
      { numRuns: 300 },
    );
  });
});

describe("step — Property 8: update stability (Validates: Requirements 22.8)", () => {
  it("produces no NaN / infinite values and holds all invariants for any dt in (0, 0.05]", () => {
    fc.assert(
      fc.property(startArb, sequenceArb, (start, seq) => {
        let s = start;
        for (const [input, dt] of seq) {
          s = step(s, input, dt).state;
          expect(hasBadNumber(s)).toBe(false);
          assertInvariants(s);
        }
      }),
      { numRuns: 300 },
    );
  });

  it("does not mutate the input state and returns a distinct object", () => {
    fc.assert(
      fc.property(startArb, inputArb, dtArb, (start, input, dt) => {
        const s = start;
        const before = JSON.stringify(s);
        const result = step(s, input, dt);
        const after = JSON.stringify(s);
        // Input untouched.
        expect(after).toBe(before);
        // Returned state is a new object.
        expect(result.state).not.toBe(s);
      }),
      { numRuns: 200 },
    );
  });

  it("stepping a deeply-frozen state does not throw and leaves it unchanged", () => {
    // A frozen input would throw if step tried to mutate it in place.
    const deepFreeze = <T>(obj: T): T => {
      if (obj && typeof obj === "object") {
        for (const v of Object.values(obj)) deepFreeze(v);
        Object.freeze(obj);
      }
      return obj;
    };
    fc.assert(
      fc.property(seedArb, inputArb, dtArb, (seed, input, dt) => {
        const s = deepFreeze(freshPlaying(seed));
        expect(() => step(s, input, dt)).not.toThrow();
      }),
      { numRuns: 100 },
    );
  });
});

describe("step — timers: coin delay and NIGHT banner (seconds via dt)", () => {
  it("coin insert starts the first wave after COIN_DELAY, then banner holds for BANNER_TIME", () => {
    // attract -> coinInserted on the insert-coin step.
    let s = createInitialState(12340, 1);
    s = step(s, { ...idleInput(), insertCoin: true }, MAX_DT).state;
    expect(s.phase).toBe("coinInserted");

    // Step with dt summing past COIN_DELAY (0.65 s) so startWave runs: phase
    // becomes "night" with the banner freshly set to BANNER_TIME (2.0).
    const dt = 0.05;
    let coinElapsed = 0;
    let guard = 0;
    while (s.phase === "coinInserted" && guard++ < 1000) {
      s = step(s, idleInput(), dt).state;
      coinElapsed += dt;
    }
    expect(coinElapsed).toBeGreaterThanOrEqual(COIN_DELAY);
    expect(s.phase).toBe("night");
    // startWave sets bannerT = BANNER_TIME, and advanceBanner runs in the same
    // step (phase is already "night"), so one dt has already been spent.
    expect(s.bannerT).toBeCloseTo(BANNER_TIME - dt, 6);

    // Step while bannerT is still above one dt: stays "night" with bannerT > 0.
    // This brackets the transition from just UNDER BANNER_TIME elapsed.
    while (s.bannerT > dt) {
      s = step(s, idleInput(), dt).state;
      expect(s.phase).toBe("night");
      expect(s.bannerT).toBeGreaterThan(0);
    }

    // One more step crosses BANNER_TIME total: bannerT clamps to 0 and the
    // phase flips to "playing".
    s = step(s, idleInput(), dt).state;
    expect(s.bannerT).toBe(0);
    expect(s.phase).toBe("playing");
  });
});

// -- Help_Controller (feature brief 2 §4, Requirement 30) --------------------

/**
 * A reachable state: start in attract or in play for `seed`, then run `seq`
 * (which may itself open and close help, so the result can be paused or not).
 */
function reachable(seed: number, from: "attract" | StartKind, seq: ReadonlyArray<[InputCommand, number]>): GameState {
  let s = from === "attract" ? createInitialState(12340, seed) : freshStart(seed, from);
  for (const [input, dt] of seq) s = step(s, input, dt).state;
  return s;
}

const reachableArb = fc
  .tuple(
    seedArb,
    fc.constantFrom<"attract" | StartKind>("attract", "play", "initials", "lastLife"),
    fc.array(fc.tuple(inputArb, dtArb), { maxLength: 60 }),
  )
  .map(([seed, from, seq]) => reachable(seed, from, seq));

describe("step — Property 25: help pause freezes the simulation (Validates: Requirements 30.8)", () => {
  it("with help open, any non-toggle input and dt leave the whole state unchanged", () => {
    fc.assert(
      fc.property(
        reachableArb,
        fc.boolean(),
        fc.array(fc.tuple(noToggleInputArb, dtArb), { minLength: 1, maxLength: 40 }),
        (base, warn, frozenSeq) => {
          // Paused by either opener; `helpWarning ⇒ help` holds by construction.
          const paused = base.help ? base : warn ? openHelpWithWarning(base) : toggleHelp(base);
          expect(!paused.helpWarning || paused.help).toBe(true);
          const before = JSON.stringify(paused);
          let s = paused;
          for (const [input, dt] of frozenSeq) {
            const r = step(s, input, dt);
            s = r.state;
            expect(r.events).toEqual([]);
          }
          // Score, lives, positions, danger, power, invuln, bannerT, every
          // timer, the rng, and time: all identical (the whole state is).
          expect(s.score).toBe(paused.score);
          expect(s.lives).toBe(paused.lives);
          expect(s.player.pos).toEqual(paused.player.pos);
          expect(s.enemies.map((e) => e.pos)).toEqual(paused.enemies.map((e) => e.pos));
          expect(s.danger).toBe(paused.danger);
          expect(s.power).toBe(paused.power);
          expect(s.invuln).toBe(paused.invuln);
          expect(s.bannerT).toBe(paused.bannerT);
          expect(s.time).toBe(paused.time);
          expect(s.rng).toEqual(paused.rng);
          expect(JSON.stringify(s)).toBe(before);
          // Sim-fed timers outside step (creep, figure) freeze via simDt.
          expect(simDt(s, 0.05)).toBe(0);
        },
      ),
      { numRuns: 150 },
    );
  });
});

describe("step — Property 26: toggling help twice is identity (Validates: Requirements 30.9)", () => {
  it("toggleHelp(toggleHelp(s)) is deep-equal to s", () => {
    fc.assert(
      // States showing the Help_Warning are excluded: closing clears it
      // (Requirement 49.9, Property 40). Every other reachable state, paused
      // or not, round-trips; `helpWarning ⇒ help` holds for all of them.
      fc.property(reachableArb.filter((s) => !s.helpWarning), (s) => {
        expect(!s.helpWarning || s.help).toBe(true);
        expect(toggleHelp(toggleHelp(s))).toEqual(s);
      }),
      { numRuns: 150 },
    );
  });

  it("opening help via step, waiting, then closing resumes exactly where it paused", () => {
    fc.assert(
      fc.property(
        reachableArb.filter((s) => !s.help),
        dtArb,
        fc.array(fc.tuple(noToggleInputArb, dtArb), { maxLength: 30 }),
        noToggleInputArb,
        dtArb,
        (s, openDt, frozenSeq, resumeInput, resumeDt) => {
          // Open: the state is only flagged, nothing advances on this frame.
          const opened = step(s, { ...idleInput(), toggleHelp: true }, openDt);
          expect(opened.events).toEqual([{ kind: "helpToggle", open: true }]);
          expect(opened.state).toEqual(toggleHelp(s));
          let p = opened.state;
          for (const [input, dt] of frozenSeq) p = step(p, input, dt).state;
          // Toggling back yields the exact pre-help state.
          expect(toggleHelp(p)).toEqual(s);
          // Closing via step (H or Escape) then runs the same frame the
          // un-paused game would have run.
          const close = { ...resumeInput, closeHelp: true };
          const resumed = step(p, close, resumeDt);
          expect(resumed.events[0]).toEqual({ kind: "helpToggle", open: false });
          expect(resumed.state).toEqual(step(s, resumeInput, resumeDt).state);
        },
      ),
      { numRuns: 150 },
    );
  });
});

describe("step — Property 40: help with warning opens the pause and closes cleanly (Validates: Requirements 49.7, 49.9)", () => {
  it("openHelpWarning on a closed page sets help and helpWarning and changes nothing else", () => {
    fc.assert(
      fc.property(reachableArb.filter((s) => !s.help), noToggleInputArb, dtArb, (s, input, dt) => {
        const r = step(s, { ...input, openHelpWarning: true }, dt);
        expect(r.events).toEqual([{ kind: "helpToggle", open: true }]);
        expect(r.state.help).toBe(true);
        expect(r.state.helpWarning).toBe(true);
        // Every other field (score, lives, positions, timers, rng, time) is unchanged.
        expect({ ...r.state, help: s.help, helpWarning: s.helpWarning }).toEqual(s);
      }),
      { numRuns: 150 },
    );
  });

  it("closing help always clears the warning; a frozen page ignores the edge", () => {
    fc.assert(
      fc.property(
        reachableArb,
        fc.boolean(),
        fc.array(fc.tuple(noToggleInputArb, dtArb), { maxLength: 20 }),
        fc.constantFrom<"toggle" | "escape">("toggle", "escape"),
        dtArb,
        (base, warn, frozenSeq, how, dt) => {
          let p = base.help ? base : warn ? openHelpWithWarning(base) : toggleHelp(base);
          for (const [input, d] of frozenSeq) p = step(p, { ...input, openHelpWarning: true }, d).state;
          expect(p.help).toBe(true);
          const close = how === "toggle" ? { toggleHelp: true } : { closeHelp: true };
          const r = step(p, { ...idleInput(), ...close }, dt);
          expect(r.events[0]).toEqual({ kind: "helpToggle", open: false });
          expect(r.state.help).toBe(false);
          expect(r.state.helpWarning).toBe(false);
          expect(toggleHelp(p).helpWarning).toBe(false);
        },
      ),
      { numRuns: 150 },
    );
  });

  it("helpWarning ⇒ help holds after every step", () => {
    fc.assert(
      fc.property(
        seedArb,
        fc.constantFrom<"attract" | StartKind>("attract", "play", "initials", "lastLife"),
        fc.array(fc.tuple(inputArb, dtArb), { minLength: 1, maxLength: 80 }),
        (seed, from, seq) => {
          let s = from === "attract" ? createInitialState(12340, seed) : freshStart(seed, from);
          for (const [input, dt] of seq) {
            s = step(s, input, dt).state;
            expect(!s.helpWarning || s.help).toBe(true);
          }
        },
      ),
      { numRuns: 150 },
    );
  });
});

describe("help controls", () => {
  it("Escape only closes; it never opens help", () => {
    const s = createInitialState(12340, 7);
    const r = step(s, { ...idleInput(), closeHelp: true }, MAX_DT);
    expect(r.state.help).toBe(false);
    expect(helpRequested(s, { ...idleInput(), closeHelp: true })).toBe(false);
    const open = toggleHelp(s);
    expect(helpRequested(open, { ...idleInput(), closeHelp: true })).toBe(true);
  });

  it("an insert-coin press while help is open is ignored", () => {
    const open = toggleHelp(createInitialState(12340, 3));
    const r = step(open, { ...idleInput(), insertCoin: true }, MAX_DT);
    expect(r.state).toBe(open);
    expect(r.state.phase).toBe("attract");
  });

  it("simDt passes dt through while help is closed", () => {
    expect(simDt(createInitialState(), 0.016)).toBe(0.016);
  });
});

// -- Night-shift intro (feature brief 2 §5, Requirement 35.6) -----------------

/** A fresh attract state in (or out of) the night window. */
function nightState(seed: number, night: boolean): GameState {
  return { ...createInitialState(12340, seed), nightWindow: night };
}

describe("step — YOUR SHIFT / HAS BEGUN intro (Requirement 35.6)", () => {
  it("a night-window game shows the 3 s intro, then the 2 s NIGHT 1 banner, then play", () => {
    const dt = 0.05;
    let s = step(nightState(5, true), { ...idleInput(), insertCoin: true }, dt).state;
    const allEvents: string[] = [];
    let guard = 0;
    while (s.phase === "coinInserted" && guard++ < 100) {
      const r = step(s, idleInput(), dt);
      s = r.state;
      allEvents.push(...r.events.map((e) => e.kind));
    }
    expect(s.phase).toBe("night");
    expect(s.wave).toBe(1);
    expect(s.shiftIntroT).toBeCloseTo(SHIFT_INTRO_TIME - dt, 6);
    expect(allEvents).toContain("shiftBegins");
    expect(allEvents).not.toContain("waveStart");
    // The playfield is held during the intro (input ignored, enemies frozen).
    const enemiesAtStart = JSON.stringify(s.enemies);
    const playerAtStart = s.player.pos.x;
    let introTime = dt;
    while (s.shiftIntroT > 0 && guard++ < 1000) {
      expect(s.phase).toBe("night");
      expect(s.bannerT).toBe(BANNER_TIME);
      const r = step(s, { ...idleInput(), moveLeft: true, fire: true }, dt);
      s = r.state;
      introTime += dt;
      if (s.shiftIntroT > 0) {
        expect(r.events.map((e) => e.kind)).not.toContain("waveStart");
        expect(JSON.stringify(s.enemies)).toBe(enemiesAtStart);
        expect(s.player.pos.x).toBe(playerAtStart);
        expect(s.bolts.length).toBe(0);
      } else {
        expect(r.events).toContainEqual({ kind: "waveStart", wave: 1 });
      }
    }
    // Within one step of 3 s (float sums of dt may need one extra frame).
    expect(introTime).toBeGreaterThanOrEqual(SHIFT_INTRO_TIME - 1e-9);
    expect(introTime).toBeLessThanOrEqual(SHIFT_INTRO_TIME + dt + 1e-9);
    expect(s.shiftIntroT).toBe(0);
    expect(s.bannerT).toBe(BANNER_TIME);
    // Then the normal NIGHT 1 banner for BANNER_TIME.
    let bannerTime = 0;
    while (s.phase === "night" && guard++ < 2000) {
      s = step(s, idleInput(), dt).state;
      bannerTime += dt;
    }
    expect(s.phase).toBe("playing");
    expect(bannerTime).toBeGreaterThanOrEqual(BANNER_TIME - 1e-9);
    expect(bannerTime).toBeLessThanOrEqual(BANNER_TIME + dt + 1e-9);
  });

  it("outside the night window the first wave goes straight to NIGHT 1", () => {
    let s = step(nightState(5, false), { ...idleInput(), insertCoin: true }, MAX_DT).state;
    const kinds: string[] = [];
    let guard = 0;
    while (s.phase !== "playing" && guard++ < 1000) {
      const r = step(s, idleInput(), MAX_DT);
      s = r.state;
      kinds.push(...r.events.map((e) => e.kind));
      expect(s.shiftIntroT).toBe(0);
    }
    expect(kinds).toContain("waveStart");
    expect(kinds).not.toContain("shiftBegins");
  });

  it("help pauses the intro: shiftIntroT freezes while help is open", () => {
    let s = step(nightState(9, true), { ...idleInput(), insertCoin: true }, MAX_DT).state;
    while (s.phase === "coinInserted") s = step(s, idleInput(), MAX_DT).state;
    s = step(s, idleInput(), MAX_DT).state;
    const t = s.shiftIntroT;
    expect(t).toBeGreaterThan(0);
    s = step(s, { ...idleInput(), toggleHelp: true }, MAX_DT).state;
    for (let i = 0; i < 200; i++) s = step(s, idleInput(), MAX_DT).state;
    expect(s.shiftIntroT).toBe(t);
    s = step(s, { ...idleInput(), toggleHelp: true }, MAX_DT).state;
    expect(s.shiftIntroT).toBeCloseTo(t - MAX_DT, 9);
  });

  // **Validates: Requirements 35.6**
  it("property: the intro only ever shows on wave 1 in the night phase, within [0, 3] s, and invariants hold", () => {
    fc.assert(
      fc.property(seedArb, fc.boolean(), fc.array(fc.tuple(inputArb, dtArb), { minLength: 1, maxLength: 200 }), (seed, night, seq) => {
        let s = nightState(seed, night);
        for (const [input, dt] of seq) {
          s = step(s, input, dt).state;
          expect(Number.isFinite(s.shiftIntroT)).toBe(true);
          expect(s.shiftIntroT).toBeGreaterThanOrEqual(0);
          expect(s.shiftIntroT).toBeLessThanOrEqual(SHIFT_INTRO_TIME);
          if (s.shiftIntroT > 0) {
            expect(night).toBe(true);
            expect(s.wave).toBe(1);
            expect(s.phase).toBe("night");
          }
          expect(s.nightWindow).toBe(night);
          assertInvariants(s);
          expect(hasBadNumber(s)).toBe(false);
        }
      }),
      { numRuns: 120 },
    );
  });

  it("later waves show only NIGHT n, even in the night window", () => {
    // Clear wave 1 instantly from a playing night-window state.
    const s0 = { ...freshPlaying(4), nightWindow: true, enemies: [] };
    const r = step(s0, idleInput(), 0.016);
    expect(r.state.wave).toBe(2);
    expect(r.state.shiftIntroT).toBe(0);
    expect(r.events).toContainEqual({ kind: "waveStart", wave: 2 });
  });
});

// Keep references used so unused-import lint never trips as the suite evolves.
void COIN_DELAY;
void BANNER_TIME;

// -- Initials entry (feature brief 2 §6, Requirement 36.8-36.10) ---------------

/** Step `n` idle frames of `dt`. */
function idleFor(s: GameState, seconds: number, dt = MAX_DT): GameState {
  let t = 0;
  while (t < seconds - 1e-9) {
    s = step(s, idleInput(), dt).state;
    t += dt;
  }
  return s;
}

describe("initials phase", () => {
  it("a qualifying game over enters initials (fanfare replaces the game-over melody)", () => {
    const r = step(lastLifeQualifying(3), idleInput(), MAX_DT);
    expect(r.state.phase).toBe("initials");
    expect(r.state.lives).toBe(0);
    expect(r.state.initials).toEqual({ slots: ["A", "A", "A"], cursor: 0, idleT: 0, t: 0, done: false });
    const kinds = r.events.map((e) => e.kind);
    expect(kinds).toContain("initialsStart");
    expect(kinds).not.toContain("gameOver");
  });

  it("a non-qualifying game over goes straight to GAME OVER", () => {
    const r = step(lastLifeQualifying(3, 100), idleInput(), MAX_DT);
    expect(r.state.phase).toBe("gameOver");
    expect(r.state.initials).toBeNull();
    expect(r.events.map((e) => e.kind)).toContain("gameOver");
  });

  it("ignores input during the short lock, then cycles, moves, types, and submits into the table", () => {
    let s = freshInitials(5);
    // During the lock Enter (and typing) does nothing.
    s = step(s, { ...idleInput(), initialsKeys: "XYZ\n" }, MAX_DT).state;
    expect(s.phase).toBe("initials");
    expect(s.initials!.slots).toEqual(["A", "A", "A"]);
    s = idleFor(s, INITIALS_INPUT_LOCK);
    // Up -> B; down twice -> "?" (wraps through the space).
    s = step(s, { ...idleInput(), initialsKeys: "^" }, MAX_DT).state;
    expect(s.initials!.slots[0]).toBe("B");
    s = step(s, { ...idleInput(), initialsKeys: "vv" }, MAX_DT).state;
    expect(s.initials!.slots[0]).toBe("?");
    // Right moves the cursor; held move/fire flags change nothing here.
    s = step(s, { ...idleInput(), initialsKeys: ">", moveLeft: true, fire: true }, MAX_DT).state;
    expect(s.initials!.cursor).toBe(1);
    s = step(s, { ...idleInput(), initialsKeys: "v" }, MAX_DT).state;
    expect(s.initials!.slots[1]).toBe("?");
    // Enter on slot 2 advances without submitting.
    s = step(s, { ...idleInput(), initialsKeys: "\n" }, MAX_DT).state;
    expect(s.phase).toBe("initials");
    expect(s.initials!.cursor).toBe(2);
    const score = s.score;
    const r = step(s, { ...idleInput(), initialsKeys: "\n" }, MAX_DT);
    expect(r.state.phase).toBe("gameOver");
    expect(r.state.initials).toBeNull();
    expect(r.state.hiTable[0]).toEqual({ initials: "??A", score });
    expect(r.state.hiTable).toHaveLength(3);
    expect(r.state.hiScore).toBe(score);
    const ev = r.events.find((e) => e.kind === "hiscoreEntered");
    expect(ev).toEqual({
      kind: "hiscoreEntered",
      entry: { initials: "??A", score },
      rank: 0,
      table: r.state.hiTable,
    });
  });

  it("typed keys apply in press order within one frame", () => {
    let s = idleFor(freshInitials(6), INITIALS_INPUT_LOCK);
    const r = step(s, { ...idleInput(), initialsKeys: "VL\bR3\n" }, MAX_DT);
    s = r.state;
    expect(s.phase).toBe("gameOver");
    expect(s.hiTable.some((e) => e.initials === "VR3")).toBe(true);
    expect(r.events.filter((e) => e.kind === "initialsTick")).toHaveLength(5);
  });
  it("auto-submits from slot 1 after 25 s idle, and any key resets the idle timer", () => {
    let s = freshInitials(9);
    s = idleFor(s, 20);
    expect(s.phase).toBe("initials");
    s = step(s, { ...idleInput(), initialsKeys: "^" }, MAX_DT).state;
    expect(s.initials!.cursor).toBe(0);
    expect(s.initials!.idleT).toBe(0);
    s = idleFor(s, 24.9);
    expect(s.phase).toBe("initials");
    s = idleFor(s, 0.2);
    expect(s.phase).toBe("gameOver");
    expect(s.hiTable[0]!.initials).toBe("BAA");
  });

  it("the table survives GAME OVER into attract and the HUD HI is the top entry", () => {
    let s = freshInitials(11);
    s = idleFor(s, INITIALS_INPUT_LOCK);
    s = step(s, { ...idleInput(), initialsKeys: "VLR\n" }, MAX_DT).state;
    expect(s.phase).toBe("gameOver");
    const table = s.hiTable;
    s = idleFor(s, 8.2);
    expect(s.phase).toBe("attract");
    expect(s.hiTable).toEqual(table);
    expect(s.hiScore).toBe(table[0]!.score);
  });

  it("initials key codes are ignored outside the initials phase", () => {
    fc.assert(
      fc.property(seedArb, dtArb, (seed, dt) => {
        const s = freshPlaying(seed);
        const edges = { initialsKeys: "AD\b\n ^v<>" };
        const a = step(s, idleInput(), dt).state;
        const b = step(s, { ...idleInput(), ...edges }, dt).state;
        expect(b).toEqual(a);
      }),
      { numRuns: 100 },
    );
  });

  it("help pauses the entry (the idle timer does not advance)", () => {
    let s = toggleHelp(freshInitials(13));
    const before = s.initials;
    s = idleFor(s, 30);
    expect(s.phase).toBe("initials");
    expect(s.initials).toEqual(before);
  });
});
