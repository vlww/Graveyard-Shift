// Unit + property tests for the deterministic PRNG (task 2.3, folded in).
//
// The simulation draws all randomness from an explicit RngState so runs are
// reproducible. These tests pin that contract: identical seeds replay, distinct
// seeds diverge, outputs stay in range, and drawing advances the state.

import { describe, it, expect } from "vitest";
import fc from "fast-check";

import {
  seedRng,
  nextFloat,
  nextUint32,
  randomBetween,
  roll,
  DEFAULT_SEED,
} from "./rng";

const seedArb = fc.integer({ min: 0, max: 0xffffffff });

describe("rng — determinism", () => {
  it("the same seed yields an identical sequence", () => {
    fc.assert(
      fc.property(seedArb, (seed) => {
        const a = seedRng(seed);
        const b = seedRng(seed);
        for (let i = 0; i < 50; i++) {
          expect(nextUint32(a)).toBe(nextUint32(b));
        }
      }),
      { numRuns: 200 },
    );
  });

  it("different seeds produce different sequences", () => {
    fc.assert(
      fc.property(seedArb, seedArb, (s1, s2) => {
        fc.pre(s1 !== s2);
        const a = seedRng(s1);
        const b = seedRng(s2);
        // Over a window of draws the sequences must differ somewhere; a full
        // 50-draw match for distinct seeds would be astronomically unlikely.
        let differs = false;
        for (let i = 0; i < 50; i++) {
          if (nextUint32(a) !== nextUint32(b)) {
            differs = true;
            break;
          }
        }
        expect(differs).toBe(true);
      }),
      { numRuns: 200 },
    );
  });
});

describe("rng — ranges", () => {
  it("nextFloat stays in [0, 1)", () => {
    fc.assert(
      fc.property(seedArb, (seed) => {
        const st = seedRng(seed);
        for (let i = 0; i < 100; i++) {
          const v = nextFloat(st);
          expect(v).toBeGreaterThanOrEqual(0);
          expect(v).toBeLessThan(1);
        }
      }),
      { numRuns: 100 },
    );
  });

  it("randomBetween stays within [lo, hi)", () => {
    fc.assert(
      fc.property(
        seedArb,
        fc.double({ min: -1000, max: 1000, noNaN: true }),
        fc.double({ min: 0, max: 1000, noNaN: true }),
        (seed, lo, span) => {
          const hi = lo + span + 1; // ensure hi > lo
          const st = seedRng(seed);
          for (let i = 0; i < 50; i++) {
            const v = randomBetween(st, lo, hi);
            expect(v).toBeGreaterThanOrEqual(lo);
            expect(v).toBeLessThan(hi);
          }
        },
      ),
      { numRuns: 100 },
    );
  });

  it("randomBetween collapses to lo when hi <= lo", () => {
    const st = seedRng(1);
    expect(randomBetween(st, 5, 5)).toBe(5);
  });

  it("roll stays in [0, 1)", () => {
    const st = seedRng(DEFAULT_SEED);
    for (let i = 0; i < 100; i++) {
      const v = roll(st);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });
});

describe("rng — state advances", () => {
  it("a draw mutates the state words", () => {
    fc.assert(
      fc.property(seedArb, (seed) => {
        const st = seedRng(seed);
        const snapshot = { ...st };
        nextUint32(st);
        const changed =
          st.s0 !== snapshot.s0 ||
          st.s1 !== snapshot.s1 ||
          st.s2 !== snapshot.s2 ||
          st.s3 !== snapshot.s3;
        expect(changed).toBe(true);
      }),
      { numRuns: 200 },
    );
  });

  it("seedRng never produces the all-zero degenerate state", () => {
    fc.assert(
      fc.property(seedArb, (seed) => {
        const st = seedRng(seed);
        expect(st.s0 | st.s1 | st.s2 | st.s3).not.toBe(0);
      }),
      { numRuns: 200 },
    );
  });
});
