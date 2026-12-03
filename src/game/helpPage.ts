// HOW TO PLAY page layout (polish brief 3 §5, Requirement 50; supersedes 30.5).
//
// PURE data and math: no DOM, no Three.js. render2d.ts draws this layout on the
// 320x240 game canvas while `state.help` is true, so the page goes through the
// full CRT shader and lights the room like the game image does.
//
// Body rows are 10 px Press Start 2P. That face is monospaced at one cell per
// character, so a row's width is `cells * 10`. Glyphs the Google Fonts subset
// does not carry (the arrows, the middle dot) are `glyph` cells drawn as pixel
// art in the same cell, so no character ever falls back to another font.
//
// The page is one block centered vertically: groups top to bottom are
// [warning], title, controls (3 rows), point table (3 rows), diving line,
// flash line, return line, separated by one equal gap.
import type { TextMeasurer } from "./textfit";

/** Pixel-art glyphs drawn by the renderer in one body cell. */
export type HelpGlyph = "left" | "right" | "dot";
export type HelpSegment =
  | { readonly text: string; readonly color: string }
  | { readonly glyph: HelpGlyph; readonly color: string };
export interface HelpRow {
  /** Vertical center on the 320x240 canvas, px. */
  readonly y: number;
  readonly segments: readonly HelpSegment[];
}

/** Canvas size the page is laid out on. */
export const HELP_CANVAS_H = 240;
/** One Press Start 2P cell at the help body size (was 8). */
export const HELP_CELL = 10;
/** Widest a row may be: 320 px less a 12 px margin each side (CRT corners). */
export const HELP_MAX_WIDTH = 296;
/** Creepster title size: the former 30 px cap scaled by 10/8, fitted to HELP_MAX_WIDTH. */
export const HELP_TITLE_PX = 37;
/** Height the title occupies in the block (Creepster cap height at 37 px). */
export const HELP_TITLE_H = 30;
/** Smallest top and bottom margin, px, clear of the CRT corners. */
export const HELP_MIN_MARGIN = 14;
/** Largest gap between groups, px. */
export const HELP_MAX_GAP = 12;
/** Row pitch inside the controls group and inside a split row. */
export const HELP_ROW_PITCH = 14;
/** Row pitch of the point table (sprites + "= nnn PTS"). */
export const HELP_TABLE_PITCH = 16;
/** Point-table rows: ghost 100, bat 150, skull 300. */
export const HELP_TABLE_ROWS = 3;
/** Body font family as spliced into a CSS font shorthand. */
export const HELP_FONT_FAMILY = '"Press Start 2P", monospace';

export const HELP_TITLE_TEXT = "HOW TO PLAY";

/**
 * Help_Warning (polish brief 3 §4, Requirement 49.7 / 50.7): when help was
 * opened by clicks on the painted controls, a blinking red line sits above the
 * title. It blinks `blinkHz` times per second from the render clock (the sim
 * is paused). 24 cells: 240 px at 10 px, inside the 296 px limit.
 */
export const HELP_WARNING = {
  text: "PLAY WITH YOUR KEYBOARD!",
  color: "#ff2a2a",
  blinkHz: 2,
} as const;

/** True while the warning is in the visible half of its blink at render clock `clock` (s). */
export function helpWarningVisible(clock: number): boolean {
  if (!Number.isFinite(clock)) return true;
  return Math.floor(clock * HELP_WARNING.blinkHz * 2) % 2 === 0;
}

const KEY = "#ffb020"; // amber, like the help button
const TEXT = "#e8e2f4";
const SOFT = "#c8b8e0";
const MINT = "#9effc9";

// Shared glyph segments (the renderer caches one raster per segment object).
const G_LEFT: HelpSegment = { glyph: "left", color: KEY };
const G_RIGHT: HelpSegment = { glyph: "right", color: KEY };
const G_DOT: HelpSegment = { glyph: "dot", color: SOFT };

type Segs = readonly HelpSegment[];

const CONTROL_ROWS: readonly Segs[] = [
  // ← → MOVE
  [G_LEFT, { text: " ", color: TEXT }, G_RIGHT, { text: " MOVE", color: TEXT }],
  // SPACE FIRE
  [{ text: "SPACE", color: KEY }, { text: " FIRE", color: TEXT }],
  // CLICK ROOM · STEP BACK
  [{ text: "CLICK ROOM", color: KEY }, { text: " ", color: TEXT }, G_DOT, { text: " STEP BACK", color: TEXT }],
];
const DIVING_ROW: Segs = [{ text: "DIVING FOES SCORE DOUBLE", color: SOFT }];
const FLASH_ON: Segs = [
  { text: "F", color: KEY },
  { text: " ", color: TEXT },
  G_DOT,
  { text: " REDUCE FLASHING: ", color: TEXT },
  { text: "ON", color: MINT },
];
const FLASH_OFF: Segs = [
  { text: "F", color: KEY },
  { text: " ", color: TEXT },
  G_DOT,
  { text: " REDUCE FLASHING: ", color: TEXT },
  { text: "OFF", color: SOFT },
];
const RETURN_ROW: Segs = [
  { text: "PRESS ", color: TEXT },
  { text: "?", color: KEY },
  { text: " OR ", color: TEXT },
  { text: "H", color: KEY },
  { text: " TO RETURN", color: TEXT },
];
const WARNING_ROW: Segs = [{ text: HELP_WARNING.text, color: HELP_WARNING.color }];

export interface HelpLayout {
  /** "PLAY WITH YOUR KEYBOARD!" (red), blinking; null when not opened by the deterrent. */
  readonly warning: HelpRow | null;
  /** Title center and Creepster size cap. */
  readonly title: { readonly y: number; readonly px: number };
  /** Controls, diving, flash, and return rows, top to bottom (split rows included). */
  readonly rows: readonly HelpRow[];
  /** Point table: first row center and pitch (HELP_TABLE_ROWS rows). */
  readonly pointTable: { readonly y0: number; readonly rowH: number };
  /** Block top and bottom edge (px) and the gap between groups. */
  readonly top: number;
  readonly bottom: number;
  readonly gap: number;
}

export interface HelpLayoutOptions {
  readonly warning: boolean;
  readonly reduceFlashing: boolean;
  /**
   * Width oracle for body rows. Defaults to Press Start 2P's fixed advance
   * (one HELP_CELL per character or glyph).
   */
  readonly measurer?: TextMeasurer;
}

/** Number of body cells a row occupies. */
export function rowCells(row: { readonly segments: Segs }): number {
  let n = 0;
  for (const seg of row.segments) n += "text" in seg ? seg.text.length : 1;
  return n;
}

const GLYPH_CHARS: Record<HelpGlyph, string> = { left: "←", right: "→", dot: "·" };

/** The row's plain text, with each glyph as its Unicode character (for tests and a11y). */
export function rowText(row: { readonly segments: Segs }): string {
  let s = "";
  for (const seg of row.segments) s += "text" in seg ? seg.text : GLYPH_CHARS[seg.glyph];
  return s;
}

const BODY_FONT = `${HELP_CELL}px ${HELP_FONT_FAMILY}`;

/** Width of a row's segments at the body size, px. */
export function rowWidth(row: { readonly segments: Segs }, measurer?: TextMeasurer): number {
  if (!measurer) return rowCells(row) * HELP_CELL;
  measurer.setFont(BODY_FONT);
  return measurer.measureWidth(rowText(row));
}

/** Rebuild segments from a flat cell list, merging runs of same-color text. */
function joinCells(cells: readonly HelpSegment[]): HelpSegment[] {
  const out: HelpSegment[] = [];
  for (const c of cells) {
    const last = out[out.length - 1];
    if ("text" in c && last && "text" in last && last.color === c.color) {
      out[out.length - 1] = { text: last.text + c.text, color: c.color };
    } else {
      out.push(c);
    }
  }
  return out;
}

/** Split a row into one-cell segments (each char or glyph). */
function toCells(segs: Segs): HelpSegment[] {
  const cells: HelpSegment[] = [];
  for (const seg of segs) {
    if ("text" in seg) for (const ch of seg.text) cells.push({ text: ch, color: seg.color });
    else cells.push(seg);
  }
  return cells;
}

/**
 * Return `row` unchanged when it fits `maxWidth`; otherwise split it at a space
 * into two rows (the space is dropped), choosing the space that best balances
 * the halves among those where both halves fit. Falls back to the last space
 * whose first half fits. The returned rows keep `row.y`; the layout assigns
 * their final positions.
 */
export function splitToFit(row: HelpRow, maxWidth: number, measurer?: TextMeasurer): HelpRow[] {
  if (rowWidth(row, measurer) <= maxWidth) return [row];
  const cells = toCells(row.segments);
  let best = -1;
  let bestScore = Infinity;
  let fallback = -1;
  for (let i = 1; i < cells.length - 1; i++) {
    const c = cells[i]!;
    if (!("text" in c) || c.text !== " ") continue;
    const a = { segments: joinCells(cells.slice(0, i)) };
    const b = { segments: joinCells(cells.slice(i + 1)) };
    const wa = rowWidth(a, measurer);
    const wb = rowWidth(b, measurer);
    if (wa <= maxWidth) fallback = i;
    if (wa <= maxWidth && wb <= maxWidth) {
      const score = Math.abs(wa - wb);
      if (score < bestScore) {
        bestScore = score;
        best = i;
      }
    }
  }
  const at = best >= 0 ? best : fallback;
  if (at < 0) return [row];
  return [
    { y: row.y, segments: joinCells(cells.slice(0, at)) },
    { y: row.y, segments: joinCells(cells.slice(at + 1)) },
  ];
}

type Group =
  | { kind: "warning"; rows: Segs[] }
  | { kind: "title" }
  | { kind: "rows"; rows: Segs[] }
  | { kind: "table" };

function fitRows(segs: Segs, measurer?: TextMeasurer): Segs[] {
  return splitToFit({ y: 0, segments: segs }, HELP_MAX_WIDTH, measurer).map((r) => r.segments);
}

function groupHeight(g: Group): number {
  switch (g.kind) {
    case "title":
      return HELP_TITLE_H;
    case "table":
      return HELP_TABLE_ROWS * HELP_TABLE_PITCH;
    default:
      return HELP_CELL + (g.rows.length - 1) * HELP_ROW_PITCH;
  }
}

/**
 * Lay out the page as one block centered vertically on the 240 px canvas, with
 * one equal gap between groups:
 * `gap = min(HELP_MAX_GAP, floor((240 − 2·HELP_MIN_MARGIN − content) / gaps))`,
 * `top = round((240 − height) / 2)`.
 */
export function helpLayout(opts: HelpLayoutOptions): HelpLayout {
  const m = opts.measurer;
  const groups: Group[] = [];
  if (opts.warning) groups.push({ kind: "warning", rows: fitRows(WARNING_ROW, m) });
  groups.push({ kind: "title" });
  const controls: Segs[] = [];
  for (const r of CONTROL_ROWS) controls.push(...fitRows(r, m));
  groups.push({ kind: "rows", rows: controls });
  groups.push({ kind: "table" });
  groups.push({ kind: "rows", rows: fitRows(DIVING_ROW, m) });
  groups.push({ kind: "rows", rows: fitRows(opts.reduceFlashing ? FLASH_ON : FLASH_OFF, m) });
  groups.push({ kind: "rows", rows: fitRows(RETURN_ROW, m) });

  let content = 0;
  for (const g of groups) content += groupHeight(g);
  const gaps = groups.length - 1;
  const gap = Math.max(0, Math.min(HELP_MAX_GAP, Math.floor((HELP_CANVAS_H - 2 * HELP_MIN_MARGIN - content) / gaps)));
  const height = content + gap * gaps;
  const top = Math.round((HELP_CANVAS_H - height) / 2);

  let warning: HelpRow | null = null;
  let title = { y: 0, px: HELP_TITLE_PX };
  let pointTable = { y0: 0, rowH: HELP_TABLE_PITCH };
  const rows: HelpRow[] = [];
  let y = top;
  for (const g of groups) {
    const h = groupHeight(g);
    if (g.kind === "title") {
      title = { y: y + h / 2, px: HELP_TITLE_PX };
    } else if (g.kind === "table") {
      pointTable = { y0: y + HELP_TABLE_PITCH / 2, rowH: HELP_TABLE_PITCH };
    } else {
      for (let i = 0; i < g.rows.length; i++) {
        const row: HelpRow = { y: y + HELP_CELL / 2 + i * HELP_ROW_PITCH, segments: g.rows[i]! };
        if (g.kind === "warning") {
          if (!warning) warning = row;
          else rows.push(row); // a split warning's second line (not reachable with today's text)
        } else {
          rows.push(row);
        }
      }
    }
    y += h + gap;
  }
  return { warning, title, rows, pointTable, top, bottom: top + height, gap };
}

/**
 * 7x7 pixel masks for the glyph cells ("#" = lit), designed in an 8 px cell
 * like a Press Start 2P glyph and drawn scaled by HELP_CELL / 8.
 */
export const HELP_GLYPHS: Readonly<Record<HelpGlyph, readonly string[]>> = {
  left: ["...#...", "..##...", ".######", "#######", ".######", "..##...", "...#..."],
  right: ["...#...", "...##..", "######.", "#######", "######.", "...##..", "...#..."],
  dot: [".......", ".......", ".......", "..##...", "..##...", ".......", "......."],
};
