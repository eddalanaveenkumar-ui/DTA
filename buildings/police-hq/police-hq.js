import * as THREE from 'three';
import { Kit } from './hq-kit.js';
import { createMaterials, textMaterial } from './hq-textures.js';
import { createPickableFactory, desk, lockers, shelving, bunk, bench,
         policeCar, tree, foliage } from './hq-props.js';

/* Layout constants (metres). Front faces +Z. Origin = footprint centre on ground. */
const HW = 21, HD = 9, CW = 5.5, CF = 10.4;          // half width/depth, centre tower
const LV = [0.45, 4.65, 8.25, 11.85, 15.45];          // floor levels, last = roof
const HOLE = { x: 3, z0: -8.65, z1: -3.6 };           // stair opening

/**
 * @param {THREE.Scene|THREE.Object3D} scene
 * @param {object} materials  optional overrides, keyed like hq-textures.js
 * @param {object} opts       { site: true, poolInterior: 10, poolExterior: 6 }
 */
export function createBuilding(scene, materials = {}, opts = {}) {
  const { site = true, poolInterior = 10, poolExterior = 6 } = opts;
  const lib = createMaterials(materials);
  const group = new THREE.Group(); group.name = 'PoliceHQ';
  const colliders = [], walkables = [], doors = [], pickables = [], fixtures = [];
  const k = new Kit(lib, colliders);
  const pick = createPickableFactory(lib, group, pickables);

  /* ---------------- walkable surfaces (invisible, raycast only) ------------- */
  const walkMat = new THREE.MeshBasicMaterial({ visible: false, side: THREE.DoubleSide });
  function walkQuad(x0, x1, z0, y0, z1, y1) {          // edge z0@y0 -> edge z1@y1
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(
      [x0, y0, z0, x1, y0, z0, x1, y1, z1, x0, y1, z1], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]); g.computeVertexNormals();
    const m = new THREE.Mesh(g, walkMat); m.visible = false; m.userData.walkable = true;
    group.add(m); walkables.push(m);
  }
  const walkFlat = (x0, z0, x1, z1, y) => walkQuad(x0, x1, z0, y, z1, y);

  /* ---------------- doors ---------------- */
  const doorColliders = [];
  function door(x, y, z, base, w, h, { swing = 1, type = 'swing', style = 'wood' } = {}) {
    const pivot = new THREE.Group(), d = new Kit(lib);
    pivot.position.set(x, y, z); pivot.rotation.y = base;
    if (style === 'bars') {
      for (let px = 0.04; px < w; px += 0.13) d.cyl('steel', 0.018, 0.018, h, px, h / 2, 0, { seg: 8 });
      for (const py of [0.05, 1.05, h - 0.03]) d.box('frame', w, 0.08, 0.06, w / 2, py, 0);
      d.box('frame', 0.14, 0.24, 0.09, w - 0.1, 1.05, 0);
    } else if (style === 'glass') {
      for (const px of [0.05, w - 0.05]) d.box('frame', 0.1, h, 0.07, px, h / 2, 0, { bevel: 0.01 });
      d.box('frame', w, 0.22, 0.07, w / 2, 0.11, 0); d.box('frame', w, 0.1, 0.07, w / 2, h - 0.05, 0);
      d.box('glass', w - 0.2, h - 0.3, 0.025, w / 2, h / 2 + 0.05, 0);
      for (const s of [-0.09, 0.09]) {
        d.rod('steel', [w - 0.22, 0.85, s], [w - 0.22, 1.55, s], 0.022);
        d.rod('steel', [w - 0.22, 0.95, s], [w - 0.22, 0.95, 0], 0.014);
        d.rod('steel', [w - 0.22, 1.45, s], [w - 0.22, 1.45, 0], 0.014);
      }
    } else {
      d.box(style, w - 0.02, h - 0.02, 0.06, w / 2, h / 2, 0, { bevel: 0.008 });
      d.box('glass', 0.16, 0.6, 0.075, w - 0.38, 1.6, 0);
      d.box('frame', 0.2, 0.64, 0.066, w - 0.38, 1.6, 0);
      d.box('steel', w - 0.1, 0.24, 0.068, w / 2, 0.15, 0);
      for (const s of [-0.06, 0.06]) d.box('steel', 0.16, 0.03, 0.05, w - 0.16, 1.02, s, { bevel: 0.01 });
    }
    d.build(pivot);
    group.add(pivot);

    const dir = new THREE.Vector3(Math.cos(base), 0, -Math.sin(base));
    const closed = new THREE.Box3().setFromPoints([
      new THREE.Vector3(x, y, z), new THREE.Vector3(x, y + h, z).addScaledVector(dir, w)]);
    closed.min.x -= 0.06; closed.min.z -= 0.06; closed.max.x += 0.06; closed.max.z += 0.06;
    const live = closed.clone(); colliders.push(live);
    doorColliders.push({ live, closed });

    const rec = { pivot, t: 0, open: false, base, swing, type, dir, w,
                  home: pivot.position.clone(), live, closed, partner: null };
    pivot.userData = { interactive: 'door', isOpen: false, toggle: () => {
      for (const r of [rec, rec.partner]) if (r) { r.open = !rec.pivot.userData.isOpen; }
      const state = rec.open;
      for (const r of [rec, rec.partner]) if (r) r.pivot.userData.isOpen = state;
    } };
    doors.push(pivot); pivot.userData.record = rec;
    return rec;
  }

  /* ---------------- façade elements ---------------- */
  /** Returns a mapper: (along, y, depthInward, alongSize, height, depthSize) */
  const facade = (axis, face, s) => (key, a, y, dep, w, h, t, bevel = 0) => {
    const c = face - s * dep;
    if (axis === 'x') k.box(key, w, h, t, a, y, c, { bevel });
    else k.box(key, t, h, w, c, y, a, { bevel });
  };

  function windowUnit(axis, face, s, a, y0, w, h) {
    const F = facade(axis, face, s), top = y0 + h;
    for (const e of [-1, 1]) {
      F('frame', a + e * (w / 2 - 0.035), y0 + h / 2, 0.2, 0.07, h, 0.12, 0.012);
      F('trim', a + e * (w / 2 + 0.08), y0 + h / 2, -0.01, 0.16, h, 0.1, 0.018);   // jamb surround
    }
    F('frame', a, y0 + 0.04, 0.2, w, 0.08, 0.12, 0.012);
    F('frame', a, top - 0.035, 0.2, w, 0.07, 0.12, 0.012);
    F('frame', a, y0 + h / 2, 0.2, 0.05, h, 0.08);
    F('frame', a, y0 + h * 0.7, 0.2, w, 0.05, 0.08);
    F('glass', a, y0 + h / 2, 0.22, w - 0.1, h - 0.1, 0.015);
    F('trim', a, y0 - 0.07, 0.02, w + 0.42, 0.13, 0.28, 0.025);   // exterior sill
    F('trim', a, y0 - 0.17, -0.01, w + 0.2, 0.08, 0.08, 0.01);
    F('trim', a, top + 0.11, -0.015, w + 0.42, 0.22, 0.14, 0.025); // lintel
    F('trim', a, top + 0.25, -0.03, w + 0.52, 0.07, 0.18, 0.012);
    F('wood', a, y0 + 0.02, 0.36, w + 0.1, 0.04, 0.18, 0.008);     // interior stool
    // roller blind, varied height
    const bl = 0.2 + Math.abs(Math.sin(a * 3.1 + y0)) * 0.55;
    F('linen', a, top - 0.07 - bl / 2, 0.29, w - 0.12, bl, 0.012);
    const c = face - s * 0.22;
    if (axis === 'x') k.col(a - w / 2, y0, c - 0.04, a + w / 2, top, c + 0.04);
    else k.col(c - 0.04, y0, a - w / 2, c + 0.04, top, a + w / 2);
  }

  /** Two-skin exterior wall: stone outside, drywall inside */
  function extWall(axis, face, s, from, to, y0, y1, outer, openings) {
    k.wall(axis, face - s * 0.1, from, to, y0, y1, 0.2, outer, openings, false);
    k.wall(axis, face - s * 0.275, from + 0.2, to - 0.2, y0, y1, 0.15, 'drywall', openings, false);
    k.wall(axis, face - s * 0.175, from, to, y0, y1, 0.35, null, openings, true);
  }
  const hole = (a, w, y0, h) => ({ a: a - w / 2, b: a + w / 2, y0, y1: y0 + h });

  /* =========================== SHELL =========================== */
  const bays = [-19.45, -16.35, -13.25, -10.15, -7.05];
  const sideZ = [-5.7, -1.9, 1.9, 5.7];
  for (let f = 0; f < 4; f++) {
    const y = LV[f], top = LV[f + 1], base = f === 0 ? 0 : y;
    const mat = f === 0 ? 'stoneBase' : 'stone';
    const sill = y + (f === 0 ? 0.95 : 0.85), wh = f === 0 ? 2.3 : 2.05;

    // front wings
    for (const s of [-1, 1]) {
      const xs = bays.map(x => s < 0 ? x : -x);
      extWall('x', HD, 1, s < 0 ? -HW : CW, s < 0 ? -CW : HW, base, top, mat,
        xs.map(x => hole(x, 1.7, sill, wh)));
      xs.forEach(x => windowUnit('x', HD, 1, x, sill, 1.7, wh));
    }
    // back wall (rear exit on ground floor)
    const back = [-18, -14, -10, -6.8, 6.8, 13, 17].map(x => hole(x, 1.5, sill, wh));
    if (f === 0) back.push(hole(9.6, 1.2, 0, 2.85)); else back.push(hole(9.6, 1.5, sill, wh));
    extWall('x', -HD, -1, -HW, HW, base, top, mat, back);
    back.forEach((o, i) => {
      if (f === 0 && i === back.length - 1) return;
      windowUnit('x', -HD, -1, (o.a + o.b) / 2, sill, 1.5, wh);
    });
    // side walls (small high windows in the cells)
    for (const s of [-1, 1]) {
      const list = sideZ.map(z => {
        const cell = f === 0 && s < 0 && z < -4;
        return { z, w: cell ? 0.8 : 1.6, y: cell ? y + 2.4 : sill, h: cell ? 0.6 : wh };
      });
      extWall('z', s * HW, s, -8.65, 8.65, base, top, mat, list.map(o => hole(o.z, o.w, o.y, o.h)));
      list.forEach(o => windowUnit('z', s * HW, s, o.z, o.y, o.w, o.h));
    }
    // centre tower: returns + front
    for (const s of [-1, 1]) extWall('z', s * CW, s, 8.65, CF, base, top, mat, []);
    const front = [];
    if (f === 0) {
      front.push(hole(0, 3.6, 0, 3.45));
      for (const x of [-3.75, 3.75]) front.push(hole(x, 1.4, sill, wh));
    } else {
      front.push({ a: -2.6, b: 2.6, y0: 5.15, y1: 14.75 });
      for (const x of [-4.1, 4.1]) front.push(hole(x, 1.1, sill, wh));
    }
    extWall('x', CF, 1, -CW, CW, base, top, mat, front);
    for (const x of f === 0 ? [-3.75, 3.75] : [-4.1, 4.1]) windowUnit('x', CF, 1, x, sill, f === 0 ? 1.4 : 1.1, wh);
  }

  /* ----- curtain wall ----- */
  k.box('glass', 5.2, 9.6, 0.02, 0, 9.95, CF - 0.2);
  k.col(-2.6, 5.15, CF - 0.25, 2.6, 14.75, CF - 0.15);
  for (let i = 0; i <= 4; i++)
    k.box('frame', 0.09, 9.6, 0.18, -2.56 + i * 1.28, 9.95, CF - 0.17, { bevel: 0.012 });
  for (let y = 5.2; y <= 14.75; y += 0.955) k.box('frame', 5.2, 0.065, 0.13, 0, y, CF - 0.17);
  for (const y of [8.1, 11.7]) k.box('frame', 5.2, 0.42, 0.06, 0, y, CF - 0.16);
  for (const s of [-1, 1]) k.box('trim', 0.45, 9.9, 0.3, s * 2.85, 9.95, CF + 0.03, { bevel: 0.05 });
  k.box('trim', 6.2, 0.35, 0.36, 0, 14.93, CF + 0.04, { bevel: 0.05 });
  k.box('trim', 6.2, 0.3, 0.36, 0, 5.0, CF + 0.04, { bevel: 0.05 });

  /* ----- pilasters, quoins, belt courses, cornice, parapet ----- */
  for (const s of [-1, 1]) {
    for (const x of [8.6, 11.7, 14.8, 17.9]) {
      k.box('trim', 0.55, 10.5, 0.16, s * x, 10.05, HD + 0.06, { bevel: 0.035 });
      k.box('trim', 0.72, 0.22, 0.24, s * x, 15.1, HD + 0.08, { bevel: 0.03 });
      k.box('stoneBase', 0.75, 4.4, 0.2, s * x, 2.2, HD + 0.07, { bevel: 0.035 });
    }
    for (const z of [-HD, HD]) k.solid('trim', 0.6, 16.55, 0.6, s * (HW - 0.2), 8.275, z - Math.sign(z) * 0.2, { bevel: 0.05 });
    k.box('trim', 0.7, 18.0, 0.4, s * (CW - 0.3), 9.0, CF, { bevel: 0.07 });
  }
  function band(y, h, out, key = 'trim') {
    for (const s of [-1, 1]) {
      const w = HW - CW;
      k.box(key, w + out, h, 0.25 + out, s * (CW + w / 2 + out / 2), y, HD - 0.02 + out / 2, { bevel: 0.04 });
      k.box(key, 0.25 + out, h, HD * 2, s * (HW - 0.02 + out / 2), y, 0, { bevel: 0.04 });
      k.box(key, 0.25 + out, h, CF - HD, s * (CW - 0.02 + out / 2), y, (CF + HD) / 2, { bevel: 0.04 });
    }
    k.box(key, HW * 2 + out * 2, h, 0.25 + out, 0, y, -HD + 0.02 - out / 2, { bevel: 0.04 });
  }
  function centreBand(y, h, out) {
    for (const s of [-1, 1]) k.box('trim', 2.6, h, out + 0.2, s * 4.2, y, CF + out / 2, { bevel: 0.04 });
  }
  band(0.3, 0.6, 0.12, 'concrete');
  band(4.62, 0.28, 0.2); band(4.86, 0.1, 0.28); centreBand(4.7, 0.3, 0.2);
  band(15.25, 0.2, 0.18); band(15.48, 0.24, 0.38); band(15.68, 0.12, 0.5);
  k.box('trim', CW * 2 + 0.4, 0.22, 0.6, 0, 15.35, CF + 0.12, { bevel: 0.06 });

  // wing parapet
  const P0 = LV[4], P1 = P0 + 1.1;
  for (const s of [-1, 1]) {
    k.wall('x', HD - 0.18, s < 0 ? -HW : CW, s < 0 ? -CW : HW, P0, P1, 0.35, 'stone');
    k.wall('z', s * (HW - 0.18), -HD, HD, P0, P1, 0.35, 'stone');
    k.box('trim', 0.55, 0.14, HD * 2 + 0.1, s * (HW - 0.17), P1 + 0.06, 0, { bevel: 0.04 });
    k.box('trim', HW - CW, 0.14, 0.55, s * (CW + (HW - CW) / 2), P1 + 0.06, HD - 0.17, { bevel: 0.04 });
    // tower sides
    k.wall('z', s * (CW - 0.18), 6, CF, P0, 18, 0.35, 'stone');
    k.box('trim', 0.65, 0.2, 4.6, s * (CW - 0.17), 18.08, 8.2, { bevel: 0.05 });
  }
  k.wall('x', -HD + 0.18, -HW, HW, P0, P1, 0.35, 'stone');
  k.box('trim', HW * 2, 0.14, 0.55, 0, P1 + 0.06, -HD + 0.17, { bevel: 0.04 });
  k.wall('x', CF - 0.18, -CW, CW, P0, 18, 0.35, 'stone');
  k.box('trim', CW * 2 + 0.3, 0.22, 0.7, 0, 18.1, CF - 0.1, { bevel: 0.06 });
  k.box('trim', CW * 2 + 0.1, 0.14, 0.5, 0, 17.88, CF, { bevel: 0.04 });

  lib.hqSign = textMaterial(['POLICE', 'HEADQUARTERS'], { w: 1536, h: 384, font: 'bold 160px Georgia, serif' });
  k.plane('hqSign', 8.4, 2.1, 0, 16.7, CF + 0.02);

  /* ----- entrance: canopy, columns, lamps, doors, steps ----- */
  k.box('frame', 6.4, 0.3, 2.0, 0, 3.95, CF + 1.0, { bevel: 0.05 });
  k.box('trim', 6.0, 0.06, 1.8, 0, 3.77, CF + 1.0);
  k.box('steel', 6.45, 0.05, 2.05, 0, 4.12, CF + 1.0);
  lib.canopySign = textMaterial(['★ CITY POLICE DEPARTMENT ★'], { w: 1024, h: 64, color: '#e8dfc8', font: 'bold 44px Georgia' });
  k.plane('canopySign', 4.8, 0.28, 0, 3.95, CF + 2.01);
  for (const s of [-1, 1]) {
    k.solid('steel', 0.14, 3.35, 0.14, s * 2.95, 2.1, CF + 1.75, { bevel: 0.05 });
    k.box('frame', 0.3, 0.1, 0.3, s * 2.95, 0.5, CF + 1.75, { bevel: 0.02 });
    k.box('frame', 0.22, 0.45, 0.18, s * 2.25, 2.4, CF + 0.1, { bevel: 0.04 });
    k.box('lampOut', 0.16, 0.3, 0.1, s * 2.25, 2.4, CF + 0.2, { bevel: 0.04 });
    fixtures.push({ kind: 'ext', p: [s * 2.25, 2.6, CF + 0.6], i: 7, d: 9, c: 0xffc27a });
  }
  for (const x of [-2, 0, 2]) k.cyl('lampOut', 0.12, 0.12, 0.03, x, 3.73, CF + 1.1);
  fixtures.push({ kind: 'ext', p: [0, 3.4, CF + 1.1], i: 16, d: 11, c: 0xffe0b0 });

  const l = door(-1.8, 0.45, CF - 0.2, 0, 1.8, 2.95, { swing: -1, style: 'glass' });
  const r = door(1.8, 0.45, CF - 0.2, Math.PI, 1.8, 2.95, { swing: 1, style: 'glass' });
  l.partner = r; r.partner = l;
  k.box('frame', 3.7, 0.1, 0.16, 0, 3.45, CF - 0.2);

  k.box('paving', 8, 0.45, 1.8, 0, 0.225, 10.95, { bevel: 0.02 });
  k.box('paving', 8, 0.3, 0.3, 0, 0.15, 12.0, { bevel: 0.02 });
  k.box('paving', 8, 0.15, 0.3, 0, 0.075, 12.3, { bevel: 0.02 });
  walkFlat(-4, 10.0, 4, 11.85, 0.45);
  walkQuad(-4, 4, 12.75, 0, 11.85, 0.45);
  for (const s of [-1, 1]) {
    for (const z of [11.0, 11.8, 12.4]) k.cyl('steel', 0.025, 0.025, 1.0, s * 3.85, z > 12 ? 0.6 : 0.95, z);
    k.rod('steel', [s * 3.85, 1.45, 10.5], [s * 3.85, 1.45, 11.8], 0.035);
    k.rod('steel', [s * 3.85, 1.45, 11.8], [s * 3.85, 1.1, 12.4], 0.035);
    k.col(s * 3.85 - 0.05, 0, 10.5, s * 3.85 + 0.05, 1.45, 12.4);
  }
  // rear exit
  door(9.0, 0.45, -HD + 0.18, 0, 1.2, 2.4, { swing: 1, style: 'frame' });
  k.box('concrete', 2.4, 0.45, 1.3, 9.6, 0.225, -HD - 0.65, { bevel: 0.02 });
  walkFlat(8.4, -HD - 1.3, 10.8, -8.5, 0.45);
  walkQuad(8.4, 10.8, -HD - 2.3, 0, -HD - 1.3, 0.45);
  k.box('frame', 2.2, 0.12, 1.0, 9.6, 3.25, -HD - 0.5, { bevel: 0.03 });
  k.box('lampOut', 0.5, 0.12, 0.14, 9.6, 3.1, -HD - 0.1);
  fixtures.push({ kind: 'ext', p: [9.6, 2.9, -HD - 0.8], i: 9, d: 9, c: 0xffd59a });

  /* =========================== FLOORS & CEILINGS =========================== */
  function slab(x0, z0, x1, z1, y, finish, ceil = true) {
    const w = x1 - x0, d = z1 - z0, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    k.box(finish, w, 0.04, d, cx, y - 0.02, cz);
    k.box('concrete', w, y > 1 ? 0.22 : y - 0.04, d, cx, y > 1 ? y - 0.15 : (y - 0.04) / 2, cz);
    if (ceil && y > 1) k.box('ceiling', w, 0.04, d, cx, y - 0.28, cz);
    walkFlat(x0, z0, x1, z1, y);
  }
  const floorMats = [['vinyl', 'terrazzo', 'vinyl'], ['carpet', 'terrazzo', 'vinyl'],
                     ['carpet', 'vinyl', 'concrete'], ['wood', 'terrazzo', 'carpet'], ['roof', 'roof', 'roof']];
  LV.forEach((y, f) => {
    const [L, C, R] = floorMats[f];
    slab(-20.65, -8.65, -CW, 8.65, y, L);
    slab(CW, -8.65, 20.65, 8.65, y, R);
    if (f === 0) slab(-CW, -8.65, CW, 8.65, y, C);
    else {
      slab(-CW, HOLE.z1, CW, 8.65, y, C);
      slab(-CW, HOLE.z0, -HOLE.x, HOLE.z1, y, C);
      slab(HOLE.x, HOLE.z0, CW, HOLE.z1, y, C);
    }
    slab(-5.15, 8.65, 5.15, 10.05, y, C);
  });

  /* =========================== INTERIOR WALLS =========================== */
  for (let f = 0; f < 4; f++) {
    const y = LV[f], c = LV[f + 1] - 0.3;
    for (const s of [-1, 1]) {
      k.wall('z', s * CW, -8.65, 8.65, y, c, 0.2, 'drywall', [hole(0.8, 1.6, y, 2.6)]);
      for (const [a, b] of [[-8.65, 0], [1.6, 8.65]]) {          // wainscot + baseboard
        for (const e of [-0.11, 0.11]) {
          k.box('navy', 0.025, 1.0, b - a, s * CW + e, y + 0.5, (a + b) / 2);
          k.box('wood', 0.05, 0.06, b - a, s * CW + e, y + 1.03, (a + b) / 2, { bevel: 0.01 });
        }
      }
      for (const z of [-0.04, 1.64]) k.box('frame', 0.28, 2.66, 0.09, s * CW, y + 1.33, z);
      k.box('frame', 0.28, 0.1, 1.77, s * CW, y + 2.65, 0.8);
      door(s * CW, y, 0, -Math.PI / 2, 1.6, 2.58, { swing: s });
      // baseboards along front and back
      k.box('frame', 15.1, 0.12, 0.03, s * 13.1, y + 0.06, 8.63);
      k.box('frame', 15.1, 0.12, 0.03, s * 13.1, y + 0.06, -8.63);
    }
  }

  /* =========================== STAIRWELL =========================== */
  for (const s of [-1, 1]) k.wall('z', s * 3.1, -8.65, -3.6, LV[0], LV[4], 0.2, 'drywall');
  k.col(-0.12, LV[0], -6.9, 0.12, LV[4] + 1.1, HOLE.z1);        // centre balustrade
  for (let f = 0; f < 4; f++) {
    const yA = LV[f], yB = LV[f + 1], mid = (yA + yB) / 2, rise = (yB - yA) / 24, run = 0.275;
    for (let i = 0; i < 12; i++) {
      for (const [x, top, z] of [[-1.55, yA + (i + 1) * rise, -3.6 - (i + 0.5) * run],
                                 [1.55, mid + (i + 1) * rise, -6.9 + (i + 0.5) * run]]) {
        k.box('concrete', 2.7, rise + 0.12, run, x, top - (rise + 0.12) / 2, z);
        k.box('frame', 2.7, 0.025, 0.06, x, top + 0.008, z + (x < 0 ? 0.11 : -0.11));  // nosing
      }
    }
    k.box('concrete', 6, 0.18, 1.75, 0, mid - 0.09, -7.775);
    walkQuad(-2.95, -0.1, -3.6, yA, -6.9, mid);
    walkFlat(-3, -8.65, 3, -6.9, mid);
    walkQuad(0.1, 2.95, -6.9, mid, -3.6, yB);
    // handrails + posts
    for (const x of [-2.9, -0.12]) k.rod('steel', [x, yA + 0.95, -3.6], [x, mid + 0.95, -6.9], 0.03);
    for (const x of [0.12, 2.9]) k.rod('steel', [x, mid + 0.95, -6.9], [x, yB + 0.95, -3.6], 0.03);
    for (let i = 0; i <= 3; i++) {
      const t = i / 3;
      k.rod('frame', [-0.12, yA + (mid - yA) * t, -3.6 - 3.3 * t], [-0.12, yA + (mid - yA) * t + 0.95, -3.6 - 3.3 * t], 0.02);
      k.rod('frame', [0.12, mid + (yB - mid) * t, -6.9 + 3.3 * t], [0.12, mid + (yB - mid) * t + 0.95, -6.9 + 3.3 * t], 0.02);
    }
    k.box('lampIn', 1.2, 0.3, 0.06, 0, mid + 1.9, -8.6);
    fixtures.push({ kind: 'int', p: [0, mid + 1.8, -7.6], i: 8, d: 7 });
    pick('extinguisher', 3.8, yA, -3.8);
    k.box('red', 0.3, 0.3, 0.04, 3.8, yA + 1.7, -3.45);
  }

  /* ----- roof bulkhead ----- */
  const R = LV[4];
  for (const s of [-1, 1]) k.wall('z', s * 3.1, -8.85, -3.2, R, R + 2.8, 0.2, 'stone');
  k.wall('x', -8.75, -3, 3, R, R + 2.8, 0.2, 'stone');
  k.wall('x', -3.3, -3, 3, R, R + 2.8, 0.2, 'stone', [hole(1.15, 1.5, R, 2.4)]);
  k.box('trim', 6.8, 0.2, 6.0, 0, R + 2.9, -6.0, { bevel: 0.05 });
  door(0.4, R, -3.3, 0, 1.5, 2.38, { swing: -1, style: 'green' });
  k.col(-3, R, -3.66, -0.1, R + 1.1, -3.56);                      // guard over flight void
  for (const y of [0.55, 1.05]) k.rod('yellow', [-3, R + y, -3.6], [-0.1, R + y, -3.6], 0.035);
  for (const x of [-2.9, -1.5, -0.1]) k.rod('yellow', [x, R, -3.6], [x, R + 1.05, -3.6], 0.035);
  fixtures.push({ kind: 'int', p: [0, R + 2.3, -5], i: 7, d: 6 });
  k.box('lampIn', 0.8, 0.05, 0.3, 0, R + 2.77, -5);

  /* =========================== CEILING LIGHTS =========================== */
  for (let f = 0; f < 4; f++) {
    const c = LV[f + 1] - 0.31;
    const panel = (x, z) => {
      k.box('frame', 1.3, 0.04, 0.4, x, c, z);
      k.box('lampIn', 1.2, 0.02, 0.3, x, c - 0.025, z);
    };
    for (const x of [-18, -13.5, -9, 9, 13.5, 18]) for (const z of [-5.5, 0, 5.5]) panel(x, z);
    for (const x of [-3, 3]) for (const z of [0, 5]) panel(x, z);
    for (const x of [-16, -9, 9, 16]) for (const z of [-4, 4])
      fixtures.push({ kind: 'int', p: [x, c - 0.5, z], i: 16, d: 11 });
    fixtures.push({ kind: 'int', p: [0, c - 0.5, 3], i: 20, d: 12 });
  }

  /* =========================== FURNISHING =========================== */
  const PI = Math.PI, H = PI / 2;
  const chair = (x, y, z, ry = 0) => pick('chair', x, y, z, ry);
  /** desk whose user sits on local -Z */
  function station(x, y, z, ry, scr) {
    desk(k, x, y, z, ry, scr);
    chair(x - Math.sin(ry) * 0.75, y, z - Math.cos(ry) * 0.75, ry);
    pick('mug', x + Math.cos(ry) * 0.55, y + 0.79, z - Math.sin(ry) * 0.55, ry);
  }
  function sign(text, x, y, z, ry, w = 2.4) {
    const key = 'sign_' + text;
    lib[key] ??= textMaterial([text], { w: 512, h: 96, color: '#f1ead6', bg: '#1d2b47', font: 'bold 52px Arial' });
    k.plane(key, w, w * 0.1875, x, y, z, [0, ry, 0]);
  }

  /* ----- Ground: lobby ----- */
  let y = LV[0];
  k.solid('wood', 4.2, 1.05, 0.55, 0, y + 0.525, -0.2, { bevel: 0.03 });
  k.box('trim', 4.45, 0.08, 0.75, 0, y + 1.09, -0.15, { bevel: 0.025 });
  k.box('navy', 3.9, 0.7, 0.04, 0, y + 0.5, 0.09);
  k.box('glass', 4.2, 0.85, 0.03, 0, y + 1.6, 0.05);
  for (const x of [-2.1, -0.7, 0.7, 2.1]) k.box('steel', 0.05, 0.95, 0.06, x, y + 1.58, 0.05);
  lib.desk = textMaterial(['FRONT DESK'], { w: 512, h: 96, color: '#e6c873', font: 'bold 60px Georgia' });
  k.plane('desk', 2.2, 0.41, 0, y + 0.6, 0.12);
  for (const x of [-1.2, 1.2]) station(x, y, -1.2, 0, 'screenA');
  sign('STAIRS', 0, y + 2.9, -3.45, 0, 1.8);
  k.box('frame', 6.4, 0.5, 0.2, 0, y + 2.9, -3.57);
  for (const s of [-1, 1]) {                               // metal detector
    k.solid('galv', 0.22, 2.2, 0.55, s * 0.7, y + 1.1, 6.4, { bevel: 0.05 });
    bench(k, s * 4.8, y, 5.2, -s * H, 2.6);
    k.cyl('brass', 0.03, 0.03, 2.4, s * 3.8, y + 1.2, -2.4);
    k.plane('flag', 0.9, 0.52, s * 3.33, y + 2.1, -2.4);
    pick('trashcan', s * 4.8, y, 7.6);
  }
  k.box('galv', 1.65, 0.18, 0.55, 0, y + 2.28, 6.4, { bevel: 0.05 });
  lib.seal = textMaterial(['★', 'POLICE', 'PROTECT & SERVE'], { w: 512, h: 512, color: '#f0d585', bg: '#1d2b47', font: 'bold 70px Georgia' });
  k.geo('seal', new THREE.CircleGeometry(1.4, 48), { p: [0, y + 0.006, 3.6], r: [-H, 0, 0], keepUV: true });

  /* ----- Ground: booking + holding cells (left) ----- */
  sign('BOOKING', -5.63, y + 3.0, 0.8, -H);
  k.solid('navy', 0.8, 1.1, 3.6, -10, y + 0.55, 3.5, { bevel: 0.04 });
  k.box('steel', 1.0, 0.06, 3.8, -10, y + 1.13, 3.5, { bevel: 0.02 });
  for (const z of [2.4, 4.6]) station(-12, y, z, H, 'screenB');
  lib.height = textMaterial(['— 6\'6"', '— 6\'0"', '— 5\'6"', '— 5\'0"', '— 4\'6"'], { w: 256, h: 768, color: '#111', bg: '#e9e7df', font: 'bold 48px Arial' });
  k.plane('height', 0.7, 1.6, -15, y + 1.4, 8.63, [0, PI, 0]);
  k.solid('black', 0.4, 0.12, 0.4, -15, y + 0.06, 8.2);
  for (const x of [-18.2, -15.7, -13.2])
    k.wall('z', x, -8.65, -4, y, LV[1] - 0.3, 0.16, 'concrete');
  [-20.65, -18.12, -15.62].forEach((x0, i) => {
    const x1 = [-18.28, -15.78, -13.28][i], gap = x0 + 0.2;
    for (let x = x0 + 0.06; x < x1; x += 0.13)
      if (x < gap || x > gap + 1.0) k.cyl('steel', 0.022, 0.022, 3.0, x, y + 1.5, -4, { seg: 8 });
    for (const h of [2.35, 3.0]) k.box('frame', x1 - x0, 0.09, 0.08, (x0 + x1) / 2, y + h, -4);
    k.col(x0, y, -4.06, gap, y + 3, -3.94);
    k.col(gap + 1.0, y, -4.06, x1, y + 3, -3.94);
    door(gap, y, -3.9, 0, 1.0, 2.3, { type: 'slide', style: 'bars' });
    bunk(k, x1 - 0.6, y, -7.4, 0);
    k.cyl('steel', 0.2, 0.15, 0.42, x0 + 0.45, y + 0.21, -8.2);
    k.box('steel', 0.45, 0.8, 0.18, x0 + 0.45, y + 0.6, -8.55, { bevel: 0.03 });
    k.col(x0 + 0.2, y, -8.65, x0 + 0.7, y + 1, -7.95);
    sign(`CELL ${i + 1}`, (x0 + x1) / 2, y + 2.7, -3.93, 0, 1.1);
  });

  /* ----- Ground: briefing room + armory (right) ----- */
  sign('BRIEFING ROOM', 5.63, y + 3.0, 0.8, H);
  for (let row = 0; row < 4; row++) for (let i = 0; i < 6; i++)
    chair(7.4 + i * 0.85, y, -4.6 + row * 1.5, 0);
  k.solid('wood', 0.8, 1.15, 0.55, 9.5, y + 0.575, 4.6, { bevel: 0.05 });
  k.box('black', 4.2, 2.1, 0.08, 9.5, y + 2.1, 8.58, { bevel: 0.02 });
  k.plane('screenA', 4.0, 1.95, 9.5, y + 2.1, 8.53, [0, PI, 0]);
  k.wall('z', 14.6, -8.65, 8.65, y, LV[1] - 0.3, 0.16, 'drywall', [hole(2.5, 1.2, y, 2.5)]);
  door(14.6, y, 1.9, -H, 1.2, 2.48, { swing: 1, style: 'frame' });
  sign('ARMORY', 14.5, y + 2.85, 2.5, -H, 1.5);
  lockers(k, 17.8, y, 8.3, PI, 13);
  lockers(k, 17.8, y, -8.3, 0, 13);
  for (const z of [-4, -1.5]) {
    k.solid('frame', 0.3, 0.9, 2.0, 20.3, y + 0.45, z);
    for (let i = 0; i < 6; i++) {                                // secured long-gun rack
      const pz = z - 0.75 + i * 0.3;
      k.box('black', 0.07, 0.75, 0.05, 20.28, y + 1.4, pz, { bevel: 0.012 });
      k.rod('black', [20.28, y + 1.75, pz], [20.28, y + 2.05, pz], 0.015);
      k.box('wood', 0.09, 0.28, 0.08, 20.28, y + 1.03, pz, { bevel: 0.02 });
    }
    k.box('frame', 0.06, 0.06, 2.0, 20.2, y + 1.55, z);
  }
  k.solid('wood', 1.0, 0.85, 3.0, 17.4, y + 0.425, 3, { bevel: 0.03 });
  pick('helmet', 17.4, y + 0.86, 2); pick('helmet', 17.4, y + 0.86, 2.5);
  pick('flashlight', 17.4, y + 0.86, 3.4); pick('toolbox', 17.4, y + 0.86, 4, H);
  pick('crate', 19.8, y, 5.8); pick('crate', 19.8, y, 6.5); pick('barrel', 15.3, y, -6);

  /* ----- 2nd: detectives + interrogation ----- */
  y = LV[1];
  sign('CRIMINAL INVESTIGATIONS', -5.63, y + 2.8, 0.8, -H, 3);
  for (const x of [-17.5, -13.5, -9.5]) for (const z of [-5, -1.8, 4]) {
    station(x, y, z, 0, z > 0 ? 'screenB' : 'screenA');
    k.box('fabric', 1.8, 0.55, 0.05, x, y + 1.05, z + 0.45, { bevel: 0.015 });
  }
  k.box('wood', 4.4, 1.7, 0.06, -13.5, y + 1.8, 8.6);
  for (let i = 0; i < 18; i++)
    k.box(i % 4 ? 'white' : 'yellow', 0.3, 0.38, 0.01, -15.4 + (i % 9) * 0.47, y + 1.4 + Math.floor(i / 9) * 0.7, 8.56);
  for (let i = 0; i < 8; i++) k.rod('red', [-15.4 + i * 0.47, y + 1.55, 8.54], [-14.9 + (i * 3 % 8) * 0.47, y + 2.2, 8.54], 0.006, 5);
  k.wall('x', -1.5, 12.5, 20.65, y, LV[2] - 0.3, 0.16, 'drywall');
  k.wall('z', 12.5, -8.65, -1.5, y, LV[2] - 0.3, 0.16, 'drywall', [hole(-2.6, 1.2, y, 2.45)]);
  door(12.5, y, -3.2, -H, 1.2, 2.43, { swing: -1, style: 'frame' });
  k.wall('z', 16.8, -8.65, -1.5, y, LV[2] - 0.3, 0.16, 'drywall',
    [hole(-6.2, 2.2, y + 1.0, 1.3), hole(-2.7, 1.1, y, 2.45)]);
  k.box('glass', 0.02, 1.3, 2.2, 16.8, y + 1.65, -6.2); k.col(16.75, y + 1, -7.3, 16.85, y + 2.3, -5.1);
  k.plane('mirror', 2.2, 1.3, 16.815, y + 1.65, -6.2, [0, H, 0]);
  door(16.8, y, -3.25, -H, 1.1, 2.43, { swing: 1, style: 'frame' });
  sign('INTERVIEW 1', 12.4, y + 2.75, -2.6, -H, 1.4);
  k.solid('steel', 1.0, 0.06, 1.8, 18.9, y + 0.76, -5.8, { bevel: 0.02 });
  k.cyl('frame', 0.09, 0.3, 0.73, 18.9, y + 0.37, -5.8);
  chair(18, y, -5.8, H); chair(19.8, y, -5.3, -H); chair(19.8, y, -6.3, -H);
  station(15.6, y, -6.2, H, 'screenB');
  for (const x of [8.5, 11.5]) station(x, y, 5, 0);
  lockers(k, 18, y, 8.3, PI, 8);

  /* ----- 3rd: dispatch + evidence ----- */
  y = LV[2];
  sign('911 DISPATCH', -5.63, y + 2.8, 0.8, -H);
  k.box('black', 0.1, 2.2, 9.2, -20.55, y + 1.75, 0);
  for (let i = 0; i < 4; i++) for (let j = 0; j < 2; j++)
    k.plane((i + j) % 2 ? 'screenA' : 'screenB', 2.15, 1.0, -20.48, y + 1.25 + j * 1.06, -3.3 + i * 2.2, [0, H, 0]);
  for (const x of [-16, -12.5]) for (const z of [-4.5, -1.5, 1.5, 4.5])
    station(x, y, z, -H, z > 0 ? 'screenA' : 'screenB');
  k.solid('frame', 0.8, 2.2, 2.4, -7, y + 1.1, -7.6, { bevel: 0.02 });    // server rack
  for (let i = 0; i < 14; i++) k.box(i % 3 ? 'barBlue' : 'barRed', 0.03, 0.03, 0.05, -6.58, y + 0.4 + i * 0.12, -8.4 + (i * 5 % 9) * 0.2);
  sign('EVIDENCE STORAGE', 5.63, y + 2.8, 0.8, H);
  [-5.6, -3, 4, 6.6].forEach((z, i) => {
    shelving(k, 10.5, y, z, 0, 5.4, 10 + i);
    shelving(k, 17, y, z, 0, 5.4, 20 + i);
  });
  for (let i = 0; i < 6; i++) pick('evidence', 8 + i * 0.6, y, 1.9, i * 0.3);
  station(18.8, y, 0.8, H);

  /* ----- 4th: chief + conference / bunks + break room ----- */
  y = LV[3];
  k.wall('z', -13, -8.65, 8.65, y, R - 0.3, 0.16, 'drywall', [hole(0.8, 1.2, y, 2.5)]);
  door(-13, y, 0.2, -H, 1.2, 2.48, { swing: -1 });
  sign('CHIEF OF POLICE', -12.9, y + 2.8, 0.8, H, 1.8);
  station(-17.5, y, 1, -H);
  chair(-15.8, y, 0.4, -H); chair(-15.8, y, 1.7, -H);
  shelving(k, -17, y, -8.25, 0, 4.5, 5);
  bench(k, -17, y, 7.9, PI, 3);
  k.cyl('brass', 0.03, 0.03, 2.4, -20, y + 1.2, 3.4); k.plane('flag', 1.0, 0.55, -20, y + 2.1, 2.88, [0, H, 0]);
  k.solid('wood', 1.6, 0.08, 4.8, -9.2, y + 0.76, -4, { bevel: 0.03 });
  for (const z of [-5.6, -2.4]) k.box('frame', 0.5, 0.72, 0.2, -9.2, y + 0.36, z);
  for (let i = 0; i < 5; i++) {
    chair(-10.4, y, -5.8 + i * 0.9, H); chair(-8, y, -5.8 + i * 0.9, -H);
  }
  for (let i = 0; i < 4; i++) bunk(k, 14 + i * 1.8, y, -7.4, 0);
  lockers(k, 18, y, -0.5, PI, 10);
  k.solid('white', 4.0, 0.92, 0.65, 11, y + 0.46, 8.2, { bevel: 0.02 });     // kitchenette
  k.box('wood', 4.1, 0.05, 0.72, 11, y + 0.95, 8.18);
  k.box('steel', 0.6, 0.03, 0.4, 10.2, y + 0.99, 8.2);
  k.box('black', 0.5, 0.3, 0.38, 12.2, y + 1.14, 8.25, { bevel: 0.02 });
  k.solid('steel', 0.8, 1.85, 0.7, 13.6, y + 0.925, 8.2, { bevel: 0.06 });
  k.solid('wood', 2.2, 0.06, 1.1, 11, y + 0.76, 4.4, { bevel: 0.02 });
  k.cyl('frame', 0.08, 0.35, 0.73, 11, y + 0.37, 4.4);
  for (const x of [10.4, 11.6]) { chair(x, y, 3.5, 0); chair(x, y, 5.3, PI); pick('mug', x, y + 0.8, 4.4); }

  /* =========================== ROOF EQUIPMENT =========================== */
  function hvac(x, z, w, d) {
    k.box('frame', w + 0.2, 0.18, d + 0.2, x, R + 0.09, z);
    k.solid('galv', w, 1.3, d, x, R + 0.83, z, { bevel: 0.06 });
    for (let i = 0; i < 8; i++) k.box('frame', w * 0.8, 0.035, 0.03, x, R + 0.4 + i * 0.11, z + d / 2 + 0.01);
    for (const s of [-w / 4, w / 4]) {
      k.cyl('frame', 0.45, 0.45, 0.16, x + s, R + 1.55, z, { seg: 24 });
      for (let i = -3; i <= 3; i++) k.box('steel', 0.8, 0.015, 0.02, x + s, R + 1.65, z + i * 0.11);
    }
  }
  hvac(9, -3, 2.8, 1.8); hvac(14, -3, 2.8, 1.8); hvac(-8, -4, 2.4, 1.6); hvac(12, 3.5, 2.2, 1.6);
  k.solid('galv', 6, 0.45, 0.6, 11.5, R + 0.5, -0.8, { bevel: 0.03 });
  for (const x of [9, 11.5, 14]) k.box('galv', 0.6, 0.45, 1.4, x, R + 0.5, -1.5);
  for (const [x, z] of [[6.5, 4], [17, -6], [18, 2], [-11, 3], [-18, -6]]) {
    k.cyl('galv', 0.15, 0.15, 0.7, x, R + 0.35, z);
    k.cyl('galv', 0.32, 0.22, 0.2, x, R + 0.8, z);
  }
  for (const z of [5.5, 5.9]) k.rod('galv', [-20, R + 0.2, z], [-6, R + 0.2, z], 0.07);
  // lattice mast
  const mx = -14.5, mz = -1, MH = 10;
  const leg = (i, t) => {
    const a = i * PI * 2 / 3, rad = 0.85 - 0.6 * t;
    return [mx + Math.cos(a) * rad, R + t * MH, mz + Math.sin(a) * rad];
  };
  for (let i = 0; i < 3; i++) {
    k.rod('galv', leg(i, 0), leg(i, 1), 0.05);
    for (let s = 0; s < 10; s++) {
      k.rod('galv', leg(i, s / 10), leg((i + 1) % 3, (s + 1) / 10), 0.018, 5);
      k.rod('galv', leg(i, s / 10), leg((i + 1) % 3, s / 10), 0.018, 5);
    }
    const a = i * PI * 2 / 3 + 0.5;
    for (const h of [7.3, 9.2]) {
      const px = mx + Math.cos(a) * 0.75, pz = mz + Math.sin(a) * 0.75;
      k.box('white', 0.24, 1.25, 0.1, px, R + h, pz, { bevel: 0.03, r: [0, -a + H, 0] });
      k.rod('galv', [mx, R + h, mz], [px, R + h, pz], 0.025);
    }
  }
  k.rod('galv', [mx, R + MH, mz], [mx, R + MH + 2.2, mz], 0.025);
  k.geo('white', new THREE.SphereGeometry(0.6, 20, 10, 0, 6.3, 0, 0.9), { p: [mx + 0.5, R + 5, mz + 0.9], r: [-H, 0, 0] });
  k.geo('beacon', new THREE.SphereGeometry(0.14, 12, 8), { p: [mx, R + MH + 2.3, mz] });
  k.col(mx - 0.9, R, mz - 0.9, mx + 0.9, R + 3, mz + 0.9);
  fixtures.push({ kind: 'ext', p: [mx, R + MH + 2.3, mz], i: 10, d: 12, c: 0xff2010 });
  pick('toolbox', -12.6, R, -1); pick('crate', 6, R, -6);

  /* ----- downpipes, wall vents, meters, floodlights ----- */
  for (const x of [-20, -4.5, 4.5, 20]) {
    k.rod('frame', [x, 0.2, -HD - 0.12], [x, 16.4, -HD - 0.12], 0.075);
    for (let h = 1.5; h < 16; h += 2.5) k.box('steel', 0.22, 0.05, 0.14, x, h, -HD - 0.07);
  }
  for (const x of [-12, -2, 2, 15]) {
    k.box('galv', 0.8, 0.6, 0.12, x, 3.2, -HD - 0.06, { bevel: 0.02 });
    for (let i = 0; i < 5; i++) k.box('frame', 0.66, 0.03, 0.03, x, 3.0 + i * 0.1, -HD - 0.13);
  }
  for (const x of [14.6, 15.4]) k.box('galv', 0.55, 0.8, 0.22, x, 1.5, -HD - 0.12, { bevel: 0.03 });
  for (const x of [-18, -9, 9, 18]) {
    k.box('frame', 0.4, 0.22, 0.3, x, 4.45, HD + 0.35, { bevel: 0.05 });
    k.box('lampOut', 0.3, 0.04, 0.22, x, 4.32, HD + 0.37);
    fixtures.push({ kind: 'ext', p: [x, 3.9, HD + 1], i: 14, d: 13, c: 0xffd59a });
  }

  /* =========================== SITE =========================== */
  const clusters = [], animated = {};
  if (site) {
    const ground = (key, x0, z0, x1, z1, top) => {
      k.box(key, x1 - x0, 0.06, z1 - z0, (x0 + x1) / 2, top - 0.03, (z0 + z1) / 2);
    };
    ground('grass', -30, -18, 30, 12.6, 0.004);
    ground('paving', -30, 12.6, 30, 17, 0.012);
    ground('paving', -4.5, 10.4, 4.5, 12.6, 0.01);
    ground('concrete', -22, -14.5, 22, -9, 0.012);
    ground('asphalt', -30, 17.3, 30, 29, 0.008);
    ground('concrete', -30, 17, 30, 17.3, 0.12);
    walkFlat(-30, -18, 30, 29, 0);
    for (let x = -28; x < 29; x += 4) k.box('white', 2, 0.006, 0.12, x, 0.012, 25);
    for (const z of [22.4, 22.65]) k.box('yellow', 60, 0.006, 0.1, 0, 0.012, z + 2.9);
    for (const x of [-19, -12.5, -6, 6, 12.5, 19]) k.box('white', 0.1, 0.006, 2.6, x, 0.013, 18.7);

    policeCar(lib, colliders, group, -15.8, 19.0, 0, 12);
    policeCar(lib, colliders, group, -9.3, 19.0, 0, 27);
    policeCar(lib, colliders, group, 9.2, 19.1, PI, 31);
    policeCar(lib, colliders, group, 15.8, 20.2, PI + 0.08, 8);

    for (const x of [-8, -6.5, -5, 5, 6.5, 8]) {
      k.cyl('frame', 0.09, 0.11, 0.85, x, 0.425, 16.2);
      k.geo('steel', new THREE.SphereGeometry(0.1, 12, 8), { p: [x, 0.87, 16.2] });
      k.col(x - 0.11, 0, 16.09, x + 0.11, 0.9, 16.31);
    }
    for (const x of [-24, -12, 12, 24]) {                         // street lamps
      k.cyl('frame', 0.07, 0.13, 5.6, x, 2.8, 15.6);
      k.rod('frame', [x, 5.5, 15.6], [x, 5.8, 16.6], 0.05);
      k.box('frame', 0.35, 0.18, 0.65, x, 5.78, 16.7, { bevel: 0.06 });
      k.box('lampOut', 0.24, 0.04, 0.45, x, 5.68, 16.72);
      k.col(x - 0.13, 0, 15.47, x + 0.13, 5.6, 15.73);
      fixtures.push({ kind: 'ext', p: [x, 5.3, 16.8], i: 35, d: 16, c: 0xffc98a });
    }
    // flagpole + animated flag
    k.cyl('concrete', 0.4, 0.45, 0.3, -4.9, 0.15, 13.6, { seg: 24 });
    k.cyl('steel', 0.045, 0.08, 9.5, -4.9, 4.9, 13.6);
    k.geo('brass', new THREE.SphereGeometry(0.11, 12, 8), { p: [-4.9, 9.75, 13.6] });
    k.col(-5.1, 0, 13.4, -4.7, 9.6, 13.8);
    const fg = new THREE.PlaneGeometry(2.6, 1.4, 30, 14); fg.translate(1.3, 0, 0);
    animated.flag = new THREE.Mesh(fg, lib.flag);
    animated.flag.position.set(-4.86, 8.85, 13.6); animated.flag.castShadow = true;
    animated.base = fg.attributes.position.array.slice();
    group.add(animated.flag);
    fixtures.push({ kind: 'ext', p: [-4.9, 7.5, 14.5], i: 12, d: 9, c: 0xfff0d0 });

    // monument sign, benches, hydrant, street signs
    k.solid('stoneBase', 3.4, 1.0, 0.5, 9.5, 0.5, 13.4, { bevel: 0.05 });
    k.box('trim', 3.6, 0.12, 0.65, 9.5, 1.06, 13.4, { bevel: 0.03 });
    sign('POLICE HEADQUARTERS', 9.5, 0.55, 13.66, 0, 3.0);
    bench(k, -10, 0, 13.6, 0); bench(k, 14, 0, 13.6, 0);
    k.cyl('red', 0.14, 0.17, 0.6, 21, 0.3, 16.3); k.cyl('red', 0.07, 0.07, 0.44, 21, 0.42, 16.3, { r: [0, 0, H] });
    k.geo('red', new THREE.SphereGeometry(0.15, 12, 8), { p: [21, 0.62, 16.3] });
    k.col(20.8, 0, 16.1, 21.2, 0.8, 16.5);
    k.cyl('galv', 0.04, 0.04, 2.5, -20, 1.25, 16.6);
    k.box('galv', 1.1, 0.4, 0.04, -20, 2.5, 16.6);
    sign('POLICE VEHICLES ONLY', -20, 2.5, 16.63, 0, 1.05);

    // iron fence: right boundary + rear
    function fence(x0, z0, x1, z1) {
      const len = Math.hypot(x1 - x0, z1 - z0), n = Math.round(len / 0.16);
      for (let i = 0; i <= n; i++) {
        const t = i / n, x = x0 + (x1 - x0) * t, z = z0 + (z1 - z0) * t, post = i % 15 === 0;
        k.box('black', post ? 0.09 : 0.025, post ? 2.05 : 1.85, post ? 0.09 : 0.025, x, post ? 1.02 : 0.95, z);
      }
      for (const h of [0.25, 1.65]) k.rod('black', [x0, h, z0], [x1, h, z1], 0.028);
      k.col(Math.min(x0, x1) - 0.05, 0, Math.min(z0, z1) - 0.05, Math.max(x0, x1) + 0.05, 2, Math.max(z0, z1) + 0.05);
    }
    fence(27, -16, 27, 12); fence(21.3, 9, 27, 9); fence(-27, -16, 27, -16); fence(-27, -16, -27, 8);

    // vegetation
    [[-26, 11, 7.5], [-24, 2, 6], [-25, -9, 6.5], [-16, 14, 4.6], [24, 11.5, 6.8], [24.5, 2, 6], [23.5, -10, 7]]
      .forEach(([x, z, h], i) => tree(k, clusters, x, z, h, i + 4));
    for (const s of [-1, 1]) {
      for (let x = 5.2; x < 20.5; x += 1.1)
        clusters.push({ x: s * x, y: 0.42, z: 11.4, rx: 0.65, ry: 0.42, rz: 0.45, n: 55, s: 0.28 });
      k.box('concrete', 15.8, 0.2, 1.2, s * 12.8, 0.1, 11.4, { bevel: 0.04 });
      k.col(s * 12.8 - 7.9, 0, 10.8, s * 12.8 + 7.9, 0.8, 12);
    }
    foliage(lib, group, clusters);

    // rear yard
    for (const x of [-14, -11.4]) {
      k.solid('green', 2.2, 1.3, 1.4, x, 0.8, -12, { bevel: 0.07 });
      k.box('black', 2.3, 0.1, 1.5, x, 1.52, -12, { bevel: 0.03, r: [0.07, 0, 0] });
      for (const s of [-0.8, 0.8]) k.cyl('rubber', 0.12, 0.12, 2.0 * 0.06, x + s, 0.12, -11.4, { r: [H, 0, 0] });
    }
    k.solid('green', 2.6, 1.6, 1.4, 17, 0.8, -11.5, { bevel: 0.08 });           // generator
    for (let i = 0; i < 9; i++) k.box('black', 0.12, 1.0, 0.04, 16 + i * 0.25, 0.85, -12.22);
    k.rod('frame', [18, 1.6, -11.5], [18, 2.5, -11.5], 0.09);
    for (let i = 0; i < 6; i++) pick('cone', -6 + i * 0.9, 0, -13.5);
    for (const x of [-6.8, 6.8, 11.8]) pick('cone', x, 0, 17.8);
    pick('barrel', -8.5, 0, -10.5); pick('barrel', -7.8, 0, -10.8);
    pick('crate', 3, 0, -10.3); pick('crate', 3.7, 0, -10.4, 0.3);
    pick('trashcan', 4.8, 0, 13.2);
  }

  k.build(group);
  scene.add(group);

  /* =========================== LIGHT POOL ===========================
     A fixed light count means shaders never recompile; lights hop to the
     fixtures nearest the camera. */
  const lights = { interior: new THREE.Group(), exterior: new THREE.Group() };
  const pool = { int: [], ext: [] };
  for (const [kind, n, g] of [['int', poolInterior, lights.interior], ['ext', poolExterior, lights.exterior]]) {
    for (let i = 0; i < n; i++) {
      const L = new THREE.PointLight(0xfff0dc, 0, 10, 2);
      g.add(L); pool[kind].push(L);
    }
    group.add(g);
  }
  let night = 0, clock = 0, lightTimer = 1;
  const local = new THREE.Vector3();

  function assignLights(camera) {
    local.copy(camera.position); group.worldToLocal(local);
    for (const kind of ['int', 'ext']) {
      const near = fixtures.filter(f => f.kind === kind)
        .map(f => ({ f, d: (f.p[0] - local.x) ** 2 + 6 * (f.p[1] - local.y) ** 2 + (f.p[2] - local.z) ** 2 }))
        .sort((a, b) => a.d - b.d);
      const level = kind === 'int' ? 0.55 + night * 0.45 : night;
      pool[kind].forEach((L, i) => {
        const n = near[i];
        if (!n || n.d > 90 * 90) { L.intensity = 0; return; }
        L.position.set(...n.f.p); L.intensity = n.f.i * level; L.distance = n.f.d;
        L.color.setHex(n.f.c ?? 0xfff0dc);
      });
    }
  }

  function setTimeOfDay(hours) {
    const day = THREE.MathUtils.clamp(Math.sin((hours - 6) / 12 * Math.PI) * 3, 0, 1);
    night = 1 - day;
    lib.lampOut.emissiveIntensity = night * 3;
    lib.lampIn.emissiveIntensity = 0.7 + night * 0.9;
    lib.screenA.emissiveIntensity = lib.screenB.emissiveIntensity = 0.6 + night * 0.5;
    lightTimer = 1;
  }

  /* =========================== PLACEMENT =========================== */
  const localColliders = colliders.map(b => b.clone());
  /** Move the building. Use 90° rotation steps so AABB doorways stay open. */
  function place(x, y, z, rotationY = 0) {
    group.position.set(x, y, z);
    group.rotation.y = Math.round(rotationY / (Math.PI / 2)) * Math.PI / 2;
    group.updateMatrixWorld(true);
    colliders.forEach((b, i) => b.copy(localColliders[i]).applyMatrix4(group.matrixWorld));
    doors.forEach(d => syncDoorCollider(d.userData.record));
  }
  function syncDoorCollider(rec) {
    if (rec.t > 0.5) rec.live.makeEmpty();
    else rec.live.copy(rec.closed).applyMatrix4(group.matrixWorld);
  }

  /* =========================== INTERACTION & UPDATE =========================== */
  const ray = new THREE.Raycaster();
  /** Call on "E". Returns true if a door was toggled. */
  function interact(camera, maxDist = 3) {
    ray.setFromCamera({ x: 0, y: 0 }, camera);
    ray.far = maxDist;
    const hit = ray.intersectObject(group, true).find(h => h.object.visible);
    for (let o = hit?.object; o; o = o.parent)
      if (o.userData.interactive === 'door') { o.userData.toggle(); return true; }
    return false;
  }

  function update(dt, camera) {
    clock += dt;
    for (const d of doors) {
      const rec = d.userData.record, goal = rec.open ? 1 : 0;
      if (rec.t === goal) continue;
      rec.t = THREE.MathUtils.clamp(rec.t + Math.sign(goal - rec.t) * dt * 1.8, 0, 1);
      const e = rec.t * rec.t * (3 - 2 * rec.t);
      if (rec.type === 'slide') d.position.copy(rec.home).addScaledVector(rec.dir, rec.w * 0.95 * e);
      else d.rotation.y = rec.base + rec.swing * e * Math.PI * 0.52;
      syncDoorCollider(rec);
    }
    if (animated.flag) {
      const p = animated.flag.geometry.attributes.position, b = animated.base;
      for (let i = 0; i < p.count; i++) {
        const x = b[i * 3], w = x / 2.6;
        p.setZ(i, Math.sin(x * 3.2 - clock * 4) * 0.2 * w);
        p.setY(i, b[i * 3 + 1] - w * w * 0.22 + Math.sin(x * 2 - clock * 3) * 0.04 * w);
      }
      p.needsUpdate = true;
      animated.flag.geometry.computeVertexNormals();
    }
    lib.beacon.emissiveIntensity = (clock % 1.6 < 0.8 ? 1 : 0.05) * (0.6 + night * 4);
    const phase = Math.floor(clock * 5) % 2;
    lib.barRed.emissiveIntensity = night > 0.5 ? (phase ? 3 : 0.2) : 0.3;
    lib.barBlue.emissiveIntensity = night > 0.5 ? (phase ? 0.2 : 3) : 0.3;
    lightTimer += dt;
    if (camera && lightTimer > 0.2) { lightTimer = 0; assignLights(camera); }
  }

  setTimeOfDay(13);
  group.updateMatrixWorld(true);

  return { group, colliders, walkables, doors, pickables, lights, materials: lib,
           setTimeOfDay, interact, update, place };
}