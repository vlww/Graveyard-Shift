import { defineConfig } from "vitest/config";

// Vitest with fast-check for unit and property-based tests. Tests live beside
// their source as `<name>.test.ts`. The `test` npm script runs `vitest run`
// for a single, non-watching execution.
export default defineConfig({
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
  },
});
