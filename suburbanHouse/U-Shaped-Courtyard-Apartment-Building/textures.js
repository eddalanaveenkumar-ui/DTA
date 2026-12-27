import * as THREE from 'three';

function rng(seed) {                      // deterministic mulberry32
  return () => {
    seed |= 0; seed = seed + 0x6D2B79F5 | 0;
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

const grey = v => `rgb(${v},${v},${v})`;

function makeCanvas(s) {
  const c = document.createElement('canvas');
  c.width = c.height = s;
  return [c, c.getContext('2d', { willReadFrequently: true })];
}

function toTexture(canvas, srgb = false) {
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Sobel height -> tangent-space normal map (tileable). */
function normalFromHeight(hctx, s, strength) {
  const src = hctx.getImageData(0, 0, s, s).data;
  const [c, ctx] = makeCanvas(s);
  const out = ctx.createImageData(s, s);
  const h = (x, y) => src[(((y + s) % s) * s + ((x + s) % s)) * 4] / 255;
  for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
    const dx = (h(x - 1, y) - h(x + 1, y)) * strength;
    const dy = (h(x, y + 1) - h(x, y - 1)) * -strength;
    const len = Math.hypot(dx, dy, 1), i = (y * s + x) * 4;
    out.data[i]     = (dx / len * 0.5 + 0.5) * 255;
    out.data[i + 1] = (-dy / len * 0.5 + 0.5) * 255;
    out.data[i + 2] = (1 / len * 0.5 + 0.5) * 255;
    out.data[i + 3] = 255;
  }
  ctx.putImageData(out, 0, 0);
  return c;
}

function addNoise(ctx, s, amount, r) {
  const img = ctx.getImageData(0, 0, s, s), d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (r() - 0.5) * amount;
    d[i] += n; d[i + 1] += n; d[i + 2] += n;
  }
  ctx.putImageData(img, 0, 0);
}

/** Soft weathering blotches, wrapped so the tile stays seamless. */
function grime(ctx, s, r, count, alpha) {
  for (let i = 0; i < count; i++) {
    const x = r() * s, y = r() * s, rad = s * (0.03 + r() * 0.14);
    for (const ox of [-s, 0, s]) for (const oy of [-s, 0, s]) {
      const g = ctx.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, rad);
      g.addColorStop(0, `rgba(35,28,22,${alpha})`);
      g.addColorStop(1, 'rgba(35,28,22,0)');
      ctx.fillStyle = g;
      ctx.fillRect(x + ox - rad, y + oy - rad, rad * 2, rad * 2);
    }
  }
}

function pbrSet({ size = 512, seed = 1, base, rough = 200, metal = 0, noise = 18, strength = 2, dirt = 0.05, paint }) {
  const r = rng(seed);
  const [cc, c] = makeCanvas(size), [hc, h] = makeCanvas(size);
  const [rc, ro] = makeCanvas(size), [mc, m] = makeCanvas(size);
  const fill = (ctx, style) => { ctx.fillStyle = style; ctx.fillRect(0, 0, size, size); };
  fill(c, base); fill(h, grey(128)); fill(ro, grey(rough)); fill(m, grey(metal));
  paint?.({ c, h, ro, s: size, r });
  grime(c, size, r, 26, dirt);
  addNoise(c, size, noise, r);
  addNoise(h, size, noise * 0.8, r);
  addNoise(ro, size, noise, r);
  return {
    map: toTexture(cc, true),
    normalMap: toTexture(normalFromHeight(h, size, strength)),
    roughnessMap: toTexture(rc),
    metalnessMap: toTexture(mc)
  };
}

/* Rectangular units with recessed joints: brick, stone, pavers, tiles, planks. */
function courses({ cols, rows, joint, jointColor, colors, stagger = 0.5, jitter = 0 }) {
  return ({ c, h, ro, s, r }) => {
    c.fillStyle = jointColor; c.fillRect(0, 0, s, s);
    h.fillStyle = grey(55);   h.fillRect(0, 0, s, s);
    ro.fillStyle = grey(235); ro.fillRect(0, 0, s, s);
    const w = s / cols, ht = s / rows;
    for (let y = 0; y < rows; y++) {
      const off = (y % 2) * w * stagger + r() * w * jitter;
      for (let x = -1; x <= cols; x++) {
        const px = x * w + off, py = y * ht;
        // colour keyed to wrapped column so the seam matches
        const col = colors[(((x + cols) % cols) * 7 + y * 13 + ((x + cols) % cols) * y) % colors.length];
        c.fillStyle = col;
        c.fillRect(px + joint, py + joint, w - joint * 2, ht - joint * 2);
        h.fillStyle = grey(165 + (r() * 30 | 0));
        h.fillRect(px + joint, py + joint, w - joint * 2, ht - joint * 2);
        ro.fillStyle = grey(175 + (r() * 45 | 0));
        ro.fillRect(px + joint, py + joint, w - joint * 2, ht - joint * 2);
      }
    }
  };
}

function leafTexture(seed, hues) {
  const r = rng(seed), [c, ctx] = makeCanvas(256);
  for (let i = 0; i < 260; i++) {
    const a = r() * Math.PI * 2, d = Math.sqrt(r()) * 112;
    ctx.save();
    ctx.translate(128 + Math.cos(a) * d, 128 + Math.sin(a) * d);
    ctx.rotate(r() * 6.3);
    ctx.fillStyle = hues[r() * hues.length | 0];
    ctx.beginPath(); ctx.ellipse(0, 0, 14, 6, 0, 0, 7); ctx.fill();
    ctx.restore();
  }
  return toTexture(c, true);
}

export function createMaterials(overrides = {}) {
  const std = (set, tile, extra = {}) => {
    const m = new THREE.MeshStandardMaterial({ ...set, roughness: 1, metalness: 1, ...extra });
    m.userData.tile = tile;
    return m;
  };
  const flat = (color, roughness = 0.6, metalness = 0, extra = {}) =>
    new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });
  const glow = (color, emissive, i) => flat(color, 0.4, 0, { emissive, emissiveIntensity: i });

  const brickSet = (seed, colors) => pbrSet({
    size: 1024, seed, base: '#8d7a6d', strength: 3, dirt: 0.07,
    paint: courses({ cols: 8, rows: 24, joint: 3, jointColor: '#a89a8c', colors })
  });

  const M = {
    brick: std(brickSet(3, ['#9a543d', '#8b4634', '#a75f45', '#7f4232', '#985843', '#b06a4e']), 2),
    brickDark: std(brickSet(9, ['#6e4034', '#5f372e', '#794a3c', '#66382c', '#553129']), 2),
    panel: std(pbrSet({ size: 1024, seed: 5, base: '#d8d1c3', noise: 9, dirt: 0.035,
      paint: courses({ cols: 2, rows: 3, joint: 3, jointColor: '#a9a294', stagger: 0,
        colors: ['#dcd5c7', '#d6cfc1', '#e0dacd'] }) }), 2.4),
    charcoal: std(pbrSet({ seed: 6, base: '#4a4c4f', rough: 160, noise: 8,
      paint: courses({ cols: 3, rows: 4, joint: 2, jointColor: '#2e3033', stagger: 0,
        colors: ['#4b4d50', '#46484b', '#515356'] }) }), 2),
    stone: std(pbrSet({ seed: 7, base: '#bdb5a6', noise: 30,
      paint: courses({ cols: 3, rows: 5, joint: 3, jointColor: '#8f887c',
        colors: ['#c3bbac', '#b7af9f', '#cac3b5', '#b2aa9b'] }) }), 2),
    concrete: std(pbrSet({ seed: 8, base: '#a6a39d', noise: 26, dirt: 0.08 }), 3),
    plaster: std(pbrSet({ seed: 10, base: '#e9e5dc', noise: 7, strength: 0.8, dirt: 0.01, rough: 225 }), 3),
    wood: std(pbrSet({ seed: 11, base: '#8a6440', noise: 14, strength: 1.2,
      paint: courses({ cols: 2, rows: 12, joint: 1, jointColor: '#4d3624', jitter: 0.9,
        colors: ['#9a7049', '#8c653f', '#a57b52', '#80593a', '#946c46'] }) }), 2),
    carpet: std(pbrSet({ seed: 12, base: '#59616c', noise: 40, rough: 250, strength: 1 }), 1.5),
    tile: std(pbrSet({ seed: 13, base: '#cfd0cc', noise: 8, rough: 90,
      paint: courses({ cols: 4, rows: 4, joint: 2, jointColor: '#85867f', stagger: 0,
        colors: ['#d5d6d1', '#cbccc7', '#dadbd6'] }) }), 1.2),
    pavers: std(pbrSet({ seed: 14, base: '#b3ab9c', noise: 24,
      paint: courses({ cols: 4, rows: 8, joint: 3, jointColor: '#817a6e',
        colors: ['#bdb4a4', '#aea697', '#c5beb0', '#a49c8e'] }) }), 2),
    asphalt: std(pbrSet({ seed: 15, base: '#3d3f42', noise: 46, rough: 230, dirt: 0.1 }), 4),
    roof: std(pbrSet({ seed: 16, base: '#85837e', noise: 55, rough: 240, dirt: 0.1 }), 3),
    steel: std(pbrSet({ seed: 17, base: '#b4b8bb', noise: 12, rough: 100, metal: 230, strength: 0.5 }), 1),
    metalDark: std(pbrSet({ seed: 18, base: '#2b2e31', noise: 8, rough: 120, metal: 170, strength: 0.5 }), 1),

    glass: flat(0x9fbccb, 0.05, 0.85, { transparent: true, opacity: 0.3, depthWrite: false, envMapIntensity: 1.6 }),
    soil: flat(0x3c2c1f, 1), bark: flat(0x57432f, 0.95),
    fabric: flat(0x8d8a83, 0.95), fabricBlue: flat(0x3d5a78, 0.95), linen: flat(0xece9e2, 0.9),
    woodDark: flat(0x4a321f, 0.55), white: flat(0xe8e8e4, 0.35, 0.1),
    red: flat(0xb3261e, 0.4, 0.2), orange: flat(0xee6a12, 0.6), yellow: flat(0xe4b51c, 0.5),
    green: flat(0x2f5a3c, 0.55, 0.3), blue: flat(0x244c7a, 0.3, 0.55), silver: flat(0xaeb4ba, 0.28, 0.8),
    rubber: flat(0x151515, 0.9), cardboard: flat(0xa77d4f, 0.9),
    lamp: glow(0xfff3dc, 0xffd9a0, 0.6), lampExt: glow(0xffe7bd, 0xffb45c, 0.1),
    screen: glow(0x0d1824, 0x3f8fd0, 0.7), beacon: glow(0x5a0b0b, 0xff1a1a, 0.2)
  };

  const leaf = (seed, hues) => {
    const m = flat(0xffffff, 0.85, 0, { map: leafTexture(seed, hues), alphaTest: 0.5, side: THREE.DoubleSide });
    m.userData.keepUV = true;
    return m;
  };
  M.leaf = leaf(21, ['#3f6b2c', '#547f35', '#2f5524', '#6a9140']);
  M.leafRed = leaf(22, ['#96402a', '#b45a2e', '#7d3024', '#c47a38']);

  return Object.assign(M, overrides);
}