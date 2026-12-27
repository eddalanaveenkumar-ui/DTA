// createBuilding.js: enterable beachfront villa for Three.js r160+
// Units are metres. Origin (0,0,0) is the house centre at beach/ground level. +Z faces the ocean.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const FL1 = 1.2;          // ground-floor / terrace height
const H = 3.4;            // storey height
const FL2 = FL1 + H;      // upper floor
const TOP = FL2 + H;      // top of upper walls
const T = 0.3;            // wall thickness

/* ------------------------------------------------------------------ */
/* Procedural PBR textures                                             */
/* ------------------------------------------------------------------ */
let seed = 1337;
const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const rr = (a, b) => a + rand() * (b - a);
const clamp01 = v => Math.min(1, Math.max(0, v));
const NOISE = new Float32Array(65536).map(() => rand());

function vnoise(x, y, p) {
  const xi = Math.floor(x), yi = Math.floor(y);
  let fx = x - xi, fy = y - yi;
  fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
  const h = (i, j) => NOISE[(((j % p) + p) % p * 257 + ((i % p) + p) % p) & 65535];
  const a = h(xi, yi), b = h(xi + 1, yi), c = h(xi, yi + 1), d = h(xi + 1, yi + 1);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}
function fbm(u, v, f, oct = 4) {          // tileable for integer f
  let s = 0, amp = 0.5, tot = 0;
  for (let i = 0; i < oct; i++) {
    s += amp * vnoise(u * f, v * f, f); tot += amp; amp *= 0.5; f *= 2;
  }
  return s / tot;
}
const hex = h => [(h >> 16) & 255, (h >> 8) & 255, h & 255];

// fn(u,v) returns [colorRGB, brightness, height 0..1, roughness, metalness]
function makePBR(size, fn, bump = 2) {
  const canvases = [0, 1, 2, 3].map(() => {
    const c = document.createElement('canvas'); c.width = c.height = size; return c;
  });
  const ctx = canvases.map(c => c.getContext('2d'));
  const img = ctx.map(c => c.createImageData(size, size));
  const height = new Float32Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = y * size + x, k = i * 4;
    const [col, br, h, rough, metal = 0] = fn(x / size, y / size);
    height[i] = h;
    for (let n = 0; n < 3; n++) {
      img[0].data[k + n] = col[n] * br;
      img[2].data[k + n] = clamp01(rough) * 255;
      img[3].data[k + n] = clamp01(metal) * 255;
    }
    img[0].data[k + 3] = img[2].data[k + 3] = img[3].data[k + 3] = 255;
  }
  const at = (x, y) => height[((y + size) % size) * size + ((x + size) % size)];
  const s = bump * size / 512;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const nx = (at(x - 1, y) - at(x + 1, y)) * s, ny = (at(x, y + 1) - at(x, y - 1)) * s;
    const l = Math.hypot(nx, ny, 1), k = (y * size + x) * 4;
    img[1].data.set([(nx / l * 0.5 + 0.5) * 255, (ny / l * 0.5 + 0.5) * 255, (1 / l * 0.5 + 0.5) * 255, 255], k);
  }
  const [map, normalMap, roughnessMap, metalnessMap] = canvases.map((c, i) => {
    ctx[i].putImageData(img[i], 0, 0);
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    if (i === 0) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  });
  return { map, normalMap, roughnessMap, metalnessMap };
}

function buildMaterials(q) {
  const big = Math.round(1024 * q), small = Math.round(512 * q);
  const std = (tex, tile, extra = {}) => {
    const m = new THREE.MeshStandardMaterial({ ...tex, roughness: 1, metalness: 1, ...extra });
    m.userData.tile = tile;
    return m;
  };
  const flat = (color, roughness = 0.7, metalness = 0, extra = {}) =>
    new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });

  const plasterTex = (base, size) => makePBR(size, (u, v) => {
    const grain = fbm(u, v, 64, 3), blotch = fbm(u, v, 4, 4);
    const streak = fbm(u * 8, v, 4, 3);
    return [hex(base), 0.91 + blotch * 0.12 + grain * 0.05 - Math.max(0, streak - 0.62) * 0.18,
      grain, 0.82 + grain * 0.15];
  }, 1.6);

  const planks = (base, rows) => makePBR(big, (u, v) => {
    const row = Math.floor(v * rows), off = NOISE[row * 31];
    const pu = (u * 2 + off) % 1, id = Math.floor(u * 2 + off) % 2;
    const gap = (v * rows % 1) < 0.025 || pu < 0.004;
    const grain = fbm(u, v * 8 + fbm(u, v, 4, 2), 8, 4);
    const tone = 0.82 + NOISE[row * 97 + id] * 0.3;
    return [hex(base), gap ? 0.45 : tone * (0.8 + grain * 0.4), gap ? 0 : 0.7 + grain * 0.15, 0.38 + grain * 0.25];
  }, 2.5);

  const pavers = (base, n, grout, rough) => makePBR(big, (u, v) => {
    const i = Math.floor(u * n), j = Math.floor(v * n);
    const edge = (u * n % 1) < grout || (v * n % 1) < grout;
    const vein = fbm(u, v * 4, 6, 5), pit = fbm(u, v, 96, 2);
    const br = edge ? 0.72 : 0.86 + NOISE[j * 17 + i] * 0.12 + vein * 0.12 - (pit > 0.74 ? 0.1 : 0);
    return [hex(base), br, edge ? 0.1 : 0.8 - (pit > 0.74 ? 0.3 : 0), rough + pit * 0.15];
  }, 3);

  const M = {
    stucco: std(plasterTex(0xeadcc0, big), 2.5),
    plaster: std(plasterTex(0xf3efe7, small), 2.5),
    trim: std(plasterTex(0xfaf4e6, small), 1.5),
    stone: std(pavers(0xdccdb0, 4, 0.012, 0.6), 2.4),
    marble: std(makePBR(small, (u, v) => {
      const n = fbm(u, v, 4, 5);
      const vein = Math.pow(1 - Math.abs(Math.sin((u * 2 + n * 2.4) * Math.PI * 2)), 8);
      return [hex(0xf1eee9), 1 - vein * 0.28 - n * 0.06, 0.5, 0.12 + vein * 0.1];
    }, 0.3), 1.5),
    floor: std(planks(0xb8895c, 10), 2),
    wood: std(planks(0x80512f, 6), 1.6),
    roof: std(makePBR(big, (u, v) => {
      const n = fbm(u, v, 8, 5), moss = fbm(u, v, 3, 4);
      return [hex(moss > 0.64 ? 0x9a6a4a : 0xbd6a43), 0.78 + n * 0.45, n, 0.72 + n * 0.2];
    }, 2), 1.4, { side: THREE.DoubleSide }),
    bronze: std(makePBR(small, (u, v) => {
      const n = fbm(u, v, 32, 3);
      return [hex(0x4a3d30), 0.85 + n * 0.3, n, 0.3 + n * 0.25, 0.75];
    }, 0.6), 1),
    steel: std(makePBR(small, (u, v) => {
      const n = fbm(u, v * 32, 4, 3);
      return [hex(0xc4c8cb), 0.85 + n * 0.3, n, 0.22 + n * 0.2, 0.9];
    }, 0.4), 1),
    fabric: std(makePBR(small, (u, v) => {
      const w = (Math.sin(u * 600) * Math.sin(v * 600)) * 0.5 + 0.5;
      return [hex(0xf2eee6), 0.9 + w * 0.08 + fbm(u, v, 8, 3) * 0.06, w, 0.93];
    }, 1), 0.8),
    blue: std(makePBR(small, (u, v) => {
      const w = (Math.sin(u * 500) * Math.sin(v * 500)) * 0.5 + 0.5;
      return [hex(0x3f6f8c), 0.85 + w * 0.2, w, 0.92];
    }, 1), 0.8),
    rug: std(makePBR(small, (u, v) => {
      const d = Math.abs(u - 0.5) + Math.abs(v - 0.5);
      const band = Math.floor(d * 14) % 3, n = fbm(u, v, 128, 2);
      return [hex([0xd9cdb6, 0xb59b79, 0x6f8490][band]), 0.85 + n * 0.3, n, 0.97];
    }, 2), 3),
    sand: std(makePBR(big, (u, v) => {
      const n = fbm(u, v, 128, 3), dune = fbm(u, v, 6, 5);
      const ripple = Math.sin((v * 24 + dune * 5) * Math.PI * 2) * 0.5 + 0.5;
      return [hex(0xe6d0a3), 0.84 + n * 0.18 + dune * 0.12, n * 0.5 + ripple * 0.25 + dune, 0.95];
    }, 2.5), 6),
    poolTile: std(makePBR(small, (u, v) => {
      const e = (u * 20 % 1) < 0.08 || (v * 20 % 1) < 0.08;
      const id = Math.floor(v * 20) * 29 + Math.floor(u * 20);
      return [hex(e ? 0xd5eef0 : 0x2fb4c6), 0.82 + NOISE[id] * 0.3, e ? 0 : 1, 0.15];
    }, 1.5), 1),
    hedge: std(makePBR(small, (u, v) => {
      const a = fbm(u, v, 24, 3), b = fbm(u, v, 64, 2);
      return [hex(0x4f7a32), 0.35 + a * 0.6 + b * 0.55, a + b, 0.85];
    }, 5), 1.2),
    glass: new THREE.MeshPhysicalMaterial({
      color: 0x9fd0dc, roughness: 0.04, metalness: 0.1, transparent: true,
      opacity: 0.24, side: THREE.DoubleSide, depthWrite: false
    }),
    water: new THREE.MeshPhysicalMaterial({
      color: 0x25c3d6, roughness: 0.03, transparent: true, opacity: 0.62, depthWrite: false
    }),
    ocean: flat(0x1c8fa6, 0.12, 0.1),
    foam: flat(0xf4fbfb, 0.8, 0, { transparent: true, opacity: 0.8 }),
    leaf: flat(0x4d7f2c, 0.7, 0, { side: THREE.DoubleSide }),
    grass: flat(0x9a9d55, 0.9, 0, { side: THREE.DoubleSide }),
    trunk: flat(0x8a6c4c, 0.95),
    black: flat(0x14161a, 0.25, 0.3),
    red: flat(0xb3201a, 0.35, 0.2),
    pot: flat(0xc07a52, 0.8),
    screen: flat(0x0a1018, 0.15, 0, { emissive: 0x3a78b0, emissiveIntensity: 0.6 }),
    lamp: flat(0xfff3da, 0.4, 0, { emissive: 0xffc97a, emissiveIntensity: 1 }),
    porch: flat(0xfff3da, 0.4, 0, { emissive: 0xffb45c, emissiveIntensity: 0 })
  };
  M.water.normalMap = makePBR(small, (u, v) => [[0, 0, 0], 1, fbm(u, v, 8, 4), 0], 6).normalMap;
  M.water.normalScale.set(0.35, 0.35);
  M.water.userData.tile = 4;
  M.glass.userData.noShadow = M.water.userData.noShadow = true;
  return M;
}

/* ------------------------------------------------------------------ */
/* Main factory                                                        */
/* ------------------------------------------------------------------ */
export function createBuilding(scene, materials = {}, options = {}) {
  const {
    position = new THREE.Vector3(), rotationY = 0,   // use 90° steps so AABBs stay tight
    textureQuality = 1, includeBeach = true, includeLandscaping = true,
    lodDistance = 120
  } = options;
  seed = 4242;
  const M = Object.assign(buildMaterials(textureQuality), materials);

  const group = new THREE.Group(); group.name = 'BeachfrontVilla';
  group.position.copy(position); group.rotation.y = rotationY;
  const shell = new THREE.Group(), interior = new THREE.Group();
  const interiorLights = new THREE.Group(), exteriorLights = new THREE.Group();
  group.add(shell, interior, interiorLights, exteriorLights);

  const localBoxes = [], colliders = [], walkables = [], doors = [], pickables = [];
  const shellBins = new Map(), interiorBins = new Map();
  let bins = shellBins, frame = null;

  /* ---------- geometry core ---------- */
  function put(geo, mat) {
    if (frame) geo.applyMatrix4(frame);
    if (geo.index) geo = geo.toNonIndexed();
    geo.clearGroups();
    if (!bins.has(mat)) bins.set(mat, []);
    bins.get(mat).push(geo);
  }
  function flush(map, parent) {
    for (const [mat, list] of map) {
      const mesh = new THREE.Mesh(mergeGeometries(list, false), mat);
      mesh.castShadow = !mat.userData.noShadow;
      mesh.receiveShadow = true;
      parent.add(mesh);
      list.forEach(g => g.dispose());
    }
    map.clear();
  }
  // World-scaled planar UVs so textures never stretch
  function planarUV(geo, tile = 2) {
    const p = geo.attributes.position, n = geo.attributes.normal, uv = geo.attributes.uv;
    for (let i = 0; i < p.count; i++) {
      const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
      if (ax >= ay && ax >= az) uv.setXY(i, p.getZ(i) / tile, p.getY(i) / tile);
      else if (ay >= az) uv.setXY(i, p.getX(i) / tile, p.getZ(i) / tile);
      else uv.setXY(i, p.getX(i) / tile, p.getY(i) / tile);
    }
  }
  function box(mat, x, y, z, w, h, d, r = 0, ry = 0) {
    r = Math.min(r, w / 2.05, h / 2.05, d / 2.05);
    const g = r > 0 ? new RoundedBoxGeometry(w, h, d, 2, r) : new THREE.BoxGeometry(w, h, d);
    if (ry) g.rotateY(ry);
    g.translate(x, y, z);
    planarUV(g, mat.userData.tile);
    put(g, mat);
  }
  // Box with a separate material per face: [+x,-x,+y,-y,+z,-z]
  function box6(mats, x, y, z, w, h, d) {
    const src = new THREE.BoxGeometry(w, h, d).toNonIndexed();
    src.translate(x, y, z);
    mats.forEach((mat, f) => {
      const g = new THREE.BufferGeometry();
      for (const k of ['position', 'normal', 'uv']) {
        const a = src.attributes[k], s = a.itemSize;
        g.setAttribute(k, new THREE.BufferAttribute(a.array.slice(f * 6 * s, (f + 1) * 6 * s), s));
      }
      planarUV(g, mat.userData.tile);
      put(g, mat);
    });
  }
  function cyl(mat, x, y, z, rt, rb, h, seg = 16) {
    const g = new THREE.CylinderGeometry(rt, rb, h, seg);
    g.translate(x, y, z); put(g, mat);
  }
  function ball(mat, x, y, z, r, sx = 1, sy = 1, sz = 1) {
    const g = new THREE.SphereGeometry(r, 16, 12);
    g.scale(sx, sy, sz); g.translate(x, y, z); put(g, mat);
  }
  function rod(mat, a, b, r, seg = 8) {
    const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A);
    const g = new THREE.CylinderGeometry(r, r, d.length(), seg);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()));
    g.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
    put(g, mat);
  }
  const solid = (x, y, z, w, h, d) => localBoxes.push(new THREE.Box3(
    new THREE.Vector3(x - w / 2, y - h / 2, z - d / 2),
    new THREE.Vector3(x + w / 2, y + h / 2, z + d / 2)));
  const hidden = new THREE.MeshBasicMaterial();
  function walk(x, top, z, w, d) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, 0.05, d), hidden);
    m.position.set(x, top - 0.025, z);
    m.visible = false; m.userData.walkable = true;
    group.add(m); walkables.push(m);
  }
  // Local wall frame: x runs along the wall, z is perpendicular
  function inFrame(axis, c, at, y, fn) {
    const prev = frame;
    frame = new THREE.Matrix4();
    if (axis === 'z') frame.makeRotationY(-Math.PI / 2).setPosition(c, y, at);
    else frame.makeTranslation(at, y, c);
    fn(); frame = prev;
  }
  function pickable(name, x, y, z, ry, fn) {
    const prevBins = bins, prevFrame = frame;
    bins = new Map(); frame = null; fn();
    const g = new THREE.Group();
    g.name = name; g.position.set(x, y, z); g.rotation.y = ry;
    g.userData.pickable = true;
    flush(bins, g);
    g.children.forEach(m => { m.userData.pickable = true; m.userData.root = g; });
    group.add(g); pickables.push(g);
    bins = prevBins; frame = prevFrame;
  }

  /* ---------- windows, walls, doors ---------- */
  function windowUnit(w, h, sill, s) {       // drawn inside a wall frame
    const y = sill + h / 2;
    for (const sx of [-1, 1]) box(M.bronze, sx * (w / 2 - 0.035), y, 0, 0.07, h, 0.1, 0.012);
    for (const sy of [-1, 1]) box(M.bronze, 0, y + sy * (h / 2 - 0.035), 0, w, 0.07, 0.1, 0.012);
    const n = Math.max(1, Math.round(w / 0.7));
    for (let i = 1; i < n; i++) box(M.bronze, -w / 2 + i * w / n, y, 0, 0.04, h, 0.07, 0.008);
    box(M.bronze, 0, sill + h * 0.72, 0, w, 0.035, 0.07, 0.008);
    box(M.glass, 0, y, 0, w - 0.1, h - 0.1, 0.012);
    // exterior surround, sill, corbels and cornice
    const z = s * (T / 2 + 0.04);
    for (const sx of [-1, 1]) {
      box(M.trim, sx * (w / 2 + 0.08), y, z, 0.16, h, 0.09, 0.025);
      box(M.trim, sx * (w / 2 - 0.1), sill - 0.18, z, 0.1, 0.16, 0.1, 0.03);
    }
    box(M.trim, 0, sill - 0.05, s * (T / 2 + 0.07), w + 0.44, 0.1, 0.22, 0.02);
    box(M.trim, 0, sill + h + 0.09, z, w + 0.34, 0.18, 0.11, 0.025);
    box(M.trim, 0, sill + h + 0.21, s * (T / 2 + 0.07), w + 0.46, 0.06, 0.18, 0.015);
    box(M.trim, 0, sill + 0.01, -s * 0.12, w, 0.04, 0.14, 0.012);   // inner stool
  }

  function wall({ axis, c, a, b, y, out, ext = true, openings = [] }) {
    const face = ext ? M.stucco : M.plaster;
    const s = axis === 'x' ? out : -out;
    const piece = (from, to, y0, y1) => {
      const L = to - from, h = y1 - y0, m = (from + to) / 2;
      if (L < 0.01 || h < 0.01) return;
      const mats = Array(6).fill(face);
      const inner = axis === 'x' ? (out > 0 ? 5 : 4) : (out > 0 ? 1 : 0);
      mats[inner] = M.plaster;
      const [x, z, w, d] = axis === 'x' ? [m, c, L, T] : [c, m, T, L];
      box6(mats, x, y0 + h / 2, z, w, h, d);
      solid(x, y0 + h / 2, z, w, h, d);
      if (Math.abs(y0 - y) < 0.01) inFrame(axis, c, m, y, () => {
        box(M.trim, 0, 0.07, -s * (T / 2 + 0.012), L, 0.14, 0.025, 0.008);
        if (ext) box(M.stone, 0, y === FL1 ? 0.22 : 0.08, s * (T / 2 + 0.025), L, y === FL1 ? 0.44 : 0.16, 0.05, 0.015);
        else box(M.trim, 0, 0.07, s * (T / 2 + 0.012), L, 0.14, 0.025, 0.008);
      });
    };
    let cur = a;
    for (const o of [...openings].sort((p, q) => p.at - q.at)) {
      const l = o.at - o.w / 2, r = o.at + o.w / 2, sill = o.sill || 0;
      piece(cur, l, y, y + H);
      piece(l, r, y, y + sill);
      piece(l, r, y + sill + o.h, y + H);
      if (o.type === 'window') {
        inFrame(axis, c, o.at, y, () => windowUnit(o.w, o.h, sill, s));
        const [x, z, w, d] = axis === 'x' ? [o.at, c, o.w, 0.12] : [c, o.at, 0.12, o.w];
        solid(x, y + sill + o.h / 2, z, w, o.h, d);
      } else {
        // door casing on both faces plus a threshold
        inFrame(axis, c, o.at, y, () => {
          for (const side of [-1, 1]) {
            const z = side * (T / 2 + 0.025);
            for (const sx of [-1, 1]) box(M.trim, sx * (o.w / 2 + 0.07), o.h / 2, z, 0.14, o.h, 0.06, 0.018);
            box(M.trim, 0, o.h + 0.08, z, o.w + 0.34, 0.16, 0.08, 0.02);
          }
          box(M.stone, 0, -0.01, 0, o.w, 0.06, T + 0.02);
        });
        if (y > FL1) walk(axis === 'x' ? o.at : c, y + 0.02, axis === 'x' ? c : o.at,
          axis === 'x' ? o.w : T + 0.1, axis === 'x' ? T + 0.1 : o.w);
      }
      cur = r;
    }
    piece(cur, b, y, y + H);
  }

  // kind: 'swing' | 'double' | 'slide'; style: 'wood' | 'glass'
  function door({ axis, c, at, y, w, h, kind = 'swing', style = 'wood', dir = 1, name = 'door' }) {
    const root = new THREE.Group();
    root.name = name;
    root.position.set(axis === 'x' ? at : c, y + 0.025, axis === 'x' ? c : at);
    if (axis === 'z') root.rotation.y = -Math.PI / 2;
    const d = { root, leaves: [], t: 0, target: 0, kind, boxes: [] };
    root.userData = { interactive: 'door', door: d, open: false };
    d.toggle = () => { d.target = d.target ? 0 : 1; root.userData.open = !!d.target; };
    root.userData.toggle = d.toggle;

    const leaf = (pivotX, lw, sign, z = 0, moving = true) => {
      const pivot = new THREE.Group(); pivot.position.set(pivotX, 0, z); root.add(pivot);
      const prevBins = bins, prevFrame = frame;
      bins = new Map(); frame = null;
      const cx = sign * lw / 2, lh = h - 0.05;
      if (style === 'wood') {
        box(M.wood, cx, lh / 2, 0, lw - 0.012, lh, 0.065, 0.012);
        for (const side of [-1, 1]) {
          for (const [py, ph] of [[0.55, 0.7], [lh - 0.75, 1.1]])
            box(M.wood, cx, py, side * 0.038, lw * 0.66, ph, 0.02, 0.009);
          rod(M.bronze, [sign * (lw - 0.11), 0.9, side * 0.085], [sign * (lw - 0.11), 1.35, side * 0.085], 0.018);
          for (const py of [0.93, 1.32]) rod(M.bronze, [sign * (lw - 0.11), py, 0], [sign * (lw - 0.11), py, side * 0.085], 0.012);
        }
      } else {
        for (const x of [0.045, lw - 0.045]) box(M.bronze, sign * x, lh / 2, 0, 0.09, lh, 0.055, 0.012);
        for (const py of [0.07, lh - 0.045]) box(M.bronze, cx, py, 0, lw - 0.1, py < 1 ? 0.14 : 0.09, 0.055, 0.012);
        box(M.glass, cx, lh / 2, 0, lw - 0.16, lh - 0.18, 0.012);
        for (const side of [-1, 1]) box(M.steel, sign * (lw - 0.13), 1.1, side * 0.055, 0.03, 0.4, 0.03, 0.01);
      }
      flush(bins, pivot);
      bins = prevBins; frame = prevFrame;
      pivot.traverse(o => { if (o.isMesh) o.userData = { interactive: 'door', door: d, root }; });
      const col = new THREE.Box3();
      colliders.push(col);
      d.boxes.push({ col, pivot });
      if (moving) d.leaves.push({ pivot, sign, x0: pivotX, lw });
    };

    if (kind === 'swing') leaf(-w / 2, w, 1);
    else if (kind === 'double') { leaf(-w / 2, w / 2, 1); leaf(w / 2, w / 2, -1); }
    else { leaf(-w / 2, w / 2, 1, -0.04, false); leaf(0, w / 2, 1, 0.04, true); }
    d.dir = dir;
    group.add(root); doors.push(d);
  }
  function refreshDoor(d) {
    d.root.updateWorldMatrix(true, true);
    const moving = d.t > 0.03 && d.t < 0.97 && d.kind !== 'slide';
    for (const { col, pivot } of d.boxes) moving ? col.makeEmpty() : col.setFromObject(pivot);
  }

  /* ---------- roofs ---------- */
  const tileSpots = [];
  function hipRoof(cx, cz, w, d, y, h) {
    const V = (x, yy, z) => new THREE.Vector3(cx + x, y + yy, cz + z);
    const c0 = V(-w / 2, 0, -d / 2), c1 = V(w / 2, 0, -d / 2), c2 = V(w / 2, 0, d / 2), c3 = V(-w / 2, 0, d / 2);
    const alongX = w >= d;
    const r0 = alongX ? V(-(w - d) / 2, h, 0) : V(0, h, -(d - w) / 2);
    const r1 = alongX ? V((w - d) / 2, h, 0) : V(0, h, (d - w) / 2);
    const faces = alongX
      ? [[c3, c2, r1, r0], [c2, c1, r1], [c1, c0, r0, r1], [c0, c3, r0]]
      : [[c3, c2, r1], [c2, c1, r0, r1], [c1, c0, r0], [c0, c3, r1, r0]];
    for (const f of faces) {
      const pts = f.length === 4 ? [f[0], f[1], f[2], f[0], f[2], f[3]] : [f[0], f[1], f[2]];
      const g = new THREE.BufferGeometry().setFromPoints(pts);
      g.computeVertexNormals();
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(pts.length * 2), 2));
      planarUV(g, M.roof.userData.tile);
      put(g, M.roof);
      // layout of individual barrel tiles on this slope
      const [A, B] = f, e = B.clone().sub(A), L = e.length(); e.normalize();
      const top = f.length === 4 ? [f[3], f[2]] : [f[2], f[2]];
      const sL = top[0].clone().sub(A).dot(e), sR = top[1].clone().sub(A).dot(e);
      const up = top[0].clone().sub(A).addScaledVector(e, -sL);
      const S = up.length(); up.normalize();
      const n = new THREE.Vector3().crossVectors(e, up).normalize();
      for (let s = 0.12; s < L; s += 0.23) {
        const max = S * Math.min(1, s / Math.max(sL, 0.01), (L - s) / Math.max(L - sR, 0.01));
        for (let v = 0; v < max - 0.12; v += 0.36) {
          const len = Math.min(0.42, max - v);
          const p = A.clone().addScaledVector(e, s).addScaledVector(up, v + len / 2).addScaledVector(n, 0.025);
          const m = new THREE.Matrix4().makeBasis(e, up, n);
          m.multiply(new THREE.Matrix4().makeRotationX(0.06));
          m.scale(new THREE.Vector3(1, len / 0.42, 1)).setPosition(p);
          tileSpots.push(m);
        }
      }
    }
    // ridge and hip caps
    const caps = alongX ? [[r0, r1], [c0, r0], [c3, r0], [c1, r1], [c2, r1]] : [[r0, r1], [c0, r0], [c1, r0], [c2, r1], [c3, r1]];
    for (const [a, b] of caps) if (a.distanceTo(b) > 0.05) {
      rod(M.roof, [a.x, a.y + 0.07, a.z], [b.x, b.y + 0.07, b.z], 0.11, 10);
      const n = Math.floor(a.distanceTo(b) / 0.38);
      for (let i = 0; i <= n; i++) {
        const p = a.clone().lerp(b, i / Math.max(n, 1));
        ball(M.roof, p.x, p.y + 0.09, p.z, 0.125);
      }
    }
    ball(M.bronze, r0.x, r0.y + 0.3, r0.z, 0.11); ball(M.bronze, r1.x, r1.y + 0.3, r1.z, 0.11);
  }
  function eaves(x0, x1, z0, z1, y) {       // soffit slab, fascia, gutter, rafter tails
    const w = x1 - x0, d = z1 - z0, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    box(M.trim, cx, y + 0.09, cz, w, 0.18, d, 0.02);
    for (const z of [z0, z1]) {
      box(M.wood, cx, y + 0.11, z, w + 0.08, 0.16, 0.08, 0.015);
      rod(M.bronze, [x0, y + 0.2, z], [x1, y + 0.2, z], 0.06);
      for (let x = x0 + 0.3; x < x1; x += 0.6) box(M.wood, x, y - 0.07, z + (z === z0 ? 0.3 : -0.3), 0.1, 0.14, 0.5, 0.02);
    }
    for (const x of [x0, x1]) {
      box(M.wood, x, y + 0.11, cz, 0.08, 0.16, d, 0.015);
      rod(M.bronze, [x, y + 0.2, z0], [x, y + 0.2, z1], 0.06);
      for (let z = z0 + 0.3; z < z1; z += 0.6) box(M.wood, x + (x === x0 ? 0.3 : -0.3), y - 0.07, z, 0.5, 0.14, 0.1, 0.02);
    }
  }

  /* ---------- railing with glass panels ---------- */
  function railing(x0, z0, x1, z1, y) {
    const L = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.ceil(L / 1.4));
    const ry = -Math.atan2(z1 - z0, x1 - x0);
    for (let i = 0; i <= n; i++) {
      const x = x0 + (x1 - x0) * i / n, z = z0 + (z1 - z0) * i / n;
      cyl(M.steel, x, y + 0.53, z, 0.025, 0.025, 1.06, 10);
      cyl(M.steel, x, y + 0.02, z, 0.06, 0.06, 0.04, 10);
      if (i < n) box(M.glass, x + (x1 - x0) / n / 2, y + 0.55, z + (z1 - z0) / n / 2, L / n - 0.1, 0.82, 0.015, 0, ry);
    }
    rod(M.steel, [x0, y + 1.08, z0], [x1, y + 1.08, z1], 0.035, 10);
    solid((x0 + x1) / 2, y + 0.6, (z0 + z1) / 2, Math.abs(x1 - x0) + 0.1, 1.2, Math.abs(z1 - z0) + 0.1);
  }

  /* =============================================================== */
  /* 1. TERRACE PLATFORM, POOL, SITE STAIRS                           */
  /* =============================================================== */
  const deck = (x0, x1, z0, z1) => {
    const m = [M.stucco, M.stucco, M.stone, M.stucco, M.stucco, M.stucco];
    box6(m, (x0 + x1) / 2, FL1 / 2, (z0 + z1) / 2, x1 - x0, FL1, z1 - z0);
    walk((x0 + x1) / 2, FL1, (z0 + z1) / 2, x1 - x0, z1 - z0);
  };
  deck(-14, 14, -9, 8.5); deck(-14, 14, 13, 15); deck(-14, -4, 8.5, 13); deck(7, 14, 8.5, 13);
  // perimeter faces (only block someone standing lower down)
  solid(-6, FL1 / 2, 15, 16, FL1, 0.1); solid(5, FL1 / 2, 15, 6, FL1, 0.1); solid(12, FL1 / 2, 15, 4, FL1, 0.1);
  solid(-9, FL1 / 2, -9, 10, FL1, 0.1); solid(6.5, FL1 / 2, -9, 15, FL1, 0.1);
  for (const x of [-14, 14]) solid(x, FL1 / 2, 3, 0.1, FL1, 24);
  for (const z of [-9.02, 15.02]) box(M.trim, 0, FL1 - 0.08, z, 28.1, 0.12, 0.1, 0.02);

  // pool shell
  box(M.poolTile, 1.5, 0.1, 10.75, 11, 0.2, 4.5); walk(1.5, 0.2, 10.75, 11, 4.5);
  for (const [x, z, w, d] of [[1.5, 8.52, 11, 0.04], [1.5, 12.98, 11, 0.04], [-3.98, 10.75, 0.04, 4.5], [6.98, 10.75, 0.04, 4.5]])
    box(M.poolTile, x, 0.7, z, w, 1, d);
  solid(1.5, 0.6, 8.45, 11, 1.2, 0.1); solid(1.5, 0.6, 13.05, 11, 1.2, 0.1);
  solid(-4.05, 0.6, 10.75, 0.1, 1.2, 4.5); solid(7.05, 0.6, 10.75, 0.1, 1.2, 4.5);
  box(M.marble, 1.5, FL1 + 0.015, 8.36, 11.56, 0.07, 0.3, 0.03);
  box(M.marble, 1.5, FL1 + 0.015, 13.14, 11.56, 0.07, 0.3, 0.03);
  box(M.marble, -4.14, FL1 + 0.015, 10.75, 0.3, 0.07, 4.5, 0.03);
  box(M.marble, 7.14, FL1 + 0.015, 10.75, 0.3, 0.07, 4.5, 0.03);
  for (let i = 0; i < 4; i++) {            // pool exit steps
    const top = FL1 - i * 0.25, x = 6.8 - i * 0.35;
    box(M.poolTile, x, top / 2, 9.4, 0.36, top, 1.7); walk(x, top, 9.4, 0.36, 1.7);
  }
  for (const z of [8.7, 10.1]) {
    rod(M.steel, [7.5, FL1, z], [7.5, 2.05, z], 0.025);
    rod(M.steel, [7.5, 2.05, z], [6.7, 2.05, z], 0.025);
    rod(M.steel, [6.7, 2.05, z], [6.3, 0.9, z], 0.025);
  }
  const water = new THREE.Mesh(new THREE.PlaneGeometry(10.96, 4.46), M.water);
  water.rotation.x = -Math.PI / 2; water.position.set(1.5, 1.1, 10.75); shell.add(water);

  // rear entry steps (street side)
  for (let i = 0; i < 6; i++) {
    const top = (i + 1) * 0.2, z = -10.65 + i * 0.3;
    box(M.stone, -2.5, top / 2, z, 3, top, 0.3, 0.015); walk(-2.5, top, z, 3, 0.3);
  }
  // timber beach stair
  for (let i = 0; i < 6; i++) {
    const top = FL1 - (i + 1) * 0.2, z = 15.15 + i * 0.3;
    box(M.wood, 9, top - 0.03, z, 2, 0.07, 0.34, 0.012); walk(9, top, z, 2, 0.3);
    for (const x of [8, 10]) {
      box(M.wood, x, (top + 1) / 2, z, 0.1, top + 1, 0.1, 0.015);
      solid(x, top + 0.55, z, 0.1, 1.1, 0.3);
    }
  }
  for (const x of [8, 10]) rod(M.wood, [x, 2.2, 15], [x, 1.0, 16.8], 0.055);
  door({ axis: 'x', c: 14.9, at: 9, y: FL1, w: 1.9, h: 1.05, kind: 'double', style: 'wood', dir: -1, name: 'beachGate' });

  railing(-13.85, 14.85, 8, 14.85, FL1); railing(10, 14.85, 13.85, 14.85, FL1);
  railing(-13.85, -8.85, -13.85, 14.85, FL1); railing(13.85, -8.85, 13.85, 14.85, FL1);
  railing(-13.85, -8.85, -4.2, -8.85, FL1); railing(-0.8, -8.85, 13.85, -8.85, FL1);

  /* =============================================================== */
  /* 2. WALLS                                                         */
  /* =============================================================== */
  const win = (at, w, h = 1.6, sill = 0.9) => ({ at, w, h, sill, type: 'window' });
  const gap = (at, w, h = 2.6) => ({ at, w, h, type: 'door' });

  // main block, ground
  wall({ axis: 'x', c: -6, a: -7.15, b: 7.15, y: FL1, out: -1, openings: [gap(-2.5, 2, 2.8), win(-5.2, 1.3)] });
  wall({ axis: 'x', c: 4, a: -7.15, b: 7.15, y: FL1, out: 1, openings: [gap(-3.5, 3, 2.7), gap(2.5, 3, 2.7), win(5.7, 1.2, 1.8, 0.8)] });
  wall({ axis: 'z', c: -7, a: -5.85, b: -5.15, y: FL1, out: -1 });
  wall({ axis: 'z', c: -7, a: -5.15, b: 3.85, y: FL1, out: -1, ext: false, openings: [gap(-1, 1.2, 2.5)] });
  wall({ axis: 'z', c: 7, a: -5.85, b: -5.15, y: FL1, out: 1 });
  wall({ axis: 'z', c: 7, a: -5.15, b: 3.15, y: FL1, out: 1, ext: false, openings: [gap(0, 1.2, 2.5)] });
  wall({ axis: 'z', c: 7, a: 3.15, b: 3.85, y: FL1, out: 1 });
  // main block, upper
  wall({ axis: 'x', c: -6, a: -7.15, b: 7.15, y: FL2, out: -1, openings: [win(-5.2, 1.3), win(-2.5, 1.3), win(2.5, 1.3, 1.3, 1.2), win(6, 1.1)] });
  wall({ axis: 'x', c: 4, a: -7.15, b: 7.15, y: FL2, out: 1, openings: [gap(-3.5, 2.8, 2.6), gap(0.8, 2.8, 2.6), win(5.1, 1.6)] });
  wall({ axis: 'z', c: -7, a: -5.85, b: -5.15, y: FL2, out: -1 });
  wall({ axis: 'z', c: -7, a: -5.15, b: 3.85, y: FL2, out: -1, ext: false, openings: [gap(0, 1.2, 2.5)] });
  wall({ axis: 'z', c: 7, a: -5.85, b: 3.85, y: FL2, out: 1, openings: [gap(-1, 1.2, 2.5), win(1.8, 1.6)] });
  // left wing (two storeys)
  for (const y of [FL1, FL2]) {
    wall({ axis: 'x', c: -5, a: -12.15, b: -7.15, y, out: -1, openings: [win(-9.5, 1.5)] });
    wall({ axis: 'x', c: 6, a: -12.15, b: -6.85, y, out: 1, openings: y === FL1 ? [gap(-9.5, 3, 2.7)] : [win(-10.6, 1.4, 1.9, 0.7), win(-8.4, 1.4, 1.9, 0.7)] });
    wall({ axis: 'z', c: -12, a: -4.85, b: 5.85, y, out: -1, openings: [win(-2.5, 1.3), win(1, 1.3), win(4, 1.3)] });
    wall({ axis: 'z', c: -7, a: 4.15, b: 5.85, y, out: 1, openings: [win(5, 0.8)] });
  }
  // right wing (single storey with roof terrace)
  wall({ axis: 'x', c: -5, a: 7.15, b: 11.65, y: FL1, out: -1, openings: [win(9.4, 1.6)] });
  wall({ axis: 'x', c: 3, a: 7.15, b: 11.65, y: FL1, out: 1, openings: [win(9.4, 2.8, 2.2, 0.4)] });
  wall({ axis: 'z', c: 11.5, a: -4.85, b: 2.85, y: FL1, out: 1, openings: [win(-3, 1.4), win(1, 1.4)] });

  /* =============================================================== */
  /* 3. DOORS                                                         */
  /* =============================================================== */
  door({ axis: 'x', c: -6, at: -2.5, y: FL1, w: 2, h: 2.8, kind: 'double', dir: -1, name: 'frontDoor' });
  for (const x of [-3.5, 2.5]) door({ axis: 'x', c: 4, at: x, y: FL1, w: 3, h: 2.7, kind: 'slide', style: 'glass' });
  for (const x of [-3.5, 0.8]) door({ axis: 'x', c: 4, at: x, y: FL2, w: 2.8, h: 2.6, kind: 'slide', style: 'glass' });
  door({ axis: 'x', c: 6, at: -9.5, y: FL1, w: 3, h: 2.7, kind: 'slide', style: 'glass' });
  door({ axis: 'z', c: -7, at: -1, y: FL1, w: 1.2, h: 2.5, dir: -1 });
  door({ axis: 'z', c: 7, at: 0, y: FL1, w: 1.2, h: 2.5, dir: 1 });
  door({ axis: 'z', c: -7, at: 0, y: FL2, w: 1.2, h: 2.5, dir: -1 });
  door({ axis: 'z', c: 7, at: -1, y: FL2, w: 1.2, h: 2.5, style: 'glass', dir: 1 });

  /* =============================================================== */
  /* 4. FLOORS, STAIR, LOGGIA, BALCONY, ROOFS                          */
  /* =============================================================== */
  const floor = (x0, x1, z0, z1) =>
    box(M.floor, (x0 + x1) / 2, FL1 + 0.01, (z0 + z1) / 2, x1 - x0, 0.02, z1 - z0);
  floor(-6.85, 6.85, -5.85, 3.85); floor(-11.85, -7.15, -4.85, 5.85); floor(7.15, 11.35, -4.85, 2.85);

  const slab = (x0, x1, z0, z1, top = M.floor) => {
    const x = (x0 + x1) / 2, z = (z0 + z1) / 2, w = x1 - x0, d = z1 - z0;
    box6([M.trim, M.trim, top, M.plaster, M.trim, M.trim], x, FL2 - 0.125, z, w, 0.25, d);
    walk(x, FL2, z, w, d);
  };
  slab(-6.85, 6.85, -4.5, 3.85); slab(-6.85, 0.4, -5.85, -4.5); slab(5.16, 6.85, -5.85, -4.5);
  slab(-11.85, -7.15, -4.85, 5.85);
  slab(-6.85, 7.15, 4.15, 6.15, M.stone);        // front balcony
  slab(7.15, 11.65, -5.15, 3.15, M.stone);       // right roof terrace

  // interior stair: 17 risers of 200 mm
  for (let i = 0; i < 17; i++) {
    const rise = (i + 1) * (H / 17), x = 0.4 + i * 0.28 + 0.14;
    box(M.plaster, x, FL1 + (rise - 0.05) / 2, -5.175, 0.28, rise - 0.05, 1.35);
    box(M.wood, x - 0.015, FL1 + rise - 0.025, -5.175, 0.31, 0.05, 1.37, 0.012);
    walk(x, FL1 + rise, -5.175, 0.28, 1.35);
    cyl(M.steel, x, FL1 + rise + 0.47, -4.54, 0.014, 0.014, 0.94, 8);
    solid(x, FL1 + (rise + 1) / 2, -4.48, 0.28, rise + 1, 0.06);
  }
  rod(M.wood, [0.5, FL1 + 1.15, -4.54], [5.1, FL2 + 0.95, -4.54], 0.04);
  railing(0.4, -4.44, 5.16, -4.44, FL2);
  railing(0.34, -5.8, 0.34, -4.44, FL2);

  // arched loggia
  const cols = [-6.6, -2.2, 2.3, 6.8];
  for (const x of cols) {
    box(M.stone, x, FL1 + 0.2, 5.85, 0.55, 0.4, 0.55, 0.04);
    cyl(M.trim, x, FL1 + 1.4, 5.85, 0.17, 0.21, 2.0, 24);
    for (const [yy, r] of [[0.45, 0.25], [2.34, 0.21]]) cyl(M.trim, x, FL1 + yy, 5.85, r, r, 0.1, 24);
    box(M.trim, x, FL1 + 2.45, 5.85, 0.52, 0.12, 0.52, 0.02);
    solid(x, FL1 + 1.3, 5.85, 0.45, 2.6, 0.45);
  }
  for (let i = 0; i < cols.length - 1; i++) {
    const x0 = cols[i], x1 = cols[i + 1], cx = (x0 + x1) / 2, rx = (x1 - x0) / 2 - 0.25;
    const sp = FL1 + 2.5, top = FL2 - 0.25;
    const sh = new THREE.Shape();
    sh.moveTo(x0, sp); sh.lineTo(x0, top); sh.lineTo(x1, top); sh.lineTo(x1, sp); sh.lineTo(cx + rx, sp);
    sh.absellipse(cx, sp, rx, 0.62, 0, Math.PI, false); sh.lineTo(x0, sp);
    const g = new THREE.ExtrudeGeometry(sh, { depth: 0.36, bevelEnabled: false, curveSegments: 32 });
    g.translate(0, 0, 5.67); planarUV(g, M.stucco.userData.tile); put(g, M.stucco);
    const curve = new THREE.EllipseCurve(cx, sp, rx, 0.62, 0, Math.PI).getPoints(24);
    for (let k = 0; k < 24; k++) rod(M.trim, [curve[k].x, curve[k].y, 6.05], [curve[k + 1].x, curve[k + 1].y, 6.05], 0.045);
    box(M.trim, cx, sp + 0.66, 6.08, 0.18, 0.28, 0.08, 0.03);      // keystone
  }
  box(M.trim, 0.15, FL2 - 0.1, 6.19, 14.1, 0.24, 0.12, 0.035);
  railing(-6.8, 6.05, 7.05, 6.05, FL2); railing(7.05, 4.25, 7.05, 6.05, FL2);
  railing(7.3, 3.05, 11.55, 3.05, FL2); railing(11.55, -5.05, 11.55, 3.05, FL2);
  railing(7.3, -5.05, 11.55, -5.05, FL2);

  // string course between storeys
  box(M.trim, 0, FL2 - 0.1, -6.19, 14.4, 0.2, 0.1, 0.03);
  box(M.trim, -9.5, FL2 - 0.1, 6.19, 5.4, 0.2, 0.1, 0.03);
  box(M.trim, -12.19, FL2 - 0.1, 0.5, 0.1, 0.2, 11.4, 0.03);
  // quoins
  for (const [x, z] of [[-12.15, 6.15], [-12.15, -5.15], [7.15, -6.15], [-7.15, -6.15]])
    for (let i = 0; i < 16; i++)
      box(M.trim, x, FL1 + 0.2 + i * 0.42, z, i % 2 ? 0.5 : 0.32, 0.3, i % 2 ? 0.32 : 0.5, 0.025);

  // eaves and terracotta roofs
  eaves(-7.8, 7.8, -6.7, 4.7, TOP);
  eaves(-12.7, -6.5, -5.65, 6.65, TOP + 0.02);
  hipRoof(0, -1, 15.7, 11.5, TOP + 0.21, 2.5);
  hipRoof(-9.6, 0.5, 6.3, 12.4, TOP + 0.24, 2.1);

  // raised central pavilion
  box(M.stucco, 0, TOP + 2.2, -1, 4.2, 2.0, 3.4);
  for (const x of [-1.2, 0, 1.2]) for (const s of [-1, 1])
    inFrame('x', -1 + s * 1.56, x, TOP + 1.7, () => windowUnit(0.7, 1.1, 0.25, s));
  eaves(-2.6, 2.6, -3.2, 1.2, TOP + 3.2);
  hipRoof(0, -1, 5.3, 4.5, TOP + 3.41, 1.3);

  // chimney, roof vents, pipes
  box(M.stucco, -4.6, TOP + 2.3, -2.6, 0.9, 2.6, 0.8, 0.02);
  box(M.trim, -4.6, TOP + 3.65, -2.6, 1.1, 0.16, 1.0, 0.03);
  for (const x of [-4.8, -4.4]) cyl(M.pot, x, TOP + 3.95, -2.6, 0.12, 0.15, 0.45);
  box(M.roof, -4.6, TOP + 4.3, -2.6, 1.0, 0.1, 0.8, 0.03);
  for (const [x, z] of [[4, -3], [5, -2.5], [-10, -1]]) {
    cyl(M.bronze, x, TOP + 1.6, z, 0.07, 0.07, 1.2); cyl(M.bronze, x, TOP + 2.25, z, 0.16, 0.16, 0.1);
  }
  for (const [x, z] of [[-12.3, -5.3], [7.3, -6.3], [-12.3, 6.3]]) {
    rod(M.bronze, [x, FL1, z], [x, TOP, z], 0.055);
    for (let y = FL1 + 0.5; y < TOP; y += 1.4) cyl(M.bronze, x, y, z, 0.075, 0.075, 0.06);
  }
  // AC condensers and meter box on the street side
  for (const x of [8.2, 9.8]) {
    box(M.trim, x, FL1 + 0.5, -5.75, 1.1, 0.85, 0.5, 0.05);
    for (let r = 0.08; r <= 0.32; r += 0.08) {
      const g = new THREE.TorusGeometry(r, 0.008, 6, 32); g.translate(x, FL1 + 0.5, -6.01); put(g, M.black);
    }
    solid(x, FL1 + 0.5, -5.75, 1.1, 0.9, 0.55);
    rod(M.steel, [x + 0.4, FL1 + 0.9, -5.6], [x + 0.4, FL1 + 1.7, -5.17], 0.025);
  }
  box(M.steel, 5.8, FL1 + 1.3, -6.23, 0.6, 0.8, 0.16, 0.02);
  rod(M.steel, [5.8, FL1, -6.23], [5.8, FL1 + 0.9, -6.23], 0.03);

  // porch lanterns
  const lantern = (x, y, z) => {
    box(M.porch, x, y, z, 0.14, 0.26, 0.14, 0.03);
    box(M.bronze, x, y + 0.17, z, 0.24, 0.07, 0.24, 0.02);
    box(M.bronze, x, y - 0.16, z, 0.18, 0.05, 0.18, 0.012);
    for (const sx of [-0.08, 0.08]) for (const sz of [-0.08, 0.08]) box(M.bronze, x + sx, y, z + sz, 0.015, 0.3, 0.015);
  };
  for (const x of [-3.9, -1.1]) lantern(x, FL1 + 2.2, -6.28);
  for (const x of [-6.2, -0.5, 4.6]) lantern(x, FL1 + 2.3, 4.25);
  for (const x of [-11.5, -7.6]) lantern(x, FL1 + 2.3, 6.25);

  /* =============================================================== */
  /* 5. INTERIOR                                                       */
  /* =============================================================== */
  bins = interiorBins;

  function sofa(x, y, z, ry, w, mat = M.fabric) {
    const prev = frame;
    frame = new THREE.Matrix4().makeRotationY(ry).setPosition(x, y, z);
    box(mat, 0, 0.27, 0, w, 0.28, 0.95, 0.08);
    box(mat, 0, 0.65, -0.37, w, 0.55, 0.24, 0.11);
    for (const s of [-1, 1]) box(mat, s * (w / 2 - 0.1), 0.5, 0, 0.22, 0.36, 0.95, 0.1);
    const n = Math.max(1, Math.round((w - 0.4) / 0.75)), cw = (w - 0.45) / n;
    for (let i = 0; i < n; i++) {
      const cx = -(w - 0.45) / 2 + cw * (i + 0.5);
      box(mat, cx, 0.47, 0.08, cw - 0.02, 0.16, 0.72, 0.07);
      box(M.blue, cx, 0.72, -0.18, cw * 0.6, 0.38, 0.14, 0.065);
    }
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) cyl(M.wood, sx * (w / 2 - 0.12), 0.06, sz * 0.36, 0.04, 0.025, 0.14, 8);
    frame = prev;
    const c = Math.abs(Math.cos(ry)), s = Math.abs(Math.sin(ry));
    solid(x, y + 0.45, z, c * w + s * 0.95, 0.9, s * w + c * 0.95);
  }
  function table(x, y, z, w, d, h, top = M.marble, legs = M.bronze) {
    box(top, x, y + h - 0.03, z, w, 0.06, d, 0.018);
    for (const sx of [-1, 1]) for (const sz of [-1, 1])
      box(legs, x + sx * (w / 2 - 0.09), y + (h - 0.06) / 2, z + sz * (d / 2 - 0.09), 0.07, h - 0.06, 0.07, 0.015);
    solid(x, y + h / 2, z, w, h, d);
  }
  function chair(name, x, y, z, ry, seat = M.fabric) {   // seat faces local +z
    pickable(name, x, y, z, ry, () => {
      box(seat, 0, 0.47, 0, 0.48, 0.09, 0.48, 0.035);
      box(seat, 0, 0.82, -0.22, 0.46, 0.38, 0.07, 0.03);
      for (const sx of [-0.2, 0.2]) {
        box(M.wood, sx, 0.22, 0.19, 0.045, 0.44, 0.045, 0.01);
        box(M.wood, sx, 0.51, -0.23, 0.045, 1.02, 0.045, 0.01);
      }
    });
  }
  const vase = (x, y, z) => pickable('vase', x, y, z, 0, () => {
    const pts = [[0.001, 0], [0.09, 0], [0.13, 0.12], [0.06, 0.26], [0.075, 0.32]].map(p => new THREE.Vector2(...p));
    put(new THREE.LatheGeometry(pts, 24), M.blue);
    for (let i = 0; i < 7; i++) {
      const a = i * 0.9, p = [Math.cos(a) * 0.13, 0.55 + (i % 3) * 0.05, Math.sin(a) * 0.13];
      rod(M.leaf, [0, 0.25, 0], p, 0.006, 5); ball(M.fabric, ...p, 0.035);
    }
  });
  const plant = (x, y, z, s = 1) => pickable('pottedPlant', x, y, z, 0, () => {
    cyl(M.pot, 0, 0.22 * s, 0, 0.24 * s, 0.17 * s, 0.44 * s);
    cyl(M.pot, 0, 0.45 * s, 0, 0.27 * s, 0.27 * s, 0.05 * s);
    for (let i = 0; i < 70; i++) {
      const a = rr(0, 6.28), r = rr(0, 0.34) * s, yy = rr(0.55, 1.15) * s;
      ball(M.leaf, Math.cos(a) * r, yy, Math.sin(a) * r, 0.1 * s, 1, 0.25, 0.6);
    }
    rod(M.trunk, [0, 0.4 * s, 0], [0, 0.95 * s, 0], 0.025 * s);
  });
  const books = (x, y, z) => pickable('books', x, y, z, rr(-0.3, 0.3), () => {
    [M.blue, M.red, M.fabric].forEach((m, i) => box(m, 0, 0.025 + i * 0.05, 0, 0.26 - i * 0.03, 0.048, 0.19, 0.006));
  });
  function picture(axis, c, at, y, out, w, h) {
    inFrame(axis, c, at, y, () => {
      const s = axis === 'x' ? out : -out;
      box(M.wood, 0, 0, 0, w, h, 0.05, 0.012);
      box(M.fabric, 0, 0, s * 0.028, w - 0.12, h - 0.12, 0.008);
      box(M.blue, 0, -h * 0.14, s * 0.034, w - 0.16, h * 0.3, 0.006);
      box(M.sand, 0, -h * 0.33, s * 0.038, w - 0.16, h * 0.14, 0.006);
      ball(M.lamp, w * 0.2, h * 0.18, s * 0.028, h * 0.09, 1, 1, 0.2);
    });
  }
  function curtain(x, y, z, h) {
    const g = new THREE.PlaneGeometry(0.55, h, 30, 1), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) p.setZ(i, Math.sin(p.getX(i) * 45) * 0.045);
    g.computeVertexNormals(); g.translate(x, y + h / 2, z); put(g, M.fabric);
    box(M.fabric, x, y + h / 2, z - 0.01, 0.02, h, 0.01);
  }
  for (const y of [FL1, FL2]) for (const x of [-5.2, -1.8]) curtain(x, y + 0.03, 3.72, 2.75);
  for (const x of [0.8, 4.2]) curtain(x, FL1 + 0.03, 3.72, 2.75);

  // --- living room ---
  box(M.rug, -3.4, FL1 + 0.03, 0.9, 4.4, 0.025, 3.6, 0.008);
  sofa(-3.4, FL1, -0.65, 0, 3.2);
  sofa(-5.65, FL1, 1.35, Math.PI / 2, 2.1);
  table(-3.4, FL1, 1.05, 1.5, 0.85, 0.42);
  books(-3.8, FL1 + 0.42, 1.0); vase(-3.0, FL1 + 0.42, 1.1);
  // media wall
  box(M.wood, -0.65, FL1 + 0.28, 0.9, 0.5, 0.5, 2.4, 0.03);
  box(M.black, -0.6, FL1 + 1.3, 0.9, 0.08, 1.05, 1.8, 0.02);
  box(M.screen, -0.648, FL1 + 1.3, 0.9, 0.012, 0.95, 1.68);
  box(M.bronze, -0.6, FL1 + 0.67, 0.9, 0.12, 0.3, 0.2, 0.02);
  solid(-0.65, FL1 + 0.5, 0.9, 0.55, 1, 2.4);
  plant(-6.3, FL1, 3.2); plant(-6.3, FL1, -3.2, 1.3);
  picture('z', -6.82, 1.4, FL1 + 1.8, 1, 1.8, 1.1);

  // --- kitchen ---
  box(M.trim, 3.5, FL1 + 0.45, -1.2, 2.6, 0.9, 1.0, 0.03);
  box(M.marble, 3.5, FL1 + 0.93, -1.15, 2.85, 0.07, 1.25, 0.02);
  solid(3.5, FL1 + 0.5, -1.2, 2.85, 1, 1.15);
  for (let x = 2.55; x <= 4.5; x += 0.63) {
    box(M.trim, x, FL1 + 0.45, -1.715, 0.55, 0.7, 0.025, 0.008);
    rod(M.steel, [x - 0.12, FL1 + 0.73, -1.75], [x + 0.12, FL1 + 0.73, -1.75], 0.012);
  }
  [2.7, 3.5, 4.3].forEach(x => pickable('barStool', x, FL1, -0.2, 0, () => {
    cyl(M.fabric, 0, 0.7, 0, 0.19, 0.19, 0.09, 24);
    for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) rod(M.wood, [sx * 0.19, 0, sz * 0.19], [sx * 0.11, 0.67, sz * 0.11], 0.022);
    const g = new THREE.TorusGeometry(0.19, 0.012, 8, 24); g.rotateX(Math.PI / 2); g.translate(0, 0.25, 0); put(g, M.steel);
  }));
  vase(2.6, FL1 + 0.97, -1.2);
  pickable('fruitBowl', 3.9, FL1 + 0.97, -1.1, 0, () => {
    cyl(M.wood, 0, 0.04, 0, 0.2, 0.11, 0.08);
    for (let i = 0; i < 6; i++) ball(i % 2 ? M.pot : M.leaf, Math.cos(i) * 0.09, 0.11, Math.sin(i) * 0.09, 0.055);
  });
  // wall run, hob, sink, fridge
  box(M.trim, 6.52, FL1 + 0.45, 2.45, 0.65, 0.9, 2.6, 0.025);
  box(M.marble, 6.5, FL1 + 0.93, 2.45, 0.7, 0.06, 2.65, 0.015);
  solid(6.52, FL1 + 0.5, 2.45, 0.7, 1, 2.65);
  box(M.black, 6.48, FL1 + 0.967, 1.75, 0.5, 0.012, 0.6, 0.004);
  box(M.steel, 6.48, FL1 + 0.963, 3.0, 0.46, 0.012, 0.6, 0.004);
  rod(M.steel, [6.72, FL1 + 0.96, 3], [6.72, FL1 + 1.34, 3], 0.022);
  rod(M.steel, [6.72, FL1 + 1.34, 3], [6.5, FL1 + 1.34, 3], 0.022);
  box(M.trim, 6.66, FL1 + 2.2, 2.0, 0.38, 0.75, 1.6, 0.025);
  box(M.steel, 6.45, FL1 + 1.05, -2.6, 0.75, 2.1, 1.0, 0.035);
  for (const z of [-2.66, -2.54]) rod(M.black, [6.04, FL1 + 0.9, z], [6.04, FL1 + 1.7, z], 0.016);
  solid(6.45, FL1 + 1.05, -2.6, 0.75, 2.1, 1.0);
  pickable('fireExtinguisher', 6.6, FL1, -3.5, 0, () => {
    cyl(M.red, 0, 0.27, 0, 0.09, 0.09, 0.5); ball(M.red, 0, 0.52, 0, 0.09);
    cyl(M.black, 0, 0.63, 0, 0.03, 0.04, 0.09); box(M.black, 0.05, 0.69, 0, 0.14, 0.025, 0.04, 0.008);
    rod(M.black, [0, 0.64, 0], [0.11, 0.3, 0], 0.012);
  });
  // entry console
  table(-5.0, FL1, -5.55, 1.5, 0.4, 0.82, M.wood);
  vase(-5.4, FL1 + 0.82, -5.55); books(-4.6, FL1 + 0.82, -5.55);

  // --- dining (right wing) ---
  box(M.rug, 9.55, FL1 + 0.03, -1, 3.0, 0.025, 3.8, 0.008);
  table(9.55, FL1, -1, 1.1, 2.5, 0.76, M.wood, M.wood);
  [-1.75, -1, -0.25].forEach(z => {
    chair('diningChair', 8.75, FL1, z, Math.PI / 2);
    chair('diningChair', 10.35, FL1, z, -Math.PI / 2);
  });
  vase(9.55, FL1 + 0.76, -1);
  for (const z of [-1.75, -0.25]) {
    cyl(M.trim, 9.55, FL1 + 0.77, z, 0.17, 0.14, 0.02, 24);
    cyl(M.bronze, 9.55, FL1 + 0.89, z + 0.25, 0.015, 0.05, 0.25);
  }
  box(M.wood, 9.4, FL1 + 0.42, -4.55, 2.4, 0.84, 0.5, 0.025); solid(9.4, FL1 + 0.42, -4.55, 2.4, 0.84, 0.5);
  plant(10.8, FL1, 2.3);

  // --- study / library (left wing ground) ---
  box(M.rug, -9.5, FL1 + 0.03, 1, 3.2, 0.025, 4, 0.008);
  table(-9.9, FL1, 1.2, 0.85, 1.9, 0.76, M.wood, M.wood);
  box(M.black, -10.05, FL1 + 1.12, 1.2, 0.04, 0.45, 0.75, 0.012);
  box(M.screen, -10.026, FL1 + 1.12, 1.2, 0.008, 0.41, 0.71);
  box(M.steel, -10.05, FL1 + 0.83, 1.2, 0.05, 0.18, 0.07);
  box(M.black, -9.68, FL1 + 0.775, 1.2, 0.18, 0.02, 0.46, 0.006);
  chair('studyChair', -9.05, FL1, 1.2, -Math.PI / 2, M.blue);
  books(-9.9, FL1 + 0.76, 0.5);
  for (const z of [-3.6, -1.5]) {          // bookcases
    box(M.wood, -11.72, FL1 + 1.2, z, 0.06, 2.4, 1.6);
    for (const s of [-0.8, 0.8]) box(M.wood, -11.52, FL1 + 1.2, z + s, 0.4, 2.4, 0.06, 0.01);
    for (let k = 0; k < 6; k++) {
      const y = FL1 + 0.06 + k * 0.47;
      box(M.wood, -11.52, y, z, 0.4, 0.04, 1.6, 0.008);
      if (k < 5) for (let b = z - 0.74; b < z + 0.7;) {
        const t = rr(0.035, 0.08), h = rr(0.24, 0.38);
        box([M.red, M.blue, M.fabric, M.bronze][Math.floor(rr(0, 4))], -11.5, y + 0.02 + h / 2, b + t / 2, 0.26, h, t * 0.9, 0.004);
        b += t;
      }
    }
    solid(-11.55, FL1 + 1.2, z, 0.45, 2.4, 1.65);
  }
  sofa(-9.3, FL1, -4.2, 0, 2.0, M.blue);

  // --- bedrooms (upper) ---
  function bed(x, z, w) {                   // headboard toward -z
    const y = FL2;
    box(M.wood, x, y + 0.2, z, w + 0.16, 0.28, 2.3, 0.04);
    box(M.fabric, x, y + 0.48, z + 0.02, w, 0.3, 2.14, 0.12);
    box(M.blue, x, y + 0.645, z + 0.55, w + 0.06, 0.07, 0.75, 0.03);
    box(M.fabric, x, y + 0.85, z - 1.17, w + 0.3, 1.25, 0.14, 0.065);
    for (const s of [-1, 1]) {
      box(M.fabric, x + s * w * 0.23, y + 0.72, z - 0.78, w * 0.4, 0.17, 0.42, 0.08);
      const nx = x + s * (w / 2 + 0.45);
      box(M.wood, nx, y + 0.28, z - 0.9, 0.55, 0.55, 0.45, 0.025);
      solid(nx, y + 0.28, z - 0.9, 0.55, 0.55, 0.45);
      pickable('tableLamp', nx, y + 0.555, z - 0.9, 0, () => {
        cyl(M.bronze, 0, 0.02, 0, 0.1, 0.11, 0.04); cyl(M.bronze, 0, 0.18, 0, 0.018, 0.018, 0.32);
        cyl(M.lamp, 0, 0.42, 0, 0.11, 0.17, 0.22, 24);
      });
    }
    solid(x, y + 0.4, z, w + 0.2, 0.8, 2.35);
  }
  box(M.rug, -3.2, FL2 + 0.015, -1.2, 3.8, 0.025, 3.6, 0.008);
  bed(-3.2, -2.3, 2.0);
  box(M.blue, -3.2, FL2 + 0.4, -0.65, 1.5, 0.16, 0.45, 0.06); table(-3.2, FL2, -0.65, 1.5, 0.45, 0.34, M.wood);
  picture('x', -5.82, -3.9, FL2 + 2.1, 1, 0.9, 0.7);
  sofa(1.2, FL2, -1.8, -Math.PI / 2, 1.8);
  table(0.1, FL2, -1.8, 0.7, 0.7, 0.45); books(0.1, FL2 + 0.45, -1.8);
  plant(-6.3, FL2, 3.2);
  bed(-9.5, -3.3, 1.6);
  box(M.wood, -11.5, FL2 + 1.2, 2.5, 0.6, 2.4, 2.0, 0.025); solid(-11.5, FL2 + 1.2, 2.5, 0.6, 2.4, 2.0);
  for (const z of [2.42, 2.58]) rod(M.bronze, [-11.17, FL2 + 0.9, z], [-11.17, FL2 + 1.5, z], 0.016);
  chair('bedroomChair', -8, FL2, 4.6, Math.PI);

  // --- bathroom (upper, front right) ---
  wall({ axis: 'z', c: 3, a: 0.15, b: 3.85, y: FL2, out: -1, ext: false });
  wall({ axis: 'x', c: 0, a: 2.85, b: 6.85, y: FL2, out: -1, ext: false, openings: [gap(4.2, 1.1, 2.4)] });
  door({ axis: 'x', c: 0, at: 4.2, y: FL2, w: 1.1, h: 2.4, dir: -1 });
  box(M.stone, 4.93, FL2 + 0.008, 2.0, 3.8, 0.012, 3.7);
  // freestanding tub
  box(M.trim, 5.2, FL2 + 0.3, 2.9, 1.8, 0.55, 0.85, 0.27);
  box(M.poolTile, 5.2, FL2 + 0.579, 2.9, 1.45, 0.01, 0.55);
  rod(M.steel, [6.3, FL2, 2.9], [6.3, FL2 + 0.85, 2.9], 0.025);
  rod(M.steel, [6.3, FL2 + 0.85, 2.9], [6.0, FL2 + 0.85, 2.9], 0.025);
  solid(5.2, FL2 + 0.3, 2.9, 1.8, 0.6, 0.85);
  // vanity and mirror
  box(M.wood, 6.55, FL2 + 0.55, 1.2, 0.55, 0.6, 1.6, 0.025);
  box(M.marble, 6.53, FL2 + 0.88, 1.2, 0.62, 0.06, 1.68, 0.015);
  for (const z of [0.8, 1.6]) { cyl(M.trim, 6.5, FL2 + 0.97, z, 0.21, 0.15, 0.12, 24); rod(M.steel, [6.75, FL2 + 0.9, z], [6.62, FL2 + 1.18, z], 0.018); }
  box(M.steel, 6.83, FL2 + 1.65, 1.2, 0.03, 0.9, 1.5, 0.01);
  solid(6.55, FL2 + 0.5, 1.2, 0.62, 1, 1.68);
  // toilet
  box(M.trim, 3.55, FL2 + 0.23, 1.0, 0.55, 0.42, 0.4, 0.14);
  box(M.trim, 3.25, FL2 + 0.6, 1.0, 0.18, 0.5, 0.48, 0.05);
  solid(3.45, FL2 + 0.4, 1.0, 0.6, 0.8, 0.5);

  // --- ceiling fixtures and interior lights ---
  function ceilingLight(x, y, z, intensity, pendant = 0) {
    if (pendant) {
      rod(M.bronze, [x, y, z], [x, y - pendant, z], 0.012);
      cyl(M.bronze, x, y - pendant, z, 0.08, 0.26, 0.2, 24);
      ball(M.lamp, x, y - pendant - 0.1, z, 0.1);
    } else {
      cyl(M.bronze, x, y - 0.025, z, 0.28, 0.28, 0.05, 32);
      cyl(M.lamp, x, y - 0.06, z, 0.24, 0.2, 0.04, 32);
    }
    if (intensity) {
      const l = new THREE.PointLight(0xffd6a0, intensity, 11, 2);
      l.position.set(x, y - pendant - 0.35, z);
      l.userData.base = intensity;
      interiorLights.add(l);
    }
  }
  const C1 = FL2 - 0.25, C2 = TOP;
  ceilingLight(-3.4, C1, 0.8, 22);
  ceilingLight(3.5, C1, -1.2, 14, 0.8); ceilingLight(2.8, C1, -1.2, 0, 0.8); ceilingLight(4.2, C1, -1.2, 0, 0.8);
  ceilingLight(9.55, C1, -1, 14, 0.9);
  ceilingLight(-9.5, C1, 0.8, 14);
  ceilingLight(-2.5, C2, -1, 20);
  ceilingLight(-9.5, C2, 0.5, 14);
  ceilingLight(5, C2, 1.8, 9);

  bins = shellBins;

  /* =============================================================== */
  /* 6. OUTDOOR FURNITURE, LANDSCAPE, BEACH                            */
  /* =============================================================== */
  function lounger(x, y, z, ry) {
    const prev = frame;
    frame = new THREE.Matrix4().makeRotationY(ry).setPosition(x, y, z);
    for (const sx of [-0.33, 0.33]) {
      box(M.wood, sx, 0.26, 0, 0.07, 0.08, 1.95, 0.015);
      for (const sz of [-0.8, 0.8]) box(M.wood, sx, 0.12, sz, 0.07, 0.24, 0.07, 0.012);
    }
    for (let k = -0.3; k <= 0.9; k += 0.13) box(M.wood, 0, 0.29, k, 0.72, 0.03, 0.1, 0.008);
    box(M.fabric, 0, 0.37, 0.28, 0.68, 0.12, 1.3, 0.05);
    const g = new RoundedBoxGeometry(0.68, 0.12, 0.8, 2, 0.05);
    g.rotateX(0.65); g.translate(0, 0.58, -0.66); planarUV(g, 0.8); put(g, M.fabric);
    box(M.blue, 0, 0.45, 0.65, 0.7, 0.025, 0.35, 0.008);
    frame = prev;
    const c = Math.abs(Math.cos(ry)), s = Math.abs(Math.sin(ry));
    solid(x, y + 0.3, z, c * 0.75 + s * 1.95, 0.55, s * 0.75 + c * 1.95);
  }
  function umbrella(x, y, z) {
    cyl(M.steel, x, y + 1.25, z, 0.03, 0.03, 2.5);
    cyl(M.stone, x, y + 0.06, z, 0.28, 0.32, 0.12);
    const g = new THREE.ConeGeometry(1.45, 0.48, 8, 1, true);
    g.translate(x, y + 2.42, z); planarUV(g, 0.8);
    const under = g.clone(); under.scale(1, 1, 1);
    put(g, M.fabric);
    const idx = under.index.array;
    for (let i = 0; i < idx.length; i += 3) [idx[i], idx[i + 1]] = [idx[i + 1], idx[i]];
    under.computeVertexNormals(); under.translate(0, -0.012, 0); put(under, M.fabric);
    for (let i = 0; i < 8; i++) {
      const a = i * Math.PI / 4;
      rod(M.wood, [x, y + 2.62, z], [x + Math.sin(a) * 1.44, y + 2.17, z + Math.cos(a) * 1.44], 0.012);
    }
  }
  for (const x of [-7.6, -6.2]) lounger(x, FL1, 11, 0);
  umbrella(-6.9, FL1, 10.3);
  for (const x of [9.2, 10.7]) lounger(x, FL1, 11.2, 0);
  umbrella(9.95, FL1, 10.4);
  pickable('sideTable', -6.9, FL1, 11.3, 0, () => {
    cyl(M.marble, 0, 0.45, 0, 0.24, 0.24, 0.04, 24); cyl(M.bronze, 0, 0.22, 0, 0.03, 0.03, 0.43); cyl(M.bronze, 0, 0.02, 0, 0.17, 0.19, 0.04);
  });
  pickable('drink', -6.9, FL1 + 0.47, 11.3, 0, () => { cyl(M.glass, 0, 0.08, 0, 0.05, 0.04, 0.16); cyl(M.pot, 0, 0.05, 0, 0.04, 0.035, 0.09); });
  pickable('beachBall', 3, FL1, 14, 0, () => { ball(M.fabric, 0, 0.22, 0, 0.22); ball(M.red, 0, 0.22, 0, 0.222, 0.35, 1, 1); });
  pickable('cooler', -9, FL1, 12.6, 0.4, () => { box(M.blue, 0, 0.2, 0, 0.65, 0.38, 0.4, 0.05); box(M.trim, 0, 0.43, 0, 0.68, 0.09, 0.43, 0.035); });
  [[11.2, -6.6], [11.9, -6.8]].forEach(([x, z], i) => pickable('crate', x, FL1, z, i * 0.4, () => {
    box(M.wood, 0, 0.25, 0, 0.5, 0.5, 0.5, 0.015);
    for (const y of [0.04, 0.46]) for (const s of [-0.24, 0.24]) { box(M.wood, 0, y, s, 0.54, 0.07, 0.05, 0.01); box(M.wood, s, y, 0, 0.05, 0.07, 0.54, 0.01); }
  }));
  // outdoor dining and barbecue on the terrace
  table(10.6, FL1, 5.6, 1.5, 0.9, 0.74, M.wood);
  for (const x of [10.2, 11]) { chair('patioChair', x, FL1, 4.85, 0); chair('patioChair', x, FL1, 6.35, Math.PI); }
  box(M.stone, 13, FL1 + 0.45, 1, 0.8, 0.9, 2.2, 0.03); box(M.steel, 13, FL1 + 1.07, 1, 0.65, 0.34, 1.0, 0.14);
  rod(M.black, [12.63, FL1 + 1.12, 0.65], [12.63, FL1 + 1.12, 1.35], 0.02);
  solid(13, FL1 + 0.6, 1, 0.8, 1.2, 2.2);
  plant(-4.4, FL1, -6.7, 1.2); plant(-0.6, FL1, -6.7, 1.2); plant(-12.8, FL1, 7.2, 1.4);
  lounger(8.3, FL2, -0.5, 0); plant(10.9, FL2, -4.3);

  if (includeLandscaping) {
    function palm(x, z, h, lean) {
      let prev = [x, 0, z];
      const n = 14;
      for (let i = 1; i <= n; i++) {
        const t = i / n, p = [x + lean * t * t, h * t, z + lean * 0.3 * t * t];
        rod(M.trunk, prev, p, 0.2 - t * 0.08, 10);
        cyl(M.trunk, p[0], p[1], p[2], 0.22 - t * 0.07, 0.17 - t * 0.07, 0.09, 10);
        prev = p;
      }
      for (let f = 0; f < 11; f++) {
        const a = f / 11 * Math.PI * 2 + rr(-0.2, 0.2), L = rr(2.2, 3.1), lift = rr(0.5, 1.4);
        const at = t => new THREE.Vector3(prev[0] + Math.cos(a) * L * t, prev[1] + lift * t * 2 - (lift + 1.1) * t * t * 1.3, prev[2] + Math.sin(a) * L * t);
        const side = new THREE.Vector3(-Math.sin(a), 0, Math.cos(a)), tri = [];
        for (let i = 1; i < 28; i++) {
          const t = i / 28, p = at(t), q = at(t + 0.035), len = 0.65 * Math.sin(Math.PI * (t * 0.85 + 0.1));
          for (const s of [-1, 1]) {
            const tip = at(Math.min(1, t + 0.12)).addScaledVector(side, s * len);
            tip.y -= len * 0.35;
            tri.push(p, q, tip);
          }
          rod(M.leaf, p.toArray(), q.toArray(), 0.018 * (1.2 - t), 4);
        }
        const g = new THREE.BufferGeometry().setFromPoints(tri);
        g.computeVertexNormals();
        g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(tri.length * 2), 2));
        put(g, M.leaf);
      }
      for (let i = 0; i < 4; i++) ball(M.trunk, prev[0] + Math.cos(i * 1.6) * 0.18, prev[1] - 0.2, prev[2] + Math.sin(i * 1.6) * 0.18, 0.14);
      solid(x, h / 2, z, 0.45, h, 0.45);
    }
    palm(-15.3, 12, 8.5, -1.2); palm(-16, 3, 10, -0.8); palm(-15, -7, 7.5, 0.6);
    palm(15.5, 13, 7, 1.3); palm(16, -3, 9.5, 0.9); palm(15, 7, 6, -0.4);

    function hedge(x, y, z, w, h, d) {
      box(M.hedge, x, y + h / 2, z, w, h, d, 0.22);
      const n = Math.floor((w * d + w * h + d * h) * 45);
      for (let i = 0; i < n; i++) {
        const top = rand() < 0.4, sx = rand() < 0.5 ? -1 : 1;
        let px = rr(-w / 2, w / 2), py = rr(0.1, h), pz = sx * d / 2;
        if (top) { py = h; pz = rr(-d / 2, d / 2); } else if (w < d) { px = sx * w / 2; pz = rr(-d / 2, d / 2); }
        const g = new THREE.CircleGeometry(0.07, 5);
        g.rotateX(rr(-2, 0)); g.rotateY(rr(0, 6.3)); g.translate(x + px, y + py, z + pz); put(g, M.leaf);
      }
      solid(x, y + h / 2, z, w, h, d);
    }
    hedge(-9, FL1, 14.2, 8.5, 0.7, 0.7); hedge(2, FL1, 14.2, 9, 0.55, 0.7);
    hedge(-13.3, FL1, 0, 0.7, 1.3, 14); hedge(13.3, FL1, -4.5, 0.7, 1.1, 7);
    hedge(5, FL1, -8.2, 12, 0.9, 0.8); hedge(-9, FL1, -8.2, 8, 0.9, 0.8);
  }

  if (includeBeach) {
    box(M.sand, 0, -0.04, 23, 60, 0.1, 16);
    box(M.ocean, 0, -0.03, 46, 60, 0.08, 30);
    for (let x = -30; x < 30; x += 0.8)
      for (let k = 0; k < 3; k++)
        ball(M.foam, x + rr(-0.3, 0.3), 0.012, 31.2 + k * 1.1 + Math.sin(x * 0.23 + k) * 0.7, rr(0.35, 0.7), 1.5, 0.025, 0.4);
    for (let i = 0; i < 260; i++) {        // dune grass tufts
      const x = rr(-20, 20), z = rr(15.3, 19);
      if (x > 7 && x < 11) continue;
      for (let b = 0; b < 14; b++) {
        const g = new THREE.ConeGeometry(0.018, rr(0.3, 0.75), 3);
        g.translate(0, 0.22, 0); g.rotateZ(rr(-0.6, 0.6)); g.rotateX(rr(-0.6, 0.6));
        g.translate(x + rr(-0.2, 0.2), 0, z + rr(-0.2, 0.2)); put(g, M.grass);
      }
    }
    lounger(-3, 0.01, 22, 0.1); lounger(-1.4, 0.01, 22.2, -0.1); umbrella(-2.2, 0, 21.3);
    lounger(4, 0.01, 23, 0.05); lounger(5.4, 0.01, 23, 0);
  }

  /* =============================================================== */
  /* 7. FINALISE                                                       */
  /* =============================================================== */
  flush(shellBins, shell);
  flush(interiorBins, interior);

  // instanced barrel roof tiles
  const tileGeo = new THREE.CylinderGeometry(0.085, 0.11, 0.42, 7, 1, true, -Math.PI / 2, Math.PI);
  const tiles = new THREE.InstancedMesh(tileGeo, M.roof, tileSpots.length);
  const col = new THREE.Color();
  tileSpots.forEach((m, i) => {
    tiles.setMatrixAt(i, m);
    tiles.setColorAt(i, col.setRGB(1, 1, 1).multiplyScalar(rr(0.75, 1.15)));
  });
  tiles.castShadow = tiles.receiveShadow = true;
  shell.add(tiles);

  // exterior lights
  const ext = (color, intensity, dist, x, y, z) => {
    const l = new THREE.PointLight(color, 0, dist, 2);
    l.position.set(x, y, z); l.userData.base = intensity; exteriorLights.add(l);
  };
  ext(0xffb866, 14, 9, -2.5, FL1 + 2.3, -6.8);
  ext(0xffb866, 18, 11, -0.5, FL1 + 2.4, 5);
  ext(0xffb866, 10, 8, -9.5, FL1 + 2.4, 6.8);
  ext(0x35e0ff, 16, 9, 1.5, 0.7, 10.75);

  function syncColliders() {
    group.updateWorldMatrix(true, true);
    colliders.splice(0, colliders.length,
      ...localBoxes.map(b => b.clone().applyMatrix4(group.matrixWorld)),
      ...doors.flatMap(d => d.boxes.map(b => b.col)));
    doors.forEach(refreshDoor);
  }

  let nightK = 0;
  function setTimeOfDay(hour) {
    const day = clamp01(Math.sin((hour - 6) / 12 * Math.PI) * 2.2);
    nightK = 1 - day;
    interiorLights.children.forEach(l => (l.intensity = l.userData.base * (0.2 + 0.8 * nightK)));
    exteriorLights.children.forEach(l => (l.intensity = l.userData.base * nightK));
    M.lamp.emissiveIntensity = 0.3 + 2 * nightK;
    M.porch.emissiveIntensity = 3 * nightK;
  }

  const ray = new THREE.Raycaster(), centre = new THREE.Vector2(), worldPos = new THREE.Vector3();
  function interact(camera, maxDist = 3.2) {
    ray.setFromCamera(centre, camera); ray.far = maxDist;
    const hit = ray.intersectObjects([shell, interior, ...doors.map(d => d.root)], true)
      .find(h => h.object.material !== M.glass || h.object.userData.door);
    const d = hit?.object.userData.door;
    if (d) d.toggle();
    return !!d;
  }

  function update(dt, camera) {
    M.water.normalMap.offset.x += dt * 0.025;
    M.water.normalMap.offset.y += dt * 0.014;
    for (const d of doors) {
      if (d.t === d.target) continue;
      d.t = d.target > d.t ? Math.min(1, d.t + dt * 1.6) : Math.max(0, d.t - dt * 1.6);
      const e = d.t * d.t * (3 - 2 * d.t);
      for (const l of d.leaves) {
        if (d.kind === 'slide') l.pivot.position.x = l.x0 - e * (l.lw - 0.08);
        else l.pivot.rotation.y = e * 1.65 * l.sign * d.dir;
      }
      refreshDoor(d);
    }
    if (camera) {                           // simple distance LOD for large maps
      const near = camera.position.distanceTo(group.getWorldPosition(worldPos)) < lodDistance;
      interior.visible = interiorLights.visible = near;
      exteriorLights.visible = near;
    }
  }

  function dispose() {
    group.removeFromParent();
    const mats = new Set(Object.values(M));
    group.traverse(o => o.geometry?.dispose());
    mats.forEach(m => {
      for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap']) m[k]?.dispose();
      m.dispose();
    });
  }

  scene.add(group);
  syncColliders();
  setTimeOfDay(14);

  return {
    group, colliders, walkables, doors: doors.map(d => d.root), pickables,
    interiorLights, exteriorLights, materials: M,
    update, interact, setTimeOfDay, syncColliders, dispose
  };
}