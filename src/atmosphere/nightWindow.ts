// Night window (feature brief 2 §5, Requirement 35.1-35.2).
//
// PURE: no DOM import and no Three.js import. `isNightWindow` is true when the
// local hour is in [NIGHT_WINDOW.startHour, NIGHT_WINDOW.endHour) = [0, 5), so
// 23:59 is false, 00:00 is true, 04:59 is true and 05:00 is false. The `?hour=N`
// demo parameter (parsed by `parseHourOverride`) replaces the clock's hour.
import { NIGHT_WINDOW } from "./config";

/** True when `h` is a valid hour override: an integer in [0, 23]. */
function validHour(h: unknown): h is number {
  return typeof h === "number" && Number.isInteger(h) && h >= 0 && h <= 23;
}

/**
 * True exactly when the hour is in [0, 5). The hour is `hourOverride` when it
 * is an integer in [0, 23]; otherwise (undefined, NaN, fractional, out of
 * range) the override is ignored and `date.getHours()` (local time) is used.
 */
export function isNightWindow(date: Date, hourOverride?: number): boolean {
  const h = validHour(hourOverride) ? hourOverride : date.getHours();
  return h >= NIGHT_WINDOW.startHour && h < NIGHT_WINDOW.endHour;
}

/**
 * Parse the `?hour=N` value. Returns the hour for a plain integer string in
 * [0, 23] ("3", "03", "23"), otherwise undefined (so it is ignored).
 */
export function parseHourOverride(raw: string | null | undefined): number | undefined {
  if (typeof raw !== "string" || !/^\s*\d{1,2}\s*$/.test(raw)) return undefined;
  const h = Number(raw);
  return validHour(h) ? h : undefined;
}
