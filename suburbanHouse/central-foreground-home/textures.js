import * as THREE from 'three';

export function rng(seed = 1) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const gray = v => `rgb(${v},${v},${v})`;

function canvas(size, fill) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const x = c.getContext('2d', { willReadFrequently: true });
  x.fillStyle = fill; x.fillRect(0, 0, size, size);
  return x;
}

function grain(ctx, amount, r) {
  const { width: w, height: h } = ctx.canvas;
  const img = ctx.getImageData(0, 0, w, h), d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (r() - 0.5) * amount;
    d[i] += n; d[i + 1] += n; d[i + 2] += n;
  }
  ctx.putImageData(img, 0, 0);
}

// Soft stains. Drawn with wrap-around so tiles stay seamless.
function blotches(ctx, r, count, color, maxR) {
  const S = ctx.canvas.width;
  for (let i = 0; i < count; i++) {
    const x = r() * S, y = r() * S, rad = 4 + r() * maxR;
    for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) {
      const g = ctx.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, rad);
      g.addColorStop(0, color); g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(x + ox - rad, y + oy - rad, rad * 2, rad * 2);
    }
  }
}

/** Builds a MeshStandardMaterial with map / bumpMap / roughnessMap / metalnessMap. */
function pbr({ size = 512, tile = 1, base = '#888', rough = 0.8, metal = 0,
               bump = 1, seed = 1, draw, extra = {} }) {
  const r = rng(seed);
  const c = canvas(size, base);
  const h = canvas(size, gray(128));
  const ro = canvas(size, gray(Math.round(rough * 255)));
  const me = canvas(size, gray(Math.round(metal * 255)));
  draw?.(c, h, ro, r, size, me);
  grain(c, 14, r); grain(h, 10, r); grain(ro, 18, r);

  const tex = (ctx, srgb) => {
    const t = new THREE.CanvasTexture(ctx.canvas);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(1 / tile, 1 / tile); // UVs are in metres
    t.anisotropy = 8;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  return new THREE.MeshStandardMaterial({
    map: tex(c, true), bumpMap: tex(h), bumpScale: bump,
    roughnessMap: tex(ro), metalnessMap: tex(me),
    roughness: 1, metalness: 1, ...extra
  });
}

/* ---------- pattern painters ---------- */
const lapSiding = laps => (c, h, ro, r, S) => {
  const step = S / laps;
  for (let i = 0; i < laps; i++) {
    const y = i * step;
    const g = h.createLinearGradient(0, y, 0, y + step);
    g.addColorStop(0, gray(70)); g.addColorStop(1, gray(200));
    h.fillStyle = g; h.fillRect(0, y, S, step);
    c.fillStyle = 'rgba(40,35,25,0.30)'; c.fillRect(0, y, S, 3);
    c.fillStyle = 'rgba(255,255,255,0.20)'; c.fillRect(0, y + step - 4, S, 3);
    c.fillStyle = `rgba(90,80,60,${r() * 0.06})`; c.fillRect(0, y, S, step);
  }
  blotches(c, r, 60, 'rgba(95,85,60,0.07)', 60);
  for (let i = 0; i < 90; i++) { // rain streaks
    c.fillStyle = `rgba(80,70,55,${0.02 + r() * 0.05})`;
    c.fillRect(r() * S, r() * S, 1 + r() * 3, 30 + r() * 120);
  }
};

const shingles = (c, h, ro, r, S) => {
  const rows = 10, rh = S / rows, sw = S / 8;
  for (let j = 0; j < rows; j++) {
    for (let i = -1; i < 9; i++) {
      const x = i * sw + (j % 2) * sw / 2, y = j * rh, v = (r() - 0.5) * 34;
      c.fillStyle = `rgb(${140 + v},${134 + v},${123 + v})`;
      c.fillRect(x, y, sw - 3, rh);
      h.fillStyle = gray(130 + v); h.fillRect(x, y, sw - 3, rh);
    }
    c.fillStyle = 'rgba(30,26,20,0.45)'; c.fillRect(0, j * rh + rh - 5, S, 5);
    h.fillStyle = gray(40); h.fillRect(0, j * rh + rh - 5, S, 5);
  }
  blotches(c, r, 70, 'rgba(60,62,45,0.16)', 55);
  blotches(c, r, 30, 'rgba(225,220,205,0.12)', 70);
};

const planks = (count, rgb, vertical = false, gap = 3) => (c, h, ro, r, S) => {
  const w = S / count;
  for (const ctx of [c, h]) if (vertical) { ctx.translate(S, 0); ctx.rotate(Math.PI / 2); }
  for (let i = 0; i < count; i++) {
    const v = (r() - 0.5) * 30, y = i * w;
    c.fillStyle = `rgb(${rgb[0] + v},${rgb[1] + v},${rgb[2] + v})`;
    c.fillRect(0, y, S, w);
    for (let k = 0; k < 55; k++) { // wood grain
      c.fillStyle = `rgba(45,25,10,${0.04 + r() * 0.14})`;
      const gx = r() * S, gy = y + r() * w, len = 20 + r() * 220;
      c.fillRect(gx, gy, len, 1 + r() * 1.5);
      h.fillStyle = gray(105); h.fillRect(gx, gy, len, 1);
    }
    const joint = r() * S;
    c.fillStyle = 'rgba(20,12,5,0.55)';
    c.fillRect(0, y, S, gap); c.fillRect(joint, y, gap, w);
    h.fillStyle = gray(35);
    h.fillRect(0, y, S, gap); h.fillRect(joint, y, gap, w);
  }
  c.setTransform(1, 0, 0, 1, 0, 0);
  blotches(c, r, 35, 'rgba(40,30,20,0.10)', 50);
};

const ribs = (count, metalWear = true) => (c, h, ro, r, S, me) => {
  const w = S / count;
  for (let i = 0; i < count; i++) {
    const g = h.createLinearGradient(i * w, 0, (i + 1) * w, 0);
    g.addColorStop(0, gray(50)); g.addColorStop(0.5, gray(215)); g.addColorStop(1, gray(50));
    h.fillStyle = g; h.fillRect(i * w, 0, w, S);
    c.fillStyle = 'rgba(0,0,0,0.20)'; c.fillRect(i * w, 0, 4, S);
    c.fillStyle = 'rgba(255,255,255,0.14)'; c.fillRect(i * w + w / 2, 0, 5, S);
  }
  blotches(c, r, 40, 'rgba(110,75,40,0.12)', 35);
  if (metalWear) { blotches(ro, r, 40, 'rgba(255,255,255,0.4)', 40); blotches(me, r, 40, 'rgba(0,0,0,0.35)', 40); }
};

const tiles = n => (c, h, ro, r, S) => {
  const w = S / n;
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    c.fillStyle = `rgba(120,110,95,${r() * 0.15})`; c.fillRect(i * w, j * w, w, w);
  }
  for (let i = 0; i < n; i++) {
    for (const [ctx, col] of [[c, '#8d877c'], [h, gray(40)], [ro, gray(230)]]) {
      ctx.fillStyle = col; ctx.fillRect(i * w, 0, 4, S); ctx.fillRect(0, i * w, S, 4);
    }
  }
};

const speckle = (n, colors, len = 3) => (c, h, ro, r, S) => {
  for (let i = 0; i < n; i++) {
    const x = r() * S, y = r() * S, l = 1 + r() * len;
    c.fillStyle = colors[(r() * colors.length) | 0]; c.fillRect(x, y, 2, l);
    h.fillStyle = gray(70 + r() * 130); h.fillRect(x, y, 2, l);
  }
  blotches(c, r, 30, 'rgba(50,40,20,0.12)', 70);
};

function leafMaterial(color, seed) {
  const r = rng(seed), c = canvas(128, 'rgba(0,0,0,0)');
  c.clearRect(0, 0, 128, 128);
  for (let i = 0; i < 26; i++) {
    c.save();
    c.translate(24 + r() * 80, 24 + r() * 80); c.rotate(r() * 6.28);
    c.fillStyle = color; c.beginPath(); c.ellipse(0, 0, 17, 8, 0, 0, 6.28); c.fill();
    c.fillStyle = `rgba(${r() > 0.5 ? '255,255,180' : '0,30,0'},${r() * 0.3})`; c.fill();
    c.restore();
  }
  const t = new THREE.CanvasTexture(c.canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshStandardMaterial({ map: t, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.85 });
}

export function createMaterials() {
  const flat = (color, roughness = 0.7, metalness = 0, extra = {}) =>
    new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });

  return {
    siding:   pbr({ size: 1024, tile: 1.2, base: '#d6d0c0', rough: 0.7, bump: 2.5, seed: 2, draw: lapSiding(8) }),
    roof:     pbr({ size: 1024, tile: 1.6, base: '#8c867b', rough: 0.92, bump: 3, seed: 3, draw: shingles }),
    skirt:    pbr({ tile: 1.0, base: '#a89d88', rough: 0.65, metal: 0.15, bump: 2, seed: 4, draw: ribs(8) }),
    awning:   pbr({ tile: 1.0, base: '#9b9283', rough: 0.45, metal: 0.55, bump: 3, seed: 5, draw: ribs(10) }),
    deck:     pbr({ size: 1024, tile: 1.1, base: '#805a3a', rough: 0.78, bump: 2, seed: 6, draw: planks(8, [128, 90, 58]) }),
    fence:    pbr({ tile: 1.2, base: '#9a7a57', rough: 0.9, bump: 2, seed: 7, draw: planks(8, [152, 120, 86], true) }),
    floor:    pbr({ size: 1024, tile: 1.6, base: '#9b7652', rough: 0.45, bump: 1, seed: 8, draw: planks(10, [155, 117, 82]) }),
    panel:    pbr({ tile: 1.2, base: '#e6dcc8', rough: 0.85, bump: 0.8, seed: 9, draw: ribs(6, false) }),
    ceiling:  pbr({ tile: 1.5, base: '#efece4', rough: 0.95, bump: 2, seed: 10, draw: speckle(7000, ['#fff', '#d8d5cc'], 2) }),
    carpet:   pbr({ tile: 1.0, base: '#8d8478', rough: 1, bump: 2, seed: 11, draw: speckle(16000, ['#7b7267', '#a19888', '#878077']) }),
    tile:     pbr({ tile: 1.2, base: '#cfc9bc', rough: 0.3, bump: 1.5, seed: 12, draw: tiles(4) }),
    cabinet:  pbr({ tile: 0.9, base: '#8a603d', rough: 0.55, bump: 0.6, seed: 13, draw: planks(5, [138, 96, 61], true, 1) }),
    counter:  pbr({ tile: 0.8, base: '#77736b', rough: 0.28, bump: 0.2, seed: 14, draw: speckle(5000, ['#222', '#bbb', '#8a7a68']) }),
    grass:    pbr({ size: 1024, tile: 3, base: '#5d7436', rough: 1, bump: 3, seed: 15, draw: speckle(45000, ['#46602a', '#718a3f', '#8a9450', '#54702f'], 9) }),
    soil:     pbr({ tile: 1, base: '#59402b', rough: 1, bump: 4, seed: 16, draw: speckle(6000, ['#3d2a1c', '#765a3d'], 6) }),
    concrete: pbr({ tile: 2, base: '#b2aea4', rough: 0.9, bump: 1.5, seed: 17, draw: speckle(8000, ['#99958c', '#c9c5bb'], 2) }),
    bark:     pbr({ tile: 0.6, base: '#5b4a38', rough: 1, bump: 4, seed: 18, draw: ribs(9, false) }),

    trim:     flat('#efede6', 0.55),
    dark:     flat('#25272a', 0.6, 0.2),
    metal:    flat('#a7abae', 0.35, 0.85),
    white:    flat('#e9eaea', 0.3, 0.1),
    ceramic:  flat('#f4f3ee', 0.12),
    door:     flat('#e4e0d4', 0.5),
    intDoor:  flat('#c9b394', 0.6),
    sofa:     flat('#59697a', 1),
    linen:    flat('#e7e2d6', 1),
    blanket:  flat('#8a4b45', 1),
    curtain:  flat('#c8b99b', 1, 0, { side: THREE.DoubleSide }),
    rug:      flat('#7d3f36', 1),
    red:      flat('#a81f1c', 0.4, 0.2),
    green:    flat('#3f5f43', 0.6),
    blue:     flat('#2f5578', 0.6),
    orange:   flat('#e86a17', 0.6),
    terra:    flat('#a9593a', 0.9),
    rubber:   flat('#151515', 0.95),
    carPaint: new THREE.MeshPhysicalMaterial({ color: '#8f1517', roughness: 0.28, metalness: 0.55, clearcoat: 1, clearcoatRoughness: 0.08 }),
    carGlass: new THREE.MeshPhysicalMaterial({ color: '#18242c', roughness: 0.04, metalness: 0.6, clearcoat: 1 }),
    glass:    new THREE.MeshPhysicalMaterial({ color: '#b9d3dc', roughness: 0.04, metalness: 0, transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide }),
    mirror:   flat('#cfd8dc', 0.03, 1),
    lamp:     flat('#fff8e6', 0.4, 0, { emissive: '#ffdca3', emissiveIntensity: 1 }),
    porchGlow:flat('#fff1cf', 0.4, 0, { emissive: '#ffb454', emissiveIntensity: 0 }),
    screen:   flat('#101820', 0.15, 0, { emissive: '#3b78c4', emissiveIntensity: 0.8 }),
    leaf:     leafMaterial('#4e7130', 21),
    leafDark: leafMaterial('#38582a', 22)
  };
}