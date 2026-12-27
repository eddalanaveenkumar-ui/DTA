import * as THREE from 'three';

// Deterministic RNG so the house looks identical on every load
export function rng(seed = 1) {
  return () => {
    seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const gray = v => { const g = Math.max(0, Math.min(255, v | 0)); return `rgb(${g},${g},${g})`; };

function shade(hex, amt) {
  const c = new THREE.Color(hex);
  const hsl = c.getHSL({}, THREE.SRGBColorSpace);
  c.setHSL(hsl.h, hsl.s, THREE.MathUtils.clamp(hsl.l + amt, 0, 1), THREE.SRGBColorSpace);
  return `#${c.getHexString()}`;
}

function canvas(size) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  return c;
}

// Sobel-style height -> tangent-space normal map (tileable)
function normalFromHeight(src, strength) {
  const s = src.width;
  const h = src.getContext('2d').getImageData(0, 0, s, s).data;
  const out = canvas(s);
  const ctx = out.getContext('2d');
  const img = ctx.createImageData(s, s);
  const at = (x, y) => h[(((y + s) % s) * s + ((x + s) % s)) * 4] / 255;
  for (let y = 0; y < s; y++) {
    for (let x = 0; x < s; x++) {
      const nx = -(at(x + 1, y) - at(x - 1, y)) * strength;
      const ny = (at(x, y + 1) - at(x, y - 1)) * strength;
      const len = Math.hypot(nx, ny, 1);
      const i = (y * s + x) * 4;
      img.data[i] = (nx / len * 0.5 + 0.5) * 255;
      img.data[i + 1] = (ny / len * 0.5 + 0.5) * 255;
      img.data[i + 2] = (1 / len * 0.5 + 0.5) * 255;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return out;
}

function tex(c, srgb = false) {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/**
 * Builds a PBR material from a draw callback.
 * tile = real-world size (metres) covered by one texture repeat.
 */
function pbr({ size = 512, tile = [1, 1], rough = 0.8, metal = 0, normal = 2, seed = 1, grain = 10, extra = {} }, draw) {
  const col = canvas(size), hgt = canvas(size), rgh = canvas(size);
  const c = col.getContext('2d'), h = hgt.getContext('2d'), r = rgh.getContext('2d');
  h.fillStyle = gray(128); h.fillRect(0, 0, size, size);
  r.fillStyle = gray(rough * 255); r.fillRect(0, 0, size, size);
  const rand = rng(seed);
  draw(c, h, r, size, rand);

  // fine grain / weathering applied to colour and roughness
  const ci = c.getImageData(0, 0, size, size);
  const ri = r.getImageData(0, 0, size, size);
  for (let i = 0; i < ci.data.length; i += 4) {
    const n = (rand() - 0.5) * grain;
    ci.data[i] += n; ci.data[i + 1] += n; ci.data[i + 2] += n;
    ri.data[i] += n; ri.data[i + 1] += n; ri.data[i + 2] += n;
  }
  c.putImageData(ci, 0, 0);
  r.putImageData(ri, 0, 0);

  const params = {
    map: tex(col, true),
    normalMap: tex(normalFromHeight(hgt, normal)),
    roughnessMap: tex(rgh),
    roughness: 1,
    metalness: metal,
    ...extra
  };
  if (metal > 0) {
    const met = canvas(64), m = met.getContext('2d');
    m.fillStyle = gray(metal * 255); m.fillRect(0, 0, 64, 64);
    params.metalnessMap = tex(met);
    params.metalness = 1;
  }
  const mat = new THREE.MeshStandardMaterial(params);
  mat.userData.tile = tile;
  return mat;
}

// Soft blotches to break up flat colour (sun fade, dirt)
function mottle(c, s, rand, n, alpha) {
  for (let i = 0; i < n; i++) {
    const x = rand() * s, y = rand() * s, rad = 15 + rand() * 70;
    const g = c.createRadialGradient(x, y, 0, x, y, rad);
    const v = rand() > 0.5 ? '255,255,255' : '0,0,0';
    g.addColorStop(0, `rgba(${v},${alpha})`);
    g.addColorStop(1, `rgba(${v},0)`);
    c.fillStyle = g;
    c.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
}

function lapSiding(color) {
  return pbr({ size: 1024, tile: [2.4, 1.2], rough: 0.72, normal: 5, seed: 11, grain: 8 }, (c, h, r, s, rand) => {
    const rows = 8, bh = s / rows;
    for (let i = 0; i < rows; i++) {
      const y = i * bh;
      c.fillStyle = shade(color, (rand() - 0.5) * 0.025);
      c.fillRect(0, y, s, bh);
      // board profile: thickens toward the lower edge
      for (let p = 0; p < bh; p++) {
        h.fillStyle = gray(70 + (p / bh) * 150);
        h.fillRect(0, y + p, s, 1);
      }
      const g = c.createLinearGradient(0, y, 0, y + 22);
      g.addColorStop(0, 'rgba(20,35,45,0.45)');
      g.addColorStop(1, 'rgba(20,35,45,0)');
      c.fillStyle = g; c.fillRect(0, y, s, 22);
      c.fillStyle = 'rgba(255,255,255,0.22)'; c.fillRect(0, y + bh - 4, s, 3);
      // butt joint
      const jx = rand() * s;
      c.fillStyle = 'rgba(40,55,65,0.3)'; c.fillRect(jx, y, 2, bh);
      h.fillStyle = gray(60); h.fillRect(jx, y, 3, bh);
    }
    mottle(c, s, rand, 40, 0.035);
  });
}

function shingles(color, { tile, rows, minW, maxW, variance, seed, rough }) {
  return pbr({ size: 1024, tile, rough, normal: 5, seed, grain: 26 }, (c, h, r, s, rand) => {
    const rh = s / rows;
    for (let i = 0; i < rows; i++) {
      let x = -rand() * maxW;
      const start = x;
      while (x < s + start) {
        const w = minW + rand() * (maxW - minW);
        const fill = shade(color, (rand() - 0.5) * variance);
        const drop = rand() * rh * 0.07;
        for (const ox of [0, s, -s]) { // wrap horizontally
          c.fillStyle = fill;
          c.fillRect(x + ox, i * rh, w, rh);
          c.fillStyle = 'rgba(0,0,0,0.55)';
          c.fillRect(x + ox, i * rh, 3, rh);
          c.fillRect(x + ox, i * rh + rh - 6 - drop, w, 6);
          for (let p = 0; p < rh; p += 4) {
            h.fillStyle = gray(60 + (p / rh) * 160);
            h.fillRect(x + ox, i * rh + p, w, 4);
          }
          h.fillStyle = gray(30); h.fillRect(x + ox, i * rh, 3, rh);
        }
        x += w;
      }
    }
    mottle(c, s, rand, 50, 0.06);
  });
}

function planks(color, { tile, count, horizontal = true, seed, rough, variance = 0.09 }) {
  return pbr({ size: 1024, tile, rough, normal: 2, seed, grain: 9 }, (c, h, r, s, rand) => {
    const w = s / count;
    if (!horizontal) for (const k of [c, h]) { k.translate(s, 0); k.rotate(Math.PI / 2); }
    for (let i = 0; i < count; i++) {
      c.fillStyle = shade(color, (rand() - 0.5) * variance);
      c.fillRect(0, i * w, s, w);
      for (let g = 0; g < 26; g++) {
        c.strokeStyle = `rgba(60,35,15,${0.05 + rand() * 0.13})`;
        c.lineWidth = 0.5 + rand() * 1.6;
        const y = i * w + rand() * w;
        c.beginPath(); c.moveTo(0, y);
        c.bezierCurveTo(s * 0.3, y + rand() * 8 - 4, s * 0.6, y + rand() * 8 - 4, s, y);
        c.stroke();
      }
      const jx = rand() * s;
      for (const k of [c, h]) {
        k.fillStyle = k === c ? 'rgba(30,20,10,0.55)' : gray(40);
        k.fillRect(0, i * w, s, 3);
        k.fillRect(jx, i * w, 3, w);
      }
    }
  });
}

function speckle(color, { tile, seed, rough, dots, spread, normal = 1.5, metal = 0, joints = 0 }) {
  return pbr({ tile, rough, normal, seed, metal, grain: 14 }, (c, h, r, s, rand) => {
    c.fillStyle = color; c.fillRect(0, 0, s, s);
    mottle(c, s, rand, 60, 0.05);
    for (let i = 0; i < dots; i++) {
      const x = rand() * s, y = rand() * s, d = 1 + rand() * 2.5;
      c.fillStyle = shade(color, (rand() - 0.5) * spread);
      c.fillRect(x, y, d, d);
      h.fillStyle = gray(90 + rand() * 80);
      h.fillRect(x, y, d, d);
    }
    if (joints) {
      const step = s / joints;
      for (let i = 0; i < joints; i++) {
        for (const k of [c, h]) {
          k.fillStyle = k === c ? 'rgba(60,60,60,0.45)' : gray(30);
          k.fillRect(i * step, 0, 4, s);
          k.fillRect(0, i * step, s, 4);
        }
      }
    }
  });
}

function screenTexture() {
  const c = canvas(512), x = c.getContext('2d');
  const g = x.createLinearGradient(0, 0, 0, 512);
  g.addColorStop(0, '#77b9e8'); g.addColorStop(0.6, '#f1d4a8'); g.addColorStop(0.61, '#2e7891'); g.addColorStop(1, '#12394d');
  x.fillStyle = g; x.fillRect(0, 0, 512, 512);
  x.fillStyle = 'rgba(255,255,255,0.5)';
  for (let i = 0; i < 40; i++) x.fillRect((i * 97) % 500, 330 + (i * 41) % 170, 25, 3);
  return tex(c, true);
}

export function createCottageMaterials() {
  const flat = (color, roughness = 0.6, metalness = 0, extra = {}) =>
    new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });
  const screen = screenTexture();

  return {
    siding: lapSiding('#a9bec6'),
    shake: shingles('#b59168', { tile: [1.6, 1.4], rows: 9, minW: 60, maxW: 130, variance: 0.14, seed: 21, rough: 0.85 }),
    roof: shingles('#53575d', { tile: [2.4, 2.0], rows: 14, minW: 70, maxW: 150, variance: 0.09, seed: 31, rough: 0.93 }),
    trim: speckle('#f1f0eb', { tile: [1, 1], seed: 41, rough: 0.5, dots: 500, spread: 0.03, normal: 0.6 }),
    drywall: speckle('#e9e5dc', { tile: [1.5, 1.5], seed: 42, rough: 0.9, dots: 5000, spread: 0.035, normal: 0.8 }),
    floor: planks('#b58a5e', { tile: [2, 2], count: 12, seed: 51, rough: 0.45 }),
    deck: planks('#aaa59c', { tile: [1.6, 1.6], count: 11, horizontal: false, seed: 52, rough: 0.7 }),
    fence: planks('#a27e57', { tile: [1.5, 1.5], count: 10, horizontal: false, seed: 53, rough: 0.85, variance: 0.16 }),
    wood: planks('#8b6240', { tile: [1, 1], count: 6, seed: 54, rough: 0.55 }),
    concrete: speckle('#bbb8b0', { tile: [2.4, 2.4], seed: 61, rough: 0.9, dots: 9000, spread: 0.12, joints: 2 }),
    foundation: speckle('#8f8c86', { tile: [1.2, 1.2], seed: 62, rough: 0.92, dots: 8000, spread: 0.16, normal: 3 }),
    asphalt: speckle('#4a4b4d', { tile: [3, 3], seed: 63, rough: 0.95, dots: 14000, spread: 0.18, normal: 3 }),
    lawn: speckle('#60803a', { tile: [3, 3], seed: 64, rough: 0.98, dots: 16000, spread: 0.18, normal: 3 }),
    mulch: speckle('#5c3f2c', { tile: [1, 1], seed: 65, rough: 1, dots: 7000, spread: 0.2, normal: 4 }),
    tile: speckle('#d9dcda', { tile: [1.2, 1.2], seed: 66, rough: 0.25, dots: 1200, spread: 0.05, joints: 4 }),
    counter: speckle('#d6d2ca', { tile: [1, 1], seed: 67, rough: 0.22, dots: 7000, spread: 0.3, normal: 0.3 }),
    steel: speckle('#b9bdc0', { tile: [1, 1], seed: 68, rough: 0.34, dots: 2500, spread: 0.08, normal: 0.4, metal: 0.75 }),
    fabric: speckle('#7f929c', { tile: [0.6, 0.6], seed: 69, rough: 0.97, dots: 14000, spread: 0.1, normal: 2 }),
    linen: speckle('#ece7db', { tile: [0.8, 0.8], seed: 70, rough: 0.96, dots: 10000, spread: 0.06, normal: 1.5 }),
    rug: speckle('#c5b697', { tile: [0.8, 0.8], seed: 71, rough: 1, dots: 14000, spread: 0.2, normal: 3 }),
    navy: flat('#2f4a60', 0.8),
    cabinet: flat('#e4e7e4', 0.4),
    black: flat('#1d1f22', 0.45, 0.2),
    brass: flat('#b9985a', 0.3, 0.8),
    red: flat('#b3261e', 0.4, 0.2),
    orange: flat('#d96a1d', 0.6),
    ceramic: flat('#f7f8f6', 0.12),
    terracotta: flat('#b9683f', 0.85),
    cardboard: flat('#ad8a5f', 0.95),
    bark: flat('#5b4634', 1),
    glass: new THREE.MeshPhysicalMaterial({
      color: '#b7d3df', roughness: 0.04, metalness: 0, transparent: true, opacity: 0.24,
      side: THREE.DoubleSide, depthWrite: false, clearcoat: 1, specularIntensity: 1
    }),
    leafA: flat('#4f7332', 0.85, 0, { side: THREE.DoubleSide }),
    leafB: flat('#6e8c45', 0.85, 0, { side: THREE.DoubleSide }),
    flowerW: flat('#f4f1ea', 0.8),
    flowerP: flat('#9d7fc0', 0.8),
    screen: flat('#000000', 0.2, 0, { emissive: '#ffffff', emissiveMap: screen, emissiveIntensity: 0.8 }),
    lampGlow: flat('#fff4dc', 0.5, 0, { emissive: '#ffd49a', emissiveIntensity: 1 }),
    porchGlow: flat('#fff1d0', 0.5, 0, { emissive: '#ffbe6b', emissiveIntensity: 0 })
  };
}