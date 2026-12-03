import { describe, expect, it } from "vitest";
import fc from "fast-check";
import type { Phase } from "../game/types";
import { CREEP } from "./config";
import { createCreepState, livesMinimum, stepCreep, type CreepInputs, type CreepState } from "./creep";

// -- Generators ------------------------------------------------------------------

const PHASES: Phase[] = ["attract", "coinInserted", "night", "playing", "gameOver"];
const unit = fc.double({ min: 0, max: 1, noNaN: true });
/** Mostly valid values, sometimes junk, so sanitizing is exercised too. */
const messyUnit = fc.oneof(
  { weight: 8, arbitrary: unit },
  { weight: 1, arbitrary: fc.constantFrom(Number.NaN, Infinity, -Infinity, -0.5, 1.5) },
);
const stateArb: fc.Arbitrary<CreepState> = fc.record({
  creep: messyUnit,
  displayCreep: messyUnit,
  mode: fc.constantFrom("normal", "rise", "ease") as fc.Arbitrary<CreepState["mode"]>,
  modeT: fc.oneof(fc.double({ min: 0, max: 8, noNaN: true }), fc.constantFrom(Number.NaN, -1)),
  modeFrom: messyUnit,
});
/** dt in (0, 0.05]. */
const dtArb = fc.double({ min: Number.MIN_VALUE, max: 0.05, noNaN: true });
const livesArb = fc.oneof(
  { weight: 6, arbitrary: fc.integer({ min: 0, max: 3 }) },
  { weight: 1, arbitrary: fc.constantFrom(-1, 4, 2.5, Number.NaN) },
);
const inputsArb: fc.Arbitrary<CreepInputs> = fc.record({
  screenLuminance: messyUnit,
  lives: livesArb,
  phase: fc.constantFrom(...PHASES),
  isNightWindow: fc.boolean(),
  reduceFlashing: fc.boolean(),
  kills: fc.oneof({ weight: 4, arbitrary: fc.integer({ min: 0, max: 4 }) }, { weight: 1, arbitrary: fc.constantFrom(Number.NaN, -1) }),
});

const RUNS = { numRuns: 300 };

function inputs(over: Partial<CreepInputs> = {}): CreepInputs {
  return { screenLuminance: 0, lives: 3, phase: "attract", isNightWindow: false, reduceFlashing: false, kills: 0, ...over };
}

/** Run `seconds` of frames at `dt`, mutating `s` in place. */
function run(s: CreepState, seconds: number, inp: CreepInputs, dt = 1 / 60): CreepState {
  const n = Math.round(seconds / dt);
  for (let i = 0; i < n; i++) stepCreep(s, dt, inp, s);
  return s;
}

// -- Properties ---------------------------------------------------------------------

describe("creep properties", () => {
  // Feature: graveyard-shift, Property 17: Creep stays in [0, 1]
  // **Validates: Requirements 31.1, 31.8**
  it("Property 17: creep and displayCreep stay in [0, 1]", () => {
    fc.assert(
      fc.property(stateArb, dtArb, inputsArb, (s, dt, inp) => {
        const n = stepCreep(s, dt, inp);
        expect(n.creep).toBeGreaterThanOrEqual(0);
        expect(n.creep).toBeLessThanOrEqual(1);
        expect(n.displayCreep).toBeGreaterThanOrEqual(0);
        expect(n.displayCreep).toBeLessThanOrEqual(1);
      }),
      RUNS,
    );
  });

  // Feature: graveyard-shift, Property 18: Creep never drops below the per-lives minimum
  // **Validates: Requirements 31.4**
  // The floor applies in every phase and mode (attract has 3 lives -> floor 0;
  // game over has 0 lives -> the 1-life floor 0.65).
  it("Property 18: creep is never below livesMinimum(lives), in every phase and mode", () => {
    fc.assert(
      fc.property(stateArb, dtArb, inputsArb, (s, dt, inp) => {
        expect(stepCreep(s, dt, inp).creep).toBeGreaterThanOrEqual(livesMinimum(inp.lives));
      }),
      RUNS,
    );
  });

  // Feature: graveyard-shift, Property 19: Brighter light never raises the next creep
  // **Validates: Requirements 31.3, 31.9**
  it("Property 19: brighter luminance never gives a higher next creep", () => {
    fc.assert(
      fc.property(stateArb, dtArb, inputsArb, unit, unit, (s, dt, inp, a, b) => {
        const lo = Math.min(a, b);
        const hi = Math.max(a, b);
        const dark = stepCreep(s, dt, { ...inp, screenLuminance: lo }).creep;
        const bright = stepCreep(s, dt, { ...inp, screenLuminance: hi }).creep;
        expect(bright).toBeLessThanOrEqual(dark);
      }),
      RUNS,
    );
  });

  // Feature: graveyard-shift, Property 20: Creep update is stable for any dt in (0, 0.05]
  // **Validates: Requirements 31.8**
  it("Property 20: any dt in (0, 0.05] gives finite creep/displayCreep, also over many steps", () => {
    fc.assert(
      fc.property(stateArb, fc.array(fc.tuple(dtArb, inputsArb), { minLength: 1, maxLength: 60 }), (s0, steps) => {
        let s = s0;
        for (const [dt, inp] of steps) {
          s = stepCreep(s, dt, inp);
          expect(Number.isFinite(s.creep)).toBe(true);
          expect(Number.isFinite(s.displayCreep)).toBe(true);
          expect(Number.isFinite(s.modeT)).toBe(true);
          expect(Number.isFinite(s.modeFrom)).toBe(true);
          expect(s.creep).toBeGreaterThanOrEqual(0);
          expect(s.creep).toBeLessThanOrEqual(1);
          expect(s.displayCreep).toBeGreaterThanOrEqual(0);
          expect(s.displayCreep).toBeLessThanOrEqual(1);
        }
      }),
      { numRuns: 200 },
    );
  });

  // Feature: graveyard-shift, Property 21: A kill event never increases creep
  // **Validates: Requirements 31.3, 31.10**
  it("Property 21: kills never give a higher next creep than no kills", () => {
    fc.assert(
      fc.property(stateArb, dtArb, inputsArb, fc.integer({ min: 1, max: 5 }), (s, dt, inp, k) => {
        const without = stepCreep(s, dt, { ...inp, kills: 0 }).creep;
        const withKill = stepCreep(s, dt, { ...inp, kills: k }).creep;
        expect(withKill).toBeLessThanOrEqual(without);
      }),
      RUNS,
    );
  });
});

// -- Examples ----------------------------------------------------------------------

describe("livesMinimum", () => {
  it("is 0 / 0.30 / 0.65 at 3 / 2 / 1 lives; 0 lives -> 0.65; more than 3 -> 0", () => {
    expect([livesMinimum(3), livesMinimum(2), livesMinimum(1)]).toEqual([0, 0.3, 0.65]);
    expect(livesMinimum(0)).toBe(0.65);
    expect(livesMinimum(5)).toBe(0);
    expect(livesMinimum(Number.NaN)).toBe(0);
  });
});

describe("stepCreep examples", () => {
  it("grows at 0.006/s in the dark, 1.6x in the night window", () => {
    expect(run(createCreepState(), 10, inputs()).creep).toBeCloseTo(0.06, 6);
    expect(run(createCreepState(), 10, inputs({ isNightWindow: true })).creep).toBeCloseTo(0.096, 6);
  });

  it("does not grow below the luminance knee... and recoils above it", () => {
    // lum 0.12 + 0.006/0.9 balances growth exactly.
    const balance = CREEP.recoilLumKnee + CREEP.baseGrowth / CREEP.recoilGain;
    const s = { ...createCreepState(), creep: 0.5 };
    expect(run(s, 5, inputs({ screenLuminance: balance })).creep).toBeCloseTo(0.5, 6);
    const r = run({ ...createCreepState(), creep: 0.5 }, 1, inputs({ screenLuminance: 0.32 }));
    expect(r.creep).toBeCloseTo(0.5 + 0.006 - 0.2 * 0.9, 6);
  });

  it("a kill subtracts 0.04 at once (per kill)", () => {
    const s = { ...createCreepState(), creep: 0.5, displayCreep: 0.5 };
    expect(stepCreep(s, 0.01, inputs({ phase: "playing", kills: 1 })).creep).toBeCloseTo(0.5 + 0.00006 - 0.04, 9);
    expect(stepCreep(s, 0.01, inputs({ phase: "playing", kills: 2 })).creep).toBeCloseTo(0.5 + 0.00006 - 0.08, 9);
  });

  it("holds the per-lives floor against light and kills", () => {
    const s = { ...createCreepState(), creep: 0.31, displayCreep: 0.31 };
    run(s, 3, inputs({ phase: "playing", lives: 2, screenLuminance: 1, kills: 3 }));
    expect(s.creep).toBe(0.3);
  });

  it("displayCreep follows with tau 0.6 s (63% after 0.6 s)", () => {
    const s = { ...createCreepState(), creep: 0.65, displayCreep: 0 };
    run(s, 0.6, inputs({ phase: "playing", lives: 1, screenLuminance: 0.5 }), 0.001);
    expect(s.creep).toBe(0.65);
    expect(s.displayCreep).toBeCloseTo(0.65 * (1 - Math.exp(-1)), 3);
  });

  it("game over: rises to 1 over 2 s, holds, then eases to 0.15 over 6 s in attract, then grows", () => {
    const s = { ...createCreepState(), creep: 0.65, displayCreep: 0.65 };
    run(s, 1, inputs({ phase: "gameOver", lives: 0 }));
    expect(s.mode).toBe("rise");
    expect(s.creep).toBeGreaterThan(0.85);
    expect(s.creep).toBeLessThan(1);
    run(s, 1.05, inputs({ phase: "gameOver", lives: 0, screenLuminance: 1 }));
    expect(s.creep).toBe(1);
    run(s, 2.95, inputs({ phase: "gameOver", lives: 0, screenLuminance: 1 }));
    expect(s.creep).toBe(1); // held for the rest of the game-over screen
    // Back in attract (lives reset to 3): ease 1 -> 0.15 over 6 s.
    run(s, 3, inputs());
    expect(s.mode).toBe("ease");
    expect(s.creep).toBeCloseTo(0.575, 2); // smoothstep midpoint
    run(s, 3.05, inputs());
    expect(s.mode).toBe("normal");
    const atEnd = s.creep;
    expect(atEnd).toBeCloseTo(0.15, 3);
    run(s, 10, inputs());
    expect(s.creep).toBeCloseTo(atEnd + 0.06, 3);
  });

  it("inserting a coin during the attract ease keeps easing to 0.15 (design conflict 13)", () => {
    const s = { ...createCreepState(), creep: 1, displayCreep: 1, mode: "ease" as const, modeT: 1, modeFrom: 1 };
    stepCreep(s, 0.016, inputs({ phase: "coinInserted" }), s);
    expect(s.mode).toBe("ease");
    run(s, 5.1, inputs({ phase: "playing" }));
    expect(s.mode).toBe("normal");
    expect(s.creep).toBeCloseTo(0.15, 2);
  });
  it("a quick replay (gameOver -> coinInserted) enters the ease and reaches 0.15 (Requirement 54.9)", () => {
    const s = createCreepState();
    run(s, 3, inputs({ phase: "gameOver", lives: 0 }));
    expect(s.mode).toBe("rise");
    expect(s.creep).toBe(1);
    stepCreep(s, 0.016, inputs({ phase: "coinInserted" }), s);
    expect(s.mode).toBe("ease");
    run(s, 0.6, inputs({ phase: "coinInserted" }));
    run(s, 2, inputs({ phase: "night" }));
    run(s, 3.5, inputs({ phase: "playing" }));
    expect(s.mode).toBe("normal");
    expect(s.creep).toBeCloseTo(0.15, 2);
  });

  it("dt = 0 (help open) freezes creep, displayCreep and the game-over timer", () => {
    const s: CreepState = { creep: 0.8, displayCreep: 0.7, mode: "rise", modeT: 0.5, modeFrom: 0.65 };
    const n = stepCreep(s, 0, inputs({ phase: "gameOver", lives: 0, kills: 2, screenLuminance: 1 }));
    expect(n).toEqual(s);
  });

  it("writes into `out` when given (no allocation)", () => {
    const s = createCreepState();
    expect(stepCreep(s, 0.016, inputs(), s)).toBe(s);
  });
});
