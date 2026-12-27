import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createMaterials, canvasMaterial } from './materials.js';

/**
 * Waterfront yacht clubhouse. Local origin (0,0,0) = building centre at ground/waterline.
 * Front (water side) faces +Z.
 *
 * options: position (Vector3), rotationY (use multiples of PI/2 so AABBs stay exact),
 *          includeDocks (true), signText (null)
 */
export function createBuilding(scene, materials = {}, options = {}) {
  const M = { ...createMaterials(), ...materials };
  const group = new THREE.Group(); group.name = 'YachtClub';
  const interiorLights = new THREE.Group(); interiorLights.name = 'interiorLights';
  const exteriorLights = new THREE.Group(); exteriorLights.name = 'exteriorLights';
  group.add(interiorLights, exteriorLights);

  const colliders = [], walkables = [], doors = [], pickables = [];
  const buckets = new Map();
  let XF = null; // optional transform applied to everything emitted (used for boats)

  // Levels
  const Y0 = 1.2;          // wharf deck / ground floor
  const Y1 = Y0 + 3.6;     // second floor
  const Y2 = Y1 + 3.2;     // eaves
  const T = 0.3;           // exterior wall thickness
  const RISE = 3.2;        // main roof rise

  // ───────────────────────── geometry helpers ─────────────────────────
  // World-aligned planar UVs in metres, correct on walls, floors and slopes
  function planarUV(g) {
    const p = g.attributes.position, n = g.attributes.normal, uv = new Float32Array(p.count * 2);
    const nv = new THREE.Vector3(), pv = new THREE.Vector3(), t = new THREE.Vector3(), b = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);
    for (let i = 0; i < p.count; i++) {
      nv.fromBufferAttribute(n, i); pv.fromBufferAttribute(p, i);
      t.crossVectors(up, nv);
      if (t.lengthSq() < 1e-4) t.set(1, 0, 0); else t.normalize();
      b.crossVectors(nv, t);
      uv[i * 2] = pv.dot(t); uv[i * 2 + 1] = pv.dot(b);
    }
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  }

  function emit(geo, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, keepUV = false) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)).setPosition(x, y, z));
    if (!keepUV) planarUV(g);
    if (XF) g.applyMatrix4(XF);
    if (!buckets.has(mat)) buckets.set(mat, []);
    buckets.get(mat).push(g);
  }

  function boxGeo(w, h, d) {
    const m = Math.min(w, h, d);
    return m > 0.05 ? new RoundedBoxGeometry(w, h, d, 1, Math.min(0.025, m * 0.25)) : new THREE.BoxGeometry(w, h, d);
  }
  const box = (mat, x, y, z, w, h, d, rx = 0, ry = 0, rz = 0) => emit(boxGeo(w, h, d), mat, x, y, z, rx, ry, rz);
  const span = (mat, x0, x1, y0, y1, z0, z1) =>
    emit(new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0), mat, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  const cyl = (mat, x, y, z, r0, r1, h, seg = 12, rx = 0, rz = 0) =>
    emit(new THREE.CylinderGeometry(r0, r1, h, seg), mat, x, y, z, rx, 0, rz);

  function rod(mat, a, b, r) {
    const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A);
    const g = new THREE.CylinderGeometry(r, r, d.length(), 8);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()));
    const c = A.add(B).multiplyScalar(0.5);
    emit(g, mat, c.x, c.y, c.z);
  }

  function extrude(mat, pts, depth, x, y, z, ry = 0) {
    const shape = new THREE.Shape(pts.map((p) => new THREE.Vector2(p[0], p[1])));
    const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false });
    emit(g, mat, x, y, z, 0, ry, 0);
  }
  const chevron = (hw, rise, ov, t) => {
    const d = ov * rise / hw;
    return [[-hw - ov, -d], [0, rise], [hw + ov, -d], [hw + ov, -d + t], [0, rise + t], [-hw - ov, -d + t]];
  };

  const collide = (x0, x1, y0, y1, z0, z1) =>
    colliders.push(new THREE.Box3(new THREE.Vector3(x0, y0, z0), new THREE.Vector3(x1, y1, z1)));
  const solid = (x, y, z, w, h, d) => collide(x - w / 2, x + w / 2, y, y + h, z - d / 2, z + d / 2);

  // Invisible quads for the player's downward raycast
  const walkMat = new THREE.MeshBasicMaterial({ visible: false, side: THREE.DoubleSide });
  function quad(a, b, c, d) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([...a, ...b, ...c, ...a, ...c, ...d], 3));
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, walkMat);
    m.userData.walkable = true;
    group.add(m); walkables.push(m);
  }
  const walk = (x0, x1, y, z0, z1) => quad([x0, y, z0], [x0, y, z1], [x1, y, z1], [x1, y, z0]);

  // ───────────────────────── walls, windows, doors ─────────────────────────
  // axis 'x': wall runs along X at z=at.  axis 'z': runs along Z at x=at.
  function bar(mat, axis, at, along, y, off, len, h, th, rounded = true) {
    const [x, z, w, d] = axis === 'x' ? [along, at + off, len, th] : [at + off, along, th, len];
    if (rounded) box(mat, x, y, z, w, h, d);
    else span(mat, x - w / 2, x + w / 2, y - h / 2, y + h / 2, z - d / 2, z + d / 2);
  }

  function wall(axis, at, from, to, y, h, openings, out) {
    const t = out ? T : 0.16, s = out || 1;
    const piece = (a, b, y0, y1) => {
      if (b - a < 0.01 || y1 - y0 < 0.01) return;
      bar(out ? M.siding : M.plaster, axis, at, (a + b) / 2, (y0 + y1) / 2, s * t / 4, b - a, y1 - y0, t / 2, false);
      bar(M.plaster, axis, at, (a + b) / 2, (y0 + y1) / 2, -s * t / 4, b - a, y1 - y0, t / 2, false);
      if (axis === 'x') collide(a, b, y0, y1, at - t / 2, at + t / 2);
      else collide(at - t / 2, at + t / 2, y0, y1, a, b);
    };
    let cur = from;
    for (const o of [...openings].sort((p, q) => p.c - q.c)) {
      const a = o.c - o.w / 2, b = o.c + o.w / 2;
      piece(cur, a, y, y + h);
      piece(a, b, y, y + o.sill);
      piece(a, b, y + o.sill + o.h, y + h);
      if (o.door) doorCasing(axis, at, y, o, t);
      else windowUnit(axis, at, y, o, out);
      cur = b;
    }
    piece(cur, to, y, y + h);
    // baseboard + crown on the interior side(s), broken at doorways
    for (const side of out ? [-out] : [-1, 1]) {
      let c0 = from;
      const gaps = openings.filter((o) => o.door).sort((p, q) => p.c - q.c);
      for (const g of [...gaps, { c: to, w: 0 }]) {
        const end = g.c - g.w / 2;
        if (end > c0) bar(M.trim, axis, at, (c0 + end) / 2, y + 0.09, side * (t / 2 + 0.015), end - c0, 0.14, 0.03);
        c0 = g.c + g.w / 2;
      }
      bar(M.trim, axis, at, (from + to) / 2, y + h - 0.27, side * (t / 2 + 0.03), to - from, 0.1, 0.06);
    }
  }

  function doorCasing(axis, at, y, o, t) {
    for (const s of [-1, 1]) {
      const off = s * (t / 2 + 0.02);
      for (const e of [-1, 1]) bar(M.trim, axis, at, o.c + e * (o.w / 2 + 0.07), y + o.h / 2, off, 0.14, o.h, 0.05);
      bar(M.trim, axis, at, o.c, y + o.h + 0.09, off, o.w + 0.36, 0.18, 0.06);
    }
    bar(M.metal, axis, at, o.c, y + 0.035, 0, o.w, 0.02, t + 0.06);
  }

  function windowUnit(axis, at, y, o, out) {
    const s = y + o.sill, top = s + o.h, mid = s + o.h / 2, { c, w, h } = o;
    for (const e of [-1, 1]) {
      bar(M.trim, axis, at, c + e * (w / 2 - 0.035), mid, 0, 0.07, h, T + 0.02);          // jamb
      bar(M.trim, axis, at, c, mid + e * (h / 2 - 0.035), 0, w, 0.07, T + 0.02);          // head / bottom
      bar(M.trim, axis, at, c + e * (w / 2 + 0.06), mid, out * (T / 2 + 0.025), 0.12, h + 0.1, 0.05);
      bar(M.trim, axis, at, c + e * (w / 2 + 0.05), mid, -out * (T / 2 + 0.015), 0.1, h + 0.1, 0.03);
    }
    bar(M.trim, axis, at, c, top + 0.09, out * (T / 2 + 0.04), w + 0.3, 0.16, 0.08);       // head casing
    bar(M.metal, axis, at, c, top + 0.185, out * (T / 2 + 0.06), w + 0.36, 0.025, 0.14);   // drip cap
    bar(M.trim, axis, at, c, s - 0.04, out * (T / 2 + 0.08), w + 0.32, 0.08, 0.18);        // exterior sill
    bar(M.trim, axis, at, c, s - 0.12, out * (T / 2 + 0.03), w + 0.2, 0.09, 0.05);         // apron
    bar(M.darkwood, axis, at, c, s - 0.01, -out * (T / 2 + 0.04), w + 0.16, 0.05, 0.12);   // stool
    bar(M.trim, axis, at, c, top + 0.05, -out * (T / 2 + 0.015), w + 0.2, 0.1, 0.03);
    const n = w > 1.6 ? 3 : 2;
    for (let i = 1; i < n; i++) bar(M.trim, axis, at, c - w / 2 + i * w / n, mid, 0, 0.045, h - 0.1, 0.06);
    bar(M.trim, axis, at, c, s + h * 0.62, 0, w - 0.1, 0.045, 0.06);
    bar(M.glass, axis, at, c, mid, 0, w - 0.12, h - 0.12, 0.01, false);
    if (axis === 'x') collide(c - w / 2, c + w / 2, s, top, at - 0.08, at + 0.08);
    else collide(at - 0.08, at + 0.08, s, top, c - w / 2, c + w / 2);
  }

  const mesh = (parent, geo, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z); m.rotation.set(rx, ry, rz);
    m.castShadow = !mat.transparent; m.receiveShadow = true;
    parent.add(m);
    return m;
  };

  function leaf(parent, w, h, mat) {
    const g = (a, b, c) => boxGeo(a, b, c);
    for (const x of [0.06, w - 0.06]) mesh(parent, g(0.12, h, 0.07), mat, x, h / 2, 0);
    for (const [y, rh] of [[0.11, 0.22], [1.0, 0.14], [h - 0.07, 0.14]]) mesh(parent, g(w - 0.2, rh, 0.07), mat, w / 2, y, 0);
    mesh(parent, g(w - 0.2, 0.74, 0.035), mat, w / 2, 0.58, 0);
    mesh(parent, g(w - 0.34, 0.54, 0.055), mat, w / 2, 0.58, 0);
    mesh(parent, new THREE.BoxGeometry(w - 0.22, h - 1.2, 0.012), M.glass, w / 2, (h + 0.93) / 2, 0);
    mesh(parent, g(0.03, h - 1.2, 0.045), mat, w / 2, (h + 0.93) / 2, 0);
  }

  function registerDoor(obj, box3, apply) {
    const d = { object: obj, closedBox: box3, box: box3.clone(), t: 0, target: 0, apply };
    d.toggle = () => { d.target = d.target ? 0 : 1; };
    obj.userData.interactive = 'door';
    obj.userData.interact = d.toggle;
    obj.userData.door = d;
    group.add(obj);
    doors.push(d); colliders.push(d.box);
  }

  function swingDoor(x, y, z, yaw, delta, w, h, mat) {
    const pivot = new THREE.Group();
    pivot.position.set(x, y + 0.04, z); pivot.rotation.y = yaw;
    leaf(pivot, w - 0.015, h - 0.06, mat);
    for (const s of [-1, 1]) {
      mesh(pivot, new THREE.SphereGeometry(0.045, 12, 8), M.brass, w - 0.13, 1.02, s * 0.09);
      mesh(pivot, new THREE.CylinderGeometry(0.015, 0.015, 0.07, 8), M.brass, w - 0.13, 1.02, s * 0.055, Math.PI / 2);
    }
    const end = new THREE.Vector3(x + Math.cos(yaw) * w, y + h, z - Math.sin(yaw) * w);
    const b = new THREE.Box3().setFromPoints([new THREE.Vector3(x, y, z), end]);
    b.expandByVector(new THREE.Vector3(0.05, 0, 0.05));
    registerDoor(pivot, b, (k) => { pivot.rotation.y = yaw + delta * k; });
  }

  // ───────────────────────── pickable props ─────────────────────────
  function prop(name, x, y, z, ry, mass, build) {
    const g = new THREE.Group();
    g.name = name; g.position.set(x, y, z); g.rotation.y = ry;
    g.userData.pickable = true; g.userData.mass = mass;
    build((geo, mat, px = 0, py = 0, pz = 0, rx = 0, rY = 0, rz = 0) => mesh(g, geo, mat, px, py, pz, rx, rY, rz));
    group.add(g); pickables.push(g);
  }
  const C = (r0, r1, h, n = 14) => new THREE.CylinderGeometry(r0, r1, h, n);
  const chair = (x, y, z, ry) => prop('chair', x, y, z, ry, 5, (p) => {
    p(boxGeo(0.48, 0.06, 0.46), M.darkwood, 0, 0.46, 0);
    p(boxGeo(0.42, 0.05, 0.4), M.fabric, 0, 0.51, 0.01);
    for (const sx of [-0.2, 0.2]) {
      p(boxGeo(0.05, 0.46, 0.05), M.darkwood, sx, 0.23, 0.19);
      p(boxGeo(0.05, 0.98, 0.05), M.darkwood, sx, 0.49, -0.2);
    }
    for (const h of [0.72, 0.92]) p(boxGeo(0.42, 0.09, 0.03), M.darkwood, 0, h, -0.2);
  });
  const crate = (x, y, z, ry = 0) => prop('crate', x, y, z, ry, 9, (p) => {
    p(boxGeo(0.56, 0.5, 0.56), M.deck, 0, 0.27, 0);
    for (const h of [0.06, 0.48]) p(boxGeo(0.6, 0.07, 0.6), M.darkwood, 0, h, 0);
    for (const s of [-0.28, 0.28]) for (const t of [-0.28, 0.28]) p(boxGeo(0.06, 0.52, 0.06), M.darkwood, s, 0.27, t);
  });
  const barrel = (x, y, z) => prop('barrel', x, y, z, 0, 20, (p) => {
    const pts = [[0, 0], [0.27, 0], [0.33, 0.22], [0.35, 0.45], [0.33, 0.68], [0.27, 0.9], [0, 0.9]];
    p(new THREE.LatheGeometry(pts.map((a) => new THREE.Vector2(...a)), 20), M.darkwood);
    for (const [h, r] of [[0.07, 0.29], [0.28, 0.34], [0.62, 0.34], [0.83, 0.29]]) p(new THREE.TorusGeometry(r, 0.015, 6, 24), M.metal, 0, h, 0, Math.PI / 2);
  });
  const extinguisher = (x, y, z, ry = 0) => prop('extinguisher', x, y, z, ry, 6, (p) => {
    p(C(0.09, 0.09, 0.46), M.red, 0, 0.23, 0);
    p(new THREE.SphereGeometry(0.09, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), M.red, 0, 0.46, 0);
    p(C(0.025, 0.025, 0.08), M.brass, 0, 0.57, 0);
    p(boxGeo(0.14, 0.025, 0.035), M.black, 0.04, 0.62, 0);
    p(new THREE.TorusGeometry(0.08, 0.012, 6, 16, Math.PI), M.black, 0.05, 0.52, 0, 0, 0, -0.6);
  });
  const lifeRing = (x, y, z, ry) => prop('lifeRing', x, y, z, ry, 2, (p) => {
    for (let i = 0; i < 8; i++)
      p(new THREE.TorusGeometry(0.3, 0.075, 10, 8, Math.PI / 4), i % 2 ? M.trim : M.red, 0, 0, 0, 0, 0, i * Math.PI / 4);
  });
  const bottle = (x, y, z, mat) => prop('bottle', x, y, z, 0, 1, (p) => {
    p(C(0.045, 0.045, 0.2), mat, 0, 0.1, 0);
    p(C(0.018, 0.045, 0.06), mat, 0, 0.23, 0);
    p(C(0.018, 0.018, 0.08), M.brass, 0, 0.3, 0);
  });
  const cone = (x, y, z) => prop('cone', x, y, z, 0, 2, (p) => {
    p(boxGeo(0.4, 0.04, 0.4), M.black, 0, 0.02, 0);
    p(C(0.03, 0.15, 0.62), M.red, 0, 0.35, 0);
    p(C(0.075, 0.099, 0.12), M.trim, 0, 0.36, 0);
  });
  const toolbox = (x, y, z, ry = 0) => prop('toolbox', x, y, z, ry, 7, (p) => {
    p(boxGeo(0.55, 0.24, 0.26), M.red, 0, 0.12, 0);
    p(boxGeo(0.57, 0.06, 0.28), M.metal, 0, 0.25, 0);
    p(new THREE.TorusGeometry(0.12, 0.018, 6, 16, Math.PI), M.black, 0, 0.27, 0);
  });

  // ───────────────────────── wharf, pilings, stairs ─────────────────────────
  span(M.deck, -17, 17, Y0 - 0.14, Y0, -9, 12);
  walk(-17, 17, Y0, -9, 12);
  for (const z of [-9.05, 12.05]) box(M.darkwood, 0, Y0 - 0.28, z, 34.2, 0.34, 0.14);
  for (const x of [-17.05, 17.05]) box(M.darkwood, x, Y0 - 0.28, 1.5, 0.14, 0.34, 21);
  for (let x = -16.6; x <= 16.7; x += 4.15) for (let z = -8.6; z <= 11.7; z += 4) {
    cyl(M.darkwood, x, -0.35, z, 0.17, 0.2, 2.8);
    box(M.darkwood, x, Y0 - 0.25, z, 4.2, 0.2, 0.2);
  }
  // Perimeter blockers at ground level (stops walking under the wharf)
  collide(-17, -8.8, 0, 0.9, -9.1, -8.9); collide(-7.2, 17, 0, 0.9, -9.1, -8.9);
  for (const x of [-17, 17]) collide(x - 0.1, x + 0.1, 0, 0.9, -9, 12);

  function railing(x0, z0, x1, z1, y) {
    const len = Math.hypot(x1 - x0, z1 - z0);
    const at = (t, h) => [x0 + (x1 - x0) * t, y + h, z0 + (z1 - z0) * t];
    const posts = Math.max(1, Math.round(len / 1.6));
    for (let i = 0; i <= posts; i++) {
      const [px, , pz] = at(i / posts, 0);
      box(M.trim, px, y + 0.54, pz, 0.11, 1.08, 0.11);
      box(M.trim, px, y + 1.11, pz, 0.15, 0.05, 0.15);
    }
    for (let i = 1; i < len / 0.16; i++) {
      const [px, , pz] = at(i * 0.16 / len, 0);
      box(M.trim, px, y + 0.54, pz, 0.035, 0.8, 0.035);
    }
    rod(M.darkwood, at(0, 1.03), at(1, 1.03), 0.045);
    rod(M.trim, at(0, 0.14), at(1, 0.14), 0.03);
    collide(Math.min(x0, x1) - 0.05, Math.max(x0, x1) + 0.05, y, y + 1.1, Math.min(z0, z1) - 0.05, Math.max(z0, z1) + 0.05);
  }
  railing(-16.85, 11.85, -1.3, 11.85, Y0); railing(1.3, 11.85, 16.85, 11.85, Y0);
  railing(-16.85, -8.85, -16.85, 11.85, Y0); railing(16.85, -8.85, 16.85, 11.85, Y0);
  railing(-16.85, -8.85, -8.8, -8.85, Y0); railing(-7.2, -8.85, 16.85, -8.85, Y0);

  // Rear entry stair (ground -> wharf)
  for (let i = 0; i < 7; i++) {
    const h = (i + 1) * Y0 / 7, z = -11.45 + i * 0.35 + 0.175;
    span(M.darkwood, -8.75, -7.25, 0, h - 0.05, z - 0.17, z + 0.17);
    box(M.deck, -8, h - 0.03, z, 1.6, 0.06, 0.38);
  }
  quad([-8.8, 0, -11.45], [-7.2, 0, -11.45], [-7.2, Y0, -9], [-8.8, Y0, -9]);
  for (const x of [-8.85, -7.15]) {
    rod(M.trim, [x, 0.95, -11.4], [x, Y0 + 0.95, -9], 0.04);
    box(M.trim, x, 0.48, -11.4, 0.1, 0.96, 0.1);
    collide(x - 0.05, x + 0.05, 0, Y0 + 0.9, -11.4, -9);
  }

  // ───────────────────────── building shell ─────────────────────────
  span(M.hardwood, -11.85, 11.85, Y0, Y0 + 0.02, -5.85, 5.85);
  const win = (c, w, sill, h) => ({ c, w, sill, h });
  const dr = (c, w, h = 2.5) => ({ c, w, sill: 0, h, door: true });

  // ground floor
  wall('x', 6, -12.15, 12.15, Y0, 3.6, [dr(0, 2), ...[-9.5, -6.6, -3, 3, 6.6, 9.5].map((c) => win(c, 2, 0.7, 1.9))], 1);
  wall('x', -6, -12.15, 12.15, Y0, 3.6, [dr(-8, 1.1, 2.4), win(-5.8, 1.4, 0.9, 1.6), win(7, 1.4, 1.3, 1.3), win(10, 1.4, 1.3, 1.3)], -1);
  wall('z', -12, -5.85, 5.85, Y0, 3.6, [-3, 0, 3].map((c) => win(c, 1.5, 1.1, 1.5)), -1);
  wall('z', 12, -5.85, 5.85, Y0, 3.6, [win(-3.6, 1.6, 0.9, 1.7), dr(1, 2.4), win(4.2, 1.4, 0.9, 1.7)], 1);
  // upper floor
  wall('x', 6, -12.15, 12.15, Y1, 3.2, [-9.8, -7.4, -5, -2.4, 0, 2.4, 6.2, 8.4, 10.4].map((c) => win(c, 1.35, 0.8, 1.55)), 1);
  wall('x', -6, -12.15, 12.15, Y1, 3.2, [-9, -6, 0, 6, 9.5].map((c) => win(c, 1.3, 0.9, 1.4)), -1);
  wall('z', -12, -5.85, 5.85, Y1, 3.2, [-4, 1.6, 3.9].map((c) => win(c, 1.3, 0.8, 1.5)), -1);
  wall('z', 12, -5.85, 5.85, Y1, 3.2, [-3, 0, 3].map((c) => win(c, 1.3, 0.8, 1.5)), 1);
  // partitions
  wall('z', -4.5, -5.85, 5.85, Y0, 3.4, [dr(1, 1.1, 2.3)], 0);
  wall('z', 4.5, -5.85, 5.85, Y0, 3.4, [dr(1, 1.1, 2.3)], 0);
  wall('z', 4.5, -5.85, 5.85, Y1, 3.2, [dr(0, 1.1, 2.3)], 0);

  // corner boards, water table, floor band, frieze
  for (const x of [-12.02, 12.02]) for (const z of [-6.02, 6.02]) box(M.trim, x, (Y0 + Y2) / 2, z, 0.36, Y2 - Y0, 0.36);
  for (const [y, h, d] of [[Y0 + 0.12, 0.24, 0.06], [Y1, 0.26, 0.07], [Y2 - 0.14, 0.28, 0.06]]) {
    for (const s of [-1, 1]) {
      const z = s * (6.15 + d / 2), x = s * (12.15 + d / 2);
      if (y < Y0 + 1) { // leave doorways open
        const zGap = s > 0 ? [[-12.15, -1.15], [1.15, 12.15]] : [[-12.15, -8.7], [-7.3, 12.15]];
        for (const [a, b] of zGap) box(M.trim, (a + b) / 2, y, z, b - a, h, d);
        for (const [a, b] of s > 0 ? [[-6, -0.35], [2.35, 6]] : [[-6, 6]]) box(M.trim, x, y, (a + b) / 2, d, h, b - a);
      } else {
        box(M.trim, 0, y, z, 24.4, h, d); box(M.trim, x, y, 0, d, h, 12.3);
      }
    }
  }

  // second floor slab with stair opening, ceilings
  for (const [x0, x1, z0, z1] of [[-11.85, -2.8, -5.85, 5.85], [2.8, 11.85, -5.85, 5.85], [-2.8, 2.8, -4.35, 5.85]]) {
    span(M.plaster, x0, x1, Y1 - 0.2, Y1 - 0.08, z0, z1);
    span(M.hardwood, x0, x1, Y1 - 0.08, Y1, z0, z1);
    walk(x0, x1, Y1, z0, z1);
  }
  span(M.plaster, -11.85, 11.85, Y2 - 0.12, Y2, -5.85, 5.85);
  for (let x = -9; x <= 9; x += 3) {
    if (x !== 0) box(M.darkwood, x, Y1 - 0.27, 0, 0.18, 0.14, 11.6);
    box(M.darkwood, x, Y2 - 0.2, 0, 0.2, 0.18, 11.6);
  }

  // interior stair: 20 risers, climbing toward +X along the back wall
  for (let i = 0; i < 20; i++) {
    const x = -2.8 + i * 0.28 + 0.14, top = Y0 + (i + 1) * 0.18;
    box(M.darkwood, x + 0.01, top - 0.025, -5.1, 0.31, 0.05, 1.5);
    box(M.trim, x + 0.13, top - 0.11, -5.1, 0.03, 0.13, 1.46);
    box(M.trim, x, top + 0.44, -4.38, 0.04, 0.9, 0.04);
    collide(x - 0.14, x + 0.14, Y0, top + 0.9, -4.39, -4.32);
  }
  for (const z of [-5.82, -4.38]) rod(M.trim, [-2.8, Y0 - 0.05, z], [2.8, Y1 - 0.18, z], 0.09);
  rod(M.darkwood, [-2.75, Y0 + 1.08, -4.38], [2.8, Y1 + 0.92, -4.38], 0.045);
  box(M.darkwood, -2.82, Y0 + 0.6, -4.38, 0.14, 1.2, 0.14);
  quad([-2.82, Y0, -5.85], [-2.82, Y0, -4.35], [2.8, Y1, -4.35], [2.8, Y1, -5.85]);
  collide(2.75, 2.85, Y0, Y1 - 0.5, -5.85, -4.35);
  railing(-2.8, -4.32, 2.8, -4.32, Y1);
  railing(-2.85, -5.8, -2.85, -4.32, Y1);

  // ───────────────────────── roof ─────────────────────────
  // main gable roof (ridge along X)
  extrude(M.roof, chevron(6, RISE, 0.6, 0.18), 24.9, -12.45, Y2, 0, Math.PI / 2);
  for (const x of [-12.15, 11.95]) extrude(M.siding, [[-6, 0], [6, 0], [0, RISE]], 0.2, x, Y2, 0, Math.PI / 2);
  for (const x of [-12.58, 12.45]) extrude(M.trim, chevron(6, RISE, 0.62, 0.26).map(([a, b]) => [a, b - 0.05]), 0.13, x, Y2, 0, Math.PI / 2);
  box(M.black, 0, Y2 + RISE + 0.19, 0, 24.9, 0.08, 0.3);

  // front-facing cross gables
  function crossGable(cx, hw, rise) {
    extrude(M.roof, chevron(hw, rise, 0.4, 0.16), 6.6, cx, Y2, 0);
    extrude(M.siding, [[-hw, 0], [hw, 0], [0, rise]], 0.22, cx, Y2, 5.98);
    extrude(M.trim, chevron(hw, rise, 0.42, 0.22).map(([a, b]) => [a, b - 0.06]), 0.12, cx, Y2, 6.55);
    box(M.trim, cx, Y2 + 0.08, 6.26, hw * 2, 0.2, 0.14);
    box(M.trim, cx, Y2 + rise + 0.05, 6.68, 0.12, 0.7, 0.08);
  }
  function fauxWindow(x, y, z, w, h) {
    box(M.trim, x, y, z, w + 0.16, h + 0.16, 0.06);
    box(M.smoked, x, y, z + 0.035, w, h, 0.02);
    box(M.trim, x, y, z + 0.055, 0.045, h, 0.02);
    box(M.trim, x, y, z + 0.055, w, 0.045, 0.02);
    box(M.trim, x, y - h / 2 - 0.1, z + 0.06, w + 0.28, 0.07, 0.14);
  }
  crossGable(4.2, 4.2, 3.05);
  crossGable(-7.4, 2.9, 2.25);
  for (const dx of [-0.9, 0, 0.9]) fauxWindow(4.2 + dx, Y2 + 0.95 + (dx ? 0 : 0.15), 6.22, 0.7, dx ? 0.9 : 1.2);
  for (const dx of [-0.45, 0.45]) fauxWindow(-7.4 + dx, Y2 + 0.85, 6.22, 0.7, 0.8);
  emit(new THREE.TorusGeometry(0.3, 0.06, 8, 32), M.trim, 4.2, Y2 + 2.15, 6.24);
  emit(new THREE.CircleGeometry(0.28, 32), M.smoked, 4.2, Y2 + 2.15, 6.23);

  // dormers
  for (const x of [-2.4, 10.3]) {
    span(M.siding, x - 0.75, x + 0.75, Y2 + 0.8, Y2 + 2.0, 2.0, 4.3);
    extrude(M.siding, [[-0.75, 0], [0.75, 0], [0, 0.6]], 0.08, x, Y2 + 2, 4.22);
    extrude(M.roof, chevron(0.75, 0.6, 0.22, 0.11), 2.9, x, Y2 + 2, 1.7);
    extrude(M.trim, chevron(0.75, 0.6, 0.24, 0.14).map(([a, b]) => [a, b - 0.04]), 0.07, x, Y2 + 2, 4.58);
    for (const s of [-0.75, 0.75]) box(M.trim, x + s, Y2 + 1.45, 4.3, 0.1, 1.1, 0.1);
    fauxWindow(x, Y2 + 1.48, 4.33, 0.95, 0.78);
  }

  // stone chimney (above the upstairs fireplace) and a smaller flue
  for (const [x, z, w, top] of [[-11.2, -1.2, 1.1, 4.5], [8, -2, 0.7, 3.6]]) {
    span(M.stone, x - w / 2, x + w / 2, Y2, Y2 + top, z - w / 2, z + w / 2);
    box(M.trim, x, Y2 + top + 0.08, z, w + 0.2, 0.16, w + 0.2);
    for (const s of [-0.18, 0.18]) cyl(M.black, x + s, Y2 + top + 0.4, z, 0.11, 0.13, 0.5);
  }

  // gutters, downpipes, HVAC, vents, weathervane, satellite dome
  for (const s of [-1, 1]) {
    cyl(M.trim, 0, Y2 - 0.27, s * 6.62, 0.08, 0.08, 24.9, 10, 0, Math.PI / 2);
    for (const x of [-11.7, 11.7]) {
      rod(M.trim, [x, Y2 - 0.3, s * 6.6], [x, Y2 - 0.8, s * 6.24], 0.05);
      rod(M.trim, [x, Y2 - 0.8, s * 6.24], [x, Y0 + 0.2, s * 6.24], 0.05);
    }
  }
  for (const x of [1.5, 5.5]) {
    box(M.darkwood, x, Y2 + 1.3, -4, 1.8, 0.9, 1.2);
    box(M.metal, x, Y2 + 2.15, -4, 1.5, 0.8, 1.0);
    cyl(M.black, x, Y2 + 2.57, -4, 0.38, 0.38, 0.05, 24);
    for (let i = -3; i <= 3; i++) box(M.black, x, Y2 + 2.15 + i * 0.09, -4.51, 1.2, 0.025, 0.02);
    rod(M.metal, [x + 0.75, Y2 + 2.0, -4], [x + 1.1, Y2 + 0.9, -4.6], 0.05);
  }
  for (const x of [-5, -3.6, 9]) {
    cyl(M.metal, x, Y2 + 2.1, -2.4, 0.09, 0.09, 0.8);
    cyl(M.metal, x, Y2 + 2.55, -2.4, 0.18, 0.18, 0.08);
  }
  rod(M.black, [0, Y2 + RISE, 0], [0, Y2 + RISE + 1.5, 0], 0.035);
  rod(M.brass, [-0.55, Y2 + RISE + 1.3, 0], [0.55, Y2 + RISE + 1.3, 0], 0.02);
  extrude(M.brass, [[0, 0], [0.5, 0], [0.05, 0.6]], 0.02, -0.05, Y2 + RISE + 1.38, 0);
  emit(new THREE.SphereGeometry(0.09, 12, 8), M.brass, 0, Y2 + RISE + 1.55, 0);
  emit(new THREE.SphereGeometry(0.35, 20, 14), M.gelcoat, -5.5, Y2 + RISE + 0.45, 0);

  // ───────────────────────── waterfront porch ─────────────────────────
  const pa = Math.atan(0.55 / 2.9);
  box(M.roof, 0, Y0 + 3.33, 7.62, 25.2, 0.1, 3.05, pa);
  box(M.trim, 0, Y0 + 3.24, 7.6, 25.1, 0.08, 2.95, pa);
  box(M.trim, 0, Y0 + 2.88, 8.75, 25, 0.26, 0.18);
  box(M.trim, 0, Y0 + 3.03, 9.1, 25.3, 0.14, 0.1);
  const posts = [-12.2, -9, -6, -3.6, -1.5, 1.5, 3.6, 6, 9, 12.2];
  for (const x of posts) {
    cyl(M.trim, x, Y0 + 1.45, 8.75, 0.1, 0.13, 2.65, 16);
    box(M.trim, x, Y0 + 0.14, 8.75, 0.34, 0.28, 0.34);
    box(M.trim, x, Y0 + 2.73, 8.75, 0.3, 0.1, 0.3);
    for (const s of [-1, 1]) rod(M.trim, [x, Y0 + 2.3, 8.75], [x + s * 0.45, Y0 + 2.78, 8.75], 0.035);
    solid(x, Y0, 8.75, 0.28, 2.8, 0.28);
  }
  for (let i = 0; i < posts.length - 1; i++)
    if (posts[i] !== -1.5) railing(posts[i] + 0.2, 8.75, posts[i + 1] - 0.2, 8.75, Y0);

  // optional sign
  if (options.signText) {
    const sign = canvasMaterial(1024, 160, (c, w, h) => {
      c.fillStyle = '#152a4a'; c.fillRect(0, 0, w, h);
      c.strokeStyle = '#d8b366'; c.lineWidth = 8; c.strokeRect(12, 12, w - 24, h - 24);
      c.fillStyle = '#f4ecd8'; c.font = 'bold 78px Georgia'; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillText(options.signText, w / 2, h / 2, w - 60);
    });
    emit(new THREE.PlaneGeometry(3.8, 0.6), sign, 0, Y0 + 3.04, 9.17, 0, 0, 0, true);
  }

  // ───────────────────────── doors ─────────────────────────
  swingDoor(-1, Y0, 6, 0, -1.65, 1, 2.5, M.navy);
  swingDoor(1, Y0, 6, Math.PI, 1.65, 1, 2.5, M.navy);
  swingDoor(-8.55, Y0, -6, 0, 1.6, 1.1, 2.4, M.navy);
  swingDoor(-4.5, Y0, 0.45, -Math.PI / 2, -1.6, 1.1, 2.3, M.darkwood);
  swingDoor(4.5, Y0, 0.45, -Math.PI / 2, 1.6, 1.1, 2.3, M.darkwood);
  swingDoor(4.5, Y1, -0.55, -Math.PI / 2, 1.6, 1.1, 2.3, M.darkwood);

  // sliding glass door (east side): one fixed panel, one sliding
  function glassPanel(parent) {
    const g = new THREE.Group(); g.rotation.y = -Math.PI / 2; parent.add(g);
    for (const x of [0.04, 1.16]) mesh(g, boxGeo(0.08, 2.44, 0.05), M.trim, x, 1.22, 0);
    for (const y of [0.06, 2.4]) mesh(g, boxGeo(1.2, 0.1, 0.05), M.trim, 0.6, y, 0);
    mesh(g, new THREE.BoxGeometry(1.08, 2.26, 0.012), M.glass, 0.6, 1.23, 0);
    mesh(g, boxGeo(0.03, 0.35, 0.11), M.metal, 1.1, 1.1, 0);
  }
  const fixed = new THREE.Group(); fixed.position.set(11.96, Y0 + 0.04, -0.2); group.add(fixed); glassPanel(fixed);
  collide(11.9, 12.02, Y0, Y0 + 2.5, -0.2, 1);
  const slider = new THREE.Group(); slider.position.set(12.04, Y0 + 0.04, 1); glassPanel(slider);
  registerDoor(slider, new THREE.Box3(new THREE.Vector3(11.98, Y0, 1), new THREE.Vector3(12.1, Y0 + 2.5, 2.2)),
    (k) => { slider.position.z = 1 - 1.16 * k; });

  // ───────────────────────── furniture ─────────────────────────
  function table(x, y, z, w, d, h = 0.76) {
    box(M.darkwood, x, y + h, z, w, 0.07, d);
    box(M.darkwood, x, y + h - 0.09, z, w - 0.16, 0.1, d - 0.16);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(M.darkwood, x + sx * (w / 2 - 0.12), y + h / 2, z + sz * (d / 2 - 0.12), 0.09, h, 0.09);
    solid(x, y, z, w, h, d);
  }
  function shelves(x, y, z, w, h, ry) {
    const base = new THREE.Matrix4().makeRotationY(ry).setPosition(x, y, z);
    XF = base;
    for (const s of [-1, 1]) box(M.darkwood, s * w / 2, h / 2, 0, 0.06, h, 0.36);
    box(M.darkwood, 0, h / 2, -0.17, w, h, 0.03);
    for (let j = 0; j <= 4; j++) {
      const sy = 0.08 + j * (h - 0.1) / 4;
      box(M.darkwood, 0, sy, 0, w, 0.04, 0.34);
      if (j === 4) continue;
      for (let k = -w / 2 + 0.1, i = 0; k < w / 2 - 0.1; k += 0.075, i++) {
        if ((i + j * 3) % 9 > 6) continue;
        const bh = 0.24 + ((i * 7 + j) % 5) * 0.025;
        box([M.navy, M.red, M.green, M.linen][(i + j) % 4], k, sy + 0.02 + bh / 2, 0.02, 0.06, bh, 0.22);
      }
    }
    XF = null;
    const b = new THREE.Box3(new THREE.Vector3(-w / 2, 0, -0.18), new THREE.Vector3(w / 2, h, 0.18));
    colliders.push(b.applyMatrix4(base));
  }
  function sofa(x, y, z, ry, len = 2.2) {
    const base = new THREE.Matrix4().makeRotationY(ry).setPosition(x, y, z);
    XF = base;
    box(M.darkwood, 0, 0.1, 0, len, 0.12, 0.9);
    box(M.fabric, 0, 0.28, 0, len, 0.24, 0.9);
    box(M.fabric, 0, 0.66, -0.36, len, 0.6, 0.2, -0.1);
    for (const s of [-1, 1]) box(M.fabric, s * (len / 2 - 0.1), 0.52, 0, 0.2, 0.3, 0.9);
    for (const s of [-1, 1]) {
      box(M.fabric, s * (len - 0.4) / 4, 0.46, 0.06, (len - 0.45) / 2, 0.14, 0.66);
      box(M.linen, s * (len / 2 - 0.42), 0.68, -0.18, 0.4, 0.36, 0.13, -0.25, 0, s * 0.15);
    }
    XF = null;
    colliders.push(new THREE.Box3(new THREE.Vector3(-len / 2, 0, -0.46), new THREE.Vector3(len / 2, 0.9, 0.46)).applyMatrix4(base));
  }
  const rug = (x, y, z, w, d) => { box(M.linen, x, y + 0.025, z, w, 0.012, d); box(M.fabric, x, y + 0.032, z, w - 0.35, 0.012, d - 0.35); };

  // — Bar & dining room (ground west) —
  span(M.darkwood, -10.35, -9.75, Y0, Y0 + 1.08, -4.3, -0.4);
  box(M.hardwood, -10, Y0 + 1.12, -2.35, 0.8, 0.08, 4.1);
  for (let z = -4; z < -0.5; z += 0.5) box(M.hardwood, -9.73, Y0 + 0.56, z, 0.04, 0.8, 0.36);
  rod(M.brass, [-9.62, Y0 + 0.2, -4.3], [-9.62, Y0 + 0.2, -0.4], 0.025);
  solid(-10.05, Y0, -2.35, 0.6, 1.15, 4);
  span(M.darkwood, -11.85, -11.4, Y0, Y0 + 0.95, -4.4, -0.6);
  solid(-11.62, Y0, -2.5, 0.45, 0.95, 3.8);
  for (let i = 0; i < 16; i++) bottle(-11.62, Y0 + 0.95, -4.2 + i * 0.23, [M.green, M.smoked, M.red, M.navy][i % 4]);
  cyl(M.metal, -10.1, Y0 + 1.36, -3.2, 0.09, 0.11, 0.4);
  for (const s of [-0.12, 0.12]) rod(M.brass, [-10.05, Y0 + 1.45, -3.2 + s], [-9.9, Y0 + 1.38, -3.2 + s], 0.018);
  for (const z of [-3.6, -2.5, -1.4]) prop('barStool', -9.25, Y0, z, 0, 4, (p) => {
    p(C(0.21, 0.21, 0.08), M.fabric, 0, 0.76, 0);
    p(C(0.04, 0.04, 0.72), M.metal, 0, 0.36, 0);
    p(C(0.22, 0.25, 0.04), M.metal, 0, 0.02, 0);
    p(new THREE.TorusGeometry(0.16, 0.015, 6, 20), M.brass, 0, 0.28, 0, Math.PI / 2);
  });
  for (const [x, z] of [[-9.6, 3.2], [-6.6, 3.4], [-6.8, -2.4]]) {
    cyl(M.linen, x, Y0 + 0.76, z, 0.65, 0.65, 0.05, 32);
    cyl(M.darkwood, x, Y0 + 0.39, z, 0.07, 0.1, 0.72);
    cyl(M.darkwood, x, Y0 + 0.04, z, 0.35, 0.4, 0.06, 24);
    solid(x, Y0, z, 0.95, 0.8, 0.95);
    for (let i = 0; i < 4; i++) {
      const a = i * Math.PI / 2;
      chair(x + Math.sin(a) * 0.95, Y0, z + Math.cos(a) * 0.95, a + Math.PI);
    }
    bottle(x, Y0 + 0.79, z, M.green);
  }

  // — Lobby —
  rug(0, Y0, 1.8, 3.2, 5);
  span(M.trim, 2.3, 3.9, Y0, Y0 + 1.05, -2.3, -1.6);
  box(M.darkwood, 3.1, Y0 + 1.09, -1.95, 1.75, 0.08, 0.85);
  for (let x = 2.45; x < 3.8; x += 0.26) box(M.navy, x, Y0 + 0.55, -1.58, 0.18, 0.7, 0.03);
  solid(3.1, Y0, -1.95, 1.65, 1.1, 0.75);
  cyl(M.brass, 3.6, Y0 + 1.19, -1.95, 0.06, 0.09, 0.12);
  chair(3.1, Y0, -2.9, 0);
  shelves(-4.2, Y0, -2.4, 2, 2.2, Math.PI / 2);
  for (const [x, z] of [[-4.0, 3.9], [4.0, 3.9]]) {
    box(M.darkwood, x, Y0 + 0.44, z, 0.5, 0.08, 1.6);
    box(M.fabric, x, Y0 + 0.52, z, 0.46, 0.08, 1.54);
    for (const s of [-0.65, 0.65]) box(M.darkwood, x, Y0 + 0.2, z + s, 0.42, 0.4, 0.08);
    solid(x, Y0, z, 0.5, 0.55, 1.6);
  }
  extinguisher(1.6, Y0, 5.55);
  lifeRing(4.34, Y0 + 1.9, -2.2, -Math.PI / 2);

  // — Harbor master office (ground east) —
  table(8.2, Y0, -5.25, 3.8, 0.85);
  const screen = canvasMaterial(512, 320, (c, w, h) => {
    c.fillStyle = '#04131f'; c.fillRect(0, 0, w, h);
    c.strokeStyle = '#1fd6a0'; c.lineWidth = 2;
    for (let r = 30; r < 150; r += 30) { c.beginPath(); c.arc(w / 2, h / 2, r, 0, 7); c.stroke(); }
    c.beginPath(); c.moveTo(w / 2, h / 2); c.lineTo(w / 2 + 100, h / 2 - 90); c.stroke();
    c.fillStyle = '#ffd35c';
    for (let i = 0; i < 14; i++) c.fillRect(170 + (i * 67) % 180, 60 + (i * 41) % 200, 7, 4);
    c.fillStyle = '#9fe8ff'; c.font = '18px monospace';
    c.fillText('HARBOR RADAR', 16, 28); c.fillText('VHF CH 16', 16, 300);
  });
  screen.emissive.set(0xffffff); screen.emissiveMap = screen.map; screen.emissiveIntensity = 0.7;
  for (const x of [7, 8.2, 9.4]) {
    box(M.black, x, Y0 + 1.22, -5.42, 0.9, 0.58, 0.05);
    emit(new THREE.PlaneGeometry(0.84, 0.52), screen, x, Y0 + 1.22, -5.39, 0, 0, 0, true);
    box(M.black, x, Y0 + 0.87, -5.42, 0.1, 0.16, 0.06);
    box(M.black, x, Y0 + 0.82, -5.05, 0.55, 0.03, 0.2);
  }
  prop('vhfRadio', 9.95, Y0 + 0.8, -5.2, 0, 3, (p) => {
    p(boxGeo(0.34, 0.18, 0.24), M.black, 0, 0.09, 0);
    p(C(0.03, 0.03, 0.03), M.metal, 0.1, 0.09, 0.13, Math.PI / 2);
    p(C(0.008, 0.008, 0.4), M.metal, -0.12, 0.38, 0);
  });
  chair(7.4, Y0, -4.3, Math.PI); chair(9, Y0, -4.3, Math.PI);

  const chart = canvasMaterial(1024, 640, (c, w, h) => {
    c.fillStyle = '#cfe3ea'; c.fillRect(0, 0, w, h);
    c.fillStyle = '#e6d6a8'; c.beginPath(); c.moveTo(0, 0); c.lineTo(w, 0); c.lineTo(w, 140);
    for (let x = w; x >= 0; x -= 64) c.lineTo(x, 170 + Math.sin(x * 0.013) * 80);
    c.fill();
    c.strokeStyle = 'rgba(40,80,120,0.5)';
    for (let x = 0; x < w; x += 128) { c.beginPath(); c.moveTo(x, 0); c.lineTo(x, h); c.stroke(); }
    for (let y = 0; y < h; y += 128) { c.beginPath(); c.moveTo(0, y); c.lineTo(w, y); c.stroke(); }
    c.fillStyle = '#23445e'; c.font = '18px Georgia';
    for (let i = 0; i < 90; i++) c.fillText(String(3 + (i * 7) % 40), (i * 137) % w, 280 + (i * 53) % 340);
    c.font = 'bold 34px Georgia'; c.fillText('HARBOR APPROACHES · SOUNDINGS IN FEET', 40, 60);
  });
  table(8, Y0, -0.4, 2.2, 1.4, 0.9);
  emit(new THREE.PlaneGeometry(1.9, 1.15), chart, 8, Y0 + 0.945, -0.4, -Math.PI / 2, 0, 0, true);
  box(M.darkwood, 4.63, Y0 + 2, 3.6, 0.05, 1.45, 2.25);
  emit(new THREE.PlaneGeometry(2.1, 1.3), chart, 4.67, Y0 + 2, 3.6, 0, Math.PI / 2, 0, true);
  for (let i = 0; i < 4; i++) {
    const z = -4.7 + i * 0.6;
    box(M.navy, 4.86, Y0 + 1, z, 0.5, 1.95, 0.57);
    for (let k = 0; k < 4; k++) box(M.black, 5.12, Y0 + 1.6 + k * 0.05, z, 0.01, 0.02, 0.3);
    box(M.brass, 5.13, Y0 + 1.05, z + 0.18, 0.03, 0.1, 0.03);
  }
  solid(4.86, Y0, -3.8, 0.55, 2, 2.4);
  shelves(10.2, Y0, 5.55, 1.6, 0.68, Math.PI);
  crate(10.9, Y0, -3.6, 0.2); toolbox(6, Y0, 5.2, 0.4); extinguisher(11.5, Y0, 2.6);
  lifeRing(5.5, Y0 + 1.8, -5.78, 0);

  // — Members' lounge (upstairs) —
  span(M.stone, -11.85, -11.2, Y1, Y2 - 0.1, -2.35, -0.05);
  span(M.black, -11.22, -11.18, Y1 + 0.12, Y1 + 1.05, -1.8, -0.6);
  box(M.darkwood, -11.05, Y1 + 1.35, -1.2, 0.4, 0.12, 2.5);
  box(M.stone, -10.95, Y1 + 0.05, -1.2, 0.65, 0.1, 2.3);
  for (let i = 0; i < 5; i++) {
    cyl(M.darkwood, -11.12, Y1 + 0.2, -1.55 + i * 0.17, 0.06, 0.06, 0.5, 8, 0, 1.2);
    emit(new THREE.ConeGeometry(0.08, 0.3 + (i % 2) * 0.15, 8), M.fire, -11.1, Y1 + 0.38, -1.55 + i * 0.17);
  }
  solid(-11.4, Y1, -1.2, 0.95, 2.5, 2.3);
  // ship model on the mantel
  extrude(M.navy, [[-0.35, 0.1], [0.35, 0.1], [0.22, 0], [-0.22, 0]], 0.1, -11.05, Y1 + 1.41, -1.2, Math.PI / 2);
  rod(M.brass, [-11, Y1 + 1.5, -1.2], [-11, Y1 + 2.15, -1.2], 0.012);
  extrude(M.linen, [[0, 0], [0.3, 0], [0, 0.55]], 0.008, -11, Y1 + 1.56, -1.22, Math.PI / 2);
  rug(-8.3, Y1, -1.2, 3.8, 3.4);
  sofa(-7.2, Y1, -1.2, -Math.PI / 2);
  sofa(-9, Y1, 0.9, Math.PI, 1.8);
  sofa(-9, Y1, -3.3, 0, 1.8);
  table(-8.9, Y1, -1.2, 0.8, 1.3, 0.42);
  table(-1.2, Y1, 2.6, 3.8, 1.2);
  for (const x of [-2.6, -1.2, 0.2]) { chair(x, Y1, 1.6, 0); chair(x, Y1, 3.6, Math.PI); }
  shelves(4.2, Y1, 3.6, 2.6, 2.3, -Math.PI / 2);
  bottle(-1.6, Y1 + 0.8, 2.6, M.red); bottle(-0.6, Y1 + 0.8, 2.5, M.green);
  prop('trophy', -1.2, Y1 + 0.8, 2.6, 0, 3, (p) => {
    p(boxGeo(0.2, 0.08, 0.2), M.darkwood, 0, 0.04, 0);
    p(C(0.025, 0.05, 0.16), M.brass, 0, 0.16, 0);
    p(C(0.14, 0.05, 0.2), M.brass, 0, 0.34, 0);
    for (const s of [-0.13, 0.13]) p(new THREE.TorusGeometry(0.06, 0.012, 6, 16), M.brass, s, 0.35, 0);
  });

  // — Crew quarters (upstairs east) —
  for (const x of [7, 10.4]) {
    for (const h of [0.35, 1.65]) {
      box(M.darkwood, x, Y1 + h, -4.7, 1.1, 0.18, 2.1);
      box(M.linen, x, Y1 + h + 0.17, -4.7, 1.02, 0.18, 2.02);
      box(M.trim, x, Y1 + h + 0.33, -5.45, 0.7, 0.14, 0.4);
      box(M.fabric, x, Y1 + h + 0.28, -4.3, 1.06, 0.07, 1.25);
    }
    for (const sx of [-0.54, 0.54]) for (const sz of [-1.03, 1.03]) box(M.darkwood, x + sx, Y1 + 1.1, -4.7 + sz, 0.09, 2.2, 0.09);
    for (let k = 0; k < 5; k++) box(M.darkwood, x + 0.3, Y1 + 0.45 + k * 0.27, -3.63, 0.34, 0.03, 0.03);
    solid(x, Y1, -4.7, 1.15, 2.2, 2.15);
  }
  table(10.9, Y1, 2.6, 0.8, 1.6); chair(10, Y1, 2.6, Math.PI / 2);
  for (let i = 0; i < 5; i++) {
    const x = 6 + i * 0.6;
    box(M.metal, x, Y1 + 0.95, 5.55, 0.57, 1.9, 0.5);
    box(M.black, x + 0.18, Y1 + 1, 5.28, 0.03, 0.12, 0.03);
  }
  solid(7.2, Y1, 5.55, 3, 1.9, 0.55);
  crate(11.2, Y1, -1.5, 0.3); extinguisher(5, Y1, 5.4);

  // ───────────────────────── exterior site ─────────────────────────
  // terrace tables with umbrellas
  for (const x of [-14.6, 14.6]) for (const z of [-3.5, 3]) {
    cyl(M.trim, x, Y0 + 0.74, z, 0.55, 0.55, 0.05, 24);
    cyl(M.metal, x, Y0 + 1.25, z, 0.03, 0.03, 2.5);
    cyl(M.black, x, Y0 + 0.04, z, 0.32, 0.35, 0.07, 20);
    emit(new THREE.ConeGeometry(1.45, 0.55, 8, 1, true), M.fabric, x, Y0 + 2.4, z);
    emit(new THREE.ConeGeometry(1.42, 0.52, 8, 1, true).scale(-1, 1, 1), M.linen, x, Y0 + 2.39, z);
    solid(x, Y0, z, 0.8, 0.8, 0.8);
    chair(x - 0.9, Y0, z, Math.PI / 2); chair(x + 0.9, Y0, z, -Math.PI / 2);
  }
  // porch benches and planters
  for (const x of [-7.5, 7.5]) {
    for (let k = 0; k < 3; k++) box(M.darkwood, x, Y0 + 0.47, 6.45 + k * 0.17, 1.8, 0.05, 0.14);
    for (const h of [0.72, 0.92]) box(M.darkwood, x, Y0 + h, 6.3, 1.8, 0.13, 0.04);
    for (const s of [-0.85, 0.85]) box(M.black, x + s, Y0 + 0.5, 6.55, 0.07, 1.0, 0.5);
    solid(x, Y0, 6.55, 1.85, 1, 0.55);
  }
  for (const x of [-1.95, 1.95]) {
    box(M.trim, x, Y0 + 0.3, 6.6, 0.6, 0.6, 0.6);
    for (let i = 0; i < 14; i++)
      emit(new THREE.IcosahedronGeometry(0.17, 1), i % 4 ? M.green : M.red,
        x + Math.sin(i * 2.4) * 0.2, Y0 + 0.66 + (i % 3) * 0.09, 6.6 + Math.cos(i * 2.4) * 0.2);
    solid(x, Y0, 6.6, 0.6, 0.9, 0.6);
  }
  // dock boxes, barrels, crates, cones, rings
  for (const x of [-12, 12]) {
    box(M.gelcoat, x, Y0 + 0.3, 11.3, 1.3, 0.6, 0.6); box(M.gelcoat, x, Y0 + 0.64, 11.3, 1.38, 0.1, 0.68);
    solid(x, Y0, 11.3, 1.35, 0.7, 0.65);
  }
  barrel(-13.5, Y0, 7.6); barrel(-14.3, Y0, 7.9); barrel(15.8, Y0, -7.6);
  crate(-15.6, Y0, -7.4); crate(-14.9, Y0, -7.6, 0.4); crate(-15.3, Y0 + 0.52, -7.5, 0.15);
  cone(-9.4, Y0, -8.2); cone(-6.6, Y0, -8.2); toolbox(13, Y0, -7.8);
  for (const x of [-5, 5, 14]) lifeRing(x, Y0 + 0.68, 11.74, 0);
  // bollards with rope swags
  for (let x = -15.5; x <= 15.5; x += 3.1) {
    cyl(M.darkwood, x, Y0 + 0.3, 10.9, 0.13, 0.15, 0.6);
    cyl(M.rope, x, Y0 + 0.4, 10.9, 0.155, 0.155, 0.14);
    solid(x, Y0, 10.9, 0.3, 0.6, 0.3);
  }
  // back of house: dumpster (ground), propane tank, electrical boxes, conduit
  box(M.green, 6, 0.8, -10.3, 2.2, 1.3, 1.3); box(M.black, 6, 1.52, -10.3, 2.3, 0.1, 1.4, 0.06);
  for (const s of [-0.9, 0.9]) for (const t of [-0.5, 0.5]) cyl(M.black, 6 + s, 0.12, -10.3 + t, 0.12, 0.12, 0.1, 12, 0, Math.PI / 2);
  solid(6, 0, -10.3, 2.3, 1.6, 1.4);
  emit(new THREE.CapsuleGeometry(0.45, 1.2, 8, 20), M.gelcoat, 10.5, Y0 + 0.65, -7.4, 0, 0, Math.PI / 2);
  for (const s of [-0.5, 0.5]) box(M.black, 10.5 + s, Y0 + 0.14, -7.4, 0.12, 0.28, 0.7);
  solid(10.5, Y0, -7.4, 2.1, 1.15, 0.95);
  for (const x of [2, 2.8]) {
    box(M.metal, x, Y0 + 1.5, -6.26, 0.55, 0.75, 0.2);
    rod(M.metal, [x, Y0 + 1.87, -6.22], [x, Y1 + 1, -6.22], 0.03);
  }

  // flagpole with yardarm
  rod(M.trim, [14.5, Y0, 9.5], [14.5, Y0 + 11, 9.5], 0.08);
  rod(M.trim, [13.2, Y0 + 8, 9.5], [15.8, Y0 + 8, 9.5], 0.04);
  emit(new THREE.SphereGeometry(0.14, 12, 8), M.brass, 14.5, Y0 + 11.1, 9.5);
  solid(14.5, Y0, 9.5, 0.3, 4, 0.3);
  const flag = canvasMaterial(256, 160, (c) => {
    c.fillStyle = '#f4f2ea'; c.fillRect(0, 0, 256, 160);
    c.fillStyle = '#152a4a'; c.fillRect(0, 62, 256, 36); c.fillRect(70, 0, 36, 160);
    c.fillStyle = '#b3231d'; c.beginPath(); c.arc(88, 80, 26, 0, 7); c.fill();
  });
  const flagGeo = new THREE.PlaneGeometry(1.8, 1.15, 20, 4);
  const fp = flagGeo.attributes.position;
  for (let i = 0; i < fp.count; i++) fp.setZ(i, Math.sin((fp.getX(i) + 0.9) * 4) * 0.1 * (fp.getX(i) + 0.9));
  flagGeo.computeVertexNormals();
  emit(flagGeo, flag, 15.45, Y0 + 10.3, 9.5, 0, 0, 0, true);

  // rock revetment
  for (let i = 0; i < 150; i++) {
    const s = i % 2 ? 1 : -1, x = s * (2.2 + ((i * 7.31) % 14.8));
    const r = 0.28 + ((i * 13) % 10) * 0.04;
    emit(new THREE.DodecahedronGeometry(r).scale(1.2, 0.75, 1), M.stone,
      x, -0.1 + ((i * 3) % 4) * 0.09, 12.3 + ((i * 5) % 9) * 0.17, i, i * 2.3, i * 0.7);
  }

  // ───────────────────────── docks & boats ─────────────────────────
  if (options.includeDocks !== false) {
    const DY = 0.35;
    // gangway
    const L = Math.hypot(3, Y0 - DY), a = Math.atan((Y0 - DY) / 3);
    box(M.deck, 0, (Y0 + DY) / 2 - 0.05, 13.5, 2.3, 0.1, L, a);
    quad([-1.15, Y0, 12], [1.15, Y0, 12], [1.15, DY, 15], [-1.15, DY, 15]);
    for (const x of [-1.15, 1.15]) {
      rod(M.metal, [x, Y0 + 1, 12], [x, DY + 1, 15], 0.04);
      for (let k = 0; k <= 3; k++) {
        const y = Y0 - (Y0 - DY) * k / 3;
        rod(M.metal, [x, y, 12 + k], [x, y + 1, 12 + k], 0.03);
      }
      collide(x - 0.05, x + 0.05, DY, Y0 + 1.1, 12, 15);
    }
    const pontoon = (x0, x1, z0, z1) => {
      span(M.deck, x0, x1, DY - 0.1, DY, z0, z1);
      span(M.darkwood, x0 + 0.05, x1 - 0.05, -0.2, DY - 0.1, z0 + 0.05, z1 - 0.05);
      walk(x0, x1, DY, z0, z1);
    };
    const piling = (x, z) => {
      cyl(M.darkwood, x, 0.4, z, 0.15, 0.17, 2.6);
      cyl(M.gelcoat, x, 1.76, z, 0.02, 0.17, 0.18);
    };
    pontoon(-1.3, 1.3, 15, 30.6);
    for (const z of [18, 24, 30]) for (const s of [-1, 1]) {
      pontoon(s > 0 ? 1.3 : -9, s > 0 ? 9 : -1.3, z - 0.55, z + 0.55);
      piling(s * 9.2, z);
      for (const x of [3, 6.5]) for (const e of [-0.4, 0.4]) box(M.metal, s * x, DY + 0.07, z + e, 0.28, 0.09, 0.08);
    }

    function boat(x, z, heading, len, stripe) {
      XF = new THREE.Matrix4().makeRotationY(heading).setPosition(x, 0, z);
      const h = len / 2, b = len * 0.18;
      const outline = (k) => {
        const s = new THREE.Shape();
        s.moveTo(-h * k, -b * k);
        s.lineTo(h * 0.25, -b * k);
        s.quadraticCurveTo(h * 0.75, -b * 0.8 * k, h * k, 0);
        s.quadraticCurveTo(h * 0.75, b * 0.8 * k, h * 0.25, b * k);
        s.lineTo(-h * k, b * k);
        return s;
      };
      const slab = (mat, k, y, depth, bevel = 0.04) => emit(new THREE.ExtrudeGeometry(outline(k), {
        depth, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2,
      }).rotateX(-Math.PI / 2), mat, 0, y, 0);
      slab(M.navy, 0.93, -0.25, 0.3, 0.1);
      slab(M.gelcoat, 0.98, 0.1, 0.55, 0.09);
      slab(stripe, 1.005, 0.44, 0.06, 0.02);
      slab(M.gelcoat, 1.0, 0.7, 0.1);
      box(M.gelcoat, -len * 0.07, 1.12, 0, len * 0.4, 0.62, b * 1.45);
      box(M.smoked, -len * 0.07, 1.2, 0, len * 0.34, 0.25, b * 1.47);
      box(M.smoked, len * 0.15, 1.12, 0, 0.08, 0.65, b * 1.3, 0, 0, 0.65);
      box(M.gelcoat, -len * 0.12, 1.5, 0, len * 0.3, 0.12, b * 1.55);
      box(M.gelcoat, -len * 0.16, 1.75, 0, len * 0.17, 0.4, b * 1.1);
      box(M.smoked, -len * 0.07, 2.02, 0, 0.05, 0.3, b * 1.05, 0, 0, 0.5);
      box(M.deck, -h - 0.3, 0.3, 0, 0.6, 0.08, b * 1.7);
      for (const s of [-1, 1]) {
        const pts = [[len * 0.12, 0.9], [h * 0.68, 0.68], [h * 0.95, 0.12]].map(([px, k]) => [px, k * b * s]);
        for (let i = 0; i < pts.length; i++) {
          rod(M.metal, [pts[i][0], 0.82, pts[i][1]], [pts[i][0], 1.35, pts[i][1]], 0.018);
          if (i) rod(M.metal, [pts[i - 1][0], 1.35, pts[i - 1][1]], [pts[i][0], 1.35, pts[i][1]], 0.022);
        }
        for (const px of [-len * 0.25, len * 0.15])
          emit(new THREE.CapsuleGeometry(0.11, 0.3, 4, 10), M.navy, px, 0.35, s * (b + 0.18));
      }
      rod(M.metal, [-len * 0.2, 1.9, 0], [-len * 0.26, 3.1, 0], 0.025);
      XF = null;
    }
    boat(5.3, 21, 0, 7.2, M.navy);
    boat(-5.3, 21, Math.PI, 6.6, M.red);
    boat(5.3, 27, Math.PI, 6.4, M.black);
    boat(-5.6, 27, 0, 7.8, M.navy);
    crate(-0.8, DY, 20); toolbox(0.8, DY, 25.5, 1.2); barrel(0.7, DY, 16.2);
  }

  // ───────────────────────── lamps & lighting ─────────────────────────
  const lit = [];
  function point(parent, color, base, dist, x, y, z) {
    const l = new THREE.PointLight(color, base, dist, 2);
    l.position.set(x, y, z); l.userData.base = base;
    parent.add(l); lit.push(l);
    return l;
  }
  // ceiling panels
  for (const [x, z, y] of [[-8.2, 0, Y1 - 0.22], [0, 1.5, Y1 - 0.22], [8.2, -1, Y1 - 0.22],
    [-8, -1, Y2 - 0.14], [-1.2, 2.4, Y2 - 0.14], [8.2, 0, Y2 - 0.14]]) {
    for (const s of [-0.8, 0.8]) {
      box(M.trim, x + s, y - 0.01, z, 0.72, 0.05, 0.72);
      box(M.panelGlow, x + s, y - 0.045, z, 0.6, 0.02, 0.6);
    }
    point(interiorLights, 0xffe6c4, 14, 11, x, y - 0.35, z);
  }
  const fireLight = point(interiorLights, 0xff7a28, 7, 7, -10.6, Y1 + 0.6, -1.2);

  function sconce(x, y, z) {
    box(M.black, x, y, z - 0.03, 0.16, 0.3, 0.05);
    cyl(M.lampGlow, x, y, z + 0.08, 0.07, 0.055, 0.22, 8);
    cyl(M.black, x, y + 0.15, z + 0.08, 0.02, 0.11, 0.09, 8);
  }
  for (const x of [-11.2, -4.8, -1.5, 1.5, 4.8, 11.2]) sconce(x, Y0 + 2.15, 6.22);
  for (const x of [-7, 0, 7]) point(exteriorLights, 0xffbd73, 12, 10, x, Y0 + 2.5, 7.6);
  for (const [x, z] of [[-15.8, 10.6], [-7, 10.3], [7, 10.3], [15.8, 10.6], [-15.8, -7.8], [15.8, -7.8]]) {
    cyl(M.black, x, Y0 + 1.6, z, 0.05, 0.09, 3.2);
    cyl(M.black, x, Y0 + 0.15, z, 0.14, 0.18, 0.3);
    cyl(M.lampGlow, x, Y0 + 3.35, z, 0.17, 0.11, 0.34, 6);
    cyl(M.black, x, Y0 + 3.6, z, 0.02, 0.25, 0.18, 6);
    solid(x, Y0, z, 0.3, 3.4, 0.3);
    if (z > 0) point(exteriorLights, 0xffc983, 16, 12, x, Y0 + 3.3, z);
  }
  // rear floodlight
  box(M.black, -8, Y0 + 3.1, -6.3, 0.45, 0.2, 0.2, -0.4);
  box(M.lampGlow, -8, Y0 + 3.04, -6.4, 0.36, 0.12, 0.03, -0.4);
  point(exteriorLights, 0xdde8ff, 20, 12, -8, Y0 + 2.9, -6.9);
  // warning beacon on the flagpole
  emit(new THREE.SphereGeometry(0.11, 12, 8), M.beacon, 14.5, Y0 + 8.25, 9.5);
  const beacon = point(exteriorLights, 0xff2410, 10, 14, 14.5, Y0 + 8.45, 9.5);

  // ───────────────────────── merge static geometry ─────────────────────────
  for (const [mat, list] of buckets) {
    const merged = new THREE.Mesh(mergeGeometries(list, false), mat);
    merged.castShadow = !mat.transparent && mat !== M.panelGlow;
    merged.receiveShadow = true;
    group.add(merged);
    list.forEach((g) => g.dispose());
  }

  // ───────────────────────── placement ─────────────────────────
  if (options.position) group.position.copy(options.position);
  group.rotation.y = options.rotationY || 0;
  scene.add(group);
  group.updateMatrixWorld(true);
  const doorBoxes = new Set(doors.map((d) => d.box));
  for (const b of colliders) if (!doorBoxes.has(b)) b.applyMatrix4(group.matrixWorld);
  for (const d of doors) { d.closedBox.applyMatrix4(group.matrixWorld); d.box.copy(d.closedBox); }

  // ───────────────────────── runtime API ─────────────────────────
  let time = 0, night = 0;
  function setTimeOfDay(hour) {
    const day = THREE.MathUtils.clamp(Math.sin((hour - 6) / 12 * Math.PI) * 2.5, 0, 1);
    night = 1 - day;
    for (const l of lit) l.intensity = l.userData.base * (l.parent === interiorLights ? 0.35 + 0.65 * night : night);
    M.lampGlow.emissiveIntensity = 0.1 + 2.5 * night;
    M.panelGlow.emissiveIntensity = 0.35 + 0.9 * night;
  }

  const near = new THREE.Box3();
  function update(dt, playerFeet) {
    time += dt;
    for (const d of doors) {
      // never close a door on the player
      if (playerFeet && d.target === 0 && d.t > 0) {
        near.copy(d.closedBox).expandByScalar(0.4);
        if (near.containsPoint(playerFeet.clone().setY(playerFeet.y + 0.9))) d.target = 1;
      }
      d.t = THREE.MathUtils.clamp(d.t + Math.sign(d.target - d.t) * dt * 1.8, 0, 1);
      d.apply(d.t * d.t * (3 - 2 * d.t));
      if (d.t > 0.05) d.box.makeEmpty(); else d.box.copy(d.closedBox);
    }
    fireLight.intensity = fireLight.userData.base * (0.8 + 0.2 * Math.sin(time * 13) * Math.sin(time * 7.3));
    const on = (time % 1.6) < 0.35;
    beacon.intensity = on ? beacon.userData.base * night : 0;
    M.beacon.emissiveIntensity = on ? 3 : 0.15;
  }
  setTimeOfDay(14);

  return {
    group, colliders, walkables, doors, pickables,
    lights: { interior: interiorLights, exterior: exteriorLights },
    setTimeOfDay, update,
    // call if your carry system expects props to be direct children of the scene
    detachPickables: (target = scene) => pickables.forEach((p) => target.attach(p)),
    spawn: group.localToWorld(new THREE.Vector3(0, Y0, 10.2)),
  };
}