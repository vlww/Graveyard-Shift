// Title motion plans (polish brief 3 §1.1 and §1.3, Requirements 40, 42, 56).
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

/**
 * A letter's Ink_Profile: for each of TITLE.inkColumns equal columns across
 * its advance width, the lowest inked row in em from the top of the letter
 * box (null = no ink in that column). A null profile could not be measured.
 */
export type InkProfile = ReadonlyArray<number | null> | null;

/**
 * A Drip_Spot: letter index (reading order), position along its bottom edge
 * (% of the letter width), and where its stream starts (em below the top of
 * the letter box, tucked under the ink so the glyph covers the stream's top).
 */
export interface DripSpot {
  letter: number;
  leftPct: number;
  topEm: number;
}

/** One Drip_Cycle at a spot (seconds unless noted). */
export interface DripCycle {
  /** First cycle: 0 (title.ts adds the spot's planFirstDelays entry); later cycles: rest in [dripRestMin, dripRestMax]. */
  delay: number;
  /** Stream growth, scaleY 0 -> reach from a top origin; the bulb rides the tip. */
  grow: number;
  /** Stream length this cycle, share of the full drip length. */
  reach: number;
  /** Hold at full length. */
  hold: number;
  /** Bulb break-off (null = the bulb rides the stream back up). Distance px. */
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
 * picked by a shuffle, each with dripSpotsMin..dripSpotsMax spots at least
 * dripSpotGap % apart. Sorted by letter, then position.
 *
 * A letter whose Ink_Profile (from `profiles`) has ink gets its spots on
 * inked columns, preferring flat columns on its bottom edge, and each
 * stream starts dripTuckMin..dripTuckMax em above that column's lowest ink. A
 * letter with a null profile or no inked column keeps the stratified
 * [dripLeftMin, dripLeftMax] % plan and starts at dripFallbackTopEm.
 */
export function planDripSpots(
  rand: () => number,
  letterCount: number,
  profiles?: ReadonlyArray<InkProfile>,
): DripSpot[] {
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
    const profile = profiles?.[letter] ?? null;
    const inked = profile ? inkedColumns(profile) : [];
    if (profile && inked.length > 0) {
      for (const s of inkSpots(rand, profile, inked, k)) out.push({ letter, leftPct: s.leftPct, topEm: s.topEm });
      continue;
    }
    // Fallback, stratified: one spot per equal bin, jittered so neighbours stay >= gap apart.
    const bin = width / k;
    const jitter = Math.max(0, bin - TITLE.dripSpotGap) / 2;
    for (let s = 0; s < k; s++) {
      const centre = lo + bin * (s + 0.5);
      out.push({ letter, leftPct: centre + (u(rand) * 2 - 1) * jitter, topEm: TITLE.dripFallbackTopEm });
    }
  }
  return out;
}

/** Indices of the columns of `profile` that hold a finite bottom. */
function inkedColumns(profile: ReadonlyArray<number | null>): number[] {
  const out: number[] = [];
  for (let i = 0; i < profile.length; i++) {
    const b = profile[i];
    if (typeof b === "number" && Number.isFinite(b)) out.push(i);
  }
  return out;
}

/**
 * 1..k spots on inked columns of one letter, >= dripSpotGap apart in leftPct,
 * sorted by position. Preferred are columns on the letter's bottom edge
 * (within dripBottomBandEm of its lowest ink) whose two neighbours are inked
 * at about the same depth (dripFlatEm), so a stream hangs from the bottom of
 * the letter, never from a steep notch or a lone sliver of ink.
 */
function inkSpots(
  rand: () => number,
  profile: ReadonlyArray<number | null>,
  inked: number[],
  k: number,
): Array<{ leftPct: number; topEm: number }> {
  const cols = profile.length;
  const b = (i: number): number => profile[i] as number;
  const set = new Set(inked);
  const interior = inked.filter((i) => set.has(i - 1) && set.has(i + 1));
  const flat = interior.filter((i) => Math.abs(b(i - 1) - b(i)) <= TITLE.dripFlatEm && Math.abs(b(i + 1) - b(i)) <= TITLE.dripFlatEm);
  let lowest = -Infinity;
  for (const i of inked) lowest = Math.max(lowest, b(i));
  const edge = flat.filter((i) => b(i) >= lowest - TITLE.dripBottomBandEm);
  // Most to least preferred: flat bottom edge, any flat column, any column
  // with inked neighbours, any inked column.
  const pool = [edge, flat, interior, inked].find((p) => p.length > 0)!.slice();
  // Shuffle the pool, then accept columns greedily while they keep the gap.
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.min(i, Math.floor(u(rand) * (i + 1)));
    const t = pool[i]!;
    pool[i] = pool[j]!;
    pool[j] = t;
  }
  const pct = (c: number): number => ((c + 0.5) / cols) * 100;
  const picked: number[] = [];
  for (const c of pool) {
    if (picked.length >= k) break;
    if (picked.every((p) => Math.abs(pct(p) - pct(c)) >= TITLE.dripSpotGap)) picked.push(c);
  }
  picked.sort((a, b) => a - b);
  return picked.map((c) => ({
    leftPct: pct(c),
    topEm: (profile[c] as number) - range(rand, TITLE.dripTuckMin, TITLE.dripTuckMax),
  }));
}

/**
 * First-cycle start delays for `spotCount` spots (Requirement 56.8): each in
 * [0, dripFirstDelayMax] s, and min(dripFirstEarly, n) of them, picked by a
 * shuffle, within dripFirstEarlyMax s so the title starts dripping at once.
 */
export function planFirstDelays(rand: () => number, spotCount: number): number[] {
  const n = countOf(spotCount);
  const out: number[] = [];
  const order: number[] = [];
  for (let i = 0; i < n; i++) {
    out.push(range(rand, 0, TITLE.dripFirstDelayMax));
    order.push(i);
  }
  const early = Math.min(TITLE.dripFirstEarly, n);
  for (let i = 0; i < early; i++) {
    const j = i + Math.min(n - 1 - i, Math.floor(u(rand) * (n - i)));
    const t = order[i]!;
    order[i] = order[j]!;
    order[j] = t;
    out[order[i]!] = range(rand, 0, TITLE.dripFirstEarlyMax);
  }
  return out;
}

/**
 * Draw one Drip_Cycle. With `first`, delay is 0 (the caller adds the spot's
 * planFirstDelays entry); otherwise it is the rest before this cycle. Draw
 * order is fixed (rest, grow, reach, hold, break, fall distance, fall time,
 * retract; one draw each), so the fifth draw decides the break.
 */
export function nextDripCycle(rand: () => number, first: boolean): DripCycle {
  const rest = range(rand, TITLE.dripRestMin, TITLE.dripRestMax);
  const grow = range(rand, TITLE.dripGrowMin, TITLE.dripGrowMax);
  const reach = range(rand, TITLE.dripReachMin, TITLE.dripReachMax);
  const hold = range(rand, TITLE.dripHoldMin, TITLE.dripHoldMax);
  const breaks = u(rand) < TITLE.dripFallChance;
  const distance = range(rand, TITLE.dripFallMinPx, TITLE.dripFallMaxPx);
  const seconds = range(rand, TITLE.dripFallSecondsMin, TITLE.dripFallSecondsMax);
  const retract = range(rand, TITLE.dripRetractMin, TITLE.dripRetractMax);
  return { delay: first ? 0 : rest, grow, reach, hold, fall: breaks ? { distance, seconds } : null, retract };
}
