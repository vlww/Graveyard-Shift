// Deployment and judging readiness audit (Requirement 57, task 49.8; Vercel
// hosting, Requirement 58, task 50.3).
// Reads the shipped text files with Vite `?raw` imports and calls the build's
// `vendorChunk` directly.
import { describe, expect, it } from "vitest";
import indexHtml from "../index.html?raw";
import gitignore from "../.gitignore?raw";
import readme from "../README.md?raw";
import vercelJson from "../vercel.json?raw";
import { vendorChunk } from "../vite.config";

const SITE_URL = "https://playgraveyardshift.vercel.app/";
const OG_IMAGE = `${SITE_URL}og-image.png`;

function meta(attr: "name" | "property", key: string): string | null {
  const re = new RegExp(`<meta\\s+${attr}="${key.replace(/[:.]/g, "\\$&")}"\\s+content="([^"]*)"`);
  const m = indexHtml.replace(/\s+/g, " ").match(re);
  return m ? m[1]! : null;
}

describe("Page_Head (index.html)", () => {
  it("declares the favicon, title, description and theme-color", () => {
    expect(indexHtml).toMatch(/<link rel="icon" type="image\/svg\+xml" href="\/favicon\.svg"/);
    expect(indexHtml).toMatch(/<title>Graveyard Shift<\/title>/);
    expect(meta("name", "description")).toBeTruthy();
    expect(meta("name", "theme-color")).toBe("#020104");
  });
  it("declares Open Graph and Twitter tags with a 1200x630 image", () => {
    expect(meta("property", "og:title")).toBe("Graveyard Shift");
    expect(meta("property", "og:description")).toBeTruthy();
    expect(meta("property", "og:type")).toBe("website");
    expect(meta("property", "og:image:width")).toBe("1200");
    expect(meta("property", "og:image:height")).toBe("630");
    expect(meta("name", "twitter:card")).toBe("summary_large_image");
    expect(meta("name", "twitter:title")).toBeTruthy();
    expect(meta("name", "twitter:description")).toBeTruthy();
  });
  it("points og:image and twitter:image at the absolute Site_URL image (58.1)", () => {
    expect(meta("property", "og:image")).toBe(OG_IMAGE);
    expect(meta("name", "twitter:image")).toBe(OG_IMAGE);
  });
  it("declares og:url and the canonical link as the Site_URL (58.2)", () => {
    expect(meta("property", "og:url")).toBe(SITE_URL);
    expect(indexHtml).toContain(`<link rel="canonical" href="${SITE_URL}" />`);
  });
});

describe("vercel.json (Requirement 58.4, 58.5)", () => {
  const cfg = JSON.parse(vercelJson) as {
    framework: string;
    installCommand: string;
    buildCommand: string;
    outputDirectory: string;
    headers: { source: string; headers: { key: string; value: string }[] }[];
  };
  it("declares the Vite build settings", () => {
    expect(cfg.framework).toBe("vite");
    expect(cfg.installCommand).toBe("npm ci");
    expect(cfg.buildCommand).toBe("npm run build");
    expect(cfg.outputDirectory).toBe("dist");
  });
  it("sends an immutable one-year Cache-Control for /assets/", () => {
    const rule = cfg.headers.find((h) => h.source === "/assets/(.*)");
    expect(rule).toBeDefined();
    const cc = rule!.headers.find((h) => h.key === "Cache-Control");
    expect(cc?.value).toBe("public, max-age=31536000, immutable");
  });
});

describe(".gitignore", () => {
  const lines = gitignore.split(/\r?\n/).map((l) => l.trim());
  it("ignores .env and .env.*", () => {
    expect(lines).toContain(".env");
    expect(lines).toContain(".env.*");
  });
  it("has no pattern matching .kiro", () => {
    expect(lines.filter((l) => l && !l.startsWith("#") && l.includes(".kiro"))).toEqual([]);
    expect(lines.filter((l) => l === "*" || l === ".*" || l === "/*")).toEqual([]);
  });
});

describe("README", () => {
  const headings = [
    "# Graveyard Shift",
    "## Live demo",
    "## Screenshots",
    "## Controls",
    "## Features",
    "## Tech stack",
    "## Run locally",
    "## Deploying",
    "## Recording / demo tips",
    "## How Kiro was used",
    "## License",
  ];
  it("has the required headings in order", () => {
    const lines = readme.split(/\r?\n/);
    let at = -1;
    for (const h of headings) {
      const i = lines.findIndex((l, k) => k > at && l.trim() === h);
      expect(i, h).toBeGreaterThan(at);
      at = i;
    }
  });
  it("shows the Open Graph image and the reference screenshots", () => {
    expect(readme).toContain("public/og-image.png");
    for (const f of ["01-attract-row", "02-play-night1-ghosts", "03-play-night1-bats", "04-attract-title"]) {
      expect(readme).toContain(`docs/reference/${f}.png`);
    }
  });
  it("links the live demo to the Site_URL (58.6)", () => {
    const section = readme.split("## Live demo")[1]!.split("\n## ")[0]!;
    expect(section).toContain(SITE_URL);
    expect(readme).not.toMatch(/live demo URL goes here/i);
  });
  it("describes the Vercel import and drops the replace-og:image steps (58.7)", () => {
    const section = readme.split("## Deploying")[1]!.split("\n## ")[0]!;
    expect(section).toContain("vlww/Graveyard-Shift");
    expect(section).toContain("playgraveyardshift");
    expect(section).toContain("vercel.json");
    expect(section).toMatch(/push to `main`/);
    expect(readme).not.toMatch(/replace `?\.\/og-image\.png/i);
    expect(readme).not.toMatch(/<user>\.github\.io/);
  });
  it("names the six features, the briefs and fast-check", () => {
    for (const f of ["CRT lighting", "Creeping darkness", "The figure", "The night shift", "The ghost warning", "Brownouts"]) {
      expect(readme).toContain(f);
    }
    for (const b of ["docs/design-brief.md", "docs/feature-brief-2.md", "docs/polish-brief-3.md"]) {
      expect(readme).toContain(b);
    }
    expect(readme).toContain(".kiro/steering/");
    expect(readme).toContain("fast-check");
    expect(readme).toContain("Victor Lehr");
  });
  it("lists every demo URL parameter", () => {
    for (const p of ["?hour=", "?creep=", "?figure=", "?skipTitle=1", "?resetScores=1"]) {
      expect(readme).toContain(p);
    }
  });
});

describe("vendorChunk", () => {
  it("maps three core and addon modules to the three chunk", () => {
    expect(vendorChunk("/repo/node_modules/three/build/three.module.js")).toBe("three");
    expect(vendorChunk("/repo/node_modules/three/build/three.core.js")).toBe("three");
    expect(vendorChunk("/repo/node_modules/three/examples/jsm/postprocessing/EffectComposer.js")).toBe("three");
    expect(vendorChunk("C:\\repo\\node_modules\\three\\build\\three.module.js")).toBe("three");
  });
  it("leaves app code and other packages in the default chunks", () => {
    expect(vendorChunk("/repo/src/main.ts")).toBeUndefined();
    expect(vendorChunk("/repo/src/scene/three-helpers.ts")).toBeUndefined();
    expect(vendorChunk("/repo/node_modules/three-stdlib/index.js")).toBeUndefined();
  });
});
