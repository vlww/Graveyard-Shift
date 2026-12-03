// Network audit (Requirement 55.1, 55.4): high scores live only in this
// browser's localStorage, so no source file may call a network API. This scans
// every non-test `.ts` file under `src/` (read as raw text through Vite's
// `import.meta.glob`, like `noSlogan.test.ts`; the project has no Node types,
// so `node:fs` is not used). Nothing is allow-listed. The Google Fonts
// stylesheet in index.html is the only network use and carries no score data.
import { describe, expect, it } from "vitest";

const sources = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"], {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;

/** Network APIs that could send or receive scores. */
const FORBIDDEN: readonly [string, RegExp][] = [
  ["fetch(", /\bfetch\s*\(/],
  ["XMLHttpRequest", /\bXMLHttpRequest\b/],
  ["sendBeacon", /\bsendBeacon\b/],
  ["WebSocket", /\bWebSocket\b/],
  ["EventSource", /\bEventSource\b/],
  ["import() of a remote URL", /\bimport\s*\(\s*["'`](?:https?:)?\/\//],
];

describe("no network code in src/", () => {
  const files = Object.keys(sources);

  it("finds the source files", () => {
    expect(files.length).toBeGreaterThan(10);
    expect(files).toContain("./main.ts");
    expect(files).toContain("./game/hiscore.ts");
  });

  it("no non-test source calls fetch, XMLHttpRequest, sendBeacon, WebSocket, EventSource or a remote import()", () => {
    const hits: string[] = [];
    for (const f of files) {
      for (const [label, re] of FORBIDDEN) if (re.test(sources[f]!)) hits.push(`${f}: ${label}`);
    }
    expect(hits).toEqual([]);
  });

  it("the patterns catch a real call (self-check)", () => {
    const sample = 'navigator.sendBeacon("/s", x); fetch ("/hi"); new WebSocket(u); import("https://x.test/m.js")';
    expect(FORBIDDEN.filter(([, re]) => re.test(sample)).map(([l]) => l)).toEqual([
      "fetch(",
      "sendBeacon",
      "WebSocket",
      "import() of a remote URL",
    ]);
  });
});
