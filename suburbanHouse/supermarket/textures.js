// textures.js — procedural, tileable PBR texture + material library
import * as THREE from 'three';

export function rng(seed = 1) {
  return () => {
    seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Periodic value-noise FBM, precomputed once and sampled by every texture
const NS = 512;
function noiseField(freq, octaves, seed) {
  const out = new Float32Array(NS * NS), R = rng(seed);
  let amp = 0.5, total = 0;
  for (let o = 0; o < octaves; o++) {
    const f = freq << o, lat = new Float32Array(f * f).map(() => R());
    for (let y = 0; y < NS; y++) {
      const fy = (y / NS) * f, iy = fy | 0, ty = fy - iy, sy = ty * ty * (3 - 2 * ty);
      for (let x = 0; x < NS; x++) {
        const fx = (x / NS) * f, ix = fx | 0, tx = fx - ix, sx = tx * tx * (3 - 2 * tx);
        const a = lat[iy * f + ix], b = lat[iy * f + (ix + 1) % f];
        const c = lat[((iy + 1) % f) * f + ix], d = lat[((iy + 1) % f) * f + (ix + 1) % f];
        const top = a + (b - a) * sx, bot = c + (d - c) * sx;
        out[y * NS + x] += (top + (bot - top) * sy) * amp;
      }
    }
    total += amp; amp *= 0.5;
  }
  return out.map(v => v / total);
}

const BIG = noiseField(4, 5, 11), MID = noiseField(16, 4, 23), FINE = noiseField(128, 2, 37);
const S = (f, u, v) => f[(((v * NS) | 0) & 511) * NS + (((u * NS) | 0) & 511)];
const hash = (i, j) => { const s = Math.sin(i * 127.1 + j * 311.7) * 43758.5453; return s - Math.floor(s); };
const set = (o, rgb, k, h, ro, me = 0) => {
  o.r = rgb[0] * k; o.g = rgb[1] * k; o.b = rgb[2] * k; o.h = h; o.ro = ro; o.me = me;
};

function toTexture(canvas, srgb) {
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// Bake albedo, normal, roughness and metalness maps from one per-pixel function
function bake(size, strength, fn) {
  const make = () => {
    const c = document.createElement('canvas'); c.width = c.height = size;
    const g = c.getContext('2d'); return { c, g, d: g.createImageData(size, size) };
  };
  const col = make(), nor = make(), rou = make(), met = make();
  const H = new Float32Array(size * size), o = {};
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    fn(x / size, 1 - y / size, o);
    const i = (y * size + x) * 4;
    col.d.data.set([o.r, o.g, o.b, 255], i);
    const r = o.ro * 255, m = o.me * 255;
    rou.d.data.set([r, r, r, 255], i);
    met.d.data.set([m, m, m, 255], i);
    H[y * size + x] = o.h;
  }
  const at = (x, y) => H[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const nx = -(at(x + 1, y) - at(x - 1, y)) * strength;
    const ny = -(at(x, y - 1) - at(x, y + 1)) * strength;
    const l = Math.hypot(nx, ny, 1);
    nor.d.data.set([(nx / l * 0.5 + 0.5) * 255, (ny / l * 0.5 + 0.5) * 255, (1 / l * 0.5 + 0.5) * 255, 255], (y * size + x) * 4);
  }
  [col, nor, rou, met].forEach(k => k.g.putImageData(k.d, 0, 0));
  return { map: toTexture(col.c, true), normalMap: toTexture(nor.c), roughnessMap: toTexture(rou.c), metalnessMap: toTexture(met.c) };
}

// tile = [metres per texture repeat in U, in V]
function pbr(tile, size, strength, fn, extra = {}) {
  const m = new THREE.MeshStandardMaterial({ ...bake(size, strength, fn), roughness: 1, metalness: 1, ...extra });
  m.userData.tile = tile;
  return m;
}

const flat = (color, roughness = 0.6, metalness = 0, extra = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });

export function signTexture(text, {
  w = 1024, h = 256, bg = '#efe6d2', fg = '#c4161c', border = '#8a7a62', font = 'bold 150px Arial'
} = {}) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d');
  g.fillStyle = bg; g.fillRect(0, 0, w, h);
  g.strokeStyle = border; g.lineWidth = h * 0.05; g.strokeRect(0, 0, w, h);
  g.fillStyle = fg; g.font = font; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, w / 2, h / 2 + h * 0.03, w * 0.92);
  return toTexture(c, true);
}

function labelTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, 128, 128);
  g.fillStyle = '#f4efe0'; g.fillRect(10, 40, 108, 52);
  g.fillStyle = '#333'; g.font = 'bold 24px Arial'; g.textAlign = 'center'; g.fillText('FRESH', 64, 68);
  g.fillRect(24, 78, 80, 4);
  g.fillStyle = '#bbb'; g.fillRect(0, 0, 128, 12); g.fillRect(0, 112, 128, 16);
  return toTexture(c, true);
}

export function createMaterials() {
  const stucco = (rgb) => (u, v, o) => {
    const f = S(FINE, u, v), b = S(BIG, u, v);
    const streak = Math.max(0, S(MID, u * 6, v * 0.5) - 0.55) * 0.22;
    set(o, rgb, 0.9 + b * 0.16 + (f - 0.5) * 0.12 - streak, f * 0.7 + S(MID, u * 3, v * 3) * 0.3, 0.9);
  };
  const brushed = (rgb, rough, metal) => (u, v, o) => {
    const s = S(FINE, u * 0.1, v * 2), b = S(BIG, u, v);
    set(o, rgb, 0.85 + s * 0.2 + b * 0.1, s * 0.2, rough + (b - 0.5) * 0.3, metal);
  };

  return {
    stucco: pbr([4, 4], 512, 2.2, stucco([204, 176, 136])),
    stuccoLight: pbr([4, 4], 512, 2.0, stucco([224, 207, 174])),
    brick: pbr([2.4, 2.4], 1024, 5, (u, v, o) => {
      const row = Math.floor(v * 30), x = u * 10 + (row % 2) * 0.5, col = Math.floor(x) % 10;
      const fx = x % 1, fy = (v * 30) % 1, f = S(FINE, u, v);
      if (fx < 0.045 || fy < 0.13) set(o, [176, 158, 138], 0.85 + f * 0.3, 0.2 + f * 0.1, 0.95);
      else {
        const k = hash(col, row);
        set(o, k > 0.8 ? [112, 68, 50] : [148, 94, 65], 0.82 + k * 0.25 + (S(MID, u * 4, v * 4) - 0.5) * 0.35, 0.8 + f * 0.2, 0.82);
      }
    }),
    stone: pbr([2, 2], 512, 2.5, (u, v, o) => {
      const joint = u % 0.5 < 0.006, f = S(FINE, u * 2, v * 2);
      set(o, [197, 186, 165], joint ? 0.65 : 0.9 + f * 0.2, joint ? 0 : 0.6 + f * 0.3, 0.8);
    }),
    roof: pbr([9, 9], 512, 1.5, (u, v, o) => {
      const seam = (u * 4) % 1 < 0.012, dirt = Math.max(0, S(BIG, u * 2, v * 2) - 0.52);
      set(o, [184, 183, 177], 0.95 + S(FINE, u, v) * 0.1 - dirt * 0.8 - (seam ? 0.12 : 0), seam ? 0.9 : S(FINE, u, v) * 0.3, 0.85);
    }),
    asphalt: pbr([8, 8], 1024, 3, (u, v, o) => {
      const a = S(FINE, u * 3, v * 3), crack = Math.abs(S(BIG, u, v) - 0.5) < 0.004;
      set(o, [78, 80, 84], crack ? 0.45 : 0.65 + a * 0.6 + (S(BIG, u * 2, v * 2) - 0.5) * 0.3, crack ? 0 : a, 0.93);
    }),
    concrete: pbr([3, 3], 512, 2, (u, v, o) => {
      const j = u % 0.5 < 0.006 || v % 0.5 < 0.006, f = S(FINE, u * 2, v * 2);
      set(o, [184, 179, 169], j ? 0.6 : 0.85 + f * 0.15 + S(BIG, u, v) * 0.18, j ? 0 : 0.6 + f * 0.2, 0.88);
    }),
    floorTile: pbr([2.4, 2.4], 512, 1.2, (u, v, o) => {
      const g = (u * 4) % 1 < 0.012 || (v * 4) % 1 < 0.012;
      const k = hash(Math.floor(u * 4), Math.floor(v * 4)), m = S(MID, u * 2, v * 2);
      set(o, [218, 212, 198], g ? 0.62 : 0.92 + k * 0.05 + (m - 0.5) * 0.14, g ? 0 : 0.6, g ? 0.8 : 0.18 + S(BIG, u, v) * 0.2);
    }),
    ceiling: pbr([2.4, 2.4], 512, 2, (u, v, o) => {
      const g = (u * 4) % 1 < 0.025 || (v * 4) % 1 < 0.025, f = S(FINE, u * 4, v * 4);
      set(o, g ? [190, 192, 194] : [232, 231, 225], 0.94 + f * 0.1, g ? 1 : f * 0.5, 0.9);
    }),
    paint: pbr([3, 3], 512, 0.8, stucco([230, 226, 215])),
    darkMetal: pbr([1.5, 1.5], 512, 0.6, brushed([66, 68, 72], 0.45, 0.7)),
    galvanized: pbr([1.5, 1.5], 512, 0.8, brushed([174, 178, 180], 0.42, 0.75)),
    steel: pbr([1, 1], 256, 0.5, brushed([206, 210, 214], 0.28, 0.85)),
    wood: pbr([1.2, 1.2], 512, 2, (u, v, o) => {
      const p = Math.floor(v * 8), grain = S(MID, u * 0.5 + hash(p, 1), v * 12), gap = (v * 8) % 1 < 0.025;
      set(o, [172, 122, 74], gap ? 0.5 : 0.7 + grain * 0.55 + hash(p, 2) * 0.12, gap ? 0 : grain, 0.65);
    }),
    cardboard: pbr([1, 1], 256, 1, (u, v, o) => {
      const tape = Math.abs(u - 0.5) < 0.04;
      set(o, tape ? [150, 118, 78] : [180, 140, 92], 0.88 + S(FINE, u, v) * 0.24, S(FINE, u, v) * 0.4, tape ? 0.35 : 0.9);
    }),

    glass: new THREE.MeshPhysicalMaterial({ color: 0x9fc4cc, roughness: 0.04, metalness: 0.1, transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide }),
    carGlass: flat(0x1c2a33, 0.08, 0.6),
    white: flat(0xeeeeea, 0.45), black: flat(0x161718, 0.7), rubber: flat(0x101010, 0.92),
    red: flat(0xb8191f, 0.4), yellow: flat(0xe8b414, 0.55), orange: flat(0xee5a12, 0.5),
    green: flat(0x2f6b37, 0.7), blue: flat(0x1d4f8f, 0.5), soil: flat(0x4a3527, 1),
    bark: flat(0x5b4330, 1), leaf: flat(0xffffff, 0.85), lineWhite: flat(0xdedbd0, 0.8), lineYellow: flat(0xd6a51c, 0.8),
    product: flat(0xffffff, 0.55, 0, { map: labelTexture() }), fruit: flat(0xffffff, 0.45),
    carSilver: flat(0xaeb4ba, 0.25, 0.8), carBlack: flat(0x15171b, 0.22, 0.6), carWhite: flat(0xe9ebec, 0.25, 0.3),
    carRed: flat(0x8f1218, 0.25, 0.5), carBlue: flat(0x27476e, 0.25, 0.6),
    // emissive materials, driven by setTimeOfDay()
    lampInterior: flat(0xffffff, 0.4, 0, { emissive: 0xfff4e0, emissiveIntensity: 1.4 }),
    lampExterior: flat(0xddd8c8, 0.4, 0, { emissive: 0xffd7a0, emissiveIntensity: 0.1 }),
    screen: flat(0x08131a, 0.2, 0, { emissive: 0x3fb8d8, emissiveIntensity: 0.9 }),
    beacon: flat(0x661100, 0.3, 0, { emissive: 0xff5500, emissiveIntensity: 1 }),
  };
}