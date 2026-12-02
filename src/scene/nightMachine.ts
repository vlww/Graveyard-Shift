/**
 * The Night_Machine (feature brief 2 §5, Requirement 35.3-35.5, 39.1).
 *
 * During the night window the dead KRAKEN cabinet right of the hero wakes up,
 * broken:
 *
 * - Its glass gets a second CRT material (`createCrtMaterial`) fed by a
 *   160x120 noise canvas updated at ~20 fps. The canvas blits one of a few
 *   precomputed noise frames with a slow vertical roll and a dark blanking bar
 *   (two drawImage calls + one fillRect per update, no allocation).
 * - The pure scheduler (`src/atmosphere/nightStatic.ts`) drives dropouts to
 *   black, a 0.5 s ghost face every 15-30 s (the `crt/ghostFace.ts` texture
 *   through the CRT's ghost uniform), the brightness flicker, the unstable
 *   ~20% marquee and the player-hit surge.
 * - **The one new light** of brief 2: a cool blue-white RectAreaLight at its
 *   screen, facing out along the computed screen normal (brief §13: lights face
 *   -Z, so `lookAt(position + normal)`), intensity `gain x brightness`. A
 *   RectAreaLight casts no shadows. It is created on the first wake-up only, so
 *   outside the night window the light list is unchanged; asleep it is hidden
 *   (not counted by the renderer).
 *
 * Asleep, the original dead glass material and the unlit marquee come back.
 * `update()` allocates nothing.
 */
import * as THREE from "three";

import { NIGHT_MACHINE as NM } from "../atmosphere/config";
import {
  createNightStaticState,
  showNightFace,
  stepNightStatic,
  surgeNightStatic,
  type NightStaticOutputs,
} from "../atmosphere/nightStatic";
import { BOOT_DONE, createCrtMaterial, type CrtMaterial } from "../crt/crtMaterial";
import type { DeadMachine } from "./arcade";
import { MARQUEE, SCREEN } from "./cabinetParts";
import { mulberry32 } from "./roomTextures";

export interface NightMachineOptions {
  machine: DeadMachine;
  scene: THREE.Object3D;
  /** Shared ghost-face texture (`createGhostFaceTexture`). */
  ghostTexture: THREE.Texture;
  seed?: number;
}

export interface NightMachine {
  /** Wake (night window) or put back to sleep. Cheap when unchanged. */
  setAwake(on: boolean): void;
  readonly awake: boolean;
  /** Advance the static, marquee and light (call every frame; no-op asleep). */
  update(dt: number, time: number): void;
  /** Player hit (brownout): the static surges brighter briefly. */
  surge(): void;
  setReduceFlashing(on: boolean): void;
  /** Debug: show the ghost face now. */
  forceFace(): void;
  /** The light (null until the first wake-up). */
  readonly light: THREE.RectAreaLight | null;
  readonly crt: CrtMaterial;
  readonly outputs: Readonly<NightStaticOutputs>;
}

/** Paint one grayscale noise frame with a faint cool tint and some line structure. */
function paintNoiseFrame(ctx: CanvasRenderingContext2D, w: number, h: number, rand: () => number): void {
  const img = ctx.createImageData(w, h);
  const d = img.data;
  for (let y = 0; y < h; y++) {
    // Uneven line gain (weak horizontal streaks) so the roll reads.
    const line = 0.7 + 0.3 * rand();
    const streak = rand() < 0.04 ? 1.35 : 1;
    for (let x = 0; x < w; x++) {
      const v = Math.min(1, Math.pow(rand(), 1.7) * line * streak) * 255;
      const i = (y * w + x) * 4;
      d[i] = v * 0.86;
      d[i + 1] = v * 0.93;
      d[i + 2] = v;
      d[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
}

export function createNightMachine(opts: NightMachineOptions): NightMachine {
  const { machine, scene, ghostTexture } = opts;
  const seed = (opts.seed ?? 0x4b52414b) >>> 0;
  const W = NM.noiseW;
  const H = NM.noiseH;

  // Precomputed noise frames (painted once).
  const rand = mulberry32(seed ^ 0x2f17);
  const frames: HTMLCanvasElement[] = [];
  for (let f = 0; f < NM.noiseFrames; f++) {
    const c = document.createElement("canvas");
    c.width = W;
    c.height = H;
    const g = c.getContext("2d");
    if (g) paintNoiseFrame(g, W, H, rand);
    frames.push(c);
  }
  // The live 160x120 canvas the CRT samples.
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, W, H);
  }
  const noiseTex = new THREE.CanvasTexture(canvas);
  noiseTex.colorSpace = THREE.SRGBColorSpace;
  noiseTex.minFilter = THREE.LinearFilter;
  noiseTex.magFilter = THREE.LinearFilter;
  noiseTex.generateMipmaps = false;

  const crt = createCrtMaterial(noiseTex, {
    width: W,
    height: H,
    marqueeColor: NM.crtMarqueeColor,
    marqueeStrength: NM.crtMarqueeStrength,
  });
  crt.name = "NightMachineCrt";
  crt.setGhost(ghostTexture, 0);
  crt.setFrame(0, 0, 0, BOOT_DONE);

  const deadGlass = machine.screenMesh.material;
  const marqueeMat = machine.cabinet.marqueeMaterial;
  const marqueeBase = marqueeMat.emissiveIntensity;
  const state = createNightStaticState(seed);

  let awake = false;
  let reduceFlashing = false;
  let light: THREE.RectAreaLight | null = null;
  let frameAcc = 0;
  let frameIdx = 0;
  let frameTick = 0;

  function ensureLight(): THREE.RectAreaLight {
    if (light) return light;
    const cab = machine.cabinet;
    cab.group.updateMatrixWorld(true);
    const center = cab.screenCenterWorld(new THREE.Vector3());
    const normal = cab.screenNormalWorld(new THREE.Vector3());
    const l = new THREE.RectAreaLight(NM.lightColor, 0, SCREEN.width, SCREEN.height);
    l.name = "NightMachineLight";
    l.position.copy(center).addScaledVector(normal, NM.lightOffset);
    // Keep the light's +Y on the screen's up so width/height match it.
    cab.bezelGroup.updateWorldMatrix(true, false);
    l.up.set(0, 1, 0).transformDirection(cab.bezelGroup.matrixWorld);
    l.lookAt(center.addScaledVector(normal, NM.lightOffset + 1));
    scene.add(l);
    light = l;
    return l;
  }

  const barFill = `rgba(0,0,0,${NM.rollBarAlpha})`;
  /** Blit the next noise frame at the roll offset, with the blanking bar. */
  function paintCanvas(roll: number): void {
    if (!ctx) return;
    frameTick = (frameTick + 1) >>> 0;
    // Hop by 1-3 frames so the cycle never reads as a loop.
    frameIdx = (frameIdx + 1 + ((frameTick * 2654435761) >>> 30)) % frames.length;
    const off = Math.floor(roll * H);
    const src = frames[frameIdx]!;
    ctx.drawImage(src, 0, off);
    ctx.drawImage(src, 0, off - H);
    ctx.fillStyle = barFill;
    ctx.fillRect(0, off - NM.rollBarPx, W, NM.rollBarPx);
    noiseTex.needsUpdate = true;
  }

  function setAwake(on: boolean): void {
    if (on === awake) return;
    awake = on;
    if (on) {
      ensureLight().visible = true;
      machine.screenMesh.material = crt;
      frameAcc = 1; // paint on the first update
    } else {
      if (light) {
        light.visible = false;
        light.intensity = 0;
      }
      machine.screenMesh.material = deadGlass;
      marqueeMat.emissiveIntensity = marqueeBase;
    }
  }

  function update(dt: number, time: number): void {
    if (!awake) return;
    const d = Number.isFinite(dt) && dt > 0 ? dt : 0;
    const o = stepNightStatic(state, d, reduceFlashing);
    frameAcc += d;
    if (frameAcc >= 1 / NM.noiseFps) {
      frameAcc = frameAcc % (1 / NM.noiseFps);
      paintCanvas(o.roll);
    }
    crt.setFrame(time, NM.staticPower * o.brightness, NM.baseGlitch + NM.surgeGlitch * o.surge, BOOT_DONE);
    crt.setGhost(ghostTexture, NM.faceStrength * o.face);
    marqueeMat.emissiveIntensity = MARQUEE.emissiveIntensity * o.marquee;
    if (light) light.intensity = NM.lightGain * o.brightness;
  }

  return {
    setAwake,
    get awake() {
      return awake;
    },
    update,
    surge(): void {
      if (awake) surgeNightStatic(state);
    },
    setReduceFlashing(on: boolean): void {
      reduceFlashing = on === true;
      crt.setReduceFlashing(reduceFlashing);
    },
    forceFace(): void {
      showNightFace(state);
    },
    get light() {
      return light;
    },
    crt,
    get outputs() {
      return state.out;
    },
  };
}
