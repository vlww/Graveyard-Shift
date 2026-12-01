import type { RgbLinear } from "../game/types";

/**
 * Screen-color sampler (design.md "Screen-color averaging", brief §5).
 *
 * Each frame the 320x240 game canvas is drawn down into a single reused 8x6
 * canvas, the 48 pixels are converted from sRGB to linear light, averaged, and
 * split into a hue (`color`, normalized so its largest channel is 1) and a
 * strength (`luminance`, Rec. 709 weights of the linear average, in [0, 1]).
 * The screen lights multiply the two together, so the CRT tints the room.
 */

export interface ScreenSample {
  color: RgbLinear;
  luminance: number;
}

export const SAMPLE_WIDTH = 8;
export const SAMPLE_HEIGHT = 6;

/** Below this largest-channel value the frame is treated as black. */
export const EPS = 1e-6;

/** 256-entry LUT of the exact sRGB EOTF for 8-bit channel values. */
const SRGB_LUT: Float32Array = (() => {
  const lut = new Float32Array(256);
  for (let i = 0; i < 256; i++) {
    const c = i / 255;
    lut[i] = c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  }
  return lut;
})();

/**
 * Convert an 8-bit sRGB channel value (0..255) to linear light (0..1).
 * Inputs are rounded and clamped to the LUT range, so NaN or out-of-range
 * values never escape.
 */
export function srgbToLinear(v: number): number {
  const i = v > 0 ? (v < 255 ? Math.round(v) : 255) : 0;
  return SRGB_LUT[i]!;
}

export function createScreenSample(): ScreenSample {
  return { color: { r: 1, g: 1, b: 1 }, luminance: 0 };
}

/**
 * Average RGBA pixels (alpha ignored) in linear space and write the result
 * into `out` (allocated only when omitted).
 *
 * Black frame: when the largest averaged channel is below EPS (or there are no
 * pixels) the hue is undefined, so `color` is set to neutral white (1, 1, 1)
 * with `luminance` 0. The light formula `I = (0.35 + luminance*5.5) * ...`
 * then still gives a dim, neutral base light instead of a black or NaN one.
 */
export function averageScreenColor(
  pixels: ArrayLike<number>,
  out: ScreenSample = createScreenSample(),
): ScreenSample {
  const n = pixels.length >> 2;
  let r = 0;
  let g = 0;
  let b = 0;
  for (let i = 0, o = 0; i < n; i++, o += 4) {
    r += srgbToLinear(pixels[o]!);
    g += srgbToLinear(pixels[o + 1]!);
    b += srgbToLinear(pixels[o + 2]!);
  }
  const c = out.color;
  if (n === 0) {
    c.r = 1;
    c.g = 1;
    c.b = 1;
    out.luminance = 0;
    return out;
  }
  r /= n;
  g /= n;
  b /= n;
  const m = Math.max(r, g, b);
  if (m < EPS) {
    c.r = 1;
    c.g = 1;
    c.b = 1;
  } else {
    c.r = r / m;
    c.g = g / m;
    c.b = b / m;
  }
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  out.luminance = lum > 0 ? (lum < 1 ? lum : 1) : 0;
  return out;
}

export interface ScreenSampler {
  /** Sample the source canvas. Returns the same object on every call. */
  sample(): ScreenSample;
}

/**
 * Create a sampler over the game canvas. One 8x6 canvas is created up front
 * (`willReadFrequently` keeps it CPU-side so readback is cheap).
 *
 * Allocation note: `getImageData` always returns a fresh 8x6 ImageData (192
 * bytes); the Canvas API has no way to read into an existing buffer. That is
 * the only per-frame allocation; the result object is reused.
 */
export function createScreenSampler(
  source: HTMLCanvasElement | CanvasRenderingContext2D,
): ScreenSampler {
  const src: CanvasImageSource =
    "canvas" in source ? source.canvas : source;
  const small = document.createElement("canvas");
  small.width = SAMPLE_WIDTH;
  small.height = SAMPLE_HEIGHT;
  const ctx = small.getContext("2d", { willReadFrequently: true });
  const result = createScreenSample();
  if (!ctx) {
    // No 2D context: keep returning the neutral black-frame sample.
    return { sample: () => result };
  }
  ctx.imageSmoothingEnabled = true;
  return {
    sample(): ScreenSample {
      ctx.drawImage(src, 0, 0, SAMPLE_WIDTH, SAMPLE_HEIGHT);
      const data = ctx.getImageData(0, 0, SAMPLE_WIDTH, SAMPLE_HEIGHT).data;
      return averageScreenColor(data, result);
    },
  };
}
