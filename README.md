<p align="center">
  <img src="public/devpost/00-graveyard-shift.gif" alt="Graveyard Shift" width="100%">
</p>

<p align="center">
  <b>It's midnight in an abandoned arcade, and only one machine is still running.</b><br>
  A retro arcade shooter played on the glowing CRT of a 3D cabinet, and that screen is the only light in the room.<br>
  <i>Don't let the lights go out.</i>
</p>

<p align="center">
  <a href="https://playgraveyardshift.vercel.app/"><img alt="Play it live" src="https://img.shields.io/badge/%E2%96%B6%20play%20it%20live-playgraveyardshift.vercel.app-ff6a1a?style=for-the-badge&labelColor=1a0f24"></a>
</p>

<p align="center">
  <img alt="Kiroween 2026: Costume Contest" src="https://img.shields.io/badge/Kiroween%202026-Costume%20Contest-8a5cff?labelColor=1a0f24">
  <img alt="Three.js 0.187.0" src="https://img.shields.io/badge/three.js-0.187.0-ffffff?logo=threedotjs&logoColor=white&labelColor=1a0f24">
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-5-3178c6?logo=typescript&logoColor=white&labelColor=1a0f24">
  <img alt="Vite 5" src="https://img.shields.io/badge/Vite-5-646cff?logo=vite&logoColor=white&labelColor=1a0f24">
  <img alt="540 tests" src="https://img.shields.io/badge/tests-540%20(142%20property)-5fd39a?logo=vitest&logoColor=white&labelColor=1a0f24">
  <img alt="MIT license" src="https://img.shields.io/badge/license-MIT-c9b8ff?labelColor=1a0f24">
</p>

![The arcade at night: one machine lit, the dead machines beside it](public/devpost/screens/arcade.webp)

The game never draws to the page. It renders to a 320×240 canvas that becomes the
texture of a curved CRT inside a 3D arcade cabinet, and the screen's light drives the
lights in the room. Every spooky effect does a job in the game: a face in the glass warns
of a diving enemy, a brownout means you were hit, and the darkness on the walls counts your
lives. There are no overlays and no image or audio files: every model, texture, sprite and
sound is generated in code.

| | |
|---|---|
| **Play** | <https://playgraveyardshift.vercel.app/>: desktop browser with a keyboard, headphones recommended |
| **Stack** | TypeScript, Three.js 0.187.0, WebGL/GLSL, Web Audio, Vite 5, Vitest + fast-check, Vercel |
| **Assets** | None. Everything is generated at runtime |
| **Tests** | 540 Vitest tests in 63 files, including 142 fast-check property tests |
| **Built with** | [Kiro](https://kiro.dev), spec-first ([see below](#built-with-kiro)) |

---

## Quick start

Requires **Node 18 or newer**.

```sh
git clone https://github.com/vlww/Graveyard-Shift.git
cd Graveyard-Shift
npm ci
npm run dev
```

Open the URL Vite prints (usually <http://localhost:5173/>), click **BEGIN YOUR SHIFT**,
press **Enter** to insert a coin, and play with the arrow keys and **Space**.

### Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Vite dev server with hot reload |
| `npm test` | Runs the whole Vitest suite once (unit + fast-check property tests) |
| `npm run build` | Static production build in `dist/` |
| `npm run preview` | Serves `dist/` locally to check the production build |
| `npm run shot` | Starts its own Vite server and saves headless screenshots to `shots/` ([`scripts/screenshot.mjs`](scripts/screenshot.mjs), uses Playwright; `--preview` uses the production build) |

`npm run shot` needs a Playwright browser. If it hasn't been installed yet, run
`npx playwright install chromium` first.

### Demo URL parameters

Optional parameters for repeatable demos and recordings. They work in the production
build too, and invalid values are ignored.

| Param | Effect |
|---|---|
| `?hour=N` | Use hour N (0–23) for the night shift; `3` forces it on |
| `?creep=V` | Start the creeping darkness at V (0–1) |
| `?figure=S` | Start the figure at station S (0, 1 or 2) |
| `?skipTitle=1` | Skip the title screen |
| `?resetScores=1` | Reset the saved high scores to the defaults on load |

Example: <https://playgraveyardshift.vercel.app/?skipTitle=1&hour=3&creep=0.8&figure=2>

---

<p align="center">
  <img src="public/devpost/02-what-it-does.gif" alt="What it does" width="100%">
</p>

## What it does

1. **Begin your shift.** The dripping title sways over the blurred arcade. Click
   **BEGIN YOUR SHIFT** (the click also unlocks browser audio), and the room fades in as
   the CRT powers on.
2. **Play the game on the machine.** You're a lantern at the bottom of the screen firing
   bolts at waves of enemies, with 3 lives. Each wave is a new **NIGHT**: ghosts are worth
   100, bats 150 (and dive in zigzags), skulls 300 (two hits, from Night 2). Kills during a
   dive score double.
3. **Watch the room, not just the screen.** Explosions flash across the floor, a pale face
   fades into the glass when an enemy dives, hits brown out every light at once, black
   tendrils creep across the walls as you lose lives, and a tall figure between the dead
   machines gets closer every time the lights fail.
4. **Sign the note.** Make the top 3 and the CRT asks for your initials. They're
   handwritten onto the sticky note taped to the machine (stored only in `localStorage`).
5. **Come back after midnight.** Between 00:00 and 04:59 local time, the dead **KRAKEN**
   machine next door wakes up full of static and the shift opens with
   **YOUR SHIFT HAS BEGUN**.

| Title screen | Night 1 | Mid-wave |
|---|---|---|
| ![Title screen](public/devpost/screens/title.webp) | ![Night 1 on the CRT](public/devpost/screens/night-1.webp) | ![Gameplay mid-wave](public/devpost/screens/gameplay.webp) |
| **How to Play, on the CRT** | **Night shift: KRAKEN wakes up** | **The high-score note** |
| ![How to Play on the CRT](public/devpost/screens/how-to-play.webp) | ![KRAKEN running static at night](public/devpost/screens/night-shift.webp) | ![The sticky note high-score table](public/devpost/screens/sticky-note.webp) |

### Controls

| Action | Keyboard |
|---|---|
| Begin the shift | Enter, or click **BEGIN YOUR SHIFT** |
| Insert coin | Enter, Space or 1 (or click the machine) |
| Move | ← / → or A / D |
| Fire | Space, Z or X |
| Step back / return | C, or click the room to step back and the machine to return |
| Help | H or ? (or the cabinet's **?** button); Esc closes it |
| Reduce flashing | F (saved in the browser; on by default with reduced motion) |
| High-score initials | Type A–Z / 0–9, or ↑ / ↓ to cycle; ← / → picks the slot; Backspace clears; Enter on the third slot confirms |
| Play again | Enter or Space on GAME OVER |

The first Enter on the title only begins the shift (and starts the sound); insert a coin
after it. Help and stepping back both pause the game.

**Touch** works too. Small screens get a "best played on desktop" notice with a
**Play anyway** button. Tap to insert a coin, hold the left or right third of the screen to
move, and hold the middle third to fire. For initials, swipe up / down to cycle, tap the
left / right third to change slot, and hold the middle for half a second to confirm.

---

<p align="center">
  <img src="public/devpost/03-the-costume.gif" alt="The costume" width="100%">
</p>

## The costume: every scare is information

There's no overlay UI anywhere. The scores, help, warnings, lives and pause all live in
the scene, and every spooky element tells the player something.

| Spooky element | What it tells the player |
|---|---|
| **Ghost face in the glass** | An enemy is diving at you right now |
| **Brownout** (the picture tears, every light sags) | You were hit |
| **Brownouts on their own, on your last life** | You're one hit from game over |
| **Tendrils on the walls and floor** | How many lives you have left |
| **The figure** | Only appears when the lights fail, a little closer each time |
| **KRAKEN waking up** | It really is the middle of the night where you are |
| **Sticky note** | The high-score table, handwritten |
| **Help on the CRT** | Press **?** and How to Play appears on the tube itself. Click the 3D joystick with the mouse three times and it blinks **PLAY WITH YOUR KEYBOARD!** |
| **Stepping back** | The pause. The sound gets quieter and more echoey as you walk away from the machine |

---

<p align="center">
  <img src="public/devpost/04-under-the-hood.gif" alt="Under the hood" width="100%">
</p>

## Under the hood

```
src/game/        pure game rules: no DOM, no Three.js, seeded random generator
   └─> draws each frame to a 320×240 canvas
         └─> src/crt/     CRT shader: curved tube, scanlines, mask, glass, ghost face
               └─> 8×6 sample of the frame -> room lights (area, spot, edge, glow)
         └─> src/scene/   the arcade: cabinets, room, moonlight, tendrils, the figure
         └─> src/audio/   synthesized sound from the machine's speaker (HRTF + reverb)
src/atmosphere/  creeping darkness, tendrils, the figure, night shift, reduced flashing
src/input/       keyboard, mouse and touch -> game commands
```

**Stack:** Vite 5 + TypeScript with no UI framework (plain DOM), Three.js pinned exactly to
**0.187.0**, WebGL/GLSL and the Web Audio API.

- **CRT shader.** Barrel distortion with rounded corners, 240 scanlines faded with distance
  (`fwidth`) so there's no moiré when you step back, an RGB aperture mask, phosphor bleed,
  chromatic aberration, flicker, glitch tearing in 70 bands, a glass layer with sheen and the
  ghost face, and the power-on animation. Highlight compression keeps bright text legible
  inside the glow.
- **The screen lights the room.** Every frame, the game image is shrunk to 8×6 pixels and
  averaged in linear space. That color drives an area light, a shadow-casting spotlight,
  two edge lights and a glow around the screen opening, so kills pulse the room warm white
  and hits brown everything out together.
- **Rendering.** ACES Filmic tone mapping, soft shadow maps (2048 px moon, 1024 px screen),
  exponential fog. Post-processing runs on a half-float target with 4× MSAA:
  render → bloom → output → a custom film-grain and vignette pass. Every shader that feeds
  bloom has NaN guards.
- **Horror effects.** The wall and floor tendrils are injected into the existing materials
  with `onBeforeCompile`, so they still receive real light and shadow. Eight 3D tendrils
  are tubes that grow along a draw range and sway in the vertex shader. The figure is a
  camera-facing billboard, and KRAKEN runs a second CRT of rolling static.
- **Generated, not loaded.** Each cabinet is extruded from a side-profile shape. The
  marquees, side art, floor, walls, coin slots and the handwritten note are drawn on
  canvases at runtime, and every sound is synthesized with Web Audio.
- **Audio.** Everything plays from the machine's speaker, positioned in 3D with HRTF
  panning and a 3.8 kHz lowpass. A generated reverb blends in as you step back.

### Testing

```sh
npm test
```

The game logic in `src/game/` is pure and deterministic, which is what makes it
property-testable. The suite is **540 Vitest tests in 63 files**, including **142
fast-check property tests** covering 53 of the design's 55 numbered correctness properties
(Properties 12 and 37 were superseded by 14 and 51–53). Some examples:

- the score never decreases, and lives never go below 0
- the player's x stays within [10, 310], with at most 3 bolts on screen
- no NaN for any frame time in (0, 0.05]
- the tendrils never spread on a kill, and never spread faster on a brighter screen
- the high-score table stays sorted with at most 3 entries, and initials are always 3 valid characters
- toggling help twice returns exactly the same game state

---

## Deploying

The site is hosted on Vercel at <https://playgraveyardshift.vercel.app/>.

1. Import the GitHub repository on [vercel.com/new](https://vercel.com/new).
2. Keep the defaults. The build settings come from [`vercel.json`](vercel.json)
   (framework `vite`, `npm ci`, `npm run build`, output `dist`).
3. Vercel then deploys automatically on every push to `main`.

`npm run build` produces a fully static site in `dist/` with no server runtime, so it can
be hosted anywhere. Vite's `base` is `"./"`, so asset URLs stay relative and the same build
works at a subpath. `vercel.json` serves the content-hashed files in `dist/assets/` with a
one-year immutable cache, and Three.js is emitted as its own `three-*.js` chunk.

**Link previews:** social scrapers need an absolute image URL, so `og:image` and
`twitter:image` in `index.html` point at `https://playgraveyardshift.vercel.app/og-image.png`.
If you deploy under a different domain, update those and the canonical link.

---

<p align="center">
  <img src="public/devpost/05-built-with-kiro.gif" alt="Built with Kiro" width="100%">
</p>

## Built with Kiro

Graveyard Shift was built spec-first in the **Kiro IDE**. By the end, the spec held 59
requirements, 55 numbered correctness properties and 268 tasks, all completed.

| Where | What |
|---|---|
| [`docs/design-brief.md`](docs/design-brief.md) | The original brief, with concrete targets (cabinet profile coordinates, light intensities, shader settings, camera positions, game timings) and a **Known pitfalls** list |
| [`docs/feature-brief-2.md`](docs/feature-brief-2.md) | "The Arcade Is Watching": tendrils, the figure, night shift, title screen, help button, sticky note, positional audio |
| [`docs/polish-brief-3.md`](docs/polish-brief-3.md) | Polish, fairness and deployment |
| [`.kiro/specs/graveyard-shift/`](.kiro/specs/graveyard-shift/) | The design-first spec: `design.md`, then `requirements.md` and `tasks.md`. Every brief was folded into this one spec rather than starting a new one |
| [`.kiro/steering/`](.kiro/steering/) | `product.md` (spooky effects must affect gameplay, original art, synthesized audio only), `tech.md` (stack, pinned Three.js, testing, frame budget) and `structure.md` (layer rules, including **no DOM or Three.js imports in `src/game/`**) |
| [`docs/reference/`](docs/reference/) | The reference captures each visual checkpoint (`npm run shot`) was compared against |

An agent hook in the Kiro IDE reruns the test suite whenever a file in `src/game/` is
saved, so the game rules stay guarded without firing on every shader tweak.

---

## Credits

- **Fonts:** Creepster, Press Start 2P, Space Grotesk and Permanent Marker, from Google
  Fonts (SIL Open Font License).
- **Libraries:** [Three.js](https://threejs.org) 0.187.0 (MIT), [Vite](https://vite.dev),
  [Vitest](https://vitest.dev) and [fast-check](https://fast-check.dev).
- **Art and audio:** original, generated in code.

## License

MIT, © 2026 Victor Lehr. See [LICENSE.md](LICENSE.md).
