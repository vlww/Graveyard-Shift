// 2D canvas renderer for the retro shooter shown on the CRT.
//
// This is the ONLY file under `src/game/` permitted to touch the DOM canvas. It
// imports NO Three.js and NEVER mutates `GameState` — it reads state and paints
// a 320x240 image. The sim (update.ts) owns all state changes; this layer only
// draws what the sim produced. See `.kiro/specs/graveyard-shift/design.md`
// (src/game/render2d) and requirements 2.4, 11.1, 11.2, 11.4, 14.1, 14.4, 14.5.
//
// This sub-task (9.1) covers the night-sky background, per-frame stars/fog,
// sprites, projectiles, score popups, kill bursts, the explosion-flash overlay,
// and the in-game HUD.
//
// Task 9.2 adds the phase-specific screens drawn on top: the ATTRACT screen
// (HI score, stacked GRAVEYARD / SHIFT Creepster title via fitText, point table
// with sprite icons, "DIVING FOES SCORE DOUBLE", blinking "INSERT COIN", and a
// ground-drifting ghost), the "NIGHT n" banner over live play, and the GAME
// OVER screen (dim overlay + red Creepster title + final score). It also wires
// a renderer-local explosion-flash intensity poked by the main loop via
// `flash(amount)` and decayed using `state.time` deltas, layered additively.
// See requirements 9.9, 16.1, 16.2, 16.3.

import type { GameState, SpriteDef, Enemy } from "./types";
import { GHOST, BAT, SKULL, LANTERN } from "./sprites";
import { POPUP_LIFETIME, BURST_LIFETIME } from "./collision";
import { fitText } from "./textfit";
import type { TextMeasurer } from "./textfit";
import { decayHitFlash, hitFlashAlpha } from "./hitFlash";
import { decayKillFlash, killFlashAlpha, pokeKillFlash } from "./killFlash";
import { ATTRACT_AWAKE, HISCORE, SHIFT_INTRO, reduceFlashCap } from "../atmosphere/config";
import { rankFor, topScore } from "./hiscoreTable";
import { REPLAY_PROMPT, replayPromptOn } from "./replay";
import {
  HELP_CELL,
  HELP_FONT_FAMILY,
  HELP_GLYPHS,
  HELP_MAX_WIDTH,
  HELP_TITLE_TEXT,
  HELP_WARNING,
  helpLayout,
  helpWarningVisible,
  rowCells,
  type HelpLayout,
  type HelpRow,
  type HelpSegment,
} from "./helpPage";

// -- Public shape ------------------------------------------------------------

export interface Renderer2D {
  readonly canvas: HTMLCanvasElement; // 320x240
  readonly ctx: CanvasRenderingContext2D;
  /**
   * Draw one frame. `clock` is a render clock in seconds (wall time) for
   * effects that must animate while the sim is paused, e.g. the Help_Warning
   * blink (Requirement 49.7). Defaults to 0.
   */
  draw(state: GameState, clock?: number): void;
  /**
   * Poke a brief, faint warm full-screen flash. The main loop calls this when
   * it sees an `explosionFlash` event from the sim, since this layer only
   * receives state, not events. Each poke restarts the flash at full level
   * (pokes do not stack); the overlay is capped at 8% opacity and fades to 0
   * over 0.15 s of `state.time` (killFlash.ts). Requirement 24.1, 24.2
   * (supersedes 9.9: the room pulse on kills is now `ScreenLights.pulse()`).
   */
  flash(): void;
  /**
   * Start the red hit flash (brief §8 "the game image flashes red"). The main
   * loop calls this on a `playerHit` event BEFORE `draw`, so the red reaches
   * the screen-light sampler in the same frame. Sets the intensity to full
   * (repeat calls do not stack); `draw` fades it over HIT_FLASH_SECONDS using
   * `state.time` deltas.
   */
  hitFlash(): void;
  /**
   * Reduce_Flashing (Requirement 28.6): when on, the explosion and red hit
   * overlays are capped at FLASH_CAP (4%) opacity. The main loop passes the
   * one shared setting from `src/atmosphere/config.ts`.
   */
  setReduceFlashing(on: boolean): void;
}

// -- Virtual-screen constants ------------------------------------------------

const SCREEN_W = 320;
const SCREEN_H = 240;

/** HUD / theme colors sampled from the reference screenshots. */
const COLOR_SCORE = "#ff8a2a"; // orange SCORE + HI labels and digits
const COLOR_NIGHT = "#8dffc0"; // mint "NIGHT n"
// Family names are quoted (with a generic fallback) because they are spliced
// into CSS font shorthands like HUD_FONT. Unquoted
// `8px Press Start 2P` is an INVALID shorthand ("2P" is not an identifier), and
// canvas silently ignores invalid `ctx.font` assignments, so every HUD string
// was drawn in whatever font was set last (the big Creepster title).
const HUD_FONT_FAMILY = '"Press Start 2P", monospace';

/** Display font for the big atmospheric titles (attract, banner, game over). */
const TITLE_FONT_FAMILY = '"Creepster", fantasy';

// -- Per-frame allocation avoidance (requirement 23.2) -----------------------
//
// draw() runs every frame, so it avoids building strings, gradients, and
// objects there: font shorthands are constants, varying alphas go through
// ctx.globalAlpha over constant colors, gradients are built once per context,
// and number labels are memoized until the number changes.

/** The HUD font shorthand (every HUD string is 8px Press Start 2P). */
const HUD_FONT = `8px ${HUD_FONT_FAMILY}`;
/** Initials-entry prompt and hints (Requirement 52; 8 px Press Start 2P, all fit 296 px). */
export const INITIALS_PROMPT = "TYPE YOUR INITIALS";
export const INITIALS_HINTS: readonly string[] = ["ARROWS  LETTER / SLOT", "BACKSPACE  ERASE", "ENTER TO CONFIRM"];
/** Initials slot letters: 16px Press Start 2P (twice the HUD size, still crisp). */
const SLOT_FONT = `16px ${HUD_FONT_FAMILY}`;
/** How to Play body font: 10px Press Start 2P (Requirement 50.3). */
const HELP_FONT = `${HELP_CELL}px ${HELP_FONT_FAMILY}`;
/**
 * Help-page point table at the 10 px body size, centered as one block:
 * a 12 px icon column, 10 px space, and the 9-cell "= nnn PTS" label.
 */
const HELP_TABLE_TEXT_X = SCREEN_W / 2 - Math.round((12 + 10 + 9 * HELP_CELL) / 2) + 22;
const HELP_TABLE_ICON_RIGHT = HELP_TABLE_TEXT_X - 10;

const titleFonts = new Map<number, string>();
/** Creepster shorthand for `size` px, built once per size. */
function titleFont(size: number): string {
  let f = titleFonts.get(size);
  if (f === undefined) {
    f = `${size}px ${TITLE_FONT_FAMILY}`;
    titleFonts.set(size, f);
  }
  return f;
}

/** Wrap `format` so it only runs when its number argument changes. */
function memoLast(format: (n: number) => string): (n: number) => string {
  let lastN = Number.NaN;
  let lastS = "";
  return (n) => {
    if (n !== lastN) {
      lastN = n;
      lastS = format(n);
    }
    return lastS;
  };
}

const scoreText = memoLast((n) => pad6(n));
const hiText = memoLast((n) => pad6(n));
const attractHiText = memoLast((n) => `HI ${pad6(n)}`);
const gameOverScoreText = memoLast((n) => `SCORE ${pad6(n)}`);
const nightText = memoLast((n) => `NIGHT ${n}`);
const countdownText = memoLast((n) => String(n));
const RANK_TEXT = ["1ST PLACE", "2ND PLACE", "3RD PLACE"] as const;

/**
 * HUD "HI" (Requirement 36.11): the top HiScore_Table entry, rising live while
 * the current game beats it.
 */
export function hudHiScore(state: GameState): number {
  return Math.max(topScore(state.hiTable), state.score);
}

const popupLabels = new Map<number, string>();
/** Score-popup label; the set of popup values is small (100, 150, 200, ...). */
function popupText(value: number): string {
  let s = popupLabels.get(value);
  if (s === undefined) {
    s = String(value);
    if (popupLabels.size < 64) popupLabels.set(value, s);
  }
  return s;
}

type GradientCache = Map<number, CanvasGradient>;
/** Gradient-cache keys: fog bands use GRAD_KEY_FOG + band. */
const GRAD_KEY_FOG = 1;
/** Title words use GRAD_KEY_TITLE + cy * 256 + size (cy, size are small ints). */
const GRAD_KEY_TITLE = 1 << 20;
const gradientCaches = new WeakMap<CanvasRenderingContext2D, GradientCache>();
/**
 * The gradient cache for `ctx`. Gradients are in canvas space, so a
 * fixed-position gradient can be built once and reused every frame. (Callers
 * look up and insert directly; a builder callback would allocate a closure
 * per call.)
 */
function gradientsFor(ctx: CanvasRenderingContext2D): GradientCache {
  let cache = gradientCaches.get(ctx);
  if (!cache) {
    cache = new Map();
    gradientCaches.set(ctx, cache);
  }
  return cache;
}

/**
 * Title gradient stops (yellow at top -> orange at the base), matching 04.
 * Requirement 27.16: slightly darker than before (#ffe08a / #ff5a12) so the
 * letters stay below the bloom threshold's worst push.
 */
export const TITLE_TOP = "#ffd27a";
export const TITLE_BOTTOM = "#e8500f";

// -- Renderer factory --------------------------------------------------------

/**
 * Create the 2D renderer. Owns its own 320x240 canvas and 2D context, plus
 * private caches (the pre-rendered background and per-sprite raster canvases).
 *
 * @param fontsReady resolves once the web fonts are loaded. Canvas text is only
 *                   drawn after this resolves; before then text is skipped and
 *                   the next frame after resolution draws it. Requirement 7/16.
 */
export function createRenderer2D(fontsReady: Promise<void>): Renderer2D {
  const canvas = makeCanvas(SCREEN_W, SCREEN_H);
  const ctx = get2d(canvas);

  // Crisp pixel art: no smoothing when blitting sprite rasters.
  ctx.imageSmoothingEnabled = false;

  // Fonts gate. Until it flips true we skip canvas text (drawing with a
  // fallback font and redrawing later would flicker). The frame loop runs every
  // frame regardless, so the first frame after fonts load paints the HUD text.
  let fontsLoaded = false;
  fontsReady.then(
    () => {
      fontsLoaded = true;
    },
    () => {
      // loadFonts resolves even on failure; if the promise rejects anyway we
      // still allow text so the HUD is never permanently blank.
      fontsLoaded = true;
    },
  );

  // TextMeasurer adapter over the real ctx, used by fitText (task 9.2). Kept
  // here so game/ never imports a canvas type; textfit.ts stays DOM-free.
  const measurer: TextMeasurer = {
    setFont: (font) => {
      ctx.font = font;
    },
    measureWidth: (text) => ctx.measureText(text).width,
  };

  // Pre-render the static night sky ONCE; blit it each frame (frame-budget).
  const background = renderBackground();

  // Renderer-local explosion-flash state. The sim emits `explosionFlash` events
  // but this layer only sees state, so the main loop pokes `flash()` on each
  // such event. We keep a short-lived intensity here and decay it in `draw`
  // using the delta of `state.time` between frames (deterministic, no timers).
  let flashIntensity = 0;
  /** Red hit-flash intensity 0..1 (renderer-local, decayed in seconds). */
  let hitIntensity = 0;
  let lastTime = Number.NaN; // seeded on the first frame
  /** Reduce_Flashing: cap flash overlays at 4% (set by the main loop). */
  let reduceFlashing = false;

  // Cache the fitted GRAVEYARD/SHIFT title sizes. fitText measures per call; the
  // title text is constant so we only recompute once fonts are ready.
  let titleSizes: { graveyard: number; shift: number } | null = null;

  // Per-sprite+frame+flash raster cache. Rasterizing a string grid every frame
  // would churn allocations and pixel work; we cache the small canvases per
  // sprite def, indexed by `frame * 2 + (flash ? 1 : 0)` (no key strings).
  const spriteCache: SpriteCache = new Map();

  // Glow sprites for the lantern and enemy shots, painted once (a radial
  // gradient per object per frame was the main per-frame garbage here).
  const fx = createFxSprites();

  function draw(state: GameState, clock = 0): void {
    // Advance the renderer-local flash decay from the sim-time delta. First
    // frame seeds `lastTime`; thereafter the kill flash fades to 0 within
    // 0.15 s of a poke (killFlash.ts). Clamp dt so a tab-restore gap can't produce a huge
    // step (and ignore a non-increasing time, e.g. a reset to attract).
    if (Number.isFinite(lastTime)) {
      const dt = Math.min(0.1, Math.max(0, state.time - lastTime));
      flashIntensity = decayKillFlash(flashIntensity, dt);
      hitIntensity = decayHitFlash(hitIntensity, state.time - lastTime);
    }
    lastTime = state.time;

    // 1) Static background.
    ctx.drawImage(background, 0, 0);

    // 2) Animated sky: twinkling stars + drifting fog bands (deterministic from
    //    state.time; no Math.random, no per-frame allocation of arrays).
    drawStars(ctx, state.time);
    drawFog(ctx, state.time);

    const onAttract =
      state.phase === "attract" || state.phase === "coinInserted";

    if (onAttract) {
      // 3a) ATTRACT: a drifting ground ghost sits over the sky, then the title
      //     and point-table UI on top. No live playfield here.
      drawAttractGhost(ctx, spriteCache, state.time);
      if (fontsLoaded) {
        drawAttractScreen(ctx, state, spriteCache, measurer);
      }
    } else {
      // 3b) PLAY / NIGHT / GAME OVER: the live playfield from 9.1.
      drawEntities(ctx, state, spriteCache, fx);

      // 4) Transient feedback the sim owns (we read, never mutate).
      drawBursts(ctx, state);
      drawScorePopups(ctx, state, fontsLoaded);

      // 5) HUD.
      if (fontsLoaded) {
        drawHud(ctx, state);
      }

      // 6) NIGHT banner over the live scene while the sim is counting it down.
      //    In a night-window game, "YOUR SHIFT / HAS BEGUN" comes first
      //    (state.shiftIntroT, Requirement 35.6) and the banner waits for it.
      if (fontsLoaded && state.phase === "night" && state.shiftIntroT > 0) {
        drawShiftIntro(ctx, state);
      } else if (fontsLoaded && (state.phase === "night" || state.bannerT > 0)) {
        drawNightBanner(ctx, state);
      }

      // 7) GAME OVER: dim overlay + red Creepster title + final score, held for
      //    the sim-managed gameOverT (8 s; the replay prompt after 1 s).
      if (state.phase === "gameOver" && fontsLoaded) {
        drawGameOver(ctx, state);
      }

      // 7a) NEW HIGH SCORE / ENTER YOUR INITIALS (Requirement 36.8).
      if (state.phase === "initials" && fontsLoaded) {
        drawInitials(ctx, state);
      }
    }

    // 7b) HOW TO PLAY (Requirement 30.4-30.5): while help is open the sim is
    //     frozen; the paused frame stays faintly visible behind the page. The
    //     flash overlays are skipped (their levels hold and resume on close).
    if (state.help) {
      if (fontsLoaded) drawHelpPage(ctx, spriteCache, state.helpWarning, reduceFlashing, clock);
      return;
    }

    // 8) Faint warm explosion-flash overlay (additive, at most 8%). Combines
    //    the renderer-local level (poked via `flash()`) with an optional
    //    sim-driven field. Requirement 24.1, 24.2.
    drawExplosionFlash(ctx, state, flashIntensity, reduceFlashing);

    // 9) Red hit flash over everything (brief §8). Drawn into the game canvas,
    //    so the CRT shows it and the screen lights tint the room red.
    drawHitFlash(ctx, hitIntensity, reduceFlashing);
  }

  /** Start the red hit flash. See the interface doc. */
  function hitFlash(): void {
    hitIntensity = 1;
  }

  /** Poke the faint warm explosion flash. See the interface doc. Requirement 24.1. */
  function flash(): void {
    flashIntensity = pokeKillFlash(flashIntensity);
  }

  // Compute and memoize the fitted title sizes the first time we have fonts.
  function ensureTitleSizes(): { graveyard: number; shift: number } {
    if (titleSizes) return titleSizes;
    // Auto-fit each word to 270px wide, capped at 48px (design brief §7).
    const maxW = 270;
    const graveyard = fitText(measurer, "GRAVEYARD", maxW, TITLE_FONT_FAMILY, 48);
    // SHIFT is shorter; sizing it independently lets it read large like 04.
    const shift = fitText(measurer, "SHIFT", maxW, TITLE_FONT_FAMILY, 48);
    titleSizes = { graveyard, shift };
    return titleSizes;
  }

  // -- ATTRACT screen --------------------------------------------------------

  function drawAttractScreen(
    c: CanvasRenderingContext2D,
    state: GameState,
    cache: SpriteCache,
    m: TextMeasurer,
  ): void {
    void m; // measurer is used via ensureTitleSizes() over the shared ctx
    const sizes = ensureTitleSizes();

    // HI score near the top (orange), matching 04.
    c.save();
    c.textAlign = "center";
    c.textBaseline = "top";
    c.fillStyle = COLOR_SCORE;
    c.font = HUD_FONT;
    c.fillText(attractHiText(hudHiScore(state)), SCREEN_W / 2, 6);
    c.restore();

    // Stacked GRAVEYARD / SHIFT title with a vertical gradient + glow. The
    // y-centers are spaced to keep both words (up to 48px) inside the canvas
    // without overlapping or clipping (see 04-attract-title.png).
    drawTitleWord(c, "GRAVEYARD", SCREEN_W / 2, 40, sizes.graveyard);
    drawTitleWord(c, "SHIFT", SCREEN_W / 2, 78, sizes.shift);

    // Subtitle (Press Start 2P, small, light).
    c.save();
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillStyle = "#d8d2e8";
    c.font = HUD_FONT;
    c.fillText("THE NIGHT WATCH NEVER ENDS", SCREEN_W / 2, 108);
    c.restore();

    // Point table with sprite icons: ghost 100, bat 150, skull 300.
    drawPointTable(c, cache);

    // "DIVING FOES SCORE DOUBLE".
    c.save();
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillStyle = "#c8b8e0";
    c.font = HUD_FONT;
    c.fillText("DIVING FOES SCORE DOUBLE", SCREEN_W / 2, 182);
    c.restore();

    // Blinking INSERT COIN near the bottom (blink from sim time).
    if (Math.floor(state.time * 1.6) % 2 === 0) {
      c.save();
      c.textAlign = "center";
      c.textBaseline = "middle";
      c.fillStyle = "#ffe08a";
      c.font = HUD_FONT;
      c.fillText("INSERT COIN", SCREEN_W / 2, 204);
      c.restore();
    }

    // Night window (Requirement 35.8): "THEY ARE AWAKE" under INSERT COIN,
    // blinking at its own rate and phase so the two lines drift in and out of
    // step.
    const A = ATTRACT_AWAKE;
    if (state.nightWindow && Math.floor(state.time * A.blinkHz + A.blinkPhase) % 2 === 0) {
      c.save();
      c.textAlign = "center";
      c.textBaseline = "middle";
      c.fillStyle = A.color;
      c.font = HUD_FONT;
      c.fillText(A.text, SCREEN_W / 2, A.y);
      c.restore();
    }
  }

  // -- YOUR SHIFT / HAS BEGUN (night window, Requirement 35.6) ---------------

  /** Fitted Creepster sizes of the two intro lines (once fonts are ready). */
  let shiftSizes: [number, number] | null = null;
  function drawShiftIntro(c: CanvasRenderingContext2D, state: GameState): void {
    const I = SHIFT_INTRO;
    if (!shiftSizes) {
      shiftSizes = [
        fitText(measurer, I.lines[0], I.maxWidth, TITLE_FONT_FAMILY, I.maxPx),
        fitText(measurer, I.lines[1], I.maxWidth, TITLE_FONT_FAMILY, I.maxPx),
      ];
    }
    const elapsed = I.seconds - state.shiftIntroT;
    const fadeIn = Math.min(1, Math.max(0, elapsed / I.fadeInSeconds));
    const fadeOut = Math.min(1, Math.max(0, state.shiftIntroT / I.fadeOutSeconds));
    // Slow ease-in (smoothstep) so the words seep out of the dark.
    const alpha = fadeIn * fadeIn * (3 - 2 * fadeIn) * fadeOut;
    if (!(alpha > 0.001)) return;

    // Darken the held playfield a little so the red words read.
    c.save();
    c.globalAlpha = 0.68 * alpha;
    c.fillStyle = "#040208";
    c.fillRect(0, 0, SCREEN_W, SCREEN_H);
    c.restore();

    // Glitch tick: a deterministic hash of the sim time (no Math.random).
    const tick = Math.floor(state.time * I.glitchRate);
    const glitching = hash01(tick * 7 + 3) < I.glitchChance;
    const jitter = reduceFlashing
      ? (glitching ? I.gentleShift : 0)
      : glitching
        ? Math.round((hash01(tick * 13 + 5) - 0.5) * 2 * I.glitchShift)
        : 0;

    c.save();
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.globalAlpha = alpha;
    for (let i = 0; i < 2; i++) {
      const size = shiftSizes[i]!;
      const y = I.y[i]!;
      c.font = titleFont(size);
      // A faint offset cyan ghost on glitch ticks (skipped when reduced).
      if (glitching && !reduceFlashing) {
        c.globalAlpha = alpha * 0.35;
        c.fillStyle = "#3ad8ff";
        c.fillText(I.lines[i]!, SCREEN_W / 2 - jitter * 0.5, y + 1);
        c.globalAlpha = alpha;
      }
      c.shadowColor = "rgba(255,40,24,0.75)";
      c.shadowBlur = Math.max(4, size * 0.2);
      c.shadowOffsetY = 1;
      c.fillStyle = I.color;
      c.fillText(I.lines[i]!, SCREEN_W / 2 + (i === 0 ? jitter : -jitter * 0.5), y);
      c.shadowBlur = 0;
    }
    c.restore();

    // Torn horizontal slice across the words on hard glitch ticks: copy a thin
    // band of the canvas onto itself, shifted sideways (no allocation).
    if (glitching && !reduceFlashing) {
      const band = Math.floor(hash01(tick * 31 + 11) * 4);
      const sy = Math.round(I.y[0] - 24 + band * 16);
      const sh = 3 + Math.floor(hash01(tick * 17 + 2) * 5);
      c.save();
      c.globalAlpha = alpha;
      c.drawImage(canvas, 0, sy, SCREEN_W, sh, jitter * 1.5, sy, SCREEN_W, sh);
      c.restore();
    }
  }

  // -- NIGHT banner ----------------------------------------------------------

  function drawNightBanner(
    c: CanvasRenderingContext2D,
    state: GameState,
  ): void {
    // Centered "NIGHT n" using the title treatment at a fixed 30px (no
    // auto-fit), as in 02/03.
    drawTitleWord(c, nightText(state.wave), SCREEN_W / 2, SCREEN_H / 2, 30);
  }

  // -- GAME OVER -------------------------------------------------------------

  function drawGameOver(
    c: CanvasRenderingContext2D,
    state: GameState,
  ): void {
    // Dim the whole screen.
    c.save();
    c.fillStyle = "rgba(4,2,10,0.7)";
    c.fillRect(0, 0, SCREEN_W, SCREEN_H);
    c.restore();

    // "GAME OVER" in red Creepster at a fixed 44px (no auto-fit), centered.
    const size = 44;
    c.save();
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.shadowColor = "rgba(255,40,30,0.7)";
    c.shadowBlur = 8;
    c.fillStyle = "#ff2b2b";
    c.font = titleFont(size);
    c.fillText("GAME OVER", SCREEN_W / 2, SCREEN_H / 2 - 14);
    c.restore();

    // Final score below it.
    c.save();
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillStyle = "#ffe08a";
    c.font = HUD_FONT;
    c.fillText(gameOverScoreText(state.score), SCREEN_W / 2, SCREEN_H / 2 + 22);
    // Quick replay (Requirement 54.7): once the 1 s lockout is over, a 1 Hz
    // blinking prompt under the score (25 glyphs x 8 px = 200 px wide).
    if (replayPromptOn(state)) {
      c.fillStyle = "#c8b8e0";
      c.fillText(REPLAY_PROMPT, SCREEN_W / 2, SCREEN_H / 2 + 44);
    }
    c.restore();
  }

  // -- NEW HIGH SCORE / ENTER YOUR INITIALS (Requirement 36.8) ----------------

  let newHighSize = 0;
  function drawInitials(c: CanvasRenderingContext2D, state: GameState): void {
    const H = HISCORE;
    const ini = state.initials;
    if (!ini) return;
    c.save();
    c.fillStyle = "rgba(4,2,10,0.78)";
    c.fillRect(0, 0, SCREEN_W, SCREEN_H);
    c.restore();

    if (newHighSize === 0) {
      newHighSize = fitText(measurer, "NEW HIGH SCORE", H.entryTitleMaxWidth, TITLE_FONT_FAMILY, H.entryTitleMaxPx);
    }
    c.save();
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.shadowColor = "rgba(255,40,30,0.7)";
    c.shadowBlur = 8;
    c.fillStyle = H.entryTitleColor;
    c.font = titleFont(newHighSize);
    c.fillText("NEW HIGH SCORE", SCREEN_W / 2, 52);
    c.restore();

    c.save();
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.font = HUD_FONT;
    c.fillStyle = H.entryTextColor;
    c.fillText(gameOverScoreText(state.score), SCREEN_W / 2, 86);
    c.fillStyle = H.entryDimColor;
    const rank = Math.min(2, rankFor(state.hiTable, state.score));
    c.fillText(RANK_TEXT[rank]!, SCREEN_W / 2, 100);
    c.fillStyle = H.entryTextColor;
    c.fillText(INITIALS_PROMPT, SCREEN_W / 2, 124);

    // Three 16px letter slots (Press Start 2P draws crisp at multiples of 8).
    c.font = SLOT_FONT;
    const gap = 28;
    const y = 154;
    const blinkOn = Math.floor(state.time * 3) % 2 === 0;
    for (let i = 0; i < 3; i++) {
      const x = SCREEN_W / 2 + (i - 1) * gap;
      const sel = i === ini.cursor;
      c.fillStyle = sel ? H.entrySlotColor : H.entryTextColor;
      const ch = ini.slots[i]!;
      // A space shows as an empty slot; the underline marks it.
      if (ch !== " " && (!sel || blinkOn || ini.t < 0.6)) c.fillText(ch, x, y);
      c.fillRect(x - 8, y + 11, 16, 2);
    }

    // Controls hint (Requirement 52) and the idle countdown.
    c.font = HUD_FONT;
    c.fillStyle = H.entryDimColor;
    for (let i = 0; i < INITIALS_HINTS.length; i++) c.fillText(INITIALS_HINTS[i]!, SCREEN_W / 2, 186 + i * 12);
    const left = Math.max(0, Math.ceil(H.idleConfirmSeconds - ini.idleT));
    if (left <= 10) {
      c.fillStyle = H.entryTitleColor;
      c.textAlign = "right";
      c.fillText(countdownText(left), SCREEN_W - 8, 228);
    }
    c.restore();
  }

  // -- HOW TO PLAY (help page, Requirement 50) -------------------------------

  let helpTitleSize = 0;
  /** The four possible layouts ({warning, reduceFlashing}), built once each. */
  const helpLayouts: Array<HelpLayout | null> = [null, null, null, null];

  function drawHelpPage(
    c: CanvasRenderingContext2D,
    cache: SpriteCache,
    warning: boolean,
    flashOn: boolean,
    clock: number,
  ): void {
    // Dim the frozen frame almost fully (0.95) so no game text competes with
    // the page; the page's own amber/green text and rule keep the CRT
    // lighting the room.
    c.save();
    c.fillStyle = "rgba(6,3,14,0.95)";
    c.fillRect(0, 0, SCREEN_W, SCREEN_H);
    // A thin amber rule frames the page, like a printed instruction card.
    c.strokeStyle = "rgba(255,176,32,0.38)";
    c.lineWidth = 1;
    c.strokeRect(6.5, 6.5, SCREEN_W - 13, SCREEN_H - 13);
    c.restore();

    const li = (warning ? 2 : 0) + (flashOn ? 1 : 0);
    let layout = helpLayouts[li];
    if (!layout) {
      layout = helpLayout({ warning, reduceFlashing: flashOn });
      helpLayouts[li] = layout;
    }

    if (helpTitleSize === 0) {
      helpTitleSize = fitText(measurer, HELP_TITLE_TEXT, HELP_MAX_WIDTH, TITLE_FONT_FAMILY, layout.title.px);
    }
    drawTitleWord(c, HELP_TITLE_TEXT, SCREEN_W / 2, layout.title.y, helpTitleSize);

    // "PLAY WITH YOUR KEYBOARD!" above the title, blinking on the render clock
    // (state.time is frozen while help is open).
    if (layout.warning && helpWarningVisible(clock)) {
      c.save();
      c.shadowColor = HELP_WARNING.color;
      c.shadowBlur = 4;
      drawHelpRow(c, layout.warning);
      c.restore();
    }

    drawPointTable(c, cache, layout.pointTable.y0, layout.pointTable.rowH, HELP_FONT, HELP_TABLE_ICON_RIGHT, HELP_TABLE_TEXT_X);

    for (let r = 0; r < layout.rows.length; r++) drawHelpRow(c, layout.rows[r]!);
  }

  /** One body row, centered horizontally; glyph cells drawn as pixel art. */
  function drawHelpRow(c: CanvasRenderingContext2D, row: HelpRow): void {
    c.save();
    c.font = HELP_FONT;
    c.textAlign = "left";
    c.textBaseline = "middle";
    let x = Math.round(SCREEN_W / 2 - (rowCells(row) * HELP_CELL) / 2);
    for (let i = 0; i < row.segments.length; i++) {
      const seg = row.segments[i]!;
      if ("text" in seg) {
        c.fillStyle = seg.color;
        c.fillText(seg.text, x, row.y);
        x += seg.text.length * HELP_CELL;
      } else {
        // Pixel-art glyph in one cell; 7 ink rows scaled by HELP_CELL / 8,
        // centered on the row like the font's own ink.
        c.drawImage(glyphCanvas(seg), x, Math.round(row.y - GLYPH_INK / 2));
        x += HELP_CELL;
      }
    }
    c.restore();
  }

  function setReduceFlashing(on: boolean): void {
    reduceFlashing = on;
  }
  return { canvas, ctx, draw, flash, hitFlash, setReduceFlashing };
}

// -- Canvas helpers ----------------------------------------------------------

function makeCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
}

function get2d(c: HTMLCanvasElement): CanvasRenderingContext2D {
  const ctx = c.getContext("2d");
  if (!ctx) {
    throw new Error("render2d: 2D canvas context unavailable");
  }
  return ctx;
}

// -- Deterministic hashing (no Math.random in the render loop) ---------------

/** Cheap integer hash → [0,1). Stable per integer input. */
function hash01(n: number): number {
  // Murmur3-style 32-bit finalizer. (A bare xorshift leaves small inputs tiny,
  // e.g. hash01(1) ~ 0.00006, which piled every star into the top-left pixel.)
  let x = Math.imul((n | 0) ^ 0x9e3779b9, 0x85ebca6b);
  x ^= x >>> 13;
  x = Math.imul(x, 0xc2b2ae35);
  x ^= x >>> 16;
  // >>> 0 → unsigned, divide to [0,1).
  return (x >>> 0) / 4294967296;
}

// -- Background (rendered once) ----------------------------------------------

/**
 * Paint the static night sky into an offscreen 320x240 canvas: vertical
 * gradient, glowing pale-green moon top-right, rolling hills, a graveyard
 * skyline of tombstones and crosses, and a bare dead tree. Returned once and
 * blitted every frame.
 */
function renderBackground(): HTMLCanvasElement {
  const c = makeCanvas(SCREEN_W, SCREEN_H);
  const g = get2d(c);

  // Vertical sky gradient.
  const sky = g.createLinearGradient(0, 0, 0, SCREEN_H);
  sky.addColorStop(0, "#0a0520");
  sky.addColorStop(0.5, "#2a1450");
  sky.addColorStop(1, "#41205e");
  g.fillStyle = sky;
  g.fillRect(0, 0, SCREEN_W, SCREEN_H);

  drawMoon(g);
  drawHills(g);
  drawGraveyard(g);
  drawDeadTree(g);

  return c;
}

function drawMoon(g: CanvasRenderingContext2D): void {
  const mx = 250;
  const my = 54;
  const r = 20;

  // Soft outer glow (large faint radial halo). Requirement 27.22: glow and
  // disc lowered one step at checkpoint 24.7 (was 0.55 / 0.22, disc #f2fff2 ->
  // #a8dcb8) so the disc keeps its outline inside the bloom.
  const glow = g.createRadialGradient(mx, my, r * 0.4, mx, my, r * 4.2);
  glow.addColorStop(0, "rgba(210,255,225,0.38)");
  glow.addColorStop(0.35, "rgba(170,230,195,0.15)");
  glow.addColorStop(1, "rgba(120,200,160,0)");
  g.fillStyle = glow;
  g.beginPath();
  g.arc(mx, my, r * 4.2, 0, Math.PI * 2);
  g.fill();

  // Moon disc — pale green, slightly brighter at its upper-left.
  const disc = g.createRadialGradient(
    mx - r * 0.3,
    my - r * 0.3,
    r * 0.2,
    mx,
    my,
    r,
  );
  disc.addColorStop(0, "#e2f5e4");
  disc.addColorStop(0.7, "#c6e6cf");
  disc.addColorStop(1, "#9ccfac");
  g.fillStyle = disc;
  g.beginPath();
  g.arc(mx, my, r, 0, Math.PI * 2);
  g.fill();

  // A couple of faint craters for texture.
  g.fillStyle = "rgba(150,195,165,0.35)";
  g.beginPath();
  // moveTo before each arc so the sub-paths are not joined by stray lines.
  g.moveTo(mx + 5 + 3, my - 4);
  g.arc(mx + 5, my - 4, 3, 0, Math.PI * 2);
  g.moveTo(mx - 6 + 2.2, my + 5);
  g.arc(mx - 6, my + 5, 2.2, 0, Math.PI * 2);
  g.moveTo(mx + 2 + 1.6, my + 7);
  g.arc(mx + 2, my + 7, 1.6, 0, Math.PI * 2);
  g.fill();
}

function drawHills(g: CanvasRenderingContext2D): void {
  // Two overlapping rolling-hill silhouettes near the horizon (~y 198-210).
  const back = 202;
  g.fillStyle = "#1b1030";
  g.beginPath();
  g.moveTo(0, SCREEN_H);
  g.lineTo(0, back);
  for (let x = 0; x <= SCREEN_W; x += 8) {
    const y = back - Math.sin(x * 0.03) * 7 - Math.sin(x * 0.011 + 1.3) * 5;
    g.lineTo(x, y);
  }
  g.lineTo(SCREEN_W, SCREEN_H);
  g.closePath();
  g.fill();

  const front = 210;
  g.fillStyle = "#120a22";
  g.beginPath();
  g.moveTo(0, SCREEN_H);
  g.lineTo(0, front);
  for (let x = 0; x <= SCREEN_W; x += 8) {
    const y = front - Math.sin(x * 0.02 + 2.1) * 5 - Math.sin(x * 0.05) * 3;
    g.lineTo(x, y);
  }
  g.lineTo(SCREEN_W, SCREEN_H);
  g.closePath();
  g.fill();
}

function drawGraveyard(g: CanvasRenderingContext2D): void {
  // Tombstones and crosses sitting on the front hill. Dark silhouettes with a
  // faint moonlit rim so they read against the sky.
  const baseY = 214;
  const stone = "#0d0718";
  const rim = "rgba(150,200,170,0.10)";

  // Deterministic placements (hand-chosen so they don't collide with the tree
  // on the right edge or the life icons at the bottom-left HUD area).
  const stones: Array<{ x: number; w: number; h: number; cross: boolean }> = [
    { x: 40, w: 10, h: 12, cross: false },
    { x: 66, w: 8, h: 9, cross: false },
    { x: 92, w: 5, h: 14, cross: true },
    { x: 120, w: 11, h: 13, cross: false },
    { x: 150, w: 5, h: 15, cross: true },
    { x: 176, w: 9, h: 10, cross: false },
    { x: 200, w: 10, h: 12, cross: false },
  ];

  for (const s of stones) {
    if (s.cross) {
      // Simple cross.
      g.fillStyle = stone;
      g.fillRect(s.x - 1, baseY - s.h, 3, s.h);
      g.fillRect(s.x - 3, baseY - s.h + 4, 7, 3);
      g.strokeStyle = rim;
      g.lineWidth = 1;
      g.strokeRect(s.x - 1, baseY - s.h, 3, s.h);
    } else {
      // Rounded-top tombstone.
      g.fillStyle = stone;
      g.beginPath();
      g.moveTo(s.x, baseY);
      g.lineTo(s.x, baseY - s.h + s.w / 2);
      g.arc(s.x + s.w / 2, baseY - s.h + s.w / 2, s.w / 2, Math.PI, 0);
      g.lineTo(s.x + s.w, baseY);
      g.closePath();
      g.fill();
      // Moonlit rim on the left edge.
      g.strokeStyle = rim;
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(s.x + 0.5, baseY);
      g.lineTo(s.x + 0.5, baseY - s.h + s.w / 2);
      g.stroke();
    }
  }
}

function drawDeadTree(g: CanvasRenderingContext2D): void {
  // A bare, gnarled tree silhouette toward the right (clear of the moon glow).
  const x = 288;
  const baseY = 214;
  g.strokeStyle = "#0b0616";
  g.lineCap = "round";

  // Trunk.
  g.lineWidth = 3;
  g.beginPath();
  g.moveTo(x, baseY);
  g.lineTo(x - 1, baseY - 24);
  g.stroke();

  // Branches.
  g.lineWidth = 2;
  const branch = (fromY: number, dx: number, dy: number) => {
    g.beginPath();
    g.moveTo(x - 1, baseY - fromY);
    g.lineTo(x - 1 + dx, baseY - fromY - dy);
    g.stroke();
  };
  branch(24, -8, 8);
  branch(24, 7, 9);
  branch(18, -6, 5);
  branch(20, 5, 4);
  // Twigs.
  g.lineWidth = 1;
  branch(32, -4, 5);
  branch(33, 5, 4);
}

// -- Animated sky (per frame, deterministic from time) -----------------------

const STAR_COUNT = 70;

/**
 * Star table, computed once: per star [x, y, phase, speed, size]. The values
 * are the same stable hashes as before; only the per-frame hashing is gone.
 */
const STARS: Float64Array = (() => {
  const t = new Float64Array(STAR_COUNT * 5);
  for (let i = 0; i < STAR_COUNT; i++) {
    const o = i * 5;
    // Fixed positions in the upper ~2/3 of the sky from a stable hash.
    t[o] = (hash01(i * 2 + 1) * SCREEN_W) | 0;
    t[o + 1] = (hash01(i * 2 + 2) * 150) | 0;
    // Twinkle: brightness oscillates with a per-star phase.
    t[o + 2] = hash01(i * 7 + 3) * Math.PI * 2;
    t[o + 3] = 1.5 + hash01(i * 11 + 5) * 2.5;
    // Most stars are a single pixel; a few are 2px for depth.
    t[o + 4] = hash01(i * 13 + 7) > 0.85 ? 2 : 1;
  }
  return t;
})();

function drawStars(ctx: CanvasRenderingContext2D, time: number): void {
  ctx.save();
  ctx.fillStyle = "#e8ecff";
  for (let o = 0; o < STARS.length; o += 5) {
    const tw = 0.5 + 0.5 * Math.sin(time * STARS[o + 3]! + STARS[o + 2]!);
    ctx.globalAlpha = 0.15 + tw * 0.6;
    const size = STARS[o + 4]!;
    ctx.fillRect(STARS[o]!, STARS[o + 1]!, size, size);
  }
  ctx.restore();
}

const FOG_BANDS = 3;

function drawFog(ctx: CanvasRenderingContext2D, time: number): void {
  ctx.save();
  for (let b = 0; b < FOG_BANDS; b++) {
    // Each band sits low over the hills and drifts horizontally. Wrapping the
    // offset keeps it seamless without allocating geometry.
    const y = 190 + b * 10;
    const h = 16 - b * 2;
    const speed = 6 + b * 4;
    const drift = (time * speed) % (SCREEN_W + 120);
    const x = -60 + drift;
    // The band gradient depends only on the band (vertical, fixed y), so it
    // is built once per context and reused.
    const cache = gradientsFor(ctx);
    let grad = cache.get(GRAD_KEY_FOG + b);
    if (!grad) {
      const alpha = 0.06 + b * 0.015;
      grad = ctx.createLinearGradient(0, y, 0, y + h);
      grad.addColorStop(0, "rgba(120,140,170,0)");
      grad.addColorStop(0.5, `rgba(150,165,190,${alpha})`);
      grad.addColorStop(1, "rgba(120,140,170,0)");
      cache.set(GRAD_KEY_FOG + b, grad);
    }
    ctx.fillStyle = grad;
    // Two copies offset by the wrap width give a continuous scroll.
    ctx.fillRect(x - (SCREEN_W + 120), y, SCREEN_W + 120, h);
    ctx.fillRect(x, y, SCREEN_W + 120, h);
  }
  ctx.restore();
}

// -- Sprite rasterization + cache --------------------------------------------

/**
 * Rasterize one frame of a string-grid sprite into a small canvas at 1px per
 * grid cell. Transparent cells are "." or " ". When `flash` is set, every solid
 * pixel is painted white (the hit flash). Results are cached by the caller.
 */
function rasterizeSprite(
  def: SpriteDef,
  frame: number,
  flash: boolean,
): HTMLCanvasElement {
  const rows = def.frames[frame % def.frames.length];
  const c = makeCanvas(def.w, def.h);
  const g = get2d(c);
  for (let row = 0; row < def.h; row++) {
    const line = rows[row] ?? "";
    for (let col = 0; col < def.w; col++) {
      const ch = line[col] ?? ".";
      if (ch === "." || ch === " ") continue;
      const color = flash ? "#ffffff" : def.palette[ch];
      if (!color) continue;
      g.fillStyle = color;
      g.fillRect(col, row, 1, 1);
    }
  }
  return c;
}

/** Sprite rasters per def, indexed by `frame * 2 + (flash ? 1 : 0)`. */
type SpriteCache = Map<SpriteDef, Array<HTMLCanvasElement | undefined>>;

function spriteFor(
  cache: SpriteCache,
  def: SpriteDef,
  frame: number,
  flash: boolean,
): HTMLCanvasElement {
  let slots = cache.get(def);
  if (!slots) {
    slots = [];
    cache.set(def, slots);
  }
  const idx = (frame % def.frames.length) * 2 + (flash ? 1 : 0);
  let cached = slots[idx];
  if (!cached) {
    cached = rasterizeSprite(def, frame, flash);
    slots[idx] = cached;
  }
  return cached;
}

/** Two-frame animation index driven by sim time (≈ 4 flaps/sec). */
function animFrame(time: number): number {
  return Math.floor(time * 4) % 2;
}

function spriteDefFor(enemy: Enemy): SpriteDef {
  switch (enemy.kind) {
    case "ghost":
      return GHOST;
    case "bat":
      return BAT;
    case "skull":
      return SKULL;
  }
}

// -- Glow sprites (painted once) ---------------------------------------------

interface FxSprites {
  /** Warm lantern glow, radius 22, centered at (22, 22). Drawn "lighter". */
  lanternGlow: HTMLCanvasElement;
  /** Green ectoplasm shot, radius 4, centered at (4, 4). */
  ectoplasm: HTMLCanvasElement;
  /** Violet aimed shot with its white core, radius 3.5, centered at (4, 4). */
  aimed: HTMLCanvasElement;
}

/** Paint one radial-gradient disc of `radius` into a square canvas. */
function glowSprite(
  size: number,
  radius: number,
  stops: ReadonlyArray<readonly [number, string]>,
  inner = 0,
): HTMLCanvasElement {
  const c = makeCanvas(size, size);
  const g = get2d(c);
  const cx = size / 2;
  const grad = g.createRadialGradient(cx, cx, inner, cx, cx, radius);
  for (const [t, color] of stops) grad.addColorStop(t, color);
  g.fillStyle = grad;
  g.beginPath();
  g.arc(cx, cx, radius, 0, Math.PI * 2);
  g.fill();
  return c;
}

function createFxSprites(): FxSprites {
  const lanternGlow = glowSprite(
    44,
    22,
    [
      [0, "rgba(255,210,110,0.55)"],
      [0.5, "rgba(255,170,70,0.20)"],
      [1, "rgba(255,150,60,0)"],
    ],
    2,
  );
  const ectoplasm = glowSprite(8, 4, [
    [0, "#d6ffce"],
    [0.5, "#5bff7a"],
    [1, "rgba(40,180,70,0)"],
  ]);
  const aimed = glowSprite(8, 3.5, [
    [0, "#ffffff"],
    [0.4, "#b48dff"],
    [1, "rgba(120,60,200,0)"],
  ]);
  return { lanternGlow, ectoplasm, aimed };
}

// -- Entity drawing ----------------------------------------------------------
//
// Index loops (no iterator objects) and no per-object gradients: glows are
// pre-painted sprites (FxSprites) blitted at integer positions.

function drawEntities(
  ctx: CanvasRenderingContext2D,
  state: GameState,
  cache: SpriteCache,
  fx: FxSprites,
): void {
  const frame = animFrame(state.time);

  // Enemies.
  const enemies = state.enemies;
  for (let i = 0; i < enemies.length; i++) {
    const e = enemies[i]!;
    const def = spriteDefFor(e);
    const img = spriteFor(cache, def, frame, e.flashT > 0);
    // Center the sprite on its position.
    const dx = Math.round(e.pos.x - def.w / 2);
    const dy = Math.round(e.pos.y - def.h / 2);
    ctx.drawImage(img, dx, dy);
  }

  // Enemy shots.
  const shots = state.enemyShots;
  for (let i = 0; i < shots.length; i++) {
    const s = shots[i]!;
    if (s.kind === "straight") {
      drawEctoplasm(ctx, fx, s.pos.x, s.pos.y, state.time);
    } else {
      drawAimedShot(ctx, fx, s.pos.x, s.pos.y);
    }
  }

  // Player bolts.
  const bolts = state.bolts;
  for (let i = 0; i < bolts.length; i++) {
    const b = bolts[i]!;
    drawBolt(ctx, b.pos.x, b.pos.y);
  }

  // Player lantern (with a soft radial glow). Drawn last so its glow sits over
  // the playfield near the bottom.
  if (shouldDrawPlayer(state)) {
    drawPlayer(ctx, state, cache, fx, frame);
  }
}

/** The player lantern is shown whenever there is an active ship to control. */
function shouldDrawPlayer(state: GameState): boolean {
  return (
    state.phase === "playing" ||
    state.phase === "night" ||
    state.phase === "coinInserted"
  );
}

function drawPlayer(
  ctx: CanvasRenderingContext2D,
  state: GameState,
  cache: SpriteCache,
  fx: FxSprites,
  frame: number,
): void {
  const px = state.player.pos.x;
  const py = state.player.pos.y;

  // Blink during invulnerability (toggle a few times a second).
  if (state.invuln > 0 && Math.floor(state.time * 10) % 2 === 0) {
    return;
  }

  // Soft warm glow around the lantern (additive).
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  ctx.drawImage(fx.lanternGlow, Math.round(px) - 22, Math.round(py) - 22);
  ctx.restore();

  const img = spriteFor(cache, LANTERN, frame, false);
  const dx = Math.round(px - LANTERN.w / 2);
  const dy = Math.round(py - LANTERN.h / 2);
  ctx.drawImage(img, dx, dy);
}

/** Player shot: a bright warm vertical streak. */
function drawBolt(ctx: CanvasRenderingContext2D, x: number, y: number): void {
  ctx.fillStyle = "#fff2b0";
  ctx.fillRect(Math.round(x) - 1, Math.round(y) - 4, 2, 7);
  ctx.fillStyle = "rgba(255,180,90,0.7)";
  ctx.fillRect(Math.round(x) - 1, Math.round(y) + 3, 2, 3);
}

/** Straight-down formation shot: green flickering ectoplasm. */
function drawEctoplasm(
  ctx: CanvasRenderingContext2D,
  fx: FxSprites,
  x: number,
  y: number,
  time: number,
): void {
  const flick = 0.6 + 0.4 * Math.sin(time * 30 + (x + y));
  const prev = ctx.globalAlpha;
  ctx.globalAlpha = flick;
  ctx.drawImage(fx.ectoplasm, Math.round(x) - 4, Math.round(y) - 4);
  ctx.globalAlpha = prev;
}

/** Aimed diver shot: a sharper, cooler bolt, distinct from the ectoplasm. */
function drawAimedShot(
  ctx: CanvasRenderingContext2D,
  fx: FxSprites,
  x: number,
  y: number,
): void {
  const rx = Math.round(x);
  const ry = Math.round(y);
  ctx.drawImage(fx.aimed, rx - 4, ry - 4);
  // Core pixel for crispness.
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(rx, ry - 1, 1, 3);
}

// -- Transient feedback (read-only) ------------------------------------------

function drawBursts(ctx: CanvasRenderingContext2D, state: GameState): void {
  const bursts = state.bursts;
  if (!bursts || bursts.length === 0) return;
  ctx.save();
  for (let i = 0; i < bursts.length; i++) {
    const b = bursts[i]!;
    // Fade out over the particle's remaining lifetime (sim ages `t`).
    const alpha = Math.max(0, Math.min(1, b.t / BURST_LIFETIME));
    ctx.globalAlpha = alpha;
    ctx.fillStyle = b.color;
    ctx.fillRect(Math.round(b.pos.x), Math.round(b.pos.y), 2, 2);
  }
  ctx.restore();
}

function drawScorePopups(
  ctx: CanvasRenderingContext2D,
  state: GameState,
  fontsLoaded: boolean,
): void {
  const popups = state.scorePopups;
  if (!popups || popups.length === 0) return;
  if (!fontsLoaded) return; // popups are text; skip until fonts are ready.
  ctx.save();
  ctx.textBaseline = "middle";
  ctx.textAlign = "center";
  ctx.font = HUD_FONT;
  ctx.fillStyle = "#ffe08a";
  for (let i = 0; i < popups.length; i++) {
    const p = popups[i]!;
    const alpha = Math.max(0, Math.min(1, p.t / POPUP_LIFETIME));
    ctx.globalAlpha = alpha;
    ctx.fillText(popupText(p.value), Math.round(p.pos.x), Math.round(p.pos.y));
  }
  ctx.restore();
}

// -- HUD ---------------------------------------------------------------------

/** Zero-pad a non-negative score to 6 digits, matching "012340" styling. */
function pad6(n: number): string {
  const v = Math.max(0, Math.floor(n));
  return v.toString().padStart(6, "0");
}

function drawHud(ctx: CanvasRenderingContext2D, state: GameState): void {
  ctx.save();
  ctx.textBaseline = "top";

  // SCORE label + value, top-left (orange).
  ctx.textAlign = "left";
  ctx.fillStyle = COLOR_SCORE;
  ctx.font = HUD_FONT;
  ctx.fillText("SCORE", 6, 6);
  ctx.fillText(scoreText(state.score), 6, 16);

  // HI label + value, centered at top (orange, "012340" styling).
  ctx.textAlign = "center";
  ctx.fillText("HI", SCREEN_W / 2, 6);
  ctx.fillText(hiText(hudHiScore(state)), SCREEN_W / 2, 16);

  // NIGHT n, top-right (mint).
  ctx.textAlign = "right";
  ctx.fillStyle = COLOR_NIGHT;
  ctx.fillText(nightText(state.wave), SCREEN_W - 6, 6);

  ctx.restore();

  // Spare-life lantern icons, bottom-left: (lives - 1) icons.
  drawLifeIcons(ctx, state);
}

function drawLifeIcons(
  ctx: CanvasRenderingContext2D,
  state: GameState,
): void {
  const spares = Math.max(0, state.lives - 1);
  if (spares === 0) return;

  // Small lantern glyph per spare life, bottom-left, matching the screenshots.
  const iconW = 9;
  const iconH = 9;
  const gap = 3;
  const x0 = 6;
  const y0 = SCREEN_H - iconH - 6;

  for (let i = 0; i < spares; i++) {
    const x = x0 + i * (iconW + gap);
    drawLanternIcon(ctx, x, y0, iconW, iconH);
  }
}

/** A compact lantern icon (not the full sprite) for the life counter. */
function drawLanternIcon(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
): void {
  ctx.save();
  // Iron frame.
  ctx.fillStyle = "#c86a1a";
  ctx.fillRect(x, y + 1, w, h - 2);
  // Glowing core.
  ctx.fillStyle = "#ffe85a";
  ctx.fillRect(x + 2, y + 2, w - 4, h - 4);
  // Top handle.
  ctx.strokeStyle = "#9a5416";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x + 2, y + 1);
  ctx.lineTo(x + w / 2, y - 2);
  ctx.lineTo(x + w - 2, y + 1);
  ctx.stroke();
  ctx.restore();
}

// -- Big display titles (attract / NIGHT banner / game over) -----------------

/**
 * Draw one centered title word in Creepster at `size` px with a yellow→orange
 * vertical gradient and a soft orange glow + drop shadow, matching the stacked
 * GRAVEYARD / SHIFT treatment in `04-attract-title.png`. `cy` is the vertical
 * center of the word. Callers must have confirmed fonts are loaded.
 */
function drawTitleWord(
  ctx: CanvasRenderingContext2D,
  text: string,
  cx: number,
  cy: number,
  size: number,
): void {
  ctx.save();
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = titleFont(size);

  // Vertical yellow→orange gradient across the glyph height. Titles sit at a
  // few fixed (cy, size) pairs, so each gradient is built once and cached.
  const cache = gradientsFor(ctx);
  const key = GRAD_KEY_TITLE + Math.round(cy) * 256 + Math.round(size);
  let grad = cache.get(key);
  if (!grad) {
    const half = size / 2;
    grad = ctx.createLinearGradient(0, cy - half, 0, cy + half);
    grad.addColorStop(0, TITLE_TOP);
    grad.addColorStop(1, TITLE_BOTTOM);
    cache.set(key, grad);
  }

  // Soft orange glow / drop shadow underneath the fill.
  ctx.shadowColor = "rgba(255,120,30,0.85)";
  ctx.shadowBlur = Math.max(4, size * 0.22);
  ctx.shadowOffsetY = 1;
  ctx.fillStyle = grad;
  ctx.fillText(text, cx, cy);
  ctx.restore();
}

// -- Attract point table -----------------------------------------------------

/**
 * Draw the point table from `04-attract-title.png`: the ghost, bat, and skull
 * sprite icons each followed by "= nnn PTS". Icons are the real cached sprite
 * rasters so they match the in-game enemies.
 */
const POINT_ROWS: ReadonlyArray<{ def: SpriteDef; label: string }> = [
  { def: GHOST, label: "= 100 PTS" },
  { def: BAT, label: "= 150 PTS" },
  { def: SKULL, label: "= 300 PTS" },
];

function drawPointTable(
  ctx: CanvasRenderingContext2D,
  cache: SpriteCache,
  y0 = 130,
  rowH = 16,
  font = HUD_FONT,
  // Column anchors: icon on the left of center, text to its right.
  iconRight = SCREEN_W / 2 - 24, // right edge of the icon column
  textX = SCREEN_W / 2 - 14, // left edge of the "= nnn PTS" text
): void {
  const rows = POINT_ROWS;

  ctx.save();
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.font = font;
  ctx.fillStyle = "#e8e2c8";

  for (let i = 0; i < rows.length; i++) {
    const r = rows[i]!;
    const cy = y0 + i * rowH;
    const img = spriteFor(cache, r.def, 0, false);
    // Right-align the icon within its column, vertically centered.
    const dx = Math.round(iconRight - r.def.w);
    const dy = Math.round(cy - r.def.h / 2);
    ctx.drawImage(img, dx, dy);
    ctx.fillText(r.label, textX, cy);
  }
  ctx.restore();
}

// -- Help-page pixel glyphs -------------------------------------------------

/** Glyph scale: the 7x7 masks are designed in an 8 px cell (Requirement 50.3). */
const GLYPH_SCALE = HELP_CELL / 8;
/** Ink height of a scaled glyph, px. */
const GLYPH_INK = 7 * GLYPH_SCALE;

/** One small raster per glyph segment (built on first use, then reused). */
const glyphCanvases = new WeakMap<HelpSegment, HTMLCanvasElement>();
function glyphCanvas(seg: HelpSegment & { glyph: keyof typeof HELP_GLYPHS }): HTMLCanvasElement {
  let cv = glyphCanvases.get(seg);
  if (!cv) {
    const mask = HELP_GLYPHS[seg.glyph];
    cv = makeCanvas(HELP_CELL, HELP_CELL);
    const g = get2d(cv);
    g.fillStyle = seg.color;
    for (let y = 0; y < mask.length; y++) {
      const row = mask[y]!;
      for (let x = 0; x < row.length; x++) {
        if (row[x] === "#") g.fillRect(x * GLYPH_SCALE, y * GLYPH_SCALE, GLYPH_SCALE, GLYPH_SCALE);
      }
    }
    glyphCanvases.set(seg, cv);
  }
  return cv;
}

// -- Attract drifting ground ghost -------------------------------------------

/**
 * A single ghost sprite drifting slowly left-to-right along the ground during
 * attract. Its position is derived deterministically from `state.time` (no
 * Math.random, no stored state), matching the lone ghost near the graveyard in
 * `04-attract-title.png`.
 */
function drawAttractGhost(
  ctx: CanvasRenderingContext2D,
  cache: SpriteCache,
  time: number,
): void {
  const frame = animFrame(time);
  const img = spriteFor(cache, GHOST, frame, false);
  // Drift across the full width over ~22 s, wrapping, with a gentle bob.
  const span = SCREEN_W + GHOST.w;
  const x = ((time * 10) % span) - GHOST.w;
  const y = 182 + Math.sin(time * 1.3) * 3;
  ctx.save();
  ctx.globalAlpha = 0.85;
  ctx.drawImage(img, Math.round(x), Math.round(y));
  ctx.restore();
}

// -- Explosion flash overlay -------------------------------------------------

/**
 * A brief, faint additive warm tint over the whole screen. Strength combines
 * the renderer-local level `local` (poked via `flash()` from the main loop on
 * an `explosionFlash` event) with an optional transient `flashT` the sim may
 * set on state; the alpha is capped at KILL_FLASH_MAX_ALPHA (0.08) by
 * `killFlashAlpha`. When both are zero this is a no-op. It never mutates
 * state. Requirement 24.1, 24.2.
 */
function drawExplosionFlash(
  ctx: CanvasRenderingContext2D,
  state: GameState,
  local: number,
  reduce: boolean,
): void {
  const a = reduceFlashCap(killFlashAlpha(Math.max(local, readFlash(state))), reduce);
  if (a <= 0) return;
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  // Constant color + globalAlpha: same result as rgba(255,170,80,a) without
  // building a color string every frame.
  ctx.globalAlpha = a;
  ctx.fillStyle = "rgb(255,170,80)";
  ctx.fillRect(0, 0, SCREEN_W, SCREEN_H);
  ctx.restore();
}

/**
 * Red hit-flash overlay: a source-over red wash (pulls the whole image toward
 * red rather than only brightening it). No-op at intensity 0.
 */
function drawHitFlash(ctx: CanvasRenderingContext2D, intensity: number, reduce: boolean): void {
  const a = reduceFlashCap(hitFlashAlpha(intensity), reduce);
  if (a <= 0) return;
  ctx.save();
  ctx.globalCompositeOperation = "source-over";
  ctx.globalAlpha = a;
  ctx.fillStyle = "rgb(255,24,16)";
  ctx.fillRect(0, 0, SCREEN_W, SCREEN_H);
  ctx.restore();
}

/**
 * Read an optional flash strength from state without requiring it in the type.
 * The sim can expose `flashT` (seconds) on the state object; we map it to a
 * [0,1] tint. Returns 0 when the field is absent.
 */
function readFlash(state: GameState): number {
  const v = (state as unknown as { flashT?: number }).flashT;
  if (typeof v !== "number" || !Number.isFinite(v) || v <= 0) return 0;
  // Treat the flash as a short ~0.15 s pulse.
  return Math.min(1, v / 0.15);
}
