/**
 * Wall and floor tendrils (feature brief 2 §1.2, Requirement 32).
 *
 * A tendril layer injected with `onBeforeCompile` into the room's EXISTING
 * wall, baseboard and floor `MeshStandardMaterial`s, so they keep receiving
 * the screen light, the moonlight and the shadows unchanged. No new material,
 * mesh, light or shadow caster is added; the change is shader-only.
 *
 * Shape (world space, no UVs, so nothing tiles): each fragment's surface
 * coordinate q (wall/baseboard: world x, y; floor: world x, z) is domain-warped
 * by a 3-octave value-noise fbm, then a growth field
 * `g = max_i(1 - |q_w - seed_i| / (reach x weight_i))` says how deep inside the
 * reach of its nearest seed the point is (1 at a seed, 0 at the front). Veins
 * are ridged noise: the zero set of a 3-octave simplex fbm n, i.e. where
 * `(1 - |n|)^k` is high, thresholded as `|n| < width(g)`. The width shrinks
 * toward the front so strands taper, and a noisy front breaks the tips up.
 * Finer capillary veins grow only next to the trunks, so strands branch
 * instead of forming blobs.
 *
 * Look: inside the mask the albedo goes to near-black #030205, the deep cores
 * of the thickest strands tint slightly toward #1a0306, and roughness drops
 * toward 0.25 (wet glints of the screen light and moonlight).
 *
 * Light-shy: the mask is multiplied by `lightShyAttenuation` (mirrored from
 * src/atmosphere/tendrilMath.ts), which clears the bright screen-spot pool in
 * front of the hero until the last life (`uTendrilLastLife`).
 *
 * Cost: when the reach is ~0 (`uTendrilReach < minReach`, a uniform branch)
 * the layer is skipped and the materials render exactly as before. Otherwise a
 * cheap seed-distance pre-pass skips the noise for fragments beyond every
 * seed's reach. Inside: 6 value-noise taps (warp) + 5 simplex taps (veins).
 * Anti-aliasing uses screen-space derivatives of q taken in uniform control
 * flow (before any non-uniform branch). Every output is clamped (design-brief
 * §13: no NaN into the bloom).
 *
 * Verified against three 0.187.0 (src/renderers/shaders/ShaderLib/
 * meshphysical.glsl.js, used by MeshStandardMaterial): the fragment shader
 * includes `<common>`, `<map_fragment>` (diffuseColor is final after it,
 * before `<color_fragment>`), and `<roughnessmap_fragment>` (declares
 * `roughnessFactor`); the vertex shader includes `<common>` and
 * `<worldpos_vertex>` (whose `worldPosition` only exists for some defines, so
 * the layer computes its own world position from `transformed`).
 *
 * `update()` writes uniform values only (no allocation).
 */
import * as THREE from "three";

import { TENDRIL_REACH, TENDRIL_SHADER } from "../atmosphere/config";
import { heroSeedWeight, tendrilReach, tendrilSeeds, type MachineSpot, type TendrilSurface } from "../atmosphere/tendrilMath";
import { WALL_Z, type Room } from "./room";

export interface Tendrils {
  /**
   * Set the screen spot used by the light-shy rule (world position and aim
   * direction). The spot is static, so call this once.
   */
  setScreenLight(position: THREE.Vector3, direction: THREE.Vector3): void;
  /**
   * Per frame: Display_Creep (0-1), time (s), screen-light strength
   * (ScreenLights.displayIntensity) and the last-life factor (0-1).
   */
  update(displayCreep: number, time: number, screenIntensity: number, lastLife: number): void;
  /** Current reaches in meters (for checks). */
  readonly wallReach: number;
  readonly floorReach: number;
}

/** sRGB hex -> linear working-space color. */
function linear(hex: number): THREE.Color {
  return new THREE.Color(hex);
}

function finite01(v: number): number {
  return Number.isFinite(v) ? (v < 0 ? 0 : v > 1 ? 1 : v) : 0;
}

const C = TENDRIL_SHADER;
const f = (x: number): string => {
  const s = String(x);
  return s.includes(".") || s.includes("e") ? s : `${s}.0`;
};

/** GLSL shared by both surfaces (fragment `pars`). */
const FRAG_PARS = /* glsl */ `
varying vec3 vTendrilWorld;
uniform float uTendrilReach;
uniform float uTendrilTime;
uniform vec4 uTendrilSeeds[TENDRIL_SEED_COUNT];
uniform vec3 uTendrilShyPos;
uniform vec3 uTendrilShyDir;
uniform float uTendrilShyIntensity;
uniform float uTendrilLastLife;
uniform vec3 uTendrilAlbedo;
uniform vec3 uTendrilDeep;

// Value noise (Hoskins hash, no sin, no period at room scale), in [0, 1].
float tHash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float tValue(vec2 p) {
  vec2 i = floor(p);
  vec2 w = fract(p);
  vec2 u = w * w * (3.0 - 2.0 * w);
  float a = tHash(i);
  float b = tHash(i + vec2(1.0, 0.0));
  float c = tHash(i + vec2(0.0, 1.0));
  float d = tHash(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
// 2D simplex noise (Gustavson / Ashima), in about [-1, 1]; lattice period 289.
vec3 tPermute(vec3 x) { return mod(((x * 34.0) + 1.0) * x, 289.0); }
float tSimplex(vec2 v) {
  const vec4 C = vec4(0.211324865405187, 0.366025403784439, -0.577350269189626, 0.024390243902439);
  vec2 i = floor(v + dot(v, C.yy));
  vec2 x0 = v - i + dot(i, C.xx);
  vec2 i1 = (x0.x > x0.y) ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
  vec4 x12 = x0.xyxy + C.xxzz;
  x12.xy -= i1;
  i = mod(i, 289.0);
  vec3 p = tPermute(tPermute(i.y + vec3(0.0, i1.y, 1.0)) + i.x + vec3(0.0, i1.x, 1.0));
  vec3 m = max(0.5 - vec3(dot(x0, x0), dot(x12.xy, x12.xy), dot(x12.zw, x12.zw)), 0.0);
  m = m * m;
  m = m * m;
  vec3 x = 2.0 * fract(p * C.www) - 1.0;
  vec3 h = abs(x) - 0.5;
  vec3 ox = floor(x + 0.5);
  vec3 a0 = x - ox;
  m *= 1.79284291400159 - 0.85373472095314 * (a0 * a0 + h * h);
  vec3 g;
  g.x = a0.x * x0.x + h.x * x0.y;
  g.yz = a0.yz * x12.xz + h.yz * x12.yw;
  return 130.0 * dot(m, g);
}
// Octave rotation (breaks lattice alignment).
const mat2 tRot = mat2(0.8, 0.6, -0.6, 0.8);
// Signed 3-octave value fbm in about [-1, 1] (domain warp).
float tWarpFbm(vec2 p) {
  float s = 0.0;
  float a = 0.5;
  for (int i = 0; i < 3; i++) {
    s += a * (tValue(p) * 2.0 - 1.0);
    p = tRot * p * 2.07 + vec2(11.3, 7.9);
    a *= 0.5;
  }
  return s / 0.875;
}
// Signed 3-octave simplex fbm (vein field).
float tVeinFbm(vec2 p) {
  float s = 0.0;
  float a = 0.5;
  for (int i = 0; i < 3; i++) {
    s += a * tSimplex(p);
    p = tRot * p * 2.11 + vec2(3.7, 19.1);
    a *= 0.5;
  }
  return s / 0.875;
}

// Light-shy share in [0, 1]; mirrors lightShyAttenuation() in tendrilMath.ts.
float tLightShy(vec3 wp) {
  vec3 L = wp - uTendrilShyPos;
  float d = max(length(L), 1e-3);
  float dl = length(uTendrilShyDir);
  vec3 dir = dl > 1e-6 ? uTendrilShyDir / dl : vec3(0.0, -1.0, 0.0);
  float cone = smoothstep(${f(C.shyCosOuter)}, ${f(C.shyCosInner)}, dot(L / d, dir));
  float r = d / ${f(C.shyDistance)};
  float level = min(max(uTendrilShyIntensity, 0.0) * cone / (1.0 + r * r), 1e6);
  float shy = smoothstep(${f(C.shyLow)}, ${f(C.shyHigh)}, level);
  return clamp(1.0 - shy * (1.0 - clamp(uTendrilLastLife, 0.0, 1.0)), 0.0, 1.0);
}

// Tendril mask in [0, 1] at surface point q (world meters); deep = thick-core share.
// pix = screen-space footprint of q (computed by the caller in uniform flow).
float tendrilMask(vec2 q, vec3 wp, float pix, out float deep) {
  deep = 0.0;
  float reach = max(uTendrilReach, 1e-4);
  // Pre-pass: skip the noise when no seed can reach this point even after the warp.
  float best = -1e4;
  for (int i = 0; i < TENDRIL_SEED_COUNT; i++) {
    vec4 s = uTendrilSeeds[i];
    best = max(best, reach * s.z + ${f(C.warpAmp)} - length((q - s.xy) * TENDRIL_ASPECT));
  }
  if (best < 0.0) return 0.0;

  float t = uTendrilTime * ${f(TENDRIL_REACH.drift)};
  vec2 drift = vec2(0.8, 0.6) * t;
  vec2 wq = q * ${f(C.warpFreq)};
  vec2 w = vec2(tWarpFbm(wq + drift), tWarpFbm(wq + vec2(5.2, 1.3) - drift));
  vec2 qw = q + ${f(C.warpAmp)} * w;

  // Growth: 1 at a seed, 0 at the reach front, negative beyond.
  float g = -1e4;
  for (int i = 0; i < TENDRIL_SEED_COUNT; i++) {
    vec4 s = uTendrilSeeds[i];
    float R = max(reach * s.z, 1e-4);
    g = max(g, 1.0 - length((qw - s.xy) * TENDRIL_ASPECT) / R);
  }
  // Ragged front: the tips break up instead of ending on a circle.
  float gN = g + 0.14 * w.y + 0.05 * tValue(qw * 7.3 - drift * 3.0);
  float cover = smoothstep(0.0, 0.16, gN);
  if (cover <= 0.0) return 0.0;
  float gc = clamp(g, 0.0, 1.0);

  // Trunk veins: ridged simplex fbm, (1 - |n|)^k high <=> |n| below a width.
  float n1 = tVeinFbm(qw * ${f(C.trunkFreq)} + drift * 1.5);
  float a1 = abs(n1);
  float w1 = mix(0.016, 0.22, pow(gc, 1.25));
  float aa1 = clamp(pix * ${f(C.trunkFreq)} * 1.6, 0.004, 0.25);
  float trunk = 1.0 - smoothstep(w1 - aa1, w1 + aa1, a1);

  // Fine capillaries: only beside the trunks, and only well inside the reach.
  float n2 = tSimplex(tRot * qw * ${f(C.fineFreq)} + vec2(7.1, 2.3) - drift);
  float w2 = mix(0.012, 0.075, gc);
  float aa2 = clamp(pix * ${f(C.fineFreq)} * 1.6, 0.004, 0.25);
  float fine = (1.0 - smoothstep(w2 - aa2, w2 + aa2, abs(n2)))
             * (1.0 - smoothstep(w1 + 0.03, w1 + 0.32, a1))
             * smoothstep(0.08, 0.55, gc);

  // Toward the tips the strands come and go along their length, so the vein
  // network reads as separate branching tendrils instead of closed loops.
  float seg = smoothstep(-0.3, 0.15, tValue(qw * 1.9 + vec2(4.7, 9.1)) * 2.0 - 1.0 + 1.1 * gc);
  float m = max(trunk, 0.85 * fine) * seg * cover * tLightShy(wp);
  // Deep core of thick strands: center of a wide trunk, deep inside the reach.
  float ridge = pow(clamp(1.0 - a1 / max(w1, 1e-3), 0.0, 1.0), 2.0);
  deep = clamp(ridge * smoothstep(0.35, 0.9, gc) * ${f(C.deepTintAmount)}, 0.0, 1.0);
  m = clamp(m, 0.0, 1.0);
  return (m == m) ? m : 0.0;
}
`;

function injector(surface: TendrilSurface, uniforms: Record<string, THREE.IUniform>, seedCount: number) {
  const qExpr = surface === "floor" ? "vTendrilWorld.xz" : "vTendrilWorld.xy";
  const aspect = surface === "floor" ? "vec2(1.0)" : `vec2(1.0, ${f(C.wallClimb)})`;
  return (shader: THREE.WebGLProgramParametersWithUniforms): void => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vTendrilWorld;")
      .replace(
        "#include <worldpos_vertex>",
        "#include <worldpos_vertex>\n\tvTendrilWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;",
      );
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\n#define TENDRIL_SEED_COUNT ${seedCount}\n#define TENDRIL_ASPECT ${aspect}\n${FRAG_PARS}`)
      .replace(
        "#include <map_fragment>",
        /* glsl */ `#include <map_fragment>
	float tendrilM = 0.0;
	{
		vec2 tq = ${qExpr};
		// Derivatives in uniform control flow (before any non-uniform branch).
		vec2 tfw = fwidth(tq);
		float tpix = max(tfw.x, tfw.y);
		if (uTendrilReach > ${f(C.minReach)}) {
			float tdeep = 0.0;
			tendrilM = tendrilMask(tq, vTendrilWorld, tpix, tdeep);
			vec3 tcol = mix(uTendrilAlbedo, uTendrilDeep, tdeep);
			diffuseColor.rgb = mix(diffuseColor.rgb, tcol, tendrilM);
		}
	}`,
      )
      .replace(
        "#include <roughnessmap_fragment>",
        /* glsl */ `#include <roughnessmap_fragment>
	roughnessFactor = mix(roughnessFactor, ${f(C.roughness)}, tendrilM);`,
      );
  };
}

/** Inject the tendril layer into one material (shared uniforms + per-surface reach/seeds). */
function inject(
  material: THREE.MeshStandardMaterial,
  surface: TendrilSurface,
  shared: Record<string, THREE.IUniform>,
  reach: THREE.IUniform<number>,
  seeds: THREE.Vector4[],
): void {
  const uniforms = { ...shared, uTendrilReach: reach, uTendrilSeeds: { value: seeds } };
  material.onBeforeCompile = injector(surface, uniforms, seeds.length);
  material.customProgramCacheKey = () => `tendrils-${surface}-${seeds.length}`;
  material.needsUpdate = true;
}

export function createTendrils(
  room: Room,
  deadMachines: ReadonlyArray<MachineSpot>,
  hero: MachineSpot = { x: 0, z: 0 },
): Tendrils {
  const toVec4 = (surface: TendrilSurface): THREE.Vector4[] =>
    tendrilSeeds(surface, deadMachines, WALL_Z).map((s) => new THREE.Vector4(s.u, s.v, s.weight, 0));
  const wallSeeds = toVec4("wall");
  const floorSeeds = toVec4("floor");
  // Last-life seed under the back of the hero (weight driven by lastLife).
  const heroSeed = new THREE.Vector4(hero.x, hero.z + C.heroFloorDz, 0, 0);
  floorSeeds.push(heroSeed);

  const shared: Record<string, THREE.IUniform> = {
    uTendrilTime: { value: 0 },
    uTendrilShyPos: { value: new THREE.Vector3(0, 1.33, 0.2) },
    uTendrilShyDir: { value: new THREE.Vector3(0, -1.6, 2).normalize() },
    uTendrilShyIntensity: { value: 0 },
    uTendrilLastLife: { value: 0 },
    uTendrilAlbedo: { value: linear(C.albedo) },
    uTendrilDeep: { value: linear(C.deepTint) },
  };
  const wallReach: THREE.IUniform<number> = { value: 0 };
  const floorReach: THREE.IUniform<number> = { value: 0 };

  inject(room.wall.material as THREE.MeshStandardMaterial, "wall", shared, wallReach, wallSeeds);
  inject(room.baseboard.material as THREE.MeshStandardMaterial, "wall", shared, wallReach, wallSeeds);
  inject(room.floor.material as THREE.MeshStandardMaterial, "floor", shared, floorReach, floorSeeds);

  const time = shared["uTendrilTime"]!;
  const shyI = shared["uTendrilShyIntensity"]!;
  const last = shared["uTendrilLastLife"]!;
  const shyPos = shared["uTendrilShyPos"]!.value as THREE.Vector3;
  const shyDir = shared["uTendrilShyDir"]!.value as THREE.Vector3;

  return {
    setScreenLight(position: THREE.Vector3, direction: THREE.Vector3): void {
      shyPos.copy(position);
      shyDir.copy(direction);
      if (shyDir.lengthSq() > 1e-12) shyDir.normalize();
      else shyDir.set(0, -1, 0);
    },
    update(displayCreep: number, t: number, screenIntensity: number, lastLife: number): void {
      wallReach.value = tendrilReach(displayCreep, TENDRIL_REACH.wall);
      floorReach.value = tendrilReach(displayCreep, TENDRIL_REACH.floor);
      // Keep the drift time small for float precision (one hour wrap).
      time.value = Number.isFinite(t) ? t % 3600 : 0;
      shyI.value = Number.isFinite(screenIntensity) && screenIntensity > 0 ? screenIntensity : 0;
      last.value = finite01(lastLife);
      heroSeed.z = heroSeedWeight(lastLife);
    },
    get wallReach() {
      return wallReach.value;
    },
    get floorReach() {
      return floorReach.value;
    },
  };
}
