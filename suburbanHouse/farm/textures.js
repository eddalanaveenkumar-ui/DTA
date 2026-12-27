import * as THREE from 'three';

// ---------- seamless value noise ----------
const hash = (x, y, s) => {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(s + 1, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
};
const mod = (a, n) => ((a % n) + n) % n;
function noise(u, v, fx, fy, s = 0) {
  const x = u * fx, y = v * fy, xi = Math.floor(x), yi = Math.floor(y);
  let tx = x - xi, ty = y - yi;
  tx = tx * tx * (3 - 2 * tx); ty = ty * ty * (3 - 2 * ty);
  const a = hash(mod(xi, fx), mod(yi, fy), s), b = hash(mod(xi + 1, fx), mod(yi, fy), s);
  const c = hash(mod(xi, fx), mod(yi + 1, fy), s), d = hash(mod(xi + 1, fx), mod(yi + 1, fy), s);
  return a + (b - a) * tx + (c - a + (a - b + d - c) * tx) * ty;
}
const fbm = (u, v, f, s = 0) =>
  noise(u, v, f, f, s) * 0.55 + noise(u, v, f * 2, f * 2, s + 1) * 0.3 + noise(u, v, f * 4, f * 4, s + 2) * 0.15;
const frac = x => x - Math.floor(x);
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const mul = (c, k) => [c[0] * k, c[1] * k, c[2] * k];
const sat = x => Math.min(1, Math.max(0, x));

// Each painter: (u, v) => [rgb, height 0..1, roughness, metalness]
const painters = {
  clapboard(u, v) {
    const row = Math.floor(v * 8), f = frac(v * 8);
    let c = mul([233, 230, 221], 0.94 + hash(row, 1, 3) * 0.08);
    c = mix(c, [150, 140, 118], sat((fbm(u, v, 5, 4) - 0.6) * 1.6));
    c = mul(c, 0.93 + noise(u, v, 4, 128, 9) * 0.09);
    if (f > 0.9) c = mul(c, 0.68);                       // shadow under the lap
    return [c, (1 - f) * 0.8 + noise(u, v, 8, 160, 2) * 0.05, 0.72, 0];
  },
  redBoard(u, v) {
    const i = Math.floor(u * 8), f = frac(u * 8);
    const batten = f < 0.09 || f > 0.91;
    let c = mul([146, 44, 33], 0.82 + hash(i, 2, 5) * 0.3);
    const grain = noise(u, v, 160, 6, 11);
    c = mul(c, 0.84 + grain * 0.3);
    const wear = sat((noise(u, v, 48, 7, 21) * fbm(u, v, 4, 8) - 0.36) * 5);
    c = mix(c, [132, 112, 96], wear);
    return [c, (batten ? 0.9 : 0.45) + grain * 0.1 - wear * 0.08, 0.82, 0];
  },
  shingles(u, v) {
    const row = Math.floor(v * 10), off = (row % 2) * 0.5;
    const col = mod(Math.floor(u * 8 + off), 8), fx = frac(u * 8 + off), fy = frac(v * 10);
    let c = mul([80, 84, 89], 0.75 + hash(col, row, 7) * 0.45);
    c = mul(c, 0.85 + noise(u, v, 200, 200, 3) * 0.3);
    c = mix(c, [96, 100, 78], sat((fbm(u, v, 3, 12) - 0.66) * 2.5));
    const gap = fx < 0.035 || fy > 0.92;
    if (gap) c = mul(c, 0.5);
    return [c, gap ? 0.1 : (1 - fy) * 0.8 + noise(u, v, 128, 128, 5) * 0.12, 0.9, 0];
  },
  metalRoof(u, v) {
    const f = frac(u * 4), seam = f < 0.06;
    let c = mul([156, 158, 154], 0.86 + noise(u, v, 4, 3, 13) * 0.22);
    const rust = sat((noise(u, v, 40, 3, 17) * 0.6 + fbm(u, v, 5, 19) * 0.6 - 0.68) * 4);
    c = mix(c, [128, 78, 46], rust * 0.85);
    if (f >= 0.06 && f < 0.1) c = mul(c, 0.65);
    return [c, seam ? 1 : 0.25 + Math.sin(f * Math.PI * 4) * 0.04, 0.42 + rust * 0.45, 0.65 - rust * 0.5];
  },
  floorWood(u, v) {
    const i = Math.floor(u * 8), f = frac(u * 8), joint = frac(v * 2 + hash(i, 0, 31));
    let c = mul([150, 105, 66], 0.75 + hash(i, 4, 33) * 0.4);
    c = mul(c, 0.82 + noise(u, v, 128, 5, 35) * 0.34);
    const gap = f < 0.02 || joint < 0.006;
    if (gap) c = mul(c, 0.4);
    return [c, gap ? 0 : 0.7 + noise(u, v, 128, 8, 36) * 0.1, 0.55 + fbm(u, v, 6, 37) * 0.2, 0];
  },
  oldWood(u, v) {
    const i = Math.floor(u * 6), f = frac(u * 6);
    const g = noise(u, v, 144, 4, 41);
    let c = mul([137, 112, 84], 0.7 + hash(i, 6, 43) * 0.35 + g * 0.3);
    c = mix(c, [135, 133, 125], sat((fbm(u, v, 4, 44) - 0.45) * 2));
    if (f < 0.025) c = mul(c, 0.45);
    return [c, f < 0.025 ? 0 : 0.4 + g * 0.5, 0.92, 0];
  },
  stone(u, v) {
    const row = Math.floor(v * 5), off = hash(row, 0, 51);
    const col = mod(Math.floor(u * 4 + off), 4), fx = frac(u * 4 + off), fy = frac(v * 5);
    const edge = Math.min(fx, 1 - fx) * 2.5, edgeY = Math.min(fy, 1 - fy) * 2;
    const mortar = edge < 0.12 || edgeY < 0.14;
    const n = fbm(u, v, 16, 53);
    const c = mortar ? mul([170, 164, 150], 0.85 + n * 0.25) : mul([122, 116, 108], 0.65 + hash(col, row, 55) * 0.4 + n * 0.35);
    return [c, mortar ? 0.1 : 0.55 + n * 0.45, 0.95, 0];
  },
  brick(u, v) {
    const row = Math.floor(v * 12), off = (row % 2) * 0.5;
    const col = mod(Math.floor(u * 5 + off), 5), fx = frac(u * 5 + off), fy = frac(v * 12);
    const mortar = fx < 0.05 || fy < 0.12, n = fbm(u, v, 24, 61);
    const c = mortar ? [178, 168, 152] : mul([152, 70, 50], 0.7 + hash(col, row, 63) * 0.45 + n * 0.2);
    return [c, mortar ? 0.2 : 0.7 + n * 0.3, 0.9, 0];
  },
  stave(u, v) {
    const i = Math.floor(u * 16), f = frac(u * 16), j = frac(v * 3 + (i % 2) * 0.5);
    let c = mul([177, 173, 162], 0.86 + hash(i, 7, 71) * 0.18 + fbm(u, v, 12, 73) * 0.14);
    c = mix(c, [104, 98, 84], sat((noise(u, v, 48, 3, 75) - 0.6) * 1.8));
    const gap = f < 0.04 || j < 0.012;
    if (gap) c = mul(c, 0.65);
    return [c, gap ? 0.1 : 0.6 + Math.sin(f * Math.PI) * 0.25, 0.88, 0];
  },
  galvanized(u, v) {
    const n = fbm(u, v, 8, 81);
    return [mul([182, 187, 188], 0.78 + n * 0.35), n * 0.2, 0.35 + n * 0.2, 0.75];
  },
  plaster(u, v) {
    const n = fbm(u, v, 24, 91);
    return [mul([226, 216, 196], 0.93 + n * 0.09 + (frac(u * 10) < 0.5 ? 0.015 : 0)), n * 0.3, 0.93, 0];
  },
  dirt(u, v) {
    const n = fbm(u, v, 6, 101), p = noise(u, v, 96, 96, 103);
    let c = mix([142, 112, 76], [184, 156, 112], n);
    c = mul(c, 0.86 + p * 0.28);
    return [c, p * 0.5 + n * 0.3, 1, 0];
  },
  grass(u, v) {
    const n = fbm(u, v, 5, 111), b = noise(u, v, 180, 90, 113);
    let c = mix([72, 100, 38], [126, 140, 62], n);
    c = mix(c, [150, 135, 80], sat((fbm(u, v, 3, 115) - 0.62) * 2.2));
    return [mul(c, 0.75 + b * 0.5), b, 1, 0];
  },
  hay(u, v) {
    const s = Math.max(noise(u, v, 90, 8, 121), noise(u, v, 8, 90, 123));
    return [mul([196, 160, 72], 0.55 + s * 0.65), s, 0.95, 0];
  },
  fabric(u, v) {
    const w = (Math.sin(u * 400) * Math.sin(v * 400)) * 0.5 + 0.5, n = fbm(u, v, 8, 131);
    return [mul([235, 232, 225], 0.84 + w * 0.12 + n * 0.1), w, 0.96, 0];
  },
};

function makeSet(paint, size, bump) {
  const canvases = [0, 1, 2].map(() => {
    const c = document.createElement('canvas'); c.width = c.height = size; return c;
  });
  const ctx = canvases.map(c => c.getContext('2d'));
  const [col, nor, orm] = ctx.map(c => c.createImageData(size, size));
  const height = new Float32Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const [c, h, r, m] = paint((x + 0.5) / size, 1 - (y + 0.5) / size);
    const i = y * size + x, k = i * 4;
    height[i] = h;
    col.data.set([c[0], c[1], c[2], 255], k);
    orm.data.set([255, r * 255, m * 255, 255], k);
  }
  const H = (x, y) => height[mod(y, size) * size + mod(x, size)];
  const strength = bump * size / 256;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const nx = (H(x - 1, y) - H(x + 1, y)) * strength;
    const ny = (H(x, y + 1) - H(x, y - 1)) * strength;
    const l = Math.hypot(nx, ny, 1);
    nor.data.set([(nx / l * 0.5 + 0.5) * 255, (ny / l * 0.5 + 0.5) * 255, (1 / l * 0.5 + 0.5) * 255, 255], (y * size + x) * 4);
  }
  [col, nor, orm].forEach((d, i) => ctx[i].putImageData(d, 0, 0));
  return canvases.map((c, i) => {
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    if (i === 0) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  });
}

/** Builds the material library. `tile` = metres covered by one texture repeat. */
export function createMaterials(overrides = {}, size = 512) {
  const cache = {};
  const tex = (name, tile, bump = 2, extra = {}) => {
    const [map, normalMap, orm] = cache[name] ??= makeSet(painters[name], size, bump);
    const m = new THREE.MeshStandardMaterial({ map, normalMap, roughnessMap: orm, metalnessMap: orm, roughness: 1, metalness: 1, ...extra });
    m.userData.tile = tile;
    return m;
  };
  const flat = (color, roughness = 0.7, metalness = 0, extra = {}) =>
    new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });

  return {
    siding: tex('clapboard', 1.4, 2.5), red: tex('redBoard', 2, 2.5), shingle: tex('shingles', 2, 3),
    metal: tex('metalRoof', 2.4, 2.5), floor: tex('floorWood', 1.6, 1), wood: tex('oldWood', 1.4, 2),
    stone: tex('stone', 1.5, 4), brick: tex('brick', 1, 3), stave: tex('stave', 1, 2.5),
    staveIn: tex('stave', 1, 2.5, { side: THREE.BackSide }), galv: tex('galvanized', 2, 1),
    plaster: tex('plaster', 2, 0.6), dirt: tex('dirt', 4, 2, { polygonOffset: true, polygonOffsetFactor: -2 }),
    grass: tex('grass', 5, 2), hay: tex('hay', 0.8, 3),
    rug: tex('fabric', 0.6, 1, { color: 0x8d3b34 }), sofa: tex('fabric', 0.6, 1, { color: 0x5d7063 }),
    linen: tex('fabric', 0.8, 0.6), quilt: tex('fabric', 0.5, 1, { color: 0x6a83a8 }),
    trim: flat(0xf1eee6, 0.6), dark: flat(0x2b2b2d, 0.55, 0.3), iron: flat(0x555a5c, 0.45, 0.7),
    rubber: flat(0x161616, 0.95), redPaint: flat(0xb3231b, 0.35, 0.35), greenPaint: flat(0x3d5c3a, 0.6),
    yellow: flat(0xd6a520, 0.5, 0.2), enamel: flat(0xe8e8e4, 0.2, 0.1), brass: flat(0xb08d46, 0.35, 0.9),
    bark: flat(0x5a4532, 1), leaf: flat(0x46662c, 0.95, 0, { flatShading: true }),
    leaf2: flat(0x5d7d34, 0.95, 0, { flatShading: true }),
    glass: new THREE.MeshPhysicalMaterial({ color: 0xbfd6de, roughness: 0.06, metalness: 0, transparent: true, opacity: 0.24, depthWrite: false, side: THREE.DoubleSide }),
    lampInt: flat(0xfff0d0, 0.5, 0, { emissive: 0xffc873, emissiveIntensity: 1 }),
    lampExt: flat(0xfff0d0, 0.5, 0, { emissive: 0xffb65a, emissiveIntensity: 0 }),
    ember: flat(0x40180a, 1, 0, { emissive: 0xff5a14, emissiveIntensity: 2 }),
    ...overrides,
  };
}