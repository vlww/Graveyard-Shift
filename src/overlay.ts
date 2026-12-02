// Overlay UI (brief §10, superseded by feature brief 2 §3 / Requirement 29.12):
// the always-visible hint chips (move, fire, insert coin, "C camera") are gone.
// What remains, both very quiet and hidden while the Title_Screen is up:
// - the "Graveyard Shift · Kiroween" label at the top left (design brief §10),
//   plain faint text, not a chip;
// - a tiny, very faint "H · help" marker at the bottom right. Clicking it
//   toggles help like the H key (Requirement 30).
// Both carry `data-ui` so a click on them never inserts a coin. Styles live in
// index.html (.gs-label, .gs-help-hint).

export interface Overlay {
  /** Show or hide the overlay (hidden while the Title_Screen is up). */
  setVisible(visible: boolean): void;
  dispose(): void;
}

export function createOverlay(parent: HTMLElement, onHelp: () => void): Overlay {
  const label = document.createElement("div");
  label.className = "gs-label";
  label.setAttribute("data-ui", "");
  label.textContent = "Graveyard Shift · Kiroween";
  label.hidden = true;

  const hint = document.createElement("button");
  hint.type = "button";
  hint.className = "gs-help-hint";
  hint.setAttribute("data-ui", "");
  hint.setAttribute("aria-label", "How to play (H)");
  hint.textContent = "H · help";
  hint.hidden = true;
  const onClick = (): void => {
    onHelp();
    // Keep keyboard focus off the button so Space/Enter keep reaching the game.
    hint.blur();
  };
  hint.addEventListener("click", onClick);

  parent.append(label, hint);
  return {
    setVisible(visible) {
      label.hidden = !visible;
      hint.hidden = !visible;
    },
    dispose() {
      hint.removeEventListener("click", onClick);
      label.remove();
      hint.remove();
    },
  };
}
