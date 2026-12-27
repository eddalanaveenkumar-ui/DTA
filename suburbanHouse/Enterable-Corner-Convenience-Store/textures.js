import * as THREE from 'three';

// Seeded RNG so the building looks identical on every load
export function rng(seed = 7) {
  return () => {
    seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const R = rng(1234);

function canvas(w, h, fill) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  g.fillStyle = fill; g.fillRect(0, 0, w, h);
  return [c, g];
}

function tex(c, tile, srgb = false) {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  if (tile) t.repeat.set(1 / tile[0], 1 / tile[1]);   // UVs are authored in metres
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// Sobel-style height -> tangent-space normal map
function normalFromHeight(src, strength) {
  const { width: w, height: h } = src;
  const s = src.getContext('2d').getImageData(0, 0, w, h).data;
  const [c, g] = canvas(w, h, '#8080ff');
  const out = g.createImageData(w, h);
  const H = (x, y) => s[(((y + h) % h) * w + ((x + w) % w)) * 4] / 255;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const nx = -(H(x + 1, y) - H(x - 1, y)) * strength;
    const ny = (H(x, y + 1) - H(x, y - 1)) * strength;
    const l = Math.hypot(nx, ny, 1), i = (y * w + x) * 4;
    out.data[i] = (nx / l * 0.5 + 0.5) * 255;
    out.data[i + 1] = (ny / l * 0.5 + 0.5) * 255;
    out.data[i + 2] = (1 / l * 0.5 + 0.5) * 255;
    out.data[i + 3] = 255;
  }
  g.putImageData(out, 0, 0);
  return c;
}

const gray = v => `rgb(${v},${v},${v})`;

function speckle(g, w, h, n, alpha, size = 2) {
  for (let i = 0; i < n; i++) {
    g.fillStyle = R() > 0.5 ? `rgba(255,255,255,${alpha * R()})` : `rgba(0,0,0,${alpha * R()})`;
    g.fillRect(R() * w, R() * h, 1 + R() * size, 1 + R() * size);
  }
}

// draw(colorCtx, heightCtx, roughCtx, w, h)
function pbr({ size = 512, tile = [1, 1], base = '#888', rough = 200, metal = 0, bump = 2, draw, extra = {} }) {
  const [cc, c] = canvas(size, size, base);
  const [hc, h] = canvas(size, size, gray(128));
  const [rc, r] = canvas(size, size, gray(rough));
  draw?.(c, h, r, size, size);
  const rt = tex(rc, tile);
  const m = new THREE.MeshStandardMaterial({
    map: tex(cc, tile, true),
    normalMap: tex(normalFromHeight(hc, bump), tile),
    roughnessMap: rt, roughness: 1,
    metalness: metal, ...extra
  });
  if (metal > 0) {
    const [mc] = canvas(4, 4, '#fff');
    m.metalnessMap = tex(mc, tile);
  }
  return m;
}

export function signMaterial(w, h, draw, { glow = 0, transparent = false } = {}) {
  const [c, g] = canvas(w, h, 'rgba(0,0,0,0)');
  draw(g, w, h);
  const map = tex(c, null, true);
  const m = new THREE.MeshStandardMaterial({ map, roughness: 0.4, transparent, alphaTest: transparent ? 0.05 : 0 });
  if (glow) { m.emissive.set('#ffffff'); m.emissiveMap = map; m.emissiveIntensity = glow; m.userData.glow = glow; }
  return m;
}

export function textSign(text, bg, fg, w = 512, h = 128, glow = 0) {
  return signMaterial(w, h, g => {
    g.fillStyle = bg; g.fillRect(0, 0, w, h);
    g.strokeStyle = fg; g.lineWidth = 6; g.strokeRect(8, 8, w - 16, h - 16);
    g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle';
    const lines = text.split('\n');
    const fs = Math.min(h / (lines.length + 0.8), w / Math.max(...lines.map(l => l.length)) * 1.5);
    g.font = `bold ${fs}px Arial`;
    lines.forEach((l, i) => g.fillText(l, w / 2, h / 2 + (i - (lines.length - 1) / 2) * fs * 1.1, w - 30));
  }, { glow });
}

export function createMaterials(overrides = {}) {
  const std = (color, roughness = 0.6, metalness = 0, extra = {}) =>
    new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });

  const M = {};

  M.brick = pbr({
    size: 1024, tile: [2, 2], base: '#b7a797', rough: 235, bump: 3,
    draw: (c, h, r, W, H) => {
      h.fillStyle = gray(60); h.fillRect(0, 0, W, H);
      const rows = 26, cols = 9, bh = H / rows, bw = W / cols;
      const palette = ['#8d4936', '#9a5540', '#7e3f31', '#a3604a', '#874a3b', '#6f382d'];
      for (let y = 0; y < rows; y++) for (let x = -1; x <= cols; x++) {
        const px = x * bw + (y % 2) * bw / 2 + 3, py = y * bh + 3;
        const col = palette[(R() * palette.length) | 0], lift = 170 + R() * 40;
        c.fillStyle = col; c.fillRect(px, py, bw - 6, bh - 6);
        h.fillStyle = gray(lift | 0); h.fillRect(px, py, bw - 6, bh - 6);
      }
      speckle(c, W, H, 26000, 0.18, 3); speckle(h, W, H, 14000, 0.15, 3);
      for (let i = 0; i < 35; i++) {                        // rain streaks / grime
        const x = R() * W, y = R() * H, grd = c.createLinearGradient(0, y, 0, y + 200);
        grd.addColorStop(0, 'rgba(30,20,15,0.18)'); grd.addColorStop(1, 'rgba(30,20,15,0)');
        c.fillStyle = grd; c.fillRect(x, y, 6 + R() * 24, 200);
      }
    }
  });

  M.plaster = pbr({
    tile: [2, 2], base: '#e8e4da', rough: 220, bump: 1,
    draw: (c, h, r, W, H) => { speckle(c, W, H, 5000, 0.05); speckle(h, W, H, 9000, 0.25); }
  });

  M.floor = pbr({
    size: 1024, tile: [2.4, 2.4], base: '#d6d2c6', rough: 70, bump: 1.5,
    draw: (c, h, r, W, H) => {
      const n = 6, s = W / n;
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
        c.fillStyle = (i + j) % 2 ? '#d3cec1' : '#ddd9ce'; c.fillRect(i * s, j * s, s, s);
      }
      speckle(c, W, H, 30000, 0.14); speckle(r, W, H, 2500, 0.3, 14);
      for (let i = 0; i <= n; i++) for (const [g, col] of [[c, '#8c877c'], [h, gray(60)], [r, gray(200)]]) {
        g.fillStyle = col; g.fillRect(i * s - 2, 0, 4, H); g.fillRect(0, i * s - 2, W, 4);
      }
    }
  });

  M.ceiling = pbr({
    tile: [1.2, 1.2], base: '#e9e8e3', rough: 240, bump: 2,
    draw: (c, h, r, W, H) => {
      speckle(c, W, H, 5000, 0.1); speckle(h, W, H, 9000, 0.5);
      for (const [g, col] of [[c, '#b9b9b4'], [h, gray(200)]]) {
        g.fillStyle = col;
        for (const p of [0, W / 2]) { g.fillRect(p, 0, 7, H); g.fillRect(0, p, W, 7); }
      }
    }
  });

  M.roof = pbr({
    size: 1024, tile: [5, 5], base: '#8b8b86', rough: 240, bump: 2,
    draw: (c, h, r, W, H) => {
      speckle(c, W, H, 45000, 0.3, 3); speckle(h, W, H, 45000, 0.5, 3);
      for (let x = 0; x < W; x += W / 4) { c.fillStyle = 'rgba(40,40,40,.25)'; c.fillRect(x, 0, 5, H); h.fillStyle = gray(190); h.fillRect(x, 0, 14, H); }
      for (let i = 0; i < 18; i++) {                        // ponding stains
        c.fillStyle = 'rgba(55,52,45,.09)'; c.beginPath();
        c.ellipse(R() * W, R() * H, 30 + R() * 100, 20 + R() * 60, R() * 3, 0, 7); c.fill();
      }
    }
  });

  M.awning = pbr({
    tile: [1.2, 0.8], base: '#3b3a3b', rough: 170, bump: 3,
    draw: (c, h, r, W, H) => {
      const rows = 6, cols = 8;
      for (let y = 0; y < rows; y++) for (let x = -1; x < cols; x++) {
        const px = x * W / cols + (y % 2) * W / cols / 2, py = y * H / rows;
        const v = 45 + R() * 25;
        c.fillStyle = gray(v | 0); c.fillRect(px + 1, py, W / cols - 2, H / rows);
        const grd = h.createLinearGradient(0, py, 0, py + H / rows);
        grd.addColorStop(0, gray(90)); grd.addColorStop(1, gray(200));
        h.fillStyle = grd; h.fillRect(px + 1, py, W / cols - 2, H / rows - 3);
      }
      speckle(c, W, H, 6000, 0.2);
    }, extra: { side: THREE.DoubleSide }
  });

  M.stripes = pbr({
    size: 512, tile: [4, 0.9], base: '#f1efe8', rough: 90, bump: 0.6,
    draw: (c, h, r, W, H) => {
      // canvas top = fascia top
      [['#ee7623', 0.20, 0.13], ['#00805a', 0.43, 0.17], ['#d9252a', 0.70, 0.13]].forEach(([col, y, t]) => {
        c.fillStyle = col; c.fillRect(0, y * H, W, t * H);
      });
      for (let x = 0; x < W; x += W / 2) { c.fillStyle = 'rgba(0,0,0,.25)'; c.fillRect(x, 0, 2, H); h.fillStyle = gray(60); h.fillRect(x, 0, 3, H); }
      speckle(c, W, H, 2500, 0.06);
    }
  });

  const concrete = (base, tile, joints) => pbr({
    size: 1024, tile, base, rough: 230, bump: 2,
    draw: (c, h, r, W, H) => {
      speckle(c, W, H, 40000, 0.18, 3); speckle(h, W, H, 30000, 0.3, 3);
      if (joints) for (const p of [0, W / 2]) for (const [g, col] of [[c, '#77746d'], [h, gray(50)]]) {
        g.fillStyle = col; g.fillRect(p, 0, 5, H); g.fillRect(0, p, W, 5);
      }
      for (let i = 0; i < 60; i++) { c.fillStyle = 'rgba(30,28,25,.12)'; c.beginPath(); c.arc(R() * W, R() * H, 2 + R() * 14, 0, 7); c.fill(); }
    }
  });
  M.sidewalk = concrete('#bbb7ae', [3, 3], true);
  M.stone = concrete('#c4beb0', [2, 2], false);
  M.asphalt = concrete('#4a4b4e', [4, 4], false);

  M.metal = pbr({
    tile: [1, 1], base: '#a9adb0', rough: 95, metal: 0.85, bump: 0.5,
    draw: (c, h, r, W, H) => {
      for (let i = 0; i < 1800; i++) { const y = R() * H; c.fillStyle = `rgba(255,255,255,${R() * .08})`; c.fillRect(R() * W, y, 80, 1); r.fillStyle = gray((60 + R() * 90) | 0); r.fillRect(R() * W, y, 90, 1); }
    }
  });

  M.wood = pbr({
    tile: [1.2, 1.2], base: '#8a6440', rough: 120, bump: 1,
    draw: (c, h, r, W, H) => {
      for (let i = 0; i < 700; i++) { c.fillStyle = `rgba(50,28,10,${R() * .25})`; const y = R() * H; c.fillRect(0, y, W, 1 + R() * 2); h.fillStyle = gray((110 + R() * 30) | 0); h.fillRect(0, y, W, 1); }
    }
  });

  M.frame = std('#35332f', 0.4, 0.75);
  M.coping = std('#817c74', 0.45, 0.6);
  M.white = std('#e9eae6', 0.45, 0.1);
  M.black = std('#17181a', 0.6, 0.2);
  M.rubber = std('#141414', 0.95);
  M.red = std('#b3241f', 0.45, 0.25);
  M.blue = std('#1f4f9c', 0.45, 0.25);
  M.green = std('#1d6b45', 0.45, 0.25);
  M.orange = std('#e8661b', 0.6);
  M.yellow = std('#e2b21a', 0.7);
  M.cardboard = std('#a57c4f', 0.95);
  M.leaf = std('#4d7532', 0.9, 0, { flatShading: true });
  M.glass = std('#9fc0c8', 0.04, 0.2, { transparent: true, opacity: 0.2, depthWrite: false, envMapIntensity: 1.8 });
  M.carGlass = std('#263540', 0.05, 0.7);
  M.led = std('#ffffff', 0.5, 0, { emissive: '#eef6ff', emissiveIntensity: 1.6 });
  M.lamp = std('#fff1d0', 0.5, 0, { emissive: '#ffd595', emissiveIntensity: 1 });
  M.beacon = std('#ff3020', 0.4, 0, { emissive: '#ff2010', emissiveIntensity: 1 });

  return Object.assign(M, overrides);
}