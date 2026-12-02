/**
 * Pure bloom-blend math (Requirement 25.9). No Three.js, no DOM:
 * `renderer.ts` writes the result into the UnrealBloomPass. The attract view
 * keeps the brief's bloom (Requirement 4.3); the close-up play view blooms a
 * little wider and stronger so the tube glows.
 *
 * Requirement 27.19-27.20 (playtest fixes): threshold 0.9 (was 0.82) in both
 * views, and the play-view bloom is capped at strength 0.6, radius 0.7 (was
 * 0.7 / 0.8), so lit letters keep their edges.
 */

export const BLOOM_ATTRACT = { strength: 0.55, radius: 0.65 } as const;
export const BLOOM_PLAY = { strength: 0.6, radius: 0.7 } as const;
/** UnrealBloomPass threshold in both views (Requirement 27.19). */
export const BLOOM_THRESHOLD = 0.9;

/**
 * Bloom strength/radius for Play_Progress `p`: `q = clamp(p, 0, 1)` (NaN -> 0),
 * then a lerp from the attract values to the play values. Writes into `out`
 * (allocation-free) and returns it.
 */
export function bloomForProgress(
  p: number,
  out: { strength: number; radius: number },
): { strength: number; radius: number } {
  const q = p > 0 ? (p < 1 ? p : 1) : 0; // NaN fails `p > 0` -> 0
  out.strength = BLOOM_ATTRACT.strength + (BLOOM_PLAY.strength - BLOOM_ATTRACT.strength) * q;
  out.radius = BLOOM_ATTRACT.radius + (BLOOM_PLAY.radius - BLOOM_ATTRACT.radius) * q;
  return out;
}
