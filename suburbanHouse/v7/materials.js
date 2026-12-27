import * as THREE from 'three';

/* ---------- tileable value noise ---------- */
const hash = (x, y) => {
  let h = (x * 374761393 + y * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
};
const vnoise = (u, v, fx, fy) => {
  const x = u * fx, y = v * fy, xi = Math.floor(x), yi = Math.floor(y);
  const tx = x - xi, ty = y - yi;
  const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
  const h = (i, j) => hash(((i % fx) + fx) % fx, ((j % fy) + fy) % fy);
  const a = h(xi, yi), b = h(xi + 1, yi), c = h(xi, yi + 1), d = h(xi + 1, yi + 1);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
};
const fbm = (u, v, fx, fy) =>
  vnoise(u, v, fx, fy) * 0.55 + vnoise(u, v, fx * 2, fy * 2) * 0.3 + vnoise(u, v, fx * 4, fy * 4) * 0.15;

const hex = (c) => [(c >> 16) & 255, (c >> 8) & 255, c & 255];

/**
 * Builds map / normalMap / roughnessMap / metalnessMap from one per-pixel function.
 * fn(u, v) -> [r, g, b, height 0..1, roughness 0..1, metalness 0..1]
 * sizeM = [metres covered horizontally, vertically]; geometry UVs are in metres.
 */
function pbr(res, sizeM, fn, bump = 2, extra = {}) {
  const make = () => {
    const c = document.createElement('canvas');
    c.width = c.height = res;
    const ctx = c.getContext('2d');
    return { c, ctx, img: ctx.createImageData(res, res) };
  };
  const col = make(), nrm = make(), rgh = make(), met = make();
  const height = new Float32Array(res * res);

  for (let y = 0; y < res; y++) {
    for (let x = 0; x < res; x++) {
      const [r, g, b, h, ro, me] = fn(x / res, 1 - y / res);
      const i = (y * res + x) * 4;
      col.img.data.set([r, g, b, 255], i);
      rgh.img.data.set([ro * 255, ro * 255, ro * 255, 255], i);
      met.img.data.set([me * 255, me * 255, me * 255, 255], i);
      height[y * res + x] = h;
    }
  }
  const H = (x, y) => height[((y + res) % res) * res + ((x + res) % res)];
  for (let y = 0; y < res; y++) {
    for (let x = 0; x < res; x++) {
      const nx = -(H(x + 1, y) - H(x - 1, y)) * bump;
      const ny = -(H(x, y - 1) - H(x, y + 1)) * bump;
      const l = Math.hypot(nx, ny, 1);
      nrm.img.data.set(
        [(nx / l) * 127 + 128, (ny / l) * 127 + 128, (1 / l) * 127 + 128, 255],
        (y * res + x) * 4
      );
    }
  }
  const tex = ({ c, ctx, img }, srgb) => {
    ctx.putImageData(img, 0, 0);
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(1 / sizeM[0], 1 / sizeM[1]);
    t.anisotropy = 8;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  return new THREE.MeshStandardMaterial({
    map: tex(col, true), normalMap: tex(nrm), roughnessMap: tex(rgh), metalnessMap: tex(met),
    roughness: 1, metalness: 1, ...extra,
  });
}

/* Horizontal boards with shadow gaps and staggered butt joints */
function boards({ rows, base, vary, grain, rough, gap = 0.06, lap = false }) {
  return (u, v) => {
    const row = Math.floor(v * rows), f = v * rows - row;
    const uu = (u + hash(row, 7)) % 1;
    const seg = Math.floor(uu * 2), jf = uu * 2 - seg;
    const tone = 1 + (hash(row, seg + 11) - 0.5) * vary;
    const g = (fbm(u, v + hash(row, seg) * 0.37, 6, rows * 14) - 0.5) * grain;
    const weather = (fbm(u, v, 5, 5) - 0.5) * 0.14;
    const isGap = f < gap || jf < 0.003;
    const k = isGap ? 0.35 : tone + g + weather;
    const c = hex(base);
    const h = isGap ? 0 : lap ? 1 - f * 0.7 + g * 0.1 : 0.8 + g * 0.3;
    return [c[0] * k, c[1] * k, c[2] * k, h, rough + g * 0.2, 0];
  };
}

/* Mottled surface: concrete, drywall, fabric, grass, asphalt */
function mottled(base, amp, rough, freq = 8, speck = 0.1, joint = 0) {
  return (u, v) => {
    const n = fbm(u, v, freq, freq) - 0.5;
    const s = fbm(u, v, 128, 128) - 0.5;
    const j = joint && (u < joint || v < joint);
    const k = (1 + n * amp + s * speck) * (j ? 0.55 : 1);
    const c = hex(base);
    return [c[0] * k, c[1] * k, c[2] * k, j ? 0 : 0.5 + s * 0.5 + n * 0.2, rough, 0];
  };
}

export function createMaterials(overrides = {}) {
  const std = (color, roughness = 0.6, metalness = 0, extra = {}) =>
    new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });

  const m = {
    cedar: pbr(1024, [2.4, 1.8], boards({ rows: 12, base: 0xa4673a, vary: 0.42, grain: 0.34, rough: 0.62 }), 3),
    siding: pbr(1024, [3.6, 1.8], boards({ rows: 10, base: 0x55585b, vary: 0.06, grain: 0.07, rough: 0.72, lap: true }), 3),
    charcoal: pbr(512, [2, 2], mottled(0x34373a, 0.1, 0.65, 6, 0.05), 1),
    roof: pbr(512, [1.2, 2.4], (u, v) => {
      const seam = Math.abs((u * 3) % 1 - 0.5) > 0.47;
      const k = 1 + (fbm(u, v, 6, 6) - 0.5) * 0.18;
      return [43 * k, 46 * k, 50 * k, seam ? 1 : 0.2, 0.42, 0.65];
    }, 4),
    concrete: pbr(512, [2, 2], mottled(0xaaa8a2, 0.22, 0.88, 6, 0.18, 0.006), 1.5),
    paver: pbr(512, [1.2, 0.6], mottled(0xb4b1aa, 0.18, 0.85, 5, 0.16, 0.015), 2),
    asphalt: pbr(512, [3, 3], mottled(0x3d3e40, 0.2, 0.95, 10, 0.45), 2),
    grass: pbr(512, [2.5, 2.5], mottled(0x52702f, 0.55, 0.95, 12, 0.8), 3),
    drywall: pbr(512, [2, 2], mottled(0xe8e4dc, 0.04, 0.92, 8, 0.03), 0.6),
    oak: pbr(1024, [2.4, 2.4], boards({ rows: 16, base: 0xb58a5c, vary: 0.25, grain: 0.22, rough: 0.45, gap: 0.025 }), 1),
    tile: pbr(512, [0.6, 0.6], mottled(0xc9c6c0, 0.1, 0.3, 4, 0.05, 0.012), 2),
    fabric: pbr(512, [0.8, 0.8], mottled(0x7d8289, 0.12, 0.96, 16, 0.3), 2),
    rug: pbr(512, [1, 1], mottled(0xc8bfae, 0.22, 1, 20, 0.45), 3),
    fence: pbr(512, [1.8, 1.8], boards({ rows: 12, base: 0x8a6244, vary: 0.35, grain: 0.3, rough: 0.82 }), 3),

    frame: std(0x141517, 0.38, 0.6),
    trim: std(0x222427, 0.5, 0.3),
    white: std(0xf1f0ec, 0.45),
    counter: std(0xe5e3df, 0.18, 0.05),
    steel: std(0xb9bdc1, 0.28, 0.9),
    black: std(0x0b0b0c, 0.55, 0.1),
    rubber: std(0x1b1b1c, 0.9),
    leaf: std(0x3f6128, 0.85, 0, { flatShading: true }),
    leaf2: std(0x66803a, 0.85, 0, { flatShading: true }),
    plume: std(0xb7a269, 0.9),
    bark: std(0x4c3a2b, 0.95),
    mulch: std(0x3a2a20, 1),
    red: std(0xb4231c, 0.35, 0.3),
    orange: std(0xe8621a, 0.55),
    blue: std(0x25557f, 0.5),
    green: std(0x2f5a3a, 0.55),
    cardboard: std(0xa57e52, 0.95),
    linen: std(0xf0ede6, 0.95),
    glass: new THREE.MeshPhysicalMaterial({
      color: 0x8fb0c0, roughness: 0.04, metalness: 0.1, transparent: true, opacity: 0.3,
      clearcoat: 1, envMapIntensity: 1.8, side: THREE.DoubleSide, depthWrite: false,
    }),
    lamp: std(0xfff2d8, 0.5, 0, { emissive: 0xffd59a, emissiveIntensity: 1 }),
    screen: std(0x05070a, 0.15, 0.2, { emissive: 0x2d6ea8, emissiveIntensity: 0.6 }),
  };
  return Object.assign(m, overrides);
}