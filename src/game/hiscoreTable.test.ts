// Tests for the high-score table and initials reducer (feature brief 2 §6,
// Requirement 36, Properties 28-32; polish brief 3 §7, Requirement 52,
// Properties 42-45).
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
  reduceInitialsKey,
  sanitizeTable,
  topScore,
  type HiEntry,
  type InitialsState,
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
const LETTERS_DIGITS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789".split("");
/** A typed character: A-Z or 0-9. */
const typedArb = fc.constantFrom(...LETTERS_DIGITS);
/** Any key code: typed characters, the named codes, and unknown codes. */
const keyArb: fc.Arbitrary<string> = fc.oneof(
  { weight: 4, arbitrary: typedArb },
  { weight: 4, arbitrary: fc.constantFrom("\b", "\n", " ", "^", "v", "<", ">") },
  { weight: 1, arbitrary: fc.oneof(fc.string({ maxLength: 3 }), fc.constantFrom("a", "?", "!", "\t", "Enter", "KeyA")) },
);
/** Slot contents including malformed ones (lower case, empty, long, symbols). */
const slotArb = fc.oneof(charArb, fc.string({ maxLength: 3 }), fc.constantFrom("a", "", "€", "AB"));
/** Cursors including malformed ones. */
const cursorArb = fc.oneof(
  fc.constantFrom(0, 1, 2),
  fc.double({ noNaN: false }),
  fc.integer({ min: -5, max: 7 }),
);
/** Any InitialsState, possibly malformed. */
const anyStateArb: fc.Arbitrary<InitialsState> = fc
  .record({
    slots: fc.tuple(slotArb, slotArb, slotArb) as fc.Arbitrary<[string, string, string]>,
    cursor: cursorArb,
    idleT: fc.double({ min: 0, max: 30, noNaN: true }),
    t: fc.double({ min: 0, max: 30, noNaN: true }),
    done: fc.boolean(),
  })
  .map((s) => s as unknown as InitialsState); // malformed cursors on purpose
/** A well-formed, not-done InitialsState. */
const liveStateArb: fc.Arbitrary<InitialsState> = fc.record({
  slots: fc.tuple(charArb, charArb, charArb) as fc.Arbitrary<[string, string, string]>,
  cursor: fc.constantFrom<0 | 1 | 2>(0, 1, 2),
  idleT: fc.double({ min: 0, max: 24, noNaN: true }),
  t: fc.double({ min: 0, max: 30, noNaN: true }),
  done: fc.constant(false),
});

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

describe("Property 32: initials are always exactly 3 allowed characters (Validates: Requirements 36.1, 36.9, 52.2)", () => {
  it("any key sequence yields 3 allowed characters (A-Z, 0-9, space, ?), and stored entries are normalized", () => {
    fc.assert(
      fc.property(fc.array(keyArb, { maxLength: 80 }), rawInitialsArb, scoreArb, tableArb, (keys, raw, score, table) => {
        let s = createInitialsState();
        for (const k of keys) {
          s = reduceInitialsKey(s, k);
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

describe("Property 42: Initials always spell 3 allowed characters (Validates: Requirements 52.2, 52.5)", () => {
  it("from any state, every key code yields 3 allowed characters and a cursor in {0, 1, 2}", () => {
    fc.assert(
      fc.property(anyStateArb, fc.array(keyArb, { maxLength: 40 }), (start, keys) => {
        let s = start;
        for (const k of keys) {
          s = reduceInitialsKey(s, k);
          expect(isValidInitials(initialsOf(s))).toBe(true);
          expect(s.slots.join("")).toBe(initialsOf(s));
          expect([0, 1, 2]).toContain(s.cursor);
        }
      }),
      { numRuns: 300 },
    );
  });
});

describe("Property 43: Enter submits only on slot 3 (Validates: Requirements 52.6, 52.7, 52.8)", () => {
  it("done exactly on Enter at index 2; Enter on slot 1-2 advances; Space never submits", () => {
    fc.assert(
      fc.property(liveStateArb, keyArb, (s, k) => {
        const r = reduceInitialsKey(s, k);
        expect(r.done).toBe(k === "\n" && s.cursor === 2);
        if (k === "\n" && s.cursor < 2) expect(r.cursor).toBe(s.cursor + 1);
        if (k === " ") {
          expect(r.done).toBe(false);
          expect(r.cursor).toBe(Math.min(s.cursor + 1, 2));
        }
      }),
      { numRuns: 300 },
    );
  });
});

describe("Property 44: Typing a character sets the slot and advances (Validates: Requirements 52.1)", () => {
  it("A-Z / 0-9 set the slot under the cursor, move to min(cursor + 1, 2), and leave the others", () => {
    fc.assert(
      fc.property(liveStateArb, typedArb, (s, ch) => {
        const r = reduceInitialsKey(s, ch);
        expect(r.slots[s.cursor]).toBe(ch);
        expect(r.cursor).toBe(Math.min(s.cursor + 1, 2));
        expect(r.done).toBe(false);
        for (let i = 0; i < 3; i++) if (i !== s.cursor) expect(r.slots[i]).toBe(s.slots[i]);
      }),
      { numRuns: 300 },
    );
  });
});

describe("Property 45: Backspace never moves the cursor below slot 1 (Validates: Requirements 52.3)", () => {
  it("Backspace clears the slot and moves to max(cursor - 1, 0); repeated presses stay at 0", () => {
    fc.assert(
      fc.property(liveStateArb, fc.integer({ min: 1, max: 10 }), (s, n) => {
        const r = reduceInitialsKey(s, "\b");
        expect(r.slots[s.cursor]).toBe(" ");
        expect(r.cursor).toBe(Math.max(s.cursor - 1, 0));
        for (let i = 0; i < 3; i++) if (i !== s.cursor) expect(r.slots[i]).toBe(s.slots[i]);
        let t = s;
        for (let i = 0; i < n; i++) {
          t = reduceInitialsKey(t, "\b");
          expect(t.cursor).toBeGreaterThanOrEqual(0);
          expect(t.cursor).toBe(Math.max(s.cursor - (i + 1), 0));
        }
      }),
      { numRuns: 300 },
    );
  });
});

// -- Examples / edges --------------------------------------------------------------

describe("hiscore table examples", () => {
  it("seeds the spooky defaults (HUD HI 49450, Requirement 55.2, 55.3)", () => {
    expect(DEFAULT_TABLE).toEqual([
      { initials: "VLR", score: 49450 },
      { initials: "???", score: 16700 },
      { initials: "MOM", score: 5150 },
    ]);
    expect(topScore(DEFAULT_TABLE)).toBe(49450);
    expect(DEFAULT_TABLE.some((e) => e.score === 12340)).toBe(false);
  });

  it("qualifies: beats the third, ties do not, zero never does", () => {
    expect(qualifies(DEFAULT_TABLE, 5151)).toBe(true);
    expect(qualifies(DEFAULT_TABLE, 5150)).toBe(false);
    expect(qualifies([], 0)).toBe(false);
    expect(qualifies([], 1)).toBe(true);
    expect(qualifies(DEFAULT_TABLE, Number.NaN)).toBe(false);
  });

  it("inserts in the middle and drops the old third", () => {
    expect(insertScore(DEFAULT_TABLE, { initials: "abc", score: 20000 })).toEqual([
      { initials: "VLR", score: 49450 },
      { initials: "ABC", score: 20000 },
      { initials: "???", score: 16700 },
    ]);
  });

  it("arrows cycle A-Z, 0-9, space, ? and wrap; slots clamp; Enter finishes on slot 3", () => {
    let s = createInitialsState();
    s = reduceInitialsKey(s, "v");
    expect(s.slots[0]).toBe("?");
    s = reduceInitialsKey(s, "v");
    expect(s.slots[0]).toBe(" ");
    s = reduceInitialsKey(s, "v");
    expect(s.slots[0]).toBe("9");
    for (let i = 0; i < 3; i++) s = reduceInitialsKey(s, "^");
    expect(s.slots[0]).toBe("A");
    s = reduceInitialsKey(s, "<");
    expect(s.cursor).toBe(0);
    for (let i = 0; i < 5; i++) s = reduceInitialsKey(s, ">");
    expect(s.cursor).toBe(2);
    s = reduceInitialsKey(s, "\n");
    expect(s.done).toBe(true);
    expect(reduceInitialsKey(s, "^")).toEqual(s);
  });

  it("typing V L R, Backspace, digits, Space, and Enter", () => {
    let s = createInitialsState();
    for (const k of ["V", "L", "R"]) s = reduceInitialsKey(s, k);
    expect(initialsOf(s)).toBe("VLR");
    expect(s.cursor).toBe(2);
    expect(s.done).toBe(false);
    s = reduceInitialsKey(s, "\b"); // clears slot 3, back to slot 2
    expect(initialsOf(s)).toBe("VL ");
    expect(s.cursor).toBe(1);
    s = reduceInitialsKey(s, "7");
    expect(initialsOf(s)).toBe("V7 ");
    expect(s.cursor).toBe(2);
    s = reduceInitialsKey(s, " "); // Space on slot 3: stays, never submits
    expect(s.cursor).toBe(2);
    expect(s.done).toBe(false);
    s = reduceInitialsKey(s, "<");
    s = reduceInitialsKey(s, "\n"); // Enter on slot 2 advances
    expect(s.cursor).toBe(2);
    expect(s.done).toBe(false);
    s = reduceInitialsKey(s, "\n");
    expect(s.done).toBe(true);
    expect(initialsOf(s)).toBe("V7 ");
  });

  it("unknown codes are ignored and keep the idle timer", () => {
    const s: InitialsState = { slots: ["A", "B", "C"], cursor: 1, idleT: 3, t: 4, done: false };
    for (const k of ["a", "?", "", "Enter", "\t"]) expect(reduceInitialsKey(s, k)).toEqual(s);
    expect(reduceInitialsKey(s, "X").idleT).toBe(0);
  });

  it("the old table (A-Z, space, ?) stays valid with the wider set", () => {
    expect(sanitizeTable([{ initials: "VLR", score: 1 }, { initials: "? ?", score: 2 }])).toEqual([
      { initials: "? ?", score: 2 },
      { initials: "VLR", score: 1 },
    ]);
    expect(normalizeInitials("r2d")).toBe("R2D");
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
      { initials: "???", score: 16700 },
      { initials: "MOM", score: 5150 },
    ]);
    // A low legacy value still keeps the defaults sorted.
    expect(migrateFromLegacy(6000)).toEqual([
      { initials: "???", score: 16700 },
      { initials: "VLR", score: 6000 },
      { initials: "MOM", score: 5150 },
    ]);
    // The old built-in default is not a player score: no phantom 12340 entry.
    expect(migrateFromLegacy(12340)).toEqual(DEFAULT_TABLE);
  });
});
