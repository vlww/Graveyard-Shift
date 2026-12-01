// Tests for the red hit-flash decay (brief §8 "the game image flashes red").
import { describe, it, expect } from "vitest";
import fc from "fast-check";
import {
  HIT_FLASH_MAX_ALPHA,
  HIT_FLASH_SECONDS,
  decayHitFlash,
  hitFlashAlpha,
} from "./hitFlash";

describe("decayHitFlash", () => {
  it("fades a full flash to 0 over HIT_FLASH_SECONDS at 60 fps", () => {
    let i = 1;
    let frames = 0;
    while (i > 0 && frames < 1000) {
      i = decayHitFlash(i, 1 / 60);
      frames++;
    }
    expect(frames / 60).toBeCloseTo(HIT_FLASH_SECONDS, 1);
    expect(HIT_FLASH_SECONDS).toBeGreaterThanOrEqual(0.25);
    expect(HIT_FLASH_SECONDS).toBeLessThanOrEqual(0.35);
  });

  it("is still strong ~100 ms after the hit", () => {
    expect(decayHitFlash(1, 0.1)).toBeCloseTo(1 - 0.1 / HIT_FLASH_SECONDS);
  });

  it("holds on a zero, negative or non-finite dt and caps large gaps", () => {
    expect(decayHitFlash(0.8, 0)).toBe(0.8);
    expect(decayHitFlash(0.8, -5)).toBe(0.8);
    expect(decayHitFlash(0.8, NaN)).toBe(0.8);
    expect(decayHitFlash(1, 10)).toBeCloseTo(decayHitFlash(1, 0.1));
  });

  it("stays in [0, 1] and never increases", () => {
    const anyNum = fc.oneof(fc.double(), fc.constant(NaN), fc.constant(-Infinity));
    fc.assert(
      fc.property(fc.double({ min: 0, max: 1, noNaN: true }), anyNum, (i, dt) => {
        const n = decayHitFlash(i, dt);
        expect(n).toBeGreaterThanOrEqual(0);
        expect(n).toBeLessThanOrEqual(i);
      }),
    );
  });
});

describe("hitFlashAlpha", () => {
  it("maps intensity to [0, max alpha]", () => {
    expect(hitFlashAlpha(0)).toBe(0);
    expect(hitFlashAlpha(1)).toBe(HIT_FLASH_MAX_ALPHA);
    expect(hitFlashAlpha(5)).toBe(HIT_FLASH_MAX_ALPHA);
    expect(hitFlashAlpha(NaN)).toBe(0);
  });
});
