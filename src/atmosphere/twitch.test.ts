import { describe, expect, it } from "vitest";
import fc from "fast-check";

import { JOYSTICK_TWITCH as JT } from "./config";
import {
  createTwitchState,
  forceTwitch,
  nextTwitchInterval,
  releaseTwitch,
  stepTwitch,
  twitchAngle,
  twitchDuration,
  twitchProfile,
  twitchTotal,
} from "./twitch";

const EPS = 1e-9;
const anyDraw = fc.oneof(
  fc.double({ min: 0, max: 1, noNaN: true }),
  fc.constantFrom(Number.NaN, Infinity, -Infinity, -0.5, 1.5),
);

interface Twitch {
  start: number;
  end: number;
  index: number;
  angle: number;
  duration: number;
  repeat: boolean;
}

/** Run the scheduler for `seconds` at a fixed step, recording each twitch. */
function simulate(seed: number, count: number, night: boolean, seconds: number, dt: number) {
  const s = createTwitchState(seed, count, night);
  const twitches: Twitch[] = [];
  const intervals: number[] = [s.lastInterval];
  let open: Twitch | null = null;
  let maxTilt = 0;
  let finite = true;
  let restAfterEnd = true;
  let lastIntervalSeen = s.lastInterval;
  for (let t = dt; t <= seconds; t += dt) {
    const wasActive = s.index >= 0;
    const pendingRepeat = s.repeatIndex >= 0 && !wasActive;
    stepTwitch(s, dt, night);
    if (s.started >= 0) {
      open = { start: t, end: -1, index: s.started, angle: s.angle, duration: s.duration, repeat: pendingRepeat };
      twitches.push(open);
    }
    if (wasActive && s.index < 0 && open) {
      open.end = t;
      open = null;
      if (s.tiltX !== 0 || s.tiltZ !== 0) restAfterEnd = false;
    }
    if (s.lastInterval !== lastIntervalSeen) {
      lastIntervalSeen = s.lastInterval;
      intervals.push(s.lastInterval);
    }
    const mag = Math.hypot(s.tiltX, s.tiltZ);
    if (!Number.isFinite(s.tiltX) || !Number.isFinite(s.tiltZ)) finite = false;
    if (s.index >= 0) maxTilt = Math.max(maxTilt, mag / s.angle);
  }
  return { twitches, intervals, maxTilt, finite, restAfterEnd };
}

describe("twitch draws", () => {
  it("map any draw into the configured ranges", () => {
    fc.assert(
      fc.property(anyDraw, fc.boolean(), (u, night) => {
        const f = night ? JT.nightIntervalFactor : 1;
        const iv = nextTwitchInterval(u, night);
        expect(iv).toBeGreaterThanOrEqual(JT.intervalMin * f);
        expect(iv).toBeLessThanOrEqual(JT.intervalMax * f);
        const a = twitchAngle(u);
        expect(a).toBeGreaterThanOrEqual(JT.angleMin);
        expect(a).toBeLessThanOrEqual(JT.angleMax);
        const d = twitchDuration(u);
        expect(d).toBeGreaterThanOrEqual(JT.durationMin);
        expect(d).toBeLessThanOrEqual(JT.durationMax);
      }),
      { numRuns: 200 },
    );
  });

  it("uses the brief's numbers", () => {
    expect([JT.intervalMin, JT.intervalMax, JT.nightIntervalFactor]).toEqual([30, 60, 0.5]);
    expect([JT.angleMin, JT.angleMax, JT.durationMin, JT.durationMax]).toEqual([0.12, 0.28, 0.15, 0.35]);
    expect(JT.repeatChance).toBe(0.15);
  });
});

describe("twitchProfile", () => {
  it("snaps out, holds at 1, springs back through a small overshoot, then rests at 0", () => {
    const d = 0.25;
    expect(twitchProfile(0, d)).toBe(0);
    expect(twitchProfile(d * JT.attackShare, d)).toBe(1);
    expect(twitchProfile(d, d)).toBe(1);
    expect(twitchProfile(twitchTotal(d), d)).toBe(0);
    expect(twitchProfile(twitchTotal(d) + 5, d)).toBe(0);
    let min = 1;
    for (let i = 0; i <= 1000; i++) min = Math.min(min, twitchProfile(d + (JT.springSeconds * i) / 1000, d));
    expect(min).toBeLessThan(0); // there is an overshoot
    expect(min).toBeGreaterThanOrEqual(-JT.overshootMax);
  });

  it("is finite and within [-overshootMax, 1] for any input", () => {
    fc.assert(
      fc.property(fc.double(), fc.double(), (t, d) => {
        const v = twitchProfile(t, d);
        expect(Number.isFinite(v)).toBe(true);
        expect(v).toBeLessThanOrEqual(1);
        expect(v).toBeGreaterThanOrEqual(-JT.overshootMax);
      }),
      { numRuns: 300 },
    );
  });
});

describe("stepTwitch", () => {
  // Feature: graveyard-shift, Property 34: Joystick-twitch schedule stays within its configured bounds
  // **Validates: Requirements 37.1, 37.2**
  it("Property 34: intervals (halved at night), tilts and durations stay in bounds; spring-back returns to 0", () => {
    const dt = 1 / 30;
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 0xffffffff }), fc.boolean(), fc.integer({ min: 1, max: 6 }), (seed, night, count) => {
        const f = night ? JT.nightIntervalFactor : 1;
        const { twitches, intervals, maxTilt, finite, restAfterEnd } = simulate(seed, count, night, 400 * f, dt);
        expect(finite).toBe(true);
        expect(restAfterEnd).toBe(true);
        expect(maxTilt).toBeLessThanOrEqual(1 + EPS);
        for (const iv of intervals) {
          expect(iv).toBeGreaterThanOrEqual(JT.intervalMin * f);
          expect(iv).toBeLessThanOrEqual(JT.intervalMax * f);
        }
        expect(twitches.length).toBeGreaterThan(0);
        for (let i = 0; i < twitches.length; i++) {
          const tw = twitches[i]!;
          expect(tw.index).toBeGreaterThanOrEqual(0);
          expect(tw.index).toBeLessThan(count);
          expect(tw.angle).toBeGreaterThanOrEqual(JT.angleMin);
          expect(tw.angle).toBeLessThanOrEqual(JT.angleMax);
          expect(tw.duration).toBeGreaterThanOrEqual(JT.durationMin);
          expect(tw.duration).toBeLessThanOrEqual(JT.durationMax);
          const prev = twitches[i - 1];
          if (!prev || prev.end < 0) continue;
          const idle = tw.start - prev.end;
          if (tw.repeat) {
            // An immediate repeat on the same machine, never a chain of three.
            expect(tw.index).toBe(prev.index);
            expect(prev.repeat).toBe(false);
            expect(idle).toBeLessThanOrEqual(JT.repeatGap + 2 * dt);
          } else {
            expect(idle).toBeGreaterThanOrEqual(JT.intervalMin * f - 2 * dt);
            expect(idle).toBeLessThanOrEqual(JT.intervalMax * f + 2 * dt);
          }
        }
      }),
      { numRuns: 100 },
    );
  });

  it("repeats about 15% of the time", () => {
    const { twitches } = simulate(12345, 4, true, 40000, 0.05);
    const firsts = twitches.filter((t) => !t.repeat).length;
    const repeats = twitches.filter((t) => t.repeat).length;
    expect(firsts).toBeGreaterThan(1000);
    expect(repeats / firsts).toBeGreaterThan(0.11);
    expect(repeats / firsts).toBeLessThan(0.19);
  });

  it("twitches about twice as often in the night window", () => {
    const day = simulate(7, 4, false, 20000, 0.1).twitches.length;
    const night = simulate(7, 4, true, 20000, 0.1).twitches.length;
    expect(night / day).toBeGreaterThan(1.8);
    expect(night / day).toBeLessThan(2.2);
  });

  it("freezes with dt = 0 (help pause) and ignores bad dt", () => {
    const s = createTwitchState(3, 4);
    forceTwitch(s, 2);
    stepTwitch(s, 0.05, false);
    const x = s.tiltX;
    const z = s.tiltZ;
    for (const bad of [0, Number.NaN, -1, Infinity]) {
      stepTwitch(s, bad, false);
      expect(s.tiltX).toBe(x);
      expect(s.tiltZ).toBe(z);
      expect(s.index).toBe(2);
    }
  });

  it("forceTwitch reports the start once, holds at full tilt, and springs back after release", () => {
    const s = createTwitchState(9, 4);
    forceTwitch(s, 1, true);
    forceTwitch(s, 9, true); // out of range: ignored
    stepTwitch(s, 0.01, false);
    expect(s.started).toBe(1);
    stepTwitch(s, 0.01, false);
    expect(s.started).toBe(-1);
    for (let i = 0; i < 100; i++) stepTwitch(s, 0.05, false);
    expect(s.index).toBe(1);
    expect(Math.hypot(s.tiltX, s.tiltZ)).toBeCloseTo(s.angle, 9);
    releaseTwitch(s);
    for (let i = 0; i < 20; i++) stepTwitch(s, 0.05, false);
    expect(s.index).toBe(-1);
    expect(s.tiltX).toBe(0);
    expect(s.tiltZ).toBe(0);
  });

  it("does nothing with no dead machines", () => {
    const s = createTwitchState(1, 0);
    for (let i = 0; i < 2000; i++) {
      stepTwitch(s, 0.1, false);
      expect(s.started).toBe(-1);
    }
    expect(s.tiltX).toBe(0);
  });
});
