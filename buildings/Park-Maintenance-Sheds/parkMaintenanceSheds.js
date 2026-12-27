// parkMaintenanceSheds.js  (Three.js r160+)
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/* ====================================================================
   1. PROCEDURAL PBR TEXTURES
   ==================================================================== */
let seed = 1337;
const rnd = (a = 0, b = 1) => {
  seed = (seed * 16807) % 2147483647;
  return a + (b - a) * (seed / 2147483647);
};
const gray = v => `rgb(${v | 0},${v | 0},${v | 0})`;

function canvas(size) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  return [c, c.getContext('2d', { willReadFrequently: true })];
}

function toTexture(cv, srgb) {
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Sobel-style height -> tangent-space normal map (tileable). */
function normalFromHeight(hctx, size, strength) {
  const src = hctx.getImageData(0, 0, size, size).data;
  const [cv, ctx] = canvas(size);
  const out = ctx.createImageData(size, size);
  const H = (x, y) => src[(((y + size) % size) * size + ((x + size) % size)) * 4] / 255;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const dx = (H(x - 1, y) - H(x + 1, y)) * strength;
    const dy = (H(x, y + 1) - H(x, y - 1)) * -strength;
    const l = Math.hypot(dx, dy, 1), i = (y * size + x) * 4;
    out.data[i] = (dx / l * 0.5 + 0.5) * 255;
    out.data[i + 1] = (dy / l * 0.5 + 0.5) * 255;
    out.data[i + 2] = (1 / l * 0.5 + 0.5) * 255;
    out.data[i + 3] = 255;
  }
  ctx.putImageData(out, 0, 0);
  return cv;
}

/** painter(ctx:{c,h,r,m}, size). `tile` = metres covered by one texture repeat. */
function pbr({ size = 512, tile = 2, base = '#888', rough = 0.8, metal = 0, strength = 2, paint }) {
  const [cc, c] = canvas(size), [hc, h] = canvas(size), [rc, r] = canvas(size), [mc, m] = canvas(size);
  c.fillStyle = base; c.fillRect(0, 0, size, size);
  h.fillStyle = gray(128); h.fillRect(0, 0, size, size);
  r.fillStyle = gray(rough * 255); r.fillRect(0, 0, size, size);
  m.fillStyle = gray(metal * 255); m.fillRect(0, 0, size, size);
  paint?.({ c, h, r, m }, size);
  const mat = new THREE.MeshStandardMaterial({
    map: toTexture(cc, true),
    normalMap: toTexture(normalFromHeight(h, size, strength), false),
    roughnessMap: toTexture(rc, false),
    metalnessMap: toTexture(mc, false),
    roughness: 1, metalness: 1
  });
  mat.userData.tile = tile;
  return mat;
}

function speckle(ctx, size, n, colors, rMin, rMax, alpha = 1) {
  ctx.globalAlpha = alpha;
  for (let i = 0; i < n; i++) {
    ctx.fillStyle = colors[(rnd() * colors.length) | 0];
    ctx.beginPath();
    ctx.ellipse(rnd(0, size), rnd(0, size), rnd(rMin, rMax), rnd(rMin, rMax) * 0.7, rnd(0, 3.14), 0, 7);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function ribbedMetal(base, rough, metal, rustAmt, tile = 2) {
  return pbr({ size: 1024, tile, base, rough, metal, strength: 5, paint: ({ c, h, r }, s) => {
    const rib = s / 8;
    for (let x = 0; x < s; x += rib) {
      const g = h.createLinearGradient(x, 0, x + rib * 0.22, 0);
      g.addColorStop(0, gray(128)); g.addColorStop(0.3, gray(220));
      g.addColorStop(0.7, gray(220)); g.addColorStop(1, gray(128));
      h.fillStyle = g; h.fillRect(x, 0, rib * 0.22, s);
      h.fillStyle = gray(150);                       // minor stiffening beads
      h.fillRect(x + rib * 0.5, 0, 4, s); h.fillRect(x + rib * 0.72, 0, 4, s);
      c.fillStyle = 'rgba(0,0,0,0.10)'; c.fillRect(x + rib * 0.22, 0, 5, s);
      c.fillStyle = 'rgba(255,255,255,0.10)'; c.fillRect(x + 4, 0, 6, s);
      for (const y of [s * 0.04, s * 0.52]) {        // fastener screws
        c.fillStyle = '#6d6a62'; c.beginPath(); c.arc(x + rib * 0.11, y, 4, 0, 7); c.fill();
        h.fillStyle = gray(255); h.beginPath(); h.arc(x + rib * 0.11, y, 5, 0, 7); h.fill();
      }
    }
    for (let i = 0; i < 260; i++) {                  // weather streaks
      c.fillStyle = `rgba(70,60,45,${rnd(0.01, 0.05)})`;
      c.fillRect(rnd(0, s), rnd(0, s), rnd(1, 5), rnd(40, 300));
    }
    speckle(c, s, rustAmt, ['#7a4a2a', '#8d5c33'], 0.6, 2.5, 0.5);
    speckle(r, s, 500, [gray(230), gray(90)], 2, 14, 0.15);
  }});
}

function paint(color, rough = 0.42, metal = 0.25) {
  return pbr({ size: 256, tile: 1.5, base: color, rough, metal, strength: 0.8, paint: ({ c, h, r }, s) => {
    speckle(c, s, 260, ['#000', '#fff', '#6b5436'], 0.4, 1.6, 0.16);
    speckle(h, s, 500, [gray(110), gray(145)], 0.5, 2, 0.5);
    speckle(r, s, 90, [gray(220)], 3, 18, 0.2);
  }});
}

function grain(base, colors, tile, count, rMin, rMax, rough = 0.95, strength = 3) {
  return pbr({ size: 1024, tile, base, rough, strength, paint: ({ c, h }, s) => {
    speckle(c, s, 120, colors, 25, 90, 0.12);
    for (let i = 0; i < count; i++) {
      const x = rnd(0, s), y = rnd(0, s), rad = rnd(rMin, rMax);
      c.fillStyle = 'rgba(0,0,0,0.25)'; c.beginPath(); c.arc(x + 1.5, y + 2, rad, 0, 7); c.fill();
      c.fillStyle = colors[(rnd() * colors.length) | 0]; c.beginPath(); c.arc(x, y, rad, 0, 7); c.fill();
      h.fillStyle = gray(rnd(130, 230)); h.beginPath(); h.arc(x, y, rad, 0, 7); h.fill();
    }
  }});
}

function chainLinkMaterial() {
  const [cv, c] = canvas(256);
  c.strokeStyle = '#b9bfc2'; c.lineWidth = 5;
  for (let i = -256; i <= 512; i += 32) {
    c.beginPath(); c.moveTo(i, 0); c.lineTo(i + 256, 256); c.stroke();
    c.beginPath(); c.moveTo(i, 256); c.lineTo(i + 256, 0); c.stroke();
  }
  const m = new THREE.MeshStandardMaterial({
    map: toTexture(cv, true), alphaTest: 0.35, side: THREE.DoubleSide, metalness: 0.7, roughness: 0.45
  });
  m.userData.tile = 0.6;
  return m;
}

function signTexture(lines, bg, fg) {
  const [cv, c] = canvas(512);
  cv.height = 256;
  c.fillStyle = bg; c.fillRect(0, 0, 512, 256);
  c.strokeStyle = fg; c.lineWidth = 10; c.strokeRect(12, 12, 488, 232);
  c.fillStyle = fg; c.textAlign = 'center'; c.textBaseline = 'middle';
  lines.forEach((t, i) => {
    c.font = `bold ${lines.length > 1 ? 56 : 80}px Arial`;
    c.fillText(t, 256, 256 * (i + 1) / (lines.length + 1), 460);
  });
  return toTexture(cv, true);
}

function createMaterials() {
  seed = 1337;
  const std = (color, rough = 0.7, metal = 0, extra = {}) =>
    new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, ...extra });
  return {
    siding: ribbedMetal('#c3b9a0', 0.55, 0.3, 500),
    liner: ribbedMetal('#d5d5cd', 0.65, 0.2, 80),
    roofLight: ribbedMetal('#aeb4b5', 0.38, 0.75, 1400),
    roofDark: ribbedMetal('#686d6d', 0.45, 0.7, 2200),
    trim: paint('#8d8778'),
    white: paint('#e6e7e3', 0.35),
    green: paint('#2f6a2b'),
    red: paint('#a92d20'),
    yellow: paint('#e0b41c'),
    orange: paint('#e2621b', 0.55),
    blue: paint('#245a8c'),
    black: paint('#222426', 0.55),
    steel: paint('#71777a', 0.38, 0.8),
    rust: grain('#6c4530', ['#7b4c31', '#54382a', '#8a5a38'], 1.5, 5000, 1, 4, 0.8, 1.5),
    gravel: grain('#a18a6c', ['#b7a386', '#8c765c', '#c4b49a', '#77654f', '#9b8468'], 5, 17000, 1, 4.5),
    concrete: grain('#9d9b93', ['#aaa89f', '#8c8a83', '#b4b1a8', '#85837b'], 3, 9000, 0.6, 2.5, 0.85, 1),
    mulch: grain('#4a2d1d', ['#5b3822', '#3a2115', '#72482b', '#2d1a10'], 1.6, 9000, 3, 10),
    soil: grain('#5f4633', ['#705440', '#4c3727', '#83664c'], 1.6, 11000, 2, 7),
    stone: grain('#8d8a84', ['#aaa69e', '#6f6c66', '#c0bcb3'], 1.6, 6000, 4, 13),
    grass: grain('#53702f', ['#668a38', '#3f5a24', '#789445', '#4c6a2a'], 4, 16000, 1, 4),
    wood: pbr({ tile: 1.2, base: '#9b7449', rough: 0.75, paint: ({ c, h }, s) => {
      for (let i = 0; i < 320; i++) {
        const y = rnd(0, s), w = rnd(1, 3);
        c.fillStyle = `rgba(60,35,15,${rnd(0.05, 0.35)})`; c.fillRect(0, y, s, w);
        h.fillStyle = gray(rnd(90, 160)); h.fillRect(0, y, s, w);
      }
      for (let y = 0; y < s; y += s / 6) {
        c.fillStyle = '#4c3520'; c.fillRect(0, y, s, 3); h.fillStyle = gray(30); h.fillRect(0, y, s, 4);
      }
    }}),
    chain: chainLinkMaterial(),
    tire: std(0x17181a, 0.92),
    seat: std(0x252525, 0.85),
    leaf: std(0x49752c, 0.9),
    bark: std(0x4b382a, 1),
    cardboard: std(0x9a7750, 0.95),
    glass: new THREE.MeshPhysicalMaterial({
      color: 0xaecbd3, roughness: 0.06, metalness: 0, transparent: true, opacity: 0.28,
      depthWrite: false, side: THREE.DoubleSide, envMapIntensity: 1.6
    }),
    lampIn: std(0xffffff, 0.4, 0, { emissive: 0xfff2d8, emissiveIntensity: 1 }),
    lampOut: std(0xffeecc, 0.4, 0, { emissive: 0xffc36b, emissiveIntensity: 0 }),
    beacon: std(0xff8a00, 0.3, 0, { emissive: 0xff7a00, emissiveIntensity: 1 }),
    screen: std(0x0a1a22, 0.2, 0, { emissive: 0x2f9fd0, emissiveIntensity: 0.9 })
  };
}

/* ====================================================================
   2. GEOMETRY HELPERS
   ==================================================================== */
function add(parent, geo, mat, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.castShadow = !mat.transparent;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}

/** Box with world-scaled UVs so textures never stretch. */
function boxGeo(w, h, d, tile) {
  const g = new THREE.BoxGeometry(w, h, d);
  if (tile) {
    const uv = g.attributes.uv;
    const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
    for (let f = 0; f < 6; f++) for (let v = 0; v < 4; v++) {
      const i = f * 4 + v;
      uv.setXY(i, uv.getX(i) * dims[f][0] / tile, uv.getY(i) * dims[f][1] / tile);
    }
  }
  return g;
}
const box = (p, w, h, d, x, y, z, mat) => add(p, boxGeo(w, h, d, mat.userData.tile), mat, x, y, z);
const rbox = (p, w, h, d, x, y, z, mat, r = 0.06) =>
  add(p, new RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 2.1, h / 2.1, d / 2.1)), mat, x, y, z);

function cyl(p, rt, rb, h, x, y, z, mat, axis = 'y', seg = 16) {
  const m = add(p, new THREE.CylinderGeometry(rt, rb, h, seg), mat, x, y, z);
  if (axis === 'x') m.rotation.z = Math.PI / 2;
  if (axis === 'z') m.rotation.x = Math.PI / 2;
  return m;
}

/** Round or square bar between two points. */
function bar(p, a, b, r, mat, seg = 8) {
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A);
  const m = add(p, new THREE.CylinderGeometry(r, r, d.length(), seg), mat);
  m.position.copy(A).add(B).multiplyScalar(0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
  return m;
}

function group(parent, x = 0, y = 0, z = 0, ry = 0, name = '') {
  const g = new THREE.Group();
  g.position.set(x, y, z); g.rotation.y = ry; g.name = name;
  parent.add(g);
  return g;
}

/** Merge static meshes by material to keep draw calls low. */
function bake(g) {
  g.updateMatrixWorld(true);
  const inv = g.matrixWorld.clone().invert(), buckets = new Map(), old = [];
  g.traverse(o => {
    if (!o.isMesh || o.isInstancedMesh) return;
    const geo = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    geo.applyMatrix4(inv.clone().multiply(o.matrixWorld));
    if (!buckets.has(o.material)) buckets.set(o.material, []);
    buckets.get(o.material).push(geo);
    old.push(o);
  });
  old.forEach(o => { o.removeFromParent(); o.geometry.dispose(); });
  for (const [mat, list] of buckets) {
    add(g, mergeGeometries(list, false), mat);
    list.forEach(x => x.dispose());
  }
}

/* ====================================================================
   3. MAIN FACTORY
   ==================================================================== */
export function createBuilding(scene, materials = {}, options = {}) {
  const { position = new THREE.Vector3(), rotationY = 0, includeTrees = true, includeGround = true } = options;
  const M = { ...createMaterials(), ...materials };

  const root = new THREE.Group();
  root.name = 'ParkMaintenanceSheds';
  const shell = group(root, 0, 0, 0, 0, 'shell');
  const detail = group(root, 0, 0, 0, 0, 'detail');
  const floors = group(root, 0, 0, 0, 0, 'walkables');
  const doorsG = group(root, 0, 0, 0, 0, 'doors');
  const pickG = group(root, 0, 0, 0, 0, 'pickables');
  const lightsIn = group(root, 0, 0, 0, 0, 'interiorLights');
  const lightsOut = group(root, 0, 0, 0, 0, 'exteriorLights');

  const localBoxes = [], colliders = [], walkables = [], doors = [], pickables = [];

  const collide = (x0, y0, z0, x1, y1, z1) => {
    localBoxes.push(new THREE.Box3(new THREE.Vector3(x0, y0, z0), new THREE.Vector3(x1, y1, z1)));
    colliders.push(new THREE.Box3());
  };
  const solid = (p, w, h, d, x, y, z, mat) => {
    collide(x - w / 2, y - h / 2, z - d / 2, x + w / 2, y + h / 2, z + d / 2);
    return box(p, w, h, d, x, y, z, mat);
  };
  const collideObject = o => {
    o.updateMatrixWorld(true);
    const b = new THREE.Box3().setFromObject(o);
    collide(b.min.x, b.min.y, b.min.z, b.max.x, b.max.y, b.max.z);
  };
  const floor = (w, d, x, top, z, mat) => {
    const m = box(floors, w, 0.12, d, x, top - 0.06, z, mat);
    m.userData.walkable = true; walkables.push(m);
    return m;
  };
  const ramp = (x, z, w, dirZ) => {
    const m = floor(w, 0.92, x, 0.06, z + dirZ * 0.45, M.concrete);
    m.rotation.x = dirZ * Math.atan(0.12 / 0.9);
  };

  /* ---------------- walls with real openings ---------------- */
  function wall({ axis, at, from, to, h, out, openings = [], inner = M.liner }) {
    const T = 0.18;
    const seg = (a, b, y0, y1) => {
      if (b - a < 0.01 || y1 - y0 < 0.01) return;
      const len = b - a, mid = (a + b) / 2, hh = y1 - y0, y = (y0 + y1) / 2;
      for (const [off, mat] of [[out * T / 4, M.siding], [-out * T / 4, inner]]) {
        if (axis === 'x') box(shell, len, hh, T / 2, mid, y, at + off, mat);
        else box(shell, T / 2, hh, len, at + off, y, mid, mat);
      }
      if (y0 < 2.2) {
        if (axis === 'x') collide(a, y0, at - T / 2, b, y1, at + T / 2);
        else collide(at - T / 2, y0, a, at + T / 2, y1, b);
      }
      // raised exterior ribs give true silhouette relief
      for (let p = Math.ceil(a / 0.5) * 0.5; p < b - 0.03; p += 0.5) {
        const o = at + out * (T / 2 + 0.012);
        if (axis === 'x') box(detail, 0.055, hh, 0.028, p, y, o, M.siding);
        else box(detail, 0.028, hh, 0.055, o, y, p, M.siding);
      }
      if (y0 === 0) {                        // concrete stem-wall base
        const o = at + out * (T / 2 + 0.03);
        if (axis === 'x') box(detail, len, 0.28, 0.07, mid, 0.14, o, M.concrete);
        else box(detail, 0.07, 0.28, len, o, 0.14, mid, M.concrete);
      }
    };
    let cursor = from;
    for (const o of [...openings].sort((p, q) => p.c - q.c)) {
      const a = o.c - o.w / 2, b = o.c + o.w / 2, sill = o.sill || 0;
      seg(cursor, a, 0, h);
      seg(a, b, 0, sill);
      seg(a, b, sill + o.h, h);
      // jambs, head, sill
      const jamb = (p, y, len, tall, mat = M.trim) => axis === 'x'
        ? box(detail, len, tall, T + 0.08, p, y, at, mat)
        : box(detail, T + 0.08, tall, len, at, y, p, mat);
      jamb(a - 0.035, sill + o.h / 2, 0.07, o.h);
      jamb(b + 0.035, sill + o.h / 2, 0.07, o.h);
      jamb(o.c, sill + o.h + 0.05, o.w + 0.22, 0.1);
      if (o.window) {
        jamb(o.c, sill - 0.035, o.w + 0.24, 0.07, M.white);
        jamb(o.c, sill + o.h / 2, 0.045, o.h, M.white);
        if (axis === 'x') {
          box(detail, o.w, o.h, 0.015, o.c, sill + o.h / 2, at, M.glass);
          box(detail, o.w, 0.035, 0.06, o.c, sill + o.h / 2, at, M.white);
        } else {
          box(detail, 0.015, o.h, o.w, at, sill + o.h / 2, o.c, M.glass);
          box(detail, 0.06, 0.035, o.w, at, sill + o.h / 2, o.c, M.white);
        }
      }
      cursor = b;
    }
    seg(cursor, to, 0, h);
  }

  /* ---------------- gable roof, trusses, gutters ---------------- */
  function gableRoof({ cx, cz, w, d, h, rise, mat }) {
    const over = 0.45, a = Math.atan(rise / (d / 2));
    const run = d / 2 + over, L = run / Math.cos(a), W = w + over * 2;
    for (const s of [1, -1]) {
      const slope = group(shell, cx, h + rise - run / 2 * Math.tan(a) + 0.08, cz + s * run / 2);
      slope.rotation.x = s * a;
      box(slope, W, 0.06, L, 0, 0, 0, mat);
      box(slope, W - 0.9, 0.025, L - 0.55, 0, -0.06, -s * 0.2, M.liner);
      for (let x = -W / 2 + 0.05; x <= W / 2; x += 0.6) box(slope, 0.045, 0.055, L, x, 0.055, 0, mat);
      for (const x of [-W / 2, W / 2]) box(slope, 0.09, 0.17, L, x, -0.02, 0, M.trim);   // rake trim
      for (let z = -L / 2 + 0.5; z < L / 2; z += 1.2) box(slope, w - 0.3, 0.09, 0.07, 0, -0.12, z, M.steel);

      const ez = cz + s * (run + 0.06), ey = h + rise - run * Math.tan(a) + 0.02;
      box(detail, W, 0.13, 0.16, cx, ey, ez, M.trim);                                 // gutter
      for (const x of [cx - w / 2 + 0.06, cx + w / 2 - 0.06]) {                        // downspouts
        const wz = cz + s * (d / 2 + 0.17);
        bar(detail, [x, ey, ez], [x, ey - 0.4, wz], 0.055, M.trim);
        bar(detail, [x, ey - 0.4, wz], [x, 0.3, wz], 0.055, M.trim);
        bar(detail, [x, 0.3, wz], [x, 0.08, wz + s * 0.3], 0.055, M.trim);
        for (const y of [1, 2.6]) box(detail, 0.17, 0.04, 0.14, x, y, wz, M.steel);
      }
    }
    box(detail, W + 0.02, 0.07, 0.42, cx, h + rise + 0.19, cz, M.trim);                // ridge cap
    for (const x of [-w / 4, w / 4]) {                                                 // turbine vents
      const y = h + rise + 0.2;
      cyl(detail, 0.18, 0.22, 0.3, cx + x, y + 0.12, cz, M.steel);
      for (let i = 0; i < 16; i++) {
        const t = i / 16 * Math.PI * 2;
        const f = box(detail, 0.025, 0.24, 0.11, cx + x + Math.cos(t) * 0.24, y + 0.36, cz + Math.sin(t) * 0.24, M.steel);
        f.rotation.y = -t + 0.5;
      }
      cyl(detail, 0.06, 0.28, 0.14, cx + x, y + 0.54, cz, M.steel);
    }
    // gable end infill (both ends)
    for (const s of [-1, 1]) {
      const sh = new THREE.Shape();
      sh.moveTo(-d / 2, 0); sh.lineTo(d / 2, 0); sh.lineTo(0, rise); sh.closePath();
      const geo = new THREE.ExtrudeGeometry(sh, { depth: 0.16, bevelEnabled: false });
      geo.translate(0, 0, -0.08);
      const uv = geo.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / 2, uv.getY(i) / 2);
      add(shell, geo, M.siding, cx + s * w / 2, h, cz).rotation.y = Math.PI / 2;
      // louvred gable vent
      const vx = cx + s * (w / 2 + 0.11), vy = h + rise * 0.42;
      box(detail, 0.04, 0.55, 0.8, vx, vy, cz, M.black);
      for (let i = 0; i < 6; i++) box(detail, 0.09, 0.035, 0.82, vx, vy - 0.22 + i * 0.09, cz, M.trim).rotation.z = -s * 0.45;
    }
    // interior steel trusses
    for (let x = cx - w / 2 + 3; x < cx + w / 2 - 1; x += 3) {
      const z0 = cz - d / 2 + 0.1, z1 = cz + d / 2 - 0.1;
      bar(detail, [x, h - 0.08, z0], [x, h - 0.08, z1], 0.045, M.rust);
      bar(detail, [x, h - 0.08, z0], [x, h + rise - 0.15, cz], 0.045, M.rust);
      bar(detail, [x, h - 0.08, z1], [x, h + rise - 0.15, cz], 0.045, M.rust);
      for (let i = 1; i < 6; i++) {
        const z = z0 + (z1 - z0) * i / 6, top = h + (rise - 0.15) * (1 - Math.abs(z - cz) / (d / 2));
        bar(detail, [x, h - 0.08, z], [x, top, z], 0.025, M.rust, 6);
        bar(detail, [x, h - 0.08, z], [x, top, z + (z < cz ? 1 : -1) * (d / 6)], 0.02, M.rust, 6);
      }
    }
  }

  /* ---------------- doors ---------------- */
  function swingDoor({ x, z, ry = 0, w = 1, h = 2.2, mat = M.white, swing = -1.8 }) {
    const pivot = group(doorsG, x, 0, z, ry);
    pivot.translateX(-w / 2);
    const leaf = group(pivot);
    pivot.userData.interactive = 'door';
    box(leaf, w - 0.03, 0.9, 0.06, w / 2, 0.6, 0, mat);                 // lower panel
    box(leaf, w - 0.03, 0.55, 0.06, w / 2, h - 0.3, 0, mat);
    for (const px of [0.13, w - 0.13]) box(leaf, 0.23, 0.9, 0.06, px, 1.48, 0, mat);
    box(leaf, w - 0.46, 0.88, 0.012, w / 2, 1.48, 0, M.glass);
    for (const s of [-1, 1]) {
      box(leaf, w - 0.2, 0.22, 0.008, w / 2, 0.32, s * 0.034, M.steel); // kick plate
      cyl(leaf, 0.035, 0.035, 0.05, w - 0.13, 1.05, s * 0.055, M.steel, 'z');
      box(leaf, 0.16, 0.028, 0.028, w - 0.19, 1.05, s * 0.09, M.steel);
    }
    for (const y of [0.35, 1.15, 1.95]) cyl(leaf, 0.022, 0.022, 0.13, 0.01, y, 0, M.steel);
    const col = new THREE.Box3();
    colliders.push(col); localBoxes.push(null);
    const d = { object: pivot, open: 0, target: 0, collider: col,
      apply(t) { leaf.rotation.y = swing * t; },
      refresh() { root.updateMatrixWorld(true); col.setFromObject(leaf); } };
    pivot.userData.door = d; doors.push(d);
    return d;
  }

  function rollDoor({ x, z, w, h, open = 0, mat = M.white }) {
    const g = group(doorsG, x, 0, z);
    g.userData.interactive = 'door';
    const slats = [], n = Math.round(h / 0.2), sh = h / n;
    for (let i = 0; i < n; i++) {
      const s = group(g, 0, sh * (i + 0.5));
      rbox(s, w - 0.04, sh - 0.012, 0.055, 0, 0, 0, mat, 0.02);
      box(s, w - 0.04, 0.035, 0.02, 0, 0.02, 0.033, mat);
      if (i === 0) {
        box(s, w, 0.09, 0.09, 0, -sh / 2 + 0.05, 0, M.steel);
        box(s, 0.3, 0.035, 0.05, 0, 0, 0.07, M.black);
      }
      slats.push(s);
    }
    // tracks, drum, hood and wall push-button (lets you close an open door)
    for (const s of [-1, 1]) box(detail, 0.09, h, 0.13, x + s * (w / 2 + 0.02), h / 2, z - 0.03, M.steel);
    cyl(detail, 0.21, 0.21, w + 0.1, x, h + 0.25, z - 0.3, M.steel, 'x');
    box(detail, w + 0.3, 0.42, 0.16, x, h + 0.3, z + 0.14, M.trim);
    const btn = group(g, w / 2 + 0.34, 1.3, 0.15);
    rbox(btn, 0.18, 0.3, 0.08, 0, 0, 0, M.yellow, 0.02);
    cyl(btn, 0.032, 0.032, 0.03, 0, 0.06, 0.05, M.green, 'z');
    cyl(btn, 0.032, 0.032, 0.03, 0, -0.06, 0.05, M.red, 'z');
    const closed = new THREE.Box3(new THREE.Vector3(x - w / 2, 0, z - 0.08), new THREE.Vector3(x + w / 2, h, z + 0.08));
    const col = new THREE.Box3();
    colliders.push(col); localBoxes.push(null);
    const d = { object: g, open, target: open, collider: col, speed: 0.45,
      apply(t) {
        slats.forEach((s, i) => {
          const y = sh * (i + 0.5) + t * (h - 0.35);
          s.position.y = y; s.visible = y < h;
        });
      },
      refresh() {
        root.updateMatrixWorld(true);
        if (this.open > 0.65) col.makeEmpty(); else col.copy(closed).applyMatrix4(root.matrixWorld);
      } };
    g.userData.door = d; doors.push(d);
    return d;
  }

  /* ================= SITE ================= */
  if (includeGround) {
    const g1 = floor(64, 56, 0, -0.01, 0, M.grass);
    g1.castShadow = false;
  }
  floor(47.6, 39.6, 0, 0.012, 0, M.gravel).castShadow = false;
  for (let i = 0; i < 1500; i++) {                              // loose stones
    const s = add(detail, new THREE.DodecahedronGeometry(rnd(0.015, 0.055), 0), M.stone,
      rnd(-23, 23), 0.025, rnd(-19, 19));
    s.scale.y = 0.55;
  }
  const rutMat = new THREE.MeshStandardMaterial({ color: 0x4f4032, transparent: true, opacity: 0.2, depthWrite: false, roughness: 1 });
  for (const off of [-0.75, 0.75]) {                            // tyre tracks from gate to sheds
    for (const [end, bend] of [[[-9, -1], -3], [[11, -5], 4]]) {
      const curve = new THREE.QuadraticBezierCurve3(
        new THREE.Vector3(-11 + off, 0, 20), new THREE.Vector3(bend + off, 0, 7), new THREE.Vector3(end[0] + off, 0, end[1]));
      const pts = curve.getPoints(50);
      for (let i = 0; i < 50; i++) {
        const a = pts[i], b = pts[i + 1];
        const m = add(detail, new THREE.PlaneGeometry(0.38, a.distanceTo(b)), rutMat, (a.x + b.x) / 2, 0.02, (a.z + b.z) / 2);
        m.rotation.set(-Math.PI / 2, 0, Math.atan2(b.x - a.x, b.z - a.z));
      }
    }
  }

  /* ================= SHED A : workshop ================= */
  floor(18, 10, -12, 0.12, -8, M.concrete);
  wall({ axis: 'x', at: -3, from: -21, to: -3, h: 4.2, out: 1, openings: [
    { c: -19.6, w: 1.05, h: 2.25 }, { c: -16, w: 3.2, h: 3.4 }, { c: -10.6, w: 3.6, h: 3.5 }, { c: -6, w: 3.6, h: 3.5 }] });
  wall({ axis: 'x', at: -13, from: -21, to: -3, h: 4.2, out: -1, openings: [
    { c: -19.5, w: 1.4, h: 1.1, sill: 1.1, window: true }, { c: -13, w: 1.6, h: 0.9, sill: 2.2, window: true },
    { c: -8, w: 1.6, h: 0.9, sill: 2.2, window: true }, { c: -4.6, w: 1.05, h: 2.25 }] });
  wall({ axis: 'z', at: -21, from: -13, to: -3, h: 4.2, out: -1, openings: [
    { c: -10.4, w: 1.3, h: 1.1, sill: 1.1, window: true }, { c: -5.8, w: 1.3, h: 1.1, sill: 1.1, window: true }] });
  wall({ axis: 'z', at: -3, from: -13, to: -3, h: 4.2, out: 1, openings: [
    { c: -8, w: 1.6, h: 1, sill: 1.6, window: true }] });
  wall({ axis: 'z', at: -18, from: -12.9, to: -3.1, h: 3, out: 1, inner: M.liner, openings: [
    { c: -6, w: 1.05, h: 2.25 }, { c: -9.8, w: 1.8, h: 1, sill: 1.2, window: true }] });
  box(shell, 3, 0.1, 9.8, -19.5, 3.05, -8, M.wood);              // office ceiling / loft deck
  gableRoof({ cx: -12, cz: -8, w: 18, d: 10, h: 4.2, rise: 1.6, mat: M.roofLight });
  for (const x of [-21, -3]) for (const z of [-13, -3]) box(detail, 0.26, 4.2, 0.26, x, 2.1, z, M.trim);

  swingDoor({ x: -19.6, z: -3, w: 1.05, swing: 1.8 });
  swingDoor({ x: -4.6, z: -13, w: 1.05, swing: -1.8 });
  swingDoor({ x: -18, z: -6, ry: Math.PI / 2, w: 1.05, mat: M.trim, swing: -1.7 });
  rollDoor({ x: -16, z: -2.95, w: 3.2, h: 3.4, open: 0 });
  rollDoor({ x: -10.6, z: -2.95, w: 3.6, h: 3.5, open: 1 });
  rollDoor({ x: -6, z: -2.95, w: 3.6, h: 3.5, open: 1 });
  for (const x of [-16, -10.6, -6]) ramp(x, -2.9, 3.6, 1);
  ramp(-19.6, -2.9, 1.3, 1);
  ramp(-4.6, -13.1, 1.3, -1);

  /* ---- office furniture ---- */
  solid(detail, 0.8, 0.07, 1.8, -20.45, 0.88, -10.4, M.wood);
  for (const z of [-11.2, -9.6]) box(detail, 0.7, 0.73, 0.06, -20.45, 0.48, z, M.steel);
  rbox(detail, 0.05, 0.42, 0.66, -20.65, 1.26, -10.4, M.black, 0.02);
  box(detail, 0.008, 0.36, 0.6, -20.62, 1.26, -10.4, M.screen);
  box(detail, 0.04, 0.16, 0.06, -20.65, 0.99, -10.4, M.black);
  box(detail, 0.18, 0.025, 0.46, -20.3, 0.93, -10.4, M.black);
  cyl(detail, 0.045, 0.04, 0.11, -20.3, 0.97, -9.75, M.red);
  for (let i = 0; i < 3; i++) {                                  // filing cabinets
    const z = -12.55 + i * 0.55;
    solid(detail, 0.55, 1.35, 0.5, -18.45, 0.8, z, M.steel);
    for (let k = 0; k < 4; k++) box(detail, 0.02, 0.025, 0.2, -18.74, 0.35 + k * 0.32, z, M.black);
  }
  box(detail, 0.04, 0.9, 1.5, -20.88, 2.25, -8.1, M.white);      // whiteboard
  for (let i = 0; i < 6; i++) box(detail, 0.008, 0.02, rnd(0.4, 1.2), -20.85, 1.95 + i * 0.11, -8.1, M.blue);
  solid(detail, 0.55, 1.1, 0.55, -20.55, 0.67, -4, M.white);     // fridge
  box(detail, 0.03, 0.5, 0.04, -20.26, 0.9, -3.85, M.steel);

  /* ---- workshop furniture ---- */
  solid(detail, 5.2, 0.1, 0.8, -14.6, 1.0, -12.45, M.wood);
  for (let x = -17.1; x <= -12; x += 1.25) for (const z of [-12.8, -12.15]) box(detail, 0.07, 0.85, 0.07, x, 0.54, z, M.steel);
  box(detail, 5, 0.04, 0.65, -14.6, 0.4, -12.5, M.steel);
  box(detail, 5, 1.2, 0.04, -14.6, 1.85, -12.87, M.wood);        // pegboard + hanging tools
  for (let i = 0; i < 22; i++) {
    const x = -16.9 + i * 0.215, L = rnd(0.25, 0.6);
    box(detail, 0.035, L, 0.025, x, 2.3 - L / 2, -12.82, M.steel);
    if (i % 3 === 0) box(detail, 0.17, 0.09, 0.06, x, 2.3 - L, -12.81, M.black);
    else if (i % 3 === 1) add(detail, new THREE.TorusGeometry(0.055, 0.016, 6, 14, 5), M.steel, x, 2.3 - L, -12.82);
    else box(detail, 0.055, 0.14, 0.045, x, 2.3 - L, -12.82, M.red);
  }
  box(detail, 0.3, 0.18, 0.18, -12.6, 1.14, -12.35, M.blue);     // bench vise
  cyl(detail, 0.12, 0.12, 0.3, -16.6, 1.16, -12.35, M.black, 'x'); // bench grinder
  for (const s of [-1, 1]) cyl(detail, 0.14, 0.14, 0.04, -16.6 + s * 0.18, 1.16, -12.35, M.stone, 'x');
  for (const x of [-10.9, -9.9]) {                               // rolling tool chests
    solid(detail, 0.9, 1.05, 0.55, x, 0.77, -12.5, M.red);
    for (let k = 0; k < 6; k++) box(detail, 0.74, 0.025, 0.035, x, 0.42 + k * 0.155, -12.2, M.steel);
    for (const sx of [-0.35, 0.35]) cyl(detail, 0.08, 0.08, 0.07, x + sx, 0.2, -12.35, M.tire, 'x');
  }
  function shelving(x, z, len) {                                  // runs along Z
    collide(x - 0.35, 0, z - len / 2, x + 0.35, 2.6, z + len / 2);
    for (const sx of [-0.32, 0.32]) for (const sz of [-len / 2, 0, len / 2]) box(detail, 0.06, 2.6, 0.06, x + sx, 1.42, z + sz, M.blue);
    for (let k = 0; k < 4; k++) {
      const y = 0.35 + k * 0.7;
      box(detail, 0.7, 0.05, len, x, y, z, M.orange);
      for (let p = -len / 2 + 0.35; p < len / 2 - 0.2; p += 0.6) {
        const h = rnd(0.2, 0.5), kind = (rnd() * 3) | 0;
        if (kind === 2) cyl(detail, 0.17, 0.15, h, x, y + h / 2 + 0.03, z + p, rnd() > 0.5 ? M.white : M.green);
        else rbox(detail, 0.55, h, rnd(0.3, 0.5), x, y + h / 2 + 0.03, z + p, kind ? M.cardboard : M.blue, 0.025);
      }
    }
  }
  shelving(-3.55, -10.8, 3.4);
  for (let i = 0; i < 4; i++) {                                  // lockers on office partition
    const z = -12.4 + i * 0.52;
    solid(detail, 0.45, 2, 0.5, -17.65, 1.12, z, M.steel);
    for (let k = 0; k < 4; k++) box(detail, 0.01, 0.02, 0.28, -17.42, 1.75 + k * 0.06, z, M.black);
    box(detail, 0.03, 0.14, 0.03, -17.41, 1.15, z + 0.17, M.black);
  }
  // air compressor
  cyl(detail, 0.34, 0.34, 1.3, -8, 0.6, -12.35, M.red, 'x');
  rbox(detail, 0.5, 0.4, 0.35, -8.1, 1.13, -12.35, M.black);
  cyl(detail, 0.2, 0.2, 0.08, -7.6, 1.15, -12.35, M.steel, 'x');
  bar(detail, [-8, 1.3, -12.35], [-8, 2.4, -12.85], 0.02, M.black);
  collide(-8.7, 0, -12.75, -7.3, 1.35, -11.95);
  // two-post vehicle lift in bay 2
  for (const x of [-12.2, -9]) {
    solid(detail, 0.24, 3.1, 0.3, x, 1.67, -8, M.blue);
    box(detail, 0.55, 0.06, 0.6, x, 0.15, -8, M.steel);
    for (const s of [-1, 1]) bar(detail, [x, 0.35, -8], [x + (x < -10.6 ? 0.9 : -0.9), 0.35, -8 + s * 0.75], 0.055, M.yellow);
  }
  // tyre rack on office wall
  for (let i = 0; i < 5; i++) for (const y of [1.5, 2.35]) {
    const t = add(detail, new THREE.TorusGeometry(0.28, 0.13, 10, 24), M.tire, -17.6, y, -9.6 + i * 0.3);
    t.scale.z = 0.95;
  }
  box(detail, 0.7, 0.06, 1.9, -17.6, 1.06, -9, M.steel);
  box(detail, 0.7, 0.06, 1.9, -17.6, 1.92, -9, M.steel);

  /* ================= SHED B : open equipment barn ================= */
  floor(18, 9, 10, 0.12, -12.5, M.concrete);
  ramp(10, -8, 18, 1);
  wall({ axis: 'x', at: -17, from: 1, to: 19, h: 4, out: -1, inner: M.siding });
  wall({ axis: 'z', at: 1, from: -17, to: -8, h: 4, out: -1, openings: [{ c: -10.5, w: 1.05, h: 2.25 }] });
  wall({ axis: 'z', at: 19, from: -17, to: -8, h: 4, out: 1, openings: [{ c: -12.5, w: 1.6, h: 1, sill: 1.5, window: true }] });
  swingDoor({ x: 1, z: -10.5, ry: Math.PI / 2, w: 1.05, swing: -1.8 });
  gableRoof({ cx: 10, cz: -12.5, w: 18, d: 9, h: 4, rise: 1.3, mat: M.roofDark });
  box(detail, 18.3, 0.34, 0.24, 10, 3.85, -8, M.trim);           // front header beam
  for (let i = 0; i <= 4; i++) {
    const x = 1 + i * 4.5;
    solid(detail, 0.24, 4, 0.24, x, 2, -8, M.trim);
    box(detail, 0.34, 0.5, 0.34, x, 0.25, -8, M.concrete);
    for (const s of [-1, 1]) if (x + s > 1 && x + s < 19) bar(detail, [x, 3, -8], [x + s * 0.75, 3.75, -8], 0.055, M.trim);
    if (i > 0 && i < 4) solid(detail, 0.16, 4, 0.16, x, 2, -16.75, M.rust);
  }
  shelving(1.55, -15, 3.2);
  shelving(18.45, -15, 3.2);
  for (let x = 2.8; x < 17.5; x += 0.32) {                       // long-handled tools on back wall
    if (rnd() < 0.4) continue;
    bar(detail, [x, 0.6, -16.62], [x, 2.15, -16.87], 0.022, M.wood, 6);
    box(detail, rnd(0.14, 0.34), 0.2, 0.05, x, 0.55, -16.6, rnd() > 0.5 ? M.steel : M.rust);
  }
  box(detail, 16, 0.1, 0.06, 10, 2.05, -16.88, M.wood);

  /* ================= VEHICLES & EQUIPMENT ================= */
  function wheel(p, x, y, z, r, w, rim = M.white) {
    cyl(p, r * 0.93, r * 0.93, w, x, y, z, M.tire, 'z', 28);
    for (const s of [-1, 1]) {
      add(p, new THREE.TorusGeometry(r * 0.83, r * 0.13, 8, 28), M.tire, x, y, z + s * w * 0.4);
      cyl(p, r * 0.52, r * 0.52, 0.04, x, y, z + s * (w / 2 + 0.015), rim, 'z', 20);
      cyl(p, r * 0.18, r * 0.22, 0.09, x, y, z + s * (w / 2 + 0.05), M.steel, 'z', 12);
      for (let i = 0; i < 6; i++) {
        const t = i / 6 * Math.PI * 2;
        cyl(p, 0.018, 0.018, 0.05, x + Math.cos(t) * r * 0.34, y + Math.sin(t) * r * 0.34, z + s * (w / 2 + 0.045), M.steel, 'z', 6);
      }
    }
    for (let i = 0; i < 22; i++) {                                // tread lugs
      const t = i / 22 * Math.PI * 2;
      const l = box(p, r * 0.11, r * 0.1, w * 0.9, x + Math.cos(t) * r * 0.95, y + Math.sin(t) * r * 0.95, z, M.tire);
      l.rotation.z = t;
    }
  }

  function vehicle(x, z, ry, build) {
    const g = group(detail, x, 0, z, ry);
    build(g);
    collideObject(g);
  }

  const tractor = (body, loader) => g => {
    rbox(g, 1.7, 0.32, 0.72, 0.1, 0.68, 0, M.black);
    rbox(g, 1.15, 0.52, 0.78, 0.68, 1.05, 0, body, 0.17);        // hood
    box(g, 0.04, 0.36, 0.6, 1.27, 1.03, 0, M.black);
    for (let i = 0; i < 7; i++) box(g, 0.025, 0.02, 0.58, 1.3, 0.89 + i * 0.047, 0, M.steel);
    for (const s of [-1, 1]) {
      cyl(g, 0.07, 0.07, 0.04, 1.27, 1.26, s * 0.25, M.white, 'x');
      wheel(g, -0.6, 0.68, s * 0.72, 0.68, 0.4, M.yellow);
      wheel(g, 0.95, 0.38, s * 0.62, 0.38, 0.25, M.yellow);
      rbox(g, 1.05, 0.12, 0.46, -0.62, 1.42, s * 0.67, body, 0.05);
      bar(g, [-1.02, 1.2, s * 0.42], [-1.02, 2.45, s * 0.42], 0.04, M.black); // ROPS
      box(g, 0.3, 0.06, 0.24, 0, 0.52, s * 0.52, M.black);
    }
    bar(g, [-1.02, 2.45, -0.42], [-1.02, 2.45, 0.42], 0.04, M.black);
    rbox(g, 0.45, 0.12, 0.46, -0.62, 1.12, 0, M.seat);
    rbox(g, 0.14, 0.55, 0.46, -0.85, 1.42, 0, M.seat);
    bar(g, [0.1, 0.85, 0], [-0.18, 1.5, 0], 0.035, M.black);
    add(g, new THREE.TorusGeometry(0.2, 0.025, 8, 24), M.black, -0.19, 1.52, 0).rotation.set(0, Math.PI / 2, 0);
    bar(g, [0.35, 1.25, 0.28], [0.35, 2.05, 0.28], 0.045, M.rust);
    if (loader) {
      for (const s of [-1, 1]) {
        bar(g, [-0.1, 1.35, s * 0.52], [1.15, 1.25, s * 0.55], 0.065, body);
        bar(g, [1.15, 1.25, s * 0.55], [1.95, 0.45, s * 0.55], 0.065, body);
        bar(g, [0.1, 0.8, s * 0.52], [1.05, 1.22, s * 0.54], 0.035, M.steel);
      }
      box(g, 0.06, 0.55, 1.55, 1.93, 0.4, 0, body);
      box(g, 0.55, 0.05, 1.55, 2.2, 0.14, 0, M.black);
      for (const s of [-1, 1]) box(g, 0.55, 0.36, 0.05, 2.2, 0.32, s * 0.78, body);
    }
  };

  const mower = body => g => {
    rbox(g, 1.9, 0.18, 1.55, 0.25, 0.33, 0, body, 0.08);         // cutting deck
    rbox(g, 1.0, 0.45, 0.9, -0.55, 0.72, 0, body, 0.12);
    rbox(g, 0.55, 0.3, 0.6, -0.85, 1.05, 0, M.black, 0.08);
    rbox(g, 0.42, 0.12, 0.45, -0.18, 1.04, 0, M.seat);
    rbox(g, 0.12, 0.52, 0.45, -0.4, 1.32, 0, M.seat);
    for (const s of [-1, 1]) {
      wheel(g, -0.55, 0.42, s * 0.64, 0.42, 0.28);
      wheel(g, 0.95, 0.22, s * 0.56, 0.22, 0.16);
      bar(g, [0.05, 0.85, s * 0.35], [0.3, 1.35, s * 0.23], 0.027, M.black);
      bar(g, [-0.7, 0.9, s * 0.45], [-0.7, 1.95, s * 0.45], 0.032, M.black);
    }
    bar(g, [-0.7, 1.95, -0.45], [-0.7, 1.95, 0.45], 0.032, M.black);
  };

  const utv = g => {
    rbox(g, 2.5, 0.38, 1.35, 0, 0.68, 0, M.green, 0.14);
    rbox(g, 0.65, 0.35, 1.3, 0.95, 0.98, 0, M.green, 0.14);
    rbox(g, 0.9, 0.34, 1.4, -0.82, 1.0, 0, M.green, 0.04);
    box(g, 0.76, 0.02, 1.24, -0.82, 1.18, 0, M.black);
    rbox(g, 0.4, 0.16, 1.1, -0.1, 0.98, 0, M.seat);
    rbox(g, 0.12, 0.5, 1.1, -0.32, 1.3, 0, M.seat);
    for (const s of [-1, 1]) {
      for (const x of [-0.85, 0.85]) wheel(g, x, 0.38, s * 0.7, 0.38, 0.28, M.yellow);
      bar(g, [-0.38, 0.9, s * 0.62], [-0.38, 2.0, s * 0.62], 0.035, M.black);
      bar(g, [0.78, 1.05, s * 0.62], [0.5, 2.0, s * 0.62], 0.035, M.black);
      cyl(g, 0.085, 0.085, 0.04, 1.29, 0.98, s * 0.42, M.white, 'x');
    }
    rbox(g, 1.1, 0.08, 1.4, 0.05, 2.04, 0, M.black, 0.04);
  };

  const truck = dump => g => {
    for (const s of [-1, 1]) box(g, 5.3, 0.18, 0.14, -0.15, 0.7, s * 0.45, M.black);
    rbox(g, 1.25, 0.6, 2.0, 2.05, 1.02, 0, M.white, 0.2);        // hood
    rbox(g, 1.65, 0.55, 2.08, 0.65, 1.02, 0, M.white, 0.09);     // cab lower
    rbox(g, 1.4, 0.13, 1.98, 0.6, 2.13, 0, M.white, 0.06);       // roof
    for (const s of [-1, 1]) {
      for (const [a, b] of [[-0.06, -0.06], [1.4, 1.14], [0.62, 0.62]])
        bar(g, [a, 1.28, s * 0.99], [b, 2.1, s * 0.94], 0.045, M.white);
      box(g, 1.15, 0.68, 0.015, 0.58, 1.66, s * 0.95, M.glass);
      box(g, 0.14, 0.035, 0.03, 0.3, 1.18, s * 1.055, M.black);  // door handle
      box(g, 0.09, 0.28, 0.16, 1.35, 1.52, s * 1.18, M.black);   // mirror
      bar(g, [1.3, 1.35, s], [1.35, 1.45, s * 1.18], 0.018, M.black);
      cyl(g, 0.11, 0.11, 0.04, 2.69, 1.08, s * 0.7, M.white, 'x');
      box(g, 0.05, 0.22, 0.14, -2.86, 0.9, s * 0.92, M.red);
      for (const x of [2.0, -1.65]) {
        wheel(g, x, 0.46, s * 0.96, 0.46, 0.34, M.steel);
        add(g, new THREE.TorusGeometry(0.54, 0.07, 6, 20, Math.PI), M.black, x, 0.47, s * 1.04);
      }
    }
    const ws = box(g, 0.02, 0.86, 1.85, 1.27, 1.69, 0, M.glass);
    ws.rotation.z = 0.31;
    box(g, 0.04, 0.68, 1.85, -0.08, 1.64, 0, M.black);
    rbox(g, 0.45, 0.16, 1.7, 0.3, 1.32, 0, M.seat);
    box(g, 0.05, 0.32, 1.4, 2.7, 0.98, 0, M.black);              // grille
    for (let i = 0; i < 5; i++) box(g, 0.03, 0.025, 1.34, 2.73, 0.87 + i * 0.055, 0, M.steel);
    rbox(g, 0.22, 0.24, 2.14, 2.74, 0.64, 0, M.steel);           // bumpers
    rbox(g, 0.16, 0.16, 2.0, -2.9, 0.65, 0, M.steel);
    rbox(g, 0.35, 0.09, 0.9, 0.6, 2.25, 0, M.orange, 0.03);      // light bar
    const bedMat = dump ? M.green : M.white, hh = dump ? 0.85 : 0.52;
    box(g, 2.7, 0.08, 2.12, -1.52, 0.9, 0, bedMat);
    for (const s of [-1, 1]) {
      box(g, 2.7, hh, 0.09, -1.52, 0.93 + hh / 2, s * 1.04, bedMat);
      rbox(g, 2.74, 0.09, 0.15, -1.52, 0.95 + hh, s * 1.04, M.black, 0.03);
      if (dump) for (let x = -2.7; x < -0.3; x += 0.55) box(g, 0.07, hh, 0.05, x, 0.93 + hh / 2, s * 1.11, bedMat);
    }
    for (const x of [-2.83, -0.2]) box(g, 0.09, hh, 2.05, x, 0.93 + hh / 2, 0, bedMat);
    if (dump) {
      const pile = add(g, new THREE.ConeGeometry(0.95, 0.65, 18, 3), M.mulch, -1.52, 1.25, 0);
      pile.scale.x = 1.3;
    }
  };

  const rolloff = (mat, fill) => g => {
    box(g, 4.4, 0.12, 2.2, 0, 0.3, 0, M.rust);
    for (const s of [-1, 1]) {
      box(g, 4.4, 1.15, 0.1, 0, 0.93, s * 1.1, mat);
      rbox(g, 4.55, 0.14, 0.18, 0, 1.55, s * 1.1, M.rust, 0.03);
      for (let x = -2.1; x <= 2.11; x += 0.7) box(g, 0.1, 1.2, 0.09, x, 0.93, s * 1.18, mat);
      box(g, 0.1, 1.15, 2.2, s * 2.2, 0.93, 0, mat);
      for (const x of [-1.7, 1.7]) cyl(g, 0.17, 0.17, 0.2, x, 0.17, s * 0.85, M.black, 'z');
    }
    for (let i = 0; i < 130; i++) {
      const b = box(g, rnd(0.5, 1.2), rnd(0.05, 0.11), rnd(0.05, 0.13), rnd(-1.5, 1.5), rnd(0.45, 1.15), rnd(-0.85, 0.85), fill);
      b.rotation.set(rnd(-0.3, 0.3), rnd(0, 3.14), rnd(-0.3, 0.3));
    }
  };

  vehicle(-4.8, 6.5, -2.5, tractor(M.green, true));
  vehicle(0.4, 2, -2.1, tractor(M.red, false));
  vehicle(4, -2.2, -1.8, mower(M.red));
  vehicle(-7, 0.4, -0.3, mower(M.red));
  vehicle(-14.8, 1, 0.2, mower(M.green));
  vehicle(-19.3, -0.4, 0, utv);
  vehicle(5, 13, -0.6, utv);
  vehicle(14.5, -0.5, Math.PI, truck(false));
  vehicle(17.5, 3.6, Math.PI, truck(false));
  vehicle(15, 8, Math.PI, truck(true));
  vehicle(12.8, 13.6, 0.08, rolloff(M.rust, M.wood));
  vehicle(19.5, 15, -1.5, rolloff(M.green, M.bark));
  // equipment inside shed B (nose out) and shed A
  vehicle(3.25, -12.6, -Math.PI / 2, tractor(M.red, false));
  vehicle(7.75, -12.8, -Math.PI / 2, mower(M.red));
  vehicle(12.25, -12.6, -Math.PI / 2, tractor(M.green, false));
  vehicle(16.3, -12.6, -Math.PI / 2, tractor(M.red, true));
  vehicle(-6, -7.8, -Math.PI / 2, mower(M.green));

  /* ================= MATERIAL BINS & NURSERY STOCK ================= */
  function blockWall(x0, z0, x1, z1) {                            // interlocking concrete blocks
    const alongX = Math.abs(x1 - x0) > Math.abs(z1 - z0);
    const len = alongX ? Math.abs(x1 - x0) : Math.abs(z1 - z0), n = Math.round(len / 1.2), L = len / n;
    for (let row = 0; row < 2; row++) for (let i = 0; i < n; i++) {
      const t = Math.min(x0, x1) + L * (i + 0.5), u = Math.min(z0, z1) + L * (i + 0.5);
      rbox(detail, alongX ? L - 0.025 : 0.45, 0.48, alongX ? 0.45 : L - 0.025,
        alongX ? t : x0, 0.25 + row * 0.49, alongX ? z0 : u, M.concrete, 0.05);
    }
    collide(Math.min(x0, x1) - 0.22, 0, Math.min(z0, z1) - 0.22, Math.max(x0, x1) + 0.22, 0.98, Math.max(z0, z1) + 0.22);
  }
  blockWall(-22.8, 4, -22.8, 16);
  for (const z of [4, 8, 12, 16]) blockWall(-22.4, z, -16.4, z);
  function heap(x, z, rx, rz, h, mat) {
    const g = new THREE.SphereGeometry(1, 40, 18, 0, Math.PI * 2, 0, Math.PI / 2);
    const p = g.attributes.position, uv = g.attributes.uv;
    for (let i = 0; i < p.count; i++) {
      const x0 = p.getX(i), y = p.getY(i), z0 = p.getZ(i);
      const k = 1 + 0.07 * Math.sin(x0 * 11) * Math.cos(z0 * 9) + 0.04 * Math.sin((x0 + z0) * 23);
      p.setXYZ(i, x0 * rx, y * h * k, z0 * rz);
      uv.setXY(i, x0 * rx / 1.6, z0 * rz / 1.6);
    }
    g.computeVertexNormals();
    add(detail, g, mat, x, 0, z);
    collide(x - rx * 0.8, 0, z - rz * 0.8, x + rx * 0.8, h * 0.7, z + rz * 0.8);
  }
  heap(-19.6, 6, 2.7, 1.7, 1.2, M.mulch);
  heap(-19.6, 10, 2.7, 1.7, 1.1, M.soil);
  heap(-19.6, 14, 2.7, 1.7, 1.0, M.stone);

  const leafGeo = new THREE.IcosahedronGeometry(0.11, 0);
  for (let row = 0; row < 3; row++) for (let i = 0; i < 6; i++) {  // potted shrubs on pallets
    const x = -15 + i * 0.7, z = 16.4 + row * 0.75;
    cyl(detail, 0.22, 0.17, 0.35, x + 9, 0.34, z, M.black);
    cyl(detail, 0.2, 0.2, 0.02, x + 9, 0.52, z, M.soil);
    for (let k = 0; k < 18; k++) add(detail, leafGeo, M.leaf, x + 9 + rnd(-0.2, 0.2), rnd(0.55, 0.95), z + rnd(-0.2, 0.2));
  }
  for (let k = 0; k < 5; k++) box(detail, 4.4, 0.05, 0.38, -4.25, 0.14, 16.15 + k * 0.55, M.wood);
  for (let k = 0; k < 4; k++) box(detail, 0.14, 0.1, 2.6, -6.2 + k * 1.3, 0.06, 17.2, M.wood);
  collide(-6.5, 0, 16, -2, 0.9, 18.4);
  for (let k = 0; k < 7; k++) cyl(detail, 0.12, 0.12, 3, -21.8 + k * 0.01, 0.14 + (k % 3) * 0.21, -0.5 + (k % 4) * 0.25, M.wood, 'x');

  /* ================= FENCE, GATE, SIGN ================= */
  function meshPanel(p, len, h, x, y, z, ry) {
    const g = new THREE.PlaneGeometry(len, h), uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * len / 0.6, uv.getY(i) * h / 0.6);
    add(p, g, M.chain, x, y, z).rotation.y = ry;
  }
  function fence(x0, z0, x1, z1) {
    const len = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.ceil(len / 3));
    for (let i = 0; i <= n; i++) {
      const x = x0 + (x1 - x0) * i / n, z = z0 + (z1 - z0) * i / n;
      cyl(detail, 0.04, 0.04, 2, x, 1, z, M.steel);
      add(detail, new THREE.SphereGeometry(0.055, 8, 6), M.steel, x, 2.02, z);
    }
    for (const y of [0.15, 1.95]) bar(detail, [x0, y, z0], [x1, y, z1], 0.025, M.steel);
    meshPanel(detail, len, 1.8, (x0 + x1) / 2, 1.05, (z0 + z1) / 2, Math.atan2(-(z1 - z0), x1 - x0));
    collide(Math.min(x0, x1) - 0.05, 0, Math.min(z0, z1) - 0.05, Math.max(x0, x1) + 0.05, 2, Math.max(z0, z1) + 0.05);
  }
  fence(-24, -20, 24, -20); fence(-24, -20, -24, 20); fence(24, -20, 24, 20);
  fence(-24, 20, -14, 20); fence(-8, 20, 24, 20);

  function gateLeaf(hingeX, dir, swing) {
    const pivot = group(doorsG, hingeX, 0, 20), leaf = group(pivot);
    pivot.userData.interactive = 'door';
    for (const y of [0.18, 1.05, 1.9]) bar(leaf, [0, y, 0], [dir * 2.97, y, 0], 0.032, M.steel);
    for (const x of [0, 2.97]) bar(leaf, [dir * x, 0.18, 0], [dir * x, 1.9, 0], 0.035, M.steel);
    bar(leaf, [0, 0.18, 0], [dir * 2.97, 1.9, 0], 0.022, M.steel);
    meshPanel(leaf, 2.95, 1.72, dir * 1.49, 1.04, 0, 0);
    const col = new THREE.Box3();
    colliders.push(col); localBoxes.push(null);
    const d = { object: pivot, open: 1, target: 1, collider: col, speed: 0.6,
      apply(t) { leaf.rotation.y = swing * t; },
      refresh() { root.updateMatrixWorld(true); col.setFromObject(leaf); } };
    pivot.userData.door = d; doors.push(d);
  }
  gateLeaf(-14, 1, 1.75);
  gateLeaf(-8, -1, -1.75);

  const sign = new THREE.MeshStandardMaterial({ map: signTexture(['PARK MAINTENANCE', 'SHEDS'], '#234a2c', '#f2eedc'), roughness: 0.55 });
  for (const x of [-6.6, -3.4]) solid(detail, 0.14, 1.8, 0.14, x, 0.9, 20.5, M.wood);
  box(detail, 3.5, 1.5, 0.08, -5, 1.45, 20.55, M.wood);
  add(detail, new THREE.PlaneGeometry(3.3, 1.35), sign, -5, 1.45, 20.6);
  const danger = new THREE.MeshStandardMaterial({ map: signTexture(['AUTHORIZED', 'STAFF ONLY'], '#f1f0ea', '#a3241b'), roughness: 0.5 });
  add(detail, new THREE.PlaneGeometry(1, 0.5), danger, -18.35, 1.75, -2.86);

  // utilities: meter, panel, conduit, fuel tank
  rbox(detail, 0.18, 0.75, 0.55, -21.2, 1.5, -4, M.steel);
  cyl(detail, 0.13, 0.13, 0.1, -21.33, 1.65, -4, M.glass, 'x');
  bar(detail, [-21.18, 1.85, -4], [-21.18, 4, -4], 0.035, M.steel);
  bar(detail, [-21.18, 1.15, -4], [-21.18, 0, -4], 0.035, M.steel);
  cyl(detail, 0.65, 0.65, 2.4, 21.8, 1.05, -12.5, M.white, 'z', 28);
  for (const z of [-13.7, -11.3]) add(detail, new THREE.SphereGeometry(0.65, 24, 12), M.white, 21.8, 1.05, z).scale.z = 0.4;
  for (const z of [-13.3, -11.7]) box(detail, 1.1, 0.5, 0.2, 21.8, 0.25, z, M.concrete);
  cyl(detail, 0.1, 0.1, 0.2, 21.8, 1.78, -12.5, M.red);
  bar(detail, [21.3, 1.2, -11.4], [21, 0.4, -10.8], 0.03, M.black);
  collide(21.05, 0, -14, 22.55, 1.9, -11);

  /* ================= PICKABLE PROPS ================= */
  function prop(name, x, y, z, mass, build) {
    const g = group(pickG, x, y, z, rnd(-3, 3), name);
    build(g);
    g.userData.pickable = true;
    g.userData.mass = mass;
    pickables.push(g);
    return g;
  }
  const cone = g => {
    rbox(g, 0.42, 0.05, 0.42, 0, 0.025, 0, M.black, 0.02);
    cyl(g, 0.035, 0.17, 0.68, 0, 0.39, 0, M.orange);
    cyl(g, 0.085, 0.112, 0.12, 0, 0.43, 0, M.white);
  };
  const barrel = mat => g => {
    cyl(g, 0.3, 0.3, 0.9, 0, 0.45, 0, mat, 'y', 24);
    for (const y of [0.04, 0.31, 0.6, 0.87]) add(g, new THREE.TorusGeometry(0.303, 0.018, 8, 28), mat, 0, y, 0).rotation.x = Math.PI / 2;
    cyl(g, 0.045, 0.045, 0.03, 0.14, 0.915, 0, M.steel);
  };
  const crate = g => {
    box(g, 0.55, 0.55, 0.55, 0, 0.29, 0, M.wood);
    for (const s of [-1, 1]) for (const t of [-1, 1]) {
      box(g, 0.07, 0.59, 0.07, s * 0.27, 0.295, t * 0.27, M.wood);
      box(g, 0.56, 0.065, 0.065, 0, 0.29 + s * 0.26, t * 0.27, M.wood);
    }
  };
  const extinguisher = g => {
    cyl(g, 0.09, 0.09, 0.45, 0, 0.225, 0, M.red);
    add(g, new THREE.SphereGeometry(0.09, 16, 8), M.red, 0, 0.45, 0);
    cyl(g, 0.025, 0.025, 0.09, 0, 0.57, 0, M.steel);
    box(g, 0.14, 0.025, 0.03, 0.04, 0.62, 0, M.black);
    bar(g, [0.02, 0.57, 0], [0.11, 0.25, 0], 0.012, M.black);
  };
  const jerry = mat => g => {
    rbox(g, 0.34, 0.45, 0.17, 0, 0.23, 0, mat, 0.04);
    add(g, new THREE.TorusGeometry(0.08, 0.02, 8, 16, Math.PI), mat, -0.03, 0.455, 0);
    cyl(g, 0.028, 0.028, 0.08, 0.12, 0.49, 0, M.black);
  };
  const toolbox = g => {
    rbox(g, 0.5, 0.2, 0.23, 0, 0.1, 0, M.red, 0.03);
    rbox(g, 0.51, 0.05, 0.24, 0, 0.22, 0, M.black, 0.015);
    add(g, new THREE.TorusGeometry(0.1, 0.018, 8, 16, Math.PI), M.steel, 0, 0.245, 0);
  };
  const chair = g => {
    rbox(g, 0.45, 0.07, 0.45, 0, 0.47, 0, M.seat);
    rbox(g, 0.07, 0.45, 0.42, -0.21, 0.78, 0, M.seat);
    for (const x of [-0.18, 0.18]) for (const z of [-0.18, 0.18]) bar(g, [x, 0.45, z], [x * 1.15, 0.02, z * 1.15], 0.022, M.steel);
  };
  const bucket = g => {
    cyl(g, 0.17, 0.14, 0.35, 0, 0.175, 0, M.white);
    add(g, new THREE.TorusGeometry(0.17, 0.008, 6, 20, Math.PI), M.steel, 0, 0.34, 0);
  };
  for (const [x, z] of [[-13.2, -1.7], [-8.4, -1.6], [-3.6, -1.7], [2.2, 9], [3.4, 8.4], [11.8, 5]]) prop('cone', x, 0.02, z, 2, cone);
  [[-12.8, -4, M.blue], [-12.1, -3.9, M.blue], [-3.7, -4, M.red], [18.2, -8.8, M.blue], [-22, 2.2, M.rust]]
    .forEach(([x, z, m]) => prop('barrel', x, 0.12, z, 25, barrel(m)));
  for (const [x, y, z] of [[-4, 0.12, -6], [-4.05, 0.71, -6], [-4, 0.12, -6.7], [8, 0.12, -15.9], [8.65, 0.12, -15.9]]) prop('crate', x, y, z, 8, crate);
  for (const [x, z] of [[-17.3, -3.4], [-3.4, -9], [-20.6, -7.2], [1.4, -9.2]]) prop('extinguisher', x, 0.12, z, 6, extinguisher);
  prop('chair', -19.6, 0.12, -10.4, 5, chair);
  prop('chair', -19.2, 0.12, -4.4, 5, chair);
  for (const x of [-15.6, -14.4, -13.4]) prop('toolbox', x, 1.05, -12.35, 4, toolbox);
  prop('jerryCan', 2, 0.12, -16.2, 5, jerry(M.red));
  prop('jerryCan', 2.5, 0.12, -16.2, 5, jerry(M.yellow));
  prop('jerryCan', -12.9, 0.12, -11.4, 5, jerry(M.red));
  for (const [x, z] of [[-9, -11.5], [5.5, -15.8], [-16, 5.2]]) prop('bucket', x, 0.12, z, 1.5, bucket);

  /* ================= LIGHTING ================= */
  const inside = [], outside = [];
  function pointLight(parent, list, x, y, z, color, intensity, dist) {
    const l = new THREE.PointLight(color, intensity, dist, 2);
    l.position.set(x, y, z); parent.add(l);
    list.push({ light: l, base: intensity });
  }
  function highBay(x, y, z) {
    bar(detail, [x, y + 0.75, z], [x, y + 0.1, z], 0.012, M.black, 6);
    cyl(detail, 0.1, 0.3, 0.22, x, y, z, M.steel);
    cyl(detail, 0.24, 0.24, 0.03, x, y - 0.12, z, M.lampIn);
  }
  for (const x of [-15, -10.6, -6]) { highBay(x, 3.75, -8); pointLight(lightsIn, inside, x, 3.4, -8, 0xfff0d5, 35, 11); }
  box(detail, 0.35, 0.05, 1.4, -19.5, 2.96, -8, M.lampIn);
  pointLight(lightsIn, inside, -19.5, 2.6, -8, 0xfff4e0, 12, 6);
  for (const x of [5.5, 14.5]) {
    for (const dx of [-2.2, 2.2]) highBay(x + dx, 3.55, -12.5);
    pointLight(lightsIn, inside, x, 3.3, -12.2, 0xffedd0, 35, 11);
  }
  function wallPack(x, y, z, dz) {
    rbox(detail, 0.38, 0.22, 0.2, x, y, z, M.black);
    box(detail, 0.3, 0.03, 0.14, x, y - 0.12, z + dz * 0.02, M.lampOut);
    pointLight(lightsOut, outside, x, y - 0.3, z + dz * 0.45, 0xffbd70, 22, 13);
  }
  wallPack(-18.3, 3.3, -2.75, 1);
  wallPack(-8.3, 4, -2.75, 1);
  wallPack(5.5, 3.65, -7.8, 1);
  wallPack(14.5, 3.65, -7.8, 1);
  // yard floodlight pole
  cyl(detail, 0.09, 0.14, 7, 22.5, 3.5, 18, M.steel);
  collide(22.35, 0, 17.85, 22.65, 7, 18.15);
  box(detail, 0.7, 0.3, 0.4, 22.3, 7, 17.8, M.black);
  box(detail, 0.6, 0.04, 0.3, 22.3, 6.84, 17.8, M.lampOut);
  const flood = new THREE.SpotLight(0xffe2b0, 700, 50, 0.9, 0.5, 2);
  flood.position.set(22.2, 6.8, 17.7);
  flood.target.position.set(6, 0, 3);
  lightsOut.add(flood, flood.target);
  outside.push({ light: flood, base: 700 });
  // rotating amber warning beacon on shed A
  cyl(detail, 0.14, 0.14, 0.1, -3.4, 4.45, -2.8, M.black);
  cyl(detail, 0.09, 0.11, 0.17, -3.4, 4.58, -2.8, M.beacon);
  const beacon = new THREE.SpotLight(0xff8800, 80, 18, 0.5, 0.6, 2);
  beacon.position.set(-3.4, 4.62, -2.7);
  lightsOut.add(beacon, beacon.target);

  /* ================= TREE LINE ================= */
  if (includeTrees) {
    const [cv, c] = canvas(128);
    for (let i = 0; i < 90; i++) {
      c.fillStyle = `hsl(${rnd(80, 112)},${rnd(35, 55)}%,${rnd(22, 42)}%)`;
      c.beginPath(); c.ellipse(rnd(14, 114), rnd(14, 114), 11, 5, rnd(0, 3.14), 0, 7); c.fill();
    }
    const foliage = new THREE.MeshStandardMaterial({ map: toTexture(cv, true), alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.9 });
    const trees = group(root, 0, 0, 0, 0, 'trees');
    const card = new THREE.PlaneGeometry(1, 1), o = new THREE.Object3D();
    for (let t = 0; t < 30; t++) {
      const x = -30 + t * 2.1 + rnd(-1, 1), z = rnd(-27, -22.5), H = rnd(7, 11), pine = rnd() < 0.4;
      cyl(trees, 0.08, 0.28, H * 0.7, x, H * 0.35, z, M.bark, 'y', 9);
      const inst = new THREE.InstancedMesh(card, foliage, 550);
      for (let i = 0; i < 550; i++) {
        const a = rnd(0, 6.283);
        if (pine) {
          const v = rnd(), r = (1 - v) * H * 0.24 * Math.sqrt(rnd(0.15, 1));
          o.position.set(x + Math.cos(a) * r, H * 0.2 + v * H * 0.85, z + Math.sin(a) * r);
          o.scale.setScalar(rnd(0.55, 1) * (1.1 - v * 0.6));
        } else {
          const u = rnd(-1, 1), r = Math.cbrt(rnd(0.2, 1)), s = Math.sqrt(1 - u * u);
          o.position.set(x + Math.cos(a) * s * r * H * 0.28, H * 0.66 + u * r * H * 0.34, z + Math.sin(a) * s * r * H * 0.26);
          o.scale.setScalar(rnd(0.8, 1.5));
        }
        o.rotation.set(rnd(-1.2, 1.2), rnd(0, 6.283), rnd(-1, 1));
        o.updateMatrix();
        inst.setMatrixAt(i, o.matrix);
      }
      inst.castShadow = true;
      inst.computeBoundingSphere();
      trees.add(inst);
    }
  }

  /* ================= FINALISE ================= */
  bake(shell);
  bake(detail);

  root.position.copy(position);
  root.rotation.y = rotationY;
  scene.add(root);

  /** Call again if you move or rotate `root` after creation. */
  function refreshColliders() {
    root.updateMatrixWorld(true);
    localBoxes.forEach((b, i) => { if (b) colliders[i].copy(b).applyMatrix4(root.matrixWorld); });
    doors.forEach(d => d.refresh());
  }
  doors.forEach(d => d.apply(d.open));
  refreshColliders();

  const raycaster = new THREE.Raycaster();
  const centre = new THREE.Vector2();
  const isShown = o => { for (; o; o = o.parent) if (!o.visible) return false; return true; };

  /** Press E: toggles the door/gate the player is looking at. */
  function interact(camera, maxDist = 3.5) {
    raycaster.setFromCamera(centre, camera);
    raycaster.far = maxDist;
    const hit = raycaster.intersectObjects([shell, detail, doorsG], true).find(h => isShown(h.object));
    for (let o = hit?.object; o; o = o.parent) {
      if (o.userData.interactive === 'door') {
        o.userData.door.target = o.userData.door.target ? 0 : 1;
        return true;
      }
    }
    return false;
  }

  let clock = 0, night = 0;
  function update(dt) {
    clock += dt;
    for (const d of doors) {
      if (d.open === d.target) continue;
      const step = dt * (d.speed || 1.1);
      d.open = d.target > d.open ? Math.min(d.target, d.open + step) : Math.max(d.target, d.open - step);
      d.apply(d.open * d.open * (3 - 2 * d.open));
      d.refresh();
    }
    beacon.target.position.set(-3.4 + Math.cos(clock * 5) * 5, 3, -2.7 + Math.sin(clock * 5) * 5)
      .clampScalar(-100, 100);
  }

  /** hour: 0-24 */
  function setTimeOfDay(hour) {
    const sun = Math.max(0, Math.sin((hour - 6) / 12 * Math.PI));
    night = 1 - THREE.MathUtils.smoothstep(sun, 0, 0.35);
    inside.forEach(e => e.light.intensity = e.base * (0.35 + 0.65 * night));
    outside.forEach(e => e.light.intensity = e.base * night);
    beacon.intensity = 80 * (0.25 + 0.75 * night);
    M.lampIn.emissiveIntensity = 0.5 + 2 * night;
    M.lampOut.emissiveIntensity = 3 * night;
    M.screen.emissiveIntensity = 0.5 + night;
  }
  setTimeOfDay(13);

  return {
    root, colliders, walkables, doors, pickables,
    lights: { interior: lightsIn, exterior: lightsOut },
    update, interact, setTimeOfDay, refreshColliders
  };
}