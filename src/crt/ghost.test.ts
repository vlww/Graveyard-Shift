import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { GHOST_DANGER_GAIN, GHOST_LINGER, ghostTarget, smoothGhost } from "./ghost";
import type { Phase } from "../game/types";

const phases: Phase[] = ["attract", "coinInserted", "night", "playing", "gameOver", "initials"];

describe("ghostTarget", () => {
  it("is 0 in attract and coin-inserted", () => {
    expect(ghostTarget("attract", 1)).toBe(0);
    expect(ghostTarget("coinInserted", 1)).toBe(0);
  });
  it("is 0.3 x danger during play, clamped", () => {
    expect(ghostTarget("playing", 0.5)).toBeCloseTo(0.15);
    expect(ghostTarget("playing", 2)).toBeCloseTo(GHOST_DANGER_GAIN);
    expect(ghostTarget("night", -1)).toBe(0);
    expect(ghostTarget("playing", NaN)).toBe(0);
  });
  it("lingers at a fixed value during game over regardless of danger", () => {
    expect(ghostTarget("gameOver", 0)).toBe(GHOST_LINGER);
    expect(ghostTarget("gameOver", 1)).toBe(GHOST_LINGER);
    expect(ghostTarget("initials", 1)).toBe(GHOST_LINGER);
    expect(GHOST_LINGER).toBeGreaterThan(0);
  });
  it("always lies in [0, 0.3]", () => {
    fc.assert(
      fc.property(fc.constantFrom(...phases), fc.double(), (p, d) => {
        const t = ghostTarget(p, d);
        return Number.isFinite(t) && t >= 0 && t <= GHOST_DANGER_GAIN;
      }),
    );
  });
});

describe("smoothGhost", () => {
  it("rises faster than it falls", () => {
    const up = smoothGhost(0, 0.3, 0.1);
    const down = 0.3 - smoothGhost(0.3, 0, 0.1);
    expect(up).toBeGreaterThan(down);
    expect(down).toBeGreaterThan(0);
  });
  it("converges to the target", () => {
    let g = 0;
    for (let i = 0; i < 600; i++) g = smoothGhost(g, GHOST_LINGER, 1 / 60);
    expect(g).toBeCloseTo(GHOST_LINGER, 4);
  });
  it("stays finite, in [0,1], and between current and target", () => {
    fc.assert(
      fc.property(fc.double(), fc.double(), fc.double(), (c, t, dt) => {
        const g = smoothGhost(c, t, dt);
        if (!Number.isFinite(g) || g < 0 || g > 1) return false;
        if (Number.isFinite(c) && Number.isFinite(t) && Number.isFinite(dt)) {
          const cc = Math.min(Math.max(c, 0), 1);
          const tt = Math.min(Math.max(t, 0), 1);
          return g >= Math.min(cc, tt) - 1e-12 && g <= Math.max(cc, tt) + 1e-12;
        }
        return true;
      }),
    );
  });
});
