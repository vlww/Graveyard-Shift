import { describe, expect, it } from "vitest";
import type { GameEvent } from "../game/types";
import { createAudioEngine } from "./sfx";
import { SOUNDS } from "./sfxSpec";

// A minimal fake AudioContext: records node creation and connections so the
// engine's graph can be checked in Node without Web Audio.
interface FakeNode {
  kind: string;
  outs: FakeNode[];
  started: number[];
  stopped: number[];
  type?: string;
  connect(n: FakeNode): FakeNode;
  disconnect(): void;
  [k: string]: unknown;
}

function param() {
  return {
    value: 0,
    setValueAtTime() {},
    linearRampToValueAtTime() {},
    exponentialRampToValueAtTime() {},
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
    state: "suspended" as string,
    currentTime: 1,
    sampleRate: 1000,
    destination,
    resume() {
      ctx.state = "running";
      return Promise.resolve();
    },
    createGain: () => make("gain", { gain: param() }),
    createBiquadFilter: () => make("biquad", { frequency: param(), Q: param() }),
    createDynamicsCompressor: () => make("compressor"),
    createOscillator: () => make("osc", { frequency: param() }),
    createBufferSource: () => make("bufferSource"),
    createBuffer: (_ch: number, len: number, rate: number) => {
      const data = new Float32Array(len);
      return { duration: len / rate, getChannelData: () => data };
    },
  };
  return { ctx, nodes };
}

const asCtx = (c: unknown) => c as AudioContext;

describe("createAudioEngine", () => {
  it("is a no-op without Web Audio and never throws", () => {
    const e = createAudioEngine(() => null);
    expect(() => {
      e.play({ kind: "shoot" });
      e.start();
      e.play({ kind: "kill", diving: false });
    }).not.toThrow();
    expect(e.context).toBeNull();
    expect(e.master).toBeNull();
  });

  it("swallows a throwing context constructor", () => {
    const e = createAudioEngine(() => {
      throw new Error("blocked");
    });
    expect(() => e.start()).not.toThrow();
    expect(e.context).toBeNull();
  });

  it("builds master -> 3.8 kHz lowpass -> compressor -> destination on start", () => {
    const { ctx, nodes } = fakeContext();
    const e = createAudioEngine(() => asCtx(ctx));
    e.play({ kind: "shoot" }); // before start: silent
    expect(nodes.filter((n) => n.kind === "osc")).toHaveLength(0);
    e.start();
    e.start(); // idempotent
    expect(ctx.state).toBe("running");
    const master = e.master as unknown as FakeNode;
    const lp = master.outs[0]!;
    expect(lp.kind).toBe("biquad");
    expect(lp.type).toBe("lowpass");
    expect((lp.frequency as { value: number }).value).toBe(3800);
    expect(lp.outs[0]!.kind).toBe("compressor");
    expect(lp.outs[0]!.outs[0]).toBe(ctx.destination);
    expect(nodes.filter((n) => n.kind === "gain")).toHaveLength(1);
  });

  it("schedules one source per voice at currentTime and stops each", () => {
    const { ctx, nodes } = fakeContext();
    const e = createAudioEngine(() => asCtx(ctx));
    e.start();
    const events: GameEvent[] = [
      { kind: "coin" }, { kind: "shoot" }, { kind: "kill", diving: true }, { kind: "skullHit" },
      { kind: "playerHit" }, { kind: "waveStart", wave: 2 }, { kind: "gameOver" },
    ];
    let expected = 0;
    for (const ev of events) {
      e.play(ev);
      expected += SOUNDS[ev.kind as keyof typeof SOUNDS].length;
    }
    e.play({ kind: "explosionFlash" });
    const sources = nodes.filter((n) => n.kind === "osc" || n.kind === "bufferSource");
    expect(sources).toHaveLength(expected);
    for (const s of sources) {
      expect(s.started[0]!).toBeGreaterThanOrEqual(ctx.currentTime);
      expect(s.stopped[0]!).toBeGreaterThan(s.started[0]!);
    }
  });

  it("lets the ambient module connect into the master", () => {
    const { ctx } = fakeContext();
    const e = createAudioEngine(() => asCtx(ctx));
    const { ctx: other } = fakeContext();
    const node = other.createGain();
    expect(e.connectAmbient(node as unknown as AudioNode)).toBe(false);
    e.start();
    expect(e.connectAmbient(node as unknown as AudioNode)).toBe(true);
    expect(node.outs[0]).toBe(e.master);
  });
});
