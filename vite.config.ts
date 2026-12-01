import { defineConfig } from "vite";

// Static site build. `base: "./"` keeps asset URLs relative so the output
// works both at a GitHub Pages subpath and at a Vercel root, with no server
// runtime. No UI or CSS framework, no server-side code.
export default defineConfig({
  base: "./",
  build: {
    target: "es2022",
    outDir: "dist",
    sourcemap: true,
  },
});
