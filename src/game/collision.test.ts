// Unit tests for collision resolution (task 3.4).
//
// aabbOverlap uses strict inequalities, so rects that merely touch along an
// edge do NOT overlap. resolveCollisions mutates the state it is given.
import { describe, it, expect } from "vitest";
import { aabbOverlap, resolveCollisions, FLASH_TIME, POPUP_LIFETIME } from "./collision";
import { createInitialState } from "./state";
import type { Enemy, EnemyKind, EnemyMode, GameEvent, GameState, Rect } from "./types";

function enemy(kind: EnemyKind, x: number, y: number, mode: EnemyMode = "formation"): Enemy {
  return {
    kind,
    hp: kind === "skull" ? 2 : 1,
    pos: { x, y },
    homeCol: 0,
    homeRow: 0,
    mode,
    flashT: 0,
    fireT: 0,
    pathT: 0,
    zigzag: 0,
  };
}

function playingState(): GameState {
  const s = createInitialState();
  s.phase = "playing";
  return s;
}

describe("aabbOverlap", () => {
  const a: Rect = { x: 0, y: 0, w: 10, h: 10 };

  it("detects overlapping rects (symmetric)", () => {
    const b: Rect = { x: 5, y: 5, w: 10, h: 10 };
    expect(aabbOverlap(a, b)).toBe(true);
    expect(aabbOverlap(b, a)).toBe(true);
  });

  it("treats touching edges as not overlapping", () => {
    expect(aabbOverlap(a, { x: 10, y: 0, w: 10, h: 10 })).toBe(false); // right edge
    expect(aabbOverlap(a, { x: -10, y: 0, w: 10, h: 10 })).toBe(false); // left edge
    expect(aabbOverlap(a, { x: 0, y: 10, w: 10, h: 10 })).toBe(false); // bottom edge
    expect(aabbOverlap(a, { x: 10, y: 10, w: 10, h: 10 })).toBe(false); // corner
  });

  it("is false when separated on x only", () => {
    expect(aabbOverlap(a, { x: 20, y: 0, w: 10, h: 10 })).toBe(false);
  });

  it("is false when separated on y only", () => {
    expect(aabbOverlap(a, { x: 0, y: 20, w: 10, h: 10 })).toBe(false);
  });

  it("detects containment in either direction", () => {
    const inner: Rect = { x: 2, y: 2, w: 3, h: 3 };
    expect(aabbOverlap(a, inner)).toBe(true);
    expect(aabbOverlap(inner, a)).toBe(true);
  });

  it("handles zero-size rects consistently with strict inequalities", () => {
    // A degenerate point/segment strictly inside a box overlaps it.
    expect(aabbOverlap(a, { x: 5, y: 5, w: 0, h: 0 })).toBe(true);
    expect(aabbOverlap(a, { x: 5, y: 5, w: 0, h: 4 })).toBe(true);
    // On the box's edge it does not.
    expect(aabbOverlap(a, { x: 10, y: 5, w: 0, h: 0 })).toBe(false);
    expect(aabbOverlap(a, { x: 0, y: 5, w: 0, h: 0 })).toBe(false);
    // Two coincident zero-size rects never overlap.
    expect(aabbOverlap({ x: 5, y: 5, w: 0, h: 0 }, { x: 5, y: 5, w: 0, h: 0 })).toBe(false);
  });
});

describe("resolveCollisions: bolts vs enemies", () => {
  it("a bolt kills an overlapping ghost", () => {
    const s = playingState();
    s.enemies = [enemy("ghost", 100, 50)];
    s.bolts = [{ pos: { x: 100, y: 50 } }];
    const events: GameEvent[] = [];
    resolveCollisions(s, events);

    expect(s.score).toBe(100);
    expect(s.enemies).toHaveLength(0);
    expect(s.bolts).toHaveLength(0);
    expect(events).toContainEqual({ kind: "kill", diving: false });
    expect(events).toContainEqual({ kind: "explosionFlash" });
    expect(s.scorePopups).toHaveLength(1);
    expect(s.scorePopups[0]).toMatchObject({ value: 100, t: POPUP_LIFETIME, pos: { x: 100, y: 50 } });
    expect(s.bursts.length).toBeGreaterThan(0);
  });

  it("a diving bat kill scores double (300)", () => {
    const s = playingState();
    s.enemies = [enemy("bat", 100, 120, "diving")];
    s.bolts = [{ pos: { x: 100, y: 120 } }];
    const events: GameEvent[] = [];
    resolveCollisions(s, events);

    expect(s.score).toBe(300);
    expect(events).toContainEqual({ kind: "kill", diving: true });
    expect(s.scorePopups[0].value).toBe(300);
  });

  it("a skull survives the first hit and dies on the second", () => {
    const s = playingState();
    s.enemies = [enemy("skull", 100, 50)];
    s.bolts = [{ pos: { x: 100, y: 50 } }];
    const events1: GameEvent[] = [];
    resolveCollisions(s, events1);

    expect(s.enemies).toHaveLength(1);
    expect(s.enemies[0].hp).toBe(1);
    expect(s.enemies[0].flashT).toBe(FLASH_TIME);
    expect(events1).toEqual([{ kind: "skullHit" }]);
    expect(s.score).toBe(0);
    expect(s.bolts).toHaveLength(0);

    s.bolts = [{ pos: { x: 100, y: 50 } }];
    const events2: GameEvent[] = [];
    resolveCollisions(s, events2);
    expect(s.enemies).toHaveLength(0);
    expect(s.score).toBe(300);
    expect(events2).toContainEqual({ kind: "kill", diving: false });
  });

  it("one bolt hits at most one enemy", () => {
    const s = playingState();
    s.enemies = [enemy("ghost", 100, 50), enemy("ghost", 101, 50)];
    s.bolts = [{ pos: { x: 100, y: 50 } }];
    const events: GameEvent[] = [];
    resolveCollisions(s, events);

    expect(s.enemies).toHaveLength(1);
    expect(s.score).toBe(100);
    expect(events.filter((e) => e.kind === "kill")).toHaveLength(1);
  });

  it("a bolt that misses survives", () => {
    const s = playingState();
    s.enemies = [enemy("ghost", 100, 50)];
    s.bolts = [{ pos: { x: 200, y: 50 } }];
    resolveCollisions(s, []);
    expect(s.bolts).toHaveLength(1);
    expect(s.enemies).toHaveLength(1);
  });

  it("postcondition: no enemy with hp <= 0 remains", () => {
    const s = playingState();
    s.enemies = [
      enemy("ghost", 40, 40),
      enemy("bat", 80, 40),
      enemy("skull", 120, 40),
      enemy("ghost", 160, 40),
    ];
    s.bolts = [
      { pos: { x: 40, y: 40 } },
      { pos: { x: 80, y: 40 } },
      { pos: { x: 120, y: 40 } },
    ];
    resolveCollisions(s, []);
    expect(s.enemies.every((e) => e.hp > 0)).toBe(true);
    expect(s.enemies.map((e) => e.kind)).toEqual(["skull", "ghost"]);
  });
});

describe("resolveCollisions: enemy shots vs player", () => {
  function shotAtPlayer(s: GameState): void {
    s.enemyShots = [
      { pos: { x: s.player.pos.x, y: s.player.pos.y }, vel: { x: 0, y: 60 }, kind: "straight" },
      { pos: { x: 20, y: 20 }, vel: { x: 0, y: 60 }, kind: "straight" },
    ];
  }

  it("costs a life and triggers invuln/brownout when not invulnerable", () => {
    const s = playingState();
    s.invuln = 0;
    shotAtPlayer(s);
    const events: GameEvent[] = [];
    resolveCollisions(s, events);

    expect(s.lives).toBe(2);
    expect(s.enemyShots).toEqual([]);
    expect(s.invuln).toBe(2.4);
    expect(s.brownoutT).toBe(0.7);
    expect(events).toContainEqual({ kind: "playerHit" });
    expect(s.phase).toBe("playing");
    expect(events).not.toContainEqual({ kind: "gameOver" });
  });

  it("loses no life while invulnerable", () => {
    const s = playingState();
    s.invuln = 1.0;
    shotAtPlayer(s);
    const events: GameEvent[] = [];
    resolveCollisions(s, events);

    expect(s.lives).toBe(3);
    expect(s.enemyShots).toHaveLength(2);
    expect(s.invuln).toBe(1.0);
    expect(events).not.toContainEqual({ kind: "playerHit" });
  });

  it("losing the last life ends the game", () => {
    const s = playingState();
    s.lives = 1;
    shotAtPlayer(s);
    const events: GameEvent[] = [];
    resolveCollisions(s, events);

    expect(s.lives).toBe(0);
    expect(s.phase).toBe("gameOver");
    expect(s.gameOverT).toBe(5.0);
    expect(events).toContainEqual({ kind: "playerHit" });
    expect(events).toContainEqual({ kind: "gameOver" });
  });
});
