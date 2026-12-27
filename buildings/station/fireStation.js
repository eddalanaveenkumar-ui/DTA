import * as THREE from 'three';
import { Kit, V } from './kit.js';
import { createMaterials, textTexture, mapTexture, hash } from './textures.js';
import { makeProp, makeTruck, makeLandscape, makeApron } from './props.js';

/**
 * Volunteer / Forest Fire Station. Front faces +Z, anchored at (0,0,0).
 * options: position, rotationY (use 90° steps for tight AABBs), signText,
 *          textureSize, trees, trucks, ground
 */
export function createBuilding(scene, materials = {}, options = {}) {
  const opt = { signText: 'VOLUNTEER FIRE STATION', textureSize: 1024, trees: true, trucks: true, ground: true, rotationY: 0, ...options };
  const M = { ...createMaterials(opt.textureSize), ...materials };
  const root = new THREE.Group(); root.name = 'VolunteerFireStation';
  const k = new Kit();
  const walkables = [], pickables = [], doors = [];
  const lights = { interior: new THREE.Group(), exterior: new THREE.Group() };
  root.add(lights.interior, lights.exterior);

  /* ================= helpers ================= */
  const walkMat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  const walk = pts => {                                   // 4 corners -> invisible walkable
    const g = new THREE.BufferGeometry().setFromPoints(pts.map(p => V(...p)));
    g.setIndex([0, 1, 2, 0, 2, 3]); g.computeVertexNormals();
    const m = new THREE.Mesh(g, walkMat); m.visible = false; m.userData.walkable = true;
    root.add(m); walkables.push(m);
  };
  const flatWalk = (x0, x1, z0, z1, y) => walk([[x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0]]);

  // wall-local frame: a = along wall, n = offset toward outside
  const frame = (axis, at, out, kit = k) => (a0, a1, y0, y1, n0, n1, mat, collide) => {
    const p = at + out * n0, q = at + out * n1;
    if (axis === 'x') kit.box(a0, y0, Math.min(p, q), a1, y1, Math.max(p, q), mat, collide);
    else kit.box(Math.min(p, q), y0, a0, Math.max(p, q), y1, a1, mat, collide);
  };
  const wall = ({ axis, at, out, from, to, y0 = 0, y1, t = 0.24, ext = M.siding, int = M.interior, open = [] }) => {
    const mats = axis === 'x'
      ? { all: M.trim, pz: out > 0 ? ext : int, nz: out > 0 ? int : ext }
      : { all: M.trim, px: out > 0 ? ext : int, nx: out > 0 ? int : ext };
    const f = frame(axis, at, out);
    const seg = (a, b, c, d) => { if (b - a > 0.001 && d - c > 0.001) f(a, b, c, d, -t / 2, t / 2, mats, true); };
    let cur = from;
    for (const o of [...open].sort((p, q) => p[0] - q[0])) {
      const [a, b, oy0, oy1] = o;
      seg(cur, a, y0, y1); seg(a, b, y0, oy0); seg(a, b, oy1, y1); cur = b;
    }
    seg(cur, to, y0, y1);
  };
  const windowUnit = (axis, at, out, a, b, y0, y1, t = 0.24) => {
    const f = frame(axis, at, out), e = t / 2, fr = 0.08, mid = (a + b) / 2, my = (y0 + y1) / 2;
    f(a, a + fr, y0, y1, -0.04, 0.06, M.trim); f(b - fr, b, y0, y1, -0.04, 0.06, M.trim);
    f(a, b, y1 - fr, y1, -0.04, 0.06, M.trim); f(a, b, y0, y0 + fr, -0.04, 0.06, M.trim);
    f(mid - 0.025, mid + 0.025, y0, y1, -0.02, 0.035, M.white);
    f(a, b, my - 0.025, my + 0.025, -0.02, 0.035, M.white);
    f(a + fr, b - fr, y0 + fr, y1 - fr, -0.006, 0.006, M.glass);
    for (const side of [1, -1]) {             // exterior & interior casings
      const n0 = side * e, n1 = side * (e + 0.05);
      f(a - 0.11, a, y0, y1, n0, n1, M.trim); f(b, b + 0.11, y0, y1, n0, n1, M.trim);
      f(a - 0.15, b + 0.15, y1, y1 + 0.14, n0, side * (e + 0.08), M.trim);
    }
    f(a - 0.16, b + 0.16, y0 - 0.08, y0, 0, e + 0.14, M.trim);            // sill
    f(a - 0.11, b + 0.11, y0 - 0.06, y0, -e - 0.1, -e, M.interior);
    k.solid(...(axis === 'x' ? [a, y0, at - 0.05, b, y1, at + 0.05] : [at - 0.05, y0, a, at + 0.05, y1, b]));
  };
  const wainscot = (axis, at, out, a, b, h = 0.95, t = 0.24) => {
    const f = frame(axis, at, out), e = t / 2;
    f(a, b, 0, h, e, e + 0.14, M.stone, true);
    f(a - 0.02, b + 0.02, h, h + 0.09, e, e + 0.19, M.concrete);
    for (let x = a + 0.2, i = 0; x < b - 0.2; x += 0.36, i++) {          // proud face stones
      const y = 0.18 + hash(i, Math.round(a * 7)) * (h - 0.4);
      const p = at + out * (e + 0.13);
      k.rbox(M.stone, axis === 'x' ? 0.3 : 0.1, 0.2, axis === 'x' ? 0.1 : 0.3, axis === 'x' ? x : p, y, axis === 'x' ? p : x, 0.045);
    }
  };
  const roofUVx = p => [p.z, Math.abs(p.x) * 1.14];
  const roofUVz = p => [p.x, Math.abs(p.z + 1.5) * 1.066];
  const mainY = x => 7.72 - Math.abs(x) * (3 / 5.5);
  const wingY = z => 4.87 - Math.abs(z + 1.5) * (1.65 / 4.5);
  const mainRoof = (x0, x1, z0, z1) => k.slab([[x0, mainY(x0), z1], [x1, mainY(x1), z1], [x1, mainY(x1), z0], [x0, mainY(x0), z0]], 0.12, M.roof, M.interior, M.trim, roofUVx);
  const wingRoof = (x0, x1, z0, z1) => k.slab([[x0, wingY(z0 < -1.5 && z1 <= -1.5 ? z1 : z1), z1], [x1, wingY(z1), z1], [x1, wingY(z0), z0], [x0, wingY(z0), z0]], 0.12, M.roof, M.interior, M.trim, roofUVz);

  /* ================= floors ================= */
  k.box(-5.6, -0.3, -7, 5.6, 0.07, 7, M.concrete); flatWalk(-5.5, 5.5, -7, 7.15, 0.07);
  k.box(-11.55, -0.3, -6.05, -5.6, 0.08, 3.05, M.floorWood); flatWalk(-11.5, -5.4, -6, 3.1, 0.08);
  for (const x of [-4.35, -0.35, 0.25, 4.25]) k.box(x, 0.071, -5, x + 0.1, 0.074, 6.8, M.yellow);  // bay lines
  for (const x of [-2.3, 2.3]) {
    k.box(x - 0.2, 0.071, -2, x + 0.2, 0.076, 2, M.black);                 // trench drain
    for (let z = -1.95; z < 2; z += 0.12) k.box(x - 0.18, 0.076, z, x + 0.18, 0.082, z + 0.04, M.metal);
  }
  k.box(-4.4, -0.2, 7.1, 4.4, 0.04, 8.2, M.concrete);                      // apron slab

  /* ================= main hall walls ================= */
  const archY = dx => 3.3 + 0.6 * (1 - (dx / 1.8) ** 2);
  wall({ axis: 'x', at: 7, out: 1, from: -5.62, to: 5.62, y1: 4.6, open: [[-4.1, -0.5, 0, 3.9], [0.5, 4.1, 0, 3.9]] });
  wall({ axis: 'x', at: -7, out: -1, from: -5.62, to: 5.62, y1: 4.6, open: [[-3.5, -2.1, 1.35, 2.55], [-0.6, 0.8, 1.35, 2.55], [2.6, 3.7, 0, 2.25]] });
  wall({ axis: 'z', at: 5.5, out: 1, from: -6.88, to: 6.88, y1: 4.6, open: [[-5, -3.8, 1.3, 2.7], [-0.6, 0.2, 1.3, 2.7], [3.2, 4.4, 1.3, 2.7]] });
  wall({ axis: 'z', at: -5.5, out: -1, from: -6.88, to: -6, y1: 4.6 });
  wall({ axis: 'z', at: -5.5, out: -1, from: -6, to: 3, y1: 3.05, ext: M.interior, open: [[0.6, 1.7, 0, 2.25]] });
  wall({ axis: 'z', at: -5.5, out: -1, from: -6, to: 3, y0: 3.05, y1: 4.6 });
  wall({ axis: 'z', at: -5.5, out: -1, from: 3, to: 6.88, y1: 4.6, open: [[4.3, 5.5, 1.3, 2.7]] });
  [[-3.5, -2.1], [-0.6, 0.8]].forEach(([a, b]) => windowUnit('x', -7, -1, a, b, 1.35, 2.55));
  [[-5, -3.8], [-0.6, 0.2], [3.2, 4.4]].forEach(([a, b]) => windowUnit('z', 5.5, 1, a, b, 1.3, 2.7));
  windowUnit('z', -5.5, -1, 4.3, 5.5, 1.3, 2.7);

  // gables (front one has a loft window)
  const gable = [[-5.6, 4.6], [5.6, 4.6], [0, 7.62]];
  k.prism('z', gable, 6.88, 7.12, M.siding, M.interior, M.trim, [[[-0.6, 5.55], [0.6, 5.55], [0.6, 6.45], [-0.6, 6.45]]]);
  k.prism('z', gable, -7.12, -6.88, M.interior, M.siding, M.trim);
  windowUnit('x', 7, 1, -0.6, 0.6, 5.55, 6.45);

  // arched bay openings: spandrels, voussoirs, jambs
  for (const cx of [-2.3, 2.3]) {
    for (const s of [-1, 1]) {
      const pts = [[cx + s * 1.8, 3.3]];
      for (let i = 7; i >= 0; i--) pts.push([cx + s * 1.8 * i / 8, archY(1.8 * i / 8)]);
      pts.push([cx + s * 1.8, 3.9]);
      k.prism('z', pts, 6.88, 7.12, M.siding, M.interior, M.trim);
      k.box(cx + s * 1.8 - (s > 0 ? 0 : 0.18), 0, 7.1, cx + s * 1.8 + (s > 0 ? 0.18 : 0), 3.35, 7.22, M.trim);
    }
    for (let i = 0; i < 14; i++) {
      const a = -1.95 + i * 3.9 / 14, b = a + 3.9 / 14;
      k.beam(M.trim, [cx + a, archY(a) + 0.09, 7.17], [cx + b, archY(b) + 0.09, 7.17], 0.12, 0.18);
    }
    k.rbox(M.trim, 0.22, 0.34, 0.16, cx, 4.02, 7.18);                       // keystone
  }
  // stone piers and wainscot
  for (const [a, b] of [[-5.75, -4.28], [-0.32, 0.32], [4.28, 5.75]]) wainscot('x', 7, 1, a, b, 1.35);
  wainscot('x', -7, -1, -5.75, 2.5); wainscot('x', -7, -1, 3.8, 5.75);
  wainscot('z', 5.5, 1, -7.1, 7.1);
  wainscot('z', -5.5, -1, 3.15, 7.1); wainscot('z', -5.5, -1, -7.1, -6.15);

  // corner boards, gable truss, sign
  for (const x of [-5.66, 5.66]) for (const z of [-7.16, 7.16]) k.box(x - 0.11, 0.95, z - 0.11, x + 0.11, 4.5, z + 0.11, M.trim);
  k.beam(M.trim, [-5.4, 5.15, 7.17], [5.4, 5.15, 7.17], 0.1, 0.16);
  k.beam(M.trim, [0, 6.55, 7.17], [0, 7.45, 7.17], 0.18, 0.1);
  for (const s of [-1, 1]) k.beam(M.trim, [s * 2.6, 5.15, 7.17], [s * 0.75, 6.55, 7.17], 0.1, 0.14);
  k.box(-4.05, 4.14, 7.12, 4.05, 5.02, 7.2, M.trim);
  for (const y of [4.14, 5.02]) k.box(-4.15, y - 0.04, 7.12, 4.15, y + 0.04, 7.25, M.redWood);
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(7.8, 0.82), new THREE.MeshStandardMaterial({
    map: textTexture([opt.signText], { w: 2432, h: 256 }), transparent: true, roughness: 0.75, depthWrite: false }));
  sign.position.set(0, 4.58, 7.215); root.add(sign);

  /* ================= main roof ================= */
  mainRoof(-6.1, 0, -0.8, 7.75); mainRoof(-6.1, 0, -7.75, -4); mainRoof(-5.62, 0, -4, -0.8);
  mainRoof(0, 6.1, -7.75, 7.75);
  k.beam(M.metal, [0, 7.76, -7.8], [0, 7.76, 7.8], 0.3, 0.09);
  for (const z of [-7.76, 7.76]) for (const s of [-1, 1]) k.beam(M.trim, [s * 6.14, mainY(6.14) - 0.07, z], [0, mainY(0) - 0.07, z], 0.09, 0.26);
  for (let z = -7.4; z <= 7.4; z += 0.82) for (const s of [-1, 1]) {
    if (s < 0 && z > -4.2 && z < -0.6) continue;
    k.beam(M.trim, [s * 5.55, mainY(5.55) - 0.21, z], [s * 6.05, mainY(6.05) - 0.21, z], 0.1, 0.15);
  }
  for (const x of [-4, -2, 2, 4]) k.beam(M.trim, [x, mainY(x) - 0.22, 7.1], [x, mainY(x) - 0.22, 7.72], 0.13, 0.16);
  for (const s of [-1, 1]) k.beam(M.trim, [s * 5.62, 3.55, 7.15], [s * 5.62, 4.2, 7.65], 0.12, 0.12);
  // exposed interior trusses
  for (const z of [-4.6, -2.3, 0, 2.3, 4.6]) {
    k.beam(M.trim, [-5.4, 4.45, z], [5.4, 4.45, z], 0.16, 0.22);
    k.beam(M.trim, [0, 4.45, z], [0, 7.45, z], 0.14, 0.14);
    for (const s of [-1, 1]) {
      k.beam(M.trim, [s * 5.35, mainY(5.35) - 0.2, z], [0, mainY(0) - 0.2, z], 0.14, 0.16);
      k.beam(M.trim, [0, 4.55, z], [s * 2.6, mainY(2.6) - 0.25, z], 0.1, 0.12);
    }
  }
  for (const [x, z] of [[2.8, -3], [3.2, 2]]) {                              // roof vents
    k.cyl(M.metal, 0.18, 0.18, 0.55, x, mainY(x) + 0.25, z);
    k.cyl(M.metal, 0.04, 0.32, 0.16, x, mainY(x) + 0.6, z);
  }
  // gutters and downpipes
  k.beam(M.metal, [6.13, mainY(6.1) - 0.13, -7.7], [6.13, mainY(6.1) - 0.13, 7.7], 0.14, 0.11);
  for (const z of [-6.8, 6.8]) {
    k.cyl(M.metal, 0.05, 0.05, 4.0, 5.82, 2.15, z);
    k.beam(M.metal, [5.82, 4.15, z], [6.12, 4.26, z], 0.09, 0.09);
    k.beam(M.metal, [5.82, 0.18, z], [6.15, 0.08, z], 0.1, 0.1);
  }

  /* ================= wing ================= */
  const W = { t: 0.2 };
  wall({ ...W, axis: 'x', at: 3, out: 1, from: -11.6, to: -5.62, y1: 3.1, open: [[-10.9, -9.8, 1.15, 2.35], [-9.35, -8.35, 1.15, 2.35], [-7.9, -6.8, 0, 2.25]] });
  wall({ ...W, axis: 'x', at: -6, out: -1, from: -11.6, to: -5.62, y1: 3.1, open: [[-10.6, -9.4, 1.15, 2.35]] });
  wall({ ...W, axis: 'z', at: -11.5, out: -1, from: -5.9, to: 2.9, y1: 3.1, open: [[-4.2, -3, 1.15, 2.35], [0, 1.2, 1.15, 2.35]] });
  for (const [a, b] of [[-10.9, -9.8], [-9.35, -8.35]]) windowUnit('x', 3, 1, a, b, 1.15, 2.35, 0.2);
  windowUnit('x', -6, -1, -10.6, -9.4, 1.15, 2.35, 0.2);
  windowUnit('z', -11.5, -1, -4.2, -3, 1.15, 2.35, 0.2);
  windowUnit('z', -11.5, -1, 0, 1.2, 1.15, 2.35, 0.2);
  k.prism('x', [[-6.1, 3.1], [3.1, 3.1], [-1.5, 4.77]], -11.6, -11.4, M.interior, M.siding, M.trim);
  wainscot('x', 3, 1, -11.74, -8.05, 0.95, 0.2); wainscot('x', 3, 1, -6.65, -5.65, 0.95, 0.2);
  wainscot('x', -6, -1, -11.74, -5.65, 0.95, 0.2); wainscot('z', -11.5, -1, -6.1, 3.1, 0.95, 0.2);
  for (const [x, z] of [[-11.64, 3.14], [-11.64, -6.14]]) k.box(x - 0.09, 0.95, z - 0.09, x + 0.09, 3.05, z + 0.09, M.trim);
  // ceiling around tower
  k.box(-11.4, 3.0, -5.9, -8.82, 3.1, 2.9, M.interior);
  k.box(-8.82, 3.0, -0.8, -5.62, 3.1, 2.9, M.interior);
  k.box(-8.82, 3.0, -5.9, -5.62, 3.1, -4, M.interior);
  // roof around tower
  wingRoof(-11.95, -8.82, -1.5, 3.5); wingRoof(-11.95, -8.82, -6.5, -1.5);
  wingRoof(-8.82, -5.62, -0.8, 3.5); wingRoof(-8.82, -5.62, -6.5, -4);
  k.beam(M.metal, [-12, 4.9, -1.5], [-8.82, 4.9, -1.5], 0.26, 0.08);
  for (const z of [-6.5, 3.5]) k.beam(M.trim, [-11.98, wingY(z) - 0.07, z], [-11.98, 4.8, -1.5], 0.09, 0.24);
  for (let x = -11.7; x < -5.8; x += 0.75) for (const z of [-6.45, 3.45])
    k.beam(M.trim, [x, wingY(z) - 0.2, z], [x, wingY(z) - 0.2 + 0.18, z - Math.sign(z + 1.5) * 0.5], 0.09, 0.13);
  k.beam(M.metal, [-11.9, wingY(3.5) - 0.13, 3.55], [-5.7, wingY(3.5) - 0.13, 3.55], 0.13, 0.1);
  k.cyl(M.metal, 0.045, 0.045, 2.6, -11.7, 1.4, 3.22);
  // entry awning, step, porch bench
  k.slab([[-8.25, 2.45, 3.95], [-6.45, 2.45, 3.95], [-6.45, 2.75, 3.1], [-8.25, 2.75, 3.1]], 0.08, M.roof, M.trim, M.trim);
  for (const x of [-8.15, -6.55]) k.beam(M.trim, [x, 2.0, 3.12], [x, 2.42, 3.75], 0.08, 0.08);
  k.box(-8.2, 0, 3.1, -6.5, 0.07, 3.85, M.concrete); flatWalk(-8.2, -6.5, 3.05, 3.85, 0.07);
  for (let i = 0; i < 3; i++) k.rbox(M.interior, 1.7, 0.05, 0.13, -9.8, 0.48, 3.45 + i * 0.15);
  for (let i = 0; i < 2; i++) k.rbox(M.interior, 1.7, 0.13, 0.04, -9.8, 0.75 + i * 0.18, 3.36);
  for (const x of [-10.55, -9.05]) k.rbox(M.black, 0.07, 0.46, 0.42, x, 0.23, 3.6);
  k.solid(-10.65, 0, 3.3, -8.95, 0.9, 3.85);

  /* ================= watch tower + switchback stair ================= */
  const T = { x0: -8.82, x1: -5.62, z0: -4, z1: -0.8 }, ix0 = -8.68, ix1 = -5.76, cx = -7.22;
  const zf = -1.62, zr = -3.18, deck = 6.6, TW = { t: 0.14 };
  wall({ ...TW, axis: 'x', at: T.z1 - 0.07, out: 1, from: T.x0, to: T.x1, y1: 3.1, ext: M.interior, open: [[-8.35, -7.3, 0, 2.2]] });
  wall({ ...TW, axis: 'x', at: T.z1 - 0.07, out: 1, from: T.x0, to: T.x1, y0: 3.1, y1: deck, open: [[-7.75, -6.7, 4.9, 5.9]] });
  windowUnit('x', T.z1 - 0.07, 1, -7.75, -6.7, 4.9, 5.9, 0.14);
  wall({ ...TW, axis: 'z', at: T.x0 + 0.07, out: -1, from: T.z0 + 0.14, to: T.z1 - 0.14, y1: 3.1, ext: M.interior });
  wall({ ...TW, axis: 'z', at: T.x0 + 0.07, out: -1, from: T.z0 + 0.14, to: T.z1 - 0.14, y0: 3.1, y1: deck, open: [[-2.9, -1.9, 5, 6]] });
  windowUnit('z', T.x0 + 0.07, -1, -2.9, -1.9, 5, 6, 0.14);
  wall({ ...TW, axis: 'z', at: T.x1 - 0.07, out: 1, from: T.z0 + 0.14, to: T.z1 - 0.14, y1: deck });
  wall({ ...TW, axis: 'x', at: T.z0 + 0.07, out: -1, from: T.x0, to: T.x1, y1: 3.1, ext: M.interior });
  wall({ ...TW, axis: 'x', at: T.z0 + 0.07, out: -1, from: T.x0, to: T.x1, y0: 3.1, y1: deck });
  for (const x of [T.x0, T.x1]) for (const z of [T.z0, T.z1]) k.box(x - 0.08, 3.1, z - 0.08, x + 0.08, deck, z + 0.08, M.trim);

  // flights: [x0, x1, zStart, zEnd, yStart]
  const rise = 1.65, N = 8;
  [[ix0, cx, zf, zr, 0.08], [cx, ix1, zr, zf, rise], [ix0, cx, zf, zr, rise * 2], [cx, ix1, zr, zf, rise * 3]].forEach(([a, b, zs, ze, y], i) => {
    const h = i === 0 ? rise - 0.08 : rise, dz = (ze - zs) / N;
    for (let s = 0; s < N; s++) {
      const z = zs + dz * s, top = y + h * (s + 1) / N;
      k.box(a + 0.04, top - 0.05, Math.min(z, z + dz) - 0.02, b - 0.04, top, Math.max(z, z + dz) + 0.02, M.floorWood);
    }
    for (const x of [a + 0.04, b - 0.04]) k.beam(M.trim, [x, y - 0.1, zs], [x, y + h - 0.1, ze], 0.06, 0.22);
    const rx = a === cx ? b - 0.09 : a + 0.09;
    k.beam(M.metal, [rx, y + 0.95, zs], [rx, y + h + 0.95, ze], 0.05, 0.05);
    walk(zs > ze ? [[a, y, zs], [b, y, zs], [b, y + h, ze], [a, y + h, ze]] : [[a, y + h, ze], [b, y + h, ze], [b, y, zs], [a, y, zs]]);
  });
  const landing = (y, z0, z1) => { k.box(ix0, y - 0.1, z0, ix1, y, z1, M.floorWood); flatWalk(ix0, ix1, z0, z1, y); };
  landing(rise, -3.86, zr); landing(rise * 3, -3.86, zr); landing(rise * 2, zf, -0.94);
  k.box(cx - 0.035, 0, zr, cx + 0.035, deck + 1.05, zf, M.trim, true);                  // central spine
  k.box(ix0, 0.08, zr - 0.04, cx, 1.25, zr + 0.04, M.interior, true);                    // under-stair panel

  // lookout deck + front gallery
  k.box(T.x0, deck - 0.12, zf, T.x1, deck, 0.15, M.floorWood); flatWalk(ix0, ix1, zf, 0.1, deck);
  for (let x = T.x0 + 0.2; x < T.x1; x += 0.56) k.beam(M.trim, [x, deck - 0.8, T.z1 + 0.03], [x, deck - 0.14, 0.05], 0.09, 0.09);
  const rail = (ax, az, bx, bz) => {
    for (const h of [0.55, 1.05]) k.beam(M.trim, [ax, deck + h, az], [bx, deck + h, bz], 0.08, 0.08);
    const len = Math.hypot(bx - ax, bz - az);
    for (let i = 0; i <= Math.ceil(len / 0.22); i++) {
      const t = i / Math.ceil(len / 0.22), x = ax + (bx - ax) * t, z = az + (bz - az) * t;
      k.box(x - 0.022, deck, z - 0.022, x + 0.022, deck + 1.05, z + 0.022, M.trim);
    }
    k.solid(ax - 0.06, deck, az - 0.06, bx + 0.06, deck + 1.1, bz + 0.06);
  };
  rail(T.x0 + 0.07, 0.08, T.x1 - 0.07, 0.08);
  rail(T.x0 + 0.07, T.z0 + 0.07, T.x0 + 0.07, 0.08); rail(T.x1 - 0.07, T.z0 + 0.07, T.x1 - 0.07, 0.08);
  rail(T.x0 + 0.07, T.z0 + 0.07, T.x1 - 0.07, T.z0 + 0.07);
  rail(ix0, zf, cx, zf);
  for (const x of [T.x0 + 0.08, T.x1 - 0.08]) for (const z of [T.z0 + 0.08, T.z1 - 0.08]) {
    k.box(x - 0.09, deck, z - 0.09, x + 0.09, 8.75, z + 0.09, M.trim, true);
    k.beam(M.trim, [x, 8.15, z], [x + (x < cx ? 0.5 : -0.5), 8.65, z], 0.08, 0.08);
  }
  for (const z of [T.z0 + 0.08, T.z1 - 0.08]) k.box(T.x0, 8.6, z - 0.08, T.x1, 8.8, z + 0.08, M.trim);
  for (const x of [T.x0 + 0.08, T.x1 - 0.08]) k.box(x - 0.08, 8.6, T.z0, x + 0.08, 8.8, T.z1, M.trim);
  // pyramid roof
  const mz = (T.z0 + T.z1) / 2, apex = V(cx, 10.35, mz), e = 2.1;
  const c = [V(cx - e, 8.75, mz + e), V(cx + e, 8.75, mz + e), V(cx + e, 8.75, mz - e), V(cx - e, 8.75, mz - e)];
  c.forEach((a, i) => {
    const b = c[(i + 1) % 4];
    k.tri(M.roof, a, b, apex);
    k.beam(M.metal, [a.x, a.y + 0.02, a.z], [apex.x, apex.y, apex.z], 0.12, 0.06);
    k.beam(M.trim, [a.x, 8.73, a.z], [b.x, 8.73, b.z], 0.08, 0.16);
  });
  k.quad(M.interior, c[3], c[2], c[1], c[0]);
  k.cyl(M.metal, 0.02, 0.06, 0.8, cx, 10.7, mz);
  k.cyl(M.beacon, 0.1, 0.1, 0.18, cx, 11.15, mz);
  k.cyl(M.metal, 0.08, 0.27, 0.34, cx - 0.8, 8.18, mz - 0.5);                            // alarm bell
  k.cyl(M.black, 0.015, 0.015, 0.3, cx - 0.8, 8.5, mz - 0.5);

  /* ================= doors ================= */
  function makeDoorSet() { const d = { open: false, t: 0, leaves: [] }; doors.push(d); return d; }
  function addLeaf(set, { hinge, r = 0, s = 1, w, h = 2.2, style = 'plank', cxLocal }) {
    const wrapG = new THREE.Group(); wrapG.position.set(...hinge); wrapG.rotation.y = r;
    const pivot = new THREE.Group(); wrapG.add(pivot); root.add(wrapG);
    const d = new Kit(), X = u => s * u;                       // u: distance from hinge
    const B = (u0, u1, y0, y1, z0, z1, m) => d.box(Math.min(X(u0), X(u1)), y0, z0, Math.max(X(u0), X(u1)), y1, z1, m);
    if (style === 'bay') {
      const top = u => archY(cxLocal + s * u);                  // u measured from hinge
      B(0.01, w - 0.01, 0.03, 1.95, -0.045, 0.045, M.redWood);
      for (let u = 0.15; u < w - 0.1; u += 0.2) B(u, u + 0.012, 0.15, 1.85, -0.052, 0.052, M.trim);
      for (const u of [0.01, w / 2 - 0.04, w - 0.11]) B(u, u + 0.1, 1.95, 2.85, -0.045, 0.045, M.redWood);
      B(0.11, w - 0.11, 2.38, 2.42, -0.03, 0.03, M.white);
      B(0.11, w - 0.11, 1.95, 2.85, -0.006, 0.006, M.glass);
      const pts = [[X(0.01), 2.85], [X(w - 0.01), 2.85]];
      for (let i = 8; i >= 0; i--) { const u = 0.01 + (w - 0.02) * i / 8; pts.push([X(u), top(u) - 0.04]); }
      d.prism('z', pts, -0.045, 0.045, M.redWood);
      for (const z of [0.06, -0.06]) {
        for (const y of [0.14, 1.04, 1.9, 2.9]) B(0.02, w - 0.02, y - 0.06, y + 0.06, z - 0.015, z + 0.015, M.trim);
        d.beam(M.trim, [X(0.1), 0.18, z], [X(w - 0.1), 1.0, z], 0.03, 0.1);
        d.beam(M.trim, [X(0.1), 1.86, z], [X(w - 0.1), 1.08, z], 0.03, 0.1);
      }
      for (const y of [0.35, 1.6, 2.7]) B(0.0, 0.65, y - 0.035, y + 0.035, 0.06, 0.09, M.black);   // strap hinges
      B(w - 0.14, w - 0.09, 1.05, 1.45, 0.08, 0.13, M.black);
      B(w - 0.14, w - 0.09, 1.05, 1.45, -0.13, -0.08, M.black);
    } else {
      B(0.02, w - 0.02, 0.09, 1.35, -0.03, 0.03, M.redWood);
      for (const u of [0.02, w - 0.14]) B(u, u + 0.12, 1.35, h - 0.05, -0.03, 0.03, M.redWood);
      B(0.02, w - 0.02, h - 0.2, h - 0.05, -0.031, 0.031, M.redWood);
      B(0.14, w - 0.14, 1.35, h - 0.2, -0.005, 0.005, M.glass);
      B(w / 2 - 0.015, w / 2 + 0.015, 1.35, h - 0.2, -0.015, 0.015, M.trim);
      for (const y of [0.25, 1.33]) B(0.08, w - 0.08, y, y + 0.09, -0.045, 0.045, M.trim);
      for (const z of [-0.075, 0.075]) d.cyl(M.chrome, 0.035, 0.035, 0.05, X(w - 0.11), 1.05, z, { rx: Math.PI / 2 });
    }
    d.build(pivot);
    const boxes = Array.from({ length: 5 }, () => new THREE.Box3());
    const leaf = { pivot, s, w, h, boxes, swing: -s * (style === 'bay' ? 1.75 : 1.6) };
    pivot.traverse(o => { if (o.isMesh) { o.userData.interactive = 'door'; o.userData.door = set; } });
    pivot.userData.interactive = 'door';
    set.leaves.push(leaf);
  }
  for (const cxb of [-2.3, 2.3]) {
    const set = makeDoorSet();
    addLeaf(set, { hinge: [cxb - 1.8, 0.05, 7.06], s: 1, w: 1.8, h: 3.8, style: 'bay', cxLocal: -1.8 });
    addLeaf(set, { hinge: [cxb + 1.8, 0.05, 7.06], s: -1, w: 1.8, h: 3.8, style: 'bay', cxLocal: 1.8 });
  }
  addLeaf(makeDoorSet(), { hinge: [-7.9, 0, 3.03], w: 1.1 });                          // wing entry
  addLeaf(makeDoorSet(), { hinge: [3.7, 0, -7.03], r: Math.PI, w: 1.1 });              // rear exit
  addLeaf(makeDoorSet(), { hinge: [-5.55, 0, 0.6], r: -Math.PI / 2, w: 1.1 });         // hall <-> crew
  addLeaf(makeDoorSet(), { hinge: [-8.35, 0, -0.84], w: 1.05 });                       // tower
  // door casings
  for (const [ax, at, out, a, b, t] of [['x', 3, 1, -7.9, -6.8, 0.2], ['x', -7, -1, 2.6, 3.7, 0.24], ['z', -5.5, -1, 0.6, 1.7, 0.24], ['x', -0.87, 1, -8.35, -7.3, 0.14]]) {
    const f = frame(ax, at, out);
    for (const side of [1, -1]) {
      const n0 = side * t / 2, n1 = side * (t / 2 + 0.04);
      f(a - 0.1, a, 0, 2.25, n0, n1, M.trim); f(b, b + 0.1, 0, 2.25, n0, n1, M.trim); f(a - 0.14, b + 0.14, 2.25, 2.38, n0, n1, M.trim);
    }
  }

  /* ================= furnishings: apparatus hall ================= */
  const prop = (type, x, y, z, ry = 0) => { const p = makeProp(type, M, x, y, z, ry); root.add(p); pickables.push(p); return p; };
  // turnout gear stalls (right wall)
  for (const z0 of [-3.5, 0.6]) {
    for (let i = 0; i <= 3; i++) k.box(4.75, 0.07, z0 + i * 0.75 - 0.02, 5.38, 2.2, z0 + i * 0.75 + 0.02, M.metal, true);
    for (const y of [0.45, 1.85]) k.box(4.75, y, z0, 5.38, y + 0.04, z0 + 2.25, M.metal);
    k.solid(4.75, 0, z0, 5.38, 2.2, z0 + 2.25);
    for (let i = 0; i < 3; i++) {
      const z = z0 + 0.375 + i * 0.75;
      k.rbox(M.tan, 0.2, 0.85, 0.55, 5.12, 1.3, z, 0.08);
      for (const s of [-1, 1]) k.beam(M.tan, [5.1, 1.65, z + s * 0.25], [5.05, 1.0, z + s * 0.32], 0.13, 0.13);
      k.box(5.008, 1.08, z - 0.26, 5.02, 1.14, z + 0.26, M.yellow);
      for (const s of [-0.13, 0.13]) { k.rbox(M.black, 0.2, 0.38, 0.17, 5.05, 0.27, z + s, 0.05); k.rbox(M.black, 0.3, 0.12, 0.17, 4.99, 0.13, z + s, 0.04); }
      prop('helmet', 5.05, 1.89, z, -Math.PI / 2);
    }
  }
  // workbench, pegboard (rear wall)
  k.box(-4.9, 0.9, -6.85, -1.8, 0.98, -6.1, M.floorWood, true);
  for (const x of [-4.85, -3.35, -1.9]) for (const z of [-6.8, -6.18]) k.box(x, 0.07, z, x + 0.08, 0.9, z + 0.08, M.metal);
  k.box(-4.8, 0.3, -6.82, -1.9, 0.34, -6.2, M.metal); k.solid(-4.9, 0, -6.85, -1.8, 0.95, -6.1);
  k.box(-5.3, 1.3, -6.88, -3.75, 2.5, -6.84, M.interior);
  for (let i = 0; i < 6; i++) {
    const x = -5.15 + i * 0.25;
    k.beam(M.metal, [x, 1.65 + (i % 2) * 0.2, -6.81], [x, 2.25, -6.81], 0.02, 0.035);
    k.rbox(i % 2 ? M.red : M.black, 0.1, 0.15, 0.04, x, 1.6 + (i % 2) * 0.2, -6.81);
  }
  k.rbox(M.blue, 0.22, 0.18, 0.2, -4.6, 1.07, -6.3); k.rbox(M.metal, 0.3, 0.07, 0.1, -4.6, 1.2, -6.3);  // vise
  prop('toolbox', -3.8, 0.98, -6.45); prop('radio', -2.9, 0.98, -6.4); prop('mug', -2.5, 0.98, -6.3); prop('jerrycan', -2.1, 0.98, -6.55);
  for (let i = 0; i < 3; i++) prop('jerrycan', -4.4 + i * 0.45, 0.07, -5.75);
  // SCBA cylinder rack (left wall)
  for (const y of [0.45, 1.25]) {
    k.box(-5.38, y - 0.05, -6.3, -4.95, y, -4.3, M.metal);
    for (let z = -6.1; z < -4.4; z += 0.38) {
      k.cyl(M.yellow, 0.11, 0.11, 0.52, -5.16, y + 0.27, z);
      k.cyl(M.black, 0.04, 0.07, 0.1, -5.16, y + 0.58, z);
    }
  }
  k.solid(-5.38, 0, -6.3, -4.95, 1.9, -4.3);
  // hose rack
  for (const z of [-3.6, -2.2, -0.8]) k.box(-5.38, 0.07, z, -4.85, 2.0, z + 0.06, M.metal);
  for (const y of [0.4, 1.1, 1.8]) {
    k.box(-5.38, y - 0.04, -3.6, -4.85, y, -0.74, M.metal);
    for (let z = -3.25; z < -0.9; z += 0.45) if (Math.abs(z + 2.17) > 0.2) {
      k.cyl(M.tan, 0.2, 0.2, 0.4, -5.12, y + 0.2, z, { rz: Math.PI / 2, seg: 20 });
      k.cyl(M.chrome, 0.05, 0.05, 0.44, -5.12, y + 0.2, z, { rz: Math.PI / 2 });
    }
  }
  k.solid(-5.38, 0, -3.6, -4.85, 2.05, -0.74);
  // ground ladders high on left wall
  for (const y of [2.55, 3.2]) {
    for (const d of [0, 0.4]) k.beam(M.chrome, [-5.3, y + d, -4], [-5.3, y + d, 0.2], 0.04, 0.07);
    for (let z = -3.85; z < 0.2; z += 0.3) k.beam(M.chrome, [-5.3, y, z], [-5.3, y + 0.4, z], 0.03, 0.03);
  }
  // fire tool rack (right wall, rear)
  for (const y of [0.55, 1.1]) k.box(5.22, y, -6.6, 5.38, y + 0.08, -5.2, M.trim);
  for (let i = 0; i < 6; i++) prop(i < 3 ? 'shovel' : 'pulaski', 5.14, 0.07, -6.45 + i * 0.23, -Math.PI / 2);
  // loose gear
  [[4.6, -6.3], [3.95, -6.4]].forEach(([x, z]) => prop('barrel', x, 0.07, z));
  prop('crate', 0.3, 0.07, -6.35, 0.2); prop('crate', 0.95, 0.07, -6.3, -0.15); prop('crate', 0.6, 0.62, -6.33, 0.4);
  for (let i = 0; i < 4; i++) prop('pump', 1.4 + i * 0.45, 0.07, -6.6);
  for (let i = 0; i < 3; i++) prop('hose', -3.9, 0.07 + i * 0.055, -4.4, i);
  for (const [x, z] of [[-5.1, 6.4], [5.1, 6.4], [2.3, -6.7], [-5.15, 2.4]]) prop('extinguisher', x, 0.07, z);
  k.box(5.3, 1.4, 5.4, 5.38, 2.0, 6.0, M.white); k.box(5.29, 1.63, 5.6, 5.3, 1.77, 5.8, M.red); k.box(5.285, 1.55, 5.66, 5.29, 1.85, 5.74, M.red);
  for (let i = 0; i < 4; i++) prop('cone', 4.7, 0.07 + i * 0.07, 4.9);

  /* ================= furnishings: crew room / dispatch / bunks ================= */
  k.box(-11.38, 0.82, -0.6, -10.6, 0.88, 1.9, M.floorWood, true);                        // dispatch desk
  for (const z of [-0.55, 1.4]) k.box(-11.35, 0.08, z, -10.66, 0.82, z + 0.45, M.trim, true);
  for (const z of [0.15, 0.95]) {
    k.rbox(M.black, 0.06, 0.4, 0.62, -11.1, 1.2, z);
    k.box(-11.069, 1.03, z - 0.28, -11.064, 1.37, z + 0.28, M.screen);
    k.rbox(M.black, 0.1, 0.14, 0.1, -11.12, 0.93, z);
    k.rbox(M.black, 0.18, 0.03, 0.45, -10.8, 0.9, z);
  }
  k.rbox(M.black, 0.3, 0.2, 0.42, -11.1, 0.98, -0.35);
  prop('radio', -10.75, 0.88, -0.35, 1.5); prop('mug', -10.75, 0.88, 1.65);
  prop('chair', -10.2, 0.08, 0.5, -Math.PI / 2);
  // bunks
  for (const z0 of [-5.8, -3.6]) {
    const z1 = z0 + 2;
    for (const x of [-11.35, -10.4]) for (const z of [z0, z1 - 0.07]) k.box(x, 0.08, z, x + 0.07, 1.95, z + 0.07, M.trim);
    for (const y of [0.4, 1.4]) {
      k.box(-11.35, y, z0, -10.33, y + 0.1, z1, M.trim);
      k.rbox(M.blue, 0.94, 0.17, 1.9, -10.84, y + 0.18, z0 + 1, 0.07);
      k.rbox(M.white, 0.7, 0.13, 0.35, -10.84, y + 0.32, z0 + 0.3, 0.06);
    }
    k.solid(-11.38, 0, z0, -10.33, 1.9, z1);
  }
  // crew table
  k.rbox(M.floorWood, 1.0, 0.07, 1.6, -9.6, 0.82, -1.9);
  for (const x of [-9.98, -9.22]) for (const z of [-2.55, -1.25]) k.box(x - 0.04, 0.08, z - 0.04, x + 0.04, 0.8, z + 0.04, M.trim);
  k.solid(-10.1, 0, -2.7, -9.1, 0.86, -1.1);
  prop('chair', -9.6, 0.08, -0.75, Math.PI); prop('chair', -9.6, 0.08, -3.0);
  prop('mug', -9.7, 0.855, -1.6); prop('mug', -9.4, 0.855, -2.3); prop('radio', -9.5, 0.855, -1.4);
  // wood stove + pipe
  k.rbox(M.black, 0.65, 0.65, 0.55, -9.3, 0.58, -5.4, 0.08);
  for (const x of [-9.55, -9.05]) k.box(x - 0.03, 0.08, -5.62, x + 0.03, 0.27, -5.18, M.black);
  k.box(-9.48, 0.45, -5.122, -9.12, 0.72, -5.11, M.lampInt);
  for (let x = -9.48; x < -9.1; x += 0.09) k.box(x, 0.45, -5.11, x + 0.02, 0.72, -5.095, M.black);
  k.box(-9.85, 0.08, -5.89, -8.85, 0.11, -4.85, M.stone);
  k.cyl(M.black, 0.09, 0.09, 4.75, -9.3, 3.27, -5.45);
  k.cyl(M.metal, 0.03, 0.2, 0.14, -9.3, 5.75, -5.45);
  k.solid(-9.65, 0, -5.7, -8.95, 0.95, -5.1);
  // lockers (rear, behind tower)
  for (let i = 0; i < 5; i++) {
    const x = -8.4 + i * 0.52;
    k.rbox(M.red, 0.5, 1.9, 0.45, x, 1.03, -5.66, 0.02);
    for (let j = 0; j < 4; j++) k.box(x - 0.15, 1.65 + j * 0.05, -5.434, x + 0.15, 1.67 + j * 0.05, -5.428, M.black);
    k.box(x + 0.15, 0.95, -5.435, x + 0.19, 1.1, -5.41, M.chrome);
  }
  k.solid(-8.66, 0, -5.9, -6.05, 2, -5.43);
  // kitchen counter (east, front)
  k.box(-6.2, 0.08, 2.05, -5.62, 0.9, 2.9, M.trim, true); k.box(-6.25, 0.9, 2.0, -5.62, 0.95, 2.9, M.concrete);
  k.box(-6.1, 0.951, 2.15, -5.72, 0.957, 2.55, M.chrome);
  k.cyl(M.chrome, 0.018, 0.018, 0.25, -5.72, 1.07, 2.35); k.beam(M.chrome, [-5.72, 1.19, 2.35], [-5.9, 1.19, 2.35], 0.03, 0.03);
  k.rbox(M.black, 0.25, 0.32, 0.22, -5.85, 1.11, 2.72);
  prop('extinguisher', -8.6, 0.08, 2.65); prop('pump', -11.05, 0.08, 2.6, 1.57);
  const board = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 0.9), new THREE.MeshStandardMaterial({ map: mapTexture(), roughness: 0.85 }));
  board.position.set(-6.45, 1.65, -0.785); root.add(board);
  for (const y of [1.18, 2.12]) k.box(-7.08, y - 0.03, -0.8, -5.82, y + 0.03, -0.76, M.trim);

  /* ================= exterior fittings ================= */
  // propane tank
  k.cyl(M.white, 0.42, 0.42, 1.7, 6.55, 0.7, -3, { rx: Math.PI / 2, seg: 24 });
  for (const z of [-3.85, -2.15]) { const g = new THREE.SphereGeometry(0.42, 24, 12); g.scale(1, 1, 0.55); g.translate(6.55, 0.7, z); k.geo(M.white, g); }
  for (const z of [-3.6, -2.4]) k.box(6.25, 0, z - 0.08, 6.85, 0.35, z + 0.08, M.concrete);
  k.cyl(M.metal, 0.09, 0.09, 0.14, 6.55, 1.18, -3); k.solid(6.1, 0, -4.1, 7, 1.2, -1.9);
  // woodpile
  for (let row = 0; row < 5; row++) for (let i = 0; i < 15 - (row % 2); i++) {
    const z = -4.8 + i * 0.22 + (row % 2) * 0.11, y = 0.11 + row * 0.19;
    k.cyl(M.bark, 0.108, 0.108, 0.55, -12.05, y, z, { rz: Math.PI / 2, seg: 9 });
    k.cyl(M.interior, 0.085, 0.085, 0.565, -12.05, y, z, { rz: Math.PI / 2, seg: 9 });
  }
  k.solid(-12.35, 0, -4.95, -11.75, 1.05, -1.5);
  // meter box + conduit
  k.rbox(M.metal, 0.12, 0.5, 0.35, 5.7, 1.6, 1.6); k.cyl(M.metal, 0.025, 0.025, 2.4, 5.66, 3.05, 1.6);
  prop('barrel', 6.1, 0, 6.6); prop('cone', -4.9, 0, 8.4); prop('cone', 4.9, 0, 8.4); prop('crate', -11.2, 0, 3.8, 0.3); prop('shovel', -6.2, 0, 3.3);

  /* ================= lights ================= */
  const lamp = (group, x, y, z, color, intensity, dist) => {
    const l = new THREE.PointLight(color, intensity, dist, 2);
    l.position.set(x, y, z); l.userData.base = intensity; lights[group].add(l); return l;
  };
  for (const [x, z] of [[-2.3, -3], [2.3, -3], [-2.3, 3], [2.3, 3]]) {
    k.cyl(M.black, 0.012, 0.012, 1.0, x, 4.85, z, { seg: 6 });
    k.cyl(M.metal, 0.08, 0.34, 0.25, x, 4.25, z, { open: true });
    k.cyl(M.lampInt, 0.14, 0.14, 0.05, x, 4.16, z);
    lamp('interior', x, 4.0, z, 0xffd9a0, 22, 12);
  }
  for (const [x, z] of [[-10, -3], [-7.2, 1.2]]) {
    k.box(x - 0.45, 2.95, z - 0.25, x + 0.45, 3.0, z + 0.25, M.metal);
    k.box(x - 0.4, 2.93, z - 0.2, x + 0.4, 2.951, z + 0.2, M.lampInt);
    lamp('interior', x, 2.6, z, 0xffe6c0, 10, 8);
  }
  k.rbox(M.lampInt, 0.12, 0.2, 0.08, -5.86, 3.0, -2.4); lamp('interior', -6.4, 3.0, -2.4, 0xffcf8a, 8, 7);
  const gooseneck = (x, y, z) => {
    k.beam(M.black, [x, y + 0.18, z - 0.2], [x, y + 0.25, z + 0.2], 0.035, 0.035);
    k.cyl(M.black, 0.05, 0.19, 0.17, x, y + 0.17, z + 0.22, { open: true });
    k.cyl(M.lampExt, 0.07, 0.07, 0.07, x, y + 0.1, z + 0.22);
  };
  for (const x of [-4.75, 0, 4.75]) { gooseneck(x, 3.25, 7.3); lamp('exterior', x, 3.2, 7.7, 0xffb866, 9, 10); }
  gooseneck(-6.3, 2.2, 3.3); lamp('exterior', -6.3, 2.2, 3.7, 0xffb866, 6, 8);
  k.rbox(M.black, 0.35, 0.22, 0.16, 5.75, 3.7, 5.6); k.box(5.83, 3.62, 5.45, 5.85, 3.78, 5.75, M.lampExt);
  lamp('exterior', 6.3, 3.6, 5.6, 0xfff0d8, 14, 16);
  const beacon = lamp('exterior', cx, 11.15, mz, 0xff2010, 18, 18);

  /* ================= site ================= */
  const localSolids = k.solids;
  if (opt.ground) root.add(makeApron(M));
  if (opt.trucks) {
    [[2.2, 12.8, -2.62, '71'], [8.6, 10.7, -2.5, '72']].forEach(([x, z, r, unit]) => {
      const t = makeTruck(M, unit); t.position.set(x, 0, z); t.rotation.y = r; root.add(t);
      for (let u = -2.2; u <= 2.3; u += 0.9) {
        const px = x + Math.cos(r) * u, pz = z - Math.sin(r) * u;
        k.solid(px - 0.85, 0, pz - 0.85, px + 0.85, 2.2, pz + 0.85);
      }
    });
  }
  if (opt.trees) {
    const land = makeLandscape(M); root.add(land.group);
    for (const [x, z, r] of land.trunkSpots) k.solid(x - r, 0, z - r, x + r, 6, z + r);
  }
  k.build(root);

  /* ================= runtime API ================= */
  if (opt.position) root.position.copy(opt.position);
  root.rotation.y = opt.rotationY;
  scene.add(root);

  const colliders = [];
  const doorBoxes = doors.flatMap(d => d.leaves.flatMap(l => l.boxes));
  const a = V(0, 0, 0), b = V(0, 0, 0);
  function updateLeafBoxes(leaf) {
    leaf.pivot.updateWorldMatrix(true, false);
    leaf.boxes.forEach((box, i) => {
      a.set(leaf.s * leaf.w * i / 5, 0, 0).applyMatrix4(leaf.pivot.matrixWorld);
      b.set(leaf.s * leaf.w * (i + 1) / 5, leaf.h, 0).applyMatrix4(leaf.pivot.matrixWorld);
      box.makeEmpty().expandByPoint(a).expandByPoint(b);
      box.min.x -= 0.05; box.min.z -= 0.05; box.max.x += 0.05; box.max.z += 0.05;
    });
  }
  /** call after moving or rotating the building */
  function refresh() {
    root.updateMatrixWorld(true);
    colliders.length = 0;
    for (const s of localSolids) colliders.push(s.clone().applyMatrix4(root.matrixWorld));
    doors.forEach(d => d.leaves.forEach(updateLeafBoxes));
    colliders.push(...doorBoxes);
  }
  refresh();

  const ray = new THREE.Raycaster(); const centre = new THREE.Vector2();
  function interact(camera, maxDist = 4) {
    ray.setFromCamera(centre, camera); ray.far = maxDist;
    const hit = ray.intersectObject(root, true).find(h => h.object.visible);
    const set = hit?.object.userData.door;
    if (!set) return false;
    set.open = !set.open; return true;
  }
  let nightAmount = 0, clock = 0;
  function setTimeOfDay(hour) {
    const day = THREE.MathUtils.smoothstep(hour, 5.5, 7.5) * (1 - THREE.MathUtils.smoothstep(hour, 17.5, 19.5));
    nightAmount = 1 - day;
    lights.interior.children.forEach(l => l.intensity = l.userData.base * (0.35 + 0.65 * nightAmount));
    lights.exterior.children.forEach(l => l.intensity = l.userData.base * nightAmount);
    lights.exterior.visible = nightAmount > 0.01;
    M.lampExt.emissiveIntensity = 3 * nightAmount;
    M.lampInt.emissiveIntensity = 0.6 + 1.8 * nightAmount;
  }
  function update(dt) {
    clock += dt;
    for (const d of doors) {
      const target = d.open ? 1 : 0;
      if (d.t === target) continue;
      d.t = THREE.MathUtils.clamp(d.t + Math.sign(target - d.t) * dt * 1.1, 0, 1);
      const e = d.t * d.t * (3 - 2 * d.t);
      for (const l of d.leaves) { l.pivot.rotation.y = l.swing * e; updateLeafBoxes(l); }
    }
    const flash = Math.pow(Math.max(0, Math.sin(clock * 5)), 6) * nightAmount;
    beacon.intensity = beacon.userData.base * flash;
    M.beacon.emissiveIntensity = flash * 4;
  }
  /** move pickables to scene root if your carry system expects world coordinates */
  function detachPickables() { pickables.forEach(p => scene.attach(p)); }
  setTimeOfDay(12);

  return { group: root, colliders, walkables, pickables, doors, lights, interact, update, setTimeOfDay, refresh, detachPickables };
}