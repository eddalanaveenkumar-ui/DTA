import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { createMaterials } from './textures.js';

/*  Local frame: origin = footprint centre on the ground, +Z = street front, metres.
    Footprint 48 x 38.  L0 podium, L1-L5 apartments, L6 penthouse, L7 roof.          */
const LV = [0, 4.2, 7.4, 10.6, 13.8, 17.0, 20.2, 23.4];
const WT = 0.3;   // wall thickness

/* ───────────── Geometry batcher: one draw call per material ───────────── */
class Batch {
  constructor() { this.parts = new Map(); }

  add(geo, mat) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    if (!mat.userData.keepUV) {                        // world-scaled box projection
      const p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv;
      const t = mat.userData.tile || 1;
      for (let i = 0; i < p.count; i++) {
        const nx = Math.abs(n.getX(i)), ny = Math.abs(n.getY(i)), nz = Math.abs(n.getZ(i));
        if (ny > nx && ny > nz) uv.setXY(i, p.getX(i) / t, p.getZ(i) / t);
        else if (nx > nz)       uv.setXY(i, p.getZ(i) / t, p.getY(i) / t);
        else                    uv.setXY(i, p.getX(i) / t, p.getY(i) / t);
      }
    }
    if (!this.parts.has(mat)) this.parts.set(mat, []);
    this.parts.get(mat).push(g);
  }

  /** Box by centre + size. r > 0 gives bevelled edges. */
  box(mat, w, h, d, x, y, z, { r = 0, rx = 0, ry = 0, rz = 0 } = {}) {
    const g = r > 0 ? new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2.1, h / 2.1, d / 2.1))
                    : new THREE.BoxGeometry(w, h, d);
    if (rx) g.rotateX(rx);
    if (ry) g.rotateY(ry);
    if (rz) g.rotateZ(rz);
    g.translate(x, y, z);
    this.add(g, mat);
  }

  /** Box by min/max corners. */
  bx(mat, x0, y0, z0, x1, y1, z1) {
    if (x1 - x0 < 0.001 || y1 - y0 < 0.001 || z1 - z0 < 0.001) return;
    this.box(mat, x1 - x0, y1 - y0, z1 - z0, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  }

  cyl(mat, rt, rb, h, x, y, z, { seg = 12, rx = 0, rz = 0 } = {}) {
    const g = new THREE.CylinderGeometry(rt, rb, h, seg);
    if (rx) g.rotateX(rx);
    if (rz) g.rotateZ(rz);
    g.translate(x, y, z);
    this.add(g, mat);
  }

  flush(parent, name) {
    for (const [mat, list] of this.parts) {
      const mesh = new THREE.Mesh(mergeGeometries(list, false), mat);
      mesh.name = `${name}-static`;
      mesh.castShadow = !mat.transparent;
      mesh.receiveShadow = true;
      parent.add(mesh);
      list.forEach(g => g.dispose());
    }
    this.parts.clear();
  }

  /** Collapse into ONE multi-material mesh (door leaves, pickable props). */
  single() {
    const geos = [], mats = [];
    for (const [mat, list] of this.parts) { geos.push(mergeGeometries(list, false)); mats.push(mat); }
    const mesh = new THREE.Mesh(mergeGeometries(geos, true), mats);
    mesh.castShadow = mesh.receiveShadow = true;
    return mesh;
  }
}

export function createBuilding(scene, materials = {}, options = {}) {
  const {
    position = new THREE.Vector3(), rotationY = 0, includeStreet = true,
    signText = null, interiorDistance = 170, intLights = 10, extLights = 6
  } = options;
  const M = createMaterials(materials);

  const group = new THREE.Group(); group.name = 'ApartmentBuilding';
  const interior = new THREE.Group(); interior.name = 'Interior';
  group.add(interior);
  group.position.copy(position);
  group.rotation.y = Math.round(rotationY / (Math.PI / 2)) * (Math.PI / 2); // AABBs need 90° steps

  const S = new Batch();   // shell / site (always visible)
  const I = new Batch();   // interior (distance culled)
  const colliders = [], walkables = [], doors = [], pickables = [], fixtures = [];

  let seed = 1234;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

  /* ───────────── basic helpers ───────────── */
  const P = (axis, u, y, n) => axis === 'x' ? [u, y, n] : [n, y, u];
  const col = (x0, y0, z0, x1, y1, z1) => {
    const b = new THREE.Box3(new THREE.Vector3(x0, y0, z0), new THREE.Vector3(x1, y1, z1));
    colliders.push(b); return b;
  };
  /** Box described in wall space: u along the wall, n across it. */
  const wb = (B, mat, axis, u0, u1, y0, y1, n, t) => {
    if (axis === 'x') B.bx(mat, u0, y0, n - t / 2, u1, y1, n + t / 2);
    else              B.bx(mat, n - t / 2, y0, u0, n + t / 2, y1, u1);
  };
  const wcol = (axis, u0, u1, y0, y1, n, t) => axis === 'x'
    ? col(u0, y0, n - t / 2, u1, y1, n + t / 2)
    : col(n - t / 2, y0, u0, n + t / 2, y1, u1);

  const hidden = new THREE.MeshBasicMaterial();
  function addWalk(mesh) {
    mesh.visible = false; mesh.userData.walkable = true;
    group.add(mesh); walkables.push(mesh);
  }
  function walkRect(x0, z0, x1, z1, y) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, 0.05, z1 - z0), hidden);
    m.position.set((x0 + x1) / 2, y - 0.025, (z0 + z1) / 2);
    addWalk(m);
  }
  function slab(y, x0, z0, x1, z1, top, B = S) {
    B.bx(M.concrete, x0, y - 0.25, z0, x1, y - 0.012, z1);
    B.bx(M.plaster,  x0, y - 0.262, z0, x1, y - 0.25, z1);
    B.bx(top,        x0, y - 0.012, z0, x1, y + 0.008, z1);
    walkRect(x0, z0, x1, z1, y + 0.008);
  }
  function lamp(x, y, z, w = 1.1, d = 0.5) {
    S.box(M.metalDark, w + 0.08, 0.04, d + 0.08, x, y + 0.02, z);
    S.box(M.lamp, w, 0.05, d, x, y - 0.01, z);
    fixtures.push({ p: new THREE.Vector3(x, y - 0.3, z), ext: false });
  }
  function sconce(x, y, z) {
    S.box(M.metalDark, 0.18, 0.42, 0.18, x, y, z, { r: 0.04 });
    S.box(M.lampExt, 0.2, 0.24, 0.2, x, y - 0.02, z, { r: 0.05 });
    fixtures.push({ p: new THREE.Vector3(x, y, z), ext: true });
  }

  /* ───────────── doors ───────────── */
  const leafCache = new Map();
  function doorLeaf(style, w, h, hinge) {
    const key = `${style}|${w}|${h}|${hinge}`;
    if (!leafCache.has(key)) {
      const b = new Batch(), hx = -hinge * (w / 2 - 0.13);
      if (style === 'glass') {
        for (const x of [-w / 2 + 0.035, w / 2 - 0.035]) b.box(M.metalDark, 0.07, h, 0.06, x, h / 2, 0);
        for (const y of [0.06, h - 0.04]) b.box(M.metalDark, w - 0.1, 0.09, 0.06, 0, y, 0);
        b.box(M.glass, w - 0.12, h - 0.18, 0.02, 0, h / 2, 0);
        for (const z of [-0.07, 0.07]) b.box(M.steel, 0.04, 0.6, 0.04, hx, 1.1, z, { r: 0.015 });
      } else if (style === 'rollup') {
        const n = Math.round(h / 0.22);
        for (let i = 0; i < n; i++) b.box(M.metalDark, w, h / n - 0.015, 0.07, 0, (i + 0.5) * h / n, 0, { r: 0.02 });
        b.box(M.yellow, w, 0.1, 0.1, 0, 0.05, 0);
      } else {
        const body = style === 'metal' ? M.charcoal : M.wood;
        b.box(body, w - 0.02, h - 0.02, 0.06, 0, h / 2, 0, { r: 0.008 });
        for (const z of [-0.036, 0.036]) {
          b.box(M.woodDark, w - 0.3, 0.75, 0.012, 0, 0.6, z, { r: 0.005 });
          b.box(M.woodDark, w - 0.3, 0.9, 0.012, 0, 1.6, z, { r: 0.005 });
          b.box(M.steel, 0.14, 0.035, 0.035, hx, 1.05, z * 2.1, { r: 0.012 });
          b.cyl(M.steel, 0.035, 0.035, 0.02, hx, 1.05, z * 1.3, { rx: Math.PI / 2 });
        }
      }
      leafCache.set(key, b.single());
    }
    return leafCache.get(key).clone();   // shares geometry
  }

  function addDoor({ axis, at, u, y, w, h = 2.3, kind = 'swing', style = 'wood',
                     hinge = -1, swing = 1, out = 1, inside = false }) {
    const holder = new THREE.Group(), pivot = new THREE.Group();
    holder.position.set(...P(axis, u, y, at));
    if (axis === 'z') holder.rotation.y = -Math.PI / 2;
    holder.add(pivot);
    let leaf, apply, u0 = u - w / 2, u1 = u + w / 2;

    if (kind === 'swing') {
      leaf = doorLeaf(style, w, h, hinge);
      pivot.position.x = hinge * w / 2;
      leaf.position.x = -hinge * w / 2;
      const angle = (axis === 'x' ? swing : -swing) * hinge * THREE.MathUtils.degToRad(100);
      apply = t => { pivot.rotation.y = angle * t; };
    } else if (kind === 'slide') {      // half fixed, half sliding
      leaf = doorLeaf(style, w / 2, h, -1);
      pivot.position.set(w / 4, 0, (axis === 'x' ? -out : out) * 0.08);
      wb(S, M.glass, axis, u - w / 2, u, y + 0.05, y + h - 0.05, at, 0.02);
      for (const q of [u - w / 2 + 0.03, u - 0.03]) wb(S, M.metalDark, axis, q - 0.03, q + 0.03, y, y + h, at, 0.07);
      wcol(axis, u - w / 2, u, y, y + h, at, 0.1);
      u0 = u;
      apply = t => { pivot.position.x = w / 4 - t * (w / 2 - 0.06); };
    } else {                            // roll-up
      leaf = doorLeaf('rollup', w, h, -1);
      pivot.position.y = h;
      leaf.position.y = -h;
      apply = t => { pivot.scale.y = 1 - 0.93 * t; };
    }
    pivot.add(leaf);

    const box = wcol(axis, u0, u1, y, y + h, at, 0.16);
    const door = { holder, box, closed: null, t: 0, target: 0, apply };
    door.toggle = () => { door.target = door.target ? 0 : 1; };
    for (const o of [holder, leaf]) {
      o.userData.interactive = 'door';
      o.userData.toggle = door.toggle;
      o.userData.door = door;
    }
    (inside ? interior : group).add(holder);
    doors.push(door);
  }

  /* ───────────── windows and walls with openings ───────────── */
  function windowUnit(axis, at, out, u, y0, w, h) {
    const u0 = u - w / 2, u1 = u + w / 2, y1 = y0 + h, n = at + out * 0.02;
    wb(S, M.metalDark, axis, u0, u1, y0, y0 + 0.07, n, 0.1);
    wb(S, M.metalDark, axis, u0, u1, y1 - 0.07, y1, n, 0.1);
    wb(S, M.metalDark, axis, u0, u0 + 0.07, y0, y1, n, 0.1);
    wb(S, M.metalDark, axis, u1 - 0.07, u1, y0, y1, n, 0.1);
    wb(S, M.metalDark, axis, u - 0.025, u + 0.025, y0, y1, n, 0.08);
    wb(S, M.metalDark, axis, u0, u1, y0 + h * 0.7, y0 + h * 0.7 + 0.045, n, 0.08);
    wb(S, M.glass, axis, u0 + 0.06, u1 - 0.06, y0 + 0.06, y1 - 0.06, n, 0.015);
    wb(S, M.stone, axis, u0 - 0.1, u1 + 0.1, y0 - 0.09, y0, at + out * 0.13, 0.22);   // sill
    wb(S, M.stone, axis, u0 - 0.08, u1 + 0.08, y1, y1 + 0.14, at + out * 0.12, 0.1);  // lintel
    wcol(axis, u0, u1, y0, y1, at, WT);
  }

  function wall({ axis, at, from, to, y, h, mat = M.plaster, inner = M.plaster, out = 1, t = WT, holes = [], B = S }) {
    const piece = (a, b, y0, y1) => {
      if (b - a < 0.02 || y1 - y0 < 0.02) return;
      wb(B, mat,   axis, a, b, y + y0, y + y1, at + out * t / 4, t / 2);
      wb(B, inner, axis, a, b, y + y0, y + y1, at - out * t / 4, t / 2);
      wcol(axis, a, b, y + y0, y + y1, at, t);
    };
    let cur = from;
    for (const o of [...holes].sort((a, b) => a.u - b.u)) {
      const a = o.u - o.w / 2, b = o.u + o.w / 2, sill = o.sill || 0;
      piece(cur, a, 0, h);
      piece(a, b, 0, sill);
      piece(a, b, sill + o.h, h);
      if (o.type === 'window') windowUnit(axis, at, out, o.u, y + sill, o.w, o.h);
      if (o.type === 'door') {
        const inside = B === I;
        addDoor({ axis, at, u: o.u, y, w: o.w, h: o.h, kind: o.kind, style: o.style,
                  hinge: o.hinge, swing: o.swing, out, inside });
        // jambs and head trim
        for (const q of [a, b]) wb(B, M.woodDark, axis, q - 0.04, q + 0.04, y, y + o.h, at, t + 0.04);
        wb(B, M.woodDark, axis, a, b, y + o.h, y + o.h + 0.07, at, t + 0.04);
      }
      cur = b;
    }
    piece(cur, to, 0, h);
  }

  /* ───────────── railings and parapets ───────────── */
  function rail(axis, at, u0, u1, y, h = 1.08) {
    wb(S, M.metalDark, axis, u0, u1, y + h - 0.05, y + h, at, 0.09);
    wb(S, M.metalDark, axis, u0, u1, y + 0.1, y + 0.14, at, 0.04);
    for (let u = u0 + 0.07; u < u1; u += 0.14) wb(S, M.metalDark, axis, u - 0.01, u + 0.01, y + 0.1, y + h - 0.04, at, 0.02);
    for (const u of [u0, u1]) wb(S, M.metalDark, axis, u - 0.035, u + 0.035, y, y + h, at, 0.07);
    wcol(axis, u0, u1, y, y + h, at, 0.1);
  }
  function parapet(axis, at, u0, u1, y, out, mat) {
    wb(S, mat, axis, u0, u1, y - 0.02, y + 0.55, at, 0.28);
    wb(S, M.stone, axis, u0 - 0.1, u1 + 0.1, y + 0.55, y + 0.67, at + out * 0.03, 0.42);
    rail(axis, at, u0, u1, y + 0.67, 0.5);
    wcol(axis, u0, u1, y, y + 0.67, at, 0.28);
  }

  /* ───────────── stairs: visible steps + smooth invisible ramp ───────────── */
  function flight(x0, x1, zLow, yLow, zHigh, yHigh, solid = false, B = S) {
    const dz = zHigh - zLow, dy = yHigh - yLow, n = Math.round(dy / 0.17);
    for (let i = 0; i < n; i++) {
      const z = zLow + dz * (i + 0.5) / n, top = yLow + dy * (i + 0.6) / n;
      const bottom = solid ? yLow : top - 0.26;
      B.box(M.concrete, x1 - x0, top - bottom, Math.abs(dz) / n + 0.01, (x0 + x1) / 2, (top + bottom) / 2, z);
      B.box(M.metalDark, x1 - x0, 0.02, 0.05, (x0 + x1) / 2, top + 0.005, z - Math.sign(dz) * Math.abs(dz) / n * 0.45);
    }
    const a = -Math.atan(dy / dz);
    const ramp = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, 0.08, Math.hypot(dz, dy)), hidden);
    ramp.position.set((x0 + x1) / 2, (yLow + yHigh) / 2 - 0.04 / Math.cos(a), (zLow + zHigh) / 2);
    ramp.rotation.x = a;
    addWalk(ramp);
    for (const x of [x0 + 0.08, x1 - 0.08])      // sloped handrails
      B.box(M.steel, 0.05, 0.05, Math.hypot(dz, dy), x, (yLow + yHigh) / 2 + 0.95, (zLow + zHigh) / 2, { rx: a });
  }

  /* ───────────── vegetation ───────────── */
  function leaves(mat, x, y, z, rx, ry, count, size) {
    for (let i = 0; i < count; i++) {
      const a = rand() * 6.283, v = rand() * 2 - 1, q = Math.cbrt(rand()), s = Math.sqrt(1 - v * v);
      const g = new THREE.PlaneGeometry(size, size);
      g.rotateX(rand() * 3 - 1.5); g.rotateY(rand() * 6.283);
      g.translate(x + Math.cos(a) * s * rx * q, y + v * ry * q, z + Math.sin(a) * s * rx * q);
      S.add(g, mat);
    }
  }
  function tree(x, y, z, h, r, mat = M.leaf) {
    S.cyl(M.bark, h * 0.022, h * 0.04, h * 0.65, x, y + h * 0.32, z, { seg: 8 });
    for (let i = 0; i < 4; i++) {
      const a = i * 1.57 + rand();
      S.cyl(M.bark, 0.025, 0.05, r * 1.1, x + Math.cos(a) * r * 0.3, y + h * 0.62, z + Math.sin(a) * r * 0.3,
        { seg: 5, rz: Math.cos(a) * -0.7, rx: Math.sin(a) * 0.7 });
    }
    leaves(mat, x, y + h * 0.78, z, r, r * 0.85, 90, r * 0.75);
    col(x - 0.15, y, z - 0.15, x + 0.15, y + 2, z + 0.15);
  }
  function planter(x0, z0, x1, z1, y, h = 0.5) {
    S.bx(M.stone, x0, y, z0, x1, y + h, z0 + 0.15);
    S.bx(M.stone, x0, y, z1 - 0.15, x1, y + h, z1);
    S.bx(M.stone, x0, y, z0 + 0.15, x0 + 0.15, y + h, z1 - 0.15);
    S.bx(M.stone, x1 - 0.15, y, z0 + 0.15, x1, y + h, z1 - 0.15);
    S.bx(M.soil, x0 + 0.15, y, z0 + 0.15, x1 - 0.15, y + h - 0.06, z1 - 0.15);
    const n = Math.ceil((x1 - x0) * (z1 - z0) * 0.9);
    for (let i = 0; i < n; i++)
      leaves(rand() < 0.12 ? M.leafRed : M.leaf,
        x0 + 0.35 + rand() * Math.max(0, x1 - x0 - 0.7), y + h + 0.18,
        z0 + 0.35 + rand() * Math.max(0, z1 - z0 - 0.7), 0.33, 0.25, 14, 0.34);
    col(x0, y, z0, x1, y + h + 0.3, z1);
  }
  function bench(x, y, z, alongX = true) {
    const b = (w, h, d, ox, oy, oz, m) => S.box(m, alongX ? w : d, h, alongX ? d : w,
      x + (alongX ? ox : oz), y + oy, z + (alongX ? oz : ox), { r: 0.02 });
    for (let i = 0; i < 4; i++) b(1.8, 0.05, 0.1, 0, 0.46, -0.18 + i * 0.12, M.wood);
    for (let i = 0; i < 3; i++) b(1.8, 0.09, 0.04, 0, 0.62 + i * 0.12, -0.26, M.wood);
    for (const s of [-0.8, 0.8]) { b(0.07, 0.46, 0.45, s, 0.23, 0, M.metalDark); b(0.07, 0.5, 0.05, s, 0.68, -0.26, M.metalDark); }
    col(x - (alongX ? 0.9 : 0.3), y, z - (alongX ? 0.3 : 0.9), x + (alongX ? 0.9 : 0.3), y + 0.9, z + (alongX ? 0.3 : 0.9));
  }

  /* ───────────── pickable props ───────────── */
  const protos = {};
  const PROTO = {
    crate: b => {
      b.box(M.wood, 0.55, 0.5, 0.55, 0, 0.25, 0, { r: 0.015 });
      for (const y of [0.04, 0.46]) for (const s of [-0.28, 0.28]) {
        b.box(M.woodDark, 0.58, 0.07, 0.03, 0, y, s); b.box(M.woodDark, 0.03, 0.07, 0.58, s, y, 0);
      }
    },
    carton: b => { b.box(M.cardboard, 0.45, 0.32, 0.36, 0, 0.16, 0, { r: 0.01 }); b.box(M.woodDark, 0.07, 0.005, 0.37, 0, 0.323, 0); },
    cone: b => {
      b.box(M.rubber, 0.42, 0.05, 0.42, 0, 0.025, 0, { r: 0.02 });
      b.cyl(M.orange, 0.035, 0.15, 0.65, 0, 0.37, 0, { seg: 16 });
      b.cyl(M.white, 0.081, 0.104, 0.13, 0, 0.4, 0, { seg: 16 });
    },
    extinguisher: b => {
      b.cyl(M.red, 0.11, 0.11, 0.48, 0, 0.24, 0, { seg: 16 });
      b.cyl(M.metalDark, 0.045, 0.06, 0.08, 0, 0.52, 0);
      b.box(M.metalDark, 0.16, 0.025, 0.04, 0.04, 0.58, 0);
      b.box(M.white, 0.1, 0.14, 0.005, 0, 0.27, 0.112);
    },
    barrel: b => {
      b.cyl(M.blue, 0.3, 0.3, 0.9, 0, 0.45, 0, { seg: 20 });
      for (const y of [0.03, 0.3, 0.6, 0.87]) b.cyl(M.metalDark, 0.315, 0.315, 0.04, 0, y, 0, { seg: 20 });
    },
    chair: b => {
      b.box(M.woodDark, 0.45, 0.06, 0.45, 0, 0.46, 0, { r: 0.02 });
      for (const x of [-0.19, 0.19]) for (const z of [-0.19, 0.19]) b.box(M.woodDark, 0.045, 0.45, 0.045, x, 0.225, z);
      for (const x of [-0.19, 0.19]) b.box(M.woodDark, 0.045, 0.5, 0.045, x, 0.73, -0.2);
      b.box(M.woodDark, 0.45, 0.16, 0.035, 0, 0.88, -0.2, { r: 0.012 });
    },
    toolbox: b => {
      b.box(M.red, 0.5, 0.2, 0.24, 0, 0.1, 0, { r: 0.025 });
      b.box(M.metalDark, 0.3, 0.03, 0.04, 0, 0.29, 0, { r: 0.01 });
      for (const x of [-0.14, 0.14]) b.box(M.metalDark, 0.03, 0.09, 0.04, x, 0.24, 0);
    },
    pot: b => {
      b.cyl(M.charcoal, 0.2, 0.14, 0.36, 0, 0.18, 0, { seg: 14 });
      for (let i = 0; i < 9; i++) {
        const g = new THREE.PlaneGeometry(0.45, 0.45);
        g.rotateY(i * 0.7); g.translate(Math.sin(i * 2.4) * 0.1, 0.5 + (i % 3) * 0.13, Math.cos(i * 2.4) * 0.1);
        b.add(g, M.leaf);
      }
    }
  };
  function pick(type, x, y, z, ry = 0, indoor = true) {
    if (!protos[type]) { const b = new Batch(); PROTO[type](b); protos[type] = b.single(); }
    const m = protos[type].clone();
    m.name = type;
    m.position.set(x, y + 0.01, z);
    m.rotation.y = ry;
    m.userData = { pickable: true, type, indoor };
    pickables.push(m);
  }

  /* ═════════════ 1. FACADE (L1–L5) ═════════════ */
  // bays: [position, 'W' window | 'B' balcony, optional width]
  const EDGES = [
    { axis: 'x', at: 19,  a: -24, b: -10, out: 1,  mat: M.brick,
      bays: [[-22.3,'W'], [-19.7,'W'], [-17,'W',1.2], [-14.6,'B'], [-11.6,'W',1.4]] },
    { axis: 'z', at: -10, a: -3,  b: 19,  out: 1,  mat: M.brick, court: true,
      bays: [[-0.6,'W'], [2.6,'B'], [6,'W'], [10.3,'W'], [13.5,'B'], [17,'W']] },
    { axis: 'x', at: -3,  a: -10, b: 10,  out: 1,  mat: M.panel, court: true,
      bays: [[-8,'W'], [-5.3,'B'], [-1.5,'B'], [1.8,'W'], [5.3,'B'], [8.2,'W']] },
    { axis: 'z', at: 10,  a: -3,  b: 15,  out: -1, mat: M.panel, court: true,
      bays: [[-1,'W'], [2.5,'B'], [8,'W'], [11.5,'B']] },
    { axis: 'x', at: 15,  a: 10,  b: 24,  out: 1,  mat: M.brick,
      bays: [[12.9,'B'], [17,'W',1.2], [21,'B']] },
    { axis: 'z', at: 24,  a: -19, b: 15,  out: 1,  mat: M.brick,
      bays: [[-16,'W'], [-12,'W'], [-7,'W'], [-3.5,'B'], [1,'W'], [4.5,'B'], [9,'W'], [12.5,'W']] },
    { axis: 'x', at: -19, a: -24, b: 24,  out: -1, mat: M.brickDark,
      bays: [-21,-15.5,-12,-2.5,1,5,8.5,12.5,16,21].map(u => [u, 'W']) },
    { axis: 'z', at: -24, a: -19, b: 19,  out: -1, mat: M.brick,
      bays: [[-16,'W'], [-12,'W'], [-6.5,'W'], [-2,'B'], [3,'W'], [7,'B'], [12.5,'W'], [16.5,'W']] }
  ];

  for (let L = 1; L <= 5; L++) {
    const y = LV[L], h = LV[L + 1] - y - 0.25;
    EDGES.forEach((e, ei) => {
      const holes = e.bays.map(([u, k, w]) => k === 'B'
        ? { u, w: 2.2, h: 2.4 }
        : { u, w: w || 1.6, h: 1.8, sill: 0.75, type: 'window' });
      // Top residential floor steps to a lighter / charcoal crown
      const mat = L === 5 ? (e.mat === M.panel ? M.charcoal : M.panel) : e.mat;
      wall({ axis: e.axis, at: e.at, from: e.a, to: e.b, y, h, mat, out: e.out, holes });

      // floor band / ledge
      wb(S, L === 1 || L === 5 ? M.stone : M.charcoal, e.axis, e.a - 0.2, e.b + 0.2,
        y - (L === 1 ? 0.45 : 0.28), y - 0.005, e.at + e.out * 0.1, L === 1 || L === 5 ? 0.42 : 0.3);

      e.bays.forEach(([u, k]) => {
        if (k !== 'B') {
          // wall-mounted AC sleeve below some rear windows
          if (ei === 6 && rand() < 0.5) wb(S, M.steel, e.axis, u - 0.4, u + 0.4, y + 0.2, y + 0.6, e.at + e.out * 0.27, 0.24);
          return;
        }
        addDoor({ axis: e.axis, at: e.at, u, y, w: 2.2, h: 2.4, kind: 'slide', style: 'glass', out: e.out });
        // accent panels framing each balcony stack
        for (const s of [-1.32, 1.32])
          wb(S, e.mat === M.panel ? M.brick : M.panel, e.axis, u + s - 0.2, u + s + 0.2, y, y + h, e.at + e.out * 0.18, 0.08);
        if (e.court && L === 1) return;          // patio doors onto the courtyard
        const n0 = e.at + e.out * 0.15, n1 = e.at + e.out * 1.55;
        const lo = Math.min(n0, n1), hi = Math.max(n0, n1);
        wb(S, M.concrete, e.axis, u - 1.55, u + 1.55, y - 0.2, y, (lo + hi) / 2, hi - lo);
        wb(S, M.metalDark, e.axis, u - 1.57, u + 1.57, y - 0.23, y - 0.14, n1, 0.06);
        const r0 = P(e.axis, u - 1.5, 0, lo), r1 = P(e.axis, u + 1.5, 0, hi);
        walkRect(Math.min(r0[0], r1[0]), Math.min(r0[2], r1[2]), Math.max(r0[0], r1[0]), Math.max(r0[2], r1[2]), y + 0.008);
        rail(e.axis, n1 - e.out * 0.05, u - 1.5, u + 1.5, y);
        const side = e.axis === 'x' ? 'z' : 'x';
        for (const s of [-1.5, 1.5]) rail(side, u + s, lo, hi, y);
        if (rand() < 0.45) { const q = P(e.axis, u + 1.1, y, e.at + e.out * 1.0); pick('pot', q[0], q[1], q[2], 0, false); }
      });
    });
    // corner piers give the massing depth
    for (const [x, z] of [[-24,19],[-10,19],[-10,-3],[10,-3],[10,15],[24,15],[24,-19],[-24,-19]])
      S.box(L === 5 ? M.stone : M.brickDark, 0.55, h + 0.25, 0.55, x, y + h / 2, z, { r: 0.04 });
  }

  /* ═════════════ 2. SLABS L1–L6 ═════════════ */
  for (let L = 1; L <= 6; L++) {
    const y = LV[L], top = L === 6 ? M.pavers : M.wood;
    slab(y, -24, -19, -10, 19, top);
    slab(y, -10, -19, -9.5, -3, top);
    slab(y, -4.5, -19, 10, -3, top);
    slab(y, -9.5, -13, -4.5, -3, top);        // stair hole is z[-19,-13]
    slab(y, 10, -19, 24, 15, top);
  }

  /* ═════════════ 3. CORRIDORS, APARTMENTS, FURNITURE ═════════════ */
  function furnish(unit, y, H) {
    const { x0, x1, z0, z1, door, level } = unit;
    const ax = door[1] === 'x';
    const W = ax ? z1 - z0 : x1 - x0, D = ax ? x1 - x0 : z1 - z0;
    const at = (a, d) => door === '+x' ? [x1 - d, z0 + a] : door === '-x' ? [x0 + d, z0 + a]
                       : door === '+z' ? [x0 + a, z1 - d] : [x0 + a, z0 + d];
    // box by local centre (a across, d deep)
    const f = (mat, a, d, sa, sd, yb, h, r = 0.02) => {
      const [x, z] = at(a, d);
      I.box(mat, ax ? sd : sa, h, ax ? sa : sd, x, y + yb + h / 2, z, { r });
    };
    const fc = (a, d, sa, sd, h) => {
      const [x, z] = at(a, d), sx = ax ? sd : sa, sz = ax ? sa : sd;
      col(x - sx / 2, y, z - sz / 2, x + sx / 2, y + h, z + sz / 2);
    };

    // bathroom (near-left), open doorway
    f(M.tile, 1.1, 1.15, 1.95, 2.0, 0, 0.015, 0);
    f(M.plaster, 2.15, 0.45, 0.1, 0.6, 0, H, 0);   fc(2.15, 0.45, 0.1, 0.6, H);
    f(M.plaster, 2.15, 2.0, 0.1, 0.6, 0, H, 0);    fc(2.15, 2.0, 0.1, 0.6, H);
    f(M.plaster, 2.15, 1.22, 0.1, 0.95, 2.15, H - 2.15, 0);
    f(M.plaster, 1.12, 2.32, 2.16, 0.1, 0, H, 0);  fc(1.12, 2.32, 2.16, 0.1, H);
    f(M.white, 0.55, 0.45, 0.65, 0.4, 0, 0.42, 0.14);  f(M.white, 0.28, 0.45, 0.18, 0.45, 0.4, 0.4, 0.05);
    f(M.woodDark, 0.45, 1.6, 0.55, 0.9, 0, 0.8);       f(M.white, 0.45, 1.6, 0.6, 0.95, 0.8, 0.08);
    f(M.steel, 0.17, 1.6, 0.04, 0.7, 1.15, 0.8);

    // kitchen run (right wall)
    f(M.charcoal, W - 0.48, 1.55, 0.62, 2.3, 0, 0.86);  f(M.stone, W - 0.5, 1.55, 0.68, 2.35, 0.86, 0.06, 0.01);
    f(M.white, W - 0.36, 1.55, 0.36, 2.3, 1.55, 0.7);
    f(M.steel, W - 0.5, 2.05, 0.5, 0.55, 0.92, 0.015);  f(M.metalDark, W - 0.5, 1.0, 0.5, 0.6, 0.92, 0.015);
    f(M.steel, W - 0.52, 3.08, 0.68, 0.66, 0, 1.9, 0.04);
    f(M.metalDark, W - 0.89, 2.86, 0.03, 0.04, 0.9, 0.7);
    fc(W - 0.5, 1.85, 0.7, 3.1, 1.0);

    // dining table
    f(M.wood, W - 2.0, 1.7, 0.9, 1.2, 0.72, 0.05);
    f(M.metalDark, W - 2.0, 1.7, 0.09, 0.09, 0, 0.72);
    f(M.metalDark, W - 2.0, 1.7, 0.5, 0.5, 0, 0.03);
    fc(W - 2.0, 1.7, 0.9, 1.2, 0.77);

    // bed, nightstand, wardrobe (left wall, far end)
    f(M.woodDark, 1.25, D - 1.45, 2.15, 1.7, 0, 0.32);
    f(M.linen, 1.3, D - 1.45, 2.0, 1.6, 0.32, 0.24, 0.1);
    f(M.fabricBlue, 1.65, D - 1.45, 1.3, 1.66, 0.5, 0.09, 0.04);
    f(M.linen, 0.6, D - 1.85, 0.42, 0.6, 0.56, 0.13, 0.06);
    f(M.linen, 0.6, D - 1.05, 0.42, 0.6, 0.56, 0.13, 0.06);
    f(M.woodDark, 0.19, D - 1.45, 0.1, 1.8, 0, 1.1);
    fc(1.25, D - 1.45, 2.15, 1.7, 0.6);
    f(M.woodDark, 0.45, D - 0.38, 0.5, 0.42, 0, 0.5);
    f(M.lamp, 0.45, D - 0.38, 0.22, 0.22, 0.72, 0.25, 0.08);
    f(M.metalDark, 0.45, D - 0.38, 0.04, 0.04, 0.5, 0.22);
    f(M.white, 0.45, 2.85, 0.6, 0.9, 0, 2.2);  fc(0.45, 2.85, 0.6, 0.9, 2.2);

    // living area: rug, sofa, coffee table, TV
    const sofaMat = rand() < 0.5 ? M.fabric : M.fabricBlue;
    f(M.carpet, W - 1.7, D - 1.45, 2.2, 2.2, 0.005, 0.012, 0);
    f(sofaMat, W - 2.8, D - 1.45, 0.85, 1.9, 0.08, 0.36, 0.1);
    f(sofaMat, W - 3.13, D - 1.45, 0.25, 1.9, 0.4, 0.5, 0.1);
    for (const s of [-0.9, 0.9]) f(sofaMat, W - 2.8, D - 1.45 + s, 0.85, 0.2, 0.4, 0.24, 0.08);
    fc(W - 2.85, D - 1.45, 0.85, 2.0, 0.85);
    f(M.wood, W - 1.7, D - 1.45, 0.55, 0.95, 0.36, 0.05);
    f(M.metalDark, W - 1.7, D - 1.45, 0.4, 0.75, 0, 0.36);
    f(M.woodDark, W - 0.4, D - 1.45, 0.45, 1.7, 0, 0.45);
    f(M.metalDark, W - 0.24, D - 1.45, 0.06, 1.35, 0.85, 0.78);
    f(M.screen, W - 0.28, D - 1.45, 0.02, 1.27, 0.89, 0.7, 0);
    // framed art
    f(M.woodDark, W - 0.18, 4.0, 0.04, 0.7, 1.3, 0.9);
    f(sofaMat, W - 0.21, 4.0, 0.02, 0.6, 1.35, 0.8, 0);

    let [x, z] = at(W / 2, D / 2);
    lamp(x, y + H - 0.03, z, 0.7, 0.7);
    [x, z] = at(W - 2.0, 0.75);
    pick('chair', x, y, z, ax ? (door === '+x' ? -Math.PI / 2 : Math.PI / 2) : (door === '+z' ? Math.PI : 0));
    if (rand() < 0.4) { [x, z] = at(2.75, D - 0.6); pick('pot', x, y, z); }
    if (rand() < 0.3 && level > 0) { [x, z] = at(2.8, 2.9); pick('carton', x, y, z, rand() * 3); }
  }

  // unit table: [x0, x1, z0, z1, doorSide, doorPosition]
  const UNITS = [
    [-24,-18,-19,-9,'+x',-10], [-24,-18,-9,0.5,'+x',-4.2], [-24,-18,0.5,10,'+x',5.2], [-24,-18,10,19,'+x',14.5],
    [-16,-10,-3,8,'-x',2.5],   [-16,-10,8,19,'-x',13.5],
    [10,16,-3,6,'+x',1.5],     [10,16,6,15,'+x',10.5],
    [18,24,-19,-9,'-x',-10],   [18,24,-9,-1,'-x',-5],      [18,24,-1,7,'-x',3],            [18,24,7,15,'-x',11],
    [-18,-9.5,-19,-11,'+z',-13.7], [-4.5,3,-19,-11,'+z',-0.7], [3,10.5,-19,-11,'+z',6.7], [10.5,18,-19,-11,'+z',14.2],
    [-10,-3.33,-9,-3,'-z',-6.7],   [-3.33,3.33,-9,-3,'-z',0],   [3.33,10,-9,-3,'-z',6.7]
  ];
  const doorHole = (u, swing, extra = {}) => ({ u, w: 1.1, h: 2.3, type: 'door', swing, ...extra });

  for (let L = 1; L <= 5; L++) {
    const y = LV[L], H = LV[L + 1] - y - 0.25;
    const holesOn = (side, coord) => UNITS
      .filter(u => u[4] === side && (side === '+x' ? u[1] : side === '-x' ? u[0] : side === '+z' ? u[3] : u[2]) === coord)
      .map(u => doorHole(u[5], side[0] === '+' ? -1 : 1));   // swing into the unit
    const iw = (axis, at, from, to, holes = []) => wall({ axis, at, from, to, y, h: H, t: 0.16, holes, B: I });

    iw('z', -18, -19, 19, holesOn('+x', -18));
    iw('z', -16, -9, 19, [...holesOn('-x', -16), doorHole(-6, 1)]);    // + laundry
    iw('z', 16, -9, 15, [...holesOn('+x', 16), doorHole(-6, -1)]);
    iw('z', 18, -19, 15, holesOn('-x', 18));
    iw('x', -11, -18, 18, [...holesOn('+z', -11), doorHole(-7, -1, { style: 'metal', w: 1.2 })]);
    iw('x', -9, -16, 16, holesOn('-z', -9));
    for (const z of [-9, 0.5, 10]) iw('x', z, -24, -18);
    for (const x of [3, 10.5]) iw('z', x, -19, -11);
    for (const x of [-10, -3.33, 3.33, 10]) iw('z', x, -9, -3);
    iw('x', -3, -16, -10); iw('x', 8, -16, -10);
    iw('x', -3, 10, 16);   iw('x', 6, 10, 16);
    for (const z of [-9, -1, 7]) iw('x', z, 18, 24);

    // corridor finishes, lights, safety kit
    I.bx(M.carpet, -18, y + 0.008, -9, -16, y + 0.022, 19);
    I.bx(M.carpet, -18, y + 0.008, -11, 18, y + 0.022, -9);
    I.bx(M.carpet, 16, y + 0.008, -9, 18, y + 0.022, 15);
    for (const z of [-4, 4, 13]) lamp(-17, y + H - 0.03, z);
    for (const x of [-12, -2, 8]) lamp(x, y + H - 0.03, -10);
    for (const z of [-2, 8]) lamp(17, y + H - 0.03, z);
    pick('extinguisher', -17.75, y, 8.5);
    pick('extinguisher', 4.5, y, -9.3);

    // laundry rooms
    for (const [lx, dir] of [[-10.6, 1], [10.6, -1]]) {
      I.bx(M.tile, Math.min(lx - 0.4, lx + dir * 0.4), y + 0.01, -8.8, Math.max(lx - 0.4, lx + dir * 0.4), y + 0.02, -3.2);
      for (let i = 0; i < 4; i++) {
        const z = -8.2 + i * 1.1;
        I.box(M.white, 0.75, 0.95, 0.8, lx, y + 0.48, z, { r: 0.05 });
        I.cyl(M.steel, 0.27, 0.27, 0.05, lx - dir * 0.39, y + 0.48, z, { rz: Math.PI / 2, seg: 20 });
        I.cyl(M.glass, 0.2, 0.2, 0.06, lx - dir * 0.4, y + 0.48, z, { rz: Math.PI / 2, seg: 20 });
      }
      col(lx - 0.4, y, -8.65, lx + 0.4, y + 1, -4.45);
      lamp(lx - dir * 2.4, y + H - 0.03, -6);
      pick('carton', lx - dir * 3, y, -4, 0.4);
    }

    for (const [x0, x1, z0, z1, door] of UNITS) furnish({ x0, x1, z0, z1, door, level: L }, y, H);
  }

  /* ═════════════ 4. STAIR CORE (all levels) ═════════════ */
  for (let L = 0; L <= 6; L++) {
    const y = LV[L], H = LV[L + 1] - y;
    for (const x of [-9.5, -4.5])
      wall({ axis: 'z', at: x, from: -19, to: -11, y, h: H, t: 0.16, mat: M.concrete, inner: M.concrete });
    if (L === 0 || L === 6)
      wall({ axis: 'x', at: -11, from: -9.5, to: -4.5, y, h: H - 0.25, t: 0.2,
             holes: [doorHole(-7, -1, { style: 'metal', w: 1.2 })] });
    flight(-9.35, -7.1, -13, y, -17, y + H / 2);
    flight(-6.9, -4.65, -17, y + H / 2, -13, y + H);
    S.bx(M.concrete, -9.4, y + H / 2 - 0.2, -18.85, -4.6, y + H / 2, -17);
    walkRect(-9.4, -18.85, -4.6, -17, y + H / 2);
    S.bx(M.plaster, -7.06, y, -17, -6.94, y + H, -13.05);                // spine wall
    lamp(-7, y + H - 0.32, -12, 0.8, 0.3);
    pick('extinguisher', -9.15, y + 0.01, -11.45);
  }
  col(-7.08, 0, -17, -6.92, 26, -13.05);
  col(-6.9, 0, -14.8, -4.6, 1.9, -13);       // no walking under flight B at ground
  rail('x', -13.05, -9.4, -7.05, LV[7]);     // roof-level guard

  /* ═════════════ 5. PODIUM / GROUND FLOOR ═════════════ */
  slab(0.02, -24, -19, -10, 19, M.tile);
  slab(0.02, -10, -19, 10, 19, M.concrete);
  slab(0.02, 10, -19, 24, 15, M.wood);
  const GH = LV[1] - 0.25;
  const win = (u, w) => ({ u, w, h: 2.6, sill: 0.55, type: 'window' });
  const gw = (axis, at, from, to, out, holes, mat = M.stone) => wall({ axis, at, from, to, y: 0, h: GH, out, holes, mat });

  gw('x', 19, -24, -10, 1, [win(-21.4, 3.2),
    doorHole(-17.6, 1, { style: 'glass', w: 1.2, h: 2.8, hinge: -1 }),
    doorHole(-16.4, 1, { style: 'glass', w: 1.2, h: 2.8, hinge: 1 }), win(-12.8, 3.2)]);
  gw('x', 19, -10, 4.5, 1, [{ u: -2.5, w: 8, h: 3.2, type: 'door', kind: 'rollup' }], M.charcoal);
  gw('x', 19, 9.5, 10, 1, []);
  gw('z', 10, 15, 19, 1, []);
  gw('x', 15, 10, 24, 1, [win(12, 2.4), doorHole(15, 1, { style: 'glass', w: 1.3, h: 2.8 }), win(18.2, 3), win(21.8, 2.6)]);
  gw('z', 24, -19, 15, 1, [-15, -9, -3, 3, 9].map(u => win(u, 3)));
  gw('z', -24, -19, 19, -1, [-15, -8, 2, 8, 14].map(u => win(u, 3)));
  gw('x', -19, -24, 24, -1, [doorHole(7, -1, { style: 'metal' }), { u: -17, w: 2, h: 1.2, sill: 1.6, type: 'window' },
    { u: 17, w: 2, h: 1.2, sill: 1.6, type: 'window' }]);
  gw('z', -10, -19, 19, -1, [doorHole(8, -1, { style: 'metal' })], M.concrete);
  gw('z', 10, -19, 15, 1, [doorHole(5, 1, { style: 'metal' })], M.concrete);
  gw('x', -3, -24, -10, 1, [doorHole(-13, -1)], M.plaster);

  // stone plinth and pilasters along the street elevations
  for (const x of [-23.6, -19, -15, -10.3, 4.2]) S.box(M.stone, 0.6, GH, 0.45, x, GH / 2, 19.12, { r: 0.05 });
  for (const x of [10.4, 16.6, 23.6]) S.box(M.stone, 0.6, GH, 0.45, x, GH / 2, 15.12, { r: 0.05 });
  // entrance and garage canopies
  for (const [x, z, w] of [[-17, 19, 5], [-2.5, 19, 9], [15, 15, 3.5]]) {
    S.box(M.metalDark, w, 0.18, 1.7, x, 3.4, z + 0.9, { r: 0.05 });
    S.box(M.wood, w - 0.2, 0.04, 1.55, x, 3.29, z + 0.9);
    for (const s of [-w / 3, w / 3]) {
      S.box(M.metalDark, 0.05, 0.05, 1.5, x + s, 3.78, z + 0.8, { rx: 0.42 });
      S.box(M.lampExt, 0.35, 0.03, 0.35, x + s, 3.26, z + 1.0);
      fixtures.push({ p: new THREE.Vector3(x + s, 3.0, z + 1.1), ext: true });
    }
  }
  for (const x of [-19, -15, 4.2]) sconce(x, 2.5, 19.45);

  if (signText) {
    const c = document.createElement('canvas'); c.width = 1024; c.height = 128;
    const g = c.getContext('2d');
    g.fillStyle = '#222528'; g.fillRect(0, 0, 1024, 128);
    g.fillStyle = '#f1ead9'; g.font = 'bold 56px Georgia'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(signText, 512, 66, 980);
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(4.8, 0.6), new THREE.MeshStandardMaterial({ map: tex }));
    sign.position.set(-17, 3.8, 19.3); group.add(sign);
  }

  /* lobby: reception, mailboxes, lounge */
  I.box(M.woodDark, 0.8, 1.05, 3.4, -21.3, 0.55, 9, { r: 0.05 });
  I.box(M.stone, 1.0, 0.07, 3.6, -21.3, 1.11, 9, { r: 0.02 });
  col(-21.8, 0, 7.2, -20.8, 1.15, 10.8);
  I.box(M.metalDark, 0.05, 0.4, 0.65, -21.4, 1.45, 8.5); I.box(M.screen, 0.02, 0.34, 0.58, -21.44, 1.45, 8.5);
  pick('chair', -22.5, 0.02, 9, Math.PI / 2);
  for (let i = 0; i < 12; i++) for (let j = 0; j < 4; j++)
    I.box(M.steel, 0.06, 0.28, 0.38, -10.2, 0.75 + j * 0.3, 11 + i * 0.4, { r: 0.008 });
  for (const [x, z] of [[-13, 15], [-13, 3], [-21, 15]]) {
    I.box(M.carpet, 3.6, 0.015, 3.2, x, 0.04, z);
    I.box(M.fabricBlue, 0.9, 0.4, 2.2, x + 1.2, 0.28, z, { r: 0.12 });
    I.box(M.fabricBlue, 0.28, 0.55, 2.2, x + 1.55, 0.68, z, { r: 0.1 });
    I.box(M.wood, 0.8, 0.08, 1.2, x - 0.2, 0.42, z, { r: 0.02 });
    I.box(M.metalDark, 0.55, 0.38, 0.9, x - 0.2, 0.2, z);
    col(x + 0.75, 0, z - 1.1, x + 1.7, 0.95, z + 1.1);
    col(x - 0.6, 0, z - 0.6, x + 0.2, 0.46, z + 0.6);
    pick('chair', x - 1.4, 0.02, z, Math.PI / 2);
    pick('pot', x + 1.3, 0.02, z + 1.5);
  }
  /* rear amenity room: fitness kit + parcel shelving */
  for (let i = 0; i < 4; i++) {
    const x = -22 + i * 2.6;
    I.box(M.metalDark, 0.9, 0.2, 2.0, x, 0.13, -15, { r: 0.06 });
    I.box(M.rubber, 0.62, 0.03, 1.8, x, 0.25, -15);
    for (const s of [-0.4, 0.4]) I.box(M.steel, 0.06, 1.2, 0.06, x + s, 0.8, -15.85, { rx: 0.15 });
    I.box(M.screen, 0.55, 0.32, 0.06, x, 1.45, -15.95, { rx: -0.3 });
    col(x - 0.45, 0, -16, x + 0.45, 1.5, -14);
  }
  for (let j = 0; j < 4; j++) I.box(M.steel, 0.55, 0.04, 4, -10.45, 0.4 + j * 0.55, -9);
  for (const z of [-11, -9, -7]) I.box(M.steel, 0.55, 2.2, 0.05, -10.45, 1.1, z);
  for (let i = 0; i < 9; i++) I.box(M.cardboard, 0.4, 0.28, 0.45, -10.45, 0.57 + (i % 3) * 0.55, -10.6 + i * 0.42, { r: 0.01 });
  col(-10.75, 0, -11, -10.15, 2.2, -7);
  pick('carton', -11.5, 0.02, -8); pick('toolbox', -11.5, 0.02, -5);
  for (const x of [-21, -17, -13]) for (const z of [-13, -6, 2, 10, 16]) lamp(x, GH - 0.03, z, 1.4, 0.35);

  /* leasing office / co-working */
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
    const x = 13.5 + i * 4, z = -13 + j * 7;
    I.box(M.wood, 1.7, 0.05, 0.85, x, 0.76, z, { r: 0.015 });
    for (const s of [-0.78, 0.78]) I.box(M.metalDark, 0.06, 0.74, 0.75, x + s, 0.38, z);
    I.box(M.metalDark, 0.7, 0.42, 0.05, x, 1.1, z - 0.2);
    I.box(M.screen, 0.64, 0.36, 0.015, x, 1.1, z - 0.17);
    I.box(M.metalDark, 0.3, 0.02, 0.2, x, 0.8, z - 0.2);
    I.box(M.charcoal, 0.45, 0.02, 0.18, x, 0.8, z + 0.15);
    col(x - 0.85, 0, z - 0.43, x + 0.85, 0.8, z + 0.43);
    pick('chair', x, 0.02, z + 0.8, Math.PI);
    lamp(x, GH - 0.03, z, 1.4, 0.35);
  }
  pick('extinguisher', 23.6, 0.02, 12); pick('pot', 11, 0.02, 14);

  /* garage: columns, stripes, cars, clutter */
  function car(x, z, paint, ry = 0) {
    const c = Math.cos(ry), s = Math.sin(ry);
    const b = (m, w, h, d, ox, oy, oz, r = 0.05) =>
      S.box(m, w, h, d, x + ox * c + oz * s, oy, z - ox * s + oz * c, { r, ry });
    b(paint, 1.85, 0.55, 4.3, 0, 0.66, 0, 0.22);
    b(paint, 1.7, 0.12, 2.0, 0, 1.52, -0.25, 0.06);
    b(M.glass, 1.68, 0.55, 2.2, 0, 1.18, -0.25, 0.25);
    b(M.metalDark, 1.6, 0.25, 1.7, 0, 0.98, -0.25);
    for (const ox of [-0.62, 0.62]) {
      b(M.lamp, 0.4, 0.13, 0.05, ox, 0.74, 2.14, 0.02);
      b(M.red, 0.4, 0.13, 0.05, ox, 0.78, -2.14, 0.02);
    }
    for (const ox of [-0.85, 0.85]) for (const oz of [-1.4, 1.4]) {
      const g = new THREE.CylinderGeometry(0.36, 0.36, 0.26, 20); g.rotateZ(Math.PI / 2);
      const hub = new THREE.CylinderGeometry(0.2, 0.2, 0.28, 12); hub.rotateZ(Math.PI / 2);
      for (const [geo, m] of [[g, M.rubber], [hub, M.silver]]) {
        geo.rotateY(ry); geo.translate(x + ox * c + oz * s, 0.37, z - ox * s + oz * c); S.add(geo, m);
      }
    }
    const hx = Math.abs(c) * 0.95 + Math.abs(s) * 2.2, hz = Math.abs(s) * 0.95 + Math.abs(c) * 2.2;
    col(x - hx, 0, z - hz, x + hx, 1.55, z + hz);
  }
  for (const x of [-3.5, 3.5]) for (const z of [-9, 0, 9]) {
    S.box(M.concrete, 0.55, GH, 0.55, x, GH / 2, z, { r: 0.04 });
    S.box(M.yellow, 0.58, 0.9, 0.58, x, 0.45, z, { r: 0.04 });
    col(x - 0.28, 0, z - 0.28, x + 0.28, GH, z + 0.28);
  }
  for (let z = -9; z <= 9; z += 3) { S.bx(M.white, 4.2, 0.03, z, 9.6, 0.036, z + 0.1); S.bx(M.white, -9.6, 0.03, z, -4.2, 0.036, z + 0.1); }
  car(7, -7.5, M.blue, Math.PI / 2); car(7, -1.5, M.silver, -Math.PI / 2);
  car(-7, 1.5, M.red, Math.PI / 2);  car(-7, 7.5, M.white, -Math.PI / 2);
  for (const x of [-5.5, 0, 6]) for (const z of [-7, 4]) lamp(x, GH - 0.05, z, 1.4, 0.2);
  for (const z of [-12, -5]) for (const y of [3.4, 3.65]) S.cyl(y > 3.5 ? M.red : M.steel, 0.07, 0.07, 19, 0, y, z, { rz: Math.PI / 2 });
  pick('barrel', 8.8, 0.02, -17.8); pick('barrel', 8.0, 0.02, -17.9); pick('crate', 5.5, 0.02, -17.5, 0.3);
  pick('toolbox', 4.8, 0.02, -17.5); pick('cone', -6.8, 0.02, 16.5); pick('cone', 2.0, 0.02, 16.5);

  /* ═════════════ 6. FRONT STAIR AND COURTYARD ═════════════ */
  flight(4.6, 9.4, 19, 0, 11, LV[1], true);
  for (const x of [4.5, 9.5]) {
    gw('z', x, 11, 19, x < 5 ? 1 : -1, []);
    rail('z', x, 11, 19, LV[1]);
    S.bx(M.stone, x - 0.22, GH, 11, x + 0.22, LV[1] + 0.1, 19.1);
  }
  gw('x', 11, 4.5, 9.5, 1, []);
  col(7.0, 0, 11.2, 7.01, 0.1, 19);    // (thin seam guard under stair)

  const Y = LV[1];
  slab(Y, -10, -3, 4.5, 19, M.pavers);
  slab(Y, 4.5, -3, 9.5, 11, M.pavers);
  slab(Y, 9.5, -3, 10, 19, M.pavers);
  S.bx(M.stone, -10, Y - 0.55, 18.9, 4.5, Y + 0.12, 19.3);
  rail('x', 18.95, -10, 4.5, Y + 0.1);
  rail('x', 18.95, 9.5, 10, Y);
  rail('z', 10, 15, 19, Y);
  S.bx(M.tile, -1.4, Y + 0.008, -2.8, 1.4, Y + 0.02, 18.6);             // central walk
  S.bx(M.tile, -8, Y + 0.008, 6.4, 8, Y + 0.021, 8.4);                  // cross walk
  planter(-8.2, 9.5, -2.4, 13.2, Y); planter(-8.2, 14.6, -2.4, 17.8, Y);
  planter(-8.2, 1.2, -2.4, 5.4, Y);  planter(2.4, 1.2, 8.2, 5.4, Y);
  planter(2.2, 14, 3.8, 18, Y);      planter(-8.2, -1.8, -4, -0.2, Y, 0.35);
  planter(4, -1.8, 8.2, -0.2, Y, 0.35);
  for (const [x, z, m] of [[-6.5, 11.3, M.leafRed], [-4, 16.2, M.leaf], [-5, 3.2, M.leaf], [5.5, 3.3, M.leafRed], [3, 16, M.leaf]])
    tree(x, Y + 0.45, z, 3.6, 1.25, m);
  bench(-5.2, Y, 8.9); bench(5.2, Y, 9.2); bench(2.1, Y, 11.5, false);
  for (const z of [0, 5.9, 9, 14, 17.5]) for (const x of [-1.6, 1.6]) {
    S.cyl(M.metalDark, 0.06, 0.07, 0.7, x, Y + 0.35, z);
    S.cyl(M.lampExt, 0.07, 0.07, 0.12, x, Y + 0.76, z);
    S.cyl(M.metalDark, 0.11, 0.11, 0.04, x, Y + 0.84, z);
    col(x - 0.07, Y, z - 0.07, x + 0.07, Y + 0.86, z + 0.07);
    if (z === 5.9 || z === 14) fixtures.push({ p: new THREE.Vector3(x, Y + 1, z), ext: true });
  }
  pick('chair', 6, Y, 12.5, -1, false); pick('chair', 7.5, Y, 13, -2, false);
  S.cyl(M.white, 0.55, 0.55, 0.04, 6.8, Y + 0.73, 13.5, { seg: 24 });
  S.cyl(M.metalDark, 0.04, 0.04, 0.72, 6.8, Y + 0.36, 13.5);
  col(6.25, Y, 12.95, 7.35, Y + 0.76, 14.05);

  /* ═════════════ 7. PENTHOUSE, TERRACES, ROOF ═════════════ */
  const y6 = LV[6], H6 = LV[7] - y6 - 0.25;
  const pent = (axis, at, from, to, out, doorIdx, mat) => {
    const n = Math.max(1, Math.floor((to - from) / 3.3)), step = (to - from) / n, holes = [];
    for (let i = 0; i < n; i++) {
      const u = from + step * (i + 0.5);
      if (axis === 'x' && at === -19 && u > -10.5 && u < -3.5) continue;   // stair core
      if (i === doorIdx) {
        holes.push({ u, w: 2.2, h: 2.5 });
        addDoor({ axis, at, u, y: y6, w: 2.2, h: 2.5, kind: 'slide', style: 'glass', out });
      } else holes.push({ u, w: Math.min(2.4, step - 0.6), h: 2.4, sill: 0.15, type: 'window' });
    }
    wall({ axis, at, from, to, y: y6, h: H6, mat, out, holes });
  };
  pent('x', -19, -22, 22, -1, -1, M.charcoal);
  pent('z', 22, -19, 7, 1, 6, M.panel);
  pent('x', 7, 12, 22, 1, 1, M.charcoal);
  pent('z', 12, -6, 7, -1, 1, M.panel);
  pent('x', -6, -12, 12, 1, 3, M.charcoal);
  pent('z', -12, -6, 13, 1, 2, M.panel);
  pent('x', 13, -22, -12, 1, 1, M.charcoal);
  pent('z', -22, -19, 13, -1, -1, M.panel);
  for (const [x0, z0, x1, z1] of [[-22,-19,-12,13], [-12,-19,12,-6], [12,-19,22,7]])
    I.bx(M.wood, x0, y6 + 0.008, Math.max(z0, -13), x1, y6 + 0.018, z1);

  // terrace parapets follow the U
  for (const e of EDGES) {
    if (e.at === -19) { parapet('x', -19, -24, -22, y6, -1, M.brick); parapet('x', -19, 22, 24, y6, -1, M.brick); continue; }
    parapet(e.axis, e.at, e.a, e.b, y6, e.out, e.mat);
    wb(S, M.stone, e.axis, e.a - 0.3, e.b + 0.3, y6 - 0.35, y6 - 0.01, e.at + e.out * 0.22, 0.45);  // cornice
  }
  // penthouse lounge
  for (const [x, z] of [[-17, -2], [-17, 8], [0, -10], [8, -14], [17, -10], [17, 1]]) {
    I.box(M.carpet, 4, 0.015, 3.5, x, y6 + 0.025, z);
    I.box(M.linen, 2.8, 0.42, 1.0, x, y6 + 0.3, z - 1.1, { r: 0.14 });
    I.box(M.linen, 2.8, 0.55, 0.3, x, y6 + 0.7, z - 1.5, { r: 0.12 });
    I.box(M.woodDark, 1.2, 0.4, 0.7, x, y6 + 0.22, z + 0.2, { r: 0.03 });
    col(x - 1.4, y6, z - 1.65, x + 1.4, y6 + 0.95, z - 0.6);
    col(x - 0.6, y6, z - 0.15, x + 0.6, y6 + 0.44, z + 0.55);
    pick('chair', x + 1.6, y6, z + 0.4, -Math.PI / 2);
    lamp(x, y6 + H6 - 0.03, z, 1.2, 1.2);
  }
  // terrace furnishings
  planter(-21, 17.4, -13, 18.4, y6); planter(-11.6, -2, -10.7, 10, y6);
  planter(13, 13.2, 22, 14.2, y6);   planter(-8, -4.4, 8, -3.6, y6);
  for (const [x, z] of [[-22.8, 17], [-11.3, 16.5], [22.8, 13], [22.8, -8]]) tree(x, y6, z, 2.6, 0.8);
  bench(-17, y6, 15.5); bench(17, y6, 11);
  for (let i = 0; i <= 8; i++) S.box(M.woodDark, 0.12, 0.14, 4.4, 13.5 + i, y6 + 2.75, 10.5);   // pergola
  for (const x of [13.6, 21.4]) for (const z of [8.6, 12.4]) {
    S.box(M.woodDark, 0.16, 2.7, 0.16, x, y6 + 1.35, z); col(x - 0.08, y6, z - 0.08, x + 0.08, y6 + 2.7, z + 0.08);
  }

  /* roof */
  const R = LV[7];
  slab(R, -22, -19, -12, 13, M.roof);
  slab(R, -12, -19, -9.5, -6, M.roof);
  slab(R, -9.5, -13, -4.5, -6, M.roof);
  slab(R, -4.5, -19, 12, -6, M.roof);
  slab(R, 12, -19, 22, 7, M.roof);
  for (const [axis, at, a, b, out] of [['x',-19,-22,-9.5,-1], ['x',-19,-4.5,22,-1], ['z',22,-19,7,1], ['x',7,12,22,1],
    ['z',12,-6,7,-1], ['x',-6,-12,12,1], ['z',-12,-6,13,1], ['x',13,-22,-12,1], ['z',-22,-19,13,-1]])
    parapet(axis, at, a, b, R, out, M.charcoal);
  // stair head house
  for (const [axis, at, a, b, out, holes] of [['z',-9.5,-19,-11,-1,[]], ['z',-4.5,-19,-11,1,[]], ['x',-19,-9.5,-4.5,-1,[]],
    ['x',-11,-9.5,-4.5,1,[doorHole(-7, 1, { style: 'metal', w: 1.2 })]]])
    wall({ axis, at, from: a, to: b, y: R, h: 2.9, mat: M.panel, out, t: 0.2, holes });
  S.box(M.charcoal, 5.5, 0.2, 8.5, -7, R + 3, -15, { r: 0.04 });
  S.box(M.beacon, 0.25, 0.25, 0.25, -7, R + 3.25, -18, { r: 0.1 });
  lamp(-7, R + 2.85, -12, 0.6, 0.3);
  // elevator overrun
  S.box(M.panel, 4, 2.6, 4, 2, R + 1.3, -15.5, { r: 0.08 });
  S.box(M.charcoal, 4.3, 0.18, 4.3, 2, R + 2.68, -15.5);
  col(0, R, -17.5, 4, R + 2.6, -13.5);
  // HVAC units with fan grilles, ducts, vents, pipes
  for (const [x, z] of [[-19,-13], [-15,-13], [-19,-5], [-15,-5], [-19,3], [-19,8], [8,-11], [16,-13], [19,-13], [16,-4], [19,2]]) {
    S.box(M.concrete, 2.4, 0.15, 1.8, x, R + 0.08, z);
    S.box(M.steel, 2.1, 1.0, 1.5, x, R + 0.65, z, { r: 0.07 });
    for (const s of [-0.5, 0.5]) {
      S.cyl(M.metalDark, 0.42, 0.42, 0.08, x + s, R + 1.18, z, { seg: 20 });
      for (let k = 0; k < 4; k++) S.box(M.steel, 0.82, 0.02, 0.04, x + s, R + 1.23, z, { ry: k * Math.PI / 4 });
    }
    for (let k = 0; k < 6; k++) S.box(M.metalDark, 1.8, 0.04, 0.03, x, R + 0.35 + k * 0.11, z + 0.76);
    col(x - 1.2, R, z - 0.9, x + 1.2, R + 1.2, z + 0.9);
  }
  S.box(M.steel, 0.5, 0.4, 9, -17, R + 0.5, -4, { r: 0.05 });
  col(-17.25, R + 0.3, -8.5, -16.75, R + 0.7, 0.5);
  for (let i = 0; i < 12; i++) {
    const x = -21 + rand() * 8, z = 1 + rand() * 10;
    S.cyl(M.steel, 0.1, 0.1, 0.55, x, R + 0.27, z);
    S.cyl(M.metalDark, 0.17, 0.17, 0.08, x, R + 0.58, z);
  }
  S.cyl(M.steel, 1.2, 1.2, 2.2, 10, R + 1.55, -16, { seg: 24 });       // water tank
  S.cyl(M.metalDark, 0.1, 1.27, 0.5, 10, R + 2.9, -16, { seg: 24 });
  for (const x of [9.2, 10.8]) for (const z of [-16.8, -15.2]) S.box(M.metalDark, 0.14, 0.45, 0.14, x, R + 0.22, z);
  col(8.8, R, -17.2, 11.2, R + 3, -14.8);
  S.cyl(M.metalDark, 0.04, 0.06, 4, 20, R + 2, -17);
  S.box(M.beacon, 0.16, 0.16, 0.16, 20, R + 4.05, -17, { r: 0.07 });
  pick('toolbox', -13.5, R, -9, 0.5, false); pick('crate', -13.5, R, -10.5, 0, false);

  // rear downpipes, meters, vents
  for (const x of [-23, -10, 3.5, 17.5, 23]) {
    S.cyl(M.metalDark, 0.08, 0.08, LV[6], x, LV[6] / 2, -19.3);
    for (let y = 1; y < LV[6]; y += 3.2) S.box(M.steel, 0.24, 0.06, 0.18, x, y, -19.24);
  }
  for (let i = 0; i < 6; i++) S.box(M.steel, 0.45, 0.6, 0.18, -15 + i * 0.6, 1.3, -19.25, { r: 0.04 });

  /* ═════════════ 8. SITE AND STREET ═════════════ */
  if (includeStreet) {
    S.bx(M.pavers, -28, -0.12, -25, 28, 0.004, 23);
    S.bx(M.asphalt, -38, -0.12, 23, 34, -0.02, 33);
    S.bx(M.asphalt, -38, -0.12, -25, -28, -0.02, 23);
    S.bx(M.stone, -28, -0.1, 22.75, 34, 0.09, 23);                          // kerbs
    S.bx(M.stone, -28, -0.1, -25, -27.75, 0.09, 22.75);
    for (let x = -34; x < 32; x += 5) S.bx(M.yellow, x, -0.02, 27.9, x + 2.6, -0.012, 28.05);
    for (let z = 23.6; z < 32.6; z += 1.1) S.bx(M.white, -14, -0.02, z, -10, -0.01, z + 0.55);
    for (const x of [-25, -20, -9, -4, 13, 19, 25]) {
      S.bx(M.soil, x - 0.7, 0.004, 20.8, x + 0.7, 0.02, 22.2);
      tree(x, 0, 21.5, 4.6, 1.5);
    }
    for (const z of [-18, -9, 0, 9]) tree(-26.3, 0, z, 4.6, 1.5);
    for (const [x, z] of [[-23, 22.4], [-6, 22.4], [11.5, 22.4], [27, 22.4]]) {
      S.cyl(M.metalDark, 0.08, 0.13, 5, x, 2.5, z);
      S.box(M.metalDark, 0.08, 0.08, 1.2, x, 5, z + 0.55);
      S.box(M.metalDark, 0.35, 0.14, 0.6, x, 4.95, z + 1.2, { r: 0.05 });
      S.box(M.lampExt, 0.28, 0.04, 0.48, x, 4.86, z + 1.2);
      fixtures.push({ p: new THREE.Vector3(x, 4.6, z + 1.2), ext: true });
      col(x - 0.13, 0, z - 0.13, x + 0.13, 5, z + 0.13);
    }
    planter(-9, 19.8, -7, 20.6, 0); planter(1, 19.8, 3.8, 20.6, 0);
    bench(-22, 0, 20.1); bench(21, 0, 19.2);
    car(-18, 25, M.white, Math.PI / 2); car(6, 25, M.blue, Math.PI / 2); car(20, 31, M.silver, -Math.PI / 2);
    car(-30, -6, M.red);
    S.cyl(M.red, 0.16, 0.2, 0.7, 9.8, 0.35, 22.3); S.cyl(M.red, 0.09, 0.09, 0.5, 9.8, 0.5, 22.3, { rz: Math.PI / 2 });
    col(9.6, 0, 22.1, 10, 0.75, 22.5);
    for (const x of [13, 16]) {      // dumpsters at the rear
      S.box(M.green, 2.3, 1.3, 1.4, x, 0.8, -21.5, { r: 0.07 });
      S.box(M.metalDark, 2.4, 0.1, 1.5, x, 1.5, -21.5, { rx: -0.06 });
      for (const s of [-0.9, 0.9]) for (const q of [-0.55, 0.55]) S.cyl(M.rubber, 0.12, 0.12, 0.1, x + s, 0.12, -21.5 + q, { rz: Math.PI / 2 });
      col(x - 1.2, 0, -22.25, x + 1.2, 1.55, -20.75);
    }
    for (const x of [-9, -7.5, 2.5, 4]) pick('cone', x, 0, 22, 0, false);
    pick('barrel', 19, 0, -21, 0, false); pick('crate', 20, 0, -21, 0.6, false);
    walkRect(-38, -25, 34, 33, 0);
  }

  /* ═════════════ 9. FINALISE ═════════════ */
  S.flush(group, 'shell');
  I.flush(interior, 'interior');
  scene.add(group);
  group.updateMatrixWorld(true);
  colliders.forEach(b => b.applyMatrix4(group.matrixWorld));
  doors.forEach(d => { d.closed = d.box.clone(); });
  pickables.forEach(p => { p.applyMatrix4(group.matrixWorld); scene.add(p); });

  // Fixed-size light pool: emissive fixtures everywhere, real lights only near the camera
  const pool = (n, ext, color, dist) => Array.from({ length: n }, () => {
    const l = new THREE.PointLight(color, 0, dist, 1.8);
    l.userData.ext = ext; group.add(l); return l;
  });
  const poolInt = pool(intLights, false, 0xffdfb4, 11);
  const poolExt = pool(extLights, true, 0xffbd73, 16);

  let night = 0, clock = 0, sinceAssign = 1;
  const local = new THREE.Vector3(), centre = new THREE.Vector3(0, 12, 0);
  const ray = new THREE.Raycaster();

  function setTimeOfDay(hour) {
    const day = THREE.MathUtils.smoothstep(hour, 5.5, 8) * (1 - THREE.MathUtils.smoothstep(hour, 17, 19.5));
    night = 1 - day;
    M.lamp.emissiveIntensity = 0.35 + night * 1.6;
    M.lampExt.emissiveIntensity = 0.05 + night * 3;
    M.screen.emissiveIntensity = 0.5 + night * 0.8;
    poolInt.forEach(l => { l.intensity = 7 + night * 11; });
    poolExt.forEach(l => { l.intensity = night * 30; });
  }

  function assign(lights, ext) {
    const score = f => f.p.distanceToSquared(local) + (f.p.y - local.y) ** 2 * 8;  // prefer same floor
    const near = fixtures.filter(f => f.ext === ext).sort((a, b) => score(a) - score(b));
    lights.forEach((l, i) => near[i] && l.position.copy(near[i].p));
  }

  function update(dt, camera) {
    clock += dt; sinceAssign += dt;
    for (const d of doors) {
      if (d.t === d.target) continue;
      d.t = THREE.MathUtils.clamp(d.t + Math.sign(d.target - d.t) * dt * 1.6, 0, 1);
      d.apply(d.t * d.t * (3 - 2 * d.t));
      if (d.t > 0.6) d.box.makeEmpty(); else d.box.copy(d.closed);
    }
    M.beacon.emissiveIntensity = (clock % 1.6 < 0.25) ? 0.5 + night * 4 : 0.1;
    if (sinceAssign > 0.25) {
      sinceAssign = 0;
      group.worldToLocal(camera.getWorldPosition(local));
      const near = local.distanceTo(centre) < interiorDistance;
      interior.visible = near;
      for (const p of pickables) if (p.userData.indoor && p.parent === scene) p.visible = near;
      assign(poolInt, false); assign(poolExt, true);
    }
  }

  /** Call on KeyE: toggles the door under the crosshair. */
  function interact(camera, reach = 3.2) {
    ray.setFromCamera(new THREE.Vector2(0, 0), camera);
    ray.far = reach;
    const hit = ray.intersectObject(group, true).find(h => h.object.visible);
    for (let o = hit?.object; o; o = o.parent)
      if (o.userData.interactive === 'door') { o.userData.toggle(); return true; }
    return false;
  }

  setTimeOfDay(13);
  return { group, colliders, walkables, doors, pickables, materials: M, update, setTimeOfDay, interact };
}