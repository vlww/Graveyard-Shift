import { describe, expect, it } from "vitest";
import fc from "fast-check";
import {
  HELP_CANVAS_H,
  HELP_CELL,
  HELP_GLYPHS,
  HELP_MAX_WIDTH,
  HELP_MIN_MARGIN,
  HELP_TABLE_PITCH,
  HELP_TABLE_ROWS,
  HELP_TITLE_H,
  HELP_TITLE_PX,
  HELP_TITLE_TEXT,
  HELP_WARNING,
  helpLayout,
  helpWarningVisible,
  rowText,
  rowWidth,
  splitToFit,
  type HelpLayout,
} from "./helpPage";
import type { TextMeasurer } from "./textfit";

/** Press Start 2P has a fixed advance: width = characters × font size. */
function monoMeasurer(): TextMeasurer {
  let px = 0;
  return {
    setFont: (font) => {
      px = Number.parseFloat(font);
    },
    measureWidth: (text) => [...text].length * px,
  };
}

const combos = [
  { warning: false, reduceFlashing: false },
  { warning: false, reduceFlashing: true },
  { warning: true, reduceFlashing: false },
  { warning: true, reduceFlashing: true },
];

/** Vertical extents [top, bottom] of each group, top to bottom. */
function groupExtents(l: HelpLayout): Array<[number, number]> {
  const half = HELP_CELL / 2;
  const r = l.rows;
  const ext: Array<[number, number]> = [];
  if (l.warning) ext.push([l.warning.y - half, l.warning.y + half]);
  ext.push([l.title.y - HELP_TITLE_H / 2, l.title.y + HELP_TITLE_H / 2]);
  ext.push([r[0]!.y - half, r[2]!.y + half]); // controls
  const t0 = l.pointTable.y0 - HELP_TABLE_PITCH / 2;
  ext.push([t0, t0 + HELP_TABLE_ROWS * l.pointTable.rowH]);
  for (let i = 3; i < r.length; i++) ext.push([r[i]!.y - half, r[i]!.y + half]);
  return ext;
}

function check(l: HelpLayout, opts: { warning: boolean; reduceFlashing: boolean }): void {
  const m = monoMeasurer();
  // Rows, in order.
  expect(l.rows.map(rowText)).toEqual([
    "← → MOVE",
    "SPACE FIRE",
    "CLICK ROOM · STEP BACK",
    "DIVING FOES SCORE DOUBLE",
    opts.reduceFlashing ? "F · REDUCE FLASHING: ON" : "F · REDUCE FLASHING: OFF",
    "PRESS ? OR H TO RETURN",
  ]);
  expect(l.warning ? rowText(l.warning) : null).toBe(opts.warning ? HELP_WARNING.text : null);
  // Removed lines.
  const all = [...l.rows, ...(l.warning ? [l.warning] : [])].map(rowText).join("\n");
  expect(all).not.toMatch(/WATCH THE GLASS|A FACE MEANS DANGER|LOSE LIGHT|LOSE GROUND|C CAMERA/);
  // Every row fits 296 px at 10 px.
  for (const row of [...l.rows, ...(l.warning ? [l.warning] : [])]) {
    expect(rowWidth(row, m)).toBeLessThanOrEqual(HELP_MAX_WIDTH);
  }
  // Centered: equal margins within 1 px, at least 14 px each.
  const topMargin = l.top;
  const bottomMargin = HELP_CANVAS_H - l.bottom;
  expect(Math.abs(topMargin - bottomMargin)).toBeLessThanOrEqual(1);
  expect(topMargin).toBeGreaterThanOrEqual(HELP_MIN_MARGIN);
  expect(bottomMargin).toBeGreaterThanOrEqual(HELP_MIN_MARGIN);
  // Even gaps, no overlaps, block edges match.
  const ext = groupExtents(l);
  expect(ext[0]![0]).toBeCloseTo(l.top, 6);
  expect(ext[ext.length - 1]![1]).toBeCloseTo(l.bottom, 6);
  expect(l.gap).toBeGreaterThanOrEqual(9);
  for (let i = 1; i < ext.length; i++) expect(ext[i]![0] - ext[i - 1]![1]).toBeCloseTo(l.gap, 6);
  // Warning above the title.
  if (l.warning) expect(l.warning.y + HELP_CELL / 2).toBeLessThan(l.title.y - HELP_TITLE_H / 2);
  expect(l.title.px).toBe(HELP_TITLE_PX);
}

describe("How to Play layout (Requirement 50)", () => {
  it("lays out every {warning, reduceFlashing} combination centered with even gaps", () => {
    for (const opts of combos) check(helpLayout({ ...opts, measurer: monoMeasurer() }), opts);
  });

  // **Validates: Requirements 50.1, 50.2, 50.5, 50.6, 50.7**
  it("property: centered block, even gaps, rows ≤ 296 px, warning above title", () => {
    fc.assert(
      fc.property(fc.boolean(), fc.boolean(), (warning, reduceFlashing) => {
        const opts = { warning, reduceFlashing };
        check(helpLayout({ ...opts, measurer: monoMeasurer() }), opts);
      }),
      { numRuns: 100 },
    );
  });

  it("matches the design numbers: 12 px gaps without the warning, 9 px with it", () => {
    const a = helpLayout({ warning: false, reduceFlashing: false });
    expect([a.gap, a.top, HELP_CANVAS_H - a.bottom]).toEqual([12, 17, 17]);
    const b = helpLayout({ warning: true, reduceFlashing: false });
    expect([b.gap, b.top, HELP_CANVAS_H - b.bottom]).toEqual([9, 15, 15]);
  });

  it("keeps the title the former 30 px cap scaled by 10/8", () => {
    expect(HELP_TITLE_TEXT).toBe("HOW TO PLAY");
    expect(HELP_TITLE_PX).toBe(Math.floor((30 * 10) / 8));
    expect(HELP_CELL).toBe(10);
  });

  it("draws non-ASCII characters as 7x7 pixel glyphs and keeps text ASCII", () => {
    expect(Object.keys(HELP_GLYPHS).sort()).toEqual(["dot", "left", "right"]);
    for (const mask of Object.values(HELP_GLYPHS)) {
      expect(mask).toHaveLength(7);
      for (const r of mask) expect(r).toMatch(/^[.#]{7}$/);
    }
    for (const opts of combos) {
      const l = helpLayout(opts);
      for (const row of [...l.rows, ...(l.warning ? [l.warning] : [])]) {
        for (const seg of row.segments) if ("text" in seg) expect(seg.text).toMatch(/^[\x20-\x7e]*$/);
      }
    }
  });
});

describe("splitToFit (Requirement 50.6)", () => {
  it("returns a fitting row unchanged", () => {
    const row = { y: 5, segments: [{ text: "SPACE FIRE", color: "#fff" }] };
    expect(splitToFit(row, HELP_MAX_WIDTH, monoMeasurer())).toEqual([row]);
  });

  it("splits a long row at a space into two fitting rows, keeping colors", () => {
    const row = {
      y: 0,
      segments: [
        { text: "WATCH THE GLASS ", color: "#a" },
        { glyph: "dot" as const, color: "#b" },
        { text: " A FACE MEANS DANGER", color: "#a" },
      ],
    };
    const m = monoMeasurer();
    const parts = splitToFit(row, HELP_MAX_WIDTH, m);
    expect(parts).toHaveLength(2);
    for (const p of parts) expect(rowWidth(p, m)).toBeLessThanOrEqual(HELP_MAX_WIDTH);
    expect(parts.map(rowText).join(" ")).toBe(rowText(row));
    // Balanced split: "WATCH THE GLASS ·" / "A FACE MEANS DANGER", colors kept.
    expect(parts.map(rowText)).toEqual(["WATCH THE GLASS ·", "A FACE MEANS DANGER"]);
    expect(parts[0]!.segments).toEqual([
      { text: "WATCH THE GLASS ", color: "#a" },
      { glyph: "dot", color: "#b" },
    ]);
  });
});

describe("Help_Warning (Requirement 49.7, 50.8)", () => {
  it("reads PLAY WITH YOUR KEYBOARD! in ASCII and fits 296 px at 10 px", () => {
    expect(HELP_WARNING.text).toBe("PLAY WITH YOUR KEYBOARD!");
    expect(HELP_WARNING.text).toMatch(/^[\x20-\x7e]*$/);
    expect(HELP_WARNING.text.length * HELP_CELL).toBeLessThanOrEqual(HELP_MAX_WIDTH);
  });

  it("blinks on the render clock", () => {
    expect(helpWarningVisible(0)).toBe(true);
    expect(helpWarningVisible(0.3)).toBe(false);
    expect(helpWarningVisible(0.5)).toBe(true);
    expect(helpWarningVisible(Number.NaN)).toBe(true);
  });
});
