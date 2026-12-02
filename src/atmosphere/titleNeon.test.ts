import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { TITLE } from "./config";
import { nextFloat, seedRng } from "../game/rng";
import {
  TITLE_TRANSITION_SECONDS,
  createTitleTransition,
  flickerLevel,
  letterLevel,
  marqueeBootLevel,
  neonOutLevel,
  planFlicker,
  titleTransition,
} from "./titleNeon";

/** A rand() that replays `draws` (any doubles, including NaN / out of range), then 0.5. */
function replay(draws: number[]): () => number {
  let i = 0;
  return () => (i < draws.length ? draws[i++]! : 0.5);
}

const anyDraw = fc.oneof(
  fc.double({ min: 0, max: 1, maxExcluded: true, noNaN: true }),
  fc.double(), // includes NaN, ±Infinity, out-of-range values
);

describe("planFlicker", () => {
  it("Property 35: flicker schedule stays within its configured bounds", () => {
    // **Validates: Requirements 29.4**
    fc.assert(
      fc.property(
        fc.oneof(
          fc.integer().map((s) => {
            const st = seedRng(s >>> 0);
            return () => nextFloat(st);
          }),
          fc.array(anyDraw, { maxLength: 16 }).map(replay),
        ),
        fc.integer({ min: 0, max: 20 }),
        (rand, letters) => {
          const p = planFlicker(rand, letters);
          expect(p.wait).toBeGreaterThanOrEqual(TITLE.flickerWaitMin);
          expect(p.wait).toBeLessThanOrEqual(TITLE.flickerWaitMax);
          expect(Number.isInteger(p.dips.length)).toBe(true);
          expect(p.dips.length).toBeGreaterThanOrEqual(TITLE.dipsMin);
          expect(p.dips.length).toBeLessThanOrEqual(TITLE.dipsMax);
          let prevEnd = p.wait;
          for (let i = 0; i < p.dips.length; i++) {
            const d = p.dips[i]!;
            expect(d.start).toBeGreaterThanOrEqual(prevEnd); // ordered, no overlap
            expect(d.duration).toBeGreaterThanOrEqual(TITLE.dipMin);
            expect(d.duration).toBeLessThanOrEqual(TITLE.dipMax);
            expect(d.level).toBeGreaterThanOrEqual(TITLE.dipLevelMin);
            expect(d.level).toBeLessThanOrEqual(TITLE.dipLevelMax);
            if (i > 0) {
              const gap = d.start - prevEnd;
              expect(gap).toBeGreaterThanOrEqual(TITLE.dipGapMin - 1e-9);
              expect(gap).toBeLessThanOrEqual(TITLE.dipGapMax + 1e-9);
            }
            prevEnd = d.start + d.duration;
          }
          expect(p.end).toBeGreaterThan(prevEnd);
          if (p.lingerLetter === -1) {
            expect(p.lingerSeconds).toBe(0);
          } else {
            expect(Number.isInteger(p.lingerLetter)).toBe(true);
            expect(p.lingerLetter).toBeGreaterThanOrEqual(0);
            expect(p.lingerLetter).toBeLessThan(letters);
            expect(p.lingerSeconds).toBeGreaterThanOrEqual(TITLE.lingerMin);
            expect(p.lingerSeconds).toBeLessThanOrEqual(TITLE.lingerMax);
          }
          // Sampled levels stay in [0, 1]; full brightness during the wait.
          let ok = flickerLevel(p, 0) === 1 && flickerLevel(p, p.wait - 1e-6) === 1;
          for (let t = p.wait - 0.05; t <= p.end + 0.05; t += 0.005) {
            const lv = flickerLevel(p, t);
            if (!(lv >= 0 && lv <= 1)) ok = false;
            for (let k = 0; k < letters; k++) {
              const ll = letterLevel(p, t, k);
              if (!(ll === 1 || (k === p.lingerLetter && ll === TITLE.lingerLevel))) ok = false;
            }
          }
          expect(ok).toBe(true);
        },
      ),
      { numRuns: 200 },
    );
  });

  it("a dip dims the title and the linger letter stays dim past the last dip", () => {
    // Draws: wait, count (-> 4 dips), then (dur, level) / (gap, dur, level)..., linger chance, letter, seconds.
    const p = planFlicker(replay([0, 0.99, ...Array<number>(11).fill(0.5), 0, 0.5, 0.5]), 14);
    expect(p.wait).toBe(TITLE.flickerWaitMin);
    expect(p.dips).toHaveLength(4);
    const d0 = p.dips[0]!;
    expect(flickerLevel(p, d0.start + d0.duration / 2)).toBe(d0.level);
    expect(p.lingerLetter).toBe(7);
    const last = p.dips[3]!;
    const after = last.start + last.duration + 0.01;
    expect(flickerLevel(p, after)).toBe(1);
    expect(letterLevel(p, after, 7)).toBe(TITLE.lingerLevel);
    expect(letterLevel(p, after, 6)).toBe(1);
  });
});

describe("neonOutLevel", () => {
  it("starts on, flickers twice, then is off by neonOutSeconds", () => {
    expect(neonOutLevel(0, false)).toBe(1);
    expect(neonOutLevel(TITLE.neonOutSeconds, false)).toBe(0);
    let dips = 0;
    let dark = false;
    for (let t = 0; t < TITLE.neonOutSeconds * 0.6; t += 0.005) {
      const d = neonOutLevel(t, false) < 0.2;
      if (d && !dark) dips++;
      dark = d;
    }
    expect(dips).toBe(2);
  });

  it("under Reduce_Flashing it is one smooth non-increasing fade", () => {
    let prev = 1;
    for (let t = 0; t <= TITLE.neonOutSeconds + 0.1; t += 0.01) {
      const v = neonOutLevel(t, true);
      expect(v).toBeLessThanOrEqual(prev + 1e-12);
      prev = v;
    }
    expect(prev).toBe(0);
  });
});

describe("titleTransition", () => {
  it("runs neonOut -> black -> reveal -> done with finite, in-range values", () => {
    const out = createTitleTransition();
    const seen: string[] = [];
    for (let t = 0; t <= TITLE_TRANSITION_SECONDS + 0.1; t += 0.02) {
      titleTransition(t, false, out);
      if (seen[seen.length - 1] !== out.phase) seen.push(out.phase);
      for (const v of [out.title, out.content, out.dark]) {
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThanOrEqual(1);
      }
      expect(out.blur).toBeGreaterThanOrEqual(0);
      expect(out.blur).toBeLessThanOrEqual(TITLE.blurPx);
    }
    expect(seen).toEqual(["neonOut", "black", "reveal", "done"]);
    expect(titleTransition(0, false, out).dark).toBeCloseTo(1 - TITLE.sceneBrightness);
    expect(titleTransition(TITLE.neonOutSeconds + 0.1, false, out)).toMatchObject({ phase: "black", dark: 1, blur: 0 });
    expect(titleTransition(Number.NaN, false, out).phase).toBe("done");
  });
});

describe("marqueeBootLevel", () => {
  it("is off at the reveal, stutters, and is steady from marqueeBootSeconds", () => {
    expect(marqueeBootLevel(0, false)).toBe(0);
    expect(marqueeBootLevel(TITLE.marqueeBootSeconds, false)).toBe(1);
    expect(marqueeBootLevel(Number.POSITIVE_INFINITY, true)).toBe(1);
    let rises = 0;
    let prev = 0;
    for (let t = 0; t < TITLE.marqueeBootSeconds; t += 0.005) {
      const v = marqueeBootLevel(t, false);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
      if (v > prev + 0.3) rises++;
      prev = v;
    }
    expect(rises).toBeGreaterThanOrEqual(3);
    // Reduce_Flashing: a smooth non-decreasing ramp.
    prev = 0;
    for (let t = 0; t <= TITLE.marqueeBootSeconds; t += 0.01) {
      const v = marqueeBootLevel(t, true);
      expect(v).toBeGreaterThanOrEqual(prev - 1e-12);
      prev = v;
    }
  });
});
