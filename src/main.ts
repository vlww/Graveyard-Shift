import { loadFonts } from "./fonts";

// Entry point. The full wiring (2D renderer, Three.js scene, CRT shader,
// screen-driven lights, camera, audio, input) is built up in later tasks.
// For now this only kicks off font loading so canvas text never bakes in a
// fallback face, and leaves a mount point for the scene.
const FONT_FAMILIES = ["Creepster", "Press Start 2P", "Space Grotesk"];

async function main(): Promise<void> {
  const fontsReady = loadFonts(FONT_FAMILIES, 3000);
  // Downstream renderers await this before drawing any text.
  await fontsReady;
}

void main();
