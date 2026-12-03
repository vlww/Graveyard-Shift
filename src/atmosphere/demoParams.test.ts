import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { parseDemoParams } from "./demoParams";

describe("parseDemoParams (unit)", () => {
  it("defaults for an empty or param-less search", () => {
    expect(parseDemoParams("")).toEqual({ skipTitle: false, resetScores: false });
    expect(parseDemoParams("?")).toEqual({ skipTitle: false, resetScores: false });
    expect(parseDemoParams("?cam=play&foo=bar")).toEqual({ skipTitle: false, resetScores: false });
  });

  it("parses the full valid demo set", () => {
    expect(parseDemoParams("?skipTitle=1&hour=3&creep=0.8&figure=2")).toEqual({
      skipTitle: true,
      resetScores: false,
      hour: 3,
      creep: 0.8,
      figure: 2,
    });
    expect(parseDemoParams("hour=0&creep=0&figure=0")).toEqual({ skipTitle: false, resetScores: false, hour: 0, creep: 0, figure: 0 });
    expect(parseDemoParams("?hour=23&creep=1&figure=1").hour).toBe(23);
    expect(parseDemoParams("?creep=.5").creep).toBe(0.5);
  });

  it("ignores the invalid set ?hour=99&creep=abc&figure=7 (same as no params)", () => {
    expect(parseDemoParams("?hour=99&creep=abc&figure=7")).toEqual(parseDemoParams(""));
  });

  it("ignores invalid individual values", () => {
    for (const s of ["?hour=-1", "?hour=24", "?hour=3.5", "?hour=", "?hour=NaN", "?hour=0x3", "?hour=1e1"]) {
      expect(parseDemoParams(s).hour, s).toBeUndefined();
    }
    for (const s of ["?creep=1.01", "?creep=-0.1", "?creep=", "?creep=NaN", "?creep=Infinity", "?creep=1e-1", "?creep=0x1"]) {
      expect(parseDemoParams(s).creep, s).toBeUndefined();
    }
    for (const s of ["?figure=3", "?figure=-1", "?figure=1.5", "?figure=", "?figure=x"]) {
      expect(parseDemoParams(s).figure, s).toBeUndefined();
    }
    for (const s of ["?skipTitle=0", "?skipTitle=true", "?skipTitle=", "?skipTitle"]) {
      expect(parseDemoParams(s).skipTitle, s).toBe(false);
    }
  });
});

/** Every output field is in range or absent. */
function inRange(p: ReturnType<typeof parseDemoParams>): boolean {
  return (
    typeof p.skipTitle === "boolean" &&
    typeof p.resetScores === "boolean" &&
    (p.hour === undefined || (Number.isInteger(p.hour) && p.hour >= 0 && p.hour <= 23)) &&
    (p.creep === undefined || (Number.isFinite(p.creep) && p.creep >= 0 && p.creep <= 1)) &&
    (p.figure === undefined || p.figure === 0 || p.figure === 1 || p.figure === 2)
  );
}

const KEYS = ["hour", "creep", "figure", "skipTitle", "resetScores", "cam", "x"] as const;
/** Random-ish query strings built from known keys and arbitrary values. */
const junkSearch = fc
  .array(fc.tuple(fc.constantFrom(...KEYS), fc.oneof(fc.string(), fc.double().map(String), fc.integer().map(String))), {
    maxLength: 6,
  })
  .map((pairs) => "?" + pairs.map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("&"));

describe("parseDemoParams (properties)", () => {
  it("never throws and outputs are always in range or undefined (arbitrary strings)", () => {
    // **Validates: Requirements 38.5**
    fc.assert(
      fc.property(fc.oneof(fc.string(), fc.fullUnicodeString(), junkSearch), (s) => {
        expect(inRange(parseDemoParams(s))).toBe(true);
      }),
      { numRuns: 500 },
    );
  });

  it("valid inputs round-trip", () => {
    // **Validates: Requirements 38.1, 38.2, 38.3, 38.4**
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 23 }),
        fc.double({ min: 0, max: 1, noNaN: true }),
        fc.constantFrom(0 as const, 1 as const, 2 as const),
        fc.boolean(),
        (hour, creepRaw, figure, skip) => {
          // Plain decimal form (String() may use an exponent for tiny values).
          const creepStr = creepRaw.toFixed(6);
          const creep = Number(creepStr);
          const s = `?hour=${hour}&creep=${creepStr}&figure=${figure}${skip ? "&skipTitle=1" : ""}`;
          expect(parseDemoParams(s)).toEqual({ hour, creep, figure, skipTitle: skip, resetScores: false });
        },
      ),
      { numRuns: 200 },
    );
  });
});

describe("parseDemoParams resetScores", () => {
  it("is true only for resetScores=1 (unit)", () => {
    expect(parseDemoParams("?resetScores=1").resetScores).toBe(true);
    expect(parseDemoParams("?skipTitle=1&resetScores=1")).toEqual({ skipTitle: true, resetScores: true });
    for (const s of ["", "?resetScores=0", "?resetScores=true", "?resetScores=", "?resetScores", "?resetScores=11", "?resetscores=1"]) {
      expect(parseDemoParams(s).resetScores, s).toBe(false);
    }
  });

  it("Property 50: resetScores is true only for the exact value \"1\"", () => {
    // **Validates: Requirements 55.6, 55.7**
    fc.assert(
      fc.property(fc.oneof(fc.string(), fc.constantFrom("1", " 1", "1 ", "01", "1.0", "true", "")), (v) => {
        const p = parseDemoParams(`?resetScores=${encodeURIComponent(v)}`);
        expect(p.resetScores).toBe(v === "1");
      }),
      { numRuns: 300 },
    );
  });
});
