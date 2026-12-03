// Fallback_Screen (Requirement 57.13-57.15, design "Deployment and judging
// readiness"). Shown when the Fallback_Rule (./fallbackRule.ts) is not
// "none": "GRAVEYARD SHIFT" in Creepster, the desktop-and-keyboard line in
// Press Start 2P, one Space Grotesk sentence of detail, on a CSS-only dark
// arcade backdrop. "small" adds a "Play anyway" button; "webgl" has none.
import "./fallback.css";
import type { FallbackKind } from "./fallbackRule";

export const FALLBACK_LINE = "BEST PLAYED ON A DESKTOP BROWSER WITH A KEYBOARD";
const SMALL_DETAIL =
  "This haunted cabinet wants a wide screen and a keyboard. On a small screen it " +
  "will feel cramped, but you can still try it with touch controls.";
const WEBGL_DETAIL =
  "Graveyard Shift needs WebGL 2, and this browser or device could not start it. " +
  "Try a current version of Chrome, Firefox, Edge or Safari, and make sure " +
  "hardware acceleration is enabled.";

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

/**
 * Replace `host`'s contents with the Fallback_Screen. For `"small"`, the
 * "Play anyway" button removes the screen and calls `onPlayAnyway` once.
 * `detail` (webgl only) is an extra error line.
 */
export function showFallback(
  host: HTMLElement,
  kind: Exclude<FallbackKind, "none">,
  onPlayAnyway?: () => void,
  detail?: string,
): HTMLElement {
  const panel = el("div", "gs-fb");
  panel.setAttribute("role", "alert");
  panel.dataset.kind = kind;

  const ghost = el("div", "gs-fb-ghostwrap");
  ghost.setAttribute("aria-hidden", "true");
  ghost.append(el("div", "gs-fb-ghost"));

  const title = el("h1", "gs-fb-title");
  title.setAttribute("aria-label", "GRAVEYARD SHIFT");
  title.append(el("span", "gs-fb-word", "GRAVEYARD"), " ", el("span", "gs-fb-word", "SHIFT"));

  panel.append(ghost, title);
  if (kind === "webgl") panel.append(el("p", "gs-fb-kicker", "THE TUBE WON'T LIGHT"));
  panel.append(el("p", "gs-fb-line", FALLBACK_LINE));
  panel.append(el("p", "gs-fb-detail", kind === "webgl" ? WEBGL_DETAIL : SMALL_DETAIL));
  if (kind === "webgl" && detail) panel.append(el("p", "gs-fb-err", detail));

  // #app blocks touch scrolling for the game; let a short screen scroll the panel.
  const prevTouch = host.style.touchAction;
  host.style.touchAction = "pan-y";

  if (kind === "small") {
    const btn = el("button", "gs-fb-play", "Play anyway");
    btn.type = "button";
    let done = false;
    btn.addEventListener("click", () => {
      if (done) return;
      done = true;
      host.style.touchAction = prevTouch;
      panel.remove();
      onPlayAnyway?.();
    });
    panel.append(btn);
  }
  host.replaceChildren(panel);
  return panel;
}
