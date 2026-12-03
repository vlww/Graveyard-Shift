# Graveyard Shift: Polish Brief 3

These are fixes and changes from the owner's playtest of the current build. `docs/design-brief.md` and `docs/feature-brief-2.md` still apply where this brief doesn't override them. Wherever this brief says "remove", remove it completely: the code, the text, and any styles or textures that were only used for it.

---

## 1. Title screen

### 1.1 Title wobble: smooth, not choppy
- **Problem:** the slight movement of the title text looks low quality. It's choppy and low frame rate, probably because an SVG turbulence/displacement filter is being re-rendered on large text.
- **Fix:** don't animate a filter on the title at all. If a static displacement filter gives the edges a nice rough look, keep it, but never change its values over time.
- Make the motion out of **per-letter CSS transforms only** (translate and rotate, at sub-pixel amplitude: about ±1.5 px and ±0.6°). Each letter gets its own slow, offset ease-in-out loop of 3–6 s, so the title gently breathes and sways.
- Use `will-change: transform` so it runs at the display's full frame rate.
- **Acceptance:** the motion is buttery smooth at 60 fps and as subtle as it is now, or slightly subtler.

### 1.2 Flicker
- Keep the whole-title neon flicker.
- **Remove the single letter that stays dim or grey.** All letters always flicker together.

### 1.3 Drips: many more
- Most letters drip. About 80% of letters have **2–3 drip spots each**, placed along their bottom edges.
- **Each drip's life cycle:**
  1. It grows downward over 2–5 s: a thin, tapered stream with a round bead at the tip.
  2. Sometimes (about 40%), the bead breaks off and falls 30–80 px, fading out.
  3. The stream shrinks back up.
  4. After 0.5–2.5 s, a new drip starts at that spot.
- Stagger all timings so there is always visible dripping across the title, never in sync.
- Same orange/red gradient as the letters, slightly darker. A soft glow is fine, but not brighter than the letters.
- Animate only with transforms (`scaleY` with a top transform origin, and translate) and opacity, so it stays at 60 fps.

### 1.4 Remove these elements
- "Watch the glass. If you see a face, something is diving at you."
- The photosensitivity notice line and the "Reduce flashing" toggle **from the title screen.** Keep the setting itself. It moves to the How to Play screen (§5) and still turns on automatically when `prefers-reduced-motion` is set.
- "or press Enter · Sound on 🎧". Enter still starts the game; it's just not mentioned.

### 1.5 The start button
- Replace "Click anywhere to begin your shift" with a real button labeled **BEGIN YOUR SHIFT** in **Creepster**.
- **Size:** large (about 34–44 px, sized with `clamp()`).
- **Style:** orange/red gradient text with a restrained glow, a thin dark-red outline (a frame or underline), and a dark translucent background.
- **On hover:** the glow rises slightly and the letters shiver.
- **Focus:** a visible focus ring.
- **Clicking:** only clicking the button (or pressing Enter) starts the game. Clicks elsewhere on the title screen do nothing.

### 1.6 Controls card (keep, but update the wording)
The controls card on the title screen stays, with these lines:
- **← → / A D:** Move
- **Space:** Fire
- **? button on the machine:** How to play
- **Click outside the machine:** Step back / return

---

## 2. On-screen chrome
- Remove the "Graveyard Shift · Kiroween" label in the top left.
- Remove the "H · help" hint in the bottom right.
- There should be no HTML text on screen during gameplay at all.

---

## 3. The control panel

### 3.1 Layout
- **Remove the white 1P start button** (it does nothing) and its ring.
- **Move the amber "?" help button** to exactly where the white start button was. Keep it the same size. Keep the "?" printed on top.
- **Remove the "1P" text** from the panel art.
- Move the **FIRE button left** by about 3–4 cm.
- Move the **orange stripes left** by about the same amount.
- Put the **HELP** label next to the help button. Leave at least 1 cm of clear panel between the label and the nearest stripe.
- Keep the MOVE and FIRE labels under their controls, moved along with them.
- Check this visually from both camera views: nothing overlaps or touches.

### 3.2 Remove "ONE COIN · THREE LIVES · NO ESCAPE"
- Remove this text everywhere it appears: the bezel art, and any other texture, screen or document.
- Keep the bezel's orange and purple frame lines.

---

## 4. Clicking the on-screen joystick and fire button
- Raycast clicks against the hero machine's joystick (ball, shaft and base) and its FIRE button.
- **Each click:**
  - The fire button presses down; the joystick wiggles a little.
  - A short, low "denied" buzz plays.
  - It does NOT move the player or fire.
- **After 3 clicks within 8 seconds** (counting joystick and fire together):
  - Open the How to Play screen (pause, as with the ? button).
  - Add a blinking warning in red at the top: **"PLAY WITH YOUR KEYBOARD!"**
  - Reset the counter.
- Hovering over the joystick or fire button shows a pointer cursor, as the ? button does.

---

## 5. The How to Play screen (on the CRT)
- **Remove** "WATCH THE GLASS — A FACE MEANS DANGER".
- **Remove** "LOSE LIGHT, LOSE GROUND".
- **What's left:**
  - the "HOW TO PLAY" title
  - the controls
  - the point table with sprites
  - "DIVING FOES SCORE DOUBLE"
  - **"F · REDUCE FLASHING: ON/OFF"** (the setting moved from the title screen; F toggles it, and it's saved in localStorage)
  - "PRESS ? OR H TO RETURN"
- **Center all of it vertically** as one block on the 320×240 canvas, with even spacing.
- **Increase the font sizes slightly:** body text from 8 px to 10 px Press Start 2P, and the title proportionally larger. Fit-check each line to no more than 296 px wide; split into two lines if needed.
- Replace the control line with:
  - "← → MOVE"
  - "SPACE FIRE"
  - "CLICK ROOM · STEP BACK"
- When it was opened by the joystick/fire clicks (§4), the warning line goes above the title, and everything is still centered.

---

## 6. Camera: click outside the machine to step back
- **In the play view:** clicking anywhere that is **not** the hero machine (a raycast miss against the hero machine's meshes) moves the camera back to the wide room view. The game keeps running, as the C key did.
- **In the wide view during a game:** clicking the hero machine moves back to the play view.
- **In the attract view:** clicking the hero machine inserts a coin as before. Clicking outside it does nothing.
- Clicking the hero machine's screen in the play view does nothing.
- **C** still toggles the view as a shortcut, but it's no longer shown anywhere except the How to Play screen if there's room.
- Hovering over the hero machine while in the wide view shows a pointer cursor.

---

## 7. Entering initials for a high score
- **Type letters directly:**
  - Pressing A–Z sets the current slot to that letter (uppercase) and moves to the next slot. Digits 0–9 also work.
  - **Backspace** clears the current slot and moves back one slot.
  - **Arrow keys** still work: up and down cycle the letter, left and right move between slots.
- **Enter:** on slot 3, it submits. On slots 1 and 2, it moves to the next slot (it never submits early).
- **Space:** moves to the next slot, the same as Enter except it never submits.
- While entering initials, typed keys must not trigger game controls (A/D movement, C camera, H help, F flash setting).
- The 25 s idle auto-submit stays.
- **Property tests:**
  - initials are always exactly 3 valid characters
  - Enter submits only when the cursor is on slot 3
  - typing a letter always advances the cursor (unless it's already on slot 3)
  - Backspace never moves the cursor below slot 1

---

## 8. Ambient hum gets quieter in the wide view
- The background drone and hum get quieter and more distant in the wide (third-person) view, the same way the game sounds already do, with a matching smooth blend as the camera moves.
- Use a non-positional gain linked to the camera blend. In the wide view, about 55–60% of its play-view level, plus slightly more reverb.

---

## 9. Quick replay after game over
- After GAME OVER appears (and after initials entry, if there was a high score), wait **1 second**.
- After that, **Enter, Space or a click on the machine** starts a new game immediately:
  - coin sound and coin-slot flash
  - the camera stays in the play view
  - the "NIGHT 1" banner (or "YOUR SHIFT HAS BEGUN" during the night window)
- During that 1 second, input is ignored, so a held fire key doesn't skip the screen by accident.
- Show a blinking "PRESS SPACE TO PLAY AGAIN" under the score once input is accepted.
- If nothing is pressed for 8 s, return to attract mode as before.

---

## 10. High scores: local only, new defaults
- High scores are **stored only in this browser** (localStorage, with try/catch). There must be **no network requests** for scores anywhere. Check this and remove any that exist.
- **New default table** (when nothing is saved):
  1. **49450**
  2. **16700**
  3. *(keep the current 3rd-place entry and its initials)*
- Keep the current default initials for 1st and 2nd unless they're empty; then use spooky ones like "VLR" and "???".
- The handwritten note on the machine and the HUD "HI" value both read from this table.
- Add a demo parameter `?resetScores=1` that clears the saved scores back to the defaults on load. Document it in the README next to the others.
- Update the high-score property tests and unit tests for the new defaults.

---

## 11. Process
1. First, update `requirements.md`, `design.md` and `tasks.md` for these changes.
2. Then implement in the order of this brief, committing after each numbered section.
3. After each section, run `npx vitest run` and `npm run build`, start the dev server, and check visually:
   - the title screen at 60 fps
   - the control panel layout from both camera views
   - the How to Play screen centered and readable
4. At the end, summarize:
   - what changed
   - test results
   - anything you couldn't verify
