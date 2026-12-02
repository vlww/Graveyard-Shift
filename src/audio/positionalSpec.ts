// Pure math for positional sound (feature brief 2 §7.2, Requirement 37.4-37.7).
// No Web Audio, no DOM, no Three.js: `positional.ts` applies these numbers.
//
// - wetMix: reverb wet level from the camera rig's playProgress (wide 0.35 ->
//   play 0.15).
// - irEnvelope / irLowpassCoef / fillImpulse: the generated 2.8 s impulse
//   response (decaying stereo noise, low-passed, darker as it decays).
// - listenerFromMatrix / listenerOffset: the AudioListener pose from a
//   column-major 4x4 world matrix (Three.js `matrixWorld.elements`), and a
//   point relative to it (the figure's breath).
// Everything returns finite numbers for any input and allocates nothing.
import { POSITIONAL_AUDIO as PA } from "../atmosphere/config";

/** Reverb wet level for a play-view blend in [0, 1] (NaN -> wide). */
export function wetMix(playProgress: number): number {
  const p = Number.isFinite(playProgress) ? Math.min(1, Math.max(0, playProgress)) : 0;
  return PA.wetWide + (PA.wetPlay - PA.wetWide) * p;
}

/** -60 dB in natural-log units: the IR falls to 1e-3 at its end. */
const LN_1E3 = Math.log(1000);

/**
 * IR amplitude envelope at `t` seconds of a `seconds`-long response: a short
 * fade-in, an exponential decay reaching -60 dB at the end, and a linear
 * taper over the last 5% so the last sample is exactly 0. In [0, 1].
 */
export function irEnvelope(t: number, seconds: number = PA.irSeconds): number {
  const len = Number.isFinite(seconds) && seconds > 0 ? seconds : PA.irSeconds;
  if (!Number.isFinite(t) || t < 0 || t >= len) return 0;
  const fadeIn = Math.min(1, t / PA.irFadeIn);
  const decay = Math.exp((-LN_1E3 * t) / len);
  const tail = Math.min(1, (len - t) / (len * 0.05));
  return fadeIn * decay * tail;
}

/** One-pole low-pass coefficient at `t` (higher = brighter), start -> end over the IR. */
export function irLowpassCoef(t: number, seconds: number = PA.irSeconds): number {
  const len = Number.isFinite(seconds) && seconds > 0 ? seconds : PA.irSeconds;
  const u = Number.isFinite(t) ? Math.min(1, Math.max(0, t / len)) : 0;
  return PA.irLowpassStart + (PA.irLowpassEnd - PA.irLowpassStart) * u;
}

/**
 * Fill two channels (equal length) with the impulse response: independent
 * white noise per channel (decorrelated stereo), low-passed by a one-pole
 * filter that darkens over time, times `irEnvelope`. `rand` returns [0, 1).
 */
export function fillImpulse(
  left: Float32Array,
  right: Float32Array,
  sampleRate: number,
  rand: () => number,
): void {
  const n = Math.min(left.length, right.length);
  const rate = Number.isFinite(sampleRate) && sampleRate > 0 ? sampleRate : 44100;
  const seconds = n / rate;
  let l = 0;
  let r = 0;
  for (let i = 0; i < n; i++) {
    // Spread [0, seconds] over the samples so the last one lands on the end (0).
    const t = n > 1 ? (i / (n - 1)) * seconds : 0;
    const k = irLowpassCoef(t, seconds);
    const env = irEnvelope(t, seconds);
    l += k * (rand() * 2 - 1 - l);
    r += k * (rand() * 2 - 1 - r);
    // The one-pole output stays within [-1, 1]; scale up a little for level.
    left[i] = Math.max(-1, Math.min(1, l * 1.6)) * env;
    right[i] = Math.max(-1, Math.min(1, r * 1.6)) * env;
  }
}

/** AudioListener pose: position, forward and up (unit vectors). */
export interface ListenerPose {
  px: number;
  py: number;
  pz: number;
  fx: number;
  fy: number;
  fz: number;
  ux: number;
  uy: number;
  uz: number;
}

export function createListenerPose(): ListenerPose {
  return { px: 0, py: 0, pz: 0, fx: 0, fy: 0, fz: -1, ux: 0, uy: 1, uz: 0 };
}

const fin = (v: number | undefined): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);

/**
 * Read a camera pose from a column-major 4x4 world matrix: position =
 * column 3, forward = -column 2 (cameras look down -Z), up = column 1, both
 * normalized. Degenerate or non-finite axes keep the default (-Z forward, +Y
 * up). Writes into `out` and returns it.
 */
export function listenerFromMatrix(e: ArrayLike<number>, out: ListenerPose): ListenerPose {
  out.px = fin(e[12]);
  out.py = fin(e[13]);
  out.pz = fin(e[14]);
  let fx = -fin(e[8]);
  let fy = -fin(e[9]);
  let fz = -fin(e[10]);
  const fl = Math.hypot(fx, fy, fz);
  if (fl > 1e-9 && Number.isFinite(fl)) {
    fx /= fl;
    fy /= fl;
    fz /= fl;
  } else {
    fx = 0;
    fy = 0;
    fz = -1;
  }
  let ux = fin(e[4]);
  let uy = fin(e[5]);
  let uz = fin(e[6]);
  const ul = Math.hypot(ux, uy, uz);
  if (ul > 1e-9 && Number.isFinite(ul)) {
    ux /= ul;
    uy /= ul;
    uz /= ul;
  } else {
    ux = 0;
    uy = 1;
    uz = 0;
  }
  out.fx = fx;
  out.fy = fy;
  out.fz = fz;
  out.ux = ux;
  out.uy = uy;
  out.uz = uz;
  return out;
}

/**
 * The world point `right` / `up` / `forward` meters from the listener in its
 * own frame (right = forward x up). Writes into `out` ([x, y, z]).
 */
export function listenerOffset(
  p: ListenerPose,
  right: number,
  up: number,
  forward: number,
  out: [number, number, number],
): [number, number, number] {
  const r = fin(right);
  const u = fin(up);
  const f = fin(forward);
  const rx = p.fy * p.uz - p.fz * p.uy;
  const ry = p.fz * p.ux - p.fx * p.uz;
  const rz = p.fx * p.uy - p.fy * p.ux;
  out[0] = p.px + rx * r + p.ux * u + p.fx * f;
  out[1] = p.py + ry * r + p.uy * u + p.fy * f;
  out[2] = p.pz + rz * r + p.uz * u + p.fz * f;
  return out;
}
