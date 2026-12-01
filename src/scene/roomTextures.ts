/**
 * Pure helpers and constants for the room's procedural textures (brief §3).
 *
 * Nothing here touches the DOM or Three.js, so the pixel math (grain, the
 * albedo floor clamp, the cookie blur, the EXIT glyphs) is unit-testable.
 * `room.ts` paints canvases with these and wraps them in textures.
 */
// -- Palette (brief §3) ------------------------------------------------------
export const FLOOR_TILE_LIGHT = 0x4a4452;
export const FLOOR_TILE_DARK = 0x2a2630;
/** Grout lines between tiles. Kept at the albedo floor so it never reads black. */
export const FLOOR_GROUT = 0x21202a;
export const WALL_TOP = 0x221d2a;
export const WALL_BOTTOM = 0x2e2736;
/**
 * Brief §13: below about sRGB #20 the floor swallows screen light and
 * moonlight. Every floor texel is clamped to at least this value per channel.
 */
export const FLOOR_ALBEDO_MIN = 0x20;
/** Wall albedo floor: the brief's own wall color dips to 0x1d in green. */
export const WALL_ALBEDO_MIN = 0x14;
/** Per-channel sRGB bytes of a 0xRRGGBB color. */
export function rgbBytes(hex: number): [number, number, number] {
  return [(hex >> 16) & 0xff, (hex >> 8) & 0xff, hex & 0xff];
}
export function hexCss(hex: number): string {
  return `#${hex.toString(16).padStart(6, "0")}`;
}
// -- Seeded PRNG -------------------------------------------------------------
/** Mulberry32: small deterministic PRNG returning floats in [0, 1). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
// -- Pixel passes ------------------------------------------------------------
/**
 * Add monochrome grain of ±`amplitude` (byte units) to RGBA pixel data in
 * place, then clamp each RGB channel to [`min`, 255]. Alpha is untouched.
 */
export function applyGrainClamped(
  data: Uint8ClampedArray,
  rand: () => number,
  amplitude: number,
  min: number,
): void {
  for (let i = 0; i < data.length; i += 4) {
    const n = (rand() * 2 - 1) * amplitude;
    for (let c = 0; c < 3; c++) {
      const v = data[i + c]! + n;
      data[i + c] = v < min ? min : v > 255 ? 255 : v;
    }
  }
}
/**
 * Separable box blur of a single-channel `w`x`h` image, `passes` times with
 * the given `radius` (three passes approximate a Gaussian). Edges clamp.
 * Returns a new array.
 */
export function boxBlur(
  src: Float32Array,
  w: number,
  h: number,
  radius: number,
  passes: number,
): Float32Array {
  const a = Float32Array.from(src);
  const b = new Float32Array(a.length);
  const r = Math.max(0, Math.floor(radius));
  const norm = 1 / (2 * r + 1);
  for (let p = 0; p < passes; p++) {
    // Horizontal: a -> b
    for (let y = 0; y < h; y++) {
      const row = y * w;
      for (let x = 0; x < w; x++) {
        let s = 0;
        for (let k = -r; k <= r; k++) {
          const xx = x + k < 0 ? 0 : x + k >= w ? w - 1 : x + k;
          s += a[row + xx]!;
        }
        b[row + x] = s * norm;
      }
    }
    // Vertical: b -> a
    for (let x = 0; x < w; x++) {
      for (let y = 0; y < h; y++) {
        let s = 0;
        for (let k = -r; k <= r; k++) {
          const yy = y + k < 0 ? 0 : y + k >= h ? h - 1 : y + k;
          s += b[yy * w + x]!;
        }
        a[y * w + x] = s * norm;
      }
    }
  }
  return a;
}
/**
 * Window cookie mask: `cols` x `rows` panes separated by mullions, inside a
 * centered window that spans `extent` of the image. 1 = light, 0 = blocked.
 */
export function windowPaneMask(
  size: number,
  cols: number,
  rows: number,
  extent: number,
  mullion: number,
): Float32Array {
  const out = new Float32Array(size * size);
  const win = size * extent;
  const x0 = (size - win) / 2;
  const y0 = (size - win) / 2;
  const paneW = (win - mullion * (cols - 1)) / cols;
  const paneH = (win - mullion * (rows - 1)) / rows;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const lx = x + 0.5 - x0;
      const ly = y + 0.5 - y0;
      if (lx < 0 || ly < 0 || lx >= win || ly >= win) continue;
      const cx = lx % (paneW + mullion);
      const cy = ly % (paneH + mullion);
      if (cx < paneW && cy < paneH) out[y * size + x] = 1;
    }
  }
  return out;
}
// -- EXIT sign block glyphs (font-independent) -------------------------------
/** 5x7 block glyphs for the EXIT sign; '#' is lit. */
export const EXIT_GLYPHS: Readonly<Record<string, readonly string[]>> = {
  E: ["#####", "#....", "#....", "####.", "#....", "#....", "#####"],
  X: ["#...#", "#...#", ".#.#.", "..#..", ".#.#.", "#...#", "#...#"],
  I: ["#####", "..#..", "..#..", "..#..", "..#..", "..#..", "#####"],
  T: ["#####", "..#..", "..#..", "..#..", "..#..", "..#..", "..#.."],
};
