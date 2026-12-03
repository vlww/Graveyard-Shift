// Atmosphere_Config (feature brief 2, Requirement 28.1): the ONE module that
// holds every tunable constant for Requirements 28-39, plus the shared
// Reduce_Flashing setting.
//
// PURE: no DOM import and no Three.js import (Requirement 28.2). The only
// environment access is the Reduce_Flashing persistence below, which reaches
// `localStorage` / `matchMedia` through `globalThis`, behind `typeof` checks and
// try/catch, so this module also loads (and is testable) under Node.
//
// Later brief-2 tasks consume the CREEP, TENDRIL_TUBES, FIGURE, NIGHT_WINDOW, SHIFT_INTRO,
// NIGHT_MACHINE, TENDRIL_REACH and JOYSTICK_TWITCH blocks; values follow `.kiro/specs/graveyard-shift/design.md`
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

// -- Wall and floor tendril shader (§1.2, Requirement 32) ------------------------
//
// Seed positions are world meters. The back wall is the plane z = WALL_Z
// (-1.25 in src/scene/room.ts) and the floor is y = 0. Wall seeds are (x, y) on
// the wall, floor seeds are (x, z) on the floor. Dead-machine seeds are derived
// from the machine positions (src/scene/arcade.ts) by the offsets below.
export const TENDRIL_SHADER = {
  /** Far left / right wall ends near the floor: |x| and height y, m. */
  wallEndX: 3.4,
  wallEndY: 0.18,
  wallEndWeight: 1.0,
  /** The two back corners (wall/floor junction): |x|, m; seeded on both surfaces. */
  cornerX: 2.65,
  cornerWeight: 0.9,
  /** Behind each dead machine on the wall: height y, m. */
  deadWallY: 0.3,
  deadWallWeight: 0.9,
  /**
   * Behind each dead machine on the floor: z offset from the machine origin, m
   * (its back is at -0.4, its front legs at +0.2), so the strands seep out from
   * under the back of the cabinet.
   */
  deadFloorDz: -0.3,
  deadFloorWeight: 1.0,
  /**
   * Wall distances count height at this share, so wall strands climb a little
   * higher than they spread sideways (they rise out of the floor shadow into
   * the screen-lit wall between the machines). Floor distances are isotropic.
   */
  wallClimb: 0.6,
  /**
   * Last life only: an extra floor seed under the back of the hero machine
   * (z offset from its origin) whose reach weight is `heroFloorWeight x
   * lastLife`, so the darkness clearly invades the floor around the hero's
   * base (brief §1.1: at 1 life "the tendrils reach the hero machine's base").
   */
  heroFloorDz: -0.3,
  heroFloorWeight: 0.75,
  /** Tendril albedo (sRGB hex), the deep-strand tint, and the wet roughness. */
  albedo: 0x030205,
  deepTint: 0x1a0306,
  roughness: 0.25,
  /** Share of the deep tint at the core of the thickest strands (very slight). */
  deepTintAmount: 0.7,
  /** Noise frequencies (cycles per m) for the trunk veins, fine veins and domain warp. */
  trunkFreq: 1.15,
  fineFreq: 2.9,
  warpFreq: 0.55,
  /** Domain-warp amplitude, m. */
  warpAmp: 0.55,
  /**
   * Light-shy: the screen spot's cone (cos of the outer / inner half angles),
   * the distance scale of its falloff (m), and the light level band over which
   * the mask fades out (below `shyLow` untouched, above `shyHigh` fully clear).
   */
  shyCosOuter: 0.8,
  shyCosInner: 0.97,
  shyDistance: 2.0,
  shyLow: 0.1,
  shyHigh: 0.3,
  /** Last-life lift of the light-shy rule eases in/out at this rate (1/s). */
  lastLifeRate: 1.5,
  /** Below this reach (m) the shader skips the tendril layer entirely. */
  minReach: 1e-4,
} as const;
// -- 3D floor tendrils (§1.3, Requirement 33) ------------------------------------
//
// Path control points are `[ref, x, lift, z]`: `ref` -1 = world meters,
// 0-3 = that dead machine's local frame (src/scene/arcade.ts DEAD_MACHINES,
// +z = its front, x across its width), 4 = the hero's local frame. `lift` is
// the height of the tube's underside above the floor (negative = buried, so a
// tube rises out of the floor). Cabinet footprints at the floor are
// x in [-0.34, 0.34], z in [-0.40, 0.21] in local coordinates; every path keeps
// clear of them (checked by src/scene/tendrils3d.test.ts).
export type TubePoint = readonly [ref: number, x: number, lift: number, z: number];
export interface TubeSpec {
  readonly points: ReadonlyArray<TubePoint>;
  /** Display_Creep at which this tube starts to grow. */
  readonly start: number;
  /** Creep span over which it grows from nothing to its normal reach. */
  readonly span: number;
  /**
   * Last-life tubes only: index of the control point where the normal reach
   * ends; the rest of the path (the curl around a hero front leg) grows in
   * only on the last life.
   */
  readonly lastLifeFrom?: number;
  /** Sway / bulge phase. */
  readonly phase: number;
}
export const TENDRIL_TUBES = {
  /** Sides per ring, and rings per meter of path. */
  radialSegments: 8,
  segmentsPerMeter: 100,
  /** The growing tip narrows to a point over this length, m. */
  tipLength: 0.08,
  /** Taper exponent: radius = end + (start - end) x (1 - u)^taperPow. */
  taperPow: 0.7,
  /** Knotty radius variation (share of the radius), peaking mid-length. */
  bulge: 0.26,
  /** Fine ribbing: share of the radius and spatial rate (rad/m, ~5 cm period). */
  rib: 0.09,
  ribWave: 125,
  /**
   * Sideways meander of the path (m), zero at both ends, and faded out where
   * the tube passes within `meanderClear` + `meanderFade` of a cabinet so it
   * never pushes a tube into one.
   */
  meander: 0.02,
  meanderClear: 0.02,
  meanderFade: 0.05,
  /** Cabinet floor footprint in its local frame (side panels, kick plate), m. */
  footprint: { halfWidth: 0.34, zMin: -0.4, zMax: 0.21 },
  /** The tube's underside sinks this share of its radius into the floor (contact). */
  sink: 0.12,
  /** Sway angular rates, rad/s, and spatial rate along the tube, rad/m. */
  swayRate: 0.55,
  swayRate2: 0.37,
  swayWave: 3.1,
  /** Material: near-black, wet. */
  color: 0x0a0507,
  roughness: 0.3,
  clearcoat: 0.35,
  clearcoatRoughness: 0.22,
  tubes: [
    // T0: out from behind NEBULA, along its left side, around its front-left
    // corner and back along its front toward the hero.
    {
      points: [
        [0, -0.4, -0.035, -0.75], [0, -0.39, 0, -0.45], [0, -0.385, 0.004, -0.1], [0, -0.385, 0.01, 0.17],
        [0, -0.375, 0.022, 0.262], [0, -0.29, 0.04, 0.275], [0, -0.17, 0.075, 0.305], [0, -0.05, 0.1, 0.37],
        [0, 0.07, 0.05, 0.45], [0, 0.2, 0.01, 0.5], [0, 0.3, 0.02, 0.52],
      ],
      start: 0.04, span: 0.45, phase: 0.3,
    },
    // T1: through the NEBULA / ORBITAL gap, around ORBITAL's front-left corner
    // and along its front toward the hero.
    {
      points: [
        [-1, -1.41, -0.035, -0.85], [-1, -1.405, 0, -0.5], [-1, -1.4, 0, -0.15], [1, -0.43, 0.006, 0.17],
        [1, -0.385, 0.03, 0.265], [1, -0.3, 0.05, 0.285], [1, -0.18, 0.03, 0.28], [1, -0.05, 0, 0.29],
        [1, 0.1, 0, 0.32], [1, 0.22, 0.02, 0.4],
      ],
      start: 0.12, span: 0.45, phase: 1.7,
    },
    // T2: rises out of the floor in the ORBITAL / hero gap; on the last life it hooks the hero's
    // front-left leg (low pass onto the front, climbing back over the corner).
    {
      points: [
        [-1, -0.485, -0.035, -0.32], [-1, -0.48, 0, -0.08], [-1, -0.475, 0.008, 0.15],
        [-1, -0.48, 0.015, 0.34],
        [4, -0.4, 0.016, 0.285], [4, -0.33, 0.03, 0.245], [4, -0.25, 0.05, 0.24], [4, -0.21, 0.07, 0.245],
        [4, -0.29, 0.095, 0.25], [4, -0.365, 0.115, 0.215], [4, -0.37, 0.13, 0.13], [4, -0.365, 0.135, 0.06],
      ],
      start: 0.05, span: 0.45, lastLifeFrom: 3, phase: 2.9,
    },
    // T3: also from the NEBULA / ORBITAL gap, a long S out across the floor
    // toward the hero, the tip curling up like a fern.
    {
      points: [
        [-1, -1.49, -0.035, -0.9], [-1, -1.485, 0, -0.55], [-1, -1.475, 0, -0.2], [-1, -1.5, 0.005, 0.3],
        [-1, -1.4, 0.03, 0.62], [-1, -1.15, 0.015, 0.8], [-1, -0.88, 0, 0.83], [-1, -0.68, 0.015, 0.76],
        [-1, -0.6, 0.05, 0.7], [-1, -0.6, 0.095, 0.655], [-1, -0.645, 0.11, 0.68],
      ],
      start: 0.28, span: 0.45, phase: 4.1,
    },
    // T4: out from behind DUNGEON, around its front-right corner, along its
    // front toward the hero.
    {
      points: [
        [3, 0.4, -0.035, -0.7], [3, 0.39, 0, -0.35], [3, 0.385, 0.005, 0.05], [3, 0.385, 0.01, 0.19],
        [3, 0.372, 0.03, 0.262], [3, 0.27, 0.06, 0.28], [3, 0.12, 0.09, 0.335], [3, -0.02, 0.06, 0.41],
        [3, -0.2, 0.01, 0.47], [3, -0.32, 0, 0.52],
      ],
      start: 0.08, span: 0.45, phase: 5.2,
    },
    // T5: through the KRAKEN / DUNGEON gap, around KRAKEN's front-right
    // corner and along its front toward the hero.
    {
      points: [
        [-1, 1.43, -0.035, -0.8], [-1, 1.44, 0, -0.45], [-1, 1.42, 0, -0.1], [2, 0.43, 0.008, 0.17],
        [2, 0.385, 0.035, 0.262], [2, 0.28, 0.06, 0.285], [2, 0.15, 0.04, 0.275], [2, 0, 0.01, 0.285],
        [2, -0.15, 0, 0.32], [2, -0.27, 0.03, 0.42],
      ],
      start: 0.17, span: 0.45, phase: 0.9,
    },
    // T6: rises out of the floor in the KRAKEN / hero gap; on the last life it hooks the hero's
    // front-right leg.
    {
      points: [
        [-1, 0.49, -0.035, -0.3], [-1, 0.485, 0, -0.06], [-1, 0.47, 0.01, 0.18],
        [-1, 0.485, 0.014, 0.35],
        [4, 0.41, 0.02, 0.29], [4, 0.335, 0.035, 0.248], [4, 0.26, 0.055, 0.24], [4, 0.215, 0.08, 0.245],
        [4, 0.3, 0.1, 0.252], [4, 0.368, 0.12, 0.21], [4, 0.372, 0.128, 0.12], [4, 0.368, 0.132, 0.05],
      ],
      start: 0.1, span: 0.45, lastLifeFrom: 3, phase: 3.6,
    },
    // T7: from the KRAKEN / DUNGEON gap, a long S toward the hero, fern tip.
    {
      points: [
        [-1, 1.5, -0.035, -0.9], [-1, 1.51, 0, -0.5], [-1, 1.49, 0, -0.15], [-1, 1.46, 0.01, 0.2],
        [-1, 1.47, 0.02, 0.45], [-1, 1.3, 0.03, 0.72], [-1, 1.05, 0.01, 0.86], [-1, 0.8, 0, 0.84],
        [-1, 0.66, 0.03, 0.76], [-1, 0.6, 0.07, 0.7], [-1, 0.63, 0.105, 0.66], [-1, 0.67, 0.115, 0.695],
      ],
      start: 0.36, span: 0.45, phase: 4.8,
    },
  ] as ReadonlyArray<TubeSpec>,
} as const;
// -- Figure (§2) ----------------------------------------------------------------

export const FIGURE = {
  /** Silhouette height, m. */
  height: 1.95,
  /**
   * Station world positions (x, z; feet on the floor), tuned against the
   * attract and play framings (task 31):
   * 0: in the NEBULA / ORBITAL gap, half hidden behind ORBITAL's left side.
   * 1: in front of the ORBITAL / hero gap, in the dark left of the hero; in
   *    the play view only a sliver shows at the left frame edge.
   * 2: in the ORBITAL / hero gap right beside the hero's left side panel,
   *    against ORBITAL's screen-lit side; just outside the play frame.
   * The opaque body (FIGURE.bodyHalfWidth either side of the plane center,
   * facing either rest camera) never enters a cabinet footprint
   * (src/scene/figureStations.test.ts).
   */
  stations: [
    { x: -1.405, z: 0.18 },
    { x: -0.47, z: 0.47 },
    { x: -0.468, z: 0.22 },
  ] as ReadonlyArray<{ readonly x: number; readonly z: number }>,
  /** Power below which the figure starts to show (day / night window). */
  powerThresholdDay: 0.6,
  powerThresholdNight: 0.7,
  /** Power span over which visibility ramps from 0 to 1. */
  powerRamp: 0.45,
  /**
   * Moon factor below which a cloud alone can reveal the figure, the span
   * below it over which the cloud term ramps up (the moon factor bottoms out
   * at 0.55, MOON_MIN in src/scene/atmosphereMath.ts), and the cloud term's
   * ceiling: moonDim = cloudMax x clamp((cloudThreshold - moon) / cloudRamp, 0, 1).
   * The moon dips below 65% about 70 times an hour for ~6 s, so a cloud alone
   * only ever shows a faint figure; the strong appearances belong to the
   * brownouts.
   */
  cloudThreshold: 0.65,
  cloudRamp: 0.1,
  cloudMax: 0.35,
  /** Seconds without an appearance after which the station resets to 0. */
  idleResetSeconds: 180,
  /** Smoothed visibility: attack rate (1/s, exponential) and linear release (per s). */
  attackRate: 12,
  releaseRate: 1.5,
  /** Smoothed visibility above this counts as "visible" (an appearance). */
  epsilon: 0.02,
  /** Eye glints: show while the body fades below this level... */
  eyeStart: 0.35,
  /** ...and only after the appearance has been visible this long, s. */
  eyeMinVisible: 0.3,
  /** Rendered opacity at visibility 1 (a little under 1: soft, never a cut-out). */
  maxOpacity: 0.92,
  /** Silhouette plane width, m (the body itself is ~0.27 m across, arms included). */
  planeWidth: 0.36,
  /** Half width of the opaque body (to the arms' centerlines), m; for footprint checks. */
  bodyHalfWidth: 0.13,
  /** Eye glints: color (very dim red), peak brightness, size in screen px at 1080p-equivalent. */
  eyeColor: 0xff2a14,
  eyeBrightness: 0.55,
  eyeMaxPx: 3,
  /** Eye height (m) and half spacing (m) on the silhouette (follows the head tilt). */
  eyeY: 1.855,
  eyeHalfSpacing: 0.02,
  /**
   * Faint rim catch at station 2: the screen light's displayed intensity is
   * multiplied by this to lift the near edge of the silhouette slightly (0 = off).
   */
  rimGain: 0.03,
  /** Close breath (play view + station 2 + brownout), once per appearance. */
  breath: {
    /**
     * Position relative to the listener (m): right (negative = left), up,
     * forward. Close and slightly left (Requirement 37.7).
     */
    offsetRight: -0.35,
    offsetUp: -0.05,
    offsetForward: 0.2,
    gain: 0.09,
    /** Inhale / exhale lengths, s. */
    inSeconds: 0.55,
    outSeconds: 0.9,
    /** Band-pass center and Q (low, airy). */
    freq: 420,
    q: 0.9,
    /** Play-view blend above which the breath may play. */
    minPlayProgress: 0.85,
  },
} as const;

// -- Night window (§5) ------------------------------------------------------------

export const NIGHT_WINDOW = {
  /** First hour inside the window (inclusive), local time. */
  startHour: 0,
  /** First hour after the window (exclusive): 00:00-04:59 is night. */
  endHour: 5,
} as const;
/**
 * The "YOUR SHIFT / HAS BEGUN" intro (§5, Requirement 35.6): shown on the hero
 * CRT before the NIGHT 1 banner when a game starts in the night window. The
 * sim holds it as `state.shiftIntroT` (seconds remaining); render2d draws it.
 */
export const SHIFT_INTRO = {
  /** How long the intro holds before the normal NIGHT 1 banner, s. */
  seconds: 3,
  /** Slow fade-in at the start, s. */
  fadeInSeconds: 1.4,
  /** Short fade-out at the end, s. */
  fadeOutSeconds: 0.3,
  lines: ["YOUR SHIFT", "HAS BEGUN"] as readonly [string, string],
  color: "#ff3b2a",
  /** Each line is auto-fit to this width (px on the 320x240 game canvas)... */
  maxWidth: 280,
  /** ...capped at this Creepster size, px. */
  maxPx: 56,
  /** Vertical centers of the two lines, px. */
  y: [118, 164] as readonly [number, number],
  /** Glitch: re-rolled this many times per second; chance a tick glitches. */
  glitchRate: 12,
  glitchChance: 0.22,
  /** Largest horizontal slice shift, px (Reduce_Flashing: gentleShift). */
  glitchShift: 9,
  gentleShift: 1,
} as const;
/**
 * The Night_Machine (§5, Requirement 35.3-35.5): KRAKEN wakes up, broken.
 * Its glass shows rolling static through a second CRT material; one cool
 * blue-white RectAreaLight (the only new light of brief 2) follows the
 * static's brightness x flicker.
 */
export const NIGHT_MACHINE = {
  /** Index of KRAKEN in DEAD_MACHINES (the machine right of the hero). */
  deadIndex: 2,
  /** Noise canvas size and update rate. */
  noiseW: 160,
  noiseH: 120,
  noiseFps: 20,
  /** Precomputed noise frames cycled by the canvas update. */
  noiseFrames: 6,
  /** Vertical roll speed, screen heights per second. */
  rollSpeed: 0.11,
  /** Height of the dark blanking bar that rolls with the picture, px of noiseH. */
  rollBarPx: 14,
  /** Darkness (alpha) of that blanking bar. */
  rollBarAlpha: 0.85,
  /** Marquee color spill inside KRAKEN's CRT material (faint; its marquee is mostly dead). */
  crtMarqueeColor: 0xff6a4a,
  crtMarqueeStrength: 0.02,
  /** CRT uPower for the static at full brightness (kept below the hero's 1). */
  staticPower: 0.34,
  /** Small CRT glitch (tearing) while broken; surges add to it. */
  baseGlitch: 0.12,
  surgeGlitch: 0.5,
  /** Seconds between dropouts to black and how long each lasts. */
  dropoutGapMin: 0.5,
  dropoutGapMax: 3.2,
  dropoutMin: 0.06,
  dropoutMax: 0.45,
  /** Ghost face through the static: every 15-30 s for 0.5 s. */
  faceIntervalMin: 15,
  faceIntervalMax: 30,
  faceSeconds: 0.5,
  /** Face strength in the CRT ghost uniform at its peak. */
  faceStrength: 0.85,
  /** Brightness flicker: holds for 0.03-0.16 s at a level in [flickerMin, 1]. */
  flickerHoldMin: 0.03,
  flickerHoldMax: 0.16,
  flickerMin: 0.55,
  /** Marquee: about 20% of the hero's glow, unstable (drops to marqueeMin). */
  marqueeLevel: 0.2,
  marqueeMin: 0.25,
  marqueeHoldMin: 0.04,
  marqueeHoldMax: 0.5,
  /** Chance a marquee hold is a deep drop rather than a small wobble. */
  marqueeDropChance: 0.18,
  /** Player-hit surge: extra brightness that decays over surgeSeconds. */
  surgeSeconds: 0.7,
  surgeGain: 1.1,
  /** The one new light: cool blue-white, intensity = gain x brightness x flicker. */
  lightColor: 0xc4d6ff,
  lightGain: 28,
  /** Light offset in front of the screen along its normal, m. */
  lightOffset: 0.03,
  /** Reduce_Flashing: dropouts dip to this level, smoothing rate (1/s), surge cap. */
  reduceDropoutFloor: 0.45,
  reduceSmoothRate: 7,
  reduceSurgeGain: 0.35,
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
  /** Pause between a twitch's spring-back and its immediate repeat, s. */
  repeatGap: 0.06,
  /** Share of the duration spent snapping out to full tilt (the rest holds). */
  attackShare: 0.3,
  /** Spring-back time after the duration (damped swing through 0), s. */
  springSeconds: 0.26,
  /** Overshoot past rest, as a fraction of the tilt (negative lobe scale). */
  overshoot: 0.6,
  /** Largest possible overshoot fraction (the profile's bound; tests). */
  overshootMax: 0.11,
  /** Faint plastic click at the machine (synthesized). */
  click: {
    /** Peak gain of the noise tick and the body blip. */
    gain: 0.09,
    tickFreq: 2600,
    tickQ: 2.2,
    tickSeconds: 0.012,
    bodyFreq: 1250,
    bodyEndFreq: 800,
    bodySeconds: 0.03,
    /** The body blip's level relative to the tick. */
    bodyShare: 0.45,
  },
} as const;

// -- Positional sound (§7.2, Requirement 37.4-37.7) ---------------------------------
export const POSITIONAL_AUDIO = {
  /** The hero machine's speaker, behind the marquee (world meters). */
  heroSpeaker: [0, 1.6, 0.05] as readonly [number, number, number],
  /** PannerNode: HRTF, inverse distance. Play view (~1.07 m) ~ unity; wide (~3.2 m) ~ -6 dB. */
  refDistance: 1.1,
  rolloffFactor: 0.6,
  maxDistance: 30,
  /** Generated impulse response: length, s, decay to -60 dB at its end. */
  irSeconds: 2.8,
  /** IR onset fade-in, s (no click at t = 0). */
  irFadeIn: 0.004,
  /** One-pole low-pass on the IR: coefficient at the start and at the end (darker tail). */
  irLowpassStart: 0.55,
  irLowpassEnd: 0.12,
  /** Wet mix: wide (attract) view and play view, blended by playProgress. */
  wetWide: 0.35,
  wetPlay: 0.15,
  /** Creaks (design-brief §9) come from somewhere in the dark room (world meters). */
  creakPositions: [
    [-3.6, 3.2, -1.1],
    [3.8, 2.8, -0.9],
    [-4.5, 1.2, 2.5],
    [4.2, 3.6, 3.5],
    [0.6, 3.8, -1.1],
  ] as ReadonlyArray<readonly [number, number, number]>,
  /** The awake Night_Machine's static hiss at its screen (quiet, follows the static brightness). */
  hiss: {
    gain: 0.035,
    /** Band-pass center and Q (CRT static, under the 3.8 kHz master lowpass). */
    freq: 3000,
    q: 0.6,
    /** Level smoothing time constant, s. */
    smooth: 0.08,
    /** Fade on wake/sleep, s. */
    fade: 0.6,
  },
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
  // -- Title_Sway (polish brief 3 §1.1, Requirement 40): per-letter CSS transform loops.
  /** Largest translation amplitude per axis, px, and the smallest one drawn. */
  swayPx: 1.5,
  swayPxMin: 0.4,
  /** Largest rotation amplitude, degrees, and the smallest one drawn. */
  swayDeg: 0.6,
  swayDegMin: 0.15,
  /** One full sway loop (there and back), s. */
  swayPeriodMin: 3,
  swayPeriodMax: 6,
  /** Neighbouring letters' phase offsets differ by at least this much, s. */
  swayOffsetGap: 0.15,
  // -- Drips (polish brief 3 §1.3, Requirement 42; slowed and reshaped by
  // owner feedback, Requirement 56).
  /** Share of letters that drip (rounded to the nearest letter). */
  dripLetterShare: 0.8,
  /** Drip_Spots per dripping letter. */
  dripSpotsMin: 1,
  dripSpotsMax: 3,
  /** Fallback Drip_Spot positions (no Ink_Profile), % of the letter width, and the least spacing on one letter. */
  dripLeftMin: 15,
  dripLeftMax: 85,
  dripSpotGap: 10,
  /** First cycle's start stagger, s (from 0); dripFirstEarly spots start within dripFirstEarlyMax s. */
  dripFirstDelayMax: 10,
  dripFirstEarly: 3,
  dripFirstEarlyMax: 1,
  /** Rest between cycles at one spot, s. */
  dripRestMin: 3,
  dripRestMax: 8,
  /** Stream growth (a slow ooze), s. */
  dripGrowMin: 8,
  dripGrowMax: 16,
  /** Full-length hold before the bulb breaks or the stream retracts, s. */
  dripHoldMin: 1,
  dripHoldMax: 3,
  /** Stream length this cycle, as a share of the full drip length. */
  dripReachMin: 0.55,
  dripReachMax: 1,
  /** Chance the bulb breaks off, its fall distance (px) and fall time (s). */
  dripFallChance: 0.4,
  dripFallMinPx: 30,
  dripFallMaxPx: 80,
  dripFallSecondsMin: 1.5,
  dripFallSecondsMax: 2.5,
  /** Stream retract, s. */
  dripRetractMin: 4,
  dripRetractMax: 8,
  /** A stream starts this far above its column's lowest ink, em (the glyph covers its top). */
  dripTuckMin: 0.04,
  dripTuckMax: 0.1,
  /** Stream start below the letter box top when the Ink_Profile cannot be measured, em. */
  dripFallbackTopEm: 0.6,
  /** Drip_Bulb widest width / stream top width, and bulb height / bulb width. */
  dripBulbWidthRatio: 1.4,
  dripBulbAspect: 2.0,
  /**
   * Preferred Drip_Spot columns: within dripBottomBandEm of the letter's
   * lowest ink (its bottom edge, not an arm or crossbar), with both
   * neighbours' bottoms within dripFlatEm (a flat edge, not a steep notch).
   */
  dripBottomBandEm: 0.15,
  dripFlatEm: 0.03,
  /** Ink_Profile resolution: columns across one letter's advance width. */
  inkColumns: 32,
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

// -- High-score table and initials entry (§6, Requirement 36) ------------------------
//
// The pure table rules live in `src/game/hiscoreTable.ts`; these are the
// tunables shared by the sim (initials phase), the CRT entry screen and the
// taped note (`src/scene/hiscoreNote.ts`).
export const HISCORE = {
  /** Entries kept on the note. */
  maxEntries: 3,
  /** Seconds without input before the initials auto-confirm. */
  idleConfirmSeconds: 25,
  /**
   * Seconds after entering the initials phase during which input is ignored,
   * so a fire button held (or mashed) through the final hit does not confirm
   * "AAA" before the player sees the entry screen.
   */
  inputLockSeconds: 0.6,
  /** CRT entry screen: title (Creepster) max size and fit width, px on the 320x240 canvas. */
  entryTitleMaxPx: 30,
  entryTitleMaxWidth: 280,
  /** CRT entry screen colors. */
  entryTitleColor: "#ff3b2a",
  entryTextColor: "#ffe08a",
  entrySlotColor: "#8dffc0",
  entryDimColor: "#c8b8e0",
} as const;

export const HISCORE_NOTE = {
  /** Paper size, m (about 11 x 8 cm). */
  width: 0.11,
  height: 0.08,
  /** Plane subdivisions (16 x 12). */
  segX: 16,
  segY: 12,
  /**
   * Note center in bezel-local meters (x right, y up, z out of the bezel). The
   * screen hole ends at x = 0.235 and the bezel top is at y = 0.242, so the
   * tilted note sits in the right margin, hangs a little past the cabinet's
   * side molding, and never overlaps the screen.
   */
  centerX: 0.296,
  centerY: 0.19,
  /** Base offset off the bezel face, m (in front of the Screen_Halo at 1.5 mm). */
  offsetZ: 0.0028,
  /** Tilt, radians (8 degrees; counter-clockwise seen from the front). */
  tilt: 0.1396,
  /** Gentle cylindrical curl: peak bow off the bezel at the middle, m. */
  curl: 0.0016,
  /** The free lower-right corner lifts this far off the bezel, m. */
  cornerLift: 0.006,
  /** Crumple noise amplitude, m. */
  crumple: 0.0007,
  /** Paper look. */
  paperColor: "#e9e2cf",
  roughness: 0.9,
  /** Ballpoint ink (dark blue). */
  inkColor: "#1d2a6e",
  /** Tape strips: size (m), color, opacity, roughness. */
  tapeWidth: 0.028,
  tapeHeight: 0.011,
  tapeColor: "#e8d58a",
  tapeOpacity: 0.55,
  tapeRoughness: 0.4,
  /** Note texture size, px (aspect = width / height). */
  texW: 704,
  texH: 512,
  /** Handwriting font family (OFL Google Font, loaded with the others). */
  fontFamily: "Permanent Marker",
  /** Per-character jitter: rotation (rad) and baseline (px). */
  jitterRot: 0.08,
  jitterBaseline: 2.2,
  /** Screen bounce into the paper's emissive per unit of screen intensity (see hiscoreNote.setScreenGlow). */
  screenBounce: 0.07,
  /** Screen intensity above this adds no more bounce (keeps the paper from glowing white). */
  screenBounceMaxIntensity: 8,
  /** Handwritten reveal of a new entry, s, and the texture redraw rate during it, 1/s. */
  revealSeconds: 1.0,
  revealFps: 30,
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
