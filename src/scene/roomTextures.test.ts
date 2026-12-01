import { describe, expect, it } from "vitest";
import fc from "fast-check";
import {
  EXIT_GLYPHS,
  FLOOR_ALBEDO_MIN,
  FLOOR_GROUT,
  FLOOR_TILE_DARK,
  FLOOR_TILE_LIGHT,
  applyGrainClamped,
  boxBlur,
  mulberry32,
  rgbBytes,
  windowPaneMask,
} from "./roomTextures";
describe("floor palette (brief §13 dark albedo)", () => {
  it("keeps every floor color channel at or above #20", () => {
    for (const hex of [FLOOR_TILE_LIGHT, FLOOR_TILE_DARK, FLOOR_GROUT]) {
      for (const c of rgbBytes(hex)) expect(c).toBeGreaterThanOrEqual(FLOOR_ALBEDO_MIN);
    }
    expect(FLOOR_TILE_LIGHT).toBe(0x4a4452);
    expect(FLOOR_TILE_DARK).toBe(0x2a2630);
  });
});
describe("applyGrainClamped", () => {
  it("never leaves an RGB channel below the minimum and leaves alpha alone", () => {
    fc.assert(
      fc.property(
        fc.uint8Array({ minLength: 4, maxLength: 64 }).filter((a) => a.length % 4 === 0),
        fc.integer(),
        fc.integer({ min: 0, max: 40 }),
        (bytes, seed, amp) => {
          const data = new Uint8ClampedArray(bytes);
          applyGrainClamped(data, mulberry32(seed), amp, FLOOR_ALBEDO_MIN);
          for (let i = 0; i < data.length; i += 4) {
            for (let c = 0; c < 3; c++) expect(data[i + c]!).toBeGreaterThanOrEqual(FLOOR_ALBEDO_MIN);
            expect(data[i + 3]).toBe(bytes[i + 3]);
          }
        },
      ),
    );
  });
});
describe("mulberry32", () => {
  it("is deterministic and stays in [0, 1)", () => {
    const a = mulberry32(42);
    const b = mulberry32(42);
    for (let i = 0; i < 100; i++) {
      const v = a();
      expect(v).toBe(b());
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });
});
describe("window cookie", () => {
  it("has 2x3 lit panes separated by dark mullions and a dark border", () => {
    const S = 128;
    const m = windowPaneMask(S, 2, 3, 0.62, 6);
    expect(m[0]).toBe(0); // outside the window
    expect(m[(S / 2) * S + S / 2]).toBe(0); // center sits on the vertical mullion
    // Count lit runs across a row through the middle row of panes.
    const row = Math.floor(S / 2);
    let runs = 0;
    for (let x = 1; x < S; x++) if (m[row * S + x] === 1 && m[row * S + x - 1] === 0) runs++;
    expect(runs).toBe(2);
    // ...and down a column through the left panes.
    const col = Math.floor(S * 0.3);
    runs = 0;
    for (let y = 1; y < S; y++) if (m[y * S + col] === 1 && m[(y - 1) * S + col] === 0) runs++;
    expect(runs).toBe(3);
  });
  it("box blur preserves a constant image and stays within [0, 1]", () => {
    const S = 32;
    const flat = new Float32Array(S * S).fill(0.6);
    for (const v of boxBlur(flat, S, S, 2, 3)) expect(v).toBeCloseTo(0.6, 5);
    for (const v of boxBlur(windowPaneMask(S, 2, 3, 0.62, 2), S, S, 2, 3)) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1 + 1e-6);
    }
  });
});
describe("EXIT glyphs", () => {
  it("defines 5x7 glyphs for every letter of EXIT", () => {
    for (const ch of "EXIT") {
      const g = EXIT_GLYPHS[ch]!;
      expect(g).toHaveLength(7);
      for (const r of g) expect(r).toHaveLength(5);
    }
  });
});
