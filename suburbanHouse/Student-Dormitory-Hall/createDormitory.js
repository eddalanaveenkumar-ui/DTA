// createDormitory.js — Three.js r160+ procedural, enterable collegiate dormitory
// Units: metres. Origin: ground level at the centre of the main block. Front faces +Z.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/* ───────────────────────── Dimensions ───────────────────────── */
const HW = 18, HD = 7;            // main block half width / half depth
const PW = 5, PZ = 8.2;           // pavilion half width / front face
const T = 0.35;                   // exterior wall thickness
const FH = 3.4, BASE = 0.15, FLOORS = 4;
const EAVE = BASE + FH * FLOORS;  // 13.75
const L = i => BASE + i * FH;

/* ───────────────────────── Textures ───────────────────────── */
function rng(seed) {
  return () => (seed = (seed * 16807) % 2147483647) / 2147483647;
}

function canvas(size, fill) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  g.fillStyle = fill;
  g.fillRect(0, 0, size, size);
  return [c, g];
}

function speckle(g, size, n, alpha, r, max = 3) {
  for (let i = 0; i < n; i++) {
    const v = r() > 0.5 ? 255 : 0;
    g.fillStyle = `rgba(${v},${v},${v},${r() * alpha})`;
    const s = 1 + r() * max;
    g.fillRect(r() * size, r() * size, s, s);
  }
}

// Sobel filter: height canvas -> tangent-space normal map
function normalFromHeight(src, strength) {
  const s = src.width;
  const h = src.getContext('2d').getImageData(0, 0, s, s).data;
  const [out, g] = canvas(s, '#8080ff');
  const img = g.createImageData(s, s);
  const at = (x, y) => h[(((y + s) % s) * s + ((x + s) % s)) * 4] / 255;
  for (let y = 0; y < s; y++) {
    for (let x = 0; x < s; x++) {
      const dx = (at(x - 1, y) - at(x + 1, y)) * strength;
      const dy = (at(x, y + 1) - at(x, y - 1)) * strength;
      const len = Math.hypot(dx, dy, 1), i = (y * s + x) * 4;
      img.data[i] = (dx / len * 0.5 + 0.5) * 255;
      img.data[i + 1] = (dy / len * 0.5 + 0.5) * 255;
      img.data[i + 2] = (1 / len * 0.5 + 0.5) * 255;
      img.data[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  return out;
}

function texture(c, srgb = false) {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// draw(colorCtx, heightCtx, roughCtx, size, random)
function pbr({ size = 512, base, rough = 0.8, metal = 0, tile = 1, bump = 2, draw, seed = 7 }) {
  const r = rng(seed);
  const [cc, cg] = canvas(size, base);
  const [hc, hg] = canvas(size, '#808080');
  const rv = Math.round(rough * 255);
  const [rc, rg] = canvas(size, `rgb(${rv},${rv},${rv})`);
  draw?.(cg, hg, rg, size, r);
  speckle(cg, size, size * 6, 0.09, r);
  speckle(hg, size, size * 5, 0.1, r, 2);
  speckle(rg, size, size * 2, 0.15, r);
  const m = new THREE.MeshStandardMaterial({
    map: texture(cc, true),
    normalMap: texture(normalFromHeight(hc, bump)),
    roughnessMap: texture(rc), roughness: 1, metalness: 0,
  });
  if (metal) {
    const v = Math.round(metal * 255);
    const [mc, mg] = canvas(256, `rgb(${v},${v},${v})`);
    speckle(mg, 256, 1200, 0.35, r, 6);
    m.metalnessMap = texture(mc);
    m.metalness = 1;
  }
  m.userData.tile = tile; // metres covered by one texture repeat
  return m;
}

function masonry({ rows, cols, colors, joint, gap, jitter = 1 }) {
  return (c, h, ro, s, r) => {
    c.fillStyle = joint; c.fillRect(0, 0, s, s);
    h.fillStyle = '#303030'; h.fillRect(0, 0, s, s);
    const bw = s / cols, bh = s / rows;
    for (let y = 0; y < rows; y++) {
      for (let x = -1; x < cols; x++) {
        const px = x * bw + (y % 2) * bw / 2;
        const color = colors[Math.floor(r() * colors.length)];
        const lift = 140 + r() * 50 * jitter;
        // draw wrapped copy so the texture tiles seamlessly
        for (const ox of x === -1 ? [px, px + s] : [px]) {
          c.fillStyle = color;
          c.fillRect(ox + gap, y * bh + gap, bw - gap * 2, bh - gap * 2);
          h.fillStyle = `rgb(${lift},${lift},${lift})`;
          h.fillRect(ox + gap, y * bh + gap, bw - gap * 2, bh - gap * 2);
        }
      }
    }
    // rain streaks and grime
    for (let i = 0; i < 60; i++) {
      c.fillStyle = `rgba(30,20,15,${r() * 0.05})`;
      c.fillRect(r() * s, r() * s, 3 + r() * 14, 40 + r() * 160);
    }
  };
}

function planks(colors) {
  return (c, h, ro, s, r) => {
    const n = 10, w = s / n;
    for (let i = 0; i < n; i++) {
      c.fillStyle = colors[Math.floor(r() * colors.length)];
      c.fillRect(i * w, 0, w, s);
      h.fillStyle = '#333'; h.fillRect(i * w, 0, 2, s);
      const cut = r() * s;
      h.fillRect(i * w, cut, w, 2);
      c.fillStyle = 'rgba(40,20,5,0.5)'; c.fillRect(i * w, cut, w, 2);
      for (let k = 0; k < 25; k++) {
        c.fillStyle = `rgba(60,30,10,${r() * 0.18})`;
        c.fillRect(i * w + r() * w, r() * s, 1, 30 + r() * 120);
      }
    }
  };
}

function makeMaterials() {
  const M = {
    brick: pbr({ size: 1024, base: '#9a4e3c', tile: 1.8, bump: 3, rough: 0.9,
      draw: masonry({ rows: 24, cols: 8, gap: 2.5, joint: '#b7a795',
        colors: ['#9b4a37', '#a5543e', '#8c4031', '#a95d45', '#94503f', '#7f3a2e'] }) }),
    stone: pbr({ base: '#d8cfbd', tile: 1.6, rough: 0.82,
      draw: masonry({ rows: 4, cols: 2, gap: 2, joint: '#a89f90', jitter: 0.3,
        colors: ['#d9d0bd', '#d2c8b5', '#ddd5c4'] }) }),
    slate: pbr({ base: '#4b5058', tile: 2.2, rough: 0.65, bump: 4,
      draw: masonry({ rows: 10, cols: 8, gap: 2, joint: '#23262b',
        colors: ['#4b5058', '#555a62', '#434850', '#5b5f66', '#484c55'] }) }),
    trim: pbr({ base: '#eeeae0', tile: 1, rough: 0.55, bump: 0.6 }),
    plaster: pbr({ base: '#e6dfd0', tile: 2, rough: 0.93, bump: 1 }),
    wood: pbr({ base: '#9a6b42', tile: 1.6, rough: 0.48,
      draw: planks(['#9a6b42', '#a8774b', '#8c5f3a', '#b08254']) }),
    oak: pbr({ base: '#7a4c2b', tile: 1.2, rough: 0.55,
      draw: planks(['#7a4c2b', '#805230', '#714526']) }),
    tileFloor: pbr({ base: '#c9c3b4', tile: 1.2, rough: 0.3,
      draw: masonry({ rows: 4, cols: 4, gap: 2, joint: '#8d877b', jitter: 0.2,
        colors: ['#cbc5b6', '#bdb6a6', '#d2ccbe'] }) }),
    paving: pbr({ base: '#c3bcae', tile: 2, rough: 0.9,
      draw: masonry({ rows: 6, cols: 4, gap: 2, joint: '#8e877a',
        colors: ['#c6bfb1', '#bab3a5', '#cec7b9'] }) }),
    metal: pbr({ base: '#3b4044', tile: 1, rough: 0.42, metal: 0.85 }),
    brass: pbr({ base: '#b79249', tile: 1, rough: 0.32, metal: 0.95 }),
    fabric: pbr({ base: '#2f5275', tile: 0.6, rough: 0.95 }),
    red: pbr({ base: '#b02820', tile: 0.6, rough: 0.5 }),
    linen: pbr({ base: '#e9e6df', tile: 0.8, rough: 0.95 }),
    leaf: pbr({ base: '#4f7a34', tile: 0.8, rough: 0.9, bump: 5,
      draw: (c, h, ro, s, r) => {
        for (let i = 0; i < 2600; i++) {
          const x = r() * s, y = r() * s, v = r();
          c.fillStyle = `hsl(${85 + v * 30},45%,${18 + r() * 30}%)`;
          c.beginPath(); c.ellipse(x, y, 9, 4, r() * 6.3, 0, 6.3); c.fill();
          h.fillStyle = `rgb(${v * 255},${v * 255},${v * 255})`;
          h.fillRect(x, y, 8, 5);
        }
      } }),
  };
  M.glass = new THREE.MeshPhysicalMaterial({
    color: 0x9fb8c8, roughness: 0.04, metalness: 0.1, transparent: true,
    opacity: 0.28, side: THREE.DoubleSide, depthWrite: false, clearcoat: 1,
  });
  M.panel = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff1d6, emissiveIntensity: 1 });
  M.lamp = new THREE.MeshStandardMaterial({ color: 0xfff4d8, emissive: 0xffc870, emissiveIntensity: 0.2 });
  M.screen = new THREE.MeshStandardMaterial({ color: 0x0b1420, emissive: 0x4a8fd0, emissiveIntensity: 0.8 });
  return M;
}

/* ───────────────────────── Geometry batching ───────────────────────── */
// World-space box-projected UVs keep brick courses continuous across wall pieces
function worldUV(geo, tile) {
  const p = geo.attributes.position, n = geo.attributes.normal, uv = geo.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
    let u = p.getX(i), v = p.getY(i);
    if (ax > ay && ax > az) u = p.getZ(i);
    else if (ay > az) v = p.getZ(i);
    uv.setXY(i, u / tile, v / tile);
  }
}

class Batch {
  constructor() { this.map = new Map(); }
  add(mat, geo, keepUV = false) {
    if (geo.index) geo = geo.toNonIndexed();
    if (!keepUV) worldUV(geo, mat.userData.tile || 1);
    if (!this.map.has(mat)) this.map.set(mat, []);
    this.map.get(mat).push(geo);
  }
  box(mat, w, h, d, x, y, z, ry = 0, rz = 0, rx = 0) {
    const g = new THREE.BoxGeometry(w, h, d);
    g.applyMatrix4(new THREE.Matrix4().compose(
      new THREE.Vector3(x, y, z),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)),
      new THREE.Vector3(1, 1, 1)));
    this.add(mat, g);
  }
  cyl(mat, r1, r2, h, x, y, z, seg = 12, rz = 0, rx = 0) {
    const g = new THREE.CylinderGeometry(r1, r2, h, seg);
    g.rotateX(rx); g.rotateZ(rz); g.translate(x, y, z);
    this.add(mat, g);
  }
  build(parent) {
    const meshes = [];
    for (const [mat, list] of this.map) {
      const mesh = new THREE.Mesh(mergeGeometries(list, false), mat);
      mesh.castShadow = !mat.transparent && mat !== M_REF.panel;
      mesh.receiveShadow = true;
      parent.add(mesh);
      meshes.push(mesh);
      list.forEach(g => g.dispose());
    }
    return meshes;
  }
}
let M_REF;

/* ═════════════════════════ MAIN FACTORY ═════════════════════════ */
export function createBuilding(scene, materials = {}, options = {}) {
  const M = M_REF = { ...makeMaterials(), ...materials };
  const root = new THREE.Group(); root.name = 'DormitoryHall';
  const structure = new THREE.Group(), furnishings = new THREE.Group(), propGroup = new THREE.Group();
  root.add(structure, furnishings, propGroup);

  const S = new Batch();   // architecture
  const F = new Batch();   // furniture + site detail
  const W = new Batch();   // walkable surfaces
  const colliders = [], doors = [], pickables = [], fixtures = [];

  const solid = (x0, x1, y0, y1, z0, z1) => {
    const b = new THREE.Box3(new THREE.Vector3(x0, y0, z0), new THREE.Vector3(x1, y1, z1));
    colliders.push(b);
    return b;
  };

  /* Wall with rectangular openings. axis 'x' runs along X at z=at; 'z' runs along Z at x=at.
     holes: {c: centre along wall, w, b: absolute bottom, h} */
  function wall(axis, at, from, to, y0, y1, t, holes, layers) {
    const ys = [...new Set([y0, y1, ...holes.flatMap(o => [o.b, o.b + o.h])])]
      .filter(v => v >= y0 && v <= y1).sort((a, b) => a - b);
    for (let i = 0; i < ys.length - 1; i++) {
      const a = ys[i], b = ys[i + 1], mid = (a + b) / 2;
      const cut = holes.filter(o => mid > o.b && mid < o.b + o.h).sort((p, q) => p.c - q.c);
      let u = from;
      const piece = (u0, u1) => {
        if (u1 - u0 < 0.01) return;
        const len = u1 - u0, c = (u0 + u1) / 2;
        for (const [mat, off, th] of layers) {
          if (axis === 'x') S.box(mat, len, b - a, th, c, mid, at + off);
          else S.box(mat, th, b - a, len, at + off, mid, c);
        }
        if (axis === 'x') solid(u0, u1, a, b, at - t / 2, at + t / 2);
        else solid(at - t / 2, at + t / 2, a, b, u0, u1);
      };
      for (const o of cut) { piece(u, o.c - o.w / 2); u = o.c + o.w / 2; }
      piece(u, to);
    }
  }
  const outer = s => [[M.brick, s * 0.055, 0.24], [M.plaster, -s * 0.12, 0.11]];
  const inner = t => [[M.plaster, 0, t]];

  /* Sash window: frame, muntins, glass, stone sill, flat-arch lintel with keystone */
  function sash(x, y, z, ry, w, h) {
    const base = new THREE.Matrix4().makeRotationY(ry).setPosition(x, y, z);
    const part = (mat, sx, sy, sz, px, py, pz) => {
      const g = new THREE.BoxGeometry(sx, sy, sz);
      g.translate(px, py, pz); g.applyMatrix4(base); S.add(mat, g);
    };
    // local origin = opening centre on the outer wall face; +z is outward
    for (const s of [-1, 1]) {
      part(M.trim, 0.09, h, 0.14, s * (w / 2 - 0.045), 0, -0.1);
      part(M.trim, w - 0.18, 0.09, 0.14, 0, s * (h / 2 - 0.045), -0.1);
      part(M.trim, 0.025, h - 0.18, 0.04, s * w / 6, 0, -0.11);
      part(M.trim, w - 0.18, 0.025, 0.04, 0, s * h / 4, -0.11);
    }
    part(M.trim, w - 0.18, 0.07, 0.07, 0, 0, -0.09);
    part(M.glass, w - 0.16, h - 0.16, 0.012, 0, 0, -0.13);
    part(M.stone, w + 0.3, 0.12, 0.28, 0, -h / 2 - 0.06, 0.04);
    part(M.stone, w + 0.28, 0.24, 0.07, 0, h / 2 + 0.12, 0.02);
    part(M.stone, 0.18, 0.34, 0.11, 0, h / 2 + 0.15, 0.03);
    part(M.trim, w + 0.1, 0.07, 0.2, 0, -h / 2 + 0.03, -0.3); // interior stool
  }

  // Declare windows once: creates the wall hole, sash and a glass collider
  function windows(list, axis, face, sign) {
    const ry = axis === 'x' ? (sign > 0 ? 0 : Math.PI) : sign * Math.PI / 2;
    return list.map(o => {
      const y = o.b + o.h / 2;
      if (axis === 'x') {
        sash(o.c, y, face, ry, o.w, o.h);
        solid(o.c - o.w / 2, o.c + o.w / 2, o.b, o.b + o.h, face - sign * 0.16, face - sign * 0.1);
      } else {
        sash(face, y, o.c, ry, o.w, o.h);
        const a = face - sign * 0.16, b = face - sign * 0.1;
        solid(Math.min(a, b), Math.max(a, b), o.b, o.b + o.h, o.c - o.w / 2, o.c + o.w / 2);
      }
      return o;
    });
  }

  /* ───── Exterior shell ───── */
  const roomW = (HW - T - PW) / 3;
  const wingCentres = [];
  for (const s of [-1, 1]) for (let k = 0; k < 3; k++) {
    const mid = s * (PW + roomW * (k + 0.5));
    wingCentres.push(mid - 1, mid + 1);
  }
  const winRow = (cs, w = 1.15, h = 1.9, floors = [0, 1, 2, 3]) =>
    floors.flatMap(i => cs.map(c => ({ c, w, h, b: L(i) + 0.85 })));

  // front wings
  for (const s of [-1, 1]) {
    const cs = wingCentres.filter(c => Math.sign(c) === s);
    wall('x', HD - T / 2, s < 0 ? -HW : PW, s < 0 ? -PW : HW, 0, EAVE, T,
      windows(winRow(cs), 'x', HD, 1), outer(1));
    // pavilion return walls
    wall('z', s * (PW - T / 2), HD - T, PZ - T, 0, EAVE, T, [], outer(s));
  }
  // pavilion front with entrance
  const frontHoles = windows([...winRow([-2.85, 0, 2.85], 1.25, 2.1, [1, 2, 3]),
    ...winRow([-3.3, 3.3], 1.2, 1.9, [0])], 'x', PZ, 1);
  frontHoles.push({ c: 0, w: 2.2, b: 0, h: BASE + 2.65 });
  wall('x', PZ - T / 2, -PW, PW, 0, EAVE, T, frontHoles, outer(1));
  // rear
  const rear = winRow(wingCentres);
  for (let i = 0; i < 3; i++) for (const c of [-1.25, 1.25]) rear.push({ c, w: 1.1, h: 1.5, b: L(i) + 2.6 });
  for (let i = 1; i < 4; i++) for (const c of [-3.75, 3.75]) rear.push({ c, w: 1.1, h: 1.9, b: L(i) + 0.85 });
  const rearHoles = windows(rear, 'x', -HD, -1);
  rearHoles.push({ c: 3.75, w: 1.2, b: 0, h: BASE + 2.45 });
  wall('x', -HD + T / 2, -HW, HW, 0, EAVE, T, rearHoles, outer(-1));
  // gable ends
  for (const s of [-1, 1]) {
    wall('z', s * (HW - T / 2), -HD + T, HD - T, 0, EAVE, T,
      windows([...winRow([-3.9, 3.9]), ...winRow([0], 1.0)], 'z', s * HW, s), outer(s));
  }

  /* ───── Stone plinth, string course, quoins, cornice, dentils ───── */
  function band(y, h, out, mat) {
    const d = out + 0.04;
    const run = (x0, x1, z) => S.box(mat, x1 - x0, h, d, (x0 + x1) / 2, y, z);
    const gap = y < 2.9;
    run(-HW - out, -PW, HD + d / 2 - 0.03);
    run(PW, HW + out, HD + d / 2 - 0.03);
    if (gap) { run(-PW - out, -1.25, PZ + d / 2 - 0.03); run(1.25, PW + out, PZ + d / 2 - 0.03); }
    else run(-PW - out, PW + out, PZ + d / 2 - 0.03);
    if (gap) { run(-HW - out, 3.1, -HD - d / 2 + 0.03); run(4.4, HW + out, -HD - d / 2 + 0.03); }
    else run(-HW - out, HW + out, -HD - d / 2 + 0.03);
    for (const s of [-1, 1]) {
      S.box(mat, d, h, HD * 2, s * (HW + d / 2 - 0.03), y, 0);
      S.box(mat, d, h, PZ - HD, s * (PW + d / 2 - 0.03), y, (HD + PZ) / 2);
    }
  }
  band(0.4, 0.8, 0.12, M.stone);
  band(0.84, 0.1, 0.18, M.stone);
  band(L(1) - 0.05, 0.3, 0.14, M.stone);
  band(EAVE - 0.34, 0.22, 0.14, M.trim);
  band(EAVE - 0.14, 0.18, 0.28, M.trim);
  band(EAVE + 0.02, 0.14, 0.48, M.trim);
  for (let x = -HW; x <= HW; x += 0.42) {
    S.box(M.trim, 0.16, 0.16, 0.22, x, EAVE - 0.3, -HD - 0.14);
    S.box(M.trim, 0.16, 0.16, 0.22, x, EAVE - 0.3, (Math.abs(x) < PW ? PZ : HD) + 0.14);
  }
  for (let y = 1.1, i = 0; y < EAVE - 0.7; y += 0.45, i++) {
    const w = i % 2 ? 0.45 : 0.7;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      S.box(M.stone, w, 0.36, 0.08, sx * (HW - w / 2), y, sz * (HD + 0.02));
      S.box(M.stone, 0.08, 0.36, w, sx * (HW + 0.02), y, sz * (HD - w / 2));
    }
  }

  /* ───── Pilasters, entablature, pediment ───── */
  for (const x of [-4.55, -1.43, 1.43, 4.55]) {
    const y0 = L(1) + 0.1, y1 = EAVE - 0.45;
    S.box(M.trim, 0.46, y1 - y0, 0.14, x, (y0 + y1) / 2, PZ + 0.07);
    for (const dx of [-0.11, 0, 0.11]) S.box(M.trim, 0.045, y1 - y0 - 0.9, 0.04, x + dx, (y0 + y1) / 2, PZ + 0.16);
    S.box(M.stone, 0.66, 0.18, 0.26, x, y0 + 0.09, PZ + 0.11);
    S.box(M.trim, 0.56, 0.14, 0.21, x, y0 + 0.25, PZ + 0.09);
    S.box(M.trim, 0.56, 0.18, 0.21, x, y1 - 0.2, PZ + 0.09);
    S.box(M.trim, 0.68, 0.11, 0.28, x, y1 - 0.055, PZ + 0.12);
  }
  const PH = 2.7;
  const tri = new THREE.Shape([new THREE.Vector2(-PW, 0), new THREE.Vector2(PW, 0), new THREE.Vector2(0, PH - 0.15)]);
  const tym = new THREE.ExtrudeGeometry(tri, { depth: 0.3, bevelEnabled: false });
  tym.translate(0, EAVE, PZ - 0.3);
  S.add(M.trim, tym);
  const rake = Math.hypot(PW + 0.5, PH), ang = Math.atan2(PH, PW + 0.5);
  for (const s of [-1, 1]) {
    S.box(M.trim, rake, 0.24, 0.55, s * (PW + 0.5) / 2, EAVE + PH / 2, PZ + 0.1, 0, -s * ang);
    S.box(M.stone, rake - 0.4, 0.1, 0.3, s * (PW + 0.5) / 2, EAVE + PH / 2 - 0.22, PZ + 0.06, 0, -s * ang);
  }
  const ring = new THREE.TorusGeometry(0.55, 0.09, 10, 32);
  ring.translate(0, EAVE + 1.05, PZ + 0.05);
  S.add(M.stone, ring);
  S.cyl(M.glass, 0.52, 0.52, 0.03, 0, EAVE + 1.05, PZ + 0.02, 32, 0, Math.PI / 2);
  S.box(M.trim, 1.05, 0.04, 0.04, 0, EAVE + 1.05, PZ + 0.05);
  S.box(M.trim, 0.04, 1.05, 0.04, 0, EAVE + 1.05, PZ + 0.05);

  /* ───── Roofs ───── */
  function slope(points) {
    const tris = points.length === 4 ? [0, 1, 2, 0, 2, 3] : [0, 1, 2];
    const v = points.map(p => new THREE.Vector3(...p));
    const u = v[1].clone().sub(v[0]).normalize();
    const n = u.clone().cross(v[2].clone().sub(v[0])).normalize();
    const up = n.clone().cross(u);
    const pos = [], uv = [];
    for (const i of tris) {
      pos.push(v[i].x, v[i].y, v[i].z);
      const d = v[i].clone().sub(v[0]);
      uv.push(d.dot(u) / 2.2, d.dot(up) / 2.2);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.computeVertexNormals();
    S.add(M.slate, g, true);
  }
  function cap(a, b, r = 0.11) {
    const va = new THREE.Vector3(...a), vb = new THREE.Vector3(...b), d = vb.clone().sub(va);
    const g = new THREE.CylinderGeometry(r, r, d.length(), 8);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()));
    g.translate(...va.add(vb).multiplyScalar(0.5).toArray());
    S.add(M.metal, g);
  }
  const RW = HW + 0.6, RD = HD + 0.6, RH = 4.3, R = RW - RD, E = EAVE + 0.08;
  const FLc = [-RW, E, RD], FRc = [RW, E, RD], BRc = [RW, E, -RD], BLc = [-RW, E, -RD];
  const RL = [-R, E + RH, 0], RR = [R, E + RH, 0];
  slope([FLc, FRc, RR, RL]); slope([BRc, BLc, RL, RR]);
  slope([FRc, BRc, RR]); slope([BLc, FLc, RL]);
  cap(RL, RR, 0.15); cap(FLc, RL); cap(BLc, RL); cap(FRc, RR); cap(BRc, RR);
  const gw = PW + 0.6, zf = PZ + 0.4, zb = 2;
  slope([[-gw, E, zf], [0, E + PH, zf], [0, E + PH, zb], [-gw, E, zb]]);
  slope([[gw, E, zf], [gw, E, zb], [0, E + PH, zb], [0, E + PH, zf]]);
  cap([0, E + PH, zf], [0, E + PH, zb]);

  // chimneys with stone caps and clay pots
  for (const x of [-13, -6.5, 6.5, 13]) {
    S.box(M.brick, 1.3, 3.2, 0.8, x, EAVE + 3.6, -1.4);
    S.box(M.stone, 1.5, 0.18, 1.0, x, EAVE + 5.28, -1.4);
    for (const dx of [-0.32, 0.32]) S.cyl(M.red, 0.13, 0.17, 0.45, x + dx, EAVE + 5.58, -1.4);
    S.box(M.metal, 1.42, 0.08, 0.92, x, EAVE + 2.6, -1.4); // flashing
  }
  // vent stacks
  for (const x of [-10, -3, 9]) {
    S.cyl(M.metal, 0.09, 0.09, 1.2, x, EAVE + 2.2, -4);
    S.cyl(M.metal, 0.17, 0.17, 0.06, x, EAVE + 2.85, -4);
  }
  // gutters and downpipes
  for (const sz of [-1, 1]) for (const sx of [-1, 1]) {
    const len = sz > 0 ? RW - gw : RW;
    S.cyl(M.metal, 0.09, 0.09, len, sx * (RW - len / 2), EAVE + 0.03, sz * RD, 8, Math.PI / 2);
    const px = sx * (HW - 0.55), pz = sz * (HD + 0.17);
    S.cyl(M.metal, 0.06, 0.06, EAVE - 0.3, px, EAVE / 2, pz, 8);
    S.box(M.metal, 0.24, 0.3, 0.24, px, EAVE - 0.25, pz);
    for (let y = 1.2; y < EAVE - 1; y += 2.4) S.box(M.metal, 0.18, 0.05, 0.2, px, y, pz - sz * 0.05);
  }

  /* ───── Floors, ceilings, thresholds ───── */
  const IX = HW - T, IZ = HD - T;
  for (let i = 0; i <= FLOORS; i++) {
    const y = L(i), hole = i > 0 && i < FLOORS;
    const rects = hole
      ? [[-IX, IX, -2, IZ], [-IX, -2.4, -IZ, -2], [2.4, IX, -IZ, -2]]
      : [[-IX, IX, -IZ, IZ]];
    rects.push([-PW + T, PW - T, IZ, PZ - T]);
    for (const [x0, x1, z0, z1] of rects) {
      const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, w = x1 - x0, d = z1 - z0;
      if (i < FLOORS) {
        const t = i === 0 ? BASE : 0.04;
        W.box(i === 0 ? M.tileFloor : M.wood, w, t, d, cx, y - t / 2, cz);
      }
      if (i > 0) S.box(M.plaster, w, 0.16, d, cx, y - 0.12, cz);
    }
  }
  W.box(M.stone, 2.2, BASE, T, 0, BASE / 2, PZ - T / 2);
  W.box(M.stone, 1.2, BASE, T, 3.75, BASE / 2, -HD + T / 2);

  /* ───── Stairwell: switchback, two flights of 10 risers per storey ───── */
  wall('z', -2.5, -IZ, -2, BASE, EAVE, 0.2, [], inner(0.2));
  wall('z', 2.5, -IZ, -2, BASE, EAVE, 0.2, [], inner(0.2));
  wall('z', 0, -5.2, -2, BASE, EAVE, 0.2, [], inner(0.2));
  for (let i = 0; i < FLOORS - 1; i++) {
    const y = L(i);
    for (let k = 0; k < 10; k++) {
      for (const [x, top, z, nose] of [
        [-1.25, y + (k + 1) * 0.17, -2 - (k + 0.5) * 0.32, 0.15],
        [1.25, y + 1.7 + (k + 1) * 0.17, -5.2 + (k + 0.5) * 0.32, -0.15],
      ]) {
        W.box(M.oak, 2.3, 0.24, 0.32, x, top - 0.12, z);
        S.box(M.brass, 2.3, 0.015, 0.04, x, top + 0.005, z + nose);
      }
    }
    W.box(M.oak, 4.8, 0.22, IZ - 5.2, 0, y + 1.59, -(IZ + 5.2) / 2);
    for (const s of [-1, 1]) { // wall handrails
      S.box(M.brass, 0.06, 0.06, 3.62, s * 2.32, y + (s < 0 ? 1.85 : 3.55), -3.6, 0, 0, s < 0 ? 0.488 : -0.488);
    }
    fixtures.push(new THREE.Vector3(0, y + 3.0, -5.9));
    S.box(M.panel, 0.8, 0.3, 0.05, 0, y + 3.2, -IZ + 0.03);
  }
  // no flight starts under flight B on the ground floor: close it off
  wall('x', -2.06, 0.1, 2.4, BASE, BASE + 2.6, 0.1, [], inner(0.1));
  // top floor guard rail over the open well
  for (let x = -2.35; x <= -0.1; x += 0.18) S.box(M.metal, 0.03, 1.05, 0.03, x, L(3) + 0.52, -2);
  S.box(M.oak, 2.3, 0.07, 0.09, -1.25, L(3) + 1.08, -2);
  solid(-2.4, -0.1, L(3), L(3) + 1.12, -2.06, -1.94);

  /* ───── Doors ───── */
  function makeDoor(x, y, z, baseRy, dir, w, h, glazed) {
    const pivot = new THREE.Group();
    pivot.position.set(x, y, z);
    pivot.rotation.y = baseRy;
    const b = new Batch();
    if (glazed) {
      for (const px of [0.07, w - 0.07]) b.box(M.oak, 0.14, h, 0.07, px, h / 2, 0);
      b.box(M.oak, w - 0.28, 1.0, 0.07, w / 2, 0.5, 0);
      b.box(M.oak, w - 0.28, 0.16, 0.07, w / 2, h - 0.08, 0);
      b.box(M.glass, w - 0.26, h - 1.14, 0.015, w / 2, (h + 0.84) / 2, 0);
      b.box(M.oak, 0.04, h - 1.14, 0.05, w / 2, (h + 0.84) / 2, 0);
      b.box(M.brass, w - 0.1, 0.22, 0.085, w / 2, 0.14, 0);
    } else {
      b.box(M.oak, w, h, 0.055, w / 2, h / 2, 0);
      for (const py of [0.55, 1.55]) b.box(M.oak, w - 0.3, 0.7, 0.085, w / 2, py, 0);
      b.box(M.brass, 0.18, 0.1, 0.09, w / 2, 1.98, 0);
    }
    for (const s of [-1, 1]) {
      b.cyl(M.brass, 0.035, 0.035, 0.05, w - 0.11, 1.05, s * 0.065, 10, 0, Math.PI / 2);
      b.box(M.brass, 0.14, 0.03, 0.03, w - 0.16, 1.05, s * 0.095);
    }
    const meshes = b.build(pivot);
    const door = { pivot, meshes, baseRy, dir, open: false, t: 0, pair: null, box: new THREE.Box3() };
    pivot.userData = { interactive: 'door', door };
    meshes.forEach(m => (m.userData = { interactive: 'door', door }));
    root.add(pivot);
    doors.push(door);
    colliders.push(door.box);
    return door;
  }
  const dl = makeDoor(-1.09, BASE, PZ - 0.2, 0, 1, 1.085, 2.6, true);
  const dr = makeDoor(1.09, BASE, PZ - 0.2, Math.PI, -1, 1.085, 2.6, true);
  dl.pair = dr; dr.pair = dl;
  makeDoor(3.16, BASE, -HD + 0.18, 0, -1, 1.18, 2.4, true);

  // entrance surround, canopy, columns, porch
  for (const s of [-1, 1]) {
    S.box(M.stone, 0.3, 2.95, 0.22, s * 1.25, 1.47, PZ + 0.08);
    S.cyl(M.trim, 0.13, 0.16, 2.75, s * 1.65, BASE + 1.45, PZ + 1.05, 20);
    S.box(M.stone, 0.42, 0.16, 0.42, s * 1.65, BASE + 0.08, PZ + 1.05);
    S.box(M.trim, 0.4, 0.12, 0.4, s * 1.65, BASE + 2.86, PZ + 1.05);
    solid(s * 1.65 - 0.17, s * 1.65 + 0.17, 0, 3, PZ + 0.88, PZ + 1.22);
    S.box(M.metal, 0.08, 0.3, 0.12, s * 2.1, 2.3, PZ + 0.06);
    S.box(M.lamp, 0.2, 0.34, 0.2, s * 2.1, 2.3, PZ + 0.2);
    S.cyl(M.metal, 0.02, 0.18, 0.14, s * 2.1, 2.54, PZ + 0.2, 4);
  }
  S.box(M.trim, 4.1, 0.34, 1.5, 0, BASE + 3.08, PZ + 0.72);
  S.box(M.stone, 4.3, 0.12, 1.65, 0, BASE + 3.3, PZ + 0.76);
  S.box(M.panel, 0.5, 0.05, 0.5, 0, BASE + 2.89, PZ + 0.7);
  W.box(M.stone, 4.4, BASE, 1.6, 0, BASE / 2, PZ + 0.8);
  W.box(M.stone, 2.2, 0.08, 0.9, 3.75, 0.04, -HD - 0.45);

  /* ───── Interior partitions, room doors, furniture ───── */
  function template(build) {
    const g = new THREE.Group(), b = new Batch();
    build(b); b.build(g); return g;
  }
  const T_chair = template(b => {
    b.box(M.oak, 0.45, 0.05, 0.45, 0, 0.46, 0);
    b.box(M.oak, 0.45, 0.42, 0.05, 0, 0.72, -0.2);
    for (const x of [-0.19, 0.19]) for (const z of [-0.19, 0.19]) b.box(M.metal, 0.04, 0.45, 0.04, x, 0.225, z);
  });
  const T_bag = template(b => {
    b.box(M.fabric, 0.34, 0.42, 0.2, 0, 0.21, 0);
    b.box(M.fabric, 0.26, 0.18, 0.08, 0, 0.14, 0.13);
    b.box(M.metal, 0.2, 0.05, 0.05, 0, 0.45, 0);
  });
  const T_books = template(b => {
    [M.red, M.fabric, M.linen, M.oak].forEach((m, i) => b.box(m, 0.28 - i * 0.02, 0.045, 0.21, 0, 0.023 + i * 0.047, 0));
  });
  const T_bin = template(b => {
    b.cyl(M.metal, 0.17, 0.13, 0.36, 0, 0.18, 0, 16);
    b.cyl(M.brass, 0.18, 0.18, 0.02, 0, 0.37, 0, 16);
  });
  const T_ext = template(b => {
    b.cyl(M.red, 0.09, 0.09, 0.45, 0, 0.225, 0, 16);
    b.cyl(M.metal, 0.03, 0.04, 0.09, 0, 0.5, 0);
    b.box(M.metal, 0.16, 0.03, 0.03, 0.04, 0.55, 0);
  });
  const T_basket = template(b => {
    b.cyl(M.linen, 0.24, 0.18, 0.36, 0, 0.18, 0, 14);
    b.cyl(M.fabric, 0.2, 0.22, 0.08, 0, 0.38, 0, 14);
  });
  function prop(t, name, x, y, z, ry = 0) {
    const p = t.clone();
    p.name = name;
    p.position.set(x, y, z);
    p.rotation.y = ry;
    p.userData = { pickable: true };
    propGroup.add(p);
    pickables.push(p);
  }
  // furniture box with matching collider
  function item(mat, w, h, d, x, y, z) {
    F.box(mat, w, h, d, x, y + h / 2, z);
    solid(x - w / 2, x + w / 2, y, y + h, z - d / 2, z + d / 2);
  }

  function dormRoom(x0, s, y) {
    const x1 = x0 + roomW, zz = d => s * (1.17 + d);
    for (const [wx, side] of [[x0 + 0.57, 1], [x1 - 0.57, -1]]) {
      // bed: frame, mattress, duvet, pillow, boards
      item(M.oak, 0.95, 0.35, 2.05, wx, y, zz(4.4));
      F.box(M.linen, 0.9, 0.18, 1.98, wx, y + 0.44, zz(4.4));
      F.box(M.fabric, 0.93, 0.08, 1.35, wx, y + 0.56, zz(4.1));
      F.box(M.linen, 0.65, 0.13, 0.36, wx, y + 0.59, zz(5.13));
      F.box(M.oak, 0.97, 0.75, 0.07, wx, y + 0.375, zz(5.42));
      // desk, legs, drawers, laptop, lamp, shelf
      const dx = wx - side * 0.17, front = dx + side * 0.6;
      F.box(M.oak, 0.64, 0.05, 1.2, dx, y + 0.75, zz(1.85));
      for (const o of [-0.55, 0.55]) F.box(M.metal, 0.56, 0.73, 0.04, dx, y + 0.365, zz(1.85 + o));
      F.box(M.oak, 0.55, 0.5, 0.36, dx, y + 0.45, zz(2.22));
      solid(dx - 0.32, dx + 0.32, y, y + 0.78, zz(1.85) - 0.6, zz(1.85) + 0.6);
      F.box(M.metal, 0.24, 0.02, 0.34, dx, y + 0.79, zz(1.85));
      F.box(M.screen, 0.02, 0.22, 0.34, dx - side * 0.13, y + 0.91, zz(1.85));
      F.cyl(M.metal, 0.015, 0.015, 0.34, dx - side * 0.2, y + 0.94, zz(1.38), 6);
      F.cyl(M.lamp, 0.05, 0.11, 0.12, dx - side * 0.2, y + 1.14, zz(1.38), 12);
      F.box(M.oak, 0.26, 0.04, 1.2, dx - side * 0.19, y + 1.55, zz(1.85));
      for (let k = 0; k < 9; k++) {
        F.box([M.red, M.fabric, M.linen][k % 3], 0.18, 0.22 + (k % 2) * 0.05, 0.05,
          dx - side * 0.19, y + 1.69, zz(1.45 + k * 0.062));
      }
      prop(T_chair, 'chair', front, y, zz(1.85), -side * Math.PI / 2);
    }
    // wardrobe with split doors
    item(M.oak, 0.6, 2.1, 0.9, x1 - 0.38, y, zz(0.52));
    for (const o of [-0.05, 0.05]) F.box(M.brass, 0.03, 0.22, 0.025, x1 - 0.7, y + 1.1, zz(0.52 + o));
    F.box(M.metal, 0.01, 2.0, 0.015, x1 - 0.68, y + 1.05, zz(0.52));
    // rug, pinboard, radiator, ceiling light
    F.box(M.red, 1.4, 0.012, 1.9, x0 + roomW / 2, y + 0.008, zz(2.9));
    F.box(M.fabric, 0.03, 0.6, 0.9, x1 - 0.085, y + 1.55, zz(3.1));
    for (let k = -0.45; k <= 0.45; k += 0.09) F.box(M.trim, 0.06, 0.5, 0.11, x0 + roomW / 2 + k, y + 0.4, zz(5.41));
    F.box(M.panel, 0.7, 0.04, 0.7, x0 + roomW / 2, y + 3.19, zz(2.7));
    fixtures.push(new THREE.Vector3(x0 + roomW / 2, y + 2.8, zz(2.7)));
    prop(T_bag, 'backpack', x0 + 1.35, y, zz(1.0), s);
    prop(T_books, 'books', x0 + 0.42, y + 0.775, zz(2.2), 0.2);
    prop(T_bin, 'bin', x1 - 0.3, y, zz(1.2));
  }

  for (let i = 0; i < FLOORS; i++) {
    const y = L(i), top = y + FH - 0.2;
    for (const w of [-1, 1]) {
      const starts = [0, 1, 2].map(k => (w > 0 ? PW : -IX) + k * roomW);
      for (const s of [-1, 1]) {
        wall('x', s * 1.1, w > 0 ? PW : -IX, w > 0 ? IX : -PW, y, top, 0.14,
          starts.map(x0 => ({ c: x0 + 0.75, w: 0.98, b: y, h: 2.3 })), inner(0.14));
        const xs = w > 0 ? [PW, starts[1], starts[2]] : [-PW, starts[1], starts[2]];
        for (const x of xs) wall('z', x, s > 0 ? 1.17 : -IZ, s > 0 ? IZ : -1.17, y, top, 0.14, [], inner(0.14));
        for (const x0 of starts) {
          makeDoor(x0 + 0.265, y, s * 1.1, 0, -s, 0.96, 2.28, false);
          for (const o of [-0.53, 0.53]) S.box(M.trim, 0.08, 2.36, 0.18, x0 + 0.75 + o, y + 1.18, s * 1.1);
          S.box(M.trim, 1.14, 0.08, 0.18, x0 + 0.75, y + 2.34, s * 1.1);
          dormRoom(x0, s, y);
        }
        // skirting along the corridor, broken at doorways
        let u = w > 0 ? PW : -IX;
        for (const x0 of [...starts, null]) {
          const end = x0 === null ? (w > 0 ? IX : -PW) : x0 + 0.21;
          S.box(M.oak, end - u, 0.12, 0.03, (u + end) / 2, y + 0.06, s * 1.015);
          if (x0 !== null) u = x0 + 1.29;
        }
      }
      for (const x of [w * 7.5, w * 14]) {
        F.box(M.panel, 1.2, 0.04, 0.3, x, y + 3.19, 0);
        fixtures.push(new THREE.Vector3(x, y + 2.8, 0));
      }
      prop(T_ext, 'extinguisher', w * (IX - 0.2), y, 0.82);
    }
    for (const z of [0, 4.5]) {
      F.box(M.panel, 1.4, 0.04, 0.6, 0, y + 3.19, z);
      fixtures.push(new THREE.Vector3(0, y + 2.8, z));
    }
    // lounge (every floor): sofas, coffee table, rug
    F.box(M.red, 3.4, 0.014, 3.2, -2.6, y + 0.009, 4.3);
    for (const [z, b] of [[2.7, -0.36], [5.9, 0.36]]) {
      item(M.fabric, 2.0, 0.42, 0.8, -2.8, y, z);
      F.box(M.fabric, 2.0, 0.55, 0.18, -2.8, y + 0.65, z + b);
      for (const o of [-1.08, 1.08]) F.box(M.fabric, 0.18, 0.62, 0.84, -2.8 + o, y + 0.31, z);
    }
    item(M.oak, 1.1, 0.4, 0.6, -2.8, y, 4.3);
    prop(T_books, 'books', -2.6, y + 0.4, 4.3, 0.5);
    // study table
    F.box(M.oak, 1.3, 0.06, 2.2, 2.9, y + 0.75, 4.2);
    for (const x of [2.35, 3.45]) for (const z of [3.2, 5.2]) F.box(M.metal, 0.06, 0.72, 0.06, x, y + 0.36, z);
    solid(2.25, 3.55, y, y + 0.78, 3.1, 5.3);
    for (const z of [3.6, 4.8]) {
      prop(T_chair, 'chair', 1.95, y, z, Math.PI / 2);
      prop(T_chair, 'chair', 3.85, y, z, -Math.PI / 2);
    }
    // back alcoves: laundry (right), vending + lockers (left)
    for (let k = 0; k < 3; k++) {
      const z = -2.0 - k * 0.8;
      item(M.trim, 0.7, 0.95, 0.7, 2.98, y, z);
      F.cyl(M.metal, 0.23, 0.23, 0.04, 3.35, y + 0.48, z, 24, Math.PI / 2);
      F.cyl(M.glass, 0.18, 0.18, 0.05, 3.36, y + 0.48, z, 24, Math.PI / 2);
      F.box(M.screen, 0.02, 0.09, 0.22, 3.34, y + 0.85, z);
    }
    prop(T_basket, 'laundryBasket', 4.3, y, -2.2);
    item(M.red, 0.75, 1.9, 1.0, -3.0, y, -2.2);
    F.box(M.screen, 0.03, 1.2, 0.68, -2.61, y + 1.15, -2.2);
    for (let k = 0; k < 6; k++) {
      item(M.metal, 0.45, 1.85, 0.48, -2.85, y, -3.4 - k * 0.5);
      F.box(M.brass, 0.02, 0.1, 0.04, -2.61, y + 1.05, -3.27 - k * 0.5);
      for (let v = 0; v < 4; v++) F.box(M.trim, 0.012, 0.015, 0.28, -2.62, y + 1.5 + v * 0.05, -3.4 - k * 0.5);
    }
    F.box(M.panel, 0.5, 0.04, 0.5, 3.8, y + 3.19, -4);
    F.box(M.panel, 0.5, 0.04, 0.5, -3.8, y + 3.19, -4);
    fixtures.push(new THREE.Vector3(3.8, y + 2.8, -4), new THREE.Vector3(-3.8, y + 2.8, -4));
  }
  // ground floor reception and mailboxes
  item(M.oak, 0.7, 1.05, 2.0, 4.05, BASE, 6.6);
  F.box(M.stone, 0.86, 0.06, 2.14, 4.02, BASE + 1.08, 6.6);
  F.box(M.screen, 0.04, 0.3, 0.46, 4.1, BASE + 1.3, 6.3);
  for (let c = 0; c < 8; c++) for (let r = 0; r < 4; r++) {
    F.box(M.brass, 0.05, 0.24, 0.27, -4.6, BASE + 0.85 + r * 0.27, 2.1 + c * 0.3);
    F.box(M.metal, 0.02, 0.04, 0.1, -4.56, BASE + 0.85 + r * 0.27, 2.1 + c * 0.3);
  }

  /* ───── Site: paths, lawn edging, hedges, trees, benches, lamps, bikes ───── */
  W.box(M.paving, 3.4, 0.06, 9, 0, 0.03, 14.2);
  W.box(M.paving, 30, 0.05, 2.4, 0, 0.025, 14);
  const rand = rng(91);
  function bush(x, y, z, r, sy = 0.8) {
    const g = new THREE.IcosahedronGeometry(r, 3), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const vx = p.getX(i), vy = p.getY(i), vz = p.getZ(i);
      const n = 1 + 0.13 * Math.sin(vx * 11 + vz * 7) * Math.cos(vy * 13);
      p.setXYZ(i, vx * n, vy * n * sy, vz * n);
    }
    g.computeVertexNormals(); g.translate(x, y, z);
    F.add(M.leaf, g);
  }
  for (let x = 5.6; x < HW; x += 0.75) for (const s of [-1, 1]) bush(s * x, 0.38, HD + 0.85, 0.45 + rand() * 0.08);
  for (const [x, z] of [[-21, 10], [21, 10], [-12, 17.5], [12, 17.5], [-21, -6], [21, -6]]) {
    F.cyl(M.oak, 0.14, 0.26, 3, x, 1.5, z, 10);
    for (let k = 0; k < 4; k++) F.cyl(M.oak, 0.04, 0.09, 1.6, x + Math.cos(k * 1.57) * 0.5, 3.2, z + Math.sin(k * 1.57) * 0.5, 6, -Math.cos(k * 1.57) * 0.7, Math.sin(k * 1.57) * 0.7);
    for (let k = 0; k < 11; k++) bush(x + (rand() - 0.5) * 2.8, 3.7 + rand() * 2, z + (rand() - 0.5) * 2.8, 0.8 + rand() * 0.6, 0.9);
    solid(x - 0.25, x + 0.25, 0, 3, z - 0.25, z + 0.25);
  }
  for (const x of [-8, 8]) {
    for (let k = 0; k < 3; k++) {
      F.box(M.oak, 1.9, 0.05, 0.13, x, 0.47, 11.9 + k * 0.16);
      F.box(M.oak, 1.9, 0.13, 0.04, x, 0.66 + k * 0.16, 11.76);
    }
    for (const o of [-0.85, 0.85]) {
      F.box(M.metal, 0.07, 0.46, 0.5, x + o, 0.23, 12.05);
      F.box(M.metal, 0.07, 0.6, 0.05, x + o, 0.76, 11.74);
    }
    solid(x - 0.95, x + 0.95, 0, 1.05, 11.72, 12.3);
    prop(T_bin, 'bin', x + 1.45, 0.05, 12.1);
  }
  for (const x of [-4, 4, -15, 15]) {
    F.cyl(M.metal, 0.06, 0.11, 3.6, x, 1.8, 12.4);
    F.cyl(M.metal, 0.2, 0.24, 0.25, x, 0.125, 12.4);
    F.cyl(M.lamp, 0.2, 0.14, 0.4, x, 3.8, 12.4, 6);
    F.cyl(M.metal, 0.03, 0.3, 0.2, x, 4.1, 12.4, 6);
    solid(x - 0.15, x + 0.15, 0, 3.6, 12.25, 12.55);
  }
  for (let k = 0; k < 6; k++) { // bike rack
    const x = 9 + k * 0.75;
    for (const z of [8.7, 9.75]) {
      const tyre = new THREE.TorusGeometry(0.33, 0.025, 8, 28);
      tyre.rotateY(Math.PI / 2); tyre.translate(x, 0.36, z); F.add(M.metal, tyre);
      for (let a = 0; a < 3; a++) F.box(M.trim, 0.008, 0.62, 0.008, x, 0.36, z, 0, 0, 0);
      for (const a of [1.05, 2.1]) F.box(M.trim, 0.008, 0.62, 0.008, x, 0.36, z, 0, 0, 0 + 0) , F.box(M.trim, 0.008, 0.62, 0.008, x, 0.36, z, 0, 0, a * 0);
    }
    const paint = [M.red, M.fabric, M.metal][k % 3];
    F.box(paint, 0.04, 0.04, 0.82, x, 0.7, 9.2);
    F.box(paint, 0.04, 0.04, 0.72, x, 0.52, 9.02, 0, 0, -0.55);
    F.box(paint, 0.04, 0.5, 0.04, x, 0.55, 9.4, 0, 0, -0.2);
    F.box(paint, 0.04, 0.55, 0.04, x, 0.6, 8.77, 0, 0, 0.25);
    F.box(M.metal, 0.09, 0.05, 0.24, x, 0.83, 9.45);
    F.box(M.metal, 0.42, 0.03, 0.03, x, 0.92, 8.72);
    F.box(M.metal, 0.05, 0.6, 0.05, x + 0.3, 0.3, 9.2);
    solid(x - 0.2, x + 0.2, 0, 1, 8.35, 10.1);
  }

  /* ───── Bake batches ───── */
  S.build(structure);
  F.build(furnishings);
  const walkables = W.build(structure);

  /* ───── Lights ───── */
  const interiorLights = new THREE.Group(), exteriorLights = new THREE.Group();
  root.add(interiorLights, exteriorLights);
  // A small pool follows the player: hundreds of fixtures, constant GPU cost
  const pool = Array.from({ length: 8 }, () => {
    const p = new THREE.PointLight(0xffe4bd, 0, 7.5, 1.6);
    interiorLights.add(p);
    return p;
  });
  for (const [x, y, z] of [[-2.1, 2.3, PZ + 0.45], [2.1, 2.3, PZ + 0.45], [-4, 3.8, 12.4], [4, 3.8, 12.4]]) {
    const p = new THREE.PointLight(0xffbd6e, 0, 14, 1.6);
    p.position.set(x, y, z);
    exteriorLights.add(p);
  }

  /* ───── Placement: colliders become world-space AABBs ───── */
  root.position.copy(options.position ?? new THREE.Vector3());
  root.rotation.y = options.rotationY ?? 0;
  scene.add(root);
  root.updateMatrixWorld(true);
  const doorSet = new Set(doors.map(d => d.box));
  colliders.forEach(b => { if (!doorSet.has(b)) b.applyMatrix4(root.matrixWorld); });

  function refreshDoor(d) {
    d.pivot.rotation.y = d.baseRy + d.dir * THREE.MathUtils.smoothstep(d.t, 0, 1) * Math.PI * 0.53;
    d.pivot.updateMatrixWorld(true);
    d.box.setFromObject(d.pivot);
  }
  doors.forEach(refreshDoor);

  /* ───── Runtime API ───── */
  const ray = new THREE.Raycaster();
  const blockers = [...structure.children, ...doors.flatMap(d => d.meshes)];
  const local = new THREE.Vector3(), mid = new THREE.Vector3();

  function toggleDoor(door, playerPos) {
    const set = door.pair ? [door, door.pair] : [door];
    if (door.open && playerPos) {
      // don't close a door onto the player
      const near = set.some(d => {
        mid.set(0.5, 1, 0).applyAxisAngle(THREE.Object3D.DEFAULT_UP, d.baseRy);
        d.pivot.parent.localToWorld(mid.add(d.pivot.position));
        return Math.hypot(mid.x - playerPos.x, mid.z - playerPos.z) < 0.75 && Math.abs(mid.y - playerPos.y) < 1.6;
      });
      if (near) return;
    }
    const open = !door.open;
    set.forEach(d => (d.open = open));
  }

  // Call on E: only the first thing under the crosshair counts, so no use through walls
  function interact(camera) {
    ray.setFromCamera({ x: 0, y: 0 }, camera);
    ray.far = 3;
    const hit = ray.intersectObjects(blockers, false).find(h => h.object.material !== M.glass || h.object.userData.door);
    if (hit?.object.userData.door) toggleDoor(hit.object.userData.door, camera.position);
  }

  let night = 0, timer = 1;
  function setTimeOfDay(hour) {
    const sun = Math.sin((hour - 6) / 12 * Math.PI);
    night = 1 - THREE.MathUtils.smoothstep(sun, -0.05, 0.35);
    exteriorLights.children.forEach(l => (l.intensity = night * 22));
    exteriorLights.visible = night > 0.01;
    M.lamp.emissiveIntensity = 0.15 + night * 3;
    M.panel.emissiveIntensity = 0.35 + night * 1.1;
    timer = 1;
  }

  function update(dt, camera) {
    for (const d of doors) {
      const goal = d.open ? 1 : 0;
      if (d.t === goal) continue;
      d.t = THREE.MathUtils.clamp(d.t + (d.open ? 1 : -1) * dt * 1.8, 0, 1);
      refreshDoor(d);
      if (d.t !== goal) d.box.makeEmpty(); // no collision while swinging
    }
    timer += dt;
    if (timer < 0.25) return;
    timer = 0;
    root.worldToLocal(local.copy(camera.position));
    furnishings.visible = propGroup.visible = local.length() < 110;
    const score = p => p.distanceToSquared(local) + 12 * (p.y - local.y - 1.1) ** 2;
    const near = [...fixtures].sort((a, b) => score(a) - score(b));
    pool.forEach((l, i) => {
      l.position.copy(near[i]);
      l.intensity = 4 + night * 8;
    });
  }
  setTimeOfDay(14);

  return {
    group: root, colliders, walkables, doors, pickables,
    lights: { interior: interiorLights, exterior: exteriorLights },
    interact, toggleDoor, setTimeOfDay, update,
  };
}