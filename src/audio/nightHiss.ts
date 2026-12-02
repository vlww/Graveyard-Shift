// The awake Night_Machine's static hiss (feature brief 2 §7.2, Requirement
// 37.6). A quiet looped band-passed noise through its own PannerNode at
// KRAKEN's screen (`engine.connectAt`); its level follows the static's
// brightness (dropouts go silent, a player-hit surge gets louder) and fades in
// on wake / out on sleep, after which the source is stopped and disconnected.
// Fully synthesized. `update` allocates nothing; nothing here throws.
import { POSITIONAL_AUDIO } from "../atmosphere/config";
import type { AudioEngine } from "./sfx";

export interface NightHiss {
  /** Where the hiss plays from (the machine's screen center, world meters). */
  setPosition(x: number, y: number, z: number): void;
  /**
   * Per frame: `awake` = the Night_Machine is awake, `brightness` = its static
   * brightness (NightStaticOutputs.brightness). No-op before audio starts.
   */
  update(dt: number, awake: boolean, brightness: number): void;
  /** True while the looped source exists. */
  readonly running: boolean;
  /** Current smoothed gain (inspection). */
  readonly level: number;
}

/** Brightness above this cannot make the hiss louder (the surge tops out). */
const MAX_DRIVE = 1.5;

export function createNightHiss(engine: AudioEngine): NightHiss {
  const H = POSITIONAL_AUDIO.hiss;
  let px = 0;
  let py = 0;
  let pz = 0;
  let src: AudioBufferSourceNode | null = null;
  let band: BiquadFilterNode | null = null;
  let gain: GainNode | null = null;
  let pan: AudioNode | null = null;
  let level = 0;
  /** Wake ramp, 0 -> 1 over H.fade on wake, back to 0 on sleep. */
  let wake = 0;

  function build(c: AudioContext): void {
    const len = Math.max(1, Math.floor(c.sampleRate * 2));
    const buf = c.createBuffer(1, len, c.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    const s = c.createBufferSource();
    s.buffer = buf;
    s.loop = true;
    const b = c.createBiquadFilter();
    b.type = "bandpass";
    b.frequency.value = H.freq;
    b.Q.value = H.q;
    const g = c.createGain();
    g.gain.value = 0;
    s.connect(b);
    b.connect(g);
    const p = engine.connectAt(g, px, py, pz);
    if (!p) {
      s.disconnect();
      b.disconnect();
      return;
    }
    s.start();
    src = s;
    band = b;
    gain = g;
    pan = p;
  }

  function teardown(): void {
    try {
      src?.stop();
    } catch {
      // Already stopped.
    }
    src?.disconnect();
    band?.disconnect();
    gain?.disconnect();
    pan?.disconnect();
    src = null;
    band = null;
    gain = null;
    pan = null;
    level = 0;
    wake = 0;
  }

  return {
    setPosition(x: number, y: number, z: number): void {
      px = Number.isFinite(x) ? x : 0;
      py = Number.isFinite(y) ? y : 0;
      pz = Number.isFinite(z) ? z : 0;
    },
    update(dt: number, awake: boolean, brightness: number): void {
      const c = engine.context;
      if (!c || !engine.master || c.state === "closed") return;
      try {
        if (awake && !src) build(c);
        if (!gain) return;
        const drive = Number.isFinite(brightness) ? Math.min(MAX_DRIVE, Math.max(0, brightness)) : 0;
        const h = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.25) : 0;
        wake = Math.min(1, Math.max(0, wake + (awake ? h : -h) / H.fade));
        // Follow the static quickly (flicker, dropouts), scaled by the wake ramp.
        const goal = H.gain * drive * wake;
        level += (goal - level) * (1 - Math.exp(-h / H.smooth));
        gain.gain.value = level;
        if (!awake && wake <= 0 && level < 1e-4) teardown();
      } catch {
        // Never let audio break the frame loop.
      }
    },
    get running() {
      return src !== null;
    },
    get level() {
      return level;
    },
  };
}
