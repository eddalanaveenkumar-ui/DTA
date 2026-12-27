// createBuilding.js : DMV / Vehicle Licensing Center (Three.js r160+)
// Units are metres. Origin = centre of the main footprint at ground level. Front faces +Z.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const F = 0.12;       // finished floor / sidewalk height
const CEIL = 3.6;     // interior ceiling
const ROOF = 5.2;     // roof walking surface
const PARAPET = 5.9;  // parapet top

/* ───────────────────────── procedural PBR textures ───────────────────────── */
const hash = (x, y) => {
  let h = (x * 374761393 + y * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
};
function vnoise(u, v, f) {               // tileable value noise, u/v in [0,1)
  const x = u * f, y = v * f, xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const a = xf * xf * (3 - 2 * xf), b = yf * yf * (3 - 2 * yf);
  const h = (i, j) => hash(((i % f) + f) % f, ((j % f) + f) % f);
  return THREE.MathUtils.lerp(
    THREE.MathUtils.lerp(h(xi, yi), h(xi + 1, yi), a),
    THREE.MathUtils.lerp(h(xi, yi + 1), h(xi + 1, yi + 1), a), b);
}
const fbm = (u, v, f) => vnoise(u, v, f) * 0.57 + vnoise(u, v, f * 2) * 0.29 + vnoise(u, v, f * 4) * 0.14;

// fn(u, v, o) fills o = {c:[r,g,b], h:height, r:roughness, m:metalness}
function pbr(size, tile, strength, fn, extra = {}) {
  const make = () => {
    const c = document.createElement('canvas'); c.width = c.height = size;
    const g = c.getContext('2d');
    return { c, g, d: g.createImageData(size, size) };
  };
  const col = make(), nor = make(), rou = make(), met = make();
  const H = new Float32Array(size * size);
  const o = { c: [0, 0, 0], h: 0, r: 1, m: 0 };
  let hasMetal = false;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    o.h = 0; o.r = 0.9; o.m = 0;
    fn(x / size, y / size, o);
    const i = y * size + x, k = i * 4;
    H[i] = o.h;
    col.d.data.set([o.c[0], o.c[1], o.c[2], 255], k);
    const r = o.r * 255, m = o.m * 255;
    rou.d.data.set([r, r, r, 255], k);
    met.d.data.set([m, m, m, 255], k);
    if (o.m > 0) hasMetal = true;
  }
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const at = (i, j) => H[((j + size) % size) * size + ((i + size) % size)];
    const nx = -(at(x + 1, y) - at(x - 1, y)) * strength;
    const ny = (at(x, y + 1) - at(x, y - 1)) * strength;
    const l = Math.hypot(nx, ny, 1);
    nor.d.data.set([(nx / l * 0.5 + 0.5) * 255, (ny / l * 0.5 + 0.5) * 255, (1 / l * 0.5 + 0.5) * 255, 255], (y * size + x) * 4);
  }
  const tex = (t, srgb) => {
    t.g.putImageData(t.d, 0, 0);
    const tx = new THREE.CanvasTexture(t.c);
    tx.wrapS = tx.wrapT = THREE.RepeatWrapping;
    tx.anisotropy = 8;
    if (srgb) tx.colorSpace = THREE.SRGBColorSpace;
    return tx;
  };
  const mat = new THREE.MeshStandardMaterial({
    map: tex(col, true), normalMap: tex(nor), roughnessMap: tex(rou), roughness: 1, metalness: 0, ...extra
  });
  if (hasMetal) { mat.metalnessMap = tex(met); mat.metalness = 1; }
  mat.userData.tile = tile;   // metres covered by one texture repeat
  return mat;
}
const shade = (o, rgb, k) => { o.c[0] = rgb[0] * k; o.c[1] = rgb[1] * k; o.c[2] = rgb[2] * k; };

function buildMaterials() {
  const std = (color, roughness = 0.7, metalness = 0, extra = {}) =>
    new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });

  const stucco = rgb => pbr(1024, 3, 2.2, (u, v, o) => {
    const grain = fbm(u, v, 128), blotch = fbm(u, v, 6);
    const streak = Math.max(0, vnoise(u, v * 0.02, 64) - 0.72);
    shade(o, rgb, 0.93 + grain * 0.1 + (blotch - 0.5) * 0.08 - streak * 0.12);
    o.h = grain; o.r = 0.88 + grain * 0.1;
  });

  // coursed stone veneer with per-block colour variation and mortar joints
  const stone = pbr(1024, 1.6, 4, (u, v, o) => {
    const rows = 6, row = Math.floor(v * rows);
    const x = (u * 3 + (row % 2) * 0.5) % 3, col = Math.floor(x);
    const fx = x - col, fy = v * rows - row;
    const joint = fx < 0.025 || fy < 0.06;
    const n = fbm(u, v, 48);
    if (joint) { shade(o, [172, 164, 150], 0.85 + n * 0.2); o.h = 0; o.r = 0.97; }
    else {
      shade(o, [148, 124, 101], 0.72 + hash(col, row) * 0.42 + (n - 0.5) * 0.35);
      o.h = 0.8 + n * 0.9; o.r = 0.82;
    }
  });

  const roof = pbr(1024, 6, 1.5, (u, v, o) => {
    const seam = (u * 4) % 1 < 0.008;
    const dirt = Math.max(0, fbm(u, v, 8) - 0.55);
    shade(o, [226, 228, 226], 0.97 + vnoise(u, v, 256) * 0.05 - dirt * 0.45 - (seam ? 0.1 : 0));
    o.h = seam ? 0.6 : vnoise(u, v, 256) * 0.2; o.r = 0.65 + dirt * 0.5;
  });

  const asphalt = pbr(1024, 7, 2.5, (u, v, o) => {
    const g = vnoise(u, v, 512), p = fbm(u, v, 5);
    const crack = Math.abs(fbm(u, v, 7) - 0.5) < 0.004 ? 1 : 0;
    shade(o, [88, 89, 92], 0.72 + g * 0.45 + (p - 0.5) * 0.3 - crack * 0.35);
    o.h = g - crack; o.r = 0.86 + g * 0.12;
  });

  const concrete = pbr(512, 2.4, 2, (u, v, o) => {
    const joint = u < 0.008 || v < 0.008;
    shade(o, [182, 178, 170], 0.9 + fbm(u, v, 64) * 0.18 - (joint ? 0.3 : 0));
    o.h = joint ? -1 : vnoise(u, v, 128) * 0.4; o.r = 0.9;
  });

  const floorTile = pbr(1024, 2.4, 1.5, (u, v, o) => {
    const i = Math.floor(u * 4), j = Math.floor(v * 4);
    const joint = (u * 4) % 1 < 0.012 || (v * 4) % 1 < 0.012;
    const speck = vnoise(u, v, 256);
    shade(o, joint ? [110, 108, 104] : [184, 178, 166], 0.9 + hash(i, j) * 0.1 + (speck - 0.5) * 0.22);
    o.h = joint ? -0.6 : 0; o.r = joint ? 0.9 : 0.28 + fbm(u, v, 12) * 0.2;
  });

  const ceilTile = pbr(512, 1.2, 2, (u, v, o) => {
    const grid = (u * 2) % 1 < 0.025 || (v * 2) % 1 < 0.025;
    const pit = vnoise(u, v, 128) > 0.72;
    shade(o, [232, 231, 226], grid ? 0.82 : pit ? 0.86 : 1);
    o.h = grid ? 0.8 : pit ? -0.5 : 0; o.r = 0.95;
  });

  const wood = pbr(512, 1.5, 1.2, (u, v, o) => {
    const g = fbm(u * 0.12, v, 40);
    shade(o, [150, 108, 70], 0.7 + g * 0.6);
    o.h = g; o.r = 0.45 + g * 0.2;
  });

  const metal = (rgb, rough, metalness) => pbr(512, 2, 0.6, (u, v, o) => {
    const brushed = vnoise(u * 0.05, v, 256), grime = Math.max(0, fbm(u, v, 6) - 0.58);
    shade(o, rgb, 0.92 + brushed * 0.12 - grime * 0.5);
    o.h = brushed * 0.3; o.r = rough + grime; o.m = metalness * (1 - grime);
  });

  const glass = new THREE.MeshPhysicalMaterial({
    color: 0x6fa79a, roughness: 0.04, metalness: 0.1, transparent: true, opacity: 0.3,
    clearcoat: 1, depthWrite: false, side: THREE.DoubleSide, envMapIntensity: 1.6
  });
  glass.userData.noShadow = true;

  const paint = c => {
    const m = std(c, 0.75, 0, { polygonOffset: true, polygonOffsetFactor: -2 });
    m.userData.noShadow = true; return m;
  };

  return {
    stucco: stucco([205, 188, 158]), stuccoDark: stucco([172, 150, 120]), stuccoLight: stucco([222, 213, 194]),
    drywall: stucco([226, 224, 214]), stone, roof, asphalt, concrete, floorTile, ceilTile, wood, glass,
    hvac: metal([168, 172, 172], 0.45, 0.7), steel: metal([190, 192, 196], 0.3, 0.9),
    frame: metal([66, 68, 72], 0.4, 0.6), canopyBlue: metal([74, 98, 122], 0.42, 0.55),
    white: metal([232, 233, 230], 0.45, 0.15), door: metal([96, 104, 112], 0.5, 0.3),
    black: std(0x141516, 0.6), rubber: std(0x17171a, 0.92), chrome: std(0xd8dade, 0.15, 1),
    blue: std(0x1d4f91, 0.55), seat: std(0x2b4a70, 0.8), red: std(0xb51d1d, 0.4, 0.2),
    yellow: std(0xe7b416, 0.55), orange: std(0xef5f12, 0.6), green: std(0x2f6b3b, 0.7),
    laminate: std(0xcfc8b8, 0.35), porcelain: std(0xf1f1ee, 0.15), cardboard: std(0xa57c4f, 0.95),
    paper: std(0xf4f2ea, 0.9), mulch: std(0x4a2f20, 1), shrub: std(0x3d5c2a, 0.95, 0, { flatShading: true }),
    bark: std(0x5a4332, 1), line: paint(0xe8e8e2), lineBlue: paint(0x1a5fb4),
    lamp: std(0xffffff, 0.4, 0, { emissive: 0xfff1d8, emissiveIntensity: 1.5 }),
    extLamp: std(0xffffff, 0.4, 0, { emissive: 0xffd9a0, emissiveIntensity: 0 }),
    signal: std(0x113311, 0.4, 0, { emissive: 0x22ff55, emissiveIntensity: 1.5 }),
    tail: std(0x8a0b0b, 0.25, 0, { emissive: 0x330000 }),
    carGlass: std(0x1b2a33, 0.05, 0.8),
  };
}

function canvasTex(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}
function textMat(lines, { w = 1024, h = 256, fg = '#fff', bg = null, glow = 0 } = {}) {
  const map = canvasTex(w, h, (g) => {
    if (bg) { g.fillStyle = bg; g.fillRect(0, 0, w, h); }
    g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle';
    const lh = h / lines.length;
    g.font = `bold ${lh * 0.68}px Arial, sans-serif`;
    lines.forEach((t, i) => g.fillText(t, w / 2, lh * (i + 0.53), w * 0.94));
  });
  return new THREE.MeshStandardMaterial({
    map, transparent: !bg, alphaTest: bg ? 0 : 0.3, roughness: 0.55,
    emissive: 0xffffff, emissiveMap: map, emissiveIntensity: glow
  });
}

/* ───────────────────────────── main factory ──────────────────────────────── */
export function createBuilding(scene, materials = {}, options = {}) {
  const { position = new THREE.Vector3(), rotationY = 0, includeSite = true } = options;
  const M = Object.assign(buildMaterials(), materials);
  const root = new THREE.Group(); root.name = 'DMV_Center';

  const buckets = new Map();     // static geometry merged per material
  const colliders = [], walkables = [], doors = [], pickables = [];
  let frame = null;              // optional local transform for assemblies

  /* ── geometry helpers ── */
  function projectUV(g, tile) {
    const p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv;
    for (let i = 0; i < p.count; i++) {
      const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
      let u, v;
      if (ay >= ax && ay >= az) { u = p.getX(i); v = -p.getZ(i); }
      else if (ax >= az) { u = -p.getZ(i) * Math.sign(n.getX(i)); v = p.getY(i); }
      else { u = p.getX(i) * Math.sign(n.getZ(i)); v = p.getY(i); }
      uv.setXY(i, u / tile, v / tile);
    }
  }
  const tmp = new THREE.Object3D();
  function place(geo, x, y, z, rx = 0, ry = 0, rz = 0) {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    tmp.position.set(x, y, z); tmp.rotation.set(rx, ry, rz); tmp.updateMatrix();
    g.applyMatrix4(tmp.matrix);
    if (frame) g.applyMatrix4(frame);
    return g;
  }
  function add(geo, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
    const g = place(geo, x, y, z, rx, ry, rz);
    if (mat.userData.tile) projectUV(g, mat.userData.tile);
    if (!buckets.has(mat)) buckets.set(mat, []);
    buckets.get(mat).push(g);
  }
  function withFrame(x, y, z, ry, fn) {
    const prev = frame;
    frame = new THREE.Matrix4().makeRotationY(ry).setPosition(x, y, z);
    fn(); frame = prev;
  }
  const boxG = (w, h, d) => new THREE.BoxGeometry(w, h, d);
  const rbox = (w, h, d, r = 0.04) => new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2.1, h / 2.1, d / 2.1));
  const cyl = (r1, r2, h, s = 16) => new THREE.CylinderGeometry(r1, r2, h, s);
  // box from bounds
  const span = (x0, x1, y0, y1, z0, z1, mat) =>
    add(boxG(x1 - x0, y1 - y0, z1 - z0), mat, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  // p = along the wall, q = across the wall
  const ab = (axis, p0, p1, y0, y1, q0, q1, mat) => axis === 'x'
    ? span(p0, p1, y0, y1, Math.min(q0, q1), Math.max(q0, q1), mat)
    : span(Math.min(q0, q1), Math.max(q0, q1), y0, y1, p0, p1, mat);
  function col(x0, x1, y0, y1, z0, z1) {
    const b = new THREE.Box3(new THREE.Vector3(x0, y0, z0), new THREE.Vector3(x1, y1, z1));
    colliders.push(b); return b;
  }
  const colAB = (axis, p0, p1, y0, y1, q0, q1) => axis === 'x'
    ? col(p0, p1, y0, y1, Math.min(q0, q1), Math.max(q0, q1))
    : col(Math.min(q0, q1), Math.max(q0, q1), y0, y1, p0, p1);
  function walk(x0, x1, y0, y1, z0, z1, mat) {
    const g = place(boxG(x1 - x0, y1 - y0, z1 - z0), (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    if (mat.userData.tile) projectUV(g, mat.userData.tile);
    const m = new THREE.Mesh(g, mat);
    m.receiveShadow = m.castShadow = true; m.userData.walkable = true;
    root.add(m); walkables.push(m);
  }

  /* ── walls ── */
  function wallRun(axis, a, b, y0, y1, q0, q1, mat, openings = []) {
    let cur = a;
    for (const o of [...openings].sort((m, n) => m.a - n.a)) {
      if (o.a > cur) ab(axis, cur, o.a, y0, y1, q0, q1, mat);
      if (o.y0 > y0) ab(axis, o.a, o.b, y0, Math.min(o.y0, y1), q0, q1, mat);
      if (o.y1 < y1) ab(axis, o.a, o.b, Math.max(o.y1, y0), y1, q0, q1, mat);
      cur = o.b;
    }
    if (b > cur) ab(axis, cur, b, y0, y1, q0, q1, mat);
  }

  function windowUnit(axis, o, face, out) {
    const q = d => face + out * d, { a, b, y0, y1 } = o, t = 0.07;
    const bar = (p0, p1, h0, h1) => ab(axis, p0, p1, h0, h1, q(-0.19), q(-0.09), M.frame);
    bar(a, b, y0, y0 + t); bar(a, b, y1 - t, y1); bar(a, a + t, y0, y1); bar(b - t, b, y0, y1);
    bar((a + b) / 2 - t / 2, (a + b) / 2 + t / 2, y0, y1);
    if (y1 - y0 > 1.5) bar(a, b, y1 - 0.62, y1 - 0.56);
    ab(axis, a + t, b - t, y0 + t, y1 - t, q(-0.145), q(-0.135), M.glass);
    ab(axis, a - 0.1, b + 0.1, y0 - 0.1, y0, q(-0.08), q(0.13), M.stuccoLight);   // exterior sill
    ab(axis, a - 0.1, b + 0.1, y1, y1 + 0.14, q(-0.02), q(0.09), M.stuccoLight);  // head trim
    ab(axis, a, b, y0 - 0.04, y0 + 0.01, q(-0.38), q(-0.19), M.laminate);        // interior stool
  }

  // face = outer wall plane, out = +1/-1 outward direction
  function extWall(axis, face, out, a, b, openings, { top = PARAPET, band = true } = {}) {
    const q = d => face + out * d;
    wallRun(axis, a, b, 0, top, q(-0.26), q(0), M.stucco, openings);
    wallRun(axis, a, b, F, CEIL, q(-0.30), q(-0.26), M.drywall, openings);
    wallRun(axis, a, b, 0, 1.1, q(0), q(0.08), M.stone, openings);
    wallRun(axis, a, b, 1.1, 1.18, q(0), q(0.12), M.stuccoLight, openings);
    if (band) wallRun(axis, a, b, 4.3, 4.48, q(0), q(0.07), M.stuccoDark);
    ab(axis, a - 0.05, b + 0.05, top - 0.3, top - 0.12, q(0), q(0.1), M.stuccoDark); // cornice
    ab(axis, a - 0.05, b + 0.05, top, top + 0.1, q(-0.34), q(0.14), M.white);        // metal coping
    let cur = a;
    for (const o of openings.filter(o => o.gap).sort((m, n) => m.gap[0] - n.gap[0])) {
      colAB(axis, cur, o.gap[0], 0, top, q(-0.3), q(0.08));
      colAB(axis, o.gap[0], o.gap[1], 5.0, top, q(-0.3), q(0)); // parapet above doorway
      cur = o.gap[1];
    }
    colAB(axis, cur, b, 0, top, q(-0.3), q(0.08));
    openings.filter(o => o.type === 'window').forEach(o => windowUnit(axis, o, face, out));
  }
  const win = (a, b, y0 = 1.2, y1 = 3.35) => ({ a, b, y0, y1, type: 'window' });

  /* ── doors ── */
  function registerDoor(group, collider, apply) {
    const d = { group, collider, apply, open: 0, target: 0, closed: null };
    group.userData.interactive = 'door';
    group.userData.toggle = () => { d.target = d.target ? 0 : 1; };
    doors.push(d); root.add(group);
  }
  const mesh = (g, m, x, y, z, parent) => {
    const o = new THREE.Mesh(g, m); o.position.set(x, y, z);
    o.castShadow = !m.userData.noShadow; o.receiveShadow = true;
    parent.add(o); return o;
  };
  // swing door hinged at `a`, opening toward -z
  function swingDoor(a, b, z, mat = M.wood) {
    const w = b - a, h = 2.35, g = new THREE.Group();
    g.position.set(a, F, z);
    mesh(rbox(w - 0.04, h, 0.06, 0.012), mat, w / 2, h / 2, 0, g);
    mesh(boxG(0.28, 0.6, 0.075), M.glass, w * 0.72, 1.65, 0, g);
    mesh(boxG(w - 0.16, 0.22, 0.07), M.steel, w / 2, 0.16, 0, g);
    for (const s of [-1, 1]) {
      mesh(boxG(0.16, 0.035, 0.035), M.chrome, w - 0.18, 1.05, s * 0.08, g);
      mesh(boxG(0.035, 0.035, 0.06), M.chrome, w - 0.12, 1.05, s * 0.05, g);
    }
    registerDoor(g, col(a, b, F, F + h, z - 0.07, z + 0.07), t => { g.rotation.y = t * 1.65; });
  }
  function slidingDoor(a, b, z) {
    const w = (b - a) / 2, h = 2.6, g = new THREE.Group();
    g.position.set((a + b) / 2, F, z);
    const leaves = [-1, 1].map(s => {
      const l = new THREE.Group(); l.position.x = s * w / 2; g.add(l);
      mesh(boxG(w - 0.08, h - 0.1, 0.012), M.glass, 0, h / 2, 0, l);
      for (const x of [-w / 2 + 0.03, w / 2 - 0.03]) mesh(boxG(0.06, h, 0.05), M.frame, x, h / 2, 0, l);
      for (const y of [0.06, h - 0.04]) mesh(boxG(w, 0.1, 0.05), M.frame, 0, y, 0, l);
      mesh(boxG(0.035, 0.6, 0.09), M.chrome, -s * (w / 2 - 0.12), 1.15, 0, l);
      return { l, s };
    });
    // unseen hit volume so the player can still target an open doorway
    mesh(boxG(b - a, h, 0.02), new THREE.MeshBasicMaterial({ visible: false }), 0, h / 2, 0, g).castShadow = false;
    registerDoor(g, col(a, b, F, F + h, z - 0.08, z + 0.08),
      t => leaves.forEach(({ l, s }) => { l.position.x = s * (w / 2 + t * (w - 0.08)); }));
  }

  /* ── pickable props (origin at base) ── */
  function prop(name, x, y, z, ry, build) {
    const g = new THREE.Group(); g.name = name;
    g.position.set(x, y, z); g.rotation.y = ry;
    g.userData = { pickable: true, name };
    build((geo, mat, px = 0, py = 0, pz = 0, rx = 0, rY = 0, rz = 0) =>
      mesh(geo, mat, px, py, pz, g).rotation.set(rx, rY, rz));
    root.add(g); pickables.push(g); return g;
  }
  const cone = (x, z, y = 0.01) => prop('Traffic cone', x, y, z, 0, p => {
    p(rbox(0.42, 0.05, 0.42), M.rubber, 0, 0.025);
    p(cyl(0.035, 0.16, 0.68), M.orange, 0, 0.39);
    p(cyl(0.075, 0.098, 0.11), M.white, 0, 0.45);
  });
  const extinguisher = (x, y, z) => prop('Extinguisher', x, y, z, 0, p => {
    p(cyl(0.09, 0.09, 0.46), M.red, 0, 0.23);
    p(new THREE.SphereGeometry(0.09, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), M.red, 0, 0.46);
    p(cyl(0.025, 0.025, 0.09), M.chrome, 0, 0.57);
    p(boxG(0.14, 0.025, 0.03), M.black, 0.04, 0.62);
    p(new THREE.TorusGeometry(0.1, 0.012, 6, 14, Math.PI), M.rubber, 0.03, 0.48, 0, 0, 0, -0.8);
    p(boxG(0.1, 0.16, 0.005), M.paper, 0, 0.25, 0.091);
  });
  const officeChair = (x, z, ry) => prop('Office chair', x, F, z, ry, p => {
    for (let i = 0; i < 5; i++) {
      const a = i / 5 * Math.PI * 2;
      p(boxG(0.3, 0.04, 0.05), M.black, Math.cos(a) * 0.15, 0.08, Math.sin(a) * 0.15, 0, -a);
      p(new THREE.SphereGeometry(0.035, 8, 6), M.rubber, Math.cos(a) * 0.29, 0.035, Math.sin(a) * 0.29);
    }
    p(cyl(0.035, 0.035, 0.36), M.chrome, 0, 0.27);
    p(rbox(0.5, 0.09, 0.48), M.seat, 0, 0.48);
    p(rbox(0.46, 0.55, 0.08), M.seat, 0, 0.88, -0.23, -0.1);
    for (const s of [-0.28, 0.28]) { p(boxG(0.05, 0.22, 0.05), M.black, s, 0.6); p(rbox(0.07, 0.04, 0.32), M.black, s, 0.72); }
  });
  const carton = (x, y, z, s = 0.45, ry = 0) => prop('Box', x, y, z, ry, p => {
    p(rbox(s, s * 0.75, s, 0.015), M.cardboard, 0, s * 0.375);
    p(boxG(s * 0.14, 0.004, s * 1.005), M.laminate, 0, s * 0.752);
  });
  const trash = (x, z, mat = M.frame) => prop('Trash can', x, F, z, 0, p => {
    p(cyl(0.22, 0.19, 0.75), mat, 0, 0.375);
    p(cyl(0.24, 0.24, 0.06), M.black, 0, 0.77);
    p(cyl(0.13, 0.13, 0.015), M.rubber, 0, 0.805);
  });

  /* ═══════════════════════════ SHELL ═══════════════════════════ */
  // Front, left and right of the raised entrance bay
  extWall('x', 10, 1, -15, -5, [win(-13.5, -11.5), win(-10.8, -8.8), win(-8.1, -6.1)]);
  extWall('x', 10, 1, 4, 13, [win(5.3, 7.0), win(7.9, 9.6), win(10.5, 12.2)]);
  // Entrance bay: storefront + raised sign parapet
  extWall('x', 10.6, 1, -5, 4,
    [{ a: -3.4, b: 2.4, y0: 0, y1: 3.15, type: 'store', gap: [-1.7, 0.7] }], { top: 7.0, band: false });
  for (const [x0, x1] of [[-5, -4.7], [3.7, 4]]) {
    span(x0, x1, 0, 7.0, 9.4, 10.34, M.stucco);
    span(x0 - 0.08, x1 + 0.08, 7.0, 7.1, 9.3, 10.34, M.white);
    col(x0, x1, 0, 7.0, 9.7, 10.34);
  }
  span(-4.7, 3.7, ROOF, 6.6, 9.75, 9.95, M.stuccoDark);   // sign wall back-up framing
  span(-4.7, 3.7, 5.0, ROOF, 9.7, 10.34, M.roof);

  extWall('x', -10, -1, -15, 13, [
    win(-2.9, -1.3, 2.35, 3.1), win(1.3, 3.1, 1.3, 2.8), win(5.6, 7.4, 2.2, 3.1),
    { a: 10, b: 11.1, y0: 0, y1: F + 2.35, type: 'door', gap: [10, 11.1] }]);
  extWall('z', -15, -1, -9.7, 9.7, [win(-4.6, -2.6), win(0.6, 2.6), win(5.2, 7.2)]);
  extWall('z', 13, 1, -9.7, 9.7, [win(-4.6, -3.0), win(3.3, 4.9, 1.15, 2.45), win(6.4, 8.2)]);

  // Corner pilasters with stone bases and caps
  for (const x of [-15, -5, 4, 13]) for (const z of [10, -10]) {
    if (z < 0 && (x === -5 || x === 4)) continue;
    const zz = (x === -5 || x === 4) ? 10.6 : z;
    span(x - 0.3, x + 0.3, 1.18, 6.0, zz - 0.14, zz + 0.14, M.stuccoLight);
    span(x - 0.36, x + 0.36, 0, 1.18, zz - 0.2, zz + 0.2, M.stone);
    span(x - 0.38, x + 0.38, 6.0, 6.12, zz - 0.22, zz + 0.22, M.white);
  }

  // Storefront glazing: sidelights, transom, mullions
  for (const [a, b] of [[-3.4, -1.7], [0.7, 2.4]]) {
    span(a, b, F, 2.72, 10.49, 10.50, M.glass);
    for (const x of [a, (a + b) / 2, b]) span(x - 0.035, x + 0.035, F, 3.15, 10.44, 10.56, M.frame);
    span(a, b, F, F + 0.18, 10.43, 10.57, M.frame);
  }
  span(-3.4, 2.4, 2.72, 2.82, 10.43, 10.57, M.frame);
  span(-3.4, 2.4, 3.07, 3.15, 10.43, 10.57, M.frame);
  span(-3.4, 2.4, 2.82, 3.07, 10.49, 10.50, M.glass);
  slidingDoor(-1.7, 0.7, 10.38);

  // Blue-grey entry canopy with standing seams, tie rods and downlights
  span(-3.9, 2.9, 3.32, 3.62, 10.6, 12.2, M.canopyBlue);
  span(-3.98, 2.98, 3.58, 3.68, 10.6, 12.28, M.frame);
  for (let x = -3.6; x < 2.8; x += 0.55) span(x, x + 0.04, 3.68, 3.73, 10.6, 12.2, M.canopyBlue);
  for (const x of [-3.5, 2.5]) add(cyl(0.025, 0.025, 1.75, 8), M.steel, x, 4.18, 11.35, -1.0);
  for (const x of [-2.4, -0.5, 1.4]) add(cyl(0.12, 0.12, 0.02), M.extLamp, x, 3.31, 11.4);

  // Signage (wording inferred; reference text is not legible)
  add(new THREE.PlaneGeometry(7.4, 2.0),
    textMat(['DRIVER LICENSE', 'VEHICLE LICENSING'], { w: 2048, h: 560, fg: '#173f7a' }), -0.5, 5.35, 10.63);
  add(new THREE.PlaneGeometry(1.5, 0.28), textMat(['ENTRANCE'], { w: 512, h: 96, bg: '#173f7a', glow: 0.3 }), -0.5, 2.95, 10.62);
  add(new THREE.PlaneGeometry(0.8, 0.6), textMat(['MON - FRI', '8 AM - 5 PM'], { w: 512, h: 384, bg: '#eeeeea', fg: '#222' }), 3.0, 1.75, 10.62);

  // Downspouts, scuppers, wall packs, meters, hose bib
  for (const [x, z] of [[-14.55, 10.14], [12.55, 10.14], [-14.55, -10.14], [8.5, -10.14]]) {
    add(cyl(0.06, 0.06, 4.8, 10), M.frame, x, 2.5, z);
    add(boxG(0.3, 0.25, 0.22), M.frame, x, 5.0, z);
    for (const y of [1.4, 3, 4.4]) add(boxG(0.17, 0.05, 0.14), M.steel, x, y, z);
    add(boxG(0.14, 0.12, 0.45), M.frame, x, 0.12, z + Math.sign(z) * 0.18);
  }
  for (const x of [-9, 0, 9]) {
    add(rbox(0.4, 0.25, 0.18), M.frame, x, 3.75, -10.16);
    add(boxG(0.3, 0.05, 0.12), M.extLamp, x, 3.61, -10.17);
  }
  for (let i = 0; i < 3; i++) {
    add(rbox(0.4, 0.55, 0.2), M.hvac, -12 + i * 0.55, 1.6, -10.18);
    add(new THREE.SphereGeometry(0.12, 12, 8), M.glass, -12 + i * 0.55, 1.68, -10.3);
    add(cyl(0.03, 0.03, 1.4, 8), M.steel, -12 + i * 0.55, 0.65, -10.16);
  }
  add(cyl(0.04, 0.04, 4.6, 8), M.steel, -10.2, 2.7, -10.14);

  /* ═══════════════════ FLOOR, CEILING, ROOF ═══════════════════ */
  walk(-14.7, 12.7, 0, F, -9.7, 9.7, M.floorTile);
  walk(-4.7, 3.7, 0, F, 9.7, 10.6, M.floorTile);
  walk(10, 11.1, 0, F, -10, -9.7, M.concrete);
  // ceiling (open over stair)
  span(-14.7, -13.24, CEIL, CEIL + 0.06, -9.7, -8.3, M.ceilTile);
  span(-5.4, 12.7, CEIL, CEIL + 0.06, -9.7, -8.3, M.ceilTile);
  span(-14.7, 12.7, CEIL, CEIL + 0.06, -8.3, 9.7, M.ceilTile);
  span(-4.7, 3.7, CEIL, CEIL + 0.06, 9.7, 10.3, M.ceilTile);
  // roof deck (hatch opening over upper stair)
  walk(-14.7, -13.24, 5.0, ROOF, -9.7, -8.3, M.roof);
  walk(-9.3, 12.7, 5.0, ROOF, -9.7, -8.3, M.roof);
  walk(-14.7, 12.7, 5.0, ROOF, -8.3, 9.7, M.roof);

  /* ═════════════════════ STAIR TO ROOF ═════════════════════ */
  const steps = 28, run = 0.28, rise = (ROOF - F) / steps;
  for (let i = 0; i < steps; i++) {
    const x1 = -5.4 - i * run, top = F + (i + 1) * rise;
    walk(x1 - run, x1, Math.max(F, top - 0.28), top, -9.7, -8.36, M.concrete);
    span(x1 - 0.05, x1 + 0.012, top - 0.025, top + 0.004, -9.7, -8.36, M.yellow);
  }
  const slope = Math.atan2(ROOF - F, steps * run), len = Math.hypot(ROOF - F, steps * run);
  for (const z of [-9.62, -8.44]) add(cyl(0.028, 0.028, len, 8), M.steel, -5.4 - steps * run / 2, (ROOF + F) / 2 + 0.95, z, 0, 0, Math.PI / 2 - slope);
  span(-14.7, -5.4, F, 5.0, -8.36, -8.24, M.drywall);  col(-14.7, -5.4, F, 5.0, -8.36, -8.24);
  span(-5.46, -5.4, CEIL, 5.0, -9.7, -8.36, M.drywall);
  // guard rail around roof hatch (open at the top step)
  const rail = (x0, x1, z0, z1) => {
    const alongX = x1 - x0 > z1 - z0, L = alongX ? x1 - x0 : z1 - z0;
    for (const h of [0.55, 1.05]) span(x0, x1, ROOF + h, ROOF + h + 0.05, z0, z1, M.yellow);
    for (let s = 0; s <= L; s += L / Math.ceil(L / 1.2))
      add(cyl(0.028, 0.028, 1.08, 8), M.yellow, alongX ? x0 + s : x0 + 0.025, ROOF + 0.54, alongX ? z0 + 0.025 : z0 + s);
    col(x0, x1, ROOF, ROOF + 1.1, z0, z1);
  };
  rail(-13.24, -9.3, -8.3, -8.24); rail(-9.3, -9.24, -9.7, -8.24);

  /* ═══════════════════ ROOFTOP EQUIPMENT ═══════════════════ */
  function rtu(x, z, w = 2.2, d = 1.5, h = 0.95) {
    span(x - w / 2 - 0.1, x + w / 2 + 0.1, ROOF, ROOF + 0.18, z - d / 2 - 0.1, z + d / 2 + 0.1, M.frame);
    add(rbox(w, h, d, 0.05), M.hvac, x, ROOF + 0.18 + h / 2, z);
    for (let y = 0.34; y < h; y += 0.09) add(boxG(w * 0.42, 0.035, 0.03), M.frame, x - w * 0.22, ROOF + y, z + d / 2 + 0.01);
    add(boxG(w * 0.35, h * 0.7, 0.02), M.white, x + w * 0.25, ROOF + 0.18 + h / 2, z + d / 2 + 0.006);
    const top = ROOF + 0.18 + h;
    for (const fx of [-w * 0.23, w * 0.23]) {
      add(cyl(0.38, 0.38, 0.07, 24), M.black, x + fx, top + 0.035, z);
      add(new THREE.TorusGeometry(0.39, 0.025, 8, 28), M.steel, x + fx, top + 0.08, z, Math.PI / 2);
      for (let a = 0; a < 4; a++) add(boxG(0.76, 0.012, 0.018), M.steel, x + fx, top + 0.09, z, 0, a * Math.PI / 4);
    }
    add(cyl(0.035, 0.035, 1.1, 8), M.steel, x + w / 2 + 0.3, ROOF + 0.12, z, 0, 0, Math.PI / 2);
    col(x - w / 2 - 0.1, x + w / 2 + 0.1, ROOF, top + 0.1, z - d / 2 - 0.1, z + d / 2 + 0.1);
  }
  rtu(-10.5, 3.5); rtu(-7, -3); rtu(-1.5, 3, 2.6, 1.7, 1.1); rtu(2.5, -3.5); rtu(7, 2, 2.4, 1.6); rtu(9.8, -5, 1.6, 1.3, 0.8);
  for (const [x, z] of [[-12, -1], [-4, -6], [0, -1], [5, 6], [11, 1], [6, -7]]) {
    add(cyl(0.09, 0.09, 0.55), M.steel, x, ROOF + 0.27, z);
    add(cyl(0.2, 0.2, 0.09), M.hvac, x, ROOF + 0.6, z);
    add(cyl(0.2, 0.24, 0.05), M.rubber, x, ROOF + 0.025, z);
  }
  span(-6, -2, ROOF + 0.2, ROOF + 0.55, 0.2, 0.75, M.hvac);
  for (let x = -5.8; x <= -2; x += 0.9) span(x, x + 0.08, ROOF, ROOF + 0.2, 0.2, 0.75, M.frame);
  add(cyl(0.04, 0.04, 1.2, 8), M.steel, 11, ROOF + 0.6, -8);
  add(new THREE.SphereGeometry(0.5, 20, 8, 0, Math.PI * 2, 0, 0.8), M.white, 11, ROOF + 1.55, -8, -2.2);

  /* ═══════════════════ DRIVE-THRU CANOPY ═══════════════════ */
  span(13.08, 22, 3.72, 3.82, -1, 9, M.white);                       // soffit
  for (const [x0, x1, z0, z1] of [[13.1, 22.1, 8.85, 9.1], [13.1, 22.1, -1.1, -0.85], [21.85, 22.1, -0.85, 8.85]]) {
    span(x0, x1, 3.7, 4.65, z0, z1, M.stuccoLight);
    span(x0, x1 + 0.05, 4.65, 4.75, z0 - 0.04, z1 + 0.04, M.white);
  }
  span(13.08, 21.85, 4.45, 4.55, -0.85, 8.85, M.roof);
  add(new THREE.PlaneGeometry(5, 0.6), textMat(['DRIVE-THRU SERVICES'], { w: 1600, h: 192, bg: '#1d4f91', glow: 0.25 }), 17.6, 4.18, 9.12);
  add(new THREE.PlaneGeometry(5, 0.6), textMat(['REGISTRATION RENEWAL'], { w: 1600, h: 192, bg: '#1d4f91', glow: 0.25 }), 22.12, 4.18, 4, 0, Math.PI / 2);
  for (const z of [-0.4, 8.4]) {
    span(20.95, 21.75, 0, 1.15, z - 0.4, z + 0.4, M.stone);
    span(20.9, 21.8, 1.15, 1.27, z - 0.45, z + 0.45, M.stuccoLight);
    add(rbox(0.38, 2.5, 0.38), M.stuccoLight, 21.35, 2.5, z);
    col(20.95, 21.75, 0, 3.7, z - 0.4, z + 0.4);
    for (const dz of [-0.75, 0.75]) {
      add(cyl(0.11, 0.11, 1.0), M.yellow, 20.9, 0.5, z + dz);
      add(new THREE.SphereGeometry(0.11, 12, 8), M.yellow, 20.9, 1.0, z + dz);
      col(20.79, 21.01, 0, 1.1, z + dz - 0.11, z + dz + 0.11);
    }
  }
  for (const x of [15.5, 19]) for (const z of [1.5, 6]) span(x - 0.35, x + 0.35, 3.69, 3.72, z - 0.35, z + 0.35, M.extLamp);
  span(13.08, 13.5, 1.02, 1.1, 3.2, 5.0, M.steel);                     // transaction shelf
  add(boxG(0.16, 0.45, 0.16), M.black, 14.5, 3.4, 8.7);
  add(new THREE.SphereGeometry(0.08, 12, 8), M.signal, 14.5, 3.42, 8.8);
  span(13.2, 13.9, 0, 0.2, 2.2, 6, M.concrete); col(13.2, 13.9, 0, 0.2, 2.2, 6);

  /* ═══════════════════════ INTERIOR ═══════════════════════ */
  function partition(c, a, b, openings, mat = M.drywall) {   // wall along X at z=c
    const o = openings.map(([p, q]) => ({ a: p, b: q, y0: F, y1: F + 2.38 }));
    wallRun('x', a, b, F, CEIL, c - 0.07, c + 0.07, mat, o);
    let cur = a;
    for (const [p, q] of openings) {
      col(cur, p, F, CEIL, c - 0.07, c + 0.07); cur = q;
      for (const x of [p, q]) span(x - 0.04, x + 0.04, F, F + 2.42, c - 0.1, c + 0.1, M.frame);
      span(p, q, F + 2.37, F + 2.45, c - 0.1, c + 0.1, M.frame);
      swingDoor(p, q, c);
    }
    col(cur, b, F, CEIL, c - 0.07, c + 0.07);
    wallRun('x', a, b, F, F + 0.14, c - 0.085, c + 0.085, M.frame, o);
  }
  partition(-6, -14.7, 12.7, [[-5.3, -4.3], [-2.5, -1.5], [1.5, 2.6], [6, 7.1], [10, 11.1]]);
  for (const x of [-4, 0, 4.5, 9]) {
    span(x - 0.07, x + 0.07, F, CEIL, -9.7, -6.07, M.drywall);
    col(x - 0.07, x + 0.07, F, CEIL, -9.7, -6.07);
  }
  swingDoor(10, 11.1, -9.82, M.door);

  // staff partitions flanking the service counter
  partition(-1.5, -14.7, -10, [[-12.9, -11.8]]);
  partition(-1.5, 8, 12.7, [[9.4, 10.5]]);

  // service counter: six windows
  span(-10, 8, F, F + 1.0, -1.7, -1.25, M.wood);
  span(-10, 8, F, F + 0.12, -1.26, -1.23, M.black);
  span(-10.05, 8.05, F + 1.0, F + 1.07, -1.9, -1.05, M.laminate);
  col(-10, 8, F, F + 2.1, -1.9, -1.05);
  const screenMat = textMat(['VEHICLE SERVICES', 'Record 04821', 'Status: ACTIVE'], { w: 512, h: 320, bg: '#0d2c4a', fg: '#9fe0ff', glow: 0.8 });
  function monitor(x, y, z, ry) {
    withFrame(x, y, z, ry, () => {
      add(boxG(0.22, 0.02, 0.18), M.black, 0, 0.01, 0);
      add(boxG(0.05, 0.22, 0.04), M.black, 0, 0.12, -0.02);
      add(rbox(0.56, 0.36, 0.04, 0.012), M.black, 0, 0.36, 0);
      add(new THREE.PlaneGeometry(0.52, 0.32), screenMat, 0, 0.36, 0.022);
    });
  }
  for (let i = 0; i < 6; i++) {
    const x = -8.5 + i * 3, top = F + 1.07;
    span(x - 1.5, x - 1.46, F, F + 1.9, -2.0, -0.9, M.frame);          // privacy divider
    span(x - 1.1, x + 1.1, top + 0.22, F + 2.05, -1.46, -1.45, M.glass);
    for (const e of [-1.1, 1.1]) span(x + e - 0.025, x + e + 0.025, top, F + 2.1, -1.49, -1.42, M.steel);
    span(x - 1.1, x + 1.1, F + 2.05, F + 2.1, -1.49, -1.42, M.steel);
    add(boxG(0.7, 0.3, 0.04), M.blue, x, 2.9, -1.45);
    add(new THREE.PlaneGeometry(0.68, 0.28), textMat([`WINDOW ${i + 1}`], { w: 512, h: 210, bg: '#1d4f91', glow: 0.5 }), x, 2.9, -1.42);
    add(cyl(0.01, 0.01, 0.55, 6), M.steel, x, 3.33, -1.45);
    monitor(x + 0.45, top, -1.72, Math.PI);
    prop('Keyboard', x + 0.45, top, -1.86, 0, p => {
      p(rbox(0.42, 0.025, 0.14, 0.008), M.black, 0, 0.013);
      for (let r = 0; r < 4; r++) for (let k = 0; k < 12; k++) p(boxG(0.026, 0.008, 0.024), M.frame, -0.18 + k * 0.033, 0.029, -0.045 + r * 0.03);
    });
    prop('Stamp', x - 0.35, top, -1.62, 0, p => { p(boxG(0.1, 0.03, 0.06), M.black, 0, 0.015); p(cyl(0.022, 0.03, 0.1), M.wood, 0, 0.08); });
    prop('Clipboard', x - 0.6, top, -1.25, 0.2 * (i % 3), p => {
      p(boxG(0.23, 0.012, 0.32), M.wood, 0, 0.006); p(boxG(0.2, 0.004, 0.28), M.paper, 0, 0.015); p(boxG(0.09, 0.02, 0.03), M.chrome, 0, 0.022, -0.14);
    });
    officeChair(x, -2.65, (i % 2 - 0.5) * 0.4);
  }
  // back-office filing cabinets and printer
  for (let x = -9; x <= -4; x += 0.62) {
    add(rbox(0.6, 1.35, 0.6, 0.015), M.hvac, x, F + 0.675, -5.6);
    for (let k = 0; k < 4; k++) add(boxG(0.2, 0.035, 0.03), M.chrome, x, F + 0.25 + k * 0.33, -5.28);
  }
  col(-9.3, -3.7, F, 1.5, -5.93, -5.28);
  add(rbox(0.9, 0.95, 0.65), M.white, 4, F + 0.475, -5.55);
  add(rbox(0.75, 0.22, 0.55), M.frame, 4, F + 1.06, -5.55);
  col(3.55, 4.45, F, 1.4, -5.9, -5.2);

  // "Now serving" board
  add(boxG(2.6, 0.75, 0.08), M.black, -1, 3.05, -0.55);
  add(new THREE.PlaneGeometry(2.5, 0.66), textMat(['NOW SERVING', 'A047 → WINDOW 3'], { w: 1024, h: 270, bg: '#080808', fg: '#ffb020', glow: 1 }), -1, 3.05, -0.505);
  for (const x of [-2, 0]) add(cyl(0.012, 0.012, 0.2, 6), M.steel, x, 3.51, -0.55);

  // waiting benches (beam seating)
  function bench(x, z, n = 4) {
    const w = n * 0.62;
    add(boxG(w, 0.08, 0.08), M.steel, x, F + 0.34, z);
    for (const s of [-w / 2 + 0.2, w / 2 - 0.2]) {
      add(boxG(0.07, 0.34, 0.07), M.steel, x + s, F + 0.17, z);
      add(boxG(0.09, 0.04, 0.6), M.steel, x + s, F + 0.02, z);
    }
    for (let i = 0; i < n; i++) {
      const sx = x - w / 2 + 0.31 + i * 0.62;
      add(rbox(0.54, 0.08, 0.5), M.seat, sx, F + 0.44, z);
      add(rbox(0.54, 0.46, 0.07), M.seat, sx, F + 0.78, z + 0.27, 0.12);
    }
    col(x - w / 2, x + w / 2, F, F + 1.0, z - 0.3, z + 0.35);
  }
  for (const z of [2.2, 4.2, 6.2]) { bench(-11.3, z); bench(-7.3, z); bench(5.6, z); }

  // queue stanchions
  const posts = [[-3, 0.8], [-3, 2.4], [-3, 4], [2, 0.8], [2, 2.4], [2, 4]];
  posts.forEach(([x, z]) => prop('Stanchion', x, F, z, 0, p => {
    p(cyl(0.17, 0.18, 0.05), M.frame, 0, 0.025); p(cyl(0.03, 0.03, 0.95), M.chrome, 0, 0.5); p(cyl(0.05, 0.05, 0.08), M.black, 0, 0.99);
  }));
  for (const x of [-3, 2]) span(x - 0.008, x + 0.008, F + 0.93, F + 0.99, 0.8, 4, M.blue);

  // check-in kiosk
  add(rbox(0.6, 1.15, 0.4), M.blue, 2.2, F + 0.575, 7.6);
  add(rbox(0.66, 0.5, 0.08), M.black, 2.2, F + 1.36, 7.65, -0.35);
  add(new THREE.PlaneGeometry(0.58, 0.42), textMat(['CHECK IN HERE', 'TAKE A TICKET'], { w: 512, h: 370, bg: '#0e5a8a', glow: 0.8 }), 2.2, F + 1.375, 7.695, -0.35);
  col(1.88, 2.52, F, 1.8, 7.4, 7.85);

  // drive-thru teller desk
  span(11.6, 12.35, F + 0.72, F + 0.78, 3.0, 5.2, M.laminate);
  for (const z of [3.05, 5.1]) span(11.65, 12.3, F, F + 0.72, z, z + 0.05, M.wood);
  col(11.6, 12.35, F, 1.0, 3.0, 5.2);
  monitor(12.0, F + 0.78, 4.9, -Math.PI / 2);
  officeChair(11.0, 4.1, Math.PI / 2);

  // vision tester and photo station
  span(-14.65, -13.9, F + 0.72, F + 0.78, 3.4, 4.6, M.laminate);
  span(-14.6, -14.0, F, F + 0.72, 3.5, 4.5, M.wood); col(-14.7, -13.9, F, 1.3, 3.4, 4.6);
  add(rbox(0.4, 0.34, 0.5, 0.08), M.hvac, -14.25, F + 0.95, 4);
  for (const z of [3.9, 4.1]) add(cyl(0.05, 0.06, 0.1), M.black, -14.0, F + 1.0, z, 0, 0, Math.PI / 2);
  span(12.66, 12.69, F + 0.4, F + 2.5, -0.9, 0.9, M.blue);
  add(cyl(0.025, 0.025, 1.3, 8), M.steel, 10.8, F + 0.65, 0);
  add(rbox(0.22, 0.2, 0.28), M.black, 10.8, F + 1.4, 0);
  add(cyl(0.06, 0.06, 0.1), M.carGlass, 10.96, F + 1.4, 0, 0, 0, Math.PI / 2);
  add(cyl(0.22, 0.25, 0.04), M.black, 10.8, F + 0.02, 0);
  col(10.6, 11.05, F, 1.6, -0.25, 0.25);

  // posters, clock, plants, bins, extinguishers
  const posters = [['ROAD SAFETY', 'BUCKLE UP'], ['REAL ID', 'BRING 2 PROOFS'], ['ORGAN DONOR', 'ASK US']];
  posters.forEach((t, i) => {
    const z = [-0.2, 4, 8.6][i];
    add(boxG(0.03, 1.0, 0.72), M.frame, -14.685, 2.1, z);
    add(new THREE.PlaneGeometry(0.66, 0.94), textMat(t, { w: 384, h: 540, bg: ['#1d4f91', '#f2efe4', '#2f6b3b'][i], fg: i === 1 ? '#222' : '#fff' }), -14.665, 2.1, z, 0, Math.PI / 2);
  });
  add(cyl(0.3, 0.3, 0.05, 32), M.black, -9, 2.9, -1.4, Math.PI / 2);
  add(cyl(0.27, 0.27, 0.02, 32), M.paper, -13.7, 2.9, -1.39, Math.PI / 2);
  add(cyl(0.27, 0.27, 0.02, 32), M.paper, -9, 2.9, -1.37, Math.PI / 2);
  add(boxG(0.02, 0.2, 0.01), M.black, -9, 2.98, -1.355);
  add(boxG(0.14, 0.02, 0.01), M.black, -8.94, 2.9, -1.355);
  for (const [x, z] of [[-13.9, 9], [12, 9], [-4.1, 9], [3.1, 9]]) prop('Potted plant', x, F, z, 0, p => {
    p(cyl(0.25, 0.18, 0.45), M.frame, 0, 0.225); p(cyl(0.23, 0.23, 0.02), M.mulch, 0, 0.45);
    for (let i = 0; i < 9; i++) p(new THREE.IcosahedronGeometry(0.17, 0), M.shrub, Math.cos(i * 2.4) * 0.14, 0.62 + i * 0.07, Math.sin(i * 2.4) * 0.14);
  });
  trash(3.2, 7.9); trash(-4.2, 0); trash(8.5, 0.2, M.blue);
  extinguisher(-4.45, F, 9.45); extinguisher(12.45, F, -0.9); extinguisher(-4.3, F, -6.4);

  // maintenance room
  function shelving(x, z, w) {
    for (const sx of [-w / 2, w / 2]) for (const sz of [-0.24, 0.24]) add(boxG(0.04, 2.1, 0.04), M.steel, x + sx, F + 1.05, z + sz);
    for (const y of [0.15, 0.8, 1.45, 2.08]) add(boxG(w, 0.035, 0.52), M.hvac, x, F + y, z);
    col(x - w / 2, x + w / 2, F, 2.3, z - 0.27, z + 0.27);
    for (let i = 0; i < Math.floor(w / 0.6); i++) for (const y of [0.17, 0.82]) carton(x - w / 2 + 0.35 + i * 0.6, F + y, z, 0.42);
  }
  shelving(-11.5, -7.95, 2.4); shelving(-8.6, -7.95, 2.4);
  prop('Toolbox', -13.8, F, -7.4, 0.4, p => {
    p(rbox(0.5, 0.24, 0.24), M.red, 0, 0.12); p(boxG(0.3, 0.035, 0.04), M.black, 0, 0.3);
    for (const x of [-0.13, 0.13]) p(boxG(0.03, 0.08, 0.04), M.black, x, 0.26);
  });
  prop('Wrench', -13.4, F, -6.9, 1.1, p => {
    p(boxG(0.34, 0.02, 0.04), M.chrome, 0, 0.012); p(new THREE.TorusGeometry(0.045, 0.014, 6, 16, 5), M.chrome, 0.2, 0.014, 0, Math.PI / 2);
  });
  prop('Barrel', -14.1, F, -6.6, 0, p => {
    p(cyl(0.3, 0.3, 0.88, 24), M.blue, 0, 0.44);
    for (const y of [0.04, 0.3, 0.6, 0.86]) p(new THREE.TorusGeometry(0.305, 0.018, 8, 28), M.frame, 0, y, 0, Math.PI / 2);
  });
  prop('Wet floor sign', -6.6, F, -6.8, 0.3, p => {
    for (const s of [-1, 1]) p(boxG(0.3, 0.64, 0.02), M.yellow, 0, 0.31, s * 0.09, -s * 0.28);
  });

  // restroom
  add(rbox(0.42, 0.4, 0.55, 0.14), M.porcelain, -3.2, F + 0.2, -9.1);
  add(rbox(0.5, 0.45, 0.2), M.porcelain, -3.2, F + 0.62, -9.55);
  add(new THREE.TorusGeometry(0.18, 0.035, 8, 24), M.porcelain, -3.2, F + 0.43, -9.05, Math.PI / 2);
  add(rbox(0.55, 0.16, 0.45, 0.07), M.porcelain, -0.35, F + 0.85, -8);
  add(cyl(0.05, 0.08, 0.77), M.porcelain, -0.3, F + 0.385, -8);
  add(cyl(0.02, 0.02, 0.2, 8), M.chrome, -0.2, F + 1.03, -8);
  add(boxG(0.02, 0.8, 0.6), M.chrome, -0.09, F + 1.6, -8);
  col(-3.5, -2.9, F, 1, -9.7, -8.8); col(-0.65, -0.07, F, 1, -8.25, -7.75);

  // manager office
  span(0.9, 3.0, F + 0.72, F + 0.78, -8.6, -7.8, M.wood);
  for (const x of [0.95, 2.9]) span(x, x + 0.05, F, F + 0.72, -8.55, -7.85, M.wood);
  col(0.9, 3.0, F, 1.0, -8.6, -7.8);
  monitor(2.3, F + 0.78, -8.15, Math.PI); officeChair(1.9, -9.0, 0);
  shelving(3.8, -9.35, 1.1);

  // records / server room
  for (let x = 5; x <= 7.2; x += 0.72) {
    add(rbox(0.65, 2.1, 0.8, 0.015), M.black, x, F + 1.05, -9.2);
    for (let y = 0.25; y < 1.95; y += 0.14) {
      add(boxG(0.56, 0.1, 0.02), M.frame, x, F + y, -8.79);
      add(boxG(0.025, 0.025, 0.01), M.signal, x + 0.22, F + y, -8.775);
    }
  }
  col(4.65, 7.7, F, 2.3, -9.65, -8.78);
  carton(8.5, F, -9.2); carton(8.5, F + 0.34, -9.2, 0.42, 0.3); carton(8.4, F, -8.6, 0.5, 0.2);

  // break room
  span(11.9, 12.65, F, F + 0.9, -9.0, -7.0, M.wood);
  span(11.85, 12.68, F + 0.9, F + 0.95, -9.05, -6.95, M.laminate);
  col(11.85, 12.7, F, 1.1, -9.05, -6.95);
  add(rbox(0.7, 1.85, 0.7), M.steel, 9.55, F + 0.925, -9.25); col(9.2, 9.9, F, 2, -9.6, -8.9);
  prop('Coffee maker', 12.25, F + 0.95, -8.4, -Math.PI / 2, p => {
    p(rbox(0.26, 0.36, 0.22), M.black, 0, 0.18); p(cyl(0.07, 0.08, 0.14), M.carGlass, 0, 0.09, 0.13);
  });
  prop('Mop bucket', 9.6, F, -6.6, 0, p => {
    p(rbox(0.4, 0.32, 0.3), M.yellow, 0, 0.18); p(cyl(0.018, 0.018, 1.3, 8), M.wood, 0.05, 0.8, 0, 0, 0, -0.15);
  });

  /* ═══════════════════════ SITE ═══════════════════════ */
  function shrub(x, z, s = 0.45) {
    for (let i = 0; i < 7; i++) {
      const g = new THREE.IcosahedronGeometry(s * (0.55 + hash(i, Math.round(x * 10)) * 0.3), 1);
      add(g, M.shrub, x + Math.cos(i * 2.4) * s * 0.45, 0.12 + s * 0.45 + (i % 3) * 0.09, z + Math.sin(i * 2.4) * s * 0.4);
    }
  }
  const leafMat = new THREE.MeshStandardMaterial({
    side: THREE.DoubleSide, alphaTest: 0.5, roughness: 0.8,
    map: canvasTex(256, 256, g => {
      for (let i = 0; i < 90; i++) {
        const a = hash(i, 1) * 6.28, r = Math.sqrt(hash(i, 2)) * 108;
        g.fillStyle = `hsl(${82 + hash(i, 3) * 32},45%,${22 + hash(i, 4) * 22}%)`;
        g.beginPath(); g.ellipse(128 + Math.cos(a) * r, 128 + Math.sin(a) * r, 17, 8, hash(i, 5) * 6.28, 0, 6.28); g.fill();
      }
    })
  });
  function tree(x, z, s = 1) {
    add(cyl(0.09 * s, 0.17 * s, 2.4 * s, 10), M.bark, x, 1.2 * s, z);
    for (let i = 0; i < 5; i++) {
      const a = i * 1.26;
      add(cyl(0.025 * s, 0.06 * s, 1.4 * s, 6), M.bark, x + Math.cos(a) * 0.4 * s, 2.6 * s, z + Math.sin(a) * 0.4 * s, Math.sin(a) * 0.65, 0, -Math.cos(a) * 0.65);
    }
    const n = 520, im = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.55 * s, 0.55 * s), leafMat, n), d = new THREE.Object3D();
    for (let i = 0; i < n; i++) {
      const th = hash(i, 11) * 6.28, ph = Math.acos(2 * hash(i, 12) - 1), r = Math.cbrt(hash(i, 13)) * 1.55 * s;
      d.position.set(x + r * Math.sin(ph) * Math.cos(th), 3.45 * s + r * Math.cos(ph) * 0.85, z + r * Math.sin(ph) * Math.sin(th));
      d.rotation.set(hash(i, 14) * 3, hash(i, 15) * 6, hash(i, 16) * 3); d.updateMatrix();
      im.setMatrixAt(i, d.matrix);
    }
    im.castShadow = true; root.add(im);
    col(x - 0.18 * s, x + 0.18 * s, 0, 2.5 * s, z - 0.18 * s, z + 0.18 * s);
  }
  function car(x, z, ry, color) {
    const paintM = new THREE.MeshPhysicalMaterial({ color, roughness: 0.28, metalness: 0.55, clearcoat: 1 });
    const extr = (pts, width, bevel) => {
      const s = new THREE.Shape(pts.map(p => new THREE.Vector2(...p)));
      const g = new THREE.ExtrudeGeometry(s, { depth: width, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 3 });
      g.rotateY(-Math.PI / 2); g.translate(width / 2, 0, 0); return g;
    };
    withFrame(x, 0, z, ry, () => {
      add(extr([[-2.15, 0.42], [2.1, 0.42], [2.18, 0.72], [1.95, 0.88], [1.0, 0.98], [-1.75, 1.02], [-2.18, 0.9]], 1.66, 0.08), paintM);
      add(extr([[-1.45, 1.0], [1.0, 0.98], [0.35, 1.45], [-0.95, 1.47]], 1.5, 0.07), M.carGlass);
      add(rbox(1.52, 0.08, 1.3, 0.04), paintM, 0, 1.53, -0.3);
      for (const sx of [-0.79, 0.79]) {
        add(boxG(0.06, 0.48, 0.09), paintM, sx, 1.24, -0.3);
        add(rbox(0.22, 0.13, 0.14), paintM, sx * 1.2, 1.08, 0.8);
        for (const wz of [-1.38, 1.38]) {
          add(cyl(0.35, 0.35, 0.27, 24), M.rubber, sx * 1.08, 0.36, wz, 0, 0, Math.PI / 2);
          add(cyl(0.22, 0.22, 0.29, 16), M.chrome, sx * 1.08, 0.36, wz, 0, 0, Math.PI / 2);
          add(cyl(0.07, 0.07, 0.31, 8), M.frame, sx * 1.08, 0.36, wz, 0, 0, Math.PI / 2);
        }
      }
      for (const sx of [-0.6, 0.6]) {
        add(rbox(0.38, 0.13, 0.06), M.chrome, sx, 0.73, 2.23);
        add(rbox(0.38, 0.14, 0.06), M.tail, sx, 0.82, -2.24);
      }
      add(boxG(0.9, 0.18, 0.05), M.black, 0, 0.58, 2.25);
      add(boxG(0.34, 0.16, 0.02), M.paper, 0, 0.68, -2.28);
    });
    col(x - 0.98, x + 0.98, 0, 1.6, z - 2.3, z + 2.3);
  }

  if (includeSite) {
    walk(-28, 30, -0.2, 0.01, -16, 33, M.asphalt);
    walk(-17, -15, 0, F, -10, 10, M.concrete);
    walk(-17, -5, 0, F, 10, 10.6, M.concrete);
    walk(4, 13, 0, F, 10, 10.6, M.concrete);
    walk(-17, 13, 0, F, 10.6, 12.8, M.concrete);
    walk(-17, 10, 0, F, -12, -10, M.concrete);
    walk(11.1, 13, 0, F, -12, -10, M.concrete);
    walk(10, 11.1, 0, F, -12, -10, M.concrete);

    // foundation planting
    for (const [a, b] of [[-14.4, -5.6], [4.6, 12.4]]) {
      span(a, b, F, F + 0.03, 10.12, 11.1, M.mulch);
      for (let x = a + 0.5; x < b; x += 1.05) shrub(x, 10.6, 0.36);
    }
    // parking stripes, wheel stops, accessible stalls
    const wheelchair = new THREE.MeshStandardMaterial({
      transparent: true, polygonOffset: true, polygonOffsetFactor: -4,
      map: canvasTex(256, 256, g => {
        g.fillStyle = '#1a5fb4'; g.fillRect(16, 16, 224, 224);
        g.fillStyle = '#fff'; g.font = '190px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText('♿', 128, 138);
      })
    });
    for (const [z0, z1, stop] of [[14, 19, 14.6], [24.5, 29.5, 28.9]]) {
      for (let x = -24; x <= 9; x += 3) span(x - 0.06, x + 0.06, 0.008, 0.016, z0, z1, M.line);
      for (let x = -22.5; x < 9; x += 3) { span(x - 0.85, x + 0.85, 0.01, 0.14, stop - 0.1, stop + 0.1, M.concrete); }
    }
    for (const x of [-4.5, -1.5, 1.5]) {
      add(new THREE.PlaneGeometry(1.4, 1.4), wheelchair, x, 0.022, 16.8, -Math.PI / 2);
      span(x - 1.4, x + 1.4, 0.009, 0.017, 18.9, 19.1, M.lineBlue);
      add(cyl(0.035, 0.035, 2.0, 8), M.steel, x, 1.0, 13.0);
      add(boxG(0.45, 0.6, 0.03), M.blue, x, 2.1, 13.0);
      add(new THREE.PlaneGeometry(0.4, 0.55), textMat(['♿', 'RESERVED'], { w: 256, h: 352, bg: '#1a5fb4' }), x, 2.1, 13.02);
      col(x - 0.05, x + 0.05, 0, 2.4, 12.95, 13.05);
    }
    for (let z = 12.5; z < 14; z += 0.45) span(-2, 1, 0.009, 0.017, z, z + 0.22, M.line); // crosswalk
    // lane arrows
    const arrow = new THREE.ShapeGeometry(new THREE.Shape(
      [[-0.12, -1.2], [0.12, -1.2], [0.12, 0.3], [0.5, 0.3], [0, 1.2], [-0.5, 0.3], [-0.12, 0.3]].map(p => new THREE.Vector2(...p))));
    arrow.rotateX(-Math.PI / 2);
    for (const z of [-7, 4, 13, 22]) add(arrow, M.line, 17, 0.018, z);
    add(arrow, M.line, 8, 0.018, 21.7, 0, -Math.PI / 2);
    for (const x of [14.4, 20.4]) span(x - 0.06, x + 0.06, 0.008, 0.016, -9, 11, M.line);

    // landscape islands with curbs
    const island = (x0, x1, z0, z1, s) => {
      span(x0, x1, 0, 0.17, z0, z1, M.concrete);
      span(x0 + 0.18, x1 - 0.18, 0.17, 0.2, z0 + 0.18, z1 - 0.18, M.mulch);
      tree((x0 + x1) / 2, (z0 + z1) / 2, s);
      shrub((x0 + x1) / 2 - 0.8, z0 + 0.9, 0.35); shrub((x0 + x1) / 2 + 0.7, z1 - 0.9, 0.35);
      col(x0, x1, 0, 0.17, z0, z1);
    };
    island(10, 13.6, 14, 19, 1.0); island(22.5, 26, 12, 17, 1.15); island(-27, -24.2, 14, 19, 1.0);
    for (let x = -24; x < 28; x += 7) tree(x, -14.5, 0.9 + hash(x + 30, 1) * 0.3);
    for (let x = -24; x < 28; x += 1.4) shrub(x, 31.8, 0.4);

    // parking light poles
    for (const [x, z] of [[-18, 21.7], [11.5, 21.7]]) {
      add(cyl(0.3, 0.34, 0.6), M.concrete, x, 0.3, z);
      add(cyl(0.07, 0.11, 6.5, 12), M.frame, x, 3.85, z);
      for (const s of [-1, 1]) {
        add(boxG(0.7, 0.07, 0.07), M.frame, x + s * 0.35, 7.05, z);
        add(rbox(0.55, 0.16, 0.35), M.frame, x + s * 0.85, 7.05, z);
        add(boxG(0.45, 0.03, 0.27), M.extLamp, x + s * 0.85, 6.955, z);
      }
      col(x - 0.34, x + 0.34, 0, 7, z - 0.34, z + 0.34);
    }
    // vehicles
    const cars = [[-22.5, 16.6, 0x9ea3a8], [-19.5, 16.6, 0x111214], [-13.5, 16.6, 0xe6e7e8], [-10.5, 16.6, 0x7d8288],
      [-22.5, 27, 0x23375c], [-16.5, 27, 0x8a1d1d], [-7.5, 27, 0x202225], [-4.5, 27, 0xd9dadb], [4.5, 27, 0x6d7278]];
    cars.forEach(([x, z, c], i) => car(x, z, i < 4 ? Math.PI : 0, c));

    // entrance bench, mail drop box, ash bin
    for (let i = 0; i < 4; i++) span(5.2, 7.2, F + 0.45, F + 0.49, 11.55 + i * 0.13, 11.65 + i * 0.13, M.wood);
    for (let i = 0; i < 3; i++) span(5.2, 7.2, F + 0.62 + i * 0.14, F + 0.72 + i * 0.14, 11.48, 11.52, M.wood);
    for (const x of [5.3, 7.05]) span(x, x + 0.07, F, F + 1.0, 11.5, 12.0, M.frame);
    col(5.2, 7.2, F, 1.1, 11.45, 12.1);
    add(rbox(0.6, 1.2, 0.55, 0.12), M.blue, 3.7, F + 0.6, 11.8);
    add(new THREE.PlaneGeometry(0.5, 0.3), textMat(['PLATE DROP', 'BOX'], { w: 384, h: 230, bg: '#1d4f91' }), 3.7, F + 0.75, 12.08);
    col(3.4, 4.0, F, 1.4, 11.5, 12.1);
    trash(-4.6, 11.6);

    // rear dumpster enclosure (inferred)
    for (const [x0, x1, z0, z1] of [[-24, -23.8, -11, -6], [-20.2, -20, -11, -6], [-24, -20, -11.2, -11]]) {
      span(x0, x1, 0, 1.8, z0, z1, M.stone); col(x0, x1, 0, 1.8, z0, z1);
    }
    add(rbox(2.6, 1.3, 1.7, 0.08), M.green, -22, 0.85, -9);
    add(boxG(2.7, 0.1, 1.85), M.black, -22, 1.56, -9, 0.08);
    for (const x of [-23, -21]) for (const z of [-9.6, -8.4]) add(cyl(0.12, 0.12, 0.12), M.rubber, x, 0.13, z, 0, 0, Math.PI / 2);
    col(-23.35, -20.65, 0, 1.6, -9.9, -8.1);

    [[13.8, 9.8], [14, 11], [14.2, 12.2], [20.6, -3], [20.6, -4.4]].forEach(([x, z]) => cone(x, z));
  }

  /* ═══════════════════════ LIGHTING ═══════════════════════ */
  const interior = new THREE.Group(), exterior = new THREE.Group();
  interior.name = 'interiorLights'; exterior.name = 'exteriorLights';
  root.add(interior, exterior);
  for (const x of [-12, -7.5, -3, 1.5, 6, 10.5]) for (const z of [-3.8, 1.2, 6.8]) {
    span(x - 0.62, x + 0.62, CEIL - 0.035, CEIL, z - 0.32, z + 0.32, M.frame);
    span(x - 0.57, x + 0.57, CEIL - 0.045, CEIL - 0.034, z - 0.27, z + 0.27, M.lamp);
  }
  for (const x of [-9, -2, 2.2, 6.7, 10.8]) span(x - 0.5, x + 0.5, CEIL - 0.04, CEIL, -7.4, -7.1, M.lamp);
  const pl = (group, x, y, z, intensity, dist, color) => {
    const l = new THREE.PointLight(color, intensity, dist, 1.8);
    l.position.set(x, y, z); l.userData.base = intensity; group.add(l);
  };
  for (const x of [-9.5, -1, 7.5]) for (const z of [-3.5, 4.5]) pl(interior, x, 3.2, z, 16, 12, 0xfff0dc);
  pl(interior, -9, 3.2, -7.2, 7, 7, 0xfff0dc); pl(interior, 6.5, 3.2, -7.2, 7, 8, 0xfff0dc);
  pl(exterior, -0.5, 3.0, 11.6, 14, 9, 0xffd9a0);
  pl(exterior, 17, 3.4, 4, 30, 13, 0xffe2b0);
  pl(exterior, -6, 3.4, -11, 12, 10, 0xffc880);
  pl(exterior, 6, 3.4, -11, 12, 10, 0xffc880);
  if (includeSite) for (const x of [-18, 11.5]) pl(exterior, x, 6.7, 21.7, 90, 24, 0xffd6a0);

  /* ═══════════════════ MERGE + PLACE ═══════════════════ */
  for (const [mat, list] of buckets) {
    const m = new THREE.Mesh(mergeGeometries(list, false), mat);
    m.castShadow = !mat.userData.noShadow; m.receiveShadow = true;
    root.add(m); list.forEach(g => g.dispose());
  }

  root.position.copy(position); root.rotation.y = rotationY;
  scene.add(root); root.updateMatrixWorld(true);
  colliders.forEach(b => b.applyMatrix4(root.matrixWorld));   // world-space AABBs
  doors.forEach(d => { d.closed = d.collider.clone(); });
  pickables.forEach(p => scene.attach(p));                    // carry system gets world transforms

  /* ═══════════════════ RUNTIME API ═══════════════════ */
  const ray = new THREE.Raycaster(); ray.far = 3.2;
  const centre = new THREE.Vector2();
  let night = 0, lightsOn = true, clock = 0;

  function applyLights() {
    const inK = lightsOn ? 0.45 + 0.55 * night : 0, exK = lightsOn ? night : 0;
    interior.children.forEach(l => { l.intensity = l.userData.base * inK; });
    exterior.children.forEach(l => { l.intensity = l.userData.base * exK; });
    M.lamp.emissiveIntensity = lightsOn ? 1.5 : 0.05;
    M.extLamp.emissiveIntensity = exK * 3;
  }
  function setTimeOfDay(hours) {
    const sun = Math.sin((hours - 6) / 12 * Math.PI);
    night = 1 - THREE.MathUtils.smoothstep(sun, -0.05, 0.35);
    applyLights();
  }
  function interact(camera) {
    ray.setFromCamera(centre, camera);
    const hit = ray.intersectObjects(doors.map(d => d.group), true)[0];
    let o = hit?.object;
    while (o && o.userData.interactive !== 'door') o = o.parent;
    o?.userData.toggle();
    return !!o;
  }
  function update(dt) {
    clock += dt;
    for (const d of doors) {
      if (d.open !== d.target) {
        d.open = THREE.MathUtils.clamp(d.open + Math.sign(d.target - d.open) * dt * 1.8, 0, 1);
        d.apply(THREE.MathUtils.smoothstep(d.open, 0, 1));
      }
      if (d.open > 0.6) d.collider.makeEmpty(); else d.collider.copy(d.closed);
    }
    M.signal.emissiveIntensity = Math.sin(clock * 3) > -0.6 ? 2 : 0.3;
  }
  setTimeOfDay(13);

  return {
    root, colliders, walkables, doors, pickables,
    lights: { interior, exterior },
    setTimeOfDay, setLightsEnabled: v => { lightsOn = v; applyLights(); },
    interact, update
  };
}