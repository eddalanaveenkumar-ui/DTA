import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { createMaterials, rng } from './textures.js';

// Metres. Origin = centre of the home at ground level. +Z = porch side.
const L = 8, W = 2.45;                 // half length, half width
const F = 0.75;                        // finished floor height
const TOP = F + 2.55, CEIL = F + 2.42; // exterior wall top, ceiling
const T = 0.12;                        // wall thickness
const V = (x, y, z) => new THREE.Vector3(x, y, z);

/* ================= geometry helpers ================= */
function add(parent, geo, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z); m.rotation.set(rx, ry, rz);
  parent.add(m);
  return m;
}

// Box with metre-scaled planar UVs, so textures line up across wall pieces.
function box(parent, mat, w, h, d, x, y, z, rx = 0, ry = 0, rz = 0) {
  const g = new THREE.BoxGeometry(w, h, d);
  const still = !rx && !ry && !rz;
  if (still) g.translate(x, y, z);
  const p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    if (Math.abs(n.getX(i)) > 0.5) uv.setXY(i, p.getZ(i), p.getY(i));
    else if (Math.abs(n.getY(i)) > 0.5) uv.setXY(i, p.getX(i), p.getZ(i));
    else uv.setXY(i, p.getX(i), p.getY(i));
  }
  return still ? add(parent, g, mat) : add(parent, g, mat, x, y, z, rx, ry, rz);
}

const rbox = (parent, mat, w, h, d, x, y, z, rad = 0.05, ry = 0) =>
  add(parent, new RoundedBoxGeometry(w, h, d, 3, Math.min(rad, w / 2.1, h / 2.1, d / 2.1)), mat, x, y, z, 0, ry, 0);

const cyl = (parent, mat, rt, rb, h, x, y, z, rx = 0, ry = 0, rz = 0, seg = 16) =>
  add(parent, new THREE.CylinderGeometry(rt, rb, h, seg), mat, x, y, z, rx, ry, rz);

function beam(parent, mat, a, b, th, tw = th) {
  const dir = b.clone().sub(a), len = dir.length();
  const m = add(parent, new THREE.BoxGeometry(len, th, tw), mat);
  m.position.copy(a).addScaledVector(dir, 0.5);
  m.quaternion.setFromUnitVectors(V(1, 0, 0), dir.normalize());
  return m;
}

// Group meshes by material, baking their transforms.
function buckets(group) {
  group.updateMatrixWorld(true);
  const map = new Map();
  group.traverse(o => {
    if (!o.isMesh) return;
    const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    g.applyMatrix4(o.matrixWorld);
    g.clearGroups();
    if (!map.has(o.material)) map.set(o.material, []);
    map.get(o.material).push(g);
  });
  return map;
}

// Collapse many parts into ONE mesh (material array): ideal for doors and props.
function fuse(group) {
  const map = buckets(group);
  const geo = mergeGeometries([...map.values()].map(list => mergeGeometries(list)), true);
  const mesh = new THREE.Mesh(geo, [...map.keys()]);
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

/* ================= main factory ================= */
export function createMobileHome(scene, materials = {}, options = {}) {
  const { position = V(0, 0, 0), rotationY = 0, includeSite = true } = options;
  const M = { ...createMaterials(), ...materials };
  const R = rng(1234);

  const root = new THREE.Group(); root.name = 'MobileHome';
  const S = new THREE.Group();   // static parts, merged at the end
  const colliderDefs = [], colliders = [], walkables = [], doors = [], pickables = [];

  function collide(x0, y0, z0, x1, y1, z1) {
    const def = { local: new THREE.Box3(V(x0, y0, z0), V(x1, y1, z1)), world: new THREE.Box3(), active: true };
    colliderDefs.push(def); colliders.push(def.world);
    return def;
  }
  const solid = (x, z, w, d, h, y = F) => collide(x - w / 2, y, z - d / 2, x + w / 2, y + h, z + d / 2);

  const walkMat = new THREE.MeshBasicMaterial({ visible: false, side: THREE.DoubleSide });
  function walk(a, b, c, d) { // four corners, in order
    const g = new THREE.BufferGeometry().setFromPoints([a, b, c, a, c, d]);
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, walkMat);
    m.userData.walkable = true;
    root.add(m); walkables.push(m);
  }
  const walkRect = (x0, z0, x1, z1, y) =>
    walk(V(x0, y, z0), V(x0, y, z1), V(x1, y, z1), V(x1, y, z0));

  /* ---------- walls, windows, doors ---------- */
  function wallRun({ axis, at, from, to, y0, y1, openings = [], out = 1, exterior = false }) {
    const piece = (a, b, lo, hi) => {
      if (b - a < 0.005 || hi - lo < 0.005) return;
      const layers = exterior
        ? [[M.siding, out * T / 4, T / 2], [M.panel, -out * T / 4, T / 2]]
        : [[M.panel, 0, T]];
      for (const [mat, off, th] of layers) {
        if (axis === 'x') box(S, mat, b - a, hi - lo, th, (a + b) / 2, (lo + hi) / 2, at + off);
        else box(S, mat, th, hi - lo, b - a, at + off, (lo + hi) / 2, (a + b) / 2);
      }
    };
    const hit = (a, b) => axis === 'x'
      ? collide(a, y0, at - T / 2, b, y1, at + T / 2)
      : collide(at - T / 2, y0, a, at + T / 2, y1, b);

    let cur = from, solidFrom = from;
    for (const o of [...openings].sort((p, q) => p.c - q.c)) {
      const a = o.c - o.w / 2, b = o.c + o.w / 2;
      piece(cur, a, y0, y1);
      piece(a, b, y0, o.lo);
      piece(a, b, o.hi, y1);
      cur = b;
      if (o.door) { if (a > solidFrom) hit(solidFrom, a); solidFrom = b; }
      else windowUnit(axis, at, o, out, exterior);
    }
    piece(cur, to, y0, y1);
    if (to > solidFrom) hit(solidFrom, to);
  }

  function windowUnit(axis, at, o, out) {
    const h = o.hi - o.lo, mid = (o.lo + o.hi) / 2;
    const wb = (mat, lu, lh, ln, u, y, n) => axis === 'x'
      ? box(S, mat, lu, lh, ln, u, y, at + n * out)
      : box(S, mat, ln, lh, lu, at + n * out, y, u);
    wb(M.glass, o.w, h, 0.012, o.c, mid, 0.01);
    for (const n of [0.075, -0.07]) { // exterior and interior casings
      wb(M.trim, o.w + 0.16, 0.08, 0.04, o.c, o.hi + 0.03, n);
      wb(M.trim, o.w + 0.16, 0.08, 0.04, o.c, o.lo - 0.03, n);
      for (const s of [-1, 1]) wb(M.trim, 0.08, h, 0.04, o.c + s * (o.w / 2 + 0.035), mid, n);
    }
    wb(M.trim, o.w + 0.24, 0.045, 0.13, o.c, o.lo - 0.09, 0.11);   // sill
    wb(M.trim, o.w + 0.22, 0.035, 0.11, o.c, o.hi + 0.09, 0.10);   // drip cap
    wb(M.metal, 0.035, h, 0.035, o.c, mid, 0.015);                 // slider mullion
    wb(M.metal, o.w, 0.025, 0.025, o.c, mid + h * 0.18, 0.015);
    for (const s of [-1, 1]) { // shutters + louvres
      if (o.shutters) {
        const u = o.c + s * (o.w / 2 + 0.26);
        wb(M.dark, 0.28, h + 0.1, 0.035, u, mid, 0.08);
        for (let y = o.lo + 0.08; y < o.hi; y += 0.11) wb(M.dark, 0.23, 0.035, 0.03, u, y, 0.11);
      }
    }
    if (o.curtain !== false && h > 0.7) {
      wb(M.metal, o.w + 0.3, 0.025, 0.025, o.c, o.hi + 0.12, -0.14);
      for (const s of [-1, 1]) {
        const g = new THREE.PlaneGeometry(o.w * 0.27, h + 0.3, 24, 1);
        const p = g.attributes.position;
        for (let i = 0; i < p.count; i++) p.setZ(i, Math.sin(p.getX(i) * 55) * 0.025);
        g.computeVertexNormals();
        const u = o.c + s * o.w * 0.4, n = at - 0.13 * out;
        if (axis === 'x') add(S, g, M.curtain, u, mid - 0.03, n);
        else add(S, g, M.curtain, n, mid - 0.03, u, 0, Math.PI / 2, 0);
      }
    }
  }

  function makeDoor({ name, hinge, base = 0, swing, width, height = 2.03, mat, lite = false }) {
    const parts = new THREE.Group(), w = width - 0.02;
    if (lite) { // leaf built around a real see-through window
      const lw = 0.36, lh = 0.42, ly = 1.55, side = (w - lw) / 2;
      box(parts, mat, w, ly - lh / 2, 0.055, w / 2, (ly - lh / 2) / 2, 0);
      box(parts, mat, w, height - ly - lh / 2, 0.055, w / 2, (height + ly + lh / 2) / 2, 0);
      for (const x of [side / 2, w - side / 2]) box(parts, mat, side, lh, 0.055, x, ly, 0);
      box(parts, M.glass, lw, lh, 0.01, w / 2, ly, 0);
      for (const z of [-0.033, 0.033]) {
        for (const y of [ly - lh / 2, ly + lh / 2]) box(parts, M.trim, lw + 0.06, 0.03, 0.015, w / 2, y, z);
        for (const x of [-lw / 2, 0, lw / 2]) box(parts, M.trim, 0.025, lh, 0.015, w / 2 + x, ly, z);
      }
    } else box(parts, mat, w, height, 0.045, w / 2, height / 2, 0);

    for (const z of [-0.033, 0.033]) {
      for (const y of [0.4, 0.95]) for (const x of [0.3, 0.7])
        rbox(parts, mat, w * 0.3, 0.42, 0.018, w * x, y, z, 0.008);
      cyl(parts, M.metal, 0.018, 0.018, 0.06, w - 0.09, 1.0, z * 1.6, Math.PI / 2);
      add(parts, new THREE.SphereGeometry(0.038, 16, 12), M.metal, w - 0.09, 1.0, z * 2.6);
    }
    for (const y of [0.2, 1.0, 1.8]) cyl(parts, M.metal, 0.014, 0.014, 0.1, 0.005, y, 0);

    const leaf = fuse(parts);
    const pivot = new THREE.Group();
    pivot.position.copy(hinge); pivot.rotation.y = base; pivot.add(leaf);
    root.add(pivot);

    const end = hinge.clone().add(V(Math.cos(base) * width, 0, -Math.sin(base) * width));
    const def = collide(
      Math.min(hinge.x, end.x) - 0.04, F, Math.min(hinge.z, end.z) - 0.04,
      Math.max(hinge.x, end.x) + 0.04, F + height, Math.max(hinge.z, end.z) + 0.04);

    const door = {
      name, mesh: leaf, pivot, open: false, t: 0, collider: def.world,
      toggle(playerPos) {
        if (this.open && playerPos) { // never shut a door on the player
          const p = root.worldToLocal(playerPos.clone());
          const c = def.local.getCenter(V(0, 0, 0));
          if (Math.hypot(p.x - c.x, p.z - c.z) < width * 0.75) return;
        }
        this.open = !this.open;
        if (this.open) { def.active = false; def.world.makeEmpty(); }
      },
      update(dt) {
        const target = this.open ? 1 : 0;
        if (this.t === target) return;
        this.t = THREE.MathUtils.clamp(this.t + Math.sign(target - this.t) * dt * 1.8, 0, 1);
        pivot.rotation.y = base + swing * THREE.MathUtils.smootherstep(this.t, 0, 1);
        if (this.t === 0) { def.active = true; def.world.copy(def.local).applyMatrix4(root.matrixWorld); }
      }
    };
    leaf.userData = { interactive: 'door', door };
    pivot.userData = { interactive: 'door', door };
    doors.push(door);
  }

  /* ================= SHELL ================= */
  const win = (c, w, lo, hi, extra = {}) => ({ c, w, lo: F + lo, hi: F + hi, ...extra });
  const gap = (c, w, hi = 2.05) => ({ c, w, lo: F - 0.05, hi: F + hi, door: true });
  const ext = { y0: F - 0.05, y1: TOP, exterior: true };

  wallRun({ ...ext, axis: 'x', at: W, out: 1, from: -L - T / 2, to: L + T / 2, openings: [
    win(-6, 1.3, 0.9, 1.95, { shutters: true }), win(-2.8, 0.6, 1.45, 1.95), gap(-0.6, 0.96),
    win(1.3, 1.8, 0.75, 1.95), win(3.4, 0.9, 0.95, 1.95), win(6.4, 1.3, 0.8, 1.95, { shutters: true })] });
  wallRun({ ...ext, axis: 'x', at: -W, out: -1, from: -L - T / 2, to: L + T / 2, openings: [
    win(-6, 1.1, 0.9, 1.9), win(-2.9, 0.6, 1.45, 1.95, { curtain: false }), gap(1.4, 0.9),
    win(2.55, 0.8, 1.2, 1.9, { curtain: false }), win(6.2, 1.1, 0.9, 1.9)] });
  wallRun({ ...ext, axis: 'z', at: -L, out: -1, from: -W, to: W, openings: [
    win(-1.55, 0.55, 1.3, 1.9, { curtain: false }), win(1.55, 0.55, 1.3, 1.9, { curtain: false })] });
  wallRun({ ...ext, axis: 'z', at: L, out: 1, from: -W, to: W, openings: [win(0, 1.5, 0.85, 1.95)] });

  // Interior partitions
  const int = { y0: F, y1: CEIL };
  wallRun({ ...int, axis: 'z', at: -4, from: -W, to: W, openings: [gap(1.35, 0.9)] });
  wallRun({ ...int, axis: 'z', at: -1.6, from: -W, to: W, openings: [gap(1.4, 1.0, 2.15)] });
  wallRun({ ...int, axis: 'x', at: 0.3, from: -4, to: -1.6, openings: [gap(-2.8, 0.8)] });
  wallRun({ ...int, axis: 'z', at: 4.6, from: -W, to: W, openings: [gap(0.8, 0.88)] });

  makeDoor({ name: 'front', hinge: V(-1.08, F, W), swing: 1.55, width: 0.96, mat: M.door, lite: true });
  makeDoor({ name: 'back', hinge: V(0.95, F, -W), swing: -1.55, width: 0.9, mat: M.door, lite: true });
  makeDoor({ name: 'bedroomA', hinge: V(-4, F, 0.9), base: -Math.PI / 2, swing: -1.55, width: 0.9, mat: M.intDoor });
  makeDoor({ name: 'bath', hinge: V(-3.2, F, 0.3), swing: 1.55, width: 0.8, mat: M.intDoor });
  makeDoor({ name: 'bedroomB', hinge: V(4.6, F, 0.36), base: -Math.PI / 2, swing: 1.55, width: 0.88, mat: M.intDoor });

  // Exterior door casings and thresholds
  for (const [x, w, z, s] of [[-0.6, 0.96, W, 1], [1.4, 0.9, -W, -1]]) {
    box(S, M.trim, w + 0.18, 0.09, 0.05, x, F + 2.09, z + s * 0.075);
    for (const k of [-1, 1]) box(S, M.trim, 0.09, 2.05, 0.05, x + k * (w / 2 + 0.045), F + 1.02, z + s * 0.075);
    box(S, M.metal, w, 0.025, 0.18, x, F + 0.005, z);
  }

  // Floors and ceiling
  box(S, M.carpet, 4, 0.1, 2 * W, -6, F - 0.05, 0);
  box(S, M.tile, 2.4, 0.1, W + 0.3, -2.8, F - 0.05, (0.3 - W) / 2);
  box(S, M.floor, 2.4, 0.1, W - 0.3, -2.8, F - 0.05, (W + 0.3) / 2);
  box(S, M.floor, 6.2, 0.1, 2 * W, 1.5, F - 0.05, 0);
  box(S, M.carpet, 3.4, 0.1, 2 * W, 6.3, F - 0.05, 0);
  box(S, M.ceiling, 2 * L, 0.06, 2 * W, 0, CEIL + 0.03, 0);
  walkRect(-L, -W - 0.08, L, W + 0.08, F);

  // Baseboards and crown moulding
  for (const y of [F + 0.04, CEIL - 0.025]) {
    for (const s of [-1, 1]) box(S, M.trim, 0.025, 0.08, 2 * W - T, s * (L - 0.07), y, 0);
    const runs = y > F + 1
      ? [[-L, L, W - 0.07], [-L, L, -W + 0.07]]
      : [[-L, -1.1, W - 0.07], [-0.1, L, W - 0.07], [-L, 0.93, -W + 0.07], [1.87, L, -W + 0.07]];
    for (const [a, b, z] of runs) box(S, M.trim, b - a, 0.08, 0.025, (a + b) / 2, y, z);
  }

  // Skirting, rim band, corner trim
  for (const s of [-1, 1]) {
    box(S, M.skirt, 2 * L, F - 0.1, 0.05, 0, (F - 0.1) / 2 + 0.02, s * (W - 0.01));
    box(S, M.skirt, 0.05, F - 0.1, 2 * W, s * (L - 0.01), (F - 0.1) / 2 + 0.02, 0);
    box(S, M.trim, 2 * L + 0.18, 0.1, 0.05, 0, F - 0.07, s * (W + 0.05));
    box(S, M.trim, 0.05, 0.1, 2 * W + 0.1, s * (L + 0.05), F - 0.07, 0);
    for (const k of [-1, 1]) box(S, M.trim, 0.12, TOP - F, 0.12, s * (L + 0.04), (TOP + F) / 2, k * (W + 0.04));
    for (const x of [-6, -2.8, 4.8]) // crawl-space vents
      for (let i = 0; i < 4; i++) box(S, M.dark, 0.4, 0.025, 0.02, x, 0.24 + i * 0.055, s * (W + 0.025));
  }

  /* ================= ROOF ================= */
  const eave = F + 2.5, rise = 0.55, run = W + 0.3, ang = Math.atan2(rise, run);
  const slope = Math.hypot(run, rise), ridge = eave + rise;
  for (const s of [-1, 1]) {
    box(S, M.roof, 2 * L + 0.5, 0.08, slope, 0, eave + rise / 2 + 0.04, s * run / 2, s * ang);
    box(S, M.trim, 2 * L + 0.52, 0.13, 0.04, 0, eave + 0.01, s * (run + 0.01));          // fascia
    cyl(S, M.trim, 0.055, 0.055, 2 * L + 0.52, 0, eave - 0.03, s * (run + 0.07), 0, 0, Math.PI / 2, 10); // gutter
    for (const x of [-L + 0.15, L - 0.15]) {                                             // downspouts
      beam(S, M.trim, V(x, eave - 0.04, s * (run + 0.06)), V(x, eave - 0.3, s * (W + 0.11)), 0.06);
      box(S, M.trim, 0.07, eave - 0.4, 0.05, x, (eave - 0.3 + 0.1) / 2, s * (W + 0.11));
      box(S, M.trim, 0.07, 0.05, 0.3, x, 0.09, s * (W + 0.24));
    }
    for (const e of [-1, 1]) // rake boards
      beam(S, M.trim, V(e * (L + 0.26), eave + 0.04, s * run), V(e * (L + 0.26), ridge + 0.04, 0), 0.14, 0.04);
  }
  cyl(S, M.awning, 0.075, 0.075, 2 * L + 0.52, 0, ridge + 0.07, 0, 0, 0, Math.PI / 2, 8);

  for (const e of [-1, 1]) { // gable triangles + louvred vents
    const x = e * (L + T / 2), a = V(x, TOP, e * W), b = V(x, TOP, -e * W), c = V(x, ridge, 0);
    const g = new THREE.BufferGeometry().setFromPoints([a, b, c]);
    g.setAttribute('uv', new THREE.Float32BufferAttribute([a.z, a.y, b.z, b.y, c.z, c.y], 2));
    g.computeVertexNormals();
    add(S, g, M.siding);
    for (let i = 0; i < 5; i++)
      box(S, M.trim, 0.05, 0.025, 0.5 - i * 0.07, x + e * 0.02, TOP + 0.08 + i * 0.055, 0);
  }

  const roofY = z => ridge + 0.08 - Math.abs(z) * rise / run;
  for (const [x, z] of [[-5.5, -0.8], [-2.8, -1.4], [2.9, -1.1], [5.8, 0.7]]) { // plumbing vents
    cyl(S, M.metal, 0.05, 0.05, 0.32, x, roofY(z) + 0.14, z);
    cyl(S, M.dark, 0.09, 0.11, 0.04, x, roofY(z) + 0.31, z);
  }
  for (const x of [-4.4, 0.6, 4.4]) { // box vents
    rbox(S, M.metal, 0.4, 0.14, 0.35, x, roofY(0.65) + 0.08, -0.65);
    box(S, M.dark, 0.34, 0.04, 0.02, x, roofY(0.65) + 0.08, -0.835);
  }
  cyl(S, M.metal, 0.1, 0.1, 0.55, 3.4, roofY(1) + 0.24, -1);
  cyl(S, M.dark, 0.02, 0.18, 0.12, 3.4, roofY(1) + 0.57, -1);

  /* ================= PORCH, STAIRS, AWNING ================= */
  function railing(a, b) {
    const len = a.distanceTo(b), up = y => V(0, y, 0);
    beam(S, M.deck, a.clone().add(up(0.98)), b.clone().add(up(0.98)), 0.06, 0.11);
    beam(S, M.deck, a.clone().add(up(0.14)), b.clone().add(up(0.14)), 0.05, 0.05);
    for (let d = 0.12; d < len - 0.05; d += 0.14) {
      const p = a.clone().lerp(b, d / len);
      box(S, M.deck, 0.035, 0.84, 0.035, p.x, p.y + 0.55, p.z);
    }
    const n = Math.ceil(len / 1.4);
    for (let i = 0; i <= n; i++) {
      const p = a.clone().lerp(b, i / n);
      box(S, M.deck, 0.1, 1.06, 0.1, p.x, p.y + 0.53, p.z);
      box(S, M.trim, 0.13, 0.04, 0.13, p.x, p.y + 1.08, p.z);
    }
    collide(Math.min(a.x, b.x) - 0.05, 0, Math.min(a.z, b.z) - 0.05,
            Math.max(a.x, b.x) + 0.05, Math.max(a.y, b.y) + 1.05, Math.max(a.z, b.z) + 0.05);
  }

  function deck(x0, z0, x1, z1) {
    const n = Math.round((z1 - z0) / 0.15), bw = (z1 - z0) / n;
    for (let i = 0; i < n; i++) box(S, M.deck, x1 - x0, 0.045, bw - 0.012, (x0 + x1) / 2, F - 0.025, z0 + bw * (i + 0.5));
    for (const x of [x0 + 0.08, (x0 + x1) / 2, x1 - 0.08]) for (const z of [z0 + 0.1, z1 - 0.08])
      box(S, M.deck, 0.11, F - 0.05, 0.11, x, (F - 0.05) / 2, z);
    for (const z of [z0 + 0.03, z1 - 0.03]) box(S, M.deck, x1 - x0, 0.16, 0.05, (x0 + x1) / 2, F - 0.13, z);
    walkRect(x0, z0, x1, z1, F);
  }

  function stairs(x, dir, z0, z1) { // descends from deck edge x toward dir (+1 / -1)
    const n = 5, tread = 0.28, zc = (z0 + z1) / 2, end = x + dir * n * tread;
    for (let i = 1; i < n; i++) {
      const y = F - i * F / n;
      box(S, M.deck, tread + 0.03, 0.045, z1 - z0, x + dir * (i - 0.5) * tread, y - 0.022, zc);
    }
    for (const z of [z0 + 0.03, z1 - 0.03]) beam(S, M.deck, V(x, F - 0.17, z), V(end, -0.02, z), 0.18, 0.05);
    for (const z of [z0, z1]) railing(V(x, F, z), V(end, 0.02, z));
    walk(V(x, F, z0), V(x, F, z1), V(end, 0, z1), V(end, 0, z0));
    box(S, M.concrete, 0.7, 0.05, z1 - z0 + 0.2, end + dir * 0.3, 0.025, zc);
  }

  // Front porch
  const P = { x0: -2.6, x1: 1.8, z0: W + 0.07, z1: 4.45 };
  deck(P.x0, P.z0, P.x1, P.z1);
  railing(V(P.x0, F, P.z0 + 0.05), V(P.x0, F, P.z1 - 0.05));
  railing(V(P.x0, F, P.z1 - 0.05), V(P.x1, F, P.z1 - 0.05));
  railing(V(P.x1, F, P.z0 + 0.05), V(P.x1, F, 3.1));
  railing(V(P.x1, F, 4.3), V(P.x1, F, P.z1 - 0.05));
  stairs(P.x1, 1, 3.1, 4.3);

  // Back landing
  deck(0.6, -3.6, 2.2, -W - 0.07);
  railing(V(0.6, F, -3.55), V(2.2, F, -3.55));
  railing(V(2.2, F, -3.55), V(2.2, F, -W - 0.12));
  stairs(0.6, -1, -3.55, -2.55);

  // Corrugated porch awning on four posts
  const aIn = F + 2.42, aOut = F + 2.2, aRun = 2.2, aAng = Math.atan2(aIn - aOut, aRun);
  box(S, M.awning, 4.8, 0.045, Math.hypot(aRun, aIn - aOut), -0.4, (aIn + aOut) / 2, W + 0.06 + aRun / 2, aAng);
  box(S, M.trim, 4.82, 0.11, 0.05, -0.4, aOut - 0.03, W + 0.07 + aRun);
  for (const x of [-2.8, 2.0])
    beam(S, M.trim, V(x, aIn - 0.04, W + 0.06), V(x, aOut - 0.04, W + 0.06 + aRun), 0.09, 0.05);
  for (const x of [P.x0 + 0.05, -1.3, 0.45, P.x1 - 0.05]) {
    box(S, M.trim, 0.08, aOut - F - 0.05, 0.08, x, (aOut + F - 0.05) / 2, P.z1 - 0.07);
    beam(S, M.trim, V(x, aOut - 0.35, P.z1 - 0.07), V(x + (x < 0 ? 0.3 : -0.3), aOut - 0.05, P.z1 - 0.07), 0.035);
  }

  // Window awning over the right-hand bedroom window
  box(S, M.awning, 1.75, 0.035, 0.6, 6.4, F + 2.17, W + 0.34, 0.35);
  for (const x of [5.62, 7.18]) beam(S, M.metal, V(x, F + 1.8, W + 0.08), V(x, F + 2.08, W + 0.56), 0.025);

  /* ================= UTILITIES ================= */
  rbox(S, M.metal, 0.3, 0.42, 0.14, -L + 0.8, F + 0.9, -W - 0.13);        // meter box
  add(S, new THREE.SphereGeometry(0.11, 16, 12), M.glass, -L + 0.8, F + 0.98, -W - 0.21);
  cyl(S, M.metal, 0.025, 0.025, 2.4, -L + 0.8, 1.2, -W - 0.11);
  rbox(S, M.white, 0.85, 0.75, 0.85, -L - 0.75, 0.46, -0.6);              // A/C condenser
  box(S, M.concrete, 1.05, 0.08, 1.05, -L - 0.75, 0.04, -0.6);
  for (let y = 0.18; y < 0.75; y += 0.06) box(S, M.dark, 0.02, 0.022, 0.7, -L - 1.185, y, -0.6);
  cyl(S, M.dark, 0.33, 0.33, 0.03, -L - 0.75, 0.85, -0.6);
  for (let a = 0; a < 3; a += 0.52) box(S, M.metal, 0.66, 0.012, 0.018, -L - 0.75, 0.875, -0.6, 0, a);
  beam(S, M.dark, V(-L - 0.35, 0.5, -0.6), V(-L - 0.05, 0.9, -0.6), 0.05);
  collide(-L - 1.2, 0, -1.05, -L - 0.3, 0.9, -0.15);
  add(S, new THREE.CapsuleGeometry(0.34, 1.0, 8, 18), M.white, -5, 0.55, -3.35, 0, 0, Math.PI / 2); // propane
  for (const x of [-5.4, -4.6]) box(S, M.concrete, 0.18, 0.24, 0.6, x, 0.12, -3.35);
  cyl(S, M.metal, 0.07, 0.07, 0.14, -5, 0.94, -3.35);
  collide(-5.85, 0, -3.7, -4.15, 1, -3);

  /* ================= INTERIOR FURNITURE ================= */
  function bed(x, z, w, len, cover) { // headboard toward -X
    rbox(S, M.cabinet, len + 0.08, 0.28, w + 0.06, x, F + 0.2, z);
    rbox(S, M.linen, len, 0.22, w, x, F + 0.45, z, 0.09);
    rbox(S, cover, len * 0.66, 0.08, w + 0.05, x + len * 0.18, F + 0.58, z, 0.035);
    for (const s of w > 1.2 ? [-0.25, 0.25] : [0])
      rbox(S, M.linen, 0.38, 0.14, w > 1.2 ? 0.6 : 0.65, x - len / 2 + 0.3, F + 0.62, z + s * w, 0.07);
    rbox(S, M.cabinet, 0.08, 1.05, w + 0.14, x - len / 2 - 0.08, F + 0.53, z);
    solid(x, z, len + 0.15, w + 0.1, 0.65);
  }
  // face: rotation so that the drawer/door side points where needed (0 = +Z)
  function cabinet(x, z, w, h, d, face = 0, cols = 2, y = F, block = true) {
    const g = new THREE.Group(); g.position.set(x, y, z); g.rotation.y = face; S.add(g);
    box(g, M.cabinet, w, h, d, 0, h / 2, 0);
    for (let i = 0; i < cols; i++) {
      const cx = -w / 2 + w / cols * (i + 0.5);
      rbox(g, M.cabinet, w / cols - 0.05, h - 0.12, 0.025, cx, h / 2, d / 2 + 0.008, 0.01);
      box(g, M.metal, 0.02, 0.12, 0.025, cx + (i % 2 ? -1 : 1) * (w / cols / 2 - 0.08), h * 0.65, d / 2 + 0.032);
    }
    if (block) {
      const turned = Math.abs(Math.sin(face)) > 0.5;
      solid(x, z, turned ? d : w, turned ? w : d, h, y);
    }
  }
  function tableLamp(x, y, z) {
    cyl(S, M.metal, 0.07, 0.09, 0.03, x, y + 0.015, z);
    cyl(S, M.metal, 0.012, 0.012, 0.28, x, y + 0.16, z);
    cyl(S, M.lamp, 0.09, 0.15, 0.18, x, y + 0.37, z);
  }
  function frame(x, y, z, ry, w, h, art) {
    const g = new THREE.Group(); g.position.set(x, y, z); g.rotation.y = ry; S.add(g);
    box(g, M.dark, w, h, 0.025, 0, 0, 0);
    box(g, M.linen, w - 0.07, h - 0.07, 0.01, 0, 0, 0.015);
    box(g, art, w * 0.55, h * 0.5, 0.008, 0, 0, 0.022);
  }

  // Bedroom A
  bed(-6.75, 0, 1.55, 2.05, M.blanket);
  for (const z of [-1.1, 1.1]) { cabinet(-7.65, z, 0.45, 0.55, 0.45, Math.PI / 2, 1); tableLamp(-7.65, F + 0.55, z); }
  cabinet(-5.5, -2.14, 1.2, 0.85, 0.48, 0, 3);
  cabinet(-4.38, -1.75, 1.2, 2.0, 0.55, -Math.PI / 2, 2);
  box(S, M.rug, 1.6, 0.015, 2.3, -5.55, F + 0.008, 0);
  box(S, M.mirror, 0.7, 0.55, 0.02, -5.5, F + 1.35, -2.37);
  frame(-7.92, F + 1.55, 0, Math.PI / 2, 0.9, 0.55, M.blue);

  // Bathroom: tub, shower curtain, toilet, vanity
  box(S, M.ceramic, 1.55, 0.08, 0.72, -3.15, F + 0.06, -2.02);
  for (const z of [-2.35, -1.69]) rbox(S, M.ceramic, 1.6, 0.52, 0.09, -3.15, F + 0.27, z, 0.035);
  for (const x of [-3.9, -2.4]) rbox(S, M.ceramic, 0.09, 0.52, 0.72, x, F + 0.27, -2.02, 0.035);
  solid(-3.15, -2.02, 1.6, 0.75, 0.55);
  cyl(S, M.metal, 0.012, 0.012, 1.65, -3.15, F + 1.95, -1.66, 0, 0, Math.PI / 2);
  for (let i = 0; i < 7; i++) box(S, M.linen, 0.09, 1.55, 0.012, -3.9 + i * 0.075, F + 1.16, -1.66 + (i % 2) * 0.04);
  cyl(S, M.metal, 0.015, 0.015, 0.2, -3.85, F + 1.8, -2.25, 0.9);
  rbox(S, M.ceramic, 0.42, 0.4, 0.18, -2.0, F + 0.62, -2.28);                // tank
  cyl(S, M.ceramic, 0.19, 0.13, 0.4, -2.0, F + 0.2, -1.98);
  add(S, new THREE.TorusGeometry(0.17, 0.035, 10, 28), M.ceramic, -2.0, F + 0.42, -1.96, Math.PI / 2);
  solid(-2.0, -2.08, 0.45, 0.6, 0.8);
  cabinet(-1.92, -0.7, 0.85, 0.8, 0.48, -Math.PI / 2, 2);
  box(S, M.counter, 0.54, 0.045, 0.9, -1.92, F + 0.825, -0.7);
  cyl(S, M.ceramic, 0.19, 0.13, 0.08, -1.93, F + 0.88, -0.7);
  cyl(S, M.metal, 0.015, 0.015, 0.18, -1.75, F + 0.93, -0.7);
  box(S, M.metal, 0.14, 0.02, 0.025, -1.81, F + 1.02, -0.7);
  box(S, M.mirror, 0.015, 0.7, 0.65, -1.67, F + 1.45, -0.7);
  cyl(S, M.metal, 0.012, 0.012, 0.5, -3.91, F + 1.2, -0.7, Math.PI / 2);
  box(S, M.blue, 0.03, 0.5, 0.34, -3.9, F + 0.96, -0.7);

  // Hall: stacked washer / dryer and coat hooks
  for (const y of [0.45, 1.34]) {
    rbox(S, M.white, 0.68, 0.87, 0.65, -3.5, F + y, 2.03);
    add(S, new THREE.TorusGeometry(0.2, 0.03, 10, 28), M.metal, -3.5, F + y - 0.05, 1.695);
    cyl(S, M.carGlass, 0.19, 0.19, 0.02, -3.5, F + y - 0.05, 1.7, Math.PI / 2);
    box(S, M.dark, 0.3, 0.07, 0.015, -3.4, F + y + 0.33, 1.7);
  }
  solid(-3.5, 2.03, 0.7, 0.68, 1.8);
  box(S, M.cabinet, 0.8, 0.1, 0.03, -2.15, F + 1.6, 2.37);
  for (const x of [-2.45, -2.15, -1.85]) cyl(S, M.metal, 0.012, 0.012, 0.09, x, F + 1.58, 2.32, Math.PI / 2);
  rbox(S, M.green, 0.34, 0.7, 0.08, -2.45, F + 1.22, 2.31, 0.03);

  // Living room: sofa, coffee table, TV, bookshelf
  rbox(S, M.sofa, 1.95, 0.3, 0.85, 1.35, F + 0.25, 1.88);
  rbox(S, M.sofa, 1.95, 0.62, 0.22, 1.35, F + 0.58, 2.2, 0.09);
  for (const s of [-1, 1]) {
    rbox(S, M.sofa, 0.2, 0.34, 0.85, 1.35 + s * 0.96, F + 0.5, 1.88, 0.08);
    rbox(S, M.sofa, 0.83, 0.15, 0.62, 1.35 + s * 0.43, F + 0.47, 1.77, 0.06);
    rbox(S, M.blanket, 0.36, 0.34, 0.12, 1.35 + s * 0.62, F + 0.72, 2.02, 0.055, s * 0.2);
  }
  solid(1.35, 1.9, 2.15, 0.9, 0.85);
  box(S, M.rug, 2.3, 0.012, 1.7, 0.95, F + 0.007, 0.35);
  rbox(S, M.cabinet, 1.0, 0.06, 0.55, 1.2, F + 0.43, 0.75, 0.02);
  for (const x of [0.77, 1.63]) for (const z of [0.55, 0.95]) box(S, M.dark, 0.05, 0.4, 0.05, x, F + 0.2, z);
  solid(1.2, 0.75, 1.0, 0.55, 0.46);
  box(S, M.blue, 0.22, 0.025, 0.3, 1.0, F + 0.475, 0.75);
  box(S, M.dark, 0.05, 0.018, 0.17, 1.45, F + 0.47, 0.72);
  cabinet(-0.55, -2.13, 1.4, 0.5, 0.48, 0, 3);
  rbox(S, M.dark, 1.15, 0.68, 0.05, -0.55, F + 0.95, -2.22, 0.015);
  box(S, M.screen, 1.09, 0.62, 0.008, -0.55, F + 0.95, -2.19);
  box(S, M.dark, 0.35, 0.12, 0.18, -0.55, F + 0.56, -2.2);
  for (const z of [-1.05, -0.15]) box(S, M.cabinet, 0.3, 1.6, 0.03, -1.38, F + 0.8, z);
  for (let y = 0.05; y < 1.65; y += 0.39) {
    box(S, M.cabinet, 0.3, 0.03, 0.9, -1.38, F + y, -0.6);
    if (y < 1.4) for (let z = -1.0; z < -0.25; z += 0.065) {
      const h = 0.2 + R() * 0.12;
      box(S, [M.red, M.blue, M.green, M.linen][(R() * 4) | 0], 0.2, h, 0.05, -1.37, F + y + 0.015 + h / 2, z);
    }
  }
  solid(-1.38, -0.6, 0.32, 0.95, 1.6);
  frame(1.0, F + 1.6, 2.37, Math.PI, 0.35, 0.3, M.green);
  frame(4.52, F + 1.55, -0.6, -Math.PI / 2, 0.7, 0.5, M.orange);
  box(S, M.white, 0.02, 0.11, 0.14, -1.53, F + 1.45, 0.65);                 // thermostat
  for (const [x, z] of [[-0.02, 2.38], [-4.07, 0.7], [4.53, 1.45]]) box(S, M.white, 0.02, 0.12, 0.08, x, F + 1.15, z);

  // Kitchen
  cabinet(2.55, -2.1, 0.9, 0.86, 0.58, 0, 2);
  box(S, M.counter, 0.95, 0.045, 0.64, 2.55, F + 0.885, -2.08);
  box(S, M.metal, 0.6, 0.012, 0.42, 2.55, F + 0.914, -2.06);
  box(S, M.dark, 0.5, 0.004, 0.32, 2.55, F + 0.922, -2.06);
  cyl(S, M.metal, 0.018, 0.018, 0.25, 2.55, F + 1.03, -2.3);
  beam(S, M.metal, V(2.55, F + 1.15, -2.3), V(2.55, F + 1.15, -2.12), 0.028);
  rbox(S, M.white, 0.74, 0.9, 0.62, 3.4, F + 0.45, -2.07, 0.02);            // stove
  box(S, M.dark, 0.72, 0.015, 0.58, 3.4, F + 0.908, -2.06);
  for (const x of [3.22, 3.58]) for (const z of [-2.2, -1.92])
    add(S, new THREE.TorusGeometry(0.09, 0.012, 8, 24), M.metal, x, F + 0.93, z, Math.PI / 2);
  box(S, M.carGlass, 0.52, 0.36, 0.015, 3.4, F + 0.42, -1.755);
  box(S, M.metal, 0.55, 0.025, 0.04, 3.4, F + 0.66, -1.73);
  box(S, M.white, 0.74, 0.18, 0.06, 3.4, F + 1.0, -2.36);
  for (let i = 0; i < 4; i++) cyl(S, M.dark, 0.025, 0.025, 0.03, 3.14 + i * 0.17, F + 1.0, -2.32, Math.PI / 2);
  rbox(S, M.metal, 0.7, 0.32, 0.42, 3.4, F + 1.55, -2.17, 0.03);            // hood / microwave
  solid(3.4, -2.07, 0.74, 0.62, 0.92);
  rbox(S, M.white, 0.72, 1.82, 0.66, 4.16, F + 0.91, -2.05, 0.05);          // fridge
  box(S, M.dark, 0.7, 0.012, 0.01, 4.16, F + 1.25, -1.715);
  for (const y of [0.85, 1.52]) box(S, M.metal, 0.03, 0.4, 0.04, 3.88, F + y, -1.69);
  solid(4.16, -2.05, 0.72, 0.66, 1.82);
  cabinet(2.55, -2.22, 0.9, 0.34, 0.32, 0, 2, F + 1.97, false);
  cabinet(3.4, -2.22, 0.74, 0.34, 0.32, 0, 2, F + 1.97, false);
  cabinet(4.16, -2.15, 0.72, 0.38, 0.46, 0, 2, F + 1.9, false);
  rbox(S, M.cabinet, 0.8, 0.045, 1.0, 3.35, F + 0.76, 1.5, 0.015);          // dining table
  cyl(S, M.metal, 0.045, 0.045, 0.74, 3.35, F + 0.37, 1.5);
  cyl(S, M.metal, 0.28, 0.3, 0.03, 3.35, F + 0.015, 1.5);
  solid(3.35, 1.5, 0.8, 1.0, 0.8);
  cyl(S, M.ceramic, 0.15, 0.09, 0.07, 3.35, F + 0.82, 1.5);
  for (const [dx, dz] of [[-0.05, 0], [0.05, 0.03], [0, -0.05]])
    add(S, new THREE.SphereGeometry(0.045, 12, 10), M.orange, 3.35 + dx, F + 0.87, 1.5 + dz);

  // Bedroom B / office
  bed(6.85, -1.75, 0.95, 1.95, M.blue);
  box(S, M.cabinet, 1.3, 0.045, 0.6, 6.4, F + 0.75, 2.05);
  for (const x of [5.8, 7.0]) box(S, M.dark, 0.05, 0.73, 0.52, x, F + 0.365, 2.05);
  solid(6.4, 2.05, 1.3, 0.6, 0.78);
  rbox(S, M.dark, 0.55, 0.34, 0.03, 6.4, F + 1.05, 2.18, 0.01);
  box(S, M.screen, 0.51, 0.3, 0.006, 6.4, F + 1.05, 2.16);
  box(S, M.dark, 0.05, 0.14, 0.05, 6.4, F + 0.84, 2.2);
  box(S, M.dark, 0.42, 0.02, 0.15, 6.4, F + 0.785, 1.9);
  tableLamp(5.9, F + 0.775, 2.12);
  cabinet(7.68, 1.45, 1.0, 1.1, 0.45, -Math.PI / 2, 2);
  box(S, M.rug, 1.4, 0.012, 1.3, 6.1, F + 0.007, 0.3);
  frame(6.3, F + 1.55, -2.37, 0, 0.5, 0.65, M.red);

  // Ceiling fixtures and smoke detectors
  const lampSpots = [[-6, 0], [-2.8, -0.9], [-2.8, 1.35], [0.4, 0], [3.3, -0.4], [6.3, 0]];
  for (const [x, z] of lampSpots) {
    cyl(S, M.metal, 0.19, 0.19, 0.03, x, CEIL - 0.015, z);
    add(S, new THREE.SphereGeometry(0.17, 20, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), M.lamp, x, CEIL - 0.03, z).scale.y = 0.45;
  }
  for (const [x, z] of [[-5, 0], [-2.2, 1.4], [5.5, 0]]) cyl(S, M.white, 0.08, 0.09, 0.035, x, CEIL - 0.018, z);

  // Porch lantern, flood lamps
  box(S, M.dark, 0.14, 0.06, 0.12, 0.15, F + 1.98, W + 0.12);
  box(S, M.porchGlow, 0.1, 0.18, 0.09, 0.15, F + 1.85, W + 0.12);
  box(S, M.dark, 0.14, 0.03, 0.12, 0.15, F + 1.74, W + 0.12);
  for (const s of [-1, 1]) {
    cyl(S, M.dark, 0.09, 0.05, 0.14, L + 0.2, F + 2.25, s * 0.14 + 1.7, 0, 0, 2.3);
    cyl(S, M.porchGlow, 0.075, 0.075, 0.012, L + 0.26, F + 2.2, s * 0.14 + 1.7, 0, 0, 2.3);
  }

  /* ================= SITE ================= */
  function foliage(mat, centre, rx, ry, rz, count, size) {
    const inst = new THREE.InstancedMesh(new THREE.PlaneGeometry(size, size), mat, count);
    const o = new THREE.Object3D();
    for (let i = 0; i < count; i++) {
      const u = R() * 2 - 1, a = R() * Math.PI * 2, k = Math.cbrt(0.3 + 0.7 * R()), s = Math.sqrt(1 - u * u);
      o.position.set(centre.x + Math.cos(a) * s * rx * k, centre.y + u * ry * k, centre.z + Math.sin(a) * s * rz * k);
      o.rotation.set(R() * 6, R() * 6, R() * 6);
      o.scale.setScalar(0.7 + R() * 0.6);
      o.updateMatrix(); inst.setMatrixAt(i, o.matrix);
    }
    inst.castShadow = inst.receiveShadow = true;
    inst.raycast = () => {};
    root.add(inst);
  }

  if (includeSite) {
    box(S, M.grass, 25, 0.04, 16, 0.5, -0.015, 0.8);
    walkRect(-12, -7.2, 13, 8.8, 0.008);
    box(S, M.concrete, 2.9, 0.02, 8, 10.4, 0.012, 4.8);                     // driveway
    box(S, M.concrete, 6.1, 0.02, 1.0, 5.95, 0.013, 3.7);                   // walkway
    // Flower beds with stone edging
    for (const [x0, x1] of [[-7.9, -3.1], [4.2, 7.9]]) {
      box(S, M.soil, x1 - x0, 0.07, 0.7, (x0 + x1) / 2, 0.035, W + 0.5);
      for (let x = x0; x <= x1; x += 0.24) rbox(S, M.concrete, 0.22, 0.13, 0.14, x, 0.06, W + 0.9, 0.04, R() * 0.2);
      for (let x = x0 + 0.45; x < x1; x += 0.85) foliage(M.leafDark, V(x, 0.33, W + 0.42), 0.36, 0.3, 0.3, 160, 0.14);
      for (let x = x0 + 0.2; x < x1; x += 0.19) {
        const z = W + 0.7 + R() * 0.1, mat = [M.red, M.orange, M.linen][(R() * 3) | 0];
        cyl(S, M.green, 0.006, 0.006, 0.15, x, 0.13, z);
        add(S, new THREE.IcosahedronGeometry(0.045, 0), mat, x, 0.22, z);
      }
    }
    // Privacy fence
    const fenceRun = (a, b) => {
      const len = a.distanceTo(b), ry = Math.atan2(-(b.z - a.z), b.x - a.x);
      for (let d = 0; d <= len; d += 0.17) {
        const p = a.clone().lerp(b, d / len), h = 1.55 + R() * 0.05;
        box(S, M.fence, 0.145, h, 0.025, p.x, h / 2 + 0.05, p.z, 0, ry);
      }
      for (const y of [0.4, 1.3]) beam(S, M.fence, V(a.x, y, a.z), V(b.x, y, b.z), 0.09, 0.07);
      for (let d = 0; d <= len; d += 2) {
        const p = a.clone().lerp(b, d / len);
        box(S, M.fence, 0.11, 1.7, 0.11, p.x, 0.85, p.z);
      }
      collide(Math.min(a.x, b.x) - 0.06, 0, Math.min(a.z, b.z) - 0.06, Math.max(a.x, b.x) + 0.06, 1.65, Math.max(a.z, b.z) + 0.06);
    };
    fenceRun(V(-11.3, 0, -5.6), V(8.8, 0, -5.6));
    fenceRun(V(-11.3, 0, -5.6), V(-11.3, 0, 1.6));
    // Trees
    for (const [x, z, s] of [[-10, 5.6, 1.15], [11.3, -4.4, 0.95]]) {
      cyl(S, M.bark, 0.13 * s, 0.24 * s, 2.6 * s, x, 1.3 * s, z);
      for (let i = 0; i < 5; i++) {
        const a = i * 1.26, tip = V(x + Math.cos(a) * s, (3.2 + R() * 0.8) * s, z + Math.sin(a) * s);
        beam(S, M.bark, V(x, 2.1 * s, z), tip, 0.09 * s);
        foliage(i % 2 ? M.leaf : M.leafDark, tip, 0.95 * s, 0.8 * s, 0.95 * s, 420, 0.28);
      }
      foliage(M.leaf, V(x, 4.1 * s, z), 1.2 * s, 0.9 * s, 1.2 * s, 500, 0.28);
      collide(x - 0.22, 0, z - 0.22, x + 0.22, 2.6, z + 0.22);
    }
    // Grass tufts
    const blade = new THREE.ConeGeometry(0.012, 0.1, 3);
    const tufts = new THREE.InstancedMesh(blade, new THREE.MeshStandardMaterial({ color: '#67803a', roughness: 1 }), 3500);
    const o = new THREE.Object3D();
    for (let i = 0; i < 3500; i++) {
      let x, z;
      do { x = -12 + R() * 25; z = -7 + R() * 15.6; }
      while ((Math.abs(x) < 8.3 && z > -3.7 && z < 4.6) || (x > 8.8 && x < 12 && z > 0.6));
      o.position.set(x, 0.045, z); o.rotation.set((R() - 0.5) * 0.7, R() * 6, (R() - 0.5) * 0.7);
      o.updateMatrix(); tufts.setMatrixAt(i, o.matrix);
    }
    tufts.receiveShadow = true; tufts.raycast = () => {};
    root.add(tufts);
    // Mailbox and path lights
    box(S, M.deck, 0.1, 1.05, 0.1, 8.5, 0.52, 7.9);
    rbox(S, M.dark, 0.26, 0.24, 0.48, 8.5, 1.15, 7.9, 0.11);
    box(S, M.red, 0.02, 0.18, 0.04, 8.65, 1.27, 7.8);
    collide(8.35, 0, 7.65, 8.65, 1.3, 8.15);
    for (const x of [3.9, 5.6, 7.3]) {
      cyl(S, M.dark, 0.018, 0.018, 0.4, x, 0.2, 4.35);
      cyl(S, M.porchGlow, 0.05, 0.05, 0.08, x, 0.43, 4.35);
      cyl(S, M.dark, 0.01, 0.09, 0.05, x, 0.5, 4.35);
    }
    parkedSUV(10.4, 4.2);
  }

  function parkedSUV(x, z) {
    const car = new THREE.Group(); car.position.set(x, 0, z); car.rotation.y = Math.PI / 2; S.add(car);
    const shape = pts => { const s = new THREE.Shape(); s.moveTo(...pts[0]); pts.slice(1).forEach(p => s.lineTo(...p)); return s; };
    const ex = (pts, width, mat, bevel) => {
      const g = new THREE.ExtrudeGeometry(shape(pts), { depth: width, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 4 });
      g.translate(0, 0, -width / 2);
      add(car, g, mat);
    };
    ex([[-2.2, 0.48], [2.2, 0.48], [2.25, 0.82], [2.05, 1.0], [0.9, 1.12], [-2.15, 1.14], [-2.25, 0.8]], 1.72, M.carPaint, 0.09);
    ex([[-2.02, 1.16], [0.95, 1.16], [0.28, 1.72], [-1.78, 1.74]], 1.6, M.carGlass, 0.04);
    rbox(car, M.carPaint, 2.2, 0.09, 1.66, -0.75, 1.79, 0, 0.04);
    for (const s of [-0.83, 0.83]) {
      beam(car, M.carPaint, V(0.98, 1.13, s), V(0.3, 1.77, s), 0.08, 0.05);
      beam(car, M.carPaint, V(-2.05, 1.13, s), V(-1.8, 1.77, s), 0.16, 0.05);
      box(car, M.carPaint, 0.1, 0.62, 0.05, -0.55, 1.45, s);
      beam(car, M.metal, V(-1.7, 1.89, s * 0.85), V(0.15, 1.89, s * 0.85), 0.035);
      rbox(car, M.carPaint, 0.16, 0.14, 0.24, 0.9, 1.22, s * 1.2, 0.05);
      for (const hx of [-0.85, 0.15]) box(car, M.metal, 0.16, 0.03, 0.02, hx, 0.98, s * 1.17);
      for (const wx of [-1.45, 1.45]) {
        cyl(car, M.rubber, 0.39, 0.39, 0.28, wx, 0.39, s * 1.08, Math.PI / 2, 0, 0, 28);
        cyl(car, M.metal, 0.24, 0.24, 0.02, wx, 0.39, s * 1.255, Math.PI / 2, 0, 0, 24);
        for (let a = 0; a < 3.1; a += 0.63) box(car, M.dark, 0.4, 0.035, 0.015, wx, 0.39, s * 1.27, 0, 0, a);
        cyl(car, M.metal, 0.07, 0.07, 0.04, wx, 0.39, s * 1.27, Math.PI / 2);
        add(car, new THREE.TorusGeometry(0.45, 0.05, 8, 24, Math.PI), M.dark, wx, 0.41, s * 1.14);
      }
      rbox(car, M.white, 0.08, 0.15, 0.34, 2.29, 0.84, s * 0.72);
      rbox(car, M.red, 0.08, 0.3, 0.2, -2.31, 0.94, s * 0.9);
    }
    rbox(car, M.dark, 0.16, 0.26, 1.82, 2.27, 0.54, 0);
    rbox(car, M.dark, 0.16, 0.26, 1.82, -2.27, 0.54, 0);
    for (let y = 0.72; y < 0.92; y += 0.055) box(car, M.metal, 0.04, 0.025, 0.85, 2.33, y, 0);
    for (const e of [-1, 1]) box(car, M.white, 0.02, 0.13, 0.36, e * 2.36, 0.56, 0);
    collide(x - 1.3, 0, z - 2.4, x + 1.3, 1.9, z + 2.4);
  }

  /* ================= PICKABLE PROPS ================= */
  function prop(name, x, y, z, mass, build, ry = 0) {
    const g = new THREE.Group(); build(g);
    const mesh = fuse(g);
    mesh.name = name; mesh.position.set(x, y, z); mesh.rotation.y = ry;
    mesh.userData = { pickable: true, name, mass };
    root.add(mesh); pickables.push(mesh);
  }
  const chair = (mat, seat) => g => {
    rbox(g, seat, 0.44, 0.06, 0.44, 0, 0.45, 0, 0.02);
    for (const x of [-0.18, 0.18]) for (const z of [-0.18, 0.18]) box(g, mat, 0.04, 0.43, 0.04, x, 0.215, z);
    for (const x of [-0.18, 0.18]) box(g, mat, 0.04, 0.48, 0.04, x, 0.72, -0.2);
    for (const y of [0.72, 0.9]) rbox(g, mat, 0.42, 0.1, 0.035, 0, y, -0.2, 0.012);
  };
  prop('chair', 2.65, F, 1.5, 4, chair(M.cabinet, M.cabinet), Math.PI / 2);
  prop('chair', 4.05, F, 1.5, 4, chair(M.cabinet, M.cabinet), -Math.PI / 2);
  prop('deskChair', 6.4, F, 1.35, 6, chair(M.dark, M.sofa));
  prop('porchChair', -2.05, F, 3.0, 3, chair(M.trim, M.trim), 0.4);
  prop('porchChair', -1.85, F, 3.9, 3, chair(M.trim, M.trim), 2.2);

  const pot = g => {
    cyl(g, M.terra, 0.17, 0.12, 0.26, 0, 0.13, 0);
    cyl(g, M.soil, 0.155, 0.155, 0.02, 0, 0.26, 0);
    for (let i = 0; i < 24; i++) {
      const a = i * 2.4, k = 0.04 + (i % 6) * 0.018;
      add(g, new THREE.IcosahedronGeometry(0.06, 0), M.green, Math.cos(a) * k, 0.3 + (i % 5) * 0.035, Math.sin(a) * k);
      if (i % 4 === 0) add(g, new THREE.IcosahedronGeometry(0.035, 0), M.red, Math.cos(a) * k, 0.48, Math.sin(a) * k);
    }
  };
  prop('flowerPot', 0.35, F, 2.78, 5, pot);
  prop('flowerPot', 1.5, F, 4.15, 5, pot);

  prop('extinguisher', 1.98, F, -1.55, 6, g => {
    cyl(g, M.red, 0.085, 0.085, 0.42, 0, 0.21, 0);
    add(g, new THREE.SphereGeometry(0.085, 16, 8, 0, 6.3, 0, Math.PI / 2), M.red, 0, 0.42, 0);
    cyl(g, M.metal, 0.025, 0.03, 0.08, 0, 0.53, 0);
    box(g, M.dark, 0.15, 0.025, 0.03, 0.04, 0.58, 0);
    box(g, M.white, 0.09, 0.14, 0.01, 0, 0.23, 0.083);
  });
  prop('toolbox', -3.0, F, 0.75, 7, g => {
    rbox(g, M.red, 0.48, 0.2, 0.22, 0, 0.1, 0, 0.02);
    rbox(g, M.dark, 0.49, 0.04, 0.23, 0, 0.215, 0, 0.01);
    for (const x of [-0.12, 0.12]) box(g, M.metal, 0.025, 0.08, 0.025, x, 0.27, 0);
    box(g, M.metal, 0.27, 0.03, 0.035, 0, 0.31, 0);
  });
  prop('laundryBasket', -2.2, F, 0.65, 3, g => {
    cyl(g, M.white, 0.23, 0.18, 0.36, 0, 0.18, 0);
    rbox(g, M.blue, 0.3, 0.14, 0.26, 0, 0.38, 0, 0.06);
  });
  prop('tvRemoteBox', 0.2, F, -1.8, 1, g => rbox(g, M.dark, 0.25, 0.1, 0.18, 0, 0.05, 0, 0.02));
  prop('crate', -3.6, 0, 3.7, 8, g => {
    for (let i = 0; i < 3; i++) for (const s of [-1, 1]) {
      box(g, M.fence, 0.55, 0.11, 0.025, 0, 0.07 + i * 0.15, s * 0.22);
      box(g, M.fence, 0.025, 0.11, 0.44, s * 0.265, 0.07 + i * 0.15, 0);
    }
    box(g, M.fence, 0.52, 0.025, 0.42, 0, 0.015, 0);
    for (const x of [-0.25, 0.25]) for (const z of [-0.2, 0.2]) box(g, M.fence, 0.04, 0.43, 0.04, x, 0.215, z);
  }, 0.3);
  prop('cone', 8.7, 0, 7.0, 2, g => {
    rbox(g, M.rubber, 0.36, 0.04, 0.36, 0, 0.02, 0, 0.01);
    cyl(g, M.orange, 0.03, 0.14, 0.55, 0, 0.3, 0);
    cyl(g, M.white, 0.067, 0.09, 0.11, 0, 0.34, 0);
  });
  prop('gasCan', -7.4, 0, -3.3, 6, g => {
    rbox(g, M.red, 0.34, 0.36, 0.18, 0, 0.18, 0, 0.05);
    box(g, M.red, 0.2, 0.04, 0.05, -0.03, 0.41, 0);
    cyl(g, M.dark, 0.022, 0.028, 0.14, 0.13, 0.4, 0, 0, 0, -0.6);
  });
  prop('bucket', 3.0, 0, -3.2, 2, g => {
    cyl(g, M.metal, 0.16, 0.13, 0.3, 0, 0.15, 0);
    add(g, new THREE.TorusGeometry(0.16, 0.008, 6, 24, Math.PI), M.dark, 0, 0.29, 0);
  });
  for (const [x, mat] of [[5.2, M.green], [6.2, M.blue]]) {
    prop('trashCart', x, 0, -3.25, 14, g => {
      rbox(g, mat, 0.65, 0.95, 0.68, 0, 0.57, 0, 0.08);
      rbox(g, mat, 0.72, 0.09, 0.76, 0, 1.08, 0, 0.035);
      box(g, M.dark, 0.6, 0.04, 0.05, 0, 1.05, -0.41);
      for (const s of [-0.29, 0.29]) cyl(g, M.rubber, 0.11, 0.11, 0.08, s, 0.11, -0.3, 0, 0, Math.PI / 2);
    });
  }
  prop('hoseReel', -2.0, 0, -3.0, 5, g => {
    for (let i = 0; i < 5; i++) add(g, new THREE.TorusGeometry(0.2, 0.022, 8, 28), M.green, 0, 0.27, -0.08 + i * 0.04);
    for (const z of [-0.12, 0.12]) box(g, M.dark, 0.5, 0.06, 0.04, 0, 0.03, z);
  });

  /* ================= MERGE STATIC GEOMETRY ================= */
  for (const [mat, list] of buckets(S)) {
    const mesh = new THREE.Mesh(mergeGeometries(list), mat);
    mesh.castShadow = !mat.transparent && mat !== M.lamp;
    mesh.receiveShadow = true;
    root.add(mesh);
  }

  /* ================= LIGHTS ================= */
  const lights = { interior: new THREE.Group(), exterior: new THREE.Group() };
  root.add(lights.interior, lights.exterior);
  function point(group, x, y, z, color, power, dist) {
    const l = new THREE.PointLight(color, power, dist, 2);
    l.position.set(x, y, z); l.userData.base = power; group.add(l);
  }
  for (const [x, z] of [[-6, 0], [-2.8, -0.9], [-2.8, 1.35], [1.2, 0], [3.6, -0.6], [6.3, 0]])
    point(lights.interior, x, CEIL - 0.3, z, '#ffd9a8', 6, 6);
  point(lights.exterior, 0.15, F + 1.82, W + 0.3, '#ffb45c', 8, 9);
  point(lights.exterior, 5.6, 0.55, 4.35, '#ffc27a', 1.5, 4);
  const flood = new THREE.SpotLight('#dfe9ff', 80, 18, 0.75, 0.5, 2);
  flood.position.set(L + 0.35, F + 2.2, 1.7);
  flood.target.position.set(10.8, 0, 4);
  flood.userData.base = 80;
  lights.exterior.add(flood, flood.target);

  function setTimeOfDay(hour) {
    const day = THREE.MathUtils.clamp(Math.min((hour - 5.5) / 2, (19.5 - hour) / 2), 0, 1);
    const night = 1 - day;
    lights.interior.children.forEach(l => { l.intensity = l.userData.base * (0.25 + 0.75 * night); });
    lights.exterior.children.forEach(l => { if (l.isLight) l.intensity = l.userData.base * night; });
    M.lamp.emissiveIntensity = 0.3 + 1.4 * night;
    M.porchGlow.emissiveIntensity = 3 * night;
    M.screen.emissiveIntensity = 0.5 + 0.6 * night;
  }

  /* ================= PLACEMENT + API ================= */
  root.position.copy(position);
  root.rotation.y = rotationY;
  scene.add(root);

  function refreshColliders() {
    root.updateMatrixWorld(true);
    for (const d of colliderDefs)
      d.active ? d.world.copy(d.local).applyMatrix4(root.matrixWorld) : d.world.makeEmpty();
  }
  refreshColliders();
  setTimeOfDay(14);

  const ray = new THREE.Raycaster(), centre = new THREE.Vector2();
  return {
    group: root, colliders, walkables, doors, pickables, lights, materials: M,
    setTimeOfDay, refreshColliders,
    /** Call on "E". Walls block the ray, so doors can't be used through them. */
    interact(camera, reach = 2.8) {
      ray.setFromCamera(centre, camera);
      ray.far = reach;
      const hit = ray.intersectObjects(root.children, true).find(h => !h.object.userData.walkable);
      const door = hit?.object.userData.door;
      door?.toggle(camera.getWorldPosition(new THREE.Vector3()));
      return door ?? null;
    },
    update(dt) { doors.forEach(d => d.update(dt)); }
  };
}

export const createBuilding = createMobileHome;