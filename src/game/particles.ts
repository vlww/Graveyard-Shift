// Transient particle aging for the pure 2D shooter simulation.
//
// PURE TypeScript: no DOM imports, no Three.js imports, no `Math.random`. This
// module ages the renderer-facing transient data the collision layer spawns —
// score popups and kill bursts — so they float, decay, and are removed on a
// fixed lifetime. The renderer (render2d.ts) only reads these; the sim owns
// their motion and removal. Called from `step` on the already-cloned state.
//
// See `.kiro/specs/graveyard-shift/design.md` (render2d: score popups, kill
// bursts) and the design brief §7: "Score popups: Press Start 2P 8px, float up
// at 14px/s, disappear after 0.8s."

import type { GameState } from "./types";

/** Score-popup float speed in px/s (upward). Design brief §7. */
export const POPUP_FLOAT_SPEED = 14;

/**
 * Advance all transient particles by `dt` seconds, MUTATING `s` in place:
 *
 *  - Score popups float UP at `POPUP_FLOAT_SPEED` px/s, their lifetime `t`
 *    counts down, and they are removed once `t <= 0`.
 *  - Kill bursts drift by their velocity, their lifetime `t` counts down, and
 *    they are removed once `t <= 0`.
 *
 * Deterministic and allocation-light: each array is filtered/rebuilt at most
 * once per call (no unbounded allocation in the hot path). A non-finite or
 * non-positive `dt` is a no-op.
 */
export function ageParticles(s: GameState, dt: number): void {
  if (!Number.isFinite(dt) || dt <= 0) return;

  // Score popups: float up, count down, drop the dead ones.
  if (s.scorePopups.length > 0) {
    const alive = [];
    for (const p of s.scorePopups) {
      p.pos.y -= POPUP_FLOAT_SPEED * dt; // float UP
      p.t -= dt;
      if (p.t > 0) alive.push(p);
    }
    s.scorePopups = alive;
  }

  // Kill bursts: drift by velocity, count down, drop the dead ones.
  if (s.bursts.length > 0) {
    const alive = [];
    for (const b of s.bursts) {
      b.pos.x += b.vel.x * dt;
      b.pos.y += b.vel.y * dt;
      b.t -= dt;
      if (b.t > 0) alive.push(b);
    }
    s.bursts = alive;
  }
}
