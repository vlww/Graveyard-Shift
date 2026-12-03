import { describe, expect, it } from "vitest";
import { INITIALS_HINTS, INITIALS_PROMPT, TITLE_BOTTOM, TITLE_TOP } from "./render2d";
import { REPLAY_PROMPT, replayPromptOn } from "./replay";
import { createInitialState } from "./state";
import type { GameState } from "./types";
describe("attract title gradient (Requirement 27.16)", () => {
  it("runs from #ffd27a at the top to #e8500f at the bottom", () => {
    expect(TITLE_TOP).toBe("#ffd27a");
    expect(TITLE_BOTTOM).toBe("#e8500f");
  });
});
describe("initials-entry hints (Requirement 52)", () => {
  it("say how to type and confirm, and fit 296 px at 8 px Press Start 2P (8 px per glyph)", () => {
    expect(INITIALS_PROMPT).toBe("TYPE YOUR INITIALS");
    expect(INITIALS_HINTS).toContain("ENTER TO CONFIRM");
    for (const line of [INITIALS_PROMPT, ...INITIALS_HINTS]) expect(line.length * 8).toBeLessThanOrEqual(296);
  });
});
describe("quick-replay prompt (Requirement 54.7)", () => {
  const over = (gameOverT: number): GameState => ({ ...createInitialState(0, 1), phase: "gameOver", lives: 0, gameOverT });
  it("fits 296 px at 8 px Press Start 2P (8 px per glyph)", () => {
    expect(REPLAY_PROMPT).toBe("PRESS SPACE TO PLAY AGAIN");
    expect(REPLAY_PROMPT.length * 8).toBeLessThanOrEqual(296);
  });
  it("is drawn only after the 1 s lockout, then blinks at 1 Hz", () => {
    for (const t of [8, 7.75, 7.01]) expect(replayPromptOn(over(t))).toBe(false); // lockout
    expect(replayPromptOn(over(7))).toBe(true); // the moment input is accepted
    expect(replayPromptOn(over(6.6))).toBe(true);
    expect(replayPromptOn(over(6.4))).toBe(false);
    expect(replayPromptOn(over(6))).toBe(true);
    expect(replayPromptOn({ ...over(6), phase: "attract" })).toBe(false);
  });
});
