# Requirements Document

## Introduction

Graveyard Shift is a browser game for the Kiroween 2026 Costume Contest. The
player views a hyper-realistic 3D arcade cabinet — the last working machine in a
dark, abandoned arcade at 3 a.m. — and plays a retro 2D arcade shooter rendered
on its CRT screen. The visual atmosphere is the product: the CRT's glow is the
primary light source in the room, and spooky effects (a ghost reflection in the
glass, power brownouts on damage) are wired into gameplay rather than layered on
as decoration.

These requirements are derived from the approved design document
(`.kiro/specs/graveyard-shift/design.md`) and the authoritative design brief
(`docs/design-brief.md`, 14 sections). Every numeric value is a target default
drawn from that brief. The requirements are grouped into **core** requirements
(Requirements 1–18), which must work first and must not be blocked by polish,
**deferred/optional** requirements (Requirements 19–20), which are isolated
behind interfaces and must not block the core, and **correctness property**
requirements (Requirement 21), which map the eight property-based tests to
testable statements.

**Post-v1 user-requested changes (Requirements 24–26).** After v1 (tasks 1–19)
was completed, the user, who is also the author of the design brief, requested
three changes: a toned-down enemy kill flash (Requirement 24), more visible
screen glow in the play view (Requirement 25), and a simplified hero control
panel (Requirement 26). These requirements come directly from the user and
**override the brief where they conflict** (brief §4 three-button panel,
§12 light list, and the reference screenshots' three buttons). The superseded
criteria are kept and annotated with a pointer to the new requirement.

## Glossary

- **Build_System**: The Vite-based build and dev toolchain that produces the
  static site and runs the dev server.
- **Game_Core**: The pure TypeScript simulation under `src/game/` (state,
  `step`, collisions, scoring, waves, sprites) with no DOM or Three.js imports.
- **Renderer_2D**: The `src/game/render2d` module that draws `GameState` onto
  the 320×240 canvas consumed as the CRT texture.
- **Scene**: The Three.js world under `src/scene/` (room, cabinets, camera,
  lights).
- **Crt_Shader**: The `src/crt/crtMaterial` ShaderMaterial applied to the screen
  mesh.
- **Screen_Sampler**: The `src/crt/screenColor` module that averages the drawn
  game image into an 8×6 color and luminance sample.
- **Screen_Lights**: The `src/scene/screenLight` module that drives the
  RectAreaLight, SpotLight, and marquee light from the screen sample.
- **Audio_Engine**: The `src/audio` module that synthesizes all sound via Web
  Audio (no recorded assets).
- **Input_Source**: The `src/input` module that translates device input into an
  `InputCommand`.
- **Camera_Rig**: The `src/scene/camera` module managing the perspective camera
  and attract/play views.
- **Atmosphere_Controller**: The deferred `src/scene/atmosphere` module that adds
  section-9 atmospheric effects without blocking the core.
- **InputCommand**: The per-frame command record `{ moveLeft, moveRight, fire,
  insertCoin, toggleCamera }`.
- **GameState**: The simulation state record advanced by `step`.
- **Brownout**: The 0.7 s power flicker between 15% and 100% triggered when the
  player is hit.
- **Danger**: A value in `[0, 1]` that rises when a diving enemy is near the
  player and drives the ghost-in-the-glass reflection.
- **Wave**: A single "NIGHT n" round of enemies; `n` is the wave number.
- **Room_Pulse**: A short red tint and intensity boost of the screen-driven
  room lights, triggered by enemy `kill` and `skullHit` events and decaying to
  zero over 0.25 s.
- **Pulse_Factor**: The Room_Pulse strength in `[0, 1]`; 1 at the trigger and 0
  from 0.25 s after the latest trigger.
- **Edge_Lights**: Two small shadowless PointLights just inside the left and
  right screen edges, 5 cm forward along the screen normal, driven by the
  screen color and intensity.
- **Screen_Halo**: An additive plane in the bezel group, larger than the screen
  opening, that glows around the opening edge. Originally (Requirement 25) it
  bled a blurred copy of the game image; since Requirement 27 it is a
  featureless glow in the smoothed screen color that never samples the game
  image.
- **Halo_Falloff**: The Screen_Halo weight in `[0, 1]` as a function of
  distance outside the rounded-rect screen opening. Since Requirement 27 it is
  the Glow_Falloff.
- **Glow_Falloff**: The two-part Screen_Halo weight of Requirement 27: 0 inside
  the opening, 1 at the opening edge, a near falloff reaching 0 at about
  0.08 m past the edge plus a much fainter far falloff reaching 0 at about
  0.25 m.
- **Glow_View_Gain**: A Screen_Halo multiplier in `[0, 1]` derived from
  Play_Progress, so the glow is visible mainly in the play view.
- **Soft_Knee**: A highlight compression applied in the Crt_Shader to the
  brightest channel of each pixel: identity up to the knee (about 0.8), then a
  smooth monotone roll-off bounded by a ceiling (about 1.25).
- **Warm_White**: The color `#fff1e6`, the main tint target of the Room_Pulse
  since Requirement 27.
- **Play_Progress**: A value in `[0, 1]` exposed by the Camera_Rig; 0 at the
  attract view, 1 at the play view, continuous during the glide.
- **Panel_Layout**: The control-panel layout option of the cabinet builder:
  `"fire-only"` (hero) or `"three-button"` (dead cabinets).

## Requirements

### Requirement 1: Tech stack and build output

**User Story:** As a maintainer, I want the project built on the agreed
toolchain and emitted as a static site, so that it stays deployable to GitHub
Pages or Vercel with no server runtime.

#### Acceptance Criteria

1. THE Build_System SHALL use Vite for the development server and the production
   build.
2. THE Build_System SHALL use TypeScript as the implementation language with no
   UI framework and no CSS framework.
3. THE Build_System SHALL declare the `three` dependency as the exact pinned
   version string `0.187.0` without a `^` or `~` range prefix.
4. THE Build_System SHALL produce a static production build that runs without a
   server runtime.
5. THE Build_System SHALL use Vitest with fast-check as the test runner for unit
   and property-based tests.

### Requirement 2: Pure game layer and project structure

**User Story:** As a maintainer, I want the game logic kept pure and the tests
placed beside their source, so that the simulation stays deterministic and
property-testable.

#### Acceptance Criteria

1. THE Game_Core SHALL contain no import of the DOM and no import of Three.js.
2. THE Game_Core SHALL compute results solely from its inputs and its internal
   deterministic PRNG state so that a given `(GameState, InputCommand, dt)`
   always yields the same result.
3. WHERE the Game_Core requires a side effect, THE Game_Core SHALL surface the
   side effect as data in the returned `events` array for the rendering and
   audio layers to consume.
4. THE Scene, THE Crt_Shader, and THE Audio_Engine SHALL read GameState without
   being imported by the Game_Core.
5. THE Build_System SHALL place each test file beside the source file it tests
   using the `<name>.test.ts` naming convention.

### Requirement 3: Fonts loaded before canvas text

**User Story:** As a player, I want all screen and cabinet text drawn in the
intended fonts, so that no canvas bakes in a fallback typeface.

#### Acceptance Criteria

1. WHEN the application draws any canvas text or texture, THE Renderer_2D SHALL
   have awaited `document.fonts.load` for each required font face beforehand.
2. IF a font face does not resolve within 3 seconds, THEN THE Renderer_2D SHALL
   proceed using the best-available face after the 3-second timeout.
3. WHEN the fonts resolve after a timeout fallback, THE Renderer_2D SHALL redraw
   the affected canvas text.

### Requirement 4: Renderer and post-processing pipeline

**User Story:** As a player, I want the scene rendered with the cinematic
post-processing stack, so that the CRT glow and dark room read as intended.

#### Acceptance Criteria

1. THE Scene SHALL configure the WebGLRenderer with pixel ratio capped at 1.75,
   ACES Filmic tone mapping, exposure 1.15, and PCF soft shadows.
2. THE Scene SHALL render through an EffectComposer on a HalfFloat render target
   with 4× MSAA in the order RenderPass, UnrealBloomPass, OutputPass, custom film
   pass.
3. THE Scene SHALL configure UnrealBloomPass with strength 0.55, radius 0.65, and
   threshold 0.82.
   > **Modified by Requirement 25.9 (user-approved, post-v1):** these are the
   > attract-view values; the play view blends to strength 0.7, radius 0.8.
   > **Superseded in part by Requirement 27.19–27.20 (playtest fixes):** the
   > threshold is 0.9, and the play-view bloom is capped at strength 0.6,
   > radius 0.7.
4. THE Scene SHALL configure the film pass with grain ±0.035 and a vignette that
   darkens the edges to about 45%.
5. THE Scene SHALL set the background color to `#020104` and FogExp2 to color
   `#040309` with density 0.15.
6. THE Scene SHALL call `RectAreaLightUniformsLib.init()` at startup.

### Requirement 5: WebGL fallback and loading cover

**User Story:** As a player, I want a readable message when rendering cannot
start, so that I never face a blank page.

#### Acceptance Criteria

1. IF a WebGL rendering context is unavailable, THEN THE Scene SHALL display a
   readable message instead of a blank page.
2. WHILE the first frames have not yet rendered, THE Scene SHALL display a
   "WARMING UP THE TUBE..." cover in the Press Start 2P font.
3. WHEN the first frames have rendered, THE Scene SHALL fade out the loading
   cover.

### Requirement 6: The abandoned arcade room

**User Story:** As a player, I want a convincing dark arcade room, so that the
CRT glow is the dominant light source.

#### Acceptance Criteria

1. THE Scene SHALL build a 30×30 floor plane with a 4×4 checker texture in
   `#4a4452` and `#2a2630` that receives shadows.
2. THE Scene SHALL keep the floor albedo at or above sRGB `#20` so that screen
   light and moonlight remain visible.
3. THE Scene SHALL build a back wall plane at `z = -1.25` with a dark plaster
   gradient from `#221d2a` to `#2e2736` and a baseboard.
4. THE Scene SHALL place an emissive red EXIT sign box at `(-3.4, 2.45, -1.2)`
   with a red point light of intensity 1.2 and range 3.
5. THE Scene SHALL add a moonlight SpotLight of color `#8096dc`, intensity 140,
   distance 16, angle 0.42, penumbra 0.35, and decay 1.4 at `(-4.2, 4.6, 3.2)`
   aimed at `(0.7, 0, -0.2)`, projecting a 2×3 window-pane cookie and casting
   shadows with a 2048 map and bias `-0.0004`.
6. THE Scene SHALL add a HemisphereLight of colors `#1d1934` and `#050308` at
   intensity 0.3.
7. THE Scene SHALL place a soft radial-gradient contact-shadow decal of size
   1.25×1.35 on the floor under each machine.

### Requirement 7: The hero cabinet built from code

**User Story:** As a player, I want the hero arcade machine modeled from code
with original art, so that no third-party model or asset is used.

#### Acceptance Criteria

1. THE Scene SHALL build the hero cabinet geometry from code without loading an
   external model.
2. THE Scene SHALL extrude the side panels from the profile points
   `(-0.40,0) (-0.40,1.86) (0.23,1.86) (0.23,1.62) (0.09,1.585) (0.205,1.115)
   (0.37,1.015) (0.37,0.955) (0.205,0.895) (0.205,0)` at 3 cm thickness with inner
   faces at `x = ±0.31` and orange T-molding edges `#ff6a1a` at roughness 0.32.
3. THE Scene SHALL build the marquee as a 0.60×0.206 plane at `y = 1.74`,
   `z = 0.2315` showing the title "GRAVEYARD SHIFT" in Creepster auto-sized to
   fit the width, with an emissive map at intensity 1.9.
   > **Superseded by Requirement 27.14–27.15 (playtest fixes):** the emissive
   > intensity is 1.15 and the baked canvas glow is reduced.
4. THE Scene SHALL build the bezel group at `(0, 1.35, 0.1475)` rotated
   `-0.2393` rad about X, with a 0.62×0.484 glossy black bezel containing a
   0.47×0.355 rounded-rect hole of corner radius 0.02, and a 0.47×0.355 screen
   plane of 40×30 segments bulged forward up to 1.8 cm sitting 4 cm behind the
   bezel.
5. THE Scene SHALL build the control panel group at `(0, 1.065, 0.2875)` rotated
   `+0.545` rad about X, containing a joystick that tilts `±0.38` rad with input
   and three buttons in purple `#8a3cff`, green `#2bff9a`, and orange `#ff7a1a`.
   > **Modified by Requirement 26 (user-approved, post-v1):** the hero panel now
   > has only the joystick, one larger green FIRE button, and the 1P start
   > button. Dead cabinets keep the three-button layout.
6. WHILE the player is firing, THE Scene SHALL press the green fire button down
   4 mm and light it.
7. WHILE the game is in attract, THE Scene SHALL pulse the three control-panel
   buttons in sequence.
   > **Modified by Requirement 26.4:** on the hero the attract pulse cycles the
   > remaining buttons (green FIRE, then 1P).
8. THE Scene SHALL build a coin door as a dark brushed-metal 0.20×0.24 box at
   `y = 0.62` with two glowing red "25c" coin slots and a red point light.

### Requirement 8: Dead cabinets

**User Story:** As a player, I want four dead cabinets flanking the hero
machine, so that the arcade feels like a real abandoned room.

#### Acceptance Criteria

1. THE Scene SHALL build four unpowered cabinets with the same builder at
   `x = ±0.95` and `x = ±1.9`, each slightly yawed and offset in `z`.
2. THE Scene SHALL give the dead cabinets unlit marquees reading "NEBULA 9",
   "KRAKEN", "ORBITAL", and "DUNGEON" in muted colors with dark glossy glass
   screens.

### Requirement 9: Screen-driven lighting

**User Story:** As a player, I want the room lit by the game image on the CRT, so
that the screen is the primary light source and the room reacts to play.

#### Acceptance Criteria

1. WHEN a frame is rendered, THE Screen_Sampler SHALL draw the 320×240 game
   canvas into an 8×6 buffer, convert the pixels to linear space, and average
   them.
2. THE Screen_Sampler SHALL compute the light color as the linear average
   divided by its largest channel, guarding against divide-by-zero.
3. THE Screen_Lights SHALL compute light strength as
   `I = (0.35 + luminance × 5.5) × power × bootLight`.
4. THE Screen_Lights SHALL drive a RectAreaLight the size of the screen, 3 cm in
   front of it, facing along the screen normal, at intensity `14 × I`.
5. THE Screen_Lights SHALL drive a SpotLight from the screen with angle 0.6,
   penumbra 0.7, decay 2, distance 7, intensity `30 × I`, aimed 2 m out along the
   screen normal and 1.6 m down, casting shadows with a 1024 map.
6. THE Screen_Lights SHALL orient the RectAreaLight and SpotLight with `lookAt`
   along the world-space screen normal rather than an assumed axis.
7. THE Screen_Lights SHALL smooth the light color and intensity toward their
   targets at rate `dt × 10`.
8. THE Screen_Lights SHALL drive a warm `#ff9a50` marquee RectAreaLight of size
   0.6×0.2 at intensity 3 aimed down at `(0, 1.0, 1.2)`.
9. WHEN an enemy is destroyed, THE Renderer_2D SHALL add a brief warm flash to
   the game image so the room pulses.
   > **Superseded by Requirement 24 (user-approved, post-v1):** the warm
   > overlay is capped at 8% opacity, and the room pulse now comes from an
   > explicit red tint of the screen-driven lights (Room_Pulse), not from the
   > sampled game image.

### Requirement 10: CRT shader stages

**User Story:** As a player, I want the game image rendered through a CRT shader,
so that the screen looks like a real tube.

#### Acceptance Criteria

1. THE Crt_Shader SHALL apply, in order, barrel distortion, horizontal glitch
   tearing in 70 bands, chromatic aberration with a 4-tap phosphor bleed at 0.45,
   240 scanlines with an RGB aperture mask at 35%, vignette with flicker and a
   rolling band and static, a power-on reveal, output scaling by `1.55 × power`,
   and a glass layer on the unwarped UV.
2. THE Crt_Shader SHALL render pixels outside the `[0,1]` barrel-distorted range
   as black to form rounded tube corners.
3. THE Crt_Shader SHALL fade the 240 scanlines out as `fwidth` grows to avoid
   moiré at a distance.
4. WHEN the machine powers on, THE Crt_Shader SHALL expand a thin bright
   horizontal line to the full picture over about 1.4 seconds.
5. THE Crt_Shader SHALL clamp its fragment output so that no `NaN` value is
   emitted into the bloom pass.
6. THE Crt_Shader SHALL read a 320×240 CanvasTexture in sRGB color space with
   linear filtering and no mipmaps.

### Requirement 11: Game background and sprites

**User Story:** As a player, I want a pre-rendered spooky background and pixel-art
sprites, so that the 2D shooter has a cohesive retro look.

#### Acceptance Criteria

1. THE Renderer_2D SHALL pre-render the night-sky background once with a gradient
   from `#0a0520` to `#2a1450` to `#41205e`, a pale-green moon, hill silhouettes,
   a graveyard skyline, and a dead tree.
2. WHEN a frame is drawn, THE Renderer_2D SHALL draw twinkling stars and two or
   three drifting fog bands over the pre-rendered background.
3. THE Game_Core SHALL define sprites as string-grid pixel art for a 10×10 mint
   ghost, a 12×7 purple bat with red eyes, a 10×9 bone skull, and an 11×11 player
   lantern.
4. WHILE an enemy is within its hit-flash timer, THE Renderer_2D SHALL draw that
   enemy flashed white.

### Requirement 12: Player control and firing

**User Story:** As a player, I want responsive lateral movement and firing, so
that the shooter plays fairly.

#### Acceptance Criteria

1. THE Game_Core SHALL keep the player at `y = 214` and clamp the player `x` to
   the range `[10, 310]`.
2. WHEN a move command is active, THE Game_Core SHALL move the player at 125
   px/s in the commanded direction.
3. WHEN a fire command is received and the cooldown has elapsed, THE Game_Core
   SHALL spawn a bolt at 250 px/s and apply a 0.26 s cooldown.
4. THE Game_Core SHALL allow at most 3 player bolts on screen at any time.

### Requirement 13: Waves and enemy behavior

**User Story:** As a player, I want structured "NIGHT n" waves with formation,
dives, and fire, so that difficulty escalates fairly.

#### Acceptance Criteria

1. THE Game_Core SHALL build a 4×8 formation at `x = 69 + 26·col`,
   `y = 34 + 19·row`, with ghosts worth 100 in rows 2–3, bats worth 150 in row 1,
   and bats on night 1 or skulls worth 300 with 2 hit points from night 2 in
   row 0.
2. WHEN a wave starts, THE Game_Core SHALL swoop enemies in from the left and
   right edges over 1.3 seconds, staggered, and then sway the formation by
   `sin(0.7t) × 18` with a slight bob.
3. WHEN the dive timer elapses at interval `max(0.7, 2.4 - 0.25·wave) ×
   random(0.6–1.2)` seconds, THE Game_Core SHALL send one formation enemy diving
   at speed `78 + 9·wave`, with bats 1.35× faster, homing on the player, firing
   one aimed shot at 95 px/s, then returning to formation.
4. WHEN a diving enemy is destroyed, THE Game_Core SHALL award double that
   enemy's point value.
5. WHEN the formation-fire timer elapses at interval
   `max(0.35, 1.6 - 0.15·wave) × random(0.6–1.3)` seconds, THE Game_Core SHALL
   fire a straight-down ectoplasm shot at `70 + 6·wave` px/s.
6. WHEN no enemies remain, THE Game_Core SHALL add a wave-clear bonus of
   `500 × wave` and start the next wave numbered one higher.

### Requirement 14: Lives, invulnerability, and scoring display

**User Story:** As a player, I want clear lives, invulnerability, and score
feedback, so that the game state is always legible.

#### Acceptance Criteria

1. THE Game_Core SHALL start the player with 3 lives shown as lantern icons at
   the bottom left.
2. WHEN the player is hit, THE Game_Core SHALL grant 2.4 seconds of blinking
   invulnerability and clear all enemy shots.
3. WHILE the player is invulnerable, THE Game_Core SHALL ignore further enemy
   shot and diver collisions with the player.
4. THE Renderer_2D SHALL draw SCORE and HI at the top and "NIGHT n" at the top
   right.
5. WHEN an enemy is destroyed, THE Renderer_2D SHALL spawn a floating score
   popup and a pixel burst at the kill position.

### Requirement 15: High score persistence

**User Story:** As a player, I want my best score remembered, so that it persists
across sessions.

#### Acceptance Criteria

1. THE Game_Core SHALL track the high score as the maximum of the current score
   and the stored high score.
2. THE Game_Core SHALL persist the high score to `localStorage` through a
   try/catch.
3. IF reading or writing `localStorage` throws, THEN THE Game_Core SHALL fall
   back to the default high score `12340`.

### Requirement 16: Game screens and phases

**User Story:** As a player, I want attract, night-banner, and game-over screens,
so that the game flow is clear.

#### Acceptance Criteria

1. WHILE the game is in attract, THE Renderer_2D SHALL draw the HI score, the
   stacked "GRAVEYARD" / "SHIFT" title in Creepster auto-sized to fit, the point
   table with sprites, "DIVING FOES SCORE DOUBLE", and a blinking "INSERT COIN".
2. WHEN a wave starts, THE Renderer_2D SHALL draw a "NIGHT n" banner for 2
   seconds.
3. WHEN lives reach 0, THE Renderer_2D SHALL draw "GAME OVER" in red Creepster
   over a dimmed screen with the final score for 5 seconds and then return to
   attract.

### Requirement 17: Spooky mechanics that affect gameplay

**User Story:** As a player, I want the atmosphere tied to gameplay, so that the
ghost warning and brownouts carry real stakes.

#### Acceptance Criteria

1. WHILE a diving enemy is within 70 px horizontally of the player and
   approaching, THE Game_Core SHALL set `danger = 1 - (playerY - enemyY)/110`
   clamped to `[0, 1]` and smoothed.
2. WHILE danger is positive, THE Renderer_2D SHALL fade a pale ghost face into
   the upper-left glass at blend strength `0.3 × danger` using radial gradients
   only, without canvas `filter: blur`.
3. WHEN the player is hit, THE Game_Core SHALL trigger a 0.7 s brownout that
   flickers power between 15% and 100% and dims the screen, screen-driven lights,
   marquee, and buttons together.
4. WHILE the player has exactly 1 life remaining, THE Game_Core SHALL brown the
   machine out on its own at random, about 0.6 times per second for 0.18 seconds
   each.
5. WHILE the game is in game over, THE Renderer_2D SHALL leave the ghost face
   lingering in the glass.

### Requirement 18: Camera and input

**User Story:** As a player, I want the camera and controls to match the designed
views, so that inserting a coin glides me into play.

#### Acceptance Criteria

1. THE Camera_Rig SHALL use a PerspectiveCamera with FOV 38.
2. WHILE the game is in attract, THE Camera_Rig SHALL use position
   `(0.75, 1.62, 3.15)` looking at `(0.02, 0.82, 0.10)` with slow drift and mouse
   parallax of `±0.35 m` in x and `±0.15 m` in y at lerp rate 1.1/s.
3. WHILE the game is in play, THE Camera_Rig SHALL use position
   `(0.10, 1.53, 1.12)` looking at `(0.02, 1.27, 0.12)` with parallax of
   `±0.07 m` in x and `±0.04 m` in y at lerp rate 2.2/s.
4. WHEN the player presses Enter, Space, or 1, or clicks in attract, THE
   Game_Core SHALL play the coin sound, flash the coin slots, and start the game
   0.65 seconds later while the Camera_Rig glides into the play view.
5. THE Input_Source SHALL map arrows or A/D to move, Space/Z/X to fire, and C to
   toggle the camera view.
6. THE Input_Source SHALL prevent the arrow keys and the space key from
   scrolling the page.

### Requirement 19: Core synthesized audio

**User Story:** As a player, I want synthesized sound effects, so that the game
has audio without any recorded assets.

#### Acceptance Criteria

1. WHEN the first user interaction occurs, THE Audio_Engine SHALL start the Web
   Audio context.
2. THE Audio_Engine SHALL route the master gain through a 3.8 kHz lowpass filter.
3. WHEN a `coin` event occurs, THE Audio_Engine SHALL play B5 then E6 square-wave
   blips.
4. WHEN a `shoot` event occurs, THE Audio_Engine SHALL play a falling square
   chirp from 1400 to 380 Hz.
5. WHEN a `kill` event occurs, THE Audio_Engine SHALL play a noise pop plus a
   falling triangle tone.
6. WHEN a `skullHit` event occurs, THE Audio_Engine SHALL play a short clank.
7. WHEN a `playerHit` event occurs, THE Audio_Engine SHALL play low noise plus a
   falling sawtooth.
8. WHEN a `waveStart` event occurs, THE Audio_Engine SHALL play a rising
   four-note arpeggio.
9. WHEN a `gameOver` event occurs, THE Audio_Engine SHALL play a falling
   four-note triangle melody.

### Requirement 20: DEFERRED — Section 9 atmosphere (must not block the core)

**User Story:** As a player, I want extra atmospheric effects, so that the arcade
feels alive, while these effects remain isolated so they never block the core.

> **Deferred/optional.** Every criterion here is implemented behind the
> Atmosphere_Controller (no-op until enabled) or an optional audio/input module,
> and reads existing state only. None introduces a dependency for the core loop.

#### Acceptance Criteria

1. WHERE the Atmosphere_Controller is enabled, every 20–40 seconds THE
   Atmosphere_Controller SHALL flicker one dead-machine screen with faint static
   and occasionally show a dim ghost face for under a second.
2. WHERE the Atmosphere_Controller is enabled, THE Atmosphere_Controller SHALL
   drift the moonlight intensity slowly between 55% and 100%.
3. WHERE the Atmosphere_Controller is enabled, THE Atmosphere_Controller SHALL
   buzz and briefly flicker off the EXIT sign at intervals.
4. WHERE the ambient audio module is enabled, THE Audio_Engine SHALL play two
   detuned low sine waves near 55 and 55.7 Hz plus a swelling filtered-noise wind
   bed, with a distant low creak every 25–50 seconds.
5. WHERE the Atmosphere_Controller is enabled, THE Scene SHALL darken the room
   corners beyond the base fog.

### Requirement 21: DEFERRED — Touch controls (must not block the core)

**User Story:** As a touch-device player, I want to control the game by touch, so
that I can play without a keyboard, while this input path stays optional.

> **Deferred/optional.** Implemented as an optional `TouchSource` that satisfies
> the same `InputSource` interface; the core runs without it.

#### Acceptance Criteria

1. WHERE the touch input source is enabled, WHEN the player touches the left or
   right third of the screen, THE Input_Source SHALL move the player left or
   right.
2. WHERE the touch input source is enabled, WHEN the player touches the middle
   third of the screen, THE Input_Source SHALL fire.

### Requirement 22: Game-core correctness properties

**User Story:** As a maintainer, I want the simulation's invariants expressed as
testable requirements, so that the eight property-based tests each trace to a
requirement.

#### Acceptance Criteria

1. WHEN `step` is applied to any reachable GameState with a valid InputCommand
   and `dt`, THE Game_Core SHALL return a next score greater than or equal to the
   prior score.
2. THE Game_Core SHALL keep `lives` at or above 0, and SHALL hold phase
   `gameOver` exactly when `lives` has reached 0.
3. WHEN `step` is applied, THE Game_Core SHALL keep `player.pos.x` within the
   range `[10, 310]`.
4. WHEN `step` is applied, THE Game_Core SHALL keep the player bolt count at or
   below 3.
5. WHEN `step` is applied, THE Game_Core SHALL remove every enemy whose hit
   points are at or below 0 from the enemy list.
6. WHEN no enemies remain, THE Game_Core SHALL clear the wave and set the next
   wave number to the current wave number plus 1.
7. WHEN `step` is applied, THE Game_Core SHALL keep `danger` within the range
   `[0, 1]`.
8. WHEN `step` is applied with any `dt` in the range `(0, 0.05]`, THE Game_Core
   SHALL produce a well-defined state containing no `NaN` and no infinite values.

### Requirement 23: Constraints, out-of-scope, and known pitfalls

**User Story:** As a maintainer, I want the hard constraints and prototype
pitfalls encoded as requirements, so that they shape the implementation rather
than surface as bugs.

#### Acceptance Criteria

1. THE Scene SHALL use only original art and synthesized audio, with no
   copyrighted games, characters, logos, or machine branding, using only the OFL
   Google Fonts Creepster, Press Start 2P, and Space Grotesk.
2. THE Scene SHALL use only the lights listed in the design and keep the shadow
   maps at the listed sizes.
   > **Modified by Requirement 25.1 (user-approved, post-v1):** the light list
   > now also includes the two shadowless screen Edge_Lights.
3. THE Scene SHALL exclude floating dust particles and the volumetric
   light-beam effect from the implementation.
4. THE Screen_Sampler SHALL reuse a single 8×6 buffer and THE Game_Core SHALL
   avoid allocating arrays in `step` hot loops, so the render loop produces no
   per-frame garbage.
5. WHEN a frame gap exceeds 50 ms, THE Build_System SHALL clamp `dt` to 0.05
   before calling `step`.
6. THE Game_Core SHALL render no user-supplied text as HTML and SHALL treat the
   stored high score as untrusted, clamping it to a number.

### Requirement 24: Toned-down enemy kill flash and red room pulse (post-v1, user-requested)

**User Story:** As a player, I want enemy kills to give a small red pulse in the
room instead of flashing the screen, so that the strong flash stays a clear
signal that I was hit.

> **User-approved change, overrides Requirement 9.9.** The strong red flash,
> glitch, and brownout stay reserved for player hits (brief §8,
> Requirement 17.3).

#### Acceptance Criteria

1. WHEN an `explosionFlash` event occurs, THE Renderer_2D SHALL draw a warm
   overlay on the game image at an opacity of at most 0.08.
2. WHEN an `explosionFlash` event occurs, THE Renderer_2D SHALL fade the warm
   overlay to zero opacity within 0.15 seconds.
3. WHEN a `kill` or `skullHit` event occurs, THE Screen_Lights SHALL set the
   Pulse_Factor to 1.
4. THE Screen_Lights SHALL decrease the Pulse_Factor monotonically from 1 to 0
   over 0.25 seconds after the latest trigger, keeping the Pulse_Factor within
   `[0, 1]`.
5. WHILE the Pulse_Factor is positive, THE Screen_Lights SHALL shift the color
   of the screen RectAreaLight, the screen SpotLight, and the Edge_Lights
   toward `#ff3b2a` by a fraction `0.25 × Pulse_Factor` of the distance from
   the smoothed screen color.
   > **Superseded by Requirement 27.10 (playtest fixes):** the pulse now tints
   > about 20% toward Warm_White `#fff1e6` and about 8% toward `#ff3b2a`.
   > Criteria 3, 4, 6, 7, 8, and 9 stay in force.
6. WHILE the Pulse_Factor is positive, THE Screen_Lights SHALL multiply the
   intensity of the screen RectAreaLight, the screen SpotLight, and the
   Edge_Lights by `1 + 0.15 × Pulse_Factor`.
7. THE Screen_Lights SHALL apply the Room_Pulse after color sampling and
   smoothing, independently of the Screen_Sampler output.
8. THE Screen_Lights SHALL leave the marquee RectAreaLight unaffected by the
   Room_Pulse.
9. WHEN a `playerHit` event occurs, THE Renderer_2D SHALL keep the strong red
   hit flash, and THE Crt_Shader and THE Game_Core SHALL keep the glitch and
   brownout defined in Requirement 17.3.

### Requirement 25: Screen glow in the play view (post-v1, user-requested)

**User Story:** As a player, I want the screen's light to spill visibly onto the
bezel, the side-panel inner edges, and the marquee underside in the close-up
view, so that the machine reads as a glowing tube in a dark room.

> **User-approved change, extends Requirement 23.2 and brief §12 (light list)
> and Requirement 4.3 (bloom values).**

#### Acceptance Criteria

1. THE Screen_Lights SHALL add two Edge_Lights, one just inside the left edge
   and one just inside the right edge of the screen, each 5 cm forward of the
   screen along the world-space screen normal.
2. THE Screen_Lights SHALL set each Edge_Light color to the screen light color
   and each Edge_Light intensity to `EDGE_GAIN × I`, where `I` is the smoothed
   screen intensity and `EDGE_GAIN` is a named constant.
3. THE Screen_Lights SHALL configure each Edge_Light with a range of 0.8 m and
   with shadow casting disabled.
4. IF an Edge_Light intensity computes to a non-finite or negative value, THEN
   THE Screen_Lights SHALL set that intensity to 0.
5. THE Scene SHALL add a Screen_Halo plane in the bezel group, just in front of
   the bezel, larger than the 0.47×0.355 screen opening, rendered with additive
   blending and depth writes disabled.
6. THE Screen_Halo SHALL color each point from a low-resolution, linearly
   filtered copy of the game image sampled at the nearest point of the screen
   opening, weighted by the Halo_Falloff.
   > **Superseded by Requirement 27.1–27.2 (playtest fixes):** the halo never
   > samples the game image; it is a featureless glow in the smoothed screen
   > color scaled by `I`.
7. THE Screen_Halo SHALL compute the Halo_Falloff as 0 inside the screen
   opening, 1 at the opening edge, and decreasing to 0 at the outer edge of the
   halo plane, keeping every value finite and within `[0, 1]`.
   > **Superseded by Requirement 27.3–27.5 (playtest fixes):** the falloff is
   > the two-part Glow_Falloff (about 8 cm near, about 25 cm far).
8. THE Screen_Halo SHALL multiply its output by `power × bootLight`, clamp
   every `pow` input to a non-negative value, and clamp its output so that no
   `NaN` reaches the bloom pass.
9. THE Scene SHALL set the UnrealBloomPass strength to
   `0.55 + (0.7 − 0.55) × Play_Progress` and radius to
   `0.65 + (0.8 − 0.65) × Play_Progress`, keeping threshold 0.82.
   > **Superseded by Requirement 27.19–27.20 (playtest fixes):** threshold
   > 0.9; the play-view end of the blend is strength 0.6, radius 0.7.
10. THE Camera_Rig SHALL expose Play_Progress within `[0, 1]`, equal to 0 at
    the attract view, 1 at the play view, and changing continuously during the
    glide between views.
11. THE Screen_Lights and THE Screen_Halo SHALL reuse their buffers, vectors,
    and colors across frames, so that the render loop produces no per-frame
    garbage.

### Requirement 26: Simplified hero control panel (post-v1, user-requested)

**User Story:** As a player, I want the hero machine's panel to show only the
controls the game uses, so that the joystick and FIRE button are obvious.

> **User-approved change, overrides Requirement 7.5 and 7.7, brief §4, and the
> three buttons shown in the reference screenshots.**

#### Acceptance Criteria

1. THE Scene SHALL accept a Panel_Layout option in the cabinet builder, using
   `"fire-only"` for the hero cabinet and `"three-button"` for the dead
   cabinets.
2. WHERE the Panel_Layout is `"fire-only"`, THE Scene SHALL build the panel with
   the joystick on the left, one green `#2bff9a` FIRE button of cap radius
   0.022 m on the right, and the small 1P start button, and without the purple
   and orange buttons.
3. WHERE the Panel_Layout is `"fire-only"`, THE Scene SHALL print MOVE under the
   joystick and FIRE under the FIRE button, with no label or ring art at the
   positions of the removed buttons.
4. WHERE the Panel_Layout is `"fire-only"`, WHILE the game is in attract, THE
   Scene SHALL pulse the green FIRE button and the 1P start button in an
   alternating two-slot sequence.
5. WHERE the Panel_Layout is `"fire-only"`, WHILE the player is firing, THE
   Scene SHALL press the FIRE button down 4 mm and light it.
6. WHERE the Panel_Layout is `"three-button"`, THE Scene SHALL build the purple,
   green, and orange buttons and the 1P start button as defined in
   Requirement 7.5.

### Requirement 27: Playtest fixes (feature brief 2 §0)

**User Story:** As a player, I want the screen glow to stay featureless and
outside the picture, the kill pulse to read as a bright warm flash, and the
lit titles and signs to keep crisp edges, so that the machine glows without
smearing game imagery or blooming letters into blobs.

> **User-approved change from `docs/feature-brief-2.md` §0.** Supersedes
> Requirement 25.6–25.7 (halo samples the game image), Requirement 24.5 (pulse
> tint toward red only), Requirement 7.3 (marquee emissive 1.9), and the bloom
> threshold 0.82 and play-view bloom 0.7 / 0.8 in Requirements 4.3 and 25.9.
> Requirements 25.1–25.5 (Edge_Lights, halo plane placement and blending) and
> Requirement 24.9 (player-hit effects) stay in force.

#### Acceptance Criteria

1. THE Screen_Halo SHALL compute its output without sampling the game texture
   or any copy of the game image.
2. THE Screen_Halo SHALL color its output with the smoothed screen light color
   of the Screen_Lights and scale its output by the smoothed screen intensity
   `I` used by the screen lights.
3. THE Screen_Halo SHALL output zero at every point inside the screen opening.
4. THE Screen_Halo SHALL weight its output by the Glow_Falloff, which equals 1
   at the opening edge, falls off smoothly with rounded-rect distance to 0 at
   about 0.08 m past the edge for the near part, and adds a far part of weight
   at most 0.15 that reaches 0 at about 0.25 m past the edge.
5. THE Screen_Halo SHALL keep every Glow_Falloff value finite, within
   `[0, 1]`, and non-increasing as distance outside the opening grows.
6. IF any Screen_Halo input (color, intensity, power, Play_Progress, or
   distance) is non-finite, THEN THE Screen_Halo SHALL treat that input as 0
   and clamp its output, so that no `NaN` reaches the bloom pass.
7. THE Screen_Halo SHALL multiply its output by the Glow_View_Gain, equal to
   `GLOW_ATTRACT_GAIN + (1 − GLOW_ATTRACT_GAIN) × Play_Progress` with the named
   constant `GLOW_ATTRACT_GAIN` at most 0.4, so that the glow is visible mainly
   in the play view.
8. THE Screen_Lights SHALL keep the two Edge_Lights defined in
   Requirement 25.1–25.4.
9. THE Screen_Halo SHALL reuse its uniforms and colors across frames and SHALL
   perform no canvas copy per frame, so that the render loop produces no
   per-frame garbage.
10. WHILE the Pulse_Factor is positive, THE Screen_Lights SHALL shift the color
    of the screen RectAreaLight, the screen SpotLight, and the Edge_Lights from
    the smoothed screen color by a fraction `0.20 × Pulse_Factor` of the
    distance toward Warm_White `#fff1e6` plus a fraction
    `0.08 × Pulse_Factor` of the distance toward `#ff3b2a`.
11. WHILE the Pulse_Factor is positive, THE Screen_Lights SHALL multiply the
    intensity of the screen RectAreaLight, the screen SpotLight, and the
    Edge_Lights by `1 + 0.15 × Pulse_Factor`.
12. THE Screen_Lights SHALL decay the Pulse_Factor from 1 to 0 over 0.25
    seconds after the latest `kill` or `skullHit` event.
13. WHEN a `playerHit` event occurs, THE Renderer_2D, THE Crt_Shader, and THE
    Game_Core SHALL keep the strong red hit flash, glitch, and brownout defined
    in Requirement 24.9 and Requirement 17.3, without a Room_Pulse.
14. THE Scene SHALL set the hero marquee emissive intensity to 1.15.
15. THE Scene SHALL draw the hero marquee title with a single glow pass of
    shadow blur about 14 canvas pixels (down from about 30) at a glow opacity
    of at most 0.55, followed by a crisp fill pass with no shadow.
16. THE Renderer_2D SHALL fill the attract-screen GRAVEYARD and SHIFT title
    words with a vertical gradient from `#ffd27a` at the top to `#e8500f` at the
    bottom.
17. THE Crt_Shader SHALL apply the Soft_Knee to each pixel before output:
    leaving the pixel unchanged WHILE its brightest channel is at or below the
    knee of about 0.8, and above the knee scaling all three channels by the
    same factor so that the brightest channel rises monotonically and stays
    below a ceiling of about 1.25.
18. IF the Soft_Knee input is non-finite or negative, THEN THE Crt_Shader SHALL
    clamp the input to a finite non-negative value before compression, so that
    no `NaN` reaches the bloom pass.
19. THE Scene SHALL set the UnrealBloomPass threshold to 0.9 in both camera
    views.
20. THE Scene SHALL blend the UnrealBloomPass from strength 0.55, radius 0.65
    at the attract view to strength 0.6, radius 0.7 at the play view, and SHALL
    keep the strength at or below 0.6 and the radius at or below 0.7 at every
    Play_Progress.
21. THE Scene SHALL set the emissive intensity of the EXIT sign, the coin-slot
    glow, and the lit control-panel buttons to values at which each shape keeps
    a visible outline inside its bloom in the attract and play views.
22. THE Renderer_2D SHALL draw the game-screen moon at a brightness at which
    its disc keeps a visible outline inside the bloom in the attract and play
    views.
23. WHEN the hero cabinet is viewed from the attract view or the play view,
    THE Scene SHALL show every letter of "GRAVEYARD SHIFT" on the marquee and
    on the attract screen with readable edges and a glow no brighter than in
    `docs/reference/01-attract-row.png` and
    `docs/reference/04-attract-title.png`.
