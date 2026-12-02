// Atmosphere_Config (feature brief 2, Requirement 28.1): the ONE module that
// holds every tunable constant for Requirements 28-39, plus the shared
// Reduce_Flashing setting.
//
// PURE: no DOM import and no Three.js import (Requirement 28.2). The only
// environment access is the Reduce_Flashing persistence below, which reaches
// `localStorage` / `matchMedia` through `globalThis`, behind `typeof` checks and
// try/catch, so this module also loads (and is testable) under Node.
//
// Later brief-2 tasks consume the CREEP, FIGURE, NIGHT_WINDOW, TENDRIL_REACH and
// JOYSTICK_TWITCH blocks; values follow `.kiro/specs/graveyard-shift/design.md`
// ("Feature brief 2") and `docs/feature-brief-2.md`.

// -- Creep (§1.1) --------------------------------------------------------------

export const CREEP = {
  /** Growth per second (~2.5 min from 0 to 1 when nothing pushes back). */
  baseGrowth: 0.006,
  /** Growth multiplier during the night window (§5). */
  nightMultiplier: 1.6,
  /** Screen luminance above which light pushes the creep back. */
  recoilLumKnee: 0.12,
  /** Recoil per second per unit of (luminance - knee). */
  recoilGain: 0.9,
  /** Immediate recoil per enemy kill. */
  killRecoil: 0.04,
  /** Minimum creep by lives left (3 -> 0, 2 -> 0.30, 1 -> 0.65). */
  livesMin: { 3: 0, 2: 0.3, 1: 0.65 } as Readonly<Record<number, number>>,
  /** Game over: creep rises to this over `gameOverRiseSeconds`. */
  gameOverRise: 1.0,
  gameOverRiseSeconds: 2,
  /** Back in attract after a game over: creep eases to this over `attractEaseSeconds`. */
  attractEase: 0.15,
  attractEaseSeconds: 6,
  /** Display_Creep smoothing time constant, seconds. */
  displayTau: 0.6,
} as const;

// -- Tendril reach (§1.2, §1.3) -------------------------------------------------

export const TENDRIL_REACH = {
  /** Wall-tendril reach at creep 1, meters along the wall. */
  wall: 3.5,
  /** Floor-tendril reach at creep 1, meters across the floor. */
  floor: 2.2,
  /** Noise-domain drift, units per second. */
  drift: 0.02,
  /** 3D tube count and radius taper (m). */
  tubeCount: 8,
  tubeRadiusStart: 0.018,
  tubeRadiusEnd: 0.002,
  /** Highest a 3D tube rises off the floor, m. */
  tubeMaxRise: 0.15,
  /** Largest vertex sway, m. */
  tubeSway: 0.01,
} as const;

// -- Figure (§2) ----------------------------------------------------------------

export const FIGURE = {
  /** Silhouette height, m. */
  height: 1.95,
  /**
   * Station world positions (x, z; feet on the floor): 0 deep left among the
   * dead machines, 1 at the play-view frame edge, 2 beside the hero's left
   * control panel. Tuned visually in the figure task.
   */
  stations: [
    { x: -2.35, z: -0.7 },
    { x: -1.3, z: 0.15 },
    { x: -0.55, z: 0.45 },
  ] as ReadonlyArray<{ readonly x: number; readonly z: number }>,
  /** Power below which the figure starts to show (day / night window). */
  powerThresholdDay: 0.6,
  powerThresholdNight: 0.7,
  /** Power span over which visibility ramps from 0 to 1. */
  powerRamp: 0.45,
  /** Moon factor below which a cloud alone can reveal the figure. */
  cloudThreshold: 0.65,
  /** Seconds without an appearance after which the station resets to 0. */
  idleResetSeconds: 180,
} as const;

// -- Night window (§5) ------------------------------------------------------------

export const NIGHT_WINDOW = {
  /** First hour inside the window (inclusive), local time. */
  startHour: 0,
  /** First hour after the window (exclusive): 00:00-04:59 is night. */
  endHour: 5,
} as const;

// -- Joystick twitch (§7) ----------------------------------------------------------

export const JOYSTICK_TWITCH = {
  /** Seconds between twitches (halved in the night window). */
  intervalMin: 30,
  intervalMax: 60,
  nightIntervalFactor: 0.5,
  /** Tilt magnitude, radians. */
  angleMin: 0.12,
  angleMax: 0.28,
  /** Twitch duration, seconds. */
  durationMin: 0.15,
  durationMax: 0.35,
  /** Chance a twitch immediately repeats. */
  repeatChance: 0.15,
} as const;

// -- Title screen (§3, Requirement 29) ----------------------------------------------

export const TITLE = {
  /** Backdrop blur behind the title, px. */
  blurPx: 8,
  /** The live scene shows at this brightness behind the title (overlay alpha = 1 - this). */
  sceneBrightness: 0.35,
  /** Title gradient, top -> middle -> bottom. */
  gradient: ["#ffe08a", "#ff7a1a", "#c2240c"] as readonly [string, string, string],
  /**
   * Title font size in vw. GRAVEYARD in Creepster measures ~4.16 em wide, so
   * 19.2vw fills ~80% of the viewport width (a vh bound in title.css keeps
   * short windows from overflowing).
   */
  titleVw: 19.2,
  /** Breathing glow: full cycle seconds and the lowest strength. */
  breathSeconds: 4,
  breathMin: 0.7,
  /** Opacity of the widest text-shadow layer (at most 0.45). */
  wideGlowAlpha: 0.4,
  /** Seconds between neon flicker bursts. */
  flickerWaitMin: 5,
  flickerWaitMax: 12,
  /** Rapid dips per burst. */
  dipsMin: 2,
  dipsMax: 4,
  /** One dip: how long the tube is dim, and the gap before the next dip, s. */
  dipMin: 0.04,
  dipMax: 0.09,
  dipGapMin: 0.05,
  dipGapMax: 0.12,
  /** Brightness at the bottom of a dip (never fully off). */
  dipLevelMin: 0.22,
  dipLevelMax: 0.5,
  /** Chance a burst leaves one letter dim a beat longer, and for how long / how dim. */
  lingerChance: 0.45,
  lingerMin: 0.22,
  lingerMax: 0.5,
  lingerLevel: 0.35,
  /** Start transition: dying-neon flicker-out, black hold, fade back to the scene, s. */
  neonOutSeconds: 1.2,
  blackSeconds: 0.4,
  revealSeconds: 0.6,
  /** The rest of the title column fades out over this long at the start, s. */
  contentFadeSeconds: 0.35,
  /** The overlay darkens to full black over the last part of the neon-out, s. */
  toBlackSeconds: 0.3,
  /**
   * Camera start for the glide to the attract view: offset from the attract
   * rest position (m; slightly further back and higher).
   */
  cameraStartOffset: { x: 0.1, y: 0.4, z: 1.2 } as { readonly x: number; readonly y: number; readonly z: number },
  /** Marquee stutters to life over this long after the reveal, s. */
  marqueeBootSeconds: 1.1,
} as const;

// -- Reduce flashing (§3 setting, Requirement 28) ------------------------------------

// -- Help button (§4, Requirement 30) ------------------------------------------------
//
// The button's panel position and radius live with the other panel geometry in
// `src/scene/cabinetParts.ts` (HELP_BUTTON); these are its look and feel.
export const HELP = {
  /** Cap color (glossy amber). */
  color: 0xffb020,
  /** Emissive intensity at rest ("lit from inside", like the other hero buttons). */
  idleEmissive: 0.3,
  /** Emissive intensity while the pointer is over the button (glow rises slightly). */
  hoverEmissive: 0.6,
  /** While help is open: lit at `openEmissive`, pulsing by +/- `openPulse`. */
  openEmissive: 1.1,
  openPulse: 0.35,
  /** Slow pulse period while help is open, s. */
  openPulseSeconds: 2.4,
  /** The cap travels this far down on a press, m. */
  pressDepth: 0.003,
  /** Press + release animation length, s (down fast, spring back). */
  pressSeconds: 0.16,
  /** Share of `pressSeconds` spent going down. */
  pressDownShare: 0.3,
} as const;

/** Highest opacity any flash overlay may reach while Reduce_Flashing is on. */
export const FLASH_CAP = 0.04;

/** Tunables for the Reduce_Flashing replacements of strobing effects. */
export const REDUCE_FLASHING = {
  /** The hit brownout becomes one smooth dip and recovery over this many seconds. */
  dipSeconds: 0.5,
  /** How far power drops at the bottom of that dip (power 1 -> 1 - depth). */
  dipDepth: 0.5,
  /** Depth of the gentle last-life self-brownout dip (it lasts DIP_TIME). */
  selfDipDepth: 0.15,
  /** Glitch tearing is removed; static keeps at most this share of the glitch. */
  staticCap: 0.35,
  /** CRT frame-to-frame brightness flicker amplitude (normal / reduced). */
  crtFlicker: 0.04,
  crtFlickerReduced: 0.01,
  /** Marquee failing-tube drops keep this share of their depth... */
  marqueeDepth: 0.3,
  /** ...and are low-pass smoothed at this rate (1/s), so no hard stutter. */
  marqueeSmoothRate: 6,
  /** EXIT-sign buzz becomes one smooth dim to (1 - depth). */
  exitDipDepth: 0.45,
  /** Dead-screen haunt static becomes one smooth swell to this level. */
  hauntStaticLevel: 0.6,
} as const;

/** `x` if finite, else `fallback`. */
function finiteOr(x: number, fallback: number): number {
  return Number.isFinite(x) ? x : fallback;
}

/**
 * Cap a flash-overlay opacity (Property 33). Off: the finite input unchanged
 * (non-finite -> 0). On: clamped into `[0, FLASH_CAP]` (non-finite -> 0).
 */
export function reduceFlashCap(opacity: number, on: boolean): number {
  const o = finiteOr(opacity, 0);
  if (!on) return o;
  return o < 0 ? 0 : o > FLASH_CAP ? FLASH_CAP : o;
}

// -- Reduce_Flashing persistence (one shared source, Requirement 28.3-28.5, 28.10) --

/** localStorage key holding "1" (on) or "0" (off). */
export const REDUCE_FLASHING_KEY = "graveyard-shift.reduceFlashing";

/** The subset of the Web Storage API this module uses. */
export interface FlagStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/**
 * Parse a stored flag: "1"/"true" -> true, "0"/"false" -> false, anything else
 * (absent, garbage) -> `fallback`. Pure.
 */
export function parseStoredFlag(raw: string | null | undefined, fallback: boolean): boolean {
  if (raw === "1" || raw === "true") return true;
  if (raw === "0" || raw === "false") return false;
  return fallback;
}

/**
 * Read the flag from `storage`, falling back to `fallback` when the storage is
 * missing, the value is invalid, or the read throws (Requirement 28.4).
 */
export function readStoredFlag(storage: FlagStorage | null | undefined, key: string, fallback: boolean): boolean {
  try {
    return parseStoredFlag(storage ? storage.getItem(key) : null, fallback);
  } catch {
    return fallback;
  }
}

/** Write the flag; a missing storage or a throwing write is ignored. */
export function writeStoredFlag(storage: FlagStorage | null | undefined, key: string, on: boolean): void {
  try {
    storage?.setItem(key, on ? "1" : "0");
  } catch {
    // Private mode / quota / disabled storage: keep the in-memory value only.
  }
}

/** `window.localStorage`, or null when absent or when touching it throws. */
function envStorage(): FlagStorage | null {
  try {
    const g = globalThis as { localStorage?: FlagStorage };
    return typeof g.localStorage === "object" && g.localStorage !== null ? g.localStorage : null;
  } catch {
    return null;
  }
}

/** True when `prefers-reduced-motion: reduce` matches; false when unknown. */
function envPrefersReducedMotion(): boolean {
  try {
    const g = globalThis as { matchMedia?: (q: string) => { matches: boolean } };
    return typeof g.matchMedia === "function" && g.matchMedia("(prefers-reduced-motion: reduce)").matches === true;
  } catch {
    return false;
  }
}

/** Cached setting (read once, then kept in sync by setReduceFlashing). */
let reduceFlashing: boolean | null = null;
const listeners: Array<(on: boolean) => void> = [];

/**
 * The Reduce_Flashing setting: the stored value, else on when
 * `prefers-reduced-motion` matches, else off. Never throws.
 */
export function getReduceFlashing(): boolean {
  if (reduceFlashing === null) {
    reduceFlashing = readStoredFlag(envStorage(), REDUCE_FLASHING_KEY, envPrefersReducedMotion());
  }
  return reduceFlashing;
}

/**
 * Change the setting for every reader and notify subscribers. `persist`
 * (default true) also saves it to localStorage through try/catch; a dev-only
 * URL override passes false so a screenshot run does not change the saved choice.
 */
export function setReduceFlashing(on: boolean, persist = true): void {
  const v = on === true;
  if (persist) writeStoredFlag(envStorage(), REDUCE_FLASHING_KEY, v);
  if (v === reduceFlashing) return;
  reduceFlashing = v;
  for (let i = 0; i < listeners.length; i++) listeners[i]!(v);
}

/** Subscribe to setting changes; returns an unsubscribe function. */
export function onReduceFlashingChange(fn: (on: boolean) => void): () => void {
  listeners.push(fn);
  return () => {
    const i = listeners.indexOf(fn);
    if (i >= 0) listeners.splice(i, 1);
  };
}
