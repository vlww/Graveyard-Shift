// Deterministic pseudo-random number generator for the pure game simulation.
//
// PURE TypeScript: no DOM, no Three.js, and NO `Math.random` anywhere. The
// simulation draws all randomness from an explicit `RngState` so that a given
// `(GameState, InputCommand, dt)` always yields the same result and property
// tests (fast-check) are reproducible and shrinkable. See requirements 2.2.
//
// Algorithm: xoshiro128** — a fast, well-distributed 32-bit generator whose
// state is four 32-bit words, matching `RngState { s0, s1, s2, s3 }`. Seeding
// uses SplitMix32 to expand a single 32-bit seed into a well-distributed,
// never-all-zero state (the all-zero state is xoshiro's degenerate fixed
// point).

import type { RngState } from "./types";

/** Default PRNG seed used when none is supplied (golden-ratio constant). */
export const DEFAULT_SEED = 0x9e3779b9;

/** Rotate a 32-bit value left by `k` bits. */
function rotl(x: number, k: number): number {
  return ((x << k) | (x >>> (32 - k))) >>> 0;
}

/**
 * Expand a single 32-bit seed into a full `RngState` using SplitMix32. This
 * guarantees a well-distributed, non-zero state so the xoshiro128** generator
 * never starts from the all-zero fixed point. Pure function; allocates and
 * returns a fresh state object.
 */
export function seedRng(seed: number = DEFAULT_SEED): RngState {
  let z = seed >>> 0;
  const next = (): number => {
    z = (z + 0x9e3779b9) >>> 0;
    let x = z;
    x = Math.imul(x ^ (x >>> 16), 0x21f0aaad) >>> 0;
    x = Math.imul(x ^ (x >>> 15), 0x735a2d97) >>> 0;
    return (x ^ (x >>> 15)) >>> 0;
  };
  const s0 = next();
  const s1 = next();
  const s2 = next();
  const s3 = next();
  // Ensure the state is not entirely zero (degenerate for xoshiro).
  return s0 | s1 | s2 | s3 ? { s0, s1, s2, s3 } : { s0: 1, s1: 2, s2: 3, s3: 4 };
}

/**
 * Advance the generator one step and return the raw 32-bit output as an
 * unsigned integer in `[0, 2^32)`. MUTATES `state` in place (advances the four
 * words); no global state, no `Math.random`.
 */
export function nextUint32(state: RngState): number {
  const { s0, s1, s2, s3 } = state;

  // xoshiro128** scrambler: result = rotl(s1 * 5, 7) * 9
  const result = (Math.imul(rotl(Math.imul(s1, 5) >>> 0, 7), 9) >>> 0);

  // State transition.
  const t = (s1 << 9) >>> 0;
  let ns2 = (s2 ^ s0) >>> 0;
  const ns3 = (s3 ^ s1) >>> 0;
  const ns1 = (s1 ^ ns2) >>> 0;
  const ns0 = (s0 ^ ns3) >>> 0;
  ns2 = (ns2 ^ t) >>> 0;
  const ns3f = rotl(ns3, 11);

  state.s0 = ns0;
  state.s1 = ns1;
  state.s2 = ns2;
  state.s3 = ns3f;

  return result;
}

/**
 * Draw a float in `[0, 1)`. MUTATES `state` in place and returns the value.
 * Uses the top 24 bits of the 32-bit output for a uniform value with no bias
 * toward either endpoint.
 */
export function nextFloat(state: RngState): number {
  // Top 24 bits / 2^24 gives a uniform value in [0, 1).
  return (nextUint32(state) >>> 8) / 0x1000000;
}

/**
 * Draw a float uniformly in `[lo, hi)`. MUTATES `state` in place and returns
 * the value. If `hi <= lo` the result collapses to `lo`.
 */
export function randomBetween(state: RngState, lo: number, hi: number): number {
  return lo + (hi - lo) * nextFloat(state);
}

/**
 * Draw a float in `[0, 1)` — an alias of `nextFloat` intended for probability
 * checks (e.g. `roll(rng) < p`). MUTATES `state` in place and returns the
 * value.
 */
export function roll(state: RngState): number {
  return nextFloat(state);
}
