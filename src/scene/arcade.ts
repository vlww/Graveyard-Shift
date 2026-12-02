/**
 * The row of dead machines flanking the hero (brief §4 "Dead machines").
 *
 * Four unpowered copies built with `buildCabinet({ variant: "dead" })` at
 * x = ±0.95 and ±1.9, yawed a few degrees toward the hero/camera and nudged
 * irregularly in z so the row reads as hand-placed. Marquees are unlit
 * (emissive 0) in muted colors, each machine has its own side-art colors, and
 * the screens are dark glossy glass so the hero's screen light can reflect in
 * them (task 13). Dead machines add no lights.
 *
 * The room's contact-shadow decals are moved under each machine's final
 * position and yaw. `dead[i].screenMaterial` is per machine so the atmosphere
 * controller can flicker one dead screen on its own.
 */
import * as THREE from "three";

import { buildCabinet, type Cabinet, type MarqueeColors, type SideArtColors } from "./cabinet";
import type { Room } from "./room";

export interface DeadMachineSpec {
  title: string;
  sub: string;
  x: number;
  z: number;
  /** Rotation about +Y in radians; positive turns the front toward +X. */
  yaw: number;
  marquee: Partial<MarqueeColors>;
  side: Partial<SideArtColors>;
}

/**
 * Left to right. Left machines turn right (+yaw) and right machines turn left
 * (-yaw), so the row curves gently toward the viewer. KRAKEN sits right of the
 * hero, as in reference 01.
 */
export const DEAD_MACHINES: ReadonlyArray<DeadMachineSpec> = [
  {
    title: "NEBULA 9",
    sub: "2 PLAYERS",
    x: -1.9,
    z: 0.07,
    yaw: 0.11,
    marquee: {
      bgTop: "#070d16",
      bgBottom: "#0a1620",
      tomb: "#1a3448",
      titleTop: "#4a6e78",
      titleBottom: "#1a3a48",
      glow: "#1d4a5a",
      sub: "#3a5656",
    },
    side: { dark: "#05070b", base: "#0e2a3c", stripe: "#3aa0b8", moon: "#c8e4ff", ghost: "#a8d8ff" },
  },
  {
    title: "ORBITAL",
    sub: "1 PLAYER",
    x: -0.95,
    z: 0.02,
    yaw: 0.065,
    marquee: {
      bgTop: "#06080a",
      bgBottom: "#0e140c",
      tomb: "#1a2414",
      titleTop: "#6a7448",
      titleBottom: "#34441a",
      glow: "#3a4a1a",
      sub: "#4e563a",
    },
    side: { dark: "#06080a", base: "#1c2a14", stripe: "#d8b040", moon: "#f0f4d8", ghost: "#e0f0c0" },
  },
  {
    title: "KRAKEN",
    sub: "INSERT COIN",
    x: 0.95,
    z: 0.04,
    yaw: -0.08,
    marquee: {
      bgTop: "#0e0507",
      bgBottom: "#18070a",
      tomb: "#3a1218",
      titleTop: "#7a3430",
      titleBottom: "#3e1012",
      glow: "#4a1010",
      sub: "#5a3c36",
    },
    side: { dark: "#0a0406", base: "#3a0c16", stripe: "#e04a2a", moon: "#ffd8c8", ghost: "#ffc8c0" },
  },
  {
    title: "DUNGEON",
    sub: "1 OR 2 PLAYERS",
    x: 1.9,
    z: 0.09,
    yaw: -0.12,
    marquee: {
      bgTop: "#0d0816",
      bgBottom: "#140c24",
      tomb: "#33224e",
      titleTop: "#6e5a3a",
      titleBottom: "#3e2e16",
      glow: "#3a2a1a",
      sub: "#4a4260",
    },
    side: { dark: "#07050c", base: "#241640", stripe: "#c89a3a", moon: "#ece0ff", ghost: "#dcd0ff" },
  },
];

export interface DeadMachine {
  spec: DeadMachineSpec;
  cabinet: Cabinet;
  screenMesh: THREE.Mesh;
  /** This machine's own glass material (not shared with the others). */
  screenMaterial: THREE.MeshPhysicalMaterial;
  contactShadow: THREE.Mesh;
}

export interface Arcade {
  group: THREE.Group;
  dead: DeadMachine[];
}

export interface ArcadeOptions {
  room: Room;
  fontsReady: Promise<unknown>;
  maxAnisotropy?: number;
  /** Hero placement, for its contact-shadow decal (default origin, yaw 0). */
  hero?: { x: number; z: number; yaw: number };
}

function placeDecal(m: THREE.Mesh, x: number, z: number, yaw: number): void {
  m.position.x = x;
  m.position.z = z;
  m.rotation.y = yaw;
}

export function buildArcade(opts: ArcadeOptions): Arcade {
  const group = new THREE.Group();
  group.name = "DeadRow";
  const { room } = opts;
  const hero = opts.hero ?? { x: 0, z: 0, yaw: 0 };

  // Decal 0 belongs to the hero; the rest are reused (or added) for the row.
  const heroDecal = room.contactShadows[0] ?? room.addContactShadow(hero.x, hero.z, hero.yaw);
  placeDecal(heroDecal, hero.x, hero.z, hero.yaw);

  const dead: DeadMachine[] = DEAD_MACHINES.map((spec, i) => {
    const cabinet = buildCabinet({
      variant: "dead",
      // Dead machines keep the original three-button panel (Req 26.6).
      panelLayout: "three-button",
      marqueeText: spec.title,
      marqueeSubText: spec.sub,
      marqueeColors: spec.marquee,
      sideArtColors: spec.side,
      fontsReady: opts.fontsReady,
      maxAnisotropy: opts.maxAnisotropy,
    });
    cabinet.group.name = `DeadCabinet:${spec.title}`;
    cabinet.group.position.set(spec.x, 0, spec.z);
    cabinet.group.rotation.y = spec.yaw;
    group.add(cabinet.group);
    const decal = room.contactShadows[i + 1] ?? room.addContactShadow(spec.x, spec.z, spec.yaw);
    placeDecal(decal, spec.x, spec.z, spec.yaw);
    return {
      spec,
      cabinet,
      screenMesh: cabinet.screenMesh,
      screenMaterial: cabinet.screenMesh.material as THREE.MeshPhysicalMaterial,
      contactShadow: decal,
    };
  });

  return { group, dead };
}
