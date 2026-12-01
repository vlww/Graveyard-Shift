// High-score tracking and persistence for the pure game simulation.
//
// LAYER BOUNDARY: `src/game/` is pure, DOM-free game logic (see steering). The
// one exception is this module, which is the ONLY place in `src/game/` allowed
// to touch `localStorage` (a web/DOM API). All persistence is confined here and
// guarded with a `typeof` check so the module can be imported in a non-DOM
// context (tests, workers) without throwing. The pure simulation — createInitialState,
// step(), scoring — never calls into here; instead main.ts calls loadHiScore()
// to seed the initial state and saveHiScore() on game over. The in-simulation
// best score is tracked purely via bestScore(), which has no side effects.
//
// Requirements: 15.1 (track max of current and stored), 15.2 (persist through
// try/catch), 15.3 (fall back to default on failure), 23.6 (treat the stored
// value as untrusted and clamp it to a number).

/** Default high score used when nothing valid is persisted (requirement 15.3). */
export const DEFAULT_HISCORE = 12340;

/** localStorage key under which the high score is stored. */
const STORAGE_KEY = "graveyard-shift.hiscore";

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
