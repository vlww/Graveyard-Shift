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

| Action             | Keyboard                                     | Touch                       |
| ------------------ | -------------------------------------------- | --------------------------- |
| Insert coin        | Enter, Space or 1 (or click the machine)     | Tap anywhere                |
| Move               | Left / Right arrows, or A / D                | Hold the left / right third |
| Fire               | Space, Z or X                                | Hold the middle third       |
| Camera view        | C, or click the room to step back and the machine to return | —            |
| Help (toggle)      | H or ? (or click the cabinet's help button)  | —                           |
| Close help         | Esc                                          | —                           |
| Reduce flashing    | F (shown on the How to Play screen)          | —                           |
| Initials: type     | A–Z or 0–9 sets the slot and moves on        | —                           |
| Initials: cycle    | Up / Down arrows (A–Z, 0–9, space, ?)        | Swipe up / down             |
| Initials: slot     | Left / Right arrows; Space moves on; Backspace clears and moves back | Tap the left / right third |
| Initials: confirm  | Enter on the third slot (auto after 25 s idle) | Long press                |
| Play again         | Enter or Space on GAME OVER (or click the machine) | —                     |

The game opens on a title screen; click or tap **BEGIN YOUR SHIFT**, or press
Enter, to begin your shift (this also starts the sound). Clicks elsewhere on
the title do nothing. The first Enter only begins; insert a coin after.

The **Reduce flashing** setting softens flicker, brownouts and flashes. Toggle
it with F; the How to Play screen shows ON or OFF. It is saved in your browser
and is on by default when your system asks for reduced motion.

During a game, a click on the room (anywhere off the machine) steps the camera
back to the wide view while the game keeps running; a click on the machine
returns to it. C toggles the view too.

After GAME OVER, a one-second pause guards against held keys; then "PRESS
SPACE TO PLAY AGAIN" blinks and Enter, Space or a click on the machine starts
a new game at once. With no input for 8 seconds it returns to attract.

The cabinet's control panel mirrors these controls: a joystick (MOVE), a single
green FIRE button and an amber "?" HELP button. The joystick tilts and the FIRE
button presses in as you play. Help pauses the game.

## The arcade
- **High scores** are a handwritten note taped to the bezel. A top-3 score asks
  for your initials on the CRT, then writes them onto the note. Scores are
  stored only in this browser (`localStorage`); nothing is sent over the
  network. The default table to beat is VLR 49450, ??? 16700, MOM 5150.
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
| `?resetScores=1` | Clear the saved high scores back to the defaults on load |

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
