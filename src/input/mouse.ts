// Pointer listener: tracks the pointer for camera parallax and turns a primary
// click/tap into an insert-coin edge ("click/tap in attract", brief §10).
//
// Clicks on overlay UI are ignored: any element that has (or sits inside) an
// element with a `data-ui` attribute, e.g. the Title_Screen, does not insert
// a coin. On pointerleave the last position is kept; the camera rig's own lerp
// smooths any jump when the pointer re-enters.
//
// Touch pointers (pointerType "touch") do not move the parallax position, so a
// finger dragging between touch zones never swings the camera. A touch
// pointerdown still latches the coin edge here (keeps tap-to-coin working with
// keyboard/mouse alone); when merged with the touch source the edges are ORed
// into one poll, so the double latch yields a single insertCoin.
//
// Help button gate (Requirement 30.2-30.3): the scene registers a hit test
// (`HelpPointer.test`, a raycast against the 3D help button in NDC). A primary
// pointerdown over the button latches a help-toggle edge INSTEAD of a coin; a
// pointermove updates `HelpPointer.hover` (the scene shows a pointer cursor).
//
// Painted-controls gate (polish brief 3 §4, Requirement 49): the scene also
// registers `HelpPointer.control`, a raycast against the hero joystick and
// FIRE button that returns null outside the Play_View or in attract. A mouse
// or pen pointerdown on a control calls `onControl` (press, buzz, deterrent)
// and latches NOTHING, so the click never inserts a coin, moves, or fires.
// Touch keeps tap-to-coin. `controlHover` drives the pointer cursor.
import type { Vec2 } from "../game/types";
import { requestCoin, requestHelp, type KeyState } from "./keymap";

/** Which painted control a pointer is over. */
export type ControlHit = "stick" | "fire" | null;

/** Shared help-button hit-test slot (set by the scene once the button exists). */
export interface HelpPointer {
  /** NDC (x right, y up, [-1, 1]) -> true when over the help button. Null = no button. */
  test: ((ndc: Vec2) => boolean) | null;
  /** Last pointermove result (mouse/pen only). */
  hover: boolean;
  /** NDC -> the painted control under the pointer, or null (also when clicks on them are off). */
  control: ((ndc: Vec2) => ControlHit) | null;
  /** Last pointermove result for `control` (mouse/pen only). */
  controlHover: boolean;
  /** Called on a mouse/pen primary press over a control (instead of a coin). */
  onControl: ((hit: "stick" | "fire") => void) | null;
}

export function createHelpPointer(): HelpPointer {
  return { test: null, hover: false, control: null, controlHover: false, onControl: null };
}

/** True when the pointer at client (x, y) is over the help button. Writes `scratch`. */
export function overHelp(help: HelpPointer | undefined, clientX: number, clientY: number, scratch: Vec2): boolean {
  if (!help || !help.test) return false;
  const g = globalThis as { innerWidth?: number; innerHeight?: number };
  normalizePointer(clientX, clientY, g.innerWidth ?? 1, g.innerHeight ?? 1, scratch);
  return help.test(scratch);
}

/**
 * Normalize a client-space pointer position to [-1, 1] (x right-positive,
 * y up-positive) relative to a `width` x `height` viewport. Writes into `out`.
 */
export function normalizePointer(
  clientX: number,
  clientY: number,
  width: number,
  height: number,
  out: Vec2,
): Vec2 {
  const w = width > 0 ? width : 1;
  const h = height > 0 ? height : 1;
  const x = (clientX / w) * 2 - 1;
  const y = 1 - (clientY / h) * 2;
  out.x = x < -1 ? -1 : x > 1 ? 1 : x;
  out.y = y < -1 ? -1 : y > 1 ? 1 : y;
  return out;
}

/** True if the event target is overlay UI (element with/inside `[data-ui]`). */
export function isUiTarget(target: EventTarget | null): boolean {
  const el = target as { closest?: (sel: string) => unknown } | null;
  return !!el && typeof el.closest === "function" && el.closest("[data-ui]") != null;
}

interface PointerLike {
  clientX: number;
  clientY: number;
  button: number;
  isPrimary?: boolean;
  pointerType?: string;
  target: EventTarget | null;
}

function viewportSize(): { w: number; h: number } {
  const g = globalThis as { innerWidth?: number; innerHeight?: number };
  return { w: g.innerWidth ?? 1, h: g.innerHeight ?? 1 };
}

/** Attach pointer listeners to `target`, writing into `pos`. Returns dispose. */
export function attachMouse(
  target: EventTarget,
  state: KeyState,
  pos: Vec2,
  help?: HelpPointer,
): () => void {
  const scratch: Vec2 = { x: 0, y: 0 };
  let w = 1;
  let h = 1;
  const refreshSize = (): void => {
    const s = viewportSize();
    w = s.w;
    h = s.h;
  };
  refreshSize();
  const onMove = (e: Event): void => {
    const p = e as unknown as PointerLike;
    if (p.pointerType === "touch") return;
    normalizePointer(p.clientX, p.clientY, w, h, pos);
    if (help) {
      const ui = isUiTarget(p.target);
      help.hover = !ui && help.test !== null && help.test(pos);
      help.controlHover = !ui && !help.hover && help.control !== null && help.control(pos) !== null;
    }
  };
  const onDown = (e: Event): void => {
    const p = e as unknown as PointerLike;
    if (p.button !== 0 || p.isPrimary === false) return;
    if (isUiTarget(p.target)) return;
    // Over the help button: toggle help, never insert a coin.
    if (overHelp(help, p.clientX, p.clientY, scratch)) {
      requestHelp(state);
      return;
    }
    // Over the joystick or FIRE (mouse/pen): react, never insert a coin.
    if (help && help.control && p.pointerType !== "touch") {
      const hit = help.control(normalizePointer(p.clientX, p.clientY, w, h, scratch));
      if (hit !== null) {
        help.onControl?.(hit);
        return;
      }
    }
    requestCoin(state);
  };
  const win = typeof window !== "undefined" ? window : undefined;

  target.addEventListener("pointermove", onMove);
  target.addEventListener("pointerdown", onDown);
  win?.addEventListener("resize", refreshSize);

  return () => {
    target.removeEventListener("pointermove", onMove);
    target.removeEventListener("pointerdown", onDown);
    win?.removeEventListener("resize", refreshSize);
  };
}
