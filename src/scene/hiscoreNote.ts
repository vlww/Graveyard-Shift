// The HiScore_Note (feature brief 2 §6, Requirement 36.5-36.7, 36.10): a
// crumpled paper note taped to the upper-right corner of the hero bezel. It IS
// the high-score table.
//
// - Geometry: an ~11 x 8 cm plane subdivided 16 x 12, displaced by the pure
//   `noteDisplacement` (gentle curl, the free lower-right corner lifted ~6 mm,
//   low-amplitude crumple), tilted 8°, in the bezel's right margin so it never
//   covers the screen. Two semi-transparent yellowed tape strips cross its top
//   corners.
// - Material: MeshStandardMaterial, roughness 0.9, so it is lit by the same
//   screen light and moonlight as the bezel. It casts no shadow and adds no
//   light.
// - Texture (code-drawn, original art): off-white #e9e2cf paper with faint
//   blue rules, a coffee ring, grime and creases; the table in dark-blue
//   ballpoint ink (Permanent Marker, OFL) with per-character jitter, one older
//   entry scribbled out and "HELP" scrawled faintly beside it, mirrored, as if
//   written from the other side of the paper.
// - Reveal: `reveal(table, rank)` redraws the note with the new entry written
//   in left to right over ~1 s. The paper and the other lines are painted once
//   into a base canvas; during the reveal the texture canvas is recomposed
//   (base + clip-rect of the inked line) at ~30 fps, not every frame.
//
// The texture waits for `fontsReady` before drawing any text (canvas bakes in
// the fallback face otherwise; design brief §13).
import * as THREE from "three";
import { HISCORE_NOTE as N } from "../atmosphere/config";
import type { HiEntry } from "../game/types";
import { charJitter, noteDisplacement, noteLine, revealProgress, stringSeed } from "./hiscoreNoteMath";

export interface HiscoreNote {
  /** Add to the hero's bezel group (bezel-local coordinates). */
  readonly group: THREE.Group;
  /** Redraw the whole table at once (no animation). */
  setTable(table: readonly HiEntry[]): void;
  /** Redraw with entry `rank` written in by hand over ~1 s. */
  reveal(table: readonly HiEntry[], rank: number): void;
  /**
   * Screen bounce: the smoothed screen-light color (linear, 0-1) and
   * intensity `I` (power and boot included), the same values the Screen_Halo
   * uses. The paper sits in front of the halo and beside, not in front of,
   * the screen lights, so without this it would read darker than the bezel
   * around it. Scaled by HISCORE_NOTE.screenBounce into the paper's emissive
   * (modulated by its own texture, so the ink stays dark). No new light.
   */
  setScreenGlow(color: { r: number; g: number; b: number }, intensity: number): void;
  /** Advance the reveal (wall-clock seconds). Allocation-free. */
  update(dt: number): void;
  /** True while a reveal is animating. */
  readonly revealing: boolean;
  dispose(): void;
}

export interface HiscoreNoteOptions {
  table: readonly HiEntry[];
  fontsReady: Promise<unknown>;
  maxAnisotropy?: number;
}

/** Older entry that fell off the table, now scribbled out (decor, never a real score). */
const SCRIBBLED_LINE = "4. JIM 04410";
const HEADING = "HI SCORES \u2014 DON'T TOUCH";

// Texture layout (px on the texW x texH canvas).
const MARGIN_X = 46;
const HEADING_X = 64;
const HEADING_Y = 92;
const HEADING_PX = 40;
const ROW_Y = [184, 276, 368] as const;
const ROW_PX = 64;
const SCRIBBLE_Y = 458;
const SCRIBBLE_PX = 46;
const RULE_Y0 = 100;
const RULE_STEP = 92;

function makeCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
}

function ctx2d(c: HTMLCanvasElement): CanvasRenderingContext2D {
  const g = c.getContext("2d");
  if (!g) throw new Error("2D canvas unavailable");
  return g;
}

/** Small deterministic PRNG for the paper art. */
function rng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}

/** Paper, rules, stains, grime and creases (no text). */
function paintPaper(g: CanvasRenderingContext2D, w: number, h: number): void {
  const r = rng(0x6e07e);
  g.fillStyle = N.paperColor;
  g.fillRect(0, 0, w, h);

  // Faint blue rules.
  g.strokeStyle = "rgba(70,110,190,0.32)";
  g.lineWidth = 2;
  for (let y = RULE_Y0; y < h - 10; y += RULE_STEP) {
    g.beginPath();
    g.moveTo(0, y + 0.5);
    g.lineTo(w, y + 0.5 + (r() - 0.5) * 2);
    g.stroke();
  }

  // Coffee ring: several thin, slightly offset arcs with a darker rim, plus a
  // faint fill inside, lower right, partly off the edge.
  {
    const cx = w * 0.8;
    const cy = h * 0.74;
    const rad = h * 0.27;
    g.save();
    const fill = g.createRadialGradient(cx, cy, rad * 0.2, cx, cy, rad);
    fill.addColorStop(0, "rgba(150,100,40,0.03)");
    fill.addColorStop(0.85, "rgba(140,90,35,0.07)");
    fill.addColorStop(1, "rgba(120,75,30,0)");
    g.fillStyle = fill;
    g.beginPath();
    g.arc(cx, cy, rad, 0, Math.PI * 2);
    g.fill();
    for (let i = 0; i < 7; i++) {
      g.strokeStyle = `rgba(${110 + i * 6},${68 + i * 4},${28},${0.1 + r() * 0.12})`;
      g.lineWidth = 1.5 + r() * 3.5;
      const a0 = r() * Math.PI * 2;
      g.beginPath();
      g.arc(cx + (r() - 0.5) * 6, cy + (r() - 0.5) * 6, rad * (0.96 + r() * 0.05), a0, a0 + Math.PI * (1.1 + r() * 0.8));
      g.stroke();
    }
    g.restore();
  }

  // Grime: soft dark blotches toward the edges, and a thumb smudge.
  for (let i = 0; i < 14; i++) {
    const edge = r() < 0.5;
    const x = edge ? (r() < 0.5 ? r() * w * 0.15 : w - r() * w * 0.15) : r() * w;
    const y = edge ? r() * h : r() < 0.5 ? r() * h * 0.14 : h - r() * h * 0.14;
    const rr = 20 + r() * 70;
    const gr = g.createRadialGradient(x, y, 0, x, y, rr);
    gr.addColorStop(0, `rgba(70,58,40,${0.05 + r() * 0.08})`);
    gr.addColorStop(1, "rgba(70,58,40,0)");
    g.fillStyle = gr;
    g.fillRect(x - rr, y - rr, rr * 2, rr * 2);
  }
  {
    const x = w * 0.14;
    const y = h * 0.86;
    g.save();
    g.translate(x, y);
    g.rotate(-0.5);
    g.strokeStyle = "rgba(60,50,40,0.07)";
    g.lineWidth = 2;
    for (let i = 0; i < 9; i++) {
      g.beginPath();
      g.ellipse(0, 0, 8 + i * 3.2, 12 + i * 4, 0, 0, Math.PI * 2);
      g.stroke();
    }
    g.restore();
  }

  // Creases from the crumple: pairs of faint light/dark lines.
  for (let i = 0; i < 6; i++) {
    const x0 = r() * w;
    const y0 = r() * h;
    const a = r() * Math.PI;
    const len = 120 + r() * 260;
    const dx = Math.cos(a) * len;
    const dy = Math.sin(a) * len;
    g.lineWidth = 1.5;
    g.strokeStyle = "rgba(255,255,250,0.22)";
    g.beginPath();
    g.moveTo(x0, y0);
    g.quadraticCurveTo(x0 + dx * 0.5 + (r() - 0.5) * 30, y0 + dy * 0.5 + (r() - 0.5) * 30, x0 + dx, y0 + dy);
    g.stroke();
    g.strokeStyle = "rgba(90,80,60,0.12)";
    g.beginPath();
    g.moveTo(x0 + 2, y0 + 2);
    g.quadraticCurveTo(x0 + dx * 0.5 + 2, y0 + dy * 0.5 + 2, x0 + dx + 2, y0 + dy + 2);
    g.stroke();
  }

  // Edge darkening and fine grain (once, at build).
  const vig = g.createRadialGradient(w / 2, h / 2, h * 0.35, w / 2, h / 2, w * 0.62);
  vig.addColorStop(0, "rgba(60,50,30,0)");
  vig.addColorStop(1, "rgba(60,50,30,0.2)");
  g.fillStyle = vig;
  g.fillRect(0, 0, w, h);
  const img = g.getImageData(0, 0, w, h);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (r() - 0.5) * 14;
    d[i] = Math.max(0, Math.min(255, d[i]! + n));
    d[i + 1] = Math.max(0, Math.min(255, d[i + 1]! + n));
    d[i + 2] = Math.max(0, Math.min(255, d[i + 2]! + n));
  }
  g.putImageData(img, 0, 0);
}

/**
 * Write `text` in ballpoint handwriting from `(x, y)` (alphabetic baseline)
 * with per-character rotation and baseline jitter. Returns the end x.
 */
function writeLine(g: CanvasRenderingContext2D, text: string, x: number, y: number, px: number, alpha = 1): number {
  const seed = stringSeed(text);
  g.save();
  g.font = `${px}px "${N.fontFamily}", cursive`;
  g.textBaseline = "alphabetic";
  g.textAlign = "left";
  g.fillStyle = N.inkColor;
  // Slightly uneven pressure: alpha varies a touch per character.
  let cx = x;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    const adv = g.measureText(ch).width;
    if (ch !== " ") {
      const j = charJitter(seed, i, N.jitterRot, N.jitterBaseline * (px / 44));
      g.globalAlpha = alpha * (0.82 + 0.18 * Math.abs(Math.sin(seed * 0.001 + i * 1.7)));
      g.save();
      g.translate(cx + adv / 2, y + j.dy);
      g.rotate(j.rot);
      g.fillText(ch, -adv / 2, 0);
      g.restore();
    }
    cx += adv * 0.96;
  }
  g.restore();
  return cx;
}

/** Dense back-and-forth ballpoint scribble over `[x0, x1]` around baseline `y`. */
function scribble(g: CanvasRenderingContext2D, x0: number, x1: number, y: number, hgt: number): void {
  const r = rng(0x5c1b);
  g.save();
  g.strokeStyle = N.inkColor;
  g.lineWidth = 3;
  g.lineJoin = "round";
  g.globalAlpha = 0.85;
  g.beginPath();
  g.moveTo(x0, y - hgt * 0.3);
  let x = x0;
  let up = true;
  while (x < x1) {
    x += 9 + r() * 9;
    g.lineTo(Math.min(x, x1), up ? y - hgt * (0.75 + r() * 0.25) : y + hgt * (0.05 + r() * 0.15));
    up = !up;
  }
  g.stroke();
  // Two hard strike-throughs on top.
  g.lineWidth = 4;
  for (let k = 0; k < 2; k++) {
    g.beginPath();
    g.moveTo(x0 - 6, y - hgt * (0.35 + k * 0.12));
    g.lineTo(x1 + 8, y - hgt * (0.45 + k * 0.1) + (r() - 0.5) * 6);
    g.stroke();
  }
  g.restore();
}

/** "HELP", faint and mirrored, as if written on the back of the paper from inside. */
function writeHelp(g: CanvasRenderingContext2D, x: number, y: number): void {
  g.save();
  g.translate(x, y);
  g.rotate(-0.12);
  g.scale(-1, 1);
  g.font = `40px "${N.fontFamily}", cursive`;
  g.textBaseline = "alphabetic";
  g.textAlign = "center";
  g.fillStyle = "#3a2a58";
  g.globalAlpha = 0.36;
  g.fillText("HELP", 0, 0);
  g.globalAlpha = 0.14;
  g.fillText("HELP", 1.5, 1.2);
  g.restore();
}

/** Build the displaced 16 x 12 paper geometry (centered, bezel-local units). */
function paperGeometry(): THREE.PlaneGeometry {
  const geo = new THREE.PlaneGeometry(N.width, N.height, N.segX, N.segY);
  const pos = geo.getAttribute("position") as THREE.BufferAttribute;
  const uv = geo.getAttribute("uv") as THREE.BufferAttribute;
  const shape = { curl: N.curl, cornerLift: N.cornerLift, crumple: N.crumple };
  for (let i = 0; i < pos.count; i++) {
    pos.setZ(i, noteDisplacement(uv.getX(i), uv.getY(i), shape));
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

function tapeTexture(): THREE.CanvasTexture {
  const w = 128;
  const h = 48;
  const c = makeCanvas(w, h);
  const g = ctx2d(c);
  const r = rng(0x7a9e);
  g.clearRect(0, 0, w, h);
  // Torn ends: jagged left/right edges.
  g.beginPath();
  g.moveTo(6, 0);
  g.lineTo(w - 6, 0);
  for (let y = 0; y <= h; y += 6) g.lineTo(w - 2 - r() * 7, y);
  g.lineTo(6, h);
  for (let y = h; y >= 0; y -= 6) g.lineTo(2 + r() * 7, y);
  g.closePath();
  g.fillStyle = N.tapeColor;
  g.fill();
  // Yellowed streaks and trapped dust.
  g.save();
  g.clip();
  for (let i = 0; i < 10; i++) {
    g.fillStyle = `rgba(150,110,40,${0.05 + r() * 0.1})`;
    g.fillRect(0, r() * h, w, 1 + r() * 3);
  }
  for (let i = 0; i < 18; i++) {
    g.fillStyle = `rgba(40,30,20,${0.15 + r() * 0.3})`;
    g.fillRect(r() * w, r() * h, 1.5, 1.5);
  }
  g.restore();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function createHiscoreNote(opts: HiscoreNoteOptions): HiscoreNote {
  const W = N.texW;
  const H = N.texH;
  /** Paper only (painted once). */
  const paper = makeCanvas(W, H);
  paintPaper(ctx2d(paper), W, H);
  /** Paper + every line except the one being revealed. */
  const base = makeCanvas(W, H);
  const baseCtx = ctx2d(base);
  /** The line being revealed, alone on transparent. */
  const ink = makeCanvas(W, H);
  const inkCtx = ctx2d(ink);
  /** What the material shows. */
  const out = makeCanvas(W, H);
  const outCtx = ctx2d(out);
  outCtx.drawImage(paper, 0, 0);

  const tex = new THREE.CanvasTexture(out);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.max(1, opts.maxAnisotropy ?? 1);

  const group = new THREE.Group();
  group.name = "HiscoreNote";
  group.position.set(N.centerX, N.centerY, N.offsetZ);
  group.rotation.z = N.tilt;

  const paperMat = new THREE.MeshStandardMaterial({
    map: tex,
    emissiveMap: tex,
    emissive: 0x000000,
    roughness: N.roughness,
    metalness: 0,
    side: THREE.DoubleSide,
  });
  const paperMesh = new THREE.Mesh(paperGeometry(), paperMat);
  paperMesh.name = "HiscoreNotePaper";
  // No shadow casting (Requirement 39.1). It does not receive shadow maps
  // either: the corner sits in the marquee/side-panel shadow, which would
  // black out half the table; the paper still takes the screen light,
  // moonlight and ambient like the bezel.
  paperMesh.castShadow = false;
  paperMesh.receiveShadow = false;
  group.add(paperMesh);

  // Two tape strips across the top corners, angled like quick hand-taping.
  const tapeTex = tapeTexture();
  const tapeMat = new THREE.MeshStandardMaterial({
    map: tapeTex,
    emissiveMap: tapeTex,
    emissive: 0x000000,
    color: 0xffffff,
    roughness: N.tapeRoughness,
    metalness: 0,
    transparent: true,
    opacity: N.tapeOpacity,
    depthWrite: false,
  });
  const tapeGeo = new THREE.PlaneGeometry(N.tapeWidth, N.tapeHeight);
  const tapes: THREE.Mesh[] = [];
  for (const side of [-1, 1] as const) {
    const t = new THREE.Mesh(tapeGeo, tapeMat);
    t.name = "HiscoreNoteTape";
    t.position.set(side * (N.width / 2 - 0.003), N.height / 2 - 0.0025, 0.0012);
    t.rotation.z = side * -0.62 + (side > 0 ? 0.08 : -0.05);
    t.castShadow = false;
    t.receiveShadow = false;
    t.renderOrder = 1;
    group.add(t);
    tapes.push(t);
  }

  let fonts = false;
  let table: HiEntry[] = opts.table.map((e) => ({ initials: e.initials, score: e.score }));
  let revealRank = -1;
  let revealT = 0;
  let revealing = false;
  let sinceDraw = 0;
  let lineStart = MARGIN_X;
  let lineEnd = MARGIN_X;

  /** Paint the base: paper + heading + entries (except `skip`) + the scribbled line. */
  function paintBase(skip: number): void {
    baseCtx.drawImage(paper, 0, 0);
    if (!fonts) return;
    const endH = writeLine(baseCtx, HEADING, HEADING_X, HEADING_Y, HEADING_PX);
    // A quick underline under the heading.
    baseCtx.save();
    baseCtx.strokeStyle = N.inkColor;
    baseCtx.globalAlpha = 0.8;
    baseCtx.lineWidth = 3;
    baseCtx.beginPath();
    baseCtx.moveTo(HEADING_X + 2, HEADING_Y + 12);
    baseCtx.quadraticCurveTo((HEADING_X + endH) / 2, HEADING_Y + 17, endH - 4, HEADING_Y + 9);
    baseCtx.stroke();
    baseCtx.restore();
    for (let i = 0; i < table.length && i < ROW_Y.length; i++) {
      if (i === skip) continue;
      writeLine(baseCtx, noteLine(i, table[i]!), MARGIN_X, ROW_Y[i]!, ROW_PX);
    }
    const x1 = writeLine(baseCtx, SCRIBBLED_LINE, MARGIN_X, SCRIBBLE_Y, SCRIBBLE_PX, 0.9);
    scribble(baseCtx, MARGIN_X - 4, x1, SCRIBBLE_Y, SCRIBBLE_PX);
    writeHelp(baseCtx, Math.min(W - 80, x1 + 90), SCRIBBLE_Y - 4);
  }

  function compose(progress: number): void {
    outCtx.drawImage(base, 0, 0);
    if (revealRank >= 0 && progress > 0) {
      const x = lineStart + (lineEnd - lineStart) * progress;
      const y = ROW_Y[revealRank]!;
      outCtx.save();
      outCtx.beginPath();
      outCtx.rect(0, y - ROW_PX * 1.2, x, ROW_PX * 1.8);
      outCtx.clip();
      outCtx.drawImage(ink, 0, 0);
      outCtx.restore();
    }
    tex.needsUpdate = true;
  }

  function setTable(t: readonly HiEntry[]): void {
    table = t.map((e) => ({ initials: e.initials, score: e.score }));
    revealing = false;
    revealRank = -1;
    paintBase(-1);
    compose(0);
  }

  function reveal(t: readonly HiEntry[], rank: number): void {
    table = t.map((e) => ({ initials: e.initials, score: e.score }));
    if (!fonts || !(rank >= 0 && rank < Math.min(table.length, ROW_Y.length))) {
      setTable(table);
      return;
    }
    revealRank = rank;
    paintBase(rank);
    inkCtx.clearRect(0, 0, W, H);
    lineStart = MARGIN_X - 4;
    lineEnd = writeLine(inkCtx, noteLine(rank, table[rank]!), MARGIN_X, ROW_Y[rank]!, ROW_PX) + 10;
    revealT = 0;
    sinceDraw = 0;
    revealing = true;
    compose(0);
  }

  function update(dt: number): void {
    if (!revealing) return;
    const step = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.1) : 0;
    revealT += step;
    sinceDraw += step;
    const done = revealT >= N.revealSeconds;
    if (!done && sinceDraw < 1 / N.revealFps) return;
    sinceDraw = 0;
    compose(revealProgress(revealT, N.revealSeconds));
    if (done) {
      // Settle: the full table in the base, no clip.
      revealing = false;
      revealRank = -1;
      paintBase(-1);
      compose(0);
    }
  }

  // Paper first; the text only once the handwriting font has resolved.
  compose(0);
  void opts.fontsReady.then(
    () => {
      fonts = true;
      if (!revealing) setTable(table);
    },
    () => {
      fonts = true;
      if (!revealing) setTable(table);
    },
  );

  function setScreenGlow(color: { r: number; g: number; b: number }, intensity: number): void {
    const k = Number.isFinite(intensity) && intensity > 0 ? Math.min(intensity, N.screenBounceMaxIntensity) * N.screenBounce : 0;
    const f = (v: number): number => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) * k : 0);
    paperMat.emissive.setRGB(f(color.r), f(color.g), f(color.b));
    tapeMat.emissive.setRGB(f(color.r), f(color.g), f(color.b));
  }

  return {
    group,
    setTable,
    setScreenGlow,
    reveal,
    update,
    get revealing() {
      return revealing;
    },
    dispose(): void {
      paperMesh.geometry.dispose();
      paperMat.dispose();
      tex.dispose();
      tapeGeo.dispose();
      tapeMat.dispose();
      tapeTex.dispose();
      for (const t of tapes) group.remove(t);
    },
  };
}
