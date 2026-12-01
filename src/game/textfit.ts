// Font-safe text-fitting helper for the pure 2D shooter.
//
// Pure TypeScript: no DOM imports, no Three.js imports. `src/game/` must stay
// deterministic and unit-testable without a canvas, yet fitting text to a width
// requires measuring glyphs. We resolve this by depending only on an abstract
// `TextMeasurer`, not on `CanvasRenderingContext2D` directly. The render2d layer
// (task 9) provides a real measurer backed by a canvas; tests provide a fake.
//
// See `.kiro/specs/graveyard-shift/design.md` (Text-fitting helper) and
// requirements 7.3 (marquee title auto-sized to fit) and 16.1 (attract
// "GRAVEYARD" / "SHIFT" title auto-sized to fit).

/**
 * Abstraction over whatever can measure rendered text width. Kept DOM-free so
 * `src/game/` imports no canvas type.
 *
 * Adapter note: `render2d` (task 9) wraps a real `CanvasRenderingContext2D` as a
 * `TextMeasurer` like so (do NOT import canvas here):
 *
 * ```ts
 * const measurer: TextMeasurer = {
 *   setFont: (font) => { ctx.font = font; },
 *   measureWidth: (text) => ctx.measureText(text).width,
 * };
 * ```
 */
export interface TextMeasurer {
  /** Set the active font, e.g. `"48px Creepster"`. */
  setFont(font: string): void;
  /** Measured width, in pixels, of `text` at the currently set font. */
  measureWidth(text: string): number;
}

/**
 * Return the largest integer pixel size `<= startPx` whose measured width is
 * `<= maxWidth`, decrementing from `startPx` and flooring at 1. On return the
 * measurer's font is left set to the chosen size (`"${size}px ${fontFamily}"`),
 * so a caller can draw immediately without re-setting it.
 *
 * Preconditions: `maxWidth > 0`, `startPx > 0`.
 * Loop invariant: every size already rejected measured wider than `maxWidth`,
 * so the first accepted size is the maximal fitting size.
 *
 * @param measurer   width oracle (canvas-backed in render2d, fake in tests)
 * @param text       the string to fit
 * @param maxWidth   available width in pixels (> 0)
 * @param fontFamily font family name, e.g. `"Creepster"`
 * @param startPx    largest size to try, counting down (> 0)
 */
export function fitText(
  measurer: TextMeasurer,
  text: string,
  maxWidth: number,
  fontFamily: string,
  startPx: number,
): number {
  let size = Math.floor(startPx);
  while (size > 1) {
    measurer.setFont(`${size}px ${fontFamily}`);
    if (measurer.measureWidth(text) <= maxWidth) {
      return size;
    }
    size -= 1;
  }
  // Floor at 1: leave the measurer's font set to the size we return.
  measurer.setFont(`1px ${fontFamily}`);
  return 1;
}
