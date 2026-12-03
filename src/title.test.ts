// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { createTitleScreen, type TitleScreen } from "./title";

let screen: TitleScreen | null = null;

function build(): { begin: ReturnType<typeof vi.fn>; root: HTMLElement } {
  const begin = vi.fn();
  screen = createTitleScreen(document.body, { onBegin: begin, onReveal: () => {}, onDone: () => {} });
  return { begin, root: document.querySelector<HTMLElement>(".gs-ts")! };
}

function setReducedMotion(on: boolean | null): void {
  if (on === null) {
    delete (window as { matchMedia?: unknown }).matchMedia;
    return;
  }
  window.matchMedia = ((q: string) => ({ matches: on && q.includes("reduce"), media: q })) as never;
}

afterEach(() => {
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

  it("shows exactly the four controls-card lines with key caps", () => {
    const { root } = build();
    const lines = [...root.querySelectorAll(".gs-ts-card li")].map(text);
    expect(lines).toEqual([
      "← → / A D: Move",
      "Space: Fire",
      "? button on the machine: How to play",
      "Click outside the machine: Step back / return",
    ]);
    const caps = [...root.querySelectorAll(".gs-ts-card kbd")].map(text);
    expect(caps).toEqual(["←", "→", "A", "D", "Space", "?"]);
  });

  it("has a real BEGIN YOUR SHIFT button; only it (or Enter) starts", () => {
    const { begin, root } = build();
    const btn = root.querySelector<HTMLButtonElement>("button.gs-ts-start")!;
    expect(btn).not.toBeNull();
    expect(btn.getAttribute("data-label")).toBe("BEGIN YOUR SHIFT");
    expect(text(btn).replace(/ /g, "")).toBe("BEGINYOURSHIFT");
    for (const sel of [".gs-ts", ".gs-ts-title", ".gs-ts-card", ".gs-ts-tagline"]) {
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
    expect(root.querySelectorAll(".gs-ts-drip .gs-ts-stream").length).toBeGreaterThanOrEqual(22);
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
