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
  - [x] 24.1 Replace the image halo with a featureless glow
    - `src/crt/haloMath.ts`: add `GLOW_NEAR_WIDTH 0.08`, `GLOW_FAR_WIDTH 0.25`, `GLOW_FAR_WEIGHT 0.15`, `GLOW_ATTRACT_GAIN 0.35`, `GLOW_GAIN`, `GLOW_MAX 4`, `glowFalloff`, `glowViewGain`, `glowLevel` (NaN/Infinity -> 0, clamped); remove `haloFalloff` and `haloSampleUv`
    - `src/crt/screenHalo.ts`: delete the texture uniform, the 40x30 canvas, and `refresh()`; fragment computes `sdRoundRect` + the two-part falloff, returns 0 for `d <= 0` (and NaN), multiplies `uColor * uLevel`, clamps to `[0, GLOW_MAX]`; plane `0.97 x 0.855` at `z = +1.5 mm`, additive, `depthWrite false`, `depthTest` on; `setFrame(color, intensity, playProgress)` copies into existing uniforms (no allocation)
    - `src/scene/screenLight.ts`: expose read-only `glowColor` (smoothed color before the pulse tint) and `glowIntensity` (smoothed `I`); keep the Edge_Lights unchanged
    - `src/main.ts`: build the halo without the game canvas, drop the `refresh()` call, call `halo.setFrame(lights.glowColor, lights.glowIntensity, rig.playProgress)` each frame
    - Add a unit test that the halo material has no texture uniform and the fragment source has no `texture2D`/`texture(` call
    - _Requirements: 27.1, 27.2, 27.3, 27.4, 27.6, 27.7, 27.8, 27.9_
  - [x] 24.2 Write property test for the two-part glow falloff
    - **Property 14: Two-part glow falloff in [0, 1], finite, zero inside, non-increasing**
    - Replace the Property 12 `haloFalloff` tests in `src/crt/haloMath.test.ts`; generators include points inside/outside the opening, NaN and ±Infinity coordinates, intensities, and Play_Progress values; at least 100 runs
    - **Validates: Requirements 27.2, 27.3, 27.4, 27.5, 27.6, 27.7**
  - [x] 24.3 Change the kill pulse to mostly warm white with a hint of red
    - `src/scene/screenLightMath.ts`: add `PULSE_WHITE_HEX 0xfff1e6`, `PULSE_WHITE_MIX 0.20`, set `PULSE_COLOR_MIX` to 0.08, add `tintTowardTwo` (convex blend, NaN f -> identity, may alias `out`); keep `PULSE_INTENSITY_GAIN 0.15` and `PULSE_DURATION 0.25`
    - `src/scene/screenLight.ts`: convert `#fff1e6` to linear once at load; replace the `tintToward` call with `tintTowardTwo` into the reused scratch color; leave the marquee light, decay, and `playerHit` path unchanged
    - Add a fast-check test in `src/scene/screenLightMath.test.ts`: **Property 16: Two-target pulse tint is a convex blend** (validates Requirement 27.10), at least 100 runs; keep the existing Property 10 test green
    - _Requirements: 27.10, 27.11, 27.12, 27.13_
  - [x] 24.4 Restrain the marquee, the attract title, and the other emissives
    - `src/scene/cabinetParts.ts`: `MARQUEE.emissiveIntensity` 1.9 -> 1.15; add `MARQUEE_GLOW = { blur: 14, alpha: 0.55 }`
    - `src/scene/cabinet.ts`: draw the marquee title with one glow pass (`shadowBlur = MARQUEE_GLOW.blur`, glow color at `MARQUEE_GLOW.alpha`) then one crisp pass with `shadowBlur = 0`
    - `src/game/render2d.ts`: export `TITLE_TOP = "#ffd27a"` and `TITLE_BOTTOM = "#e8500f"`
    - With the new bloom threshold from 24.6, check the EXIT sign (`room.ts` `baseEmissiveIntensity`), coin slots (`COIN_SLOT_EMISSIVE`), lit buttons (`FIRE_LIT_EMISSIVE`, `PULSE_EMISSIVE`), and the game-screen moon (`render2d.ts`) in both views; lower any that blooms into a blob by the smallest step that restores a visible outline, and record the values in the design under "Tuned at checkpoint 24.7"
    - Add unit tests for the constants (`MARQUEE.emissiveIntensity`, `MARQUEE_GLOW`, `TITLE_TOP`, `TITLE_BOTTOM`)
    - _Requirements: 27.14, 27.15, 27.16, 27.21, 27.22_
  - [x] 24.5 Add the soft-knee highlight compression to the CRT shader
    - New pure `src/crt/toneMath.ts`: `KNEE 0.8`, `KNEE_CEILING 1.25`, `softKnee`, `softKneeScale` (non-finite/negative input -> 0)
    - `src/crt/crtMaterial.ts`: just before the existing `clamp(col, 0.0, 8.0)`, clamp `col` to `>= 0`, take the brightest channel `m`, and above the knee scale all channels by `softKnee(m) / m`, using the same constants (interpolated from `toneMath.ts`)
    - Add a fast-check test in `src/crt/toneMath.test.ts`: **Property 15: Soft knee is identity below the knee, monotone, bounded, finite** (validates Requirements 27.17, 27.18), at least 100 runs, generators including negative, NaN, and ±Infinity values
    - _Requirements: 27.17, 27.18_
  - [x] 24.6 Raise the bloom threshold and cap the play-view bloom
    - `src/scene/glowMath.ts`: add `BLOOM_THRESHOLD = 0.9`; set `BLOOM_PLAY` to `{ strength: 0.6, radius: 0.7 }`; keep `BLOOM_ATTRACT` 0.55 / 0.65 and `bloomForProgress` unchanged
    - `src/scene/renderer.ts`: read the threshold from `BLOOM_THRESHOLD` for the UnrealBloomPass and keep it fixed in `setBloomBlend`
    - Update the Property 13 test in `src/scene/glowMath.test.ts` to the new bounds (strength `<= 0.6`, radius `<= 0.7`) and add a unit test that `BLOOM_THRESHOLD === 0.9`
    - _Requirements: 27.19, 27.20_
  - [x] 24.7 Checkpoint - compare the playtest fixes against reference
    - Capture before/after shots (`shots/24-before-*`, `shots/24-after-*`) of the attract view and the close-up play view, including enemies entering at the top and sides
    - Confirm that no sprite, text, or shape appears outside the screen; that the bezel and the dark space around the screen glow softly in the screen color, mainly in the play view; and that the picture is not hazier than before, against `docs/reference/02-play-night1-ghosts.png` and `docs/reference/03-play-night1-bats.png`
    - Confirm that an enemy kill reads as a brief bright, slightly warm flash of the room light (not a red alarm) and that a player hit still gives the strong red flash, glitch, and brownout
    - Confirm that every letter of "GRAVEYARD SHIFT" on the marquee and on the attract screen is readable with a restrained glow, no brighter than `docs/reference/01-attract-row.png` and `docs/reference/04-attract-title.png`, and that the EXIT sign, coin slots, lit buttons, and game-screen moon keep visible outlines
    - Record the final tuned values in the design under "Tuned at checkpoint 24.7"; ensure `npm test` and `npm run build` pass; ask the user if it does not match
    - _Requirements: 27.5, 27.7, 27.13, 27.21, 27.22, 27.23_

## Feature brief 2: The Arcade Is Watching (§1–§8)

Tasks 25–36 implement `docs/feature-brief-2.md` §1–§8 (Requirements 28–39) in the
brief's §9 build order, after the §0 playtest fixes (task 24). Ground rules are
binding: subtle beats loud, all "when / how much" logic is pure DOM-free
TypeScript under `src/atmosphere/` (and `src/game/hiscoreTable.ts`) with
fast-check property tests, at most **one** new light total (the Night_Machine
RectAreaLight), no new shadow casters, frame time about unchanged, everything
respects Reduce_Flashing, and all tunables live in `src/atmosphere/config.ts`.
The design-brief §13 pitfalls apply to every new shader and light. Property-test
sub-tasks here are **not** optional (the brief requires them) and are not marked
with `*`. Reference screenshots: `docs/reference/01-attract-row.png`,
`02-play-night1-ghosts.png`, `03-play-night1-bats.png`, `04-attract-title.png`.
New elements not present in those references (tendrils, the figure, the note, the
night machine) must preserve the original look and never outshine it.

- [x] 25. Reduce-flashing setting and atmosphere config
  - [x] 25.1 Create `src/atmosphere/config.ts` with all brief-2 tunables
    - Add the `CREEP`, figure-station, night-window-threshold, tendril-reach,
      joystick-twitch, and `FLASH_CAP` constants; export `reduceFlashCap(opacity, on)`
      and the Reduce_Flashing accessors `getReduceFlashing()` / `setReduceFlashing()`
      persisted under `graveyard-shift.reduceFlashing` through try/catch, defaulting
      on when `prefers-reduced-motion` matches; no DOM or Three.js import in the pure
      portions (the `localStorage`/`matchMedia` access is isolated and guarded)
    - _Requirements: 28.1, 28.2, 28.3, 28.4, 28.5, 28.10_
  - [x] 25.2 Write property test for the flash cap
    - **Property 33: Reduce-flashing caps every flash overlay at 4%**
    - In `src/atmosphere/config.test.ts`; generators include non-finite opacities and both flag values; at least 100 runs
    - **Validates: Requirements 28.6**
  - [x] 25.3 Wire Reduce_Flashing into the renderer, CRT, scene atmosphere, and brownout
    - Read the one shared setting in `renderer.ts`, `crtMaterial.ts`, `scene/atmosphere.ts`, and `main.ts`; cap flash overlays via `reduceFlashCap`, replace brownout strobing with a single 0.5 s dip when on, and limit glitch tearing to gentle static when on
    - _Requirements: 28.6, 28.7, 28.8, 28.10_
  - [x] 25.4 Checkpoint - verify reduce-flashing behavior
    - With the setting on and off, confirm flashes are capped and the brownout is a smooth dip; confirm the look is unchanged from `docs/reference/02-play-night1-ghosts.png` with flashing off; run `npx vitest run` and `npm run build`; ask the user if it does not match

- [x] 26. Title screen ("Begin your shift")
  - [x] 26.1 Build the Title_Screen overlay in `src/title.ts`
    - HTML/CSS overlay over the blurred (~8 px), darkened (~35%) live scene with the drifting wide view; stacked GRAVEYARD / SHIFT spans in Creepster with a `clamp()` size and the `#ffe08a → #ff7a1a → #c2240c` gradient; breathing layered `text-shadow` glow (4 s, 70–100%, widest layer opacity ≤ 0.45); SVG turbulence wobble and 3–5 drips; tagline, controls card, glass-warning line, photosensitivity notice with a Reduce_Flashing toggle, and a pulsing start prompt; a real focusable `<button>`
    - _Requirements: 29.1, 29.2, 29.3, 29.5, 29.10_
  - [x] 26.2 Implement the start transition and reduced-motion handling
    - Keep audio silent until the click/Enter; then start audio with a 2 s drone fade-in, flicker the title out over ~1.2 s, hold 0.4 s black, and glide the camera from a higher/further start to the attract view while the CRT powers on, ending the sim in attract; remove neon dips under Reduce_Flashing (keep breathing); under `prefers-reduced-motion` disable breathing/drips and default Reduce_Flashing on
    - _Requirements: 29.4, 29.6, 29.7, 29.8, 29.9, 29.11_
  - [x] 26.3 Remove the always-visible hint chips
    - Reduce `src/overlay.ts` to a single faint "H · help" bottom-right marker, drop the move/fire/insert-coin/"C camera" chips, and stop calling `overlay.setMode` from `main.ts`; keep the C-key camera toggle in the keyboard input layer
    - _Requirements: 29.12_
  - [x] 26.4 Checkpoint - verify the title screen and entry
    - Confirm the title is crisp and readable (compare glow against `docs/reference/04-attract-title.png`), the blur/darken reads, the click starts sound and glides to the attract framing of `docs/reference/01-attract-row.png`, and only the faint "H · help" marker remains; run `npx vitest run` and `npm run build`; ask the user if it does not match

- [x] 27. Help button and help page
  - [x] 27.1 Add the Help_Button to the hero panel
    - In `cabinetParts.ts` add `HELP_BUTTON = { x: 0.30, z: -0.085, radius: 0.014 }` (right of and slightly behind the 1P start button, inboard of the stripe art — see design conflict 2); in `cabinet.ts` build the glossy amber `#ffb020` button with a black bezel ring and a code-drawn "?" decal, with a printed "HELP" label on the panel art; expose a ref for press/hover/pulse
    - _Requirements: 30.1_
  - [x] 27.2 Add the Help_Controller pause to the pure sim
    - Add `help: boolean` to `GameState` and `toggleHelp: boolean` to `InputCommand`; in `update.ts` toggle on the edge and, while `help` is true, return the state unchanged (advance no time, timers, spawns, or collisions)
    - _Requirements: 30.7, 30.8, 30.9_
  - [x] 27.3 Write property tests for the help pause
    - **Property 25: Help pause freezes the simulation** and **Property 26: Toggling help twice is identity**
    - In `src/game/update.test.ts`; update the existing generators so `help` states are reachable and Properties 1–8 still hold; at least 100 runs each
    - **Validates: Requirements 30.8, 30.9**
  - [x] 27.4 Draw the HOW TO PLAY page and wire input
    - In `render2d.ts` draw the help page (Creepster title, the control/point-table/warning lines of Requirement 30.5) on the 320×240 canvas so it passes through the CRT; in input + `main.ts` raycast the Help_Button on pointer move/click, map the H and Escape keys, press the button 3 mm with a click sound, keep it lit and slowly pulsing while open, and block help on the Title_Screen
    - _Requirements: 30.2, 30.3, 30.4, 30.5, 30.6_
  - [x] 27.5 Checkpoint - verify help
    - Confirm the "?" button sits clear of the joystick, FIRE, 1P, and stripes; that pressing it or H pauses the game and shows the HOW TO PLAY page with scanlines and room glow; and that closing resumes exactly where paused, against `docs/reference/02-play-night1-ghosts.png`; run `npx vitest run` and `npm run build`; ask the user if it does not match

- [x] 28. Creeping darkness — creep value
  - [x] 28.1 Implement `src/atmosphere/creep.ts`
    - `livesMinimum(lives)` and `stepCreep(state, dt, inputs)` per the design pseudocode: base growth (×1.6 in the night window), light and kill recoil, per-lives floor, game-over rise to 1 then attract ease to 0.15, and `displayCreep` smoothing (τ 0.6 s); clamp `dt` and all outputs; read tunables from `config.ts`; no DOM or Three.js import
    - _Requirements: 31.1, 31.2, 31.3, 31.4, 31.5, 31.6, 31.7, 31.8_
  - [x] 28.2 Write property tests for creep
    - **Property 17: Creep stays in [0, 1]**, **Property 18: Creep never drops below the per-lives minimum**, **Property 19: Brighter light never raises the next creep**, **Property 20: Creep update is stable for any dt in (0, 0.05]**, **Property 21: A kill event never increases creep**
    - In `src/atmosphere/creep.test.ts`; generators cover creep states, dt in (0, 0.05], luminance, lives, phase, night flag, kill flag; at least 100 runs each
    - **Validates: Requirements 31.1, 31.3, 31.4, 31.8, 31.9, 31.10**
  - [x] 28.3 Feed creep from the main loop
    - In `main.ts` build `CreepInputs` each frame from the screen sampler's luminance, `state.lives`, `state.phase`, `isNightWindow`, Reduce_Flashing, and the kill events, call `stepCreep`, and expose `creep` / `displayCreep` to the scene atmosphere; reuse one input object (no per-frame garbage)
    - _Requirements: 31.1, 39.2_
  - [x] 28.4 Checkpoint - verify creep timing
    - Confirm (headless, via the exposed value) that creep grows slowly, flinches on a kill, and holds its per-lives floor; confirm no visual change yet; run `npx vitest run` and `npm run build`; ask the user if it does not match

- [x] 29. Wall and floor tendril shader
  - [x] 29.1 Inject the tendril layer with `onBeforeCompile`
    - In a new `src/scene/tendrils.ts`, extend the existing wall and floor `MeshStandardMaterial`s with fbm ridged-vein chunks seeded at the wall ends, behind each dead machine, and the back corners; mask by `reach = displayCreep × maxReach` (≈3.5 m wall, 2.2 m floor); darken albedo toward `#030205`, drop roughness toward 0.25, tint thick strands toward `#1a0306`; drift the domain ~0.02 u/s; pass a `uScreenLight` uniform to reduce the mask in the bright pool; guard every output against NaN; keep the materials receiving screen light, moonlight, and shadows
    - _Requirements: 32.1, 32.2, 32.3, 32.4, 32.5, 32.6, 32.7, 39.3_
  - [x] 29.2 Drive the tendril uniforms from the loop
    - Update `displayCreep`, the drift time, and `uScreenLight` (position + intensity) each frame from the scene atmosphere; reuse vectors/colors (no per-frame garbage)
    - _Requirements: 32.5, 32.6, 39.2_
  - [x] 29.3 Checkpoint - verify wall/floor tendrils
    - Confirm clean walls at 0 creep, faint strands in the far corners after ~60 s in attract, a visible flinch on an explosion, and the bright pool staying clear until 1 life; confirm no NaN black holes and no noise tiling, and that the room is no darker than `docs/reference/01-attract-row.png`; run `npx vitest run` and `npm run build`; ask the user if it does not match

- [x] 30. 3D tendrils near the floor
  - [x] 30.1 Build the 8 tube tendrils in `src/scene/tendrils3d.ts`
    - `TubeGeometry` along hand-shaped `CatmullRomCurve3` paths, radius tapering 0.018 → 0.002 m, rising ≤ 0.15 m off the floor and curling around the dead-machine bases; near-black `MeshPhysicalMaterial`, roughness 0.3, faint clearcoat; `receiveShadow` on, `castShadow` off; grow with `displayCreep` via `setDrawRange`; a ≤ 0.01 m vertex-shader sway; on 1 life, two tubes curl around the hero's front legs
    - _Requirements: 33.1, 33.2, 33.3, 33.4, 33.5, 39.1_
  - [x] 30.2 Drive the 3D tendril draw range from the loop
    - Update each tube's draw range and sway from `displayCreep` and time each frame; no per-frame allocation
    - _Requirements: 33.2, 39.2_
  - [x] 30.3 Checkpoint - verify the 3D tendrils
    - Confirm the tubes grow off the floor with creep, curl toward the hero, and on the last life invade the machine base; confirm they cast no shadows and add no new light, against `docs/reference/02-play-night1-ghosts.png`; run `npx vitest run` and `npm run build`; ask the user if it does not match

- [x] 31. The figure between the machines
  - [x] 31.1 Implement `src/atmosphere/figure.ts`
    - `figureVisibility(power, moonFrac, isNight)` and `stepFigure(...)` per the design: station in {0,1,2} advancing only when a visible appearance ends, reset on game-over end or after 180 s idle; day threshold 0.6, night 0.7; station world positions in `config.ts`; no DOM or Three.js import
    - _Requirements: 34.2, 34.3, 34.4, 34.5, 34.6, 34.9_
  - [x] 31.2 Write property tests for the figure
    - **Property 22: Figure station is always 0, 1, or 2**, **Property 23: Figure station advances only after a visible appearance ends**, **Property 24: Figure is invisible in steady light**
    - In `src/atmosphere/figure.test.ts`; at least 100 runs each
    - **Validates: Requirements 34.3, 34.4, 34.5, 34.9**
  - [x] 31.3 Render the figure billboard in `src/scene/figureSprite.ts`
    - Code-drawn black alpha silhouette (~1.95 m, long arms, small tilted head) on a yaw-only billboard plane drawn after the floor; two ≤ 3 px red eye-glints at station 2 for the last visible frames; drive visibility and station from `figure.ts`; no new light, no shadow caster
    - _Requirements: 34.1, 34.7, 39.1_
  - [x] 31.4 Checkpoint - verify the figure
    - Confirm the figure only shows when the lights fail, steps closer each appearance, resets after game over, and shows eye-glints at station 2; confirm it is absent in steady light and never overlaps a machine, against `docs/reference/01-attract-row.png`; run `npx vitest run` and `npm run build`; ask the user if it does not match

- [x] 32. Night-shift mode
  - [x] 32.1 Implement `src/atmosphere/nightWindow.ts`
    - `isNightWindow(date, hourOverride?)` true exactly for local hour in [0, 5); honor a valid integer `hourOverride`; no DOM or Three.js import
    - _Requirements: 35.1, 35.2_
  - [x] 32.2 Write property + edge tests for the night window
    - **Property 27: Night window is exactly [00:00, 05:00)**
    - In `src/atmosphere/nightWindow.test.ts`; property over all hours plus explicit edges 23:59 false, 00:00 true, 04:59 true, 05:00 false; at least 100 runs
    - **Validates: Requirements 35.1, 38.1**
  - [x] 32.3 Wake the Night_Machine in `src/scene/nightMachine.ts`
    - Drive the dead KRAKEN glass with rolling 160×120 static at ~20 fps through its existing CRT material (vertical roll, black dropouts, a ghost face every 15–30 s), a ~20% unstable marquee flicker, and **the one new** cool blue-white RectAreaLight at its screen (no shadows) spilling onto the hero's right panel and floor; surge the static on a player hit; only active in the night window
    - _Requirements: 35.3, 35.4, 35.5, 39.1_
  - [x] 32.4 Add the night banner, creep/figure boosts, and attract line
    - In `render2d.ts` draw "YOUR SHIFT" / "HAS BEGUN" (Creepster, `#ff3b2a`, auto-fit 280 px, 3 s fade-in + glitch + low tone) before NIGHT 1 only on a night-window game's first wave, and a blinking "THEY ARE AWAKE" under "INSERT COIN" in attract; feed `isNightWindow` into creep (×1.6) and the figure (threshold 0.7)
    - _Requirements: 35.6, 35.7, 35.8_
  - [x] 32.5 Checkpoint - verify night-shift mode
    - With `?hour=3`, confirm the KRAKEN machine shows rolling static lit by one new light, the YOUR SHIFT banner and THEY ARE AWAKE line appear, and creep/figure are worse; confirm exactly one new light was added and the hero screen stays readable, against `docs/reference/03-play-night1-bats.png`; run `npx vitest run` and `npm run build`; ask the user if it does not match

- [x] 33. High-score note and initials entry
  - [x] 33.1 Implement `src/game/hiscoreTable.ts`
    - `qualifies`, `insertScore` (push, sort descending, slice to 3, normalize initials to 3 allowed chars), `migrateFromLegacy` (seed the top entry from the old single value), and the pure `reduceInitials` reducer; persist the table under `graveyard-shift.hiscores` through try/catch; no DOM import beyond the guarded storage
    - _Requirements: 36.1, 36.2, 36.3, 36.4_
  - [x] 33.2 Write property tests for the high-score table
    - **Property 28: table stays sorted descending**, **Property 29: table holds at most 3 entries**, **Property 30: a qualifying score is placed at its correct position**, **Property 31: a non-qualifying score leaves the table unchanged**, **Property 32: initials are always exactly 3 characters from the allowed set**
    - In `src/game/hiscoreTable.test.ts`; at least 100 runs each
    - **Validates: Requirements 36.1, 36.2, 36.3, 36.9**
  - [x] 33.3 Add the initials phase to the pure sim
    - Add the `initials` phase and `initials: InitialsState | null` to `GameState`, enter it on a qualifying game-over score, bind up/down/W/S/A/D to cycle, left/right to move, fire to confirm, and 25 s idle to auto-confirm — active only in that phase; write the confirmed entry via `insertScore`
    - _Requirements: 36.8, 36.9, 36.10_
  - [x] 33.4 Build the HiScore_Note in `src/scene/hiscoreNote.ts`
    - Code-built crumpled paper plane (16×12, curl, lifted corner, 6–10° tilt) taped to the bezel's upper-right corner with two yellowed tape planes, not covering the screen, visible in both views; `#e9e2cf` paper, ruled lines, code-drawn stains, roughness 0.9; handwriting-font entries (Permanent Marker) with per-character jitter, one scribbled-out entry with a faint "HELP"; redraw with a left-to-right stroke reveal (~1 s) and a scratchy pen sound on confirm; HUD "HI" reads `hiTable[0].score`
    - _Requirements: 36.5, 36.6, 36.7, 36.10, 36.11_
  - [x] 33.5 Checkpoint - verify the note and initials entry
    - Confirm the note is readable and taped without covering the screen in both views, that a qualifying score enters initials and the handwritten reveal animates in, and that the HUD HI matches the top entry, against `docs/reference/01-attract-row.png` and `docs/reference/02-play-night1-ghosts.png`; run `npx vitest run` and `npm run build`; ask the user if it does not match

- [x] 34. Small touches — joystick twitch and positional audio
  - [x] 34.1 Implement the joystick-twitch scheduler
    - Pure draws (from `config.ts` bounds) consumed by `scene/atmosphere.ts`: twitch one random dead joystick every 30–60 s by 0.12–0.28 rad for 0.15–0.35 s with a small spring-back overshoot; ~15% repeat immediately; twice as frequent in the night window; play a faint plastic click at that machine's position
    - _Requirements: 37.1, 37.2, 37.3_
  - [x] 34.2 Write property test for the twitch scheduler bounds
    - **Property 34: Joystick-twitch schedule stays within its configured bounds**
    - In the scheduler's `.test.ts`; generators over seeds and the night flag; at least 100 runs
    - **Validates: Requirements 37.1, 37.2**
  - [x] 34.3 Implement positional audio in `src/audio/positional.ts`
    - Route game sounds through an HRTF `PannerNode` at the hero speaker `(0, 1.6, 0.05)` with the `AudioListener` on the camera; add a `ConvolverNode` reverb from a generated 2.8 s decaying low-passed impulse, wet ≈ 0.35 (wide) blending to ≈ 0.15 (play) with camera position; play creaks, clicks, and night static from their own positions, keep the drone non-positional, and play the figure breath close and slightly left
    - _Requirements: 37.4, 37.5, 37.6, 37.7, 34.8_
  - [x] 34.4 Checkpoint - verify the small touches
    - Confirm joystick twitches fire within bounds with a positioned click, and that sound is centered/close in play and quieter/off-axis in the wide view with audible reverb blend; run `npx vitest run` and `npm run build`; ask the user if it does not match

- [x] 35. Demo parameters and README
  - [x] 35.1 Implement `src/demoParams.ts`
    - `parseDemoParams(search)`: `hour` integer [0,23], `creep` finite clamped to [0,1], `figure` 0|1|2, `skipTitle` from "1"; ignore absent/invalid values; wire `?hour` into the night window, `?creep` into the creep seed, `?figure` into the figure station, and `?skipTitle` into the title screen
    - _Requirements: 38.1, 38.2, 38.3, 38.4, 38.5_
  - [x] 35.2 Write unit tests for demo-param parsing
    - Assert defaults for absent/invalid input, the creep clamp to [0,1], the station set {0,1,2}, and a valid-hour parse; at least 100 runs for the numeric clamp property
    - _Requirements: 38.1, 38.2, 38.3, 38.4, 38.5_
  - [x] 35.3 Document the demo params in the README
    - Add a "Recording / demo tips" section listing `?hour`, `?creep`, `?figure`, and `?skipTitle`
    - _Requirements: 38.6_
  - [x] 35.4 Checkpoint - verify demo params
    - Confirm each parameter forces its state and invalid values are ignored; run `npx vitest run` and `npm run build`; ask the user if it does not match

- [x] 36. Final checkpoint - feature brief 2 §1–§8 green and within budget
  - Ensure all unit and property tests pass (`npx vitest run`) and the static build succeeds (`npm run build`)
  - Confirm exactly one new light was added across tasks 25–35 (the Night_Machine RectAreaLight), no new shadow casters, no per-frame garbage in the new update paths, and no NaN black holes or noise tiling
  - Confirm every letter of "GRAVEYARD SHIFT" and the on-screen game stay readable and no brighter or hazier than `docs/reference/01-attract-row.png`, `02-play-night1-ghosts.png`, `03-play-night1-bats.png`, and `04-attract-title.png`
  - _Requirements: 39.1, 39.2, 39.3, 39.4_

## Polish brief 3: owner playtest fixes (§1–§10)

Tasks 37–46 implement `docs/polish-brief-3.md` §1–§10 (Requirements 40–55) in
the brief's order, one top-level task per section; task 47 is the final
checkpoint. This brief overrides the earlier briefs where they conflict (see
design "Polish brief 3", conflicts 1–20). "Remove" means remove the code, the
text, and any style or texture used only by it. Test sub-tasks are **not**
optional. Every section ends with a checkpoint that runs `npx vitest run` and
`npm run build`, checks the named view in the dev server (`npm run dev`, run by
the user or via `scripts/screenshot.mjs`), and commits the section
(brief §11). The reference images still show the 1P button and the bezel
slogan, which are now intentionally gone.

- [x] 37. Title screen (brief §1)
  - [x] 37.1 Add the pure title-motion module
    - Create `src/atmosphere/titleMotion.ts` with `planSway`, `planDripSpots`, and `nextDripCycle` per the design §1; add the sway and drip bounds to `TITLE` in `src/atmosphere/config.ts`; clamp non-finite or out-of-range random draws; no DOM or Three.js import
    - _Requirements: 40.2, 40.3, 42.1, 42.2, 42.3, 42.4, 42.5, 42.6_
  - [x] 37.2 Write property tests for the title-motion plans
    - **Property 36: Title sway plan stays within its bounds** and **Property 37: Drip spots and drip cycles stay within their bounds**
    - In `src/atmosphere/titleMotion.test.ts`; generators include NaN and out-of-range draws and letter counts 1–20; at least 100 runs each; add one seeded example that the fall rate over 1000 cycles is within 0.35–0.45
    - **Validates: Requirements 40.2, 40.3, 42.1, 42.2, 42.3, 42.4, 42.5, 42.6**
  - [x] 37.3 Remove the linger letter from the neon flicker
    - In `src/atmosphere/titleNeon.ts` drop `lingerLetter`, `lingerSeconds`, and `letterLevel`; delete `TITLE.linger*` from `config.ts`; in `title.ts` delete the `setLetter` path so only the whole-title level changes
    - _Requirements: 41.1, 41.2, 41.3_
  - [x] 37.4 Update the neon-flicker property test
    - **Property 35: Title neon-flicker schedule stays within its configured bounds** (revised: no linger letter, one shared level)
    - In `src/atmosphere/titleNeon.test.ts`; remove the linger assertions and the linger example; at least 100 runs
    - **Validates: Requirements 29.4, 41.1, 41.2**
  - [x] 37.5 Replace the wobble and drips in `src/title.ts` and `src/title.css`
    - Delete the animated `feTurbulence` code; wrap each letter in a `.gs-ts-sway` span with `will-change: transform` and CSS custom properties from `planSway`; keep a static filter only on the inner fill span, and only if it costs no frames at the checkpoint
    - Build Drip_Spots from `planDripSpots`; run each spot's cycle with `element.animate` on `transform` and `opacity` only, drawing the next cycle from `nextDripCycle` on `finished`; darker gradient, static glow no brighter than the letters; skip sway and drips under `prefers-reduced-motion`
    - _Requirements: 40.1, 40.2, 40.3, 40.4, 40.5, 40.6, 42.1, 42.2, 42.3, 42.4, 42.5, 42.6, 42.7, 42.8, 42.9_
  - [x] 37.6 Remove the old title elements and add the Start_Button
    - Delete the glass-warning line, the photosensitivity notice, the Reduce_Flashing toggle and its handler, the "or press Enter · Sound on 🎧" line, the document-level start click, and their CSS (`.gs-ts-warn`, `.gs-ts-notice`, `.gs-ts-toggle`, `.gs-ts-sub`)
    - Make the start control a `<button>` labeled BEGIN YOUR SHIFT in Creepster at `clamp(34px, 3.4vw, 44px)` with gradient text, a restrained `::after` glow, a thin dark-red frame, a dark translucent background, a hover glow rise and per-letter shiver (no shiver under reduced motion), and a `:focus-visible` ring; only its click or Enter starts the transition
    - Set the Controls_Card to the four lines of Requirement 45 with key caps
    - _Requirements: 43.1, 43.2, 43.3, 43.4, 43.5, 44.1, 44.2, 44.3, 44.4, 44.5, 44.6, 44.7, 45.1_
  - [x] 37.7 Write unit tests for the title DOM
    - In `src/title.test.ts` (jsdom environment): the removed lines and toggle are absent; the card has exactly the four lines; a click outside the Start_Button does not start; a click on it or Enter starts; under reduced motion no drips are built; no filter attribute is written after build
    - _Requirements: 40.1, 42.9, 43.1, 43.2, 43.3, 43.4, 44.5, 44.6, 45.1_
  - [x] 37.8 Checkpoint - title screen at 60 fps
    - Run `npx vitest run` and `npm run build`; in the dev server confirm in the Chrome performance panel that the title animates at 60 fps with no long frames, the sway is as subtle as before or subtler, all letters flicker together, there is always dripping somewhere and never in sync, and the button hover and focus ring read well; compare the glow and scale against `docs/reference/04-attract-title.png`; commit the section; ask the user if it does not match

- [x] 38. On-screen chrome (brief §2)
  - [x] 38.1 Delete `src/overlay.ts` and its wiring
    - Remove `createOverlay` and the marker callback from `main.ts`, the `.gs-label` and `.gs-help-hint` styles from `index.html`, and any `data-ui` handling used only by them
    - _Requirements: 46.1, 46.2_
  - [x] 38.2 Write a unit test that no HTML text shows during gameplay
    - After the Title_Screen is dismissed (or with `?skipTitle=1` semantics), assert that no element other than the canvas holds visible text
    - _Requirements: 46.2_
  - [x] 38.3 Checkpoint - no HTML chrome
    - Run `npx vitest run` and `npm run build`; confirm in both camera views that no top-left label or bottom-right hint shows, against `docs/reference/01-attract-row.png` and `docs/reference/02-play-night1-ghosts.png`; commit the section; ask the user if it does not match

- [x] 39. Control panel layout and bezel (brief §3)
  - [x] 39.1 Update the panel constants and clearance helpers
    - In `src/scene/cabinetParts.ts` set `HELP_BUTTON` to `(0.25, −0.055)`, `PANEL_FIRE_ONLY.fireX` to 0.035, add `PANEL_STRIPES` with the fire-only `heroShiftU`, `stripeXAt`, and `panelClearances`; make `pulseOrderFor("fire-only")` return `["green"]`
    - _Requirements: 47.2, 47.3, 47.4, 47.5, 47.6, 47.8, 47.9_
  - [x] 39.2 Write unit tests for the panel layout
    - In `src/scene/cabinetParts.test.ts`: the constants, `helpLabelToStripe ≥ 0.01`, `minPairGap ≥ 0.005`, the 3–4 cm FIRE and stripe shift, dead-cabinet stripes unchanged, and `pulseOrderFor` for both layouts
    - _Requirements: 47.2, 47.3, 47.4, 47.5, 47.6, 47.9_
  - [x] 39.3 Rebuild the hero panel in `src/scene/cabinet.ts`
    - Stop building the hero 1P button and ring (make `buttons.start` optional), drop the "1P" text from the fire-only panel art, draw the stripes with the shift, and place FIRE, MOVE, FIRE label, the Help_Button, and the HELP label from the new constants; dead cabinets unchanged
    - _Requirements: 47.1, 47.2, 47.3, 47.4, 47.5, 47.9_
  - [x] 39.4 Remove the bezel slogan
    - Delete the slogan branch of the bezel painter (keep the orange and purple frame lines), update the `SCREEN.offsetY` comment, the design pseudocode note, and the `docs/reference/README.md` line to record the removal
    - _Requirements: 48.1, 48.2, 48.3_
  - [x] 39.5 Write a unit test that the slogan is gone
    - Scan the non-test sources under `src/` and the README for "ONE COIN", "THREE LIVES", and "NO ESCAPE"
    - _Requirements: 48.1, 48.3_
  - [x] 39.6 Checkpoint - panel from both camera views
    - Run `npx vitest run` and `npm run build`; screenshot the panel in the Play_View and the Wide_View and confirm nothing overlaps or touches, the HELP label has at least 1 cm of panel before the nearest stripe, and the bezel shows only its frame lines; compare against `docs/reference/02-play-night1-ghosts.png`, `docs/reference/03-play-night1-bats.png`, and `docs/reference/01-attract-row.png`; commit the section; ask the user if it does not match

- [x] 40. Clicking the joystick and FIRE button (brief §4)
  - [x] 40.1 Add the pure deterrent counter and the wiggle curve
    - Create `src/input/deterrent.ts` (`DETERRENT`, `createDeterrent`, `registerClick` per the design pseudocode); add `STICK_WIGGLE` and `stickWiggle` to `src/scene/cabinetParts.ts`
    - _Requirements: 49.3, 49.6, 49.8_
  - [x] 40.2 Write property tests for the deterrent and the wiggle
    - **Property 39: The deterrent signals on the third click within 8 seconds** (model-based against a list reference) and **Property 38: Joystick wiggle is bounded and settles**
    - In `src/input/deterrent.test.ts` and `src/scene/cabinetParts.test.ts`; generators cover gaps around 8 s, help-open flags, and non-finite times; at least 100 runs each
    - **Validates: Requirements 49.3, 49.6, 49.8**
  - [x] 40.3 Add the Help_Warning to the pure sim
    - Add `helpWarning` to `GameState` and `openHelpWarning` to `InputCommand`; add `openHelpWithWarning` to `src/game/help.ts`; clear the warning whenever help closes; check `openHelpWarning` before `helpRequested` in `update.ts`
    - _Requirements: 49.7, 49.9_
  - [x] 40.4 Write property tests for the warning
    - **Property 40: Help with warning opens the pause and closes cleanly**; update the Property 25 and 26 generators to respect `helpWarning ⇒ help`
    - In `src/game/update.test.ts`; at least 100 runs
    - **Validates: Requirements 49.7, 49.9**
  - [x] 40.5 Wire the control clicks, press, wiggle, and buzz
    - In `main.ts` raycast pointer clicks against the hero joystick (ball, shaft, base) and FIRE cap and ring; on a hit press FIRE for 0.12 s or add `stickWiggle` to the tilt, call a new synthesized `audio.denied()` (`DENIED` in `src/audio/sfxSpec.ts`), feed `registerClick`, and set `openHelpWarning` on a signal; write nothing to move or fire; pointer cursor over the controls in the Play_View
    - _Requirements: 49.1, 49.2, 49.3, 49.4, 49.5, 49.7, 49.10_
  - [x] 40.6 Write unit tests for the denied sound spec
    - In `src/audio/sfxSpec.test.ts` assert the `DENIED` duration is at most 0.25 s, the frequencies are low, and the gain is finite
    - _Requirements: 49.4_
  - [x] 40.7 Checkpoint - deterrent
    - Run `npx vitest run` and `npm run build`; in the Play_View click the joystick and FIRE: each click presses or wiggles and buzzes without moving or firing, and the third click within 8 s opens How to Play with "PLAY WITH YOUR KEYBOARD!" (the warning row is drawn in task 41); commit the section; ask the user if it does not match

- [x] 41. How to Play screen (brief §5)
  - [x] 41.1 Rewrite the help page layout
    - In `src/game/helpPage.ts` set the 10 px cell, 296 px width, 37 px title; replace the rows with the controls, point table, diving, flash, and return groups of Requirement 50.1; remove the two old lines; add `helpLayout({ warning, reduceFlashing })` with the centered block and `splitToFit`
    - _Requirements: 50.1, 50.2, 50.3, 50.5, 50.6, 50.7_
  - [x] 41.2 Write unit tests for the help layout
    - In `src/game/helpPage.test.ts`, for all four `{ warning, reduceFlashing }` combinations: rows and order, removed lines absent, every row ≤ 296 px, top and bottom margins equal within 1 px and ≥ 14 px, equal gaps, no overlaps, warning above the title
    - _Requirements: 50.1, 50.2, 50.5, 50.6, 50.7_
  - [x] 41.3 Draw the page and the F key
    - In `render2d.ts` draw from `helpLayout`, scale the glyph masks by `HELP_CELL / 8`, blink the warning from the render clock; pass `reduceFlashing` and the render clock in the draw options; add `KeyF` → `toggleFlash` in `keymap.ts` and toggle and save the setting in `main.ts`
    - _Requirements: 50.3, 50.4, 50.7, 50.8_
  - [x] 41.4 Write unit tests for the F key
    - In `src/input/keyboard.test.ts` assert `KeyF` latches `toggleFlash` once per fresh press; in `src/atmosphere/config.test.ts` assert toggling persists through a mock storage and survives a throwing storage
    - _Requirements: 50.4_
  - [x] 41.5 Checkpoint - How to Play centered and readable
    - Run `npx vitest run` and `npm run build`; open help with ? and with three control clicks; confirm through the CRT that the block is centered, readable at 10 px, F flips ON/OFF, and the warning blinks above the title while paused; compare the CRT look against `docs/reference/02-play-night1-ghosts.png`; commit the section; ask the user if it does not match

- [x] 42. Click outside the machine to step back (brief §6)
  - [x] 42.1 Add the pure click decision
    - Create `src/input/clickDecision.ts` with `ClickContext`, `decideClick`, and `cursorFor` per the design table
    - _Requirements: 49.1, 51.1, 51.2, 51.3, 51.4, 51.5, 51.7, 51.8, 54.3_
  - [x] 42.2 Write property tests for the click decision
    - **Property 41: Click decisions follow the decision table**
    - In `src/input/clickDecision.test.ts`; generators over views, all phases, hit flags respecting the implications, controls, replay readiness, and the title flag; at least 100 runs
    - **Validates: Requirements 49.1, 49.10, 51.1, 51.2, 51.3, 51.4, 51.5, 51.7, 54.3**
  - [x] 42.3 Route clicks through the decision
    - In `mouse.ts` stop latching a coin on mouse and pen pointerdown and record the click and hover positions instead (touch keeps tap-to-coin); in `main.ts` build `heroPickMeshes` without the Screen_Halo and helpers, raycast once per frame at most with reused objects, apply each action, set the cursor from `cursorFor`, and keep the C toggle outside Initials_Entry
    - _Requirements: 51.1, 51.2, 51.3, 51.4, 51.5, 51.6, 51.7_
  - [x] 42.4 Update the pointer unit tests
    - In the input tests assert that a mouse pointerdown no longer latches a coin, that a touch tap still does, and that the click position is recorded once per press
    - _Requirements: 51.3, 51.4_
  - [x] 42.5 Checkpoint - step back and return
    - Run `npx vitest run` and `npm run build`; during a game click the room to step back (the game keeps running), click the machine to return, click the screen (nothing), and in attract click the machine (coin) and the room (nothing); confirm the pointer cursor over the machine in the Wide_View, against `docs/reference/01-attract-row.png`; commit the section; ask the user if it does not match

- [x] 43. Typing initials (brief §7)
  - [x] 43.1 Add the typing reducer and the wider character set
    - In `src/game/hiscoreTable.ts` set `ALLOWED_INITIALS` to A–Z, 0–9, space, "?"; add `reduceInitialsKey` per the design; delete `reduceInitials` and its callers
    - _Requirements: 52.1, 52.2, 52.3, 52.4, 52.5, 52.6, 52.7, 52.8_
  - [x] 43.2 Write property tests for the initials reducer
    - **Property 42: Initials always spell 3 allowed characters**, **Property 43: Enter submits only on slot 3**, **Property 44: Typing a character sets the slot and advances**, **Property 45: Backspace never moves the cursor below slot 1**
    - In `src/game/hiscoreTable.test.ts`; generators over malformed states and key-code sequences including unknown codes; at least 100 runs each; update Property 32 for the new set
    - **Validates: Requirements 52.1, 52.2, 52.3, 52.5, 52.6, 52.7, 52.8**
  - [x] 43.3 Produce initials key codes and mask game controls
    - In `src/input/keymap.ts` append the codes of the design to `initialsKeys` (at most 8 per frame), remove the five old initials edges from `InputCommand`, add Backspace to the prevented keys, and add `maskForPhase`; in `update.ts` apply `initialsKeys` in order during Initials_Entry and keep the 25 s idle submit; in `touch.ts` make the long press append `"\n"`; in `main.ts` apply `maskForPhase` before the camera, help, flash, and coin handling
    - _Requirements: 52.1, 52.3, 52.4, 52.5, 52.6, 52.7, 52.8, 52.9, 52.10, 52.11_
  - [x] 43.4 Write property and unit tests for the input side
    - **Property 46: Typed keys never act as game controls during initials**
    - In `src/input/keyboard.test.ts`; plus units for the key-code mapping, order preservation, the 8-code cap, and the touch long press; at least 100 runs for the property
    - **Validates: Requirements 52.9**
  - [x] 43.5 Checkpoint - initials entry
    - Run `npx vitest run` and `npm run build`; reach a high score (lower the table with `?resetScores=1` after task 46 or seed it in the console) and type letters and digits, Backspace, Space, arrows, and Enter; confirm Enter submits only on slot 3 and that A, D, C, H, and F type instead of acting; commit the section; ask the user if it does not match

- [x] 44. Ambient hum follows the camera (brief §8)
  - [x] 44.1 Add the pure view mix
    - Add `AMBIENT_VIEW` and `ambientViewMix` to `src/audio/ambientSpec.ts`
    - _Requirements: 53.2, 53.3, 53.5_
  - [x] 44.2 Write property tests for the view mix
    - **Property 49: Ambient view mix is bounded, monotone, and smooth**
    - In `src/audio/ambientSpec.test.ts`; generators include NaN and ±Infinity; at least 100 runs
    - **Validates: Requirements 53.2, 53.3, 53.4, 53.5**
  - [x] 44.3 Route the ambient bus through the view gain and reverb send
    - In `src/audio/ambient.ts` add `viewGain` after the fade-in gain and `viewSend` into the reverb input exposed by `src/audio/positional.ts`; add `ambient.setView(playProgress)` called once per frame from `main.ts`, ramping with `setTargetAtTime` only when a value moves by more than 1e-4
    - _Requirements: 53.1, 53.4, 53.6_
  - [x] 44.4 Write a unit test for the ambient graph
    - With a mock `AudioContext`, assert the drone and wind route through `viewGain`, the send connects to the reverb input, the fade-in gain is separate, and `setView` schedules no ramp for an unchanged value
    - _Requirements: 53.1, 53.6_
  - [x] 44.5 Checkpoint - hum blend by ear
    - Run `npx vitest run` and `npm run build`; toggle between the views and confirm the hum drops to about 55–60% with a bit more reverb in the Wide_View and blends smoothly during the glide; commit the section; ask the user if it does not match

- [x] 45. Quick replay after game over (brief §9)
  - [x] 45.1 Add the pure replay logic
    - Create `src/game/replay.ts` (`REPLAY`, `gameOverAge`, `replayReady`, `stepGameOver`); set `GAME_OVER_TIME` to `REPLAY.timeout`; use `stepGameOver` in `update.ts`; reset `gameOverT` to the timeout after initials submit
    - _Requirements: 54.1, 54.2, 54.4, 54.8, 54.10_
  - [x] 45.2 Write property tests for quick replay
    - **Property 47: Quick replay waits out the lockout** and **Property 48: Game over returns to attract after 8 seconds without input**
    - In `src/game/replay.test.ts`; generators over game-over states, dt in (0, 0.05], and edge timings around 1 s and 8 s, including held fire with no edge; check that Properties 1–8 in `update.test.ts` still pass; at least 100 runs each
    - **Validates: Requirements 54.1, 54.2, 54.8, 54.10**
  - [x] 45.3 Wire the replay into the scene, creep, and figure
    - In `render2d.ts` draw the blinking "PRESS SPACE TO PLAY AGAIN" under the score while `replayReady`; in `main.ts` treat any exit from `gameOver` other than to `initials` as the end of the game over, call `rig.setView("attract")` only on `gameOver → attract`, and `rig.setView("play")` on the coin event; in `src/atmosphere/creep.ts` enter the ease when leaving the rise for any phase except `initials` and let the ease finish in every phase except `gameOver`
    - _Requirements: 54.3, 54.4, 54.5, 54.6, 54.7, 54.9_
  - [x] 45.4 Write unit tests for the replay wiring
    - In `src/atmosphere/creep.test.ts` assert `gameOver → coinInserted` enters the ease and reaches 0.15, and keep Properties 17–21 green; in `src/game/render2d.test.ts` assert the prompt is drawn only after the lockout
    - _Requirements: 54.7, 54.9_
  - [x] 45.5 Checkpoint - quick replay
    - Run `npx vitest run` and `npm run build`; lose a game, hold Space through GAME OVER (no restart), then press Space after the prompt appears: coin sound, slot flash, the camera stays in the Play_View, and NIGHT 1 (with `?hour=3`, YOUR SHIFT / HAS BEGUN first); confirm that 8 s without input returns to attract and that a click on the machine also restarts; compare the game-over screen against `docs/reference/02-play-night1-ghosts.png`; commit the section; ask the user if it does not match

- [x] 46. Local high scores with new defaults (brief §10)
  - [x] 46.1 Set the new defaults and the reset path
    - In `src/game/hiscoreTable.ts` set `DEFAULT_TABLE` to VLR 49450, ??? 16700, MOM 5150; in `src/game/hiscore.ts` set `DEFAULT_HISCORE` from the table and add `resetHiTable`; add `resetScores` to `parseDemoParams` in `src/atmosphere/demoParams.ts`; call `resetHiTable` before `loadHiTable` in `main.ts` when set
    - _Requirements: 55.1, 55.2, 55.3, 55.5, 55.6, 55.7, 55.9_
  - [x] 46.2 Write property tests for the reset and the parameter
    - **Property 50: Resetting scores always restores the default table**
    - In `src/game/hiscore.test.ts` and `src/atmosphere/demoParams.test.ts`; generators over prior storage contents (valid, garbage, legacy, throwing) and arbitrary `resetScores` strings; at least 100 runs
    - **Validates: Requirements 55.2, 55.6, 55.7, 55.9**
  - [x] 46.3 Update the existing high-score tests for the new defaults
    - Update the unit and property tests in `src/game/hiscoreTable.test.ts` and `src/game/hiscore.test.ts` that assume 12340 / 8200 or the old defaults, including the legacy migration test
    - _Requirements: 55.2, 55.3, 55.9_
  - [x] 46.4 Add the network audit test
    - Create `src/noNetwork.test.ts` that reads every non-test `.ts` file under `src/` with `node:fs` and fails on `fetch(`, `XMLHttpRequest`, `sendBeacon`, `WebSocket`, or `EventSource`; remove any match it finds
    - _Requirements: 55.4_
  - [x] 46.5 Update the README
    - Add `?resetScores=1` to "Recording / demo tips"; update the title-screen paragraph (BEGIN YOUR SHIFT button, Reduce flashing on the How to Play screen via F), the initials controls rows, the click-to-step-back control, and the game-over replay
    - _Requirements: 55.8, 43.2, 50.4, 51.1, 52.1, 54.2_
  - [x] 46.6 Checkpoint - high scores
    - Run `npx vitest run` and `npm run build`; with `?resetScores=1` confirm the note on the machine and the HUD HI show 49450 / 16700 / MOM 5150 in both views, and that the network panel shows no score requests; compare the note against `docs/reference/01-attract-row.png`; commit the section; ask the user if it does not match

- [x] 47. Final checkpoint - polish brief 3 complete
  - Ensure all unit and property tests pass (`npx vitest run`) and the static build succeeds (`npm run build`)
  - Re-check the title screen at 60 fps, the control panel from both camera views, the How to Play screen centered and readable, and the quick replay, against `docs/reference/01-attract-row.png`, `02-play-night1-ghosts.png`, `03-play-night1-bats.png`, and `04-attract-title.png`
  - Confirm no new lights, shadow casters, or per-frame allocations were added; add a "Polish brief 3 — final status" section to the design listing what changed, the test results, and anything that could not be verified (for example 60 fps on a real mid-range laptop and audio by ear)
  - _Requirements: 40.5, 46.2, 47.7, 50.5, 54.2, 55.4_

- [x] 48. Owner feedback after polish brief 3 (Requirement 56)
  - [x] 48.1 Add the slow-drip pure logic
    - In `src/atmosphere/config.ts` set the new `TITLE` drip constants from design "Owner feedback after polish brief 3" (grow 8–16 s, hold 1–3 s, retract 4–8 s, rest 3–8 s, first delay up to 10 s with 3 spots within 1 s, fall 1.5–2.5 s at chance 0.4, 1–3 spots at least 10 % apart, tuck 0.04–0.1 em, fallback top 0.6 em, bulb ratios, 32 ink columns)
    - In `src/atmosphere/titleMotion.ts` add `InkProfile`, `topEm` on `DripSpot`, the `profiles` argument to `planDripSpots` (ink-column placement, tuck, and `null` fallback), `planFirstDelays`, and the new `nextDripCycle` bounds; keep the module free of DOM and Three.js imports
    - _Requirements: 56.3, 56.4, 56.5, 56.6, 56.7, 56.8, 56.9, 56.10, 56.11_
  - [x] 48.2 Write the property test for slow drip cycles
    - **Property 51: Slow drip cycles stay within their bounds**
    - In `src/atmosphere/titleMotion.test.ts`; replace the cycle-bound part of the Property 37 test; random sources include NaN and out-of-range draws; at least 100 runs; in `src/atmosphere/config.test.ts` assert the new constants and that `dripBulbWidthRatio` is in [1.2, 1.6] and `dripBulbAspect` in [1.6, 2.4]
    - **Validates: Requirements 56.2, 56.3, 56.4, 56.5, 56.6, 56.7**
  - [x] 48.3 Find and fix the dark top-left of the "Y"
    - First confirm the cause with a headless probe screenshot (`scripts/screenshot.mjs`) that outlines `.gs-ts-fill` and crops the Y; if the box cuts the Y's ink, apply the padded paint box with em-pinned gradient stops from the design to `.gs-ts-fill` in `src/title.css`; otherwise check, in order, a drip or neighbouring sway box over the Y, the glow layer's stacking, and the title padding clip, and fix the cause found
    - Record the confirmed cause in a comment beside the fix; check by pixel probe that the Y's top-left matches the brightness of the same gradient row on other letters
    - _Requirements: 56.15_
  - [x] 48.4 Rebuild the title drips and declutter the title screen
    - In `src/title.ts` measure each glyph's Ink_Profile once after fonts load on one reusable offscreen 2D canvas (try/catch, `null` on failure), build drips after that with `planDripSpots(…, profiles)`, set each drip's `--top` from `topEm` and place it before `.gs-ts-fill`, start first cycles with `planFirstDelays`, and animate the stream and the renamed `.gs-ts-bulb` on `transform` and `opacity` only (bulb rides the tip with `translateY`, accelerating fall, slow retract)
    - In `src/title.css` style the thin, mildly tapered stream and the teardrop `.gs-ts-bulb` per the design; delete `.gs-ts-bead` and `.gs-ts-tagline`
    - Delete the tagline element in `src/title.ts` and the tagline mention in `src/atmosphere/titleNeon.ts`; set the Controls_Card rows to "← → / A D: Move", "Space: Fire", "C: Camera" with key caps
    - _Requirements: 56.1, 56.2, 56.8, 56.9, 56.10, 56.11, 56.12, 56.13, 56.14_
  - [x] 48.5 Write the property test for the first-drip stagger
    - **Property 52: First drips are staggered and some start at once**
    - In `src/atmosphere/titleMotion.test.ts`; spot counts in [0, 40] and arbitrary random sources; at least 100 runs
    - **Validates: Requirements 56.8**
  - [x] 48.6 Write the property test for ink-based drip placement
    - **Property 53: Drip spots sit on ink and are tucked under the letter**
    - In `src/atmosphere/titleMotion.test.ts`; generators over letter counts, `null` profiles, profiles with no inked column, and sparse profiles (for example only a narrow centre stem like a Y); keep the `round(0.8 n)` letter-count check from Property 37; at least 100 runs
    - **Validates: Requirements 56.9, 56.10, 56.11**
  - [x] 48.7 Write unit tests for the title screen changes
    - In `src/title.test.ts`: no `.gs-ts-tagline` element and no tagline text; exactly the three Controls_Card rows with key caps; each `.gs-ts-drip` holds a stream and a bulb and comes before `.gs-ts-fill`; with `element.animate` stubbed, every keyframe uses only `offset`, `transform`, `opacity`, and `easing`; the ink measurer runs once per letter; under jsdom the fallback top is 0.6 em
    - Extend `src/noSlogan.test.ts` (or add a sibling audit test) so no non-test source under `src/` contains the tagline or "THEY ARE AWAKE" (split the phrases so the test never matches itself)
    - _Requirements: 56.1, 56.11, 56.12, 56.13, 56.14, 56.20_
  - [x] 48.8 Declutter the CRT Attract_Screen
    - In `src/game/render2d.ts` `drawAttractScreen` delete the HI line, the `attractHiText` memo, and the "THEY ARE AWAKE" block; add `ATTRACT_SHIFT_Y = 4` and move every remaining element down by it (44, 82, 112, point table `y0` 134, 186, 208) with fonts unchanged; delete `ATTRACT_AWAKE` from `src/atmosphere/config.ts` and its import; leave the HUD "HI" during play and the HiScore_Note unchanged
    - _Requirements: 56.16, 56.17, 56.18, 56.19_
  - [x] 48.9 Write the property test for the Attract_Screen text
    - **Property 54: The Attract_Screen draws no HI line and no THEY ARE AWAKE line**
    - In `src/game/render2d.test.ts` with a recording 2D context after the fonts promise resolves; generators over attract states with any `time`, any HiScore_Table, and `nightWindow` true or false; at least 100 runs
    - **Validates: Requirements 56.16, 56.17**
  - [x] 48.10 Write unit tests for the Attract_Screen layout
    - In `src/game/render2d.test.ts` assert the y values and fonts of the remaining attract texts and the point table top row match the design table, and that the playing phase still draws the HUD "HI" from the HiScore_Table
    - _Requirements: 56.18, 56.19_
  - [x] 48.11 Checkpoint - owner feedback visual check
    - Run `npx tsc --noEmit`, `npx vitest run`, and `npm run build`; take headless screenshots of the title screen over about 30 s and confirm slow oozing drips with teardrop bulbs only slightly wider than the stream, no visible cut-off drip tops, some drip moving in every frame, an evenly lit "Y", no tagline, and the three-line card; confirm all title animations run on `transform` or `opacity`
    - Screenshot the CRT Attract_Screen with and without `?hour=3`: no HI line, no "THEY ARE AWAKE", content about 4 px lower and still inside the screen; compare against `docs/reference/04-attract-title.png`; confirm the HUD HI in play; add a short "Owner feedback — final status" note to the design; commit; ask the user if anything does not match
    - _Requirements: 56.12, 56.15, 56.16, 56.17, 56.18_

## Deployment and judging readiness

- [x] 49. Deployment and judging readiness (Requirement 57)
  - [x] 49.1 Split three into a vendor chunk and tidy the repository
    - In `vite.config.ts` export `vendorChunk(id)` (`"three"` for ids containing `/node_modules/three/`, else `undefined`), wire it as `build.rollupOptions.output.manualChunks`, and set `build.chunkSizeWarningLimit: 900` with a comment that it exists only for the `three` chunk; keep `base: "./"`
    - Add `.env` and `.env.*` to `.gitignore`; confirm no pattern matches `.kiro/`
    - _Requirements: 57.1, 57.2, 57.3, 57.5, 57.6_
  - [x] 49.2 Add the pure fallback rule
    - Create `src/scene/fallbackRule.ts` with `FallbackKind`, the threshold constants, and `shouldShowFallback({ webgl, width, height, coarsePointer })` per the design pseudocode; no DOM or Three.js imports
    - _Requirements: 57.11, 57.12_
  - [x] 49.3 Write the property test for the fallback rule
    - **Property 55: The fallback rule matches its thresholds**
    - In `src/scene/fallbackRule.test.ts`; generators include `NaN`, `±Infinity`, 0, and negatives; at least 100 runs; add the four example cases from the design
    - **Validates: Requirements 57.11, 57.12**
  - [x] 49.4 Build the Fallback_Screen and wire it into start-up
    - Create `src/scene/fallback.ts` `showFallback(host, kind, onPlayAnyway?)` with the Creepster title, Press Start 2P line, Space Grotesk detail, CSS-only dark arcade backdrop, and a "Play anyway" button only for `"small"`
    - Make `showWebGLUnavailable` in `src/scene/renderer.ts` delegate to `showFallback(host, "webgl")`; in `src/main.ts` compute the kind once before `startScene()` and, for `"small"`, start the scene and loop only after "Play anyway"
    - _Requirements: 57.13, 57.14, 57.15_
  - [x] 49.5 Write unit tests for the Fallback_Screen
    - In `src/scene/fallback.test.ts` (jsdom): both kinds show the title and desktop-and-keyboard message; the button exists only for `"small"`; one click calls `onPlayAnyway` once
    - _Requirements: 57.13, 57.14, 57.15_
  - [x] 49.6 Add the favicon, meta tags, and Open Graph image
    - Create an original `public/favicon.svg` (glowing ghost); add the Page_Head tags from the design table to `index.html` with `/favicon.svg` and `/og-image.png`
    - Capture `public/og-image.png` of the wide attract row (`npm run shot -- --size 1200x630 --url "/?creep=0.3" --skipTitle --wait 5000`, then compress) and confirm it is 1200×630
    - _Requirements: 57.7, 57.8, 57.9, 57.10_
  - [x] 49.7 Rewrite the README
    - Rewrite `README.md` with the sections and order from the design, including the screenshots, the six features, the deploy note on absolute `og:image`, every Demo_Param under "Recording / demo tips", and "How Kiro was used" (mention `.kiro/hooks/` only if it exists)
    - _Requirements: 57.16, 57.17, 57.18, 57.19_
  - [x] 49.8 Write the deployment audit tests
    - In `src/deploy.test.ts` with `?raw` imports: `index.html` has every Page_Head tag and the 1200/630 image size; `.gitignore` ignores `.env` and `.env.*` and has no `.kiro` pattern; `README.md` has the required headings in order and names the six features and the three briefs; `vendorChunk` maps three core and addon ids to `"three"` and `src/` ids to `undefined`
    - _Requirements: 57.2, 57.5, 57.6, 57.7, 57.8, 57.16, 57.17, 57.18, 57.19_
  - [x] 49.9 Checkpoint - clean-clone and judging check
    - In a fresh clone run `npm ci`, `npx tsc --noEmit`, `npx vitest run`, `npm run build` (no chunk-size warning; entry chunk under 500 kB), and `npm audit --omit=dev` (no high or critical)
    - Run `npm run shot -- --preview --skipTitle --wait 2500 --out shots/preview` and check `dist/index.html` uses `./` URLs for the favicon and `og-image.png`; check the Fallback_Screen at 390×844 and the game after "Play anyway"
    - Confirm `git ls-files .kiro` lists the specs and steering, grep tracked files for key and token patterns, add a short "Deployment — final status" note to the design, commit, and ask the user if questions arise
    - _Requirements: 57.1, 57.3, 57.4, 57.5, 57.6, 57.10, 57.14_

## Vercel hosting

- [x] 50. Vercel hosting at https://playgraveyardshift.vercel.app/ (Requirement 58)
  - [x] 50.1 Point the page head at the Site_URL and add `vercel.json`
    - In `index.html` set `og:image` and `twitter:image` to `https://playgraveyardshift.vercel.app/og-image.png`; add `<meta property="og:url" content="https://playgraveyardshift.vercel.app/">` and `<link rel="canonical" href="https://playgraveyardshift.vercel.app/">`; leave the favicon relative
    - Create `vercel.json` at the Repository root as in the design (framework `vite`, `npm ci`, `npm run build`, `dist`, immutable one-year Cache-Control for `/assets/(.*)`)
    - _Requirements: 58.1, 58.2, 58.4, 58.5_
  - [x] 50.2 Update the README for Vercel
    - Set the live demo link to `https://playgraveyardshift.vercel.app/`
    - Rewrite Deploying: import GitHub `vlww/Graveyard-Shift` on vercel.com as project `playgraveyardshift`, settings come from `vercel.json`, auto-deploys on push to `main`; remove the "replace `og:image`" placeholder instructions
    - _Requirements: 58.6, 58.7_
  - [x] 50.3 Update the deployment audit tests
    - In `src/deploy.test.ts`: replace the relative image assertions with the absolute `og:image`/`twitter:image`; assert `og:url` and the canonical link equal the Site_URL; import `vercel.json?raw`, parse it, and check framework, install, build, output directory, and the `/assets/` Cache-Control header; assert the README links the Site_URL and has no replace-`og:image` text
    - _Requirements: 58.1, 58.2, 58.4, 58.5, 58.6, 58.7_
  - [x] 50.4 Checkpoint - Vercel build check
    - Run `npx tsc --noEmit`, `npx vitest run`, and `npm run build`; confirm `dist/index.html` still has the absolute `og:image`, `twitter:image`, `og:url`, and canonical URLs; ensure all tests pass, ask the user if questions arise
    - _Requirements: 58.3_

## More space under the title

- [x] 51. More space under the title (Requirement 59)
  - [x] 51.1 Widen the gap between the title and the Controls_Card
    - First record the Baseline_Gap at 1280x800 with `npm run shot -- --size 1280x800 --wait 2500 --eval "<js>" --shot` (Controls_Card top minus the lower of the SHIFT ink bottom and the lowest `.gs-ts-drip` bottom at full reach) and keep the screenshot
    - In `src/title.css` change `.gs-ts-title` `padding-bottom` from 0.1em to 0.32em (keep the top and side padding), and add `margin-top: clamp(24px, 6vh, 64px)` to `.gs-ts-col`; no other rule, script, or config changes
    - _Requirements: 59.1, 59.3_
  - [x]* 51.2 Add a stylesheet test for the gap
    - In `src/title.test.ts` read `./title.css?raw`; assert the `.gs-ts-col` rule has a `margin-top` `clamp()` whose middle term uses `vh`, and the `.gs-ts-title` bottom padding is at least 0.32em
    - _Requirements: 59.1_
  - [x] 51.3 Checkpoint - Title gap and fit check
    - With the same `--eval` measurement as 51.1, confirm the Title_Gap is at least 1.8× that, no drip zone overlaps the Controls_Card, and `document.querySelector('.gs-ts').scrollHeight <= clientHeight` at both `--size 1280x800` and `--size 390x844`; compare a new `--shot` at 1280x800 with the 51.1 baseline screenshot to confirm only the spacing changed
    - Run `npx tsc --noEmit` and `npx vitest run`; ensure all tests pass, ask the user if questions arise
    - _Requirements: 59.1, 59.2, 59.3_

## Smaller title gap

- [x] 52. Reduce the title gap (Requirement 59.4)
  - [x] 52.1 Shrink the gap between the title and the Controls_Card
    - In `src/title.css` lower the `.gs-ts-col` `margin-top` clamp (keep a `vh` middle term); if needed also lower `.gs-ts-title` `padding-bottom` from 0.32em (not below 0.1em); no other rule, script, or config changes
    - Measure with the task 51 `--eval` at `--size 1280x800` and tune until the Title_Gap is 85–95 px
    - _Requirements: 59.1, 59.3, 59.4_
  - [x]* 52.2 Update the stylesheet test for the gap
    - In `src/title.test.ts` keep the `margin-top` `clamp()` / `vh` assertion and change the `.gs-ts-title` bottom-padding assertion to match the value chosen in 52.1
    - _Requirements: 59.4_
  - [x] 52.3 Checkpoint - Title gap and fit check
    - With the task 51 `--eval`, confirm the Title_Gap is 85–95 px at 1280x800, no fully grown drip overlaps the Controls_Card, and `document.querySelector('.gs-ts').scrollHeight <= clientHeight` at both `--size 1280x800` and `--size 390x844`; compare a `--shot` with task 51's to confirm only the spacing changed
    - Run `npx tsc --noEmit` and `npx vitest run`; ensure all tests pass, ask the user if questions arise
    - _Requirements: 59.1, 59.2, 59.3, 59.4_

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
    { "id": 45, "tasks": ["24.7"] },
    { "id": 46, "tasks": ["25.1"] },
    { "id": 47, "tasks": ["25.2", "25.3"] },
    { "id": 48, "tasks": ["25.4"] },
    { "id": 49, "tasks": ["26.1"] },
    { "id": 50, "tasks": ["26.2"] },
    { "id": 51, "tasks": ["26.3"] },
    { "id": 52, "tasks": ["26.4"] },
    { "id": 53, "tasks": ["27.1", "27.2"] },
    { "id": 54, "tasks": ["27.3", "27.4"] },
    { "id": 55, "tasks": ["27.5"] },
    { "id": 56, "tasks": ["28.1"] },
    { "id": 57, "tasks": ["28.2", "28.3"] },
    { "id": 58, "tasks": ["28.4"] },
    { "id": 59, "tasks": ["29.1"] },
    { "id": 60, "tasks": ["29.2"] },
    { "id": 61, "tasks": ["29.3"] },
    { "id": 62, "tasks": ["30.1"] },
    { "id": 63, "tasks": ["30.2"] },
    { "id": 64, "tasks": ["30.3"] },
    { "id": 65, "tasks": ["31.1"] },
    { "id": 66, "tasks": ["31.2", "31.3"] },
    { "id": 67, "tasks": ["31.4"] },
    { "id": 68, "tasks": ["32.1"] },
    { "id": 69, "tasks": ["32.2", "32.3", "32.4"] },
    { "id": 70, "tasks": ["32.5"] },
    { "id": 71, "tasks": ["33.1"] },
    { "id": 72, "tasks": ["33.2", "33.3", "33.4"] },
    { "id": 73, "tasks": ["33.5"] },
    { "id": 74, "tasks": ["34.1"] },
    { "id": 75, "tasks": ["34.2", "34.3"] },
    { "id": 76, "tasks": ["34.4"] },
    { "id": 77, "tasks": ["35.1"] },
    { "id": 78, "tasks": ["35.2", "35.3"] },
    { "id": 79, "tasks": ["35.4"] },
    { "id": 80, "tasks": ["36"] },
    { "id": 81, "tasks": ["37.1"] },
    { "id": 82, "tasks": ["37.2", "37.3"] },
    { "id": 83, "tasks": ["37.4", "37.5"] },
    { "id": 84, "tasks": ["37.6"] },
    { "id": 85, "tasks": ["37.7"] },
    { "id": 86, "tasks": ["37.8"] },
    { "id": 87, "tasks": ["38.1"] },
    { "id": 88, "tasks": ["38.2"] },
    { "id": 89, "tasks": ["38.3"] },
    { "id": 90, "tasks": ["39.1"] },
    { "id": 91, "tasks": ["39.2", "39.3"] },
    { "id": 92, "tasks": ["39.4"] },
    { "id": 93, "tasks": ["39.5"] },
    { "id": 94, "tasks": ["39.6"] },
    { "id": 95, "tasks": ["40.1", "40.3"] },
    { "id": 96, "tasks": ["40.2", "40.4"] },
    { "id": 97, "tasks": ["40.5"] },
    { "id": 98, "tasks": ["40.6"] },
    { "id": 99, "tasks": ["40.7"] },
    { "id": 100, "tasks": ["41.1"] },
    { "id": 101, "tasks": ["41.2", "41.3"] },
    { "id": 102, "tasks": ["41.4"] },
    { "id": 103, "tasks": ["41.5"] },
    { "id": 104, "tasks": ["42.1"] },
    { "id": 105, "tasks": ["42.2", "42.3"] },
    { "id": 106, "tasks": ["42.4"] },
    { "id": 107, "tasks": ["42.5"] },
    { "id": 108, "tasks": ["43.1"] },
    { "id": 109, "tasks": ["43.2", "43.3"] },
    { "id": 110, "tasks": ["43.4"] },
    { "id": 111, "tasks": ["43.5"] },
    { "id": 112, "tasks": ["44.1"] },
    { "id": 113, "tasks": ["44.2", "44.3"] },
    { "id": 114, "tasks": ["44.4"] },
    { "id": 115, "tasks": ["44.5"] },
    { "id": 116, "tasks": ["45.1"] },
    { "id": 117, "tasks": ["45.2", "45.3"] },
    { "id": 118, "tasks": ["45.4"] },
    { "id": 119, "tasks": ["45.5"] },
    { "id": 120, "tasks": ["46.1"] },
    { "id": 121, "tasks": ["46.2", "46.4", "46.5"] },
    { "id": 122, "tasks": ["46.3"] },
    { "id": 123, "tasks": ["46.6"] },
    { "id": 124, "tasks": ["47"] },
    { "id": 125, "tasks": ["48.1"] },
    { "id": 126, "tasks": ["48.2", "48.3"] },
    { "id": 127, "tasks": ["48.4", "48.5", "48.8"] },
    { "id": 128, "tasks": ["48.6", "48.7", "48.9"] },
    { "id": 129, "tasks": ["48.10"] },
    { "id": 130, "tasks": ["48.11"] },
    { "id": 131, "tasks": ["49.1", "49.2"] },
    { "id": 132, "tasks": ["49.3", "49.4"] },
    { "id": 133, "tasks": ["49.5", "49.6"] },
    { "id": 134, "tasks": ["49.7"] },
    { "id": 135, "tasks": ["49.8"] },
    { "id": 136, "tasks": ["49.9"] },
    { "id": 137, "tasks": ["50.1", "50.2"] },
    { "id": 138, "tasks": ["50.3"] },
    { "id": 139, "tasks": ["50.4"] },
    { "id": 140, "tasks": ["51.1"] },
    { "id": 141, "tasks": ["51.2"] },
    { "id": 142, "tasks": ["51.3"] },
    { "id": 143, "tasks": ["52.1"] },
    { "id": 144, "tasks": ["52.2"] },
    { "id": 145, "tasks": ["52.3"] }
  ]
}
```
