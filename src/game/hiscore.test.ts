// Persistence of the high-score table (Requirement 36.4, 36.10): migration
// from the legacy single value, untrusted data, and throwing storage.
import { describe, expect, it } from "vitest";
import { TABLE_STORAGE_KEY, loadHiTable, saveHiTable } from "./hiscore";
import { DEFAULT_TABLE } from "./hiscoreTable";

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
