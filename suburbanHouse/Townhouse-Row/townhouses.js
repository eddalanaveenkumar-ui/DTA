// townhouses.js : enterable townhouse row (Three.js r160+)
// Origin = centre of the building footprint on the ground plane. Front faces +Z. Units are metres.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/* ───────────────────────── dimensions ───────────────────────── */
const D = 10, HD = D / 2;            // building depth
const F0 = 0.9, F1 = 3.9, F2 = 6.9;  // finished floor heights
const EAVE = 7.1, TAN = 0.72;        // eave height, roof pitch
const RIDGE = EAVE + HD * TAN;
const COS = Math.cos(Math.atan(TAN));
const roofY = z => EAVE + (HD - Math.abs(z)) * TAN;

const UNITS = [
  { w: 6.4, skin: 'brickRed',   roof: 'shingle',      dormers: [-1.7, 0, 1.7], door: 'doorBlack' },
  { w: 6.0, skin: 'brickBrown', roof: 'shingleBrown', dormers: [-1.4, 1.4],    door: 'doorNavy'  },
  { w: 6.4, skin: 'siding',     roof: 'shingle',      gable: true,             door: 'doorBlack' },
  { w: 6.0, skin: 'brickRed',   roof: 'shingle',      dormers: [-1.4, 1.4],    door: 'doorRed'   },
  { w: 6.2, skin: 'brickDark',  roof: 'shingleBrown', dormers: [-1.4, 1.4],    door: 'doorGreen' },
];
const TOTAL = UNITS.reduce((s, u) => s + u.w, 0);

/* ───────────────────────── procedural PBR ───────────────────── */
let seed = 1337;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const rr = (a, b) => a + rnd() * (b - a);

function canvas(s) { const c = document.createElement('canvas'); c.width = c.height = s; return c; }

function speckle(g, s, n, a) {
  for (let i = 0; i < n; i++) {
    const v = rnd() > 0.5 ? 255 : 0;
    g.fillStyle = `rgba(${v},${v},${v},${rnd() * a})`;
    g.fillRect(rnd() * s, rnd() * s, rr(1, 3), rr(1, 3));
  }
}

function normalFromHeight(src, strength) {
  const s = src.width, h = src.getContext('2d').getImageData(0, 0, s, s).data;
  const out = canvas(s), g = out.getContext('2d'), img = g.createImageData(s, s);
  const H = (x, y) => h[(((y + s) % s) * s + ((x + s) % s)) * 4] / 255;
  for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
    const nx = -(H(x + 1, y) - H(x - 1, y)) * strength;
    const ny = -(H(x, y - 1) - H(x, y + 1)) * strength;
    const l = Math.hypot(nx, ny, 1), i = (y * s + x) * 4;
    img.data[i] = (nx / l * 0.5 + 0.5) * 255;
    img.data[i + 1] = (ny / l * 0.5 + 0.5) * 255;
    img.data[i + 2] = (1 / l * 0.5 + 0.5) * 255;
    img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return out;
}

function tex(c, tile, srgb) {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(1 / tile, 1 / tile);  // UVs are authored in metres
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// draw(albedoCtx, heightCtx, roughCtx, size)
function pbr(draw, { size = 1024, tile = 2, bump = 3, metal = 0, ...extra } = {}) {
  const a = canvas(size), h = canvas(size), r = canvas(size);
  const A = a.getContext('2d'), H = h.getContext('2d'), R = r.getContext('2d');
  H.fillStyle = '#808080'; H.fillRect(0, 0, size, size);
  R.fillStyle = '#d8d8d8'; R.fillRect(0, 0, size, size);
  draw(A, H, R, size);
  const m = new THREE.MeshStandardMaterial({
    map: tex(a, tile, true), normalMap: tex(normalFromHeight(h, bump), tile),
    roughnessMap: tex(r, tile), roughness: 1, metalness: metal, ...extra,
  });
  if (metal > 0) {  // metalness map with worn, less-metallic patches
    const c = canvas(256), g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, 256, 256); speckle(g, 256, 2500, 0.6);
    m.metalnessMap = tex(c, tile);
  }
  return m;
}

function brick(base, mortar = '#b9ad9d') {
  return pbr((A, H, R, s) => {
    A.fillStyle = mortar; A.fillRect(0, 0, s, s);
    H.fillStyle = '#303030'; H.fillRect(0, 0, s, s);
    const bw = s / 8, bh = s / 24, c = new THREE.Color(base);
    for (let row = 0; row < 24; row++) for (let i = -1; i < 8; i++) {
      const x = i * bw + (row % 2 ? bw / 2 : 0) + 3, y = row * bh + 3;
      // identical colour for the two halves of a brick that wraps the seam
      const k = Math.abs(Math.sin(row * 91.7 + ((i + 8) % 8) * 37.3));
      const col = c.clone().offsetHSL((k - 0.5) * 0.025, 0, (k - 0.5) * 0.14);
      A.fillStyle = '#' + col.getHexString(); A.fillRect(x, y, bw - 6, bh - 6);
      H.fillStyle = `hsl(0,0%,${65 + k * 12}%)`; H.fillRect(x, y, bw - 6, bh - 6);
    }
    speckle(A, s, 22000, 0.18); speckle(H, s, 16000, 0.3);
  }, { tile: 1.8, bump: 3 });
}

function boards(base, count, tile, vertical, rough) {
  return pbr((A, H, R, s) => {
    const bh = s / count, c = new THREE.Color(base);
    R.fillStyle = `hsl(0,0%,${rough * 100}%)`; R.fillRect(0, 0, s, s);
    for (let i = 0; i < count; i++) {
      if (vertical) { A.save(); H.save(); }
      A.fillStyle = '#' + c.clone().offsetHSL(0, 0, rr(-0.04, 0.04)).getHexString();
      A.fillRect(0, i * bh, s, bh);
      const g = H.createLinearGradient(0, i * bh, 0, (i + 1) * bh);
      g.addColorStop(0, '#707070'); g.addColorStop(0.92, '#c0c0c0'); g.addColorStop(1, '#202020');
      H.fillStyle = g; H.fillRect(0, i * bh, s, bh);
      A.fillStyle = 'rgba(0,0,0,.22)'; A.fillRect(0, (i + 1) * bh - 3, s, 3);
      for (let k = 0; k < 40; k++) {
        A.fillStyle = `rgba(60,35,15,${rr(0.02, 0.09)})`;
        A.fillRect(rnd() * s, i * bh + rnd() * bh, rr(30, 180), 1.5);
      }
      if (vertical) { A.restore(); H.restore(); }
    }
    speckle(A, s, 7000, 0.08);
  }, { tile, bump: 2.5 });
}

function shingles(base) {
  return pbr((A, H, R, s) => {
    const rows = 10, cols = 8, rh = s / rows, cw = s / cols, c = new THREE.Color(base);
    A.fillStyle = base; A.fillRect(0, 0, s, s);
    for (let r = 0; r < rows; r++) for (let i = -1; i < cols; i++) {
      const x = i * cw + (r % 2 ? cw / 2 : 0), y = r * rh;
      A.fillStyle = '#' + c.clone().offsetHSL(0, 0, rr(-0.05, 0.05)).getHexString();
      A.fillRect(x + 2, y, cw - 4, rh);
      const g = H.createLinearGradient(0, y, 0, y + rh);
      g.addColorStop(0, '#404040'); g.addColorStop(1, '#d0d0d0');
      H.fillStyle = g; H.fillRect(x + 2, y, cw - 4, rh);
      A.fillStyle = 'rgba(0,0,0,.45)'; A.fillRect(x + 2, y + rh - 5, cw - 4, 5);
    }
    speckle(A, s, 45000, 0.25);
  }, { tile: 1.5, bump: 3 });
}

function grain(base, tile, dots, joints = 0, bump = 1.5) {
  return pbr((A, H, R, s) => {
    A.fillStyle = base; A.fillRect(0, 0, s, s);
    for (let i = 0; i < 180; i++) {
      const x = rnd() * s, y = rnd() * s, rad = rr(20, 90);
      const g = A.createRadialGradient(x, y, 0, x, y, rad);
      g.addColorStop(0, `rgba(${rnd() > 0.5 ? '255,255,240' : '30,25,20'},.06)`);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      A.fillStyle = g; A.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    }
    speckle(A, s, dots, 0.22); speckle(H, s, dots, 0.35);
    for (let i = 0; i < joints; i++) {
      const p = i * s / joints;
      for (const g of [A, H]) { g.fillStyle = 'rgba(20,20,20,.55)'; g.fillRect(p, 0, 4, s); g.fillRect(0, p, s, 4); }
    }
  }, { size: 512, tile, bump });
}

const std = (color, roughness = 0.7, metalness = 0, extra = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });

function createMaterials(overrides = {}) {
  seed = 1337;
  return {
    brickRed: brick('#8f4535'), brickBrown: brick('#80503c'), brickDark: brick('#70352d'),
    siding: boards('#d8ccb0', 8, 1.2, false, 0.75),
    shingle: shingles('#45474b'), shingleBrown: shingles('#57493f'),
    wood: boards('#8a6140', 12, 2, false, 0.5),
    plaster: grain('#e6e0d4', 2, 5000, 0, 0.6),
    concrete: grain('#aaa69c', 1.5, 14000, 1),
    asphalt: grain('#4a4b4d', 4, 30000, 0, 2.5),
    grass: grain('#5d7b36', 3, 40000, 0, 3),
    tile: grain('#cfd2d0', 1.2, 3000, 4),
    stone: grain('#cfc8b8', 1, 8000),
    iron: pbr((A, H, R, s) => { A.fillStyle = '#1d1f21'; A.fillRect(0, 0, s, s); speckle(A, s, 3000, 0.2); },
      { size: 256, tile: 1, metal: 0.8 }),
    steel: pbr((A, H, R, s) => {
      A.fillStyle = '#b4b8ba'; A.fillRect(0, 0, s, s);
      for (let y = 0; y < s; y++) { A.fillStyle = `rgba(255,255,255,${rnd() * 0.15})`; A.fillRect(0, y, s, 1); }
      R.fillStyle = '#606060'; R.fillRect(0, 0, s, s);
    }, { size: 256, tile: 1, metal: 0.9 }),
    trim: std('#eeeae0', 0.55), shutter: std('#23262a', 0.6),
    doorBlack: std('#1e2024', 0.35), doorNavy: std('#1f3150', 0.35),
    doorRed: std('#7c2620', 0.35), doorGreen: std('#27483a', 0.35),
    brass: std('#b8964c', 0.3, 0.9),
    glass: new THREE.MeshPhysicalMaterial({ color: '#a9c3cf', roughness: 0.04, metalness: 0.1,
      transparent: true, opacity: 0.24, depthWrite: false, side: THREE.DoubleSide, clearcoat: 1 }),
    fabricBlue: std('#48627c', 0.95), fabricTan: std('#a58d6c', 0.95), linen: std('#eceae4', 0.95),
    rug: std('#7b3f38', 1), darkWood: std('#4a3122', 0.5), ceramic: std('#f4f5f3', 0.15),
    screen: std('#07090c', 0.15, 0.2, { emissive: '#4f86b8', emissiveIntensity: 0.6 }),
    lamp: std('#fff6e2', 0.4, 0, { emissive: '#ffd59a', emissiveIntensity: 0.6 }),
    porchGlow: std('#fff1cf', 0.3, 0, { emissive: '#ffbe66', emissiveIntensity: 0.1 }),
    rubber: std('#161616', 0.9), carDark: std('#30343a', 0.25, 0.75), carSilver: std('#b9bec4', 0.25, 0.8),
    carGlass: std('#16222b', 0.05, 0.6), tail: std('#8c1111', 0.3, 0, { emissive: '#400000' }),
    bark: std('#584332', 1), mulch: std('#4b352a', 1), card: std('#a57c4d', 0.95),
    plastic: std('#2f5d3a', 0.6), blueBin: std('#24558c', 0.6), red: std('#b8261d', 0.4),
    ...overrides,
  };
}

/* ───────────────────────── geometry helpers ─────────────────── */
// Subtract rectangular holes from a rectangle -> list of solid cells.
function splitRect(u0, u1, v0, v1, holes = []) {
  const cuts = (a, b, ks) => [...new Set([a, b, ...holes.flatMap(h => ks.map(k => h[k]))])]
    .filter(v => v >= a && v <= b).sort((p, q) => p - q);
  const us = cuts(u0, u1, ['u0', 'u1']), vs = cuts(v0, v1, ['v0', 'v1']), out = [];
  for (let j = 0; j < vs.length - 1; j++) {
    let run = null;
    for (let i = 0; i < us.length - 1; i++) {
      const cu = (us[i] + us[i + 1]) / 2, cv = (vs[j] + vs[j + 1]) / 2;
      if (holes.some(h => cu > h.u0 && cu < h.u1 && cv > h.v0 && cv < h.v1)) { run = null; continue; }
      if (run) run.u1 = us[i + 1];
      else out.push(run = { u0: us[i], u1: us[i + 1], v0: vs[j], v1: vs[j + 1] });
    }
  }
  return out;
}

// World-scale box projection so textures tile identically on every part.
function boxUV(g) {
  const p = g.attributes.position, n = g.attributes.normal, uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const [u, v] = ay >= ax && ay >= az ? [x, z] : ax >= az ? [z, y] : [x, y];
    uv[i * 2] = u; uv[i * 2 + 1] = v;
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}

// Collects static geometry and merges it into one mesh per material.
class Batch {
  constructor(M) { this.M = M; this.bins = new Map(); }
  add(mat, geo, matrix, keepUV = false) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    if (matrix) g.applyMatrix4(matrix);
    if (!keepUV) boxUV(g);
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    g.clearGroups();
    if (!this.bins.has(mat)) this.bins.set(mat, []);
    this.bins.get(mat).push(g);
  }
  box(mat, w, h, d, x, y, z, parent, rx = 0, ry = 0, rz = 0) {
    const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(1, 1, 1));
    if (parent) m.premultiply(parent);
    this.add(mat, new THREE.BoxGeometry(w, h, d), m);
  }
  // box given by min/max corners
  span(mat, x0, x1, y0, y1, z0, z1) {
    this.box(mat, x1 - x0, y1 - y0, z1 - z0, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  }
  cyl(mat, r0, r1, h, x, y, z, parent, rx = 0, rz = 0, seg = 12) {
    const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, 0, rz)), new THREE.Vector3(1, 1, 1));
    if (parent) m.premultiply(parent);
    this.add(mat, new THREE.CylinderGeometry(r0, r1, h, seg), m);
  }
  // convex polygon, automatically wound to face `facing`
  poly(mat, pts, facing, uvFn) {
    const P = pts.map(p => new THREE.Vector3(...p));
    const n = new THREE.Vector3().subVectors(P[1], P[0]).cross(new THREE.Vector3().subVectors(P[2], P[0]));
    if (n.dot(new THREE.Vector3(...facing)) < 0) P.reverse();
    const pos = [], uv = [];
    for (let i = 1; i < P.length - 1; i++) for (const v of [P[0], P[i], P[i + 1]]) {
      pos.push(v.x, v.y, v.z);
      uv.push(...(uvFn ? uvFn(v) : [v.x, v.z]));
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.computeVertexNormals();
    this.add(mat, g, null, !!uvFn);
  }
  build(parent) {
    for (const [mat, list] of this.bins) {
      const mesh = new THREE.Mesh(mergeGeometries(list), this.M[mat]);
      mesh.castShadow = mat !== 'glass';
      mesh.receiveShadow = true;
      mesh.name = mat;
      parent.add(mesh);
      list.forEach(g => g.dispose());
    }
  }
}

const place = (x, y, z, ry = 0) => new THREE.Matrix4().makeRotationY(ry).setPosition(x, y, z);

/* ═════════════════════════ MAIN ═════════════════════════════ */
export function createBuilding(scene, materials = {}, options = {}) {
  const M = createMaterials(materials);
  const root = new THREE.Group(); root.name = 'TownhouseRow';
  if (options.position) root.position.copy(options.position);
  root.rotation.y = options.rotationY || 0;   // use multiples of PI/2 for tight AABBs

  const exterior = new THREE.Group(), interior = new THREE.Group(), dynamic = new THREE.Group(),
    walkGroup = new THREE.Group(), interiorLights = new THREE.Group(), exteriorLights = new THREE.Group();
  root.add(exterior, interior, dynamic, walkGroup, interiorLights, exteriorLights);

  const ext = new Batch(M), int = new Batch(M);
  const solids = [], walkables = [], doors = [], pickables = [], anchors = [], leaves = [];
  const hidden = new THREE.MeshBasicMaterial({ visible: false });

  const solid = (x0, x1, y0, y1, z0, z1) => solids.push(new THREE.Box3(
    new THREE.Vector3(x0, y0, z0), new THREE.Vector3(x1, y1, z1)));

  function walk(x0, x1, top, z0, z1) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, 0.1, z1 - z0), hidden);
    m.position.set((x0 + x1) / 2, top - 0.05, (z0 + z1) / 2);
    walkGroup.add(m); walkables.push(m);
  }
  // invisible ramp: surface from (zLow,yLow) to (zHigh,yHigh)
  function ramp(x0, x1, zLow, yLow, zHigh, yHigh) {
    const dz = zHigh - zLow, dy = yHigh - yLow, len = Math.hypot(dz, dy);
    const m = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, 0.1, len), hidden);
    m.rotation.x = -Math.atan(dy / dz);
    const c = Math.cos(m.rotation.x);
    m.position.set((x0 + x1) / 2, (yLow + yHigh) / 2 - 0.05 / c, (zLow + zHigh) / 2);
    walkGroup.add(m); walkables.push(m);
  }

  /* ── walls with openings ─────────────────────────────────── */
  // axis 'x': wall runs along x, at z=c. axis 'z': runs along z, at x=c.
  function wall(batch, mat, axis, c, thick, a0, a1, y0, y1, holes = [], collide = false) {
    const emit = (r, fn) => axis === 'x'
      ? fn(r.u0, r.u1, r.v0, r.v1, c - thick / 2, c + thick / 2)
      : fn(c - thick / 2, c + thick / 2, r.v0, r.v1, r.u0, r.u1);
    for (const r of splitRect(a0, a1, y0, y1, holes)) emit(r, (...b) => batch.span(mat, ...b));
    if (collide) for (const r of splitRect(a0, a1, y0, y1, holes.filter(h => h.door))) emit(r, solid);
  }
  const hole = (c, w, y, h, door = false) => ({ u0: c - w / 2, u1: c + w / 2, v0: y, v1: y + h, door });

  /* ── window: local +z = outward, origin = wall face, bottom-centre ── */
  function windowUnit(T, w, h, { shutters = true, lintel = true } = {}) {
    const B = (mat, bw, bh, bd, x, y, z) => ext.box(mat, bw, bh, bd, x, y, z, T);
    for (const s of [-1, 1]) B('trim', 0.07, h, 0.14, s * (w / 2 - 0.035), h / 2, -0.09);
    B('trim', w, 0.07, 0.14, 0, h - 0.035, -0.09);
    B('trim', w, 0.09, 0.14, 0, 0.045, -0.09);
    B('trim', w - 0.1, 0.07, 0.07, 0, h / 2, -0.09);                 // meeting rail
    for (const x of [-w / 6, w / 6]) B('trim', 0.022, h - 0.12, 0.035, x, h / 2, -0.1);
    for (const y of [h * 0.25, h * 0.75]) B('trim', w - 0.12, 0.022, 0.035, 0, y, -0.1);
    B('glass', w - 0.12, h - 0.12, 0.008, 0, h / 2, -0.11);
    B('stone', w + 0.18, 0.08, 0.2, 0, -0.04, 0.0);                  // sill
    B('trim', w + 0.06, 0.05, 0.06, 0, -0.105, 0.02);
    B('trim', w - 0.04, 0.05, 0.12, 0, 0.02, -0.34);                 // interior stool
    if (lintel) {
      B('stone', w + 0.16, 0.17, 0.07, 0, h + 0.085, 0.015);
      B('stone', 0.14, 0.23, 0.09, 0, h + 0.1, 0.025);              // keystone
    }
    if (shutters) for (const s of [-1, 1]) {
      const x = s * (w / 2 + 0.18);
      for (const e of [-1, 1]) B('shutter', 0.045, h, 0.055, x + e * 0.145, h / 2, 0.035);
      for (const y of [0.04, h / 2, h - 0.04]) B('shutter', 0.29, 0.08, 0.05, x, y, 0.035);
      for (let y = 0.13; y < h - 0.1; y += 0.085)
        ext.box('shutter', 0.26, 0.065, 0.016, x, y, 0.028, T, -0.55);
    }
  }

  /* ── interactive swing door ──────────────────────────────── */
  function makeDoor(T, w, h, mat, inset) {
    const holder = new THREE.Group();
    holder.applyMatrix4(T);
    const pivot = new THREE.Group();
    pivot.position.set(-w / 2, 0, inset);
    holder.add(pivot); dynamic.add(holder);
    const part = (m, bw, bh, bd, x, y, z) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, bd), M[m]);
      mesh.position.set(x, y, z); mesh.castShadow = mesh.receiveShadow = true;
      pivot.add(mesh);
    };
    part(mat, w - 0.02, h - 0.02, 0.055, w / 2, h / 2, 0);
    for (const face of [-1, 1]) {
      for (const [y, ph] of [[0.45, 0.55], [1.2, 0.7], [1.83, 0.32]])
        for (const x of [0.3, 0.7]) {
          part(mat, w * 0.3, ph, 0.02, w * x, y, face * 0.033);
          part(mat, w * 0.2, ph - 0.12, 0.02, w * x, y, face * 0.047);
        }
      part('brass', 0.07, 0.07, 0.07, w - 0.1, 1.0, face * 0.085);
      part('brass', 0.05, 0.16, 0.012, w - 0.1, 1.05, face * 0.033);
    }
    const door = { pivot, open: false, angle: 0, box: new THREE.Box3() };
    pivot.userData = { interactive: 'door', door };
    pivot.traverse(o => { if (o.isMesh) o.userData = { interactive: 'door', door }; });
    doors.push(door);
  }

  // Full Georgian surround: pilasters, transom, entablature, pediment
  function surround(T) {
    const B = (mat, w, h, d, x, y, z) => ext.box(mat, w, h, d, x, y, z, T);
    for (const s of [-1, 1]) {
      B('trim', 0.2, 2.5, 0.12, s * 0.66, 1.25, 0.05);
      B('trim', 0.26, 0.22, 0.16, s * 0.66, 0.11, 0.07);
      B('trim', 0.26, 0.1, 0.16, s * 0.66, 2.45, 0.07);
      B('trim', 0.035, 2.0, 0.02, s * 0.66, 1.25, 0.12);
      B('trim', 0.07, 2.5, 0.28, s * 0.53, 1.25, -0.13);             // jamb
    }
    B('trim', 1.06, 0.07, 0.28, 0, 2.19, -0.13);
    B('glass', 0.98, 0.25, 0.008, 0, 2.355, -0.18);
    for (const x of [-0.25, 0, 0.25]) B('trim', 0.022, 0.26, 0.04, x, 2.355, -0.17);
    B('trim', 1.65, 0.2, 0.18, 0, 2.6, 0.07);
    B('trim', 1.78, 0.07, 0.3, 0, 2.735, 0.13);
    const shape = new THREE.Shape([new THREE.Vector2(-0.86, 0), new THREE.Vector2(0.86, 0), new THREE.Vector2(0, 0.45)]);
    const g = new THREE.ExtrudeGeometry(shape, { depth: 0.16, bevelEnabled: false });
    ext.add('trim', g, T.clone().multiply(place(0, 2.77, 0)));
    for (const s of [-1, 1]) ext.box('trim', 1.0, 0.07, 0.28, s * 0.43, 3.02, 0.12, T, 0, 0, -s * Math.atan(0.45 / 0.86));
  }

  function porchLamp(T, x, y) {
    ext.box('iron', 0.1, 0.16, 0.04, x, y, 0.02, T);
    ext.box('iron', 0.19, 0.04, 0.19, x, y + 0.18, 0.13, T);
    ext.box('porchGlow', 0.11, 0.2, 0.11, x, y + 0.04, 0.13, T);
    ext.box('iron', 0.15, 0.03, 0.15, x, y - 0.08, 0.13, T);
    const p = new THREE.Vector3(x, y, 0.35).applyMatrix4(T);
    anchors.push({ p, type: 'ext', power: 7, range: 9 });
  }

  /* ── stoop: landing, steps, iron railing ─────────────────── */
  function stoop(cx, dir, fancy) {            // dir +1 front, -1 back
    const Z = d => dir * (HD + d), hw = 0.8;
    const sp = (mat, x0, x1, y0, y1, d0, d1) =>
      ext.span(mat, x0, x1, y0, y1, Math.min(Z(d0), Z(d1)), Math.max(Z(d0), Z(d1)));
    const face = fancy ? 'brickRed' : 'concrete';
    sp(face, cx - hw, cx + hw, 0, F0 - 0.08, 0, 1.1);
    sp('stone', cx - hw - 0.04, cx + hw + 0.04, F0 - 0.08, F0, 0, 1.14);
    for (let i = 1; i < 5; i++) {
      const top = F0 - i * 0.18, d0 = 1.1 + (i - 1) * 0.29;
      sp(face, cx - hw, cx + hw, 0, top - 0.06, d0, d0 + 0.29);
      sp('stone', cx - hw - 0.04, cx + hw + 0.04, top - 0.06, top, d0, d0 + 0.33);
    }
    walk(cx - hw, cx + hw, F0, Math.min(Z(-0.32), Z(1.1)), Math.max(Z(-0.32), Z(1.1)));
    ramp(cx - hw, cx + hw, Z(2.45), 0, Z(1.1), F0);
    for (const s of [-1, 1]) {
      const x = cx + s * (hw - 0.05);
      for (let d = 0.1; d <= 2.3; d += 0.16) {
        const base = d <= 1.1 ? F0 : Math.max(0, F0 - Math.ceil((d - 1.1) / 0.29) * 0.18);
        ext.cyl('iron', 0.012, 0.012, 0.9, x, base + 0.45, Z(d), null, 0, 0, 6);
      }
      sp('iron', x - 0.03, x + 0.03, F0 + 0.9, F0 + 0.96, 0, 1.1);
      const len = Math.hypot(1.2, 0.74);
      ext.box('iron', 0.06, 0.06, len, x, (F0 + 0.93 + 1.08) / 2, Z(1.7), null, dir * Math.atan(0.74 / 1.2));
      ext.cyl('iron', 0.035, 0.035, 1.1, x, 0.55, Z(2.32));
      solid(x - 0.04, x + 0.04, 0, F0 + 1, Math.min(Z(0), Z(2.35)), Math.max(Z(0), Z(2.35)));
    }
  }

  /* ── roof ────────────────────────────────────────────────── */
  const UP = [0, 1, 0], DOWN = [0, -1, 0];
  const uvMain = v => [v.x, v.z / COS];
  function slab(mat, pts, uvFn) {             // shingle top + plaster/trim underside
    ext.poly(mat, pts, UP, uvFn);
    ext.poly('plaster', pts.map(([x, y, z]) => [x, y - 0.1, z]), DOWN);
  }
  // gabled roof running front-to-back that dies into the main front slope
  function crossGable(mat, cx, half, eaveY, apexY, frontZ, over = 0.18) {
    const back = y => HD - (y - EAVE) / TAN;
    const k = (apexY - eaveY) / half, lowY = eaveY - over * k;
    for (const s of [-1, 1]) {
      const x = cx + s * (half + over);
      slab(mat, [[x, lowY, frontZ], [cx, apexY, frontZ], [cx, apexY, back(apexY)], [x, lowY, back(lowY)]],
        v => [v.z, v.x * Math.hypot(1, k)]);
      ext.box('trim', Math.hypot(half + over, apexY - lowY), 0.14, 0.07,
        (x + cx) / 2, (lowY + apexY) / 2 - 0.05, frontZ, null, 0, 0, -s * Math.atan(k));
    }
    ext.span(mat, cx - 0.06, cx + 0.06, apexY - 0.03, apexY + 0.04, back(apexY), frontZ);
  }

  function dormer(cx, mat) {
    const zf = HD - 0.9, yb = roofY(zf), top = 9.05, half = 0.6;
    const zb = HD - (top - EAVE) / TAN;
    wall(ext, 'trim', 'x', zf - 0.07, 0.14, cx - half, cx + half, yb, top, [hole(cx, 0.82, 7.88, 1.05)]);
    windowUnit(place(cx, 7.88, zf), 0.82, 1.05, { shutters: false, lintel: false });
    for (const s of [-1, 1]) {
      const x = cx + s * half;
      const tri = [[x, yb, zf], [x, top, zf], [x, top, zb]];
      ext.poly('trim', tri, [s, 0, 0]);
      ext.poly('plaster', tri.map(([a, b, c]) => [a - s * 0.05, b, c]), [-s, 0, 0]);
    }
    ext.poly('trim', [[cx - half, top, zf], [cx + half, top, zf], [cx, top + 0.45, zf]], [0, 0, 1]);
    crossGable(mat, cx, half, top, top + 0.48, zf + 0.15, 0.12);
  }

  function chimney(x, z) {
    const base = roofY(z) - 0.5, top = RIDGE + 0.85;
    ext.span('brickDark', x - 0.3, x + 0.3, base, top, z - 0.45, z + 0.45);
    ext.span('stone', x - 0.37, x + 0.37, top, top + 0.1, z - 0.52, z + 0.52);
    for (const d of [-0.2, 0.2]) {
      ext.cyl('mulch', 0.09, 0.11, 0.32, x, top + 0.26, z + d);
      ext.cyl('iron', 0.12, 0.12, 0.03, x, top + 0.44, z + d);
    }
  }

  /* ── pickable props (kept as individual groups) ──────────── */
  function prop(name, x, y, z, parts, owner = interior) {
    const g = new THREE.Group();
    g.name = name; g.position.set(x, y, z);
    g.userData.pickable = true;
    for (const [mat, geo, px, py, pz] of parts) {
      const m = new THREE.Mesh(geo, M[mat]);
      m.position.set(px, py, pz); m.castShadow = m.receiveShadow = true;
      g.add(m);
    }
    owner.add(g); pickables.push(g);
    return g;
  }
  const bx = (w, h, d) => new THREE.BoxGeometry(w, h, d);
  const cy = (a, b, h) => new THREE.CylinderGeometry(a, b, h, 14);
  function chair(x, y, z, ry) {
    const parts = [['darkWood', bx(0.44, 0.05, 0.44), 0, 0.46, 0], ['darkWood', bx(0.44, 0.45, 0.04), 0, 0.73, -0.2]];
    for (const a of [-0.18, 0.18]) for (const b of [-0.18, 0.18]) parts.push(['darkWood', bx(0.045, 0.44, 0.045), a, 0.22, b]);
    prop('chair', x, y, z, parts).rotation.y = ry;
  }
  const carton = (x, y, z, s, owner) => prop('crate', x, y, z,
    [['card', bx(s, s * 0.8, s), 0, s * 0.4, 0], ['linen', bx(s * 0.15, 0.006, s * 1.01), 0, s * 0.8, 0]], owner);
  const extinguisher = (x, y, z) => prop('extinguisher', x, y, z,
    [['red', cy(0.08, 0.08, 0.42), 0, 0.21, 0], ['iron', cy(0.025, 0.035, 0.09), 0, 0.46, 0],
     ['rubber', bx(0.14, 0.025, 0.04), 0.04, 0.51, 0]]);
  const plant = (x, y, z, owner) => prop('pot', x, y, z,
    [['mulch', cy(0.17, 0.12, 0.3), 0, 0.15, 0], ['plastic', new THREE.IcosahedronGeometry(0.24, 1), 0, 0.46, 0]], owner);

  /* ── furniture ───────────────────────────────────────────── */
  const F = (mat, x0, x1, y0, y1, z0, z1, block = false) => {
    int.span(mat, x0, x1, y0, y1, z0, z1);
    if (block) solid(x0, x1, y0, y1, z0, z1);
  };
  function table(x, y, z, w, d, h) {
    F('darkWood', x - w / 2, x + w / 2, y + h - 0.05, y + h, z - d / 2, z + d / 2);
    for (const a of [-1, 1]) for (const b of [-1, 1]) {
      const px = x + a * (w / 2 - 0.07), pz = z + b * (d / 2 - 0.07);
      F('darkWood', px - 0.035, px + 0.035, y, y + h - 0.05, pz - 0.035, pz + 0.035);
    }
    solid(x - w / 2, x + w / 2, y, y + h, z - d / 2, z + d / 2);
  }
  function bed(x, y, z, cover) {              // head toward +x
    F('darkWood', x - 1.05, x + 1.05, y + 0.12, y + 0.34, z - 0.75, z + 0.75);
    F('linen', x - 1.0, x + 1.0, y + 0.34, y + 0.55, z - 0.72, z + 0.72);
    F(cover, x - 1.02, x + 0.45, y + 0.5, y + 0.59, z - 0.76, z + 0.76);
    F('darkWood', x + 1.0, x + 1.1, y, y + 1.1, z - 0.78, z + 0.78);
    for (const s of [-0.36, 0.36]) F('linen', x + 0.55, x + 0.95, y + 0.55, y + 0.69, z + s - 0.28, z + s + 0.28);
    solid(x - 1.05, x + 1.1, y, y + 0.6, z - 0.77, z + 0.77);
  }
  function bookshelf(x, y, z, w) {            // back against -z
    for (const s of [-1, 1]) F('darkWood', x + s * w / 2 - 0.02, x + s * w / 2 + 0.02, y, y + 1.8, z, z + 0.3);
    for (let k = 0; k < 5; k++) {
      const h = y + 0.04 + k * 0.43;
      F('darkWood', x - w / 2, x + w / 2, h, h + 0.03, z, z + 0.3);
      if (k < 4) for (let bxp = x - w / 2 + 0.05; bxp < x + w / 2 - 0.12; bxp += 0.07)
        F(['red', 'blueBin', 'plastic', 'linen', 'card'][Math.floor(rnd() * 5)],
          bxp, bxp + 0.05, h + 0.03, h + 0.03 + rr(0.2, 0.34), z + 0.05, z + 0.24);
    }
    solid(x - w / 2, x + w / 2, y, y + 1.8, z, z + 0.3);
  }
  function ceilingLight(x, y, z) {
    int.cyl('trim', 0.24, 0.24, 0.04, x, y - 0.02, z, null, 0, 0, 24);
    int.cyl('lamp', 0.19, 0.14, 0.07, x, y - 0.07, z, null, 0, 0, 24);
    anchors.push({ p: new THREE.Vector3(x, y - 0.35, z), type: 'int', power: 9, range: 7.5 });
  }

  /* ── stairs: two stacked flights against the left wall ───── */
  const Z_BOT = 1.8, RISERS = 16, TREAD = 0.26, Z_TOP = Z_BOT - RISERS * TREAD;
  function flight(x0, x1, base) {
    const rise = 3 / RISERS;
    for (let i = 0; i < RISERS; i++) {
      const z1 = Z_BOT - i * TREAD, z0 = z1 - TREAD, top = base + (i + 1) * rise;
      F('wood', x0, x1, top - 0.045, top, z0, z1 + 0.025);
      F('trim', x0, x1, top - rise, top - 0.045, z1 - 0.025, z1);
      F('plaster', x0, x1, top - rise - 0.14, top - rise, z0, z1);
      F('trim', x1 - 0.04, x1, top - rise - 0.14, top, z0, z1);        // stringer
      int.cyl('trim', 0.018, 0.018, 0.9, x1 - 0.03, top + 0.45, z0 + TREAD / 2, null, 0, 0, 8);
      if (base === F0) F('plaster', x1 - 0.06, x1 - 0.01, F0, top - rise, z0, z1); // closed under-stair
      solid(x1 - 0.05, x1 + 0.02, base, top + 0.95, z0, z1);
    }
    int.box('darkWood', 0.07, 0.07, Math.hypot(RISERS * TREAD, 3), x1 - 0.03, base + 2.4,
      (Z_BOT + Z_TOP) / 2, null, Math.atan(3 / (RISERS * TREAD)));
    ramp(x0, x1, Z_BOT, base, Z_TOP, base + 3);
  }

  /* ═════════ build each unit ═════════ */
  let left = -TOTAL / 2;
  UNITS.forEach((U, idx) => {
    const x0 = left, x1 = left + U.w, cx = (x0 + x1) / 2;
    left = x1;
    const first = idx === 0, last = idx === UNITS.length - 1;
    const ix0 = x0 + (first ? 0.3 : 0.12), ix1 = x1 - (last ? 0.3 : 0.12);
    const sx0 = ix0, sx1 = ix0 + 1.05;

    /* front and back façades */
    for (const dir of [1, -1]) {
      const skin = dir > 0 ? U.skin : (U.skin === 'siding' ? 'siding' : 'brickBrown');
      const doorX = cx + 1.7;
      const wins = [];
      for (const dx of [-1.9, -0.3]) wins.push([cx + dx, F0 + 0.75, 0.9, 1.7]);
      for (const dx of [-1.9, 0, 1.9]) wins.push([cx + dx, F1 + 0.7, 0.9, 1.65]);
      const holes = [hole(doorX, 1.06, F0, 2.5, true), ...wins.map(([x, y, w, h]) => hole(x, w, y, h))];
      wall(ext, skin, 'x', dir * (HD - 0.1), 0.2, x0, x1, 0, EAVE, holes, true);
      wall(int, 'plaster', 'x', dir * (HD - 0.25), 0.1, ix0, ix1, F0, EAVE, holes);
      const ry = dir > 0 ? 0 : Math.PI;
      for (const [x, y, w, h] of wins) windowUnit(place(x, y, dir * HD, ry), w, h, { shutters: dir > 0 });
      const T = place(doorX, F0, dir * HD, ry);
      makeDoor(T, 1.0, 2.15, U.door, -0.2);
      surround(T);
      porchLamp(T, -0.98, 1.75);
      stoop(doorX, dir, dir > 0);
      ext.box('stone', 1.06, 0.04, 0.34, 0, -0.02, -0.15, T);         // threshold
      // base course, water table, basement windows, cornice, gutter
      const base = (a, b) => ext.span('stone', a, b, F0 - 0.1, F0 + 0.02, Math.min(dir * HD, dir * (HD + 0.05)), Math.max(dir * HD, dir * (HD + 0.05)));
      base(x0, doorX - 0.8); base(doorX + 0.8, x1);
      for (const dx of [-1.9, -0.3]) {
        ext.box('trim', 0.85, 0.38, 0.05, cx + dx, 0.45, dir * (HD + 0.01));
        ext.box('carGlass', 0.75, 0.28, 0.02, cx + dx, 0.45, dir * (HD + 0.04));
        ext.box('trim', 0.03, 0.28, 0.02, cx + dx, 0.45, dir * (HD + 0.055));
      }
      if (!(U.gable && dir > 0)) {
        ext.box('trim', U.w, 0.22, 0.1, cx, EAVE - 0.2, dir * (HD + 0.05));
        for (let x = x0 + 0.1; x < x1; x += 0.22) ext.box('trim', 0.09, 0.09, 0.14, x, EAVE - 0.34, dir * (HD + 0.07));
        ext.box('trim', U.w, 0.12, 0.16, cx, EAVE - 0.3, dir * (HD + 0.3));   // gutter
      }
      ext.cyl('trim', 0.05, 0.05, EAVE - 0.35, x0 + 0.18, (EAVE - 0.35) / 2, dir * (HD + 0.09));
      ext.box('trim', 0.11, 0.09, 0.32, x0 + 0.18, 0.08, dir * (HD + 0.2));
    }

    /* row-end walls */
    for (const [isEnd, s, edge] of [[first, -1, x0], [last, 1, x1]]) {
      if (!isEnd) continue;
      const wins = [];
      for (const z of [-3.4, 3.1]) wins.push([z, F0 + 0.75], [z, F1 + 0.7]);
      const holes = wins.map(([z, y]) => hole(z, 0.9, y, 1.65));
      wall(ext, U.skin, 'z', edge - s * 0.1, 0.2, -HD + 0.2, HD - 0.2, 0, EAVE, holes, true);
      wall(int, 'plaster', 'z', edge - s * 0.25, 0.1, -HD + 0.3, HD - 0.3, F0, EAVE, holes);
      for (const [z, y] of wins) windowUnit(place(edge, y, z, s * Math.PI / 2), 0.9, 1.65);
      // gable triangle with attic window (shape x maps to world -z)
      const sh = new THREE.Shape([new THREE.Vector2(-HD, EAVE), new THREE.Vector2(HD, EAVE), new THREE.Vector2(0, RIDGE)]);
      const hl = new THREE.Path();
      hl.moveTo(-0.45, 7.8); hl.lineTo(-0.45, 9.1); hl.lineTo(0.45, 9.1); hl.lineTo(0.45, 7.8);
      sh.holes.push(hl);
      for (const [b, mat, off, th] of [[ext, U.skin, 0.2, 0.2], [int, 'plaster', 0.3, 0.1]]) {
        const g = new THREE.ExtrudeGeometry(sh, { depth: th, bevelEnabled: false });
        b.add(mat, g, place(s < 0 ? edge + off - th : edge - off, 0, 0, Math.PI / 2));
      }
      windowUnit(place(edge, 7.8, 0, s * Math.PI / 2), 0.9, 1.3, { shutters: false });
      for (const d of [-1, 1]) ext.box('trim', 0.09, 0.2, Math.hypot(HD + 0.35, (HD + 0.35) * TAN),
        edge + s * 0.24, (RIDGE + roofY(HD + 0.35)) / 2 - 0.08, d * (HD + 0.35) / 2, null, d * Math.atan(TAN));
    }

    /* party wall on the left side of every unit after the first */
    if (!first) {
      const sh = new THREE.Shape([[-HD + 0.3, 0], [HD - 0.3, 0], [HD - 0.3, roofY(HD - 0.3) - 0.11],
        [0, RIDGE - 0.11], [-HD + 0.3, roofY(HD - 0.3) - 0.11]].map(p => new THREE.Vector2(...p)));
      const g = new THREE.ExtrudeGeometry(sh, { depth: 0.24, bevelEnabled: false });
      int.add('plaster', g, place(x0 - 0.12, 0, 0, Math.PI / 2));
      solid(x0 - 0.12, x0 + 0.12, 0, RIDGE, -HD + 0.3, HD - 0.3);
      chimney(x0, idx % 2 ? -1.2 : -0.7);
    }

    /* roof */
    const rx0 = first ? x0 - 0.25 : x0, rx1 = last ? x1 + 0.25 : x1, over = 0.35;
    const P = (x, z) => [x, roofY(z), z];
    slab(U.roof, [P(rx0, 0), P(rx1, 0), [rx1, roofY(HD + over), -HD - over], [rx0, roofY(HD + over), -HD - over]], uvMain);
    if (U.gable) {
      const apex = 9.5, zb = HD - (apex - EAVE) / TAN;
      slab(U.roof, [P(x0, 0), P(cx, 0), P(cx, zb), P(x0, HD)], uvMain);
      slab(U.roof, [P(cx, 0), P(x1, 0), P(x1, HD), P(cx, zb)], uvMain);
      const sh = new THREE.Shape([[x0, EAVE], [x1, EAVE], [cx, apex]].map(p => new THREE.Vector2(...p)));
      const h = new THREE.Path();
      h.moveTo(cx - 0.45, 7.5); h.lineTo(cx - 0.45, 8.6); h.lineTo(cx + 0.45, 8.6); h.lineTo(cx + 0.45, 7.5);
      sh.holes.push(h);
      ext.add('siding', new THREE.ExtrudeGeometry(sh, { depth: 0.2, bevelEnabled: false }), place(0, 0, HD - 0.2));
      windowUnit(place(cx, 7.5, HD), 0.9, 1.1);
      crossGable(U.roof, cx, U.w / 2, EAVE, apex, HD + 0.25, 0.05);
      ext.box('trim', U.w, 0.16, 0.14, cx, EAVE - 0.08, HD + 0.06);
    } else {
      const holes = U.dormers.map(d => ({ u0: cx + d - 0.6, u1: cx + d + 0.6, v0: HD - (9.05 - EAVE) / TAN, v1: HD - 0.9 }));
      for (const r of splitRect(rx0, rx1, 0, HD + over, holes))
        slab(U.roof, [P(r.u0, r.v0), P(r.u1, r.v0), [r.u1, EAVE + (HD - r.v1) * TAN, r.v1], [r.u0, EAVE + (HD - r.v1) * TAN, r.v1]], uvMain);
      U.dormers.forEach(d => dormer(cx + d, U.roof));
    }
    ext.span('iron', rx0, rx1, RIDGE - 0.02, RIDGE + 0.07, -0.12, 0.12);
    ext.cyl('iron', 0.07, 0.07, 0.55, cx + 1, roofY(-2) + 0.2, -2);            // plumbing vent
    ext.cyl('steel', 0.14, 0.14, 0.12, cx + 1, roofY(-2) + 0.52, -2);
    ext.span('steel', cx - 1.4, cx - 0.8, roofY(-3) - 0.1, roofY(-3) + 0.22, -3.3, -2.8); // roof vent

    /* floors and ceilings */
    const zi = HD - 0.3, stairHole = [{ u0: sx0, u1: sx1, v0: Z_TOP, v1: Z_BOT }];
    for (const [y, holes] of [[F0, []], [F1, stairHole], [F2, stairHole]]) {
      for (const r of splitRect(ix0, ix1, -zi, zi, holes)) {
        int.span('wood', r.u0, r.u1, y - 0.04, y, r.v0, r.v1);
        int.span('plaster', r.u0, r.u1, y - 0.24, y - 0.04, r.v0, r.v1);
        walk(r.u0, r.u1, y, r.v0, r.v1);
      }
      if (y > F0) for (const z of [-zi + 0.015, zi - 0.015]) if (y < F2) F('trim', ix0, ix1, y, y + 0.1, z - 0.015, z + 0.015);
      for (const x of [ix0 + 0.015, ix1 - 0.015]) F('trim', x - 0.015, x + 0.015, y, y + 0.1, -zi, zi);  // baseboards
    }
    flight(sx0, sx1, F0);
    flight(sx0, sx1, F1);
    solid(sx0, sx1, F0, F1 - 0.35, Z_TOP - 0.05, Z_TOP + 0.02);
    F('plaster', sx0, sx1, F0, F1 - 0.24, Z_TOP - 0.03, Z_TOP + 0.02);
    // attic guard rail round the stair opening
    for (let z = Z_TOP; z <= Z_BOT; z += 0.14) int.cyl('trim', 0.018, 0.018, 0.95, sx1, F2 + 0.475, z, null, 0, 0, 8);
    for (let x = sx0 + 0.1; x < sx1; x += 0.14) int.cyl('trim', 0.018, 0.018, 0.95, x, F2 + 0.475, Z_BOT, null, 0, 0, 8);
    F('darkWood', sx1 - 0.035, sx1 + 0.035, F2 + 0.95, F2 + 1.02, Z_TOP, Z_BOT);
    F('darkWood', sx0, sx1, F2 + 0.95, F2 + 1.02, Z_BOT - 0.035, Z_BOT + 0.035);
    solid(sx1 - 0.04, sx1 + 0.04, F2, F2 + 1, Z_TOP, Z_BOT);
    solid(sx0, sx1, F2, F2 + 1, Z_BOT - 0.04, Z_BOT + 0.04);

    /* ── ground floor: living room + kitchen/dining ── */
    wall(int, 'plaster', 'x', 0, 0.1, sx1, ix1, F0, F1 - 0.24,
      [{ u0: sx1 + 0.1, u1: cx - 0.4, v0: F0, v1: F0 + 2.35, door: true }], true);
    const sofa = idx % 2 ? 'fabricTan' : 'fabricBlue', sxp = cx + 0.45;
    F('rug', sxp - 1.3, sxp + 1.3, F0, F0 + 0.012, 1.0, 3.2);
    F(sofa, sxp - 1, sxp + 1, F0 + 0.12, F0 + 0.45, 2.65, 3.45, true);
    F(sofa, sxp - 1, sxp + 1, F0 + 0.45, F0 + 0.95, 3.22, 3.45);
    for (const s of [-1, 1]) F(sofa, sxp + s * 0.99 - 0.11, sxp + s * 0.99 + 0.11, F0 + 0.12, F0 + 0.68, 2.65, 3.45);
    for (const s of [-0.45, 0.45]) F(sofa, sxp + s - 0.43, sxp + s + 0.43, F0 + 0.45, F0 + 0.58, 2.68, 3.2);
    table(sxp, F0, 1.85, 1.1, 0.55, 0.42);
    F('darkWood', sxp - 0.85, sxp + 0.85, F0, F0 + 0.48, 0.06, 0.5, true);
    F('rubber', sxp - 0.7, sxp + 0.7, F0 + 0.72, F0 + 1.55, 0.06, 0.11);
    F('screen', sxp - 0.66, sxp + 0.66, F0 + 0.76, F0 + 1.51, 0.11, 0.115);
    bookshelf(ix1 - 0.62, F0, 0.05, 1.0);
    prop('mug', sxp + 0.2, F0 + 0.42, 1.85, [['ceramic', cy(0.045, 0.04, 0.1), 0, 0.05, 0]]);
    plant(ix1 - 0.35, F0, 4.35);
    ceilingLight(cx + 0.3, F1 - 0.24, 2.4);

    const kx = ix1 - 0.62;
    F('tile', sx1, ix1, F0, F0 + 0.006, -zi, -0.06);
    F('trim', kx, ix1, F0, F0 + 0.86, -3.9, -1.5, true);
    F('stone', kx - 0.04, ix1, F0 + 0.86, F0 + 0.91, -3.92, -1.48);
    F('trim', ix1 - 0.34, ix1, F0 + 1.5, F0 + 2.3, -3.9, -1.5);
    for (let z = -3.9; z < -1.6; z += 0.6) {
      F('steel', kx - 0.025, kx, F0 + 0.7, F0 + 0.73, z + 0.2, z + 0.4);
      F('stone', kx - 0.008, kx, F0 + 0.08, F0 + 0.84, z - 0.005, z + 0.005);
    }
    F('steel', kx + 0.08, ix1 - 0.1, F0 + 0.91, F0 + 0.918, -3.5, -2.9);       // sink
    int.cyl('steel', 0.018, 0.018, 0.3, ix1 - 0.1, F0 + 1.06, -3.2);
    F('steel', kx + 0.05, ix1 - 0.2, F0 + 1.19, F0 + 1.22, -3.215, -3.185);
    F('rubber', kx + 0.04, ix1 - 0.06, F0 + 0.91, F0 + 0.925, -2.4, -1.75);   // hob
    for (const z of [-2.24, -1.9]) for (const x of [kx + 0.18, kx + 0.42]) int.cyl('iron', 0.09, 0.09, 0.02, x, F0 + 0.935, z);
    F('steel', ix1 - 0.72, ix1, F0, F0 + 1.9, -1.4, -0.65, true);             // fridge
    F('iron', ix1 - 0.75, ix1 - 0.72, F0 + 0.9, F0 + 1.55, -1.3, -1.27);
    const tx = cx - 0.45;
    table(tx, F0, -2.6, 1.0, 1.3, 0.76);
    chair(tx, F0, -3.45, 0); chair(tx, F0, -1.75, Math.PI);
    chair(tx - 0.7, F0, -2.6, Math.PI / 2); chair(tx + 0.7, F0, -2.6, -Math.PI / 2);
    prop('bowl', tx, F0 + 0.76, -2.6, [['ceramic', cy(0.16, 0.08, 0.09), 0, 0.045, 0]]);
    extinguisher(ix1 - 0.15, F0, -4.35);
    ceilingLight(cx, F1 - 0.24, -2.4);

    /* ── first floor: bedroom, office, bathroom ── */
    const dX = cx - 0.45;
    wall(int, 'plaster', 'x', 0.2, 0.1, sx1, ix1, F1, F2 - 0.24, [hole(dX, 0.96, F1, 2.15, true)], true);
    makeDoor(place(dX, F1, 0.2), 0.94, 2.13, 'trim', 0);
    bed(ix1 - 1.12, F1, 2.5, sofa);
    F('darkWood', ix1 - 0.55, ix1 - 0.05, F1, F1 + 0.55, 3.4, 3.95, true);
    int.cyl('brass', 0.02, 0.07, 0.3, ix1 - 0.3, F1 + 0.7, 3.68);
    int.cyl('lamp', 0.11, 0.16, 0.2, ix1 - 0.3, F1 + 0.95, 3.68);
    F('darkWood', ix1 - 1.5, ix1 - 0.1, F1, F1 + 2.1, 0.26, 0.82, true);      // wardrobe
    for (const x of [ix1 - 0.86, ix1 - 0.74]) F('brass', x - 0.01, x + 0.01, F1 + 0.9, F1 + 1.2, 0.82, 0.85);
    F('rug', cx - 0.9, cx + 0.7, F1, F1 + 0.012, 1.6, 3.4);
    ceilingLight(cx + 0.3, F2 - 0.24, 2.4);

    table(cx - 0.45, F1, -4.3, 1.3, 0.65, 0.75);
    F('rubber', cx - 0.8, cx - 0.1, F1 + 0.87, F1 + 1.29, -4.5, -4.46);
    F('screen', cx - 0.77, cx - 0.13, F1 + 0.9, F1 + 1.26, -4.46, -4.455);
    F('rubber', cx - 0.49, cx - 0.41, F1 + 0.75, F1 + 0.9, -4.5, -4.47);
    F('rubber', cx - 0.7, cx - 0.2, F1 + 0.75, F1 + 0.775, -4.2, -4.05);
    chair(cx - 0.45, F1, -3.65, Math.PI);

    const bX = cx + 0.9;
    wall(int, 'plaster', 'z', bX, 0.1, -zi, -2.2, F1, F2 - 0.24, [hole(-3.25, 0.86, F1, 2.15, true)], true);
    wall(int, 'plaster', 'x', -2.2, 0.1, bX - 0.05, ix1, F1, F2 - 0.24, [], true);
    makeDoor(place(bX, F1, -3.25, -Math.PI / 2), 0.84, 2.13, 'trim', 0);
    F('tile', bX + 0.05, ix1, F1, F1 + 0.006, -zi, -2.25);
    F('ceramic', ix1 - 0.75, ix1, F1, F1 + 0.55, -zi, -3.2, true);             // tub
    F('tile', ix1 - 0.66, ix1 - 0.09, F1 + 0.551, F1 + 0.556, -4.6, -3.3);
    F('steel', ix1 - 0.4, ix1 - 0.34, F1 + 0.55, F1 + 0.75, -4.62, -4.5);
    F('ceramic', bX + 0.25, bX + 0.65, F1, F1 + 0.42, -4.5, -4.0, true);       // WC
    F('ceramic', bX + 0.2, bX + 0.7, F1 + 0.4, F1 + 0.85, -zi, -4.5);
    F('darkWood', ix1 - 0.8, ix1 - 0.05, F1, F1 + 0.82, -2.75, -2.25, true);   // vanity
    F('ceramic', ix1 - 0.83, ix1 - 0.03, F1 + 0.82, F1 + 0.88, -2.78, -2.25);
    F('steel', ix1 - 0.72, ix1 - 0.13, F1 + 1.15, F1 + 1.95, -2.27, -2.25);    // mirror
    ceilingLight((bX + ix1) / 2, F2 - 0.24, -3.4);
    ceilingLight(cx - 0.6, F2 - 0.24, -2.5);

    /* ── attic: den and storage ── */
    for (const z of [3.25, -3.25]) {
      const gaps = z > 0 ? (U.dormers || [0]).map(d => hole(cx + d, 1.1, F2, 3)) : [];
      wall(int, 'plaster', 'x', z, 0.08, z > 0 || true ? sx0 : ix0, ix1, F2, roofY(z) - 0.11, gaps);
      solid(ix0, ix1, F2, F2 + 2, z - 0.05, z + 0.05);
    }
    bed(ix1 - 1.12, F2, -1.9, 'fabricTan');
    table(cx, F2, 2.7, 1.2, 0.6, 0.74);
    chair(cx, F2, 2.05, 0);
    bookshelf(cx - 0.3, F2, -3.2, 1.1);
    carton(ix1 - 0.45, F2, 0.6, 0.5); carton(ix1 - 0.45, F2 + 0.4, 0.62, 0.36); carton(ix1 - 1.05, F2, 0.8, 0.42);
    int.cyl('trim', 0.2, 0.2, 0.04, cx, RIDGE - 0.14, 0);
    int.cyl('iron', 0.01, 0.01, 0.6, cx, RIDGE - 0.45, 0);
    int.cyl('lamp', 0.09, 0.2, 0.18, cx, RIDGE - 0.8, 0);
    anchors.push({ p: new THREE.Vector3(cx, RIDGE - 1.1, 0), type: 'int', power: 9, range: 8 });

    /* ── yard: walk, mulch beds, shrubs, utilities ── */
    const dX2 = cx + 1.7;
    ext.span('concrete', dX2 - 0.65, dX2 + 0.65, 0.02, 0.055, HD + 1.1, 10);
    ext.span('mulch', x0 + 0.3, dX2 - 0.95, 0.02, 0.07, HD, HD + 1.0);
    for (let x = x0 + 0.75; x < dX2 - 1.2; x += 0.75) shrub(x, HD + 0.52, rr(0.27, 0.4));
    shrub(x1 - 0.3, HD + 0.55, 0.3);
    ext.span('concrete', dX2 - 0.6, dX2 + 0.6, 0.02, 0.05, -HD - 3.6, -HD - 2.4);
    ext.span('steel', cx - 2.5, cx - 1.7, 0.05, 0.75, -HD - 1.0, -HD - 0.3);    // AC condenser
    solid(cx - 2.5, cx - 1.7, 0, 0.8, -HD - 1.0, -HD - 0.3);
    for (let y = 0.15; y < 0.7; y += 0.07) ext.span('iron', cx - 2.45, cx - 1.75, y, y + 0.02, -HD - 1.02, -HD - 1.0);
    ext.cyl('iron', 0.28, 0.28, 0.03, cx - 2.1, 0.77, -HD - 0.65);
    ext.span('steel', cx - 1.3, cx - 0.95, 1.0, 1.5, -HD - 0.12, -HD);          // meter
    ext.cyl('iron', 0.025, 0.025, 1.0, cx - 1.12, 0.5, -HD - 0.06);
    const bin = (x, mat) => prop('bin', x, 0, -HD - 1.6, [[mat, bx(0.55, 0.9, 0.6), 0, 0.52, 0],
      ['rubber', bx(0.6, 0.08, 0.66), 0, 1.01, 0], ['rubber', bx(0.6, 0.14, 0.12), 0, 0.07, -0.24]], exterior);
    bin(cx - 0.6, 'plastic'); bin(cx + 0.1, 'blueBin');
    if (idx % 2 === 0) carton(dX2 + 0.5, F0, HD + 0.65, 0.36, exterior);
    else plant(dX2 + 0.55, F0, HD + 0.4, exterior);
  });

  /* ═════════ site ═════════ */
  function foliage(x, y, z, rx, ry, count, size) {
    for (let i = 0; i < count; i++) {
      const u = rnd() * Math.PI * 2, v = Math.acos(rr(-1, 1)), r = Math.cbrt(rr(0.35, 1));
      const m = new THREE.Matrix4().compose(
        new THREE.Vector3(x + Math.sin(v) * Math.cos(u) * rx * r, y + Math.cos(v) * ry * r, z + Math.sin(v) * Math.sin(u) * rx * r),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(rr(-1.5, 1.5), rr(0, 6.3), rr(-1.5, 1.5))),
        new THREE.Vector3().setScalar(size * rr(0.7, 1.3)));
      leaves.push({ m, c: new THREE.Color().setHSL(rr(0.21, 0.29), rr(0.35, 0.55), rr(0.22, 0.42)) });
    }
  }
  function shrub(x, z, r) { foliage(x, r * 0.85, z, r, r, 160, 0.14); }
  function tree(x, z, s) {
    ext.cyl('bark', 0.1 * s, 0.18 * s, 2.6 * s, x, 1.3 * s, z);
    for (let i = 0; i < 4; i++) ext.cyl('bark', 0.03 * s, 0.07 * s, 1.3 * s,
      x + Math.cos(i * 1.6) * 0.35 * s, 2.7 * s, z + Math.sin(i * 1.6) * 0.35 * s,
      null, Math.sin(i * 1.6) * 0.6, -Math.cos(i * 1.6) * 0.6);
    foliage(x, 3.6 * s, z, 1.5 * s, 1.4 * s, 1100, 0.3);
    solid(x - 0.2, x + 0.2, 0, 3, z - 0.2, z + 0.2);
  }

  const L = -TOTAL / 2 - 7, R = TOTAL / 2 + 7;
  ext.span('grass', L, R, -0.2, 0.02, -HD - 6, 10);
  ext.span('concrete', L, R, -0.2, 0.05, 10, 11.8);
  ext.span('grass', L, R, -0.2, 0.03, 11.8, 13);
  ext.span('stone', L, R, -0.2, 0.1, 13, 13.2);
  ext.span('asphalt', L, R, -0.2, 0.012, 13.2, 20.5);
  ext.span('stone', L, R, -0.2, 0.1, 20.5, 20.7);
  for (let x = L + 1; x < R - 2; x += 5) ext.span('trim', x, x + 2.4, 0.012, 0.016, 16.8, 16.92);
  walk(L, R, 0.02, -HD - 6, 10); walk(L, R, 0.05, 10, 13); walk(L, R, 0.012, 13, 20.7);

  // white picket fence: left side yard and front-left corner
  function fence(ax, az, bx_, bz) {
    const len = Math.hypot(bx_ - ax, bz - az), ry = -Math.atan2(bz - az, bx_ - ax);
    const T = place(ax, 0, az, ry);
    for (let d = 0; d <= len; d += 0.17) {
      ext.box('trim', 0.075, 0.82, 0.025, d, 0.46, 0, T);
      ext.box('trim', 0.053, 0.053, 0.025, d, 0.87, 0, T, 0, 0, Math.PI / 4);
    }
    for (let d = 0; d <= len; d += 1.87) ext.box('trim', 0.11, 1.05, 0.11, d, 0.52, -0.05, T);
    for (const y of [0.28, 0.68]) ext.box('trim', len, 0.07, 0.035, len / 2, y, -0.03, T);
    solid(Math.min(ax, bx_) - 0.06, Math.max(ax, bx_) + 0.06, 0, 1, Math.min(az, bz) - 0.06, Math.max(az, bz) + 0.06);
  }
  const FX = -TOTAL / 2 - 4.5;
  fence(FX, -HD - 3, FX, 9.6);
  fence(FX, 9.6, -TOTAL / 2 + 0.2, 9.6);

  [[-TOTAL / 2 - 2.5, -6, 1.25], [-TOTAL / 2 - 2.6, 3, 0.9], [-9, 12.4, 0.7], [-2.5, 12.4, 0.65],
   [6, 12.4, 0.7], [13, 12.4, 0.65], [TOTAL / 2 + 3, 1, 1.1]].forEach(a => tree(...a));

  function car(x, z, paint) {
    const T = place(x, 0, z);
    const extrude = (mat, pts, width, bevel) => {
      const sh = new THREE.Shape(pts.map(p => new THREE.Vector2(...p)));
      const g = new THREE.ExtrudeGeometry(sh, { depth: width, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 3 });
      g.translate(0, 0, -width / 2);
      ext.add(mat, g, T.clone());
    };
    extrude(paint, [[-2.25, 0.38], [2.2, 0.38], [2.28, 0.68], [1.95, 0.84], [1.05, 0.96], [-1.45, 1.0], [-2.2, 0.9]], 1.66, 0.09);
    extrude('carGlass', [[-1.45, 1.02], [1.05, 0.98], [0.38, 1.4], [-0.72, 1.43]], 1.52, 0.05);
    extrude(paint, [[-0.78, 1.43], [0.4, 1.4], [0.24, 1.48], [-0.64, 1.5]], 1.48, 0.05);
    for (const s of [-1, 1]) {
      ext.box(paint, 0.09, 0.45, 0.04, -0.17, 1.2, s * 0.82, T);
      ext.box(paint, 0.2, 0.11, 0.18, 0.95, 1.05, s * 0.95, T);
      ext.box('steel', 0.18, 0.03, 0.03, -0.45, 0.88, s * 0.93, T);
      ext.box('lamp', 0.07, 0.13, 0.38, 2.31, 0.66, s * 0.55, T);
      ext.box('tail', 0.07, 0.13, 0.4, -2.32, 0.8, s * 0.55, T);
      for (const wx of [-1.45, 1.45]) {
        ext.cyl('rubber', 0.35, 0.35, 0.25, wx, 0.36, s * 0.82, T, Math.PI / 2, 0, 24);
        ext.cyl('steel', 0.23, 0.23, 0.26, wx, 0.36, s * 0.825, T, Math.PI / 2, 0, 20);
        ext.cyl('iron', 0.08, 0.08, 0.28, wx, 0.36, s * 0.83, T, Math.PI / 2);
      }
    }
    solid(x - 2.4, x + 2.4, 0, 1.5, z - 0.97, z + 0.97);
  }
  car(-6.5, 14.4, 'carDark'); car(5.5, 14.5, 'carSilver'); car(14, 19, 'carSilver');

  for (const [i, x] of [-TOTAL / 2 - 0.5, TOTAL / 2 - 4].entries()) prop('cone', x, 0.012, 13.6 + i * 0.3,
    [['red', cy(0.03, 0.16, 0.55), 0, 0.31, 0], ['linen', cy(0.075, 0.1, 0.1), 0, 0.33, 0], ['rubber', bx(0.4, 0.05, 0.4), 0, 0.025, 0]], exterior);

  /* ── finalise ────────────────────────────────────────────── */
  ext.build(exterior);
  int.build(interior);

  const lc = canvas(64), lg = lc.getContext('2d');
  lg.fillStyle = '#fff'; lg.beginPath(); lg.ellipse(32, 32, 30, 16, 0, 0, Math.PI * 2); lg.fill();
  lg.strokeStyle = '#999'; lg.lineWidth = 2; lg.beginPath(); lg.moveTo(2, 32); lg.lineTo(62, 32); lg.stroke();
  const leafTex = new THREE.CanvasTexture(lc); leafTex.colorSpace = THREE.SRGBColorSpace;
  const leafMesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1),
    new THREE.MeshStandardMaterial({ map: leafTex, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.85 }), leaves.length);
  leaves.forEach((l, i) => { leafMesh.setMatrixAt(i, l.m); leafMesh.setColorAt(i, l.c); });
  leafMesh.castShadow = leafMesh.receiveShadow = true;
  exterior.add(leafMesh);

  // Fixed light pool (constant count = no shader recompiles), moved to the nearest fixtures.
  const makePool = (n, group, color) => Array.from({ length: n }, () => {
    const l = new THREE.PointLight(color, 0, 8, 2); group.add(l); return l;
  });
  const pools = { int: makePool(6, interiorLights, '#ffd9a8'), ext: makePool(4, exteriorLights, '#ffb867') };
  let night = 0, lightTimer = 0;
  const local = new THREE.Vector3();

  function assignLights(camera) {
    local.copy(camera.position); root.worldToLocal(local);
    for (const type of ['int', 'ext']) {
      const near = anchors.filter(a => a.type === type)
        .sort((a, b) => a.p.distanceToSquared(local) - b.p.distanceToSquared(local));
      pools[type].forEach((l, i) => {
        const a = near[i];
        l.position.copy(a.p); l.distance = a.range;
        l.intensity = a.power * (type === 'int' ? 0.25 + night * 0.75 : night);
      });
    }
  }

  function setTimeOfDay(hour) {
    const s = THREE.MathUtils.smoothstep;
    night = Math.max(1 - s(hour, 5.5, 7.5), s(hour, 17.5, 20));
    M.lamp.emissiveIntensity = 0.4 + night * 1.8;
    M.porchGlow.emissiveIntensity = 0.05 + night * 3;
    M.screen.emissiveIntensity = 0.5 + night * 0.7;
    lightTimer = 0;
  }

  const colliders = [];
  function refreshColliders() {
    root.updateMatrixWorld(true);
    colliders.length = 0;
    for (const b of solids) colliders.push(b.clone().applyMatrix4(root.matrixWorld));
    for (const d of doors) colliders.push(d.box.setFromObject(d.pivot));
  }

  function update(dt, camera) {
    for (const d of doors) {
      const target = d.open ? Math.PI * 0.52 : 0;
      if (d.angle === target) continue;
      d.angle = THREE.MathUtils.damp(d.angle, target, 7, dt);
      if (Math.abs(d.angle - target) < 0.002) d.angle = target;
      d.pivot.rotation.y = d.angle;
      d.pivot.updateMatrixWorld(true);
      d.box.setFromObject(d.pivot);
    }
    if ((lightTimer -= dt) <= 0) {
      lightTimer = 0.25;
      assignLights(camera);
      interior.visible = camera.position.distanceTo(root.position) < 130;
    }
  }

  const ray = new THREE.Raycaster();
  function interact(camera) {
    ray.setFromCamera(new THREE.Vector2(), camera);
    ray.far = 2.8;
    const hit = ray.intersectObjects([dynamic, exterior, interior], true)
      .find(h => h.object.material !== M.glass && !h.object.isInstancedMesh);
    const door = hit?.object.userData.door;
    if (door) door.open = !door.open;
    return !!door;
  }

  scene.add(root);
  refreshColliders();
  setTimeOfDay(options.hour ?? 14);

  return { group: root, colliders, walkables, doors, pickables, interiorLights, exteriorLights,
    update, interact, setTimeOfDay, refreshColliders };
}