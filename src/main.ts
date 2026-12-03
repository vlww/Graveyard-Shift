import * as THREE from "three";

import { loadFonts } from "./fonts";
import { createRenderer2D } from "./game/render2d";
import { loadHiTable, resetHiTable, saveHiTable } from "./game/hiscore";
import { createInitialsState, qualifies, topScore } from "./game/hiscoreTable";
import { REPLAY, replayReady } from "./game/replay";
import { createHiscoreNote, type HiscoreNote } from "./scene/hiscoreNote";
import { createPenScratch } from "./audio/pen";
import { HISCORE_NOTE } from "./atmosphere/config";
import { createInitialState } from "./game/state";
import { step } from "./game/update";
import { BROWNOUT_TIME, glitchAmount } from "./game/power";
import type { GameState, Phase } from "./game/types";
import { createInputSource } from "./input";
import { maskForPhase } from "./input/keymap";
import { createCameraRig, type CameraRig } from "./scene/camera";
import {
  createLoadingCover,
  createRenderer,
  isWebGLAvailable,
  showWebGLUnavailable,
  type SceneRenderer,
} from "./scene/renderer";
import { shouldShowFallback } from "./scene/fallbackRule";
import { showFallback } from "./scene/fallback";
import { buildArcade } from "./scene/arcade";
import { buildCabinet } from "./scene/cabinet";
import { buildRoom } from "./scene/room";
import { createCrtMaterial, type CrtMaterial } from "./crt/crtMaterial";
import { createGhostFaceTexture } from "./crt/ghostFace";
import { ghostTarget, smoothGhost } from "./crt/ghost";
import type { Cabinet, CabinetFrame } from "./scene/cabinet";
import {
  createScreenSample,
  createScreenSampler,
  type ScreenSample,
  type ScreenSampler,
} from "./crt/screenColor";
import { createScreenLights, type ScreenLights } from "./scene/screenLight";
import { createScreenHalo, type ScreenHalo } from "./crt/screenHalo";
import { bootLightLevel } from "./crt/barrel";
import { createAudioEngine } from "./audio/sfx";
import { createAmbient } from "./audio/ambient";
import { createAtmosphere, type Atmosphere } from "./scene/atmosphere";
import { TITLE, getReduceFlashing, onReduceFlashingChange, setReduceFlashing } from "./atmosphere/config";
import { createTitleScreen, type TitleScreen } from "./title";
import { displayPower } from "./atmosphere/flashing";
import { HELP } from "./atmosphere/config";
import { FIRE_CLICK_SECONDS, SCREEN, helpPressAmount, stickWiggle } from "./scene/cabinetParts";
import { createDeterrent, registerClick } from "./input/deterrent";
import { cursorFor, decideClick, type ClickContext, type HeroControl } from "./input/clickDecision";
import { simDt } from "./game/help";
import { createCreepState, stepCreep, type CreepInputs } from "./atmosphere/creep";
import { TENDRIL_SHADER } from "./atmosphere/config";
import { createTendrils, type Tendrils } from "./scene/tendrils";
import { createTendrils3d, type Tendrils3d } from "./scene/tendrils3d";
import { FIGURE } from "./atmosphere/config";
import { createFigureState, stepFigure, type FigureInputs } from "./atmosphere/figure";
import { createFigureSprite, type FigureFrame, type FigureSprite } from "./scene/figureSprite";
import { createBreath } from "./audio/breath";
import { NIGHT_MACHINE } from "./atmosphere/config";
import { isNightWindow } from "./atmosphere/nightWindow";
import { parseDemoParams } from "./atmosphere/demoParams";
import { createNightMachine, type NightMachine } from "./scene/nightMachine";
import { createJoystickClick } from "./audio/click";
import { createNightHiss } from "./audio/nightHiss";

// Entry point. Runs the pure sim (`step`), paints the 320x240 game image with
// the 2D renderer into `gameTex`, and renders the 3D scene through the
// post-processing stack (src/scene/renderer.ts) with the room (src/scene/room.ts)
// and the hero cabinet (src/scene/cabinet.ts). The hero screen uses the CRT
// shader (src/crt/crtMaterial.ts). Screen-driven lights (src/scene/screenLight.ts)
// follow the game image. Input comes from src/input (keyboard + mouse), the
// camera from the rig (src/scene/camera.ts). No HTML text shows during play
// (Requirement 46): only the Title_Screen before start. Sound effects come from src/audio/sfx.ts (Web Audio, no files)
// and the ambient bed from src/audio/ambient.ts. The §9 atmosphere (dead-screen
// haunts, moon clouds, EXIT buzz, darker corners) is src/scene/atmosphere.ts.
const FONT_FAMILIES = ["Creepster", "Press Start 2P", "Space Grotesk", "Permanent Marker"];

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

// -- Reduce_Flashing -----------------------------------------------------------
//
// The one shared setting (src/atmosphere/config.ts) is read by the 2D renderer
// (flash overlays capped at 4%), the CRT (no tearing, gentle static), the
// screen lights (gentle marquee), the §9 atmosphere (gentle EXIT buzz and
// haunts) and the frame loop (the brownout strobe becomes one smooth dip via
// displayPower). The title screen no longer shows a toggle (polish brief 3 §1.4);
// the setting still defaults to on under prefers-reduced-motion.
//
// DEBUG ONLY (dev builds): `?reduceFlashing=1|0` forces the setting for this
// page load without saving it.
if (import.meta.env.DEV) {
  const rf = new URLSearchParams(window.location.search).get("reduceFlashing");
  if (rf === "1" || rf === "0") setReduceFlashing(rf === "1", false);
}
let reduceFlashing = getReduceFlashing();
let crt: CrtMaterial | null = null;
let lights: ScreenLights | null = null;
/** §9 atmosphere (src/scene/atmosphere.ts); reads room/arcade handles only. */
let atmosphere: Atmosphere | null = null;
/** Wall/floor tendril shader layer (src/scene/tendrils.ts, Requirement 32). */
let tendrils: Tendrils | null = null;
/** 3D floor tendril tubes (src/scene/tendrils3d.ts, Requirement 33). */
let tendrils3d: Tendrils3d | null = null;
/** The figure between the machines (src/scene/figureSprite.ts, Requirement 34). */
let figure: FigureSprite | null = null;
/** KRAKEN waking up in the night window (src/scene/nightMachine.ts, Requirement 35). */
let nightMachine: NightMachine | null = null;
/** KRAKEN's screen center (world), where its static hiss plays from (§7.2). */
const krakenScreen = new THREE.Vector3();
function applyReduceFlashing(on: boolean): void {
  reduceFlashing = on;
  r2d.setReduceFlashing(on);
  crt?.setReduceFlashing(on);
  lights?.setReduceFlashing(on);
  atmosphere?.setReduceFlashing(on);
  nightMachine?.setReduceFlashing(on);
}
applyReduceFlashing(reduceFlashing);
onReduceFlashingChange(applyReduceFlashing);

// -- Demo / recording params (feature brief 2 §8, Requirement 38) --------------
//
// `?hour`, `?creep`, `?figure`, `?skipTitle`, `?resetScores`, parsed once by the pure
// `parseDemoParams`. Unlike `?cam` and `__gs`, these work in production builds
// (they exist for recording the demo video). Invalid values are ignored.
const demo = parseDemoParams(window.location.search);
// -- Night window (feature brief 2 §5, Requirement 35) --------------------------
//
// `?hour=N` (0-23, testing / demo recording) replaces the clock's hour; an
// invalid value is ignored. The window is re-checked once per second (one Date
// per second, nothing per frame) and fed to the sim (state.nightWindow), creep,
// the figure, the Night_Machine and the atmosphere's haunt skip.
const hourOverride = demo.hour;
let night = isNightWindow(new Date(), hourOverride);
/** Seconds until the next night-window check. */
let nightCheckT = 1;

// -- Game state --------------------------------------------------------------

// High scores (Requirement 36.4): the three-entry table from localStorage
// (migrated from the legacy single value on first load); HUD "HI" = top entry.
// `?resetScores=1` (Requirement 55.6) first clears both saved keys, so the
// load below yields the default table.
if (demo.resetScores) resetHiTable();
const hiTable0 = loadHiTable();
const state0 = { ...createInitialState(topScore(hiTable0), undefined, hiTable0), nightWindow: night };
let state = state0;
/** Dead-row index the haunts skip while KRAKEN is awake. */
let krakenSkipIndex = -1;
/** Push the night-window flag to every consumer that keeps its own copy. */
function applyNight(on: boolean): void {
  nightMachine?.setAwake(on);
  atmosphere?.setSkip(on ? krakenSkipIndex : -1);
}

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
// When `debugCamFixed` is true the rig is fixed (rig.setFixed) and never moves
// or re-aims the camera.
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
// The camera rig (brief §10) owns the camera the RenderPass draws. The renderer
// keeps camera.aspect in sync with the container on resize.
const rig: CameraRig = createCameraRig(undefined, "attract");
if (debugCamFixed) {
  rig.setFixed(true);
  applyDebugCamOverride(rig.camera);
}
// Fallback_Rule (Requirement 57.11-57.15): checked once at start, not on
// resize. "webgl" shows the Fallback_Screen with no way in; "small" shows it
// with "Play anyway", and the scene and loop start only after that click
// (this page load only, nothing stored).
const fallbackKind = shouldShowFallback({
  webgl: isWebGLAvailable(),
  width: window.innerWidth,
  height: window.innerHeight,
  coarsePointer: window.matchMedia?.("(pointer: coarse)").matches ?? false,
});
if (fallbackKind === "small") {
  await new Promise<void>((resolve) => showFallback(host, "small", resolve));
}
function startScene(): SceneRenderer | null {
  if (fallbackKind === "webgl") {
    showWebGLUnavailable(host);
    return null;
  }
  try {
    return createRenderer(host, rig.camera);
  } catch (err) {
    showWebGLUnavailable(host, String(err));
    return null;
  }
}

const sr = startScene();
let hero: Cabinet | null = null;
let sampler: ScreenSampler | null = null;
/** Screen_Halo (src/crt/screenHalo.ts): featureless screen-colored glow around the opening. */
let halo: ScreenHalo | null = null;
/** Static ghost-face reflection texture for the CRT glass (brief §8). */
let ghostTex: THREE.Texture | null = null;
/** The taped high-score note on the bezel (src/scene/hiscoreNote.ts, Requirement 36.5-36.7). */
let note: HiscoreNote | null = null;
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
  // Screen_Halo (Requirement 27.1-27.9): additive plane just in front of the
  // bezel; a featureless glow in the smoothed screen color, never the image.
  halo = createScreenHalo();
  hero.bezelGroup.add(halo.mesh);
  // The HiScore_Note: taped to the bezel's upper-right corner, lit by the room.
  note = createHiscoreNote({
    table: state.hiTable,
    fontsReady,
    maxAnisotropy: sr.renderer.capabilities.getMaxAnisotropy(),
  });
  hero.bezelGroup.add(note.group);
  // The CRT shader replaces the cabinet's placeholder screen material. The
  // marquee reflection stays at its faint default (MARQUEE_STRENGTH).
  crt = createCrtMaterial(gameTex);
  ghostTex = createGhostFaceTexture();
  crt.setGhost(ghostTex, 0);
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
  // Wall/floor tendrils (Requirement 32): injected into the room's existing
  // lit materials; seeded behind the dead machines. The light-shy rule uses
  // the hero's screen spot (static), so its pose is set once here.
  tendrils = createTendrils(
    room,
    arcade.dead.map((d) => ({ x: d.spec.x, z: d.spec.z })),
    { x: hero.group.position.x, z: hero.group.position.z },
  );
  {
    const sp = lights.spot;
    tendrils.setScreenLight(sp.position, new THREE.Vector3().subVectors(sp.target.position, sp.position));
  }
  // 3D floor tendrils (Requirement 33): 8 tubes around the dead-machine bases,
  // one shared material, no shadows cast, no lights. Grown from Display_Creep.
  tendrils3d = createTendrils3d({
    dead: arcade.dead.map((d) => ({ x: d.spec.x, z: d.spec.z, yaw: d.spec.yaw })),
    hero: { x: hero.group.position.x, z: hero.group.position.z, yaw: hero.group.rotation.y },
  });
  sr.scene.add(tendrils3d.group);
  // The figure (Requirement 34): one black alpha plane + two tiny eye sprites,
  // no lights, no shadows; hidden (no draw calls) in steady light.
  figure = createFigureSprite();
  sr.scene.add(figure.group);
  atmosphere = createAtmosphere({
    room,
    arcade,
    seed: (Date.now() >>> 0) ^ 0x6e1a7,
    filmUniforms: sr.filmPass.uniforms,
  });
  atmosphere.setEnabled(true);
  // The Night_Machine (Requirement 35.3-35.5): KRAKEN, right of the hero.
  {
    const idx = arcade.dead.findIndex((d) => d.spec.title === "KRAKEN");
    const krakenIndex = idx >= 0 ? idx : NIGHT_MACHINE.deadIndex;
    const machine = arcade.dead[krakenIndex];
    if (machine) {
      nightMachine = createNightMachine({ machine, scene: sr.scene, ghostTexture: ghostTex, seed: (Date.now() >>> 0) ^ 0x4b52 });
      krakenSkipIndex = krakenIndex;
      machine.cabinet.screenCenterWorld(krakenScreen);
    }
  }
  applyNight(night);
  // Reduce_Flashing (Requirement 28): push the shared setting to the
  // scene-side readers created above (later changes arrive via the listener).
  applyReduceFlashing(reduceFlashing);
  // DEBUG ONLY (dev builds): expose handles for screenshot-run inspection,
  // e.g. `__gs.renderer.info.render.calls`.
  if (import.meta.env.DEV) {
    (window as unknown as { __gs: unknown }).__gs = { renderer: sr.renderer, scene: sr.scene, hero, arcade, room, crt, lights, halo, rig, atmosphere, tendrils, tendrils3d, figure, nightMachine, note, get state() { return state; } };
  }
}

// -- Render loop -------------------------------------------------------------
//
// Per-frame order (design "Screen-driven lighting"):
//   step -> explosionFlash pokes r2d.flash() -> r2d.draw -> gameTex.needsUpdate
//   -> sampler.sample() (every 2nd frame) -> lights.update -> crt.setFrame
//   -> rig.update -> halo.setFrame (smoothed color, I, playProgress)
//   -> setBloomBlend -> render.
// The explosion flash is painted into the game canvas by r2d.draw at most 8%
// opacity (Requirement 24.1), too faint to move the sampled color much, so
// enemy hits and kills pulse the room explicitly via lights.pulse() (applied in
// lights.update after smoothing). Player hits keep the strong red hitFlash.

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
/** Reused per-frame cabinet drive values (no per-frame allocation). */
const heroFrame: CabinetFrame = {
  time: 0,
  power: 1,
  attract: true,
  joystick: 0,
  firePressed: false,
  coinFlash: 0,
  helpHover: false,
  helpOpen: false,
  helpPress: 0,
  stickWiggle: 0,
  firePress: 0,
};
/** Rendered-frame counter (drives the every-2nd-frame screen sampling). */
let frameNo = 0;
/** Latest screen sample (the sampler returns the same object each call). */
let lastSample: ScreenSample = createScreenSample();
/**
 * Keyboard + mouse + touch (src/input). A click/tap on `[data-ui]` overlay
 * elements is not a coin. The page container has `touch-action: none`
 * (index.html) so touches do not scroll or zoom.
 */
const input = createInputSource(window);

// -- Hero machine picking (polish brief 3 §4 + §6, Requirements 30, 49, 51) ----
//
// Mouse and pen clicks no longer insert a coin by themselves: `mouse.ts`
// records the press in `input.help.click`, and once per frame `main.ts`
// raycasts it against `heroPickMeshes` (every hero cabinet mesh, the
// HiScore_Note included, minus the Screen_Halo plane; design conflict 18),
// fills a ClickContext, and applies `decideClick`:
//   insertCoin / replay -> coin edge; stepIn / stepBack -> camera view;
//   toggleHelp -> help edge; deterrent -> press / wiggle, buzz, and count.
// Hover runs the same raycast only after a pointer move or while the camera is
// still settling, and `cursorFor` sets the cursor. One reused Raycaster,
// Vector2, and hit array; the sets below tag the screen and the controls.
// Touch taps keep tap-to-coin through `input.help.test` (help button only).
const helpRay = new THREE.Raycaster();
const helpNdc = new THREE.Vector2();
const helpHits: THREE.Intersection[] = [];
/** Hero meshes a click can hit (no Screen_Halo, no invisible helpers). */
const heroPickMeshes: THREE.Object3D[] = [];
/** Control tag per pick mesh (absent = "none"). */
const heroControlOf = new Map<THREE.Object3D, HeroControl>();
let heroScreenMesh: THREE.Object3D | null = null;
/** True while help input is accepted (every phase, but not on the Title_Screen). */
let helpEnabled = true;
if (hero) {
  const h = hero as Cabinet;
  const haloMesh = halo ? (halo as ScreenHalo).mesh : null;
  const visit = (o: THREE.Object3D): void => {
    if (o === haloMesh || !o.visible) return;
    if ((o as THREE.Mesh).isMesh) heroPickMeshes.push(o);
    for (const c of o.children) visit(c);
  };
  visit(h.group);
  heroScreenMesh = h.screenMesh;
  for (const o of h.helpButton?.hitTargets ?? []) heroControlOf.set(o, "help");
  for (const o of h.controlTargets?.stick ?? []) heroControlOf.set(o, "stick");
  for (const o of h.controlTargets?.fire ?? []) heroControlOf.set(o, "fire");
  const helpTargets = h.helpButton?.hitTargets ?? null;
  if (helpTargets) {
    input.help.test = (ndc) => {
      if (!helpEnabled) return false;
      helpNdc.set(ndc.x, ndc.y);
      helpRay.setFromCamera(helpNdc, rig.camera);
      helpHits.length = 0;
      helpRay.intersectObjects(helpTargets, false, helpHits);
      const hit = helpHits.length > 0;
      helpHits.length = 0;
      return hit;
    };
  }
}

/** Raycast hit flags for one pointer position (reused objects). */
interface HeroPick {
  hitHero: boolean;
  hitScreen: boolean;
  control: HeroControl;
}
const hoverPick: HeroPick = { hitHero: false, hitScreen: false, control: "none" };
const clickPick: HeroPick = { hitHero: false, hitScreen: false, control: "none" };
/** Raycast NDC (x, y) against the hero's pick meshes; the nearest hit decides. */
function pickHero(x: number, y: number, out: HeroPick): void {
  out.hitHero = false;
  out.hitScreen = false;
  out.control = "none";
  if (heroPickMeshes.length === 0) return;
  helpNdc.set(x, y);
  helpRay.setFromCamera(helpNdc, rig.camera);
  helpHits.length = 0;
  helpRay.intersectObjects(heroPickMeshes, false, helpHits);
  const first = helpHits[0];
  helpHits.length = 0;
  if (!first) return;
  out.hitHero = true;
  out.hitScreen = first.object === heroScreenMesh;
  out.control = heroControlOf.get(first.object) ?? "none";
}
/** Reused decision context (filled each frame). */
const clickCtx: ClickContext = {
  view: "attract",
  phase: "attract",
  hitHero: false,
  hitScreen: false,
  control: "none",
  replayReady: false,
  titleShown: false,
};
function fillCtx(p: HeroPick, titleShown: boolean): ClickContext {
  clickCtx.view = rig.view;
  clickCtx.phase = state.phase;
  clickCtx.hitHero = p.hitHero;
  clickCtx.hitScreen = p.hitScreen;
  clickCtx.control = p.control;
  // Quick replay (Requirement 54.3): a hero click restarts after the lockout.
  clickCtx.replayReady = replayReady(state);
  clickCtx.titleShown = titleShown;
  return clickCtx;
}
/** Frames left to re-run the hover raycast (after a move or a camera glide). */
let hoverFrames = 0;
/** Camera progress seen last frame (a change means the camera is moving). */
let lastPlayProgress = -1;
/** A mouse/pen pointer has moved over the page (no hover pick before that). */
let pointerSeen = false;

// -- Painted controls (polish brief 3 §4, Requirement 49) ----------------------
//
// In the Play_View during a game, a mouse/pen click on the hero joystick
// (ball, shaft, base) or FIRE (cap, ring) presses or wiggles it, buzzes, and
// feeds the Deterrent_Counter (`decideClick` -> "deterrent"); it never coins,
// moves, or fires. The third counted click within 8 s opens How to Play with
// the Help_Warning (`cmd.openHelpWarning` on the next step).
const deterrent = createDeterrent();
/** Wall-clock seconds since the last joystick / FIRE click (drive the wiggle and press). */
let stickClickT = Number.POSITIVE_INFINITY;
let fireClickT = Number.POSITIVE_INFINITY;
/** The Deterrent_Counter signaled; the next sim step opens help with the warning. */
let deterrentPending = false;
function onControlClick(hit: HeroControl): void {
  if (hit === "stick") stickClickT = 0;
  else fireClickT = 0;
  audio.denied();
  // Held at zero while help is open (Requirement 49.8).
  if (registerClick(deterrent, performance.now() / 1000, state.help)) deterrentPending = true;
}
/** Seconds since the last help press (wall clock); drives the 3 mm press. */
let helpPressT = Number.POSITIVE_INFINITY;
/** Cursor state last applied to the page (only written on change). */
let helpCursor = false;
/** Phase seen last frame, to detect the end of game over (camera returns on -> attract). */
let prevPhase: Phase = state.phase;
/** Smoothed joystick tilt in [-1, 1]. */
let stick = 0;
/** Joystick smoothing rate, 1/s (reaches ~95% in ~0.1 s). */
const STICK_RATE = 30;
/** Screen shake on a hit (brief §8), meters. */
const HIT_SHAKE = 0.008;
/** Smoothed ghost-in-the-glass strength (0.3 x danger in play, lingers at game over). */
let ghost = 0;
/** Smoothed last-life factor (0-1) that lifts the tendrils' light-shy rule. */
let lastLife = 0;
/**
 * DEBUG ONLY (dev builds): `window.__gs.forceGhost = n` forces the ghost
 * strength for screenshot checks; delete it (or set undefined) to release.
 */
function debugForceGhost(): number | undefined {
  if (!import.meta.env.DEV) return undefined;
  const v = (window as unknown as { __gs?: { forceGhost?: unknown } }).__gs?.forceGhost;
  return typeof v === "number" && Number.isFinite(v) ? v : undefined;
}

/**
 * Synthesized audio (src/audio/sfx.ts). Browsers only allow an AudioContext to
 * start from a user gesture, so start it on the first key or pointer press.
 * Every GameEvent from `step` goes to audio.play (the coin sound included).
 */
const audio = createAudioEngine();
/** Ambient drone + wind + creaks (brief §9), started with the engine (drone fades in over 2 s). */
const ambient = createAmbient(audio);
/** Dead-joystick clicks (§7.1) and KRAKEN's static hiss (§7.2), each from its own position. */
const joystickClick = createJoystickClick(audio);
const nightHiss = createNightHiss(audio);
nightHiss.setPosition(krakenScreen.x, krakenScreen.y, krakenScreen.z);
/** Reused click position (no per-twitch allocation). */
const clickPos = new THREE.Vector3();
let audioStarted = false;
function startAudioOnce(): void {
  if (audioStarted) return;
  audioStarted = true;
  window.removeEventListener("keydown", startAudioOnce);
  window.removeEventListener("pointerdown", startAudioOnce);
  audio.start();
  ambient.start();
}

// -- Title_Screen (feature brief 2 §3, Requirement 29) -------------------------
//
// Shown over the live scene on load. Audio stays silent until its click/Enter
// (that gesture starts it). `?skipTitle=1` (testing / demo recording, not shown
// to players) skips it; then the first key or pointer press starts audio as
// before.
const skipTitle = demo.skipTitle;
/** Set by the title's reveal hook; the next frame restarts the CRT power-on clock. */
let revealPending = false;
const title: TitleScreen | null =
  sr && !skipTitle
    ? createTitleScreen(document.body, {
        onBegin: startAudioOnce,
        onReveal: () => {
          revealPending = true;
        },
        onDone: () => {},
      })
    : null;
if (!title) {
  window.addEventListener("keydown", startAudioOnce, { passive: true });
  window.addEventListener("pointerdown", startAudioOnce, { passive: true });
}

/**
 * DEBUG ONLY (dev builds): `window.__gs.forceHit()` queues a fake player hit.
 * The next frame starts the sim step from a copy of the state with
 * `brownoutT = 0.7` (so `step` flickers power exactly as after a real hit) and
 * runs the same main-side hit effects (red flash, shake). Lives are untouched.
 */
let debugHitPending = false;
if (import.meta.env.DEV) {
  const gs = ((window as unknown as { __gs?: Record<string, unknown> }).__gs ??= {});
  gs.forceHit = (): void => {
    debugHitPending = true;
  };
  /** Read-only snapshot of the sim state for headless checks. */
  gs.getState = (): GameState => state;
  /** Toggle / read Reduce_Flashing for screenshot runs (not saved). */
  gs.setReduceFlashing = (on: unknown): void => setReduceFlashing(on === true || on === 1, false);
  gs.getReduceFlashing = (): boolean => reduceFlashing;
  /** Client-space center of the help button's cap (for hover/click checks). */
  gs.helpButtonClient = (): { x: number; y: number } | null => {
    const cap = hero?.helpButton?.mesh;
    if (!cap) return null;
    const v = new THREE.Vector3();
    cap.getWorldPosition(v).project(rig.camera);
    return { x: ((v.x + 1) / 2) * window.innerWidth, y: ((1 - v.y) / 2) * window.innerHeight };
  };
  gs.helpHover = (): boolean => hoverPick.control === "help";
  /** Client-space centers of the hero joystick ball and FIRE cap (deterrent checks). */
  const clientOf = (o: THREE.Object3D | undefined): { x: number; y: number } | null => {
    if (!o) return null;
    const v = new THREE.Vector3();
    o.getWorldPosition(v).project(rig.camera);
    return { x: ((v.x + 1) / 2) * window.innerWidth, y: ((1 - v.y) / 2) * window.innerHeight };
  };
  gs.joystickClient = () => clientOf(hero?.controlTargets?.stick[0]);
  gs.fireClient = () => clientOf(hero?.controlTargets?.fire[0]);
  gs.controlHover = (): boolean => hoverPick.control === "stick" || hoverPick.control === "fire";
  /** Client-space center of the hero screen, and the last hover pick (click checks). */
  gs.screenClient = () => clientOf(hero?.screenMesh);
  gs.hoverPick = (): HeroPick => ({ ...hoverPick });
  gs.view = (): string => rig.view;
  /** The 320x240 game canvas (pixel checks of what the CRT shows). */
  gs.gameCanvas = r2d.canvas;
  gs.cursor = (): string => document.body.style.cursor;
  /** `__gs.forceTwitch(i, hold?)`: twitch dead joystick i now (hold = stay tilted until __gs.atmosphere.release()). */
  gs.forceTwitch = (i: unknown, hold?: unknown): void => {
    if (typeof i === "number") atmosphere?.forceTwitch(i, hold === true);
  };
  /** The audio engine (graph inspection in headless checks). */
  gs.audio = audio;
  gs.nightHiss = nightHiss;
  /** Snapshot of the positional-audio graph (headless wiring checks). */
  gs.audioInfo = () => {
    const c = audio.context;
    const p = audio.positional;
    if (!c || !p) return { started: false };
    const hp = p.heroPanner;
    const ir = p.convolver?.buffer ?? null;
    const l = c.listener as AudioListener & { positionX?: AudioParam };
    return {
      started: true,
      state: c.state,
      heroPanner: hp ? { model: hp.panningModel, at: [hp.positionX.value, hp.positionY.value, hp.positionZ.value] } : null,
      panners: p.pannerCount,
      ir: ir ? { channels: ir.numberOfChannels, seconds: ir.duration } : null,
      wet: p.wetLevel,
      dry: p.dry?.gain.value ?? null,
      listenerParams: l.positionX ? [l.positionX.value, l.positionY.value, l.positionZ.value] : null,
      listener: { ...p.listener },
      playProgress: rig.playProgress,
      hiss: { running: nightHiss.running, level: nightHiss.level, at: krakenScreen.toArray() },
      // Ambient view blend (Requirement 53): targets and current AudioParam values.
      ambient: {
        running: ambient.running,
        target: { gain: ambient.view.gain, send: ambient.view.send },
        viewGain: ambient.viewGain?.gain.value ?? null,
        viewSend: ambient.viewSend?.gain.value ?? null,
        sendToReverb: !!p.reverbInput && !!ambient.viewSend,
      },
    };
  };
}
// -- Creeping darkness (feature brief 2 §1.1, Requirement 31) -------------------
//
// The creep value lives here (not on GameState). Each frame it is stepped from
// the sampled screen luminance, the sim's lives/phase, the night window, the
// Reduce_Flashing setting and this frame's kill count, with `simDt` so it
// freezes while help is open. Tasks 29/30 read `creepState.displayCreep` for
// the tendrils. One state object and one input object are reused (no
// per-frame garbage).
const creepState = createCreepState();
// `?creep=V` seeds creep and displayCreep; the normal rules (lives floor etc.)
// apply from the first step on.
if (demo.creep !== undefined) {
  creepState.creep = demo.creep;
  creepState.displayCreep = demo.creep;
}
const creepInputs: CreepInputs = {
  screenLuminance: 0,
  lives: state.lives,
  phase: state.phase,
  isNightWindow: false,
  reduceFlashing,
  kills: 0,
};
/**
 * DEBUG ONLY (dev builds): `window.__gs.forceCreep = v` holds creep AND
 * displayCreep at v (clamped to [0, 1]) for visual checks; delete it (or set
 * undefined) to release, after which the normal rules continue from v.
 */
function debugForceCreep(): number | undefined {
  if (!import.meta.env.DEV) return undefined;
  const v = (window as unknown as { __gs?: { forceCreep?: unknown } }).__gs?.forceCreep;
  return typeof v === "number" && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : undefined;
}
/**
 * DEBUG ONLY (dev builds): `window.__gs.forceLastLife = v` holds the tendrils'
 * last-life factor at v (0-1) for visual checks; delete it to release.
 */
function debugForceLastLife(): number | undefined {
  if (!import.meta.env.DEV) return undefined;
  const v = (window as unknown as { __gs?: { forceLastLife?: unknown } }).__gs?.forceLastLife;
  return typeof v === "number" && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : undefined;
}
if (import.meta.env.DEV) {
  const gs = ((window as unknown as { __gs?: Record<string, unknown> }).__gs ??= {});
  Object.defineProperty(gs, "creep", { get: () => creepState.creep, configurable: true });
  Object.defineProperty(gs, "displayCreep", { get: () => creepState.displayCreep, configurable: true });
  /** Snapshot of the full creep state (mode/timers included) for headless checks. */
  gs.getCreep = () => ({ ...creepState });
}

// -- The figure between the machines (feature brief 2 §2, Requirement 34) -------
//
// Stepped each frame (with simDt, so help freezes it) from the displayed
// power, the atmosphere's moon factor, the night window and the
// end-of-game-over edge (to attract or a quick replay). One state, one input and one frame object are
// reused (no per-frame garbage).
//
// `?figure=0|1|2` (demo param) seeds the starting station.
const figureState = createFigureState();
if (demo.figure !== undefined) figureState.station = demo.figure;
const figureInputs: FigureInputs = { power: 1, moonFactor: 1, isNightWindow: false, gameOverEnded: false };
const figureFrame: FigureFrame = { station: 0, shown: 0, eyes: 0, rim: 0, rimColor: new THREE.Color(0, 0, 0) };
/** Close breath (play view + station 2 + brownout); `breathFor` = the appearance it played for. */
const breath = createBreath(audio);
let breathFor = -1;
/**
 * DEBUG ONLY (dev builds): `__gs.forceFigure(station, visibility, eyes?)` holds
 * the figure at a station with a smoothed visibility (and optional eye level);
 * `__gs.forceFigure()` releases it, after which the normal rules continue
 * (the forced appearance fades out and the station advances).
 */
let figureForce: { station: 0 | 1 | 2; shown: number; eyes: number } | null = null;
if (import.meta.env.DEV) {
  const gs = ((window as unknown as { __gs?: Record<string, unknown> }).__gs ??= {});
  gs.forceFigure = (station?: unknown, visibility?: unknown, eyes?: unknown): void => {
    if (station !== 0 && station !== 1 && station !== 2) {
      figureForce = null;
      return;
    }
    const v = typeof visibility === "number" && Number.isFinite(visibility) ? Math.min(1, Math.max(0, visibility)) : 1;
    const e = typeof eyes === "number" && Number.isFinite(eyes) ? Math.min(1, Math.max(0, eyes)) : 0;
    figureForce = { station, shown: v, eyes: e };
  };
  gs.getFigure = () => ({ ...figureState });
  /** Client-space positions of the figure's feet and head top (for framing checks). */
  gs.figureClient = () => {
    const st = FIGURE.stations[figureState.station]!;
    const out: Array<{ x: number; y: number; z: number }> = [];
    for (const y of [0, 1.0, FIGURE.height]) {
      const v = new THREE.Vector3(st.x, y, st.z).project(rig.camera);
      out.push({ x: ((v.x + 1) / 2) * window.innerWidth, y: ((1 - v.y) / 2) * window.innerHeight, z: v.z });
    }
    return out;
  };
}

/** The pen scratch for the note's handwritten reveal (Requirement 36.10). */
const pen = createPenScratch(audio);
/** Initials confirmed: save the table, write it onto the note by hand. */
function onHiscoreEntered(table: GameState["hiTable"], rank: number): void {
  saveHiTable(table);
  note?.reveal(table, rank);
  pen.play(HISCORE_NOTE.revealSeconds);
}

/**
 * DEBUG ONLY (dev builds): `__gs.forceInitials(score?)` ends the current game
 * with a qualifying score and opens the initials entry (camera to play view),
 * for screenshot checks. Default score 23450.
 */
if (import.meta.env.DEV) {
  const gs = ((window as unknown as { __gs?: Record<string, unknown> }).__gs ??= {});
  gs.forceInitials = (score?: unknown): void => {
    const sc = typeof score === "number" && Number.isFinite(score) && score > 0 ? Math.floor(score) : 23450;
    state = {
      ...state,
      phase: "initials",
      lives: 0,
      score: sc,
      hiScore: Math.max(state.hiScore, sc),
      initials: createInitialsState(),
      help: false,
      bolts: [],
      enemyShots: [],
    };
    rig.setView("play");
    audio.play({ kind: "initialsStart" });
  };
  /**
   * `__gs.forceGameOver(score?)` ends the current game with `score` (default
   * 1000) exactly as a fatal hit would: a top-3 score opens the initials entry,
   * otherwise GAME OVER with the full 8 s timer (camera to play view).
   */
  gs.forceGameOver = (score?: unknown): void => {
    const sc = typeof score === "number" && Number.isFinite(score) && score >= 0 ? Math.floor(score) : 1000;
    const base = { ...state, lives: 0, score: sc, help: false, bolts: [], enemyShots: [], danger: 0 };
    if (qualifies(state.hiTable, sc)) {
      state = { ...base, phase: "initials", gameOverT: 0, initials: createInitialsState() };
      audio.play({ kind: "initialsStart" });
    } else {
      state = { ...base, phase: "gameOver", gameOverT: REPLAY.timeout, initials: null };
      audio.play({ kind: "gameOver" });
    }
    rig.setView("play");
  };
  gs.replayReady = (): boolean => replayReady(state);
  /** Client-space corners of the note's paper and of the screen hole (framing checks). */
  gs.noteClient = () => {
    if (!note || !hero) return null;
    const proj = (x: number, y: number, z: number, obj: THREE.Object3D) => {
      const v = new THREE.Vector3(x, y, z);
      obj.localToWorld(v).project(rig.camera);
      return { x: Math.round(((v.x + 1) / 2) * window.innerWidth), y: Math.round(((1 - v.y) / 2) * window.innerHeight) };
    };
    const w = HISCORE_NOTE.width / 2;
    const h = HISCORE_NOTE.height / 2;
    const sw = SCREEN.width / 2;
    const sy = SCREEN.offsetY;
    const sh = SCREEN.height / 2;
    return {
      note: [proj(-w, h, 0, note.group), proj(w, h, 0, note.group), proj(w, -h, 0, note.group), proj(-w, -h, 0, note.group)],
      hole: [proj(-sw, sy + sh, 0, hero.bezelGroup), proj(sw, sy + sh, 0, hero.bezelGroup), proj(sw, sy - sh, 0, hero.bezelGroup)],
      table: state.hiTable,
      revealing: note.revealing,
    };
  };
}

/** Main-side effects of a player hit (the sim already set brownoutT/power). */
function onPlayerHit(): void {
  r2d.hitFlash(); // before r2d.draw, so the sampler sees the red this frame
  rig.addShake(HIT_SHAKE);
  nightMachine?.surge(); // KRAKEN's static surges with the brownout (Req 35.5)
}
/** Coin-insert hook (the coin sound plays via audio.play in the event loop). */
function onCoinInserted(): void {
  coinFlash = 1;
  rig.setView("play");
}

/**
 * Set when the tab becomes visible again. The next frame restarts the clock
 * (dt = 0) instead of measuring the whole hidden gap.
 */
let resetClock = false;
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") resetClock = true;
});

function frame(now: number): void {
  if (resetClock) {
    resetClock = false;
    // One nominal 60 Hz frame, not 0: step() ignores dt <= 0, which would
    // drop a one-shot input edge (coin, camera) polled on this frame.
    last = now - 1000 / 60;
  }
  // Clamp dt to the sim's maximum step (requirement 23.5) so a long pause
  // (backgrounded tab) can never inject a huge timestep. The small positive
  // floor guards the first frame: a rAF timestamp can be slightly earlier than
  // the performance.now() that seeded `last`, and a dt <= 0 would make step()
  // drop that frame's input edges.
  const rawDt = (now - last) / 1000;
  const dt = Math.min(Math.max(1e-4, rawDt), 0.05);
  last = now;

  // During Initials_Entry typed keys are letters, not controls (Requirement
  // 52.9): the one place move, fire, coin, camera, help, and flash are masked.
  const cmd = maskForPhase(input.poll(), state.phase);
  if (title && !title.done) {
    // The DOM title follows wall-clock time (capped at 0.25 s per frame), so
    // its ~1.2 s neon-out + 0.4 s black hold keep their length on slow frames.
    title.update(Math.min(Math.max(0, rawDt), 0.25));
    // Until the reveal, the begin click/Enter (and any other press) is not a
    // coin and does not switch the camera.
    if (title.blocksInput) {
      cmd.insertCoin = false;
      cmd.toggleCamera = false;
    }
    // Help works in every phase except the Title_Screen (Requirement 30.3).
    cmd.toggleHelp = false;
    cmd.closeHelp = false;
  }
  helpEnabled = !title || title.done;
  const titleShown = !helpEnabled;
  // Hover: re-pick every frame for a moment after a pointer move or while the
  // camera glides (the parallax lerp trails the pointer), then every 8th frame
  // for the Wide_View's slow drift. Never every frame while idle (a hit
  // allocates Three's Intersection objects).
  const pp = rig.playProgress;
  if (input.help.hoverMoved || pp !== lastPlayProgress) {
    if (input.help.hoverMoved) pointerSeen = true;
    input.help.hoverMoved = false;
    hoverFrames = 20;
  }
  lastPlayProgress = pp;
  if (pointerSeen && (hoverFrames > 0 || (frameNo & 7) === 0)) {
    if (hoverFrames > 0) hoverFrames--;
    const m = input.mousePos();
    pickHero(m.x, m.y, hoverPick);
  }
  if (input.help.hoverUi) {
    hoverPick.hitHero = false;
    hoverPick.hitScreen = false;
    hoverPick.control = "none";
  }
  const hoverHelp = !titleShown && hoverPick.control === "help";
  const pointerCursor = cursorFor(fillCtx(hoverPick, titleShown)) === "pointer";
  if (pointerCursor !== helpCursor) {
    helpCursor = pointerCursor;
    document.body.style.cursor = pointerCursor ? "pointer" : "";
  }
  // Click: one raycast per press, then the decision table (Requirement 51).
  if (input.help.clickPending) {
    input.help.clickPending = false;
    pickHero(input.help.click.x, input.help.click.y, clickPick);
    const action = decideClick(fillCtx(clickPick, titleShown));
    if (action === "insertCoin" || action === "replay") cmd.insertCoin = true;
    else if (action === "toggleHelp") cmd.toggleHelp = true;
    else if (action === "stepIn") rig.setView("play");
    else if (action === "stepBack") rig.setView("attract");
    else if (action === "deterrent") onControlClick(clickPick.control);
  }
  if (deterrentPending) {
    deterrentPending = false;
    if (rig.view === "play" && state.phase !== "attract") cmd.openHelpWarning = true;
  }
  // C toggles the view (unlisted) in every phase except Initials_Entry
  // (masked above).
  if (cmd.toggleCamera) rig.toggleView();
  // F toggles Reduce_Flashing and saves it (Requirement 50.4); during
  // Initials_Entry F is a letter, not a control. The How to Play page reads
  // the new value on the next frame through r2d.setReduceFlashing.
  if (cmd.toggleFlash) setReduceFlashing(!getReduceFlashing());

  // Night window: re-checked once per second (wall clock).
  nightCheckT -= Math.min(Math.max(0, rawDt), 0.25);
  if (nightCheckT <= 0) {
    nightCheckT = 1;
    const n = isNightWindow(new Date(), hourOverride);
    if (n !== night) {
      night = n;
      applyNight(n);
    }
  }
  if (state.nightWindow !== night) state = { ...state, nightWindow: night };

  let debugHit = false;
  if (import.meta.env.DEV && debugHitPending) {
    debugHitPending = false;
    debugHit = true;
    state = { ...state, brownoutT: BROWNOUT_TIME };
  }
  const result = step(state, cmd, dt);
  state = result.state;
  const events = result.events;

  // Explosion flashes go into the game canvas BEFORE draw/sample; kills and
  // skull hits restart the red Room_Pulse. Each event also goes
  // to the audio engine (silent kinds are ignored there).
  coinFlash = Math.max(0, coinFlash - dt / COIN_FLASH_SECONDS);
  let kills = 0;
  for (let i = 0; i < events.length; i++) {
    const ev = events[i]!;
    audio.play(ev);
    const kind = ev.kind;
    if (kind === "kill") kills++; // creep flinch (Requirement 31.3)
    if (kind === "explosionFlash") r2d.flash();
    else if (kind === "kill" || kind === "skullHit") lights?.pulse(); // Room_Pulse (Req 24.3); not on playerHit
    else if (kind === "coin") onCoinInserted();
    else if (kind === "playerHit") onPlayerHit();
    else if (kind === "helpToggle") helpPressT = 0; // press 3 mm; the click plays via audio.play
    else if (ev.kind === "hiscoreEntered") onHiscoreEntered(ev.table, ev.rank);
  }
  helpPressT += Math.min(Math.max(0, rawDt), 0.25);
  stickClickT += Math.min(Math.max(0, rawDt), 0.25);
  fireClickT += Math.min(Math.max(0, rawDt), 0.25);
  // The note's handwritten reveal runs on wall-clock time (~30 redraws in 1 s).
  note?.update(Math.min(Math.max(0, rawDt), 0.1));
  if (debugHit) onPlayerHit();

  // The camera stays in the play view through game over and returns to the
  // attract view when the sim goes back to attract. Any exit from gameOver
  // other than to Initials_Entry ends the game over for the figure and creep,
  // including a quick replay (gameOver -> coinInserted, Requirement 54.9);
  // the replay's coin event keeps the camera in (or returns it to) the play
  // view via onCoinInserted (design conflict 15).
  const phase = state.phase;
  let gameOverEnded = false;
  if (phase !== prevPhase) {
    gameOverEnded = prevPhase === "gameOver" && phase !== "initials";
    if (prevPhase === "gameOver" && phase === "attract") rig.setView("attract");
    prevPhase = phase;
  }
  const attractUi = phase === "attract" || phase === "coinInserted";

  r2d.draw(state, now / 1000);
  gameTex.needsUpdate = true;

  if (sr) {
    const time = now / 1000;
    if (bootStart < 0) {
      bootStart = now;
      // Start exactly on the attract goal for this clock (no initial glide).
      if (!rig.fixed) rig.snap(time);
    }
    if (revealPending) {
      // Title reveal (Requirement 29.8): the hero CRT runs its power-on again
      // (the room light comes up with it), the marquee stutters to life, and
      // the camera glides in from slightly further back and higher.
      revealPending = false;
      bootStart = now;
      bootLight = 0;
      lights?.startMarqueeBoot();
      const o = TITLE.cameraStartOffset;
      if (!rig.fixed) rig.startFrom(o.x, o.y, o.z, time);
    }
    const bootSeconds = (now - bootStart) / 1000;
    // Displayed power: the sim's power, or (Reduce_Flashing) its smooth dip.
    // While help is open the sim (power included) is frozen; the page itself
    // shows at full power with no glitch so it stays legible (display only).
    const helpOpen = state.help;
    const shownPower = helpOpen
      ? 1
      : displayPower(state.power, state.brownoutT, state.dipT, state.lives, reduceFlashing);
    bootLight = Math.max(bootLight, bootLightLevel(bootSeconds));
    if (lights && sampler) {
      // Sample every 2nd frame. The 2D game canvas is GPU-backed, so reading it
      // forces a readback ("GPU stall due to ReadPixels"; ~1.1 ms per read in
      // headless Chromium). The lights smooth at dt*10 (~0.1 s), so a 2-frame
      // hold is invisible, and a 0.15 s explosion flash still spans several
      // samples. Between samples the last result is reused.
      if ((frameNo & 1) === 0) {
        lastSample = sampler.sample();
      }
      lights.update(lastSample, shownPower, bootLight, dt, time);
    }
    frameNo++;
    // Creep (Requirement 31): stepped after the screen sample, with simDt so it
    // freezes while help is open. The wall/floor tendrils read displayCreep.
    creepInputs.screenLuminance = lastSample.luminance;
    creepInputs.lives = state.lives;
    creepInputs.phase = phase;
    creepInputs.isNightWindow = night;
    creepInputs.reduceFlashing = reduceFlashing;
    creepInputs.kills = kills;
    stepCreep(creepState, simDt(state, dt), creepInputs, creepState);
    const forcedCreep = debugForceCreep();
    if (forcedCreep !== undefined) {
      creepState.creep = forcedCreep;
      creepState.displayCreep = forcedCreep;
    }
    // Tendrils (Requirement 32): reach from Display_Creep, drift time, the
    // screen-light strength (light-shy) and the last-life lift, eased so the
    // bright pool is invaded smoothly rather than popping.
    const lastLifeGoal = phase !== "attract" && phase !== "coinInserted" && state.lives <= 1 ? 1 : 0;
    lastLife += (lastLifeGoal - lastLife) * Math.min(1, dt * TENDRIL_SHADER.lastLifeRate);
    const forcedLast = debugForceLastLife();
    if (forcedLast !== undefined) lastLife = forcedLast;
    tendrils?.update(creepState.displayCreep, time, lights ? lights.displayIntensity : 0, lastLife);
    // 3D tendrils (Requirement 33): draw ranges + sway; the last-life factor
    // extends the two gap tubes around the hero's front legs.
    tendrils3d?.update(creepState.displayCreep, time, lastLife);
    // Brownout (brief §8): the same state.power dims, this frame, the CRT
    // (uPower), the screen lights (I x power, above), the marquee face + light
    // (ScreenLights) and the buttons + coin slots (hero.setFrame, below). Each
    // consumer multiplies by power exactly once. The hit drives full glitch
    // (tearing / static / aberration) decaying over 0.7 s; a last-life
    // self-brownout dip adds a light 0.3 glitch.
    // Under Reduce_Flashing, shownPower replaces the strobe with one smooth
    // dip, and the CRT turns the glitch into gentle static only.
    const glitch = helpOpen ? 0 : glitchAmount(state);
    crt?.setFrame(time, shownPower, glitch, bootSeconds);
    // Ghost in the glass: the sim's danger is already smoothed; the final
    // strength is smoothed again so phase changes (play -> game over linger ->
    // attract) fade instead of popping.
    ghost = smoothGhost(ghost, helpOpen ? 0 : ghostTarget(phase, state.danger), dt);
    crt?.setGhost(ghostTex, debugForceGhost() ?? ghost);
    if (hero) {
      heroFrame.time = time;
      heroFrame.power = shownPower;
      heroFrame.attract = attractUi;
      const playing = !attractUi && phase !== "gameOver" && phase !== "initials" && !helpOpen;
      const stickGoal = playing ? (cmd.moveRight ? 1 : 0) - (cmd.moveLeft ? 1 : 0) : 0;
      stick += (stickGoal - stick) * Math.min(1, dt * STICK_RATE);
      heroFrame.joystick = stick;
      heroFrame.firePressed = playing && cmd.fire;
      heroFrame.coinFlash = coinFlash;
      heroFrame.helpHover = hoverHelp;
      heroFrame.helpOpen = helpOpen;
      heroFrame.helpPress = helpPressAmount(helpPressT, HELP.pressSeconds, HELP.pressDownShare);
      heroFrame.stickWiggle = stickWiggle(stickClickT);
      heroFrame.firePress = helpPressAmount(fireClickT, FIRE_CLICK_SECONDS, HELP.pressDownShare);
      hero.setFrame(heroFrame);
    }
    atmosphere?.update(dt, time);
    // Dead joysticks twitch (§7.1): simDt, so help freezes them; each new
    // twitch clicks from that machine's joystick.
    if (atmosphere) {
      const tw = atmosphere.updateTwitch(simDt(state, dt), night);
      if (tw >= 0) {
        atmosphere.joystickWorld(tw, clickPos);
        joystickClick.play(clickPos.x, clickPos.y, clickPos.z);
      }
    }
    nightMachine?.update(dt, time);
    if (nightMachine) nightHiss.update(dt, nightMachine.awake, nightMachine.outputs.brightness);
    rig.update(input.mousePos(), dt, time);
    // Positional sound (§7.2): the AudioListener follows the camera; the
    // reverb wet mix blends wide 0.35 -> play 0.15 with the glide.
    rig.camera.updateMatrixWorld();
    audio.updateListener(rig.camera.matrixWorld.elements, rig.playProgress);
    // Ambient hum (polish brief 3 §8): quieter and a bit wetter in the wide view.
    ambient.setView(rig.playProgress);
    // The figure (Requirement 34): after the atmosphere (this frame's moon
    // factor) and the camera (the billboard faces its final yaw).
    figureInputs.power = shownPower;
    figureInputs.moonFactor = atmosphere ? atmosphere.moonFactor : 1;
    figureInputs.isNightWindow = night;
    figureInputs.gameOverEnded = gameOverEnded;
    stepFigure(figureState, simDt(state, dt), figureInputs, figureState);
    if (figureForce) {
      figureState.station = figureForce.station;
      figureState.shown = figureForce.shown;
      figureState.wasVisible = figureForce.shown > FIGURE.epsilon;
      figureState.eyes = figureForce.eyes;
      figureState.idleT = 0;
    }
    if (figure) {
      figureFrame.station = figureState.station;
      figureFrame.shown = figureState.shown;
      figureFrame.eyes = figureState.eyes;
      // Station 2 stands at the edge of the hero's screen light: let it catch
      // the near (right) edge, very faintly.
      figureFrame.rim = figureState.station === 2 && lights ? lights.displayIntensity * FIGURE.rimGain : 0;
      if (lights) figureFrame.rimColor.copy(lights.displayColor);
      figure.update(figureFrame, rig.camera, window.innerHeight);
    }
    // Optional scare (Requirement 34.8): play view + station 2 + hit brownout,
    // once per appearance.
    if (
      figureState.station === 2 &&
      figureState.wasVisible &&
      state.brownoutT > 0 &&
      !helpOpen &&
      rig.view === "play" &&
      rig.playProgress >= FIGURE.breath.minPlayProgress &&
      breathFor !== figureState.appearances
    ) {
      breathFor = figureState.appearances;
      breath.play();
    }
    // Screen glow: smoothed screen color x smoothed I (includes power and
    // boot), scaled by the view so it shows mainly in the play view (Req 27.7).
    if (halo && lights) halo.setFrame(lights.glowColor, lights.glowIntensity, rig.playProgress);
    // The note on the bezel picks up the same screen glow (it covers the halo there).
    if (note && lights) note.setScreenGlow(lights.glowColor, helpOpen ? 0 : lights.glowIntensity);
    // Bloom follows the camera glide: attract 0.55/0.65 -> play 0.6/0.7, threshold 0.9 (Req 27.19-27.20).
    sr.setBloomBlend(rig.playProgress);
    sr.setTime(time);
    sr.render();
    cover?.frameRendered();
  }

  requestAnimationFrame(frame);
}

// No WebGL: the message is already shown; do not start the loop.
if (sr) requestAnimationFrame(frame);
