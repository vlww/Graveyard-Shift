// Pure sound-effect specifications (brief §11). No Web Audio, no DOM: just
// note frequencies, the event -> sound mapping, and each sound as a list of
// voices with envelope parameters. `sfx.ts` turns these into Web Audio nodes.
import type { GameEvent } from "../game/types";

// -- Notes -------------------------------------------------------------------

const NOTE_INDEX: Record<string, number> = {
  C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11,
};

/**
 * Equal-tempered frequency of a note name like "A4", "C#5", "Bb3"
 * (A4 = 440 Hz). Returns NaN for an unparseable name.
 */
export function noteFreq(name: string): number {
  const m = /^([A-G])([#b]?)(-?\d+)$/.exec(name);
  if (!m) return NaN;
  const base = NOTE_INDEX[m[1]!]!;
  const acc = m[2] === "#" ? 1 : m[2] === "b" ? -1 : 0;
  const octave = Number(m[3]);
  const midi = (octave + 1) * 12 + base + acc;
  return 440 * Math.pow(2, (midi - 69) / 12);
}

// -- Voices ------------------------------------------------------------------

/** An oscillator voice, optionally gliding exponentially from `freq` to `freqEnd`. */
export interface ToneVoice {
  type: "tone";
  wave: "square" | "triangle" | "sawtooth" | "sine";
  /** Start frequency, Hz. */
  freq: number;
  /** End frequency for an exponential glide over `dur`, Hz. */
  freqEnd?: number;
  /** Offset from the sound's start time, s. */
  start: number;
  /** Envelope length (attack + exponential decay), s. */
  dur: number;
  /** Peak gain. */
  gain: number;
}

/** A burst from the shared white-noise buffer through one biquad filter. */
export interface NoiseVoice {
  type: "noise";
  filter: "lowpass" | "highpass" | "bandpass";
  /** Filter cutoff / centre frequency, Hz. */
  freq: number;
  q: number;
  start: number;
  dur: number;
  gain: number;
}

export type Voice = ToneVoice | NoiseVoice;

export type SoundId =
  | "coin"
  | "shoot"
  | "kill"
  | "skullHit"
  | "playerHit"
  | "waveStart"
  | "gameOver"
  | "helpClick"
  | "shiftTone"
  | "newHigh"
  | "letterTick";

/** Envelope attack time shared by all voices, s (avoids clicks). */
export const ATTACK = 0.004;
/** Level the exponential decay ends at (exponential ramps cannot reach 0). */
export const ENV_FLOOR = 0.0001;
/** Extra time a source runs after its envelope ends before it stops, s. */
export const STOP_PAD = 0.02;

/** Master chain parameters ("speaker inside a cabinet"). */
export const MASTER = {
  gain: 0.35,
  lowpassHz: 3800,
  lowpassQ: 0.7,
} as const;

function arpeggio(
  notes: readonly string[],
  wave: ToneVoice["wave"],
  step: number,
  gain: number,
): ToneVoice[] {
  return notes.map((n, i) => ({
    type: "tone",
    wave,
    freq: noteFreq(n),
    start: i * step,
    dur: step * 1.15,
    gain,
  }));
}

/** Every sound as data. Frequencies are in Hz, times in seconds. */
export const SOUNDS: Readonly<Record<SoundId, readonly Voice[]>> = {
  coin: [
    { type: "tone", wave: "square", freq: noteFreq("B5"), start: 0, dur: 0.07, gain: 0.22 },
    { type: "tone", wave: "square", freq: noteFreq("E6"), start: 0.07, dur: 0.12, gain: 0.22 },
  ],
  shoot: [
    { type: "tone", wave: "square", freq: 1400, freqEnd: 380, start: 0, dur: 0.1, gain: 0.09 },
  ],
  kill: [
    { type: "noise", filter: "bandpass", freq: 1800, q: 0.8, start: 0, dur: 0.12, gain: 0.6 },
    { type: "tone", wave: "triangle", freq: 600, freqEnd: 120, start: 0, dur: 0.25, gain: 0.3 },
  ],
  skullHit: [
    // Two square partials at an inharmonic ratio (x2.76) plus a tick of
    // highpassed noise read as a short metallic clank.
    { type: "tone", wave: "square", freq: 520, start: 0, dur: 0.08, gain: 0.12 },
    { type: "tone", wave: "triangle", freq: 520 * 2.76, start: 0, dur: 0.06, gain: 0.14 },
    { type: "noise", filter: "highpass", freq: 3000, q: 0.7, start: 0, dur: 0.03, gain: 0.25 },
  ],
  playerHit: [
    { type: "noise", filter: "lowpass", freq: 420, q: 0.9, start: 0, dur: 0.4, gain: 0.8 },
    { type: "tone", wave: "sawtooth", freq: 220, freqEnd: 40, start: 0, dur: 0.5, gain: 0.25 },
  ],
  waveStart: arpeggio(["C5", "E5", "G5", "C6"], "square", 0.09, 0.14),
  gameOver: arpeggio(["G4", "E4", "C4", "G3"], "triangle", 0.25, 0.32),
  // The help button (Requirement 30.3): a plastic arcade-button click. A
  // bright noise tick and a short low "thock" on the press, then a fainter
  // tick when the plunger springs back ~90 ms later.
  helpClick: [
    { type: "noise", filter: "highpass", freq: 2600, q: 0.8, start: 0, dur: 0.018, gain: 0.32 },
    { type: "tone", wave: "triangle", freq: 210, freqEnd: 95, start: 0, dur: 0.045, gain: 0.2 },
    { type: "noise", filter: "bandpass", freq: 3400, q: 1.2, start: 0.09, dur: 0.012, gain: 0.18 },
  ],
  // "YOUR SHIFT / HAS BEGUN" (Requirement 35.6): a low, slightly sour tone
  // under the 3 s intro. A 55 Hz sine for weight, a triangle on A2 that sags
  // flat as it decays, a quiet sawtooth near the fifth entering later (it
  // beats against the sagging A2), and a soft low noise rumble.
  // NEW HIGH SCORE (Requirement 36.8): a bright rising square fanfare with a
  // last held note, classic arcade style.
  newHigh: [
    ...arpeggio(["E5", "G5", "C6", "E6"], "square", 0.08, 0.12),
    { type: "tone", wave: "square", freq: noteFreq("G6"), start: 0.32, dur: 0.32, gain: 0.1 },
  ],
  // A letter cycles or the slot cursor moves: one tiny square blip.
  letterTick: [{ type: "tone", wave: "square", freq: noteFreq("A5"), start: 0, dur: 0.035, gain: 0.08 }],
  shiftTone: [
    { type: "tone", wave: "sine", freq: noteFreq("A1"), start: 0, dur: 2.9, gain: 0.34 },
    { type: "tone", wave: "triangle", freq: noteFreq("A2"), freqEnd: noteFreq("A2") * 0.94, start: 0.05, dur: 2.8, gain: 0.26 },
    { type: "tone", wave: "sawtooth", freq: noteFreq("A2") * 1.497, freqEnd: noteFreq("A2") * 1.46, start: 0.6, dur: 2.2, gain: 0.05 },
    { type: "noise", filter: "lowpass", freq: 160, q: 0.7, start: 0, dur: 2.6, gain: 0.22 },
  ],
};

/**
 * The "denied" buzz for clicks on the painted joystick and FIRE button
 * (polish brief 3 §4, Requirement 49.4): two detuned low square waves (they
 * beat at 6 Hz) through a 600 Hz lowpass, 0.18 s. Played by `audio.denied()`,
 * not by a game event, since the click never reaches the sim.
 */
export const DENIED = {
  freqs: [98, 104],
  type: "square",
  lowpassHz: 600,
  seconds: 0.18,
  gain: 0.12,
} as const;

/** Which sound a game event plays; null for silent events (explosionFlash). */
export function soundForEvent(kind: GameEvent["kind"]): SoundId | null {
  switch (kind) {
    case "coin":
    case "shoot":
    case "kill":
    case "skullHit":
    case "playerHit":
    case "waveStart":
    case "gameOver":
      return kind;
    case "helpToggle":
      return "helpClick";
    case "shiftBegins":
      return "shiftTone";
    case "initialsStart":
      return "newHigh";
    case "initialsTick":
      return "letterTick";
    // The pen scratch plays from src/audio/pen.ts with the note's reveal.
    case "hiscoreEntered":
    case "explosionFlash":
      return null;
  }
}

/** Total length of a sound (latest voice end), s. */
export function soundDuration(id: SoundId): number {
  let end = 0;
  for (const v of SOUNDS[id]) end = Math.max(end, v.start + v.dur);
  return end;
}
