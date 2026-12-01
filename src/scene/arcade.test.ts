import { describe, expect, it } from "vitest";

import { DEAD_MACHINES } from "./arcade";

/** Cabinet footprint (x, z) corners in local space: side panels ±0.34, profile z -0.40..0.37. */
const CORNERS: ReadonlyArray<readonly [number, number]> = [
  [-0.34, -0.4],
  [0.34, -0.4],
  [0.34, 0.37],
  [-0.34, 0.37],
];

function xExtent(x: number, yaw: number): [number, number] {
  let lo = Infinity;
  let hi = -Infinity;
  for (const [cx, cz] of CORNERS) {
    // Rotation about +Y: x' = x cos + z sin.
    const wx = x + cx * Math.cos(yaw) + cz * Math.sin(yaw);
    lo = Math.min(lo, wx);
    hi = Math.max(hi, wx);
  }
  return [lo, hi];
}

describe("dead machine row (brief §4)", () => {
  it("places the four named machines at ±0.95 and ±1.9, KRAKEN right of the hero", () => {
    expect(DEAD_MACHINES.map((m) => m.x)).toEqual([-1.9, -0.95, 0.95, 1.9]);
    expect(new Set(DEAD_MACHINES.map((m) => m.title))).toEqual(new Set(["NEBULA 9", "KRAKEN", "ORBITAL", "DUNGEON"]));
    expect(DEAD_MACHINES.find((m) => m.title === "KRAKEN")!.x).toBe(0.95);
  });

  it("yaws slightly toward the center and offsets z by a few cm", () => {
    for (const m of DEAD_MACHINES) {
      expect(Math.abs(m.yaw)).toBeGreaterThanOrEqual(0.04);
      expect(Math.abs(m.yaw)).toBeLessThanOrEqual(0.15);
      expect(Math.sign(m.yaw)).toBe(-Math.sign(m.x));
      expect(Math.abs(m.z)).toBeLessThanOrEqual(0.12);
    }
  });

  it("gives each machine distinct side-art and marquee colors", () => {
    const sides = DEAD_MACHINES.map((m) => JSON.stringify(m.side));
    const marquees = DEAD_MACHINES.map((m) => JSON.stringify(m.marquee));
    expect(new Set(sides).size).toBe(4);
    expect(new Set(marquees).size).toBe(4);
  });

  it("leaves a gap between neighbouring footprints, hero included", () => {
    const row = [...DEAD_MACHINES.map((m) => ({ x: m.x, yaw: m.yaw })), { x: 0, yaw: 0 }].sort(
      (a, b) => a.x - b.x,
    );
    for (let i = 1; i < row.length; i++) {
      const a = row[i - 1]!;
      const b = row[i]!;
      expect(xExtent(a.x, a.yaw)[1]).toBeLessThan(xExtent(b.x, b.yaw)[0]);
    }
  });
});
