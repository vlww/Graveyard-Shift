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
import { createTouch } from "./touch";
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

export { createTouch, touchZones, zoneOf } from "./touch";
export type { TouchZone, TouchZones } from "./touch";

/**
 * Combined keyboard + mouse + touch source (task 18.1). poll() ORs held flags
 * and edges of both sources into one reused command; mousePos() comes from the
 * mouse only (touch never drives parallax).
 *
 * A touch pointerdown latches insertCoin in BOTH sources (mouse.ts keeps
 * tap-to-coin for keyboard/mouse alone). Both are consumed by the same poll and
 * ORed, so one tap yields exactly one insertCoin edge.
 *
 * Wiring notes for main.ts: replace createKeyboardMouse(...) with
 * createInputSource(...) on the same target, and give the canvas container
 * `touch-action: none` (CSS in index.html, or el.style.touchAction) when the
 * target is `window`; createTouch sets it automatically only when the target
 * is an element. Overlay UI that must not insert coins needs `data-ui`.
 */
export function createInputSource(
  target: HTMLElement | Window | EventTarget = window,
): InputSource {
  const km = createKeyboardMouse(target);
  const touch = createTouch(target);
  const cmd: InputCommand = createCommand();
  return {
    poll: () => {
      const a = km.poll();
      const b = touch.poll();
      cmd.moveLeft = a.moveLeft || b.moveLeft;
      cmd.moveRight = a.moveRight || b.moveRight;
      cmd.fire = a.fire || b.fire;
      cmd.insertCoin = a.insertCoin || b.insertCoin;
      cmd.toggleCamera = a.toggleCamera || b.toggleCamera;
      return cmd;
    },
    mousePos: () => km.mousePos(),
    dispose: () => {
      km.dispose();
      touch.dispose();
    },
  };
}
