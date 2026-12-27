import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const UP = new THREE.Vector3(0, 1, 0);

/** Non-indexed geometry with world-scale UVs (no stretching on slopes). */
function prepare(geo, mat) {
  const keep = geo.userData.uvScale;
  const g = geo.index ? geo.toNonIndexed() : geo;
  const tile = mat.userData.tile;
  if (!tile) return g;
  const p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv;
  if (keep) {                                        // cylinders keep their wrap-around UVs
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * keep[0] / tile, uv.getY(i) * keep[1] / tile);
    return g;
  }
  const P = new THREE.Vector3(), N = new THREE.Vector3(), U = new THREE.Vector3(), V = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    P.fromBufferAttribute(p, i); N.fromBufferAttribute(n, i);
    if (Math.abs(N.y) > 0.999) U.set(1, 0, 0); else U.crossVectors(UP, N).normalize();
    V.crossVectors(N, U);
    uv.setXY(i, P.dot(U) / tile, P.dot(V) / tile);
  }
  return g;
}

/** Merge [geometry, material] pairs into ONE mesh (used for doors and props). */
export function bake(parts) {
  const by = new Map();
  for (const [g, m] of parts) (by.get(m) ?? by.set(m, []).get(m)).push(prepare(g, m));
  const mats = [...by.keys()];
  const merged = mergeGeometries([...by.values()].map(list => mergeGeometries(list)), true);
  const mesh = new THREE.Mesh(merged, mats);
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

// ---------- geometry shorthands ----------
export function place(g, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  if (rx) g.rotateX(rx);
  if (ry) g.rotateY(ry);
  if (rz) g.rotateZ(rz);
  return g.translate(x, y, z);
}
export const B = (m, x, y, z, w, h, d, rx, ry, rz) => [place(new THREE.BoxGeometry(w, h, d), x, y, z, rx, ry, rz), m];
export const C = (m, x, y, z, rt, rb, h, rx, ry, rz, seg = 16) =>
  [place(new THREE.CylinderGeometry(rt, rb, h, seg), x, y, z, rx, ry, rz), m];
export const T = (m, x, y, z, r, tube, rx, ry, rz) =>
  [place(new THREE.TorusGeometry(r, tube, 10, 32), x, y, z, rx, ry, rz), m];
export function R(m, a, b, r) {                      // round rod between two points
  const A = new THREE.Vector3(...a), D = new THREE.Vector3(...b).sub(A), len = D.length();
  const g = new THREE.CylinderGeometry(r, r, len, 8);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, D.clone().normalize()));
  g.translate(A.x + D.x / 2, A.y + D.y / 2, A.z + D.z / 2);
  return [g, m];
}

const HIDDEN = new THREE.MeshBasicMaterial({ visible: false });

export class Structure {
  constructor(name, mats) {
    this.M = mats;
    this.group = new THREE.Group(); this.group.name = name;
    this.buckets = new Map();
    this.localSolids = []; this.colliders = []; this.walkables = [];
    this.doors = []; this.pickables = []; this.lights = [];
  }
  // ----- static geometry (batched per material) -----
  add(...parts) {
    for (const [g, m] of parts) (this.buckets.get(m) ?? this.buckets.set(m, []).get(m)).push(prepare(g, m));
  }
  box(...a) { this.add(B(...a)); }
  span(m, x0, y0, z0, x1, y1, z1) {
    this.box(m, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, x1 - x0, y1 - y0, z1 - z0);
  }
  prism(m, pts, depth) {
    const s = new THREE.Shape(pts.map(p => new THREE.Vector2(p[0], p[1])));
    return [new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false }), m];
  }
  // Roof slabs: slopeX = cross-section in XY (ridge along Z); slopeZ = cross-section in ZY.
  slopeX(m, x0, y0, x1, y1, z0, z1, th = 0.1) {
    const dx = x1 - x0, dy = y1 - y0;
    this.box(m, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, Math.hypot(dx, dy), th, z1 - z0, 0, 0, Math.atan(dy / dx));
  }
  slopeZ(m, z0, y0, z1, y1, x0, x1, th = 0.1) {
    const dz = z1 - z0, dy = y1 - y0;
    this.box(m, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, x1 - x0, th, Math.hypot(dz, dy), -Math.atan(dy / dz));
  }
  // ----- physics -----
  solid(x0, y0, z0, x1, y1, z1) {
    this.localSolids.push(new THREE.Box3(new THREE.Vector3(x0, y0, z0), new THREE.Vector3(x1, y1, z1)));
  }
  walkMesh(geo) {
    const m = new THREE.Mesh(geo, HIDDEN);
    m.userData.walkable = true;
    this.group.add(m); this.walkables.push(m);
  }
  walk(x0, z0, x1, z1, y) {
    this.walkMesh(place(new THREE.BoxGeometry(x1 - x0, 0.04, z1 - z0), (x0 + x1) / 2, y - 0.02, (z0 + z1) / 2));
  }
  /** Visible floor slab + walkable surface. */
  floor(m, x0, z0, x1, z1, y, th = 0.12) { this.span(m, x0, y - th, z0, x1, y, z1); this.walk(x0, z0, x1, z1, y); }

  /** Axis-aligned stair from a=[x,y,z] (bottom) to b (top). closed: -1/+1 = blocked side. */
  stairs(a, b, width, closed = 0, mat = this.M.wood) {
    const alongX = Math.abs(b[0] - a[0]) > Math.abs(b[2] - a[2]);
    const run = alongX ? b[0] - a[0] : b[2] - a[2], rise = b[1] - a[1];
    const n = Math.ceil(rise / 0.2), len = Math.hypot(run, rise), ang = Math.atan(rise / run);
    const at = (d, y, s) => alongX ? [a[0] + d, y, a[2] + s] : [a[0] + s, y, a[2] + d];
    const bx = (m, p, along, h, across) => this.box(m, ...p, alongX ? along : across, h, alongX ? across : along);
    for (let i = 0; i < n; i++) {
      bx(mat, at(run * (i + 0.5) / n, a[1] + rise * (i + 1) / n - 0.03, 0), Math.abs(run) / n + 0.04, 0.05, width);
      bx(mat, at(run * i / n, a[1] + rise * (i + 0.5) / n, 0), 0.03, rise / n, width);
    }
    const slant = (m, s, lift, h, w) => {
      const p = at(run / 2, a[1] + rise / 2 + lift, s);
      if (alongX) this.box(m, ...p, len, h, w, 0, 0, ang); else this.box(m, ...p, w, h, len, -ang);
    };
    for (const s of [-width / 2, width / 2]) slant(mat, s, -0.12, 0.26, 0.05);
    if (closed) {
      const s = closed * width / 2;
      slant(this.M.trim, s, 0.95, 0.07, 0.07);                       // handrail
      for (let i = 0; i <= n; i += 2)
        bx(this.M.trim, at(run * i / n, a[1] + rise * i / n + 0.48, s), 0.04, 0.95, 0.04);
      for (let i = 1; i < 8; i++) {                                   // stepped side colliders
        const p = at(run * i / 8, 0, s), q = at(run * (i + 1) / 8, 0, s);
        this.solid(Math.min(p[0], q[0]) - (alongX ? 0 : 0.04), a[1], Math.min(p[2], q[2]) - (alongX ? 0.04 : 0),
          Math.max(p[0], q[0]) + (alongX ? 0 : 0.04), a[1] + rise * i / 8 - 0.05, Math.max(p[2], q[2]) + (alongX ? 0.04 : 0));
      }
    }
    const ramp = new THREE.BoxGeometry(alongX ? len : width, 0.1, alongX ? width : len);
    if (alongX) ramp.rotateZ(ang); else ramp.rotateX(-ang);
    this.walkMesh(ramp.translate(...at(run / 2, a[1] + rise / 2 - 0.05, 0)));
  }

  /** Box in wall space: u along wall, d = distance outward from wall centre plane. */
  wbox(w, m, u, y, d, du, dy, dd) {
    if (w.axis === 'x') this.box(m, u, y, w.c + d * w.sign, du, dy, dd);
    else this.box(m, w.c + d * w.sign, y, u, dd, dy, du);
  }
  /** Two-skin wall with real openings. holes: {a, b, bottom, top}. */
  wall(w) {
    const { from, to, y0, y1, t = 0.2, holes = [] } = w;
    const cuts = [...new Set([from, to, ...holes.flatMap(h => [h.a, h.b])])].filter(v => v >= from && v <= to).sort((p, q) => p - q);
    for (let i = 0; i < cuts.length - 1; i++) {
      const a = cuts[i], b = cuts[i + 1], mid = (a + b) / 2, u = mid, du = b - a;
      const emit = (lo, hi) => {
        if (hi - lo < 0.01) return;
        this.wbox(w, w.out, u, (lo + hi) / 2, t / 4, du, hi - lo, t / 2);
        this.wbox(w, w.inner, u, (lo + hi) / 2, -t / 4, du, hi - lo, t / 2);
        if (w.axis === 'x') this.solid(a, lo, w.c - t / 2, b, hi, w.c + t / 2);
        else this.solid(w.c - t / 2, lo, a, w.c + t / 2, hi, b);
      };
      let y = y0;
      for (const h of holes.filter(h => h.a < mid && h.b > mid).sort((p, q) => p.bottom - q.bottom)) {
        emit(y, Math.min(h.bottom, y1)); y = Math.max(y, h.top);
      }
      emit(y, y1);
    }
  }
  /** Double-hung window: casing, sill, header, sashes, muntins, glass. Fill the matching hole. */
  window(w, o, t = 0.2) {
    const M = this.M, u = (o.a + o.b) / 2, y = (o.bottom + o.top) / 2, W = o.b - o.a, H = o.top - o.bottom, f = t / 2;
    for (const d of [f + 0.025, -f - 0.02]) {
      for (const s of [-1, 1]) this.wbox(w, M.trim, u + s * (W / 2 + 0.05), y, d, 0.1, H + 0.1, 0.05);
      this.wbox(w, M.trim, u, o.top + 0.07, d, W + 0.26, 0.14, 0.06);
      this.wbox(w, M.trim, u, o.bottom - 0.05, d, W + 0.2, 0.1, 0.06);
    }
    this.wbox(w, M.trim, u, o.bottom - 0.02, f + 0.07, W + 0.28, 0.05, 0.16);     // sill nose
    this.wbox(w, M.trim, u, o.top + 0.16, f + 0.05, W + 0.34, 0.04, 0.11);        // drip cap
    for (const [dy, d] of [[-H / 4, 0.02], [H / 4, -0.02]]) {                    // two sashes
      for (const s of [-1, 1]) {
        this.wbox(w, M.trim, u + s * (W / 2 - 0.03), y + dy, d, 0.06, H / 2, 0.04);
        this.wbox(w, M.trim, u, y + dy + s * (H / 4 - 0.025), d, W, 0.05, 0.04);
      }
      this.wbox(w, M.trim, u, y + dy, d, 0.025, H / 2, 0.025);
      this.wbox(w, M.glass, u, y + dy, d, W - 0.08, H / 2 - 0.06, 0.008);
    }
    const gy = o.bottom, half = t / 2;                                            // glass blocks movement
    if (w.axis === 'x') this.solid(o.a, gy, w.c - half, o.b, o.top, w.c + half);
    else this.solid(w.c - half, gy, o.a, w.c + half, o.top, o.b);
  }

  // ----- dynamic objects -----
  door({ x, y, z, ry = 0, parts, swing = 0, slide = null }) {
    const pivot = new THREE.Group(), mesh = bake(parts);
    pivot.position.set(x, y, z); pivot.rotation.y = ry; pivot.add(mesh); this.group.add(pivot);
    const door = { pivot, mesh, swing, slide, ry, home: pivot.position.clone(), box: new THREE.Box3(), t: 0, target: 0 };
    door.toggle = () => { door.target = door.target ? 0 : 1; };
    mesh.userData = { interactive: 'door', door };
    this.doors.push(door);
    return door;
  }
  prop(name, parts, x, y, z, ry = 0) {
    const mesh = bake(parts);
    mesh.name = name; mesh.position.set(x, y, z); mesh.rotation.y = ry;
    mesh.userData.pickable = true;
    this.group.add(mesh); this.pickables.push(mesh);
    return mesh;
  }
  light(kind, x, y, z, intensity = 10, distance = 9) {
    const l = new THREE.PointLight(0xffc98a, intensity, distance, 2);
    l.position.set(x, y - 0.12, z); l.userData = { kind, base: intensity };
    this.group.add(l); this.lights.push(l);
    this.add([place(new THREE.SphereGeometry(0.09, 12, 8), x, y, z), kind === 'int' ? this.M.lampInt : this.M.lampExt],
      C(this.M.dark, x, y + 0.11, z, 0.05, 0.17, 0.11), C(this.M.dark, x, y + 0.24, z, 0.012, 0.012, 0.18));
  }

  finish(scene, { position = [0, 0, 0], rotationY = 0 } = {}) {
    for (const [mat, list] of this.buckets) {
      const mesh = new THREE.Mesh(mergeGeometries(list), mat);
      mesh.castShadow = !mat.transparent; mesh.receiveShadow = true;
      this.group.add(mesh);
    }
    this.buckets.clear();
    this.group.position.set(...position); this.group.rotation.y = rotationY;
    scene.add(this.group);
    this.updateColliders();
    for (const p of this.pickables) scene.attach(p);   // world-space, ready for pick-up systems
    return this;
  }
  /** Call after moving the group. Use 90° rotation steps to keep AABBs tight. */
  updateColliders() {
    this.group.updateMatrixWorld(true);
    this.colliders.length = 0;
    for (const b of this.localSolids) this.colliders.push(b.clone().applyMatrix4(this.group.matrixWorld));
    for (const d of this.doors) { d.box.setFromObject(d.mesh); this.colliders.push(d.box); }
  }
  update(dt) {
    for (const d of this.doors) {
      if (d.t === d.target) continue;
      d.t = d.target > d.t ? Math.min(1, d.t + dt * 1.4) : Math.max(0, d.t - dt * 1.4);
      const k = d.t * d.t * (3 - 2 * d.t);
      if (d.slide) d.pivot.position.copy(d.home).addScaledVector(new THREE.Vector3(...d.slide), k);
      else d.pivot.rotation.y = d.ry + d.swing * k;
      if (d.t === d.target) { d.pivot.updateWorldMatrix(true, true); d.box.setFromObject(d.mesh); }
      else d.box.makeEmpty();                           // no collision while in motion
    }
  }
}