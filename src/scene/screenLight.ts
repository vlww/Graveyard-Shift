/**
 * Screen-driven lights (brief §5, design "Screen-driven lighting"): the CRT is
 * the main light in the dark arcade.
 *
 * - `rectArea`: a screen-sized RectAreaLight 3 cm in front of the screen,
 *   facing out along the screen normal, intensity `14 * I`. Lights the control
 *   panel and the bezel.
 * - `spot`: a shadow-casting SpotLight just in front of the screen, aimed 2 m
 *   out along the normal and 1.6 m down, intensity `30 * I`. Lights the floor
 *   in front of the machine; only the panel's front edge is in the cone, so
 *   the panel itself mostly gets the RectAreaLight (see design.md "Tuning
 *   deviations (r187)" for why the cone was not widened over the panel).
 * - `edgeLeft` / `edgeRight` (Requirement 25): shadowless PointLights 3 cm
 *   inside the left/right screen edges, 5 cm out along the normal, range
 *   0.8 m, intensity `EDGE_GAIN * I`. They light the bezel, the side-panel
 *   inner edges and the marquee underside in the close-up play view.
 * - `marquee`: a warm RectAreaLight under the marquee aimed down at
 *   (0, 1.0, 1.2), flickering like a failing fluorescent tube.
 *
 * Orientation (brief §13, verified against three 0.187.0): lights' `lookAt`
 * points their local -Z at the target (Object3D.lookAt special-cases
 * `isLight`), and the RectAreaLight shader only lights the local -Z side
 * ("light shines in local neg z direction", lights_physical_pars_fragment).
 * So `lookAt(position + normal)` makes the panel face outward. RectAreaLight
 * only affects MeshStandardMaterial / MeshPhysicalMaterial;
 * `RectAreaLightUniformsLib.init()` runs in renderer.ts.
 *
 * Self-shadowing: the spot sits 0.8 cm in front of the bezel plane (the bulged
 * screen is 2.2 cm behind it), and its cone axis is about 44° below the screen
 * normal, so the bezel plane lies outside the 0.6 rad shadow frustum; the
 * screen mesh and tube do not cast.
 *
 * Marquee emissive owner: ScreenLights. `update()` sets the hero marquee
 * face's `emissiveIntensity = marqueeBaseEmissive * flicker * power`, so the
 * face and its light dim together. `Cabinet.setFrame()` leaves the hero
 * marquee alone (it still drives dead machines, whose base is 0).
 *
 * Room_Pulse (Requirements 24, 27.10-27.12): `pulse()` on an enemy hit or
 * kill briefly shifts the screen lights 20% toward warm white #fff1e6 plus 8%
 * toward #ff3b2a and raises them 15%, decaying
 * over 0.25 s. It is applied in `update()` after sampling and smoothing, into
 * `displayColor` / `displayIntensity`; the smoothed state is never written by
 * the tint, so pulses cannot accumulate. Any screen-driven light (rectArea,
 * spot, and the edge lights) reads its color from `displayColor`
 * and its intensity as `gain * displayIntensity`. The marquee is untouched.
 *
 * `update()` is allocation-free.
 */
import * as THREE from "three";

import type { ScreenSample } from "../crt/screenColor";
import { REDUCE_FLASHING } from "../atmosphere/config";
import { marqueeLevel } from "../atmosphere/flashing";
import { marqueeBootLevel } from "../atmosphere/titleNeon";
import type { Cabinet } from "./cabinet";
import { MARQUEE, SCREEN } from "./cabinetParts";
import {
  PULSE_COLOR_HEX,
  PULSE_DURATION,
  PULSE_WHITE_HEX,
  createMarqueeFlicker,
  edgeIntensity,
  pulseFactor,
  pulseIntensityScale,
  screenIntensity,
  smoothFactor,
  smoothToward,
  tintTowardTwo,
  type MarqueeFlicker,
} from "./screenLightMath";

export interface ScreenLights {
  rectArea: THREE.RectAreaLight;
  spot: THREE.SpotLight;
  marquee: THREE.RectAreaLight;
  /**
   * Edge_Lights (Requirement 25): shadowless PointLights just inside the left
   * and right screen edges, 5 cm out along the screen normal. They catch the
   * bezel, the side-panel inner edges and the marquee underside in the play
   * view. Color `displayColor`, intensity `EDGE_GAIN * displayIntensity`.
   */
  edgeLeft: THREE.PointLight;
  edgeRight: THREE.PointLight;
  /** The marquee flicker state (factor in [0.15, 1]). */
  flicker: MarqueeFlicker;
  /**
   * Color every screen-driven light shows this frame: the smoothed screen
   * color with the Room_Pulse tint applied (linear). Read-only for callers;
   * rewritten in place by `update()`.
   */
  readonly displayColor: THREE.Color;
  /**
   * Screen-light strength this frame, before per-light gain:
   * smoothed `I` x power x pulse intensity scale. A light's intensity is
   * `gain * displayIntensity`.
   */
  readonly displayIntensity: number;
  /**
   * Smoothed screen color (linear) before the Room_Pulse tint. Read-only;
   * the Screen_Halo colors its glow with it (Requirement 27.2).
   */
  readonly glowColor: THREE.Color;
  /**
   * Smoothed screen intensity `I` (luminance x boot, smoothed, x power),
   * before the Room_Pulse scale. Read-only; drives the Screen_Halo level.
   */
  readonly glowIntensity: number;
  /** Current Room_Pulse factor in [0, 1] (1 right after `pulse()`). */
  readonly pulseLevel: number;
  /** Restart the Room_Pulse (enemy hit or kill). Retriggers restart, never stack. */
  pulse(): void;
  /**
   * Drive the lights for one frame. `time` is accepted for API symmetry; the
   * flicker advances by `dt`.
   */
  update(sample: ScreenSample, power: number, bootLight: number, dt: number, time?: number): void;
  /**
   * Reduce_Flashing (Requirement 28.6): when on, the marquee's failing-tube
   * stutter becomes a shallow, low-passed dim instead of hard drops.
   */
  setReduceFlashing(on: boolean): void;
  /** Title_Screen reveal: the marquee stutters to life (marqueeBootLevel). */
  startMarqueeBoot(): void;
}

export const RECT_AREA_GAIN = 14;
export const SPOT_GAIN = 30;
export const RECT_AREA_OFFSET = 0.03;
/** Spot origin in front of the bulged screen center (0.8 cm past the bezel plane). */
export const SPOT_OFFSET = 0.03;
export const SPOT = { angle: 0.6, penumbra: 0.7, decay: 2, distance: 7 } as const;
export const SPOT_AIM_OUT = 2.0;
export const SPOT_AIM_DOWN = 1.6;
/** Edge_Light placement: screen-local x (3 cm inside the 0.235 half-width) and offset along the normal. */
export const EDGE_LIGHT = { x: 0.205, offset: 0.05, distance: 0.8, decay: 2 } as const;
export const MARQUEE_LIGHT = {
  color: 0xff9a50,
  intensity: 3,
  width: 0.6,
  height: 0.2,
  target: [0, 1.0, 1.2] as const,
} as const;

/** #ff3b2a in the linear working space, converted once at module load. */
const PULSE_RED_LINEAR = new THREE.Color(PULSE_COLOR_HEX);
/** #fff1e6 in the linear working space, converted once at module load. */
const PULSE_WHITE_LINEAR = new THREE.Color(PULSE_WHITE_HEX);

function clamp01(v: number): number {
  return Number.isFinite(v) ? (v < 0 ? 0 : v > 1 ? 1 : v) : 0;
}

export function createScreenLights(cabinet: Cabinet, scene: THREE.Object3D): ScreenLights {
  cabinet.group.updateMatrixWorld(true);
  const center = cabinet.screenCenterWorld(new THREE.Vector3());
  const normal = cabinet.screenNormalWorld(new THREE.Vector3());
  const tmp = new THREE.Vector3();

  // -- Screen RectAreaLight
  const rectArea = new THREE.RectAreaLight(0xffffff, 0, SCREEN.width, SCREEN.height);
  rectArea.name = "ScreenRectLight";
  rectArea.position.copy(center).addScaledVector(normal, RECT_AREA_OFFSET);
  // Keep the light's +Y aligned with the screen's up so width/height match it.
  cabinet.bezelGroup.updateWorldMatrix(true, false);
  rectArea.up.set(0, 1, 0).transformDirection(cabinet.bezelGroup.matrixWorld);
  rectArea.lookAt(tmp.copy(rectArea.position).add(normal));
  scene.add(rectArea);

  // -- Screen SpotLight
  const spot = new THREE.SpotLight(0xffffff, 0, SPOT.distance, SPOT.angle, SPOT.penumbra, SPOT.decay);
  spot.name = "ScreenSpot";
  spot.position.copy(center).addScaledVector(normal, SPOT_OFFSET);
  spot.target.name = "ScreenSpotTarget";
  spot.target.position.copy(center).addScaledVector(normal, SPOT_AIM_OUT);
  spot.target.position.y -= SPOT_AIM_DOWN;
  // lookAt along the computed direction too (the spot itself aims via target).
  spot.lookAt(spot.target.position);
  spot.castShadow = true;
  spot.shadow.mapSize.set(1024, 1024);
  spot.shadow.camera.near = 0.03;
  spot.shadow.camera.far = SPOT.distance;
  // Small biases: no acne on the panel slab, no peter-panning of the stick.
  spot.shadow.bias = -0.0004;
  spot.shadow.normalBias = 0.01;
  scene.add(spot, spot.target);
  spot.target.updateMatrixWorld();

  // -- Edge_Lights: created once here so the lit-material shader variant never
  // changes at runtime (Requirement 25.1, 25.3). Positions are static.
  cabinet.screenMesh.updateWorldMatrix(true, false);
  const makeEdge = (side: -1 | 1, name: string): THREE.PointLight => {
    const l = new THREE.PointLight(0xffffff, 0, EDGE_LIGHT.distance, EDGE_LIGHT.decay);
    l.name = name;
    l.castShadow = false;
    l.position.set(side * EDGE_LIGHT.x, 0, 0);
    cabinet.screenMesh.localToWorld(l.position);
    l.position.addScaledVector(normal, EDGE_LIGHT.offset);
    scene.add(l);
    return l;
  };
  const edgeLeft = makeEdge(-1, "ScreenEdgeLightL");
  const edgeRight = makeEdge(1, "ScreenEdgeLightR");

  // -- Marquee RectAreaLight: just under and in front of the marquee face.
  const marquee = new THREE.RectAreaLight(
    MARQUEE_LIGHT.color,
    MARQUEE_LIGHT.intensity,
    MARQUEE_LIGHT.width,
    MARQUEE_LIGHT.height,
  );
  marquee.name = "MarqueeLight";
  marquee.position.set(0, MARQUEE.y - MARQUEE.height / 2 - 0.01, MARQUEE.z + 0.015);
  cabinet.group.localToWorld(marquee.position);
  const [mtx, mty, mtz] = MARQUEE_LIGHT.target;
  marquee.lookAt(mtx, mty, mtz);
  scene.add(marquee);

  const flicker = createMarqueeFlicker();
  const marqueeMat = cabinet.marqueeMaterial;
  const marqueeBase = cabinet.marqueeBaseEmissive;

  // Smoothed state (start dark and neutral; boot fades it in).
  const cur = new THREE.Color(1, 1, 1);
  let curI = 0;
  // Room_Pulse state and the pulsed output (scratch color, reused each frame).
  let pulseRemaining = 0;
  /** Set by pulse(); the trigger frame shows the full pulse (Req 24.3). */
  let pulseFresh = false;
  let pulseLevel = 0;
  const displayColor = new THREE.Color(1, 1, 1);
  let displayIntensity = 0;
  let glowIntensity = 0;
  /** Reduce_Flashing flag and the displayed marquee level (low-passed when on). */
  let reduceFlashing = false;
  let marqueeLvl = 1;
  /** Seconds since the Title_Screen reveal restarted the marquee (Infinity = steady). */
  let marqueeBootT = Number.POSITIVE_INFINITY;

  const update = (sample: ScreenSample, power: number, bootLight: number, dt: number): void => {
    const k = smoothFactor(dt);
    // Smooth only the screen-content part of I (luminance x boot); power is
    // applied after smoothing so the brownout flicker hits these lights on the
    // same frame and by the same factor as the CRT (uPower), the marquee and
    // the buttons. I = (0.35 + lum * 5.5) * power * bootLight is unchanged.
    const target = screenIntensity(sample.luminance, 1, bootLight);
    curI = smoothToward(curI, target, k);
    if (!(curI >= 0)) curI = 0;
    const p = clamp01(power);
    const litI = curI * p;
    glowIntensity = litI;
    const c = sample.color;
    cur.r = clamp01(smoothToward(cur.r, c.r, k));
    cur.g = clamp01(smoothToward(cur.g, c.g, k));
    cur.b = clamp01(smoothToward(cur.b, c.b, k));

    // Room_Pulse, after sampling + smoothing (Req 24.7): tint and scale the
    // output only; `cur` / `curI` stay untouched. litI already includes power,
    // so the pulse dims with a brownout.
    // The kill happened inside this frame's step, so this frame's dt is not
    // counted against the pulse: the trigger frame shows Pulse_Factor 1.
    const d = pulseFresh ? 0 : Number.isFinite(dt) && dt > 0 ? dt : 0;
    pulseFresh = false;
    pulseRemaining = Math.max(0, pulseRemaining - d);
    pulseLevel = pulseFactor(pulseRemaining);
    tintTowardTwo(cur, PULSE_WHITE_LINEAR, PULSE_RED_LINEAR, pulseLevel, displayColor);
    displayIntensity = litI * pulseIntensityScale(pulseLevel);

    rectArea.color.copy(displayColor);
    spot.color.copy(displayColor);
    rectArea.intensity = RECT_AREA_GAIN * displayIntensity;
    spot.intensity = SPOT_GAIN * displayIntensity;
    const ei = edgeIntensity(displayIntensity);
    edgeLeft.color.copy(displayColor);
    edgeRight.color.copy(displayColor);
    edgeLeft.intensity = ei;
    edgeRight.intensity = ei;

    const raw = flicker.step(dt);
    const mTarget = marqueeLevel(raw, reduceFlashing);
    const r = Number.isFinite(dt) && dt > 0 ? Math.min(1, dt * REDUCE_FLASHING.marqueeSmoothRate) : 0;
    marqueeLvl = reduceFlashing ? marqueeLvl + (mTarget - marqueeLvl) * r : mTarget;
    if (marqueeBootT !== Number.POSITIVE_INFINITY && Number.isFinite(dt) && dt > 0) marqueeBootT += dt;
    const fl = marqueeLvl * marqueeBootLevel(marqueeBootT, reduceFlashing);
    marquee.intensity = MARQUEE_LIGHT.intensity * fl * p;
    marqueeMat.emissiveIntensity = marqueeBase * fl * p;
  };

  const pulse = (): void => {
    pulseRemaining = PULSE_DURATION;
    pulseFresh = true;
  };

  return {
    rectArea,
    spot,
    marquee,
    edgeLeft,
    edgeRight,
    flicker,
    displayColor,
    glowColor: cur,
    get glowIntensity() {
      return glowIntensity;
    },
    get displayIntensity() {
      return displayIntensity;
    },
    get pulseLevel() {
      return pulseLevel;
    },
    pulse,
    update,
    setReduceFlashing(on: boolean): void {
      reduceFlashing = on === true;
    },
    startMarqueeBoot(): void {
      marqueeBootT = 0;
    },
  };
}
