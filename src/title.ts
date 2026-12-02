// Title_Screen "Begin your shift" (feature brief 2 §3, Requirement 29).
//
// A plain HTML/CSS overlay over the live 3D scene: the scene shows blurred and
// darkened behind it while the wide camera drifts. The click (or Enter) that
// dismisses it is the user gesture that starts audio. Timing decisions (neon
// flicker bursts, the start transition) come from the pure
// src/atmosphere/titleNeon.ts; this file only applies them to the DOM, writing
// styles only when a value changes.
//
// The whole overlay carries `data-ui`, so the input layer never turns a click
// or tap on it into an insert-coin. main.ts also drops input edges while
// `blocksInput` is true, so the Enter that begins is not a coin either.
import "./title.css";
import { TITLE, getReduceFlashing, onReduceFlashingChange, setReduceFlashing } from "./atmosphere/config";
import {
  TITLE_TRANSITION_SECONDS,
  createTitleTransition,
  flickerLevel,
  letterLevel,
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
/** Drips: [word, letter index, left %, duration s, delay s] (3–5 of them). */
const DRIPS: ReadonlyArray<readonly [number, number, number, number, number]> = [
  [0, 0, 58, 9.5, 0.8],
  [0, 4, 46, 11, 4.2],
  [0, 8, 30, 8.5, 2.4],
  [1, 2, 44, 10, 6.1],
];

const SVG_NS = "http://www.w3.org/2000/svg";

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

/**
 * The wobble filter: fractal-noise turbulence driving a tiny displacement.
 * The noise steps through a few discrete frequencies (SMIL, calcMode
 * discrete), so the filter re-rasterizes a few times a second rather than
 * every frame.
 */
function wobbleSvg(reducedMotion: boolean): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("width", "0");
  svg.setAttribute("height", "0");
  svg.setAttribute("aria-hidden", "true");
  svg.style.position = "absolute";
  const filter = document.createElementNS(SVG_NS, "filter");
  filter.id = "gs-ts-wobble";
  filter.setAttribute("x", "-10%");
  filter.setAttribute("y", "-20%");
  filter.setAttribute("width", "120%");
  filter.setAttribute("height", "140%");
  const turb = document.createElementNS(SVG_NS, "feTurbulence");
  turb.setAttribute("type", "fractalNoise");
  turb.setAttribute("baseFrequency", "0.011 0.035");
  turb.setAttribute("numOctaves", "2");
  turb.setAttribute("seed", "7");
  turb.setAttribute("result", "n");
  if (!reducedMotion) {
    const anim = document.createElementNS(SVG_NS, "animate");
    anim.setAttribute("attributeName", "baseFrequency");
    anim.setAttribute("dur", "3.2s");
    anim.setAttribute("calcMode", "discrete");
    anim.setAttribute("values", "0.011 0.035;0.012 0.032;0.0105 0.037;0.0115 0.033");
    anim.setAttribute("repeatCount", "indefinite");
    turb.append(anim);
  }
  const disp = document.createElementNS(SVG_NS, "feDisplacementMap");
  disp.setAttribute("in", "SourceGraphic");
  disp.setAttribute("in2", "n");
  disp.setAttribute("scale", "3");
  disp.setAttribute("xChannelSelector", "R");
  disp.setAttribute("yChannelSelector", "G");
  filter.append(turb, disp);
  svg.append(filter);
  return svg;
}

function prefersReducedMotion(): boolean {
  try {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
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

  // -- Title: two words, each a glow layer behind a crisp gradient layer. --
  const h1 = el("h1", "gs-ts-title");
  h1.setAttribute("aria-label", "Graveyard Shift");
  /** letters[i] = [glowSpan, fillSpan] in reading order. */
  const letters: Array<[HTMLSpanElement, HTMLSpanElement]> = [];
  WORDS.forEach((word, w) => {
    const wordEl = el("span", "gs-ts-word");
    wordEl.setAttribute("aria-hidden", "true");
    const glow = el("span", "gs-ts-glow");
    const fill = el("span", "gs-ts-fill");
    for (let i = 0; i < word.length; i++) {
      const g = el("span", "gs-ts-l", word[i]);
      const f = el("span", "gs-ts-l", word[i]);
      for (const [dw, di, left, dur, delay] of DRIPS) {
        if (dw !== w || di !== i) continue;
        const drip = el("i", "gs-ts-drip");
        drip.style.left = `${left}%`;
        drip.style.setProperty("--d", `${dur}s`);
        drip.style.setProperty("--delay", `${delay}s`);
        g.append(drip);
      }
      glow.append(g);
      fill.append(f);
      letters.push([g, f]);
    }
    wordEl.append(glow, fill);
    h1.append(wordEl);
  });

  // -- Column --
  const col = el("div", "gs-ts-col");
  const tagline = el("p", "gs-ts-tagline", "The last machine still running. Don't let the lights go out.");

  const card = el("div", "gs-ts-card");
  const keys = el("ul", "gs-ts-keys");
  const row = (parts: Array<string | [string]>): HTMLLIElement => {
    const li = el("li");
    for (const p of parts) li.append(typeof p === "string" ? p : el("kbd", undefined, p[0]));
    return li;
  };
  keys.append(
    row([["←"], ["→"], " or ", ["A"], ["D"], " move"]),
    row([["Space"], " fire"]),
    row([["C"], " change camera"]),
    row([["H"], " or the ", ["?"], " button on the machine for help"]),
  );
  const warn = el("p", "gs-ts-warn", "Watch the glass. If you see a face, something is diving at you.");
  card.append(keys, warn);

  const notice = el("div", "gs-ts-notice");
  notice.setAttribute("data-no-begin", "");
  notice.append(el("span", undefined, "Photosensitivity notice: this game contains flickering lights and flashes."));
  const toggle = el("label", "gs-ts-toggle");
  const box = el("input");
  box.type = "checkbox";
  box.setAttribute("role", "switch");
  box.checked = getReduceFlashing();
  toggle.append(box, "Reduce flashing");
  notice.append(toggle);
  const onToggle = (): void => setReduceFlashing(box.checked);
  box.addEventListener("change", onToggle);
  const offFlashing = onReduceFlashingChange((on) => {
    box.checked = on;
  });

  const start = el("button", "gs-ts-start", "Click anywhere to begin your shift");
  start.type = "button";
  const sub = el("p", "gs-ts-sub", "or press Enter · Sound on 🎧");

  col.append(tagline, card, notice, start, sub);
  root.append(wobbleSvg(reducedMotion), h1, col);
  parent.append(root);

  // -- Flicker + transition state --
  let plan: FlickerPlan = planFlicker(Math.random, letters.length);
  let planT = 0;
  let shownLevel = 1;
  const shownLetter = new Float32Array(letters.length).fill(1);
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
  const setLetter = (i: number, v: number): void => {
    if (shownLetter[i] === v) return;
    shownLetter[i] = v;
    const pair = letters[i]!;
    const s = v === 1 ? "" : String(v);
    pair[0].style.opacity = s;
    pair[1].style.opacity = s;
  };

  const begin = (): void => {
    if (leaving) return;
    leaving = true;
    leaveT = 0;
    root.classList.add("gs-leaving");
    start.blur();
    for (let i = 0; i < letters.length; i++) setLetter(i, 1);
    hooks.onBegin();
  };
  const onClick = (e: MouseEvent): void => {
    const t = e.target as Element | null;
    if (t && typeof t.closest === "function" && t.closest("[data-no-begin]")) return;
    begin();
  };
  const onKey = (e: KeyboardEvent): void => {
    if (leaving || e.repeat) return;
    if (e.code === "Enter" || e.code === "NumpadEnter") {
      e.preventDefault(); // no synthesized click on a focused control
      begin();
    }
  };
  root.addEventListener("click", onClick);
  window.addEventListener("keydown", onKey);

  const remove = (): void => {
    root.removeEventListener("click", onClick);
    window.removeEventListener("keydown", onKey);
    box.removeEventListener("change", onToggle);
    offFlashing();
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
        plan = planFlicker(Math.random, letters.length);
        planT = 0;
      }
      if (reduce) {
        setLevel(1);
        for (let i = 0; i < letters.length; i++) setLetter(i, 1);
      } else {
        setLevel(flickerLevel(plan, planT));
        if (plan.lingerLetter >= 0) setLetter(plan.lingerLetter, letterLevel(plan, planT, plan.lingerLetter));
      }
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
