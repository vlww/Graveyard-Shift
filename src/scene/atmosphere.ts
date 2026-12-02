/**
 * AtmosphereController (brief §9, task 17.1). Applies the pure schedule in
 * `atmosphereMath.ts` to handles the room and arcade already expose. It adds
 * no lights, meshes or passes:
 *
 * - "Something else is awake": one dead screen at a time gets a faint emissive
 *   static (a shared 4-frame noise atlas cycled by texture offset) and, on ~30%
 *   of haunts, a dim ghost face (the face from `src/crt/ghostFace.ts` drawn
 *   over a fainter copy of the noise). Every dead glass material gets the
 *   noise map and an emissive intensity of 0 at creation, so the shader
 *   variant never changes later (no recompiles); only uniforms move.
 * - Clouds over the moon: `moon.intensity = base * moonFactor(time)`.
 * - EXIT buzz: the face emissive and the PointLight follow `exitLevel` together.
 * - Darker corners: the film pass's `cornerDarken` uniform (if given).
 * - Dead joysticks twitch (feature brief 2 §7.1): `updateTwitch` steps the pure
 *   scheduler (`src/atmosphere/twitch.ts`) and tilts that machine's joystick
 *   pivot; it returns the machine index on the step a twitch starts so the
 *   caller can play the click at `joystickWorld(i)`.
 *
 * `update()` allocates nothing. Disabled (the default) it restores every
 * handle to its base value once and then does nothing.
 */
import * as THREE from "three";

import { drawGhostFace } from "../crt/ghostFace";
import type { Arcade } from "./arcade";
import { mulberry32 } from "./roomTextures";
import {
  createTwitchState,
  forceTwitch as forceTwitchState,
  releaseTwitch,
  stepTwitch,
} from "../atmosphere/twitch";
import type { Room } from "./room";
import {
  NOISE_FRAMES,
  createAtmosphereState,
  releaseHolds,
  setHauntSkip,
  startExitBuzz,
  startHaunt,
  stepAtmosphere,
  type AtmosphereOutputs,
} from "./atmosphereMath";

/** Peak emissive intensity of the static (kept under the bloom threshold). */
export const STATIC_GAIN = 0.07;
/** Peak emissive intensity of the ghost face. */
export const FACE_GAIN = 0.2;
/** Faint cool tint for the haunted glass. */
const HAUNT_TINT = 0xc8dcff;
/** Film-pass corner darkening while enabled (0 = none, 1 = black corners). */
export const CORNER_DARKEN = 0.18;

/** Noise atlas layout: 2 x 2 cells of 128 x 96 (4:3, like the screen). */
const CELL_W = 128;
const CELL_H = 96;
const COLS = 2;

export interface AtmosphereOptions {
  room: Room;
  arcade: Arcade;
  seed?: number;
  /** The film pass's uniforms; enables the corner darkening. */
  filmUniforms?: { [name: string]: THREE.IUniform };
}

export interface Atmosphere {
  update(dt: number, time: number): void;
  setEnabled(enabled: boolean): void;
  readonly enabled: boolean;
  /** Debug: haunt dead machine `index` now; `hold` freezes it until release(). */
  forceHaunt(index: number, withFace: boolean, hold?: boolean): void;
  /** Debug: EXIT buzz now; `hold` keeps the sign off until release(). */
  forceExitFlicker(hold?: boolean): void;
  /** Debug: twitch dead joystick `index` now; `hold` keeps it tilted until release(). */
  forceTwitch(index: number, hold?: boolean): void;
  /** Debug: end held events (haunt, EXIT, joystick twitch). */
  release(): void;
  /**
   * Step the joystick twitches by `dt` (pass simDt: help freezes them) and
   * tilt the active machine's joystick. Returns the dead-machine index whose
   * twitch started this step (play the click), or -1. Allocation-free.
   */
  updateTwitch(dt: number, night: boolean): number;
  /** World position of dead machine `index`'s joystick (copied into `target`). */
  joystickWorld(index: number, target: THREE.Vector3): THREE.Vector3;
  /** Machine twitching now (-1 = none) and its current tilt magnitude, rad. */
  readonly twitchIndex: number;
  readonly twitchTilt: number;
  /**
   * Exclude dead machine `index` from the haunts (-1 = none): the awake
   * Night_Machine (Requirement 35.3) shows its own static instead.
   */
  setSkip(index: number): void;
  /**
   * Reduce_Flashing (Requirement 28.6): when on, the EXIT buzz becomes one
   * smooth dim and dead-screen haunts swell smoothly instead of stuttering.
   */
  setReduceFlashing(on: boolean): void;
  /** Latest outputs (read-only view, for checks). */
  readonly outputs: Readonly<AtmosphereOutputs>;
  /**
   * Moonlight cloud factor applied this frame, [MOON_MIN, 1] (1 = clear; 1
   * while disabled). The figure (src/atmosphere/figure.ts) reads it.
   */
  readonly moonFactor: number;
}

function paintNoise(ctx: CanvasRenderingContext2D, rand: () => number, alpha: number): void {
  const w = CELL_W * COLS;
  const h = CELL_H * Math.ceil(NOISE_FRAMES / COLS);
  const img = ctx.createImageData(w, h);
  const d = img.data;
  for (let y = 0; y < h; y++) {
    // Rolling bands and scanlines give the static some structure.
    const band = 0.75 + 0.25 * Math.sin(y * 0.21 + rand() * 0.6);
    const scan = y % 2 === 0 ? 1 : 0.7;
    for (let x = 0; x < w; x++) {
      const v = Math.pow(rand(), 1.6) * band * scan * alpha * 255;
      const i = (y * w + x) * 4;
      d[i] = d[i + 1] = d[i + 2] = v;
      d[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
}

function atlasTexture(canvas: HTMLCanvasElement): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.minFilter = THREE.LinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = false;
  t.repeat.set(1 / COLS, 1 / Math.ceil(NOISE_FRAMES / COLS));
  return t;
}

function makeAtlases(seed: number): { noise: THREE.CanvasTexture; face: THREE.CanvasTexture } {
  const rows = Math.ceil(NOISE_FRAMES / COLS);
  const mk = (): [HTMLCanvasElement, CanvasRenderingContext2D | null] => {
    const c = document.createElement("canvas");
    c.width = CELL_W * COLS;
    c.height = CELL_H * rows;
    return [c, c.getContext("2d")];
  };
  const [noiseCanvas, nctx] = mk();
  const [faceCanvas, fctx] = mk();
  if (nctx) paintNoise(nctx, mulberry32(seed ^ 0x5a17), 1);
  if (fctx) {
    paintNoise(fctx, mulberry32(seed ^ 0x3c41), 0.45);
    const face = drawGhostFace(CELL_W, CELL_H);
    fctx.globalCompositeOperation = "lighter";
    for (let f = 0; f < NOISE_FRAMES; f++) {
      fctx.drawImage(face, (f % COLS) * CELL_W, Math.floor(f / COLS) * CELL_H);
    }
    fctx.globalCompositeOperation = "source-over";
  }
  return { noise: atlasTexture(noiseCanvas), face: atlasTexture(faceCanvas) };
}

export function createAtmosphere(opts: AtmosphereOptions): Atmosphere {
  const { room, arcade } = opts;
  const seed = (opts.seed ?? 0x6e1a7) >>> 0;
  const state = createAtmosphereState(seed, arcade.dead.length);
  const { noise, face } = makeAtlases(seed);
  const rows = Math.ceil(NOISE_FRAMES / COLS);

  const screens = arcade.dead.map((d) => d.screenMaterial);
  for (const m of screens) {
    m.emissive.setHex(HAUNT_TINT);
    m.emissiveIntensity = 0;
    m.emissiveMap = noise;
    m.needsUpdate = true;
  }
  const corner = opts.filmUniforms?.["cornerDarken"];
  const twitch = createTwitchState(seed ^ 0x7e1c4, arcade.dead.length);
  const sticks = arcade.dead.map((d) => d.cabinet.joystick);
  const stickWorld = sticks.map((j) => {
    j.updateWorldMatrix(true, false);
    return j.getWorldPosition(new THREE.Vector3());
  });
  let twitched = -1;
  function restStick(i: number): void {
    const j = sticks[i];
    if (!j) return;
    j.rotation.x = 0;
    j.rotation.z = 0;
  }
  const exit = room.exit;

  let enabled = false;
  let reduceFlashing = false;
  let lastHaunted = -1;

  function darkenScreen(i: number): void {
    const m = screens[i];
    if (!m) return;
    m.emissiveIntensity = 0;
    m.emissiveMap = noise;
  }

  function restore(): void {
    room.moon.intensity = room.moonBaseIntensity;
    exit.faceMaterial.emissiveIntensity = exit.baseEmissiveIntensity;
    exit.light.intensity = exit.baseLightIntensity;
    for (let i = 0; i < screens.length; i++) darkenScreen(i);
    lastHaunted = -1;
    if (twitched >= 0) restStick(twitched);
    twitched = -1;
    if (corner) corner.value = 0;
  }

  function update(dt: number, time: number): void {
    if (!enabled) return;
    const o = stepAtmosphere(state, dt, time, reduceFlashing);
    room.moon.intensity = room.moonBaseIntensity * o.moon;
    exit.faceMaterial.emissiveIntensity = exit.baseEmissiveIntensity * o.exit;
    exit.light.intensity = exit.baseLightIntensity * o.exit;

    if (lastHaunted !== o.hauntIndex && lastHaunted >= 0) darkenScreen(lastHaunted);
    lastHaunted = o.hauntIndex;
    const m = o.hauntIndex >= 0 ? screens[o.hauntIndex] : undefined;
    if (m) {
      const showFace = o.hauntFace > 0.01;
      const tex = showFace ? face : noise;
      m.emissiveMap = tex;
      const f = o.noiseFrame;
      tex.offset.set((f % COLS) / COLS, (rows - 1 - Math.floor(f / COLS)) / rows);
      m.emissiveIntensity = showFace
        ? Math.max(FACE_GAIN * o.hauntFace, STATIC_GAIN * o.hauntStatic)
        : STATIC_GAIN * o.hauntStatic;
    }
  }

  return {
    update,
    setEnabled(on: boolean): void {
      if (on === enabled) return;
      enabled = on;
      if (on) {
        if (corner) corner.value = CORNER_DARKEN;
      } else {
        restore();
      }
    },
    get enabled() {
      return enabled;
    },
    forceHaunt(index: number, withFace: boolean, hold = false): void {
      startHaunt(state, index, withFace, hold);
    },
    forceTwitch(index: number, hold = false): void {
      forceTwitchState(twitch, index, hold);
    },
    updateTwitch(dt: number, night: boolean): number {
      if (!enabled) return -1;
      stepTwitch(twitch, dt, night);
      if (twitched !== twitch.index && twitched >= 0) restStick(twitched);
      twitched = twitch.index;
      const j = twitched >= 0 ? sticks[twitched] : undefined;
      if (j) {
        j.rotation.x = twitch.tiltX;
        j.rotation.z = twitch.tiltZ;
      }
      return twitch.started;
    },
    joystickWorld(index: number, target: THREE.Vector3): THREE.Vector3 {
      const p = stickWorld[index];
      return p ? target.copy(p) : target.set(0, 0, 0);
    },
    get twitchIndex() {
      return twitch.index;
    },
    get twitchTilt() {
      return Math.hypot(twitch.tiltX, twitch.tiltZ);
    },
    forceExitFlicker(hold = false): void {
      startExitBuzz(state, hold);
    },
    setReduceFlashing(on: boolean): void {
      reduceFlashing = on === true;
    },
    release(): void {
      releaseHolds(state);
      releaseTwitch(twitch);
    },
    setSkip(index: number): void {
      const prev = state.hauntIndex;
      setHauntSkip(state, index);
      if (prev >= 0 && state.hauntIndex < 0) {
        darkenScreen(prev);
        lastHaunted = -1;
      }
    },
    get outputs() {
      return state.out;
    },
    get moonFactor() {
      return enabled ? state.out.moon : 1;
    },
  };
}
