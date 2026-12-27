import * as THREE from 'three';

/* ---------- deterministic random + tileable fractal noise ---------- */
export function rng(seed = 1) {
  return () => {
    seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function fbm(size, seed, baseCells = 4) {
  const out = new Float32Array(size * size), rand = rng(seed);
  let amp = 0.5;
  for (let cells = baseCells; cells <= size / 2; cells *= 2) {
    const g = Float32Array.from({ length: cells * cells }, rand);
    for (let y = 0; y < size; y++) {
      const fy = (y / size) * cells, y0 = fy | 0, y1 = (y0 + 1) % cells;
      let ty = fy - y0; ty = ty * ty * (3 - 2 * ty);
      for (let x = 0; x < size; x++) {
        const fx = (x / size) * cells, x0 = fx | 0, x1 = (x0 + 1) % cells;
        let tx = fx - x0; tx = tx * tx * (3 - 2 * tx);
        const a = g[y0 * cells + x0] + (g[y0 * cells + x1] - g[y0 * cells + x0]) * tx;
        const b = g[y1 * cells + x0] + (g[y1 * cells + x1] - g[y1 * cells + x0]) * tx;
        out[y * size + x] += (a + (b - a) * ty - 0.5) * amp;
      }
    }
    amp *= 0.65;
  }
  return out;
}

export function canvas(w, h = w) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  return [c, c.getContext('2d', { willReadFrequently: true })];
}

const gray = v => `rgb(${v},${v},${v})`;

function tex(c, tile, srgb) {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(1 / tile, 1 / tile);       // UVs are authored in metres
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function normalFromHeight(hc, strength) {
  const s = hc.width, src = hc.getContext('2d').getImageData(0, 0, s, s).data;
  const [c, ctx] = canvas(s), img = ctx.createImageData(s, s);
  const H = (x, y) => src[(((y + s) % s) * s + ((x + s) % s)) * 4] / 255;
  for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
    const nx = (H(x - 1, y) - H(x + 1, y)) * strength;
    const ny = (H(x, y + 1) - H(x, y - 1)) * strength;
    const l = Math.hypot(nx, ny, 1), i = (y * s + x) * 4;
    img.data[i] = (nx / l * 0.5 + 0.5) * 255;
    img.data[i + 1] = (ny / l * 0.5 + 0.5) * 255;
    img.data[i + 2] = (1 / l * 0.5 + 0.5) * 255;
    img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

/** Builds a full map / normal / roughness / metalness set. */
function surface({ size = 512, tile = 2, seed = 1, color, rough = 0.8, metal = 0,
                   grain = 0.12, bump = 0.12, normal = 2, cells = 4, draw, params }) {
  const [cc, c] = canvas(size), [hc, h] = canvas(size), [rc, r] = canvas(size), [mc, m] = canvas(size);
  c.fillStyle = color; c.fillRect(0, 0, size, size);
  h.fillStyle = gray(128); h.fillRect(0, 0, size, size);
  r.fillStyle = gray(rough * 255 | 0); r.fillRect(0, 0, size, size);
  m.fillStyle = gray(metal * 255 | 0); m.fillRect(0, 0, size, size);
  draw?.({ c, h, r, m, s: size, rand: rng(seed + 7) });

  const n = fbm(size, seed, cells), fine = rng(seed + 99);
  const ci = c.getImageData(0, 0, size, size), hi = h.getImageData(0, 0, size, size),
        ri = r.getImageData(0, 0, size, size);
  for (let p = 0, i = 0; p < n.length; p++, i += 4) {
    const v = n[p] + (fine() - 0.5) * 0.35;
    for (let k = 0; k < 3; k++) {
      ci.data[i + k] *= 1 + v * grain;
      hi.data[i + k] += v * bump * 255;
      ri.data[i + k] -= n[p] * 60;
    }
  }
  c.putImageData(ci, 0, 0); h.putImageData(hi, 0, 0); r.putImageData(ri, 0, 0);

  return new THREE.MeshStandardMaterial({
    map: tex(cc, tile, true), normalMap: tex(normalFromHeight(hc, normal), tile),
    roughnessMap: tex(rc, tile), metalnessMap: tex(mc, tile),
    roughness: 1, metalness: 1, ...params
  });
}

/* Block/tile layout shared by stone, paving, floor tile and ceiling grid */
function blocks(nx, ny, joint, { stagger = false, tint = 10, jointColor = '#8d867a', groove = 60 } = {}) {
  return ({ c, h, r, s, rand }) => {
    const w = s / nx, ht = s / ny;
    for (let j = 0; j < ny; j++) for (let i = -1; i < nx; i++) {
      const off = stagger && j % 2 ? w / 2 : 0, x = i * w + off, y = j * ht;
      const id = ((i + nx) % nx) * 31 + j;           // same tint across the seam
      const t = (rng(id + 5)() - 0.5) * tint;
      c.fillStyle = t > 0 ? `rgba(255,248,230,${t / 100})` : `rgba(60,48,30,${-t / 100})`;
      c.fillRect(x, y, w, ht);
      c.strokeStyle = jointColor; c.lineWidth = joint; c.strokeRect(x, y, w, ht);
      h.strokeStyle = gray(128 - groove); h.lineWidth = joint * 1.6; h.strokeRect(x, y, w, ht);
      r.strokeStyle = gray(240); r.lineWidth = joint; r.strokeRect(x, y, w, ht);
    }
    for (let k = 0; k < 500; k++) {                  // pits and wear flecks
      c.fillStyle = `rgba(70,60,45,${rand() * 0.18})`;
      h.fillStyle = gray(90);
      const x = rand() * s, y = rand() * s, d = 1 + rand() * 2.5;
      c.fillRect(x, y, d, d); h.fillRect(x, y, d, d);
    }
  };
}

function speckle(colors, count, size = 2) {
  return ({ c, h, s, rand }) => {
    for (let i = 0; i < count; i++) {
      const x = rand() * s, y = rand() * s, d = size * (0.4 + rand());
      c.fillStyle = colors[i % colors.length]; c.fillRect(x, y, d, d);
      h.fillStyle = gray(80 + rand() * 110 | 0); h.fillRect(x, y, d, d);
    }
  };
}

const flat = (color, rough = 0.6, metal = 0, extra = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, ...extra });

const glow = (color, intensity = 1) =>
  new THREE.MeshStandardMaterial({ color: 0x222222, emissive: color, emissiveIntensity: intensity });

/** Transparent text/decal material */
export function textMaterial(lines, { w = 1024, h = 256, color = '#222a35', bg = null,
                                      font = 'bold 96px Georgia, serif' } = {}) {
  const [c, x] = canvas(w, h);
  if (bg) { x.fillStyle = bg; x.fillRect(0, 0, w, h); }
  x.fillStyle = color; x.font = font; x.textAlign = 'center'; x.textBaseline = 'middle';
  lines.forEach((t, i) => x.fillText(t, w / 2, h * (i + 0.5) / lines.length, w * 0.95));
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
  return new THREE.MeshStandardMaterial({
    map, transparent: !bg, alphaTest: bg ? 0 : 0.3, roughness: 0.45, metalness: 0.2,
    polygonOffset: true, polygonOffsetFactor: -2
  });
}

function screenMaterial(seed, hue) {
  const [c, x] = canvas(512, 320), rand = rng(seed);
  x.fillStyle = '#06111f'; x.fillRect(0, 0, 512, 320);
  x.strokeStyle = `hsl(${hue},80%,45%)`; x.lineWidth = 2;
  for (let i = 0; i < 24; i++) {           // map-like street network
    x.beginPath();
    const a = rand() * 320, b = rand() * 320;
    x.moveTo(0, a); x.lineTo(320, b); x.moveTo(a, 0); x.lineTo(b, 320); x.stroke();
  }
  x.fillStyle = '#0b1c33'; x.fillRect(330, 0, 182, 320);
  for (let i = 0; i < 18; i++) {
    x.fillStyle = i % 5 ? '#7fd4ff' : '#ffb347';
    x.fillRect(342, 14 + i * 17, 40 + rand() * 110, 6);
  }
  for (let i = 0; i < 12; i++) {
    x.fillStyle = i % 3 ? '#39ff88' : '#ff4040';
    x.beginPath(); x.arc(rand() * 310, rand() * 300, 5, 0, 7); x.fill();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xffffff, emissiveMap: t,
                                          emissiveIntensity: 0.9, roughness: 0.25 });
}

function flagMaterial() {
  const [c, x] = canvas(760, 400);
  for (let i = 0; i < 13; i++) {
    x.fillStyle = i % 2 ? '#f2f0ea' : '#b22234'; x.fillRect(0, i * 400 / 13, 760, 400 / 13 + 1);
  }
  x.fillStyle = '#2f3263'; x.fillRect(0, 0, 320, 215);
  x.fillStyle = '#fff';
  for (let r = 0; r < 9; r++) for (let i = 0; i < (r % 2 ? 5 : 6); i++) {
    x.beginPath(); x.arc(26 + i * 53 + (r % 2 ? 26 : 0), 22 + r * 21.5, 6, 0, 7); x.fill();
  }
  const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshStandardMaterial({ map, side: THREE.DoubleSide, roughness: 0.85 });
}

function leafMaterial() {
  const [c, x] = canvas(256), rand = rng(31);
  for (let i = 0; i < 140; i++) {
    const a = rand() * 6.28, d = Math.sqrt(rand()) * 105;
    x.save(); x.translate(128 + Math.cos(a) * d, 128 + Math.sin(a) * d); x.rotate(rand() * 6.28);
    x.fillStyle = `hsl(${85 + rand() * 30},${35 + rand() * 25}%,${20 + rand() * 22}%)`;
    x.beginPath(); x.ellipse(0, 0, 17, 8, 0, 0, 7); x.fill(); x.restore();
  }
  const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshStandardMaterial({ map, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.8 });
}

/** Full material library. Any key can be overridden by the host scene. */
export function createMaterials(overrides = {}) {
  const lib = {
    stone: surface({ size: 1024, tile: 2.4, seed: 2, color: '#d6ccb8', rough: 0.82, normal: 2.5,
      draw: blocks(2, 4, 3, { stagger: true, tint: 16, jointColor: '#aaa08d' }) }),
    stoneBase: surface({ size: 1024, tile: 2, seed: 3, color: '#b9b0a0', rough: 0.85, normal: 4,
      draw: blocks(2, 4, 9, { stagger: true, tint: 18, jointColor: '#817a6d', groove: 100 }) }),
    trim: surface({ tile: 2, seed: 4, color: '#e1d9c8', rough: 0.7, grain: 0.09 }),
    concrete: surface({ tile: 3, seed: 5, color: '#a5a39d', rough: 0.9, grain: 0.2 }),
    paving: surface({ size: 1024, tile: 3, seed: 6, color: '#b4b0a7', rough: 0.88,
      draw: blocks(2, 2, 6, { tint: 10, jointColor: '#77736b' }) }),
    asphalt: surface({ size: 1024, tile: 4, seed: 7, color: '#47484a', rough: 0.93, bump: 0.3,
      draw: speckle(['#6b6b6b', '#2a2a2a', '#55524c'], 9000, 3) }),
    roof: surface({ tile: 3, seed: 8, color: '#77746d', rough: 0.95, bump: 0.3,
      draw: speckle(['#97938a', '#5a574f', '#aaa59a'], 5000, 3) }),
    grass: surface({ tile: 3, seed: 9, color: '#566b33', rough: 0.95, grain: 0.45,
      draw: speckle(['#6f8a3c', '#3f5226', '#8a8f4a'], 9000, 3) }),
    drywall: surface({ tile: 2, seed: 10, color: '#d8d5cc', rough: 0.88, grain: 0.04, bump: 0.05, normal: 1 }),
    navy: surface({ tile: 2, seed: 11, color: '#2c3b55', rough: 0.65, grain: 0.06 }),
    terrazzo: surface({ size: 1024, tile: 2.4, seed: 12, color: '#bdb6a8', rough: 0.22, grain: 0.05, bump: 0.02,
      draw: (o) => { speckle(['#6d675c', '#e9e4d8', '#4a5670', '#9b7b5a'], 7000, 4)(o);
                     o.h.fillStyle = '#808080'; o.h.fillRect(0, 0, o.s, o.s);
                     blocks(2, 2, 3, { tint: 3, jointColor: '#8f8a7e', groove: 20 })(o); } }),
    vinyl: surface({ tile: 2.4, seed: 13, color: '#a7a99f', rough: 0.4, grain: 0.1, bump: 0.03,
      draw: blocks(4, 4, 2, { tint: 9, jointColor: '#85877e', groove: 25 }) }),
    carpet: surface({ tile: 1.5, seed: 14, color: '#3d4757', rough: 0.98, bump: 0.35, grain: 0.35,
      draw: speckle(['#4b566a', '#323a48'], 9000, 2) }),
    ceiling: surface({ tile: 2.4, seed: 15, color: '#e4e2dc', rough: 0.95, bump: 0.18,
      draw: blocks(4, 4, 4, { tint: 3, jointColor: '#aaa8a0' }) }),
    wood: surface({ tile: 1.5, seed: 16, color: '#80542f', rough: 0.45, grain: 0.15, bump: 0.04,
      draw: ({ c, h, s, rand }) => {
        for (let i = 0; i < 260; i++) {
          const y = rand() * s;
          c.fillStyle = `rgba(${rand() > 0.5 ? '40,20,8' : '190,140,85'},${rand() * 0.25})`;
          c.fillRect(0, y, s, 1 + rand() * 4);
          h.fillStyle = gray(112); h.fillRect(0, y, s, 1);
        }
      } }),
    steel: surface({ tile: 1, seed: 17, color: '#a9adb0', rough: 0.34, metal: 0.95, grain: 0.1, bump: 0.02 }),
    frame: surface({ tile: 1, seed: 18, color: '#363b40', rough: 0.42, metal: 0.7, grain: 0.08, bump: 0.02 }),
    galv: surface({ tile: 1.5, seed: 19, color: '#969b9b', rough: 0.55, metal: 0.75, grain: 0.28, bump: 0.05 }),
    green: surface({ tile: 2, seed: 20, color: '#35503f', rough: 0.62, metal: 0.4, grain: 0.3,
      draw: speckle(['#6b4a2c', '#2a3f32'], 700, 4) }),
    bark: surface({ tile: 1, seed: 21, color: '#5a4636', rough: 0.95, grain: 0.5, bump: 0.45, cells: 16 }),
    black: flat(0x121315, 0.5, 0.2), white: flat(0xf0f0ec, 0.35, 0.1),
    rubber: flat(0x151515, 0.92), red: flat(0xb4221d, 0.45, 0.2), yellow: flat(0xe4b81e, 0.55),
    orange: flat(0xf2641b, 0.6), blue: flat(0x1f4d8f, 0.55), fabric: flat(0x56616d, 0.95),
    linen: flat(0xcfd3d6, 0.9), cardboard: flat(0xa67c4e, 0.92), brass: flat(0xb8923f, 0.3, 0.9),
    carBlack: flat(0x0c0e12, 0.18, 0.65), carWhite: flat(0xeceeef, 0.2, 0.35),
    carGlass: flat(0x17242e, 0.05, 0.85),
    glass: new THREE.MeshPhysicalMaterial({ color: 0x8fb4c4, roughness: 0.04, metalness: 0.15,
      transparent: true, opacity: 0.3, clearcoat: 1, envMapIntensity: 1.8, depthWrite: false,
      side: THREE.DoubleSide }),
    mirror: flat(0x8899a0, 0.03, 1),
    lampIn: glow(0xfff1d8, 1.4), lampOut: glow(0xffd59a, 0),
    beacon: glow(0xff1a10, 1), barRed: glow(0xff1020, 0.3), barBlue: glow(0x1040ff, 0.3),
    screenA: screenMaterial(41, 200), screenB: screenMaterial(77, 165),
    flag: flagMaterial(), leaf: leafMaterial()
  };
  return Object.assign(lib, overrides);
}