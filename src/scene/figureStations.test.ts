import { describe, expect, it } from "vitest";
import { FIGURE } from "../atmosphere/config";
import { DEAD_MACHINES } from "./arcade";
import { PROFILE_Z_MAX, PROFILE_Z_MIN } from "./cabinetParts";
import { VIEWS } from "./cameraMath";

// Requirement 34.2: every station is clear of every machine. The figure's
// plane turns to the camera's yaw, so its opaque body spans
// ±FIGURE.bodyHalfWidth across the view direction; check that span for both
// rest cameras against each cabinet's full footprint (side panels to the
// control-panel lip, which overhangs the floor footprint).
const HALF_W = 0.34;
const machines = [...DEAD_MACHINES.map((d) => ({ x: d.x, z: d.z, yaw: d.yaw, name: d.title })), { x: 0, z: 0, yaw: 0, name: "HERO" }];

function footprintDistance(x: number, z: number, m: { x: number; z: number; yaw: number }): number {
  const dx = x - m.x;
  const dz = z - m.z;
  const c = Math.cos(m.yaw);
  const s = Math.sin(m.yaw);
  const lx = dx * c - dz * s;
  const lz = dx * s + dz * c;
  const ex = Math.max(Math.abs(lx) - HALF_W, 0);
  const ez = Math.max(PROFILE_Z_MIN - lz, lz - PROFILE_Z_MAX, 0);
  return Math.hypot(ex, ez);
}

describe("figure stations", () => {
  it("has three stations", () => {
    expect(FIGURE.stations).toHaveLength(3);
  });

  for (const view of ["attract", "play"] as const) {
    it(`keeps the opaque body out of every cabinet facing the ${view} camera`, () => {
      const cam = VIEWS[view].position;
      FIGURE.stations.forEach((st, i) => {
        const vx = cam.x - st.x;
        const vz = cam.z - st.z;
        const len = Math.hypot(vx, vz);
        // Across-view axis in the floor plane.
        const ax = vz / len;
        const az = -vx / len;
        for (let k = -10; k <= 10; k++) {
          const u = (k / 10) * FIGURE.bodyHalfWidth;
          const px = st.x + ax * u;
          const pz = st.z + az * u;
          for (const m of machines) {
            expect(footprintDistance(px, pz, m), `station ${i} u=${u.toFixed(3)} vs ${m.name}`).toBeGreaterThan(0);
          }
        }
      });
    });
  }
});
