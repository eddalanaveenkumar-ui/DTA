import * as THREE from 'three';

/** Deterministic PRNG so the building looks identical on every load. */
export function rng(seed = 1) {
  return () => {
    seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const canvas = (w, h = w) => Object.assign(document.createElement('canvas'), { width: w, height: h });
const grey = v => `rgb(${v | 0},${v | 0},${v | 0})`;

function toTexture(cv, srgb) {
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Sobel-style height -> tangent-space normal map (wraps for seamless tiling). */
function normalFromHeight(src, strength) {
  const s = src.width;
  const h = src.getContext('2d').getImageData(0, 0, s, s).data;
  const out = canvas(s);
  const ctx = out.getContext('2d');
  const img = ctx.createImageData(s, s);
  const at = (x, y) => h[(((y + s) % s) * s + ((x + s) % s)) * 4] / 255;
  for (let y = 0; y < s; y++) {
    for (let x = 0; x < s; x++) {
      const nx = (at(x - 1, y) - at(x + 1, y)) * strength;
      const ny = (at(x, y + 1) - at(x, y - 1)) * strength;
      const l = Math.hypot(nx, ny, 1);
      const i = (y * s + x) * 4;
      img.data[i] = (nx / l * 0.5 + 0.5) * 255;
      img.data[i + 1] = (ny / l * 0.5 + 0.5) * 255;
      img.data[i + 2] = (1 / l * 0.5 + 0.5) * 255;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return toTexture(out, false);
}

function speckle(ctx, s, rnd, count, min, max, lo, hi, alpha) {
  for (let i = 0; i < count; i++) {
    const v = lo + rnd() * (hi - lo);
    ctx.fillStyle = `rgba(${v | 0},${v | 0},${v | 0},${alpha})`;
    const r = min + rnd() * (max - min);
    ctx.fillRect(rnd() * s, rnd() * s, r, r);
  }
}

/** Builds map + normalMap + roughnessMap (+ metalnessMap). `tile` = metres covered by one repeat. */
function pbr({ size = 512, tile = 2, base, rough = 220, metal = 0, strength = 2, seed = 7, draw }) {
  const c = canvas(size), h = canvas(size), r = canvas(size);
  const C = c.getContext('2d'), H = h.getContext('2d'), R = r.getContext('2d');
  C.fillStyle = base; C.fillRect(0, 0, size, size);
  H.fillStyle = grey(128); H.fillRect(0, 0, size, size);
  R.fillStyle = grey(rough); R.fillRect(0, 0, size, size);
  const rnd = rng(seed);
  draw?.(C, H, R, size, rnd);
  speckle(C, size, rnd, size * 12, 1, 3, 0, 255, 0.07);
  speckle(H, size, rnd, size * 8, 1, 3, 60, 200, 0.18);
  const m = new THREE.MeshStandardMaterial({
    map: toTexture(c, true), normalMap: normalFromHeight(h, strength),
    roughnessMap: toTexture(r, false), roughness: 1, metalness: 0
  });
  if (metal > 0) {
    const mc = canvas(64), M = mc.getContext('2d');
    M.fillStyle = grey(metal * 255); M.fillRect(0, 0, 64, 64);
    m.metalnessMap = toTexture(mc, false);
    m.metalness = 1;
  }
  m.userData.tile = tile;
  return m;
}

function grid(C, H, s, nx, ny, line, color, depth = 70) {
  for (let i = 0; i < nx; i++) {
    C.fillStyle = color; C.fillRect(i * s / nx, 0, line, s);
    H.fillStyle = grey(depth); H.fillRect(i * s / nx, 0, line, s);
  }
  for (let j = 0; j < ny; j++) {
    C.fillStyle = color; C.fillRect(0, j * s / ny, s, line);
    H.fillStyle = grey(depth); H.fillRect(0, j * s / ny, s, line);
  }
}

export function signTexture(text, w = 1024, h = 128, bg = '#d9cfba', fg = '#3b2a20') {
  const cv = canvas(w, h), c = cv.getContext('2d');
  c.fillStyle = bg; c.fillRect(0, 0, w, h);
  c.strokeStyle = fg; c.lineWidth = 6; c.strokeRect(10, 10, w - 20, h - 20);
  c.fillStyle = fg; c.textAlign = 'center'; c.textBaseline = 'middle';
  c.font = `bold ${h * 0.48}px Georgia, serif`;
  c.fillText(text, w / 2, h / 2 + 3, w - 60);
  const t = toTexture(cv, true);
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

function leafMaterial() {
  const cv = canvas(256), c = cv.getContext('2d'), rnd = rng(31);
  for (let i = 0; i < 230; i++) {
    const a = rnd() * Math.PI * 2, d = Math.sqrt(rnd()) * 112;
    c.fillStyle = `hsl(${82 + rnd() * 30},${38 + rnd() * 22}%,${20 + rnd() * 24}%)`;
    c.beginPath();
    c.ellipse(128 + Math.cos(a) * d, 128 + Math.sin(a) * d, 13, 6, rnd() * 3.14, 0, 7);
    c.fill();
  }
  return new THREE.MeshStandardMaterial({
    map: toTexture(cv, true), alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.85
  });
}

export function createMaterials(overrides = {}) {
  const flat = (color, roughness = 0.7, metalness = 0, extra = {}) =>
    new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });

  const M = {
    brick: pbr({
      size: 1024, tile: 2.4, base: '#b8aa99', rough: 238, strength: 3.5, seed: 3,
      draw(C, H, R, s, rnd) {
        const cols = 11, rows = 32, bw = s / cols, bh = s / rows, gap = 4;
        for (let j = 0; j < rows; j++) {
          for (let i = 0; i < cols; i++) {
            const x = i * bw + (j % 2) * bw / 2, y = j * bh;
            const col = `hsl(${9 + rnd() * 10},${42 + rnd() * 14}%,${31 + rnd() * 13 - (rnd() < 0.08 ? 9 : 0)}%)`;
            const hv = 170 + rnd() * 40;
            for (const ox of [0, -s]) {   // wrap offset rows
              C.fillStyle = col; C.fillRect(x + ox, y, bw - gap, bh - gap);
              H.fillStyle = grey(hv); H.fillRect(x + ox, y, bw - gap, bh - gap);
              R.fillStyle = grey(215); R.fillRect(x + ox, y, bw - gap, bh - gap);
            }
          }
        }
        for (let i = 0; i < 40; i++) {   // weathering streaks
          C.fillStyle = `rgba(40,25,20,${0.02 + rnd() * 0.05})`;
          C.fillRect(rnd() * s, rnd() * s, 6 + rnd() * 30, 60 + rnd() * 240);
        }
      }
    }),
    stone: pbr({ tile: 2, base: '#d6ccb8', rough: 215, seed: 4,
      draw(C, H, R, s, rnd) {
        speckle(C, s, rnd, 700, 3, 18, 120, 240, 0.12);
        grid(C, H, s, 2, 4, 3, '#a89e8b');
      } }),
    plaster: pbr({ tile: 3, base: '#e6e0d0', rough: 235, strength: 0.8, seed: 5 }),
    floorTile: pbr({ tile: 2.4, base: '#b9b4a4', rough: 110, strength: 1, seed: 6,
      draw(C, H, R, s, rnd) {
        for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) {
          C.fillStyle = (i + j) % 2 ? '#aaa595' : '#c4bfae';
          C.fillRect(i * s / 8, j * s / 8, s / 8, s / 8);
        }
        speckle(C, s, rnd, 5000, 1, 4, 50, 230, 0.2);
        grid(C, H, s, 8, 8, 2, '#8c877a', 100);
      } }),
    ceiling: pbr({ tile: 2.4, base: '#e9e9e4', rough: 245, seed: 8,
      draw(C, H, R, s, rnd) {
        speckle(H, s, rnd, 5000, 2, 4, 30, 90, 0.6);
        grid(C, H, s, 4, 4, 4, '#b7b8b4');
      } }),
    roof: pbr({ tile: 4, base: '#a3a39e', rough: 240, strength: 2.5, seed: 9,
      draw(C, H, R, s, rnd) {
        speckle(C, s, rnd, 9000, 1, 4, 70, 220, 0.3);
        speckle(H, s, rnd, 9000, 1, 4, 40, 220, 0.5);
        grid(C, H, s, 2, 1, 5, '#8b8b86', 170);
      } }),
    concrete: pbr({ tile: 3, base: '#c2bcb0', rough: 230, seed: 10,
      draw(C, H, R, s, rnd) {
        speckle(C, s, rnd, 500, 6, 30, 90, 200, 0.07);
        grid(C, H, s, 2, 2, 3, '#958f85');
      } }),
    asphalt: pbr({ tile: 4, base: '#55565a', rough: 235, seed: 11,
      draw(C, H, R, s, rnd) {
        speckle(C, s, rnd, 12000, 1, 3, 30, 160, 0.4);
        speckle(H, s, rnd, 9000, 1, 3, 40, 220, 0.6);
      } }),
    grass: pbr({ tile: 4, base: '#587a32', rough: 250, seed: 12,
      draw(C, H, R, s, rnd) {
        for (let i = 0; i < 14000; i++) {
          C.fillStyle = `hsl(${72 + rnd() * 34},${35 + rnd() * 25}%,${22 + rnd() * 22}%)`;
          C.fillRect(rnd() * s, rnd() * s, 2, 3 + rnd() * 5);
        }
      } }),
    wood: pbr({ tile: 1.6, base: '#8a5a32', rough: 150, seed: 13,
      draw(C, H, R, s, rnd) {
        for (let i = 0; i < 500; i++) {
          const y = rnd() * s;
          C.fillStyle = `rgba(${40 + rnd() * 110},${20 + rnd() * 60},10,0.22)`;
          C.fillRect(0, y, s, 1 + rnd() * 4);
          H.fillStyle = grey(100 + rnd() * 60); H.fillRect(0, y, s, 1);
        }
      } }),
    metal: pbr({ tile: 1.5, base: '#aeb4b8', rough: 110, metal: 0.65, seed: 14,
      draw(C, H, R, s, rnd) {
        speckle(C, s, rnd, 300, 4, 30, 90, 190, 0.12);
        speckle(R, s, rnd, 600, 4, 30, 80, 190, 0.3);
      } }),
    locker: pbr({ tile: 1.2, base: '#39607f', rough: 120, metal: 0.3, seed: 15,
      draw(C, H, R, s, rnd) { speckle(C, s, rnd, 250, 2, 10, 20, 210, 0.15); } }),

    trim: flat(0xece9df, 0.5),
    darkMetal: flat(0x33373b, 0.45, 0.6),
    rubber: flat(0x171717, 0.9),
    busYellow: flat(0xf2ab09, 0.35, 0.15),
    autoGlass: flat(0x1c2a35, 0.08, 0.6),
    red: flat(0xb3261e, 0.45), green: flat(0x2f6b45, 0.6), blue: flat(0x27539b, 0.5),
    orange: flat(0xf26a13, 0.55), white: flat(0xf4f4f0, 0.6),
    paintYellow: flat(0xe4bd33, 0.8), board: flat(0x1f3d32, 0.85),
    bark: flat(0x5a4332, 1), soil: flat(0x4a3524, 1),
    glass: new THREE.MeshPhysicalMaterial({
      color: 0x9fc3d6, roughness: 0.04, metalness: 0.1, transparent: true,
      opacity: 0.26, depthWrite: false, side: THREE.DoubleSide, clearcoat: 1
    }),
    panel: flat(0xffffff, 0.5, 0, { emissive: 0xfff2d8, emissiveIntensity: 1 }),
    screen: flat(0x0b1a2a, 0.3, 0, { emissive: 0x3d8ed0, emissiveIntensity: 1 }),
    lamp: flat(0xfff1c4, 0.4, 0, { emissive: 0xffc46b, emissiveIntensity: 0 }),
    beacon: flat(0x550000, 0.4, 0, { emissive: 0xff1a1a, emissiveIntensity: 0 }),
    leaf: leafMaterial()
  };
  return { ...M, ...overrides };
}