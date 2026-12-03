// Title_Screen "Begin your shift" (feature brief 2 §3, Requirement 29).
//
// A plain HTML/CSS overlay over the live 3D scene: the scene shows blurred and
// darkened behind it while the wide camera drifts. Only the BEGIN YOUR SHIFT
// button (or Enter) dismisses it, and that gesture starts audio (polish brief 3
// §1.5). Timing decisions come from pure modules: the whole-title neon flicker
// and the start transition from src/atmosphere/titleNeon.ts, the per-letter
// sway and the drip cycles from src/atmosphere/titleMotion.ts. Motion is CSS
// transform keyframes (sway) and Web Animations on transform/opacity (drips);
// no filter is animated and no script runs per frame for either. update()
// only writes the title opacity during flicker dips and the transition.
//
// The whole overlay carries `data-ui`, so the input layer never turns a click
// or tap on it into an insert-coin. main.ts also drops input edges while
// `blocksInput` is true, so the Enter that begins is not a coin either.
import "./title.css";
import { TITLE, getReduceFlashing } from "./atmosphere/config";
import { nextDripCycle, planDripSpots, planSway } from "./atmosphere/titleMotion";
import {
  TITLE_TRANSITION_SECONDS,
  createTitleTransition,
  flickerLevel,
  planFlicker,
  titleTransition,
  type FlickerPlan,
} from "./atmosphere/titleNeon";

export interface TitleScreenHooks {
  /** The begin click / Enter, inside the user gesture: start audio here. */
  onBegin(): void;
  /** After the black hold: start the camera glide, CRT power-on, marquee stutter. */
  onReveal(): void;
  /** The overlay has been removed. */
  onDone(): void;
}

export interface TitleScreen {
  /** True until the reveal: main.ts drops coin / camera edges. */
  readonly blocksInput: boolean;
  /** True once the overlay is gone. */
  readonly done: boolean;
  /** Advance flicker / transition. `dt` in seconds. Cheap when nothing changes. */
  update(dt: number): void;
  dispose(): void;
}

const WORDS = ["GRAVEYARD", "SHIFT"] as const;
const START_LABEL = "BEGIN YOUR SHIFT";

/** Full drip length at reach 1, em of the title font (matches .gs-ts-stream height). */
const DRIP_LENGTH_EM = 0.3;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

function prefersReducedMotion(): boolean {
  try {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

/** Two-decimal string for CSS values. */
function f2(v: number): string {
  return v.toFixed(2);
}

/**
 * Run Drip_Cycles at one Drip_Spot until `alive()` is false. Each cycle is one
 * pair of Web Animations (stream: scaleY from a top origin; bead: translate,
 * scale and opacity), so the browser composites them with no per-frame script.
 */
function runDrip(stream: HTMLElement, bead: HTMLElement, alive: () => boolean, first: boolean): void {
  if (!alive() || typeof stream.animate !== "function") return;
  const c = nextDripCycle(Math.random, first);
  const tail = Math.max(c.retract, c.fall ? c.fall.seconds : 0);
  const total = c.grow + c.hold + tail;
  const kGrow = c.grow / total;
  const kHold = (c.grow + c.hold) / total;
  const kRetract = (c.grow + c.hold + c.retract) / total;
  const L = `${(DRIP_LENGTH_EM * c.reach).toFixed(3)}em`;
  const timing: KeyframeAnimationOptions = { duration: total * 1000, delay: c.delay * 1000, fill: "none" };
  const anim = stream.animate(
    [
      { offset: 0, transform: "scaleY(0)", easing: "cubic-bezier(0.5, 0, 0.75, 0.6)" },
      { offset: kGrow, transform: `scaleY(${c.reach.toFixed(3)})` },
      { offset: kHold, transform: `scaleY(${c.reach.toFixed(3)})`, easing: "ease-in-out" },
      { offset: kRetract, transform: "scaleY(0)" },
      { offset: 1, transform: "scaleY(0)" },
    ],
    timing,
  );
  const beadFrames: Keyframe[] = [
    { offset: 0, transform: "translateY(0) scale(0.35)", opacity: 0, easing: "cubic-bezier(0.5, 0, 0.75, 0.6)" },
    { offset: Math.min(kGrow, 0.08), opacity: 1 },
    { offset: kGrow, transform: `translateY(${L}) scale(1)`, opacity: 1 },
  ];
  if (c.fall) {
    const kFall = (c.grow + c.hold + c.fall.seconds) / total;
    beadFrames.push(
      { offset: kHold, transform: `translateY(${L}) scale(1)`, opacity: 1, easing: "cubic-bezier(0.55, 0, 1, 0.45)" },
      { offset: kFall, transform: `translateY(calc(${L} + ${c.fall.distance.toFixed(1)}px)) scale(0.85)`, opacity: 0 },
      { offset: 1, transform: `translateY(calc(${L} + ${c.fall.distance.toFixed(1)}px)) scale(0.85)`, opacity: 0 },
    );
  } else {
    beadFrames.push(
      { offset: kHold, transform: `translateY(${L}) scale(1)`, opacity: 1, easing: "ease-in-out" },
      { offset: kRetract, transform: "translateY(0) scale(0.35)", opacity: 0 },
      { offset: 1, transform: "translateY(0) scale(0.35)", opacity: 0 },
    );
  }
  bead.animate(beadFrames, timing);
  anim.finished.then(
    () => runDrip(stream, bead, alive, false),
    () => undefined, // cancelled on dispose
  );
}

export function createTitleScreen(parent: HTMLElement, hooks: TitleScreenHooks): TitleScreen {
  const reducedMotion = prefersReducedMotion();
  const root = el("div", "gs-ts");
  root.setAttribute("data-ui", "");
  root.setAttribute("role", "dialog");
  root.setAttribute("aria-label", "Graveyard Shift title screen");
  const rs = root.style;
  rs.setProperty("--gs-blur", `${TITLE.blurPx}px`);
  rs.setProperty("--gs-dark", String(1 - TITLE.sceneBrightness));
  rs.setProperty("--gs-g0", TITLE.gradient[0]);
  rs.setProperty("--gs-g1", TITLE.gradient[1]);
  rs.setProperty("--gs-g2", TITLE.gradient[2]);
  rs.setProperty("--gs-breath-s", `${TITLE.breathSeconds}s`);
  rs.setProperty("--gs-breath-min", String(TITLE.breathMin));
  rs.setProperty("--gs-wide-alpha", String(Math.min(0.45, TITLE.wideGlowAlpha)));
  rs.setProperty("--gs-title-vw", `${TITLE.titleVw}vw`);

  // -- Title: two words. Each letter is a .gs-ts-sway span (its own slow
  // transform loop) holding a glow copy, its drips, and the crisp gradient
  // fill. The sway numbers are written once here; no script runs per frame.
  const h1 = el("h1", "gs-ts-title");
  h1.setAttribute("aria-label", "Graveyard Shift");
  const letterCount = WORDS.reduce((n, w) => n + w.length, 0);
  const sway = planSway(Math.random, letterCount);
  const spots = reducedMotion ? [] : planDripSpots(Math.random, letterCount);
  const drips: Array<[HTMLElement, HTMLElement]> = [];
  let index = 0;
  for (const word of WORDS) {
    const wordEl = el("span", "gs-ts-word");
    wordEl.setAttribute("aria-hidden", "true");
    for (let i = 0; i < word.length; i++, index++) {
      const p = sway[index]!;
      const box = el("span", "gs-ts-sway");
      const st = box.style;
      st.setProperty("--sx", `${f2(p.sx)}px`);
      st.setProperty("--sy", `${f2(p.sy)}px`);
      st.setProperty("--sr", `${f2(p.sr)}deg`);
      // alternate: one there-and-back loop = 2 x the animation duration.
      st.setProperty("--sp", `${f2(p.period / 2)}s`);
      st.setProperty("--so", `${f2(p.offset)}s`);
      box.append(el("span", "gs-ts-glow", word[i]));
      for (const spot of spots) {
        if (spot.letter !== index) continue;
        const drip = el("i", "gs-ts-drip");
        drip.style.left = `${f2(spot.leftPct)}%`;
        const stream = el("b", "gs-ts-stream");
        const bead = el("b", "gs-ts-bead");
        drip.append(stream, bead);
        box.append(drip);
        drips.push([stream, bead]);
      }
      box.append(el("span", "gs-ts-fill", word[i]));
      wordEl.append(box);
    }
    h1.append(wordEl);
  }

  // -- Column --
  const col = el("div", "gs-ts-col");
  const tagline = el("p", "gs-ts-tagline", "The last machine still running. Don't let the lights go out.");

  const card = el("div", "gs-ts-card");
  const keys = el("ul", "gs-ts-keys");
  /** One card line: key caps and text; `[x]` is a key cap. */
  const row = (parts: Array<string | [string]>): HTMLLIElement => {
    const li = el("li");
    for (const p of parts) li.append(typeof p === "string" ? p : el("kbd", undefined, p[0]));
    return li;
  };
  keys.append(
    row([["←"], " ", ["→"], " / ", ["A"], " ", ["D"], ": Move"]),
    row([["Space"], ": Fire"]),
    row([["?"], " button on the machine: How to play"]),
    row(["Click outside the machine: Step back / return"]),
  );
  card.append(keys);

  // -- Start_Button: the only click that begins. Per-letter spans shiver on hover. --
  const start = el("button", "gs-ts-start");
  start.type = "button";
  start.setAttribute("data-label", START_LABEL);
  start.setAttribute("aria-label", "Begin your shift");
  for (let i = 0; i < START_LABEL.length; i++) {
    const ch = START_LABEL[i]!;
    if (ch === " ") {
      start.append(el("span", "gs-ts-gap", " "));
      continue;
    }
    const span = el("span", "gs-ts-sl", ch);
    span.setAttribute("aria-hidden", "true");
    span.style.animationDelay = `${f2(-0.37 * i)}s`;
    start.append(span);
  }

  col.append(tagline, card, start);
  root.append(h1, col);
  parent.append(root);

  // Drips: one staggered, independently drawn cycle loop per Drip_Spot.
  let disposed = false;
  const alive = (): boolean => !disposed;
  for (const [stream, bead] of drips) runDrip(stream, bead, alive, true);

  // -- Flicker + transition state --
  let plan: FlickerPlan = planFlicker(Math.random);
  let planT = 0;
  let shownLevel = 1;
  let leaving = false;
  let leaveT = 0;
  let revealed = false;
  let done = false;
  const tr = createTitleTransition();
  let shownContent = 1;
  let shownBlur: number = TITLE.blurPx;
  let shownDark = 1 - TITLE.sceneBrightness;

  const setLevel = (v: number): void => {
    if (v === shownLevel) return;
    shownLevel = v;
    h1.style.opacity = String(v);
  };

  const begin = (): void => {
    if (leaving) return;
    leaving = true;
    leaveT = 0;
    root.classList.add("gs-leaving");
    start.blur();
    hooks.onBegin();
  };
  // Only the Start_Button's click begins; clicks elsewhere on the title do nothing.
  const onClick = (): void => begin();
  const onKey = (e: KeyboardEvent): void => {
    if (leaving || e.repeat) return;
    if (e.code === "Enter" || e.code === "NumpadEnter") {
      e.preventDefault(); // no synthesized click on a focused control
      begin();
    }
  };
  start.addEventListener("click", onClick);
  window.addEventListener("keydown", onKey);

  const remove = (): void => {
    disposed = true;
    start.removeEventListener("click", onClick);
    window.removeEventListener("keydown", onKey);
    for (const [stream, bead] of drips) {
      for (const e of [stream, bead]) {
        if (typeof e.getAnimations === "function") for (const a of e.getAnimations()) a.cancel();
      }
    }
    root.remove();
  };

  const update = (dt: number): void => {
    if (done) return;
    const d = Number.isFinite(dt) && dt > 0 ? dt : 0;
    const reduce = getReduceFlashing();
    if (!leaving) {
      // Idle: neon dips every 5–12 s unless Reduce_Flashing (breathing is CSS).
      planT += d;
      if (planT >= plan.end) {
        plan = planFlicker(Math.random);
        planT = 0;
      }
      // One whole-title level: every letter dips together.
      setLevel(reduce ? 1 : flickerLevel(plan, planT));
      return;
    }
    leaveT += d;
    titleTransition(leaveT, reduce, tr);
    setLevel(tr.title);
    if (tr.content !== shownContent) {
      shownContent = tr.content;
      col.style.opacity = String(tr.content);
    }
    if (tr.blur !== shownBlur) {
      shownBlur = tr.blur;
      rs.setProperty("--gs-blur", `${tr.blur.toFixed(2)}px`);
    }
    if (tr.dark !== shownDark) {
      shownDark = tr.dark;
      rs.setProperty("--gs-dark", tr.dark.toFixed(3));
    }
    if (!revealed && (tr.phase === "reveal" || tr.phase === "done")) {
      revealed = true;
      root.style.pointerEvents = "none";
      hooks.onReveal();
    }
    if (tr.phase === "done" || leaveT >= TITLE_TRANSITION_SECONDS) {
      done = true;
      remove();
      hooks.onDone();
    }
  };

  return {
    get blocksInput() {
      return !revealed;
    },
    get done() {
      return done;
    },
    update,
    dispose() {
      if (!done) {
        done = true;
        remove();
      }
    },
  };
}
