# Project Structure

```
Graveyard-Shift/
├── .kiro/steering/     # AI assistant steering documents
├── src/
│   ├── game/           # Pure game logic — NO DOM, NO Three.js imports
│   ├── scene/          # Three.js: the room and the 3D arcade machine
│   ├── crt/            # The CRT screen shader
│   ├── audio/          # Synthesized audio
│   └── input/          # Input handling
└── LICENSE.md          # MIT License, Victor Lehr, 2026
```

## Layer rules

- **`src/game/`** is pure TypeScript game logic. It must not import the DOM or
  Three.js. This keeps it deterministic and property-testable. The 2D arcade
  shooter's rules, state, and simulation live here.
- **`src/scene/`** owns the 3D world: the abandoned arcade room and the cabinet.
- **`src/crt/`** owns the screen shader that renders the game onto the CRT and
  produces the glow that lights the room.
- **`src/audio/`** synthesizes all sound (no recorded assets).
- **`src/input/`** translates device input into game commands.

## Tests

Tests live next to the code they test (e.g. `src/game/foo.ts` →
`src/game/foo.test.ts`), not in a separate `tests/` tree.

## Conventions

- Default branch: `main`.

## Guidance for AI assistants

- Never add a DOM or Three.js import to `src/game/`. If game logic needs a side
  effect, surface it as data the scene/crt/audio layers consume.
- Rendering and effects read from game state; game state does not depend on
  rendering.
- Place new tests beside their source file.
