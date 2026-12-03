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
  PANEL_STRIPES,
  HELP_BUTTON,
  fireOnlyPanelShapes,
  panelClearances,
  shapeGap,
  stripeXAt,
  attractPulse,
  helpEmissive,
  helpPressAmount,
  joystickTilt,
  pulseOrderFor,
  screenBulge,
  sideCapUV,
  STICK_WIGGLE,
  stickWiggle,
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

describe("panel layout (Requirements 26, 47)", () => {
  it("fire-only pulses only FIRE (no 1P button)", () => {
    expect(pulseOrderFor("fire-only")).toEqual(["green"]);
  });
  it("three-button keeps the four-slot order", () => {
    expect(pulseOrderFor("three-button")).toEqual(["purple", "green", "orange", "start"]);
  });
  it("fire-only FIRE cap is 0.022 m and fits inside its ring", () => {
    expect(PANEL_FIRE_ONLY.capRadius).toBe(0.022);
    expect(PANEL_FIRE_ONLY.ringRadius).toBeGreaterThan(PANEL_FIRE_ONLY.capRadius);
  });
  it("FIRE moves 3-4 cm left of 0.07 and the hero stripes move by the same amount", () => {
    const shift = 0.07 - PANEL_FIRE_ONLY.fireX;
    expect(PANEL_FIRE_ONLY.fireX).toBe(0.035);
    expect(shift).toBeGreaterThanOrEqual(0.03);
    expect(shift).toBeLessThanOrEqual(0.04);
    for (let i = 0; i < PANEL_STRIPES.count; i++) {
      for (const z of [-PANEL.depth / 2, 0, PANEL.depth / 2]) {
        expect(stripeXAt(i, z, "three-button") - stripeXAt(i, z, "fire-only")).toBeCloseTo(shift, 9);
      }
    }
  });
  it("dead-cabinet stripes keep their original art positions", () => {
    // Original painter: u from u0 - 0.004 at v = 1.04 to u0 + 0.094 at v = -0.04.
    for (let i = 0; i < 3; i++) {
      const u0 = 0.695 + i * 0.035;
      const zFront = 1.04 * PANEL.depth - PANEL.depth / 2;
      const zBack = -0.04 * PANEL.depth - PANEL.depth / 2;
      expect(stripeXAt(i, zFront, "three-button")).toBeCloseTo((u0 - 0.004) * PANEL.width - PANEL.width / 2, 9);
      expect(stripeXAt(i, zBack, "three-button")).toBeCloseTo((u0 + 0.094) * PANEL.width - PANEL.width / 2, 9);
    }
  });
  it("HELP label has at least 1 cm of clear panel before the nearest stripe", () => {
    expect(panelClearances("fire-only").helpLabelToStripe).toBeGreaterThanOrEqual(0.01);
  });
  it("no two panel elements come within 0.5 cm, and all sit inside the panel", () => {
    const c = panelClearances("fire-only");
    expect(c.minPairGap).toBeGreaterThanOrEqual(0.005);
    expect(c.minEdgeGap).toBeGreaterThan(0);
    const names = fireOnlyPanelShapes().map((s) => s.name);
    expect(names).toEqual([
      "joystickRing",
      "fireRing",
      "helpRing",
      "moveLabel",
      "fireLabel",
      "helpLabel",
      "stripe0",
      "stripe1",
      "stripe2",
    ]);
  });
  it("labels sit under (in front of) their controls", () => {
    const by = Object.fromEntries(fireOnlyPanelShapes().map((s) => [s.name, s]));
    const move = by.moveLabel!, fire = by.fireLabel!, help = by.helpLabel!;
    if (move.kind !== "box" || fire.kind !== "box" || help.kind !== "box") throw new Error("labels are boxes");
    expect(move.x).toBe(PANEL.joystickX);
    expect(fire.x).toBe(PANEL_FIRE_ONLY.fireX);
    expect(help.x).toBe(HELP_BUTTON.x);
    expect(move.z).toBeGreaterThan(PANEL.rowZ);
    expect(fire.z).toBeGreaterThan(PANEL.rowZ);
    expect(help.z).toBeGreaterThan(HELP_BUTTON.z);
  });
  it("shapeGap detects overlap and touching", () => {
    const a = { kind: "circle", name: "a", x: 0, z: 0, r: 0.01 } as const;
    const b = { kind: "circle", name: "b", x: 0.02, z: 0, r: 0.01 } as const;
    expect(shapeGap(a, b)).toBeCloseTo(0, 12);
    const box = { kind: "box", name: "c", x: 0, z: 0, hw: 0.02, hz: 0.005 } as const;
    expect(shapeGap(a, box)).toBeLessThan(0);
    const band = { kind: "band", name: "d", a: 0.03, k: 0, hw: 0.005 } as const;
    expect(shapeGap(box, band)).toBeCloseTo(0.005, 12);
    expect(shapeGap(band, a)).toBeCloseTo(0.015, 12);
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

describe("help button (Requirement 30.1)", () => {
  const dist = (ax: number, az: number, bx: number, bz: number): number => Math.hypot(ax - bx, az - bz);
  it("sits at the former 1P position (0.25, -0.055), radius 0.014", () => {
    expect([HELP_BUTTON.x, HELP_BUTTON.z, HELP_BUTTON.radius]).toEqual([0.25, -0.055, 0.014]);
    expect([HELP_BUTTON.x, HELP_BUTTON.z]).toEqual([...PANEL.startButton]);
    const r = HELP_BUTTON.ringRadius;
    expect(dist(HELP_BUTTON.x, HELP_BUTTON.z, PANEL_FIRE_ONLY.fireX, PANEL.rowZ)).toBeGreaterThan(r + PANEL_FIRE_ONLY.ringRadius);
    expect(dist(HELP_BUTTON.x, HELP_BUTTON.z, PANEL.joystickX, PANEL.rowZ)).toBeGreaterThan(r + 0.032);
  });
  it("press goes down then springs back, within [0, 1]", () => {
    fc.assert(
      fc.property(fc.double({ min: -1, max: 1, noNaN: true }), (t) => {
        const p = helpPressAmount(t, 0.16, 0.3);
        expect(p).toBeGreaterThanOrEqual(0);
        expect(p).toBeLessThanOrEqual(1);
      }),
    );
    expect(helpPressAmount(0.048, 0.16, 0.3)).toBeCloseTo(1, 6);
    expect(helpPressAmount(0.16, 0.16, 0.3)).toBe(0);
    expect(helpPressAmount(Number.POSITIVE_INFINITY, 0.16, 0.3)).toBe(0);
  });
  it("glow rises on hover and pulses while open", () => {
    const c = { idleEmissive: 0.3, hoverEmissive: 0.6, openEmissive: 1.1, openPulse: 0.35, openPulseSeconds: 2.4 };
    expect(helpEmissive(true, false, 0, c)).toBeGreaterThan(helpEmissive(false, false, 0, c));
    expect(helpEmissive(false, true, 0.6, c)).toBeCloseTo(1.45, 6);
    expect(helpEmissive(false, true, 1.8, c)).toBeCloseTo(0.75, 6);
    expect(Number.isFinite(helpEmissive(false, true, Number.NaN, c))).toBe(true);
  });
});

describe("Property 38: joystick wiggle is bounded and settles (Validates: Requirements 49.3)", () => {
  it("is finite, at most 0.15 rad, and 0 before the click, from 0.4 s on, and for non-finite t", () => {
    const tArb = fc.oneof(
      fc.double({ min: -2, max: 2 }),
      fc.double({ min: 0, max: 0.4, noNaN: true }),
      fc.constantFrom(Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, 0.4, -0, 0),
    );
    fc.assert(
      fc.property(tArb, (t) => {
        const w = stickWiggle(t);
        expect(Number.isFinite(w)).toBe(true);
        expect(Math.abs(w)).toBeLessThanOrEqual(0.15);
        if (!Number.isFinite(t) || t < 0 || t >= 0.4) expect(w).toBe(0);
      }),
      { numRuns: 300 },
    );
  });

  it("actually wiggles inside the window and fades toward rest", () => {
    expect(STICK_WIGGLE.seconds).toBeLessThanOrEqual(0.4);
    const quarter = 1 / (4 * STICK_WIGGLE.hz);
    expect(stickWiggle(quarter)).toBeGreaterThan(0.08);
    expect(Math.abs(stickWiggle(quarter + 2 / STICK_WIGGLE.hz))).toBeLessThan(stickWiggle(quarter));
  });
});
