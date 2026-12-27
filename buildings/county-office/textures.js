// textures.js — tileable procedural PBR texture sets
import * as THREE from 'three';

// ---------- periodic value noise (tiles seamlessly) ----------
const hash = (x, y, s) => {
  let h = (x * 374761393 + y * 668265263 + s * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
};
function vnoise(u, v, f, seed) {
  const x = u * f, y = v * f, xi = Math.floor(x), yi = Math.floor(y);
  const tx = x - xi, ty = y - yi;
  const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
  const a = hash(xi % f, yi % f, seed), b = hash((xi + 1) % f, yi % f, seed);
  const c = hash(xi % f, (yi + 1) % f, seed), d = hash((xi + 1) % f, (yi + 1) % f, seed);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}
function fbm(u, v, f, oct, seed) {
  let s = 0, a = 0.5, n = 0;
  for (let i = 0; i < oct; i++) { s += a * vnoise(u, v, f << i, seed + i); n += a; a *= 0.5; }
  return s / n;
}

function canvas(w, h) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; return c;
}
function tex(c, tile, srgb) {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(1 / tile, 1 / tile);           // UVs are in metres
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** fn(u,v) -> [r,g,b,height,roughness,metalness] */
function surface(size, tile, strength, fn) {
  const cm = canvas(size, size), cn = canvas(size, size), co = canvas(size, size);
  const xm = cm.getContext('2d'), xn = cn.getContext('2d'), xo = co.getContext('2d');
  const im = xm.createImageData(size, size), inn = xn.createImageData(size, size), io = xo.createImageData(size, size);
  const H = new Float32Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = y * size + x, p = i * 4;
    const [r, g, b, h, ro, me] = fn(x / size, y / size);
    H[i] = h;
    im.data.set([r, g, b, 255], p);
    io.data.set([255, ro * 255, me * 255, 255], p);
  }
  const at = (x, y) => H[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const nx = (at(x - 1, y) - at(x + 1, y)) * strength;
    const ny = (at(x, y + 1) - at(x, y - 1)) * strength;
    const l = Math.hypot(nx, ny, 1);
    inn.data.set([(nx / l * 0.5 + 0.5) * 255, (ny / l * 0.5 + 0.5) * 255, (1 / l * 0.5 + 0.5) * 255, 255], (y * size + x) * 4);
  }
  xm.putImageData(im, 0, 0); xn.putImageData(inn, 0, 0); xo.putImageData(io, 0, 0);
  const orm = tex(co, tile);
  return { map: tex(cm, tile, true), normalMap: tex(cn, tile), roughnessMap: orm, metalnessMap: orm };
}

const std = (set, extra = {}) =>
  new THREE.MeshStandardMaterial({ ...set, roughness: 1, metalness: 1, ...extra });

// ---------- surface recipes ----------
function speckle(rgb, { size = 512, tile = 2, amp = 26, rough = 0.9, metal = 0, strength = 2, streak = 0, seed = 1 } = {}) {
  return std(surface(size, tile, strength, (u, v) => {
    const fine = fbm(u, v, 96, 3, seed), big = fbm(u, v, 4, 4, seed + 9);
    const drip = streak ? Math.max(0, fbm(u, v * 0.0625, 32, 2, seed + 20) - 0.55) * streak * big : 0;
    const k = (fine - 0.5) * amp + (big - 0.5) * amp * 0.8 - drip * 90;
    return [rgb[0] + k, rgb[1] + k, rgb[2] + k, fine, rough + (fine - 0.5) * 0.15, metal];
  }));
}

/** Running-bond blocks / tiles with recessed joints */
function blocks(rgb, { size = 1024, tile = 2.4, cols = 2, rows = 6, joint = 0.006, offset = 0.5, rough = 0.85, vary = 18, seed = 3 } = {}) {
  return std(surface(size, tile, 3, (u, v) => {
    const row = Math.floor(v * rows);
    const uu = u * cols + (row % 2) * offset;
    const col = Math.floor(uu) % cols;
    const fx = (uu % 1) / cols, fy = (v * rows % 1) / rows;
    const edge = Math.min(fx, 1 / cols - fx, fy, 1 / rows - fy);
    const j = edge < joint ? 1 : 0;
    const bevel = Math.min(1, edge / (joint * 3));
    const n = fbm(u, v, 64, 4, seed), stain = fbm(u, v, 3, 4, seed + 5);
    const k = (hash(col, row, seed) - 0.5) * vary + (n - 0.5) * 30 + (stain - 0.5) * 22 - j * 34;
    return [rgb[0] + k, rgb[1] + k, rgb[2] + k, bevel * 1.4 + n * 0.5, j ? 0.98 : rough, 0];
  }));
}

function wood(rgb, tile = 1.2) {
  return std(surface(512, tile, 1.2, (u, v) => {
    const warp = fbm(u, v, 4, 3, 40);
    const g = Math.sin((v * 24 + warp * 6) * Math.PI * 2) * 0.5 + 0.5;
    const n = fbm(u, v, 64, 2, 41);
    const k = (g - 0.5) * 30 + (n - 0.5) * 18;
    return [rgb[0] + k, rgb[1] + k * 0.8, rgb[2] + k * 0.6, g * 0.3, 0.5 + n * 0.15, 0];
  }));
}

function ribbed() {               // roll-up garage door slats
  return std(surface(512, 1.0, 4, (u, v) => {
    const f = (v * 6) % 1, n = fbm(u, v, 48, 3, 55);
    const h = f < 0.08 ? 0 : Math.sin(f * Math.PI);
    const k = (n - 0.5) * 20 + (f < 0.08 ? -40 : 0);
    return [142 + k, 143 + k, 140 + k, h * 2, 0.5, 0.45];
  }));
}

export function decal(w, h, draw, extra = {}) {
  const c = canvas(w, h); draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return new THREE.MeshStandardMaterial({ map: t, transparent: true, alphaTest: 0.05, roughness: 0.6, ...extra });
}

export function createMaterials(overrides = {}) {
  const flat = (color, roughness = 0.6, metalness = 0, extra = {}) =>
    new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });

  const M = {
    stucco: blocks([199, 184, 153], { cols: 2, rows: 6, joint: 0.0025, vary: 9 }),
    trim: speckle([214, 202, 174], { amp: 22, rough: 0.82, streak: 0.6 }),
    base: blocks([165, 150, 123], { cols: 3, rows: 5, tile: 1.8, joint: 0.008 }),
    concrete: speckle([162, 160, 153], { amp: 34, tile: 2.5, streak: 0.5, seed: 4 }),
    sidewalk: blocks([170, 168, 160], { cols: 1, rows: 1, tile: 1.6, offset: 0, joint: 0.006 }),
    asphalt: speckle([66, 68, 70], { size: 1024, tile: 4, amp: 48, strength: 3, seed: 7 }),
    grass: speckle([92, 108, 58], { tile: 3, amp: 70, rough: 1, seed: 8 }),
    roof: speckle([105, 103, 98], { tile: 3, amp: 36, seed: 11 }),
    paint: speckle([218, 214, 202], { amp: 8, rough: 0.88, strength: 0.8, seed: 12 }),
    tile: blocks([172, 169, 158], { cols: 4, rows: 4, tile: 2, offset: 0, rough: 0.35, vary: 10, joint: 0.003 }),
    carpet: speckle([70, 78, 92], { tile: 1, amp: 34, rough: 1, seed: 13 }),
    ceiling: blocks([226, 224, 216], { size: 512, cols: 2, rows: 2, tile: 1.2, offset: 0, joint: 0.006, vary: 4 }),
    wood: wood([128, 88, 54]),
    garage: ribbed(),
    steel: speckle([150, 154, 158], { tile: 1, amp: 12, rough: 0.38, metal: 0.85, seed: 14 }),
    frame: flat(0x252a2e, 0.42, 0.7),
    darkMetal: flat(0x3b4044, 0.5, 0.65),
    gold: flat(0xb8933f, 0.34, 0.9),
    bronze: flat(0x5b4525, 0.45, 0.8),
    glass: new THREE.MeshPhysicalMaterial({
      color: 0x8fb0bd, roughness: 0.04, metalness: 0, transparent: true, opacity: 0.28,
      envMapIntensity: 1.8, side: THREE.DoubleSide, depthWrite: false
    }),
    black: flat(0x111316, 0.28, 0.45),
    white: flat(0xe9eae6, 0.3, 0.2),
    rubber: flat(0x141414, 0.92),
    plastic: flat(0x2a2d31, 0.55),
    red: flat(0xa9231d, 0.4, 0.15),
    blue: flat(0x24406e, 0.5, 0.1),
    orange: flat(0xe4621b, 0.55),
    yellow: flat(0xd7a914, 0.6),
    green: flat(0x33523d, 0.6, 0.3),
    cardboard: speckle([158, 122, 78], { size: 256, tile: 1, amp: 20, seed: 15 }),
    fabric: speckle([64, 72, 80], { size: 256, tile: 0.5, amp: 30, rough: 1, seed: 16 }),
    bark: speckle([86, 70, 52], { size: 256, tile: 0.8, amp: 70, strength: 5, seed: 17 }),
    // emissives (driven by time of day)
    lamp: flat(0xfff6e0, 0.4, 0, { emissive: 0xffedc4, emissiveIntensity: 1 }),
    extLamp: flat(0xfff0d0, 0.4, 0, { emissive: 0xffc77a, emissiveIntensity: 0.1 }),
    beaconR: flat(0x801010, 0.2, 0, { emissive: 0xff1010, emissiveIntensity: 0.2 }),
    beaconB: flat(0x102080, 0.2, 0, { emissive: 0x1040ff, emissiveIntensity: 0.2 }),
  };

  // chain link (alpha tested)
  M.chain = decal(256, 256, (x) => {
    x.strokeStyle = '#a9b0b4'; x.lineWidth = 5;
    for (let i = -256; i <= 512; i += 32) {
      x.beginPath(); x.moveTo(i, 0); x.lineTo(i + 256, 256); x.stroke();
      x.beginPath(); x.moveTo(i, 0); x.lineTo(i - 256, 256); x.stroke();
    }
  }, { side: THREE.DoubleSide, metalness: 0.7, roughness: 0.4, transparent: false, alphaTest: 0.4 });
  M.chain.map.wrapS = M.chain.map.wrapT = THREE.RepeatWrapping;

  // leaf cluster card
  M.leaf = decal(256, 256, (x) => {
    for (let i = 0; i < 420; i++) {
      const a = hash(i, 1, 2) * 6.283, r = Math.sqrt(hash(i, 2, 2)) * 115;
      x.fillStyle = `hsl(${82 + hash(i, 3, 2) * 30},${30 + hash(i, 4, 2) * 22}%,${20 + hash(i, 5, 2) * 24}%)`;
      x.beginPath();
      x.ellipse(128 + Math.cos(a) * r, 128 + Math.sin(a) * r, 12, 6, a * 3, 0, 6.283);
      x.fill();
    }
  }, { side: THREE.DoubleSide, transparent: false, alphaTest: 0.5, roughness: 0.95 });

  const screen = (hue) => {
    const m = decal(256, 160, (x, w, h) => {
      x.fillStyle = `hsl(${hue},45%,10%)`; x.fillRect(0, 0, w, h);
      x.fillStyle = `hsl(${hue},60%,35%)`; x.fillRect(0, 0, w, 16);
      for (let i = 0; i < 11; i++) {
        x.fillStyle = `hsl(${hue + i * 7},70%,${45 + (i % 3) * 10}%)`;
        x.fillRect(10, 26 + i * 12, 30 + hash(i, hue, 1) * 110, 4);
      }
      x.strokeStyle = '#4fd';
      for (let i = 0; i < 5; i++) x.strokeRect(160 + i * 6, 30 + i * 18, 70 - i * 9, 14);
    });
    m.emissive.set(0xffffff); m.emissiveMap = m.map; m.emissiveIntensity = 0.8;
    return m;
  };
  M.screenA = screen(205); M.screenB = screen(150);

  return Object.assign(M, overrides);
}