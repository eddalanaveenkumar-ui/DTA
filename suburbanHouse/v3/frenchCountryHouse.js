import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/* =====================================================================
   PROCEDURAL PBR TEXTURES
   ===================================================================== */
function mulberry32(a) {
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const gray = v => `rgb(${v | 0},${v | 0},${v | 0})`;
const hsl = (h, s, l) => `hsl(${h},${s}%,${l}%)`;

// painter(colorCtx, heightCtx, roughCtx, size, rand)
function makeSet(painter, { size = 1024, tile = 2, strength = 2, grain = 14, seed = 1 } = {}) {
  const mk = () => { const c = document.createElement('canvas'); c.width = c.height = size; return c; };
  const cc = mk(), hc = mk(), rc = mk(), nc = mk();
  const c = cc.getContext('2d', { willReadFrequently: true });
  const h = hc.getContext('2d', { willReadFrequently: true });
  const r = rc.getContext('2d');
  const rand = mulberry32(seed);
  painter(c, h, r, size, rand);

  // fine grain on colour and height
  const ci = c.getImageData(0, 0, size, size), hi = h.getImageData(0, 0, size, size);
  for (let i = 0; i < ci.data.length; i += 4) {
    const n = (rand() - 0.5) * grain;
    for (let k = 0; k < 3; k++) { ci.data[i + k] += n; hi.data[i + k] += n * 0.8; }
  }
  c.putImageData(ci, 0, 0); h.putImageData(hi, 0, 0);

  // Sobel-style normal map from height (wraps, so it tiles)
  const n = nc.getContext('2d'), ni = n.createImageData(size, size);
  const H = (x, y) => hi.data[(((y + size) % size) * size + ((x + size) % size)) * 4] / 255;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const dx = (H(x - 1, y) - H(x + 1, y)) * strength;
    const dy = (H(x, y + 1) - H(x, y - 1)) * strength;
    const l = Math.hypot(dx, dy, 1), i = (y * size + x) * 4;
    ni.data[i] = (dx / l * 0.5 + 0.5) * 255;
    ni.data[i + 1] = (dy / l * 0.5 + 0.5) * 255;
    ni.data[i + 2] = (1 / l * 0.5 + 0.5) * 255;
    ni.data[i + 3] = 255;
  }
  n.putImageData(ni, 0, 0);

  const tex = (canvas, srgb) => {
    const t = new THREE.CanvasTexture(canvas);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(1 / tile, 1 / tile);
    t.anisotropy = 8;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  return { map: tex(cc, true), normalMap: tex(nc), roughnessMap: tex(rc) };
}

const fill = (ctx, style, S) => { ctx.fillStyle = style; ctx.fillRect(0, 0, S, S); };

function blotches(c, S, rand, count, rad, color) {
  for (let i = 0; i < count; i++) {
    const x = rand() * S, y = rand() * S, r = rad * (0.3 + rand());
    for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) {
      const g = c.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r);
      g.addColorStop(0, color); g.addColorStop(1, 'rgba(0,0,0,0)');
      c.fillStyle = g; c.fillRect(x + ox - r, y + oy - r, r * 2, r * 2);
    }
  }
}

const paintStucco = (base) => (c, h, r, S, rand) => {
  fill(c, base, S); fill(h, gray(128), S); fill(r, gray(232), S);
  blotches(c, S, rand, 90, 110, 'rgba(150,125,90,0.07)');
  blotches(c, S, rand, 60, 90, 'rgba(255,250,235,0.09)');
  for (let i = 0; i < 9000; i++) {
    h.fillStyle = gray(100 + rand() * 80);
    h.beginPath(); h.arc(rand() * S, rand() * S, 1 + rand() * 3.5, 0, 7); h.fill();
  }
};

const paintStone = (c, h, r, S, rand) => {
  fill(c, '#b9ad98', S); fill(h, gray(60), S); fill(r, gray(240), S); // mortar
  let y = 0;
  while (y < S) {
    let rh = 55 + rand() * 75;
    if (S - y - rh < 55) rh = S - y;
    let x = rand() * 80; const end = x + S;
    while (x < end) {
      let w = 75 + rand() * 150;
      if (end - x - w < 75) w = end - x;
      const j = () => (rand() - 0.5) * 14;
      const p = [[x + 7 + j(), y + 7 + j()], [x + w / 2, y + 6 + j()], [x + w - 7 + j(), y + 7 + j()],
        [x + w - 6 + j(), y + rh / 2], [x + w - 7 + j(), y + rh - 7 + j()], [x + w / 2, y + rh - 6 + j()],
        [x + 7 + j(), y + rh - 7 + j()], [x + 6 + j(), y + rh / 2]];
      const color = hsl(28 + rand() * 16, 14 + rand() * 18, 46 + rand() * 24);
      const height = 150 + rand() * 75;
      for (const off of [0, -S]) {
        const path = ctx => { ctx.beginPath(); p.forEach(([px, py], i) => ctx[i ? 'lineTo' : 'moveTo'](px + off, py)); ctx.closePath(); };
        c.fillStyle = color; path(c); c.fill();
        h.fillStyle = gray(height); path(h); h.fill();
        h.strokeStyle = gray(height - 45); h.lineWidth = 7; h.stroke();
      }
      x += w;
    }
    y += rh;
  }
  blotches(c, S, rand, 500, 28, 'rgba(80,60,40,0.16)');
  blotches(c, S, rand, 350, 20, 'rgba(255,245,225,0.18)');
  blotches(h, S, rand, 900, 22, 'rgba(0,0,0,0.25)');
};

const paintShingle = (c, h, r, S, rand) => {
  fill(c, '#3b342f', S); fill(r, gray(215), S);
  const rows = 14, rh = S / rows;
  for (let j = 0; j < rows; j++) {
    let x = rand() * 60; const end = x + S;
    while (x < end) {
      let w = 36 + rand() * 52;
      if (end - x - w < 36) w = end - x;
      const col = hsl(18 + rand() * 18, 7 + rand() * 9, 19 + rand() * 13);
      for (const off of [0, -S]) {
        c.fillStyle = col; c.fillRect(x + off, j * rh, w - 3, rh);
        const g = h.createLinearGradient(0, j * rh, 0, (j + 1) * rh);
        g.addColorStop(0, gray(70)); g.addColorStop(1, gray(200));
        h.fillStyle = g; h.fillRect(x + off, j * rh, w - 3, rh);
        h.fillStyle = gray(40); h.fillRect(x + off + w - 3, j * rh, 3, rh);
      }
      x += w;
    }
    c.fillStyle = 'rgba(0,0,0,0.45)'; c.fillRect(0, j * rh, S, 6);
  }
  blotches(c, S, rand, 40, 100, 'rgba(120,110,90,0.12)');
};

const paintPlanks = (hue, sat, light, count, rough) => (c, h, r, S, rand) => {
  const w = S / count;
  fill(r, gray(rough), S);
  for (let i = 0; i < count; i++) {
    const l = light + (rand() - 0.5) * 10;
    c.fillStyle = hsl(hue, sat, l); c.fillRect(i * w, 0, w, S);
    h.fillStyle = gray(170); h.fillRect(i * w, 0, w, S);
    for (let k = 0; k < 38; k++) {
      const x = i * w + rand() * w, amp = rand() * 5, ph = rand() * 7;
      c.strokeStyle = hsl(hue, sat, l + (rand() - 0.65) * 18); c.lineWidth = 0.6 + rand() * 2;
      c.beginPath();
      for (let y = 0; y <= S; y += 32) c[y ? 'lineTo' : 'moveTo'](x + Math.sin(y / S * Math.PI * 4 + ph) * amp, y);
      c.stroke();
    }
    c.fillStyle = 'rgba(20,10,5,0.6)'; c.fillRect(i * w, 0, 3, S);
    h.fillStyle = gray(40); h.fillRect(i * w, 0, 4, S);
  }
};

const paintTiles = (base, grout, n, rough) => (c, h, r, S, rand) => {
  fill(c, base, S); fill(h, gray(170), S); fill(r, gray(rough), S);
  blotches(c, S, rand, 120, 80, 'rgba(120,100,75,0.10)');
  const w = S / n;
  for (let i = 0; i < n; i++) {
    c.fillStyle = grout; c.fillRect(i * w, 0, 5, S); c.fillRect(0, i * w, S, 5);
    h.fillStyle = gray(60); h.fillRect(i * w, 0, 5, S); h.fillRect(0, i * w, S, 5);
  }
};

const paintNoise = (base, a, b, rough) => (c, h, r, S, rand) => {
  fill(c, base, S); fill(h, gray(128), S); fill(r, gray(rough), S);
  for (let i = 0; i < 16000; i++) {
    c.fillStyle = rand() > 0.5 ? a : b;
    const x = rand() * S, y = rand() * S;
    c.fillRect(x, y, 2, 2 + rand() * 6);
    h.fillStyle = gray(70 + rand() * 130); h.fillRect(x, y, 3, 3);
  }
  blotches(c, S, rand, 60, 80, 'rgba(0,0,0,0.10)');
};

const paintMetal = (c, h, r, S, rand) => {
  fill(c, '#4a423a', S); fill(h, gray(128), S); fill(r, gray(105), S);
  blotches(c, S, rand, 80, 90, 'rgba(120,95,70,0.14)');
  blotches(r, S, rand, 80, 70, 'rgba(230,230,230,0.25)');
  blotches(h, S, rand, 30, 130, 'rgba(255,255,255,0.12)');
};

function leafTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const x = c.getContext('2d'), rand = mulberry32(9);
  for (let i = 0; i < 38; i++) {
    x.fillStyle = hsl(80 + rand() * 30, 30 + rand() * 25, 45 + rand() * 35);
    x.save(); x.translate(20 + rand() * 88, 20 + rand() * 88); x.rotate(rand() * 7);
    x.beginPath(); x.ellipse(0, 0, 14, 7, 0, 0, 7); x.fill(); x.restore();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

function createMaterials() {
  const std = (set, o = {}) => new THREE.MeshStandardMaterial({ ...set, roughness: 1, metalness: 0, ...o });
  const flat = (color, roughness = 0.6, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness });
  const glow = (color, e) => new THREE.MeshStandardMaterial({ color, emissive: e, emissiveIntensity: 1, roughness: 0.4 });
  const metalSet = makeSet(paintMetal, { size: 512, tile: 2, strength: 1, grain: 6 });
  return {
    stucco: std(makeSet(paintStucco('#e4d8c0'), { tile: 2.4, strength: 1.6, seed: 2 })),
    plaster: std(makeSet(paintStucco('#eee8dc'), { size: 512, tile: 2.5, strength: 0.5, grain: 5, seed: 3 })),
    stone: std(makeSet(paintStone, { tile: 1.9, strength: 4, grain: 22, seed: 4 })),
    trimStone: std(makeSet(paintStucco('#d3c7ae'), { size: 512, tile: 1, strength: 2.5, grain: 20, seed: 5 })),
    shingle: std(makeSet(paintShingle, { tile: 2.6, strength: 3.5, seed: 6 }), { side: THREE.DoubleSide }),
    metalRoof: std(metalSet, { metalness: 1, metalnessMap: metalSet.roughnessMap.clone(), side: THREE.DoubleSide }),
    wood: std(makeSet(paintPlanks(27, 38, 33, 10, 150), { tile: 1.4, seed: 7 })),
    floor: std(makeSet(paintPlanks(30, 36, 40, 12, 105), { tile: 1.8, strength: 1, seed: 8 })),
    tile: std(makeSet(paintTiles('#d8cfbf', '#a79c8b', 4, 90), { size: 512, tile: 1.8 })),
    concrete: std(makeSet(paintNoise('#aaa59b', '#b9b4aa', '#96918a', 225), { size: 512, tile: 2.5 })),
    asphalt: std(makeSet(paintNoise('#48484a', '#5a5a5c', '#333335', 235), { size: 512, tile: 3 })),
    grass: std(makeSet(paintNoise('#566b30', '#718a3c', '#3f5224', 245), { size: 512, tile: 3 })),
    soffit: flat(0xcdbfa4, 0.85),
    trim: flat(0xd9ccb0, 0.7),
    bronze: flat(0x2e2a26, 0.42, 0.65),
    black: flat(0x141414, 0.45, 0.4),
    steel: flat(0xb8bcc0, 0.28, 0.9),
    ceramic: flat(0xf4f3ee, 0.15),
    cabinet: flat(0xe7e0d0, 0.45),
    counter: flat(0x55504a, 0.18),
    linen: flat(0xd9d0bf, 0.95),
    sofa: flat(0x8d8473, 0.95),
    navy: flat(0x39465a, 0.9),
    rug: flat(0x8a4f3e, 1),
    red: flat(0xb3261e, 0.35, 0.2),
    orange: flat(0xe2661a, 0.6),
    green: flat(0x34493a, 0.6, 0.2),
    terracotta: flat(0xa4603f, 0.85),
    bark: flat(0x52402f, 1),
    mirror: flat(0xdfe6e8, 0.03, 1),
    glass: new THREE.MeshPhysicalMaterial({
      color: 0xb7cbd0, roughness: 0.03, metalness: 0, transparent: true, opacity: 0.24,
      clearcoat: 1, envMapIntensity: 2, side: THREE.DoubleSide, depthWrite: false
    }),
    bulb: glow(0xfff1d0, 0xffb45a),
    lantern: glow(0xffe2a8, 0xff9a33),
    ember: glow(0xff8a30, 0xff4a0a),
    screen: glow(0x20344a, 0x3a7ac0)
  };
}

/* =====================================================================
   BUILDING FACTORY
   Front faces +Z. Origin = centre of the main footprint at ground level.
   ===================================================================== */
export function createBuilding(scene, materials = {}, options = {}) {
  const { position = new THREE.Vector3(), rotationY = 0, site = true } = options;
  const M = { ...createMaterials(), ...materials };

  const root = new THREE.Group(); root.name = 'FrenchCountryHouse';
  const exteriorLights = new THREE.Group(); exteriorLights.name = 'exteriorLights';
  const interiorLights = new THREE.Group(); interiorLights.name = 'interiorLights';
  const propGroup = new THREE.Group(); propGroup.name = 'props';
  const walkGroup = new THREE.Group(); walkGroup.name = 'walkables';
  root.add(exteriorLights, interiorLights, propGroup, walkGroup);

  const buckets = new Map(), localBoxes = [], colliders = [], doors = [], walkables = [], pickables = [];
  const rand = mulberry32(42);
  const V = (x, y, z) => new THREE.Vector3(x, y, z);

  /* ---------- geometry helpers ---------- */
  // World-metre UVs so every surface has the same texel density
  function planarUV(g) {
    const p = g.attributes.position, n = g.attributes.normal, uv = new Float32Array(p.count * 2);
    for (let i = 0; i < p.count; i++) {
      const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
      let u = p.getX(i), v = p.getY(i);
      if (ax >= ay && ax >= az) u = p.getZ(i);
      else if (ay >= az) v = p.getZ(i);
      uv[i * 2] = u; uv[i * 2 + 1] = v;
    }
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    return g;
  }
  // queue static geometry (merged by material at the end)
  function add(geo, mat, keepUV = false) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    if (!keepUV) planarUV(g);
    g.clearGroups();
    if (!buckets.has(mat)) buckets.set(mat, []);
    buckets.get(mat).push(g);
  }
  function geoBox(w, h, d, bevel = 0) {
    const r = Math.min(bevel, w * 0.45, h * 0.45, d * 0.45);
    return r > 0.004 ? new RoundedBoxGeometry(w, h, d, 2, r) : new THREE.BoxGeometry(w, h, d);
  }
  function collide(x0, x1, y0, y1, z0, z1) {
    localBoxes.push(new THREE.Box3(V(x0, y0, z0), V(x1, y1, z1)));
  }
  function box(mat, x0, x1, y0, y1, z0, z1, { bevel = 0, solid = false } = {}) {
    const g = geoBox(x1 - x0, y1 - y0, z1 - z0, bevel);
    g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    add(g, mat);
    if (solid) collide(x0, x1, y0, y1, z0, z1);
  }
  function cyl(mat, x, y, z, r1, r2, h, seg = 16) { // y = base
    const g = new THREE.CylinderGeometry(r1, r2, h, seg); g.translate(x, y + h / 2, z); add(g, mat);
  }
  function beam(mat, a, b, w, h) {
    const len = a.distanceTo(b), g = new THREE.BoxGeometry(w, h, len);
    const q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(a, b, V(0, 1, 0)));
    g.applyQuaternion(q);
    g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
    add(g, mat);
  }
  const invisible = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  function addWalk(geo) {
    const m = new THREE.Mesh(geo, invisible);
    m.visible = false; m.userData.walkable = true;
    walkGroup.add(m); walkables.push(m);
  }
  function walk(x0, x1, y, z0, z1) {
    const g = new THREE.BoxGeometry(x1 - x0, 0.02, z1 - z0);
    g.translate((x0 + x1) / 2, y - 0.01, (z0 + z1) / 2);
    addWalk(g);
  }

  /* ---------- arches ---------- */
  function arcPts(a, b, head, r, t0, t1, n = 16) {
    const mid = (a + b) / 2, hw = (b - a) / 2, pts = [];
    for (let i = 0; i <= n; i++) {
      const t = t0 + (t1 - t0) * i / n;
      pts.push(new THREE.Vector2(mid + hw * Math.cos(t), head - r + r * Math.sin(t)));
    }
    return pts;
  }
  function openingShape(a, b, sill, head, r) {
    const s = new THREE.Shape();
    s.moveTo(a, sill); s.lineTo(b, sill);
    if (r > 0) arcPts(a, b, head, r, 0, Math.PI).forEach(p => s.lineTo(p.x, p.y));
    else { s.lineTo(b, head); s.lineTo(a, head); }
    s.lineTo(a, sill);
    return s;
  }
  const archTop = (u, a, b, head, r) => {
    const k = (u - (a + b) / 2) / ((b - a) / 2);
    return head - r + r * Math.sqrt(Math.max(0, 1 - k * k));
  };

  /* ---------- wall system ----------
     axis 'x': runs along X at z=at.  axis 'z': runs along Z at x=at.
     front = material on the + side, back = material on the - side.
     out = +1 / -1 exterior direction (0 = interior partition).        */
  function makeFrame(axis, at) {
    const bx = (mat, u0, u1, v0, v1, d0, d1, o) => axis === 'x'
      ? box(mat, u0, u1, v0, v1, at + d0, at + d1, o)
      : box(mat, at + d0, at + d1, v0, v1, u0, u1, o);
    const pt = (u, v, d) => axis === 'x' ? V(u, v, at + d) : V(at + d, v, u);
    const shape = (mat, s, d0, d1) => {
      const g = new THREE.ExtrudeGeometry(s, { depth: d1 - d0, bevelEnabled: false, curveSegments: 16 });
      if (axis === 'x') g.translate(0, 0, at + d0);
      else { g.rotateY(-Math.PI / 2); g.translate(at + d1, 0, 0); }
      add(g, mat);
    };
    const solid = (u0, u1, v0, v1, d0, d1) => axis === 'x'
      ? collide(u0, u1, v0, v1, at + d0, at + d1)
      : collide(at + d0, at + d1, v0, v1, u0, u1);
    return { axis, at, bx, pt, shape, solid };
  }

  function wall({ axis, at, from, to, y0, y1, front, back, out = 0, t = out ? 0.3 : 0.16, openings = [] }) {
    const F = makeFrame(axis, at), h = t / 2;
    const outer = out > 0 ? front : back;
    const seg = (u0, u1, v0, v1) => {
      if (u1 - u0 < 0.01 || v1 - v0 < 0.01) return;
      F.bx(back, u0, u1, v0, v1, -h, 0);
      F.bx(front, u0, u1, v0, v1, 0, h);
      F.solid(u0, u1, v0, v1, -h, h);
      if (out && v0 === 0 && v1 > 0.4) // projecting stone water table
        F.bx(M.trimStone, u0, u1, 0, 0.36, out > 0 ? h : -h - 0.06, out > 0 ? h + 0.06 : -h, { bevel: 0.015 });
    };
    let cur = from;
    for (const o of [...openings].sort((p, q) => p.a - q.a)) {
      const r = o.arch || 0;
      seg(cur, o.a, y0, y1);
      seg(o.a, o.b, y0, o.sill);
      seg(o.a, o.b, o.head, y1);
      cur = o.b;
      if (r) { // fill the corners above the arch
        const mid = (o.a + o.b) / 2;
        const left = new THREE.Shape([new THREE.Vector2(o.a, o.head), ...arcPts(o.a, o.b, o.head, r, Math.PI / 2, Math.PI)]);
        const right = new THREE.Shape([new THREE.Vector2(o.b, o.head), ...arcPts(o.a, o.b, o.head, r, 0, Math.PI / 2)]);
        for (const s of [left, right]) { F.shape(back, s, -h, 0); F.shape(front, s, 0, h); }
        void mid;
      }
      if (o.type === 'window') windowUnit(F, o, h, out, outer);
      if (o.type === 'door') doorUnit(F, o, h);
      if (o.type === 'garage') garageUnit(F, o);
      if (o.type) casing(F, o, h, out);
    }
    seg(cur, to, y0, y1);
  }

  // stone surrounds outside, painted casing inside
  function casing(F, o, h, out) {
    const r = o.arch || 0;
    const faces = out ? [[out, M.trimStone, 0.16, 0.08], [-out, M.trim, 0.09, 0.025]]
      : [[1, M.trim, 0.09, 0.025], [-1, M.trim, 0.09, 0.025]];
    for (const [s, mat, w, p] of faces) {
      const d0 = s > 0 ? h : -h - p, d1 = d0 + p;
      F.bx(mat, o.a - w, o.a, o.sill, o.head - r, d0, d1, { bevel: 0.012 });
      F.bx(mat, o.b, o.b + w, o.sill, o.head - r, d0, d1, { bevel: 0.012 });
      if (r) { // individual voussoirs
        const pts = arcPts(o.a - w / 2, o.b + w / 2, o.head + w / 2, r + w / 2, 0, Math.PI, 13);
        for (let i = 0; i < 13; i++) {
          const a = F.pt(pts[i].x, pts[i].y, (d0 + d1) / 2), b = F.pt(pts[i + 1].x, pts[i + 1].y, (d0 + d1) / 2);
          const dir = b.clone().sub(a).multiplyScalar(0.04);
          const g = geoBox(a.distanceTo(b) * 0.94, w, p + (i === 6 ? 0.035 : 0), 0.012);
          const xA = b.clone().sub(a).normalize();
          const zA = F.axis === 'x' ? V(0, 0, 1) : V(1, 0, 0);
          const yA = zA.clone().cross(xA);
          g.applyMatrix4(new THREE.Matrix4().makeBasis(xA, yA, xA.clone().cross(yA)));
          const c = a.add(b).multiplyScalar(0.5); void dir;
          g.translate(c.x, c.y, c.z); add(g, mat);
        }
      } else F.bx(mat, o.a - w - 0.05, o.b + w + 0.05, o.head, o.head + w, d0, d1, { bevel: 0.015 });
    }
  }

  function windowUnit(F, o, h, out, outer) {
    const { a, b, sill, head } = o, r = o.arch || 0, f = 0.065;
    const d = out * (h - 0.17); // recessed from the outer face
    const bar = (u0, u1, v0, v1, th = 0.035) => F.bx(M.bronze, u0, u1, v0, v1, d - th, d + th, { bevel: 0.006 });
    bar(a, a + f, sill, head - r); bar(b - f, b, sill, head - r); bar(a, b, sill, sill + f);
    if (r) {
      const curve = new THREE.CatmullRomCurve3(arcPts(a + f / 2, b - f / 2, head - f / 2, r, 0, Math.PI, 20).map(p => F.pt(p.x, p.y, d)));
      add(new THREE.TubeGeometry(curve, 32, f / 2, 6), M.bronze);
    } else bar(a, b, head - f, head);
    const mid = (a + b) / 2;
    bar(mid - 0.035, mid + 0.035, sill, head - 0.03, 0.028);           // meeting stile
    for (const u of [(a + mid) / 2, (mid + b) / 2]) bar(u - 0.012, u + 0.012, sill, archTop(u, a, b, head, r) - 0.02, 0.018);
    const rows = Math.max(2, Math.round((head - sill) / 0.45));
    for (let i = 1; i < rows; i++) {
      const v = sill + (head - r - sill) * i / (rows - (r ? 1 : 0));
      if (v <= head - r + 0.001) bar(a, b, v - 0.012, v + 0.012, 0.018);
    }
    F.shape(M.glass, openingShape(a, b, sill, head, r), d - 0.004, d + 0.004);
    // projecting sill (outside) and stool (inside)
    F.bx(M.trimStone, a - 0.2, b + 0.2, sill - 0.11, sill + 0.015, out > 0 ? h - 0.08 : -h - 0.13, out > 0 ? h + 0.13 : -h + 0.08, { bevel: 0.02 });
    F.bx(M.trim, a - 0.1, b + 0.1, sill - 0.04, sill + 0.02, out > 0 ? -h - 0.08 : h - 0.04, out > 0 ? -h + 0.04 : h + 0.08, { bevel: 0.008 });
    F.solid(a, b, sill, head, -h, h);
    void outer;
  }

  /* ---------- interactive doors ---------- */
  function part(parent, geo, mat) {
    const m = new THREE.Mesh(geo.index ? geo.toNonIndexed() : geo, mat);
    planarUV(m.geometry);
    m.castShadow = mat !== M.glass; m.receiveShadow = true;
    parent.add(m); return m;
  }
  function pbox(parent, mat, x0, x1, y0, y1, z0, z1, bevel = 0.008) {
    const g = geoBox(x1 - x0, y1 - y0, z1 - z0, bevel);
    g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    return part(parent, g, mat);
  }
  function registerDoor(pivot, apply) {
    const d = { pivot, apply, t: 0, target: 0, box: new THREE.Box3() };
    pivot.userData.interactive = 'door';
    pivot.userData.isOpen = false;
    pivot.userData.toggle = () => { d.target = d.target ? 0 : 1; pivot.userData.isOpen = !!d.target; };
    doors.push(d);
  }

  function doorUnit(F, o, h) {
    const { a, b, sill, head, style = 'interior', swing = 1 } = o;
    const r = o.arch || 0, w = b - a - 0.03, H = head - sill - 0.02;
    const holder = new THREE.Group();
    holder.position.copy(F.pt(a + 0.015, sill + 0.01, 0));
    holder.rotation.y = F.axis === 'x' ? 0 : -Math.PI / 2;
    const pivot = new THREE.Group(); holder.add(pivot); root.add(holder);

    if (style === 'french') {
      pbox(pivot, M.bronze, 0, 0.12, 0, H, -0.03, 0.03);
      pbox(pivot, M.bronze, w - 0.12, w, 0, H, -0.03, 0.03);
      pbox(pivot, M.bronze, 0.12, w - 0.12, 0, 0.25, -0.03, 0.03);
      pbox(pivot, M.bronze, 0.12, w - 0.12, H - 0.12, H, -0.03, 0.03);
      pbox(pivot, M.bronze, w / 2 - 0.012, w / 2 + 0.012, 0.25, H - 0.12, -0.02, 0.02);
      for (let i = 1; i < 4; i++) pbox(pivot, M.bronze, 0.12, w - 0.12, 0.25 + i * (H - 0.37) / 4, 0.27 + i * (H - 0.37) / 4, -0.02, 0.02);
      pbox(pivot, M.glass, 0.12, w - 0.12, 0.25, H - 0.12, -0.004, 0.004, 0);
    } else {
      const mat = style === 'front' ? M.wood : M.cabinet;
      const g = new THREE.ExtrudeGeometry(openingShape(0, w, 0, H, r), { depth: 0.06, bevelEnabled: false });
      g.translate(0, 0, -0.03); part(pivot, g, mat);
      for (const z of [-0.042, 0.03]) { // raised panels
        const py = [[0.18, 0.85], [1.02, H - r - 0.12]];
        for (const [y0, y1] of py) for (const [x0, x1] of [[0.12, w / 2 - 0.05], [w / 2 + 0.05, w - 0.12]])
          pbox(pivot, mat, x0, x1, y0, y1, z, z + 0.012, 0.005);
      }
      if (style === 'front') for (const y of [0.35, H - r - 0.3]) for (const z of [-0.05, 0.035])
        pbox(pivot, M.black, 0, w * 0.62, y, y + 0.05, z, z + 0.015); // iron straps
    }
    for (const s of [-1, 1]) { // lever handles
      pbox(pivot, M.black, w - 0.13, w - 0.07, 0.92, 1.14, s * 0.045 - 0.008, s * 0.045 + 0.008);
      pbox(pivot, M.black, w - 0.24, w - 0.08, 1.02, 1.05, s * 0.085 - 0.012, s * 0.085 + 0.012);
    }
    registerDoor(pivot, t => { pivot.rotation.y = swing * t * 1.65; });
  }

  function garageUnit(F, o) {
    const { a, b, sill, head } = o, r = o.arch || 0, w = b - a - 0.04, H = head - sill - 0.02;
    const pivot = new THREE.Group();
    pivot.position.copy(F.pt(a + 0.02, head - 0.01, -0.02)); root.add(pivot);
    const g = new THREE.ExtrudeGeometry(openingShape(0, w, -H, 0, r), { depth: 0.07, bevelEnabled: false });
    g.translate(0, 0, -0.035); part(pivot, g, M.wood);
    const z0 = 0.035, z1 = 0.065, low = -H, spring = -r - 0.55;
    for (const x of [0, w / 2 - 0.09, w / 2 + 0.01, w - 0.08]) pbox(pivot, M.wood, x, x + 0.08, low, -r, z0, z1);
    for (const y of [low, low + 0.85, spring]) pbox(pivot, M.wood, 0, w, y, y + 0.1, z0, z1 + 0.004);
    for (const [x0, x1] of [[0.08, w / 2 - 0.09], [w / 2 + 0.09, w - 0.08]]) {
      for (const [p, q] of [[x0, x1], [x1, x0]]) { // cross braces
        const dx = q - p, dy = 0.75, m = pbox(pivot, M.wood, -Math.hypot(dx, dy) / 2, Math.hypot(dx, dy) / 2, -0.04, 0.04, -0.012, 0.012);
        m.position.set((p + q) / 2, low + 0.475, 0.048); m.rotation.z = Math.atan(dy / dx);
      }
      for (let i = 0; i < 4; i++) { // top lites
        const u = x0 + 0.08 + i * (x1 - x0 - 0.16) / 4, uw = (x1 - x0 - 0.16) / 4 - 0.06;
        pbox(pivot, M.bronze, u, u + uw, spring + 0.14, spring + 0.48, 0.03, 0.045);
        pbox(pivot, M.glass, u + 0.03, u + uw - 0.03, spring + 0.17, spring + 0.45, 0.046, 0.05, 0);
      }
    }
    for (const x of [0.15, w - 0.75, w / 2 - 0.65, w / 2 + 0.15]) pbox(pivot, M.black, x, x + 0.5, low + 1.2, low + 1.26, z1, z1 + 0.02);
    for (const x of [w / 2 - 0.2, w / 2 + 0.14]) pbox(pivot, M.black, x, x + 0.06, low + 0.95, low + 1.15, z1, z1 + 0.04);
    registerDoor(pivot, t => { pivot.rotation.x = t * Math.PI / 2; });
  }

  /* =====================================================================
     SHELL
     ===================================================================== */
  const P = M.plaster, S = M.stucco, K = M.stone;
  const win = (a, b, sill, head, arch = 0) => ({ type: 'window', a, b, sill, head, arch });
  const door = (a, b, sill, head, extra = {}) => ({ type: 'door', a, b, sill, head, ...extra });

  // ---- ground storey ----
  wall({ axis: 'x', at: 5, from: -8.15, to: -2.2, y0: 0, y1: 3.5, front: S, back: P, out: 1,
    openings: [win(-7, -5.3, 1.0, 2.8), door(-4.2, -3.05, 0.3, 2.8, { style: 'french' })] });
  wall({ axis: 'x', at: 5.6, from: -2.35, to: 1.6, y0: 0, y1: 3.5, front: K, back: P, out: 1,
    openings: [door(-0.95, 0.35, 0.3, 2.95, { style: 'front', arch: 0.45 })] });
  wall({ axis: 'x', at: 6.4, from: 1.45, to: 8.15, y0: 0, y1: 3.5, front: S, back: P, out: 1,
    openings: [{ type: 'garage', a: 2.25, b: 7.35, sill: 0.1, head: 2.95, arch: 0.35 }] });
  wall({ axis: 'x', at: -5, from: -8.15, to: 8.15, y0: 0, y1: 3.5, front: P, back: S, out: -1,
    openings: [win(-6.6, -4.4, 1.0, 2.6), door(2.7, 3.75, 0.3, 2.6, { style: 'french', swing: -1 }), win(5.2, 6.8, 1.35, 2.6)] });
  wall({ axis: 'z', at: -8, from: -5, to: 5, y0: 0, y1: 3.5, front: P, back: S, out: -1,
    openings: [win(-3.4, -2.2, 1.0, 2.6), win(1.4, 2.6, 1.0, 2.6)] });
  wall({ axis: 'z', at: 8, from: -5, to: 6.4, y0: 0, y1: 3.5, front: S, back: P, out: 1,
    openings: [win(-3.2, -1.8, 1.35, 2.6)] });
  // jogs and partitions
  wall({ axis: 'z', at: -2.2, from: 4.85, to: 5.6, y0: 0, y1: 3.5, front: P, back: K, out: -1 });
  wall({ axis: 'z', at: 1.6, from: 5.6, to: 6.4, y0: 0, y1: 3.5, front: P, back: S, out: -1 });
  wall({ axis: 'z', at: -2.2, from: -4.85, to: 4.85, y0: 0.3, y1: 3.2, front: P, back: P,
    openings: [{ type: 'open', a: 0.6, b: 3.2, sill: 0.3, head: 2.85, arch: 0.3 }] });
  wall({ axis: 'z', at: 1.6, from: -4.85, to: 5.45, y0: 0, y1: 3.2, front: P, back: P,
    openings: [door(-3.7, -2.65, 0.3, 2.55, { swing: 1 }), door(3.4, 4.45, 0.3, 2.55, { swing: 1 })] });
  wall({ axis: 'x', at: 0, from: 1.68, to: 7.85, y0: 0, y1: 3.2, front: P, back: P });

  // ---- upper storey ----
  wall({ axis: 'x', at: 5, from: -8.15, to: -2.2, y0: 3.5, y1: 6.4, front: S, back: P, out: 1,
    openings: [win(-6.9, -5.6, 4.35, 6.05, 0.22), win(-4.5, -3.2, 4.35, 6.05, 0.22)] });
  wall({ axis: 'x', at: 5.6, from: -2.35, to: 1.6, y0: 3.5, y1: 6.4, front: K, back: P, out: 1,
    openings: [win(-1.05, 0.45, 4.2, 6.2, 0.6)] });
  wall({ axis: 'x', at: 6.4, from: 1.45, to: 8.15, y0: 3.5, y1: 6.4, front: S, back: P, out: 1,
    openings: [win(3.05, 4.4, 4.2, 6.0, 0.28), win(5.2, 6.55, 4.2, 6.0, 0.28)] });
  wall({ axis: 'x', at: -5, from: -8.15, to: 8.15, y0: 3.5, y1: 6.4, front: P, back: S, out: -1,
    openings: [win(-6, -4.6, 4.4, 5.9), win(-0.9, 0.5, 4.4, 5.9), win(4.6, 5.6, 4.9, 5.9)] });
  wall({ axis: 'z', at: -8, from: -5, to: 5, y0: 3.5, y1: 6.4, front: P, back: S, out: -1,
    openings: [win(-3.4, -2.2, 4.4, 5.9), win(1.4, 2.6, 4.4, 5.9)] });
  wall({ axis: 'z', at: 8, from: -5, to: 6.4, y0: 3.5, y1: 6.4, front: S, back: P, out: 1,
    openings: [win(-3, -1.9, 4.6, 5.8), win(2, 3.4, 4.4, 5.9)] });
  wall({ axis: 'z', at: -2.2, from: 4.85, to: 5.6, y0: 3.5, y1: 6.4, front: P, back: K, out: -1 });
  wall({ axis: 'z', at: 1.6, from: 5.6, to: 6.4, y0: 3.5, y1: 6.4, front: P, back: S, out: -1 });
  wall({ axis: 'z', at: -2.2, from: -4.85, to: 4.85, y0: 3.5, y1: 6.3, front: P, back: P,
    openings: [door(3.3, 4.35, 3.5, 5.75, { swing: -1 })] });
  wall({ axis: 'z', at: 1.6, from: -4.85, to: 5.45, y0: 3.5, y1: 6.3, front: P, back: P,
    openings: [door(-3.7, -2.65, 3.5, 5.75), door(3.4, 4.45, 3.5, 5.75)] });
  wall({ axis: 'x', at: 0, from: 1.68, to: 7.85, y0: 3.5, y1: 6.3, front: P, back: P });

  // ---- floors, slab, ceiling ----
  box(M.floor, -7.85, 1.6, 0, 0.3, -4.85, 4.85); walk(-7.85, 1.6, 0.3, -4.85, 4.85);
  box(M.floor, -2.12, 1.52, 0, 0.3, 4.85, 5.75); walk(-2.12, 1.52, 0.3, 4.85, 5.75);
  box(M.tile, 1.6, 7.85, 0, 0.3, -4.85, 0); walk(1.6, 7.85, 0.3, -4.85, 0);
  box(M.concrete, 1.68, 7.85, 0, 0.1, 0, 6.55); walk(1.68, 7.85, 0.1, 0, 6.55);
  const slab = (x0, x1, z0, z1) => {
    box(M.plaster, x0, x1, 3.2, 3.35, z0, z1);
    box(M.floor, x0, x1, 3.35, 3.5, z0, z1);
    walk(x0, x1, 3.5, z0, z1);
  };
  slab(-7.85, 0.3, -4.85, 4.85); slab(0.3, 1.6, -4.85, -1.6); slab(0.3, 1.6, 2.8, 4.85);
  slab(1.6, 7.85, -4.85, 4.85); slab(-2.2, 1.6, 4.85, 5.45); slab(1.6, 7.85, 4.85, 6.25);
  box(P, -7.85, 7.85, 6.3, 6.45, -4.85, 4.85);
  box(P, -2.2, 7.85, 6.3, 6.45, 4.85, 5.45);
  box(P, 1.6, 7.85, 6.3, 6.45, 5.45, 6.25);
  for (let x = -7; x < -2.5; x += 1.4) box(M.wood, x, x + 0.18, 3.02, 3.2, -4.85, 4.85, { bevel: 0.015 }); // ceiling beams

  // ---- staircase ----
  const N = 16, rise = 3.2 / N, run = 4.4 / N;
  for (let i = 0; i < N; i++) {
    const top = 0.3 + rise * (i + 1), z1 = 2.8 - run * i, z0 = z1 - run;
    box(M.cabinet, 0.36, 1.52, 0.3, top - 0.05, z0, z1);
    box(M.floor, 0.32, 1.52, top - 0.05, top, z0, z1 + 0.035, { bevel: 0.012 });
    cyl(M.black, 0.36, top, z0 + run / 2, 0.014, 0.014, 0.92, 8);
    collide(0.3, 0.39, 0.3, top + 0.95, z0, z1);
  }
  beam(M.wood, V(0.36, 1.4, 2.8), V(0.36, 4.6, -1.6), 0.08, 0.07);
  box(M.wood, 0.29, 0.43, 0.3, 1.55, 2.79, 2.93, { bevel: 0.02 });
  collide(0.36, 1.52, 0.3, 3.1, -1.66, -1.6);
  { // smooth invisible ramp for the raycaster
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(
      [0.34, 0.3, 2.95, 1.52, 0.3, 2.95, 1.52, 3.5, -1.6, 0.34, 0.3, 2.95, 1.52, 3.5, -1.6, 0.34, 3.5, -1.6], 3));
    g.computeVertexNormals(); addWalk(g);
  }
  // upper guard rail
  beam(M.wood, V(0.28, 4.5, -1.6), V(0.28, 4.5, 2.86), 0.08, 0.07);
  beam(M.wood, V(0.28, 4.5, 2.86), V(1.52, 4.5, 2.86), 0.08, 0.07);
  for (let z = -1.5; z <= 2.86; z += 0.16) cyl(M.black, 0.28, 3.5, z, 0.012, 0.012, 1, 6);
  for (let x = 0.4; x < 1.5; x += 0.16) cyl(M.black, x, 3.5, 2.86, 0.012, 0.012, 1, 6);
  collide(0.24, 0.32, 3.5, 4.55, -1.6, 2.9); collide(0.24, 1.52, 3.5, 4.55, 2.82, 2.9);

  /* =====================================================================
     ROOF
     ===================================================================== */
  function slope(pts, mat = M.shingle, soffit = true) {
    let p = pts.map(a => V(...a));
    const nrm = () => p[1].clone().sub(p[0]).cross(p[2].clone().sub(p[0])).normalize();
    if (nrm().y < 0) p.reverse();
    const n = nrm(), u = V(0, 1, 0).cross(n).normalize(), v = n.clone().cross(u);
    const make = (list, off, material) => {
      const pos = [], uv = [];
      for (let i = 1; i < list.length - 1; i++) for (const q of [list[0], list[i], list[i + 1]]) {
        pos.push(q.x, q.y + off, q.z); uv.push(q.dot(u), q.dot(v));
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.computeVertexNormals(); add(g, material, true);
    };
    make(p, 0, mat);
    if (soffit) make([...p].reverse(), -0.09, M.soffit);
  }
  const E = 6.42;
  // main hip
  slope([[-8.45, E, 5.45], [8.45, E, 5.45], [3, 10.2, 0], [-3, 10.2, 0]]);
  slope([[8.45, E, -5.45], [-8.45, E, -5.45], [-3, 10.2, 0], [3, 10.2, 0]]);
  slope([[-8.45, E, -5.45], [-8.45, E, 5.45], [-3, 10.2, 0]]);
  slope([[8.45, E, 5.45], [8.45, E, -5.45], [3, 10.2, 0]]);
  const fascia = (a, b) => { beam(M.trim, V(a[0], a[1] - 0.09, a[2]), V(b[0], b[1] - 0.09, b[2]), 0.07, 0.18); };
  const gutter = (a, b) => beam(M.bronze, V(a[0], a[1] - 0.04, a[2]), V(b[0], b[1] - 0.04, b[2]), 0.13, 0.1);
  for (const [a, b] of [
    [[-8.45, E, 5.45], [-2.5, E, 5.45]], [[8.45, E, -5.45], [-8.45, E, -5.45]],
    [[-8.45, E, -5.45], [-8.45, E, 5.45]], [[8.45, E, 5.45], [8.45, E, -5.45]]
  ]) { fascia(a, b); gutter(a, b); }
  const ridge = (a, b) => beam(M.bronze, V(...a), V(...b), 0.16, 0.09);
  ridge([-3, 10.22, 0], [3, 10.22, 0]);
  for (const [cx, cz, rx] of [[-8.45, 5.45, -3], [-8.45, -5.45, -3], [8.45, 5.45, 3], [8.45, -5.45, 3]]) ridge([cx, E + 0.03, cz], [rx, 10.22, 0]);

  // front cross gables
  function gable({ cx, half, ridgeY, zFront, zBack, wallHalf, wallZ, mat }) {
    const zf = zFront, L = cx - half, R = cx + half;
    slope([[L, E, zf], [cx, ridgeY, zf], [cx, ridgeY, zBack], [L, E, zBack]]);
    slope([[cx, ridgeY, zf], [R, E, zf], [R, E, zBack], [cx, ridgeY, zBack]]);
    slope([[L, E, zBack], [R, E, zBack], [cx, ridgeY, zBack]], M.shingle, false);
    for (const x of [L, R]) {
      beam(M.trim, V(x, E - 0.1, zf), V(cx, ridgeY - 0.1, zf), 0.09, 0.2);
      beam(M.bronze, V(x, E + 0.02, zf + 0.02), V(cx, ridgeY + 0.02, zf + 0.02), 0.13, 0.05);
      gutter([x, E, zf], [x, E, 5.4]);
    }
    ridge([cx, ridgeY + 0.02, zf], [cx, ridgeY + 0.02, zBack]);
    const peak = E + wallHalf * (ridgeY - E) / half - 0.02;
    const s = new THREE.Shape();
    s.moveTo(cx - wallHalf, 6.4); s.lineTo(cx + wallHalf, 6.4); s.lineTo(cx, peak); s.lineTo(cx - wallHalf, 6.4);
    const g = new THREE.ExtrudeGeometry(s, { depth: 0.3, bevelEnabled: false });
    g.translate(0, 0, wallZ - 0.15); add(g, mat);
    // louvred gable vent
    box(M.trimStone, cx - 0.28, cx + 0.28, peak - 1.45, peak - 0.75, wallZ + 0.13, wallZ + 0.2, { bevel: 0.02 });
    for (let i = 0; i < 6; i++) box(M.bronze, cx - 0.21, cx + 0.21, peak - 1.38 + i * 0.1, peak - 1.33 + i * 0.1, wallZ + 0.19, wallZ + 0.23);
  }
  gable({ cx: -0.3, half: 2.2, ridgeY: 9.95, zFront: 6.05, zBack: 0, wallHalf: 1.9, wallZ: 5.6, mat: K });
  gable({ cx: 4.8, half: 3.65, ridgeY: 9.5, zFront: 6.88, zBack: -1, wallHalf: 3.3, wallZ: 6.4, mat: S });

  // chimney + fireplace
  box(K, -3.15, -2.28, 0.3, 1.5, -3.3, -2.95, { solid: true });
  box(K, -3.15, -2.28, 0.3, 1.5, -2.05, -1.7, { solid: true });
  box(M.black, -2.45, -2.28, 0.3, 1.5, -2.95, -2.05);
  box(K, -3.15, -2.28, 1.5, 11.7, -3.3, -1.7, { solid: true });
  collide(-3.15, -2.28, 0.3, 1.5, -2.95, -2.05);
  box(M.trimStone, -3.28, -2.15, 11.7, 11.9, -3.45, -1.55, { bevel: 0.04 });
  for (const z of [-2.9, -2.1]) { cyl(M.terracotta, -2.72, 11.9, z, 0.16, 0.2, 0.45); cyl(M.black, -2.72, 12.35, z, 0.13, 0.13, 0.02); }
  box(M.wood, -3.36, -3.1, 1.6, 1.75, -3.45, -1.55, { bevel: 0.02 });
  box(M.trimStone, -3.6, -3.1, 0.3, 0.38, -3.3, -1.7, { bevel: 0.02 });
  for (let i = 0; i < 4; i++) beam(M.bark, V(-3, 0.45 + (i % 2) * 0.09, -2.85 + i * 0.1), V(-2.6, 0.45 + (i % 2) * 0.09, -2.15 - i * 0.08), 0.09, 0.09);
  for (let i = 0; i < 9; i++) cyl(M.ember, -2.8 + rand() * 0.2, 0.45, -2.8 + rand() * 0.6, 0, 0.06, 0.12 + rand() * 0.22, 6);

  // roof vents
  for (const x of [-5.5, -4.5, 1.5]) { cyl(M.bronze, x, 8.2, -2.7, 0.08, 0.08, 0.65); cyl(M.bronze, x, 8.85, -2.7, 0.14, 0.14, 0.06); }

  /* =====================================================================
     PORCH, ENTRY, EXTERIOR DETAIL
     ===================================================================== */
  box(M.concrete, -8.3, -2.35, 0, 0.3, 5.15, 7.65, { bevel: 0.025 }); walk(-8.3, -2.35, 0.3, 5.15, 7.65);
  box(M.concrete, -2.35, 0.9, 0, 0.3, 5.75, 6.15, { bevel: 0.02 }); walk(-2.35, 0.9, 0.3, 5.75, 6.15);
  box(M.concrete, -1.6, 1.0, 0, 0.15, 6.15, 6.55, { bevel: 0.02 }); walk(-1.6, 1.0, 0.15, 6.15, 6.55);
  for (const x of [-8.1, -6.2, -4.35, -2.55]) {
    box(M.trimStone, x - 0.18, x + 0.18, 0.3, 0.55, 7.24, 7.6, { bevel: 0.03 });
    box(M.wood, x - 0.09, x + 0.09, 0.55, 3.0, 7.33, 7.51, { bevel: 0.015 });
    box(M.wood, x - 0.13, x + 0.13, 2.9, 3.0, 7.29, 7.55, { bevel: 0.015 });
    for (const s of [-1, 1]) if (x + s * 0.5 > -8.3 && x + s * 0.5 < -2.3) beam(M.wood, V(x, 2.55, 7.42), V(x + s * 0.48, 3.02, 7.42), 0.09, 0.09);
    collide(x - 0.18, x + 0.18, 0.3, 3, 7.24, 7.6);
  }
  box(M.wood, -8.3, -2.35, 3.0, 3.22, 7.3, 7.54, { bevel: 0.015 });
  slope([[-8.55, 3.2, 7.95], [-2.3, 3.2, 7.95], [-2.3, 4.0, 5.12], [-8.55, 4.0, 5.12]], M.metalRoof);
  for (let x = -8.5; x <= -2.32; x += 0.42) beam(M.metalRoof, V(x, 3.23, 7.95), V(x, 4.03, 5.12), 0.035, 0.05);
  fascia([-8.55, 3.21, 7.95], [-2.3, 3.21, 7.95]); gutter([-8.55, 3.2, 8], [-2.3, 3.2, 8]);
  fascia([-8.55, 4.0, 5.12], [-8.55, 3.2, 7.95]);
  for (let x = -7.8; x < -2.6; x += 0.65) beam(M.wood, V(x, 3.88, 5.15), V(x, 3.15, 7.7), 0.07, 0.1);

  // garage piers (stone) and corner quoins
  for (const [x0, x1] of [[1.5, 2.06], [7.54, 8.18]]) box(K, x0, x1, 0, 3.15, 6.53, 6.72, { solid: true, bevel: 0.02 });
  box(M.trimStone, 1.5, 8.2, 3.3, 3.45, 6.5, 6.68, { bevel: 0.03 });
  for (let i = 0; i < 9; i++) {
    const w = i % 2 ? 0.28 : 0.46;
    box(M.trimStone, 8.17 - w, 8.19, 3.5 + i * 0.32, 3.79 + i * 0.32, 6.5, 6.59, { bevel: 0.025 });
    box(M.trimStone, 8.12, 8.19, 3.5 + i * 0.32, 3.79 + i * 0.32, 6.59 - w, 6.55, { bevel: 0.025 });
  }
  // downspouts
  for (const [x, z] of [[-8.22, 5.22], [8.22, -5.22], [-8.22, -5.22], [8.24, 6.45]]) {
    cyl(M.bronze, x, 0.25, z, 0.045, 0.045, 6.1, 10);
    beam(M.bronze, V(x, 0.28, z), V(x * 1.035, 0.08, z), 0.08, 0.08);
    for (const y of [1.2, 3.4, 5.6]) box(M.bronze, x - 0.07, x + 0.07, y, y + 0.04, z - 0.07, z + 0.07);
  }
  // AC condenser, gas meter, hose bib
  box(M.concrete, -9.35, -8.45, 0, 0.08, -2.1, -1.1);
  box(M.steel, -9.25, -8.55, 0.08, 0.85, -1.95, -1.25, { bevel: 0.05, solid: true });
  for (let y = 0.18; y < 0.78; y += 0.07) box(M.black, -9.27, -9.24, y, y + 0.025, -1.9, -1.3);
  cyl(M.black, -8.9, 0.85, -1.6, 0.27, 0.27, 0.03, 24);
  box(M.steel, 8.18, 8.4, 0.7, 1.15, -4.2, -3.8, { bevel: 0.05 });
  cyl(M.steel, 8.3, 0, -4.1, 0.025, 0.025, 0.7, 8);
  box(M.red, -7.6, -7.5, 0.55, 0.65, -5.27, -5.17, { bevel: 0.02 });

  /* =====================================================================
     LIGHTING
     ===================================================================== */
  const lights = [];
  function light(group, x, y, z, color, intensity, dist) {
    const l = new THREE.PointLight(color, intensity, dist, 2);
    l.position.set(x, y, z); l.userData.base = intensity;
    group.add(l); lights.push(l);
  }
  function lantern(x, y, z) { // wall lantern on a +Z facade
    box(M.black, x - 0.07, x + 0.07, y - 0.1, y + 0.3, z, z + 0.035);
    box(M.black, x - 0.025, x + 0.025, y + 0.22, y + 0.26, z, z + 0.17);
    box(M.lantern, x - 0.07, x + 0.07, y - 0.12, y + 0.14, z + 0.1, z + 0.24);
    for (const dx of [-0.08, 0.08]) for (const dz of [0.09, 0.25]) box(M.black, x + dx - 0.008, x + dx + 0.008, y - 0.14, y + 0.15, z + dz - 0.008, z + dz + 0.008);
    cyl(M.black, x, y + 0.14, z + 0.17, 0.02, 0.15, 0.1, 4);
    cyl(M.black, x, y - 0.17, z + 0.17, 0.1, 0.05, 0.05, 4);
  }
  lantern(-1.55, 2.2, 5.75); lantern(0.95, 2.2, 5.75);
  lantern(1.78, 2.25, 6.72); lantern(7.85, 2.25, 6.72);
  light(exteriorLights, -0.3, 2.7, 6.3, 0xffb466, 14, 9);
  light(exteriorLights, 1.9, 2.4, 7.1, 0xffb466, 8, 8);
  light(exteriorLights, 7.7, 2.4, 7.1, 0xffb466, 8, 8);
  light(exteriorLights, -5.2, 2.8, 6.3, 0xffb466, 10, 8);

  function ceilingLamp(x, y, z, power = 16) {
    cyl(M.bronze, x, y - 0.04, z, 0.24, 0.24, 0.04, 24);
    cyl(M.bulb, x, y - 0.11, z, 0.2, 0.12, 0.07, 24);
    light(interiorLights, x, y - 0.4, z, 0xffd8a8, power, 9);
  }
  ceilingLamp(-5.2, 3.02, 0.5, 24); ceilingLamp(-0.9, 3.2, 3.8); ceilingLamp(4.8, 3.2, -2.4, 22); ceilingLamp(4.8, 3.2, 3.6);
  ceilingLamp(-5.2, 6.3, 0.5, 22); ceilingLamp(-0.9, 6.3, 0); ceilingLamp(4.8, 6.3, 3); ceilingLamp(4.8, 6.3, -2.4);
  light(interiorLights, -3.4, 0.8, -2.5, 0xff6a20, 7, 5);

  /* =====================================================================
     INTERIOR FURNISHINGS
     ===================================================================== */
  const soft = (mat, x0, x1, y0, y1, z0, z1, solid = false) => box(mat, x0, x1, y0, y1, z0, z1, { bevel: 0.07, solid });
  const hard = (mat, x0, x1, y0, y1, z0, z1, solid = false) => box(mat, x0, x1, y0, y1, z0, z1, { bevel: 0.015, solid });
  const legs = (mat, x0, x1, y0, y1, z0, z1) => {
    for (const x of [x0, x1 - 0.06]) for (const z of [z0, z1 - 0.06]) hard(mat, x, x + 0.06, y0, y1, z, z + 0.06);
  };
  // living room
  hard(M.rug, -6.4, -3.7, 0.3, 0.312, -3.7, -0.9);
  soft(M.sofa, -6.7, -5.8, 0.38, 0.72, -3.6, -1.2, true);
  soft(M.sofa, -6.85, -6.55, 0.5, 1.22, -3.6, -1.2, true);
  for (const z of [-3.75, -1.2]) soft(M.sofa, -6.85, -5.8, 0.38, 0.98, z, z + 0.18, true);
  for (let i = 0; i < 3; i++) {
    soft(M.sofa, -6.55, -5.78, 0.7, 0.88, -3.56 + i * 0.79, -2.8 + i * 0.79);
    soft(i === 1 ? M.linen : M.navy, -6.58, -6.35, 0.86, 1.25, -3.45 + i * 0.79, -2.93 + i * 0.79);
  }
  hard(M.wood, -5.2, -4.3, 0.68, 0.75, -3.05, -1.75, true); legs(M.wood, -5.15, -4.35, 0.3, 0.68, -3, -1.8);
  hard(M.navy, -5, -4.75, 0.75, 0.79, -2.6, -2.25); hard(M.linen, -4.98, -4.77, 0.79, 0.82, -2.57, -2.28);
  // bookcase with books
  hard(M.wood, -7.85, -7.45, 0.3, 2.7, -1.6, -1.54, true); hard(M.wood, -7.85, -7.45, 0.3, 2.7, 0.54, 0.6, true);
  collide(-7.85, -7.45, 0.3, 2.7, -1.6, 0.6);
  for (let j = 0; j < 5; j++) {
    const y = 0.32 + j * 0.52; hard(M.wood, -7.85, -7.45, y, y + 0.05, -1.54, 0.54);
    if (j < 4) for (let z = -1.5; z < 0.45;) {
      const t = 0.035 + rand() * 0.05;
      box([M.navy, M.rug, M.green, M.linen, M.bark][(rand() * 5) | 0], -7.8, -7.55 - rand() * 0.06, y + 0.05, y + 0.28 + rand() * 0.16, z, z + t * 0.9);
      z += t;
    }
  }
  // piano-side console + art on walls
  const art = (x0, x1, y0, y1, z, face) => {
    hard(M.wood, x0, x1, y0, y1, z, z + 0.04 * face > z ? z + 0.04 : z);
    box(M.navy, x0 + 0.08, x1 - 0.08, y0 + 0.08, y1 - 0.08, z + 0.03, z + 0.05);
  };
  art(-4.1, -2.9, 1.5, 2.4, -4.85, 1);
  // foyer
  hard(M.rug, -1.3, -0.1, 0.3, 0.312, 0, 4.6);
  hard(M.wood, -2.1, -1.7, 1.08, 1.14, -1.4, 0, true); legs(M.wood, -2.1, -1.7, 0.3, 1.08, -1.4, 0);
  hard(M.bronze, -2.12, -2.08, 1.4, 2.5, -1.2, -0.2); hard(M.mirror, -2.085, -2.07, 1.47, 2.43, -1.13, -0.27);
  // kitchen
  const cab = (x0, x1, z0, z1) => {
    hard(M.cabinet, x0, x1, 0.4, 1.16, z0, z1, true); box(M.black, x0 + 0.04, x1 - 0.04, 0.3, 0.4, z0 + 0.04, z1 - 0.04);
    hard(M.counter, x0 - 0.02, x1 + 0.02, 1.16, 1.22, z0 - 0.02, z1 + 0.02);
  };
  cab(4.1, 7.2, -4.85, -4.22); cab(7.2, 7.85, -4.85, -0.9);
  for (let x = 4.2; x < 7.1; x += 0.6) { hard(M.cabinet, x, x + 0.54, 0.48, 0.9, -4.22, -4.19); hard(M.cabinet, x, x + 0.54, 0.95, 1.11, -4.22, -4.19); box(M.bronze, x + 0.17, x + 0.37, 1.02, 1.045, -4.19, -4.16); }
  for (let z = -4.1; z < -1.4; z += 0.6) { hard(M.cabinet, 7.17, 7.2, 0.48, 1.11, z, z + 0.54); box(M.bronze, 7.14, 7.17, 0.8, 0.98, z + 0.45, z + 0.48); }
  hard(M.steel, 5.6, 6.4, 1.2, 1.235, -4.75, -4.3); box(M.black, 5.65, 6.35, 1.235, 1.238, -4.7, -4.35);
  cyl(M.steel, 6, 1.22, -4.75, 0.02, 0.02, 0.32); beam(M.steel, V(6, 1.54, -4.75), V(6, 1.5, -4.5), 0.035, 0.035);
  hard(M.steel, 7.17, 7.85, 0.3, 1.23, -3.1, -2.2); box(M.black, 7.15, 7.17, 0.45, 0.95, -3, -2.3);
  for (const x of [7.35, 7.65]) for (const z of [-2.9, -2.4]) cyl(M.black, x, 1.23, z, 0.11, 0.11, 0.015, 20);
  hard(M.steel, 7.35, 7.85, 2.0, 2.25, -3.1, -2.2); hard(M.steel, 7.6, 7.85, 2.25, 3.2, -2.85, -2.45);
  for (const [z0, z1] of [[-4.85, -3.2], [-1.75, -0.9]]) { hard(M.cabinet, 7.5, 7.85, 2.7, 3.1, z0, z1); }
  hard(M.steel, 6.9, 7.85, 0.3, 2.4, -0.85, -0.1, true); box(M.black, 6.88, 6.9, 0.9, 2.1, -0.52, -0.5);
  cab(3.5, 5.6, -2.7, -1.6);
  for (const x of [4, 5.1]) { ceilingLamp(x, 3.2, -2.15, 6); }
  // master bedroom (upper left)
  hard(M.rug, -6.8, -4, 3.5, 3.512, -2.8, 0.8);
  hard(M.wood, -7.85, -5.6, 3.62, 3.9, -2, 0.2, true); legs(M.wood, -7.8, -5.65, 3.5, 3.62, -1.95, 0.15);
  soft(M.linen, -7.75, -5.65, 3.9, 4.14, -1.95, 0.15); soft(M.navy, -6.7, -5.6, 4.05, 4.18, -2, 0.2);
  for (const z of [-1.8, -0.8]) soft(M.ceramic, -7.7, -7.25, 4.1, 4.3, z, z + 0.8);
  soft(M.sofa, -7.85, -7.72, 3.6, 4.9, -2.05, 0.25);
  for (const z of [-2.65, 0.35]) {
    hard(M.wood, -7.85, -7.35, 3.5, 4.05, z, z + 0.5, true);
    cyl(M.bronze, -7.6, 4.05, z + 0.25, 0.03, 0.09, 0.3); cyl(M.bulb, -7.6, 4.33, z + 0.25, 0.11, 0.17, 0.22);
  }
  hard(M.wood, -5.6, -3.6, 3.5, 5.6, -4.85, -4.3, true);
  box(M.black, -4.61, -4.59, 3.6, 5.5, -4.3, -4.29);
  for (const x of [-4.7, -4.54]) box(M.bronze, x, x + 0.04, 4.45, 4.7, -4.3, -4.26);
  // second bedroom (upper right)
  hard(M.wood, 6.2, 7.85, 3.55, 3.9, 0.2, 1.7, true);
  soft(M.linen, 6.25, 7.78, 3.9, 4.1, 0.25, 1.65); soft(M.green, 6.2, 7.0, 4.02, 4.14, 0.18, 1.72);
  soft(M.ceramic, 7.35, 7.75, 4.08, 4.25, 0.5, 1.4);
  hard(M.wood, 4.6, 6.2, 4.22, 4.28, 0.12, 0.8, true); legs(M.wood, 4.65, 6.15, 3.5, 4.22, 0.15, 0.77);
  hard(M.black, 5.05, 5.75, 4.42, 4.86, 0.22, 0.27); box(M.screen, 5.08, 5.72, 4.45, 4.83, 0.27, 0.275);
  cyl(M.black, 5.4, 4.28, 0.22, 0.03, 0.12, 0.16);
  hard(M.black, 5.1, 5.7, 4.28, 4.3, 0.5, 0.68);
  hard(M.cabinet, 1.68, 2.2, 3.5, 5.3, 0.5, 2.2, true);
  // bathroom (upper, rear right)
  hard(M.tile, 1.68, 7.85, 3.5, 3.512, -4.85, -0.08);
  soft(M.ceramic, 5.9, 7.85, 3.5, 3.65, -4.85, -3.9, true);
  for (const [x0, x1, z0, z1] of [[5.9, 6.05, -4.85, -3.9], [7.7, 7.85, -4.85, -3.9], [6.05, 7.7, -4.85, -4.72], [6.05, 7.7, -4.05, -3.9]])
    soft(M.ceramic, x0, x1, 3.6, 4.15, z0, z1);
  collide(5.9, 7.85, 3.5, 4.15, -4.85, -3.9);
  hard(M.cabinet, 3.2, 4.8, 3.5, 4.35, -0.68, -0.08, true); hard(M.counter, 3.18, 4.82, 4.35, 4.4, -0.72, -0.08);
  soft(M.ceramic, 3.7, 4.3, 4.4, 4.52, -0.6, -0.18); hard(M.mirror, 3.35, 4.65, 4.7, 5.6, -0.1, -0.08);
  cyl(M.ceramic, 2.6, 3.5, -4.35, 0.23, 0.15, 0.42, 24); soft(M.ceramic, 2.3, 2.9, 3.9, 4.45, -4.85, -4.55, true);
  // garage fittings
  hard(M.wood, 7.15, 7.85, 0.98, 1.06, 1.0, 3.4, true); legs(M.black, 7.18, 7.82, 0.1, 0.98, 1.05, 3.35);
  hard(M.bark, 7.81, 7.85, 1.3, 2.3, 1.2, 3.2);
  for (let i = 0; i < 9; i++) { cyl(M.steel, 7.78, 1.55, 1.35 + i * 0.21, 0.018, 0.018, 0.35 + rand() * 0.25, 8); box(M.red, 7.74, 7.81, 1.45, 1.6, 1.32 + i * 0.21, 1.38 + i * 0.21); }
  for (const x of [1.72, 3.6]) for (const z of [0.12, 0.62]) hard(M.black, x, x + 0.05, 0.1, 2.2, z, z + 0.05);
  for (const y of [0.45, 1.15, 1.85]) hard(M.wood, 1.72, 3.65, y, y + 0.05, 0.12, 0.67);
  collide(1.72, 3.65, 0.1, 2.2, 0.1, 0.67);
  // porch bench
  for (let i = 0; i < 4; i++) { hard(M.wood, -7.3, -5.3, 0.75, 0.79, 5.3 + i * 0.13, 5.41 + i * 0.13); hard(M.wood, -7.3, -5.3, 0.9 + i * 0.13, 1.0 + i * 0.13, 5.2, 5.24); }
  legs(M.black, -7.3, -5.3, 0.3, 0.75, 5.22, 5.82); collide(-7.3, -5.3, 0.3, 1.4, 5.2, 5.82);

  /* =====================================================================
     PICKABLE PROPS (separate objects, origin at their base)
     ===================================================================== */
  function prop(name, x, y, z, mass, build) {
    const g = new THREE.Group(); g.name = name; g.position.set(x, y, z);
    g.userData = { pickable: true, mass };
    const api = {
      box: (mat, w, h, d, px = 0, py = 0, pz = 0) => { const m = part(g, geoBox(w, h, d, 0.015), mat); m.position.set(px, py + h / 2, pz); return m; },
      cyl: (mat, r1, r2, h, px = 0, py = 0, pz = 0) => { const m = part(g, new THREE.CylinderGeometry(r1, r2, h, 20), mat); m.position.set(px, py + h / 2, pz); return m; }
    };
    build(api); propGroup.add(g); pickables.push(g);
  }
  const chair = (x, y, z, ry, seat = M.linen) => {
    prop('chair', x, y, z, 5, p => {
      for (const sx of [-0.19, 0.19]) for (const sz of [-0.19, 0.19]) p.box(M.wood, 0.05, 0.45, 0.05, sx, 0, sz);
      p.box(seat, 0.46, 0.08, 0.46, 0, 0.43);
      for (const sx of [-0.19, 0.19]) p.box(M.wood, 0.05, 0.52, 0.05, sx, 0.5, -0.2);
      p.box(M.wood, 0.44, 0.16, 0.035, 0, 0.82, -0.2);
    });
    pickables[pickables.length - 1].rotation.y = ry;
  };
  for (const x of [3.9, 4.55, 5.2]) chair(x, 0.3, -1.2, Math.PI);
  chair(5.4, 3.5, 1.15, Math.PI, M.navy);
  chair(-4.5, 0.3, -0.6, Math.PI, M.sofa);
  chair(-4.3, 0.3, 6.4, 0.4);
  const pot = (x, y, z, s = 1) => prop('planter', x, y, z, 8, p => {
    p.cyl(M.terracotta, 0.22 * s, 0.15 * s, 0.4 * s);
    p.cyl(M.bark, 0.2 * s, 0.2 * s, 0.02, 0, 0.39 * s);
    for (let i = 0; i < 14; i++) {
      const m = part(p.box(M.green, 0, 0, 0).parent, new THREE.IcosahedronGeometry((0.08 + rand() * 0.07) * s, 0), M.green);
      m.position.set((rand() - 0.5) * 0.22 * s, (0.46 + rand() * 0.25) * s, (rand() - 0.5) * 0.22 * s);
    }
  });
  pot(-1.6, 0.3, 5.95); pot(1.15, 0, 6.45); pot(-7.7, 0.3, 7.0, 0.85); pot(-2.8, 0.3, 5.55, 0.85);
  const crate = (x, y, z) => prop('crate', x, y, z, 7, p => {
    p.box(M.wood, 0.48, 0.42, 0.42);
    for (const yy of [0.02, 0.34]) p.box(M.bark, 0.5, 0.06, 0.44, 0, yy);
  });
  crate(2.1, 0.5, 0.4); crate(2.75, 0.5, 0.4); crate(2.2, 1.2, 0.4); crate(6.6, 0.1, 0.6);
  for (let i = 0; i < 3; i++) prop('paintCan', 2.0 + i * 0.28, 1.9, 0.4, 3, p => {
    p.cyl(M.steel, 0.11, 0.11, 0.24); p.cyl([M.navy, M.linen, M.green][i], 0.113, 0.113, 0.13, 0, 0.05);
  });
  prop('toolbox', 7.45, 1.06, 2.1, 4, p => { p.box(M.red, 0.3, 0.2, 0.55); p.box(M.black, 0.05, 0.05, 0.3, 0, 0.24); });
  prop('extinguisher', 1.95, 0.1, 2.6, 6, p => { p.cyl(M.red, 0.1, 0.1, 0.45); p.cyl(M.black, 0.035, 0.05, 0.09, 0, 0.45); p.box(M.black, 0.15, 0.025, 0.04, 0.04, 0.53); });
  prop('cone', 6.9, 0.1, 5.5, 2, p => { p.box(M.orange, 0.36, 0.04, 0.36); p.cyl(M.orange, 0.025, 0.14, 0.55, 0, 0.04); p.cyl(M.ceramic, 0.068, 0.095, 0.12, 0, 0.25); });
  for (const [z, mat] of [[1.0, M.green], [2.1, M.navy]]) prop('wheelieBin', 8.75, 0, z, 14, p => {
    p.box(mat, 0.62, 0.95, 0.68, 0, 0.08); p.box(M.black, 0.68, 0.09, 0.74, 0, 1.03);
    for (const x of [-0.27, 0.27]) p.cyl(M.black, 0.1, 0.1, 0.08, x, 0.05, -0.33).rotation.z = Math.PI / 2;
  });
  prop('vase', -1.9, 1.14, -0.7, 2, p => { p.cyl(M.navy, 0.06, 0.13, 0.28); p.cyl(M.navy, 0.08, 0.05, 0.1, 0, 0.28); });
  prop('fruitBowl', 4.5, 1.22, -2.15, 1, p => {
    p.cyl(M.wood, 0.2, 0.1, 0.09);
    for (const [x, z, m] of [[0.07, 0, M.red], [-0.06, 0.05, M.orange], [-0.02, -0.07, M.green]]) p.cyl(m, 0.055, 0.055, 0.09, x, 0.07, z);
  });

  /* =====================================================================
     SITE + LANDSCAPING
     ===================================================================== */
  const leafMat = color => new THREE.MeshStandardMaterial({ map: leafTexture(), color, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.85 });
  const leaves = [leafMat(0x9bb46a), leafMat(0x6f8c50), leafMat(0xb7b98a)];
  const leafGeo = new THREE.PlaneGeometry(1, 1);
  function foliage(x, y, z, rx, ry, rz, count, size, mat) {
    const im = new THREE.InstancedMesh(leafGeo, mat, count), o = new THREE.Object3D();
    for (let i = 0; i < count; i++) {
      const d = V(rand() - 0.5, rand() - 0.5, rand() - 0.5).normalize(), k = 0.55 + rand() * 0.45;
      o.position.set(x + d.x * rx * k, y + d.y * ry * k, z + d.z * rz * k);
      o.rotation.set(rand() * 6, rand() * 6, rand() * 6); o.scale.setScalar(size * (0.7 + rand() * 0.6));
      o.updateMatrix(); im.setMatrixAt(i, o.matrix);
    }
    im.castShadow = im.receiveShadow = true; root.add(im);
  }
  if (site) {
    box(M.grass, -13, 13, -0.12, 0.0, -10, 13); walk(-13, 13, 0.0, -10, 13);
    box(M.concrete, 2.0, 7.7, 0, 0.025, 6.55, 13); walk(2.0, 7.7, 0.025, 6.55, 13);
    box(M.concrete, -0.95, 0.35, 0, 0.03, 6.55, 9.4); box(M.concrete, 0.35, 2.0, 0, 0.028, 8.3, 9.4);
    box(M.concrete, -13, 13, 0, 0.04, 13, 14.2); walk(-13, 13, 0.04, 13, 14.2);
    box(M.concrete, -13, 13, -0.1, 0.12, 14.2, 14.45, { bevel: 0.04 });
    box(M.asphalt, -13, 13, -0.12, 0.01, 14.45, 18); walk(-13, 13, 0.01, 14.45, 18);
    // planting beds with boxwoods and flowering shrubs
    box(M.bark, -8.5, -2.4, 0, 0.04, 7.7, 8.7);
    for (let x = -8; x < -2.5; x += 0.82) foliage(x, 0.38, 8.2, 0.42, 0.38, 0.42, 260, 0.17, leaves[(x * 10 | 0) & 1]);
    for (const [x, z, r] of [[-1.9, 7.0, 0.5], [1.4, 7.2, 0.45], [1.3, 7.9, 0.3], [-8.9, 6.6, 0.65], [8.7, 6.2, 0.5], [8.7, 4.8, 0.45]]) {
      foliage(x, r * 0.85, z, r, r, r, 320, 0.18, leaves[1]); collide(x - r * 0.6, x + r * 0.6, 0, r * 1.5, z - r * 0.6, z + r * 0.6);
    }
    for (const x of [-1.7, 1.2]) { foliage(x, 1.15, 6.35, 0.22, 0.85, 0.22, 280, 0.13, leaves[1]); } // entry cypresses
    for (let i = 0; i < 40; i++) foliage(-8.3 + rand() * 6, 0.12, 8.75 + rand() * 0.35, 0.14, 0.1, 0.14, 22, 0.1, leaves[2]);
    // background trees
    for (const [x, z, h, r] of [[-11, -5, 6, 2.6], [11, -6, 7, 2.8], [-4, -9, 6.5, 2.4], [11.2, 3, 4.5, 1.7]]) {
      cyl(M.bark, x, 0, z, 0.14, 0.26, h, 10);
      for (let i = 0; i < 4; i++) {
        const tip = V(x + (rand() - 0.5) * r * 1.6, h + rand() * r * 0.8, z + (rand() - 0.5) * r * 1.6);
        beam(M.bark, V(x, h * 0.7, z), tip, 0.09, 0.09);
        foliage(tip.x, tip.y, tip.z, r * 0.75, r * 0.65, r * 0.75, 650, 0.4, leaves[i % 2]);
      }
      collide(x - 0.25, x + 0.25, 0, h, z - 0.25, z + 0.25);
    }
    // timber privacy fence
    const fence = (x0, z0, x1, z1) => {
      const len = Math.hypot(x1 - x0, z1 - z0), n = Math.floor(len / 0.17);
      for (let i = 0; i <= n; i++) {
        const x = x0 + (x1 - x0) * i / n, z = z0 + (z1 - z0) * i / n;
        box(M.wood, x - (z0 === z1 ? 0.07 : 0.012), x + (z0 === z1 ? 0.07 : 0.012), 0.05, 1.75 + rand() * 0.04, z - (z0 === z1 ? 0.012 : 0.07), z + (z0 === z1 ? 0.012 : 0.07));
      }
      for (const y of [0.35, 1.45]) beam(M.wood, V(x0, y, z0), V(x1, y, z1), 0.05, 0.09);
      collide(Math.min(x0, x1) - 0.05, Math.max(x0, x1) + 0.05, 0, 1.8, Math.min(z0, z1) - 0.05, Math.max(z0, z1) + 0.05);
    };
    fence(-12, -8, -12, 4.5); fence(-12, 4.5, -8.2, 4.5); fence(-12, -8, 12, -8); fence(12, -8, 12, 4.5);
    // mailbox
    box(M.wood, 8.45, 8.57, 0, 1.05, 12.35, 12.47, { solid: true });
    box(M.bronze, 8.34, 8.68, 1.05, 1.35, 12.15, 12.65, { bevel: 0.12 });
    box(M.red, 8.68, 8.7, 1.2, 1.45, 12.3, 12.36);
  }

  /* =====================================================================
     MERGE, PLACE, API
     ===================================================================== */
  for (const [mat, list] of buckets) {
    for (const g of list) for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    const mesh = new THREE.Mesh(mergeGeometries(list, false), mat);
    mesh.castShadow = mat !== M.glass; mesh.receiveShadow = true;
    root.add(mesh);
  }
  scene.add(root);

  function refreshDoor(d) { d.pivot.updateWorldMatrix(true, true); d.box.setFromObject(d.pivot); }

  function place(pos, ry = 0) {
    root.position.copy(pos); root.rotation.y = ry; root.updateMatrixWorld(true);
    colliders.length = 0;
    for (const b of localBoxes) colliders.push(b.clone().applyMatrix4(root.matrixWorld));
    for (const d of doors) { refreshDoor(d); colliders.push(d.box); }
  }
  place(position, rotationY);

  function update(dt) {
    for (const d of doors) {
      if (Math.abs(d.t - d.target) < 1e-4) continue;
      d.t = THREE.MathUtils.damp(d.t, d.target, 6, dt);
      if (Math.abs(d.t - d.target) < 0.002) d.t = d.target;
      d.apply(d.t); refreshDoor(d);
    }
  }

  // raycaster should be set from the camera centre
  function interact(raycaster, maxDist = 2.8) {
    const hit = raycaster.intersectObject(root, true).find(h => h.object.visible);
    if (!hit || hit.distance > maxDist) return false;
    for (let o = hit.object; o && o !== root; o = o.parent)
      if (o.userData.interactive === 'door') { o.userData.toggle(); return true; }
    return false;
  }

  function setTimeOfDay(hour) {
    const sun = Math.sin((hour - 6) / 12 * Math.PI);
    const night = 1 - THREE.MathUtils.smoothstep(sun, -0.05, 0.35);
    for (const l of exteriorLights.children) l.intensity = l.userData.base * night;
    for (const l of interiorLights.children) l.intensity = l.userData.base * (0.35 + 0.65 * night);
    M.lantern.emissiveIntensity = 0.05 + 3 * night;
    M.bulb.emissiveIntensity = 0.4 + 2 * night;
    M.ember.emissiveIntensity = 2;
    M.screen.emissiveIntensity = 0.6 + night;
  }
  setTimeOfDay(14);

  return { group: root, colliders, walkables, doors, pickables, exteriorLights, interiorLights, materials: M, update, interact, setTimeOfDay, place };
}