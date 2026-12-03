// Pure keyboard reducer (no DOM). Maps KeyboardEvent.code values to held
// actions and edge-triggered actions (brief §10). Kept DOM-free so it can be
// unit and property tested in the node environment.
//
// Held actions use a bitmask per action, one bit per physical key, so releasing
// A while ArrowLeft is still down keeps moveLeft true. Edge actions are latched
// on a fresh keydown (repeat ignored) and cleared by consumeEdges().
import type { InputCommand, Phase } from "../game/types";

const BIT: Record<string, number> = {
  ArrowLeft: 1,
  KeyA: 2,
  ArrowRight: 1,
  KeyD: 2,
  Space: 1,
  KeyZ: 2,
  KeyX: 4,
};

const LEFT_CODES = new Set(["ArrowLeft", "KeyA"]);
const RIGHT_CODES = new Set(["ArrowRight", "KeyD"]);
const FIRE_CODES = new Set(["Space", "KeyZ", "KeyX"]);
const COIN_CODES = new Set(["Enter", "NumpadEnter", "Space", "Digit1", "Numpad1"]);
const CAMERA_CODES = new Set(["KeyC"]);
/** H and "?" (Shift+Slash; the code is Slash) toggle help (Requirement 30). */
const HELP_CODES = new Set(["KeyH", "Slash"]);
/** F toggles Reduce_Flashing (Requirement 50.4). */
const FLASH_CODES = new Set(["KeyF"]);
/** Escape closes an open help page. */
const CLOSE_HELP_CODES = new Set(["Escape"]);
/**
 * Initials entry (Requirement 52, design §7): named keys by KeyboardEvent.code.
 * Letters and digits come from KeyboardEvent.key (see `initialsCodeFor`).
 */
const INITIALS_NAMED: Record<string, string> = {
  Backspace: "\b",
  Enter: "\n",
  NumpadEnter: "\n",
  Space: " ",
  ArrowUp: "^",
  ArrowDown: "v",
  ArrowLeft: "<",
  ArrowRight: ">",
};
/** Most initials key codes kept per poll; extra presses in one frame are dropped. */
export const MAX_INITIALS_KEYS = 8;
/** Keys whose default action (page scrolling) must be suppressed (§10). */
/** Backspace joins them so it never navigates back during the initials entry (Requirement 52.3). */
const PREVENT_CODES = new Set(["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Space", "Backspace"]);

export interface KeyState {
  leftMask: number;
  rightMask: number;
  fireMask: number;
  coinEdge: boolean;
  cameraEdge: boolean;
  helpEdge: boolean;
  closeHelpEdge: boolean;
  flashEdge: boolean;
  /** Initials key codes typed since the last consumeEdges, in order (<= 8). */
  initialsKeys: string;
}

export function createKeyState(): KeyState {
  return {
    leftMask: 0,
    rightMask: 0,
    fireMask: 0,
    coinEdge: false,
    cameraEdge: false,
    helpEdge: false,
    closeHelpEdge: false,
    flashEdge: false,
    initialsKeys: "",
  };
}

export function createCommand(): InputCommand {
  return {
    moveLeft: false,
    moveRight: false,
    fire: false,
    insertCoin: false,
    toggleCamera: false,
    toggleHelp: false,
    closeHelp: false,
    openHelpWarning: false,
    toggleFlash: false,
    initialsKeys: "",
  };
}

/** True when the browser default for this key's keydown should be prevented. */
export function shouldPreventDefault(code: string): boolean {
  return PREVENT_CODES.has(code);
}

/**
 * The initials key code of one keydown, or null. Letters and digits use
 * `key` (KeyboardEvent.key, so the printed layout wins), upper-cased; when
 * `key` is not A-Z / 0-9 (a non-Latin layout, AZERTY's unshifted digit row,
 * Numpad without NumLock) the physical `code` (KeyA..KeyZ, Digit0..9,
 * Numpad0..9) is the fallback. Backspace, Enter, Space, and the arrows map by
 * `code`. A press with Ctrl, Meta, or Alt held types nothing.
 */
export function initialsCodeFor(code: string, key: string | undefined, modifier: boolean): string | null {
  if (modifier) return null;
  const named = INITIALS_NAMED[code];
  if (named !== undefined) return named;
  if (typeof key === "string" && key.length === 1) {
    const k = key.toUpperCase();
    if ((k >= "A" && k <= "Z") || (k >= "0" && k <= "9")) return k;
  }
  if (code.length === 4 && code.startsWith("Key")) {
    const k = code[3]!;
    if (k >= "A" && k <= "Z") return k;
  }
  if (code.length === 6 && code.startsWith("Digit")) {
    const k = code[5]!;
    if (k >= "0" && k <= "9") return k;
  }
  if (code.length === 7 && code.startsWith("Numpad")) {
    const k = code[6]!;
    if (k >= "0" && k <= "9") return k;
  }
  return null;
}
/** Append one initials key code (dropped once MAX_INITIALS_KEYS are queued). */
export function pushInitialsKey(state: KeyState, ch: string): void {
  if (state.initialsKeys.length < MAX_INITIALS_KEYS) state.initialsKeys += ch;
}
/**
 * Apply one key transition. `repeat` is KeyboardEvent.repeat (auto-repeat).
 * `key` (KeyboardEvent.key) and `modifier` (Ctrl, Meta, or Alt held) only
 * affect the initials key codes.
 */
export function applyKey(
  state: KeyState,
  code: string,
  down: boolean,
  repeat: boolean,
  key?: string,
  modifier = false,
): void {
  const bit = BIT[code] ?? 0;
  if (LEFT_CODES.has(code)) state.leftMask = down ? state.leftMask | bit : state.leftMask & ~bit;
  if (RIGHT_CODES.has(code)) state.rightMask = down ? state.rightMask | bit : state.rightMask & ~bit;
  if (FIRE_CODES.has(code)) state.fireMask = down ? state.fireMask | bit : state.fireMask & ~bit;
  if (down && !repeat) {
    if (COIN_CODES.has(code)) state.coinEdge = true;
    if (CAMERA_CODES.has(code)) state.cameraEdge = true;
    if (HELP_CODES.has(code)) state.helpEdge = true;
    if (CLOSE_HELP_CODES.has(code)) state.closeHelpEdge = true;
    if (FLASH_CODES.has(code)) state.flashEdge = true;
    const ch = initialsCodeFor(code, key, modifier);
    if (ch !== null) pushInitialsKey(state, ch);
  }
}

/** Latch an insert-coin edge from a non-key source (click/tap). */
export function requestCoin(state: KeyState): void {
  state.coinEdge = true;
}

/** Latch a help-toggle edge from a non-key source (the 3D button, the marker). */
export function requestHelp(state: KeyState): void {
  state.helpEdge = true;
}

/** Release every held key (window blur / tab hidden), so nothing sticks. */
export function clearHeld(state: KeyState): void {
  state.leftMask = 0;
  state.rightMask = 0;
  state.fireMask = 0;
}

/**
 * Write the current command into `out` (no allocation) and clear the edge
 * flags, so each edge is reported by exactly one call. Returns `out`.
 */
export function consumeEdges(state: KeyState, out: InputCommand): InputCommand {
  out.moveLeft = state.leftMask !== 0;
  out.moveRight = state.rightMask !== 0;
  out.fire = state.fireMask !== 0;
  out.insertCoin = state.coinEdge;
  out.toggleCamera = state.cameraEdge;
  out.toggleHelp = state.helpEdge;
  out.closeHelp = state.closeHelpEdge;
  // Set by main.ts from the Deterrent_Counter after the poll; never from keys.
  out.openHelpWarning = false;
  out.toggleFlash = state.flashEdge;
  // A string copy, not an allocation: "" stays "" on idle frames.
  out.initialsKeys = state.initialsKeys;
  state.initialsKeys = "";
  state.coinEdge = false;
  state.cameraEdge = false;
  state.helpEdge = false;
  state.closeHelpEdge = false;
  state.flashEdge = false;
  return out;
}
/**
 * Mask game controls for the phase (Requirement 52.9, design §7 conflict 1).
 * During Initials_Entry typed letters must not act as controls, so this
 * clears moveLeft, moveRight, fire, insertCoin, toggleCamera, toggleHelp, and
 * toggleFlash and keeps initialsKeys and closeHelp. Every other phase is the
 * identity. The single place main.ts masks typed keys; mutates and returns `cmd`.
 */
export function maskForPhase(cmd: InputCommand, phase: Phase): InputCommand {
  if (phase !== "initials") return cmd;
  cmd.moveLeft = false;
  cmd.moveRight = false;
  cmd.fire = false;
  cmd.insertCoin = false;
  cmd.toggleCamera = false;
  cmd.toggleHelp = false;
  cmd.toggleFlash = false;
  return cmd;
}
