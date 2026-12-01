import * as THREE from "three";

import { loadFonts } from "./fonts";
import { createRenderer2D } from "./game/render2d";
import { loadHiScore } from "./game/hiscore";
import { createInitialState } from "./game/state";
import { step } from "./game/update";
import type { InputCommand } from "./game/types";

// Entry point. The full 3D wiring (Three.js scene, CRT shader, screen-driven
// lights, camera, audio, and the real src/input layer) is built up in later
// tasks (10+). This skeleton stands alone so the task 9.4 checkpoint can view
// the pure sim: it runs `step`, paints the 320x240 game image with the 2D
// renderer, and shows that canvas directly on the page (scaled up with crisp
// pixels). A 320x240 CanvasTexture is created now so task 12's CRT material can
// consume it unchanged; it is built here but not yet rendered through any
// WebGL context (CanvasTexture construction needs no renderer).

const FONT_FAMILIES = ["Creepster", "Press Start 2P", "Space Grotesk"];

// -- Font loading ------------------------------------------------------------

// Kick off font loading but do NOT await it before starting the loop. The 2D
// renderer takes the promise and gates its text on it, so the loop can start
// immediately and the first frame after fonts resolve paints the HUD text.
// `loadFonts` resolves with a result flag; the renderer only needs a signal, so
// adapt it to `Promise<void>`.
const fontsReady: Promise<void> = loadFonts(FONT_FAMILIES, 3000).then(() => {});

// -- 2D renderer + game texture ----------------------------------------------

const r2d = createRenderer2D(fontsReady);

// 320x240 texture over the renderer's canvas. The CRT material (task 12) reads
// this; configure it per design (§Three.js renderer): sRGB color space, linear
// filtering, no mipmaps. Constructing the texture does not require a WebGL
// context — it is uploaded lazily when a renderer first draws with it.
const gameTex = new THREE.CanvasTexture(r2d.canvas);
gameTex.colorSpace = THREE.SRGBColorSpace;
gameTex.minFilter = THREE.LinearFilter;
gameTex.magFilter = THREE.LinearFilter;
gameTex.generateMipmaps = false;

// -- Game state --------------------------------------------------------------

const state0 = createInitialState(loadHiScore());
let state = state0;

// -- TEMPORARY keyboard input ------------------------------------------------
//
// TEMPORARY: this hand-rolled keyboard handling exists only so the pre-3D
// checkpoint can exercise the attract/coin/play flow. It will be deleted and
// replaced by the real `src/input` layer in task 14. `insertCoin` is
// edge-triggered: it is true for exactly one frame on the keydown that
// requested a coin, then cleared after the next `step`.

const held = {
  moveLeft: false,
  moveRight: false,
  fire: false,
  toggleCamera: false,
};
let coinPulse = false;

function isMoveLeft(code: string): boolean {
  return code === "ArrowLeft" || code === "KeyA";
}
function isMoveRight(code: string): boolean {
  return code === "ArrowRight" || code === "KeyD";
}
function isFire(code: string): boolean {
  return code === "Space" || code === "KeyZ" || code === "KeyX";
}
function isCoin(code: string): boolean {
  return code === "Enter" || code === "Space" || code === "Digit1";
}

window.addEventListener("keydown", (e: KeyboardEvent) => {
  // Stop the page from scrolling on arrows / space.
  if (e.code === "Space" || e.code.startsWith("Arrow")) {
    e.preventDefault();
  }
  if (isMoveLeft(e.code)) held.moveLeft = true;
  if (isMoveRight(e.code)) held.moveRight = true;
  if (isFire(e.code)) held.fire = true;
  if (e.code === "KeyC") held.toggleCamera = true;
  // Edge-trigger the coin on the keydown itself (ignore auto-repeat).
  if (isCoin(e.code) && !e.repeat) coinPulse = true;
});

window.addEventListener("keyup", (e: KeyboardEvent) => {
  if (e.code === "Space" || e.code.startsWith("Arrow")) {
    e.preventDefault();
  }
  if (isMoveLeft(e.code)) held.moveLeft = false;
  if (isMoveRight(e.code)) held.moveRight = false;
  if (isFire(e.code)) held.fire = false;
  if (e.code === "KeyC") held.toggleCamera = false;
});

// -- DOM mount ---------------------------------------------------------------
//
// Show the 320x240 game canvas directly on the page for the checkpoint: scale
// it up with crisp pixels, center it on a dark background, and add a short hint
// describing the temporary controls.

function mount(): void {
  const host = document.getElementById("app") ?? document.body;
  host.replaceChildren();

  const container = document.createElement("div");
  container.style.cssText = [
    "position:absolute",
    "inset:0",
    "display:flex",
    "flex-direction:column",
    "align-items:center",
    "justify-content:center",
    "gap:16px",
    "background:#020104",
  ].join(";");

  r2d.canvas.style.cssText = [
    "width:768px", // 320 * 2.4, well within the 640-960 range
    "height:576px", // 240 * 2.4, keep the 4:3 aspect
    "image-rendering:pixelated",
    "background:#000",
    "box-shadow:0 0 40px rgba(120,60,200,0.35)",
  ].join(";");

  const hint = document.createElement("p");
  hint.textContent =
    "Enter = insert coin  ·  \u2190/\u2192 move  ·  Space = fire  (temporary 2D preview)";
  hint.style.cssText = [
    "margin:0",
    "color:#8a7fb0",
    "font:12px system-ui,sans-serif",
    "letter-spacing:0.04em",
  ].join(";");

  container.append(r2d.canvas, hint);
  host.append(container);
}

// -- Render loop -------------------------------------------------------------

let last = performance.now();

function frame(now: number): void {
  // Clamp dt to the sim's maximum step (requirement 23.5) so a long pause
  // (backgrounded tab) can never inject a huge timestep.
  const dt = Math.min((now - last) / 1000, 0.05);
  last = now;

  const cmd: InputCommand = {
    moveLeft: held.moveLeft,
    moveRight: held.moveRight,
    fire: held.fire,
    insertCoin: coinPulse,
    toggleCamera: held.toggleCamera,
  };

  const { state: next, events } = step(state, cmd, dt);
  state = next;

  // Clear the one-frame coin pulse now that this step has consumed it.
  coinPulse = false;

  // Minimal event handling for the preview: pulse the renderer flash on an
  // explosion. Audio and screen-driven lights are wired in later tasks.
  for (const e of events) {
    if (e.kind === "explosionFlash") r2d.flash?.();
  }

  r2d.draw(state);
  gameTex.needsUpdate = true;

  requestAnimationFrame(frame);
}

mount();
requestAnimationFrame(frame);
