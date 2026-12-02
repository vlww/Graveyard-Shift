# Implementation Plan: Graveyard Shift

## Overview

This plan builds Graveyard Shift in strict dependency order. Project setup comes
first, then the entire pure game simulation under `src/game/` is implemented and
proven green with fast-check property tests (Properties 1-8) and unit tests
**before any rendering**. Rendering is then layered on in dependency order: the
2D canvas renderer and game texture, the Three.js room, the cabinet built from
code, the CRT shader, screen-driven lighting, camera and input, core audio, and
finally the spooky mechanics wired across layers. Every visual task ends with a
checkpoint that compares the result against the specific reference screenshot(s)
in `docs/reference/`. Section 9 atmosphere and touch controls are optional tasks
at the very end and must not block the core.

The implementation language is **TypeScript** (fixed by the design and steering).
Tests live beside their source as `<name>.test.ts`. Sub-tasks marked with `*`
are optional and may be skipped for a faster MVP.

## Tasks

- [x] 1. Scaffold the Vite + TypeScript project and tooling
  - Initialize a Vite + TypeScript project with `index.html` and `src/main.ts`; no UI or CSS framework
  - Add `three` to `package.json` as the exact pinned string `"three": "0.187.0"` (no `^` or `~`)
  - Add Vitest and fast-check as dev dependencies and a `vitest.config.ts`; add scripts `dev`, `build`, `preview`, `test` (test uses `--run` for single execution)
  - Configure Vite/`tsconfig` to emit a static production build with no server runtime
  - Create the `src/` layer folders from steering: `src/game/`, `src/scene/`, `src/crt/`, `src/audio/`, `src/input/`
  - Add a `loadFonts(families, timeoutMs)` helper that awaits `document.fonts.load` per face with a 3 s timeout fallback and resolves even on failure
  - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 2.5, 3.1, 3.2_

- [x] 2. Implement pure game data model and deterministic PRNG
  - [x] 2.1 Define core types and state shapes in `src/game/state.ts` and `src/game/types.ts`
    - Declare `Phase`, `GameState`, `StepResult`, `GameEvent`, `Enemy`, `Player`, `Bolt`, `Shot`, `Vec2`, `Rect`, `RgbLinear`, `SpriteDef`, `RngState`, `InputCommand`
    - Add `createInitialState()` returning the `attract` phase with 3 lives, score 0, and hiScore seeded from persistence
    - Ensure no DOM and no Three.js import appears anywhere under `src/game/`
    - _Requirements: 2.1, 2.2, 14.1_
  - [x] 2.2 Implement the deterministic PRNG in `src/game/rng.ts`
    - Implement a seedable `RngState` with `nextFloat`, `randomBetween`, and `roll` that mutate only the passed state
    - _Requirements: 2.2_
  - [x]* 2.3 Write unit tests for PRNG determinism
    - Assert the same seed yields the same sequence and that no global `Math.random` is used
    - _Requirements: 2.2_

- [x] 3. Implement scoring, high-score persistence, and collision helpers
  - [x] 3.1 Implement `src/game/scoring.ts`
    - `pointsFor(enemy, diving)` returns 100/150/300 with diving doubling; `waveClearBonus(wave)` returns `500 * wave`
    - _Requirements: 13.4, 14.5, 13.6_
  - [x] 3.2 Implement high-score tracking and persistence in `src/game/hiscore.ts`
    - Track hiScore as `max(score, stored)`; persist to `localStorage` through try/catch; fall back to default `12340`; treat the stored value as untrusted and clamp to a number
    - _Requirements: 15.1, 15.2, 15.3, 23.6_
  - [x] 3.3 Implement `src/game/collision.ts`
    - `aabbOverlap(a, b)` and `resolveCollisions(state, events)`: bolts vs enemies (hp, flash, score, kill/skullHit events), enemy shots/divers vs player gated on invulnerability, remove dead enemies
    - _Requirements: 12.4, 13.4, 14.2, 14.3, 22.5_
  - [x]* 3.4 Write unit tests for scoring and collision
    - Test `pointsFor` values and diving doubling, `waveClearBonus`, `aabbOverlap` edge cases
    - _Requirements: 13.4, 13.6, 14.5_

- [x] 4. Implement waves, sprites data, player control, and firing
  - [x] 4.1 Implement `src/game/waves.ts`
    - `buildFormation(wave)` builds the 4x8 grid at `x = 69 + 26*col`, `y = 34 + 19*row` with ghosts/bats/skulls by row and night; `formationOffset(time)` returns sway `sin(0.7t)*18` and bob; `pickDiver(state)` selects a diver index or none
    - _Requirements: 13.1, 13.2_
  - [x] 4.2 Implement `src/game/sprites.ts`
    - Define string-grid sprites: 10x10 mint ghost, 12x7 purple bat with red eyes, 10x9 bone skull, 11x11 player lantern, with palettes and frames; pure data, no canvas
    - _Requirements: 11.3_
  - [x] 4.3 Implement player movement and firing in `src/game/player.ts`
    - Keep player at `y = 214`, clamp `x` to `[10, 310]`, move at 125 px/s; fire spawns a bolt at 250 px/s with a 0.26 s cooldown and at most 3 bolts
    - _Requirements: 12.1, 12.2, 12.3, 12.4_
  - [x]* 4.4 Write unit tests for formation layout
    - Assert `buildFormation` returns a 4x8 grid at the specified coordinates with correct kinds per row/night
    - _Requirements: 13.1_

- [x] 5. Implement enemy behavior, danger, and power/brownout
  - [x] 5.1 Implement dive scheduling and diver behavior in `src/game/enemies.ts`
    - Schedule dives at `max(0.7, 2.4 - 0.25*wave) * random(0.6-1.2)` s; dive speed `78 + 9*wave` with bats 1.35x, homing on the player, firing one aimed shot at 95 px/s, then returning to formation
    - Schedule formation fire at `max(0.35, 1.6 - 0.15*wave) * random(0.6-1.3)` s as a straight-down shot at `70 + 6*wave` px/s
    - _Requirements: 13.3, 13.5_
  - [x] 5.2 Implement danger computation in `src/game/danger.ts`
    - When a diver is within 70 px horizontally and approaching, `danger = clamp(1 - (playerY - enemyY)/110, 0, 1)` smoothed; keep `danger ∈ [0, 1]`
    - _Requirements: 17.1, 22.7_
  - [x] 5.3 Implement power and brownout in `src/game/power.ts`
    - 0.7 s brownout flicker between 15% and 100% on hit; last-life self-brownout ~0.6/s for 0.18 s each; smooth power toward 1; clamp `power ∈ [0, 1]`
    - _Requirements: 17.3, 17.4_

- [x] 6. Implement the game step, phases, and wave progression
  - [x] 6.1 Implement `step(state, input, dt)` in `src/game/update.ts`
    - Clone state (never mutate inputs); assert `dt ∈ (0, 0.05]`; handle phase transitions (attract -> coinInserted -> night/playing -> gameOver -> attract) emitting `coin`, `waveStart`, `gameOver`
    - Advance player, bolts, enemy shots, formation, dives, formation fire; call collisions, danger, power, invulnerability; on no enemies remaining add wave-clear bonus and start the next wave `+1`
    - Update `time`, `hiScore`; surface all side effects in the returned `events` array; emit `explosionFlash` on kills; return a new `GameState`
    - _Requirements: 2.2, 2.3, 13.6, 14.2, 16.2, 16.3, 22.1, 22.2, 22.6, 23.5_
  - [x] 6.2 Implement the font-safe text-fitting helper `fitText` in `src/game/textfit.ts`
    - Return the largest pixel size `<= startPx` whose measured width `<= maxWidth`; leave `ctx.font` set to that size (pure measurement helper usable by render2d)
    - _Requirements: 7.3, 16.1_

- [x]* 7. Write fast-check property tests for the pure game step
  - [x]* 7.1 Property test: score monotonicity
    - **Property 1: Score monotonicity**
    - **Validates: Requirements 22.1**
  - [x]* 7.2 Property test: lives floor and game-over trigger
    - **Property 2: Lives floor and game-over trigger**
    - **Validates: Requirements 22.2**
  - [x]* 7.3 Property test: player bounds
    - **Property 3: Player bounds**
    - **Validates: Requirements 22.3**
  - [x]* 7.4 Property test: bolt cap
    - **Property 4: Bolt cap**
    - **Validates: Requirements 22.4**
  - [x]* 7.5 Property test: no dead enemies linger
    - **Property 5: No dead enemies linger**
    - **Validates: Requirements 22.5**
  - [x]* 7.6 Property test: wave progression
    - **Property 6: Wave progression**
    - **Validates: Requirements 22.6**
  - [x]* 7.7 Property test: danger range
    - **Property 7: Danger range**
    - **Validates: Requirements 22.7**
  - [x]* 7.8 Property test: update stability
    - **Property 8: Update stability** (no NaN, no infinite values for any `dt ∈ (0, 0.05]`)
    - **Validates: Requirements 22.8**
  - [x]* 7.9 Unit test for `fitText`
    - Assert it returns the maximal fitting size and never exceeds `maxWidth`
    - _Requirements: 16.1_

- [x] 8. Checkpoint - pure game logic is green before any rendering
  - Ensure all unit and property tests pass, ask the user if questions arise.

- [x] 9. Implement the 2D canvas renderer and game texture source
  - [x] 9.1 Implement `src/game/render2d.ts` background, sprites, and HUD
    - `createRenderer2D(fontsReady)` owns the 320x240 canvas/ctx (the only DOM file under `src/game/`); pre-render night-sky background once (gradient `#0a0520`->`#2a1450`->`#41205e`, pale-green moon, hills, graveyard skyline, dead tree); per frame draw twinkling stars and 2-3 fog bands
    - Draw sprites from `sprites.ts` (ghost/bat/skull/player lantern), flash enemies white within their hit-flash timer, draw bolts/shots; draw HUD SCORE/HI top, "NIGHT n" top right, lantern life icons bottom-left; spawn floating score popups and kill bursts
    - Never import Three.js and never mutate `GameState`
    - _Requirements: 2.4, 11.1, 11.2, 11.4, 14.1, 14.4, 14.5_
  - [x] 9.2 Implement attract, NIGHT-banner, and game-over screens in render2d
    - Attract: HI score, stacked GRAVEYARD/SHIFT title in Creepster via `fitText`, point table with sprites, "DIVING FOES SCORE DOUBLE", blinking "INSERT COIN"; NIGHT banner 2 s; GAME OVER in red Creepster over dimmed screen with final score for 5 s
    - Add a warm explosion flash to the image on `explosionFlash` events so the room pulses
    - _Requirements: 9.9, 16.1, 16.2, 16.3_
  - [x] 9.3 Wire the render loop skeleton in `src/main.ts`
    - Create the renderer, a 320x240 `CanvasTexture` (sRGB, linear filtering, no mipmaps), and the frame loop clamping `dt` to 0.05; call `step` then `draw` and set `needsUpdate`
    - _Requirements: 10.6, 23.5_
  - [x] 9.4 Checkpoint - compare the 2D game image against reference
    - Render the attract and play images to a visible canvas and compare against `04-attract-title.png` (attract title + point table) and `02-play-night1-ghosts.png` / `03-play-night1-bats.png` (HUD, formation, life icons). Ask the user if it does not match.

- [x] 10. Build the Three.js renderer, post-processing, and room
  - [x] 10.1 Configure the renderer and post-processing in `src/scene/renderer.ts`
    - WebGLRenderer with pixel ratio capped at 1.75, ACES Filmic tone mapping, exposure 1.15, PCF soft shadows; EffectComposer on a HalfFloat target with 4x MSAA in order RenderPass -> UnrealBloomPass (0.55/0.65/0.82) -> OutputPass -> custom film pass (grain ±0.035, vignette ~45%); call `RectAreaLightUniformsLib.init()`
    - Set background `#020104` and FogExp2 color `#040309` density 0.15
    - Add a WebGL-unavailable readable message and a "WARMING UP THE TUBE..." cover (Press Start 2P) that fades after first frames
    - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 5.1, 5.2, 5.3_
  - [x] 10.2 Build the room in `src/scene/room.ts`
    - 30x30 floor plane with a 4x4 checker texture `#4a4452`/`#2a2630` (albedo kept at or above `#20`) receiving shadows; back wall at `z = -1.25` with plaster gradient `#221d2a`->`#2e2736` and baseboard
    - EXIT sign emissive box at `(-3.4, 2.45, -1.2)` with red point light (1.2, range 3); moonlight SpotLight `#8096dc` intensity 140, distance 16, angle 0.42, penumbra 0.35, decay 1.4 at `(-4.2, 4.6, 3.2)` aimed at `(0.7, 0, -0.2)` with a 2x3 pane cookie and 2048 shadow map bias `-0.0004`; HemisphereLight `#1d1934`/`#050308` intensity 0.3; contact-shadow decals 1.25x1.35 under each machine
    - _Requirements: 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 6.7_
  - [x] 10.3 Checkpoint - compare the room against reference
    - Compare the dark room, blue checker floor, moonlight window pattern, and red EXIT glow against `01-attract-row.png`. Ask the user if it does not match.

- [x] 11. Build the hero and dead cabinets from code
  - [x] 11.1 Implement the cabinet geometry builder in `src/scene/cabinet.ts`
    - Extrude side panels from the given profile at 3 cm thickness, inner faces `x = ±0.31`, orange T-molding `#ff6a1a` roughness 0.32; build body boxes in laminate `#0c0a10`
    - Build the marquee plane 0.60x0.206 at `y=1.74, z=0.2315` with "GRAVEYARD SHIFT" in Creepster via `fitText`, emissive intensity 1.9; bezel group at `(0, 1.35, 0.1475)` rotX `-0.2393` with the 0.62x0.484 bezel, 0.47x0.355 rounded-rect hole r0.02, and a 0.47x0.355 40x30-segment screen bulged up to 1.8 cm, 4 cm behind the bezel; expose `screenNormalWorld()`
    - Control panel group at `(0, 1.065, 0.2875)` rotX `+0.545` with a joystick tilting `±0.38` rad and three buttons purple `#8a3cff`/green `#2bff9a`/orange `#ff7a1a`; green fire button presses 4 mm and lights while firing; buttons pulse in sequence during attract; coin door brushed-metal 0.20x0.24 box at `y=0.62` with two glowing red "25c" slots and a red point light
    - _Requirements: 7.1, 7.2, 7.3, 7.4, 7.5, 7.6, 7.7, 7.8_
  - [x] 11.2 Build the four dead cabinets using the same builder
    - Instantiate dead variants at `x = ±0.95` and `x = ±1.9`, slightly yawed and z-offset, with unlit marquees "NEBULA 9"/"KRAKEN"/"ORBITAL"/"DUNGEON" in muted colors and dark glossy glass screens
    - _Requirements: 8.1, 8.2_
  - [x] 11.3 Checkpoint - compare the cabinets against reference
    - Compare the hero cabinet (marquee, bezel text, control panel, coin-door glow) and flanking dead machines against `01-attract-row.png`, and the control panel/buttons against `02-play-night1-ghosts.png` and `03-play-night1-bats.png`. Ask the user if it does not match.

- [x] 12. Implement the CRT shader
  - [x] 12.1 Implement `createCrtMaterial(gameTexture)` in `src/crt/crtMaterial.ts`
    - Fragment shader applies in order: barrel distortion (black outside `[0,1]` for rounded corners), 70-band horizontal glitch tearing, chromatic aberration with 4-tap phosphor bleed at 0.45, 240 scanlines with `fwidth` fade and 35% RGB aperture mask, vignette with flicker/rolling band/static, ~1.4 s power-on reveal, output `1.55 * power`, and a glass layer on the unwarped UV
    - Expose `setFrame(time, power, glitch, boot)`; clamp output so no `NaN` reaches bloom; read the 320x240 sRGB CanvasTexture with linear filtering and no mipmaps
    - _Requirements: 10.1, 10.2, 10.3, 10.4, 10.5, 10.6_
  - [x] 12.2 Attach the CRT material to the hero screen and drive it from the loop
    - Assign the material to `hero.screenMesh`; in `main.ts` call `crt.setFrame(...)` each frame and render through the composer
    - _Requirements: 4.2, 10.1_
  - [x] 12.3 Checkpoint - compare the CRT look against reference
    - Compare scanlines, curvature, glow, and legibility of the on-screen game against `02-play-night1-ghosts.png` and `03-play-night1-bats.png`. Ask the user if it does not match.

- [x] 13. Implement screen-driven lighting
  - [x] 13.1 Implement the screen-color sampler in `src/crt/screenColor.ts`
    - `createScreenSampler(ctx)` reuses one 8x6 buffer, draws the source down, converts to linear, averages, normalizes by the largest channel (EPS guard), and returns `{ color, luminance }`; no per-frame typed-array allocation
    - _Requirements: 9.1, 9.2, 23.4_
  - [x]* 13.2 Write a unit test for screen-color averaging
    - Assert `srgbToLinear` + largest-channel normalization yields the expected hue and a luminance in `[0, 1]` for known inputs
    - _Requirements: 9.1, 9.2_
  - [x] 13.3 Implement screen-driven lights in `src/scene/screenLight.ts`
    - `createScreenLights(cabinet)` creates a screen-sized RectAreaLight 3 cm in front at `14 * I`, a SpotLight (angle 0.6, penumbra 0.7, decay 2, distance 7) at `30 * I` aimed 2 m out and 1.6 m down with a 1024 shadow map, and a warm `#ff9a50` marquee RectAreaLight 0.6x0.2 at intensity 3; orient RectAreaLight and SpotLight with `lookAt` along the world screen normal
    - `update(sample, power, bootLight, dt)` computes `I = (0.35 + luminance*5.5) * power * bootLight`, smooths color and intensity at `dt*10`, and guards against NaN
    - _Requirements: 9.3, 9.4, 9.5, 9.6, 9.7, 9.8_
  - [x] 13.4 Wire the sampler and lights into the render loop
    - After `draw`, call `sampler.sample()` then `lights.update(...)`; advance `bootLight` toward 1 each frame
    - _Requirements: 9.1, 9.3_
  - [x] 13.5 Checkpoint - compare screen-driven lighting against reference
    - Confirm the CRT glow is the dominant light source spilling onto the panel, bezel, floor, and flanking machines against `01-attract-row.png` and `02-play-night1-ghosts.png`. Ask the user if it does not match.

- [x] 14. Implement the camera rig and keyboard/mouse input
  - [x] 14.1 Implement the camera rig in `src/scene/camera.ts`
    - PerspectiveCamera FOV 38; attract view at `(0.75, 1.62, 3.15)` looking at `(0.02, 0.82, 0.10)` with slow drift and parallax `±0.35`/`±0.15` at lerp 1.1/s; play view at `(0.10, 1.53, 1.12)` looking at `(0.02, 1.27, 0.12)` with parallax `±0.07`/`±0.04` at lerp 2.2/s; `setView` and `update(mouse, dt)`
    - _Requirements: 18.1, 18.2, 18.3_
  - [x] 14.2 Implement keyboard/mouse input in `src/input/keyboard.ts` and `src/input/mouse.ts`
    - `createKeyboardMouse(target)` maps arrows/A-D to move, Space/Z/X to fire, C to toggle camera, Enter/Space/1/click to insert coin; expose `poll()` and `mousePos()`; prevent arrow and space keys from scrolling
    - _Requirements: 18.4, 18.5, 18.6_
  - [x] 14.3 Wire input and the coin-insert camera glide into the loop
    - Feed `poll()` into `step`; on a `coin` event flash the coin slots and glide the camera to the play view with the 0.65 s start delay; feed `mousePos()` into `rig.update`
    - _Requirements: 18.4_
  - [x] 14.4 Checkpoint - compare attract and play framing against reference
    - Compare the attract framing against `01-attract-row.png` / `04-attract-title.png` and the play framing against `02-play-night1-ghosts.png` / `03-play-night1-bats.png`. Ask the user if it does not match.

- [x] 15. Implement core synthesized audio
  - [x] 15.1 Implement the audio engine in `src/audio/sfx.ts`
    - `createAudioEngine()` starts the Web Audio context on first interaction and routes master gain through a 3.8 kHz lowpass; `play(event)` synthesizes coin (B5 then E6 square), shoot (falling square 1400->380 Hz), kill (noise pop + falling triangle), skullHit (short clank), playerHit (low noise + falling sawtooth), waveStart (rising four-note arpeggio), gameOver (falling four-note triangle)
    - _Requirements: 19.1, 19.2, 19.3, 19.4, 19.5, 19.6, 19.7, 19.8, 19.9_
  - [x] 15.2 Wire audio events into the render loop
    - For each `GameEvent` from `step`, call `audio.play(event)`; start the context on the first key/click
    - _Requirements: 19.1_

- [x] 16. Wire the spooky gameplay mechanics across layers
  - [x] 16.1 Wire the ghost-in-the-glass warning
    - In render2d, fade a pale ghost face into the upper-left glass at strength `0.3 * danger` using radial gradients only (no canvas `filter: blur`); feed `state.danger` into the CRT glass layer; keep the ghost lingering during game over
    - _Requirements: 17.2, 17.5_
  - [x] 16.2 Wire the hit = brownout mechanic across layers
    - Feed `state.power` (and hit-driven glitch/shake) into the CRT shader, screen-driven lights, marquee, and buttons so the 0.7 s brownout and the last-life self-brownout dim them together
    - _Requirements: 17.3, 17.4_
  - [x] 16.3 Enforce frame-budget and safety constraints in the loop
    - Confirm `dt` is clamped to 0.05 on large frame gaps, the 8x6 sample buffer and light vectors/colors are reused (no per-frame garbage), only the listed lights and shadow-map sizes are used, and dust particles / volumetric beams are excluded
    - _Requirements: 23.2, 23.3, 23.4, 23.5_
  - [x] 16.4 Checkpoint - compare the spooky mechanics against reference
    - Trigger a near-dive and a player hit; confirm the ghost reflection and brownout read correctly against `02-play-night1-ghosts.png` (ghost formation / warning) and the overall play mood. Ask the user if it does not match.

- [x]* 17. OPTIONAL - Section 9 atmosphere (deferred, must not block the core)
  - [x]* 17.1 Implement the AtmosphereController in `src/scene/atmosphere.ts`
    - No-op until enabled; reads existing state only. Every 20-40 s flicker one dead-machine screen with faint static and occasionally a dim ghost face under a second; drift moonlight intensity between 55% and 100%; buzz and briefly flicker off the EXIT sign; darken the room corners beyond base fog
    - _Requirements: 20.1, 20.2, 20.3, 20.5_
  - [x]* 17.2 Implement the ambient audio module in `src/audio/ambient.ts`
    - Optional add-on: two detuned low sines near 55 and 55.7 Hz plus a swelling filtered-noise wind bed and a distant low creak every 25-50 s
    - _Requirements: 20.4_

- [x]* 18. OPTIONAL - Touch controls (deferred, must not block the core)
  - [x]* 18.1 Implement the TouchSource in `src/input/touch.ts`
    - Optional `InputSource` with the same interface: left/right thirds move the player, the middle third fires; the core runs without it
    - _Requirements: 21.1, 21.2_

- [x] 19. Final checkpoint - full core playable and green
  - Ensure all unit and property tests pass and the core game plays fairly against all four reference screenshots, ask the user if questions arise.

## User-requested changes (post-v1)

Tasks 20-23 implement the three user-requested changes (Requirements 24-26).
These come from the brief's author and override the brief where they conflict
(brief §4 panel, §8 kill flash, §12 light list, and the three-button reference
screenshots). Tasks 1-19 are complete and must not be renumbered or unchecked.

- [x] 20. Tone down the enemy kill flash and add the red room pulse
  - [x] 20.1 Add the pure kill-flash helper in `src/game/killFlash.ts`
    - `pokeKillFlash`, `decayKillFlash` (floor at 0 over 0.15 s), `killFlashAlpha` (`clamp(level,0,1) * 0.08`, NaN -> 0); no DOM import
    - _Requirements: 24.1, 24.2_
  - [x]* 20.2 Write property test for the kill-flash overlay bound
    - **Property 9: Kill-flash overlay bound**
    - **Validates: Requirements 24.1, 24.2**
  - [x] 20.3 Cap the warm overlay in `src/game/render2d.ts`
    - Replace the up-to-0.6 alpha in `drawExplosionFlash` with the 8% cap and 0.15 s fade from `killFlash.ts`; keep the strong red `hitFlash` for player hits unchanged
    - _Requirements: 24.1, 24.2, 24.9_
  - [x] 20.4 Add the Room_Pulse math in `src/scene/screenLightMath.ts`
    - `PULSE_DURATION = 0.25`, `pulseFactor` (`s² `, in `[0,1]`, 0 past 0.25 s), `tintToward` (toward `#ff3b2a`, identity at 0), `pulseIntensityScale` (`1 + 0.15·f`)
    - _Requirements: 24.4, 24.5, 24.6_
  - [x]* 20.5 Write property test for the pulse factor and intensity scale
    - **Property 10: Pulse factor decays within 0.25 s and stays in [0, 1]**
    - **Validates: Requirements 24.3, 24.4, 24.6**
  - [x] 20.6 Add `pulse()` and the red tint to `src/scene/screenLight.ts`
    - Add `pulse()` (restarts `pulseRemaining`); after sampling/smoothing, tint rectArea/spot (and the edge lights from task 21) toward red and scale intensity by `pulseIntensityScale`, reusing a scratch color; leave the marquee light untouched; convert `#ff3b2a` to linear once at load
    - _Requirements: 24.5, 24.6, 24.7, 24.8_
  - [x] 20.7 Wire kill/skullHit events to the pulse in `src/main.ts`
    - On `kill` and `skullHit` events call `lights.pulse()`; keep `explosionFlash` -> `r2d.flash()`; do not pulse on `playerHit`
    - _Requirements: 24.3, 24.9_
  - [x] 20.8 Checkpoint - compare the kill flash and room pulse against reference
    - Confirm an enemy kill gives only a faint screen warmth and a small red room pulse (not a strong screen flash), and that a player hit still flashes red, against `02-play-night1-ghosts.png` and `03-play-night1-bats.png`. Ask the user if it does not match.

- [x] 21. Add screen glow in the play view (edge lights + halo + bloom blend)
  - [x] 21.1 Add the Edge_Lights to `src/scene/screenLight.ts`
    - Two shadowless `PointLight`s at screen-local `(±0.205, 0, 0)` pushed 5 cm along the screen normal, range 0.8 m, color = screen color, intensity `EDGE_GAIN × I`; add `edgeIntensity` (guard non-finite/negative -> 0) to `screenLightMath.ts`
    - _Requirements: 25.1, 25.2, 25.3, 25.4, 25.11_
  - [x]* 21.2 Write property test for edge-light intensity
    - **Property 11: Edge-light intensity is finite and non-negative**
    - **Validates: Requirements 25.2, 25.4**
  - [x] 21.3 Add the halo falloff math in `src/crt/haloMath.ts`
    - `sdRoundRect`, `haloFalloff` (0 inside, `(1 - d/width)²` outside, finite, `[0,1]`), `haloSampleUv` (nearest opening point)
    - _Requirements: 25.6, 25.7_
  - [x]* 21.4 Write property test for the halo falloff
    - **Property 12: Halo falloff in [0, 1], finite, zero inside the opening**
    - **Validates: Requirements 25.7, 25.8**
  - [x] 21.5 Implement the Screen_Halo in `src/crt/screenHalo.ts`
    - Plane `(0.47+2W)×(0.355+2W)` in the bezel group just in front of the bezel; additive, `depthWrite false`; fragment uses `sdRoundRect`/`haloFalloff`, samples a 40×30 linearly filtered copy of the game canvas, multiplies by `power·bootLight`, clamps `pow` inputs and output (no NaN to bloom); `refresh()` via one bilinear `drawImage`, no `getImageData`
    - _Requirements: 25.5, 25.6, 25.8, 25.11_
  - [x] 21.6 Add the bloom blend and Play_Progress
    - `glowMath.ts` `bloomForProgress` (lerp attract 0.55/0.65 -> play 0.7/0.8, clamp, NaN -> 0); `renderer.ts` `setBloomBlend`; `cameraMath.ts` `stepPlayProgress`; expose `playProgress` on the camera rig and set it in `snap`
    - _Requirements: 25.9, 25.10_
  - [x]* 21.7 Write property test for the bloom blend and play progress
    - **Property 13: Bloom blend stays between attract and play values**
    - **Validates: Requirements 25.9, 25.10**
  - [x] 21.8 Wire the halo, edge lights, and bloom blend into `src/main.ts`
    - Build the halo for the hero, add it to the bezel group, `refresh()` on the sampler cadence, `setFrame(power, bootLight)` each frame; call `renderer.setBloomBlend(rig.playProgress)` each frame
    - _Requirements: 25.5, 25.9_
  - [x] 21.9 Checkpoint - compare the play-view glow before/after against reference
    - Capture before/after shots of the close-up play view; confirm the screen light spills onto the bezel, side-panel inner edges, and marquee underside and reads as a glowing tube (not washed out) against `02-play-night1-ghosts.png` and `03-play-night1-bats.png`. Ask the user if it does not match.

- [x] 22. Simplify the hero control panel (fire-only layout)
  - [x] 22.1 Add the panel-layout option and pulse order
    - `cabinetParts.ts`: `PanelLayout`, `PANEL_FIRE_ONLY` (fireX 0.10, capRadius 0.022), `pulseOrderFor` (`["green","start"]` / four-slot); `CabinetOptions.panelLayout` default hero `"fire-only"`, dead `"three-button"`
    - _Requirements: 26.1_
  - [x]* 22.2 Write unit test for `pulseOrderFor`
    - Assert two-slot order for `"fire-only"` and four-slot for `"three-button"`
    - _Requirements: 26.4_
  - [x] 22.3 Build the fire-only panel in `src/scene/cabinet.ts`
    - For `"fire-only"`: joystick on the left, one green FIRE button (cap radius 0.022) on the right, 1P start button, no purple/orange; `buttons.purple`/`orange` optional; press-4 mm + light applies to green; attract pulse uses `pulseOrderFor`; keep the three-button branch for dead cabinets
    - _Requirements: 26.1, 26.2, 26.4, 26.5, 26.6_
  - [x] 22.4 Update the hero panel art
    - Draw MOVE under the joystick and FIRE under the FIRE button, with nothing printed or ringed where the purple/orange buttons were
    - _Requirements: 26.3_
  - [x] 22.5 Pass the layout from `src/scene/arcade.ts`
    - Build the hero with `panelLayout: "fire-only"` and the four dead machines with `"three-button"`
    - _Requirements: 26.1, 26.6_
  - [x] 22.6 Checkpoint - compare the panel against reference (intended difference)
    - Confirm the hero shows joystick + one FIRE button + 1P with MOVE/FIRE labels, that dead machines still show three buttons, and note this is the intended, user-approved difference from `02-play-night1-ghosts.png` and `03-play-night1-bats.png`. Ask the user if it does not match.

- [x] 23. Final checkpoint - post-v1 changes green
  - Ensure all unit and property tests pass and the production build succeeds (`npm test`, `npm run build`), ask the user if questions arise.

Task 24 implements the playtest fixes from `docs/feature-brief-2.md` §0
(Requirement 27, design "Playtest fixes (feature brief 2 §0)"). It must be
finished and committed before any later work from that brief (§1-§8, not yet
specified). Tasks 1-23 stay as they are.

- [x] 24. Playtest fixes (feature brief 2 §0)
  - [~] 24.1 Replace the image halo with a featureless glow
    - `src/crt/haloMath.ts`: add `GLOW_NEAR_WIDTH 0.08`, `GLOW_FAR_WIDTH 0.25`, `GLOW_FAR_WEIGHT 0.15`, `GLOW_ATTRACT_GAIN 0.35`, `GLOW_GAIN`, `GLOW_MAX 4`, `glowFalloff`, `glowViewGain`, `glowLevel` (NaN/Infinity -> 0, clamped); remove `haloFalloff` and `haloSampleUv`
    - `src/crt/screenHalo.ts`: delete the texture uniform, the 40x30 canvas, and `refresh()`; fragment computes `sdRoundRect` + the two-part falloff, returns 0 for `d <= 0` (and NaN), multiplies `uColor * uLevel`, clamps to `[0, GLOW_MAX]`; plane `0.97 x 0.855` at `z = +1.5 mm`, additive, `depthWrite false`, `depthTest` on; `setFrame(color, intensity, playProgress)` copies into existing uniforms (no allocation)
    - `src/scene/screenLight.ts`: expose read-only `glowColor` (smoothed color before the pulse tint) and `glowIntensity` (smoothed `I`); keep the Edge_Lights unchanged
    - `src/main.ts`: build the halo without the game canvas, drop the `refresh()` call, call `halo.setFrame(lights.glowColor, lights.glowIntensity, rig.playProgress)` each frame
    - Add a unit test that the halo material has no texture uniform and the fragment source has no `texture2D`/`texture(` call
    - _Requirements: 27.1, 27.2, 27.3, 27.4, 27.6, 27.7, 27.8, 27.9_
  - [~] 24.2 Write property test for the two-part glow falloff
    - **Property 14: Two-part glow falloff in [0, 1], finite, zero inside, non-increasing**
    - Replace the Property 12 `haloFalloff` tests in `src/crt/haloMath.test.ts`; generators include points inside/outside the opening, NaN and ±Infinity coordinates, intensities, and Play_Progress values; at least 100 runs
    - **Validates: Requirements 27.2, 27.3, 27.4, 27.5, 27.6, 27.7**
  - [~] 24.3 Change the kill pulse to mostly warm white with a hint of red
    - `src/scene/screenLightMath.ts`: add `PULSE_WHITE_HEX 0xfff1e6`, `PULSE_WHITE_MIX 0.20`, set `PULSE_COLOR_MIX` to 0.08, add `tintTowardTwo` (convex blend, NaN f -> identity, may alias `out`); keep `PULSE_INTENSITY_GAIN 0.15` and `PULSE_DURATION 0.25`
    - `src/scene/screenLight.ts`: convert `#fff1e6` to linear once at load; replace the `tintToward` call with `tintTowardTwo` into the reused scratch color; leave the marquee light, decay, and `playerHit` path unchanged
    - Add a fast-check test in `src/scene/screenLightMath.test.ts`: **Property 16: Two-target pulse tint is a convex blend** (validates Requirement 27.10), at least 100 runs; keep the existing Property 10 test green
    - _Requirements: 27.10, 27.11, 27.12, 27.13_
  - [~] 24.4 Restrain the marquee, the attract title, and the other emissives
    - `src/scene/cabinetParts.ts`: `MARQUEE.emissiveIntensity` 1.9 -> 1.15; add `MARQUEE_GLOW = { blur: 14, alpha: 0.55 }`
    - `src/scene/cabinet.ts`: draw the marquee title with one glow pass (`shadowBlur = MARQUEE_GLOW.blur`, glow color at `MARQUEE_GLOW.alpha`) then one crisp pass with `shadowBlur = 0`
    - `src/game/render2d.ts`: export `TITLE_TOP = "#ffd27a"` and `TITLE_BOTTOM = "#e8500f"`
    - With the new bloom threshold from 24.6, check the EXIT sign (`room.ts` `baseEmissiveIntensity`), coin slots (`COIN_SLOT_EMISSIVE`), lit buttons (`FIRE_LIT_EMISSIVE`, `PULSE_EMISSIVE`), and the game-screen moon (`render2d.ts`) in both views; lower any that blooms into a blob by the smallest step that restores a visible outline, and record the values in the design under "Tuned at checkpoint 24.7"
    - Add unit tests for the constants (`MARQUEE.emissiveIntensity`, `MARQUEE_GLOW`, `TITLE_TOP`, `TITLE_BOTTOM`)
    - _Requirements: 27.14, 27.15, 27.16, 27.21, 27.22_
  - [~] 24.5 Add the soft-knee highlight compression to the CRT shader
    - New pure `src/crt/toneMath.ts`: `KNEE 0.8`, `KNEE_CEILING 1.25`, `softKnee`, `softKneeScale` (non-finite/negative input -> 0)
    - `src/crt/crtMaterial.ts`: just before the existing `clamp(col, 0.0, 8.0)`, clamp `col` to `>= 0`, take the brightest channel `m`, and above the knee scale all channels by `softKnee(m) / m`, using the same constants (interpolated from `toneMath.ts`)
    - Add a fast-check test in `src/crt/toneMath.test.ts`: **Property 15: Soft knee is identity below the knee, monotone, bounded, finite** (validates Requirements 27.17, 27.18), at least 100 runs, generators including negative, NaN, and ±Infinity values
    - _Requirements: 27.17, 27.18_
  - [~] 24.6 Raise the bloom threshold and cap the play-view bloom
    - `src/scene/glowMath.ts`: add `BLOOM_THRESHOLD = 0.9`; set `BLOOM_PLAY` to `{ strength: 0.6, radius: 0.7 }`; keep `BLOOM_ATTRACT` 0.55 / 0.65 and `bloomForProgress` unchanged
    - `src/scene/renderer.ts`: read the threshold from `BLOOM_THRESHOLD` for the UnrealBloomPass and keep it fixed in `setBloomBlend`
    - Update the Property 13 test in `src/scene/glowMath.test.ts` to the new bounds (strength `<= 0.6`, radius `<= 0.7`) and add a unit test that `BLOOM_THRESHOLD === 0.9`
    - _Requirements: 27.19, 27.20_
  - [~] 24.7 Checkpoint - compare the playtest fixes against reference
    - Capture before/after shots (`shots/24-before-*`, `shots/24-after-*`) of the attract view and the close-up play view, including enemies entering at the top and sides
    - Confirm that no sprite, text, or shape appears outside the screen; that the bezel and the dark space around the screen glow softly in the screen color, mainly in the play view; and that the picture is not hazier than before, against `docs/reference/02-play-night1-ghosts.png` and `docs/reference/03-play-night1-bats.png`
    - Confirm that an enemy kill reads as a brief bright, slightly warm flash of the room light (not a red alarm) and that a player hit still gives the strong red flash, glitch, and brownout
    - Confirm that every letter of "GRAVEYARD SHIFT" on the marquee and on the attract screen is readable with a restrained glow, no brighter than `docs/reference/01-attract-row.png` and `docs/reference/04-attract-title.png`, and that the EXIT sign, coin slots, lit buttons, and game-screen moon keep visible outlines
    - Record the final tuned values in the design under "Tuned at checkpoint 24.7"; ensure `npm test` and `npm run build` pass; ask the user if it does not match
    - _Requirements: 27.5, 27.7, 27.13, 27.21, 27.22, 27.23_

## Notes

- Tasks marked with `*` are optional and can be skipped for a faster MVP. Task 17
  (Section 9 atmosphere) and task 18 (touch controls) are optional and must never
  block the core.
- The pure game simulation (tasks 2-6) and its property/unit tests (task 7) are
  completed and verified green (task 8) **before any rendering** begins.
- Each visual task ends with a checkpoint naming the exact reference screenshot(s)
  in `docs/reference/` to compare against.
- Each task references the specific requirement sub-clauses it implements.
- Property tests validate the eight universal correctness properties from the
  design; unit tests validate specific examples (scoring, formation layout,
  screen-color averaging, `fitText`).

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1"] },
    { "id": 1, "tasks": ["2.1"] },
    { "id": 2, "tasks": ["2.2"] },
    { "id": 3, "tasks": ["2.3", "3.1", "3.2"] },
    { "id": 4, "tasks": ["3.3"] },
    { "id": 5, "tasks": ["3.4", "4.1", "4.2", "4.3"] },
    { "id": 6, "tasks": ["4.4", "5.1", "5.2", "5.3", "6.2"] },
    { "id": 7, "tasks": ["6.1"] },
    { "id": 8, "tasks": ["7.1", "7.2", "7.3", "7.4", "7.5", "7.6", "7.7", "7.8", "7.9"] },
    { "id": 9, "tasks": ["8"] },
    { "id": 10, "tasks": ["9.1"] },
    { "id": 11, "tasks": ["9.2"] },
    { "id": 12, "tasks": ["9.3"] },
    { "id": 13, "tasks": ["9.4"] },
    { "id": 14, "tasks": ["10.1"] },
    { "id": 15, "tasks": ["10.2"] },
    { "id": 16, "tasks": ["10.3"] },
    { "id": 17, "tasks": ["11.1"] },
    { "id": 18, "tasks": ["11.2"] },
    { "id": 19, "tasks": ["11.3"] },
    { "id": 20, "tasks": ["12.1"] },
    { "id": 21, "tasks": ["12.2"] },
    { "id": 22, "tasks": ["12.3"] },
    { "id": 23, "tasks": ["13.1"] },
    { "id": 24, "tasks": ["13.2", "13.3"] },
    { "id": 25, "tasks": ["13.4"] },
    { "id": 26, "tasks": ["13.5"] },
    { "id": 27, "tasks": ["14.1", "14.2"] },
    { "id": 28, "tasks": ["14.3"] },
    { "id": 29, "tasks": ["14.4"] },
    { "id": 30, "tasks": ["15.1"] },
    { "id": 31, "tasks": ["15.2"] },
    { "id": 32, "tasks": ["16.1", "16.2", "16.3"] },
    { "id": 33, "tasks": ["16.4"] },
    { "id": 34, "tasks": ["17.1", "17.2", "18.1"] },
    { "id": 35, "tasks": ["19"] },
    { "id": 36, "tasks": ["20.1", "20.4", "21.3", "22.1"] },
    { "id": 37, "tasks": ["20.2", "20.3", "20.5", "21.1", "21.4", "21.5", "21.6", "22.2", "22.3"] },
    { "id": 38, "tasks": ["20.6", "21.2", "21.7", "22.4", "22.5"] },
    { "id": 39, "tasks": ["20.7"] },
    { "id": 40, "tasks": ["21.8"] },
    { "id": 41, "tasks": ["20.8", "21.9", "22.6"] },
    { "id": 42, "tasks": ["23"] },
    { "id": 43, "tasks": ["24.1", "24.5", "24.6"] },
    { "id": 44, "tasks": ["24.2", "24.3", "24.4"] },
    { "id": 45, "tasks": ["24.7"] }
  ]
}
```
