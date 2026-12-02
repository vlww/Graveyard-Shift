import { describe, expect, it } from "vitest";
import fc from "fast-check";

import { TENDRIL_REACH, TENDRIL_SHADER } from "./config";
import { heroSeedWeight, lightShyAttenuation, smoothstep, tendrilReach, tendrilSeeds, type ShyLight } from "./tendrilMath";

const anyNumber = fc.oneof(
  fc.double(),
  fc.double({ min: -2, max: 2, noNaN: true }),
  fc.constantFrom(Number.NaN, Infinity, -Infinity, 0, 1, -0),
);
const unit = fc.double({ min: 0, max: 1, noNaN: true });
const coord = fc.double({ min: -20, max: 20, noNaN: true });

/** The hero's screen spot (approximate), for the example tests. */
const SPOT: ShyLight = { px: 0, py: 1.33, pz: 0.2, dx: 0, dy: -1.6, dz: 2.0, intensity: 1 };

describe("tendrilReach", () => {
  // Requirement 32.3: reach = Display_Creep x maxReach.
  // **Validates: Requirements 32.3**
  it("reach is finite and in [0, maxReach] for any creep", () => {
    fc.assert(
      fc.property(anyNumber, fc.constantFrom(TENDRIL_REACH.wall, TENDRIL_REACH.floor), (c, max) => {
        const r = tendrilReach(c, max);
        expect(Number.isFinite(r)).toBe(true);
        expect(r).toBeGreaterThanOrEqual(0);
        expect(r).toBeLessThanOrEqual(max);
      }),
      { numRuns: 200 },
    );
  });

  // **Validates: Requirements 32.3, 32.5**
  it("reach is monotone non-decreasing in creep", () => {
    fc.assert(
      fc.property(unit, unit, fc.double({ min: 0, max: 10, noNaN: true }), (a, b, max) => {
        const [lo, hi] = a <= b ? [a, b] : [b, a];
        expect(tendrilReach(lo, max)).toBeLessThanOrEqual(tendrilReach(hi, max));
      }),
      { numRuns: 200 },
    );
  });

  it("examples: 0 at creep 0, full at creep 1, 0 for bad max", () => {
    expect(tendrilReach(0, 3.5)).toBe(0);
    expect(tendrilReach(1, 3.5)).toBe(3.5);
    expect(tendrilReach(0.5, 2.2)).toBeCloseTo(1.1);
    expect(tendrilReach(2, 2.2)).toBe(2.2);
    expect(tendrilReach(0.5, Number.NaN)).toBe(0);
    expect(tendrilReach(0.5, -1)).toBe(0);
  });
});

describe("lightShyAttenuation", () => {
  // Requirement 32.6/32.7: the light-shy factor is a finite share in [0, 1].
  // **Validates: Requirements 32.6, 32.7**
  it("is finite and in [0, 1] for any point, light and lastLife", () => {
    const light = fc.record({
      px: anyNumber,
      py: anyNumber,
      pz: anyNumber,
      dx: anyNumber,
      dy: anyNumber,
      dz: anyNumber,
      intensity: anyNumber,
    });
    fc.assert(
      fc.property(anyNumber, anyNumber, anyNumber, light, anyNumber, (x, y, z, l, last) => {
        const a = lightShyAttenuation(x, y, z, l, last);
        expect(Number.isFinite(a)).toBe(true);
        expect(a).toBeGreaterThanOrEqual(0);
        expect(a).toBeLessThanOrEqual(1);
      }),
      { numRuns: 300 },
    );
  });

  // **Validates: Requirements 32.6**
  it("a brighter screen never leaves more of the mask, and lastLife = 1 lifts the rule", () => {
    fc.assert(
      fc.property(coord, coord, unit, unit, (x, z, i1, i2) => {
        const [lo, hi] = i1 <= i2 ? [i1, i2] : [i2, i1];
        const dim = lightShyAttenuation(x, 0, z, { ...SPOT, intensity: lo * 3 }, 0);
        const bright = lightShyAttenuation(x, 0, z, { ...SPOT, intensity: hi * 3 }, 0);
        expect(bright).toBeLessThanOrEqual(dim + 1e-12);
        expect(lightShyAttenuation(x, 0, z, { ...SPOT, intensity: hi * 3 }, 1)).toBe(1);
      }),
      { numRuns: 200 },
    );
  });

  it("clears the bright floor pool in front of the hero, not the dark floor behind it", () => {
    // Pool center: the spot's aim point on the floor (~1.86 m out).
    expect(lightShyAttenuation(0, 0, 1.8, SPOT, 0)).toBeLessThan(0.05);
    expect(lightShyAttenuation(0, 0, 1.8, SPOT, 1)).toBe(1);
    expect(lightShyAttenuation(0, 0, -1.0, SPOT, 0)).toBe(1);
    expect(lightShyAttenuation(-2.5, 0, -1.2, SPOT, 0)).toBe(1);
    // Screen off: nothing to shy from.
    expect(lightShyAttenuation(0, 0, 1.8, { ...SPOT, intensity: 0 }, 0)).toBe(1);
  });
});

describe("tendrilSeeds", () => {
  const dead = [
    { x: -1.9, z: 0.07 },
    { x: -0.95, z: 0.02 },
    { x: 0.95, z: 0.04 },
    { x: 1.9, z: 0.09 },
  ];

  it("wall: both wall ends, both back corners and one seed behind each dead machine", () => {
    const s = tendrilSeeds("wall", dead, -1.25);
    expect(s).toHaveLength(8);
    expect(s.filter((p) => Math.abs(p.u) === TENDRIL_SHADER.wallEndX)).toHaveLength(2);
    expect(s.filter((p) => Math.abs(p.u) === TENDRIL_SHADER.cornerX && p.v === 0)).toHaveLength(2);
    for (const m of dead) expect(s.some((p) => p.u === m.x && p.v === TENDRIL_SHADER.deadWallY)).toBe(true);
  });

  it("floor: both back corners on the wall line and one seed behind each dead machine", () => {
    const s = tendrilSeeds("floor", dead, -1.25);
    expect(s).toHaveLength(6);
    expect(s.filter((p) => p.v === -1.25)).toHaveLength(2);
    for (const m of dead) {
      const seed = s.find((p) => p.u === m.x);
      expect(seed).toBeDefined();
      expect(seed!.v).toBeLessThan(m.z - 0.2); // under the back half of the cabinet
      expect(seed!.v).toBeGreaterThanOrEqual(-1.25); // not inside the wall
    }
  });

  // **Validates: Requirements 32.2, 32.7**
  it("seeds are always finite with positive weights", () => {
    const spot = fc.record({ x: anyNumber, z: anyNumber });
    fc.assert(
      fc.property(fc.constantFrom("wall" as const, "floor" as const), fc.array(spot, { maxLength: 6 }), coord, (surf, ms, wz) => {
        for (const p of tendrilSeeds(surf, ms, wz)) {
          expect(Number.isFinite(p.u) && Number.isFinite(p.v)).toBe(true);
          expect(p.weight).toBeGreaterThan(0);
        }
      }),
      { numRuns: 100 },
    );
  });
});

describe("heroSeedWeight", () => {
  // **Validates: Requirements 32.3, 32.6**
  it("is 0 before the last life, the full weight on it, and always finite in range", () => {
    expect(heroSeedWeight(0)).toBe(0);
    expect(heroSeedWeight(1)).toBe(TENDRIL_SHADER.heroFloorWeight);
    fc.assert(
      fc.property(anyNumber, (l) => {
        const w = heroSeedWeight(l);
        expect(Number.isFinite(w)).toBe(true);
        expect(w).toBeGreaterThanOrEqual(0);
        expect(w).toBeLessThanOrEqual(TENDRIL_SHADER.heroFloorWeight);
      }),
      { numRuns: 100 },
    );
  });
});

describe("smoothstep", () => {
  it("matches GLSL at the edges", () => {
    expect(smoothstep(0, 1, -1)).toBe(0);
    expect(smoothstep(0, 1, 2)).toBe(1);
    expect(smoothstep(0, 1, 0.5)).toBe(0.5);
    expect(smoothstep(0, 1, Number.NaN)).toBe(0);
  });
});
