// Tests for the high-score table and initials reducer (feature brief 2 §6,
// Requirement 36, Properties 28-32).
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import {
  ALLOWED_INITIALS,
  DEFAULT_TABLE,
  createInitialsState,
  initialsOf,
  insertScore,
  migrateFromLegacy,
  normalizeInitials,
  qualifies,
  rankFor,
  reduceInitials,
  sanitizeTable,
  topScore,
  type HiEntry,
  type InitialsAction,
} from "./hiscoreTable";

// -- Generators ------------------------------------------------------------------

const charArb = fc.constantFrom(...ALLOWED_INITIALS.split(""));
const initialsArb = fc.tuple(charArb, charArb, charArb).map((c) => c.join(""));
/** Scores, with a narrow range mixed in so ties are common. */
const scoreArb = fc.oneof(fc.integer({ min: 0, max: 99_999_999 }), fc.integer({ min: 0, max: 20 }).map((n) => n * 500));
const entryArb: fc.Arbitrary<HiEntry> = fc.record({ initials: initialsArb, score: scoreArb });
/** A valid table (0-3 entries, sorted descending) as the game keeps it. */
const tableArb: fc.Arbitrary<HiEntry[]> = fc
  .array(entryArb, { maxLength: 3 })
  .map((es) => [...es].sort((a, b) => b.score - a.score));
const fullTableArb: fc.Arbitrary<HiEntry[]> = fc
  .array(entryArb, { minLength: 3, maxLength: 3 })
  .map((es) => [...es].sort((a, b) => b.score - a.score));
/** Untrusted initials: any string (empty, long, lower-case, emoji...). */
const rawInitialsArb = fc.oneof(fc.string({ maxLength: 6 }), fc.fullUnicodeString({ maxLength: 4 }), initialsArb);
const actionArb = fc.constantFrom<InitialsAction>("up", "down", "left", "right", "confirm");

const isSortedDesc = (t: HiEntry[]): boolean => t.every((e, i) => i === 0 || t[i - 1]!.score >= e.score);
const isValidInitials = (s: string): boolean => s.length === 3 && [...s].every((c) => ALLOWED_INITIALS.includes(c));

// -- Properties ------------------------------------------------------------------

describe("Property 28: high-score table stays sorted descending (Validates: Requirements 36.1)", () => {
  it("insertScore always returns a list sorted in non-increasing score order", () => {
    fc.assert(
      fc.property(fc.array(entryArb, { maxLength: 5 }), entryArb, (table, entry) => {
        expect(isSortedDesc(insertScore(table, entry))).toBe(true);
      }),
      { numRuns: 300 },
    );
  });
});

describe("Property 29: high-score table holds at most 3 entries (Validates: Requirements 36.1)", () => {
  it("insertScore never returns more than 3 entries, even after many inserts", () => {
    fc.assert(
      fc.property(fc.array(entryArb, { maxLength: 6 }), fc.array(entryArb, { maxLength: 10 }), (table, inserts) => {
        let t = insertScore(table, { initials: "AAA", score: 0 });
        expect(t.length).toBeLessThanOrEqual(3);
        for (const e of inserts) {
          t = insertScore(t, e);
          expect(t.length).toBeLessThanOrEqual(3);
        }
      }),
      { numRuns: 300 },
    );
  });
});

describe("Property 30: a qualifying score is placed at its correct position (Validates: Requirements 36.2)", () => {
  it("the new entry sits at the index after every entry scoring >= it, and the rest keep their order", () => {
    fc.assert(
      fc.property(tableArb, entryArb, (table, entry) => {
        fc.pre(qualifies(table, entry.score));
        const idx = table.filter((e) => e.score >= entry.score).length;
        expect(rankFor(table, entry.score)).toBe(idx);
        const next = insertScore(table, entry);
        expect(next[idx]).toEqual(entry);
        const expected = [...table.slice(0, idx), entry, ...table.slice(idx)].slice(0, 3);
        expect(next).toEqual(expected);
      }),
      { numRuns: 300 },
    );
  });
});

describe("Property 31: a non-qualifying score leaves the table unchanged (Validates: Requirements 36.3)", () => {
  it("for full tables, a score that does not qualify changes nothing", () => {
    fc.assert(
      fc.property(fullTableArb, entryArb, (table, entry) => {
        // Bias toward non-qualifying scores: at or below the third entry.
        const e = { ...entry, score: Math.min(entry.score, table[2]!.score) };
        expect(qualifies(table, e.score)).toBe(false);
        const before = JSON.stringify(table);
        expect(insertScore(table, e)).toEqual(table);
        expect(JSON.stringify(table)).toBe(before); // input not mutated
      }),
      { numRuns: 300 },
    );
  });

  it("whenever qualifies() is false, insertScore is the identity on valid tables", () => {
    fc.assert(
      fc.property(tableArb, entryArb, (table, entry) => {
        fc.pre(!qualifies(table, entry.score));
        expect(insertScore(table, entry)).toEqual(table);
      }),
      { numRuns: 300 },
    );
  });
});

describe("Property 32: initials are always exactly 3 allowed characters (Validates: Requirements 36.1, 36.9)", () => {
  it("any action sequence yields 3 allowed characters, and stored entries are normalized", () => {
    fc.assert(
      fc.property(fc.array(actionArb, { maxLength: 80 }), rawInitialsArb, scoreArb, tableArb, (actions, raw, score, table) => {
        let s = createInitialsState();
        for (const a of actions) {
          s = reduceInitials(s, a);
          expect(isValidInitials(initialsOf(s))).toBe(true);
          expect(s.slots).toHaveLength(3);
          expect([0, 1, 2]).toContain(s.cursor);
        }
        // Entries produced for the table, from the reducer or untrusted input.
        for (const e of insertScore(table, { initials: initialsOf(s), score: score + 1 })) {
          expect(isValidInitials(e.initials)).toBe(true);
        }
        for (const e of insertScore(table, { initials: raw, score: score + 1 })) {
          expect(isValidInitials(e.initials)).toBe(true);
        }
        expect(isValidInitials(normalizeInitials(raw))).toBe(true);
      }),
      { numRuns: 300 },
    );
  });
});

// -- Examples / edges --------------------------------------------------------------

describe("hiscore table examples", () => {
  it("seeds the spooky defaults (HUD HI 12340)", () => {
    expect(DEFAULT_TABLE).toEqual([
      { initials: "VLR", score: 12340 },
      { initials: "???", score: 8200 },
      { initials: "MOM", score: 5150 },
    ]);
    expect(topScore(DEFAULT_TABLE)).toBe(12340);
  });

  it("qualifies: beats the third, ties do not, zero never does", () => {
    expect(qualifies(DEFAULT_TABLE, 5151)).toBe(true);
    expect(qualifies(DEFAULT_TABLE, 5150)).toBe(false);
    expect(qualifies([], 0)).toBe(false);
    expect(qualifies([], 1)).toBe(true);
    expect(qualifies(DEFAULT_TABLE, Number.NaN)).toBe(false);
  });

  it("inserts in the middle and drops the old third", () => {
    expect(insertScore(DEFAULT_TABLE, { initials: "abc", score: 9000 })).toEqual([
      { initials: "VLR", score: 12340 },
      { initials: "ABC", score: 9000 },
      { initials: "???", score: 8200 },
    ]);
  });

  it("cycles A-Z, space, ? and wraps; slots clamp; confirm finishes", () => {
    let s = createInitialsState();
    s = reduceInitials(s, "down");
    expect(s.slots[0]).toBe("?");
    s = reduceInitials(s, "down");
    expect(s.slots[0]).toBe(" ");
    s = reduceInitials(s, "up");
    s = reduceInitials(s, "up");
    expect(s.slots[0]).toBe("A");
    s = reduceInitials(s, "left");
    expect(s.cursor).toBe(0);
    for (let i = 0; i < 5; i++) s = reduceInitials(s, "right");
    expect(s.cursor).toBe(2);
    s = reduceInitials(s, "confirm");
    expect(s.done).toBe(true);
    expect(reduceInitials(s, "up")).toEqual(s);
  });

  it("sanitizes untrusted stored data", () => {
    expect(sanitizeTable(null)).toBeNull();
    expect(sanitizeTable("12340")).toBeNull();
    expect(sanitizeTable([{ initials: "x", score: "nope" }])).toBeNull();
    expect(
      sanitizeTable([
        { initials: "zz", score: 10 },
        { initials: "<script>", score: 300.7 },
        { score: -5 },
        { initials: "OK!", score: Infinity },
        null,
        { initials: "BIG", score: 99 },
        { initials: "CUT", score: 1 },
      ]),
    ).toEqual([
      { initials: "<SC".replace("<", "?"), score: 300 },
      { initials: "BIG", score: 99 },
      { initials: "ZZ ", score: 10 },
    ]);
  });

  it("migrates the legacy single value into the top entry", () => {
    expect(migrateFromLegacy(null)).toEqual(DEFAULT_TABLE);
    expect(migrateFromLegacy(Number.NaN)).toEqual(DEFAULT_TABLE);
    expect(migrateFromLegacy(45678)).toEqual([
      { initials: "VLR", score: 45678 },
      { initials: "???", score: 8200 },
      { initials: "MOM", score: 5150 },
    ]);
    // A low legacy value still keeps the defaults sorted.
    expect(migrateFromLegacy(6000)).toEqual([
      { initials: "???", score: 8200 },
      { initials: "VLR", score: 6000 },
      { initials: "MOM", score: 5150 },
    ]);
  });
});
