import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { charJitter, noteDisplacement, noteLine, noteScore, revealProgress } from "./hiscoreNoteMath";
import { HISCORE_NOTE } from "../atmosphere/config";

const shape = { curl: HISCORE_NOTE.curl, cornerLift: HISCORE_NOTE.cornerLift, crumple: HISCORE_NOTE.crumple };

describe("note paper displacement", () => {
  it("taped top corners stay on the bezel; the lower-right corner lifts ~6 mm", () => {
    expect(noteDisplacement(0, 1, shape)).toBeCloseTo(0, 6);
    expect(noteDisplacement(1, 1, shape)).toBeCloseTo(0, 6);
    const corner = noteDisplacement(1, 0, shape);
    expect(corner).toBeGreaterThan(0.0055);
    expect(corner).toBeLessThan(0.0075);
  });

  it("is always finite, non-negative and bounded", () => {
    fc.assert(
      fc.property(fc.double(), fc.double(), (u, v) => {
        const z = noteDisplacement(u, v, shape);
        expect(Number.isFinite(z)).toBe(true);
        expect(z).toBeGreaterThanOrEqual(0);
        expect(z).toBeLessThanOrEqual(shape.curl + shape.cornerLift + shape.crumple);
      }),
      { numRuns: 200 },
    );
  });
});

describe("note text helpers", () => {
  it("formats entries like the brief", () => {
    expect(noteLine(1, { initials: "???", score: 8200 })).toBe("2. ??? 08200");
    expect(noteScore(123456)).toBe("123456");
    expect(noteScore(Number.NaN)).toBe("00000");
  });

  it("jitter is deterministic and bounded", () => {
    const a = charJitter(42, 3, 0.08, 2);
    expect(charJitter(42, 3, 0.08, 2)).toEqual(a);
    expect(Math.abs(a.rot)).toBeLessThanOrEqual(0.08);
    expect(Math.abs(a.dy)).toBeLessThanOrEqual(2);
  });

  it("reveal progress runs 0 -> 1, monotonic, over the reveal time", () => {
    expect(revealProgress(0, 1)).toBe(0);
    expect(revealProgress(1, 1)).toBe(1);
    expect(revealProgress(Number.NaN, 1)).toBe(0);
    let last = 0;
    for (let t = 0; t <= 1.0001; t += 0.01) {
      const p = revealProgress(t, 1);
      expect(p).toBeGreaterThanOrEqual(last);
      last = p;
    }
  });
});
