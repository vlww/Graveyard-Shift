// Synthesized sound effects (brief §11). Web Audio only, no audio files.
//
// Chain: voices -> master GainNode -> 3.8 kHz lowpass -> compressor ->
// destination, so everything sounds like a speaker inside a cabinet. The
// optional ambient module (task 17.2) connects into the same master input via
// `connectAmbient(node)` (or `engine.master`).
//
// The sound shapes are pure data in `sfxSpec.ts`; this module only schedules
// them. Every voice runs for its envelope and stops itself; `onended`
// disconnects it. If Web Audio is unavailable, start/play are no-ops. Nothing
// here throws.
import type { GameEvent } from "../game/types";
import {
  ATTACK,
  ENV_FLOOR,
  MASTER,
  SOUNDS,
  STOP_PAD,
  soundForEvent,
  type NoiseVoice,
  type ToneVoice,
} from "./sfxSpec";

export interface AudioEngine {
  /** Create/resume the AudioContext. Call from a user gesture. */
  start(): void;
  /** Play the sound for a game event (silent events are ignored). */
  play(event: GameEvent): void;
  /** Connect an external source (e.g. the ambient bed) into the master chain. Returns false before start(). */
  connectAmbient(node: AudioNode): boolean;
  readonly context: AudioContext | null;
  /** Master input; null until start() succeeds. */
  readonly master: GainNode | null;
}

/** Length of the shared white-noise buffer, s. */
const NOISE_SECONDS = 1;

function defaultContextFactory(): AudioContext | null {
  const g = globalThis as unknown as {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  const Ctor = g.AudioContext ?? g.webkitAudioContext;
  return Ctor ? new Ctor() : null;
}

function disconnectOnEnd(src: AudioScheduledSourceNode, ...nodes: AudioNode[]): void {
  src.onended = () => {
    src.disconnect();
    for (const n of nodes) n.disconnect();
  };
}

/**
 * @param makeContext Context factory; defaults to `window.AudioContext`. Tests
 *   pass a fake.
 */
export function createAudioEngine(
  makeContext: () => AudioContext | null = defaultContextFactory,
): AudioEngine {
  let ctx: AudioContext | null = null;
  let master: GainNode | null = null;
  let noise: AudioBuffer | null = null;
  let failed = false;

  function build(): void {
    const c = makeContext();
    if (!c) {
      failed = true;
      return;
    }
    const gain = c.createGain();
    gain.gain.value = MASTER.gain;
    const lowpass = c.createBiquadFilter();
    lowpass.type = "lowpass";
    lowpass.frequency.value = MASTER.lowpassHz;
    lowpass.Q.value = MASTER.lowpassQ;
    const comp = c.createDynamicsCompressor();
    gain.connect(lowpass);
    lowpass.connect(comp);
    comp.connect(c.destination);

    // One shared second of white noise; each noise voice reads from a random
    // offset, so no buffer is allocated per sound.
    const len = Math.max(1, Math.floor(c.sampleRate * NOISE_SECONDS));
    const buf = c.createBuffer(1, len, c.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;

    ctx = c;
    master = gain;
    noise = buf;
  }

  /** Attack to `peak`, then exponential decay to the floor at t0 + dur. */
  function envelope(g: GainNode, t0: number, dur: number, peak: number): void {
    const p = g.gain;
    p.setValueAtTime(0, t0);
    p.linearRampToValueAtTime(peak, t0 + ATTACK);
    p.exponentialRampToValueAtTime(ENV_FLOOR, t0 + dur);
  }

  function tone(c: AudioContext, out: AudioNode, v: ToneVoice, t: number): void {
    const t0 = t + v.start;
    const osc = c.createOscillator();
    osc.type = v.wave;
    osc.frequency.setValueAtTime(v.freq, t0);
    if (v.freqEnd !== undefined) osc.frequency.exponentialRampToValueAtTime(v.freqEnd, t0 + v.dur);
    const g = c.createGain();
    envelope(g, t0, v.dur, v.gain);
    osc.connect(g);
    g.connect(out);
    disconnectOnEnd(osc, g);
    osc.start(t0);
    osc.stop(t0 + v.dur + STOP_PAD);
  }

  function noiseBurst(c: AudioContext, out: AudioNode, buf: AudioBuffer, v: NoiseVoice, t: number): void {
    const t0 = t + v.start;
    const src = c.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const f = c.createBiquadFilter();
    f.type = v.filter;
    f.frequency.value = v.freq;
    f.Q.value = v.q;
    const g = c.createGain();
    envelope(g, t0, v.dur, v.gain);
    src.connect(f);
    f.connect(g);
    g.connect(out);
    disconnectOnEnd(src, f, g);
    src.start(t0, Math.random() * buf.duration * 0.5);
    src.stop(t0 + v.dur + STOP_PAD);
  }

  return {
    get context() {
      return ctx;
    },
    get master() {
      return master;
    },

    start(): void {
      try {
        if (!ctx && !failed) build();
        if (ctx && ctx.state === "suspended") void ctx.resume().catch(() => {});
      } catch {
        failed = true;
        ctx = null;
        master = null;
      }
    },

    play(event: GameEvent): void {
      const c = ctx;
      const out = master;
      if (!c || !out || c.state === "closed") return;
      const id = soundForEvent(event.kind);
      if (!id) return;
      try {
        const t = c.currentTime;
        const voices = SOUNDS[id];
        for (let i = 0; i < voices.length; i++) {
          const v = voices[i]!;
          if (v.type === "tone") tone(c, out, v, t);
          else if (noise) noiseBurst(c, out, noise, v, t);
        }
      } catch {
        // Never let audio break the game loop.
      }
    },

    connectAmbient(node: AudioNode): boolean {
      if (!master) return false;
      try {
        node.connect(master);
        return true;
      } catch {
        return false;
      }
    },
  };
}
