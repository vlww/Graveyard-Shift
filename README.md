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

| Action      | Keyboard                         | Touch                      |
| ----------- | -------------------------------- | -------------------------- |
| Insert coin | Enter, Space or 1 (or click)     | Tap anywhere               |
| Move        | Left / Right arrows, or A / D    | Hold the left / right third |
| Fire        | Space, Z or X                    | Hold the middle third      |
| Camera view | C                                | —                          |

The game opens on a title screen; click, tap or press Enter to begin your shift
(this also starts the sound). The first Enter only begins; insert a coin after.
The title has a **Reduce flashing** toggle (saved in your browser).

The cabinet's control panel mirrors these controls: a joystick (MOVE), a single
green FIRE button and a 1P start button. The joystick tilts and the FIRE button
presses in as you play.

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
