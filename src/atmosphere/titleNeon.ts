// Title-screen timing (feature brief 2 §3, Requirement 29). PURE: no DOM, no
// Three.js. Decides WHEN and HOW MUCH the title's neon flickers, how the start
// transition (dying-neon flicker-out, black hold, reveal) progresses, and how
// the hero marquee stutters to life after the reveal. `src/title.ts` and
// `src/scene/screenLight.ts` only apply these numbers. Tunables: TITLE in
// ./config.ts.
import { TITLE } from "./config";

/** One rapid dip of a neon flicker burst (times relative to the plan start). */
export interface FlickerDip {
  start: number;
  duration: number;
  /** Title brightness during the dip, in (0, 1). */
  level: number;
}

/**
 * One flicker cycle: wait `wait` seconds at full brightness, then run `dips`;
 * optionally one letter (`lingerLetter`, -1 = none) stays dim for
 * `lingerSeconds` after the last dip. `end` is when the next plan starts.
 */
export interface FlickerPlan {
  wait: number;
  dips: FlickerDip[];
  lingerLetter: number;
  lingerSeconds: number;
  end: number;
}

/** A random draw in [0, 1); bad draws (NaN, out of range) are clamped. */
function u(rand: () => number): number {
  const r = rand();
  if (!Number.isFinite(r) || r < 0) return 0;
  return r >= 1 ? 0.999999 : r;
}

function range(rand: () => number, lo: number, hi: number): number {
  return lo + (hi - lo) * u(rand);
}

/**
 * Draw the next flicker cycle. The wait is in [flickerWaitMin, flickerWaitMax]
 * (5–12 s), the dip count is an integer in [dipsMin, dipsMax] (2–4), the dips
 * are ordered and never overlap, and `lingerLetter` is -1 or a valid index into
 * `letterCount` letters.
 */
export function planFlicker(rand: () => number, letterCount: number): FlickerPlan {
  const wait = range(rand, TITLE.flickerWaitMin, TITLE.flickerWaitMax);
  const span = TITLE.dipsMax - TITLE.dipsMin + 1;
  const n = TITLE.dipsMin + Math.min(span - 1, Math.floor(u(rand) * span));
  const dips: FlickerDip[] = [];
  let t = wait;
  for (let i = 0; i < n; i++) {
    if (i > 0) t += range(rand, TITLE.dipGapMin, TITLE.dipGapMax);
    const duration = range(rand, TITLE.dipMin, TITLE.dipMax);
    dips.push({ start: t, duration, level: range(rand, TITLE.dipLevelMin, TITLE.dipLevelMax) });
    t += duration;
  }
  const count = Number.isFinite(letterCount) ? Math.max(0, Math.floor(letterCount)) : 0;
  let lingerLetter = -1;
  let lingerSeconds = 0;
  if (count > 0 && u(rand) < TITLE.lingerChance) {
    lingerLetter = Math.min(count - 1, Math.floor(u(rand) * count));
    lingerSeconds = range(rand, TITLE.lingerMin, TITLE.lingerMax);
  }
  // A short tail after the last dip (or linger) before the next wait starts.
  const end = t + lingerSeconds + 0.05;
  return { wait, dips, lingerLetter, lingerSeconds, end };
}

/** Whole-title brightness at `t` seconds into `plan`, in [0, 1]. */
export function flickerLevel(plan: FlickerPlan, t: number): number {
  if (!Number.isFinite(t)) return 1;
  for (let i = 0; i < plan.dips.length; i++) {
    const d = plan.dips[i]!;
    if (t >= d.start && t < d.start + d.duration) return clamp01(d.level);
  }
  return 1;
}

/**
 * Extra brightness factor for letter `index` at `t` seconds into `plan`: the
 * linger letter stays at TITLE.lingerLevel from its first dip until
 * `lingerSeconds` after the last dip; every other letter is 1.
 */
export function letterLevel(plan: FlickerPlan, t: number, index: number): number {
  if (index !== plan.lingerLetter || plan.dips.length === 0 || !Number.isFinite(t)) return 1;
  const first = plan.dips[0]!;
  const last = plan.dips[plan.dips.length - 1]!;
  const until = last.start + last.duration + plan.lingerSeconds;
  return t >= first.start && t < until ? TITLE.lingerLevel : 1;
}

function clamp01(v: number): number {
  return Number.isFinite(v) ? (v < 0 ? 0 : v > 1 ? 1 : v) : 0;
}

function smooth01(x: number): number {
  const c = clamp01(x);
  return c * c * (3 - 2 * c);
}

/**
 * Title brightness while it dies like a neon tube, `t` seconds after the start
 * click, in [0, 1]: two flickers, then off by TITLE.neonOutSeconds. With
 * Reduce_Flashing it is one smooth fade instead (no dips). 1 for t <= 0, 0 from
 * neonOutSeconds on. Non-finite t gives 0 (off).
 */
export function neonOutLevel(t: number, reduceFlashing: boolean): number {
  if (!Number.isFinite(t)) return 0;
  const T = TITLE.neonOutSeconds;
  if (t <= 0) return 1;
  if (t >= T) return 0;
  const p = t / T;
  if (reduceFlashing) return 1 - smooth01(p);
  // Keyframes as fractions of T: on, flicker 1 off, back on, flicker 2 off,
  // a weaker relight, then the tube fades out for good.
  if (p < 0.08) return 1;
  if (p < 0.16) return 0.08; // flicker 1
  if (p < 0.36) return 0.92;
  if (p < 0.46) return 0.05; // flicker 2
  if (p < 0.6) return 0.6;
  return 0.6 * (1 - smooth01((p - 0.6) / 0.4)); // dies
}

/** Per-frame values of the start transition (reused, no allocation). */
export interface TitleTransition {
  /** "neonOut" -> "black" -> "reveal" -> "done". */
  phase: "neonOut" | "black" | "reveal" | "done";
  /** Title brightness (neonOutLevel). */
  title: number;
  /** Opacity of the tagline / card / prompt column. */
  content: number;
  /** Backdrop blur, px (clears during the neon-out). */
  blur: number;
  /** Overlay black alpha: 1 - sceneBrightness at rest, 1 at black, -> 0 at the end of the reveal. */
  dark: number;
}

export function createTitleTransition(): TitleTransition {
  return { phase: "neonOut", title: 1, content: 1, blur: TITLE.blurPx, dark: 1 - TITLE.sceneBrightness };
}

/** Total length of the start transition, s. */
export const TITLE_TRANSITION_SECONDS = TITLE.neonOutSeconds + TITLE.blackSeconds + TITLE.revealSeconds;

/**
 * Start transition at `t` seconds after the click, written into `out`.
 * Neon-out (0..1.2 s): the title flickers out, the column fades, the blur
 * clears, and the overlay goes to full black over the last toBlackSeconds.
 * Black (0.4 s). Reveal (0.6 s): the black fades off the scene. Every value is
 * finite and in range for any t (non-finite t counts as finished).
 */
export function titleTransition(t: number, reduceFlashing: boolean, out: TitleTransition): TitleTransition {
  const tt = Number.isFinite(t) ? Math.max(0, t) : TITLE_TRANSITION_SECONDS;
  const N = TITLE.neonOutSeconds;
  const B = N + TITLE.blackSeconds;
  const rest = 1 - TITLE.sceneBrightness;
  out.title = neonOutLevel(tt, reduceFlashing);
  out.content = 1 - smooth01(tt / TITLE.contentFadeSeconds);
  out.blur = TITLE.blurPx * (1 - smooth01(tt / N));
  if (tt < N) {
    out.phase = "neonOut";
    out.dark = rest + (1 - rest) * smooth01((tt - (N - TITLE.toBlackSeconds)) / TITLE.toBlackSeconds);
  } else if (tt < B) {
    out.phase = "black";
    out.dark = 1;
  } else if (tt < TITLE_TRANSITION_SECONDS) {
    out.phase = "reveal";
    out.dark = 1 - smooth01((tt - B) / TITLE.revealSeconds);
  } else {
    out.phase = "done";
    out.dark = 0;
  }
  return out;
}

/**
 * Hero marquee level `t` seconds after the reveal, in [0, 1]: off, a few
 * stuttering blips, then steady at 1 from TITLE.marqueeBootSeconds on. With
 * Reduce_Flashing it is one smooth ramp. Non-finite or large t gives 1.
 */
export function marqueeBootLevel(t: number, reduceFlashing: boolean): number {
  if (!Number.isFinite(t)) return 1;
  const T = TITLE.marqueeBootSeconds;
  if (t >= T) return 1;
  if (t <= 0) return 0;
  const p = t / T;
  if (reduceFlashing) return smooth01(p);
  if (p < 0.18) return 0;
  if (p < 0.24) return 0.7; // blip
  if (p < 0.38) return 0.05;
  if (p < 0.43) return 0.55; // blip
  if (p < 0.5) return 0.1;
  if (p < 0.7) return 0.85; // catches
  if (p < 0.76) return 0.3; // one last stutter
  return 0.85 + 0.15 * smooth01((p - 0.76) / 0.24);
}
