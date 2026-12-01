// Unit tests for ageParticles (score-popup float/decay and kill-burst drift).
//
// Deterministic, no randomness: we construct a state with one popup and one
// burst, age it with a fixed small dt, and assert motion + lifetime removal.
// Design brief §7: popups float up at 14 px/s and disappear after 0.8 s.

import { describe, it, expect } from "vitest";

import { ageParticles, POPUP_FLOAT_SPEED } from "./particles";
import { POPUP_LIFETIME, BURST_LIFETIME } from "./collision";
import { createInitialState } from "./state";
import type { GameState } from "./types";

/** A fresh state carrying one score popup and one kill burst. */
function stateWithParticles(): { s: GameState; popupY0: number } {
  const s = createInitialState();
  const popupY0 = 120;
  s.scorePopups = [{ pos: { x: 100, y: popupY0 }, value: 100, t: POPUP_LIFETIME }];
  s.bursts = [
    {
      pos: { x: 50, y: 60 },
      vel: { x: 40, y: -20 },
      t: BURST_LIFETIME,
      color: "#ffd27f",
    },
  ];
  return { s, popupY0 };
}

describe("ageParticles — score popups (Design brief §7)", () => {
  it("keeps the popup alive while elapsed < lifetime and floats it UP by ~14*elapsed", () => {
    const { s, popupY0 } = stateWithParticles();
    const dt = 0.05;
    let elapsed = 0;

    // Step up to just under POPUP_LIFETIME; popup must remain and drift up.
    while (elapsed + dt < POPUP_LIFETIME) {
      ageParticles(s, dt);
      elapsed += dt;
      expect(s.scorePopups.length).toBe(1);
      const expectedY = popupY0 - POPUP_FLOAT_SPEED * elapsed;
      expect(s.scorePopups[0].pos.y).toBeCloseTo(expectedY, 6);
      expect(s.scorePopups[0].pos.y).toBeLessThan(popupY0); // floated up
    }
  });

  it("removes the popup once accumulated elapsed >= lifetime", () => {
    const { s } = stateWithParticles();
    const dt = 0.05;
    let elapsed = 0;

    // Advance until we have accumulated at least POPUP_LIFETIME.
    while (elapsed < POPUP_LIFETIME) {
      ageParticles(s, dt);
      elapsed += dt;
    }
    expect(elapsed).toBeGreaterThanOrEqual(POPUP_LIFETIME);
    expect(s.scorePopups.length).toBe(0);
  });
});

describe("ageParticles — kill bursts", () => {
  it("advances a burst by vel*dt each step and removes it at/after its lifetime", () => {
    const { s } = stateWithParticles();
    const dt = 0.05;
    const x0 = s.bursts[0].pos.x;
    const y0 = s.bursts[0].pos.y;
    const vx = s.bursts[0].vel.x;
    const vy = s.bursts[0].vel.y;

    // One step advances the position by vel*dt.
    ageParticles(s, dt);
    expect(s.bursts.length).toBe(1);
    expect(s.bursts[0].pos.x).toBeCloseTo(x0 + vx * dt, 6);
    expect(s.bursts[0].pos.y).toBeCloseTo(y0 + vy * dt, 6);

    // Continue until the burst lifetime elapses; it must be removed.
    let elapsed = dt;
    while (elapsed < BURST_LIFETIME) {
      ageParticles(s, dt);
      elapsed += dt;
    }
    expect(elapsed).toBeGreaterThanOrEqual(BURST_LIFETIME);
    expect(s.bursts.length).toBe(0);
  });
});

describe("ageParticles — guards", () => {
  it("is a no-op for a non-positive or non-finite dt", () => {
    const { s, popupY0 } = stateWithParticles();
    ageParticles(s, 0);
    ageParticles(s, -0.1);
    ageParticles(s, Number.NaN);
    expect(s.scorePopups.length).toBe(1);
    expect(s.scorePopups[0].pos.y).toBe(popupY0);
    expect(s.bursts.length).toBe(1);
  });
});
