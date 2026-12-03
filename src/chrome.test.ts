// @vitest-environment jsdom
// No on-screen HTML chrome (polish brief 3 §2, Requirement 46): once the
// Title_Screen is dismissed, the page holds no visible HTML text. The page is
// built from index.html's real <body> markup plus the real Title_Screen and
// loading cover, the only text-bearing DOM the game creates during a normal run.
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TITLE_TRANSITION_SECONDS } from "./atmosphere/titleNeon";
import { createLoadingCover } from "./scene/renderer";
import { createTitleScreen } from "./title";

const root = resolve(__dirname, "..");
const read = (p: string): string => readFileSync(resolve(root, p), "utf8");

/** Text nodes the user could see: not in script/style, not under a hidden element. */
function visibleText(doc: Document): string[] {
  const out: string[] = [];
  const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const t = (n.textContent ?? "").trim();
    if (!t) continue;
    let hidden = false;
    for (let e = n.parentElement; e; e = e.parentElement) {
      const tag = e.tagName.toLowerCase();
      const cs = getComputedStyle(e);
      if (
        tag === "script" ||
        tag === "style" ||
        e.hidden ||
        cs.display === "none" ||
        cs.visibility === "hidden" ||
        cs.opacity === "0"
      ) {
        hidden = true;
        break;
      }
    }
    if (!hidden) out.push(t);
  }
  return out;
}

afterEach(() => {
  vi.useRealTimers();
  document.body.innerHTML = "";
});

describe("No on-screen HTML chrome (Requirement 46)", () => {
  it("omits the label, the help marker, src/overlay.ts and their styles (46.1)", () => {
    expect(existsSync(resolve(root, "src/overlay.ts"))).toBe(false);
    const html = read("index.html");
    expect(html).not.toMatch(/gs-label|gs-help-hint/);
    expect(html).not.toMatch(/Kiroween|H · help/);
    const main = read("src/main.ts");
    expect(main).not.toMatch(/createOverlay|["']\.\/overlay["']/);
  });

  it("shows no visible HTML text once the Title_Screen is dismissed (46.2)", () => {
    vi.useFakeTimers();
    // index.html's real body markup (the module script carries no text).
    const page = new DOMParser().parseFromString(read("index.html"), "text/html");
    document.body.innerHTML = page.body.innerHTML;
    expect(visibleText(document)).toEqual([]);

    const cover = createLoadingCover(document.body);
    const onDone = vi.fn();
    const title = createTitleScreen(document.body, {
      onBegin: () => {},
      onReveal: () => {},
      onDone,
    });
    // Before start the title (and the loading cover) may show text.
    expect(visibleText(document).length).toBeGreaterThan(0);

    cover.dismissAfterFrames(0);
    vi.runAllTimers(); // the cover's removal fallback
    document.querySelector<HTMLButtonElement>(".gs-ts button")!.click();
    for (let t = 0; t <= TITLE_TRANSITION_SECONDS + 1 && !title.done; t += 0.05) title.update(0.05);
    expect(title.done).toBe(true);
    expect(onDone).toHaveBeenCalledTimes(1);

    expect(visibleText(document)).toEqual([]);
    title.dispose();
  });
});
