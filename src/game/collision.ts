// Collision resolution for the pure 2D shooter simulation.
//
// PURE TypeScript: no DOM imports, no Three.js imports. `resolveCollisions`
// mutates the passed-in state (it is called from inside `step` on an
// already-cloned state) and pushes side-effect requests onto `events`. See
// `.kiro/specs/graveyard-shift/design.md` (Collision, scoring, lives) and
// requirements 12.4, 13.4, 14.2, 14.3, 22.5.

import type { Bolt, Enemy, GameEvent, GameState, Rect, Shot, Vec2 } from "./types";
import { pointsFor } from "./scoring";
import { REPLAY } from "./replay";

/** White-flash-on-hit duration (seconds) applied to an enemy when a bolt hits. */
export const FLASH_TIME = 0.12;

/**
 * Score-popup lifetime in seconds. The popup floats up and disappears after
 * this long (design brief §7: "disappear after 0.8s"). `ScorePopup.t` counts
 * DOWN from this value; the renderer's alpha is `clamp(t / POPUP_LIFETIME)`.
 */
export const POPUP_LIFETIME = 0.8;

/**
 * Kill-burst particle lifetime in seconds. `Burst.t` counts DOWN from this
 * value; the renderer's alpha is `clamp(t / BURST_LIFETIME)`.
 */
export const BURST_LIFETIME = 0.5;

/** Seconds of blinking invulnerability granted after the player is hit. */
const INVULN_TIME = 2.4;
/** Hit-brownout flicker duration (seconds); see power/brownout mechanic (§8). */
const BROWNOUT_TIME = 0.7;
/**
 * Game-over screen timer start (seconds): 8 s without input returns to attract;
 * its first second is the Replay_Lockout (Requirement 54, supersedes 16.3).
 */
export const GAME_OVER_TIME: number = REPLAY.timeout;

// -- Sprite collision sizes (pixels) -----------------------------------------
//
// Hitboxes match the drawn sprite footprints (design: sprites.ts). Projectiles
// are small boxes centered on their position.

const ENEMY_SIZE: Record<Enemy["kind"], { w: number; h: number }> = {
  ghost: { w: 10, h: 10 },
  bat: { w: 12, h: 7 },
  skull: { w: 10, h: 9 },
};

/** Player lantern footprint (11x11). */
const PLAYER_SIZE = { w: 11, h: 11 };
/** Player bolt footprint (tall and thin). */
const BOLT_SIZE = { w: 2, h: 6 };
/** Enemy shot footprint (small square). */
const SHOT_SIZE = { w: 3, h: 3 };

/** Build an axis-aligned box of size `w`x`h` centered on `pos`. */
function centeredRect(pos: Vec2, w: number, h: number): Rect {
  return { x: pos.x - w / 2, y: pos.y - h / 2, w, h };
}

/** Hitbox for a player bolt. */
export function rectOfBolt(b: Bolt): Rect {
  return centeredRect(b.pos, BOLT_SIZE.w, BOLT_SIZE.h);
}

/** Hitbox for an enemy shot. */
export function rectOfShot(s: Shot): Rect {
  return centeredRect(s.pos, SHOT_SIZE.w, SHOT_SIZE.h);
}

/** Hitbox for an enemy, sized by kind. */
export function rectOfEnemy(e: Enemy): Rect {
  const size = ENEMY_SIZE[e.kind];
  return centeredRect(e.pos, size.w, size.h);
}

/** Hitbox for the player lantern. */
export function rectOfPlayer(pos: Vec2): Rect {
  return centeredRect(pos, PLAYER_SIZE.w, PLAYER_SIZE.h);
}

/** Standard AABB overlap test (true when the two boxes intersect). */
export function aabbOverlap(a: Rect, b: Rect): boolean {
  return (
    a.x < b.x + b.w &&
    a.x + a.w > b.x &&
    a.y < b.y + b.h &&
    a.y + a.h > b.y
  );
}

/** Spawn a floating "+points" popup at `pos` (plain data for the renderer). */
function spawnScorePopup(s: GameState, pos: Vec2, value: number): void {
  s.scorePopups.push({ pos: { x: pos.x, y: pos.y }, value, t: POPUP_LIFETIME });
}

/** Spawn a small pixel-burst from a kill (plain data for the renderer). */
function spawnKillBurst(s: GameState, pos: Vec2): void {
  const count = 8;
  for (let i = 0; i < count; i++) {
    const angle = (Math.PI * 2 * i) / count;
    const speed = 40;
    s.bursts.push({
      pos: { x: pos.x, y: pos.y },
      vel: { x: Math.cos(angle) * speed, y: Math.sin(angle) * speed },
      t: BURST_LIFETIME,
      color: "#ffd27f",
    });
  }
}

/** True when a diving enemy overlaps the player box. */
function diverHitsPlayer(s: GameState, playerRect: Rect): boolean {
  for (const e of s.enemies) {
    if (e.mode === "diving" && aabbOverlap(rectOfEnemy(e), playerRect)) {
      return true;
    }
  }
  return false;
}

/** True when any enemy shot overlaps the player box. */
function anyEnemyShotHitsPlayer(s: GameState, playerRect: Rect): boolean {
  for (const shot of s.enemyShots) {
    if (aabbOverlap(rectOfShot(shot), playerRect)) {
      return true;
    }
  }
  return false;
}

/**
 * Resolve all collisions for this step, mutating `s` in place and appending
 * side-effect requests to `events`.
 *
 * Order (design pseudocode):
 *   1. Player bolts vs enemies — one bolt hits at most one enemy; on a kill,
 *      award points (double when diving), spawn popup + burst, emit events.
 *   2. Enemy shots / divers vs player — only when not invulnerable: lose a life,
 *      clear enemy shots, grant invulnerability, trigger a brownout; game over
 *      at zero lives.
 *
 * Postcondition: no enemy with `hp <= 0` remains in `s.enemies`.
 */
export function resolveCollisions(s: GameState, events: GameEvent[]): void {
  // 1. Player bolts vs enemies. Iterate bolts; each bolt hits at most one enemy.
  const survivingBolts: Bolt[] = [];
  for (const b of s.bolts) {
    const boltRect = rectOfBolt(b);
    let consumed = false;

    for (const e of s.enemies) {
      if (e.hp <= 0) continue; // already dead this step
      if (!aabbOverlap(boltRect, rectOfEnemy(e))) continue;

      e.hp -= 1;
      e.flashT = FLASH_TIME;
      consumed = true; // bolt is removed whether or not the enemy dies

      if (e.hp <= 0) {
        const diving = e.mode === "diving";
        s.score += pointsFor(e, diving);
        spawnScorePopup(s, e.pos, pointsFor(e, diving));
        spawnKillBurst(s, e.pos);
        events.push({ kind: "kill", diving });
        events.push({ kind: "explosionFlash" });
      } else {
        events.push({ kind: "skullHit" });
      }
      break; // one bolt hits at most one enemy
    }

    if (!consumed) survivingBolts.push(b);
  }
  s.bolts = survivingBolts;

  // Remove killed enemies (hp <= 0). Guarantees the postcondition below.
  s.enemies = s.enemies.filter((e) => e.hp > 0);

  // 2. Enemy shots / divers vs player (only while not invulnerable).
  if (s.invuln <= 0) {
    const playerRect = rectOfPlayer(s.player.pos);
    if (anyEnemyShotHitsPlayer(s, playerRect) || diverHitsPlayer(s, playerRect)) {
      s.lives -= 1;
      s.enemyShots = [];
      s.invuln = INVULN_TIME;
      s.brownoutT = BROWNOUT_TIME; // trigger the hit-brownout flicker
      events.push({ kind: "playerHit" });
      if (s.lives <= 0) {
        s.phase = "gameOver";
        s.gameOverT = GAME_OVER_TIME;
        events.push({ kind: "gameOver" });
      }
    }
  }

  // Postcondition: no dead enemy remains.
  // (enforced by the filter above)
}
