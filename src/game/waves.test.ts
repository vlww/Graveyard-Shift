// Unit tests for formation layout (task 4.4, folded in).
//
// buildFormation returns a 4x8 grid at x = 69 + 26*col, y = 34 + 19*row, with
// kinds by row: rows 2-3 ghost, row 1 bat, row 0 bat on night 1 and skull from
// night 2 on; skull hp = 2, else 1. See design waves.ts and requirement 13.1.

import { describe, it, expect } from "vitest";
import fc from "fast-check";

import {
  buildFormation,
  FORMATION_ROWS,
  FORMATION_COLS,
  homeX,
  homeY,
} from "./waves";
import type { EnemyKind } from "./types";

describe("buildFormation — grid shape and positions", () => {
  it("returns 32 enemies in a 4x8 grid", () => {
    const enemies = buildFormation(1);
    expect(enemies.length).toBe(FORMATION_ROWS * FORMATION_COLS);
    expect(enemies.length).toBe(32);
  });

  it("seeds each enemy at its home slot x = 69 + 26*col, y = 34 + 19*row", () => {
    const enemies = buildFormation(1);
    let i = 0;
    for (let row = 0; row < FORMATION_ROWS; row++) {
      for (let col = 0; col < FORMATION_COLS; col++) {
        const e = enemies[i++];
        expect(e.homeCol).toBe(col);
        expect(e.homeRow).toBe(row);
        expect(e.pos.x).toBe(69 + 26 * col);
        expect(e.pos.y).toBe(34 + 19 * row);
        // Home helpers agree with the inline formula.
        expect(homeX(col)).toBe(69 + 26 * col);
        expect(homeY(row)).toBe(34 + 19 * row);
      }
    }
  });

  it("returns enemies in row-major order (row 0 first, then by column)", () => {
    const enemies = buildFormation(1);
    for (let i = 1; i < enemies.length; i++) {
      const prev = enemies[i - 1];
      const cur = enemies[i];
      const prevKey = prev.homeRow * FORMATION_COLS + prev.homeCol;
      const curKey = cur.homeRow * FORMATION_COLS + cur.homeCol;
      expect(curKey).toBe(prevKey + 1);
    }
  });

  it("all enemies start in 'entering' mode", () => {
    for (const e of buildFormation(3)) {
      expect(e.mode).toBe("entering");
    }
  });
});

describe("buildFormation — kinds by row and night", () => {
  const kindAt = (wave: number, row: number): EnemyKind => {
    const enemies = buildFormation(wave);
    // First enemy in the row (col 0) has the row's kind.
    return enemies[row * FORMATION_COLS].kind;
  };

  it("rows 2 and 3 are ghosts, row 1 is bats, on any night", () => {
    for (const wave of [1, 2, 3, 7]) {
      expect(kindAt(wave, 3)).toBe("ghost");
      expect(kindAt(wave, 2)).toBe("ghost");
      expect(kindAt(wave, 1)).toBe("bat");
    }
  });

  it("row 0 is bats on night 1 and skulls from night 2 on", () => {
    expect(kindAt(1, 0)).toBe("bat");
    expect(kindAt(2, 0)).toBe("skull");
    expect(kindAt(5, 0)).toBe("skull");
  });

  it("every cell in a row shares the row's kind", () => {
    const enemies = buildFormation(2);
    for (let row = 0; row < FORMATION_ROWS; row++) {
      const rowKind = enemies[row * FORMATION_COLS].kind;
      for (let col = 0; col < FORMATION_COLS; col++) {
        expect(enemies[row * FORMATION_COLS + col].kind).toBe(rowKind);
      }
    }
  });
});

describe("buildFormation — hit points", () => {
  it("skulls have hp 2, everything else hp 1", () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 20 }), (wave) => {
        for (const e of buildFormation(wave)) {
          expect(e.hp).toBe(e.kind === "skull" ? 2 : 1);
        }
      }),
      { numRuns: 100 },
    );
  });
});
