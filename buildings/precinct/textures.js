import * as THREE from 'three';

/* ---------- tileable value noise ---------- */
const hash = (x, y, s = 0) => {
  let h = (x * 374761393 + y * 668265263 + s * 1442695) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
};
function noise(u, v, f, s) {
  const x = u * f, y = v * f, xi = Math.floor(x), yi = Math.floor(y);
  let fx = x - xi, fy = y - yi;
  fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
  const a = hash(xi % f, yi % f, s), b = hash((xi + 1) % f, yi % f, s);
  const c = hash(xi % f, (yi + 1) % f, s), d = hash((xi + 1) % f, (yi + 1) % f, s);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}
const fbm = (u, v, f, s, oct = 4) => {
  let t = 0, a = 0.5;
  for (let i = 0; i < oct; i++) { t += a * noise(u, v, f << i, s + i); a *= 0.5; }
  return t / (1 - a * 2);
};

function canvasTexture(canvas, srgb) {
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/**
 * fn(u, v) returns [r, g, b, height(0..1), roughness(0..1), metalness(0..1)].
 * Produces map, normalMap, roughnessMap and metalnessMap from one description.
 */
function pbr(size, fn, { tile = 1, bump = 2, params = {} } = {}) {
  const make = () => {
    const c = document.createElement('canvas'); c.width = c.height = size;
    const ctx = c.getContext('2d');
    return { c, ctx, img: ctx.createImageData(size, size) };
  };
  const col = make(), nrm = make(), rgh = make(), mtl = make();
  const height = new Float32Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = y * size + x, p = i * 4;
    const [r, g, b, h, ro, me = 0] = fn(x / size, y / size);
    height[i] = h;
    col.img.data.set([r, g, b, 255], p);
    rgh.img.data.set([ro * 255, ro * 255, ro * 255, 255], p);
    mtl.img.data.set([me * 255, me * 255, me * 255, 255], p);
  }
  const H = (x, y) => height[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const dx = (H(x - 1, y) - H(x + 1, y)) * bump;
    const dy = (H(x, y + 1) - H(x, y - 1)) * bump;
    const l = Math.hypot(dx, dy, 1);
    nrm.img.data.set([(dx / l) * 127 + 128, (dy / l) * 127 + 128, (1 / l) * 127 + 128, 255], (y * size + x) * 4);
  }
  [col, nrm, rgh, mtl].forEach(o => o.ctx.putImageData(o.img, 0, 0));
  const m = new THREE.MeshStandardMaterial({
    map: canvasTexture(col.c, true),
    normalMap: canvasTexture(nrm.c),
    roughnessMap: canvasTexture(rgh.c),
    metalnessMap: canvasTexture(mtl.c),
    roughness: 1, metalness: 1, ...params
  });
  m.userData.tile = tile; // metres covered by one texture repeat
  return m;
}

/* ---------- surface recipes ---------- */
function brick() {
  const cols = 9, rows = 28;
  const palette = [[150, 76, 52], [163, 88, 60], [135, 66, 48], [172, 102, 70], [118, 62, 50], [156, 82, 55]];
  return pbr(1024, (u, v) => {
    const row = Math.floor(v * rows);
    const x = u * cols + (row % 2) * 0.5;
    const c = Math.floor(x) % cols;
    const fx = x % 1, fy = (v * rows) % 1;
    const grain = fbm(u, v, 96, 3, 3), stain = fbm(u, v, 4, 9);
    if (fx < 0.045 || fy < 0.13) {
      const m = 150 + grain * 50 - stain * 25;
      return [m, m * 0.94, m * 0.86, 0.15 + grain * 0.15, 0.95];
    }
    const base = palette[Math.floor(hash(c, row, 7) * palette.length)];
    const k = 0.78 + grain * 0.35 + (hash(c, row, 11) - 0.5) * 0.12 - Math.max(0, stain - 0.55) * 0.5;
    const edge = Math.min(1, (fx - 0.045) * 18, (1 - fx) * 30, (fy - 0.13) * 8, (1 - fy) * 10);
    return [base[0] * k, base[1] * k, base[2] * k, 0.45 + edge * 0.35 + grain * 0.2, 0.82 + grain * 0.12];
  }, { tile: 2, bump: 3 });
}

/** Generic speckled surface with optional joint grid and grime. */
function speckle(rgb, { size = 512, tile = 2, vary = 0.18, rough = 0.85, metal = 0,
  gridX = 0, gridY = 0, joint = 0.008, bump = 1.5, grime = 0.2, seed = 1 } = {}) {
  return pbr(size, (u, v) => {
    const n = fbm(u, v, 64, seed, 3), big = fbm(u, v, 5, seed + 20);
    let k = 1 + (n - 0.5) * vary * 2 - Math.max(0, big - 0.5) * grime;
    let h = n * 0.5 + 0.25;
    const j = (gridX && (u * gridX) % 1 < joint * gridX) || (gridY && (v * gridY) % 1 < joint * gridY);
    if (j) { k *= 0.62; h = 0; }
    return [rgb[0] * k, rgb[1] * k, rgb[2] * k, h, Math.min(1, rough + (n - 0.5) * 0.15), metal];
  }, { tile, bump });
}

function wood(rgb, tile = 1.2) {
  return pbr(512, (u, v) => {
    const warp = fbm(u, v, 4, 31) * 6;
    const ring = Math.abs(Math.sin((v * 24 + warp) * Math.PI));
    const k = 0.8 + ring * 0.2 + (fbm(u, v, 128, 33, 2) - 0.5) * 0.15;
    return [rgb[0] * k, rgb[1] * k, rgb[2] * k, ring * 0.3, 0.45 + (1 - ring) * 0.2];
  }, { tile, bump: 1 });
}

function alphaMaterial(size, draw, params) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  draw(c.getContext('2d'), size);
  return new THREE.MeshStandardMaterial({
    map: canvasTexture(c, true), alphaTest: 0.4, side: THREE.DoubleSide, ...params
  });
}

export function createMaterials(overrides = {}) {
  const std = (color, roughness = 0.6, metalness = 0, extra = {}) =>
    new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });
  const glow = (color, emissive, i = 1) => std(color, 0.4, 0, { emissive, emissiveIntensity: i });

  const chain = alphaMaterial(128, (g, s) => {
    g.strokeStyle = '#a9b0b5'; g.lineWidth = 5;
    for (let i = -s; i <= s * 2; i += s / 4) {
      g.beginPath(); g.moveTo(i, 0); g.lineTo(i + s, s); g.stroke();
      g.beginPath(); g.moveTo(i, 0); g.lineTo(i - s, s); g.stroke();
    }
  }, { metalness: 0.7, roughness: 0.45 });
  chain.userData.tile = 0.4;

  const leaf = alphaMaterial(256, (g, s) => {
    for (let i = 0; i < 70; i++) {
      g.fillStyle = `hsl(${85 + hash(i, 1) * 30},${35 + hash(i, 2) * 25}%,${20 + hash(i, 3) * 22}%)`;
      g.beginPath();
      g.ellipse(25 + hash(i, 4) * (s - 50), 25 + hash(i, 5) * (s - 50), 20, 9, hash(i, 6) * 6.3, 0, 6.3);
      g.fill();
    }
  }, { roughness: 0.8 });

  const materials = {
    brick: brick(),
    stone: speckle([196, 186, 166], { tile: 1.6, gridX: 2, rough: 0.8, grime: 0.3 }),
    panel: speckle([170, 176, 180], { tile: 2.4, vary: 0.05, rough: 0.42, metal: 0.55, gridX: 2, gridY: 3, joint: 0.005, grime: 0.12 }),
    concrete: speckle([158, 155, 148], { tile: 3, gridX: 2, gridY: 2, joint: 0.004, grime: 0.35, seed: 5 }),
    asphalt: speckle([58, 59, 62], { tile: 4, vary: 0.45, rough: 0.92, bump: 2.5, seed: 8 }),
    roof: speckle([92, 90, 86], { tile: 2, vary: 0.5, rough: 0.95, bump: 3, seed: 12 }),
    plaster: speckle([207, 204, 192], { tile: 2.5, vary: 0.04, rough: 0.9, grime: 0.08, bump: 0.8 }),
    wainscot: speckle([78, 100, 118], { tile: 2, vary: 0.05, rough: 0.55 }),
    floor: speckle([143, 140, 128], { tile: 1.2, gridX: 4, gridY: 4, joint: 0.004, rough: 0.35, grime: 0.15, seed: 14 }),
    carpet: speckle([66, 74, 88], { tile: 1, vary: 0.35, rough: 1, seed: 15 }),
    ceiling: speckle([214, 214, 208], { tile: 1.2, gridX: 2, gridY: 2, joint: 0.01, rough: 0.95, seed: 16 }),
    wood: wood([140, 96, 58]),
    doorWood: wood([104, 62, 40]),
    frame: std(0x24272a, 0.42, 0.7),
    steel: std(0x8f959a, 0.35, 0.85),
    iron: std(0x1b1d1f, 0.55, 0.75),
    paintWhite: std(0xeef0f0, 0.25, 0.3),
    paintBlack: std(0x0c0e11, 0.22, 0.45),
    navy: std(0x1d2b47, 0.65),
    red: std(0xa3211c, 0.35, 0.3),
    orange: std(0xe4621a, 0.6),
    green: std(0x2f4b39, 0.55, 0.4),
    cardboard: std(0x9a7751, 0.95),
    paper: std(0xeae8df, 0.9),
    rubber: std(0x111111, 0.95),
    bark: std(0x4b3b2d, 1),
    glass: new THREE.MeshPhysicalMaterial({
      color: 0x8faab8, roughness: 0.04, metalness: 0.1, transparent: true, opacity: 0.25,
      depthWrite: false, side: THREE.DoubleSide, envMapIntensity: 1.8
    }),
    carGlass: new THREE.MeshPhysicalMaterial({ color: 0x1b2730, roughness: 0.05, metalness: 0.6, envMapIntensity: 1.5 }),
    ceilingLamp: glow(0xffffff, 0xfff2dc, 1.2),
    porchLamp: glow(0xfff1cf, 0xffc877, 0),
    screen: glow(0x0b1622, 0x2d6fb5, 0.9),
    beaconRed: glow(0x5a0b0b, 0xff1a1a, 0.2),
    beaconBlue: glow(0x0b1a5a, 0x1a55ff, 0.2),
    chain, leaf
  };
  return Object.assign(materials, overrides);
}

/** Flat lettered panel (signs, decals, charts). */
export function textPanel(w, h, lines, { bg = '#d8cfba', fg = '#2a241c', border = true, font = 'Georgia, serif', ppm = 220 } = {}) {
  const c = document.createElement('canvas');
  c.width = Math.round(w * ppm); c.height = Math.round(h * ppm);
  const g = c.getContext('2d');
  if (bg) { g.fillStyle = bg; g.fillRect(0, 0, c.width, c.height); }
  if (border) {
    g.strokeStyle = fg; g.lineWidth = Math.max(2, c.height * 0.035);
    g.strokeRect(c.height * 0.07, c.height * 0.07, c.width - c.height * 0.14, c.height * 0.86);
  }
  g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle';
  const lh = c.height / (lines.length + 0.4);
  lines.forEach((t, i) => {
    g.font = `bold ${lh * 0.72}px ${font}`;
    g.fillText(t, c.width / 2, lh * (i + 0.7), c.width * 0.92);
  });
  const map = canvasTexture(c, true);
  map.wrapS = map.wrapT = THREE.ClampToEdgeWrapping;
  return new THREE.Mesh(new THREE.PlaneGeometry(w, h),
    new THREE.MeshStandardMaterial({ map, roughness: 0.6, transparent: !bg, alphaTest: bg ? 0 : 0.3 }));
}