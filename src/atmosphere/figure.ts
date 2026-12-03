// The figure between the machines (feature brief 2 §2, Requirement 34).
//
// PURE: no DOM, no Three.js. Decides WHEN the figure shows, HOW MUCH, and
// WHERE (which station). `src/scene/figureSprite.ts` draws it from this state.
//
// Visibility (the target, `figureVisibility`):
//
//   base    = clamp((T − power) / 0.45, 0, 1),  T = 0.6 (0.7 in the night window)
//   moonDim = 0.35 × clamp((0.65 − moonFactor) / 0.10, 0, 1)
//   target  = max(base, moonDim)
//
// `power` is the DISPLAYED power (the brownout / Reduce_Flashing dip), and
// `moonFactor` is the moonlight cloud factor (src/scene/atmosphereMath.ts,
// range [0.55, 1]; 1 = clear). moonDim is 0 at a moon of 65% or more, then
// ramps linearly to FIGURE.cloudMax (0.35) at 55% (the deepest cloud): clouds
// pass about 70 times an hour, so alone they only show a faint figure. In
// steady light (power ≥ T
// and moon ≥ 65%) both terms are 0, so the figure is invisible.
//
// Smoothing and appearances (`stepFigure`): the hit brownout strobes power
// between 15% and 100% every frame, so the raw target flickers. The figure
// follows it with a fast attack (rate FIGURE.attackRate) and a slow linear
// release (FIGURE.releaseRate per second), giving `shown`, the value the
// scene uses as opacity. An APPEARANCE is a run of steps with
// `shown > FIGURE.epsilon`; it ENDS on the step `shown` drops back to ≤ epsilon.
// One strobing brownout is therefore one appearance, not several. When an
// appearance ends the figure moves one station closer (0 → 1 → 2, capped at 2).
//
// Resets: station 0 when a game over finishes (`gameOverEnded`: any exit
// from gameOver except to initials, i.e. to attract or a quick replay,
// Requirement 54.9) and when `idleT` (seconds without an appearance)
// reaches FIGURE.idleResetSeconds (3 min). A reset wins over an advance on the
// same step.
//
// Eye glints (`eyes`, 0..1): only at station 2, in the tail of an appearance
// that has lasted at least FIGURE.eyeMinVisible (the body is fading, below
// FIGURE.eyeStart): eyes = sin(π · shown / eyeStart), so they rise and die as
// the body dissolves, for the last ~0.2 s.
//
// Help pause: callers pass `simDt(state, dt)`; a step with dt ≤ 0 advances no
// smoothing and no timers (the station still resets on `gameOverEnded`, which
// cannot happen while the sim is paused anyway).
import { FIGURE } from "./config";

export type FigureStation = 0 | 1 | 2;

export interface FigureInputs {
  /** Displayed power, 0-1 (non-finite = steady light). */
  power: number;
  /** Moonlight cloud factor, 1 = clear, 0.55 = deepest cloud (non-finite = clear). */
  moonFactor: number;
  /** Night window (§5): power threshold 0.7 instead of 0.6. */
  isNightWindow: boolean;
  /** True on the step the sim leaves gameOver (to attract or a quick replay; not to initials). */
  gameOverEnded: boolean;
}

export interface FigureState {
  station: FigureStation;
  /** Raw visibility target this step, [0, 1]. */
  target: number;
  /** Smoothed visibility (the opacity driver), [0, 1]. */
  shown: number;
  /** `shown > epsilon` on the last step (an appearance is in progress). */
  wasVisible: boolean;
  /** Seconds the current appearance has been visible (0 when not visible). */
  visibleT: number;
  /** Seconds since the last appearance ended (or since start). */
  idleT: number;
  /** Eye-glint level, [0, 1]; non-zero only at station 2 in an appearance's tail. */
  eyes: number;
  /** Count of appearances started (an id for once-per-appearance effects). */
  appearances: number;
}

/** Largest step integrated; larger dt is clamped. */
export const FIGURE_MAX_DT = 0.1;

export function createFigureState(): FigureState {
  return { station: 0, target: 0, shown: 0, wasVisible: false, visibleT: 0, idleT: 0, eyes: 0, appearances: 0 };
}

function clamp01(v: number): number {
  return Number.isFinite(v) ? (v < 0 ? 0 : v > 1 ? 1 : v) : 0;
}

/** Cloud term: 0 at moon ≥ 65%, linear to FIGURE.cloudMax at 55%. Non-finite moon = clear (0). */
export function moonDim(moonFactor: number): number {
  if (!Number.isFinite(moonFactor)) return 0;
  return FIGURE.cloudMax * clamp01((FIGURE.cloudThreshold - moonFactor) / FIGURE.cloudRamp);
}

/** Visibility target in [0, 1]; 0 in steady light (Property 24). */
export function figureVisibility(power: number, moonFactor: number, isNight: boolean): number {
  const p = Number.isFinite(power) ? power : 1;
  const thresh = isNight === true ? FIGURE.powerThresholdNight : FIGURE.powerThresholdDay;
  const base = clamp01((thresh - p) / FIGURE.powerRamp);
  const cloud = moonDim(moonFactor);
  return base > cloud ? base : cloud;
}

function sanitizeStation(s: number): FigureStation {
  return s === 1 ? 1 : s === 2 ? 2 : 0;
}

/**
 * Advance one frame. Writes into `out` (may be `state`) and returns it; the
 * caller can reuse one object (no per-frame garbage).
 */
export function stepFigure(
  state: Readonly<FigureState>,
  dt: number,
  inputs: Readonly<FigureInputs>,
  out: FigureState = createFigureState(),
): FigureState {
  const d = Number.isFinite(dt) && dt > 0 ? Math.min(dt, FIGURE_MAX_DT) : 0;
  let station = sanitizeStation(state.station);
  const wasVisible = state.wasVisible === true;
  let shown = clamp01(state.shown);
  let idleT = Number.isFinite(state.idleT) && state.idleT > 0 ? state.idleT : 0;
  let visibleT = Number.isFinite(state.visibleT) && state.visibleT > 0 ? state.visibleT : 0;
  let appearances = Number.isFinite(state.appearances) && state.appearances > 0 ? Math.floor(state.appearances) : 0;
  const target = figureVisibility(inputs.power, inputs.moonFactor, inputs.isNightWindow);

  let visibleNow = wasVisible;
  if (d > 0) {
    if (target > shown) shown += (target - shown) * Math.min(1, d * FIGURE.attackRate);
    else shown = Math.max(target, shown - d * FIGURE.releaseRate);
    shown = clamp01(shown);
    visibleNow = shown > FIGURE.epsilon;
    const ended = wasVisible && !visibleNow;
    if (visibleNow) {
      idleT = 0;
      visibleT += d;
      if (!wasVisible) appearances++;
    } else {
      idleT += d;
      visibleT = 0;
    }
    if (ended && station < 2) station = (station + 1) as FigureStation;
  }
  if (inputs.gameOverEnded === true || idleT >= FIGURE.idleResetSeconds) station = 0;

  // Fading: the body is releasing (target below shown) or a cloud is lifting
  // (target falling). The visibleT gate keeps the first strobing frames of a
  // brownout from flashing the eyes.
  const prevTarget = Number.isFinite(state.target) ? state.target : 0;
  const fading = target < shown || target < prevTarget;
  let eyes = 0;
  if (station === 2 && visibleNow && fading && visibleT >= FIGURE.eyeMinVisible && shown < FIGURE.eyeStart) {
    eyes = clamp01(Math.sin((Math.PI * shown) / FIGURE.eyeStart));
  }

  out.station = station;
  out.target = target;
  out.shown = shown;
  out.wasVisible = visibleNow;
  out.visibleT = visibleT;
  out.idleT = idleT;
  out.eyes = eyes;
  out.appearances = appearances;
  return out;
}
