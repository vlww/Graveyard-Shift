// High-score tracking and persistence for the pure game simulation.
//
// LAYER BOUNDARY: `src/game/` is pure, DOM-free game logic (see steering). The
// one exception is this module, which is the ONLY place in `src/game/` allowed
// to touch `localStorage` (a web/DOM API). All persistence is confined here and
// guarded with a `typeof` check so the module can be imported in a non-DOM
// context (tests, workers) without throwing. The pure simulation — createInitialState,
// step(), scoring — never calls into here; instead main.ts calls loadHiTable()
// to seed the initial state and saveHiTable() when a score is entered. The
// in-simulation best score is tracked purely via bestScore(), which has no side
// effects.
//
// Scores are stored only in this browser's localStorage (Requirement 55.1,
// 55.4): nothing here, or anywhere in `src/`, sends or fetches scores.
//
// Requirements: 15.1 (track max of current and stored), 15.2 (persist through
// try/catch), 15.3 / 55.9 (fall back to the default on failure), 23.6 (treat
// the stored value as untrusted and clamp it to a number), 55.6 (reset).

import { DEFAULT_TABLE, defaultTable, migrateFromLegacy, sanitizeTable, type HiEntry } from "./hiscoreTable";

/** Default high score used when nothing valid is persisted: the default table's top entry, 49450 (Requirement 55.9). */
export const DEFAULT_HISCORE = DEFAULT_TABLE[0]!.score;

/** localStorage key under which the legacy single high score is stored. */
export const STORAGE_KEY = "graveyard-shift.hiscore";

/**
 * Return a reference to `localStorage` if it exists in this environment, or
 * `undefined` otherwise. Accessing `localStorage` is wrapped so that even
 * environments where the identifier exists but throws on access (e.g. blocked
 * storage) are handled by the callers' try/catch.
 */
function getStorage(): Storage | undefined {
  return typeof localStorage !== "undefined" ? localStorage : undefined;
}

/**
 * Pure helper: the better of two scores. Used by the simulation to keep the
 * high score as `max(current, stored)` without any side effects (req 15.1).
 */
export function bestScore(current: number, candidate: number): number {
  return Math.max(current, candidate);
}

/**
 * Coerce an untrusted stored value into a safe high score: a finite,
 * non-negative integer. Any value that is missing, non-numeric, NaN, or
 * non-finite is rejected by returning the default (requirements 15.3, 23.6).
 */
function sanitize(raw: string | null): number {
  if (raw === null) return DEFAULT_HISCORE;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < 0) return DEFAULT_HISCORE;
  return Math.floor(parsed);
}

/**
 * Read the persisted high score. Reads through a try/catch and treats the
 * stored value as UNTRUSTED, clamping it to a finite non-negative integer. On
 * any failure (storage missing, parse failure, NaN, non-finite, or a throw)
 * this falls back to {@link DEFAULT_HISCORE}. (Requirements 15.2, 15.3, 23.6.)
 */
export function loadHiScore(): number {
  try {
    const storage = getStorage();
    if (storage === undefined) return DEFAULT_HISCORE;
    return sanitize(storage.getItem(STORAGE_KEY));
  } catch {
    return DEFAULT_HISCORE;
  }
}

/**
 * Persist the high score. Writes through a try/catch and MUST NEVER throw, so
 * a disabled or full storage never crashes the game (requirement 15.2). The
 * value is clamped to a finite non-negative integer before writing.
 */
export function saveHiScore(score: number): void {
  try {
    const storage = getStorage();
    if (storage === undefined) return;
    const safe = Number.isFinite(score) && score >= 0 ? Math.floor(score) : DEFAULT_HISCORE;
    storage.setItem(STORAGE_KEY, String(safe));
  } catch {
    // Swallow: persistence is best-effort and must never throw.
  }
}

// -- Three-entry table (feature brief 2 §6, Requirement 36.4, 36.10) -------------
//
// Supersedes the single number above for the HUD: the table lives under
// `graveyard-shift.hiscores` as JSON. On first load (new key absent) the
// legacy single value, if valid, is migrated into the top entry and the new
// key is written. Every read treats the stored data as untrusted
// (`sanitizeTable`), and every access is wrapped in try/catch.


/** localStorage key of the three-entry table. */
export const TABLE_STORAGE_KEY = "graveyard-shift.hiscores";

/** The raw legacy single value, or null when absent/invalid/unreadable. */
export function loadLegacyHiScore(storage: Storage | undefined = getStorage()): number | null {
  try {
    if (storage === undefined) return null;
    const raw = storage.getItem(STORAGE_KEY);
    if (raw === null) return null;
    const n = Number(raw);
    return Number.isFinite(n) && n >= 0 ? Math.floor(n) : null;
  } catch {
    return null;
  }
}

/**
 * Load the table: the stored table if it sanitizes to something usable, else
 * (first load) the migrated legacy value, which is then saved under the new
 * key. Any failure gives the spooky defaults. Never throws.
 */
export function loadHiTable(storage: Storage | undefined = getStorage()): HiEntry[] {
  try {
    if (storage === undefined) return defaultTable();
    const raw = storage.getItem(TABLE_STORAGE_KEY);
    if (raw !== null) {
      let parsed: unknown = null;
      try {
        parsed = JSON.parse(raw);
      } catch {
        parsed = null;
      }
      const table = sanitizeTable(parsed);
      if (table) return table;
    }
    const migrated = migrateFromLegacy(loadLegacyHiScore(storage));
    saveHiTable(migrated, storage);
    return migrated;
  } catch {
    return defaultTable();
  }
}

/** Persist the table (sanitized first). Best-effort; never throws. */
export function saveHiTable(table: readonly HiEntry[], storage: Storage | undefined = getStorage()): void {
  try {
    if (storage === undefined) return;
    const safe = sanitizeTable(table) ?? defaultTable();
    storage.setItem(TABLE_STORAGE_KEY, JSON.stringify(safe));
  } catch {
    // Swallow: persistence is best-effort and must never throw.
  }
}

/**
 * `?resetScores=1` (Requirement 55.6): remove the saved table AND the legacy
 * single value (otherwise the next load would migrate the legacy value back
 * into the table), and return the defaults. Each removal is best-effort;
 * never throws.
 */
export function resetHiTable(storage: Storage | undefined = getStorage()): HiEntry[] {
  if (storage !== undefined) {
    try {
      storage.removeItem(TABLE_STORAGE_KEY);
    } catch {
      // Swallow: blocked storage has nothing to reset.
    }
    try {
      storage.removeItem(STORAGE_KEY);
    } catch {
      // Swallow.
    }
  }
  return defaultTable();
}
