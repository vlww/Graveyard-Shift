import * as THREE from "three";

import { loadFonts } from "./fonts";
import { createRenderer2D } from "./game/render2d";
import { loadHiScore } from "./game/hiscore";
import { createInitialState } from "./game/state";
import { step } from "./game/update";
import type { InputCommand } from "./game/types";
import {
  createLoadingCover,
  createRenderer,
  isWebGLAvailable,
  showWebGLUnavailable,
  type SceneRenderer,
} from "./scene/renderer";
import { buildArcade } from "./scene/arcade";
import { buildCabinet } from "./scene/cabinet";
import { buildRoom } from "./scene/room";
import { createCrtMaterial, type CrtMaterial } from "./crt/crtMaterial";
import type { Cabinet, CabinetFrame } from "./scene/cabinet";
import {
  createScreenSample,
  createScreenSampler,
  type ScreenSample,
  type ScreenSampler,
} from "./crt/screenColor";
import { createScreenLights, type ScreenLights } from "./scene/screenLight";
import { bootLightLevel } from "./crt/barrel";

// Entry point. Runs the pure sim (`step`), paints the 320x240 game image with
// the 2D renderer into `gameTex`, and renders the 3D scene through the
// post-processing stack (src/scene/renderer.ts) with the room (src/scene/room.ts)
// and the hero cabinet (src/scene/cabinet.ts). The hero screen uses the CRT
// shader (src/crt/crtMaterial.ts). Screen-driven lights (src/scene/screenLight.ts)
// follow the game image; the camera rig, audio, and the real src/input layer
// arrive in later tasks.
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
// filtering, no mipmaps.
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

// -- 3D renderer -------------------------------------------------------------
//
// WebGL check first: without it, show a readable message and stop (brief §2).
const host = document.getElementById("app") ?? document.body;
host.replaceChildren();

// -- DEBUG camera override -----------------------------------------------------
//
// DEBUG ONLY (dev builds): `?cam=px,py,pz,tx,ty,tz` places the camera at
// (px,py,pz) looking at (tx,ty,tz) and keeps it FIXED, so visual checkpoints
// can inspect off-frame elements (EXIT sign, floor cookie, ...).
// IMPORTANT for later camera-rig tasks (task 14+): preserve this override.
// When `debugCamFixed` is true the rig must not move or re-aim the camera.
function parseDebugCam(): number[] | null {
  if (!import.meta.env.DEV) return null;
  const raw = new URLSearchParams(window.location.search).get("cam");
  if (!raw) return null;
  const v = raw.split(",").map(Number);
  return v.length === 6 && v.every(Number.isFinite) ? v : null;
}
const debugCam = parseDebugCam();
/** True when the DEBUG `?cam=` override owns the camera. */
export const debugCamFixed = debugCam !== null;
function applyDebugCamOverride(camera: THREE.PerspectiveCamera): void {
  if (!debugCam) return;
  const [px, py, pz, tx, ty, tz] = debugCam as [number, number, number, number, number, number];
  camera.position.set(px, py, pz);
  camera.lookAt(tx, ty, tz);
}
function startScene(): SceneRenderer | null {
  if (!isWebGLAvailable()) {
    showWebGLUnavailable(host);
    return null;
  }
  // TEMPORARY placeholder camera at the attract view until the camera rig
  // (task 14) owns it.
  const camera = new THREE.PerspectiveCamera(38, 1, 0.05, 60);
  camera.position.set(0.75, 1.62, 3.15);
  camera.lookAt(0.02, 0.82, 0.1);
  applyDebugCamOverride(camera);
  try {
    return createRenderer(host, camera);
  } catch (err) {
    showWebGLUnavailable(host, String(err));
    return null;
  }
}

const sr = startScene();
let hero: Cabinet | null = null;
let crt: CrtMaterial | null = null;
let lights: ScreenLights | null = null;
let sampler: ScreenSampler | null = null;
const cover = sr ? createLoadingCover(document.body) : null;
cover?.dismissAfterFrames(4);

if (sr) {
  // The room: floor, back wall, EXIT sign, moonlight, ambient, contact shadows.
  // Its lights live in room.group.
  const room = buildRoom({ maxAnisotropy: sr.renderer.capabilities.getMaxAnisotropy() });
  sr.scene.add(room.group);
  // The hero cabinet (src/scene/cabinet.ts). Its live parts (joystick, fire
  // button, attract pulse, coin flash, power dimming) are driven each frame via
  // hero.setFrame() below.
  hero = buildCabinet({
    variant: "hero",
    fontsReady,
    screenTexture: gameTex,
    maxAnisotropy: sr.renderer.capabilities.getMaxAnisotropy(),
  });
  sr.scene.add(hero.group);
  // Screen-driven lights (src/scene/screenLight.ts): the CRT lights the room.
  // They also own the hero marquee's emissive (flicker x power). Task 13.4
  // finalizes this wiring.
  lights = createScreenLights(hero, sr.scene);
  sampler = createScreenSampler(r2d.canvas);
  // The CRT shader replaces the cabinet's placeholder screen material. The
  // marquee reflection stays at its faint default (MARQUEE_STRENGTH).
  crt = createCrtMaterial(gameTex);
  const placeholder = hero.screenMesh.material as THREE.Material;
  hero.screenMesh.material = crt;
  placeholder.dispose();
  // The four dead machines flanking the hero (src/scene/arcade.ts). Their
  // contact-shadow decals move under them. `arcade.dead[i].screenMaterial` is
  // the handle for flickering a dead screen (atmosphere task).
  const arcade = buildArcade({
    room,
    fontsReady,
    maxAnisotropy: sr.renderer.capabilities.getMaxAnisotropy(),
  });
  sr.scene.add(arcade.group);
  // DEBUG ONLY (dev builds): expose handles for screenshot-run inspection,
  // e.g. `__gs.renderer.info.render.calls`.
  if (import.meta.env.DEV) {
    (window as unknown as { __gs: unknown }).__gs = { renderer: sr.renderer, scene: sr.scene, hero, arcade, room, crt, lights };
  }
}

// -- Render loop -------------------------------------------------------------
//
// Per-frame order (design "Screen-driven lighting"):
//   step -> explosionFlash pokes r2d.flash() -> r2d.draw -> gameTex.needsUpdate
//   -> sampler.sample() (every 2nd frame) -> lights.update -> crt.setFrame
//   -> render.
// The explosion flash is painted into the game canvas by r2d.draw, so the
// sampler reads it in the same frame and the screen lights pulse warm with it.

let last = performance.now();
/**
 * Screen-light power-on level, 0 -> 1. Tied to the CRT power-on clock
 * (bootLightLevel mirrors the visible picture of the 1.4 s reveal), so the room
 * light comes up with the picture. Only ever moves toward 1.
 */
let bootLight = 0;
/** Wall-clock ms of the first rendered frame; the CRT power-on starts here. */
let bootStart = -1;
/** Coin-slot flash, 1 on a coin event, decays to 0 over COIN_FLASH_SECONDS. */
let coinFlash = 0;
const COIN_FLASH_SECONDS = 0.6;
/** Hit brownout length used to normalize brownoutT into the CRT glitch amount. */
const GLITCH_BROWNOUT_SECONDS = 0.7;
/** Reused per-frame cabinet drive values (no per-frame allocation). */
const heroFrame: CabinetFrame = { time: 0, power: 1, attract: true, joystick: 0, firePressed: false, coinFlash: 0 };
/** Rendered-frame counter (drives the every-2nd-frame screen sampling). */
let frameNo = 0;
/** Latest screen sample (the sampler returns the same object each call). */
let lastSample: ScreenSample = createScreenSample();
/** Reused per-frame input command (no per-frame allocation). */
const cmd: InputCommand = { moveLeft: false, moveRight: false, fire: false, insertCoin: false, toggleCamera: false };

function frame(now: number): void {
  // Clamp dt to the sim's maximum step (requirement 23.5) so a long pause
  // (backgrounded tab) can never inject a huge timestep.
  const dt = Math.min((now - last) / 1000, 0.05);
  last = now;

  cmd.moveLeft = held.moveLeft;
  cmd.moveRight = held.moveRight;
  cmd.fire = held.fire;
  cmd.insertCoin = coinPulse;
  cmd.toggleCamera = held.toggleCamera;

  const result = step(state, cmd, dt);
  state = result.state;
  const events = result.events;

  // Clear the one-frame coin pulse now that this step has consumed it.
  coinPulse = false;

  // Explosion flashes go into the game canvas BEFORE draw/sample, so the warm
  // tint reaches the screen lights this frame (brief §5). Audio is a later task.
  coinFlash = Math.max(0, coinFlash - dt / COIN_FLASH_SECONDS);
  for (let i = 0; i < events.length; i++) {
    const kind = events[i]!.kind;
    if (kind === "explosionFlash") r2d.flash();
    else if (kind === "coin") coinFlash = 1;
  }

  r2d.draw(state);
  gameTex.needsUpdate = true;

  if (sr) {
    if (bootStart < 0) bootStart = now;
    const time = now / 1000;
    const bootSeconds = (now - bootStart) / 1000;
    bootLight = Math.max(bootLight, bootLightLevel(bootSeconds));
    if (lights && sampler) {
      // Sample every 2nd frame. The 2D game canvas is GPU-backed, so reading it
      // forces a readback ("GPU stall due to ReadPixels"; ~1.1 ms per read in
      // headless Chromium). The lights smooth at dt*10 (~0.1 s), so a 2-frame
      // hold is invisible, and a 0.15 s explosion flash still spans several
      // samples. Between samples the last result is reused.
      if ((frameNo & 1) === 0) lastSample = sampler.sample();
      lights.update(lastSample, state.power, bootLight, dt, time);
    }
    frameNo++;
    // Hit brownout drives tearing / static / aberration. The lights, marquee
    // and buttons brownout is wired in task 16.
    const glitch = Math.min(Math.max(state.brownoutT / GLITCH_BROWNOUT_SECONDS, 0), 1);
    crt?.setFrame(time, state.power, glitch, bootSeconds);
    if (hero) {
      heroFrame.time = time;
      heroFrame.power = state.power;
      heroFrame.attract = state.phase === "attract" || state.phase === "coinInserted";
      // TEMPORARY input (replaced in task 14).
      heroFrame.joystick = (held.moveRight ? 1 : 0) - (held.moveLeft ? 1 : 0);
      heroFrame.firePressed = held.fire;
      heroFrame.coinFlash = coinFlash;
      hero.setFrame(heroFrame);
    }
    sr.setTime(time);
    sr.render();
    cover?.frameRendered();
  }

  requestAnimationFrame(frame);
}

// No WebGL: the message is already shown; do not start the loop.
if (sr) requestAnimationFrame(frame);
