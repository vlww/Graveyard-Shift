// Pure helpers for the taped high-score note (feature brief 2 §6,
// Requirement 36.5, 36.7). No Three.js, no DOM: the paper's out-of-plane
// displacement, the per-character handwriting jitter, the note's text lines,
// and the reveal progress, so they can be unit tested.
import type { HiEntry } from "../game/types";

export interface NoteShape {
  /** Peak bow off the bezel at the middle, m. */
  curl: number;
  /** Lift of the free lower-right corner, m. */
  cornerLift: number;
  /** Crumple noise amplitude, m. */
  crumple: number;
}

/** Hash of two integers to [0, 1). */
function hash2(x: number, y: number): number {
  let h = (Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Smooth value noise in [-1, 1] on a lattice of `cells` per unit. */
function valueNoise(u: number, v: number, cells: number): number {
  const x = u * cells;
  const y = v * cells;
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const fx = x - xi;
  const fy = y - yi;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const a = hash2(xi, yi);
  const b = hash2(xi + 1, yi);
  const c = hash2(xi, yi + 1);
  const d = hash2(xi + 1, yi + 1);
  return (a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy) * 2 - 1;
}

/**
 * Out-of-plane displacement (m, toward the viewer) of the paper at
 * `(u, v)` in [0, 1]² (u left -> right, v bottom -> top). The two taped top
 * corners stay on the bezel; the middle bows gently; the lower-right corner
 * lifts by `cornerLift`; low-amplitude noise crumples the sheet. Always
 * finite and >= 0 (the paper never sinks into the bezel).
 */
export function noteDisplacement(u: number, v: number, shape: NoteShape): number {
  const uu = Number.isFinite(u) ? Math.min(1, Math.max(0, u)) : 0;
  const vv = Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0;
  // Gentle curl: bows across the width, more toward the free bottom edge.
  const bow = Math.sin(Math.PI * uu) * (0.55 + 0.45 * (1 - vv));
  // Lower-right corner lift: quadratic falloff from the corner.
  const cu = Math.max(0, (uu - 0.5) / 0.5);
  const cv = Math.max(0, (0.5 - vv) / 0.5);
  const lift = cu * cu * cv * cv;
  // Crumple: two octaves of value noise, faded out at the taped top corners.
  const n = valueNoise(uu, vv, 4) * 0.7 + valueNoise(uu + 3.1, vv + 1.7, 9) * 0.3;
  const edgeU = Math.max(0, Math.abs(uu - 0.5) * 2 - 0.5) / 0.5; // 0 mid, 1 at the sides
  const top = Math.max(0, (vv - 0.7) / 0.3); // 0 below 70%, 1 at the top edge
  const crumple = (0.5 + 0.5 * n) * (1 - edgeU * top);
  const z = shape.curl * bow + shape.cornerLift * lift + shape.crumple * crumple;
  return Number.isFinite(z) && z > 0 ? z : 0;
}

/** Deterministic per-character jitter (rotation rad, baseline px) for line `seed`, char `i`. */
export function charJitter(seed: number, i: number, maxRot: number, maxBaseline: number): { rot: number; dy: number } {
  const r = hash2(seed, i * 2 + 1) * 2 - 1;
  const b = hash2(seed + 7, i * 2) * 2 - 1;
  return { rot: r * maxRot, dy: b * maxBaseline };
}

/** A stable small integer hash of a string (seeds the jitter of a line). */
export function stringSeed(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0;
  return h & 0x7fffffff;
}

/** Score as written on the note: at least 5 digits ("05150"). */
export function noteScore(score: number): string {
  const v = Number.isFinite(score) && score > 0 ? Math.floor(score) : 0;
  return String(v).padStart(5, "0");
}

/** The handwritten line for entry `rank` (0-based): "1. VLR 49450". */
export function noteLine(rank: number, e: HiEntry): string {
  return `${rank + 1}. ${e.initials} ${noteScore(e.score)}`;
}

/**
 * Handwriting reveal progress in [0, 1] after `t` seconds of a `seconds`-long
 * reveal: quick start, slight slow-down at the end, like a pen finishing a
 * line. Non-finite or negative `t` gives 0; `t >= seconds` gives 1.
 */
export function revealProgress(t: number, seconds: number): number {
  if (!Number.isFinite(t) || t <= 0) return 0;
  if (!(seconds > 0) || t >= seconds) return 1;
  const x = t / seconds;
  return 1 - (1 - x) * (1 - x) * (1 - 0.35 * x);
}
