import * as THREE from 'three';

// Deterministic RNG so every load looks identical
function rng(seed) {
  return () => {
    seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const canvas = (s) => Object.assign(document.createElement('canvas'), { width: s, height: s });
const grey = (v) => `rgb(${v | 0},${v | 0},${v | 0})`;
const rgb = (c, k = 0) => `rgb(${c[0] + k | 0},${c[1] + k | 0},${c[2] + k | 0})`;

// Height canvas -> tangent-space normal map (wraps, so it stays tileable)
function normalFromHeight(src, strength) {
  const s = src.width;
  const h = src.getContext('2d').getImageData(0, 0, s, s).data;
  const out = canvas(s), ctx = out.getContext('2d'), img = ctx.createImageData(s, s);
  const at = (x, y) => h[(((y + s) % s) * s + ((x + s) % s)) * 4] / 255;
  for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
    const nx = -(at(x + 1, y) - at(x - 1, y)) * strength;
    const ny = -(at(x, y - 1) - at(x, y + 1)) * strength;
    const l = Math.hypot(nx, ny, 1), i = (y * s + x) * 4;
    img.data[i] = (nx / l * 0.5 + 0.5) * 255;
    img.data[i + 1] = (ny / l * 0.5 + 0.5) * 255;
    img.data[i + 2] = (1 / l * 0.5 + 0.5) * 255;
    img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return out;
}

// UVs in this project are in METRES, so repeat = 1 / tile size
function tex(cv, tile, color = false) {
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(1 / tile, 1 / tile);
  t.anisotropy = 8;
  if (color) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function pbr(size, tile, seed, strength, draw, params = {}) {
  const cv = [canvas(size), canvas(size), canvas(size), canvas(size)];
  const [c, h, r, m] = cv.map((x) => x.getContext('2d', { willReadFrequently: true }));
  m.fillStyle = grey(0); m.fillRect(0, 0, size, size);
  draw(c, h, r, rng(seed), size, m);
  const mat = new THREE.MeshStandardMaterial({
    map: tex(cv[0], tile, true),
    normalMap: tex(normalFromHeight(cv[1], strength), tile),
    roughnessMap: tex(cv[2], tile),
    roughness: 1,
    ...params,
  });
  if (params.metalness) mat.metalnessMap = tex(cv[3], tile);
  return mat;
}

function fill(ctx, style, s) { ctx.fillStyle = style; ctx.fillRect(0, 0, s, s); }

function speckle(ctx, R, s, n, alpha, max = 2.5) {
  for (let i = 0; i < n; i++) {
    ctx.fillStyle = R() > 0.5 ? `rgba(255,255,255,${alpha})` : `rgba(0,0,0,${alpha})`;
    const d = 1 + R() * max;
    ctx.fillRect(R() * s, R() * s, d, d);
  }
}

// Staggered courses: cedar wall shingles and asphalt roof shingles
function shingles(base, rows, minW, maxW, jitter) {
  return (c, h, r, R, s) => {
    fill(c, rgb(base), s); fill(h, grey(80), s); fill(r, grey(220), s);
    const rh = s / rows;
    for (let row = 0; row < rows; row++) {
      const y = row * rh, off = R() * s;
      let x = 0;
      while (x < s) {
        let w = minW + R() * (maxW - minW);
        if (s - x - w < minW) w = s - x;
        const k = (R() - 0.5) * jitter, warm = (R() - 0.5) * 8;
        for (const px of [(x + off) % s, ((x + off) % s) - s]) {
          c.fillStyle = rgb([base[0] + warm, base[1], base[2] - warm], k);
          c.fillRect(px + 1, y, w - 2, rh);
          // grain streaks
          c.fillStyle = 'rgba(40,35,30,0.12)';
          for (let g = 3; g < w - 3; g += 5) c.fillRect(px + g, y + (g % 7), 1, rh - (g % 11));
          // shadow line under the butt edge
          c.fillStyle = 'rgba(0,0,0,0.4)';
          c.fillRect(px, y + rh - 3, w, 3);
          const grad = h.createLinearGradient(0, y, 0, y + rh);
          grad.addColorStop(0, grey(80)); grad.addColorStop(1, grey(200));
          h.fillStyle = grad; h.fillRect(px + 1, y, w - 2, rh - 1);
        }
        x += w;
      }
    }
    speckle(c, R, s, s * 18, 0.07);
    speckle(h, R, s, s * 8, 0.08);
  };
}

function planks(base, count, jitter, rough) {
  return (c, h, r, R, s) => {
    fill(c, rgb(base), s); fill(h, grey(160), s); fill(r, grey(rough), s);
    const ph = s / count;
    for (let i = 0; i < count; i++) {
      const y = i * ph, cut = R() * s;
      c.fillStyle = rgb(base, (R() - 0.5) * jitter); c.fillRect(0, y, s, ph);
      for (let g = 0; g < 45; g++) {
        c.fillStyle = `rgba(60,40,20,${0.05 + R() * 0.12})`;
        c.fillRect(R() * s, y + R() * ph, 30 + R() * 200, 1);
      }
      c.fillStyle = h.fillStyle = 'rgb(45,35,28)';
      for (const ctx of [c, h]) { ctx.fillRect(0, y, s, 2); ctx.fillRect(cut, y, 3, ph); }
      c.fillStyle = 'rgba(40,40,40,0.7)';
      for (const dx of [-12, 14]) for (const dy of [0.25, 0.75]) c.fillRect((cut + dx + s) % s, y + ph * dy, 3, 3);
    }
    speckle(c, R, s, s * 10, 0.06);
    speckle(r, R, s, s * 3, 0.15, 8);
  };
}

function noisy(base, rough, amount, metal = 0) {
  return (c, h, r, R, s, m) => {
    fill(c, rgb(base), s); fill(h, grey(128), s); fill(r, grey(rough), s); fill(m, grey(metal), s);
    speckle(c, R, s, s * 20, amount);
    speckle(h, R, s, s * 12, amount * 2);
    speckle(r, R, s, s * 4, 0.15, 10);
  };
}

function stones(c, h, r, R, s) {
  fill(c, '#77736b', s); fill(h, grey(40), s); fill(r, grey(235), s);
  const rh = s / 8;
  for (let row = 0; row < 8; row++) {
    let x = 0;
    while (x < s) {
      let w = rh * (1 + R() * 1.3);
      if (s - x - w < rh) w = s - x;
      const k = (R() - 0.5) * 60;
      c.fillStyle = rgb([140, 134, 124], k);
      h.fillStyle = grey(170 + k);
      for (const ctx of [c, h]) { ctx.beginPath(); ctx.roundRect(x + 4, row * rh + 4, w - 8, rh - 8, 14); ctx.fill(); }
      x += w;
    }
  }
  speckle(c, R, s, s * 20, 0.12, 4); speckle(h, R, s, s * 10, 0.15, 5);
}

export function createMaterials() {
  const std = (p) => new THREE.MeshStandardMaterial(p);
  return {
    siding:    pbr(1024, 2.4, 11, 3.0, shingles([158, 162, 158], 14, 40, 90, 34)),
    roof:      pbr(1024, 3.0, 23, 2.5, shingles([72, 76, 83], 18, 60, 110, 22)),
    deck:      pbr(1024, 2.4, 37, 2.0, planks([160, 130, 98], 16, 36, 215)),
    hardwood:  pbr(1024, 2.0, 41, 1.0, planks([142, 94, 56], 18, 34, 110)),
    darkwood:  pbr(512, 1.2, 43, 0.8, planks([96, 58, 34], 8, 18, 100)),
    plaster:   pbr(512, 2.0, 5, 0.5, noisy([232, 228, 216], 235, 0.025)),
    trim:      pbr(512, 1.5, 7, 0.4, noisy([240, 240, 234], 140, 0.02)),
    metal:     pbr(512, 1.0, 13, 0.5, noisy([165, 170, 172], 110, 0.07, 220), { metalness: 1 }),
    stone:     pbr(1024, 1.6, 17, 3.0, stones),
    rope:      pbr(256, 0.3, 19, 2.0, noisy([190, 165, 120], 240, 0.2)),
    fabric:    pbr(512, 0.8, 29, 1.2, noisy([42, 63, 98], 245, 0.1)),
    linen:     pbr(512, 0.8, 31, 1.0, noisy([214, 206, 188], 245, 0.07)),
    brass:     std({ color: 0xc49a48, metalness: 0.9, roughness: 0.28 }),
    black:     std({ color: 0x17191c, roughness: 0.55 }),
    red:       std({ color: 0xb3231d, roughness: 0.45 }),
    green:     std({ color: 0x2f6b3c, roughness: 0.8 }),
    navy:      std({ color: 0x152a4a, roughness: 0.4 }),
    gelcoat:   new THREE.MeshPhysicalMaterial({ color: 0xf4f5f2, roughness: 0.18, clearcoat: 1 }),
    smoked:    std({ color: 0x14222e, roughness: 0.08, metalness: 0.6 }),
    glass:     new THREE.MeshPhysicalMaterial({ color: 0xaecbd6, transparent: true, opacity: 0.22,
                 roughness: 0.03, metalness: 0.1, depthWrite: false, side: THREE.DoubleSide }),
    lampGlow:  std({ color: 0xfff1d0, emissive: 0xffc36b, emissiveIntensity: 0.2 }),
    panelGlow: std({ color: 0xffffff, emissive: 0xfff2dc, emissiveIntensity: 1 }),
    fire:      std({ color: 0x331100, emissive: 0xff6a18, emissiveIntensity: 2 }),
    beacon:    std({ color: 0x440000, emissive: 0xff2010, emissiveIntensity: 1 }),
  };
}

export function canvasMaterial(w, h, draw, params = {}) {
  const cv = Object.assign(document.createElement('canvas'), { width: w, height: h });
  draw(cv.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return new THREE.MeshStandardMaterial({ map: t, roughness: 0.7, side: THREE.DoubleSide, ...params });
}