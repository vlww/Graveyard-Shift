// Quick replay after game over (task 45, Properties 47-48, Requirement 54).
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { step, MAX_DT, COIN_DELAY } from "./update";
import { createInitialState } from "./state";
import { REPLAY, gameOverAge, replayReady } from "./replay";
import { GAME_OVER_TIME } from "./collision";
import { INITIALS_INPUT_LOCK } from "./update";
import type { GameState, InputCommand } from "./types";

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

/** Run until `phase` changes away from `from` (bounded). */
function runWhile(s: GameState, from: GameState["phase"], dt = MAX_DT): GameState {
  let guard = 0;
  while (s.phase === from && guard++ < 2000) s = step(s, idleInput(), dt).state;
  return s;
}

/** Live play for `seed` (attract -> coin -> NIGHT 1 -> playing). */
function freshPlaying(seed: number, nightWindow = false): GameState {
  let s: GameState = { ...createInitialState(12340, seed), nightWindow };
  s = step(s, { ...idleInput(), insertCoin: true }, MAX_DT).state;
  s = runWhile(s, "coinInserted");
  s = runWhile(s, "night");
  expect(s.phase).toBe("playing");
  return s;
}

/**
 * A state on the step GAME OVER appears, through a real fatal hit. A
 * qualifying score goes through Initials_Entry first (Enter x3 after the lock).
 */
function freshGameOver(seed: number, score: number, nightWindow = false): GameState {
  const p = freshPlaying(seed, nightWindow);
  let s = step(
    {
      ...p,
      lives: 1,
      invuln: 0,
      score,
      enemyShots: [{ pos: { x: p.player.pos.x, y: p.player.pos.y }, vel: { x: 0, y: 0 }, kind: "straight" }],
    },
    idleInput(),
    MAX_DT,
  ).state;
  if (s.phase === "initials") {
    let t = 0;
    while (t < INITIALS_INPUT_LOCK + 1e-9) {
      s = step(s, idleInput(), MAX_DT).state;
      t += MAX_DT;
    }
    s = step(s, { ...idleInput(), initialsKeys: "\n\n\n" }, MAX_DT).state;
  }
  expect(s.phase).toBe("gameOver");
  expect(s.gameOverT).toBe(REPLAY.timeout);
  return s;
}

const seedArb = fc.integer({ min: 0, max: 0xffffffff });
/** Non-qualifying (<= 5150, the default table's 3rd) or qualifying (top-3) scores. */
const scoreArb = fc.oneof(fc.integer({ min: 0, max: 5150 }), fc.integer({ min: 5151, max: 60000 }));
const startArb = fc.tuple(seedArb, scoreArb, fc.boolean()).map(([seed, score, night]) => freshGameOver(seed, score, night));
const dtArb = fc.double({ min: 0.001, max: MAX_DT, noNaN: true });
/** Held fire (often), movement, and a coin edge some of the time; never help. */
const goInputArb: fc.Arbitrary<InputCommand> = fc
  .record({
    fire: fc.boolean(),
    moveLeft: fc.boolean(),
    moveRight: fc.boolean(),
    insertCoin: fc.integer({ min: 0, max: 3 }).map((n) => n === 0),
  })
  .map((r) => ({ ...idleInput(), ...r }));

describe("Property 47: Quick replay waits out the lockout (Validates: Requirements 54.1, 54.2, 54.10)", () => {
  it("starts a new game exactly on an insertCoin edge with gameOverAge >= 1 s", () => {
    fc.assert(
      fc.property(startArb, fc.array(fc.tuple(goInputArb, dtArb), { minLength: 1, maxLength: 90 }), (start, seq) => {
        let s = start;
        for (const [input, dt] of seq) {
          if (s.phase !== "gameOver") break;
          const age = gameOverAge(s);
          const r = step(s, input, dt);
          const started = r.state.phase === "coinInserted";
          expect(started).toBe(input.insertCoin && age >= REPLAY.lockout);
          expect(r.events.some((e) => e.kind === "coin")).toBe(started);
          if (started) {
            expect(r.state.lives).toBe(3);
            expect(r.state.score).toBe(0);
            expect(r.state.coinT).toBe(COIN_DELAY);
            expect(r.state.nightWindow).toBe(s.nightWindow);
            expect(r.state.hiTable).toEqual(s.hiTable);
            // The new game opens on wave 1 (after the intro in the night window).
            const n = runWhile(r.state, "coinInserted");
            expect(n.phase).toBe("night");
            expect(n.wave).toBe(1);
            expect(n.shiftIntroT > 0).toBe(s.nightWindow);
          }
          expect(Number.isFinite(r.state.gameOverT)).toBe(true);
          s = r.state;
        }
      }),
      { numRuns: 100 },
    );
  });

  it("no input in the first second (held fire, coin edges every step) leaves game over", () => {
    fc.assert(
      fc.property(startArb, fc.array(fc.tuple(fc.boolean(), dtArb), { minLength: 20, maxLength: 120 }), (start, seq) => {
        let s = start;
        for (const [edge, dt] of seq) {
          if (gameOverAge(s) >= REPLAY.lockout) break;
          s = step(s, { ...idleInput(), fire: true, insertCoin: edge }, dt).state;
          expect(s.phase).toBe("gameOver");
        }
      }),
      { numRuns: 100 },
    );
  });

  it("an edge near 1 s is accepted iff the lockout was over before the step", () => {
    fc.assert(
      fc.property(startArb, fc.double({ min: 0.9, max: 1.1, noNaN: true }), dtArb, (start, wait, dt) => {
        let s = start;
        let t = 0;
        while (t + dt <= wait) {
          s = step(s, { ...idleInput(), fire: true }, dt).state;
          t += dt;
        }
        expect(s.phase).toBe("gameOver");
        const age = gameOverAge(s);
        const r = step(s, { ...idleInput(), fire: true, insertCoin: true }, dt).state;
        expect(r.phase).toBe(age >= REPLAY.lockout ? "coinInserted" : "gameOver");
      }),
      { numRuns: 100 },
    );
  });

  it("help open freezes the game-over timer and blocks the replay", () => {
    fc.assert(
      fc.property(startArb, fc.double({ min: 0, max: 6, noNaN: true }), fc.array(dtArb, { minLength: 1, maxLength: 40 }), (start, pre, dts) => {
        let s = start;
        let t = 0;
        while (t < pre) {
          s = step(s, idleInput(), MAX_DT).state;
          t += MAX_DT;
        }
        s = step(s, { ...idleInput(), toggleHelp: true }, MAX_DT).state;
        expect(s.help).toBe(true);
        const frozen = s.gameOverT;
        for (const dt of dts) {
          s = step(s, { ...idleInput(), fire: true, insertCoin: true }, dt).state;
          expect(s.phase).toBe("gameOver");
          expect(s.gameOverT).toBe(frozen);
        }
      }),
      { numRuns: 100 },
    );
  });
});

describe("Property 48: Game over returns to attract after 8 seconds without input (Validates: Requirements 54.8)", () => {
  it("stays in game over below 8 s and enters attract on the first step reaching 8 s", () => {
    const edgeDt = fc.oneof(dtArb, fc.constantFrom(MAX_DT, 1 / 60, 0.025, 0.01, 1 / 30));
    fc.assert(
      fc.property(
        startArb,
        fc.array(edgeDt, { minLength: 1, maxLength: 40 }),
        fc.array(fc.boolean(), { minLength: 1, maxLength: 10 }),
        (start, dts, fires) => {
          let s = start;
          let acc = 0;
          let i = 0;
          while (s.phase === "gameOver" && i < 20000) {
            const dt = dts[i % dts.length]!;
            const next = step(s, { ...idleInput(), fire: fires[i % fires.length]! }, dt).state;
            acc += dt;
            i++;
            if (next.phase === "gameOver") {
              expect(acc).toBeLessThan(GAME_OVER_TIME + 1e-9);
              expect(Number.isFinite(next.gameOverT)).toBe(true);
              expect(next.gameOverT).toBeGreaterThan(0);
              expect(next.gameOverT).toBeLessThanOrEqual(REPLAY.timeout);
            } else {
              expect(next.phase).toBe("attract");
              expect(acc).toBeGreaterThan(GAME_OVER_TIME - 1e-9);
              expect(acc - dt).toBeLessThan(GAME_OVER_TIME + 1e-9);
              expect(next.score).toBe(0);
              expect(next.hiTable).toEqual(s.hiTable);
            }
            s = next;
          }
          expect(s.phase).toBe("attract");
        },
      ),
      { numRuns: 100 },
    );
  });
});

describe("quick replay examples (Requirement 54)", () => {
  it("GAME_OVER_TIME is the 8 s replay timeout", () => {
    expect(GAME_OVER_TIME).toBe(8);
    expect(REPLAY.lockout).toBe(1);
  });

  it("fire held from the death never restarts; a fresh press after the lockout does", () => {
    let s = freshGameOver(7, 1200);
    for (let t = 0; t < 2; t += MAX_DT) {
      s = step(s, { ...idleInput(), fire: true }, MAX_DT).state;
      expect(s.phase).toBe("gameOver");
    }
    expect(replayReady(s)).toBe(true);
    const r = step(s, { ...idleInput(), fire: true, insertCoin: true }, MAX_DT);
    expect(r.state.phase).toBe("coinInserted");
    expect(r.events).toContainEqual({ kind: "coin" });
  });

  it("after initials the game-over screen starts a fresh lockout and 8 s window", () => {
    const s = freshGameOver(3, 40000);
    expect(s.hiTable[0]!.score).toBe(40000);
    expect(gameOverAge(s)).toBe(0);
    expect(replayReady(s)).toBe(false);
  });

  it("a night-window replay shows YOUR SHIFT HAS BEGUN before NIGHT 1", () => {
    let s = freshGameOver(5, 100, true);
    for (let t = 0; t < 1.05; t += MAX_DT) s = step(s, idleInput(), MAX_DT).state;
    s = step(s, { ...idleInput(), insertCoin: true }, MAX_DT).state;
    let events: string[] = [];
    while (s.phase === "coinInserted") {
      const r = step(s, idleInput(), MAX_DT);
      events = events.concat(r.events.map((e) => e.kind));
      s = r.state;
    }
    expect(events).toContain("shiftBegins");
    expect(s.shiftIntroT).toBeGreaterThan(0);
  });
});
