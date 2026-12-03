/**
 * Pure camera math (brief §10). No Three.js, no DOM: `camera.ts` applies these
 * numbers to the PerspectiveCamera. Every function returns finite numbers for
 * any input so a bad dt or mouse value can never put NaN into the camera.
 */

export type CameraView = "attract" | "play";

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface ViewSpec {
  /** Rest camera position (meters). */
  position: Readonly<Vec3>;
  /** Rest look target (meters). */
  target: Readonly<Vec3>;
  /** Mouse parallax amplitude in meters at mouse = ±1. */
  parallaxX: number;
  parallaxY: number;
  /** Slow drift amplitude in meters (attract only). */
  driftX: number;
  driftY: number;
  /** Smoothing rate in 1/s, used as k = 1 - exp(-rate * dt). */
  lerpRate: number;
}

/** Drift periods in seconds. x and y use different periods so the path is a slow Lissajous, not a line. */
export const DRIFT_PERIOD_X = 60;
export const DRIFT_PERIOD_Y = 47;

export const VIEWS: Readonly<Record<CameraView, ViewSpec>> = {
  attract: {
    position: { x: 0.75, y: 1.62, z: 3.15 },
    target: { x: 0.02, y: 0.82, z: 0.1 },
    parallaxX: 0.35,
    parallaxY: 0.15,
    driftX: 0.12,
    driftY: 0.03,
    lerpRate: 1.1,
  },
  play: {
    position: { x: 0.1, y: 1.53, z: 1.12 },
    target: { x: 0.02, y: 1.27, z: 0.12 },
    parallaxX: 0.07,
    parallaxY: 0.04,
    driftX: 0,
    driftY: 0,
    lerpRate: 2.2,
  },
};

function finiteOr(v: number, fallback: number): number {
  return Number.isFinite(v) ? v : fallback;
}

function clampUnit(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return v < -1 ? -1 : v > 1 ? 1 : v;
}

/**
 * Writes the goal camera position for `view` at `time` seconds with the
 * given mouse (each axis in [-1, 1], +x right, +y up; clamped) into `out`.
 * Goal = rest position + drift(time) + parallax(mouse). Returns `out`.
 */
export function goalPosition(
  view: CameraView,
  time: number,
  mouseX: number,
  mouseY: number,
  out: Vec3,
): Vec3 {
  const v = VIEWS[view];
  const t = finiteOr(time, 0);
  // Divide first so 2π·t can't overflow to Infinity for huge t (sin -> NaN).
  const driftX = v.driftX * Math.sin(2 * Math.PI * (t / DRIFT_PERIOD_X));
  // A different period from x (not a phase shift) keeps drift exactly 0 at t = 0.
  const driftY = v.driftY * Math.sin(2 * Math.PI * (t / DRIFT_PERIOD_Y));
  out.x = v.position.x + driftX + clampUnit(mouseX) * v.parallaxX;
  out.y = v.position.y + driftY + clampUnit(mouseY) * v.parallaxY;
  out.z = v.position.z;
  return out;
}

/** Writes the goal look target for `view` into `out`. The target does not drift or parallax. */
export function goalTarget(view: CameraView, out: Vec3): Vec3 {
  const t = VIEWS[view].target;
  out.x = t.x;
  out.y = t.y;
  out.z = t.z;
  return out;
}

/**
 * Frame-rate-independent smoothing factor `k = 1 - exp(-rate * dt)`.
 * `rate` is per second: after 1 s the remaining distance is `exp(-rate)`.
 * Non-finite or non-positive rate/dt gives 0; the result is in [0, 1].
 */
export function expLerpFactor(rate: number, dt: number): number {
  if (!Number.isFinite(rate) || !Number.isFinite(dt) || rate <= 0 || dt <= 0) return 0;
  const k = 1 - Math.exp(-rate * dt);
  return k > 1 ? 1 : k < 0 ? 0 : k;
}

/** Screen shake: amplitude in meters, decay rate in 1/s, and the cap on accumulated shake. */
export const SHAKE_MAX = 0.01;
/** exp(-9 * 0.4) ≈ 0.027, so a shake is effectively gone after ~0.4 s. */
export const SHAKE_DECAY_RATE = 9;
/** Below this amplitude (meters) the shake snaps to 0. */
export const SHAKE_EPSILON = 1e-5;

/** Adds `amount` meters to the current shake amplitude, capped at SHAKE_MAX. */
export function addShakeAmount(current: number, amount: number): number {
  const c = Math.max(0, finiteOr(current, 0));
  const a = Math.max(0, finiteOr(amount, 0));
  return Math.min(SHAKE_MAX, c + a);
}

/** Decays a shake amplitude over `dt` seconds; snaps to exactly 0 below SHAKE_EPSILON. */
export function decayShake(amplitude: number, dt: number): number {
  const a = Math.max(0, Math.min(SHAKE_MAX, finiteOr(amplitude, 0)));
  const next = a * (1 - expLerpFactor(SHAKE_DECAY_RATE, dt));
  return next < SHAKE_EPSILON ? 0 : next;
}

/**
 * Deterministic shake offset (meters) for `time` seconds at `amplitude`.
 * Sums of incommensurate high-frequency sines; each axis is within ±amplitude.
 */
export function shakeOffset(amplitude: number, time: number, out: Vec3): Vec3 {
  const a = Math.max(0, finiteOr(amplitude, 0));
  const t = finiteOr(time, 0);
  if (a === 0) {
    out.x = 0;
    out.y = 0;
    out.z = 0;
    return out;
  }
  out.x = a * 0.5 * (Math.sin(t * 91.7) + Math.sin(t * 57.3 + 1.1));
  out.y = a * 0.5 * (Math.sin(t * 83.1 + 2.3) + Math.sin(t * 61.9 + 0.4));
  out.z = 0;
  return out;
}

/**
 * Play_Progress (Requirement 25.10): 0 at the attract view, 1 at the play
 * view. Moves toward the current view's target (1 for "play", 0 for
 * "attract") with the same frame-rate-independent lerp and rate as the camera
 * glide, so the bloom blend follows the camera. Result in [0, 1]; a
 * non-finite `p` snaps to the target.
 */
export function stepPlayProgress(p: number, view: CameraView, dt: number): number {
  const target = view === "play" ? 1 : 0;
  if (!Number.isFinite(p)) return target;
  const c = p < 0 ? 0 : p > 1 ? 1 : p;
  const next = c + (target - c) * expLerpFactor(VIEWS[view].lerpRate, dt);
  return next < 0 ? 0 : next > 1 ? 1 : next;
}
