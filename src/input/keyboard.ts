// Keyboard listener: forwards KeyboardEvent.code (layout independent), plus
// KeyboardEvent.key and the Ctrl/Meta/Alt state for initials typing, into the
// pure keymap reducer, suppresses page scrolling for arrows/Space (§10), and
// clears held keys when the window loses focus or the tab is hidden.
import { applyKey, clearHeld, shouldPreventDefault, type KeyState } from "./keymap";

interface KeyLike {
  code: string;
  key?: string;
  repeat: boolean;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  preventDefault(): void;
}

/** Attach keyboard listeners to `target`. Returns a dispose function. */
export function attachKeyboard(target: EventTarget, state: KeyState): () => void {
  const onDown = (e: Event): void => {
    const k = e as unknown as KeyLike;
    if (shouldPreventDefault(k.code)) k.preventDefault();
    const modifier = k.ctrlKey === true || k.metaKey === true || k.altKey === true;
    applyKey(state, k.code, true, k.repeat === true, k.key, modifier);
  };
  const onUp = (e: Event): void => {
    applyKey(state, (e as unknown as KeyLike).code, false, false);
  };
  const onBlur = (): void => clearHeld(state);
  const doc = typeof document !== "undefined" ? document : undefined;
  const win = typeof window !== "undefined" ? window : undefined;
  const onVisibility = (): void => {
    if (doc && doc.visibilityState === "hidden") clearHeld(state);
  };

  target.addEventListener("keydown", onDown);
  target.addEventListener("keyup", onUp);
  target.addEventListener("blur", onBlur);
  if (win && win !== target) win.addEventListener("blur", onBlur);
  doc?.addEventListener("visibilitychange", onVisibility);

  return () => {
    target.removeEventListener("keydown", onDown);
    target.removeEventListener("keyup", onUp);
    target.removeEventListener("blur", onBlur);
    if (win && win !== target) win.removeEventListener("blur", onBlur);
    doc?.removeEventListener("visibilitychange", onVisibility);
  };
}
