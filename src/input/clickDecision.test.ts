import { describe, expect, it } from "vitest";
import fc from "fast-check";
import type { Phase } from "../game/types";
import { cursorFor, decideClick, type ClickAction, type ClickContext } from "./clickDecision";

const PHASES: Phase[] = ["attract", "coinInserted", "night", "playing", "gameOver", "initials"];

/** Contexts respecting hitScreen ⇒ hitHero and control ≠ "none" ⇒ hitHero. */
const ctxArb: fc.Arbitrary<ClickContext> = fc
  .record({
    view: fc.constantFrom<"attract" | "play">("attract", "play"),
    phase: fc.constantFrom(...PHASES),
    part: fc.constantFrom("miss", "body", "screen", "help", "stick", "fire"),
    replayReady: fc.boolean(),
    titleShown: fc.boolean(),
  })
  .map(({ part, ...rest }) => ({
    ...rest,
    hitHero: part !== "miss",
    hitScreen: part === "screen",
    control: part === "help" || part === "stick" || part === "fire" ? part : "none",
  }));

/** The §6 table written out independently of the implementation's order. */
function expected(c: ClickContext): ClickAction {
  if (c.titleShown) return "none";
  if (c.control === "help") return "toggleHelp";
  if (c.phase === "attract") return c.hitHero ? "insertCoin" : "none";
  if (c.phase === "gameOver" && c.replayReady && c.hitHero) return "replay";
  if (c.view === "attract") return c.hitHero ? "stepIn" : "none";
  if (!c.hitHero) return "stepBack";
  if (c.control !== "none") return "deterrent";
  return "none"; // screen or any other hero part
}

const base: ClickContext = {
  view: "play",
  phase: "playing",
  hitHero: false,
  hitScreen: false,
  control: "none",
  replayReady: false,
  titleShown: false,
};

describe("decideClick (Property 41)", () => {
  // Feature: graveyard-shift, Property 41: Click decisions follow the decision table
  // **Validates: Requirements 49.1, 49.10, 51.1, 51.2, 51.3, 51.4, 51.5, 51.7, 54.3**
  it("follows the decision table, and cursorFor is pointer exactly on machine actions", () => {
    fc.assert(
      fc.property(ctxArb, (c) => {
        const a = decideClick(c);
        expect(a).toBe(expected(c));
        const pointer = a === "toggleHelp" || a === "insertCoin" || a === "replay" || a === "stepIn" || a === "deterrent";
        expect(cursorFor(c)).toBe(pointer ? "pointer" : "default");
      }),
      { numRuns: 300 },
    );
  });
});

describe("decideClick examples", () => {
  it("Play_View during a game: a miss steps back, the screen does nothing", () => {
    expect(decideClick(base)).toBe("stepBack");
    expect(decideClick({ ...base, hitHero: true, hitScreen: true })).toBe("none");
    expect(decideClick({ ...base, hitHero: true })).toBe("none");
    expect(decideClick({ ...base, hitHero: true, control: "fire" })).toBe("deterrent");
    expect(cursorFor(base)).toBe("default");
  });

  it("Wide_View during a game: the machine steps in, the room does nothing", () => {
    const wide = { ...base, view: "attract" as const };
    expect(decideClick({ ...wide, hitHero: true })).toBe("stepIn");
    expect(decideClick({ ...wide, hitHero: true, control: "stick" })).toBe("stepIn");
    expect(decideClick(wide)).toBe("none");
    expect(cursorFor({ ...wide, hitHero: true })).toBe("pointer");
  });

  it("attract: only the machine inserts a coin", () => {
    const attract = { ...base, view: "attract" as const, phase: "attract" as const };
    expect(decideClick({ ...attract, hitHero: true, hitScreen: true })).toBe("insertCoin");
    expect(decideClick(attract)).toBe("none");
    expect(decideClick({ ...attract, view: "play" })).toBe("none");
  });

  it("the Title_Screen blocks everything; the Help_Button wins elsewhere", () => {
    expect(decideClick({ ...base, hitHero: true, control: "help", titleShown: true })).toBe("none");
    expect(decideClick({ ...base, phase: "attract", hitHero: true, control: "help" })).toBe("toggleHelp");
    expect(decideClick({ ...base, phase: "gameOver", replayReady: true, hitHero: true })).toBe("replay");
    expect(decideClick({ ...base, phase: "gameOver", replayReady: false, hitHero: true })).toBe("none");
  });
});
