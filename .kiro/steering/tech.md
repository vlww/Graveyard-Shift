# Tech Stack

- Build / dev server: **Vite**
- Language: **TypeScript**
- 3D rendering: **Three.js** (pin the version; do not float the dependency)
- Testing: **Vitest** with **fast-check** for property-based tests
- No UI framework (no React/Vue/etc.). Plain TypeScript and the DOM.
- Output: a static site, deployable to **GitHub Pages** or **Vercel**.

## Performance

Must run smoothly on a mid-range laptop. Treat frame budget as a real
constraint: watch draw calls, shader cost, and allocations in the render loop.
Avoid per-frame garbage.

## Common commands

> Fill in exact scripts once `package.json` exists. Expected shape:

- `npm run dev` — start the Vite dev server
- `npm run build` — produce the static production build
- `npm run preview` — serve the production build locally
- `npm test` — run Vitest (unit + property-based tests)

## Guidance for AI assistants

- Keep the Three.js version pinned; verify API usage against that exact version.
- Prefer property-based tests (fast-check) for game logic invariants.
- Don't reach for a UI framework or a CSS framework.
- Keep the build static — no server runtime.
