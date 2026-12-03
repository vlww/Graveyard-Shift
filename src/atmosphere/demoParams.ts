// Demo / recording URL parameters (feature brief 2 §8, Requirement 38).
//
// PURE: no DOM import and no Three.js import. `parseDemoParams` takes the raw
// `location.search` string and returns only the values that are valid; every
// absent or invalid value is left undefined (skipTitle: false) so the caller
// uses the normal default. These work in production builds on purpose (they
// are for recording the demo video), unlike the dev-only `?cam` / `__gs` hooks.
//
//   ?hour=N      integer 0-23            -> forces the night-window hour
//   ?creep=V     decimal number in [0,1] -> starting creep (and displayCreep)
//   ?figure=S    0, 1 or 2               -> starting figure station
//   ?skipTitle=1 exactly "1"             -> skip the title screen
//   ?resetScores=1 exactly "1"           -> clear the saved high scores (Requirement 55.6, 55.7)
import { parseHourOverride } from "./nightWindow";

export interface DemoParams {
  hour?: number;
  creep?: number;
  figure?: 0 | 1 | 2;
  skipTitle: boolean;
  /** True only for `resetScores=1` exactly: clear the saved high scores on load. */
  resetScores: boolean;
}

/** Plain decimal: "0.8", ".5", "1", "1.0", "0". No exponent, hex, sign junk or blanks. */
const DECIMAL = /^\s*\+?(\d+\.?\d*|\.\d+)\s*$/;

/** `?creep` value: a plain decimal in [0, 1], else undefined (out of range is ignored). */
export function parseCreepParam(raw: string | null | undefined): number | undefined {
  if (typeof raw !== "string" || !DECIMAL.test(raw)) return undefined;
  const v = Number(raw);
  return Number.isFinite(v) && v >= 0 && v <= 1 ? v : undefined;
}

/** `?figure` value: exactly a station 0, 1 or 2 (surrounding blanks allowed), else undefined. */
export function parseFigureParam(raw: string | null | undefined): 0 | 1 | 2 | undefined {
  if (typeof raw !== "string") return undefined;
  const t = raw.trim();
  return t === "0" || t === "1" || t === "2" ? (Number(t) as 0 | 1 | 2) : undefined;
}

/** Parse the demo params from a `location.search` string (leading "?" optional). Never throws. */
export function parseDemoParams(search: string): DemoParams {
  let q: URLSearchParams;
  try {
    q = new URLSearchParams(typeof search === "string" ? search : "");
  } catch {
    return { skipTitle: false, resetScores: false };
  }
  const out: DemoParams = {
    skipTitle: q.get("skipTitle")?.trim() === "1",
    resetScores: q.get("resetScores") === "1",
  };
  const hour = parseHourOverride(q.get("hour"));
  if (hour !== undefined) out.hour = hour;
  const creep = parseCreepParam(q.get("creep"));
  if (creep !== undefined) out.creep = creep;
  const figure = parseFigureParam(q.get("figure"));
  if (figure !== undefined) out.figure = figure;
  return out;
}
