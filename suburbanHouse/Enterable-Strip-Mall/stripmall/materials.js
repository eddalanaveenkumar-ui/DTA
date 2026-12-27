import * as THREE from 'three';

/* ───────── tileable value noise ───────── */
const hash = (x, y, s) => {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(s, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
};
const noise = (u, v, f, s) => {
  const x = u * f, y = v * f, ix = Math.floor(x), iy = Math.floor(y);
  let tx = x - ix, ty = y - iy;
  tx *= tx * (3 - 2 * tx); ty *= ty * (3 - 2 * ty);
  const a = hash(ix % f, iy % f, s), b = hash((ix + 1) % f, iy % f, s);
  const c = hash(ix % f, (iy + 1) % f, s), d = hash((ix + 1) % f, (iy + 1) % f, s);
  return a + (b - a) * tx + (c - a) * ty + (a - b - c + d) * tx * ty;
};
const fbm = (u, v, f, s, oct = 4) => {
  let sum = 0, amp = 0.5, norm = 0;
  for (let i = 0; i < oct; i++) {
    sum += noise(u, v, f << i, s + i) * amp;
    norm += amp; amp *= 0.5;
  }
  return sum / norm;
};

function canvasTex(canvas, srgb) {
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/**
 * Builds albedo + normal + packed roughness(G)/metalness(B) maps from one pixel function.
 * tile = world size in metres covered by one texture repeat.
 */
function pbr(size, tile, strength, fn, extra = {}) {
  const make = () => {
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const g = c.getContext('2d');
    return { c, g, img: g.createImageData(size, size) };
  };
  const col = make(), nrm = make(), orm = make();
  const height = new Float32Array(size * size);
  const o = { r: 0, g: 0, b: 0, h: 0, rough: 1, metal: 0 };

  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    o.h = 0; o.rough = 0.9; o.metal = 0;
    fn(x / size, y / size, o);
    const i = (y * size + x) * 4;
    col.img.data.set([o.r, o.g, o.b, 255], i);
    orm.img.data.set([255, o.rough * 255, o.metal * 255, 255], i);
    height[y * size + x] = o.h;
  }
  const H = (x, y) => height[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const nx = -(H(x + 1, y) - H(x - 1, y)) * strength;
    const ny = (H(x, y + 1) - H(x, y - 1)) * strength;
    const l = Math.hypot(nx, ny, 1);
    nrm.img.data.set([(nx / l * 0.5 + 0.5) * 255, (ny / l * 0.5 + 0.5) * 255,
      (1 / l * 0.5 + 0.5) * 255, 255], (y * size + x) * 4);
  }
  [col, nrm, orm].forEach(t => t.g.putImageData(t.img, 0, 0));
  const ormTex = canvasTex(orm.c);
  const m = new THREE.MeshStandardMaterial({
    map: canvasTex(col.c, true), normalMap: canvasTex(nrm.c),
    roughnessMap: ormTex, metalnessMap: ormTex, roughness: 1, metalness: 1, ...extra
  });
  m.userData.tile = tile;
  return m;
}

const rgb = (o, r, g, b, k = 1) => { o.r = r * k; o.g = g * k; o.b = b * k; };

/* Stucco with sand grain, blotching and rain streaks */
const stucco = (r, g, b, seed) => pbr(512, 3, 2.2, (u, v, o) => {
  const grain = fbm(u, v, 128, seed, 2), blotch = fbm(u, v, 4, seed + 9);
  const streak = Math.max(0, noise(u, v * 0.0, 48, seed + 3) - 0.62) * noise(u, v, 6, seed + 4);
  rgb(o, r, g, b, 0.9 + blotch * 0.14 + (grain - 0.5) * 0.12 - streak * 0.35);
  o.h = grain; o.rough = 0.93;
});

function brick(c1, seed) {
  return pbr(1024, 1.8, 3, (u, v, o) => {
    const rows = 24, cols = 8;
    const row = Math.floor(v * rows);
    const bu = u * cols + (row % 2) * 0.5, col = Math.floor(bu) % cols;
    const fu = bu % 1, fv = (v * rows) % 1;
    const grain = fbm(u, v, 160, seed, 3);
    if (fu < 0.045 || fv < 0.12) {                    // mortar joint
      rgb(o, 176, 166, 150, 0.85 + grain * 0.3); o.h = grain * 0.3; o.rough = 0.97;
    } else {
      const tone = 0.78 + hash(col, row, seed) * 0.38;
      rgb(o, c1[0], c1[1], c1[2], tone * (0.85 + grain * 0.3));
      o.h = 1 + grain * 0.5; o.rough = 0.86;
    }
  });
}

export function createSignTexture(text, bg, fg = '#fff', w = 1024, h = 192) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  g.fillStyle = bg; g.fillRect(0, 0, w, h);
  g.strokeStyle = fg; g.lineWidth = h * 0.04;
  g.strokeRect(h * 0.08, h * 0.08, w - h * 0.16, h - h * 0.16);
  let px = h * 0.56;
  const font = () => `bold ${px}px "Arial Narrow", Arial, sans-serif`;
  g.font = font();
  while (g.measureText(text).width > w * 0.9) { px -= 2; g.font = font(); }
  g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, w / 2, h / 2 + h * 0.03);
  for (let i = 0; i < 2500; i++) {                    // grime
    g.fillStyle = `rgba(40,30,20,${Math.random() * 0.08})`;
    g.fillRect(Math.random() * w, Math.random() * h, 2, 2 + Math.random() * 5);
  }
  return canvasTex(c, true);
}

function chainLink() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  g.strokeStyle = '#9aa0a3'; g.lineWidth = 5;
  for (let i = -128; i <= 256; i += 32) {
    g.beginPath(); g.moveTo(i, 0); g.lineTo(i + 128, 128); g.stroke();
    g.beginPath(); g.moveTo(i, 128); g.lineTo(i + 128, 0); g.stroke();
  }
  const m = new THREE.MeshStandardMaterial({
    map: canvasTex(c, true), alphaTest: 0.4, side: THREE.DoubleSide, metalness: 0.6, roughness: 0.45
  });
  m.userData.tile = 0.5;
  return m;
}

export function createMaterials(overrides = {}) {
  const flats = new Map();
  const M = {
    stucco: stucco(201, 174, 132, 11),
    cream: stucco(224, 208, 172, 23),
    rust: stucco(168, 104, 72, 31),
    paint: stucco(226, 222, 210, 41),
    brick: brick([158, 94, 66], 5),
    brickTan: brick([184, 142, 102], 8),
    concrete: pbr(512, 3, 1.6, (u, v, o) => {
      const n = fbm(u, v, 8, 51, 6), joint = (u * 2) % 1 < 0.008 || (v * 2) % 1 < 0.008;
      rgb(o, 176, 172, 162, (joint ? 0.6 : 0.82) + n * 0.34);
      o.h = joint ? -1 : n; o.rough = 0.92;
    }),
    asphalt: pbr(1024, 8, 2.5, (u, v, o) => {
      const fine = noise(u, v, 512, 61), patch = fbm(u, v, 5, 62);
      const crack = Math.abs(fbm(u, v, 6, 63, 5) - 0.5) < 0.004;
      rgb(o, 92, 94, 96, crack ? 0.45 : 0.7 + patch * 0.45 + (fine - 0.5) * 0.45);
      o.h = crack ? -1 : fine; o.rough = 0.95;
    }),
    roof: pbr(1024, 8, 1.2, (u, v, o) => {             // weathered TPO membrane
      const n = fbm(u, v, 6, 71, 5), seam = (u * 4) % 1 < 0.008;
      const pond = Math.max(0, fbm(u, v, 3, 72) - 0.58);
      rgb(o, 196, 196, 188, 0.86 + n * 0.22 - pond * 0.9 + (seam ? 0.08 : 0));
      o.h = seam ? 1 : n * 0.3; o.rough = 0.8 - pond;
    }),
    floor: pbr(512, 2.4, 1, (u, v, o) => {
      const cx = Math.floor(u * 8), cy = Math.floor(v * 8);
      const grout = (u * 8) % 1 < 0.02 || (v * 8) % 1 < 0.02;
      const speck = noise(u, v, 256, 81);
      rgb(o, 188, 178, 160, grout ? 0.6 : 0.9 + hash(cx, cy, 82) * 0.1 + (speck - 0.5) * 0.18);
      o.h = grout ? 0 : 1; o.rough = grout ? 0.9 : 0.28 + fbm(u, v, 6, 83) * 0.25;
    }),
    ceiling: pbr(512, 1.2, 1.5, (u, v, o) => {
      const grid = (u * 2) % 1 < 0.025 || (v * 2) % 1 < 0.025, pit = noise(u, v, 128, 91);
      rgb(o, 226, 226, 220, grid ? 0.75 : 0.92 + pit * 0.1);
      o.h = grid ? 2 : (pit < 0.3 ? -0.6 : 0);
    }),
    wood: pbr(512, 1.2, 1, (u, v, o) => {
      const grain = noise(u + fbm(u, v, 4, 101) * 0.15, v * 0.0, 64, 102);
      rgb(o, 140, 94, 56, 0.72 + grain * 0.35 + fbm(u, v, 8, 103) * 0.2);
      o.h = grain; o.rough = 0.45 + grain * 0.2;
    }),
    metal: pbr(512, 1, 0.6, (u, v, o) => {             // galvanised sheet
      const n = fbm(u, v, 16, 111, 4), rust = Math.max(0, fbm(u, v, 7, 112, 5) - 0.66) * 3;
      rgb(o, 168 - rust * 20, 172 - rust * 70, 174 - rust * 100, 0.85 + n * 0.3);
      o.h = n; o.rough = 0.38 + rust; o.metal = Math.max(0, 0.85 - rust);
    }),
    grass: pbr(512, 4, 2, (u, v, o) => {
      const blade = noise(u, v, 256, 121), n = fbm(u, v, 6, 122);
      rgb(o, 92 + n * 40, 118 + n * 30, 58, 0.65 + blade * 0.6); o.h = blade;
    }),
    fabric: pbr(256, 0.5, 1.2, (u, v, o) => {          // tinted per awning
      const weave = ((Math.floor(u * 64) + Math.floor(v * 64)) % 2);
      rgb(o, 255, 255, 255, 0.82 + weave * 0.08 + fbm(u, v, 6, 131) * 0.14); o.h = weave * 0.4;
    }),
    glass: new THREE.MeshPhysicalMaterial({
      color: 0x8fb4bd, transparent: true, opacity: 0.22, roughness: 0.04,
      metalness: 0.1, depthWrite: false, side: THREE.DoubleSide, envMapIntensity: 1.6
    }),
    frame: new THREE.MeshStandardMaterial({ color: 0x2b2b2d, roughness: 0.38, metalness: 0.75 }),
    chainLink: chainLink(),
    ceilingLamp: new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff4dc, emissiveIntensity: 1 }),
    porchLamp: new THREE.MeshStandardMaterial({ color: 0xffe2b0, emissive: 0xffc46b, emissiveIntensity: 0.2 }),
    screen: new THREE.MeshStandardMaterial({ color: 0x102030, emissive: 0x3b8fd8, emissiveIntensity: 0.9 }),
    beacon: new THREE.MeshStandardMaterial({ color: 0x551000, emissive: 0xff3300, emissiveIntensity: 0 }),
    ...overrides
  };
  /** Cached plain-colour material for small parts */
  M.flat = (color, rough = 0.6, metal = 0) => {
    const key = `${color}_${rough}_${metal}`;
    if (!flats.has(key)) flats.set(key, new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal }));
    return flats.get(key);
  };
  M.tint = (color) => {
    const m = M.fabric.clone();
    m.color.set(color); m.side = THREE.DoubleSide; m.userData.tile = 0.5;
    return m;
  };
  return M;
}