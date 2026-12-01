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

// -- Public shape ------------------------------------------------------------

export interface Renderer2D {
  readonly canvas: HTMLCanvasElement; // 320x240
  readonly ctx: CanvasRenderingContext2D;
  draw(state: GameState): void;
  /**
   * Poke a brief warm full-screen flash. The main loop (task 16 / main wiring)
   * calls this when it sees an `explosionFlash` event from the sim, since this
   * layer only receives state, not events. `amount` scales the pulse strength
   * (default 1); multiple pokes accumulate and the flash decays over time in
   * `draw` using `state.time` deltas. Requirement 9.9.
   */
  flash(amount?: number): void;
}

// -- Virtual-screen constants ------------------------------------------------

const SCREEN_W = 320;
const SCREEN_H = 240;

/** HUD / theme colors sampled from the reference screenshots. */
const COLOR_SCORE = "#ff8a2a"; // orange SCORE + HI labels and digits
const COLOR_NIGHT = "#8dffc0"; // mint "NIGHT n"
// Family names are quoted (with a generic fallback) because they are spliced
// into CSS font shorthands like `8px ${HUD_FONT_FAMILY}`. Unquoted
// `8px Press Start 2P` is an INVALID shorthand ("2P" is not an identifier), and
// canvas silently ignores invalid `ctx.font` assignments, so every HUD string
// was drawn in whatever font was set last (the big Creepster title).
const HUD_FONT_FAMILY = '"Press Start 2P", monospace';

/** Display font for the big atmospheric titles (attract, banner, game over). */
const TITLE_FONT_FAMILY = '"Creepster", fantasy';

/** Title gradient stops (yellow at top -> orange at the base), matching 04. */
const TITLE_TOP = "#ffe08a";
const TITLE_BOTTOM = "#ff5a12";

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
  let lastTime = Number.NaN; // seeded on the first frame

  // Cache the fitted GRAVEYARD/SHIFT title sizes. fitText measures per call; the
  // title text is constant so we only recompute once fonts are ready.
  let titleSizes: { graveyard: number; shift: number } | null = null;

  // Per-sprite+frame+flash raster cache. Rasterizing a string grid every frame
  // would churn allocations and pixel work; we cache the small canvases keyed by
  // `${name}#${frame}${flash ? "!" : ""}`.
  const spriteCache = new Map<string, HTMLCanvasElement>();

  function draw(state: GameState): void {
    // Advance the renderer-local flash decay from the sim-time delta. First
    // frame seeds `lastTime`; thereafter the flash fades at ~1/0.15 s so a poke
    // lasts roughly 0.15 s. Clamp dt so a tab-restore gap can't produce a huge
    // step (and ignore a non-increasing time, e.g. a reset to attract).
    if (Number.isFinite(lastTime)) {
      const dt = Math.min(0.1, Math.max(0, state.time - lastTime));
      flashIntensity = Math.max(0, flashIntensity - dt / 0.15);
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
      drawEntities(ctx, state, spriteCache);

      // 4) Transient feedback the sim owns (we read, never mutate).
      drawBursts(ctx, state);
      drawScorePopups(ctx, state, fontsLoaded);

      // 5) HUD.
      if (fontsLoaded) {
        drawHud(ctx, state);
      }

      // 6) NIGHT banner over the live scene while the sim is counting it down.
      if (fontsLoaded && (state.phase === "night" || state.bannerT > 0)) {
        drawNightBanner(ctx, state);
      }

      // 7) GAME OVER: dim overlay + red Creepster title + final score, held for
      //    the sim-managed gameOverT (~5 s).
      if (state.phase === "gameOver" && fontsLoaded) {
        drawGameOver(ctx, state);
      }
    }

    // 8) Warm explosion-flash overlay (additive). Combines the renderer-local
    //    pulse (poked via `flash()`) with an optional sim-driven field so the
    //    room pulses on kills. Requirement 9.9.
    drawExplosionFlash(ctx, state, flashIntensity);
  }

  /** Poke the warm explosion flash. See the interface doc. Requirement 9.9. */
  function flash(amount = 1): void {
    const a = Number.isFinite(amount) ? amount : 1;
    flashIntensity = Math.min(1.5, flashIntensity + Math.max(0, a));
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
    cache: Map<string, HTMLCanvasElement>,
    m: TextMeasurer,
  ): void {
    void m; // measurer is used via ensureTitleSizes() over the shared ctx
    const sizes = ensureTitleSizes();

    // HI score near the top (orange), matching 04.
    c.save();
    c.textAlign = "center";
    c.textBaseline = "top";
    c.fillStyle = COLOR_SCORE;
    c.font = `8px ${HUD_FONT_FAMILY}`;
    c.fillText(`HI ${pad6(state.hiScore)}`, SCREEN_W / 2, 6);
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
    c.font = `8px ${HUD_FONT_FAMILY}`;
    c.fillText("THE NIGHT WATCH NEVER ENDS", SCREEN_W / 2, 108);
    c.restore();

    // Point table with sprite icons: ghost 100, bat 150, skull 300.
    drawPointTable(c, cache);

    // "DIVING FOES SCORE DOUBLE".
    c.save();
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillStyle = "#c8b8e0";
    c.font = `8px ${HUD_FONT_FAMILY}`;
    c.fillText("DIVING FOES SCORE DOUBLE", SCREEN_W / 2, 182);
    c.restore();

    // Blinking INSERT COIN near the bottom (blink from sim time).
    if (Math.floor(state.time * 1.6) % 2 === 0) {
      c.save();
      c.textAlign = "center";
      c.textBaseline = "middle";
      c.fillStyle = "#ffe08a";
      c.font = `8px ${HUD_FONT_FAMILY}`;
      c.fillText("INSERT COIN", SCREEN_W / 2, 204);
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
    drawTitleWord(c, `NIGHT ${state.wave}`, SCREEN_W / 2, SCREEN_H / 2, 30);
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
    c.font = `${size}px ${TITLE_FONT_FAMILY}`;
    c.fillText("GAME OVER", SCREEN_W / 2, SCREEN_H / 2 - 14);
    c.restore();

    // Final score below it.
    c.save();
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillStyle = "#ffe08a";
    c.font = `8px ${HUD_FONT_FAMILY}`;
    c.fillText(`SCORE ${pad6(state.score)}`, SCREEN_W / 2, SCREEN_H / 2 + 22);
    c.restore();
  }

  return { canvas, ctx, draw, flash };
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

  // Soft outer glow (large faint radial halo).
  const glow = g.createRadialGradient(mx, my, r * 0.4, mx, my, r * 4.2);
  glow.addColorStop(0, "rgba(210,255,225,0.55)");
  glow.addColorStop(0.35, "rgba(170,230,195,0.22)");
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
  disc.addColorStop(0, "#f2fff2");
  disc.addColorStop(0.7, "#d6f5df");
  disc.addColorStop(1, "#a8dcb8");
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

function drawStars(ctx: CanvasRenderingContext2D, time: number): void {
  ctx.save();
  for (let i = 0; i < STAR_COUNT; i++) {
    // Fixed positions in the upper ~2/3 of the sky from a stable hash.
    const x = hash01(i * 2 + 1) * SCREEN_W;
    const y = hash01(i * 2 + 2) * 150;
    // Twinkle: brightness oscillates with a per-star phase.
    const phase = hash01(i * 7 + 3) * Math.PI * 2;
    const speed = 1.5 + hash01(i * 11 + 5) * 2.5;
    const tw = 0.5 + 0.5 * Math.sin(time * speed + phase);
    const alpha = 0.15 + tw * 0.6;
    ctx.globalAlpha = alpha;
    ctx.fillStyle = "#e8ecff";
    // Most stars are a single pixel; a few are 2px for depth.
    const size = hash01(i * 13 + 7) > 0.85 ? 2 : 1;
    ctx.fillRect(x | 0, y | 0, size, size);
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
    const alpha = 0.06 + b * 0.015;

    const grad = ctx.createLinearGradient(0, y, 0, y + h);
    grad.addColorStop(0, `rgba(120,140,170,0)`);
    grad.addColorStop(0.5, `rgba(150,165,190,${alpha})`);
    grad.addColorStop(1, `rgba(120,140,170,0)`);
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

function spriteFor(
  cache: Map<string, HTMLCanvasElement>,
  name: string,
  def: SpriteDef,
  frame: number,
  flash: boolean,
): HTMLCanvasElement {
  const key = `${name}#${frame}${flash ? "!" : ""}`;
  let cached = cache.get(key);
  if (!cached) {
    cached = rasterizeSprite(def, frame, flash);
    cache.set(key, cached);
  }
  return cached;
}

/** Two-frame animation index driven by sim time (≈ 4 flaps/sec). */
function animFrame(time: number): number {
  return Math.floor(time * 4) % 2;
}

function spriteDefFor(enemy: Enemy): { name: string; def: SpriteDef } {
  switch (enemy.kind) {
    case "ghost":
      return { name: "ghost", def: GHOST };
    case "bat":
      return { name: "bat", def: BAT };
    case "skull":
      return { name: "skull", def: SKULL };
  }
}

// -- Entity drawing ----------------------------------------------------------

function drawEntities(
  ctx: CanvasRenderingContext2D,
  state: GameState,
  cache: Map<string, HTMLCanvasElement>,
): void {
  const frame = animFrame(state.time);

  // Enemies.
  for (const e of state.enemies) {
    const { name, def } = spriteDefFor(e);
    const flashed = e.flashT > 0;
    const img = spriteFor(cache, name, def, frame, flashed);
    // Center the sprite on its position.
    const dx = Math.round(e.pos.x - def.w / 2);
    const dy = Math.round(e.pos.y - def.h / 2);
    ctx.drawImage(img, dx, dy);
  }

  // Enemy shots.
  for (const s of state.enemyShots) {
    if (s.kind === "straight") {
      drawEctoplasm(ctx, s.pos.x, s.pos.y, state.time);
    } else {
      drawAimedShot(ctx, s.pos.x, s.pos.y);
    }
  }

  // Player bolts.
  ctx.save();
  for (const b of state.bolts) {
    drawBolt(ctx, b.pos.x, b.pos.y);
  }
  ctx.restore();

  // Player lantern (with a soft radial glow). Drawn last so its glow sits over
  // the playfield near the bottom.
  if (shouldDrawPlayer(state)) {
    drawPlayer(ctx, state, cache, frame);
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
  cache: Map<string, HTMLCanvasElement>,
  frame: number,
): void {
  const px = state.player.pos.x;
  const py = state.player.pos.y;

  // Blink during invulnerability (toggle a few times a second).
  if (state.invuln > 0 && Math.floor(state.time * 10) % 2 === 0) {
    return;
  }

  // Soft warm glow around the lantern.
  ctx.save();
  const glow = ctx.createRadialGradient(px, py, 2, px, py, 22);
  glow.addColorStop(0, "rgba(255,210,110,0.55)");
  glow.addColorStop(0.5, "rgba(255,170,70,0.20)");
  glow.addColorStop(1, "rgba(255,150,60,0)");
  ctx.globalCompositeOperation = "lighter";
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(px, py, 22, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  const img = spriteFor(cache, "lantern", LANTERN, frame, false);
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
  x: number,
  y: number,
  time: number,
): void {
  const flick = 0.6 + 0.4 * Math.sin(time * 30 + (x + y));
  ctx.save();
  ctx.globalAlpha = flick;
  const grad = ctx.createRadialGradient(x, y, 0, x, y, 4);
  grad.addColorStop(0, "#d6ffce");
  grad.addColorStop(0.5, "#5bff7a");
  grad.addColorStop(1, "rgba(40,180,70,0)");
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(x, y, 4, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/** Aimed diver shot: a sharper, cooler bolt, distinct from the ectoplasm. */
function drawAimedShot(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
): void {
  ctx.save();
  const grad = ctx.createRadialGradient(x, y, 0, x, y, 3.5);
  grad.addColorStop(0, "#ffffff");
  grad.addColorStop(0.4, "#b48dff");
  grad.addColorStop(1, "rgba(120,60,200,0)");
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(x, y, 3.5, 0, Math.PI * 2);
  ctx.fill();
  // Core pixel for crispness.
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(Math.round(x), Math.round(y) - 1, 1, 3);
  ctx.restore();
}

// -- Transient feedback (read-only) ------------------------------------------

function drawBursts(ctx: CanvasRenderingContext2D, state: GameState): void {
  const bursts = state.bursts;
  if (!bursts || bursts.length === 0) return;
  ctx.save();
  for (const b of bursts) {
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
  ctx.font = `8px ${HUD_FONT_FAMILY}`;
  for (const p of popups) {
    const alpha = Math.max(0, Math.min(1, p.t / POPUP_LIFETIME));
    ctx.globalAlpha = alpha;
    ctx.fillStyle = "#ffe08a";
    ctx.fillText(String(p.value), Math.round(p.pos.x), Math.round(p.pos.y));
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
  ctx.font = `8px ${HUD_FONT_FAMILY}`;
  ctx.fillText("SCORE", 6, 6);
  ctx.font = `8px ${HUD_FONT_FAMILY}`;
  ctx.fillText(pad6(state.score), 6, 16);

  // HI label + value, centered at top (orange, "012340" styling).
  ctx.textAlign = "center";
  ctx.fillStyle = COLOR_SCORE;
  ctx.font = `8px ${HUD_FONT_FAMILY}`;
  ctx.fillText("HI", SCREEN_W / 2, 6);
  ctx.font = `8px ${HUD_FONT_FAMILY}`;
  ctx.fillText(pad6(state.hiScore), SCREEN_W / 2, 16);

  // NIGHT n, top-right (mint).
  ctx.textAlign = "right";
  ctx.fillStyle = COLOR_NIGHT;
  ctx.font = `8px ${HUD_FONT_FAMILY}`;
  ctx.fillText(`NIGHT ${state.wave}`, SCREEN_W - 6, 6);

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
  ctx.font = `${size}px ${TITLE_FONT_FAMILY}`;

  // Vertical yellow→orange gradient across the glyph height.
  const half = size / 2;
  const grad = ctx.createLinearGradient(0, cy - half, 0, cy + half);
  grad.addColorStop(0, TITLE_TOP);
  grad.addColorStop(1, TITLE_BOTTOM);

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
function drawPointTable(
  ctx: CanvasRenderingContext2D,
  cache: Map<string, HTMLCanvasElement>,
): void {
  const rows: Array<{ name: string; def: SpriteDef; pts: number }> = [
    { name: "ghost", def: GHOST, pts: 100 },
    { name: "bat", def: BAT, pts: 150 },
    { name: "skull", def: SKULL, pts: 300 },
  ];

  // Column anchors: icon on the left of center, text to its right.
  const iconRight = SCREEN_W / 2 - 24; // right edge of the icon column
  const textX = SCREEN_W / 2 - 14; // left edge of the "= nnn PTS" text
  const y0 = 130;
  const rowH = 16;

  ctx.save();
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.font = `8px ${HUD_FONT_FAMILY}`;
  ctx.fillStyle = "#e8e2c8";

  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const cy = y0 + i * rowH;
    const img = spriteFor(cache, r.name, r.def, 0, false);
    // Right-align the icon within its column, vertically centered.
    const dx = Math.round(iconRight - r.def.w);
    const dy = Math.round(cy - r.def.h / 2);
    ctx.drawImage(img, dx, dy);
    ctx.fillText(`= ${r.pts} PTS`, textX, cy);
  }
  ctx.restore();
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
  cache: Map<string, HTMLCanvasElement>,
  time: number,
): void {
  const frame = animFrame(time);
  const img = spriteFor(cache, "ghost", GHOST, frame, false);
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
 * A brief additive warm tint over the whole screen. Strength combines the
 * renderer-local pulse `local` (poked via `flash()` from the main loop on an
 * `explosionFlash` event) with an optional transient `flashT` the sim may set
 * on state. When both are zero this is a no-op. It never mutates state.
 * Requirement 9.9.
 */
function drawExplosionFlash(
  ctx: CanvasRenderingContext2D,
  state: GameState,
  local: number,
): void {
  const flash = Math.max(local, readFlash(state));
  if (flash <= 0) return;
  const a = Math.min(0.6, flash);
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  ctx.fillStyle = `rgba(255,170,80,${a})`;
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
