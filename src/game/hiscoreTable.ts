// The three-entry high-score table and the initials-entry reducer (feature
// brief 2 §6, Requirement 36).
//
// PURE TypeScript: no DOM, no Three.js, no storage. Persistence (localStorage
// under `graveyard-shift.hiscores`, try/catch) lives in the DOM-boundary
// module `hiscore.ts`, which calls `sanitizeTable` / `migrateFromLegacy` here.
//
// Invariants (Properties 28-32):
// - every table returned is sorted by score, descending, with at most 3
//   entries;
// - a qualifying score lands at its sorted index (after existing equal
//   scores, so an older tie keeps its place);
// - a non-qualifying score leaves the table unchanged;
// - initials are always exactly 3 characters from A-Z, 0-9, space, "?".
import { HISCORE } from "../atmosphere/config";
import type { HiEntry, InitialsState } from "./types";

export type { HiEntry, InitialsState } from "./types";

/** The allowed initials characters, in cycling order: A-Z, 0-9, space, "?" (Requirement 52.2). */
export const ALLOWED_INITIALS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 ?";

/** Entries kept in the table. */
export const MAX_ENTRIES = HISCORE.maxEntries;

/**
 * Seeded spooky defaults, used when nothing valid is saved (Requirement 55.2,
 * 55.3: VLR 49450, ??? 16700, and the earlier third entry MOM 5150 kept). The
 * HUD "HI" starts at the top entry, 49450.
 */
export const DEFAULT_TABLE: readonly HiEntry[] = Object.freeze([
  Object.freeze({ initials: "VLR", score: 49450 }),
  Object.freeze({ initials: "???", score: 16700 }),
  Object.freeze({ initials: "MOM", score: 5150 }),
]);

/** A fresh mutable copy of the default table. */
export function defaultTable(): HiEntry[] {
  return DEFAULT_TABLE.map((e) => ({ initials: e.initials, score: e.score }));
}

/** True for one character from the allowed set. */
export function isAllowedChar(ch: string): boolean {
  return ch.length === 1 && ALLOWED_INITIALS.includes(ch);
}

/**
 * Normalize untrusted initials to exactly 3 allowed characters: upper-case,
 * anything outside the set becomes "?", truncated or padded with spaces.
 */
export function normalizeInitials(raw: unknown): string {
  const s = typeof raw === "string" ? raw.toUpperCase() : "";
  let out = "";
  for (let i = 0; i < 3; i++) {
    const ch = i < s.length ? s[i]! : " ";
    out += isAllowedChar(ch) ? ch : "?";
  }
  return out;
}

/** An untrusted score as a finite non-negative integer, or null. */
export function sanitizeScore(raw: unknown): number | null {
  const n = typeof raw === "number" ? raw : typeof raw === "string" && raw.trim() !== "" ? Number(raw) : NaN;
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.min(Math.floor(n), Number.MAX_SAFE_INTEGER);
}

/** Stable descending sort by score (equal scores keep their order), sliced to 3. */
function sortSlice(entries: HiEntry[]): HiEntry[] {
  const indexed = entries.map((e, i) => ({ e, i }));
  indexed.sort((a, b) => b.e.score - a.e.score || a.i - b.i);
  return indexed.slice(0, MAX_ENTRIES).map((x) => x.e);
}

/** Normalize one entry (copy). Invalid scores become 0. */
function cleanEntry(e: HiEntry): HiEntry {
  return { initials: normalizeInitials(e.initials), score: sanitizeScore(e.score) ?? 0 };
}

/** Normalize a table the game already trusts in shape: clean each entry, sort, slice. */
function cleanTable(table: readonly HiEntry[]): HiEntry[] {
  return sortSlice(table.map(cleanEntry));
}

/**
 * True when `score` earns a place: a positive score that beats the third entry
 * (ties do not displace an older entry), or any positive score while the table
 * has fewer than 3 entries.
 */
export function qualifies(table: readonly HiEntry[], score: number): boolean {
  if (!Number.isFinite(score) || score <= 0) return false;
  const t = cleanTable(table);
  if (t.length < MAX_ENTRIES) return true;
  return score > t[MAX_ENTRIES - 1]!.score;
}

/** Sorted index a qualifying score takes (after every entry scoring >= it). */
export function rankFor(table: readonly HiEntry[], score: number): number {
  const t = cleanTable(table);
  let i = 0;
  while (i < t.length && t[i]!.score >= score) i++;
  return i;
}

/**
 * Insert `entry`: push, stable-sort descending, slice to 3, initials
 * normalized. A non-qualifying entry returns the (normalized) table unchanged.
 * Never mutates its inputs.
 */
export function insertScore(table: readonly HiEntry[], entry: HiEntry): HiEntry[] {
  const t = cleanTable(table);
  const e = cleanEntry(entry);
  if (!qualifies(t, e.score)) return t;
  return sortSlice([...t, e]);
}

/**
 * Sanitize an untrusted stored value (already JSON-parsed, or anything): keep
 * the array entries that carry a valid score, normalize initials, sort, slice.
 * Returns null when nothing usable is present, so the caller can fall back.
 */
export function sanitizeTable(raw: unknown): HiEntry[] | null {
  if (!Array.isArray(raw)) return null;
  const out: HiEntry[] = [];
  for (const item of raw.slice(0, 16)) {
    if (item === null || typeof item !== "object") continue;
    const rec = item as { initials?: unknown; score?: unknown };
    const score = sanitizeScore(rec.score);
    if (score === null) continue;
    out.push({ initials: normalizeInitials(rec.initials), score });
  }
  return out.length > 0 ? sortSlice(out) : null;
}

/**
 * The old built-in default high score. Earlier builds wrote it back to the
 * legacy key on game over even when nobody had beaten it, so a stored legacy
 * value equal to it is the old default, not a player's score (Requirement
 * 55.2: it must not reappear as a phantom entry).
 */
export const LEGACY_DEFAULT_HISCORE = 12340;

/**
 * Seed the table from the legacy single stored high score (`hiscore.ts`,
 * `graveyard-shift.hiscore`): the old value becomes a "VLR" entry and the
 * other spooky defaults stay. An absent or invalid value, or the old default
 * {@link LEGACY_DEFAULT_HISCORE}, gives the defaults.
 */
export function migrateFromLegacy(stored: number | null): HiEntry[] {
  const score = stored === null ? null : sanitizeScore(stored);
  if (score === null || score === LEGACY_DEFAULT_HISCORE) return defaultTable();
  const rest = defaultTable().filter((e) => e.initials !== "VLR");
  return sortSlice([{ initials: "VLR", score }, ...rest]);
}

/** HUD "HI": the top entry's score (0 for an empty table). */
export function topScore(table: readonly HiEntry[]): number {
  let best = 0;
  for (const e of table) if (Number.isFinite(e.score) && e.score > best) best = e.score;
  return best;
}

// -- Initials entry (pure reducer) ------------------------------------------------
/** A fresh entry: "AAA", cursor on the first slot, timers at 0. */
export function createInitialsState(): InitialsState {
  return { slots: ["A", "A", "A"], cursor: 0, idleT: 0, t: 0, done: false };
}
function cycleChar(ch: string, delta: number): string {
  const n = ALLOWED_INITIALS.length;
  const i = ALLOWED_INITIALS.indexOf(ch);
  const base = i < 0 ? 0 : i;
  return ALLOWED_INITIALS[(((base + delta) % n) + n) % n]!;
}
function clampCursor(c: number): 0 | 1 | 2 {
  return c <= 0 ? 0 : c >= 2 ? 2 : 1;
}
/** True for a typed character (A-Z or 0-9). */
function isTypedChar(key: string): boolean {
  if (key.length !== 1) return false;
  const c = key.charCodeAt(0);
  return (c >= 65 && c <= 90) || (c >= 48 && c <= 57);
}
/**
 * True for a key code `reduceInitialsKey` acts on: A-Z, 0-9, "\b"
 * (Backspace), "\n" (Enter), " " (Space), "^" / "v" (cycle up / down), "<" /
 * ">" (previous / next slot).
 */
export function isInitialsKey(key: string): boolean {
  return isTypedChar(key) || (key.length === 1 && "\b\n ^v<>".includes(key));
}
/**
 * Apply one key code (Requirement 52, design §7). A-Z / 0-9 set the slot under
 * the cursor and advance (staying on slot 3); "\b" clears the slot and moves
 * back (never below slot 1); "\n" advances on slots 1-2 and submits only on
 * slot 3; " " advances and never submits; "^" / "v" cycle the slot through
 * A-Z, 0-9, space, "?"; "<" / ">" move between slots. Every known key resets
 * the idle timer; unknown codes are ignored. A finished entry ignores further
 * keys. Pure: returns a new, normalized state.
 */
export function reduceInitialsKey(s: InitialsState, key: string): InitialsState {
  const n = initialsOf(s);
  const slots: [string, string, string] = [n[0]!, n[1]!, n[2]!];
  const cur = clampCursor(s.cursor);
  if (s.done || !isInitialsKey(key)) return { slots, cursor: cur, idleT: s.idleT, t: s.t, done: s.done === true };
  const next: InitialsState = { slots, cursor: cur, idleT: 0, t: s.t, done: false };
  if (isTypedChar(key)) {
    slots[cur] = key;
    next.cursor = clampCursor(cur + 1);
  } else if (key === "\b") {
    slots[cur] = " ";
    next.cursor = clampCursor(cur - 1);
  } else if (key === "\n") {
    if (cur === 2) next.done = true;
    else next.cursor = clampCursor(cur + 1);
  } else if (key === " ") next.cursor = clampCursor(cur + 1);
  else if (key === "^") slots[cur] = cycleChar(slots[cur], 1);
  else if (key === "v") slots[cur] = cycleChar(slots[cur], -1);
  else if (key === "<") next.cursor = clampCursor(cur - 1);
  else next.cursor = clampCursor(cur + 1);
  return next;
}
/** The initials an entry state spells (always 3 allowed characters). */
export function initialsOf(s: InitialsState): string {
  let out = "";
  for (let i = 0; i < 3; i++) {
    const ch = typeof s.slots[i] === "string" ? s.slots[i]! : " ";
    out += isAllowedChar(ch) ? ch : ch === "" ? " " : "?";
  }
  return out;
}
