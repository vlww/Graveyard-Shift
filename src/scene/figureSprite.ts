/**
 * The figure between the machines: rendering (feature brief 2 §2,
 * Requirement 34.1, 34.7). The pure rules (visibility, stations, eye level)
 * live in `src/atmosphere/figure.ts`; this module only draws them.
 *
 * - A code-drawn silhouette (canvas, radial gradients only, no image files, no
 *   ctx.filter): ~1.95 m tall, very thin, arms a little too long hanging to the
 *   knees, a small slightly tilted head, soft blurry edges.
 * - One vertical plane (feet at its origin) that turns to the camera's YAW
 *   only, so it stays upright. MeshBasicMaterial, black, transparent, no depth
 *   write, fog on: it absorbs light (darkens what is behind it) and adds none.
 *   It casts and receives no shadows. renderOrder 2 draws it after the floor
 *   and the contact-shadow decals (renderOrder 1).
 * - The texture's RGB is black except a thin band on the silhouette's right
 *   edge; the material color is black unless `rim` > 0, so at station 2 the
 *   hero's screen light can faintly catch that edge (the hero stands to the
 *   figure's right in both views).
 * - Two tiny additive eye-glint sprites (very dim red), sized each frame by
 *   distance to at most FIGURE.eyeMaxPx screen pixels, shown only when
 *   `eyes` > 0 (station 2, the last frames of an appearance).
 *
 * Hidden (opacity ~0) the mesh and sprites are `visible = false`, so the
 * figure costs no draw calls in steady light. `update()` allocates nothing.
 */
import * as THREE from "three";

import { FIGURE } from "../atmosphere/config";

/** Texture resolution, pixels per meter. */
const PX_PER_M = 220;
/** Plane height, m (the figure is FIGURE.height; the rest is soft-edge margin). */
const PLANE_H = 2.04;
/** Soft edge: the gradient fades over this many meters beyond each blob's core. */
const SOFT = 0.018;
/** Rim band width on the right edge, m. */
const RIM_W = 0.025;
/** Head tilt, radians (positive leans the top of the head to the right). */
const HEAD_TILT = 0.2;
/** Head center and radii, m (top of the head at FIGURE.height). */
const HEAD = { x: 0.028, ry: 0.088, rx: 0.058 } as const;

/** Joint chains [x, y, r] (m; x from the plane center, y up from the feet). */
type Joint = readonly [x: number, y: number, r: number];
const CHAINS: ReadonlyArray<ReadonlyArray<Joint>> = [
  // Neck (leans slightly with the head).
  [[0.004, 1.62, 0.03], [0.014, 1.74, 0.022], [0.02, 1.78, 0.022]],
  // Torso: narrow sloping shoulders tapering to a very thin waist, then the hips.
  [[0, 1.57, 0.075], [0, 1.42, 0.07], [0, 1.2, 0.055], [0, 1.0, 0.06], [0, 0.9, 0.058]],
  // Sloping shoulders.
  [[-0.05, 1.6, 0.038], [-0.082, 1.578, 0.03], [-0.1, 1.55, 0.026]],
  [[0.05, 1.595, 0.038], [0.08, 1.573, 0.03], [0.098, 1.545, 0.026]],
  // Left arm (screen left): hangs to the knee, long thin fingers.
  [[-0.102, 1.54, 0.024], [-0.114, 1.1, 0.018], [-0.121, 0.66, 0.013], [-0.124, 0.56, 0.011], [-0.126, 0.46, 0.005]],
  // Right arm: a touch further from the body, slightly different hang.
  [[0.1, 1.53, 0.024], [0.115, 1.08, 0.018], [0.123, 0.64, 0.013], [0.126, 0.55, 0.011], [0.129, 0.45, 0.005]],
  // Legs.
  [[-0.036, 0.88, 0.036], [-0.044, 0.5, 0.026], [-0.05, 0.08, 0.02], [-0.056, 0.025, 0.019]],
  [[0.036, 0.88, 0.036], [0.042, 0.5, 0.026], [0.047, 0.08, 0.02], [0.052, 0.025, 0.019]],
];

/** A soft round blob: opaque core of radius r, fading to 0 over SOFT. Canvas units. */
function blob(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, soft: number): void {
  const outer = r + soft;
  const g = ctx.createRadialGradient(x, y, 0, x, y, outer);
  const core = Math.max(0, (r - soft * 0.3) / outer);
  g.addColorStop(0, "rgba(0,0,0,1)");
  g.addColorStop(core, "rgba(0,0,0,1)");
  g.addColorStop(Math.min(1, (r + soft * 0.35) / outer), "rgba(0,0,0,0.45)");
  g.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, outer, 0, Math.PI * 2);
  ctx.fill();
}

/** Draw the black-alpha silhouette onto `ctx` (w x h canvas, feet at the bottom). */
function drawSilhouette(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  const cx = w / 2;
  const toX = (x: number): number => cx + x * PX_PER_M;
  const toY = (y: number): number => h - y * PX_PER_M;
  const soft = SOFT * PX_PER_M;
  for (const chain of CHAINS) {
    for (let i = 0; i < chain.length - 1; i++) {
      const [x0, y0, r0] = chain[i]!;
      const [x1, y1, r1] = chain[i + 1]!;
      const len = Math.hypot(x1 - x0, y1 - y0);
      const step = Math.max(0.004, Math.min(r0, r1) * 0.35);
      const n = Math.max(1, Math.ceil(len / step));
      for (let k = 0; k <= n; k++) {
        const u = k / n;
        blob(ctx, toX(x0 + (x1 - x0) * u), toY(y0 + (y1 - y0) * u), (r0 + (r1 - r0) * u) * PX_PER_M, soft);
      }
    }
  }
  // Head: a small tilted ellipse (the gradient follows the context transform).
  ctx.save();
  ctx.translate(toX(HEAD.x), toY(FIGURE.height - HEAD.ry));
  ctx.rotate(HEAD_TILT);
  ctx.scale(HEAD.rx / HEAD.ry, 1);
  blob(ctx, 0, 0, HEAD.ry * PX_PER_M, soft * 1.1);
  ctx.restore();
}

export interface FigureCanvas {
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
}

/**
 * Build the silhouette texture canvas: alpha = the silhouette, RGB black
 * except a white band along its right edge (the rim mask).
 */
export function createFigureCanvas(): FigureCanvas {
  const width = Math.round(FIGURE.planeWidth * PX_PER_M);
  const height = Math.round(PLANE_H * PX_PER_M);
  const mk = (): [HTMLCanvasElement, CanvasRenderingContext2D | null] => {
    const c = document.createElement("canvas");
    c.width = width;
    c.height = height;
    return [c, c.getContext("2d")];
  };
  const [canvas, ctx] = mk();
  const [rimCanvas, rctx] = mk();
  if (ctx && rctx) {
    drawSilhouette(ctx, width, height);
    // Rim mask: the shape minus a copy shifted RIM_W to the left leaves only
    // a band along the shape's right edge.
    rctx.drawImage(canvas, 0, 0);
    rctx.globalCompositeOperation = "destination-out";
    rctx.drawImage(canvas, -Math.round(RIM_W * PX_PER_M), 0);
    rctx.globalCompositeOperation = "source-in";
    rctx.fillStyle = "#ffffff";
    rctx.fillRect(0, 0, width, height);
    // Paint the white band onto the black shape, keeping the shape's alpha.
    ctx.globalCompositeOperation = "source-atop";
    ctx.drawImage(rimCanvas, 0, 0);
    ctx.globalCompositeOperation = "source-over";
  }
  return { canvas, width, height };
}

/** A soft round dot for the eye glints (additive; color from the material). */
function createDotTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = 16;
  const ctx = c.getContext("2d");
  if (ctx) {
    const g = ctx.createRadialGradient(8, 8, 0, 8, 8, 8);
    g.addColorStop(0, "rgba(255,255,255,1)");
    g.addColorStop(0.35, "rgba(255,255,255,0.6)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 16, 16);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export interface FigureFrame {
  station: 0 | 1 | 2;
  /** Smoothed visibility, [0, 1]. */
  shown: number;
  /** Eye-glint level, [0, 1]. */
  eyes: number;
  /** Rim catch level, [0, 1] (0 = pure black). */
  rim: number;
  /** Rim tint (linear color). */
  rimColor: THREE.Color;
}

export interface FigureSprite {
  readonly group: THREE.Group;
  readonly mesh: THREE.Mesh;
  readonly material: THREE.MeshBasicMaterial;
  readonly eyes: readonly [THREE.Sprite, THREE.Sprite];
  /** Place, orient and fade the figure for this frame. `viewportH` in CSS px. */
  update(frame: Readonly<FigureFrame>, camera: THREE.PerspectiveCamera, viewportH: number): void;
}

/** Below this opacity the figure is not drawn at all. */
const HIDE_BELOW = 0.002;

export function createFigureSprite(): FigureSprite {
  const group = new THREE.Group();
  group.name = "Figure";

  const fc = createFigureCanvas();
  const tex = new THREE.CanvasTexture(fc.canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 1;
  const geom = new THREE.PlaneGeometry(fc.width / PX_PER_M, fc.height / PX_PER_M);
  geom.translate(0, fc.height / PX_PER_M / 2, 0);
  const material = new THREE.MeshBasicMaterial({
    color: 0x000000,
    map: tex,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    fog: true,
    toneMapped: true,
  });
  const mesh = new THREE.Mesh(geom, material);
  mesh.name = "FigureSilhouette";
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.renderOrder = 2;
  mesh.frustumCulled = true;
  group.add(mesh);
  group.visible = false;

  const dot = createDotTexture();
  const mkEye = (): THREE.Sprite => {
    const m = new THREE.SpriteMaterial({
      map: dot,
      color: FIGURE.eyeColor,
      blending: THREE.AdditiveBlending,
      transparent: true,
      depthWrite: false,
      fog: true,
    });
    const s = new THREE.Sprite(m);
    s.renderOrder = 3;
    s.visible = false;
    mesh.add(s);
    return s;
  };
  const eyes: [THREE.Sprite, THREE.Sprite] = [mkEye(), mkEye()];
  // Eye positions on the tilted head, in the plane's local frame, just in front.
  {
    const cy = FIGURE.height - HEAD.ry;
    const ct = Math.cos(HEAD_TILT);
    const st = Math.sin(HEAD_TILT);
    const ey = FIGURE.eyeY - cy;
    for (let i = 0; i < 2; i++) {
      const ex = (i === 0 ? -1 : 1) * FIGURE.eyeHalfSpacing;
      // Canvas rotate(+tilt) turns clockwise on screen (y down): x' = x c + y s, y' = -x s + y c in y-up terms.
      eyes[i]!.position.set(HEAD.x + ex * ct + ey * st, cy - ex * st + ey * ct, 0.01);
    }
  }

  const eyeWorld = new THREE.Vector3();
  const tan = { fov: -1, half: 0 };

  function update(frame: Readonly<FigureFrame>, camera: THREE.PerspectiveCamera, viewportH: number): void {
    const opacity = Math.min(1, Math.max(0, Number.isFinite(frame.shown) ? frame.shown : 0)) * FIGURE.maxOpacity;
    if (opacity < HIDE_BELOW) {
      if (group.visible) group.visible = false;
      return;
    }
    group.visible = true;
    const st = FIGURE.stations[frame.station] ?? FIGURE.stations[0]!;
    group.position.set(st.x, 0, st.z);
    // Yaw-only billboard: +Z of the plane turns toward the camera in the floor plane.
    const dx = camera.position.x - st.x;
    const dz = camera.position.z - st.z;
    group.rotation.set(0, Math.atan2(dx, dz), 0);
    material.opacity = opacity;
    const rim = Number.isFinite(frame.rim) ? Math.min(1, Math.max(0, frame.rim)) : 0;
    material.color.copy(frame.rimColor).multiplyScalar(rim);

    const e = Number.isFinite(frame.eyes) ? Math.min(1, Math.max(0, frame.eyes)) : 0;
    const showEyes = e > 0.01;
    if (!showEyes) {
      eyes[0].visible = eyes[1].visible = false;
      return;
    }
    if (tan.fov !== camera.fov) {
      tan.fov = camera.fov;
      tan.half = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
    }
    group.updateMatrixWorld();
    const h = viewportH > 1 ? viewportH : 800;
    for (let i = 0; i < 2; i++) {
      const s = eyes[i]!;
      s.getWorldPosition(eyeWorld);
      const dist = eyeWorld.distanceTo(camera.position);
      // World meters per screen pixel at this distance; the sprite's soft dot
      // spans FIGURE.eyeMaxPx pixels (its visible core is about half that).
      const size = (2 * dist * tan.half * FIGURE.eyeMaxPx) / h;
      s.scale.set(size, size, 1);
      const m = s.material as THREE.SpriteMaterial;
      m.color.setHex(FIGURE.eyeColor).multiplyScalar(FIGURE.eyeBrightness * e);
      m.opacity = 1;
      s.visible = true;
    }
  }

  return { group, mesh, material, eyes, update };
}
