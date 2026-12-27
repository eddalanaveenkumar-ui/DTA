import * as THREE from 'three';

/* ---------- tileable noise ---------- */
export function hash(i, j) {
  let h = (Math.imul(i | 0, 374761393) + Math.imul(j | 0, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}
const wrap = (a, n) => ((a % n) + n) % n;
const fract = a => a - Math.floor(a);
const clamp01 = a => Math.min(1, Math.max(0, a));

// value noise, periodic in u,v ∈ [0,1) with independent frequencies
function vn(u, v, px, py) {
  const x = u * px, y = v * py, xi = Math.floor(x), yi = Math.floor(y);
  let xf = x - xi, yf = y - yi;
  xf = xf * xf * (3 - 2 * xf); yf = yf * yf * (3 - 2 * yf);
  const x0 = wrap(xi, px), x1 = wrap(xi + 1, px), y0 = wrap(yi, py), y1 = wrap(yi + 1, py);
  const a = hash(x0, y0), b = hash(x1, y0), c = hash(x0, y1), d = hash(x1, y1);
  return a + (b - a) * xf + (c - a) * yf + (a - b - c + d) * xf * yf;
}
const fbm = (u, v, p) => vn(u, v, p, p) * 0.55 + vn(u, v, p * 2, p * 2) * 0.3 + vn(u, v, p * 4, p * 4) * 0.15;

/* ---------- map / normal / ORM generator ----------
   fn(u, v, out) fills out = [r,g,b,height,roughness,metalness]           */
function makePBR(size, meters, strength, fn) {
  const canv = () => { const c = document.createElement('canvas'); c.width = c.height = size; return c; };
  const cMap = canv(), cNrm = canv(), cOrm = canv();
  const map = new ImageData(size, size), nrm = new ImageData(size, size), orm = new ImageData(size, size);
  const H = new Float32Array(size * size), o = [0, 0, 0, 0, 0, 0];
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    o[5] = 0;
    fn((x + 0.5) / size, 1 - (y + 0.5) / size, o);
    const i = y * size + x, k = i * 4;
    map.data[k] = o[0]; map.data[k + 1] = o[1]; map.data[k + 2] = o[2]; map.data[k + 3] = 255;
    H[i] = o[3];
    orm.data[k] = 255; orm.data[k + 1] = o[4] * 255; orm.data[k + 2] = o[5] * 255; orm.data[k + 3] = 255;
  }
  const s = strength * size / 1024;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const nx = -(H[y * size + wrap(x + 1, size)] - H[y * size + wrap(x - 1, size)]) * s;
    const ny = (H[wrap(y + 1, size) * size + x] - H[wrap(y - 1, size) * size + x]) * s;
    const l = Math.hypot(nx, ny, 1), k = (y * size + x) * 4;
    nrm.data[k] = (nx / l * 0.5 + 0.5) * 255;
    nrm.data[k + 1] = (ny / l * 0.5 + 0.5) * 255;
    nrm.data[k + 2] = (1 / l * 0.5 + 0.5) * 255;
    nrm.data[k + 3] = 255;
  }
  cMap.getContext('2d').putImageData(map, 0, 0);
  cNrm.getContext('2d').putImageData(nrm, 0, 0);
  cOrm.getContext('2d').putImageData(orm, 0, 0);
  const tex = (c, srgb) => {
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(1 / meters, 1 / meters);       // geometry UVs are in metres
    t.anisotropy = 8;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  const ormT = tex(cOrm);
  return { map: tex(cMap, true), normalMap: tex(cNrm), roughnessMap: ormT, metalnessMap: ormT };
}

const set = (o, r, g, b, k, h, rough, metal = 0) => {
  o[0] = r * k; o[1] = g * k; o[2] = b * k; o[3] = h; o[4] = clamp01(rough); o[5] = metal;
};

/* ---------- painters ---------- */
function boardBatten(base) {
  return (u, v, o) => {
    const n = 8, x = u * n, i = Math.floor(x), f = x - i;
    const batten = f < 0.09 || f > 0.91;
    const grain = vn(u, v, 256, 6) * 0.6 + vn(u, v, 96, 3) * 0.4;
    const weather = fbm(u, v, 4);
    let k = 0.72 + grain * 0.4 + (hash(batten ? Math.round(x) % n : i, 7) - 0.5) * 0.25;
    const gap = (f > 0.09 && f < 0.12) || (f > 0.88 && f < 0.91);
    const ky = fract(v * 2 + hash(i, 3)), knot = Math.hypot((f - 0.5) * 0.3, (ky - 0.5) * 0.9);
    if (!batten && hash(i, 11) > 0.5 && knot < 0.028) k *= 0.55;
    if (gap) k *= 0.45;
    const grey = clamp01((weather - 0.55) * 1.8);
    set(o, base[0] + (128 - base[0]) * grey, base[1] + (112 - base[1]) * grey, base[2] + (98 - base[2]) * grey,
      k, (batten ? 1 : gap ? 0 : 0.35) + grain * 0.12, 0.78 + weather * 0.15);
  };
}
function planks(base, n, rough) {
  return (u, v, o) => {
    const x = u * n, i = Math.floor(x), f = x - i;
    const vv = fract(v + hash(i, 5));
    const seam = f < 0.025 || vv < 0.004;
    const grain = vn(u, v, 200, 5) * 0.6 + vn(u, v, 64, 9) * 0.4;
    const k = (0.75 + grain * 0.35 + (hash(i, 9) - 0.5) * 0.25 - (fbm(u, v, 6) - 0.5) * 0.3) * (seam ? 0.45 : 1);
    set(o, ...base, k, seam ? 0 : 0.5 + grain * 0.15, rough + grain * 0.15);
  };
}
const shingles = (u, v, o) => {
  const rows = 14, y = v * rows, r = Math.floor(y), fy = y - r;
  const x = u * 10 + hash(r, 1), c = Math.floor(x), fx = x - c;
  const id = hash(wrap(c, 10), r), slot = fx < 0.05;
  const grain = vn(u, v, 300, 20), moss = clamp01((fbm(u, v, 5) - 0.6) * 4);
  let k = 0.65 + id * 0.55 + (grain - 0.5) * 0.3;
  if (slot) k *= 0.45;
  if (fy > 0.86) k *= 0.6;
  set(o, 94 - moss * 20, 78 + moss * 8, 66 - moss * 20, k, slot ? 0 : (1 - fy) * 0.8 + grain * 0.15, 0.88);
};
const stone = (u, v, o) => {
  const n = 5, wu = u + (fbm(u, v, 8) - 0.5) * 0.05, wv = v + (fbm(v, u, 8) - 0.5) * 0.05;
  const x = wu * n, y = wv * n * 1.4, ix = Math.floor(x), iy = Math.floor(y);
  let d1 = 9, d2 = 9, id = 0;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const cx = ix + i, cy = iy + j, hx = wrap(cx, n), hy = wrap(cy, 7);
    const d = Math.hypot(cx + 0.15 + hash(hx, hy) * 0.7 - x, cy + 0.15 + hash(hy + 31, hx) * 0.7 - y);
    if (d < d1) { d2 = d1; d1 = d; id = hash(hx + 77, hy + 13); } else if (d < d2) d2 = d;
  }
  const edge = d2 - d1, grain = fbm(u, v, 32);
  if (edge < 0.09) return set(o, 150, 140, 124, 0.65 + grain * 0.4, grain * 0.2, 0.97);
  const warm = hash(Math.floor(id * 999), 2);
  set(o, 125 + warm * 35, 115 + warm * 18, 102, 0.55 + id * 0.55 + (grain - 0.5) * 0.6,
    0.45 + clamp01(edge * 2) * 0.5 + grain * 0.25, 0.85);
};
const concrete = (u, v, o) => {
  const a = fbm(u, v, 5), b = vn(u, v, 256, 256);
  const stain = clamp01((fbm(u + 0.31, v + 0.17, 3) - 0.55) * 3);
  const crack = Math.abs(fbm(u, v, 4) - 0.5) < 0.004;
  set(o, 130, 126, 118, (0.8 + a * 0.3 + (b - 0.5) * 0.15) * (1 - stain * 0.35) * (crack ? 0.55 : 1),
    b * 0.15 + (crack ? 0 : 0.4), 0.85 - stain * 0.45);
};
const redPaint = (u, v, o) => {
  const a = fbm(u, v, 6), grain = vn(u, v, 180, 6);
  const chip = fbm(u + 0.5, v, 24) > 0.73;
  if (chip) return set(o, 105, 78, 58, 0.7 + grain * 0.4, 0.2, 0.85);
  set(o, 128, 36, 26, 0.75 + a * 0.35 + (grain - 0.5) * 0.2, 0.5 + grain * 0.1, 0.6);
};
const metal = (u, v, o) => {
  const a = fbm(u, v, 6), s = vn(u, v, 4, 300), rust = clamp01((fbm(u, v, 9) - 0.6) * 4);
  set(o, 120 + rust * 10, 122 - rust * 45, 124 - rust * 78, 0.75 + a * 0.3 + (s - 0.5) * 0.15,
    0.5 + s * 0.05, 0.38 + rust * 0.5, 0.9 - rust * 0.8);
};
const dirt = (u, v, o) => {
  const a = fbm(u, v, 4), peb = vn(u, v, 180, 180), g = vn(u, v, 420, 420);
  const stoneBit = peb > 0.74;
  set(o, stoneBit ? 165 : 142, stoneBit ? 150 : 112, stoneBit ? 132 : 80,
    0.65 + a * 0.55 + (g - 0.5) * 0.35, (stoneBit ? peb : 0.3) + g * 0.2 + a * 0.3, 0.96);
};
const bark = (u, v, o) => {
  const r = vn(u + vn(u, v, 6, 6) * 0.05, v, 24, 5), g = fbm(u, v, 32);
  const fur = r < 0.38;
  set(o, 128, 82, 55, (fur ? 0.4 : 0.8) + g * 0.4, fur ? 0 : r, 0.95);
};

/* ---------- canvas decals ---------- */
export function textTexture(lines, { w = 2048, h = 256, color = '#e9dfc6', bg = null, font = 'Georgia, serif' } = {}) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d');
  if (bg) { g.fillStyle = bg; g.fillRect(0, 0, w, h); }
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = color;
  const lh = h / lines.length;
  lines.forEach((t, i) => {
    g.font = `bold ${lh * 0.7}px ${font}`;
    g.fillText(t, w / 2, lh * (i + 0.53), w * 0.96);
  });
  g.globalCompositeOperation = bg ? 'source-atop' : 'destination-out';  // paint wear
  for (let i = 0; i < w * h / 500; i++) {
    g.fillStyle = `rgba(60,35,20,${hash(i, 4) * 0.55})`;
    g.fillRect(hash(i, 1) * w, hash(i, 2) * h, 1 + hash(i, 3) * 5, 1 + hash(i, 5) * 3);
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}
export function mapTexture() {
  const c = document.createElement('canvas'); c.width = 512; c.height = 384;
  const g = c.getContext('2d');
  g.fillStyle = '#d8d2b0'; g.fillRect(0, 0, 512, 384);
  for (let i = 0; i < 40; i++) {
    g.fillStyle = 'rgba(70,120,60,.25)'; g.beginPath();
    g.arc(hash(i, 1) * 512, hash(i, 2) * 384, 10 + hash(i, 3) * 45, 0, 7); g.fill();
  }
  g.strokeStyle = 'rgba(120,80,40,.5)';
  for (let r = 10; r < 200; r += 14) { g.beginPath(); g.ellipse(340, 140, r, r * 0.6, 0.5, 0, 7); g.stroke(); }
  g.strokeStyle = '#2b6ea8'; g.lineWidth = 6; g.beginPath(); g.moveTo(0, 300);
  g.bezierCurveTo(150, 180, 260, 390, 512, 250); g.stroke();
  g.fillStyle = '#b22'; for (let i = 0; i < 9; i++) { g.beginPath(); g.arc(hash(i, 8) * 480 + 16, hash(i, 9) * 350 + 16, 6, 0, 7); g.fill(); }
  g.fillStyle = '#222'; g.font = 'bold 24px sans-serif'; g.fillText('DISTRICT 7 - FIRE RESPONSE', 16, 30);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
export function needleTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 512;
  const g = c.getContext('2d');
  g.lineCap = 'round';
  g.strokeStyle = '#4a3523'; g.lineWidth = 9; g.beginPath(); g.moveTo(0, 256); g.lineTo(440, 256); g.stroke();
  for (let i = 0; i < 2600; i++) {
    const x = 30 + hash(i, 1) * 440, spread = 200 * (1 - x / 560);
    const y = 256 + (hash(i, 2) - 0.5) * 2 * spread;
    const a = (y - 256) * 0.006 + (hash(i, 3) - 0.5) * 1.6, len = 18 + hash(i, 4) * 30;
    g.strokeStyle = `hsl(${82 + hash(i, 5) * 35},${30 + hash(i, 6) * 20}%,${17 + hash(i, 7) * 22}%)`;
    g.lineWidth = 2.5; g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len); g.stroke();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

/* ---------- material library ---------- */
export function createMaterials(size = 1024) {
  const half = Math.max(256, size >> 1);
  const pbr = (s, m, str, fn, extra = {}) =>
    new THREE.MeshStandardMaterial({ ...makePBR(s, m, str, fn), roughness: 1, metalness: 1, ...extra });
  const flat = (color, roughness = 0.7, metalness = 0, extra = {}) =>
    new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });
  return {
    siding: pbr(size, 2.4, 5, boardBatten([132, 76, 48])),
    trim: pbr(half, 1.5, 3, planks([86, 54, 36], 6, 0.7)),
    interior: pbr(half, 2.0, 3, planks([182, 134, 86], 10, 0.6)),
    floorWood: pbr(half, 2.0, 3, planks([142, 98, 62], 12, 0.45)),
    roof: pbr(size, 2.4, 7, shingles),
    stone: pbr(size, 1.8, 9, stone),
    concrete: pbr(half, 4, 2, concrete),
    redWood: pbr(half, 1.6, 3, redPaint),
    metal: pbr(half, 1.0, 1.5, metal),
    dirt: pbr(size, 5, 5, dirt),
    bark: pbr(half, 1.2, 8, bark),
    red: new THREE.MeshPhysicalMaterial({ color: 0xa9160f, roughness: 0.32, metalness: 0.2, clearcoat: 1, clearcoatRoughness: 0.15 }),
    black: flat(0x141414, 0.6, 0.2),
    rubber: flat(0x161616, 0.95),
    chrome: flat(0xd5d8da, 0.18, 1),
    white: flat(0xe8e6df, 0.55),
    yellow: flat(0xe2b318, 0.55),
    orange: flat(0xe8590c, 0.6),
    tan: flat(0x9c8250, 0.95),
    canvas: flat(0x3d4f3a, 0.95),
    blue: flat(0x23466e, 0.8),
    rock: flat(0x8a857b, 0.95, 0, { flatShading: true }),
    bush: flat(0x4d6330, 0.95, 0, { flatShading: true }),
    grass: flat(0x8d9048, 1, 0, { side: THREE.DoubleSide }),
    glass: new THREE.MeshPhysicalMaterial({ color: 0x9dbfca, roughness: 0.04, metalness: 0, transparent: true, opacity: 0.26, depthWrite: false, side: THREE.DoubleSide }),
    lampInt: flat(0xfff1d0, 0.5, 0, { emissive: 0xffd596, emissiveIntensity: 1 }),
    lampExt: flat(0xfff1d0, 0.5, 0, { emissive: 0xffbf70, emissiveIntensity: 0 }),
    screen: flat(0x08140f, 0.2, 0, { emissive: 0x2fbf8a, emissiveIntensity: 0.9 }),
    beacon: flat(0x550000, 0.3, 0, { emissive: 0xff1a08, emissiveIntensity: 0 }),
  };
}