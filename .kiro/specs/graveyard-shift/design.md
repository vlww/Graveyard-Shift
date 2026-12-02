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

Additional **unit tests**: screen-color averaging
(`srgbToLinear` + largest-channel normalization yields the expected hue for
known inputs) and the text-fitting helper (returns the maximal fitting size,
never exceeds `maxWidth`).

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
