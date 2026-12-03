// Positional sound (feature brief 2 §7.2, Requirement 37.4-37.7). Web Audio
// only, no audio files.
//
// Graph (built once by the engine, inside its existing master chain):
//
//   game SFX -> hero PannerNode (HRTF, (0, 1.6, 0.05)) --+
//   creaks / clicks / hiss -> their own PannerNodes -----+-> roomIn
//   breath -> PannerNode near the listener --------------+
//
//   roomIn -> dry Gain (1 - wet) ----------------------+-> master -> 3.8 kHz lowpass
//   roomIn -> Convolver (generated 2.8 s IR) -> wet Gain -+   -> compressor -> out
//
// The drone and wind connect straight into `master` (non-positional, dry),
// plus a small view-dependent send into `reverbInput` (the Convolver itself,
// so it shares the wet gain; polish brief 3 §8).
// The AudioListener follows the camera every frame through its AudioParams
// (positionX...upZ) or, on older engines, setPosition / setOrientation. The wet
// mix follows the camera rig's playProgress.
//
// Feature-detected: without createPanner the sources connect to roomIn
// unpanned; without createConvolver roomIn is `master` itself. Nothing here
// throws; `update` allocates nothing.
import { POSITIONAL_AUDIO as PA } from "../atmosphere/config";
import {
  createListenerPose,
  fillImpulse,
  listenerFromMatrix,
  listenerOffset,
  wetMix,
  type ListenerPose,
} from "./positionalSpec";

export interface Positional {
  /** Input of the hero speaker's panner (game SFX connect here). */
  readonly heroInput: AudioNode;
  /** Input of the room bus (dry + reverb send). */
  readonly roomInput: AudioNode;
  /** The hero speaker's panner (null when panners are unsupported). */
  readonly heroPanner: PannerNode | null;
  /** Reverb parts (null when convolvers are unsupported). */
  readonly convolver: ConvolverNode | null;
  /** Direct reverb send input (the convolver; its output passes the wet gain). Null without convolvers. */
  readonly reverbInput: AudioNode | null;
  readonly dry: GainNode | null;
  readonly wet: GainNode | null;
  /** Current wet level. */
  readonly wetLevel: number;
  /** Listener pose last applied. */
  readonly listener: Readonly<ListenerPose>;
  /** Persistent and one-shot panners created so far (inspection). */
  readonly pannerCount: number;
  /**
   * Connect `node` through a new PannerNode at (x, y, z) into the room bus.
   * Returns the panner (disconnect it with the source when the sound ends),
   * `node` itself when panners are unsupported, or null on failure.
   */
  connectAt(node: AudioNode, x: number, y: number, z: number): AudioNode | null;
  /** Like `connectAt`, at a point right / up / forward meters from the listener. */
  connectNearListener(node: AudioNode, right: number, up: number, forward: number): AudioNode | null;
  /** Follow the camera (column-major world matrix) and blend the wet mix. Allocation-free. */
  update(matrixWorld: ArrayLike<number>, playProgress: number): void;
}

type ListenerLike = AudioListener & {
  positionX?: AudioParam;
  positionY?: AudioParam;
  positionZ?: AudioParam;
  forwardX?: AudioParam;
  forwardY?: AudioParam;
  forwardZ?: AudioParam;
  upX?: AudioParam;
  upY?: AudioParam;
  upZ?: AudioParam;
  setPosition?: (x: number, y: number, z: number) => void;
  setOrientation?: (fx: number, fy: number, fz: number, ux: number, uy: number, uz: number) => void;
};

type PannerLike = PannerNode & {
  positionX?: AudioParam;
  setPosition?: (x: number, y: number, z: number) => void;
};

/** Seeded [0, 1) generator for the IR noise (deterministic per seed). */
function xorshift(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}

function setParam(p: AudioParam | undefined, v: number): boolean {
  if (!p) return false;
  if (p.value !== v) p.value = v;
  return true;
}

function placePanner(p: PannerLike, x: number, y: number, z: number): void {
  const fx = Number.isFinite(x) ? x : 0;
  const fy = Number.isFinite(y) ? y : 0;
  const fz = Number.isFinite(z) ? z : 0;
  if (p.positionX && p.positionY && p.positionZ) {
    p.positionX.value = fx;
    p.positionY.value = fy;
    p.positionZ.value = fz;
  } else if (typeof p.setPosition === "function") {
    p.setPosition(fx, fy, fz);
  }
}

/** Build the positional graph feeding `master`. Throws only if the context does (caller guards). */
export function createPositional(c: AudioContext, master: AudioNode, seed = 0x51ee7): Positional {
  const canPan = typeof (c as { createPanner?: unknown }).createPanner === "function";
  const canVerb = typeof (c as { createConvolver?: unknown }).createConvolver === "function";
  let pannerCount = 0;

  let roomInput: AudioNode = master;
  let dry: GainNode | null = null;
  let wet: GainNode | null = null;
  let convolver: ConvolverNode | null = null;
  let wetLevel = wetMix(0);
  if (canVerb) {
    const input = c.createGain();
    dry = c.createGain();
    wet = c.createGain();
    dry.gain.value = 1 - wetLevel;
    wet.gain.value = wetLevel;
    convolver = c.createConvolver();
    const len = Math.max(1, Math.floor(c.sampleRate * PA.irSeconds));
    const ir = c.createBuffer(2, len, c.sampleRate);
    fillImpulse(ir.getChannelData(0), ir.getChannelData(1), c.sampleRate, xorshift(seed));
    convolver.normalize = true;
    convolver.buffer = ir;
    input.connect(dry);
    input.connect(convolver);
    convolver.connect(wet);
    dry.connect(master);
    wet.connect(master);
    roomInput = input;
  }

  function makePanner(x: number, y: number, z: number): PannerNode | null {
    if (!canPan) return null;
    const p = c.createPanner() as PannerLike;
    p.panningModel = "HRTF";
    p.distanceModel = "inverse";
    p.refDistance = PA.refDistance;
    p.rolloffFactor = PA.rolloffFactor;
    p.maxDistance = PA.maxDistance;
    placePanner(p, x, y, z);
    p.connect(roomInput);
    pannerCount++;
    return p;
  }

  const [hx, hy, hz] = PA.heroSpeaker;
  const heroPanner = makePanner(hx, hy, hz);
  const heroInput: AudioNode = heroPanner ?? roomInput;

  const pose = createListenerPose();
  const near: [number, number, number] = [0, 0, 0];
  const listener = (c as { listener?: ListenerLike }).listener ?? null;

  function connectAt(node: AudioNode, x: number, y: number, z: number): AudioNode | null {
    try {
      const p = makePanner(x, y, z);
      if (p) {
        node.connect(p);
        return p;
      }
      node.connect(roomInput);
      return node;
    } catch {
      return null;
    }
  }

  function applyListener(): void {
    const l = listener;
    if (!l) return;
    const P = pose;
    if (!(setParam(l.positionX, P.px) && setParam(l.positionY, P.py) && setParam(l.positionZ, P.pz))) {
      if (typeof l.setPosition === "function") l.setPosition(P.px, P.py, P.pz);
    }
    if (
      !(
        setParam(l.forwardX, P.fx) &&
        setParam(l.forwardY, P.fy) &&
        setParam(l.forwardZ, P.fz) &&
        setParam(l.upX, P.ux) &&
        setParam(l.upY, P.uy) &&
        setParam(l.upZ, P.uz)
      )
    ) {
      if (typeof l.setOrientation === "function") l.setOrientation(P.fx, P.fy, P.fz, P.ux, P.uy, P.uz);
    }
  }

  return {
    heroInput,
    roomInput,
    heroPanner,
    convolver,
    reverbInput: convolver,
    dry,
    wet,
    get wetLevel() {
      return wetLevel;
    },
    listener: pose,
    get pannerCount() {
      return pannerCount;
    },
    connectAt,
    connectNearListener(node: AudioNode, right: number, up: number, forward: number): AudioNode | null {
      listenerOffset(pose, right, up, forward, near);
      return connectAt(node, near[0], near[1], near[2]);
    },
    update(matrixWorld: ArrayLike<number>, playProgress: number): void {
      try {
        listenerFromMatrix(matrixWorld, pose);
        applyListener();
        const w = wetMix(playProgress);
        if (Math.abs(w - wetLevel) > 1e-4) {
          wetLevel = w;
          if (dry) dry.gain.value = 1 - w;
          if (wet) wet.gain.value = w;
        }
      } catch {
        // Never let audio break the frame loop.
      }
    },
  };
}
