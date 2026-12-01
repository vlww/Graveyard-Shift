// Keyboard + mouse InputSource (task 14.2, brief §10).
//
// Keys (KeyboardEvent.code): ArrowLeft/KeyA move left, ArrowRight/KeyD move
// right, Space/KeyZ/KeyX fire (held), Enter/Space/Digit1/Numpad1 insert coin
// (edge), KeyC toggle camera (edge). A primary click/tap outside `[data-ui]`
// overlay elements also inserts a coin. Space is both fire and insertCoin; the
// sim only reads insertCoin in attract, so that is harmless.
import type { InputCommand, Vec2 } from "../game/types";
import { attachKeyboard } from "./keyboard";
import { consumeEdges, createCommand, createKeyState } from "./keymap";
import { attachMouse } from "./mouse";
import type { InputSource } from "./types";

export type { InputSource } from "./types";

export function createKeyboardMouse(
  target: HTMLElement | Window | EventTarget = window,
): InputSource {
  const state = createKeyState();
  const cmd: InputCommand = createCommand();
  const pos: Vec2 = { x: 0, y: 0 };
  const disposeKeys = attachKeyboard(target, state);
  const disposeMouse = attachMouse(target, state, pos);
  let disposed = false;
  return {
    poll: () => consumeEdges(state, cmd),
    mousePos: () => pos,
    dispose: () => {
      if (disposed) return;
      disposed = true;
      disposeKeys();
      disposeMouse();
    },
  };
}
