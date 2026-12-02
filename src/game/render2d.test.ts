import { describe, expect, it } from "vitest";
import { TITLE_BOTTOM, TITLE_TOP } from "./render2d";
describe("attract title gradient (Requirement 27.16)", () => {
  it("runs from #ffd27a at the top to #e8500f at the bottom", () => {
    expect(TITLE_TOP).toBe("#ffd27a");
    expect(TITLE_BOTTOM).toBe("#e8500f");
  });
});
