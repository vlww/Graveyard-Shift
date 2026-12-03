// Unit tests for keyboard/mouse input (task 14.2). The pure keymap reducer is
// tested directly; createKeyboardMouse is exercised through Node's built-in
// EventTarget with plain Events carrying KeyboardEvent/PointerEvent fields.
import { describe, it, expect } from "vitest";
import {
  applyKey,
  clearHeld,
  consumeEdges,
  createCommand,
  createKeyState,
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

  it("prevents default only for arrows and Space", () => {
    for (const code of ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Space"]) {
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

describe("initials-entry edges (Requirement 36.9)", () => {
  it("up/W/D cycle up, down/S/A cycle down, arrows move slots, fire/Enter confirm — one poll each", () => {
    const cases: [string, "cycleUp" | "cycleDown" | "slotLeft" | "slotRight" | "confirm"][] = [
      ["ArrowUp", "cycleUp"],
      ["KeyW", "cycleUp"],
      ["KeyD", "cycleUp"],
      ["ArrowDown", "cycleDown"],
      ["KeyS", "cycleDown"],
      ["KeyA", "cycleDown"],
      ["ArrowLeft", "slotLeft"],
      ["ArrowRight", "slotRight"],
      ["Space", "confirm"],
      ["KeyZ", "confirm"],
      ["Enter", "confirm"],
    ];
    for (const [code, edge] of cases) {
      const s = createKeyState();
      applyKey(s, code, true, false);
      expect(poll(s)[edge]).toBe(true);
      expect(poll(s)[edge]).toBe(false); // edge: consumed
      applyKey(s, code, true, true); // auto-repeat is not a new edge
      expect(poll(s)[edge]).toBe(false);
    }
  });

  it("A/D and the arrows still hold movement (play is unchanged)", () => {
    const s = createKeyState();
    applyKey(s, "KeyA", true, false);
    const c = poll(s);
    expect(c.moveLeft).toBe(true);
    expect(poll(s).moveLeft).toBe(true);
  });
});
