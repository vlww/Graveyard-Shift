/**
 * WebGL renderer, post-processing stack, and page-level overlays (brief §2).
 *
 * Pipeline (Requirement 4.2): the scene renders into a HalfFloat, 4x MSAA
 * composer target, then
 *
 *   RenderPass -> UnrealBloomPass -> OutputPass -> film ShaderPass
 *
 * OutputPass applies ACES Filmic tone mapping and the sRGB transfer, so the
 * film pass runs last, in display space. It adds animated grain and a vignette,
 * and its output is NaN-guarded and clamped to [0, 1] (brief §13).
 *
 * Verified against three 0.187.0:
 * - `PCFSoftShadowMap` is deprecated since r186; WebGLShadowMap warns and falls
 *   back to `PCFShadowMap`, which now does the soft filtering itself. We set
 *   `PCFShadowMap` directly (the documented replacement) to avoid the warning.
 * - `EffectComposer(renderer, target)` takes its internal size from the
 *   target's width/height, so `setPixelRatio` + `setSize` are called right
 *   after construction to establish CSS-pixel size and the pixel ratio.
 * - WebGLRenderer in r187 requires WebGL 2, so the availability check probes a
 *   `webgl2` context.
 */
import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";
import { RectAreaLightUniformsLib } from "three/examples/jsm/lights/RectAreaLightUniformsLib.js";
import { BLOOM_THRESHOLD, bloomForProgress } from "./glowMath";

// -- Configuration (brief §2) -----------------------------------------------

export const MAX_PIXEL_RATIO = 1.75;
export const TONE_MAPPING_EXPOSURE = 1.15;
export const MSAA_SAMPLES = 4;
/** Attract-view bloom (Requirement 4.3); `setBloomBlend` blends to the play values (glowMath.ts). */
export const BLOOM = { strength: 0.55, radius: 0.65, threshold: BLOOM_THRESHOLD } as const;
export const FILM = { grain: 0.035, vignetteEdge: 0.45 } as const;
export const BACKGROUND_COLOR = 0x020104;
export const FOG_COLOR = 0x040309;
export const FOG_DENSITY = 0.15;

/** Pixel ratio capped at 1.75; non-finite or non-positive input falls back to 1. */
export function capPixelRatio(devicePixelRatio: number): number {
  if (!Number.isFinite(devicePixelRatio) || devicePixelRatio <= 0) return 1;
  return Math.min(devicePixelRatio, MAX_PIXEL_RATIO);
}

// -- Film pass shader --------------------------------------------------------

/**
 * Display-space film pass: grain of ±`grain` (animated by `time`) and a
 * vignette that darkens the edges to `vignetteEdge` (~45%) of full brightness.
 * The input comes from OutputPass, so it is already tone-mapped and sRGB
 * encoded; no color-space conversion happens here.
 */
export const FilmShader = {
  name: "GraveyardFilmShader",
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    time: { value: 0 },
    grain: { value: FILM.grain as number },
    vignetteEdge: { value: FILM.vignetteEdge as number },
    /** Extra corner darkening, 0..1; driven by the AtmosphereController. */
    cornerDarken: { value: 0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float time;
    uniform float grain;
    uniform float vignetteEdge;
    uniform float cornerDarken;
    varying vec2 vUv;

    // Sin-free hash (stable across GPUs, no precision blow-up at large inputs).
    float hash12(vec2 p) {
      vec3 p3 = fract(vec3(p.xyx) * 0.1031);
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
    }

    void main() {
      vec3 col = texture2D(tDiffuse, vUv).rgb;
      // NaN guard: zero any NaN channel, then clamp to display range.
      col = mix(col, vec3(0.0), vec3(isnan(col)));
      col = clamp(col, 0.0, 1.0);

      // Vignette: 1 at the center, falling to vignetteEdge at the borders.
      vec2 uv = clamp(vUv, 0.0, 1.0);
      float v = 16.0 * uv.x * uv.y * (1.0 - uv.x) * (1.0 - uv.y);
      v = pow(max(v, 1e-5), 0.25);
      col *= mix(vignetteEdge, 1.0, v);
      // Corner darkening (atmosphere, brief §9): radial, so it bites in the
      // corners (d = 1) and barely at the edge midpoints (d ~ 0.71). 0 = off.
      float d = length(uv - 0.5) * 1.41421356;
      col *= 1.0 - cornerDarken * smoothstep(0.5, 1.0, d);

      // Grain: uniform in [-grain, +grain], re-seeded every frame via time.
      vec2 seed = gl_FragCoord.xy + vec2(fract(time * 7.13), fract(time * 3.71)) * 997.0;
      col += (hash12(seed) * 2.0 - 1.0) * grain;

      col = clamp(col, 0.0, 1.0);
      col = mix(col, vec3(0.0), vec3(isnan(col)));
      gl_FragColor = vec4(col, 1.0);
    }
  `,
};

// -- WebGL availability ------------------------------------------------------

/** True when a WebGL 2 context can be created (required by three r187). */
export function isWebGLAvailable(): boolean {
  try {
    if (typeof window === "undefined" || !("WebGL2RenderingContext" in window)) {
      return false;
    }
    const canvas = document.createElement("canvas");
    const gl = canvas.getContext("webgl2");
    if (!gl) return false;
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return true;
  } catch {
    return false;
  }
}

/** Replace the container's contents with a readable "no WebGL" message. */
export function showWebGLUnavailable(container: HTMLElement, detail?: string): void {
  const box = document.createElement("div");
  box.setAttribute("role", "alert");
  box.style.cssText = [
    "position:absolute",
    "inset:0",
    "display:flex",
    "flex-direction:column",
    "align-items:center",
    "justify-content:center",
    "gap:18px",
    "padding:24px",
    "box-sizing:border-box",
    "background:#020104",
    "color:#e8e0ff",
    "text-align:center",
    "font:16px/1.6 'Space Grotesk',system-ui,sans-serif",
  ].join(";");
  const title = document.createElement("h1");
  title.textContent = "THE TUBE WON'T LIGHT";
  title.style.cssText =
    "margin:0;font:20px/1.4 'Press Start 2P',monospace;color:#ff6a1a;letter-spacing:0.05em";
  const msg = document.createElement("p");
  msg.style.cssText = "margin:0;max-width:34em";
  msg.textContent =
    "Graveyard Shift needs WebGL 2, and this browser or device could not start it. " +
    "Try a current version of Chrome, Firefox, Edge or Safari, and make sure " +
    "hardware acceleration is enabled.";
  box.append(title, msg);
  if (detail) {
    const d = document.createElement("p");
    d.style.cssText = "margin:0;color:#8a7fb0;font-size:12px";
    d.textContent = detail;
    box.append(d);
  }
  container.replaceChildren(box);
}

// -- Loading cover -----------------------------------------------------------

export interface LoadingCover {
  readonly element: HTMLDivElement;
  /** Arm the cover to fade after `frames` more calls to `frameRendered()`. */
  dismissAfterFrames(frames: number): void;
  /** Call once per rendered frame; triggers the fade when the countdown ends. */
  frameRendered(): void;
  /** Start the fade immediately (idempotent). */
  dismiss(): void;
}

const COVER_FADE_MS = 900;

/** Full-screen "WARMING UP THE TUBE…" cover in Press Start 2P. */
export function createLoadingCover(parent: HTMLElement): LoadingCover {
  const el = document.createElement("div");
  el.textContent = "WARMING UP THE TUBE\u2026";
  el.setAttribute("aria-live", "polite");
  el.style.cssText = [
    "position:fixed",
    "inset:0",
    "z-index:10",
    "display:flex",
    "align-items:center",
    "justify-content:center",
    "background:#020104",
    "color:#d9ccff",
    "font:16px/1.4 'Press Start 2P',monospace",
    "letter-spacing:0.08em",
    "text-shadow:0 0 12px rgba(150,100,255,0.6)",
    "opacity:1",
    `transition:opacity ${COVER_FADE_MS}ms ease-out`,
  ].join(";");
  parent.append(el);

  let remaining = -1; // < 0: not armed
  let dismissed = false;

  const dismiss = (): void => {
    if (dismissed) return;
    dismissed = true;
    el.style.pointerEvents = "none";
    el.style.opacity = "0";
    const remove = (): void => el.remove();
    el.addEventListener("transitionend", remove, { once: true });
    // Fallback in case transitionend never fires (e.g. hidden tab).
    setTimeout(remove, COVER_FADE_MS + 200);
  };

  return {
    element: el,
    dismissAfterFrames(frames: number): void {
      remaining = Math.max(0, Math.floor(frames));
      if (remaining === 0) dismiss();
    },
    frameRendered(): void {
      if (dismissed || remaining < 0) return;
      remaining -= 1;
      if (remaining <= 0) dismiss();
    },
    dismiss,
  };
}

// -- Renderer + composer -----------------------------------------------------

export interface SceneRenderer {
  readonly renderer: THREE.WebGLRenderer;
  readonly composer: EffectComposer;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly bloomPass: UnrealBloomPass;
  readonly filmPass: ShaderPass;
  /** Seconds; drives the film grain animation. */
  setTime(t: number): void;
  /**
   * Blend bloom strength/radius between the attract (0.55 / 0.65) and play
   * (0.6 / 0.7, Requirement 27.20) values by Play_Progress `p` in [0, 1] (Requirement 25.9).
   * Threshold stays fixed at BLOOM_THRESHOLD (0.9). Allocation-free.
   */
  setBloomBlend(p: number): void;
  /** Render one frame through the full post-processing stack. */
  render(): void;
  /** Re-read the container size (also called automatically on window resize). */
  resize(): void;
  dispose(): void;
}

let rectAreaInitDone = false;

/**
 * Create the WebGL renderer, scene, and post-processing stack, and append the
 * canvas to `container`. Call `isWebGLAvailable()` first; this throws if the
 * WebGL context cannot be created.
 *
 * `camera` is the view to render (task 14's camera rig owns it); its aspect is
 * kept in sync with the container on resize.
 */
export function createRenderer(
  container: HTMLElement,
  camera: THREE.PerspectiveCamera,
): SceneRenderer {
  if (!rectAreaInitDone) {
    RectAreaLightUniformsLib.init();
    rectAreaInitDone = true;
  }

  // Antialias off on the default framebuffer: MSAA happens on the composer target.
  const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: "high-performance" });
  const pixelRatio = capPixelRatio(window.devicePixelRatio);
  renderer.setPixelRatio(pixelRatio);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = TONE_MAPPING_EXPOSURE;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  // r186+ deprecates PCFSoftShadowMap; PCFShadowMap is the soft replacement.
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.domElement.style.display = "block";

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(BACKGROUND_COLOR);
  scene.fog = new THREE.FogExp2(FOG_COLOR, FOG_DENSITY);

  const size = (): { w: number; h: number } => ({
    w: Math.max(1, container.clientWidth || window.innerWidth),
    h: Math.max(1, container.clientHeight || window.innerHeight),
  });
  const { w, h } = size();
  renderer.setSize(w, h);

  const target = new THREE.WebGLRenderTarget(w * pixelRatio, h * pixelRatio, {
    type: THREE.HalfFloatType,
    samples: MSAA_SAMPLES,
  });
  target.texture.name = "Composer.rt1";
  const composer = new EffectComposer(renderer, target);
  composer.setPixelRatio(pixelRatio);
  composer.setSize(w, h);

  const renderPass = new RenderPass(scene, camera);
  const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(w, h),
    BLOOM.strength,
    BLOOM.radius,
    BLOOM.threshold,
  );
  const outputPass = new OutputPass();
  const filmPass = new ShaderPass(FilmShader);
  composer.addPass(renderPass);
  composer.addPass(bloomPass);
  composer.addPass(outputPass);
  composer.addPass(filmPass);

  container.append(renderer.domElement);

  camera.aspect = w / h;
  camera.updateProjectionMatrix();

  const resize = (): void => {
    const s = size();
    const pr = capPixelRatio(window.devicePixelRatio);
    renderer.setPixelRatio(pr);
    renderer.setSize(s.w, s.h);
    composer.setPixelRatio(pr);
    composer.setSize(s.w, s.h);
    camera.aspect = s.w / s.h;
    camera.updateProjectionMatrix();
  };
  window.addEventListener("resize", resize);

  const timeUniform = filmPass.uniforms["time"]!;
  const bloomScratch = { strength: BLOOM.strength as number, radius: BLOOM.radius as number };

  return {
    renderer,
    composer,
    scene,
    camera,
    bloomPass,
    filmPass,
    setTime(t: number): void {
      // Keep the value small so float precision in the shader stays good.
      timeUniform.value = Number.isFinite(t) ? t % 1000 : 0;
    },
    setBloomBlend(p: number): void {
      bloomForProgress(p, bloomScratch);
      bloomPass.strength = bloomScratch.strength;
      bloomPass.radius = bloomScratch.radius;
    },
    render(): void {
      composer.render();
    },
    resize,
    dispose(): void {
      window.removeEventListener("resize", resize);
      composer.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
}
