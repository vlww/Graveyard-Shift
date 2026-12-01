# Graveyard Shift — Design Brief

Build **Graveyard Shift**: a browser game where you play a retro arcade shooter on a hyper-realistic 3D arcade machine, the last working machine in an abandoned arcade at 3 a.m. It is an entry for Kiroween 2026's Costume Contest category, so the visual atmosphere is the product. Match the reference screenshots as closely as possible.

The numbers below come from a working prototype that produced the reference screenshots. Treat them as the target defaults, not suggestions. Units are meters; +Y is up; the hero machine stands at the origin facing +Z.

Reference screenshots live in `docs/reference/`.

---

## 1. Tech and structure

- Vite + TypeScript, Three.js pinned to an exact version, Vitest + fast-check for tests. No UI framework. Static build deployable to GitHub Pages or Vercel.
- `src/game/` is pure TypeScript with no DOM or Three.js imports: game state, update logic, collisions and scoring, so it can be property-tested. Rendering of the game to a 2D canvas lives in a separate module.
- `src/scene/` holds the Three.js room, the machines and the lights. `src/crt/` holds the screen shader. Also `src/audio/` and `src/input/`.
- Wait for fonts (`document.fonts.load`, with a 3 s timeout) before drawing any canvas text or textures; otherwise canvases render in fallback fonts.

## 2. Renderer and post-processing

- WebGLRenderer, pixel ratio capped at 1.75, ACES Filmic tone mapping, exposure 1.15, PCF soft shadows.
- EffectComposer on a HalfFloat render target with 4x MSAA: RenderPass -> UnrealBloomPass (strength 0.55, radius 0.65, threshold 0.82) -> OutputPass -> custom film pass (grain +/-0.035, vignette darkening edges to about 45%).
- Background `#020104`. FogExp2 color `#040309`, density 0.15.
- If WebGL isn't available, show a readable message instead of a blank page. Show a "WARMING UP THE TUBE..." loading cover in Press Start 2P that fades out after the first frames.

## 3. The room

- **Floor:** 30x30 plane. Canvas texture of a 4x4 checker in `#4a4452` / `#2a2630` with dark grout lines, random dark scuff ellipses and grain, repeated 24x (tiles about 31 cm). A separate grain roughness map; base roughness 0.5, so the floor has a faint sheen. Receives shadows.
- **Back wall:** plane at z = -1.25, dark plaster gradient `#221d2a` -> `#2e2736` with grime patches and grain, plus a dark baseboard.
- **EXIT sign:** emissive red box at (-3.4, 2.45, -1.2), with a red point light (intensity 1.2, range 3) under it. It flickers now and then.
- **Moonlight:** SpotLight `#8096dc`, intensity 140, distance 16, angle 0.42, penumbra 0.35, decay 1.4, at (-4.2, 4.6, 3.2), aimed at (0.7, 0, -0.2). It projects a blurred window-pane cookie (2 columns x 3 rows of panes) and casts shadows (2048 map, bias -0.0004). This puts a window pattern of blue light on the floor and makes the machines cast long shadows.
- **Ambient:** HemisphereLight `#1d1934` / `#050308`, intensity 0.3.
- **Contact shadows:** a soft radial-gradient dark decal (1.25 x 1.35) on the floor under each machine.

## 4. The arcade machine (hero)

Build the machine from code. Don't load a model.

- **Side panels:** extrude this side profile (z, y), 3 cm thick, with a small bevel. Inner faces sit at x = +/-0.31. Profile points: `(-0.40,0) (-0.40,1.86) (0.23,1.86) (0.23,1.62) (0.09,1.585) (0.205,1.115) (0.37,1.015) (0.37,0.955) (0.205,0.895) (0.205,0)`. Flat faces use the side-art material. Extruded edges are orange T-molding (`#ff6a1a`, roughness 0.32).
- **Side art (canvas):** a dark diagonal gradient into deep purple `#2a0f46`, three diagonal orange stripes in the lower half, a faint moon disc, faint ghost silhouettes, grain.
- **Body:** black laminate `#0c0a10`, roughness 0.42. Fill boxes for the core, lower front, marquee housing and the slanted band under the marquee.
- **Marquee:** plane 0.60 x 0.206 at y = 1.74, z = 0.2315. Canvas art: dark purple gradient, purple jagged "tombstone" silhouettes along the bottom, the title **GRAVEYARD SHIFT** in Creepster on one line, auto-sized to fit the width (measure the text and scale it down), with a yellow-to-orange gradient (`#ffe08a` -> `#ff5a12`) and orange glow, and "* 1 PLAYER *" in Press Start 2P, mint `#9effc9`. The same texture is the emissive map, intensity 1.9.
- **Bezel and CRT:** a group at (0, 1.35, 0.1475) rotated -0.2393 rad about X, so the screen tilts back. The bezel is a 0.62 x 0.484 glossy black shape (roughness 0.22) with a rounded-rect hole 0.47 x 0.355 (corner radius 0.02). It has printed orange and purple frame lines around the hole and "ONE COIN . THREE LIVES . NO ESCAPE" along the bottom. Behind the hole is a 7 cm black recessed tube (BackSide box). The screen is a 40x30-segment plane, 0.47 x 0.355, bulged forward by up to 1.8 cm in the middle (like a CRT), sitting 4 cm behind the bezel.
- **Control panel:** a group at (0, 1.065, 0.2875) rotated +0.545 rad about X. A black slab 0.68 x 0.025 x 0.193 with a printed art plane on top: dark purple, orange stripes on the right, a mint ring around the joystick, labels "MOVE", "FIRE", "1P".
  - **Joystick** at local x = -0.17: black base disc, chrome shaft, glossy red ball top (clearcoat). It tilts +/-0.38 rad with left/right input.
  - **Three buttons** at x = 0, 0.07, 0.14: purple `#8a3cff`, green `#2bff9a`, orange `#ff7a1a`, glossy, faintly lit from inside. The green fire button presses down 4 mm and lights up while firing. In attract mode the buttons pulse in sequence.
  - A small white 1P start button at (0.25, -0.055).
  - A front lip and an underside panel complete the shape.
- **Coin door:** a dark brushed-metal rounded box 0.20 x 0.24 at y = 0.62. Two glowing red "25c" coin slots at x = +/-0.045, y = 0.69, with coin-return boxes below them and a small red point light. Brushed-metal kick plate at the bottom.
- **Dead machines:** four unpowered copies built with the same function at x = +/-0.95 and +/-1.9, slightly yawed and offset in z. Unlit marquees reading NEBULA 9, KRAKEN, ORBITAL and DUNGEON in muted colors, each with different side-art colors. Their screens are dark glossy glass, and the hero machine's light falls on them.

## 5. Lighting from the screen (key feature)

- Every frame, draw the game canvas into an 8x6 canvas, read the pixels, convert them to linear, and average them. The light color is that average divided by its largest channel. The light strength is `I = (0.35 + luminance x 5.5) x power x bootLight`. Smooth both toward their targets at a rate of `dt x 10`.
- **RectAreaLight** the size of the screen, 3 cm in front of it, facing along the screen's normal, intensity 14 x I. It lights the control panel and the bezel.
- **SpotLight** from the screen (angle 0.6, penumbra 0.7, decay 2, distance 7, intensity 30 x I), aimed 2 m out along the screen's normal and 1.6 m down, so it lights the floor in front of the machine without blowing out the control panel. It casts shadows (1024 map, near 0.03), so the joystick and buttons throw shadows.
- **Marquee light:** a RectAreaLight 0.6 x 0.2, warm `#ff9a50`, intensity 3, aimed down at (0, 1.0, 1.2). It flickers like a failing fluorescent tube: every 2-9 s it drops to 15-50% brightness, then recovers.
- Explosions add a brief warm flash to the game image, so the whole room pulses when enemies die.
- Initialize RectAreaLightUniformsLib.

## 6. CRT shader (ShaderMaterial on the screen)

Order of effects:

1. Barrel distortion: `uv = uv*2-1; uv += uv * (abs(uv.yx)/vec2(5.5,4.5))^2`. Pixels outside 0-1 are black, which gives rounded tube corners.
2. Glitch: horizontal tearing in 70 bands, driven by a `glitch` uniform.
3. Chromatic aberration (0.0014, plus extra when glitching), and a 4-tap phosphor bleed added at 0.45.
4. 240 scanlines that fade out as `fwidth` grows, to avoid moire at a distance. RGB aperture mask from `mod(gl_FragCoord.x, 3)` at 35% strength.
5. Vignette `pow(16.u.v.(1-u).(1-v), 0.22)`, 4% flicker, a slow rolling brightness band (5%), and faint static (+/-0.016, plus more when glitching).
6. Power-on: over about 1.4 s, a thin bright horizontal line expands to the full picture, extra bright at first.
7. Output x 1.55 x power, so it is bright enough to trigger bloom.
8. Glass layer, drawn on top using the unwarped UV: a dark glass base color, a soft diagonal highlight, a warm marquee reflection along the top, and the ghost reflection (section 8).
- Game texture: 320x240 CanvasTexture, sRGB color space, linear filtering, no mipmaps.

## 7. Game (320x240 canvas)

- **Background (pre-rendered):** night sky gradient `#0a0520` -> `#2a1450` -> `#41205e`, a glowing pale-green moon at the top right, rolling hill silhouettes, a graveyard skyline of tombstones and crosses, and a dead tree. Every frame, draw twinkling stars and two or three low fog bands drifting across.
- **Sprites:** pixel art defined in code as string grids, cached as small canvases:
  - ghost: 10x10, mint, 2-frame wavy hem
  - bat: 12x7, purple with red eyes, 2-frame wing flap
  - skull: 10x9, bone with red eyes
  - the player: a lantern, 11x11, in iron orange with a glowing yellow core and a soft radial glow around it
  - enemies flash white when hit
- **Player:** y = 214, speed 125 px/s, fire cooldown 0.26 s, at most 3 bolts on screen, bolt speed 250 px/s.
- **Waves ("NIGHT n"):** a 4x8 formation at x = 69 + 26.col, y = 34 + 19.row. Rows 2-3 are ghosts (100 pts) and row 1 is bats (150). Row 0 is bats on night 1 and skulls (300 pts, 2 hits) from night 2. Enemies swoop in from the left and right edges over 1.3 s, staggered. The formation sways by `sin(0.7t) x 18` and bobs slightly.
- **Dives:** one formation enemy dives every `max(0.7, 2.4 - 0.25.wave)` x random(0.6-1.2) s. Dive speed is 78 + 9.wave; bats are 1.35x faster with a wider zigzag. Divers home in on the player, fire one aimed shot (95 px/s), wrap around to the top and fly back to formation. Diving kills score double.
- **Formation fire:** every `max(0.35, 1.6 - 0.15.wave)` x random(0.6-1.3) s, a straight-down ectoplasm shot (70 + 6.wave px/s), green and flickering.
- **Rules:** 3 lives (spares shown as lanterns at the bottom left), 2.4 s of blinking invulnerability after a hit, enemy shots cleared when you're hit, and a +500 x wave bonus for clearing a wave. Score and HI at the top; NIGHT n at the top right.
- **High score** in localStorage, with try/catch; default 12340.
- **Screens:**
  - Attract: HI score; **GRAVEYARD** / **SHIFT** stacked in Creepster, auto-sized to fit, with a gradient and drop shadow; "THE NIGHT WATCH NEVER ENDS"; the point table with sprites; "DIVING FOES SCORE DOUBLE"; a blinking "INSERT COIN"; a ghost drifting along the ground.
  - "NIGHT n" banner for 2 s at each wave start.
  - GAME OVER in red Creepster over a dimmed screen with the final score, for 5 s, then back to attract.
- Score popups float up from kills. Small pixel bursts on kills and on player hits.

## 8. Spooky mechanics (these affect gameplay)

- **Ghost in the glass (warning):** when a diving enemy is within 70 px horizontally and approaching, `danger = 1 - (playerY - enemyY)/110`. A soft, pale ghost face fades into the screen glass at the upper left, as if something stands behind you. It's drawn with radial gradients only (oval head, faint shoulders, soft dark eye and mouth holes cut out with destination-out). Don't use canvas `filter: blur`, which doesn't render everywhere. Blend strength 0.3 x danger, with smooth fades.
- **Hit = brownout:** the picture glitches (tearing, static, aberration), the screen shakes, the game image flashes red, and for 0.7 s the power flickers between 15% and 100%. Power dims the screen, the screen-driven lights, the marquee and the buttons together.
- **Last life:** the machine browns out on its own at random (about 0.6 times per second, 0.18 s each).
- **Game over:** the ghost face lingers in the glass.

## 9. Making it spookier (atmosphere)

- **Something else is awake:** every 20-40 s, one of the dead machines' screens flickers briefly with faint static, and occasionally shows a dim ghost face for under a second. It's subtle enough to make you look twice.
- **Clouds over the moon:** moonlight intensity drifts slowly between 55% and 100%, so the window pattern on the floor breathes.
- **EXIT sign:** buzzes and flickers off for a moment now and then.
- **Ambient drone instead of a plain hum:** two detuned low sine waves (about 55 and 55.7 Hz) plus a quiet, slowly swelling filtered-noise "wind" bed. Every 25-50 s, a distant low creak (a short pitch-bent filtered noise).
- **Fog:** density 0.15 (slightly denser than the prototype). The room is darker in the corners than in the middle.

## 10. Camera and input

- PerspectiveCamera, FOV 38.
- **Attract view:** position (0.75, 1.62, 3.15), looking at (0.02, 0.82, 0.10). Slow drift (+/-0.12 m in x, +/-0.03 m in y over about 60 s) and mouse parallax (+/-0.35 m in x, +/-0.15 m in y). Lerp rate 1.1/s.
- **Play view:** position (0.10, 1.53, 1.12), looking at (0.02, 1.27, 0.12). Smaller parallax (+/-0.07, +/-0.04). Lerp rate 2.2/s.
- **Insert coin** (Enter, Space, 1, or click/tap in attract): coin sound, the coin slots flash bright, then the game starts 0.65 s later and the camera glides into the play view. It stays there through game over, then returns to the attract view.
- **Controls:** arrows or A/D move, Space/Z/X fire, C toggles the camera view. Prevent arrow and space keys from scrolling the page. Touch: the left and right thirds of the screen move, the middle fires.
- **Overlay UI** (Space Grotesk, frosted pill chips at the bottom center): attract shows "Enter or click - insert coin"; play shows "<- -> move" and "Space fire"; both show a "C camera" button. "Graveyard Shift . Kiroween" sits quietly at the top left.

## 11. Audio (Web Audio only, no files)

- Start on first interaction. The master gain goes through a 3.8 kHz lowpass, so it sounds like a speaker inside a cabinet.
- **Sounds:**
  - coin: B5 then E6 square-wave blips
  - shoot: a falling square chirp from 1400 to 380 Hz
  - kill: a noise pop plus a falling triangle tone
  - skull hit (not killed): a short clank
  - player hit: low noise plus a falling sawtooth
  - wave start: a rising four-note arpeggio
  - game over: a falling four-note triangle melody
- Plus the ambient drone from section 9.

## 12. Constraints and out of scope

- Original art only. No copyrighted games, characters, logos or real machine branding. Fonts (Creepster, Press Start 2P, Space Grotesk) are Google Fonts under the OFL.
- Must run smoothly on a mid-range laptop. Keep the shadow maps at the sizes listed and use only the lights listed.
- **Out of scope:** floating dust particles and the volumetric light-beam effect.

## 13. Known pitfalls (from the prototype)

- **Additive or HDR shaders feeding bloom must never output NaN.** A single NaN pixel gets spread by the bloom pass into a large black hole. Clamp inputs to `pow`, normalize vectors, and guard outputs.
- **Dark albedo:** if the floor texture is too dark (sRGB values under about #20), the screen light and moonlight become invisible. Keep the floor mid-dark.
- **Scanline moire:** 240 scanlines at a distance cause moire unless they fade using `fwidth`.
- **Fonts:** canvas text drawn before the web fonts load is baked in with fallback fonts.
- **Lights face -Z:** use `lookAt` along the computed screen normal for the screen lights.

## 14. Testing

- Property-based tests (fast-check) for `src/game/`:
  - The score never decreases during a game.
  - Lives never go below 0, and the game is over exactly when lives reach 0.
  - The player's x always stays within [10, 310].
  - At most 3 player bolts exist at any time.
  - An enemy with hp <= 0 is never left in the list after an update.
  - A wave clears exactly when no enemies remain, and the next wave number is +1.
  - Danger is always in [0, 1].
  - Updates are stable for any dt in (0, 0.05].
- Unit tests for the screen-color averaging and the text-fitting helper.
