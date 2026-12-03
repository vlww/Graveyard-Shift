// Keyboard + mouse InputSource (task 14.2, brief §10).
//
// Keys (KeyboardEvent.code): ArrowLeft/KeyA move left, ArrowRight/KeyD move
// right, Space/KeyZ/KeyX fire (held), Enter/Space/Digit1/Numpad1 insert coin
// (edge), KeyC toggle camera (edge), KeyH / Slash ("?") toggle help (edge),
// Escape close help (edge). A primary mouse/pen click outside `[data-ui]`
// overlay elements is recorded in `help.click` for main.ts's click decision
// (src/input/clickDecision.ts); it never inserts a coin by itself. A touch tap
// still inserts a coin, unless it lands on the 3D help button (the scene's hit
// test in `help.test`), which toggles help instead. Space is both fire and
// insertCoin; the sim only reads insertCoin in attract, so that is harmless.
import type { InputCommand, Vec2 } from "../game/types";
import { attachKeyboard } from "./keyboard";
import { consumeEdges, createCommand, createKeyState, MAX_INITIALS_KEYS, requestHelp } from "./keymap";
import { attachMouse, createHelpPointer, type HelpPointer } from "./mouse";
import { createTouch } from "./touch";
import type { InputSource } from "./types";

export type { InputSource } from "./types";
export type { HelpPointer } from "./mouse";

/** An InputSource that also takes help-toggle requests and a help-button hit test. */
export interface HelpInputSource extends InputSource {
  /** Pointer slot: set `.test` (touch help taps); read and clear `.clickPending` / `.hoverMoved`. */
  readonly help: HelpPointer;
  /** Latch a help-toggle edge (e.g. from a UI control outside the 3D scene). */
  requestHelp(): void;
}

export function createKeyboardMouse(
  target: HTMLElement | Window | EventTarget = window,
  help: HelpPointer = createHelpPointer(),
): HelpInputSource {
  const state = createKeyState();
  const cmd: InputCommand = createCommand();
  const pos: Vec2 = { x: 0, y: 0 };
  const disposeKeys = attachKeyboard(target, state);
  const disposeMouse = attachMouse(target, state, pos, help);
  let disposed = false;
  return {
    poll: () => consumeEdges(state, cmd),
    mousePos: () => pos,
    help,
    requestHelp: () => requestHelp(state),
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
): HelpInputSource {
  const help = createHelpPointer();
  const km = createKeyboardMouse(target, help);
  const touch = createTouch(target, help);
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
      cmd.toggleHelp = a.toggleHelp || b.toggleHelp;
      cmd.closeHelp = a.closeHelp || b.closeHelp;
      cmd.openHelpWarning = a.openHelpWarning || b.openHelpWarning;
      cmd.toggleFlash = a.toggleFlash || b.toggleFlash;
      // Keyboard codes first, then touch; "" + "" stays "" (no allocation when idle).
      cmd.initialsKeys = b.initialsKeys === "" ? a.initialsKeys : (a.initialsKeys + b.initialsKeys).slice(0, MAX_INITIALS_KEYS);
      return cmd;
    },
    mousePos: () => km.mousePos(),
    help,
    requestHelp: km.requestHelp,
    dispose: () => {
      km.dispose();
      touch.dispose();
    },
  };
}
