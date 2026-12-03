/**
 * Pure core of the §9 atmosphere (task 17.1): event scheduling, the
 * clouds-over-the-moon drift, the EXIT-sign toggle pattern and the dead-screen
 * haunt envelopes. No DOM, no Three.js, no Math.random, so it is deterministic
 * and property-testable. `src/scene/atmosphere.ts` applies the outputs to the
 * existing scene handles.
 *
 * Nothing here allocates per step: the state object is created once and
 * mutated in place, and all per-event randomness comes from an integer hash of
 * (event seed, index).
 */
import { mulberry32 } from "./roomTextures";
import { REDUCE_FLASHING } from "../atmosphere/config";
import { gentleExitLevel, gentleHaunt } from "../atmosphere/flashing";

// -- Configuration (brief §9) ------------------------------------------------

export interface Range {
  readonly min: number;
  readonly max: number;
}

/** Seconds between dead-screen haunts ("every 20-40 s"). */
export const HAUNT_INTERVAL: Range = { min: 20, max: 40 };
/** Static-only haunt length, seconds. */
export const HAUNT_DURATION: Range = { min: 0.3, max: 0.8 };
/** Haunt length when a face shows. The face window is a fraction of it. */
export const FACE_HAUNT_DURATION: Range = { min: 0.7, max: 1.15 };
/** Share of haunts that show the ghost face. */
export const HAUNT_FACE_CHANCE = 0.3;
/** Face window as fractions of the haunt (0.7 x 1.15 s = 0.805 s max, < 1 s). */
export const FACE_WINDOW = { start: 0.15, end: 0.85 } as const;
/** Static flicker step, seconds (each step gets its own hashed level). */
export const STATIC_STEP = 0.045;
/** Noise atlas frames cycled during a haunt, and the frame step in seconds. */
export const NOISE_FRAMES = 4;
export const NOISE_FRAME_STEP = 1 / 24;

/** Seconds between EXIT-sign buzzes ("now and then"). */
export const EXIT_INTERVAL: Range = { min: 6, max: 20 };
/** Length of one buzz (all its toggles), seconds. */
export const EXIT_DURATION: Range = { min: 0.2, max: 0.6 };
/** Off pulses per buzz (integer range, inclusive). */
export const EXIT_OFF_PULSES: Range = { min: 2, max: 4 };
/** Sign brightness while "off" (a dying tube keeps a faint glow). */
export const EXIT_OFF_LEVEL = 0.04;

/** Moonlight floor as a fraction of the base intensity. */
export const MOON_MIN = 0.55;
/** Slow sines for the cloud drift. Weights sum to 1, so the sum is in [-1, 1]. */
export const MOON_WAVES: ReadonlyArray<{ period: number; weight: number; phase: number }> = [
  { period: 23, weight: 0.5, phase: 0.7 },
  { period: 37, weight: 0.3, phase: 2.1 },
  { period: 59, weight: 0.2, phase: 4.4 },
];

/** Static level pinned while a debug haunt is frozen. */
export const HOLD_STATIC = 0.85;

// -- Pure helpers ------------------------------------------------------------

function clamp01(x: number): number {
  return x <= 0 ? 0 : x >= 1 ? 1 : x;
}

/** Map u in [0, 1) onto [min, max]. Non-finite u maps to min. */
export function intervalFrom(u: number, r: Range): number {
  const v = Number.isFinite(u) ? clamp01(u) : 0;
  return r.min + v * (r.max - r.min);
}

/** Integer hash of (seed, i) to [0, 1). */
export function hash01(seed: number, i: number): number {
  let h = (Math.imul(seed | 0, 0x9e3779b1) ^ Math.imul((i | 0) + 0x7f4a7c15, 0x85ebca6b)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x21f0aaad) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x735a2d97) >>> 0;
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

/** Smooth slow noise in [0, 1] (sum of slow sines). Non-finite t gives 1. */
export function moonNoise(t: number): number {
  if (!Number.isFinite(t)) return 1;
  let s = 0;
  for (let i = 0; i < MOON_WAVES.length; i++) {
    const w = MOON_WAVES[i]!;
    // Reduce t modulo the period first: no overflow or precision loss at huge t.
    s += w.weight * Math.sin((2 * Math.PI * (t % w.period)) / w.period + w.phase);
  }
  const n = 0.5 + 0.5 * s;
  return Number.isFinite(n) ? clamp01(n) : 1;
}

/** Moonlight factor in [MOON_MIN, 1]. */
export function moonFactor(t: number): number {
  return MOON_MIN + (1 - MOON_MIN) * moonNoise(t);
}

/**
 * EXIT sign level at time t into a buzz: 1 outside [0, duration), otherwise
 * alternating off/on segments starting and ending off (`offPulses` off
 * segments, `offPulses - 1` on segments between them). Segment lengths are
 * hash-weighted so the pattern is irregular. Returns EXIT_OFF_LEVEL or 1.
 */
export function exitLevel(t: number, duration: number, offPulses: number, seed: number): number {
  if (!(t >= 0) || !(t < duration)) return 1;
  const k = 2 * Math.max(1, Math.floor(offPulses)) - 1;
  let total = 0;
  for (let i = 0; i < k; i++) total += 0.5 + hash01(seed, i);
  const target = (t / duration) * total;
  let acc = 0;
  for (let i = 0; i < k; i++) {
    acc += 0.5 + hash01(seed, i);
    if (target < acc) return i % 2 === 0 ? EXIT_OFF_LEVEL : 1;
  }
  return EXIT_OFF_LEVEL;
}

/** Soft in/out envelope over [0, duration]: 0 at both ends, 1 in the middle. */
function bump(t: number, duration: number): number {
  // Divide first so π·t can't overflow to Infinity (sin(Infinity) is NaN).
  const s = Math.sin(Math.PI * (t / duration));
  return s > 0 ? Math.sqrt(s) : 0;
}

/**
 * Dead-screen static level in [0, 1] at time t into a haunt; 0 outside
 * [0, duration). Steps of STATIC_STEP get a hashed level (some steps dark),
 * under a soft envelope.
 */
export function hauntStatic(t: number, duration: number, seed: number): number {
  if (!(t >= 0) || !(t < duration) || !(duration > 0)) return 0;
  const step = Math.floor(t / STATIC_STEP);
  const gate = hash01(seed, step);
  const level = gate < 0.3 ? 0 : 0.35 + 0.65 * hash01(seed, step + 1009);
  return clamp01(level * bump(t, duration));
}

/**
 * Ghost-face level in [0, 1]; non-zero only inside the face window
 * (FACE_WINDOW of the haunt), so it shows for under a second.
 */
export function hauntFace(t: number, duration: number, seed: number): number {
  if (!(duration > 0)) return 0;
  const a = FACE_WINDOW.start * duration;
  const b = FACE_WINDOW.end * duration;
  if (!(t > a) || !(t < b)) return 0;
  const step = Math.floor(t / (STATIC_STEP * 2));
  const flicker = 0.6 + 0.4 * hash01(seed, step + 2003);
  return clamp01(bump(t - a, b - a) * flicker);
}

// -- Scheduler state ---------------------------------------------------------

export interface AtmosphereOutputs {
  /** Moon intensity factor in [MOON_MIN, 1]. */
  moon: number;
  /** EXIT sign level (EXIT_OFF_LEVEL or 1). */
  exit: number;
  /** Haunted dead machine, or -1 for none. */
  hauntIndex: number;
  /** Static level on the haunted screen, [0, 1]. */
  hauntStatic: number;
  /** Ghost-face level on the haunted screen, [0, 1]. */
  hauntFace: number;
  /** Noise atlas frame, 0..NOISE_FRAMES-1. */
  noiseFrame: number;
}

export interface AtmosphereState {
  readonly machineCount: number;
  rand: () => number;
  /** Seconds until the next haunt starts (while none is active). */
  hauntNext: number;
  /** Seconds into the active haunt, or -1. */
  hauntT: number;
  hauntDuration: number;
  hauntIndex: number;
  hauntWithFace: boolean;
  hauntSeed: number;
  /** Debug: hold the active haunt at full static (and face). */
  hauntHold: boolean;
  /**
   * Machine the scheduler must not haunt (-1 = none): the Night_Machine while
   * it is awake (Requirement 35.3) shows its own static.
   */
  skipIndex: number;
  exitNext: number;
  exitT: number;
  exitDuration: number;
  exitPulses: number;
  exitSeed: number;
  /** Debug: hold the sign off. */
  exitHold: boolean;
  out: AtmosphereOutputs;
}

export function createAtmosphereState(seed: number, machineCount: number): AtmosphereState {
  const rand = mulberry32(seed);
  return {
    machineCount: Math.max(0, Math.floor(machineCount)),
    rand,
    hauntNext: intervalFrom(rand(), HAUNT_INTERVAL),
    hauntT: -1,
    hauntDuration: 0,
    hauntIndex: -1,
    hauntWithFace: false,
    hauntSeed: 0,
    hauntHold: false,
    skipIndex: -1,
    exitNext: intervalFrom(rand(), EXIT_INTERVAL),
    exitT: -1,
    exitDuration: 0,
    exitPulses: 0,
    exitSeed: 0,
    exitHold: false,
    out: { moon: 1, exit: 1, hauntIndex: -1, hauntStatic: 0, hauntFace: 0, noiseFrame: 0 },
  };
}

/** Start a haunt now on machine `index` (clamped into range). */
export function startHaunt(s: AtmosphereState, index: number, withFace: boolean, hold = false): void {
  if (s.machineCount === 0) return;
  const i = Number.isFinite(index) ? Math.floor(index) : 0;
  s.hauntIndex = Math.min(s.machineCount - 1, Math.max(0, i));
  s.hauntWithFace = withFace;
  s.hauntDuration = intervalFrom(s.rand(), withFace ? FACE_HAUNT_DURATION : HAUNT_DURATION);
  s.hauntSeed = (s.rand() * 4294967296) >>> 0;
  s.hauntT = 0;
  s.hauntHold = hold;
}

/**
 * Exclude machine `index` from haunts (-1 = none). An active haunt on it ends
 * now and the scheduler waits a fresh interval.
 */
export function setHauntSkip(s: AtmosphereState, index: number): void {
  s.skipIndex = Number.isInteger(index) && index >= 0 && index < s.machineCount ? index : -1;
  if (s.skipIndex >= 0 && s.hauntT >= 0 && s.hauntIndex === s.skipIndex) {
    s.hauntT = -1;
    s.hauntIndex = -1;
    s.hauntHold = false;
    s.hauntNext = intervalFrom(s.rand(), HAUNT_INTERVAL);
  }
}

/** Start an EXIT buzz now. */
export function startExitBuzz(s: AtmosphereState, hold = false): void {
  s.exitDuration = intervalFrom(s.rand(), EXIT_DURATION);
  const span = EXIT_OFF_PULSES.max - EXIT_OFF_PULSES.min + 1;
  s.exitPulses = EXIT_OFF_PULSES.min + Math.min(span - 1, Math.floor(s.rand() * span));
  s.exitSeed = (s.rand() * 4294967296) >>> 0;
  s.exitT = 0;
  s.exitHold = hold;
}

/** End any debug holds and active events; the schedulers continue. */
export function releaseHolds(s: AtmosphereState): void {
  if (s.hauntHold) {
    s.hauntHold = false;
    s.hauntT = -1;
    s.hauntIndex = -1;
    s.hauntNext = intervalFrom(s.rand(), HAUNT_INTERVAL);
  }
  if (s.exitHold) {
    s.exitHold = false;
    s.exitT = -1;
    s.exitNext = intervalFrom(s.rand(), EXIT_INTERVAL);
  }
}

/**
 * Advance the schedulers by dt seconds and fill `s.out` for wall time `time`
 * (the moon drift uses absolute time). Bad dt is treated as 0.
 */
export function stepAtmosphere(s: AtmosphereState, dt: number, time: number, reduceFlashing = false): AtmosphereOutputs {
  const d = Number.isFinite(dt) && dt > 0 ? dt : 0;
  const out = s.out;
  out.moon = moonFactor(time);

  // Dead-screen haunt.
  if (s.hauntT >= 0) {
    if (!s.hauntHold) s.hauntT += d;
    if (!s.hauntHold && s.hauntT >= s.hauntDuration) {
      s.hauntT = -1;
      s.hauntIndex = -1;
      s.hauntNext = intervalFrom(s.rand(), HAUNT_INTERVAL);
    }
  } else if (s.machineCount > 0) {
    s.hauntNext -= d;
    if (s.hauntNext <= 0) {
      let idx = Math.min(s.machineCount - 1, Math.floor(s.rand() * s.machineCount));
      // Skip the awake Night_Machine: take the next machine instead.
      if (idx === s.skipIndex) idx = (idx + 1) % s.machineCount;
      if (idx === s.skipIndex) s.hauntNext = intervalFrom(s.rand(), HAUNT_INTERVAL);
      else startHaunt(s, idx, s.rand() < HAUNT_FACE_CHANCE);
    }
  }
  if (s.hauntT >= 0) {
    out.hauntIndex = s.hauntIndex;
    if (s.hauntHold) {
      out.hauntStatic = HOLD_STATIC;
      out.hauntFace = s.hauntWithFace ? 1 : 0;
      s.hauntSeed = (s.hauntSeed + (d > 0 ? 1 : 0)) >>> 0; // keep the noise moving
      out.noiseFrame = s.hauntSeed % NOISE_FRAMES;
    } else if (reduceFlashing) {
      // Reduce_Flashing: one smooth swell, no stepped on/off gating.
      out.hauntStatic = gentleHaunt(s.hauntT, s.hauntDuration, REDUCE_FLASHING.hauntStaticLevel);
      const a = FACE_WINDOW.start * s.hauntDuration;
      const b = FACE_WINDOW.end * s.hauntDuration;
      out.hauntFace = s.hauntWithFace ? gentleHaunt(s.hauntT - a, b - a, 1) : 0;
      out.noiseFrame = Math.floor(hash01(s.hauntSeed, Math.floor(s.hauntT / NOISE_FRAME_STEP) + 4001) * NOISE_FRAMES);
    } else {
      out.hauntStatic = hauntStatic(s.hauntT, s.hauntDuration, s.hauntSeed);
      out.hauntFace = s.hauntWithFace ? hauntFace(s.hauntT, s.hauntDuration, s.hauntSeed) : 0;
      out.noiseFrame = Math.floor(hash01(s.hauntSeed, Math.floor(s.hauntT / NOISE_FRAME_STEP) + 4001) * NOISE_FRAMES);
    }
  } else {
    out.hauntIndex = -1;
    out.hauntStatic = 0;
    out.hauntFace = 0;
  }

  // EXIT sign buzz.
  if (s.exitT >= 0) {
    if (!s.exitHold) s.exitT += d;
    if (!s.exitHold && s.exitT >= s.exitDuration) {
      s.exitT = -1;
      s.exitNext = intervalFrom(s.rand(), EXIT_INTERVAL);
    }
  } else {
    s.exitNext -= d;
    if (s.exitNext <= 0) startExitBuzz(s);
  }
  if (s.exitT < 0) out.exit = 1;
  else if (reduceFlashing) out.exit = gentleExitLevel(s.exitT, s.exitDuration, s.exitHold); // one smooth dim, no buzz
  else out.exit = s.exitHold ? EXIT_OFF_LEVEL : exitLevel(s.exitT, s.exitDuration, s.exitPulses, s.exitSeed);
  return out;
}
