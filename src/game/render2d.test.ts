// @vitest-environment jsdom
import fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ATTRACT_SHIFT_Y, INITIALS_HINTS, INITIALS_PROMPT, TITLE_BOTTOM, TITLE_TOP, createRenderer2D } from "./render2d";
import { REPLAY_PROMPT, replayPromptOn } from "./replay";
import { createInitialState } from "./state";
import type { GameState, HiEntry } from "./types";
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

// -- A recording 2D context ---------------------------------------------------
interface TextCall {
  text: string;
  x: number;
  y: number;
  font: string;
}
let texts: TextCall[] = [];
/** A stand-in 2D context: records fillText with the font in effect; every other call is a no-op. */
function recordingContext(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const props: Record<string | symbol, unknown> = { font: "10px sans-serif" };
  const noopResult = { addColorStop() {} };
  const image = (...a: unknown[]) => {
    const w = Math.max(1, Number(a.length >= 4 ? a[2] : a[0]) || 1);
    const h = Math.max(1, Number(a.length >= 4 ? a[3] : a[1]) || 1);
    return { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) };
  };
  return new Proxy({} as CanvasRenderingContext2D, {
    get(_t, p) {
      if (p === "canvas") return canvas;
      if (p in props) return props[p];
      if (p === "fillText") {
        return (text: string, x: number, y: number) => texts.push({ text, x, y, font: String(props.font) });
      }
      if (p === "measureText") {
        return (t: string) => {
          const px = Number(/([\d.]+)px/.exec(String(props.font))?.[1] ?? 10);
          return { width: t.length * px * 0.6 };
        };
      }
      if (p === "getImageData" || p === "createImageData") return image;
      return () => noopResult;
    },
    set(_t, p, v) {
      props[p] = v;
      return true;
    },
  });
}

beforeEach(() => {
  texts = [];
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(function (this: HTMLCanvasElement) {
    return recordingContext(this) as never;
  });
});
afterEach(() => {
  vi.restoreAllMocks();
});

/** A renderer whose fonts promise has resolved. */
async function readyRenderer(): Promise<ReturnType<typeof createRenderer2D>> {
  const r = createRenderer2D(Promise.resolve());
  await Promise.resolve();
  await Promise.resolve();
  return r;
}

const entry: fc.Arbitrary<HiEntry> = fc.record({
  initials: fc.stringMatching(/^[A-Z]{3}$/),
  score: fc.integer({ min: 0, max: 999_999 }),
});

describe("Attract_Screen declutter (Requirement 56)", () => {
  it("Property 54: the Attract_Screen draws no HI line and no THEY ARE AWAKE line", async () => {
    // **Validates: Requirements 56.16, 56.17**
    const r = await readyRenderer();
    const awake = "THEY ARE " + "AWAKE";
    fc.assert(
      fc.property(
        fc.double({ min: 0, max: 1e5, noNaN: true }),
        fc.array(entry, { maxLength: 10 }),
        fc.boolean(),
        (time, table, nightWindow) => {
          texts = [];
          const state: GameState = { ...createInitialState(0, 1, table), phase: "attract", time, nightWindow };
          r.draw(state);
          const drawn = texts.map((t) => t.text);
          expect(drawn.filter((t) => t.startsWith("HI "))).toEqual([]);
          expect(drawn).not.toContain(awake);
          for (const t of ["GRAVEYARD", "SHIFT", "THE NIGHT WATCH NEVER ENDS", "DIVING FOES SCORE DOUBLE"]) {
            expect(drawn).toContain(t);
          }
        },
      ),
      { numRuns: 150 },
    );
  });

  it("draws every remaining attract element 4 px lower at the §7 sizes", async () => {
    expect(ATTRACT_SHIFT_Y).toBe(4);
    const r = await readyRenderer();
    // time 0: INSERT COIN is in its visible blink phase.
    r.draw({ ...createInitialState(0, 1), phase: "attract", time: 0, nightWindow: true });
    const at = (text: string): TextCall => {
      const t = texts.find((c) => c.text === text);
      expect(t, text).toBeDefined();
      return t!;
    };
    const hud = '8px "Press Start 2P", monospace';
    expect(at("GRAVEYARD").y).toBe(44);
    expect(at("SHIFT").y).toBe(82);
    expect(at("GRAVEYARD").font).toMatch(/Creepster/);
    expect(at("SHIFT").font).toMatch(/Creepster/);
    expect(at("THE NIGHT WATCH NEVER ENDS")).toMatchObject({ y: 112, font: hud });
    expect(at("= 100 PTS")).toMatchObject({ y: 134, font: hud });
    expect(at("= 150 PTS").y).toBe(150);
    expect(at("= 300 PTS").y).toBe(166);
    expect(at("DIVING FOES SCORE DOUBLE")).toMatchObject({ y: 186, font: hud });
    expect(at("INSERT COIN")).toMatchObject({ y: 208, font: hud });
  });

  it("still draws the HUD HI from the HiScore_Table during play", async () => {
    const r = await readyRenderer();
    const table: HiEntry[] = [
      { initials: "VLR", score: 77_700 },
      { initials: "AAA", score: 1_000 },
    ];
    r.draw({ ...createInitialState(0, 1, table), phase: "playing", time: 3, score: 1_200 });
    const drawn = texts.map((t) => t.text);
    expect(drawn).toContain("HI");
    expect(drawn).toContain("077700");
  });
});
