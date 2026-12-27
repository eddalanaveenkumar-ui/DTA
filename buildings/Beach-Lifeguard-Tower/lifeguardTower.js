import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { rng, woodSet, metalSet, grainSet, canvasTex } from './textures.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const PI = Math.PI;

function defaultMaterials() {
  const std = (o) => new THREE.MeshStandardMaterial(o);
  const tex = (set, o = {}) => std({ ...set, roughness: 1, metalness: o.metal ? 1 : 0,
    ...(o.metal ? {} : { metalnessMap: null }), color: o.color ?? 0xffffff });

  const siding = woodSet([204, 193, 170], [132, 118, 98], 0.34);
  const timber = woodSet([176, 162, 137], [112, 99, 82], 0.46);
  const deck = woodSet([181, 166, 140], [135, 119, 96], 0.52);
  const galv = metalSet([168, 172, 174], [128, 76, 42], 0.3);
  const sand = grainSet([214, 186, 142], 0.35, 0.95, 512, 3);
  const rubber = grainSet([28, 28, 30], 0.4, 0.88, 256, 2);
  const roof = grainSet([150, 143, 130], 0.3, 0.9, 512, 2.5);

  return {
    siding: tex(siding),
    siding2: tex(siding, { color: 0xeae6de }),
    timber: tex(timber),
    timber2: tex(timber, { color: 0xddd5c8 }),
    deck: tex(deck),
    deck2: tex(deck, { color: 0xe3ddd2 }),
    trim: tex(siding, { color: 0xfffaf0 }),
    interior: tex(siding, { color: 0xf4f7f4 }),
    metal: tex(galv, { metal: true }),
    sand: tex(sand),
    rubber: tex(rubber),
    roof: tex(roof),
    white: std({ color: 0xe9e8e3, roughness: 0.34, metalness: 0.15 }),
    red: std({ color: 0xb5231c, roughness: 0.38, metalness: 0.1 }),
    yellow: std({ color: 0xf0c21a, roughness: 0.3 }),
    orange: std({ color: 0xe85d0c, roughness: 0.55 }),
    blue: std({ color: 0x1f4f86, roughness: 0.5 }),
    black: std({ color: 0x151618, roughness: 0.55, metalness: 0.2 }),
    chrome: std({ color: 0xd5d8da, roughness: 0.18, metalness: 1 }),
    rope: std({ color: 0xd8cfb4, roughness: 0.95 }),
    grass: std({ color: 0x8c8a4a, roughness: 0.9, side: THREE.DoubleSide }),
    glass: std({ color: 0xa9cbd6, roughness: 0.04, metalness: 0.4, transparent: true,
      opacity: 0.2, depthWrite: false, side: THREE.DoubleSide, envMapIntensity: 1.6 }),
    lamp: std({ color: 0xfff6df, emissive: 0xffdfa8, emissiveIntensity: 0.3 }),
    flood: std({ color: 0xffffff, emissive: 0xfff1d0, emissiveIntensity: 0.1 }),
    beacon: std({ color: 0xff3020, emissive: 0xff1800, emissiveIntensity: 1.2, transparent: true, opacity: 0.85 }),
    led: std({ color: 0x113311, emissive: 0x33ff66, emissiveIntensity: 1.5 })
  };
}

export function createBuilding(scene, materials = {}, options = {}) {
  const {
    position = V(0, 0, 0), rotationY = 0, signText = 'BEACH LIFEGUARD',
    vehicle = true, site = true, propsToScene = true
  } = options;
  const M = { ...defaultMaterials(), ...materials };
  const rand = rng(7);

  const group = new THREE.Group(); group.name = 'LifeguardTower';
  const fixed = new THREE.Group();      // merged by material at the end
  const dyn = new THREE.Group();        // doors, flag, beacon, props
  group.add(dyn);

  const local = [];                     // building-space AABBs
  const walkables = [], pickables = [], doors = [];

  /* ───────────── geometry helpers ───────────── */
  function worldUV(g, dims, tile = 1.6) {
    const p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv;
    const ou = rand(), ov = rand();
    for (let i = 0; i < p.count; i++) {
      const a = [Math.abs(n.getX(i)), Math.abs(n.getY(i)), Math.abs(n.getZ(i))];
      const face = a.indexOf(Math.max(...a));
      let [s, t] = [0, 1, 2].filter(k => k !== face);
      if (dims[t] > dims[s]) [s, t] = [t, s];       // grain follows long side
      uv.setXY(i, p.getComponent(i, s) / tile + ou, p.getComponent(i, t) / tile + ov);
    }
    return g;
  }
  function boxGeo(w, h, d, r = 0.008) {
    const rr = Math.min(r, Math.min(w, h, d) * 0.4);
    const g = rr > 0.002 ? new RoundedBoxGeometry(w, h, d, 1, rr) : new THREE.BoxGeometry(w, h, d);
    return worldUV(g, [w, h, d]);
  }
  function add(geo, mat, x = 0, y = 0, z = 0, parent = fixed, rx = 0, ry = 0, rz = 0) {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z); m.rotation.set(rx, ry, rz);
    m.castShadow = !mat.transparent; m.receiveShadow = true;
    parent.add(m);
    return m;
  }
  const box = (w, h, d, mat, x, y, z, parent = fixed, rx = 0, ry = 0, rz = 0, r) =>
    add(boxGeo(w, h, d, r), mat, x, y, z, parent, rx, ry, rz);
  const cyl = (r1, r2, h, mat, x, y, z, parent = fixed, rx = 0, ry = 0, rz = 0, seg = 16) =>
    add(new THREE.CylinderGeometry(r1, r2, h, seg), mat, x, y, z, parent, rx, ry, rz);

  function beam(a, b, h, d, mat, parent = fixed) {
    const dir = b.clone().sub(a), len = dir.length(); dir.normalize();
    let side = dir.clone().cross(V(0, 1, 0));
    if (side.lengthSq() < 1e-4) side = V(0, 0, 1);
    side.normalize();
    const up = side.clone().cross(dir);
    const m = box(len, h, d, mat, 0, 0, 0, parent);
    m.position.copy(a).addScaledVector(dir, len / 2);
    m.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(dir, up, side));
    return m;
  }
  const rod = (a, b, r, mat, parent = fixed) => {
    const dir = b.clone().sub(a);
    const m = cyl(r, r, dir.length(), mat, 0, 0, 0, parent, 0, 0, 0, 10);
    m.position.copy(a).addScaledVector(dir, 0.5);
    m.quaternion.setFromUnitVectors(V(0, 1, 0), dir.normalize());
    return m;
  };
  const tube = (pts, r, mat, parent = fixed, closed = false) =>
    add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, closed), 48, r, 8, closed), mat, 0, 0, 0, parent);
  const col = (x0, y0, z0, x1, y1, z1) => {
    const b = new THREE.Box3(V(x0, y0, z0), V(x1, y1, z1)); local.push(b); return b;
  };
  const bolt = (x, y, z, axis = 'z') =>
    cyl(0.022, 0.022, 0.025, M.metal, x, y, z, fixed, axis === 'z' ? PI / 2 : 0, 0, axis === 'x' ? PI / 2 : 0, 6);
  const decal = (w, h, map, x, y, z, ry = 0, parent = fixed, extra = {}) =>
    add(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map, roughness: 0.6, ...extra }),
      x, y, z, parent, 0, ry, 0);

  /* ───────────── dimensions ───────────── */
  const F = 2.2;                                  // deck top
  const DX0 = -2.6, DX1 = 2.55, DZ0 = -1.9, DZ1 = 2.1;
  const WH = 2.35;                                // cabin wall height

  /* ───────────── stilts, footings, bracing ───────────── */
  const PX = [-2.35, 0.0, 2.3], PZ = [-1.65, 1.85];
  for (const x of PX) for (const z of PZ) {
    box(0.2, F - 0.05, 0.2, M.timber, x, (F - 0.05) / 2, z, fixed, 0, 0, 0, 0.022);
    box(0.3, 0.09, 0.3, M.timber2, x, 0.05, z);
    box(0.215, 0.1, 0.215, M.metal, x, F - 0.34, z);
    for (const y of [F - 0.3, 0.35]) { bolt(x, y, z + 0.112); bolt(x, y, z - 0.112); }
    col(x - 0.11, 0, z - 0.11, x + 0.11, F - 0.25, z + 0.11);
  }
  for (const [i, z] of PZ.entries()) {
    const out = i ? 0.13 : -0.13;
    for (let k = 0; k < 2; k++) {
      beam(V(PX[k], 0.28, z + out), V(PX[k + 1], F - 0.42, z + out), 0.13, 0.05, M.timber2);
      beam(V(PX[k], F - 0.42, z + out * 1.4), V(PX[k + 1], 0.28, z + out * 1.4), 0.13, 0.05, M.timber);
    }
    beam(V(PX[0], 0.5, z), V(PX[2], 0.5, z), 0.12, 0.08, M.timber);
  }
  for (const x of PX) {
    beam(V(x + 0.13, 0.28, PZ[0]), V(x + 0.13, F - 0.42, PZ[1]), 0.13, 0.05, M.timber2);
    beam(V(x + 0.18, F - 0.42, PZ[0]), V(x + 0.18, 0.28, PZ[1]), 0.13, 0.05, M.timber);
    beam(V(x, F - 0.19, DZ0 + 0.05), V(x, F - 0.19, DZ1 - 0.05), 0.2, 0.12, M.timber);
  }
  for (let x = DX0 + 0.1; x < DX1; x += 0.5)
    box(0.06, 0.1, DZ1 - DZ0 - 0.06, M.timber2, x, F - 0.1, (DZ0 + DZ1) / 2);
  for (const z of [DZ0, DZ1]) box(DX1 - DX0, 0.22, 0.07, M.timber, (DX0 + DX1) / 2, F - 0.13, z);
  for (const x of [DX0, DX1]) box(0.07, 0.22, DZ1 - DZ0, M.timber, x, F - 0.13, (DZ0 + DZ1) / 2);

  /* ───────────── deck boards ───────────── */
  for (let z = DZ0; z < DZ1 - 0.02; z += 0.148) {
    box(DX1 - DX0, 0.048, 0.138, rand() > 0.5 ? M.deck : M.deck2,
      (DX0 + DX1) / 2, F - 0.026, z + 0.072);
    for (let x = DX0 + 0.1; x < DX1; x += 1.0) cyl(0.008, 0.008, 0.004, M.metal, x, F, z + 0.072);
  }
  const hidden = new THREE.MeshBasicMaterial({ visible: false });
  const walk = (geo, x, y, z, rz = 0) => {
    const m = new THREE.Mesh(geo, hidden);
    m.position.set(x, y, z); m.rotation.z = rz; m.userData.walkable = true;
    group.add(m); walkables.push(m);
  };
  walk(new THREE.BoxGeometry(DX1 - DX0, 0.02, DZ1 - DZ0), (DX0 + DX1) / 2, F - 0.01, (DZ0 + DZ1) / 2);

  /* ───────────── stairs (left side, descending to -X) ───────────── */
  const SZ0 = 0.6, SZ1 = 1.7, SX = -5.9, RUN = 0.3, RISE = 0.2, N = 11;
  for (let i = 0; i < N; i++) {
    const x = SX + i * RUN, top = (i + 1) * RISE;
    for (const off of [0.075, 0.222])
      box(0.142, 0.05, SZ1 - SZ0 - 0.08, i % 2 ? M.deck : M.deck2, x + off, top - 0.025, (SZ0 + SZ1) / 2);
    for (const z of [SZ0, SZ1 - 0.06]) col(x, 0, z, x + RUN, top + 1.0, z + 0.06);
  }
  for (const z of [SZ0 + 0.02, SZ1 - 0.02]) {
    beam(V(SX - 0.25, -0.01, z), V(DX0, F - 0.13, z), 0.25, 0.07, M.timber);
    const posts = [SX + 0.06, SX + 1.15, SX + 2.25, DX0 - 0.02];
    for (const x of posts) {
      const y = Math.min(F, 0.2 + (x - SX) * RISE / RUN);
      box(0.1, y + 1.05, 0.1, M.timber2, x, (y + 1.05) / 2, z, fixed, 0, 0, 0, 0.015);
      box(0.13, 0.04, 0.13, M.timber, x, y + 1.07, z);
    }
    for (const [h, t] of [[1.0, 0.09], [0.55, 0.07]])
      beam(V(SX - 0.02, 0.12 + h, z), V(DX0, F + h, z), t, 0.07, M.timber2);
    beam(V(SX + 1.15, 0.12, z), V(SX + 2.25, 1.4, z), 0.09, 0.05, M.timber);
  }
  const rampLen = Math.hypot(3.3, F);
  walk(new THREE.BoxGeometry(rampLen, 0.02, SZ1 - SZ0), SX - 0.3 + 1.65, F / 2 - 0.01,
    (SZ0 + SZ1) / 2, Math.atan2(F, 3.3));
  walk(new THREE.BoxGeometry(0.3, 0.02, SZ1 - SZ0), DX0 - 0.15, F - 0.01, (SZ0 + SZ1) / 2);
  col(-4.9, 0, SZ0, -4.8, 0.6, SZ1);              // stops walking under the stairs

  /* ───────────── deck railing ───────────── */
  function railing(a, b) {
    const len = a.distanceTo(b), n = Math.max(1, Math.ceil(len / 1.05));
    for (let i = 0; i <= n; i++) {
      const p = a.clone().lerp(b, i / n);
      box(0.1, 1.04, 0.1, M.timber2, p.x, F + 0.52, p.z, fixed, 0, 0, 0, 0.015);
    }
    const up = (p, y) => V(p.x, F + y, p.z);
    beam(up(a, 1.06), up(b, 1.06), 0.06, 0.13, M.trim);
    beam(up(a, 0.7), up(b, 0.7), 0.09, 0.045, M.timber);
    beam(up(a, 0.34), up(b, 0.34), 0.09, 0.045, M.timber2);
    col(Math.min(a.x, b.x) - 0.05, F, Math.min(a.z, b.z) - 0.05,
        Math.max(a.x, b.x) + 0.05, F + 1.08, Math.max(a.z, b.z) + 0.05);
  }
  const L = DX0 + 0.05, Rr = DX1 - 0.05, B = DZ0 + 0.05, Fr = DZ1 - 0.05;
  railing(V(L, 0, Fr), V(Rr, 0, Fr));
  railing(V(Rr, 0, Fr), V(Rr, 0, B));
  railing(V(Rr, 0, B), V(L, 0, B));
  railing(V(L, 0, B), V(L, 0, SZ0 - 0.02));
  railing(V(L, 0, SZ1), V(L, 0, Fr));

  /* ───────────── cabin walls ───────────── */
  function wall(axis, at, from, to, out, openings) {
    const X = axis === 'x';
    const P = (u, y, n) => X ? V(u, F + y, at + out * n) : V(at + out * n, F + y, u);
    const slab = (len, h, t, mat, u, y, n, tilt = 0, parent = fixed) => {
      const p = P(u, y, n);
      return box(X ? len : t, h, X ? t : len, mat, p.x, p.y, p.z, parent,
        X ? -out * tilt : 0, 0, X ? 0 : out * tilt);
    };
    const cuts = [...new Set([from, to, ...openings.flatMap(o => [o.a, o.b])])].sort((a, b) => a - b);
    for (let i = 0; i < cuts.length - 1; i++) {
      const u0 = cuts[i], u1 = cuts[i + 1], mid = (u0 + u1) / 2, len = u1 - u0;
      const o = openings.find(o => mid > o.a && mid < o.b);
      const spans = o ? [[0, o.y0], [o.y1, WH]] : [[0, WH]];
      for (const [y0, y1] of spans) {
        if (y1 - y0 < 0.01) continue;
        slab(len, y1 - y0, 0.06, M.siding, mid, (y0 + y1) / 2, 0, 0);
        for (let y = y0; y < y1 - 0.005; y += 0.135) {       // lap siding
          const h = Math.min(0.14, y1 - y);
          slab(len, h, 0.022, rand() > 0.5 ? M.siding : M.siding2, mid, y + h / 2, 0.043, 0.09);
        }
        for (let u = u0; u < u1 - 0.005; u += 0.2) {          // interior T&G panelling
          const w = Math.min(0.2, u1 - u);
          slab(w - 0.006, y1 - y0, 0.016, M.interior, u + w / 2, (y0 + y1) / 2, -0.04);
        }
        const a = P(u0, y0, -0.05), b = P(u1, y1, 0.05);
        col(Math.min(a.x, b.x), F + y0, Math.min(a.z, b.z), Math.max(a.x, b.x), F + y1, Math.max(a.z, b.z));
      }
    }
    for (const o of openings) {
      const w = o.b - o.a, h = o.y1 - o.y0, c = (o.a + o.b) / 2, cy = (o.y0 + o.y1) / 2;
      for (const n of [0.068, -0.06]) {                       // casings inside and out
        slab(w + 0.14, 0.07, 0.03, M.trim, c, o.y1 + 0.025, n);
        for (const u of [o.a - 0.03, o.b + 0.03]) slab(0.065, h, 0.03, M.trim, u, cy, n);
      }
      if (o.door) { slab(w, 0.025, 0.16, M.metal, c, 0.012, 0); continue; }
      slab(w + 0.18, 0.05, 0.19, M.trim, c, o.y0 - 0.02, 0.035);      // sill
      slab(w + 0.1, 0.045, 0.03, M.timber, c, o.y0 - 0.07, 0.07);     // apron
      slab(w + 0.18, 0.03, 0.13, M.trim, c, o.y1 + 0.075, 0.07);      // drip cap
      for (const y of [o.y0 + 0.025, o.y1 - 0.025]) slab(w, 0.045, 0.07, M.white, c, y, 0);
      for (const u of [o.a + 0.022, c, o.b - 0.022]) slab(0.035, h, 0.055, M.white, u, cy, 0);
      slab(w - 0.04, h - 0.04, 0.008, M.glass, c, cy, 0);
    }
  }
  const win = (a, b, y0 = 1.05, y1 = 1.98) => ({ a, b, y0, y1 });
  wall('x', 1.15, -1.35, 1.85, 1, [win(-1.2, -0.3), win(-0.18, 0.72), win(0.84, 1.72)]);
  wall('x', -1.55, -1.35, 1.85, -1, [win(-0.9, 0.35, 1.1, 1.9)]);
  wall('z', 1.8, -1.5, 1.1, 1, [win(-1.35, -0.28), win(-0.12, 0.95)]);
  wall('z', -1.3, -1.5, 1.1, -1, [win(-1.35, -0.52), { a: -0.35, b: 0.6, y0: 0, y1: 2.08, door: true }]);
  for (const x of [-1.35, 1.85]) for (const z of [-1.6, 1.2])
    box(0.12, WH, 0.12, M.trim, x, F + WH / 2, z, fixed, 0, 0, 0, 0.015);
  for (const z of [-1.62, 1.22]) box(3.28, 0.14, 0.05, M.timber2, 0.25, F + 0.07, z);
  box(0.05, 0.14, 2.82, M.timber2, 1.87, F + 0.07, -0.2);

  // cabin floor boards
  for (let x = -1.25; x < 1.74; x += 0.15)
    box(0.145, 0.016, 2.6, rand() > 0.5 ? M.timber : M.timber2, x + 0.075, F + 0.006, -0.2);

  /* ───────────── roof ───────────── */
  const RY = F + WH;
  box(3.8, 0.09, 3.4, M.trim, 0.25, RY + 0.045, -0.2);
  box(3.9, 0.17, 3.5, M.siding, 0.25, RY + 0.175, -0.2, fixed, 0, 0, 0, 0.02);
  box(4.02, 0.06, 3.62, M.trim, 0.25, RY + 0.285, -0.2, fixed, 0, 0, 0, 0.018);
  box(3.82, 0.05, 3.42, M.roof, 0.25, RY + 0.33, -0.2);
  for (let x = -1.55; x <= 2.1; x += 0.45) for (const z of [1.36, -1.76])
    box(0.07, 0.09, 0.3, M.timber2, x, RY - 0.045, z);          // rafter tails
  for (const x of [-1.5, 2.0]) for (let z = -1.3; z <= 0.95; z += 0.45)
    box(0.28, 0.09, 0.07, M.timber2, x, RY - 0.045, z);
  cyl(0.09, 0.09, 0.22, M.metal, -0.9, RY + 0.46, -1.1);        // roof vent
  cyl(0.17, 0.13, 0.08, M.metal, -0.9, RY + 0.6, -1.1);
  rod(V(-1.45, RY + 0.33, -1.6), V(-1.45, RY + 1.75, -1.6), 0.008, M.black);   // VHF whip
  box(0.3, 0.14, 0.25, M.metal, 0.3, RY + 0.42, -1.3);          // junction box
  tube([V(0.3, RY + 0.4, -1.45), V(0.3, RY + 0.3, -1.99), V(0.32, F + 1.5, -1.66), V(0.32, F, -1.66),
        V(0.15, 0.1, -1.72)], 0.022, M.metal);                  // conduit

  // sign
  const signMap = canvasTex(1024, 144, (g, w, h) => {
    g.fillStyle = '#e8e0cd'; g.fillRect(0, 0, w, h);
    g.strokeStyle = '#9d2019'; g.lineWidth = 8; g.strokeRect(10, 10, w - 20, h - 20);
    g.fillStyle = '#b3231b'; g.font = 'bold 88px Arial Narrow, Arial';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(signText, w / 2, h / 2 + 4, w - 70);
    const r = rng(3);
    for (let i = 0; i < 2600; i++) {
      g.fillStyle = `rgba(${r() > 0.5 ? '90,70,50' : '235,228,210'},${r() * 0.35})`;
      g.fillRect(r() * w, r() * h, 1 + r() * 4, 1 + r() * 2);
    }
  });
  box(2.14, 0.31, 0.035, M.timber, 0.25, F + 2.19, 1.225);
  decal(2.08, 0.27, signMap, 0.25, F + 2.19, 1.245);

  /* ───────────── life ring + coiled line ───────────── */
  for (let i = 0; i < 8; i++)
    add(new THREE.TorusGeometry(0.27, 0.07, 12, 8, PI / 4), i % 4 === 0 || i % 4 === 1 ? M.red : M.white,
      -0.24, F + 0.6, 1.3, fixed, 0, 0, i * PI / 4 + 0.2);
  tube(Array.from({ length: 16 }, (_, i) => {
    const a = i / 16 * PI * 2, r = i % 4 === 2 ? 0.39 : 0.345;
    return V(-0.24 + Math.cos(a) * r, F + 0.6 + Math.sin(a) * r, 1.32);
  }), 0.009, M.rope, fixed, true);
  box(0.08, 0.12, 0.08, M.metal, -0.24, F + 0.93, 1.25);

  /* ───────────── exterior lamps ───────────── */
  for (const x of [-1.2, 1.7]) {
    box(0.08, 0.08, 0.2, M.black, x, RY - 0.06, 1.43);
    box(0.24, 0.16, 0.12, M.black, x, RY - 0.1, 1.56, fixed, 0.5);
    box(0.2, 0.12, 0.012, M.flood, x, RY - 0.129, 1.615, fixed, 0.5);
  }
  cyl(0.06, 0.08, 0.05, M.black, -1.44, F + 2.29, 0.12);
  add(new THREE.SphereGeometry(0.055, 12, 8), M.lamp, -1.44, F + 2.24, 0.12);

  /* ───────────── flag ───────────── */
  const poleX = 1.55;
  cyl(0.022, 0.03, 2.0, M.chrome, poleX, RY + 1.33, -0.2);
  add(new THREE.SphereGeometry(0.045, 12, 8), M.chrome, poleX, RY + 2.36, -0.2);
  box(0.16, 0.05, 0.16, M.metal, poleX, RY + 0.38, -0.2);
  const flagMap = canvasTex(760, 400, (g, w, h) => {
    for (let i = 0; i < 13; i++) {
      g.fillStyle = i % 2 ? '#f2f0ea' : '#b22234';
      g.fillRect(0, i * h / 13, w, h / 13 + 1);
    }
    const cw = w * 0.4, ch = h * 7 / 13;
    g.fillStyle = '#3c3b6e'; g.fillRect(0, 0, cw, ch);
    g.fillStyle = '#fff'; g.font = '30px serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    for (let r = 0; r < 9; r++) for (let c = 0; c < (r % 2 ? 5 : 6); c++)
      g.fillText('★', cw * ((r % 2 ? 2 : 1) + c * 2) / 12, ch * (r + 1) / 10);
  });
  const flag = add(new THREE.PlaneGeometry(1.05, 0.6, 28, 12),
    new THREE.MeshStandardMaterial({ map: flagMap, side: THREE.DoubleSide, roughness: 0.85 }),
    poleX + 0.55, RY + 1.98, -0.2, dyn);
  const flagRest = flag.geometry.attributes.position.array.slice();

  /* ───────────── beacon ───────────── */
  cyl(0.1, 0.12, 0.07, M.black, -1.2, RY + 0.39, 0.95);
  add(new THREE.SphereGeometry(0.09, 16, 8, 0, PI * 2, 0, PI / 2), M.beacon, -1.2, RY + 0.42, 0.95, dyn);
  const beaconSpin = new THREE.Group(); beaconSpin.position.set(-1.2, RY + 0.47, 0.95); dyn.add(beaconSpin);
  const beaconLight = new THREE.PointLight(0xff2a10, 0, 12, 2);
  beaconLight.position.x = 0.25; beaconSpin.add(beaconLight);

  /* ───────────── doors ───────────── */
  function makeDoor(name, hinge, leaf, openAngle, thick, y0, y1) {
    const pivot = new THREE.Group(); pivot.name = name; pivot.position.copy(hinge); dyn.add(pivot);
    const d = { name, pivot, leaf, openAngle, thick, y0, y1, angle: 0, open: false, box: col(0, 0, 0, 0, 0, 0) };
    d.toggle = () => { d.open = !d.open; };
    pivot.userData = { interactive: 'door', door: d };
    doors.push(d);
    return d;
  }
  function refreshDoorBox(d) {
    const end = d.leaf.clone().applyAxisAngle(V(0, 1, 0), d.angle).add(d.pivot.position);
    d.box.makeEmpty();
    d.box.expandByPoint(V(d.pivot.position.x, d.y0, d.pivot.position.z));
    d.box.expandByPoint(V(end.x, d.y1, end.z));
    d.box.expandByVector(V(d.thick, 0, d.thick));
  }

  // cabin door (swings out onto the walkway)
  const door = makeDoor('cabinDoor', V(-1.39, F, -0.34), V(0, 0, 0.92), -1.72, 0.035, F, F + 2.05);
  const dp = door.pivot;
  for (const z of [0.065, 0.855]) box(0.055, 2.03, 0.13, M.trim, 0, 1.035, z, dp);
  for (const [y, h] of [[0.12, 0.2], [0.98, 0.16], [1.95, 0.17]]) box(0.055, h, 0.66, M.trim, 0, y, 0.46, dp);
  for (let z = 0.19; z < 0.79; z += 0.11) box(0.035, 0.7, 0.105, M.siding2, 0, 0.56, z + 0.035, dp);
  box(0.008, 0.82, 0.66, M.glass, 0, 1.46, 0.46, dp);
  box(0.035, 0.82, 0.025, M.white, 0, 1.46, 0.46, dp);
  for (const s of [-1, 1]) {
    cyl(0.012, 0.012, 0.07, M.chrome, s * 0.055, 1.0, 0.83, dp, 0, 0, PI / 2);
    box(0.022, 0.025, 0.13, M.chrome, s * 0.09, 1.0, 0.78, dp);
    box(0.008, 0.18, 0.06, M.chrome, s * 0.031, 1.0, 0.83, dp);
  }
  for (const y of [0.25, 1.05, 1.8]) cyl(0.016, 0.016, 0.12, M.metal, -0.03, y, 0, dp);
  const staffMap = canvasTex(256, 96, (g) => {
    g.fillStyle = '#b3231b'; g.fillRect(0, 0, 256, 96);
    g.fillStyle = '#fff'; g.font = 'bold 34px Arial'; g.textAlign = 'center';
    g.fillText('LIFEGUARDS', 128, 43); g.fillText('ONLY', 128, 80);
  });
  decal(0.34, 0.13, staffMap, -0.032, 0.82, 0.46, -PI / 2, dp);

  /* ───────────── interior furnishing ───────────── */
  // observation counter under the front windows
  box(2.25, 0.05, 0.48, M.deck, 0.6, F + 0.93, 0.83);
  box(2.25, 0.08, 0.025, M.timber, 0.6, F + 0.88, 0.6);
  for (const x of [-0.5, 0.95, 1.7]) box(0.05, 0.9, 0.44, M.interior, x, F + 0.45, 0.85);
  box(0.7, 0.025, 0.42, M.interior, 1.32, F + 0.4, 0.85);
  for (const y of [0.55, 0.78]) {
    box(0.68, 0.2, 0.02, M.trim, 1.32, F + y, 0.61);
    box(0.16, 0.022, 0.025, M.chrome, 1.32, F + y, 0.59);
  }
  col(-0.52, F, 0.59, 1.74, F + 0.95, 1.1);

  const screen = (draw) => {
    const map = canvasTex(256, 160, draw);
    return { map, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0.8 };
  };
  const screens = [];
  const radar = screen((g) => {
    g.fillStyle = '#04141c'; g.fillRect(0, 0, 256, 160);
    g.strokeStyle = '#2cffb0';
    for (let r = 20; r < 90; r += 20) { g.beginPath(); g.arc(128, 80, r, 0, PI * 2); g.stroke(); }
    g.beginPath(); g.moveTo(128, 80); g.lineTo(196, 36); g.stroke();
    g.fillStyle = '#ffd23c';
    for (const [x, y] of [[90, 50], [150, 110], [171, 66]]) g.fillRect(x, y, 5, 5);
  });
  const weather = screen((g) => {
    g.fillStyle = '#0d2540'; g.fillRect(0, 0, 256, 160);
    g.fillStyle = '#fff'; g.font = 'bold 20px Arial'; g.fillText('SURF REPORT', 16, 30);
    g.font = '16px monospace';
    ['SWELL  3-4 ft', 'WATER  68°F', 'WIND   W 9 kt', 'RIP    MODERATE'].forEach((t, i) => g.fillText(t, 16, 62 + i * 25));
  });
  for (const [x, cfg, ry] of [[0.72, radar, PI + 0.2], [1.32, weather, PI - 0.25]]) {
    const s = new THREE.Group(); s.position.set(x, F + 0.96, 0.94); s.rotation.y = ry; fixed.add(s);
    box(0.18, 0.015, 0.13, M.black, 0, 0.005, 0, s);
    box(0.03, 0.08, 0.02, M.black, 0, 0.05, -0.02, s);
    box(0.4, 0.25, 0.025, M.black, 0, 0.19, 0, s);
    screens.push(decal(0.37, 0.22, null, 0, 0.19, 0.0135, 0, s, cfg).material);
  }
  box(0.34, 0.12, 0.2, M.black, 0.12, F + 1.015, 0.9);          // VHF base station
  box(0.12, 0.045, 0.004, M.led, 0.07, F + 1.035, 0.798);
  for (const x of [0.18, 0.24]) cyl(0.018, 0.018, 0.025, M.chrome, x, F + 1.02, 0.79, fixed, PI / 2);
  tube([V(0.27, F + 1.0, 0.8), V(0.33, F + 0.97, 0.7), V(0.38, F + 0.98, 0.75), V(0.42, F + 0.98, 0.68)], 0.006, M.black);
  box(0.06, 0.04, 0.11, M.black, 0.43, F + 0.975, 0.68);

  // rescue cot along back wall
  for (const x of [-1.15, 0.35]) for (const z of [-1.42, -0.98])
    cyl(0.022, 0.022, 0.42, M.chrome, x, F + 0.21, z);
  for (const z of [-1.42, -0.98]) rod(V(-1.2, F + 0.42, z), V(0.4, F + 0.42, z), 0.025, M.chrome);
  box(1.58, 0.1, 0.48, M.blue, -0.4, F + 0.48, -1.2, fixed, 0, 0, 0, 0.04);
  box(0.34, 0.09, 0.38, M.white, -0.98, F + 0.57, -1.2, fixed, 0, 0, 0, 0.04);
  box(0.6, 0.025, 0.49, M.red, 0.02, F + 0.54, -1.2);
  col(-1.22, F, -1.46, 0.42, F + 0.6, -0.94);

  // lockers with a working door
  box(0.8, 1.82, 0.03, M.blue, 1.3, F + 0.91, -1.47);
  for (const x of [0.91, 1.3, 1.69]) box(0.025, 1.82, 0.4, M.blue, x, F + 0.91, -1.27);
  for (const y of [0.02, 0.6, 1.45, 1.82]) box(0.8, 0.025, 0.4, M.blue, 1.3, F + y, -1.27);
  box(0.36, 1.78, 0.02, M.blue, 1.495, F + 0.91, -1.06);
  for (let i = 0; i < 5; i++) box(0.2, 0.012, 0.006, M.black, 1.495, F + 1.55 + i * 0.035, -1.047);
  box(0.02, 0.12, 0.025, M.chrome, 1.36, F + 1.0, -1.04);
  box(0.26, 0.12, 0.3, M.red, 1.11, F + 0.68, -1.27);
  box(0.28, 0.5, 0.06, M.orange, 1.11, F + 1.15, -1.3, fixed, 0, 0, 0, 0.03);
  const lk = makeDoor('lockerDoor', V(0.925, F, -1.055), V(0.36, 0, 0), -1.65, 0.015, F, F + 1.8);
  box(0.36, 1.78, 0.02, M.blue, 0.18, 0.91, 0, lk.pivot);
  for (let i = 0; i < 5; i++) box(0.2, 0.012, 0.006, M.black, 0.18, 1.55 + i * 0.035, 0.014, lk.pivot);
  box(0.02, 0.12, 0.025, M.chrome, 0.31, 1.0, 0.022, lk.pivot);
  col(0.9, F, -1.5, 1.72, F + 1.83, -1.075);

  // tide chart, clock, spinal board, shelf
  const tide = canvasTex(256, 320, (g) => {
    g.fillStyle = '#f7f7f2'; g.fillRect(0, 0, 256, 320);
    g.fillStyle = '#12365c'; g.font = 'bold 26px Arial'; g.fillText('TIDE CHART', 46, 40);
    g.strokeStyle = '#1a6fb0'; g.lineWidth = 4; g.beginPath();
    for (let x = 16; x < 240; x += 4) g.lineTo(x, 120 - Math.sin(x / 34) * 42);
    g.stroke();
    g.fillStyle = '#222'; g.font = '19px monospace';
    ['HIGH 04:12  5.1ft', 'LOW  10:47  0.3ft', 'HIGH 17:05  4.6ft', 'LOW  22:58  1.9ft']
      .forEach((t, i) => g.fillText(t, 20, 200 + i * 30));
  });
  box(0.46, 0.58, 0.02, M.chrome, 0.65, F + 1.45, -1.492);
  decal(0.43, 0.55, tide, 0.65, F + 1.45, -1.48);
  const clock = canvasTex(128, 128, (g) => {
    g.fillStyle = '#fff'; g.beginPath(); g.arc(64, 64, 62, 0, PI * 2); g.fill();
    g.strokeStyle = '#111'; g.lineWidth = 6; g.stroke();
    g.beginPath(); g.moveTo(64, 20); g.lineTo(64, 64); g.lineTo(96, 80); g.stroke();
  });
  add(new THREE.CircleGeometry(0.11, 32), new THREE.MeshStandardMaterial({ map: clock }),
    -1.235, F + 2.23, 0.12, fixed, 0, PI / 2);
  box(0.035, 1.7, 0.4, M.yellow, 1.71, F + 1.0, -1.02, fixed, 0, 0, 0, 0.015);
  for (const y of [0.45, 1.0, 1.55]) box(0.04, 0.05, 0.42, M.black, 1.708, F + y, -1.02);
  box(1.3, 0.03, 0.22, M.deck, -0.3, F + 2.02, -1.39);
  for (const x of [-0.85, 0.25]) box(0.03, 0.12, 0.18, M.metal, x, F + 1.95, -1.41);

  // ceiling and light panel
  box(3.0, 0.025, 2.6, M.interior, 0.25, F + WH - 0.015, -0.2);
  box(0.95, 0.035, 0.45, M.white, 0.25, F + WH - 0.045, -0.2);
  box(0.86, 0.012, 0.37, M.lamp, 0.25, F + WH - 0.067, -0.2);

  /* ───────────── vehicle ───────────── */
  if (vehicle) buildVehicle(4.85, 1.35, -0.38);

  function buildVehicle(px, pz, ry) {
    const v = new THREE.Group(); v.position.set(px, 0, pz); v.rotation.y = ry; fixed.add(v);
    const profile = (pts, width, mat, arches) => {
      const s = new THREE.Shape(); s.moveTo(...pts[0]); pts.slice(1).forEach(p => s.lineTo(...p));
      if (arches) {
        s.lineTo(1.75, 0.55); s.absarc(1.22, 0.55, 0.53, 0, PI, false);
        s.lineTo(-0.69, 0.55); s.absarc(-1.22, 0.55, 0.53, 0, PI, false);
      }
      const g = new THREE.ExtrudeGeometry(s, { depth: width - 0.08, bevelEnabled: true,
        bevelSize: 0.035, bevelThickness: 0.04, bevelSegments: 3, curveSegments: 20 });
      g.translate(0, 0, -(width - 0.08) / 2); g.rotateY(-PI / 2);
      add(g, mat, 0, 0, 0, v);
    };
    profile([[-1.78, 0.55], [-1.78, 1.27], [0.55, 1.27], [0.66, 1.22], [1.72, 1.13], [1.82, 0.98], [1.82, 0.55]],
      1.62, M.white, true);
    for (const x of [-0.82, 0.82]) {
      box(0.015, 0.11, 1.35, M.red, x, 1.08, -0.15, v);
      for (const z of [-1.22, 1.22]) {
        add(new THREE.TorusGeometry(0.54, 0.065, 6, 20, PI), M.black, x * 1.04, 0.54, z, v, 0, PI / 2);
        wheel(x * 1.04, 0.44, z);
      }
      box(0.2, 0.07, 1.35, M.black, x * 1.08, 0.5, 0, v);
      // pillars, roll cage, mirrors
      rod(V(x * 0.92, 1.25, 0.6), V(x * 0.85, 1.98, 0.38), 0.045, M.black, v);
      rod(V(x * 0.92, 1.25, -0.5), V(x * 0.85, 1.98, -0.5), 0.045, M.black, v);
      rod(V(x * 0.92, 1.25, -1.72), V(x * 0.85, 1.98, -1.65), 0.07, M.white, v);
      rod(V(x * 0.98, 1.3, 0.58), V(x * 1.2, 1.42, 0.55), 0.018, M.black, v);
      box(0.08, 0.2, 0.14, M.black, x * 1.22, 1.45, 0.54, v);
      box(0.02, 0.03, 0.14, M.chrome, x * 1.01, 1.05, -0.15, v);
    }
    box(1.55, 0.07, 0.08, M.black, 0, 1.97, 0.39, v);
    box(1.47, 0.68, 0.012, M.glass, 0, 1.62, 0.49, v, -0.29);
    box(1.62, 0.1, 2.12, M.white, 0, 2.04, -0.65, v, 0, 0, 0, 0.04);
    box(1.45, 0.55, 0.012, M.glass, 0, 1.63, -1.69, v);
    // seats, dash, wheel
    for (const x of [-0.37, 0.37]) {
      box(0.48, 0.15, 0.46, M.rubber, x, 1.27, -0.3, v, 0, 0, 0, 0.05);
      box(0.46, 0.58, 0.13, M.rubber, x, 1.58, -0.55, v, -0.12, 0, 0, 0.05);
    }
    box(1.45, 0.14, 0.2, M.black, 0, 1.34, 0.45, v);
    add(new THREE.TorusGeometry(0.17, 0.02, 8, 24), M.black, -0.37, 1.45, 0.25, v, -0.35);
    // grille, lamps, bumpers
    box(0.86, 0.44, 0.05, M.white, 0, 0.87, 1.87, v);
    for (let i = -3; i <= 3; i++) box(0.055, 0.3, 0.02, M.black, i * 0.1, 0.87, 1.9, v);
    for (const x of [-0.6, 0.6]) {
      cyl(0.13, 0.13, 0.07, M.chrome, x, 0.93, 1.87, v, PI / 2, 0, 0, 24);
      add(new THREE.SphereGeometry(0.1, 16, 8), M.flood, x, 0.93, 1.89, v).scale.z = 0.35;
      box(0.12, 0.07, 0.04, M.orange, x, 0.72, 1.87, v);
      box(0.1, 0.2, 0.04, M.red, x * 1.22, 0.95, -1.82, v);
    }
    box(1.78, 0.2, 0.22, M.black, 0, 0.55, 1.98, v, 0, 0, 0, 0.05);
    box(1.72, 0.18, 0.18, M.black, 0, 0.56, -1.86, v, 0, 0, 0, 0.04);
    tube([V(-0.45, 0.6, 2.05), V(-0.4, 0.98, 2.12), V(0.4, 0.98, 2.12), V(0.45, 0.6, 2.05)], 0.035, M.black, v);
    wheel(0, 1.05, -1.96, true);
    // light bar, rack, rescue board
    for (let i = 0; i < 6; i++)
      box(0.19, 0.09, 0.2, i < 2 || i > 3 ? M.beacon : M.white, -0.5 + i * 0.2, 2.17, 0.15, v, 0, 0, 0, 0.03);
    for (const x of [-0.62, 0.62]) rod(V(x, 2.14, -1.55), V(x, 2.14, -0.15), 0.025, M.black, v);
    for (const z of [-1.4, -0.35]) rod(V(-0.66, 2.16, z), V(0.66, 2.16, z), 0.022, M.black, v);
    add(new THREE.SphereGeometry(1, 24, 12), M.red, 0.2, 2.24, -0.65, v).scale.set(0.28, 0.06, 1.35);
    const decalMap = canvasTex(512, 128, (g) => {
      g.fillStyle = '#e9e8e3'; g.fillRect(0, 0, 512, 128);
      g.fillStyle = '#b5231c'; g.fillRect(0, 100, 512, 28);
      g.font = 'bold 72px Arial'; g.textAlign = 'center'; g.fillText('LIFEGUARD', 256, 80);
    });
    for (const s of [-1, 1]) decal(0.85, 0.22, decalMap, s * 0.825, 0.88, -0.1, s * PI / 2, v);

    function wheel(x, y, z, spare = false) {
      const w = new THREE.Group(); w.position.set(x, y, z); if (spare) w.rotation.y = PI / 2; v.add(w);
      const prof = [[0.25, -0.13], [0.38, -0.14], [0.43, -0.09], [0.43, 0.09], [0.38, 0.14], [0.25, 0.13]]
        .map(p => new THREE.Vector2(...p));
      add(new THREE.LatheGeometry(prof, 32), M.rubber, 0, 0, 0, w, 0, 0, PI / 2);
      for (let i = 0; i < 26; i++) {
        const a = i / 26 * PI * 2;
        box(0.22, 0.03, 0.055, M.rubber, 0, Math.cos(a) * 0.438, Math.sin(a) * 0.438, w, a, i % 2 ? 0.25 : -0.25);
      }
      cyl(0.26, 0.26, 0.2, M.black, 0, 0, 0, w, 0, 0, PI / 2, 24);
      for (const s of [-1, 1]) {
        add(new THREE.TorusGeometry(0.24, 0.025, 8, 24), M.chrome, s * 0.11, 0, 0, w, 0, PI / 2);
        for (let i = 0; i < 6; i++)
          box(0.025, 0.2, 0.055, M.chrome, s * 0.11,
            Math.cos(i * PI / 3) * 0.12, Math.sin(i * PI / 3) * 0.12, w, i * PI / 3);
        cyl(0.07, 0.07, 0.05, M.chrome, s * 0.125, 0, 0, w, 0, 0, PI / 2);
      }
    }
    // collision footprint (two overlapping halves follow the yaw closely)
    for (const off of [-0.95, 0.95]) {
      const c = V(0, 0, off).applyAxisAngle(V(0, 1, 0), ry).add(v.position);
      col(c.x - 0.95, 0, c.z - 1.0, c.x + 0.95, 2.1, c.z + 1.0);
    }
  }

  /* ───────────── sand, footprint ruts, dune grass ───────────── */
  if (site) {
    const dome = new THREE.SphereGeometry(1, 16, 8, 0, PI * 2, 0, PI / 2);
    for (const x of PX) for (const z of PZ)
      add(dome.clone(), M.sand, x, -0.01, z).scale.set(0.38 + rand() * 0.2, 0.08, 0.38 + rand() * 0.2);
    for (let i = 0; i < 70; i++) {
      const x = -7 + rand() * 14, z = 3 + rand() * 3;
      add(dome.clone(), M.sand, x, -0.008, z).scale.set(0.09, 0.025, 0.17);
    }
    const blade = new THREE.ConeGeometry(0.012, 1, 3); blade.translate(0, 0.5, 0);
    for (const [cx, cz] of [[-6.6, -1.2], [6.9, -0.9], [-4.4, -2.6], [3.2, -3.1], [6.6, 4.2]])
      for (let i = 0; i < 55; i++)
        add(blade.clone(), M.grass, cx + (rand() - 0.5) * 0.9, 0, cz + (rand() - 0.5) * 0.9, fixed,
          (rand() - 0.5) * 0.9, 0, (rand() - 0.5) * 0.9).scale.y = 0.2 + rand() * 0.45;
  }

  /* ───────────── pickable props (one Mesh each) ───────────── */
  const part = (geo, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, s) => {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    if (s) g.scale(...s);
    g.applyMatrix4(new THREE.Matrix4().compose(V(x, y, z),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), V(1, 1, 1)));
    g.clearGroups();
    return { g, mat };
  };
  const C = (a, b, h, s = 16) => new THREE.CylinderGeometry(a, b, h, s);
  const Bx = (w, h, d, r = 0.01) => boxGeo(w, h, d, r);
  function prop(name, parts, x, y, z, rx = 0, ry = 0, rz = 0) {
    const g = mergeGeometries(parts.map(p => p.g), true);
    g.computeBoundingBox();
    const c = g.boundingBox.getCenter(V(0, 0, 0)), size = g.boundingBox.getSize(V(0, 0, 0));
    g.translate(-c.x, -c.y, -c.z);
    const m = new THREE.Mesh(g, parts.map(p => p.mat));
    m.name = name; m.castShadow = m.receiveShadow = true;
    m.rotation.set(rx, ry, rz);
    m.position.copy(c.applyEuler(m.rotation)).add(V(x, y, z));
    m.userData = { pickable: true, size, halfHeight: size.y / 2 };
    dyn.add(m); pickables.push(m);
    return m;
  }

  // yellow rescue board leaning on the front of the deck
  const bs = new THREE.Shape();
  bs.moveTo(-0.14, 0);
  bs.bezierCurveTo(-0.27, 0.5, -0.29, 1.7, 0, 2.55);
  bs.bezierCurveTo(0.29, 1.7, 0.27, 0.5, 0.14, 0);
  bs.closePath();
  const bg = new THREE.ExtrudeGeometry(bs, { depth: 0.06, bevelEnabled: true,
    bevelSize: 0.025, bevelThickness: 0.025, bevelSegments: 3, curveSegments: 32 });
  const boardParts = [part(bg, M.yellow),
    part(Bx(0.02, 1.9, 0.006), M.red, 0, 1.1, 0.088)];
  for (const sx of [-1, 1]) for (const y of [0.65, 1.15, 1.65])
    boardParts.push(part(new THREE.TorusGeometry(0.07, 0.014, 8, 16, PI), M.black, sx * 0.17, y, 0.083, 0, 0, -sx * PI / 2));
  prop('rescueBoard', boardParts, -1.15, 0.02, 2.75, -0.2, 0, 0);

  const can = (name, x, y, z, ry = 0) => prop(name, [
    part(new THREE.CapsuleGeometry(0.09, 0.5, 6, 16), M.red, 0, 0.34, 0, 0, 0, 0, [1.1, 1, 0.8]),
    ...[-1, 1].map(s => part(new THREE.TorusGeometry(0.11, 0.016, 8, 16, PI), M.red, s * 0.09, 0.34, 0, 0, 0, -s * PI / 2)),
    part(new THREE.TorusGeometry(0.06, 0.008, 6, 20), M.rope, 0, 0.73, 0)
  ], x, y, z, 0, ry);
  can('rescueCanFront', 1.25, F + 0.3, 2.17);
  can('rescueCanSide', 2.66, F + 0.3, 0.2, PI / 2);
  can('rescueCanRear', -1.8, F + 0.3, -2.02);

  const cone = (n, x, z) => prop(n, [
    part(Bx(0.36, 0.035, 0.36), M.black, 0, 0.018),
    part(C(0.03, 0.14, 0.58, 24), M.orange, 0, 0.32),
    part(C(0.064, 0.089, 0.11, 24), M.white, 0, 0.37)
  ], x, 0, z);
  cone('cone1', 2.9, 3.25); cone('cone2', -6.45, 2.1);

  prop('trashBarrel', [
    part(C(0.27, 0.24, 0.8, 24), M.blue, 0, 0.4),
    ...[0.15, 0.65, 0.8].map(y => part(new THREE.TorusGeometry(0.265, 0.016, 6, 32), M.black, 0, y, 0, PI / 2))
  ], -3.3, 0, -0.9);
  prop('cooler', [
    part(Bx(0.55, 0.3, 0.34, 0.04), M.red, 0, 0.15),
    part(Bx(0.57, 0.08, 0.36, 0.03), M.white, 0, 0.34),
    part(Bx(0.2, 0.03, 0.03), M.black, 0, 0.4)
  ], 1.3, 0, -0.5, 0, 0.3);
  prop('shovel', [
    part(C(0.018, 0.018, 1.1), M.timber, 0, 0.8),
    part(Bx(0.22, 0.3, 0.025), M.metal, 0, 0.15),
    part(Bx(0.13, 0.035, 0.035), M.black, 0, 1.36)
  ], 0.55, 0, 2.12, -0.14);
  prop('ropeCoil', [0, 1, 2, 3].map(i =>
    part(new THREE.TorusGeometry(0.2 - (i % 2) * 0.015, 0.022, 8, 32), M.rope, 0, 0.025 + i * 0.035, 0, PI / 2)),
    1.9, F, 1.62);

  // interior chair
  prop('chair', [
    part(Bx(0.42, 0.07, 0.4, 0.03), M.blue, 0, 0.62),
    part(Bx(0.4, 0.3, 0.05, 0.02), M.blue, 0, 0.98, -0.19),
    ...[-0.16, 0.16].map(x => part(C(0.015, 0.015, 0.34), M.chrome, x, 0.8, -0.19)),
    ...[-1, 1].flatMap(x => [-1, 1].map(z => part(C(0.018, 0.022, 0.62), M.chrome, x * 0.17, 0.3, z * 0.15, -z * 0.07, 0, x * 0.07))),
    part(new THREE.TorusGeometry(0.19, 0.012, 6, 24), M.chrome, 0, 0.22, 0, PI / 2)
  ], 0.75, F + 0.02, 0.28);
  prop('binoculars', [
    ...[-0.045, 0.045].flatMap(x => [
      part(C(0.028, 0.04, 0.15), M.black, x, 0.045, 0, PI / 2),
      part(C(0.03, 0.03, 0.01), M.chrome, x, 0.045, 0.078, PI / 2)]),
    part(Bx(0.05, 0.025, 0.05), M.black, 0, 0.055)
  ], -0.28, F + 0.955, 0.8, 0, 0.3);
  prop('megaphone', [
    part(C(0.11, 0.035, 0.28), M.white, 0, 0.12, 0, PI / 2),
    part(new THREE.TorusGeometry(0.11, 0.012, 8, 24), M.red, 0, 0.12, 0.14),
    part(Bx(0.035, 0.11, 0.035), M.black, 0, 0.055, -0.05)
  ], 1.58, F + 0.955, 0.77, 0, PI - 0.5);
  prop('logbook', [
    part(Bx(0.24, 0.035, 0.32), M.blue, 0, 0.018),
    part(Bx(0.22, 0.025, 0.3), M.white, 0.012, 0.019),
    part(C(0.006, 0.006, 0.16), M.black, 0.06, 0.045, 0, PI / 2)
  ], 0.45, F + 0.955, 0.72, 0, -0.2);
  prop('mug', [
    part(C(0.045, 0.04, 0.1), M.white, 0, 0.05),
    part(new THREE.TorusGeometry(0.028, 0.009, 6, 16), M.white, 0.055, 0.052)
  ], 1.02, F + 0.955, 0.7);
  prop('firstAidKit', [
    part(Bx(0.34, 0.22, 0.14, 0.025), M.red, 0, 0.11),
    part(Bx(0.11, 0.035, 0.005), M.white, 0, 0.11, 0.073),
    part(Bx(0.035, 0.11, 0.005), M.white, 0, 0.11, 0.074),
    part(Bx(0.12, 0.025, 0.03), M.black, 0, 0.235)
  ], -0.55, F + 2.035, -1.38);
  prop('flare_box', [part(Bx(0.26, 0.14, 0.16), M.orange, 0, 0.07)], 0.02, F + 2.035, -1.39);
  prop('extinguisher', [
    part(new THREE.CapsuleGeometry(0.075, 0.3, 6, 16), M.red, 0, 0.225),
    part(C(0.025, 0.025, 0.07), M.chrome, 0, 0.48),
    part(Bx(0.11, 0.022, 0.03), M.black, 0.035, 0.53),
    part(C(0.012, 0.012, 0.22), M.black, 0.085, 0.38)
  ], -1.11, F + 0.02, -0.55);
  prop('swimFins', [-0.11, 0.11].flatMap(x => [
    part(Bx(0.17, 0.02, 0.42), M.black, x, 0.012, 0.08),
    part(Bx(0.11, 0.07, 0.18, 0.03), M.yellow, x, 0.05, -0.14)
  ]), 0.0, F + 0.02, -0.72, 0, 0.4);

  /* ───────────── lights ───────────── */
  const lights = { interior: new THREE.Group(), exterior: new THREE.Group(), beacon: beaconSpin };
  group.add(lights.interior, lights.exterior);
  const ceiling = new THREE.PointLight(0xffe4bd, 2, 7, 2);
  ceiling.position.set(0.25, F + 1.95, -0.2); lights.interior.add(ceiling);
  const porch = new THREE.PointLight(0xffc780, 0, 7, 2);
  porch.position.set(-1.6, F + 2.1, 0.12); lights.exterior.add(porch);
  const floods = [-1.2, 1.7].map(x => {
    const s = new THREE.SpotLight(0xfff0d0, 0, 22, 0.75, 0.55, 2);
    s.position.set(x, RY - 0.14, 1.68); s.target.position.set(x * 1.8, 0, 6);
    lights.exterior.add(s, s.target); return s;
  });

  /* ───────────── merge static geometry by material ───────────── */
  fixed.updateMatrixWorld(true);
  const buckets = new Map();
  fixed.traverse(o => {
    if (!o.isMesh) return;
    const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    g.applyMatrix4(o.matrixWorld); g.clearGroups();
    if (!buckets.has(o.material)) buckets.set(o.material, []);
    buckets.get(o.material).push(g);
  });
  for (const [mat, list] of buckets) {
    add(mergeGeometries(list, false), mat, 0, 0, 0, group);
    list.forEach(g => g.dispose());
  }

  /* ───────────── placement and runtime API ───────────── */
  group.position.copy(position); group.rotation.y = rotationY;
  scene.add(group);
  group.updateMatrixWorld(true);
  if (propsToScene) pickables.forEach(p => scene.attach(p));

  const colliders = local.map(() => new THREE.Box3());
  const updateColliders = () => {
    group.updateMatrixWorld(true);
    local.forEach((b, i) => b.isEmpty() ? colliders[i].makeEmpty() : colliders[i].copy(b).applyMatrix4(group.matrixWorld));
  };
  doors.forEach(refreshDoorBox);
  updateColliders();

  const ray = new THREE.Raycaster();
  function getTarget(camera, reach = 2.6) {
    ray.setFromCamera(new THREE.Vector2(0, 0), camera);
    ray.far = reach;
    const hit = ray.intersectObject(group, true).find(h => h.object.material.visible !== false);
    for (let o = hit?.object; o; o = o.parent) if (o.userData.door) return o.userData.door;
    return null;
  }
  function interact(camera) {
    const d = getTarget(camera);
    d?.toggle();
    return !!d;
  }

  // Circle-vs-box push-out in building space, exact at any rotationY
  const tmp = V(0, 0, 0);
  function resolveCollision(feet, radius = 0.28, height = 1.75) {
    tmp.copy(feet); group.worldToLocal(tmp);
    for (let pass = 0; pass < 2; pass++) for (const b of local) {
      if (b.isEmpty() || tmp.y + 0.05 >= b.max.y || tmp.y + height <= b.min.y) continue;
      const cx = THREE.MathUtils.clamp(tmp.x, b.min.x, b.max.x);
      const cz = THREE.MathUtils.clamp(tmp.z, b.min.z, b.max.z);
      const dx = tmp.x - cx, dz = tmp.z - cz, d = Math.hypot(dx, dz);
      if (d >= radius) continue;
      if (d > 1e-5) { tmp.x = cx + dx / d * radius; tmp.z = cz + dz / d * radius; }
      else {
        const e = [tmp.x - b.min.x, b.max.x - tmp.x, tmp.z - b.min.z, b.max.z - tmp.z];
        const k = e.indexOf(Math.min(...e));
        if (k === 0) tmp.x = b.min.x - radius; else if (k === 1) tmp.x = b.max.x + radius;
        else if (k === 2) tmp.z = b.min.z - radius; else tmp.z = b.max.z + radius;
      }
    }
    feet.copy(group.localToWorld(tmp));
    return feet;
  }

  let night = 0, time = 0;
  const enabled = { interior: true, exterior: true, beacon: true };
  function setTimeOfDay(hours) {
    const day = THREE.MathUtils.clamp(Math.sin((hours - 6) / 12 * PI) * 2.5, 0, 1);
    night = 1 - day;
    ceiling.intensity = 1.5 + night * 7;
    porch.intensity = night * 8;
    floods.forEach(f => f.intensity = night * 60);
    M.lamp.emissiveIntensity = 0.3 + night * 2;
    M.flood.emissiveIntensity = 0.05 + night * 3;
    screens.forEach(s => s.emissiveIntensity = 0.45 + night * 0.5);
  }
  function setLights(name, on) { enabled[name] = on; lights[name].visible = on; }

  function update(dt) {
    time += dt;
    for (const d of doors) {
      const goal = d.open ? d.openAngle : 0;
      if (d.angle === goal) continue;
      d.angle += (goal - d.angle) * (1 - Math.exp(-dt * 7));
      const done = Math.abs(goal - d.angle) < 0.004;
      if (done) d.angle = goal;
      d.pivot.rotation.y = d.angle;
      if (done) refreshDoorBox(d); else d.box.makeEmpty();
      updateColliders();
    }
    const p = flag.geometry.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = flagRest[i * 3], k = (x + 0.525) / 1.05;
      p.setZ(i, Math.sin(x * 7 - time * 6) * 0.1 * k + Math.sin(x * 13 - time * 9) * 0.025 * k);
      p.setY(i, flagRest[i * 3 + 1] - k * k * 0.09);
    }
    p.needsUpdate = true; flag.geometry.computeVertexNormals();
    beaconSpin.rotation.y += dt * 5;
    beaconLight.intensity = enabled.beacon ? night * 14 : 0;
    M.beacon.emissiveIntensity = enabled.beacon ? 0.3 + night * (1.5 + Math.sin(time * 10)) : 0.1;
  }
  setTimeOfDay(13);

  return { group, colliders, walkables, pickables, doors, lights, materials: M,
    update, updateColliders, resolveCollision, getTarget, interact, setTimeOfDay, setLights };
}