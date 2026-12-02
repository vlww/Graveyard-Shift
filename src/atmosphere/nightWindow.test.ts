import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { isNightWindow, parseHourOverride } from "./nightWindow";

/** A local-time Date at h:m. */
function at(h: number, m: number): Date {
  return new Date(2026, 9, 31, h, m, 0, 0);
}

describe("isNightWindow", () => {
  it("window edges: 23:59 false, 00:00 true, 04:59 true, 05:00 false", () => {
    expect(isNightWindow(at(23, 59))).toBe(false);
    expect(isNightWindow(at(0, 0))).toBe(true);
    expect(isNightWindow(at(4, 59))).toBe(true);
    expect(isNightWindow(at(5, 0))).toBe(false);
  });

  // Feature: graveyard-shift, Property 27: Night window is exactly [00:00, 05:00)
  // **Validates: Requirements 35.1, 38.1**
  it("Property 27: true iff the hour is in [0, 5), for every hour and minute", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 23 }), fc.integer({ min: 0, max: 59 }), (h, m) => {
        expect(isNightWindow(at(h, m))).toBe(h >= 0 && h < 5);
        // A valid override decides on its own hour, whatever the clock says.
        expect(isNightWindow(at((h + 12) % 24, m), h)).toBe(h < 5);
      }),
      { numRuns: 300 },
    );
  });

  it("ignores invalid overrides and uses the clock", () => {
    for (const bad of [-1, 24, 2.5, Number.NaN, Infinity]) {
      expect(isNightWindow(at(3, 0), bad)).toBe(true);
      expect(isNightWindow(at(12, 0), bad)).toBe(false);
    }
    expect(isNightWindow(at(12, 0), 3)).toBe(true);
    expect(isNightWindow(at(3, 0), 12)).toBe(false);
  });
});

describe("parseHourOverride", () => {
  it("accepts integer hours 0-23 and rejects everything else", () => {
    expect(parseHourOverride("3")).toBe(3);
    expect(parseHourOverride("03")).toBe(3);
    expect(parseHourOverride("0")).toBe(0);
    expect(parseHourOverride("23")).toBe(23);
    for (const bad of [null, undefined, "", "24", "-1", "3.5", "abc", "1e1", "100"]) {
      expect(parseHourOverride(bad)).toBeUndefined();
    }
  });
});
