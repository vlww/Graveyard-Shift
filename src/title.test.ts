// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createTitleScreen, type TitleScreen, type TitleScreenOptions } from "./title";

let screen: TitleScreen | null = null;

function build(options?: TitleScreenOptions): { begin: ReturnType<typeof vi.fn>; root: HTMLElement } {
  const begin = vi.fn();
  screen = createTitleScreen(document.body, { onBegin: begin, onReveal: () => {}, onDone: () => {} }, options);
  return { begin, root: document.querySelector<HTMLElement>(".gs-ts")! };
}

function setReducedMotion(on: boolean | null): void {
  if (on === null) {
    delete (window as { matchMedia?: unknown }).matchMedia;
    return;
  }
  window.matchMedia = ((q: string) => ({ matches: on && q.includes("reduce"), media: q })) as never;
}

// jsdom has no 2D canvas: getContext returns null after logging "not
// implemented". Return the same null quietly, so the ink measurer takes its
// real fallback path without console noise.
beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
});
afterEach(() => {
  vi.restoreAllMocks();
  screen?.dispose();
  screen = null;
  setReducedMotion(null);
  document.body.innerHTML = "";
});

const text = (e: Element): string => (e.textContent ?? "").replace(/\s+/g, " ").trim();

describe("Title_Screen DOM (polish brief 3 §1)", () => {
  it("omits the glass warning, the photosensitivity notice, the toggle, and the Enter / sound line", () => {
    const { root } = build();
    const all = text(root);
    expect(all).not.toMatch(/Watch the glass/);
    expect(all).not.toMatch(/Photosensitivity/i);
    expect(all).not.toMatch(/Reduce flashing/i);
    expect(all).not.toMatch(/press Enter/i);
    expect(all).not.toMatch(/Sound on/i);
    expect(all).not.toMatch(/Click anywhere/i);
    expect(root.querySelector("input")).toBeNull();
    expect(root.querySelector(".gs-ts-notice, .gs-ts-toggle, .gs-ts-warn, .gs-ts-sub")).toBeNull();
  });

  it("shows exactly the three controls-card lines with key caps (Requirement 56.14)", () => {
    const { root } = build();
    const lines = [...root.querySelectorAll(".gs-ts-card li")].map(text);
    expect(lines).toEqual(["← → / A D: Move", "Space: Fire", "C: Camera"]);
    const caps = [...root.querySelectorAll(".gs-ts-card kbd")].map(text);
    expect(caps).toEqual(["←", "→", "A", "D", "Space", "C"]);
  });
  it("has no tagline (Requirement 56.13)", () => {
    const { root } = build();
    expect(root.querySelector(".gs-ts-tagline")).toBeNull();
    expect(text(root)).not.toMatch(/last machine/i);
    expect(text(root)).not.toMatch(/lights go out/i);
  });
  it("has a real BEGIN YOUR SHIFT button; only it (or Enter) starts", () => {
    const { begin, root } = build();
    const btn = root.querySelector<HTMLButtonElement>("button.gs-ts-start")!;
    expect(btn).not.toBeNull();
    expect(btn.getAttribute("data-label")).toBe("BEGIN YOUR SHIFT");
    expect(text(btn).replace(/ /g, "")).toBe("BEGINYOURSHIFT");
    for (const sel of [".gs-ts", ".gs-ts-title", ".gs-ts-card"]) {
      document.querySelector<HTMLElement>(sel)!.click();
    }
    document.body.click();
    expect(begin).not.toHaveBeenCalled();
    btn.click();
    expect(begin).toHaveBeenCalledTimes(1);
  });

  it("Enter starts the game", () => {
    const { begin } = build();
    window.dispatchEvent(new KeyboardEvent("keydown", { code: "Enter", key: "Enter" }));
    expect(begin).toHaveBeenCalledTimes(1);
  });

  it("builds drips on most letters, and none under prefers-reduced-motion", () => {
    setReducedMotion(false);
    let { root } = build();
    const lettersWithDrips = new Set([...root.querySelectorAll(".gs-ts-drip")].map((d) => d.parentElement));
    expect(lettersWithDrips.size).toBe(11); // round(0.8 * 14)
    expect(root.querySelectorAll(".gs-ts-drip .gs-ts-stream").length).toBeGreaterThanOrEqual(11);
    screen!.dispose();
    document.body.innerHTML = "";

    setReducedMotion(true);
    ({ root } = build());
    expect(root.querySelectorAll(".gs-ts-drip")).toHaveLength(0);
  });

  it("writes no SVG filter and only sway custom properties on the letters", () => {
    const { root } = build();
    expect(root.querySelector("svg, filter, feTurbulence")).toBeNull();
    screen!.update(0.5);
    screen!.update(13); // past at least one flicker plan
    const sway = [...root.querySelectorAll<HTMLElement>(".gs-ts-sway")];
    expect(sway).toHaveLength(14);
    for (const s of sway) {
      expect(s.style.filter).toBe("");
      expect(s.style.getPropertyValue("--sp")).toMatch(/s$/);
    }
    const h1 = root.querySelector<HTMLElement>(".gs-ts-title")!;
    expect(h1.style.filter).toBe("");
  });
});

describe("slow, realistic drips (Requirement 56)", () => {
  afterEach(() => {
    delete (HTMLElement.prototype as { animate?: unknown }).animate;
  });

  it("each drip holds a stream and a bulb and sits before its letter's fill", () => {
    setReducedMotion(false);
    const { root } = build();
    const drips = [...root.querySelectorAll<HTMLElement>(".gs-ts-drip")];
    expect(drips.length).toBeGreaterThan(0);
    for (const d of drips) {
      expect([...d.children].map((c) => c.className)).toEqual(["gs-ts-stream", "gs-ts-bulb"]);
      const kids = [...d.parentElement!.children];
      expect(kids.indexOf(d)).toBeLessThan(kids.indexOf(d.parentElement!.querySelector(".gs-ts-fill")!));
    }
    expect(root.querySelector(".gs-ts-bead")).toBeNull();
  });

  it("measures each letter's ink once and tucks streams above the measured bottom", () => {
    setReducedMotion(false);
    const measure = vi.fn(() => new Array<number | null>(32).fill(0.8));
    const { root } = build({ measureInk: measure });
    expect(measure).toHaveBeenCalledTimes(14);
    expect(measure.mock.calls.map((c) => (c as unknown[])[0]).join("")).toBe("GRAVEYARDSHIFT");
    for (const d of root.querySelectorAll<HTMLElement>(".gs-ts-drip")) {
      const top = parseFloat(d.style.getPropertyValue("--top"));
      expect(0.8 - top).toBeGreaterThanOrEqual(0.04 - 1e-3);
      expect(0.8 - top).toBeLessThanOrEqual(0.1 + 1e-3);
    }
  });

  it("falls back to a 0.6 em start under jsdom (no 2D canvas)", () => {
    setReducedMotion(false);
    const { root } = build();
    const drips = [...root.querySelectorAll<HTMLElement>(".gs-ts-drip")];
    expect(drips.length).toBeGreaterThan(0);
    for (const d of drips) expect(d.style.getPropertyValue("--top")).toBe("0.600em");
  });

  it("animates only transform and opacity, with slow first cycles staggered over 0–10 s", () => {
    setReducedMotion(false);
    const calls: Array<{ frames: Keyframe[]; opts: KeyframeAnimationOptions; el: Element }> = [];
    (HTMLElement.prototype as { animate?: unknown }).animate = function (
      this: Element,
      frames: Keyframe[],
      opts: KeyframeAnimationOptions,
    ) {
      calls.push({ frames, opts, el: this });
      return { finished: new Promise(() => {}), cancel() {} } as unknown as Animation;
    };
    build();
    expect(calls.length).toBeGreaterThan(0);
    const allowed = new Set(["offset", "transform", "opacity", "easing"]);
    for (const c of calls) {
      for (const f of c.frames) for (const k of Object.keys(f)) expect(allowed.has(k)).toBe(true);
    }
    const streams = calls.filter((c) => c.el.classList.contains("gs-ts-stream"));
    const delays = streams.map((c) => Number(c.opts.delay) / 1000);
    for (const d of delays) {
      expect(d).toBeGreaterThanOrEqual(0);
      expect(d).toBeLessThanOrEqual(10);
    }
    expect(delays.filter((d) => d <= 1).length).toBeGreaterThanOrEqual(Math.min(3, delays.length));
    // A whole cycle takes at least grow 8 s + hold 1 s + retract 4 s.
    for (const c of streams) expect(Number(c.opts.duration)).toBeGreaterThanOrEqual(13000);
  });
});

describe("more space under the title (Requirement 59)", () => {
  // Vitest stubs CSS modules to "" (even with ?raw or import.meta.glob), so
  // read the stylesheet from disk. The project has no Node types; the
  // non-literal specifier keeps tsc from resolving "node:fs".
  let titleCss = "";
  beforeAll(async () => {
    const fs = (await import(/* @vite-ignore */ ["node", "fs"].join(":"))) as {
      readFileSync(path: string, encoding: "utf8"): string;
    };
    titleCss = fs.readFileSync("src/title.css", "utf8"); // Vitest runs from the project root
  });
  /** Body of the first top-level rule whose selector is exactly `sel`. */
  const rule = (sel: string): string => {
    const m = new RegExp(`(?:^|\\n)${sel.replace(/\./g, "\\.")}\\s*\\{([^}]*)\\}`).exec(titleCss);
    if (!m) throw new Error(`no ${sel} rule`);
    return m[1]!;
  };

  it(".gs-ts-col margin-top is a clamp() with a vh middle term (59.1)", () => {
    const m = /margin-top:\s*clamp\(([^,]+),([^,]+),([^)]+)\)/.exec(rule(".gs-ts-col"));
    expect(m).not.toBeNull();
    expect(m![2]!.trim()).toMatch(/^[\d.]+vh$/);
  });

  it(".gs-ts-title bottom padding is at least 0.32em (59.1)", () => {
    const m = /padding:\s*([^;]+);/.exec(rule(".gs-ts-title"));
    expect(m).not.toBeNull();
    const parts = m![1]!.trim().split(/\s+/);
    // CSS shorthand: 1-2 values reuse the first value for bottom; 3-4 use the third.
    const bottom = parts.length >= 3 ? parts[2]! : parts[0]!;
    expect(bottom).toMatch(/em$/);
    expect(parseFloat(bottom)).toBeGreaterThanOrEqual(0.32);
  });
});
