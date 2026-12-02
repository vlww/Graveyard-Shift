// Dead joysticks twitch (feature brief 2 §7.1, Requirement 37.1-37.3).
//
// PURE: no DOM, no Three.js. Every 30-60 s (halved in the night window) one
// random dead machine's joystick tilts 0.12-0.28 rad in a random direction for
// 0.15-0.35 s, then springs back through rest with a small overshoot. About
// 15% of twitches repeat once, immediately, on the same machine.
//
// The scene (`src/scene/atmosphere.ts`) steps this with `simDt` (help pause
// freezes it), applies `tiltX` / `tiltZ` to the machine's joystick pivot, and
// plays a click when `started >= 0`. Every bound lives in `config.ts`
// (JOYSTICK_TWITCH). `stepTwitch` allocates nothing.
import { JOYSTICK_TWITCH as JT } from "./config";

export interface TwitchState {
  /** mulberry32 state (uint32). */
  seed: number;
  /** Number of dead machines. */
  count: number;
  /** Seconds until the next twitch starts (while idle, no repeat pending). */
  wait: number;
  /** The interval last drawn for `wait`, s (for checks). */
  lastInterval: number;
  /** Night flag the current `wait` was scaled for. */
  night: boolean;
  /** Machine twitching now, -1 = idle. */
  index: number;
  /** Seconds into the active twitch. */
  t: number;
  /** Active twitch: duration (s), tilt (rad), direction (rad, 0 = +x tilt). */
  duration: number;
  angle: number;
  dir: number;
  /** Machine to repeat on after `gap` seconds, -1 = none. */
  repeatIndex: number;
  gap: number;
  /** Debug hold: the active twitch freezes at full tilt until released. */
  hold: boolean;
  /** Output: tilt about the pivot's x axis (toward / away from the screen), rad. */
  tiltX: number;
  /** Output: tilt about the pivot's z axis (left / right), rad. */
  tiltZ: number;
  /** Output: machine whose twitch started this step (play the click), -1 = none. */
  started: number;
  /** A debug-forced start waiting to be reported by the next step, -1 = none. */
  forcedStart: number;
}

function rand(s: TwitchState): number {
  let a = (s.seed = (s.seed + 0x6d2b79f5) >>> 0);
  a = Math.imul(a ^ (a >>> 15), a | 1);
  a ^= a + Math.imul(a ^ (a >>> 7), a | 61);
  return ((a ^ (a >>> 14)) >>> 0) / 4294967296;
}

/** A uniform draw forced into [0, 1] (NaN -> 0). */
function unit(u: number): number {
  return Number.isFinite(u) ? Math.min(1, Math.max(0, u)) : 0;
}

/** Seconds until the next twitch for a draw u in [0, 1): [30, 60], halved at night. */
export function nextTwitchInterval(u: number, night: boolean): number {
  const f = night ? JT.nightIntervalFactor : 1;
  return (JT.intervalMin + unit(u) * (JT.intervalMax - JT.intervalMin)) * f;
}

/** Tilt magnitude for a draw: [0.12, 0.28] rad. */
export function twitchAngle(u: number): number {
  return JT.angleMin + unit(u) * (JT.angleMax - JT.angleMin);
}

/** Twitch duration for a draw: [0.15, 0.35] s. */
export function twitchDuration(u: number): number {
  return JT.durationMin + unit(u) * (JT.durationMax - JT.durationMin);
}

/** Total time a twitch moves the stick: its duration plus the spring-back. */
export function twitchTotal(duration: number): number {
  return duration + JT.springSeconds;
}

/**
 * Tilt as a fraction of the twitch angle at `t` seconds into a twitch of
 * `duration`: a quick ease out to 1 over `attackShare` of the duration, a hold,
 * then a damped swing back through 0 with a small overshoot (never below
 * -overshootMax), exactly 0 from `duration + springSeconds` on. Finite for
 * any input; 0 before the start.
 */
export function twitchProfile(t: number, duration: number): number {
  if (!Number.isFinite(t) || t <= 0) return 0;
  const d = Number.isFinite(duration) && duration > 0 ? duration : JT.durationMin;
  const attack = d * JT.attackShare;
  if (t < attack) return Math.sin((Math.PI / 2) * (t / attack));
  if (t <= d) return 1;
  const s = (t - d) / JT.springSeconds;
  if (s >= 1) return 0;
  const k = 1 - s;
  const v = k * k * Math.cos(1.5 * Math.PI * s);
  return v < 0 ? v * JT.overshoot : v;
}

export function createTwitchState(seed: number, count: number, night = false): TwitchState {
  const s: TwitchState = {
    seed: seed >>> 0,
    count: Math.max(0, Math.floor(Number.isFinite(count) ? count : 0)),
    wait: 0,
    lastInterval: 0,
    night,
    index: -1,
    t: 0,
    duration: JT.durationMin,
    angle: JT.angleMin,
    dir: 0,
    repeatIndex: -1,
    gap: 0,
    hold: false,
    tiltX: 0,
    tiltZ: 0,
    started: -1,
    forcedStart: -1,
  };
  scheduleNext(s);
  return s;
}

function scheduleNext(s: TwitchState): void {
  s.lastInterval = nextTwitchInterval(rand(s), s.night);
  s.wait = s.lastInterval;
}

function begin(s: TwitchState, index: number, allowRepeat: boolean): void {
  s.index = index;
  s.t = 0;
  s.duration = twitchDuration(rand(s));
  s.angle = twitchAngle(rand(s));
  s.dir = rand(s) * Math.PI * 2;
  s.repeatIndex = allowRepeat && rand(s) < JT.repeatChance ? index : -1;
  s.gap = 0;
  s.started = index;
}

/** Advance by `dt` seconds (use simDt: 0 while help is open). Allocation-free. */
export function stepTwitch(s: TwitchState, dt: number, night: boolean): TwitchState {
  s.started = s.forcedStart;
  s.forcedStart = -1;
  const h = Number.isFinite(dt) && dt > 0 ? dt : 0;
  if (night !== s.night) {
    // Rescale the remaining wait so the cadence follows the window at once.
    s.wait *= night ? JT.nightIntervalFactor : 1 / JT.nightIntervalFactor;
    s.night = night;
  }
  if (s.count <= 0) {
    s.tiltX = 0;
    s.tiltZ = 0;
    return s;
  }
  if (s.index < 0) {
    if (s.repeatIndex >= 0) {
      s.gap -= h;
      if (s.gap <= 0) begin(s, s.repeatIndex, false);
    } else {
      s.wait -= h;
      if (s.wait <= 0) begin(s, Math.min(s.count - 1, Math.floor(rand(s) * s.count)), true);
    }
  } else {
    if (!s.hold) s.t += h;
    else s.t = Math.min(s.t + h, s.duration);
    if (s.t >= twitchTotal(s.duration)) {
      s.index = -1;
      s.t = 0;
      if (s.repeatIndex >= 0) s.gap = JT.repeatGap;
      else scheduleNext(s);
    }
  }
  if (s.index >= 0) {
    const a = s.angle * twitchProfile(s.t, s.duration);
    s.tiltX = a * Math.sin(s.dir);
    s.tiltZ = a * Math.cos(s.dir);
  } else {
    s.tiltX = 0;
    s.tiltZ = 0;
  }
  return s;
}

/**
 * Debug: twitch machine `index` now (no repeat). `hold` freezes it at full
 * tilt until `releaseTwitch`. Out-of-range indices are ignored.
 */
export function forceTwitch(s: TwitchState, index: number, hold = false): void {
  if (!Number.isInteger(index) || index < 0 || index >= s.count) return;
  begin(s, index, false);
  s.hold = hold;
  s.started = -1;
  s.forcedStart = index;
}

/** End a debug hold; the twitch springs back normally. */
export function releaseTwitch(s: TwitchState): void {
  s.hold = false;
}
