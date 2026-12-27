import * as THREE from 'three';

/* ---------- Tileable value noise ---------- */
const hash = (x, y, s) => {
  let h = (x * 374761393 + y * 668265263 + s * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
};
const smooth = t => t * t * (3 - 2 * t);
function vnoise(u, v, f, seed) {               // u,v in [0,1], wraps at f cells
  const x = u * f, y = v * f, xi = Math.floor(x), yi = Math.floor(y);
  const a = xi % f, b = yi % f, c = (xi + 1) % f, d = (yi + 1) % f;
  const tx = smooth(x - xi), ty = smooth(y - yi);
  const top = hash(a, b, seed) * (1 - tx) + hash(c, b, seed) * tx;
  const bot = hash(a, d, seed) * (1 - tx) + hash(c, d, seed) * tx;
  return top * (1 - ty) + bot * ty;
}
function fbm(u, v, f, oct, seed = 1) {
  let s = 0, a = 0.5, n = 0;
  for (let i = 0; i < oct; i++) { s += a * vnoise(u, v, f << i, seed + i); n += a; a *= 0.5; }
  return s / n;
}
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));

function canvasTex(cv, srgb) {
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/**
 * Bake albedo + normal + ORM (G=roughness, B=metalness) from one painter function.
 * painter(u, v) -> [r, g, b, height, roughness, metalness]
 */
function pbr(size, tile, painter, { bump = 2, ...params } = {}) {
  const make = () => { const c = document.createElement('canvas'); c.width = c.height = size; return c; };
  const cA = make(), cN = make(), cO = make();
  const [gA, gN, gO] = [cA, cN, cO].map(c => c.getContext('2d'));
  const A = gA.createImageData(size, size), N = gN.createImageData(size, size), O = gO.createImageData(size, size);
  const H = new Float32Array(size * size);

  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const [r, g, b, h, rough, metal] = painter(x / size, 1 - (y + 0.5) / size);
    const i = y * size + x, p = i * 4;
    H[i] = h;
    A.data.set([r, g, b, 255], p);
    O.data.set([255, clamp(rough) * 255, clamp(metal) * 255, 255], p);
  }
  const at = (x, y) => H[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const dx = (at(x - 1, y) - at(x + 1, y)) * bump, dy = (at(x, y + 1) - at(x, y - 1)) * bump;
    const l = Math.hypot(dx, dy, 1), p = (y * size + x) * 4;
    N.data.set([(dx / l * 0.5 + 0.5) * 255, (dy / l * 0.5 + 0.5) * 255, (1 / l * 0.5 + 0.5) * 255, 255], p);
  }
  gA.putImageData(A, 0, 0); gN.putImageData(N, 0, 0); gO.putImageData(O, 0, 0);
  const orm = canvasTex(cO);
  const m = new THREE.MeshStandardMaterial({
    map: canvasTex(cA, true), normalMap: canvasTex(cN), roughnessMap: orm, metalnessMap: orm,
    roughness: 1, metalness: 1, ...params
  });
  m.userData.tile = tile;   // metres covered by one texture repeat
  return m;
}

/* ---------- Painters ---------- */
function masonry(base, { joints = true, streak = 1, grime = 1, seed = 3 } = {}) {
  return (u, v) => {
    const big = fbm(u, v, 4, 5, seed), fine = fbm(u, v, 128, 2, seed + 9);
    const st = clamp((fbm(u, v * 0.0 + 0.37, 48, 3, seed + 20) - 0.52) * 4) * fbm(u, v, 6, 3, seed + 30) * streak;
    const dirt = clamp((fbm(u, v, 3, 4, seed + 40) - 0.5) * 2.5) * grime;
    const joint = joints && (u < 0.005 || v < 0.006 || Math.abs(v - 0.5) < 0.004);
    const tie = joints && Math.hypot((u * 4) % 1 - 0.5, (v * 4) % 1 - 0.5) < 0.025;
    const k = 1 + (big - 0.5) * 0.22 + (fine - 0.5) * 0.18 - st * 0.22 - dirt * 0.14 - (joint ? 0.28 : 0) - (tie ? 0.18 : 0);
    return [base[0] * k, base[1] * k, base[2] * k * (1 - dirt * 0.05),
      fine * 0.5 + big * 0.5 - (joint ? 1.5 : 0) - (tie ? 0.8 : 0), 0.86 + (fine - 0.5) * 0.2, 0];
  };
}
function paintedMetal(base, { wear = 0.6, rough = 0.5, metal = 0.35, seed = 11 } = {}) {
  return (u, v) => {
    const n = fbm(u, v, 8, 5, seed), chip = clamp((fbm(u, v, 24, 4, seed + 5) - (1 - wear * 0.36)) * 12);
    const k = 0.9 + n * 0.2;
    const rust = [112, 66, 38];
    const c = base.map((b, i) => b * k * (1 - chip) + rust[i] * chip);
    return [...c, n * 0.3 - chip * 0.4, rough + chip * 0.35, metal * (1 - chip * 0.5)];
  };
}

export function createPrisonMaterials(overrides = {}) {
  const M = {
    wall:      pbr(1024, 4, masonry([174, 167, 151], { seed: 3 }), { bump: 2.2 }),
    stucco:    pbr(1024, 4, masonry([190, 178, 154], { joints: false, streak: 0.7, seed: 7 }), { bump: 1.6 }),
    trim:      pbr(512, 2, masonry([160, 153, 138], { joints: false, seed: 13 })),
    plinth:    pbr(512, 2, masonry([112, 108, 100], { grime: 1.6, joints: false, seed: 17 })),
    interior:  pbr(512, 3, masonry([196, 198, 188], { joints: false, streak: 0.15, grime: 0.4, seed: 21 }), { bump: 0.8 }),
    block: pbr(512, 1.6, (u, v) => {                     // painted CMU block
      const row = Math.floor(v * 8), uu = (u * 4 + (row % 2) * 0.5) % 1, vv = (v * 8) % 1;
      const j = uu < 0.025 || vv < 0.05, n = fbm(u, v, 64, 3, 5);
      const k = (j ? 0.82 : 1) * (0.93 + n * 0.14);
      return [184 * k, 190 * k, 180 * k, (j ? -1 : 0) + n * 0.3, 0.75, 0];
    }),
    floor: pbr(512, 3, (u, v) => {                       // sealed concrete
      const n = fbm(u, v, 5, 6, 31), s = fbm(u, v, 96, 2, 32), j = u < 0.004 || v < 0.004;
      const k = 0.82 + n * 0.36 + (s - 0.5) * 0.15 - (j ? 0.3 : 0);
      return [128 * k, 127 * k, 122 * k, s * 0.2 - (j ? 1 : 0), 0.35 + n * 0.4, 0];
    }),
    ceiling: pbr(256, 1.2, (u, v) => {
      const j = u < 0.02 || v < 0.02, n = fbm(u, v, 64, 2, 33), k = j ? 0.7 : 0.94 + n * 0.1;
      return [205 * k, 205 * k, 198 * k, j ? -1 : n * 0.3, 0.9, 0];
    }),
    asphalt: pbr(1024, 6, (u, v) => {
      const g = fbm(u, v, 256, 2, 41), n = fbm(u, v, 4, 5, 42);
      const crack = Math.abs(fbm(u, v, 6, 5, 43) - 0.5) < 0.004;
      const k = 0.7 + g * 0.6 + (n - 0.5) * 0.3 - (crack ? 0.35 : 0);
      return [68 * k, 69 * k, 72 * k, g - (crack ? 1 : 0), 0.92, 0];
    }),
    grass: pbr(1024, 8, (u, v) => {
      const g = fbm(u, v, 256, 2, 51), n = fbm(u, v, 5, 5, 52), dry = clamp((n - 0.5) * 3);
      const k = 0.6 + g * 0.8;
      return [(82 + dry * 55) * k, (105 + dry * 25) * k, (48 + dry * 18) * k, g, 0.97, 0];
    }),
    roof: pbr(512, 4, (u, v) => {
      const g = fbm(u, v, 160, 2, 61), n = fbm(u, v, 4, 5, 62), seam = (u * 4) % 1 < 0.015;
      const k = 0.75 + g * 0.3 + n * 0.25 + (seam ? 0.2 : 0);
      return [88 * k, 88 * k, 86 * k, g * 0.5 + (seam ? 1 : 0), 0.9, 0];
    }),
    darkMetal: pbr(512, 2, paintedMetal([52, 56, 60], { wear: 0.35 })),
    steel:     pbr(512, 1.5, paintedMetal([132, 138, 140], { wear: 0.4, metal: 0.55 })),
    doorPaint: pbr(512, 1.5, paintedMetal([92, 108, 116], { wear: 0.55 })),
    galv:      pbr(256, 1, paintedMetal([168, 172, 176], { wear: 0.25, rough: 0.38, metal: 0.85 })),
    red:       pbr(256, 1, paintedMetal([164, 34, 28], { wear: 0.3 })),
    yellow:    pbr(256, 1, paintedMetal([214, 166, 30], { wear: 0.5 })),
    green:     pbr(256, 1.5, paintedMetal([52, 86, 62], { wear: 0.8 })),
    white:     pbr(256, 1, paintedMetal([218, 219, 214], { wear: 0.2, metal: 0.1 })),
    orange:    pbr(256, 1, paintedMetal([232, 96, 24], { wear: 0.1, metal: 0 })),
    wood: pbr(512, 1.2, (u, v) => {
      const g = fbm(u * 1, v, 4, 4, 71), ring = Math.sin((v * 24 + g * 7) * Math.PI * 2) * 0.5 + 0.5;
      const k = 0.75 + ring * 0.25 + fbm(u, v, 128, 2, 72) * 0.15 - ((v * 5) % 1 < 0.02 ? 0.35 : 0);
      return [150 * k, 108 * k, 66 * k, ring * 0.2, 0.7, 0];
    }),
    fabric: pbr(256, 0.8, (u, v) => {
      const k = 0.8 + fbm(u, v, 128, 2, 81) * 0.4;
      return [112 * k, 118 * k, 128 * k, k, 0.98, 0];
    }),
    foliage: pbr(256, 2, (u, v) => {
      const n = fbm(u, v, 24, 4, 91), k = 0.4 + n * 1.2;
      return [62 * k, 88 * k, 42 * k, n * 2, 0.95, 0];
    })
  };

  /* Chain link (alpha-tested) */
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d');
  g.strokeStyle = '#aab0b4'; g.lineWidth = 6;
  for (let i = -256; i <= 512; i += 64) {
    g.beginPath(); g.moveTo(i, 0); g.lineTo(i + 256, 256); g.stroke();
    g.beginPath(); g.moveTo(i, 0); g.lineTo(i - 256, 256); g.stroke();
  }
  M.chain = new THREE.MeshStandardMaterial({ map: canvasTex(c, true), alphaTest: 0.35, side: THREE.DoubleSide, metalness: 0.6, roughness: 0.45 });
  M.chain.userData.tile = 0.45;

  M.glass = new THREE.MeshPhysicalMaterial({ color: 0x8fb0bd, transparent: true, opacity: 0.26, roughness: 0.06,
    metalness: 0.1, clearcoat: 1, depthWrite: false, side: THREE.DoubleSide });
  M.lampInt = new THREE.MeshStandardMaterial({ color: 0xf4f7ff, emissive: 0xdde8ff, emissiveIntensity: 1.5 });
  M.lampExt = new THREE.MeshStandardMaterial({ color: 0xfff0cf, emissive: 0xffc977, emissiveIntensity: 0 });
  M.beacon  = new THREE.MeshStandardMaterial({ color: 0x701010, emissive: 0xff1a10, emissiveIntensity: 1 });

  return Object.assign(M, overrides);
}

export function createSignMaterial(lines) {
  const c = document.createElement('canvas'); c.width = 2048; c.height = 640;
  const g = c.getContext('2d');
  g.fillStyle = '#c9c2ae'; g.fillRect(0, 0, 2048, 640);
  for (let i = 0; i < 16000; i++) {
    g.fillStyle = `rgba(${Math.random() < 0.5 ? '60,50,40' : '255,250,235'},0.09)`;
    g.fillRect(Math.random() * 2048, Math.random() * 640, 2 + Math.random() * 4, 2 + Math.random() * 9);
  }
  g.strokeStyle = '#34322d'; g.lineWidth = 14; g.strokeRect(30, 30, 1988, 580);
  g.fillStyle = '#24231f'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = '900 150px "Arial Narrow", Arial, sans-serif';
  lines.forEach((t, i) => g.fillText(t, 1024, 320 + (i - (lines.length - 1) / 2) * 175, 1880));
  const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
  return new THREE.MeshStandardMaterial({ map, roughness: 0.8 });
}

export function createScreenMaterial() {
  const c = document.createElement('canvas'); c.width = 512; c.height = 320;
  const g = c.getContext('2d');
  g.fillStyle = '#06110f'; g.fillRect(0, 0, 512, 320);
  for (let i = 0; i < 4; i++) {                       // CCTV quad view
    const x = 8 + (i % 2) * 252, y = 8 + Math.floor(i / 2) * 156;
    g.fillStyle = '#1c3a38'; g.fillRect(x, y, 244, 148);
    g.strokeStyle = '#6fb8a8'; g.lineWidth = 2;
    for (let k = 0; k < 7; k++) { g.beginPath(); g.moveTo(x + k * 40, y + 148); g.lineTo(x + 122, y + 45); g.stroke(); }
    g.fillStyle = '#d8fff2'; g.font = '16px monospace'; g.fillText(`CAM 0${i + 1}  ● REC`, x + 8, y + 20);
  }
  const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xffffff, emissiveMap: map, roughness: 0.2 });
}