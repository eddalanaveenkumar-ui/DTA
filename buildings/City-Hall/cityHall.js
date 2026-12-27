import * as THREE from 'three';
import { createMaterials, rng, flagTexture, clockTexture, textTexture, leafTexture } from './textures.js';

const PI = Math.PI;
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const F1 = 1.8, F2 = 7.0, F3 = 12.2, ROOF = 17.4;
const HOLE = { x0: 14, x1: 20, z0: -10.6, z1: -3 }; // stairwell opening

export function createBuilding(scene, materials = {}, options = {}) {
  const { position = V(0, 0, 0), rotationY = 0, signText = 'CITY HALL', includeSite = true } = options;
  const M = { ...createMaterials(), ...materials };
  const rand = rng(1234);

  const group = new THREE.Group(); group.name = 'CityHall';
  const lightsInterior = new THREE.Group(); lightsInterior.name = 'lights_interior';
  const lightsExterior = new THREE.Group(); lightsExterior.name = 'lights_exterior';
  group.add(lightsInterior, lightsExterior);

  const walkables = [], doors = [], pickables = [], localBoxes = [], colliders = [];
  const animated = [], hourHands = [], minuteHands = [];

  /* ───────────── static geometry batching (one mesh per material) ───────────── */
  const buckets = new Map();
  const unitBox = new THREE.BoxGeometry(1, 1, 1).toNonIndexed();

  function addGeo(key, geo, matrix = new THREE.Matrix4()) {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    g.applyMatrix4(matrix);
    let b = buckets.get(key);
    if (!b) buckets.set(key, b = { p: [], n: [], u: [] });
    const p = g.attributes.position, n = g.attributes.normal;
    const tile = M[key].userData.tile || 2;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      const nx = n.getX(i), ny = n.getY(i), nz = n.getZ(i);
      const ax = Math.abs(nx), ay = Math.abs(ny), az = Math.abs(nz);
      b.p.push(x, y, z); b.n.push(nx, ny, nz);
      // world-space box projection keeps masonry scale consistent everywhere
      if (ay >= ax && ay >= az) b.u.push(x / tile, z / tile);
      else if (ax >= az) b.u.push(z / tile, y / tile);
      else b.u.push(x / tile, y / tile);
    }
    g.dispose();
  }

  const tmp = new THREE.Matrix4();
  function box(key, x0, y0, z0, x1, y1, z1) {
    tmp.makeScale(Math.abs(x1 - x0), Math.abs(y1 - y0), Math.abs(z1 - z0))
       .setPosition((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    addGeo(key, unitBox, tmp);
  }
  function collide(x0, y0, z0, x1, y1, z1) {
    const b = new THREE.Box3(V(Math.min(x0, x1), Math.min(y0, y1), Math.min(z0, z1)),
                             V(Math.max(x0, x1), Math.max(y0, y1), Math.max(z0, z1)));
    localBoxes.push(b);
    return b;
  }
  const solid = (key, ...a) => { box(key, ...a); collide(...a); };

  function put(key, geo, x, y, z, rx = 0, ry = 0, rz = 0, s = 1) {
    const m = new THREE.Matrix4().compose(V(x, y, z),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)),
      s.isVector3 ? s : V(s, s, s));
    addGeo(key, geo, m);
  }
  const cyl = (key, x, y, z, r0, r1, h, seg = 16) =>
    put(key, new THREE.CylinderGeometry(r1, r0, h, seg), x, y + h / 2, z);

  /* ───────────── walkable surfaces (invisible, raycast only) ───────────── */
  const walkMat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  function ramp(x0, x1, za, ya, zb, yb) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(
      [x0, ya, za, x1, ya, za, x1, yb, zb, x0, yb, zb], 3));
    g.setIndex([0, 2, 1, 0, 3, 2]);
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, walkMat);
    m.visible = false; m.userData.walkable = true;
    group.add(m); walkables.push(m);
  }
  const floorPlane = (x0, x1, z0, z1, y) => ramp(x0, x1, z0, y, z1, y);

  /* ───────────── wall frame: u = along wall, v = outward from outer face ───────────── */
  function frame(axis, at, n) {
    const Z = axis === 'x' ? V(0, 0, n) : V(n, 0, 0);
    const Y = V(0, 1, 0), X = new THREE.Vector3().crossVectors(Y, Z);
    const pt = (u, y, v) => axis === 'x' ? V(u, y, at + n * v) : V(at + n * v, y, u);
    return {
      pt, X, Y, Z,
      box(key, u0, u1, y0, y1, v0, v1) {
        const a = pt(u0, y0, v0), b = pt(u1, y1, v1);
        box(key, a.x, a.y, a.z, b.x, b.y, b.z);
      },
      collide(u0, u1, y0, y1, v0, v1) {
        const a = pt(u0, y0, v0), b = pt(u1, y1, v1);
        return collide(a.x, a.y, a.z, b.x, b.y, b.z);
      },
      matrix(u, y, v) { return new THREE.Matrix4().makeBasis(X, Y, Z).setPosition(pt(u, y, v)); },
      geo(key, geo, u, y, v, rz = 0) {
        const m = this.matrix(u, y, v).multiply(new THREE.Matrix4().makeRotationZ(rz));
        addGeo(key, geo, m);
      }
    };
  }

  /* Wall with real openings. opening = {c,w,bottom,top,arch,door} */
  function wall(W, u0, u1, y0, y1, openings, outer, inner, T = 0.4) {
    const h = T / 2;
    const piece = (a, b, ya, yb) => {
      if (b - a < 0.01 || yb - ya < 0.01) return;
      W.box(outer, a, b, ya, yb, -h, 0);
      W.box(inner, a, b, ya, yb, -T, -h);
    };
    let cursor = u0;
    for (const o of [...openings].sort((a, b) => a.c - b.c)) {
      const a = o.c - o.w / 2, b = o.c + o.w / 2, r = o.arch ? o.w / 2 : 0;
      const head = o.top + r;
      piece(cursor, a, y0, y1); W.collide(cursor, a, y0, y1, -T, 0);
      piece(a, b, y0, o.bottom);
      piece(a, b, o.arch ? head + 0.04 : head, y1);
      if (o.arch) { // spandrels around the semicircle
        const s = new THREE.Shape();
        s.moveTo(-r, 0); s.absarc(0, 0, r, PI, 0, true);
        s.lineTo(r, r + 0.04); s.lineTo(-r, r + 0.04); s.closePath();
        const g = new THREE.ExtrudeGeometry(s, { depth: h, bevelEnabled: false, curveSegments: 20 });
        W.geo(outer, g, o.c, o.top, -h);
        W.geo(inner, g, o.c, o.top, -T);
      }
      if (o.door) { // door leaf supplies its own collider
        if (o.bottom > y0) W.collide(a, b, y0, o.bottom, -T, 0);
        W.collide(a, b, head, y1, -T, 0);
      } else W.collide(a, b, y0, y1, -T, 0);
      cursor = b;
    }
    piece(cursor, u1, y0, y1); W.collide(cursor, u1, y0, y1, -T, 0);
  }

  /* ───────────── windows with recess, frames, mullions, sills, hoods ───────────── */
  function windowUnit(W, o, hood) {
    const { c, w, bottom: y0, top: y1, arch } = o;
    const a = c - w / 2, b = c + w / 2, V0 = -0.3, V1 = -0.2;
    W.box('glass', a, b, y0, y1, -0.262, -0.25);
    // frame + mullions
    for (const u of [a, c - 0.03, b - 0.07]) W.box('frame', u, u + 0.07, y0, y1, V0, V1);
    for (const y of [y0, y0 + (y1 - y0) * 0.36, y0 + (y1 - y0) * 0.68, y1 - 0.07])
      W.box('frame', a, b, y, y + 0.07, V0, V1);
    // projecting sill + brackets, interior stool
    W.box('trim', a - 0.2, b + 0.2, y0 - 0.16, y0, -0.2, 0.2);
    for (const u of [a, b - 0.14]) W.box('trim', u, u + 0.14, y0 - 0.38, y0 - 0.16, 0, 0.12);
    W.box('wood', a - 0.08, b + 0.08, y0 - 0.05, y0, -0.5, -0.4);
    if (arch) {
      const r = w / 2;
      W.geo('glass', new THREE.CircleGeometry(r, 24, 0, PI), c, y1, -0.256);
      W.geo('frame', new THREE.TorusGeometry(r - 0.04, 0.045, 6, 24, PI), c, y1, -0.25);
      for (const ang of [PI / 4, PI / 2, PI * 0.75])
        W.geo('frame', new THREE.BoxGeometry(r, 0.045, 0.08), c + Math.cos(ang) * r / 2, y1 + Math.sin(ang) * r / 2, -0.25, ang);
      for (let i = 0; i < 11; i++) { // voussoirs + keystone
        const ang = (i + 0.5) / 11 * PI, key = i === 5, rr = r + (key ? 0.27 : 0.2);
        W.geo('trim', new THREE.BoxGeometry(PI * (r + 0.2) / 11 - 0.03, key ? 0.55 : 0.38, key ? 0.24 : 0.14),
          c + Math.cos(ang) * rr, y1 + Math.sin(ang) * rr, key ? 0.08 : 0.05, ang - PI / 2);
      }
      return;
    }
    // architrave surround
    W.box('trim', a - 0.18, a, y0, y1, -0.02, 0.09);
    W.box('trim', b, b + 0.18, y0, y1, -0.02, 0.09);
    W.box('trim', a - 0.18, b + 0.18, y1, y1 + 0.2, -0.02, 0.1);
    if (hood) {
      W.box('trim', a - 0.3, b + 0.3, y1 + 0.34, y1 + 0.46, 0, 0.27);
      W.box('trim', a - 0.18, b + 0.18, y1 + 0.2, y1 + 0.34, 0, 0.08);
    }
    if (hood === 'pediment') {
      const s = new THREE.Shape();
      s.moveTo(-w / 2 - 0.3, 0); s.lineTo(w / 2 + 0.3, 0); s.lineTo(0, 0.5); s.closePath();
      W.geo('trim', new THREE.ExtrudeGeometry(s, { depth: 0.2, bevelEnabled: false }), c, y1 + 0.46, 0);
    } else W.geo('trim', new THREE.BoxGeometry(0.22, 0.34, 0.16), c, y1 + 0.13, 0.09);
  }

  /* ───────────── interactive swinging double doors ───────────── */
  function door(W, c, y0, w, h, { glazed = false, swing = 1, depth = -0.26 } = {}) {
    const g = new THREE.Group();
    g.position.copy(W.pt(c, y0, depth));
    g.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(W.X, W.Y, W.Z));
    group.add(g);
    const rec = { group: g, open: false, t: 0, pivots: [], collider: null, closedBox: null };
    const lw = w / 2;
    const part = (parent, key, sx, sy, sz, x, y, z) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), M[key]);
      m.position.set(x, y, z); m.castShadow = key !== 'glass'; m.receiveShadow = true;
      parent.add(m); return m;
    };
    for (const side of [-1, 1]) {
      const p = new THREE.Group(); p.position.x = side * lw; g.add(p);
      const cx = -side * lw / 2;
      for (const dx of [-1, 1]) part(p, 'wood', 0.13, h, 0.08, cx + dx * (lw / 2 - 0.07), h / 2, 0);
      for (const y of [0.14, h * 0.38, h - 0.08]) part(p, 'wood', lw - 0.2, y < 0.2 ? 0.26 : 0.14, 0.08, cx, y, 0);
      part(p, 'wood', lw - 0.22, h * 0.38 - 0.3, 0.04, cx, h * 0.2 + 0.07, 0);
      part(p, 'wood', lw - 0.42, h * 0.38 - 0.52, 0.09, cx, h * 0.2 + 0.07, 0);
      part(p, glazed ? 'glass' : 'wood', lw - 0.22, h * 0.62 - 0.2, 0.03, cx, h * 0.69, 0);
      if (!glazed) part(p, 'wood', lw - 0.45, h * 0.62 - 0.55, 0.08, cx, h * 0.69, 0);
      else part(p, 'bronze', 0.04, h * 0.62 - 0.2, 0.05, cx, h * 0.69, 0);
      for (const z of [-0.09, 0.09]) part(p, 'brass', 0.04, 0.45, 0.04, -side * (lw - 0.14), 1.15, z);
      part(p, 'brass', lw - 0.2, 0.18, 0.09, cx, 0.14, 0);
      rec.pivots.push({ obj: p, angle: -side * swing * 1.65 });
    }
    rec.collider = W.collide(c - lw, c + lw, y0, y0 + h, depth - 0.1, depth + 0.1);
    rec.toggle = () => { rec.open = !rec.open; };
    g.traverse(o => { o.userData.interactive = 'door'; o.userData.door = rec; o.userData.toggle = rec.toggle; });
    doors.push(rec);
    // jambs and head casing
    W.box('trim', c - lw - 0.1, c - lw, y0, y0 + h, depth - 0.14, depth + 0.14);
    W.box('trim', c + lw, c + lw + 0.1, y0, y0 + h, depth - 0.14, depth + 0.14);
    W.box('trim', c - lw - 0.1, c + lw + 0.1, y0 + h, y0 + h + 0.12, depth - 0.14, depth + 0.14);
  }

  /* ═════════════════════════ EXTERIOR SHELL ═════════════════════════ */
  // [axis, plane, outwardSign, u0, u1, trimStart, trimEnd]
  const outline = {
    lpav: ['x', 12, 1, -30, -22], lret: ['z', -22, 1, 10.6, 11.6], lwing: ['x', 11, 1, -22, -11],
    lctr: ['z', -11, -1, 10.6, 13.6], ctr: ['x', 14, 1, -11, 11], rctr: ['z', 11, 1, 10.6, 13.6],
    rwing: ['x', 11, 1, 11, 22], rret: ['z', 22, -1, 10.6, 11.6], rpav: ['x', 12, 1, 22, 30],
    west: ['z', -30, -1, -11, 12, 0.4, 0.4], east: ['z', 30, 1, -11, 12, 0.4, 0.4],
    back: ['x', -11, -1, -30, 30]
  };
  const winU = {
    lpav: [-27.6, -24.4], rpav: [24.4, 27.6], lwing: [-19.8, -16.5, -13.2], rwing: [13.2, 16.5, 19.8],
    ctr: [-8, -4, 0, 4, 8], west: [-7.5, -3.5, 0.5, 4.5, 8.5], east: [-7.5, -3.5, 0.5, 4.5, 8.5],
    back: [-27, -23, -17, -13, -8, -4, 0, 4, 8, 12.7, 23, 27]
  };

  for (const [name, [axis, at, n, u0, u1, t0 = 0, t1 = 0]] of Object.entries(outline)) {
    const W = frame(axis, at, n), list = winU[name] || [];
    // ground storey: arched openings (central doors)
    const ground = list.map(c => {
      const isDoor = (name === 'ctr' && Math.abs(c) <= 4) || (name === 'back' && c === 0);
      if (isDoor) return { c, w: name === 'ctr' ? 2.6 : 2.0, bottom: F1, top: F1 + 3.2, arch: true, door: true };
      return { c, w: name === 'ctr' ? 2.2 : 1.7, bottom: F1 + 0.9, top: F1 + 3.1, arch: true };
    });
    wall(W, u0 + t0, u1 - t1, 0, F2, ground, 'rustic', 'plaster');
    ground.forEach(o => {
      if (!o.door) return windowUnit(W, o);
      door(W, o.c, F1, o.w, 3.2, { glazed: true });
      const r = o.w / 2;
      W.geo('glass', new THREE.CircleGeometry(r, 24, 0, PI), o.c, o.top + 0.1, -0.26);
      for (const ang of [PI / 4, PI / 2, PI * 0.75])
        W.geo('bronze', new THREE.BoxGeometry(r - 0.1, 0.05, 0.08), o.c + Math.cos(ang) * r / 2, o.top + 0.1 + Math.sin(ang) * r / 2, -0.26, ang);
      for (let i = 0; i < 13; i++) {
        const ang = (i + 0.5) / 13 * PI, key = i === 6;
        W.geo('trim', new THREE.BoxGeometry(PI * (r + 0.2) / 13 - 0.03, key ? 0.55 : 0.4, key ? 0.28 : 0.16),
          o.c + Math.cos(ang) * (r + 0.2), o.top + Math.sin(ang) * (r + 0.2), 0.06, ang - PI / 2);
      }
    });
    // two upper storeys
    for (const [base, top, sill, head] of [[F2, F3, 0.9, 3.9], [F3, ROOF, 0.9, 3.3]]) {
      const ops = list.map(c => ({ c, w: name === 'ctr' ? 1.9 : 1.5, bottom: base + sill, top: base + head }));
      wall(W, u0 + t0, u1 - t1, base, top, ops, 'stone', 'plaster');
      ops.forEach((o, i) => windowUnit(W, o, base === F2 ? (i % 2 ? 'flat' : 'pediment') : 'flat'));
    }
    // plinth, belt courses, cornice, dentils
    const band = (key, y0, y1, p) => W.box(key, u0 - p, u1 + p, y0, y1, 0, p);
    if (name !== 'ctr' && name !== 'back') band('granite', 0, F1 - 0.15, 0.22);
    band('trim', F2 - 0.35, F2 - 0.1, 0.18); band('trim', F2 - 0.1, F2 + 0.08, 0.3);
    band('trim', F3 - 0.08, F3 + 0.1, 0.12);
    band('trim', ROOF - 0.8, ROOF - 0.45, 0.12); band('trim', ROOF - 0.25, ROOF, 0.55);
    band('trim', ROOF, ROOF + 0.15, 0.68);
    for (let u = u0 + 0.15; u < u1 - 0.1; u += 0.42) W.box('trim', u, u + 0.2, ROOF - 0.45, ROOF - 0.25, 0, 0.36);
    // corner quoins on ground + upper pilaster strips
    if (name.endsWith('pav') || name.endsWith('wing')) for (const u of [u0 + 0.1, u1 - 0.7]) {
      W.box('trim', u, u + 0.6, F2 + 0.3, ROOF - 1.1, 0, 0.14);
      W.box('trim', u - 0.08, u + 0.68, ROOF - 1.1, ROOF - 0.8, 0, 0.22);
      W.box('trim', u - 0.08, u + 0.68, F2 + 0.08, F2 + 0.4, 0, 0.22);
    }
  }

  /* ───────────── balustraded parapet ───────────── */
  const baluster = new THREE.LatheGeometry(
    [[0.09, 0], [0.09, 0.08], [0.05, 0.12], [0.11, 0.3], [0.045, 0.62], [0.085, 0.7], [0.085, 0.76]]
      .map(p => new THREE.Vector2(...p)), 8);
  for (const [name, [axis, at, n, u0, u1]] of Object.entries(outline)) {
    if (name === 'ctr') continue; // pediment replaces parapet here
    const W = frame(axis, at, n), y = ROOF + 0.15;
    W.box('trim', u0, u1, y, y + 0.25, -0.3, 0.1);
    W.box('trim', u0, u1, y + 1.01, y + 1.2, -0.32, 0.14);
    const len = u1 - u0, bays = Math.max(1, Math.round(len / 3.6));
    for (let i = 0; i <= bays; i++) {
      const u = u0 + i * len / bays;
      W.box('trim', u - 0.25, u + 0.25, y, y + 1.2, -0.34, 0.14);
    }
    for (let u = u0 + 0.5; u < u1 - 0.3; u += 0.42) W.geo('trim', baluster, u, y + 0.25, -0.1);
    W.collide(u0, u1, ROOF, ROOF + 1.4, -0.4, 0.1);
  }

  /* ═════════════════════════ PORTICO, COLUMNS, PEDIMENT ═════════════════════════ */
  function columnGeo(r, h, flutes = 20) {
    const g = new THREE.CylinderGeometry(r * 0.84, r, h, flutes * 6, 10, true);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i), t = p.getY(i) / h + 0.5;
      const k = 1 - 0.07 * Math.abs(Math.sin(Math.atan2(z, x) * flutes / 2)) + 0.03 * Math.sin(t * PI);
      p.setX(i, x * k); p.setZ(i, z * k);
    }
    g.computeVertexNormals();
    return g;
  }
  function column(x, y, z, h, r, key = 'trim') {
    box(key, x - r * 1.4, y, z - r * 1.4, x + r * 1.4, y + r * 0.45, z + r * 1.4);
    put(key, new THREE.TorusGeometry(r * 1.05, r * 0.2, 8, 24), x, y + r * 0.65, z, PI / 2);
    put(key, new THREE.TorusGeometry(r, r * 0.12, 8, 24), x, y + r * 1.0, z, PI / 2);
    const capH = r * 2, sh = h - capH - r * 1.4;
    put(key, columnGeo(r, sh), x, y + r + sh / 2, z);
    const cy = y + r + sh;
    put(key, new THREE.TorusGeometry(r * 0.86, r * 0.1, 8, 24), x, cy, z, PI / 2);
    cyl(key, x, cy, z, r * 0.82, r * 1.2, capH, 20);
    for (let tier = 0; tier < 2; tier++) for (let i = 0; i < 8; i++) { // acanthus leaves
      const a = (i + tier * 0.5) / 8 * PI * 2, rr = r * (0.95 + tier * 0.13);
      put(key, new THREE.SphereGeometry(r * 0.3, 8, 6), x + Math.cos(a) * rr, cy + capH * (0.25 + tier * 0.35),
        z + Math.sin(a) * rr, 0, -a, 0, V(0.45, 1.4, 0.8));
    }
    for (const dx of [-1, 1]) for (const dz of [-1, 1])
      put(key, new THREE.TorusGeometry(r * 0.2, r * 0.08, 6, 12), x + dx * r, cy + capH * 0.86, z + dz * r, 0, dx * dz * PI / 4);
    box(key, x - r * 1.4, cy + capH, z - r * 1.4, x + r * 1.4, y + h, z + r * 1.4);
    collide(x - r, y, z - r, x + r, y + h, z + r);
  }

  // portico ledge + columns
  box('trim', -11.3, F2 - 0.4, 14, 11.3, F2, 15.7);
  for (const x of [-10, -6, -2, 2, 6, 10]) {
    column(x, F2, 15, 8.6, 0.46);
    box('trim', x - 0.3, F2 - 1.0, 14, x + 0.3, F2 - 0.4, 14.7); // console bracket
    box('trim', x - 0.5, F2 + 0.4, 13.98, x + 0.5, ROOF - 1.8, 14.14); // pilaster behind
  }
  for (let x = -9.5; x <= 9.5; x += 0.4) // low balcony rail between columns
    if (Math.abs(((x + 10) % 4) - 0) > 0.7 && Math.abs(((x + 10) % 4) - 4) > 0.7)
      put('trim', baluster, x, F2, 15.45);
  box('trim', -10, F2 + 0.76, 15.33, 10, F2 + 0.9, 15.57);
  // entablature
  box('trim', -10.9, 15.6, 14, 10.9, 16.05, 15.6);
  box('stone', -10.8, 16.05, 14, 10.8, 16.85, 15.5);
  box('trim', -11.3, 17.15, 13.6, 11.3, 17.45, 16.0);
  box('trim', -11.1, 16.85, 14, 11.1, 16.97, 15.75);
  for (let x = -10.8; x < 10.8; x += 0.42) box('trim', x, 16.97, 15.4, x + 0.22, 17.15, 15.85);
  if (signText) {
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(6.4, 0.75),
      new THREE.MeshStandardMaterial({ map: textTexture(signText), transparent: true, roughness: 0.8 }));
    sign.position.set(0, 16.45, 15.52); group.add(sign);
  }
  // tympanum
  const tri = new THREE.Shape();
  tri.moveTo(-10.9, 0); tri.lineTo(10.9, 0); tri.lineTo(0, 3.6); tri.closePath();
  put('stone', new THREE.ExtrudeGeometry(tri, { depth: 1.6, bevelEnabled: false }), 0, 17.45, 13.6);
  collide(-11, ROOF, 13.4, 11, ROOF + 3, 15.6);
  const slope = Math.atan2(3.6, 10.9), rake = Math.hypot(10.9, 3.6) + 0.5;
  for (const s of [-1, 1]) {
    put('trim', new THREE.BoxGeometry(rake, 0.32, 2.3), s * 5.45, 19.42, 14.65, 0, 0, -s * slope);
    put('trim', new THREE.BoxGeometry(rake - 0.6, 0.16, 1.9), s * 5.35, 19.13, 14.55, 0, 0, -s * slope);
  }
  // relief sculpture: central seal + attendant figures
  put('trim', new THREE.TorusGeometry(0.85, 0.14, 10, 32), 0, 18.8, 15.3);
  put('trim', new THREE.SphereGeometry(0.72, 24, 16), 0, 18.8, 15.15, 0, 0, 0, V(1, 1, 0.35));
  for (const s of [-1, 1]) {
    [[1.7, 1.5], [3.0, 1.2], [4.3, 0.95], [5.6, 0.75], [6.9, 0.55]].forEach(([x, h], i) => {
      put('trim', new THREE.CapsuleGeometry(h * 0.2, h * 0.6, 4, 10), s * x, 17.55 + h * 0.55, 15.28, 0, 0, s * (0.15 + i * 0.16));
      put('trim', new THREE.SphereGeometry(h * 0.16, 10, 8), s * (x - 0.1 - i * 0.07), 17.7 + h * 1.02, 15.32);
      put('trim', new THREE.CapsuleGeometry(h * 0.07, h * 0.6, 3, 8), s * (x + 0.25), 17.55 + h * 0.5, 15.34, 0, 0, s * 1.1);
    });
    put('trim', new THREE.ConeGeometry(0.3, 0.9, 8), s * 11, 18, 15);
  }
  put('trim', new THREE.SphereGeometry(0.35, 12, 8), 0, 21.55, 14.8);

  /* ═════════════════════════ CLOCK TOWER ═════════════════════════ */
  const TZ = 4;
  solid('stone', -5, ROOF, TZ - 5, 5, 20.6, TZ + 5);
  box('trim', -5.4, 20.6, TZ - 5.4, 5.4, 21.0, TZ + 5.4);
  box('stone', -3.3, 21, TZ - 3.3, 3.3, 25.2, TZ + 3.3);
  box('trim', -3.75, 25.2, TZ - 3.75, 3.75, 25.5, TZ + 3.75);
  box('trim', -3.55, 25.5, TZ - 3.55, 3.55, 25.75, TZ + 3.55);
  for (const x of [-3.2, 3.2]) for (const z of [TZ - 3.2, TZ + 3.2]) {
    box('trim', x - 0.35, 21, z - 0.35, x + 0.35, 25.2, z + 0.35);
    cyl('trim', x * 1.45, 21, TZ + (z - TZ) * 1.45, 0.28, 0.2, 0.8);
    put('trim', new THREE.SphereGeometry(0.34, 12, 10), x * 1.45, 22.05, TZ + (z - TZ) * 1.45);
  }
  const clockMat = new THREE.MeshStandardMaterial({ map: clockTexture(), roughness: 0.4, emissive: 0xfff0cc, emissiveIntensity: 0 });
  clockMat.emissiveMap = clockMat.map;
  for (let i = 0; i < 4; i++) {
    const face = new THREE.Group();
    face.position.set(0, 0, TZ); face.rotation.y = i * PI / 2; group.add(face);
    const dial = new THREE.Mesh(new THREE.CircleGeometry(1.55, 48), clockMat);
    dial.position.set(0, 23.15, 3.34); face.add(dial);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.65, 0.16, 10, 48), M.trim);
    ring.position.copy(dial.position); face.add(ring);
    for (const [len, wid, z, list] of [[0.9, 0.13, 3.39, hourHands], [1.35, 0.08, 3.42, minuteHands]]) {
      const pivot = new THREE.Group(); pivot.position.set(0, 23.15, z);
      const hand = new THREE.Mesh(new THREE.BoxGeometry(wid, len, 0.03), M.black);
      hand.position.y = len / 2 - 0.15; pivot.add(hand); face.add(pivot); list.push(pivot);
    }
  }
  // octagonal colonnaded lantern + ribbed dome
  cyl('trim', 0, 25.75, TZ, 3.2, 3.1, 0.6, 8);
  cyl('stone', 0, 26.35, TZ, 1.9, 1.9, 3.2, 8);
  for (let i = 0; i < 8; i++) {
    const a = i / 8 * PI * 2, b = a + PI / 8;
    column(Math.sin(a) * 2.6, 26.35, TZ + Math.cos(a) * 2.6, 3.2, 0.2);
    const d = 1.9 * Math.cos(PI / 8) + 0.02;
    put('black', new THREE.BoxGeometry(0.75, 2.0, 0.05), Math.sin(b) * d, 27.6, TZ + Math.cos(b) * d, 0, b);
    put('trim', new THREE.TorusGeometry(0.38, 0.08, 6, 16, PI), Math.sin(b) * d, 28.6, TZ + Math.cos(b) * d, 0, b);
  }
  cyl('trim', 0, 29.55, TZ, 3.0, 3.0, 0.45, 32);
  cyl('trim', 0, 30.0, TZ, 3.2, 3.2, 0.2, 32);
  cyl('trim', 0, 30.2, TZ, 2.5, 2.4, 0.5, 32);
  const profile = [];
  for (let i = 0; i <= 14; i++) {
    const t = i / 14 * PI / 2;
    profile.push(new THREE.Vector2(Math.max(0.5, 2.4 * Math.cos(t)), 2.8 * Math.sin(t)));
  }
  put('dome', new THREE.LatheGeometry(profile, 48), 0, 30.7, TZ);
  const curve = new THREE.CatmullRomCurve3(profile.map(p => V(p.x + 0.02, p.y, 0)));
  for (let i = 0; i < 12; i++) put('bronze', new THREE.TubeGeometry(curve, 24, 0.06, 6), 0, 30.7, TZ, 0, i / 12 * PI * 2);
  cyl('trim', 0, 33.4, TZ, 0.65, 0.55, 0.25);
  for (let i = 0; i < 6; i++) cyl('trim', Math.sin(i * PI / 3) * 0.42, 33.65, TZ + Math.cos(i * PI / 3) * 0.42, 0.07, 0.07, 0.8, 8);
  put('dome', new THREE.SphereGeometry(0.62, 24, 12, 0, PI * 2, 0, PI / 2), 0, 34.45, TZ);
  cyl('brass', 0, 34.95, TZ, 0.09, 0.02, 1.8, 8);
  put('brass', new THREE.SphereGeometry(0.22, 16, 12), 0, 35.3, TZ);
  put('beacon', new THREE.SphereGeometry(0.11, 12, 8), 0, 36.8, TZ);

  /* ═════════════════════════ FLOOR SLABS & CEILINGS ═════════════════════════ */
  function slab(y, x0, x1, z0, z1, top, hole) {
    let rects = [[x0, x1, z0, z1]];
    if (hole && x0 < HOLE.x1 && x1 > HOLE.x0) rects = [
      [x0, HOLE.x0, z0, z1], [HOLE.x1, x1, z0, z1],
      [HOLE.x0, HOLE.x1, HOLE.z1, z1], [HOLE.x0, HOLE.x1, z0, HOLE.z0]];
    for (const [a, b, c, d] of rects) {
      if (b - a < 0.01 || d - c < 0.01) continue;
      box(top, a, y - 0.1, c, b, y, d);
      box('plaster', a, y - 0.3, c, b, y - 0.1, d);
      floorPlane(a, b, c, d, y);
    }
  }
  for (const y of [F1, F2, F3, ROOF]) {
    const t = m => y === ROOF ? 'roof' : y === F1 ? 'marble' : m;
    const hole = y !== F1;
    slab(y, -29.6, -10.6, -10.6, 10.6, t('carpet'), hole);
    slab(y, 10.6, 29.6, -10.6, 10.6, t('carpet'), hole);
    slab(y, -10.6, 10.6, -10.6, 13.6, t(y === F2 ? 'wood' : 'carpet'), false);
    slab(y, -29.6, -22.4, 10.6, 11.6, t('carpet'), false);
    slab(y, 22.4, 29.6, 10.6, 11.6, t('carpet'), false);
  }
  // door thresholds
  for (const x of [-4, 0, 4]) { box('granite', x - 1.3, F1 - 0.1, 13.6, x + 1.3, F1, 14); floorPlane(x - 1.3, x + 1.3, 13.6, 14, F1); }
  box('granite', -1, F1 - 0.1, -11, 1, F1, -10.6); floorPlane(-1, 1, -11, -10.6, F1);

  /* ═════════════════════════ STAIRS ═════════════════════════ */
  function flight(x0, x1, za, ya, zb, yb, key, thick = 0.16) {
    const n = Math.round(Math.abs(yb - ya) / 0.17), dz = (zb - za) / n, dy = (yb - ya) / n;
    for (let i = 0; i < n; i++) {
      const top = ya + (i + (dy > 0 ? 1 : 0)) * dy;
      box(key, x0, top - Math.abs(dy) - thick, za + i * dz, x1, top, za + (i + 1) * dz);
      box('trim', x0, top - 0.04, za + i * dz - 0.02, x1, top + 0.005, za + i * dz + 0.02);
    }
    ramp(x0, x1, za, ya, zb, yb);
  }
    function rail(x, za, ya, zb, yb) {
        const len = Math.hypot(zb - za, yb - ya);
        if (len < 0.01) return; // avoids 0 / 0 below
        const ang = -Math.atan2(yb - ya, zb - za);
        put('brass', new THREE.BoxGeometry(0.08, 0.08, len), x, (ya + yb) / 2 + 1.0, (za + zb) / 2, ang);
        const n = Math.ceil(len / 0.45);
        for (let i = 0; i <= n; i++)
        cyl('black', x, ya + (yb - ya) * i / n, za + (zb - za) * i / n, 0.025, 0.025, 1, 6);
    }
  for (const y of [F1, F2, F3]) {
    const mid = y + 2.6, top = y + 5.2;
    flight(14.1, 16.9, -3, y, -8.2, mid, 'granite');
    flight(17.1, 19.9, -8.2, mid, -3, top, 'granite');
    box('granite', 14, mid - 0.25, -10.6, 20, mid, -8.2); floorPlane(14, 20, -10.6, -8.2, mid);
    rail(16.9, -3, y, -8.2, mid); rail(17.1, -8.2, mid, -3, top); rail(14.15, -3, y, -8.2, mid);
    rail(19.85, -8.2, mid, -3, top);
    rail(14, -10.5, top, -3, top); rail(20, -10.5, top, -3, top);
  }
  collide(13.9, F1, -10.6, 14.06, ROOF + 1.1, -3);
  collide(19.94, F1, -10.6, 20.1, ROOF + 1.1, -3);
  collide(16.93, F1, -8.2, 17.07, ROOF + 1.1, -3);
  // rooftop bulkhead with door
  {
    const W = frame('x', -2.8, 1);
    wall(W, 13.6, 20.4, ROOF, ROOF + 3.2, [{ c: 18.5, w: 2, bottom: ROOF, top: ROOF + 2.4, door: true }], 'stone', 'plaster', 0.2);
    door(W, 18.5, ROOF, 2, 2.4, { swing: -1, depth: -0.1 });
    solid('stone', 13.6, ROOF, -10.8, 13.85, ROOF + 3.2, -3);
    solid('stone', 20.15, ROOF, -10.8, 20.4, ROOF + 3.2, -3);
    solid('stone', 13.85, ROOF, -10.8, 20.15, ROOF + 3.2, -10.6);
    box('roof', 13.4, ROOF + 3.2, -11, 20.6, ROOF + 3.45, -2.6);
  }

  // front entrance steps, cheek walls, lanterns
  flight(-7.5, 7.5, 19.4, 0, 14.6, F1, 'granite', 0.3);
  box('granite', -7.5, 0, 14, 7.5, F1, 14.6); floorPlane(-7.5, 7.5, 14, 14.6, F1);
  for (const s of [-1, 1]) {
    solid('granite', s * 7.5, 0, 14, s * 9, F1 + 0.35, 19.4);
    box('trim', s * 7.4, F1 + 0.35, 14, s * 9.1, F1 + 0.55, 19.5);
    solid('granite', s * 9, 0, 14, s * 11, F1 - 0.15, 15);
    cyl('bronze', s * 8.25, F1 + 0.55, 18.6, 0.3, 0.12, 0.5);
    cyl('bronze', s * 8.25, F1 + 1.05, 18.6, 0.07, 0.07, 1.6);
    put('lamp', new THREE.SphereGeometry(0.33, 16, 12), s * 8.25, F1 + 2.95, 18.6);
    put('bronze', new THREE.ConeGeometry(0.28, 0.3, 8), s * 8.25, F1 + 3.35, 18.6);
    rail(s * 7.35, 19.4, 0, 14.6, F1); // sloped handrail from street level to the landing
    solid('hedge', s * 9.3, 0, 15.2, s * 10.8, 0.9, 18.5);
  }
  // rear service steps
  flight(-2, 2, -15, 0, -11.8, F1, 'granite', 0.3);
  box('granite', -2, 0, -11.8, 2, F1, -11); floorPlane(-2, 2, -11.8, -11, F1);
  for (const x of [-2.15, 2.15]) { rail(x, -15, 0, -11.8, F1); collide(x - 0.05, 0, -13.5, x + 0.05, F1 + 1, -11); }

  /* ═════════════════════════ INTERIOR PARTITIONS ═════════════════════════ */
  for (const x of [-21, -11, 11, 21]) {
    const W = frame('z', x + 0.12, 1);
    const spans = [[F1, F2], [F2, F3], [F3, ROOF]];
    for (const [y, top] of spans) {
      const dz = Math.abs(x) === 21 ? 3 : 2;
      wall(W, -10.6, 10.6, y, top - 0.3, [{ c: dz, w: 2.2, bottom: y, top: y + 2.8, door: true }], 'plaster', 'plaster', 0.24);
      door(W, dz, y, 2.2, 2.8, { glazed: Math.abs(x) === 21, depth: -0.12 });
      for (const v of [0, -0.26]) { // baseboards + wainscot rail
        for (const [a, b] of [[-10.6, dz - 1.2], [dz + 1.2, 10.6]]) {
          W.box('wood', a, b, y, y + 0.18, v, v + 0.02);
          W.box('wood', a, b, y + 1.0, y + 1.07, v, v + 0.02);
        }
      }
    }
  }

  /* ═════════════════════════ PICKABLE PROPS ═════════════════════════ */
  const geoCache = new Map();
  const bg = (x, y, z) => {
    const k = `${x},${y},${z}`;
    if (!geoCache.has(k)) geoCache.set(k, new THREE.BoxGeometry(x, y, z));
    return geoCache.get(k);
  };
  function mesh(parent, geo, key, x, y, z) {
    const m = new THREE.Mesh(geo, M[key]);
    m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; parent.add(m); return m;
  }
  function prop(name, x, y, z, ry, mass, build) {
    const g = new THREE.Group(); g.name = name;
    g.position.set(x, y, z); g.rotation.y = ry;
    g.userData = { pickable: true, mass };
    build(g); group.add(g); pickables.push(g); return g;
  }
  const chair = (x, y, z, ry = 0) => prop('chair', x, y, z, ry, 6, g => {
    mesh(g, bg(0.52, 0.09, 0.5), 'leather', 0, 0.48, 0);
    mesh(g, bg(0.52, 0.55, 0.07), 'leather', 0, 0.85, -0.23);
    for (const a of [-0.23, 0.23]) for (const b of [-0.22, 0.22]) mesh(g, bg(0.05, 0.46, 0.05), 'wood', a, 0.23, b);
  });
  const crate = (x, y, z) => prop('crate', x, y, z, rand() - 0.5, 8, g => {
    mesh(g, bg(0.6, 0.5, 0.6), 'cardboard', 0, 0.25, 0);
    mesh(g, bg(0.1, 0.01, 0.61), 'wood', 0, 0.505, 0);
  });
  const extinguisher = (x, y, z) => prop('extinguisher', x, y, z, 0, 5, g => {
    mesh(g, new THREE.CylinderGeometry(0.11, 0.11, 0.5, 16), 'red', 0, 0.25, 0);
    mesh(g, new THREE.SphereGeometry(0.11, 16, 8), 'red', 0, 0.5, 0);
    mesh(g, bg(0.15, 0.05, 0.04), 'black', 0.03, 0.66, 0);
  });
  const cone = (x, y, z) => prop('cone', x, y, z, 0, 2, g => {
    mesh(g, bg(0.45, 0.05, 0.45), 'black', 0, 0.025, 0);
    mesh(g, new THREE.ConeGeometry(0.17, 0.7, 16), 'orange', 0, 0.4, 0);
    mesh(g, new THREE.CylinderGeometry(0.075, 0.1, 0.1, 16), 'white', 0, 0.42, 0);
  });
  const bin = (x, y, z) => prop('bin', x, y, z, 0, 7, g => {
    mesh(g, new THREE.CylinderGeometry(0.3, 0.26, 0.85, 20), 'black', 0, 0.425, 0);
    mesh(g, new THREE.TorusGeometry(0.29, 0.04, 8, 24), 'brass', 0, 0.85, 0).rotation.x = PI / 2;
  });
  const book = (x, y, z, key) => prop('book', x, y, z, rand() * 3, 1, g => {
    mesh(g, bg(0.3, 0.07, 0.22), key, 0, 0.035, 0);
    mesh(g, bg(0.28, 0.05, 0.23), 'frame', 0.015, 0.035, 0);
  });
  const toolbox = (x, y, z) => prop('toolbox', x, y, z, 0.4, 6, g => {
    mesh(g, bg(0.55, 0.25, 0.26), 'red', 0, 0.125, 0);
    mesh(g, new THREE.TorusGeometry(0.13, 0.02, 8, 20, PI), 'steel', 0, 0.25, 0);
  });

  /* ───────────── furniture (static + colliders) ───────────── */
  function desk(x, y, z, f = 1) { // f = direction the sitter faces (+1: +z)
    box('wood', x - 0.9, y + 0.72, z - 0.45, x + 0.9, y + 0.78, z + 0.45);
    for (const s of [-0.85, 0.55]) box('wood', x + s, y, z - 0.4, x + s + 0.3, y + 0.72, z + 0.4);
    box('wood', x - 0.55, y + 0.2, z + f * 0.36, x + 0.55, y + 0.72, z + f * 0.39);
    box('black', x - 0.35, y + 0.95, z + f * 0.18, x + 0.35, y + 1.38, z + f * 0.23);
    box('screen', x - 0.32, y + 0.98, z + f * 0.175, x + 0.32, y + 1.35, z + f * 0.18);
    box('black', x - 0.04, y + 0.78, z + f * 0.21, x + 0.04, y + 0.98, z + f * 0.25);
    box('black', x - 0.25, y + 0.78, z - f * 0.2, x + 0.25, y + 0.8, z - f * 0.02);
    box('frame', x + 0.4, y + 0.78, z - 0.15, x + 0.7, y + 0.8, z + 0.2);
    collide(x - 0.9, y, z - 0.45, x + 0.9, y + 0.8, z + 0.45);
    chair(x, y, z - f * 0.85, f > 0 ? 0 : PI);
    book(x - 0.65, y + 0.78, z, rand() < 0.5 ? 'red' : 'navy');
  }
  function shelves(x, y, z, len, books = true) { // runs along x
    for (let i = 0; i <= 4; i++) box('wood', x - len / 2, y + i * 0.55, z - 0.22, x + len / 2, y + i * 0.55 + 0.05, z + 0.22);
    for (let u = -len / 2; u <= len / 2 + 0.01; u += len / 3) box('wood', x + u - 0.03, y, z - 0.23, x + u + 0.03, y + 2.3, z + 0.23);
    for (let i = 0; i < 4; i++) for (let u = x - len / 2 + 0.1; u < x + len / 2 - 0.15;) {
      const w = books ? 0.05 + rand() * 0.07 : 0.35, h = books ? 0.28 + rand() * 0.18 : 0.3;
      const key = books ? ['red', 'navy', 'leather', 'frame', 'hedge'][rand() * 5 | 0] : 'cardboard';
      box(key, u, y + i * 0.55 + 0.05, z - 0.17, u + w * 0.9, y + i * 0.55 + 0.05 + h, z + 0.17);
      u += w + (books ? 0 : 0.1);
    }
    collide(x - len / 2, y, z - 0.25, x + len / 2, y + 2.3, z + 0.25);
  }
  function bench(x, y, z, len, f = 1) {
    box('wood', x - len / 2, y + 0.42, z - 0.25, x + len / 2, y + 0.5, z + 0.25);
    box('wood', x - len / 2, y + 0.5, z - f * 0.3, x + len / 2, y + 1.0, z - f * 0.22);
    for (const u of [-len / 2, len / 2 - 0.1]) box('black', x + u, y, z - 0.22, x + u + 0.1, y + 0.65, z + 0.22);
    collide(x - len / 2, y, z - 0.3, x + len / 2, y + 0.9, z + 0.3);
  }
  function plant(x, y, z) {
    cyl('granite', x, y, z, 0.25, 0.38, 0.6);
    for (let i = 0; i < 14; i++) put('hedge', new THREE.IcosahedronGeometry(0.22, 1),
      x + (rand() - 0.5) * 0.55, y + 0.8 + rand() * 0.8, z + (rand() - 0.5) * 0.55);
    collide(x - 0.35, y, z - 0.35, x + 0.35, y + 1.6, z + 0.35);
  }

  /* ───── Ground floor: lobby, clerk hall, public works office ───── */
  for (const x of [-6.5, 6.5]) for (const z of [-4, 6]) column(x, F1, z, F2 - F1 - 0.3, 0.36, 'marble');
  // reception desk
  solid('wood', -2.8, F1, -5.2, 2.8, F1 + 1.05, -4.4);
  box('marble', -3, F1 + 1.05, -5.3, 3, F1 + 1.13, -4.25);
  for (let x = -2.5; x < 2.5; x += 1) box('brass', x, F1 + 0.2, -4.41, x + 0.04, F1 + 0.95, -4.37);
  for (const x of [-1.5, 1.5]) { box('screen', x - 0.3, F1 + 1.2, -5.0, x + 0.3, F1 + 1.55, -4.96); chair(x, F1, -6); }
  book(0, F1 + 1.13, -4.6, 'red');
  // metal detector + stanchions
  for (const x of [-0.75, 0.6]) solid('steel', x, F1, 8.8, x + 0.15, F1 + 2.3, 9.4);
  box('steel', -0.75, F1 + 2.3, 8.8, 0.75, F1 + 2.55, 9.4);
  for (const x of [-2, 2]) {
    for (let z = 2; z <= 8; z += 2) prop('stanchion', x, F1, z, 0, 4, g => {
      mesh(g, new THREE.CylinderGeometry(0.2, 0.22, 0.05, 16), 'brass', 0, 0.025, 0);
      mesh(g, new THREE.CylinderGeometry(0.035, 0.035, 1, 12), 'brass', 0, 0.52, 0);
      mesh(g, new THREE.SphereGeometry(0.07, 12, 8), 'brass', 0, 1.05, 0);
    });
    box('red', x - 0.015, F1 + 0.9, 2, x + 0.015, F1 + 0.97, 8);
  }
  // floor seal
  for (const [r, key, h] of [[2.3, 'brass', 0.006], [2.1, 'navy', 0.008], [1.2, 'brass', 0.01], [1.05, 'marble', 0.012]])
    cyl(key, 0, F1, 0, r, r, h, 48);
  for (const x of [-9, 9]) { bench(x, F1, 9.5, 2.4, -1); plant(x, F1, 12.4); extinguisher(x * 1.1, F1, -9.8); bin(x, F1, -1); }
  // clerk counter (west)
  solid('wood', -19, F1, -4, -13, F1 + 1.05, -3.3);
  box('marble', -19.1, F1 + 1.05, -4.1, -12.9, F1 + 1.12, -3.2);
  for (let x = -19; x <= -13; x += 2) box('brass', x - 0.03, F1 + 1.12, -3.7, x + 0.03, F1 + 2.2, -3.64);
  box('glass', -19, F1 + 1.45, -3.68, -13, F1 + 2.2, -3.66);
  collide(-19, F1 + 1.1, -3.72, -13, F1 + 2.2, -3.62);
  for (const x of [-18, -16, -14]) { desk(x, F1, -7); chair(x, F1, 1, PI); }
  for (const z of [3.5, 5.5, 7.5]) bench(-16, F1, z, 5, -1);
  for (const x of [-28, -26, -24]) { shelves(x, F1, -9.9, 1.8, false); desk(x, F1, 1); }
  for (const z of [-4, 5]) { desk(25, F1, z); desk(27.5, F1, z); }
  for (let i = 0; i < 5; i++) crate(27.8, F1 + (i > 2 ? 0.5 : 0), -9.3 + (i % 3) * 0.75);
  toolbox(23, F1, -9.5); cone(23.5, F1, -8); extinguisher(20.7, F1, -1);

  /* ───── Second floor: council chamber, mayor's office ───── */
  solid('wood', -7, F2, -10.4, 7, F2 + 0.02, -6.4); // dais trim base
  box('carpet', -7, F2 + 0.02, -10.4, 7, F2 + 0.25, -6.4); floorPlane(-7, 7, -10.4, -6.4, F2 + 0.25);
  for (let i = -3; i <= 3; i++) {
    const x = i * 1.75, z = -7.4 - Math.abs(i) * 0.12, y = F2 + 0.25;
    solid('wood', x - 0.85, y, z, x + 0.85, y + 0.95, z + 0.35);
    box('trim', x - 0.88, y + 0.95, z - 0.15, x + 0.88, y + 1.01, z + 0.4);
    cyl('black', x, y + 1.01, z + 0.05, 0.012, 0.012, 0.3, 6);
    chair(x, y, z - 0.6);
  }
  box('black', -2.6, F2 + 2.3, -10.58, 2.6, F2 + 4.4, -10.5);
  box('screen', -2.45, F2 + 2.45, -10.5, 2.45, F2 + 4.25, -10.48);
  solid('wood', -0.5, F2, -4.2, 0.5, F2 + 1.15, -3.7);
  for (let z = 0; z <= 10; z += 2) for (const x of [-4.5, 4.5]) bench(x, F2, z, 5.5);
  for (const x of [-9.3, 9.3]) {
    cyl('brass', x, F2, -9.6, 0.3, 0.3, 0.08); cyl('brass', x, F2, -9.6, 0.035, 0.035, 3);
    plant(x, F2, 12);
  }
  // mayor's office
  desk(-25, F2, -5); chair(-26, F2, -2.8, PI); chair(-24, F2, -2.8, PI);
  for (const x of [-28, -25, -22.8]) shelves(x, F2, -10.3, 2.2);
  solid('leather', -28.8, F2, 2, -27.7, F2 + 0.5, 5.5);
  solid('leather', -29.4, F2, 2, -28.8, F2 + 1.1, 5.5);
  plant(-28.5, F2, 9); plant(-22, F2, 9);
  for (const x of [-18, -14.5]) for (const z of [-6, 6]) desk(x, F2, z);
  for (const z of [-4, 4]) { desk(24, F2, z); desk(27.5, F2, z); }
  extinguisher(-11.6, F2, -9.8); bin(-20, F2, 9.5); bin(12, F2, 9.5);

  /* ───── Third floor: open offices, archive, conference ───── */
  for (const x of [-7, -2.5, 2.5, 7]) for (const z of [-6, -1, 5]) {
    desk(x, F3, z);
    solid('navy', x - 1.1, F3, z + 0.55, x + 1.1, F3 + 1.35, z + 0.62);
  }
  for (const z of [-7.5, -5, -2.5, 6, 8.5]) shelves(-16, F3, z, 6, false);
  for (let i = 0; i < 8; i++) crate(-29 + i * 0.75, F3, 9.6);
  for (const z of [-6, 0, 6]) shelves(-25.5, F3, z, 5);
  solid('wood', 23, F3 + 0.72, -1.2, 28, F3 + 0.8, 1.2);
  for (const x of [23.5, 27.2]) box('black', x, F3, -0.3, x + 0.3, F3 + 0.72, 0.3);
  for (const x of [23.8, 25.5, 27.2]) { chair(x, F3, -1.8); chair(x, F3, 1.8, PI); book(x, F3 + 0.8, 0, 'navy'); }
  toolbox(12.5, F3, -9); extinguisher(-11.6, F3, -9.8); plant(28.5, F3, 9.5); bin(13, F3, 9);

  /* ───── Roof equipment ───── */
  for (const [x, z] of [[-24, -3], [-16, -5], [25, 0], [-9, -7], [9, -7]]) {
    solid('steel', x - 1.6, ROOF, z - 1.1, x + 1.6, ROOF + 1.3, z + 1.1);
    for (let y = 0.2; y < 1.1; y += 0.14) box('black', x - 1.4, ROOF + y, z + 1.1, x + 1.4, ROOF + y + 0.05, z + 1.13);
    cyl('black', x, ROOF + 1.3, z, 0.75, 0.75, 0.15, 24);
    for (let a = 0; a < 4; a++) put('steel', new THREE.BoxGeometry(1.4, 0.03, 0.05), x, ROOF + 1.47, z, 0, a * PI / 4);
    box('steel', x + 1.6, ROOF + 0.2, z - 0.3, x + 3.4, ROOF + 0.7, z + 0.3);
  }
  for (const x of [-27, -20, -13, 23, 27]) {
    cyl('steel', x, ROOF, -8, 0.18, 0.18, 0.9);
    cyl('steel', x, ROOF + 0.9, -8, 0.35, 0.05, 0.25);
    put('black', new THREE.CylinderGeometry(0.07, 0.07, 6), x, ROOF + 0.12, -5, PI / 2);
  }
  toolbox(-22, ROOF, -2); cone(12, ROOF, 2);

  /* ═════════════════════════ LIGHTING ═════════════════════════ */
  const lightList = [];
  function light(parent, l, base, x, y, z) {
    l.position.set(x, y, z); l.userData.base = base; l.intensity = base;
    parent.add(l); lightList.push({ l, exterior: parent === lightsExterior });
    return l;
  }
  for (const [y, top] of [[F1, F2], [F2, F3], [F3, ROOF]]) {
    const cy = top - 0.3;
    for (const x of [-25.5, -16, -5, 5, 16, 25.5]) for (const z of [-6, 1, 7]) {
      if (x === 16 && z < 0) continue;
      box('steel', x - 0.7, cy - 0.05, z - 0.35, x + 0.7, cy, z + 0.35);
      box('panel', x - 0.62, cy - 0.065, z - 0.28, x + 0.62, cy - 0.05, z + 0.28);
    }
    for (const x of [-20, 0, 20]) light(lightsInterior, new THREE.PointLight(0xffe8c4, 1, 24, 1.6), 38, x, cy - 0.6, 1);
  }
  light(lightsInterior, new THREE.PointLight(0xffe8c4, 1, 9, 1.8), 8, 17, ROOF + 2.6, -6);
  for (const s of [-1, 1]) {
    light(lightsExterior, new THREE.PointLight(0xffc477, 1, 18, 2), 30, s * 8.25, F1 + 2.95, 18.9);
    for (const x of [8, 20]) {
      const sp = light(lightsExterior, new THREE.SpotLight(0xffdfae, 1, 45, 0.7, 0.7, 1.4), 180, s * x, 0.4, 22);
      sp.target.position.set(s * x * 0.8, 14, 11); lightsExterior.add(sp.target);
      cyl('black', s * x, 0, 22, 0.3, 0.3, 0.35);
    }
  }

  /* ═════════════════════════ SITE: plaza, fountains, flags, street ═════════════════════════ */
  function flag(x, z) {
    solid('granite', x - 0.5, 0, z - 0.5, x + 0.5, 0.6, z + 0.5);
    cyl('steel', x, 0.6, z, 0.11, 0.06, 13.4, 12);
    put('brass', new THREE.SphereGeometry(0.17, 12, 8), x, 14.1, z);
    const geo = new THREE.PlaneGeometry(3.4, 1.8, 30, 12); geo.translate(1.7, 0, 0);
    const base = geo.attributes.position.array.slice();
    const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: flagTexture(), side: THREE.DoubleSide, roughness: 0.8 }));
    m.position.set(x + 0.08, 12.9, z); m.castShadow = true; group.add(m);
    animated.push((dt, t) => {
      const p = geo.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const u = base[i * 3];
        p.setZ(i, Math.sin(u * 2.4 - t * 4 + x) * 0.09 * u);
        p.setY(i, base[i * 3 + 1] - u * u * 0.025);
      }
      p.needsUpdate = true; geo.computeVertexNormals();
    });
  }
  flag(-13.5, 16); flag(13.5, 16);

  function fountain(cx, cz) {
    const lathe = (key, pts) => put(key, new THREE.LatheGeometry(pts.map(p => new THREE.Vector2(...p)), 48), cx, 0, cz);
    lathe('granite', [[4.3, 0], [4.3, 0.55], [4.45, 0.6], [4.45, 0.75], [3.9, 0.75], [3.9, 0.15], [0, 0.15]]);
    put('water', new THREE.CircleGeometry(3.9, 48), cx, 0.55, cz, -PI / 2);
    lathe('trim', [[0.8, 0.15], [0.35, 0.6], [0.3, 1.3], [1.4, 1.6], [1.45, 1.75], [0.25, 1.65], [0.18, 2.4], [0.6, 2.55], [0.6, 2.65], [0.01, 2.6]]);
    for (let i = 0; i < 16; i++) {
      const a = i / 16 * PI * 2, x = cx + Math.cos(a) * 4.15, z = cz + Math.sin(a) * 4.15;
      collide(x - 0.6, 0, z - 0.6, x + 0.6, 0.9, z + 0.6);
    }
    const N = 900, pos = new Float32Array(N * 3), seed = Array.from({ length: N }, () => [rand(), rand() * PI * 2, rand()]);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const pts = new THREE.Points(geo, new THREE.PointsMaterial({ color: 0xdff4ff, size: 0.07, transparent: true, opacity: 0.8, depthWrite: false }));
    pts.frustumCulled = false; group.add(pts);
    animated.push((dt, t) => {
      seed.forEach(([phase, a, s], i) => {
        const k = (phase + t * 0.7) % 1, jet = i % 3 === 0;
        const r = jet ? k * s * 0.4 : 0.3 + k * (1.8 + s * 0.5);
        const y = jet ? 2.6 + 4 * k * (1 - k) * 2.2 : 1.7 + 4 * k * (1 - k) * 0.9 - k * 1.15;
        pos.set([cx + Math.cos(a) * r, y, cz + Math.sin(a) * r], i * 3);
      });
      geo.attributes.position.needsUpdate = true;
    });
  }

  const leafSpots = [];
  function tree(x, z, s = 1) {
    cyl('bark', x, 0, z, 0.32 * s, 0.18 * s, 3.4 * s, 10);
    for (let i = 0; i < 5; i++) {
      const a = i * 1.26;
      put('bark', new THREE.CylinderGeometry(0.05 * s, 0.11 * s, 2 * s, 6), x + Math.cos(a) * 0.55 * s, 3.6 * s, z + Math.sin(a) * 0.55 * s,
        Math.sin(a) * 0.6, 0, -Math.cos(a) * 0.6);
    }
    for (let i = 0; i < 900; i++) {
      const th = rand() * PI * 2, ph = Math.acos(2 * rand() - 1), r = Math.cbrt(rand()) * 2.4 * s;
      leafSpots.push(V(x + Math.sin(ph) * Math.cos(th) * r, 5 * s + Math.cos(ph) * r * 0.85, z + Math.sin(ph) * Math.sin(th) * r));
    }
    collide(x - 0.35, 0, z - 0.35, x + 0.35, 3, z + 0.35);
  }

  function car(x, z, paint, police) {
    const profile = pts => { const s = new THREE.Shape(); s.moveTo(...pts[0]); pts.slice(1).forEach(p => s.lineTo(...p)); s.closePath(); return s; };
    const ex = (shape, depth) => new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelSize: 0.08, bevelThickness: 0.08, bevelSegments: 3 });
    put(paint, ex(profile([[-2.3, 0.35], [2.3, 0.35], [2.35, 0.8], [2.0, 0.98], [0.95, 1.05], [-1.5, 1.08], [-2.3, 0.95]]), 1.7), x, 0, z - 0.85);
    put('black', ex(profile([[-1.55, 1.08], [1.0, 1.05], [0.3, 1.58], [-0.95, 1.6]]), 1.55), x, 0, z - 0.775);
    box(paint, x - 0.95, 1.6, z - 0.82, x + 0.32, 1.7, z + 0.82);
    for (const dx of [-0.3]) box(paint, x + dx - 0.05, 1.08, z - 0.86, x + dx + 0.05, 1.62, z + 0.86);
    for (const dx of [-1.45, 1.45]) for (const dz of [-0.9, 0.9]) {
      put('black', new THREE.CylinderGeometry(0.38, 0.38, 0.28, 24), x + dx, 0.38, z + dz, PI / 2);
      put('steel', new THREE.CylinderGeometry(0.23, 0.23, 0.3, 12), x + dx, 0.38, z + dz, PI / 2);
    }
    for (const dz of [-0.6, 0.6]) {
      box('lamp', x + 2.38, 0.66, z + dz - 0.18, x + 2.45, 0.82, z + dz + 0.18);
      box('red', x - 2.4, 0.72, z + dz - 0.18, x - 2.34, 0.9, z + dz + 0.18);
    }
    if (police) {
      box('red', x - 0.45, 1.7, z - 0.55, x - 0.15, 1.83, z);
      box('navy', x - 0.45, 1.7, z, x - 0.15, 1.83, z + 0.55);
      box('navy', x - 0.9, 0.55, z - 0.94, x + 0.9, 0.75, z + 0.94);
    }
    collide(x - 2.45, 0, z - 1.05, x + 2.45, 1.8, z + 1.05);
  }

  if (includeSite) {
    floorPlane(-42, 42, -20, 46, 0.03);
    box('pale', -34, -0.2, -17, 34, 0.015, 36);              // plaza paving
    box('pavers', -7.5, 0, 19.4, 7.5, 0.035, 36);            // central walk
    box('pavers', -23, 0, 29.5, 23, 0.03, 33.5);             // cross walk
    box('pale', -0.6, 0, 19.4, 0.6, 0.045, 36);
    for (const z of [22, 26, 30, 34]) box('pale', -7.5, 0, z, 7.5, 0.045, z + 0.35);
    for (const s of [-1, 1]) {
      box('grass', s * 23, 0, 15.5, s * 33, 0.06, 33.5);
      box('grass', s * 8, 0, 29.8, s * 22, 0.06, 33);
      fountain(s * 15.5, 23.5);
      // hedges + flower beds
      solid('hedge', s * 9.5, 0, 20, s * 10.3, 0.8, 29);
      solid('hedge', s * 21, 0, 19, s * 21.8, 0.8, 29);
      solid('hedge', s * 10.3, 0, 28.6, s * 14, 0.7, 29.2);
      solid('hedge', s * 17, 0, 28.6, s * 21, 0.7, 29.2);
      for (let x = 11; x < 29; x += 3.2) solid('hedge', s * x, 0, 12.3, s * (x + 2.6), 0.9, 13.4);
      for (let i = 0; i < 220; i++) {
        const x = s * (9 + rand() * 12.5), z = 30.3 + rand() * 2.2;
        put(['red', 'orange', 'frame'][rand() * 3 | 0], new THREE.IcosahedronGeometry(0.11, 0), x, 0.16, z);
        put('hedge', new THREE.IcosahedronGeometry(0.15, 0), x + 0.1, 0.09, z + 0.08);
      }
      for (const [x, z, k] of [[26, 18, 1.1], [29, 26, 1.3], [33, 14, 1.2], [33, 3, 1], [34, -8, 1.15], [25, 31, 0.8]]) tree(s * x, z, k);
      for (const [x, z] of [[8.3, 24], [8.3, 34], [22.5, 17], [22.5, 34]]) {
        cyl('black', s * x, 0, z, 0.25, 0.1, 0.5);
        cyl('black', s * x, 0.5, z, 0.08, 0.06, 3.4, 8);
        put('lamp', new THREE.SphereGeometry(0.26, 16, 12), s * x, 4.1, z);
        put('black', new THREE.ConeGeometry(0.22, 0.22, 8), s * x, 4.42, z);
        collide(s * x - 0.15, 0, z - 0.15, s * x + 0.15, 4, z + 0.15);
      }
      light(lightsExterior, new THREE.PointLight(0xffc477, 1, 20, 2), 45, s * 8.3, 4.1, 30);
      bench(s * 8.6, 0, 21.5, 1.8); bin(s * 8.6, 0, 26.5);
    }
    // bollards and chain at the curb
    for (let x = -30; x <= 30; x += 2) {
      if (Math.abs(x) < 7) continue;
      cyl('black', x, 0, 35.4, 0.12, 0.09, 0.9, 10);
      put('brass', new THREE.SphereGeometry(0.11, 10, 8), x, 0.95, 35.4);
      collide(x - 0.12, 0, 35.3, x + 0.12, 1, 35.5);
      if (Math.abs(x) > 8 && Math.abs(x) < 30) box('black', x, 0.68, 35.38, x + (x > 0 ? 2 : -2), 0.72, 35.42);
    }
    box('granite', -42, -0.2, 36, 42, 0.12, 36.4);
    box('asphalt', -42, -0.2, 36.4, 42, 0.02, 46);
    for (let x = -40; x < 40; x += 5) box('frame', x, 0.02, 41.3, x + 2.5, 0.03, 41.45);
    for (let x = -6; x <= 6; x += 1.4) box('frame', x, 0.02, 37, x + 0.7, 0.03, 45.5);
    car(-23, 38.2, 'white', true); car(-13, 38.2, 'navy', false);
    car(13.5, 38.2, 'navy', false); car(23, 38.2, 'white', true);
    for (let i = 0; i < 4; i++) cone(16 + i * 1.6, 0.02, 40.2);
    crate(-27, 0, -13); crate(-26.2, 0, -13.2); bin(5, 0, -12.5); bin(5.8, 0, -12.5);
    solid('navy', 20, 0, -15.5, 23, 1.5, -13.5); box('black', 19.9, 1.5, -15.6, 23.1, 1.62, -13.4); // dumpster
  }

  if (leafSpots.length) {
    const inst = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.62, 0.62),
      new THREE.MeshStandardMaterial({ map: leafTexture(), alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.85 }), leafSpots.length);
    const d = new THREE.Object3D();
    leafSpots.forEach((p, i) => {
      d.position.copy(p); d.rotation.set(rand() * 6, rand() * 6, rand() * 6); d.updateMatrix();
      inst.setMatrixAt(i, d.matrix);
    });
    inst.castShadow = true; group.add(inst);
  }

  /* ═════════════════════════ FINALIZE ═════════════════════════ */
  for (const [key, b] of buckets) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(b.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(b.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(b.u, 2));
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, M[key]);
    m.name = `static_${key}`;
    m.castShadow = !['glass', 'water', 'panel', 'lamp'].includes(key);
    m.receiveShadow = true;
    group.add(m);
  }

  group.position.copy(position); group.rotation.y = rotationY;
  scene.add(group); group.updateMatrixWorld(true);

  // Pickables move to the scene root so your carry/throw code works in world space
  pickables.forEach(p => scene.attach(p));

  // World-space colliders. Use rotationY in multiples of PI/2 for tight AABBs.
  function updateColliders() {
    group.updateMatrixWorld(true);
    colliders.length = 0;
    for (const b of localBoxes) colliders.push(b.clone().applyMatrix4(group.matrixWorld));
    for (const d of doors) {
      d.world = colliders[localBoxes.indexOf(d.collider)];
      d.closedBox = d.world.clone();
      if (d.t > 0.6) d.world.makeEmpty();
    }
  }
  updateColliders();

  function setTimeOfDay(hour) {
    const elev = Math.sin((hour - 6) / 12 * PI);
    const night = 1 - THREE.MathUtils.smoothstep(elev, -0.05, 0.3);
    for (const { l, exterior } of lightList)
      l.intensity = l.userData.base * (exterior ? night : 0.6 + 0.4 * night);
    M.lamp.emissiveIntensity = 0.05 + 2.5 * night;
    M.panel.emissiveIntensity = 0.6 + 0.6 * night;
    clockMat.emissiveIntensity = 0.7 * night;
    api.night = night;
    hourHands.forEach(h => h.rotation.z = -(hour % 12) / 12 * PI * 2);
    minuteHands.forEach(h => h.rotation.z = -(hour % 1) * PI * 2);
  }

  let elapsed = 0;
  function update(dt) {
    elapsed += dt;
    for (const d of doors) {
      const target = d.open ? 1 : 0;
      if (d.t === target) continue;
      d.t = THREE.MathUtils.clamp(d.t + Math.sign(target - d.t) * dt * 1.6, 0, 1);
      const k = d.t * d.t * (3 - 2 * d.t);
      d.pivots.forEach(p => p.obj.rotation.y = p.angle * k);
      if (d.t > 0.6) d.world.makeEmpty(); else d.world.copy(d.closedBox);
    }
    animated.forEach(f => f(dt, elapsed));
    M.beacon.emissiveIntensity = (elapsed % 1.6 < 0.25) ? 4 * api.night : 0;
  }

  // Call when the player presses E
  function interact(raycaster, maxDist = 3.5) {
    const hit = raycaster.intersectObject(group, true)
      .find(h => h.object.isMesh && h.object.visible && h.object.material !== M.glass);
    if (hit && hit.distance <= maxDist && hit.object.userData.interactive === 'door') {
      hit.object.userData.toggle();
      return true;
    }
    return false;
  }

  const api = {
    group, colliders, walkables, doors, pickables, night: 0,
    lights: { interior: lightsInterior, exterior: lightsExterior },
    setTimeOfDay, update, interact, updateColliders
  };
  setTimeOfDay(14);
  return api;
}