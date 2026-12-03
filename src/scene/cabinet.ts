/**
 * The arcade cabinet, built from code (brief §4; no model files).
 *
 * `buildCabinet()` makes the hero machine or an unpowered "dead" copy. Every
 * geometry and every material that does not change per machine is created once
 * and shared across instances; canvases are painted once per distinct art
 * (keyed by text + colors). Canvas text waits for `fontsReady`: each canvas is
 * painted without text first, then repainted with text (and `needsUpdate`)
 * when the fonts resolve, so nothing is baked in a fallback face.
 *
 * Layout (hero at the origin facing +Z, meters):
 * - side panels: the §4 profile extruded 3 cm, inner faces at x = ±0.31,
 *   caps = side art, extruded edges = orange T-molding;
 * - body: the profile (cut back behind the bezel) extruded 0.62 m between the
 *   panels in black laminate, so no gaps show from any angle; plus the front
 *   lip and underside panel of the control-panel nose;
 * - marquee, bezel group (bezel, recessed tube, bulged screen), control panel
 *   group (slab, art, joystick, buttons; 1P start on dead machines, amber "?"
 *   help button on the hero), coin door + kick plate.
 *
 * Later tasks drive the live parts through `setFrame()` (one call per frame,
 * allocation-free) or the raw handles: joystick tilt ±0.38 rad (task 14), the
 * green fire button pressing 4 mm and lighting, the attract pulse sequence,
 * the coin-slot flash (task 14.3), and power dimming of marquee, buttons and
 * coin slots (task 16.2). Screen lights (task 13) use `screenNormalWorld()` /
 * `screenCenterWorld()`, and own the hero marquee's emissive (flicker x power).
 *
 * Verified against three 0.187.0: ExtrudeGeometry puts caps in group 0 and
 * side walls (incl. bevel) in group 1, and accepts `UVGenerator`;
 * `Vector3.transformDirection` normalizes.
 */
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";

import { fitText, type TextMeasurer } from "../game/textfit";
import {
  BEZEL,
  BODY_WIDTH,
  BUTTON_COLORS,
  COIN_DOOR,
  FIRE_PRESS_DEPTH,
  HELP_BUTTON,
  JOYSTICK_RING,
  LAMINATE,
  MARQUEE,
  MARQUEE_GLOW,
  PANEL,
  PANEL_FIRE_ONLY,
  PANEL_LABELS,
  PANEL_STRIPES,
  PANEL_TEX_H,
  PANEL_TEX_W,
  SCREEN,
  SIDE_BEVEL,
  SIDE_INNER_X,
  SIDE_PROFILE,
  SIDE_THICKNESS,
  T_MOLDING,
  attractPulse,
  helpEmissive,
  helpLabelZ,
  joystickTilt,
  pulseOrderFor,
  screenBulge,
  sideCapUV,
  stripeUAt,
  type PanelLayout,
} from "./cabinetParts";
import { mulberry32 } from "./roomTextures";
import { HELP } from "../atmosphere/config";

// -- Public API --------------------------------------------------------------

export interface MarqueeColors {
  bgTop: string;
  bgBottom: string;
  tomb: string;
  titleTop: string;
  titleBottom: string;
  glow: string;
  sub: string;
}

export interface SideArtColors {
  dark: string;
  base: string;
  stripe: string;
  moon: string;
  ghost: string;
}

export interface CabinetOptions {
  variant: "hero" | "dead";
  /** Marquee title (default "GRAVEYARD SHIFT"). */
  marqueeText?: string;
  /** Marquee sub line (default "1 PLAYER", drawn between two stars). */
  marqueeSubText?: string;
  marqueeColors?: Partial<MarqueeColors>;
  sideArtColors?: Partial<SideArtColors>;
  /** Canvases repaint their text once this resolves (brief §1, §13). */
  fontsReady: Promise<unknown>;
  /** Hero only: the 320x240 game texture shown until the CRT shader (task 12). */
  screenTexture?: THREE.Texture;
  /** `renderer.capabilities.getMaxAnisotropy()`; capped at 8. */
  maxAnisotropy?: number;
  /**
   * Control-panel buttons (Requirement 26). Default: `"fire-only"` for the
   * hero (joystick, one FIRE button, 1P), `"three-button"` for dead machines.
   */
  panelLayout?: PanelLayout;
}

export interface ButtonRef {
  /** The cap mesh; it moves down when pressed. */
  mesh: THREE.Mesh;
  /** The black bezel ring around the cap (static). */
  ring: THREE.Mesh;
  material: THREE.MeshPhysicalMaterial;
  /** Cap rest height in panel-local y. */
  restY: number;
  /** Idle "lit from inside" emissive intensity (0 on dead machines). */
  baseEmissive: number;
}

export interface CoinSlots {
  /** Emissive face materials of the two "25¢" plates. */
  materials: THREE.MeshStandardMaterial[];
  /** Small red point light in front of the door (null on dead machines). */
  light: THREE.PointLight | null;
  baseEmissive: number;
  baseLight: number;
}

/** Per-frame drive values for `Cabinet.setFrame` (all optional-safe numbers). */
export interface CabinetFrame {
  /** Seconds, for the attract pulse. */
  time: number;
  /** Cabinet power in [0, 1] (brownouts dim buttons and coin slots; the hero
   * marquee is dimmed by ScreenLights, dead marquees here). */
  power: number;
  /** Attract mode: buttons pulse in sequence. */
  attract: boolean;
  /** Joystick input in [-1, 1], +1 = right. */
  joystick: number;
  /** Fire held: green button pressed 4 mm and lit. */
  firePressed: boolean;
  /** Coin-slot flash in [0, 1] (1 = just inserted). */
  coinFlash: number;
  /** Pointer is over the help button (glow rises). Hero only. */
  helpHover?: boolean;
  /** Help page is open (button lit, pulsing slowly). Hero only. */
  helpOpen?: boolean;
  /** Help-button press travel in [0, 1] (1 = pressed the full 3 mm). Hero only. */
  helpPress?: number;
  /**
   * Extra joystick tilt in rad from a click on the painted stick
   * (`stickWiggle`, Requirement 49.3), added after `joystick`. Default 0.
   */
  stickWiggle?: number;
  /**
   * FIRE press travel in [0, 1] from a click on the button (Requirement 49.2);
   * moves the cap down without lighting it. Default 0.
   */
  firePress?: number;
}

/** Raycast targets for the hero's painted controls (Requirement 49.1). */
export interface ControlTargets {
  /** Joystick ball, shaft, and base disc. */
  stick: THREE.Object3D[];
  /** FIRE cap and its bezel ring. */
  fire: THREE.Object3D[];
}

/** The amber "?" help button (hero fire-only panel only, Requirement 30.1). */
export interface HelpButtonRef {
  /** The cap mesh (side + "?" decal top); it moves down when pressed. */
  mesh: THREE.Mesh;
  /** Raycast targets: the cap and its black bezel ring. */
  hitTargets: THREE.Object3D[];
  /** Side material and "?" decal material (driven together). */
  material: THREE.MeshPhysicalMaterial;
  decalMaterial: THREE.MeshPhysicalMaterial;
  restY: number;
}

export interface Cabinet {
  variant: "hero" | "dead";
  group: THREE.Group;
  bezelGroup: THREE.Group;
  panelGroup: THREE.Group;
  screenMesh: THREE.Mesh;
  marqueeMaterial: THREE.MeshStandardMaterial;
  /** Marquee emissive intensity at full power (1.9 hero, 0 dead). */
  marqueeBaseEmissive: number;
  /** Pivot at the top of the joystick base; tilt = rotation.z. */
  joystick: THREE.Object3D;
  /** Panel layout this cabinet was built with. */
  panelLayout: PanelLayout;
  /**
   * `purple`, `orange`, and the 1P `start` exist only on `"three-button"`
   * panels (the hero's 1P button was removed, Requirement 47.1).
   */
  buttons: { green: ButtonRef; start?: ButtonRef; purple?: ButtonRef; orange?: ButtonRef };
  /** The green fire button (same ref as `buttons.green`). */
  fireButton: ButtonRef;
  /** The amber "?" help button; null on dead machines and three-button panels. */
  helpButton: HelpButtonRef | null;
  /** Click targets for the joystick and FIRE button; hero only (null on dead machines). */
  controlTargets: ControlTargets | null;
  coinSlots: CoinSlots;
  /** World-space screen normal from the bezel group's world matrix, normalized. */
  screenNormalWorld(target?: THREE.Vector3): THREE.Vector3;
  /** World-space point at the bulged center of the screen. */
  screenCenterWorld(target?: THREE.Vector3): THREE.Vector3;
  /** Tilt the joystick: input in [-1, 1], +1 = right (±0.38 rad). */
  setJoystick(input: number): void;
  /** Press (4 mm down) or release the green fire button. */
  setFirePressed(pressed: boolean): void;
  /** Drive every live part for one frame. Allocation-free. */
  setFrame(frame: CabinetFrame): void;
}

// -- Defaults ----------------------------------------------------------------

export const HERO_MARQUEE_COLORS: MarqueeColors = {
  bgTop: "#1c0a33",
  bgBottom: "#3a1764",
  tomb: "#6a2fc0",
  titleTop: "#ffe08a",
  titleBottom: "#ff5a12",
  glow: "#ff7a1a",
  sub: "#9effc9",
};

export const HERO_SIDE_ART: SideArtColors = {
  dark: "#07050c",
  base: "#2a0f46",
  stripe: "#ff6a1a",
  moon: "#e8ecff",
  ghost: "#d8fff0",
};

const TITLE_FONT = '"Creepster", fantasy';
const PIXEL_FONT = '"Press Start 2P", monospace';

const HERO_BUTTON_EMISSIVE = 0.22;
const FIRE_LIT_EMISSIVE = 2.4;
const PULSE_EMISSIVE = 1.4;
const COIN_SLOT_EMISSIVE = 1.6;
const COIN_SLOT_FLASH = 5;
// Short range so the red stays on the door and the cabinet front around it.
// Point lights cast no shadow here, so at 1.1 m the glow leaked through the
// control panel onto the joystick shaft and button skirts (~0.45 m away).
const COIN_LIGHT = { color: 0xff2a1a, intensity: 0.32, distance: 0.42, decay: 2 } as const;
const COIN_LIGHT_FLASH = 1.6;

// -- Canvas helpers ----------------------------------------------------------

type Painter = (ctx: CanvasRenderingContext2D, w: number, h: number, withText: boolean) => void;

const textureCache = new Map<string, THREE.CanvasTexture>();

/**
 * One CanvasTexture per key, painted without text now and repainted with text
 * after `fontsReady` resolves. Shared across machines with the same art.
 */
function canvasTexture(
  key: string,
  w: number,
  h: number,
  paint: Painter,
  fontsReady: Promise<unknown>,
  anisotropy: number,
  colorSpace: THREE.ColorSpace = THREE.SRGBColorSpace,
): THREE.CanvasTexture {
  const hit = textureCache.get(key);
  if (hit) return hit;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  // Painted twice (before and after fonts) with a grain readback each time;
  // a CPU-backed context avoids the GPU readback stall (and Chrome's warning).
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("2D canvas unavailable");
  paint(ctx, w, h, false);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = colorSpace;
  tex.anisotropy = anisotropy;
  textureCache.set(key, tex);
  void fontsReady.then(() => {
    paint(ctx, w, h, true);
    tex.needsUpdate = true;
  });
  return tex;
}

function addGrain(ctx: CanvasRenderingContext2D, w: number, h: number, seed: number, amp: number): void {
  const rand = mulberry32(seed);
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (rand() * 2 - 1) * amp;
    d[i] = d[i]! + n;
    d[i + 1] = d[i + 1]! + n;
    d[i + 2] = d[i + 2]! + n;
  }
  ctx.putImageData(img, 0, 0);
}

function roundRectPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function starPath(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number): void {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const rr = i % 2 === 0 ? r : r * 0.45;
    const x = cx + Math.cos(a) * rr;
    const y = cy + Math.sin(a) * rr;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

function ghostPath(ctx: CanvasRenderingContext2D, cx: number, cy: number, s: number): void {
  // Dome head, straight sides, wavy hem.
  ctx.beginPath();
  ctx.moveTo(cx - s, cy);
  ctx.arc(cx, cy, s, Math.PI, 0);
  ctx.lineTo(cx + s, cy + s * 1.3);
  const waves = 4;
  for (let i = 0; i < waves; i++) {
    const x0 = cx + s - (i * 2 * s) / waves;
    const x1 = x0 - (2 * s) / waves;
    ctx.quadraticCurveTo((x0 + x1) / 2, cy + s * (i % 2 === 0 ? 0.95 : 1.6), x1, cy + s * 1.3);
  }
  ctx.closePath();
}

function measurerFor(ctx: CanvasRenderingContext2D): TextMeasurer {
  return {
    setFont: (font) => {
      ctx.font = font;
    },
    measureWidth: (text) => ctx.measureText(text).width,
  };
}

// -- Painters ----------------------------------------------------------------

function sideArtPainter(c: SideArtColors): Painter {
  return (ctx, w, h) => {
    // u = back (left) -> front (right), v = floor (bottom) -> top.
    const g = ctx.createLinearGradient(0, 0, w, h);
    g.addColorStop(0, c.dark);
    g.addColorStop(0.45, c.dark);
    g.addColorStop(1, c.base);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    // Faint moon disc, upper area behind the screen.
    const mx = w * 0.42;
    const my = h * 0.2;
    const mr = w * 0.16;
    const mg = ctx.createRadialGradient(mx, my, mr * 0.2, mx, my, mr * 1.8);
    mg.addColorStop(0, c.moon);
    mg.addColorStop(0.5, c.moon);
    mg.addColorStop(0.56, "rgba(0,0,0,0)");
    ctx.globalAlpha = 0.07;
    ctx.fillStyle = mg;
    ctx.fillRect(0, 0, w, h);
    ctx.globalAlpha = 1;
    // Faint ghost silhouettes.
    ctx.fillStyle = c.ghost;
    const ghosts: ReadonlyArray<[number, number, number, number]> = [
      [0.26, 0.34, 0.07, 0.06],
      [0.55, 0.42, 0.05, 0.05],
      [0.36, 0.5, 0.04, 0.04],
    ];
    for (const [gx, gy, gs, a] of ghosts) {
      ctx.globalAlpha = a;
      ghostPath(ctx, gx * w, gy * h, gs * w);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    // Three diagonal orange stripes in the lower half, rising toward the front.
    ctx.strokeStyle = c.stripe;
    ctx.lineWidth = w * 0.035;
    ctx.lineCap = "butt";
    for (let i = 0; i < 3; i++) {
      const o = i * w * 0.075;
      ctx.beginPath();
      ctx.moveTo(-w * 0.1 + o, h * 0.98);
      ctx.lineTo(w * 0.95 + o, h * 0.56);
      ctx.stroke();
    }
    addGrain(ctx, w, h, 0x51de, 9);
  };
}

/** `#rrggbb` -> `rgba(r,g,b,alpha)`; other strings pass through unchanged. */
export function withAlpha(hex: string, alpha: number): string {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m) return hex;
  const n = parseInt(m[1]!, 16);
  const a = Number.isFinite(alpha) ? Math.min(Math.max(alpha, 0), 1) : 1;
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}
function marqueePainter(text: string, sub: string, c: MarqueeColors): Painter {
  return (ctx, w, h, withText) => {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, c.bgTop);
    g.addColorStop(1, c.bgBottom);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    // Jagged tombstone silhouettes along the bottom, leaving the center for
    // the "1 PLAYER" line.
    const rand = mulberry32(0x70b5);
    ctx.fillStyle = c.tomb;
    const base = h;
    for (let x = w * 0.04; x < w * 0.97; ) {
      const s = w * (0.022 + rand() * 0.016);
      const cx = x + s;
      if (Math.abs(cx - w / 2) > w * 0.17) {
        const th = h * (0.1 + rand() * 0.09);
        ctx.beginPath();
        if (rand() < 0.7) {
          ctx.moveTo(cx - s, base);
          ctx.lineTo(cx, base - th);
          ctx.lineTo(cx + s, base);
        } else {
          ctx.moveTo(cx - s * 0.7, base);
          ctx.lineTo(cx - s * 0.7, base - th * 0.7);
          ctx.arc(cx, base - th * 0.7, s * 0.7, Math.PI, 0);
          ctx.lineTo(cx + s * 0.7, base);
        }
        ctx.closePath();
        ctx.fill();
      }
      x += s * 2 + w * (0.03 + rand() * 0.04);
    }
    if (!withText) return;
    // Title: one line, auto-fitted to the width.
    const m = measurerFor(ctx);
    const size = fitText(m, text, w * 0.9, TITLE_FONT, Math.floor(h * 0.5));
    const ty = h * 0.42;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const tg = ctx.createLinearGradient(0, ty - size * 0.45, 0, ty + size * 0.45);
    tg.addColorStop(0, c.titleTop);
    tg.addColorStop(1, c.titleBottom);
    ctx.fillStyle = tg;
    // One restrained glow pass, then a crisp pass on top (Requirement 27.15).
    ctx.shadowColor = withAlpha(c.glow, MARQUEE_GLOW.alpha);
    ctx.shadowBlur = MARQUEE_GLOW.blur;
    ctx.fillText(text, w / 2, ty);
    ctx.shadowBlur = 0;
    ctx.shadowColor = "rgba(0,0,0,0)";
    ctx.fillText(text, w / 2, ty);
    // Sub line in Press Start 2P with drawn stars (the font has no ★ glyph).
    if (sub) {
      const px = Math.round(h * 0.065);
      ctx.font = `${px}px ${PIXEL_FONT}`;
      ctx.fillStyle = c.sub;
      const sy = h * 0.875;
      ctx.fillText(sub, w / 2, sy);
      const half = ctx.measureText(sub).width / 2 + px * 1.2;
      starPath(ctx, w / 2 - half, sy - px * 0.08, px * 0.6);
      ctx.fill();
      starPath(ctx, w / 2 + half, sy - px * 0.08, px * 0.6);
      ctx.fill();
    }
  };
}

/** Bezel canvas: pixels per meter on both axes. */
const BEZEL_TEX_W = 1024;
const BEZEL_TEX_H = Math.round((BEZEL_TEX_W * BEZEL.height) / BEZEL.width);

/** Bezel art: the orange and purple frame lines only (the slogan line was removed, Requirement 48). */
const bezelPainter: Painter = (ctx, w, h) => {
  ctx.fillStyle = "#08070b";
  ctx.fillRect(0, 0, w, h);
  const ppm = w / BEZEL.width;
  const hx = (BEZEL.width / 2 - SCREEN.width / 2) * ppm;
  const hy = (BEZEL.height / 2 - SCREEN.offsetY - SCREEN.height / 2) * ppm;
  const hw = SCREEN.width * ppm;
  const hh = SCREEN.height * ppm;
  // Inner orange frame, then outer blue-purple frame.
  ctx.strokeStyle = "#ff6a1a";
  ctx.lineWidth = 5;
  roundRectPath(ctx, hx - 16, hy - 16, hw + 32, hh + 32, 14);
  ctx.stroke();
  ctx.strokeStyle = "#4a3cff";
  ctx.lineWidth = 3;
  roundRectPath(ctx, hx - 30, hy - 30, hw + 60, hh + 60, 20);
  ctx.stroke();
};

const panelPainter = (layout: PanelLayout): Painter => (ctx, w, h, withText) => {
  // Canvas left = -X, canvas top = back edge (toward the screen).
  const g = ctx.createLinearGradient(0, 0, w, h);
  g.addColorStop(0, "#1b1030");
  g.addColorStop(1, "#130b24");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  const ux = (x: number): number => ((x + PANEL.width / 2) / PANEL.width) * w;
  const vz = (z: number): number => ((z + PANEL.depth / 2) / PANEL.depth) * h;
  // Orange stripes on the right, rising toward the back (shifted left with
  // FIRE on the hero, Requirement 47.4).
  const st = PANEL_STRIPES;
  ctx.strokeStyle = "#ff6a1a";
  ctx.lineWidth = w * st.widthU;
  for (let i = 0; i < st.count; i++) {
    ctx.beginPath();
    ctx.moveTo(stripeUAt(i, st.vFront, layout) * w, h * st.vFront);
    ctx.lineTo(stripeUAt(i, st.vBack, layout) * w, h * st.vBack);
    ctx.stroke();
  }
  // Mint ring around the joystick.
  ctx.strokeStyle = "rgba(158,255,201,0.55)";
  ctx.lineWidth = JOYSTICK_RING.stroke * (w / PANEL.width);
  ctx.beginPath();
  ctx.arc(ux(PANEL.joystickX), vz(PANEL.rowZ), JOYSTICK_RING.radius * (w / PANEL.width), 0, Math.PI * 2);
  ctx.stroke();
  addGrain(ctx, w, h, 0x9a7e, 5);
  if (!withText) return;
  const px = Math.round(h * PANEL_LABELS.fontFrac);
  ctx.font = `${px}px ${PIXEL_FONT}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#a77cff";
  // Labels sit just in front of the ring / button row (refs 02, 03).
  ctx.fillText("MOVE", ux(PANEL.joystickX), vz(PANEL_LABELS.moveZ));
  // Fire-only: FIRE under the single button; nothing where purple/orange were.
  const fireX = layout === "fire-only" ? PANEL_FIRE_ONLY.fireX : PANEL.buttonXs[1];
  ctx.fillText("FIRE", ux(fireX), vz(PANEL_LABELS.fireZ));
  if (layout === "fire-only") {
    // Printed "HELP" just in front of the amber "?" button (Requirement 47.5).
    ctx.font = `${Math.round(h * PANEL_LABELS.helpFontFrac)}px ${PIXEL_FONT}`;
    ctx.fillStyle = "#d8962a";
    ctx.fillText("HELP", ux(HELP_BUTTON.x), vz(helpLabelZ()));
  } else {
    // Dead machines keep their 1P start button and its label.
    ctx.fillStyle = "#8f63ff";
    ctx.fillText("1P", ux(0.2), vz(-0.075));
  }
};

/**
 * The help button's top decal: glossy amber with a black "?" drawn as paths
 * (no font, so it never bakes a fallback face). Canvas up = away from the
 * player once the cap is turned (see buildCabinet).
 */
const helpDecalPainter: Painter = (ctx, w, h) => {
  const g = ctx.createRadialGradient(w * 0.42, h * 0.38, w * 0.05, w * 0.5, h * 0.5, w * 0.55);
  g.addColorStop(0, "#ffd070");
  g.addColorStop(0.6, "#ffb020");
  g.addColorStop(1, "#d98a10");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = "#0a0806";
  ctx.fillStyle = "#0a0806";
  ctx.lineWidth = w * 0.11;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  const cx = w * 0.5;
  // Hook: an arc over the top, then down to the stem.
  ctx.beginPath();
  ctx.arc(cx, h * 0.36, w * 0.15, Math.PI * 1.08, Math.PI * 2.25);
  ctx.quadraticCurveTo(cx, h * 0.5, cx, h * 0.6);
  ctx.stroke();
  // Dot.
  ctx.beginPath();
  ctx.arc(cx, h * 0.77, w * 0.065, 0, Math.PI * 2);
  ctx.fill();
};

const coinPlatePainter: Painter = (ctx, w, h, withText) => {
  ctx.fillStyle = "#3a0604";
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = "#ff3a22";
  ctx.lineWidth = 4;
  ctx.strokeRect(4, 4, w - 8, h - 8);
  // Slot line.
  ctx.fillStyle = "#120101";
  ctx.fillRect(w * 0.44, h * 0.12, w * 0.12, h * 0.2);
  if (!withText) return;
  ctx.font = `${Math.round(h * 0.32)}px ${PIXEL_FONT}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#ff5a3a";
  ctx.fillText("25¢", w / 2, h * 0.64);
};

const brushedPainter: Painter = (ctx, w, h) => {
  ctx.fillStyle = "#5a5a62";
  ctx.fillRect(0, 0, w, h);
  const rand = mulberry32(0xb125);
  for (let i = 0; i < 900; i++) {
    const y = rand() * h;
    const l = 20 + rand() * 120;
    const v = Math.floor(60 + rand() * 70);
    ctx.fillStyle = `rgba(${v},${v},${v + 6},0.35)`;
    ctx.fillRect(rand() * w - 20, y, l, 1);
  }
};

// -- Shared geometry + materials ---------------------------------------------

interface Shared {
  sideGeom: THREE.ExtrudeGeometry;
  bodyGeom: THREE.ExtrudeGeometry;
  marqueeGeom: THREE.PlaneGeometry;
  bezelGeom: THREE.ShapeGeometry;
  tubeGeom: THREE.BoxGeometry;
  screenGeom: THREE.PlaneGeometry;
  slabGeom: THREE.BoxGeometry;
  panelArtGeom: THREE.PlaneGeometry;
  lipGeom: THREE.BoxGeometry;
  undersideGeom: THREE.BoxGeometry;
  stickBaseGeom: THREE.CylinderGeometry;
  stickShaftGeom: THREE.CylinderGeometry;
  stickBallGeom: THREE.SphereGeometry;
  buttonRingGeom: THREE.CylinderGeometry;
  buttonCapGeom: THREE.CylinderGeometry;
  fireRingGeom: THREE.CylinderGeometry;
  fireCapGeom: THREE.CylinderGeometry;
  startRingGeom: THREE.CylinderGeometry;
  startCapGeom: THREE.CylinderGeometry;
  helpRingGeom: THREE.CylinderGeometry;
  helpCapGeom: THREE.CylinderGeometry;
  doorGeom: RoundedBoxGeometry;
  plateGeom: THREE.BoxGeometry;
  returnGeom: THREE.BoxGeometry;
  returnHoleGeom: THREE.PlaneGeometry;
  kickGeom: THREE.BoxGeometry;
  laminate: THREE.MeshStandardMaterial;
  molding: THREE.MeshStandardMaterial;
  bezel: THREE.MeshStandardMaterial;
  tube: THREE.MeshStandardMaterial;
  /** Panel art per layout (one texture each, shared by every machine). */
  panelArt: Record<PanelLayout, THREE.MeshStandardMaterial>;
  blackPlastic: THREE.MeshStandardMaterial;
  chrome: THREE.MeshStandardMaterial;
  redBall: THREE.MeshPhysicalMaterial;
  metal: THREE.MeshStandardMaterial;
  darkMetal: THREE.MeshStandardMaterial;
  hole: THREE.MeshBasicMaterial;
  deadGlass: THREE.MeshPhysicalMaterial;
  /** Dead machines' coin plates: the plate art, unlit and darkened. */
  deadPlate: THREE.MeshStandardMaterial;
}

let shared: Shared | null = null;

function shapeFromProfile(points: ReadonlyArray<readonly [number, number]>): THREE.Shape {
  return new THREE.Shape(points.map(([z, y]) => new THREE.Vector2(z, y)));
}

/** Cap UVs cover the profile box; side walls are solid T-molding (no UVs needed). */
const sideUVGenerator = {
  generateTopUV(_g: THREE.ExtrudeGeometry, v: number[], a: number, b: number, c: number): THREE.Vector2[] {
    return [a, b, c].map((i) => new THREE.Vector2(...sideCapUV(v[i * 3]!, v[i * 3 + 1]!)));
  },
  generateSideWallUV(): THREE.Vector2[] {
    return [new THREE.Vector2(), new THREE.Vector2(), new THREE.Vector2(), new THREE.Vector2()];
  },
};

/** Body profile: the side profile, cut back 7.5 cm behind the bezel plane and
 * without the control-panel nose (closed by the slab, lip and underside). */
const BODY_PROFILE: ReadonlyArray<readonly [number, number]> = (() => {
  const back = SCREEN.tubeDepth + 0.005;
  const nz = Math.cos(BEZEL.rotationX); // bezel normal (z, y) = (cos, -sin) of rotX
  const ny = -Math.sin(BEZEL.rotationX);
  return [
    [-0.4, 0],
    [0.205, 0],
    [0.205, 1.115],
    [0.205 - back * nz, 1.115 - back * ny],
    [0.09 - back * nz, 1.585 - back * ny],
    [0.09, 1.585],
    [0.23, 1.62],
    [0.23, 1.86],
    [-0.4, 1.86],
  ];
})();

function getShared(): Shared {
  if (shared) return shared;

  // Side panel: depth runs along local +Z; rotateY(-π/2) maps local x -> world
  // z and local z -> world -x. Bevel offset -size keeps the outer outline on
  // the profile. Spans world x [-0.027, 0.003]; meshes are positioned.
  const sideGeom = new THREE.ExtrudeGeometry(shapeFromProfile(SIDE_PROFILE), {
    depth: SIDE_THICKNESS - 2 * SIDE_BEVEL,
    bevelEnabled: true,
    bevelThickness: SIDE_BEVEL,
    bevelSize: SIDE_BEVEL,
    bevelOffset: -SIDE_BEVEL,
    bevelSegments: 2,
    curveSegments: 1,
    UVGenerator: sideUVGenerator,
  });
  sideGeom.rotateY(-Math.PI / 2);

  const bodyGeom = new THREE.ExtrudeGeometry(shapeFromProfile(BODY_PROFILE), {
    depth: BODY_WIDTH,
    bevelEnabled: false,
    curveSegments: 1,
  });
  bodyGeom.rotateY(-Math.PI / 2); // x in [-0.62, 0]

  // Bezel: rectangle with a rounded-rect hole; UVs remapped to [0, 1].
  const bw = BEZEL.width / 2;
  const bh = BEZEL.height / 2;
  const bezelShape = new THREE.Shape();
  bezelShape.moveTo(-bw, -bh);
  bezelShape.lineTo(bw, -bh);
  bezelShape.lineTo(bw, bh);
  bezelShape.lineTo(-bw, bh);
  bezelShape.closePath();
  const sw = SCREEN.width / 2;
  const sh = SCREEN.height / 2;
  const r = SCREEN.cornerRadius;
  const oy = SCREEN.offsetY;
  const hole = new THREE.Path();
  hole.moveTo(-sw + r, -sh + oy);
  hole.lineTo(sw - r, -sh + oy);
  hole.quadraticCurveTo(sw, -sh + oy, sw, -sh + oy + r);
  hole.lineTo(sw, sh + oy - r);
  hole.quadraticCurveTo(sw, sh + oy, sw - r, sh + oy);
  hole.lineTo(-sw + r, sh + oy);
  hole.quadraticCurveTo(-sw, sh + oy, -sw, sh + oy - r);
  hole.lineTo(-sw, -sh + oy + r);
  hole.quadraticCurveTo(-sw, -sh + oy, -sw + r, -sh + oy);
  bezelShape.holes.push(hole);
  const bezelGeom = new THREE.ShapeGeometry(bezelShape, 6);
  {
    const pos = bezelGeom.getAttribute("position");
    const uv = bezelGeom.getAttribute("uv");
    for (let i = 0; i < pos.count; i++) {
      uv.setXY(i, (pos.getX(i) + bw) / BEZEL.width, (pos.getY(i) + bh) / BEZEL.height);
    }
    uv.needsUpdate = true;
  }

  // Screen: 40x30 plane bulged forward up to 1.8 cm.
  const screenGeom = new THREE.PlaneGeometry(SCREEN.width, SCREEN.height, SCREEN.segmentsX, SCREEN.segmentsY);
  {
    const pos = screenGeom.getAttribute("position");
    for (let i = 0; i < pos.count; i++) {
      pos.setZ(i, screenBulge(pos.getX(i) / sw, pos.getY(i) / sh));
    }
    pos.needsUpdate = true;
    screenGeom.computeVertexNormals();
  }

  const panelArtGeom = new THREE.PlaneGeometry(PANEL.width, PANEL.depth);
  panelArtGeom.rotateX(-Math.PI / 2); // faces +Y; canvas top -> back (-Z)

  const marqueeGeom = new THREE.PlaneGeometry(MARQUEE.width, MARQUEE.height);

  // Underside of the nose: (0.205, 0.895) -> (0.37, 0.955).
  const undLen = Math.hypot(0.165, 0.06);

  const kickGeom = new THREE.BoxGeometry(BODY_WIDTH, 0.11, 0.004);
  const returnHoleGeom = new THREE.PlaneGeometry(0.026, 0.016);

  const anisotropy = 4;
  const fontsNever = new Promise<never>(() => {});
  const brushed = canvasTexture("brushed", 256, 256, brushedPainter, fontsNever, anisotropy);

  shared = {
    sideGeom,
    bodyGeom,
    marqueeGeom,
    bezelGeom,
    tubeGeom: new THREE.BoxGeometry(SCREEN.width, SCREEN.height, SCREEN.tubeDepth),
    screenGeom,
    slabGeom: new THREE.BoxGeometry(PANEL.width, PANEL.thickness, PANEL.depth),
    panelArtGeom,
    lipGeom: new THREE.BoxGeometry(BODY_WIDTH, 0.06, 0.012),
    undersideGeom: new THREE.BoxGeometry(BODY_WIDTH, 0.008, undLen),
    stickBaseGeom: new THREE.CylinderGeometry(0.03, 0.032, 0.006, 32),
    stickShaftGeom: new THREE.CylinderGeometry(0.0042, 0.0048, 0.058, 12),
    // Sizes measured against refs 02/03 relative to the 7 cm button pitch:
    // cap ≈ 0.56 pitch across, ring ≈ 0.7 pitch, ball ≈ 0.62 pitch.
    stickBallGeom: new THREE.SphereGeometry(0.021, 24, 16),
    buttonRingGeom: new THREE.CylinderGeometry(0.0235, 0.0245, 0.008, 32),
    buttonCapGeom: new THREE.CylinderGeometry(0.0192, 0.0197, 0.012, 32),
    // Fire-only FIRE button: same profile ratios, cap radius 0.022 (Req 26.2).
    fireRingGeom: new THREE.CylinderGeometry(PANEL_FIRE_ONLY.ringRadius, PANEL_FIRE_ONLY.ringRadius + 0.001, 0.008, 40),
    fireCapGeom: new THREE.CylinderGeometry(PANEL_FIRE_ONLY.capRadius, PANEL_FIRE_ONLY.capRadius + 0.0005, 0.012, 40),
    startRingGeom: new THREE.CylinderGeometry(0.0135, 0.014, 0.006, 24),
    startCapGeom: new THREE.CylinderGeometry(0.0105, 0.011, 0.01, 24),
    // Help button (Requirement 30.1): groups 0 side, 1 top ("?" decal), 2 bottom.
    helpRingGeom: new THREE.CylinderGeometry(HELP_BUTTON.ringRadius, HELP_BUTTON.ringRadius + 0.0008, 0.007, 32),
    helpCapGeom: new THREE.CylinderGeometry(HELP_BUTTON.radius, HELP_BUTTON.radius + 0.0004, 0.011, 32),
    doorGeom: new RoundedBoxGeometry(COIN_DOOR.width, COIN_DOOR.height, COIN_DOOR.depth, 3, 0.008),
    plateGeom: new THREE.BoxGeometry(0.05, 0.032, 0.005),
    returnGeom: new THREE.BoxGeometry(0.04, 0.032, 0.01),
    returnHoleGeom,
    kickGeom,
    laminate: new THREE.MeshStandardMaterial({ color: LAMINATE.color, roughness: LAMINATE.roughness, metalness: 0 }),
    molding: new THREE.MeshStandardMaterial({ color: T_MOLDING.color, roughness: T_MOLDING.roughness, metalness: 0 }),
    bezel: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: BEZEL.roughness, metalness: 0 }),
    tube: new THREE.MeshStandardMaterial({ color: 0x030305, roughness: 0.9, side: THREE.BackSide }),
    panelArt: {
      "fire-only": new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.38, metalness: 0 }),
      "three-button": new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.38, metalness: 0 }),
    },
    blackPlastic: new THREE.MeshStandardMaterial({ color: 0x0a090c, roughness: 0.3, metalness: 0 }),
    chrome: new THREE.MeshStandardMaterial({ color: 0xd8d8e0, roughness: 0.2, metalness: 1 }),
    redBall: new THREE.MeshPhysicalMaterial({
      color: 0xd0101c,
      roughness: 0.22,
      clearcoat: 1,
      clearcoatRoughness: 0.08,
    }),
    metal: new THREE.MeshStandardMaterial({ color: 0x9a9aa4, map: brushed, roughness: 0.42, metalness: 0.65 }),
    darkMetal: new THREE.MeshStandardMaterial({ color: 0x3a3a42, map: brushed, roughness: 0.5, metalness: 0.6 }),
    hole: new THREE.MeshBasicMaterial({ color: 0x000000 }),
    deadGlass: new THREE.MeshPhysicalMaterial({
      color: 0x040506,
      roughness: 0.06,
      metalness: 0,
      clearcoat: 1,
      clearcoatRoughness: 0.04,
    }),
    deadPlate: new THREE.MeshStandardMaterial({ color: 0x5a5a5a, roughness: 0.45, metalness: 0 }),
  };
  return shared;
}

// -- Builder -----------------------------------------------------------------

function solid<T extends THREE.Object3D>(o: T, cast = true, receive = true): T {
  o.castShadow = cast;
  o.receiveShadow = receive;
  return o;
}

function buttonMaterial(color: number, emissiveIntensity: number): THREE.MeshPhysicalMaterial {
  return new THREE.MeshPhysicalMaterial({
    color,
    roughness: 0.24,
    clearcoat: 0.8,
    clearcoatRoughness: 0.1,
    emissive: color,
    emissiveIntensity,
  });
}

/** Dead machines never light their buttons: one shared unlit material per color. */
const deadButtonMaterials = new Map<number, THREE.MeshPhysicalMaterial>();
function deadButtonMaterial(color: number): THREE.MeshPhysicalMaterial {
  let m = deadButtonMaterials.get(color);
  if (!m) {
    m = buttonMaterial(color, 0);
    deadButtonMaterials.set(color, m);
  }
  return m;
}

function makeButton(
  s: Shared,
  parent: THREE.Object3D,
  x: number,
  z: number,
  color: number,
  baseEmissive: number,
  kind: "button" | "fire" | "start",
  dead: boolean,
): ButtonRef {
  const top = PANEL.thickness;
  const start = kind === "start";
  const ringGeom = start ? s.startRingGeom : kind === "fire" ? s.fireRingGeom : s.buttonRingGeom;
  const capGeom = start ? s.startCapGeom : kind === "fire" ? s.fireCapGeom : s.buttonCapGeom;
  const ringH = start ? 0.006 : 0.008;
  const capH = start ? 0.01 : 0.012;
  // Only the hero's buttons cast (they shadow under the screen SpotLight,
  // brief §5); dead machines' buttons are too small to show in the moon map.
  const ring = solid(new THREE.Mesh(ringGeom, s.blackPlastic), !dead);
  ring.position.set(x, top + ringH / 2, z);
  parent.add(ring);
  const material = dead ? deadButtonMaterial(color) : buttonMaterial(color, baseEmissive);
  const cap = solid(new THREE.Mesh(capGeom, material), !dead);
  const restY = top + capH / 2 + (start ? 0.001 : 0.002);
  cap.position.set(x, restY, z);
  parent.add(cap);
  return { mesh: cap, ring, material, restY, baseEmissive };
}

export function buildCabinet(opts: CabinetOptions): Cabinet {
  const s = getShared();
  const hero = opts.variant === "hero";
  const layout: PanelLayout = opts.panelLayout ?? (hero ? "fire-only" : "three-button");
  const aniso = Math.max(1, Math.min(8, opts.maxAnisotropy ?? 4));
  const fonts = opts.fontsReady;

  const group = new THREE.Group();
  group.name = hero ? "HeroCabinet" : "DeadCabinet";

  // -- Side panels
  const sideColors: SideArtColors = { ...HERO_SIDE_ART, ...opts.sideArtColors };
  const sideKey = `side:${JSON.stringify(sideColors)}`;
  const sideTex = canvasTexture(sideKey, 320, 768, sideArtPainter(sideColors), fonts, aniso);
  const sideMat = new THREE.MeshStandardMaterial({ map: sideTex, roughness: 0.5, metalness: 0 });
  const sideMats = [sideMat, s.molding];
  const right = solid(new THREE.Mesh(s.sideGeom, sideMats));
  right.name = "SidePanelR";
  right.position.x = SIDE_INNER_X + SIDE_THICKNESS - SIDE_BEVEL; // [0.31, 0.34]
  const left = solid(new THREE.Mesh(s.sideGeom, sideMats));
  left.name = "SidePanelL";
  left.position.x = -SIDE_INNER_X - SIDE_BEVEL; // [-0.34, -0.31]
  group.add(right, left);

  // -- Body
  const body = solid(new THREE.Mesh(s.bodyGeom, s.laminate));
  body.name = "Body";
  body.position.x = SIDE_INNER_X;
  group.add(body);

  // Control-panel nose: front lip (z = 0.37, y 0.955..1.015) and underside.
  const lip = solid(new THREE.Mesh(s.lipGeom, s.laminate));
  lip.name = "PanelFrontLip";
  lip.position.set(0, 0.985, 0.364);
  group.add(lip);
  // Hidden under the slab's own shadow: no shadow-pass draw.
  const underside = solid(new THREE.Mesh(s.undersideGeom, s.laminate), false);
  underside.name = "PanelUnderside";
  const undAngle = Math.atan2(0.06, 0.165);
  underside.rotation.x = -undAngle;
  // Center of the edge, nudged 4 mm inward (up/back) so the box sits inside.
  underside.position.set(0, 0.925 + 0.004 * Math.cos(undAngle), 0.2875 - 0.004 * Math.sin(undAngle));
  group.add(underside);

  // -- Marquee
  const mColors: MarqueeColors = { ...HERO_MARQUEE_COLORS, ...opts.marqueeColors };
  const mText = opts.marqueeText ?? "GRAVEYARD SHIFT";
  const mSub = opts.marqueeSubText ?? "1 PLAYER";
  const mKey = `marquee:${mText}:${mSub}:${JSON.stringify(mColors)}`;
  const mTex = canvasTexture(mKey, 1024, 352, marqueePainter(mText, mSub, mColors), fonts, aniso);
  const marqueeBaseEmissive = hero ? MARQUEE.emissiveIntensity : 0;
  const marqueeMaterial = new THREE.MeshStandardMaterial({
    map: mTex,
    emissive: 0xffffff,
    emissiveMap: mTex,
    emissiveIntensity: marqueeBaseEmissive,
    roughness: 0.35,
    metalness: 0,
  });
  const marquee = solid(new THREE.Mesh(s.marqueeGeom, marqueeMaterial), false, true);
  marquee.name = "Marquee";
  marquee.position.set(0, MARQUEE.y, MARQUEE.z);
  group.add(marquee);

  // -- Bezel + CRT
  const bezelGroup = new THREE.Group();
  bezelGroup.name = "BezelGroup";
  bezelGroup.position.set(...BEZEL.position);
  bezelGroup.rotation.x = BEZEL.rotationX;
  group.add(bezelGroup);
  if (!s.bezel.map) {
    // No text on the bezel any more, so it never needs the font repaint.
    s.bezel.map = canvasTexture("bezel", BEZEL_TEX_W, BEZEL_TEX_H, bezelPainter, new Promise<never>(() => {}), aniso);
  }
  const bezel = solid(new THREE.Mesh(s.bezelGeom, s.bezel));
  bezel.name = "Bezel";
  bezelGroup.add(bezel);
  const tube = new THREE.Mesh(s.tubeGeom, s.tube);
  tube.name = "ScreenTube";
  tube.position.set(0, SCREEN.offsetY, -SCREEN.tubeDepth / 2);
  tube.receiveShadow = true;
  bezelGroup.add(tube);
  // Dead screens get their own glass material (same shader program as the
  // shared template) so one dead screen can flicker on its own later.
  const screenMat: THREE.Material = hero
    ? new THREE.MeshBasicMaterial({
        map: opts.screenTexture ?? null,
        color: opts.screenTexture ? 0xffffff : 0x000000,
        toneMapped: false,
      })
    : s.deadGlass.clone();
  const screenMesh = new THREE.Mesh(s.screenGeom, screenMat);
  screenMesh.name = "Screen";
  screenMesh.position.set(0, SCREEN.offsetY, -SCREEN.depth);
  screenMesh.castShadow = false;
  screenMesh.receiveShadow = false;
  bezelGroup.add(screenMesh);

  // -- Control panel
  const panelGroup = new THREE.Group();
  panelGroup.name = "ControlPanel";
  panelGroup.position.set(...PANEL.position);
  panelGroup.rotation.x = PANEL.rotationX;
  group.add(panelGroup);
  const slab = solid(new THREE.Mesh(s.slabGeom, s.laminate));
  slab.name = "PanelSlab";
  slab.position.y = PANEL.thickness / 2; // sits on the profile edge
  panelGroup.add(slab);
  const panelArt = s.panelArt[layout];
  if (!panelArt.map) {
    panelArt.map = canvasTexture(`panel:${layout}`, PANEL_TEX_W, PANEL_TEX_H, panelPainter(layout), fonts, aniso);
  }
  const art = solid(new THREE.Mesh(s.panelArtGeom, panelArt), false, true);
  art.name = "PanelArt";
  art.position.y = PANEL.thickness + 0.0006;
  panelGroup.add(art);

  // Joystick: base disc, then a pivot at its top carrying shaft + ball.
  const stickBase = solid(new THREE.Mesh(s.stickBaseGeom, s.blackPlastic), false);
  stickBase.position.set(PANEL.joystickX, PANEL.thickness + 0.003, PANEL.rowZ);
  panelGroup.add(stickBase);
  const joystick = new THREE.Object3D();
  joystick.name = "JoystickPivot";
  joystick.position.set(PANEL.joystickX, PANEL.thickness + 0.006, PANEL.rowZ);
  panelGroup.add(joystick);
  const shaft = solid(new THREE.Mesh(s.stickShaftGeom, s.chrome), hero);
  shaft.position.y = 0.029;
  const ball = solid(new THREE.Mesh(s.stickBallGeom, s.redBall), hero);
  ball.position.y = 0.06 + 0.012;
  joystick.add(shaft, ball);

  const be = hero ? HERO_BUTTON_EMISSIVE : 0;
  const [bx0, bx1, bx2] = PANEL.buttonXs;
  const [sx, sz] = PANEL.startButton;
  const buttons: Cabinet["buttons"] =
    layout === "fire-only"
      ? {
          // No 1P start button: the help button takes its spot (Requirement 47.1).
          green: makeButton(s, panelGroup, PANEL_FIRE_ONLY.fireX, PANEL.rowZ, BUTTON_COLORS.green, be, "fire", !hero),
        }
      : {
          purple: makeButton(s, panelGroup, bx0, PANEL.rowZ, BUTTON_COLORS.purple, be, "button", !hero),
          green: makeButton(s, panelGroup, bx1, PANEL.rowZ, BUTTON_COLORS.green, be, "button", !hero),
          orange: makeButton(s, panelGroup, bx2, PANEL.rowZ, BUTTON_COLORS.orange, be, "button", !hero),
          start: makeButton(s, panelGroup, sx, sz, BUTTON_COLORS.start, be * 0.8, "start", !hero),
        };
  // Attract pulse: FIRE alone on fire-only panels, four slots otherwise.
  const pulseOrder: ButtonRef[] = [];
  for (const name of pulseOrderFor(layout)) {
    const b = buttons[name];
    if (b) pulseOrder.push(b);
  }

  // Amber "?" help button (Requirements 30.1, 47.2): hero fire-only panel only,
  // at the former 1P start position.
  let helpButton: HelpButtonRef | null = null;
  if (hero && layout === "fire-only") {
    const top = PANEL.thickness;
    // castShadow false: brief 2 adds no shadow casters (Requirement 39.1); a
    // 14 mm button's shadow is invisible from either camera anyway.
    const ring = solid(new THREE.Mesh(s.helpRingGeom, s.blackPlastic), false);
    ring.name = "HelpButtonRing";
    ring.position.set(HELP_BUTTON.x, top + 0.0035, HELP_BUTTON.z);
    panelGroup.add(ring);
    const material = buttonMaterial(HELP.color, HELP.idleEmissive);
    const decalTex = canvasTexture("helpDecal", 128, 128, helpDecalPainter, fonts, aniso);
    const decalMaterial = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      map: decalTex,
      roughness: 0.24,
      clearcoat: 0.8,
      clearcoatRoughness: 0.1,
      emissive: 0xffffff,
      emissiveMap: decalTex,
      emissiveIntensity: HELP.idleEmissive,
    });
    const cap = solid(new THREE.Mesh(s.helpCapGeom, [material, decalMaterial, material]), false);
    cap.name = "HelpButton";
    const restY = top + 0.0055 + 0.002;
    cap.position.set(HELP_BUTTON.x, restY, HELP_BUTTON.z);
    // The cylinder's top-cap UVs run u along +z and v along +x; a quarter turn
    // stands the "?" upright for a player looking toward the screen.
    cap.rotation.y = Math.PI / 2;
    panelGroup.add(cap);
    helpButton = { mesh: cap, hitTargets: [cap, ring], material, decalMaterial, restY };
  }

  // -- Coin door, slots, returns, kick plate
  const doorZ = COIN_DOOR.frontZ + COIN_DOOR.depth / 2;
  // Coin door parts stand < 3 cm proud of the front: their moon shadows are
  // invisible, so none of them draws into the shadow map.
  const door = solid(new THREE.Mesh(s.doorGeom, s.darkMetal), false);
  door.name = "CoinDoor";
  door.position.set(0, COIN_DOOR.y, doorZ);
  group.add(door);
  const plateTex = canvasTexture("coinplate", 128, 80, coinPlatePainter, fonts, aniso);
  const coinBase = hero ? COIN_SLOT_EMISSIVE : 0;
  const frontZ = COIN_DOOR.frontZ + COIN_DOOR.depth;
  const coinMaterials: THREE.MeshStandardMaterial[] = [];
  if (!hero && !s.deadPlate.map) s.deadPlate.map = plateTex;
  for (const x of COIN_DOOR.slotXs) {
    let plateMat: THREE.Material | THREE.Material[];
    if (hero) {
      const face = new THREE.MeshStandardMaterial({
        map: plateTex,
        emissive: 0xffffff,
        emissiveMap: plateTex,
        emissiveIntensity: coinBase,
        roughness: 0.4,
      });
      coinMaterials.push(face);
      // BoxGeometry face order: +x, -x, +y, -y, +z (front), -z.
      plateMat = [s.darkMetal, s.darkMetal, s.darkMetal, s.darkMetal, face, s.darkMetal];
    } else {
      // Dark, unlit slot: one shared material, so one draw call per plate.
      plateMat = s.deadPlate;
      coinMaterials.push(s.deadPlate);
    }
    const plate = solid(new THREE.Mesh(s.plateGeom, plateMat), false);
    plate.name = "CoinSlot";
    plate.position.set(x, COIN_DOOR.slotY, frontZ + 0.0025);
    group.add(plate);
    const ret = solid(new THREE.Mesh(s.returnGeom, s.metal), false);
    ret.name = "CoinReturn";
    ret.position.set(x, COIN_DOOR.y - 0.055, frontZ + 0.005);
    group.add(ret);
    const retHole = new THREE.Mesh(s.returnHoleGeom, s.hole);
    retHole.position.set(x, COIN_DOOR.y - 0.058, frontZ + 0.0102);
    group.add(retHole);
  }
  let coinLight: THREE.PointLight | null = null;
  if (hero) {
    coinLight = new THREE.PointLight(COIN_LIGHT.color, COIN_LIGHT.intensity, COIN_LIGHT.distance, COIN_LIGHT.decay);
    coinLight.name = "CoinSlotLight";
    coinLight.position.set(0, COIN_DOOR.slotY - 0.04, frontZ + 0.06);
    group.add(coinLight);
  }
  const kick = solid(new THREE.Mesh(s.kickGeom, s.metal), false);
  kick.name = "KickPlate";
  kick.position.set(0, 0.055, COIN_DOOR.frontZ + 0.002);
  group.add(kick);

  // -- Live handles
  const fireButton = buttons.green;
  const setJoystick = (input: number): void => {
    joystick.rotation.z = joystickTilt(input);
  };
  let firePressed = false;
  const setFirePressed = (pressed: boolean): void => {
    firePressed = pressed;
    fireButton.mesh.position.y = fireButton.restY - (pressed ? FIRE_PRESS_DEPTH : 0);
  };
  const controlTargets: ControlTargets | null = hero
    ? { stick: [ball, shaft, stickBase], fire: [fireButton.mesh, fireButton.ring] }
    : null;

  const screenNormalWorld = (target = new THREE.Vector3()): THREE.Vector3 => {
    bezelGroup.updateWorldMatrix(true, false);
    return target.set(0, 0, 1).transformDirection(bezelGroup.matrixWorld);
  };
  const screenCenterWorld = (target = new THREE.Vector3()): THREE.Vector3 => {
    bezelGroup.updateWorldMatrix(true, false);
    return target.set(0, SCREEN.offsetY, -SCREEN.depth + SCREEN.bulge).applyMatrix4(bezelGroup.matrixWorld);
  };

  const setFrame = (f: CabinetFrame): void => {
    const power = Number.isFinite(f.power) ? Math.max(0, Math.min(1, f.power)) : 1;
    setJoystick(f.joystick);
    setFirePressed(f.firePressed);
    // Click reactions on the painted controls (Requirement 49.2-49.3).
    const wiggle = f.stickWiggle;
    if (wiggle !== undefined && Number.isFinite(wiggle) && wiggle !== 0) joystick.rotation.z += wiggle;
    const fp = f.firePress;
    if (!firePressed && fp !== undefined && Number.isFinite(fp) && fp > 0) {
      fireButton.mesh.position.y = fireButton.restY - FIRE_PRESS_DEPTH * Math.min(1, fp);
    }
    // The hero marquee's emissive is owned by ScreenLights (screenLight.ts),
    // which applies flicker x power to the face and its light together.
    if (!hero) {
      marqueeMaterial.emissiveIntensity = marqueeBaseEmissive * power;
      return;
    }
    for (let i = 0; i < pulseOrder.length; i++) {
      const b = pulseOrder[i]!;
      let e = b.baseEmissive;
      if (f.attract) e += PULSE_EMISSIVE * attractPulse(f.time, i, pulseOrder.length);
      if (b === fireButton && firePressed) e = FIRE_LIT_EMISSIVE;
      b.material.emissiveIntensity = e * power;
    }
    if (helpButton) {
      const he = helpEmissive(f.helpHover === true, f.helpOpen === true, f.time, HELP) * power;
      helpButton.material.emissiveIntensity = he;
      helpButton.decalMaterial.emissiveIntensity = he;
      const press = Number.isFinite(f.helpPress) ? Math.max(0, Math.min(1, f.helpPress as number)) : 0;
      helpButton.mesh.position.y = helpButton.restY - HELP.pressDepth * press;
    }
    const flash = Number.isFinite(f.coinFlash) ? Math.max(0, Math.min(1, f.coinFlash)) : 0;
    const ce = (coinBase + COIN_SLOT_FLASH * flash) * power;
    for (const m of coinMaterials) m.emissiveIntensity = ce;
    if (coinLight) coinLight.intensity = (COIN_LIGHT.intensity + COIN_LIGHT_FLASH * flash) * power;
  };

  return {
    variant: opts.variant,
    panelLayout: layout,
    group,
    bezelGroup,
    panelGroup,
    screenMesh,
    marqueeMaterial,
    marqueeBaseEmissive,
    joystick,
    buttons,
    fireButton,
    helpButton,
    controlTargets,
    coinSlots: {
      materials: coinMaterials,
      light: coinLight,
      baseEmissive: coinBase,
      baseLight: hero ? COIN_LIGHT.intensity : 0,
    },
    screenNormalWorld,
    screenCenterWorld,
    setJoystick,
    setFirePressed,
    setFrame,
  };
}

/** Exposed for tests: the body fill profile (z, y). */
export const BODY_FILL_PROFILE = BODY_PROFILE;
