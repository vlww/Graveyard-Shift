import { describe, expect, it } from "vitest";
import { HELP_CELL, HELP_GLYPHS, HELP_MAX_WIDTH, HELP_POINT_TABLE, HELP_ROWS, HELP_TITLE, rowCells, rowText } from "./helpPage";

describe("HOW TO PLAY page (Requirement 30.5)", () => {
  it("carries the brief's lines, in order", () => {
    expect(HELP_TITLE.text).toBe("HOW TO PLAY");
    expect(HELP_ROWS.map(rowText)).toEqual([
      "← → MOVE · SPACE FIRE · C CAMERA",
      "DIVING FOES SCORE DOUBLE",
      "WATCH THE GLASS — A FACE MEANS DANGER",
      "LOSE LIGHT, LOSE GROUND",
      "PRESS ? OR H TO RETURN",
    ]);
  });

  it("fits every 8px row inside the 320 px canvas with margins", () => {
    for (const row of HELP_ROWS) expect(rowCells(row) * HELP_CELL).toBeLessThanOrEqual(HELP_MAX_WIDTH);
  });

  it("keeps rows, title, and point table on the 240 px canvas without overlap", () => {
    const tableTop = HELP_POINT_TABLE.y0 - 6;
    const tableBottom = HELP_POINT_TABLE.y0 + 2 * HELP_POINT_TABLE.rowH + 6;
    const ys = HELP_ROWS.map((r) => r.y);
    for (let i = 1; i < ys.length; i++) expect(ys[i]! - ys[i - 1]!).toBeGreaterThanOrEqual(12);
    for (const y of ys) {
      expect(y).toBeGreaterThan(HELP_TITLE.y + HELP_TITLE.maxPx / 2);
      expect(y).toBeLessThan(240 - 10);
      expect(y + 4 <= tableTop || y - 4 >= tableBottom).toBe(true);
    }
  });

  it("draws non-ASCII characters as 7x7 pixel glyphs", () => {
    for (const mask of Object.values(HELP_GLYPHS)) {
      expect(mask).toHaveLength(7);
      for (const r of mask) expect(r).toMatch(/^[.#]{7}$/);
    }
    for (const row of HELP_ROWS) {
      for (const seg of row.segments) if ("text" in seg) expect(seg.text).toMatch(/^[\x20-\x7e]*$/);
    }
  });
});
