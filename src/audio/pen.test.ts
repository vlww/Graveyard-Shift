import { describe, expect, it } from "vitest";
import { PEN, penStrokes } from "./pen";

describe("pen scratch strokes", () => {
  it("fill the reveal time with quiet, in-range strokes that never overrun it", () => {
    const s = penStrokes(1, 7);
    expect(s.length).toBeGreaterThan(5);
    for (let i = 0; i < s.length; i++) {
      const k = s[i]!;
      expect(k.start + k.dur).toBeLessThanOrEqual(1 + 1e-9);
      expect(k.gain).toBeLessThanOrEqual(PEN.gain);
      expect(k.freq).toBeGreaterThanOrEqual(PEN.freqMin);
      expect(k.freq).toBeLessThanOrEqual(PEN.freqMax);
      if (i > 0) expect(k.start).toBeGreaterThan(s[i - 1]!.start + s[i - 1]!.dur);
    }
    expect(penStrokes(0)).toEqual([]);
    expect(penStrokes(Number.NaN)).toEqual([]);
  });
});
