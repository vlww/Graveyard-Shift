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
/** Keys whose default action (page scrolling) must be suppressed (§10). */
const PREVENT_CODES = new Set(["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Space"]);

export interface KeyState {
  leftMask: number;
  rightMask: number;
  fireMask: number;
  coinEdge: boolean;
  cameraEdge: boolean;
}

export function createKeyState(): KeyState {
  return { leftMask: 0, rightMask: 0, fireMask: 0, coinEdge: false, cameraEdge: false };
}

export function createCommand(): InputCommand {
  return { moveLeft: false, moveRight: false, fire: false, insertCoin: false, toggleCamera: false };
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
  }
}

/** Latch an insert-coin edge from a non-key source (click/tap). */
export function requestCoin(state: KeyState): void {
  state.coinEdge = true;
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
  state.coinEdge = false;
  state.cameraEdge = false;
  return out;
}
