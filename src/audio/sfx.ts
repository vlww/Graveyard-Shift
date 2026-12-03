// Synthesized sound effects (brief §11). Web Audio only, no audio files.
//
// Chain: voices -> master GainNode -> 3.8 kHz lowpass -> compressor ->
// destination, so everything sounds like a speaker inside a cabinet. The
// optional ambient module (task 17.2) connects into the same master input via
// `connectAmbient(node)` (or `engine.master`).
//
// Positional sound (feature brief 2 §7.2, `positional.ts`): the game SFX play
// through an HRTF PannerNode at the hero speaker, into a room bus with a
// generated-IR reverb send, all feeding the same master (so the lowpass still
// applies to everything). `connectAt` places other one-shots (creaks, joystick
// clicks, the night hiss) at their own positions; `updateListener` moves the
// AudioListener with the camera and blends the wet mix. `connectAmbient` stays
// non-positional (the drone).
//
// The sound shapes are pure data in `sfxSpec.ts`; this module only schedules
// them. Every voice runs for its envelope and stops itself; `onended`
// disconnects it. If Web Audio is unavailable, start/play are no-ops. Nothing
// here throws.
import type { GameEvent } from "../game/types";
import { createPositional, type Positional } from "./positional";
import {
  ATTACK,
  DENIED,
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
  /** The short low "denied" buzz for clicks on the painted controls (`DENIED`, Requirement 49.4). */
  denied(): void;
  /** Connect an external source (e.g. the ambient bed) into the master chain. Returns false before start(). */
  connectAmbient(node: AudioNode): boolean;
  /** Connect a source to the hero speaker's panner (game sounds). Returns false before start(). */
  connectHero(node: AudioNode): boolean;
  /**
   * Connect a source through its own PannerNode at world (x, y, z). Returns
   * the extra node to disconnect when the sound ends (the panner, or `node`
   * when panners are unsupported), or null before start() / on failure.
   */
  connectAt(node: AudioNode, x: number, y: number, z: number): AudioNode | null;
  /** Like `connectAt`, `right` / `up` / `forward` meters from the listener. */
  connectNearListener(node: AudioNode, right: number, up: number, forward: number): AudioNode | null;
  /** Each frame: the listener follows the camera's world matrix; wet mix from playProgress. */
  updateListener(matrixWorld: ArrayLike<number>, playProgress: number): void;
  readonly context: AudioContext | null;
  /** Master input; null until start() succeeds. */
  readonly master: GainNode | null;
  /** The positional graph (null until start() succeeds). */
  readonly positional: Positional | null;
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
  let positional: Positional | null = null;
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

    // Positional graph: hero panner + room bus + reverb send, into the master.
    let pos: Positional | null = null;
    try {
      pos = createPositional(c, gain);
    } catch {
      pos = null;
    }

    ctx = c;
    master = gain;
    noise = buf;
    positional = pos;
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
    get positional() {
      return positional;
    },

    start(): void {
      try {
        if (!ctx && !failed) build();
        if (ctx && ctx.state === "suspended") void ctx.resume().catch(() => {});
      } catch {
        failed = true;
        ctx = null;
        master = null;
        positional = null;
      }
    },

    play(event: GameEvent): void {
      const c = ctx;
      const out = positional?.heroInput ?? master;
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

    denied(): void {
      const c = ctx;
      const out = positional?.heroInput ?? master;
      if (!c || !out || c.state === "closed") return;
      try {
        // Two detuned squares into one lowpass and one envelope; every node
        // is disconnected when the last oscillator ends.
        const t0 = c.currentTime;
        const lp = c.createBiquadFilter();
        lp.type = "lowpass";
        lp.frequency.value = DENIED.lowpassHz;
        const g = c.createGain();
        envelope(g, t0, DENIED.seconds, DENIED.gain);
        lp.connect(g);
        g.connect(out);
        const n = DENIED.freqs.length;
        for (let i = 0; i < n; i++) {
          const osc = c.createOscillator();
          osc.type = DENIED.type;
          osc.frequency.setValueAtTime(DENIED.freqs[i]!, t0);
          osc.connect(lp);
          if (i === n - 1) disconnectOnEnd(osc, lp, g);
          else disconnectOnEnd(osc);
          osc.start(t0);
          osc.stop(t0 + DENIED.seconds + STOP_PAD);
        }
      } catch {
        // Never let audio break the game loop.
      }
    },

    connectHero(node: AudioNode): boolean {
      const out = positional?.heroInput ?? master;
      if (!out) return false;
      try {
        node.connect(out);
        return true;
      } catch {
        return false;
      }
    },

    connectAt(node: AudioNode, x: number, y: number, z: number): AudioNode | null {
      if (!master) return null;
      if (!positional) {
        try {
          node.connect(master);
          return node;
        } catch {
          return null;
        }
      }
      return positional.connectAt(node, x, y, z);
    },

    connectNearListener(node: AudioNode, right: number, up: number, forward: number): AudioNode | null {
      if (!master) return null;
      if (!positional) {
        try {
          node.connect(master);
          return node;
        } catch {
          return null;
        }
      }
      return positional.connectNearListener(node, right, up, forward);
    },

    updateListener(matrixWorld: ArrayLike<number>, playProgress: number): void {
      positional?.update(matrixWorld, playProgress);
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
