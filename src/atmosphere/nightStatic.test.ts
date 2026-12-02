import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { NIGHT_MACHINE as NM } from "./config";
import {
  createNightStaticState,
  showNightFace,
  stepNightStatic,
  surgeNightStatic,
} from "./nightStatic";

const seedArb = fc.integer({ min: 0, max: 0xffffffff });
/** Any dt, including bad values the step must treat as 0. */
const dtArb = fc.oneof(
  { weight: 8, arbitrary: fc.double({ min: 0, max: 0.05, noNaN: true }) },
  { weight: 1, arbitrary: fc.constantFrom(Number.NaN, Infinity, -Infinity, -0.1, 0, 2) },
);
const stepArb = fc.tuple(dtArb, fc.integer({ min: 0, max: 40 }).map((n) => n === 0));

describe("Night_Machine scheduler (Requirement 35.3-35.5)", () => {
  // **Validates: Requirements 35.3, 35.4, 35.5**
  it("every output stays finite and inside its range for any seed, dt, surge and Reduce_Flashing", () => {
    fc.assert(
      fc.property(seedArb, fc.boolean(), fc.array(stepArb, { minLength: 1, maxLength: 300 }), (seed, rf, steps) => {
        const s = createNightStaticState(seed);
        for (const [dt, hit] of steps) {
          if (hit) surgeNightStatic(s);
          const o = stepNightStatic(s, dt, rf);
          for (const v of [o.brightness, o.face, o.marquee, o.roll, o.surge]) expect(Number.isFinite(v)).toBe(true);
          expect(o.brightness).toBeGreaterThanOrEqual(0);
          expect(o.brightness).toBeLessThanOrEqual(1 + NM.surgeGain);
          expect(o.face).toBeGreaterThanOrEqual(0);
          expect(o.face).toBeLessThanOrEqual(1);
          expect(o.marquee).toBeGreaterThanOrEqual(0);
          expect(o.marquee).toBeLessThanOrEqual(NM.marqueeLevel);
          expect(o.roll).toBeGreaterThanOrEqual(0);
          expect(o.roll).toBeLessThan(1);
          expect(o.surge).toBeGreaterThanOrEqual(0);
          expect(o.surge).toBeLessThanOrEqual(1);
          // Without Reduce_Flashing a dropout is black (bar a surge).
          if (!rf && o.dropout && o.surge === 0) expect(o.brightness).toBe(0);
          // With Reduce_Flashing it never goes fully dark.
          if (rf) expect(o.brightness).toBeLessThanOrEqual(1 + NM.reduceSurgeGain);
        }
      }),
      { numRuns: 150 },
    );
  });

  // **Validates: Requirements 35.3**
  it("the ghost face appears every 15-30 s for about 0.5 s, and dropouts stay within their bounds", () => {
    fc.assert(
      fc.property(seedArb, fc.boolean(), (seed, rf) => {
        const dt = 1 / 60;
        const s = createNightStaticState(seed);
        let t = 0;
        let faceOn = false;
        let faceStart = -1;
        let lastFaceStart = -1;
        let dropStart = -1;
        let lastDropEnd = 0;
        let faces = 0;
        for (let i = 0; i < 60 * 95; i++) {
          const o = stepNightStatic(s, dt, rf);
          t += dt;
          const on = s.faceT >= 0;
          if (on && !faceOn) {
            faceStart = t;
            faces++;
            if (lastFaceStart >= 0) {
              const gap = faceStart - lastFaceStart;
              expect(gap).toBeGreaterThanOrEqual(NM.faceIntervalMin + NM.faceSeconds - 2 * dt);
              expect(gap).toBeLessThanOrEqual(NM.faceIntervalMax + NM.faceSeconds + 2 * dt);
            } else {
              expect(faceStart).toBeGreaterThanOrEqual(NM.faceIntervalMin - 2 * dt);
              expect(faceStart).toBeLessThanOrEqual(NM.faceIntervalMax + 2 * dt);
            }
            lastFaceStart = faceStart;
          }
          if (!on && faceOn) expect(t - faceStart).toBeLessThanOrEqual(NM.faceSeconds + 2 * dt);
          faceOn = on;
          if (o.dropout && dropStart < 0) {
            dropStart = t;
            expect(t - lastDropEnd).toBeGreaterThanOrEqual(NM.dropoutGapMin - 2 * dt);
            expect(t - lastDropEnd).toBeLessThanOrEqual(NM.dropoutGapMax + 2 * dt);
          } else if (!o.dropout && dropStart >= 0) {
            expect(t - dropStart).toBeGreaterThanOrEqual(NM.dropoutMin - 2 * dt);
            expect(t - dropStart).toBeLessThanOrEqual(NM.dropoutMax + 2 * dt);
            dropStart = -1;
            lastDropEnd = t;
          }
        }
        // 95 s always contains at least 3 faces (first by 30 s, then <= 30.5 s apart).
        expect(faces).toBeGreaterThanOrEqual(3);
      }),
      { numRuns: 100 },
    );
  });

  it("a player hit surges the static above its normal level, then decays", () => {
    const s = createNightStaticState(7);
    for (let i = 0; i < 10; i++) stepNightStatic(s, 0.016, false);
    surgeNightStatic(s);
    const o = stepNightStatic(s, 0.016, false);
    expect(o.surge).toBeGreaterThan(0.9);
    expect(o.brightness).toBeGreaterThan(1);
    for (let i = 0; i < 60; i++) stepNightStatic(s, 0.016, false);
    expect(s.out.surge).toBe(0);
  });

  it("showNightFace shows the face now; marquee glows at about 20%", () => {
    const s = createNightStaticState(3);
    showNightFace(s);
    let peak = 0;
    let mq = 0;
    for (let i = 0; i < 40; i++) {
      const o = stepNightStatic(s, 0.016, false);
      peak = Math.max(peak, o.face);
      mq = Math.max(mq, o.marquee);
    }
    expect(peak).toBeGreaterThan(0.9);
    expect(mq).toBeGreaterThan(0.1);
    expect(mq).toBeLessThanOrEqual(NM.marqueeLevel);
  });
});
