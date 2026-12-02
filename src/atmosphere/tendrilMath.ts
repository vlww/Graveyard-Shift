// Wall and floor tendrils: the pure parts (feature brief 2 §1.2, Requirement 32).
//
// PURE: no DOM, no Three.js. The scene side (src/scene/tendrils.ts) injects the
// shader; this module decides the numbers the shader receives:
//
// - `tendrilReach`: reach in meters = displayCreep x maxReach (32.3).
// - `lightShyAttenuation`: how much of the tendril mask survives at a world
//   point under the screen spot (32.6). The GLSL in src/scene/tendrils.ts
//   mirrors this formula exactly.
// - `tendrilSeeds`: the seed list per surface (32.2), in surface coordinates
//   (wall: world x, y; floor: world x, z) with a reach weight.
import { TENDRIL_SHADER } from "./config";

export type TendrilSurface = "wall" | "floor";

/** One seed in surface coordinates: wall (x, y), floor (x, z); `weight` scales the reach. */
export interface TendrilSeed {
  u: number;
  v: number;
  weight: number;
}

/** A dead machine's floor position (world x, z). */
export interface MachineSpot {
  x: number;
  z: number;
}

function finiteOr(x: number, fallback: number): number {
  return Number.isFinite(x) ? x : fallback;
}

function clamp01(x: number): number {
  const v = finiteOr(x, 0);
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/** GLSL smoothstep; `e0 === e1` gives a step at e0. */
export function smoothstep(e0: number, e1: number, x: number): number {
  if (e1 === e0) return x < e0 ? 0 : 1;
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
}

/**
 * Tendril reach in meters: `clamp(displayCreep, 0, 1) x maxReach`. Non-finite
 * creep counts as 0; a non-finite or negative `maxReach` gives 0.
 */
export function tendrilReach(displayCreep: number, maxReach: number): number {
  const m = finiteOr(maxReach, 0);
  if (m <= 0) return 0;
  return clamp01(displayCreep) * m;
}

/** The screen spot as the light-shy rule sees it (world position + direction). */
export interface ShyLight {
  px: number;
  py: number;
  pz: number;
  /** Aim direction; need not be normalized (zero length falls back to straight down). */
  dx: number;
  dy: number;
  dz: number;
  /** Screen-light strength (ScreenLights.displayIntensity), >= 0. */
  intensity: number;
}

/**
 * Share of the tendril mask that survives at world point (x, y, z), in [0, 1].
 *
 *   L      = p - lightPos, d = max(|L|, 1e-3)
 *   cone   = smoothstep(cosOuter, cosInner, dot(L / d, normalize(dir)))
 *   level  = intensity x cone / (1 + (d / shyDistance)^2)
 *   shy    = smoothstep(shyLow, shyHigh, level)
 *   result = 1 - shy x (1 - lastLife)
 *
 * `lastLife` in [0, 1] (1 on the last life) lifts the rule so the darkness can
 * invade the bright pool. Every input is sanitized; the result is finite.
 */
export function lightShyAttenuation(
  x: number,
  y: number,
  z: number,
  light: ShyLight,
  lastLife: number,
  cfg: typeof TENDRIL_SHADER = TENDRIL_SHADER,
): number {
  const lx = finiteOr(x, 0) - finiteOr(light.px, 0);
  const ly = finiteOr(y, 0) - finiteOr(light.py, 0);
  const lz = finiteOr(z, 0) - finiteOr(light.pz, 0);
  const d = Math.max(Math.hypot(lx, ly, lz), 1e-3);
  let dx = finiteOr(light.dx, 0);
  let dy = finiteOr(light.dy, 0);
  let dz = finiteOr(light.dz, 0);
  const dl = Math.hypot(dx, dy, dz);
  if (!(dl > 1e-6) || !Number.isFinite(dl)) {
    dx = 0;
    dy = -1;
    dz = 0;
  } else {
    dx /= dl;
    dy /= dl;
    dz /= dl;
  }
  const cosA = (lx * dx + ly * dy + lz * dz) / d;
  const cone = smoothstep(cfg.shyCosOuter, cfg.shyCosInner, cosA);
  const inten = Math.max(0, finiteOr(light.intensity, 0));
  const r = d / cfg.shyDistance;
  const level = Math.min((inten * cone) / (1 + r * r), 1e6);
  const shy = smoothstep(cfg.shyLow, cfg.shyHigh, level);
  return clamp01(1 - shy * (1 - clamp01(lastLife)));
}

/**
 * The seed list for one surface (Requirement 32.2):
 * - wall: the far left / right wall ends near the floor, the two back corners
 *   (on the wall/floor junction), and one seed behind each dead machine;
 * - floor: the two back corners and one seed behind each dead machine.
 * Non-finite machine positions are skipped.
 */
export function tendrilSeeds(
  surface: TendrilSurface,
  deadMachines: ReadonlyArray<MachineSpot>,
  wallZ: number,
  cfg: typeof TENDRIL_SHADER = TENDRIL_SHADER,
): TendrilSeed[] {
  const out: TendrilSeed[] = [];
  const wz = finiteOr(wallZ, 0);
  const machines = deadMachines.filter((m) => Number.isFinite(m.x) && Number.isFinite(m.z));
  if (surface === "wall") {
    out.push({ u: -cfg.wallEndX, v: cfg.wallEndY, weight: cfg.wallEndWeight });
    out.push({ u: cfg.wallEndX, v: cfg.wallEndY, weight: cfg.wallEndWeight });
    out.push({ u: -cfg.cornerX, v: 0, weight: cfg.cornerWeight });
    out.push({ u: cfg.cornerX, v: 0, weight: cfg.cornerWeight });
    for (const m of machines) out.push({ u: m.x, v: cfg.deadWallY, weight: cfg.deadWallWeight });
  } else {
    out.push({ u: -cfg.cornerX, v: wz, weight: cfg.cornerWeight });
    out.push({ u: cfg.cornerX, v: wz, weight: cfg.cornerWeight });
    for (const m of machines) {
      // Stay between the machine's back and the wall.
      const v = Math.max(wz, m.z + cfg.deadFloorDz);
      out.push({ u: m.x, v, weight: cfg.deadFloorWeight });
    }
  }
  return out;
}

/**
 * Reach weight of the last-life hero floor seed: `heroFloorWeight x
 * clamp(lastLife, 0, 1)` (0 until the last life). Non-finite input gives 0.
 */
export function heroSeedWeight(lastLife: number, cfg: typeof TENDRIL_SHADER = TENDRIL_SHADER): number {
  return clamp01(lastLife) * cfg.heroFloorWeight;
}
