// Scoring rules for the pure 2D shooter simulation.
//
// Pure TypeScript: no DOM imports, no Three.js imports. These helpers compute
// point values from game data and are consumed by the collision/step layers.
// See `.kiro/specs/graveyard-shift/design.md` (Collision, scoring, lives) and
// requirements 13.4 (diving doubles), 13.6 (wave-clear bonus), 14.5.

import type { Enemy, EnemyKind } from "./types";

/** Base point value per enemy kind (requirement 13.1). */
const BASE_POINTS: Record<EnemyKind, number> = {
  ghost: 100,
  bat: 150,
  skull: 300,
};

/**
 * Point value awarded for destroying `enemy`. A diving enemy scores double its
 * base value (requirement 13.4).
 */
export function pointsFor(enemy: Enemy, diving: boolean): number {
  const base = BASE_POINTS[enemy.kind];
  return diving ? base * 2 : base;
}

/**
 * Bonus awarded when a wave is cleared: `500 * wave` (requirement 13.6).
 */
export function waveClearBonus(wave: number): number {
  return 500 * wave;
}
