import * as THREE from 'three';

// Deterministic RNG so the building looks identical on every load
export function rng(seed = 1) {
  return () => {
    seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const canvas = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });
const gray = v => `rgb(${v},${v},${v})`;

function tex(c, srgb) {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function speckle(ctx, amount, R) {
  const { width: w, height: h } = ctx.canvas;
  const img = ctx.getImageData(0, 0, w, h), d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (R() - 0.5) * amount;
    d[i] += n; d[i + 1] += n; d[i + 2] += n;
  }
  ctx.putImageData(img, 0, 0);
}

function stains(ctx, count, color, maxR, R) {
  const { width: w, height: h } = ctx.canvas;
  for (let i = 0; i < count; i++) {
    const x = R() * w, y = R() * h, r = maxR * (0.3 + R() * 0.7);
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(${color},${0.04 + R() * 0.12})`);
    g.addColorStop(1, `rgba(${color},0)`);
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
}

// Sobel-style height -> tangent-space normal map (tileable)
function normalFromHeight(src, strength) {
  const { width: w, height: h } = src;
  const s = src.getContext('2d').getImageData(0, 0, w, h).data;
  const out = canvas(w, h), o = out.getContext('2d'), img = o.createImageData(w, h);
  const H = (x, y) => s[(((y + h) % h) * w + ((x + w) % w)) * 4] / 255;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const nx = -(H(x + 1, y) - H(x - 1, y)) * strength;
    const ny = (H(x, y + 1) - H(x, y - 1)) * strength;
    const l = Math.hypot(nx, ny, 1), i = (y * w + x) * 4;
    img.data[i] = (nx / l * 0.5 + 0.5) * 255;
    img.data[i + 1] = (ny / l * 0.5 + 0.5) * 255;
    img.data[i + 2] = (1 / l * 0.5 + 0.5) * 255;
    img.data[i + 3] = 255;
  }
  o.putImageData(img, 0, 0);
  return out;
}

// Builds map + normalMap + roughnessMap + (optional) metalnessMap
function pbr({ size = 512, seed = 1, tile = [2, 2], rough = 200, metal = 0, strength = 2, draw }) {
  const R = rng(seed);
  const layers = [0, 1, 2, 3].map(() => canvas(size, size));
  const [c, h, r, m] = layers.map(l => l.getContext('2d', { willReadFrequently: true }));
  h.fillStyle = gray(128); h.fillRect(0, 0, size, size);
  r.fillStyle = gray(rough); r.fillRect(0, 0, size, size);
  m.fillStyle = gray(metal); m.fillRect(0, 0, size, size);
  draw({ c, h, r, m, S: size, R });
  const mat = new THREE.MeshStandardMaterial({
    map: tex(layers[0], true),
    normalMap: tex(normalFromHeight(layers[1], strength)),
    roughnessMap: tex(layers[2]), roughness: 1,
    metalnessMap: metal ? tex(layers[3]) : null, metalness: metal ? 1 : 0
  });
  mat.userData.tile = tile; // metres covered by one texture repeat
  return mat;
}

const fill = (ctx, color, x, y, w, h) => { ctx.fillStyle = color; ctx.fillRect(x, y, w, h); };

export function signMaterial(w, h, draw, emissive = 0) {
  const c = canvas(w, h); draw(c.getContext('2d'), w, h);
  const map = tex(c, true);
  const mat = new THREE.MeshStandardMaterial({ map, roughness: 0.5 });
  if (emissive) { mat.emissive.set(0xffffff); mat.emissiveMap = map; mat.emissiveIntensity = emissive; }
  return mat;
}

export function createMaterials(overrides = {}) {
  const M = {};

  M.brick = pbr({ size: 1024, seed: 2, tile: [1.8, 1.8], strength: 3, rough: 225, draw({ c, h, r, S, R }) {
    fill(c, '#b5a797', 0, 0, S, S); fill(h, gray(70), 0, 0, S, S);
    const bw = S / 8, bh = S / 24;
    for (let row = 0; row < 24; row++) for (let col = 0; col < 8; col++) {
      const x = col * bw + (row % 2) * bw / 2, y = row * bh;
      const v = R(), dark = R() < 0.08 ? 0.65 : 1;
      const color = `rgb(${(138 + v * 34) * dark},${(70 + v * 20) * dark},${(52 + v * 12) * dark})`;
      for (const px of [x, x - S]) {
        fill(c, color, px + 4, y + 4, bw - 8, bh - 8);
        fill(h, gray(180 + R() * 30), px + 4, y + 4, bw - 8, bh - 8);
        fill(r, gray(200), px + 4, y + 4, bw - 8, bh - 8);
      }
    }
    speckle(c, 30, R); speckle(h, 40, R); stains(c, 40, '40,25,20', 120, R); stains(c, 15, '230,220,205', 80, R);
  }});

  const ribbed = (base, seed, metal) => pbr({ seed, tile: [2.4, 2.4], rough: 130, metal, strength: 4, draw({ c, h, r, m, S, R }) {
    fill(c, base, 0, 0, S, S);
    for (let i = 0; i < 8; i++) {
      const x = i * S / 8;
      const g = h.createLinearGradient(x, 0, x + 18, 0);
      g.addColorStop(0, gray(128)); g.addColorStop(0.5, gray(230)); g.addColorStop(1, gray(128));
      h.fillStyle = g; h.fillRect(x, 0, 18, S);
      fill(c, 'rgba(0,0,0,0.10)', x + 17, 0, 3, S);
      for (let y = 30; y < S; y += 128) { fill(c, '#8d8a80', x + 7, y, 4, 4); fill(m, gray(220), x + 7, y, 4, 4); }
    }
    for (let i = 0; i < 25; i++) fill(c, `rgba(110,90,60,${R() * 0.08})`, R() * S, R() * S, 2 + R() * 4, 40 + R() * 150);
    stains(c, 20, '90,80,60', 90, R); stains(r, 20, '255,255,255', 80, R); speckle(c, 8, R);
  }});
  M.siding = ribbed('#d6cdb6', 3, 70);
  M.liner = ribbed('#cfd2cf', 4, 50);

  M.roof = pbr({ seed: 5, tile: [6, 6], rough: 215, draw({ c, h, S, R }) {
    fill(c, '#c6c5bd', 0, 0, S, S);
    for (let x = 0; x < S; x += S / 4) { fill(c, '#aeada5', x, 0, 3, S); fill(h, gray(165), x, 0, 6, S); }
    stains(c, 60, '80,75,60', 100, R); speckle(c, 18, R); speckle(h, 20, R);
  }});

  M.asphalt = pbr({ size: 1024, seed: 6, tile: [8, 8], rough: 235, strength: 1.5, draw({ c, h, S, R }) {
    fill(c, '#55575a', 0, 0, S, S);
    speckle(c, 50, R); speckle(h, 90, R);
    stains(c, 60, '10,10,10', 150, R); stains(c, 30, '190,190,185', 140, R);
    c.strokeStyle = 'rgba(20,20,20,.5)'; c.lineWidth = 1.5;
    for (let i = 0; i < 14; i++) {
      let x = R() * S, y = R() * S; c.beginPath(); c.moveTo(x, y);
      for (let j = 0; j < 12; j++) { x += R() * 40 - 15; y += R() * 40 - 20; c.lineTo(x, y); }
      c.stroke();
    }
  }});

  M.concrete = pbr({ seed: 7, tile: [3, 3], rough: 220, draw({ c, h, S, R }) {
    fill(c, '#aba79e', 0, 0, S, S); speckle(c, 26, R); speckle(h, 30, R); stains(c, 40, '60,55,45', 80, R);
    fill(c, '#77736b', 0, 0, S, 3); fill(c, '#77736b', 0, 0, 3, S); fill(h, gray(50), 0, 0, S, 4); fill(h, gray(50), 0, 0, 4, S);
  }});

  M.hallFloor = pbr({ size: 1024, seed: 8, tile: [6, 6], rough: 105, strength: 1, draw({ c, h, r, S, R }) {
    fill(c, '#8f918e', 0, 0, S, S); speckle(c, 18, R); stains(c, 90, '40,40,35', 130, R); stains(r, 70, '255,255,255', 110, R);
    c.strokeStyle = 'rgba(30,30,30,.18)'; c.lineWidth = 6;
    for (let i = 0; i < 30; i++) { c.beginPath(); c.arc(R() * S, R() * S, 40 + R() * 130, R() * 6, R() * 6 + 1); c.stroke(); }
    fill(h, gray(60), 0, 0, S, 3); fill(h, gray(60), 0, 0, 3, S);
  }});

  M.vinyl = pbr({ seed: 9, tile: [2.4, 2.4], rough: 85, strength: 1, draw({ c, h, S, R }) {
    const n = 4, s = S / n;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      fill(c, (i + j) % 2 ? '#bdb5a5' : '#d2ccbd', i * s, j * s, s, s);
      fill(h, gray(60), i * s, j * s, s, 2); fill(h, gray(60), i * s, j * s, 2, s);
    }
    speckle(c, 24, R); stains(c, 20, '70,60,40', 70, R);
  }});

  M.drywall = pbr({ seed: 10, rough: 230, strength: 0.6, draw({ c, h, S, R }) {
    fill(c, '#e4dfd2', 0, 0, S, S); speckle(c, 7, R); speckle(h, 45, R); stains(c, 10, '120,110,90', 90, R);
  }});

  M.ceiling = pbr({ seed: 11, tile: [1.2, 1.2], rough: 240, draw({ c, h, S, R }) {
    fill(c, '#e9e8e2', 0, 0, S, S); speckle(c, 26, R); speckle(h, 90, R);
    for (const p of [0, S / 2]) { fill(c, '#aaa9a2', p, 0, 5, S); fill(c, '#aaa9a2', 0, p, S, 5); fill(h, gray(230), p, 0, 6, S); fill(h, gray(230), 0, p, S, 6); }
  }});

  M.wood = pbr({ seed: 12, tile: [1.6, 1.6], rough: 140, draw({ c, h, S, R }) {
    for (let i = 0; i < 8; i++) {
      const v = R() * 30;
      fill(c, `rgb(${132 + v},${92 + v * 0.8},${55 + v * 0.5})`, 0, i * S / 8, S, S / 8);
      fill(h, gray(50), 0, i * S / 8, S, 2);
    }
    for (let i = 0; i < 700; i++) fill(c, `rgba(60,35,15,${R() * 0.25})`, R() * S, R() * S, 20 + R() * 100, 1);
  }});

  M.cardboard = pbr({ size: 256, seed: 13, tile: [0.6, 0.6], rough: 230, draw({ c, h, S, R }) {
    fill(c, '#b08a5a', 0, 0, S, S); speckle(c, 22, R); speckle(h, 25, R);
    fill(c, 'rgba(215,190,140,.85)', 0, S * 0.44, S, S * 0.12);
    fill(c, '#f2efe6', 20, 30, 80, 50);
    for (let i = 0; i < 24; i++) fill(c, '#222', 26 + i * 3, 56, 1 + (i % 3 === 0), 18);
  }});

  M.slats = pbr({ seed: 14, tile: [2, 0.6], rough: 120, metal: 90, strength: 5, draw({ c, h, S, R }) {
    fill(c, '#dcddd8', 0, 0, S, S);
    for (let i = 0; i < 3; i++) {
      const y = i * S / 3, g = h.createLinearGradient(0, y, 0, y + S / 3);
      g.addColorStop(0, gray(40)); g.addColorStop(0.2, gray(200)); g.addColorStop(0.8, gray(200)); g.addColorStop(1, gray(40));
      h.fillStyle = g; h.fillRect(0, y, S, S / 3); fill(c, 'rgba(0,0,0,.18)', 0, y, S, 4);
    }
    stains(c, 25, '80,70,50', 70, R); speckle(c, 8, R);
  }});

  M.steel = pbr({ seed: 15, tile: [1, 1], rough: 95, metal: 215, strength: 0.6, draw({ c, h, r, S, R }) {
    fill(c, '#a3a8ab', 0, 0, S, S);
    for (let i = 0; i < 1500; i++) fill(c, `rgba(255,255,255,${R() * 0.12})`, R() * S, R() * S, 30, 1);
    stains(c, 30, '70,60,50', 60, R); stains(r, 30, '255,255,255', 60, R); speckle(h, 20, R);
  }});

  M.poBox = pbr({ seed: 16, tile: [1.2, 1.2], rough: 90, metal: 190, strength: 4, draw({ c, h, S, R }) {
    fill(c, '#4a3b22', 0, 0, S, S); fill(h, gray(40), 0, 0, S, S);
    const s = S / 6;
    for (let i = 0; i < 6; i++) for (let j = 0; j < 6; j++) {
      const x = i * s + 4, y = j * s + 4;
      fill(c, `rgb(${168 + R() * 20},${134 + R() * 16},72)`, x, y, s - 8, s - 8); fill(h, gray(190), x, y, s - 8, s - 8);
      fill(c, '#2a2418', x + 12, y + 14, s - 32, 16);
      c.fillStyle = '#222'; c.beginPath(); c.arc(x + s / 2 - 4, y + 52, 7, 0, 7); c.fill();
      c.fillStyle = '#20180a'; c.font = 'bold 13px sans-serif'; c.fillText(String(100 + i + j * 6), x + 24, y + 11);
    }
    speckle(c, 14, R);
  }});

  M.mulch = pbr({ size: 256, seed: 17, tile: [2, 2], rough: 245, strength: 4, draw({ c, h, S, R }) {
    fill(c, '#4c3325', 0, 0, S, S);
    for (let i = 0; i < 1600; i++) {
      const x = R() * S, y = R() * S, v = R() * 50;
      fill(c, `rgb(${55 + v},${36 + v * 0.7},${25 + v * 0.4})`, x, y, 7, 3); fill(h, gray(80 + v * 3), x, y, 7, 3);
    }
  }});

  // ---- Flat / special materials ----
  const std = (color, roughness = 0.6, metalness = 0, extra = {}) =>
    new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });
  Object.assign(M, {
    trim: std(0xe7dfc9, 0.65), white: std(0xf1f2ee, 0.35, 0.1), bronze: std(0x34302b, 0.4, 0.7),
    blue: std(0x153f86, 0.4, 0.2), red: std(0xa5201b, 0.4, 0.2), yellow: std(0xe5ac18, 0.55),
    black: std(0x16171a, 0.6), rubber: std(0x111111, 0.95), chrome: std(0xcfd4d8, 0.18, 1),
    green: std(0x2f6b3a, 0.6), fabric: std(0x283549, 0.95), bark: std(0x5a4030, 1), paper: std(0xf4f1e6, 0.9),
    paintLine: std(0xe8e8e0, 0.85, 0, { polygonOffset: true, polygonOffsetFactor: -2 }),
    leafA: std(0x3f6b2a, 0.95, 0, { flatShading: true }), leafB: std(0x5b8434, 0.95, 0, { flatShading: true }),
    carDark: std(0x23272e, 0.22, 0.65), carRed: std(0x8f1c1c, 0.22, 0.55), carSilver: std(0xa9b0b7, 0.25, 0.8),
    carBlue: std(0x274c77, 0.22, 0.6),
    glass: new THREE.MeshPhysicalMaterial({ color: 0x9fc3cc, roughness: 0.04, metalness: 0.1, transparent: true,
      opacity: 0.22, side: THREE.DoubleSide, depthWrite: false, clearcoat: 1 }),
    autoGlass: std(0x16252e, 0.06, 0.8),
    lampIn: std(0xffffff, 0.5, 0, { emissive: 0xfff3dc, emissiveIntensity: 1.6 }),
    lampOut: std(0xfff4d6, 0.5, 0, { emissive: 0xffd28a, emissiveIntensity: 0 }),
    beacon: std(0x551000, 0.3, 0, { emissive: 0xff2200, emissiveIntensity: 0 })
  });

  M.screen = signMaterial(256, 160, (c, w, h) => {
    fill(c, '#06141f', 0, 0, w, h); fill(c, '#1b5fa8', 0, 0, w, 20);
    c.fillStyle = '#fff'; c.font = '13px monospace'; c.fillText('MAIL SORT CONTROL', 8, 14);
    const R = rng(21);
    for (let i = 0; i < 9; i++) { c.fillStyle = i % 4 ? '#4dff9a' : '#ffc14d'; c.fillText(`ZIP ${20000 + (R() * 9999 | 0)}  BIN ${1 + (R() * 40 | 0)}`, 10, 38 + i * 13); }
  }, 1.2);

  M.chainLink = signMaterial(128, 128, c => {
    c.strokeStyle = '#9aa0a4'; c.lineWidth = 5;
    for (let i = -128; i <= 256; i += 32) {
      c.beginPath(); c.moveTo(i, 0); c.lineTo(i + 128, 128); c.stroke();
      c.beginPath(); c.moveTo(i, 128); c.lineTo(i + 128, 0); c.stroke();
    }
  });
  Object.assign(M.chainLink, { alphaTest: 0.4, side: THREE.DoubleSide, metalness: 0.7 });
  M.chainLink.userData.tile = [0.5, 0.5];

  return { ...M, ...overrides }; // your materials win on matching keys
}