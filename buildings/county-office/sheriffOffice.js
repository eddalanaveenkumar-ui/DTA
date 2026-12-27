// sheriffOffice.js — County Sheriff's Office (Three.js r160+)
// Origin (0,0,0) = ground, centre of the main block. Front faces +Z. Units = metres.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { createMaterials, decal } from './textures.js';

const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
const box3 = (x0, y0, z0, x1, y1, z1) => new THREE.Box3(
  V3(Math.min(x0, x1), Math.min(y0, y1), Math.min(z0, z1)),
  V3(Math.max(x0, x1), Math.max(y0, y1), Math.max(z0, z1)));

/** Box-project UVs in metres so textures never stretch */
function worldUV(g) {
  const p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const nx = n.getX(i), ny = n.getY(i), nz = n.getZ(i);
    const ax = Math.abs(nx), ay = Math.abs(ny), az = Math.abs(nz);
    if (ax >= ay && ax >= az) uv.setXY(i, nx > 0 ? -z : z, y);
    else if (ay >= az) uv.setXY(i, x, ny > 0 ? -z : z);
    else uv.setXY(i, nz > 0 ? x : -x, y);
  }
  return g;
}

/** Collects geometry per material and merges it (few draw calls) */
class Batch {
  constructor() { this.map = new Map(); }
  geo(mat, g) {
    if (g.index) g = g.toNonIndexed();
    if (!this.map.has(mat)) this.map.set(mat, []);
    this.map.get(mat).push(g);
    return this;
  }
  box(mat, x0, y0, z0, x1, y1, z1) {
    const g = new THREE.BoxGeometry(Math.abs(x1 - x0), Math.abs(y1 - y0), Math.abs(z1 - z0));
    g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    return this.geo(mat, worldUV(g));
  }
  /** bevelled box by centre + size */
  rbox(mat, x, y, z, w, h, d, r = 0.02, ry = 0) {
    const g = new RoundedBoxGeometry(w, h, d, 2, Math.min(r, Math.min(w, h, d) * 0.45));
    worldUV(g); g.rotateY(ry); g.translate(x, y, z);
    return this.geo(mat, g);
  }
  cyl(mat, x, y, z, r, h, { rt = r, rx = 0, rz = 0, ry = 0, seg = 14 } = {}) {
    const g = new THREE.CylinderGeometry(rt, r, h, seg);
    g.rotateX(rx); g.rotateZ(rz); g.rotateY(ry); g.translate(x, y, z);
    return this.geo(mat, g);
  }
  plane(mat, x, y, z, w, h, ry = 0, rx = 0) {
    const g = new THREE.PlaneGeometry(w, h);
    g.rotateX(rx); g.rotateY(ry); g.translate(x, y, z);
    return this.geo(mat, g);
  }
  /** cylinder between two points */
  rod(mat, a, b, r = 0.03, seg = 8) {
    const d = b.clone().sub(a), g = new THREE.CylinderGeometry(r, r, d.length(), seg);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V3(0, 1, 0), d.normalize()));
    g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
    return this.geo(mat, g);
  }
  flush(parent) {
    for (const [mat, list] of this.map) {
      const mesh = new THREE.Mesh(mergeGeometries(list, false), mat);
      mesh.castShadow = !mat.transparent;
      mesh.receiveShadow = true;
      parent.add(mesh);
      list.forEach(g => g.dispose());
    }
    this.map.clear();
    return parent;
  }
}

export function createBuilding(scene, materials = {}, opts = {}) {
  const { position = V3(0, 0, 0), rotationY = 0, site = true, vehicles = true, interiorDistance = 70 } = opts;
  const M = createMaterials(materials);

  const root = new THREE.Group(); root.name = 'CountySheriffsOffice';
  const shellG = new THREE.Group(), interiorG = new THREE.Group(), siteG = new THREE.Group(),
    lightsG = new THREE.Group(), doorsG = new THREE.Group();
  root.add(shellG, interiorG, siteG, lightsG, doorsG);

  const S = new Batch(), I = new Batch(), T = new Batch();   // shell, interior, site

  const localCol = [], colliders = [], walkables = [], doors = [], pickables = [], lights = [];
  const collide = (x0, y0, z0, x1, y1, z1) => {
    const b = box3(x0, y0, z0, x1, y1, z1);
    localCol.push(b); colliders.push(new THREE.Box3());
    return localCol.length - 1;
  };

  // ---------- walkable surfaces (invisible, raycast-only) ----------
  const walkMat = new THREE.MeshBasicMaterial({ visible: false, side: THREE.DoubleSide });
  function quad(a, b, c, d) {
    const g = new THREE.BufferGeometry().setFromPoints([a, b, c, a, c, d]);
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, walkMat);
    m.userData.walkable = true;
    root.add(m); walkables.push(m);
  }
  const floorQ = (x0, x1, z0, z1, y) =>
    quad(V3(x0, y, z0), V3(x0, y, z1), V3(x1, y, z1), V3(x1, y, z0));
  const rampZ = (x0, x1, za, ya, zb, yb) =>
    quad(V3(x0, ya, za), V3(x1, ya, za), V3(x1, yb, zb), V3(x0, yb, zb));

  // ================= DIMENSIONS =================
  const FL = 0.45, C1 = 3.95, F2 = 4.25, C2 = 7.65, RF = 7.9, PAR = 8.8;

  // ---------- generic wall with openings ----------
  // axis 'x': wall runs along X, thickness spans z=c0..c1.  axis 'z': runs along Z.
  function wall(B, axis, c0, c1, u0, u1, y0, y1, mat, openings = [], { col = true, base = false } = {}) {
    const put = (m, a, b, va, vb, p, q) =>
      axis === 'x' ? B.box(m, a, va, p, b, vb, q) : B.box(m, p, va, a, q, vb, b);
    const cuts = [u0, u1];
    openings.forEach(o => [o[0], o[1]].forEach(u => { if (u > u0 && u < u1) cuts.push(u); }));
    cuts.sort((a, b) => a - b);
    const emit = (a, b, va, vb) => {
      if (vb - va < 0.005) return;
      put(mat, a, b, va, vb, c0, c1);
      if (base && va === y0)
        put(M.darkMetal, a, b, va, va + 0.11, Math.min(c0, c1) - 0.012, Math.max(c0, c1) + 0.012);
      if (col) axis === 'x' ? collide(a, va, c0, b, vb, c1) : collide(c0, va, a, c1, vb, b);
    };
    for (let i = 0; i < cuts.length - 1; i++) {
      const a = cuts[i], b = cuts[i + 1], mid = (a + b) / 2;
      if (b - a < 0.005) continue;
      let y = y0;
      openings.filter(o => mid > o[0] && mid < o[1]).sort((p, q) => p[2] - q[2]).forEach(o => {
        emit(a, b, y, Math.min(o[2], y1));
        y = Math.max(y, o[3]);
      });
      emit(a, b, y, y1);
    }
  }

  // ---------- detailed window (recessed frame, stone surround, sill, lintel) ----------
  function win(axis, face, out, u0, u1, v0, v1, { surround = true } = {}) {
    const b = (m, a, c, va, vb, d0, d1) => {
      const p = face + out * d0, q = face + out * d1;
      axis === 'x' ? S.box(m, a, va, p, c, vb, q) : S.box(m, p, va, a, q, vb, c);
    };
    const f = 0.06, mid = (u0 + u1) / 2, tr = v0 + (v1 - v0) * 0.68;
    // frame
    b(M.frame, u0, u0 + f, v0, v1, -0.2, -0.11);
    b(M.frame, u1 - f, u1, v0, v1, -0.2, -0.11);
    b(M.frame, u0, u1, v0, v0 + f, -0.2, -0.11);
    b(M.frame, u0, u1, v1 - f, v1, -0.2, -0.11);
    b(M.frame, mid - 0.02, mid + 0.02, v0, v1, -0.18, -0.13);
    b(M.frame, u0, u1, tr - 0.025, tr + 0.025, -0.18, -0.12);
    b(M.glass, u0 + f, u1 - f, v0 + f, v1 - f, -0.16, -0.15);
    axis === 'x' ? collide(u0, v0, face - out * 0.2, u1, v1, face - out * 0.12)
                 : collide(face - out * 0.2, v0, u0, face - out * 0.12, v1, u1);
    // interior casing + stool
    b(M.wood, u0 - 0.06, u1 + 0.06, v0 - 0.05, v0, -0.38, -0.2);
    b(M.trim, u0 - 0.05, u1 + 0.05, v1, v1 + 0.06, -0.32, -0.3);
    if (!surround) return;
    b(M.trim, u0 - 0.12, u0, v0, v1, -0.02, 0.05);
    b(M.trim, u1, u1 + 0.12, v0, v1, -0.02, 0.05);
    b(M.trim, u0 - 0.18, u1 + 0.18, v0 - 0.12, v0, -0.11, 0.13);       // sill
    b(M.trim, u0 - 0.1, u1 + 0.1, v0 - 0.2, v0 - 0.12, 0, 0.06);
    b(M.trim, u0 - 0.16, u1 + 0.16, v1, v1 + 0.2, -0.02, 0.08);        // lintel
    b(M.trim, u0 - 0.2, u1 + 0.2, v1 + 0.2, v1 + 0.25, 0, 0.13);
    b(M.stucco, mid - 0.09, mid + 0.09, v1, v1 + 0.24, 0.08, 0.11);    // keystone
  }

  // ================= MAIN SHELL =================
  const GV = [1.35, 3.35], UV = [5.1, 7.2];
  const span = (c, w, v) => [c - w / 2, c + w / 2, v[0], v[1]];
  const wingX = [-7.6, -6.0, -4.4, 4.4, 6.0, 7.6];

  const front = [
    ...wingX.map(x => span(x, 0.95, GV)), ...wingX.map(x => span(x, 0.95, UV)),
    span(-2.25, 0.8, [0.95, 3.15]), span(2.25, 0.8, [0.95, 3.15]),
    [-1.3, 1.3, FL, 3.15]];
  const back = [
    span(-4, 1.1, GV), span(4.4, 0.7, [2.7, 3.3]), span(7.2, 0.7, [2.7, 3.3]),
    ...[-4, 0, 4.4, 7].map(x => span(x, 1.1, UV)), [-0.6, 0.5, FL, 2.65]];
  const west = [span(3.6, 0.95, GV), span(-1.2, 0.95, GV), span(3.6, 0.95, UV), span(-1.2, 0.95, UV)];
  const east = [span(5.0, 0.9, GV), span(-3.5, 0.95, UV), span(0, 0.95, UV), span(3.5, 0.95, UV),
    [-1.3, -0.2, FL, 2.65]];

  // outer masonry + inner plaster skin
  wall(S, 'x', 5.8, 6.0, -9, 9, 0, PAR, M.stucco, front);
  wall(S, 'x', -6.0, -5.8, -9, 9, 0, PAR, M.stucco, back);
  wall(S, 'z', -9.0, -8.8, -5.8, 5.8, 0, PAR, M.stucco, west);
  wall(S, 'z', 8.8, 9.0, -5.8, 5.8, 0, PAR, M.stucco, east);
  wall(I, 'x', 5.7, 5.8, -8.8, 8.8, FL, C2, M.paint, front);
  wall(I, 'x', -5.8, -5.7, -8.8, 8.8, FL, C2, M.paint, back);
  wall(I, 'z', -8.8, -8.7, -5.7, 5.7, FL, C2, M.paint, west);
  wall(I, 'z', 8.7, 8.8, -5.7, 5.7, FL, C2, M.paint, east);

  wingX.forEach(x => [GV, UV].forEach(v => win('x', 6, 1, x - 0.475, x + 0.475, v[0], v[1])));
  [-2.25, 2.25].forEach(x => win('x', 6, 1, x - 0.4, x + 0.4, 0.95, 3.15));
  back.slice(0, -1).forEach(o => win('x', -6, -1, ...o));
  west.forEach(o => win('z', -9, -1, ...o));
  east.slice(0, -1).forEach(o => win('z', 9, 1, ...o));

  // horizontal mouldings wrapping the block
  function ring(y0, y1, p, mat) {
    S.box(mat, -9 - p, y0, 6, 9 + p, y1, 6 + p);
    S.box(mat, -9 - p, y0, -6 - p, 9 + p, y1, -6);
    S.box(mat, -9 - p, y0, -6, -9, y1, 6);
    S.box(mat, 9, y0, -6, 9 + p, y1, 6);
  }
  ring(4.02, 4.1, 0.08, M.trim); ring(4.1, 4.3, 0.14, M.trim); ring(4.3, 4.36, 0.07, M.trim);
  ring(7.72, 7.82, 0.07, M.trim); ring(7.96, 8.1, 0.22, M.trim); ring(8.1, 8.18, 0.3, M.trim);
  for (let x = -8.9; x <= 8.9; x += 0.3) {                       // dentils
    S.box(M.trim, x - 0.07, 7.82, 6, x + 0.07, 7.96, 6.15);
    S.box(M.trim, x - 0.07, 7.82, -6.15, x + 0.07, 7.96, -6);
  }
  for (let z = -5.9; z <= 5.9; z += 0.3) {
    S.box(M.trim, -9.15, 7.82, z - 0.07, -9, 7.96, z + 0.07);
    S.box(M.trim, 9, 7.82, z - 0.07, 9.15, 7.96, z + 0.07);
  }
  // parapet coping
  S.box(M.trim, -9.12, PAR, 5.68, 9.12, PAR + 0.14, 6.12);
  S.box(M.trim, -9.12, PAR, -6.12, 9.12, PAR + 0.14, -5.68);
  S.box(M.trim, -9.12, PAR, -5.68, -8.68, PAR + 0.14, 5.68);
  S.box(M.trim, 8.68, PAR, -5.68, 9.12, PAR + 0.14, 5.68);

  // plinth (split at doors)
  const P = 0.08;
  [[-9 - P, -1.45], [1.45, 9 + P]].forEach(([a, b]) => S.box(M.base, a, 0, 6, b, 0.75, 6 + P));
  [[-9 - P, -0.75], [0.65, 9 + P]].forEach(([a, b]) => S.box(M.base, a, 0, -6 - P, b, 0.75, -6));
  S.box(M.base, -9 - P, 0, -6, -9, 0.75, 6);
  S.box(M.base, 9, 0, 4, 9 + P, 0.75, 6);

  // pilasters with capitals
  const pilaster = (x, w, d, z, dir) => {
    S.box(M.trim, x - w / 2, 0.75, z, x + w / 2, 7.72, z + dir * d);
    S.box(M.base, x - w / 2 - 0.06, 0, z, x + w / 2 + 0.06, 0.8, z + dir * (d + 0.06));
    S.box(M.trim, x - w / 2 - 0.08, 7.45, z, x + w / 2 + 0.08, 7.72, z + dir * (d + 0.08));
    S.box(M.stucco, x - w / 2, 8.18, z, x + w / 2, PAR, z + dir * d);
  };
  [-8.75, 8.75].forEach(x => { pilaster(x, 0.5, 0.09, 6, 1); pilaster(x, 0.5, 0.09, -6, -1); });
  [-3.25, 3.25].forEach(x => pilaster(x, 0.55, 0.2, 6, 1));

  // raised centre parapet + medallion
  S.box(M.stucco, -3.55, PAR, 5.75, 3.55, 9.6, 6.15);
  S.box(M.trim, -3.68, 9.6, 5.68, 3.68, 9.76, 6.26);
  S.box(M.stucco, -1.9, 9.76, 5.78, 1.9, 10.1, 6.12);
  S.box(M.trim, -2.05, 10.1, 5.72, 2.05, 10.24, 6.22);
  [-3.5, 3.5].forEach(x => S.rbox(M.trim, x, 9.88, 5.98, 0.3, 0.26, 0.4, 0.06));
  const torus = (mat, x, y, z, R, r) => {
    const g = new THREE.TorusGeometry(R, r, 10, 40); g.translate(x, y, z); S.geo(mat, g);
  };
  S.cyl(M.bronze, 0, 9.35, 6.19, 0.48, 0.08, { rx: Math.PI / 2, seg: 36 });
  torus(M.gold, 0, 9.35, 6.24, 0.48, 0.05); torus(M.gold, 0, 9.35, 6.24, 0.34, 0.02);

  function star(x, y, z, R, depth, mat) {
    const sh = new THREE.Shape();
    for (let i = 0; i < 12; i++) {
      const a = Math.PI / 2 + i * Math.PI / 6, r = i % 2 ? R * 0.55 : R;
      sh[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r);
    }
    const g = new THREE.ExtrudeGeometry(sh, { depth, bevelEnabled: true, bevelSize: R * 0.025, bevelThickness: R * 0.03, bevelSegments: 2 });
    g.translate(x, y, z); S.geo(mat, g);
    for (let i = 0; i < 6; i++) {
      const a = Math.PI / 2 + i * Math.PI / 3;
      const s = new THREE.SphereGeometry(R * 0.085, 10, 8);
      s.translate(x + Math.cos(a) * R, y + Math.sin(a) * R, z + depth / 2); S.geo(mat, s);
    }
  }
  star(0, 9.35, 6.23, 0.3, 0.05, M.gold);
  star(0, 6.82, 6.02, 0.82, 0.07, M.gold);
  torus(M.bronze, 0, 6.82, 6.12, 0.34, 0.035);
  star(0, 6.82, 6.11, 0.2, 0.03, M.bronze);

  const sign = decal(1024, 288, (x, w) => {
    x.textAlign = 'center'; x.textBaseline = 'middle';
    x.fillStyle = '#3f3019'; x.strokeStyle = '#b99b58'; x.lineWidth = 4;
    const line = (t, y, size) => {
      x.font = `bold ${size}px Georgia, "Times New Roman", serif`;
      x.strokeText(t, w / 2, y, w - 30); x.fillText(t, w / 2, y, w - 30);
    };
    line('COUNTY', 76, 112); line("SHERIFF'S OFFICE", 208, 112);
  }, { metalness: 0.4, roughness: 0.4 });
  S.plane(sign, 0, 5.2, 6.025, 4.8, 1.35);

  // entrance surround, canopy, porch, steps, rails
  S.box(M.trim, -1.5, FL, 6, -1.3, 3.2, 6.14); S.box(M.trim, 1.3, FL, 6, 1.5, 3.2, 6.14);
  S.box(M.trim, -1.6, 3.15, 6, 1.6, 3.4, 6.18);
  S.rbox(M.darkMetal, 0, 3.6, 6.55, 3.7, 0.18, 1.1, 0.03);
  S.box(M.trim, -1.82, 3.69, 6, 1.82, 3.74, 7.08);
  [-1.65, 1.65].forEach(x => S.rod(M.darkMetal, V3(x, 3.68, 6.95), V3(x, 4.05, 6.05), 0.018));
  S.box(M.concrete, -2.6, 0, 6.08, 2.6, FL, 7.3);
  S.box(M.concrete, -2.6, 0, 7.3, 2.6, 0.3, 7.65);
  S.box(M.concrete, -2.6, 0, 7.65, 2.6, 0.15, 8.0);
  S.box(M.rubber, -1.1, FL, 6.2, 1.1, FL + 0.012, 7.0);
  floorQ(-2.6, 2.6, 5.7, 7.3, FL); rampZ(-2.6, 2.6, 8.0, 0.02, 7.3, FL);
  [-2.5, -1.9, 1.9, 2.5].forEach(x => {
    S.rod(M.steel, V3(x, 0, 7.95), V3(x, 0.95, 7.95), 0.025);
    S.rod(M.steel, V3(x, FL, 6.4), V3(x, FL + 0.95, 6.4), 0.025);
    S.rod(M.steel, V3(x, FL + 0.95, 6.4), V3(x, FL + 0.95, 7.3), 0.03);
    S.rod(M.steel, V3(x, FL + 0.95, 7.3), V3(x, 0.95, 7.95), 0.03);
    collide(x - 0.04, 0, 6.4, x + 0.04, FL + 1, 7.95);
  });

  // rear steps
  S.box(M.concrete, -0.9, 0, -6.9, 0.8, FL, -6.08);
  S.box(M.concrete, -0.9, 0, -7.25, 0.8, 0.22, -6.9);
  floorQ(-0.9, 0.8, -6.9, -5.7, FL); rampZ(-0.9, 0.8, -7.4, 0.02, -6.9, FL);

  // downspouts, scuppers, meters, conduit
  [[-8.3, -6.12], [8.3, -6.12]].forEach(([x, z]) => {
    S.cyl(M.darkMetal, x, 3.95, z, 0.06, 7.7);
    S.box(M.darkMetal, x - 0.14, 7.65, z - 0.08, x + 0.14, 7.95, z + 0.1);
    S.rod(M.darkMetal, V3(x, 0.12, z), V3(x, 0.05, z - 0.45), 0.06);
    for (let y = 1; y < 7.5; y += 1.6) S.box(M.steel, x - 0.09, y, z - 0.08, x + 0.09, y + 0.04, z + 0.1);
  });
  S.cyl(M.darkMetal, -9.1, 3.9, 5.3, 0.055, 7.6);
  S.rbox(M.steel, -9.14, 1.3, -3.6, 0.2, 0.7, 0.5, 0.04);
  S.rbox(M.steel, -9.14, 1.25, -4.3, 0.18, 0.5, 0.4, 0.04);
  S.rod(M.yellow, V3(-9.14, 0, -4.3), V3(-9.14, 1, -4.3), 0.035);
  S.rod(M.steel, V3(-9.1, 1.6, -3.6), V3(-9.1, 4, -3.6), 0.025);

  // ================= FLOORS / CEILINGS / ROOF =================
  function slab(B, mat, x0, x1, z0, z1, y0, y1, h) {
    if (!h) return B.box(mat, x0, y0, z0, x1, y1, z1);
    const [hx0, hx1, hz0, hz1] = h;
    if (hx0 > x0) B.box(mat, x0, y0, z0, hx0, y1, z1);
    if (hx1 < x1) B.box(mat, hx1, y0, z0, x1, y1, z1);
    if (hz0 > z0) B.box(mat, hx0, y0, z0, hx1, y1, hz0);
    if (hz1 < z1) B.box(mat, hx0, y0, hz1, hx1, y1, z1);
  }
  function walkSlab(x0, x1, z0, z1, y, [hx0, hx1, hz0, hz1]) {
    floorQ(x0, hx0, z0, z1, y); floorQ(hx1, x1, z0, z1, y);
    floorQ(hx0, hx1, z0, hz0, y); floorQ(hx0, hx1, hz1, z1, y);
  }
  const holeA = [-8.7, -7.35, -4.0, 1.6], holeB = [-7.35, -6.0, -4.0, 1.6];

  S.box(M.concrete, -8.8, 0, -5.8, 8.8, FL - 0.02, 5.8);
  I.box(M.tile, -8.7, FL - 0.02, -5.7, 8.7, FL, 5.7);
  floorQ(-8.8, 9.0, -5.8, 5.8, FL);

  slab(I, M.ceiling, -8.7, 8.7, -5.7, 5.7, C1, C1 + 0.04, holeA);
  slab(I, M.concrete, -8.7, 8.7, -5.7, 5.7, C1 + 0.04, F2 - 0.02, holeA);
  slab(I, M.carpet, -8.7, 8.7, -5.7, 5.7, F2 - 0.02, F2, holeA);
  walkSlab(-8.7, 8.7, -5.7, 5.7, F2, holeA);

  slab(I, M.ceiling, -8.7, 8.7, -5.7, 5.7, C2, C2 + 0.04, holeB);
  slab(S, M.roof, -8.8, 8.8, -5.8, 5.8, C2 + 0.04, RF, holeB);
  walkSlab(-8.8, 8.8, -5.8, 5.8, RF, holeB);

  // ================= STAIRS =================
  for (let i = 0; i < 20; i++) {
    // flight 1: ground -> 2nd floor (solid)
    const za = 1.6 - i * 0.28, top = FL + (i + 1) * 0.19;
    I.box(M.concrete, -8.7, FL, za - 0.28, -7.39, top - 0.03, za);
    I.box(M.rubber, -8.7, top - 0.03, za - 0.28, -7.39, top, za + 0.02);
    I.box(M.yellow, -8.7, top - 0.012, za - 0.02, -7.39, top + 0.002, za + 0.022);
    // flight 2: 2nd floor -> roof (open steel treads)
    const zb = -4.0 + i * 0.28, t2 = F2 + (i + 1) * 0.1825;
    I.box(M.steel, -7.31, t2 - 0.045, zb, -6.04, t2, zb + 0.3);
  }
  rampZ(-8.7, -7.35, 1.6, FL, -4.0, F2);
  rampZ(-7.35, -6.0, -4.0, F2, 1.6, RF);
  [-7.3, -6.04].forEach(x => I.rod(M.darkMetal, V3(x, F2, -4), V3(x, RF - 0.1, 1.6), 0.06));
  const rail = (x, za, ya, zb, yb) => {
    I.rod(M.wood, V3(x, ya + 1, za), V3(x, yb + 1, zb), 0.035);
    I.rod(M.darkMetal, V3(x, ya + 0.55, za), V3(x, yb + 0.55, zb), 0.02);
    for (let k = 0; k <= 8; k++) {
      const t = k / 8, z = za + (zb - za) * t, y = ya + (yb - ya) * t;
      I.rod(M.darkMetal, V3(x, y, z), V3(x, y + 1, z), 0.018);
    }
  };
  rail(-7.39, 1.6, FL, -4.0, F2);
  rail(-7.31, -4.0, F2, 1.6, RF);
  rail(-5.98, -4.0, F2, 1.6, F2);
  I.rod(M.wood, V3(-8.7, F2 + 1, 1.62), V3(-7.35, F2 + 1, 1.62), 0.035);
  [-8.6, -8.0, -7.4].forEach(x => I.rod(M.darkMetal, V3(x, F2, 1.62), V3(x, F2 + 1, 1.62), 0.02));
  collide(-7.39, FL, -4.0, -7.31, 9.0, 1.6);            // divider between flights
  collide(-8.7, FL, -4.08, -7.39, C1 - 0.05, -3.98);    // under flight 1
  collide(-8.7, F2, 1.6, -7.35, F2 + 1.05, 1.66);       // guard at stair void
  collide(-7.35, F2, 1.58, -6.0, C2, 1.66);             // under flight 2
  collide(-6.02, F2, -4.0, -5.94, 9.0, 1.6);            // open side of flight 2

  // roof bulkhead
  wall(S, 'z', -7.45, -7.35, -4.15, 2.65, RF, 10.2, M.stucco);
  wall(S, 'z', -6.0, -5.9, -4.15, 2.65, RF, 10.2, M.stucco);
  wall(S, 'x', -4.15, -4.0, -7.35, -6.0, RF, 10.2, M.stucco);
  wall(S, 'x', 2.5, 2.65, -7.35, -6.0, RF, 10.2, M.stucco, [[-7.23, -6.13, RF, RF + 2.1]]);
  S.box(M.roof, -7.55, 10.2, -4.25, -5.8, 10.32, 2.75);

  // ================= ROOF EQUIPMENT =================
  function hvac(x, z, w, d) {
    S.box(M.darkMetal, x - w / 2, RF, z - d / 2, x + w / 2, RF + 0.15, z + d / 2);
    S.rbox(M.steel, x, RF + 0.65, z, w - 0.1, 1.0, d - 0.1, 0.06);
    for (let y = 0.35; y < 0.95; y += 0.09)
      S.box(M.frame, x - w / 2 + 0.15, RF + y, z + d / 2 - 0.06, x + w / 2 - 0.15, RF + y + 0.035, z + d / 2 - 0.03);
    S.cyl(M.darkMetal, x, RF + 1.19, z, Math.min(w, d) * 0.3, 0.1, { seg: 24 });
    for (let a = 0; a < Math.PI; a += Math.PI / 4)
      S.box(M.frame, x - Math.cos(a) * 0.02 - 0.01, RF + 1.24, z - 0.3, x + 0.01, RF + 1.26, z + 0.3);
    collide(x - w / 2, RF, z - d / 2, x + w / 2, RF + 1.25, z + d / 2);
  }
  hvac(-1.5, -2.5, 2.2, 1.5); hvac(3.2, -2.5, 2.2, 1.5); hvac(5.8, 1.5, 1.4, 1.4);
  S.box(M.steel, -0.4, RF + 0.3, -2.8, 2.1, RF + 0.7, -2.3);       // duct
  [[1, 1], [2, 1.4], [-3, -4.4], [7.4, -4]].forEach(([x, z]) => {
    S.cyl(M.steel, x, RF + 0.3, z, 0.09, 0.6);
    S.cyl(M.steel, x, RF + 0.65, z, 0.18, 0.1, { rt: 0.06 });
  });
  S.cyl(M.steel, 7, RF + 1.8, -1, 0.05, 3.6);                       // radio mast
  [2.2, 2.8, 3.4].forEach(h => S.rod(M.steel, V3(6.5, RF + h, -1), V3(7.5, RF + h, -1), 0.015));
  S.cyl(M.beaconR, 7, RF + 3.68, -1, 0.07, 0.14);
  S.cyl(M.white, -4, RF + 0.8, -4.5, 0.5, 0.08, { rt: 0.15, rx: 0.9, seg: 24 });
  S.cyl(M.steel, -4, RF + 0.35, -4.55, 0.04, 0.7);
  S.cyl(M.green, 0.5, RF + 0.55, -4.6, 0.4, 1.6, { rz: Math.PI / 2, seg: 20 });  // tank
  [-0.1, 1.1].forEach(x => S.box(M.darkMetal, x - 0.06, RF, -5, x + 0.06, RF + 0.3, -4.2));
  collide(-0.3, RF, -5, 1.3, RF + 1, -4.2);

  // ================= SALLY PORT GARAGE =================
  const GH = 4.45;
  const gFront = [[10.4, 14.8, 0, 3.3]];
  wall(S, 'x', 3.75, 4.0, 9, 16, 0, GH, M.stucco, gFront);
  wall(S, 'x', -6.0, -5.75, 9, 16, 0, GH, M.stucco, [span(12.5, 1.2, [2.3, 3.0])]);
  wall(S, 'z', 15.75, 16, -5.75, 3.75, 0, GH, M.stucco, [span(-1, 1.2, [1.8, 2.8])]);
  win('x', -6, -1, 11.9, 13.1, 2.3, 3.0);
  win('z', 16, 1, -1.6, -0.4, 1.8, 2.8);
  S.box(M.concrete, 9, 0, -5.75, 15.75, 0.05, 3.75);
  floorQ(9, 16, -6, 4.5, 0.05);
  S.box(M.roof, 9.05, 3.85, -5.75, 15.75, 4.05, 3.75);
  [[9, 16.12, 3.7, 4.12], [9, 16.12, -6.12, -5.7], [15.7, 16.12, -5.7, 3.7]].forEach(
    ([a, b, c, d]) => S.box(M.trim, a, GH, c, b, GH + 0.16, d));
  S.box(M.trim, 9, 3.75, 4, 16.08, 3.95, 4.09);
  S.box(M.base, 9, 0, 4, 10.3, 0.75, 4.08); S.box(M.base, 14.9, 0, 4, 16.08, 0.75, 4.08);
  S.box(M.base, 16, 0, -6, 16.08, 0.75, 4);
  S.box(M.trim, 10.25, 3.3, 3.98, 14.95, 3.55, 4.1);
  [10.32, 14.88].forEach(x => S.box(M.darkMetal, x - 0.08, 0, 3.98, x + 0.08, 3.3, 4.08));
  [10.05, 15.15].forEach(x => {                                   // bollards
    S.cyl(M.yellow, x, 0.55, 4.55, 0.1, 1.1); S.cyl(M.black, x, 0.95, 4.55, 0.104, 0.1);
    collide(x - 0.1, 0, 4.45, x + 0.1, 1.1, 4.65);
  });
  // step from garage up to the building
  I.box(M.concrete, 9.0, 0, -1.6, 9.9, FL, 0.1);
  I.box(M.concrete, 9.9, 0, -1.6, 10.25, 0.3, 0.1);
  I.box(M.concrete, 10.25, 0, -1.6, 10.6, 0.15, 0.1);
  floorQ(8.8, 9.9, -1.6, 0.1, FL);
  quad(V3(9.9, FL, -1.6), V3(9.9, FL, 0.1), V3(10.7, 0.05, 0.1), V3(10.7, 0.05, -1.6));

  // ================= INTERIOR PARTITIONS =================
  const DH = 2.2;
  const door1 = (a, y) => [a, a + 1.1, y, y + DH];
  // ground floor
  wall(I, 'x', 1.55, 1.65, -6, 8.7, FL, C1, M.paint,
    [[-1.6, 1.4, FL + 1.05, FL + 2.15], door1(2.0, FL)], { base: true });
  wall(I, 'z', -3.25, -3.15, 1.65, 5.7, FL, C1, M.paint, [door1(3.0, FL)], { base: true });
  wall(I, 'z', 3.55, 3.65, 1.65, 5.7, FL, C1, M.paint, [door1(3.0, FL)], { base: true });
  // reception window + counter
  I.box(M.glass, -1.6, FL + 1.3, 1.59, 1.4, FL + 2.15, 1.61);
  collide(-1.6, FL + 1.05, 1.55, 1.4, FL + 2.15, 1.65);
  [-1.6, -0.6, 0.4, 1.36].forEach(x => I.box(M.frame, x, FL + 1.05, 1.57, x + 0.04, FL + 2.15, 1.63));
  I.rbox(M.wood, -0.1, FL + 1.07, 1.6, 3.2, 0.06, 0.6, 0.02);
  // cells
  wall(I, 'z', 2.95, 3.05, -5.7, -2.8, FL, C1, M.concrete);
  wall(I, 'z', 5.8, 5.9, -5.7, -2.8, FL, C1, M.concrete);
  const bars = (a, b) => {
    for (let x = a; x <= b + 0.001; x += 0.12) I.cyl(M.steel, x, FL + 1.3, -2.8, 0.018, 2.6, { seg: 6 });
    [0.1, 1.25, 2.55].forEach(h => I.box(M.darkMetal, a, FL + h, -2.83, b, FL + h + 0.06, -2.77));
    collide(a, FL, -2.84, b, C1, -2.76);
  };
  bars(3.05, 3.3); bars(4.34, 5.8); bars(5.9, 6.2); bars(7.24, 8.7);
  I.box(M.darkMetal, 3.05, FL + 2.6, -2.86, 8.7, C1, -2.74);
  [[3.05, 5.8], [5.9, 8.7]].forEach(([a, b]) => {
    I.box(M.steel, b - 0.85, FL + 0.4, -5.68, b - 0.05, FL + 0.5, -3.7);       // bunk
    I.rbox(M.blue, b - 0.45, FL + 0.56, -4.7, 0.74, 0.12, 1.85, 0.05);
    I.rbox(M.white, b - 0.45, FL + 0.66, -5.4, 0.55, 0.1, 0.35, 0.05);
    [-5.6, -3.8].forEach(z => I.box(M.darkMetal, b - 0.8, FL, z, b - 0.74, FL + 0.4, z + 0.06));
    collide(b - 0.85, FL, -5.7, b, FL + 0.6, -3.7);
    I.cyl(M.steel, a + 0.35, FL + 0.22, -5.3, 0.18, 0.44, { rt: 0.22 });       // toilet
    I.rbox(M.steel, a + 0.35, FL + 0.75, -5.6, 0.45, 0.5, 0.18, 0.04);
    collide(a + 0.1, FL, -5.7, a + 0.6, FL + 0.9, -5.0);
  });
  // second floor
  wall(I, 'x', 0.95, 1.05, -5.95, 8.7, F2, C2, M.paint, [door1(-1.0, F2), door1(4.0, F2)], { base: true });
  wall(I, 'z', 1.95, 2.05, 1.05, 5.7, F2, C2, M.paint, [], { base: true });
  wall(I, 'z', 2.95, 3.05, -5.7, 0.95, F2, C2, M.paint, [door1(-0.8, F2)], { base: true });

  // ================= DOORS =================
  function makeDoor({ name, x, y, z, base = 0, swing = 1.65, w = 1.1, h = DH, style = 'wood' }) {
    const pivot = new THREE.Group(); pivot.position.set(x, y, z); pivot.rotation.y = base;
    const B = new Batch();
    if (style === 'glass') {
      B.box(M.frame, 0.01, 0.01, -0.03, 0.09, h, 0.03); B.box(M.frame, w - 0.09, 0.01, -0.03, w - 0.01, h, 0.03);
      B.box(M.frame, 0.09, 0.01, -0.03, w - 0.09, 0.22, 0.03); B.box(M.frame, 0.09, h - 0.1, -0.03, w - 0.09, h, 0.03);
      B.box(M.frame, 0.09, 1.02, -0.028, w - 0.09, 1.08, 0.028);
      B.box(M.glass, 0.09, 0.22, -0.006, w - 0.09, h - 0.1, 0.006);
    } else {
      const m = style === 'steel' ? M.steel : M.wood;
      B.box(m, 0.01, 0.01, -0.028, w - 0.01, 0.9, 0.028);
      B.box(m, 0.01, 0.9, -0.028, 0.3, h - 0.01, 0.028);
      B.box(m, w - 0.3, 0.9, -0.028, w - 0.01, h - 0.01, 0.028);
      B.box(m, 0.3, 1.85, -0.028, w - 0.3, h - 0.01, 0.028);
      B.box(m, 0.3, 0.9, -0.028, w - 0.3, 1.3, 0.028);
      B.box(M.glass, 0.3, 1.3, -0.006, w - 0.3, 1.85, 0.006);
      [-0.033, 0.033].forEach(d => B.box(M.steel, 0.08, 0.08, d - 0.004, w - 0.08, 0.28, d + 0.004));
    }
    [-0.075, 0.075].forEach(d => {
      B.rod(M.steel, V3(w - 0.14, 0.92, d), V3(w - 0.14, 1.22, d), 0.018);
      [0.96, 1.18].forEach(hy => B.rod(M.steel, V3(w - 0.14, hy, 0), V3(w - 0.14, hy, d), 0.012));
    });
    B.flush(pivot); doorsG.add(pivot);
    const d = { name, pivot, open: false, t: 0, ci: collide(0, 0, 0, 0, 0, 0) };
    d.apply = () => { pivot.rotation.y = base + swing * d.t * d.t * (3 - 2 * d.t); };
    d.box = () => {
      const a = pivot.rotation.y, ex = x + Math.cos(a) * w, ez = z - Math.sin(a) * w;
      return box3(Math.min(x, ex) - 0.03, y, Math.min(z, ez) - 0.03, Math.max(x, ex) + 0.03, y + h, Math.max(z, ez) + 0.03);
    };
    register(d, pivot);
    return d;
  }
  function register(d, obj) {
    obj.userData.interactive = 'door';
    obj.userData.door = d;
    obj.userData.toggle = () => { d.open = !d.open; };
    doors.push(d);
    localCol[d.ci].copy(d.box());
  }

  const H = Math.PI / 2;
  // base yaw: +X = 0, -X = PI, +Z = -PI/2, -Z = PI/2
  makeDoor({ name: 'entryL', x: -1.3, y: FL, z: 5.9, base: 0, swing: -1.6, w: 1.3, h: 2.7, style: 'glass' });
  makeDoor({ name: 'entryR', x: 1.3, y: FL, z: 5.9, base: Math.PI, swing: 1.6, w: 1.3, h: 2.7, style: 'glass' });
  makeDoor({ name: 'rear', x: -0.6, y: FL, z: -5.9, base: 0, swing: 1.6, style: 'steel' });
  makeDoor({ name: 'garageEntry', x: 8.92, y: FL, z: -1.3, base: -H, swing: 1.6, style: 'steel' });
  makeDoor({ name: 'secure', x: 2.0, y: FL, z: 1.6, base: 0, swing: 1.6, style: 'steel' });
  makeDoor({ name: 'locker', x: -3.2, y: FL, z: 3.0, base: -H, swing: -1.6 });
  makeDoor({ name: 'interview', x: 3.6, y: FL, z: 3.0, base: -H, swing: 1.6 });
  makeDoor({ name: 'dispatch', x: -1.0, y: F2, z: 1.0, base: 0, swing: -1.6 });
  makeDoor({ name: 'sheriff', x: 4.0, y: F2, z: 1.0, base: 0, swing: -1.6 });
  makeDoor({ name: 'armory', x: 3.0, y: F2, z: -0.8, base: -H, swing: 1.6, style: 'steel' });
  makeDoor({ name: 'roof', x: -7.23, y: RF, z: 2.58, base: 0, swing: -1.6, style: 'steel', h: 2.1 });

  // sliding cell doors
  [3.3, 6.2].forEach((x0, i) => {
    const g = new THREE.Group(); g.position.set(x0, FL, -2.72);
    const B = new Batch();
    for (let x = 0.02; x <= 1.03; x += 0.125) B.cyl(M.darkMetal, x, 1.3, 0, 0.02, 2.55, { seg: 6 });
    [0.05, 1.1, 2.5].forEach(h => B.box(M.darkMetal, 0, h, -0.03, 1.04, h + 0.08, 0.03));
    B.rbox(M.steel, 0.1, 1.14, 0.04, 0.16, 0.24, 0.05);
    B.flush(g); doorsG.add(g);
    const d = { name: 'cell' + (i + 1), open: false, t: 0, ci: collide(0, 0, 0, 0, 0, 0) };
    d.apply = () => { g.position.x = x0 + 1.05 * d.t * d.t * (3 - 2 * d.t); };
    d.box = () => box3(g.position.x, FL, -2.76, g.position.x + 1.04, FL + 2.6, -2.68);
    register(d, g);
  });

  // roll-up sally port door + wall buttons
  {
    const g = new THREE.Group(); g.position.set(12.6, 3.3, 3.87);
    const B = new Batch();
    B.box(M.garage, -2.2, -3.3, -0.035, 2.2, 0, 0.035);
    B.box(M.rubber, -2.2, -3.3, -0.045, 2.2, -3.22, 0.045);
    [-0.5, 0.5].forEach(x => B.rbox(M.darkMetal, x, -2.2, 0.05, 0.3, 0.06, 0.04));
    B.flush(g); doorsG.add(g);
    const d = { name: 'sallyPort', open: false, t: 0, speed: 0.45, ci: collide(0, 0, 0, 0, 0, 0) };
    d.apply = () => { g.scale.y = 1 - 0.95 * d.t; };
    d.box = () => box3(10.4, 0, 3.82, 14.8, 3.3, 3.92);
    register(d, g);
    S.box(M.darkMetal, 10.35, 3.3, 3.45, 14.85, 3.75, 3.75);       // drum housing
    [4.04, 3.71].forEach(z => {
      const b = new THREE.Group(); b.position.set(15.3, 1.3, z);
      new Batch().rbox(M.yellow, 0, 0, 0, 0.2, 0.28, 0.08).rbox(M.red, 0, 0, z > 3.9 ? 0.05 : -0.05, 0.08, 0.08, 0.04).flush(b);
      b.userData = { interactive: 'door', door: d, toggle: () => { d.open = !d.open; } };
      doorsG.add(b);
    });
  }

  // ================= FURNITURE (static) =================
  function desk(x, y, z, ry, screens = 1) {
    const g = new Batch();
    g.rbox(M.wood, 0, 0.75, 0, 1.6, 0.05, 0.8, 0.015);
    [-0.55, 0.55].forEach(px => g.rbox(M.darkMetal, px, 0.37, 0, 0.45, 0.72, 0.7, 0.015));
    [0.2, 0.42, 0.62].forEach(py => g.box(M.steel, -0.68, py, -0.37, -0.42, py + 0.025, -0.35));
    for (let i = 0; i < screens; i++) {
      const px = (i - (screens - 1) / 2) * 0.58;
      g.rbox(M.plastic, px, 1.12, 0.2, 0.55, 0.35, 0.04);
      g.plane(i % 2 ? M.screenB : M.screenA, px, 1.12, 0.175, 0.51, 0.31, Math.PI);
      g.box(M.plastic, px - 0.03, 0.78, 0.2, px + 0.03, 0.96, 0.23);
      g.box(M.plastic, px - 0.12, 0.775, 0.13, px + 0.12, 0.79, 0.3);
    }
    g.rbox(M.plastic, 0, 0.79, -0.14, 0.46, 0.025, 0.16);
    g.rbox(M.white, 0.55, 0.785, -0.1, 0.22, 0.015, 0.3);
    g.cyl(M.red, -0.62, 0.83, -0.15, 0.045, 0.1);
    for (const [mat, list] of g.map) list.forEach(q => { q.rotateY(ry); q.translate(x, y, z); I.geo(mat, q); });
    const c = Math.abs(Math.cos(ry)), s = Math.abs(Math.sin(ry));
    collide(x - (0.8 * c + 0.4 * s), y, z - (0.4 * c + 0.8 * s), x + (0.8 * c + 0.4 * s), y + 0.8, z + (0.4 * c + 0.8 * s));
  }
  function cabinet(x, y, z, w, h, d, mat = M.steel, doorsN = 1, faceZ = 1) {
    I.rbox(mat, x, y + h / 2, z, w, h, d, 0.015);
    const dw = w / doorsN, f = z + faceZ * (d / 2 + 0.006);
    for (let i = 0; i < doorsN; i++) {
      const cx = x - w / 2 + dw * (i + 0.5);
      I.box(M.frame, cx + dw / 2 - 0.006, y + 0.04, f - 0.006, cx + dw / 2, y + h - 0.04, f + 0.002);
      I.box(M.darkMetal, cx + dw * 0.25, y + h * 0.55, f - 0.01, cx + dw * 0.3, y + h * 0.65, f + 0.015);
      for (let k = 0; k < 4; k++)
        I.box(M.frame, cx - dw * 0.25, y + h * 0.82 + k * 0.035, f - 0.006, cx + dw * 0.25, y + h * 0.82 + k * 0.035 + 0.012, f + 0.002);
    }
    collide(x - w / 2, y, z - d / 2, x + w / 2, y + h, z + d / 2);
  }
  function shelving(x, y, z, len, levels = 4) {   // runs along Z
    for (const dz of [-len / 2, 0, len / 2]) for (const dx of [-0.28, 0.28])
      I.box(M.darkMetal, x + dx - 0.02, y, z + dz - 0.02, x + dx + 0.02, y + 2.2, z + dz + 0.02);
    for (let l = 0; l < levels; l++) {
      const h = y + 0.15 + l * 0.6;
      I.box(M.steel, x - 0.3, h, z - len / 2, x + 0.3, h + 0.03, z + len / 2);
      for (let k = -len / 2 + 0.3, n = 0; k < len / 2 - 0.2; k += 0.5, n++) {
        if ((n + l) % 4 === 3) continue;
        const bh = 0.24 + ((n * 7 + l * 3) % 4) * 0.05;
        I.rbox(M.cardboard, x, h + 0.03 + bh / 2, z + k, 0.45, bh, 0.4, 0.012);
        I.box(M.white, x - 0.232, h + 0.1, z + k - 0.09, x - 0.226, h + 0.2, z + k + 0.09);
      }
    }
    collide(x - 0.3, y, z - len / 2, x + 0.3, y + 2.2, z + len / 2);
  }
  const table = (x, y, z, w, d, mat = M.wood) => {
    I.rbox(mat, x, y + 0.75, z, w, 0.06, d, 0.02);
    for (const sx of [-1, 1]) for (const sz of [-1, 1])
      I.cyl(M.darkMetal, x + sx * (w / 2 - 0.1), y + 0.37, z + sz * (d / 2 - 0.1), 0.03, 0.72);
    collide(x - w / 2, y, z - d / 2, x + w / 2, y + 0.78, z + d / 2);
  };
  const art = (w, h, draw) => decal(w, h, draw);
  const poster = art(512, 256, (x) => {
    x.fillStyle = '#e8e6dc'; x.fillRect(0, 0, 512, 256);
    x.strokeStyle = '#6a7a5a'; x.lineWidth = 3;
    for (let i = 0; i < 9; i++) { x.beginPath(); x.moveTo(0, 30 + i * 26); x.bezierCurveTo(150, i * 40, 300, 260 - i * 20, 512, 40 + i * 22); x.stroke(); }
    x.fillStyle = '#a22'; for (let i = 0; i < 14; i++) { x.beginPath(); x.arc(40 + (i * 97) % 440, 40 + (i * 53) % 190, 6, 0, 7); x.fill(); }
    x.fillStyle = '#222'; x.font = 'bold 26px sans-serif'; x.fillText('COUNTY PATROL DISTRICTS', 90, 30);
  });
  const heights = art(128, 512, (x) => {
    x.fillStyle = '#eee'; x.fillRect(0, 0, 128, 512); x.fillStyle = '#111'; x.font = '22px sans-serif';
    for (let i = 0; i < 12; i++) { x.fillRect(0, 30 + i * 40, 128, 4); x.fillText(`${6 - Math.floor(i / 4)}'${(3 - i % 4) * 3}"`, 40, 25 + i * 40); }
  });

  // Lobby
  [-2.4, -1.8].forEach(x => collide(x - 0.3, FL, 4.9, x + 0.3, FL + 0.9, 5.5));
  I.rbox(M.wood, -2.1, FL + 0.45, 5.25, 1.4, 0.08, 0.45, 0.02);
  [-2.7, -1.5].forEach(x => I.box(M.darkMetal, x, FL, 5.05, x + 0.06, FL + 0.42, 5.45));
  I.rbox(M.rubber, 0, FL + 0.008, 4.8, 2.2, 0.012, 1.3, 0.004);
  star(-2.3, FL + 2.1, 1.66, 0.35, 0.03, M.gold);
  I.plane(poster, -3.14, FL + 1.7, 2.35, 1.1, 0.6, H);
  desk(-0.1, FL, 0.95, Math.PI, 2);
  // Locker room
  cabinet(-4.6, FL, 1.95, 2.4, 1.95, 0.55, M.blue, 6);
  cabinet(-4.6, FL, 5.4, 2.0, 1.95, 0.55, M.blue, 5, -1);
  I.rbox(M.wood, -4.8, FL + 0.45, 3.6, 1.6, 0.07, 0.35, 0.02);
  [-5.5, -4.1].forEach(x => I.box(M.darkMetal, x, FL, 3.55, x + 0.05, FL + 0.43, 3.65));
  collide(-5.6, FL, 3.42, -4, FL + 0.5, 3.78);
  // Interview room
  table(6.2, FL, 3.7, 1.6, 0.9, M.steel);
  I.plane(M.frame, 8.69, FL + 1.7, 3.0, 1.8, 0.9, -H);
  I.cyl(M.black, 8.5, C1 - 0.2, 5.5, 0.08, 0.14);
  I.rbox(M.plastic, 6.6, FL + 0.82, 3.7, 0.22, 0.07, 0.14);
  // Booking / bullpen
  desk(-3.8, FL, -1.0, 0, 1); desk(-3.8, FL, -3.6, 0, 1); desk(-1.0, FL, -2.2, H, 2);
  cabinet(-2.8, FL, -5.45, 1.5, 1.35, 0.5, M.steel, 3);
  I.plane(heights, 2.94, FL + 1.3, -2.0, 0.01, 0.01);
  I.plane(heights, 1.6, FL + 1.25, -5.69, 0.6, 2.2);
  I.plane(poster, -3.2, FL + 2.0, 1.54, 2.0, 1.0, Math.PI);
  I.cyl(M.black, 1.6, FL + 0.6, -4.6, 0.02, 1.2); I.rbox(M.plastic, 1.6, FL + 1.3, -4.6, 0.2, 0.14, 0.18);
  // Dispatch (2F)
  desk(0.6, F2, 2.6, H, 3); desk(0.6, F2, 4.5, H, 3); desk(-2.8, F2, 3.4, H, 2);
  for (let r = 0; r < 2; r++) for (let c = 0; c < 3; c++) {
    I.rbox(M.plastic, 1.91, F2 + 1.75 + r * 0.7, 2.1 + c * 1.3, 0.06, 0.66, 1.2);
    I.plane((r + c) % 2 ? M.screenA : M.screenB, 1.87, F2 + 1.75 + r * 0.7, 2.1 + c * 1.3, 1.14, 0.6, -H);
  }
  I.plane(poster, -4.5, F2 + 1.7, 1.06, 2.2, 1.1);
  // Sheriff's office
  desk(6.8, F2, 3.4, H, 1);
  cabinet(3.0, F2, 5.4, 1.6, 2.1, 0.45, M.wood, 3, -1);
  table(3.4, F2, 2.2, 0.9, 0.9);
  star(8.68, F2 + 2.1, 3.4, 0.01, 0.01, M.gold);
  I.rbox(M.wood, 8.67, F2 + 2.0, 3.4, 0.04, 0.9, 0.9, 0.01);
  [[2.1, M.red], [4.7, M.blue]].forEach(([z, m]) => {
    I.cyl(M.gold, 8.35, F2 + 1.15, z, 0.02, 2.3); I.cyl(M.darkMetal, 8.35, F2 + 0.03, z, 0.18, 0.06);
    I.rbox(m, 8.33, F2 + 1.75, z + 0.14, 0.06, 0.95, 0.28, 0.03);
  });
  // Armory / evidence
  shelving(8.3, F2, -3.4, 3.6); shelving(6.4, F2, -3.4, 3.2);
  cabinet(4.2, F2, -5.4, 1.8, 2.0, 0.55, M.darkMetal, 3);
  I.box(M.wood, 5.6, F2 + 0.3, 0.75, 8.0, F2 + 0.4, 0.95);
  I.box(M.wood, 5.6, F2 + 1.15, 0.84, 8.0, F2 + 1.23, 0.95);
  for (let x = 5.85; x < 7.9; x += 0.33) {                        // long-gun rack
    I.box(M.wood, x - 0.04, F2 + 0.4, 0.76, x + 0.04, F2 + 0.75, 0.86);
    I.box(M.black, x - 0.03, F2 + 0.75, 0.77, x + 0.03, F2 + 1.1, 0.85);
    I.cyl(M.black, x, F2 + 1.38, 0.81, 0.016, 0.6);
  }
  collide(5.6, F2, 0.7, 8.0, F2 + 1.7, 0.95);
  // Break room / detectives
  table(-2.2, F2, -2.4, 2.4, 1.1);
  cabinet(0.4, F2, -5.35, 3.0, 0.9, 0.65, M.wood, 5);
  I.box(M.steel, -1.15, F2 + 0.9, -5.7, 1.95, F2 + 0.95, -4.98);
  I.rbox(M.black, -0.4, F2 + 1.15, -5.4, 0.3, 0.4, 0.3, 0.04);
  I.rbox(M.steel, 1.2, F2 + 1.1, -5.4, 0.55, 0.3, 0.4, 0.03);
  cabinet(2.4, F2, -5.3, 0.8, 1.9, 0.75, M.white, 1);
  cabinet(-4.7, F2, -5.3, 1.0, 1.95, 0.75, M.red, 1);
  I.plane(M.screenA, -4.82, F2 + 1.2, -4.915, 0.6, 0.9);
  desk(1.8, F2, -1.0, H, 1); desk(-4.6, F2, -0.6, -H, 1);

  // ---------- baseboard-level detail: outlets, switches, sprinklers ----------
  [FL, F2].forEach(y => {
    for (let x = -5; x <= 7; x += 3) {
      I.box(M.white, x, y + 0.3, 5.68, x + 0.09, y + 0.43, 5.7);
      for (const z of [-3, 3]) I.cyl(M.steel, x + 0.5, y + 3.34, z, 0.04, 0.08);
    }
    for (const x of [-3, 2]) I.box(M.darkMetal, x, y + 3.3, -5.0, x + 0.6, y + 3.42, -4.4); // vents
  });

  // ================= PICKABLE PROPS =================
  function prop(name, parent, x, y, z, ry, half, mass, build) {
    const g = new THREE.Group(); g.name = name;
    g.position.set(x, y, z); g.rotation.y = ry;
    const b = new Batch(); build(b); b.flush(g);
    g.userData = { pickable: true, mass, halfExtents: V3(...half) };
    parent.add(g); pickables.push(g);
    return g;
  }
  const chair = (x, y, z, ry) => prop('chair', interiorG, x, y, z, ry, [0.27, 0.5, 0.27], 7, b => {
    b.rbox(M.fabric, 0, 0.48, 0, 0.48, 0.08, 0.46, 0.03);
    b.rbox(M.fabric, 0, 0.82, -0.22, 0.44, 0.45, 0.07, 0.03);
    b.box(M.darkMetal, -0.03, 0.45, -0.25, 0.03, 0.7, -0.21);
    b.cyl(M.steel, 0, 0.27, 0, 0.035, 0.36);
    for (let i = 0; i < 5; i++) {
      const a = i * Math.PI * 0.4, e = V3(Math.cos(a) * 0.28, 0.06, Math.sin(a) * 0.28);
      b.rod(M.plastic, V3(0, 0.1, 0), e, 0.025);
      b.cyl(M.rubber, e.x, 0.035, e.z, 0.035, 0.04, { rx: H });
    }
  });
  const cone = (x, y, z) => prop('cone', siteG, x, y, z, 0, [0.2, 0.36, 0.2], 3, b => {
    b.rbox(M.rubber, 0, 0.025, 0, 0.4, 0.05, 0.4, 0.015);
    b.cyl(M.orange, 0, 0.38, 0, 0.15, 0.66, { rt: 0.03 });
    b.cyl(M.white, 0, 0.42, 0, 0.0996, 0.11, { rt: 0.0796 });
  });
  const extinguisher = (parent, x, y, z) => prop('extinguisher', parent, x, y, z, 0, [0.1, 0.3, 0.1], 6, b => {
    b.cyl(M.red, 0, 0.23, 0, 0.09, 0.46);
    b.cyl(M.red, 0, 0.49, 0, 0.09, 0.06, { rt: 0.03 });
    b.cyl(M.steel, 0, 0.55, 0, 0.025, 0.07);
    b.box(M.black, -0.02, 0.57, -0.02, 0.11, 0.6, 0.02);
    b.rod(M.rubber, V3(0, 0.55, 0), V3(0.11, 0.25, 0), 0.014);
    b.box(M.white, -0.05, 0.18, 0.084, 0.05, 0.32, 0.093);
  });
  const crate = (parent, x, y, z, ry = 0) => prop('crate', parent, x, y, z, ry, [0.3, 0.25, 0.3], 12, b => {
    b.rbox(M.wood, 0, 0.25, 0, 0.56, 0.46, 0.56, 0.01);
    for (const sx of [-0.27, 0.27]) for (const sz of [-0.27, 0.27]) b.box(M.wood, sx - 0.035, 0, sz - 0.035, sx + 0.035, 0.5, sz + 0.035);
    [0.04, 0.46].forEach(h => b.box(M.darkMetal, -0.29, h - 0.015, -0.29, 0.29, h + 0.015, 0.29));
  });
  const barrel = (parent, x, y, z) => prop('barrel', parent, x, y, z, 0, [0.3, 0.45, 0.3], 30, b => {
    b.cyl(M.blue, 0, 0.45, 0, 0.29, 0.9, { seg: 24 });
    [0.02, 0.3, 0.6, 0.88].forEach(h => b.cyl(M.darkMetal, 0, h, 0, 0.3, 0.035, { seg: 24 }));
  });
  const toolbox = (x, y, z) => prop('toolbox', interiorG, x, y, z, 0.3, [0.28, 0.17, 0.13], 8, b => {
    b.rbox(M.red, 0, 0.12, 0, 0.55, 0.24, 0.24, 0.03);
    b.box(M.darkMetal, -0.28, 0.17, -0.125, 0.28, 0.19, 0.125);
    b.rod(M.steel, V3(-0.13, 0.32, 0), V3(0.13, 0.32, 0), 0.018);
    [-0.13, 0.13].forEach(px => b.rod(M.steel, V3(px, 0.24, 0), V3(px, 0.32, 0), 0.014));
  });
  const bin = (x, y, z) => prop('wasteBin', interiorG, x, y, z, 0, [0.17, 0.22, 0.17], 2, b => {
    b.cyl(M.darkMetal, 0, 0.21, 0, 0.14, 0.42, { rt: 0.17 });
    b.cyl(M.rubber, 0, 0.43, 0, 0.175, 0.025);
  });

  chair(-0.1, FL, 0.25, 0); chair(-3.8, FL, -1.75, 0); chair(-3.8, FL, -4.35, 0); chair(-1.75, FL, -2.2, H);
  chair(6.2, FL, 2.8, 0); chair(6.2, FL, 4.6, Math.PI);
  chair(-0.15, F2, 2.6, H); chair(-0.15, F2, 4.5, H); chair(-3.55, F2, 3.4, H);
  chair(7.6, F2, 3.4, -H); chair(5.6, F2, 3.0, H); chair(5.6, F2, 4.0, H);
  [-3, -2.2, -1.4].forEach(x => { chair(x, F2, -3.3, 0); chair(x, F2, -1.5, Math.PI); });
  extinguisher(interiorG, 3.3, FL, 5.4); extinguisher(interiorG, -5.6, F2, -5.45);
  extinguisher(interiorG, 15.5, 0.05, 2.8);
  crate(interiorG, 15.2, 0.05, -5.0); crate(interiorG, 14.55, 0.05, -5.1, 0.2); crate(interiorG, 15.15, 0.55, -5.0, -0.15);
  barrel(interiorG, 9.6, 0.05, -5.1); barrel(interiorG, 10.3, 0.05, -5.2);
  toolbox(14.6, 0.05, -3.2); bin(-2.7, FL, -0.4); bin(8.2, F2, 1.6); bin(-3.5, F2, -5.2);
  cone(9.7, 0.05, 5.6); cone(15.6, 0.05, 5.8); cone(14.2, 0.05, -2); cone(13.6, 0.05, -2.4);

  // Garage workbench
  table(15.2, 0.05, -2.6, 0.8, 2.2, M.wood);
  shelving(15.35, 0.05, 1.6, 2.0);

  // ================= LIGHT FIXTURES =================
  function addLight(light, kind, base) {
    light.userData.kind = kind; light.userData.base = base; light.intensity = base;
    lightsG.add(light); lights.push(light);
    return light;
  }
  const panel = (x, y, z) => {
    I.box(M.steel, x - 0.65, y - 0.05, z - 0.35, x + 0.65, y, z + 0.35);
    I.box(M.lamp, x - 0.6, y - 0.062, z - 0.3, x + 0.6, y - 0.05, z + 0.3);
  };
  [C1, C2].forEach(y => {
    [[0, 3.8], [-4.8, 3.8], [6, 3.8], [-3.5, -2.3], [0.5, -2.3], [5.8, -1.0], [5.8, -4.3]].forEach(([x, z]) => panel(x, y, z));
    [[-3, 3.4], [4.8, 3.6], [-2, -2.4], [5.6, -1.8]].forEach(([x, z]) => {
      const l = new THREE.PointLight(0xfff1d8, 1, 10, 2); l.position.set(x, y - 0.45, z);
      addLight(l, 'interior', 11);
    });
  });
  // garage hanging bay lights
  [-3, 1].forEach(z => {
    I.rod(M.darkMetal, V3(12.5, 3.85, z), V3(12.5, 3.4, z), 0.012);
    I.cyl(M.darkMetal, 12.5, 3.3, z, 0.3, 0.2, { rt: 0.08 });
    I.cyl(M.lamp, 12.5, 3.19, z, 0.24, 0.03);
    const l = new THREE.PointLight(0xeaf2ff, 1, 11, 2); l.position.set(12.5, 2.9, z);
    addLight(l, 'interior', 14);
  });
  // entry sconces
  [-1.63, 1.63].forEach(x => {
    S.rbox(M.frame, x, 2.6, 6.04, 0.16, 0.5, 0.06);
    S.cyl(M.extLamp, x, 2.62, 6.13, 0.07, 0.28);
    S.cyl(M.frame, x, 2.8, 6.13, 0.11, 0.08, { rt: 0.02 });
    S.cyl(M.frame, x, 2.45, 6.13, 0.08, 0.05);
    const l = new THREE.PointLight(0xffc27a, 0, 6, 2); l.position.set(x, 2.6, 6.45);
    addLight(l, 'exterior', 6);
  });
  // floodlights
  [[-8.4, 6], [15.6, 4]].forEach(([x, z]) => {
    S.rbox(M.darkMetal, x, 3.85, z + 0.15, 0.42, 0.22, 0.24, 0.04);
    S.box(M.extLamp, x - 0.17, 3.77, z + 0.27, x + 0.17, 3.93, z + 0.285);
    const l = new THREE.SpotLight(0xfff0d0, 0, 22, 0.9, 0.6, 2);
    l.position.set(x, 3.8, z + 0.4); l.target.position.set(x, 0, z + 5);
    lightsG.add(l.target); addLight(l, 'exterior', 60);
  });

  // ================= SITE =================
  const fence = (ax, az, bx, bz) => {
    const len = Math.hypot(bx - ax, bz - az), n = Math.ceil(len / 2.4), ry = Math.atan2(-(bz - az), bx - ax);
    const g = new THREE.PlaneGeometry(len, 2.0), uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * len / 0.6, uv.getY(i) * 2 / 0.6);
    g.rotateY(ry); g.translate((ax + bx) / 2, 1.05, (az + bz) / 2); T.geo(M.chain, g);
    for (let i = 0; i <= n; i++) {
      const x = ax + (bx - ax) * i / n, z = az + (bz - az) * i / n;
      T.cyl(M.steel, x, 1.1, z, 0.04, 2.2);
      T.rod(M.steel, V3(x, 2.15, z), V3(x, 2.4, z + 0.18), 0.02);
    }
    [0.1, 2.08].forEach(h => T.rod(M.steel, V3(ax, h, az), V3(bx, h, bz), 0.025));
    [2.28, 2.4].forEach((h, i) => T.rod(M.darkMetal, V3(ax, h, az + 0.09 * (i + 1)), V3(bx, h, bz + 0.09 * (i + 1)), 0.006));
    collide(Math.min(ax, bx) - 0.05, 0, Math.min(az, bz) - 0.05, Math.max(ax, bx) + 0.05, 2.3, Math.max(az, bz) + 0.05);
  };

  function foliage(x, y, z, rx, ry, count, size, seed) {
    let s = seed;
    const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < count; i++) {
      const a = rnd() * 6.283, b = Math.acos(2 * rnd() - 1), r = Math.cbrt(rnd());
      const g = new THREE.PlaneGeometry(size, size);
      g.rotateX((rnd() - 0.5) * 2); g.rotateY(rnd() * 6.283);
      g.translate(x + Math.sin(b) * Math.cos(a) * r * rx, y + Math.cos(b) * r * ry, z + Math.sin(b) * Math.sin(a) * r * rx);
      T.geo(M.leaf, g);
    }
  }

  if (site) {
    T.box(M.grass, -20, -0.1, -16, 23, 0.012, 6);
    T.box(M.sidewalk, -20, -0.05, 6, 23, 0.035, 9.4);
    T.box(M.concrete, -20, -0.05, 9.4, 23, 0.1, 9.65);
    T.box(M.asphalt, -20, -0.1, 9.65, 23, 0.02, 19);
    T.box(M.concrete, 9, -0.05, 4, 16, 0.045, 9.4);                 // driveway apron
    for (const z of [15.4, 15.65]) T.box(M.yellow, -20, 0.02, z, 23, 0.024, z + 0.11);
    for (let x = -12; x <= 14; x += 3.2) T.box(M.white, x, 0.02, 9.8, x + 0.1, 0.024, 12.0);
    T.box(M.white, -20, 0.02, 18.4, 23, 0.024, 18.52);
    floorQ(-20, 23, -16, 19, 0.02);

    fence(-18, 3, -9.15, 3); fence(-18, -12, -18, 3); fence(-18, -12, 21, -12);
    fence(16.15, 0.5, 21, 0.5); fence(21, -12, 21, 0.5);

    [-8, -6.8, -5.6, -4.4, 4.4, 5.6, 6.8, 8].forEach((x, i) => {
      T.box(M.bark, x - 0.55, 0, 6.15, x + 0.55, 0.09, 6.95);
      foliage(x, 0.38, 6.55, 0.42, 0.28, 45, 0.3, 100 + i);
    });
    [[-15, -9], [-11, -10.5], [-4, -10], [5, -10.5], [14, -9.5], [19, -6], [-15.5, -2], [19, -10]].forEach(([x, z], i) => {
      const h = 3.2 + (i % 3) * 0.7;
      T.cyl(M.bark, x, h / 2, z, 0.24, h, { rt: 0.13 });
      for (let k = 0; k < 4; k++)
        T.rod(M.bark, V3(x, h * 0.75, z), V3(x + Math.cos(k * 1.7) * 1.2, h + 0.8, z + Math.sin(k * 1.7) * 1.2), 0.06);
      foliage(x, h + 1.4, z, 2.1, 1.9, 190, 0.95, 500 + i);
      collide(x - 0.25, 0, z - 0.25, x + 0.25, h, z + 0.25);
    });

    // dumpster behind garage
    T.rbox(M.green, 18.5, 0.85, -3.5, 2.2, 1.3, 1.4, 0.06);
    T.rbox(M.plastic, 18.5, 1.56, -3.5, 2.25, 0.1, 1.45, 0.03);
    for (let x = 17.8; x <= 19.3; x += 0.5) T.box(M.green, x, 0.3, -2.8, x + 0.08, 1.45, -2.76);
    [17.6, 19.4].forEach(x => [-4, -3].forEach(z => T.cyl(M.rubber, x, 0.11, z, 0.11, 0.1, { rz: H })));
    collide(17.4, 0, -4.25, 19.6, 1.65, -2.75);
    // bench, hydrant, sign, street lamp
    [0.45, 0.53].forEach(y => T.rbox(M.wood, -7, y, 7.9 + (y > 0.5 ? 0.18 : 0), 1.7, 0.05, 0.16));
    T.rbox(M.wood, -7, 0.82, 7.72, 1.7, 0.3, 0.05);
    [-7.75, -6.25].forEach(x => T.box(M.darkMetal, x, 0.03, 7.7, x + 0.07, 0.62, 8.15));
    collide(-7.85, 0, 7.65, -6.15, 0.95, 8.2);
    T.cyl(M.red, 7.5, 0.35, 8.8, 0.14, 0.62); T.cyl(M.red, 7.5, 0.72, 8.8, 0.16, 0.14, { rt: 0.05 });
    T.cyl(M.red, 7.5, 0.45, 8.8, 0.07, 0.42, { rz: H });
    collide(7.3, 0, 8.6, 7.7, 0.8, 9);
    T.cyl(M.steel, -10.5, 1.2, 8.9, 0.035, 2.4);
    const park = art(256, 320, (x) => {
      x.fillStyle = '#fff'; x.fillRect(0, 0, 256, 320); x.strokeStyle = '#146'; x.lineWidth = 12; x.strokeRect(8, 8, 240, 304);
      x.fillStyle = '#146'; x.font = 'bold 44px sans-serif'; x.textAlign = 'center';
      ['OFFICIAL', 'VEHICLES', 'ONLY'].forEach((t, i) => x.fillText(t, 128, 90 + i * 70));
    });
    T.plane(park, -10.5, 2.2, 8.95, 0.5, 0.65);
    T.cyl(M.darkMetal, 17.5, 3, 8.8, 0.09, 6); T.rod(M.darkMetal, V3(17.5, 5.9, 8.8), V3(17.5, 6.1, 10.4), 0.05);
    T.rbox(M.darkMetal, 17.5, 6.1, 10.55, 0.35, 0.16, 0.6, 0.05);
    T.box(M.extLamp, 17.37, 6.0, 10.35, 17.63, 6.02, 10.75);
    collide(17.4, 0, 8.7, 17.6, 6, 8.9);
    const sl = new THREE.PointLight(0xffc98a, 0, 16, 2); sl.position.set(17.5, 5.7, 10.55);
    addLight(sl, 'exterior', 45);
    barrel(siteG, 17.3, 0.012, -1.2); crate(siteG, -10.2, 0.012, -4.5, 0.4);
    cone(-9.6, 0.035, 8.6); cone(9.4, 0.035, 8.7);
  }

  // ================= PATROL SUVs =================
  const beacons = [];
  const door = art(512, 256, (x) => {
    x.textAlign = 'center'; x.fillStyle = '#111';
    x.font = 'bold 76px Arial'; x.fillText('SHERIFF', 256, 120);
    x.font = 'bold 34px Arial'; x.fillText('COUNTY', 256, 170);
    x.fillStyle = '#b8933f'; x.fillRect(60, 190, 392, 14);
  });
  function extrude(shape, width, bevel = 0.07) {
    const g = new THREE.ExtrudeGeometry(shape, { depth: width - bevel * 2, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 3, curveSegments: 14 });
    g.translate(0, 0, -(width - bevel * 2) / 2);
    return g;
  }
  const poly = pts => new THREE.Shape(pts.map(p => new THREE.Vector2(...p)));
  function suv(x, z, ry) {
    const g = new THREE.Group(); g.position.set(x, 0.02, z); g.rotation.y = ry;
    const b = new Batch();
    const body = new THREE.Shape();
    body.moveTo(-2.4, 0.5); body.lineTo(-1.98, 0.4);
    body.absarc(-1.5, 0.4, 0.48, Math.PI, 0, true); body.lineTo(1.04, 0.4);
    body.absarc(1.52, 0.4, 0.48, Math.PI, 0, true); body.lineTo(2.4, 0.46);
    body.lineTo(2.45, 0.92); body.quadraticCurveTo(2.35, 1.1, 1.9, 1.14);
    body.lineTo(0.95, 1.27); body.lineTo(-2.35, 1.3); body.lineTo(-2.45, 1.05);
    b.geo(M.black, extrude(body, 2.0, 0.09));
    b.geo(M.glass, extrude(poly([[1.0, 1.3], [0.35, 1.92], [-2.15, 1.95], [-2.36, 1.3]]), 1.78));
    b.geo(M.white, extrude(poly([[0.48, 1.87], [0.3, 2.0], [-2.1, 2.03], [-2.22, 1.9]]), 1.84));
    for (const s of [-1, 1]) {
      const zz = s * 0.9;
      [[1.03, 0.38], [-0.3, -0.3], [-1.35, -1.35], [-2.33, -2.18]].forEach(([a, c]) =>
        b.rod(a === 1.03 ? M.black : M.black, V3(a, 1.28, zz), V3(c, 1.93, zz), 0.04));
      b.rbox(M.white, -0.3, 0.86, s * 1.005, 1.9, 0.72, 0.03, 0.012);
      b.box(M.frame, -0.31, 0.52, s * 1.02 - 0.003, -0.29, 1.2, s * 1.02 + 0.003);
      [-1.0, 0.15].forEach(px => b.rbox(M.black, px, 1.12, s * 1.035, 0.2, 0.04, 0.03));
      b.plane(door, -0.3, 0.84, s * 1.024, 1.5, 0.75, s > 0 ? 0 : Math.PI);
      b.rbox(M.black, 0.98, 1.38, s * 1.12, 0.14, 0.18, 0.26, 0.05);
      b.box(M.darkMetal, -1.0, 0.36, s * 1.04 - 0.1, 1.0, 0.43, s * 1.04 + 0.1);
      b.rod(M.darkMetal, V3(-1.9, 2.1, s * 0.75), V3(0.1, 2.1, s * 0.75), 0.025);
      for (const wx of [-1.5, 1.52]) {
        b.cyl(M.rubber, wx, 0.4, s * 0.9, 0.4, 0.3, { rx: H, seg: 32 });
        b.cyl(M.darkMetal, wx, 0.4, s * 1.055, 0.26, 0.03, { rx: H, seg: 24 });
        b.cyl(M.steel, wx, 0.4, s * 1.075, 0.08, 0.04, { rx: H });
        for (let k = 0; k < 6; k++) {
          const a = k * Math.PI / 3;
          b.rod(M.steel, V3(wx, 0.4, s * 1.075), V3(wx + Math.cos(a) * 0.24, 0.4 + Math.sin(a) * 0.24, s * 1.072), 0.025);
        }
      }
      b.rbox(M.lamp, 2.47, 0.9, s * 0.68, 0.05, 0.14, 0.4, 0.02);
      b.rbox(M.red, -2.48, 1.02, s * 0.8, 0.05, 0.38, 0.18, 0.02);
      b.rod(M.black, V3(2.62, 0.4, s * 0.5), V3(2.62, 1.05, s * 0.5), 0.04);   // push bar
    }
    [0.55, 0.78, 1.02].forEach(y => b.rod(M.black, V3(2.62, y, -0.55), V3(2.62, y, 0.55), 0.035));
    b.rbox(M.frame, 2.47, 0.78, 0, 0.06, 0.3, 0.8, 0.02);
    [0.7, 0.78, 0.86].forEach(y => b.box(M.steel, 2.49, y, -0.36, 2.51, y + 0.018, 0.36));
    b.rbox(M.plastic, 2.42, 0.52, 0, 0.18, 0.2, 1.95, 0.06);
    b.rbox(M.plastic, -2.42, 0.58, 0, 0.18, 0.26, 1.95, 0.06);
    b.rbox(M.white, -2.52, 0.88, 0, 0.02, 0.16, 0.34, 0.005);
    b.rbox(M.black, -0.6, 2.08, 0, 0.34, 0.06, 1.5, 0.02);                    // light bar
    b.rbox(M.beaconR, -0.6, 2.16, -0.48, 0.28, 0.12, 0.54, 0.04);
    b.rbox(M.beaconB, -0.6, 2.16, 0.48, 0.28, 0.12, 0.54, 0.04);
    b.rbox(M.steel, -0.6, 2.15, 0, 0.26, 0.1, 0.4, 0.03);
    b.cyl(M.black, -1.8, 2.35, -0.5, 0.008, 0.6);
    b.flush(g); siteG.add(g);
    const hx = Math.abs(Math.cos(ry)) * 2.6 + Math.abs(Math.sin(ry)) * 1.05;
    const hz = Math.abs(Math.sin(ry)) * 2.6 + Math.abs(Math.cos(ry)) * 1.05;
    collide(x - hx, 0, z - hz, x + hx, 2.1, z + hz);
    for (const [s, c] of [[-0.48, 0xff2020], [0.48, 0x2050ff]]) {
      const l = new THREE.PointLight(c, 0, 9, 2);
      l.position.set(x - 0.6 * Math.cos(ry) + s * Math.sin(ry), 2.4, z + 0.6 * Math.sin(ry) + s * Math.cos(ry));
      addLight(l, 'beacon', 14); beacons.push(l);
    }
  }
  if (vehicles) { suv(-4.6, 11.6, Math.PI + 0.22); suv(4.4, 12.0, Math.PI + 0.3); }

  // ================= FINALISE =================
  S.flush(shellG); I.flush(interiorG); T.flush(siteG);
  root.position.copy(position); root.rotation.y = rotationY;
  scene.add(root);

  function updateColliders() {
    root.updateMatrixWorld(true);
    localCol.forEach((b, i) => colliders[i].copy(b).applyMatrix4(root.matrixWorld));
  }
  updateColliders();

  const ray = new THREE.Raycaster(), center = new THREE.Vector2();
  /** Call on 'E'. Toggles the door the camera looks at (occlusion aware). */
  function interact(camera, reach = 3) {
    ray.setFromCamera(center, camera); ray.far = reach;
    const hit = ray.intersectObject(root, true).find(h => !h.object.userData.walkable);
    for (let o = hit?.object; o && o !== root; o = o.parent) {
      if (o.userData.interactive === 'door') { o.userData.toggle(); return o.userData.door; }
    }
    return null;
  }

  let night = 0, clock = 0, beaconsOn = false;
  /** hours 0..24 */
  function setTimeOfDay(hours) {
    const day = THREE.MathUtils.smoothstep(hours, 5.5, 7.5) * (1 - THREE.MathUtils.smoothstep(hours, 17.5, 19.5));
    night = 1 - day;
    for (const l of lights) {
      if (l.userData.kind === 'interior') l.intensity = l.userData.base * (0.55 + 0.45 * night);
      if (l.userData.kind === 'exterior') l.intensity = l.userData.base * night;
    }
    M.extLamp.emissiveIntensity = 0.05 + 3 * night;
    M.lamp.emissiveIntensity = 0.7 + 0.8 * night;
  }

  const camLocal = new THREE.Vector3();
  function update(dt, camera) {
    clock += dt;
    for (const d of doors) {
      const target = d.open ? 1 : 0;
      if (d.t !== target) {
        const step = dt * (d.speed ?? 1.6);
        d.t = d.open ? Math.min(1, d.t + step) : Math.max(0, d.t - step);
        d.apply();
        // no collision while moving; exact box once at rest (roll-up stays clear when open)
        const b = localCol[d.ci];
        if (d.t !== target || (d.name === 'sallyPort' && d.open)) b.makeEmpty(); else b.copy(d.box());
        colliders[d.ci].copy(b).applyMatrix4(root.matrixWorld);
      }
    }
    const phase = Math.floor(clock * 6) % 2;
    M.beaconR.emissiveIntensity = beaconsOn ? (phase ? 5 : 0.2) : 0.15;
    M.beaconB.emissiveIntensity = beaconsOn ? (phase ? 0.2 : 5) : 0.15;
    beacons.forEach((l, i) => { l.intensity = beaconsOn && (i % 2) !== phase ? l.userData.base : 0; });
    if (camera) {
      root.worldToLocal(camLocal.copy(camera.position));
      interiorG.visible = camLocal.length() < interiorDistance;
    }
  }
  setTimeOfDay(12);

  return {
    group: root, lightsGroup: lightsG, colliders, walkables, doors, pickables,
    materials: M, interact, update, updateColliders, setTimeOfDay,
    setBeacons: v => { beaconsOn = v; },
  };
}