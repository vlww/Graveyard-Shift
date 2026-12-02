// Tests for the toned-down warm kill flash (Requirement 24.1, 24.2).
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import {
  KILL_FLASH_DURATION,
  KILL_FLASH_MAX_ALPHA,
  decayKillFlash,
  killFlashAlpha,
  pokeKillFlash,
} from "./killFlash";

const anyNumber = fc.oneof(
  fc.double({ noNaN: false }),
  fc.constantFrom(Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY),
);

describe("killFlash", () => {
  it("pokes to full level and caps the overlay at 8%", () => {
    expect(pokeKillFlash(0)).toBe(1);
    expect(pokeKillFlash(0.4)).toBe(1);
    expect(killFlashAlpha(1)).toBeCloseTo(0.08);
    expect(killFlashAlpha(5)).toBeCloseTo(0.08);
    expect(killFlashAlpha(Number.NaN)).toBe(0);
    expect(killFlashAlpha(-1)).toBe(0);
  });

  it("fades a full flash to 0 within 0.15 s at 60 fps", () => {
    let l = pokeKillFlash(0);
    let t = 0;
    while (l > 0 && t < 1) {
      l = decayKillFlash(l, 1 / 60);
      t += 1 / 60;
    }
    expect(l).toBe(0);
    expect(t).toBeLessThanOrEqual(KILL_FLASH_DURATION + 1 / 60 + 1e-9);
    expect(decayKillFlash(0.5, -1)).toBe(0.5);
  });

  // Feature: graveyard-shift, Property 9: Kill-flash overlay bound
  // **Validates: Requirements 24.1, 24.2**
  it("Property 9: overlay alpha stays in [0, 0.08], is finite, and is 0 after 0.15 s", () => {
    fc.assert(
      fc.property(
        anyNumber,
        fc.array(fc.oneof(fc.double({ min: 0, max: 0.1, noNaN: true }), anyNumber), { maxLength: 30 }),
        fc.array(fc.double({ min: 1e-4, max: 0.1, noNaN: true }), { minLength: 1, maxLength: 40 }),
        (start, noisyDts, dts) => {
          // Any level reached by arbitrary (even garbage) input stays bounded.
          let l = start;
          for (const d of noisyDts) {
            l = decayKillFlash(l, d);
            const a = killFlashAlpha(l);
            expect(Number.isFinite(a)).toBe(true);
            expect(a).toBeGreaterThanOrEqual(0);
            expect(a).toBeLessThanOrEqual(KILL_FLASH_MAX_ALPHA);
          }
          // After a poke, once 0.15 s of positive frame time has passed, it is 0.
          l = pokeKillFlash(l);
          let elapsed = 0;
          for (const d of dts) {
            l = decayKillFlash(l, d);
            elapsed += d;
            const a = killFlashAlpha(l);
            expect(a).toBeGreaterThanOrEqual(0);
            expect(a).toBeLessThanOrEqual(KILL_FLASH_MAX_ALPHA);
            if (elapsed >= KILL_FLASH_DURATION + 1e-9) expect(a).toBe(0);
          }
        },
      ),
      { numRuns: 300 },
    );
  });
});
