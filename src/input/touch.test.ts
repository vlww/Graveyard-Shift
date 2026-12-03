// Tests for touch input (task 18.1, brief §10). The pure zone mapping is unit
// and property tested; createTouch / createInputSource are exercised through
// Node's EventTarget with plain Events carrying PointerEvent fields.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fc from "fast-check";
import { touchZones, zoneOf, createTouch } from "./touch";
import { createInputSource } from "./index";

describe("touch zones", () => {
  it("maps thirds to left / fire / right with boundaries in the middle", () => {
    expect(zoneOf(0, 900)).toBe("left");
    expect(zoneOf(299.9, 900)).toBe("left");
    expect(zoneOf(300, 900)).toBe("fire");
    expect(zoneOf(450, 900)).toBe("fire");
    expect(zoneOf(600, 900)).toBe("fire");
    expect(zoneOf(600.1, 900)).toBe("right");
    expect(zoneOf(900, 900)).toBe("right");
  });

  it("combines several touches and reports nothing with no touches", () => {
    expect(touchZones([], 900)).toEqual({ left: false, right: false, fire: false });
    expect(touchZones([10, 450], 900)).toEqual({ left: true, right: false, fire: true });
    expect(touchZones([10, 890], 900)).toEqual({ left: true, right: true, fire: false });
    expect(touchZones([10, 890, 1], 900, undefined, 1)).toEqual({
      left: true,
      right: false,
      fire: false,
    });
  });

  // **Validates: Requirements 21.1, 21.2**
  it("property: every x maps to exactly one zone, ordered left < fire < right", () => {
    fc.assert(
      fc.property(
        fc.double({ min: -1e4, max: 1e4, noNaN: true }),
        fc.double({ min: 1, max: 1e4, noNaN: true }),
        (x, w) => {
          const z = touchZones([x], w);
          const n = Number(z.left) + Number(z.right) + Number(z.fire);
          expect(n).toBe(1);
          expect(z.left).toBe(x < w / 3);
          expect(z.right).toBe(x > (2 * w) / 3);
          // Monotone: moving right never moves the zone back to the left.
          const rank = { left: 0, fire: 1, right: 2 } as const;
          expect(rank[zoneOf(x, w)]).toBeLessThanOrEqual(rank[zoneOf(x + 1, w)]);
        },
      ),
    );
  });

  // **Validates: Requirements 21.1, 21.2**
  it("property: a set of touches holds exactly the union of their zones", () => {
    fc.assert(
      fc.property(
        fc.array(fc.double({ min: 0, max: 2000, noNaN: true }), { maxLength: 6 }),
        fc.double({ min: 1, max: 2000, noNaN: true }),
        (xs, w) => {
          const z = touchZones(xs, w);
          const zs = xs.map((x) => zoneOf(x, w));
          expect(z.left).toBe(zs.includes("left"));
          expect(z.right).toBe(zs.includes("right"));
          expect(z.fire).toBe(zs.includes("fire"));
        },
      ),
    );
  });
});

function fire(t: EventTarget, type: string, fields: Record<string, unknown>): Event {
  const e = new Event(type, { cancelable: true });
  const { target, ...rest } = fields;
  Object.assign(e, rest);
  if (target !== undefined) Object.defineProperty(e, "target", { value: target });
  t.dispatchEvent(e);
  return e;
}
const touch = (pointerId: number, clientX: number) => ({
  pointerId,
  pointerType: "touch",
  clientX,
  clientY: 100,
  button: 0,
  isPrimary: pointerId === 1,
});

describe("createTouch", () => {
  const g = globalThis as { innerWidth?: number };
  let saved: number | undefined;
  beforeEach(() => {
    saved = g.innerWidth;
    g.innerWidth = 900;
  });
  afterEach(() => {
    g.innerWidth = saved;
  });

  it("tracks touches across zones, latches taps and coin edges, ignores mouse/UI", () => {
    const t = new EventTarget();
    const src = createTouch(t);
    const first = src.poll();
    expect([first.moveLeft, first.moveRight, first.fire, first.insertCoin]).toEqual([
      false,
      false,
      false,
      false,
    ]);

    const down = fire(t, "pointerdown", touch(1, 100));
    expect(down.defaultPrevented).toBe(true);
    let c = src.poll();
    expect(c).toBe(first);
    expect([c.moveLeft, c.moveRight, c.fire, c.insertCoin]).toEqual([true, false, false, true]);
    c = src.poll();
    expect([c.moveLeft, c.insertCoin]).toEqual([true, false]); // held, edge consumed

    fire(t, "pointerdown", touch(2, 450)); // second finger fires
    fire(t, "pointermove", touch(1, 800)); // first finger slides to the right third
    c = src.poll();
    expect([c.moveLeft, c.moveRight, c.fire]).toEqual([false, true, true]);

    fire(t, "pointerup", touch(2, 450));
    fire(t, "pointercancel", touch(1, 800));
    c = src.poll();
    expect([c.moveLeft, c.moveRight, c.fire]).toEqual([false, false, false]);

    // A tap shorter than a frame still registers for one poll.
    fire(t, "pointerdown", touch(3, 450));
    fire(t, "pointerup", touch(3, 450));
    c = src.poll();
    expect([c.fire, c.insertCoin]).toEqual([true, true]);
    expect(src.poll().fire).toBe(false);

    // Mouse pointers and overlay UI are ignored.
    fire(t, "pointerdown", { ...touch(4, 10), pointerType: "mouse" });
    fire(t, "pointerdown", { ...touch(5, 10), target: { closest: () => ({}) } });
    c = src.poll();
    expect([c.moveLeft, c.insertCoin]).toEqual([false, false]);

    expect(src.mousePos()).toEqual({ x: 0, y: 0 });
    src.dispose();
    fire(t, "pointerdown", touch(6, 10));
    expect(src.poll().moveLeft).toBe(false);
  });

  it("createInputSource merges keyboard, mouse, and touch with one coin per tap", () => {
    const t = new EventTarget();
    const src = createInputSource(t);
    fire(t, "pointerdown", touch(1, 100)); // latched by both mouse.ts and touch.ts
    fire(t, "keydown", { code: "KeyX", repeat: false });
    let c = src.poll();
    expect([c.moveLeft, c.fire, c.insertCoin]).toEqual([true, true, true]);
    c = src.poll();
    expect(c.insertCoin).toBe(false);

    // Touch drags never swing the camera; a mouse move does.
    const pos = src.mousePos();
    fire(t, "pointermove", touch(1, 800));
    expect(src.mousePos()).toEqual({ x: 0, y: 0 });
    fire(t, "pointermove", { pointerType: "mouse", clientX: 0, clientY: 0 });
    expect(src.mousePos()).toBe(pos);
    expect(pos.x).toBe(-1);

    fire(t, "keydown", { code: "KeyC", repeat: false });
    expect(src.poll().toggleCamera).toBe(true);
    src.dispose();
    fire(t, "keydown", { code: "KeyD", repeat: false });
    expect(src.poll().moveRight).toBe(false);
  });
});

describe("initials touch gestures (Requirement 36.9)", () => {
  it("taps move slots / step the letter, swipes cycle, long presses give nothing", async () => {
    const { initialsTouchAction } = await import("./touch");
    expect(initialsTouchAction("left", 0, 0.1)).toBe("slotLeft");
    expect(initialsTouchAction("right", 3, 0.1)).toBe("slotRight");
    expect(initialsTouchAction("fire", -2, 0.1)).toBe("cycleUp");
    expect(initialsTouchAction("left", -60, 0.3)).toBe("cycleUp");
    expect(initialsTouchAction("right", 60, 0.9)).toBe("cycleDown");
    expect(initialsTouchAction("fire", 0, 0.8)).toBeNull();
  });
});
describe("initials touch key codes (Requirement 52.10, 52.11)", () => {
  const g = globalThis as { innerWidth?: number };
  let saved: number | undefined;
  beforeEach(() => {
    saved = g.innerWidth;
    g.innerWidth = 900;
    vi.useFakeTimers({ toFake: ["performance"] });
  });
  afterEach(() => {
    g.innerWidth = saved;
    vi.useRealTimers();
  });
  it("a long press in the middle appends Enter once; taps append slot / cycle codes", () => {
    const t = new EventTarget();
    const src = createTouch(t);
    fire(t, "pointerdown", touch(1, 450));
    expect(src.poll().initialsKeys).toBe("");
    vi.advanceTimersByTime(600);
    expect(src.poll().initialsKeys).toBe("\n");
    vi.advanceTimersByTime(600);
    expect(src.poll().initialsKeys).toBe(""); // once per touch
    fire(t, "pointerup", touch(1, 450));
    expect(src.poll().initialsKeys).toBe(""); // the held touch gives no tap code
    fire(t, "pointerdown", touch(2, 10));
    fire(t, "pointerup", touch(2, 10));
    fire(t, "pointerdown", touch(3, 890));
    fire(t, "pointerup", touch(3, 890));
    fire(t, "pointerdown", touch(4, 450));
    fire(t, "pointerup", touch(4, 450));
    expect(src.poll().initialsKeys).toBe("<>^");
    src.dispose();
  });
});
