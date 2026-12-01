// Overlay UI (brief §10): plain DOM over the 3D canvas. A quiet title label at
// the top left and frosted pill chips at the bottom center. Attract shows the
// insert-coin hint; play shows the move/fire hints. Both show a "C camera"
// button. Every element carries `data-ui` so the input layer does not treat a
// click on it as an insert-coin. Styles live in index.html (.gs-*).

export type OverlayMode = "attract" | "play";

export interface Overlay {
  /** Show the chip set for `mode`. Cheap to call every frame (no-op if unchanged). */
  setMode(mode: OverlayMode): void;
  dispose(): void;
}

function chip(parts: Array<[string, boolean]>): HTMLSpanElement {
  const el = document.createElement("span");
  el.className = "gs-chip";
  for (const [text, accent] of parts) {
    if (accent) {
      const k = document.createElement("span");
      k.className = "gs-key";
      k.textContent = text;
      el.append(k);
    } else {
      el.append(text);
    }
  }
  return el;
}

export function createOverlay(parent: HTMLElement, onToggleCamera: () => void): Overlay {
  const root = document.createElement("div");
  root.className = "gs-overlay";
  root.setAttribute("data-ui", "");

  const title = document.createElement("div");
  title.className = "gs-title";
  const strong = document.createElement("b");
  strong.textContent = "Graveyard Shift";
  title.append(strong, " · Kiroween");

  const bar = document.createElement("div");
  bar.className = "gs-chips";

  const attract = [chip([["Enter", true], [" or click — insert coin", false]])];
  const play = [chip([["← →", true], [" move", false]]), chip([["Space", true], [" fire", false]])];

  const cam = document.createElement("button");
  cam.type = "button";
  cam.className = "gs-chip gs-button";
  cam.setAttribute("data-ui", "");
  const camKey = document.createElement("span");
  camKey.className = "gs-key";
  camKey.textContent = "C";
  cam.append(camKey, " camera");
  const onClick = (e: MouseEvent): void => {
    e.stopPropagation();
    onToggleCamera();
    // Keep keyboard focus off the button so Space/Enter keep reaching the game.
    cam.blur();
  };
  cam.addEventListener("click", onClick);

  root.append(title, bar);
  parent.append(root);

  let mode: OverlayMode | null = null;
  const setMode = (m: OverlayMode): void => {
    if (m === mode) return;
    mode = m;
    bar.replaceChildren(...(m === "attract" ? attract : play), cam);
  };
  setMode("attract");

  return {
    setMode,
    dispose() {
      cam.removeEventListener("click", onClick);
      root.remove();
    },
  };
}
