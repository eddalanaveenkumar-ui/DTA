// suburbanHouse.js — Classic Suburban house (Three.js r160+, ES module)
// Units: metres. Anchor: (0,0,0) on the ground. +Z = street side, +X = right when facing the house.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/* ───────────────────────── 1. PROCEDURAL PBR TEXTURES ───────────────────────── */
const hash = (x, y, s = 0) => {
  let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(s | 0, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
// Tileable value noise (fx, fy = integer cells across the texture)
function noise(u, v, fx, fy, s = 0) {
  const x = u * fx, y = v * fy, ix = Math.floor(x), iy = Math.floor(y);
  let tx = x - ix, ty = y - iy;
  tx = tx * tx * (3 - 2 * tx); ty = ty * ty * (3 - 2 * ty);
  const x0 = ((ix % fx) + fx) % fx, x1 = (x0 + 1) % fx, y0 = ((iy % fy) + fy) % fy, y1 = (y0 + 1) % fy;
  const a = hash(x0, y0, s), b = hash(x1, y0, s), c = hash(x0, y1, s), d = hash(x1, y1, s);
  return a + (b - a) * tx + (c - a) * ty + (a - b - c + d) * tx * ty;
}
const fbm = (u, v, f, s) => noise(u, v, f, f, s) * 0.55 + noise(u, v, f * 2, f * 2, s + 1) * 0.3 + noise(u, v, f * 4, f * 4, s + 2) * 0.15;

/**
 * fn(u, v, o) fills o = { r,g,b (0-255), h (height), ro (roughness), m (metalness) }.
 * Produces albedo, a Sobel-style normal map, and a packed roughness(G)/metalness(B) map.
 */
function makePBR(size, meters, bump, fn) {
  const canvas = () => Object.assign(document.createElement('canvas'), { width: size, height: size });
  const cA = canvas(), cN = canvas(), cR = canvas();
  const ctx = [cA, cN, cR].map(c => c.getContext('2d'));
  const [A, N, R] = ctx.map(c => c.createImageData(size, size));
  const H = new Float32Array(size * size), o = {};
  for (let py = 0; py < size; py++) for (let px = 0; px < size; px++) {
    o.h = 0; o.ro = 0.8; o.m = 0;
    fn((px + 0.5) / size, 1 - (py + 0.5) / size, o);
    const i = py * size + px, k = i * 4;
    H[i] = o.h;
    A.data[k] = o.r; A.data[k + 1] = o.g; A.data[k + 2] = o.b; A.data[k + 3] = 255;
    R.data[k] = 255; R.data[k + 1] = o.ro * 255; R.data[k + 2] = o.m * 255; R.data[k + 3] = 255;
  }
  const at = (x, y) => H[((y + size) % size) * size + ((x + size) % size)];
  for (let py = 0; py < size; py++) for (let px = 0; px < size; px++) {
    const nx = -(at(px + 1, py) - at(px - 1, py)) * bump, ny = -(at(px, py - 1) - at(px, py + 1)) * bump;
    const l = Math.hypot(nx, ny, 1), k = (py * size + px) * 4;
    N.data[k] = (nx / l * 0.5 + 0.5) * 255; N.data[k + 1] = (ny / l * 0.5 + 0.5) * 255;
    N.data[k + 2] = (1 / l * 0.5 + 0.5) * 255; N.data[k + 3] = 255;
  }
  [A, N, R].forEach((d, i) => ctx[i].putImageData(d, 0, 0));
  const tex = (c, srgb) => {
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(1 / meters, 1 / meters);       // geometry UVs are in metres
    t.anisotropy = 8;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  const orm = tex(cR);
  return { map: tex(cA, true), normalMap: tex(cN), roughnessMap: orm, metalnessMap: orm };
}
const pbrMat = (maps, extra = {}) => new THREE.MeshStandardMaterial({ ...maps, roughness: 1, metalness: 1, ...extra });
const std = (color, roughness = 0.6, metalness = 0, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });
const rgb = (o, c, k = 1) => { o.r = c[0] * k; o.g = c[1] * k; o.b = c[2] * k; };

const paint = (color, meters = 1, rough = 0.6, grain = 0.06, seed = 5) => makePBR(256, meters, 1.2, (u, v, o) => {
  const n = fbm(u, v, 24, seed);
  rgb(o, color, 1 - grain / 2 + n * grain); o.h = n; o.ro = rough + (n - 0.5) * 0.12;
});

function createMaterials() {
  const siding = makePBR(1024, 1.2, 9, (u, v, o) => {          // 8 vinyl laps per 1.2 m
    const p = (v * 8) % 1, grain = noise(u, v, 40, 512, 2), dirt = fbm(u, v, 5, 9);
    let k = 0.955 + grain * 0.05 + (dirt - 0.5) * 0.07;
    if (p > 0.9) k *= 0.72;                                    // shadow under the next lap
    else if (p < 0.05) k *= 1.06;                              // lit drip edge
    rgb(o, [222, 209, 176], k);
    o.h = (p < 0.04 ? p * 25 : 1 - p * 0.75) + grain * 0.05; o.ro = 0.62 + dirt * 0.1;
  });
  const shingle = makePBR(1024, 1.4, 7, (u, v, o) => {
    const rows = 10, row = Math.floor(v * rows), p = (v * rows) % 1;
    const x = u * 6 + hash(row, 3) + (noise(u, row / rows, 18, 10, 4) - 0.5) * 0.25;
    const tab = Math.floor(x), seam = (x - tab) < 0.035;
    const tone = 0.82 + hash(((tab % 6) + 6) % 6, row, 7) * 0.34, grit = noise(u, v, 380, 380, 8);
    let k = tone * (0.78 + grit * 0.44);
    if (p > 0.86) k *= 0.62;
    if (seam) k *= 0.6;
    rgb(o, [78, 80, 85], k);
    o.h = (1 - p) * 0.8 + grit * 0.25 - (seam ? 0.3 : 0); o.ro = 0.92;
  });
  const wood = (base, meters, planks, gloss) => makePBR(1024, meters, 2.5, (u, v, o) => {
    const i = Math.floor(u * planks), p = (u * planks) % 1;
    const off = hash(i, 1), joint = ((v + off) * 2) % 1 < 0.004, seam = p < 0.015;
    const g = noise(u, v + off, planks * 14, 6, i) * 0.6 + noise(u, v, 300, 12, 3) * 0.4;
    let k = 0.72 + g * 0.5 + (hash(i, Math.floor((v + off) * 2), 2) - 0.5) * 0.22;
    if (seam || joint) k *= 0.55;
    rgb(o, base, k); o.h = seam || joint ? 0 : 0.6 + g * 0.2; o.ro = gloss + g * 0.15;
  });
  const concrete = makePBR(512, 2, 2, (u, v, o) => {
    const n = fbm(u, v, 8, 20), s = noise(u, v, 220, 220, 21), joint = u < 0.006 || v < 0.006;
    rgb(o, [187, 183, 174], (0.87 + n * 0.2 + (s - 0.5) * 0.14) * (joint ? 0.68 : 1));
    o.h = s * 0.4 + n * 0.3 - (joint ? 1 : 0); o.ro = 0.9;
  });
  const asphalt = makePBR(512, 2.5, 4, (u, v, o) => {
    const s = noise(u, v, 200, 200, 30), n = fbm(u, v, 6, 31);
    rgb(o, [72, 73, 76], 0.65 + s * 0.6 + (n - 0.5) * 0.2); o.h = s; o.ro = 0.95;
  });
  const grass = makePBR(512, 3, 3, (u, v, o) => {
    const n = fbm(u, v, 7, 40), s = noise(u, v, 250, 140, 41);
    rgb(o, [88 + n * 22, 112 + n * 16, 50], 0.7 + s * 0.6); o.h = s; o.ro = 0.95;
  });
  const tile = makePBR(512, 1.2, 4, (u, v, o) => {
    const g = (u * 3) % 1 < 0.02 || (v * 3) % 1 < 0.02, n = fbm(u, v, 9, 50);
    rgb(o, g ? [145, 140, 132] : [198, 191, 178], 0.9 + n * 0.18); o.h = g ? 0 : 1; o.ro = g ? 0.9 : 0.35;
  });
  const fabric = (color, seed) => makePBR(256, 0.5, 2, (u, v, o) => {
    const w = ((Math.floor(u * 128) + Math.floor(v * 128)) % 2), n = noise(u, v, 64, 64, seed);
    rgb(o, color, 0.88 + w * 0.08 + n * 0.12); o.h = w * 0.5 + n * 0.5; o.ro = 0.95;
  });
  const metal = makePBR(512, 1, 0.8, (u, v, o) => {
    const b = noise(u, v, 4, 256, 60), s = fbm(u, v, 10, 61);
    rgb(o, [178, 182, 186], 0.88 + b * 0.18); o.h = b; o.ro = 0.28 + s * 0.2; o.m = 0.9;
  });

  return {
    siding: pbrMat(siding), shingle: pbrMat(shingle),
    trim: pbrMat(paint([240, 239, 233], 1, 0.45, 0.04)),
    shutter: pbrMat(paint([88, 104, 114], 0.8, 0.5, 0.08)),
    garage: pbrMat(paint([236, 236, 232], 1.5, 0.4, 0.04, 11)),
    drywall: pbrMat(paint([229, 224, 213], 1, 0.85, 0.05, 13)),
    ceiling: pbrMat(paint([242, 241, 236], 1, 0.9, 0.04, 14)),
    doorWood: pbrMat(wood([112, 61, 38], 0.9, 6, 0.32)),
    floorWood: pbrMat(wood([158, 112, 70], 1.6, 10, 0.35)),
    furnWood: pbrMat(wood([126, 86, 55], 1.1, 5, 0.45)),
    fence: pbrMat(wood([142, 106, 76], 1.2, 8, 0.8)),
    concrete: pbrMat(concrete), asphalt: pbrMat(asphalt), grass: pbrMat(grass), tile: pbrMat(tile),
    mulch: pbrMat(paint([112, 68, 48], 0.4, 0.95, 0.8, 17)),
    sofa: pbrMat(fabric([108, 120, 128], 1)), linen: pbrMat(fabric([232, 229, 220], 2)),
    rug: pbrMat(fabric([150, 92, 78], 3)), navy: pbrMat(fabric([62, 76, 104], 4)),
    steel: pbrMat(metal),
    black: std(0x202225, 0.45, 0.4), brass: std(0xb8934e, 0.3, 0.9), white: std(0xf4f4f1, 0.25),
    red: std(0xb3261e, 0.4, 0.2), orange: std(0xe8641a, 0.55), cardboard: std(0xa9825a, 0.9),
    blueBox: std(0x243a5e, 0.35, 0.5), pot: std(0x9a5438, 0.85), bark: std(0x57432f, 0.95),
    mirror: std(0xdfe7ea, 0.03, 1),
    glass: new THREE.MeshPhysicalMaterial({ color: 0x8fa6b4, roughness: 0.04, metalness: 0.1, transparent: true,
      opacity: 0.28, clearcoat: 1, envMapIntensity: 1.6, depthWrite: false }),
    lampGlow: std(0xfff1d0, 0.5, 0, { emissive: 0xffc877, emissiveIntensity: 0.2 }),
    screen: std(0x0a0d12, 0.15, 0.2, { emissive: 0x3b6fb8, emissiveIntensity: 0.6 }),
  };
}

/* ───────────────────────── 2. GEOMETRY HELPERS ───────────────────────── */
// World-space box projection so siding courses and plank sizes stay continuous.
function boxUV(g) {
  const p = g.attributes.position, uv = new Float32Array(p.count * 2);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3(), t = new THREE.Vector3();
  for (let i = 0; i < p.count; i += 3) {
    a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1); c.fromBufferAttribute(p, i + 2);
    n.subVectors(b, a).cross(t.subVectors(c, a));
    const ax = Math.abs(n.x), ay = Math.abs(n.y), az = Math.abs(n.z);
    [a, b, c].forEach((v, k) => {
      let U, V;
      if (ax >= ay && ax >= az) { U = n.x > 0 ? -v.z : v.z; V = v.y; }
      else if (ay >= az) { U = v.x; V = n.y > 0 ? -v.z : v.z; }
      else { U = n.z > 0 ? v.x : -v.x; V = v.y; }
      uv[(i + k) * 2] = U; uv[(i + k) * 2 + 1] = V;
    });
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}
// Collects geometry per material and merges it (low draw-call count).
class Batch {
  constructor() { this.map = new Map(); }
  add(mat, geo, keepUV = false) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    Object.keys(g.attributes).forEach(k => { if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k); });
    if (!keepUV) boxUV(g);
    if (!this.map.has(mat)) this.map.set(mat, []);
    this.map.get(mat).push(g);
  }
  build(parent, data = {}) {
    const out = [];
    for (const [mat, list] of this.map) {
      const mesh = new THREE.Mesh(mergeGeometries(list, false), mat);
      mesh.castShadow = !mat.transparent; mesh.receiveShadow = true;
      Object.assign(mesh.userData, data);
      parent.add(mesh); out.push(mesh);
      list.forEach(g => g.dispose());
    }
    this.map.clear();
    return out;
  }
}
// Box from min/max corners. r = bevel radius, m = local frame matrix.
function box(batch, mat, x0, y0, z0, x1, y1, z1, { r = 0, m = null, rx = 0, ry = 0 } = {}) {
  const w = Math.abs(x1 - x0), h = Math.abs(y1 - y0), d = Math.abs(z1 - z0);
  const g = r > 0 ? new RoundedBoxGeometry(w, h, d, 2, Math.min(r, Math.min(w, h, d) * 0.45)) : new THREE.BoxGeometry(w, h, d);
  if (rx) g.rotateX(rx);
  if (ry) g.rotateY(ry);
  g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  if (m) g.applyMatrix4(m);
  batch.add(mat, g);
}
function cyl(batch, mat, x, y, z, rt, rb, h, seg = 16, { rx = 0, rz = 0, m = null } = {}) {
  const g = new THREE.CylinderGeometry(rt, rb, h, seg);
  if (rx) g.rotateX(rx);
  if (rz) g.rotateZ(rz);
  g.translate(x, y, z);
  if (m) g.applyMatrix4(m);
  batch.add(mat, g);
}
// Rectangular member between two points (rails, gutters, braces).
function beam(batch, mat, a, b, w, h) {
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A);
  const g = new THREE.BoxGeometry(w, h, d.length());
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), d.normalize()));
  g.translate((A.x + B.x) / 2, (A.y + B.y) / 2, (A.z + B.z) / 2);
  batch.add(mat, g);
}
// Thick roof plane: shingles on top, white soffit and fascia on the other faces.
function roofSlab(batch, M, pts, t = 0.18) {
  let P = pts.map(p => new THREE.Vector3(...p));
  const n = new THREE.Vector3();
  P.forEach((a, i) => {
    const b = P[(i + 1) % P.length];
    n.x += (a.y - b.y) * (a.z + b.z); n.y += (a.z - b.z) * (a.x + b.x); n.z += (a.x - b.x) * (a.y + b.y);
  });
  if (n.y < 0) { P.reverse(); n.negate(); }
  n.normalize();
  const U = new THREE.Vector3(0, 1, 0).cross(n).normalize(), V = n.clone().cross(U);
  const make = (verts, mat, roofUV) => {
    const g = new THREE.BufferGeometry().setFromPoints(verts);
    g.computeVertexNormals();
    if (roofUV) g.setAttribute('uv', new THREE.Float32BufferAttribute(verts.flatMap(v => [v.dot(U), v.dot(V)]), 2));
    batch.add(mat, g, roofUV);
  };
  const top = [], bottom = [], sides = [], low = v => v.clone().setY(v.y - t);
  for (let i = 1; i < P.length - 1; i++) {
    top.push(P[0], P[i], P[i + 1]);
    bottom.push(low(P[0]), low(P[i + 1]), low(P[i]));
  }
  P.forEach((a, i) => { const b = P[(i + 1) % P.length]; sides.push(a, low(a), low(b), a, low(b), b); });
  // lift shingles 3 mm so they never z-fight with the fascia edge
  make(top.map(v => v.clone().setY(v.y + 0.003)), M.shingle, true);
  make(bottom, M.trim, false);
  make(sides, M.trim, false);
}

/* ───────────────────────── 3. MAIN FACTORY ───────────────────────── */
export function createBuilding(scene, materials = {}, options = {}) {
  const { position = new THREE.Vector3(), rotationY = 0, site = true } = options;
  const M = { ...createMaterials(), ...materials };
  const root = new THREE.Group(); root.name = 'SuburbanHouse';
  root.position.copy(position); root.rotation.y = rotationY; scene.add(root);

  const S = new Batch(), W = new Batch();                 // static, walkable
  const local = [], colliders = [], walkables = [], doors = [], pickables = [];
  const collide = (x0, y0, z0, x1, y1, z1) =>
    local.push(new THREE.Box3(new THREE.Vector3(x0, y0, z0), new THREE.Vector3(x1, y1, z1)));
  const solid = (mat, x0, y0, z0, x1, y1, z1, opt) => { box(S, mat, x0, y0, z0, x1, y1, z1, opt); collide(x0, y0, z0, x1, y1, z1); };

  /* ── walls with openings ── */
  // axis 'x': wall runs along X at z=at. axis 'z': runs along Z at x=at.
  function wall({ axis, at, a, b, y0, y1, open = [], ext = null, inner = M.drywall, out = 1, inset = 0 }) {
    const t = ext ? 0.2 : 0.14;
    const put = (mat, u0, u1, v0, v1, c, th) => {
      if (u1 - u0 < 0.005 || v1 - v0 < 0.005) return;
      if (axis === 'x') box(S, mat, u0, v0, c - th / 2, u1, v1, c + th / 2);
      else box(S, mat, c - th / 2, v0, u0, c + th / 2, v1, u1);
    };
    const piece = (u0, u1, v0, v1) => {
      if (u1 - u0 < 0.005 || v1 - v0 < 0.005) return;
      if (ext) {
        put(ext, u0, u1, v0, v1, at + out * t / 4, t / 2);
        put(inner, Math.max(u0, a + inset), Math.min(u1, b - inset), v0, v1, at - out * t / 4, t / 2);
      } else put(inner, u0, u1, v0, v1, at, t);
      if (axis === 'x') collide(u0, v0, at - t / 2, u1, v1, at + t / 2);
      else collide(at - t / 2, v0, u0, at + t / 2, v1, u1);
    };
    let cur = a;
    [...open].sort((p, q) => p.c - q.c).forEach(o => {
      const s = o.c - o.w / 2, e = o.c + o.w / 2;
      piece(cur, s, y0, y1); piece(s, e, y0, o.b); piece(s, e, o.t, y1); cur = e;
    });
    piece(cur, b, y0, y1);
  }

  const frame = (axis, at, c, y, out) => new THREE.Matrix4()
    .makeRotationY(axis === 'x' ? (out > 0 ? 0 : Math.PI) : out * Math.PI / 2)
    .setPosition(axis === 'x' ? c : at, y, axis === 'x' ? at : c);

  /* ── double-hung windows with colonial grilles, casing, sills, shutters ── */
  function windowUnit({ axis, at, c, y, w, h, out, units = 1, shutters = false }) {
    const m = frame(axis, at, c, y, out), T = M.trim;
    const B = (mat, x0, y0, z0, x1, y1, z1, r = 0, rx = 0) => box(S, mat, x0, y0, z0, x1, y1, z1, { m, r, rx });
    const hw = w / 2;
    // exterior casing, header cap, sill and apron
    B(T, -hw - 0.09, h, 0.09, hw + 0.09, h + 0.11, 0.14, 0.008);
    B(T, -hw - 0.12, h + 0.11, 0.09, hw + 0.12, h + 0.145, 0.175, 0.006);
    B(T, -hw - 0.09, 0, 0.09, -hw, h, 0.135, 0.008);
    B(T, hw, 0, 0.09, hw + 0.09, h, 0.135, 0.008);
    B(T, -hw - 0.12, -0.065, 0.05, hw + 0.12, 0, 0.18, 0.01);
    B(T, -hw - 0.08, -0.13, 0.09, hw + 0.08, -0.065, 0.12, 0.006);
    // reveal lining
    B(T, -hw, 0, -0.1, -hw + 0.03, h, 0.1); B(T, hw - 0.03, 0, -0.1, hw, h, 0.1);
    B(T, -hw, h - 0.03, -0.1, hw, h, 0.1); B(T, -hw, 0, -0.1, hw, 0.03, 0.1);
    // interior casing and stool
    B(T, -hw - 0.08, h, -0.125, hw + 0.08, h + 0.08, -0.1, 0.006);
    B(T, -hw - 0.08, 0, -0.125, -hw, h, -0.1, 0.006); B(T, hw, 0, -0.125, hw + 0.08, h, -0.1, 0.006);
    B(T, -hw - 0.11, -0.05, -0.19, hw + 0.11, 0, -0.1, 0.008);
    const uw = w / units;
    for (let i = 0; i < units; i++) {
      const x0 = -hw + i * uw + 0.03, x1 = -hw + (i + 1) * uw - 0.03;
      if (i) B(T, -hw + i * uw - 0.045, 0, -0.04, -hw + i * uw + 0.045, h, 0.12, 0.006);
      [[0.03, h / 2 + 0.025, 0.055], [h / 2 - 0.025, h - 0.03, 0.015]].forEach(([b, t, z]) => {
        const f = 0.05;
        B(T, x0, b, z - 0.02, x1, b + f, z + 0.02, 0.005); B(T, x0, t - f, z - 0.02, x1, t, z + 0.02, 0.005);
        B(T, x0, b + f, z - 0.02, x0 + f, t - f, z + 0.02, 0.005); B(T, x1 - f, b + f, z - 0.02, x1, t - f, z + 0.02, 0.005);
        for (let k = 1; k < 3; k++) {
          const x = x0 + (x1 - x0) * k / 3;
          B(T, x - 0.009, b + f, z - 0.008, x + 0.009, t - f, z + 0.012);
        }
        B(T, x0 + f, (b + t) / 2 - 0.009, z - 0.008, x1 - f, (b + t) / 2 + 0.009, z + 0.012);
        B(M.glass, x0 + f, b + f, z - 0.004, x1 - f, t - f, z + 0.001);
      });
      B(M.brass, (x0 + x1) / 2 - 0.035, h / 2 + 0.025, 0.04, (x0 + x1) / 2 + 0.035, h / 2 + 0.045, 0.075, 0.005);
    }
    if (shutters) [-1, 1].forEach(s => {
      const sw = 0.4, cx = s * (hw + 0.11 + sw / 2), a = cx - sw / 2, b = cx + sw / 2;
      B(M.shutter, a, -0.03, 0.1, a + 0.055, h + 0.05, 0.15, 0.008);
      B(M.shutter, b - 0.055, -0.03, 0.1, b, h + 0.05, 0.15, 0.008);
      [-0.03, h * 0.5 - 0.02, h - 0.03].forEach(v => B(M.shutter, a + 0.055, v, 0.1, b - 0.055, v + 0.08, 0.145, 0.006));
      for (let v = 0.09; v < h - 0.06; v += 0.065)
        if (Math.abs(v - h * 0.5 - 0.02) > 0.08) B(M.shutter, a + 0.05, v - 0.006, 0.095, b - 0.05, v + 0.006, 0.15, 0, 0.6);
    });
    if (axis === 'x') collide(c - hw, y, at - 0.06, c + hw, y + h, at + 0.06);
    else collide(at - 0.06, y, c - hw, at + 0.06, y + h, c + hw);
  }

  /* ── doors ── */
  function casing(axis, at, c, y, w, h, t = 0.14) {
    [-1, 1].forEach(out => {
      const m = frame(axis, at, c, y, out), z0 = t / 2, z1 = t / 2 + 0.025, o = { m, r: 0.007 };
      box(S, M.trim, -w / 2 - 0.09, 0, z0, -w / 2, h, z1, o);
      box(S, M.trim, w / 2, 0, z0, w / 2 + 0.09, h, z1, o);
      box(S, M.trim, -w / 2 - 0.11, h, z0, w / 2 + 0.11, h + 0.11, z1 + 0.008, o);
    });
  }
  function registerDoor(group, apply, boxOf, speed = 1.5) {
    const collider = new THREE.Box3();
    const d = { group, collider, p: 0, target: 0, settled: false,
      toggle() { this.target = 1 - this.target; this.settled = false; collider.makeEmpty(); },
      update(dt) {
        if (this.settled) return;
        this.p = this.target > this.p ? Math.min(this.target, this.p + dt * speed) : Math.max(this.target, this.p - dt * speed);
        apply(this.p * this.p * (3 - 2 * this.p));
        if (this.p === this.target) { this.settled = true; this.refresh(); }
      },
      refresh() { group.updateWorldMatrix(true, true); boxOf(collider, this.p); } };
    group.userData.interactive = 'door';
    group.userData.door = d;
    doors.push(d);
  }
  function swingDoor({ axis, at, c, y, w, h, hinge = -1, dir = 1, style = 'inner' }) {
    const g = new THREE.Group(); g.name = `door-${style}`;
    g.position.set(axis === 'x' ? c : at, y, axis === 'x' ? at : c);
    if (axis === 'z') g.rotation.y = Math.PI / 2;
    const pivot = new THREE.Group(); pivot.position.x = hinge * w / 2; g.add(pivot);
    const b = new Batch(), ox = -hinge * w / 2, mat = style === 'front' ? M.doorWood : M.trim;
    const B = (mm, x0, y0, z0, x1, y1, z1, r = 0.006) => box(b, mm, ox + x0, y0, z0, ox + x1, y1, z1, { r });
    const a = -w / 2 + 0.006, z = w / 2 - 0.006, stile = 0.13;
    const liteY = style === 'front' ? h - 0.48 : h - 0.13;
    B(mat, a, 0.012, -0.024, a + stile, h - 0.008, 0.024);
    B(mat, z - stile, 0.012, -0.024, z, h - 0.008, 0.024);
    [[0.012, 0.23], [0.92, 1.06], [liteY - 0.11, liteY], [h - 0.12, h - 0.008]]
      .forEach(([p, q]) => B(mat, a + stile, p, -0.024, z - stile, q, 0.024));
    B(mat, -0.045, 0.23, -0.022, 0.045, liteY - 0.11, 0.022);
    [[0.23, 0.92], [1.06, liteY - 0.11]].forEach(([p, q]) => [[a + stile, -0.045], [0.045, z - stile]].forEach(([l, r]) => {
      B(mat, l, p, -0.01, r, q, 0.01);
      B(mat, l + 0.04, p + 0.04, -0.019, r - 0.04, q - 0.04, 0.019, 0.012);
    }));
    if (style === 'front') {
      B(M.glass, a + stile, liteY, -0.004, z - stile, h - 0.12, 0.004, 0);
      const lw = (z - a - 2 * stile) / 4;
      for (let i = 1; i < 4; i++) B(mat, a + stile + i * lw - 0.012, liteY, -0.02, a + stile + i * lw + 0.012, h - 0.12, 0.02);
    } else B(mat, a + stile, liteY, -0.01, z - stile, h - 0.12, 0.01);
    const kx = -hinge * (w / 2 - 0.09);
    [-1, 1].forEach(s => {
      cyl(b, M.brass, ox + kx, 1.0, s * 0.045, 0.018, 0.018, 0.05, 12, { rx: Math.PI / 2 });
      const k = new THREE.SphereGeometry(0.034, 16, 12); k.translate(ox + kx, 1.0, s * 0.082); b.add(M.brass, k);
      cyl(b, M.brass, ox + kx, 1.16, s * 0.03, 0.028, 0.028, 0.014, 14, { rx: Math.PI / 2 });
    });
    b.build(pivot);
    root.add(g);
    casing(axis, at, c, y, w, h, style === 'front' ? 0.2 : 0.14);
    registerDoor(g, e => { pivot.rotation.y = -hinge * dir * 1.65 * e; }, col => col.setFromObject(pivot));
  }
  function slidingDoor(c, y, z, w, h) {
    const g = new THREE.Group(); g.name = 'door-slider'; g.position.set(c, y, z); root.add(g);
    const panel = (x, zz) => {
      const p = new THREE.Group(), b = new Batch(), pw = w / 2 + 0.03;
      [[-pw / 2, 0, -pw / 2 + 0.06, h], [pw / 2 - 0.06, 0, pw / 2, h], [-pw / 2, 0, pw / 2, 0.09], [-pw / 2, h - 0.07, pw / 2, h]]
        .forEach(([x0, y0, x1, y1]) => box(b, M.trim, x0, y0, -0.022, x1, y1, 0.022, { r: 0.006 }));
      box(b, M.glass, -pw / 2 + 0.06, 0.09, -0.004, pw / 2 - 0.06, h - 0.07, 0.004);
      box(b, M.black, -pw / 2 + 0.075, 0.9, 0.022, -pw / 2 + 0.1, 1.15, 0.065, { r: 0.008 });
      b.build(p); p.position.set(x, 0, zz); g.add(p); return p;
    };
    panel(-w / 4, -0.035);
    const mover = panel(w / 4, 0.025);
    collide(c - w / 2, y, z - 0.07, c, y + h, z + 0.02);      // fixed half
    casing('x', z, c, y, w, h, 0.2);
    registerDoor(g, e => { mover.position.x = w / 4 - e * (w / 2 - 0.06); }, col => col.setFromObject(mover));
  }
  function garageDoor(c, y, z, w, h) {
    const g = new THREE.Group(); g.name = 'door-garage'; g.position.set(c, y, z); root.add(g);
    const sh = h / 4;
    const sections = [0, 1, 2, 3].map(i => {
      const p = new THREE.Group(), b = new Batch();
      box(b, M.garage, -w / 2, -sh / 2 + 0.004, -0.025, w / 2, sh / 2 - 0.004, 0.025, { r: 0.008 });
      for (let k = 0; k < 8; k++) {                              // raised panels
        const x = -w / 2 + (k + 0.5) * w / 8;
        box(b, M.garage, x - w / 18, -sh / 2 + 0.09, 0.015, x + w / 18, sh / 2 - 0.09, 0.043, { r: 0.012 });
        box(b, M.garage, x - w / 23, -sh / 2 + 0.13, 0.035, x + w / 23, sh / 2 - 0.13, 0.055, { r: 0.01 });
      }
      if (i === 1) box(b, M.black, -0.09, -0.02, 0.04, 0.09, 0.02, 0.085, { r: 0.008 });
      b.build(p); p.position.y = sh * (i + 0.5); g.add(p); return p;
    });
    registerDoor(g, e => sections.forEach((p, i) => {
      const s = sh * (i + 0.5) + e * h;
      p.position.set(0, Math.min(s, h), -Math.max(0, s - h));
      p.rotation.x = -Math.PI / 2 * THREE.MathUtils.clamp((s - (h - sh / 2)) / sh, 0, 1);
    }), (col, p) => {
      if (p > 0.5) return col.makeEmpty();
      col.min.set(c - w / 2, y, z - 0.05); col.max.set(c + w / 2, y + h, z + 0.06);
      col.applyMatrix4(root.matrixWorld);
    }, 0.55);
    // trim and overhead tracks
    box(S, M.trim, c - w / 2 - 0.12, y, z + 0.14, c - w / 2, y + h, z + 0.19, { r: 0.01 });
    box(S, M.trim, c + w / 2, y, z + 0.14, c + w / 2 + 0.12, y + h, z + 0.19, { r: 0.01 });
    box(S, M.trim, c - w / 2 - 0.15, y + h, z + 0.14, c + w / 2 + 0.15, y + h + 0.14, z + 0.2, { r: 0.01 });
    [-1, 1].forEach(s => {
      const x = c + s * (w / 2 + 0.03);
      box(S, M.steel, x - 0.015, y, z - 0.08, x + 0.015, y + h, z - 0.05);
      box(S, M.steel, x - 0.015, y + h + 0.03, z - 2.6, x + 0.015, y + h + 0.06, z - 0.08);
    });
    box(S, M.black, c - 0.18, 2.72, z - 2.9, c + 0.18, 2.9, z - 2.55, { r: 0.03 });
    box(S, M.steel, c - 0.02, 2.5, z - 2.6, c + 0.02, 2.53, z - 0.2);
  }

  /* ───────── 4. SHELL ───────── */
  const F1 = 0.45, F2 = 3.45, EAVE = 6.15, SD = M.siding;
  // foundation
  [[-6.63, 2.95, 1.45, 3.12], [-6.63, -5.12, 6.63, -4.95], [-6.63, -4.95, -6.45, 2.95]]
    .forEach(([a, b, c, d]) => box(S, M.concrete, a, 0, b, c, F1 - 0.02, d, { r: 0.015 }));

  // ground floor exterior
  wall({ axis: 'x', at: 3, a: -6.6, b: 1.43, y0: F1, y1: F2, ext: SD, inset: 0.2,
    open: [{ c: -4.1, w: 2, b: 1.15, t: 2.65 }, { c: -0.9, w: 1, b: F1, t: 2.6 }] });
  wall({ axis: 'x', at: -5, a: -6.6, b: 6.6, y0: F1, y1: F2, ext: SD, out: -1, inset: 0.2,
    open: [{ c: -4.4, w: 1.8, b: F1, t: 2.6 }, { c: -2.75, w: 0.8, b: 1.5, t: 2.5 }, { c: 4, w: 1.2, b: 1.5, t: 2.5 }] });
  wall({ axis: 'z', at: -6.5, a: -5, b: 3, y0: F1, y1: F2, ext: SD, out: -1,
    open: [{ c: 1.9, w: 0.6, b: 1.25, t: 2.6 }, { c: -2.4, w: 0.6, b: 1.55, t: 2.6 }] });
  wall({ axis: 'z', at: 6.5, a: -5, b: 4.4, y0: 0, y1: F2, ext: SD });
  // garage front + back + house/garage divider
  wall({ axis: 'x', at: 4.4, a: 1.4, b: 6.6, y0: 0, y1: F2, ext: SD, inset: 0.2, open: [{ c: 3.95, w: 4.3, b: 0, t: 2.4 }] });
  wall({ axis: 'x', at: -1.6, a: 1.55, b: 6.4, y0: 0, y1: 3.05, open: [{ c: 2.4, w: 0.95, b: F1, t: 2.55 }] });
  wall({ axis: 'z', at: 1.5, a: 3.1, b: 4.4, y0: 0, y1: F2, ext: SD, out: -1 });
  wall({ axis: 'z', at: 1.5, a: -5, b: 3.1, y0: 0, y1: F2 - 0.3, open: [{ c: -4.2, w: 0.95, b: F1, t: 2.55 }] });

  // upper floor exterior (left bay projects 0.3 m)
  wall({ axis: 'x', at: 3.3, a: -6.6, b: -1.55, y0: F2, y1: EAVE, ext: SD, inset: 0.2, open: [{ c: -4.05, w: 2, b: 4.4, t: 5.75 }] });
  wall({ axis: 'x', at: 3, a: -1.65, b: 4.5, y0: F2, y1: EAVE, ext: SD, inset: 0.1,
    open: [{ c: -0.65, w: 0.95, b: 4.4, t: 5.75 }, { c: 2.45, w: 2, b: 4.4, t: 5.75 }] });
  wall({ axis: 'z', at: -1.6, a: 3, b: 3.3, y0: F2, y1: EAVE, ext: SD });
  wall({ axis: 'x', at: -5, a: -6.6, b: 4.5, y0: F2, y1: EAVE, ext: SD, out: -1, inset: 0.2,
    open: [{ c: -4, w: 0.9, b: 4.8, t: 5.7 }, { c: 2.95, w: 1.2, b: 4.4, t: 5.7 }] });
  wall({ axis: 'z', at: -6.5, a: -5, b: 3.3, y0: F2, y1: EAVE, ext: SD, out: -1, open: [{ c: 0.2, w: 0.6, b: 4.45, t: 5.6 }] });
  wall({ axis: 'z', at: 4.4, a: -5, b: 3, y0: F2, y1: EAVE, ext: SD });

  // windows (front, left, rear)
  windowUnit({ axis: 'x', at: 3, c: -4.1, y: 1.15, w: 2, h: 1.5, out: 1, units: 2, shutters: true });
  windowUnit({ axis: 'x', at: 3.3, c: -4.05, y: 4.4, w: 2, h: 1.35, out: 1, units: 2, shutters: true });
  windowUnit({ axis: 'x', at: 3, c: -0.65, y: 4.4, w: 0.95, h: 1.35, out: 1, shutters: true });
  windowUnit({ axis: 'x', at: 3, c: 2.45, y: 4.4, w: 2, h: 1.35, out: 1, units: 2, shutters: true });
  [[1.9, 1.25, 1.35], [-2.4, 1.55, 1.05], [0.2, 4.45, 1.15]].forEach(([c, y, h]) =>
    windowUnit({ axis: 'z', at: -6.5, c, y, w: 0.6, h, out: -1 }));
  [[-2.75, 1.5, 0.8, 1], [4, 1.5, 1.2, 1], [-4, 4.8, 0.9, 0.9], [2.95, 4.4, 1.2, 1.3]].forEach(([c, y, w, h]) =>
    windowUnit({ axis: 'x', at: -5, c, y, w, h, out: -1 }));

  // corner boards and band trim
  [[-6.6, 3.1, F1, F2], [-6.6, -5.1, F1, EAVE], [6.6, 4.5, 0, F2], [6.6, -5.1, F1, F2], [1.4, 4.5, 0, 3],
    [-6.6, 3.4, F2, EAVE], [-1.5, 3.4, F2, EAVE], [4.5, 3.1, F2, EAVE], [4.5, -5.1, F2, EAVE]]
    .forEach(([x, z, a, b]) => box(S, M.trim, x - 0.07, a, z - 0.07, x + 0.07, b, z + 0.07, { r: 0.012 }));

  // gable walls
  function gableFront(cx, hw, rise, z) {
    const s = new THREE.Shape();
    s.moveTo(cx - hw, EAVE); s.lineTo(cx + hw, EAVE); s.lineTo(cx, EAVE + rise); s.closePath();
    const g = new THREE.ExtrudeGeometry(s, { depth: 0.2, bevelEnabled: false }); g.translate(0, 0, z - 0.1); S.add(SD, g);
  }
  function gableSide(x, pts) {
    const s = new THREE.Shape(pts.map(([z, y]) => new THREE.Vector2(z, y)));
    const g = new THREE.ExtrudeGeometry(s, { depth: 0.2, bevelEnabled: false });
    g.rotateY(-Math.PI / 2); g.translate(x + 0.1, 0, 0); S.add(SD, g);
  }
  gableFront(-2.4, 2.9, 2.9 * 0.85, 3);
  gableFront(-4.05, 2.55, 2.55 * 0.8, 3.3);
  [-6.5, 4.4].forEach(x => gableSide(x, [[-5, EAVE], [3, EAVE], [-1, EAVE + 2.8]]));
  gableSide(6.5, [[-5, F2], [4.4, F2], [4.4, 3.48], [1.2, 5.18], [-5, 3.56]]);
  // small eave return on the bay
  box(S, M.trim, -6.75, EAVE - 0.14, 3.35, -6.15, EAVE, 3.7, { r: 0.01 });
  box(S, M.trim, -1.95, EAVE - 0.14, 3.35, -1.35, EAVE, 3.7, { r: 0.01 });

  /* ── roofs ── */
  const P = 0.7, ridgeY = EAVE + 4 * P, zOnMain = y => 3 - (y - EAVE) / P;
  const mainY = z => EAVE + (3 - z) * P;
  roofSlab(S, M, [[-6.8, EAVE, 3], [0.6, EAVE, 3], [0.6, ridgeY, -1], [-6.8, ridgeY, -1]]);
  roofSlab(S, M, [[0.6, mainY(3.45), 3.45], [4.75, mainY(3.45), 3.45], [4.75, ridgeY, -1], [0.6, ridgeY, -1]]);
  roofSlab(S, M, [[-6.8, ridgeY, -1], [4.75, ridgeY, -1], [4.75, mainY(3.45), -5.45], [-6.8, mainY(3.45), -5.45]]);
  function crossGable(cx, hw, pitch, zf) {
    const o = 0.3, yE = EAVE - o * pitch, yP = EAVE + hw * pitch;
    const zb = y => Math.min(zf - 0.03, zOnMain(y));
    [-1, 1].forEach(s => {
      const xe = cx + s * (hw + o);
      roofSlab(S, M, [[xe, yE, zf], [cx, yP, zf], [cx, yP, zb(yP)], [xe, yE, zb(yE)]]);
      beam(S, M.trim, [xe - s * 0.3, yE - 0.1, zf - 0.28], [cx, yP - 0.24, zf - 0.28], 0.05, 0.16);   // frieze
    });
    beam(S, M.shingle, [cx, yP + 0.02, zf], [cx, yP + 0.02, zb(yP)], 0.22, 0.05);
  }
  crossGable(-2.4, 2.9, 0.85, 3.35);
  crossGable(-4.05, 2.55, 0.8, 3.75);
  beam(S, M.shingle, [-6.8, ridgeY + 0.02, -1], [4.75, ridgeY + 0.02, -1], 0.28, 0.06);
  // porch roof, garage roof, right wing
  roofSlab(S, M, [[-6.85, 3.17, 5.4], [-1.55, 3.17, 5.4], [-1.55, 3.77, 3.38], [-6.85, 3.77, 3.38]]);
  roofSlab(S, M, [[-1.55, 3.17, 5.4], [1.5, 3.17, 5.4], [1.5, 3.87, 3.05], [-1.55, 3.87, 3.05]]);
  roofSlab(S, M, [[1.5, 3.2, 4.9], [4.45, 3.2, 4.9], [4.45, 4.22, 3.05], [1.5, 4.22, 3.05]]);
  roofSlab(S, M, [[4.45, 3.2, 4.9], [6.85, 3.2, 4.9], [6.85, 5.235, 1.2], [4.45, 5.235, 1.2]]);
  roofSlab(S, M, [[4.45, 5.235, 1.2], [6.85, 5.235, 1.2], [6.85, 3.5, -5.4], [4.45, 3.5, -5.4]]);
  // gutters and downspouts
  [[-6.85, 1.5, 3.07, 5.45], [1.5, 6.85, 3.1, 4.95], [0.8, 4.75, mainY(3.45) - 0.1, 3.5], [-6.8, 4.75, mainY(3.45) - 0.1, -5.5]]
    .forEach(([a, b, y, z]) => beam(S, M.trim, [a, y, z], [b, y, z], 0.11, 0.09));
  [[-6.72, 3.18, 5.4, 3.0], [6.72, 4.56, 4.9, 3.0], [-6.72, -5.18, -5.45, 5.75], [4.62, -5.18, -5.45, 5.75]].forEach(([x, z, ze, y]) => {
    beam(S, M.trim, [x, y + 0.08, ze], [x, y - 0.3, z], 0.07, 0.07);
    beam(S, M.trim, [x, y - 0.28, z], [x, 0.2, z], 0.08, 0.06);
    beam(S, M.trim, [x, 0.22, z], [x + Math.sign(x) * 0.3, 0.06, z], 0.08, 0.06);
  });
  // roof vents and plumbing stacks on the rear slope
  [-3.5, 1.5].forEach(x => box(S, M.black, x, mainY(3) + 1.55, -3.2, x + 0.4, mainY(3) + 1.9, -2.8, { r: 0.04 }));
  [-0.5, 3.2].forEach(x => {
    cyl(S, M.black, x, 7.9, -2.6, 0.06, 0.06, 0.7); cyl(S, M.steel, x, 8.27, -2.6, 0.09, 0.09, 0.04);
  });

  /* ── floors and ceilings ── */
  const slabW = (mat, x0, z0, x1, z1, top, th) => box(W, mat, x0, top - th, z0, x1, top, z1);
  slabW(M.floorWood, -6.4, -0.5, -2.2, 2.9, F1, 0.2);
  slabW(M.tile, -6.4, -4.9, -2.2, -0.5, F1, 0.2);
  slabW(M.floorWood, -2.2, -4.9, 1.43, 2.9, F1, 0.2);
  slabW(M.tile, 1.43, -4.9, 6.4, -1.6, F1, 0.2);
  slabW(M.concrete, 1.57, -1.53, 6.4, 4.55, 0.05, 0.08);
  slabW(M.floorWood, -0.4 - 1.0, 2.9, -0.4, 3.12, F1 + 0.008, 0.04);       // threshold
  [[-6.4, -4.9, -1.6, 3.2], [-1.6, -4.9, 0.2, 2.9], [0.2, -4.9, 1.45, -3.12], [0.2, 1.2, 1.45, 2.9], [1.45, -4.9, 4.3, 2.9]]
    .forEach(([a, b, c, d]) => {
      slabW(M.floorWood, a, b, c, d, F2, 0.03);
      box(S, M.ceiling, a, 3.15, b, c, F2 - 0.03, d);
    });
  box(S, M.ceiling, -6.4, 6.0, -4.9, -1.6, 6.05, 3.2);
  box(S, M.ceiling, -1.6, 6.0, -4.9, 4.3, 6.05, 2.9);
  box(S, M.ceiling, 1.57, 3.0, -1.53, 6.4, 3.08, 4.3);           // garage
  box(S, M.ceiling, 1.57, 3.0, -4.9, 6.4, 3.08, -1.67);          // mudroom

  /* ── interior partitions ── */
  wall({ axis: 'z', at: -2.2, a: -4.9, b: 2.9, y0: F1, y1: 3.15, open: [{ c: 2.05, w: 1.3, b: F1, t: 2.7 }, { c: -2.8, w: 2, b: F1, t: 2.7 }] });
  casing('z', -2.2, 2.05, F1, 1.3, 2.25); casing('z', -2.2, -2.8, F1, 2, 2.25);
  wall({ axis: 'x', at: -0.5, a: -6.4, b: -2.27, y0: F1, y1: 3.15, open: [{ c: -4.35, w: 2.2, b: F1, t: 2.7 }] });
  casing('x', -0.5, -4.35, F1, 2.2, 2.25);
  wall({ axis: 'z', at: -1.7, a: -4.9, b: 3.2, y0: F2, y1: 6, open: [{ c: 0.4, w: 0.95, b: F2, t: 5.6 }, { c: -3, w: 0.9, b: F2, t: 5.6 }] });
  wall({ axis: 'x', at: -1.2, a: -6.4, b: -1.77, y0: F2, y1: 6 });
  wall({ axis: 'z', at: 1.5, a: -4.9, b: 2.9, y0: F2, y1: 6, open: [{ c: -4.15, w: 0.95, b: F2, t: 5.6 }] });

  /* ── doors ── */
  swingDoor({ axis: 'x', at: 3, c: -0.9, y: F1, w: 1, h: 2.15, hinge: -1, dir: 1, style: 'front' });
  swingDoor({ axis: 'x', at: -1.6, c: 2.4, y: F1, w: 0.95, h: 2.1, hinge: 1, dir: 1 });
  swingDoor({ axis: 'z', at: 1.5, c: -4.2, y: F1, w: 0.95, h: 2.1, hinge: -1, dir: -1 });
  swingDoor({ axis: 'z', at: -1.7, c: 0.4, y: F2, w: 0.95, h: 2.15, hinge: -1, dir: 1 });
  swingDoor({ axis: 'z', at: -1.7, c: -3, y: F2, w: 0.9, h: 2.15, hinge: 1, dir: 1 });
  swingDoor({ axis: 'z', at: 1.5, c: -4.15, y: F2, w: 0.95, h: 2.15, hinge: 1, dir: -1 });
  slidingDoor(-4.4, F1, -5, 1.8, 2.15);
  garageDoor(3.95, 0.05, 4.4, 4.3, 2.35);

  /* ── staircase: 17 risers ── */
  const rise = (F2 - F1) / 17, run = 0.27, z0 = 1.2;
  for (let i = 0; i < 16; i++) {
    const zf = z0 - i * run, top = F1 + (i + 1) * rise;
    box(W, M.floorWood, 0.22, top - 0.05, zf - run, 1.43, top, zf + 0.025, { r: 0.012 });
    box(S, M.trim, 0.26, top - rise, zf - 0.02, 1.43, top - 0.05, zf);
    box(S, M.drywall, 0.22, F1, zf - run, 0.3, top - 0.05, zf);             // closed side
    collide(0.2, F1, zf - run, 0.3, top + 0.95, zf);
    cyl(S, M.trim, 0.27, top + 0.45, zf - run / 2, 0.018, 0.018, 0.9, 8);
  }
  box(S, M.trim, 0.22, F2 - 0.2, -3.14, 1.43, F2 - 0.03, -3.12);
  collide(0.22, F1, -3.14, 1.43, 3.1, -3.08);
  beam(S, M.furnWood, [0.27, F1 + rise + 0.9, 1.2], [0.27, F2 + 0.95, -3.12], 0.07, 0.08);
  box(S, M.furnWood, 0.2, F1, 1.16, 0.34, F1 + 1.15, 1.3, { r: 0.015 });
  // upper guard rails
  function railing(x0, z0r, x1, z1r, base, h = 0.95, mat = M.trim) {
    const len = Math.hypot(x1 - x0, z1r - z0r), n = Math.max(1, Math.round(len / 0.13));
    beam(S, mat, [x0, base + h, z0r], [x1, base + h, z1r], 0.08, 0.07);
    beam(S, mat, [x0, base + 0.1, z0r], [x1, base + 0.1, z1r], 0.05, 0.05);
    for (let i = 1; i < n; i++) {
      const x = x0 + (x1 - x0) * i / n, z = z0r + (z1r - z0r) * i / n;
      box(S, mat, x - 0.018, base + 0.1, z - 0.018, x + 0.018, base + h, z + 0.018);
    }
    collide(Math.min(x0, x1) - 0.04, base, Math.min(z0r, z1r) - 0.04, Math.max(x0, x1) + 0.04, base + h, Math.max(z0r, z1r) + 0.04);
  }
  railing(0.24, -3.1, 0.24, 1.22, F2);
  railing(0.24, 1.22, 1.43, 1.22, F2);

  /* ───────── 5. PORCH ───────── */
  box(W, M.trim, -6.6, 0, 3.05, 1.4, F1 - 0.03, 5.02);
  for (let x = -6.6; x < 1.39; x += 0.2) box(W, M.concrete, x, F1 - 0.04, 3.08, x + 0.19, F1, 5.08, { r: 0.008 });
  [[5.02, 5.37, 0.3], [5.37, 5.72, 0.15]].forEach(([a, b, h]) => {
    box(W, M.trim, -1.35, 0, a, 1.15, h - 0.04, b - 0.03);
    box(W, M.concrete, -1.38, h - 0.04, a, 1.18, h, b, { r: 0.012 });
  });
  [-5.8, -1.45, 1.28].forEach(x => {
    solid(M.trim, x - 0.085, F1, 4.77, x + 0.085, 2.86, 4.94, { r: 0.015 });
    box(S, M.trim, x - 0.125, F1, 4.73, x + 0.125, F1 + 0.14, 4.98, { r: 0.012 });
    box(S, M.trim, x - 0.125, 2.72, 4.73, x + 0.125, 2.86, 4.98, { r: 0.012 });
  });
  box(S, M.trim, -6.65, 2.86, 4.74, 1.42, 3.09, 4.97, { r: 0.012 });
  box(S, M.trim, -6.65, 2.86, 3.05, -6.5, 3.09, 4.8);
  box(S, M.ceiling, -6.55, 3.03, 3.1, 1.42, 3.08, 4.8);
  railing(-5.72, 4.86, -1.53, 4.86, F1);
  railing(-6.52, 4.86, -5.88, 4.86, F1);
  railing(-6.52, 3.15, -6.52, 4.82, F1);
  // sloping stair handrail (right side)
  beam(S, M.trim, [1.12, F1 + 0.9, 4.98], [1.12, 0.95, 5.66], 0.06, 0.07);
  [[5.0, F1], [5.2, 0.3], [5.4, 0.15], [5.62, 0.15]].forEach(([z, y]) =>
    box(S, M.trim, 1.095, y, z - 0.02, 1.145, F1 + 0.9 - (z - 4.98) * 0.59, z + 0.02));
  collide(1.08, 0, 5.02, 1.16, 1.3, 5.7);
  // doormat
  box(S, M.mulch, -1.35, F1, 3.15, -0.45, F1 + 0.02, 3.65, { r: 0.008 });

  /* ───────── 6. LIGHTS ───────── */
  const lights = { interior: new THREE.Group(), exterior: new THREE.Group() };
  root.add(lights.interior, lights.exterior);
  function light(group, x, y, z, intensity, distance = 7, color = 0xffd9a8) {
    const l = new THREE.PointLight(color, intensity, distance, 2);
    l.position.set(x, y, z); l.userData.base = intensity; group.add(l);
  }
  const ceilingLamp = (x, y, z, i) => {
    cyl(S, M.trim, x, y - 0.02, z, 0.23, 0.23, 0.04, 24);
    cyl(S, M.lampGlow, x, y - 0.06, z, 0.19, 0.13, 0.05, 24);
    light(lights.interior, x, y - 0.3, z, i);
  };
  ceilingLamp(-4.3, 3.15, 1.2, 9); ceilingLamp(-4.3, 3.15, -2.8, 9); ceilingLamp(-0.8, 3.15, 0.8, 7);
  ceilingLamp(4, 3.0, -3.2, 6); ceilingLamp(3.9, 3.0, 1.4, 10);
  ceilingLamp(-4.1, 6, 1, 8); ceilingLamp(-4.1, 6, -3, 5); ceilingLamp(-0.4, 6, -1, 7); ceilingLamp(2.9, 6, -0.5, 8);
  function lantern(x, y, z) {
    box(S, M.black, x - 0.07, y - 0.12, z, x + 0.07, y + 0.12, z + 0.03, { r: 0.01 });
    box(S, M.black, x - 0.015, y + 0.12, z, x + 0.015, y + 0.15, z + 0.14);
    cyl(S, M.black, x, y + 0.14, z + 0.14, 0.02, 0.11, 0.09, 4);
    cyl(S, M.lampGlow, x, y, z + 0.14, 0.06, 0.045, 0.19, 4);
    [-1, 1].forEach(a => [-1, 1].forEach(b => box(S, M.black, x + a * 0.045 - 0.006, y - 0.1, z + 0.14 + b * 0.045 - 0.006,
      x + a * 0.045 + 0.006, y + 0.1, z + 0.14 + b * 0.045 + 0.006)));
    box(S, M.black, x - 0.06, y - 0.12, z + 0.08, x + 0.06, y - 0.095, z + 0.2);
    light(lights.exterior, x, y, z + 0.35, 3, 6);
  }
  lantern(-1.85, 2.15, 3.1); lantern(0.95, 2.15, 3.1); lantern(6.32, 2.0, 4.5);
  cyl(S, M.lampGlow, -0.4, 3.02, 4.1, 0.09, 0.09, 0.02);
  light(lights.exterior, -0.4, 2.8, 4.1, 4, 6);

  /* ───────── 7. FURNISHINGS ───────── */
  const legs = (mat, x0, z0l, x1, z1l, y0, y1, s = 0.06) =>
    [[x0, z0l], [x1 - s, z0l], [x0, z1l - s], [x1 - s, z1l - s]].forEach(([x, z]) => box(S, mat, x, y0, z, x + s, y1, z + s, { r: 0.008 }));
  const table = (x0, z0t, x1, z1t, y, h, mat = M.furnWood) => {
    box(S, mat, x0, y + h - 0.05, z0t, x1, y + h, z1t, { r: 0.015 });
    legs(mat, x0 + 0.05, z0t + 0.05, x1 - 0.05, z1t - 0.05, y, y + h - 0.05);
    collide(x0, y, z0t, x1, y + h, z1t);
  };
  const picture = (x, y, z, w, h, ry, mat) => {
    const m = new THREE.Matrix4().makeRotationY(ry).setPosition(x, y, z);
    box(S, M.black, -w / 2, -h / 2, 0, w / 2, h / 2, 0.025, { m, r: 0.006 });
    box(S, M.linen, -w / 2 + 0.04, -h / 2 + 0.04, 0.02, w / 2 - 0.04, h / 2 - 0.04, 0.03, { m });
    box(S, mat, -w / 4, -h / 4, 0.026, w / 4, h / 4, 0.034, { m });
  };
  const shelving = (x0, z0s, x1, z1s, y, h, mat, books) => {
    legs(mat, x0, z0s, x1, z1s, y, y + h, 0.04);
    for (let k = 0; k < 5; k++) {
      const sy = y + 0.08 + k * (h - 0.12) / 4;
      box(S, mat, x0, sy, z0s, x1, sy + 0.035, z1s);
      if (books && k < 4) {
        const alongX = x1 - x0 > z1s - z0s, len = alongX ? x1 - x0 : z1s - z0s;
        for (let u = 0.08, i = 0; u < len - 0.12; i++) {
          const th = 0.03 + hash(i, k) * 0.035, ht = 0.2 + hash(i, k, 1) * 0.11;
          const mm = [M.red, M.navy, M.cardboard, M.shutter, M.linen][(i + k) % 5];
          if (alongX) box(S, mm, x0 + u, sy + 0.035, z0s + 0.06, x0 + u + th, sy + 0.035 + ht, z1s - 0.05);
          else box(S, mm, x0 + 0.06, sy + 0.035, z0s + u, x1 - 0.05, sy + 0.035 + ht, z0s + u + th);
          u += th + 0.006;
        }
      }
    }
    collide(x0, y, z0s, x1, y + h, z1s);
  };
  function bed(x0, z0b, x1, z1b, y, blanket) {           // headboard at x0
    solid(M.furnWood, x0, y, z0b, x0 + 0.09, y + 1.1, z1b, { r: 0.025 });
    box(S, M.furnWood, x0, y + 0.16, z0b, x1, y + 0.36, z1b, { r: 0.02 });
    legs(M.furnWood, x0, z0b, x1, z1b, y, y + 0.16, 0.08);
    box(S, M.linen, x0 + 0.09, y + 0.36, z0b + 0.04, x1 - 0.04, y + 0.6, z1b - 0.04, { r: 0.09 });
    box(S, blanket, x0 + 0.75, y + 0.52, z0b + 0.01, x1, y + 0.64, z1b - 0.01, { r: 0.05 });
    const n = z1b - z0b > 1.4 ? 2 : 1, pw = (z1b - z0b - 0.1) / n;
    for (let i = 0; i < n; i++) box(S, M.linen, x0 + 0.14, y + 0.58, z0b + 0.08 + i * pw, x0 + 0.55, y + 0.75, z0b + i * pw + pw - 0.02, { r: 0.08 });
    collide(x0, y, z0b, x1, y + 0.64, z1b);
  }

  // living room
  box(S, M.rug, -5.6, F1, -0.1, -3.0, F1 + 0.015, 2.1, { r: 0.006 });
  solid(M.sofa, -6.38, F1 + 0.08, 0, -5.4, F1 + 0.42, 2.3, { r: 0.07 });
  box(S, M.sofa, -6.38, F1 + 0.38, 0, -6.1, F1 + 0.88, 2.3, { r: 0.11 });
  [0, 2.08].forEach(z => box(S, M.sofa, -6.35, F1 + 0.3, z, -5.4, F1 + 0.66, z + 0.22, { r: 0.09 }));
  for (let i = 0; i < 3; i++) {
    box(S, M.sofa, -6.1, F1 + 0.41, 0.23 + i * 0.62, -5.42, F1 + 0.56, 0.83 + i * 0.62, { r: 0.065 });
    box(S, M.sofa, -6.17, F1 + 0.55, 0.24 + i * 0.62, -5.93, F1 + 0.98, 0.82 + i * 0.62, { r: 0.11 });
  }
  legs(M.black, -6.35, 0.03, -5.43, 2.27, F1, F1 + 0.08);
  table(-4.75, 0.45, -4.05, 1.65, F1, 0.43);
  solid(M.furnWood, -2.75, F1, -0.35, -2.29, F1 + 0.48, 1.25, { r: 0.015 });
  [-0.25, 0.5].forEach(z => {
    box(S, M.furnWood, -2.775, F1 + 0.06, z, -2.75, F1 + 0.42, z + 0.66, { r: 0.008 });
    box(S, M.brass, -2.8, F1 + 0.25, z + 0.28, -2.775, F1 + 0.27, z + 0.38);
  });
  box(S, M.black, -2.34, F1 + 0.72, -0.25, -2.27, F1 + 1.55, 1.15, { r: 0.012 });
  box(S, M.screen, -2.35, F1 + 0.75, -0.22, -2.34, F1 + 1.52, 1.12);
  shelving(-6.38, -0.42, -5.6, -0.08, F1, 2, M.trim, true);
  cyl(S, M.black, -6.05, F1 + 0.02, 2.65, 0.17, 0.19, 0.04); cyl(S, M.brass, -6.05, F1 + 0.75, 2.65, 0.015, 0.015, 1.5, 8);
  cyl(S, M.lampGlow, -6.05, F1 + 1.55, 2.65, 0.14, 0.22, 0.3, 24);
  light(lights.interior, -5.9, F1 + 1.5, 2.5, 2.5, 4);
  picture(-6.39, 2.3, 0.8, 1.1, 0.7, Math.PI / 2, M.navy);

  // kitchen: cabinets along rear-right and left walls, island
  function cabinets(x0, z0c, x1, z1c, face) {             // face: '+x' or '+z'
    solid(M.trim, x0, F1 + 0.1, z0c, x1, F1 + 0.88, z1c);
    box(S, M.black, x0 + 0.02, F1, z0c + 0.02, x1 - 0.05, F1 + 0.1, z1c - 0.05);
    box(S, M.concrete, x0, F1 + 0.88, z0c, x1 + (face === '+x' ? 0.03 : 0), F1 + 0.93, z1c + (face === '+z' ? 0.03 : 0), { r: 0.01 });
    const len = face === '+x' ? z1c - z0c : x1 - x0, n = Math.max(1, Math.round(len / 0.55)), s = len / n;
    for (let i = 0; i < n; i++) {
      if (face === '+x') {
        box(S, M.trim, x1, F1 + 0.14, z0c + i * s + 0.02, x1 + 0.02, F1 + 0.84, z0c + (i + 1) * s - 0.02, { r: 0.008 });
        box(S, M.black, x1 + 0.02, F1 + 0.72, z0c + i * s + s / 2 - 0.08, x1 + 0.045, F1 + 0.74, z0c + i * s + s / 2 + 0.08);
      } else {
        box(S, M.trim, x0 + i * s + 0.02, F1 + 0.14, z1c, x0 + (i + 1) * s - 0.02, F1 + 0.84, z1c + 0.02, { r: 0.008 });
        box(S, M.black, x0 + i * s + s / 2 - 0.08, F1 + 0.72, z1c + 0.02, x0 + i * s + s / 2 + 0.08, F1 + 0.74, z1c + 0.045);
      }
    }
  }
  cabinets(-6.38, -3.7, -5.76, -1.2, '+x');
  cabinets(-3.45, -4.88, -2.3, -4.28, '+z');
  // stove
  box(S, M.black, -6.3, F1 + 0.93, -3.0, -5.8, F1 + 0.945, -2.25);
  [[-6.17, -2.83], [-6.17, -2.43], [-5.93, -2.83], [-5.93, -2.43]].forEach(([x, z]) => cyl(S, M.steel, x, F1 + 0.95, z, 0.085, 0.085, 0.012, 20));
  box(S, M.steel, -6.38, F1 + 1.65, -3.05, -5.9, F1 + 1.82, -2.2, { r: 0.02 });
  box(S, M.steel, -6.38, F1 + 1.82, -2.77, -6.12, 3.15, -2.48);
  [[-3.7, -3.1], [-2.15, -1.2]].forEach(([a, b]) => {
    box(S, M.trim, -6.38, F1 + 1.45, a, -6.03, F1 + 2.25, b, { r: 0.012 });
    box(S, M.black, -6.03, F1 + 1.5, (a + b) / 2 - 0.01, -6.01, F1 + 1.7, (a + b) / 2 + 0.01);
  });
  // sink + tap
  box(S, M.steel, -3.2, F1 + 0.931, -4.8, -2.55, F1 + 0.94, -4.38, { r: 0.004 });
  cyl(S, M.steel, -2.87, F1 + 1.08, -4.8, 0.018, 0.018, 0.3, 10);
  beam(S, M.steel, [-2.87, F1 + 1.23, -4.8], [-2.87, F1 + 1.2, -4.58], 0.03, 0.03);
  // fridge
  solid(M.steel, -6.38, F1, -4.88, -5.65, F1 + 1.85, -4.0, { r: 0.035 });
  box(S, M.black, -5.655, F1 + 1.18, -4.86, -5.645, F1 + 1.2, -4.02);
  [[0.4, 1.1], [1.3, 1.7]].forEach(([a, b]) => box(S, M.black, -5.65, F1 + a, -4.14, -5.61, F1 + b, -4.11, { r: 0.008 }));
  // island and dining table
  solid(M.shutter, -4.95, F1, -3.3, -4.25, F1 + 0.88, -1.8, { r: 0.015 });
  box(S, M.concrete, -5.0, F1 + 0.88, -3.35, -4.05, F1 + 0.94, -1.75, { r: 0.012 });
  table(-3.45, -2.95, -2.6, -1.55, F1, 0.76);

  // foyer, mudroom / laundry
  table(-2.12, -1.0, -1.78, 0.1, F1, 0.8);
  picture(-2.12, 2.1, -0.45, 0.7, 0.9, Math.PI / 2, M.shutter);
  [[4.6, 5.3], [5.4, 6.1]].forEach(([a, b]) => {
    solid(M.white, a, F1, -4.88, b, F1 + 0.9, -4.2, { r: 0.04 });
    cyl(S, M.steel, (a + b) / 2, F1 + 0.45, -4.19, 0.23, 0.23, 0.04, 28, { rx: Math.PI / 2 });
    cyl(S, M.black, (a + b) / 2, F1 + 0.45, -4.165, 0.17, 0.17, 0.02, 28, { rx: Math.PI / 2 });
    box(S, M.black, a + 0.08, F1 + 0.76, -4.2, b - 0.08, F1 + 0.85, -4.19);
  });
  solid(M.furnWood, 5.9, F1 + 0.38, -3.6, 6.38, F1 + 0.46, -2.0, { r: 0.015 });
  legs(M.furnWood, 5.92, -3.58, 6.36, -2.02, F1, F1 + 0.38);
  box(S, M.furnWood, 6.36, F1 + 1.5, -3.6, 6.4, F1 + 1.66, -2.0);
  for (let z = -3.4; z < -2.1; z += 0.4) cyl(S, M.brass, 6.31, F1 + 1.56, z, 0.015, 0.015, 0.1, 8, { rz: Math.PI / 2 });

  // garage: workbench, pegboard, racks, bicycle, water heater
  table(3.6, -1.5, 5.4, -0.85, 0.05, 0.9);
  box(S, M.cardboard, 3.6, 1.15, -1.53, 5.4, 2.05, -1.5);
  [3.85, 4.15, 4.45].forEach(x => { box(S, M.steel, x, 1.35, -1.5, x + 0.04, 1.85, -1.47); box(S, M.red, x - 0.03, 1.3, -1.5, x + 0.07, 1.5, -1.45, { r: 0.012 }); });
  shelving(5.9, 0.2, 6.38, 2.2, 0.05, 1.9, M.steel, false);
  [0.4, 1.0, 1.6].forEach((z, i) => box(S, i % 2 ? M.blueBox : M.cardboard, 5.94, 0.64 + (i % 2) * 0.445, z, 6.34, 0.94 + (i % 2) * 0.445, z + 0.45, { r: 0.015 }));
  [0.3, 1.35].forEach(z => {
    const t = new THREE.TorusGeometry(0.32, 0.028, 10, 36); t.rotateY(Math.PI / 2); t.translate(1.78, 0.4, z); S.add(M.black, t);
  });
  [[0.4, 0.3, 0.72, 0.82], [0.72, 0.82, 0.4, 1.15], [0.4, 0.3, 0.4, 0.82], [0.82, 0.72, 0.75, 0.4], [0.4, 0.82, 0.9, 0.3], [0.82, 0.72, 0.92, 1.35]]
    .forEach(([ya, za, yb, zb]) => beam(S, M.red, [1.78, ya, za], [1.78, yb, zb], 0.035, 0.035));
  box(S, M.black, 1.72, 0.84, 0.66, 1.84, 0.9, 0.9, { r: 0.02 });
  collide(1.62, 0, -0.05, 1.95, 1.0, 1.7);
  cyl(S, M.white, 6.0, 0.8, -1.05, 0.3, 0.3, 1.5, 24); cyl(S, M.steel, 6.0, 2.3, -1.05, 0.06, 0.06, 1.5, 10);
  collide(5.7, 0, -1.35, 6.3, 1.55, -0.75);
  // three steps up to the mudroom door
  [[-1.53, -1.2, F1], [-1.2, -0.9, 0.31], [-0.9, -0.6, 0.18]].forEach(([a, b, t]) => box(W, M.furnWood, 1.85, 0.05, a, 2.95, t, b, { r: 0.012 }));

  // master bedroom
  box(S, M.rug, -5.4, F2, -0.3, -2.9, F2 + 0.015, 2.3);
  bed(-6.38, 0.1, -4.2, 1.95, F2, M.navy);
  [[-0.5, 0], [2.05, 2.55]].forEach(([a]) => {
    solid(M.furnWood, -6.38, F2, a, -5.9, F2 + 0.55, a + 0.5, { r: 0.015 });
    cyl(S, M.brass, -6.14, F2 + 0.68, a + 0.25, 0.02, 0.07, 0.26, 12);
    cyl(S, M.lampGlow, -6.14, F2 + 0.9, a + 0.25, 0.1, 0.16, 0.2, 20);
  });
  solid(M.furnWood, -3.9, F2, -1.12, -2.4, F2 + 0.9, -0.62, { r: 0.015 });
  for (let k = 0; k < 3; k++) box(S, M.brass, -3.3, F2 + 0.18 + k * 0.27, -0.62, -3.0, F2 + 0.2 + k * 0.27, -0.59);
  picture(-6.39, 5.1, 1.05, 1.2, 0.6, Math.PI / 2, M.shutter);

  // bathroom
  solid(M.white, -6.38, F2, -3.3, -5.6, F2 + 0.55, -1.3, { r: 0.12 });
  box(S, M.mirror, -6.28, F2 + 0.551, -3.2, -5.7, F2 + 0.556, -1.4);
  cyl(S, M.steel, -6.3, F2 + 0.75, -2.3, 0.02, 0.02, 0.25, 10);
  solid(M.white, -5.0, F2, -4.88, -4.55, F2 + 0.42, -4.3, { r: 0.14 });
  box(S, M.white, -5.02, F2 + 0.42, -4.88, -4.53, F2 + 0.82, -4.68, { r: 0.05 });
  solid(M.furnWood, -3.5, F2, -4.88, -2.4, F2 + 0.82, -4.35, { r: 0.015 });
  box(S, M.white, -3.54, F2 + 0.82, -4.9, -2.36, F2 + 0.88, -4.32, { r: 0.015 });
  cyl(S, M.white, -2.95, F2 + 0.93, -4.6, 0.22, 0.16, 0.1, 24);
  cyl(S, M.steel, -2.95, F2 + 1.0, -4.8, 0.015, 0.015, 0.24, 8);
  box(S, M.mirror, -3.4, F2 + 1.15, -4.9, -2.5, F2 + 2.0, -4.875);

  // second bedroom / office
  bed(2.2, 1.5, 4.25, 2.75, F2, M.rug);
  table(3.65, -2.2, 4.28, -0.6, F2, 0.75);
  box(S, M.black, 4.1, F2 + 0.9, -1.75, 4.14, F2 + 1.32, -1.05, { r: 0.008 });
  box(S, M.screen, 4.09, F2 + 0.92, -1.73, 4.1, F2 + 1.3, -1.07);
  box(S, M.black, 4.08, F2 + 0.75, -1.45, 4.16, F2 + 0.92, -1.35);
  box(S, M.black, 3.75, F2 + 0.751, -1.65, 3.92, F2 + 0.775, -1.15, { r: 0.006 });
  shelving(1.6, -1.4, 1.95, 0.4, F2, 1.8, M.furnWood, true);

  // upstairs hall
  table(-1.6, -1.9, -1.3, -0.8, F2, 0.78);
  picture(-1.62, 5.0, -1.35, 0.8, 0.6, Math.PI / 2, M.navy);

  /* ───────── 8. PICKABLE PROPS ───────── */
  function prop(name, x, y, z, ry, mass, build) {
    const g = new THREE.Group(), b = new Batch();
    build(b); b.build(g);
    g.position.set(x, y, z); g.rotation.y = ry; g.name = name;
    g.userData = { pickable: true, mass };
    root.add(g); pickables.push(g);
  }
  const chair = mat => b => {
    box(b, mat, -0.23, 0.43, -0.23, 0.23, 0.49, 0.23, { r: 0.02 });
    [[-0.21, -0.21], [0.17, -0.21], [-0.21, 0.17], [0.17, 0.17]].forEach(([x, z]) => box(b, M.furnWood, x, 0, z, x + 0.04, 0.43, z + 0.04));
    [-0.21, 0.17].forEach(x => box(b, M.furnWood, x, 0.49, -0.22, x + 0.04, 0.95, -0.18));
    box(b, mat, -0.21, 0.72, -0.22, 0.21, 0.94, -0.18, { r: 0.015 });
  };
  [[-3.65, -2.6, Math.PI / 2], [-3.65, -1.9, Math.PI / 2], [-2.55, -2.6, -Math.PI / 2], [-2.55, -1.9, -Math.PI / 2]]
    .forEach(([x, z, r], i) => prop(`diningChair${i}`, x, F1, z, r, 5, chair(M.furnWood)));
  prop('deskChair', 3.3, F2, -1.4, Math.PI / 2, 8, chair(M.sofa));
  prop('porchChair', -4.6, F1, 3.7, 0.3, 5, chair(M.trim));
  const crate = b => {
    box(b, M.fence, -0.24, 0.02, -0.24, 0.24, 0.42, 0.24);
    [-0.25, 0.21].forEach(x => [-0.25, 0.21].forEach(z => box(b, M.furnWood, x, 0, z, x + 0.04, 0.44, z + 0.04)));
    [0, 0.39].forEach(y => { box(b, M.furnWood, -0.26, y, 0.23, 0.26, y + 0.05, 0.26); box(b, M.furnWood, -0.26, y, -0.26, 0.26, y + 0.05, -0.23); });
  };
  prop('crateA', 5.6, 0.05, 3.5, 0.2, 7, crate);
  prop('crateB', 5.65, 0.49, 3.5, -0.3, 7, crate);
  [[4.9, 3.7, 0.5], [5.7, -0.2, -0.2], [2.4, 3.8, 0.1]].forEach(([x, z, r], i) => prop(`box${i}`, x, 0.05, z, r, 3, b => {
    box(b, M.cardboard, -0.25, 0, -0.2, 0.25, 0.36, 0.2, { r: 0.01 });
    box(b, M.linen, -0.04, 0.358, -0.201, 0.04, 0.364, 0.201);
  }));
  prop('extinguisher', 1.75, 0.05, -1.2, 0, 4, b => {
    cyl(b, M.red, 0, 0.23, 0, 0.09, 0.09, 0.46, 20); cyl(b, M.black, 0, 0.5, 0, 0.03, 0.04, 0.09, 10);
    box(b, M.black, -0.02, 0.53, -0.015, 0.11, 0.56, 0.015);
  });
  prop('toolbox', 4.9, 0.95, -1.15, 0.15, 4, b => {
    box(b, M.red, -0.23, 0, -0.11, 0.23, 0.2, 0.11, { r: 0.02 }); box(b, M.black, -0.12, 0.23, -0.015, 0.12, 0.26, 0.015);
    [-0.12, 0.1].forEach(x => box(b, M.black, x, 0.2, -0.015, x + 0.02, 0.24, 0.015));
  });
  prop('barrel', 2.0, 0.05, 2.9, 0, 15, b => {
    cyl(b, M.blueBox, 0, 0.42, 0, 0.27, 0.27, 0.84, 28);
    [0.02, 0.28, 0.56, 0.82].forEach(y => cyl(b, M.steel, 0, y, 0, 0.285, 0.285, 0.035, 28));
  });
  [[2.7, 2.6], [3.3, 2.4]].forEach(([x, z], i) => prop(`cone${i}`, x, 0.05, z, 0, 1, b => {
    box(b, M.black, -0.17, 0, -0.17, 0.17, 0.035, 0.17, { r: 0.01 });
    cyl(b, M.orange, 0, 0.29, 0, 0.025, 0.12, 0.52, 20); cyl(b, M.white, 0, 0.31, 0, 0.069, 0.087, 0.1, 20);
  }));
  [[4.6, -1.1, M.steel], [5.2, -1.2, M.white]].forEach(([x, z, m], i) => prop(`paintCan${i}`, x, 0.95, z, 0, 2, b => {
    cyl(b, m, 0, 0.1, 0, 0.085, 0.085, 0.2, 20); cyl(b, M.steel, 0, 0.205, 0, 0.09, 0.09, 0.012, 20);
  }));
  [[-4.35, 0.85], [-2.9, -2.2], [3.9, -0.8]].forEach(([x, z], i) => prop(`mug${i}`, x, [F1 + 0.43, F1 + 0.76, F2 + 0.75][i], z, i, 0.3, b => {
    cyl(b, M.white, 0, 0.05, 0, 0.04, 0.035, 0.1, 16);
    const h = new THREE.TorusGeometry(0.028, 0.007, 8, 16); h.translate(0.047, 0.052, 0); b.add(M.white, h);
  }));
  [-3.0, -2.45].forEach((z, i) => prop(`stool${i}`, -3.85, F1, z, 0, 4, b => {
    cyl(b, M.furnWood, 0, 0.64, 0, 0.17, 0.17, 0.05, 24);
    [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([a, c]) => beam(b, M.black, [a * 0.09, 0.62, c * 0.09], [a * 0.15, 0, c * 0.15], 0.03, 0.03));
  }));
  [[-6.2, 0.35, M.rug], [-6.2, 1.9, M.linen]].forEach(([x, z, m], i) => prop(`cushion${i}`, x + 0.35, F1 + 0.56, z, 0.2, 0.5,
    b => box(b, m, -0.2, 0, -0.18, 0.2, 0.14, 0.18, { r: 0.07 })));
  prop('laundryBasket', 3.6, F1, -4.4, 0, 2, b => {
    cyl(b, M.linen, 0, 0.22, 0, 0.27, 0.21, 0.44, 20); cyl(b, M.navy, 0, 0.45, 0, 0.23, 0.23, 0.06, 20);
  });
  prop('porchPlanter', -2.15, F1, 4.3, 0, 8, b => {
    cyl(b, M.pot, 0, 0.18, 0, 0.19, 0.13, 0.36, 20);
    const s = new THREE.IcosahedronGeometry(0.2, 2); s.translate(0, 0.5, 0); b.add(M.grass, s);
  });

  /* ───────── 9. SITE AND LANDSCAPE ───────── */
  if (site) buildSite();
  function buildSite() {
    // lawn, road, curb, walks, driveway
    box(W, M.grass, -12, -0.12, -10, 12, 0, 11.75);
    box(W, M.asphalt, -12, -0.14, 11.95, 12, -0.02, 17);
    box(W, M.concrete, -12, -0.12, 11.75, 12, 0.09, 11.97, { r: 0.03 });
    box(W, M.concrete, -12, -0.05, 9.35, 12, 0.03, 10.65);
    box(W, M.concrete, -0.75, -0.05, 5.7, 0.7, 0.026, 9.35);
    box(W, M.concrete, 1.75, -0.05, 4.55, 6.15, 0.045, 11.75);
    // rear patio and steps
    box(W, M.concrete, -5.6, 0, -6.2, -3.2, F1, -5.1, { r: 0.015 });
    box(W, M.concrete, -5.6, 0, -6.55, -3.2, 0.3, -6.2, { r: 0.012 });
    box(W, M.concrete, -5.6, 0, -6.9, -3.2, 0.15, -6.55, { r: 0.012 });
    // privacy fences
    const fence = (x0, z0f, x1, z1f) => {
      const len = Math.hypot(x1 - x0, z1f - z0f), n = Math.round(len / 0.16), ry = -Math.atan2(z1f - z0f, x1 - x0);
      for (let i = 0; i < n; i++) {
        const t = (i + 0.5) / n;
        const m = new THREE.Matrix4().makeRotationY(ry).setPosition(x0 + (x1 - x0) * t, 0, z0f + (z1f - z0f) * t);
        box(S, M.fence, -0.072, 0.05, -0.012, 0.072, 1.78 + hash(i, 4) * 0.035, 0.012, { m, r: 0.008 });
        if (i % 14 === 0) box(S, M.fence, -0.06, 0, -0.1, 0.06, 1.9, -0.01, { m, r: 0.012 });
      }
      [0.35, 1.55].forEach(y => beam(S, M.fence, [x0, y, z0f], [x1, y, z1f], 0.05, 0.09));
      collide(Math.min(x0, x1) - 0.08, 0, Math.min(z0f, z1f) - 0.08, Math.max(x0, x1) + 0.08, 1.9, Math.max(z0f, z1f) + 0.08);
    };
    fence(-11, 0, -6.68, 0); fence(-11, -9, -11, 0); fence(-11, -9, 11, -9); fence(11, -9, 11, -0.5); fence(6.68, -0.5, 11, -0.5);
    // mailbox
    solid(M.trim, 6.55, 0, 11.05, 6.67, 1.08, 11.17, { r: 0.015 });
    box(S, M.trim, 6.57, 0.95, 10.95, 6.65, 1.03, 11.45);
    box(S, M.blueBox, 6.48, 1.08, 10.88, 6.74, 1.24, 11.42, { r: 0.012 });
    cyl(S, M.blueBox, 6.61, 1.24, 11.15, 0.13, 0.13, 0.54, 28, { rx: Math.PI / 2 });
    box(S, M.red, 6.745, 1.2, 11.0, 6.76, 1.45, 11.03); box(S, M.red, 6.745, 1.39, 11.03, 6.76, 1.45, 11.12);
    // AC condenser, electric meter, hose bib (left side)
    solid(M.steel, -7.55, 0.06, -4.2, -6.75, 0.86, -3.4, { r: 0.05 });
    for (let y = 0.15; y < 0.8; y += 0.06) box(S, M.black, -7.565, y, -4.12, -7.55, y + 0.022, -3.48);
    cyl(S, M.black, -7.15, 0.875, -3.8, 0.3, 0.3, 0.03, 28);
    box(S, M.steel, -6.74, 1.2, -1.1, -6.6, 1.65, -0.8, { r: 0.02 });
    cyl(S, M.glass, -6.76, 1.47, -0.95, 0.1, 0.1, 0.08, 20, { rz: Math.PI / 2 });
    cyl(S, M.brass, -6.65, 0.65, 2.5, 0.025, 0.025, 0.1, 10, { rz: Math.PI / 2 });
    // planting beds
    [[-4.7, 5.75, 1.85, 0.65], [-2.4, 5.7, 0.95, 0.55]].forEach(([x, z, rx, rz]) => {
      const g = new THREE.CylinderGeometry(1, 1.05, 0.07, 36); g.scale(rx, 1, rz); g.translate(x, 0.025, z); S.add(M.mulch, g);
    });
    // neighbouring house (backdrop only)
    solid(SD, 13, 0, -4, 19, 5, 3);
    roofSlab(S, M, [[12.7, 5, 3.4], [16, 7.4, 3.4], [16, 7.4, -4.4], [12.7, 5, -4.4]]);
    roofSlab(S, M, [[19.3, 5, 3.4], [16, 7.4, 3.4], [16, 7.4, -4.4], [19.3, 5, -4.4]]);
    const s = new THREE.Shape([new THREE.Vector2(13, 5), new THREE.Vector2(19, 5), new THREE.Vector2(16, 7.2)]);
    const gg = new THREE.ExtrudeGeometry(s, { depth: 0.1, bevelEnabled: false }); gg.translate(0, 0, 2.9); S.add(SD, gg);
    [1.5, 3.8].forEach(y => { box(S, M.trim, 14, y - 0.08, 3, 15.1, y + 1.08, 3.05); box(S, M.black, 14.08, y, 3.04, 15.02, y + 1, 3.07); });
    buildPlants();
  }

  function buildPlants() {
    const c = Object.assign(document.createElement('canvas'), { width: 256, height: 256 }), x = c.getContext('2d');
    for (let i = 0; i < 90; i++) {
      const a = hash(i, 1) * 6.283, r = Math.sqrt(hash(i, 2)) * 100, v = 160 + hash(i, 3) * 95;
      x.save(); x.translate(128 + Math.cos(a) * r, 128 + Math.sin(a) * r); x.rotate(hash(i, 4) * 6.283);
      x.fillStyle = `rgb(${v},${v},${v})`; x.beginPath(); x.ellipse(0, 0, 22, 11, 0, 0, 6.283); x.fill();
      x.strokeStyle = 'rgba(80,80,80,.6)'; x.beginPath(); x.moveTo(-20, 0); x.lineTo(20, 0); x.stroke(); x.restore();
    }
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
    const leafMat = new THREE.MeshStandardMaterial({ map: tex, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.75 });
    const quad = new THREE.PlaneGeometry(1, 1), d = new THREE.Object3D(), col = new THREE.Color();
    function foliage(px, py, pz, rx, ry, rz, n, leaf, color, seed) {
      const mesh = new THREE.InstancedMesh(quad, leafMat, n);
      for (let i = 0; i < n; i++) {
        const th = hash(i, 1, seed) * 6.283, ph = Math.acos(2 * hash(i, 2, seed) - 1), r = 0.6 + hash(i, 3, seed) * 0.45;
        d.position.set(px + Math.sin(ph) * Math.cos(th) * rx * r, py + Math.cos(ph) * ry * r, pz + Math.sin(ph) * Math.sin(th) * rz * r);
        d.rotation.set(hash(i, 4, seed) * 3 - 1.5, hash(i, 5, seed) * 6.28, hash(i, 6, seed) * 3);
        d.scale.setScalar(leaf * (0.7 + hash(i, 7, seed) * 0.6)); d.updateMatrix();
        mesh.setMatrixAt(i, d.matrix);
        mesh.setColorAt(i, col.set(color).offsetHSL((hash(i, 8, seed) - 0.5) * 0.04, 0, (hash(i, 9, seed) - 0.5) * 0.12));
      }
      mesh.castShadow = mesh.receiveShadow = true; mesh.raycast = () => {};
      root.add(mesh);
    }
    const G = 0x4d6b33, R = 0x6e3b2e;
    [[-5.9, 5.75, 0.65, 0.5, G], [-4.9, 6.0, 0.45, 0.25, R], [-4.3, 5.65, 0.55, 0.42, G], [-3.6, 6.05, 0.5, 0.25, R],
      [-2.9, 5.6, 0.45, 0.35, G], [-2.3, 5.85, 0.42, 0.28, 0x5d7350], [-1.75, 5.55, 0.4, 0.42, G], [6.8, 5.0, 0.55, 0.55, G]]
      .forEach(([px, pz, r, h, color], i) => {
        foliage(px, h * 0.8, pz, r, h, r, 420, 0.16, color, i + 10);
        collide(px - r * 0.6, 0, pz - r * 0.6, px + r * 0.6, h * 1.6, pz + r * 0.6);
      });
    for (let k = 0; k < 5; k++)                                 // conical shrub by the garage
      foliage(1.45, 0.25 + k * 0.24, 5.15, 0.38 - k * 0.062, 0.2, 0.38 - k * 0.062, 230, 0.13, 0x456330, 30 + k);
    collide(1.15, 0, 4.85, 1.75, 1.5, 5.45);
    [[-12.5, -6, 6.5], [-8, -12, 6], [3, -13, 5.5], [9.5, -7, 6.8], [11.5, -11, 7]].forEach(([px, pz, h], i) => {
      solid(M.bark, px - 0.18, 0, pz - 0.18, px + 0.18, h * 0.6, pz + 0.18, { r: 0.12 });
      for (let k = 0; k < 6; k++) {
        const ox = (hash(k, i, 1) - 0.5) * 2.6, oz = (hash(k, i, 2) - 0.5) * 2.6, oy = h * 0.72 + (hash(k, i, 3) - 0.4) * 2.2;
        beam(S, M.bark, [px, h * 0.5, pz], [px + ox, oy, pz + oz], 0.09, 0.09);
        foliage(px + ox, oy, pz + oz, 1.4, 1.15, 1.4, 380, 0.36, 0x567535, 50 + i * 7 + k);
      }
    });
    // instanced grass blades
    const blade = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(-0.009, 0, 0), new THREE.Vector3(0.009, 0, 0), new THREE.Vector3(0.004, 0.075, 0.012)]);
    blade.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0], 3));
    const N = 26000, grass = new THREE.InstancedMesh(blade, std(0xffffff, 0.9, 0, { side: THREE.DoubleSide }), N);
    const blocked = [[-6.7, -5.2, 6.7, 5.1], [-1.45, 5, 1.25, 5.75], [-0.78, 5.6, 0.73, 9.4], [1.72, 4.4, 6.18, 11.8],
      [-12, 9.33, 12, 10.67], [-6.55, 5.2, -1.5, 6.3]];
    let n = 0;
    for (let i = 0; n < N && i < N * 3; i++) {
      const px = -11 + hash(i, 71) * 22, pz = -7 + hash(i, 72) * 18.7;
      if (blocked.some(([a, b, e, f]) => px > a && px < e && pz > b && pz < f)) continue;
      d.position.set(px, 0, pz); d.rotation.set(0, hash(i, 73) * 6.28, 0); d.scale.setScalar(0.6 + hash(i, 74) * 0.7); d.updateMatrix();
      grass.setMatrixAt(n, d.matrix);
      grass.setColorAt(n, col.setHSL(0.23 + hash(i, 75) * 0.04, 0.4, 0.24 + hash(i, 76) * 0.1));
      n++;
    }
    grass.count = n; grass.receiveShadow = true; grass.raycast = () => {};
    root.add(grass);
  }

  /* ───────── 10. FINALIZE + API ───────── */
  S.build(root);
  walkables.push(...W.build(root, { walkable: true }));

  function updateColliders() {
    root.updateMatrixWorld(true);
    colliders.length = 0;
    local.forEach(b => colliders.push(b.clone().applyMatrix4(root.matrixWorld)));
    doors.forEach(d => { d.refresh(); colliders.push(d.collider); });
  }
  updateColliders();

  const ray = new THREE.Raycaster(), centre = new THREE.Vector2();
  function getTargetDoor(camera, reach = 2.6) {
    ray.setFromCamera(centre, camera); ray.far = reach;
    let o = ray.intersectObject(root, true)[0]?.object;
    while (o && o !== root) {
      if (o.userData.interactive === 'door') return o.userData.door;
      o = o.parent;
    }
    return null;
  }

  function setTimeOfDay(hour) {
    const ss = THREE.MathUtils.smoothstep;
    const night = THREE.MathUtils.clamp(1 - ss(hour, 5.5, 7.5) + ss(hour, 17.5, 19.5), 0, 1);
    lights.interior.children.forEach(l => { l.intensity = l.userData.base * (0.35 + 0.65 * night); });
    lights.exterior.children.forEach(l => { l.intensity = l.userData.base * night; l.visible = night > 0.01; });
    M.lampGlow.emissiveIntensity = 0.15 + night * 2.2;
    M.screen.emissiveIntensity = 0.3 + night * 0.7;
  }
  setTimeOfDay(14);

  return {
    group: root, colliders, walkables, doors, pickables, lights, materials: M,
    update: dt => doors.forEach(d => d.update(dt)),
    getTargetDoor,
    interact(camera) { const d = getTargetDoor(camera); d?.toggle(); return !!d; },
    setTimeOfDay, updateColliders,
  };
}