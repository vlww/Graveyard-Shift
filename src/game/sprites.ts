// String-grid pixel-art sprite data for the 2D shooter.
//
// This file is PURE TypeScript data: no canvas, no DOM, no Three.js. Each sprite
// is a `SpriteDef` (see ./types) whose `frames` are arrays of `h` row strings,
// each row exactly `w` characters. One character maps to one pixel. A space or
// "." means transparent; every other character is a key in `palette` mapping to
// a CSS hex color. The renderer (src/game/render2d.ts, task 9) reads these and
// paints pixels — no drawing happens here.
//
// Dimensions are fixed by requirement 11.3:
//   GHOST   10x10 mint, 2 frames (wavy hem differs between frames)
//   BAT     12x7  purple body, red eyes, 2 frames (wing flap up/down)
//   SKULL   10x9  bone/off-white, red eyes
//   LANTERN 11x11 player, iron-orange body with a glowing yellow core
//
// The soft radial glow around the lantern is drawn by render2d, not encoded here.

import type { SpriteDef } from "./types";

// -- GHOST: 10x10 mint, 2-frame wavy hem -------------------------------------
//   M = mint body, m = darker mint shade, e = eye, . = transparent
export const GHOST: SpriteDef = {
  w: 10,
  h: 10,
  palette: {
    M: "#9effc9", // mint body
    m: "#5fcf96", // darker mint shade (lower body / shading)
    e: "#0a2a1c", // dark eye
  },
  frames: [
    // frame 0 — hem dips under the middle gaps
    [
      "...MMMM...",
      "..MMMMMM..",
      ".MMMMMMMM.",
      ".MeeMMeeM.",
      ".MeeMMeeM.",
      "MMMMMMMMMM",
      "MMMMMMMMMM",
      "mMMMMMMMMm",
      "m.Mm..mM.m",
      "...m..m...",
    ],
    // frame 1 — hem waves the other way (phase-shifted)
    [
      "...MMMM...",
      "..MMMMMM..",
      ".MMMMMMMM.",
      ".MeeMMeeM.",
      ".MeeMMeeM.",
      "MMMMMMMMMM",
      "MMMMMMMMMM",
      "mMMMMMMMMm",
      ".Mm..mM.mm",
      ".m..m...m.",
    ],
  ],
};

// -- BAT: 12x7 purple body, red eyes, 2-frame flap ---------------------------
//   P = purple body, p = darker purple shade, e = red eye, . = transparent
export const BAT: SpriteDef = {
  w: 12,
  h: 7,
  palette: {
    P: "#8a3cff", // purple body / wings
    p: "#5a24b0", // darker purple shade
    e: "#ff2b2b", // red eye
  },
  frames: [
    // frame 0 — wings up
    [
      "P..PPPP..P..",
      "PP.PPPP.PP..",
      "PPPPPPPPPPP.",
      ".PePPPPePP..",
      ".PPPPPPPPP..",
      "..pPP..PPp..",
      "...p....p...",
    ],
    // frame 1 — wings down
    [
      "............",
      "...PPPP.....",
      "PPPPPPPPPPP.",
      "PPePPPPePPP.",
      "PPPPPPPPPPP.",
      ".Pp.pPp.pP..",
      "P..........P",
    ],
  ],
};

// -- SKULL: 10x9 bone/off-white, red eyes ------------------------------------
//   B = bone, b = bone shadow, e = red eye, . = transparent
export const SKULL: SpriteDef = {
  w: 10,
  h: 9,
  palette: {
    B: "#e8e2c8", // bone / off-white
    b: "#a79f80", // bone shadow
    e: "#ff2b2b", // red eye socket glow
  },
  frames: [
    [
      "..BBBB....",
      ".BBBBBB...",
      "BBBBBBBB..",
      "BeeBBeeB..",
      "BeeBBeeB..",
      "BBBbbBBB..",
      ".BBBBBB...",
      ".B.BB.B...",
      ".B.BB.B...",
    ],
    // frame 1 — faint jaw clench (teeth shift), same silhouette
    [
      "..BBBB....",
      ".BBBBBB...",
      "BBBBBBBB..",
      "BeeBBeeB..",
      "BeeBBeeB..",
      "BBBbbBBB..",
      ".BBBBBB...",
      ".BB.BB.B..",
      ".B.BB.BB..",
    ],
  ],
};

// -- LANTERN (player): 11x11 iron-orange body with a glowing yellow core -----
//   I = iron orange body, i = darker iron shade, C = glowing core (bright
//   yellow, distinct from the body), h = handle/top iron, . = transparent
export const LANTERN: SpriteDef = {
  w: 11,
  h: 11,
  palette: {
    I: "#c86a1a", // iron-orange body
    i: "#7a3d0e", // darker iron shade (frame/base)
    C: "#ffe85a", // glowing core — bright yellow, distinct from the body
    h: "#9a5416", // handle / cap iron
  },
  frames: [
    [
      "....hhh....",
      "...h...h...",
      "...iIIIi...",
      "..iIIIIIi..",
      "..ICCCCCI..",
      "..ICCCCCI..",
      "..ICCCCCI..",
      "..iICCCIi..",
      "..iIIIIIi..",
      "...iIIIi...",
      "...iiiii...",
    ],
  ],
};
