import * as THREE from 'three';

// ---------- Tileable value noise ----------
const hash = (x, y, s) => {
  let h = (x * 374761393 + y * 668265263 + s * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
};
const sm = t => t * t * (3 - 2 * t);
const mix = (a, b, t) => a + (b - a) * t;
const clamp = v => Math.min(1, Math.max(0, v));

// u,v in [0,1); px,py = integer lattice period (guarantees seamless tiling)
function noise(u, v, px, py, seed) {
  const x = u * px, y = v * py;
  const xi = Math.floor(x), yi = Math.floor(y);
  const fx = sm(x - xi), fy = sm(y - yi);
  const x0 = ((xi % px) + px) % px, y0 = ((yi % py) + py) % py;
  const x1 = (x0 + 1) % px, y1 = (y0 + 1) % py;
  return mix(mix(hash(x0, y0, seed), hash(x1, y0, seed), fx),
             mix(hash(x0, y1, seed), hash(x1, y1, seed), fx), fy);
}
function fbm(u, v, px, py, seed, oct = 4) {
  let sum = 0, amp = 0.5, norm = 0;
  for (let i = 0; i < oct; i++) {
    sum += amp * noise(u, v, px << i, py << i, seed + i);
    norm += amp; amp *= 0.5;
  }
  return sum / norm;
}
const lerpC = (a, b, t) => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];

// ---------- PBR baker: sample() returns {c:[r,g,b], h, r, m} ----------
function bake(size, tileMeters, strength, sample, withMetal = false) {
  const make = () => {
    const cv = document.createElement('canvas');
    cv.width = cv.height = size;
    const ctx = cv.getContext('2d');
    return { cv, ctx, img: ctx.createImageData(size, size) };
  };
  const col = make(), nor = make(), rou = make(), met = withMetal ? make() : null;
  const height = new Float32Array(size * size);

  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = y * size + x, k = i * 4;
    const s = sample(x / size, y / size);
    height[i] = s.h;
    col.img.data.set([s.c[0], s.c[1], s.c[2], 255], k);
    const r = clamp(s.r) * 255;
    rou.img.data.set([r, r, r, 255], k);
    if (met) { const m = clamp(s.m) * 255; met.img.data.set([m, m, m, 255], k); }
  }
  // Sobel-style normal map from the height field (wrapping edges)
  const H = (x, y) => height[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const dx = (H(x + 1, y) - H(x - 1, y)) * strength;
    const dy = (H(x, y + 1) - H(x, y - 1)) * strength;
    const l = Math.hypot(dx, dy, 1);
    nor.img.data.set([(-dx / l * 0.5 + 0.5) * 255, (dy / l * 0.5 + 0.5) * 255,
                      (1 / l * 0.5 + 0.5) * 255, 255], (y * size + x) * 4);
  }
  const tex = (o, srgb) => {
    o.ctx.putImageData(o.img, 0, 0);
    const t = new THREE.CanvasTexture(o.cv);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(1 / tileMeters, 1 / tileMeters); // geometry UVs are in metres
    t.anisotropy = 8;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  const out = { map: tex(col, true), normalMap: tex(nor), roughnessMap: tex(rou) };
  if (met) out.metalnessMap = tex(met);
  return out;
}

// ---------- Surface recipes ----------
function wood(size, tile, dark, light, { weather = 0, seed = 1, planks = 0, rough = 0.75 } = {}) {
  return bake(size, tile, 3.0, (u, v) => {
    const warp = fbm(u, v, 3, 6, seed) * 0.12;
    const grain = fbm(u, v + warp, 4, 96, seed + 7);
    const broad = fbm(u, v, 3, 12, seed + 13);
    const crack = Math.pow(clamp(1 - Math.abs(fbm(u, v + warp, 5, 40, seed + 21) - 0.5) * 22), 3)
                * (noise(u, v, 8, 16, seed + 3) > 0.55 ? 1 : 0);
    let c = lerpC(dark, light, clamp((grain - 0.5) * 1.8 + (broad - 0.5) * 1.2 + 0.5));
    const grey = clamp((fbm(u, v, 5, 5, seed + 31) - 0.48) * 3) * weather;
    c = lerpC(c, [128, 118, 104], grey);
    let h = grain * 0.6 + broad * 0.3 - crack * 0.9;
    let seam = 0;
    if (planks) {
      const row = Math.floor(v * planks), f = v * planks - row;
      const end = (u + hash(row, 0, seed)) % 1;
      seam = (f < 0.035 || end < 0.004) ? 1 : 0;
      const t = 0.82 + hash(row, 1, seed) * 0.32;
      c = c.map(n => n * t);
      h -= seam * 1.5;
    }
    const shade = 1 - crack * 0.55 - seam * 0.6;
    return { c: c.map(n => n * shade), h, r: rough + grey * 0.2 - grain * 0.15, m: 0 };
  });
}

function stone(size, tile, seed = 5) {
  const N = 6; // Voronoi cells per tile
  return bake(size, tile, 5.0, (u, v) => {
    const wu = u + (fbm(u, v, 8, 8, seed) - 0.5) * 0.06;
    const wv = v + (fbm(u, v, 8, 8, seed + 9) - 0.5) * 0.06;
    const gx = Math.floor(wu * N), gy = Math.floor(wv * N);
    let d1 = 9, d2 = 9, id = 0;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const cx = gx + i, cy = gy + j, mx = (cx + N) % N, my = (cy + N) % N;
      const dx = cx + hash(mx, my, seed) - wu * N, dy = cy + hash(mx, my, seed + 1) - wv * N;
      const d = Math.hypot(dx, dy);
      if (d < d1) { d2 = d1; d1 = d; id = hash(mx, my, seed + 2); }
      else if (d < d2) d2 = d;
    }
    const mortar = clamp(1 - (d2 - d1) * 9);
    const grit = fbm(u, v, 32, 32, seed + 4);
    const moss = clamp((fbm(u, v, 5, 5, seed + 6) - 0.62) * 6);
    let c = lerpC([92, 90, 86], [168, 160, 146], id);
    c = c.map(n => n * (0.75 + grit * 0.5));
    c = lerpC(c, [74, 66, 56], mortar);
    c = lerpC(c, [78, 92, 44], moss * 0.55);
    return { c, h: (1 - mortar) * (1.2 - d1 * 0.5) + grit * 0.35, r: 0.85 + mortar * 0.15, m: 0 };
  });
}

function fabric(base, stripes = false, seed = 11) {
  return bake(256, stripes ? 1.2 : 0.5, 1.5, (u, v) => {
    const weave = (Math.sin(u * Math.PI * 128) * Math.sin(v * Math.PI * 128)) * 0.5 + 0.5;
    const n = fbm(u, v, 8, 8, seed);
    let c = base;
    if (stripes) {
      const a = (u * 4) % 1 < 0.3, b = (v * 4) % 1 < 0.3;
      if (a || b) c = a && b ? [36, 44, 40] : [190, 164, 118];
    }
    return { c: c.map(k => k * (0.82 + weave * 0.18 + n * 0.15)), h: weave * 0.4, r: 0.95, m: 0 };
  });
}

function speckle(a, b, tile, freq, strength, seed) {
  return bake(512, tile, strength, (u, v) => {
    const n = fbm(u, v, freq, freq, seed), p = noise(u, v, 128, 128, seed + 8);
    return { c: lerpC(a, b, clamp((n - 0.5) * 2 + p * 0.6)), h: n + p * 0.5, r: 0.95, m: 0 };
  });
}

function iron() {
  return bake(512, 1, 2, (u, v) => {
    const n = fbm(u, v, 16, 16, 41), rust = clamp((fbm(u, v, 6, 6, 43) - 0.55) * 6);
    return { c: lerpC([48, 48, 50], [112, 64, 34], rust), h: n, r: 0.45 + rust * 0.45, m: 0.9 - rust * 0.7 };
  }, true);
}

function logEnd() {
  return bake(256, 1, 2, (u, v) => {
    const d = Math.hypot(u - 0.5, v - 0.5) + (fbm(u, v, 6, 6, 51) - 0.5) * 0.05;
    const ring = Math.sin(d * 130) * 0.5 + 0.5;
    const bark = d > 0.44;
    const split = Math.abs(Math.atan2(v - 0.5, u - 0.5) - 0.7) < 0.035 && d < 0.4;
    let c = bark ? [70, 46, 28] : lerpC([150, 100, 55], [198, 150, 94], ring);
    if (split) c = [72, 46, 28];
    return { c, h: ring * 0.3 - (split ? 1 : 0), r: 0.85, m: 0 };
  });
}

let cache = null;
export function createMaterials() {
  if (cache) return cache; // textures are baked once and shared
  const std = (maps, extra = {}) => new THREE.MeshStandardMaterial({
    ...maps, roughness: 1, metalness: maps.metalnessMap ? 1 : 0, vertexColors: true, ...extra
  });

  // Small equirect sky so glass has something to reflect
  const sky = document.createElement('canvas'); sky.width = 256; sky.height = 128;
  const g = sky.getContext('2d'), gr = g.createLinearGradient(0, 0, 0, 128);
  gr.addColorStop(0, '#6f97c4'); gr.addColorStop(0.5, '#cfdde4');
  gr.addColorStop(0.52, '#3b4a2c'); gr.addColorStop(1, '#1d2416');
  g.fillStyle = gr; g.fillRect(0, 0, 256, 128);
  const env = new THREE.CanvasTexture(sky);
  env.mapping = THREE.EquirectangularReflectionMapping;
  env.colorSpace = THREE.SRGBColorSpace;

  const logEndMaps = logEnd();
  Object.values(logEndMaps).forEach(t => t.repeat.set(1, 1));

  cache = {
    log:     std(wood(1024, 2.0, [92, 48, 22], [178, 112, 56], { weather: 0.25, seed: 2 })),
    trim:    std(wood(512, 1.5, [62, 34, 18], [128, 80, 44], { seed: 4 })),
    plank:   std(wood(1024, 2.4, [108, 66, 34], [184, 130, 78], { planks: 12, seed: 6, rough: 0.6 })),
    deck:    std(wood(1024, 2.4, [86, 60, 40], [160, 122, 84], { planks: 12, weather: 0.7, seed: 8 })),
    shake:   std(wood(512, 1.0, [72, 54, 40], [146, 116, 88], { weather: 0.85, seed: 10, rough: 0.85 })),
    chink:   std(speckle([128, 108, 82], [176, 156, 124], 1, 24, 2, 12)),
    stone:   std(stone(1024, 2.0)),
    logEnd:  std(logEndMaps),
    iron:    std(iron()),
    fabricR: std(fabric([126, 42, 34])),
    fabricG: std(fabric([64, 82, 58])),
    linen:   std(fabric([214, 204, 180])),
    rug:     std(fabric([122, 46, 36], true)),
    gravel:  std(speckle([104, 90, 70], [186, 170, 138], 2, 32, 4, 14)),
    grass:   std(speckle([46, 62, 26], [112, 122, 52], 6, 16, 3, 16)),
    needle:  std(speckle([22, 44, 24], [68, 98, 46], 1, 24, 4, 18), { side: THREE.DoubleSide }),
    glass: new THREE.MeshPhysicalMaterial({
      color: 0xa9c6c9, transparent: true, opacity: 0.22, roughness: 0.04, metalness: 0,
      envMap: env, envMapIntensity: 1.4, side: THREE.DoubleSide, depthWrite: false, vertexColors: true
    }),
    bulb: new THREE.MeshStandardMaterial({ color: 0xffe2b0, emissive: 0xffa646, emissiveIntensity: 2, vertexColors: true }),
    fire: new THREE.MeshBasicMaterial({ color: 0xff8a22, transparent: true, opacity: 0.85,
      blending: THREE.AdditiveBlending, depthWrite: false, vertexColors: true })
  };
  return cache;
}