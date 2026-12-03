// Ambient bed (brief §9 "Ambient drone instead of a plain hum"): two detuned
// low sines (~55 / 55.7 Hz), a slowly swelling filtered-noise wind, and a
// distant pitch-bent creak every 25-50 s. Web Audio only, no audio files.
//
// Positional sound (feature brief 2 §7.2): each creak plays through its own
// PannerNode at one of the room positions in POSITIONAL_AUDIO.creakPositions
// (`engine.connectAt`); the drone and wind stay non-positional on the bus.
//
// The drone and wind feed one bus GainNode (level + the 2 s fade-in), then the
// view gain (polish brief 3 §8, Requirement 53), which connects into the
// engine's master via `engine.connectAmbient`, so the cabinet's 3.8 kHz
// lowpass and compressor apply:
//
//   drone + wind -> bus (fade-in, level) -> viewGain -> master
//                                           viewGain -> viewSend -> reverb input
//
// `setView(playProgress)` (once per frame) blends viewGain wide 0.58 -> play 1
// and viewSend wide 0.22 -> play 0.12 with setTargetAtTime, only when a value
// moves by more than 1e-4. The send enters the Convolver directly, so it also
// passes the room wet gain (wide 0.35 -> play 0.15). Creaks stay positional
// and skip the view gain. Parameters live in the pure `ambientSpec.ts`. If there is no
// AudioContext, start/stop/setLevel are no-ops. Nothing here throws.
import { POSITIONAL_AUDIO } from "../atmosphere/config";
import type { AudioEngine } from "./sfx";
import {
  AMBIENT_NOISE_SECONDS,
  AMBIENT_VIEW,
  ambientViewMix,
  CREAK,
  DRONE,
  FADE_IN,
  FADE_OUT,
  WIND,
  creakDuration,
  creakGlide,
  creakPitch,
  makeRng,
  nextCreakInterval,
} from "./ambientSpec";

export interface Ambient {
  /** Build and start the bed. Call after `engine.start()`. Idempotent while running. */
  start(): void;
  /** Fade out, stop all sources, and cancel the creak timer. */
  stop(): void;
  /** Overall ambient level, 0..1 (default 1). */
  setLevel(level: number): void;
  /** Camera blend (0 = wide, 1 = play); call once per frame. Allocation-free, never throws. */
  setView(playProgress: number): void;
  readonly running: boolean;
  /** Target view gain / reverb send last computed by `setView` (inspection). */
  readonly view: Readonly<{ gain: number; send: number }>;
  /** The view gain and reverb send nodes (null when not running / unsupported). */
  readonly viewGain: GainNode | null;
  readonly viewSend: GainNode | null;
}

export interface AmbientOptions {
  /** PRNG seed for creak timing/shape and the noise buffer. */
  seed?: number;
  /** Timer functions; tests may inject fakes. */
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
}

export function createAmbient(engine: AudioEngine, opts: AmbientOptions = {}): Ambient {
  const rng = makeRng(opts.seed ?? (Date.now() >>> 0));
  const setTimer =
    opts.setTimer ?? ((fn: () => void, ms: number) => globalThis.setTimeout(fn, ms));
  const clearTimer =
    opts.clearTimer ??
    ((h: unknown) => globalThis.clearTimeout(h as ReturnType<typeof setTimeout>));

  let level = 1;
  let running = false;
  let ctx: AudioContext | null = null;
  let bus: GainNode | null = null;
  let noise: AudioBuffer | null = null;
  let sources: AudioScheduledSourceNode[] = [];
  let nodes: AudioNode[] = [];
  let timer: unknown = null;
  const glide: { time: number; freq: number }[] = [];
  /** Target view mix (play view until the first setView). */
  const view = ambientViewMix(1, { gain: 0, send: 0 });
  let viewGain: GainNode | null = null;
  let viewSend: GainNode | null = null;
  /** Values last scheduled on the view nodes. */
  let appliedGain = view.gain;
  let appliedSend = view.send;

  function noiseBuffer(c: AudioContext): AudioBuffer {
    if (noise && noise.sampleRate === c.sampleRate) return noise;
    const len = Math.max(1, Math.floor(c.sampleRate * AMBIENT_NOISE_SECONDS));
    const buf = c.createBuffer(1, len, c.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = rng() * 2 - 1;
    noise = buf;
    return buf;
  }

  /** Sine LFO at `hz` with amplitude `depth`, summed into `target`. */
  function lfo(c: AudioContext, hz: number, depth: number, target: AudioParam, t: number): void {
    const osc = c.createOscillator();
    osc.type = "sine";
    osc.frequency.value = hz;
    const g = c.createGain();
    g.gain.value = depth;
    osc.connect(g);
    g.connect(target);
    osc.start(t);
    sources.push(osc);
    nodes.push(g);
  }

  function buildDrone(c: AudioContext, out: AudioNode, t: number): void {
    const g = c.createGain();
    g.gain.value = DRONE.gainEach;
    g.connect(out);
    nodes.push(g);
    for (const f of DRONE.freqs) {
      const osc = c.createOscillator();
      osc.type = "sine";
      osc.frequency.value = f;
      osc.connect(g);
      osc.start(t);
      sources.push(osc);
    }
    lfo(c, DRONE.lfoHz, DRONE.lfoDepth, g.gain, t);
  }

  function buildWind(c: AudioContext, out: AudioNode, t: number): void {
    const src = c.createBufferSource();
    src.buffer = noiseBuffer(c);
    src.loop = true;
    const f = c.createBiquadFilter();
    f.type = WIND.filter;
    f.frequency.value = WIND.freq;
    f.Q.value = WIND.q;
    const g = c.createGain();
    g.gain.value = WIND.gain;
    src.connect(f);
    f.connect(g);
    g.connect(out);
    src.start(t);
    sources.push(src);
    nodes.push(f, g);
    lfo(c, WIND.swellHz, WIND.swellDepth, g.gain, t);
    lfo(c, WIND.freqDriftHz, WIND.freqDriftDepth, f.frequency, t);
  }

  function creak(): void {
    const c = ctx;
    if (!c || !bus || c.state !== "running") return;
    const t0 = c.currentTime + 0.05;
    const dur = creakDuration(rng());
    creakGlide(dur, creakPitch(rng()), glide);
    const buf = noiseBuffer(c);
    const src = c.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const f = c.createBiquadFilter();
    f.type = "bandpass";
    f.Q.value = CREAK.q;
    f.frequency.setValueAtTime(glide[0]!.freq, t0);
    for (let i = 1; i < glide.length; i++) {
      f.frequency.exponentialRampToValueAtTime(glide[i]!.freq, t0 + glide[i]!.time);
    }
    const g = c.createGain();
    // The creak leaves the bus (it plays from its own place in the room), so
    // the ambient level scales it here.
    const peak = Math.max(CREAK.floor * 2, CREAK.gain * level);
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(peak, t0 + CREAK.attack);
    g.gain.exponentialRampToValueAtTime(CREAK.floor, t0 + dur);
    src.connect(f);
    f.connect(g);
    const spots = POSITIONAL_AUDIO.creakPositions;
    const spot = spots[Math.min(spots.length - 1, Math.floor(rng() * spots.length))]!;
    const pan = engine.connectAt(g, spot[0], spot[1], spot[2]);
    if (!pan) {
      src.disconnect();
      f.disconnect();
      return;
    }
    src.onended = () => {
      src.disconnect();
      f.disconnect();
      g.disconnect();
      pan.disconnect();
    };
    src.start(t0, rng() * buf.duration * 0.5);
    src.stop(t0 + dur + 0.05);
  }

  function scheduleCreak(): void {
    timer = setTimer(() => {
      timer = null;
      if (!running) return;
      try {
        creak();
      } catch {
        // Never let audio break the game.
      }
      if (running) scheduleCreak();
    }, nextCreakInterval(rng()) * 1000);
  }

  function teardown(at: number): void {
    for (const s of sources) {
      try {
        s.stop(at);
      } catch {
        // Already stopped.
      }
    }
    const b = bus;
    const ns = nodes;
    const ss = sources;
    const last = ss[0];
    const cleanup = () => {
      for (const s of ss) s.disconnect();
      for (const n of ns) n.disconnect();
      b?.disconnect();
    };
    if (last) last.onended = cleanup;
    else cleanup();
    sources = [];
    nodes = [];
    bus = null;
    viewGain = null;
    viewSend = null;
  }

  return {
    get running() {
      return running;
    },
    view,
    get viewGain() {
      return viewGain;
    },
    get viewSend() {
      return viewSend;
    },
    start(): void {
      if (running) return;
      try {
        const c = engine.context;
        if (!c || c.state === "closed") return;
        const vg = c.createGain();
        vg.gain.value = view.gain;
        if (!engine.connectAmbient(vg)) return;
        const b = c.createGain();
        b.connect(vg);
        ctx = c;
        bus = b;
        viewGain = vg;
        nodes.push(vg);
        appliedGain = view.gain;
        const rin = engine.positional?.reverbInput ?? null;
        if (rin) {
          const vs = c.createGain();
          vs.gain.value = view.send;
          vg.connect(vs);
          vs.connect(rin);
          viewSend = vs;
          nodes.push(vs);
          appliedSend = view.send;
        }
        const t = c.currentTime;
        b.gain.setValueAtTime(0, t);
        b.gain.linearRampToValueAtTime(level, t + FADE_IN);
        buildDrone(c, b, t);
        buildWind(c, b, t);
        running = true;
        scheduleCreak();
      } catch {
        running = false;
        try {
          if (ctx) teardown(ctx.currentTime);
        } catch {
          // Ignore.
        }
      }
    },
    stop(): void {
      if (!running) return;
      running = false;
      try {
        if (timer !== null) clearTimer(timer);
      } catch {
        // Ignore.
      }
      timer = null;
      try {
        const c = ctx;
        const b = bus;
        if (!c || !b) return;
        const t = c.currentTime;
        b.gain.cancelScheduledValues(t);
        b.gain.setValueAtTime(b.gain.value, t);
        b.gain.linearRampToValueAtTime(0, t + FADE_OUT);
        teardown(t + FADE_OUT + 0.05);
      } catch {
        // Never throw.
      }
    },
    setView(playProgress: number): void {
      ambientViewMix(playProgress, view);
      try {
        const c = ctx;
        if (!running || !c) return;
        const t = c.currentTime;
        if (viewGain && Math.abs(view.gain - appliedGain) > 1e-4) {
          viewGain.gain.setTargetAtTime(view.gain, t, AMBIENT_VIEW.rampTau);
          appliedGain = view.gain;
        }
        if (viewSend && Math.abs(view.send - appliedSend) > 1e-4) {
          viewSend.gain.setTargetAtTime(view.send, t, AMBIENT_VIEW.rampTau);
          appliedSend = view.send;
        }
      } catch {
        // Never throw.
      }
    },
    setLevel(v: number): void {
      level = Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : level;
      try {
        const c = ctx;
        const b = bus;
        if (!running || !c || !b) return;
        const t = c.currentTime;
        b.gain.cancelScheduledValues(t);
        b.gain.setValueAtTime(b.gain.value, t);
        b.gain.linearRampToValueAtTime(level, t + 0.2);
      } catch {
        // Never throw.
      }
    },
  };
}
