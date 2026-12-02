/**
 * Pure math for the screen-driven lights (brief §5, design "Screen-driven
 * lighting"). No Three.js, no DOM: `screenLight.ts` applies these numbers to
 * the actual lights. Every function returns a finite, non-negative value for
 * any input (NaN, ±Infinity, negative) so nothing invalid reaches a light
 * intensity or the bloom pass (brief §13).
 */
import type { RgbLinear } from "../game/types";
import { mulberry32 } from "./roomTextures";

/** Smoothing rate: current values move toward their targets at `dt * 10`. */
export const SMOOTH_RATE = 10;

function finiteOr(v: number, fallback: number): number {
  return Number.isFinite(v) ? v : fallback;
}

function clamp01(v: number): number {
  return Number.isFinite(v) ? (v < 0 ? 0 : v > 1 ? 1 : v) : 0;
}

/**
 * Target light strength `I = (0.35 + luminance * 5.5) * power * bootLight`.
 * `luminance`, `power` and `bootLight` are clamped to [0, 1]; non-finite
 * inputs count as 0, so the result is always in [0, 5.85].
 */
export function screenIntensity(luminance: number, power: number, bootLight: number): number {
  return (0.35 + clamp01(luminance) * 5.5) * clamp01(power) * clamp01(bootLight);
}

/** Per-frame smoothing factor `k = min(1, dt * 10)`; non-finite or negative dt gives 0. */
export function smoothFactor(dt: number): number {
  const k = finiteOr(dt, 0) * SMOOTH_RATE;
  return k <= 0 ? 0 : k >= 1 ? 1 : k;
}

/**
 * Move `current` toward `target` by factor `k` in [0, 1]. A non-finite target
 * is ignored (current holds); a non-finite current snaps to the target (or 0).
 * The result is always finite.
 */
export function smoothToward(current: number, target: number, k: number): number {
  // Clamp to a sane range first so `t - current` cannot overflow to Infinity
  // (light intensities live far inside +/-1e6).
  const c = Number.isFinite(current) ? clampRange(current) : NaN;
  const t = Number.isFinite(target) ? clampRange(target) : Number.isFinite(c) ? c : 0;
  if (!Number.isFinite(c)) return t;
  return c + (t - c) * clamp01(k);
}

/** Bound for `smoothToward` inputs; keeps the arithmetic finite. */
export const SMOOTH_LIMIT = 1e6;

function clampRange(v: number): number {
  return v < -SMOOTH_LIMIT ? -SMOOTH_LIMIT : v > SMOOTH_LIMIT ? SMOOTH_LIMIT : v;
}

// -- Marquee flicker ---------------------------------------------------------

/** Steady gap between failing-tube episodes, seconds (brief §5: every 2-9 s). */
export const FLICKER_GAP_MIN = 2;
export const FLICKER_GAP_MAX = 9;
/** Brightness while dropped (brief §5: 15-50%). */
export const FLICKER_LEVEL_MIN = 0.15;
export const FLICKER_LEVEL_MAX = 0.5;
/** Length of one dark stutter, seconds. */
export const FLICKER_LOW_MIN = 0.05;
export const FLICKER_LOW_MAX = 0.14;
/** Brief recovery between stutters of one episode, seconds. */
export const FLICKER_BLINK_MIN = 0.03;
export const FLICKER_BLINK_MAX = 0.08;
/** Stutters per episode: 1..3, so an episode lasts about 0.05-0.58 s. */
export const FLICKER_MAX_STUTTERS = 3;

export const FlickerMode = {
  /** Full brightness, waiting `gap` seconds for the next episode. */
  Steady: 0,
  /** Dropped to 15-50%. */
  Low: 1,
  /** Brief recovery to full between two stutters. */
  Blink: 2,
} as const;
export type FlickerMode = (typeof FlickerMode)[keyof typeof FlickerMode];

export interface MarqueeFlicker {
  /** Current brightness factor in [0.15, 1]. */
  factor: number;
  mode: FlickerMode;
  /** Seconds left in the current mode. */
  timer: number;
  /** The steady gap last drawn, seconds (in [2, 9]). */
  gap: number;
  /** Advance by `dt` seconds and return `factor`. Allocation-free. */
  step(dt: number): number;
}

/** Most mode changes processed in one `step` (bounds work for huge dt). */
const MAX_TRANSITIONS_PER_STEP = 32;

/**
 * Failing-fluorescent flicker for the marquee: steady for a random 2-9 s, then
 * 1-3 short drops to 15-50% brightness with brief recoveries between, then
 * steady again. Deterministic for a given seed.
 */
export function createMarqueeFlicker(seed = 0x9a50): MarqueeFlicker {
  const rand = mulberry32(seed);
  const range = (lo: number, hi: number): number => lo + (hi - lo) * rand();
  let stuttersLeft = 0;

  const f: MarqueeFlicker = {
    factor: 1,
    mode: FlickerMode.Steady,
    timer: 0,
    gap: 0,
    step(dt: number): number {
      let left = Number.isFinite(dt) && dt > 0 ? dt : 0;
      for (let i = 0; left > 0 && i < MAX_TRANSITIONS_PER_STEP; i++) {
        if (f.timer > left) {
          f.timer -= left;
          left = 0;
          break;
        }
        left -= f.timer;
        enterNext();
      }
      return f.factor;
    },
  };

  const enterSteady = (): void => {
    f.mode = FlickerMode.Steady;
    f.factor = 1;
    f.gap = range(FLICKER_GAP_MIN, FLICKER_GAP_MAX);
    f.timer = f.gap;
  };
  const enterLow = (): void => {
    f.mode = FlickerMode.Low;
    f.factor = range(FLICKER_LEVEL_MIN, FLICKER_LEVEL_MAX);
    f.timer = range(FLICKER_LOW_MIN, FLICKER_LOW_MAX);
  };
  const enterNext = (): void => {
    if (f.mode === FlickerMode.Steady) {
      stuttersLeft = 1 + Math.min(FLICKER_MAX_STUTTERS - 1, Math.floor(rand() * FLICKER_MAX_STUTTERS));
      enterLow();
    } else if (f.mode === FlickerMode.Low) {
      stuttersLeft--;
      if (stuttersLeft > 0) {
        f.mode = FlickerMode.Blink;
        f.factor = 1;
        f.timer = range(FLICKER_BLINK_MIN, FLICKER_BLINK_MAX);
      } else {
        enterSteady();
      }
    } else {
      enterLow();
    }
  };

  enterSteady();
  return f;
}

// -- Room_Pulse on enemy hits / kills (Requirement 24) ----------------------

/** Seconds for the red room pulse to decay from full to 0. */
export const PULSE_DURATION = 0.25;
/**
 * Fraction of the way the light color moves toward the pulse red at full
 * pulse. Requirement 27.10: 0.08 (was 0.25), alongside PULSE_WHITE_MIX.
 */
export const PULSE_COLOR_MIX = 0.08;
/** The pulse warm white, sRGB hex (#fff1e6); screenLight.ts converts it to linear once. */
export const PULSE_WHITE_HEX = 0xfff1e6;
/** Fraction of the way the light color moves toward the warm white at full pulse. */
export const PULSE_WHITE_MIX = 0.2;
/** Extra intensity at full pulse (x1.15). */
export const PULSE_INTENSITY_GAIN = 0.15;
/** The pulse red, sRGB hex (#ff3b2a); screenLight.ts converts it to linear once. */
export const PULSE_COLOR_HEX = 0xff3b2a;

/**
 * Pulse factor for `remaining` seconds left of the pulse:
 * `s = clamp(remaining / 0.25, 0, 1)`, `f = s²`. In [0, 1]; 1 right after a
 * trigger, decreasing monotonically to 0 once 0.25 s have passed. Non-finite
 * input gives 0.
 */
export function pulseFactor(remaining: number): number {
  const s = clamp01(remaining / PULSE_DURATION);
  return s * s;
}

/**
 * Lerp `base` toward `red` by `f` (clamped to [0, 1]; non-finite -> 0) and
 * write the result into `out` (which may alias `base`). `f = 0` copies `base`
 * exactly. Allocation-free; returns `out`.
 */
export function tintToward(base: RgbLinear, red: RgbLinear, f: number, out: RgbLinear): RgbLinear {
  const t = clamp01(f);
  const r = base.r;
  const g = base.g;
  const b = base.b;
  if (t === 0) {
    out.r = r;
    out.g = g;
    out.b = b;
    return out;
  }
  out.r = r + (red.r - r) * t;
  out.g = g + (red.g - g) * t;
  out.b = b + (red.b - b) * t;
  return out;
}

/**
 * Two-target Room_Pulse tint (Requirement 27.10): with `t = clamp(f, 0, 1)`
 * (non-finite -> 0), `a = PULSE_WHITE_MIX * t`, `b = PULSE_COLOR_MIX * t`,
 * `out = base + a * (white - base) + b * (red - base)` per channel. Since
 * `a + b <= 0.28 < 1` this is a convex blend of the three colors. `f = 0`
 * copies `base` exactly. `out` may alias `base`. Allocation-free.
 */
export function tintTowardTwo(
  base: RgbLinear,
  white: RgbLinear,
  red: RgbLinear,
  f: number,
  out: RgbLinear,
): RgbLinear {
  const t = clamp01(f);
  const r = base.r;
  const g = base.g;
  const b = base.b;
  if (t === 0) {
    out.r = r;
    out.g = g;
    out.b = b;
    return out;
  }
  const a = PULSE_WHITE_MIX * t;
  const c = PULSE_COLOR_MIX * t;
  out.r = r + a * (white.r - r) + c * (red.r - r);
  out.g = g + a * (white.g - g) + c * (red.g - g);
  out.b = b + a * (white.b - b) + c * (red.b - b);
  return out;
}
/** Intensity multiplier `1 + 0.15 * clamp(f, 0, 1)`, in [1, 1.15]; non-finite f -> 1. */
export function pulseIntensityScale(f: number): number {
  return 1 + PULSE_INTENSITY_GAIN * clamp01(f);
}

// -- Edge_Lights (Requirement 25) -------------------------------------------

/**
 * Edge-light gain: each of the two screen Edge_Lights (PointLights just inside
 * the left/right screen edges) shines at `EDGE_GAIN * I`, where `I` is the
 * screen light strength after smoothing, power and the Room_Pulse
 * (`ScreenLights.displayIntensity`). Tuned at checkpoint 21.9.
 */
export const EDGE_GAIN = 0.4;

/**
 * Edge-light intensity `EDGE_GAIN * I`. A non-finite or negative `I`, or a
 * product that overflows, gives 0 (Requirement 25.4). Always finite and >= 0.
 */
export function edgeIntensity(i: number): number {
  if (!(i > 0)) return 0;
  const v = EDGE_GAIN * i;
  return Number.isFinite(v) ? v : 0;
}
