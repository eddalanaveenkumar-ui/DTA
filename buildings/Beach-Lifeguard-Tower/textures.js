import * as THREE from 'three';

export function rng(seed = 1) {
  return () => {
    seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Tileable value noise
const R = rng(99);
const LAT = Float32Array.from({ length: 256 * 256 }, R);
function noise(x, y, px, py) {
  const xi = Math.floor(x), yi = Math.floor(y);
  let fx = x - xi, fy = y - yi;
  fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
  const g = (i, j) => LAT[((((j % py) + py) % py) & 255) * 256 + ((((i % px) + px) % px) & 255)];
  const a = g(xi, yi), b = g(xi + 1, yi), c = g(xi, yi + 1), d = g(xi + 1, yi + 1);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}
function fbm(u, v, fu, fv, oct = 4) {
  let s = 0, a = 0.5, n = 0;
  for (let o = 0; o < oct; o++) {
    const k = 1 << o;
    s += a * noise(u * fu * k, v * fv * k, fu * k, fv * k);
    n += a; a *= 0.5;
  }
  return s / n;
}

const clamp = THREE.MathUtils.clamp;
const smooth = THREE.MathUtils.smoothstep;
const mix = (a, b, t) => a.map((x, i) => x + (b[i] - x) * t);

// fn(u,v) -> { c:[r,g,b], h, r, m }
function pbr(size, strength, fn) {
  const make = () => {
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const g = c.getContext('2d');
    return { c, g, img: g.createImageData(size, size) };
  };
  const col = make(), nrm = make(), rou = make(), met = make();
  const H = new Float32Array(size * size);
  const put = (t, i, r, g, b) => {
    const d = t.img.data;
    d[i] = r; d[i + 1] = g; d[i + 2] = b; d[i + 3] = 255;
  };
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const p = fn(x / size, y / size), k = y * size + x, i = k * 4;
    H[k] = p.h;
    put(col, i, ...p.c);
    const r = clamp(p.r, 0, 1) * 255, m = clamp(p.m || 0, 0, 1) * 255;
    put(rou, i, r, r, r);
    put(met, i, m, m, m);
  }
  const at = (x, y) => H[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const dx = (at(x - 1, y) - at(x + 1, y)) * strength;
    const dy = (at(x, y + 1) - at(x, y - 1)) * strength;
    const l = Math.hypot(dx, dy, 1);
    put(nrm, (y * size + x) * 4, (dx / l) * 127 + 128, (dy / l) * 127 + 128, (1 / l) * 127 + 128);
  }
  const tex = (t, srgb) => {
    t.g.putImageData(t.img, 0, 0);
    const x = new THREE.CanvasTexture(t.c);
    x.wrapS = x.wrapT = THREE.RepeatWrapping;
    x.anisotropy = 8;
    if (srgb) x.colorSpace = THREE.SRGBColorSpace;
    return x;
  };
  return { map: tex(col, true), normalMap: tex(nrm), roughnessMap: tex(rou), metalnessMap: tex(met) };
}

// Sun-bleached painted timber, grain runs along U
export function woodSet(paint, bare, wear, size = 1024) {
  return pbr(size, 2.2, (u, v) => {
    const warp = fbm(u, v, 3, 6) * 0.06;
    const grain = fbm(u, v + warp, 4, 128, 4);
    const rings = Math.abs(Math.sin((v + warp * 2) * Math.PI * 46 + grain * 5));
    const patch = fbm(u, v, 6, 22, 5);
    const peel = smooth(patch + (grain - 0.5) * 0.35, 1 - wear - 0.05, 1 - wear + 0.05);
    const crack = smooth(fbm(u, v + warp, 5, 200, 3), 0.73, 0.8);
    const dirt = fbm(u, v, 9, 9, 5);
    let c = mix(paint, bare, peel);
    const shade = 0.86 + grain * 0.26 - rings * 0.05 - crack * 0.35 - Math.max(0, dirt - 0.55) * 0.5;
    c = c.map(x => clamp(x * shade, 0, 255));
    return {
      c,
      h: grain * 0.6 + rings * 0.15 - crack * 1.2 - peel * 0.35,
      r: 0.68 + peel * 0.2 + crack * 0.1
    };
  });
}

export function metalSet(base, rust, amount) {
  return pbr(512, 1.2, (u, v) => {
    const n = fbm(u, v, 8, 8, 5), s = fbm(u, v, 64, 64, 2);
    const k = smooth(n + (s - 0.5) * 0.3, 1 - amount - 0.04, 1 - amount + 0.08);
    return {
      c: mix(base, rust, k).map(x => x * (0.9 + s * 0.2)),
      h: k * 0.8 + s * 0.2,
      r: 0.38 + k * 0.5,
      m: 0.85 * (1 - k)
    };
  });
}

export function grainSet(base, contrast, rough, size = 512, strength = 1.5) {
  return pbr(size, strength, (u, v) => {
    const s = fbm(u, v, 128, 128, 2), n = fbm(u, v, 6, 6, 4);
    const k = 1 + (s - 0.5) * contrast + (n - 0.5) * contrast * 0.7;
    return { c: base.map(x => clamp(x * k, 0, 255)), h: s + n * 0.5, r: rough + (s - 0.5) * 0.15 };
  });
}

export function canvasTex(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}