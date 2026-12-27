import * as THREE from 'three';
import { createMaterials } from './textures.js';
import { Structure, B, C, T, R, place, bake } from './kit.js';

let shared;
const materials = (o) => (shared ??= createMaterials(o ?? {}));

/* ================= PICKABLE PROPS (origin = base centre) ================= */
const P = {
  crate: M => {
    const p = [B(M.wood, 0, 0.25, 0, 0.5, 0.5, 0.5)];
    for (const x of [-0.24, 0.24]) for (const z of [-0.24, 0.24]) p.push(B(M.floor, x, 0.25, z, 0.07, 0.52, 0.07));
    for (const y of [0.04, 0.47]) p.push(B(M.floor, 0, y, 0.255, 0.5, 0.07, 0.02), B(M.floor, 0, y, -0.255, 0.5, 0.07, 0.02));
    return p;
  },
  barrel: M => {
    const pts = [[0, 0], [0.26, 0], [0.31, 0.2], [0.33, 0.42], [0.31, 0.64], [0.26, 0.84], [0, 0.84]].map(a => new THREE.Vector2(...a));
    const p = [[new THREE.LatheGeometry(pts, 18), M.wood]];
    for (const [y, r] of [[0.1, 0.29], [0.28, 0.322], [0.56, 0.322], [0.74, 0.29]]) p.push(T(M.iron, 0, y, 0, r, 0.014, Math.PI / 2));
    return p;
  },
  bale: M => [B(M.hay, 0, 0.22, 0, 0.95, 0.44, 0.48), B(M.dark, -0.22, 0.22, 0, 0.015, 0.455, 0.495), B(M.dark, 0.22, 0.22, 0, 0.015, 0.455, 0.495)],
  milkCan: M => [C(M.galv, 0, 0.27, 0, 0.17, 0.17, 0.54), C(M.galv, 0, 0.61, 0, 0.09, 0.17, 0.14), C(M.galv, 0, 0.73, 0, 0.11, 0.09, 0.1), T(M.iron, 0, 0.54, 0, 0.17, 0.012, Math.PI / 2)],
  bucket: M => [C(M.galv, 0, 0.15, 0, 0.17, 0.13, 0.3), T(M.iron, 0, 0.3, 0, 0.17, 0.008, Math.PI / 2), T(M.iron, 0, 0.3, 0, 0.17, 0.006)],
  chair: M => {
    const p = [B(M.floor, 0, 0.45, 0, 0.44, 0.05, 0.44)];
    for (const x of [-0.19, 0.19]) p.push(B(M.floor, x, 0.22, 0.19, 0.045, 0.44, 0.045), B(M.floor, x, 0.48, -0.19, 0.045, 0.96, 0.045));
    for (const y of [0.68, 0.86]) p.push(B(M.floor, 0, y, -0.19, 0.4, 0.09, 0.025));
    return p;
  },
  extinguisher: M => [C(M.redPaint, 0, 0.23, 0, 0.09, 0.09, 0.46), C(M.dark, 0, 0.5, 0, 0.03, 0.045, 0.08), B(M.dark, 0.05, 0.55, 0, 0.14, 0.025, 0.04), R(M.rubber, [0.02, 0.5, 0], [0.11, 0.2, 0], 0.015)],
  pitchfork: M => {
    const p = [R(M.wood, [0, 0.3, 0], [0, 1.5, 0], 0.022), B(M.iron, 0, 0.3, 0, 0.26, 0.025, 0.025)];
    for (const x of [-0.12, -0.04, 0.04, 0.12]) p.push(R(M.iron, [x, 0.3, 0], [x, 0, 0], 0.008));
    return p;
  },
  shovel: M => [R(M.wood, [0, 0.3, 0], [0, 1.35, 0], 0.022), B(M.iron, 0, 0.16, 0, 0.24, 0.3, 0.025), B(M.wood, 0, 1.37, 0, 0.14, 0.035, 0.035)],
  toolbox: M => [B(M.redPaint, 0, 0.11, 0, 0.46, 0.22, 0.22), R(M.iron, [-0.14, 0.22, 0], [-0.14, 0.3, 0], 0.012), R(M.iron, [0.14, 0.22, 0], [0.14, 0.3, 0], 0.012), R(M.dark, [-0.14, 0.3, 0], [0.14, 0.3, 0], 0.018)],
  sack: M => [[place(new THREE.SphereGeometry(0.26, 14, 10).scale(1, 1.2, 0.8), 0, 0.3, 0), M.linen], C(M.linen, 0, 0.64, 0, 0.08, 0.05, 0.12), T(M.dark, 0, 0.6, 0, 0.055, 0.012, Math.PI / 2)],
  pot: M => [C(M.brick, 0, 0.14, 0, 0.18, 0.12, 0.28), [place(new THREE.IcosahedronGeometry(0.22, 1), 0, 0.42, 0), M.leaf2]],
};
const drop = (s, type, x, y, z, ry = 0) => s.prop(type, P[type](s.M), x, y, z, ry);

/* ================= DOOR PANELS (hinge at x=0, base y=0) ================= */
function houseDoor(M, w, h) {
  const p = [B(M.trim, w / 2, 0.55, 0, w, 1.1, 0.06), B(M.trim, w / 2, h - 0.09, 0, w, 0.18, 0.06),
    B(M.trim, 0.08, h / 2, 0, 0.16, h, 0.06), B(M.trim, w - 0.08, h / 2, 0, 0.16, h, 0.06),
    B(M.glass, w / 2, 1.55, 0, w - 0.3, 0.9, 0.012), B(M.trim, w / 2, 1.55, 0, 0.03, 0.9, 0.035), B(M.trim, w / 2, 1.55, 0, w - 0.3, 0.03, 0.035)];
  for (const s of [-1, 1]) {
    for (const x of [0.3, 0.7]) p.push(B(M.trim, w * x, 0.55, s * 0.038, w * 0.3, 0.7, 0.015));
    p.push([place(new THREE.SphereGeometry(0.035, 10, 8), w - 0.1, 1.02, s * 0.075), M.brass]);
  }
  return p;
}
function barnDoor(M, w, h, x0 = 0) {
  const p = [B(M.red, x0 + w / 2, h / 2, 0, w, h, 0.07)], d = Math.atan((h / 2 - 0.15) / (w - 0.2));
  const len = Math.hypot(w - 0.2, h / 2 - 0.15);
  for (const s of [-1, 1]) {
    const z = s * 0.045;
    for (const y of [0.07, h / 2, h - 0.07]) p.push(B(M.trim, x0 + w / 2, y, z, w, 0.14, 0.025));
    for (const x of [0.07, w - 0.07]) p.push(B(M.trim, x0 + x, h / 2, z, 0.14, h, 0.028));
    for (const y of [h * 0.27, h * 0.73]) for (const r of [d, -d]) p.push(B(M.trim, x0 + w / 2, y, z + s * 0.004, len, 0.1, 0.02, 0, 0, r));
    p.push(B(M.iron, x0 + w / 2, 1.15, s * 0.075, 0.05, 0.3, 0.05));
  }
  return p;
}
function gatePanel(M, w, h) {
  const p = [];
  for (const y of [0.3, 0.65, 1.0]) p.push(B(M.wood, w / 2, y, 0, w, 0.11, 0.05));
  for (const x of [0.05, w - 0.05]) p.push(B(M.wood, x, h / 2, 0, 0.1, h, 0.08));
  p.push(B(M.wood, w / 2, 0.65, 0.03, Math.hypot(w, 0.7), 0.09, 0.03, 0, 0, Math.atan(0.7 / w)));
  return p;
}

/* ============================= FARMHOUSE ============================= */
export function createFarmhouse(scene, mats, opts = {}) {
  const M = materials(mats), s = new Structure('farmhouse', M);
  const F1 = 0.6, F2 = 3.7, EAVE = 6.5, RIDGE = 9.0;

  // Stone foundation + water table
  for (const [x0, z0, x1, z1] of [[-5.55, 3.75, 5.55, 4.05], [-5.55, -4.05, 5.55, -3.75], [-5.55, -3.75, -5.25, 3.75], [5.25, -3.75, 5.55, 3.75]]) {
    s.span(M.stone, x0, 0, z0, x1, F1, z1); s.solid(x0, 0, z0, x1, F1 - 0.05, z1);
  }

  // ---- exterior walls with openings ----
  const win = (u, floor, w = 0.95) => ({ a: u - w / 2, b: u + w / 2, bottom: floor === 1 ? 1.45 : 4.5, top: floor === 1 ? 2.95 : 5.85 });
  const frontDoor = { a: 1.2, b: 2.25, bottom: F1, top: 2.85 };
  const sideDoor = { a: 0.5, b: 1.55, bottom: F1, top: 2.85 };
  const walls = [
    { axis: 'x', c: 3.9, sign: 1, from: -5.5, to: 5.5, door: frontDoor, windows: [win(-4.1, 1), win(-2.3, 1), win(0, 1, 0.8), win(4, 1), win(-4.1, 2), win(-2.1, 2), win(0.3, 2), win(2.4, 2), win(4.2, 2)] },
    { axis: 'x', c: -3.9, sign: -1, from: -5.5, to: 5.5, windows: [win(-3.5, 1), win(-1.9, 1), win(-3.5, 2), win(1.5, 2), win(4, 2)] },
    { axis: 'z', c: -5.4, sign: -1, from: -3.8, to: 3.8, windows: [win(-1.9, 1), win(1.9, 1), win(-1.9, 2), win(1.9, 2)] },
    { axis: 'z', c: 5.4, sign: 1, from: -3.8, to: 3.8, door: sideDoor, windows: [win(2.75, 1), win(-0.3, 2), win(2.4, 2)] },
  ];
  for (const w of walls) {
    s.wall({ ...w, y0: F1, y1: EAVE, out: M.siding, inner: M.plaster, holes: [...w.windows, ...(w.door ? [w.door] : [])] });
    w.windows.forEach(o => s.window(w, o));
    if (w.door) {
      const d = w.door, u = (d.a + d.b) / 2;
      for (const off of [0.125, -0.12]) {
        for (const e of [d.a - 0.06, d.b + 0.06]) s.wbox(w, M.trim, e, (F1 + d.top) / 2, off, 0.12, d.top - F1, 0.05);
        s.wbox(w, M.trim, u, d.top + 0.08, off, d.b - d.a + 0.3, 0.16, 0.06);
      }
      s.wbox(w, M.wood, u, F1 + 0.01, 0, d.b - d.a, 0.03, 0.26);             // threshold
    }
    // frieze, belt course, water table
    s.wbox(w, M.trim, (w.from + w.to) / 2, EAVE - 0.12, 0.12, w.to - w.from, 0.24, 0.05);
    s.wbox(w, M.trim, (w.from + w.to) / 2, F1 + 0.06, 0.13, w.to - w.from, 0.12, 0.07);
  }
  for (const x of [-5.5, 5.5]) for (const z of [-4, 4]) s.box(M.trim, x, (F1 + EAVE) / 2, z, 0.18, EAVE - F1, 0.18);

  // ---- roof: side gables, cross gable, boards, gutters ----
  for (const c of [-5.4, 5.4]) {
    const g = s.prism(M.siding, [[-4, EAVE], [4, EAVE], [0, RIDGE]], 0.2);
    place(g[0], 0, 0, 0, 0, -Math.PI / 2); g[0].translate(c + 0.1, 0, 0); s.add(g);
    s.add(C(M.dark, c + Math.sign(c) * 0.12, 7.6, 0, 0.3, 0.3, 0.05, 0, 0, Math.PI / 2),
      T(M.trim, c + Math.sign(c) * 0.15, 7.6, 0, 0.32, 0.05, 0, Math.PI / 2));
  }
  for (const d of [-1, 1]) {
    s.slopeZ(M.shingle, d * 4.45, EAVE - 0.2, 0, RIDGE + 0.09, -5.9, 5.9, 0.12);
    for (const x of [-5.88, 5.88]) s.slopeZ(M.trim, d * 4.47, EAVE - 0.3, 0, RIDGE - 0.01, x - 0.04, x + 0.04, 0.2);
    s.span(M.trim, -5.9, EAVE - 0.34, d * 4.45 - 0.07, 5.9, EAVE - 0.2, d * 4.45 + 0.07);      // gutter
    for (const x of [-5.62, 5.62]) s.add(R(M.trim, [x, EAVE - 0.3, d * 4.4], [x, EAVE - 0.6, d * 4.08], 0.045), R(M.trim, [x, EAVE - 0.6, d * 4.08], [x, 0.15, d * 4.08], 0.045));
  }
  s.box(M.iron, 0, RIDGE + 0.17, 0, 11.85, 0.08, 0.24);
  const gx = -3.1, ga = 8.45;
  const cross = s.prism(M.siding, [[gx - 2.2, EAVE], [gx + 2.2, EAVE], [gx, ga - 0.08]], 0.2);
  cross[0].translate(0, 0, 3.82); s.add(cross);
  for (const d of [-1, 1]) {
    s.slopeX(M.shingle, gx + d * 2.55, EAVE - 0.18, gx, ga + 0.08, 0.5, 4.45, 0.1);
    s.slopeX(M.trim, gx + d * 2.57, EAVE - 0.27, gx, ga - 0.01, 4.37, 4.47, 0.18);
  }
  s.box(M.iron, gx, ga + 0.14, 2.5, 0.2, 0.08, 3.9);
  s.box(M.trim, gx, 7.15, 4.04, 0.85, 0.85, 0.06); s.box(M.dark, gx, 7.15, 4.075, 0.65, 0.65, 0.02);
  s.box(M.trim, gx, 7.15, 4.095, 0.04, 0.65, 0.02); s.box(M.trim, gx, 7.15, 4.095, 0.65, 0.04, 0.02);
  s.box(M.trim, gx, EAVE, 4.04, 4.5, 0.16, 0.1);

  // Brick chimney (exterior, right side) with cap and flues
  s.span(M.brick, 5.5, 0, -2.4, 6.05, 3.0, -1.0); s.span(M.brick, 5.5, 3, -2.1, 6.0, 9.4, -1.3);
  s.span(M.stone, 5.42, 9.4, -2.18, 6.08, 9.55, -1.22); s.solid(5.5, 0, -2.4, 6.05, 3, -1);
  for (const z of [-1.9, -1.5]) s.add(C(M.brick, 5.75, 9.75, z, 0.11, 0.13, 0.4));

  // ---- porch (front + east wrap) ----
  s.floor(M.floor, -5.55, 4, 7.6, 6.6, F1); s.floor(M.floor, 5.5, -0.7, 7.6, 4, F1);
  for (const x of [-5.3, -2.4, 0.7, 2.8, 5.2, 7.35]) s.span(M.brick, x - 0.2, 0, 6.2, x + 0.2, F1 - 0.12, 6.5);
  s.box(M.trim, 1.02, F1 - 0.1, 6.62, 13.2, 0.18, 0.05); s.box(M.trim, 7.62, F1 - 0.1, 2.95, 0.05, 0.18, 7.3);
  for (let x = -5.45; x < 7.55; x += 0.16) if (x < 0.85 || x > 2.65) s.box(M.trim, x, 0.24, 6.56, 0.05, 0.46, 0.02);
  s.solid(-5.55, 0, 6.5, 0.85, F1 - 0.05, 6.6); s.solid(2.65, 0, 6.5, 7.6, F1 - 0.05, 6.6);

  const posts = [[-5.4, 6.45], [-3.1, 6.45], [-0.9, 6.45], [0.82, 6.45], [2.68, 6.45], [5.1, 6.45], [7.45, 6.45], [7.45, 3.9], [7.45, 1.6], [7.45, -0.55]];
  for (const [x, z] of posts) {
    s.box(M.trim, x, 1.84, z, 0.15, 2.48, 0.15); s.box(M.trim, x, F1 + 0.1, z, 0.22, 0.2, 0.22);
    s.box(M.trim, x, 2.98, z, 0.24, 0.1, 0.24); s.solid(x - 0.08, F1, z - 0.08, x + 0.08, 3.1, z + 0.08);
  }
  const rail = (x0, z0, x1, z1) => {
    const len = Math.hypot(x1 - x0, z1 - z0), ry = x0 === x1 ? Math.PI / 2 : 0;
    for (const y of [F1 + 0.15, F1 + 0.95]) s.box(M.trim, (x0 + x1) / 2, y, (z0 + z1) / 2, len, 0.08, 0.08, 0, ry);
    const n = Math.floor(len / 0.17);
    for (let i = 1; i < n; i++) s.box(M.trim, x0 + (x1 - x0) * i / n, F1 + 0.55, z0 + (z1 - z0) * i / n, 0.04, 0.76, 0.04);
    s.solid(Math.min(x0, x1) - 0.05, 0, Math.min(z0, z1) - 0.05, Math.max(x0, x1) + 0.05, F1 + 1, Math.max(z0, z1) + 0.05);
  };
  rail(-5.4, 6.45, 0.82, 6.45); rail(2.68, 6.45, 7.45, 6.45); rail(7.45, -0.55, 7.45, 6.45);
  rail(-5.4, 4.1, -5.4, 6.45); rail(5.62, -0.6, 7.45, -0.6);
  s.stairs([1.75, 0, 7.5], [1.75, F1, 6.6], 1.65, 0, M.floor);
  // porch roofs + beams
  s.slopeZ(M.shingle, 4.05, 3.6, 6.9, 3.14, -5.8, 7.9, 0.09);
  s.slopeX(M.shingle, 5.55, 3.59, 7.9, 3.13, -0.9, 4.1, 0.09);
  s.span(M.trim, -5.45, 3.0, 6.38, 7.52, 3.18, 6.52); s.span(M.trim, 7.38, 3.0, -0.6, 7.52, 3.18, 6.45);
  s.light('ext', 0.75, 2.85, 4.4, 8, 8); s.light('ext', 6.5, 2.85, 2.6, 8, 8);

  // ---- floors, ceilings, partitions ----
  s.floor(M.floor, -5.3, -3.8, 5.3, 3.8, F1);
  const hole = { x0: 0.4, x1: 4.4, z1: -2.7 };
  for (const [x0, z0, x1, z1] of [[-5.3, -3.8, hole.x0, 3.8], [hole.x1, -3.8, 5.3, 3.8], [hole.x0, hole.z1, hole.x1, 3.8]]) {
    s.floor(M.floor, x0, z0, x1, z1, F2, 0.08);
    s.span(M.plaster, x0, F2 - 0.18, z0, x1, F2 - 0.08, z1);
  }
  s.span(M.plaster, -5.3, EAVE - 0.08, -3.8, 5.3, EAVE, 3.8);
  for (const [y0, y1] of [[F1, F2 - 0.18], [F2, EAVE - 0.08]])
    s.wall({ axis: 'z', c: -1, sign: 1, t: 0.12, from: -3.8, to: 3.8, y0, y1, out: M.plaster, inner: M.plaster, holes: [{ a: 0.1, b: 1.15, bottom: y0, top: y0 + 2.2 }] });
  for (const y of [F1, F2]) {                                                   // skirting boards
    for (const z of [-3.78, 3.78]) if (y === F2) s.box(M.trim, 0, y + 0.07, z, 10.6, 0.14, 0.04);
    for (const x of [-5.28, -1.08, -0.92]) s.box(M.trim, x, y + 0.07, -1.85, 0.04, 0.14, 3.8);
  }
  s.stairs([hole.x0, F1, -3.25], [hole.x1, F2, -3.25], 1.05, 1);
  s.box(M.trim, 2.4, F2 + 0.95, -2.68, 4, 0.08, 0.08); s.box(M.trim, 0.42, F2 + 0.95, -3.25, 0.08, 0.08, 1.1);
  for (let x = 0.42; x <= 4.4; x += 0.2) s.box(M.trim, x, F2 + 0.48, -2.68, 0.045, 0.95, 0.045);
  for (let z = -3.7; z < -2.7; z += 0.2) s.box(M.trim, 0.42, F2 + 0.48, z, 0.045, 0.95, 0.045);
  s.solid(0.38, F2, -2.72, 4.4, F2 + 1, -2.64); s.solid(0.38, F2, -3.8, 0.46, F2 + 1, -2.68);

  // ---- doors ----
  s.door({ x: 1.21, y: F1 + 0.02, z: 3.9, parts: houseDoor(M, 1.03, 2.2), swing: Math.PI * 0.52 });
  s.door({ x: 5.4, y: F1 + 0.02, z: 0.51, ry: -Math.PI / 2, parts: houseDoor(M, 1.03, 2.2), swing: -Math.PI * 0.52 });
  for (const y of [F1, F2]) s.door({ x: -1, y: y + 0.02, z: 0.11, ry: -Math.PI / 2, parts: houseDoor(M, 1.03, 2.15), swing: Math.PI * 0.5 });

  /* ---- KITCHEN (west, ground) ---- */
  const solidBox = (m, x0, y0, z0, x1, y1, z1) => { s.span(m, x0, y0, z0, x1, y1, z1); s.solid(x0, y0, z0, x1, y1, z1); };
  solidBox(M.greenPaint, -5.3, F1, -3.8, -1.9, F1 + 0.86, -3.2);
  s.span(M.wood, -5.3, F1 + 0.86, -3.8, -1.88, F1 + 0.92, -3.15);
  for (let x = -4.95; x < -2; x += 0.68) { s.box(M.greenPaint, x, F1 + 0.42, -3.19, 0.6, 0.66, 0.025); s.box(M.brass, x, F1 + 0.66, -3.16, 0.14, 0.02, 0.02); }
  s.box(M.enamel, -2.7, F1 + 0.925, -3.47, 0.75, 0.02, 0.45); s.box(M.iron, -2.7, F1 + 0.94, -3.47, 0.6, 0.015, 0.34);   // sink
  s.add(R(M.iron, [-2.7, F1 + 0.92, -3.72], [-2.7, F1 + 1.22, -3.72], 0.022), R(M.iron, [-2.7, F1 + 1.22, -3.72], [-2.7, F1 + 1.18, -3.5], 0.022));
  s.box(M.dark, -4.3, F1 + 0.93, -3.47, 0.72, 0.02, 0.55);                                   // range
  for (const x of [-4.47, -4.13]) for (const z of [-3.61, -3.33]) s.add(T(M.iron, x, F1 + 0.95, z, 0.1, 0.014, Math.PI / 2));
  s.box(M.dark, -4.3, F1 + 0.45, -3.155, 0.64, 0.5, 0.02); s.box(M.iron, -4.3, F1 + 0.74, -3.12, 0.56, 0.03, 0.03);
  solidBox(M.enamel, -5.3, F1, 2.7, -4.55, F1 + 1.85, 3.55);                                  // fridge
  s.box(M.iron, -4.52, F1 + 1.35, 2.9, 0.04, 0.5, 0.04); s.box(M.dark, -4.545, F1 + 1.02, 3.12, 0.01, 0.015, 0.85);
  s.box(M.floor, -3.2, F1 + 0.76, 0.4, 1.7, 0.07, 1.05);                                      // table
  for (const x of [-3.95, -2.45]) for (const z of [-0.02, 0.82]) s.box(M.floor, x, F1 + 0.37, z, 0.09, 0.72, 0.09);
  s.solid(-4.05, F1, -0.12, -2.35, F1 + 0.8, 0.92);
  for (const [x, z, r] of [[-3.6, -0.4, 0], [-2.8, -0.4, 0], [-3.6, 1.2, Math.PI], [-2.8, 1.2, Math.PI]]) drop(s, 'chair', x, F1, z, r);
  drop(s, 'pot', -3.2, F1 + 0.8, 0.4); drop(s, 'extinguisher', -1.35, F1, -2.6); drop(s, 'bucket', -4.9, F1, 1.9);
  for (const y of [1.55, 1.95]) {
    s.box(M.wood, -3.45, F1 + y, -3.66, 1.0, 0.04, 0.26);
    for (let i = 0; i < 4; i++) s.add(C(i % 2 ? M.enamel : M.brick, -3.82 + i * 0.25, F1 + y + 0.12, -3.66, 0.07, 0.07, 0.2));
  }
  s.light('int', -3.2, 3.05, 0.4, 14);

  /* ---- LIVING ROOM (east, ground) ---- */
  s.span(M.rug, 1.2, F1, -1.9, 4.3, F1 + 0.015, 1.3);
  solidBox(M.sofa, -0.85, F1, -2.1, 0.0, F1 + 0.45, 0.0);                                     // sofa vs partition
  s.span(M.sofa, -0.92, F1 + 0.45, -2.1, -0.62, F1 + 0.95, 0.0);
  for (const z of [-2.2, 0.0]) s.span(M.sofa, -0.9, F1, z, 0.05, F1 + 0.66, z + 0.16);
  for (const z of [-1.55, -0.55]) s.box(M.linen, -0.55, F1 + 0.65, z, 0.14, 0.4, 0.45, 0, 0, 0.25);
  s.box(M.floor, 1.6, F1 + 0.42, -0.9, 0.65, 0.06, 1.15);
  for (const x of [1.34, 1.86]) for (const z of [-1.4, -0.4]) s.box(M.floor, x, F1 + 0.2, z, 0.07, 0.4, 0.07);
  s.solid(1.27, F1, -1.48, 1.93, F1 + 0.45, -0.32);
  s.span(M.brick, 4.95, F1, -2.45, 5.3, F1 + 1.35, -2.1); s.span(M.brick, 4.95, F1, -1.1, 5.3, F1 + 1.35, -0.75);   // fireplace
  s.span(M.brick, 4.95, F1 + 0.9, -2.1, 5.3, F1 + 1.35, -1.1); s.span(M.dark, 5.24, F1, -2.1, 5.3, F1 + 0.9, -1.1);
  s.span(M.wood, 4.82, F1 + 1.35, -2.55, 5.3, F1 + 1.45, -0.65); s.span(M.stone, 4.6, F1, -2.55, 5.3, F1 + 0.06, -0.65);
  for (const z of [-1.8, -1.6, -1.4]) s.add(C(M.bark, 5.1, F1 + 0.14, z, 0.07, 0.07, 0.4, 0, 0, Math.PI / 2));
  s.box(M.ember, 5.1, F1 + 0.08, -1.6, 0.22, 0.04, 0.65);
  s.solid(4.82, F1, -2.55, 5.3, F1 + 1.45, -0.65);
  s.light('int', 4.7, F1 + 0.55, -1.6, 4, 4);
  s.box(M.dark, 5.27, F1 + 1.85, -1.6, 0.04, 0.55, 0.75); s.box(M.sofa, 5.245, F1 + 1.85, -1.6, 0.01, 0.43, 0.63);
  solidBox(M.wood, 3.1, F1, 3.4, 3.35, F1 + 1.5, 3.8);                                        // bookshelf
  for (let k = 0; k < 4; k++) {
    s.box(M.floor, 3.22, F1 + 0.1 + k * 0.42, 3.38, 0.3, 0.03, 0.36);
    for (let i = 0; i < 5; i++) s.box([M.rug, M.quilt, M.sofa, M.linen][(i + k) % 4], 3.12 + i * 0.047, F1 + 0.27 + k * 0.42, 3.28, 0.04, 0.28 + (i % 2) * 0.04, 0.16);
  }
  drop(s, 'chair', 3.2, F1, 0.7, Math.PI * 0.8); drop(s, 'pot', 4.9, F1, 3.4);
  s.light('int', 2.2, 3.05, 0.2, 15);

  /* ---- UPSTAIRS BEDROOMS ---- */
  const bed = (x, z, w, quilt) => {
    s.box(M.floor, x, F2 + 0.25, z, w, 0.22, 2.1); s.box(M.linen, x, F2 + 0.48, z, w - 0.08, 0.24, 2.0);
    s.box(quilt, x, F2 + 0.615, z + 0.3, w - 0.04, 0.05, 1.4);
    s.box(M.linen, x, F2 + 0.66, z - 0.72, w * 0.65, 0.13, 0.42);
    s.box(M.floor, x, F2 + 0.65, z - 1.08, w + 0.08, 1.25, 0.08); s.box(M.floor, x, F2 + 0.42, z + 1.08, w + 0.08, 0.75, 0.08);
    s.solid(x - w / 2, F2, z - 1.12, x + w / 2, F2 + 0.7, z + 1.12);
  };
  const dresser = (x, z) => {
    solidBox(M.wood, x - 0.55, F2, z - 0.25, x + 0.55, F2 + 0.9, z + 0.25);
    for (const y of [0.22, 0.48, 0.74]) for (const d of [-0.26, 0.26]) s.box(M.brass, x, F2 + y, z + d, 0.22, 0.03, 0.03);
  };
  bed(-4.2, -2.6, 1.6, M.quilt); bed(3.9, 1.5, 1.4, M.rug); bed(1.6, 1.5, 1.1, M.sofa);
  dresser(-2.4, 3.45); dresser(2.75, 3.45);
  s.span(M.rug, -4.2, F2, -0.5, -2.0, F2 + 0.012, 2.0);
  solidBox(M.floor, -3.15, F2, -3.75, -2.65, F2 + 0.55, -3.25);
  drop(s, 'pot', -2.9, F2 + 0.55, -3.5); drop(s, 'chair', -4.6, F2, 2.6, 2.4); drop(s, 'crate', -1.45, F2, -3.3, 0.2);
  solidBox(M.wood, -5.3, F2, -0.6, -4.7, F2 + 2.1, 0.6); s.box(M.dark, -4.69, F2 + 1.05, 0, 0.01, 1.9, 0.02);   // wardrobe
  s.light('int', -3.1, 6.1, 0, 12); s.light('int', 2.4, 6.1, 0.5, 14);

  return s.finish(scene, opts);
}

/* =============================== BARN =============================== */
export function createBarn(scene, mats, opts = {}) {
  const M = materials(mats), s = new Structure('barn', M);
  const G = 0.12, LOFT = 3.4, EAVE = 4.2;

  s.floor(M.wood, -5.3, -7.8, 5.3, 7.8, G);
  s.floor(M.dirt, 5.3, -5.8, 8.8, 5.8, G);

  const barnWin = (u, w = 0.9) => ({ a: u - w / 2, b: u + w / 2, bottom: 1.4, top: 2.4 });
  const front = { axis: 'x', c: 7.9, sign: 1, from: -5.5, to: 5.5 };
  const back = { axis: 'x', c: -7.9, sign: -1, from: -5.5, to: 5.5 };
  const left = { axis: 'z', c: -5.4, sign: -1, from: -7.8, to: 7.8 };
  const right = { axis: 'z', c: 5.4, sign: 1, from: -7.8, to: 7.8 };
  const skin = { y0: 0, y1: EAVE, out: M.red, inner: M.wood };
  const frontWins = [barnWin(-3.8), barnWin(3.8)], leftWins = [-6, -3, 0, 5.7].map(u => barnWin(u)), rightWins = [-7, 7].map(u => barnWin(u));
  s.wall({ ...front, ...skin, holes: [{ a: -2, b: 2, bottom: 0, top: 3.2 }, { a: -0.8, b: 0.8, bottom: LOFT, top: 5.3 }, ...frontWins] });
  s.wall({ ...back, ...skin, holes: [{ a: -1.2, b: 1.2, bottom: 0, top: 2.8 }] });
  s.wall({ ...left, ...skin, holes: leftWins });
  s.wall({ ...right, ...skin, holes: [{ a: 0, b: 1.4, bottom: 0, top: 2.35 }, ...rightWins] });
  frontWins.forEach(o => s.window(front, o)); leftWins.forEach(o => s.window(left, o)); rightWins.forEach(o => s.window(right, o));
  for (const x of [-5.5, 5.5]) for (const z of [-8, 8]) s.box(M.trim, x, EAVE / 2, z, 0.22, EAVE, 0.22);
  for (const [x0, z0, x1, z1] of [[-5.56, 7.9, -2.05, 8.06], [2.05, 7.9, 5.56, 8.06], [-5.56, -8.06, -1.25, -7.9], [1.25, -8.06, 5.56, -7.9], [-5.56, -8, -5.4, 8]])
    s.span(M.stone, x0, 0, z0, x1, 0.35, z1);

  // ---- gambrel gables (front has hay-door notch) ----
  const top = [[5.5, EAVE], [4, 6.8], [0, 8.4], [-4, 6.8], [-5.5, EAVE]];
  const frontShape = [[-5.5, EAVE], [-0.8, EAVE], [-0.8, 5.3], [0.8, 5.3], [0.8, EAVE], ...top.slice(0, 4)];
  for (const [pts, z, m] of [[frontShape, 7.9, M.red], [frontShape, 7.8, M.wood], [top, -8, M.red], [top, -7.9, M.wood]]) {
    const g = s.prism(m, pts, 0.1); g[0].translate(0, 0, z); s.add(g);
  }
  for (const z of [7.9, -7.9]) {
    s.solid(-4.8, EAVE, z - 0.1, -0.8, 7, z + 0.1); s.solid(0.8, EAVE, z - 0.1, 4.8, 7, z + 0.1);
  }
  s.solid(-0.8, 5.3, 7.8, 0.8, 7, 8); s.solid(-0.8, LOFT, -8, 0.8, 7, -7.8);
  // white rake trim on both gables
  for (const z of [8.06, -8.06]) for (const d of [-1, 1]) {
    s.slopeX(M.trim, d * 5.58, EAVE - 0.05, d * 4.03, 6.82, z - 0.04, z + 0.04, 0.2);
    s.slopeX(M.trim, d * 4.05, 6.82, 0, 8.45, z - 0.045, z + 0.045, 0.2);
  }
  s.box(M.trim, 0, EAVE, 8.04, 3.1, 0.001, 0.001);
  for (const x of [-3.45, 3.45]) s.box(M.trim, x, EAVE, 8.05, 4.1, 0.16, 0.08);
  for (const x of [-0.88, 0.88]) s.box(M.trim, x, 4.38, 8.05, 0.14, 1.96, 0.08);
  s.box(M.trim, 0, 5.38, 8.05, 1.9, 0.14, 0.08);

  // ---- standing-seam gambrel roof with lining and rafters ----
  for (const d of [-1, 1]) {
    s.slopeX(M.metal, d * 5.78, 3.8, d * 4.02, 6.9, -8.4, 8.4, 0.09);
    s.slopeX(M.metal, d * 4.08, 6.88, 0, 8.52, -8.4, 8.4, 0.09);
    s.slopeX(M.wood, d * 5.45, 4.17, d * 3.97, 6.76, -7.8, 7.8, 0.03);
    s.slopeX(M.wood, d * 3.97, 6.76, 0, 8.34, -7.8, 7.8, 0.03);
    for (let z = -6; z <= 6; z += 3) {
      s.slopeX(M.wood, d * 5.38, 4.12, d * 3.92, 6.68, z - 0.07, z + 0.07, 0.16);
      s.slopeX(M.wood, d * 3.92, 6.68, 0, 8.24, z - 0.07, z + 0.07, 0.16);
    }
    s.box(M.iron, d * 4.04, 6.95, 0, 0.14, 0.07, 16.85);
    s.solid(d > 0 ? 4.85 : -5.4, EAVE, -7.8, d > 0 ? 5.4 : -4.85, 5.6, 7.8);
  }
  s.box(M.galv, 0, 8.6, 0, 0.3, 0.1, 16.9);

  // Cupola with louvres, pyramid cap and weather vane
  s.box(M.red, 0, 8.95, 0, 1.3, 1.0, 1.3);
  for (const x of [-0.66, 0.66]) for (const z of [-0.66, 0.66]) s.box(M.trim, x, 8.95, z, 0.1, 1.05, 0.1);
  for (let y = 8.75; y < 9.4; y += 0.13) for (const d of [-0.67, 0.67]) {
    s.box(M.trim, 0, y, d, 0.9, 0.05, 0.05); s.box(M.trim, d, y, 0, 0.05, 0.05, 0.9);
  }
  s.add(C(M.metal, 0, 9.8, 0, 0, 1.15, 0.75, 0, Math.PI / 4, 0, 4), R(M.iron, [0, 10.1, 0], [0, 11.0, 0], 0.025),
    R(M.iron, [-0.5, 10.75, 0], [0.5, 10.75, 0], 0.018), B(M.dark, -0.45, 10.75, 0, 0.22, 0.2, 0.02),
    C(M.dark, 0.55, 10.75, 0, 0, 0.08, 0.2, 0, 0, -Math.PI / 2));

  // ---- doors: sliding front/back, hay-loft shutters ----
  s.box(M.iron, 0, 3.34, 8.17, 8.4, 0.09, 0.12);
  for (const d of [-1, 1]) {
    s.door({ x: d < 0 ? -2.06 : 0.01, y: G, z: 8.14, parts: barnDoor(M, 2.05, 3.15), slide: [d * 2.05, 0, 0] });
    s.door({ x: d * 0.8, y: LOFT + 0.02, z: 8.02, ry: d < 0 ? 0 : Math.PI, parts: barnDoor(M, 0.79, 1.86), swing: d * Math.PI * 0.75 });
    for (const x of [1, 2.9]) s.box(M.iron, d * x, 3.3, 8.2, 0.14, 0.2, 0.08);
  }
  s.door({ x: -1.25, y: G, z: -8.12, parts: barnDoor(M, 2.5, 2.8), slide: [2.5, 0, 0] });
  s.box(M.iron, 1.2, 2.98, -8.14, 5.1, 0.09, 0.1);
  s.add(R(M.wood, [0, 6.2, 7.9], [0, 6.2, 8.9], 0.08), T(M.iron, 0, 6.0, 8.75, 0.12, 0.025, 0, Math.PI / 2), R(M.dark, [0, 5.9, 8.75], [0, 5.45, 8.75], 0.012));
  s.light('ext', -2.8, 3.75, 8.35, 18, 14); s.light('ext', 2.8, 3.75, 8.35, 18, 14);

  // ---- hayloft + stair ----
  for (const [x0, z0, x1, z1] of [[-5.3, -7.8, -4, -1.5], [-5.3, 3.5, -4, 7.8], [-4, -7.8, 5.3, 7.8]]) s.floor(M.wood, x0, z0, x1, z1, LOFT, 0.08);
  for (let z = -7.2; z < 7.5; z += 1.8) s.span(M.wood, -3.95, LOFT - 0.28, z, 5.3, LOFT - 0.08, z + 0.14);
  for (const x of [-2.2, 2.2]) for (const z of [-5.7, -1.2, 3.3]) {
    s.span(M.wood, x - 0.1, G, z - 0.1, x + 0.1, LOFT - 0.08, z + 0.1); s.solid(x - 0.1, G, z - 0.1, x + 0.1, LOFT, z + 0.1);
    for (const d of [-1, 1]) s.box(M.wood, x, LOFT - 0.55, z + d * 0.33, 0.1, 0.9, 0.1, d * 0.75);
  }
  s.stairs([-4.65, G, 3.5], [-4.65, LOFT, -1.5], 1.2, 1);
  s.box(M.wood, -4, LOFT + 0.95, 1, 0.08, 0.1, 5); s.box(M.wood, -4.65, LOFT + 0.95, 3.5, 1.3, 0.1, 0.08);
  for (let z = -0.3; z <= 3.5; z += 0.95) s.box(M.wood, -4, LOFT + 0.48, z, 0.1, 0.95, 0.1);
  s.solid(-4.05, LOFT, -1.5, -3.95, LOFT + 1, 3.5); s.solid(-5.3, LOFT, 3.46, -4, LOFT + 1, 3.56);
  for (let row = 0; row < 3; row++) for (let i = 0; i < 4 - row; i++) {
    s.box(M.hay, 1.0 + i * 1.0 + row * 0.5, LOFT + 0.23 + row * 0.45, -6.9, 0.96, 0.44, 0.9);
    s.box(M.hay, -3.6 + i * 1.0 + row * 0.5, LOFT + 0.23 + row * 0.45, -6.9, 0.96, 0.44, 0.9);
  }
  s.solid(-4.1, LOFT, -7.4, -0.1, LOFT + 1.3, -6.4); s.solid(0.5, LOFT, -7.4, 4.5, LOFT + 1.3, -6.4);
  [[0, -3], [1.4, -3.4], [3, 1], [-2.5, 5], [2.5, 5.5], [-1, -5]].forEach(([x, z], i) => drop(s, 'bale', x, LOFT, z, i * 0.7));
  drop(s, 'pitchfork', 3.8, LOFT, -5.6); drop(s, 'crate', 3.8, LOFT, 3.5, 0.3);

  // ---- three horse stalls with swinging gates ----
  const Z = [-7.8, -5.6, -3.4, -1.2];
  for (const z of Z.slice(1)) {
    for (const y of [0.35, 0.65, 0.95, 1.25]) s.box(M.wood, 3.8, y, z, 3.1, 0.24, 0.08);
    for (const x of [2.3, 5.25]) s.box(M.wood, x, 0.85, z, 0.14, 1.5, 0.14);
    s.solid(2.25, G, z - 0.07, 5.3, 1.55, z + 0.07);
  }
  for (let i = 0; i < 3; i++) {
    const a = Z[i], b = Z[i + 1];
    s.span(M.wood, 2.24, G, a, 2.36, 1.45, a + 0.55); s.solid(2.22, G, a, 2.38, 1.45, a + 0.55);
    s.door({ x: 2.3, y: G, z: a + 0.58, ry: -Math.PI / 2, parts: gatePanel(M, b - a - 0.68, 1.3), swing: -Math.PI / 2 });
    s.span(M.hay, 2.5, G, a + 0.15, 5.2, G + 0.03, b - 0.15);
    s.span(M.wood, 4.75, 0.6, a + 0.4, 5.3, 0.95, b - 0.4); s.span(M.hay, 4.8, 0.93, a + 0.45, 5.25, 1.02, b - 0.45);
    drop(s, 'bucket', 4.4, G, a + 0.4);
  }

  // ---- workshop: bench, pegboard, tools, storage ----
  s.span(M.wood, -5.3, 0.95, -7.2, -4.45, 1.05, -4.2); s.solid(-5.3, G, -7.2, -4.45, 1.05, -4.2);
  for (const z of [-7.1, -5.7, -4.3]) for (const x of [-5.2, -4.55]) s.box(M.wood, x, 0.53, z, 0.09, 0.85, 0.09);
  s.span(M.floor, -5.3, 1.4, -5.1, -5.25, 2.3, -4.2);
  for (let i = 0; i < 4; i++) {
    const z = -5.0 + i * 0.22;
    s.add(R(M.wood, [-5.21, 1.6, z], [-5.21, 2.0, z], 0.018), B(M.iron, -5.21, 2.05, z, 0.04, 0.08, 0.14));
  }
  s.box(M.iron, -4.6, 1.15, -6.6, 0.2, 0.2, 0.28);                                            // vise
  drop(s, 'toolbox', -4.85, 1.05, -5.4, Math.PI / 2); drop(s, 'bucket', -4.8, 1.05, -4.6);
  drop(s, 'barrel', -3.6, G, -7.2); drop(s, 'barrel', -2.8, G, -7.3); drop(s, 'sack', -4.9, G, -3.5); drop(s, 'sack', -4.85, G, -2.9, 0.8);
  drop(s, 'crate', -4.8, G, 5.2); drop(s, 'crate', -4.75, G + 0.5, 5.2, 0.4); drop(s, 'crate', -4.1, G, 5.5, 0.2);
  drop(s, 'milkCan', -4.9, G, 6.8); drop(s, 'milkCan', -4.45, G, 7.1); drop(s, 'extinguisher', 2.35, G, 7.5);
  drop(s, 'shovel', 5.05, G, 3.0); drop(s, 'pitchfork', 5.05, G, 3.5);
  [[4.6, 6.2], [4.6, 5.6], [3.5, 6.4]].forEach(([x, z], i) => drop(s, 'bale', x, G, z, i * 0.4));
  for (const z of [-4.5, 0.5, 5.5]) s.light('int', 0, 3.02, z, 16, 10);
  s.light('int', 0, 7.2, 0, 22, 12);

  // ---- east lean-to ----
  const lean = { axis: 'z', c: 8.9, sign: 1, from: -5.8, to: 5.8 };
  const lw = [-3.8, -1.3, 1.3, 3.8].map(u => ({ a: u - 0.45, b: u + 0.45, bottom: 1.1, top: 2.0 }));
  s.wall({ ...lean, y0: 0, y1: 2.55, out: M.red, inner: M.wood, holes: lw }); lw.forEach(o => s.window(lean, o));
  for (const [c, sign] of [[5.9, 1], [-5.9, -1]]) {
    const holes = sign > 0 ? [{ a: 6.6, b: 7.7, bottom: 0, top: 2.3 }] : [];
    s.wall({ axis: 'x', c, sign, from: 5.5, to: 9, y0: 0, y1: 2.55, out: M.red, inner: M.wood, holes });
    const g = s.prism(M.red, [[5.5, 2.55], [9, 2.55], [5.5, 3.55]], 0.2); g[0].translate(0, 0, c - 0.1); s.add(g);
    for (const x of [5.6, 8.95]) s.box(M.trim, x, 1.3, c + sign * 0.06, 0.16, 2.6, 0.16);
  }
  s.slopeX(M.metal, 5.45, 3.68, 9.35, 2.55, -6.3, 6.3, 0.08);
  s.door({ x: 6.6, y: G, z: 5.9, parts: barnDoor(M, 1.1, 2.15), swing: -Math.PI * 0.6 });
  for (const z of [-4, -2.6]) { s.span(M.wood, 8, G, z - 0.5, 8.8, 0.8, z + 0.5); s.solid(8, G, z - 0.5, 8.8, 0.8, z + 0.5); }
  drop(s, 'barrel', 8.3, G, 4.9); drop(s, 'sack', 8.4, G, 3.9); drop(s, 'crate', 8.3, G, -5.2);
  s.light('int', 7.2, 2.6, 0, 10, 8);

  return s.finish(scene, opts);
}

/* =============================== SILO =============================== */
export function createSilo(scene, mats, { radius = 2.1, height = 12, ...opts } = {}) {
  const M = materials(mats), s = new Structure('silo', M);
  const gap = 1.1 / radius, DOOR = 2.3;
  const shell = (m, r, y0, y1, start, len) => {
    const g = new THREE.CylinderGeometry(r, r, y1 - y0, 48, 1, true, start, len);
    g.userData.uvScale = [r * len, y1 - y0];
    s.add([g.translate(0, (y0 + y1) / 2, 0), m]);
  };
  for (const [m, r] of [[M.stave, radius], [M.staveIn, radius - 0.14]]) {
    shell(m, r, 0, DOOR, gap / 2, Math.PI * 2 - gap);
    shell(m, r, DOOR, height, 0, Math.PI * 2);
  }
  s.floor(M.stone, -radius * 0.68, -radius * 0.68, radius * 0.68, radius * 0.68, 0.08, 0.06);
  s.add(C(M.stone, 0, 0.02, 0, radius + 0.15, radius + 0.2, 0.08, 0, 0, 0, 40));
  for (let y = 0.35; y < height; y += 0.75) {
    if (y > DOOR) s.add(T(M.iron, 0, y, 0, radius + 0.015, 0.022, Math.PI / 2));
    else {
      const g = new THREE.TorusGeometry(radius + 0.015, 0.022, 6, 48, Math.PI * 2 - gap - 0.05);
      g.rotateX(Math.PI / 2).rotateY(-Math.PI / 2 - gap / 2 - 0.025); s.add([g, M.iron]);
    }
  }
  const dome = new THREE.SphereGeometry(radius + 0.12, 32, 12, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.65, 1).translate(0, height, 0);
  s.add([dome, M.galv], T(M.galv, 0, height, 0, radius + 0.12, 0.07, Math.PI / 2),
    C(M.galv, 0, height + radius * 0.68 + 0.15, 0, 0.22, 0.3, 0.4));
  for (let i = 0; i < 12; i++) {                                                // dome ribs
    const a = i / 12 * Math.PI * 2, at = t => [Math.sin(a) * Math.cos(t) * (radius + 0.14), height + Math.sin(t) * (radius + 0.14) * 0.65, Math.cos(a) * Math.cos(t) * (radius + 0.14)];
    for (let k = 0; k < 6; k++) s.add(R(M.iron, at(k * 0.25), at((k + 1) * 0.25), 0.018));
  }
  // ladder with safety hoops (+X side) and fill pipe
  for (const z of [-0.25, 0.25]) s.add(R(M.iron, [radius + 0.2, 0.3, z], [radius + 0.2, height + 0.4, z], 0.025));
  for (let y = 0.4; y < height; y += 0.32) s.add(R(M.iron, [radius + 0.2, y, -0.25], [radius + 0.2, y, 0.25], 0.014));
  for (let y = 2.8; y < height; y += 1.2) s.add(T(M.iron, radius + 0.42, y, 0, 0.34, 0.015, Math.PI / 2));
  s.add(R(M.galv, [-radius - 0.22, 0.4, 0], [-radius - 0.22, height + 0.5, 0], 0.13), R(M.galv, [-radius - 0.22, height + 0.5, 0], [-0.3, height + radius * 0.68 + 0.3, 0], 0.13));
  // door frame + hatch
  const edge = Math.sin(gap / 2) * radius, zf = Math.cos(gap / 2) * radius;
  for (const x of [-edge - 0.05, edge + 0.05]) s.box(M.iron, x, DOOR / 2, zf, 0.12, DOOR, 0.3);
  s.box(M.iron, 0, DOOR + 0.06, zf + 0.04, edge * 2 + 0.24, 0.12, 0.34);
  const w = edge * 2 - 0.02;
  s.door({ x: -edge + 0.01, y: 0.08, z: zf + 0.14, swing: -Math.PI * 0.6,
    parts: [B(M.galv, w / 2, 1.1, 0, w, 2.18, 0.05), B(M.iron, w / 2, 0.5, 0.035, w, 0.08, 0.02), B(M.iron, w / 2, 1.7, 0.035, w, 0.08, 0.02), B(M.dark, w - 0.1, 1.1, 0.07, 0.04, 0.3, 0.05)] });
  // ring of small AABBs, leaving the doorway clear
  const N = 40, half = Math.PI * (radius - 0.07) / N;
  for (let i = 0; i < N; i++) {
    const a = (i + 0.5) / N * Math.PI * 2, d = Math.min(a, Math.PI * 2 - a);
    const x = Math.sin(a) * (radius - 0.07), z = Math.cos(a) * (radius - 0.07);
    s.solid(x - half, d < gap / 2 + 0.05 ? DOOR : 0, z - half, x + half, height, z + half);
  }
  s.span(M.hay, -0.7, 0.08, -radius + 0.5, 0.7, 0.3, -radius + 1.1);
  drop(s, 'sack', 0.6, 0.08, -0.5); drop(s, 'shovel', -0.9, 0.08, -0.6);
  s.light('int', 0, 3.2, 0, 8, 7);
  return s.finish(scene, opts);
}

/* =============================== SITE =============================== */
export function createSite(scene, mats, { ground = true, trees = true, ...opts } = {}) {
  const M = materials(mats), s = new Structure('farmSite', M);
  if (ground) {
    const g = new THREE.PlaneGeometry(90, 80).rotateX(-Math.PI / 2).translate(0, -0.01, 0);
    s.add([g, M.grass]);
  }
  const ribbon = (pts, width, y) => {
    const curve = new THREE.CatmullRomCurve3(pts.map(p => new THREE.Vector3(p[0], y, p[1])));
    const pos = [], n = 60;
    const edge = (i) => {
      const p = curve.getPoint(i / n), t = curve.getTangent(i / n);
      const side = new THREE.Vector3(t.z, 0, -t.x).multiplyScalar(width / 2);
      return [p.clone().add(side), p.clone().sub(side)];
    };
    for (let i = 0; i < n; i++) {
      const [a, b] = edge(i), [c, d] = edge(i + 1);
      for (const v of [a, c, b, b, c, d]) pos.push(v.x, v.y, v.z);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(pos.length / 3 * 2), 2));
    s.add([g, M.dirt]);
  };
  ribbon([[-8, 40], [-2, 27], [2, 17], [5, 10], [11, 5], [12, 1.5]], 3.8, 0.015);
  ribbon([[3, 14], [-3, 13.5], [-9, 14.5], [-12.2, 12], [-12.2, 11.4]], 1.6, 0.025);
  ribbon([[5, 10], [3, 0], [1, -9], [2, -12.5]], 2.6, 0.02);

  const fence = (pts) => {
    for (let k = 0; k < pts.length - 1; k++) {
      const [x0, z0] = pts[k], [x1, z1] = pts[k + 1];
      const len = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.round(len / 2.2)), ry = -Math.atan2(z1 - z0, x1 - x0);
      for (let i = 0; i <= n; i++) {
        const x = x0 + (x1 - x0) * i / n, z = z0 + (z1 - z0) * i / n;
        s.box(M.wood, x, 0.68, z, 0.16, 1.36, 0.16); s.box(M.wood, x, 1.39, z, 0.19, 0.06, 0.19);
      }
      for (const y of [0.4, 0.75, 1.12]) s.box(M.wood, (x0 + x1) / 2, y, (z0 + z1) / 2, len, 0.12, 0.06, 0, ry);
      const m = Math.ceil(len / 0.5);
      for (let i = 0; i < m; i++) {
        const xa = x0 + (x1 - x0) * i / m, xb = x0 + (x1 - x0) * (i + 1) / m, za = z0 + (z1 - z0) * i / m, zb = z0 + (z1 - z0) * (i + 1) / m;
        s.solid(Math.min(xa, xb) - 0.08, 0, Math.min(za, zb) - 0.08, Math.max(xa, xb) + 0.08, 1.3, Math.max(za, zb) + 0.08);
      }
    }
  };
  fence([[-13.3, 13], [-23.5, 13], [-23.5, -5], [-9, -5]]);
  fence([[-11.1, 13], [-4, 12], [-3, 6], [-3, -5]]);
  fence([[-23.5, 13], [-23.5, 27], [-7, 27]]);
  fence([[1, 30], [6, 17], [13, 15], [31, 15], [31, -3], [22, -3]]);
  fence([[31, -3], [31, -22], [12, -22], [12, -15.5]]);
  s.door({ x: -13.25, y: 0, z: 13, parts: gatePanel(M, 2.1, 1.3), swing: Math.PI * 0.55 });

  // shrubs and flower bed along porch
  const blob = (m, x, y, z, r, seed) => {
    const g = new THREE.IcosahedronGeometry(r, 3), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const v = new THREE.Vector3().fromBufferAttribute(p, i);
      v.multiplyScalar(1 + 0.16 * Math.sin(v.x * 9 + seed) * Math.sin(v.y * 11) * Math.sin(v.z * 10 + seed));
      p.setXYZ(i, v.x, v.y, v.z);
    }
    g.computeVertexNormals(); s.add([g.translate(x, y, z), m]);
  };
  for (let x = -19.2, i = 0; x < -6.5; x += 0.85, i++) if (x < -13.5 || x > -11.1) blob(i % 2 ? M.leaf : M.leaf2, x, 0.3, 11.25, 0.4, i);
  if (trees) [[-27, -14, 1.3], [-22, -18, 1], [-15, -24, 1.4], [-8, -25, 1.1], [22, -27, 1.2], [29, -26, 1], [35, -8, 1.3], [-30, 6, 1.1], [34, 22, 0.9]].forEach(([x, z, k], i) => {
    s.add(C(M.bark, x, 1.5 * k, z, 0.22 * k, 0.4 * k, 3 * k));
    for (const [dx, dy, dz, r] of [[0, 4.2, 0, 2], [1.3, 3.5, 0.4, 1.4], [-1.2, 3.6, -0.5, 1.5], [0.2, 5.3, -0.3, 1.3], [-0.3, 3.4, 1.2, 1.3]])
      blob(i % 2 ? M.leaf : M.leaf2, x + dx * k, dy * k, z + dz * k, r * k, i + dx);
    s.solid(x - 0.35 * k, 0, z - 0.35 * k, x + 0.35 * k, 3, z + 0.35 * k);
  });

  // ---- red tractor ----
  const tractor = (x, z, ry, k = 1) => {
    const p = [B(M.dark, 0.1, 0.78, 0, 2.3, 0.28, 0.5), B(M.redPaint, 0.8, 1.15, 0, 1.3, 0.55, 0.66), C(M.redPaint, 0.8, 1.41, 0, 0.33, 0.33, 1.3, 0, 0, Math.PI / 2),
      B(M.dark, 1.47, 1.18, 0, 0.05, 0.68, 0.6), B(M.iron, -0.35, 1.0, 0, 0.8, 0.35, 0.8), B(M.dark, -0.62, 1.36, 0, 0.42, 0.1, 0.46), B(M.dark, -0.84, 1.62, 0, 0.1, 0.45, 0.46),
      R(M.dark, [0.1, 1.3, 0], [-0.22, 1.82, 0], 0.035), T(M.dark, -0.23, 1.84, 0, 0.22, 0.025, Math.PI / 2, 0, 0.55),
      C(M.iron, 0.75, 2.05, 0.2, 0.06, 0.06, 0.9), C(M.dark, 0.75, 2.55, 0.2, 0.085, 0.085, 0.16), R(M.iron, [1.15, 0.55, -0.8], [1.15, 0.55, 0.8], 0.07)];
    for (const d of [-1, 1]) {
      p.push([place(new THREE.SphereGeometry(0.07, 10, 8), 1.5, 1.3, d * 0.22), M.enamel]);
      p.push(B(M.redPaint, -0.55, 1.74, d * 0.68, 0.95, 0.08, 0.42), B(M.redPaint, -0.08, 1.55, d * 0.68, 0.08, 0.42, 0.42, 0, 0, 0.4));
      for (const [wx, r, w] of [[-0.6, 0.82, 0.42], [1.15, 0.45, 0.26]]) {
        const wz = d * (wx < 0 ? 0.72 : 0.68);
        p.push(C(M.rubber, wx, r, wz, r - 0.07, r - 0.07, w, Math.PI / 2, 0, 0, 28), T(M.rubber, wx, r, wz + w / 2 - 0.07, r - 0.09, 0.09), T(M.rubber, wx, r, wz - w / 2 + 0.07, r - 0.09, 0.09),
          C(M.yellow, wx, r, wz, r * 0.55, r * 0.55, w + 0.03, Math.PI / 2), C(M.iron, wx, r, wz + d * 0.02, r * 0.15, r * 0.15, w + 0.1, Math.PI / 2));
        for (let i = 0; i < 18; i++) {
          const a = i / 18 * Math.PI * 2;
          p.push(B(M.rubber, wx + Math.cos(a) * r, r + Math.sin(a) * r, wz, 0.05, 0.11, w * 0.9, 0, 0, a + Math.PI / 2));
        }
      }
    }
    const mesh = bake(p); mesh.position.set(x, 0.03, z); mesh.rotation.y = ry; mesh.scale.setScalar(k);
    s.group.add(mesh); mesh.updateMatrixWorld(true);
    const b = new THREE.Box3().setFromObject(mesh); s.solid(...b.min.toArray(), ...b.max.toArray());
  };
  tractor(17, 10, 0.35); tractor(-17.5, 19, -0.6, 0.6);

  // yard props
  for (let i = 0; i < 7; i++) {
    const x = 24 + (i % 3) * 2.1, z = 2 + Math.floor(i / 3) * 2.6;
    s.add(C(M.hay, x, 0.7, z, 0.7, 0.7, 1.2, 0, 0, Math.PI / 2, 24));
    s.solid(x - 0.6, 0, z - 0.7, x + 0.6, 1.4, z + 0.7);
  }
  s.span(M.galv, 22.5, 0, -10, 25.5, 0.6, -8.8); s.span(M.dark, 22.6, 0.6, -9.9, 25.4, 0.605, -8.9); s.solid(22.5, 0, -10, 25.5, 0.6, -8.8);
  drop(s, 'bale', 19.5, 0, 6, 0.5); drop(s, 'bale', 19.8, 0, 6.8, 0.2); drop(s, 'barrel', 5.8, 0, 3.4);
  drop(s, 'crate', 5.7, 0, 2.5, 0.6); drop(s, 'milkCan', -6, 0, 9); drop(s, 'bucket', 22, 0, -8.5);

  // yard light pole
  s.add(C(M.wood, 4.5, 2.6, 13, 0.1, 0.14, 5.2), R(M.iron, [4.5, 5.1, 13], [5.3, 5.1, 13], 0.04));
  s.solid(4.35, 0, 12.85, 4.65, 5, 13.15); s.light('ext', 5.3, 4.82, 13, 45, 22);
  return s.finish(scene, opts);
}

/* ============================ FARMSTEAD ============================ */
export function createFarmstead(scene, mats, { position = [0, 0, 0], ground = true, trees = true } = {}) {
  const M = materials(mats);
  const at = (x, z) => [position[0] + x, position[1], position[2] + z];
  const parts = [
    createSite(scene, M, { position: at(0, 0), ground, trees }),
    createFarmhouse(scene, M, { position: at(-14, 3) }),
    createBarn(scene, M, { position: at(12, -7) }),
    createSilo(scene, M, { position: at(2.6, -14), radius: 2.1, height: 12.5 }),
    createSilo(scene, M, { position: at(-2.4, -14.6), radius: 1.9, height: 11 }),
  ];
  const all = key => parts.flatMap(p => p[key]);
  const ray = new THREE.Raycaster(), centre = new THREE.Vector2();
  const api = {
    parts, materials: M,
    colliders: all('colliders'),       // THREE.Box3[] (door boxes update in place)
    walkables: all('walkables'),       // meshes for downward raycasts
    doors: all('doors'),
    pickables: all('pickables'),
    lights: { interior: all('lights').filter(l => l.userData.kind === 'int'), exterior: all('lights').filter(l => l.userData.kind === 'ext') },
    update: dt => parts.forEach(p => p.update(dt)),
    /** Call on 'E'. Toggles the door under the crosshair. */
    interact(camera, maxDist = 3.2) {
      ray.setFromCamera(centre, camera); ray.far = maxDist;
      const hit = ray.intersectObjects(parts.map(p => p.group), true)
        .find(h => h.object.material !== M.glass && h.object.material.visible !== false);
      const door = hit?.object.userData.door;
      door?.toggle();
      return !!door;
    },
    /** hour: 0..24, hook this to your slider. */
    setTimeOfDay(hour) {
      const day = THREE.MathUtils.clamp(Math.sin((hour - 6) / 12 * Math.PI) * 2.5, 0, 1), night = 1 - day;
      for (const l of api.lights.interior) l.intensity = l.userData.base * (0.25 + 0.75 * night);
      for (const l of api.lights.exterior) l.intensity = l.userData.base * night;
      M.lampInt.emissiveIntensity = 0.4 + night * 2;
      M.lampExt.emissiveIntensity = night * 3;
      for (const m of Object.values(M)) if (m.isMeshStandardMaterial) m.envMapIntensity = 0.08 + day * 0.4;
    },
  };
  api.setTimeOfDay(13);
  return api;
}

export { createFarmstead as createBuilding };