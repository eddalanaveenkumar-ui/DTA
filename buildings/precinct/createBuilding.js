import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createMaterials, textPanel } from './textures.js';

/* Levels (metres). Origin = centre of footprint at ground. Front faces +Z. */
const G = 0.6, F2 = 4.4, ROOF = 8.2, AROOF = 7.8;

/* ================= geometry batcher ================= */
function worldUV(geo, tile) {
  const p = geo.attributes.position, n = geo.attributes.normal, uv = geo.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
    let u, v;
    if (ay >= ax && ay >= az) { u = p.getX(i); v = p.getZ(i); }
    else if (ax > az) { u = p.getZ(i); v = p.getY(i); }
    else { u = p.getX(i); v = p.getY(i); }
    uv.setXY(i, u / tile, v / tile);
  }
}

class Batch {
  constructor() { this.buckets = new Map(); this.solids = []; this.matrix = new THREE.Matrix4(); }

  add(mat, geo) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    g.applyMatrix4(this.matrix);
    worldUV(g, mat.userData.tile || 1);
    if (!this.buckets.has(mat)) this.buckets.set(mat, []);
    this.buckets.get(mat).push(g);
  }
  /** Box from min/max extents. */
  box(mat, x0, x1, y0, y1, z0, z1, { bevel = 0, solid = false } = {}) {
    const w = x1 - x0, h = y1 - y0, d = z1 - z0;
    if (w < 1e-3 || h < 1e-3 || d < 1e-3) return;
    const r = Math.min(bevel, w * 0.45, h * 0.45, d * 0.45);
    const geo = r > 0.002 ? new RoundedBoxGeometry(w, h, d, 2, r) : new THREE.BoxGeometry(w, h, d);
    geo.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    this.add(mat, geo);
    if (solid) this.solid(x0, x1, y0, y1, z0, z1);
  }
  cyl(mat, x, y, z, r, len, axis = 'y', seg = 12, r2 = r) {
    const geo = new THREE.CylinderGeometry(r2, r, len, seg);
    if (axis === 'x') geo.rotateZ(-Math.PI / 2);
    if (axis === 'z') geo.rotateX(Math.PI / 2);
    geo.translate(x, y, z);
    this.add(mat, geo);
  }
  /** Cylinder between two points (railings, pipes, braces). */
  rod(mat, a, b, r = 0.025) {
    const va = new THREE.Vector3(...a), d = new THREE.Vector3(...b).sub(va), len = d.length();
    const geo = new THREE.CylinderGeometry(r, r, len, 8);
    geo.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize()));
    geo.translate(...va.addScaledVector(d, 0.5).toArray());
    this.add(mat, geo);
  }
  solid(x0, x1, y0, y1, z0, z1) {
    this.solids.push(new THREE.Box3(new THREE.Vector3(x0, y0, z0), new THREE.Vector3(x1, y1, z1)).applyMatrix4(this.matrix));
  }
  /** Build sub-assemblies in local space, rotated and translated. */
  at(x, y, z, ry, fn) {
    const prev = this.matrix.clone();
    this.matrix.multiply(new THREE.Matrix4().makeRotationY(ry).setPosition(x, y, z));
    fn();
    this.matrix.copy(prev);
  }
  flush(parent) {
    for (const [mat, list] of this.buckets) {
      const mesh = new THREE.Mesh(mergeGeometries(list, false), mat);
      mesh.castShadow = !mat.transparent;
      mesh.receiveShadow = true;
      parent.add(mesh);
      list.forEach(g => g.dispose());
    }
    this.buckets.clear();
  }
}

/* ================= main factory ================= */
export function createBuilding(scene, materials = {}, options = {}) {
  const M = createMaterials(materials);
  const signText = options.signText ?? 'EASTSIDE COMMUNITY LAW ENFORCEMENT';

  const group = new THREE.Group(); group.name = 'PolicePrecinct';
  const zones = {};
  for (const k of ['exterior', 'interior', 'site', 'props', 'doors', 'lights', 'walk']) {
    zones[k] = new THREE.Group(); zones[k].name = k; group.add(zones[k]);
  }
  const ext = new Batch(), int = new Batch(), site = new Batch();
  const walkables = [], doors = [], pickables = [], interiorLights = [], exteriorLights = [], beacons = [];
  const walkMat = new THREE.MeshBasicMaterial({ visible: false, side: THREE.DoubleSide });

  /* ---------- helpers ---------- */
  function walkRect(x0, x1, z0, z1, y) {
    const geo = new THREE.PlaneGeometry(x1 - x0, z1 - z0).rotateX(-Math.PI / 2);
    const m = new THREE.Mesh(geo, walkMat);
    m.position.set((x0 + x1) / 2, y, (z0 + z1) / 2);
    zones.walk.add(m); walkables.push(m);
  }
  /** Slab with optional rectangular stair hole; optionally walkable. */
  function slab(b, mat, x0, x1, z0, z1, y0, y1, hole, walk = true) {
    const parts = hole ? [
      [x0, hole[0], z0, z1], [hole[1], x1, z0, z1],
      [hole[0], hole[1], z0, hole[2]], [hole[0], hole[1], hole[3], z1]
    ] : [[x0, x1, z0, z1]];
    for (const [a, c, d, e] of parts) {
      if (c - a < 0.01 || e - d < 0.01) continue;
      b.box(mat, a, c, y0, y1, d, e);
      if (walk) walkRect(a, c, d, e, y1);
    }
  }

  /** Layered wall with real openings. axis: direction the wall runs. */
  function wall(b, { axis, from, to, y0, y1, layers, openings = [], solid = true }) {
    const ops = [...openings].sort((p, q) => p.c - q.c);
    const put = (mat, u0, u1, v0, v1, a, c) => axis === 'x'
      ? b.box(mat, u0, u1, v0, v1, a, c) : b.box(mat, a, c, v0, v1, u0, u1);
    for (const L of layers) {
      let cur = L.from ?? from;
      for (const o of ops) {
        const s = o.c - o.w / 2, e = o.c + o.w / 2;
        put(L.m, cur, s, y0, y1, L.a, L.b);
        put(L.m, s, e, y0, o.y0, L.a, L.b);
        put(L.m, s, e, o.y1, y1, L.a, L.b);
        cur = e;
      }
      put(L.m, cur, L.to ?? to, y0, y1, L.a, L.b);
    }
    if (!solid) return;
    const a = Math.min(...layers.map(l => l.a)), c = Math.max(...layers.map(l => l.b));
    const col = (u0, u1, v0, v1) => {
      if (u1 - u0 < 0.01 || v1 - v0 < 0.01) return;
      axis === 'x' ? b.solid(u0, u1, v0, v1, a, c) : b.solid(a, c, v0, v1, u0, u1);
    };
    let cur = from;
    for (const o of ops) {
      const s = o.c - o.w / 2, e = o.c + o.w / 2;
      col(cur, s, y0, y1);
      if (o.door) { col(s, e, y0, o.y0); col(s, e, o.y1, y1); } else col(s, e, y0, y1);
      cur = e;
    }
    col(cur, to, y0, y1);
  }

  /** Recessed window: frame, muntins, glass, stone sill, lintel, keystone. */
  function windowUnit(axis, face, out, c, w, y0, y1, { trim = true, mullions = 1, rail = true, blind = 0 } = {}) {
    const P = (mat, u0, u1, v0, v1, d0, d1, bevel = 0, b = ext) => {
      const a = Math.min(face + out * d0, face + out * d1), z = Math.max(face + out * d0, face + out * d1);
      axis === 'x' ? b.box(mat, u0, u1, v0, v1, a, z, { bevel }) : b.box(mat, a, z, v0, v1, u0, u1, { bevel });
    };
    const s = c - w / 2, e = c + w / 2, f = 0.07;
    P(M.frame, s, s + f, y0, y1, -0.19, -0.11, 0.008);
    P(M.frame, e - f, e, y0, y1, -0.19, -0.11, 0.008);
    P(M.frame, s + f, e - f, y1 - f, y1, -0.19, -0.11, 0.008);
    P(M.frame, s + f, e - f, y0, y0 + f, -0.19, -0.11, 0.008);
    for (let i = 1; i <= mullions; i++) {
      const u = s + (w * i) / (mullions + 1);
      P(M.frame, u - 0.02, u + 0.02, y0 + f, y1 - f, -0.17, -0.12);
    }
    if (rail) {
      const mid = y0 + (y1 - y0) * 0.5;
      P(M.frame, s + f, e - f, mid - 0.03, mid + 0.03, -0.18, -0.105);
    }
    P(M.glass, s + f, e - f, y0 + f, y1 - f, -0.15, -0.14);
    if (blind > 0) {
      for (let v = y1 - 0.12; v > y1 - (y1 - y0) * blind; v -= 0.07)
        P(M.paper, s + 0.09, e - 0.09, v, v + 0.045, -0.26, -0.24, 0, int);
    }
    if (trim) {
      P(M.stone, s - 0.1, e + 0.1, y0 - 0.13, y0, -0.11, 0.1, 0.02);
      P(M.stone, s - 0.06, e + 0.06, y0 - 0.19, y0 - 0.13, 0, 0.05, 0.01);
      P(M.stone, s - 0.13, e + 0.13, y1, y1 + 0.22, -0.02, 0.05, 0.015);
      P(M.stone, c - 0.09, c + 0.09, y1 - 0.01, y1 + 0.28, 0, 0.08, 0.02);
    }
  }

  /* ---------- doors ---------- */
  const DIRS = { '+x': 0, '-x': Math.PI, '+z': -Math.PI / 2, '-z': Math.PI / 2 };
  function addDoor({ x, y, z, dir, w = 1, h = 2.25, swing = 1, style = 'wood', slide = false, label }) {
    const pivot = new THREE.Group();
    pivot.position.set(x, y, z);
    pivot.rotation.y = DIRS[dir];
    const b = new Batch();
    if (style === 'bars') {
      for (let u = 0.04; u < w; u += 0.12) b.cyl(M.iron, u, h / 2, 0, 0.016, h);
      for (const v of [0.05, 1.05, h - 0.05]) b.box(M.iron, 0, w, v - 0.035, v + 0.035, -0.035, 0.035);
      b.box(M.steel, 0.02, 0.18, 0.95, 1.2, -0.06, 0.06, { bevel: 0.01 });
    } else {
      const m = style === 'glass' ? M.frame : style === 'steel' ? M.green : M.doorWood;
      const gy0 = style === 'glass' ? 0.3 : 1.35, gy1 = style === 'glass' ? h - 0.14 : h - 0.3;
      const gx0 = style === 'glass' ? 0.1 : 0.22, gx1 = w - gx0;
      b.box(m, 0.01, gx0, 0.01, h - 0.01, -0.03, 0.03, { bevel: 0.006 });
      b.box(m, gx1, w - 0.01, 0.01, h - 0.01, -0.03, 0.03, { bevel: 0.006 });
      b.box(m, gx0, gx1, 0.01, gy0, -0.03, 0.03, { bevel: 0.006 });
      b.box(m, gx0, gx1, gy1, h - 0.01, -0.03, 0.03, { bevel: 0.006 });
      b.box(M.glass, gx0, gx1, gy0, gy1, -0.006, 0.006);
      for (const s of [-1, 1]) {
        b.rod(M.steel, [w - 0.12, 0.95, s * 0.085], [w - 0.12, 1.3, s * 0.085], 0.018);
        for (const v of [0.98, 1.27]) b.rod(M.steel, [w - 0.12, v, 0], [w - 0.12, v, s * 0.085], 0.012);
        b.box(M.steel, 0.08, w - 0.08, 0.05, 0.24, s * 0.031 - 0.002, s * 0.031 + 0.002);
      }
      for (const v of [0.25, h / 2, h - 0.25]) b.cyl(M.steel, 0.01, v, 0, 0.022, 0.12);
    }
    b.flush(pivot);
    // Invisible hit panel makes thin bar doors easy to target
    const hit = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.08), walkMat);
    hit.position.set(w / 2, h / 2, 0); pivot.add(hit);
    if (label) {
      const sign = textPanel(Math.min(0.6, w * 0.7), 0.14, [label], { bg: '#1c2a44', fg: '#f2f2f2', font: 'Arial' });
      sign.position.set(w / 2, 1.2, 0.036); pivot.add(sign);
    }
    zones.doors.add(pivot);
    pivot.updateMatrix();
    const local = new THREE.Box3(new THREE.Vector3(0, 0, -0.06), new THREE.Vector3(w, h, 0.06)).applyMatrix4(pivot.matrix);
    const door = { pivot, open: false, t: 0, base: DIRS[dir], home: pivot.position.clone(), swing, slide, w, local, collider: local.clone(), partner: null };
    pivot.traverse(o => { o.userData.interactive = 'door'; o.userData.door = door; });
    doors.push(door);
    return door;
  }

  /* ---------- lights ---------- */
  function pointLight(list, x, y, z, color, intensity, distance) {
    const l = new THREE.PointLight(color, intensity, distance, 2);
    l.position.set(x, y, z); zones.lights.add(l); list.push({ light: l, base: intensity });
    return l;
  }
  const ceilingPanel = (x, y, z) => {
    int.box(M.paintWhite, x - 0.65, x + 0.65, y - 0.05, y, z - 0.33, z + 0.33, { bevel: 0.01 });
    int.box(M.ceilingLamp, x - 0.58, x + 0.58, y - 0.058, y - 0.05, z - 0.27, z + 0.27);
  };

  /* ================= SHELL: main brick block ================= */
  const fOut = (a, b, from, to) => ({ m: M.brick, a, b, from, to });
  const fIn = (a, b, from, to) => ({ m: M.plaster, a, b, from, to });
  const win = (c, y0, w = 1.2) => ({ c, w, y0, y1: y0 + 1.9 });

  const frontX = [[-7.4, -5.1, -2.8, 1.9], [-7.4, -5.1, -2.8, -0.4, 1.9]];
  const backX = [[-1.2, 1.2], [-4.2, -1.2, 1.2]];
  const sideZ = [-3, 0, 3];
  [[G, F2, 1.5], [F2, ROOF, 5.3]].forEach(([y0, y1, sill], fl) => {
    const fOps = frontX[fl].map(c => win(c, sill));
    if (fl === 0) fOps.push({ c: -0.2, w: 1.8, y0: G, y1: 3.4, door: true });
    wall(ext, { axis: 'x', from: -9, to: 3, y0, y1, openings: fOps,
      layers: [fOut(4.8, 5), fIn(4.7, 4.8, -8.7, 2.7)] });
    const bOps = backX[fl].map(c => win(c, sill));
    if (fl === 0) bOps.push({ c: -4, w: 1.1, y0: G, y1: 3.0, door: true });
    wall(ext, { axis: 'x', from: -9, to: 3, y0, y1, openings: bOps,
      layers: [fOut(-5, -4.8), fIn(-4.8, -4.7, -8.7, 2.7)] });
    wall(ext, { axis: 'z', from: -4.8, to: 4.8, y0, y1, openings: sideZ.map(c => win(c, sill)),
      layers: [fOut(-9, -8.8), fIn(-8.8, -8.7, -4.7, 4.7)] });

    frontX[fl].forEach((c, i) => windowUnit('x', 5, 1, c, 1.2, sill, sill + 1.9, { blind: (i + fl) % 3 === 0 ? 0.45 : 0.18 }));
    backX[fl].forEach(c => windowUnit('x', -5, -1, c, 1.2, sill, sill + 1.9));
    sideZ.forEach((c, i) => windowUnit('z', -9, -1, c, 1.2, sill, sill + 1.9, { blind: i === 1 ? 0.4 : 0 }));
  });

  // Main/annex shared wall, with interior doorways on each floor
  [[G, F2, 0], [F2, ROOF, -2]].forEach(([y0, y1, c]) => {
    wall(int, { axis: 'z', from: -4.7, to: 4.3, y0, y1,
      openings: [{ c, w: 1, y0, y1: y0 + 2.25, door: true }],
      layers: [{ m: M.plaster, a: 2.7, b: 3 }] });
    addDoor({ x: 2.85, y: y0, z: c - 0.5, dir: '+z', swing: 1, label: y0 === G ? 'BOOKING' : 'LOCKERS' });
  });
  ext.box(M.brick, 2.8, 3, G, ROOF, 4.3, 4.8, { solid: true });
  int.box(M.plaster, 2.7, 2.8, G, ROOF, 4.3, 4.7);
  ext.box(M.brick, 2.8, 3, AROOF, ROOF, -4.8, 4.3); // exposed brick above annex

  // Stone plinth
  for (const [x0, x1, z0, z1] of [[-9.07, 3, 4.8, 5.07], [-9.07, 3, -5.07, -4.8], [-9.07, -8.8, -4.8, 4.8]])
    ext.box(M.stone, x0, x1, 0, G, z0, z1, { bevel: 0.025, solid: true });
  ext.box(M.stone, -9.1, 3.02, G, G + 0.08, 4.99, 5.1, { bevel: 0.02 });

  /** Horizontal moulding around all four faces of the main block. */
  const ring = (mat, y0, y1, p, bevel = 0.02) => {
    ext.box(mat, -9 - p, 3 + p, y0, y1, 4.95, 5 + p, { bevel });
    ext.box(mat, -9 - p, 3 + p, y0, y1, -5 - p, -4.95, { bevel });
    ext.box(mat, -9 - p, -8.95, y0, y1, -4.95, 4.95, { bevel });
    ext.box(mat, 2.95, 3 + p, y0, y1, -4.95, 4.95, { bevel });
  };
  // Belt course between floors (front/side/back only; annex covers the right)
  ext.box(M.stone, -9.1, 3, 4.48, 4.68, 5, 5.1, { bevel: 0.025 });
  ext.box(M.stone, -9.1, -9, 4.48, 4.68, -5.1, 5, { bevel: 0.025 });
  ext.box(M.stone, -9, 3, 4.48, 4.68, -5.1, -5, { bevel: 0.025 });

  // Entablature: frieze, dentils, two-step cornice
  ring(M.stone, 7.72, 7.9, 0.06);
  for (let x = -8.95; x < 2.95; x += 0.26) {
    ext.box(M.stone, x, x + 0.13, 7.9, 8.08, 5, 5.14, { bevel: 0.012 });
    ext.box(M.stone, x, x + 0.13, 7.9, 8.08, -5.14, -5, { bevel: 0.012 });
  }
  for (let z = -4.95; z < 4.9; z += 0.26) ext.box(M.stone, -9.14, -9, 7.9, 8.08, z, z + 0.13, { bevel: 0.012 });
  ring(M.stone, 8.08, 8.22, 0.2, 0.035);
  ring(M.stone, 8.22, 8.4, 0.32, 0.06);

  // Parapet and coping
  ext.box(M.brick, -9, 3, ROOF, 9, 4.75, 5, { solid: true });
  ext.box(M.brick, -9, 3, ROOF, 9, -5, -4.75, { solid: true });
  ext.box(M.brick, -9, -8.75, ROOF, 9, -4.75, 4.75, { solid: true });
  ext.box(M.brick, 2.75, 3, ROOF, 9, -4.75, 4.75, { solid: true });
  ring(M.stone, 9, 9.14, 0.09, 0.03);

  /* ================= SHELL: modern annex ================= */
  [[G, F2, 0.95, 3.55], [F2, AROOF, 5.2, 7.0]].forEach(([y0, y1, w0, w1]) => {
    wall(ext, { axis: 'x', from: 3, to: 9, y0, y1, openings: [{ c: 6, w: 5, y0: w0, y1: w1 }],
      layers: [{ m: M.panel, a: 4.4, b: 4.6 }, fIn(4.3, 4.4, 3, 8.7)] });
    windowUnit('x', 4.6, 1, 6, 5, w0, w1, { trim: false, mullions: 4, rail: y0 === G });
    ext.box(M.frame, 3.4, 8.6, w0 - 0.09, w0, 4.55, 4.68, { bevel: 0.015 });
    ext.box(M.frame, 3.4, 8.6, w1, w1 + 0.09, 4.55, 4.68, { bevel: 0.015 });
    wall(ext, { axis: 'x', from: 3, to: 9, y0, y1,
      layers: [{ m: M.brick, a: -5, b: -4.8 }, fIn(-4.8, -4.7, 3, 8.7)] });
  });
  const sideOps = [[G, F2, [{ c: -3.2, w: 1, y0: 2.9, y1: 3.5 }, { c: 1.5, w: 1.4, y0: 1.6, y1: 3.2 }]],
    [F2, AROOF, [{ c: -2, w: 1.4, y0: 5.4, y1: 6.8 }, { c: 2, w: 1.4, y0: 5.4, y1: 6.8 }]]];
  for (const [y0, y1, ops] of sideOps) {
    wall(ext, { axis: 'z', from: -4.8, to: 4.4, y0, y1, openings: ops,
      layers: [{ m: M.panel, a: 8.8, b: 9 }, fIn(8.7, 8.8, -4.7, 4.3)] });
    ops.forEach(o => windowUnit('z', 9, 1, o.c, o.w, o.y0, o.y1, { trim: false, rail: false }));
  }
  // Dark plinth, canopy fascia, pilaster fins, parapet
  ext.box(M.concrete, 3, 9.04, 0, G, 4.4, 4.64, { solid: true });
  ext.box(M.concrete, 8.8, 9.04, 0, G, -5, 4.4, { solid: true });
  ext.box(M.concrete, 3, 9, 0, G, -5.04, -4.8, { solid: true });
  ext.box(M.frame, 3, 9.15, 3.95, 4.25, 4.6, 5.0, { bevel: 0.03 });
  for (const x of [3.04, 8.86]) ext.box(M.frame, x, x + 0.14, 0, AROOF, 4.6, 4.72, { bevel: 0.015 });
  for (const x of [4.2, 6, 7.8]) ext.rod(M.steel, [x, 4.25, 4.9], [x, 4.95, 4.6], 0.018);
  for (const [x0, x1, z0, z1] of [[3, 9, 4.4, 4.6], [3, 9, -5, -4.8], [8.8, 9, -4.8, 4.4]]) {
    ext.box(M.panel, x0, x1, AROOF, 8.25, z0, z1, { solid: true });
    ext.box(M.frame, x0 - 0.04, x1 + 0.04, 8.25, 8.32, z0 - 0.04, z1 + 0.04, { bevel: 0.015 });
  }

  /* ================= floors, ceilings, roofs ================= */
  const holeA = [-8.7, -7.45, -3.8, 1.6], holeB = [-7.45, -6.15, -3.8, 1.6];
  slab(int, M.floor, -8.7, 2.7, -4.7, 4.7, 0.45, G);
  slab(int, M.floor, 2.7, 8.7, -4.7, 4.3, 0.45, G);
  slab(int, M.floor, -8.7, 2.7, -4.7, 4.7, 4.22, F2, holeA);
  slab(int, M.floor, 2.7, 8.7, -4.7, 4.3, 4.22, F2);
  slab(int, M.ceiling, -8.7, 2.7, -4.7, 4.7, 4.2, 4.22, holeA, false);
  slab(int, M.ceiling, 3, 8.7, -4.7, 4.3, 4.2, 4.22, null, false);
  slab(ext, M.roof, -8.8, 2.8, -4.8, 4.8, 8.02, ROOF, holeB);
  slab(int, M.ceiling, -8.7, 2.7, -4.7, 4.7, 8.0, 8.02, holeB, false);
  slab(ext, M.roof, 3, 8.8, -4.8, 4.4, 7.62, AROOF);
  slab(int, M.ceiling, 3, 8.7, -4.7, 4.3, 7.6, 7.62, null, false);
  // Doorway thresholds bridge the wall thickness
  walkRect(-1.1, 0.7, 4.6, 5.05, G);
  walkRect(-4.55, -3.45, -5.05, -4.6, G);

  /* ================= stairs ================= */
  function flight(x0, x1, zb, zt, yb, yt) {
    const n = 20, rise = (yt - yb) / n, run = (zt - zb) / n;
    for (let i = 0; i < n; i++) {
      const za = zb + run * i, zc = za + run, top = yb + rise * (i + 1);
      int.box(M.wood, x0, x1, top - 0.05, top, Math.min(za, zc) - 0.01, Math.max(za, zc) + 0.01, { bevel: 0.012 });
      int.box(M.frame, x0 + 0.03, x1 - 0.03, top - rise, top - 0.05, za - 0.012, za + 0.012);
    }
    // Stringers
    const len = Math.hypot(yt - yb, zt - zb), ang = Math.atan(-(yt - yb) / (zt - zb));
    for (const x of [x0 + 0.03, x1 - 0.03]) {
      const g = new THREE.BoxGeometry(0.06, 0.24, len);
      g.rotateX(ang); g.translate(x, (yb + yt) / 2 - 0.08, (zb + zt) / 2);
      int.add(M.iron, g);
    }
    // Smooth invisible ramp for the raycaster
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(
      [x0, yb, zb, x1, yb, zb, x1, yt, zt, x0, yb, zb, x1, yt, zt, x0, yt, zt], 3));
    geo.computeVertexNormals();
    const ramp = new THREE.Mesh(geo, walkMat); zones.walk.add(ramp); walkables.push(ramp);
  }
  /** Handrail plus stepped colliders along one side of a flight. */
  function stairRail(x, zb, zt, yb, yt, floorY) {
    int.rod(M.steel, [x, yb + 0.95, zb], [x, yt + 0.95, zt], 0.028);
    for (let i = 0; i <= 8; i++) {
      const t = i / 8, z = zb + (zt - zb) * t, y = yb + (yt - yb) * t;
      int.rod(M.iron, [x, y, z], [x, y + 0.95, z], 0.018);
      if (i < 8) {
        const z2 = zb + (zt - zb) * (i + 1) / 8;
        int.solid(x - 0.025, x + 0.025, floorY, yb + (yt - yb) * (i + 1) / 8 + 0.95, Math.min(z, z2), Math.max(z, z2));
      }
    }
  }
  flight(-8.68, -7.5, 1.6, -3.8, G, F2);
  stairRail(-7.48, 1.6, -3.8, G, F2, G);
  flight(-7.4, -6.2, -3.8, 1.6, F2, ROOF);
  stairRail(-7.42, -3.8, 1.6, F2, ROOF, F2);
  stairRail(-6.17, -3.8, 1.6, F2, ROOF, F2);
  // Under-stair closet walls (stop walking through the low side)
  int.box(M.plaster, -8.7, -7.5, G, 2.15, -1.16, -1.08, { solid: true });
  int.box(M.plaster, -7.4, -6.2, F2, 5.95, -1.16, -1.08, { solid: true });
  // Guard rail at the front of the upper stair opening
  for (const y of [0.55, 1.02]) int.rod(M.steel, [-8.7, F2 + y, 1.62], [-7.45, F2 + y, 1.62], 0.028);
  for (const x of [-8.66, -8.05, -7.48]) int.rod(M.iron, [x, F2, 1.62], [x, F2 + 1.02, 1.62], 0.022);
  int.solid(-8.7, -7.45, F2, F2 + 1.05, 1.58, 1.66);

  // Roof stair bulkhead
  wall(ext, { axis: 'z', from: -4.15, to: 3, y0: ROOF, y1: 10.75, layers: [{ m: M.brick, a: -7.62, b: -7.47 }] });
  wall(ext, { axis: 'z', from: -4.15, to: 3, y0: ROOF, y1: 10.75, layers: [{ m: M.brick, a: -6.13, b: -5.98 }] });
  ext.box(M.brick, -7.47, -6.13, ROOF, 10.75, -4.15, -4.0, { solid: true });
  wall(ext, { axis: 'x', from: -7.47, to: -6.13, y0: ROOF, y1: 10.75, layers: [{ m: M.brick, a: 2.85, b: 3 }],
    openings: [{ c: -6.8, w: 1, y0: ROOF, y1: ROOF + 2.2, door: true }] });
  ext.box(M.frame, -7.72, -5.88, 10.75, 10.9, -4.25, 3.1, { bevel: 0.03 });
  addDoor({ x: -7.3, y: ROOF, z: 2.93, dir: '+x', w: 1, h: 2.2, swing: -1, style: 'steel', label: 'ROOF' });

  /* ================= entrance, rear exit ================= */
  function entrySteps(cx, face, out, w) {
    const Z = d => face + out * d;
    [[0, 0.85, 0.6], [0.85, 1.17, 0.4], [1.17, 1.49, 0.2]].forEach(([a, c, h]) => {
      const z0 = Math.min(Z(a), Z(c)), z1 = Math.max(Z(a), Z(c));
      ext.box(M.concrete, cx - w / 2, cx + w / 2, 0, h - 0.04, z0, z1);
      ext.box(M.stone, cx - w / 2 - 0.03, cx + w / 2 + 0.03, h - 0.06, h, z0, z1, { bevel: 0.015 });
      walkRect(cx - w / 2, cx + w / 2, z0, z1, h);
    });
    for (const x of [cx - w / 2 + 0.06, cx + w / 2 - 0.06]) {
      ext.rod(M.iron, [x, 0.6, Z(0.1)], [x, 1.55, Z(0.1)], 0.03);
      ext.rod(M.iron, [x, 0.6, Z(0.85)], [x, 1.55, Z(0.85)], 0.03);
      ext.rod(M.iron, [x, 0, Z(1.45)], [x, 0.95, Z(1.45)], 0.03);
      ext.rod(M.iron, [x, 1.55, Z(0.1)], [x, 1.55, Z(0.85)], 0.035);
      ext.rod(M.iron, [x, 1.55, Z(0.85)], [x, 0.95, Z(1.45)], 0.035);
      ext.solid(x - 0.04, x + 0.04, 0, 1.6, Math.min(Z(0.05), Z(1.45)), Math.max(Z(0.05), Z(1.45)));
    }
  }
  entrySteps(-0.2, 5.07, 1, 3);
  entrySteps(-4, -5.07, -1, 1.8);

  const front = addDoor({ x: -1.1, y: G, z: 4.85, dir: '+x', w: 0.9, h: 2.4, swing: -1, style: 'glass' });
  const front2 = addDoor({ x: 0.7, y: G, z: 4.85, dir: '-x', w: 0.9, h: 2.4, swing: 1, style: 'glass' });
  front.partner = front2; front2.partner = front;
  addDoor({ x: -4.55, y: G, z: -4.88, dir: '+x', w: 1.1, h: 2.4, swing: 1, style: 'steel' });
  // Transom, stone surround, hood
  ext.box(M.frame, -1.1, 0.7, 3.0, 3.08, 4.78, 4.9);
  ext.box(M.glass, -1.1, 0.7, 3.08, 3.4, 4.83, 4.84);
  for (const x of [-1.34, 0.72]) ext.box(M.stone, x, x + 0.22, G, 3.4, 4.95, 5.14, { bevel: 0.03 });
  ext.box(M.stone, -1.45, 1.05, 3.4, 3.62, 4.95, 5.2, { bevel: 0.04 });
  ext.box(M.stone, -1.55, 1.15, 3.62, 3.7, 4.95, 5.35, { bevel: 0.025 });

  // Lanterns flanking the entrance
  for (const x of [-1.62, 1.18]) {
    ext.box(M.iron, x - 0.07, x + 0.07, 2.55, 2.85, 5, 5.05, { bevel: 0.01 });
    ext.rod(M.iron, [x, 2.7, 5.02], [x, 2.7, 5.22], 0.02);
    ext.box(M.porchLamp, x - 0.08, x + 0.08, 2.55, 2.85, 5.14, 5.3, { bevel: 0.025 });
    ext.cyl(M.iron, x, 2.91, 5.22, 0.14, 0.1, 'y', 8, 0.02);
    ext.cyl(M.iron, x, 2.52, 5.22, 0.07, 0.05, 'y', 8);
    pointLight(exteriorLights, x, 2.65, 5.5, 0xffbe73, 7, 8);
  }

  /* ---------- signage ---------- */
  const sign = (mesh, x, y, z, ry = 0, parent = zones.exterior) => {
    mesh.position.set(x, y, z); mesh.rotation.y = ry; parent.add(mesh); return mesh;
  };
  ext.box(M.stone, -6.55, 2.15, 3.72, 4.36, 4.98, 5.06, { bevel: 0.02 });
  sign(textPanel(8.5, 0.54, [signText], { ppm: 180 }), -2.2, 4.04, 5.064);
  sign(textPanel(0.75, 0.5, ['POLICE', 'PRECINCT'], { bg: '#182a4d', fg: '#e8d9a0' }), -1.95, 2.0, 5.012);
  sign(textPanel(2.2, 0.38, ['PUBLIC SAFETY ANNEX'], { bg: '#20262c', fg: '#e8ecef', font: 'Arial' }), 6, 4.1, 5.005);

  /* ---------- wall-mounted services ---------- */
  for (const [x, z] of [[-9.14, 4.3], [-9.14, -4.3], [2.4, -5.16]]) {
    ext.cyl(M.frame, x, 4, z, 0.065, 7.7);
    ext.box(M.frame, x - 0.13, x + 0.13, 7.6, 7.9, z - 0.13, z + 0.13, { bevel: 0.03 });
    for (let y = 1; y < 7.5; y += 1.6) ext.cyl(M.iron, x, y, z, 0.085, 0.05);
  }
  ext.box(M.steel, -7.6, -6.9, 1.0, 2.0, -5.22, -5, { bevel: 0.02 });   // electrical cabinet
  ext.rod(M.steel, [-7.25, 2, -5.1], [-7.25, 4.2, -5.1], 0.035);
  for (const x of [-6.4, -5.9]) {                                       // gas meters
    ext.box(M.steel, x - 0.18, x + 0.18, 0.9, 1.35, -5.28, -5.06, { bevel: 0.06 });
    ext.rod(M.steel, [x, 0, -5.16], [x, 0.9, -5.16], 0.03);
  }
  for (const x of [-2.6, 0, 4.5]) {                                     // louvred vents
    ext.box(M.frame, x - 0.3, x + 0.3, 0.85, 1.25, -5.06, -5);
    for (let y = 0.9; y < 1.2; y += 0.07) ext.box(M.steel, x - 0.26, x + 0.26, y, y + 0.025, -5.09, -5.05);
  }
  for (const [x, y, z] of [[-8.8, 3.7, 5.1], [8.6, 3.75, 5.0]]) {       // security cameras
    ext.rod(M.paintWhite, [x, y, z - 0.1], [x, y - 0.15, z + 0.12], 0.025);
    ext.box(M.paintWhite, x - 0.09, x + 0.09, y - 0.25, y - 0.11, z + 0.02, z + 0.3, { bevel: 0.04 });
    ext.cyl(M.paintBlack, x, y - 0.18, z + 0.32, 0.045, 0.04, 'z');
  }
  // Floodlights on annex
  for (const x of [3.6, 8.4]) {
    ext.box(M.iron, x - 0.18, x + 0.18, 7.35, 7.55, 4.65, 4.85, { bevel: 0.04 });
    ext.box(M.porchLamp, x - 0.14, x + 0.14, 7.34, 7.355, 4.68, 4.82);
    const s = new THREE.SpotLight(0xdfeaff, 60, 16, 0.85, 0.6, 2);
    s.position.set(x, 7.3, 4.85); s.target.position.set(x, 0, 8);
    zones.lights.add(s, s.target); exteriorLights.push({ light: s, base: 60 });
  }

  /* ---------- roof equipment ---------- */
  function hvac(x, z, y, w, d) {
    for (const dx of [-w / 2 + 0.1, w / 2 - 0.25]) ext.box(M.iron, x + dx, x + dx + 0.15, y, y + 0.15, z - d / 2, z + d / 2);
    ext.box(M.steel, x - w / 2, x + w / 2, y + 0.15, y + 0.95, z - d / 2, z + d / 2, { bevel: 0.05, solid: true });
    for (let v = y + 0.3; v < y + 0.85; v += 0.09)
      ext.box(M.frame, x - w / 2 + 0.1, x + w / 2 - 0.1, v, v + 0.03, z + d / 2 - 0.01, z + d / 2 + 0.02);
    ext.cyl(M.frame, x, y + 0.99, z, Math.min(w, d) * 0.32, 0.08, 'y', 24);
    for (const a of [0, Math.PI / 3, 2 * Math.PI / 3])
      ext.rod(M.steel, [x - Math.cos(a) * w * 0.25, y + 1.05, z - Math.sin(a) * w * 0.25],
        [x + Math.cos(a) * w * 0.25, y + 1.05, z + Math.sin(a) * w * 0.25], 0.012);
  }
  hvac(-3, -2.3, ROOF, 2, 1.4); hvac(0.4, -2.6, ROOF, 1.4, 1.1); hvac(6, -1.5, AROOF, 2.2, 1.6);
  ext.box(M.steel, -2, -0.3, ROOF + 0.15, ROOF + 0.5, -2.6, -2.1, { bevel: 0.03 }); // duct
  for (const [x, z] of [[-4.5, 2], [-1.5, 1], [1.8, 2.5], [7.5, 2]]) {
    const y = x > 3 ? AROOF : ROOF;
    ext.cyl(M.steel, x, y + 0.3, z, 0.08, 0.6);
    ext.cyl(M.steel, x, y + 0.66, z, 0.16, 0.1, 'y', 12, 0.03);
  }
  ext.rod(M.steel, [1.8, ROOF, -0.5], [1.8, 13, -0.5], 0.05);            // radio mast
  for (const y of [11, 12, 12.7]) ext.rod(M.steel, [1.3, y, -0.5], [2.3, y, -0.5], 0.015);
  ext.box(M.beaconRed, 1.73, 1.87, 13, 13.14, -0.57, -0.43, { bevel: 0.04 });
  const dish = new THREE.SphereGeometry(0.6, 20, 8, 0, Math.PI * 2, 0, 0.8);
  dish.rotateX(-Math.PI / 2 - 0.5); dish.translate(-1.2, ROOF + 1.4, 3);
  const dishMat = M.paintWhite.clone(); dishMat.side = THREE.DoubleSide;
  ext.add(dishMat, dish);
  ext.rod(M.steel, [-1.2, ROOF, 3.4], [-1.2, ROOF + 0.95, 3.3], 0.04);

  /* ================= INTERIOR ================= */
  const plaster = (a, b) => [{ m: M.plaster, a, b }];
  const doorOp = (c, y) => ({ c, w: 1, y0: y, y1: y + 2.25, door: true });

  // Ground: lobby partition with service window
  wall(int, { axis: 'x', from: -6.09, to: 2.7, y0: G, y1: 4.2, layers: plaster(1.14, 1.26),
    openings: [{ c: -2.2, w: 2.6, y0: 1.72, y1: 3.0 }, doorOp(1.7, G)] });
  windowUnit('x', 1.34, 1, -2.2, 2.6, 1.72, 3.0, { trim: false, mullions: 2, rail: false });
  int.box(M.wood, -3.65, -0.75, 1.62, 1.72, 0.8, 1.65, { bevel: 0.02, solid: true });
  int.box(M.wainscot, -3.55, -0.85, G, 1.62, 1.26, 1.34, { bevel: 0.01 });
  addDoor({ x: 1.2, y: G, z: 1.2, dir: '+x', swing: 1, label: 'STAFF ONLY' });
  // Stair / bullpen partition
  wall(int, { axis: 'z', from: -4.7, to: 1.26, y0: G, y1: 4.2, layers: plaster(-6.15, -6.03), openings: [doorOp(-3, G)] });
  addDoor({ x: -6.09, y: G, z: -3.5, dir: '+z', swing: 1 });
  // Interview room with observation mirror
  wall(int, { axis: 'x', from: -0.86, to: 2.7, y0: G, y1: 4.2, layers: plaster(-1.26, -1.14), openings: [doorOp(0.2, G)] });
  wall(int, { axis: 'z', from: -4.7, to: -1.26, y0: G, y1: 4.2, layers: plaster(-0.86, -0.74),
    openings: [{ c: -3, w: 1.6, y0: 1.8, y1: 2.8 }] });
  int.box(M.carGlass, -0.81, -0.79, 1.8, 2.8, -3.8, -2.2);
  addDoor({ x: -0.3, y: G, z: -1.2, dir: '+x', swing: 1, label: 'INTERVIEW 1' });

  // Upper floor: captain's office + briefing room
  wall(int, { axis: 'x', from: -0.86, to: 2.7, y0: F2, y1: 8, layers: plaster(0.74, 0.86),
    openings: [doorOp(0.2, F2), { c: 1.8, w: 1.2, y0: 5.4, y1: 6.7 }] });
  windowUnit('x', 0.94, 1, 1.8, 1.2, 5.4, 6.7, { trim: false, blind: 0 });
  wall(int, { axis: 'z', from: 0.86, to: 4.7, y0: F2, y1: 8, layers: plaster(-0.86, -0.74),
    openings: [{ c: 2.8, w: 2, y0: 5.4, y1: 6.7 }] });
  int.box(M.glass, -0.81, -0.79, 5.4, 6.7, 1.8, 3.8);
  addDoor({ x: -0.3, y: F2, z: 0.8, dir: '+x', swing: -1, label: 'CAPTAIN' });
  wall(int, { axis: 'x', from: -6.15, to: 2.7, y0: F2, y1: 8, layers: plaster(-0.86, -0.74), openings: [doorOp(-4.8, F2)] });
  addDoor({ x: -5.3, y: F2, z: -0.8, dir: '+x', swing: 1, label: 'BRIEFING' });

  // Wainscot and baseboard on solid interior wall runs
  for (const [y, runs] of [[G, [[-8.7, -8.68, 1.8, 4.7], [-6.0, -2, 4.68, 4.7], [3, 8.7, -4.7, -4.68]]],
    [F2, [[-6.1, -0.9, -4.7, -4.68], [-0.7, 2.7, -4.7, -4.68]]]]) {
    for (const [x0, x1, z0, z1] of runs) {
      int.box(M.wainscot, x0, x1, y, y + 0.85, z0, z1);
      int.box(M.wood, x0 - 0.01, x1 + 0.01, y + 0.85, y + 0.91, z0 - 0.01, z1 + 0.01, { bevel: 0.01 });
      int.box(M.rubber, x0 - 0.008, x1 + 0.008, y, y + 0.1, z0 - 0.008, z1 + 0.008);
    }
  }

  /* ---------- furniture ---------- */
  function desk(x, y, z, ry, computer = true) {
    int.at(x, y, z, ry, () => {
      int.box(M.wood, -0.8, 0.8, 0.72, 0.77, -0.4, 0.4, { bevel: 0.015 });
      int.box(M.steel, -0.76, -0.34, 0.05, 0.72, -0.36, 0.34, { bevel: 0.012 });
      for (const v of [0.28, 0.5]) int.box(M.iron, -0.66, -0.44, v, v + 0.025, 0.34, 0.365);
      int.box(M.steel, 0.72, 0.76, 0, 0.72, -0.36, 0.34);
      int.box(M.steel, -0.34, 0.72, 0.35, 0.72, -0.37, -0.34);
      if (computer) {
        int.box(M.paintBlack, -0.12, 0.42, 0.9, 1.26, -0.22, -0.18, { bevel: 0.012 });
        int.box(M.screen, -0.09, 0.39, 0.93, 1.23, -0.179, -0.175);
        int.box(M.paintBlack, 0.12, 0.18, 0.77, 0.92, -0.25, -0.22);
        int.box(M.paintBlack, 0.02, 0.28, 0.77, 0.785, -0.29, -0.15);
        int.box(M.paintBlack, -0.07, 0.37, 0.77, 0.792, 0.03, 0.19, { bevel: 0.006 });
      }
      int.box(M.paper, -0.65, -0.4, 0.77, 0.8, -0.1, 0.22);
      int.box(M.navy, -0.66, -0.42, 0.8, 0.83, -0.08, 0.2, { bevel: 0.006 });
      int.solid(-0.8, 0.8, 0, 0.8, -0.4, 0.4);
    });
  }

  /** Movable prop: origin at its base, batched into its own Group. */
  function prop(name, x, y, z, ry, build, mass = 1) {
    const g = new THREE.Group(); g.name = name;
    const b = new Batch(); build(b); b.flush(g);
    g.position.set(x, y, z); g.rotation.y = ry;
    Object.assign(g.userData, { pickable: true, mass });
    zones.props.add(g); pickables.push(g);
    return g;
  }
  const chair = (x, y, z, ry) => prop('chair', x, y, z, ry, b => {
    b.box(M.navy, -0.23, 0.23, 0.45, 0.52, -0.22, 0.23, { bevel: 0.03 });
    b.box(M.navy, -0.21, 0.21, 0.62, 1.0, 0.19, 0.25, { bevel: 0.025 });
    b.rod(M.iron, [0, 0.5, 0.22], [0, 0.65, 0.22], 0.025);
    b.cyl(M.steel, 0, 0.27, 0, 0.035, 0.38);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2, px = Math.cos(a) * 0.28, pz = Math.sin(a) * 0.28;
      b.rod(M.iron, [0, 0.1, 0], [px, 0.07, pz], 0.025);
      b.cyl(M.rubber, px, 0.035, pz, 0.035, 0.04, 'x');
    }
  }, 6);
  const extinguisher = (x, y, z) => prop('extinguisher', x, y, z, 0, b => {
    b.cyl(M.red, 0, 0.24, 0, 0.09, 0.46, 'y', 16);
    b.cyl(M.red, 0, 0.5, 0, 0.09, 0.06, 'y', 16, 0.03);
    b.cyl(M.steel, 0, 0.56, 0, 0.025, 0.07);
    b.box(M.iron, -0.02, 0.1, 0.58, 0.61, -0.015, 0.015);
    b.rod(M.rubber, [0, 0.55, 0.02], [0.02, 0.2, 0.11], 0.014);
    b.box(M.paper, -0.05, 0.05, 0.18, 0.32, 0.086, 0.094);
  }, 5);
  const carton = (x, y, z, ry, s = 0.4) => prop('evidence box', x, y, z, ry, b => {
    b.box(M.cardboard, -s / 2, s / 2, 0, s * 0.7, -s / 2, s / 2, { bevel: 0.012 });
    b.box(M.cardboard, -s / 2 - 0.01, s / 2 + 0.01, s * 0.62, s * 0.74, -s / 2 - 0.01, s / 2 + 0.01, { bevel: 0.01 });
    b.box(M.paper, -s * 0.25, s * 0.25, s * 0.2, s * 0.45, s / 2, s / 2 + 0.005);
    b.box(M.red, -s / 2 - 0.012, s / 2 + 0.012, s * 0.66, s * 0.69, -0.03, 0.03);
  }, 3);
  const mug = (x, y, z) => prop('mug', x, y, z, 0, b => {
    b.cyl(M.paintWhite, 0, 0.05, 0, 0.04, 0.1);
    b.add(M.paintWhite, new THREE.TorusGeometry(0.028, 0.008, 8, 14).translate(0.045, 0.05, 0));
    b.cyl(M.doorWood, 0, 0.101, 0, 0.034, 0.002);
  }, 0.3);

  // Lobby: benches, notice board, plant, kiosk
  function bench(b, x, y, z, ry) {
    b.at(x, y, z, ry, () => {
      for (let i = 0; i < 4; i++) b.box(M.wood, -1, 1, 0.43, 0.47, -0.24 + i * 0.13, -0.13 + i * 0.13, { bevel: 0.012 });
      for (const v of [0.66, 0.82]) b.box(M.wood, -1, 1, v, v + 0.1, -0.3, -0.26, { bevel: 0.012 });
      for (const u of [-0.9, 0, 0.9]) {
        b.box(M.iron, u - 0.03, u + 0.03, 0, 0.43, -0.2, 0.22);
        b.box(M.iron, u - 0.03, u + 0.03, 0.43, 0.92, -0.33, -0.3);
      }
      b.solid(-1, 1, 0, 0.9, -0.33, 0.27);
    });
  }
  bench(int, -4.6, G, 4.3, Math.PI);
  bench(int, -4.6, G, 1.7, 0);
  sign(textPanel(1.6, 1, ['COMMUNITY NOTICES', '• Neighborhood Watch Tue 7PM', '• Report suspicious activity', '• Emergency? Dial 911'],
    { bg: '#b58a58', font: 'Arial' }), -8.69, 2.3, 3, Math.PI / 2, zones.interior);
  sign(textPanel(1.4, 0.35, ['FRONT DESK'], { bg: '#1c2a44', fg: '#ffffff', font: 'Arial' }), -2.2, 3.35, 1.272, 0, zones.interior);
  int.cyl(M.green, 2.25, G + 0.25, 4.25, 0.2, 0.5, 'y', 16, 0.26);
  for (let i = 0; i < 14; i++) {
    const g = new THREE.PlaneGeometry(0.6, 0.6).rotateY(i * 1.7).rotateX((i % 3 - 1) * 0.5)
      .translate(2.25 + Math.sin(i) * 0.12, G + 0.75 + (i % 5) * 0.13, 4.25 + Math.cos(i) * 0.12);
    const n = g.toNonIndexed(); // keep leaf UVs (bypass world UV)
    const leafMesh = new THREE.Mesh(n, M.leaf); zones.interior.add(leafMesh);
  }
  extinguisher(2.45, G, 1.55);
  // Front desk officer station
  desk(-2.2, G, 0.35, 0); chair(-2.2, G, -0.35, Math.PI); mug(-1.6, G + 0.77, 0.3);

  // Bullpen
  for (const [x, z] of [[-4.7, -1.4], [-2.6, -1.4], [-4.7, -3.6], [-2.6, -3.6]]) {
    desk(x, G, z, 0); chair(x, G, z + 0.75, 0);
  }
  mug(-5.3, G + 0.77, -1.3); mug(-2.0, G + 0.77, -3.5);
  for (let i = 0; i < 4; i++) {                                         // filing cabinets
    const z = -0.9 + i * 0.5;
    int.box(M.steel, -6.02, -5.55, G, G + 1.35, z, z + 0.48, { bevel: 0.012, solid: true });
    for (let k = 0; k < 4; k++) int.box(M.iron, -5.55, -5.53, G + 0.22 + k * 0.33, G + 0.25 + k * 0.33, z + 0.15, z + 0.33);
  }
  carton(-5.7, G + 1.35, -0.6, 0.2, 0.35);
  sign(textPanel(2.4, 1.2, ['PRECINCT SECTOR MAP', 'A1   A2   A3', 'B1   B2   B3', 'C1   C2   C3'],
    { bg: '#dfe6da', fg: '#2d4a3a', font: 'Arial' }), -3.4, 2.5, -4.685, 0, zones.interior);

  // Interview room
  int.box(M.steel, 0.3, 1.7, G + 0.72, G + 0.78, -3.45, -2.65, { bevel: 0.02, solid: true });
  int.box(M.iron, 0.9, 1.1, G, G + 0.72, -3.15, -2.95);
  chair(1, G, -2.2, 0); chair(0.6, G, -3.9, Math.PI); chair(1.45, G, -3.9, Math.PI);
  mug(0.55, G + 0.78, -2.9);

  // Booking area (annex)
  int.box(M.wainscot, 5.2, 7.8, G, G + 1.05, 1.5, 2.1, { bevel: 0.02, solid: true });
  int.box(M.steel, 5.1, 7.9, G + 1.05, G + 1.12, 1.42, 2.18, { bevel: 0.02 });
  int.box(M.paintBlack, 5.5, 6.1, G + 1.2, G + 1.55, 1.75, 1.8, { bevel: 0.01 });
  int.box(M.screen, 5.53, 6.07, G + 1.23, G + 1.52, 1.745, 1.75);
  chair(6.2, G, 0.85, Math.PI);
  sign(textPanel(0.9, 2, ["7'0\" ─────", "6'6\" ─────", "6'0\" ─────", "5'6\" ─────", "5'0\" ─────", "4'6\" ─────"],
    { bg: '#e9e6da', fg: '#222', font: 'monospace' }), 8.69, G + 1.5, -0.6, -Math.PI / 2, zones.interior);
  bench(int, 8.3, G, 3.0, -Math.PI / 2);
  extinguisher(3.25, G, 3.9);
  for (let i = 0; i < 5; i++) {                                         // property lockers
    const x = 3.25 + i * 0.38;
    int.box(M.steel, x, x + 0.36, G, G + 0.9, 3.85, 4.3, { bevel: 0.01, solid: true });
    int.box(M.iron, x + 0.27, x + 0.3, G + 0.45, G + 0.58, 3.83, 3.85);
  }
  carton(3.6, G + 0.9, 4.05, 0.1, 0.34);

  // Holding cells
  int.box(M.plaster, 5.8, 5.9, G, 4.2, -4.7, -1.8, { solid: true });
  const barRun = (x0, x1) => {
    for (let x = x0 + 0.03; x < x1; x += 0.12) int.cyl(M.iron, x, G + 1.2, -1.8, 0.018, 2.4);
    for (const y of [0.08, 1.2, 2.36]) int.box(M.iron, x0, x1, G + y - 0.035, G + y + 0.035, -1.83, -1.77);
    int.solid(x0, x1, G, 4.2, -1.84, -1.76);
  };
  barRun(3, 3.9); barRun(4.9, 6.6); barRun(7.6, 8.7);
  for (let x = 3.03; x < 8.7; x += 0.12) int.cyl(M.iron, x, 3.6, -1.8, 0.018, 1.2);
  int.box(M.iron, 3, 8.7, 2.97, 3.08, -1.85, -1.75);
  addDoor({ x: 3.9, y: G, z: -1.72, dir: '+x', h: 2.36, style: 'bars', slide: true });
  addDoor({ x: 6.6, y: G, z: -1.72, dir: '+x', h: 2.36, style: 'bars', slide: true });
  for (const x of [3.05, 5.95]) {
    int.box(M.steel, x, x + 0.75, G + 0.4, G + 0.48, -4.65, -2.8, { bevel: 0.02, solid: true });
    int.box(M.navy, x + 0.04, x + 0.71, G + 0.48, G + 0.56, -4.6, -2.85, { bevel: 0.035 });
    int.cyl(M.steel, x + 2.3, G + 0.22, -4.35, 0.17, 0.44, 'y', 16, 0.23);
    int.box(M.steel, x + 2.05, x + 2.55, G + 0.44, G + 1.05, -4.7, -4.55, { bevel: 0.04 });
  }

  // Upstairs: detective desks (front)
  for (const x of [-4.8, -2.6]) { desk(x, F2, 2.4, 0); chair(x, F2, 3.15, 0); mug(x + 0.6, F2 + 0.77, 2.3); }
  sign(textPanel(2, 1.1, ['CASE BOARD', '#2291  burglary', '#2304  vehicle theft', '#2317  vandalism'],
    { bg: '#e8e4d8', font: 'Arial' }), -3.6, F2 + 1.9, -0.728, 0, zones.interior);
  // Captain's office
  int.box(M.carpet, -0.74, 2.7, F2, F2 + 0.012, 0.86, 4.7);
  desk(1.2, F2 + 0.012, 3.0, Math.PI); chair(1.2, F2 + 0.012, 3.85, 0);
  chair(0.6, F2 + 0.012, 2.0, Math.PI); chair(1.8, F2 + 0.012, 2.0, Math.PI);
  int.box(M.doorWood, 2.3, 2.7, F2, F2 + 1.9, 3.2, 4.4, { bevel: 0.015, solid: true });
  for (let s = 0; s < 3; s++) for (let i = 0; i < 9; i++) {
    const z = 3.3 + i * 0.11, y = F2 + 0.45 + s * 0.5;
    int.box([M.navy, M.red, M.green, M.cardboard][(i + s) % 4], 2.28, 2.3, y, y + 0.3 + (i % 3) * 0.03, z, z + 0.08);
  }
  // Flag
  int.cyl(M.steel, -0.35, F2 + 1.1, 4.35, 0.022, 2.2);
  int.box(M.navy, -0.33, 0.05, F2 + 1.35, F2 + 2.15, 4.34, 4.36);
  // Briefing room
  int.box(M.wood, -4.2, 0.2, F2 + 0.72, F2 + 0.79, -3.2, -2.1, { bevel: 0.03, solid: true });
  for (const x of [-3.6, -0.4]) int.box(M.iron, x - 0.1, x + 0.1, F2, F2 + 0.72, -2.85, -2.45);
  for (const x of [-3.6, -2.5, -1.4, -0.3]) { chair(x, F2, -1.7, 0); chair(x, F2, -3.65, Math.PI); }
  int.box(M.steel, 2.64, 2.7, F2 + 1.0, F2 + 2.4, -4.4, -2.9);
  sign(textPanel(1.4, 1.3, ['ROLL CALL', '07:00  Day', '15:00  Swing', '23:00  Night'],
    { bg: '#f4f5f2', fg: '#173a6b', font: 'Arial' }), 2.635, F2 + 1.7, -3.65, -Math.PI / 2, zones.interior);
  // Locker room + break area (annex upper)
  for (let i = 0; i < 10; i++) {
    const x = 3.3 + i * 0.5;
    int.box(M.wainscot, x, x + 0.48, F2, F2 + 1.9, -4.7, -4.2, { bevel: 0.012, solid: true });
    for (let k = 0; k < 4; k++) int.box(M.iron, x + 0.1, x + 0.38, F2 + 1.55 + k * 0.05, F2 + 1.57 + k * 0.05, -4.2, -4.19);
    int.box(M.steel, x + 0.38, x + 0.42, F2 + 0.95, F2 + 1.1, -4.2, -4.17);
  }
  bench(int, 5.8, F2, -3.2, Math.PI);
  int.box(M.wood, 5.4, 6.8, F2 + 0.72, F2 + 0.77, 1.6, 2.6, { bevel: 0.02, solid: true });
  int.cyl(M.steel, 6.1, F2 + 0.36, 2.1, 0.05, 0.72);
  chair(5.6, F2, 3.1, 0); chair(6.6, F2, 1.1, Math.PI); mug(6, F2 + 0.77, 2);
  int.box(M.wood, 7.9, 8.7, F2, F2 + 0.9, 2.8, 4.2, { bevel: 0.02, solid: true });
  int.box(M.paintBlack, 8.2, 8.55, F2 + 0.9, F2 + 1.3, 3.1, 3.4, { bevel: 0.03 });
  int.box(M.paintWhite, 8.0, 8.7, F2, F2 + 1.8, 1.8, 2.6, { bevel: 0.05, solid: true });
  extinguisher(-5.9, F2, 4.4);

  // Interior lights: visible fixtures everywhere, a few real lights
  for (const [y, list] of [[4.2, [[-4, 3], [0.5, 3], [-4, -2.3], [-1.9, -2.3], [1, -3], [-7.5, 3], [5.8, 1.5], [5.8, -3]]],
    [8.0, [[-4, 2.5], [1, 3], [-3, -2.7], [0.5, -2.7]]], [7.6, [[5.8, -2], [5.8, 2]]]])
    list.forEach(([x, z]) => ceilingPanel(x, y, z));
  for (const [x, y, z, i] of [[-2.5, 3.8, 3, 14], [-3.5, 3.8, -2, 14], [1, 3.8, -3, 7], [5.8, 3.8, 0, 14],
    [-7.3, 4.0, 2.6, 7], [-3, 7.5, 2.5, 14], [1, 7.5, 2.8, 7], [-2, 7.5, -2.7, 14], [5.8, 7.1, 0, 14]])
    pointLight(interiorLights, x, y, z, 0xffeed8, i, 8);

  /* ================= SITE ================= */
  slab(site, M.concrete, -15, 15, 5, 8.6, -0.1, 0.03);
  slab(site, M.concrete, -15, -9.07, -8, 5, -0.1, 0.02);
  slab(site, M.concrete, 9.04, 15, -8, 5, -0.1, 0.02);
  slab(site, M.concrete, -9.07, 9.04, -8, -5.07, -0.1, 0.02);
  slab(site, M.asphalt, -15, 15, 8.85, 16, -0.1, 0.015);
  site.box(M.stone, -15, 15, -0.1, 0.16, 8.6, 8.85, { bevel: 0.04 });
  walkRect(-15, 15, 8.6, 8.85, 0.16);
  for (let i = 0; i < 7; i++) site.box(M.paper, 9.6, 12.4, 0.015, 0.019, 9.3 + i * 0.95, 9.8 + i * 0.95);
  site.box(M.paper, -15, 9, 0.015, 0.018, 12.4, 12.52);

  // Wrought-iron fence (left) and chain-link fence (right)
  for (let x = -14.8; x <= -9.3; x += 0.16) {
    site.cyl(M.iron, x, 0.95, 4.6, 0.014, 1.8, 'y', 6);
    site.cyl(M.iron, x, 1.9, 4.6, 0.03, 0.12, 'y', 6, 0.002);
  }
  for (const y of [0.25, 1.65]) site.box(M.iron, -14.85, -9.1, y, y + 0.05, 4.57, 4.63);
  for (const x of [-14.85, -12, -9.2]) site.box(M.iron, x - 0.06, x + 0.06, 0, 2.05, 4.54, 4.66, { bevel: 0.012 });
  site.solid(-14.9, -9.07, 0, 2, 4.54, 4.66);
  site.box(M.chain, 9.15, 14.8, 0.1, 2.2, 4.595, 4.605);
  site.rod(M.steel, [9.1, 2.2, 4.6], [14.85, 2.2, 4.6], 0.03);
  for (const x of [9.15, 11.05, 12.95, 14.85]) site.cyl(M.steel, x, 1.18, 4.6, 0.04, 2.36);
  site.solid(9.04, 14.9, 0, 2.3, 4.55, 4.65);

  // Street lamps
  for (const x of [-13, 13.6]) {
    site.cyl(M.frame, x, 0.2, 8.2, 0.2, 0.4, 'y', 12, 0.14);
    site.cyl(M.frame, x, 3, 8.2, 0.1, 5.6, 'y', 12, 0.07);
    site.rod(M.frame, [x, 5.8, 8.2], [x, 6.05, 9.3], 0.05);
    site.box(M.frame, x - 0.18, x + 0.18, 5.96, 6.12, 9.15, 9.75, { bevel: 0.05 });
    site.box(M.porchLamp, x - 0.14, x + 0.14, 5.945, 5.962, 9.22, 9.68);
    site.solid(x - 0.2, x + 0.2, 0, 4, 8, 8.4);
    pointLight(exteriorLights, x, 5.7, 9.45, 0xffd29a, 35, 16);
  }
  // Fire hydrant
  site.cyl(M.red, -5.5, 0.35, 8.1, 0.14, 0.65);
  site.cyl(M.red, -5.5, 0.73, 8.1, 0.16, 0.14, 'y', 12, 0.05);
  site.cyl(M.red, -5.5, 0.45, 8.1, 0.07, 0.42, 'x');
  site.solid(-5.7, -5.3, 0, 0.8, 7.9, 8.3);
  // Parking sign
  site.cyl(M.steel, 4.6, 1.3, 8.2, 0.035, 2.6);
  sign(textPanel(0.5, 0.65, ['POLICE', 'VEHICLES', 'ONLY'], { bg: '#f4f4f0', fg: '#9b1b18', font: 'Arial' }), 4.6, 2.35, 8.24, 0, zones.site);
  // Bike rack and dumpster
  for (let i = 0; i < 4; i++)
    site.add(M.steel, new THREE.TorusGeometry(0.38, 0.028, 8, 18, Math.PI).rotateY(Math.PI / 2).translate(-7.8 + i * 0.6, 0.42, 6.3));
  site.box(M.green, 4, 6.4, 0.2, 1.35, -7.3, -5.9, { bevel: 0.07, solid: true });
  site.box(M.iron, 3.95, 6.45, 1.35, 1.45, -7.35, -5.85, { bevel: 0.035 });
  for (const x of [4.6, 5.2, 5.8]) site.box(M.green, x - 0.04, x + 0.04, 0.3, 1.25, -5.9, -5.85);
  for (const x of [4.2, 6.2]) for (const z of [-7.1, -6.1]) site.cyl(M.rubber, x, 0.11, z, 0.11, 0.1, 'x');

  // Trees
  function tree(x, z, h, seed) {
    site.cyl(M.bark, x, h / 2, z, 0.18, h, 'y', 10, 0.11);
    for (let i = 0; i < 6; i++) {
      const a = i * 1.05 + seed;
      site.rod(M.bark, [x, h * 0.7 + i * 0.12, z], [x + Math.cos(a) * 1.1, h + 0.5 + (i % 3) * 0.3, z + Math.sin(a) * 1.1], 0.045);
    }
    const leaves = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.75, 0.75), M.leaf, 260);
    const o = new THREE.Object3D();
    for (let i = 0; i < 260; i++) {
      const a = i * 2.39996 + seed, v = 1 - 2 * (i + 0.5) / 260, r = Math.sqrt(1 - v * v) * (0.55 + 0.45 * ((i * 0.618) % 1));
      o.position.set(x + Math.cos(a) * r * 2, h + 0.9 + v * 1.5, z + Math.sin(a) * r * 2);
      o.rotation.set(i * 0.7, i * 1.3, i * 0.4); o.updateMatrix(); leaves.setMatrixAt(i, o.matrix);
    }
    leaves.castShadow = true; zones.site.add(leaves);
    site.solid(x - 0.2, x + 0.2, 0, h, z - 0.2, z + 0.2);
    site.box(M.iron, x - 0.7, x + 0.7, 0.02, 0.04, z - 0.7, z + 0.7);
  }
  tree(-11.8, 1.8, 3.6, 0.3); tree(-12.6, -4.5, 3.1, 2.1);

  /* ---------- police cruisers ---------- */
  function profile(pts, depth, bevel) {
    const s = new THREE.Shape(pts.map(p => new THREE.Vector2(...p)));
    const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 3 });
    g.translate(0, 0, -depth / 2);
    return g;
  }
  function cruiser(x, z, ry) {
    const car = new THREE.Group(); const b = new Batch();
    b.add(M.paintBlack, profile([[-2.4, 0.42], [-2.42, 0.95], [-1.75, 1.05], [0.95, 1.05], [2.25, 0.86], [2.42, 0.62], [2.38, 0.38],
      [1.95, 0.34], [1.8, 0.7], [1.5, 0.82], [1.2, 0.7], [1.05, 0.34], [-1.05, 0.34], [-1.2, 0.7], [-1.5, 0.82], [-1.8, 0.7], [-1.95, 0.34]], 1.74, 0.07));
    b.add(M.carGlass, profile([[-1.65, 1.08], [-1.05, 1.55], [0.25, 1.58], [1.05, 1.08]], 1.6, 0.04));
    b.box(M.paintWhite, -1.12, 0.3, 1.57, 1.66, -0.81, 0.81, { bevel: 0.045 });
    for (const s of [-1, 1]) {
      b.rod(M.paintBlack, [-0.35, 1.07, s * 0.845], [-0.4, 1.58, s * 0.845], 0.045);
      b.rod(M.paintWhite, [-1.65, 1.08, s * 0.83], [-1.05, 1.57, s * 0.83], 0.05);
      b.rod(M.paintWhite, [0.25, 1.59, s * 0.83], [1.05, 1.09, s * 0.83], 0.045);
      b.box(M.paintWhite, -1.02, 0.98, 0.45, 1.02, s * 0.9 - 0.012, s * 0.9 + 0.012, { bevel: 0.01 });
      b.box(M.paintBlack, -0.015, 0.005, 0.46, 1.0, s * 0.915 - 0.003, s * 0.915 + 0.003);
      for (const u of [-0.3, 0.6]) b.box(M.steel, u, u + 0.16, 0.86, 0.9, s * 0.925 - 0.012, s * 0.925 + 0.012, { bevel: 0.008 });
      b.box(M.paintBlack, 0.82, 1.02, 1.08, 1.24, s * 1.0 - 0.09, s * 1.0 + 0.09, { bevel: 0.05 });
      for (const u of [-1.5, 1.5]) {
        b.cyl(M.rubber, u, 0.36, s * 0.83, 0.36, 0.25, 'z', 28);
        b.cyl(M.steel, u, 0.36, s * 0.96, 0.22, 0.03, 'z', 24);
        b.cyl(M.iron, u, 0.36, s * 0.98, 0.15, 0.02, 'z', 24);
        for (let k = 0; k < 5; k++) {
          const a = k * Math.PI * 0.4;
          b.rod(M.steel, [u, 0.36, s * 0.99], [u + Math.cos(a) * 0.19, 0.36 + Math.sin(a) * 0.19, s * 0.99], 0.025);
        }
      }
      b.box(M.porchLamp, 2.4, 2.49, 0.66, 0.8, s * 0.6 - 0.2, s * 0.6 + 0.2, { bevel: 0.025 });
      b.box(M.beaconRed, -2.51, -2.45, 0.7, 0.9, s * 0.65 - 0.15, s * 0.65 + 0.15, { bevel: 0.02 });
    }
    b.box(M.paintBlack, 2.36, 2.52, 0.34, 0.58, -0.88, 0.88, { bevel: 0.07 });
    b.box(M.paintBlack, -2.54, -2.38, 0.36, 0.62, -0.88, 0.88, { bevel: 0.07 });
    for (const zz of [-0.5, 0.5]) b.rod(M.iron, [2.62, 0.3, zz], [2.6, 0.86, zz], 0.035); // push bumper
    for (const y of [0.55, 0.78]) b.rod(M.iron, [2.62, y, -0.6], [2.62, y, 0.6], 0.028);
    b.box(M.iron, -0.62, -0.18, 1.66, 1.7, -0.68, 0.68);
    b.box(M.beaconRed, -0.56, -0.24, 1.7, 1.82, -0.67, -0.08, { bevel: 0.04 });
    b.box(M.paintWhite, -0.56, -0.24, 1.7, 1.81, -0.08, 0.08, { bevel: 0.02 });
    b.box(M.beaconBlue, -0.56, -0.24, 1.7, 1.82, 0.08, 0.67, { bevel: 0.04 });
    b.flush(car);
    for (const s of [-1, 1]) {
      const d = textPanel(1.5, 0.32, ['POLICE'], { bg: null, fg: '#10203f', border: false, font: 'Arial' });
      d.position.set(0, 0.74, s * 0.918); d.rotation.y = s > 0 ? 0 : Math.PI; car.add(d);
    }
    car.position.set(x, 0.015, z); car.rotation.y = ry; zones.site.add(car);
    const q = new THREE.Box3(new THREE.Vector3(-2.65, 0, -1.05), new THREE.Vector3(2.65, 1.75, 1.05));
    car.updateMatrix(); q.applyMatrix4(car.matrix);
    site.solids.push(q);
    const l = new THREE.PointLight(0xff2222, 0, 10, 2);
    l.position.set(x, 2.1, z); zones.lights.add(l); beacons.push(l);
  }
  cruiser(-8.6, 10.4, 0.06);
  cruiser(6.2, 10.3, Math.PI - 0.04);

  /* ---------- loose outdoor props ---------- */
  const cone = (x, y, z) => prop('cone', x, y, z, 0, b => {
    b.box(M.rubber, -0.22, 0.22, 0, 0.045, -0.22, 0.22, { bevel: 0.015 });
    b.cyl(M.orange, 0, 0.385, 0, 0.16, 0.68, 'y', 18, 0.035);
    b.cyl(M.paintWhite, 0, 0.42, 0, 0.109, 0.12, 'y', 18, 0.087);
  }, 2);
  cone(3.2, 0.015, 9.3); cone(2.4, 0.015, 9.4); cone(9.4, 0.03, 7.6);
  const trashCan = (x, z) => prop('trash can', x, 0.02, z, 0, b => {
    b.cyl(M.green, 0, 0.45, 0, 0.27, 0.9, 'y', 18, 0.31);
    for (const y of [0.15, 0.75]) b.cyl(M.iron, 0, y, 0, 0.32, 0.035, 'y', 18);
    b.cyl(M.iron, 0, 0.96, 0, 0.34, 0.12, 'y', 18, 0.15);
  }, 8);
  trashCan(3.6, 6.2); trashCan(7, -6.5);
  prop('barrel', 7.9, 0.02, -6.3, 0, b => {
    b.cyl(M.wainscot, 0, 0.44, 0, 0.29, 0.88, 'y', 20);
    for (const y of [0.04, 0.3, 0.6, 0.86]) b.cyl(M.steel, 0, y, 0, 0.3, 0.035, 'y', 20);
  }, 15);
  carton(3.2, 0.02, -6.4, 0.4, 0.55); carton(2.7, 0.02, -6.2, -0.2, 0.4);

  /* ================= finalize ================= */
  ext.flush(zones.exterior); int.flush(zones.interior); site.flush(zones.site);
  group.position.copy(options.position ?? new THREE.Vector3());
  group.rotation.y = options.rotationY ?? 0; // use multiples of 90° so AABBs stay exact
  scene.add(group);

  const localSolids = [...ext.solids, ...int.solids, ...site.solids];
  const colliders = localSolids.map(b => b.clone());
  doors.forEach(d => colliders.push(d.collider));

  function refreshColliders() {
    group.updateMatrixWorld(true);
    localSolids.forEach((b, i) => colliders[i].copy(b).applyMatrix4(group.matrixWorld));
    doors.forEach(d => d.t < 0.6 ? d.collider.copy(d.local).applyMatrix4(group.matrixWorld) : d.collider.makeEmpty());
  }
  refreshColliders();

  /* ---------- runtime API ---------- */
  function toggleDoor(d) {
    d.open = !d.open;
    if (d.partner) d.partner.open = d.open;
  }
  const ray = new THREE.Raycaster(), hitPoint = new THREE.Vector3();
  /** Call on "E": toggles the door at screen centre if nothing solid is in front. */
  function interact(camera, reach = 2.8) {
    ray.setFromCamera({ x: 0, y: 0 }, camera);
    ray.far = reach;
    const hit = ray.intersectObjects(zones.doors.children, true)[0];
    if (!hit) return false;
    const d = hit.object.userData.door;
    for (const c of colliders) {
      if (c === d.collider || c.isEmpty() || !ray.ray.intersectBox(c, hitPoint)) continue;
      if (hitPoint.distanceTo(ray.ray.origin) < hit.distance - 0.15) return false;
    }
    toggleDoor(d);
    return true;
  }

  let night = 0, clock = 0;
  function setTimeOfDay(hour) {
    const day = THREE.MathUtils.clamp(Math.sin(((hour - 6) / 12) * Math.PI) * 2.5, 0, 1);
    night = 1 - day;
    interiorLights.forEach(o => (o.light.intensity = o.base * (0.45 + 0.55 * night)));
    exteriorLights.forEach(o => (o.light.intensity = o.base * night));
    M.porchLamp.emissiveIntensity = night * 3;
    M.ceilingLamp.emissiveIntensity = 0.6 + night * 0.9;
    M.screen.emissiveIntensity = 0.6 + night * 0.6;
  }

  const worldPos = new THREE.Vector3();
  function update(dt, camera) {
    clock += dt;
    for (const d of doors) {
      const target = d.open ? 1 : 0;
      if (d.t === target) continue;
      d.t = THREE.MathUtils.clamp(d.t + Math.sign(target - d.t) * dt * 1.8, 0, 1);
      const k = d.t * d.t * (3 - 2 * d.t);
      if (d.slide) d.pivot.position.x = d.home.x + k * d.w;
      else d.pivot.rotation.y = d.base + d.swing * k * Math.PI * 0.52;
      if (d.t > 0.6) d.collider.makeEmpty();
      else d.collider.copy(d.local).applyMatrix4(group.matrixWorld);
    }
    const phase = Math.floor(clock * 4) % 2;
    const flashing = options.beacons ?? true;
    M.beaconRed.emissiveIntensity = flashing && phase === 0 ? 3 : 0.15;
    M.beaconBlue.emissiveIntensity = flashing && phase === 1 ? 3 : 0.15;
    beacons.forEach(l => {
      l.color.set(phase ? 0x2255ff : 0xff2222);
      l.intensity = flashing ? 4 + night * 18 : 0;
    });
    // Cheap distance culling for large maps
    if (camera) {
      const dist = camera.position.distanceTo(group.getWorldPosition(worldPos));
      zones.interior.visible = zones.props.visible = zones.doors.visible = dist < 120;
    }
  }
  setTimeOfDay(options.hour ?? 14);

  return { group, zones, colliders, walkables, doors, pickables, materials: M,
    lights: { interior: interiorLights, exterior: exteriorLights, beacons },
    update, interact, toggleDoor, setTimeOfDay, refreshColliders };
}