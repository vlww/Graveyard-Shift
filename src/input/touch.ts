// Touch InputSource (task 18.1, brief §10: "Touch: the left and right thirds of
// the screen move, the middle fires"; "Insert coin (... click/tap in attract)").
//
// Active touch pointers (pointerType === "touch") are tracked by pointerId with
// their current clientX. Each poll() maps them onto screen thirds with the pure
// touchZones(): any touch in the left third holds moveLeft, any in the right
// third holds moveRight, any in the middle third holds fire. Several fingers
// combine (e.g. hold left and middle to strafe while firing).
//
// Every new touch also latches:
//  - an insertCoin edge (tap in attract inserts a coin; the sim ignores
//    insertCoin outside attract), and
//  - its starting zone for one poll, so a tap shorter than a frame still moves
//    or fires once instead of being lost.
//
// Touches on overlay UI (`[data-ui]`) are ignored. The browser's own gestures
// (scroll, pinch, double-tap zoom) are blocked with `touch-action: none` on the
// target element when it has a style, plus preventDefault on touch pointerdown.
// When the target is `window`, the page must set `touch-action: none` on the
// canvas container itself (see wiring notes in index.ts).
//
// Initials entry (Requirement 36.9; read by the sim only in that phase, so
// these edges change nothing in play): a short tap in the left / right third
// moves to the previous / next slot, a short tap in the middle steps the
// letter forward, a vertical swipe anywhere (>= 40 px) cycles up (swipe up) or
// down (swipe down), and holding the middle for 0.5 s acts as Enter (advance,
// or submit on slot 3; Requirement 52.10). Gestures arrive as initials key
// codes ("<", ">", "^", "v", "\n") in `initialsKeys`. Auto-confirm
// after 25 s idle covers everything else.
//
// mousePos() is always {0, 0}: touch does not drive camera parallax, so a
// finger dragging between zones never swings the camera.
import type { InputCommand, Vec2 } from "../game/types";
import { createCommand, MAX_INITIALS_KEYS } from "./keymap";
import { isUiTarget, overHelp, type HelpPointer } from "./mouse";
import type { InputSource } from "./types";

export type TouchZone = "left" | "fire" | "right";

export interface TouchZones {
  left: boolean;
  right: boolean;
  fire: boolean;
}

/**
 * Zone of a client-space x on a screen `width` px wide. Left third is
 * x < w/3, right third is x > 2w/3, everything else (both boundaries
 * included, and non-finite x) is the middle "fire" third. A non-positive
 * width is treated as 1.
 */
export function zoneOf(x: number, width: number): TouchZone {
  const w = width > 0 ? width : 1;
  if (x < w / 3) return "left";
  if (x > (2 * w) / 3) return "right";
  return "fire";
}

/**
 * Pure zone reduction: which actions the touches at `xs` hold on a screen
 * `width` px wide. Reads the first `count` entries (default xs.length).
 * Writes into `out` (no allocation when provided) and returns it.
 */
export function touchZones(
  xs: ArrayLike<number>,
  width: number,
  out: TouchZones = { left: false, right: false, fire: false },
  count: number = xs.length,
): TouchZones {
  out.left = false;
  out.right = false;
  out.fire = false;
  for (let i = 0; i < count; i++) {
    const z = zoneOf(xs[i], width);
    if (z === "left") out.left = true;
    else if (z === "right") out.right = true;
    else out.fire = true;
  }
  return out;
}

/** Initials touch gestures: swipe threshold (px) and hold-to-confirm time (s). */
export const INITIALS_TOUCH = { swipePx: 40, tapSeconds: 0.5, holdSeconds: 0.5 } as const;

export type InitialsTouchAction = "slotLeft" | "slotRight" | "cycleUp" | "cycleDown" | null;

/**
 * Pure: the initials action of a finished touch that started in `zone`, moved
 * `dy` px vertically (screen y, down positive) and lasted `seconds`. A swipe
 * beats a tap; a long press gives nothing here (the hold confirms in poll()).
 */
export function initialsTouchAction(zone: TouchZone, dy: number, seconds: number): InitialsTouchAction {
  if (Number.isFinite(dy) && Math.abs(dy) >= INITIALS_TOUCH.swipePx) return dy < 0 ? "cycleUp" : "cycleDown";
  if (!(seconds < INITIALS_TOUCH.tapSeconds)) return null;
  if (zone === "left") return "slotLeft";
  if (zone === "right") return "slotRight";
  return "cycleUp";
}

function nowSeconds(): number {
  const p = (globalThis as { performance?: { now(): number } }).performance;
  return p ? p.now() / 1000 : Date.now() / 1000;
}

interface PointerLike {
  pointerId: number;
  pointerType?: string;
  clientX: number;
  clientY: number;
  target: EventTarget | null;
  preventDefault(): void;
}

function viewportWidth(): number {
  return (globalThis as { innerWidth?: number }).innerWidth ?? 1;
}

/** Touch-only InputSource. Mouse/pen pointers are ignored. */
export function createTouch(
  target: HTMLElement | Window | EventTarget = window,
  help?: HelpPointer,
): InputSource {
  const scratch: Vec2 = { x: 0, y: 0 };
  // Parallel arrays (no per-frame allocation): active pointer ids and their x.
  const ids: number[] = [];
  const xs: number[] = [];
  // Per-pointer gesture start (parallel to ids): zone, y, time, and whether a
  // hold already confirmed.
  const startZone: TouchZone[] = [];
  const startY: number[] = [];
  const startT: number[] = [];
  const lastY: number[] = [];
  const held: boolean[] = [];
  // Initials key codes from touch gestures since the last poll (<= 8, in order).
  let keys = "";
  const pushKey = (ch: string): void => {
    if (keys.length < MAX_INITIALS_KEYS) keys += ch;
  };
  const zones: TouchZones = { left: false, right: false, fire: false };
  const cmd: InputCommand = createCommand();
  const zero: Vec2 = { x: 0, y: 0 };
  let coinEdge = false;
  let tapLeft = false;
  let tapRight = false;
  let tapFire = false;

  const indexOf = (id: number): number => {
    for (let i = 0; i < ids.length; i++) if (ids[i] === id) return i;
    return -1;
  };
  const remove = (id: number): void => {
    const i = indexOf(id);
    if (i < 0) return;
    const last = ids.length - 1;
    ids[i] = ids[last];
    xs[i] = xs[last];
    startZone[i] = startZone[last]!;
    startY[i] = startY[last]!;
    startT[i] = startT[last]!;
    lastY[i] = lastY[last]!;
    held[i] = held[last]!;
    ids.length = last;
    xs.length = last;
    startZone.length = last;
    startY.length = last;
    startT.length = last;
    lastY.length = last;
    held.length = last;
  };

  const onDown = (e: Event): void => {
    const p = e as unknown as PointerLike;
    if (p.pointerType !== "touch") return;
    if (isUiTarget(p.target)) return;
    p.preventDefault();
    // A tap on the help button only toggles help (mouse.ts latches that edge):
    // no coin, no move/fire zone.
    if (overHelp(help, p.clientX, p.clientY, scratch)) return;
    const z = zoneOf(p.clientX, viewportWidth());
    const i = indexOf(p.pointerId);
    if (i >= 0) {
      xs[i] = p.clientX;
      startZone[i] = z;
      startY[i] = p.clientY;
      lastY[i] = p.clientY;
      startT[i] = nowSeconds();
      held[i] = false;
    } else {
      ids.push(p.pointerId);
      xs.push(p.clientX);
      startZone.push(z);
      startY.push(p.clientY);
      lastY.push(p.clientY);
      startT.push(nowSeconds());
      held.push(false);
    }
    coinEdge = true;
    if (z === "left") tapLeft = true;
    else if (z === "right") tapRight = true;
    else tapFire = true;
  };
  const onMove = (e: Event): void => {
    const p = e as unknown as PointerLike;
    if (p.pointerType !== "touch") return;
    const i = indexOf(p.pointerId);
    if (i >= 0) {
      xs[i] = p.clientX;
      lastY[i] = p.clientY;
    }
  };
  const onUp = (e: Event): void => {
    const p = e as unknown as PointerLike;
    if (p.pointerType !== "touch") return;
    const i = indexOf(p.pointerId);
    if (i >= 0 && !held[i] && e.type === "pointerup") {
      const y = Number.isFinite(p.clientY) ? p.clientY : lastY[i]!;
      const a = initialsTouchAction(startZone[i]!, y - startY[i]!, nowSeconds() - startT[i]!);
      if (a === "cycleUp") pushKey("^");
      else if (a === "cycleDown") pushKey("v");
      else if (a === "slotLeft") pushKey("<");
      else if (a === "slotRight") pushKey(">");
    }
    remove(p.pointerId);
  };
  const onBlur = (): void => {
    ids.length = 0;
    xs.length = 0;
    startZone.length = 0;
    startY.length = 0;
    startT.length = 0;
    lastY.length = 0;
    held.length = 0;
  };

  const style = (target as { style?: { touchAction?: string } }).style;
  const prevTouchAction = style ? style.touchAction : undefined;
  if (style) style.touchAction = "none";

  target.addEventListener("pointerdown", onDown);
  target.addEventListener("pointermove", onMove);
  target.addEventListener("pointerup", onUp);
  target.addEventListener("pointercancel", onUp);
  target.addEventListener("blur", onBlur);

  let disposed = false;
  return {
    poll: () => {
      touchZones(xs, viewportWidth(), zones);
      cmd.moveLeft = zones.left || tapLeft;
      cmd.moveRight = zones.right || tapRight;
      cmd.fire = zones.fire || tapFire;
      cmd.insertCoin = coinEdge;
      cmd.toggleCamera = false;
      // Hold the middle (without swiping) for holdSeconds: Enter (advance, or
      // submit on slot 3; Requirement 52.10), once per touch.
      const t = nowSeconds();
      for (let i = 0; i < ids.length; i++) {
        if (held[i] || startZone[i] !== "fire") continue;
        if (Math.abs(lastY[i]! - startY[i]!) >= INITIALS_TOUCH.swipePx) continue;
        if (t - startT[i]! >= INITIALS_TOUCH.holdSeconds) {
          held[i] = true;
          pushKey("\n");
        }
      }
      cmd.initialsKeys = keys;
      keys = "";
      coinEdge = tapLeft = tapRight = tapFire = false;
      return cmd;
    },
    mousePos: () => zero,
    dispose: () => {
      if (disposed) return;
      disposed = true;
      target.removeEventListener("pointerdown", onDown);
      target.removeEventListener("pointermove", onMove);
      target.removeEventListener("pointerup", onUp);
      target.removeEventListener("pointercancel", onUp);
      target.removeEventListener("blur", onBlur);
      if (style) style.touchAction = prevTouchAction ?? "";
      onBlur();
    },
  };
}
