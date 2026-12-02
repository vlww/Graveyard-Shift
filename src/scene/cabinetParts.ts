/**
 * Pure constants and math for the arcade cabinet (brief §4).
 *
 * No DOM and no Three.js here, so the profile, the CRT bulge, the side-art UV
 * mapping, and the attract button pulse are unit-testable in Node. `cabinet.ts`
 * builds the meshes from these.
 *
 * Units are meters; +Y up; the hero machine stands at the origin facing +Z.
 */

/** Side profile (z, y), brief §4. Counter-clockwise when z is "x". */
export const SIDE_PROFILE: ReadonlyArray<readonly [number, number]> = [
  [-0.4, 0],
  [-0.4, 1.86],
  [0.23, 1.86],
  [0.23, 1.62],
  [0.09, 1.585],
  [0.205, 1.115],
  [0.37, 1.015],
  [0.37, 0.955],
  [0.205, 0.895],
  [0.205, 0],
];

export const PROFILE_Z_MIN = -0.4;
export const PROFILE_Z_MAX = 0.37;
export const PROFILE_HEIGHT = 1.86;

/** Side panel thickness (incl. bevel) and inner-face x. */
export const SIDE_THICKNESS = 0.03;
export const SIDE_INNER_X = 0.31;
export const SIDE_BEVEL = 0.003;

/** Interior width between the side panels. */
export const BODY_WIDTH = SIDE_INNER_X * 2;

export const LAMINATE = { color: 0x0c0a10, roughness: 0.42 } as const;
export const T_MOLDING = { color: 0xff6a1a, roughness: 0.32 } as const;

/** Requirement 27.14: hero marquee emissive 1.15 (was 1.9) so the title keeps crisp edges. */
export const MARQUEE = { width: 0.6, height: 0.206, y: 1.74, z: 0.2315, emissiveIntensity: 1.15 } as const;
/**
 * Glow baked into the marquee canvas (Requirement 27.15): one glow pass with
 * `shadowBlur = blur` canvas pixels (1024 x 352 canvas; was about 30) and the
 * glow color at opacity `alpha`, then one crisp fill with no shadow.
 */
export const MARQUEE_GLOW = { blur: 14, alpha: 0.55 } as const;

export const BEZEL = {
  position: [0, 1.35, 0.1475] as const,
  rotationX: -0.2393,
  width: 0.62,
  height: 0.484,
  roughness: 0.22,
} as const;

export const SCREEN = {
  width: 0.47,
  height: 0.355,
  cornerRadius: 0.02,
  segmentsX: 40,
  segmentsY: 30,
  bulge: 0.018,
  /** Screen plane sits this far behind the bezel plane. */
  depth: 0.04,
  /** Recessed tube depth behind the bezel hole. */
  tubeDepth: 0.07,
  /**
   * The hole (and screen/tube) sit this far above the bezel center, leaving a
   * slightly deeper bottom margin for the printed "ONE COIN ..." line as in
   * reference 02. Not specified by the brief; a small layout choice.
   */
  offsetY: 0.01,
} as const;

export const PANEL = {
  position: [0, 1.065, 0.2875] as const,
  rotationX: 0.545,
  width: 0.68,
  thickness: 0.025,
  depth: 0.193,
  joystickX: -0.17,
  buttonXs: [0, 0.07, 0.14] as const,
  /** Panel-local z of the joystick and button row (negative = toward the screen). */
  rowZ: -0.012,
  startButton: [0.25, -0.055] as const,
} as const;

/**
 * Control-panel button layout (Requirement 26). The hero uses `"fire-only"`
 * (joystick, one larger green FIRE button, 1P start); dead machines keep the
 * original `"three-button"` panel (purple, green, orange, 1P start).
 */
export type PanelLayout = "fire-only" | "three-button";

/** Fire-only layout: FIRE button x, cap radius, and ring radius (m). */
export const PANEL_FIRE_ONLY = { fireX: 0.07, capRadius: 0.022, ringRadius: 0.0265 } as const;

export type PanelButtonName = "purple" | "green" | "orange" | "start";

const PULSE_FIRE_ONLY: readonly PanelButtonName[] = ["green", "start"];
const PULSE_THREE_BUTTON: readonly PanelButtonName[] = ["purple", "green", "orange", "start"];

/** Attract-pulse order for a layout: two slots for fire-only, four otherwise. */
export function pulseOrderFor(layout: PanelLayout): readonly PanelButtonName[] {
  return layout === "fire-only" ? PULSE_FIRE_ONLY : PULSE_THREE_BUTTON;
}

/**
 * The amber "?" help button on the hero panel (feature brief 2 §4, design
 * conflict 2): right of and slightly behind the 1P start button, inboard of the
 * stripe art. Panel-local x / z (m), cap radius, and black bezel-ring radius.
 */
export const HELP_BUTTON = { x: 0.3, z: -0.078, radius: 0.014, ringRadius: 0.0172 } as const;

/**
 * Help-button press travel in [0, 1] at `t` seconds after a press: down over
 * the first `downShare` of `seconds`, then springs back to 0. 0 outside
 * [0, seconds) and for non-finite input.
 */
export function helpPressAmount(t: number, seconds: number, downShare: number): number {
  if (!Number.isFinite(t) || !(seconds > 0) || t < 0 || t >= seconds) return 0;
  const down = Math.min(Math.max(downShare, 1e-3), 0.999) * seconds;
  if (t < down) return t / down;
  const u = (t - down) / (seconds - down);
  return 1 - u * u;
}

/**
 * Help-button emissive intensity (before power): idle, raised on hover, and lit
 * with a slow sine pulse while help is open. Always finite and >= 0.
 */
export function helpEmissive(
  hover: boolean,
  open: boolean,
  time: number,
  c: { idleEmissive: number; hoverEmissive: number; openEmissive: number; openPulse: number; openPulseSeconds: number },
): number {
  if (open) {
    const t = Number.isFinite(time) ? time : 0;
    const p = c.openPulseSeconds > 0 ? Math.sin((t / c.openPulseSeconds) * Math.PI * 2) : 0;
    return Math.max(0, c.openEmissive + c.openPulse * p);
  }
  return hover ? c.hoverEmissive : c.idleEmissive;
}

export const JOYSTICK_MAX_TILT = 0.38;
export const FIRE_PRESS_DEPTH = 0.004;

export const BUTTON_COLORS = {
  purple: 0x8a3cff,
  green: 0x2bff9a,
  orange: 0xff7a1a,
  start: 0xf2f0ea,
} as const;

export const COIN_DOOR = {
  width: 0.2,
  height: 0.24,
  depth: 0.018,
  y: 0.62,
  /** Front face of the lower cabinet. */
  frontZ: 0.205,
  slotXs: [-0.045, 0.045] as const,
  slotY: 0.69,
} as const;

/**
 * CRT bulge at normalized screen coords u, v in [-1, 1] (0 at the center):
 * `bulge * (1 - u²)(1 - v²)`. Zero on the edges, `SCREEN.bulge` at the center,
 * never negative for inputs inside the screen.
 */
export function screenBulge(u: number, v: number, max: number = SCREEN.bulge): number {
  const cu = Math.min(1, Math.abs(u));
  const cv = Math.min(1, Math.abs(v));
  return max * (1 - cu * cu) * (1 - cv * cv);
}

/**
 * UV for a side-panel cap vertex in shape coords (z, y): the art covers the
 * whole profile bounding box (u = back -> front, v = floor -> top). Both panels
 * share this mapping, so the art is mirror-symmetric about the cabinet like a
 * real machine's (front-relative elements match on both sides).
 */
export function sideCapUV(z: number, y: number): [number, number] {
  return [(z - PROFILE_Z_MIN) / (PROFILE_Z_MAX - PROFILE_Z_MIN), y / PROFILE_HEIGHT];
}

/**
 * Attract-mode button pulse in [0, 1] for button `index` of `count`, lit in
 * sequence: each button gets a `step`-second slot and a smooth sin² bump.
 */
export function attractPulse(time: number, index: number, count: number, step = 0.32): number {
  if (!Number.isFinite(time) || count <= 0) return 0;
  const period = step * count;
  const t = ((time % period) + period) % period;
  const local = (t - index * step) / step;
  if (local < 0 || local >= 1) return 0;
  const s = Math.sin(local * Math.PI);
  return s * s;
}

/** Map a joystick input in [-1, 1] (+1 = right) to the pivot's z rotation. */
export function joystickTilt(input: number): number {
  const x = Number.isFinite(input) ? Math.max(-1, Math.min(1, input)) : 0;
  // Positive z rotation leans the top toward -X, so "right" is negative.
  return -x * JOYSTICK_MAX_TILT;
}
