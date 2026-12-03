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
   * slightly deeper bottom margin, as in reference 02 (whose printed line under
   * the screen was removed by polish brief 3 §3.2). Not specified by the
   * brief; a small layout choice.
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
 * Control-panel button layout (Requirements 26, 47). The hero uses
 * `"fire-only"` (joystick, one larger green FIRE button, amber "?" help
 * button); dead machines keep the original `"three-button"` panel (purple,
 * green, orange, 1P start).
 */
export type PanelLayout = "fire-only" | "three-button";

/** Fire-only layout: FIRE button x (moved 3.5 cm left, Req 47.3), cap radius, and ring radius (m). */
export const PANEL_FIRE_ONLY = { fireX: 0.035, capRadius: 0.022, ringRadius: 0.0265 } as const;

export type PanelButtonName = "purple" | "green" | "orange" | "start";

const PULSE_FIRE_ONLY: readonly PanelButtonName[] = ["green"];
const PULSE_THREE_BUTTON: readonly PanelButtonName[] = ["purple", "green", "orange", "start"];

/** Attract-pulse order for a layout: FIRE alone on fire-only (Req 47.9), four slots otherwise. */
export function pulseOrderFor(layout: PanelLayout): readonly PanelButtonName[] {
  return layout === "fire-only" ? PULSE_FIRE_ONLY : PULSE_THREE_BUTTON;
}

/**
 * The amber "?" help button on the hero panel (Requirement 47.2): at the
 * former 1P start position. Panel-local x / z (m), cap radius, and black
 * bezel-ring radius.
 */
export const HELP_BUTTON = { x: 0.25, z: -0.055, radius: 0.014, ringRadius: 0.0172 } as const;

/** Panel art canvas size (px); the canvas spans the whole panel top. */
export const PANEL_TEX_W = 1024;
export const PANEL_TEX_H = Math.round((PANEL_TEX_W * PANEL.depth) / PANEL.width);

/**
 * Panel stripe art, in canvas u / v (u = (x + W/2) / W, v = (z + D/2) / D):
 * `count` strokes from u0 + i·du + frontU at the front edge (v = 1.04) to
 * u0 + i·du + frontU + lean at the back (v = −0.04), stroke width widthU·W.
 * `heroShiftU` moves the fire-only (hero) stripes left by the FIRE shift
 * (3.5 cm, Requirement 47.4); dead machines keep the unshifted stripes.
 */
export const PANEL_STRIPES = {
  count: 3,
  u0: 0.695,
  du: 0.035,
  lean: 0.098,
  frontU: -0.004,
  widthU: 0.017,
  vFront: 1.04,
  vBack: -0.04,
  heroShiftU: -0.035 / 0.68,
} as const;

/** Stripe `i` u at canvas v, for a layout. */
export function stripeUAt(i: number, v: number, layout: PanelLayout): number {
  const s = PANEL_STRIPES;
  const shift = layout === "fire-only" ? s.heroShiftU : 0;
  const t = (s.vFront - v) / (s.vFront - s.vBack);
  return s.u0 + i * s.du + shift + s.frontU + t * s.lean;
}

/** Stripe `i` centerline x (m) at panel-local z (m), for a layout. */
export function stripeXAt(i: number, z: number, layout: PanelLayout): number {
  const v = (z + PANEL.depth / 2) / PANEL.depth;
  return stripeUAt(i, v, layout) * PANEL.width - PANEL.width / 2;
}

/**
 * Printed panel labels (Press Start 2P, 1 em advance per glyph). Font sizes
 * are fractions of the panel canvas height; z is the label center (m).
 */
export const PANEL_LABELS = {
  fontFrac: 0.075,
  helpFontFrac: 0.062,
  moveZ: 0.05,
  fireZ: 0.057,
  /**
   * HELP's center sits this far in front of the help button's ring radius:
   * half the label's height (about 0.006 m) plus more than the 0.5 cm clear
   * gap of Requirement 47.6.
   */
  helpGap: 0.0125,
} as const;

/** Painted mint ring around the joystick: radius and stroke width (m). */
export const JOYSTICK_RING = { radius: 0.046, stroke: 3 * (PANEL.width / PANEL_TEX_W) } as const;

export type PanelShape =
  | { kind: "circle"; name: string; x: number; z: number; r: number }
  | { kind: "box"; name: string; x: number; z: number; hw: number; hz: number }
  | { kind: "band"; name: string; a: number; k: number; hw: number };

function labelBox(name: string, text: string, x: number, z: number, fontFrac: number): PanelShape {
  const px = Math.round(PANEL_TEX_H * fontFrac);
  const mx = PANEL.width / PANEL_TEX_W;
  const mz = PANEL.depth / PANEL_TEX_H;
  return { kind: "box", name, x, z, hw: (text.length * px * mx) / 2, hz: (px * mz) / 2 };
}

/** Every printed or raised element of the hero fire-only panel as a 2D shape (m). */
export function fireOnlyPanelShapes(): PanelShape[] {
  const shapes: PanelShape[] = [
    { kind: "circle", name: "joystickRing", x: PANEL.joystickX, z: PANEL.rowZ, r: JOYSTICK_RING.radius + JOYSTICK_RING.stroke / 2 },
    // Ring geometry base radius is ringRadius + 0.001 (cabinet.ts).
    { kind: "circle", name: "fireRing", x: PANEL_FIRE_ONLY.fireX, z: PANEL.rowZ, r: PANEL_FIRE_ONLY.ringRadius + 0.001 },
    { kind: "circle", name: "helpRing", x: HELP_BUTTON.x, z: HELP_BUTTON.z, r: HELP_BUTTON.ringRadius + 0.0008 },
    labelBox("moveLabel", "MOVE", PANEL.joystickX, PANEL_LABELS.moveZ, PANEL_LABELS.fontFrac),
    labelBox("fireLabel", "FIRE", PANEL_FIRE_ONLY.fireX, PANEL_LABELS.fireZ, PANEL_LABELS.fontFrac),
    labelBox("helpLabel", "HELP", HELP_BUTTON.x, helpLabelZ(), PANEL_LABELS.helpFontFrac),
  ];
  const hw = (PANEL_STRIPES.widthU * PANEL.width) / 2;
  for (let i = 0; i < PANEL_STRIPES.count; i++) {
    const a = stripeXAt(i, 0, "fire-only");
    shapes.push({ kind: "band", name: `stripe${i}`, a, k: stripeXAt(i, 1, "fire-only") - a, hw });
  }
  return shapes;
}

/** Panel-local z of the HELP label center: just in front of the help ring. */
export function helpLabelZ(): number {
  return HELP_BUTTON.z + HELP_BUTTON.ringRadius + PANEL_LABELS.helpGap;
}

/** Signed perpendicular distance of (x, z) from the band's centerline x = a + k z. */
function bandSd(b: { a: number; k: number }, x: number, z: number): number {
  return (x - b.a - b.k * z) / Math.hypot(1, b.k);
}

/** Clear distance between two shapes (m); negative when they overlap. */
export function shapeGap(p: PanelShape, q: PanelShape): number {
  if (p.kind === "band" && q.kind !== "band") return shapeGap(q, p);
  if (p.kind === "box" && q.kind === "circle") return shapeGap(q, p);
  if (p.kind === "circle" && q.kind === "circle") return Math.hypot(p.x - q.x, p.z - q.z) - p.r - q.r;
  if (p.kind === "circle" && q.kind === "box") {
    const cx = Math.max(q.x - q.hw, Math.min(q.x + q.hw, p.x));
    const cz = Math.max(q.z - q.hz, Math.min(q.z + q.hz, p.z));
    const inside = cx === p.x && cz === p.z;
    return inside ? -p.r : Math.hypot(p.x - cx, p.z - cz) - p.r;
  }
  if (p.kind === "box" && q.kind === "box") {
    const dx = Math.abs(p.x - q.x) - p.hw - q.hw;
    const dz = Math.abs(p.z - q.z) - p.hz - q.hz;
    if (dx > 0 || dz > 0) return Math.hypot(Math.max(dx, 0), Math.max(dz, 0));
    return Math.max(dx, dz);
  }
  if (p.kind === "circle" && q.kind === "band") return Math.abs(bandSd(q, p.x, p.z)) - p.r - q.hw;
  if (p.kind === "box" && q.kind === "band") {
    const sds = [
      bandSd(q, p.x - p.hw, p.z - p.hz),
      bandSd(q, p.x + p.hw, p.z - p.hz),
      bandSd(q, p.x - p.hw, p.z + p.hz),
      bandSd(q, p.x + p.hw, p.z + p.hz),
    ];
    const lo = Math.min(...sds);
    const hi = Math.max(...sds);
    if (lo < 0 && hi > 0) return -q.hw;
    return Math.min(Math.abs(lo), Math.abs(hi)) - q.hw;
  }
  // band-band: parallel strokes.
  const b1 = p as Extract<PanelShape, { kind: "band" }>;
  const b2 = q as Extract<PanelShape, { kind: "band" }>;
  return Math.abs(b1.a - b2.a) / Math.hypot(1, b1.k) - b1.hw - b2.hw;
}

/** Clear distance from a circle or box to the nearest panel edge (m). Bands run off the edges by design. */
export function edgeGap(p: PanelShape): number {
  if (p.kind === "band") return Number.POSITIVE_INFINITY;
  const ex = p.kind === "circle" ? p.r : p.hw;
  const ez = p.kind === "circle" ? p.r : p.hz;
  return Math.min(PANEL.width / 2 - (Math.abs(p.x) + ex), PANEL.depth / 2 - (Math.abs(p.z) + ez));
}

export interface PanelClearances {
  /** HELP label to the nearest stripe (m); Requirement 47.5 wants >= 0.01. */
  helpLabelToStripe: number;
  /** Smallest clear gap between any two panel elements (m); Requirement 47.6 wants >= 0.005. */
  minPairGap: number;
  /** Smallest gap from any ring or label to the panel edge (m); > 0 means inside. */
  minEdgeGap: number;
}

/** Clearances of the hero fire-only panel, from `fireOnlyPanelShapes`. */
export function panelClearances(_layout: "fire-only"): PanelClearances {
  const shapes = fireOnlyPanelShapes();
  const help = shapes.find((s) => s.name === "helpLabel")!;
  let helpLabelToStripe = Number.POSITIVE_INFINITY;
  let minPairGap = Number.POSITIVE_INFINITY;
  let minEdgeGap = Number.POSITIVE_INFINITY;
  for (let i = 0; i < shapes.length; i++) {
    const p = shapes[i]!;
    minEdgeGap = Math.min(minEdgeGap, edgeGap(p));
    if (p.kind === "band") helpLabelToStripe = Math.min(helpLabelToStripe, shapeGap(help, p));
    for (let j = i + 1; j < shapes.length; j++) minPairGap = Math.min(minPairGap, shapeGap(p, shapes[j]!));
  }
  return { helpLabelToStripe, minPairGap, minEdgeGap };
}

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

/**
 * Joystick wiggle on a click (polish brief 3 §4, Requirement 49.3): a damped
 * 9 Hz shake of at most 0.12 rad that is back at rest after 0.4 s.
 */
export const STICK_WIGGLE = { amplitude: 0.12, hz: 9, seconds: 0.4 } as const;
/** A click on the FIRE button presses it the full 4 mm and releases it over this time, s (Requirement 49.2). */
export const FIRE_CLICK_SECONDS = 0.12;

/**
 * Extra joystick tilt (rad) `t` seconds after a click:
 * `amplitude * sin(2π hz t) * (1 - t/seconds)^2`, and 0 for `t < 0`,
 * `t >= seconds`, or non-finite `t`.
 */
export function stickWiggle(t: number): number {
  const W = STICK_WIGGLE;
  if (!Number.isFinite(t) || t < 0 || t >= W.seconds) return 0;
  const k = 1 - t / W.seconds;
  return W.amplitude * Math.sin(2 * Math.PI * W.hz * t) * k * k;
}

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
