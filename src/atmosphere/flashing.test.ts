import { describe, expect, it } from "vitest";
import fc from "fast-check";

import { BROWNOUT_TIME, DIP_TIME } from "../game/power";
import { REDUCE_FLASHING } from "./config";
import {
  displayPower,
  gentleExitLevel,
  gentleHaunt,
  glitchStatic,
  glitchTear,
  marqueeLevel,
  smoothDip,
} from "./flashing";

const anyNum = fc.oneof(fc.double(), fc.constantFrom(Number.NaN, Infinity, -Infinity, 0, 1));
const lives = fc.integer({ min: -1, max: 4 });

describe("displayPower", () => {
  it("off: returns the sim power unchanged (original look)", () => {
    fc.assert(
      fc.property(fc.double({ min: 0, max: 1, noNaN: true }), anyNum, anyNum, lives, (p, b, d, l) => {
        expect(displayPower(p, b, d, l, false)).toBe(p);
      }),
      { numRuns: 200 },
    );
  });

  it("any input: finite and in [0, 1]; on: never below 1 - dipDepth", () => {
    fc.assert(
      fc.property(anyNum, anyNum, anyNum, lives, fc.boolean(), (p, b, d, l, on) => {
        const out = displayPower(p, b, d, l, on);
        expect(Number.isFinite(out)).toBe(true);
        expect(out).toBeGreaterThanOrEqual(on ? 1 - REDUCE_FLASHING.dipDepth - 1e-12 : 0);
        expect(out).toBeLessThanOrEqual(1);
      }),
      { numRuns: 300 },
    );
  });

  it("on: ignores the sim's random flicker power", () => {
    fc.assert(
      fc.property(
        fc.double({ min: 0, max: 1, noNaN: true }),
        fc.double({ min: 0, max: 1, noNaN: true }),
        fc.double({ min: 0, max: BROWNOUT_TIME, noNaN: true }),
        (p1, p2, b) => {
          expect(displayPower(p1, b, 0, 3, true)).toBe(displayPower(p2, b, 0, 3, true));
        },
      ),
    );
  });

  it("on: the hit is one dip, falling then rising, recovered by 0.5 s", () => {
    // Sample the brownout timer as the sim counts it down at 60 Hz.
    const vals: number[] = [];
    for (let e = 0; e < BROWNOUT_TIME; e += 1 / 60) vals.push(displayPower(0.2, BROWNOUT_TIME - e, 0, 3, true));
    const minIdx = vals.indexOf(Math.min(...vals));
    for (let i = 1; i <= minIdx; i++) expect(vals[i]!).toBeLessThanOrEqual(vals[i - 1]!);
    for (let i = minIdx + 1; i < vals.length; i++) expect(vals[i]!).toBeGreaterThanOrEqual(vals[i - 1]!);
    expect(Math.min(...vals)).toBeCloseTo(1 - REDUCE_FLASHING.dipDepth, 2);
    expect(displayPower(0.2, BROWNOUT_TIME - REDUCE_FLASHING.dipSeconds, 0, 3, true)).toBe(1);
    expect(displayPower(0.2, 0, 0, 3, true)).toBe(1);
  });

  it("on: last-life self-brownout is a shallow dip; ignored with more lives", () => {
    const mid = displayPower(0.15, 0, DIP_TIME / 2, 1, true);
    expect(mid).toBeCloseTo(1 - REDUCE_FLASHING.selfDipDepth, 6);
    expect(displayPower(0.15, 0, DIP_TIME / 2, 2, true)).toBe(1);
  });
});

describe("smoothDip", () => {
  it("is monotone down on the first half and up on the second, within [1 - depth, 1]", () => {
    fc.assert(
      fc.property(
        fc.double({ min: 0.01, max: 5, noNaN: true }),
        fc.double({ min: 0, max: 1, noNaN: true }),
        fc.double({ min: 0, max: 1, noNaN: true }),
        fc.double({ min: 0, max: 1, noNaN: true }),
        (dur, depth, u1, u2) => {
          const [a, b] = u1 <= u2 ? [u1, u2] : [u2, u1];
          const va = smoothDip(a * dur, dur, depth);
          const vb = smoothDip(b * dur, dur, depth);
          for (const v of [va, vb]) {
            expect(v).toBeGreaterThanOrEqual(1 - depth - 1e-12);
            expect(v).toBeLessThanOrEqual(1);
          }
          if (b <= 0.5) expect(vb).toBeLessThanOrEqual(va + 1e-12);
          if (a >= 0.5 && b < 1) expect(vb).toBeGreaterThanOrEqual(va - 1e-12);
        },
      ),
      { numRuns: 300 },
    );
  });

  it("is 1 outside the dip and for bad input", () => {
    expect(smoothDip(-0.1, 0.5, 0.5)).toBe(1);
    expect(smoothDip(0.5, 0.5, 0.5)).toBe(1);
    expect(smoothDip(Number.NaN, 0.5, 0.5)).toBe(1);
    expect(smoothDip(0.1, 0, 0.5)).toBe(1);
  });
});

describe("glitch, marquee, EXIT, haunt mappings", () => {
  it("off is identity (clamped); on removes tearing and caps static", () => {
    fc.assert(
      fc.property(anyNum, (g) => {
        const t0 = glitchTear(g, false);
        const s0 = glitchStatic(g, false);
        expect(t0).toBe(s0);
        expect(t0).toBeGreaterThanOrEqual(0);
        expect(t0).toBeLessThanOrEqual(1);
        expect(glitchTear(g, true)).toBe(0);
        const s1 = glitchStatic(g, true);
        expect(s1).toBeGreaterThanOrEqual(0);
        expect(s1).toBeLessThanOrEqual(REDUCE_FLASHING.staticCap);
      }),
      { numRuns: 200 },
    );
  });

  it("marquee: off identity, on keeps the level near full; always in [0, 1]", () => {
    fc.assert(
      fc.property(anyNum, (f) => {
        const on = marqueeLevel(f, true);
        expect(on).toBeGreaterThanOrEqual(1 - REDUCE_FLASHING.marqueeDepth);
        expect(on).toBeLessThanOrEqual(1);
        const off = marqueeLevel(f, false);
        expect(off).toBeGreaterThanOrEqual(0);
        expect(off).toBeLessThanOrEqual(1);
        if (Number.isFinite(f) && f >= 0 && f <= 1) expect(off).toBe(f);
      }),
      { numRuns: 200 },
    );
  });

  it("envelopes stay finite when 2π·t would overflow (t, duration near MAX_VALUE)", () => {
    const t = 1e308;
    const d = Number.MAX_VALUE;
    const e = gentleExitLevel(t, d, false);
    expect(Number.isFinite(e)).toBe(true);
    expect(e).toBeGreaterThanOrEqual(1 - REDUCE_FLASHING.exitDipDepth - 1e-12);
    expect(e).toBeLessThanOrEqual(1);
    const h = gentleHaunt(t, d, 1);
    expect(Number.isFinite(h)).toBe(true);
    expect(h).toBeGreaterThan(0);
  });

  it("EXIT and haunt envelopes stay finite and in range", () => {
    fc.assert(
      fc.property(anyNum, anyNum, fc.boolean(), anyNum, (t, d, hold, level) => {
        const e = gentleExitLevel(t, d, hold);
        expect(e).toBeGreaterThanOrEqual(1 - REDUCE_FLASHING.exitDipDepth - 1e-12);
        expect(e).toBeLessThanOrEqual(1);
        const h = gentleHaunt(t, d, level);
        expect(Number.isFinite(h)).toBe(true);
        expect(h).toBeGreaterThanOrEqual(0);
        expect(h).toBeLessThanOrEqual(1);
      }),
      { numRuns: 200 },
    );
  });
});
