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
import { nextDripCycle, planDripSpots, planFirstDelays, planSway, type InkProfile } from "./atmosphere/titleMotion";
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

export interface TitleScreenOptions {
  /**
   * Measure one glyph's Ink_Profile (Requirement 56.10). Called once per
   * title letter when the Title_Screen is built; defaults to an offscreen
   * canvas measurer. Return null when it cannot be measured.
   */
  measureInk?: (glyph: string) => InkProfile;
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

/** Title font size the Ink_Profile is measured at, px. */
const INK_FONT_PX = 128;
/** Title line-height and letter-spacing, em (match .gs-ts-title in title.css). */
const TITLE_LINE_EM = 0.86;
const TITLE_SPACING_EM = 0.02;

/**
 * An Ink_Profile measurer over one reusable offscreen 2D canvas. Each glyph
 * is drawn in Creepster at INK_FONT_PX with the same line box as
 * .gs-ts-fill (line-height 0.86, half-leading above the font ascent), so a
 * column's bottom is in em from the top of the letter box. Columns span the
 * letter's box width (advance + letter-spacing), like a Drip_Spot's leftPct.
 * A column's bottom is the shallowest of its pixels' lowest ink rows (alpha
 * above 50 %), so a tucked stream is covered across its whole width; a
 * column with an uninked pixel is null. Any failure (no 2D context, tainted
 * canvas, jsdom) gives null and the 0.6 em fallback.
 */
export function createInkMeasurer(): (glyph: string) => InkProfile {
  let ctx: CanvasRenderingContext2D | null | undefined;
  return (glyph) => {
    try {
      if (ctx === undefined) ctx = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
      if (!ctx) return null;
      const fpx = INK_FONT_PX;
      const font = `400 ${fpx}px Creepster`;
      ctx.font = font;
      const m = ctx.measureText(glyph);
      const asc = m.fontBoundingBoxAscent;
      const desc = m.fontBoundingBoxDescent;
      if (!(m.width > 0) || !Number.isFinite(asc) || !Number.isFinite(desc)) return null;
      const w = Math.ceil(m.width + TITLE_SPACING_EM * fpx);
      const pad = Math.ceil(0.3 * fpx); // room for ink above the box top
      const h = Math.ceil(1.4 * fpx) + pad;
      const canvas = ctx.canvas;
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      ctx.font = font; // resizing resets the context state
      ctx.clearRect(0, 0, w, h);
      ctx.textBaseline = "alphabetic";
      ctx.fillStyle = "#fff";
      const baselineEm = (TITLE_LINE_EM - (asc + desc) / fpx) / 2 + asc / fpx;
      ctx.fillText(glyph, 0, pad + baselineEm * fpx);
      const data = ctx.getImageData(0, 0, w, h).data;
      const cols = TITLE.inkColumns;
      const profile: Array<number | null> = [];
      for (let c = 0; c < cols; c++) {
        const x0 = Math.floor((c * w) / cols);
        const x1 = Math.max(x0 + 1, Math.floor(((c + 1) * w) / cols));
        let bottom = Infinity;
        for (let x = x0; x < x1 && bottom >= 0; x++) {
          let low = -1;
          for (let y = h - 1; y >= 0; y--) {
            if (data[(y * w + x) * 4 + 3]! > 127) {
              low = y;
              break;
            }
          }
          bottom = low < 0 ? -1 : Math.min(bottom, low);
        }
        profile.push(bottom >= 0 && Number.isFinite(bottom) ? (bottom + 1 - pad) / fpx : null);
      }
      return profile;
    } catch {
      return null;
    }
  };
}

/**
 * Run Drip_Cycles at one Drip_Spot until `alive()` is false. Each cycle is one
 * pair of Web Animations on transform and opacity only (stream: scaleY from a
 * top origin; bulb: translateY riding the tip, then an accelerating fall or a
 * slow ride back up), so the browser composites them with no per-frame
 * script. `startDelay` (s) is added to the first cycle (planFirstDelays).
 */
function runDrip(stream: HTMLElement, bulb: HTMLElement, alive: () => boolean, first: boolean, startDelay = 0): void {
  if (!alive() || typeof stream.animate !== "function") return;
  const c = nextDripCycle(Math.random, first);
  const tail = Math.max(c.retract, c.fall ? c.fall.seconds : 0);
  const total = c.grow + c.hold + tail;
  const kGrow = c.grow / total;
  const kHold = (c.grow + c.hold) / total;
  const kRetract = (c.grow + c.hold + c.retract) / total;
  const L = `${(DRIP_LENGTH_EM * c.reach).toFixed(3)}em`;
  const reach = c.reach.toFixed(3);
  // Ooze: a slow swell, a steady creep, and a gentle stop.
  const ooze = "cubic-bezier(0.45, 0.05, 0.55, 1)";
  const timing: KeyframeAnimationOptions = { duration: total * 1000, delay: (c.delay + startDelay) * 1000, fill: "none" };
  const anim = stream.animate(
    [
      { offset: 0, transform: "scaleY(0)", easing: ooze },
      { offset: kGrow, transform: `scaleY(${reach})` },
      { offset: kHold, transform: `scaleY(${reach})`, easing: "ease-in-out" },
      { offset: kRetract, transform: "scaleY(0)" },
      { offset: 1, transform: "scaleY(0)" },
    ],
    timing,
  );
  const bulbFrames: Keyframe[] = [
    { offset: 0, transform: "translateY(0)", opacity: 0, easing: ooze },
    { offset: Math.min(kGrow, 0.08), opacity: 1 },
    { offset: kGrow, transform: `translateY(${L})`, opacity: 1 },
  ];
  if (c.fall) {
    const kFall = (c.grow + c.hold + c.fall.seconds) / total;
    const end = `translateY(calc(${L} + ${c.fall.distance.toFixed(1)}px))`;
    bulbFrames.push(
      { offset: kHold, transform: `translateY(${L})`, opacity: 1, easing: "cubic-bezier(0.55, 0, 1, 0.45)" },
      { offset: kFall, transform: end, opacity: 0 },
      { offset: 1, transform: end, opacity: 0 },
    );
  } else {
    bulbFrames.push(
      { offset: kHold, transform: `translateY(${L})`, opacity: 1, easing: "ease-in-out" },
      { offset: kHold + 0.85 * (kRetract - kHold), opacity: 1 },
      { offset: kRetract, transform: "translateY(0)", opacity: 0 },
      { offset: 1, transform: "translateY(0)", opacity: 0 },
    );
  }
  bulb.animate(bulbFrames, timing);
  anim.finished.then(
    () => runDrip(stream, bulb, alive, false),
    () => undefined, // cancelled on dispose
  );
}

export function createTitleScreen(
  parent: HTMLElement,
  hooks: TitleScreenHooks,
  options: TitleScreenOptions = {},
): TitleScreen {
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
  // transform loop) holding a glow copy, its drips (added once the font has
  // loaded and the Ink_Profiles are measured), and the crisp gradient fill.
  // The sway numbers are written once here; no script runs per frame.
  const h1 = el("h1", "gs-ts-title");
  h1.setAttribute("aria-label", "Graveyard Shift");
  const letterCount = WORDS.reduce((n, w) => n + w.length, 0);
  const sway = planSway(Math.random, letterCount);
  const glyphs: string[] = [];
  const boxes: Array<[HTMLElement, HTMLElement]> = []; // [sway box, fill]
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
      const fill = el("span", "gs-ts-fill", word[i]);
      box.append(fill);
      boxes.push([box, fill]);
      glyphs.push(word[i]!);
      wordEl.append(box);
    }
    h1.append(wordEl);
  }

  // -- Column --
  const col = el("div", "gs-ts-col");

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
    row([["C"], ": Camera"]),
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

  col.append(card, start);
  root.append(h1, col);
  parent.append(root);

  // Drips (Requirement 56): measure each glyph's Ink_Profile once, place the
  // Drip_Spots on ink, insert each drip before its letter's fill (so the
  // glyph covers the stream's top), and start one staggered, independently
  // drawn cycle loop per spot. Built after the title font loads so the
  // profile matches the rendered glyph; at once where document.fonts is
  // missing (jsdom).
  let disposed = false;
  const alive = (): boolean => !disposed;
  const buildDrips = (): void => {
    if (disposed || reducedMotion) return;
    const measure = options.measureInk ?? createInkMeasurer();
    const profiles = glyphs.map((g) => measure(g));
    const spots = planDripSpots(Math.random, letterCount, profiles);
    for (const spot of spots) {
      const [box, fill] = boxes[spot.letter]!;
      const drip = el("i", "gs-ts-drip");
      drip.style.left = `${f2(spot.leftPct)}%`;
      drip.style.setProperty("--top", `${spot.topEm.toFixed(3)}em`);
      const stream = el("b", "gs-ts-stream");
      const bulb = el("b", "gs-ts-bulb");
      drip.append(stream, bulb);
      box.insertBefore(drip, fill);
      drips.push([stream, bulb]);
    }
    const delays = planFirstDelays(Math.random, drips.length);
    drips.forEach(([stream, bulb], i) => runDrip(stream, bulb, alive, true, delays[i]));
  };
  const fonts = (document as { fonts?: FontFaceSet }).fonts;
  if (!reducedMotion && fonts && typeof fonts.load === "function") {
    fonts.load(`400 ${INK_FONT_PX}px Creepster`).then(buildDrips, buildDrips);
  } else {
    buildDrips();
  }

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
    for (const [stream, bulb] of drips) {
      for (const e of [stream, bulb]) {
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
