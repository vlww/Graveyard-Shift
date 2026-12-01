// Unit tests for scoring rules (task 3.4, folded in).
//
// pointsFor: ghost 100, bat 150, skull 300; a diving enemy scores double.
// waveClearBonus(wave) = 500 * wave. See design "Collision, scoring, lives".

import { describe, it, expect } from "vitest";
import fc from "fast-check";

import { pointsFor, waveClearBonus } from "./scoring";
import type { Enemy, EnemyKind } from "./types";

/** Minimal enemy of a given kind for scoring purposes. */
function enemyOf(kind: EnemyKind): Enemy {
  return {
    kind,
    hp: kind === "skull" ? 2 : 1,
    pos: { x: 0, y: 0 },
    homeCol: 0,
    homeRow: 0,
    mode: "formation",
    flashT: 0,
    fireT: 0,
    pathT: 1,
    zigzag: 0,
  };
}

describe("pointsFor", () => {
  const base: Record<EnemyKind, number> = { ghost: 100, bat: 150, skull: 300 };

  it("base values are ghost 100, bat 150, skull 300", () => {
    expect(pointsFor(enemyOf("ghost"), false)).toBe(100);
    expect(pointsFor(enemyOf("bat"), false)).toBe(150);
    expect(pointsFor(enemyOf("skull"), false)).toBe(300);
  });

  it("diving doubles each base value", () => {
    expect(pointsFor(enemyOf("ghost"), true)).toBe(200);
    expect(pointsFor(enemyOf("bat"), true)).toBe(300);
    expect(pointsFor(enemyOf("skull"), true)).toBe(600);
  });

  it("diving is exactly 2x the non-diving value for any kind", () => {
    (["ghost", "bat", "skull"] as EnemyKind[]).forEach((kind) => {
      expect(pointsFor(enemyOf(kind), true)).toBe(2 * base[kind]);
    });
  });
});

describe("waveClearBonus", () => {
  it("is 500 * wave", () => {
    expect(waveClearBonus(1)).toBe(500);
    expect(waveClearBonus(2)).toBe(1000);
    expect(waveClearBonus(5)).toBe(2500);
  });

  it("scales linearly with wave for all positive waves", () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 10000 }), (wave) => {
        expect(waveClearBonus(wave)).toBe(500 * wave);
      }),
      { numRuns: 200 },
    );
  });
});
