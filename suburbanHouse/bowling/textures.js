import * as THREE from 'three';

/* ---------- utilities ---------- */
export function rng(seed = 1) {
  return () => {
    seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

export function toTexture(canvas, srgb = true) {
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const gray = v => `rgb(${v | 0},${v | 0},${v | 0})`;

function normalFromHeight(src, strength) {
  const w = src.width, h = src.height;
  const s = src.getContext('2d').getImageData(0, 0, w, h).data;
  const out = makeCanvas(w, h);
  const ctx = out.getContext('2d');
  const img = ctx.createImageData(w, h);
  const H = (x, y) => s[(((y + h) % h) * w + ((x + w) % w)) * 4] / 255;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = (H(x - 1, y) - H(x + 1, y)) * strength;
      const dy = (H(x, y + 1) - H(x, y - 1)) * strength;
      const l = Math.hypot(dx, dy, 1);
      const i = (y * w + x) * 4;
      img.data[i] = (dx / l * 0.5 + 0.5) * 255;
      img.data[i + 1] = (dy / l * 0.5 + 0.5) * 255;
      img.data[i + 2] = (1 / l * 0.5 + 0.5) * 255;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return out;
}

function speckle(ctx, S, rand, count, alpha, size = 2) {
  for (let i = 0; i < count; i++) {
    ctx.fillStyle = rand() > 0.5 ? `rgba(255,255,255,${alpha})` : `rgba(0,0,0,${alpha})`;
    ctx.fillRect(rand() * S, rand() * S, size, size);
  }
}

function streaks(ctx, S, rand, n, alpha) {
  for (let i = 0; i < n; i++) {
    const x = rand() * S, y = rand() * S * 0.6, len = 40 + rand() * S * 0.4;
    const g = ctx.createLinearGradient(0, y, 0, y + len);
    g.addColorStop(0, `rgba(20,16,12,${alpha})`);
    g.addColorStop(1, 'rgba(20,16,12,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x, y, 2 + rand() * 7, len);
  }
}

/**
 * Build a PBR material from a painter(colorCtx, heightCtx, roughCtx, metalCtx, rand, size).
 * `tile` = real-world size (metres) covered by one texture repeat.
 */
function pbr(paint, { size = 512, tile = [2, 2], seed = 1, strength = 3, rough = 0.8, metal = 0 } = {}) {
  const cs = [0, 1, 2, 3].map(() => makeCanvas(size, size));
  const [c, h, r, m] = cs.map(cv => cv.getContext('2d', { willReadFrequently: true }));
  h.fillStyle = gray(128); h.fillRect(0, 0, size, size);
  r.fillStyle = gray(rough * 255); r.fillRect(0, 0, size, size);
  m.fillStyle = gray(metal * 255); m.fillRect(0, 0, size, size);
  paint(c, h, r, m, rng(seed), size);
  const mat = new THREE.MeshStandardMaterial({
    map: toTexture(cs[0]),
    normalMap: toTexture(normalFromHeight(cs[1], strength), false),
    roughnessMap: toTexture(cs[2], false),
    metalnessMap: toTexture(cs[3], false),
    roughness: 1, metalness: 1,
  });
  mat.userData.tile = tile;
  return mat;
}

/* ---------- painters ---------- */
function panels(color, cols, rows, opts) {
  return pbr((c, h, r, m, rand, S) => {
    c.fillStyle = color; c.fillRect(0, 0, S, S);
    const pw = S / cols, ph = S / rows;
    for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
      c.fillStyle = `rgba(${rand() > 0.5 ? '255,255,255' : '0,0,0'},${rand() * 0.05})`;
      c.fillRect(i * pw, j * ph, pw, ph);
      for (const [ctx, col] of [[c, 'rgba(0,0,0,0.55)'], [h, gray(40)], [r, gray(230)]]) {
        ctx.strokeStyle = col; ctx.lineWidth = 3;
        ctx.strokeRect(i * pw, j * ph, pw, ph);
      }
      c.fillStyle = 'rgba(255,255,255,0.12)';
      c.fillRect(i * pw + 3, j * ph + 3, pw - 6, 2);
    }
    speckle(c, S, rand, 5000, 0.04);
    speckle(h, S, rand, 3000, 0.08);
    streaks(c, S, rand, 35, 0.12);
  }, opts);
}

function brick(base, mortar, seed) {
  return pbr((c, h, r, m, rand, S) => {
    c.fillStyle = mortar; c.fillRect(0, 0, S, S);
    h.fillStyle = gray(60); h.fillRect(0, 0, S, S);
    const bh = S / 20, bw = S / 7;
    const col = new THREE.Color(base), tmp = new THREE.Color();
    for (let j = 0; j < 20; j++) for (let i = -1; i < 8; i++) {
      const x = i * bw + (j % 2) * bw / 2, y = j * bh;
      tmp.copy(col).offsetHSL((rand() - 0.5) * 0.02, (rand() - 0.5) * 0.1, (rand() - 0.5) * 0.12);
      c.fillStyle = '#' + tmp.getHexString();
      c.fillRect(x + 3, y + 3, bw - 6, bh - 6);
      h.fillStyle = gray(170 + rand() * 30);
      h.fillRect(x + 3, y + 3, bw - 6, bh - 6);
    }
    speckle(c, S, rand, 9000, 0.1);
    speckle(h, S, rand, 7000, 0.15, 3);
    streaks(c, S, rand, 20, 0.12);
  }, { size: 1024, tile: [1.7, 1.6], seed, strength: 4, rough: 0.9 });
}

function noisy(color, { tile = [3, 3], seed = 3, rough = 0.9, joints = 0, amount = 14000, cracks = 0 } = {}) {
  return pbr((c, h, r, m, rand, S) => {
    c.fillStyle = color; c.fillRect(0, 0, S, S);
    speckle(c, S, rand, amount, 0.09);
    speckle(h, S, rand, amount, 0.2);
    speckle(r, S, rand, 2000, 0.15, 5);
    for (let i = 0; i < 18; i++) {
      const x = rand() * S, y = rand() * S, rad = 20 + rand() * 90;
      const g = c.createRadialGradient(x, y, 0, x, y, rad);
      g.addColorStop(0, 'rgba(0,0,0,0.09)'); g.addColorStop(1, 'rgba(0,0,0,0)');
      c.fillStyle = g; c.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    }
    for (let i = 0; i < cracks; i++) {
      let x = rand() * S, y = rand() * S;
      c.strokeStyle = 'rgba(0,0,0,0.35)'; c.lineWidth = 1;
      c.beginPath(); c.moveTo(x, y);
      for (let k = 0; k < 12; k++) { x += (rand() - 0.5) * 30; y += rand() * 18; c.lineTo(x, y); }
      c.stroke();
    }
    for (let i = 0; i < joints; i++) {
      const p = i * S / joints;
      for (const [ctx, col] of [[c, 'rgba(0,0,0,0.3)'], [h, gray(40)]]) {
        ctx.fillStyle = col; ctx.fillRect(p, 0, 3, S); ctx.fillRect(0, p, S, 3);
      }
    }
  }, { tile, seed, rough, strength: 2 });
}

function carpet() {
  return pbr((c, h, r, m, rand, S) => {
    c.fillStyle = '#120c2a'; c.fillRect(0, 0, S, S);
    const cols = ['#ff2d95', '#22d3ee', '#facc15', '#a855f7', '#34d399'];
    for (let i = 0; i < 220; i++) {
      const x = 20 + rand() * (S - 40), y = 20 + rand() * (S - 40), k = rand() * 4 | 0;
      c.strokeStyle = c.fillStyle = cols[rand() * 5 | 0]; c.lineWidth = 3;
      c.beginPath();
      if (k === 0) { c.arc(x, y, 3 + rand() * 9, 0, 7); c.stroke(); }
      else if (k === 1) { c.moveTo(x, y - 10); c.lineTo(x + 9, y + 7); c.lineTo(x - 9, y + 7); c.closePath(); c.stroke(); }
      else if (k === 2) { c.moveTo(x - 16, y); c.bezierCurveTo(x - 6, y - 14, x + 6, y + 14, x + 16, y); c.stroke(); }
      else { c.arc(x, y, 2 + rand() * 3, 0, 7); c.fill(); }
    }
    speckle(c, S, rand, 16000, 0.12);
    speckle(h, S, rand, 16000, 0.3);
  }, { tile: [4, 4], seed: 9, rough: 0.97, strength: 2 });
}

function wood(base, { tile = [1.5, 3], boards = 14, rough = 0.25, seed = 5 } = {}) {
  return pbr((c, h, r, m, rand, S) => {
    const bw = S / boards, col = new THREE.Color(base), t = new THREE.Color();
    for (let i = 0; i < boards; i++) {
      t.copy(col).offsetHSL(0, 0, (rand() - 0.5) * 0.1);
      c.fillStyle = '#' + t.getHexString(); c.fillRect(i * bw, 0, bw, S);
      for (let g = 0; g < 14; g++) {
        c.fillStyle = `rgba(90,45,10,${0.08 + rand() * 0.12})`;
        c.fillRect(i * bw + rand() * bw, 0, 1, S);
      }
      c.fillStyle = 'rgba(60,30,5,0.45)'; c.fillRect(i * bw, 0, 2, S); c.fillRect(i * bw, rand() * S, bw, 2);
      h.fillStyle = gray(80); h.fillRect(i * bw, 0, 2, S);
    }
    speckle(r, S, rand, 1500, 0.1, 4);
  }, { tile, seed, rough, strength: 1.5 });
}

/* ---------- material library ---------- */
export function createMaterials(overrides = {}) {
  const std = (color, rough = 0.6, metal = 0, extra = {}) =>
    new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, ...extra });
  const glow = (color, intensity = 1.5) =>
    std(color, 0.4, 0, { emissive: color, emissiveIntensity: intensity });

  const mats = {
    charcoal: panels('#343846', 4, 4, { tile: [5, 5], seed: 2, rough: 0.62, metal: 0.15 }),
    navy: panels('#2b3556', 3, 3, { tile: [4, 4], seed: 7, rough: 0.55, metal: 0.2 }),
    blueGray: panels('#7d8da3', 4, 5, { tile: [5, 4], seed: 4, rough: 0.65, metal: 0.1 }),
    crimson: panels('#8e1f35', 5, 3, { tile: [5, 3], seed: 8, rough: 0.5, metal: 0.2 }),
    tanBrick: brick('#b9946c', '#cfc3ae', 11),
    darkBrick: brick('#5a3b38', '#8b7e76', 12),
    stone: noisy('#4a4a4e', { tile: [2, 2], seed: 15, joints: 4 }),
    concrete: noisy('#b8b4ac', { tile: [3, 3], seed: 16, joints: 2, cracks: 3 }),
    asphalt: noisy('#3b3d40', { tile: [5, 5], seed: 17, rough: 0.95, cracks: 6, amount: 26000 }),
    roof: noisy('#8d9093', { tile: [6, 6], seed: 18, joints: 3 }),
    interior: noisy('#2a2448', { tile: [3, 3], seed: 19, rough: 0.85, amount: 5000 }),
    ceiling: noisy('#1d1d26', { tile: [2.4, 2.4], seed: 20, joints: 4, amount: 6000 }),
    lobbyFloor: noisy('#6c6875', { tile: [2.4, 2.4], seed: 21, joints: 4, rough: 0.28 }),
    laneFloor: noisy('#17131f', { tile: [3, 3], seed: 22, rough: 0.6 }),
    carpet: carpet(),
    maple: wood('#d9a45f'),
    approach: wood('#b9793c', { tile: [2, 2], seed: 6, rough: 0.3 }),
    walnut: wood('#5d3820', { tile: [1.5, 1.5], boards: 8, rough: 0.4, seed: 23 }),
    hvac: panels('#b9bec2', 2, 3, { tile: [1.5, 1.5], seed: 24, rough: 0.45, metal: 0.65 }),

    coping: std(0xaab0b8, 0.35, 0.8),
    frame: std(0x171a22, 0.35, 0.75),
    chrome: std(0xd8dde3, 0.15, 1),
    steel: std(0x565c66, 0.45, 0.8),
    black: std(0x0b0b0f, 0.6, 0.1),
    white: std(0xeeeeea, 0.5),
    red: std(0xc51f30, 0.35, 0.15),
    blue: std(0x1d4ed8, 0.35, 0.15),
    yellow: std(0xf2b51d, 0.45, 0.1),
    orange: std(0xf2641a, 0.5),
    purple: std(0x6d28d9, 0.4, 0.1),
    teal: std(0x0f9b9b, 0.4, 0.1),
    green: std(0x2f6b35, 0.9),
    leaf: std(0x3f7d39, 0.95, 0, { flatShading: true }),
    bark: std(0x5a4030, 1),
    skin: std(0xc99272, 0.8),
    rubber: std(0x141414, 0.95),
    vinylRed: std(0x9f1239, 0.45),
    porcelain: std(0xf4f6f8, 0.12, 0.05),
    mirror: std(0xcfe3ee, 0.04, 1),
    paintLine: std(0xf1f1e8, 0.8, 0, { polygonOffset: true, polygonOffsetFactor: -2 }),
    glass: new THREE.MeshPhysicalMaterial({
      color: 0x8fb8dc, transparent: true, opacity: 0.2, roughness: 0.04, metalness: 0.1,
      clearcoat: 1, side: THREE.DoubleSide, depthWrite: false,
    }),
    carGlass: std(0x152438, 0.08, 0.85),

    neonPink: glow(0xff2d95, 2), neonCyan: glow(0x22d3ee, 2), neonPurple: glow(0x9b4dff, 2),
    neonRed: glow(0xff3030, 2), neonAmber: glow(0xffa51f, 1.8), neonYellow: glow(0xffe45c, 1.6),
    ceilingPanel: glow(0xdfe6ff, 1.2), lampGlow: glow(0xffe2ad, 2), beacon: glow(0xff1010, 3),
  };
  return Object.assign(mats, overrides);
}

/* ---------- graphics: signs, logos, screens, lanes ---------- */
export function graphicMaterial(w, h, draw, emissive = 0.9, extra = {}) {
  const c = makeCanvas(w, h);
  draw(c.getContext('2d'), w, h);
  const t = toTexture(c);
  return new THREE.MeshStandardMaterial({
    map: t, emissiveMap: t, emissive: 0xffffff, emissiveIntensity: emissive, roughness: 0.4, ...extra,
  });
}

export function neonText(ctx, text, cx, cy, maxW, px, glowColor, fill = '#fff') {
  ctx.font = `900 ${px}px "Arial Black", Impact, sans-serif`;
  const tw = ctx.measureText(text).width;
  if (tw > maxW) ctx.font = `900 ${px * maxW / tw}px "Arial Black", Impact, sans-serif`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.shadowColor = glowColor;
  ctx.strokeStyle = glowColor; ctx.lineWidth = px * 0.11;
  ctx.shadowBlur = px * 0.35; ctx.strokeText(text, cx, cy);
  ctx.shadowBlur = px * 0.12; ctx.fillStyle = fill; ctx.fillText(text, cx, cy);
  ctx.shadowBlur = 0;
}

export function drawPin(ctx, x, y, s) {
  ctx.save(); ctx.translate(x, y); ctx.scale(s / 100, s / 100);
  const path = () => {
    ctx.beginPath(); ctx.moveTo(-13, 50);
    ctx.bezierCurveTo(-34, 20, -25, -2, -11, -17);
    ctx.bezierCurveTo(-4, -26, -16, -50, 0, -50);
    ctx.bezierCurveTo(16, -50, 4, -26, 11, -17);
    ctx.bezierCurveTo(25, -2, 34, 20, 13, 50);
    ctx.closePath();
  };
  path(); ctx.fillStyle = '#f7f4ee'; ctx.fill();
  ctx.clip(); ctx.fillStyle = '#d4182f';
  ctx.fillRect(-30, -25, 60, 5); ctx.fillRect(-30, -16, 60, 4);
  ctx.restore();
}

export function drawBall(ctx, x, y, r, color) {
  const g = ctx.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.05, x, y, r);
  g.addColorStop(0, '#fff'); g.addColorStop(0.2, color); g.addColorStop(1, '#10061c');
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
  ctx.fillStyle = '#0a0a0a';
  for (const [dx, dy] of [[0.05, -0.45], [0.35, -0.38], [0.2, -0.1]]) {
    ctx.beginPath(); ctx.arc(x + dx * r, y + dy * r, r * 0.09, 0, 7); ctx.fill();
  }
}

export function signMaterial(w, h) {
  return graphicMaterial(w, h, (c, W, H) => {
    const g = c.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#31103a'); g.addColorStop(1, '#120a26');
    c.fillStyle = g; c.fillRect(0, 0, W, H);
    for (const [inset, col] of [[14, '#ff2d55'], [34, '#7c3aed']]) {
      c.strokeStyle = col; c.shadowColor = col; c.shadowBlur = 18; c.lineWidth = 8;
      c.strokeRect(inset, inset, W - inset * 2, H - inset * 2);
    }
    neonText(c, 'BOWLING', W / 2, H * 0.34, W * 0.86, H * 0.34, '#ff2d55');
    neonText(c, '& ARCADE', W / 2, H * 0.71, W * 0.86, H * 0.29, '#ff4fb0');
  }, 0.95);
}

export function logoMaterial() {
  return graphicMaterial(512, 512, (c, W) => {
    c.fillStyle = '#1a1238'; c.fillRect(0, 0, W, W);
    for (const [r, col] of [[238, '#ff2d95'], [208, '#22d3ee']]) {
      c.strokeStyle = col; c.shadowColor = col; c.shadowBlur = 20; c.lineWidth = 12;
      c.beginPath(); c.arc(256, 256, r, 0, 7); c.stroke();
    }
    c.shadowBlur = 0;
    drawPin(c, 210, 245, 310);
    drawBall(c, 320, 320, 90, '#7c3aed');
  }, 0.85);
}

export function muralMaterial() {
  return graphicMaterial(512, 768, (c, W, H) => {
    const g = c.createLinearGradient(0, 0, W, H);
    g.addColorStop(0, '#1e1b4b'); g.addColorStop(0.55, '#6d28d9'); g.addColorStop(1, '#db2777');
    c.fillStyle = g; c.fillRect(0, 0, W, H);
    const r = rng(31);
    for (let i = 0; i < 40; i++) {
      c.strokeStyle = ['#22d3ee', '#facc15', '#f472b6'][i % 3]; c.lineWidth = 2 + r() * 5;
      const x = r() * W, y = r() * H;
      c.beginPath(); c.moveTo(x, y); c.lineTo(x + 30 + r() * 80, y - 40 - r() * 80); c.stroke();
    }
    drawPin(c, 170, 330, 470);
    drawPin(c, 345, 260, 340);
    drawBall(c, 320, 540, 150, '#2563eb');
    neonText(c, 'STRIKE!', W / 2, H - 55, W * 0.85, 90, '#facc15');
  }, 0.45);
}

export function screenMaterial(seed, title) {
  return graphicMaterial(256, 256, (c, W) => {
    const r = rng(seed), hue = r() * 360;
    const g = c.createLinearGradient(0, 0, 0, W);
    g.addColorStop(0, `hsl(${hue},80%,12%)`); g.addColorStop(1, `hsl(${hue + 70},80%,35%)`);
    c.fillStyle = g; c.fillRect(0, 0, W, W);
    for (let i = 0; i < 60; i++) {
      c.fillStyle = `hsl(${r() * 360},95%,62%)`;
      c.fillRect((r() * 30 | 0) * 8.5, 60 + (r() * 22 | 0) * 8.5, 8, 8);
    }
    neonText(c, title, W / 2, 34, W * 0.9, 36, `hsl(${hue + 180},100%,55%)`);
    for (let y = 0; y < W; y += 4) { c.fillStyle = 'rgba(0,0,0,0.25)'; c.fillRect(0, y, W, 1); }
  }, 0.9);
}

export function laneMaterial() {
  const c = makeCanvas(256, 2048), x = c.getContext('2d'), r = rng(44);
  for (let i = 0; i < 39; i++) {
    x.fillStyle = `hsl(33,62%,${58 + r() * 12 - (i % 13 === 0 ? 14 : 0)}%)`;
    x.fillRect(i * 256 / 39, 0, 256 / 39 + 1, 2048);
  }
  x.fillStyle = '#4a2508';
  for (let i = -3; i <= 3; i++) {           // targeting arrows
    const px = 128 + i * 32, py = 1500 + Math.abs(i) * 45;
    x.beginPath(); x.moveTo(px, py - 40); x.lineTo(px + 9, py); x.lineTo(px - 9, py); x.fill();
  }
  for (let i = -4; i <= 4; i++) if (i) { x.beginPath(); x.arc(128 + i * 25, 1850, 4, 0, 7); x.fill(); }
  const t = toTexture(c);
  return new THREE.MeshPhysicalMaterial({ map: t, roughness: 0.18, clearcoat: 1, clearcoatRoughness: 0.12 });
}