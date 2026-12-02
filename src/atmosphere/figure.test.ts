import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { FIGURE } from "./config";
import {
  createFigureState,
  figureVisibility,
  moonDim,
  stepFigure,
  type FigureInputs,
  type FigureState,
} from "./figure";

// -- Generators ------------------------------------------------------------------

const unit = fc.double({ min: 0, max: 1, noNaN: true });
const junk = fc.constantFrom(Number.NaN, Infinity, -Infinity, -0.5, 1.5);
const messyUnit = fc.oneof({ weight: 8, arbitrary: unit }, { weight: 1, arbitrary: junk });
/** Power concentrated around the thresholds, plus junk. */
const powerArb = fc.oneof(
  { weight: 4, arbitrary: unit },
  { weight: 3, arbitrary: fc.double({ min: 0.5, max: 0.75, noNaN: true }) },
  { weight: 1, arbitrary: junk },
);
/** Moon factor over its real range [0.55, 1] plus junk. */
const moonArb = fc.oneof(
  { weight: 6, arbitrary: fc.double({ min: 0.55, max: 1, noNaN: true }) },
  { weight: 1, arbitrary: junk },
);
const stateArb: fc.Arbitrary<FigureState> = fc.record({
  station: fc.oneof(
    { weight: 8, arbitrary: fc.constantFrom(0, 1, 2) },
    { weight: 1, arbitrary: fc.constantFrom(3, -1, 1.5, Number.NaN) },
  ) as fc.Arbitrary<FigureState["station"]>,
  target: messyUnit,
  shown: messyUnit,
  wasVisible: fc.boolean(),
  visibleT: fc.oneof(fc.double({ min: 0, max: 5, noNaN: true }), fc.constantFrom(Number.NaN, -1)),
  idleT: fc.oneof(
    fc.double({ min: 0, max: 200, noNaN: true }),
    fc.double({ min: FIGURE.idleResetSeconds - 0.2, max: FIGURE.idleResetSeconds, noNaN: true }),
    fc.constantFrom(Number.NaN, -1),
  ),
  eyes: messyUnit,
  appearances: fc.oneof(fc.integer({ min: 0, max: 50 }), fc.constantFrom(Number.NaN, -3)),
});
const dtArb = fc.oneof(
  { weight: 6, arbitrary: fc.double({ min: Number.MIN_VALUE, max: 0.05, noNaN: true }) },
  { weight: 1, arbitrary: fc.constantFrom(0, -0.01, Number.NaN, Infinity, 0.5) },
);
const inputsArb: fc.Arbitrary<FigureInputs> = fc.record({
  power: powerArb,
  moonFactor: moonArb,
  isNightWindow: fc.boolean(),
  gameOverEnded: fc.oneof({ weight: 6, arbitrary: fc.constant(false) }, { weight: 1, arbitrary: fc.constant(true) }),
});
/** A run of frames (dt, inputs) for sequence properties. */
const runArb = fc.array(fc.tuple(dtArb, inputsArb), { minLength: 1, maxLength: 120 });

const RUNS = { numRuns: 300 };

function inputs(over: Partial<FigureInputs> = {}): FigureInputs {
  return { power: 1, moonFactor: 1, isNightWindow: false, gameOverEnded: false, ...over };
}

function inRange(s: FigureState): boolean {
  const u = (v: number) => Number.isFinite(v) && v >= 0 && v <= 1;
  return (
    (s.station === 0 || s.station === 1 || s.station === 2) &&
    u(s.target) &&
    u(s.shown) &&
    u(s.eyes) &&
    Number.isFinite(s.visibleT) &&
    s.visibleT >= 0 &&
    Number.isFinite(s.idleT) &&
    s.idleT >= 0 &&
    Number.isInteger(s.appearances) &&
    s.appearances >= 0
  );
}

// -- Properties --------------------------------------------------------------------

describe("figure properties", () => {
  // Feature: graveyard-shift, Property 22: Figure station is always 0, 1, or 2
  // **Validates: Requirements 34.5**
  it("Property 22: station is always 0, 1 or 2, and every output is finite and in range", () => {
    fc.assert(
      fc.property(stateArb, runArb, (s0, run) => {
        let s = { ...s0 };
        for (const [dt, inp] of run) {
          s = stepFigure(s, dt, inp, s);
          if (!inRange(s)) return false;
        }
        return true;
      }),
      RUNS,
    );
  });

  // Feature: graveyard-shift, Property 23: Figure station advances only after a visible appearance ends
  // **Validates: Requirements 34.4**
  it("Property 23: the station increases only on the step a visible appearance ends (and never by more than 1)", () => {
    fc.assert(
      fc.property(stateArb, dtArb, inputsArb, (s0, dt, inp) => {
        const before = s0.station === 1 ? 1 : s0.station === 2 ? 2 : 0;
        const next = stepFigure(s0, dt, inp);
        if (next.station > before) {
          return s0.wasVisible === true && next.wasVisible === false && next.station === before + 1;
        }
        return true;
      }),
      RUNS,
    );
  });

  // Feature: graveyard-shift, Property 24: Figure is invisible in steady light
  // **Validates: Requirements 34.3, 34.9**
  it("Property 24: visibility is 0 whenever power >= 0.6 and moon >= 65% (day)", () => {
    fc.assert(
      fc.property(
        fc.double({ min: 0.6, max: 1, noNaN: true }),
        fc.double({ min: 0.65, max: 1, noNaN: true }),
        (power, moon) => figureVisibility(power, moon, false) === 0,
      ),
      RUNS,
    );
  });

  it("Property 24 (sequence): in steady light a hidden figure stays hidden and never moves", () => {
    fc.assert(
      fc.property(
        stateArb,
        fc.array(
          fc.tuple(
            dtArb,
            fc.double({ min: 0.6, max: 1, noNaN: true }),
            fc.double({ min: 0.65, max: 1, noNaN: true }),
          ),
          { minLength: 1, maxLength: 60 },
        ),
        (s0, run) => {
          let s: FigureState = { ...s0, shown: 0, wasVisible: false, idleT: 0 };
          const station = s.station === 1 ? 1 : s.station === 2 ? 2 : 0;
          for (const [dt, power, moon] of run) {
            s = stepFigure(s, dt, inputs({ power, moonFactor: moon }), s);
            if (s.shown !== 0 || s.eyes !== 0 || s.station !== station) return false;
          }
          return true;
        },
      ),
      RUNS,
    );
  });

  // Reset rules (Requirement 34.6).
  // **Validates: Requirements 34.6**
  it("reset rules: a finished game over or 3 minutes without an appearance sends the figure to station 0", () => {
    fc.assert(
      fc.property(stateArb, dtArb, inputsArb, (s0, dt, inp) => {
        const goEnd = stepFigure(s0, dt, { ...inp, gameOverEnded: true });
        if (goEnd.station !== 0) return false;
        const next = stepFigure(s0, dt, inp);
        if (next.idleT >= FIGURE.idleResetSeconds && next.station !== 0) return false;
        return true;
      }),
      RUNS,
    );
  });
});

// -- Examples ----------------------------------------------------------------------

/** Run `seconds` of frames at 60 Hz with a per-frame power function. */
function run(s: FigureState, seconds: number, power: (i: number) => number, over: Partial<FigureInputs> = {}): FigureState {
  const n = Math.round(seconds * 60);
  for (let i = 0; i < n; i++) stepFigure(s, 1 / 60, inputs({ ...over, power: power(i) }), s);
  return s;
}

describe("figure examples", () => {
  it("moonDim ramps from 0 at 65% to cloudMax at 55%", () => {
    expect(moonDim(1)).toBe(0);
    expect(moonDim(0.65)).toBe(0);
    expect(moonDim(0.6)).toBeCloseTo(0.5 * FIGURE.cloudMax, 10);
    expect(moonDim(0.55)).toBeCloseTo(FIGURE.cloudMax, 10);
    expect(moonDim(Number.NaN)).toBe(0);
  });

  it("visibility ramps over 0.45 of power below the threshold; the night threshold is 0.7", () => {
    expect(figureVisibility(0.6, 1, false)).toBe(0);
    expect(figureVisibility(0.15, 1, false)).toBeCloseTo(1, 10);
    expect(figureVisibility(0.65, 1, false)).toBe(0);
    expect(figureVisibility(0.65, 1, true)).toBeCloseTo(0.05 / 0.45, 10);
    expect(figureVisibility(Number.NaN, 1, false)).toBe(0);
  });

  it("one strobing brownout is one appearance: the station advances by exactly 1 after it", () => {
    const s = createFigureState();
    // 0.7 s strobe alternating 0.2 / 0.9 power, then steady light.
    run(s, 0.7, (i) => (i % 2 === 0 ? 0.2 : 0.9));
    expect(s.wasVisible).toBe(true);
    expect(s.station).toBe(0);
    run(s, 2, () => 1);
    expect(s.wasVisible).toBe(false);
    expect(s.shown).toBe(0);
    expect(s.station).toBe(1);
    expect(s.appearances).toBe(1);
    // Two more appearances: 2, then capped at 2.
    run(s, 0.7, () => 0.2);
    run(s, 2, () => 1);
    expect(s.station).toBe(2);
    run(s, 0.7, () => 0.2);
    run(s, 2, () => 1);
    expect(s.station).toBe(2);
  });

  it("eye glints show only at station 2, in the fading tail of an appearance", () => {
    for (const station of [0, 1, 2] as const) {
      const s = { ...createFigureState(), station };
      run(s, 0.6, () => 0.15);
      let maxEyes = 0;
      let eyesWhileBright = 0;
      for (let i = 0; i < 90; i++) {
        stepFigure(s, 1 / 60, inputs(), s);
        maxEyes = Math.max(maxEyes, s.eyes);
        if (s.shown >= FIGURE.eyeStart) eyesWhileBright = Math.max(eyesWhileBright, s.eyes);
      }
      expect(eyesWhileBright).toBe(0);
      if (station === 2) expect(maxEyes).toBeGreaterThan(0.5);
      else expect(maxEyes).toBe(0);
    }
  });

  it("help pause (dt 0) freezes everything", () => {
    const s = { ...createFigureState(), station: 1 as const };
    run(s, 0.3, () => 0.2);
    const frozen = { ...s };
    for (let i = 0; i < 100; i++) stepFigure(s, 0, inputs(), s);
    expect({ ...s, target: frozen.target, eyes: frozen.eyes }).toEqual(frozen);
  });

  it("resets to station 0 after 3 minutes without an appearance", () => {
    const s = { ...createFigureState(), station: 2 as const };
    run(s, FIGURE.idleResetSeconds - 1, () => 1);
    expect(s.station).toBe(2);
    run(s, 1.5, () => 1);
    expect(s.station).toBe(0);
  });

  it("resets to station 0 when a game over finishes", () => {
    const s = { ...createFigureState(), station: 2 as const };
    stepFigure(s, 1 / 60, inputs({ gameOverEnded: true }), s);
    expect(s.station).toBe(0);
  });
});
