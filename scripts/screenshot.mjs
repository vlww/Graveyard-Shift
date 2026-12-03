#!/usr/bin/env node
// Headless screenshot tool for visual checkpoints.
//
// One finite process: start a Vite dev server programmatically on a free port,
// open the page in headless Chromium (WebGL via SwiftShader), run a sequence of
// actions, write PNGs, then shut everything down. A hard timeout guarantees the
// process never hangs.
//
// Usage:
//   node scripts/screenshot.mjs [options and actions, processed in order]
//
// Options:
//   --out <prefix>     Output path prefix (default: shots/shot). A trailing
//                      ".png" is added. May be given again mid-sequence.
//   --size <WxH>       Viewport size (default 1280x800). Must precede actions.
//   --timeout <ms>     Hard timeout for the whole run (default 60000).
//   --url <path>       Page path to open (default "/").
//   --preview          Serve the production build in dist/ (vite preview)
//                      instead of the dev server. Run `npm run build` first.
//   --skipTitle        Append `skipTitle=1` to the page URL so the game opens
//                      straight into attract mode (no Title_Screen). Without
//                      it the page opens on the title, and the FIRST Enter
//                      only begins the shift (no coin); a coin then needs a
//                      second Enter after the ~1.6 s transition.
//   --noWebgl          Launch Chromium with WebGL disabled, to check the
//                      "webgl" Fallback_Screen (Requirement 57.15).
//
// Actions (run in the order given, after the page has loaded + fonts settled):
//   --wait <ms>        Sleep.
//   --keys <K[,K...]>  Press keys (Playwright names: Enter, Space, ArrowLeft...).
//   --down <K> / --up <K>  Hold / release a key.
//   --eval "<js>"      Evaluate JS in the page; a non-undefined result is printed.
//   --shot [suffix]    Screenshot to "<prefix><suffix>.png" (suffix optional).
//
// If no --shot action is given, one screenshot is taken at the end to
// "<prefix>.png".
//
// Examples (existing attract/play flows: pass --skipTitle, since Enter on the
// title begins the shift instead of inserting a coin):
//   npm run shot -- --skipTitle --wait 2500 --out shots/attract
//   npm run shot -- --skipTitle --keys Enter --wait 3500 --out shots/play
//   npm run shot -- --skipTitle --out shots/seq- --wait 2500 --shot attract \
//        --keys Enter --wait 3000 --shot banner --wait 2500 --shot play
// Title screen and entry:
//   npm run shot -- --out shots/title- --wait 2500 --shot title \
//        --keys Enter --wait 500 --shot neonout --wait 900 --shot black \
//        --wait 11000 --shot attract --keys Enter --wait 3500 --shot play
//
// Browser console errors/warnings and page errors are printed to stdout.

import { createServer, preview } from "vite";
import { chromium } from "playwright";
import { mkdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const argv = process.argv.slice(2);

let outPrefix = "shots/shot";
let width = 1280;
let height = 800;
let hardTimeout = 60000;
let urlPath = "/";
let usePreview = false;
let skipTitle = false;
let noWebgl = false;
const actions = [];

for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  const next = () => {
    const v = argv[++i];
    if (v === undefined) throw new Error(`Missing value for ${a}`);
    return v;
  };
  switch (a) {
    case "--size": {
      const [w, h] = next().split("x").map(Number);
      width = w;
      height = h;
      break;
    }
    case "--timeout":
      hardTimeout = Number(next());
      break;
    case "--preview":
      usePreview = true;
      break;
    case "--skipTitle":
      skipTitle = true;
      break;
    case "--noWebgl":
      noWebgl = true;
      break;
    case "--url":
      urlPath = next();
      break;
    case "--out":
      actions.push({ type: "out", value: next() });
      break;
    case "--wait":
      actions.push({ type: "wait", value: Number(next()) });
      break;
    case "--keys":
      actions.push({ type: "keys", value: next().split(",") });
      break;
    case "--down":
      actions.push({ type: "down", value: next() });
      break;
    case "--up":
      actions.push({ type: "up", value: next() });
      break;
    case "--eval":
      actions.push({ type: "eval", value: next() });
      break;
    case "--shot": {
      const v = argv[i + 1];
      const hasSuffix = v !== undefined && !v.startsWith("--");
      if (hasSuffix) i++;
      actions.push({ type: "shot", value: hasSuffix ? v : "" });
      break;
    }
    default:
      throw new Error(`Unknown argument: ${a}`);
  }
}

let server;
let browser;
let exitCode = 0;

async function cleanup() {
  try {
    if (browser) await browser.close();
  } catch {}
  try {
    if (server) await server.close();
  } catch {}
}

const killer = setTimeout(async () => {
  console.error(`[shot] hard timeout after ${hardTimeout} ms`);
  await Promise.race([cleanup(), new Promise((r) => setTimeout(r, 3000))]);
  process.exit(2);
}, hardTimeout);
killer.unref();

async function takeShot(page, suffix) {
  const path = resolve(root, `${outPrefix}${suffix}.png`);
  await mkdir(dirname(path), { recursive: true });
  await page.screenshot({ path });
  console.log(`[shot] wrote ${path}`);
}

try {
  let addr;
  if (usePreview) {
    // Production bundle from dist/. `close()` is on the preview server's
    // httpServer, so wrap it to match the dev server's interface.
    const pv = await preview({
      root,
      logLevel: "error",
      preview: { port: 0, strictPort: false, host: "127.0.0.1", open: false },
    });
    server = {
      close: () => new Promise((r) => pv.httpServer.close(() => r())),
    };
    addr = pv.httpServer.address();
  } else {
    server = await createServer({
      root,
      logLevel: "error",
      server: { port: 0, strictPort: false, host: "127.0.0.1", hmr: false },
    });
    await server.listen();
    addr = server.httpServer.address();
  }
  const base = `http://127.0.0.1:${addr.port}`;

  browser = await chromium.launch({
    headless: true,
    args: noWebgl
      ? ["--disable-webgl", "--disable-webgl2", "--disable-3d-apis"]
      : [
          "--use-gl=angle",
          "--use-angle=swiftshader",
          "--enable-unsafe-swiftshader",
          "--ignore-gpu-blocklist",
          "--enable-webgl",
        ],
  });
  const page = await browser.newPage({ viewport: { width, height } });

  page.on("console", (msg) => {
    const t = msg.type();
    if (t === "error" || t === "warning") {
      console.log(`[browser ${t}] ${msg.text()}`);
    }
  });
  page.on("pageerror", (err) => console.log(`[page error] ${err.message}`));
  page.on("requestfailed", (req) =>
    console.log(`[request failed] ${req.url()} ${req.failure()?.errorText ?? ""}`),
  );

  let pagePath = urlPath;
  if (skipTitle && !/[?&]skipTitle=/.test(pagePath)) {
    pagePath += (pagePath.includes("?") ? "&" : "?") + "skipTitle=1";
  }
  await page.goto(base + pagePath, { waitUntil: "load", timeout: 30000 });
  // Wait for web fonts to settle (bounded), then report which families loaded.
  const fontInfo = await page.evaluate(async () => {
    await Promise.race([
      document.fonts.ready,
      new Promise((r) => setTimeout(r, 5000)),
    ]);
    const fams = ["Creepster", "Press Start 2P", "Space Grotesk", "Permanent Marker"];
    return fams.map((f) => `${f}=${document.fonts.check(`12px "${f}"`)}`).join(" ");
  });
  console.log(`[shot] fonts: ${fontInfo}`);

  let shotTaken = false;
  for (const act of actions) {
    switch (act.type) {
      case "out":
        outPrefix = act.value;
        break;
      case "wait":
        await page.waitForTimeout(act.value);
        break;
      case "keys":
        for (const k of act.value) await page.keyboard.press(k);
        break;
      case "down":
        await page.keyboard.down(act.value);
        break;
      case "up":
        await page.keyboard.up(act.value);
        break;
      case "eval": {
        const res = await page.evaluate(act.value);
        if (res !== undefined) console.log(`[eval] ${JSON.stringify(res)}`);
        break;
      }
      case "shot":
        await takeShot(page, act.value);
        shotTaken = true;
        break;
    }
  }
  if (!shotTaken) await takeShot(page, "");
} catch (err) {
  console.error(`[shot] failed: ${err?.stack ?? err}`);
  exitCode = 1;
} finally {
  await cleanup();
  clearTimeout(killer);
  process.exit(exitCode);
}
