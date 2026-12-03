// Pure keyboard reducer (no DOM). Maps KeyboardEvent.code values to held
// actions and edge-triggered actions (brief §10). Kept DOM-free so it can be
// unit and property tested in the node environment.
//
// Held actions use a bitmask per action, one bit per physical key, so releasing
// A while ArrowLeft is still down keeps moveLeft true. Edge actions are latched
// on a fresh keydown (repeat ignored) and cleared by consumeEdges().
import type { InputCommand } from "../game/types";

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
 * Initials entry (Requirement 36.9). These edges are produced in every phase,
 * but the sim reads them only in the "initials" phase, so A/D still move the
 * player in play: there they are held moveLeft/moveRight, and only the
 * initials entry treats a fresh A/D press as a letter cycle. D (like W/Up)
 * steps to the next letter, A (like S/Down) to the previous one; Left/Right
 * arrows move between slots; a fresh fire press (or Enter) confirms.
 */
const CYCLE_UP_CODES = new Set(["ArrowUp", "KeyW", "KeyD"]);
const CYCLE_DOWN_CODES = new Set(["ArrowDown", "KeyS", "KeyA"]);
const SLOT_LEFT_CODES = new Set(["ArrowLeft"]);
const SLOT_RIGHT_CODES = new Set(["ArrowRight"]);
const CONFIRM_CODES = new Set(["Space", "KeyZ", "KeyX", "Enter", "NumpadEnter"]);
/** Keys whose default action (page scrolling) must be suppressed (§10). */
const PREVENT_CODES = new Set(["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Space"]);

export interface KeyState {
  leftMask: number;
  rightMask: number;
  fireMask: number;
  coinEdge: boolean;
  cameraEdge: boolean;
  helpEdge: boolean;
  closeHelpEdge: boolean;
  flashEdge: boolean;
  cycleUpEdge: boolean;
  cycleDownEdge: boolean;
  slotLeftEdge: boolean;
  slotRightEdge: boolean;
  confirmEdge: boolean;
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
    cycleUpEdge: false,
    cycleDownEdge: false,
    slotLeftEdge: false,
    slotRightEdge: false,
    confirmEdge: false,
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
    cycleUp: false,
    cycleDown: false,
    slotLeft: false,
    slotRight: false,
    confirm: false,
  };
}

/** True when the browser default for this key's keydown should be prevented. */
export function shouldPreventDefault(code: string): boolean {
  return PREVENT_CODES.has(code);
}

/** Apply one key transition. `repeat` is KeyboardEvent.repeat (auto-repeat). */
export function applyKey(state: KeyState, code: string, down: boolean, repeat: boolean): void {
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
    if (CYCLE_UP_CODES.has(code)) state.cycleUpEdge = true;
    if (CYCLE_DOWN_CODES.has(code)) state.cycleDownEdge = true;
    if (SLOT_LEFT_CODES.has(code)) state.slotLeftEdge = true;
    if (SLOT_RIGHT_CODES.has(code)) state.slotRightEdge = true;
    if (CONFIRM_CODES.has(code)) state.confirmEdge = true;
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
  out.cycleUp = state.cycleUpEdge;
  out.cycleDown = state.cycleDownEdge;
  out.slotLeft = state.slotLeftEdge;
  out.slotRight = state.slotRightEdge;
  out.confirm = state.confirmEdge;
  state.cycleUpEdge = false;
  state.cycleDownEdge = false;
  state.slotLeftEdge = false;
  state.slotRightEdge = false;
  state.confirmEdge = false;
  state.coinEdge = false;
  state.cameraEdge = false;
  state.helpEdge = false;
  state.closeHelpEdge = false;
  state.flashEdge = false;
  return out;
}
