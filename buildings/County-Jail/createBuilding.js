import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { createPrisonMaterials, createSignMaterial, createScreenMaterial } from './textures.js';

/**
 * County Jail / State Prison.
 * Origin (0,0,0) = ground plane, centre of compound. Front/road faces +Z. Units = metres.
 */
export function createBuilding(scene, materials = {}, options = {}) {
  const M = createPrisonMaterials(materials);
  const signMat = createSignMaterial(options.signLines ?? ['COUNTY', 'CORRECTIONAL FACILITY']);
  const screenMat = createScreenMaterial();

  const group = new THREE.Group(); group.name = 'CountyPrison';
  const walkGroup = new THREE.Group(); walkGroup.name = 'walkables'; group.add(walkGroup);
  const localColliders = [], colliders = [], walkables = [], doors = [], pickables = [], anchors = [], beacons = [];
  const batches = new Map();
  const V = (x, y, z) => new THREE.Vector3(x, y, z);

  /* ================= GEOMETRY CORE ================= */
  function worldUV(geo, tile) {            // uniform texel density on every surface
    const p = geo.attributes.position, n = geo.attributes.normal, uv = geo.attributes.uv;
    for (let i = 0; i < p.count; i++) {
      const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
      if (ay >= ax && ay >= az) uv.setXY(i, p.getX(i) / tile, -p.getZ(i) / tile);
      else if (ax >= az) uv.setXY(i, p.getZ(i) / tile, p.getY(i) / tile);
      else uv.setXY(i, p.getX(i) / tile, p.getY(i) / tile);
    }
  }
  function add(mat, geo) {                 // queue static geometry for per-material merge
    const g = geo.index ? geo.toNonIndexed() : geo;
    g.clearGroups();
    worldUV(g, M[mat].userData.tile ?? 1);
    if (!batches.has(mat)) batches.set(mat, []);
    batches.get(mat).push(g);
  }
  const collider = (x0, x1, y0, y1, z0, z1) => localColliders.push(new THREE.Box3(V(x0, y0, z0), V(x1, y1, z1)));

  function box(mat, x0, x1, y0, y1, z0, z1, { solid = false, bevel = 0 } = {}) {
    const w = x1 - x0, h = y1 - y0, d = z1 - z0;
    if (w < 0.001 || h < 0.001 || d < 0.001) return;
    const g = bevel ? new RoundedBoxGeometry(w, h, d, 2, Math.min(bevel, w / 2.1, h / 2.1, d / 2.1))
                    : new THREE.BoxGeometry(w, h, d);
    g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    add(mat, g);
    if (solid) collider(x0, x1, y0, y1, z0, z1);
  }
  function cyl(mat, a, b, r, seg = 10, r2 = r) {       // cylinder between two points
    const dir = b.clone().sub(a), len = dir.length();
    const g = new THREE.CylinderGeometry(r2, r, len, seg);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), dir.normalize()));
    g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
    add(mat, g);
  }
  /* Box in wall-space: s = along wall, p = offset across wall from centreline c */
  function wbox(mat, axis, c, s0, s1, y0, y1, p0, p1, o) {
    const a = Math.min(p0, p1), b = Math.max(p0, p1);
    if (axis === 'x') box(mat, s0, s1, y0, y1, c + a, c + b, o);
    else box(mat, c + a, c + b, y0, y1, s0, s1, o);
  }
  const wpt = (axis, c, s, y, p) => axis === 'x' ? V(s, y, c + p) : V(c + p, y, s);

  function walkRect(x0, x1, z0, z1, y) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0, z1 - z0).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
    m.position.set((x0 + x1) / 2, y, (z0 + z1) / 2);
    m.visible = false; walkGroup.add(m); walkables.push(m);
  }
  function walkRamp(p0a, p0b, p1a, p1b) {   // quad: low edge (p0a,p0b) → high edge (p1a,p1b)
    const g = new THREE.BufferGeometry().setFromPoints([p0a, p0b, p1b, p0a, p1b, p1a]);
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
    m.visible = false; walkGroup.add(m); walkables.push(m);
  }

  /* ================= WALLS & WINDOWS ================= */
  function wall(axis, c, a0, a1, y0, y1, t, mat, openings = [], { inner = null, out = 1 } = {}) {
    const seg = (s0, s1, ya, yb) => {
      if (s1 - s0 < 0.001 || yb - ya < 0.001) return;
      if (inner) {
        wbox(mat, axis, c, s0, s1, ya, yb, 0, out * t / 2);
        wbox(inner, axis, c, s0, s1, ya, yb, -out * t / 2, 0);
      } else wbox(mat, axis, c, s0, s1, ya, yb, -t / 2, t / 2);
      if (axis === 'x') collider(s0, s1, ya, yb, c - t / 2, c + t / 2);
      else collider(c - t / 2, c + t / 2, ya, yb, s0, s1);
    };
    let cur = a0;
    for (const o of [...openings].sort((p, q) => p.at - q.at)) {
      const s0 = o.at - o.w / 2, s1 = o.at + o.w / 2;
      seg(cur, s0, y0, y1); seg(s0, s1, y0, o.y0); seg(s0, s1, o.y1, y1);
      if (o.kind) windowUnit(axis, c, s0, s1, o.y0, o.y1, t, out, o.kind);
      cur = s1;
    }
    seg(cur, a1, y0, y1);
  }

  function windowUnit(axis, c, s0, s1, y0, y1, t, out, kind) {
    const face = out * t / 2, glassP = face - out * Math.min(0.22, t * 0.6), f = 0.055;
    const fr = (a, b, ya, yb) => wbox('darkMetal', axis, c, a, b, ya, yb, glassP - 0.035, glassP + 0.035);
    fr(s0, s1, y0, y0 + f); fr(s0, s1, y1 - f, y1); fr(s0, s0 + f, y0, y1); fr(s1 - f, s1, y0, y1);
    fr((s0 + s1) / 2 - 0.018, (s0 + s1) / 2 + 0.018, y0, y1);
    fr(s0, s1, y0 + (y1 - y0) * 0.6, y0 + (y1 - y0) * 0.6 + 0.03);
    wbox('glass', axis, c, s0 + f, s1 - f, y0 + f, y1 - f, glassP - 0.006, glassP + 0.006);
    // projecting sill (with drip edge) and lintel
    wbox('trim', axis, c, s0 - 0.09, s1 + 0.09, y0 - 0.11, y0, face - out * 0.05, face + out * 0.11, { bevel: 0.015 });
    wbox('trim', axis, c, s0 - 0.07, s1 + 0.07, y1, y1 + 0.13, face - out * 0.02, face + out * 0.05, { bevel: 0.012 });
    if (kind === 'barred') {
      const n = Math.max(2, Math.round((s1 - s0) / 0.16));
      for (let i = 1; i < n; i++) {
        const s = s0 + (s1 - s0) * i / n;
        cyl('darkMetal', wpt(axis, c, s, y0, face - out * 0.07), wpt(axis, c, s, y1, face - out * 0.07), 0.013, 6);
      }
      for (const k of [0.3, 0.7]) {
        const y = y0 + (y1 - y0) * k;
        cyl('darkMetal', wpt(axis, c, s0, y, face - out * 0.07), wpt(axis, c, s1, y, face - out * 0.07), 0.016, 6);
      }
    }
    if (axis === 'x') collider(s0, s1, y0, y1, c - t / 2, c + t / 2);
    else collider(c - t / 2, c + t / 2, y0, y1, s0, s1);
  }

  function barRun(axis, c, s0, s1, y0, y1) {             // fixed cell bars
    if (s1 - s0 < 0.05) return;
    const n = Math.ceil((s1 - s0) / 0.125);
    for (let i = 0; i <= n; i++) {
      const s = s0 + (s1 - s0) * i / n;
      cyl('steel', wpt(axis, c, s, y0, 0), wpt(axis, c, s, y1, 0), 0.016, 8);
    }
    for (const y of [y0 + 0.08, y0 + 1.15, y1 - 0.08])
      wbox('steel', axis, c, s0, s1, y - 0.03, y + 0.03, -0.028, 0.028);
    if (axis === 'x') collider(s0, s1, y0, y1, c - 0.05, c + 0.05);
    else collider(c - 0.05, c + 0.05, y0, y1, s0, s1);
  }

  /* ================= INTERACTIVE DOORS ================= */
  function door({ axis = 'x', c, at, y, w, h, type = 'swing', style = 'steel', dir = 1, offset = 0, name = 'door' }) {
    const pivot = new THREE.Group(); pivot.name = name;
    const part = (mat, sx, sy, sz, x, yy, z = 0, geo) => {
      const g = geo ?? new RoundedBoxGeometry(sx, sy, sz, 1, Math.min(sx, sy, sz) * 0.2);
      if (mat !== 'glass') worldUV(g, M[mat].userData.tile ?? 1);
      const m = new THREE.Mesh(g, M[mat]); m.position.set(x, yy, z);
      m.castShadow = m.receiveShadow = mat !== 'glass'; pivot.add(m); return m;
    };
    if (style === 'steel') {
      // leaf with real vision slot
      part('doorPaint', w, h * 0.6, 0.07, w / 2, h * 0.3);
      part('doorPaint', w, h * 0.17, 0.07, w / 2, h * 0.915);
      const side = (w - 0.3) / 2;
      part('doorPaint', side, h * 0.23, 0.07, side / 2, h * 0.715);
      part('doorPaint', side, h * 0.23, 0.07, w - side / 2, h * 0.715);
      part('glass', 0.3, h * 0.23, 0.015, w / 2, h * 0.715);
      for (const s of [-1, 1]) {
        part('steel', w * 0.9, 0.22, 0.012, w / 2, 0.16, s * 0.04);          // kick plate
        part('galv', 0.04, 0.3, 0.03, w - 0.11, 1.05, s * 0.08);             // pull
        part('galv', 0.04, 0.04, 0.05, w - 0.11, 1.18, s * 0.055);
        part('galv', 0.04, 0.04, 0.05, w - 0.11, 0.92, s * 0.055);
      }
      for (const hy of [0.3, h / 2, h - 0.3]) part('darkMetal', 0.05, 0.16, 0.1, 0.02, hy);
    } else if (style === 'bars') {
      const n = Math.ceil(w / 0.125);
      for (let i = 0; i <= n; i++) part('steel', 0.032, h, 0.032, i * w / n, h / 2);
      for (const yy of [0.05, 1.15, h - 0.05]) part('steel', w, 0.07, 0.055, w / 2, yy);
      part('darkMetal', 0.18, 0.26, 0.09, w - 0.1, 1.15);
    } else {                                               // chain-link / gate
      const g = new THREE.PlaneGeometry(w, h);
      const uv = g.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * w / 0.45, uv.getY(i) * h / 0.45);
      pivot.add(Object.assign(new THREE.Mesh(g, M.chain), { castShadow: true }));
      pivot.children[0].position.set(w / 2, h / 2, 0);
      for (const yy of [0.04, h / 2, h - 0.04]) part('galv', w, 0.07, 0.07, w / 2, yy);
      for (const x of [0.035, w / 2, w - 0.035]) part('galv', 0.07, h, 0.07, x, h / 2);
    }
    const s0 = at - w / 2;
    pivot.position.copy(wpt(axis, c, s0, y, offset));
    const baseRot = axis === 'x' ? 0 : -Math.PI / 2;
    pivot.rotation.y = baseRot;
    group.add(pivot);

    const home = pivot.position.clone();
    const axisDir = axis === 'x' ? V(1, 0, 0) : V(0, 0, 1);
    const d = { object: pivot, open: false, t: 0, box: new THREE.Box3() };
    d.apply = () => {
      const e = d.t * d.t * (3 - 2 * d.t);
      if (type === 'swing') pivot.rotation.y = baseRot + dir * e * Math.PI * 0.52;
      else pivot.position.copy(home).addScaledVector(axisDir, dir * e * w * 0.96);
      pivot.updateWorldMatrix(true, true);
      d.box.setFromObject(pivot);
    };
    pivot.userData = { interactive: 'door', isOpen: false,
      toggle: () => { d.open = !d.open; pivot.userData.isOpen = d.open; } };
    doors.push(d);
    return pivot;
  }

  /* ================= LIGHT FIXTURES ================= */
  function lamp(kind, x, y, z, { w = 1.2, d = 0.3, intensity = 14, distance = 9, color } = {}) {
    const mat = kind === 'interior' ? 'lampInt' : 'lampExt';
    box('darkMetal', x - w / 2 - 0.04, x + w / 2 + 0.04, y, y + 0.08, z - d / 2 - 0.04, z + d / 2 + 0.04);
    box(mat, x - w / 2, x + w / 2, y - 0.04, y, z - d / 2, z + d / 2, { bevel: 0.015 });
    const o = new THREE.Object3D(); o.position.set(x, y - 0.3, z); group.add(o);
    anchors.push({ o, kind, intensity, distance, color: new THREE.Color(color ?? (kind === 'interior' ? 0xe4edff : 0xffc47a)) });
  }

  /* ================= PICKABLE PROPS ================= */
  function prop(name, x, y, z, build, ry = 0) {
    const g = new THREE.Group(); g.name = name;
    const P = (mat, geo, px = 0, py = 0, pz = 0) => {
      const m = new THREE.Mesh(geo, M[mat]); m.position.set(px, py, pz);
      m.castShadow = m.receiveShadow = true; g.add(m); return m;
    };
    build(P);
    g.position.set(x, y, z); g.rotation.y = ry;
    g.userData = { pickable: true };
    group.add(g); pickables.push(g); return g;
  }
  const RB = (w, h, d, r = 0.02) => new RoundedBoxGeometry(w, h, d, 2, r);
  const CG = (r0, r1, h, s = 18) => new THREE.CylinderGeometry(r0, r1, h, s);

  const chair = (x, y, z, ry) => prop('chair', x, y, z, P => {
    P('darkMetal', RB(0.46, 0.06, 0.46), 0, 0.46, 0);
    P('darkMetal', RB(0.46, 0.42, 0.05), 0, 0.78, -0.21);
    for (const sx of [-0.19, 0.19]) for (const sz of [-0.19, 0.19]) P('galv', CG(0.018, 0.018, 0.45, 8), sx, 0.22, sz);
    for (const sx of [-0.19, 0.19]) P('galv', CG(0.016, 0.016, 0.3, 8), sx, 0.6, -0.21);
  }, ry);
  const crate = (x, y, z, ry = 0) => prop('crate', x, y, z, P => {
    P('wood', RB(0.64, 0.64, 0.64, 0.01), 0, 0.34, 0);
    for (const sx of [-0.31, 0.31]) for (const sz of [-0.31, 0.31]) P('wood', RB(0.08, 0.68, 0.08, 0.01), sx, 0.34, sz);
    for (const sy of [0.04, 0.64]) for (const s of [-0.325, 0.325]) {
      P('wood', RB(0.68, 0.08, 0.04, 0.008), 0, sy, s); P('wood', RB(0.04, 0.08, 0.68, 0.008), s, sy, 0);
    }
  }, ry);
  const cone = (x, y, z) => prop('cone', x, y, z, P => {
    P('darkMetal', RB(0.42, 0.05, 0.42), 0, 0.025, 0);
    P('orange', CG(0.035, 0.16, 0.68), 0, 0.39, 0);
    P('white', CG(0.075, 0.102, 0.14), 0, 0.42, 0);
  });
  const extinguisher = (x, y, z) => prop('extinguisher', x, y, z, P => {
    P('red', CG(0.1, 0.1, 0.46), 0, 0.23, 0);
    P('red', new THREE.SphereGeometry(0.1, 18, 8, 0, Math.PI * 2, 0, Math.PI / 2), 0, 0.46, 0);
    P('darkMetal', CG(0.03, 0.03, 0.09, 10), 0, 0.59, 0);
    P('darkMetal', RB(0.15, 0.025, 0.04, 0.008), 0.05, 0.65, 0);
    P('darkMetal', new THREE.TorusGeometry(0.1, 0.012, 6, 16, Math.PI), 0, 0.52, 0.04);
  });
  const barrel = (x, y, z, mat = 'green') => prop('barrel', x, y, z, P => {
    P(mat, CG(0.3, 0.3, 0.9, 24), 0, 0.45, 0);
    for (const h of [0.02, 0.3, 0.6, 0.88]) P('darkMetal', new THREE.TorusGeometry(0.303, 0.014, 6, 32).rotateX(Math.PI / 2), 0, h, 0);
  });
  const toolbox = (x, y, z) => prop('toolbox', x, y, z, P => {
    P('red', RB(0.55, 0.22, 0.25), 0, 0.11, 0);
    P('darkMetal', RB(0.56, 0.03, 0.26, 0.008), 0, 0.225, 0);
    P('galv', new THREE.TorusGeometry(0.13, 0.015, 8, 20, Math.PI), 0, 0.24, 0);
  });
  const bucket = (x, y, z) => prop('bucket', x, y, z, P => {
    P('yellow', CG(0.18, 0.14, 0.34), 0, 0.17, 0);
    P('galv', new THREE.TorusGeometry(0.17, 0.008, 6, 24, Math.PI), 0, 0.33, 0);
  });
  const tray = (x, y, z) => prop('tray', x, y, z, P => {
    P('orange', RB(0.45, 0.03, 0.32, 0.012), 0, 0.015, 0);
    P('white', CG(0.09, 0.075, 0.03), -0.08, 0.045, 0); P('galv', CG(0.035, 0.03, 0.09), 0.13, 0.075, 0.06);
  });

  /* ================= FURNITURE ================= */
  function bunk(x, y, z) {                       // long axis = z
    for (const sx of [-0.42, 0.42]) for (const sz of [-1, 1]) cyl('darkMetal', V(x + sx, y, z + sz), V(x + sx, y + 1.75, z + sz), 0.028);
    for (const h of [0.45, 1.5]) {
      box('steel', x - 0.46, x + 0.46, y + h, y + h + 0.05, z - 1.02, z + 1.02);
      box('fabric', x - 0.42, x + 0.42, y + h + 0.05, y + h + 0.18, z - 0.98, z + 0.98, { bevel: 0.05 });
      box('white', x - 0.3, x + 0.3, y + h + 0.17, y + h + 0.27, z - 0.92, z - 0.55, { bevel: 0.05 });
    }
    collider(x - 0.47, x + 0.47, y, y + 1.75, z - 1.03, z + 1.03);
  }
  function toilet(x, y, z) {
    box('galv', x - 0.24, x + 0.24, y, y + 0.95, z - 0.14, z + 0.14, { bevel: 0.04, solid: true });
    cyl('galv', V(x, y, z + 0.34), V(x, y + 0.42, z + 0.34), 0.13, 20, 0.2);
    const rim = new THREE.TorusGeometry(0.17, 0.035, 8, 24).rotateX(Math.PI / 2); rim.translate(x, y + 0.43, z + 0.34); add('galv', rim);
    box('galv', x - 0.18, x + 0.18, y + 0.78, y + 0.86, z + 0.1, z + 0.32, { bevel: 0.03 });
  }
  function table(x, y, z, len = 2, mat = 'steel') {     // table with bolted stools
    box(mat, x - len / 2, x + len / 2, y + 0.72, y + 0.78, z - 0.42, z + 0.42, { bevel: 0.02 });
    for (const sx of [-len / 2 + 0.25, len / 2 - 0.25]) {
      cyl('darkMetal', V(x + sx, y, z), V(x + sx, y + 0.72, z), 0.05);
      for (const sz of [-0.75, 0.75]) {
        cyl('darkMetal', V(x + sx, y, z + sz), V(x + sx, y + 0.44, z + sz), 0.035);
        cyl(mat, V(x + sx, y + 0.44, z + sz), V(x + sx, y + 0.49, z + sz), 0.18, 20);
      }
    }
    collider(x - len / 2, x + len / 2, y, y + 0.78, z - 0.42, z + 0.42);
  }
  function monitor(x, y, z, ry) {
    const g = new THREE.Group();
    const body = new THREE.Mesh(RB(0.56, 0.36, 0.05), M.darkMetal); body.position.y = 0.3;
    const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.52, 0.32), screenMat); scr.position.set(0, 0.3, 0.027);
    const neck = new THREE.Mesh(CG(0.02, 0.09, 0.14), M.darkMetal); neck.position.y = 0.07;
    g.add(body, scr, neck); g.position.set(x, y, z); g.rotation.y = ry; group.add(g);
  }
  function desk(x, y, z, w = 2.2) {              // operator sits on +z side, facing -z
    box('wood', x - w / 2, x + w / 2, y + 0.74, y + 0.8, z - 0.4, z + 0.4, { bevel: 0.015 });
    for (const sx of [-w / 2, w / 2 - 0.45]) box('doorPaint', x + sx, x + sx + 0.45, y, y + 0.74, z - 0.36, z + 0.36, { bevel: 0.01 });
    for (let i = -1; i <= 1; i++) monitor(x + i * 0.62, y + 0.8, z - 0.18, -i * 0.25);
    box('darkMetal', x - 0.22, x + 0.22, y + 0.8, y + 0.825, z + 0.1, z + 0.26);
    collider(x - w / 2, x + w / 2, y, y + 0.8, z - 0.4, z + 0.4);
  }
  function lockers(x0, y, z, n) {                // doors face +z
    for (let i = 0; i < n; i++) {
      const x = x0 + i * 0.5;
      box(i % 4 === 3 ? 'steel' : 'doorPaint', x, x + 0.49, y + 0.1, y + 2, z - 0.28, z + 0.28, { bevel: 0.012 });
      for (let k = 0; k < 4; k++) box('darkMetal', x + 0.1, x + 0.39, y + 1.65 + k * 0.06, y + 1.67 + k * 0.06, z + 0.28, z + 0.286);
      box('galv', x + 0.39, x + 0.42, y + 1, y + 1.15, z + 0.28, z + 0.31);
    }
    collider(x0, x0 + n * 0.5, y, y + 2, z - 0.28, z + 0.28);
  }
  function shelving(x, y, z) {
    for (const sx of [-0.9, 0.9]) for (const sz of [-0.25, 0.25]) box('galv', x + sx - 0.025, x + sx + 0.025, y, y + 2.1, z + sz - 0.025, z + sz + 0.025);
    for (const h of [0.2, 0.85, 1.5, 2.05]) {
      box('steel', x - 0.92, x + 0.92, y + h, y + h + 0.03, z - 0.27, z + 0.27);
      if (h < 2) for (let i = 0; i < 4; i++) box(i % 2 ? 'fabric' : 'wood', x - 0.82 + i * 0.43, x - 0.47 + i * 0.43, y + h + 0.03, y + h + 0.28 + (i % 3) * 0.08, z - 0.18, z + 0.18, { bevel: 0.03 });
    }
    collider(x - 0.92, x + 0.92, y, y + 2.1, z - 0.27, z + 0.27);
  }
  function bench(x, y, z, len = 2.4) {
    for (let i = 0; i < 3; i++) box('wood', x - len / 2, x + len / 2, y + 0.43, y + 0.48, z - 0.22 + i * 0.15, z - 0.09 + i * 0.15, { bevel: 0.012 });
    for (const sx of [-len / 2 + 0.2, len / 2 - 0.2]) box('darkMetal', x + sx - 0.04, x + sx + 0.04, y, y + 0.43, z - 0.2, z + 0.2);
    collider(x - len / 2, x + len / 2, y, y + 0.48, z - 0.22, z + 0.22);
  }

  /* ========================================================
     SITE: ground, road, paths
     ======================================================== */
  box('grass', -44, 44, -0.3, 0, -46, 42);
  walkRect(-44, 44, -46, 42, 0);
  box('asphalt', -44, 44, 0, 0.02, 30.5, 38);
  box('trim', -44, 44, 0, 0.14, 30.2, 30.5, { bevel: 0.03 });
  box('trim', -44, 44, 0, 0.14, 38, 38.3, { bevel: 0.03 });
  box('floor', -44, 44, 0, 0.04, 27.4, 29.4);
  for (let x = -43; x < 43; x += 5) box('white', x, x + 2.4, 0.02, 0.026, 34.18, 34.32);
  for (const z of [30.9, 37.6]) box('yellow', -44, 44, 0.02, 0.026, z, z + 0.12);
  box('floor', -5.2, -2.8, 0, 0.035, 18.3, 27.4);             // entry walk
  box('asphalt', 3.5, 9, 0, 0.03, -2, 30.2);                  // vehicle drive
  box('floor', -18, 16, 0, 0.03, -6, 12);                     // yard apron

  /* ========================================================
     MAIN CELL BLOCK  x[-18,18] z[-22,-6], 4 storeys + roof
     ======================================================== */
  const FH = 3.4, FLOORS = 4, L = i => 0.12 + i * FH, ROOF = L(FLOORS);
  const cellX = i => -17.6 + i * FH;
  const HOLE = { x0: 13.1, x1: 17.6, z0: -21.6, z1: -17 };

  for (let f = 0; f <= FLOORS; f++) {
    const y = L(f);
    if (f === 0) { box('floor', -17.6, 17.6, 0, y, -21.6, -6.4); walkRect(-18, 18, -22, -6, y); }
    else {
      const mat = f === FLOORS ? 'roof' : 'floor';
      box(mat, -17.6, HOLE.x0, y - 0.25, y, -21.6, -6.4);
      box(mat, HOLE.x0, 17.6, y - 0.25, y, HOLE.z1, -6.4);
      box('ceiling', -17.6, HOLE.x0, y - 0.27, y - 0.25, -21.6, -6.4);
      box('ceiling', HOLE.x0, 17.6, y - 0.27, y - 0.25, HOLE.z1, -6.4);
      walkRect(-18, HOLE.x0, -22, -6, y);
      walkRect(HOLE.x0, 18, HOLE.z1, -6, y);
    }
  }

  for (let f = 0; f < FLOORS; f++) {
    const y = L(f), yb = f === 0 ? 0 : y, yt = L(f + 1);
    const win = (at, w = 0.62) => ({ at, w, y0: y + 1.35, y1: y + 2.6, kind: 'barred' });
    const front = [], back = [];
    for (let i = 0; i < 9; i++) for (const k of [-0.7, 0.7]) {
      const x = cellX(i) + FH / 2 + k;
      if (!(f === 0 && Math.abs(x) < 2.2)) front.push(win(x));
      back.push(win(x));
    }
    front.push(win(14.4, 0.8), win(16.2, 0.8));
    if (f === 0) front.push({ at: 0, w: 2.4, y0: y, y1: y + 2.6 });
    const left = [win(-8.6), win(-19.3)].filter(() => f > 0);
    if (f === 0) left.push({ at: -14, w: 1.4, y0: y, y1: y + 2.45 });
    else left.push(win(-14));
    const ext = { inner: 'block' };
    wall('x', -6.2, -18, 18, yb, yt, 0.4, 'stucco', front, { ...ext, out: 1 });
    wall('x', -21.8, -18, 18, yb, yt, 0.4, 'stucco', back, { ...ext, out: -1 });
    wall('z', -17.8, -21.6, -6.4, yb, yt, 0.4, 'stucco', left, { ...ext, out: -1 });
    wall('z', 17.8, -21.6, -6.4, yb, yt, 0.4, 'stucco', [win(-8.8), win(-12.6)], { ...ext, out: 1 });
  }

  /* Exterior relief: plinth, floor bands, pilaster strips, parapet, downpipes */
  const band = (mat, y0, y1, p) => {
    box(mat, -18 - p, 18 + p, y0, y1, -6, -6 + p, { bevel: 0.02 });
    box(mat, -18 - p, 18 + p, y0, y1, -22 - p, -22, { bevel: 0.02 });
    box(mat, -18 - p, -18, y0, y1, -22, -6, { bevel: 0.02 });
    box(mat, 18, 18 + p, y0, y1, -22, -6, { bevel: 0.02 });
  };
  box('plinth', -18.1, -1.25, 0, 0.6, -6, -5.9); box('plinth', 1.25, 18.1, 0, 0.6, -6, -5.9);
  box('plinth', -18.1, 18.1, 0, 0.6, -22.1, -22); box('plinth', 18, 18.1, 0, 0.6, -22, -6);
  for (let f = 1; f < FLOORS; f++) band('trim', L(f) - 0.18, L(f) + 0.04, 0.07);
  band('trim', ROOF - 0.3, ROOF + 0.05, 0.22);
  for (const x of [-17.75, -7.4, 6.2, 13, 17.75]) box('stucco', x - 0.22, x + 0.22, 0.6, ROOF - 0.3, -6, -5.86, { bevel: 0.03 });
  wall('x', -6.2, -18, 18, ROOF, ROOF + 1, 0.4, 'stucco');
  wall('x', -21.8, -18, 13, ROOF, ROOF + 1, 0.4, 'stucco');
  wall('z', -17.8, -21.6, -6.4, ROOF, ROOF + 1, 0.4, 'stucco');
  wall('z', 17.8, -15.3, -6.4, ROOF, ROOF + 1, 0.4, 'stucco');
  band('trim', ROOF + 1, ROOF + 1.14, 0.1);
  box('trim', -18, 18, ROOF + 1, ROOF + 1.14, -6.45, -5.95, { bevel: 0.03 });
  for (const [x, z] of [[-17.9, -5.82], [12.4, -5.82], [-12, -22.18], [4, -22.18]]) {
    cyl('galv', V(x, 0.25, z), V(x, ROOF - 0.3, z), 0.07, 12);
    box('galv', x - 0.16, x + 0.16, ROOF - 0.55, ROOF - 0.3, z - 0.1, z + 0.1, { bevel: 0.03 });
    for (let y = 1; y < ROOF - 1; y += 2.2) box('darkMetal', x - 0.11, x + 0.11, y, y + 0.05, z - 0.09, z + 0.09);
  }

  /* Entrance canopy, doors, porch lights */
  box('darkMetal', -2.2, 2.2, 3.05, 3.25, -6, -4.3, { bevel: 0.04 });
  for (const x of [-2, 2]) cyl('steel', V(x, 0, -4.45), V(x, 3.05, -4.45), 0.07);
  for (const x of [-2, 2]) collider(x - 0.08, x + 0.08, 0, 3, -4.53, -4.37);
  lamp('exterior', 0, 3.02, -5.1, { w: 1, intensity: 30, distance: 12 });
  door({ c: -6.2, at: -0.6, y: L(0), w: 1.2, h: 2.58, dir: 1, name: 'entryL' });
  const rightLeaf = door({ c: -6.2, at: 0.6, y: L(0), w: 1.2, h: 2.58, dir: -1, name: 'entryR' });
  {                                               // mirror right leaf so it hinges on the right
    const d = doors[doors.length - 1];
    rightLeaf.children.forEach(m => { m.position.x -= 1.2; });
    rightLeaf.position.x += 1.2;
    const home = rightLeaf.position.clone();
    d.apply = () => {
      const e = d.t * d.t * (3 - 2 * d.t);
      rightLeaf.position.copy(home); rightLeaf.rotation.y = -e * Math.PI * 0.52;
      rightLeaf.updateWorldMatrix(true, true); d.box.setFromObject(rightLeaf);
    };
  }
  door({ axis: 'z', c: -17.8, at: -14, y: L(0), w: 1.4, h: 2.43, dir: -1, name: 'messDoor' });

  /* ----- Stairwell (switchback to roof) ----- */
  {
    const zF = -17, zB = -20.1, A = [13.1, 15.25], B = [15.45, 17.6];
    for (let f = 0; f < FLOORS; f++) {
      const y = L(f), mid = y + FH / 2;
      for (let k = 0; k < 10; k++) {
        const zA = zF - (k + 1) * 0.31, ya = y + (k + 1) * 0.17;
        box('floor', A[0], A[1], ya - 0.24, ya, zA, zA + 0.31);
        box('yellow', A[0], A[1], ya, ya + 0.006, zA + 0.26, zA + 0.31);
        const zb = zB + k * 0.31, yB = mid + (k + 1) * 0.17;
        box('floor', B[0], B[1], yB - 0.24, yB, zb, zb + 0.31);
        box('yellow', B[0], B[1], yB, yB + 0.006, zb, zb + 0.05);
      }
      box('floor', 13.1, 17.6, mid - 0.2, mid, -21.6, zB);
      walkRect(13.1, 17.6, -21.6, zB, mid);
      walkRamp(V(A[0], y, zF), V(A[1], y, zF), V(A[0], mid, zB), V(A[1], mid, zB));
      walkRamp(V(B[0], mid, zB), V(B[1], mid, zB), V(B[0], y + FH, zF), V(B[1], y + FH, zF));
      cyl('yellow', V(15.22, y + 1, zF), V(15.22, mid + 1, zB), 0.03);
      cyl('yellow', V(15.48, mid + 1, zB), V(15.48, y + FH + 1, zF), 0.03);
      lamp('interior', 15.35, mid + 2.5, -21.2, { w: 0.9, d: 0.2, intensity: 8, distance: 7 });
    }
    box('block', 15.27, 15.43, 0, ROOF + 1.1, zB, zF, { solid: true });   // spine wall
    box('doorPaint', B[0], B[1], 0.12, 1.65, zF - 0.06, zF, { solid: true }); // under-stair store
    collider(B[0], B[1], 0, 1.6, -21.6, zF);
    for (let x = 13.15; x <= 15.25; x += 0.35) cyl('yellow', V(x, ROOF, zF), V(x, ROOF + 1.05, zF), 0.025);
    cyl('yellow', V(13.1, ROOF + 1.05, zF), V(15.27, ROOF + 1.05, zF), 0.035);
    collider(13.1, 15.3, ROOF, ROOF + 1.1, zF - 0.06, zF + 0.02);
    // roof bulkhead
    const top = ROOF + 2.8;
    wall('x', -15.4, 12.9, 18, ROOF, top, 0.2, 'stucco', [{ at: 15.3, w: 1.1, y0: ROOF, y1: ROOF + 2.3 }]);
    wall('x', -21.8, 13, 18, ROOF, top, 0.4, 'stucco');
    wall('z', 13, -21.6, -15.5, ROOF, top, 0.2, 'stucco');
    wall('z', 17.8, -21.6, -15.5, ROOF, top, 0.4, 'stucco');
    box('darkMetal', 12.7, 18.2, top, top + 0.22, -22.2, -15.15, { bevel: 0.05 });
    door({ c: -15.4, at: 15.3, y: ROOF, w: 1.1, h: 2.28, dir: -1, name: 'roofDoor' });
    lamp('exterior', 15.3, ROOF + 2.6, -15.15, { w: 0.4, d: 0.15, intensity: 10 });
  }

  /* ----- Cells, control rooms, ground-floor functions ----- */
  for (let f = 0; f < FLOORS; f++) {
    const y = L(f), ceil = y + FH - 0.27;
    // stair side wall + cell partitions
    wall('z', 13, -21.6, -17, y, ceil, 0.2, 'block');
    for (let i = 1; i < 9; i++) {
      if (f > 0 || i <= 4) wall('z', cellX(i), -21.6, -17, y, ceil, 0.16, 'block');
      if (f > 0) wall('z', cellX(i), -10.9, -6.4, y, ceil, 0.16, 'block');
    }
    const cellFront = (i, z, inward) => {
      const x0 = cellX(i) + 0.08, x1 = cellX(i + 1) - 0.08, at = x1 - 0.75;
      barRun('x', z, x0, at - 0.55, y, ceil);
      barRun('x', z, at + 0.55, x1, y, ceil);
      barRun('x', z, at - 0.55, at + 0.55, y + 2.34, ceil);
      door({ c: z, at, y, w: 1.1, h: 2.3, type: 'slide', style: 'bars', dir: -1, offset: inward * 0.09, name: `cell_${f}_${i}` });
    };
    const furnishCell = (i, front) => {
      const x = cellX(i) + 0.62, zBunk = front ? -7.9 : -20.3;
      bunk(x, y, zBunk);
      toilet(cellX(i) + 2.85, y, front ? -6.95 : -21.42);
      if (front) toiletShelf(i, y, -6.4);
      else toiletShelf(i, y, -21.6);
      lamp('interior', cellX(i) + 1.7, ceil - 0.08, front ? -8.6 : -19.3, { w: 0.6, d: 0.2, intensity: 5, distance: 5 });
    };
    function toiletShelf(i, yy, zw) {
      const s = zw < -10 ? 1 : -1;
      box('steel', cellX(i) + 1.45, cellX(i) + 2.2, yy + 1.05, yy + 1.09, Math.min(zw, zw + s * 0.25), Math.max(zw, zw + s * 0.25));
    }
    for (let i = 0; i < 9; i++) {
      if (f > 0) { cellFront(i, -10.9, 1); furnishCell(i, true); cellFront(i, -17, -1); furnishCell(i, false); }
      else if (i < 4) { cellFront(i, -17, -1); bench(cellX(i) + 1.7, y, -21.1, 2.6); toilet(cellX(i) + 3, y, -18.8); lamp('interior', cellX(i) + 1.7, ceil - 0.08, -19.3, { w: 0.6, intensity: 6 }); }
    }
    // control station: glazed partition with door
    wall('z', 13, -15.4, -6.4, y, ceil, 0.16, 'block', [
      { at: -13.4, w: 1.1, y0: y, y1: y + 2.35 },
      { at: -10, w: 3.6, y0: y + 1.05, y1: y + 2.4, kind: 'plain' }], { out: -1 });
    door({ axis: 'z', c: 13, at: -13.4, y, w: 1.1, h: 2.33, dir: 1, name: `control_${f}` });
    desk(15.3, y, -9.6);
    chair(15.3, y, -8.7, Math.PI);
    lockers(14.6, y, -15.1, 5);
    extinguisher(13.45, y, -12.4);
    lamp('interior', 15.3, ceil - 0.08, -10.5, { intensity: 12 });
    // corridor lighting and fittings
    for (let x = -14.5; x <= 10; x += 6) lamp('interior', x, ceil - 0.08, -14, { w: 1.6, intensity: 18, distance: 10 });
    if (f > 0) {
      for (const x of [-12, -4, 4]) table(x, y, -14, 2);
      tray(-12, y + 0.78, -14); tray(4.4, y + 0.78, -14.1);
      bucket(11.8, y, -16.4);
      cyl('galv', V(-17.5, ceil - 0.25, -12), V(12.8, ceil - 0.25, -12), 0.11, 12);
    }
    extinguisher(-17.3, y, -11.4);
  }
  {   // ground floor: booking, waiting, locker/property room
    const y = L(0);
    box('wood', 5, 10.6, y + 1.05, y + 1.12, -12.3, -11.4, { bevel: 0.02 });
    box('doorPaint', 5.1, 10.5, y, y + 1.05, -12.1, -11.6, { solid: true, bevel: 0.02 });
    for (let x = 5.2; x < 10.4; x += 0.9) box('steel', x, x + 0.75, y + 0.15, y + 0.9, -11.6, -11.57);
    desk(7.8, y, -13.6); chair(7.8, y, -14.6, 0);
    for (const x of [-12, -8]) bench(x, y, -7.2, 3);
    bench(-10, y, -10.4, 3);
    // walk-through metal detector
    for (const x of [-0.85, 0.7]) box('steel', x, x + 0.15, y, y + 2.25, -9.3, -8.8, { solid: true, bevel: 0.03 });
    box('steel', -0.85, 0.85, y + 2.25, y + 2.45, -9.3, -8.8, { bevel: 0.04 });
    box('beacon', -0.1, 0.1, y + 2.45, y + 2.52, -9.1, -9);
    lockers(-3.8, y, -21.3, 14);
    shelving(5.5, y, -19); shelving(8, y, -19); shelving(10.8, y, -19);
    table(0, y, -18.6, 1.8, 'wood');
    toolbox(0.3, y + 0.78, -18.6);
    crate(11.8, y, -20.9); crate(11, y, -20.9, 0.3); crate(11.6, y + 0.68, -20.9, -0.2);
    chair(-1.5, y, -18.4, 1.6); barrel(-16.8, y, -7.1); bucket(3, y, -16.5);
  }

  /* ----- Rooftop plant ----- */
  function hvac(x, z, w, d) {
    box('trim', x - w / 2 - 0.1, x + w / 2 + 0.1, ROOF, ROOF + 0.2, z - d / 2 - 0.1, z + d / 2 + 0.1);
    box('galv', x - w / 2, x + w / 2, ROOF + 0.2, ROOF + 1.4, z - d / 2, z + d / 2, { bevel: 0.08, solid: true });
    for (let k = 0; k < 9; k++) box('darkMetal', x - w / 2 + 0.15, x + w / 2 - 0.15, ROOF + 0.4 + k * 0.09, ROOF + 0.43 + k * 0.09, z + d / 2, z + d / 2 + 0.03);
    for (const sx of [-w / 4, w / 4]) {
      cyl('darkMetal', V(x + sx, ROOF + 1.4, z), V(x + sx, ROOF + 1.55, z), 0.42, 24);
      for (const a of [0, Math.PI / 3, -Math.PI / 3]) cyl('galv', V(x + sx - Math.cos(a) * 0.4, ROOF + 1.57, z - Math.sin(a) * 0.4), V(x + sx + Math.cos(a) * 0.4, ROOF + 1.57, z + Math.sin(a) * 0.4), 0.012, 5);
    }
  }
  hvac(-12, -12, 3, 1.8); hvac(-4, -16, 2.6, 1.6); hvac(6, -11, 3.2, 2);
  box('galv', -10.5, -5, ROOF + 0.5, ROOF + 0.9, -12.3, -11.9, { bevel: 0.05 });
  for (const [x, z] of [[-15, -18], [-8, -9], [1, -19], [10, -17], [11, -9]]) {
    cyl('galv', V(x, ROOF, z), V(x, ROOF + 0.7, z), 0.14);
    cyl('darkMetal', V(x, ROOF + 0.7, z), V(x, ROOF + 0.85, z), 0.28, 16, 0.05);
  }
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) cyl('darkMetal', V(-14 + sx, ROOF, -18.5 + sz), V(-14 + sx, ROOF + 1.4, -18.5 + sz), 0.08);
  cyl('steel', V(-14, ROOF + 1.4, -18.5), V(-14, ROOF + 3.4, -18.5), 1.5, 32);
  cyl('darkMetal', V(-14, ROOF + 3.4, -18.5), V(-14, ROOF + 3.9, -18.5), 1.55, 32, 0.15);
  collider(-15.5, -12.5, ROOF, ROOF + 3.4, -20, -17);
  cyl('galv', V(9, ROOF, -20), V(9, ROOF + 5, -20), 0.05);
  for (const h of [3.5, 4.2, 4.8]) cyl('galv', V(8.4, ROOF + h, -20), V(9.6, ROOF + h, -20), 0.02, 6);

  /* ========================================================
     MESS HALL WING  x[-29,-18] z[-20,-8]
     ======================================================== */
  {
    const y = 0.12, H = 4.6;
    box('floor', -28.7, -18, 0, y, -19.7, -8.3); walkRect(-29, -18, -20, -8, y);
    const hi = at => ({ at, w: 1.3, y0: 2.4, y1: 3.5, kind: 'barred' });
    wall('x', -8.15, -29, -18, 0, H, 0.3, 'stucco', [hi(-27), { at: -23, w: 1.3, y0: y, y1: 2.55 }, hi(-20)], { inner: 'interior' });
    wall('x', -19.85, -29, -18, 0, H, 0.3, 'stucco', [hi(-27), hi(-23.5), hi(-20)], { inner: 'interior', out: -1 });
    wall('z', -28.85, -19.7, -8.3, 0, H, 0.3, 'stucco', [hi(-17), hi(-14), hi(-11)], { inner: 'interior', out: -1 });
    door({ c: -8.15, at: -23, y, w: 1.3, h: 2.41, dir: 1, name: 'messExterior' });
    box('roof', -29.1, -18, H, H + 0.2, -20.1, -7.9);
    box('ceiling', -28.7, -18, H - 0.03, H, -19.7, -8.3);
    box('trim', -29.2, -18, H + 0.2, H + 0.55, -8.1, -7.85, { bevel: 0.05 });
    box('trim', -29.2, -18, H + 0.2, H + 0.55, -20.15, -19.9, { bevel: 0.05 });
    box('trim', -29.2, -28.95, H + 0.2, H + 0.55, -19.9, -8.1, { bevel: 0.05 });
    for (const x of [-25.8, -21.5]) for (const z of [-11.5, -15.2]) { table(x, y, z, 2.4); tray(x - 0.4, y + 0.78, z); }
    box('galv', -28.2, -22, y, y + 0.92, -18.3, -17.6, { solid: true, bevel: 0.03 });   // servery
    box('glass', -28.1, -22.1, y + 1.2, y + 1.6, -17.75, -17.73);
    for (let x = -28; x < -22.5; x += 0.8) box('darkMetal', x, x + 0.65, y + 0.92, y + 0.95, -18.15, -17.85);
    box('steel', -28.6, -25.5, y, y + 0.92, -19.65, -19, { solid: true, bevel: 0.03 });
    box('galv', -28.2, -26, y + 2.3, y + 2.8, -19.7, -18.9, { bevel: 0.08 });
    shelving(-20, y, -19.3);
    barrel(-18.6, y, -18.8, 'darkMetal'); crate(-28, y, -9); chair(-19, y, -9, -0.8); bucket(-28.3, y, -16.8);
    for (const x of [-26, -21]) for (const z of [-11, -16.5]) lamp('interior', x, H - 0.45, z, { w: 1.4, intensity: 22, distance: 10 });
    hvacWing();
    function hvacWing() {
      box('galv', -26, -23.5, H + 0.2, H + 1.1, -15.5, -13.5, { bevel: 0.08 });
      cyl('galv', V(-21, H + 0.2, -12), V(-21, H + 1.2, -12), 0.2);
    }
  }

  /* ========================================================
     PERIMETER WALL, GATEHOUSE, SIGN
     ======================================================== */
  const WH = 5.5;
  const piers = (axis, c, a0, a1, out, h) => {
    for (let s = a0 + 0.3; s <= a1 - 0.2; s += 4) {
      wbox('wall', axis, c, s - 0.28, s + 0.28, 0, h, out * 0.3, out * 0.52, { bevel: 0.05 });
      wbox('trim', axis, c, s - 0.34, s + 0.34, h, h + 0.24, -0.38, out * 0.58, { bevel: 0.05 });
    }
  };
  const perim = (axis, c, a0, a1, out, h = WH) => {
    wall(axis, c, a0, a1, 0, h, 0.6, 'wall');
    wbox('trim', axis, c, a0, a1, h, h + 0.16, -0.36, 0.36, { bevel: 0.04 });
    wbox('plinth', axis, c, a0, a1, 0, 0.45, out * 0.3, out * 0.38);
    piers(axis, c, a0, a1, out, h);
  };
  perim('x', 18, -33.3, -9, 1); perim('x', 18, 9, 28.8, 1);
  perim('x', -30, -33.3, 33.3, -1);
  perim('z', 33, -29.7, 15.8, 1);
  perim('z', -33, -29.7, -4.2, -1); perim('z', -33, 0.2, 17.7, -1);

  // raised gate wall
  wall('x', 18, -9, 3.5, 0, 7.4, 0.6, 'wall', [{ at: -4, w: 1.4, y0: 0.1, y1: 2.65 }]);
  wall('x', 18, 3.5, 9, 4.4, 6, 0.6, 'wall');
  box('trim', -9.25, 3.75, 7.4, 7.7, 17.55, 18.5, { bevel: 0.07 });
  box('trim', 3.5, 9.2, 6, 6.2, 17.6, 18.4, { bevel: 0.04 });
  for (const x of [-9, 3.5, 9]) box('wall', x - 0.35, x + 0.35, 0, x === 9 ? 6.3 : 7.4, 18.3, 18.6, { bevel: 0.06 });
  box('trim', -5, -3, 2.65, 2.9, 18.3, 18.75, { bevel: 0.04 });
  box('plinth', -9, -4.7, 0, 0.45, 18.3, 18.38); box('plinth', -3.3, 3.5, 0, 0.45, 18.3, 18.38);
  {
    box('darkMetal', -8.2, 2.6, 3.45, 6.75, 18.3, 18.36, { bevel: 0.02 });
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(10.5, 3.1), signMat);
    sign.position.set(-2.8, 5.1, 18.37); sign.receiveShadow = true; group.add(sign);
    for (const x of [-6.5, -2.8, 0.9]) {
      cyl('darkMetal', V(x, 7.15, 18.3), V(x, 7.05, 18.95), 0.025);
      lamp('exterior', x, 6.98, 18.95, { w: 0.4, d: 0.18, intensity: 9, distance: 7 });
    }
  }
  door({ c: 18, at: -4, y: 0.1, w: 1.4, h: 2.53, dir: 1, name: 'gatehouseFront' });
  door({ c: 18, at: 6.25, y: 0.02, w: 5.5, h: 4.3, type: 'slide', style: 'chain', dir: 1, offset: -0.42, name: 'sallyPortGate' });

  // gatehouse room behind sign
  box('floor', -8, 0, 0, 0.1, 12, 17.7); walkRect(-8.1, 0.1, 12, 18.35, 0.1);
  wall('z', -8, 12.3, 17.7, 0, 3.4, 0.3, 'stucco', [{ at: 15, w: 1.6, y0: 1.1, y1: 2.4, kind: 'barred' }], { inner: 'block', out: -1 });
  wall('z', 0, 12.3, 17.7, 0, 3.4, 0.3, 'stucco', [{ at: 15, w: 2.2, y0: 1.1, y1: 2.4, kind: 'plain' }], { inner: 'block', out: 1 });
  wall('x', 12.15, -8.15, 0.15, 0, 3.4, 0.3, 'stucco', [
    { at: -4, w: 1.3, y0: 0.1, y1: 2.5 }, { at: -1.5, w: 1.4, y0: 1.1, y1: 2.4, kind: 'barred' }], { inner: 'block', out: -1 });
  door({ c: 12.15, at: -4, y: 0.1, w: 1.3, h: 2.38, dir: 1, name: 'gatehouseRear' });
  box('roof', -8.35, 0.35, 3.4, 3.65, 11.8, 17.7);
  box('ceiling', -7.85, -0.15, 3.37, 3.4, 12.3, 17.7);
  desk(-1.6, 0.1, 14.2, 2); chair(-1.6, 0.1, 15.1, Math.PI);
  lockers(-7.8, 0.1, 12.6, 4); bench(-6.6, 0.1, 17.3, 2);
  extinguisher(-0.4, 0.1, 17.4);
  lamp('interior', -4, 3.28, 15, { intensity: 16 });

  /* ========================================================
     GUARD TOWERS
     ======================================================== */
  const searchlights = [];
  function tower(cx, cz, dir, id) {
    const U = u => cx + dir * u;                         // u: door side(-) → far side(+)
    const ux = (u0, u1) => [Math.min(U(u0), U(u1)), Math.max(U(u0), U(u1))];
    const ub = (mat, u0, u1, y0, y1, v0, v1, o) => box(mat, ...ux(u0, u1), y0, y1, cz + v0, cz + v1, o);
    const ucol = (u0, u1, y0, y1, v0, v1) => collider(...ux(u0, u1), y0, y1, cz + v0, cz + v1);
    const uwalk = (u0, u1, v0, v1, y) => walkRect(...ux(u0, u1), cz + v0, cz + v1, y);
    const B = 0.1, TOP = B + 9;

    ub('floor', -1.8, 1.8, 0, B, -1.8, 1.8); uwalk(-2.2, 1.8, -1.8, 1.8, B);
    wall('z', U(-2), cz - 1.8, cz + 1.8, 0, TOP - 0.2, 0.4, 'wall', [{ at: cz, w: 1.05, y0: B, y1: 2.35 }]);
    wall('z', U(2), cz - 1.8, cz + 1.8, 0, TOP - 0.2, 0.4, 'wall');
    wall('x', cz - 2, cx - 2.2, cx + 2.2, 0, TOP - 0.2, 0.4, 'wall');
    wall('x', cz + 2, cx - 2.2, cx + 2.2, 0, TOP - 0.2, 0.4, 'wall');
    door({ axis: 'z', c: U(-2), at: cz, y: B, w: 1.05, h: 2.23, dir: dir > 0 ? -1 : 1, name: `towerDoor_${id}` });
    // exterior relief: base, string course, slit windows, corner chamfers, conduit
    for (const s of [-1, 1]) {
      box('trim', cx - 2.3, cx + 2.3, 7.7, 7.95, cz + s * 2.2 - 0.08, cz + s * 2.2 + 0.08, { bevel: 0.03 });
      box('trim', cx + s * 2.2 - 0.08, cx + s * 2.2 + 0.08, 7.7, 7.95, cz - 2.3, cz + 2.3, { bevel: 0.03 });
      for (const y of [2.8, 5.8]) {
        box('darkMetal', cx - 0.18, cx + 0.18, y, y + 1.1, cz + s * 2.2 - 0.02, cz + s * 2.2 + 0.02);
        box('trim', cx - 0.3, cx + 0.3, y - 0.12, y, cz + s * 2.2 - 0.1, cz + s * 2.2 + 0.1, { bevel: 0.02 });
      }
      for (const t of [-1, 1]) box('wall', cx + s * 2.12 - 0.16, cx + s * 2.12 + 0.16, 0, TOP - 0.3, cz + t * 2.12 - 0.16, cz + t * 2.12 + 0.16, { bevel: 0.08 });
    }
    cyl('galv', V(cx + 1.2, 0, cz + 2.28), V(cx + 1.2, TOP, cz + 2.28), 0.045);

    // stairs: 3 switchback turns
    for (let f = 0; f < 3; f++) {
      const y = B + f * 3, mid = y + 1.5;
      for (let k = 0; k < 8; k++) {
        const u = -0.9 + k * 0.225, h = (k + 1) * 0.1875;
        ub('steel', u, u + 0.24, y + h - 0.06, y + h, -1.8, -0.06);
        const u2 = 0.9 - (k + 1) * 0.225;
        ub('steel', u2, u2 + 0.24, mid + h - 0.06, mid + h, 0.06, 1.8);
      }
      ub('steel', 0.9, 1.8, mid - 0.1, mid, -1.8, 1.8); uwalk(0.9, 1.8, -1.8, 1.8, mid);
      if (f < 2) { ub('steel', -1.8, -0.9, y + 2.9, y + 3, -1.8, 1.8); uwalk(-1.8, -0.9, -1.8, 1.8, y + 3); }
      walkRamp(V(U(-0.9), y, cz - 1.8), V(U(-0.9), y, cz - 0.05), V(U(0.9), mid, cz - 1.8), V(U(0.9), mid, cz - 0.05));
      walkRamp(V(U(0.9), mid, cz + 0.05), V(U(0.9), mid, cz + 1.8), V(U(-0.9), y + 3, cz + 0.05), V(U(-0.9), y + 3, cz + 1.8));
      cyl('yellow', V(U(-0.9), y + 1, cz - 0.09), V(U(0.9), mid + 1, cz - 0.09), 0.025);
      cyl('yellow', V(U(0.9), mid + 1, cz + 0.09), V(U(-0.9), y + 3 + 1, cz + 0.09), 0.025);
      lamp('interior', U(1.4), mid + 2.4, cz, { w: 0.3, d: 0.3, intensity: 7, distance: 6 });
    }
    ub('darkMetal', -0.9, 0.9, 0, TOP + 1, -0.05, 0.05, { solid: true });
    ucol(-0.9, 1.8, 0, 1.45, 0.05, 1.8);                  // no walking under flight B

    // cab floor (with stair hole), corbel, catwalk
    const slabs = [[-3.7, -0.9, -3.7, 3.7], [1.8, 3.7, -3.7, 3.7], [-0.9, 1.8, -3.7, -1.8], [-0.9, 1.8, 1.8, 3.7]];
    for (const [u0, u1, v0, v1] of slabs) { ub('floor', u0, u1, TOP - 0.2, TOP, v0, v1); uwalk(u0, u1, v0, v1, TOP); }
    for (const s of [-1, 1]) for (const o of [-1.8, 0, 1.8]) {
      cyl('wall', V(cx + o, TOP - 1.5, cz + s * 2.15), V(cx + o, TOP - 0.2, cz + s * 3.4), 0.13, 8);
      cyl('wall', V(cx + s * 2.15, TOP - 1.5, cz + o), V(cx + s * 3.4, TOP - 0.2, cz + o), 0.13, 8);
    }
    for (const s of [-1, 1]) {
      box('darkMetal', cx - 3.75, cx + 3.75, TOP - 0.28, TOP - 0.05, cz + s * 3.7 - 0.06, cz + s * 3.7 + 0.06);
      box('darkMetal', cx + s * 3.7 - 0.06, cx + s * 3.7 + 0.06, TOP - 0.28, TOP - 0.05, cz - 3.75, cz + 3.75);
      for (const h of [0.55, 1.08]) {
        cyl('darkMetal', V(cx - 3.65, TOP + h, cz + s * 3.65), V(cx + 3.65, TOP + h, cz + s * 3.65), 0.035);
        cyl('darkMetal', V(cx + s * 3.65, TOP + h, cz - 3.65), V(cx + s * 3.65, TOP + h, cz + 3.65), 0.035);
      }
      for (let o = -3.65; o <= 3.66; o += 0.73) {
        cyl('darkMetal', V(cx + o, TOP, cz + s * 3.65), V(cx + o, TOP + 1.08, cz + s * 3.65), 0.022, 6);
        cyl('darkMetal', V(cx + s * 3.65, TOP, cz + o), V(cx + s * 3.65, TOP + 1.08, cz + o), 0.022, 6);
      }
      collider(cx - 3.7, cx + 3.7, TOP, TOP + 1.1, cz + s * 3.65 - 0.05, cz + s * 3.65 + 0.05);
      collider(cx + s * 3.65 - 0.05, cx + s * 3.65 + 0.05, TOP, TOP + 1.1, cz - 3.7, cz + 3.7);
    }
    // hole guard rails (entry at u=-0.9, lane B)
    const rail = (u0, v0, u1, v1) => {
      cyl('yellow', V(U(u0), TOP + 1, cz + v0), V(U(u1), TOP + 1, cz + v1), 0.03);
      for (let t = 0; t <= 1.01; t += 0.25) cyl('yellow', V(U(u0 + (u1 - u0) * t), TOP, cz + v0 + (v1 - v0) * t), V(U(u0 + (u1 - u0) * t), TOP + 1, cz + v0 + (v1 - v0) * t), 0.02, 6);
      ucol(Math.min(u0, u1) - 0.03, Math.max(u0, u1) + 0.03, TOP, TOP + 1.05, Math.min(v0, v1) - 0.03, Math.max(v0, v1) + 0.03);
    };
    rail(-0.9, -1.8, 1.8, -1.8); rail(1.8, -1.8, 1.8, 1.8); rail(-0.9, 1.8, 1.8, 1.8); rail(-0.9, -1.8, -0.9, 0);

    // glazed cab
    const glaz = c => ({ at: c, w: 1.65, y0: TOP + 0.9, y1: TOP + 2.45, kind: 'plain' });
    wall('x', cz - 3, cx - 3.05, cx + 3.05, TOP, TOP + 2.8, 0.14, 'trim', [glaz(cx - 1.9), glaz(cx), glaz(cx + 1.9)], { out: -1 });
    wall('x', cz + 3, cx - 3.05, cx + 3.05, TOP, TOP + 2.8, 0.14, 'trim', [glaz(cx - 1.9), glaz(cx), glaz(cx + 1.9)], { out: 1 });
    wall('z', U(3), cz - 2.93, cz + 2.93, TOP, TOP + 2.8, 0.14, 'trim', [glaz(cz - 1.9), glaz(cz), glaz(cz + 1.9)], { out: dir });
    wall('z', U(-3), cz - 2.93, cz + 2.93, TOP, TOP + 2.8, 0.14, 'trim',
      [glaz(cz - 1.9), { at: cz, w: 1, y0: TOP, y1: TOP + 2.3 }, glaz(cz + 1.9)], { out: -dir });
    door({ axis: 'z', c: U(-3), at: cz, y: TOP, w: 1, h: 2.28, dir: dir > 0 ? -1 : 1, name: `catwalk_${id}` });
    // roof
    box('darkMetal', cx - 3.9, cx + 3.9, TOP + 2.8, TOP + 3.15, cz - 3.9, cz + 3.9, { bevel: 0.08 });
    box('roof', cx - 3.3, cx + 3.3, TOP + 3.15, TOP + 3.45, cz - 3.3, cz + 3.3, { bevel: 0.12 });
    box('darkMetal', cx - 1, cx + 1, TOP + 3.45, TOP + 3.75, cz - 1, cz + 1, { bevel: 0.08 });
    cyl('galv', V(cx, TOP + 3.75, cz), V(cx, TOP + 6.4, cz), 0.04, 8, 0.015);
    for (const h of [4.6, 5.3]) cyl('galv', V(cx - 0.4, TOP + h, cz), V(cx + 0.4, TOP + h, cz), 0.015, 5);
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.13, 16, 10), M.beacon);
    bulb.position.set(cx, TOP + 6.45, cz); group.add(bulb); beacons.push(bulb);
    // interior
    ub('wood', 2.1, 2.8, TOP + 0.8, TOP + 0.86, -1.6, 1.6, { bevel: 0.02 });
    ub('doorPaint', 2.3, 2.8, TOP, TOP + 0.8, -1.5, -0.9, { solid: true });
    ub('doorPaint', 2.3, 2.8, TOP, TOP + 0.8, 0.9, 1.5, { solid: true });
    monitor(U(2.6), TOP + 0.86, cz - 0.5, -dir * Math.PI / 2);
    monitor(U(2.6), TOP + 0.86, cz + 0.5, -dir * Math.PI / 2);
    chair(U(2), TOP, cz + 2.4, dir * Math.PI / 2);
    toolbox(U(-2.4), TOP, cz + 2.4); extinguisher(U(-2.7), TOP, cz - 2.5);
    lamp('interior', U(2.2), TOP + 2.68, cz, { w: 0.6, intensity: 8 });
    lamp('exterior', U(3.6), TOP + 2.75, cz + 2.5, { w: 0.4, intensity: 40, distance: 18 });
    // searchlight (real spotlight + sweeping head)
    const head = new THREE.Group(); head.position.set(cx + dir * -3.3, TOP + 3.55, cz + 3.3);
    const can = new THREE.Mesh(CG(0.3, 0.22, 0.5).rotateX(Math.PI / 2), M.darkMetal);
    const lens = new THREE.Mesh(new THREE.CircleGeometry(0.27, 24), M.lampExt); lens.position.z = 0.26;
    const spot = new THREE.SpotLight(0xf0f4ff, 0, 70, 0.2, 0.5, 1.4);
    spot.target.position.set(0, 0, 10);
    head.add(can, lens, spot, spot.target); group.add(head);
    searchlights.push({ head, spot, phase: id * 2.4, baseYaw: Math.atan2(-head.position.x, -head.position.z) });
  }
  tower(31, 18, 1, 0);
  tower(-33, -2, -1, 1);

  /* ========================================================
     FENCING + RAZOR WIRE
     ======================================================== */
  const coils = [];
  function razor(x0, z0, x1, z1, y) {
    const len = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.round(len / 2));
    const q = new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0), Math.atan2(-(z1 - z0), x1 - x0));
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n;
      coils.push(new THREE.Matrix4().compose(V(x0 + (x1 - x0) * t, y, z0 + (z1 - z0) * t), q, V(len / n / 2, 1, 1)));
    }
  }
  razor(-33, 18, -9, 18, WH + 0.5); razor(9, 18, 28.8, 18, WH + 0.5);
  razor(-33, -30, 33, -30, WH + 0.5); razor(33, -30, 33, 15.8, WH + 0.5);
  razor(-33, -30, -33, -4.2, WH + 0.5); razor(-33, 0.2, -33, 18, WH + 0.5);
  razor(-9, 18, 3.5, 18, 8.0); razor(3.5, 18, 9, 18, 6.5);

  function fence(x0, z0, x1, z1) {
    const len = Math.hypot(x1 - x0, z1 - z0), alongX = Math.abs(x1 - x0) > Math.abs(z1 - z0), H = 3.6;
    const g = new THREE.PlaneGeometry(len, H);
    if (!alongX) g.rotateY(Math.PI / 2);
    g.translate((x0 + x1) / 2, H / 2 + 0.05, (z0 + z1) / 2); add('chain', g);
    const n = Math.ceil(len / 2.8);
    for (let i = 0; i <= n; i++) {
      const x = x0 + (x1 - x0) * i / n, z = z0 + (z1 - z0) * i / n;
      cyl('galv', V(x, 0, z), V(x, H + 0.15, z), 0.05, 8);
      cyl('galv', V(x, H + 0.1, z), V(x + (alongX ? 0 : 0.3), H + 0.55, z + (alongX ? 0.3 : 0)), 0.03, 6);
      cyl('plinth', V(x, 0, z), V(x, 0.1, z), 0.16, 10);
    }
    for (const h of [0.15, H]) cyl('galv', V(x0, h, z0), V(x1, h, z1), 0.028, 8);
    razor(x0, z0, x1, z1, H + 0.45);
    collider(Math.min(x0, x1) - 0.05, Math.max(x0, x1) + 0.05, 0, H + 0.8, Math.min(z0, z1) - 0.05, Math.max(z0, z1) + 0.05);
  }
  fence(-39, 26, -5.1, 26); fence(-2.9, 26, 3.4, 26); fence(9.1, 26, 39, 26);
  fence(-39, -36, -39, 26); fence(39, -36, 39, 26); fence(-39, -36, 39, -36);
  door({ c: 26, at: -4, y: 0.04, w: 2.2, h: 3.55, type: 'slide', style: 'chain', dir: -1, offset: 0.12, name: 'fencePedestrian' });
  door({ c: 26, at: 6.25, y: 0.04, w: 5.7, h: 3.55, type: 'slide', style: 'chain', dir: 1, offset: 0.12, name: 'fenceVehicle' });

  /* ========================================================
     SITE PROPS: lamp posts, vehicle, dumpster, trees, signs
     ======================================================== */
  function pole(x, z, arm) {
    cyl('galv', V(x, 0, z), V(x, 8, z), 0.12, 12, 0.07);
    cyl('plinth', V(x, 0, z), V(x, 0.5, z), 0.25, 12);
    cyl('galv', V(x, 8, z), V(x, 8.2, z + arm), 0.05);
    lamp('exterior', x, 8.1, z + arm, { w: 0.7, d: 0.35, intensity: 60, distance: 18 });
    collider(x - 0.15, x + 0.15, 0, 8, z - 0.15, z + 0.15);
  }
  pole(-24, 29.7, 1.4); pole(1, 29.7, 1.4); pole(24, 29.7, 1.4); pole(-12, 6, 1); pole(18, 4, -1);

  function van(x, z) {                                    // transport van, nose toward +z
    box('white', x - 1.1, x + 1.1, 0.55, 2.5, z - 2.7, z + 1.2, { bevel: 0.25 });
    box('white', x - 1.08, x + 1.08, 0.55, 1.55, z + 1, z + 2.6, { bevel: 0.25 });
    box('glass', x - 0.95, x + 0.95, 1.55, 2.2, z + 1.2, z + 1.28);
    box('darkMetal', x - 1.13, x + 1.13, 1.15, 1.32, z - 2.72, z + 1.1);
    for (const s of [-1, 1]) {
      for (let k = 0; k < 3; k++) box('darkMetal', x + s * 1.1 - 0.015, x + s * 1.1 + 0.015, 1.6, 2.15, z - 2.2 + k * 0.9, z - 1.6 + k * 0.9);
      for (const wz of [-1.8, 1.7]) {
        cyl('darkMetal', V(x + s * 0.85, 0.42, z + wz), V(x + s * 1.18, 0.42, z + wz), 0.42, 24);
        cyl('galv', V(x + s * 1.18, 0.42, z + wz), V(x + s * 1.2, 0.42, z + wz), 0.2, 16);
      }
      box('lampExt', x + s * 0.75 - 0.18, x + s * 0.75 + 0.18, 0.95, 1.15, z + 2.59, z + 2.63);
      box('beacon', x + s * 0.8 - 0.12, x + s * 0.8 + 0.12, 0.95, 1.2, z - 2.73, z - 2.69);
    }
    box('beacon', x - 0.6, x + 0.6, 2.5, 2.64, z + 0.4, z + 0.7, { bevel: 0.05 });
    collider(x - 1.2, x + 1.2, 0, 2.6, z - 2.75, z + 2.65);
  }
  van(7, 3);
  function dumpster(x, z) {
    box('green', x - 1.2, x + 1.2, 0.2, 1.35, z - 0.7, z + 0.7, { bevel: 0.06, solid: true });
    for (const s of [-1, 1]) {
      box('darkMetal', x + s * 0.6 - 0.58, x + s * 0.6 + 0.58, 1.35, 1.43, z - 0.75, z + 0.75, { bevel: 0.03 });
      box('darkMetal', x + s * 1.25 - 0.06, x + s * 1.25 + 0.06, 0.85, 1.05, z - 0.5, z + 0.5);
      for (const wz of [-0.55, 0.55]) cyl('darkMetal', V(x + s - 0.08, 0.11, z + wz), V(x + s + 0.08, 0.11, z + wz), 0.11);
    }
  }
  dumpster(-26, -4); dumpster(-23, -4);
  bench(-13, 0.03, 2, 2.6); bench(-8, 0.03, 2, 2.6); table(-21, 0.03, 3, 2.2);
  for (const [x, z] of [[3.3, 7], [3.3, 10], [9.3, 7], [9.3, 10], [2.8, 28.8], [9.8, 28.8]]) cone(x, 0.03, z);
  barrel(12, 0.03, -4.8, 'yellow'); barrel(12.8, 0.03, -4.8, 'yellow'); crate(14, 0.03, -4.8, 0.4); toolbox(10, 0.03, -4.8);
  for (let x = -0.8; x <= 2.8; x += 1.2) { cyl('yellow', V(x, 0, 19.6), V(x, 0.95, 19.6), 0.1, 14); collider(x - 0.1, x + 0.1, 0, 0.95, 19.5, 19.7); }
  cyl('galv', V(11, 0, 28.2), V(11, 2, 28.2), 0.04);
  box('red', 10.4, 11.6, 1.6, 2.4, 28.17, 28.23, { bevel: 0.02 });
  box('white', 10.5, 11.5, 1.9, 2.08, 28.23, 28.24);
  // CCTV cameras
  for (const [x, y, z] of [[-18.1, 9, -5.8], [18.1, 9, -5.8], [-8.8, 4.8, 18.7], [20, 4.8, 18.7]]) {
    cyl('darkMetal', V(x, y + 0.15, z - 0.3), V(x, y + 0.15, z), 0.03);
    box('white', x - 0.09, x + 0.09, y, y + 0.16, z - 0.05, z + 0.35, { bevel: 0.04 });
    cyl('darkMetal', V(x, y + 0.08, z + 0.35), V(x, y + 0.08, z + 0.39), 0.055);
  }
  // background trees (seeded)
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 34; i++) {
    const x = -43 + i * 2.6 + rnd() * 1.5, z = -41 - rnd() * 3.5, h = 3 + rnd() * 3;
    cyl('wood', V(x, 0, z), V(x, h, z), 0.22, 8, 0.1);
    for (let k = 0; k < 5; k++) {
      const g = new THREE.IcosahedronGeometry(1.1 + rnd() * 0.9, 2), p = g.attributes.position;
      for (let v = 0; v < p.count; v++) {
        const px = p.getX(v), py = p.getY(v), pz = p.getZ(v);
        const n = 1 + 0.22 * Math.sin(px * 6 + i) * Math.sin(py * 7) * Math.sin(pz * 5);
        p.setXYZ(v, px * n, py * n, pz * n);
      }
      g.computeVertexNormals();
      g.translate(x + (rnd() - 0.5) * 2, h + (rnd() - 0.2) * 1.8, z + (rnd() - 0.5) * 1.6);
      add('foliage', g);
    }
  }

  /* ================= FINALISE ================= */
  for (const [key, list] of batches) {
    const mesh = new THREE.Mesh(mergeGeometries(list, false), M[key]);
    mesh.name = `static_${key}`;
    mesh.castShadow = !['glass', 'lampInt', 'lampExt'].includes(key);
    mesh.receiveShadow = key !== 'glass';
    group.add(mesh);
    list.forEach(g => g.dispose());
  }
  { // razor wire: one helix + barbs, instanced
    class Helix extends THREE.Curve {
      getPoint(t, out = new THREE.Vector3()) {
        const a = t * Math.PI * 2 * 6;
        return out.set(t * 2 - 1 + Math.sin(a) * 0.05, Math.cos(a) * 0.3, Math.sin(a) * 0.3);
      }
    }
    const curve = new Helix(), parts = [new THREE.TubeGeometry(curve, 144, 0.009, 4)];
    for (let i = 0; i < 48; i++) {
      const p = curve.getPoint((i + 0.5) / 48);
      parts.push(new THREE.BoxGeometry(0.075, 0.012, 0.012).rotateZ(i).rotateY(i * 0.7).translate(p.x, p.y, p.z));
    }
    const geo = mergeGeometries(parts.map(g => g.index ? g.toNonIndexed() : g));
    const mesh = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ color: 0xb4bbc0, metalness: 0.8, roughness: 0.35 }), coils.length);
    coils.forEach((m, i) => mesh.setMatrixAt(i, m));
    mesh.computeBoundingSphere();
    mesh.raycast = () => {};
    group.add(mesh);
  }

  scene.add(group);

  /* ----- Light pool: constant light count = no shader recompiles ----- */
  const pool = Array.from({ length: options.maxLights ?? 14 }, () => {
    const l = new THREE.PointLight(0xffffff, 0, 8, 2); scene.add(l); return l;
  });
  const interior = { enabled: true, scale: 1 }, exterior = { enabled: true, scale: 1 };
  let night = 0, clock = 0, sortTimer = 0, nearest = [];
  const camPos = new THREE.Vector3(), tmp = new THREE.Vector3();

  function setTimeOfDay(hour) {
    const sun = Math.sin((hour - 6) / 12 * Math.PI);
    night = 1 - THREE.MathUtils.clamp(sun * 3 + 0.3, 0, 1);
    sortTimer = 0;
  }
  const level = kind => kind === 'interior'
    ? (interior.enabled ? interior.scale * (0.65 + 0.35 * night) : 0)
    : (exterior.enabled ? exterior.scale * night : 0);

  function update(dt, camera) {
    clock += dt;
    for (const d of doors) {
      const target = d.open ? 1 : 0;
      if (d.t !== target) {
        d.t = THREE.MathUtils.clamp(d.t + Math.sign(target - d.t) * dt * 1.4, 0, 1);
        d.apply();
      }
    }
    camera.getWorldPosition(camPos);
    sortTimer -= dt;
    if (sortTimer <= 0) {
      sortTimer = 0.2;
      nearest = anchors.filter(a => level(a.kind) > 0.01)
        .map(a => (a.d = a.o.getWorldPosition(tmp).distanceToSquared(camPos), a))
        .sort((a, b) => a.d - b.d).slice(0, pool.length);
    }
    pool.forEach((l, i) => {
      const a = nearest[i];
      if (!a) { l.intensity = 0; return; }
      a.o.getWorldPosition(l.position);
      l.color.copy(a.color); l.distance = a.distance; l.intensity = a.intensity * level(a.kind);
    });
    M.lampInt.emissiveIntensity = interior.enabled ? 1.6 * interior.scale : 0;
    M.lampExt.emissiveIntensity = 3 * level('exterior');
    M.beacon.emissiveIntensity = Math.sin(clock * 4) > 0.4 ? 4 : 0.25;
    for (const s of searchlights) {
      s.head.rotation.set(0.55, s.baseYaw + Math.sin(clock * 0.3 + s.phase) * 0.9, 0, 'YXZ');
      s.spot.intensity = 900 * level('exterior');
    }
  }

  /* ----- Placement (rotation must be a multiple of 90° for AABBs) ----- */
  function place(x, y, z, quarterTurns = 0) {
    group.position.set(x, y, z);
    group.rotation.y = quarterTurns * Math.PI / 2;
    group.updateMatrixWorld(true);
    colliders.length = 0;
    for (const b of localColliders) colliders.push(b.clone().applyMatrix4(group.matrixWorld));
    for (const d of doors) { d.apply(); colliders.push(d.box); }
    sortTimer = 0;
  }
  place(0, 0, 0);

  /* ----- "Look at + E" helper ----- */
  const ray = new THREE.Raycaster(), centre = new THREE.Vector2();
  function interact(camera, maxDist = 3.2) {
    ray.setFromCamera(centre, camera); ray.far = maxDist;
    for (const hit of ray.intersectObject(group, true)) {
      let o = hit.object;
      if (o.parent === walkGroup || o.material === M.glass) continue;
      while (o && o !== group) {
        if (o.userData.interactive === 'door') { o.userData.toggle(); return o; }
        o = o.parent;
      }
      return null;                                   // something solid is in the way
    }
    return null;
  }

  return {
    group, colliders, walkables, pickables, doors,
    interactables: doors.map(d => d.object),
    lights: { interior, exterior, pool },
    materials: M, update, setTimeOfDay, interact, place
  };
}