# Graveyard Shift

A retro arcade shooter played on a 3D CRT cabinet, the last working machine in
an abandoned arcade at 3 a.m. An entry for the Kiroween 2026 Costume Contest.

## Run it

```sh
npm install
npm run dev       # Vite dev server
npm test          # Vitest unit + fast-check property tests
npm run build     # static production build in dist/
npm run preview   # serve dist/ locally
```

## Controls
Headphones recommended: the sound is positional.

| Action           | Keyboard                              | Touch                       |
| ---------------- | ------------------------------------- | --------------------------- |
| Insert coin      | Enter, Space or 1 (or click)          | Tap anywhere                |
| Move             | Left / Right arrows, or A / D         | Hold the left / right third |
| Fire             | Space, Z or X                         | Hold the middle third       |
| Camera view      | C                                     | —                           |
| Help (toggle)    | H or ? (or click the cabinet's help button) | —                     |
| Close help       | Esc                                   | —                           |
| Initials: letter | Up / Down, W / S, or A / D           | Swipe up / down             |
| Initials: slot   | Left / Right arrows                   | Tap the left / right third  |
| Initials: confirm | Space, Z, X or Enter (auto after 25 s idle) | Long press            |

The game opens on a title screen; click or tap **BEGIN YOUR SHIFT**, or press
Enter, to begin your shift (this also starts the sound). Clicks elsewhere on
the title do nothing. The first Enter only begins; insert a coin after.
The **Reduce flashing** setting (saved in your browser, and on by default when
your system asks for reduced motion) softens flicker, brownouts and flashes.

The cabinet's control panel mirrors these controls: a joystick (MOVE), a single
green FIRE button and an amber "?" HELP button. The joystick tilts and the FIRE
button presses in as you play. Help pauses the game.

## The arcade
- **High scores** are a handwritten note taped to the bezel. A top-3 score asks
  for your initials on the CRT, then writes them onto the note.
- **Creeping darkness:** tendrils of dark creep in from the edges of the view.
  They grow over time and with lost lives; kills and a bright screen push them
  back.
- **The figure:** something stands between the dead machines. You only see it
  when the lights dim.
- **Night shift:** between 00:00 and 04:59 local time the machine next door
  wakes up, the shift begins with "YOUR SHIFT HAS BEGUN", and the dark grows
  faster.

## Recording / demo tips
Optional URL parameters for repeatable demo recordings. They work in the
production build; invalid values are ignored.

| Param         | Effect                                                 |
| ------------- | ------------------------------------------------------ |
| `?hour=N`     | Use hour N (0–23) for the night shift; `3` forces it on |
| `?creep=V`    | Start the creeping darkness at V (0–1)                 |
| `?figure=S`   | Start the figure at station S (0, 1 or 2)              |
| `?skipTitle=1` | Skip the title screen                                 |

Example: `/?skipTitle=1&hour=3&creep=0.8&figure=2`

## Deploy

`npm run build` produces a fully static site in `dist/` with no server runtime.
Vite's `base` is `"./"`, so asset URLs are relative and the same build works at
a GitHub Pages subpath or a Vercel root. Upload `dist/` as-is.

## Credits

- Fonts: Creepster, Press Start 2P and Space Grotesk from Google Fonts, under
  the SIL Open Font License (OFL).
- Audio: every sound is synthesized at runtime with the Web Audio API. There
  are no recorded or sampled audio files.
- Art: original. The cabinets, room, sprites and textures are all generated in
  code.

## License

MIT, © 2026 Victor Lehr. See [LICENSE.md](LICENSE.md).
