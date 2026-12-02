# Design Document: Graveyard Shift

## Overview

Graveyard Shift is a browser game for the Kiroween 2026 Costume Contest. The
player looks at a hyper-realistic 3D arcade cabinet — the last working machine
in a dark, abandoned arcade at 3 a.m. — and plays a retro 2D arcade shooter
running on its CRT screen. The visual atmosphere is the product: the CRT's glow
is the primary light source in the room, and spooky effects (a ghost reflection
in the glass, power brownouts on damage) are wired into gameplay rather than
layered on as decoration.

The system splits cleanly into two visual layers. A **pure 2D game** (sprites,
waves, collisions, scoring) runs deterministically with no knowledge of how it
is displayed. A **3D presentation layer** draws that game onto a CRT via a
custom shader, builds the cabinet and room from code, and — the signature
mechanic — samples the game image every frame to drive the room's lighting.
This separation is the architectural backbone: it keeps game logic
property-testable and keeps rendering a pure consumer of game state.

The authoritative source for all numeric defaults is
[`docs/design-brief.md`](../../../docs/design-brief.md) (14 sections). Every
number in this design is a target default drawn from that brief, not a
suggestion. The four reference screenshots in
[`docs/reference/`](../../../docs/reference/) are the visual target and are
referenced throughout:

- `01-attract-row.png` — hero cabinet centered in attract, dead machines
  flanking, blue checker floor, red coin-door glow, overlay chips.
- `02-play-night1-ghosts.png` — play view: CRT HUD (SCORE / HI 012340 / NIGHT
  1), ghost + bat formation, pale-green moon, lantern life icons, control panel.
- `03-play-night1-bats.png` — play variant: bat formation across the top, lit
  green fire button, MOVE / FIRE / 1P labels.
- `04-attract-title.png` — closer attract view: GRAVEYARD / SHIFT title in
  Creepster, point table with sprites, DIVING FOES SCORE DOUBLE, moon.

## Scope and Sequencing

The design is structured so the **core game stands alone** and is
playable/testable before any atmospheric polish is added. Deferred items are
isolated behind interfaces so they never block the core.

### Core (must work first)

Brief sections 1–8, section 10 keyboard + mouse, section 11 core sounds, and
sections 12–14. This includes: the full pure game simulation, the 3D room and
cabinet, screen-driven lighting, the CRT shader, the ghost-in-the-glass warning,
the hit-brownout mechanic, keyboard/mouse input, the coin-insert camera glide,
and the core synthesized sounds. The core is a complete, fair, playable shooter.

### Deferred / LATER (must not block the core)

| Deferred item | Brief source | Isolated behind |
|---|---|---|
| Dead-machine haunting flickers (static, brief ghost faces) | §9 | `AtmosphereController` (no-op until enabled) |
| Clouds-over-moon moonlight drift | §9 | `AtmosphereController` |
| EXIT sign buzz / flicker-off | §9 | `AtmosphereController` |
| Ambient drone / wind bed / distant creak | §9 | `AudioEngine.ambient` (optional module) |
| Corner darkening beyond base fog | §9 | post / fog tuning pass |
| Touch controls (thirds move, middle fires) | §10 | `TouchSource` (optional `InputSource`) |

Each deferred feature is an additive module that reads existing state and nudges
existing lights/audio. None introduces a new dependency for the core loop.

## Architecture

### Module map

The codebase follows the steering structure strictly. The hard rule:
**`src/game/` is pure TypeScript — no DOM, no Three.js imports** — so it is
deterministic and property-testable. Everything that renders or produces a side
effect reads game state; game state never depends on rendering.

```mermaid
graph TD
    MAIN["src/main.ts<br/>bootstrap + render loop"]

    subgraph GAME["src/game/ — PURE TypeScript (no DOM, no Three.js)"]
        STATE["state.ts<br/>GameState, entities"]
        UPDATE["update.ts<br/>step(state, input, dt)"]
        COLLIDE["collision.ts"]
        SCORE["scoring.ts"]
        WAVES["waves.ts<br/>formation + dives"]
        SPRITES["sprites.ts<br/>string-grid pixel art"]
    end

    subgraph RENDER2D["src/game/render2d.ts — 2D draw (DOM canvas, reads state)"]
        DRAW["draw(ctx, state)"]
    end

    subgraph SCENE["src/scene/ — Three.js world"]
        ROOM["room.ts<br/>floor, walls, moon, fog"]
        CABINET["cabinet.ts<br/>geometry builder"]
        LIGHTS["screenLight.ts<br/>screen-driven lights"]
        CAMERA["camera.ts<br/>attract / play views"]
        ATMOS["atmosphere.ts (LATER)"]
    end

    subgraph CRT["src/crt/ — CRT screen shader"]
        SHADER["crtMaterial.ts<br/>ShaderMaterial"]
        SAMPLER["screenColor.ts<br/>8x6 average"]
    end

    subgraph AUDIO["src/audio/ — synthesized (no files)"]
        SFX["sfx.ts<br/>coin/shoot/kill/..."]
        AMBIENT["ambient.ts (LATER)"]
    end

    subgraph INPUT["src/input/ — device -> commands"]
        KBD["keyboard.ts"]
        MOUSE["mouse.ts (parallax)"]
        TOUCH["touch.ts (LATER)"]
    end

    MAIN --> UPDATE
    MAIN --> DRAW
    MAIN --> SAMPLER
    MAIN --> LIGHTS
    MAIN --> CRT
    MAIN --> CAMERA
    MAIN --> SFX
    MAIN --> INPUT

    UPDATE --> STATE
    UPDATE --> COLLIDE
    UPDATE --> SCORE
    UPDATE --> WAVES
    DRAW --> STATE
    DRAW --> SPRITES

    DRAW -->|"320x240 CanvasTexture"| SHADER
    SHADER -->|"screen mesh"| SAMPLER
    SAMPLER -->|"avg color + luminance"| LIGHTS
    STATE -->|"events: fire, kill, hit"| SFX
    STATE -->|"danger, brownout"| SHADER
    INPUT -->|"InputCommand"| UPDATE
    INPUT -->|"mouse pos"| CAMERA
```

### Layered dependency rule

```mermaid
graph LR
    G["src/game/ (pure)"] -->|produces| S["GameState + Events"]
    S -->|consumed by| R2["render2d"]
    S -->|consumed by| SC["scene"]
    S -->|consumed by| CR["crt"]
    S -->|consumed by| AU["audio"]
    I["input"] -->|InputCommand| G
    style G fill:#2a0f46,color:#fff
    style S fill:#1d1934,color:#fff
```

Arrows only point from `game` outward. No module in `scene`, `crt`, or `audio`
is ever imported by `game`. `render2d.ts` lives under `src/game/` for locality
but is the one file there permitted to touch the DOM canvas; it imports no
Three.js and never mutates `GameState`.

### Render loop and data flow

Every frame the loop runs a fixed-ordering pipeline. The ordering matters: the
2D canvas must be drawn before it is sampled, and sampling must complete before
the lights update.

```mermaid
sequenceDiagram
    participant Loop as main render loop
    participant Input as input/
    participant Game as game/update
    participant Draw as game/render2d
    participant Tex as CanvasTexture (320x240)
    participant Sampler as crt/screenColor (8x6)
    participant Light as scene/screenLight
    participant Shader as crt/crtMaterial
    participant Audio as audio/sfx
    participant Comp as EffectComposer

    Loop->>Input: poll() -> InputCommand
    Loop->>Game: step(state, cmd, dt)
    Game-->>Loop: new state + events[]
    Loop->>Audio: play(events)
    Loop->>Draw: draw(ctx, state)
    Draw-->>Tex: needsUpdate = true
    Loop->>Sampler: sample(ctx) -> {color, luminance}
    Loop->>Light: update(sample, power, bootLight, dt)
    Loop->>Shader: setUniforms(time, power, glitch, danger)
    Loop->>Comp: render()  (Render->Bloom->Output->Film)
```

The screen-color-to-light pipeline is the signature feature and is specified in
detail under [Screen-Driven Lighting](#screen-driven-lighting-key-feature).

### Technology and dependencies

- **Build / dev:** Vite. Static output, deployable to GitHub Pages or Vercel.
  No server runtime.
- **Language:** TypeScript. No UI framework, no CSS framework.
- **3D:** Three.js **pinned to exactly `0.187.0` (r187)** — the dependency in
  `package.json` must be the exact string `"three": "0.187.0"`, not `^0.187.0`
  or `~0.187.0`. The brief and steering both require pinning; API usage is
  verified against r187. Addons used: `EffectComposer`, `RenderPass`,
  `UnrealBloomPass`, `OutputPass`, a custom film `ShaderPass`,
  `RectAreaLightUniformsLib`.
- **Testing:** Vitest + fast-check. Tests live beside their source
  (`foo.ts` → `foo.test.ts`), never in a separate tree.
- **Fonts:** Creepster, Press Start 2P, Space Grotesk (Google Fonts, OFL). Must
  be loaded before any canvas text is drawn (see design constraints).

## Design Constraints (Known Pitfalls)

These are hard constraints lifted from brief §13, promoted here so they shape
the implementation rather than surface as bugs.

1. **No NaN into bloom.** Any additive/HDR shader output that feeds
   `UnrealBloomPass` must never produce `NaN`. A single NaN pixel is spread by
   bloom into a large black hole. Mitigation: clamp all inputs to `pow()`,
   normalize vectors before use, and guard shader outputs with
   `clamp(color, 0.0, HUGE)`. This applies to the CRT material and any emissive
   feeding the composer.
2. **Keep the floor mid-dark.** Floor albedo must stay above ~`#20` in sRGB. If
   the floor texture is too dark, screen light and moonlight become invisible.
   The checker palette (`#4a4452` / `#2a2630`) satisfies this; do not darken it.
3. **Scanline `fwidth` fade.** The 240 scanlines must fade out as `fwidth`
   grows, or they cause moiré at a distance. This is a required stage of the
   CRT shader, not optional polish.
4. **Wait for fonts before canvas text.** Before drawing any canvas text or
   texture (marquee, side art, bezel, HUD, attract screen), await
   `document.fonts.load(...)` for each face with a 3 s timeout fallback.
   Otherwise canvases bake in fallback fonts.
5. **Screen lights use `lookAt` along the computed screen normal.** Three.js
   lights face `-Z` by default. The `RectAreaLight` and `SpotLight` driven by
   the screen must be oriented with `lookAt` along the actual world-space screen
   normal (the bezel group is rotated `-0.2393` rad about X), not assumed axes.
6. **Graceful WebGL fallback.** If WebGL is unavailable, show a readable message
   instead of a blank page. Show a "WARMING UP THE TUBE..." cover (Press Start
   2P) that fades after the first frames.

## Components and Interfaces

### src/game — Pure simulation (no DOM, no Three.js)

**Purpose:** Own all rules, state, and simulation of the 2D shooter so it is
deterministic and property-testable.

```typescript
// state.ts — data only; see Data Models for full shapes
export type Phase = "attract" | "coinInserted" | "night" | "playing" | "gameOver";

export interface GameState {
  phase: Phase;
  score: number;
  hiScore: number;
  wave: number;        // "NIGHT n"
  lives: number;       // starts at 3
  player: Player;
  bolts: Bolt[];       // player shots, max 3
  enemyShots: Shot[];
  enemies: Enemy[];
  danger: number;      // [0,1], drives ghost-in-the-glass
  power: number;       // [0,1], brownout level
  invuln: number;      // seconds of blinking invulnerability remaining
  bannerT: number;     // "NIGHT n" banner timer
  gameOverT: number;
  rng: RngState;       // deterministic PRNG state
  time: number;        // accumulated sim time
}

// The one entry point the render loop calls.
export function step(state: GameState, input: InputCommand, dt: number): StepResult;

export interface StepResult {
  state: GameState;    // next state (new object; inputs not mutated)
  events: GameEvent[]; // side-effect requests for audio/light layers
}

export type GameEvent =
  | { kind: "coin" }
  | { kind: "shoot" }
  | { kind: "kill"; diving: boolean }
  | { kind: "skullHit" }
  | { kind: "playerHit" }
  | { kind: "waveStart"; wave: number }
  | { kind: "gameOver" }
  | { kind: "explosionFlash" }; // brief warm flash into the game image
```

**Responsibilities:** advance the simulation by `dt`; spawn and move waves,
dives, and shots; resolve collisions; update score, lives, danger, power;
produce `events`. **It never draws, never reads the clock, never touches
`Math.random` directly** (uses `state.rng`), so a given `(state, input, dt)`
always yields the same result.

```typescript
// Supporting pure modules
// collision.ts
export function aabbOverlap(a: Rect, b: Rect): boolean;
export function resolveCollisions(state: GameState): CollisionOutcome;

// scoring.ts
export function pointsFor(enemy: Enemy, diving: boolean): number; // 100/150/300, x2 diving
export function waveClearBonus(wave: number): number;             // +500 * wave

// waves.ts
export function buildFormation(wave: number): Enemy[];            // 4x8 grid
export function pickDiver(state: GameState): number | null;       // index or none
export function formationOffset(time: number): Vec2;              // sway sin(0.7t)*18, bob

// sprites.ts — pixel art as string grids; pure data + helpers (no canvas)
export const GHOST: SpriteDef;   // 10x10 mint, 2-frame wavy hem
export const BAT: SpriteDef;     // 12x7 purple, red eyes, 2-frame flap
export const SKULL: SpriteDef;   // 10x9 bone, red eyes
export const LANTERN: SpriteDef; // 11x11 player, glowing core
```

### src/game/render2d — 2D draw (reads state, DOM canvas only)

**Purpose:** Render `GameState` onto the 320×240 canvas that becomes the CRT
texture. This is the only file under `src/game/` allowed to touch the DOM; it
imports no Three.js and never mutates state.

```typescript
export interface Renderer2D {
  readonly canvas: HTMLCanvasElement;      // 320x240
  readonly ctx: CanvasRenderingContext2D;
  draw(state: GameState): void;            // background, sprites, HUD, screens, ghost face
}
export function createRenderer2D(fontsReady: Promise<void>): Renderer2D;
```

**Responsibilities:** pre-render the night-sky background once; per frame draw
twinkling stars, fog bands, the formation, dives, shots, player lantern, HUD
(SCORE / HI / NIGHT n), score popups, kill bursts; draw attract / NIGHT-banner /
GAME OVER screens; draw the ghost face into the glass at strength
`0.3 * state.danger` using radial gradients only (no canvas `filter: blur`).

### src/scene — Three.js world

**Purpose:** Build the abandoned arcade room, the hero cabinet, four dead
cabinets, the camera, and all lights.

```typescript
export interface Room { group: THREE.Group; moon: THREE.SpotLight; /* ... */ }
export function buildRoom(): Room;        // floor, back wall, EXIT sign, moonlight, ambient

export interface Cabinet {
  group: THREE.Group;
  screenMesh: THREE.Mesh;                  // the 40x30-segment bulged plane
  screenNormalWorld(): THREE.Vector3;      // for lookAt — see constraint 5
  buttons: ButtonRefs;                     // for press/pulse animation
  joystick: THREE.Object3D;
}
export function buildCabinet(opts: CabinetOptions): Cabinet; // hero or dead variant

export interface ScreenLights {
  rectArea: THREE.RectAreaLight;
  spot: THREE.SpotLight;
  marquee: THREE.RectAreaLight;
  update(sample: ScreenSample, power: number, bootLight: number, dt: number): void;
}
export function createScreenLights(cabinet: Cabinet): ScreenLights;

export interface CameraRig {
  camera: THREE.PerspectiveCamera;         // FOV 38
  setView(view: "attract" | "play"): void;
  update(mouse: Vec2, dt: number): void;   // drift + parallax + lerp
}
```

### src/crt — CRT shader and sampler

**Purpose:** Render the game texture onto the screen with the full CRT effect
stack, and sample the drawn image to drive lighting.

```typescript
export interface CrtMaterial extends THREE.ShaderMaterial {
  setFrame(time: number, power: number, glitch: number, boot: number): void;
}
export function createCrtMaterial(gameTexture: THREE.CanvasTexture): CrtMaterial;

export interface ScreenSample { color: RgbLinear; luminance: number; }
export function createScreenSampler(source: CanvasRenderingContext2D): {
  sample(): ScreenSample; // draws source into 8x6, reads pixels, averages in linear
};
```

### src/audio — synthesized sound (no files)

```typescript
export interface AudioEngine {
  start(): void;                 // must be called on first user interaction
  play(event: GameEvent): void;  // coin/shoot/kill/skullHit/playerHit/waveStart/gameOver
}
export function createAudioEngine(): AudioEngine; // master gain -> 3.8 kHz lowpass
// ambient.ts (LATER): drone, wind bed, distant creak — optional add-on
```

### src/input — device to commands

```typescript
export interface InputCommand {
  moveLeft: boolean; moveRight: boolean; fire: boolean;
  insertCoin: boolean; toggleCamera: boolean;
}
export interface InputSource { poll(): InputCommand; mousePos(): Vec2; dispose(): void; }
export function createKeyboardMouse(target: HTMLElement): InputSource;
// touch.ts (LATER): createTouch(target) — thirds move, middle fires
```

## Data Models

```typescript
// Vectors and geometry helpers (pure)
export interface Vec2 { x: number; y: number; }
export interface Rect { x: number; y: number; w: number; h: number; }
export interface RgbLinear { r: number; g: number; b: number; } // linear, 0..~N

// Deterministic PRNG so the sim is reproducible for property tests
export interface RngState { s0: number; s1: number; s2: number; s3: number; }

export type EnemyKind = "ghost" | "bat" | "skull";
export type EnemyMode = "entering" | "formation" | "diving" | "returning";

export interface Enemy {
  kind: EnemyKind;
  hp: number;              // skull = 2, else 1
  pos: Vec2;
  homeCol: number; homeRow: number; // slot in the 4x8 formation
  mode: EnemyMode;
  flashT: number;          // white-flash-on-hit timer
  fireT: number;           // per-diver aimed-shot timer
}

export interface Player {
  pos: Vec2;               // y = 214; x clamped to [10, 310]
  cooldown: number;        // fire cooldown, 0.26 s
}

export interface Bolt { pos: Vec2; }          // player shot, speed 250 px/s, up to 3
export interface Shot { pos: Vec2; vel: Vec2; kind: "aimed" | "straight"; }

export interface SpriteDef { w: number; h: number; frames: string[][]; palette: Record<string,string>; }
```

**Validation rules (enforced by the simulation, checked by property tests):**

- `player.pos.x ∈ [10, 310]` at all times.
- `0 ≤ lives`, and `phase === "gameOver"` iff `lives === 0` (after the hit that
  drops it to 0).
- `bolts.length ≤ 3`.
- `danger ∈ [0, 1]`, `power ∈ [0, 1]`.
- No enemy with `hp ≤ 0` survives a `step`.
- `hiScore` persisted to `localStorage` with try/catch; default `12340`.

## Algorithmic Pseudocode

### Pure game step

```typescript
function step(state, input, dt): StepResult
```

**Preconditions:** `state` is a well-formed `GameState`; `dt ∈ (0, 0.05]`;
`input` is a valid `InputCommand`.
**Postconditions:** returns a new `GameState` (inputs not mutated) plus an
`events` array; all Data-Model validation rules hold on the returned state.
**Loop invariants:** across every entity loop, `bolts.length ≤ 3`, no
`hp ≤ 0` enemy remains, and `player.pos.x ∈ [10, 310]`.

```pascal
ALGORITHM step(state, input, dt)
INPUT: state : GameState, input : InputCommand, dt : (0, 0.05]
OUTPUT: StepResult { state, events }

BEGIN
  ASSERT dt > 0 AND dt <= 0.05
  s      ← clone(state)          // never mutate the input
  events ← empty list

  // 1. Phase transitions
  IF s.phase = "attract" AND input.insertCoin THEN
    s.phase ← "coinInserted"; s.coinT ← 0.65; emit coin
  ELSE IF s.phase = "coinInserted" THEN
    s.coinT ← s.coinT - dt
    IF s.coinT <= 0 THEN startWave(s, 1, events)   // -> "night" banner then "playing"
  ELSE IF s.phase = "gameOver" THEN
    s.gameOverT ← s.gameOverT - dt
    IF s.gameOverT <= 0 THEN s.phase ← "attract"

  // 2. Simulate only while playing
  IF s.phase = "playing" OR s.phase = "night" THEN
    advanceBanner(s, dt)
    movePlayer(s, input, dt)                 // clamp x to [10, 310]
    tryFire(s, input, events)                // cooldown 0.26, <= 3 bolts
    moveBolts(s, dt); moveEnemyShots(s, dt)
    updateFormation(s, dt)                   // entering -> formation, sway/bob
    scheduleDives(s, dt); updateDivers(s, dt, events)
    scheduleFormationFire(s, dt)
    resolveCollisions(s, events)             // see below
    updateDanger(s)                          // ghost-in-the-glass signal
    updatePower(s, dt)                        // brownout decay; last-life random dips
    updateInvuln(s, dt)
    IF noEnemiesRemain(s) THEN
      s.score ← s.score + waveClearBonus(s.wave)
      startWave(s, s.wave + 1, events)
  END IF

  s.time ← s.time + dt
  s.hiScore ← max(s.hiScore, s.score)
  ASSERT invariants(s)       // x-range, lives>=0, bolts<=3, danger/power in [0,1]
  RETURN { state: s, events }
END
```

### Collision, scoring, lives

```pascal
ALGORITHM resolveCollisions(s, events)
BEGIN
  // Player bolts vs enemies
  FOR each bolt b IN s.bolts DO
    FOR each enemy e IN s.enemies DO
      IF aabbOverlap(rectOf(b), rectOf(e)) THEN
        e.hp ← e.hp - 1
        e.flashT ← FLASH_TIME
        remove b from s.bolts
        IF e.hp <= 0 THEN
          diving ← (e.mode = "diving")
          s.score ← s.score + pointsFor(e, diving)   // x2 when diving
          spawnScorePopup(s, e.pos); spawnKillBurst(s, e.pos)
          emit kill(diving); emit explosionFlash
          remove e from s.enemies
        ELSE
          emit skullHit            // 2-hit skull survived first hit
        BREAK
  // Enemy shots / divers vs player (only if not invulnerable)
  IF s.invuln <= 0 THEN
    IF anyEnemyShotHitsPlayer(s) OR anyDiverHitsPlayer(s) THEN
      s.lives ← s.lives - 1
      s.enemyShots ← empty            // clear enemy shots on hit
      s.invuln ← 2.4                  // blinking invulnerability
      triggerBrownout(s)              // power flicker 0.7 s (see §8 mechanic)
      emit playerHit
      IF s.lives <= 0 THEN
        s.phase ← "gameOver"; s.gameOverT ← 5.0; emit gameOver
  // Guarantee: no dead enemy remains
  ASSERT no e in s.enemies has e.hp <= 0
END
```

**Scoring:** ghosts 100, bats 150, skulls 300 (and skulls take 2 hits); a diving
enemy scores **double**. Clearing a wave adds `500 * wave`.

### Danger (ghost-in-the-glass warning)

```pascal
ALGORITHM updateDanger(s)
// A diving enemy near the player's column, approaching, raises danger.
BEGIN
  d ← 0
  FOR each enemy e WHERE e.mode = "diving" DO
    IF abs(e.pos.x - s.player.pos.x) < 70 AND approaching(e, s.player) THEN
      cand ← 1 - (s.player.pos.y - e.pos.y) / 110
      d ← max(d, clamp(cand, 0, 1))
  s.danger ← smoothToward(s.danger, d, rate = dt * SMOOTH)  // smooth fades
  ASSERT s.danger >= 0 AND s.danger <= 1
END
```

### Power / brownout

```pascal
ALGORITHM updatePower(s, dt)
BEGIN
  IF s.brownoutT > 0 THEN
    s.brownoutT ← s.brownoutT - dt
    s.power ← randomBetween(s.rng, 0.15, 1.0)   // flicker 15%..100% for 0.7 s
  ELSE IF s.lives = 1 THEN
    // Last life: machine browns out on its own (~0.6/s, 0.18 s each)
    IF s.dipT > 0 THEN s.dipT ← s.dipT - dt; s.power ← 0.15..1.0
    ELSE IF roll(s.rng) < 0.6 * dt THEN s.dipT ← 0.18
    ELSE s.power ← smoothToward(s.power, 1, dt * 10)
  ELSE
    s.power ← smoothToward(s.power, 1, dt * 10)
  s.power ← clamp(s.power, 0, 1)
END
```

The render loop reads `s.power` and `s.danger`, and the `glitch`/shake effects
tied to a hit, to dim the screen, screen-driven lights, marquee, and buttons
together — the brownout is a single gameplay-visible signal, not six unrelated
visual tweaks.

## Key Functions with Formal Specifications

### Screen-color averaging (`src/crt/screenColor.ts`)

```typescript
function sample(): ScreenSample
```

**Preconditions:** the 320×240 source canvas has been fully drawn this frame
(loop ordering guarantees this).
**Postconditions:** returns `{ color, luminance }` where `color` is the
largest-channel-normalized average in linear space and `luminance ∈ [0, 1]`; no
allocation of new typed arrays per call (reuse one 8×6 buffer — frame-budget
constraint, avoid per-frame garbage).

```pascal
ALGORITHM sampleScreenColor(source, small /* 8x6, reused */)
BEGIN
  small.ctx.drawImage(source, 0, 0, 8, 6)        // downscale
  px ← small.ctx.getImageData(0, 0, 8, 6).data   // reuse buffer
  rL ← gL ← bL ← 0
  FOR each pixel p IN px DO
    rL ← rL + srgbToLinear(p.r); gL ← gL + srgbToLinear(p.g); bL ← bL + srgbToLinear(p.b)
  n ← 48
  avg ← (rL/n, gL/n, bL/n)
  m ← max(avg.r, avg.g, avg.b, EPS)              // EPS guards divide-by-zero (NaN pitfall)
  color ← avg / m                                 // hue, normalized
  luminance ← 0.2126*avg.r + 0.7152*avg.g + 0.0722*avg.b
  RETURN { color, luminance: clamp(luminance, 0, 1) }
END
```

### Screen-driven lighting (`src/scene/screenLight.ts`) — KEY FEATURE

```typescript
function update(sample: ScreenSample, power: number, bootLight: number, dt: number): void
```

**Preconditions:** `sample` from the current frame; `power, bootLight ∈ [0, 1]`;
screen lights already oriented via `lookAt` along the world screen normal
(constraint 5).
**Postconditions:** `rectArea`, `spot`, and `marquee` intensities and the light
color are smoothed toward their targets at rate `dt * 10`; no `NaN` reaches any
intensity (constraint 1).

```pascal
ALGORITHM updateScreenLights(sample, power, bootLight, dt)
BEGIN
  // Target intensity from the drawn game image
  I ← (0.35 + sample.luminance * 5.5) * power * bootLight
  colorTarget ← sample.color          // already normalized by largest channel

  // Smooth both toward targets (dt*10) to avoid strobing
  curColor     ← lerpColor(curColor, colorTarget, dt * 10)
  curIntensity ← lerp(curIntensity, I, dt * 10)
  GUARD curIntensity finite; curIntensity ← max(curIntensity, 0)

  rectArea.color ← curColor; rectArea.intensity ← 14 * curIntensity   // lights panel + bezel
  spot.color     ← curColor; spot.intensity     ← 30 * curIntensity   // lights floor in front
  // marquee: warm, flickers like a failing tube (handled by its own timer)
END
```

The `RectAreaLight` sits 3 cm in front of the screen facing along the screen
normal; the `SpotLight` (angle 0.6, penumbra 0.7, decay 2, distance 7) aims 2 m
out and 1.6 m down so it lights the floor without blowing out the control panel,
and casts shadows (1024 map). `RectAreaLightUniformsLib.init()` must run at
startup. Explosion flashes briefly warm the game image, so the whole room pulses
when enemies die.

### Text-fitting helper (`src/game/render2d` / shared)

```typescript
function fitText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number,
                 font: string, startPx: number): number  // returns chosen px size
```

**Preconditions:** `maxWidth > 0`, `startPx > 0`, `ctx` font family loaded.
**Postconditions:** returns the largest pixel size `≤ startPx` whose
`measureText(text).width ≤ maxWidth`; `ctx.font` is left set to that size.
**Loop invariant:** every size already rejected was too wide, so the result is
the maximal fitting size.

```pascal
ALGORITHM fitText(ctx, text, maxWidth, fontFamily, startPx)
BEGIN
  size ← startPx
  WHILE size > 1 DO
    ctx.font ← size + "px " + fontFamily
    IF ctx.measureText(text).width <= maxWidth THEN RETURN size
    size ← size - 1
  RETURN 1
END
```

Used for the marquee title (0.60 m plane) and the stacked GRAVEYARD / SHIFT
attract title (matches `04-attract-title.png`).

### CRT shader stages (`src/crt/crtMaterial.ts`)

A single fragment shader applies these stages in order (brief §6). The screen
is a 40×30-segment plane bulged forward up to 1.8 cm; the game texture is a
320×240 `CanvasTexture`, sRGB, linear filtering, no mipmaps.

```pascal
ALGORITHM crtFragment(uv0, time, power, glitch, boot, gameTex)
BEGIN
  // 1. Barrel distortion -> rounded tube corners
  uv ← uv0 * 2 - 1
  uv ← uv + uv * pow(abs(uv.yx) / vec2(5.5, 4.5), 2)
  uv ← uv * 0.5 + 0.5
  IF uv outside [0,1]^2 THEN baseColor ← black      // rounded corners
  ELSE
    // 2. Glitch: horizontal tearing across 70 bands, scaled by `glitch`
    uv.x ← uv.x + tearOffset(uv.y, time, glitch)
    // 3. Chromatic aberration (0.0014 + extra*glitch) + 4-tap phosphor bleed @0.45
    col ← sampleCA(gameTex, uv, 0.0014 + glitch*K) + phosphorBleed(gameTex, uv) * 0.45
    // 4. 240 scanlines, fade as fwidth grows (moire guard); RGB aperture mask @35%
    col ← col * scanline(uv.y, fwidth(uv.y)) * apertureMask(gl_FragCoord.x)
    // 5. Vignette pow(16*u*v*(1-u)*(1-v), 0.22); 4% flicker; rolling band 5%; static +-0.016 (+glitch)
    col ← col * vignette(uv) * flicker(time) ; col ← col + static(time, glitch)
    // 6. Power-on: over ~1.4 s a bright line expands to full picture (extra bright early)
    col ← applyPowerOn(col, boot)
    // 7. Brightness so bloom triggers
    col ← col * 1.55 * power
  // 8. Glass layer on UNWARPED uv0: dark glass, diagonal highlight, warm marquee reflection,
  //    and the ghost reflection (strength 0.3 * danger)
  col ← col + glassLayer(uv0, time, marqueeRefl, ghostFace)
  RETURN clamp(col, 0.0, HUGE)        // constraint 1: never emit NaN into bloom
END
```

### Tuning deviations (r187)
Changes made while comparing the rendered CRT against the reference images
(checkpoint 12.3). The brief's barrel formula in stage 1 is unchanged.

- **Rounded picture corners (new stage 6b).** With the brief's barrel
  coefficients the edges bow by only ~1.6-2.4% near the corners, so at the play
  camera the picture read as square, unlike `03-play-night1-bats.png`. After
  stage 6 the colour is multiplied by a soft rounded-rect mask in game-texel
  space on the warped uv: radius 7 texels, soft edge 1.5 texels
  (`CORNER_RADIUS`, `CORNER_SOFT` in `src/crt/barrel.ts`).
- **Glass layer follows the tube (stage 8).** The glass layer was drawn over
  the whole plane, which left a square grey sheen in the corners. It is now
  multiplied by the same mask on the unwarped uv0, radius 12 texels, soft edge
  2 texels (`GLASS_CORNER_RADIUS`, `GLASS_CORNER_SOFT`), so the area outside
  the tube stays black as in reference 03.
- Both masks use one GLSL `cornerMask()`, mirrored by `cornerMask()` in
  `src/crt/barrel.ts` for tests.
- **Ghost in the glass lives in the CRT glass layer, not render2d (task 16.1).**
  tasks.md / Requirement 17.2 say "Renderer_2D"; the brief (§6 step 8, §8) puts
  the reflection on the glass. The face is a static `CanvasTexture`
  (`src/crt/ghostFace.ts`, 256x192, radial gradients + destination-out holes,
  no `filter: blur`) added in stage 8 at the unwarped `vUv` with strength
  `uGhost`, under the glass corner mask. So it is not barrel-warped and is not
  part of the game image or the screen-light sample. Strength
  (`src/crt/ghost.ts`): target `0.3 * danger` in night/playing, a fixed
  `0.24` (0.3 x 0.8) for the whole game over, 0 in attract; smoothed again in
  main (rise 3.5/s, fall 1.2/s) so phase changes fade.

Atmosphere (task 17.1, `src/scene/atmosphere.ts` + pure `atmosphereMath.ts`):
- **Darker corners via the film pass, not geometry or lights.** The film
  shader gained a `cornerDarken` uniform (default 0, so the brief's 45%
  vignette is unchanged when the controller is off). Enabled, the controller
  sets it to 0.18: `col *= 1 - 0.18 * smoothstep(0.5, 1.0, d)` with
  `d = |uv - 0.5| * sqrt(2)`, so the corners lose 18% and the edge midpoints
  ~7%. One extra `length` + `smoothstep` in a pass that already runs. 0.3 was
  tried first and crushed the floor in the attract view.
- **Dead-screen haunt reuses the glass material.** Each dead glass material
  gets `emissiveMap` = a shared 2x2 noise atlas (128x96 cells) and
  `emissiveIntensity` 0 at creation, so the shader variant is fixed and
  haunts only move uniforms (intensity, map offset, map swap between two
  textures of the same kind). The face atlas is the noise at 45% with
  `drawGhostFace()` (from `src/crt/ghostFace.ts`) added on top, so the face
  sits under the static in the upper left of the glass, as on the hero.
  Peak emissive: static 0.07, face 0.2 (0.22 / 0.42 lit the KRAKEN screen
  like a working TV). Face haunts run 0.7-1.15 s with the face showing only in
  the middle 70% (< 0.81 s); static-only haunts run 0.3-0.8 s.
- **EXIT buzz:** 2-4 off pulses over 0.2-0.6 s, every 6-20 s; "off" is 4% of
  base (a dying tube keeps a faint glow) for both the face emissive and the
  PointLight. No buzz sound.
- **Moon:** `base * (0.55 + 0.45 n(t))`, `n` = weighted sines with periods
  23 / 37 / 59 s.

Screen-driven lighting (task 13.4 / checkpoint 13.5):

- **Screen SpotLight aim: kept at the brief's values** (angle 0.6, penumbra
  0.7, target 2 m out along the normal and 1.6 m down, `30 * I`). The screen
  normal tilts 13.7° up, so this aim puts the cone axis 30.6° below horizontal.
  The panel's front edge sits in the penumbra (0.45 rad off-axis, 0.18 rad is
  full strength) and the buttons (0.63 rad) and joystick (0.76 rad, it is off to
  the side at x = -0.17) are outside the cone, so they cast no spot shadows.
  Alternatives tried in the play view:
  - Less down offset (1.0-1.2 m) raises the axis to 16-21° below horizontal,
    which moves the cone *away* from the panel (the panel lies below the axis).
  - A wider cone (0.7, 0.75, 0.85) or a steeper aim (2.0 m down) puts the
    buttons/joystick inside, but the panel is ~0.3 m from the spot versus
    ~1.8 m for the floor (inverse-square ratio ~36x), so at `30 * I` the panel
    blows out to white and the buttons wash out. Already at 0.7 rad the panel
    is white across the button row.
  With the brief's values the panel is lit soft purple by the RectAreaLight,
  with one hot spot on its front edge as in `01-attract-row.png`; the floor
  gets a pool of screen light in front of the machine, and the panel's own
  shadow (cast by the spot) darkens the floor right at the cabinet's foot.
  **Decision (checkpoint 13.5): the brief's spot values are kept** (angle 0.6,
  penumbra 0.7, 2 m out / 1.6 m down, `30 * I`), and no light is added (brief
  §12 lists the only lights to use). Consequence: joystick/button spot shadows
  on the panel are minimal, because the panel lies outside the cone (only its
  front edge is in the penumbra). Floor shadows cast by the panel and cabinet
  work as intended.
- **Screen light on the dead machines: none visible, no change made**
  (checkpoint 13.5). A/B shots with the screen RectAreaLight and spot hidden
  (attract view and a close view of the x = -0.95 machine) are identical on
  the neighbours' orange edges, panels and glass. Cause: the RectAreaLight is
  a one-sided plane facing +Z along the screen normal, and the neighbours sit
  0.95 m to the side at almost the same depth (z offset 0.02-0.09 m), so
  their front faces are coplanar with the emitter and their inner side faces
  are at ~70-90° to its normal; the spot's cone (axis 30.6° below horizontal,
  half-angle 0.6 rad) points at the floor, about 58° away from them. Raising
  either gain enough to show on the neighbours blows out the hero panel
  (spot x20 test: panel white, neighbours unchanged), and brief §12 rules out
  adding a light. The floor pool in front of the hero (z ≈ 0.9-2.5 m) is
  clearly screen-coloured; it is below the attract camera's frame, which
  meets the floor at the cabinets' feet. Known gap versus brief §4 ("the hero
  machine's light falls on them") and `01-attract-row.png`.
- **bootLight follows the CRT power-on.** `bootLight = bootLightLevel(boot)`
  (`src/crt/barrel.ts`): the visible picture fraction of the 1.4 s reveal times
  its brightness boost, capped at 1 (about 0.03 at the thin line, 0.46 halfway,
  1 from ~85% on), instead of a linear 1 s ramp. It only moves toward 1.
- **Screen sampled every 2nd frame.** The 320x240 game canvas is a GPU-backed
  2D canvas, so `drawImage` into the 8x6 read-back canvas forces a GPU
  readback (Chromium logs "GPU stall due to ReadPixels"). Measured in headless
  Chromium: ~1.1 ms per read from a GPU canvas vs ~0.02 ms from a CPU canvas.
  `main.ts` now samples on even frames and reuses the last sample in between.
  The lights smooth at `dt * 10` (~0.1 s), so the hold is not visible, and a
  0.15 s explosion flash still spans several samples (the spot color was seen
  swinging warm, `e0b5ff` -> `f1b0d9`, during play).
User-approved deviations (post-v1, Requirements 24–26). These come from the
user, who wrote the brief, and override it:

- **Brief §12 light list extended (Requirement 25.1).** Two shadowless
  PointLights (Edge_Lights, range 0.8 m) are added just inside the screen's
  left and right edges. This supersedes the checkpoint 13.5 decision above
  that "no light is added". No new shadow maps; the listed sizes (moon 2048,
  screen spot 1024) are unchanged.
- **Bloom is no longer a single fixed value (Requirement 25.9).** Strength
  0.55 / radius 0.65 in attract blend to 0.7 / 0.8 in play via Play_Progress.
  Threshold stays 0.82.
- **Kill flash capped at 8% (Requirement 24).** The 0.6-alpha warm overlay
  (Requirement 9.9) is replaced by an 8% overlay; the room pulse is now an
  explicit red tint of the screen lights. The sampler note above (spot colour
  swinging warm during a 0.15 s explosion flash) no longer describes the
  room pulse.
- **Hero panel has one FIRE button (Requirement 26).** Brief §4 and the
  reference screenshots show purple / green / orange buttons. The hero now has
  the joystick, one green FIRE button (cap radius 0.022) and the 1P button;
  the dead machines keep three buttons. Checkpoint 23.4 compares against
  `02`/`03` expecting this difference.

### Cabinet geometry builder (`src/scene/cabinet.ts`)

```typescript
function buildCabinet(opts: CabinetOptions): Cabinet
```

Builds the machine from code — **no loaded model** (original art only, §12).

```pascal
ALGORITHM buildCabinet(opts)
BEGIN
  // Side panels: extrude 2D side profile (z,y), 3 cm thick, small bevel; inner faces x=+-0.31
  profile ← [(-0.40,0)(-0.40,1.86)(0.23,1.86)(0.23,1.62)(0.09,1.585)
             (0.205,1.115)(0.37,1.015)(0.37,0.955)(0.205,0.895)(0.205,0)]
  sides   ← extrude(profile, depth=0.03, bevel=small)
  applyMaterial(sides.flat, sideArtCanvas(opts.colors))     // dark purple diagonal + stripes + ghosts
  applyMaterial(sides.edges, tMolding("#ff6a1a", rough=0.32))

  body    ← boxes(core, lowerFront, marqueeHousing, slantBand) with laminate "#0c0a10"
  marquee ← plane(0.60, 0.206) at (y=1.74, z=0.2315)
            texture ← marqueeCanvas("GRAVEYARD SHIFT" in Creepster, fitText,
                                    gradient #ffe08a->#ff5a12, "* 1 PLAYER *" mint)
            emissiveMap ← texture, emissiveIntensity = 1.9

  bezelGroup ← group at (0, 1.35, 0.1475) rotX(-0.2393)     // screen tilts back
  bezel   ← glossyBlack(0.62 x 0.484) with rounded-rect hole 0.47x0.355 r0.02
            + printed orange/purple frame + "ONE COIN . THREE LIVES . NO ESCAPE"
  tube    ← recessedBox(0.07, BackSide)
  screen  ← plane(0.47, 0.355, segments 40x30) bulged +1.8 cm center, 4 cm behind bezel
  attach CrtMaterial to screen
  record screenNormalWorld()  // computed from bezelGroup orientation (constraint 5)

  panelGroup ← group at (0, 1.065, 0.2875) rotX(+0.545)
  panel   ← slab(0.68 x 0.025 x 0.193) + art plane (stripes, mint joystick ring, MOVE/FIRE/1P)
  joystick← baseDisc + chromeShaft + glossyRedBall (tilts +-0.38 rad with input)
  buttons ← [purple #8a3cff, green #2bff9a, orange #ff7a1a] glossy, inner-lit
            greenFire presses 4 mm + lights while firing; attract pulses in sequence
  start1P ← small white button at (0.25, -0.055)

  coinDoor← brushedMetalBox(0.20 x 0.24) at y=0.62 + two red "25c" slots + red point light

  IF opts.variant = "dead" THEN
    unlit marquee (NEBULA 9 / KRAKEN / ORBITAL / DUNGEON), dark glossy glass screen, yawed + z-offset
  RETURN Cabinet { group, screenMesh: screen, screenNormalWorld, buttons, joystick }
END
```

Four dead machines are built with the same function at `x = ±0.95, ±1.9`,
slightly yawed, matching the flanking cabinets in `01-attract-row.png`.

## User-requested changes (post-v1)

After v1 (tasks 1–19) was complete, the user, who also wrote the design brief,
requested three changes. **They come directly from the brief's author and
override the brief where they conflict** (brief §4 three-button panel, §8 kill
flash as written in Requirement 9.9, §12 "use only the listed lights", and the
three buttons visible in `02-play-night1-ghosts.png` /
`03-play-night1-bats.png`). Requirements 24–26 capture them; tasks 20–24
implement them.

```mermaid
graph LR
  SIM[step events] -->|explosionFlash| R2D[render2d: 8% warm overlay]
  SIM -->|kill / skullHit| PULSE[lights.pulse]
  SIM -->|playerHit| HIT[red hit flash + glitch + brownout, unchanged]
  SAMP[screenColor sample] --> SL[screenLight.update]
  PULSE --> SL
  SL --> RECT[screen RectAreaLight]
  SL --> SPOT[screen SpotLight]
  SL --> EDGE[Edge_Lights L/R, new]
  GAME[320x240 game canvas] --> HALOTEX[40x30 halo canvas]
  HALOTEX --> HALO[screenHalo plane, additive]
  RIG[camera rig playProgress] --> BLOOM[renderer.setBloomBlend]
```

### Change A — toned-down kill flash, red room pulse (Requirement 24)

**Components touched:** `src/game/render2d.ts` (`drawExplosionFlash`), new pure
helper `src/game/killFlash.ts`, `src/scene/screenLightMath.ts` (pulse math),
`src/scene/screenLight.ts` (`pulse()` + tint in `update`), `src/main.ts`.

The warm overlay stays (it still marks a kill on the image) but is capped at
8% and fades in 0.15 s. The old overlay (up to 0.6 alpha) was also what made
the room pulse, through the sampler. At 8% the sampled colour barely moves, so
the room pulse is added explicitly in the light update instead. Player hits
keep the strong red wash (`hitFlash`), glitch, shake, and brownout
(Requirement 17.3); `playerHit` does not call `pulse()`.

```typescript
// src/game/killFlash.ts (pure, no DOM)
export const KILL_FLASH_MAX_ALPHA = 0.08;
export const KILL_FLASH_DURATION = 0.15;          // s
export function pokeKillFlash(level: number): number;          // -> 1
export function decayKillFlash(level: number, dt: number): number; // level - dt/0.15, floored at 0
export function killFlashAlpha(level: number): number;         // clamp(level,0,1) * 0.08, NaN -> 0

// src/scene/screenLightMath.ts (pure)
export const PULSE_DURATION = 0.25;               // s
export const PULSE_COLOR_MIX = 0.25;              // toward #ff3b2a
export const PULSE_INTENSITY_GAIN = 0.15;
export function pulseFactor(remaining: number): number;        // s = clamp(remaining/0.25,0,1); s*s
export function tintToward(base: RgbLinear, red: RgbLinear, f: number, out: RgbLinear): RgbLinear;
export function pulseIntensityScale(f: number): number;        // 1 + 0.15 * clamp(f,0,1)

// src/scene/screenLight.ts
export interface ScreenLights {
  // ...existing rectArea, spot, marquee, update
  edgeLeft: THREE.PointLight; edgeRight: THREE.PointLight;     // Change B
  pulse(): void;                                               // restart the Room_Pulse
}
```

```pascal
PROCEDURE pulse()
  pulseRemaining ← PULSE_DURATION          // retrigger restarts, never stacks above 1
END PROCEDURE

ALGORITHM updateScreenLights(sample, power, bootLight, dt)   // additions in bold order
BEGIN
  ... existing smoothing of curColor / curIntensity (unchanged) ...
  pulseRemaining ← max(0, pulseRemaining - dt)
  f      ← pulseFactor(pulseRemaining)                        // ∈ [0,1]
  outCol ← tintToward(curColor, RED_LINEAR, PULSE_COLOR_MIX * f, scratchColor)
  k      ← pulseIntensityScale(f)                             // ∈ [1, 1.15]
  rectArea.color ← outCol; rectArea.intensity ← 14 * curIntensity * k
  spot.color     ← outCol; spot.intensity     ← 30 * curIntensity * k
  edgeL/R.color  ← outCol; edgeL/R.intensity  ← EDGE_GAIN * curIntensity * k
  // marquee light untouched by the pulse (Req 24.8)
END
```

> **Tint superseded by Fix D.2 (Requirement 27.10):** `tintToward(..., 0.25 f)`
> becomes `tintTowardTwo` (0.20 f toward `#fff1e6`, 0.08 f toward `#ff3b2a`).

**Preconditions:** `dt ≥ 0`; `RED_LINEAR` is `#ff3b2a` converted once to linear
at module load. **Postconditions:** `f ∈ [0,1]`; `f = 0` once 0.25 s have
passed since the last `pulse()`; the smoothed state (`curColor`,
`curIntensity`) is never written by the tint, so the pulse cannot accumulate;
`scratchColor` is reused (no per-frame allocation). Because `curIntensity`
already includes `power`, the pulse dims with a brownout.

`main.ts`: for each event, `kill` or `skullHit` → `lights.pulse()`;
`explosionFlash` → `r2d.flash()` (now `pokeKillFlash`).

### Change B — glow in the play view (Requirement 25)

**Components touched:** `src/scene/screenLight.ts` (Edge_Lights), new
`src/crt/screenHalo.ts` + pure `src/crt/haloMath.ts`, `src/scene/renderer.ts`
(`setBloomBlend`) + pure `bloomForProgress` in new `src/scene/glowMath.ts`,
`src/scene/camera.ts` + `src/scene/cameraMath.ts` (`playProgress`),
`src/main.ts`.

**Edge_Lights.** Two `PointLight`s, `distance 0.8`, `decay 2`,
`castShadow false`, created once in `createScreenLights` (added at start so the
material shader variant never changes at runtime). Positions are computed once
from the static cabinet: screen-local points `(±0.205, 0, 0)` (3 cm inside the
0.235 half-width) → `screenMesh.localToWorld` → `+ 0.05 × screenNormalWorld()`.
That puts them 1 cm in front of the bezel plane, 10 cm from the side-panel
inner faces (`x = ±0.31`) and below the marquee housing, which is where the
spill is wanted. Colour and intensity come from the same smoothed values as the
other screen lights: `EDGE_GAIN × I` (default `EDGE_GAIN = 0.5`, a named
constant; final value 0.4, see "Tuned at checkpoint 21.9" below), NaN/negative
guarded to 0.

**Screen_Halo** (`src/crt/screenHalo.ts`):

```typescript
export const HALO_WIDTH = 0.04;        // m past the opening edge (bezel border is 0.065-0.075)
export const HALO_GAIN = 0.6;          // tuned at checkpoint 21.6
export const HALO_TEX = { w: 40, h: 30 } as const;
export interface ScreenHalo {
  mesh: THREE.Mesh;                    // child of bezelGroup, z just in front of the bezel face
  refresh(): void;                     // drawImage(game canvas -> 40x30 canvas); needsUpdate
  setFrame(power: number, bootLight: number): void;
}
export function createScreenHalo(gameCanvas: HTMLCanvasElement): ScreenHalo;

// src/crt/haloMath.ts (pure mirror of the GLSL, for tests)
export function sdRoundRect(px: number, py: number, hx: number, hy: number, r: number): number;
export function haloFalloff(d: number, width: number): number; // d<=0 -> 0; else (1 - d/width)^2 clamped; NaN -> 0
export function haloSampleUv(px: number, py: number, out: { u: number; v: number }): { u: number; v: number };
```

The halo plane is `(0.47 + 2W) × (0.355 + 2W)` and sits 1–2 mm in front of the
bezel face in `bezelGroup`. `ShaderMaterial` with `AdditiveBlending`,
`depthWrite: false`, `transparent: true`, `toneMapped: true`.

```pascal
ALGORITHM haloFragment(p, haloTex, power, bootLight)   // p = plane-local metres
BEGIN
  d   ← sdRoundRect(p, halfSize = (0.235, 0.1775), r = 0.02)   // >0 outside the opening
  w   ← IF d <= 0 THEN 0 ELSE pow(clamp(1 - d / HALO_WIDTH, 0, 1), 2)
  uv  ← (clamp(p, -halfSize, halfSize) / (2*halfSize)) + 0.5   // nearest opening point
  col ← texture(haloTex, uv).rgb * w * HALO_GAIN * clamp(power*bootLight, 0, 1)
  RETURN clamp(col, 0, 4)                                       // finite, no NaN into bloom
END
```

The 40×30 halo canvas is drawn from the game canvas by one bilinear
`drawImage` (the 8× downscale plus linear magnification gives the blur; no
canvas `filter`). It is a canvas→canvas copy with no `getImageData`, refreshed
on the same even-frame cadence as the sampler.

**Play_Progress and bloom blend.**

```typescript
// cameraMath.ts
export function stepPlayProgress(p: number, view: CameraView, dt: number): number;
// target = view === "play" ? 1 : 0; p + (target - p) * expLerpFactor(VIEWS[view].lerpRate, dt); clamp [0,1]; NaN -> target
// camera.ts: CameraRig gains `readonly playProgress: number`; snap() sets it to the target exactly.

// glowMath.ts
export const BLOOM_ATTRACT = { strength: 0.55, radius: 0.65 } as const;
export const BLOOM_PLAY    = { strength: 0.7,  radius: 0.8  } as const;
export function bloomForProgress(p: number, out: { strength: number; radius: number }): typeof out;
// q = clamp(p,0,1) (NaN -> 0); out = lerp(ATTRACT, PLAY, q)

// renderer.ts: SceneRenderer gains setBloomBlend(p: number): void  // writes bloomPass.strength/radius; threshold stays 0.82
```

Because Play_Progress uses the same lerp rate as the camera glide, the bloom
rises as the camera moves in and falls as it leaves, with no step. The `C`
camera toggle and the game-over return to attract use the same path.

**Not washed out.** The halo is only outside the opening, so the picture itself
is unchanged; the bloom increase is +0.15 strength with threshold 0.82 kept, so
only the already-bright CRT and marquee bloom more. Gains are tuned against
`02`/`03` at checkpoint 21.6 with before/after shots.
> **Partly superseded by "Playtest fixes (feature brief 2 §0)"
> (Requirement 27):** the halo no longer samples the game image, and the bloom
> threshold and play-view values below are replaced. See "Tuning-deviation
> notes superseded by these fixes".

**Tuned at checkpoint 21.9** (before/after shots `shots/21-before-*` /
`shots/21-after-*`, close-up `?cam=0.10,1.53,1.12,0.02,1.27,0.12` and the
settled glide):
- `EDGE_GAIN = 0.4` (not the 0.5 default). Edge_Lights at screen-local
  `x = ±0.205`, `+0.05 m` along the normal (world `(±0.205, 1.362, 0.155)`),
  `distance 0.8`, `decay 2`, no shadows. Typical play intensity ≈ 0.27–0.33.
  At 0.5 the orange side-panel moldings were near clipping (mean ≈ 192 sRGB
  in the molding patch); at 0.35 the spill was weaker on the marquee-housing
  underside. 0.4 gives molding ≈ 155–165 (before: 50–70), the printed bezel
  frame clearly lit, and the marquee-housing underside and the molding up to
  the marquee lit (checked with a look-up camera, lights on vs hidden).
  Small orange specular glints appear on the glossy molding bevel level with
  the lights; they are orange, not white, and read as screen reflections.
- Screen_Halo: `HALO_WIDTH = 0.04 m`, `HALO_GAIN = 0.6` (unchanged),
  `(1 - d/W)²` falloff, plane 0.55 × 0.435 at `z = +1.5 mm` in the bezel
  group, 40×30 texture (`imageSmoothingQuality "high"`), output clamped to
  `[0, 4]`. The dark rim between opening and printed frame went from ≈ 7 to
  ≈ 62 (mean sRGB) and takes the picture's purple.
- Bloom: attract 0.55 / 0.65, play 0.7 / 0.8, threshold 0.82. The screen
  interior brightened only ≈ 85 → 96 mean (still legible, no white
  blow-out). Play_Progress follows the view even with the dev `?cam` fixed
  camera, so close-up debug shots use play bloom.
- Attract view: unchanged within noise except the hero screen area
  (≈ 125 → 136 mean), since Play_Progress = 0 keeps attract bloom.

### Change C — simplified hero control panel (Requirement 26)

**Components touched:** `src/scene/cabinetParts.ts` (layout constants),
`src/scene/cabinet.ts` (`CabinetOptions.panelLayout`, button set, panel art,
pulse order), `src/scene/arcade.ts` (pass the layout when building machines).

```typescript
export type PanelLayout = "fire-only" | "three-button";
export interface CabinetOptions { /* ... */ panelLayout?: PanelLayout } // default: hero -> "fire-only", dead -> "three-button"
export const PANEL_FIRE_ONLY = { fireX: 0.10, capRadius: 0.022, ringRadius: 0.0265 } as const;
// Cabinet.buttons: { green: ButtonRef; start: ButtonRef; purple?: ButtonRef; orange?: ButtonRef }
export function pulseOrderFor(layout: PanelLayout): readonly ("purple"|"green"|"orange"|"start")[];
// "fire-only" -> ["green", "start"]; "three-button" -> ["purple","green","orange","start"]
```

```pascal
IF layout = "fire-only" THEN
  buttons ← { green: makeButton(fireX, rowZ, GREEN, capRadius, ringRadius), start: start1P }
  art     ← panelArt(joystickRing + "MOVE" under joystick, "FIRE" under fireX, "1P"); nothing at x = 0 / 0.14
  pulse   ← attractPulse(time, i, 2) over [green, start]       // alternating two slots, 0.32 s each
ELSE
  existing three-button panel, art, and 4-slot pulse (unchanged)
fire press 4 mm + FIRE_LIT_EMISSIVE apply to `buttons.green` in both layouts
```

The hero and dead cabinets now need two panel-art textures and two button-cap
geometries (one extra of each, built once).
**Tuned at checkpoint 22.6:** `fireX` is `0.07` (the old middle-button slot), not
`0.10`. At 0.10 the button sat close to the orange stripes and the left half of
the panel looked empty. At 0.07 the FIRE button sits under the screen centre,
the same place as the green button on the dead machines.

### Additional pure helpers and where they are tested

| Helper | File | Test file |
|---|---|---|
| `pokeKillFlash`, `decayKillFlash`, `killFlashAlpha` | `src/game/killFlash.ts` | `killFlash.test.ts` |
| `pulseFactor`, `tintToward`, `pulseIntensityScale` | `src/scene/screenLightMath.ts` | `screenLightMath.test.ts` |
| `edgeIntensity` (`EDGE_GAIN × I`, guarded) | `src/scene/screenLightMath.ts` | `screenLightMath.test.ts` |
| `sdRoundRect` (`haloFalloff`, `haloSampleUv` removed by Fix D.1) | `src/crt/haloMath.ts` | `haloMath.test.ts` |
| `stepPlayProgress` | `src/scene/cameraMath.ts` | `cameraMath.test.ts` |
| `bloomForProgress` | `src/scene/glowMath.ts` | `glowMath.test.ts` |
| `pulseOrderFor`, `attractPulse` | `src/scene/cabinetParts.ts` | `cabinetParts.test.ts` |

## Playtest fixes (feature brief 2 §0)

`docs/feature-brief-2.md` §0 lists three problems the owner found playing the
build after tasks 1–23. Requirement 27 captures them; task 24 implements them.
Only §0 is in scope here. §1–§8 of that brief (creeping darkness, the
`src/atmosphere/config.ts` file, etc.) will be specified in a later pass.

```mermaid
graph LR
  SL[screenLight.update] -->|smoothed color, I| HALO[screenHalo.setFrame]
  RIG[camera rig playProgress] --> HALO
  RIG --> BLOOM[renderer.setBloomBlend, threshold 0.9, play cap 0.6/0.7]
  HALO -->|glowFalloff two-part, no texture| ADD[additive plane around opening]
  SIM[kill / skullHit] --> PULSE[lights.pulse]
  PULSE -->|20% warm white + 8% red, x1.15, 0.25 s| SL
  R2D[render2d title #ffd27a -> #e8500f] --> CRT[crtMaterial soft knee 0.8 -> 1.25]
  CAB[cabinet marquee emissive 1.15, blur 14] --> BLOOM
  CRT --> BLOOM
```

### Fix D.1 — featureless screen glow (Requirement 27.1–27.9)

**Problem.** The Change B halo sampled a 40×30 copy of the game canvas, so
enemies entering at the top and sides appeared as smeared ghosts on the bezel.

**Components touched:** `src/crt/haloMath.ts` (new two-part falloff, view gain,
level), `src/crt/screenHalo.ts` (no texture; new `setFrame` signature),
`src/main.ts` (wiring), `src/scene/screenLight.ts` (expose the smoothed color
and intensity read-only).

```typescript
// src/crt/haloMath.ts (pure; mirrors the GLSL)
export const GLOW_NEAR_WIDTH = 0.08;   // m, near falloff reaches 0
export const GLOW_FAR_WIDTH = 0.25;    // m, far falloff reaches 0
export const GLOW_FAR_WEIGHT = 0.15;   // share of the far part at the edge
export const GLOW_ATTRACT_GAIN = 0.35; // Glow_View_Gain at Play_Progress 0
export const GLOW_GAIN = 0.25;         // scales I (≈ 0.35..6) into halo units; tuned at 24.7 (was 0.12)
export const GLOW_MAX = 4;             // output clamp
// sdRoundRect unchanged. haloFalloff and haloSampleUv are removed with the texture path.
export function glowFalloff(d: number): number;
//   d not > 0 (incl. NaN) -> 0
//   near = smooth(1 - d / GLOW_NEAR_WIDTH); far = smooth(1 - d / GLOW_FAR_WIDTH)
//   smooth(t) = t' * t' with t' = clamp(t, 0, 1)
//   return (1 - GLOW_FAR_WEIGHT) * near + GLOW_FAR_WEIGHT * far       // = 1 at d -> 0+
export function glowViewGain(p: number): number;
//   q = clamp(p, 0, 1) (NaN -> 0); GLOW_ATTRACT_GAIN + (1 - GLOW_ATTRACT_GAIN) * q
export function glowLevel(intensity: number, p: number): number;
//   finite, >= 0: clamp(finiteOr(intensity, 0), 0, ∞) * GLOW_GAIN * glowViewGain(p), capped at GLOW_MAX

// src/crt/screenHalo.ts
export interface ScreenHalo {
  mesh: THREE.Mesh;
  setFrame(color: THREE.Color, intensity: number, playProgress: number): void; // copies into uniforms
}
export function createScreenHalo(): ScreenHalo;   // no game-canvas argument, no refresh()

// src/scene/screenLight.ts additions
export interface ScreenLights { /* ... */ readonly glowColor: THREE.Color; readonly glowIntensity: number }
// glowColor is the smoothed screen color (before the Room_Pulse tint);
// glowIntensity is the smoothed I (already includes power × bootLight).
```

```pascal
ALGORITHM glowFragment(p, uColor, uLevel)          // p = plane-local metres
BEGIN
  d    ← sdRoundRect(p, halfSize = (0.235, 0.1775), r = 0.02)   // > 0 outside the opening
  IF NOT (d > 0) THEN RETURN vec3(0)                             // zero inside (27.3), NaN-safe
  near ← clamp(1 - d / 0.08, 0, 1);  near ← near * near
  far  ← clamp(1 - d / 0.25, 0, 1);  far  ← far * far
  w    ← (1 - 0.15) * near + 0.15 * far                          // Glow_Falloff ∈ [0,1]
  col  ← max(uColor, 0) * uLevel * w                             // uLevel = glowLevel(I, playProgress)
  RETURN clamp(col, 0, GLOW_MAX)
END
```

**Preconditions:** `uColor` is the smoothed screen color (finite; the light
update already guards NaN); `uLevel = glowLevel(I, playProgress)` is computed on
the CPU, so the shader receives a finite value. **Postconditions:** output is 0
for every `d ≤ 0`; `w` is 1 as `d → 0⁺`, ≤ 0.15 for `d ≥ 0.08`, 0 for
`d ≥ 0.25`, and non-increasing in `d` (both parts are non-increasing and the
weights are non-negative).

**Geometry.** The plane grows to `(0.47 + 2·0.25) × (0.355 + 2·0.25)` =
0.97 × 0.855 m, still at `z = +1.5 mm` in the bezel group, so the far part
extends past the 0.62 × 0.484 bezel over the side-panel fronts and into the
dark air. `depthTest` stays on, so the side panels and marquee housing occlude
the parts behind them; `depthWrite: false`, `AdditiveBlending`, `toneMapped:
true`. The texture uniform, the 40×30 canvas, and the per-sampler-tick
`refresh()` are deleted, which also removes one canvas copy per two frames.
Draw calls are unchanged (one plane).

**Edge_Lights** stay as in Change B (Requirement 27.8).

### Fix D.2 — kill pulse mostly white (Requirement 27.10–27.13)

**Components touched:** `src/scene/screenLightMath.ts`, `src/scene/screenLight.ts`.

```typescript
// src/scene/screenLightMath.ts
export const PULSE_WHITE_HEX = 0xfff1e6;
export const PULSE_WHITE_MIX = 0.20;
export const PULSE_COLOR_HEX = 0xff3b2a;  // unchanged
export const PULSE_COLOR_MIX = 0.08;      // was 0.25
export const PULSE_INTENSITY_GAIN = 0.15; // unchanged; PULSE_DURATION 0.25 unchanged
export function tintTowardTwo(
  base: RgbLinear, white: RgbLinear, red: RgbLinear, f: number, out: RgbLinear,
): RgbLinear;
// t = clamp(f, 0, 1) (NaN -> 0); a = PULSE_WHITE_MIX * t; b = PULSE_COLOR_MIX * t
// out = base + a·(white - base) + b·(red - base)   // per channel; out may alias base
```

Since `a + b ≤ 0.28 < 1`, the result is a convex blend of `base`, `white`, and
`red`, so every channel stays between the smallest and largest of the three.
`screenLight.update` replaces `tintToward(cur, RED, 0.25 f)` with
`tintTowardTwo(cur, WHITE_LINEAR, RED_LINEAR, f, scratch)`; both target colors
are converted to linear once at module load. `tintToward` stays exported (still
unit-tested) but is no longer used by the update. Intensity scaling, decay,
the marquee light exclusion, and the `playerHit` path are unchanged.

### Fix D.3 — restrained glow on titles and signs (Requirement 27.14–27.23)

**Components touched:** `src/scene/cabinetParts.ts` + `src/scene/cabinet.ts`
(marquee), `src/game/render2d.ts` (attract title, moon), new pure
`src/crt/toneMath.ts` + `src/crt/crtMaterial.ts` (Soft_Knee),
`src/scene/glowMath.ts` + `src/scene/renderer.ts` (bloom), `src/scene/room.ts`
(EXIT sign) and `src/scene/cabinet.ts` (coin slots, lit buttons) as needed.

**Marquee.** `MARQUEE.emissiveIntensity` 1.9 → 1.15. The title is drawn as one
glow pass then one crisp pass:

```pascal
ctx.fillStyle   ← gradient(titleTop, titleBottom)          // marquee colors unchanged
ctx.shadowColor ← rgba(glow, MARQUEE_GLOW.alpha = 0.55)
ctx.shadowBlur  ← MARQUEE_GLOW.blur = 14                     // was size·0.35 ≈ 30
fillText(title)
ctx.shadowBlur  ← 0
fillText(title)                                              // sharp edge on top (was a second 0.12·size blur)
```

`MARQUEE_GLOW = { blur: 14, alpha: 0.55 } as const` lives in `cabinetParts.ts`
beside `MARQUEE`. The blur is in marquee-canvas pixels at the current canvas
resolution.

**Attract title.** `render2d.ts` `TITLE_TOP` → `#ffd27a`, `TITLE_BOTTOM` →
`#e8500f`. The cached gradients pick up the new constants; nothing else changes
in `drawTitleWord`.

**Soft_Knee** (`src/crt/toneMath.ts`, pure; mirrored in GLSL):

```typescript
export const KNEE = 0.8;
export const KNEE_CEILING = 1.25;
export function softKnee(x: number, knee = KNEE, ceiling = KNEE_CEILING): number;
// x' = finite and > 0 ? x : 0
// x' <= knee -> x'
// else e = x' - knee; c = ceiling - knee; knee + e * c / (c + e)     // C¹ at knee, < ceiling
export function softKneeScale(peak: number): number;
// peak' = guarded as above; peak' <= KNEE -> 1; else softKnee(peak') / peak'
```

```pascal
// crtMaterial.ts fragment, just before the existing clamp(col, 0, 8)
col  ← max(col, vec3(0))                      // also maps NaN-producing negatives to 0
m    ← max(col.r, max(col.g, col.b))
IF m > KNEE THEN
  e   ← m - KNEE;  c ← KNEE_CEILING - KNEE
  col ← col * ((KNEE + e * c / (c + e)) / m)   // same factor on all channels: hue kept
END IF
col  ← clamp(col, 0, 8)                       // existing guard
```

**Postconditions:** identity for peak ≤ 0.8; the compressed peak is continuous
and strictly increasing in the input peak, with slope 1 at the knee, and
always < 1.25; the scale factor is in `(0, 1]`. Applying it on the brightest
channel keeps hue, so the orange title does not drift toward yellow. Midtones
(the play field, sprites below 0.8) are untouched, so the picture is not
hazier.

**Bloom.**

```typescript
// glowMath.ts
export const BLOOM_THRESHOLD = 0.9;                              // was 0.82
export const BLOOM_ATTRACT = { strength: 0.55, radius: 0.65 } as const; // unchanged
export const BLOOM_PLAY    = { strength: 0.6,  radius: 0.7  } as const; // was 0.7 / 0.8 (brief cap)
// bloomForProgress unchanged; renderer.ts BLOOM.threshold reads BLOOM_THRESHOLD
```

**Other emissives.** At checkpoint 24.7 the EXIT sign (`room.ts`), the coin-slot
glow (`coinBase` in `cabinet.ts`), the lit FIRE/start buttons
(`FIRE_LIT_EMISSIVE` and the attract pulse level), and the game-screen moon
(`render2d.ts`) are checked from both views. Any that still blooms into a blob
after the threshold change has its emissive intensity (or drawn moon
brightness) lowered by the smallest step that restores a visible outline. The
chosen values are recorded under "Tuned at checkpoint 24.7" below.

**Tuned at checkpoint 24.7** (before/after shots `shots/24-before-*` /
`shots/24-after-*`: attract at 3 s, close-up
`?cam=0.10,1.53,1.12,0.02,1.27,0.12` 4.5 s after Enter, natural play view
14 s / 16.5 s after Enter with the formation entering from the top and
sides, `24-after-play-close-nohalo` with the halo hidden, and
`24-after-pulse-off/-on` with `lights.pulse()` held on):
- `GLOW_GAIN = 0.25` (the 0.12 default was too faint). In play the smoothed
  `I` is ≈ 0.55–0.65 and the smoothed color is a bright lilac (sRGB ≈
  `#e0b0ff`), so 0.12 gave `uLevel` ≈ 0.064 and the glow was barely
  visible. 0.4 washed the printed orange/blue frame lines on the bezel out
  to lilac. 0.25 (`uLevel` ≈ 0.13) gives a soft lilac glow on the bezel
  and a faint glow in the dark air past the side panels, with the frame
  lines still clearly orange and blue.
- `GLOW_ATTRACT_GAIN = 0.35` (unchanged). In the attract view the glow is a
  thin rim around the hero screen and adds no visible haze.
- `GLOW_NEAR_WIDTH 0.08`, `GLOW_FAR_WIDTH 0.25`, `GLOW_FAR_WEIGHT 0.15`,
  `GLOW_MAX 4`, plane 0.97 × 0.855 m as designed.
- No sprites, text or shapes appear outside the screen. Before, a ghost at
  the top-right edge left a green smear on the bezel; after, the bezel shows
  only the smooth glow. The picture is no hazier than before (the opening
  gets 0 from the halo).
- Game-screen moon (`render2d.ts drawMoon`): lowered one step. Outer glow
  stops 0.55 / 0.22 → 0.38 / 0.15, disc `#f2fff2 / #d6f5df / #a8dcb8` →
  `#e2f5e4 / #c6e6cf / #9ccfac`. Before, the moon in the play view was a
  white haze that hid the ghosts over it; after, the disc has a clear edge
  and enemies over it stay readable.
- EXIT sign, coin slots (`COIN_SLOT_EMISSIVE 1.6`), lit buttons
  (`FIRE_LIT_EMISSIVE 2.4`, `PULSE_EMISSIVE 1.4`): unchanged. With threshold
  0.9 the "25¢" slot labels stay readable and the buttons keep their rings.
  The EXIT sign is outside both camera frames.
- Marquee (`emissiveIntensity 1.15`, `MARQUEE_GLOW` blur 14 / alpha 0.55) and
  attract title (`#ffd27a` → `#e8500f`, Soft_Knee 0.8 / 1.25): every letter
  of GRAVEYARD SHIFT is crisp on both, with less glow than in references
  01 and 04.
- Bloom: threshold 0.9, attract 0.55 / 0.65, play 0.6 / 0.7, as designed.
- Room_Pulse: with the pulse held at ≈ 0.64 the light color moves from
  `#ffcce8` to `#ffcde2`, a slightly warmer and brighter white, not red.

### Tuning-deviation notes superseded by these fixes

- Change B "Tuned at checkpoint 21.9": the Screen_Halo bullet (`HALO_WIDTH
  0.04`, `HALO_GAIN 0.6`, 40×30 texture, `(1 - d/W)²`, plane 0.55 × 0.435) is
  replaced by Fix D.1 (two-part Glow_Falloff, no texture, plane 0.97 × 0.855).
- Change B bloom bullet (play 0.7 / 0.8, threshold 0.82) is replaced by Fix D.3
  (play 0.6 / 0.7, threshold 0.9). The `EDGE_GAIN = 0.4` bullet stands.
- Change A pulse tint `PULSE_COLOR_MIX 0.25` toward red is replaced by Fix D.2
  (0.20 toward `#fff1e6` plus 0.08 toward `#ff3b2a`).
- Requirement 7.3 / task 11.1 marquee emissive 1.9 is replaced by 1.15.

### Pure helpers added or changed by the playtest fixes

| Helper | File | Test file |
|---|---|---|
| `glowFalloff`, `glowViewGain`, `glowLevel` (replace `haloFalloff`, `haloSampleUv`) | `src/crt/haloMath.ts` | `haloMath.test.ts` |
| `tintTowardTwo` | `src/scene/screenLightMath.ts` | `screenLightMath.test.ts` |
| `softKnee`, `softKneeScale` | `src/crt/toneMath.ts` | `toneMath.test.ts` |
| `BLOOM_PLAY`, `BLOOM_THRESHOLD` (constants) | `src/scene/glowMath.ts` | `glowMath.test.ts` |

## Feature brief 2: The Arcade Is Watching (§1–§8)

`docs/feature-brief-2.md` §1–§8 adds a second horror layer: the darkness is
alive, afraid of light, and coming for the player. §0 is already built (tasks
1–24, Requirement 27). This section specifies §1–§8 (Requirements 28–39). The
ground rules are binding: subtle beats loud, all "when / how much" logic is pure
and property-tested, at most one new light total (the Night_Machine
RectAreaLight), no new shadow casters, frame time about unchanged, everything
respects Reduce_Flashing, and all tunable constants live in
`src/atmosphere/config.ts`. The design-brief §13 pitfalls (no NaN into bloom,
floor mid-dark, `lookAt` along the real screen normal, graceful fallback) apply
to every new shader and light here.

### New layer: `src/atmosphere/` (pure logic) and how it coexists with `src/scene/atmosphere.ts`

The brief explicitly names `src/atmosphere/creep.ts`, `figure.ts`,
`nightWindow.ts`, and `config.ts`, so this design adds a new top-level
`src/atmosphere/` layer. This layer is **not** in the steering project structure,
and the addition is justified exactly as `src/game/` is: it is **pure,
DOM-free, Three.js-free TypeScript** that decides when and how much, and it is
property-tested. It obeys the same layering rule as `src/game/` — rendering reads
from it; it never imports rendering.

The two "atmosphere" names coexist by responsibility, not by accident:

| Path | Role | Imports |
|---|---|---|
| `src/atmosphere/` (new) | **Pure logic + config**: creep value, figure stations, night-window test, all tunable constants | no DOM, no Three.js |
| `src/scene/atmosphere.ts` (existing, §9 controller) | **Rendering-side effects**: dead-screen static, moon cloud drift, EXIT buzz, and now the brief-2 renderers that read the pure outputs | Three.js |

`src/scene/atmosphere.ts` stays the single scene-side controller and grows to
drive the new renderers (tendril shaders, 3D tendrils, the figure plane, the
Night_Machine, the joystick twitches). It reads `creep`, `displayCreep`,
`figureStation`, `figureVisibility`, and `isNightWindow` from `src/atmosphere/`
each frame. The pure high-score table lives under `src/game/` (as the brief
names `src/game/hiscoreTable.ts`), beside the existing `hiscore.ts`.

```mermaid
graph TD
    subgraph ATM["src/atmosphere/ — PURE (no DOM, no Three.js)"]
        CFG["config.ts<br/>all tunables"]
        CREEP["creep.ts<br/>stepCreep, livesMinimum"]
        FIG["figure.ts<br/>station + visibility"]
        NW["nightWindow.ts<br/>isNightWindow(date)"]
    end
    subgraph GAME2["src/game/ — PURE"]
        HT["hiscoreTable.ts<br/>insert/sort, initials reducer"]
        HELP["update.ts help phase<br/>Help_Controller + initials phase"]
    end
    subgraph SCENE2["src/scene/ — Three.js"]
        ATMOS2["atmosphere.ts<br/>brief-2 renderers"]
        TEND["tendrils wall/floor (onBeforeCompile)"]
        TUBES["tendrils3d.ts (TubeGeometry)"]
        FIGR["figureSprite.ts (billboard plane)"]
        NIGHT["nightMachine.ts (static + 1 RectAreaLight)"]
        NOTE["hiscoreNote.ts (taped paper)"]
    end
    subgraph DOM2["DOM / audio"]
        TITLE["src/title.ts<br/>Title_Screen overlay"]
        AUD2["src/audio/positional.ts<br/>Panner + Convolver"]
    end
    CFG --> CREEP
    CFG --> FIG
    CREEP -->|creep, displayCreep| ATMOS2
    FIG -->|station, visibility| ATMOS2
    NW -->|isNight| ATMOS2
    NW --> CREEP
    NW --> FIG
    ATMOS2 --> TEND
    ATMOS2 --> TUBES
    ATMOS2 --> FIGR
    ATMOS2 --> NIGHT
    HT --> NOTE
    HELP -->|paused page| R2D2["render2d help page"]
```

### Conflicts with earlier decisions and how they are resolved

1. **Initials keys vs gameplay keys (§6 vs §12).** §6 cycles letters with
   up/down and A/D/W/S, but A/D also move the player. **Resolved:** the letter-
   cycling binding is active **only during the Initials_Entry phase**; in every
   play phase A/D keep moving the player. The input layer branches on
   `phase === "initials"`. No conflict at runtime.
2. **Help button position on the fire-only panel (§4 vs task 22).** §4 asks for
   the "?" button "to the right of the 1P start button and slightly behind it",
   but the hero panel (Requirement 26) is fire-only: FIRE at panel-local
   `x = 0.07` (`PANEL_FIRE_ONLY.fireX`), 1P start at `(0.25, −0.055)`
   (`PANEL.startButton`), and the orange stripe art runs along the right
   (`u0 ≈ 0.695–0.80` in panel-art UV). **Resolved:** place the Help_Button at
   panel-local **`(0.30, −0.078)`** — right of and slightly behind (toward the
   player, more negative z) the 1P start button, inboard of the stripes
   (stripe art starts near panel-local `x ≈ 0.235`, so the small 0.014 m button
   with its ring at `x = 0.30, z = −0.078` sits below the stripe band, not on
   it). The "HELP" label prints just in front of it. These values are added to
   `cabinetParts.ts` (`HELP_BUTTON = { x: 0.30, z: -0.078, radius: 0.014 }`) and
   recorded here. (Nudged from the first −0.085 so the 0.0172 m bezel ring stays fully on the panel, whose front edge is at z = −0.0965.)
3. **Hint chips removed (§3).** The always-visible overlay chips in
   `src/overlay.ts` (move, fire, insert-coin, and the "C camera" **button**) are
   removed. The C key still toggles the camera through the keyboard input layer;
   only the on-screen chip button goes away. A faint "H · help" marker remains
   bottom-right. `src/overlay.ts` is reduced to that single marker (or folded
   into the title/HUD), and `main.ts` stops calling `overlay.setMode`.
4. **Two "atmosphere" modules.** Resolved as the table above: pure logic +
   config in the new `src/atmosphere/`; rendering-side effects stay in
   `src/scene/atmosphere.ts`.
5. **`hiscore.ts` (single number) vs `hiscoreTable.ts` (§6).** The old
   `hiscore.ts` stores one integer under `graveyard-shift.hiscore`. The new
   `hiscoreTable.ts` stores up to three `{ initials, score }` entries under
   `graveyard-shift.hiscores`. **Migration:** on first load, if the new key is
   absent but the old key holds a valid number, seed the table's top entry from
   it (initials `"VLR"`) and keep the seeded spooky defaults for the rest, then
   write the new key. `hiscore.ts` stays for the migration read; the HUD "HI"
   now reads `table[0].score`.
6. **New sim phases.** The pure sim gains a **`help`** paused flag and an
   **`initials`** phase. The existing phase set
   (`attract | coinInserted | night | playing | gameOver`) is extended to add
   `initials`, and `help` is a boolean overlay on top of the current phase (so
   help can pause any phase and resume it). The existing property tests
   (Properties 1–8) must still hold: generators are updated so that `help` and
   `initials` states are reachable, and the invariants (score monotonic, lives
   floor, bounds, bolt cap, danger range, dt stability) are asserted to hold in
   the new states too (while paused, `step` is a near-identity that advances no
   timers — see Help_Controller).

### §1.1 Creep value (`src/atmosphere/creep.ts`, pure)

```typescript
// src/atmosphere/config.ts — ALL tunables for Requirements 28–39 (excerpt)
export const CREEP = {
  baseGrowth: 0.006,          // per second
  nightMultiplier: 1.6,
  recoilLumKnee: 0.12,
  recoilGain: 0.9,            // per second per (lum - knee)
  killRecoil: 0.04,           // immediate, per kill event
  livesMin: { 3: 0, 2: 0.30, 1: 0.65 } as Record<number, number>,
  gameOverRise: 1.0, gameOverRiseSeconds: 2,
  attractEase: 0.15, attractEaseSeconds: 6,
  displayTau: 0.6,            // s, Display_Creep time constant
} as const;

export interface CreepInputs {
  screenLuminance: number;    // 0–1, from the screen sampler
  lives: number;
  phase: Phase;               // includes "gameOver", "attract"
  isNightWindow: boolean;
  reduceFlashing: boolean;
  kills: number;              // enemy kills this step (each subtracts killRecoil)
}
export interface CreepState {
  creep: number; displayCreep: number;
  mode: "normal" | "rise" | "ease";   // game-over sequencing, see below
  modeT: number; modeFrom: number;     // seconds into rise/ease, creep at its start
}

export function livesMinimum(lives: number): number; // 0 / 0.30 / 0.65; <1 (game over) -> 0.65, >3 -> 0
export function stepCreep(state: CreepState, dt: number, inputs: CreepInputs, out?: CreepState): CreepState;
```

**Game-over sequencing (as implemented).** `mode` makes the order explicit:
`"normal"` applies growth, light recoil and kills; entering `"gameOver"`
switches to `"rise"` (from the entry value to 1.0 over 2 s, ease-out, then held
at 1.0); going from `"rise"` to `"attract"` switches to `"ease"` (1.0 → 0.15
over 6 s, smoothstep), after which the mode returns to `"normal"` and creep
grows from 0.15. Leaving attract during the ease (a coin) also returns to
`"normal"`. Light and kills are ignored during rise and ease. The per-lives
floor applies after every branch in every phase (attract has 3 lives → floor
0; game over has 0 lives → 0.65, below the rise). `dt ≤ 0` (help open, via
`simDt`) advances nothing. `reduceFlashing` does not change the creep value
(same rules for every player). `out` lets the caller reuse one object per frame.

```pascal
ALGORITHM stepCreep(state, dt, inputs) -> CreepState
BEGIN
  dt   ← clamp(dt, 0, 0.05)                        // tolerate any caller
  c    ← finiteOr(state.creep, 0)
  IF inputs.phase = "gameOver" THEN
    c ← approach(c, CREEP.gameOverRise, dt / CREEP.gameOverRiseSeconds)   // rises to 1 over ~2 s
  ELSE IF inputs.phase = "attract" AND state.gameOverT recently ended THEN
    c ← approach(c, CREEP.attractEase, dt / CREEP.attractEaseSeconds)     // eases to 0.15 over ~6 s
  ELSE
    growth ← CREEP.baseGrowth * (inputs.isNightWindow ? CREEP.nightMultiplier : 1)
    recoil ← max(0, inputs.screenLuminance - CREEP.recoilLumKnee) * CREEP.recoilGain
    c ← c + (growth - recoil) * dt
    c ← c - CREEP.killRecoil * inputs.kills    // immediate flinch, per kill
  END IF
  c ← max(c, livesMinimum(inputs.lives))            // never below the per-lives floor
  c ← clamp(c, 0, 1)
  disp ← approach(finiteOr(state.displayCreep, 0), c, dt / CREEP.displayTau)
  RETURN { creep: c, displayCreep: clamp(disp, 0, 1), gameOverT: ... }
END
```

**Why the five properties hold.** `clamp(…, 0, 1)` gives the range (P17). The
`max(c, livesMinimum)` runs after every branch, so the floor always holds (P18).
Recoil is subtracted, and recoil is non-decreasing in `screenLuminance`, so a
brighter input yields a lower-or-equal next creep (P19). `dt` is clamped and all
terms are finite, so any `dt ∈ (0, 0.05]` yields a finite result (P20). The kill
term only ever subtracts, so a kill never raises the next creep (P21).

### §1.2 Wall and floor tendrils (`src/scene/` via `onBeforeCompile`)

The wall and floor keep their existing `MeshStandardMaterial` (so they still
receive the screen light, moonlight, and shadows). A tendril layer is injected
with `onBeforeCompile`: chunks added to the fragment shader compute a
rounded-vein mask from 3–4 octaves of fbm (ridged: `pow(1 − abs(fbm), k)`)
seeded at the wall ends, behind each dead machine, and the back corners, and
masked by distance so `reach = displayCreep × maxReach` (≈ 3.5 m along the wall,
2.2 m across the floor). Inside the mask the albedo darkens toward `#030205`,
roughness drops toward 0.25 (wet glint), and the thickest strands tint toward
`#1a0306`. A `uScreenLight` uniform (position + intensity) **reduces** the mask
where the screen light is strongest, so the bright pool in front of the hero
machine stays clear until 1 life. The noise domain drifts at ≈ 0.02 u/s; tips
crawl forward as creep rises and retract fast on recoil (driven by
`displayCreep`). Every mask and color expression is wrapped so no `NaN` reaches
the output (design-brief §13 pitfall 1): `fbm` inputs are finite, and the final
`gl_FragColor`/`diffuseColor` contributions are clamped. No new material, no new
light, no new shadow caster — the injection reuses the existing lit materials.

### §1.3 3D tendrils (`src/scene/tendrils3d.ts`)

8 `TubeGeometry` tubes along hand-authored `CatmullRomCurve3` paths, radius
tapering 0.018 → 0.002 m, rising ≤ 0.15 m off the floor and curling around the
dead-machine bases toward the hero. Each grows with `displayCreep` via
`geometry.setDrawRange(0, count)`. Material: near-black `MeshPhysicalMaterial`,
roughness 0.3, faint clearcoat; `receiveShadow` on, `castShadow` **off** (budget
rule). A vertex-shader bend of ≤ 0.01 m sways them. On the last life
(`lives === 1`), two tubes extend their draw range to reach and curl around the
hero's front legs. One draw call per tube; geometry is built once.

### §2 The figure (`src/atmosphere/figure.ts` pure + `src/scene/figureSprite.ts`)

```typescript
// src/atmosphere/figure.ts (pure)
export interface FigureState {
  station: 0 | 1 | 2;
  visibleT: number;       // seconds the current appearance has been visible
  idleT: number;          // seconds since the last appearance ended
  wasVisible: boolean;    // was visibility > 0 last step
}
export function figureVisibility(power: number, moonFrac: number, isNight: boolean): number;
//   base = clamp((THRESH(isNight) - power) / 0.45, 0, 1); THRESH = isNight ? 0.7 : 0.6
//   cloud = moonFrac < 0.65 ? (0.65 - moonFrac) / 0.65 : 0
//   return max(base, cloud); 0 when power >= THRESH and moonFrac >= 0.65
export function stepFigure(state, dt, power, moonFrac, isNight, gameOverEnded): FigureState;
//   advance station by +1 only when an appearance that was visible ends (wasVisible && vis==0)
//   reset station to 0 on gameOverEnded or idleT >= 180 s
```

The scene draws the Figure as a code-drawn black silhouette (gradients, ~1.95 m
tall, long arms, small tilted head) on a vertical plane that tracks the camera
**yaw only** (so it stays upright), drawn after the floor, pure-black alpha
(absorbs light). Station world positions (0 deep-left, 1 play-view frame edge,
2 beside the hero's left panel) live in `config.ts`. At station 2, two ≤ 3 px
additive red eye-glint sprites show for the last few visible frames. The breath
sound (§7.2) is requested only when play view + station 2 + brownout.

**Why the three properties hold.** `station` is typed `0 | 1 | 2` and only ever
`+1` guarded by `< 2`, reset to 0 otherwise (P22). The `+1` happens only on the
`wasVisible && visibility === 0` edge, i.e. only after a visible appearance ends
(P23). `figureVisibility` returns 0 exactly when `power ≥ THRESH` and
`moonFrac ≥ 0.65` (P24); in day mode `THRESH = 0.6`.

### §3 Title screen (`src/title.ts`, DOM overlay)

An HTML/CSS overlay appended over the canvas: blurred (`backdrop-filter: blur(8px)`)
darkened (≈ 35%) live scene behind, drifting wide camera. Center column per
Requirement 29.5. The title words are spans (for per-letter flicker) in Creepster
with a `clamp()` size and the `#ffe08a → #ff7a1a → #c2240c` gradient; glow is
layered `text-shadow`s breathing on a 4 s cycle (70–100%), widest layer opacity
≤ 0.45; an SVG turbulence/displacement filter wobbles the title and drives 3–5
thin drips. A real `<button>` is the start control (focus-visible, contrast).
Reduce_Flashing removes the neon dips (keeps breathing); `prefers-reduced-motion`
turns off breathing/drips and defaults Reduce_Flashing on. On click/Enter: start
audio (drone fades in 2 s), flicker the title out over ~1.2 s, 0.4 s black, then
glide the camera from a higher/further start to attract while the CRT powers on;
the sim ends in attract. `?skipTitle=1` removes the overlay immediately. The
former overlay chips are gone; a faint "H · help" marker is the only persistent
hint.

### §4 Help button and help page (`cabinet.ts` + pure Help_Controller in `update.ts`)

**Hardware.** A glossy amber `#ffb020` button, radius 0.014 m, black bezel ring,
black "?" decal (drawn in code), at panel-local `(0.30, −0.078)` (see conflict
2), with a printed "HELP" label. It raycasts on pointer-move/click; hover raises
glow and shows a pointer cursor; press drops it 3 mm with a click sound. Works in
every phase except the Title_Screen.

**Help_Controller (pure).** `help` is a boolean on `GameState`. Toggling it (via
the button, H, or Escape) pauses the sim: while `help` is true, `step` advances
no time, no timers (danger, power, creep/figure timers fed from here, invuln,
banner), spawns nothing, and resolves no collisions — it returns the state
unchanged except for consuming the toggle edge. The HOW TO PLAY page is drawn by
`render2d` through the full CRT. Closing resumes at the exact paused state.

```pascal
ALGORITHM toggleHelp(state) -> state       // pure
  RETURN { ...state, help: NOT state.help }
ALGORITHM step(state, input, dt)
  IF input.toggleHelp THEN state ← toggleHelp(state)
  IF state.help THEN RETURN { state, events: pageEvents(state) }   // frozen: identity sim
  ... normal simulation ...
```

**Why the help properties hold.** While `help` is true `step` is the identity on
score, lives, positions, danger, power, and every timer (P25). `toggleHelp` only
flips the boolean, so `toggleHelp(toggleHelp(s))` is deep-equal to `s` with no
intervening input (P26).

### §5 Night-shift mode (`src/atmosphere/nightWindow.ts` pure + `src/scene/nightMachine.ts`)

```typescript
// src/atmosphere/nightWindow.ts (pure)
export function isNightWindow(date: Date, hourOverride?: number): boolean;
//   h = Number.isInteger(hourOverride) && 0 <= hourOverride <= 23 ? hourOverride : date.getHours()
//   return h >= 0 && h < 5        // 23:59 false, 00:00 true, 04:59 true, 05:00 false
```

The Night_Machine is the existing dead KRAKEN cabinet at `x = 0.95`. During the
window its glass shows rolling static from a 160×120 noise canvas at ~20 fps,
through the same CRT material instance it already owns (no new material), with a
vertical roll, black dropouts, and a half-second ghost-face (reusing
`crt/ghostFace.ts`) every 15–30 s; its marquee glows ~20% with an unstable
flicker. **The one new light:** a cool blue-white `RectAreaLight` at its screen,
`castShadow` not applicable (RectAreaLight casts none), intensity driven by the
static brightness/flicker, spilling onto the hero's right panel and floor. A
player hit surges the static. The "YOUR SHIFT / HAS BEGUN" banner (Creepster,
`#ff3b2a`, auto-fit 280 px, 3 s fade-in + glitch + low tone) is drawn by
`render2d` before the normal NIGHT 1 banner, only on the first wave of a
night-window game. Creep grows 1.6× (CREEP.nightMultiplier) and the figure's
threshold rises to 0.7 (both read `isNightWindow`). Attract adds a blinking
"THEY ARE AWAKE" under "INSERT COIN".

### §6 High-score note and initials (`src/game/hiscoreTable.ts` pure + `src/scene/hiscoreNote.ts`)

```typescript
// src/game/hiscoreTable.ts (pure)
export const ALLOWED_INITIALS = /* 'A'..'Z', ' ', '?' */;
export interface HiEntry { initials: string; score: number }  // initials.length === 3
export function qualifies(table: HiEntry[], score: number): boolean;  // score beats the 3rd, or < 3 entries
export function insertScore(table: HiEntry[], entry: HiEntry): HiEntry[];
//   push, sort descending by score, slice to 3; entry.initials normalized to 3 allowed chars
export function migrateFromLegacy(stored: number | null): HiEntry[]; // seed top from old single value
// Initials-entry reducer (pure): cycle letter, move slot, confirm
export type InitialsAction = "up" | "down" | "left" | "right" | "confirm";
export function reduceInitials(s: InitialsState, a: InitialsAction): InitialsState;
```

The note is a code-built crumpled paper plane (16×12 subdivisions, curl, one
lifted corner, 6–10° tilt) taped to the bezel's upper-right corner with two
yellowed tape planes, not covering the screen, visible in both views. Paper
`#e9e2cf`, ruled lines, code-drawn coffee/grime stains, roughness 0.9, receiving
room light. Lettering uses an OFL handwriting Google Font (Permanent Marker) in
dark-blue ink with per-character jitter: "HI SCORES — DON'T TOUCH", three entries
(one scribbled out with a faint "HELP"). On a qualifying game-over score the CRT
shows NEW HIGH SCORE / ENTER YOUR INITIALS with three slots; the Initials_Entry
input bindings (up/down/W/S/A/D cycle, left/right move, fire confirm, 25 s
auto-confirm) apply **only in that phase**. Confirming redraws the note with the
entry revealed stroke-by-stroke over ~1 s with a scratchy pen sound and saves the
table.

**Why the hiscore properties hold.** `insertScore` always sorts descending and
slices to 3, so the table stays sorted and ≤ 3 (P28, P29). A qualifying score is
pushed then sorted, so it lands at its correct index (P30). `qualifies` is false
for a score that cannot beat the third of a full table, and the caller skips the
insert, so a non-qualifying score leaves the table unchanged (P31). Initials are
normalized to exactly 3 characters from `ALLOWED_INITIALS` on construction and in
`reduceInitials` (P32).

### §7 Small touches (`src/scene/atmosphere.ts` twitch scheduler + `src/audio/positional.ts`)

**Joystick twitch.** The scheduler (pure draws from `config.ts` bounds, consumed
by the scene) twitches one random dead joystick every 30–60 s by 0.12–0.28 rad
for 0.15–0.35 s, springing back with a small overshoot; ~15% repeat immediately;
twice as frequent in the night window; each twitch plays a faint plastic click at
that machine's position. Every drawn interval, angle, and duration is clamped
into its configured range, so the scheduler-bounds property holds (P34).

**Positional audio.** Game sounds route through a `PannerNode` (HRTF) at the hero
speaker `(0, 1.6, 0.05)`; the `AudioListener` is attached to the camera, so play
view is centered/close and the wide view is quieter/off to the side. A
`ConvolverNode` reverb uses a generated 2.8 s decaying low-passed impulse; wet
mix ≈ 0.35 (wide) blending to ≈ 0.15 (play) with camera position. Creaks, clicks,
and the night-machine hiss play from their own positions; the drone stays
non-positional; the figure breath plays close and slightly left.

### §8 Demo params (`src/demoParams.ts`, pure parse) and README

```typescript
export interface DemoParams { hour?: number; creep?: number; figure?: 0|1|2; skipTitle: boolean }
export function parseDemoParams(search: string): DemoParams;
//   hour: integer in [0,23] else undefined; creep: finite in [0,1] else undefined (out-of-range ignored, not clamped);
//   figure: 0|1|2 else undefined; skipTitle: "1" -> true; every invalid value ignored
```

`?hour=N` forces the night-window hour, `?creep=V` seeds creep, `?figure=S`
seeds the figure station, `?skipTitle=1` skips the title. Invalid values are
ignored and the normal default used. The README gains a "Recording / demo tips"
section listing them.

### Reduce_Flashing wiring and config (§3 setting)

Reduce_Flashing is one boolean read from one source (`src/atmosphere/config.ts`
exposes `getReduceFlashing()` / `setReduceFlashing()`, persisted under
`graveyard-shift.reduceFlashing` through try/catch, defaulting on when
`prefers-reduced-motion` matches). The renderer, CRT, scene atmosphere, and title
all read it. Pure cap helper:

```typescript
// src/atmosphere/config.ts
export const FLASH_CAP = 0.04;
export function reduceFlashCap(opacity: number, on: boolean): number;
//   !on -> finiteOr(opacity, 0); on -> clamp(finiteOr(opacity, 0), 0, FLASH_CAP)
```

When on: every flash overlay is capped at 4% (P33), the brownout becomes a single
0.5 s dip, glitch tearing is limited to gentle static, and the title's neon dips
are removed (breathing kept).

### New data models (GameState fields and phases)

```typescript
// src/game/types.ts additions
export type Phase =
  | "attract" | "coinInserted" | "night" | "playing" | "gameOver"
  | "initials";                       // NEW: entering initials after a qualifying game over

export interface GameState {
  // ...existing fields...
  help: boolean;                      // NEW: Help_Controller pause flag (overlays any phase)
  initials: InitialsState | null;     // NEW: non-null only during the "initials" phase
  hiTable: HiEntry[];                 // NEW: up to 3 entries; HUD "HI" = hiTable[0].score
}
export interface InitialsState { slots: [string, string, string]; cursor: 0|1|2; idleT: number }

export interface InputCommand {
  // ...existing fields...
  toggleHelp: boolean;                // NEW: edge, H / "?" button / Escape
  cycleUp: boolean; cycleDown: boolean; slotLeft: boolean; slotRight: boolean; confirm: boolean; // initials phase only
}
```

`creep`, `displayCreep`, `figureState`, and `isNightWindow` are **not** stored on
`GameState`; they live in the atmosphere layer, fed each frame from the sim's
`lives`, `phase`, the screen sampler's luminance, and the clock. This keeps the
pure game sim unchanged except for the help/initials/hiTable fields, so the
existing Properties 1–8 continue to hold on the simulation.

## Example Usage

```typescript
// main.ts — wiring (abridged)
const fontsReady = loadFonts(["Creepster", "Press Start 2P", "Space Grotesk"], 3000);
const r2d = createRenderer2D(fontsReady);
const gameTex = new THREE.CanvasTexture(r2d.canvas); // 320x240, sRGB, linear, no mipmaps

const room = buildRoom();
const hero = buildCabinet({ variant: "hero", colors: HERO });
const crt = createCrtMaterial(gameTex);
hero.screenMesh.material = crt;
const lights = createScreenLights(hero);
const sampler = createScreenSampler(r2d.ctx);
const rig = createCameraRig();                         // FOV 38, attract view
const audio = createAudioEngine();
const input = createKeyboardMouse(document.body);

let state = createInitialState();                      // attract, hiScore from localStorage
let bootLight = 0, last = performance.now();

function frame(now: number) {
  const dt = Math.min((now - last) / 1000, 0.05); last = now;

  const cmd = input.poll();
  const { state: next, events } = step(state, cmd, dt);
  state = next;
  for (const e of events) audio.play(e);
  if (events.some(e => e.kind === "coin")) rig.setView("play"); // glide in

  r2d.draw(state);                 // 1. draw game
  gameTex.needsUpdate = true;
  const sample = sampler.sample(); // 2. average color
  bootLight = Math.min(1, bootLight + dt);
  lights.update(sample, state.power, bootLight, dt);   // 3. drive room light
  crt.setFrame(state.time, state.power, glitchFor(state), bootLight);
  rig.update(input.mousePos(), dt);

  composer.render();               // Render -> Bloom -> Output -> Film
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
```

## Correctness Properties

These feed directly into the fast-check property tests for `src/game/` (brief
§14). They are stated as universal properties over arbitrary valid inputs.

### Property 1: Score monotonicity

For all reachable `state` and valid `(input, dt)`,
`step(state, input, dt).state.score ≥ state.score`. Score never decreases during
a game.

**Validates: Requirements 22.1**

### Property 2: Lives floor and game-over trigger

`lives ≥ 0` always, and `phase === "gameOver"` holds exactly when `lives` has
reached 0.

**Validates: Requirements 22.2**

### Property 3: Player bounds

For all inputs, `player.pos.x ∈ [10, 310]` after any `step`.

**Validates: Requirements 22.3**

### Property 4: Bolt cap

`bolts.length ≤ 3` after any `step`.

**Validates: Requirements 22.4**

### Property 5: No dead enemies linger

After `step`, no `enemy` with `hp ≤ 0` remains in `enemies`.

**Validates: Requirements 22.5**

### Property 6: Wave progression

A wave clears exactly when no enemies remain, and the next wave number is the
current `+ 1`.

**Validates: Requirements 22.6**

### Property 7: Danger range

`danger ∈ [0, 1]` after any `step`.

**Validates: Requirements 22.7**

### Property 8: Update stability

`step` is well-defined and invariants hold for any `dt ∈ (0, 0.05]` (no NaN, no
infinite values in state).

**Validates: Requirements 22.8**

### Property 9: Kill-flash overlay bound

For all `level` and all `dt ≥ 0`, `killFlashAlpha(decayKillFlash(level, dt))` is
finite and within `[0, 0.08]`, and repeatedly applying `decayKillFlash` with
total elapsed time `≥ 0.15 s` drives the level (and so the alpha) to 0.

**Validates: Requirements 24.1, 24.2**

### Property 10: Pulse factor decays within 0.25 s and stays in [0, 1]

For all `remaining`, `pulseFactor(remaining) ∈ [0, 1]`; it is 0 for
`remaining ≤ 0`; and starting from a `pulse()` the factor reaches 0 once
0.25 s have elapsed. `pulseIntensityScale(f) ∈ [1, 1.15]` for `f ∈ [0, 1]`.

**Validates: Requirements 24.3, 24.4, 24.6**

### Property 11: Edge-light intensity is finite and non-negative

For all `I` (including non-finite or negative), `edgeIntensity(I)` is finite and
`≥ 0`.

**Validates: Requirements 25.2, 25.4**

### Property 12: Halo falloff in [0, 1], finite, zero inside the opening

For all plane points, `haloFalloff(sdRoundRect(...), HALO_WIDTH)` is finite and
within `[0, 1]`, equals 0 for any point inside the opening (`d ≤ 0`), and
decreases monotonically with distance outside the opening.

> **Superseded by Property 14 (Requirement 27):** `haloFalloff` is removed with
> the texture path; task 24.2 replaces this property's test with Property 14.

**Validates: Requirements 25.7, 25.8**

### Property 13: Bloom blend stays between attract and play values

For all `p`, `bloomForProgress(p)` returns `strength` between
`BLOOM_ATTRACT.strength` and `BLOOM_PLAY.strength` and `radius` between
`BLOOM_ATTRACT.radius` and `BLOOM_PLAY.radius`; it equals the attract values at
`p ≤ 0` and the play values at `p ≥ 1`. Since Requirement 27.20 this means
`strength ∈ [0.55, 0.6]` and `radius ∈ [0.65, 0.7]`, so the result never
exceeds strength 0.6 or radius 0.7 (originally `[0.55, 0.7]` / `[0.65, 0.8]`).
For all `p`, `view`, `dt ≥ 0`, `stepPlayProgress(p, view, dt) ∈ [0, 1]`.

**Validates: Requirements 25.9, 25.10, 27.20**

### Property 14: Two-part glow falloff in [0, 1], finite, zero inside, non-increasing

For any plane point `(px, py)` (including non-finite coordinates),
`glowFalloff(sdRoundRect(px, py, 0.235, 0.1775, 0.02))` is finite and within
`[0, 1]`, and equals 0 whenever the point is inside the opening (`d ≤ 0`) or
`d` is NaN. For any `0 < d1 ≤ d2`, `glowFalloff(d1) ≥ glowFalloff(d2)`;
`glowFalloff(d) ≤ GLOW_FAR_WEIGHT` for `d ≥ GLOW_NEAR_WIDTH`;
`glowFalloff(d) = 0` for `d ≥ GLOW_FAR_WIDTH`; and `glowFalloff(d) → 1` as
`d → 0⁺`. For any `intensity` and `p` (including NaN and ±Infinity),
`glowViewGain(p) ∈ [GLOW_ATTRACT_GAIN, 1]` and `glowLevel(intensity, p)` is
finite and within `[0, GLOW_MAX]`.

**Validates: Requirements 27.2, 27.3, 27.4, 27.5, 27.6, 27.7**

### Property 15: Soft knee is identity below the knee, monotone, bounded, finite

For any `x` (including negative, NaN, and ±Infinity), `softKnee(x)` is finite
and within `[0, KNEE_CEILING)`; `softKnee(x) = x` for `x ∈ [0, KNEE]`; and for
any finite `0 ≤ x1 < x2`, `softKnee(x1) ≤ softKnee(x2)`. For any peak,
`softKneeScale(peak)` is finite and within `(0, 1]`, equal to 1 for
`peak ≤ KNEE`, and `peak × softKneeScale(peak) < KNEE_CEILING`.

**Validates: Requirements 27.17, 27.18**

### Property 16: Two-target pulse tint is a convex blend

For any linear base color with channels in `[0, 1]` and any `f` (including
NaN), `tintTowardTwo(base, WHITE, RED, f, out)` returns every channel between
the smallest and largest of the corresponding `base`, `WHITE`, and `RED`
channels, equals `base` when `f ≤ 0` or `f` is NaN, and for `f ∈ [0, 1]` equals
`base + 0.20 f (WHITE − base) + 0.08 f (RED − base)` within floating-point
tolerance.

**Validates: Requirements 27.10**

### Property 17: Creep stays in [0, 1]

For all `CreepState`, `dt ∈ (0, 0.05]`, and `CreepInputs`,
`stepCreep(state, dt, inputs).creep` is finite and within `[0, 1]`, and
`displayCreep` is likewise within `[0, 1]`.

**Validates: Requirements 31.1, 31.8**

### Property 18: Creep never drops below the per-lives minimum

For all `CreepState`, `dt`, and `CreepInputs`,
`stepCreep(state, dt, inputs).creep ≥ livesMinimum(inputs.lives)`, where
`livesMinimum` is 0 at 3 lives, 0.30 at 2, and 0.65 at 1.

**Validates: Requirements 31.4**

### Property 19: Brighter light never raises the next creep

For all `CreepState`, `dt`, and `CreepInputs`, and any two luminances
`l1 ≤ l2`, the next creep computed with `screenLuminance = l2` is less than or
equal to the next creep computed with `screenLuminance = l1`, all else equal.

**Validates: Requirements 31.3, 31.9**

### Property 20: Creep update is stable for any dt in (0, 0.05]

For all `CreepState` and `CreepInputs` and any `dt ∈ (0, 0.05]`,
`stepCreep` returns a finite `creep` and `displayCreep` with no `NaN` and no
infinite values.

**Validates: Requirements 31.8**

### Property 21: A kill event never increases creep

For all `CreepState`, `dt`, and `CreepInputs`, the next creep for the inputs with
`kills ≥ 1` is less than or equal to the next creep for the same inputs with
`kills = 0`.

**Validates: Requirements 31.3, 31.10**

### Property 22: Figure station is always 0, 1, or 2

For all `FigureState`, `dt`, and inputs, `stepFigure(...).station ∈ {0, 1, 2}`.

**Validates: Requirements 34.5**

### Property 23: Figure station advances only after a visible appearance ends

For all `FigureState`, `dt`, and inputs, `stepFigure(...).station` exceeds
`state.station` only on the step where the figure was visible last step and has
become invisible this step (and only when a reset is not triggered); on every
other step the station does not increase.

**Validates: Requirements 34.4**

### Property 24: Figure is invisible in steady light

For all `power ≥ 0.6` and `moonFrac ≥ 0.65` (day mode),
`figureVisibility(power, moonFrac, false) = 0`.

**Validates: Requirements 34.3, 34.9**

### Property 25: Help pause freezes the simulation

For all reachable `GameState` with `help = true`, any `InputCommand` without a
toggle, and any `dt ∈ (0, 0.05]`, `step(state, input, dt).state` has the same
`score`, `lives`, player and enemy positions, `danger`, `power`, `invuln`,
`bannerT`, and every creep/figure timer as `state`.

**Validates: Requirements 30.8**

### Property 26: Toggling help twice is identity

For all reachable `GameState`, `toggleHelp(toggleHelp(state))` is deep-equal to
`state`.

**Validates: Requirements 30.9**

### Property 27: Night window is exactly [00:00, 05:00)

For all hours `h ∈ {0, …, 23}`, `isNightWindow` with hour `h` is true if and only
if `0 ≤ h < 5`; in particular 23:59 is false, 00:00 is true, 04:59 is true, and
05:00 is false.

**Validates: Requirements 35.1, 38.1**

### Property 28: High-score table stays sorted descending

For all `HiEntry[]` tables and `HiEntry` inserts, `insertScore(table, entry)`
returns a list sorted in non-increasing score order.

**Validates: Requirements 36.1**

### Property 29: High-score table holds at most 3 entries

For all tables and inserts, `insertScore(table, entry).length ≤ 3`.

**Validates: Requirements 36.1**

### Property 30: A qualifying score is placed at its correct position

For all tables and scores where `qualifies(table, entry.score)` is true,
`insertScore(table, entry)` contains `entry` at the index given by descending
sort order.

**Validates: Requirements 36.2**

### Property 31: A non-qualifying score leaves the table unchanged

For all full 3-entry tables and scores where `qualifies(table, score)` is false,
the table the game keeps is unchanged (the game skips the insert).

**Validates: Requirements 36.3**

### Property 32: Initials are always exactly 3 characters from the allowed set

For all `InitialsState` and action sequences, every entry produced for the
HiScore_Table has `initials.length === 3` with every character drawn from A–Z,
space, or "?".

**Validates: Requirements 36.1, 36.9**

### Property 33: Reduce-flashing caps every flash overlay at 4%

For all `opacity` (including non-finite) and the Reduce_Flashing flag,
`reduceFlashCap(opacity, true)` is finite and within `[0, FLASH_CAP]` with
`FLASH_CAP = 0.04`, and `reduceFlashCap(opacity, false)` returns the finite input
unchanged.

**Validates: Requirements 28.6**

### Property 34: Joystick-twitch schedule stays within its configured bounds

For all seeds and the night-window flag, every scheduled Joystick_Twitch has an
inter-twitch interval within `[30, 60]` seconds (halved in the night window), a
tilt magnitude within `[0.12, 0.28]` rad, and a duration within `[0.15, 0.35]`
seconds.

**Validates: Requirements 37.1, 37.2**

### Property 35: Title neon-flicker schedule stays within its configured bounds

For all random sources (including draws that are NaN or out of `[0, 1)`) and
letter counts, `planFlicker` (`src/atmosphere/titleNeon.ts`) yields a wait
within `[5, 12]` s, an integer dip count within `[2, 4]`, ordered
non-overlapping dips whose durations, gaps, and levels are within their
`TITLE` bounds, and a linger letter that is `-1` or a valid letter index; the
sampled title and letter levels stay in `[0, 1]`.

**Validates: Requirements 29.4**

Additional **unit tests**: screen-color averaging
(`srgbToLinear` + largest-channel normalization yields the expected hue for
known inputs), the text-fitting helper (returns the maximal fitting size,
never exceeds `maxWidth`), `tintToward` (moves toward `#ff3b2a` by the given
fraction and is identity at fraction 0), and `pulseOrderFor` (two-slot order
for `"fire-only"`, four-slot for `"three-button"`). The playtest fixes add unit
tests that the Screen_Halo material has no texture uniform and its fragment
source contains no `texture2D`/`texture(` call (Requirement 27.1), and that the
tuned constants hold: `MARQUEE.emissiveIntensity = 1.15`, `MARQUEE_GLOW`
(`blur 14`, `alpha ≤ 0.55`), `TITLE_TOP = "#ffd27a"`, `TITLE_BOTTOM =
"#e8500f"`, `BLOOM_THRESHOLD = 0.9`, `BLOOM_PLAY = { 0.6, 0.7 }`
(Requirements 27.14–27.16, 27.19).

## Error Handling

| Scenario | Condition | Response | Recovery |
|---|---|---|---|
| No WebGL | `WebGLRenderingContext` unavailable | Show readable message, not a blank page (constraint 6) | None needed; informational |
| Fonts slow/absent | `document.fonts.load` pending | 3 s timeout, then draw with best-available face; never draw text before awaiting | Redraw once fonts resolve |
| localStorage blocked | read/write throws | try/catch; fall back to default hiScore `12340` | In-memory hiScore for the session |
| Audio before gesture | `AudioContext` suspended | Defer `start()` to first user interaction | Resume on first key/click/tap |
| NaN into bloom | shader math produces NaN | Clamp `pow` inputs, normalize vectors, `clamp` output (constraint 1) | Prevented at source |
| Large `dt` (tab blur) | frame gap > 50 ms | Clamp `dt` to `0.05` before `step` | Simulation stays stable (property 8) |

## Testing Strategy

### Unit testing

Vitest, tests beside source. Cover: PRNG determinism, `pointsFor` /
`waveClearBonus`, `aabbOverlap`, formation layout (`buildFormation` returns a
4×8 grid at `x = 69 + 26*col, y = 34 + 19*row`), screen-color averaging, and
`fitText`.

### Property-based testing

fast-check drives the eight correctness properties above against `step`, using
arbitraries for `GameState`, `InputCommand`, and `dt ∈ (0, 0.05]`. Because
`src/game/` is pure and seeded by `RngState`, runs are reproducible and
shrinking yields minimal counterexamples.

### Integration / smoke

A headless smoke test wires `step` → `render2d` → `screenColor` to assert the
lighting pipeline produces a finite, non-NaN intensity for representative
frames. 3D rendering itself is verified visually against the four reference
screenshots.

## Performance Considerations

Target: smooth on a mid-range laptop (brief §12). Treat the frame budget as a
real constraint.

- Pixel ratio capped at 1.75; ACES Filmic tone mapping, exposure 1.15; PCF soft
  shadows. `EffectComposer` on a HalfFloat target with 4× MSAA.
- Shadow maps fixed at listed sizes (moon 2048, screen spot 1024); use only the
  lights the brief lists — do not add lights.
- Avoid per-frame garbage: reuse the 8×6 sample buffer, reuse vectors/colors in
  the light update, avoid allocating arrays inside `step` hot loops.
- Background (night sky, skyline, tree) is pre-rendered once; only stars and fog
  bands redraw per frame.
- Out of scope (do not implement): floating dust particles, volumetric
  light-beam effect.

## Security Considerations

No server runtime and no network calls — the build is a static site, which
removes most of the usual web attack surface. The only persisted state is the
high score in `localStorage`, read and written through try/catch and treated as
untrusted (clamped to a number, defaulted to `12340` on parse failure). No user
text is rendered as HTML. Original art and synthesized audio only; no
third-party assets are fetched at runtime beyond the OFL Google Fonts.

## Dependencies

| Dependency | Version | Purpose |
|---|---|---|
| `three` | **`0.187.0` (exact, pinned)** | 3D renderer, scene graph, post-processing addons |
| `vite` | dev/build | Dev server + static production build |
| `typescript` | dev | Language |
| `vitest` | dev | Unit + property test runner |
| `fast-check` | dev | Property-based testing |
| Google Fonts (OFL) | Creepster, Press Start 2P, Space Grotesk | Canvas + overlay text |

No UI framework, no CSS framework, no server runtime. Three.js addons
(`EffectComposer`, `RenderPass`, `UnrealBloomPass`, `OutputPass`,
`RectAreaLightUniformsLib`) ship with the pinned `three` package and inherit its
exact version.

## Feature brief 2 — final status

Checked at task 36 (uncommitted tree on top of the §0–§8 work).

**Deviations from the brief, and why**

- Figure `moonDim` is capped at `FIGURE.cloudMax = 0.35`, so cloud cover never
  fully hides the figure. The silhouette stays readable as a warning.
- The hiscore note picks up a faint screen-bounce glow
  (`HISCORE_NOTE.screenBounce`, input capped at `screenBounceMaxIntensity`).
  Without it the note reads as black paper whenever the moon is dim.
- The note carries a scribbled-out 4th entry. It is decoration only and never a
  real score.
- The help button sits at `HELP_BUTTON.z = -0.078` and the hero FIRE button at
  `PANEL_FIRE_ONLY.fireX = 0.07`, to clear the 1P button and the stripe decal.
- Creep inputs use the kill count (`creepInputs.kills`).
- Demo params: an invalid or out-of-range `?creep` is ignored, not clamped
  (the interface comment above is corrected).
- The figure render module is `src/scene/figureSprite.ts`.
- The top-left "Graveyard Shift · Kiroween" label is restored.
- The touch camera toggle was removed together with its chip.
- The help button ring and cap had been built with `solid()`, which defaults to
  `castShadow = true`. Both now pass `false`, so brief 2 adds no shadow casters
  (Requirement 39.1).
- Four stray literals moved into `src/atmosphere/config.ts`:
  `NIGHT_MACHINE.rollBarAlpha`, `crtMarqueeColor`, `crtMarqueeStrength`, and
  `HISCORE_NOTE.screenBounceMaxIntensity`.

**Budget (1280x800, headless SwiftShader, `renderer.info` per frame)**

The "156–244 calls" baseline cited in task 36 is not recorded anywhere in this
document or in git history. The baseline below was measured at `58d3672`
(end of §0, before §1–§8).

| | Baseline 58d3672 | Now, day (`?hour=12`) | Now, night (`?hour=3`) |
|---|---|---|---|
| Lights | 9 | 9 | 10 (+`NightMachineLight`, RectAreaLight, no shadow) |
| Shadow-caster meshes | 36 | 36 | 36 |
| Attract calls / triangles | 234 / 24,885 | 242 / 25,531 | 242 / 25,531 |
| Play calls / triangles | 136–145 / 12.3k–16.1k | 143–152 / 13.0k–16.8k | 143–152 / 13.0k–16.8k |
| Attract, full creep | n/a | 249–250 / 49.6k | n/a |

The lights are ExitLight, Moonlight (shadow), Ambient, CoinSlotLight,
ScreenRectLight, ScreenSpot (shadow), ScreenEdgeLightL/R (the approved edge
lights) and MarqueeLight, plus NightMachineLight at night. Brief 2 adds about
+7 to +8 draw calls and about +650 triangles. Full-creep tendril tubes add about
24k triangles and +8 calls on top of that.

**Known mismatches and unverifiable items**

- Attract framing is tighter than `docs/reference/01-attract-row.png`, and the
  right-side floor is darker. The baseline capture is identical, so this
  predates brief 2.
- Frame time on a real mid-range laptop GPU was not measured. Headless
  SwiftShader cannot give meaningful timings.
- Audio (synthesized ambience and SFX) was not checked by ear. Only its unit and
  property tests ran.
- Touch input on a real device was not tested.
