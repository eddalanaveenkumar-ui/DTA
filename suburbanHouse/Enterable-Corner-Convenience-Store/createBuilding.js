import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { createMaterials, signMaterial, textSign, rng } from './textures.js';

const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

/* ---------- footprint (metres, +Z and +X face the streets) ---------- */
const A = [-8, -6], B = [-8, 6], C = [5, 6], D = [8, 3], E = [8, -6];
const FLOOR = 0.17, CEIL = 3.5, ROOF = 4.4, T = 0.3;

export function createBuilding(scene, materialOverrides = {}, opts = {}) {
  const { site = true, brandSigns = true, position = V3(), rotationY = 0 } = opts;
  const M = createMaterials(materialOverrides);
  const R = rng(99);

  const root = new THREE.Group(); root.name = 'CornerStore';
  const G = {};
  ['shell', 'interior', 'site', 'dyn', 'intDyn', 'props', 'walk', 'intLights', 'extLights']
    .forEach(n => { G[n] = new THREE.Group(); G[n].name = n; root.add(G[n]); });

  const colliderDefs = [], colliders = [], walkables = [], doors = [], pickables = [], spinners = [];
  const glowMats = new Set([M.lamp, M.beacon]);

  /* ================= primitive helpers ================= */
  function add(parent, geo, mat, x = 0, y = 0, z = 0, ry = 0) {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z); m.rotation.y = ry;
    m.castShadow = !mat.transparent; m.receiveShadow = true;
    parent.add(m);
    return m;
  }
  // Box with UVs in metres so textures keep a constant real-world scale
  function boxGeo(w, h, d, ou = 0, ov = 0) {
    const g = new THREE.BoxGeometry(w, h, d), uv = g.attributes.uv;
    const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
    for (let i = 0; i < 24; i++) {
      const [a, b] = dims[(i / 4) | 0];
      uv.setXY(i, uv.getX(i) * a + ou, uv.getY(i) * b + ov);
    }
    return g;
  }
  const box = (p, w, h, d, mat, x, y, z, ry) => add(p, boxGeo(w, h, d, x - w / 2, y - h / 2), mat, x, y, z, ry);
  const rbox = (p, w, h, d, mat, x, y, z, r = 0.03, ry) =>
    add(p, new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2.1, h / 2.1, d / 2.1)), mat, x, y, z, ry);
  const cyl = (p, rt, rb, h, mat, x, y, z, seg = 14) => add(p, new THREE.CylinderGeometry(rt, rb, h, seg), mat, x, y, z);
  function pipe(p, pts, r, mat) {
    for (let i = 0; i < pts.length - 1; i++) {
      const a = V3(...pts[i]), b = V3(...pts[i + 1]), d = b.clone().sub(a);
      const m = cyl(p, r, r, d.length(), mat, 0, 0, 0, 8);
      m.position.copy(a).addScaledVector(d, 0.5);
      m.quaternion.setFromUnitVectors(V3(0, 1, 0), d.normalize());
      add(p, new THREE.SphereGeometry(r * 1.15, 8, 6), mat, ...pts[i + 1]);
    }
  }
  const sign = (p, w, h, mat, x, y, z, ry = 0) => {
    if (mat.userData.glow) glowMats.add(mat);
    return add(p, new THREE.PlaneGeometry(w, h), mat, x, y, z, ry);
  };

  // Horizontal polygon slab from [x,z] points
  function slab(p, pts, y0, y1, mat) {
    const s = new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, -z)));
    const g = new THREE.ExtrudeGeometry(s, { depth: y1 - y0, bevelEnabled: false });
    g.rotateX(-Math.PI / 2); g.translate(0, y0, 0);
    return add(p, g, mat);
  }

  // Sweep a 2D profile [[outwardOffset, y]] along a polyline with mitred corners
  function sweep(p, pts, profile, mat, closed = false) {
    const n = pts.length, segs = closed ? n : n - 1;
    const nrm = i => {
      const a = pts[i], b = pts[(i + 1) % n], dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz);
      return [-dz / l, dx / l];
    };
    const miter = i => {
      const n1 = (closed || i > 0) ? nrm((i - 1 + n) % n) : nrm(0);
      const n2 = (closed || i < n - 1) ? nrm(i % n) : nrm(n - 2);
      const k = 1 + n1[0] * n2[0] + n1[1] * n2[1];
      return [(n1[0] + n2[0]) / k, (n1[1] + n2[1]) / k];
    };
    const pos = [], uv = [];
    const at = (i, [d, y]) => { const m = miter(i % n), q = pts[i % n]; return [q[0] + m[0] * d, y, q[1] + m[1] * d]; };
    let u = 0;
    for (let s = 0; s < segs; s++) {
      const a = pts[s], b = pts[(s + 1) % n], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      let v = 0;
      for (let k = 0; k < profile.length - 1; k++) {
        const p0 = profile[k], p1 = profile[k + 1], dv = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
        const q = [at(s, p0), at(s + 1, p0), at(s + 1, p1), at(s, p1)];
        const t = [[u, v], [u + len, v], [u + len, v + dv], [u, v + dv]];
        for (const i of [0, 1, 2, 0, 2, 3]) { pos.push(...q[i]); uv.push(...t[i]); }
        v += dv;
      }
      u += len;
    }
    if (!closed && profile.length > 2) {                       // end caps
      const open = profile.slice(0, -1);
      const c2 = open.map(([d, y]) => new THREE.Vector2(d, y));
      for (const end of [0, n - 1]) for (const tri of THREE.ShapeUtils.triangulateShape(c2, []))
        for (const i of (end ? tri : [...tri].reverse())) { pos.push(...at(end, open[i])); uv.push(...open[i]); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.computeVertexNormals();
    return add(p, g, mat);
  }

  /* ================= collision ================= */
  const collide = (x0, y0, z0, x1, y1, z1, obj = root) =>
    colliderDefs.push({ obj, box: new THREE.Box3(V3(x0, y0, z0), V3(x1, y1, z1)) });

  // A local frame running from p to q; local +Z = outward
  function frameAt(parent, p, q) {
    const g = new THREE.Group();
    g.position.set(p[0], 0, p[1]);
    g.rotation.y = Math.atan2(-(q[1] - p[1]), q[0] - p[0]);
    parent.add(g);
    g.userData.len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    return g;
  }

  /* ================= walls with openings ================= */
  function wall(p, q, openings, o = {}) {
    const { outer = M.brick, inner = M.plaster, h = ROOF, t = T, t0 = 0, t1 = 0,
      sGroup = G.shell, dGroup = G.dyn } = o;
    const s = frameAt(sGroup, p, q), d = frameAt(dGroup, p, q), L = s.userData.len;
    const piece = (u0, u1, y0, y1) => {
      if (u1 - u0 < 0.01 || y1 - y0 < 0.01) return;
      const w = u1 - u0, hh = y1 - y0, cx = (u0 + u1) / 2, cy = (y0 + y1) / 2;
      box(s, w, hh, t / 2, outer, cx, cy, -t / 4);
      box(s, w, hh, t / 2, inner, cx, cy, -t * 0.75);
    };
    let u = t0, cu = t0;
    for (const op of [...openings].sort((a, b) => a.a - b.a)) {
      piece(u, op.a, 0, h); piece(op.a, op.b, 0, op.y0); piece(op.a, op.b, op.y1, h);
      u = op.b;
      if (op.door) { collide(cu, 0, -t, op.a, h, 0, s); cu = op.b; }
    }
    piece(u, L - t1, 0, h);
    collide(cu, 0, -t, L - t1, h, 0, s);
    return { s, d, L };
  }

  function windowUnit(g, { a, b, y0, y1 }, cols = 2) {
    const w = b - a, h = y1 - y0, cx = (a + b) / 2, cy = (y0 + y1) / 2, z = -0.16, f = 0.07;
    box(g, w, f, 0.14, M.frame, cx, y0 + f / 2, z); box(g, w, f, 0.14, M.frame, cx, y1 - f / 2, z);
    for (let i = 0; i <= cols; i++) box(g, f, h, 0.14, M.frame, a + f / 2 + i * (w - f) / cols, cy, z);
    box(g, w, 0.045, 0.1, M.frame, cx, y1 - 0.45, z);                     // transom bar
    add(g, new THREE.PlaneGeometry(w - f, h - f), M.glass, cx, cy, z);
    rbox(g, w + 0.16, 0.09, 0.3, M.stone, cx, y0 - 0.035, -0.04, 0.02);    // sill
    rbox(g, w + 0.2, 0.14, 0.08, M.stone, cx, y1 + 0.07, 0.01, 0.02);      // lintel
  }

  /* ================= interactive doors ================= */
  // hinge group -> leaf built along +X (dir=1) or -X (dir=-1)
  function door(parent, { x, z, w, h, dir = 1, swing, y = FLOOR, style = 'glass', name = 'door', colliderOn = true }) {
    const hinge = new THREE.Group();
    hinge.position.set(x, y, z);
    hinge.userData = { interactive: 'door', name, open: false };
    parent.add(hinge);
    const cx = dir * w / 2;
    if (style === 'glass' || style === 'cooler') {
      const f = style === 'cooler' ? 0.055 : 0.09;
      box(hinge, w, f * 1.8, 0.06, M.frame, cx, f * 0.9, 0);
      box(hinge, w, f, 0.06, M.frame, cx, h - f / 2, 0);
      for (const px of [f / 2, w - f / 2]) box(hinge, f, h, 0.06, M.frame, dir * px, h / 2, 0);
      add(hinge, new THREE.PlaneGeometry(w - f * 2, h - f * 2), M.glass, cx, h / 2, 0);
      const hx = dir * (w - 0.14);
      for (const s of [1, -1]) {
        pipe(hinge, [[hx, 0.85, s * 0.03], [hx, 0.85, s * 0.09], [hx, 1.35, s * 0.09], [hx, 1.35, s * 0.03]], 0.016, M.metal);
      }
      if (style === 'glass') {
        box(hinge, w - f * 2, 0.04, 0.05, M.metal, cx, 1.1, 0);
        sign(hinge, 0.42, 0.26, textSign('OPEN 24\nHOURS', '#fff', '#00704a', 256, 160), cx, 1.55, 0.012);
      }
    } else {
      rbox(hinge, w, h, 0.06, style === 'steel' ? M.metal : M.white, cx, h / 2, 0, 0.015);
      for (const s of [1, -1]) {
        cyl(hinge, 0.035, 0.035, 0.09, M.frame, dir * (w - 0.12), 1.05, s * 0.06).rotation.x = Math.PI / 2;
        box(hinge, w - 0.15, 0.25, 0.008, M.metal, cx, 0.18, s * 0.033);
      }
    }
    const boxes = colliderOn ? Array.from({ length: 4 }, () => new THREE.Box3()) : [];
    const rec = { hinge, swing, t: 0, w, h, dir, boxes, partners: [] };
    rec.toggle = (state = !hinge.userData.open) =>
      [rec, ...rec.partners].forEach(r => { r.hinge.userData.open = state; });
    hinge.userData.toggle = () => rec.toggle();
    hinge.userData.door = rec;
    doors.push(rec);
    return rec;
  }
  function doorBoxes(d) {
    d.hinge.updateWorldMatrix(true, false);
    d.boxes.forEach((b, i) => {
      const s = d.w / d.boxes.length, x0 = d.dir > 0 ? i * s : -(i + 1) * s;
      b.min.set(x0, 0, -0.04); b.max.set(x0 + s, d.h, 0.04);
      b.applyMatrix4(d.hinge.matrixWorld);
    });
  }

  /* ================= SHELL ================= */
  const win = (a, b, y0 = 0.72, y1 = 2.9) => ({ a, b, y0, y1 });

  // Front (+Z)
  const fOps = [win(0.5, 3.3), win(4.0, 6.8), win(7.5, 10.3)];
  const front = wall(B, C, fOps);
  fOps.forEach(o => windowUnit(front.s, o, 3));

  // Chamfered corner entrance
  const chOps = [win(0.22, 0.82), { a: 1.0, b: 3.243, y0: 0, y1: 2.9, door: true }, win(3.42, 4.02)];
  const corner = wall(C, D, chOps);
  windowUnit(corner.s, chOps[0], 1); windowUnit(corner.s, chOps[2], 1);
  const leafW = 2.243 / 2 - 0.05;
  const d1 = door(corner.d, { x: 1.05, z: -0.15, w: leafW, h: 2.4, swing: -1.65, name: 'entrance' });
  const d2 = door(corner.d, { x: 3.193, z: -0.15, w: leafW, h: 2.4, dir: -1, swing: 1.65, name: 'entrance' });
  d1.partners.push(d2); d2.partners.push(d1);
  for (const u of [1.025, 3.218]) box(corner.s, 0.06, 2.9, 0.16, M.frame, u, 1.45, -0.15);
  box(corner.s, 2.25, 0.09, 0.16, M.frame, 2.12, 2.61, -0.15);
  box(corner.s, 2.25, 0.08, 0.16, M.frame, 2.12, 2.87, -0.15);
  add(corner.s, new THREE.PlaneGeometry(2.2, 0.22), M.glass, 2.12, 2.74, -0.15);
  box(corner.s, 2.25, 0.03, 0.4, M.metal, 2.12, 0.165, -0.14);           // threshold

  // Side (+X)
  const sOps = [win(0.5, 2.9), win(3.4, 5.8)];
  const side = wall(D, E, sOps);
  sOps.forEach(o => windowUnit(side.s, o, 2));

  // Back: service door into stockroom
  const back = wall(E, A, [{ a: 2.0, b: 3.0, y0: 0, y1: 2.45, door: true }], { t0: T });
  door(back.d, { x: 2.02, z: -0.15, w: 0.96, h: 2.25, swing: -1.7, style: 'steel', name: 'service' });
  box(back.s, 1.2, 0.08, 0.5, M.coping, 2.5, 2.55, 0.2);

  wall(A, B, [], { t0: T, t1: T });

  // Brick pilasters, stone plinth
  for (const [f, us] of [[front, [0.18, 3.65, 7.15, 10.65, 12.82]], [side, [0.18, 3.15, 6.05, 8.82]], [corner, [0.09, 4.15]]])
    for (const u of us) {
      const w = f === corner ? 0.16 : 0.34;
      box(f.s, w, 3.4, 0.08, M.brick, u, 1.7, 0.04);
      rbox(f.s, w + 0.08, 0.3, 0.14, M.stone, u, 0.3, 0.05);
    }
  sweep(G.shell, [A, B, C], [[0, 0.15], [0.05, 0.15], [0.05, 0.5], [0, 0.55]], M.stone);
  sweep(G.shell, [D, E, A], [[0, 0.15], [0.05, 0.15], [0.05, 0.5], [0, 0.55]], M.stone);

  // Awning, gutter, fascia stripes, cornice
  const street = [B, C, D, E];
  sweep(G.shell, street, [[0.02, 3.02], [0.82, 2.98], [0.85, 3.06], [0.08, 3.5], [0.02, 3.5], [0.02, 3.02]], M.awning);
  sweep(G.shell, street, [[0.78, 2.93], [0.88, 2.93], [0.88, 3.02], [0.78, 3.02], [0.78, 2.93]], M.coping);
  sweep(G.shell, street, [[0.09, 3.5], [0.09, 4.4]], M.stripes);
  for (const y of [3.47, 4.4])
    sweep(G.shell, street, [[0, y], [0.14, y], [0.14, y + 0.06], [0, y + 0.06], [0, y]], M.coping);

  // Parapet (gap at roof-stair landing) + metal coping
  const par = [[0.6, -6], A, B, C, D, E, [1.8, -6]];
  sweep(G.shell, par, [[-0.3, 4.4], [0, 4.4], [0, 5.05], [-0.3, 5.05], [-0.3, 4.4]], M.brick);
  sweep(G.shell, par, [[-0.37, 5.05], [0.11, 5.05], [0.11, 5.12], [0.06, 5.18], [-0.32, 5.18], [-0.37, 5.05]], M.coping);
  for (let i = 0; i < par.length - 1; i++) {
    const f = frameAt(G.shell, par[i], par[i + 1]);
    collide(0, ROOF, -0.3, f.userData.len, 5.2, 0, f);
  }
  const roofPts = [[-7.95, -5.95], [-7.95, 5.95], [4.98, 5.95], [7.95, 2.98], [7.95, -5.95]];
  slab(G.shell, roofPts, 4.25, 4.38, M.roof);
  walkables.push(slab(G.walk, roofPts, 4.38, ROOF, M.roof));

  /* ================= SIGNAGE ================= */
  const logo = brandSigns ? signMaterial(512, 512, g => {
    g.fillStyle = '#f7f6f0'; g.beginPath(); g.roundRect(8, 8, 496, 496, 56); g.fill();
    g.lineWidth = 16; g.strokeStyle = '#00805a'; g.stroke();
    g.fillStyle = '#ee7623';
    g.beginPath(); g.moveTo(92, 72); g.lineTo(424, 72); g.lineTo(424, 180); g.lineTo(92, 180); g.fill();
    g.fillStyle = '#d9252a';
    g.beginPath(); g.moveTo(292, 180); g.lineTo(424, 180); g.bezierCurveTo(330, 280, 305, 350, 300, 450);
    g.lineTo(178, 450); g.bezierCurveTo(190, 340, 225, 265, 292, 180); g.fill();
    g.fillStyle = '#f7f6f0'; g.fillRect(70, 270, 372, 86);
    g.fillStyle = '#00805a'; g.font = 'bold 84px Arial'; g.textAlign = 'center'; g.fillText('ELEVEn', 256, 344);
  }, { glow: 0.5 }) : textSign('CORNER\nMART', '#f7f6f0', '#00704a', 512, 512, 0.5);

  function logoBox(f, u, size) {
    rbox(f.s, size + 0.12, size + 0.12, 0.2, M.white, u, 4.02, 0.19, 0.06);
    sign(f.s, size, size, logo, u, 4.02, 0.295);
  }
  logoBox(corner, 2.12, 1.25); logoBox(front, 9.3, 0.92); logoBox(side, 2.6, 0.92);

  // Window posters
  const posters = [['COFFEE\n$1.29', '#6b3b22'], ['HOT DOGS\n2 FOR $3', '#c4262b'], ['ICE COLD\nDRINKS', '#1767a8'], ['ATM\nINSIDE', '#00704a'], ['LOTTERY\nPLAY HERE', '#d98a0b']]
    .map(([t, c]) => textSign(t, c, '#fff8e0', 384, 384, 0.25));
  [[front, 0.99], [front, 5.4], [front, 9.8], [side, 0.95], [side, 4.9]].forEach(([f, u], i) =>
    sign(f.s, 0.66, 0.66, posters[i], u, 1.22, -0.14));
  sign(front.s, 1.3, 0.34, textSign('ATM • LOTTO • ICE', '#111', '#ff5038', 512, 128, 1), 5.4, 2.25, -0.13);

  // Gooseneck lamps and security cameras
  for (const [f, u] of [[front, 0.35], [front, 3.65], [front, 7.15], [front, 11.6], [side, 3.15], [side, 6.05], [side, 8.6]]) {
    pipe(f.s, [[u, 4.65, 0.02], [u, 4.85, 0.25], [u, 4.75, 0.55]], 0.022, M.black);
    cyl(f.s, 0.06, 0.15, 0.14, M.black, u, 4.69, 0.57);
    add(f.s, new THREE.SphereGeometry(0.055, 10, 8), M.lamp, u, 4.62, 0.57);
  }
  for (const [f, u] of [[front, 0.7], [side, 8.3]]) {
    rbox(f.s, 0.14, 0.14, 0.3, M.white, u, 2.72, 0.2);
    cyl(f.s, 0.045, 0.045, 0.05, M.black, u, 2.72, 0.37).rotation.x = Math.PI / 2;
  }

  /* ================= ROOF EQUIPMENT ================= */
  function hvac(x, z, w, d) {
    for (const s of [-1, 1]) box(G.shell, w, 0.14, 0.12, M.black, x, ROOF + 0.07, z + s * d * 0.35);
    rbox(G.shell, w, 0.82, d, M.metal, x, ROOF + 0.55, z, 0.05);
    rbox(G.shell, w + 0.06, 0.07, d + 0.06, M.coping, x, ROOF + 0.99, z);
    for (let i = 0; i < 9; i++) box(G.shell, w * 0.8, 0.022, 0.025, M.black, x, ROOF + 0.3 + i * 0.065, z + d / 2 + 0.006);
    const rr = Math.min(w, d) * 0.3;
    cyl(G.shell, rr, rr, 0.06, M.black, x, ROOF + 1.05, z, 24);
    const fan = new THREE.Group(); fan.position.set(x, ROOF + 1.1, z); G.dyn.add(fan); spinners.push(fan);
    for (let i = 0; i < 4; i++) box(fan, rr * 1.7, 0.012, 0.09, M.metal, 0, 0, 0, i * Math.PI / 4);
    add(G.shell, new THREE.TorusGeometry(rr, 0.02, 6, 24), M.coping, x, ROOF + 1.13, z).rotation.x = Math.PI / 2;
    collide(x - w / 2, ROOF, z - d / 2, x + w / 2, ROOF + 1.1, z + d / 2);
  }
  hvac(-4.8, -1.5, 2.0, 1.5); hvac(-0.4, -2.2, 1.6, 1.4); hvac(3.9, -1.4, 2.2, 1.6); hvac(1.8, 2.6, 1.2, 1.1);
  pipe(G.shell, [[-3.8, 4.7, -1.5], [-2.6, 4.7, -1.5], [-2.6, 4.7, -4], [-2.6, 4.4, -4]], 0.16, M.metal);
  pipe(G.shell, [[2.8, 4.55, -1.4], [2, 4.55, -1.4], [2, 4.55, 2.2]], 0.05, M.black);
  for (const [x, z] of [[-6, 3], [-3, 1.5], [6, -4.5], [-6.5, -4]]) {
    cyl(G.shell, 0.1, 0.1, 0.5, M.metal, x, ROOF + 0.25, z);
    cyl(G.shell, 0.05, 0.22, 0.14, M.coping, x, ROOF + 0.57, z);
  }
  rbox(G.shell, 1.1, 0.25, 1.1, M.coping, -5.5, ROOF + 0.12, 2.8);
  const dish = add(G.shell, new THREE.SphereGeometry(0.45, 20, 8, 0, 7, 0, 0.8), M.white, -7, 5.35, -2);
  dish.rotation.z = 2.3;
  cyl(G.shell, 0.03, 0.03, 0.8, M.black, -7.1, 4.75, -2);
  cyl(G.shell, 0.03, 0.03, 0.9, M.black, 7, 4.85, -5);
  add(G.shell, new THREE.SphereGeometry(0.09, 12, 8), M.beacon, 7, 5.38, -5);

  /* ================= SERVICES: downpipes, meters, conduit ================= */
  for (const z of [-5.3, 4.8]) {
    pipe(G.shell, [[-8.1, 4.9, z], [-8.1, 0.4, z], [-8.35, 0.2, z]], 0.06, M.coping);
    for (const y of [1, 2.5, 4]) box(G.shell, 0.14, 0.05, 0.18, M.black, -8.06, y, z);
  }
  for (let i = 0; i < 3; i++) {
    const z = -2 + i * 0.55;
    rbox(G.shell, 0.16, 0.5, 0.36, M.metal, -8.09, 1.45, z);
    add(G.shell, new THREE.SphereGeometry(0.11, 12, 8), M.glass, -8.18, 1.53, z);
    pipe(G.shell, [[-8.08, 1.7, z], [-8.08, 3.6 + i * 0.1, z]], 0.025, M.metal);
  }
  rbox(G.shell, 0.2, 0.9, 0.7, M.coping, -8.11, 1.5, 0.2);

  /* ================= ROOF STAIR (rear) ================= */
  const N = 22, run = 6.6, rise = ROOF - 0.15;
  const stairY = x => 0.15 + THREE.MathUtils.clamp((x + 6) / run, 0, 1) * rise;
  for (let i = 0; i < N; i++) {
    const x = -6 + (i + 0.5) * run / N;
    box(G.shell, run / N + 0.03, 0.05, 1.2, M.metal, x, 0.15 + (i + 1) * rise / N - 0.025, -6.75);
  }
  const ang = Math.atan2(rise, run), len = Math.hypot(rise, run);
  for (const z of [-6.14, -7.36]) box(G.shell, len, 0.22, 0.06, M.frame, -2.7, 0.15 + rise / 2 - 0.12, z).rotation.z = ang;
  const ramp = add(G.walk, new THREE.BoxGeometry(len, 0.02, 1.2), M.metal, -2.7, 0.14 + rise / 2, -6.75);
  ramp.rotation.z = ang; ramp.visible = false; ramp.userData.noRay = true; walkables.push(ramp);
  walkables.push(box(G.walk, 1.2, 0.06, 1.45, M.metal, 1.2, ROOF - 0.03, -6.66));
  pipe(G.shell, [[-6, 1.15, -7.36], [0.6, ROOF + 1, -7.36], [1.8, ROOF + 1, -7.36], [1.8, ROOF + 1, -6.05]], 0.03, M.yellow);
  for (let x = -6; x <= 0.61; x += 1.1) cyl(G.shell, 0.022, 0.022, 1, M.yellow, x, stairY(x) + 0.5, -7.36);
  for (const [x, z] of [[1.8, -7.36], [1.8, -6.1]]) cyl(G.shell, 0.022, 0.022, 1, M.yellow, x, ROOF + 0.5, z);
  for (const x of [0.66, 1.74]) box(G.shell, 0.1, ROOF - 0.1, 0.1, M.frame, x, ROOF / 2, -7.28);
  for (let x = -6; x < 0.6; x += 0.3) collide(x, stairY(x), -7.42, x + 0.3, stairY(x) + 1.1, -7.34);
  collide(0.6, ROOF, -7.42, 1.86, ROOF + 1.1, -7.34);
  collide(1.8, ROOF, -7.42, 1.86, ROOF + 1.1, -6);

  /* ================= INTERIOR ARCHITECTURE ================= */
  const inPts = [[-7.7, -5.7], [-7.7, 5.7], [4.88, 5.7], [7.7, 2.88], [7.7, -5.7]];
  walkables.push(slab(G.walk, inPts, 0.1, FLOOR, M.floor));
  slab(G.interior, inPts, CEIL, CEIL + 0.06, M.ceiling);
  sweep(G.interior, [...inPts], [[-0.02, FLOOR], [-0.02, FLOOR + 0.12]], M.frame);

  const inOpt = { outer: M.plaster, h: CEIL, t: 0.14, sGroup: G.interior, dGroup: G.intDyn };
  // Partition: sales floor | stockroom | restroom front
  const part = wall([-7.7, -3.13], [7.7, -3.13], [{ a: 11.65, b: 12.75, y0: 0, y1: 2.4, door: true }], inOpt);
  door(part.d, { x: 11.67, z: -0.07, w: 1.06, h: 2.2, swing: 1.6, style: 'wood', name: 'staff' });
  sign(part.s, 0.7, 0.18, textSign('STAFF ONLY', '#b3241f', '#fff'), 12.2, 2.6, 0.012);
  const rest = wall([6, -5.7], [6, -3.27], [{ a: 0.7, b: 1.7, y0: 0, y1: 2.35, door: true }], inOpt);
  door(rest.d, { x: 0.72, z: -0.07, w: 0.96, h: 2.15, swing: 1.6, style: 'wood', name: 'restroom' });
  sign(rest.s, 0.5, 0.2, textSign('RESTROOM', '#1f4f9c', '#fff'), 1.2, 2.55, -0.152, Math.PI);

  /* ================= MERCHANDISE (instanced) ================= */
  const stock = { box: [], bottle: [], can: [], bag: [] };
  const colors = ['#d9252a', '#f2b01e', '#1767a8', '#2e8b57', '#ee7623', '#7b3fa0', '#eeeae0', '#6b3b22', '#29b6c8', '#e85a8a'];
  const dummy = new THREE.Object3D();
  function item(type, x, y, z, sx, sy, sz, color, ry = 0) {
    dummy.position.set(x, y + sy / 2, z); dummy.scale.set(sx, sy, sz);
    dummy.rotation.set(0, ry + (R() - 0.5) * 0.12, 0); dummy.updateMatrix();
    stock[type].push([dummy.matrix.clone(), color]);
  }
  // Fill a shelf along an axis with runs of identical products
  function fill(type, from, to, y, other, w, h, d, axis = 'x') {
    let col = colors[0], left = 0;
    for (let p = from + w / 2; p <= to - w / 2; p += w * 1.08) {
      if (left-- <= 0) { col = colors[(R() * colors.length) | 0]; left = 2 + ((R() * 3) | 0); }
      if (R() < 0.04) continue;                                 // gaps read as "shopped"
      const x = axis === 'x' ? p : other, z = axis === 'x' ? other : p;
      item(type, x, y, z, axis === 'x' ? w : d, h * (0.95 + R() * 0.05), axis === 'x' ? d : w, col);
    }
  }

  // Gondola aisles
  const tags = textSign('$1.99   2/$3   $0.99   $2.49', '#ffe45c', '#111', 1024, 64);
  function gondola(x0, x1, z) {
    const g = G.interior, L = x1 - x0, cx = (x0 + x1) / 2;
    box(g, L, 0.16, 0.82, M.black, cx, FLOOR + 0.08, z);
    box(g, L, 1.4, 0.04, M.white, cx, FLOOR + 0.86, z);
    for (const x of [x0, x1]) box(g, 0.04, 1.45, 0.82, M.metal, x, FLOOR + 0.87, z);
    const levels = [0.17, 0.53, 0.89, 1.23];
    levels.forEach((ly, i) => {
      for (const s of [-1, 1]) {
        const y = FLOOR + ly, d = i === 0 ? 0.39 : 0.3;
        box(g, L - 0.05, 0.025, d, M.white, cx, y - 0.012, z + s * d / 2);
        sign(g, L - 0.06, 0.045, tags, cx, y - 0.02, z + s * (d + 0.004), s > 0 ? 0 : Math.PI);
        const type = i === 0 ? 'bag' : (i === 2 && s > 0 ? 'can' : 'box');
        const w = type === 'bag' ? 0.24 : type === 'can' ? 0.09 : 0.15;
        fill(type, x0 + 0.05, x1 - 0.05, y, z + s * (d - 0.09), w, type === 'can' ? 0.14 : 0.25 + (i ? 0 : 0.05), type === 'can' ? 0.09 : 0.14);
      }
    });
    collide(x0, 0, z - 0.42, x1, 1.65, z + 0.42);
  }
  gondola(-5.3, 2.6, -0.65); gondola(-5.3, 2.6, 1.3); gondola(-5.3, 2.2, 3.25);

  // Reach-in coolers along the partition
  const header = textSign('COLD DRINKS  •  DAIRY  •  BEER CAVE', '#00704a', '#fff', 2048, 128, 0.6);
  for (let i = 0; i < 10; i++) {
    const x0 = -7.6 + i, cx = x0 + 0.5, g = G.interior;
    box(g, 1, 2.55, 0.05, M.white, cx, FLOOR + 1.275, -3.02);
    for (const x of [x0, x0 + 1]) box(g, 0.05, 2.55, 0.66, M.black, x, FLOOR + 1.275, -2.73);
    box(g, 1, 0.3, 0.68, M.black, cx, FLOOR + 0.15, -2.72);
    box(g, 1, 0.3, 0.68, M.black, cx, FLOOR + 2.4, -2.72);
    for (const x of [x0 + 0.045, x0 + 0.955]) box(g, 0.025, 1.9, 0.025, M.led, x, FLOOR + 1.27, -2.44);
    for (let s = 0; s < 4; s++) {
      const y = FLOOR + 0.33 + s * 0.46;
      box(g, 0.94, 0.02, 0.56, M.metal, cx, y - 0.01, -2.72);
      const type = s === 3 ? 'can' : 'bottle';
      for (const z of [-2.53, -2.72])
        fill(type, x0 + 0.06, x0 + 0.94, y, z, type === 'can' ? 0.09 : 0.1, type === 'can' ? 0.15 : 0.32, type === 'can' ? 0.09 : 0.1);
    }
    door(G.intDyn, { x: x0 + 0.02, z: -2.37, y: FLOOR + 0.3, w: 0.96, h: 1.95, swing: -1.7, style: 'cooler', name: 'cooler' });
  }
  sign(G.interior, 9.9, 0.5, header, -2.6, FLOOR + 2.85, -2.72);
  collide(-7.65, 0, -3.1, 2.45, 2.8, -2.42);

  // Coffee bar + frozen drink machines (west wall)
  {
    const g = G.interior;
    box(g, 0.7, 0.9, 4.6, M.wood, -7.33, FLOOR + 0.45, 1.4);
    rbox(g, 0.78, 0.06, 4.7, M.black, -7.31, FLOOR + 0.93, 1.4);
    for (let z = -0.55; z < 3.5; z += 0.78) box(g, 0.012, 0.66, 0.7, M.wood, -6.97, FLOOR + 0.45, z);
    for (let i = 0; i < 3; i++) {                              // coffee brewers
      const z = -0.4 + i * 0.55;
      rbox(g, 0.42, 0.62, 0.42, M.metal, -7.42, FLOOR + 1.27, z, 0.05);
      box(g, 0.02, 0.1, 0.26, M.black, -7.2, FLOOR + 1.47, z);
      cyl(g, 0.11, 0.13, 0.22, M.black, -7.14, FLOOR + 1.07, z);
    }
    ['#d81e3a', '#1d6fd6'].forEach((c, i) => {                  // slush machines
      const z = 1.85 + i * 0.6;
      rbox(g, 0.5, 0.35, 0.5, M.white, -7.38, FLOOR + 1.14, z, 0.05);
      cyl(g, 0.21, 0.21, 0.45, new THREE.MeshStandardMaterial({ color: c, roughness: 0.25, emissive: c, emissiveIntensity: 0.25 }), -7.36, FLOOR + 1.54, z, 22);
      cyl(g, 0.23, 0.23, 0.08, M.black, -7.36, FLOOR + 1.8, z, 22);
      box(g, 0.1, 0.07, 0.07, M.black, -7.1, FLOOR + 1.29, z);
    });
    for (let i = 0; i < 6; i++) cyl(g, 0.055, 0.045, 0.22 + (i % 3) * 0.06, M.white, -7.25, FLOOR + 1.07 + (i % 3) * 0.03, 3.0 + i * 0.11);
    sign(g, 3.6, 0.55, textSign('FRESH COFFEE  •  FROZEN DRINKS', '#5a2f1a', '#ffd9a0', 1536, 192, 0.5), -7.69, FLOOR + 2.3, 1.2, Math.PI / 2);
    collide(-7.7, 0, -0.95, -6.92, 2, 3.75);
  }

  // Checkout counter
  {
    const g = G.interior, y = FLOOR;
    box(g, 0.7, 0.98, 3.8, M.wood, 5.9, y + 0.49, -0.3);
    rbox(g, 0.86, 0.06, 3.92, M.black, 5.88, y + 1.01, -0.3);
    for (const [h, m] of [[0.78, M.orange], [0.68, M.green], [0.58, M.red]]) box(g, 0.012, 0.07, 3.8, m, 5.543, y + h, -0.3);
    for (let s = 0; s < 3; s++) {                              // candy rack
      box(g, 0.16, 0.02, 3.4, M.metal, 5.45, y + 0.08 + s * 0.15, -0.3);
      fill('box', -2, 1.4, y + 0.09 + s * 0.15, 5.44, 0.13, 0.08, 0.1, 'z');
    }
    for (const z of [-1.3, 0.5]) {                             // registers
      rbox(g, 0.34, 0.1, 0.4, M.black, 5.98, y + 1.09, z);
      cyl(g, 0.025, 0.025, 0.25, M.black, 5.98, y + 1.25, z);
      rbox(g, 0.05, 0.3, 0.42, M.black, 5.95, y + 1.45, z);
      const scr = textSign('TOTAL\n$7.11', '#06253a', '#7ff0ff', 256, 192, 0.9);
      sign(g, 0.37, 0.25, scr, 5.98, y + 1.45, z, Math.PI / 2);
      sign(g, 0.3, 0.18, scr, 5.92, y + 1.45, z, -Math.PI / 2);
    }
    // hot dog roller grill
    rbox(g, 0.55, 0.14, 0.7, M.metal, 5.88, y + 1.11, -0.45);
    for (let i = 0; i < 7; i++) {
      pipe(g, [[5.65 + i * 0.075, y + 1.2, -0.76], [5.65 + i * 0.075, y + 1.2, -0.14]], 0.018, M.metal);
      if (i % 2) pipe(g, [[5.65 + i * 0.075, y + 1.235, -0.65], [5.65 + i * 0.075, y + 1.235, -0.35]], 0.022, M.red);
    }
    box(g, 0.6, 0.35, 0.75, M.glass, 5.88, y + 1.36, -0.45);
    // back counter + overhead rack behind the cashier
    box(g, 0.42, 0.65, 4.2, M.wood, 7.48, y + 0.33, -0.3);
    rbox(g, 0.46, 0.04, 4.25, M.black, 7.47, y + 0.67, -0.3);
    box(g, 0.34, 0.65, 3.8, M.black, 6.95, 3.05, -0.3);
    for (let s = 0; s < 2; s++) fill('box', -2.15, 1.55, 2.76 + s * 0.3, 6.77, 0.1, 0.2, 0.07, 'z');
    for (const z of [-2.1, 1.5]) cyl(g, 0.015, 0.015, 0.14, M.metal, 6.95, 3.43, z);
    collide(5.4, 0, -2.25, 6.33, 1.25, 1.65);
    collide(7.25, 0, -2.45, 7.7, 0.9, 1.85);
  }

  // Low magazine / snack racks under the front windows
  for (const x of [-6.1, -2.6, 0.9]) {
    box(G.interior, 2.3, 0.14, 0.34, M.black, x, FLOOR + 0.07, 5.52);
    for (let s = 0; s < 2; s++) {
      box(G.interior, 2.3, 0.025, 0.3, M.metal, x, FLOOR + 0.18 + s * 0.3, 5.52);
      fill('bag', x - 1.1, x + 1.1, FLOOR + 0.2 + s * 0.3, 5.52, 0.22, 0.25, 0.1);
    }
    collide(x - 1.15, 0, 5.34, x + 1.15, 0.85, 5.7);
  }

  // ATM and ice cream chest
  rbox(G.interior, 0.6, 1.5, 0.55, M.blue, 3.2, FLOOR + 0.75, 5.38, 0.06);
  sign(G.interior, 0.46, 0.4, textSign('ATM\nINSERT CARD', '#08203c', '#8fe0ff', 256, 224, 0.8), 3.2, FLOOR + 1.18, 5.1, Math.PI);
  collide(2.9, 0, 5.1, 3.5, 1.7, 5.66);
  rbox(G.interior, 1.5, 0.8, 0.75, M.white, 3.9, FLOOR + 0.4, -2.55, 0.08);
  box(G.interior, 1.36, 0.03, 0.64, M.glass, 3.9, FLOOR + 0.83, -2.55);
  sign(G.interior, 1.1, 0.3, textSign('ICE CREAM', '#e85a8a', '#fff'), 3.9, FLOOR + 0.45, -2.17);
  collide(3.15, 0, -2.95, 4.65, 1.05, -2.15);

  // Stockroom racking + restroom fixtures
  for (const x of [-6.3, -3.8, -1.3, 1.2]) {
    for (const dx of [-1, 1]) for (const dz of [-0.28, 0.28]) box(G.interior, 0.05, 2.4, 0.05, M.blue, x + dx, FLOOR + 1.2, -5.35 + dz);
    for (const y of [0.15, 0.9, 1.65, 2.35]) {
      box(G.interior, 2.05, 0.04, 0.62, M.metal, x, FLOOR + y, -5.35);
      if (y < 2) for (let i = -0.7; i <= 0.7; i += 0.68) if (R() > 0.15) {
        const h = 0.3 + R() * 0.3;
        box(G.interior, 0.55, h, 0.48, M.cardboard, x + i, FLOOR + y + h / 2 + 0.02, -5.35);
        box(G.interior, 0.08, 0.004, 0.49, M.yellow, x + i, FLOOR + y + h + 0.023, -5.35);
      }
    }
    collide(x - 1.05, 0, -5.68, x + 1.05, 2.6, -5.02);
  }
  cyl(G.interior, 0.22, 0.15, 0.42, M.white, 7.25, FLOOR + 0.21, -5.15, 20);
  add(G.interior, new THREE.TorusGeometry(0.21, 0.045, 8, 24), M.white, 7.25, FLOOR + 0.44, -5.15).rotation.x = Math.PI / 2;
  rbox(G.interior, 0.48, 0.45, 0.2, M.white, 7.25, FLOOR + 0.65, -5.55);
  rbox(G.interior, 0.4, 0.14, 0.5, M.white, 7.45, FLOOR + 0.82, -4, 0.06);
  box(G.interior, 0.02, 0.7, 0.5, M.metal, 7.69, FLOOR + 1.55, -4);
  collide(6.95, 0, -5.7, 7.6, 0.9, -4.85); collide(7.2, 0, -4.3, 7.7, 1, -3.7);

  // Aisle signs, clock, ceiling vents, sprinklers
  [['SNACKS', -3.5, 0.33], ['CANDY', 0.6, 0.33], ['GROCERY', -1.4, 2.3]].forEach(([t, x, z]) => {
    const m = textSign(t, '#00704a', '#fff');
    sign(G.interior, 1.1, 0.28, m, x, 2.75, z); sign(G.interior, 1.1, 0.28, m, x, 2.75, z - 0.01, Math.PI);
    for (const dx of [-0.45, 0.45]) cyl(G.interior, 0.006, 0.006, 0.6, M.metal, x + dx, 3.19, z - 0.005, 6);
  });
  for (const [x, z] of [[-3, 2.3], [1, 0.3], [4.5, 3]]) {
    box(G.interior, 0.55, 0.02, 0.55, M.metal, x, CEIL - 0.01, z);
    for (let i = -2; i <= 2; i++) box(G.interior, 0.5, 0.012, 0.025, M.black, x, CEIL - 0.026, z + i * 0.09);
    cyl(G.interior, 0.02, 0.04, 0.09, M.metal, x + 1.3, CEIL - 0.05, z);
  }

  /* ================= LIGHTING ================= */
  for (const x of [-5.5, -2, 1.5, 4.6]) for (const z of [-1.6, 0.35, 2.3, 4.3]) {
    if (x > 4 && z > 4) continue;
    box(G.interior, 1.25, 0.03, 0.38, M.white, x, CEIL - 0.015, z);
    box(G.interior, 1.15, 0.015, 0.3, M.led, x, CEIL - 0.035, z);
  }
  function light(group, color, intensity, dist, x, y, z) {
    const l = new THREE.PointLight(color, intensity, dist, 2);
    l.position.set(x, y, z); l.userData.base = intensity; group.add(l);
  }
  for (const [x, z] of [[-4.5, 2.3], [0.5, 2.3], [-4.5, -1.6], [0.5, -1.6], [5.5, 0.8]]) light(G.intLights, '#f4f7ff', 11, 9, x, 3.1, z);
  light(G.intLights, '#ffe8c0', 6, 6, 0, 3.1, -4.4);
  light(G.intLights, '#ffffff', 2.5, 3.5, 6.9, 3, -4.4);
  for (const [x, z] of [[-4, 7], [2, 7], [7.8, 6], [9.2, 0]]) light(G.extLights, '#ffd29a', 14, 9, x, 2.75, z);
  light(G.extLights, '#ffd29a', 8, 7, 5.5, 2.5, -6.7);
  light(G.extLights, '#ff2010', 5, 6, 7, 5.5, -5);

  /* ================= SITE ================= */
  function car(x, z, ry, color, suv) {
    const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = ry; G.site.add(g);
    const paint = new THREE.MeshPhysicalMaterial({ color, roughness: 0.3, metalness: 0.45, clearcoat: 1 });
    const ext = (pts, width, mat) => {
      const s = new THREE.Shape(pts.map(p => new THREE.Vector2(...p)));
      const geo = new THREE.ExtrudeGeometry(s, { depth: width, bevelEnabled: true, bevelSize: 0.07, bevelThickness: 0.08, bevelSegments: 3 });
      geo.translate(0, 0, -width / 2); return add(g, geo, mat);
    };
    ext([[-2.2, 0.38], [2.15, 0.38], [2.25, 0.75], [1.9, 0.94], [0.95, 1.05], [-2.15, 1.08], [-2.25, 0.7]], 1.66, paint);
    const rear = suv ? -2.05 : -1.45, top = suv ? 1.82 : 1.55;
    ext([[rear, 1.1], [0.9, 1.08], [0.3, top - 0.05], [rear + 0.25, top - 0.05]], 1.55, M.carGlass);
    ext([[rear + 0.23, top - 0.04], [0.32, top - 0.04], [0.15, top + 0.03], [rear + 0.35, top + 0.03]], 1.52, paint);
    for (const px of [-0.4, rear + 0.3]) box(g, 0.09, top - 1.1, 1.72, paint, px, (top + 1.1) / 2, 0);
    for (const wx of [-1.42, 1.42]) for (const s of [-1, 1]) {
      cyl(g, 0.37, 0.37, 0.26, M.rubber, wx, 0.37, s * 0.82, 24).rotation.x = Math.PI / 2;
      cyl(g, 0.22, 0.22, 0.28, M.metal, wx, 0.37, s * 0.82, 16).rotation.x = Math.PI / 2;
    }
    for (const s of [-0.55, 0.55]) {
      rbox(g, 0.06, 0.13, 0.36, M.white, 2.3, 0.76, s);
      rbox(g, 0.06, 0.15, 0.3, M.red, -2.31, 0.82, s);
      rbox(g, 0.18, 0.12, 0.2, paint, 0.82, 1.15, s * 1.75);
    }
    g.updateMatrix();
    const b = new THREE.Box3(V3(-2.35, 0, -0.95), V3(2.35, 1.8, 0.95)).applyMatrix4(g.matrix);
    collide(b.min.x, b.min.y, b.min.z, b.max.x, b.max.y, b.max.z);
  }

  function newsBox(x, z, mat, title, ry = 0) {
    const g = new THREE.Group(); g.position.set(x, 0.15, z); g.rotation.y = ry; G.site.add(g);
    for (const dx of [-0.17, 0.17]) box(g, 0.05, 0.3, 0.3, M.black, dx, 0.15, 0);
    rbox(g, 0.48, 0.8, 0.42, mat, 0, 0.7, 0, 0.06);
    box(g, 0.36, 0.34, 0.012, M.carGlass, 0, 0.75, 0.212);
    sign(g, 0.34, 0.14, textSign(title, '#f4f1e6', '#111', 256, 96), 0, 0.99, 0.216);
    collide(x - 0.26, 0, z - 0.24, x + 0.26, 1.25, z + 0.24);
  }

  if (site) {
    const walk = [[-9.5, -9.5], [-9.5, 9.5], [9, 9.5], [11.5, 7], [11.5, -9.5]];
    walkables.push(slab(G.walk, walk, 0, 0.15, M.sidewalk));
    sweep(G.site, [[-9.5, 9.5], [9, 9.5], [11.5, 7], [11.5, -9.5]], [[0.16, 0], [0.16, 0.14], [0, 0.155]], M.stone);
    walkables.push(slab(G.walk, [[-13, 9.66], [-13, 18], [20, 18], [20, -9.5], [11.66, -9.5], [11.66, 7.07], [9.07, 9.66]], -0.05, 0.012, M.asphalt));
    const paint = new THREE.MeshStandardMaterial({ color: '#dedcd2', roughness: 0.85 });
    for (let i = 0; i < 9; i++) {                              // crosswalks
      box(G.site, 2.6, 0.006, 0.42, paint, 7.2, 0.017, 10.2 + i * 0.85);
      box(G.site, 0.42, 0.006, 2.6, paint, 12.2 + i * 0.85, 0.017, 5);
    }
    box(G.site, 18, 0.006, 0.12, M.yellow, -4, 0.017, 14);
    box(G.site, 0.12, 0.006, 12, M.yellow, 16, 0.017, -3.5);
    const pad = new THREE.Group(); pad.position.set(9.9, 0.158, 7.9); pad.rotation.y = Math.PI / 4; G.site.add(pad);
    box(pad, 1.7, 0.015, 0.8, M.yellow, 0, 0, 0);
    for (let i = -7; i <= 7; i++) for (let j = -3; j <= 3; j++) cyl(pad, 0.022, 0.032, 0.018, M.yellow, i * 0.11, 0.014, j * 0.11, 8);

    car(-6.5, 11.1, 0, '#e8e9e6', true); car(1.2, 11.1, 0, '#8d949b', false);
    car(13.1, -3.6, Math.PI / 2, '#b9bec2', true);

    newsBox(-1.15, 6.4, M.red, 'DAILY NEWS'); newsBox(-0.55, 6.4, M.blue, 'THE TIMES'); newsBox(0.05, 6.4, M.green, 'WEEKLY');
    newsBox(8.45, -3.55, M.red, 'METRO', Math.PI / 2);

    // Bagged-ice freezer
    rbox(G.site, 1.55, 1.75, 0.75, M.white, 3.55, 1.03, 6.52, 0.07);
    for (const x of [3.18, 3.92]) { box(G.site, 0.68, 0.95, 0.03, M.metal, x, 0.85, 6.9); box(G.site, 0.04, 0.3, 0.06, M.black, x + 0.22, 0.95, 6.93); }
    sign(G.site, 1.35, 0.42, textSign('ICE', '#1767c4', '#fff', 512, 160, 0.4), 3.55, 1.62, 6.9);
    collide(2.75, 0, 6.12, 4.35, 1.95, 6.93);
    // Red vending machine on the side street
    rbox(G.site, 0.7, 1.85, 0.95, M.red, 8.48, 1.08, -5.0, 0.07);
    sign(G.site, 0.72, 1.2, textSign('ICE\nCOLD\nSODA', '#c4151c', '#fff', 256, 448, 0.5), 8.836, 1.27, -5.0, Math.PI / 2);
    collide(8.1, 0, -5.5, 8.85, 2.05, -4.5);

    for (const [x, z] of [[7.35, 6.0], [8.0, 5.35], [8.65, 4.7]]) {   // bollards
      cyl(G.site, 0.085, 0.085, 0.95, M.yellow, x, 0.62, z);
      add(G.site, new THREE.SphereGeometry(0.085, 12, 8), M.yellow, x, 1.09, z);
      collide(x - 0.09, 0, z - 0.09, x + 0.09, 1.2, z + 0.09);
    }
    for (let i = 0; i < 4; i++) {                              // bike rack
      const x = -6.9 + i * 0.5;
      pipe(G.site, [[x, 0.15, 7.7], [x, 0.9, 7.7], [x, 0.9, 8.4], [x, 0.15, 8.4]], 0.028, M.metal);
    }
    collide(-7, 0, 7.65, -5.3, 1, 8.45);
    // Street lamps + signal
    for (const [x, z] of [[-8.8, 8.9], [10.9, -7.5]]) {
      cyl(G.site, 0.07, 0.13, 5.6, M.frame, x, 2.95, z);
      pipe(G.site, [[x, 5.7, z], [x + 0.2, 6.1, z], [x + 0.9, 6.1, z]], 0.05, M.frame);
      rbox(G.site, 0.55, 0.16, 0.3, M.frame, x + 1.05, 6.07, z);
      box(G.site, 0.4, 0.03, 0.22, M.lamp, x + 1.05, 5.975, z);
      light(G.extLights, '#ffe0b0', 45, 14, x + 1.05, 5.8, z);
      collide(x - 0.13, 0, z - 0.13, x + 0.13, 6, z + 0.13);
    }
    cyl(G.site, 0.07, 0.09, 3.6, M.frame, 11.1, 1.95, 6.6);
    rbox(G.site, 0.32, 0.9, 0.32, M.black, 11.1, 4.0, 6.6, 0.05);
    [M.beacon, M.yellow, M.green].forEach((m, i) => add(G.site, new THREE.SphereGeometry(0.095, 12, 8), m, 11.1, 4.27 - i * 0.27, 6.75));
    collide(11.0, 0, 6.5, 11.2, 4.5, 6.7);
    // Street trees
    for (const [x, z] of [[-9, 2], [-9, -4]]) {
      cyl(G.site, 0.09, 0.14, 2.6, M.wood, x, 1.45, z);
      for (let i = 0; i < 16; i++) add(G.site, new THREE.IcosahedronGeometry(0.35 + R() * 0.25, 1), M.leaf, x + (R() - 0.5) * 1.1, 3 + R() * 1.3, z + (R() - 0.5) * 1.3);
      collide(x - 0.14, 0, z - 0.14, x + 0.14, 3, z + 0.14);
    }
    // Dumpster
    rbox(G.site, 2.0, 1.15, 1.2, M.green, 3.3, 0.85, -8.0, 0.06);
    for (const x of [2.8, 3.8]) rbox(G.site, 0.98, 0.07, 1.28, M.black, x, 1.47, -8.0);
    for (let x = 2.5; x <= 4.1; x += 0.4) box(G.site, 0.06, 1.0, 0.04, M.green, x, 0.85, -7.38);
    for (const x of [2.5, 4.1]) for (const z of [-8.45, -7.55]) cyl(G.site, 0.11, 0.11, 0.08, M.rubber, x, 0.26, z).rotation.z = Math.PI / 2;
    collide(2.3, 0, -8.65, 4.3, 1.55, -7.35);
  }

  /* ================= PICKABLE PROPS (origin at base) ================= */
  function prop(name, x, y, z, h, build) {
    const g = new THREE.Group();
    g.name = name; g.position.set(x, y, z);
    g.userData = { pickable: true, name, height: h };
    build(g); G.props.add(g); pickables.push(g);
  }
  const cone = (x, z) => prop('cone', x, 0.15, z, 0.72, g => {
    rbox(g, 0.42, 0.05, 0.42, M.black, 0, 0.025, 0, 0.015);
    cyl(g, 0.035, 0.16, 0.68, M.orange, 0, 0.39, 0, 18);
    cyl(g, 0.082, 0.108, 0.13, M.white, 0, 0.43, 0, 18);
  });
  const crate = (x, y, z, mat) => prop('crate', x, y, z, 0.32, g => {
    box(g, 0.45, 0.04, 0.35, mat, 0, 0.02, 0);
    for (const yy of [0.14, 0.29]) {
      for (const s of [-1, 1]) { box(g, 0.45, 0.06, 0.025, mat, 0, yy, s * 0.163); box(g, 0.025, 0.06, 0.35, mat, s * 0.213, yy, 0); }
    }
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(g, 0.04, 0.32, 0.04, mat, sx * 0.205, 0.16, sz * 0.155);
  });
  const extinguisher = (x, y, z) => prop('extinguisher', x, y, z, 0.55, g => {
    cyl(g, 0.085, 0.085, 0.42, M.red, 0, 0.21, 0);
    cyl(g, 0.03, 0.06, 0.08, M.black, 0, 0.46, 0);
    box(g, 0.13, 0.025, 0.035, M.black, 0.04, 0.52, 0);
    pipe(g, [[0, 0.49, 0], [-0.11, 0.43, 0], [-0.1, 0.18, 0]], 0.012, M.black);
  });
  const carton = (x, y, z, s = 0.42) => prop('box', x, y, z, s, g => {
    rbox(g, s, s, s * 0.85, M.cardboard, 0, s / 2, 0, 0.012);
    box(g, 0.07, 0.004, s * 0.85, M.yellow, 0, s + 0.002, 0);
  });
  const chair = (x, z, ry) => prop('chair', x, FLOOR, z, 0.9, g => {
    g.rotation.y = ry;
    rbox(g, 0.44, 0.06, 0.44, M.blue, 0, 0.47, 0); rbox(g, 0.44, 0.34, 0.05, M.blue, 0, 0.76, -0.2);
    for (const a of [-0.18, 0.18]) for (const b of [-0.18, 0.18]) cyl(g, 0.018, 0.018, 0.45, M.metal, a, 0.225, b, 8);
    for (const a of [-0.18, 0.18]) cyl(g, 0.018, 0.018, 0.3, M.metal, a, 0.6, -0.2, 8);
  });
  const barrel = (x, z, mat) => prop('barrel', x, FLOOR, z, 0.9, g => {
    cyl(g, 0.29, 0.29, 0.9, mat, 0, 0.45, 0, 24);
    for (const y of [0.03, 0.3, 0.6, 0.87]) add(g, new THREE.TorusGeometry(0.292, 0.015, 6, 28), M.metal, 0, y, 0).rotation.x = Math.PI / 2;
  });
  const bin = (x, y, z) => prop('trashcan', x, y, z, 0.95, g => {
    cyl(g, 0.27, 0.23, 0.85, M.frame, 0, 0.425, 0, 20);
    for (let i = 0; i < 16; i++) { const a = i / 16 * Math.PI * 2; box(g, 0.035, 0.72, 0.02, M.coping, Math.cos(a) * 0.265, 0.43, Math.sin(a) * 0.265, -a + Math.PI / 2); }
    cyl(g, 0.16, 0.29, 0.1, M.black, 0, 0.9, 0, 20);
  });
  const basket = (x, y, z) => prop('basket', x, y, z, 0.22, g => {
    box(g, 0.4, 0.025, 0.28, M.red, 0, 0.012, 0);
    for (const s of [-1, 1]) { box(g, 0.42, 0.2, 0.018, M.red, 0, 0.11, s * 0.14); box(g, 0.018, 0.2, 0.28, M.red, s * 0.205, 0.11, 0); }
    pipe(g, [[-0.19, 0.2, 0], [-0.1, 0.29, 0], [0.1, 0.29, 0], [0.19, 0.2, 0]], 0.012, M.black);
  });
  const tool = (x, y, z) => prop('mop', x, y, z, 1.35, g => {
    cyl(g, 0.017, 0.017, 1.3, M.wood, 0, 0.72, 0, 8);
    rbox(g, 0.32, 0.09, 0.13, M.white, 0, 0.06, 0);
  });

  if (site) { cone(9.2, -1.2); cone(-3.5, 8.9); cone(5.3, -7.6); bin(6.35, 0.15, 6.45); bin(8.55, 0.15, -2.6); crate(-7.4, 0.15, -7.8, M.blue); crate(-7.4, 0.47, -7.8, M.red); }
  extinguisher(4.5, FLOOR, 5.45); extinguisher(3.6, FLOOR, -3.45);
  for (let i = 0; i < 3; i++) basket(4.35, FLOOR + i * 0.09, 4.7);
  carton(-6.8, FLOOR, -4.2); carton(-6.75, FLOOR + 0.42, -4.2, 0.34); carton(-6.2, FLOOR, -3.9, 0.5); carton(-4.4, FLOOR, 4.4);
  crate(2.6, FLOOR, -4.2, M.red); crate(2.6, FLOOR + 0.32, -4.2, M.red); crate(2.05, FLOOR, -4.2, M.blue);
  chair(0.4, -4.1, 0.6); chair(6.9, 0.9, -Math.PI / 2);
  barrel(-2.8, -4.25, M.blue); barrel(-2.15, -4.3, M.blue);
  tool(3.2, FLOOR, -5.45);
  prop('donut box', 5.9, FLOOR + 1.04, 1.2, 0.09, g => rbox(g, 0.34, 0.09, 0.3, M.orange, 0, 0.045, 0));
  prop('coffee cup', 5.75, FLOOR + 1.04, 0.05, 0.16, g => { cyl(g, 0.055, 0.042, 0.15, M.white, 0, 0.075, 0); cyl(g, 0.06, 0.06, 0.02, M.red, 0, 0.16, 0); });

  /* ================= build instanced stock ================= */
  const bottleGeo = new THREE.LatheGeometry([[0, -0.5], [0.45, -0.5], [0.5, -0.4], [0.5, 0.15], [0.2, 0.36], [0.19, 0.45], [0.25, 0.46], [0.25, 0.5], [0, 0.5]].map(p => new THREE.Vector2(...p)), 10);
  const bagGeo = new THREE.BoxGeometry(1, 1, 1, 2, 6, 2);
  const bp = bagGeo.attributes.position;
  for (let i = 0; i < bp.count; i++) bp.setZ(i, bp.getZ(i) * (1 - Math.pow(Math.abs(bp.getY(i)) * 2, 4) * 0.85));
  bagGeo.computeVertexNormals();
  const label = signMaterial(128, 128, g => {
    g.fillStyle = '#fff'; g.fillRect(0, 0, 128, 128);
    g.fillStyle = '#c9c9c9'; g.fillRect(0, 0, 128, 14); g.fillRect(0, 104, 128, 24);
    g.fillStyle = '#fff6c8'; g.beginPath(); g.ellipse(64, 62, 50, 26, -0.2, 0, 7); g.fill();
    g.fillStyle = '#555'; g.font = 'bold 26px Arial'; g.textAlign = 'center'; g.fillText('TASTY', 64, 70);
  });
  const geos = { box: new THREE.BoxGeometry(1, 1, 1), bottle: bottleGeo, can: new THREE.CylinderGeometry(0.5, 0.5, 1, 10), bag: bagGeo };
  for (const [type, list] of Object.entries(stock)) {
    const im = new THREE.InstancedMesh(geos[type], label, list.length), c = new THREE.Color();
    list.forEach(([m, col], i) => { im.setMatrixAt(i, m); im.setColorAt(i, c.set(col)); });
    im.receiveShadow = true;
    G.interior.add(im);
  }

  /* ================= merge static geometry (draw-call reduction) ================= */
  root.updateMatrixWorld(true);
  function bake(group) {
    const byMat = new Map(), dead = [];
    group.traverse(o => {
      if (!o.isMesh || o.isInstancedMesh) return;
      const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
      for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
      g.clearGroups(); g.applyMatrix4(o.matrixWorld);
      if (!byMat.has(o.material)) byMat.set(o.material, []);
      byMat.get(o.material).push(g); dead.push(o);
    });
    dead.forEach(o => { o.removeFromParent(); o.geometry.dispose(); });
    for (const [mat, list] of byMat) {
      const m = add(group, mergeGeometries(list, false), mat);
      list.forEach(g => g.dispose());
      m.matrixAutoUpdate = false;
    }
  }
  bake(G.shell); bake(G.interior); bake(G.site);

  /* ================= public API ================= */
  function refreshColliders() {
    root.updateMatrixWorld(true);
    colliders.length = 0;                                       // same array reference is kept
    for (const { obj, box: b } of colliderDefs) {
      const e = obj.matrixWorld.elements;
      const skew = Math.min(Math.abs(e[0]), Math.abs(e[2])) > 0.02;
      const n = skew ? Math.ceil((b.max.x - b.min.x) / 0.3) : 1; // slice angled walls into tight AABBs
      const step = (b.max.x - b.min.x) / n;
      for (let i = 0; i < n; i++) {
        const s = b.clone();
        s.min.x = b.min.x + i * step; s.max.x = s.min.x + step;
        colliders.push(s.applyMatrix4(obj.matrixWorld));
      }
    }
    for (const d of doors) { doorBoxes(d); colliders.push(...d.boxes); }
  }

  function place(x, y, z, ry = 0) {
    root.position.set(x, y, z); root.rotation.y = ry;
    refreshColliders();
  }

  let elapsed = 0;
  const center = V3();
  function update(dt, camera) {
    elapsed += dt;
    for (const d of doors) {
      const target = d.hinge.userData.open ? 1 : 0;
      if (d.t === target) continue;
      d.t = THREE.MathUtils.clamp(d.t + Math.sign(target - d.t) * dt * 1.8, 0, 1);
      d.hinge.rotation.y = d.swing * THREE.MathUtils.smootherstep(d.t, 0, 1);
      doorBoxes(d);
    }
    for (const f of spinners) f.rotation.y += dt * 7;
    M.beacon.emissiveIntensity = Math.sin(elapsed * 4) > 0 ? 2.5 : 0.15;
    if (camera) {                                               // distance culling for large maps
      const dist = camera.position.distanceTo(root.getWorldPosition(center));
      G.interior.visible = G.intDyn.visible = dist < 90;
      G.props.visible = dist < 140;
    }
  }

  const ray = new THREE.Raycaster();
  function interact(camera, reach = 3) {
    ray.setFromCamera({ x: 0, y: 0 }, camera); ray.far = reach;
    for (const hit of ray.intersectObject(root, true)) {
      if (hit.object.userData.noRay) continue;
      for (let o = hit.object; o && o !== root; o = o.parent)
        if (o.userData.interactive === 'door') { o.userData.toggle(); return o; }
      if (!hit.object.material?.transparent) return null;       // blocked by something solid
    }
    return null;
  }

  function setTimeOfDay(hour) {
    const sun = Math.sin((hour - 6) / 12 * Math.PI);
    const night = 1 - THREE.MathUtils.smoothstep(sun, -0.1, 0.35);
    G.extLights.children.forEach(l => { l.intensity = l.userData.base * night; });
    G.intLights.children.forEach(l => { l.intensity = l.userData.base * (0.55 + 0.45 * night); });
    glowMats.forEach(m => {
      if (m === M.lamp) m.emissiveIntensity = 0.1 + 2.2 * night;
      else if (m !== M.beacon) m.emissiveIntensity = m.userData.glow * (0.3 + 1.1 * night);
    });
    M.led.emissiveIntensity = 1.1 + night * 0.7;
  }

  function dispose() {
    root.removeFromParent();
    root.traverse(o => {
      o.geometry?.dispose();
      [o.material].flat().filter(Boolean).forEach(m => {
        for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap']) m[k]?.dispose();
        m.dispose();
      });
    });
  }

  scene.add(root);
  place(position.x, position.y, position.z, rotationY);
  setTimeOfDay(14);

  return {
    group: root, colliders, walkables, doors, pickables,
    lights: { interior: G.intLights, exterior: G.extLights },
    materials: M, update, interact, setTimeOfDay, place, refreshColliders, dispose
  };
}