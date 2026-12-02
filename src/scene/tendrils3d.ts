/**
 * 3D tendrils near the floor (feature brief 2 §1.3, Requirement 33).
 *
 * 8 tubes along hand-shaped `CatmullRomCurve3` paths (src/atmosphere/config.ts
 * TENDRIL_TUBES, given in dead-machine / hero local frames so they follow the
 * layout in src/scene/arcade.ts). Each is a `TubeGeometry` built once with
 * radius 1 whose rings are then re-placed at the baked taper radius
 * (`tubeRadius`, ~0.018 m base -> ~0.002 m tip, with slight knots) and lifted
 * so the underside rests on the floor. The bases start buried, so every tube
 * rises out of the floor; all stay <= 0.15 m high.
 *
 * Growth (33.2): `geometry.setDrawRange(0, count)` from `tubeGrowth` /
 * `tubeDrawCount`, each tube with its own creep threshold. At creep 0 every
 * mesh is hidden. A per-vertex `aTendril = (arc length s, baked radius, tube
 * index)` attribute plus a uniform array of grown lengths lets the vertex
 * shader narrow the growing tip to a point (`tipScale`), so a half-grown
 * tendril never ends in a blunt pipe. On the last life (33.5) the two
 * gap tubes extend their range to hook the hero's front legs.
 *
 * Sway (33.4): `swayOffset` mirrored in GLSL, <= TENDRIL_REACH.tubeSway (1 cm),
 * anchored at the base, never pushed down into the floor.
 *
 * Budget (Requirement 39.1): one shared `MeshPhysicalMaterial` (near-black,
 * roughness 0.3, faint clearcoat) for all 8 meshes, `castShadow` false,
 * `receiveShadow` true, no lights. Draw calls: one per grown tube (0-8).
 * `update()` writes numbers only (no allocation).
 *
 * Verified against three 0.187.0 meshphysical.glsl.js: `<beginnormal_vertex>`
 * (declares `objectNormal`) runs before `<begin_vertex>` (declares
 * `transformed`). TubeGeometry: rings of radialSegments + 1 vertices from the
 * base, 6 indices per quad, ring j's quads at [(j-1) x radial x 6, j x radial x 6).
 */
import * as THREE from "three";

import { TENDRIL_REACH, TENDRIL_TUBES, type TubeSpec } from "../atmosphere/config";
import { footprintDistance, tubeDrawCount, tubeGrowth, tubeRadius } from "../atmosphere/tendril3dMath";
import { DEAD_MACHINES } from "./arcade";

/** A machine's floor pose (world x, z; yaw about +Y). */
export interface Pose {
  x: number;
  z: number;
  yaw: number;
}

export interface Tendrils3d {
  group: THREE.Group;
  meshes: THREE.Mesh[];
  material: THREE.MeshPhysicalMaterial;
  /** Per frame: Display_Creep (0-1), time (s), last-life factor (0-1). */
  update(displayCreep: number, time: number, lastLife: number): void;
  /** Grown length (m) per tube, last update. */
  readonly grown: Float32Array;
  /** Full path length (m) per tube. */
  readonly lengths: ReadonlyArray<number>;
  /** Share of each path reachable without the last life (1 for ordinary tubes). */
  readonly reachShares: ReadonlyArray<number>;
}

/** Resolve a config control point to world (x, lift, z). */
export function resolvePoint(
  p: readonly [number, number, number, number],
  dead: ReadonlyArray<Pose>,
  hero: Pose,
  out: THREE.Vector3,
): THREE.Vector3 {
  const [ref, lx, lift, lz] = p;
  const pose = ref === 4 ? hero : ref >= 0 && ref < dead.length ? dead[ref]! : null;
  if (!pose) return out.set(lx, lift, lz);
  const c = Math.cos(pose.yaw);
  const s = Math.sin(pose.yaw);
  return out.set(pose.x + lx * c + lz * s, lift, pose.z - lx * s + lz * c);
}

const f = (x: number): string => {
  const s = String(x);
  return s.includes(".") || s.includes("e") ? s : `${s}.0`;
};

function buildMaterial(
  count: number,
  grown: Float32Array,
  phases: Float32Array,
  time: THREE.IUniform<number>,
): THREE.MeshPhysicalMaterial {
  const C = TENDRIL_TUBES;
  const mat = new THREE.MeshPhysicalMaterial({
    color: C.color,
    roughness: C.roughness,
    metalness: 0,
    clearcoat: C.clearcoat,
    clearcoatRoughness: C.clearcoatRoughness,
  });
  mat.name = "Tendrils3d";
  const uniforms = {
    uT3Grown: { value: grown },
    uT3Phase: { value: phases },
    uT3Time: time,
  };
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        /* glsl */ `#include <common>
attribute vec3 aTendril;
uniform float uT3Grown[${count}];
uniform float uT3Phase[${count}];
uniform float uT3Time;`,
      )
      .replace(
        "#include <begin_vertex>",
        /* glsl */ `#include <begin_vertex>
	{
		int ti = int(clamp(aTendril.z + 0.5, 0.0, ${f(count - 1)}));
		float grown = max(uT3Grown[ti], 1e-3);
		float s = max(aTendril.x, 0.0);
		// Tip narrows to a point (tipScale in tendril3dMath.ts).
		float k = clamp((grown - s) / ${f(C.tipLength)}, 0.0, 1.0);
		float tipK = k * (2.0 - k);
		float nl = length(objectNormal);
		vec3 rn = nl > 1e-6 ? objectNormal / nl : vec3(0.0);
		transformed -= rn * max(aTendril.y, 0.0) * (1.0 - tipK);
		// Sway (swayOffset in tendril3dMath.ts): |offset| <= tubeSway, y >= 0.
		float u = clamp(s / grown, 0.0, 1.0);
		float amp = ${f(TENDRIL_REACH.tubeSway)} * u * sqrt(u);
		float ph = uT3Phase[ti];
		float sa = uT3Time * ${f(C.swayRate)} + s * ${f(C.swayWave)} + ph;
		float sb = uT3Time * ${f(C.swayRate2)} + s * 2.3 + 1.7 * ph;
		transformed += amp * vec3(0.9 * cos(sa), 0.2 * (1.0 + sin(sb)), 0.9 * sin(sa));
	}`,
      );
  };
  mat.customProgramCacheKey = () => `tendrils3d-${count}`;
  return mat;
}

/** Build one tube's geometry; returns it with its length and ring count. */
function buildTube(
  spec: TubeSpec,
  index: number,
  dead: ReadonlyArray<Pose>,
  hero: Pose,
): { geometry: THREE.TubeGeometry; length: number; tubular: number; reachShare: number } {
  const pts = spec.points.map((p) => resolvePoint(p, dead, hero, new THREE.Vector3()));
  const curve = new THREE.CatmullRomCurve3(pts, false, "centripetal");
  const length = curve.getLength();
  const radial = TENDRIL_TUBES.radialSegments;
  const tubular = Math.max(8, Math.ceil(length * TENDRIL_TUBES.segmentsPerMeter));
  const geometry = new THREE.TubeGeometry(curve, tubular, 1, radial, false);
  geometry.deleteAttribute("uv");

  const pos = geometry.getAttribute("position") as THREE.BufferAttribute;
  const nor = geometry.getAttribute("normal") as THREE.BufferAttribute;
  const data = new Float32Array(pos.count * 3);
  const ring = radial + 1;
  for (let i = 0; i <= tubular; i++) {
    const u = i / tubular;
    const r = tubeRadius(u, length, spec.phase);
    const lift = r * (1 - TENDRIL_TUBES.sink);
    for (let j = 0; j < ring; j++) {
      const v = i * ring + j;
      // TubeGeometry: position = center + 1 x normal.
      const nx = nor.getX(v);
      const ny = nor.getY(v);
      const nz = nor.getZ(v);
      pos.setXYZ(v, pos.getX(v) - nx + nx * r, pos.getY(v) - ny + ny * r + lift, pos.getZ(v) - nz + nz * r);
      data[v * 3] = u * length;
      data[v * 3 + 1] = r;
      data[v * 3 + 2] = index;
    }
  }
  // Organic meander: each ring center wanders sideways (horizontal, across the
  // path) by up to ~2 cm, zero at both ends, so the tubes
  // read as grown flesh rather than smooth cables.
  const tangents = geometry.tangents;
  const poses = [...dead, hero];
  for (let i = 0; i <= tubular; i++) {
    const u = i / tubular;
    const s = u * length;
    const tan = tangents[i]!;
    let px = -tan.z;
    let pz = tan.x;
    const pl = Math.hypot(px, pz);
    if (pl < 1e-6) continue;
    px /= pl;
    pz /= pl;
    // Ring center (any vertex minus its radial offset) for the clearance fade.
    const v0 = i * ring;
    const r0 = data[v0 * 3 + 1]!;
    const cx = pos.getX(v0) - nor.getX(v0) * r0;
    const cz = pos.getZ(v0) - nor.getZ(v0) * r0;
    let clear = Infinity;
    for (const pose of poses) clear = Math.min(clear, footprintDistance(cx, cz, pose));
    const fade = Math.min(1, Math.max(0, (clear - r0 - TENDRIL_TUBES.meanderClear) / TENDRIL_TUBES.meanderFade));
    const env = Math.min(1, u * 6) * Math.min(1, (1 - u) * 5) * fade;
    const w = TENDRIL_TUBES.meander * env * (0.55 * Math.sin(s * 8 + spec.phase * 2.1) + 0.45 * Math.sin(s * 19 + spec.phase * 3.3));
    for (let j = 0; j < ring; j++) {
      const v = i * ring + j;
      pos.setX(v, pos.getX(v) + px * w);
      pos.setZ(v, pos.getZ(v) + pz * w);
    }
  }
  pos.needsUpdate = true;
  geometry.setAttribute("aTendril", new THREE.BufferAttribute(data, 3));
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  if (geometry.boundingSphere) geometry.boundingSphere.radius += TENDRIL_REACH.tubeSway * 1.5;

  let reachShare = 1;
  if (spec.lastLifeFrom !== undefined && spec.points.length > 1) {
    const div = 400;
    const lens = curve.getLengths(div);
    const t = Math.min(1, Math.max(0, spec.lastLifeFrom / (spec.points.length - 1)));
    reachShare = length > 0 ? lens[Math.round(t * div)]! / length : 1;
  }
  return { geometry, length, tubular, reachShare };
}

export function createTendrils3d(opts?: { dead?: ReadonlyArray<Pose>; hero?: Pose }): Tendrils3d {
  const dead = opts?.dead ?? DEAD_MACHINES.map((d) => ({ x: d.x, z: d.z, yaw: d.yaw }));
  const hero = opts?.hero ?? { x: 0, z: 0, yaw: 0 };
  const specs = TENDRIL_TUBES.tubes;
  const n = specs.length;
  const grown = new Float32Array(n);
  const phases = new Float32Array(specs.map((s) => s.phase));
  const time: THREE.IUniform<number> = { value: 0 };
  const material = buildMaterial(n, grown, phases, time);

  const group = new THREE.Group();
  group.name = "Tendrils3d";
  const meshes: THREE.Mesh[] = [];
  const lengths: number[] = [];
  const tubulars: number[] = [];
  const reachShares: number[] = [];
  specs.forEach((spec, i) => {
    const t = buildTube(spec, i, dead, hero);
    const mesh = new THREE.Mesh(t.geometry, material);
    mesh.name = `Tendril3d:${i}`;
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    mesh.visible = false;
    t.geometry.setDrawRange(0, 0);
    group.add(mesh);
    meshes.push(mesh);
    lengths.push(t.length);
    tubulars.push(t.tubular);
    reachShares.push(t.reachShare);
  });
  const radial = TENDRIL_TUBES.radialSegments;

  return {
    group,
    meshes,
    material,
    update(displayCreep: number, t: number, lastLife: number): void {
      time.value = Number.isFinite(t) ? t % 3600 : 0;
      for (let i = 0; i < n; i++) {
        const spec = specs[i]!;
        const g = tubeGrowth(displayCreep, lastLife, spec.start, spec.span, reachShares[i]!);
        const count = tubeDrawCount(g, tubulars[i]!, radial);
        const mesh = meshes[i]!;
        mesh.geometry.setDrawRange(0, count);
        mesh.visible = count > 0;
        grown[i] = g * lengths[i]!;
      }
    },
    grown,
    lengths,
    reachShares,
  };
}
