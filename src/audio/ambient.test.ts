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
  return {
    value: 0,
    setValueAtTime() {},
    linearRampToValueAtTime() {},
    exponentialRampToValueAtTime() {},
    cancelScheduledValues() {},
  };
}

function fakeContext() {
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
});
