import { describe, expect, it } from "vitest";
import fc from "fast-check";
import type { GameEvent } from "../game/types";
import { DENIED, MASTER, SOUNDS, noteFreq, soundDuration, soundForEvent, type ToneVoice } from "./sfxSpec";

const ALL_KINDS: GameEvent["kind"][] = [
  "coin", "shoot", "kill", "skullHit", "playerHit", "waveStart", "gameOver", "explosionFlash", "helpToggle",
  "shiftBegins", "initialsStart", "initialsTick", "hiscoreEntered",
];

const tones = (id: keyof typeof SOUNDS): ToneVoice[] =>
  SOUNDS[id].filter((v): v is ToneVoice => v.type === "tone");

describe("noteFreq", () => {
  it("matches reference pitches", () => {
    expect(noteFreq("A4")).toBeCloseTo(440, 6);
    expect(noteFreq("B5")).toBeCloseTo(987.77, 2);
    expect(noteFreq("E6")).toBeCloseTo(1318.51, 2);
    expect(noteFreq("C4")).toBeCloseTo(261.63, 2);
    expect(noteFreq("C#4")).toBeCloseTo(noteFreq("Db4"), 9);
    expect(noteFreq("H2")).toBeNaN();
  });

  it("doubles every octave", () => {
    fc.assert(
      fc.property(fc.constantFrom("C", "D", "E", "F", "G", "A", "B"), fc.integer({ min: 0, max: 7 }), (n, o) => {
        expect(noteFreq(`${n}${o + 1}`) / noteFreq(`${n}${o}`)).toBeCloseTo(2, 9);
      }),
    );
  });
});

describe("event mapping", () => {
  it("gives every sounding event a sound and keeps explosionFlash (and the pen-scored hiscoreEntered) silent", () => {
    for (const k of ALL_KINDS) {
      const id = soundForEvent(k);
      if (k === "explosionFlash" || k === "hiscoreEntered") expect(id).toBeNull();
      else if (k === "initialsStart") expect(id).toBe("newHigh");
      else if (k === "initialsTick") expect(id).toBe("letterTick");
      else if (k === "helpToggle") expect(id).toBe("helpClick");
      else if (k === "shiftBegins") expect(id).toBe("shiftTone");
      else {
        expect(id).toBe(k);
        expect(SOUNDS[id!].length).toBeGreaterThan(0);
      }
    }
  });
});

describe("sound shapes (brief §11)", () => {
  it("coin is B5 then E6 square blips", () => {
    const [a, b] = tones("coin");
    expect(a!.wave).toBe("square");
    expect(b!.wave).toBe("square");
    expect(a!.freq).toBeCloseTo(987.77, 2);
    expect(b!.freq).toBeCloseTo(1318.51, 2);
    expect(b!.start).toBeGreaterThanOrEqual(a!.start + a!.dur - 1e-9);
  });

  it("shoot is a falling square chirp 1400 -> 380 Hz", () => {
    const [s] = tones("shoot");
    expect(s).toMatchObject({ wave: "square", freq: 1400, freqEnd: 380 });
  });

  it("kill is a noise pop plus a falling triangle", () => {
    expect(SOUNDS.kill.some((v) => v.type === "noise")).toBe(true);
    const tri = tones("kill").find((t) => t.wave === "triangle")!;
    expect(tri.freqEnd!).toBeLessThan(tri.freq);
  });

  it("skull hit is a short clank", () => {
    expect(soundDuration("skullHit")).toBeLessThanOrEqual(0.1);
  });

  it("player hit is low noise plus a falling sawtooth", () => {
    const n = SOUNDS.playerHit.find((v) => v.type === "noise")!;
    expect(n).toMatchObject({ filter: "lowpass" });
    const saw = tones("playerHit").find((t) => t.wave === "sawtooth")!;
    expect(saw.freqEnd!).toBeLessThan(saw.freq);
  });

  it("wave start is a rising four-note arpeggio", () => {
    const t = tones("waveStart");
    expect(t).toHaveLength(4);
    for (let i = 1; i < 4; i++) {
      expect(t[i]!.freq).toBeGreaterThan(t[i - 1]!.freq);
      expect(t[i]!.start).toBeGreaterThan(t[i - 1]!.start);
    }
  });

  it("game over is a falling four-note triangle melody", () => {
    const t = tones("gameOver");
    expect(t).toHaveLength(4);
    for (let i = 0; i < 4; i++) expect(t[i]!.wave).toBe("triangle");
    for (let i = 1; i < 4; i++) {
      expect(t[i]!.freq).toBeLessThan(t[i - 1]!.freq);
      expect(t[i]!.start).toBeGreaterThan(t[i - 1]!.start);
    }
  });

  it("every voice has a positive, finite envelope and modest gain", () => {
    for (const voices of Object.values(SOUNDS)) {
      for (const v of voices) {
        expect(v.dur).toBeGreaterThan(0);
        expect(v.start).toBeGreaterThanOrEqual(0);
        expect(v.gain).toBeGreaterThan(0);
        expect(v.gain).toBeLessThanOrEqual(1);
        expect(Number.isFinite(v.freq) && v.freq > 0).toBe(true);
      }
    }
  });

  it("master routes through a 3.8 kHz lowpass at moderate volume", () => {
    expect(MASTER.lowpassHz).toBe(3800);
    expect(MASTER.gain).toBeLessThanOrEqual(0.5);
  });

  it("help click is a short synthesized click with a release tick", () => {
    const v = SOUNDS.helpClick;
    expect(v.some((x) => x.type === "noise" && x.start === 0)).toBe(true);
    expect(v.some((x) => x.type === "noise" && x.start > 0.05)).toBe(true);
    expect(soundDuration("helpClick")).toBeLessThan(0.15);
  });
  it("the night-shift tone is low, long and synthesized (Requirement 35.6)", () => {
    const t = tones("shiftTone");
    expect(t.length).toBeGreaterThan(0);
    for (const v of t) expect(v.freq).toBeLessThan(200);
    expect(soundDuration("shiftTone")).toBeGreaterThan(2);
    expect(soundDuration("shiftTone")).toBeLessThanOrEqual(3);
  });
});

describe("DENIED buzz (Requirement 49.4)", () => {
  it("is short, low, and at a finite modest gain", () => {
    expect(DENIED.seconds).toBeGreaterThan(0);
    expect(DENIED.seconds).toBeLessThanOrEqual(0.25);
    expect(DENIED.freqs.length).toBeGreaterThan(0);
    for (const f of DENIED.freqs) {
      expect(f).toBeGreaterThan(40);
      expect(f).toBeLessThan(200);
    }
    expect(DENIED.lowpassHz).toBeLessThanOrEqual(1000);
    expect(Number.isFinite(DENIED.gain)).toBe(true);
    expect(DENIED.gain).toBeGreaterThan(0);
    expect(DENIED.gain).toBeLessThanOrEqual(0.3);
  });
});
