import { describe, expect, it } from "vitest";
import fc from "fast-check";
import {
  BEZEL,
  JOYSTICK_MAX_TILT,
  MARQUEE,
  MARQUEE_GLOW,
  PANEL,
  SCREEN,
  SIDE_PROFILE,
  PANEL_FIRE_ONLY,
  attractPulse,
  joystickTilt,
  pulseOrderFor,
  screenBulge,
  sideCapUV,
} from "./cabinetParts";

describe("side profile (brief §4)", () => {
  it("matches the brief's points", () => {
    expect(SIDE_PROFILE).toEqual([
      [-0.4, 0],
      [-0.4, 1.86],
      [0.23, 1.86],
      [0.23, 1.62],
      [0.09, 1.585],
      [0.205, 1.115],
      [0.37, 1.015],
      [0.37, 0.955],
      [0.205, 0.895],
      [0.205, 0],
    ]);
  });

  it("puts the bezel group on the midpoint of the screen edge, tilted along it", () => {
    const [z0, y0] = [0.205, 1.115];
    const [z1, y1] = [0.09, 1.585];
    expect(BEZEL.position[1]).toBeCloseTo((y0 + y1) / 2, 4);
    expect(BEZEL.position[2]).toBeCloseTo((z0 + z1) / 2, 4);
    // The brief's -0.2393 is within ~0.001 rad of the edge's exact slope.
    expect(-BEZEL.rotationX).toBeCloseTo(Math.atan2(z0 - z1, y1 - y0), 2);
    expect(BEZEL.height).toBeCloseTo(Math.hypot(z1 - z0, y1 - y0), 3);
  });

  it("puts the control panel on the midpoint of the panel edge, tilted along it", () => {
    const [z0, y0] = [0.205, 1.115];
    const [z1, y1] = [0.37, 1.015];
    expect(PANEL.position[1]).toBeCloseTo((y0 + y1) / 2, 4);
    expect(PANEL.position[2]).toBeCloseTo((z0 + z1) / 2, 4);
    expect(PANEL.rotationX).toBeCloseTo(Math.atan2(y0 - y1, z1 - z0), 2);
    expect(PANEL.depth).toBeCloseTo(Math.hypot(z1 - z0, y1 - y0), 3);
  });
});

describe("screenBulge", () => {
  it("is 0.018 at the center and 0 on every edge", () => {
    expect(screenBulge(0, 0)).toBeCloseTo(0.018, 10);
    expect(SCREEN.bulge).toBe(0.018);
    for (const [u, v] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
      [1, 1],
      [-1, 0.3],
    ] as const) {
      expect(screenBulge(u, v)).toBeCloseTo(0, 12);
    }
  });

  it("stays within [0, 0.018] and is symmetric", () => {
    fc.assert(
      fc.property(fc.double({ min: -1, max: 1, noNaN: true }), fc.double({ min: -1, max: 1, noNaN: true }), (u, v) => {
        const b = screenBulge(u, v);
        expect(b).toBeGreaterThanOrEqual(0);
        expect(b).toBeLessThanOrEqual(0.018);
        expect(screenBulge(-u, -v)).toBeCloseTo(b, 12);
      }),
    );
  });
});

describe("sideCapUV", () => {
  it("maps the profile bounding box onto [0, 1]²", () => {
    expect(sideCapUV(-0.4, 0)).toEqual([0, 0]);
    const [u, v] = sideCapUV(0.37, 1.86);
    expect(u).toBeCloseTo(1, 10);
    expect(v).toBeCloseTo(1, 10);
  });
});

describe("attractPulse", () => {
  it("stays in [0, 1] and lights at most one button at a time", () => {
    fc.assert(
      fc.property(fc.double({ min: 0, max: 1e4, noNaN: true }), (t) => {
        let lit = 0;
        for (let i = 0; i < 4; i++) {
          const p = attractPulse(t, i, 4);
          expect(p).toBeGreaterThanOrEqual(0);
          expect(p).toBeLessThanOrEqual(1);
          if (p > 0) lit++;
        }
        expect(lit).toBeLessThanOrEqual(1);
      }),
    );
  });

  it("peaks mid-slot in sequence", () => {
    expect(attractPulse(0.16, 0, 4)).toBeCloseTo(1, 5);
    expect(attractPulse(0.48, 1, 4)).toBeCloseTo(1, 5);
    expect(attractPulse(0.48, 0, 4)).toBe(0);
  });
});

describe("joystickTilt", () => {
  it("maps full right/left to ∓0.38 rad and clamps", () => {
    expect(joystickTilt(1)).toBeCloseTo(-JOYSTICK_MAX_TILT, 10);
    expect(joystickTilt(-1)).toBeCloseTo(JOYSTICK_MAX_TILT, 10);
    expect(joystickTilt(5)).toBeCloseTo(-0.38, 10);
    expect(Math.abs(joystickTilt(0))).toBe(0);
    expect(Math.abs(joystickTilt(Number.NaN))).toBe(0);
  });
});

describe("panel layout (Requirement 26)", () => {
  it("fire-only pulses FIRE then 1P in two slots", () => {
    expect(pulseOrderFor("fire-only")).toEqual(["green", "start"]);
  });
  it("three-button keeps the four-slot order", () => {
    expect(pulseOrderFor("three-button")).toEqual(["purple", "green", "orange", "start"]);
  });
  it("fire-only FIRE cap is 0.022 m and fits inside its ring", () => {
    expect(PANEL_FIRE_ONLY.capRadius).toBe(0.022);
    expect(PANEL_FIRE_ONLY.ringRadius).toBeGreaterThan(PANEL_FIRE_ONLY.capRadius);
  });
});

describe("marquee glow (Requirement 27.14-27.15)", () => {
  it("uses emissive 1.15 and one restrained glow pass", () => {
    expect(MARQUEE.emissiveIntensity).toBe(1.15);
    expect(MARQUEE_GLOW.blur).toBe(14);
    expect(MARQUEE_GLOW.alpha).toBeLessThanOrEqual(0.55);
    expect(MARQUEE_GLOW.alpha).toBeGreaterThan(0);
  });
});
