import { describe, expect, it } from "vitest";
import fc from "fast-check";

import {
  EXIT_DURATION,
  EXIT_INTERVAL,
  EXIT_OFF_LEVEL,
  EXIT_OFF_PULSES,
  FACE_HAUNT_DURATION,
  FACE_WINDOW,
  HAUNT_DURATION,
  HAUNT_INTERVAL,
  MOON_MIN,
  NOISE_FRAMES,
  createAtmosphereState,
  exitLevel,
  hauntFace,
  hauntStatic,
  intervalFrom,
  moonFactor,
  releaseHolds,
  setHauntSkip,
  startExitBuzz,
  startHaunt,
  stepAtmosphere,
} from "./atmosphereMath";

const DT = 1 / 60;

/** Run the scheduler and record haunt/EXIT event start times and lengths. */
function simulate(seed: number, seconds: number, dt = DT) {
  const s = createAtmosphereState(seed, 4);
  const haunts: { start: number; end: number; index: number; face: boolean }[] = [];
  const exits: { start: number; end: number }[] = [];
  let t = 0;
  let inHaunt = false;
  let inExit = false;
  const n = Math.round(seconds / dt);
  for (let k = 0; k < n; k++) {
    t += dt;
    stepAtmosphere(s, dt, t);
    if (s.hauntT >= 0 && !inHaunt) haunts.push({ start: t, end: t, index: s.hauntIndex, face: s.hauntWithFace });
    if (s.hauntT >= 0) haunts[haunts.length - 1]!.end = t;
    inHaunt = s.hauntT >= 0;
    if (s.exitT >= 0 && !inExit) exits.push({ start: t, end: t });
    if (s.exitT >= 0) exits[exits.length - 1]!.end = t;
    inExit = s.exitT >= 0;
  }
  return { haunts, exits, state: s };
}

describe("atmosphereMath unit", () => {
  it("intervalFrom maps [0,1) onto the range", () => {
    expect(intervalFrom(0, HAUNT_INTERVAL)).toBe(20);
    expect(intervalFrom(0.5, HAUNT_INTERVAL)).toBe(30);
    expect(intervalFrom(Number.NaN, EXIT_INTERVAL)).toBe(6);
  });

  it("exitLevel is on outside the buzz and starts/ends off", () => {
    expect(exitLevel(-0.1, 0.4, 3, 7)).toBe(1);
    expect(exitLevel(0.4, 0.4, 3, 7)).toBe(1);
    expect(exitLevel(0, 0.4, 3, 7)).toBe(EXIT_OFF_LEVEL);
    expect(exitLevel(0.3999, 0.4, 3, 7)).toBe(EXIT_OFF_LEVEL);
  });

  it("forced haunt with hold shows static and face until released", () => {
    const s = createAtmosphereState(1, 4);
    startHaunt(s, 2, true, true);
    for (let i = 0; i < 300; i++) stepAtmosphere(s, DT, i * DT);
    expect(s.out.hauntIndex).toBe(2);
    expect(s.out.hauntStatic).toBeGreaterThan(0);
    expect(s.out.hauntFace).toBe(1);
    releaseHolds(s);
    stepAtmosphere(s, DT, 5);
    expect(s.out.hauntIndex).toBe(-1);
    expect(s.out.hauntFace).toBe(0);
  });

  it("forced EXIT buzz with hold keeps the sign off", () => {
    const s = createAtmosphereState(1, 4);
    startExitBuzz(s, true);
    for (let i = 0; i < 120; i++) stepAtmosphere(s, DT, i * DT);
    expect(s.out.exit).toBe(EXIT_OFF_LEVEL);
    releaseHolds(s);
    stepAtmosphere(s, DT, 3);
    expect(s.out.exit).toBe(1);
  });
});

describe("atmosphereMath properties", () => {
  /** **Validates: Requirements 20.2** */
  it("moon factor stays in [0.55, 1] for any time", () => {
    fc.assert(
      fc.property(fc.double({ noNaN: false }), (t) => {
        const m = moonFactor(t);
        return m >= MOON_MIN && m <= 1;
      }),
      { numRuns: 2000 },
    );
  });

  /** **Validates: Requirements 20.2** */
  it("moon drift is slow (|dm/dt| bounded)", () => {
    fc.assert(
      fc.property(fc.double({ min: -1e5, max: 1e5, noNaN: true }), (t) => {
        // Max slope of sum w*sin(2pi t/P) is sum w*2pi/P ~ 0.226/s; scaled by 0.225.
        return Math.abs(moonFactor(t + 0.01) - moonFactor(t)) <= 0.01 * 0.06;
      }),
    );
  });

  /** **Validates: Requirements 20.1, 20.3** */
  it("scheduled haunts come every 20-40 s and EXIT buzzes every 6-20 s", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 0xffffffff }), (seed) => {
        const { haunts, exits } = simulate(seed, 200, 0.05);
        const tol = 0.051;
        if (haunts.length < 4) return false;
        // First start: after the initial interval, measured from t = 0.
        if (haunts[0]!.start < HAUNT_INTERVAL.min - tol || haunts[0]!.start > HAUNT_INTERVAL.max + tol) return false;
        for (let i = 1; i < haunts.length; i++) {
          const gap = haunts[i]!.start - haunts[i - 1]!.end;
          if (gap < HAUNT_INTERVAL.min - tol || gap > HAUNT_INTERVAL.max + 2 * tol) return false;
        }
        for (let i = 1; i < exits.length; i++) {
          const gap = exits[i]!.start - exits[i - 1]!.end;
          if (gap < EXIT_INTERVAL.min - tol || gap > EXIT_INTERVAL.max + 2 * tol) return false;
        }
        return haunts.every((h) => h.index >= 0 && h.index < 4) && exits.length >= 8;
      }),
      { numRuns: 40 },
    );
  });

  /** **Validates: Requirements 20.1, 20.3** */
  it("event lengths stay within their ranges", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 0xffffffff }), fc.boolean(), (seed, face) => {
        const s = createAtmosphereState(seed, 4);
        startHaunt(s, 0, face);
        startExitBuzz(s);
        const hr = face ? FACE_HAUNT_DURATION : HAUNT_DURATION;
        return (
          s.hauntDuration >= hr.min &&
          s.hauntDuration <= hr.max &&
          s.exitDuration >= EXIT_DURATION.min &&
          s.exitDuration <= EXIT_DURATION.max &&
          s.exitPulses >= EXIT_OFF_PULSES.min &&
          s.exitPulses <= EXIT_OFF_PULSES.max
        );
      }),
    );
  });

  /** **Validates: Requirements 20.3** */
  it("EXIT pattern is on/off only, with exactly `pulses` off segments", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 0xffffffff }),
        fc.double({ min: EXIT_DURATION.min, max: EXIT_DURATION.max, noNaN: true }),
        fc.integer({ min: EXIT_OFF_PULSES.min, max: EXIT_OFF_PULSES.max }),
        (seed, dur, pulses) => {
          let offRuns = 0;
          let prev = 1;
          const n = 2000;
          for (let k = 0; k < n; k++) {
            const v = exitLevel((k / n) * dur, dur, pulses, seed);
            if (v !== 1 && v !== EXIT_OFF_LEVEL) return false;
            if (v === EXIT_OFF_LEVEL && prev === 1) offRuns++;
            prev = v;
          }
          return offRuns === pulses && exitLevel(dur, dur, pulses, seed) === 1;
        },
      ),
    );
  });

  /** **Validates: Requirements 20.1** */
  it("haunt levels stay in [0,1]; the face shows for under a second", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 0xffffffff }),
        fc.double({ min: FACE_HAUNT_DURATION.min, max: FACE_HAUNT_DURATION.max, noNaN: true }),
        fc.double({ min: -1, max: 2, noNaN: true }),
        (seed, dur, t) => {
          const st = hauntStatic(t, dur, seed);
          const f = hauntFace(t, dur, seed);
          if (!(st >= 0 && st <= 1 && f >= 0 && f <= 1)) return false;
          if (f > 0 && !(t > FACE_WINDOW.start * dur && t < FACE_WINDOW.end * dur)) return false;
          if (st > 0 && !(t >= 0 && t < dur)) return false;
          return (FACE_WINDOW.end - FACE_WINDOW.start) * dur < 1;
        },
      ),
      { numRuns: 2000 },
    );
  });

  /** **Validates: Requirements 20.1** */
  it("outputs stay in bounds over random dt sequences", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 0xffffffff }),
        fc.array(fc.double({ min: -0.1, max: 0.5, noNaN: false }), { minLength: 1, maxLength: 400 }),
        (seed, dts) => {
          const s = createAtmosphereState(seed, 4);
          let t = 0;
          for (const dt of dts) {
            t += Number.isFinite(dt) && dt > 0 ? dt : 0;
            const o = stepAtmosphere(s, dt, t);
            const ok =
              o.moon >= MOON_MIN &&
              o.moon <= 1 &&
              (o.exit === 1 || o.exit === EXIT_OFF_LEVEL) &&
              o.hauntIndex >= -1 &&
              o.hauntIndex < 4 &&
              o.hauntStatic >= 0 &&
              o.hauntStatic <= 1 &&
              o.hauntFace >= 0 &&
              o.hauntFace <= 1 &&
              o.noiseFrame >= 0 &&
              o.noiseFrame < NOISE_FRAMES &&
              (o.hauntIndex >= 0 || (o.hauntStatic === 0 && o.hauntFace === 0));
            if (!ok) return false;
          }
          return true;
        },
      ),
    );
  });
});

describe("haunt skip (awake Night_Machine, Requirement 35.3)", () => {
  // **Validates: Requirements 35.3**
  it("never haunts the skipped machine, and setting the skip ends a haunt on it", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 0xffffffff }), fc.integer({ min: 0, max: 3 }), (seed, skip) => {
        const s = createAtmosphereState(seed, 4);
        startHaunt(s, skip, true);
        setHauntSkip(s, skip);
        expect(s.hauntIndex).toBe(-1);
        let t = 0;
        let haunts = 0;
        for (let k = 0; k < 60 * 100; k++) {
          t += DT;
          const o = stepAtmosphere(s, DT, t);
          expect(o.hauntIndex).not.toBe(skip);
          if (s.hauntT === 0) haunts++;
        }
        expect(haunts).toBeGreaterThan(0);
        setHauntSkip(s, -1);
        expect(s.skipIndex).toBe(-1);
      }),
      { numRuns: 100 },
    );
  });
});

describe("Reduce_Flashing atmosphere", () => {
  it("EXIT buzz is one smooth dim and haunts swell smoothly (no on/off steps)", () => {
    const s = createAtmosphereState(7, 4);
    startExitBuzz(s);
    startHaunt(s, 1, true);
    const exits: number[] = [];
    const statics: number[] = [];
    for (let i = 0; i < 120; i++) {
      const o = stepAtmosphere(s, DT, i * DT, true);
      exits.push(o.exit);
      if (o.hauntIndex >= 0) statics.push(o.hauntStatic);
    }
    // Largest frame-to-frame change stays small (the normal buzz jumps 0.96).
    let maxStep = 0;
    for (let i = 1; i < exits.length; i++) maxStep = Math.max(maxStep, Math.abs(exits[i]! - exits[i - 1]!));
    expect(maxStep).toBeLessThan(0.2);
    expect(Math.min(...exits)).toBeGreaterThan(EXIT_OFF_LEVEL);
    let hStep = 0;
    for (let i = 1; i < statics.length; i++) hStep = Math.max(hStep, Math.abs(statics[i]! - statics[i - 1]!));
    expect(hStep).toBeLessThan(0.15);
  });
});
