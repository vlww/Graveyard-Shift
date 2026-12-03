// Pure ambient-audio specification (brief §9 "Ambient drone instead of a plain
// hum"). No Web Audio, no DOM: just the drone/wind/creak parameters, a small
// seedable PRNG, and the creak timing/glide math. `ambient.ts` turns these into
// Web Audio nodes.

// -- Drone -------------------------------------------------------------------

/** Two detuned low sines; the 0.7 Hz difference gives a slow beat. */
export const DRONE = {
  freqs: [55, 55.7] as const,
  /** Gain per oscillator (combined ~0.064 before the master). */
  gainEach: 0.032,
  /** Very slow gain LFO on the drone bus. */
  lfoHz: 0.05,
  lfoDepth: 0.008,
} as const;

// -- Wind bed ----------------------------------------------------------------

/** Looped noise through a bandpass, with a slow swelling gain. */
export const WIND = {
  filter: "bandpass" as const,
  freq: 500,
  q: 0.7,
  /** Centre gain; the LFO swings it between gain - swellDepth and gain + swellDepth. */
  gain: 0.025,
  swellDepth: 0.018,
  /** One swell every ~13 s. */
  swellHz: 1 / 13,
  /** Slow drift of the filter centre, Hz of modulation depth. */
  freqDriftDepth: 150,
  freqDriftHz: 1 / 17,
} as const;

// -- Distant creak -----------------------------------------------------------

export const CREAK_INTERVAL = { min: 25, max: 50 } as const;
export const CREAK_DURATION = { min: 0.6, max: 1.2 } as const;

/** Glide points as (fraction of duration, Hz) for the bandpass centre. */
export const CREAK_GLIDE: readonly { at: number; freq: number }[] = [
  { at: 0, freq: 180 },
  { at: 0.45, freq: 320 },
  { at: 1, freq: 140 },
];

export const CREAK = {
  q: 12,
  gain: 0.07,
  /** Attack time, s. */
  attack: 0.08,
  /** Random pitch scale range applied to the whole glide. */
  pitchMin: 0.85,
  pitchMax: 1.15,
  /** Exponential-decay floor (exponential ramps cannot reach 0). */
  floor: 0.0001,
} as const;

/** Length of the ambient module's own looped noise buffer, s. */
export const AMBIENT_NOISE_SECONDS = 2;

/** Seconds for the ambient bed to fade in on start. */
export const FADE_IN = 2;
/** Seconds for the ambient bed to fade out on stop. */
export const FADE_OUT = 0.25;

// -- View blend (polish brief 3 §8, Requirement 53) --------------------------
/**
 * The drone and wind follow the camera: quieter and a bit wetter in the wide
 * view. `wideGain` is the Ambient_View_Gain at playProgress 0 (play view = 1);
 * `sendWide` / `sendPlay` are the reverb send levels; `rampTau` is the
 * setTargetAtTime constant, s.
 */
export const AMBIENT_VIEW = { wideGain: 0.58, sendPlay: 0.12, sendWide: 0.22, rampTau: 0.05 } as const;

/**
 * Ambient view gain and reverb send for a camera blend `playProgress` in
 * [0, 1] (0 = wide, 1 = play). Clamped; non-finite input gives the play-view
 * values. Writes into and returns `out` (no allocation).
 */
export function ambientViewMix(
  playProgress: number,
  out: { gain: number; send: number },
): { gain: number; send: number } {
  const p = Number.isFinite(playProgress) ? Math.min(1, Math.max(0, playProgress)) : 1;
  out.gain = AMBIENT_VIEW.wideGain + (1 - AMBIENT_VIEW.wideGain) * p;
  out.send = AMBIENT_VIEW.sendWide + (AMBIENT_VIEW.sendPlay - AMBIENT_VIEW.sendWide) * p;
  return out;
}

// -- Helpers -----------------------------------------------------------------

/** Mulberry32: a tiny seedable PRNG returning floats in [0, 1). */
export function makeRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function lerpClamped(min: number, max: number, r: number): number {
  if (!Number.isFinite(r)) return min;
  const v = min + (max - min) * r;
  return v < min ? min : v > max ? max : v;
}

/** Seconds until the next creak for a uniform draw `r` in [0, 1); always in [25, 50]. */
export function nextCreakInterval(r: number): number {
  return lerpClamped(CREAK_INTERVAL.min, CREAK_INTERVAL.max, r);
}

/** Creak length for a uniform draw `r`; always in [0.6, 1.2] s. */
export function creakDuration(r: number): number {
  return lerpClamped(CREAK_DURATION.min, CREAK_DURATION.max, r);
}

/** Pitch scale for a uniform draw `r`; always in [0.85, 1.15]. */
export function creakPitch(r: number): number {
  return lerpClamped(CREAK.pitchMin, CREAK.pitchMax, r);
}

/**
 * Write the creak's bandpass glide into `out` as absolute (time offset s, Hz)
 * points for a creak of `dur` seconds and pitch scale `pitch`. Reuses `out`.
 */
export function creakGlide(
  dur: number,
  pitch: number,
  out: { time: number; freq: number }[] = [],
): { time: number; freq: number }[] {
  out.length = CREAK_GLIDE.length;
  for (let i = 0; i < CREAK_GLIDE.length; i++) {
    const g = CREAK_GLIDE[i]!;
    const p = out[i] ?? { time: 0, freq: 0 };
    p.time = g.at * dur;
    p.freq = g.freq * pitch;
    out[i] = p;
  }
  return out;
}
