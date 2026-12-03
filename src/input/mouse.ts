// Pointer listener: tracks the pointer for camera parallax and records mouse /
// pen clicks and hover for the click decision (polish brief 3 §6,
// Requirement 51).
//
// Mouse and pen: a primary pointerdown no longer inserts a coin. It records
// the press position (NDC) as a one-shot click edge in `HelpPointer`
// (`clickPending` + `click`); `main.ts` raycasts it against the hero machine
// and applies `decideClick` (coin only on the hero in attract, step back /
// step in during a game, help button, joystick / FIRE deterrent). A
// pointermove records the hover position (`pos`) and sets `hoverMoved`, so
// `main.ts` raycasts hover only when something changed.
//
// Clicks on overlay UI are ignored: any element that has (or sits inside) an
// element with a `data-ui` attribute, e.g. the Title_Screen, records nothing.
// Hover over overlay UI sets `hoverUi` (default cursor). On pointerleave the
// last position is kept; the camera rig's own lerp smooths any jump when the
// pointer re-enters.
//
// Touch (pointerType "touch") keeps tap-to-coin (design conflict 11): a tap
// over the 3D help button (`HelpPointer.test`) toggles help, any other tap
// latches the coin edge. Touches never move the parallax position. When
// merged with the touch source the edges are ORed into one poll, so the double
// latch yields a single insertCoin.
import type { Vec2 } from "../game/types";
import { requestCoin, requestHelp, type KeyState } from "./keymap";

/** Shared pointer slot between the input layer and the scene. */
export interface HelpPointer {
  /** NDC (x right, y up, [-1, 1]) -> true when over the help button (touch taps). Null = no button. */
  test: ((ndc: Vec2) => boolean) | null;
  /** A mouse/pen primary press not yet consumed by main.ts. */
  clickPending: boolean;
  /** NDC of the latest mouse/pen primary press. */
  click: Vec2;
  /** A mouse/pen pointermove since main.ts last cleared it. */
  hoverMoved: boolean;
  /** The pointer is over overlay UI (`[data-ui]`). */
  hoverUi: boolean;
}

export function createHelpPointer(): HelpPointer {
  return { test: null, clickPending: false, click: { x: 0, y: 0 }, hoverMoved: false, hoverUi: false };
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
      help.hoverUi = isUiTarget(p.target);
      help.hoverMoved = true;
    }
  };
  const onDown = (e: Event): void => {
    const p = e as unknown as PointerLike;
    if (p.button !== 0 || p.isPrimary === false) return;
    if (isUiTarget(p.target)) return;
    if (p.pointerType === "touch") {
      // Touch keeps tap-to-coin; a tap on the help button toggles help instead.
      if (overHelp(help, p.clientX, p.clientY, scratch)) requestHelp(state);
      else requestCoin(state);
      return;
    }
    // Mouse / pen: record the click for main.ts's decision (never a coin here).
    if (help) {
      normalizePointer(p.clientX, p.clientY, w, h, help.click);
      help.clickPending = true;
    }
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
