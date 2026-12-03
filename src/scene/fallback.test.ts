// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { FALLBACK_LINE, showFallback } from "./fallback";
import { showWebGLUnavailable } from "./renderer";

function host(): HTMLElement {
  const h = document.createElement("div");
  h.append(document.createElement("canvas"));
  document.body.replaceChildren(h);
  return h;
}

describe("Fallback_Screen", () => {
  for (const kind of ["small", "webgl"] as const) {
    it(`${kind}: replaces the host with the title and desktop-and-keyboard message`, () => {
      const h = host();
      showFallback(h, kind, () => {});
      const panel = h.querySelector('[role="alert"]');
      expect(panel).not.toBeNull();
      expect(h.querySelector("canvas")).toBeNull();
      expect(panel!.querySelector("h1")!.textContent!.replace(/\s+/g, " ").trim()).toBe("GRAVEYARD SHIFT");
      expect(panel!.textContent).toContain(FALLBACK_LINE);
      expect(FALLBACK_LINE).toMatch(/DESKTOP BROWSER WITH A KEYBOARD/);
    });
  }

  it('shows "Play anyway" only for "small"', () => {
    const a = host();
    showFallback(a, "small", () => {});
    expect(a.querySelectorAll("button")).toHaveLength(1);
    expect(a.querySelector("button")!.textContent).toBe("Play anyway");
    const b = host();
    showFallback(b, "webgl");
    expect(b.querySelector("button")).toBeNull();
    expect(b.textContent).toContain("WebGL 2");
  });

  it("one click removes the screen and calls onPlayAnyway once", () => {
    const h = host();
    const cb = vi.fn();
    showFallback(h, "small", cb);
    const btn = h.querySelector("button")!;
    btn.click();
    btn.click();
    expect(cb).toHaveBeenCalledTimes(1);
    expect(h.querySelector('[role="alert"]')).toBeNull();
  });

  it("showWebGLUnavailable delegates to the webgl Fallback_Screen with the error detail", () => {
    const h = host();
    showWebGLUnavailable(h, "Error: context lost");
    expect(h.querySelector(".gs-fb")?.getAttribute("data-kind")).toBe("webgl");
    expect(h.textContent).toContain("Error: context lost");
    expect(h.querySelector("button")).toBeNull();
  });
});
