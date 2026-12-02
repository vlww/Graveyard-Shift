// The faint plastic click of a dead joystick twitching (feature brief 2 §7.1,
// Requirement 37.3). Fully synthesized: a very short band-passed noise tick
// plus a tiny falling triangle "body", played through its own PannerNode at
// the machine's joystick (`engine.connectAt`), so it sits in the room and
// shares the reverb and the cabinet lowpass. Nothing here throws.
import { JOYSTICK_TWITCH } from "../atmosphere/config";
import type { AudioEngine } from "./sfx";

export interface JoystickClick {
  /** Click at world (x, y, z) now (no-op before audio starts). */
  play(x: number, y: number, z: number): void;
}

export function createJoystickClick(engine: AudioEngine): JoystickClick {
  let buf: AudioBuffer | null = null;
  return {
    play(x: number, y: number, z: number): void {
      const c = engine.context;
      if (!c || !engine.master || c.state === "closed") return;
      try {
        const K = JOYSTICK_TWITCH.click;
        if (!buf || buf.sampleRate !== c.sampleRate) {
          const len = Math.max(1, Math.floor(c.sampleRate * 0.1));
          buf = c.createBuffer(1, len, c.sampleRate);
          const d = buf.getChannelData(0);
          for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
        }
        const t0 = c.currentTime + 0.01;
        const out = c.createGain();
        out.gain.value = 1;
        // Tick: band-passed noise, ~12 ms.
        const src = c.createBufferSource();
        src.buffer = buf;
        const band = c.createBiquadFilter();
        band.type = "bandpass";
        band.frequency.value = K.tickFreq;
        band.Q.value = K.tickQ;
        const tg = c.createGain();
        tg.gain.setValueAtTime(K.gain, t0);
        tg.gain.exponentialRampToValueAtTime(0.0001, t0 + K.tickSeconds);
        src.connect(band);
        band.connect(tg);
        tg.connect(out);
        // Body: a tiny falling triangle blip (the plastic housing).
        const osc = c.createOscillator();
        osc.type = "triangle";
        osc.frequency.setValueAtTime(K.bodyFreq, t0);
        osc.frequency.exponentialRampToValueAtTime(K.bodyEndFreq, t0 + K.bodySeconds);
        const bg = c.createGain();
        bg.gain.setValueAtTime(K.gain * K.bodyShare, t0);
        bg.gain.exponentialRampToValueAtTime(0.0001, t0 + K.bodySeconds);
        osc.connect(bg);
        bg.connect(out);
        const pan = engine.connectAt(out, x, y, z);
        if (!pan) {
          src.disconnect();
          band.disconnect();
          tg.disconnect();
          osc.disconnect();
          bg.disconnect();
          return;
        }
        osc.onended = () => {
          src.disconnect();
          band.disconnect();
          tg.disconnect();
          osc.disconnect();
          bg.disconnect();
          out.disconnect();
          pan.disconnect();
        };
        src.start(t0);
        src.stop(t0 + K.tickSeconds + 0.02);
        osc.start(t0);
        osc.stop(t0 + K.bodySeconds + 0.03);
      } catch {
        // Never let audio break the game loop.
      }
    },
  };
}
