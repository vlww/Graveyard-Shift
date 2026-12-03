// Click decision (polish brief 3 §6, Requirement 51; design "Polish brief 3"
// §6). Pure: no DOM, no Three.js. `main.ts` raycasts the pointer against the
// hero machine's pick meshes, fills a ClickContext, and applies the action.
//
// Precedence (first match wins):
//   1. Title_Screen shown          -> none
//   2. Help_Button                 -> toggleHelp (every view and phase)
//   3. attract                     -> insertCoin on a hero hit, none on a miss
//   4. gameOver past the lockout   -> replay on a hero hit (Requirement 54.3)
//   5. Wide_View during a game     -> stepIn on a hero hit, none on a miss
//   6. Play_View during a game     -> stepBack on a miss, deterrent on the
//                                     joystick or FIRE, none on the screen,
//                                     bezel, note, or cabinet body
// Help open is not an input: the Help_Button still closes help, a miss still
// steps back (the camera is not part of the paused sim), and a control click
// still presses and buzzes while the Deterrent_Counter holds at zero
// (design conflict 17).
import type { Phase } from "../game/types";
import type { CameraView } from "../scene/cameraMath";

/** The most specific hero control under the pointer. */
export type HeroControl = "none" | "help" | "stick" | "fire";

export interface ClickContext {
  /** "attract" = Wide_View, "play" = Play_View. */
  view: CameraView;
  phase: Phase;
  /** Any hero pick mesh (screen, controls, note, cabinet body). */
  hitHero: boolean;
  /** The hero screen mesh (implies hitHero). */
  hitScreen: boolean;
  /** Most specific control hit (anything but "none" implies hitHero). */
  control: HeroControl;
  /** gameOver and past the Replay_Lockout. */
  replayReady: boolean;
  titleShown: boolean;
}

export type ClickAction = "none" | "toggleHelp" | "insertCoin" | "replay" | "stepIn" | "stepBack" | "deterrent";

export function decideClick(c: ClickContext): ClickAction {
  if (c.titleShown) return "none";
  if (c.control === "help") return "toggleHelp";
  if (c.phase === "attract") return c.hitHero ? "insertCoin" : "none";
  if (c.phase === "gameOver" && c.replayReady && c.hitHero) return "replay";
  if (c.view === "attract") return c.hitHero ? "stepIn" : "none";
  if (!c.hitHero) return "stepBack";
  if (c.control === "stick" || c.control === "fire") return "deterrent";
  return "none";
}

/**
 * Pointer cursor exactly when a click here would do something on the machine.
 * A miss in the Play_View (stepBack) keeps the default cursor, or the whole
 * room would show a pointer.
 */
export function cursorFor(c: ClickContext): "pointer" | "default" {
  const a = decideClick(c);
  return a === "none" || a === "stepBack" ? "default" : "pointer";
}
