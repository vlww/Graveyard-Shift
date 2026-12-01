import * as THREE from "three";

// Ghost-face reflection texture for the CRT glass layer (brief §8, reference
// 02-play-night1-ghosts.png). Drawn ONCE with radial gradients only: a pale
// oval head in the upper left, faint shoulders below it, and soft dark eye and
// mouth holes cut out with destination-out. No canvas `filter: blur` (it does
// not render everywhere). The result is flattened onto black so the shader can
// add its rgb directly (transparent areas add nothing).
//
// The shader samples it at the UNWARPED vUv with strength uGhost, so canvas
// coordinates map straight to the glass face (canvas top = glass top).

/** Layout as fractions of the canvas (4:3). */
export const GHOST_FACE_LAYOUT = {
  /** Head centre. */
  cx: 0.3,
  cy: 0.33,
  /** Head radii as fractions of the canvas height (head ~42% of the height). */
  headRx: 0.165,
  headRy: 0.21,
  /** Peak head opacity. */
  headAlpha: 0.62,
  /** Shoulders: centre y, radii (fractions of height), opacity. */
  shoulderCy: 0.7,
  shoulderRx: 0.4,
  shoulderRy: 0.2,
  shoulderAlpha: 0.28,
  /** Eyes: horizontal offset from centre, vertical offset, radius (of height). */
  eyeDx: 0.065,
  eyeDy: -0.025,
  eyeR: 0.05,
  /** Mouth: vertical offset, radii (of height). */
  mouthDy: 0.11,
  mouthRx: 0.03,
  mouthRy: 0.045,
} as const;

/** Pale cool white with a slight blue-green tint (sRGB components). */
const PALE = "215, 236, 240";

/** Fill an elliptical soft spot with a radial gradient (via a scaled circle). */
function softEllipse(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  rx: number,
  ry: number,
  rgb: string,
  alpha: number,
  core: number,
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(rx / ry, 1);
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, ry);
  g.addColorStop(0, `rgba(${rgb}, ${alpha})`);
  g.addColorStop(core, `rgba(${rgb}, ${alpha * 0.8})`);
  g.addColorStop(1, `rgba(${rgb}, 0)`);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, ry, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/** Draw the ghost face into a fresh canvas of the given size. */
export function drawGhostFace(width = 256, height = 192): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;
  const L = GHOST_FACE_LAYOUT;
  const h = height;
  const cx = L.cx * width;
  const cy = L.cy * height;

  // Faint shoulders, then the head on top.
  softEllipse(ctx, cx, L.shoulderCy * h, L.shoulderRx * h, L.shoulderRy * h, PALE, L.shoulderAlpha, 0.3);
  softEllipse(ctx, cx, cy, L.headRx * h, L.headRy * h, PALE, L.headAlpha, 0.45);

  // Soft dark holes: eyes and mouth.
  ctx.globalCompositeOperation = "destination-out";
  softEllipse(ctx, cx - L.eyeDx * h, cy + L.eyeDy * h, L.eyeR * h * 0.85, L.eyeR * h, "0, 0, 0", 0.85, 0.4);
  softEllipse(ctx, cx + L.eyeDx * h, cy + L.eyeDy * h, L.eyeR * h * 0.85, L.eyeR * h, "0, 0, 0", 0.85, 0.4);
  softEllipse(ctx, cx, cy + L.mouthDy * h, L.mouthRx * h, L.mouthRy * h, "0, 0, 0", 0.8, 0.35);

  // Flatten onto black so rgb carries the (premultiplied) face.
  ctx.globalCompositeOperation = "destination-over";
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, width, height);
  ctx.globalCompositeOperation = "source-over";
  return canvas;
}

/** Static ghost-face CanvasTexture (sRGB, linear filtering, no mipmaps). */
export function createGhostFaceTexture(width = 256, height = 192): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(drawGhostFace(width, height));
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}
