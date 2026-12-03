import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { DETERRENT, createDeterrent, registerClick } from "./deterrent";

/** Reference model: the list of clicks since the last reset. */
function model(): (t: number, helpOpen: boolean) => boolean {
  let list: number[] = [];
  return (t, helpOpen) => {
    if (helpOpen || !Number.isFinite(t)) {
      list = [];
      return false;
    }
    list = list.filter((e) => e <= t && t - e <= DETERRENT.windowSeconds);
    list.push(t);
    if (list.length >= DETERRENT.clicks) {
      list = [];
      return true;
    }
    return false;
  };
}

/** One click: a gap (s) since the previous one, clustered around the 8 s edge. */
const gapArb = fc.oneof(
  fc.double({ min: 0, max: 3, noNaN: true }),
  fc.double({ min: 7.5, max: 8.5, noNaN: true }),
  fc.constantFrom(0, 4, 8, 8 + 1e-9, 16),
);
const clickArb = fc.record({
  gap: gapArb,
  helpOpen: fc.integer({ min: 0, max: 9 }).map((n) => n === 0),
  bad: fc.oneof(
    { weight: 12, arbitrary: fc.constant<number | null>(null) },
    { weight: 1, arbitrary: fc.constantFrom<number | null>(Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY) },
  ),
});

describe("Property 39: the deterrent signals on the third click within 8 seconds (Validates: Requirements 49.6, 49.8)", () => {
  it("agrees with a list model over non-decreasing click times, help flags, and non-finite times", () => {
    fc.assert(
      fc.property(fc.double({ min: 0, max: 1000, noNaN: true }), fc.array(clickArb, { maxLength: 60 }), (start, clicks) => {
        const s = createDeterrent();
        const ref = model();
        let t = start;
        let prevSignal = false;
        for (const c of clicks) {
          t += c.gap;
          const at = c.bad ?? t;
          const got = registerClick(s, at, c.helpOpen);
          expect(got).toBe(ref(at, c.helpOpen));
          expect([0, 1, 2]).toContain(s.count);
          if (got) expect(s.count).toBe(0);
          // Never two signals in a row: a fresh count needs three clicks.
          if (got) expect(prevSignal).toBe(false);
          if (c.helpOpen) expect(s.count).toBe(0);
          prevSignal = got;
        }
      }),
      { numRuns: 200 },
    );
  });
});

describe("registerClick examples", () => {
  it("signals on the third click within 8 s, then starts over", () => {
    const s = createDeterrent();
    expect(registerClick(s, 0, false)).toBe(false);
    expect(registerClick(s, 3, false)).toBe(false);
    expect(registerClick(s, 8, false)).toBe(true);
    expect(s.count).toBe(0);
    expect(registerClick(s, 8.1, false)).toBe(false);
    expect(registerClick(s, 8.2, false)).toBe(false);
    expect(registerClick(s, 8.3, false)).toBe(true);
  });

  it("drops clicks older than 8 s", () => {
    const s = createDeterrent();
    registerClick(s, 0, false);
    registerClick(s, 5, false);
    expect(registerClick(s, 8.5, false)).toBe(false); // 0 fell out; 5 and 8.5 remain
    expect(registerClick(s, 9, false)).toBe(true);
  });

  it("holds the count at zero while help is open", () => {
    const s = createDeterrent();
    registerClick(s, 0, false);
    registerClick(s, 1, false);
    expect(registerClick(s, 2, true)).toBe(false);
    expect(s.count).toBe(0);
    expect(registerClick(s, 3, false)).toBe(false);
  });
});
