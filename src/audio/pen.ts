// The ballpoint scratch for the HiScore_Note reveal (feature brief 2 §6,
// Requirement 36.10). Fully synthesized: short band-passed noise strokes with
// uneven gaps and pressure over the reveal time, quiet, joining the engine's
// master chain (cabinet lowpass + compressor) through the hero speaker panner
// (`connectHero`, the note sits on the hero bezel).
//
// The stroke pattern is pure data (`penStrokes`) so it can be tested; `play()`
// only schedules it. Nothing here throws.
import type { AudioEngine } from "./sfx";

export interface PenStroke {
  /** Start offset, s. */
  start: number;
  /** Length, s. */
  dur: number;
  /** Peak gain. */
  gain: number;
  /** Band center, Hz. */
  freq: number;
}

/** Scratch tunables. */
export const PEN = {
  /** Overall level (quiet). */
  gain: 0.12,
  /** Stroke length range, s. */
  strokeMin: 0.035,
  strokeMax: 0.11,
  /** Gap between strokes, s. */
  gapMin: 0.01,
  gapMax: 0.06,
  /** Band center range, Hz (paper hiss). */
  freqMin: 2400,
  freqMax: 4200,
  q: 1.4,
} as const;

/** Deterministic stroke pattern filling `seconds` (strokes never run past it). */
export function penStrokes(seconds: number, seed = 1): PenStroke[] {
  const out: PenStroke[] = [];
  if (!(seconds > 0) || !Number.isFinite(seconds)) return out;
  let s = seed >>> 0 || 1;
  const r = (): number => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
  let t = 0.02;
  while (t < seconds && out.length < 64) {
    const dur = Math.min(PEN.strokeMin + r() * (PEN.strokeMax - PEN.strokeMin), seconds - t);
    if (dur <= 0.005) break;
    out.push({ start: t, dur, gain: PEN.gain * (0.55 + 0.45 * r()), freq: PEN.freqMin + r() * (PEN.freqMax - PEN.freqMin) });
    t += dur + PEN.gapMin + r() * (PEN.gapMax - PEN.gapMin);
  }
  return out;
}

export interface PenScratch {
  /** Schedule a scratch lasting about `seconds` (no-op before audio starts). */
  play(seconds: number): void;
}

export function createPenScratch(engine: AudioEngine): PenScratch {
  let buf: AudioBuffer | null = null;
  let seed = 1;
  return {
    play(seconds: number): void {
      const c = engine.context;
      if (!c || !engine.master || c.state === "closed") return;
      try {
        if (!buf) {
          const len = Math.max(1, Math.floor(c.sampleRate * 0.5));
          buf = c.createBuffer(1, len, c.sampleRate);
          const d = buf.getChannelData(0);
          for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
        }
        const strokes = penStrokes(seconds, seed++);
        const t0 = c.currentTime + 0.02;
        const band = c.createBiquadFilter();
        band.type = "bandpass";
        band.Q.value = PEN.q;
        const g = c.createGain();
        g.gain.setValueAtTime(0, t0);
        const src = c.createBufferSource();
        src.buffer = buf;
        src.loop = true;
        for (const k of strokes) {
          const a = t0 + k.start;
          band.frequency.setValueAtTime(k.freq, a);
          g.gain.setValueAtTime(0, a);
          g.gain.linearRampToValueAtTime(k.gain, a + Math.min(0.012, k.dur * 0.3));
          g.gain.linearRampToValueAtTime(k.gain * 0.6, a + k.dur * 0.7);
          g.gain.linearRampToValueAtTime(0, a + k.dur);
        }
        src.connect(band);
        band.connect(g);
        if (!engine.connectHero(g)) {
          src.disconnect();
          band.disconnect();
          return;
        }
        src.onended = () => {
          src.disconnect();
          band.disconnect();
          g.disconnect();
        };
        src.start(t0);
        src.stop(t0 + seconds + 0.1);
      } catch {
        // Never let audio break the game loop.
      }
    },
  };
}
