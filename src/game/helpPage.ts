// HOW TO PLAY page layout (feature brief 2 §4, Requirement 30.5).
//
// PURE data: no DOM, no Three.js. render2d.ts draws these rows on the 320x240
// game canvas while `state.help` is true, so the page goes through the full CRT
// shader and lights the room like the game image does.
//
// Every row is 8px Press Start 2P (design brief §7). That face is monospaced at
// one 8px cell per character, so a row's width is `cells * 8`. Glyphs the
// Google Fonts subset does not carry (the arrows, the middle dot, the em dash)
// are `glyph` cells drawn as pixel art in the same 8px cell, so no character
// ever falls back to another font.

/** Pixel-art glyphs drawn by the renderer in one 8px cell. */
export type HelpGlyph = "left" | "right" | "dot" | "dash";

export type HelpSegment =
  | { readonly text: string; readonly color: string }
  | { readonly glyph: HelpGlyph; readonly color: string };

export interface HelpRow {
  /** Vertical center on the 320x240 canvas, px. */
  readonly y: number;
  readonly segments: readonly HelpSegment[];
}

/** One Press Start 2P cell at the 8px HUD size. */
export const HELP_CELL = 8;
/** Widest a row may be: 320 px less an 8 px margin each side (CRT corners). */
export const HELP_MAX_WIDTH = 304;

const KEY = "#ffb020"; // amber, like the help button
const TEXT = "#e8e2f4";
const SOFT = "#c8b8e0";
const MINT = "#9effc9";
const RED = "#ff6a4a";

/** Title (Creepster) center and size cap; the size is fitted to `titleMaxWidth`. */
export const HELP_TITLE = { text: "HOW TO PLAY", y: 25, maxPx: 30, maxWidth: 260 } as const;

/**
 * Help_Warning (polish brief 3 §4, Requirement 49.7): when help was opened by
 * clicks on the painted controls, a blinking red Press Start 2P line sits at
 * the top and the title moves down `titleShift` px to make room. It blinks
 * `blinkHz` times per second from the render clock (the sim is paused).
 * 24 cells: 192 px at 8 px, 240 px at 10 px, inside the 296 px limit.
 */
export const HELP_WARNING = {
  text: "PLAY WITH YOUR KEYBOARD!",
  y: 14,
  color: "#ff2a2a",
  titleShift: 8,
  blinkHz: 2,
} as const;

/** True while the warning is in the visible half of its blink at render clock `clock` (s). */
export function helpWarningVisible(clock: number): boolean {
  if (!Number.isFinite(clock)) return true;
  return Math.floor(clock * HELP_WARNING.blinkHz * 2) % 2 === 0;
}

/** The point-table block (sprites + "= nnn PTS"): first row center and pitch. */
export const HELP_POINT_TABLE = { y0: 79, rowH: 15 } as const;

/** Text rows, top to bottom. */
export const HELP_ROWS: readonly HelpRow[] = [
  {
    // ← → MOVE · SPACE FIRE · C CAMERA
    y: 53,
    segments: [
      { glyph: "left", color: KEY },
      { text: " ", color: TEXT },
      { glyph: "right", color: KEY },
      { text: " MOVE ", color: TEXT },
      { glyph: "dot", color: SOFT },
      { text: " ", color: TEXT },
      { text: "SPACE", color: KEY },
      { text: " FIRE ", color: TEXT },
      { glyph: "dot", color: SOFT },
      { text: " ", color: TEXT },
      { text: "C", color: KEY },
      { text: " CAMERA", color: TEXT },
    ],
  },
  { y: 127, segments: [{ text: "DIVING FOES SCORE DOUBLE", color: SOFT }] },
  {
    // WATCH THE GLASS — A FACE MEANS DANGER
    y: 153,
    segments: [
      { text: "WATCH THE GLASS ", color: MINT },
      { glyph: "dash", color: MINT },
      { text: " A FACE MEANS DANGER", color: MINT },
    ],
  },
  { y: 171, segments: [{ text: "LOSE LIGHT, LOSE GROUND", color: RED }] },
  {
    y: 212,
    segments: [
      { text: "PRESS ", color: TEXT },
      { text: "?", color: KEY },
      { text: " OR ", color: TEXT },
      { text: "H", color: KEY },
      { text: " TO RETURN", color: TEXT },
    ],
  },
];

/** Number of 8px cells a row occupies. */
export function rowCells(row: HelpRow): number {
  let n = 0;
  for (const seg of row.segments) n += "text" in seg ? seg.text.length : 1;
  return n;
}

/** The row's plain text, with each glyph as its Unicode character (for tests and a11y). */
export function rowText(row: HelpRow): string {
  const map: Record<HelpGlyph, string> = { left: "←", right: "→", dot: "·", dash: "—" };
  let s = "";
  for (const seg of row.segments) s += "text" in seg ? seg.text : map[seg.glyph];
  return s;
}

/**
 * 7x7 pixel masks for the glyph cells ("#" = lit), drawn at the cell's top-left
 * like a Press Start 2P glyph (7 px of ink in an 8 px cell).
 */
export const HELP_GLYPHS: Readonly<Record<HelpGlyph, readonly string[]>> = {
  left: ["...#...", "..##...", ".######", "#######", ".######", "..##...", "...#..."],
  right: ["...#...", "...##..", "######.", "#######", "######.", "...##..", "...#..."],
  dot: [".......", ".......", ".......", "..##...", "..##...", ".......", "......."],
  dash: [".......", ".......", ".......", "#######", "#######", ".......", "......."],
};
