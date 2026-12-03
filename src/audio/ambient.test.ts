import { describe, expect, it } from "vitest";
import { createAmbient } from "./ambient";
import { createAudioEngine } from "./sfx";

// Minimal fake AudioContext (same approach as sfx.test.ts) that records node
// creation and connections.
interface FakeNode {
  kind: string;
  outs: unknown[];
  started: number[];
  stopped: number[];
  type?: string;
  connect(n: unknown): unknown;
  disconnect(): void;
  [k: string]: unknown;
}

function param() {
  const p = {
    value: 0,
    targets: [] as { v: number; t: number; tau: number }[],
    setTargetAtTime(v: number, t: number, tau: number) {
      p.targets.push({ v, t, tau });
    },
    setValueAtTime() {},
    linearRampToValueAtTime() {},
    exponentialRampToValueAtTime() {},
    cancelScheduledValues() {},
  };
  return p;
}

function fakeContext(withVerb = false) {
  const nodes: FakeNode[] = [];
  const make = (kind: string, extra: Record<string, unknown> = {}): FakeNode => {
    const n: FakeNode = {
      kind,
      outs: [],
      started: [],
      stopped: [],
      connect(o) {
        n.outs.push(o);
        return o;
      },
      disconnect() {
        n.outs.length = 0;
      },
      start(t: number) {
        n.started.push(t);
      },
      stop(t: number) {
        n.stopped.push(t);
      },
      ...extra,
    };
    nodes.push(n);
    return n;
  };
  const destination = make("destination");
  const ctx = {
    state: "running" as string,
    currentTime: 1,
    sampleRate: 1000,
    destination,
    resume: () => Promise.resolve(),
    createGain: () => make("gain", { gain: param() }),
    createBiquadFilter: () => make("biquad", { frequency: param(), Q: param() }),
    createDynamicsCompressor: () => make("compressor"),
    createOscillator: () => make("osc", { frequency: param() }),
    createBufferSource: () => make("bufferSource"),
    createBuffer: (_ch: number, len: number, rate: number) => {
      const data = new Float32Array(len);
      return { duration: len / rate, sampleRate: rate, getChannelData: () => data };
    },
    ...(withVerb
      ? { createConvolver: () => make("convolver", { buffer: null, normalize: false }) }
      : {}),
  };
  return { ctx, nodes };
}

function fakeTimers() {
  const pending: { fn: () => void; ms: number; id: number }[] = [];
  let next = 1;
  return {
    pending,
    setTimer: (fn: () => void, ms: number) => {
      const id = next++;
      pending.push({ fn, ms, id });
      return id;
    },
    clearTimer: (h: unknown) => {
      const i = pending.findIndex((p) => p.id === h);
      if (i >= 0) pending.splice(i, 1);
    },
    fire() {
      const p = pending.shift();
      p?.fn();
    },
  };
}

describe("createAmbient", () => {
  it("is a no-op without an AudioContext and never throws", () => {
    const engine = createAudioEngine(() => null);
    const amb = createAmbient(engine);
    expect(() => {
      amb.start();
      amb.setLevel(0.5);
      amb.stop();
    }).not.toThrow();
    expect(amb.running).toBe(false);
  });

  it("start() creates the 55 / 55.7 Hz drone and connects to the engine master", () => {
    const { ctx, nodes } = fakeContext();
    const engine = createAudioEngine(() => ctx as unknown as AudioContext);
    engine.start();
    const timers = fakeTimers();
    const amb = createAmbient(engine, { seed: 1, ...timers });
    amb.start();
    amb.start(); // idempotent
    expect(amb.running).toBe(true);

    const audible = nodes.filter(
      (n) => n.kind === "osc" && (n.frequency as { value: number }).value > 20,
    );
    expect(audible.map((n) => (n.frequency as { value: number }).value).sort()).toEqual([55, 55.7]);
    for (const o of audible) expect(o.type).toBe("sine");

    // The ambient bus feeds the engine master.
    const bus = nodes.find((n) => n.kind === "gain" && n.outs.includes(engine.master));
    expect(bus).toBeDefined();

    // Wind: a looped noise source through a bandpass.
    const wind = nodes.find((n) => n.kind === "bufferSource");
    expect(wind?.loop).toBe(true);
    const bp = wind!.outs[0] as FakeNode;
    expect(bp.type).toBe("bandpass");

    // One creak timer, scheduled 25-50 s out.
    expect(timers.pending).toHaveLength(1);
    expect(timers.pending[0]!.ms).toBeGreaterThanOrEqual(25000);
    expect(timers.pending[0]!.ms).toBeLessThanOrEqual(50000);
  });

  it("fires a creak and reschedules; stop() cancels the timer and stops sources", () => {
    const { ctx, nodes } = fakeContext();
    const engine = createAudioEngine(() => ctx as unknown as AudioContext);
    engine.start();
    const timers = fakeTimers();
    const amb = createAmbient(engine, { seed: 7, ...timers });
    amb.start();
    const before = nodes.filter((n) => n.kind === "bufferSource").length;
    timers.fire();
    const creaks = nodes.filter((n) => n.kind === "bufferSource").slice(before);
    expect(creaks).toHaveLength(1);
    const creak = creaks[0]!;
    const dur = creak.stopped[0]! - creak.started[0]!;
    expect(dur).toBeGreaterThan(0.6);
    expect(dur).toBeLessThan(1.3);
    expect((creak.outs[0] as FakeNode).type).toBe("bandpass");
    expect(timers.pending).toHaveLength(1);

    amb.stop();
    expect(amb.running).toBe(false);
    expect(timers.pending).toHaveLength(0);
    const osc = nodes.filter((n) => n.kind === "osc");
    for (const o of osc) expect(o.stopped.length).toBe(1);
    expect(() => amb.stop()).not.toThrow();
  });

  it("routes drone and wind through viewGain (after the fade-in bus) with a send into the reverb", () => {
    const { ctx, nodes } = fakeContext(true);
    const engine = createAudioEngine(() => ctx as unknown as AudioContext);
    engine.start();
    const amb = createAmbient(engine, { seed: 3, ...fakeTimers() });
    amb.setView(0); // wide, before start: applied at build time
    amb.start();
    const vg = amb.viewGain as unknown as FakeNode;
    const vs = amb.viewSend as unknown as FakeNode;
    expect(vg.outs).toContain(engine.master);
    expect(vg.outs).toContain(vs);
    const reverb = engine.positional!.reverbInput;
    expect(reverb).toBe(engine.positional!.convolver);
    expect(vs.outs).toEqual([reverb]);
    expect((vg.gain as { value: number }).value).toBeCloseTo(0.58);
    expect((vs.gain as { value: number }).value).toBeCloseTo(0.22);
    // The fade-in bus is a separate gain feeding only viewGain.
    const bus = nodes.find((n) => n.kind === "gain" && n.outs.length === 1 && n.outs[0] === vg)!;
    expect(bus).toBeDefined();
    expect(bus).not.toBe(vg);
    // Drone oscillators and the wind bandpass reach the bus via their gains.
    const droneGain = nodes.find(
      (n) => n.kind === "osc" && (n.frequency as { value: number }).value === 55,
    )!.outs[0] as FakeNode;
    expect(droneGain.outs).toEqual([bus]);
    const wind = nodes.find((n) => n.kind === "bufferSource")!;
    expect(((wind.outs[0] as FakeNode).outs[0] as FakeNode).outs).toEqual([bus]);
    // Unchanged value: no ramp. Changed: one setTargetAtTime per param.
    const gp = vg.gain as ReturnType<typeof param>;
    const sp = vs.gain as ReturnType<typeof param>;
    amb.setView(0);
    amb.setView(0.00001);
    expect(gp.targets).toHaveLength(0);
    expect(sp.targets).toHaveLength(0);
    amb.setView(1);
    expect(gp.targets).toEqual([{ v: 1, t: 1, tau: 0.05 }]);
    expect(sp.targets).toHaveLength(1);
    expect(sp.targets[0]!.v).toBeCloseTo(0.12);
    amb.setView(Number.NaN); // play-view values: unchanged, no ramp
    expect(gp.targets).toHaveLength(1);
    expect(amb.view).toEqual({ gain: 1, send: expect.closeTo(0.12) });
  });

  it("setView never throws without an AudioContext or a reverb", () => {
    const none = createAmbient(createAudioEngine(() => null));
    expect(() => {
      none.setView(0.3);
      none.start();
      none.setView(Number.POSITIVE_INFINITY);
    }).not.toThrow();
    const { ctx } = fakeContext(false);
    const engine = createAudioEngine(() => ctx as unknown as AudioContext);
    engine.start();
    const amb = createAmbient(engine, { seed: 1, ...fakeTimers() });
    amb.start();
    expect(amb.viewSend).toBeNull();
    expect(() => amb.setView(0)).not.toThrow();
    amb.stop();
    expect(amb.viewGain).toBeNull();
    expect(() => amb.setView(1)).not.toThrow();
  });
});
