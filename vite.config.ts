import { defineConfig } from "vite";

// Static site build. `base: "./"` keeps asset URLs relative so the output
// works both at a GitHub Pages subpath and at a Vercel root, with no server
// runtime. No UI or CSS framework, no server-side code.
export default defineConfig({
  base: "./",
  // Pre-bundle three and every addon path we import up front. Otherwise the
  // dev server discovers the addons on first load, re-optimizes, and reloads
  // the page, which can leave two copies of three in the module graph
  // ("Multiple instances of Three.js being imported"). Add new addon paths
  // here when src/ starts importing them.
  optimizeDeps: {
    include: [
      "three",
      "three/examples/jsm/postprocessing/EffectComposer.js",
      "three/examples/jsm/postprocessing/RenderPass.js",
      "three/examples/jsm/postprocessing/UnrealBloomPass.js",
      "three/examples/jsm/postprocessing/OutputPass.js",
      "three/examples/jsm/postprocessing/ShaderPass.js",
      "three/examples/jsm/lights/RectAreaLightUniformsLib.js",
      "three/examples/jsm/geometries/RoundedBoxGeometry.js",
    ],
  },
  build: {
    target: "es2022",
    outDir: "dist",
    sourcemap: true,
  },
});
