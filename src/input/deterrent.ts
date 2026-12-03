// Deterrent_Counter (polish brief 3 §4, Requirement 49.6-49.8): clicks on the
// hero's painted joystick and FIRE button do nothing in the game, but the third
// counted click within 8 s opens How to Play with "PLAY WITH YOUR KEYBOARD!".
//
// PURE: no DOM, no Three.js, no clock. The caller passes the click time (s) and
// whether help is already open (then the count is held at zero, so the warning
// cannot re-trigger while the page is up). The state is a small mutable record
// so a click allocates nothing.

export const DETERRENT = { clicks: 3, windowSeconds: 8 } as const;

/** Times (s) of the counted clicks since the last reset: `t0` oldest, `t1` newer. */
export interface DeterrentState {
  t0: number;
  t1: number;
  count: 0 | 1 | 2;
}

export function createDeterrent(): DeterrentState {
  return { t0: 0, t1: 0, count: 0 };
}

/** True when the click at `t0` is no longer inside the window ending at `t` (or the clock went back). */
function stale(t0: number, t: number): boolean {
  return t - t0 > DETERRENT.windowSeconds || t0 > t;
}

/**
 * Register one click at time `t` (s). Returns true exactly when this click is
 * the third counted click within 8 s (this click and the two before it all lie
 * within 8 s of it); the count then resets to zero. While help is open, or for
 * a non-finite time, the count resets and nothing signals. Mutates `s`.
 */
export function registerClick(s: DeterrentState, t: number, helpOpen: boolean): boolean {
  if (helpOpen || !Number.isFinite(t)) {
    s.count = 0;
    return false;
  }
  // Forget clicks older than the window (or stored after t: a clock reset).
  if (s.count === 2 && stale(s.t0, t)) {
    s.t0 = s.t1;
    s.count = 1;
  }
  if (s.count >= 1 && stale(s.t0, t)) s.count = 0;
  if (s.count === 2) {
    s.count = 0;
    return true;
  }
  if (s.count === 0) {
    s.t0 = t;
    s.count = 1;
  } else {
    s.t1 = t;
    s.count = 2;
  }
  return false;
}
