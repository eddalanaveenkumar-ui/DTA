// supermarket.js — enterable supermarket, anchored at (0,0,0) on the ground.
// Front faces +Z. 1 unit = 1 metre.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { createMaterials, signTexture, rng } from './textures.js';

const FLOOR = 0.15, ROOF = 7.0, PARAPET = 8.1;
const V = (x, y, z) => new THREE.Vector3(x, y, z);

// World-space planar UVs so every surface tiles at the correct physical scale
function worldUV(g, [tu, tv]) {
  const p = g.attributes.position, uv = g.attributes.uv;
  const a = V(), b = V(), c = V(), n = V(), e = V();
  for (let i = 0; i < p.count; i += 3) {
    a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1); c.fromBufferAttribute(p, i + 2);
    n.subVectors(c, b).cross(e.subVectors(a, b));
    const ax = Math.abs(n.x), ay = Math.abs(n.y), az = Math.abs(n.z);
    [a, b, c].forEach((q, k) => {
      if (ay >= ax && ay >= az) uv.setXY(i + k, q.x / tu, q.z / tv);
      else if (ax >= az) uv.setXY(i + k, q.z / tu, q.y / tv);
      else uv.setXY(i + k, q.x / tu, q.y / tv);
    });
  }
}

// Merges static geometry by material to keep draw calls low
class Batcher {
  constructor() { this.map = new Map(); }
  add(geo, mat) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    g.clearGroups();
    if (mat.userData.tile) worldUV(g, mat.userData.tile);
    if (!this.map.has(mat)) this.map.set(mat, []);
    this.map.get(mat).push(g);
  }
  build(parent) {
    const meshes = [];
    for (const [mat, list] of this.map) {
      const mesh = new THREE.Mesh(mergeGeometries(list, false), mat);
      mesh.castShadow = !mat.transparent; mesh.receiveShadow = true;
      parent.add(mesh); meshes.push(mesh);
      list.forEach(g => g.dispose());
    }
    return meshes;
  }
}

export function createSupermarket(scene, materials = {}, options = {}) {
  const M = { ...createMaterials(), ...materials };
  const R = rng(options.seed ?? 7);
  const pickR = (arr) => arr[(R() * arr.length) | 0];

  const root = new THREE.Group(); root.name = 'Supermarket';
  const interiorLights = new THREE.Group(), exteriorLights = new THREE.Group();
  interiorLights.name = 'interiorLights'; exteriorLights.name = 'exteriorLights';
  root.add(interiorLights, exteriorLights);

  const solidBatch = new Batcher(), walkBatch = new Batcher();
  const localBoxes = [], colliders = [], walkables = [], doors = [], pickables = [], fans = [];
  const inst = { box: [], can: [], bottle: [], fruit: [], leaf: [] };

  /* ───────────────────────── primitives ───────────────────────── */
  const solid = (x0, x1, y0, y1, z0, z1) => localBoxes.push(new THREE.Box3(
    V(Math.min(x0, x1), Math.min(y0, y1), Math.min(z0, z1)),
    V(Math.max(x0, x1), Math.max(y0, y1), Math.max(z0, z1))));

  function emit(geo, mat, o = {}) {
    if (o.matrix) geo.applyMatrix4(o.matrix);
    (o.walk ? walkBatch : solidBatch).add(geo, mat);
  }
  // box from size + centre
  function box(w, h, d, x, y, z, mat, o = {}) {
    const g = o.r ? new RoundedBoxGeometry(w, h, d, 2, Math.min(o.r, w / 2.01, h / 2.01, d / 2.01))
                  : new THREE.BoxGeometry(w, h, d);
    if (o.rx) g.rotateX(o.rx);
    if (o.ry) g.rotateY(o.ry);
    if (o.rz) g.rotateZ(o.rz);
    g.translate(x, y, z);
    emit(g, mat, o);
    if (o.collide) {
      g.computeBoundingBox();
      localBoxes.push(g.boundingBox.clone());
    }
  }
  // box from bounds
  const bx = (x0, x1, y0, y1, z0, z1, mat, o) =>
    box(Math.abs(x1 - x0), Math.abs(y1 - y0), Math.abs(z1 - z0), (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, mat, o);
  // box addressed along a wall: axis 'x' runs along X at z=c, axis 'z' runs along Z at x=c
  const abox = (axis, a0, a1, c0, c1, y0, y1, mat, o) =>
    axis === 'x' ? bx(a0, a1, y0, y1, c0, c1, mat, o) : bx(c0, c1, y0, y1, a0, a1, mat, o);

  function cyl(rt, rb, h, x, y, z, mat, o = {}) {
    const g = new THREE.CylinderGeometry(rt, rb, h, o.seg ?? 14);
    if (o.rx) g.rotateX(o.rx);
    if (o.rz) g.rotateZ(o.rz);
    g.translate(x, y, z);
    emit(g, mat, o);
  }
  function rod(p1, p2, r, mat, o = {}) {
    const dir = p2.clone().sub(p1), g = new THREE.CylinderGeometry(r, r, dir.length(), 8);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), dir.normalize()));
    g.translate((p1.x + p2.x) / 2, (p1.y + p2.y) / 2, (p1.z + p2.z) / 2);
    emit(g, mat, o);
  }
  function addInstance(type, x, y, z, sx, sy, sz, color, ry = 0) {
    inst[type].push({
      m: new THREE.Matrix4().compose(V(x, y, z), new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0), ry), V(sx, sy, sz)),
      c: new THREE.Color(color)
    });
  }
  function sign(text, w, h, x, y, z, ry = 0, opts = {}, glow = 0.25) {
    const tex = signTexture(text, opts);
    const mat = new THREE.MeshStandardMaterial({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: glow, roughness: 0.6 });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    mesh.position.set(x, y, z); mesh.rotation.y = ry; root.add(mesh);
    return mesh;
  }

  /* ───────────────────── walls and windows ───────────────────── */
  function wall(axis, c, a0, a1, y0, y1, { t = 0.4, out = 1, ext = M.stucco, int = M.paint, openings = [] } = {}) {
    const piece = (p, q, lo, hi) => {
      if (q - p < 0.01 || hi - lo < 0.01) return;
      abox(axis, p, q, c, c + out * t / 2, lo, hi, ext);
      abox(axis, p, q, c - out * t / 2, c, lo, hi, int);
      axis === 'x' ? solid(p, q, lo, hi, c - t / 2, c + t / 2) : solid(c - t / 2, c + t / 2, lo, hi, p, q);
    };
    let cur = a0;
    [...openings].sort((m, n) => m.a - n.a).forEach(op => {
      piece(cur, op.a, y0, y1);
      piece(op.a, op.b, y0, op.bottom);
      piece(op.a, op.b, op.top, y1);
      cur = op.b;
    });
    piece(cur, a1, y0, y1);
  }

  function windowUnit(axis, c, a, b, y0, y1, out = 1, mullions = 3) {
    const f = 0.09, d = 0.12;
    const bar = (p, q, lo, hi) => abox(axis, p, q, c - d / 2, c + d / 2, lo, hi, M.darkMetal);
    bar(a, a + f, y0, y1); bar(b - f, b, y0, y1); bar(a, b, y0, y0 + f); bar(a, b, y1 - f, y1);
    for (let i = 1; i < mullions; i++) { const p = a + (b - a) * i / mullions; bar(p - f / 3, p + f / 3, y0, y1); }
    bar(a, b, y1 - 0.75, y1 - 0.69);                                                   // transom
    abox(axis, a, b, c - 0.01, c + 0.01, y0, y1, M.glass);
    abox(axis, a - 0.12, b + 0.12, c + out * 0.1, c + out * 0.34, y0 - 0.1, y0, M.stone);   // exterior sill
    abox(axis, a - 0.12, b + 0.12, c + out * 0.19, c + out * 0.27, y1, y1 + 0.18, M.stone); // header trim
    abox(axis, a, b, c - out * 0.34, c - out * 0.18, y0 - 0.05, y0, M.white);             // interior stool
    axis === 'x' ? solid(a, b, y0, y1, c - 0.08, c + 0.08) : solid(c - 0.08, c + 0.08, y0, y1, a, b);
  }

  /* ───────────────────────── doors ───────────────────────── */
  function registerDoor(name, hit /* [w,h,d,x,y,z] */) {
    const group = new THREE.Group(); group.name = name; root.add(group);
    const door = { group, t: 0, target: 0, parts: [], boxes: [] };
    group.userData = { interactive: 'door', door, toggle: () => { door.target = door.target ? 0 : 1; } };
    if (hit) {
      const h = new THREE.Mesh(new THREE.BoxGeometry(hit[0], hit[1], hit[2]), new THREE.MeshBasicMaterial({ visible: false }));
      h.position.set(hit[3], hit[4], hit[5]); group.add(h);
    }
    doors.push(door);
    return door;
  }
  const part = (parent, w, h, d, x, y, z, mat) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z); m.castShadow = !mat.transparent; m.receiveShadow = true;
    parent.add(m); return m;
  };
  function leaf(w, h, glazed, handleX) {
    const g = new THREE.Group(), f = 0.09;
    if (glazed) {
      [-1, 1].forEach(s => part(g, f, h, 0.07, s * (w - f) / 2, h / 2, 0, M.darkMetal));
      part(g, w, f, 0.07, 0, h - f / 2, 0, M.darkMetal);
      part(g, w, 0.22, 0.07, 0, 0.11, 0, M.darkMetal);
      part(g, w - f * 2, h - 0.3, 0.02, 0, h / 2 + 0.07, 0, M.glass);
      part(g, w * 0.7, 0.05, 0.015, 0, 1.45, 0.02, M.white);                            // safety decal
    } else {
      part(g, w, h, 0.07, 0, h / 2, 0, M.galvanized);
      part(g, w * 0.8, 0.3, 0.085, 0, 0.3, 0, M.steel);                                  // kick plate
    }
    [-1, 1].forEach(s => part(g, 0.04, 0.4, 0.05, handleX, 1.1, s * 0.075, M.steel));
    return g;
  }
  function swingDoor(name, hit, leaves) {
    const door = registerDoor(name, hit);
    leaves.forEach(({ hinge, width, height, base, open, glazed = false }) => {
      const pivot = new THREE.Group(); pivot.position.set(...hinge); pivot.rotation.y = base;
      const l = leaf(width - 0.04, height, glazed, width / 2 - 0.16); l.position.x = width / 2;
      pivot.add(l); door.group.add(pivot);
      door.parts.push(t => { pivot.rotation.y = base + open * t; });
      door.boxes.push({ obj: l, box: new THREE.Box3() });
    });
    return door;
  }
  function slidingDoor(name, cx, z, width, height) {
    const door = registerDoor(name, [width, height, 0.5, cx, FLOOR + height / 2, z]);
    [-1, 1].forEach(s => {
      const l = leaf(width / 2, height, true, -s * (width / 4 - 0.15));
      const x0 = cx + s * width / 4; l.position.set(x0, FLOOR, z); door.group.add(l);
      door.parts.push(t => { l.position.x = x0 + s * (width / 2 - 0.12) * t; });
      door.boxes.push({ obj: l, box: new THREE.Box3() });
    });
  }
  function rollDoor(name, cx, z, width, height) {
    const door = registerDoor(name, [width, height, 0.6, cx, FLOOR + height / 2, z]);
    const curtain = new THREE.Group(); curtain.position.set(cx, FLOOR + height, z);
    const n = Math.round(height / 0.22), sh = height / n;
    for (let i = 0; i < n; i++) part(curtain, width, sh - 0.012, 0.07, 0, -(i + 0.5) * sh, i % 2 * 0.012, M.galvanized);
    part(curtain, width, 0.1, 0.12, 0, -height + 0.05, 0, M.yellow);
    door.group.add(curtain);
    door.parts.push(t => { curtain.scale.y = 1 - 0.93 * t; });
    door.boxes.push({ obj: curtain, box: new THREE.Box3() });
  }

  /* ═══════════════════════ GROUND & SITE BASE ═══════════════════════ */
  bx(-46, 50, -0.3, 0, -30, 60, M.asphalt, { walk: true });
  bx(-31, 31, 0, FLOOR, 19, 24.5, M.concrete, { walk: true });                  // front walk
  bx(-31, -28, 0, FLOOR, -19, 19, M.concrete, { walk: true });
  bx(-28, 28, 0, FLOOR - 0.005, -18.6, 19, M.floorTile, { walk: true });        // sales floor
  bx(28, 36.6, 0, FLOOR, -16.6, -2, M.concrete, { walk: true });                // receiving floor
  bx(-31, 31, 0, FLOOR + 0.01, 24.5, 24.75, M.stone, { walk: true });           // curb

  /* ═══════════════════════ MAIN SHELL ═══════════════════════ */
  const frontWindows = [-28, -23, -18, -13, 8, 13, 18, 23].map(p => ({ a: p + 0.8, b: p + 4.2, bottom: 0.9, top: 3.8 }));
  wall('x', 18.8, -28, -8, 0, PARAPET, { openings: frontWindows.filter(w => w.a < 0) });
  wall('x', 18.8, 8, 28, 0, PARAPET, { openings: frontWindows.filter(w => w.a > 0) });
  wall('x', 18.8, -8, 8, 0, 9.8, { ext: M.stuccoLight, openings: [{ a: -6, b: 6, bottom: FLOOR, top: 4.1 }] });
  frontWindows.forEach(w => windowUnit('x', 18.8, w.a, w.b, w.bottom, w.top));

  wall('x', -18.8, -28, 28, 0, PARAPET, { out: -1, openings: [{ a: -11, b: -9.6, bottom: FLOOR, top: 2.5 }] });
  const leftWin = [{ a: 8, b: 12, bottom: 1.2, top: 3.6 }, { a: 13, b: 17, bottom: 1.2, top: 3.6 }];
  wall('z', -27.8, -18.6, 18.6, 0, PARAPET, { out: -1, openings: [] });
  wall('z', 27.8, -18.6, 18.6, 0, PARAPET, { openings: [{ a: -12, b: -9, bottom: FLOOR, top: 3.0 }, ...leftWin] });
  leftWin.forEach(w => windowUnit('z', 27.8, w.a, w.b, w.bottom, w.top, 1, 3));

  // Brick wainscot, stone water-table, cornice and coping
  [[-28, -8.1], [8.1, 28]].forEach(([a, b]) => {
    frontWindows.filter(w => w.a >= a && w.b <= b).forEach(w => bx(w.a, w.b, 0, 0.8, 19, 19.08, M.brick));
    for (let p = a; p < b - 1; p += 5) { bx(p, p + 0.9, 0, 0.9, 19, 19.1, M.brick); bx(p + 4.1, p + 5, 0, 0.9, 19, 19.1, M.brick); }
    bx(a, b, 5.3, 5.55, 19, 19.22, M.stone, { r: 0.05 });
    bx(a, b, 5.6, PARAPET, 19, 19.04, M.stuccoLight);
    bx(a, b, PARAPET - 0.45, PARAPET - 0.2, 19, 19.25, M.stone, { r: 0.05 });
  });
  [[-28.22, -27.38], [27.38, 28.22]].forEach(([x0, x1]) => bx(x0, x1, PARAPET, PARAPET + 0.18, -19.1, 19.1, M.darkMetal, { r: 0.04 }));
  bx(-28.2, 28.2, PARAPET, PARAPET + 0.18, -19.22, -18.38, M.darkMetal, { r: 0.04 });
  [[-28.2, -8], [8, 28.2]].forEach(([a, b]) => bx(a, b, PARAPET, PARAPET + 0.18, 18.38, 19.22, M.darkMetal, { r: 0.04 }));
  // side and rear base course
  bx(-28.12, -28, 0, 1.1, -19, 19, M.brick);
  bx(28, 28.12, 0, 1.1, -1.8, 7.9, M.brick); bx(28, 28.12, 0, 1.1, 17.1, 19, M.brick);
  bx(-28, -11.1, 0, 1.1, -19.12, -19, M.brick); bx(-9.5, 28, 0, 1.1, -19.12, -19, M.brick);
  for (let z = -13; z <= 13; z += 6.5) bx(-28.18, -28, 0, PARAPET, z - 0.4, z + 0.4, M.brick);

  // Front pilasters with stone bases, caps and lanterns
  [-27.6, -23, -18, -13, 13, 18, 23, 27.6].forEach(p => {
    bx(p - 0.5, p + 0.5, 0, PARAPET + 0.2, 19, 19.4, M.brick); solid(p - 0.5, p + 0.5, 0, 4, 19, 19.4);
    bx(p - 0.6, p + 0.6, 0, 0.45, 19, 19.5, M.stone, { r: 0.04 });
    bx(p - 0.62, p + 0.62, PARAPET + 0.2, PARAPET + 0.45, 18.6, 19.55, M.stone, { r: 0.06 });
    box(0.22, 0.45, 0.2, p, 3.2, 19.5, M.darkMetal, { r: 0.03 });
    box(0.14, 0.3, 0.06, p, 3.18, 19.61, M.lampExterior);
  });

  /* ─────────────── entrance portal, sign, canopies ─────────────── */
  [-7.1, 7.1].forEach(x => {
    bx(x - 1.1, x + 1.1, 0, 9.9, 19, 20.3, M.brick); solid(x - 1.1, x + 1.1, 0, 9.9, 19, 20.3);
    bx(x - 1.2, x + 1.2, 0, 0.55, 19, 20.4, M.stone, { r: 0.05 });
    bx(x - 1.2, x + 1.2, 5.3, 5.6, 19, 20.42, M.stone, { r: 0.05 });
    bx(x - 1.28, x + 1.28, 9.9, 10.25, 18.5, 20.5, M.stone, { r: 0.08 });
  });
  bx(-6, 6, 5.2, 9.5, 19, 19.6, M.stuccoLight);
  bx(-6.1, 6.1, 9.5, 9.95, 18.5, 19.95, M.stone, { r: 0.1 });
  bx(-6, 6, 5.2, 5.5, 19.6, 19.78, M.stone, { r: 0.04 });
  bx(-5.6, 5.6, 6.35, 8.75, 19.6, 19.7, M.darkMetal, { r: 0.04 });
  sign('SUPERMARKET', 11, 2.2, 0, 7.55, 19.72, 0, { w: 1280, h: 256, font: 'bold 170px Arial' }, 0.3);
  [-8.1, 8.1].forEach(x => bx(x - 0.2, x + 0.2, ROOF, 9.8, 15.5, 18.6, M.stuccoLight, { collide: true }));

  function canopy(x0, x1, y, depth) {
    bx(x0, x1, y, y + 0.22, 19, 19 + depth, M.darkMetal, { r: 0.04 });
    bx(x0, x1, y - 0.05, y + 0.27, 19 + depth, 19.1 + depth, M.darkMetal);
    for (let x = x0 + 0.2; x < x1; x += 0.6) bx(x, x + 0.05, y + 0.22, y + 0.26, 19, 19 + depth, M.darkMetal);
    for (let x = x0 + 0.8; x <= x1 - 0.5; x += 4.6) {
      rod(V(x, y + 0.2, 19 + depth - 0.15), V(x, y + 1.3, 19.1), 0.025, M.steel);
      box(0.5, 0.04, 0.3, x, y - 0.02, 19 + depth * 0.6, M.lampExterior);
    }
  }
  canopy(-27.3, -8.3, 4.15, 1.9); canopy(8.3, 27.3, 4.15, 1.9); canopy(-5.95, 5.95, 4.3, 2.8);

  // Entrance glazing: fixed lights + two automatic sliding pairs
  [[-6, -5], [-1.4, 1.4], [5, 6]].forEach(([a, b]) => windowUnit('x', 18.8, a, b, FLOOR, 3.15, 1, 2));
  bx(-6, 6, 3.15, 3.3, 18.55, 18.95, M.darkMetal);
  windowUnit('x', 18.8, -6, 6, 3.3, 4.1, 1, 10);
  [-3.2, 3.2].forEach((x, i) => {
    slidingDoor(i ? 'exitDoor' : 'entryDoor', x, 18.66, 3.6, 3.0);
    box(0.4, 0.12, 0.14, x, 3.22, 18.98, M.black, { r: 0.02 });             // motion sensor
    bx(x - 1.8, x + 1.8, FLOOR, FLOOR + 0.012, 19.1, 20.6, M.rubber);      // entry mat
  });
  sign('ENTRANCE', 1.8, 0.42, -3.2, 3.72, 18.93, 0, { bg: '#1f6b3a', fg: '#fff', w: 512, h: 128, font: 'bold 76px Arial' });
  sign('EXIT', 1.8, 0.42, 3.2, 3.72, 18.93, 0, { bg: '#a5161c', fg: '#fff', w: 512, h: 128, font: 'bold 76px Arial' });

  /* ═══════════════════════ ROOF & CEILING ═══════════════════════ */
  const HOLE = { x0: 21.6, x1: 25.4, z0: -18.6, z1: -10.2 };
  function deck(y0, y1, mat, o) {
    bx(-27.6, HOLE.x0, y0, y1, -18.6, 18.6, mat, o);
    bx(HOLE.x1, 27.6, y0, y1, -18.6, 18.6, mat, o);
    bx(HOLE.x0, HOLE.x1, y0, y1, HOLE.z1, 18.6, mat, o);
  }
  deck(ROOF - 0.2, ROOF, M.roof, { walk: true });
  deck(5.6, 5.66, M.ceiling);

  /* ═══════════════════════ STAIRWELL (to roof) ═══════════════════════ */
  wall('z', 21.7, -18.6, -10.2, 0, 9.6, { t: 0.2, out: -1, ext: M.paint, openings: [{ a: -11.8, b: -10.6, bottom: ROOF, top: 9.3 }] });
  wall('z', 25.3, -18.6, -10.2, 0, 9.6, { t: 0.2, ext: M.paint });
  wall('x', -10.3, 21.8, 25.2, 0, 9.6, { t: 0.2, ext: M.paint, openings: [{ a: 22, b: 23.2, bottom: FLOOR, top: 2.45 }] });
  wall('x', -18.7, 21.6, 25.4, PARAPET, 9.6, { t: 0.2, out: -1 });
  bx(21.45, 25.55, 9.6, 9.82, -18.95, -10.05, M.darkMetal, { r: 0.05 });
  const rise = (ROOF - FLOOR) / 36, run = 0.28;
  for (let i = 0; i < 18; i++) {
    const t1 = FLOOR + (i + 1) * rise, t2 = FLOOR + (18 + i + 1) * rise;
    bx(21.8, 23.4, t1 - rise - 0.14, t1, -12 - (i + 1) * run, -12 - i * run, M.concrete, { walk: true });
    bx(23.6, 25.2, t2 - rise - 0.14, t2, -17.04 + i * run, -17.04 + (i + 1) * run, M.concrete, { walk: true });
    bx(21.8, 23.4, t1, t1 + 0.012, -12 - i * run - 0.06, -12 - i * run, M.yellow);
    bx(23.6, 25.2, t2, t2 + 0.012, -17.04 + i * run, -17.04 + i * run + 0.06, M.yellow);
  }
  const mid = FLOOR + 18 * rise;
  bx(21.8, 25.2, mid - 0.2, mid, -18.6, -17.04, M.concrete, { walk: true });
  bx(21.8, 25.2, ROOF - 0.2, ROOF, -12, -10.4, M.concrete, { walk: true });
  bx(21.6, 21.8, ROOF - 0.2, ROOF, -11.8, -10.6, M.concrete, { walk: true });
  bx(23.42, 23.58, 0, PARAPET, -17.04, -12, M.paint, { collide: true });          // spine wall
  bx(21.8, 23.5, ROOF + 1.02, ROOF + 1.1, -12.08, -12, M.yellow);                 // top guard rail
  for (let x = 21.85; x < 23.5; x += 0.3) bx(x, x + 0.04, ROOF, ROOF + 1.02, -12.06, -12.02, M.darkMetal);
  solid(21.8, 23.5, ROOF, ROOF + 1.1, -12.1, -12);
  rod(V(21.88, FLOOR + 1, -12), V(21.88, mid + 1, -17.04), 0.03, M.yellow);
  rod(V(25.12, mid + 1, -17.04), V(25.12, ROOF + 1, -12), 0.03, M.yellow);
  swingDoor('stairDoor', [1.2, 2.3, 0.3, 22.6, 1.3, -10.3], [{ hinge: [22, FLOOR, -10.25], width: 1.2, height: 2.28, base: 0, open: -1.65 }]);
  swingDoor('roofDoor', [0.3, 2.3, 1.2, 21.7, ROOF + 1.15, -11.2], [{ hinge: [21.65, ROOF, -11.8], width: 1.2, height: 2.28, base: -Math.PI / 2, open: -1.65 }]);
  sign('ROOF ACCESS', 1.1, 0.28, 22.6, 2.75, -10.18, 0, { bg: '#1f6b3a', fg: '#fff', w: 512, h: 128, font: 'bold 66px Arial' });

  /* ═══════════════════════ ROOF EQUIPMENT ═══════════════════════ */
  function rtu(x, z, w, d) {
    bx(x - w / 2 - 0.15, x + w / 2 + 0.15, ROOF, ROOF + 0.25, z - d / 2 - 0.15, z + d / 2 + 0.15, M.darkMetal);
    box(w, 1.35, d, x, ROOF + 0.93, z, M.galvanized, { r: 0.08 });
    solid(x - w / 2, x + w / 2, ROOF, ROOF + 1.65, z - d / 2, z + d / 2);
    for (let i = 0; i < 9; i++) box(w * 0.42, 0.035, 0.05, x - w * 0.24, ROOF + 0.5 + i * 0.1, z + d / 2 + 0.02, M.darkMetal, { rx: 0.4 });
    box(w * 0.3, 0.9, 0.04, x + w * 0.27, ROOF + 0.9, z + d / 2 + 0.01, M.steel);
    [-w / 4, w / 4].forEach(dx => {
      cyl(0.52, 0.55, 0.16, x + dx, ROOF + 1.68, z, M.darkMetal, { seg: 24 });
      const fan = new THREE.Group(); fan.position.set(x + dx, ROOF + 1.78, z); root.add(fan); fans.push(fan);
      for (let k = 0; k < 4; k++) part(fan, 0.85, 0.02, 0.14, 0, 0, 0, M.black).rotation.y = k * Math.PI / 4;
      for (let k = -4; k <= 4; k++) box(0.015, 0.015, 2 * Math.sqrt(0.27 - (k * 0.11) ** 2), x + dx + k * 0.11, ROOF + 1.83, z, M.steel);
    });
    bx(x + w / 2, x + w / 2 + 1.1, ROOF + 0.4, ROOF + 0.95, z - 0.4, z + 0.4, M.galvanized, { collide: true });
    bx(x + w / 2 + 0.6, x + w / 2 + 1.1, ROOF, ROOF + 0.4, z - 0.4, z + 0.4, M.galvanized);
  }
  [[-19, -8, 3.6, 2.4], [-5, -10, 3, 2.2], [9, -6, 3.6, 2.4], [-15, 7, 2.8, 2], [13, 8, 3, 2.2], [1, 2, 2.4, 1.8]].forEach(a => rtu(...a));
  for (let i = 0; i < 14; i++) {
    const x = -25 + R() * 44, z = -3 + (R() - 0.5) * 3;
    cyl(0.13, 0.13, 0.55, x, ROOF + 0.27, z + 14 * (i % 2) - 8, M.galvanized);
    cyl(0.24, 0.2, 0.14, x, ROOF + 0.6, z + 14 * (i % 2) - 8, M.darkMetal);
  }
  rod(V(-24, ROOF + 0.18, 13), V(18, ROOF + 0.18, 13), 0.06, M.yellow);
  rod(V(18, ROOF + 0.18, 13), V(18, ROOF + 0.18, -15), 0.06, M.yellow);
  for (let x = -22; x < 18; x += 4) box(0.25, 0.14, 0.4, x, ROOF + 0.07, 13, M.rubber);
  rod(V(-26, ROOF, -16), V(-26, ROOF + 3.4, -16), 0.04, M.steel);                  // antenna
  for (let y = 1.6; y <= 3.2; y += 0.4) rod(V(-26.5, ROOF + y, -16), V(-25.5, ROOF + y, -16), 0.015, M.steel);

  // Downspouts, scuppers, meters, conduit
  [[-28.3, -17], [-28.3, 4], [-28.3, 17], [28.3, 2]].forEach(([x, z]) => {
    box(0.3, 0.35, 0.4, x, 7.4, z, M.darkMetal, { r: 0.04 });
    rod(V(x, 7.3, z), V(x, 0.3, z), 0.075, M.darkMetal);
    for (let y = 1; y < 7; y += 2) box(0.2, 0.06, 0.2, x, y, z, M.steel);
  });
  for (let i = 0; i < 3; i++) {
    const x = 3 + i * 0.8;
    box(0.6, 0.85, 0.22, x, 1.5, -19.16, M.galvanized, { r: 0.03, collide: true });
    cyl(0.16, 0.16, 0.1, x, 1.65, -19.3, M.carGlass, { rx: Math.PI / 2 });
    rod(V(x, 1.93, -19.15), V(x, 6.2, -19.15), 0.035, M.galvanized);
  }
  rod(V(3, 6.2, -19.15), V(16, 6.2, -19.15), 0.035, M.galvanized);

  swingDoor('rearDoor', [1.4, 2.35, 0.5, -10.3, 1.33, -18.8], [{ hinge: [-11, FLOOR, -18.8], width: 1.4, height: 2.33, base: 0, open: 1.65 }]);

  /* ═══════════════════════ LOADING ANNEX ═══════════════════════ */
  wall('x', -2.2, 28, 37, 0, 6, { openings: [{ a: 28.8, b: 32.2, bottom: FLOOR, top: 4.2 }, { a: 33, b: 36.4, bottom: FLOOR, top: 4.2 }] });
  wall('z', 36.8, -16.6, -2.4, 0, 6);
  wall('x', -16.8, 28, 37, 0, 6, { out: -1, openings: [{ a: 30, b: 31.4, bottom: FLOOR, top: 2.5 }] });
  bx(28, 36.6, 5.1, 5.3, -16.6, -2.4, M.roof, { walk: true });
  bx(28, 37.1, 6, 6.16, -2.45, -1.9, M.darkMetal); bx(28, 37.1, 6, 6.16, -17.1, -16.55, M.darkMetal);
  bx(36.55, 37.1, 6, 6.16, -17, -2, M.darkMetal);
  rollDoor('dockDoorA', 30.5, -2.3, 3.4, 4.05);
  rollDoor('dockDoorB', 34.7, -2.3, 3.4, 4.05);
  swingDoor('receivingDoor', [1.4, 2.35, 0.5, 30.7, 1.33, -16.8], [{ hinge: [30, FLOOR, -16.8], width: 1.4, height: 2.33, base: 0, open: 1.65 }]);
  swingDoor('stockroomDoors', [0.5, 2.85, 3, 27.8, 1.57, -10.5], [
    { hinge: [27.8, FLOOR, -12], width: 1.5, height: 2.8, base: -Math.PI / 2, open: Math.PI / 2 },
    { hinge: [27.8, FLOOR, -9], width: 1.5, height: 2.8, base: Math.PI / 2, open: -Math.PI / 2 }]);
  [30.5, 34.7].forEach((x, i) => {
    [-1.85, 1.85].forEach(dx => bx(x + dx - 0.15, x + dx + 0.15, 0.2, 4.45, -2, -1.65, M.black, { r: 0.08, collide: true }));
    bx(x - 2, x + 2, 4.3, 4.7, -2, -1.6, M.black, { r: 0.08 });
    sign(`DOCK ${i + 1}`, 1.4, 0.4, x, 5.2, -1.98, 0, { w: 512, h: 128, font: 'bold 80px Arial' });
    box(0.5, 0.18, 0.3, x, 5.6, -1.85, M.lampExterior);
  });
  const beaconMesh = part(root, 0.22, 0.3, 0.22, 32.6, 4.9, -1.85, M.beacon);

  /* ═══════════════════════ INTERIOR FIT-OUT ═══════════════════════ */
  const palette = [0xc92a2a, 0xe8890c, 0xf2c811, 0x2b8a3e, 0x1864ab, 0x6741d9, 0xd6336c, 0x0b7285, 0xf1f3f5, 0x7f4f24];

  // Fill a shelf run along Z with one product family per section
  function stock(x, y, z0, z1, depth) {
    let z = z0 + 0.05;
    while (z < z1 - 0.3) {
      const type = pickR(['box', 'box', 'can', 'bottle']), color = pickR(palette), count = 3 + (R() * 4 | 0);
      const w = type === 'box' ? 0.14 + R() * 0.1 : type === 'can' ? 0.11 : 0.1;
      const h = type === 'box' ? 0.22 + R() * 0.14 : type === 'can' ? 0.15 : 0.32;
      for (let i = 0; i < count && z + w < z1; i++) {
        if (R() > 0.06) addInstance(type, x, y + h / 2, z + w / 2, type === 'box' ? depth : w, h, w, color);
        z += w + 0.015;
      }
      z += 0.05;
    }
  }

  const aisleNames = ['CEREAL · COFFEE', 'PASTA · SAUCE', 'CANNED GOODS', 'SNACKS · CHIPS', 'BAKING · SPICES', 'DRINKS · JUICE', 'CLEANING', 'PET CARE', 'HEALTH · BEAUTY'];
  [-20, -15.5, -11, -6.5, -2, 2.5, 7, 11.5, 16].forEach((x, i) => {
    const z0 = -9, z1 = 5;
    bx(x - 0.55, x + 0.55, FLOOR, 0.35, z0, z1, M.darkMetal);
    bx(x - 0.03, x + 0.03, 0.35, 2.15, z0, z1, M.white);
    solid(x - 0.6, x + 0.6, FLOOR, 2.2, z0 - 0.1, z1 + 0.1);
    for (let z = z0; z <= z1; z += 2) bx(x - 0.06, x + 0.06, 0.35, 2.2, z - 0.03, z + 0.03, M.galvanized);
    [-1, 1].forEach(s => [0.35, 0.82, 1.29, 1.76].forEach((y, k) => {
      bx(x + s * 0.03, x + s * 0.55, y - 0.03, y, z0, z1, M.white);
      bx(x + s * 0.55, x + s * 0.565, y - 0.055, y, z0, z1, k % 2 ? M.yellow : M.red);   // price strip
      stock(x + s * 0.32, y, z0, z1, 0.3);
    }));
    [z0 - 0.06, z1 + 0.06].forEach(z => bx(x - 0.55, x + 0.55, FLOOR, 2.25, z - 0.05, z + 0.05, M.red, { r: 0.02 }));
    [0, Math.PI].forEach(ry => sign(`${i + 1}  ${aisleNames[i]}`, 1.9, 0.45, x + 2.25, 3.4, -2 + (ry ? -0.01 : 0.01), ry,
      { bg: '#14532d', fg: '#fff', w: 768, h: 180, font: 'bold 64px Arial' }));
    rod(V(x + 1.5, 3.6, -2), V(x + 1.5, 5.6, -2), 0.01, M.steel);
    rod(V(x + 3, 3.6, -2), V(x + 3, 5.6, -2), 0.01, M.steel);
  });

  // Refrigerated wall with working glass doors
  bx(-27.6, -27.5, FLOOR, 2.9, -10, 14, M.darkMetal);
  bx(-27.6, -26.7, FLOOR, 0.45, -10, 14, M.darkMetal);
  bx(-27.6, -26.6, 2.5, 2.9, -10, 14, M.white, { r: 0.06 });
  solid(-27.6, -26.65, FLOOR, 2.9, -10, 14);
  for (let i = 0; i < 20; i++) {
    const z = -10 + i * 1.2;
    bx(-27.5, -26.66, 0.45, 2.5, z - 0.02, z + 0.02, M.galvanized);
    bx(-27.45, -27.4, 0.6, 2.4, z + 0.04, z + 0.09, M.lampInterior);
    [0.45, 0.95, 1.45, 1.95].forEach(y => { bx(-27.5, -26.75, y, y + 0.02, z, z + 1.2, M.steel); stock(-27.05, y + 0.02, z, z + 1.2, 0.3); });
    const door = registerDoor(`cooler${i}`);
    const pivot = new THREE.Group(); pivot.position.set(-26.63, 0.45, z + 1.18); door.group.add(pivot);
    part(pivot, 0.02, 2.0, 1.1, 0, 1.02, -0.58, M.glass);
    [0.02, 2.02].forEach(y => part(pivot, 0.05, 0.05, 1.16, 0, y, -0.58, M.darkMetal));
    [-0.02, -1.14].forEach(dz => part(pivot, 0.05, 2.05, 0.05, 0, 1.02, dz, M.darkMetal));
    part(pivot, 0.05, 0.7, 0.035, 0.05, 1.05, -1.05, M.steel);
    door.parts.push(t => { pivot.rotation.y = 1.5 * t; });
  }
  sign('DAIRY · FROZEN', 7, 0.8, -27.55, 3.7, 2, Math.PI / 2, { bg: '#1d4f8f', fg: '#fff' });

  // Deli / meat counter
  for (let x = -14; x < 5.9; x += 2) {
    bx(x, x + 1.96, FLOOR, 1.0, -14.9, -14, M.white, { r: 0.04 });
    bx(x, x + 1.96, 0.45, 0.75, -14.02, -13.98, M.red);
    bx(x, x + 1.96, 1.0, 1.04, -14.9, -13.95, M.steel);
    box(1.94, 0.6, 0.02, x + 0.98, 1.33, -14.05, M.glass, { rx: -0.25 });
    box(1.96, 0.03, 0.45, x + 0.98, 1.63, -14.35, M.steel);
    box(1.8, 0.03, 0.05, x + 0.98, 1.59, -14.2, M.lampInterior);
    for (let k = 0; k < 3; k++) {
      box(0.52, 0.05, 0.6, x + 0.36 + k * 0.62, 1.07, -14.45, M.darkMetal);
      const col = pickR([0x8f2f2f, 0xc4675a, 0xe0b25a, 0xd9c7a3, 0x9c5b33]);
      for (let n = 0; n < 9; n++) addInstance('fruit', x + 0.2 + k * 0.62 + (n % 3) * 0.16, 1.14, -14.65 + (n / 3 | 0) * 0.2, 0.17, 0.09, 0.19, col, R());
    }
  }
  solid(-14, 6, FLOOR, 1.7, -14.9, -13.95);
  bx(-13, 5, FLOOR, 1.05, -18.55, -17.8, M.steel, { r: 0.03, collide: true });        // prep bench
  for (let x = -12; x < 5; x += 3.2) {
    box(0.7, 0.45, 0.55, x, 1.3, -18.15, M.galvanized, { r: 0.08 });
    cyl(0.18, 0.18, 0.04, x, 1.6, -18.05, M.steel, { rx: 1.2, seg: 24 });             // slicer blade
  }
  sign('DELI  •  MEAT  •  SEAFOOD', 12, 1, -4, 3.9, -18.55, 0, { bg: '#7a1418', fg: '#fff', w: 1536, h: 128, font: 'bold 82px Arial' });

  // Bakery racks
  for (let x = 8; x <= 18; x += 2.5) {
    [-1.05, 1.05].forEach(dx => bx(x + dx - 0.04, x + dx + 0.04, FLOOR, 2.3, -18.55, -17.9, M.wood));
    solid(x - 1.1, x + 1.1, FLOOR, 2.3, -18.6, -17.85);
    [0.5, 1.05, 1.6, 2.15].forEach(y => {
      box(2.1, 0.05, 0.65, x, y, -18.22, M.wood);
      for (let k = 0; k < 6; k++) addInstance('fruit', x - 0.85 + k * 0.34, y + 0.1, -18.15, 0.3, 0.14, 0.2, pickR([0xb9772f, 0xd49a4a, 0x8a5524]), R() * 0.4);
    });
  }
  sign('BAKERY', 4, 0.8, 13, 3.6, -18.55, 0, { bg: '#5b3a1e', fg: '#f8e6b8' });

  // Manager office
  wall('x', -13, -27.6, -21, 0, 3.2, { t: 0.15, ext: M.paint, openings: [{ a: -23, b: -21.8, bottom: FLOOR, top: 2.45 }] });
  wall('z', -21, -18.6, -13.07, 0, 3.2, { t: 0.15, ext: M.paint, openings: [{ a: -17, b: -14.5, bottom: 1.1, top: 2.4 }] });
  windowUnit('z', -21, -17, -14.5, 1.1, 2.4, 1, 2);
  bx(-27.6, -20.92, 3.2, 3.32, -18.6, -12.92, M.paint);
  swingDoor('officeDoor', [1.2, 2.3, 0.3, -22.4, 1.3, -13], [{ hinge: [-23, FLOOR, -13], width: 1.2, height: 2.28, base: 0, open: 1.65 }]);
  bx(-26.8, -23.8, 0.86, 0.92, -18.3, -17.4, M.wood, { r: 0.02 });
  bx(-26.7, -26.1, FLOOR, 0.86, -18.25, -17.45, M.darkMetal);
  bx(-23.96, -23.9, FLOOR, 0.86, -18.25, -17.45, M.darkMetal);
  solid(-26.8, -23.8, FLOOR, 0.92, -18.3, -17.4);
  [-25.9, -25.1, -24.3].forEach(x => {
    box(0.66, 0.4, 0.05, x, 1.28, -18.1, M.black, { r: 0.015 });
    box(0.6, 0.34, 0.01, x, 1.28, -18.07, M.screen);
    bx(x - 0.03, x + 0.03, 0.92, 1.1, -18.14, -18.1, M.black);
    box(0.46, 0.025, 0.16, x, 0.935, -17.65, M.black);
  });
  for (let i = 0; i < 4; i++) {
    const z = -16.8 + i * 0.6;
    bx(-27.6, -27.1, FLOOR, 2.0, z, z + 0.56, M.blue, { r: 0.02, collide: true });     // lockers
    box(0.02, 0.18, 0.04, -27.08, 1.2, z + 0.45, M.steel);
    for (let k = 0; k < 4; k++) box(0.012, 0.015, 0.3, -27.095, 1.65 + k * 0.05, z + 0.28, M.black);
  }

  // Checkout lanes
  [-20, -16, -12, -8].forEach((x, i) => {
    bx(x - 0.45, x + 0.45, FLOOR, 1.0, 10, 14, M.darkMetal, { r: 0.05, collide: true });
    bx(x - 0.47, x + 0.47, 1.0, 1.04, 10, 14, M.steel);
    bx(x - 0.3, x + 0.3, 1.04, 1.055, 11.6, 13.8, M.rubber);
    bx(x + 0.45, x + 0.47, 0.35, 0.75, 10.2, 13.8, M.red);
    box(0.38, 0.06, 0.38, x, 1.07, 11.2, M.carGlass);                                 // scanner
    box(0.05, 0.35, 0.05, x - 0.3, 1.22, 11, M.black);
    box(0.06, 0.3, 0.42, x - 0.3, 1.5, 11, M.black, { r: 0.02 });
    box(0.008, 0.25, 0.36, x - 0.265, 1.5, 11, M.screen);
    box(0.12, 0.2, 0.08, x + 0.35, 1.15, 11.3, M.black, { r: 0.02 });                  // card reader
    rod(V(x, 1, 10.2), V(x, 2.6, 10.2), 0.03, M.steel);
    box(0.4, 0.4, 0.4, x, 2.8, 10.2, M.lampInterior, { r: 0.08 });
    sign(`${i + 1}`, 0.32, 0.32, x, 2.8, 10.41, 0, { w: 128, h: 128, font: 'bold 90px Arial' });
    for (let k = 0; k < 4; k++) addInstance('box', x, 1.17, 12 + k * 0.45, 0.2, 0.22, 0.16, pickR(palette), R());
  });

  // Customer service desk
  bx(20, 25.5, FLOOR, 1.1, 14, 14.7, M.wood, { collide: true });
  bx(19.9, 25.6, 1.1, 1.17, 13.9, 14.8, M.stone, { r: 0.02 });
  bx(20, 20.7, FLOOR, 1.1, 14.7, 17, M.wood, { collide: true });
  [21.5, 24].forEach(x => { box(0.55, 0.36, 0.05, x, 1.45, 14.35, M.black); box(0.5, 0.31, 0.01, x, 1.45, 14.38, M.screen); });
  sign('CUSTOMER SERVICE', 5, 0.65, 22.8, 3.2, 14.2, Math.PI, { bg: '#1d4f8f', fg: '#fff', font: 'bold 100px Arial' });

  // Produce islands: tilted crates heaped with fruit
  const produce = [0xd11f1f, 0x7fb51d, 0xf08a12, 0xf0cf20, 0x6f2248, 0x2f7d32, 0xc9a06a];
  [9.5, 14, 18.5, 23].forEach(x => [5, 9.5].forEach(z0 => {
    const z = z0 + 2.2;
    bx(x - 1.2, x + 1.2, FLOOR, 0.75, z - 0.8, z + 0.8, M.wood, { r: 0.03 });
    solid(x - 1.25, x + 1.25, FLOOR, 1.15, z - 0.9, z + 0.9);
    [-1, 1].forEach(s => [-0.8, 0, 0.8].forEach(dx => {
      const color = pickR(produce), cz = z + s * 0.42;
      box(0.76, 0.04, 0.82, x + dx, 0.87, cz, M.wood, { rx: s * 0.22 });
      [-0.37, 0.37].forEach(e => box(0.03, 0.16, 0.82, x + dx + e, 0.93, cz, M.wood, { rx: s * 0.22 }));
      for (let a = 0; a < 5; a++) for (let b = 0; b < 6; b++) {
        const dz = (b - 2.5) * 0.13;
        addInstance('fruit', x + dx + (a - 2) * 0.135, 0.96 - s * dz * 0.22 + R() * 0.02, cz + dz, 0.125, 0.12, 0.125, color, R() * 6);
      }
    }));
    box(1.4, 0.06, 0.1, x, 1.14, z, M.black);
  }));
  sign('FRESH PRODUCE', 6, 0.8, 16, 3.8, 4.6, 0, { bg: '#2f6b37', fg: '#fff', font: 'bold 120px Arial' });

  // Receiving room: pallet racking and stacked cartons
  for (let z = -16; z < -5; z += 3) {
    [35.3, 36.45].forEach(x => [z, z + 2.8].forEach(pz => bx(x, x + 0.08, FLOOR, 4.2, pz, pz + 0.08, M.blue)));
    [1.5, 2.9].forEach(y => { bx(35.3, 36.5, y, y + 0.1, z, z + 2.9, M.orange); });
    [FLOOR, 1.6, 3.0].forEach(y => { for (let k = 0; k < 3; k++) if (R() > 0.2) box(0.9, 0.6 + R() * 0.4, 0.8, 35.9, y + 0.45, z + 0.5 + k * 0.9, M.cardboard, { r: 0.02 }); });
    solid(35.3, 36.6, FLOOR, 4.2, z, z + 2.9);
  }
  function pallet(x, y, z, load) {
    for (let k = 0; k < 5; k++) box(1.2, 0.025, 0.16, x, y + 0.13, z - 0.42 + k * 0.21, M.wood);
    [-0.52, 0, 0.52].forEach(dx => box(0.12, 0.1, 1, x + dx, y + 0.065, z, M.wood));
    if (load) {
      for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) for (let c = 0; c < load; c++)
        box(0.56, 0.42, 0.46, x - 0.29 + a * 0.58, y + 0.36 + c * 0.43, z - 0.24 + b * 0.48, M.cardboard, { r: 0.015 });
      solid(x - 0.6, x + 0.6, y, y + 0.15 + load * 0.43, z - 0.5, z + 0.5);
    }
  }
  pallet(29, FLOOR, -15.5, 3); pallet(33, FLOOR, -15.5, 2); pallet(29, FLOOR, -5, 2);

  // Ceiling light panels and HVAC diffusers
  for (let x = -24; x <= 24; x += 4.8) for (let z = -15.6; z <= 15.6; z += 4.8) {
    if (x > 20.5 && z < -9) continue;
    bx(x - 0.65, x + 0.65, 5.57, 5.6, z - 0.35, z + 0.35, M.white);
    bx(x - 0.58, x + 0.58, 5.55, 5.57, z - 0.28, z + 0.28, M.lampInterior);
  }
  for (let x = -18; x <= 18; x += 12) box(0.6, 0.04, 0.6, x, 5.58, 2.4, M.galvanized);
  [[32.3, -10], [23.5, -14]].forEach(([x, z]) => box(1.4, 0.06, 0.3, x, x > 28 ? 5.07 : 9.5, z, M.lampInterior));

  /* ═══════════════════════ PARKING LOT & SITE ═══════════════════════ */
  const line = (x, z, w, d, mat = M.lineWhite) => box(w, 0.006, d, x, 0.004, z, mat);
  for (let k = -3.6; k <= 3.6; k += 1.2) line(k, 27.3, 0.6, 5);                        // crosswalk
  const stalls = [];
  [[28, 33.4], [42, 47.4], [47.4, 52.8]].forEach(([z0, z1], row) => {
    for (let x = -37; x <= 37; x += 2.8) {
      if (row === 0 && x > -7 && x < 6) continue;
      line(x, (z0 + z1) / 2, 0.12, z1 - z0);
      if (x + 2.8 <= 37 && !(row === 0 && x > -10 && x < 6)) stalls.push([x + 1.4, (z0 + z1) / 2, row]);
    }
  });
  line(0, 47.4, 74, 0.12);
  for (let x = -30; x <= 30; x += 2.2) line(x, 38, 1.1, 0.14, M.lineYellow);
  [-20, 20].forEach((x, i) => {
    const s = new THREE.Shape(), d = i ? -1 : 1;
    [[-1.6, -0.15], [0.4, -0.15], [0.4, -0.55], [1.6, 0], [0.4, 0.55], [0.4, 0.15], [-1.6, 0.15]]
      .forEach(([px, py], k) => k ? s.lineTo(px * d, py) : s.moveTo(px * d, py));
    const g = new THREE.ShapeGeometry(s); g.rotateX(-Math.PI / 2); g.translate(x, 0.009, i ? 35.6 : 40);
    emit(g, M.lineWhite);
  });

  // Cars: bevelled side-profile extrusions
  function car(x, z, ry, paint) {
    const matrix = new THREE.Matrix4().makeRotationY(ry).setPosition(x, 0, z);
    const profile = (pts, width, mat, bevel) => {
      const s = new THREE.Shape(); pts.forEach(([px, py], i) => i ? s.lineTo(px, py) : s.moveTo(px, py));
      const g = new THREE.ExtrudeGeometry(s, { depth: width, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 3 });
      g.translate(0, 0, -width / 2); emit(g, mat, { matrix });
    };
    profile([[-2.15, 0.42], [2.1, 0.42], [2.2, 0.72], [1.95, 0.9], [0.95, 1.0], [-1.6, 1.05], [-2.15, 0.95]], 1.62, paint, 0.1);
    profile([[-1.5, 1.05], [0.95, 1.02], [0.3, 1.52], [-0.95, 1.55]], 1.5, M.carGlass, 0.05);
    profile([[-0.98, 1.54], [0.3, 1.52], [0.18, 1.6], [-0.85, 1.62]], 1.46, paint, 0.05);
    const part2 = (w, h, d, px, py, pz, mat) => box(w, h, d, px, py, pz, mat, { matrix });
    [-1, 1].forEach(s => part2(0.09, 0.5, 0.04, -0.3, 1.3, s * 0.8, paint));
    [-1.35, 1.38].forEach(wx => [-0.83, 0.83].forEach(wz => {
      cyl(0.36, 0.36, 0.26, wx, 0.36, wz, M.rubber, { rx: Math.PI / 2, seg: 20, matrix });
      cyl(0.21, 0.21, 0.28, wx, 0.36, wz, M.steel, { rx: Math.PI / 2, seg: 10, matrix });
    }));
    [-0.55, 0.55].forEach(wz => { part2(0.06, 0.13, 0.36, 2.27, 0.73, wz, M.white); part2(0.06, 0.14, 0.34, -2.23, 0.85, wz, M.red); });
    [-1, 1].forEach(s => part2(0.18, 0.12, 0.22, 0.85, 1.1, s * 0.97, paint));
    const b = new THREE.Box3(V(-2.3, 0, -0.95), V(2.3, 1.65, 0.95)).applyMatrix4(matrix);
    localBoxes.push(b);
  }
  const paints = [M.carSilver, M.carBlack, M.carWhite, M.carRed, M.carBlue, M.carSilver, M.carWhite];
  stalls.forEach(([x, z, row]) => { if (R() < 0.42) car(x, z, (row === 2 ? -1 : 1) * Math.PI / 2 + (R() - 0.5) * 0.04, pickR(paints)); });

  // Semi truck backed into dock 2
  (function truck(x) {
    box(2.6, 2.8, 9.4, x, 2.65, 3.4, M.white, { r: 0.08 });
    for (let z = -1; z <= 7.8; z += 0.8) [-1.31, 1.31].forEach(dx => box(0.02, 2.6, 0.05, x + dx, 2.65, z, M.galvanized));
    bx(x - 1.25, x + 1.25, 1.05, 1.25, -1.3, 8.1, M.darkMetal);
    box(2.5, 2.7, 2.2, x, 2.05, 10.1, M.carWhite, { r: 0.3 });
    box(2.2, 0.95, 0.04, x, 2.65, 11.21, M.carGlass);
    [-1.26, 1.26].forEach(dx => box(0.04, 0.85, 1.1, x + dx, 2.6, 10.4, M.carGlass));
    box(1.6, 0.6, 0.08, x, 1.35, 11.22, M.darkMetal);
    box(2.55, 0.35, 0.3, x, 0.8, 11.15, M.galvanized, { r: 0.08 });
    [-0.9, 0.9].forEach(dx => box(0.35, 0.18, 0.05, x + dx, 1.15, 11.23, M.lampExterior));
    [-0.3, 0.9, 7.6, 10.4].forEach(z => [-1.1, 1.1].forEach(dx => {
      cyl(0.55, 0.55, 0.45, x + dx, 0.55, z, M.rubber, { rx: 0, rz: Math.PI / 2, seg: 22 });
      cyl(0.27, 0.27, 0.48, x + dx, 0.55, z, M.steel, { rz: Math.PI / 2 });
    }));
    solid(x - 1.35, x + 1.35, 0, 4.1, -1.3, 11.4);
  })(34.7);

  // Bollards, planters, shrubs
  const bollard = (x, z) => {
    cyl(0.11, 0.11, 1, x, FLOOR + 0.5, z, M.yellow);
    cyl(0.115, 0.115, 0.08, x, FLOOR + 0.85, z, M.black);
    solid(x - 0.12, x + 0.12, 0, 1.15, z - 0.12, z + 0.12);
  };
  for (let x = -6; x <= 6; x += 2) bollard(x, 23.9);
  const foliage = (x, y, z, rx, ry, n, size) => {
    for (let i = 0; i < n; i++) {
      const u = R() * Math.PI * 2, v = Math.acos(2 * R() - 1), r = 0.55 + R() * 0.45;
      addInstance('leaf', x + Math.sin(v) * Math.cos(u) * rx * r, y + Math.cos(v) * ry * r, z + Math.sin(v) * Math.sin(u) * rx * r,
        size, size * 0.7, size, new THREE.Color().setHSL(0.24 + R() * 0.08, 0.45, 0.18 + R() * 0.14), R() * 6);
    }
  };
  [-25, -15.5, -10.5, 10.5, 15.5, 25].forEach(x => {
    bx(x - 1.1, x + 1.1, FLOOR, 0.62, 21.5, 22.4, M.stone, { r: 0.08, collide: true });
    bx(x - 0.95, x + 0.95, 0.6, 0.64, 21.65, 22.25, M.soil);
    [-0.6, 0, 0.6].forEach(dx => foliage(x + dx, 0.82, 21.95, 0.38, 0.32, 40, 0.14));
  });
  function tree(x, z) {
    cyl(0.1, 0.18, 2.6, x, 1.3, z, M.bark, { seg: 9 });
    for (let k = 0; k < 4; k++) rod(V(x, 2.1, z), V(x + Math.cos(k * 1.7) * 0.8, 3.3, z + Math.sin(k * 1.7) * 0.8), 0.045, M.bark);
    foliage(x, 3.6, z, 1.5, 1.3, 320, 0.3);
    solid(x - 0.2, x + 0.2, 0, 3, z - 0.2, z + 0.2);
  }
  function island(x0, x1, z0, z1) {
    bx(x0, x1, 0, 0.18, z0, z1, M.stone, { r: 0.06, walk: true });
    bx(x0 + 0.2, x1 - 0.2, 0.17, 0.2, z0 + 0.2, z1 - 0.2, M.soil);
  }
  [-39.5, 39.5].forEach(x => { island(x - 1.4, x + 1.4, 26, 54); for (let z = 29; z < 54; z += 8) tree(x, z); });
  island(-40, 40, 55, 58); for (let x = -36; x <= 36; x += 9) tree(x, 56.5);
  island(-41, -34, -20, 18); for (let z = -16; z < 18; z += 8) tree(-37.5, z);
  for (let x = -30; x <= 30; x += 7.5) tree(x, -27);

  // Cart corral
  [-11.5, -8.9].forEach(x => {
    [23.6, 20.9].forEach(z => rod(V(x, FLOOR, z), V(x, 1.1, z), 0.04, M.steel));
    [0.55, 1.1].forEach(y => rod(V(x, y, 20.9), V(x, y, 23.6), 0.035, M.steel));
    solid(x - 0.06, x + 0.06, 0, 1.15, 20.9, 23.6);
  });
  sign('CART RETURN', 1.6, 0.35, -10.2, 1.5, 20.9, 0, { w: 512, h: 128, font: 'bold 66px Arial' });

  // Benches, bins, ice chest, dumpsters, transformer
  [-20.5, 20.5].forEach(x => {
    for (let k = 0; k < 4; k++) {
      box(2, 0.05, 0.1, x, 0.62, 19.75 + k * 0.13, M.wood, { r: 0.015 });
      if (k < 3) box(2, 0.1, 0.04, x, 0.82 + k * 0.14, 19.66, M.wood, { r: 0.015 });
    }
    [-0.85, 0.85].forEach(dx => { box(0.07, 0.47, 0.5, x + dx, 0.38, 19.95, M.darkMetal); box(0.06, 0.6, 0.05, x + dx, 0.9, 19.65, M.darkMetal); });
    solid(x - 1, x + 1, 0, 1.2, 19.6, 20.2);
    cyl(0.32, 0.28, 0.95, x + 1.6, 0.62, 19.9, M.darkMetal); cyl(0.36, 0.36, 0.1, x + 1.6, 1.14, 19.9, M.steel);
    solid(x + 1.28, x + 1.92, 0, 1.2, 19.58, 20.22);
  });
  bx(10, 12, FLOOR, 1.7, 19.45, 20.3, M.white, { r: 0.08, collide: true });
  sign('ICE', 1.4, 0.6, 11, 1.25, 20.31, 0, { bg: '#1d4f8f', fg: '#fff', w: 256, h: 110, font: 'bold 80px Arial' });
  [-22, -18.5].forEach(x => {
    bx(x, x + 2.8, 0.2, 1.7, -22.4, -20.6, M.green, { r: 0.08, collide: true });
    box(2.9, 0.08, 1.0, x + 1.4, 1.83, -21.9, M.black, { rx: -0.07 });
    box(2.9, 0.08, 0.9, x + 1.4, 1.82, -21, M.black, { rx: 0.07 });
    for (let k = 0.3; k < 2.8; k += 0.55) box(0.08, 1.3, 0.05, x + k, 0.95, -20.57, M.green);
    [0.3, 2.5].forEach(dx => [-22.2, -20.8].forEach(z => cyl(0.12, 0.12, 0.12, x + dx, 0.12, z, M.rubber, { rz: Math.PI / 2 })));
  });
  bx(14, 16.4, 0, 1.6, -22, -20.4, M.green, { r: 0.05, collide: true });
  for (let k = 0; k < 8; k++) box(0.06, 1, 0.08, 14.3 + k * 0.26, 0.85, -20.36, M.darkMetal);

  // Lot light poles
  const poles = [[-22, 37.8], [-8, 37.8], [10, 37.8], [24, 37.8]];
  poles.forEach(([x, z]) => {
    cyl(0.35, 0.4, 0.7, x, 0.35, z, M.concrete); cyl(0.09, 0.14, 7.5, x, 4.4, z, M.darkMetal);
    solid(x - 0.4, x + 0.4, 0, 8, z - 0.4, z + 0.4);
    [-1, 1].forEach(s => {
      rod(V(x, 8, z), V(x, 8.15, z + s * 0.9), 0.05, M.darkMetal);
      box(0.5, 0.18, 0.75, x, 8.15, z + s * 1.15, M.darkMetal, { r: 0.07 });
      box(0.38, 0.03, 0.6, x, 8.05, z + s * 1.15, M.lampExterior);
    });
  });

  /* ═══════════════════════ PICKABLE PROPS ═══════════════════════ */
  function pickable(name, x, y, z, build, ry = 0) {
    const g = new THREE.Group(); g.name = name; g.position.set(x, y, z); g.rotation.y = ry;
    build(g);
    g.userData.pickable = true;
    root.add(g); pickables.push(g);
    return g;
  }
  const round = (g, rt, rb, h, y, mat, x = 0, z = 0) => {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, 16), mat);
    m.position.set(x, y, z); m.castShadow = true; g.add(m); return m;
  };
  const cone = (x, z, y = 0) => pickable('cone', x, y, z, g => {
    part(g, 0.4, 0.04, 0.4, 0, 0.02, 0, M.black);
    round(g, 0.03, 0.15, 0.68, 0.38, M.orange); round(g, 0.075, 0.1, 0.12, 0.42, M.white);
  });
  const crate = (x, y, z) => pickable('crate', x, y, z, g => {
    [0.03, 0.15, 0.27].forEach(h => {
      [-0.19, 0.19].forEach(d => part(g, 0.6, 0.07, 0.025, 0, h, d, M.wood));
      [-0.29, 0.29].forEach(d => part(g, 0.025, 0.07, 0.4, d, h, 0, M.wood));
    });
    part(g, 0.56, 0.025, 0.36, 0, 0.012, 0, M.wood);
  }, R() * 0.5);
  const carton = (x, y, z) => pickable('carton', x, y, z, g => part(g, 0.5, 0.4, 0.4, 0, 0.2, 0, M.cardboard), R() * 2);
  const barrel = (x, z, y = 0) => pickable('barrel', x, y, z, g => {
    round(g, 0.3, 0.3, 0.9, 0.45, M.blue); [0.02, 0.3, 0.6, 0.88].forEach(h => round(g, 0.315, 0.315, 0.035, h, M.darkMetal));
  });
  const extinguisher = (x, y, z) => pickable('extinguisher', x, y, z, g => {
    round(g, 0.09, 0.09, 0.45, 0.225, M.red); round(g, 0.04, 0.09, 0.07, 0.485, M.red);
    part(g, 0.12, 0.04, 0.04, 0.03, 0.55, 0, M.black); part(g, 0.1, 0.14, 0.005, 0, 0.26, 0.092, M.white);
  });
  const chair = (x, y, z, ry) => pickable('chair', x, y, z, g => {
    part(g, 0.45, 0.06, 0.45, 0, 0.46, 0, M.black); part(g, 0.45, 0.45, 0.05, 0, 0.77, -0.2, M.black);
    [-0.19, 0.19].forEach(a => [-0.19, 0.19].forEach(b => part(g, 0.035, 0.43, 0.035, a, 0.215, b, M.steel)));
  }, ry);
  const basket = (x, y, z) => pickable('basket', x, y, z, g => {
    part(g, 0.42, 0.02, 0.28, 0, 0.01, 0, M.red);
    [0.1, 0.22].forEach(h => { [-0.15, 0.15].forEach(d => part(g, 0.46, 0.04, 0.015, 0, h, d, M.red)); [-0.23, 0.23].forEach(d => part(g, 0.015, 0.04, 0.3, d, h, 0, M.red)); });
    [-0.22, 0, 0.22].forEach(a => [-0.145, 0.145].forEach(d => part(g, 0.02, 0.22, 0.015, a, 0.11, d, M.red)));
    part(g, 0.34, 0.025, 0.025, 0, 0.31, 0, M.black);
  });

  // Shopping cart: built once, cloned for every instance
  const cartProto = (() => {
    const wire = new Batcher();
    const r = (a, b, t = 0.008, m = M.steel) => {
      const d = V(...b).sub(V(...a)), g = new THREE.CylinderGeometry(t, t, d.length(), 5);
      g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), d.normalize()));
      g.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2); wire.add(g, m);
    };
    for (let i = 0; i <= 8; i++) {
      const z = -0.4 + i * 0.1;
      [-1, 1].forEach(s => r([s * 0.22, 0.55, z], [s * 0.28, 0.95, z]));
      r([-0.22, 0.55, z], [0.22, 0.55, z]);
    }
    for (let i = 0; i <= 4; i++) { const x = -0.22 + i * 0.11; [-0.4, 0.4].forEach(z => r([x, 0.55, z], [x * 1.27, 0.95, z])); }
    [-1, 1].forEach(s => {
      r([s * 0.28, 0.95, -0.4], [s * 0.28, 0.95, 0.4], 0.016);
      r([s * 0.24, 0.72, -0.4], [s * 0.24, 0.72, 0.4]);
      r([s * 0.24, 0.12, 0.35], [s * 0.24, 0.3, -0.35], 0.018);
      r([s * 0.24, 0.3, -0.35], [s * 0.28, 1.05, -0.5], 0.018);
      r([s * 0.22, 0.55, 0.3], [s * 0.24, 0.12, 0.35], 0.018);
      [-0.33, 0.33].forEach(z => { const g = new THREE.CylinderGeometry(0.07, 0.07, 0.045, 12); g.rotateZ(Math.PI / 2); g.translate(s * 0.24, 0.07, z); wire.add(g, M.rubber); });
    });
    r([-0.3, 1.05, -0.5], [0.3, 1.05, -0.5], 0.022, M.red);
    const g = new THREE.Group(); wire.build(g); return g;
  })();
  const cart = (x, y, z, ry = 0) => pickable('shoppingCart', x, y, z, g => g.add(cartProto.clone()), ry);

  for (let i = 0; i < 5; i++) { cart(-10.7, FLOOR, 21.3 + i * 0.3); cart(8 + i * 0, FLOOR, 15 + i * 0.3); }
  cart(5.2, FLOOR, 22.6, 0.8); cart(-3, 0, 31, 2.2); cart(-13.8, FLOOR, 2, 0.1);
  [-5, -5.02, -5.04, -5.06].forEach((x, i) => basket(x, FLOOR + i * 0.09, 17.2));
  [[29, 1], [32.5, 2], [32.5, 6], [32.5, 10], [37, 9]].forEach(([x, z]) => cone(x, z));
  cone(-4.8, 24.1, FLOOR); cone(4.8, 24.1, FLOOR);
  [[27, -4], [27, -5]].forEach(([x, z]) => crate(x - 0.3, FLOOR, z));
  crate(30.5, FLOOR, -13); crate(30.5, FLOOR + 0.31, -13); crate(7.2, FLOOR, 10);
  [[31.5, -12], [32.2, -12.4], [31.8, -11.3], [-22, -16], [-14, -2]].forEach(([x, z]) => carton(x, FLOOR, z));
  carton(31.7, FLOOR + 0.4, -12);
  barrel(34, -15.8, FLOOR); barrel(17.2, -21); barrel(18, -21.3);
  [[-5.6, 18], [5.6, 18], [27.2, -7.5], [-21.5, -13.5], [27.2, 2], [-9, -18.2]].forEach(([x, z]) => extinguisher(x, FLOOR, z));
  extinguisher(22.3, ROOF, -10.8);
  chair(-25.1, FLOOR, -16.6, Math.PI); chair(-23, FLOOR, -15, -0.8); chair(22.5, FLOOR, 16, Math.PI); chair(29.5, FLOOR, -8, 1.2);
  pickable('toolbox', 29, FLOOR, -9.5, g => {
    part(g, 0.55, 0.24, 0.26, 0, 0.12, 0, M.red); part(g, 0.56, 0.05, 0.27, 0, 0.26, 0, M.darkMetal); part(g, 0.24, 0.04, 0.04, 0, 0.33, 0, M.black);
  });
  pickable('broom', 28.5, FLOOR, -7, g => { round(g, 0.018, 0.018, 1.35, 0.78, M.wood); part(g, 0.42, 0.1, 0.09, 0, 0.11, 0, M.blue); part(g, 0.4, 0.07, 0.07, 0, 0.035, 0, M.yellow); });
  pickable('wetFloorSign', 4.5, FLOOR, 8, g => {
    [-1, 1].forEach(s => { part(g, 0.32, 0.64, 0.02, 0, 0.31, s * 0.1, M.yellow).rotation.x = -s * 0.3; });
    part(g, 0.2, 0.2, 0.012, 0, 0.36, 0.11, M.black).rotation.set(-0.3, 0, Math.PI / 4);
  });

  /* ═══════════════════════ LIGHTS ═══════════════════════ */
  function light(group, l, base, x, y, z) {
    l.position.set(x, y, z); l.userData.base = base; group.add(l); return l;
  }
  [-18, -6, 6, 18].forEach(x => [-9, 9].forEach(z => light(interiorLights, new THREE.PointLight(0xfff1dc, 0, 22, 1.7), 34, x, 4.7, z)));
  light(interiorLights, new THREE.PointLight(0xffe8c8, 0, 9, 2), 9, -24.3, 2.8, -15.8);
  light(interiorLights, new THREE.PointLight(0xeef4ff, 0, 16, 1.8), 30, 32.3, 4.6, -10);
  light(interiorLights, new THREE.PointLight(0xfff1dc, 0, 11, 1.8), 14, 23.5, 5, -14);
  light(interiorLights, new THREE.PointLight(0xfff1dc, 0, 7, 2), 7, 23.5, 9.2, -11.3);
  poles.forEach(([x, z]) => {
    const s = light(exteriorLights, new THREE.SpotLight(0xffd29a, 0, 30, 1.2, 0.6, 1.5), 180, x, 7.9, z);
    s.target.position.set(x, 0, z); exteriorLights.add(s.target);
  });
  [-17, 0, 17].forEach(x => light(exteriorLights, new THREE.PointLight(0xffd7a0, 0, 14, 1.8), 18, x, 3.8, 21));
  light(exteriorLights, new THREE.PointLight(0xffe2b0, 0, 16, 1.8), 30, 32.6, 5.3, -0.5);
  const beaconLight = new THREE.PointLight(0xff6600, 0, 8, 2); beaconLight.position.set(32.6, 4.9, -1.4); root.add(beaconLight);

  /* ═══════════════════════ FINALISE ═══════════════════════ */
  solidBatch.build(root);
  walkables.push(...walkBatch.build(root));

  const geos = {
    box: new THREE.BoxGeometry(1, 1, 1),
    can: new THREE.CylinderGeometry(0.5, 0.5, 1, 10),
    bottle: new THREE.LatheGeometry([[0, -0.5], [0.45, -0.48], [0.5, -0.4], [0.5, 0.15], [0.18, 0.35], [0.18, 0.5], [0, 0.5]].map(p => new THREE.Vector2(...p)), 10),
    fruit: new THREE.IcosahedronGeometry(0.5, 1),
    leaf: new THREE.IcosahedronGeometry(0.5, 0)
  };
  for (const [type, list] of Object.entries(inst)) {
    const mat = type === 'fruit' ? M.fruit : type === 'leaf' ? M.leaf : M.product;
    const mesh = new THREE.InstancedMesh(geos[type], mat, list.length);
    list.forEach((it, i) => { mesh.setMatrixAt(i, it.m); mesh.setColorAt(i, it.c); });
    mesh.castShadow = type === 'leaf'; mesh.receiveShadow = true;
    mesh.computeBoundingSphere();
    root.add(mesh);
  }

  if (options.position) root.position.copy(options.position);
  root.rotation.y = options.rotationY ?? 0;       // use multiples of 90° for tight AABBs
  scene.add(root);

  // Call after moving or rotating the building
  function refreshColliders() {
    root.updateMatrixWorld(true);
    colliders.length = 0;
    localBoxes.forEach(b => colliders.push(b.clone().applyMatrix4(root.matrixWorld)));
    doors.forEach(d => d.boxes.forEach(e => { e.box.setFromObject(e.obj); colliders.push(e.box); }));
  }
  refreshColliders();

  let night = 0, clock = 0;
  const envMats = Object.values(M);
  function setTimeOfDay(hour) {
    const day = THREE.MathUtils.clamp(Math.sin((hour - 6) / 12 * Math.PI) * 2.5, 0, 1);
    night = 1 - day;
    interiorLights.children.forEach(l => { if (l.isLight) l.intensity = l.userData.base * (0.45 + 0.55 * night); });
    exteriorLights.children.forEach(l => { if (l.isLight) l.intensity = l.userData.base * night; });
    M.lampExterior.emissiveIntensity = 0.05 + night * 2.5;
    M.lampInterior.emissiveIntensity = 0.9 + night * 0.6;
    envMats.forEach(m => { m.envMapIntensity = 0.12 + day * 0.45; });
  }
  setTimeOfDay(options.hour ?? 14);

  function update(dt) {
    clock += dt;
    fans.forEach((f, i) => { f.rotation.y += dt * (7 + i % 3); });
    const pulse = Math.max(0, Math.sin(clock * 5));
    M.beacon.emissiveIntensity = 0.2 + pulse * 2.5;
    beaconLight.intensity = pulse * 8 * (0.3 + night);
    beaconMesh.rotation.y += dt * 4;
    doors.forEach(d => {
      if (d.t === d.target) return;
      d.t = d.target > d.t ? Math.min(1, d.t + dt * 1.4) : Math.max(0, d.t - dt * 1.4);
      const k = d.t * d.t * (3 - 2 * d.t);
      d.parts.forEach(fn => fn(k));
      d.group.updateMatrixWorld(true);
      d.boxes.forEach(e => e.box.setFromObject(e.obj));
    });
  }

  // Toggle the door under the crosshair; walls block the interaction
  const ray = new THREE.Raycaster(), hitPoint = V();
  function interact(camera, maxDist = 3.8) {
    ray.setFromCamera(new THREE.Vector2(0, 0), camera);
    ray.far = maxDist;
    const hit = ray.intersectObjects(doors.map(d => d.group), true)[0];
    if (!hit) return false;
    const doorBoxes = new Set(doors.flatMap(d => d.boxes.map(e => e.box)));
    for (const b of colliders) {
      if (doorBoxes.has(b) || b.containsPoint(ray.ray.origin)) continue;
      if (ray.ray.intersectBox(b, hitPoint) && hitPoint.distanceTo(ray.ray.origin) < hit.distance - 0.6) return false;
    }
    let o = hit.object;
    while (o && o.userData.interactive !== 'door') o = o.parent;
    o?.userData.toggle();
    return !!o;
  }

  return { group: root, colliders, walkables, doors: doors.map(d => d.group), pickables,
           lights: { interior: interiorLights, exterior: exteriorLights },
           update, interact, setTimeOfDay, refreshColliders };
}

export const createBuilding = createSupermarket;