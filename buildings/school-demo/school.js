import * as THREE from 'three';
import { Builder } from './kit.js';
import { createMaterials, signTexture } from './textures.js';
import { furnish } from './interior.js';
import { buildRoofAndSite } from './site.js';

export const BASE = 0.3;   // ground-floor height above grade
export const FH = 4;       // floor-to-floor
export const ROOF = BASE + FH * 3;

// Exterior footprint: [axis, plane, from, to, outwardSign, partitionsToAvoid]
const SHELL = [
  ['x', -16, -36, 36, -1, [-24, -15, -4.2, 4.2, 15, 24]], // rear
  ['z', -36, -16, 10, -1, [-9.5, -6]],                    // west end
  ['x', 10, -36, -24, 1, []],                             // west wing front
  ['z', -24, -0.35, 10, 1, [0]],                          // west wing court side
  ['x', 0, -24, -6, 1, [-15]],                            // main front, left
  ['z', -6, 0, 2.5, -1, []],                              // pavilion side
  ['x', 2.5, -6, 6, 1, []],                               // pavilion front
  ['z', 6, 0, 2.5, 1, []],                                // pavilion side
  ['x', 0, 6, 24, 1, [15]],                               // main front, right
  ['z', 24, -0.35, 6, -1, [0]],                           // east wing court side
  ['x', 6, 24, 36, 1, []],                                // east wing front
  ['z', 36, -16, 6, 1, [-9.5, -6]]                        // east end
];

function bays(a, b, avoid, w = 1.5, spacing = 3) {
  const n = Math.floor((b - a) / spacing);
  const start = a + (b - a - n * spacing) / 2 + spacing / 2;
  return Array.from({ length: n }, (_, i) => start + i * spacing)
    .filter(c => !avoid.some(p => Math.abs(c - p) < w / 2 + 0.2));
}

/** A wall with real openings. out = ±1 for exterior (brick + plaster), 0 for partitions. */
function wall(B, { axis, at, a, b, y, h, out = 0, openings = [], layer }) {
  const M = B.M;
  const lay = layer ?? (out ? 'ext' : 'int');
  const seg = (s, e, lo, hi) => {
    if (e - s < 1e-3 || hi - lo < 1e-3) return;
    if (out) {
      B.ab(axis, s, e, y + lo, y + hi, at, at - out * 0.25, M.brick, 'ext');
      B.ab(axis, s, e, y + lo, y + hi, at - out * 0.25, at - out * 0.35, M.plaster, 'int');
      B.solidAB(axis, s, e, y + lo, y + hi, at, at - out * 0.35);
      if (lo === 0 && y === BASE) {        // stone water table + plinth
        B.ab(axis, s, e, 0, BASE + 0.55, at + out * 0.09, at - out * 0.02, M.stone, 'ext');
        B.ab(axis, s, e, BASE + 0.55, BASE + 0.65, at + out * 0.13, at, M.stone, 'ext');
      }
    } else {
      B.ab(axis, s, e, y + lo, y + hi, at - 0.075, at + 0.075, M.plaster, lay);
      B.solidAB(axis, s, e, y + lo, y + hi, at - 0.075, at + 0.075);
      if (lo === 0) B.ab(axis, s, e, y, y + 0.12, at - 0.095, at + 0.095, M.wood, lay);
    }
  };

  let cur = a;
  for (const o of [...openings].sort((p, q) => p.c - q.c)) {
    const s = o.c - o.w / 2, e = o.c + o.w / 2;
    seg(cur, s, 0, h);
    seg(s, e, 0, o.lo);
    seg(s, e, o.hi, h);
    if (o.type === 'win') windowUnit(B, axis, at, out, s, e, y + o.lo, y + o.hi);
    if (o.type === 'door') doorFrame(B, axis, at, out, s, e, y + o.hi, y + o.lo);
    cur = e;
  }
  seg(cur, b, 0, h);
}

/** Recessed double-hung window: frame, mullions, muntins, glass, sill, lintel, keystone. */
function windowUnit(B, axis, at, out, s, e, y0, y1) {
  const M = B.M, d = v => at - out * v, c = (s + e) / 2, t = 0.07;
  const f = (a0, a1, b0, b1, d0 = 0.14, d1 = 0.22, m = M.trim) =>
    B.ab(axis, a0, a1, b0, b1, d(d0), d(d1), m, 'ext');
  f(s, s + t, y0, y1); f(e - t, e, y0, y1);
  f(s + t, e - t, y0, y0 + t); f(s + t, e - t, y1 - t, y1);
  f(c - 0.03, c + 0.03, y0, y1, 0.15, 0.21);
  const mid = y0 + (y1 - y0) * 0.58;
  f(s + t, e - t, mid - 0.04, mid + 0.04, 0.13, 0.21);
  for (const k of [0.29, 0.79]) {
    const yy = y0 + (y1 - y0) * k;
    f(s + t, e - t, yy - 0.012, yy + 0.012, 0.165, 0.2);
  }
  f(s + t, e - t, y0 + t, y1 - t, 0.18, 0.19, M.glass);
  f(s - 0.12, e + 0.12, y0 - 0.14, y0, -0.12, 0.14, M.stone);   // sill
  f(s - 0.15, e + 0.15, y1, y1 + 0.26, -0.05, 0.02, M.stone);   // lintel
  f(c - 0.11, c + 0.11, y1, y1 + 0.34, -0.09, 0, M.stone);      // keystone
  B.ab(axis, s, e, y0, y0 + 0.04, d(0.25), d(0.48), M.wood, 'int'); // inner stool
  B.solidAB(axis, s, e, y0, y1, at, d(0.35));
}

function doorFrame(B, axis, at, out, s, e, top, bottom) {
  const M = B.M;
  const [d0, d1, layer, mat] = out
    ? [at + out * 0.04, at - out * 0.37, 'ext', M.trim]
    : [at - 0.11, at + 0.11, 'int', M.wood];
  B.ab(axis, s - 0.09, s, bottom, top + 0.09, d0, d1, mat, layer);
  B.ab(axis, e, e + 0.09, bottom, top + 0.09, d0, d1, mat, layer);
  B.ab(axis, s, e, top, top + 0.09, d0, d1, mat, layer);
}

/** Hinged single/double door. s = swing direction (+1: toward -Z for axis 'x', toward +X for 'z'). */
function makeDoor(ctx, { axis, at, c, w, y, h, leaves = 1, s = 1, mat }) {
  const { B, group, doors } = ctx, M = B.M;
  const id = doors.length, lw = w / leaves - 0.015, pivots = [];
  for (let i = 0; i < leaves; i++) {
    const g = new THREE.Group();
    const end = i === 0 ? c - w / 2 : c + w / 2;
    g.position.set(axis === 'x' ? end : at, y, axis === 'x' ? at : end);
    const base = axis === 'x' ? (i ? Math.PI : 0) : (i ? Math.PI / 2 : -Math.PI / 2);
    g.rotation.y = base;
    const part = (bw, bh, bd, x, py, z, m) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, bd), m);
      mesh.position.set(x, py, z);
      mesh.castShadow = m !== M.glass;
      mesh.userData = { interactive: 'door', door: id };
      g.add(mesh);
    };
    part(0.16, h, 0.07, 0.08, h / 2, 0, mat);                 // stiles
    part(0.16, h, 0.07, lw - 0.08, h / 2, 0, mat);
    part(lw - 0.32, 1.05, 0.07, lw / 2, 0.525, 0, mat);       // bottom panel
    part(lw - 0.32, 0.2, 0.07, lw / 2, h - 0.1, 0, mat);      // head rail
    part(lw - 0.32, h - 1.25, 0.02, lw / 2, 1.05 + (h - 1.25) / 2, 0, M.glass);
    part(lw - 0.34, 0.28, 0.085, lw / 2, 0.18, 0, M.metal);   // kick plate
    for (const z of [-0.075, 0.075]) {                        // pull handles
      part(0.05, 0.32, 0.03, lw - 0.13, 1.1, z, M.metal);
      part(0.03, 0.03, 0.06, lw - 0.13, 1.22, z * 0.6, M.metal);
    }
    g.userData = { interactive: 'door', door: id };
    group.add(g);
    pivots.push({ g, base, dir: (i ? -1 : 1) * s });
  }
  const collider = axis === 'x'
    ? B.solid(c - w / 2, c + w / 2, y, y + h, at - 0.06, at + 0.06)
    : B.solid(at - 0.06, at + 0.06, y, y + h, c - w / 2, c + w / 2);
  doors.push({ pivots, collider, closed: null, open: false, t: 0 });
}

function buildShell(ctx) {
  const { B } = ctx, M = B.M;
  for (let f = 0; f < 3; f++) {
    const y = BASE + f * FH;
    for (const [axis, at, a, b, out, avoid] of SHELL) {
      let openings = bays(a, b, avoid).map(c => ({ c, w: 1.5, lo: 0.95, hi: 3.15, type: 'win' }));
      if (at === 2.5) {   // pavilion front
        openings = (f === 0 ? [-4.1, 4.1] : [-3.6, 0, 3.6])
          .map(c => ({ c, w: f === 0 ? 1.3 : 1.9, lo: 0.8, hi: 3.3, type: 'win' }));
        if (f === 0) openings.push({ c: 0, w: 3.2, lo: 0, hi: 3.1, type: 'door' });
      }
      if (at === 0 && axis === 'x') openings = openings.filter(o => Math.abs(o.c) > 7);
      if (Math.abs(at) === 6 && axis === 'z') openings = [];
      if (Math.abs(at) === 36 && f === 0) {   // side exits at corridor ends
        openings = openings.filter(o => Math.abs(o.c + 7.5) > 1.6);
        openings.push({ c: -7.75, w: 1.8, lo: 0, hi: 2.7, type: 'door' });
      }
      wall(B, { axis, at, a, b, y, h: FH, out, openings });

      // String course between floors
      if (f > 0) B.ab(axis, a - 0.08, b + 0.08, y - 0.17, y + 0.08, at + out * 0.1, at - out * 0.02, M.stone);
    }
  }

  // Layered cornice, parapet and coping
  for (const [axis, at, a, b, out] of SHELL) {
    const band = (lo, hi, proj, m) =>
      B.ab(axis, a - proj, b + proj, ROOF + lo, ROOF + hi, at + out * proj, at - out * 0.02, m);
    band(-0.45, -0.25, 0.08, M.stone);
    band(-0.25, -0.05, 0.18, M.stone);
    band(-0.05, 0.12, 0.3, M.stone);
    for (let p = a + 0.25; p < b; p += 0.5)   // dentils
      B.ab(axis, p, p + 0.2, ROOF - 0.58, ROOF - 0.45, at + out * 0.12, at, M.stone);

    const runs = at === -16 ? [[a, -4.2], [4.2, b]] : [[a, b]];
    for (const [s, e] of runs) {
      if (at === 0 && axis === 'x' && Math.abs(s + e) < 1) continue;
      B.ab(axis, s, e, ROOF, ROOF + 1.05, at, at - out * 0.3, M.brick);
      B.ab(axis, s, e, ROOF + 1.05, ROOF + 1.18, at + out * 0.08, at - out * 0.38, M.stone);
      B.solidAB(axis, s, e, ROOF, ROOF + 1.2, at, at - out * 0.3);
    }
  }

  // Quoins: alternating long/short corner stones
  const corners = [[-36, 10, -1, 1], [-24, 10, 1, 1], [-36, -16, -1, -1], [36, -16, 1, -1],
                   [36, 6, 1, 1], [24, 6, -1, 1], [-6, 2.5, -1, 1], [6, 2.5, 1, 1]];
  for (const [x, z, sx, sz] of corners) {
    for (let i = 0, y = BASE + 0.65; y < ROOF - 0.9; i++, y += 0.42) {
      const lx = i % 2 ? 0.7 : 0.42;
      B.span(x + sx * 0.045, x - sx * lx, y, y + 0.36, z + sz * 0.045, z - sz * 0.3, M.stone);
    }
  }

  // Downpipes with hopper heads and brackets
  for (const [x, z] of [[-35.2, 10.14], [-24.7, 10.14], [-23.82, 0.3], [23.82, 0.3],
                        [35.2, 6.14], [-20.9, -16.14], [20.9, -16.14]]) {
    B.cyl(0.07, 0.07, ROOF - 0.7, x, (ROOF - 0.7) / 2, z, M.darkMetal);
    B.span(x - 0.18, x + 0.18, ROOF - 0.75, ROOF - 0.45, z - 0.12, z + 0.12, M.darkMetal);
    for (let y = 1.5; y < ROOF - 1; y += 2.2) B.span(x - 0.11, x + 0.11, y, y + 0.05, z - 0.1, z + 0.1, M.metal);
  }
}

function buildEntrance(ctx) {
  const { B, lampSpots } = ctx, M = B.M;
  // Stone portal with stepped pilasters
  for (const sx of [-1, 1]) {
    B.span(sx * 1.75, sx * 2.45, 0, BASE + 3.3, 2.5, 2.82, M.stone);
    B.span(sx * 1.68, sx * 2.52, 0, BASE + 0.45, 2.5, 2.92, M.stone);
    B.span(sx * 1.68, sx * 2.52, BASE + 3.1, BASE + 3.3, 2.5, 2.92, M.stone);
    B.solid(sx * 1.75, sx * 2.45, 0, BASE + 3.3, 2.5, 2.85);
    for (let i = -2; i <= 2; i++)    // pilaster flutes
      B.span(sx * 2.1 + i * 0.11 - 0.02, sx * 2.1 + i * 0.11 + 0.02, BASE + 0.5, BASE + 3.05, 2.82, 2.845, M.stone);
    // Wall lanterns
    B.span(sx * 2.04, sx * 2.16, BASE + 2.45, BASE + 2.5, 2.8, 3.1, M.darkMetal);
    B.cyl(0.13, 0.09, 0.34, sx * 2.1, BASE + 2.3, 3.08, M.lamp, 'ext', 8);
    B.cyl(0.02, 0.19, 0.14, sx * 2.1, BASE + 2.54, 3.08, M.darkMetal, 'ext', 8);
    lampSpots.push(new THREE.Vector3(sx * 2.1, BASE + 2.2, 3.5));
  }
  B.span(-2.65, 2.65, BASE + 3.3, BASE + 4.05, 2.5, 2.9, M.stone);
  B.span(-2.85, 2.85, BASE + 4.05, BASE + 4.22, 2.5, 3.1, M.stone);
  const sign = new THREE.MeshStandardMaterial({ map: signTexture('PUBLIC SCHOOL'), roughness: 0.85 });
  B.add(new THREE.PlaneGeometry(4.6, 0.58).translate(0, BASE + 3.67, 2.91), sign, 'ext', true);

  // Pediment gable with raking cornice and clock
  const tri = new THREE.Shape([new THREE.Vector2(-6.3, 0), new THREE.Vector2(6.3, 0), new THREE.Vector2(0, 2.8)]);
  B.add(new THREE.ExtrudeGeometry(tri, { depth: 0.45, bevelEnabled: false }).translate(0, ROOF + 0.1, 2.1), M.brick);
  for (const sx of [-1, 1]) {
    B.rod([sx * 6.4, ROOF + 0.15, 2.55], [0, ROOF + 2.98, 2.55], 0.16, M.stone, 'ext', 4);
    B.rod([sx * 6.4, ROOF + 0.15, 2.05], [0, ROOF + 2.98, 2.05], 0.12, M.stone, 'ext', 4);
  }
  B.cyl(0.72, 0.72, 0.1, 0, ROOF + 1.15, 2.58, M.stone, 'ext', 32, Math.PI / 2);
  B.cyl(0.6, 0.6, 0.12, 0, ROOF + 1.15, 2.6, M.white, 'ext', 32, Math.PI / 2);
  B.rod([0, ROOF + 1.15, 2.68], [0, ROOF + 1.6, 2.68], 0.025, M.darkMetal);
  B.rod([0, ROOF + 1.15, 2.68], [0.3, ROOF + 1.02, 2.68], 0.032, M.darkMetal);
  for (let i = 0; i < 12; i++) {
    const a = i * Math.PI / 6;
    B.cyl(0.028, 0.028, 0.04, Math.cos(a) * 0.5, ROOF + 1.15 + Math.sin(a) * 0.5, 2.67, M.darkMetal, 'ext', 6, Math.PI / 2);
  }

  // Front steps and landing
  B.span(-3.4, 3.4, 0, BASE, 2.5, 4.2, M.concrete); B.walk(-3.4, 3.4, 2.15, 4.2, BASE);
  B.span(-3.9, 3.9, 0, BASE / 2, 4.2, 4.7, M.concrete); B.walk(-3.9, 3.9, 4.2, 4.7, BASE / 2);
  for (const x of [-3.3, 3.3]) {
    B.rod([x, BASE + 0.9, 2.9], [x, 1.0, 4.6], 0.035, M.darkMetal);
    B.rod([x, BASE, 2.9], [x, BASE + 0.9, 2.9], 0.035, M.darkMetal);
    B.rod([x, 0, 4.6], [x, 1.0, 4.6], 0.035, M.darkMetal);
    B.solid(x - 0.05, x + 0.05, 0, 1.2, 2.9, 4.6);
  }
  // Side-exit stoops
  for (const sx of [-1, 1]) {
    B.span(sx * 36, sx * 37.6, 0, BASE, -9.3, -6.2, M.concrete);
    B.walk(Math.min(sx * 35.6, sx * 37.6), Math.max(sx * 35.6, sx * 37.6), -9.3, -6.2, BASE);
    B.span(sx * 36.05, sx * 37.4, BASE + 3, BASE + 3.14, -9.4, -6.1, M.darkMetal);  // canopy
    lampSpots.push(new THREE.Vector3(sx * 36.8, BASE + 2.8, -7.75));
    B.span(sx * 36.5, sx * 36.9, BASE + 2.92, BASE + 3, -7.95, -7.55, M.lamp);
  }

  makeDoor(ctx, { axis: 'x', at: 2.32, c: 0, w: 3.2, y: BASE, h: 3.08, leaves: 2, s: -1, mat: M.wood });
  for (const sx of [-1, 1])
    makeDoor(ctx, { axis: 'z', at: sx * 35.82, c: -7.75, w: 1.8, y: BASE, h: 2.68, leaves: 2, s: sx, mat: M.green });
}

function buildFloorsAndPartitions(ctx) {
  const { B } = ctx, M = B.M;
  const full = [[-35.95, -24, -15.95, 9.95], [-5.95, 5.95, 0, 2.45], [24, 35.95, -15.95, 5.95]];
  const groundMain = [[-24, 24, -15.95, 0]];
  const upperMain = [[-24, -1.8, -15.95, 0], [4.2, 24, -15.95, 0], [-1.8, 4.2, -9.6, 0], [-1.8, 4.2, -15.95, -15.65]];

  for (let f = 0; f <= 3; f++) {
    const y = BASE + f * FH;
    for (const [x0, x1, z0, z1] of [...full, ...(f ? upperMain : groundMain)]) {
      B.plane(x0, x1, z0, z1, y, f === 3 ? M.roof : M.floorTile, f === 3 ? 'ext' : 'int');
      B.span(x0, x1, Math.max(0, y - 0.28), y - 0.01, z0, z1, M.concrete, 'int');
      if (f) B.plane(x0, x1, z0, z1, y - 0.29, M.ceiling, 'int', false);
      B.walk(x0, x1, z0, z1, y);
    }
    if (f === 3) break;

    const h = FH - 0.29;
    const door = c => ({ c, w: 1.2, lo: 0, hi: 2.45, type: 'door' });
    const north = [-34.5, -22.5, -13.5, 7.5, 16.5, 25.5];    // z = -6
    const south = [-34.5, -22.5, -13.5, -3, 5.7, 16.5, 25.5]; // z = -9.5

    wall(B, { axis: 'x', at: -6, a: -35.65, b: -6, y, h, openings: north.filter(c => c < 0).map(door) });
    wall(B, { axis: 'x', at: -6, a: 6, b: 35.65, y, h, openings: north.filter(c => c > 0).map(door) });
    wall(B, { axis: 'x', at: -9.5, a: -35.65, b: 35.65, y, h,
      openings: south.map(c => ({ ...door(c), w: c === -3 ? 1.4 : 1.2 })) });
    for (const x of [-15, -6, 6, 15]) wall(B, { axis: 'z', at: x, a: -6, b: Math.abs(x) === 6 ? 0 : -0.35, y, h });
    for (const x of [-15, -4.2, 4.2, 15]) wall(B, { axis: 'z', at: x, a: -15.65, b: -9.5, y, h });
    for (const x of [-24, 24]) {
      wall(B, { axis: 'z', at: x, a: -15.65, b: -9.5, y, h });
      wall(B, { axis: 'z', at: x, a: -6, b: -0.35, y, h });
    }

    for (const c of north) makeDoor(ctx, { axis: 'x', at: -6, c, w: 1.2, y, h: 2.43, s: -1, mat: M.wood });
    for (const c of south) makeDoor(ctx, { axis: 'x', at: -9.5, c, w: c === -3 ? 1.4 : 1.2, y, h: 2.43, s: 1, mat: M.wood });
  }
}

/** Switchback stair from ground floor to roof, plus roof penthouse. */
function buildStairs(ctx) {
  const { B, lightSpots } = ctx, M = B.M;
  const A = [-12.75, -9.6], C = [-15.65, -12.75], N = 12, run = 0.3, rise = FH / 2 / N;

  for (let f = 0; f < 3; f++) {
    const y = BASE + f * FH;
    for (let i = 0; i < N; i++) {
      // flight 1 (rises toward +X, front lane)
      const x1 = -1.8 + i * run, t1 = y + (i + 1) * rise;
      B.span(x1, x1 + run, t1 - 0.34, t1, A[0] + 0.05, A[1], M.concrete, 'int');
      B.span(x1 - 0.02, x1 + 0.06, t1, t1 + 0.012, A[0] + 0.05, A[1], M.darkMetal, 'int');
      // flight 2 (rises toward -X, rear lane)
      const x2 = 1.8 - i * run, t2 = y + FH / 2 + (i + 1) * rise;
      B.span(x2 - run, x2, t2 - 0.34, t2, C[0], C[1] - 0.05, M.concrete, 'int');
      B.span(x2 - 0.06, x2 + 0.02, t2, t2 + 0.012, C[0], C[1] - 0.05, M.darkMetal, 'int');
    }
    B.ramp(-1.8, y, 1.8, y + FH / 2, A[0], A[1]);
    B.ramp(1.8, y + FH / 2, -1.8, y + FH, C[0], C[1]);
    // mid landing
    B.span(1.8, 4.125, y + 1.72, y + 2, C[0], A[1], M.concrete, 'int');
    B.walk(1.8, 4.2, C[0], A[1], y + 2);
    // handrails and balusters
    for (const z of [-12.68, -12.82]) {
      const front = z > -12.75;
      const ya = front ? y : y + FH, yb = y + FH / 2;
      B.rod([-1.8, ya + 0.95, z], [1.8, yb + 0.95, z], 0.035, M.darkMetal, 'int');
      for (let i = 0; i <= 8; i++) {
        const k = i / 8, x = -1.8 + 3.6 * k, yy = ya + (yb - ya) * k;
        B.rod([x, yy, z], [x, yy + 0.95, z], 0.015, M.metal, 'int');
      }
    }
    lightSpots.push(new THREE.Vector3(3, y + 3.4, -12.7));
    B.span(2.5, 3.5, y + 3.66, y + 3.7, -15, -14.4, M.panel, 'int');
  }
  B.solid(-1.8, 1.8, BASE, ROOF + 2, -12.8, -12.7);              // central rail
  for (let i = 2; i < N; i++)                                    // no walking under flight 1
    B.solid(-1.8 + i * run, -1.8 + (i + 1) * run, BASE, BASE + i * rise - 0.02, A[0], A[1]);
  B.solid(1.8, 4.2, BASE, BASE + 1.6, A[0], A[1]);
  // guard rail at the top opening
  B.rod([-1.8, ROOF + 1, A[0]], [-1.8, ROOF + 1, A[1]], 0.04, M.darkMetal, 'int');
  for (let z = A[0]; z <= A[1]; z += 0.3) B.rod([-1.8, ROOF, z], [-1.8, ROOF + 1, z], 0.015, M.metal, 'int');
  B.solid(-1.87, -1.77, ROOF, ROOF + 1.1, A[0], A[1]);

  // Stairwell side walls above floor partitions (close the slab gaps)
  for (const x of [-4.2, 4.2])
    for (let f = 1; f <= 3; f++)
      B.span(x - 0.075, x + 0.075, BASE + f * FH - 0.29, BASE + f * FH, -15.65, -9.5, M.plaster, 'int');

  // Penthouse on the roof
  const h = 3.1;
  wall(B, { axis: 'x', at: -9.5, a: -4.2, b: 4.2, y: ROOF, h, out: 1,
    openings: [{ c: -3, w: 1.4, lo: 0, hi: 2.45, type: 'door' }] });
  wall(B, { axis: 'x', at: -16, a: -4.2, b: 4.2, y: ROOF, h, out: -1 });
  wall(B, { axis: 'z', at: -4.2, a: -16, b: -9.5, y: ROOF, h, out: -1 });
  wall(B, { axis: 'z', at: 4.2, a: -16, b: -9.5, y: ROOF, h, out: 1 });
  B.span(-4.45, 4.45, ROOF + h, ROOF + h + 0.25, -16.25, -9.25, M.stone);
  B.plane(-4.2, 4.2, -16, -9.5, ROOF + h + 0.26, M.roof);
  makeDoor(ctx, { axis: 'x', at: -9.68, c: -3, w: 1.4, y: ROOF, h: 2.43, s: -1, mat: M.darkMetal });
}

/**
 * @param {THREE.Scene} scene
 * @param {object} materials  optional overrides, e.g. { brick: myBrickMaterial }
 * @param {object} options    { position:Vector3, rotationY (multiples of PI/2), site:boolean }
 */
export function createBuilding(scene, materials = {}, options = {}) {
  const M = createMaterials(materials);
  const B = new Builder(M);
  const group = new THREE.Group(); group.name = 'PublicSchool';
  const layers = { ext: new THREE.Group(), int: new THREE.Group(), site: new THREE.Group() };
  const interiorProps = new THREE.Group();
  group.add(layers.ext, layers.int, layers.site, interiorProps);

  const ctx = { B, group, layers, interiorProps, doors: [], pickables: [], lightSpots: [], lampSpots: [], beacons: [] };
  buildShell(ctx);
  buildEntrance(ctx);
  buildFloorsAndPartitions(ctx);
  buildStairs(ctx);
  furnish(ctx);
  buildRoofAndSite(ctx, options.site !== false);
  B.build(layers);

  // Place in the world
  group.position.copy(options.position ?? new THREE.Vector3());
  group.rotation.y = options.rotationY ?? 0;
  scene.add(group);
  group.updateMatrixWorld(true);
  B.colliders.forEach(b => b.applyMatrix4(group.matrixWorld));
  B.walkables.forEach(m => { group.add(m); m.updateMatrixWorld(true); });
  ctx.doors.forEach(d => { d.closed = d.collider.clone(); });

  // Fixed-size light pools: hundreds of fixtures, only 12 real lights, no shader recompiles
  const pool = (n, color, dist) => Array.from({ length: n }, () => {
    const l = new THREE.PointLight(color, 0, dist, 1.6);
    group.add(l);
    return l;
  });
  const indoor = pool(8, 0xffefd6, 13);
  const outdoor = pool(4, 0xffc978, 18);
  let night = 0, timer = 1, clock = 0;

  const assign = (lights, spots, from) => {
    const near = spots.slice().sort((a, b) => a.distanceToSquared(from) - b.distanceToSquared(from));
    lights.forEach((l, i) => near[i] && l.position.copy(near[i]));
  };

  function setTimeOfDay(hour) {
    const day = THREE.MathUtils.clamp(Math.sin((hour - 6) / 12 * Math.PI) * 2.5, 0, 1);
    night = 1 - day;
    M.panel.emissiveIntensity = 0.7 + night * 0.8;
    M.screen.emissiveIntensity = 0.6 + night * 0.6;
    M.lamp.emissiveIntensity = night * 3;
    indoor.forEach(l => { l.intensity = 5 + night * 9; });
    outdoor.forEach(l => { l.intensity = night * 22; });
    Object.values(M).forEach(m => { m.envMapIntensity = 0.06 + day * 0.3; });
  }

  const local = new THREE.Vector3();
  function update(dt, playerPos) {
    clock += dt; timer += dt;
    for (const d of ctx.doors) {
      const target = d.open ? 1 : 0;
      d.t += THREE.MathUtils.clamp(target - d.t, -dt * 2, dt * 2);
      const k = d.t * d.t * (3 - 2 * d.t);
      d.pivots.forEach(p => { p.g.rotation.y = p.base + p.dir * k * 1.65; });
      if (d.t > 0.45) d.collider.makeEmpty();
      else if (d.collider.isEmpty() && !(playerPos && d.closed.distanceToPoint(
        local.set(playerPos.x, d.closed.min.y + 1, playerPos.z)) < 0.45)) d.collider.copy(d.closed);
    }
    M.beacon.emissiveIntensity = (clock % 1.4 < 0.2) ? 4 * (0.25 + night) : 0;
    if (playerPos && timer > 0.3) {
      timer = 0;
      group.worldToLocal(local.copy(playerPos));
      assign(indoor, ctx.lightSpots, local);
      assign(outdoor, ctx.lampSpots, local);
      const near = Math.hypot(local.x, local.z) < 160;   // cull interior on distant views
      layers.int.visible = interiorProps.visible = near;
    }
  }

  const hit = new THREE.Vector3();
  /** Call on "E": toggles the door under the crosshair. Returns true if one was used. */
  function interact(raycaster, reach = 3.2) {
    const doorMeshes = ctx.doors.flatMap(d => d.pivots.map(p => p.g));
    const first = raycaster.intersectObjects(doorMeshes, true)[0];
    if (!first || first.distance > reach) return false;
    const door = ctx.doors[first.object.userData.door];
    const blocked = B.colliders.some(b => b !== door.collider && !b.isEmpty()
      && raycaster.ray.intersectBox(b, hit)
      && hit.distanceTo(raycaster.ray.origin) < first.distance - 0.3);
    if (blocked) return false;
    door.open = !door.open;
    return true;
  }

  function dispose() {
    scene.remove(group);
    group.traverse(o => o.geometry?.dispose());
    Object.values(M).forEach(m => { m.map?.dispose(); m.normalMap?.dispose(); m.roughnessMap?.dispose(); m.dispose(); });
  }

  setTimeOfDay(12);
  return { group, colliders: B.colliders, walkables: B.walkables, doors: ctx.doors,
           pickables: ctx.pickables, materials: M, setTimeOfDay, update, interact, dispose };
}