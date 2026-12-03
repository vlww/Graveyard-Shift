# Graveyard Shift

A retro arcade shooter played on a 3D CRT cabinet, the last working machine in
an abandoned arcade at 3 a.m. You stand in front of the cabinet in the dark;
the game runs on its curved, glowing tube, and that glow is the main light in
the room. The haunting is part of the game: a ghost in the glass warns of a
diving enemy, a hit browns out the whole machine, and the dark creeps in when
you play badly. An entry for the Kiroween 2026 Costume Contest.

## Live demo

**Play it:** <https://playgraveyardshift.vercel.app/> (desktop browser with a keyboard
recommended; headphones help, the sound is positional).

## Screenshots

![The attract row in the dark arcade](public/og-image.png)

| | |
| --- | --- |
| ![Attract row](docs/reference/01-attract-row.png) | ![Attract title](docs/reference/04-attract-title.png) |
| ![Night 1, ghosts](docs/reference/02-play-night1-ghosts.png) | ![Night 1, bats](docs/reference/03-play-night1-bats.png) |

The `docs/reference/` images are the prototype captures the build was matched
against; see [docs/reference/README.md](docs/reference/README.md) for the
small differences in the current build.

## Controls

| Action          | Keyboard                                                    |
| --------------- | ----------------------------------------------------------- |
| Begin the shift | Enter, or click **BEGIN YOUR SHIFT** on the title screen     |
| Insert coin     | Enter, Space or 1 (or click the machine)                    |
| Move            | Left / Right arrows, or A / D                               |
| Fire            | Space, Z or X                                               |
| Camera view     | C, or click the room to step back and the machine to return |
| Help            | H or ? (or the cabinet's "?" button); Esc closes it         |
| Reduce flashing | F (saved in the browser; on by default with reduced motion) |
| High-score initials | Type A–Z / 0–9, or Up / Down to cycle; Left / Right picks the slot; Backspace clears; Enter on the third slot confirms |
| Play again      | Enter or Space on GAME OVER                                 |

The first Enter on the title only begins the shift (and starts the sound);
insert a coin after it. Help pauses the game.

**Touch** (works, but small screens get a "best played on desktop" notice with
a **Play anyway** button): tap to insert a coin, hold the left or right third
of the screen to move, hold the middle third to fire. For initials, swipe up /
down to cycle, tap the left / right third to change slot, hold the middle for
half a second to confirm.

## Features

- **CRT lighting.** The 2D game renders to a 320×240 canvas shown through a CRT
  shader (barrel warp, scanlines, mask, glass reflection). The screen's average
  color drives the lights that spill onto the cabinet, floor and wall, so the
  room changes color with the game.
- **Creeping darkness.** Tendrils of dark grow in from the edges of the view
  and across the floor. They grow over time and with lost lives; kills and a
  bright screen push them back.
- **The figure.** Something stands between the dead machines. You only see it
  when the lights dim (a brownout or a passing cloud), and after each sighting
  it stands one station closer.
- **The night shift.** Between 00:00 and 04:59 local time the machine next door
  (KRAKEN) wakes up, the shift opens with "YOUR SHIFT HAS BEGUN", and the dark
  grows faster.
- **The ghost warning.** A pale face fades into the CRT glass as a diving enemy
  closes in on your column. Watch the glass, not just the sprites.
- **Brownouts.** Taking a hit drops the power: the CRT, the screen light, the
  marquee and the buttons flicker together for a moment.
- Also: high scores on a handwritten note taped to the bezel (top three enter
  initials on the CRT; stored only in `localStorage`), positional synthesized
  sound, a working joystick and FIRE button on the control panel, a How to Play
  screen, and a Reduce flashing setting that softens flicker and flashes.

## Tech stack

- [Vite](https://vitejs.dev/) 5 for the dev server and the static build
- TypeScript, no UI or CSS framework (plain DOM)
- [Three.js](https://threejs.org/) **0.187.0**, pinned exactly
- Web Audio API: every sound is synthesized at runtime; there are no recorded
  or sampled audio files
- [Vitest](https://vitest.dev/) with [fast-check](https://fast-check.dev/) for
  unit and property-based tests
- Fonts: Creepster, Press Start 2P, Space Grotesk and Permanent Marker from
  Google Fonts (SIL Open Font License)
- Art: original. Cabinets, room, sprites and textures are generated in code.

The pure game simulation lives in `src/game/` with no DOM or Three.js imports;
the 3D room and cabinet are in `src/scene/`, the CRT shader in `src/crt/`,
audio in `src/audio/`, and input in `src/input/`.

## Run locally

Requires Node 18 or newer.

```sh
npm ci
npm run dev       # Vite dev server
npm test          # Vitest unit + fast-check property tests
npm run build     # static production build in dist/
npm run preview   # serve dist/ locally
```

## Deploying

The site is hosted on Vercel at <https://playgraveyardshift.vercel.app/>. To
set it up, import the GitHub repository `vlww/Graveyard-Shift` on
[vercel.com](https://vercel.com/new) as the project `playgraveyardshift`. The
build settings come from `vercel.json` (framework `vite`, `npm ci`,
`npm run build`, output `dist`), so nothing needs changing in the dashboard.
Vercel then deploys automatically on every push to `main`.

`npm run build` produces a fully static site in `dist/` with no server runtime.
Vite's `base` is `"./"`, so asset URLs stay relative and the same build also
works at a subpath. `vercel.json` serves the content-hashed files in
`dist/assets/` with a one-year immutable cache; three.js is emitted as its own
`three-*.js` chunk there.

**Link previews:** social scrapers need an absolute image URL, so `og:image`
and `twitter:image` in `index.html` point at
`https://playgraveyardshift.vercel.app/og-image.png`, and `og:url` and the
canonical link point at the site URL.

## Recording / demo tips

Optional URL parameters for repeatable demo recordings. They work in the
production build; invalid values are ignored.

| Param            | Effect                                                  |
| ---------------- | ------------------------------------------------------- |
| `?hour=N`        | Use hour N (0–23) for the night shift; `3` forces it on |
| `?creep=V`       | Start the creeping darkness at V (0–1)                  |
| `?figure=S`      | Start the figure at station S (0, 1 or 2)               |
| `?skipTitle=1`   | Skip the title screen                                   |
| `?resetScores=1` | Clear the saved high scores back to the defaults on load |

Example: `/?skipTitle=1&hour=3&creep=0.8&figure=2`

## How Kiro was used

- **Design-first spec.** The project started from
  [docs/design-brief.md](docs/design-brief.md), turned into a design-first
  Kiro spec in `.kiro/specs/graveyard-shift/` (`design.md`, then
  `requirements.md` and `tasks.md`). Two later briefs,
  [docs/feature-brief-2.md](docs/feature-brief-2.md) (title screen, creeping
  darkness, the figure, the night shift, high-score note, positional audio) and
  [docs/polish-brief-3.md](docs/polish-brief-3.md) (polish, fairness and
  deployment), were folded into the same requirements, design and task list
  rather than starting new specs.
- **Steering.** `.kiro/steering/` holds `product.md` (the
  atmosphere-affects-gameplay rule, original art, synthesized audio only),
  `tech.md` (Vite, TypeScript, pinned Three.js, Vitest + fast-check, frame
  budget) and `structure.md` (the layer rules, including "no DOM or Three.js in
  `src/game/`"), plus `steering/settings/`.
- **Property-based tests.** The design's numbered correctness properties are
  implemented as fast-check tests beside the pure logic in `src/game/`,
  `src/atmosphere/`, `src/crt/`, `src/scene/` math modules, `src/input/` and
  `src/audio/` specs: 142 fast-check properties in 46 test files, covering
  every current property in the design (53 of 55; Properties 12 and 37 were
  superseded by 14 and 51–53). The whole suite is 540 Vitest tests in 63
  files (`npm test`).
- **Visual checkpoints.** Each visual task ended with a headless capture
  (`npm run shot`, see `scripts/screenshot.mjs`) compared against
  `docs/reference/`.

## License

MIT, © 2026 Victor Lehr. See [LICENSE.md](LICENSE.md).
