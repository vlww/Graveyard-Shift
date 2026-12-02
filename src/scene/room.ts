/**
 * The abandoned arcade room (brief §3): checker floor, back wall + baseboard,
 * EXIT sign with its red light, the moonlight SpotLight with a window-pane
 * cookie, the hemisphere ambient, and soft contact-shadow decals under the
 * machines.
 *
 * All canvases are painted once in `buildRoom()`; nothing here allocates per
 * frame. Later tasks reach the handles on the returned `Room`:
 * - task 11 (cabinets) repositions `contactShadows` or calls `addContactShadow`;
 * - the atmosphere controller (§9) drives `moon.intensity` against
 *   `moonBaseIntensity` (clouds) and flickers the EXIT sign through `exit`.
 *
 * Verified against three 0.187.0: `SpotLight.map` projects a cookie through
 * the light's shadow/projection matrix (supported since r162); the map is
 * multiplied into the light color.
 */
import * as THREE from "three";
import {
  EXIT_GLYPHS,
  FLOOR_ALBEDO_MIN,
  FLOOR_GROUT,
  FLOOR_TILE_DARK,
  FLOOR_TILE_LIGHT,
  WALL_ALBEDO_MIN,
  WALL_BOTTOM,
  WALL_TOP,
  applyGrainClamped,
  boxBlur,
  hexCss,
  mulberry32,
  windowPaneMask,
} from "./roomTextures";
// -- Configuration (brief §3) ------------------------------------------------
export const FLOOR_SIZE = 30;
/** 4x4 tiles per texture repeat, 24 repeats over 30 m: tiles ~31 cm. */
export const FLOOR_REPEAT = 24;
export const FLOOR_ROUGHNESS = 0.5;
export const WALL_Z = -1.25;
export const WALL_HEIGHT = 6;
export const EXIT_POSITION = new THREE.Vector3(-3.4, 2.45, -1.2);
export const EXIT_LIGHT = { color: 0xff2a18, intensity: 1.2, distance: 3 } as const;
export const MOON = {
  color: 0x8096dc,
  intensity: 140,
  distance: 16,
  angle: 0.42,
  penumbra: 0.35,
  decay: 1.4,
  position: [-4.2, 4.6, 3.2],
  target: [0.7, 0, -0.2],
  shadowMapSize: 2048,
  shadowBias: -0.0004,
} as const;
export const HEMI = { sky: 0x1d1934, ground: 0x050308, intensity: 0.3 } as const;
export const CONTACT_SHADOW_SIZE = { x: 1.25, z: 1.35 } as const;
/** Placeholder decal spots; task 11 moves them under the actual cabinets. */
export const DEFAULT_MACHINE_SPOTS: ReadonlyArray<{ x: number; z: number; yaw: number }> = [
  { x: 0, z: 0, yaw: 0 },
  { x: -0.95, z: 0, yaw: 0 },
  { x: 0.95, z: 0, yaw: 0 },
  { x: -1.9, z: 0, yaw: 0 },
  { x: 1.9, z: 0, yaw: 0 },
];
// -- Public API --------------------------------------------------------------
export interface ExitSign {
  mesh: THREE.Mesh;
  /** The front-face material carrying the EXIT emissive map. */
  faceMaterial: THREE.MeshStandardMaterial;
  light: THREE.PointLight;
  baseEmissiveIntensity: number;
  baseLightIntensity: number;
}
export interface Room {
  group: THREE.Group;
  floor: THREE.Mesh;
  wall: THREE.Mesh;
  /** The baseboard along the wall foot (the wall tendrils continue over it). */
  baseboard: THREE.Mesh;
  moon: THREE.SpotLight;
  /** The brief's moon intensity; the cloud drift scales from this. */
  moonBaseIntensity: number;
  hemi: THREE.HemisphereLight;
  exit: ExitSign;
  contactShadows: THREE.Mesh[];
  /** Add a contact-shadow decal under a machine at floor point (x, z). */
  addContactShadow(x: number, z: number, yaw?: number): THREE.Mesh;
}
export interface RoomOptions {
  /** `renderer.capabilities.getMaxAnisotropy()`; capped at 8. */
  maxAnisotropy?: number;
  /** Decal spots created up front (default: the five placeholder spots). */
  machineSpots?: ReadonlyArray<{ x: number; z: number; yaw: number }>;
  seed?: number;
}
// -- Canvas helpers ----------------------------------------------------------
function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d");
  if (!ctx) throw new Error("2D canvas unavailable");
  return [c, ctx];
}
function floorTextures(rand: () => number): { albedo: HTMLCanvasElement; rough: HTMLCanvasElement } {
  const S = 512;
  const tile = S / 4;
  const grout = 3;
  const [albedo, ctx] = makeCanvas(S, S);
  ctx.fillStyle = hexCss(FLOOR_GROUT);
  ctx.fillRect(0, 0, S, S);
  for (let ty = 0; ty < 4; ty++) {
    for (let tx = 0; tx < 4; tx++) {
      ctx.fillStyle = hexCss((tx + ty) % 2 === 0 ? FLOOR_TILE_LIGHT : FLOOR_TILE_DARK);
      // Grout straddles the texture edges (half on each side) so it tiles.
      ctx.fillRect(tx * tile + grout / 2, ty * tile + grout / 2, tile - grout, tile - grout);
    }
  }
  // Dark scuff ellipses. Low alpha; the clamp below keeps texels >= #20.
  for (let i = 0; i < 70; i++) {
    ctx.fillStyle = `rgba(8,6,12,${(0.05 + rand() * 0.12).toFixed(3)})`;
    ctx.beginPath();
    ctx.ellipse(rand() * S, rand() * S, 4 + rand() * 26, 2 + rand() * 9, rand() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }
  const img = ctx.getImageData(0, 0, S, S);
  applyGrainClamped(img.data, rand, 7, FLOOR_ALBEDO_MIN);
  ctx.putImageData(img, 0, 0);
  // Roughness (green channel is read). Material roughness 0.5 times this map:
  // tiles 0.78..1.0 (effective ~0.39..0.5, the faint sheen), grout fully rough.
  const [rough, rctx] = makeCanvas(S, S);
  rctx.fillStyle = "#fff";
  rctx.fillRect(0, 0, S, S);
  const rimg = rctx.getImageData(0, 0, S, S);
  const d = rimg.data;
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const gx = (x + grout / 2) % tile < grout;
      const gy = (y + grout / 2) % tile < grout;
      const v = gx || gy ? 255 : 200 + rand() * 55;
      const i = (y * S + x) * 4;
      d[i] = d[i + 1] = d[i + 2] = v;
    }
  }
  rctx.putImageData(rimg, 0, 0);
  return { albedo, rough };
}
function wallTexture(rand: () => number): HTMLCanvasElement {
  const W = 1024;
  const H = 512;
  const [c, ctx] = makeCanvas(W, H);
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, hexCss(WALL_TOP));
  g.addColorStop(1, hexCss(WALL_BOTTOM));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  // Grime patches: soft dark blotches, heavier toward the floor, plus streaks.
  // Drawn three times offset by +-W so they wrap across the repeat seam.
  for (let i = 0; i < 26; i++) {
    const x = rand() * W;
    const y = H * (0.25 + rand() * 0.75);
    const r = 30 + rand() * 120;
    const a = 0.08 + rand() * 0.18;
    for (const ox of [-W, 0, W]) {
      const rg = ctx.createRadialGradient(x + ox, y, 0, x + ox, y, r);
      rg.addColorStop(0, `rgba(6,4,8,${a.toFixed(3)})`);
      rg.addColorStop(1, "rgba(6,4,8,0)");
      ctx.fillStyle = rg;
      ctx.fillRect(x + ox - r, y - r, r * 2, r * 2);
    }
  }
  for (let i = 0; i < 18; i++) {
    const x = rand() * W;
    const y = rand() * H * 0.6;
    const len = 40 + rand() * 160;
    const lg = ctx.createLinearGradient(0, y, 0, y + len);
    lg.addColorStop(0, "rgba(8,6,10,0.16)");
    lg.addColorStop(1, "rgba(8,6,10,0)");
    ctx.fillStyle = lg;
    ctx.fillRect(x, y, 2 + rand() * 4, len);
  }
  const img = ctx.getImageData(0, 0, W, H);
  applyGrainClamped(img.data, rand, 6, WALL_ALBEDO_MIN);
  ctx.putImageData(img, 0, 0);
  return c;
}
function exitTexture(): HTMLCanvasElement {
  // Block glyphs instead of a web font: renders identically before and after
  // fonts load (brief §13).
  const W = 256;
  const H = 96;
  const [c, ctx] = makeCanvas(W, H);
  ctx.fillStyle = "#2a0504";
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = "#ff3a22";
  ctx.lineWidth = 4;
  ctx.strokeRect(6, 6, W - 12, H - 12);
  const word = "EXIT";
  const cell = 9;
  const gap = 10;
  const glyphW = 5 * cell;
  const totalW = word.length * glyphW + (word.length - 1) * gap;
  const x0 = Math.round((W - totalW) / 2);
  const y0 = Math.round((H - 7 * cell) / 2);
  ctx.fillStyle = "#ff4a30";
  for (let n = 0; n < word.length; n++) {
    const rows = EXIT_GLYPHS[word[n]!]!;
    for (let r = 0; r < 7; r++) {
      for (let col = 0; col < 5; col++) {
        if (rows[r]![col] === "#") {
          ctx.fillRect(x0 + n * (glyphW + gap) + col * cell, y0 + r * cell, cell, cell);
        }
      }
    }
  }
  return c;
}
function windowCookie(): HTMLCanvasElement {
  const S = 128;
  // Window spans the middle ~62% of the cone's projection, 2 cols x 3 rows.
  const mask = windowPaneMask(S, 2, 3, 0.62, 6);
  // Checkpoint 10.3: radius 2 -> 1 (3 passes, sigma ~2.4 -> ~1.4 px). At
  // radius 2 the 6 px mullions washed out on the floor and the pool read as
  // one blob; radius 1 keeps soft edges but distinct pane bands.
  const blurred = boxBlur(mask, S, S, 1, 3);
  const [c, ctx] = makeCanvas(S, S);
  const img = ctx.createImageData(S, S);
  for (let i = 0; i < blurred.length; i++) {
    const v = Math.round(Math.min(1, Math.max(0, blurred[i]!)) * 255);
    img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v;
    img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return c;
}
function contactShadowTexture(): HTMLCanvasElement {
  const S = 128;
  const [c, ctx] = makeCanvas(S, S);
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, S, S);
  const g = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  // Alpha mask (white = opaque shadow).
  g.addColorStop(0, "rgba(255,255,255,0.78)");
  g.addColorStop(0.45, "rgba(255,255,255,0.5)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);
  return c;
}
// -- Builder -----------------------------------------------------------------
export function buildRoom(opts: RoomOptions = {}): Room {
  const rand = mulberry32(opts.seed ?? 0x6a7e5d);
  const aniso = Math.max(1, Math.min(8, opts.maxAnisotropy ?? 1));
  const group = new THREE.Group();
  group.name = "Room";
  // Floor
  const { albedo, rough } = floorTextures(rand);
  const floorMap = new THREE.CanvasTexture(albedo);
  floorMap.colorSpace = THREE.SRGBColorSpace;
  const floorRough = new THREE.CanvasTexture(rough);
  floorRough.colorSpace = THREE.NoColorSpace;
  for (const t of [floorMap, floorRough]) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(FLOOR_REPEAT, FLOOR_REPEAT);
    t.anisotropy = aniso;
  }
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(FLOOR_SIZE, FLOOR_SIZE),
    new THREE.MeshStandardMaterial({
      map: floorMap,
      roughnessMap: floorRough,
      roughness: FLOOR_ROUGHNESS,
      metalness: 0,
    }),
  );
  floor.name = "Floor";
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  group.add(floor);
  // Back wall + baseboard
  const wallMap = new THREE.CanvasTexture(wallTexture(rand));
  wallMap.colorSpace = THREE.SRGBColorSpace;
  wallMap.wrapS = THREE.RepeatWrapping;
  wallMap.repeat.set(FLOOR_SIZE / 5, 1); // one 1024x512 canvas per 5 m x 6 m
  wallMap.anisotropy = aniso;
  const wall = new THREE.Mesh(
    new THREE.PlaneGeometry(FLOOR_SIZE, WALL_HEIGHT),
    new THREE.MeshStandardMaterial({ map: wallMap, roughness: 0.92, metalness: 0 }),
  );
  wall.name = "BackWall";
  wall.position.set(0, WALL_HEIGHT / 2, WALL_Z);
  wall.receiveShadow = true;
  group.add(wall);
  const baseboard = new THREE.Mesh(
    new THREE.BoxGeometry(FLOOR_SIZE, 0.12, 0.02),
    new THREE.MeshStandardMaterial({ color: 0x0e0b12, roughness: 0.6, metalness: 0 }),
  );
  baseboard.name = "Baseboard";
  baseboard.position.set(0, 0.06, WALL_Z + 0.01);
  baseboard.receiveShadow = true;
  group.add(baseboard);
  // EXIT sign
  const exitMap = new THREE.CanvasTexture(exitTexture());
  exitMap.colorSpace = THREE.SRGBColorSpace;
  const baseEmissiveIntensity = 2.4;
  const faceMaterial = new THREE.MeshStandardMaterial({
    color: 0x1a0303,
    emissive: 0xffffff,
    emissiveMap: exitMap,
    emissiveIntensity: baseEmissiveIntensity,
    roughness: 0.4,
  });
  const caseMaterial = new THREE.MeshStandardMaterial({
    color: 0x120708,
    emissive: 0x3a0604,
    roughness: 0.5,
  });
  // BoxGeometry face order: +x, -x, +y, -y, +z (front), -z.
  const exitMesh = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.16, 0.06), [
    caseMaterial,
    caseMaterial,
    caseMaterial,
    caseMaterial,
    faceMaterial,
    caseMaterial,
  ]);
  exitMesh.name = "ExitSign";
  exitMesh.position.copy(EXIT_POSITION);
  group.add(exitMesh);
  const exitLight = new THREE.PointLight(EXIT_LIGHT.color, EXIT_LIGHT.intensity, EXIT_LIGHT.distance);
  exitLight.name = "ExitLight";
  exitLight.position.set(EXIT_POSITION.x, EXIT_POSITION.y - 0.14, EXIT_POSITION.z + 0.12);
  group.add(exitLight);
  // Moonlight with window cookie
  const cookie = new THREE.CanvasTexture(windowCookie());
  cookie.colorSpace = THREE.SRGBColorSpace;
  const moon = new THREE.SpotLight(
    MOON.color,
    MOON.intensity,
    MOON.distance,
    MOON.angle,
    MOON.penumbra,
    MOON.decay,
  );
  moon.name = "Moonlight";
  moon.position.set(...MOON.position);
  moon.target.position.set(...MOON.target);
  moon.map = cookie;
  moon.castShadow = true;
  moon.shadow.mapSize.set(MOON.shadowMapSize, MOON.shadowMapSize);
  moon.shadow.bias = MOON.shadowBias;
  moon.shadow.camera.near = 1;
  moon.shadow.camera.far = MOON.distance;
  group.add(moon, moon.target);
  // Ambient
  const hemi = new THREE.HemisphereLight(HEMI.sky, HEMI.ground, HEMI.intensity);
  hemi.name = "Ambient";
  group.add(hemi);
  // Contact shadows: one shared geometry + material for every decal.
  const csTex = new THREE.CanvasTexture(contactShadowTexture());
  const csGeom = new THREE.PlaneGeometry(CONTACT_SHADOW_SIZE.x, CONTACT_SHADOW_SIZE.z);
  csGeom.rotateX(-Math.PI / 2);
  const csMat = new THREE.MeshBasicMaterial({
    color: 0x000000,
    alphaMap: csTex,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const contactShadows: THREE.Mesh[] = [];
  const addContactShadow = (x: number, z: number, yaw = 0): THREE.Mesh => {
    const m = new THREE.Mesh(csGeom, csMat);
    m.name = "ContactShadow";
    m.position.set(x, 0.002, z);
    m.rotation.y = yaw;
    m.renderOrder = 1;
    group.add(m);
    contactShadows.push(m);
    return m;
  };
  for (const s of opts.machineSpots ?? DEFAULT_MACHINE_SPOTS) addContactShadow(s.x, s.z, s.yaw);
  return {
    group,
    floor,
    wall,
    baseboard,
    moon,
    moonBaseIntensity: MOON.intensity,
    hemi,
    exit: {
      mesh: exitMesh,
      faceMaterial,
      light: exitLight,
      baseEmissiveIntensity,
      baseLightIntensity: EXIT_LIGHT.intensity,
    },
    contactShadows,
    addContactShadow,
  };
}
