// Tests for the brownout -> CRT glitch helper and the game-over brownout
// playout (task 16.2, requirements 17.3, 17.4).
import { describe, it, expect } from "vitest";
import fc from "fast-check";
import { BROWNOUT_TIME, DIP_GLITCH, glitchAmount } from "./power";
import { step } from "./update";
import { createInitialState } from "./state";
import type { GameState, InputCommand } from "./types";

const idle: InputCommand = {
  moveLeft: false,
  moveRight: false,
  fire: false,
  insertCoin: false,
  toggleCamera: false,
  toggleHelp: false,
  closeHelp: false,
  openHelpWarning: false,
  toggleFlash: false,
  cycleUp: false,
  cycleDown: false,
  slotLeft: false,
  slotRight: false,
  confirm: false,
};

describe("glitchAmount", () => {
  it("is 1 right after a hit and decays linearly to 0 over 0.7 s", () => {
    expect(glitchAmount({ brownoutT: BROWNOUT_TIME, dipT: 0, lives: 2 })).toBe(1);
    expect(glitchAmount({ brownoutT: 0.35, dipT: 0, lives: 2 })).toBeCloseTo(0.5);
    expect(glitchAmount({ brownoutT: 0, dipT: 0, lives: 2 })).toBe(0);
    expect(glitchAmount({ brownoutT: -0.01, dipT: 0, lives: 2 })).toBe(0);
  });

  it("gives a light 0.3 glitch during a last-life dip", () => {
    expect(glitchAmount({ brownoutT: 0, dipT: 0.1, lives: 1 })).toBe(DIP_GLITCH);
    expect(glitchAmount({ brownoutT: 0, dipT: 0, lives: 1 })).toBe(0);
  });

  it("ignores a stale dipT when not on the last life", () => {
    expect(glitchAmount({ brownoutT: 0, dipT: 0.1, lives: 0 })).toBe(0);
    expect(glitchAmount({ brownoutT: 0, dipT: 0.1, lives: 2 })).toBe(0);
  });

  it("takes the max of the hit and dip terms", () => {
    expect(glitchAmount({ brownoutT: 0.07, dipT: 0.1, lives: 1 })).toBe(DIP_GLITCH);
    expect(glitchAmount({ brownoutT: 0.7, dipT: 0.1, lives: 1 })).toBe(1);
  });

  it("is always finite and in [0, 1]", () => {
    const anyNum = fc.oneof(fc.double(), fc.constant(NaN), fc.constant(Infinity));
    fc.assert(
      fc.property(anyNum, anyNum, fc.integer({ min: -1, max: 5 }), (brownoutT, dipT, lives) => {
        const g = glitchAmount({ brownoutT, dipT, lives });
        expect(Number.isFinite(g)).toBe(true);
        expect(g).toBeGreaterThanOrEqual(0);
        expect(g).toBeLessThanOrEqual(1);
      }),
    );
  });
});

describe("game-over brownout playout", () => {
  it("counts the final brownout down and recovers power during game over", () => {
    const s0: GameState = {
      ...createInitialState(0, 7),
      phase: "gameOver",
      lives: 0,
      gameOverT: 5,
      brownoutT: BROWNOUT_TIME,
      power: 0.2,
    };
    let s = s0;
    for (let i = 0; i < 60; i++) s = step(s, idle, 1 / 60).state; // 1 s
    expect(s.phase).toBe("gameOver");
    expect(s.brownoutT).toBeLessThanOrEqual(0);
    expect(glitchAmount(s)).toBe(0);
    expect(s.power).toBeGreaterThan(0.9);
  });
});
