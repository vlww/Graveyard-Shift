import { afterEach, describe, expect, it, vi } from "vitest";
import fc from "fast-check";

import {
  FLASH_CAP,
  REDUCE_FLASHING_KEY,
  getReduceFlashing,
  parseStoredFlag,
  setReduceFlashing,
  readStoredFlag,
  reduceFlashCap,
  writeStoredFlag,
  type FlagStorage,
} from "./config";

/** Any double, including NaN and ±Infinity, plus the interesting edges. */
const anyOpacity = fc.oneof(
  fc.double(),
  fc.double({ min: -1, max: 2, noNaN: true }),
  fc.constantFrom(Number.NaN, Infinity, -Infinity, 0, FLASH_CAP, 0.08, 0.5, 1),
);

describe("reduceFlashCap", () => {
  // Feature: graveyard-shift, Property 33: Reduce-flashing caps every flash overlay at 4%
  // **Validates: Requirements 28.6**
  it("Property 33: on caps into [0, FLASH_CAP]; off returns the finite input unchanged", () => {
    fc.assert(
      fc.property(anyOpacity, fc.boolean(), (opacity, on) => {
        const out = reduceFlashCap(opacity, on);
        expect(Number.isFinite(out)).toBe(true);
        if (on) {
          expect(out).toBeGreaterThanOrEqual(0);
          expect(out).toBeLessThanOrEqual(FLASH_CAP);
          if (Number.isFinite(opacity) && opacity >= 0 && opacity <= FLASH_CAP) expect(out).toBe(opacity);
        } else {
          expect(out).toBe(Number.isFinite(opacity) ? opacity : 0);
        }
      }),
      { numRuns: 200 },
    );
  });

  it("caps the existing overlays to 4% (kill 8%, hit 50%)", () => {
    expect(FLASH_CAP).toBe(0.04);
    expect(reduceFlashCap(0.08, true)).toBe(0.04);
    expect(reduceFlashCap(0.5, true)).toBe(0.04);
    expect(reduceFlashCap(0.5, false)).toBe(0.5);
  });
});

describe("Reduce_Flashing persistence", () => {
  const mem = (): FlagStorage & { data: Map<string, string> } => {
    const data = new Map<string, string>();
    return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) };
  };
  const throwing: FlagStorage = {
    getItem: () => {
      throw new Error("denied");
    },
    setItem: () => {
      throw new Error("denied");
    },
  };

  it("parses 1/0 and falls back on anything else", () => {
    expect(parseStoredFlag("1", false)).toBe(true);
    expect(parseStoredFlag("0", true)).toBe(false);
    expect(parseStoredFlag(null, true)).toBe(true);
    expect(parseStoredFlag("garbage", false)).toBe(false);
  });

  it("round-trips through storage under the documented key", () => {
    const s = mem();
    writeStoredFlag(s, REDUCE_FLASHING_KEY, true);
    expect(s.data.get("graveyard-shift.reduceFlashing")).toBe("1");
    expect(readStoredFlag(s, REDUCE_FLASHING_KEY, false)).toBe(true);
    writeStoredFlag(s, REDUCE_FLASHING_KEY, false);
    expect(readStoredFlag(s, REDUCE_FLASHING_KEY, true)).toBe(false);
  });

  it("uses the default (e.g. prefers-reduced-motion) when absent, missing, or throwing", () => {
    expect(readStoredFlag(mem(), REDUCE_FLASHING_KEY, true)).toBe(true);
    expect(readStoredFlag(null, REDUCE_FLASHING_KEY, true)).toBe(true);
    expect(readStoredFlag(throwing, REDUCE_FLASHING_KEY, true)).toBe(true);
    expect(readStoredFlag(throwing, REDUCE_FLASHING_KEY, false)).toBe(false);
    expect(() => writeStoredFlag(throwing, REDUCE_FLASHING_KEY, true)).not.toThrow();
  });
  describe("F key toggle (Requirement 50.4)", () => {
    afterEach(() => {
      vi.unstubAllGlobals();
    });
    it("toggling saves each new value to localStorage", () => {
      const s = mem();
      vi.stubGlobal("localStorage", s);
      const before = getReduceFlashing();
      setReduceFlashing(!getReduceFlashing());
      expect(getReduceFlashing()).toBe(!before);
      expect(s.data.get(REDUCE_FLASHING_KEY)).toBe(before ? "0" : "1");
      setReduceFlashing(!getReduceFlashing());
      expect(getReduceFlashing()).toBe(before);
      expect(s.data.get(REDUCE_FLASHING_KEY)).toBe(before ? "1" : "0");
    });
    it("still toggles in memory when the storage throws", () => {
      vi.stubGlobal("localStorage", throwing);
      const before = getReduceFlashing();
      expect(() => setReduceFlashing(!before)).not.toThrow();
      expect(getReduceFlashing()).toBe(!before);
      setReduceFlashing(before);
      expect(getReduceFlashing()).toBe(before);
    });
  });
});
