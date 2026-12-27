import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { createMaterials, signMaterial, rng } from './materials.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0);

// World-scale box-projected UVs: identical texel density on every surface
function projectUV(g, tile = [2, 2]) {
  const p = g.attributes.position, n = g.attributes.normal, uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
    let u, v;
    if (ay >= ax && ay >= az) { u = x; v = n.getY(i) > 0 ? -z : z; }
    else if (ax >= az) { u = n.getX(i) > 0 ? -z : z; v = y; }
    else { u = n.getZ(i) > 0 ? x : -x; v = y; }
    uv[i * 2] = u / tile[0]; uv[i * 2 + 1] = v / tile[1];
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}

/** Collects geometry per material and merges it, so heavy detail stays cheap to draw. */
class Builder {
  constructor() { this.bins = new Map(); this.m = new THREE.Matrix4(); this.solids = []; this.walks = []; }
  at(x, y, z, ry, fn) {
    const prev = this.m.clone();
    this.m.multiply(new THREE.Matrix4().makeRotationY(ry).setPosition(x, y, z));
    fn(); this.m.copy(prev);
  }
  add(mat, geo, keepUV = false) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    g.applyMatrix4(this.m);
    if (!keepUV) projectUV(g, mat.userData.tile);
    if (!this.bins.has(mat)) this.bins.set(mat, []);
    this.bins.get(mat).push(g);
  }
  // box from min/max corners
  bx(mat, x0, y0, z0, x1, y1, z1) {
    this.add(mat, new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2));
  }
  // bevelled box from centre + size
  rb(mat, x, y, z, w, h, d, r = 0.03) {
    r = Math.min(r, Math.min(w, h, d) * 0.45);
    this.add(mat, new RoundedBoxGeometry(w, h, d, 2, r).translate(x, y, z));
  }
  cyl(mat, x, y, z, r, h, axis = 'y', seg = 14, r2 = r) {
    const g = new THREE.CylinderGeometry(r, r2, h, seg);
    if (axis === 'x') g.rotateZ(Math.PI / 2);
    if (axis === 'z') g.rotateX(Math.PI / 2);
    this.add(mat, g.translate(x, y, z));
  }
  beam(mat, a, b, r = 0.04, seg = 8) {
    const d = b.clone().sub(a), g = new THREE.CylinderGeometry(r, r, d.length(), seg);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, d.clone().normalize()));
    g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
    this.add(mat, g);
  }
  plane(mat, x, y, z, w, h, ry = 0) { // signs: keeps 0..1 UVs
    this.add(mat, new THREE.PlaneGeometry(w, h).rotateY(ry).translate(x, y, z), true);
  }
  solid(x0, y0, z0, x1, y1, z1) {
    const b = new THREE.Box3(V(x0, y0, z0), V(x1, y1, z1)).applyMatrix4(this.m);
    this.solids.push(b); return b;
  }
  block(mat, x0, y0, z0, x1, y1, z1) { this.bx(mat, x0, y0, z0, x1, y1, z1); this.solid(x0, y0, z0, x1, y1, z1); }
  walk(x0, z0, x1, z1, y) {
    const g = new THREE.BoxGeometry(x1 - x0, 0.02, z1 - z0).translate((x0 + x1) / 2, y - 0.01, (z0 + z1) / 2);
    g.applyMatrix4(this.m); this.walks.push(g);
  }
  flush(parent) {
    for (const [mat, list] of this.bins) {
      const mesh = new THREE.Mesh(mergeGeometries(list, false), mat);
      mesh.castShadow = !mat.transparent && mat !== this.noShadow;
      mesh.receiveShadow = true;
      parent.add(mesh);
      list.forEach(g => g.dispose());
    }
    this.bins.clear();
  }
}

export function createBuilding(scene, materials = {}, options = {}) {
  const { position = V(), rotationY = 0, includeSite = true } = options;
  const M = createMaterials(materials);
  const R = rng(99);
  const root = new THREE.Group(); root.name = 'PostOfficeSortingCenter';
  root.position.copy(position); root.rotation.y = rotationY;

  const B = new Builder();
  const doors = [], pickables = [], animators = [];
  const lights = { interior: new THREE.Group(), exterior: new THREE.Group() };
  root.add(lights.interior, lights.exterior);

  // ================= WALL / WINDOW HELPERS =================
  // axis 'x' = wall runs along X at z=at. axis 'z' = runs along Z at x=at.
  const span = (axis, a0, a1, c0, c1, y0, y1) =>
    axis === 'x' ? [a0, y0, c0, a1, y1, c1] : [c0, y0, a0, c1, y1, a1];

  function wallLayer(mat, axis, centre, thick, from, to, y0, y1, openings) {
    const put = (a0, a1, b, t) => {
      if (a1 - a0 > 0.001 && t - b > 0.001) B.bx(mat, ...span(axis, a0, a1, centre - thick / 2, centre + thick / 2, b, t));
    };
    let cur = from;
    for (const o of [...openings].sort((p, q) => p.c - q.c)) {
      const a = o.c - o.w / 2, b = o.c + o.w / 2;
      if (b < from || a > to) continue;
      put(cur, a, y0, y1);
      put(a, b, y0, Math.min(o.y0, y1));
      put(a, b, Math.max(o.y1, y0), y1);
      cur = b;
    }
    put(cur, to, y0, y1);
  }

  function wallColliders(axis, at, thick, from, to, y0, y1, openings) {
    const put = (a0, a1, b, t) => {
      if (a1 - a0 > 0.001 && t - b > 0.001) B.solid(...span(axis, a0, a1, at - thick / 2, at + thick / 2, b, t));
    };
    let cur = from;
    for (const o of [...openings].sort((p, q) => p.c - q.c)) {
      const a = o.c - o.w / 2, b = o.c + o.w / 2;
      put(cur, a, y0, y1); put(a, b, y0, o.y0); put(a, b, o.y1, y1);
      cur = b;
    }
    put(cur, to, y0, y1);
  }

  function exteriorWall(axis, at, out, from, to, y1, openings, outer, inner, linerTop) {
    wallLayer(outer, axis, at + out * 0.05, 0.2, from, to, 0, y1, openings);
    wallLayer(inner, axis, at - out * 0.1, 0.1, from + 0.15, to - 0.15, 0, linerTop, openings);
    wallColliders(axis, at, 0.3, from, to, 0, y1, openings);
    openings.filter(o => o.win).forEach(o => windowUnit(axis, at, out, o));
  }

  function windowUnit(axis, at, out, { c, w, y0, y1 }) {
    const a = c - w / 2, b = c + w / 2, z = at + out * 0.02;
    const bar = (mat, a0, a1, b0, b1, d = 0.1, off = 0) =>
      B.bx(mat, ...span(axis, a0, a1, z + out * off - d / 2, z + out * off + d / 2, b0, b1));
    bar(M.bronze, a, b, y0, y0 + 0.08); bar(M.bronze, a, b, y1 - 0.08, y1);
    bar(M.bronze, a, a + 0.08, y0, y1); bar(M.bronze, b - 0.08, b, y0, y1);
    const panes = Math.max(2, Math.round(w / 0.95));
    for (let i = 1; i < panes; i++) bar(M.bronze, a + i * w / panes - 0.025, a + i * w / panes + 0.025, y0, y1, 0.08);
    bar(M.bronze, a, b, y1 - 0.62, y1 - 0.57, 0.08);
    bar(M.glass, a + 0.05, b - 0.05, y0 + 0.05, y1 - 0.05, 0.012);
    bar(M.trim, a - 0.14, b + 0.14, y0 - 0.14, y0, 0.2, 0.17);          // stone sill
    bar(M.trim, a - 0.14, b + 0.14, y1, y1 + 0.24, 0.1, 0.13);          // lintel
    bar(M.wood, a, b, y0 - 0.02, y0 + 0.03, 0.22, -0.24);               // interior stool
    B.solid(...span(axis, a, b, at - 0.08, at + 0.08, y0, y1));
  }

  // ================= DOORS =================
  function registerDoor(group, localBox, apply) {
    const d = { group, t: 0, target: 0, pair: null, local: localBox, box: new THREE.Box3(), apply };
    group.userData.interactive = 'door';
    group.userData.toggle = () => {
      d.target = d.target ? 0 : 1;
      if (d.pair) d.pair.target = d.target;
    };
    group.traverse(o => { o.userData.interactive = 'door'; o.userData.doorRoot = group; });
    root.add(group); doors.push(d); B.solids.push(d.box);
    return d;
  }

  function doorLeaf(b, w, h, dir, style) {
    const x0 = Math.min(0, dir * w), x1 = Math.max(0, dir * w);
    if (style === 'glass') {
      b.bx(M.bronze, x0, 0, -0.03, x1, 0.22, 0.03); b.bx(M.bronze, x0, h - 0.1, -0.03, x1, h, 0.03);
      b.bx(M.bronze, x0, 0, -0.03, x0 + 0.09, h, 0.03); b.bx(M.bronze, x1 - 0.09, 0, -0.03, x1, h, 0.03);
      b.bx(M.glass, x0 + 0.08, 0.2, -0.006, x1 - 0.08, h - 0.08, 0.006);
    } else {
      const mat = style === 'wood' ? M.wood : M.liner;
      b.bx(mat, x0 + 0.01, 0.01, -0.025, x1 - 0.01, h - 0.01, 0.025);
      b.bx(M.steel, x0 + 0.04, 0.05, -0.032, x1 - 0.04, 0.3, 0.032);
      b.bx(M.glass, dir * w * 0.5 - 0.16, h * 0.62, -0.035, dir * w * 0.5 + 0.16, h * 0.82, 0.035);
    }
    for (const s of [-1, 1]) { // handles
      b.cyl(M.chrome, dir * (w - 0.14), 1.05, s * 0.08, 0.018, 0.34);
      b.cyl(M.chrome, dir * (w - 0.14), 1.18, s * 0.05, 0.012, 0.06, 'z');
    }
  }

  function swingDoor(axis, at, hinge, y, w, h, dir, angle, style) {
    const g = new THREE.Group(), pivot = new THREE.Group(), b = new Builder();
    g.position.set(axis === 'x' ? hinge : at, y, axis === 'x' ? at : hinge);
    g.rotation.y = axis === 'x' ? 0 : -Math.PI / 2;
    doorLeaf(b, w, h, dir, style); b.flush(pivot); g.add(pivot);
    const a0 = Math.min(hinge, hinge + dir * w), a1 = a0 + w;
    const box = new THREE.Box3().setFromArray((() => {
      const s = span(axis, a0, a1, at - 0.07, at + 0.07, y, y + h); return s;
    })());
    // For 'z' walls the group is turned -90deg, which maps local +X to world +Z
    return registerDoor(g, box, t => { pivot.rotation.y = angle * t; });
  }

  function slideDoor(x, z, y, w, h, travel) {
    const g = new THREE.Group(), leaf = new THREE.Group(), b = new Builder();
    b.bx(M.steel, -w / 2, 0.01, -0.03, w / 2, h, 0.03);
    for (let i = 0.4; i < h; i += 0.45) b.bx(M.liner, -w / 2 + 0.06, i, -0.04, w / 2 - 0.06, i + 0.06, 0.04);
    b.bx(M.yellow, -w / 2, 0.02, -0.045, w / 2, 0.2, 0.045);
    b.cyl(M.black, -Math.sign(travel) * (w / 2 - 0.12), 1.1, -0.09, 0.022, 0.5);
    b.flush(leaf); g.add(leaf); g.position.set(x, y, z);
    B.bx(M.bronze, x - w / 2 + Math.min(0, travel), y + h + 0.02, z - 0.06, x + w / 2 + Math.max(0, travel), y + h + 0.14, z + 0.06);
    const box = new THREE.Box3(V(x - w / 2, y, z - 0.07), V(x + w / 2, y + h, z + 0.07));
    return registerDoor(g, box, t => { leaf.position.x = travel * t; });
  }

  function rollDoor(c, z, y, w, h) {
    const g = new THREE.Group(), N = 12, sh = h / N, slats = [];
    for (let i = 0; i < N; i++) {
      const b = new Builder(), s = new THREE.Group();
      b.bx(M.slats, -w / 2, -sh / 2, -0.035, w / 2, sh / 2 - 0.004, 0.035);
      if (i === 0) {
        b.bx(M.rubber, -w / 2, -sh / 2, -0.06, w / 2, -sh / 2 + 0.07, 0.06);
        b.bx(M.black, -0.18, -0.02, -0.07, 0.18, 0.03, 0.07);
      }
      if (i === 8) for (const x of [-0.6, 0.6]) b.bx(M.autoGlass, x - 0.3, -0.07, -0.042, x + 0.3, 0.07, 0.042);
      b.flush(s); s.position.y = sh * (i + 0.5); g.add(s); slats.push(s);
    }
    const st = new Builder(); // push-button stations inside and out (still usable when open)
    for (const s of [-1, 1]) {
      st.rb(M.yellow, w / 2 + 0.3, 1.25, s * 0.22, 0.2, 0.34, 0.1);
      st.cyl(M.green, w / 2 + 0.3, 1.32, s * 0.28, 0.04, 0.03, 'z');
      st.cyl(M.red, w / 2 + 0.3, 1.18, s * 0.28, 0.04, 0.03, 'z');
    }
    st.flush(g); g.position.set(c, y, z);
    const box = new THREE.Box3(V(c - w / 2, y, z - 0.08), V(c + w / 2, y + h, z + 0.08));
    return registerDoor(g, box, t => slats.forEach((s, i) => {
      const py = sh * (i + 0.5) + t * (h - sh);
      s.visible = i === 0 || py < h;
      s.position.y = Math.min(py, h - sh / 2);
    }));
  }

  // ================= PICKABLE PROPS =================
  function prop(name, x, y, z, ry, mass, build) {
    const g = new THREE.Group(), b = new Builder();
    build(b); b.flush(g);
    g.position.set(x, y, z); g.rotation.y = ry; g.name = name;
    Object.assign(g.userData, { pickable: true, mass });
    g.traverse(o => { if (o !== g) { o.userData.pickable = true; o.userData.pickRoot = g; } });
    root.add(g); pickables.push(g);
    return g;
  }
  const parcel = (x, y, z, w, h, d, ry = R() * 0.5 - 0.25) =>
    prop('parcel', x, y, z, ry, 2, b => { b.rb(M.cardboard, 0, h / 2, 0, w, h, d, 0.015); b.bx(M.paper, -w * 0.2, h, -d * 0.2, w * 0.15, h + 0.004, d * 0.15); });
  const tub = (x, y, z, ry = 0) => prop('mailTub', x, y, z, ry, 3, b => {
    b.bx(M.white, -0.3, 0, -0.2, 0.3, 0.03, 0.2);
    for (const s of [-1, 1]) { b.bx(M.white, -0.32, 0.02, s * 0.2 - 0.012, 0.32, 0.27, s * 0.2 + 0.012); b.bx(M.white, s * 0.31 - 0.012, 0.02, -0.2, s * 0.31 + 0.012, 0.27, 0.2); }
    for (let i = 0; i < 16; i++) b.bx(i % 5 ? M.paper : M.cardboard, -0.27 + i * 0.033, 0.03, -0.14, -0.255 + i * 0.033, 0.22 + R() * 0.06, 0.14);
    b.bx(M.blue, -0.16, 0.12, 0.213, 0.16, 0.22, 0.216);
  });
  const cone = (x, y, z) => prop('cone', x, y, z, 0, 1.5, b => {
    b.rb(M.black, 0, 0.025, 0, 0.4, 0.05, 0.4);
    b.cyl(M.carRed, 0, 0.38, 0, 0.035, 0.66, 'y', 16, 0.15);
    b.cyl(M.white, 0, 0.42, 0, 0.076, 0.13, 'y', 16, 0.098);
  });
  const extinguisher = (x, y, z) => prop('extinguisher', x, y, z, 0, 6, b => {
    b.cyl(M.red, 0, 0.26, 0, 0.09, 0.5); b.cyl(M.red, 0, 0.54, 0, 0.04, 0.07, 'y', 14, 0.09);
    b.cyl(M.chrome, 0, 0.6, 0, 0.03, 0.06); b.bx(M.black, -0.02, 0.62, -0.015, 0.13, 0.65, 0.015);
    b.beam(M.rubber, V(0, 0.6, 0.03), V(0.1, 0.25, 0.08), 0.012); b.bx(M.paper, -0.05, 0.22, 0.086, 0.05, 0.36, 0.094);
  });
  const chair = (x, y, z, ry = 0) => prop('chair', x, y, z, ry, 7, b => {
    b.rb(M.fabric, 0, 0.48, 0, 0.5, 0.09, 0.48); b.rb(M.fabric, 0, 0.82, 0.23, 0.46, 0.48, 0.07);
    for (const sx of [-0.2, 0.2]) {
      for (const sz of [-0.19, 0.19]) b.cyl(M.chrome, sx, 0.22, sz, 0.018, 0.44);
      b.cyl(M.chrome, sx, 0.63, 0.23, 0.018, 0.3);
    }
  });
  const barrel = (x, y, z, mat) => prop('barrel', x, y, z, 0, 18, b => {
    b.cyl(mat, 0, 0.45, 0, 0.29, 0.9, 'y', 20);
    for (const h of [0.03, 0.3, 0.6, 0.88]) b.cyl(M.steel, 0, h, 0, 0.305, 0.035, 'y', 20);
  });
  const crate = (x, y, z, ry = 0) => prop('crate', x, y, z, ry, 10, b => {
    b.rb(M.wood, 0, 0.3, 0, 0.58, 0.58, 0.58);
    for (const s of [-0.28, 0.28]) for (const t of [-0.28, 0.28]) { b.bx(M.wood, s - 0.04, 0, t - 0.04, s + 0.04, 0.62, t + 0.04); }
  });
  const tool = (x, y, z) => prop('tapeGun', x, y, z, R() * 6, 0.6, b => {
    b.cyl(M.cardboard, 0, 0.08, 0, 0.07, 0.06, 'z'); b.bx(M.red, -0.02, 0.05, -0.035, 0.18, 0.09, 0.035);
    b.bx(M.black, 0.11, 0, -0.02, 0.16, 0.06, 0.02);
  });

  // =====================================================
  // 1) BRICK OFFICE / RETAIL WING  x[-30,4]  z[-4,12]
  // =====================================================
  const F = 0.15, PAR = 5.6, ROOF = 4.8;
  const win = (c, w) => ({ c, w, y0: 1.0, y1: 3.25, win: true });
  exteriorWall('x', 12, 1, -30.15, 4.15, PAR,
    [win(-24.5, 3.6), win(-15.5, 3.6), win(-9.2, 3.4), win(0.9, 3.6), { c: -4, w: 2.4, y0: F, y1: 2.85 }], M.brick, M.drywall, 3.8);
  exteriorWall('z', -30, -1, -3.85, 11.85, PAR, [win(-0.5, 2.4), win(5.8, 2.4), win(9.6, 2.4)], M.brick, M.drywall, 3.8);
  exteriorWall('z', 4, 1, -3.85, 11.85, PAR, [win(5.2, 2.4), win(9.2, 2.4)], M.brick, M.drywall, 3.8);
  exteriorWall('x', -4, -1, -30.15, -22.15, PAR, [win(-26, 2.4)], M.brick, M.drywall, 3.8);

  // Plinth, soldier course, cornice and coping
  const band = (mat, y0, y1, p) => {
    for (const [a, b] of [[-30.15 - p, -5.2], [-2.8, 4.15 + p]]) B.bx(mat, a, y0, 12.15, b, y1, 12.15 + p);
    B.bx(mat, -30.15 - p, y0, -4.15, -30.15, y1, 12.15);
    B.bx(mat, 4.15, y0, -4.15, 4.15 + p, y1, 12.15);
    B.bx(mat, -30.15, y0, -4.15 - p, -22.15, y1, -4.15);
  };
  band(M.concrete, 0, 0.45, 0.06);
  band(M.trim, 3.65, 3.82, 0.05);
  band(M.trim, 4.72, 4.9, 0.09);
  for (const [x0, z0, x1, z1] of [[-30.3, 11.75, 4.3, 12.3], [-30.3, -4.3, -29.7, 11.75], [3.7, -4, 4.3, 11.75], [-29.7, -4.3, -22.15, -3.7]])
    B.bx(M.trim, x0, PAR, z0, x1, PAR + 0.16, z1);
  for (let x = -29.8; x <= -7; x += 7.55) B.bx(M.brick, x - 0.3, 0.45, 12.15, x + 0.3, 4.72, 12.27); // pilasters

  // Floor, ceiling, roof deck
  B.bx(M.vinyl, -29.85, 0.02, -3.85, 3.85, F, 11.85);
  B.walk(-29.85, -3.85, 3.85, 11.85, F);
  B.bx(M.ceiling, -29.85, 3.8, -3.85, 3.85, 3.86, 11.85);
  B.bx(M.roof, -29.85, 4.55, -3.85, 3.85, ROOF, 11.85);
  B.walk(-29.85, -3.85, 3.85, 11.85, ROOF);
  B.walk(-5.2, 11.8, -2.8, 12.2, F);

  // Entrance portal (tall brick frame with stone cap, canopy and sign)
  for (const x of [-6, -2]) {
    B.block(M.brick, x - 0.42, 0, 12.15, x + 0.42, 6.2, 13.05);
    B.bx(M.concrete, x - 0.5, 0, 12.15, x + 0.5, 0.6, 13.12);
    B.bx(M.trim, x - 0.52, 6.2, 12.05, x + 0.52, 6.42, 13.16);
    B.rb(M.bronze, x, 2.55, 13.12, 0.2, 0.42, 0.14);
    B.rb(M.lampOut, x, 2.55, 13.2, 0.13, 0.3, 0.05);
  }
  B.bx(M.brick, -5.58, 3.45, 12.15, -2.42, 5.95, 12.85);
  B.bx(M.trim, -5.6, 5.95, 12.1, -2.4, 6.2, 12.98);
  B.bx(M.white, -6.6, 3.2, 12.15, -1.4, 3.42, 14.3);
  B.bx(M.blue, -6.62, 3.22, 14.3, -1.38, 3.4, 14.34);
  for (const x of [-6.2, -1.8]) B.beam(M.bronze, V(x, 4.5, 13.1), V(x, 3.45, 14.1), 0.025);
  for (const x of [-5, -3]) B.cyl(M.lampOut, x, 3.19, 13.6, 0.12, 0.03);

  const signPO = signMaterial(1024, 512, (c, w, h) => {
    c.fillStyle = '#12397c'; c.fillRect(0, 0, w, h);
    c.strokeStyle = '#fff'; c.lineWidth = 10; c.strokeRect(20, 20, w - 40, h - 40);
    c.lineWidth = 12; c.strokeRect(402, 60, 220, 130);
    c.beginPath(); c.moveTo(402, 60); c.lineTo(512, 145); c.lineTo(622, 60); c.stroke();
    c.fillStyle = '#fff'; c.textAlign = 'center'; c.font = 'bold 130px Arial'; c.fillText('POST OFFICE', w / 2, 340);
    c.fillStyle = '#e33'; c.fillRect(120, 375, w - 240, 14);
    c.fillStyle = '#fff'; c.font = 'bold 52px Arial'; c.fillText('MAIL SORTING CENTER', w / 2, 455);
  }, 0.25);
  B.plane(signPO, -4, 4.7, 12.86, 3.0, 1.5);

  swingDoor('x', 12, -5.2, F, 1.2, 2.7, 1, -1.65, 'glass').pair = null;
  swingDoor('x', 12, -2.8, F, 1.2, 2.7, -1, 1.65, 'glass');
  const [dl, dr] = doors.slice(-2); dl.pair = dr; dr.pair = dl;

  // Interior partitions
  const partition = (axis, at, from, to, openings) => {
    wallLayer(M.drywall, axis, at, 0.16, from, to, F, 3.8, openings);
    wallColliders(axis, at, 0.16, from, to, F, 3.8, openings);
  };
  partition('x', 3, -29.85, 3.85, [
    { c: -24.5, w: 1.1, y0: F, y1: 2.45 }, { c: -5, w: 10, y0: F, y1: 3.0 }, { c: 2.4, w: 1.2, y0: F, y1: 2.45 }]);
  partition('z', -12, 3.08, 11.85, [{ c: 7.5, w: 3, y0: F, y1: 2.9 }]);
  partition('z', -19, 3.08, 11.85, []);
  partition('z', -22, -3.85, 2.92, [{ c: 0, w: 1.1, y0: F, y1: 2.45 }]);
  swingDoor('x', 3, -25.05, F, 1.1, 2.28, 1, 1.6, 'wood');
  swingDoor('x', 3, 1.8, F, 1.2, 2.28, 1, 1.6, 'wood');
  swingDoor('z', -22, -0.55, F, 1.1, 2.28, 1, 1.6, 'wood');

  // ---- Retail lobby: service counter with 3 stations ----
  B.block(M.wood, -10, F, 2.75, 0, 1.2, 3.35);
  B.bx(M.steel, -10.05, 1.2, 2.65, 0.05, 1.27, 3.55);
  B.bx(M.blue, -10, 0.85, 3.35, 0, 1.05, 3.37);
  B.solid(-10, 1.2, 2.95, 0, 3.0, 3.05);
  for (let x = -10; x <= 0.01; x += 3.333) B.cyl(M.chrome, x, 2.1, 3.0, 0.035, 1.8);
  for (let i = 0; i < 3; i++) {
    const x = -8.33 + i * 3.333;
    B.bx(M.glass, x - 1.3, 1.75, 2.99, x + 1.3, 2.8, 3.01);
    B.rb(M.black, x - 0.5, 1.55, 2.82, 0.55, 0.36, 0.05); B.plane(M.screen, x - 0.5, 1.55, 2.79, 0.5, 0.31, Math.PI);
    B.cyl(M.black, x - 0.5, 1.32, 2.83, 0.03, 0.12);
    B.rb(M.steel, x + 0.4, 1.33, 3.05, 0.45, 0.11, 0.4); B.rb(M.black, x + 0.95, 1.33, 3.35, 0.14, 0.12, 0.2);
    const num = signMaterial(128, 128, c => { c.fillStyle = '#12397c'; c.fillRect(0, 0, 128, 128); c.fillStyle = '#fff'; c.font = 'bold 90px Arial'; c.textAlign = 'center'; c.fillText(i + 1, 64, 96); });
    B.plane(num, x, 2.95, 3.09, 0.34, 0.34);
    chair(x, F, 1.9, 0);
    parcel(x + 0.3, F, 2.35, 0.4, 0.3, 0.35);
  }
  const banner = signMaterial(1024, 128, c => { c.fillStyle = '#f4f1e6'; c.fillRect(0, 0, 1024, 128); c.fillStyle = '#12397c'; c.font = 'bold 72px Arial'; c.textAlign = 'center'; c.fillText('STAMPS  •  PARCELS  •  PASSPORTS', 512, 88); });
  B.plane(banner, -5, 3.38, 3.09, 8, 0.6);
  // Queue stanchions
  for (let x = -8; x <= -1; x += 1.75) {
    B.cyl(M.chrome, x, F + 0.5, 6, 0.035, 1); B.cyl(M.black, x, F + 0.02, 6, 0.18, 0.04);
    if (x < -2) B.beam(M.blue, V(x, 1.08, 6), V(x + 1.75, 1.08, 6), 0.025);
  }
  B.solid(-8, F, 5.95, -1, 1.15, 6.05);
  // Writing table, supply rack, mats
  B.block(M.wood, -11.6, 1.05, 9.4, -10.8, 1.13, 11);
  for (const z of [9.5, 10.9]) B.cyl(M.steel, -11.2, 0.6, z, 0.04, 0.9);
  B.bx(M.paper, -11.4, 1.13, 9.8, -11.1, 1.16, 10.1);
  B.block(M.steel, 3.2, F, 4, 3.8, 0.3, 6.8);
  for (let s = 0; s < 4; s++) {
    B.bx(M.steel, 3.3, 0.5 + s * 0.5, 4, 3.8, 0.54 + s * 0.5, 6.8);
    for (let i = 0; i < 6; i++) B.rb(i % 2 ? M.white : M.cardboard, 3.55, 0.68 + s * 0.5, 4.3 + i * 0.45, 0.38, 0.28, 0.36);
  }
  B.bx(M.rubber, -5.3, F, 9.9, -2.7, F + 0.015, 11.7);

  // ---- PO Box room ----
  B.block(M.poBox, -18.92, 0.6, 3.6, -18.6, 2.4, 11.4);
  B.block(M.poBox, -18.3, 0.6, 3.08, -12.6, 2.4, 3.4);
  B.bx(M.wood, -18.94, F, 3.6, -18.62, 0.6, 11.4); B.bx(M.wood, -18.3, F, 3.08, -12.6, 0.6, 3.38);
  B.block(M.wood, -16.4, 0.95, 7, -14.6, 1.03, 8);
  for (const x of [-16.2, -14.8]) B.cyl(M.steel, x, 0.55, 7.5, 0.05, 0.8);

  // ---- Postmaster office ----
  B.block(M.wood, -26.5, 0.85, 7.6, -23.8, 0.93, 8.8);
  for (const x of [-26.4, -23.9]) B.bx(M.wood, x - 0.05, F, 7.7, x + 0.05, 0.85, 8.7);
  B.rb(M.black, -25.4, 1.25, 8.0, 0.65, 0.4, 0.05); B.plane(M.screen, -25.4, 1.25, 8.03, 0.6, 0.35);
  B.cyl(M.black, -25.4, 1.0, 8.0, 0.03, 0.15); B.rb(M.black, -25.4, 0.95, 8.4, 0.45, 0.03, 0.16);
  chair(-25.2, F, 9.4, 0); chair(-24.8, F, 6.6, Math.PI);
  for (let i = 0; i < 4; i++) {
    const x = -29.6 + i * 0.6;
    B.block(M.liner, x, F, 3.1, x + 0.55, 1.55, 3.75);
    for (let j = 0; j < 4; j++) B.bx(M.chrome, x + 0.15, 0.4 + j * 0.34, 3.75, x + 0.4, 0.43 + j * 0.34, 3.79);
  }
  B.block(M.bronze, -20, F, 3.1, -19.1, 1.3, 3.9); B.cyl(M.chrome, -19.55, 0.8, 3.93, 0.14, 0.05, 'z');
  B.cyl(M.chrome, -20.2, 1.35, 11.3, 0.025, 2.4); B.bx(M.red, -20.18, 1.7, 11.28, -19.3, 2.5, 11.31); B.bx(M.blue, -20.18, 2.1, 11.31, -19.75, 2.5, 11.32);

  // ---- Break room & lockers ----
  for (let i = 0; i < 10; i++) {
    const z = -3.6 + i * 0.5;
    if (z > 1.8) break;
    B.block(M.blue, -29.85, F, z, -29.3, 2.1, z + 0.48);
    for (let j = 0; j < 4; j++) B.bx(M.black, -29.3, 1.75 + j * 0.06, z + 0.1, -29.29, 1.77 + j * 0.06, z + 0.38);
    B.bx(M.chrome, -29.3, 1.1, z + 0.38, -29.26, 1.25, z + 0.42);
  }
  B.cyl(M.wood, -25.8, 0.9, -0.6, 0.75, 0.05, 'y', 24); B.cyl(M.steel, -25.8, 0.52, -0.6, 0.06, 0.75);
  B.solid(-26.4, F, -1.2, -25.2, 0.92, 0);
  chair(-25.8, F, 0.5, 0); chair(-25.8, F, -1.7, Math.PI); chair(-26.9, F, -0.6, -Math.PI / 2);
  B.block(M.red, -23.2, F, 1.9, -22.1, 2.2, 2.9); B.bx(M.glass, -23.1, 0.8, 1.87, -22.45, 2.05, 1.89);
  B.bx(M.lampIn, -23.05, 2.08, 1.88, -22.2, 2.15, 1.9);
  B.block(M.white, -22.9, F, -3.8, -22.1, 1.95, -3.05); B.bx(M.chrome, -22.85, 1.0, -3.05, -22.81, 1.6, -3.01);
  B.block(M.wood, -25.2, F, -3.8, -23.1, 1.05, -3.2); B.bx(M.steel, -25.25, 1.05, -3.85, -23.05, 1.1, -3.15);
  B.rb(M.black, -24.6, 1.3, -3.55, 0.3, 0.4, 0.3); B.rb(M.white, -23.6, 1.27, -3.5, 0.55, 0.33, 0.4);

  // ---- Carrier workroom: pigeonhole sorting cases ----
  function sortCase(x, z, ry) {
    B.at(x, F, z, ry, () => {
      B.bx(M.steel, -1, 0.85, -0.35, 1, 0.9, 0.35);
      for (const s of [-0.95, 0.95]) B.bx(M.steel, s - 0.03, 0, -0.3, s + 0.03, 0.85, 0.3);
      B.bx(M.liner, -1, 0.9, -0.35, 1, 2.0, -0.3);
      for (let i = 0; i <= 10; i++) B.bx(M.liner, -1 + i * 0.2 - 0.008, 0.9, -0.3, -1 + i * 0.2 + 0.008, 2.0, 0);
      for (let j = 0; j <= 5; j++) B.bx(M.liner, -1, 0.9 + j * 0.22 - 0.008, -0.3, 1, 0.9 + j * 0.22 + 0.008, 0);
      for (let i = 0; i < 45; i++) {
        const cx = -0.97 + (R() * 10 | 0) * 0.2, cy = 0.91 + (R() * 5 | 0) * 0.22;
        B.bx(R() < 0.7 ? M.paper : M.cardboard, cx, cy, -0.26, cx + 0.03 + R() * 0.1, cy + 0.14, -0.03);
      }
      B.solid(-1, 0, -0.35, 1, 2.0, 0.35);
    });
  }
  for (const x of [-19.5, -16.8, -5.8, -3]) sortCase(x, -3.4, 0);
  for (const x of [-19.5, -16.8, -5.8]) { tub(x - 0.4, F + 0.9, -3.3); chair(x, F, -2.3); }
  B.block(M.wood, -15, 0.9, -0.4, -12.8, 0.98, 0.7);
  for (const x of [-14.9, -12.9]) B.bx(M.steel, x - 0.04, F, -0.3, x + 0.04, 0.9, 0.6);
  tub(-14.5, 0.98, 0.1); parcel(-13.4, 0.98, 0.2, 0.45, 0.25, 0.35); tool(-13.9, 0.98, 0.45);
  extinguisher(-21.6, F, 2.4); extinguisher(3.4, F, 11.3);
  prop('trashCan', -0.8, F, 11.2, 0, 4, b => { b.cyl(M.steel, 0, 0.45, 0, 0.24, 0.9); b.cyl(M.black, 0, 0.93, 0, 0.26, 0.07); });

  // Stairs: office floor (0.15) -> sorting hall floor (1.2)
  for (let i = 0; i < 5; i++) {
    const top = F + 0.175 * (i + 1), z1 = -3.85 + (5 - i) * 0.32, z0 = z1 - 0.32;
    B.block(M.concrete, -11.5, F, z0, -9, top, z1);
    B.bx(M.yellow, -11.5, top, z1 - 0.06, -9, top + 0.006, z1);
    B.walk(-11.5, z0, -9, z1, top);
  }
  for (const x of [-11.55, -8.95]) {
    B.beam(M.yellow, V(x, 1.15, -2.3), V(x, 2.15, -3.85), 0.035);
    B.cyl(M.yellow, x, 0.65, -2.3, 0.03, 1); B.cyl(M.yellow, x, 1.6, -3.75, 0.03, 1.1);
  }

  // =====================================================
  // 2) SORTING HALL  x[-22,30]  z[-28,-4]  floor y=1.2
  // =====================================================
  const H = 1.2, HT = 10.4, HC = 9.75;
  const dockX = [7, 11, 15, 19, 23, 27];
  const highWin = c => ({ c, w: 2.6, y0: 6.6, y1: 7.8, win: true });
  const frontOpenings = [
    { c: -10.25, w: 2.4, y0: H, y1: 3.6 }, { c: -2, w: 1.2, y0: ROOF, y1: 7.0 },
    ...dockX.map(c => ({ c, w: 2.8, y0: H, y1: 4.4 }))];
  exteriorWall('x', -4, 1, -22.15, 30.15, HT, frontOpenings, M.siding, M.liner, HC);
  exteriorWall('x', -28, -1, -22.15, 30.15, HT, [-16, -6, 4, 14, 24].map(highWin), M.siding, M.liner, HC);
  exteriorWall('z', -22, -1, -27.85, -4.15, HT, [highWin(-22), highWin(-14)], M.siding, M.liner, HC);
  exteriorWall('z', 30, 1, -27.85, -4.15, HT, [highWin(-22), highWin(-17), { c: -12, w: 1.2, y0: H, y1: 3.5 }], M.siding, M.liner, HC);
  // Drywall skin on the office side of the shared wall
  wallLayer(M.drywall, 'x', -3.84, 0.02, -21.9, 3.85, F, 3.8, frontOpenings.slice(0, 1));

  // Concrete plinth, coping, corner trims, downspouts
  B.bx(M.concrete, -22.22, 0, -28.22, 30.22, H, -28.15);
  B.bx(M.concrete, 30.15, 0, -28.15, 30.22, H, -4.15);
  B.bx(M.concrete, -22.22, 0, -28.15, -22.15, H, -4.15);
  for (const [x0, z0, x1, z1] of [[-22.3, -4.25, 30.3, -3.7], [-22.3, -28.3, 30.3, -27.75], [-22.3, -27.75, -21.75, -4.25], [29.75, -27.75, 30.3, -4.25]])
    B.bx(M.white, x0, HT, z0, x1, HT + 0.18, z1);
  for (const x of [-22.18, 30.18]) for (const z of [-28.18, -3.82]) B.bx(M.trim, x - 0.09, 0, z - 0.09, x + 0.09, HT, z + 0.09);
  for (const x of [-18, -4, 10, 22]) {
    B.cyl(M.white, x, 5, -28.28, 0.08, 10); B.rb(M.white, x, 10.1, -28.3, 0.34, 0.3, 0.26);
    B.beam(M.white, V(x, 0.15, -28.28), V(x, 0.05, -28.7), 0.08);
  }

  // Raised floor, roof, steel frame, ducts
  B.bx(M.hallFloor, -21.85, 0.02, -27.85, 29.85, H, -4.15);
  B.walk(-21.85, -27.85, 29.85, -4.15, H);
  B.bx(M.roof, -21.85, 9.8, -27.85, 29.85, 10.05, -4.15);
  for (let x = -18; x <= 28; x += 5.75) {
    B.bx(M.steel, x - 0.07, 9.62, -27.85, x + 0.07, 9.8, -4.15);
    B.bx(M.steel, x - 0.06, 8.85, -27.85, x + 0.06, 8.97, -4.15);
    for (let z = -27.85; z < -5; z += 2.37) {
      B.beam(M.steel, V(x, 8.92, z), V(x, 9.7, z + 1.18), 0.035, 6);
      B.beam(M.steel, V(x, 9.7, z + 1.18), V(x, 8.92, z + 2.37), 0.035, 6);
    }
  }
  for (const x of [-11, 4, 18]) for (const z of [-12, -20]) {
    B.bx(M.steel, x - 0.14, H, z - 0.03, x + 0.14, 9.8, z + 0.03);
    for (const s of [-0.15, 0.15]) B.bx(M.steel, x - 0.14, H, z + s - 0.02, x + 0.14, 9.8, z + s + 0.02);
    B.cyl(M.yellow, x, H + 0.55, z, 0.27, 1.1);
    B.solid(x - 0.27, H, z - 0.27, x + 0.27, 9.8, z + 0.27);
  }
  for (const z of [-9.5, -24.5]) {
    B.cyl(M.steel, 4, 8.35, z, 0.38, 48, 'x', 18);
    for (let x = -18; x <= 26; x += 4) { B.cyl(M.chrome, x, 8.35, z, 0.4, 0.07, 'x', 18); B.rb(M.white, x + 2, 7.95, z, 0.6, 0.1, 0.5); }
  }
  B.beam(M.red, V(-21.5, 9.3, -16), V(29.5, 9.3, -16), 0.06);
  for (let x = -20; x < 29; x += 3) B.cyl(M.chrome, x, 9.2, -16, 0.04, 0.12);

  // Painted floor safety lanes
  for (const z of [-7.9, -10.2, -13.8, -18.2]) B.bx(M.yellow, -12.5, H, z - 0.05, 29, H + 0.008, z + 0.05);

  // ---- Mezzanine (4.8) with control office ----
  B.bx(M.steel, -21.85, 4.6, -7.5, 3, ROOF - 0.04, -4.15);
  B.bx(M.wood, -21.85, ROOF - 0.04, -7.5, 3, ROOF, -4.15);
  B.walk(-21.85, -7.5, 3, -4.15, ROOF);
  B.walk(-2.6, -4.2, -1.4, -3.8, ROOF);
  for (const x of [-21.5, -15, -9, 2.8]) B.block(M.steel, x - 0.1, H, -7.45, x + 0.1, 4.6, -7.25);
  function rail(x0, z0, x1, z1, y) {
    const a = V(x0, y, z0), b = V(x1, y, z1), n = Math.max(1, Math.ceil(a.distanceTo(b) / 1.5));
    for (let i = 0; i <= n; i++) { const p = a.clone().lerp(b, i / n); B.cyl(M.yellow, p.x, y + 0.55, p.z, 0.03, 1.1); }
    for (const h of [0.55, 1.1]) B.beam(M.yellow, a.clone().setY(y + h), b.clone().setY(y + h), 0.033);
    B.bx(M.yellow, Math.min(x0, x1) - 0.02, y, Math.min(z0, z1) - 0.02, Math.max(x0, x1) + 0.02, y + 0.12, Math.max(z0, z1) + 0.02);
    B.solid(Math.min(x0, x1) - 0.03, y, Math.min(z0, z1) - 0.03, Math.max(x0, x1) + 0.03, y + 1.15, Math.max(z0, z1) + 0.03);
  }
  rail(-21.8, -7.5, -2.2, -7.5, ROOF); rail(-0.8, -7.5, 3, -7.5, ROOF); rail(3, -7.5, 3, -4.2, ROOF);
  rail(-2.2, -8.8, -0.8, -8.8, ROOF); rail(-0.8, -8.8, -0.8, -7.5, ROOF);

  // Steel stair, hall floor -> mezzanine
  for (let i = 0; i < 19; i++) {
    const top = H + 0.18 * (i + 1), x = -7.9 + i * 0.3;
    B.bx(M.steel, x, top - 0.05, -8.8, x + 0.31, top, -7.5);
    B.bx(M.yellow, x, top, -8.8, x + 0.05, top + 0.006, -7.5);
    B.solid(x, H, -8.8, x + 0.3, top, -7.5);
    B.solid(x, top, -8.86, x + 0.3, top + 1, -8.8);
    B.walk(x, -8.8, x + 0.3, -7.5, top);
    if (i % 3 === 0) B.cyl(M.yellow, x + 0.15, top + 0.5, -8.8, 0.025, 1);
  }
  for (const z of [-8.82, -7.52]) B.beam(M.bronze, V(-7.9, H + 0.05, z), V(-2.2, ROOF - 0.15, z), 0.09);
  B.beam(M.yellow, V(-7.75, H + 1.18, -8.8), V(-2.2, ROOF + 1.1, -8.8), 0.035);
  B.bx(M.steel, -2.2, ROOF - 0.12, -8.8, -0.8, ROOF, -7.5);
  B.solid(-2.2, H, -8.8, -0.8, ROOF - 0.1, -7.5);
  B.walk(-2.2, -8.8, -0.8, -7.5, ROOF);

  for (const x of [-18.5, -15.5, -12.5]) {
    B.block(M.liner, x - 1.1, ROOF + 0.75, -5.1, x + 1.1, ROOF + 0.82, -4.2);
    for (const s of [-1, 1]) B.bx(M.steel, x + s - 0.04, ROOF, -5, x + s + 0.04, ROOF + 0.75, -4.3);
    for (const dx of [-0.5, 0.5]) { B.rb(M.black, x + dx, ROOF + 1.2, -4.4, 0.85, 0.52, 0.06); B.plane(M.screen, x + dx, ROOF + 1.2, -4.44, 0.8, 0.47, Math.PI); }
    B.rb(M.black, x, ROOF + 0.84, -4.85, 0.5, 0.03, 0.18);
    chair(x, ROOF, -5.8, Math.PI);
  }
  crate(-20.8, ROOF, -4.7); extinguisher(-4, ROOF, -4.4);

  // ---- Roller conveyors with travelling parcels ----
  const belt = [];
  for (const z of [-16, -23]) {
    const x0 = -4, x1 = 24, y = H + 0.85;
    for (const s of [-0.6, 0.6]) B.bx(M.blue, x0, y - 0.12, z + s - 0.04, x1, y + 0.08, z + s + 0.04);
    for (let x = x0 + 0.1; x < x1; x += 0.24) B.cyl(M.chrome, x, y - 0.05, z, 0.05, 1.14, 'z', 10);
    for (let x = x0 + 0.3; x <= x1; x += 2.5) for (const s of [-0.55, 0.55]) B.bx(M.steel, x - 0.04, H, z + s - 0.04, x + 0.04, y - 0.1, z + s + 0.04);
    B.solid(x0, H, z - 0.65, x1, y + 0.1, z + 0.65);
    B.block(M.liner, x1, H, z - 0.9, x1 + 1.6, H + 2.1, z + 0.9);
    B.bx(M.black, x1 - 0.02, y, z - 0.55, x1, y + 0.6, z + 0.55);
    B.rb(M.red, x1 + 0.8, H + 2.2, z, 0.16, 0.18, 0.16);
    for (let i = 0; i < 12; i++) {
      const w = 0.3 + R() * 0.45, h = 0.15 + R() * 0.3, d = 0.3 + R() * 0.45;
      const g = new THREE.BoxGeometry(w, h, d); projectUV(g, [0.6, 0.6]);
      const p = new THREE.Mesh(g, M.cardboard);
      p.position.set(x0 + 0.5 + i * 2.25, y + h / 2, z); p.rotation.y = R() * 0.3 - 0.15;
      p.castShadow = true; root.add(p); belt.push(p);
    }
  }
  animators.push(dt => belt.forEach(p => { p.position.x += dt * 0.7; if (p.position.x > 23.6) p.position.x = -3.6; }));

  // ---- Automated letter sorter with stacker bins ----
  B.block(M.liner, -20.5, H, -23.6, -11.5, H + 1.55, -22);
  B.bx(M.blue, -20.52, H + 1.55, -23.62, -11.48, H + 1.75, -21.98);
  for (let x = -20.2; x < -13.5; x += 0.55) for (let j = 0; j < 3; j++) {
    B.bx(M.black, x, H + 0.3 + j * 0.4, -22, x + 0.45, H + 0.6 + j * 0.4, -21.96);
    B.bx(M.paper, x + 0.06, H + 0.31 + j * 0.4, -21.96, x + 0.36, H + 0.43 + j * 0.4, -21.93);
  }
  B.rb(M.black, -12.5, H + 2.15, -22.3, 0.9, 0.6, 0.12); B.plane(M.screen, -12.5, H + 2.15, -22.23, 0.82, 0.52);
  B.cyl(M.green, -13.3, H + 1.85, -22.2, 0.08, 0.15); B.cyl(M.red, -11.7, H + 1.2, -21.96, 0.07, 0.06, 'z');

  // ---- Pallet racking along the back wall ----
  for (let x = -20; x < 26; x += 3.2) {
    for (const px of [x, x + 3.1]) for (const z of [-27.7, -26.6]) B.bx(M.blue, px - 0.05, H, z - 0.05, px + 0.05, H + 4.6, z + 0.05);
    for (const y of [0.15, 1.6, 3.05, 4.5]) {
      for (const z of [-27.7, -26.6]) B.bx(M.yellow, x, H + y - 0.1, z - 0.04, x + 3.1, H + y, z + 0.04);
      B.bx(M.steel, x, H + y, -27.7, x + 3.1, H + y + 0.03, -26.6);
      if (y < 4) for (let i = 0; i < 4; i++) if (R() < 0.8) {
        const h = 0.4 + R() * 0.65;
        B.rb(M.cardboard, x + 0.45 + i * 0.73, H + y + 0.03 + h / 2, -27.15, 0.65, h, 0.8, 0.02);
      }
    }
    B.solid(x - 0.05, H, -27.75, x + 3.15, H + 4.6, -26.55);
  }

  // ---- Sorting tables, mail hampers, pallets, forklift ----
  for (const x of [-18, -14]) {
    B.block(M.steel, x - 1.3, H + 0.86, -16.6, x + 1.3, H + 0.92, -15.2);
    for (const s of [-1.2, 1.2]) for (const z of [-16.5, -15.3]) B.cyl(M.steel, x + s, H + 0.43, z, 0.035, 0.86);
    tub(x - 0.7, H + 0.92, -15.9); tub(x + 0.2, H + 0.92, -15.8, 0.2);
    parcel(x + 0.9, H + 0.92, -16, 0.4, 0.3, 0.3); tool(x, H + 0.92, -15.4);
  }
  function hamper(x, z, ry) {
    B.at(x, H, z, ry, () => {
      for (const s of [-0.5, 0.5]) for (const t of [-0.35, 0.35]) {
        B.cyl(M.rubber, s, 0.1, t, 0.1, 0.07, 'z'); B.cyl(M.steel, s * 1.08, 0.85, t * 1.1, 0.02, 1.3);
      }
      B.bx(M.steel, -0.56, 0.2, -0.4, 0.56, 0.26, 0.4);
      for (let y = 0.55; y < 1.55; y += 0.32) for (const s of [-1, 1]) {
        B.bx(M.steel, -0.54, y, s * 0.385 - 0.012, 0.54, y + 0.025, s * 0.385 + 0.012);
        B.bx(M.steel, s * 0.54 - 0.012, y, -0.385, s * 0.54 + 0.012, y + 0.025, 0.385);
      }
      for (let i = 0; i < 9; i++) B.rb(i % 3 ? M.cardboard : M.white, R() * 0.6 - 0.3, 0.4 + i * 0.09, R() * 0.3 - 0.15, 0.4, 0.24, 0.35);
      B.solid(-0.6, 0, -0.42, 0.6, 1.5, 0.42);
    });
  }
  [[-8, -19, 0.1], [-6.5, -19.2, 0], [9, -6.5, 1.5], [21, -9.3, 0.05], [26.5, -19.5, 1.6]].forEach(a => hamper(...a));
  for (const [x, z] of [[-4, -11.5], [12.5, -19.5], [27, -8]]) {
    for (let i = 0; i < 6; i++) B.bx(M.wood, x - 0.65 + i * 0.23, H + 0.11, z - 0.6, x - 0.47 + i * 0.23, H + 0.15, z + 0.6);
    for (const s of [-0.55, 0, 0.55]) B.bx(M.wood, x - 0.65, H, z + s - 0.05, x + 0.7, H + 0.11, z + s + 0.05);
    B.solid(x - 0.65, H, z - 0.6, x + 0.7, H + 0.15, z + 0.6);
    for (const [dx, dz] of [[-0.3, -0.25], [0.33, -0.2], [0, 0.3]]) parcel(x + dx, H + 0.15, z + dz, 0.55, 0.42, 0.45);
  }
  B.at(14, H, -12, 0.3, () => { // forklift
    B.rb(M.yellow, 0, 0.6, 0, 1.9, 0.7, 1.15, 0.12); B.rb(M.yellow, -0.75, 1.05, 0, 0.6, 0.45, 1.15, 0.12);
    for (const x of [-0.6, 0.65]) for (const z of [-0.55, 0.55]) { B.cyl(M.rubber, x, 0.3, z, 0.3, 0.26, 'z', 18); B.cyl(M.steel, x, 0.3, z * 1.26, 0.13, 0.03, 'z'); }
    for (const x of [-0.45, 0.6]) for (const z of [-0.5, 0.5]) B.cyl(M.black, x, 1.55, z, 0.035, 1.3);
    B.rb(M.black, 0.08, 2.22, 0, 1.25, 0.07, 1.15);
    B.rb(M.black, -0.3, 1.15, 0, 0.4, 0.15, 0.45); B.beam(M.black, V(0.55, 0.9, 0), V(0.3, 1.35, 0), 0.04);
    for (const z of [-0.4, 0.4]) { B.bx(M.steel, 1.0, 0.1, z - 0.05, 1.1, 2.6, z + 0.05); B.bx(M.steel, 1.1, 0.08, z - 0.07, 2.25, 0.13, z + 0.07); }
    B.bx(M.black, 1.08, 0.55, -0.55, 1.14, 0.7, 0.55);
    B.cyl(M.beacon, -0.3, 2.33, 0, 0.08, 0.14);
    B.solid(-1.05, 0, -0.7, 2.25, 2.3, 0.7);
  });
  [[5, -6, M.blue], [5.8, -6.5, M.blue], [-21, -10, M.red]].forEach(([x, z, m]) => barrel(x, H, z, m));
  crate(-21, H, -12); crate(-21, H + 0.62, -12, 0.3); crate(-20.2, H, -11.4, 0.6);
  cone(12.6, H, -10.5); cone(15.6, H, -10.8);
  extinguisher(29.5, H, -10.5); extinguisher(-21.5, H, -18); extinguisher(3.5, H, -27.4);

  // ---- Time clock & lockers under the mezzanine ----
  for (let i = 0; i < 9; i++) {
    const x = -21.5 + i * 0.55;
    B.block(M.liner, x, H, -4.75, x + 0.52, H + 2, -4.2);
    B.bx(M.chrome, x + 0.4, H + 1, -4.79, x + 0.45, H + 1.15, -4.75);
    for (let j = 0; j < 3; j++) B.bx(M.black, x + 0.1, H + 1.65 + j * 0.07, -4.76, x + 0.42, H + 1.68 + j * 0.07, -4.75);
  }
  B.rb(M.black, -7.8, H + 1.4, -4.25, 0.35, 0.45, 0.12); B.plane(M.screen, -7.8, H + 1.47, -4.32, 0.25, 0.16, Math.PI);

  // ---- Stair doorway sliding doors (hall side) ----
  B.walk(-11.45, -4.2, -9.05, -3.83, H);
  const sl = slideDoor(-10.85, -4.22, H, 1.2, 2.4, -1.2), sr = slideDoor(-9.65, -4.22, H, 1.2, 2.4, 1.2);
  sl.pair = sr; sr.pair = sl;

  // Roof-deck door and east personnel door
  swingDoor('x', -4, -2.6, ROOF, 1.2, 2.2, 1, -1.7, 'metal');
  swingDoor('z', 30, -12.6, H, 1.2, 2.3, 1, 1.6, 'metal');
  B.walk(29.8, -12.6, 30.2, -11.4, H);
  B.block(M.concrete, 30.22, 0, -13, 31.7, H, -11); B.walk(30.15, -13, 31.7, -11, H);
  for (let i = 0; i < 6; i++) {
    const top = H - 0.17 * (i + 1), z = -11 + i * 0.3;
    B.block(M.concrete, 30.22, 0, z, 31.7, top, z + 0.3); B.walk(30.15, z, 31.7, z + 0.3, top);
  }
  rail(31.7, -13, 31.7, -11, H); rail(30.2, -13, 31.7, -13, H);
  B.beam(M.yellow, V(31.7, H + 1.1, -11), V(31.7, 1.2, -9.2), 0.033);

  // =====================================================
  // 3) LOADING DOCKS, CANOPY, TRAILERS
  // =====================================================
  dockX.forEach((c, i) => {
    rollDoor(c, -4, H, 2.8, 3.2);
    B.walk(c - 1.4, -4.2, c + 1.4, -3.8, H);
    for (const s of [-1.5, 1.5]) {
      B.bx(M.yellow, c + s - 0.08, H, -3.85, c + s + 0.08, 4.5, -3.74);
      B.bx(M.rubber, c + s - 0.16, 0.65, -3.85, c + s + 0.16, 1.18, -3.68);
    }
    B.bx(M.rubber, c - 1.65, 4.4, -3.85, c + 1.65, 4.72, -3.55);
    const num = signMaterial(128, 128, x => { x.fillStyle = '#eee'; x.fillRect(0, 0, 128, 128); x.fillStyle = '#111'; x.font = 'bold 80px Arial'; x.textAlign = 'center'; x.fillText(i + 1, 64, 92); });
    B.plane(num, c, 4.98, -3.83, 0.5, 0.5);
    B.cyl(M.lampOut, c, 5.14, -2.5, 0.16, 0.05);
    B.rb(M.black, c + 1.75, 2.9, -3.8, 0.14, 0.34, 0.1); B.cyl(M.green, c + 1.75, 2.82, -3.73, 0.05, 0.03, 'z');
  });
  B.bx(M.white, 4.6, 5.22, -3.85, 30.2, 5.4, -1.4);
  B.bx(M.trim, 4.6, 5.16, -1.4, 30.2, 5.46, -1.3);
  for (let x = 5; x <= 30; x += 4) B.beam(M.bronze, V(x, 6.7, -3.84), V(x, 5.4, -1.6), 0.03);

  function wheels(z, halfW) {
    for (const x of [-halfW, halfW]) {
      B.cyl(M.rubber, x, 0.52, z, 0.52, 0.38, 'x', 22); B.cyl(M.chrome, x * 1.17, 0.52, z, 0.24, 0.05, 'x', 16);
    }
  }
  function trailer(x, tractor) {
    B.at(x, 0, -3.66, 0, () => {
      B.bx(M.wood, -1.25, 1.05, 0, 1.25, H, 11.8); B.walk(-1.25, -0.2, 1.25, 11.8, H);
      for (const s of [-1.3, 1.3]) {
        B.bx(M.white, s - 0.05, 1.05, 0, s + 0.05, 4.05, 11.85); B.solid(s - 0.06, 0, 0, s + 0.06, 4.05, 11.85);
        for (let z = 0.3; z < 11.8; z += 0.62) B.bx(M.steel, s * 1.04 - 0.008, 1.2, z, s * 1.04 + 0.008, 3.9, z + 0.04);
        B.bx(M.blue, s * 1.042 - 0.008, 2.3, 0.2, s * 1.042 + 0.008, 2.65, 11.6);
        B.bx(M.red, s * 1.044 - 0.008, 2.14, 0.2, s * 1.044 + 0.008, 2.24, 11.6);
        B.bx(M.steel, s - 0.07, 0.98, 0, s + 0.07, 1.12, 11.85);
      }
      B.block(M.white, -1.35, 1.05, 11.8, 1.35, 4.05, 11.92);
      B.bx(M.white, -1.36, 4.0, 0, 1.36, 4.12, 11.92);
      for (const z of [1.4, 2.75]) wheels(z, 1.05);
      for (const s of [-0.8, 0.8]) { B.cyl(M.steel, s, 0.55, 9.2, 0.07, 1); B.bx(M.steel, s - 0.2, 0, 9, s + 0.2, 0.08, 9.4); }
      B.solid(-1.3, 0, 0.8, 1.3, 1.0, 3.4);
      if (tractor) {
        B.rb(M.white, 0, 2.05, 13.35, 2.5, 2.2, 1.9, 0.3); B.rb(M.white, 0, 1.55, 14.75, 2.2, 1.2, 1.2, 0.25);
        B.bx(M.autoGlass, -1.05, 2.25, 14.26, 1.05, 2.95, 14.32);
        for (const s of [-1.26, 1.26]) B.bx(M.autoGlass, s - 0.015, 2.2, 13.2, s + 0.015, 2.9, 14.1);
        B.bx(M.chrome, -1.2, 0.6, 15.25, 1.2, 0.95, 15.45); B.bx(M.black, -0.7, 1.2, 15.33, 0.7, 1.95, 15.37);
        for (const s of [-0.8, 0.8]) B.cyl(M.lampOut, s, 1.3, 15.36, 0.13, 0.04, 'z');
        B.bx(M.black, -0.9, 0.75, 11, 0.9, 1.0, 14.8);
        for (const z of [11.2, 14.4]) wheels(z, 1.05);
        B.solid(-1.3, 0, 12, 1.3, 3.2, 15.45);
      }
      for (let i = 0; i < 7; i++) B.rb(M.cardboard, i % 2 ? 0.75 : -0.7, H + 0.35, 11.3 - i * 0.45, 0.8, 0.7, 0.6, 0.02);
    });
  }
  trailer(11, true); trailer(19, false);
  cone(9, 0, 7); cone(13.2, 0, 7.5); cone(21, 0, 8.8); cone(5.4, 0, -2.4);

  // =====================================================
  // 4) ROOF EQUIPMENT, VENTS, PIPES, WALL FIXTURES
  // =====================================================
  function hvac(x, y, z, w, d) {
    B.bx(M.steel, x - w / 2, y, z - d / 2, x + w / 2, y + 0.18, z + d / 2);
    B.rb(M.liner, x, y + 0.75, z, w * 0.94, 1.15, d * 0.94, 0.08);
    for (let i = 0; i < 9; i++) B.bx(M.bronze, x - w * 0.42, y + 0.35 + i * 0.09, z + d * 0.47, x + w * 0.05, y + 0.39 + i * 0.09, z + d * 0.48);
    for (const s of w > 2 ? [-w * 0.23, w * 0.23] : [0]) {
      B.cyl(M.black, x + s, y + 1.35, z, Math.min(w, d) * 0.25, 0.08, 'y', 20);
      for (let a = 0; a < 3; a++) B.beam(M.chrome, V(x + s + Math.cos(a) * 0.32, y + 1.42, z + Math.sin(a) * 0.32), V(x + s - Math.cos(a) * 0.32, y + 1.42, z - Math.sin(a) * 0.32), 0.012);
    }
    B.solid(x - w / 2, y, z - d / 2, x + w / 2, y + 1.45, z + d / 2);
  }
  [[-25, 7, 2.6, 1.8], [-19, 2, 2, 1.6], [-13, 7.5, 2.6, 1.8], [-7, 1, 1.6, 1.4], [-0.5, 6, 2, 1.6]].forEach(([x, z, w, d]) => hvac(x, ROOF, z, w, d));
  [[-15, -20], [-4, -11], [9, -22], [21, -12]].forEach(([x, z]) => hvac(x, 10.05, z, 3.2, 2.2));
  for (let x = -18; x <= 26; x += 5.5) {
    B.cyl(M.steel, x, 10.35, -16, 0.22, 0.6); B.cyl(M.chrome, x, 10.78, -16, 0.08, 0.28, 'y', 16, 0.45);
    B.rb(M.white, x + 2, 10.2, -25, 1.4, 0.3, 1.4, 0.12);
  }
  for (const x of [-27, -21.5, -4, 1.5]) B.cyl(M.steel, x, 5.05, -1.5, 0.09, 0.5);
  B.beam(M.steel, V(-25, ROOF + 0.3, 5.9), V(-19, ROOF + 0.3, 5.9), 0.06);
  B.beam(M.steel, V(-19, ROOF + 0.3, 5.9), V(-19, ROOF + 0.3, 2.8), 0.06);
  // Roof ladder on the hall, antenna and beacon
  for (const z of [-20.6, -20]) B.cyl(M.steel, -22.38, 6, z, 0.035, 10);
  for (let y = 1.4; y < 11; y += 0.3) B.beam(M.steel, V(-22.38, y, -20.6), V(-22.38, y, -20), 0.018);
  B.cyl(M.steel, 27, 11.55, -26, 0.05, 3); B.cyl(M.beacon, 27, 13.15, -26, 0.12, 0.2);
  // Wall packs
  const packs = [[-18, 6, -28.22, 0], [2, 6, -28.22, 0], [22, 6, -28.22, 0], [30.22, 6, -20, 1], [30.22, 4.3, -12, 1], [-22.22, 6, -16, 1]];
  for (const [x, y, z, side] of packs) {
    B.rb(M.bronze, x, y, z, side ? 0.2 : 0.55, 0.3, side ? 0.55 : 0.2);
    B.bx(M.lampOut, x - (side ? 0.12 : 0.22), y - 0.17, z - (side ? 0.22 : 0.12), x + (side ? 0.12 : 0.22), y - 0.14, z + (side ? 0.22 : 0.12));
  }
  // Electric meters, conduit, gas pipe
  for (let i = 0; i < 3; i++) {
    B.rb(M.liner, -30.24, 1.5, 0.9 + i * 0.6, 0.16, 0.6, 0.45); B.cyl(M.chrome, -30.34, 1.6, 0.9 + i * 0.6, 0.13, 0.08, 'x');
    B.cyl(M.steel, -30.22, 3.2, 0.9 + i * 0.6, 0.03, 2.8);
  }
  B.beam(M.yellow, V(-30.25, 0.5, -3.5), V(-30.25, 0.5, 0.3), 0.05);

  // =====================================================
  // 5) SITE: paving, striping, landscaping, vehicles, props
  // =====================================================
  if (includeSite) {
    B.bx(M.asphalt, -42, -0.1, -36, 50, 0.02, 42);
    B.walk(-42, -36, 50, 42, 0.02);
    // Entrance walk and curbs
    B.bx(M.concrete, -31.5, 0.02, 12.15, 4.6, F, 15.2); B.walk(-31.5, 12.15, 4.6, 15.2, F);
    const stripe = (x0, z0, x1, z1) => B.bx(M.paintLine, x0, 0.02, z0, x1, 0.026, z1);
    for (let x = -28; x <= 20; x += 3) { stripe(x - 0.06, 18.4, x + 0.06, 23.6); stripe(x - 0.06, 30.4, x + 0.06, 35.8); }
    for (const x of dockX) for (const s of [-1.8, 1.8]) stripe(x + s - 0.05, -1, x + s + 0.05, 11);
    for (let z = -25.7; z <= 14; z += 3.8) stripe(33.5, z - 0.06, 40.5, z + 0.06);
    for (let z = -20; z < 34; z += 4) stripe(45.9, z, 46.1, z + 2);

    function shrub(x, z, r) {
      for (let i = 0; i < 4; i++) B.add(i % 2 ? M.leafA : M.leafB,
        new THREE.IcosahedronGeometry(r * (0.6 + R() * 0.4), 1).translate(x + (R() - 0.5) * r, r * 0.65, z + (R() - 0.5) * r));
    }
    function tree(x, z, s = 1) {
      B.cyl(M.bark, x, 1.3 * s, z, 0.1 * s, 2.6 * s, 'y', 9, 0.18 * s);
      for (let i = 0; i < 4; i++) B.beam(M.bark, V(x, 2 * s, z), V(x + (R() - 0.5) * 2 * s, 3.5 * s, z + (R() - 0.5) * 2 * s), 0.05 * s);
      for (let i = 0; i < 16; i++) {
        const a = R() * 6.28, d = R() * 1.4 * s;
        B.add(i % 2 ? M.leafA : M.leafB, new THREE.IcosahedronGeometry((0.5 + R() * 0.45) * s, 1)
          .translate(x + Math.cos(a) * d, (3 + R() * 2) * s, z + Math.sin(a) * d));
      }
      B.solid(x - 0.2, 0, z - 0.2, x + 0.2, 3 * s, z + 0.2);
    }
    function island(x0, z0, x1, z1) {
      B.bx(M.concrete, x0 - 0.18, 0, z0 - 0.18, x1 + 0.18, 0.14, z1 + 0.18);
      B.bx(M.mulch, x0, 0.14, z0, x1, 0.18, z1); B.walk(x0 - 0.18, z0 - 0.18, x1 + 0.18, z1 + 0.18, 0.18);
    }
    island(-31, 16, -29, 36); island(21, 18, 23, 36); island(-28, 37.4, -4, 39.4); island(3, 37.4, 20, 39.4);
    island(-28, 15.4, -10, 16.4);
    for (let x = -27; x <= -11; x += 1.4) shrub(x, 15.9, 0.45);
    for (let x = -26; x <= -6; x += 2.1) shrub(x, 38.4, 0.55);
    for (let x = 5; x <= 19; x += 2.1) shrub(x, 38.4, 0.55);
    for (const z of [18.5, 26, 33.5]) { tree(-30, z, 0.85); tree(22, z, 0.85); shrub(-30, z + 2.5, 0.5); shrub(22, z + 2.5, 0.5); }
    for (let x = -38; x <= 46; x += 7) tree(x + R() * 2, -33.5 + R(), 1.1 + R() * 0.3);
    for (let z = -26; z <= 36; z += 8) tree(-38.5, z + R() * 2, 1 + R() * 0.3);

    function wheel(x, z, r) {
      B.cyl(M.rubber, x, r, z, r, 0.26, 'z', 22); B.cyl(M.chrome, x, r, z + Math.sign(z) * 0.135, r * 0.55, 0.03, 'z', 14);
      B.cyl(M.black, x, r, z + Math.sign(z) * 0.155, r * 0.15, 0.03, 'z', 8);
    }
    function profile(mat, pts, width, bevel = 0.08) {
      const s = new THREE.Shape(pts.map(p => new THREE.Vector2(...p)));
      B.add(mat, new THREE.ExtrudeGeometry(s, { depth: width - bevel * 2, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2 })
        .translate(0, 0, -width / 2 + bevel));
    }
    function car(x, z, ry, paint) {
      B.at(x, 0.02, z, ry, () => {
        profile(paint, [[-2.2, 0.38], [2.2, 0.38], [2.25, 0.78], [1.95, 0.95], [0.95, 1.05], [-1.55, 1.08], [-2.2, 0.98]], 1.82, 0.14);
        profile(M.autoGlass, [[-1.55, 1.05], [1.0, 1.03], [0.3, 1.55], [-0.95, 1.57]], 1.66, 0.06);
        profile(paint, [[-1.0, 1.54], [0.34, 1.52], [0.1, 1.66], [-0.82, 1.67]], 1.62, 0.05);
        for (const s of [-0.82, 0.82]) { B.bx(paint, -0.36, 1.05, s - 0.02, -0.26, 1.56, s + 0.02); B.rb(paint, 0.85, 1.12, s * 1.22, 0.14, 0.14, 0.24); }
        for (const wx of [-1.38, 1.4]) for (const wz of [-0.82, 0.82]) wheel(wx, wz, 0.36);
        for (const s of [-0.6, 0.6]) { B.rb(M.lampOut, 2.3, 0.75, s, 0.05, 0.14, 0.34); B.rb(M.red, -2.3, 0.85, s, 0.05, 0.16, 0.34); }
        B.rb(M.black, 2.3, 0.55, 0, 0.08, 0.22, 0.8);
        B.solid(-2.3, 0, -0.95, 2.3, 1.65, 0.95);
      });
    }
    function mailVan(x, z, ry) {
      B.at(x, 0.02, z, ry, () => {
        profile(M.white, [[-2.6, 0.55], [2.35, 0.55], [2.55, 1.15], [2.15, 1.4], [1.65, 2.55], [1.3, 2.72], [-2.6, 2.72]], 2.15, 0.14);
        profile(M.autoGlass, [[2.19, 1.48], [2.24, 1.52], [1.78, 2.5], [1.72, 2.47]], 1.9, 0.02);
        for (const s of [-1.08, 1.08]) {
          B.bx(M.autoGlass, 0.75, 1.6, s - 0.012, 1.65, 2.35, s + 0.012);
          B.bx(M.blue, -2.55, 1.28, s * 1.008 - 0.008, 2.0, 1.46, s * 1.008 + 0.008);
          B.bx(M.red, -2.55, 1.18, s * 1.01 - 0.008, 2.0, 1.25, s * 1.01 + 0.008);
          B.bx(M.blue, -1.7, 1.7, s * 1.008 - 0.008, -0.4, 2.2, s * 1.008 + 0.008);
          B.bx(M.black, 0.55, 0.65, s * 1.006 - 0.006, 0.57, 2.45, s * 1.006 + 0.006);
          B.rb(M.black, 2.0, 1.75, s * 1.2, 0.1, 0.34, 0.16);
        }
        for (const wx of [-1.65, 1.6]) for (const wz of [-0.96, 0.96]) wheel(wx, wz, 0.42);
        B.rb(M.black, 2.55, 0.65, 0, 0.18, 0.25, 2.1); B.rb(M.black, -2.68, 0.6, 0, 0.18, 0.2, 2.1);
        for (const s of [-0.75, 0.75]) { B.rb(M.lampOut, 2.6, 0.98, s, 0.05, 0.16, 0.26); B.rb(M.red, -2.75, 1.3, s * 1.15, 0.04, 0.4, 0.12); }
        for (let y = 0.95; y < 2.5; y += 0.22) B.bx(M.steel, -2.76, y, -0.7, -2.74, y + 0.015, 0.7);
        B.solid(-2.8, 0, -1.2, 2.7, 2.75, 1.2);
      });
    }
    [[-26.5, M.carDark], [-20.5, M.carRed], [-11.5, M.white], [-2.5, M.carSilver], [9.5, M.carBlue], [15.5, M.carDark]]
      .forEach(([x, m]) => car(x, 21, Math.PI / 2, m));
    [[-23.5, M.carSilver], [-14.5, M.carDark], [0.5, M.white], [6.5, M.carRed], [18.5, M.carSilver]]
      .forEach(([x, m]) => car(x, 33, -Math.PI / 2, m));
    for (const z of [-23.8, -20, -16.2, -8.6, -4.8, -1, 6.6, 10.4]) mailVan(37, z, Math.PI);

    // Parking light poles
    for (const [x, z] of [[-18, 27], [10, 27], [43, 2], [32, 17]]) {
      B.cyl(M.concrete, x, 0.3, z, 0.3, 0.6); B.cyl(M.bronze, x, 3.8, z, 0.08, 6.6, 'y', 12, 0.13);
      B.bx(M.bronze, x - 0.9, 7.05, z - 0.05, x + 0.9, 7.15, z + 0.05);
      for (const s of [-0.9, 0.9]) { B.rb(M.bronze, x + s, 7.05, z, 0.55, 0.16, 0.34); B.bx(M.lampOut, x + s - 0.2, 6.95, z - 0.12, x + s + 0.2, 6.97, z + 0.12); }
      B.solid(x - 0.3, 0, z - 0.3, x + 0.3, 7, z + 0.3);
    }
    // Flagpole
    B.cyl(M.chrome, -13, 4.6, 14.4, 0.05, 9, 'y', 12, 0.09); B.cyl(M.yellow, -13, 9.18, 14.4, 0.11, 0.14);
    for (let i = 0; i < 7; i++) B.bx(i % 2 ? M.white : M.red, -12.93, 7.6 + i * 0.18, 14.39, -10.8, 7.78 + i * 0.18, 14.41);
    B.bx(M.blue, -12.93, 8.14, 14.37, -12.0, 8.86, 14.43);
    B.solid(-13.1, 0, 14.3, -12.9, 9, 14.5);
    // Blue collection boxes, bollards, bench
    for (const x of [1.2, 2.4]) {
      B.rb(M.blue, x, 0.88, 14.3, 0.72, 0.92, 0.68, 0.08); B.cyl(M.blue, x, 1.34, 14.3, 0.34, 0.72, 'x', 24);
      B.bx(M.black, x - 0.22, 1.42, 14.62, x + 0.22, 1.47, 14.66); B.bx(M.paper, x - 0.2, 0.9, 14.645, x + 0.2, 1.15, 14.655);
      for (const s of [-0.28, 0.28]) B.bx(M.blue, x + s - 0.05, F, 14.05, x + s + 0.05, 0.45, 14.55);
      B.solid(x - 0.38, F, 13.95, x + 0.38, 1.68, 14.68);
    }
    for (let x = -8.5; x <= 0.5; x += 1.5) if (x < -5.5 || x > -2.5) {
      B.cyl(M.yellow, x, 0.65, 14.9, 0.1, 1); B.cyl(M.yellow, x, 1.16, 14.9, 0.05, 0.08, 'y', 12, 0.1); B.solid(x - 0.1, 0, 14.8, x + 0.1, 1.2, 15);
    }
    for (let i = 0; i < 4; i++) B.bx(M.wood, -12, 0.58, 12.65 + i * 0.14, -10, 0.62, 12.76 + i * 0.14);
    for (let i = 0; i < 3; i++) B.bx(M.wood, -12, 0.75 + i * 0.15, 12.55, -10, 0.86 + i * 0.15, 12.6);
    for (const x of [-11.85, -10.15]) B.bx(M.bronze, x - 0.04, F, 12.52, x + 0.04, 0.58, 13.18);
    B.solid(-12, F, 12.5, -10, 1.2, 13.2);
    // Dumpsters
    for (const z of [-20, -16.8]) {
      profile_dumpster(-34.5, z);
    }
    function profile_dumpster(x, z) {
      B.block(M.green, x - 1.1, 0.25, z - 0.9, x + 1.1, 1.55, z + 0.9);
      for (let s = -0.9; s <= 0.9; s += 0.45) B.bx(M.green, x + s - 0.04, 0.3, z + 0.9, x + s + 0.04, 1.5, z + 0.95);
      for (const s of [-0.55, 0.55]) B.rb(M.black, x + s, 1.62, z, 1.06, 0.1, 1.9);
      for (const s of [-0.9, 0.9]) for (const t of [-0.7, 0.7]) B.cyl(M.rubber, x + s, 0.14, z + t, 0.13, 0.1, 'x');
    }
    // Propane tank and pad transformer
    B.cyl(M.white, -33, 1.05, -10, 0.65, 2.6, 'x', 24);
    for (const x of [-34.3, -31.7]) B.add(M.white, new THREE.SphereGeometry(0.65, 20, 12).translate(x, 1.05, -10));
    for (const x of [-34, -32]) B.bx(M.concrete, x - 0.2, 0, -10.5, x + 0.2, 0.5, -9.5);
    B.cyl(M.steel, -33, 1.78, -10, 0.16, 0.18); B.solid(-35, 0, -10.7, -31, 1.8, -9.3);
    B.bx(M.concrete, -35, 0, -5.4, -32.6, 0.2, -3.4); B.block(M.green, -34.7, 0.2, -5.1, -32.9, 1.6, -3.7);
    // Chain-link fence with barbed strands
    function fence(x0, z0, x1, z1) {
      const a = V(x0, 0, z0), b = V(x1, 0, z1), L = a.distanceTo(b), n = Math.ceil(L / 3);
      const mid = a.clone().lerp(b, 0.5), ry = Math.atan2(-(z1 - z0), x1 - x0);
      B.at(mid.x, 0, mid.z, ry, () => B.add(M.chainLink, new THREE.PlaneGeometry(L, 2.2).translate(0, 1.15, 0)));
      for (let i = 0; i <= n; i++) { const p = a.clone().lerp(b, i / n); B.cyl(M.steel, p.x, 1.25, p.z, 0.04, 2.5); }
      for (const y of [2.27, 2.38, 2.49]) B.beam(M.steel, a.clone().setY(y), b.clone().setY(y), 0.012, 5);
      B.solid(Math.min(x0, x1) - 0.06, 0, Math.min(z0, z1) - 0.06, Math.max(x0, x1) + 0.06, 2.5, Math.max(z0, z1) + 0.06);
    }
    fence(-41.5, -35.5, 49.5, -35.5); fence(-41.5, -35.5, -41.5, 14); fence(49.5, -35.5, 49.5, 14);

    barrel(-31.5, 0.02, -15, M.blue); crate(-31.3, 0.02, -23, 0.2); crate(32, 0.02, -24, 0.7);
    cone(33, 0.02, -12); cone(33, 0.02, 2.7);
  }

  // ================= CEILING FIXTURES & LIGHTS =================
  function lamp(group, color, intensity, dist, x, y, z) {
    const l = new THREE.PointLight(color, intensity, dist, 2);
    l.position.set(x, y, z); l.userData.base = intensity; group.add(l); return l;
  }
  for (let x = -27; x <= 2; x += 4) for (const z of [0, 5.5, 9.5]) {
    B.bx(M.white, x - 0.66, 3.77, z - 0.36, x + 0.66, 3.8, z + 0.36);
    B.bx(M.lampIn, x - 0.6, 3.755, z - 0.3, x + 0.6, 3.77, z + 0.3);
  }
  [[-26, 7.5], [-15.5, 7.5], [-4, 7.5], [-14, -0.5], [-26, -0.5]].forEach(([x, z]) => lamp(lights.interior, 0xfff1da, 24, 13, x, 3.3, z));
  for (const x of [-15, -3, 9, 21]) for (const z of [-11, -21]) {
    B.cyl(M.bronze, x, 8.9, z, 0.015, 1.4); B.cyl(M.steel, x, 8.1, z, 0.18, 0.3, 'y', 20, 0.5);
    B.cyl(M.lampIn, x, 7.94, z, 0.42, 0.03, 'y', 20);
    lamp(lights.interior, 0xf4f7ff, 100, 22, x, 7.4, z);
  }
  lamp(lights.interior, 0xfff1da, 14, 10, -14, 3.9, -5.5);
  lamp(lights.exterior, 0xffc677, 18, 12, -4, 2.9, 13.6);
  lamp(lights.exterior, 0xffd9a0, 40, 16, 11, 4.8, -2);
  lamp(lights.exterior, 0xffd9a0, 40, 16, 23, 4.8, -2);
  if (includeSite) [[-18, 27], [10, 27], [43, 2], [32, 17]].forEach(([x, z]) => lamp(lights.exterior, 0xffdcae, 260, 32, x, 6.7, z));
  const beaconLight = lamp(lights.exterior, 0xff2200, 15, 14, 27, 13.3, -26);

  // ================= FINALISE =================
  B.noShadow = M.chainLink;
  B.flush(root);

  const walkMat = new THREE.MeshBasicMaterial();
  const walkables = B.walks.map(g => {
    const m = new THREE.Mesh(g, walkMat); m.visible = false; m.userData.walkable = true; root.add(m); return m;
  });

  scene.add(root);
  root.updateMatrixWorld(true);

  // World-space colliders (door boxes are live and get emptied while open)
  const doorBoxes = new Set(doors.map(d => d.box));
  const localSolids = B.solids.map(b => doorBoxes.has(b) ? null : b.clone());
  const colliders = B.solids;
  function refreshColliders() {
    root.updateMatrixWorld(true);
    colliders.forEach((b, i) => { if (localSolids[i]) b.copy(localSolids[i]).applyMatrix4(root.matrixWorld); });
    doors.forEach(d => d.t < 0.6 ? d.box.copy(d.local).applyMatrix4(root.matrixWorld) : d.box.makeEmpty());
  }
  refreshColliders();

  let time = 0, night = 0;
  function update(dt) {
    time += dt;
    for (const d of doors) {
      if (d.t === d.target) continue;
      d.t = THREE.MathUtils.clamp(d.t + Math.sign(d.target - d.t) * dt * 1.4, 0, 1);
      d.apply(d.t * d.t * (3 - 2 * d.t)); // smoothstep easing
      if (d.t < 0.6) d.box.copy(d.local).applyMatrix4(root.matrixWorld); else d.box.makeEmpty();
    }
    animators.forEach(fn => fn(dt));
    const blink = Math.sin(time * 4) > 0.6 ? 1 : 0.05;
    M.beacon.emissiveIntensity = blink * (0.5 + night * 3);
    beaconLight.intensity = 15 * blink * night;
  }

  const ray = new THREE.Raycaster(), hitPoint = V();
  /** Call on E key. Returns true if a door was toggled. Walls block the reach. */
  function interact(camera, reach = 3.5) {
    ray.setFromCamera({ x: 0, y: 0 }, camera);
    ray.far = reach;
    const hit = ray.intersectObjects(doors.map(d => d.group), true).find(h => h.object.visible);
    if (!hit) return false;
    for (const c of colliders) {
      if (doorBoxes.has(c) || !ray.ray.intersectBox(c, hitPoint)) continue;
      if (hitPoint.distanceTo(ray.ray.origin) < hit.distance - 0.2) return false;
    }
    hit.object.userData.doorRoot.userData.toggle();
    return true;
  }

  /** hours: 0..24. Hook this to your Time-of-Day slider. */
  function setTimeOfDay(hours) {
    const day = THREE.MathUtils.clamp(Math.sin((hours - 6) / 12 * Math.PI) * 2.5, 0, 1);
    night = 1 - day;
    lights.interior.children.forEach(l => { l.intensity = l.userData.base * (0.55 + 0.45 * night); });
    lights.exterior.children.forEach(l => { l.intensity = l.userData.base * night; });
    M.lampOut.emissiveIntensity = night * 3;
    M.lampIn.emissiveIntensity = 1.2 + night * 0.8;
  }
  setTimeOfDay(13);

  function dispose() {
    root.traverse(o => o.geometry?.dispose());
    Object.values(M).forEach(m => {
      ['map', 'normalMap', 'roughnessMap', 'metalnessMap'].forEach(k => m[k]?.dispose()); m.dispose();
    });
    root.removeFromParent();
  }

  return { group: root, colliders, walkables, doors, pickables, lights, materials: M,
    update, interact, setTimeOfDay, refreshColliders, dispose };
}