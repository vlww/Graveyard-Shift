// Title motion plans (polish brief 3 §1.1 and §1.3, Requirements 40 and 42).
// PURE: no DOM, no Three.js. Decides each title letter's sway loop and where
// and when the drips run. `src/title.ts` writes the sway plan once into CSS
// custom properties and runs each drip cycle with the Web Animations API on
// transform and opacity only. Tunables: TITLE in ./config.ts.
import { TITLE } from "./config";

/** One letter's sway loop: amplitudes px, px, deg; period s; offset s (<= 0, a negative animation delay). */
export interface SwayPlan {
  sx: number;
  sy: number;
  sr: number;
  period: number;
  offset: number;
}

/** A Drip_Spot: letter index (reading order) and position along its bottom edge, % of the letter width. */
export interface DripSpot {
  letter: number;
  leftPct: number;
}

/** One Drip_Cycle at a spot (seconds unless noted). */
export interface DripCycle {
  /** First cycle: start stagger in [0, dripFirstDelayMax]; later cycles: rest in [dripRestMin, dripRestMax]. */
  delay: number;
  /** Stream growth, scaleY 0 -> reach from a top origin; the bead rides the tip. */
  grow: number;
  /** Stream length this cycle, share of the full drip length. */
  reach: number;
  /** Hold at full length. */
  hold: number;
  /** Bead break-off (null = the bead rides the stream back up). Distance px. */
  fall: null | { distance: number; seconds: number };
  /** Stream retract, scaleY reach -> 0. */
  retract: number;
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

function countOf(n: number): number {
  return Number.isFinite(n) ? Math.max(0, Math.min(1000, Math.floor(n))) : 0;
}

/** Signed amplitude with |value| in [lo, hi]. */
function signed(rand: () => number, lo: number, hi: number): number {
  const m = range(rand, lo, hi);
  return u(rand) < 0.5 ? -m : m;
}

/**
 * One sway loop per letter. |sx|, |sy| in [swayPxMin, swayPx]; |sr| in
 * [swayDegMin, swayDeg]; period in [swayPeriodMin, swayPeriodMax]; offset in
 * [-period, 0]; neighbouring offsets differ by at least swayOffsetGap.
 */
export function planSway(rand: () => number, letterCount: number): SwayPlan[] {
  const n = countOf(letterCount);
  const out: SwayPlan[] = [];
  for (let i = 0; i < n; i++) {
    const period = range(rand, TITLE.swayPeriodMin, TITLE.swayPeriodMax);
    let offset = -u(rand) * period;
    if (i > 0) {
      const prev = out[i - 1]!.offset;
      if (Math.abs(offset - prev) < TITLE.swayOffsetGap) {
        // Nudge away from the neighbour, staying inside [-period, 0].
        offset = prev - TITLE.swayOffsetGap >= -period ? prev - TITLE.swayOffsetGap : prev + TITLE.swayOffsetGap;
      }
    }
    out.push({
      sx: signed(rand, TITLE.swayPxMin, TITLE.swayPx),
      sy: signed(rand, TITLE.swayPxMin, TITLE.swayPx),
      sr: signed(rand, TITLE.swayDegMin, TITLE.swayDeg),
      period,
      offset,
    });
  }
  return out;
}

/**
 * Drip_Spots for `letterCount` letters: round(dripLetterShare * count) letters,
 * picked by a shuffle, each with dripSpotsMin..dripSpotsMax spots in
 * [dripLeftMin, dripLeftMax] % at least dripSpotGap apart. Sorted by letter,
 * then position.
 */
export function planDripSpots(rand: () => number, letterCount: number): DripSpot[] {
  const n = countOf(letterCount);
  const chosen = Math.round(TITLE.dripLetterShare * n);
  const order: number[] = [];
  for (let i = 0; i < n; i++) order.push(i);
  // Partial Fisher-Yates: the first `chosen` entries are the dripping letters.
  for (let i = 0; i < chosen; i++) {
    const j = i + Math.min(n - 1 - i, Math.floor(u(rand) * (n - i)));
    const t = order[i]!;
    order[i] = order[j]!;
    order[j] = t;
  }
  const letters = order.slice(0, chosen).sort((a, b) => a - b);
  const out: DripSpot[] = [];
  const span = TITLE.dripSpotsMax - TITLE.dripSpotsMin + 1;
  const lo = TITLE.dripLeftMin;
  const width = TITLE.dripLeftMax - TITLE.dripLeftMin;
  for (const letter of letters) {
    const k = TITLE.dripSpotsMin + Math.min(span - 1, Math.floor(u(rand) * span));
    // Stratified: one spot per equal bin, jittered so neighbours stay >= gap apart.
    const bin = width / k;
    const jitter = Math.max(0, bin - TITLE.dripSpotGap) / 2;
    for (let s = 0; s < k; s++) {
      const centre = lo + bin * (s + 0.5);
      out.push({ letter, leftPct: centre + (u(rand) * 2 - 1) * jitter });
    }
  }
  return out;
}

/** Draw one Drip_Cycle; `first` selects the start stagger instead of the rest. */
export function nextDripCycle(rand: () => number, first: boolean): DripCycle {
  const delay = first ? range(rand, 0, TITLE.dripFirstDelayMax) : range(rand, TITLE.dripRestMin, TITLE.dripRestMax);
  const grow = range(rand, TITLE.dripGrowMin, TITLE.dripGrowMax);
  const reach = range(rand, TITLE.dripReachMin, TITLE.dripReachMax);
  const hold = range(rand, TITLE.dripHoldMin, TITLE.dripHoldMax);
  const breaks = u(rand) < TITLE.dripFallChance;
  const distance = range(rand, TITLE.dripFallMinPx, TITLE.dripFallMaxPx);
  const seconds = range(rand, TITLE.dripFallSecondsMin, TITLE.dripFallSecondsMax);
  const retract = range(rand, TITLE.dripRetractMin, TITLE.dripRetractMax);
  return { delay, grow, reach, hold, fall: breaks ? { distance, seconds } : null, retract };
}
