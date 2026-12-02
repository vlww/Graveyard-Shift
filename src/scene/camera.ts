/**
 * Camera rig (brief §10): attract and play views with slow drift, mouse
 * parallax, frame-rate-independent smoothing, and a small screen shake for
 * the brownout (brief §8). The numbers live in `cameraMath.ts`; this file
 * only applies them to a PerspectiveCamera. No allocation in `update`.
 */
import { PerspectiveCamera, Vector3 } from "three";
import {
  type CameraView,
  VIEWS,
  addShakeAmount,
  decayShake,
  expLerpFactor,
  goalPosition,
  goalTarget,
  shakeOffset,
  stepPlayProgress,
} from "./cameraMath";

export type { CameraView } from "./cameraMath";

export const CAMERA_FOV = 38;
export const CAMERA_NEAR = 0.05;
export const CAMERA_FAR = 40;

export interface MouseInput {
  /** -1 (left) .. 1 (right). */
  x: number;
  /** -1 (down) .. 1 (up). */
  y: number;
}

export interface CameraRig {
  readonly camera: PerspectiveCamera;
  /** Current view. */
  readonly view: CameraView;
  /**
   * Play_Progress in [0, 1]: 0 at the attract view, 1 at the play view,
   * moving with the camera glide (same lerp rate). Drives the bloom blend.
   * It follows the view even while the rig is fixed (dev `?cam`).
   */
  readonly playProgress: number;
  /** Switches the goal view; the camera glides there over the next frames. */
  setView(view: CameraView): void;
  /** Toggles attract <-> play. Returns the new view. */
  toggleView(): CameraView;
  /** When fixed, `update` leaves the camera untouched (dev `?cam` override). */
  setFixed(fixed: boolean): void;
  readonly fixed: boolean;
  /** Adds screen shake in meters (capped at 0.01); decays in ~0.4 s. */
  addShake(amount: number): void;
  /** Moves the camera toward the current view's goal. `dt` and `time` in seconds. */
  update(mouse: MouseInput, dt: number, time: number): void;
  /** Places the camera exactly at the current view's goal (no glide). */
  snap(time?: number): void;
  /**
   * Places the camera at the current view's goal offset by (dx, dy, dz) m
   * (same look target), so the next updates glide it onto the view
   * (Title_Screen reveal: start further back and higher).
   */
  startFrom(dx: number, dy: number, dz: number, time?: number): void;
}

export function createCameraRig(camera?: PerspectiveCamera, initialView: CameraView = "attract"): CameraRig {
  const cam = camera ?? new PerspectiveCamera(CAMERA_FOV, 1, CAMERA_NEAR, CAMERA_FAR);
  cam.fov = CAMERA_FOV;
  cam.updateProjectionMatrix();

  let view: CameraView = initialView;
  let fixed = false;
  let shake = 0;
  let playProgress = initialView === "play" ? 1 : 0;

  // Smoothed (un-shaken) position and look target, plus scratch vectors.
  const pos = new Vector3();
  const target = new Vector3();
  const goalPos = new Vector3();
  const goalTgt = new Vector3();
  const shakeVec = new Vector3();

  function apply(): void {
    cam.position.copy(pos).add(shakeVec);
    cam.lookAt(target);
  }

  function snap(time = 0): void {
    goalPosition(view, time, 0, 0, pos);
    goalTarget(view, target);
    shakeVec.set(0, 0, 0);
    playProgress = view === "play" ? 1 : 0;
    apply();
  }

  snap(0);

  return {
    camera: cam,
    get view() {
      return view;
    },
    get fixed() {
      return fixed;
    },
    get playProgress() {
      return playProgress;
    },
    setView(v) {
      view = v;
    },
    toggleView() {
      view = view === "attract" ? "play" : "attract";
      return view;
    },
    setFixed(f) {
      fixed = f;
    },
    addShake(amount) {
      shake = addShakeAmount(shake, amount);
    },
    update(mouse, dt, time) {
      playProgress = stepPlayProgress(playProgress, view, dt);
      if (fixed) return;
      goalPosition(view, time, mouse.x, mouse.y, goalPos);
      goalTarget(view, goalTgt);
      const k = expLerpFactor(VIEWS[view].lerpRate, dt);
      pos.lerp(goalPos, k);
      target.lerp(goalTgt, k);
      shake = decayShake(shake, dt);
      shakeOffset(shake, time, shakeVec);
      apply();
    },
    snap,
    startFrom(dx, dy, dz, time = 0) {
      snap(time);
      pos.x += Number.isFinite(dx) ? dx : 0;
      pos.y += Number.isFinite(dy) ? dy : 0;
      pos.z += Number.isFinite(dz) ? dz : 0;
      if (!fixed) apply();
    },
  };
}
