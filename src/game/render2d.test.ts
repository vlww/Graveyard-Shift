import { describe, expect, it } from "vitest";
import { INITIALS_HINTS, INITIALS_PROMPT, TITLE_BOTTOM, TITLE_TOP } from "./render2d";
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
