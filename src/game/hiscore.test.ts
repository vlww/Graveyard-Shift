// Persistence of the high-score table (Requirement 36.4, 36.10): migration
// from the legacy single value, untrusted data, and throwing storage.
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { DEFAULT_HISCORE, STORAGE_KEY, TABLE_STORAGE_KEY, loadHiTable, resetHiTable, saveHiTable } from "./hiscore";
import { DEFAULT_TABLE, LEGACY_DEFAULT_HISCORE } from "./hiscoreTable";

function memoryStorage(init: Record<string, string> = {}): Storage {
  const m = new Map(Object.entries(init));
  return {
    get length() {
      return m.size;
    },
    clear: () => m.clear(),
    getItem: (k) => (m.has(k) ? m.get(k)! : null),
    key: (i) => [...m.keys()][i] ?? null,
    removeItem: (k) => void m.delete(k),
    setItem: (k, v) => void m.set(k, String(v)),
  };
}

const throwing: Storage = {
  length: 0,
  clear() {},
  key: () => null,
  getItem() {
    throw new Error("blocked");
  },
  removeItem() {},
  setItem() {
    throw new Error("blocked");
  },
};

describe("hiscore table persistence", () => {
  it("first load with nothing stored gives the defaults and writes the new key", () => {
    const st = memoryStorage();
    expect(loadHiTable(st)).toEqual(DEFAULT_TABLE);
    expect(JSON.parse(st.getItem(TABLE_STORAGE_KEY)!)).toEqual(DEFAULT_TABLE);
  });

  it("migrates the legacy single value into the top entry", () => {
    const st = memoryStorage({ "graveyard-shift.hiscore": "31337" });
    const t = loadHiTable(st);
    expect(t[0]).toEqual({ initials: "VLR", score: 31337 });
    expect(t).toHaveLength(3);
    expect(JSON.parse(st.getItem(TABLE_STORAGE_KEY)!)).toEqual(t);
  });

  it("round-trips a saved table and prefers it over the legacy value", () => {
    const st = memoryStorage({ "graveyard-shift.hiscore": "99999" });
    const table = [
      { initials: "ABC", score: 500 },
      { initials: "D?E", score: 400 },
    ];
    saveHiTable(table, st);
    expect(loadHiTable(st)).toEqual(table);
  });

  it("a legacy value equal to the old default 12340 is not a phantom entry", () => {
    const st = memoryStorage({ [STORAGE_KEY]: String(LEGACY_DEFAULT_HISCORE) });
    expect(loadHiTable(st)).toEqual(DEFAULT_TABLE);
  });

  it("garbage under the new key falls back to the migration", () => {
    const st = memoryStorage({ [TABLE_STORAGE_KEY]: "{not json", "graveyard-shift.hiscore": "777" });
    expect(loadHiTable(st).some((e) => e.initials === "VLR" && e.score === 777)).toBe(true);
  });

  it("throwing or missing storage never throws and gives the defaults", () => {
    expect(loadHiTable(throwing)).toEqual(DEFAULT_TABLE);
    expect(() => saveHiTable(DEFAULT_TABLE, throwing)).not.toThrow();
    expect(loadHiTable(undefined)).toEqual(DEFAULT_TABLE);
  });
});

describe("resetHiTable (Requirement 55.6)", () => {
  it("clears both keys, so the legacy value does not re-seed the table", () => {
    const st = memoryStorage({
      [TABLE_STORAGE_KEY]: JSON.stringify([{ initials: "ABC", score: 99999 }]),
      [STORAGE_KEY]: "77777",
      other: "kept",
    });
    expect(resetHiTable(st)).toEqual(DEFAULT_TABLE);
    expect(st.getItem(TABLE_STORAGE_KEY)).toBeNull();
    expect(st.getItem(STORAGE_KEY)).toBeNull();
    expect(st.getItem("other")).toBe("kept");
    expect(loadHiTable(st)).toEqual(DEFAULT_TABLE);
  });

  it("never throws on blocked or missing storage; the HUD fallback is 49450", () => {
    expect(resetHiTable(throwing)).toEqual(DEFAULT_TABLE);
    expect(resetHiTable(undefined)).toEqual(DEFAULT_TABLE);
    expect(DEFAULT_HISCORE).toBe(49450);
  });

  it("Property 50: reset then load always gives exactly the default table", () => {
    // **Validates: Requirements 55.2, 55.6, 55.9**
    const entry = fc.record({ initials: fc.string({ maxLength: 4 }), score: fc.integer({ min: 0, max: 1e7 }) });
    const tableValue = fc.oneof(
      fc.array(entry, { maxLength: 5 }).map((t) => JSON.stringify(t)), // valid (or empty) tables
      fc.string(), // garbage
      fc.constant("{not json"),
    );
    const legacyValue = fc.oneof(fc.integer({ min: 0, max: 1e7 }).map(String), fc.string());
    const prior = fc.oneof(
      fc.record({ table: fc.option(tableValue, { nil: undefined }), legacy: fc.option(legacyValue, { nil: undefined }) }).map(
        ({ table, legacy }) => {
          const init: Record<string, string> = {};
          if (table !== undefined) init[TABLE_STORAGE_KEY] = table;
          if (legacy !== undefined) init[STORAGE_KEY] = legacy;
          return memoryStorage(init);
        },
      ),
      fc.constant(throwing),
    );
    fc.assert(
      fc.property(prior, (st) => {
        expect(resetHiTable(st)).toEqual(DEFAULT_TABLE);
        expect(loadHiTable(st)).toEqual(DEFAULT_TABLE);
      }),
      { numRuns: 200 },
    );
  });
});
