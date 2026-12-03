// Unit tests for keyboard/mouse input (task 14.2). The pure keymap reducer is
// tested directly; createKeyboardMouse is exercised through Node's built-in
// EventTarget with plain Events carrying KeyboardEvent/PointerEvent fields.
import { describe, it, expect } from "vitest";
import fc from "fast-check";
import type { InputCommand, Phase } from "../game/types";
import {
  applyKey,
  clearHeld,
  consumeEdges,
  createCommand,
  createKeyState,
  initialsCodeFor,
  maskForPhase,
  MAX_INITIALS_KEYS,
  shouldPreventDefault,
} from "./keymap";
import { isUiTarget, normalizePointer } from "./mouse";
import { createKeyboardMouse } from "./index";

function poll(state = createKeyState()) {
  return consumeEdges(state, createCommand());
}

describe("keymap reducer", () => {
  it("maps held keys to move and fire", () => {
    const cases: [string, "moveLeft" | "moveRight" | "fire"][] = [
      ["ArrowLeft", "moveLeft"],
      ["KeyA", "moveLeft"],
      ["ArrowRight", "moveRight"],
      ["KeyD", "moveRight"],
      ["Space", "fire"],
      ["KeyZ", "fire"],
      ["KeyX", "fire"],
    ];
    for (const [code, action] of cases) {
      const s = createKeyState();
      applyKey(s, code, true, false);
      expect(poll(s)[action]).toBe(true);
      expect(poll(s)[action]).toBe(true); // held, not consumed
      applyKey(s, code, false, false);
      expect(poll(s)[action]).toBe(false);
    }
  });

  it("keeps a held action while another key for it is still down", () => {
    const s = createKeyState();
    applyKey(s, "ArrowLeft", true, false);
    applyKey(s, "KeyA", true, false);
    applyKey(s, "KeyA", false, false);
    expect(poll(s).moveLeft).toBe(true);
    applyKey(s, "ArrowLeft", false, false);
    expect(poll(s).moveLeft).toBe(false);
  });

  it("reports insertCoin for exactly one poll per press", () => {
    for (const code of ["Enter", "Space", "Digit1", "Numpad1"]) {
      const s = createKeyState();
      applyKey(s, code, true, false);
      expect(poll(s).insertCoin).toBe(true);
      expect(poll(s).insertCoin).toBe(false);
    }
  });

  it("reports toggleCamera for exactly one poll per press of C", () => {
    const s = createKeyState();
    applyKey(s, "KeyC", true, false);
    const out = createCommand();
    expect(consumeEdges(s, out).toggleCamera).toBe(true);
    expect(consumeEdges(s, out).toggleCamera).toBe(false);
  });

  it("reports toggleFlash for exactly one poll per fresh press of F (Requirement 50.4)", () => {
    const s = createKeyState();
    const out = createCommand();
    applyKey(s, "KeyF", true, false);
    expect(consumeEdges(s, out).toggleFlash).toBe(true);
    expect(consumeEdges(s, out).toggleFlash).toBe(false);
    applyKey(s, "KeyF", true, true); // auto-repeat while held
    expect(consumeEdges(s, out).toggleFlash).toBe(false);
    applyKey(s, "KeyF", false, false);
    applyKey(s, "KeyF", true, false);
    expect(consumeEdges(s, out).toggleFlash).toBe(true);
    for (const code of ["KeyC", "KeyH", "Space", "Enter"]) {
      applyKey(s, code, true, false);
      expect(consumeEdges(s, out).toggleFlash).toBe(false);
    }
  });
  it("ignores auto-repeat keydowns for edges", () => {
    const s = createKeyState();
    applyKey(s, "Enter", true, false);
    poll(s);
    applyKey(s, "Enter", true, true);
    applyKey(s, "KeyC", true, true);
    const c = poll(s);
    expect(c.insertCoin).toBe(false);
    expect(c.toggleCamera).toBe(false);
  });

  it("clearHeld releases every held key but leaves pending edges", () => {
    const s = createKeyState();
    for (const code of ["ArrowLeft", "KeyD", "Space"]) applyKey(s, code, true, false);
    clearHeld(s);
    const c = poll(s);
    expect([c.moveLeft, c.moveRight, c.fire]).toEqual([false, false, false]);
    expect(c.insertCoin).toBe(true);
  });

  it("prevents default only for arrows, Space, and Backspace", () => {
    for (const code of ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Space", "Backspace"]) {
      expect(shouldPreventDefault(code)).toBe(true);
    }
    for (const code of ["KeyA", "Enter", "KeyC", "Tab"]) {
      expect(shouldPreventDefault(code)).toBe(false);
    }
  });
});

describe("mouse helpers", () => {
  it("normalizes the pointer to [-1,1], x right, y up", () => {
    const out = { x: 0, y: 0 };
    expect(normalizePointer(0, 0, 800, 600, out)).toEqual({ x: -1, y: 1 });
    expect(normalizePointer(800, 600, 800, 600, out)).toEqual({ x: 1, y: -1 });
    expect(normalizePointer(400, 300, 800, 600, out)).toEqual({ x: 0, y: 0 });
    expect(normalizePointer(-50, 900, 800, 600, out)).toEqual({ x: -1, y: -1 });
  });

  it("treats elements inside [data-ui] as overlay UI", () => {
    expect(isUiTarget({ closest: () => ({}) } as unknown as EventTarget)).toBe(true);
    expect(isUiTarget({ closest: () => null } as unknown as EventTarget)).toBe(false);
    expect(isUiTarget(null)).toBe(false);
  });
});

function fire(t: EventTarget, type: string, fields: Record<string, unknown>): Event {
  const e = new Event(type, { cancelable: true });
  Object.assign(e, fields);
  t.dispatchEvent(e);
  return e;
}

describe("createKeyboardMouse", () => {
  it("polls a reused command and wires keys, blur, and clicks", () => {
    const t = new EventTarget();
    const src = createKeyboardMouse(t);
    const first = src.poll();

    const down = fire(t, "keydown", { code: "Space", repeat: false });
    expect(down.defaultPrevented).toBe(true);
    const c = src.poll();
    expect(c).toBe(first);
    expect(c.fire).toBe(true);
    expect(c.insertCoin).toBe(true);
    expect(src.poll().insertCoin).toBe(false);

    expect(fire(t, "keydown", { code: "KeyA", repeat: false }).defaultPrevented).toBe(false);
    fire(t, "blur", {});
    expect(src.poll().fire).toBe(false);
    expect(src.poll().moveLeft).toBe(false);

    fire(t, "pointerdown", { button: 0, isPrimary: true, pointerType: "touch", clientX: 0, clientY: 0 });
    expect(src.poll().insertCoin).toBe(true);
    fire(t, "pointerdown", { button: 2, isPrimary: true, pointerType: "touch", clientX: 0, clientY: 0 });
    expect(src.poll().insertCoin).toBe(false);

    const pos = src.mousePos();
    fire(t, "pointermove", { clientX: 0, clientY: 0 });
    expect(src.mousePos()).toBe(pos);
    expect(pos.x).toBe(-1);
    expect(pos.y).toBe(1);

    src.dispose();
    fire(t, "keydown", { code: "KeyC", repeat: false });
    expect(src.poll().toggleCamera).toBe(false);
  });

  it("maps H and ? to toggleHelp and Escape to closeHelp, one poll per press", () => {
    const t = new EventTarget();
    const src = createKeyboardMouse(t);
    for (const code of ["KeyH", "Slash"]) {
      fire(t, "keydown", { code, repeat: false });
      expect(src.poll().toggleHelp).toBe(true);
      expect(src.poll().toggleHelp).toBe(false);
      fire(t, "keydown", { code, repeat: true });
      expect(src.poll().toggleHelp).toBe(false);
    }
    fire(t, "keydown", { code: "Escape", repeat: false });
    const c = src.poll();
    expect(c.closeHelp).toBe(true);
    expect(c.toggleHelp).toBe(false);
    expect(src.poll().closeHelp).toBe(false);
    src.requestHelp();
    expect(src.poll().toggleHelp).toBe(true);
    src.dispose();
  });

  it("a touch tap over the help button toggles help and never inserts a coin", () => {
    const t = new EventTarget();
    const src = createKeyboardMouse(t);
    // Hit test: the help button covers the right half of the viewport.
    src.help.test = (ndc) => ndc.x > 0;
    const w = (globalThis as { innerWidth?: number }).innerWidth ?? 1;
    const h = (globalThis as { innerHeight?: number }).innerHeight ?? 1;
    fire(t, "pointerdown", { button: 0, isPrimary: true, pointerType: "touch", clientX: w, clientY: h / 2 });
    let c = src.poll();
    expect(c.toggleHelp).toBe(true);
    expect(c.insertCoin).toBe(false);
    fire(t, "pointerdown", { button: 0, isPrimary: true, pointerType: "touch", clientX: 0, clientY: h / 2 });
    c = src.poll();
    expect(c.toggleHelp).toBe(false);
    expect(c.insertCoin).toBe(true);
    src.dispose();
  });

  it("a mouse or pen press latches no edge and records one click position per press (Requirement 51.3)", () => {
    const t = new EventTarget();
    const src = createKeyboardMouse(t);
    src.help.test = () => true; // even over the help button: main.ts decides
    const w = (globalThis as { innerWidth?: number }).innerWidth ?? 1;
    const h = (globalThis as { innerHeight?: number }).innerHeight ?? 1;
    for (const pointerType of ["mouse", "pen", undefined]) {
      fire(t, "pointerdown", { button: 0, isPrimary: true, pointerType, clientX: w, clientY: 0 });
      const c = src.poll();
      expect(c.insertCoin).toBe(false);
      expect(c.toggleHelp).toBe(false);
      expect(c.fire || c.moveLeft || c.moveRight).toBe(false);
      expect(src.help.clickPending).toBe(true);
      expect(src.help.click).toEqual({ x: 1, y: 1 });
      src.help.clickPending = false; // main.ts consumes it
    }
    // A second press records the new position; a right click records nothing.
    fire(t, "pointerdown", { button: 0, isPrimary: true, pointerType: "mouse", clientX: 0, clientY: h });
    expect(src.help.click).toEqual({ x: -1, y: -1 });
    src.help.clickPending = false;
    fire(t, "pointerdown", { button: 2, isPrimary: true, pointerType: "mouse", clientX: w, clientY: 0 });
    expect(src.help.clickPending).toBe(false);
    // A touch tap keeps tap-to-coin and records no click.
    src.help.test = null;
    fire(t, "pointerdown", { button: 0, isPrimary: true, pointerType: "touch", clientX: 0, clientY: 0 });
    expect(src.poll().insertCoin).toBe(true);
    expect(src.help.clickPending).toBe(false);
    src.dispose();
  });

  it("a mouse move marks hover for main.ts; a touch move does not", () => {
    const t = new EventTarget();
    const src = createKeyboardMouse(t);
    fire(t, "pointermove", { pointerType: "touch", clientX: 0, clientY: 0 });
    expect(src.help.hoverMoved).toBe(false);
    fire(t, "pointermove", { pointerType: "mouse", clientX: 0, clientY: 0 });
    expect(src.help.hoverMoved).toBe(true);
    expect(src.help.hoverUi).toBe(false);
    src.dispose();
  });
});

describe("initials key codes (Requirement 52)", () => {
  it("maps letters and digits by KeyboardEvent.key (upper-cased) and named keys by code", () => {
    const cases: [string, string | undefined, string][] = [
      ["KeyA", "a", "A"],
      ["KeyD", "D", "D"],
      ["KeyQ", "a", "A"], // AZERTY: the printed letter wins
      ["KeyA", "ф", "A"], // non-Latin layout: physical code fallback
      ["Digit7", "7", "7"],
      ["Digit1", "&", "1"], // AZERTY unshifted digit row
      ["Numpad4", "ArrowLeft", "4"],
      ["Backspace", "Backspace", "\b"],
      ["Enter", "Enter", "\n"],
      ["NumpadEnter", "Enter", "\n"],
      ["Space", " ", " "],
      ["ArrowUp", "ArrowUp", "^"],
      ["ArrowDown", "ArrowDown", "v"],
      ["ArrowLeft", "ArrowLeft", "<"],
      ["ArrowRight", "ArrowRight", ">"],
    ];
    for (const [code, key, ch] of cases) expect(initialsCodeFor(code, key, false)).toBe(ch);
    for (const [code, key] of [["Slash", "?"], ["Escape", "Escape"], ["Tab", "Tab"], ["ShiftLeft", "Shift"], ["Minus", "-"]] as const) {
      expect(initialsCodeFor(code, key, false)).toBeNull();
    }
    // Ctrl / Meta / Alt combos type nothing.
    expect(initialsCodeFor("KeyA", "a", true)).toBeNull();
    expect(initialsCodeFor("Enter", "Enter", true)).toBeNull();
  });

  it("queues codes in press order for one poll, ignores auto-repeat, and caps at 8", () => {
    const s = createKeyState();
    for (const [code, key] of [["KeyV", "v"], ["KeyL", "l"], ["Backspace", "Backspace"], ["KeyR", "r"], ["Enter", "Enter"]]) {
      applyKey(s, code!, true, false, key);
    }
    applyKey(s, "KeyR", true, true, "r"); // auto-repeat: not a new code
    expect(poll(s).initialsKeys).toBe("VL\bR\n");
    expect(poll(s).initialsKeys).toBe(""); // consumed
    for (let i = 0; i < 12; i++) applyKey(s, `Digit${i % 10}`, true, false, String(i % 10));
    expect(poll(s).initialsKeys).toBe("01234567");
    expect(MAX_INITIALS_KEYS).toBe(8);
    applyKey(s, "KeyC", true, false, "c", true); // Ctrl+C
    expect(poll(s).initialsKeys).toBe("");
  });

  it("A/D and the arrows still hold movement (play is unchanged)", () => {
    const s = createKeyState();
    applyKey(s, "KeyA", true, false, "a");
    const c = poll(s);
    expect(c.moveLeft).toBe(true);
    expect(poll(s).moveLeft).toBe(true);
  });

  it("the listener forwards key, the modifiers, and prevents Backspace navigation", () => {
    const t = new EventTarget();
    const src = createKeyboardMouse(t);
    fire(t, "keydown", { code: "KeyQ", key: "a", repeat: false });
    fire(t, "keydown", { code: "KeyB", key: "b", repeat: false, metaKey: true });
    expect(fire(t, "keydown", { code: "Backspace", key: "Backspace", repeat: false }).defaultPrevented).toBe(true);
    expect(src.poll().initialsKeys).toBe("A\b");
    src.dispose();
  });
});

const ALL_PHASES: Phase[] = ["attract", "coinInserted", "night", "playing", "gameOver", "initials"];
const commandArb: fc.Arbitrary<InputCommand> = fc.record({
  moveLeft: fc.boolean(),
  moveRight: fc.boolean(),
  fire: fc.boolean(),
  insertCoin: fc.boolean(),
  toggleCamera: fc.boolean(),
  toggleHelp: fc.boolean(),
  closeHelp: fc.boolean(),
  openHelpWarning: fc.boolean(),
  toggleFlash: fc.boolean(),
  initialsKeys: fc.stringOf(fc.constantFrom("A", "D", "C", "H", "F", "Z", "X", "1", "\b", "\n", " ", "^", "v", "<", ">"), {
    maxLength: 8,
  }),
});

describe("Property 46: Typed keys never act as game controls during initials (Validates: Requirements 52.9)", () => {
  it("maskForPhase clears every control in initials, keeps initialsKeys, and is the identity elsewhere", () => {
    fc.assert(
      fc.property(commandArb, fc.constantFrom(...ALL_PHASES), (cmd, phase) => {
        const before = { ...cmd };
        const out = maskForPhase(cmd, phase);
        expect(out).toBe(cmd);
        if (phase === "initials") {
          expect([out.moveLeft, out.moveRight, out.fire, out.insertCoin, out.toggleCamera, out.toggleHelp, out.toggleFlash]).toEqual(
            [false, false, false, false, false, false, false],
          );
          expect(out.initialsKeys).toBe(before.initialsKeys);
          expect(out.closeHelp).toBe(before.closeHelp);
        } else {
          expect(out).toEqual(before);
        }
      }),
      { numRuns: 200 },
    );
  });

  it("A, D, C, H, F, Space, and Enter pressed through the keymap type letters but act on nothing in initials", () => {
    fc.assert(
      fc.property(
        fc.array(fc.constantFrom(["KeyA", "a"], ["KeyD", "d"], ["KeyC", "c"], ["KeyH", "h"], ["KeyF", "f"], ["Space", " "], ["Enter", "Enter"], ["Slash", "?"]), {
          minLength: 1,
          maxLength: 8,
        }),
        (presses) => {
          const s = createKeyState();
          for (const [code, key] of presses) applyKey(s, code!, true, false, key);
          const c = maskForPhase(poll(s), "initials");
          expect(c.moveLeft || c.moveRight || c.fire || c.insertCoin || c.toggleCamera || c.toggleHelp || c.toggleFlash).toBe(false);
          const expected = presses
            .map(([code, key]) => initialsCodeFor(code!, key, false))
            .filter((ch): ch is string => ch !== null)
            .join("");
          expect(c.initialsKeys).toBe(expected);
        },
      ),
      { numRuns: 200 },
    );
  });
});
