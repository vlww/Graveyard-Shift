// The bezel slogan is gone (polish brief 3 §3.2, Requirement 48): no non-test
// source under src/ and not the README may contain any part of it.
import { describe, expect, it } from "vitest";
import readme from "../README.md?raw";

const sources = import.meta.glob(["./**/*.{ts,css,html}", "!./**/*.test.ts"], {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;

// Split so this file never matches its own scan.
const PHRASES = ["ONE " + "COIN", "THREE " + "LIVES", "NO " + "ESCAPE"];

describe("bezel slogan removed (Requirement 48)", () => {
  it("scans a real set of sources", () => {
    expect(Object.keys(sources)).toContain("./scene/cabinet.ts");
  });
  it.each(PHRASES)("no source under src/ or the README contains %s", (phrase) => {
    const hits = Object.entries(sources)
      .filter(([, text]) => text.toUpperCase().includes(phrase))
      .map(([path]) => path);
    expect(hits).toEqual([]);
    expect(readme.toUpperCase().includes(phrase)).toBe(false);
  });
});

// Owner feedback after polish brief 3 (Requirement 56.20): the title tagline
// and the attract "THEY ARE AWAKE" line are gone from every non-test source.
const GONE = ["The last machine " + "still running", "Don't let the " + "lights go out", "THEY ARE " + "AWAKE"];
describe("tagline and night attract line removed (Requirement 56.20)", () => {
  it.each(GONE)("no non-test source under src/ contains %s", (phrase) => {
    const hits = Object.entries(sources)
      .filter(([, text]) => text.toUpperCase().includes(phrase.toUpperCase()))
      .map(([path]) => path);
    expect(hits).toEqual([]);
  });
});
