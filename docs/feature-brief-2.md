# Graveyard Shift — Feature Brief 2: "The Arcade Is Watching"

This brief adds a second layer of horror to the existing game. Its theme: **the darkness in this arcade is alive, it is afraid of light, and it is slowly coming for you.** Every feature here must feel like part of one haunted place, not a pile of effects.

`docs/design-brief.md` stays the source of truth for everything not mentioned here. Its §13 pitfalls apply to every new shader and light.

**Ground rules for every feature:**
- **Subtle beats loud.** The player should keep asking "did I just see that?" Nothing here may make the game harder to read or play.
- Anything that decides *when or how much* (timers, creep amount, figure steps, time windows, high-score table logic) goes in pure, DOM-free TypeScript modules and gets property-based tests. Only rendering and audio touch Three.js or the DOM.
- **Performance budget:** at most one new light in total (only for the night machine, no shadows), no new shadow casters, and the frame time on a mid-range laptop should be roughly what it is now.
- Everything respects the **Reduce flashing** setting (§3).
- **Tunable constants live in one config file** (`src/atmosphere/config.ts`), not scattered through the code.

---

## 0. Playtest fixes (do these FIRST, before anything else in this brief)

These are problems the owner found playing the current build. Fix them, check them visually, and commit before starting §1.

### 0.1 Remove the image halo, and make the screen glow into the dark air

- **Problem:** the halo plane added around the screen uses a blurred copy of the game image. Enemies entering from the top and sides show up as smeared ghost images on the bezel, outside the screen. That was never intended.
- **Fix:**
  - The halo must **never sample the game texture**, so no game imagery appears outside the screen.
  - Replace it with a **featureless glow**: a soft additive layer around the screen opening, colored by the existing smoothed screen color and scaled by the same intensity `I` as the screen lights.
  - It is **zero inside the screen opening**, so it never washes out the picture. It starts at full strength right at the screen edge and falls off smoothly (a rounded-rect distance falloff) over about 8 cm onto the bezel. A second, much fainter falloff reaches about 25 cm, so it looks like the tube is lighting the dark air around it.
  - Guard against NaN (§13).
- It should be visible mainly in the play view. Keep the existing small point lights inside the cabinet edges that light the side panels and bezel.
- **Acceptance:** in the play view, the bezel and the dark space around the screen softly glow in the screen's color. No sprites, text or shapes ever appear outside the screen. The screen image itself is not hazier than before.

### 0.2 The kill pulse: mostly white, a hint of red

- Today, enemy hits and kills tint the room lights red. Keep the pulse, but change its color: shift the screen-light color about **20% toward warm white `#fff1e6`** and only about **8% toward red `#ff3b2a`**. Raise the intensity about 15%, decaying over about 0.25 s.
- It should feel like a bright flash of light with a faint warm-red edge, not a red alarm.
- The strong red flash, glitch and brownout stay reserved for when the player is hit.

### 0.3 Glow is too bright, especially on the "GRAVEYARD SHIFT" title

- **Problem:** glows bloom so much that letters lose their edges. This is worst on the GRAVEYARD SHIFT text, on both the marquee and the attract screen.
- **Fix:**
  - **Marquee:** lower the emissive intensity from 1.9 to about 1.15, and reduce the glow baked into the marquee canvas (shadow blur about 30 → 14, at lower opacity). The letters must read as crisp, sharp-edged and lit from behind, with a modest halo, not a bright smear.
  - **CRT attract title:** make the gradient slightly darker (top `#ffd27a`, bottom `#e8500f`). Add a soft-knee highlight compression in the CRT shader, so very bright pixels roll off instead of pushing bloom hard: above about 0.8, compress so the output is never more than about 1.25× the old midtones. Text keeps its shape inside the glow.
  - **Bloom:** raise the threshold from 0.82 to about 0.9. If bloom is raised in the play view (§0.1 / earlier work), cap it at strength 0.6, radius 0.7.
  - Check the EXIT sign, the coin slots, the lit buttons and the moon on the game screen, and turn any that bloom into blobs down the same way.
- **Acceptance:** from both camera views, every letter of "GRAVEYARD SHIFT" on the marquee and on the screen is clearly readable, with a visible but restrained glow. Compare against `docs/reference/reference-1-room.png` and `reference-4-attract-closeup.png`. It should glow at least as restrained as those, never brighter.

---

## 1. Creeping darkness (the flagship mechanic)

**Concept:** black, ink-like tendrils spread out of the shadows across the back wall and floor. They **recoil from light** and **advance as you lose lives**. This is the clearest example of spooky design affecting gameplay, so it has to be excellent.

### 1.1 The creep value (pure logic: `src/atmosphere/creep.ts`)

`creep` is a number from 0 to 1. Each frame, `stepCreep(state, dt, inputs)` updates it, where the inputs are `screenLuminance` (0–1, from the existing screen sampler), `lives`, `phase`, `isNightWindow` and `reduceFlashing`.

- **Base growth:** +0.006 per second (about 2.5 minutes from 0 to 1 if nothing pushes it back). Multiply by 1.6 during the night window (§5).
- **Recoil from light:** subtract `max(0, luminance − 0.12) × 0.9` per second, plus an immediate −0.04 on each enemy kill (an explosion flash). Recoil is fast and growth is slow, so the darkness visibly flinches.
- **Minimum by lives:**
  - 3 lives: 0
  - 2 lives: 0.30
  - 1 life: 0.65 (the tendrils reach the hero machine's base)
  - It can never drop below this minimum.
- **Game over:** creep rises quickly to 1.0 over 2 s. It stays there during the game-over screen, then eases back to 0.15 over 6 s in attract mode.
- **Attract mode:** grows normally from 0, so a visitor who waits about a minute notices the walls have changed.
- **Smoothing:** keep a separate `displayCreep` that follows `creep` with a time constant of 0.6 s. Recoil should look like a flinch, not a teleport.

**Property tests:**
- creep is always in [0, 1]
- creep never drops below the minimum for the current lives
- for the same state, brighter input never gives a higher next creep than darker input
- updates are stable for any dt in (0, 0.05]
- a kill event never increases creep

### 1.2 Wall and floor tendrils (shader)

- Use `onBeforeCompile` to inject a tendril layer into the existing wall and floor materials, so they keep receiving the screen light, moonlight and shadows normally.
- **Shape:**
  - Seed points: the far left and far right ends of the wall near the floor, behind each dead machine (wall and floor), and the two back corners.
  - From each seed, a distance field warped by 3–4 octaves of fbm.
  - Shape it into **veins**: ridged noise (`1 − abs(fbm)` raised to a high power) masked by distance, so you get branching strands, not blobs.
  - `reach = displayCreep × maxReach` (about 3.5 m along the wall, 2.2 m across the floor). Strands taper and break up at their tips.
- **Look:**
  - Inside the mask, darken albedo toward near-black `#030205` and lower roughness toward 0.25, so the tendrils look **wet**: they catch a faint glint of the screen light and moonlight instead of being flat black.
  - Add a very slight dark-red tint (`#1a0306`) deep inside the thickest strands.
- **Motion:** the noise domain drifts slowly (about 0.02 units per second) so the strands writhe almost imperceptibly. While creep is rising, the tips crawl forward. When it recoils, they retract quickly.
- **Light-shy:** reduce the mask where the incoming screen light is strongest (pass in a uniform for the screen light's position and intensity). The tendrils never cover the brightest pool of light on the floor right in front of the machine, until the last life.

### 1.3 3D tendrils near the floor

- 8 tendrils built from `TubeGeometry` along hand-shaped `CatmullRomCurve3` paths. They rise slightly off the floor (up to 15 cm), curl around the bases of the dead machines, and creep toward the hero machine.
- Each one grows with `displayCreep` using `geometry.setDrawRange`, with a tapered radius (about 1.8 cm at the base to 0.2 cm at the tip, built into the geometry).
- Material: near-black, roughness 0.3, faint clearcoat (wet). They receive light but cast no shadows.
- A slow sway: a vertex-shader bend of no more than 1 cm.
- On the last life, two of them reach and curl around the hero machine's front legs.

### 1.4 Acceptance

- The attract view at 0 s shows clean walls. After about 60 s, faint strands are visible in the far corners.
- In play, an explosion visibly makes nearby strands flinch back.
- On the last life, the floor around the machine's base is clearly invaded.
- No black NaN holes, no visible noise tiling, and no frame-rate drop.

---

## 2. The figure between the machines

**Concept:** a tall, thin, black humanoid shape in the dark among the dead machines. It's **only visible when the lights fail**, and each time it appears it's a little closer.

- **Shape:** draw a silhouette texture in code (no image files). It's about 1.95 m tall, very thin, with slightly too-long arms hanging to its knees and a small, slightly tilted head, with soft blurry edges built from gradients. It goes on a vertical plane that always faces the camera's yaw only, so it stays upright. The material is pure black alpha (it absorbs light) and is drawn after the floor.
- **Positions** (pure logic: `src/atmosphere/figure.ts`): 3 hand-placed stations, each in shadow and never overlapping a machine:
  - Station 0: deep in the gap between the left dead machines, near the wall, half hidden.
  - Station 1: closer, in the darkness to the left of the hero machine, at the edge of the frame in the play view, so the player catches it out of the corner of their eye.
  - Station 2: right beside the hero machine's left side panel, close enough that the screen light just barely catches its edge.
- **When it's visible:** visibility = `clamp((0.6 − power) / 0.45, 0, 1)`, or the moonlight's cloud-dim amount when the moon is below 65%, whichever is larger. It's never visible in steady light.
  - After each appearance ends, it moves 1 station closer, so the next appearance is nearer.
  - It resets to station 0 after a game over finishes, and also after 3 minutes without an appearance.
  - At station 2, two very dim red eye glints (tiny additive sprites, at most 3 px on screen) show for its last few frames.
- **Optional scare:** if the camera is in the play view and the figure is at station 2 during a brownout, play a single quiet, low, close breath sound panned slightly to the left (§7.2).
- **Property tests:**
  - the station number is always 0, 1 or 2
  - the station only moves forward after a visible appearance ends
  - visibility is 0 whenever power ≥ 0.6 and the moon ≥ 65%

---

## 3. The title screen ("Begin your shift")

**Concept:** the first thing anyone sees. The dark arcade is already running behind it. It introduces the game, teaches the controls once, and its click is the user gesture browsers require before sound can play.

- **Layout:** an HTML/CSS overlay over the live 3D scene. The scene behind it is blurred (about 8 px backdrop blur) and darkened to about 35%, with the wide camera view drifting slowly. Center column:
  1. **"GRAVEYARD"** and **"SHIFT"** on two lines in Creepster, sized with `clamp()` so the pair fills about 80% of the viewport width on desktop (never overflowing on a phone). Use a vertical gradient `#ffe08a` → `#ff7a1a` → `#c2240c`.
  2. **The glow:** layered orange and red `text-shadow`s (tight, medium and wide blur) that slowly **breathe** (a 4 s ease-in-out cycle between 70% and 100%). Keep it restrained (see §0.3): the letters stay crisp and fully readable, and the glow is a halo around them, never a bright smear over them. Keep the wide shadow layer's opacity at or below about 0.45. Every 5–12 s it **flickers** like failing neon: 2–4 rapid dips, with one letter sometimes staying dim a beat longer (wrap the letters in spans).
  3. **Drips:** a subtle SVG turbulence and displacement filter on the title that wobbles very slightly, plus 3–5 thin orange drips that slowly lengthen from the bottoms of some letters and fade.
  4. A one-line tagline in Space Grotesk, muted lilac: "The last machine still running. Don't let the lights go out."
  5. **Controls card:** a frosted dark panel with key caps: ← → or A/D to move, Space to fire, C to change camera, H or the **?** button on the machine for help. Also one line: "Watch the glass. If you see a face, something is diving at you."
  6. **Photosensitivity notice** with a **Reduce flashing** toggle, saved in localStorage with try/catch.
  7. **"Click anywhere to begin your shift"**, pulsing gently, with a matching small line: "or press Enter".
- **Ambience before the click:** silent, since browsers block audio until a gesture. The text can say "Sound on 🎧".
- **On click or Enter:**
  - Start the audio. The drone fades in over 2 s.
  - The title flickers out like a dying neon tube over about 1.2 s: two flickers, then off.
  - The blur clears and the screen goes to black for 0.4 s.
  - The camera starts slightly further back and higher, then glides to the attract view.
  - The hero CRT runs its power-on animation, and the marquee stutters to life.
  - The game is now in attract mode and the player inserts a coin as usual.
- **Remove the always-visible hint chips.** Only a tiny, very faint "H · help" stays in the bottom-right corner.
- **Reduce flashing:** when it's on:
  - Cap every flash overlay at 4% opacity.
  - Replace brownout strobing with one smooth dip and recovery (0.5 s).
  - Remove the title's neon-flicker dips (keep the breathing).
  - Limit glitch tearing to gentle static.
  - Store it as one setting the renderer, CRT, atmosphere and title all read.
- **Accessibility:** a real `<button>`, visible focus, `prefers-reduced-motion` turns off breathing and drips and turns flashing reduction on by default, and readable contrast.

---

## 4. The "?" help button on the arcade machine

**Concept:** help lives on the machine, as part of the world.

- **Hardware:** add a small amber (`#ffb020`) arcade button on the **hero control panel**, to the right of the 1P start button and slightly behind it. It's about 0.014 m in radius, glossy, with a black "?" printed on top (a decal texture drawn in code). It has a black bezel ring like the other buttons. The panel art gets a small printed "HELP" label next to it.
- **Interaction:**
  - Raycast against the button on pointer move and click.
  - On hover: the cursor becomes a pointer and the button's glow rises slightly.
  - On click, or the **H** key: the button visibly presses down 3 mm and releases with a click sound.
  - Works in any phase except the title screen.
- **The help page appears on the CRT.** Toggling help pauses the simulation and shows a "HOW TO PLAY" page on the 320×240 game canvas, still passing through the full CRT shader, so it has scanlines and glow and lights the room like the game does. In Press Start 2P at the §7 sizes:
  - title "HOW TO PLAY" in Creepster
  - ← → MOVE · SPACE FIRE · C CAMERA
  - the point table with sprites, plus "DIVING FOES SCORE DOUBLE"
  - "WATCH THE GLASS — A FACE MEANS DANGER"
  - "LOSE LIGHT, LOSE GROUND"
  - "PRESS ? OR H TO RETURN"
- While help is open, the amber button stays lit and pulses slowly.
- Pressing ? or H again, or Escape, closes help and resumes the game exactly where it was. Danger, power and the creep timers freeze while paused.
- Help is a pure phase flag in the sim, with tests: pausing doesn't change score, lives, positions or timers, and toggling twice returns the exact same state.

---

## 5. Night-shift mode (midnight to 5 a.m., local time)

**Concept:** if you play between **00:00 and 04:59** on the player's own clock, the arcade is worse.

- Pure logic (`src/atmosphere/nightWindow.ts`): `isNightWindow(date)` is true when hours are in [0, 5). For recording the demo, a URL parameter `?hour=N` overrides the hour. Test the window edges (23:59 false, 00:00 true, 04:59 true, 05:00 false).
- **The machine to the right wakes up:** the dead machine immediately to the right of the hero (KRAKEN) powers on, broken:
  - Its screen shows rolling **static** through the same CRT shader, using a small 160×120 noise canvas updated at about 20 fps. Add a slow vertical roll, frequent dropouts to black, and every 15–30 s a half-second where the ghost face from design-brief §8 shows through the static.
  - Its marquee glows at about 20% with an unstable flicker.
  - **One new light:** a cool blue-white RectAreaLight at its screen, no shadows, intensity driven by the static's brightness and flicker. It lights its own control panel and spills faintly onto the hero machine's right side panel and the floor. This is the only new light allowed in this brief.
  - When the player is hit (brownout), its static surges brighter for a moment.
- **"YOUR SHIFT HAS BEGUN":** when a game starts during the night window, the hero screen shows **"YOUR SHIFT"** / **"HAS BEGUN"** stacked in Creepster in blood red (`#ff3b2a`), auto-fit to 280 px wide. It shows for 3 s with a slow fade-in, a little glitch, and a low tone. Then the normal "NIGHT 1" banner. On later waves, show just "NIGHT n" as normal.
- During the night window, creep grows 1.6× faster (§1.1). The figure counts as visible whenever power < 0.7 instead of < 0.6.
- **The attract screen** adds one line under "INSERT COIN" during the night window: "THEY ARE AWAKE", blinking out of sync.

---

## 6. The high-score note taped to the machine

**Concept:** a real-looking handwritten note, taped to the machine, is the high-score table.

- **Object:** a slightly crumpled paper note about 11 × 8 cm, taped to the **upper-right corner of the bezel** at a 6–10° tilt. It needs to be visible in both the attract view and the play view, without covering the screen.
  - Geometry: a plane subdivided 16×12 with a gentle curl. One corner lifts off the bezel by about 6 mm, and there's a slight crumple from low-amplitude noise displacement.
  - Two pieces of semi-transparent yellowed tape across the top corners (thin planes, roughness 0.4, a little translucency).
  - Paper material: off-white `#e9e2cf`, a faint blue ruled-line texture, coffee-ring and grime stains drawn in code, roughness 0.9. It receives the screen light and moonlight, so it glows with the room.
- **Text:** a handwriting Google Font under the OFL, such as **Permanent Marker** or **Rock Salt**, in dark blue ballpoint ink with slight per-character jitter in rotation and baseline:
  - Heading: "HI SCORES — DON'T TOUCH"
  - Three entries like "1. VLR 12340", "2. ??? 08200", "3. MOM 05150", seeded with spooky defaults.
  - One entry is scribbled out, with "HELP" scrawled faintly beside it, as if it was written from the inside.
- **Initials entry:** when a game-over score makes the top 3:
  - The CRT shows "NEW HIGH SCORE" and "ENTER YOUR INITIALS" with three letter slots, in classic arcade style.
  - Up and down (also A and D, or W and S) cycle A–Z plus a space and "?". Left and right move between slots. Fire confirms. Auto-confirm after 25 s idle.
  - Confirming redraws the note texture with the new entry **animating in as if being handwritten**: reveal the stroke left to right over about 1 s, with a quiet scratchy pen sound.
  - Save in localStorage, with try/catch.
- Pure logic (`src/game/hiscoreTable.ts`) with property tests:
  - the table is always sorted in descending order
  - it always has at most 3 entries
  - inserting a qualifying score always places it correctly
  - a non-qualifying score never changes the table
  - initials are always exactly 3 characters from the allowed set
- The HUD "HI" value reads from the top table entry.

---

## 7. Small touches

### 7.1 Dead joysticks twitch

- Every 30–60 s, one random dead machine's joystick twitches: it tilts 0.12–0.28 rad in a random direction for 0.15–0.35 s, then springs back with a tiny overshoot.
- 15% of the time it twitches twice in a row. During the night window, it's twice as often.
- Each twitch plays a faint plastic click at that machine's position (§7.2).

### 7.2 Positional sound

- Put the game sounds through a `PannerNode` (HRTF) at the hero machine's speaker, behind the marquee at about (0, 1.6, 0.05). The `AudioListener` follows the camera, so sound is centered and close in the play view, and quieter and off to the side in the wide view.
- **Reverb:** a `ConvolverNode` with a generated impulse response (2.8 s of decaying noise, low-passed). The wet mix is about 0.35 in the wide view and 0.15 in the play view, and it blends as the camera moves.
- Creaks (design-brief §9), joystick clicks and the night machine's static hiss each play from their own 3D positions. The drone stays non-positional.
- The figure's breath (§2) plays close, slightly to the left of the listener.

---

## 8. Demo and recording parameters

These URL parameters make the demo video easy to record. All optional, and ignored if invalid:

- `?hour=3`: forces the night window (§5)
- `?creep=0.8`: starts creep at that value
- `?figure=2`: starts the figure at that station
- `?skipTitle=1`: skips the title screen (useful for testing, not shown to players)

Mention them in the README under "Recording / demo tips".

---

## 9. Implementation order and process

1. First, update `requirements.md`, `design.md` and `tasks.md` with these features: new requirements with acceptance criteria, design sections, and tasks that reference these brief sections.
2. Build in this order, committing after each:
   0. Playtest fixes (§0.1, §0.2, §0.3). Commit these as their own commit and visually check them before going on.
   1. Reduce-flashing setting and `src/atmosphere/config.ts`
   2. The title screen (§3)
   3. The help button and help page (§4)
   4. The creep logic and tests (§1.1)
   5. The wall and floor tendril shader (§1.2)
   6. The 3D tendrils (§1.3)
   7. The figure (§2)
   8. Night-shift mode (§5)
   9. The high-score note and initials entry (§6)
   10. The small touches (§7)
   11. The demo parameters and README (§8)
3. After each step, run `npx vitest run` and `npm run build`, start the dev server, and visually check the result against `docs/reference/`. Confirm no NaN or black areas, no fallback fonts, smooth frame rate, and that the original look is preserved.
4. At the end, summarize:
   - what was built
   - test results, including any property-test failures that were found and fixed
   - deviations from this brief and why
   - anything you couldn't verify visually
