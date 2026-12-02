// The figure's breath (feature brief 2 §2 optional scare, Requirement 34.8).
//
// One quiet, low, close breath: band-passed white noise with an inhale swell
// and a longer exhale. Fully synthesized (no audio files). Positional sound
// (§7.2, Requirement 37.7): it plays through an HRTF PannerNode placed close
// to and slightly left of the listener (FIGURE.breath offsets, in the
// listener's frame at the moment it starts), via `engine.connectNearListener`,
// so it joins the room bus and the master chain (cabinet lowpass + compressor).
//
// The caller decides WHEN (play view + station 2 + brownout, once per
// appearance); `play()` only schedules the sound. Nothing here throws.
import { FIGURE } from "../atmosphere/config";
import type { AudioEngine } from "./sfx";

export interface Breath {
  /** Schedule one breath now (no-op before audio starts). */
  play(): void;
}

export function createBreath(engine: AudioEngine): Breath {
  let buf: AudioBuffer | null = null;

  return {
    play(): void {
      const c = engine.context;
      if (!c || !engine.master || c.state === "closed") return;
      try {
        const B = FIGURE.breath;
        const total = B.inSeconds + B.outSeconds;
        if (!buf) {
          const len = Math.max(1, Math.floor(c.sampleRate * (total + 0.2)));
          buf = c.createBuffer(1, len, c.sampleRate);
          const d = buf.getChannelData(0);
          // Slightly brown-ish noise (a leaky integrator) for a softer, airy breath.
          let last = 0;
          for (let i = 0; i < len; i++) {
            last = last * 0.6 + (Math.random() * 2 - 1) * 0.4;
            d[i] = last * 1.8;
          }
        }
        const t0 = c.currentTime + 0.02;
        const src = c.createBufferSource();
        src.buffer = buf;
        const band = c.createBiquadFilter();
        band.type = "bandpass";
        band.frequency.setValueAtTime(B.freq * 1.15, t0);
        // The exhale is a little lower than the inhale.
        band.frequency.linearRampToValueAtTime(B.freq * 0.8, t0 + total);
        band.Q.value = B.q;
        const g = c.createGain();
        const p = g.gain;
        p.setValueAtTime(0, t0);
        p.linearRampToValueAtTime(B.gain * 0.55, t0 + B.inSeconds * 0.8);
        p.linearRampToValueAtTime(B.gain * 0.2, t0 + B.inSeconds);
        p.linearRampToValueAtTime(B.gain, t0 + B.inSeconds + 0.12);
        p.linearRampToValueAtTime(0, t0 + total);
        src.connect(band);
        band.connect(g);
        const pan = engine.connectNearListener(g, B.offsetRight, B.offsetUp, B.offsetForward);
        if (!pan) {
          src.disconnect();
          band.disconnect();
          return;
        }
        src.onended = () => {
          src.disconnect();
          band.disconnect();
          g.disconnect();
          pan.disconnect();
        };
        src.start(t0);
        src.stop(t0 + total + 0.05);
      } catch {
        // Never let audio break the game loop.
      }
    },
  };
}
