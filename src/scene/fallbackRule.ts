// Fallback_Rule (Requirement 57.11-57.12, design "Deployment and judging
// readiness"). Pure: no DOM, no Three.js. main.ts feeds it the WebGL check,
// the viewport size, and the coarse-pointer media query once at start.

/** Below this viewport width the game is too cramped. */
export const SMALL_WIDTH = 700;
/** Below this viewport height the game is too cramped. */
export const SMALL_HEIGHT = 420;
/** A coarse pointer with a viewport short side below this is a phone. */
export const PHONE_SHORT_SIDE = 600;

export type FallbackKind = "none" | "webgl" | "small";

export interface FallbackInputs {
  readonly webgl: boolean;
  readonly width: number;
  readonly height: number;
  readonly coarsePointer: boolean;
}

/** An unreadable dimension (non-finite or non-positive) never blocks. */
function dim(v: number): number {
  return Number.isFinite(v) && v > 0 ? v : Infinity;
}

/** Which fallback, if any, to show before starting the scene. */
export function shouldShowFallback(inp: FallbackInputs): FallbackKind {
  if (inp.webgl !== true) return "webgl";
  const w = dim(inp.width);
  const h = dim(inp.height);
  if (w < SMALL_WIDTH || h < SMALL_HEIGHT) return "small";
  if (inp.coarsePointer === true && Math.min(w, h) < PHONE_SHORT_SIDE) return "small";
  return "none";
}
