import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { TITLE } from "./config";
import { nextFloat, seedRng } from "../game/rng";
import { nextDripCycle, planDripSpots, planSway } from "./titleMotion";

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

describe("planDripSpots / nextDripCycle", () => {
  it("Property 37: drip spots and drip cycles stay within their bounds", () => {
    // **Validates: Requirements 42.1, 42.2, 42.3, 42.4, 42.5, 42.6**
    fc.assert(
      fc.property(anyRand, fc.integer({ min: 1, max: 20 }), fc.boolean(), (rand, letters, first) => {
        const spots = planDripSpots(rand, letters);
        const perLetter = new Map<number, number[]>();
        for (const s of spots) {
          expect(Number.isInteger(s.letter)).toBe(true);
          expect(s.letter).toBeGreaterThanOrEqual(0);
          expect(s.letter).toBeLessThan(letters);
          expect(s.leftPct).toBeGreaterThanOrEqual(TITLE.dripLeftMin);
          expect(s.leftPct).toBeLessThanOrEqual(TITLE.dripLeftMax);
          const l = perLetter.get(s.letter) ?? [];
          l.push(s.leftPct);
          perLetter.set(s.letter, l);
        }
        expect(perLetter.size).toBe(Math.round(0.8 * letters));
        for (const lefts of perLetter.values()) {
          expect(lefts.length).toBeGreaterThanOrEqual(2);
          expect(lefts.length).toBeLessThanOrEqual(3);
          const sorted = [...lefts].sort((a, b) => a - b);
          for (let i = 1; i < sorted.length; i++) {
            expect(sorted[i]! - sorted[i - 1]!).toBeGreaterThanOrEqual(TITLE.dripSpotGap - 1e-9);
          }
        }

        const c = nextDripCycle(rand, first);
        if (first) {
          expect(c.delay).toBeGreaterThanOrEqual(0);
          expect(c.delay).toBeLessThanOrEqual(TITLE.dripFirstDelayMax);
        } else {
          expect(c.delay).toBeGreaterThanOrEqual(0.5);
          expect(c.delay).toBeLessThanOrEqual(2.5);
        }
        expect(c.grow).toBeGreaterThanOrEqual(2);
        expect(c.grow).toBeLessThanOrEqual(5);
        expect(c.reach).toBeGreaterThanOrEqual(TITLE.dripReachMin);
        expect(c.reach).toBeLessThanOrEqual(TITLE.dripReachMax);
        expect(c.hold).toBeGreaterThanOrEqual(TITLE.dripHoldMin);
        expect(c.hold).toBeLessThanOrEqual(TITLE.dripHoldMax);
        expect(c.retract).toBeGreaterThanOrEqual(TITLE.dripRetractMin);
        expect(c.retract).toBeLessThanOrEqual(TITLE.dripRetractMax);
        if (c.fall) {
          expect(c.fall.distance).toBeGreaterThanOrEqual(30);
          expect(c.fall.distance).toBeLessThanOrEqual(80);
          expect(c.fall.seconds).toBeGreaterThanOrEqual(TITLE.dripFallSecondsMin);
          expect(c.fall.seconds).toBeLessThanOrEqual(TITLE.dripFallSecondsMax);
        }
        for (const v of [c.delay, c.grow, c.reach, c.hold, c.retract]) expect(Number.isFinite(v)).toBe(true);
      }),
      { numRuns: 200 },
    );
  });

  it("a seeded run breaks the bead off in 35–45% of 1000 cycles", () => {
    const st = seedRng(20261031);
    const rand = (): number => nextFloat(st);
    let falls = 0;
    for (let i = 0; i < 1000; i++) if (nextDripCycle(rand, i === 0).fall) falls++;
    expect(falls / 1000).toBeGreaterThanOrEqual(0.35);
    expect(falls / 1000).toBeLessThanOrEqual(0.45);
  });

  it("14 title letters give 11 dripping letters with 22–33 spots", () => {
    const st = seedRng(7);
    const spots = planDripSpots(() => nextFloat(st), 14);
    expect(new Set(spots.map((s) => s.letter)).size).toBe(11);
    expect(spots.length).toBeGreaterThanOrEqual(22);
    expect(spots.length).toBeLessThanOrEqual(33);
  });
});
