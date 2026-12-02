import { describe, expect, it } from "vitest";
import * as THREE from "three";

import { TENDRIL_REACH, TENDRIL_TUBES } from "../atmosphere/config";
import { DEAD_MACHINES } from "./arcade";
import { createTendrils3d } from "./tendrils3d";
import { footprintDistance } from "../atmosphere/tendril3dMath";

const machines = [...DEAD_MACHINES.map((d) => ({ x: d.x, z: d.z, yaw: d.yaw })), { x: 0, z: 0, yaw: 0 }];

describe("tendrils3d", () => {
  const t = createTendrils3d();

  it("builds 8 tubes sharing one material that casts no shadow", () => {
    expect(t.meshes).toHaveLength(TENDRIL_REACH.tubeCount);
    for (const m of t.meshes) {
      expect(m.material).toBe(t.material);
      expect(m.castShadow).toBe(false);
      expect(m.receiveShadow).toBe(true);
      expect(m.geometry).toBeInstanceOf(THREE.TubeGeometry);
    }
    expect(t.material.roughness).toBeCloseTo(0.3, 9);
    expect(t.material.clearcoat).toBeGreaterThan(0);
    expect(t.material.clearcoat).toBeLessThan(0.6);
    expect(t.group.children.some((c) => (c as THREE.Light).isLight)).toBe(false);
  });

  it("stays clear of every cabinet and at most 0.15 m off the floor (sway included)", () => {
    const sway = TENDRIL_REACH.tubeSway;
    for (const m of t.meshes) {
      const pos = m.geometry.getAttribute("position");
      for (let v = 0; v < pos.count; v++) {
        const y = pos.getY(v);
        // Sway lifts by at most 0.4 x tubeSway.
        expect(y + 0.4 * sway).toBeLessThanOrEqual(TENDRIL_REACH.tubeMaxRise);
        if (y < -0.001) continue; // buried base
        for (const mc of machines) {
          expect(footprintDistance(pos.getX(v), pos.getZ(v), mc), `${m.name} v${v}`).toBeGreaterThan(sway + 0.002);
        }
      }
    }
  });

  it("tapers from ~0.018 m at the base to ~0.002 m at the tip", () => {
    for (const m of t.meshes) {
      const a = m.geometry.getAttribute("aTendril");
      expect(a.getY(0)).toBeCloseTo(TENDRIL_REACH.tubeRadiusStart, 6);
      expect(a.getY(a.count - 1)).toBeCloseTo(TENDRIL_REACH.tubeRadiusEnd, 6);
    }
  });

  it("draws nothing at creep 0, grows with creep, and only last-life tubes extend on the last life", () => {
    t.update(0, 1, 1);
    expect(t.meshes.every((m) => !m.visible && m.geometry.drawRange.count === 0)).toBe(true);
    t.update(0.5, 1, 0);
    const half = t.meshes.map((m) => m.geometry.drawRange.count);
    expect(half.some((c) => c > 0)).toBe(true);
    t.update(1, 1, 0);
    const full = t.meshes.map((m) => m.geometry.drawRange.count);
    full.forEach((c, i) => expect(c).toBeGreaterThanOrEqual(half[i]!));
    t.update(1, 1, 1);
    const last = t.meshes.map((m) => m.geometry.drawRange.count);
    const extended = last.map((c, i) => c > full[i]!);
    expect(extended.filter(Boolean)).toHaveLength(2);
    TENDRIL_TUBES.tubes.forEach((spec, i) => {
      expect(extended[i]).toBe(spec.lastLifeFrom !== undefined);
      const idx = t.meshes[i]!.geometry.index!.count;
      expect(last[i]).toBe(idx);
    });
  });

  it("the last-life tubes end at the hero's front legs", () => {
    TENDRIL_TUBES.tubes.forEach((spec, i) => {
      if (spec.lastLifeFrom === undefined) return;
      expect(t.reachShares[i]).toBeGreaterThan(0.3);
      expect(t.reachShares[i]).toBeLessThan(0.95);
      const pos = t.meshes[i]!.geometry.getAttribute("position");
      const x = pos.getX(pos.count - 1);
      const z = pos.getZ(pos.count - 1);
      expect(Math.abs(Math.abs(x) - 0.34)).toBeLessThan(0.06);
      expect(Math.abs(z - 0.21)).toBeLessThan(0.2);
    });
  });
});
