import { describe, expect, it } from "vitest";

import { FIGURE, POSITIONAL_AUDIO as PA } from "../atmosphere/config";
import { createAmbient } from "./ambient";
import { createBreath } from "./breath";
import { createJoystickClick } from "./click";
import { createNightHiss } from "./nightHiss";
import { createPenScratch } from "./pen";
import { createAudioEngine } from "./sfx";

// A fake AudioContext WITH PannerNode, ConvolverNode and an AudioListener
// (extends the sfx.test.ts fake), recording nodes and connections.
interface FakeNode {
  kind: string;
  outs: FakeNode[];
  started: number[];
  stopped: number[];
  type?: string;
  connect(n: FakeNode): FakeNode;
  disconnect(): void;
  onended?: () => void;
  [k: string]: unknown;
}

function param(v = 0) {
  return {
    value: v,
    setValueAtTime() {},
    linearRampToValueAtTime() {},
    exponentialRampToValueAtTime() {},
    cancelScheduledValues() {},
  };
}

function fakeContext(opts: { legacyListener?: boolean } = {}) {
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
        n.started.push(t ?? 0);
      },
      stop(t: number) {
        n.stopped.push(t ?? 0);
      },
      ...extra,
    };
    nodes.push(n);
    return n;
  };
  const destination = make("destination");
  const legacy = { pos: [0, 0, 0], orient: [0, 0, -1, 0, 1, 0] };
  const listener = opts.legacyListener
    ? {
        setPosition: (x: number, y: number, z: number) => (legacy.pos = [x, y, z]),
        setOrientation: (...a: number[]) => (legacy.orient = a),
      }
    : {
        positionX: param(),
        positionY: param(),
        positionZ: param(),
        forwardX: param(),
        forwardY: param(),
        forwardZ: param(-1),
        upX: param(),
        upY: param(1),
        upZ: param(),
      };
  const ctx = {
    state: "running" as string,
    currentTime: 1,
    sampleRate: 1000,
    destination,
    listener,
    resume: () => Promise.resolve(),
    createGain: () => make("gain", { gain: param(1) }),
    createBiquadFilter: () => make("biquad", { frequency: param(), Q: param() }),
    createDynamicsCompressor: () => make("compressor"),
    createOscillator: () => make("osc", { frequency: param() }),
    createBufferSource: () => make("bufferSource"),
    createPanner: () =>
      make("panner", { positionX: param(), positionY: param(), positionZ: param() }),
    createConvolver: () => make("convolver", { buffer: null, normalize: false }),
    createBuffer: (ch: number, len: number, rate: number) => {
      const data = Array.from({ length: ch }, () => new Float32Array(len));
      return { numberOfChannels: ch, length: len, duration: len / rate, sampleRate: rate, getChannelData: (i: number) => data[i]! };
    },
  };
  return { ctx, nodes, legacy };
}

const pos = (n: FakeNode) => [
  (n.positionX as { value: number }).value,
  (n.positionY as { value: number }).value,
  (n.positionZ as { value: number }).value,
];

function started() {
  const f = fakeContext();
  const e = createAudioEngine(() => f.ctx as unknown as AudioContext);
  e.start();
  return { ...f, e, master: e.master as unknown as FakeNode };
}

describe("positional graph", () => {
  it("routes the game SFX through an HRTF panner at the hero speaker, into dry + reverb, into the 3.8 kHz master", () => {
    const { e, nodes, master } = started();
    const P = e.positional!;
    const hero = P.heroPanner as unknown as FakeNode;
    expect(hero.panningModel).toBe("HRTF");
    expect(hero.distanceModel).toBe("inverse");
    expect(pos(hero)).toEqual([0, 1.6, 0.05]);
    const room = P.roomInput as unknown as FakeNode;
    expect(hero.outs).toEqual([room]);
    const dry = P.dry as unknown as FakeNode;
    const conv = P.convolver as unknown as FakeNode;
    const wet = P.wet as unknown as FakeNode;
    expect(room.outs).toEqual([dry, conv]);
    expect(conv.outs).toEqual([wet]);
    expect(dry.outs).toEqual([master]);
    expect(wet.outs).toEqual([master]);
    // The master lowpass still applies to everything.
    const lp = master.outs[0]!;
    expect(lp.type).toBe("lowpass");
    expect((lp.frequency as { value: number }).value).toBe(3800);
    // Generated stereo IR, 2.8 s.
    const ir = conv.buffer as { numberOfChannels: number; length: number };
    expect(ir.numberOfChannels).toBe(2);
    expect(ir.length).toBe(Math.floor(1000 * PA.irSeconds));
    // A shot's voices end at the hero panner.
    const before = nodes.length;
    e.play({ kind: "shoot" });
    const gains = nodes.slice(before).filter((n) => n.kind === "gain");
    expect(gains.length).toBeGreaterThan(0);
    for (const g of gains) expect(g.outs).toEqual([hero]);
  });

  it("follows the camera with the listener's AudioParams and blends the wet mix with playProgress", () => {
    const { e, ctx } = started();
    const P = e.positional!;
    const dry = P.dry as unknown as { gain: { value: number } };
    const wet = P.wet as unknown as { gain: { value: number } };
    expect(wet.gain.value).toBeCloseTo(0.35, 9);
    expect(dry.gain.value).toBeCloseTo(0.65, 9);
    const m = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0.1, 1.53, 1.12, 1];
    e.updateListener(m, 1);
    const l = ctx.listener as unknown as Record<string, { value: number }>;
    expect([l.positionX!.value, l.positionY!.value, l.positionZ!.value]).toEqual([0.1, 1.53, 1.12]);
    expect(l.forwardZ!.value).toBe(-1);
    expect(l.upY!.value).toBe(1);
    expect(wet.gain.value).toBeCloseTo(0.15, 9);
    expect(dry.gain.value).toBeCloseTo(0.85, 9);
    e.updateListener(m, 0.5);
    expect(wet.gain.value).toBeCloseTo(0.25, 9);
  });

  it("falls back to setPosition / setOrientation on a legacy listener", () => {
    const f = fakeContext({ legacyListener: true });
    const e = createAudioEngine(() => f.ctx as unknown as AudioContext);
    e.start();
    e.updateListener([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0.75, 1.62, 3.15, 1], 0);
    expect(f.legacy.pos).toEqual([0.75, 1.62, 3.15]);
    expect(f.legacy.orient).toEqual([-0, -0, -1, 0, 1, 0]);
  });

  it("plays the joystick click and creaks from their own panners; the drone stays on the master", () => {
    const { e, nodes, master } = started();
    const room = e.positional!.roomInput as unknown as FakeNode;
    createJoystickClick(e).play(-0.95, 0.95, 0.4);
    const click = nodes.filter((n) => n.kind === "panner").at(-1)!;
    expect(pos(click)).toEqual([-0.95, 0.95, 0.4]);
    expect(click.outs).toEqual([room]);

    const pending: Array<() => void> = [];
    const amb = createAmbient(e, { seed: 3, setTimer: (fn) => pending.push(fn), clearTimer: () => {} });
    const n0 = nodes.length;
    amb.start();
    // The drone/wind bus connects straight into the master (non-positional).
    const bus = nodes.slice(n0).find((n) => n.kind === "gain" && n.outs.includes(master));
    expect(bus).toBeDefined();
    expect(nodes.slice(n0).some((n) => n.kind === "panner")).toBe(false);
    const pannersBefore = nodes.filter((n) => n.kind === "panner").length;
    pending.shift()!();
    const creakPanners = nodes.filter((n) => n.kind === "panner").slice(pannersBefore);
    expect(creakPanners).toHaveLength(1);
    const spots = PA.creakPositions.map((p) => [...p]);
    expect(spots).toContainEqual(pos(creakPanners[0]!));
    amb.stop();
  });

  it("plays the breath close and slightly left of the listener", () => {
    const { e, nodes } = started();
    // Listener in the play view, looking down -Z.
    e.updateListener([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0.1, 1.53, 1.12, 1], 1);
    createBreath(e).play();
    const p = nodes.filter((n) => n.kind === "panner").at(-1)!;
    const [x, y, z] = pos(p);
    expect(x).toBeCloseTo(0.1 + FIGURE.breath.offsetRight, 9);
    expect(x).toBeLessThan(0.1);
    expect(y).toBeCloseTo(1.53 + FIGURE.breath.offsetUp, 9);
    expect(z).toBeCloseTo(1.12 - FIGURE.breath.offsetForward, 9);
    expect(Math.hypot(x - 0.1, y - 1.53, z - 1.12)).toBeLessThan(0.5);
    expect(nodes.some((n) => n.kind === "stereoPanner")).toBe(false);
  });

  it("the night hiss runs from KRAKEN's screen while awake, follows brightness, and tears down asleep", () => {
    const { e, nodes } = started();
    const hiss = createNightHiss(e);
    hiss.setPosition(0.95, 1.3, 0.2);
    hiss.update(0.016, false, 1);
    expect(hiss.running).toBe(false);
    for (let i = 0; i < 120; i++) hiss.update(1 / 60, true, 1);
    expect(hiss.running).toBe(true);
    const p = nodes.filter((n) => n.kind === "panner").at(-1)!;
    expect(pos(p)).toEqual([0.95, 1.3, 0.2]);
    expect(hiss.level).toBeGreaterThan(PA.hiss.gain * 0.9);
    expect(hiss.level).toBeLessThanOrEqual(PA.hiss.gain * 1.5);
    for (let i = 0; i < 30; i++) hiss.update(1 / 60, true, 0); // dropout: silent
    expect(hiss.level).toBeLessThan(PA.hiss.gain * 0.05);
    for (let i = 0; i < 240; i++) hiss.update(1 / 60, false, 1);
    expect(hiss.running).toBe(false);
    expect(p.outs).toHaveLength(0);
  });

  it("the pen scratch plays at the hero speaker", () => {
    const { e, nodes } = started();
    createPenScratch(e).play(1);
    const g = nodes.filter((n) => n.kind === "gain").at(-1)!;
    expect(g.outs).toEqual([e.positional!.heroPanner as unknown as FakeNode]);
  });

  it("never throws without an AudioContext", () => {
    const e = createAudioEngine(() => null);
    e.start();
    expect(() => {
      e.updateListener([], 0.5);
      e.updateListener(new Float32Array(16), Number.NaN);
      createJoystickClick(e).play(0, 0, 0);
      createBreath(e).play();
      const h = createNightHiss(e);
      h.setPosition(Number.NaN, 0, 0);
      h.update(0.016, true, 1);
    }).not.toThrow();
    expect(e.positional).toBeNull();
    expect(e.connectAt({} as AudioNode, 0, 0, 0)).toBeNull();
    expect(e.connectHero({} as AudioNode)).toBe(false);
  });
});
