import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/* =====================================================================
   PROCEDURAL PBR TEXTURES (tileable)
   ===================================================================== */
const hash = (x, y, s = 0) => {
  const n = Math.sin(x * 127.1 + y * 311.7 + s * 74.7) * 43758.5453;
  return n - Math.floor(n);
};
function vnoise(u, v, px, py, s = 0) {
  const x = u * px, y = v * py, ix = Math.floor(x), iy = Math.floor(y);
  let fx = x - ix, fy = y - iy;
  fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
  const h = (i, j) => hash(((i % px) + px) % px, ((j % py) + py) % py, s);
  const a = h(ix, iy), b = h(ix + 1, iy), c = h(ix, iy + 1), d = h(ix + 1, iy + 1);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}
const fbm = (u, v, px, py, s = 0) =>
  vnoise(u, v, px, py, s) * 0.57 + vnoise(u, v, px * 2, py * 2, s + 1) * 0.29 + vnoise(u, v, px * 4, py * 4, s + 2) * 0.14;

/** fn(u,v) -> [r,g,b,height(0..1),roughness(0..1),metalness(0..1)] */
function pbr(size, tile, fn, strength = 3) {
  const make = () => { const c = document.createElement('canvas'); c.width = c.height = size; return c; };
  const canv = [make(), make(), make(), make()];
  const ctx = canv.map(c => c.getContext('2d'));
  const img = ctx.map(c => c.createImageData(size, size));
  const H = new Float32Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const [r, g, b, h, ro, me = 0] = fn((x + 0.5) / size, 1 - (y + 0.5) / size);
    const i = y * size + x, k = i * 4;
    H[i] = h;
    img[0].data.set([r, g, b, 255], k);
    img[2].data.set([ro * 255, ro * 255, ro * 255, 255], k);
    img[3].data.set([me * 255, me * 255, me * 255, 255], k);
  }
  const at = (x, y) => H[((y + size) % size) * size + ((x + size) % size)];
  const s = strength * size / 512;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const nx = -(at(x + 1, y) - at(x - 1, y)) * s, ny = -(at(x, y - 1) - at(x, y + 1)) * s;
    const l = Math.hypot(nx, ny, 1);
    img[1].data.set([(nx / l * 0.5 + 0.5) * 255, (ny / l * 0.5 + 0.5) * 255, (1 / l * 0.5 + 0.5) * 255, 255], (y * size + x) * 4);
  }
  const tex = canv.map((c, i) => {
    ctx[i].putImageData(img[i], 0, 0);
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(1 / tile, 1 / tile);       // UVs are authored in metres
    t.anisotropy = 8;
    if (i === 0) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  });
  return { map: tex[0], normalMap: tex[1], roughnessMap: tex[2], metalnessMap: tex[3] };
}
const tint = (c, k) => [c[0] * k, c[1] * k, c[2] * k];

function buildTextures() {
  const siding = pbr(1024, 1.2, (u, v) => {           // lap siding, 8 boards per tile
    const row = Math.floor(v * 8), f = v * 8 - row;
    const n = fbm(u, v, 8, 96), grime = fbm(u, v, 3, 3, 9);
    const k = 0.9 + n * 0.14 + (hash(row, 3) - 0.5) * 0.05 - (f > 0.9 ? 0.28 : 0) - grime * 0.06;
    return [...tint([132, 143, 113], k), (1 - f) * 0.8 + n * 0.08, 0.7 + n * 0.15];
  }, 4);
  const shake = pbr(1024, 1.2, (u, v) => {            // gable shakes
    const row = Math.floor(v * 7), f = v * 7 - row;
    const x = u * 10 + hash(row, 1), col = Math.floor(x) % 10, fx = x - Math.floor(x);
    const gap = fx < 0.05, n = fbm(u, v, 64, 8, 4);
    const k = 0.82 + hash(col, row) * 0.22 + n * 0.14 - (f > 0.9 ? 0.3 : 0) - (gap ? 0.3 : 0);
    return [...tint([122, 128, 100], k), gap ? 0 : (1 - f) * 0.7 + hash(col, row) * 0.2, 0.85];
  }, 4);
  const shingle = pbr(1024, 2, (u, v) => {            // architectural asphalt shingles
    const row = Math.floor(v * 14), f = v * 14 - row;
    const x = u * 9 + hash(row, 7), col = Math.floor(x) % 9, fx = x - Math.floor(x);
    const t = hash(col, row, 2), g = hash(Math.floor(u * 700), Math.floor(v * 700));
    const slot = fx < 0.035 || (t > 0.6 && fx > 0.7);
    const k = 0.72 + t * 0.35 + g * 0.3 - (f > 0.86 ? 0.25 : 0) - (slot ? 0.12 : 0);
    return [...tint([99, 85, 72], k), (1 - f) * 0.55 + g * 0.2 - (slot ? 0.15 : 0), 0.92];
  }, 4);
  const wood = (base, planks, tile, rough) => pbr(1024, tile, (u, v) => {
    const p = Math.floor(u * planks), f = u * planks - p;
    const w = fbm(u, v, 6, 3, p) * 3;
    const grain = fbm(u + w * 0.012, v, 96, 4, 11);
    const groove = f < 0.025;
    const k = 0.72 + grain * 0.5 + (hash(p, 5) - 0.5) * 0.18 - (groove ? 0.35 : 0);
    return [...tint(base, k), groove ? 0 : 0.6 + grain * 0.2, rough + grain * 0.12];
  }, 2);
  const stone = pbr(1024, 1.2, (u, v) => {            // ledge-stone veneer (tileable Voronoi)
    const GX = 5, GY = 9, x = u * GX, y = v * GY;
    let d1 = 9, d2 = 9, id = 0;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const cx = Math.floor(x) + i, cy = Math.floor(y) + j;
      const wx = (cx + GX) % GX, wy = (cy + GY) % GY;
      const d = Math.hypot(x - cx - hash(wx, wy, 1), (y - cy - 0.5 - (hash(wx, wy, 2) - 0.5) * 0.4) * 1.25);
      if (d < d1) { d2 = d1; d1 = d; id = wx + wy * GX; } else if (d < d2) d2 = d;
    }
    const mortar = d2 - d1 < 0.09, n = fbm(u, v, 24, 24);
    if (mortar) return [...tint([150, 144, 132], 0.8 + n * 0.3), 0.1 * n, 0.97];
    const pal = [[142, 130, 114], [112, 108, 102], [164, 148, 124], [128, 116, 100]][Math.floor(hash(id, 9) * 4)];
    return [...tint(pal, 0.7 + n * 0.6), 0.55 + n * 0.45, 0.88];
  }, 5);
  const speck = (base, tile, amp, rough, size = 512) => pbr(size, tile, (u, v) => {
    const n = fbm(u, v, 8, 8), g = hash(Math.floor(u * size), Math.floor(v * size));
    return [...tint(base, 1 - amp + n * amp + g * amp), n * 0.4 + g * 0.3, rough];
  }, 1.5);
  const tileTex = pbr(512, 1.2, (u, v) => {
    const line = (u * 4) % 1 < 0.025 || (v * 4) % 1 < 0.025, n = fbm(u, v, 6, 6, 3);
    return [...(line ? [150, 148, 142] : tint([214, 210, 200], 0.9 + n * 0.2)), line ? 0 : 0.5, line ? 0.9 : 0.25];
  });
  const metal = pbr(512, 1, (u, v) => {
    const n = fbm(u, v, 2, 128);
    return [...tint([176, 180, 184], 0.85 + n * 0.3), n * 0.2, 0.25 + n * 0.2, 1];
  }, 1);
  return {
    siding, shake, shingle, stone, metal, tile: tileTex,
    cedar: wood([158, 92, 46], 7, 1, 0.45),
    floor: wood([150, 108, 70], 12, 2, 0.35),
    fence: wood([135, 105, 76], 8, 1.2, 0.8),
    trim: speck([232, 227, 212], 1, 0.06, 0.55),
    drywall: speck([222, 214, 198], 2, 0.04, 0.9),
    concrete: speck([176, 172, 164], 3, 0.16, 0.92),
    grass: speck([88, 118, 48], 2.5, 0.35, 0.98),
    fabric: speck([108, 122, 136], 0.5, 0.2, 0.96),
    rug: speck([142, 72, 58], 0.8, 0.25, 0.98),
    linen: speck([220, 215, 204], 0.6, 0.08, 0.95),
    mulch: speck([84, 56, 38], 0.8, 0.45, 1),
  };
}

function buildMaterials(overrides = {}) {
  const T = buildTextures(), M = {};
  for (const [k, t] of Object.entries(T)) {
    M[k] = new THREE.MeshStandardMaterial({
      map: t.map, normalMap: t.normalMap, roughnessMap: t.roughnessMap, roughness: 1,
      metalnessMap: k === 'metal' ? t.metalnessMap : null, metalness: k === 'metal' ? 0.9 : 0,
    });
  }
  const flat = (color, roughness = 0.6, metalness = 0, extra = {}) =>
    new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });
  Object.assign(M, {
    dark: flat(0x222325, 0.5, 0.5),
    white: flat(0xf2f1ec, 0.25),
    red: flat(0xb3261e, 0.35, 0.2),
    orange: flat(0xe8641a, 0.7),
    blue: flat(0x2f5d86, 0.6),
    cardboard: flat(0xa57c50, 0.95),
    terracotta: flat(0xa85a3a, 0.85),
    mirror: flat(0xcfd8dc, 0.04, 1),
    glass: new THREE.MeshPhysicalMaterial({ color: 0xbcd6e0, roughness: 0.04, metalness: 0, transparent: true, opacity: 0.24, clearcoat: 1, side: THREE.DoubleSide, depthWrite: false }),
    bulbIn: flat(0xfff2d8, 0.4, 0, { emissive: 0xffd9a0, emissiveIntensity: 1 }),
    bulbOut: flat(0xffe6b0, 0.4, 0, { emissive: 0xffb45a, emissiveIntensity: 1 }),
    screen: flat(0x0b1624, 0.15, 0, { emissive: 0x3f7fbf, emissiveIntensity: 0.8 }),
  });
  return Object.assign(M, overrides);
}

/* =====================================================================
   BUILDING
   ===================================================================== */
export function createBuilding(scene, materials = {}, options = {}) {
  const { position = new THREE.Vector3(), rotationY = 0, includeSite = true } = options;
  const M = buildMaterials(materials);
  const group = new THREE.Group();
  group.name = 'CraftsmanBungalow';

  const bins = new Map();             // static geometry, merged per material
  const localColliders = [], colliders = [], walkables = [], doors = [], pickables = [];
  const lights = { interior: [], exterior: [] };
  const V = (x, y, z) => new THREE.Vector3(x, y, z);

  /* ---------- geometry helpers ---------- */
  function planarUV(g) {
    const p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv;
    for (let i = 0; i < p.count; i++) {
      const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
      if (ax >= ay && ax >= az) uv.setXY(i, p.getZ(i), p.getY(i));
      else if (ay >= az) uv.setXY(i, p.getX(i), p.getZ(i));
      else uv.setXY(i, p.getX(i), p.getY(i));
    }
  }
  function emit(geo, mat, matrix, planar = true) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    if (matrix) g.applyMatrix4(matrix);
    if (planar) planarUV(g);
    if (!bins.has(mat)) bins.set(mat, []);
    bins.get(mat).push(g);
  }
  /** Axis-aligned box by min/max corners. r = bevel radius, m = local frame */
  function box(x0, y0, z0, x1, y1, z1, mat, { r = 0, m = null } = {}) {
    const w = x1 - x0, h = y1 - y0, d = z1 - z0;
    const rr = Math.min(r, Math.min(w, h, d) * 0.45);
    const g = rr > 0 ? new RoundedBoxGeometry(w, h, d, 2, rr) : new THREE.BoxGeometry(w, h, d);
    g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    emit(g, mat, m);
  }
  const collide = (x0, y0, z0, x1, y1, z1) => localColliders.push(new THREE.Box3(V(x0, y0, z0), V(x1, y1, z1)));
  const solid = (x0, y0, z0, x1, y1, z1, mat, r = 0.02) => { box(x0, y0, z0, x1, y1, z1, mat, { r }); collide(x0, y0, z0, x1, y1, z1); };
  const frame = (x, y, z, ry) => new THREE.Matrix4().makeRotationY(ry).setPosition(x, y, z);
  function beam(a, b, w, d, mat) {
    const dir = b.clone().sub(a), len = dir.length();
    const q = new THREE.Quaternion().setFromUnitVectors(V(1, 0, 0), dir.normalize());
    const m = new THREE.Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), q, V(1, 1, 1));
    emit(new RoundedBoxGeometry(len, w, d, 1, Math.min(w, d) * 0.15), mat, m);
  }
  function cyl(x, y, z, rt, rb, h, mat, seg = 16, rot = null) {
    const g = new THREE.CylinderGeometry(rt, rb, h, seg);
    if (rot) { g.rotateX(rot[0]); g.rotateZ(rot[1]); }
    g.translate(x, y, z);
    emit(g, mat);
  }
  /** Thick sloped panel; p0->p1 is the eave edge */
  function slab(pts, t, topMat, underMat) {
    let p = pts;
    const n = p[1].clone().sub(p[0]).cross(p[2].clone().sub(p[0]));
    if (n.y < 0) { p = [p[1], p[0], p[3], p[2]]; }
    const nn = p[1].clone().sub(p[0]).cross(p[2].clone().sub(p[0])).normalize();
    const e1 = p[1].clone().sub(p[0]).normalize(), e2 = nn.clone().cross(e1);
    const q = p.map(v => v.clone().add(V(0, -t, 0)));
    const make = (tris) => {
      const pos = [], uv = [];
      tris.forEach(v => {
        pos.push(v.x, v.y, v.z);
        const d = v.clone().sub(p[0]);
        uv.push(d.dot(e1), d.dot(e2));
      });
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.computeVertexNormals();
      return g;
    };
    emit(make([p[0], p[1], p[2], p[0], p[2], p[3]]), topMat, null, false);
    const under = [q[0], q[2], q[1], q[0], q[3], q[2]];
    for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; under.push(p[i], q[i], q[j], p[i], q[j], p[j]); }
    emit(make(under), underMat);
  }
  /** Gable triangle. axis 'z': faces ±z at z=c. axis 'x': faces ±x at x=c */
  function gable(axis, c, a0, a1, y, rise, mat, t = 0.14) {
    const s = new THREE.Shape();
    s.moveTo(a0, y); s.lineTo(a1, y); s.lineTo((a0 + a1) / 2, y + rise); s.closePath();
    const g = new THREE.ExtrudeGeometry(s, { depth: t, bevelEnabled: false });
    if (axis === 'z') g.translate(0, 0, c - t / 2);
    else { g.rotateY(-Math.PI / 2); g.translate(c + t / 2, 0, 0); }
    emit(g, mat, null, false);
  }
  /** Invisible walk surface for downward raycasts */
  const walkMat = new THREE.MeshBasicMaterial({ visible: false, side: THREE.DoubleSide });
  function walk(x0, x1, z0, y0, z1, y1) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(
      [x0, y0, z0, x1, y0, z0, x1, y1, z1, x0, y0, z0, x1, y1, z1, x0, y1, z1], 3));
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, walkMat);
    m.userData.walkable = true;
    group.add(m); walkables.push(m);
  }
  const floorRect = (x0, x1, z0, z1, y) => walk(x0, x1, z0, y, z1, y);

  /* ---------- windows ---------- */
  function windowUnit(axis, c, o, out, t) {
    const x = axis === 'x' ? o.c : c, z = axis === 'x' ? c : o.c;
    const ry = axis === 'x' ? (out > 0 ? 0 : Math.PI) : (out > 0 ? Math.PI / 2 : -Math.PI / 2);
    const m = frame(x, o.sill, z, ry);                       // local +z = outside
    const w = o.w / 2, h = o.h, f = t / 2;
    const B = (x0, y0, z0, x1, y1, z1, mat, r = 0.008) => box(x0, y0, z0, x1, y1, z1, mat, { r, m });
    // exterior casing, head cap and sloped-look sill
    B(-w - 0.11, -0.02, f, -w, h + 0.02, f + 0.045, M.trim);
    B(w, -0.02, f, w + 0.11, h + 0.02, f + 0.045, M.trim);
    B(-w - 0.14, h, f, w + 0.14, h + 0.17, f + 0.055, M.trim);
    B(-w - 0.18, h + 0.17, f, w + 0.18, h + 0.22, f + 0.1, M.trim);
    B(-w - 0.16, -0.08, f - 0.02, w + 0.16, -0.01, f + 0.12, M.trim);
    B(-w - 0.11, -0.18, f, w + 0.11, -0.08, f + 0.035, M.trim);
    // jamb liners
    B(-w, 0, -f, -w + 0.04, h, f, M.trim); B(w - 0.04, 0, -f, w, h, f, M.trim);
    B(-w, h - 0.04, -f, w, h, f, M.trim); B(-w, 0, -f, w, 0.04, f, M.trim);
    // sashes (recessed)
    const units = o.units || Math.max(1, Math.round(o.w / 0.85)), uw = o.w / units;
    for (let i = 0; i < units; i++) {
      const a = -w + i * uw, b = a + uw;
      B(a + 0.02, 0.03, -0.01, a + 0.08, h - 0.03, 0.045, M.trim);
      B(b - 0.08, 0.03, -0.01, b - 0.02, h - 0.03, 0.045, M.trim);
      B(a + 0.02, 0.03, -0.01, b - 0.02, 0.11, 0.045, M.trim);
      B(a + 0.02, h - 0.1, -0.01, b - 0.02, h - 0.03, 0.045, M.trim);
      B(a + 0.02, h * 0.6 - 0.03, -0.01, b - 0.02, h * 0.6 + 0.03, 0.055, M.trim);
      for (let k = 1; k < 3; k++) B(a + uw * k / 3 - 0.012, h * 0.6, 0.005, a + uw * k / 3 + 0.012, h - 0.08, 0.035, M.trim, 0);
      if (i) B(a - 0.035, 0, -0.02, a + 0.035, h, f + 0.03, M.trim);
    }
    B(-w + 0.04, 0.04, 0.008, w - 0.04, h - 0.04, 0.016, M.glass, 0);
    // interior casing, stool, curtain rod and drapes
    B(-w - 0.08, -0.02, -f - 0.025, -w, h + 0.08, -f, M.trim);
    B(w, -0.02, -f - 0.025, w + 0.08, h + 0.08, -f, M.trim);
    B(-w - 0.08, h, -f - 0.025, w + 0.08, h + 0.08, -f, M.trim);
    B(-w - 0.1, -0.05, -f - 0.09, w + 0.1, 0, -f, M.trim);
    if (o.curtain !== false) {
      B(-w - 0.2, h + 0.13, -f - 0.1, w + 0.2, h + 0.155, -f - 0.075, M.dark);
      for (const s of [-1, 1]) for (let k = 0; k < 3; k++) {
        const cx = s * (w + 0.12 - k * 0.07);
        B(cx - 0.045, -0.2, -f - 0.11 - (k % 2) * 0.025, cx + 0.045, h + 0.13, -f - 0.075 - (k % 2) * 0.025, M.linen, 0.015);
      }
    }
  }

  /* ---------- walls with real openings ---------- */
  // axis 'x' runs along X at z=c; axis 'z' runs along Z at x=c. out = exterior side (0 = interior wall)
  function wall(axis, c, a0, a1, y0, y1, { out = 0, t = out ? 0.2 : 0.14, open = [], ext = M.siding, int = M.drywall } = {}) {
    const neg = out < 0 ? ext : int, pos = out > 0 ? ext : int;
    const piece = (p, q, u, v) => {
      if (q - p < 0.01 || v - u < 0.01) return;
      if (axis === 'x') { box(p, u, c - t / 2, q, v, c, neg); box(p, u, c, q, v, c + t / 2, pos); collide(p, u, c - t / 2, q, v, c + t / 2); }
      else { box(c - t / 2, u, p, c, v, q, neg); box(c, u, p, c + t / 2, v, q, pos); collide(c - t / 2, u, p, c + t / 2, v, q); }
    };
    let cursor = a0;
    for (const o of [...open].sort((m, n) => m.c - n.c)) {
      const l = o.c - o.w / 2, r = o.c + o.w / 2;
      piece(cursor, l, y0, y1);
      piece(l, r, y0, o.sill);
      piece(l, r, o.sill + o.h, y1);
      cursor = r;
      if (o.type === 'window') {
        windowUnit(axis, c, o, out, t);
        if (axis === 'x') collide(l, o.sill, c - 0.03, r, o.sill + o.h, c + 0.03);
        else collide(c - 0.03, o.sill, l, c + 0.03, o.sill + o.h, r);
      }
    }
    piece(cursor, a1, y0, y1);
  }
  const win = (c, w, sill, h, extra = {}) => ({ c, w, sill, h, type: 'window', ...extra });
  const hole = (c, w, sill, h) => ({ c, w, sill, h, type: 'door' });
  const G = 0.45, U = 3.6;           // floor levels

  /* ===== SHELL: ground floor ===== */
  wall('x', 3, -7, 1.4, 0, U, { out: 1, open: [win(-4.9, 2.4, G + 0.75, 1.55), hole(-2, 1.05, G, 2.3), win(0.15, 0.85, G + 0.75, 1.55)] });
  wall('x', 4.2, 1.4, 7.1, 0, U, { out: 1, open: [hole(4.2, 4.6, 0, 2.55)] });
  wall('z', -7, -6.1, 3.1, 0, U, { out: -1, open: [win(-3.8, 1.7, G + 0.9, 1.3), win(2.25, 0.8, G + 1.2, 0.9)] });
  wall('x', -6, -6.9, 6.9, 0, U, { out: -1, open: [win(-4.7, 1.8, G + 1.1, 1.1, { curtain: false }), hole(-1, 1, G, 2.3), win(4, 1.6, G + 1.1, 1.1)] });
  wall('z', 7, -6.1, -1.5, 0, U, { out: 1, open: [win(-3.8, 1.2, G + 1, 1.2)] });
  wall('z', 7, -1.5, 4.3, 0, U, { out: 1, open: [win(1.4, 1.2, 1.3, 1)] });
  wall('z', 1.4, 3.1, 4.1, 0, U, { out: -1, t: 0.16 });
  // interior walls
  wall('z', 1.4, -5.9, 2.9, 0, 3.35, { t: 0.16, open: [hole(-4.8, 0.95, G, 2.2), hole(2.2, 0.95, G, 2.2)] });
  wall('x', -1.5, 1.48, 6.9, 0, 3.35);

  /* ===== SHELL: upper floor ===== */
  wall('x', 3, -7, 7, U, 6.45, { out: 1, open: [win(-3.7, 2.7, 4.35, 1.45), win(0.2, 0.9, 4.35, 1.45), win(4.2, 2, 4.35, 1.45)] });
  wall('x', -6, -6.9, 6.9, U, 6.45, { out: -1, open: [win(-4.6, 1.8, 4.5, 1.25), win(-0.4, 1.1, 4.5, 1.25), win(4.2, 0.9, 5, 0.75, { curtain: false })] });
  wall('z', -7, -6.1, 3.1, U, 6.45, { out: -1, open: [win(-4, 1.5, 4.45, 1.3), win(0.8, 1.5, 4.45, 1.3)] });
  wall('z', 7, -6.1, 3.1, U, 6.45, { out: 1, open: [win(-4, 0.8, 4.8, 0.9, { curtain: false }), win(1, 1.6, 4.45, 1.3)] });
  wall('z', -2.2, -5.9, 2.9, U, 6.35, { open: [hole(-0.5, 0.95, U, 2.2)] });
  wall('z', 1.4, -5.9, 2.9, U, 6.35, { open: [hole(-4.6, 0.95, U, 2.2), hole(1.9, 0.95, U, 2.2)] });
  wall('x', -2.2, 1.47, 6.9, U, 6.35);

  /* ===== FLOORS / CEILINGS ===== */
  box(-6.9, 0, -5.9, 1.4, G, 2.9, M.floor); floorRect(-6.9, 1.4, -5.9, 3.1, G);
  box(1.4, 0, -5.9, 6.9, G, -1.5, M.tile);  floorRect(1.4, 6.9, -5.9, -1.5, G);
  floorRect(1.25, 1.55, -5.28, -4.32, G);                               // mudroom threshold
  box(1.48, 0, -1.43, 6.9, 0.05, 4.2, M.concrete); floorRect(1.48, 6.9, -1.43, 4.4, 0.05);
  floorRect(-1.5, -0.5, -6.2, -5.8, G);                                 // back threshold
  const upperRects = [[-6.9, 0.15, -5.9, 2.9], [0.15, 1.4, 0.9, 2.9], [0.15, 1.4, -5.9, -3.28], [1.4, 6.9, -5.9, 2.9]];
  upperRects.forEach(([x0, x1, z0, z1], i) => {
    box(x0, 3.35, z0, x1, 3.5, z1, M.drywall);
    box(x0, 3.5, z0, x1, U, z1, i === 3 ? M.floor : M.floor);
    floorRect(x0, x1, z0, z1, U);
  });
  box(1.45, U, -5.9, 6.9, U + 0.008, -2.27, M.tile);                    // bathroom tile
  box(-6.9, 6.35, -5.9, 6.9, 6.45, 2.9, M.drywall);
  // interior baseboards and crown along perimeter
  for (const y of [G, U]) {
    box(-6.9, y, -5.9, -6.875, y + 0.12, 2.9, M.trim);
    box(-6.9, y, 2.875, -2.55, y + 0.12, 2.9, M.trim);
    box(-6.9, y, -5.9, -1.55, y + 0.12, -5.875, M.trim);
  }
  for (const y of [3.27, 6.27]) {
    box(-6.9, y, -5.9, -6.84, y + 0.08, 2.9, M.trim);
    box(-6.9, y, 2.84, 1.3, y + 0.08, 2.9, M.trim);
    box(-6.9, y, -5.9, 1.3, y + 0.08, -5.84, M.trim);
  }

  /* ===== STAIRS ===== */
  const N = 16, rise = (U - G) / N, run = 0.28, zs = 1.2;
  for (let i = 0; i < N; i++) {
    const z1 = zs - i * run, z0 = z1 - run, y = G + (i + 1) * rise;
    box(0.2, G, z0, 1.32, y - 0.04, z1, M.drywall);
    box(0.18, y - 0.045, z0, 1.32, y, z1 + 0.03, M.floor, { r: 0.012 });
    collide(0.12, G, z0, 0.2, y + 0.9, z1);
    box(0.17, y, z0 + 0.12, 0.21, y + 0.9, z0 + 0.16, M.trim);
  }
  walk(0.2, 1.32, zs, G, zs - N * run, U);
  beam(V(0.19, G + rise + 0.92, zs), V(0.19, U + 0.95, zs - N * run), 0.07, 0.08, M.cedar);
  box(0.13, G, zs - 0.06, 0.25, G + 1.2, zs + 0.06, M.cedar, { r: 0.02 });
  collide(0.2, G, -3.32, 1.32, 3.2, -3.28);
  // upstairs guard rail
  for (let z = -3.26; z <= 0.9; z += 0.16) box(0.11, U, z, 0.14, U + 0.95, z + 0.03, M.trim);
  for (let x = 0.15; x <= 1.3; x += 0.16) box(x, U, 0.91, x + 0.03, U + 0.95, 0.94, M.trim);
  box(0.08, U + 0.95, -3.28, 0.17, U + 1.02, 0.97, M.cedar, { r: 0.02 });
  box(0.08, U + 0.95, 0.89, 1.32, U + 1.02, 0.97, M.cedar, { r: 0.02 });
  collide(0.1, U, -3.28, 0.15, U + 1, 0.95); collide(0.1, U, 0.9, 1.32, U + 1, 0.96);

  /* ===== ROOFS ===== */
  const O = 0.55, eave = 6.45, mr = 2.1, k = mr / 4.5;
  const yE = eave - O * k + 0.14, yR = eave + mr + 0.14;
  slab([V(-7.6, yE, 3 + O), V(7.6, yE, 3 + O), V(7.6, yR, -1.5), V(-7.6, yR, -1.5)], 0.14, M.shingle, M.cedar);
  slab([V(7.6, yE, -6 - O), V(-7.6, yE, -6 - O), V(-7.6, yR, -1.5), V(7.6, yR, -1.5)], 0.14, M.shingle, M.cedar);
  beam(V(-7.6, yR + 0.02, -1.5), V(7.6, yR + 0.02, -1.5), 0.09, 0.28, M.shingle);
  for (const s of [-1, 1]) {
    gable('x', s * 7.02, -6, 3, eave, mr, M.shake);
    beam(V(s * 7.58, yE - 0.12, 3 + O), V(s * 7.58, yR - 0.12, -1.5), 0.22, 0.07, M.trim);
    beam(V(s * 7.58, yE - 0.12, -6 - O), V(s * 7.58, yR - 0.12, -1.5), 0.22, 0.07, M.trim);
    for (const [zz, yy] of [[-4.6, 6.75], [-1.5, 8.15], [1.6, 6.75]])          // side knee braces
      beam(V(s * 7.1, yy - 0.5, zz), V(s * 7.55, yy, zz), 0.1, 0.1, M.cedar);
  }
  /** Craftsman front gable with timber truss and corbels */
  function crossGable(x0, x1, zWall, zBack, y, rs, zFront, shakeMat = M.shake) {
    const cx = (x0 + x1) / 2, s = rs / ((x1 - x0) / 2), ov = 0.5;
    const ye = y - ov * s + 0.16, yr = y + rs + 0.16;
    slab([V(x0 - ov, ye, zBack), V(x0 - ov, ye, zFront), V(cx, yr, zFront), V(cx, yr, zBack)], 0.14, M.shingle, M.cedar);
    slab([V(x1 + ov, ye, zFront), V(x1 + ov, ye, zBack), V(cx, yr, zBack), V(cx, yr, zFront)], 0.14, M.shingle, M.cedar);
    beam(V(cx, yr + 0.02, zBack), V(cx, yr + 0.02, zFront), 0.08, 0.24, M.shingle);
    gable('z', zWall, x0, x1, y, rs, shakeMat);
    const zf = zFront - 0.07;
    for (const [ex] of [[x0 - ov], [x1 + ov]]) {
      beam(V(ex, ye - 0.14, zFront - 0.02), V(cx, yr - 0.14, zFront - 0.02), 0.2, 0.07, M.trim);   // barge board
      beam(V(ex, ye - 0.27, zf), V(cx, yr - 0.27, zf), 0.09, 0.09, M.cedar);
    }
    const tie = y + rs * 0.42, half = (x1 - x0) / 2 * 0.58;
    beam(V(cx - half - 0.1, tie, zf), V(cx + half + 0.1, tie, zf), 0.13, 0.12, M.cedar);
    beam(V(cx, tie - 0.12, zf), V(cx, yr - 0.3, zf), 0.13, 0.12, M.cedar);
    for (const d of [-1, 1]) {
      beam(V(cx, tie + 0.06, zf), V(cx + d * half * 0.55, tie + rs * 0.26, zf), 0.09, 0.09, M.cedar);
      const bx = d < 0 ? x0 + 0.18 : x1 - 0.18;                               // knee braces
      beam(V(bx, y - 0.5, zWall + 0.14), V(bx, y + 0.18, zFront - 0.12), 0.11, 0.11, M.cedar);
      beam(V(bx, y + 0.18, zWall + 0.1), V(bx, y + 0.18, zFront - 0.05), 0.11, 0.11, M.cedar);
      box(bx - 0.06, y - 0.65, zWall + 0.07, bx + 0.06, y + 0.24, zWall + 0.16, M.cedar, { r: 0.015 });
    }
  }
  crossGable(-6.5, -0.9, 3.12, -1.5, eave, 2.0, 3.85);
  crossGable(2.3, 6.1, 3.08, -0.6, eave, 1.35, 3.75);

  // porch + garage shed roofs
  slab([V(-7.45, 3.12, 5.95), V(1.45, 3.12, 5.95), V(1.45, 3.8, 3.05), V(-7.45, 3.8, 3.05)], 0.12, M.shingle, M.cedar);
  slab([V(1.45, 3.22, 4.75), V(7.45, 3.22, 4.75), V(7.45, 3.8, 3.05), V(1.45, 3.8, 3.05)], 0.12, M.shingle, M.cedar);
  box(-7.45, 2.93, 5.9, 1.45, 3.08, 5.97, M.trim);
  box(1.45, 3.03, 4.71, 7.45, 3.18, 4.78, M.trim);
  for (let x = -7.2; x <= 1.2; x += 0.6) beam(V(x, 3.55, 3.15), V(x, 2.97, 5.9), 0.1, 0.07, M.cedar);
  for (let x = 1.7; x <= 7.3; x += 0.7) beam(V(x, 3.55, 3.15), V(x, 3.04, 4.73), 0.1, 0.07, M.cedar);
  crossGable(-3.45, -0.55, 5.45, 3.6, 3.28, 0.9, 6.05);                        // entry gable
  // rafter tails on main eaves
  for (let x = -7.3; x <= 7.31; x += 0.6) {
    box(x - 0.035, yE - 0.27, -6.5, x + 0.035, yE - 0.14, -6.05, M.cedar);
    box(x - 0.035, yE - 0.27, 3.05, x + 0.035, yE - 0.14, 3.5, M.cedar);
  }
  // gutters, downspouts, vents, plumbing stacks
  for (const z of [3.6, -6.6]) box(-7.6, yE - 0.22, z - 0.06, 7.6, yE - 0.11, z + 0.06, M.trim, { r: 0.03 });
  for (const [x, z] of [[-7.14, -6.14], [7.14, -6.14], [-7.14, 3.14], [7.14, 3.14]]) {
    cyl(x, 3.1, z, 0.04, 0.04, 5.9, M.trim, 10);
    for (let y = 0.8; y < 6; y += 1.5) box(x - 0.06, y, z - 0.06, x + 0.06, y + 0.04, z + 0.06, M.metal);
  }
  for (const [x, z] of [[-1, -3.4], [3.5, -3.8], [5, -2.8]]) {
    const y = yR - Math.abs(z + 1.5) * k;
    cyl(x, y + 0.2, z, 0.06, 0.06, 0.45, M.metal, 12);
    cyl(x, y + 0.45, z, 0.11, 0.11, 0.04, M.dark, 12);
  }
  box(1.4, yR - 1.2, -4.2, 1.95, yR - 0.85, -3.7, M.dark, { r: 0.05 });

  /* ===== TRIM + STONE FOUNDATION ===== */
  for (const [x, z, h] of [[-7.1, -6.1, 6.4], [7.1, -6.1, 6.4], [-7.1, 3.1, 6.4], [7.1, 3.1, 6.4], [7.1, 4.3, 3.3], [1.34, 4.3, 3.3]])
    box(x - 0.075, 0, z - 0.075, x + 0.075, h, z + 0.075, M.trim, { r: 0.012 });
  box(-7.14, 3.42, -6.14, 7.14, 3.6, -6.09, M.trim);
  box(-7.14, 3.42, -6.14, -7.09, 3.6, 3.14, M.trim);
  box(7.09, 3.42, -6.14, 7.14, 3.6, 3.14, M.trim);
  const skirt = (x0, z0, x1, z1) => { box(x0, 0, z0, x1, 0.55, z1, M.stone, { r: 0.015 }); box(x0 - 0.02, 0.55, z0 - 0.02, x1 + 0.02, 0.6, z1 + 0.02, M.concrete); };
  skirt(-7.18, -6.17, -1.55, -6.08); skirt(-0.45, -6.17, 7.18, -6.08);
  skirt(-7.18, -6.1, -7.08, 3.1); skirt(7.08, -6.1, 7.18, 4.3);
  skirt(1.45, 4.28, 1.9, 4.38); skirt(6.5, 4.28, 7.15, 4.38);

  /* ===== PORCH ===== */
  box(-7.15, 0, 3.1, 1.32, 0.37, 5.55, M.stone);
  box(-7.2, 0.37, 3.1, 1.34, G, 5.62, M.floor, { r: 0.015 });
  floorRect(-7.2, 1.34, 3, 5.62, G);
  for (let i = 0; i < 3; i++) {
    const z0 = 5.6 + i * 0.3, y = G - i * 0.15;
    box(-3.2, 0, z0, -0.8, y - 0.05, z0 + 0.3, M.stone);
    box(-3.25, y - 0.05, z0, -0.75, y, z0 + 0.34, M.concrete, { r: 0.012 });
  }
  walk(-3.25, -0.75, 6.65, 0, 5.62, G);
  function column(x, z) {
    box(x - 0.3, 0, z - 0.3, x + 0.3, 1.35, z + 0.3, M.stone, { r: 0.03 });
    box(x - 0.36, 1.35, z - 0.36, x + 0.36, 1.45, z + 0.36, M.concrete, { r: 0.02 });
    collide(x - 0.32, 0, z - 0.32, x + 0.32, 3, z + 0.32);
    const g = new THREE.CylinderGeometry(0.155, 0.235, 1.42, 4).toNonIndexed();
    g.rotateY(Math.PI / 4); g.computeVertexNormals(); g.translate(x, 2.16, z);
    emit(g, M.trim);
    box(x - 0.21, 1.45, z - 0.21, x + 0.21, 1.57, z + 0.21, M.trim, { r: 0.012 });
    box(x - 0.16, 2.84, z - 0.16, x + 0.16, 2.93, z + 0.16, M.trim, { r: 0.012 });
  }
  [-6.75, -3.4, -0.6, 1.0].forEach(x => column(x, 5.3));
  box(-7.2, 2.93, 5.2, 1.34, 3.17, 5.42, M.trim, { r: 0.012 });

  /* ===== DOORS ===== */
  let doorSeq = 0;
  function swingDoor({ name, hinge, base, swing, w, h, style = 'panel' }) {
    const pivot = new THREE.Group();
    pivot.position.copy(hinge); pivot.rotation.y = base;
    const id = doorSeq++;
    const part = (x0, y0, x1, y1, t, mat, z = 0) => {
      const g = new RoundedBoxGeometry(x1 - x0, y1 - y0, t, 1, Math.min(0.008, t * 0.3));
      g.translate((x0 + x1) / 2, (y0 + y1) / 2, z);
      planarUV(g);
      const m = new THREE.Mesh(g, mat);
      m.castShadow = m.receiveShadow = true;
      m.userData = { interactive: 'door', doorId: id };
      pivot.add(m);
    };
    const skin = style === 'interior' ? M.trim : M.cedar;
    const glazed = style !== 'interior', top = glazed ? h * 0.72 : h - 0.14;
    part(0.01, 0.01, 0.14, h, 0.055, skin); part(w - 0.14, 0.01, w - 0.01, h, 0.055, skin);
    part(0.14, 0.01, w - 0.14, 0.24, 0.055, skin); part(0.14, h - 0.13, w - 0.14, h, 0.055, skin);
    part(0.14, 0.24, w - 0.14, top, 0.03, skin);
    part(w / 2 - 0.05, 0.24, w / 2 + 0.05, top, 0.05, skin);
    if (glazed) {
      part(0.1, top, w - 0.1, top + 0.1, 0.075, skin);
      part(0.14, top + 0.1, w - 0.14, h - 0.13, 0.008, M.glass);
      for (let i = 1; i < 3; i++) part(0.14 + (w - 0.28) * i / 3 - 0.012, top + 0.1, 0.14 + (w - 0.28) * i / 3 + 0.012, h - 0.13, 0.045, skin);
    } else part(0.14, h * 0.5, w - 0.14, h * 0.5 + 0.12, 0.052, skin);
    for (const z of [-0.055, 0.055]) {
      part(w - 0.11, 0.98, w - 0.06, 1.14, 0.015, M.dark, z * 0.6);
      part(w - 0.2, 1.03, w - 0.07, 1.06, 0.025, M.dark, z);
    }
    group.add(pivot);
    const box3 = new THREE.Box3(); colliders.push(box3);
    doors.push({ id, name, type: 'swing', pivot, base, swing, t: 0, target: 0, box3 });
  }
  const half = Math.PI / 2;
  swingDoor({ name: 'front', hinge: V(-2.525, G, 3), base: 0, swing: half, w: 1.05, h: 2.3, style: 'front' });
  swingDoor({ name: 'back', hinge: V(-1.5, G, -6), base: 0, swing: -half, w: 1, h: 2.3, style: 'front' });
  swingDoor({ name: 'garageEntry', hinge: V(1.4, G, 1.725), base: -half, swing: -half, w: 0.95, h: 2.2, style: 'interior' });
  swingDoor({ name: 'mudroom', hinge: V(1.4, G, -5.275), base: -half, swing: half, w: 0.95, h: 2.2, style: 'interior' });
  swingDoor({ name: 'masterBed', hinge: V(-2.2, U, -0.975), base: -half, swing: -half, w: 0.95, h: 2.2, style: 'interior' });
  swingDoor({ name: 'bathroom', hinge: V(1.4, U, -5.075), base: -half, swing: half, w: 0.95, h: 2.2, style: 'interior' });
  swingDoor({ name: 'bedroom2', hinge: V(1.4, U, 1.425), base: -half, swing: half, w: 0.95, h: 2.2, style: 'interior' });
  // door casings
  for (const [x, z, w, h] of [[-2, 3.12, 1.05, 2.3], [-1, -6.12, 1, 2.3]]) {
    box(x - w / 2 - 0.12, G, z - 0.03, x - w / 2, G + h, z + 0.03, M.trim, { r: 0.01 });
    box(x + w / 2, G, z - 0.03, x + w / 2 + 0.12, G + h, z + 0.03, M.trim, { r: 0.01 });
    box(x - w / 2 - 0.16, G + h, z - 0.04, x + w / 2 + 0.16, G + h + 0.16, z + 0.04, M.trim, { r: 0.01 });
  }

  /* ----- sectional carriage-style garage door (rides a curved track) ----- */
  (function garageDoor() {
    const id = doorSeq++, W = 4.58, sh = 0.625, z = 4.17, x = 4.2;
    const yv = 2.62, R = 0.4, sections = [];
    for (let i = 0; i < 4; i++) {
      const s = new THREE.Group();
      const part = (x0, y0, x1, y1, z0, z1, mat) => {
        const g = new RoundedBoxGeometry(x1 - x0, y1 - y0, z1 - z0, 1, 0.006);
        g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
        planarUV(g);
        const m = new THREE.Mesh(g, mat);
        m.castShadow = m.receiveShadow = true;
        m.userData = { interactive: 'door', doorId: id };
        s.add(m);
      };
      const a = -W / 2, b = W / 2, l = -sh / 2, h = sh / 2;
      if (i < 3) {
        part(a, l, b, h - 0.008, -0.025, 0.02, M.cedar);
        for (const [p, q] of [[a, a + 0.11], [-0.13, -0.02], [0.02, 0.13], [b - 0.11, b]]) part(p, l, q, h - 0.008, 0.02, 0.048, M.cedar);
        if (i === 0) part(a, l, b, l + 0.13, 0.02, 0.05, M.cedar);
        if (i === 0) for (const d of [-1, 1]) part(d * 0.2 - 0.02, l + 0.3, d * 0.2 + 0.02, h - 0.1, 0.048, 0.07, M.dark);
        if (i === 2) for (const d of [-1.9, 1.9]) part(d - 0.3, -0.025, d + 0.3, 0.025, 0.048, 0.062, M.dark);
      } else {
        part(a, l, b, l + 0.1, -0.025, 0.048, M.cedar); part(a, h - 0.1, b, h, -0.025, 0.048, M.cedar);
        for (let j = 0; j <= 8; j++) { const px = a + j * (W - 0.09) / 8; part(px, l + 0.1, px + 0.09, h - 0.1, -0.025, 0.048, M.cedar); }
        part(a + 0.05, l + 0.09, b - 0.05, h - 0.09, -0.005, 0.005, M.glass);
      }
      s.position.x = x; group.add(s);
      const box3 = new THREE.Box3(); colliders.push(box3);
      sections.push({ mesh: s, box3, s0: 0.05 + i * sh });
    }
    const arc = R * Math.PI / 2;
    const path = d => {                     // distance along track -> [y,z]
      if (d <= yv) return [d, z];
      if (d <= yv + arc) { const a = (d - yv) / R; return [yv + Math.sin(a) * R, z - (1 - Math.cos(a)) * R]; }
      return [yv + R, z - R - (d - yv - arc)];
    };
    const apply = t => sections.forEach(s => {
      const d = s.s0 + t * 2.75, [y0, z0] = path(d), [y1, z1] = path(d + sh);
      s.mesh.position.set(x, (y0 + y1) / 2, (z0 + z1) / 2);
      s.mesh.rotation.x = Math.atan2(z1 - z0, y1 - y0);
    });
    apply(0);
    doors.push({ id, name: 'garage', type: 'overhead', sections, apply, t: 0, target: 0 });
  })();
  // garage casing, header and tracks
  box(1.75, 0.05, 4.29, 1.9, 2.6, 4.36, M.trim, { r: 0.01 });
  box(6.5, 0.05, 4.29, 6.65, 2.6, 4.36, M.trim, { r: 0.01 });
  box(1.68, 2.6, 4.29, 6.72, 2.83, 4.37, M.trim, { r: 0.01 });
  for (const x of [1.87, 6.53]) {
    box(x - 0.02, 0.05, 4.05, x + 0.02, 2.65, 4.1, M.metal);
    box(x - 0.02, 3.08, 1.2, x + 0.02, 3.12, 3.75, M.metal);
    box(x - 0.01, 3.1, 1.3, x + 0.01, 3.35, 1.34, M.metal);
  }
  box(4, 3.15, 1.4, 4.4, 3.32, 1.9, M.dark, { r: 0.04 });

  /* ===== LANTERNS, UTILITIES ===== */
  function lantern(x, y, z) {
    box(x - 0.07, y - 0.1, z, x + 0.07, y + 0.18, z + 0.025, M.dark);
    box(x - 0.015, y + 0.1, z, x + 0.015, y + 0.13, z + 0.14, M.dark);
    box(x - 0.055, y - 0.12, z + 0.08, x + 0.055, y + 0.07, z + 0.19, M.bulbOut, { r: 0.015 });
    for (const dx of [-0.065, 0.055]) for (const dz of [0.07, 0.19]) box(x + dx, y - 0.13, z + dz, x + dx + 0.012, y + 0.08, z + dz + 0.012, M.dark);
    cyl(x, y + 0.12, z + 0.135, 0.02, 0.12, 0.09, M.dark, 4);
    box(x - 0.07, y - 0.15, z + 0.065, x + 0.07, y - 0.12, z + 0.205, M.dark);
  }
  lantern(-2.85, 2.25, 3.1); lantern(-1.15, 2.25, 3.1); lantern(1.63, 2.1, 4.3); lantern(6.88, 2.1, 4.3);
  solid(-8, 0.08, -2.9, -7.3, 0.85, -2.1, M.metal, 0.05);                   // AC condenser
  box(-8.05, 0, -2.95, -7.25, 0.08, -2.05, M.concrete);
  cyl(-7.65, 0.87, -2.5, 0.28, 0.28, 0.03, M.dark, 20);
  for (let y = 0.2; y < 0.75; y += 0.07) box(-8.012, y, -2.82, -8, y + 0.02, -2.18, M.dark);
  cyl(-7.2, 0.9, -1.9, 0.025, 0.025, 1.2, M.metal, 8);
  box(-7.24, 1.3, -1.3, -7.1, 1.75, -0.95, M.metal, { r: 0.03 });           // meter
  cyl(-7.26, 1.55, -1.12, 0.09, 0.09, 0.05, M.glass, 16, [0, half]);
  cyl(-7.16, 2.4, -1.12, 0.025, 0.025, 1.3, M.metal, 8);
  cyl(7.16, 0.75, 0, 0.02, 0.02, 0.14, M.metal, 8, [0, half]);              // hose bib
  box(-1.7, 0, -7, -0.3, G, -6.15, M.concrete, { r: 0.02 });                // back stoop
  floorRect(-1.7, -0.3, -7, -6.1, G); walk(-1.7, -0.3, -7.7, 0, -7, G);

  /* ===== INTERIOR FURNISHING ===== */
  function table(x0, z0, x1, z1, y, h, top = M.cedar) {
    solid(x0, y + h - 0.06, z0, x1, y + h, z1, top, 0.015);
    for (const x of [x0 + 0.05, x1 - 0.11]) for (const z of [z0 + 0.05, z1 - 0.11]) box(x, y, z, x + 0.06, y + h - 0.06, z + 0.06, top, { r: 0.01 });
  }
  function bed(x0, z0, x1, z1, y, blanket) {                 // head at low-x or high-x wall
    const headRight = x0 > 0, hx = headRight ? x1 : x0;
    solid(x0, y + 0.12, z0, x1, y + 0.36, z1, M.cedar, 0.03);
    for (const x of [x0 + 0.05, x1 - 0.13]) for (const z of [z0 + 0.05, z1 - 0.13]) box(x, y, z, x + 0.08, y + 0.12, z + 0.08, M.cedar);
    box(x0 + 0.04, y + 0.36, z0 + 0.04, x1 - 0.04, y + 0.58, z1 - 0.04, M.linen, { r: 0.09 });
    const fx0 = headRight ? x0 : x0 + 0.75;
    box(fx0, y + 0.45, z0, fx0 + (x1 - x0) - 0.75, y + 0.63, z1, blanket, { r: 0.07 });
    const px = headRight ? x1 - 0.55 : x0 + 0.12, d = (z1 - z0) / 2;
    for (let i = 0; i < 2; i++) box(px, y + 0.57, z0 + 0.1 + i * d, px + 0.42, y + 0.73, z0 + d - 0.1 + i * d, M.linen, { r: 0.08 });
    box(hx - 0.06, y, z0 - 0.05, hx + 0.06, y + 1.15, z1 + 0.05, M.cedar, { r: 0.03 });
  }
  function cabinet(x0, y0, z0, x1, y1, z1, faceZ) {          // fronts face ±z
    solid(x0, y0, z0, x1, y1, z1, M.trim, 0.012);
    const n = Math.max(1, Math.round((x1 - x0) / 0.55)), w = (x1 - x0) / n, f = faceZ > 0 ? z1 : z0 - 0.02;
    for (let i = 0; i < n; i++) {
      box(x0 + i * w + 0.03, y0 + 0.05, f, x0 + (i + 1) * w - 0.03, y1 - 0.05, f + 0.02, M.trim, { r: 0.008 });
      box(x0 + i * w + w / 2 - 0.07, y1 - 0.14, f + (faceZ > 0 ? 0.02 : -0.02), x0 + i * w + w / 2 + 0.07, y1 - 0.12, f + (faceZ > 0 ? 0.04 : 0), M.dark);
    }
  }
  function bookshelf(x0, y, z0, x1, z1) {                    // back against -x wall
    for (const z of [z0, z1 - 0.04]) box(x0, y, z, x1, y + 1.9, z + 0.04, M.cedar);
    for (let s = 0; s < 5; s++) {
      const sy = y + 0.05 + s * 0.45;
      box(x0, sy, z0, x1, sy + 0.03, z1, M.cedar);
      if (s < 4) for (let z = z0 + 0.07, i = 0; z < z1 - 0.12; i++) {
        const t = 0.035 + hash(i, s) * 0.04, h = 0.22 + hash(s, i) * 0.14;
        box(x0 + 0.05, sy + 0.03, z, x1 - 0.04, sy + 0.03 + h, z + t - 0.004, [M.red, M.blue, M.linen, M.dark, M.cardboard][(i + s * 2) % 5]);
        z += t;
      }
    }
    collide(x0, y, z0, x1, y + 1.9, z1);
  }
  function ceilingLight(x, y, z, intensity = 14) {
    cyl(x, y - 0.025, z, 0.22, 0.22, 0.05, M.dark, 24);
    cyl(x, y - 0.075, z, 0.19, 0.14, 0.06, M.bulbIn, 24);
    const l = new THREE.PointLight(0xffd8a8, intensity, 10, 1.8);
    l.position.set(x, y - 0.35, z); l.userData.base = intensity;
    group.add(l); lights.interior.push(l);
  }
  // Living room
  box(-5.7, G, -0.3, -2.9, G + 0.015, 2.2, M.rug);
  solid(-3.75, G + 0.08, -0.2, -2.85, G + 0.45, 2.1, M.fabric, 0.08);
  box(-3.1, G + 0.4, -0.2, -2.82, G + 0.95, 2.1, M.fabric, { r: 0.11 });
  for (const z of [-0.25, 1.95]) box(-3.75, G + 0.3, z, -2.85, G + 0.68, z + 0.22, M.fabric, { r: 0.09 });
  for (let i = 0; i < 3; i++) box(-3.72, G + 0.43, 0 + i * 0.65, -3.12, G + 0.58, 0.63 + i * 0.65, M.fabric, { r: 0.07 });
  table(-5, 0.35, -4.3, 1.55, G, 0.42);
  solid(-6.88, G, -0.1, -6.4, G + 0.5, 2, M.cedar, 0.02);
  box(-6.82, G + 0.65, 0.2, -6.76, G + 1.5, 1.7, M.dark, { r: 0.015 });
  box(-6.76, G + 0.69, 0.24, -6.75, G + 1.46, 1.66, M.screen);
  box(-6.75, G + 0.5, 0.75, -6.6, G + 0.68, 1.15, M.dark);
  bookshelf(-6.9, G, -1.7, -6.55, -0.5);
  // Kitchen + dining
  cabinet(-6.85, G, -5.9, -3.85, G + 0.86, -5.3, 1);
  cabinet(-3.05, G, -5.9, -2.5, G + 0.86, -5.3, 1);
  box(-6.9, G + 0.86, -5.9, -3.85, G + 0.91, -5.26, M.concrete, { r: 0.012 });
  box(-3.05, G + 0.86, -5.9, -2.48, G + 0.91, -5.26, M.concrete, { r: 0.012 });
  box(-5.1, G + 0.905, -5.8, -4.3, G + 0.915, -5.38, M.metal);
  cyl(-4.7, G + 1.05, -5.82, 0.02, 0.02, 0.28, M.metal, 10);
  box(-4.72, G + 1.17, -5.82, -4.68, G + 1.2, -5.6, M.metal);
  solid(-3.83, G, -5.9, -3.07, G + 0.9, -5.28, M.metal, 0.02);             // range
  box(-3.75, G + 0.2, -5.29, -3.15, G + 0.65, -5.27, M.dark);
  box(-3.75, G + 0.72, -5.26, -3.15, G + 0.74, -5.23, M.metal);
  for (const x of [-3.65, -3.25]) for (const z of [-5.75, -5.45]) cyl(x, G + 0.91, z, 0.11, 0.11, 0.015, M.dark, 20);
  box(-3.85, G + 1.75, -5.9, -3.05, G + 1.95, -5.4, M.metal, { r: 0.04 });
  cabinet(-6.85, G + 1.55, -5.9, -5.75, G + 2.35, -5.55, 1);
  cabinet(-3.02, G + 1.55, -5.9, -2.5, G + 2.35, -5.55, 1);
  solid(-6.88, G, -5.2, -6.15, G + 1.95, -4.45, M.metal, 0.04);            // fridge
  box(-6.14, G + 0.5, -4.55, -6.11, G + 1.7, -4.52, M.dark);
  cabinet(-5.3, G, -4.15, -3.5, G + 0.88, -3.6, -1);
  box(-5.38, G + 0.88, -4.22, -3.42, G + 0.94, -3.3, M.concrete, { r: 0.015 });
  table(-2, -3.6, -0.7, -1.9, G, 0.76);
  // Mudroom / laundry
  for (const x of [5.3, 6.1]) {
    solid(x, G, -5.88, x + 0.72, G + 0.92, -5.2, M.white, 0.04);
    cyl(x + 0.36, G + 0.42, -5.18, 0.23, 0.23, 0.04, M.metal, 28, [half, 0]);
    cyl(x + 0.36, G + 0.42, -5.16, 0.16, 0.16, 0.03, M.dark, 28, [half, 0]);
    box(x + 0.05, G + 0.76, -5.2, x + 0.67, G + 0.88, -5.18, M.dark);
  }
  solid(2.6, G + 0.38, -2.05, 4.8, G + 0.46, -1.58, M.cedar);
  for (const x of [2.65, 3.67, 4.69]) box(x, G, -2, x + 0.06, G + 0.38, -1.62, M.cedar);
  box(2.6, G + 1.65, -1.6, 4.8, G + 1.8, -1.57, M.cedar);
  for (let i = 0; i < 4; i++) {
    box(2.85 + i * 0.5, G + 1.69, -1.66, 2.89 + i * 0.5, G + 1.73, -1.6, M.dark);
    if (i % 2 === 0) box(2.7 + i * 0.5, G + 0.85, -1.72, 3.04 + i * 0.5, G + 1.7, -1.6, i ? M.blue : M.fabric, { r: 0.07 });
  }
  // Garage
  for (let i = 0; i < 2; i++) box(1.48, 0.05, 1.6, 2.15 - i * 0.32, 0.183 + i * 0.133, 2.8, M.concrete, { r: 0.008 });
  box(1.48, 0.316, 1.6, 1.62, G, 2.8, M.concrete);
  walk(1.45, 2.3, 1.6, G, 1.6, G);
  { const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([1.45,G,1.6, 1.45,G,2.8, 2.3,0.05,2.8, 1.45,G,1.6, 2.3,0.05,2.8, 2.3,0.05,1.6], 3));
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, walkMat); group.add(m); walkables.push(m); }
  table(6.15, -0.2, 6.85, 2.4, 0.05, 0.92, M.floor);
  box(6.87, 1.3, -0.1, 6.9, 2.3, 2.3, M.cardboard);
  for (let i = 0; i < 6; i++) {                                            // pegboard tools
    const z = 0.15 + i * 0.37;
    box(6.83, 1.55, z, 6.87, 2.05, z + 0.045, i % 2 ? M.cedar : M.metal, { r: 0.008 });
    box(6.82, 2.02, z - 0.06, 6.87, 2.11, z + 0.11, i % 3 ? M.metal : M.red, { r: 0.015 });
  }
  for (const y of [0.6, 1.3, 2]) {
    box(3.2, y, -1.43, 6.2, y + 0.04, -0.95, M.metal);
    for (let i = 0; i < 4; i++) box(3.35 + i * 0.72, y + 0.04, -1.4, 3.88 + i * 0.72, y + 0.3 + hash(i, y) * 0.25, -1, i % 3 ? M.cardboard : M.blue, { r: 0.02 });
  }
  for (const x of [3.2, 4.68, 6.17]) box(x, 0.05, -1.01, x + 0.04, 2.4, -0.97, M.metal);
  collide(3.2, 0.05, -1.43, 6.2, 2.4, -0.95);
  // Master bedroom
  bed(-6.82, -2.8, -4.65, -0.8, U, M.fabric);
  for (const z of [-3.45, -0.65]) {
    solid(-6.88, U, z, -6.35, U + 0.55, z + 0.5, M.cedar);
    cyl(-6.6, U + 0.68, z + 0.25, 0.025, 0.07, 0.26, M.dark);
    cyl(-6.6, U + 0.9, z + 0.25, 0.11, 0.16, 0.22, M.bulbIn);
  }
  cabinet(-5.9, U, 2.3, -4.2, U + 0.9, 2.87, -1);
  cabinet(-4.2, U, -5.88, -2.35, U + 2.1, -5.3, 1);
  box(-5.4, U, -2.5, -3.5, U + 0.012, -0.4, M.rug);
  // Hall
  bookshelf(-2.12, U, -4.2, -1.8, -2.8);
  // Bedroom 2 / office
  bed(4.75, -2.05, 6.8, -0.5, U, M.rug);
  table(3.4, 2.2, 5.1, 2.87, U, 0.75);
  box(3.9, U + 1.0, 2.68, 4.6, U + 1.42, 2.72, M.dark, { r: 0.01 });
  box(3.93, U + 1.03, 2.672, 4.57, U + 1.39, 2.68, M.screen);
  box(4.22, U + 0.75, 2.7, 4.28, U + 1.05, 2.75, M.dark);
  box(3.95, U + 0.75, 2.3, 4.45, U + 0.775, 2.48, M.dark);
  cabinet(2.2, U, -2.1, 3.6, U + 0.9, -1.55, 1);
  // Bathroom
  solid(5.2, U, -5.88, 6.88, U + 0.15, -4.2, M.white, 0.04);
  for (const [a, b, c, d] of [[5.2, -5.88, 5.34, -4.2], [6.74, -5.88, 6.88, -4.2], [5.34, -5.88, 6.74, -5.74], [5.34, -4.34, 6.74, -4.2]])
    solid(a, U + 0.15, b, c, U + 0.6, d, M.white, 0.05);
  cyl(6.05, U + 1.1, -5.82, 0.02, 0.02, 0.8, M.metal);
  cabinet(3.2, U, -2.82, 4.8, U + 0.82, -2.3, -1);
  box(3.16, U + 0.82, -2.86, 4.84, U + 0.87, -2.27, M.concrete, { r: 0.01 });
  cyl(4, U + 0.92, -2.58, 0.23, 0.17, 0.12, M.white, 24);
  box(3.4, U + 1.15, -2.29, 4.6, U + 2.05, -2.27, M.mirror);
  solid(2.6, U + 0.42, -5.88, 3.1, U + 0.95, -5.68, M.white, 0.05);
  cyl(2.85, U + 0.22, -5.45, 0.2, 0.14, 0.44, M.white, 24);
  cyl(2.85, U + 0.46, -5.43, 0.23, 0.23, 0.04, M.white, 24);
  collide(2.6, U, -5.7, 3.1, U + 0.5, -5.2);

  [[-3.6, 3.35, 0.9, 16], [-4, 3.35, -3.8, 16], [4.2, 3.35, -3.6, 12], [4.2, 3.35, 0.8, 14],
   [-4.6, 6.35, -1.5, 14], [-0.9, 6.35, -0.8, 10], [4.2, 6.35, 0.4, 12], [4.2, 6.35, -4.1, 9]]
    .forEach(a => ceilingLight(...a));
  for (const [x, y, z, i] of [[-2, 2.6, 4, 8], [4.2, 2.8, 5.1, 10]]) {
    const l = new THREE.PointLight(0xffb566, i, 9, 1.8);
    l.position.set(x, y, z); l.userData.base = i; group.add(l); lights.exterior.push(l);
  }

  /* ===== SITE ===== */
  const leaves = [];
  function foliage(x, y, z, rx, ry, count, size, hue) {
    for (let i = 0; i < count; i++) {
      const a = hash(i, x) * Math.PI * 2, c = hash(i, z) * 2 - 1, r = Math.cbrt(hash(i, y, 3));
      const s = Math.sqrt(1 - c * c) * r;
      leaves.push({ p: V(x + Math.cos(a) * s * rx, y + c * r * ry, z + Math.sin(a) * s * rx), s: size * (0.7 + hash(i, 4)), a, c, hue, l: 0.18 + hash(i, 8) * 0.16 });
    }
  }
  if (includeSite) {
    box(-11, -0.1, -10, 11, 0.01, 11, M.grass); floorRect(-11, 11, -10, 11, 0.01);
    box(1.7, 0, 4.3, 6.8, 0.035, 9.4, M.concrete); floorRect(1.7, 6.8, 4.2, 9.4, 0.045);
    for (const z of [6, 7.7]) box(1.7, 0.036, z, 6.8, 0.038, z + 0.02, M.dark);
    box(-2.65, 0, 6.6, -1.35, 0.035, 9.4, M.concrete);
    box(-11, 0, 9.4, 11, 0.045, 10.6, M.concrete); floorRect(-11, 11, 9.4, 10.6, 0.045);
    for (let x = -11; x < 11; x += 1.4) box(x, 0.046, 9.4, x + 0.02, 0.048, 10.6, M.dark);
    box(-7.3, 0, 5.65, -3.5, 0.05, 6.5, M.mulch); box(-0.5, 0, 5.65, 1.5, 0.05, 6.5, M.mulch);
    for (const [x, r] of [[-6.8, 0.42], [-5.9, 0.34], [-5, 0.45], [-4.1, 0.32], [-0.1, 0.34], [0.8, 0.42]]) foliage(x, r * 0.8, 6.05, r, r * 0.8, 320, 0.07, 0.27);
    for (const [x, z, h] of [[-9.6, 1, 6.5], [-9.2, -7.5, 5.5], [9.6, -7, 6], [3, -9, 5]]) {
      cyl(x, h * 0.3, z, 0.1, 0.2, h * 0.6, M.fence, 10);
      foliage(x, h * 0.72, z, h * 0.23, h * 0.33, 1400, 0.17, 0.25);
      collide(x - 0.2, 0, z - 0.2, x + 0.2, 3, z + 0.2);
    }
    const fence = (axis, c, a0, a1) => {
      for (let a = a0; a < a1; a += 0.17) {
        if (axis === 'z') box(c - 0.012, 0.08, a, c + 0.012, 1.55, a + 0.14, M.fence);
        else box(a, 0.08, c - 0.012, a + 0.14, 1.55, c + 0.012, M.fence);
      }
      for (const y of [0.35, 1.3]) axis === 'z' ? box(c - 0.06, y, a0, c - 0.012, y + 0.09, a1, M.fence) : box(a0, y, c - 0.06, a1, y + 0.09, c - 0.012, M.fence);
      for (let a = a0; a <= a1; a += 2) axis === 'z' ? box(c - 0.1, 0, a, c - 0.01, 1.68, a + 0.1, M.fence) : box(a, 0, c - 0.1, a + 0.1, 1.68, c - 0.01, M.fence);
      axis === 'z' ? collide(c - 0.1, 0, a0, c + 0.05, 1.65, a1) : collide(a0, 0, c - 0.1, a1, 1.65, c + 0.05);
    };
    fence('z', 9, -8, 7); fence('x', -8, 7.2, 9);
  }

  /* ===== PICKABLE PROPS (one mesh each, origin at base) ===== */
  const B = (w, h, d, x, y, z, mat, r = 0.015) => ({ g: new RoundedBoxGeometry(w, h, d, 1, Math.min(r, Math.min(w, h, d) * 0.4)).translate(x, y, z), mat });
  const C = (rt, rb, h, x, y, z, mat, seg = 18) => ({ g: new THREE.CylinderGeometry(rt, rb, h, seg).translate(x, y, z), mat });
  function prop(name, parts, x, y, z, ry = 0, mass = 2) {
    const geo = mergeGeometries(parts.map(p => (p.g.index ? p.g.toNonIndexed() : p.g)), true);
    const m = new THREE.Mesh(geo, parts.map(p => p.mat));
    m.name = name; m.position.set(x, y, z); m.rotation.y = ry;
    m.castShadow = m.receiveShadow = true;
    m.userData = { pickable: true, mass };
    group.add(m); pickables.push(m);
  }
  const chair = () => [B(0.45, 0.06, 0.45, 0, 0.46, 0, M.cedar), B(0.45, 0.5, 0.05, 0, 0.75, -0.2, M.cedar),
    ...[[-0.18, -0.18], [0.18, -0.18], [-0.18, 0.18], [0.18, 0.18]].map(([a, b]) => B(0.05, 0.44, 0.05, a, 0.22, b, M.cedar))];
  const stool = () => [C(0.18, 0.18, 0.06, 0, 0.66, 0, M.cedar), C(0.03, 0.03, 0.62, 0, 0.33, 0, M.dark), C(0.2, 0.22, 0.04, 0, 0.02, 0, M.dark)];
  const crate = () => [B(0.46, 0.4, 0.46, 0, 0.2, 0, M.fence), ...[0.04, 0.36].map(y => B(0.49, 0.06, 0.49, 0, y, 0, M.cedar))];
  const cone = () => [B(0.36, 0.04, 0.36, 0, 0.02, 0, M.dark), C(0.03, 0.14, 0.55, 0, 0.31, 0, M.orange), C(0.066, 0.089, 0.1, 0, 0.36, 0, M.white)];
  const extinguisher = () => [C(0.09, 0.09, 0.42, 0, 0.21, 0, M.red), C(0.035, 0.07, 0.07, 0, 0.455, 0, M.metal), B(0.14, 0.03, 0.04, 0.03, 0.51, 0, M.dark), C(0.015, 0.015, 0.25, 0.1, 0.34, 0, M.dark)];
  const bin = mat => [B(0.55, 0.9, 0.6, 0, 0.5, 0, mat, 0.07), B(0.6, 0.08, 0.66, 0, 0.99, 0, mat, 0.03), ...[-0.29, 0.29].map(x => ({ g: new THREE.CylinderGeometry(0.1, 0.1, 0.06, 16).rotateZ(Math.PI / 2).translate(x, 0.1, -0.24), mat: M.dark }))];
  const pot = () => [C(0.18, 0.12, 0.3, 0, 0.15, 0, M.terracotta), C(0.19, 0.19, 0.04, 0, 0.3, 0, M.terracotta), { g: new THREE.IcosahedronGeometry(0.22, 1).translate(0, 0.46, 0), mat: M.grass }];
  const toolbox = () => [B(0.46, 0.2, 0.22, 0, 0.1, 0, M.red), B(0.24, 0.03, 0.03, 0, 0.27, 0, M.dark), B(0.03, 0.08, 0.03, -0.11, 0.23, 0, M.dark), B(0.03, 0.08, 0.03, 0.11, 0.23, 0, M.dark)];
  const mug = () => [C(0.045, 0.04, 0.1, 0, 0.05, 0, M.white), B(0.04, 0.05, 0.015, 0.055, 0.05, 0, M.white)];
  const cushion = m => () => [B(0.4, 0.14, 0.4, 0, 0.07, 0, m, 0.07)];

  prop('chair1', chair(), -2.25, G, -3.1, half);  prop('chair2', chair(), -2.25, G, -2.4, half);
  prop('chair3', chair(), -0.45, G, -3.1, -half); prop('chair4', chair(), -0.45, G, -2.4, -half);
  prop('officeChair', chair(), 4.2, U, 1.8, 0);
  prop('stool1', stool(), -4.9, G, -3.05); prop('stool2', stool(), -4, G, -3.05);
  prop('mug1', mug(), -4.6, G + 0.42, 0.8, 0.5, 0.3); prop('mug2', mug(), -1.3, G + 0.76, -2.7, 2, 0.3);
  prop('pillow', cushion(M.rug)(), -3.35, G + 0.58, 0.2, 0.2, 0.5);
  prop('extKitchen', extinguisher(), -2.3, G, -5.75, 0, 5);
  prop('extGarage', extinguisher(), 6.65, 0.05, 2.85, 0, 5);
  prop('toolbox', toolbox(), 6.45, 0.97, 1.6, half, 6);
  prop('crate1', crate(), 2.3, 0.05, -0.6, 0.2, 8); prop('crate2', crate(), 2.3, 0.46, -0.6, -0.15, 8);
  prop('cone1', cone(), 2.3, 0.05, 0.3); prop('cone2', cone(), 2.7, 0.05, 0.2);
  prop('paintCan', [C(0.12, 0.12, 0.24, 0, 0.12, 0, M.metal), C(0.123, 0.123, 0.12, 0, 0.12, 0, M.blue)], 6.4, 0.05, 2.1, 0, 4);
  prop('basket', [C(0.25, 0.2, 0.35, 0, 0.175, 0, M.cardboard), B(0.35, 0.1, 0.35, 0, 0.37, 0, M.linen, 0.05)], 4.8, G, -5.4);
  prop('binTrash', bin(M.dark), 7.65, 0.01, 1.5, half, 12); prop('binRecycle', bin(M.blue), 7.65, 0.01, 2.4, half, 12);
  prop('porchChair1', chair(), -5.7, G, 4.1, 0.35); prop('porchChair2', chair(), -4.5, G, 4.1, -0.35);
  prop('planter1', pot(), -3.0, G, 3.45); prop('planter2', pot(), -0.95, G, 3.45);

  /* ===== BAKE STATIC GEOMETRY ===== */
  for (const [mat, list] of bins) {
    const mesh = new THREE.Mesh(mergeGeometries(list, false), mat);
    mesh.castShadow = mat !== M.glass; mesh.receiveShadow = true;
    group.add(mesh);
    list.forEach(g => g.dispose());
  }
  if (leaves.length) {
    const inst = new THREE.InstancedMesh(new THREE.CircleGeometry(1, 6), new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.9 }), leaves.length);
    const d = new THREE.Object3D(), col = new THREE.Color();
    leaves.forEach((l, i) => {
      d.position.copy(l.p); d.rotation.set(l.c * 1.4, l.a, l.a * 2); d.scale.set(l.s * 0.65, l.s, 1); d.updateMatrix();
      inst.setMatrixAt(i, d.matrix); inst.setColorAt(i, col.setHSL(l.hue, 0.45, l.l));
    });
    inst.castShadow = inst.receiveShadow = true;
    group.add(inst);
  }

  group.position.copy(position); group.rotation.y = rotationY;
  scene.add(group);

  /* ===== RUNTIME API ===== */
  const staticWorld = localColliders.map(() => new THREE.Box3());
  colliders.push(...staticWorld);

  function updateDoorCollider(d) {
    if (d.type === 'overhead') d.sections.forEach(s => s.box3.setFromObject(s.mesh));
    else if (d.t === d.target) d.box3.setFromObject(d.pivot);
    else d.box3.makeEmpty();
  }
  /** Call after moving/rotating the group. Use 90° rotation steps for tight AABBs. */
  function refreshColliders() {
    group.updateMatrixWorld(true);
    localColliders.forEach((b, i) => staticWorld[i].copy(b).applyMatrix4(group.matrixWorld));
    doors.forEach(updateDoorCollider);
  }
  function update(dt) {
    for (const d of doors) {
      if (d.t === d.target) continue;
      const step = dt * (d.type === 'overhead' ? 0.4 : 1.4);
      d.t = d.target > d.t ? Math.min(d.target, d.t + step) : Math.max(d.target, d.t - step);
      const e = d.t * d.t * (3 - 2 * d.t);
      if (d.type === 'overhead') d.apply(e); else d.pivot.rotation.y = d.base + d.swing * e;
      group.updateMatrixWorld(true);
      updateDoorCollider(d);
    }
  }
  const toggleDoor = id => { const d = doors[id]; if (d) d.target = d.target ? 0 : 1; };
  /** Look-at interaction: walls occlude doors */
  function interact(raycaster, maxDist = 3) {
    const hit = raycaster.intersectObject(group, true).find(h => h.object.material !== walkMat && h.object.material !== M.glass);
    if (!hit || hit.distance > maxDist || hit.object.userData.interactive !== 'door') return false;
    toggleDoor(hit.object.userData.doorId);
    return true;
  }
  function setTimeOfDay(hour) {
    const elev = Math.sin((hour - 6) / 12 * Math.PI);
    const night = THREE.MathUtils.clamp(1 - (elev + 0.05) / 0.4, 0, 1);
    lights.interior.forEach(l => { l.intensity = l.userData.base * (0.25 + 0.75 * night); });
    lights.exterior.forEach(l => { l.intensity = l.userData.base * night; });
    M.bulbIn.emissiveIntensity = 0.4 + 1.8 * night;
    M.bulbOut.emissiveIntensity = 0.05 + 2.5 * night;
    M.screen.emissiveIntensity = 0.5 + 0.6 * night;
  }

  refreshColliders();
  setTimeOfDay(14);
  return { group, colliders, walkables, doors, pickables, lights, update, interact, toggleDoor, setTimeOfDay, refreshColliders };
}