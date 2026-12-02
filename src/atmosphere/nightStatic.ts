// Night_Machine scheduler (feature brief 2 §5, Requirement 35.3-35.5).
//
// PURE: no DOM import and no Three.js import. Drives the broken KRAKEN screen:
// black dropouts, a 0.5 s ghost face every 15-30 s, a stepped brightness
// flicker, an unstable ~20% marquee, the slow vertical roll, and the surge on a
// player hit. `src/scene/nightMachine.ts` applies the outputs to the second
// CRT material, the marquee emissive and the one RectAreaLight.
//
// `stepNightStatic` mutates the state in place and returns the reused `out`
// object, so it allocates nothing per frame. Bad `dt` is treated as 0, and
// every output is finite and inside its documented range.
import { NIGHT_MACHINE as NM } from "./config";

export interface NightStaticOutputs {
  /** Static brightness, [0, 1 + surgeGain]: 0 in a dropout, x flicker, + surge. */
  brightness: number;
  /** Ghost-face level through the static, [0, 1]. */
  face: number;
  /** Marquee level as a fraction of the hero's full glow, [0, marqueeLevel]. */
  marquee: number;
  /** Vertical roll phase, [0, 1) screen heights. */
  roll: number;
  /** Surge level after a player hit, [0, 1]. */
  surge: number;
  /** True while a dropout to black is active. */
  dropout: boolean;
}

export interface NightStaticState {
  /** mulberry32 state (uint32). */
  seed: number;
  /** Seconds until the next dropout (while none is active). */
  dropoutNext: number;
  /** Seconds left in the active dropout (0 = none). */
  dropoutLeft: number;
  /** Seconds until the next face (while none is active). */
  faceNext: number;
  /** Seconds into the active face, or -1. */
  faceT: number;
  /** Flicker level and seconds until it is re-rolled. */
  flicker: number;
  flickerHold: number;
  /** Marquee flicker target level in [marqueeMin, 1] and its hold. */
  marqueeTarget: number;
  marqueeHold: number;
  /** Seconds left in the player-hit surge. */
  surgeLeft: number;
  /** Smoothed displayed values (Reduce_Flashing low-passes them). */
  shownBrightness: number;
  shownMarquee: number;
  roll: number;
  out: NightStaticOutputs;
}

/** mulberry32 step: advances `s.seed` and returns a float in [0, 1). */
function rand(s: NightStaticState): number {
  s.seed = (s.seed + 0x6d2b79f5) >>> 0;
  let t = s.seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

function between(s: NightStaticState, lo: number, hi: number): number {
  return lo + (hi - lo) * rand(s);
}

function clamp(x: number, lo: number, hi: number): number {
  return Number.isFinite(x) ? (x < lo ? lo : x > hi ? hi : x) : lo;
}

export function createNightStaticState(seed: number): NightStaticState {
  const s: NightStaticState = {
    seed: (Number.isFinite(seed) ? seed : 0) >>> 0,
    dropoutNext: 0,
    dropoutLeft: 0,
    faceNext: 0,
    faceT: -1,
    flicker: 1,
    flickerHold: 0,
    marqueeTarget: 1,
    marqueeHold: 0,
    surgeLeft: 0,
    shownBrightness: 0,
    shownMarquee: 0,
    roll: 0,
    out: { brightness: 0, face: 0, marquee: 0, roll: 0, surge: 0, dropout: false },
  };
  s.dropoutNext = between(s, NM.dropoutGapMin, NM.dropoutGapMax);
  s.faceNext = between(s, NM.faceIntervalMin, NM.faceIntervalMax);
  return s;
}

/** Player hit (brownout): restart the surge (repeats restart, never stack). */
export function surgeNightStatic(s: NightStaticState): void {
  s.surgeLeft = NM.surgeSeconds;
}

/** Debug: show the ghost face now (the 15-30 s timer restarts after it). */
export function showNightFace(s: NightStaticState): void {
  s.faceT = 0;
}

/** Smooth 0 -> 1 -> 0 bump over [0, 1] (sin^2), 0 outside. */
function bump(p: number): number {
  if (!(p > 0 && p < 1)) return 0;
  const v = Math.sin(p * Math.PI);
  return v * v;
}

/**
 * Advance by `dt` seconds. `reduceFlashing` turns the hard dropouts into
 * shallow dips, low-passes the brightness and marquee, and caps the surge.
 */
export function stepNightStatic(s: NightStaticState, dt: number, reduceFlashing: boolean): NightStaticOutputs {
  const d = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 1) : 0;
  const out = s.out;

  // Dropouts to black.
  if (s.dropoutLeft > 0) {
    s.dropoutLeft -= d;
    if (s.dropoutLeft <= 0) {
      s.dropoutLeft = 0;
      s.dropoutNext = between(s, NM.dropoutGapMin, NM.dropoutGapMax);
    }
  } else {
    s.dropoutNext -= d;
    if (s.dropoutNext <= 0) {
      s.dropoutNext = 0;
      s.dropoutLeft = between(s, NM.dropoutMin, NM.dropoutMax);
    }
  }

  // Ghost face every 15-30 s for faceSeconds.
  if (s.faceT >= 0) {
    s.faceT += d;
    if (s.faceT >= NM.faceSeconds) {
      s.faceT = -1;
      s.faceNext = between(s, NM.faceIntervalMin, NM.faceIntervalMax);
    }
  } else {
    s.faceNext -= d;
    if (s.faceNext <= 0) {
      s.faceNext = 0;
      s.faceT = 0;
    }
  }

  // Stepped brightness flicker and the unstable marquee.
  s.flickerHold -= d;
  if (s.flickerHold <= 0) {
    s.flickerHold = between(s, NM.flickerHoldMin, NM.flickerHoldMax);
    s.flicker = between(s, NM.flickerMin, 1);
  }
  s.marqueeHold -= d;
  if (s.marqueeHold <= 0) {
    s.marqueeHold = between(s, NM.marqueeHoldMin, NM.marqueeHoldMax);
    s.marqueeTarget = rand(s) < NM.marqueeDropChance ? between(s, NM.marqueeMin, 0.5) : between(s, 0.8, 1);
  }

  // Surge.
  s.surgeLeft = Math.max(0, s.surgeLeft - d);
  const surge = clamp(s.surgeLeft / NM.surgeSeconds, 0, 1);

  // Roll.
  s.roll = (s.roll + d * NM.rollSpeed) % 1;
  if (!(s.roll >= 0 && s.roll < 1)) s.roll = 0;

  const dropped = s.dropoutLeft > 0;
  // Face: the static thins out while the face shows through.
  const face = s.faceT >= 0 ? bump(s.faceT / NM.faceSeconds) : 0;
  let target: number;
  let marquee: number;
  if (reduceFlashing) {
    const lvl = dropped ? NM.reduceDropoutFloor : 1;
    const flick = 0.85 + 0.15 * s.flicker;
    target = lvl * flick * (1 + NM.reduceSurgeGain * surge);
    const k = d > 0 ? Math.min(1, d * NM.reduceSmoothRate) : 0;
    s.shownBrightness += (target - s.shownBrightness) * k;
    const mTarget = 0.75 + 0.25 * s.marqueeTarget;
    s.shownMarquee += (mTarget - s.shownMarquee) * k;
    marquee = s.shownMarquee;
  } else {
    target = (dropped ? 0 : s.flicker) + NM.surgeGain * surge;
    s.shownBrightness = target;
    s.shownMarquee = s.marqueeTarget;
    marquee = s.marqueeTarget;
  }
  if (!Number.isFinite(s.shownBrightness)) s.shownBrightness = 0;
  if (!Number.isFinite(s.shownMarquee)) s.shownMarquee = 0;

  out.brightness = clamp(s.shownBrightness * (1 - 0.35 * face), 0, 1 + NM.surgeGain);
  out.face = clamp(face, 0, 1);
  out.marquee = clamp(NM.marqueeLevel * marquee, 0, NM.marqueeLevel);
  out.roll = s.roll;
  out.surge = surge;
  out.dropout = dropped;
  return out;
}
