import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { createMaterials } from './textures.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
let seed = 1337;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const rr = (a, b) => a + rnd() * (b - a);

/* ------------------------------------------------------------------ */
/* Geometry batcher: merges everything sharing a material             */
/* ------------------------------------------------------------------ */
function boxUV(g) { // world-scale box projection (metres)
  const p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
    if (ax >= ay && ax >= az) uv.setXY(i, p.getZ(i), p.getY(i));
    else if (ay >= az) uv.setXY(i, p.getX(i), p.getZ(i));
    else uv.setXY(i, p.getX(i), p.getY(i));
  }
}

class Batch {
  constructor(mats) { this.mats = mats; this.bins = {}; }
  add(key, geo, pos, rot, tint = 1) {
    let g = geo.index ? geo.toNonIndexed() : geo;
    if (rot) {
      if (rot.isQuaternion) g.applyQuaternion(rot);
      else g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...rot)));
    }
    if (pos) g.translate(pos[0], pos[1], pos[2]);
    const col = new Float32Array(g.attributes.position.count * 3).fill(tint);
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    (this.bins[key] ||= []).push(g);
  }
  box(key, w, h, d, x, y, z, rot, tint) {
    const g = new THREE.BoxGeometry(w, h, d); boxUV(g);
    this.add(key, g, [x, y, z], rot, tint);
  }
  soft(key, w, h, d, x, y, z, r = 0.03, rot, tint) { // bevelled box
    const g = new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2.1, h / 2.1, d / 2.1));
    boxUV(g);
    this.add(key, g, [x, y, z], rot, tint);
  }
  // Cylinder between two points, grain running along its length
  rod(key, a, b, radius, { seg = 10, caps = true, tint = 1, r2 = radius } = {}) {
    const dir = b.clone().sub(a), len = dir.length();
    if (len < 0.02) return;
    const g = new THREE.CylinderGeometry(r2, radius, len, seg, 1, true);
    const uv = g.attributes.uv, off = rnd() * 3;
    for (let i = 0; i < uv.count; i++) {
      const u = uv.getX(i), v = uv.getY(i);
      uv.setXY(i, v * len + off, u * Math.PI * 2 * radius);
    }
    const q = new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), dir.clone().normalize());
    const m = a.clone().add(b).multiplyScalar(0.5);
    this.add(key, g, [m.x, m.y, m.z], q, tint);
    if (caps) for (const [p, s, r] of [[a, -1, radius], [b, 1, r2]]) {
      const c = new THREE.CircleGeometry(r, seg);
      const cq = new THREE.Quaternion().setFromUnitVectors(V(0, 0, 1), dir.clone().normalize().multiplyScalar(s));
      this.add('logEnd', c, [p.x, p.y, p.z], cq);
    }
  }
  build(parent) {
    for (const [key, list] of Object.entries(this.bins)) {
      const mesh = new THREE.Mesh(mergeGeometries(list, false), this.mats[key]);
      const soft = key !== 'glass' && key !== 'fire' && key !== 'bulb';
      mesh.castShadow = mesh.receiveShadow = soft;
      mesh.name = `batch_${key}`;
      parent.add(mesh);
      list.forEach(g => g.dispose());
    }
    this.bins = {};
    return parent;
  }
}

/* ================================================================== */
export function createLodge(scene, materials = {}, {
  position = V(0, 0, 0), rotationY = 0, site = true
} = {}) {
  seed = 1337;
  const M = { ...createMaterials(), ...materials };
  const root = new THREE.Group(); root.name = 'ForestLodge';
  const B = new Batch(M);
  const colliders = [], walkables = [], doors = [], pickables = [];
  const lights = { interior: [], exterior: [] };
  const interiorGroup = new THREE.Group(), exteriorGroup = new THREE.Group();
  interiorGroup.name = 'lights_interior'; exteriorGroup.name = 'lights_exterior';
  root.add(interiorGroup, exteriorGroup);

  const collide = (x0, y0, z0, x1, y1, z1) => {
    const b = new THREE.Box3(V(x0, y0, z0), V(x1, y1, z1)); colliders.push(b); return b;
  };

  /* ---------- walkable surfaces (invisible, for downward rays) ---------- */
  const walkMat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  function walkQuad(a, b, c, d) {
    const g = new THREE.BufferGeometry().setFromPoints([a, b, c, a, c, d]);
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, walkMat);
    m.visible = false; m.userData.walkable = true;
    root.add(m); walkables.push(m);
  }
  const walkRect = (x0, x1, z0, z1, y) =>
    walkQuad(V(x0, y, z0), V(x1, y, z0), V(x1, y, z1), V(x0, y, z1));
  const walkRampZ = (x0, x1, z0, y0, z1, y1) =>
    walkQuad(V(x0, y0, z0), V(x1, y0, z0), V(x1, y1, z1), V(x0, y1, z1));

  /* ================= LOG WALL SYSTEM ================= */
  const COURSE = 0.27, LOG_R = 0.155;
  /**
   * axis 'x' | 'z'; k = fixed coordinate on the other axis; a..b along axis.
   * openings: {c, w, y0, y1, type:'win'|'door', span?(y)->[s,e]}
   */
  function logWall({ axis, k, a, b, y0, y1, openings = [], span, ext = [true, true], collider = true }) {
    const P = (s, y, o = 0) => axis === 'x' ? V(s, y, k + o) : V(k + o, y, s);
    const shift = axis === 'z' ? COURSE / 2 : 0; // corner logs interlock
    for (let y = y0 + 0.1 + shift; y < y1 - 0.02; y += COURSE) {
      const lim = span ? span(y) : [a, b];
      const s0 = Math.max(a, lim[0]), s1 = Math.min(b, lim[1]);
      if (s1 - s0 < 0.1) continue;
      let parts = [[s0, s1]];
      for (const o of openings) {
        if (y < o.y0 - 0.02 || y > o.y1 + 0.02) continue;
        const [os, oe] = o.span ? o.span(y) : [o.c - o.w / 2, o.c + o.w / 2];
        if (oe <= os) continue;
        parts = parts.flatMap(([p, q]) => {
          if (oe <= p || os >= q) return [[p, q]];
          const out = [];
          if (os > p) out.push([p, os]);
          if (oe < q) out.push([oe, q]);
          return out;
        });
      }
      for (const [p, q] of parts) {
        const eA = ext[0] && Math.abs(p - a) < 0.01 ? 0.3 : 0;
        const eB = ext[1] && Math.abs(q - b) < 0.01 ? 0.3 : 0;
        const r = LOG_R * rr(0.95, 1.06);
        B.rod('log', P(p - eA, y), P(q + eB, y), r, { seg: 12, caps: !!(eA || eB), tint: rr(0.82, 1.12) });
        const len = q - p, mid = P((p + q) / 2, y + COURSE / 2);
        if (y + COURSE < y1)
          B.box('chink', axis === 'x' ? len : 0.14, 0.12, axis === 'x' ? 0.14 : len, mid.x, mid.y, mid.z);
      }
    }
    // Colliders: split only at doorways so openings stay clear
    if (collider) {
      const floorY = y0 < 1 ? 0 : y0;
      const add = (s, e, lo, hi) => e - s > 0.05 && (axis === 'x'
        ? collide(s, lo, k - 0.16, e, hi, k + 0.16)
        : collide(k - 0.16, lo, s, k + 0.16, hi, e));
      let cur = a;
      openings.filter(o => o.type === 'door').sort((m, n) => m.c - n.c).forEach(o => {
        add(cur, o.c - o.w / 2, floorY, y1);
        add(o.c - o.w / 2, o.c + o.w / 2, o.y1, y1);
        cur = o.c + o.w / 2;
      });
      add(cur, b, floorY, y1);
    }
    for (const o of openings) {
      if (o.type === 'win' && !o.span) windowUnit(axis, k, o);
      if (o.type === 'door') doorFrame(axis, k, o);
    }
  }

  // Box oriented to a wall: s = along wall, o = offset through wall
  function wbox(axis, k, key, ws, h, d, s, y, o = 0, r = 0.02) {
    if (axis === 'x') B.soft(key, ws, h, d, s, y, k + o, r);
    else B.soft(key, d, h, ws, k + o, y, s, r);
  }

  function windowUnit(axis, k, { c, w, y0, y1 }) {
    const h = y1 - y0, cy = (y0 + y1) / 2;
    wbox(axis, k, 'trim', w, 0.14, 0.4, c, y1 - 0.07);                 // head
    wbox(axis, k, 'trim', w + 0.16, 0.1, 0.52, c, y0 + 0.05);          // sill
    for (const s of [-1, 1]) wbox(axis, k, 'trim', 0.13, h, 0.4, c + s * (w / 2 - 0.065), cy);
    wbox(axis, k, 'trim', 0.05, h - 0.2, 0.08, c, cy);                 // mullion
    wbox(axis, k, 'trim', w - 0.2, 0.05, 0.08, c, y0 + h * 0.62);      // transom
    wbox(axis, k, 'glass', w - 0.22, h - 0.2, 0.012, c, cy, 0, 0.002);
    for (const o of [-0.2, 0.2]) wbox(axis, k, 'trim', w + 0.3, 0.09, 0.06, c, y1 + 0.03, o); // outer cap
  }

  function doorFrame(axis, k, { c, w, y0, y1 }) {
    for (const s of [-1, 1]) wbox(axis, k, 'trim', 0.12, y1 - y0, 0.42, c + s * (w / 2 - 0.06), (y0 + y1) / 2);
    wbox(axis, k, 'trim', w + 0.2, 0.16, 0.44, c, y1 - 0.08);
    wbox(axis, k, 'deck', w, 0.03, 0.46, c, y0 + 0.012);
  }

  /* ================= INTERACTIVE DOORS ================= */
  function addDoor(axis, k, { c, w, y0, y1 }, dir = 1, glazed = false) {
    const pw = w - 0.25, ph = y1 - y0 - 0.19;
    const pivot = new THREE.Group();
    const hinge = c - w / 2 + 0.125;
    pivot.position.set(axis === 'x' ? hinge : k, y0 + 0.03, axis === 'x' ? k : hinge);
    const base = axis === 'x' ? 0 : -Math.PI / 2;
    pivot.rotation.y = base;
    const D = new Batch(M);
    const planks = 5, bw = pw / planks, lower = glazed ? ph * 0.6 : ph;
    for (let i = 0; i < planks; i++)
      D.soft('plank', bw - 0.008, lower, 0.07, bw * (i + 0.5), lower / 2, 0, 0.012, null, rr(0.7, 0.95));
    if (glazed) {
      const gh = ph - lower;
      D.box('glass', pw - 0.2, gh - 0.14, 0.012, pw / 2, lower + gh / 2 - 0.03, 0);
      for (const x of [0.06, pw / 2, pw - 0.06]) D.soft('trim', 0.1, gh, 0.08, x, lower + gh / 2, 0);
      D.soft('trim', pw, 0.12, 0.08, pw / 2, ph - 0.06, 0);
    }
    for (const z of [-0.047, 0.047]) {
      for (const y of [0.22, lower - 0.12]) D.soft('trim', pw - 0.04, 0.13, 0.025, pw / 2, y, z);
      D.soft('trim', Math.hypot(pw - 0.2, lower - 0.5), 0.1, 0.02, pw / 2, lower / 2 + 0.05, z, 0.008,
        [0, 0, Math.atan2(lower - 0.5, pw - 0.2)]);
      D.box('iron', 0.07, 0.22, 0.02, pw - 0.13, 1.05, z * 1.3);
      D.rod('iron', V(pw - 0.13, 1.08, z * 2), V(pw - 0.28, 1.08, z * 2), 0.018, { caps: false });
      for (const y of [0.22, lower - 0.12]) D.box('iron', 0.42, 0.045, 0.012, 0.21, y, z * 1.35);
    }
    D.build(pivot);
    const collider = axis === 'x'
      ? collide(c - w / 2, y0 < 1 ? 0 : y0, k - 0.08, c + w / 2, y1, k + 0.08)
      : collide(k - 0.08, y0 < 1 ? 0 : y0, c - w / 2, k + 0.08, y1, c + w / 2);
    const door = { pivot, base, dir, collider, closedBox: null, open: false, t: 0 };
    pivot.userData = { interactive: 'door', door };
    pivot.traverse(o => { if (o.isMesh) o.userData = { interactive: 'door', door }; });
    root.add(pivot); doors.push(door);
  }

  /* ================= ROOF PLANES WITH INDIVIDUAL SHAKES ================= */
  // Origin R on the ridge, U along ridge (length L), D down-slope (length S)
  function roofPlane(R, U, L, D, S, keep = () => true) {
    U = U.clone().normalize(); D = D.clone().normalize();
    const N = U.clone().cross(D).normalize(); if (N.y < 0) N.negate();
    const X = N.clone().cross(D).normalize();
    const q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, N, D));
    const at = (u, s, n = 0) => R.clone().addScaledVector(U, u).addScaledVector(D, s).addScaledVector(N, n);
    const nu = Math.ceil(L / 0.35), ns = Math.ceil(S / 0.35), du = L / nu, ds = S / ns;
    for (let i = 0; i < nu; i++) for (let j = 0; j < ns; j++) { // timber deck / ceiling
      const p = at((i + 0.5) * du, (j + 0.5) * ds);
      if (keep(p.x, p.z)) B.box('plank', du + 0.004, 0.07, ds + 0.004, p.x, p.y, p.z, q.clone(), 0.72);
    }
    for (let s = S; s > 0.1; s -= 0.27) {                       // shake courses
      let u = -rnd() * 0.2;
      while (u < L) {
        const w = rr(0.17, 0.34), u0 = Math.max(0, u), u1 = Math.min(L, u + w);
        u += w;
        if (u1 - u0 < 0.05) continue;
        const len = 0.4 + rr(-0.02, 0.05);
        const p = at((u0 + u1) / 2, Math.max(len / 2 - 0.05, s - len / 2 + 0.07), 0.075);
        if (!keep(p.x, p.z)) continue;
        const g = new THREE.BoxGeometry(u1 - u0 - 0.012, rr(0.028, 0.045), len); boxUV(g);
        g.translate(rr(0, 2), 0, 0); boxUV(g); g.center();
        g.rotateX(-0.065);
        B.add('shake', g, [p.x, p.y, p.z], q.clone(), rr(0.68, 1.15));
      }
    }
    // eave fascia + rake boards, segmented so they respect the clip test
    const trimLine = (a, b) => {
      const n = Math.ceil(a.distanceTo(b) / 0.4);
      for (let i = 0; i < n; i++) {
        const p = a.clone().lerp(b, i / n), r = a.clone().lerp(b, (i + 1) / n), m = p.clone().lerp(r, 0.5);
        if (keep(m.x, m.z)) B.rod('trim', p, r, 0.085, { caps: false, seg: 8 });
      }
    };
    trimLine(at(0, S), at(L, S));
    trimLine(at(0, 0), at(0, S)); trimLine(at(L, 0), at(L, S));
  }
  const ridgeCap = (a, b) => B.rod('shake', a, b, 0.14, { seg: 8, tint: 0.7 });

  /* ======================= FOUNDATION + FLOORS ======================= */
  function stoneRun(x0, z0, x1, z1) {
    const len = Math.hypot(x1 - x0, z1 - z0);
    for (let row = 0; row < 2; row++) {
      let d = 0;
      while (d < len) {
        const w = Math.min(rr(0.35, 0.75), len - d), t = (d + w / 2) / len;
        const alongX = Math.abs(x1 - x0) > Math.abs(z1 - z0);
        B.soft('stone', alongX ? w - 0.02 : rr(0.38, 0.48), 0.26, alongX ? rr(0.38, 0.48) : w - 0.02,
          x0 + (x1 - x0) * t, 0.13 + row * 0.25, z0 + (z1 - z0) * t, 0.08, null, rr(0.75, 1.15));
        d += w;
      }
    }
  }
  [[-7, -4.5, 7, -4.5], [-7, -4.5, -7, 4.5], [7, -4.5, 7, 4.5], [-7, 4.5, -3, 4.5], [3, 4.5, 7, 4.5],
   [-3, 4.5, -3, 5.5], [3, 4.5, 3, 5.5], [-3, 5.5, 3, 5.5],
   [7, -3, 11, -3], [11, -3, 11, 3], [7, 3, 11, 3]].forEach(r => stoneRun(...r));

  function floor(key, x0, x1, z0, z1, y, t = 0.12) {
    B.box(key, x1 - x0, t, z1 - z0, (x0 + x1) / 2, y - t / 2, (z0 + z1) / 2);
    walkRect(x0, x1, z0, z1, y);
  }
  floor('plank', -7, 7, -4.5, 4.5, 0.6);
  floor('plank', -3, 3, 4.5, 5.5, 0.6);
  floor('plank', 7, 11, -3, 3, 0.6);
  floor('deck', -7.2, -3, 4.5, 7.95, 0.6);
  floor('deck', 3, 7.2, 4.5, 7.95, 0.6);
  floor('deck', -3, 3, 5.5, 7.95, 0.6);
  // upper floor: stair hole (left) and double-height void behind the prow windows
  floor('plank', -5.4, -3, -4.4, 4.4, 3.7, 0.16);
  floor('plank', -6.9, -5.4, -4.4, -2.6, 3.7, 0.16);
  floor('plank', -6.9, -5.4, 1.8, 4.4, 3.7, 0.16);
  floor('plank', -3, 3, -4.4, 0.5, 3.7, 0.16);
  floor('plank', 3, 6.9, -4.4, 4.4, 3.7, 0.16);
  // exposed ceiling joists
  for (let x = -4.8; x <= 6.5; x += 1.25) {
    const front = Math.abs(x) < 3 ? 0.4 : 4.35;
    B.rod('trim', V(x, 3.45, -4.35), V(x, 3.45, front), 0.11, { caps: false });
  }
  B.rod('log', V(-3, 3.42, 0.5), V(3, 3.42, 0.5), 0.17);
  for (const x of [-3, 3]) {
    B.rod('log', V(x, 0.6, 0.5), V(x, 3.45, 0.5), 0.16);
    collide(x - 0.17, 0, 0.33, x + 0.17, 3.6, 0.67);
  }

  /* ======================= EXTERIOR WALLS ======================= */
  const win = (c, w, y0, y1) => ({ type: 'win', c, w, y0, y1 });
  const door = (c, w, y0, y1) => ({ type: 'door', c, w, y0, y1 });

  const frontDoor = door(0, 1.45, 0.6, 2.95), backDoor = door(-2, 1.35, 0.6, 2.95);
  const wingInner = door(0, 1.35, 0.6, 2.95), wingDoor = door(9, 1.3, 0.6, 2.9);

  // front, left and right of the prow
  logWall({ axis: 'x', k: 4.5, a: -7, b: -3, y0: 0.6, y1: 5.2, ext: [true, false],
    openings: [win(-4.9, 1.5, 1.45, 2.85), win(-4.9, 1.2, 4.1, 5.0)] });
  logWall({ axis: 'x', k: 4.5, a: 3, b: 7, y0: 0.6, y1: 5.2, ext: [false, true],
    openings: [win(4.9, 1.5, 1.45, 2.85), win(4.9, 1.2, 4.1, 5.0)] });
  // back
  logWall({ axis: 'x', k: -4.5, a: -7, b: 7, y0: 0.6, y1: 5.2,
    openings: [backDoor, win(-5, 1.1, 1.6, 2.7), win(4.8, 1.6, 1.7, 2.8),
               win(-3.8, 1.2, 4.1, 5.0), win(4.8, 1.2, 4.1, 5.0)] });
  // gable ends
  const mainGable = y => { const h = Math.min(4.5, (8.8 - y) / 0.8); return [-h, h]; };
  logWall({ axis: 'z', k: -7, a: -4.5, b: 4.5, y0: 0.6, y1: 8.75, span: mainGable,
    openings: [win(3.6, 0.9, 1.6, 2.8), win(-3.6, 0.9, 1.6, 2.8), win(0, 1.6, 4.6, 6.2)] });
  logWall({ axis: 'z', k: 7, a: -4.5, b: 4.5, y0: 0.6, y1: 8.75, span: mainGable,
    openings: [wingInner, win(3.7, 0.9, 1.6, 2.8), win(0, 1.4, 6.0, 7.2)] });
  // prow sides
  for (const x of [-3, 3])
    logWall({ axis: 'z', k: x, a: 4.5, b: 5.5, y0: 0.6, y1: 5.6, ext: [false, true],
      openings: [win(5.0, 0.7, 4.0, 5.1)] });
  // prow front with the big A-frame glazing
  const bigHalf = y => Math.max(0, Math.min(2.2, 7.7 - y));
  logWall({ axis: 'x', k: 5.5, a: -3, b: 3, y0: 0.6, y1: 8.55,
    span: y => y < 5.6 ? [-3, 3] : [-(8.6 - y), 8.6 - y],
    openings: [frontDoor, win(-1.95, 1.15, 1.35, 2.9), win(1.95, 1.15, 1.35, 2.9),
      { type: 'win', c: 0, w: 4.4, y0: 3.9, y1: 7.7, span: y => [-bigHalf(y), bigHalf(y)] }] });

  // A-frame window: glass, heavy frame, mullions
  {
    const shape = new THREE.Shape([[-2.2, 3.9], [2.2, 3.9], [2.2, 5.5], [0, 7.7], [-2.2, 5.5]]
      .map(p => new THREE.Vector2(...p)));
    B.add('glass', new THREE.ShapeGeometry(shape), [0, 0, 5.5]);
    const pts = shape.getPoints();
    for (const z of [5.34, 5.66]) pts.forEach((p, i) => {
      const n = pts[(i + 1) % pts.length];
      if (p.distanceTo(n) > 0.01) B.rod('trim', V(p.x, p.y, z), V(n.x, n.y, z), 0.1, { caps: false });
    });
    for (const x of [-1.45, -0.72, 0, 0.72, 1.45]) {
      const top = Math.min(5.5, 7.7 - Math.abs(x)) + (Math.abs(x) < 2.2 ? Math.max(0, 2.2 - Math.abs(x)) - Math.max(0, 2.2 - Math.abs(x)) : 0);
      const h = 7.7 - Math.abs(x);
      B.box('trim', 0.085, h - 3.9, 0.14, x, (h + 3.9) / 2, 5.5);
      void top;
    }
    for (const y of [4.0, 5.45]) B.box('trim', 4.4, 0.13, 0.2, 0, y, 5.5);
  }

  // right wing
  logWall({ axis: 'x', k: 3, a: 7, b: 11, y0: 0.6, y1: 3.4, ext: [false, true],
    openings: [wingDoor, win(10.35, 0.8, 1.5, 2.7)] });
  logWall({ axis: 'x', k: -3, a: 7, b: 11, y0: 0.6, y1: 3.4, ext: [false, true],
    openings: [win(9, 1.4, 1.5, 2.6)] });
  logWall({ axis: 'z', k: 11, a: -3, b: 3, y0: 0.6, y1: 5.55,
    span: y => { const h = Math.min(3, (5.6 - y) / 0.733); return [-h, h]; },
    openings: [win(0, 1.5, 1.5, 2.8)] });

  addDoor('x', 5.5, frontDoor, 1, true);
  addDoor('x', -4.5, backDoor, -1);
  addDoor('z', 7, wingInner, 1);
  addDoor('x', 3, wingDoor, 1);

  /* ======================= UPPER PARTITION ======================= */
  const bedDoor = door(-1.4, 1.25, 3.7, 5.95);
  logWall({ axis: 'z', k: 3.2, a: -4.35, b: 4.35, y0: 3.7, y1: 8.6, ext: [false, false],
    openings: [bedDoor], span: y => { const h = Math.min(4.35, (8.65 - y) / 0.8); return [-h, h]; } });
  addDoor('z', 3.2, bedDoor, 1);

  /* =========================== ROOFS =========================== */
  const mainY = z => 8.8 - 0.8 * Math.abs(z);
  const inChimney = (x, z) => Math.abs(x - 1.2) < 0.78 && Math.abs(z + 4.0) < 0.52;
  // main: front and back slopes, ridge along X
  roofPlane(V(-7.55, 8.8, 0), V(1, 0, 0), 15.1, V(0, -0.8, 1), 6.34,
    (x, z) => !(Math.abs(x) < 3.4 && mainY(z) < 8.6 - Math.abs(x)));
  roofPlane(V(-7.55, 8.8, 0), V(1, 0, 0), 15.1, V(0, -0.8, -1), 6.34, (x, z) => !inChimney(x, z));
  ridgeCap(V(-7.6, 8.9, 0), V(7.6, 8.9, 0));
  // cross gable over the prow, clipped where it dives under the main roof
  for (const s of [-1, 1])
    roofPlane(V(0, 8.6, 0), V(0, 0, 1), 6.15, V(s, -1, 0), 4.85,
      (x, z) => z > 4.9 || 8.6 - Math.abs(x) >= mainY(z) - 0.06);
  ridgeCap(V(0, 8.72, 0.2), V(0, 8.72, 6.2));
  for (const s of [-1, 1]) // valley logs
    B.rod('trim', V(0, 8.68, 0.25), V(s * 3.4, 5.28, 4.5), 0.09, { caps: false });
  // prow gable trim: crossed barge logs + collar tie
  for (const s of [-1, 1]) B.rod('log', V(s * 3.5, 5.02, 6.05), V(-s * 0.18, 8.7, 6.05), 0.13);
  B.rod('log', V(-1.25, 7.3, 6.0), V(1.25, 7.3, 6.0), 0.1);
  B.rod('log', V(0, 7.3, 6.0), V(0, 8.45, 6.0), 0.1);
  // wing roof
  for (const s of [-1, 1])
    roofPlane(V(7.15, 5.6, 0), V(1, 0, 0), 4.4, V(0, -0.733, s), 4.34);
  ridgeCap(V(7.15, 5.7, 0), V(11.6, 5.7, 0));
  // porch roof
  roofPlane(V(-7.55, 3.78, 4.55), V(1, 0, 0), 15.1, V(0, -0.63, 3.7), 3.75,
    (x, z) => !(Math.abs(x) < 3.15 && z < 5.68));

  // dormers (decorative from outside)
  for (const cx of [-5.0, 5.0]) {
    const fz = 3.25, ey = 7.15, ry = 7.8, hw = 0.85;
    for (let y = mainY(fz) + 0.05; y < ry - 0.15; y += 0.18) {
      const half = y < ey ? hw : hw * (ry - y) / (ry - ey);
      B.rod('log', V(cx - half, y, fz), V(cx + half, y, fz), 0.1, { caps: false });
    }
    for (const s of [-1, 1]) { // cheeks
      for (let y = mainY(fz) + 0.1; y < ey; y += 0.18)
        B.rod('log', V(cx + s * hw, y, (8.8 - y) / 0.8), V(cx + s * hw, y, fz), 0.09, { caps: false });
      roofPlane(V(cx, ry, 1.0), V(0, 0, 1), 2.65, V(s * 1, -0.76, 0), 1.38,
        (x, z) => ry - 0.76 * Math.abs(x - cx) >= mainY(z) - 0.05);
    }
    B.box('bulb', 0.75, 0.6, 0.02, cx, 6.75, fz + 0.1, null, 0.45);
    for (const dx of [-0.42, 0, 0.42]) B.box('trim', 0.08, 0.76, 0.08, cx + dx, 6.75, fz + 0.14);
    for (const dy of [-0.34, 0, 0.34]) B.box('trim', 0.92, 0.08, 0.08, cx, 6.75 + dy, fz + 0.14);
  }

  // interior roof trusses
  for (const x of [-4.6, -1.5, 1.9, 5.2]) {
    B.rod('log', V(x, 6.9, -2.3), V(x, 6.9, 2.3), 0.12);
    B.rod('log', V(x, 6.9, 0), V(x, 8.55, 0), 0.1);
  }

  /* =================== PORCH POSTS & RAILINGS =================== */
  function railing(x0, z0, x1, z1, y, low = y) {
    const a = V(x0, y, z0), b = V(x1, y, z1), len = a.distanceTo(b);
    const up = h => V(0, h, 0);
    B.rod('log', a.clone().add(up(1.0)), b.clone().add(up(1.0)), 0.08);
    B.rod('log', a.clone().add(up(0.2)), b.clone().add(up(0.2)), 0.05);
    const n = Math.max(1, Math.round(len / 0.22));
    for (let i = 1; i < n; i++) {
      const p = a.clone().lerp(b, i / n);
      B.rod('log', p.clone().add(up(0.2)), p.clone().add(up(1.0)), 0.032, { seg: 6, caps: false });
    }
    collide(Math.min(x0, x1) - 0.08, low, Math.min(z0, z1) - 0.08,
            Math.max(x0, x1) + 0.08, y + 1.05, Math.max(z0, z1) + 0.08);
  }
  const posts = [-7, -4.3, -1.6, 1.6, 4.3, 7];
  for (const x of posts) {
    B.rod('log', V(x, 0.55, 7.75), V(x, 3.2, 7.75), 0.14, { r2: 0.12 });
    B.soft('stone', 0.42, 0.55, 0.42, x, 0.28, 7.75, 0.07);
    collide(x - 0.15, 0, 7.6, x + 0.15, 3.2, 7.9);
    for (const s of [-1, 1]) if (Math.abs(x + s * 0.5) <= 7)
      B.rod('log', V(x, 2.55, 7.75), V(x + s * 0.5, 3.08, 7.75), 0.06);
  }
  B.rod('log', V(-7.4, 3.12, 7.75), V(7.4, 3.12, 7.75), 0.14);
  for (let i = 0; i < posts.length - 1; i++)
    if (posts[i] !== -1.6) railing(posts[i], 7.75, posts[i + 1], 7.75, 0.6, 0);
  railing(-7.1, 4.7, -7.1, 7.75, 0.6, 0);
  railing(7.1, 4.7, 7.1, 7.75, 0.6, 0);
  // porch skirt
  for (let x = -7; x <= 7; x += 0.28)
    if (Math.abs(x) > 1.6) B.box('deck', 0.2, 0.5, 0.06, x, 0.25, 7.88, null, rr(0.6, 0.9));

  // front steps + stoop for the wing
  function frontSteps(cx, w, z0) {
    for (let i = 0; i < 3; i++) {
      const top = 0.6 - (i + 1) * 0.15, z = z0 + 0.17 + i * 0.34;
      B.soft('deck', w, 0.08, 0.38, cx, top - 0.04, z, 0.02);
      for (const s of [-1, 1]) B.soft('trim', 0.14, top, 0.34, cx + s * (w / 2 - 0.1), top / 2, z, 0.02);
    }
    walkRampZ(cx - w / 2, cx + w / 2, z0, 0.6, z0 + 1.3, 0);
  }
  frontSteps(0, 2.9, 7.95);
  floor('deck', 8, 10, 3.1, 4.1, 0.6);
  frontSteps(9, 2.0, 4.1);
  stoneRun(8.1, 3.9, 9.9, 3.9);

  /* ======================= STAIRCASE ======================= */
  const steps = 16, rise = 3.1 / steps, run = 0.35;
  for (let i = 0; i < steps; i++) {
    const top = 0.6 + (i + 1) * rise, z = 3.0 - (i + 0.5) * run;
    B.soft('plank', 1.35, 0.07, run + 0.05, -6.17, top - 0.035, z, 0.015);
    B.box('trim', 1.3, rise, 0.04, -6.17, top - rise / 2 - 0.03, z + run / 2 - 0.02);
    B.rod('log', V(-5.5, top, z), V(-5.5, top + 0.95, z), 0.035, { seg: 6 });
    collide(-5.56, 0.6, z - run / 2, -5.44, top + 0.9, z + run / 2);
  }
  for (const x of [-6.86, -5.5]) B.rod('log', V(x, 0.55, 3.05), V(x, 3.5, -2.6), 0.12);
  B.rod('log', V(-5.5, 1.75, 3.0), V(-5.5, 4.65, -2.6), 0.07);
  collide(-6.9, 0.6, -2.68, -5.45, 3.3, -2.58); // no walking under the top
  walkRampZ(-6.85, -5.5, 3.2, 0.6, -2.62, 3.72);
  // loft guard rails
  railing(-5.4, -2.5, -5.4, 1.8, 3.7);
  railing(-6.85, 1.85, -5.4, 1.85, 3.7);
  railing(-3, 0.55, 3, 0.55, 3.7);
  railing(-3, 0.55, -3, 4.35, 3.7);

  /* ===================== FIREPLACE & CHIMNEYS ===================== */
  const fx = 1.2;
  function masonry(cx, cz, w, d, y0, y1) {
    for (let y = y0; y < y1 - 0.01; y += 0.3) {
      const h = Math.min(0.3, y1 - y);
      let x = cx - w / 2;
      while (x < cx + w / 2 - 0.01) {
        const sw = Math.min(rr(0.3, 0.65), cx + w / 2 - x);
        B.soft('stone', sw - 0.012, h - 0.012, d + rr(-0.03, 0.05), x + sw / 2, y + h / 2, cz, 0.06, null, rr(0.72, 1.18));
        x += sw;
      }
    }
  }
  masonry(fx - 0.82, -3.95, 0.45, 0.85, 0.6, 1.9);
  masonry(fx + 0.82, -3.95, 0.45, 0.85, 0.6, 1.9);
  masonry(fx, -4.0, 2.1, 0.85, 1.9, 3.6);
  masonry(fx, -4.0, 1.4, 0.8, 3.6, 10.2);
  B.box('stone', 1.25, 1.3, 0.1, fx, 1.25, -4.3, null, 0.25);      // sooty firebox
  B.soft('stone', 2.4, 0.14, 0.8, fx, 0.66, -3.3, 0.04);           // hearth
  B.soft('log', 2.35, 0.16, 0.4, fx, 2.02, -3.45, 0.05);           // mantel
  for (const dx of [-0.8, 0.8]) B.rod('iron', V(fx + dx, 2.1, -3.45), V(fx + dx, 2.45, -3.45), 0.05);
  B.soft('stone', 1.7, 0.18, 1.1, fx, 10.28, -4.0, 0.05);
  B.rod('iron', V(fx, 10.3, -4), V(fx, 10.85, -4), 0.2);
  B.soft('iron', 0.62, 0.08, 0.62, fx, 10.92, -4, 0.03);
  collide(fx - 1.2, 0, -4.4, fx + 1.2, 3.6, -3.3);
  collide(fx - 0.7, 3.6, -4.4, fx + 0.7, 10, -3.6);
  masonry(10.1, -1.2, 0.7, 0.7, 4.3, 7.0);                          // wing chimney (stove flue)
  B.soft('stone', 0.9, 0.14, 0.9, 10.1, 7.05, -1.2, 0.04);
  B.rod('iron', V(10.1, 0.6, -1.2), V(10.1, 4.4, -1.2), 0.09);

  for (const [a, b] of [[V(-0.45, 0.82, -3.95), V(0.4, 0.95, -3.75)], [V(-0.4, 0.95, -3.7), V(0.45, 0.8, -3.98)]])
    B.rod('log', a.add(V(fx, 0, 0)), b.add(V(fx, 0, 0)), 0.09, { tint: 0.4 });
  const flames = [];
  for (let i = 0; i < 7; i++) {
    const f = new THREE.Mesh(new THREE.ConeGeometry(rr(0.07, 0.13), rr(0.3, 0.6), 7, 1, true), M.fire.clone());
    f.material.vertexColors = false;
    f.material.color.setHSL(rr(0.04, 0.11), 1, 0.5);
    f.position.set(fx + rr(-0.35, 0.35), 1.08, -3.85 + rr(-0.1, 0.1));
    flames.push(f); root.add(f);
  }

  /* ========================= LIGHTING ========================= */
  function lamp(group, list, x, y, z, intensity, dist, color = 0xffb46a) {
    const l = new THREE.PointLight(color, intensity, dist, 2);
    l.position.set(x, y, z); l.userData.base = intensity;
    group.add(l); list.push(l); return l;
  }
  function lantern(x, y, z, intensity) {
    B.box('iron', 0.2, 0.04, 0.2, x, y + 0.16, z);
    B.box('iron', 0.18, 0.03, 0.18, x, y - 0.15, z);
    B.box('bulb', 0.11, 0.24, 0.11, x, y, z);
    for (const sx of [-0.075, 0.075]) for (const sz of [-0.075, 0.075])
      B.box('iron', 0.018, 0.3, 0.018, x + sx, y, z + sz);
    B.rod('iron', V(x, y + 0.16, z), V(x, y + 0.34, z), 0.012, { caps: false });
    if (intensity) lamp(exteriorGroup, lights.exterior, x, y - 0.05, z + 0.12, intensity, 9);
  }
  lantern(-0.95, 2.45, 5.85, 5); lantern(0.95, 2.45, 5.85, 5);
  lantern(-5.7, 2.6, 7.4, 6); lantern(5.7, 2.6, 7.4, 6);
  lantern(8.15, 2.4, 3.3, 4); lantern(-2.95, 2.4, -4.85, 4);
  for (const [x, z, tx, tz] of [[-7.4, 0, -12, 3], [11.3, 2.4, 14, 7]]) { // floodlights
    const y = x < 0 ? 5.0 : 3.5;
    const s = new THREE.SpotLight(0xfff0d0, 60, 22, 0.75, 0.6, 1.7);
    s.position.set(x, y, z); s.target.position.set(tx, 0, tz); s.userData.base = 60;
    exteriorGroup.add(s, s.target); lights.exterior.push(s);
    B.soft('iron', 0.2, 0.16, 0.24, x, y + 0.1, z, 0.04);
    B.box('bulb', 0.14, 0.02, 0.18, x, y + 0.01, z);
  }

  function chandelier(x, y, z, r, hang) { // wheel chandelier
    const t = new THREE.TorusGeometry(r, 0.035, 8, 32);
    B.add('iron', t, [x, y, z], [Math.PI / 2, 0, 0]);
    for (let i = 0; i < 8; i++) {
      const a = i / 8 * Math.PI * 2, px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
      B.rod('trim', V(px, y, pz), V(px, y + 0.13, pz), 0.025, { seg: 6 });
      B.box('bulb', 0.045, 0.09, 0.045, px, y + 0.18, pz);
      if (i % 2 === 0) B.rod('iron', V(px, y, pz), V(x, y + hang, z), 0.008, { seg: 4, caps: false });
    }
  }
  chandelier(0, 4.7, 2.6, 0.7, 2.4);
  lamp(interiorGroup, lights.interior, 0, 4.7, 2.6, 28, 13);
  for (const [x, y, z, p] of [[-4, 3.05, 0.5, 11], [4.6, 3.05, -1.2, 13], [9, 2.95, 0.3, 9],
                              [-2, 6.3, -1.8, 10], [5.1, 6.3, -0.4, 9]]) {
    B.rod('iron', V(x, y + 0.1, z), V(x, y + 0.4, z), 0.012, { caps: false });
    B.add('iron', new THREE.ConeGeometry(0.24, 0.16, 16, 1, true), [x, y + 0.08, z]);
    B.add('bulb', new THREE.SphereGeometry(0.07, 12, 8), [x, y, z]);
    lamp(interiorGroup, lights.interior, x, y - 0.12, z, p, 9);
  }
  const fireLight = lamp(interiorGroup, lights.interior, fx, 1.35, -3.3, 9, 8, 0xff7a2a);

  /* ========================= FURNITURE ========================= */
  function table(x, z, w, d, h, y = 0.6) {
    B.soft('plank', w, 0.08, d, x, y + h, z, 0.025);
    for (const sx of [-1, 1]) for (const sz of [-1, 1])
      B.rod('log', V(x + sx * (w / 2 - 0.12), y, z + sz * (d / 2 - 0.12)),
                   V(x + sx * (w / 2 - 0.12), y + h, z + sz * (d / 2 - 0.12)), 0.06);
    collide(x - w / 2, y, z - d / 2, x + w / 2, y + h, z + d / 2);
  }
  function sofa(x, z, w, ry, key) {
    const g = new THREE.Group(), S = new Batch(M);
    S.soft('trim', w, 0.22, 0.95, 0, 0.24, 0, 0.04);
    const n = Math.max(1, Math.round(w / 0.85)), cw = (w - 0.3) / n;
    for (let i = 0; i < n; i++) {
      const cx = -(w - 0.3) / 2 + cw * (i + 0.5);
      S.soft(key, cw - 0.02, 0.2, 0.72, cx, 0.45, 0.08, 0.09);
      S.soft(key, cw - 0.02, 0.56, 0.22, cx, 0.77, -0.33, 0.1, [-0.12, 0, 0]);
    }
    for (const s of [-1, 1]) {
      S.soft(key, 0.17, 0.36, 0.9, s * (w / 2 - 0.08), 0.52, 0, 0.07);
      S.rod('log', V(s * w / 2, 0.73, -0.45), V(s * w / 2, 0.73, 0.5), 0.07);
      for (const zz of [-0.4, 0.4]) S.rod('log', V(s * (w / 2 - 0.05), 0, zz), V(s * (w / 2 - 0.05), 0.72, zz), 0.06);
    }
    S.build(g); g.position.set(x, 0.6, z); g.rotation.y = ry; root.add(g);
    root.updateMatrixWorld(true);
    const bb = new THREE.Box3().setFromObject(g); colliders.push(bb);
  }
  function bed(x, y, z, ry, key) {
    const g = new THREE.Group(), S = new Batch(M);
    S.soft('trim', 1.5, 0.24, 2.15, 0, 0.28, 0);
    S.soft('linen', 1.42, 0.22, 2.02, 0, 0.5, 0, 0.09);
    S.soft(key, 1.5, 0.08, 1.35, 0, 0.64, 0.34, 0.04);
    for (const px of [-0.35, 0.35]) S.soft('linen', 0.6, 0.15, 0.36, px, 0.68, -0.76, 0.07);
    for (const px of [-0.76, 0.76]) for (const pz of [-1.08, 1.08])
      S.rod('log', V(px, 0, pz), V(px, pz < 0 ? 1.2 : 0.8, pz), 0.08);
    for (const [pz, h] of [[-1.08, 1.1], [-1.08, 0.75], [1.08, 0.7]])
      S.rod('log', V(-0.76, h, pz), V(0.76, h, pz), 0.065);
    S.build(g); g.position.set(x, y, z); g.rotation.y = ry; root.add(g);
    root.updateMatrixWorld(true);
    colliders.push(new THREE.Box3().setFromObject(g));
  }
  function shelves(x, y, z, w, h) { // back against -z
    for (const s of [-1, 1]) B.soft('trim', 0.07, h, 0.34, x + s * w / 2, y + h / 2, z);
    B.box('trim', w, h, 0.03, x, y + h / 2, z - 0.17, null, 0.7);
    for (let i = 0; i <= 4; i++) {
      const sy = y + 0.08 + i * (h - 0.15) / 4;
      B.soft('plank', w, 0.05, 0.34, x, sy, z);
      if (i === 4) continue;
      let bx = x - w / 2 + 0.1;
      while (bx < x + w / 2 - 0.15) {
        const t = rr(0.035, 0.09), bh = rr(0.2, 0.34);
        if (rnd() > 0.18) B.soft(['fabricR', 'fabricG', 'linen', 'trim'][Math.floor(rnd() * 4)],
          t, bh, 0.23, bx + t / 2, sy + 0.025 + bh / 2, z, 0.008);
        bx += t + 0.008;
      }
    }
    collide(x - w / 2, y, z - 0.2, x + w / 2, y + h, z + 0.2);
  }

  // great room
  B.soft('rug', 3.8, 0.025, 2.9, 0.6, 0.615, -1.5, 0.01);
  sofa(0.7, -0.35, 2.4, Math.PI, 'fabricG');
  sofa(-1.65, -2.0, 1.1, Math.PI / 2, 'fabricR');
  sofa(3.1, -2.6, 1.1, -Math.PI / 2.4, 'fabricR');
  table(0.8, -1.9, 1.3, 0.7, 0.42);
  table(4.7, -0.9, 1.3, 2.1, 0.77);
  shelves(-4.3, 0.6, -4.1, 1.6, 2.3);
  // kitchen run
  for (let x = 3.05; x < 6.5; x += 0.7) {
    if (Math.abs(x - 3.75) < 0.1) continue;
    B.soft('trim', 0.68, 0.84, 0.62, x, 1.02, -3.98, 0.02);
    B.soft('plank', 0.56, 0.62, 0.03, x, 1.0, -3.66, 0.015);
    B.soft('iron', 0.14, 0.025, 0.03, x, 1.23, -3.63, 0.008);
    B.soft('stone', 0.71, 0.07, 0.7, x, 1.48, -3.97, 0.015);
  }
  B.soft('iron', 0.68, 0.92, 0.66, 3.75, 1.06, -3.96, 0.05);        // wood stove
  B.box('bulb', 0.34, 0.16, 0.02, 3.75, 0.98, -3.62, null, 0.35);
  B.rod('iron', V(3.75, 1.5, -4.15), V(3.75, 3.6, -4.15), 0.09);
  for (const dx of [-0.17, 0.17]) B.add('iron', new THREE.TorusGeometry(0.11, 0.018, 6, 20), [3.75 + dx, 1.535, -3.92], [Math.PI / 2, 0, 0]);
  B.soft('iron', 0.5, 0.04, 0.4, 5.15, 1.52, -3.95, 0.01);          // sink
  B.rod('iron', V(5.15, 1.5, -4.18), V(5.15, 1.8, -4.18), 0.025);
  B.rod('iron', V(5.15, 1.8, -4.18), V(5.15, 1.78, -3.98), 0.022);
  collide(2.7, 0, -4.4, 6.9, 1.52, -3.62);
  // antlers over mantel
  B.soft('trim', 0.34, 0.42, 0.06, fx, 2.85, -3.52, 0.08);
  for (const s of [-1, 1]) {
    const c = new THREE.CatmullRomCurve3([V(0, 0, 0), V(s * 0.25, 0.1, 0.12), V(s * 0.55, 0.3, 0.14), V(s * 0.6, 0.65, 0.08)]);
    const t = new THREE.TubeGeometry(c, 20, 0.032, 6); boxUV(t);
    B.add('linen', t, [fx, 2.9, -3.45], null, 0.8);
    for (const u of [0.35, 0.6, 0.82]) {
      const p = c.getPoint(u).add(V(fx, 2.9, -3.45));
      B.rod('linen', p, p.clone().add(V(-s * 0.05, 0.24, 0.02)), 0.022, { r2: 0.004, caps: false, tint: 0.8 });
    }
  }
  // wing bunkroom
  bed(9.9, 0.6, -1.9, -Math.PI / 2, 'fabricR');
  shelves(8.1, 0.6, -2.62, 1.2, 1.9);
  B.soft('trim', 1.1, 0.5, 0.6, 10.45, 0.85, 1.9, 0.08);
  for (const dx of [-0.35, 0.35]) B.box('iron', 0.06, 0.52, 0.62, 10.45 + dx, 0.85, 1.9);
  collide(9.9, 0, 1.6, 11, 1.1, 2.2);
  B.soft('rug', 1.8, 0.02, 1.3, 8.8, 0.61, 0.4, 0.008);
  // upstairs
  bed(5.6, 3.7, -2.5, 0, 'fabricG');
  bed(-4.2, 3.7, -2.9, 0, 'fabricR');
  table(-1.4, -3.55, 1.4, 0.65, 0.76, 3.7);
  shelves(5.0, 3.7, 3.5, 1.2, 1.3);
  B.soft('rug', 2.4, 0.02, 1.8, -1, 3.71, -1.4, 0.008);

  /* ====================== PICKABLE PROPS ====================== */
  function prop(name, x, y, z, make, mass = 2, ry = 0) {
    const g = new THREE.Group(), P = new Batch(M);
    make(P); P.build(g);
    g.name = name; g.position.set(x, y, z); g.rotation.y = ry;
    g.userData = { pickable: true, mass };
    g.traverse(o => { if (o !== g) o.userData.pickRoot = g; });
    root.add(g); pickables.push(g); return g;
  }
  const chair = P => {
    P.soft('plank', 0.48, 0.06, 0.46, 0, 0.47, 0);
    for (const x of [-0.2, 0.2]) {
      P.rod('log', V(x, 0, 0.18), V(x, 0.45, 0.18), 0.032);
      P.rod('log', V(x, 0, -0.19), V(x, 1.02, -0.22), 0.035);
    }
    for (const y of [0.72, 0.93]) P.soft('trim', 0.44, 0.09, 0.03, 0, y, -0.215);
  };
  for (const z of [-1.45, -0.35]) {
    prop('chair', 3.65, 0.6, z, chair, 5, Math.PI / 2);
    prop('chair', 5.75, 0.6, z, chair, 5, -Math.PI / 2);
  }
  prop('deskChair', -1.4, 3.7, -2.9, chair, 5, Math.PI);
  prop('porchChair', -5.5, 0.6, 6.0, chair, 5, 0.4);
  prop('porchChair', 4.6, 0.6, 6.1, chair, 5, -0.5);

  const mug = P => {
    P.rod('linen', V(0, 0, 0), V(0, 0.11, 0), 0.045, { caps: false });
    P.add('linen', new THREE.CircleGeometry(0.045, 10), [0, 0.005, 0], [-Math.PI / 2, 0, 0]);
    P.add('linen', new THREE.TorusGeometry(0.03, 0.008, 6, 12), [0.052, 0.055, 0]);
  };
  prop('mug', 0.5, 1.06, -1.9, mug, 0.3);
  prop('mug', 4.4, 1.41, -0.6, mug, 0.3);
  prop('mug', 4.95, 1.41, -1.4, mug, 0.3, 2);
  prop('book', 1.15, 1.06, -1.85, P => {
    P.soft('fabricR', 0.26, 0.05, 0.19, 0, 0.025, 0, 0.008);
    P.box('linen', 0.25, 0.035, 0.18, 0.012, 0.025, 0);
  }, 0.5, 0.4);
  const crate = P => {
    P.box('plank', 0.56, 0.5, 0.56, 0, 0.27, 0, null, 0.8);
    for (const x of [-0.27, 0.27]) for (const z of [-0.27, 0.27]) P.soft('trim', 0.07, 0.54, 0.07, x, 0.27, z, 0.01);
    for (const y of [0.04, 0.5]) for (const s of [-0.285, 0.285]) {
      P.soft('trim', 0.56, 0.07, 0.03, 0, y, s, 0.008);
      P.soft('trim', 0.03, 0.07, 0.56, s, y, 0, 0.008);
    }
  };
  prop('crate', 10.45, 0.6, 0.9, crate, 8, 0.2);
  prop('crate', 6.45, 0.6, 5.1, crate, 8, -0.15);
  prop('crate', -7.9, 0, -2.0, crate, 8, 0.5);
  const barrel = P => {
    const pts = [[0, 0], [0.26, 0], [0.32, 0.22], [0.34, 0.42], [0.32, 0.62], [0.26, 0.85], [0, 0.85]]
      .map(p => new THREE.Vector2(...p));
    const g = new THREE.LatheGeometry(pts, 20);
    P.add('plank', g, null, null, 0.75);
    for (const [y, r] of [[0.07, 0.282], [0.25, 0.325], [0.6, 0.325], [0.78, 0.282]])
      P.add('iron', new THREE.TorusGeometry(r, 0.016, 6, 28), [0, y, 0], [Math.PI / 2, 0, 0]);
  };
  prop('barrel', -6.55, 0.6, 5.1, barrel, 20);
  prop('barrel', 11.55, 0, 1.3, barrel, 20);
  prop('extinguisher', 7.45, 0.6, 2.55, P => {
    P.rod('fabricR', V(0, 0, 0), V(0, 0.48, 0), 0.085, { seg: 16, caps: false, tint: 1.6 });
    P.add('fabricR', new THREE.SphereGeometry(0.085, 16, 8, 0, 6.29, 0, 1.57), [0, 0.48, 0], null, 1.6);
    P.rod('iron', V(0, 0.54, 0), V(0, 0.63, 0), 0.025);
    P.soft('iron', 0.14, 0.025, 0.035, 0.04, 0.63, 0);
  }, 4);
  prop('bucket', 2.75, 0.6, -3.35, P => {
    P.rod('iron', V(0, 0, 0), V(0, 0.3, 0), 0.13, { r2: 0.17, caps: false, seg: 16 });
    P.add('iron', new THREE.CircleGeometry(0.13, 16), [0, 0.01, 0], [-Math.PI / 2, 0, 0]);
    P.add('iron', new THREE.TorusGeometry(0.17, 0.01, 5, 24, Math.PI), [0, 0.3, 0]);
  }, 2);
  prop('lantern', -0.9, 4.46, -3.55, P => {
    P.box('iron', 0.17, 0.04, 0.17, 0, 0.02, 0);
    P.box('bulb', 0.09, 0.18, 0.09, 0, 0.13, 0);
    P.box('iron', 0.17, 0.04, 0.17, 0, 0.245, 0);
    P.add('iron', new THREE.TorusGeometry(0.06, 0.008, 5, 16, Math.PI), [0, 0.26, 0]);
  }, 1);
  const axe = P => {
    P.rod('plank', V(0, 0, 0), V(0, 0.8, 0), 0.025);
    P.soft('iron', 0.22, 0.13, 0.045, 0.08, 0.74, 0, 0.012);
  };
  prop('axe', -8.7, 0.5, 3.9, axe, 3, 0.7);
  const splitLog = P => P.rod('log', V(-0.25, 0.09, 0), V(0.25, 0.09, 0), 0.09);
  for (let i = 0; i < 6; i++)
    prop('firewood', fx + 1.55 + (i % 3) * 0.02, 0.6 + Math.floor(i / 2) * 0.17, -3.65 + (i % 2) * 0.19, splitLog, 1.5, rr(-0.1, 0.1));

  /* ============================ SITE ============================ */
  if (site) buildSite(B, M, root, collide, rr, rnd, prop, splitLog);

  B.build(root);

  /* ====================== PLACEMENT & API ====================== */
  root.position.copy(position); root.rotation.y = rotationY;
  scene.add(root);
  root.updateMatrixWorld(true);
  colliders.forEach(b => b.applyMatrix4(root.matrixWorld)); // AABBs: use 90° rotation steps
  doors.forEach(d => d.closedBox = d.collider.clone());

  let time = 0, night = 0;
  const api = {
    group: root, colliders, walkables, doors, pickables, lights,
    /** Toggle the door that owns the given object (or any of its ancestors). */
    toggleDoor(obj) {
      for (let o = obj; o; o = o.parent)
        if (o.userData.door) { o.userData.door.open = !o.userData.door.open; return true; }
      return false;
    },
    /** Look-and-press-E helper. */
    interact(raycaster, maxDist = 3) {
      const hit = raycaster.intersectObject(root, true)
        .find(h => h.object.visible && h.object.material !== M.fire);
      return !!hit && hit.distance <= maxDist && api.toggleDoor(hit.object);
    },
    setTimeOfDay(hour) {
      const sun = Math.sin((hour - 6) / 12 * Math.PI);
      night = 1 - THREE.MathUtils.smoothstep(sun, -0.1, 0.4);
      lights.interior.forEach(l => l.intensity = l.userData.base * (0.3 + 0.7 * night));
      lights.exterior.forEach(l => l.intensity = l.userData.base * night);
      M.bulb.emissiveIntensity = 0.3 + 2.2 * night;
    },
    update(dt) {
      time += dt;
      for (const d of doors) {
        d.t = THREE.MathUtils.damp(d.t, d.open ? 1 : 0, 6, dt);
        d.pivot.rotation.y = d.base + d.dir * d.t * 1.65;
        if (d.t > 0.3) d.collider.makeEmpty(); else d.collider.copy(d.closedBox);
      }
      flames.forEach((f, i) => {
        f.scale.y = 0.8 + 0.3 * Math.sin(time * (7 + i)) + 0.15 * Math.sin(time * 17 + i * 3);
        f.rotation.y += dt * (i % 2 ? 2 : -2);
      });
      fireLight.intensity = fireLight.userData.base * (0.5 + 0.5 * night)
        * (0.9 + 0.1 * Math.sin(time * 13) + 0.07 * Math.sin(time * 29));
    }
  };
  api.setTimeOfDay(16);
  return api;
}

/* ====================== SITE DRESSING ====================== */
function buildSite(B, M, root, collide, rr, rnd, prop, splitLog) {
  // gravel paths (ribbons along curves)
  const path = (pts, width, y) => {
    const curve = new THREE.CatmullRomCurve3(pts.map(p => V(p[0], 0, p[1])));
    const n = 60, pos = [], uv = [], idx = [];
    for (let i = 0; i <= n; i++) {
      const p = curve.getPoint(i / n), t = curve.getTangent(i / n);
      const side = V(-t.z, 0, t.x).multiplyScalar(width / 2 * rr(0.85, 1.15));
      for (const s of [1, -1]) {
        const q = p.clone().addScaledVector(side, s);
        pos.push(q.x, y, q.z); uv.push(q.x, q.z);
      }
      if (i < n) { const k = i * 2; idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx); g.computeVertexNormals();
    if (g.attributes.normal.getY(0) < 0) {
      idx.reverse(); g.setIndex(idx); g.computeVertexNormals();
    }
    B.add('gravel', g);
  };
  path([[0, 9.2], [0.4, 11.5], [-2, 14], [-1, 18], [1, 23]], 2.6, 0.025);
  path([[-1.5, 13.5], [-6, 11], [-10, 7], [-14, 2], [-17, -5]], 1.7, 0.02);
  path([[0, 10], [5, 8], [9, 6], [14, 5]], 1.8, 0.015);

  // rocks
  const rock = (x, z, s) => {
    const g = new THREE.DodecahedronGeometry(s, 1);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { // position-based jitter keeps the mesh closed
      const k = 1 + 0.18 * Math.sin(p.getX(i) * 13.1 / s + p.getY(i) * 7.7 / s + p.getZ(i) * 11.3 / s);
      p.setXYZ(i, p.getX(i) * k, p.getY(i) * k * 0.65, p.getZ(i) * k);
    }
    g.computeVertexNormals(); boxUV(g);
    B.add('stone', g, [x, s * 0.3, z], [0, rnd() * 6, 0], rr(0.8, 1.15));
    if (s > 0.45) collide(x - s, 0, z - s, x + s, s, z + s);
  };
  [[-9, 8, .7], [-8.4, 8.6, .35], [4, 11.5, .5], [-5, 15, .6], [13, -2, .8], [-10, -5, .9], [7, 13, .3], [3, 16, .4]]
    .forEach(r => rock(...r));
  for (let i = 0; i < 90; i++) {
    const a = rnd() * Math.PI * 2, d = rr(9.5, 19);
    rock(Math.cos(a) * d, Math.sin(a) * d * 0.85, rr(0.06, 0.2));
  }

  // stacked log pile, front right
  for (let row = 0; row < 4; row++) for (let i = 0; i < 5 - row; i++) {
    const x = 9.2 + i * 0.44 + row * 0.22, y = 0.22 + row * 0.38;
    B.rod('log', V(x, y, 7.6 + rr(-0.15, 0.15)), V(x, y, 10.2 + rr(-0.15, 0.15)), 0.21, { seg: 12, tint: rr(0.75, 1.1) });
  }
  for (const z of [8, 9.8]) for (const x of [8.92, 11.24]) B.rod('trim', V(x, 0, z), V(x, 0.7, z), 0.06);
  collide(8.9, 0, 7.5, 11.3, 1.55, 10.3);
  for (let i = 0; i < 8; i++)
    prop('splitLog', rr(8, 9), 0, rr(10.6, 11.6), splitLog, 1.5, rnd() * 6);
  // stumps
  for (const [x, z, r] of [[-8.8, 4.0, .38], [-11, 11, .3], [12.5, 11, .34]]) {
    B.rod('log', V(x, 0, z), V(x, 0.5, z), r * 1.15, { r2: r, seg: 14, tint: 0.65 });
    collide(x - r, 0, z - r, x + r, 0.5, z + r);
  }

  // grass tufts (instanced)
  const blade = new THREE.ConeGeometry(0.025, 0.28, 3); blade.translate(0, 0.14, 0);
  const tuft = mergeGeometries([-0.35, 0, 0.35].map((a, i) => blade.clone().rotateZ(a).rotateY(i * 2.1)));
  const gm = new THREE.InstancedMesh(tuft, new THREE.MeshStandardMaterial({ color: 0x66782f, roughness: 1 }), 2200);
  const d = new THREE.Object3D();
  for (let i = 0, n = 0; i < 6000 && n < 2200; i++) {
    const x = rr(-22, 22), z = rr(-18, 22);
    const onBuilding = x > -7.8 && x < 11.8 && z > -5.2 && z < 9.6;
    const onPath = Math.abs(x) < 2.5 && z > 8;
    if (onBuilding || onPath) continue;
    d.position.set(x, 0, z); d.rotation.y = rnd() * 6; d.scale.setScalar(rr(0.5, 1.4)); d.updateMatrix();
    gm.setMatrixAt(n++, d.matrix); gm.count = n;
  }
  gm.receiveShadow = true; root.add(gm);

  // pine forest (instanced): ragged drooping boughs
  const tiers = [];
  for (let t = 0; t < 11; t++) {
    const k = t / 11, r = 2.3 * (1 - k) + 0.3;
    const c = new THREE.ConeGeometry(r, 1.35, 18, 2, true);
    const p = c.attributes.position;
    for (let i = 0; i < p.count; i++) if (p.getY(i) < -0.6) {
      const a = Math.atan2(p.getZ(i), p.getX(i)), j = Math.round(a * 18 / (Math.PI * 2));
      const s = (j & 1) ? 0.68 : 1.12;
      p.setXYZ(i, p.getX(i) * s, p.getY(i) - ((j & 1) ? -0.1 : 0.18), p.getZ(i) * s);
    }
    c.computeVertexNormals(); c.rotateY(t * 1.7); c.translate(0, 2.2 + t * 0.68, 0);
    tiers.push(c.toNonIndexed());
  }
  const foliage = mergeGeometries(tiers);
  foliage.setAttribute('color', new THREE.BufferAttribute(new Float32Array(foliage.attributes.position.count * 3).fill(1), 3));
  const trunk = new THREE.CylinderGeometry(0.08, 0.34, 8, 9); trunk.translate(0, 4, 0);
  trunk.setAttribute('color', new THREE.BufferAttribute(new Float32Array(trunk.attributes.position.count * 3).fill(0.5), 3));
  const spots = [];
  for (let i = 0; i < 2000 && spots.length < 130; i++) {
    const x = rr(-36, 36), z = rr(-34, 26);
    if ((x / 17) ** 2 + (z / 14) ** 2 < 1 || (Math.abs(x) < 6 && z > 8)) continue;
    if (spots.some(s => Math.hypot(s[0] - x, s[1] - z) < 3.2)) continue;
    spots.push([x, z]);
  }
  const fm = new THREE.InstancedMesh(foliage, M.needle, spots.length);
  const tm = new THREE.InstancedMesh(trunk, M.log, spots.length);
  spots.forEach(([x, z], i) => {
    d.position.set(x, 0, z); d.rotation.set(0, rnd() * 6, 0); d.scale.setScalar(rr(0.65, 1.25)); d.updateMatrix();
    fm.setMatrixAt(i, d.matrix); tm.setMatrixAt(i, d.matrix);
    collide(x - 0.3, 0, z - 0.3, x + 0.3, 5, z + 0.3);
  });
  fm.castShadow = tm.castShadow = fm.receiveShadow = true;
  root.add(fm, tm);
}