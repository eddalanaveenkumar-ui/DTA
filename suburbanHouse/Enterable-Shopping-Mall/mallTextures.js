// mallTextures.js: tileable procedural PBR textures (all UVs are in METRES)
import * as THREE from 'three';

const hash = (x, y, s) => {
  let h = (x * 374761393 + y * 668265263 + s * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
// Periodic value noise, so every map tiles seamlessly
const noise = (u, v, p, s) => {
  const x = u * p, y = v * p, xi = Math.floor(x), yi = Math.floor(y);
  const fx = x - xi, fy = y - yi, sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const a = hash(xi % p, yi % p, s), b = hash((xi + 1) % p, yi % p, s);
  const c = hash(xi % p, (yi + 1) % p, s), d = hash((xi + 1) % p, (yi + 1) % p, s);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
};
const fbm = (u, v, p, s, oct = 4) => {
  let sum = 0, amp = 0.5, tot = 0;
  for (let i = 0; i < oct; i++) {
    sum += amp * noise(u, v, p << i, s + i); tot += amp; amp *= 0.5;
  }
  return sum / tot;
};

/** paint(u,v) -> [r,g,b, height, roughness, metalness] */
function pbr(paint, tileX, tileY, { size = 512, bump = 2, metal = false, extra = {} } = {}) {
  const canvases = [0, 1, 2, 3].map(() => {
    const c = document.createElement('canvas'); c.width = c.height = size; return c;
  });
  const ctx = canvases.map(c => c.getContext('2d'));
  const img = ctx.map(c => c.createImageData(size, size));
  const H = new Float32Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = y * size + x, k = i * 4;
    const [r, g, b, h, ro, me = 0] = paint(x / size, 1 - (y + 0.5) / size);
    H[i] = h;
    img[0].data.set([r, g, b, 255], k);
    img[2].data.set([ro * 255, ro * 255, ro * 255, 255], k);
    img[3].data.set([me * 255, me * 255, me * 255, 255], k);
  }
  const at = (x, y) => H[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const nx = (at(x - 1, y) - at(x + 1, y)) * bump;
    const ny = (at(x, y + 1) - at(x, y - 1)) * bump;
    const l = Math.hypot(nx, ny, 1);
    img[1].data.set([(nx / l * 0.5 + 0.5) * 255, (ny / l * 0.5 + 0.5) * 255,
      (1 / l * 0.5 + 0.5) * 255, 255], (y * size + x) * 4);
  }
  const tex = canvases.map((c, i) => {
    ctx[i].putImageData(img[i], 0, 0);
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(1 / tileX, 1 / tileY);
    t.anisotropy = 8;
    if (i === 0) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  });
  return new THREE.MeshStandardMaterial({
    map: tex[0], normalMap: tex[1], roughnessMap: tex[2], roughness: 1,
    metalness: metal ? 1 : 0, metalnessMap: metal ? tex[3] : null, ...extra
  });
}

const shade = (c, k) => [c[0] * k, c[1] * k, c[2] * k];

export function createMallMaterials() {
  // Stucco / EIFS with panel reveals and faint rain streaks
  const stucco = (base, seed) => pbr((u, v) => {
    const grain = fbm(u, v, 64, seed, 3), blotch = fbm(u, v, 4, seed + 9);
    const joint = (u % 0.5) < 0.006 || (v % 0.5) < 0.006;
    const streak = Math.max(0, noise(u, 0, 90, seed + 3) - 0.6) * (1 - v) * 0.25;
    const k = 0.9 + grain * 0.12 + blotch * 0.08 - streak - (joint ? 0.2 : 0);
    return [...shade(base, k), joint ? 0 : 0.5 + grain * 0.5, 0.82 + grain * 0.15];
  }, 4, 4);

  const brick = pbr((u, v) => {
    const row = Math.floor(v * 16), uu = (u * 6 + (row % 2) * 0.5) % 6;
    const col = Math.floor(uu);
    const mortar = (uu - col) < 0.045 || (v * 16 - row) < 0.14;
    const n = fbm(u, v, 48, 21), tone = 0.8 + hash(col, row, 5) * 0.35;
    return mortar
      ? [...shade([176, 162, 145], 0.85 + n * 0.3), 0.1, 0.95]
      : [...shade([156, 82, 58], tone * (0.85 + n * 0.3)), 0.8 + n * 0.2, 0.78];
  }, 1.44, 1.2, { bump: 3 });

  const grid = (base, nx, ny, gap, rough, seed, variation = 0.1) => (u, v) => {
    const x = u * nx, y = v * ny, edge = (x % 1) < gap || (y % 1) < gap;
    const n = fbm(u, v, 32, seed);
    const k = edge ? 0.68 : 1 - variation / 2 + hash(Math.floor(x), Math.floor(y), seed) * variation + (n - 0.5) * 0.18;
    return [...shade(base, k), edge ? 0 : 0.7 + n * 0.1, edge ? 0.9 : rough + n * 0.1];
  };

  const speckle = (base, p, rough, seed, contrast = 0.3) => (u, v) => {
    const n = fbm(u, v, p, seed, 3), s = fbm(u, v, 5, seed + 4);
    return [...shade(base, 1 - contrast / 2 + n * contrast + (s - 0.5) * 0.2), n, rough];
  };

  const roof = pbr((u, v) => {
    const n = fbm(u, v, 64, 31, 3), stain = fbm(u, v, 5, 33);
    const seam = (u % 0.25) < 0.005;
    const k = 0.9 + n * 0.15 - Math.max(0, stain - 0.55) * 0.7 + (seam ? 0.12 : 0);
    return [...shade([166, 166, 160], k), seam ? 1 : n * 0.4, 0.92];
  }, 8, 8);

  const wood = pbr((u, v) => {
    const plank = Math.floor(v * 8);
    const g = fbm(u, v, 8, 41) * 0.7 + Math.sin((v * 90 + noise(u, v, 4, 42) * 9)) * 0.08;
    const gap = (v * 8 % 1) < 0.03;
    return [...shade([150, 104, 66], gap ? 0.5 : 0.7 + g * 0.55 + hash(plank, 0, 43) * 0.2), gap ? 0 : 0.6, 0.55];
  }, 1.6, 1.2);

  const metal = (base, rough, seed, ribs = 0) => pbr((u, v) => {
    const n = fbm(u, v, 16, seed), brushed = noise(u, v, 256, seed + 1);
    const rib = ribs ? Math.pow(Math.abs(Math.sin(u * Math.PI * ribs)), 0.3) : 0.5;
    const grime = Math.max(0, fbm(u, v, 6, seed + 2) - 0.6);
    return [...shade(base, 0.9 + n * 0.15 - grime), rib, rough + grime + brushed * 0.08, 0.85 - grime * 2];
  }, 2, 2, { metal: true, bump: ribs ? 3 : 0.6 });

  const plain = (color, roughness = 0.6, metalness = 0, extra = {}) =>
    new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });
  const glass = (color, opacity) => new THREE.MeshPhysicalMaterial({
    color, roughness: 0.04, metalness: 0.1, transparent: true, opacity,
    depthWrite: false, side: THREE.DoubleSide, envMapIntensity: 1.8, clearcoat: 1
  });

  return {
    cream: stucco([218, 202, 172], 1),
    tan: stucco([190, 164, 128], 2),
    paint: stucco([232, 228, 218], 3),
    brick,
    stone: pbr(grid([188, 176, 156], 4, 8, 0.02, 0.7, 11, 0.18), 2.4, 2.4),
    pavers: pbr(grid([196, 182, 164], 8, 8, 0.035, 0.8, 12, 0.22), 3.2, 3.2),
    tile: pbr(grid([214, 208, 196], 4, 4, 0.008, 0.18, 13, 0.08), 3.2, 3.2, { bump: 1 }),
    ceiling: pbr(grid([233, 232, 226], 4, 4, 0.02, 0.9, 14, 0.02), 2.4, 2.4),
    asphalt: pbr(speckle([70, 72, 75], 128, 0.93, 15, 0.45), 6, 6),
    concrete: pbr(speckle([168, 166, 160], 64, 0.85, 16), 3, 3),
    carpet: pbr(speckle([78, 92, 112], 128, 0.98, 17, 0.5), 1.5, 1.5),
    grass: pbr(speckle([92, 122, 56], 96, 0.95, 18, 0.7), 3, 3),
    leaf: pbr(speckle([78, 116, 48], 24, 0.85, 19, 0.9), 1, 1, { bump: 5 }),
    roof, wood,
    steel: metal([176, 180, 184], 0.32, 51),
    hvac: metal([188, 190, 186], 0.45, 52, 16),
    frame: plain(0x2c3238, 0.35, 0.8),
    white: plain(0xf1f1ec, 0.5),
    black: plain(0x15171a, 0.5, 0.2),
    red: plain(0xb52a22, 0.4, 0.2),
    orange: plain(0xf06a14, 0.55),
    yellow: plain(0xe8b923, 0.5),
    blue: plain(0x285f9e, 0.45, 0.2),
    green: plain(0x2f6b47, 0.6),
    skin: plain(0xb98567, 0.8),
    line: plain(0xe9e9e2, 0.8),
    rubber: plain(0x111111, 0.95),
    glass: glass(0x9fc4d4, 0.24),
    skylight: glass(0x4f91bd, 0.36),
    water: new THREE.MeshPhysicalMaterial({
      color: 0x3fa9c9, roughness: 0.06, metalness: 0.2, transparent: true, opacity: 0.8
    }),
    lamp: plain(0xfff4dc, 0.4, 0, { emissive: 0xffe2ad }),
    panel: plain(0xffffff, 0.4, 0, { emissive: 0xf4f7ff }),
    beacon: plain(0x661111, 0.4, 0, { emissive: 0xff2010 })
  };
}