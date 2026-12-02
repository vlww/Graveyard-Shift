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
// mousePos() is always {0, 0}: touch does not drive camera parallax, so a
// finger dragging between zones never swings the camera.
import type { InputCommand, Vec2 } from "../game/types";
import { createCommand } from "./keymap";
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
    ids.length = last;
    xs.length = last;
  };

  const onDown = (e: Event): void => {
    const p = e as unknown as PointerLike;
    if (p.pointerType !== "touch") return;
    if (isUiTarget(p.target)) return;
    p.preventDefault();
    // A tap on the help button only toggles help (mouse.ts latches that edge):
    // no coin, no move/fire zone.
    if (overHelp(help, p.clientX, p.clientY, scratch)) return;
    const i = indexOf(p.pointerId);
    if (i >= 0) xs[i] = p.clientX;
    else {
      ids.push(p.pointerId);
      xs.push(p.clientX);
    }
    coinEdge = true;
    const z = zoneOf(p.clientX, viewportWidth());
    if (z === "left") tapLeft = true;
    else if (z === "right") tapRight = true;
    else tapFire = true;
  };
  const onMove = (e: Event): void => {
    const p = e as unknown as PointerLike;
    if (p.pointerType !== "touch") return;
    const i = indexOf(p.pointerId);
    if (i >= 0) xs[i] = p.clientX;
  };
  const onUp = (e: Event): void => {
    const p = e as unknown as PointerLike;
    if (p.pointerType !== "touch") return;
    remove(p.pointerId);
  };
  const onBlur = (): void => {
    ids.length = 0;
    xs.length = 0;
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
