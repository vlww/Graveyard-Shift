import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { TITLE } from "./config";
import { nextFloat, seedRng } from "../game/rng";
import { nextDripCycle, planDripSpots, planFirstDelays, planSway } from "./titleMotion";

/** A rand() that replays `draws` (any doubles, including NaN / out of range), then cycles them, then 0.5. */
function replay(draws: number[]): () => number {
  let i = 0;
  return () => (draws.length === 0 ? 0.5 : draws[i++ % draws.length]!);
}

const anyDraw = fc.oneof(
  fc.double({ min: 0, max: 1, maxExcluded: true, noNaN: true }),
  fc.double(), // includes NaN, ±Infinity, out-of-range values
);

const anyRand = fc.oneof(
  fc.integer().map((s) => {
    const st = seedRng(s >>> 0);
    return () => nextFloat(st);
  }),
  fc.array(anyDraw, { maxLength: 24 }).map(replay),
);

describe("planSway", () => {
  it("Property 36: title sway plan stays within its bounds", () => {
    // **Validates: Requirements 40.2, 40.3**
    fc.assert(
      fc.property(anyRand, fc.integer({ min: 1, max: 20 }), (rand, letters) => {
        const plan = planSway(rand, letters);
        expect(plan).toHaveLength(letters);
        for (let i = 0; i < plan.length; i++) {
          const p = plan[i]!;
          for (const a of [p.sx, p.sy]) {
            expect(Math.abs(a)).toBeGreaterThanOrEqual(TITLE.swayPxMin);
            expect(Math.abs(a)).toBeLessThanOrEqual(TITLE.swayPx);
          }
          expect(Math.abs(p.sr)).toBeGreaterThanOrEqual(TITLE.swayDegMin);
          expect(Math.abs(p.sr)).toBeLessThanOrEqual(TITLE.swayDeg);
          expect(p.period).toBeGreaterThanOrEqual(3);
          expect(p.period).toBeLessThanOrEqual(6);
          expect(p.offset).toBeLessThanOrEqual(0);
          expect(p.offset).toBeGreaterThanOrEqual(-p.period);
          if (i > 0) {
            expect(Math.abs(p.offset - plan[i - 1]!.offset)).toBeGreaterThanOrEqual(TITLE.swayOffsetGap - 1e-9);
          }
        }
      }),
      { numRuns: 200 },
    );
  });
});

/** Wrap a rand() and log each value it returns. */
function logged(rand: () => number): { rand: () => number; log: number[] } {
  const log: number[] = [];
  return {
    log,
    rand: () => {
      const v = rand();
      log.push(v);
      return v;
    },
  };
}

/** The clamp titleMotion applies to a raw draw. */
function clampDraw(r: number): number {
  if (!Number.isFinite(r) || r < 0) return 0;
  return r >= 1 ? 0.999999 : r;
}

describe("nextDripCycle", () => {
  it("Property 51: slow drip cycles stay within their bounds", () => {
    // **Validates: Requirements 56.2, 56.3, 56.4, 56.5, 56.6, 56.7**
    fc.assert(
      fc.property(anyRand, fc.boolean(), (base, first) => {
        const { rand, log } = logged(base);
        const c = nextDripCycle(rand, first);
        for (const v of [c.delay, c.grow, c.reach, c.hold, c.retract]) expect(Number.isFinite(v)).toBe(true);
        expect(c.grow).toBeGreaterThanOrEqual(8);
        expect(c.grow).toBeLessThanOrEqual(16);
        expect(c.hold).toBeGreaterThanOrEqual(1);
        expect(c.hold).toBeLessThanOrEqual(3);
        expect(c.retract).toBeGreaterThanOrEqual(4);
        expect(c.retract).toBeLessThanOrEqual(8);
        expect(c.reach).toBeGreaterThanOrEqual(0.55);
        expect(c.reach).toBeLessThanOrEqual(1);
        // The fifth draw decides the break-off.
        expect(c.fall !== null).toBe(clampDraw(log[4]!) < 0.4);
        if (c.fall) {
          expect(c.fall.distance).toBeGreaterThanOrEqual(30);
          expect(c.fall.distance).toBeLessThanOrEqual(80);
          expect(c.fall.seconds).toBeGreaterThanOrEqual(1.5);
          expect(c.fall.seconds).toBeLessThanOrEqual(2.5);
        }
        if (first) {
          expect(c.delay).toBe(0);
        } else {
          expect(c.delay).toBeGreaterThanOrEqual(3);
          expect(c.delay).toBeLessThanOrEqual(8);
        }
      }),
      { numRuns: 200 },
    );
  });

  it("a seeded run breaks the bulb off in 35–45% of 1000 cycles", () => {
    const st = seedRng(20261031);
    const rand = (): number => nextFloat(st);
    let falls = 0;
    for (let i = 0; i < 1000; i++) if (nextDripCycle(rand, i === 0).fall) falls++;
    expect(falls / 1000).toBeGreaterThanOrEqual(0.35);
    expect(falls / 1000).toBeLessThanOrEqual(0.45);
  });
});

describe("planFirstDelays", () => {
  it("Property 52: first drips are staggered and some start at once", () => {
    // **Validates: Requirements 56.8**
    fc.assert(
      fc.property(anyRand, fc.integer({ min: 0, max: 40 }), (rand, n) => {
        const d = planFirstDelays(rand, n);
        expect(d).toHaveLength(n);
        for (const v of d) {
          expect(Number.isFinite(v)).toBe(true);
          expect(v).toBeGreaterThanOrEqual(0);
          expect(v).toBeLessThanOrEqual(10);
        }
        expect(d.filter((v) => v <= 1).length).toBeGreaterThanOrEqual(Math.min(3, n));
      }),
      { numRuns: 200 },
    );
  });
});

/** Ink bottoms in [0.3, 1.1] em, or null (no ink in that column). */
const bottom = fc.double({ min: 0.3, max: 1.1, noNaN: true });
const COLS = TITLE.inkColumns;
const inkProfile = fc.oneof(
  fc.constant(null), // not measurable
  fc.constant(new Array<number | null>(COLS).fill(null)), // no inked column
  fc.array(fc.option(bottom, { nil: null }), { minLength: COLS, maxLength: COLS }), // arbitrary
  // Sparse: a narrow centre stem (a Y), 1-4 columns wide.
  fc.tuple(fc.integer({ min: 12, max: 18 }), fc.integer({ min: 1, max: 4 }), bottom).map(([at, w, b]) => {
    const p = new Array<number | null>(COLS).fill(null);
    for (let i = at; i < at + w; i++) p[i] = b;
    return p;
  }),
  // Dense: ink across most of the letter.
  fc.array(bottom, { minLength: COLS, maxLength: COLS }),
);

describe("planDripSpots", () => {
  it("Property 53: drip spots sit on ink and are tucked under the letter", () => {
    // **Validates: Requirements 56.9, 56.10, 56.11**
    const input = fc
      .integer({ min: 1, max: 20 })
      .chain((n) => fc.tuple(fc.constant(n), fc.array(inkProfile, { minLength: n, maxLength: n })));
    fc.assert(
      fc.property(anyRand, input, (rand, [n, profiles]) => {
        const spots = planDripSpots(rand, n, profiles);
        const perLetter = new Map<number, typeof spots>();
        for (const s of spots) {
          expect(Number.isInteger(s.letter)).toBe(true);
          expect(s.letter).toBeGreaterThanOrEqual(0);
          expect(s.letter).toBeLessThan(n);
          expect(Number.isFinite(s.leftPct)).toBe(true);
          expect(Number.isFinite(s.topEm)).toBe(true);
          const l = perLetter.get(s.letter) ?? [];
          l.push(s);
          perLetter.set(s.letter, l);
        }
        expect(perLetter.size).toBe(Math.round(0.8 * n));
        for (const [letter, list] of perLetter) {
          expect(list.length).toBeGreaterThanOrEqual(1);
          expect(list.length).toBeLessThanOrEqual(3);
          const lefts = list.map((s) => s.leftPct).sort((a, b) => a - b);
          for (let i = 1; i < lefts.length; i++) expect(lefts[i]! - lefts[i - 1]!).toBeGreaterThanOrEqual(10 - 1e-9);
          const p = profiles[letter]!;
          const hasInk = p !== null && p.some((b) => b !== null);
          for (const s of list) {
            if (hasInk) {
              const col = Math.floor((s.leftPct / 100) * COLS);
              const b = p![col];
              expect(b).not.toBeNull();
              const tuck = (b as number) - s.topEm;
              expect(tuck).toBeGreaterThanOrEqual(0.04 - 1e-9);
              expect(tuck).toBeLessThanOrEqual(0.1 + 1e-9);
            } else {
              expect(s.leftPct).toBeGreaterThanOrEqual(15);
              expect(s.leftPct).toBeLessThanOrEqual(85);
              expect(s.topEm).toBe(0.6);
            }
          }
        }
      }),
      { numRuns: 200 },
    );
  });

  it("without profiles, 14 title letters give 11 dripping letters with 11–33 spots at the fallback top", () => {
    const st = seedRng(7);
    const spots = planDripSpots(() => nextFloat(st), 14);
    expect(new Set(spots.map((s) => s.letter)).size).toBe(11);
    expect(spots.length).toBeGreaterThanOrEqual(11);
    expect(spots.length).toBeLessThanOrEqual(33);
    for (const s of spots) expect(s.topEm).toBe(TITLE.dripFallbackTopEm);
  });

  it("prefers the letter's flat bottom edge over an arm above it (a Y)", () => {
    const p = new Array<number | null>(COLS).fill(null);
    for (let i = 0; i < 10; i++) p[i] = 0.45; // left arm, high up
    for (let i = 22; i < 32; i++) p[i] = 0.45; // right arm
    for (let i = 13; i < 19; i++) p[i] = 0.82; // stem down to the bottom edge
    const st = seedRng(11);
    for (let r = 0; r < 20; r++) {
      for (const s of planDripSpots(() => nextFloat(st), 1, [p])) {
        const col = Math.floor((s.leftPct / 100) * COLS);
        expect(col).toBeGreaterThanOrEqual(14);
        expect(col).toBeLessThanOrEqual(17);
      }
    }
  });

  it("prefers columns with inked neighbours over a lone sliver", () => {
    const p = new Array<number | null>(COLS).fill(null);
    p[3] = 0.8; // lone sliver
    for (let i = 14; i < 19; i++) p[i] = 0.9; // stem
    const st = seedRng(3);
    for (let r = 0; r < 20; r++) {
      for (const s of planDripSpots(() => nextFloat(st), 1, [p])) {
        const col = Math.floor((s.leftPct / 100) * COLS);
        expect(col).toBeGreaterThanOrEqual(15);
        expect(col).toBeLessThanOrEqual(17);
      }
    }
  });
});
