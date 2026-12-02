// Overlay UI (brief §10, superseded by feature brief 2 §3 / Requirement 29.12):
// the always-visible hint chips (move, fire, insert coin, "C camera") are gone.
// The only persistent hint is a tiny, very faint "H · help" marker in the
// bottom-right corner, shown once the Title_Screen has finished. The C key
// still toggles the camera through the keyboard input layer. The marker
// carries `data-ui` so a click on it never inserts a coin. Styles live in
// index.html (.gs-help-hint).

export interface Overlay {
  /** Show or hide the marker (hidden while the Title_Screen is up). */
  setVisible(visible: boolean): void;
  dispose(): void;
}

export function createOverlay(parent: HTMLElement): Overlay {
  const hint = document.createElement("div");
  hint.className = "gs-help-hint";
  hint.setAttribute("data-ui", "");
  hint.textContent = "H · help";
  hint.hidden = true;
  parent.append(hint);
  return {
    setVisible(visible) {
      hint.hidden = !visible;
    },
    dispose() {
      hint.remove();
    },
  };
}
