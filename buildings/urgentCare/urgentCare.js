// urgentCare.js  (Three.js r160+)
// Front of building faces +Z. Origin = centre of footprint at ground level. Units = metres.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const FLOOR = 0.15, CEIL = 3.45, BASE = 1.05;

/* ───────────────────────── PROCEDURAL PBR TEXTURES ───────────────────────── */
let seed = 1337;
const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;

const NS = 512;
const NOISE = (() => {                       // tileable fractal noise field
  const out = new Float32Array(NS * NS);
  let amp = 0.5;
  for (let cells = 8; cells <= 256; cells *= 2, amp *= 0.6) {
    const g = Array.from({ length: cells * cells }, rnd);
    for (let y = 0; y < NS; y++) for (let x = 0; x < NS; x++) {
      const fx = x / NS * cells, fy = y / NS * cells, ix = fx | 0, iy = fy | 0;
      const tx = fx - ix, ty = fy - iy, sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
      const a = g[iy * cells + ix], b = g[iy * cells + (ix + 1) % cells];
      const c = g[((iy + 1) % cells) * cells + ix], d = g[((iy + 1) % cells) * cells + (ix + 1) % cells];
      out[y * NS + x] += amp * ((a + (b - a) * sx) * (1 - sy) + (c + (d - c) * sx) * sy - 0.5);
    }
  }
  return out;
})();
const noise = (u, v, s = 1) =>
  NOISE[(((v * s * NS) | 0) & (NS - 1)) * NS + (((u * s * NS) | 0) & (NS - 1))];

const hex = h => [(h >> 16) & 255, (h >> 8) & 255, h & 255];

function canvas(w, h) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  return [c, c.getContext('2d')];
}
function texture(c, tile, srgb) {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(1 / tile, 1 / tile);
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// fn(u, v) → [r, g, b, height, roughness, metalness]
function pbr(size, tile, fn, { bump = 2, extra = {} } = {}) {
  const [cc, cx] = canvas(size, size), [nc, nx] = canvas(size, size), [rc, rx] = canvas(size, size);
  const ci = cx.createImageData(size, size), ni = nx.createImageData(size, size), ri = rx.createImageData(size, size);
  const H = new Float32Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = y * size + x, k = i * 4;
    const [r, g, b, h, ro, me = 0] = fn(x / size, y / size);
    ci.data[k] = r; ci.data[k + 1] = g; ci.data[k + 2] = b; ci.data[k + 3] = 255;
    ri.data[k] = 255; ri.data[k + 1] = ro * 255; ri.data[k + 2] = me * 255; ri.data[k + 3] = 255;
    H[i] = h;
  }
  const at = (x, y) => H[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const k = (y * size + x) * 4;
    const dx = (at(x - 1, y) - at(x + 1, y)) * bump, dy = (at(x, y + 1) - at(x, y - 1)) * bump;
    const l = Math.hypot(dx, dy, 1);
    ni.data[k] = (dx / l * 0.5 + 0.5) * 255; ni.data[k + 1] = (dy / l * 0.5 + 0.5) * 255;
    ni.data[k + 2] = (1 / l * 0.5 + 0.5) * 255; ni.data[k + 3] = 255;
  }
  cx.putImageData(ci, 0, 0); nx.putImageData(ni, 0, 0); rx.putImageData(ri, 0, 0);
  const orm = texture(rc, tile);
  const m = new THREE.MeshStandardMaterial({
    map: texture(cc, tile, true), normalMap: texture(nc, tile),
    roughnessMap: orm, metalnessMap: orm, roughness: 1, metalness: 1, ...extra,
  });
  m.userData.worldUV = true;
  return m;
}

const shade = (c, k, h, r, m = 0) => [c[0] * k, c[1] * k, c[2] * k, h, r, m];

function stucco(color) {
  const c = hex(color);
  return pbr(1024, 3, (u, v) => {
    const fine = noise(u, v, 4), broad = noise(u, v, 1);
    const streak = Math.max(0, noise(u * 8, v * 0.5)) * 0.08;
    return shade(c, 1 + fine * 0.14 + broad * 0.09 - streak, fine * 2.2, 0.9);
  });
}
function stone(color) {
  const c = hex(color), rows = 8;
  const layout = Array.from({ length: rows }, () => {
    const cuts = [0]; while (cuts.at(-1) < 1) cuts.push(cuts.at(-1) + 0.14 + rnd() * 0.18);
    cuts[cuts.length - 1] = 1;
    return { cuts, off: rnd(), tone: cuts.map(() => 0.8 + rnd() * 0.36) };
  });
  return pbr(1024, 2, (u, v) => {
    const r = Math.min(rows - 1, (v * rows) | 0), L = layout[r], x = (u + L.off) % 1;
    let i = 0; while (x > L.cuts[i + 1]) i++;
    const edge = Math.min(x - L.cuts[i], L.cuts[i + 1] - x, (v * rows - r) / rows, (r + 1 - v * rows) / rows);
    const n = noise(u, v, 3);
    if (edge < 0.005) return [118 + n * 30, 112 + n * 30, 102 + n * 30, 0, 0.97];
    return shade(c, L.tone[i] + n * 0.35, 3 + n * 4 + Math.min(edge * 60, 1), 0.85);
  });
}
function grid(color, { tile, nx, ny, joint = 0.004, rough = 0.6, metal = 0, speck = 0.05, jointK = 0.7, vary = 0.04, size = 512 }) {
  const c = hex(color);
  const tones = Array.from({ length: nx * ny }, () => 1 + (rnd() - 0.5) * vary * 2);
  return pbr(size, tile, (u, v) => {
    const a = (u * nx) % 1, b = (v * ny) % 1;
    const e = Math.min(a / nx, (1 - a) / nx, b / ny, (1 - b) / ny);
    const n = noise(u, v, 5);
    const k = tones[((v * ny) | 0) * nx + ((u * nx) | 0)] + n * speck;
    return e < joint ? shade(c, jointK, 0, 0.95) : shade(c, k, 2 + n, rough + n * 0.2, metal);
  });
}
function grain(color, { tile = 1, rough = 0.7, metal = 0, amp = 0.15, sx = 1, sy = 1, bump = 1 } = {}) {
  const c = hex(color);
  return pbr(512, tile, (u, v) => {
    const n = noise(u * sx, v * sy, 3) + noise(u * sx, v * sy, 1) * 0.6;
    return shade(c, 1 + n * amp, n * 2, Math.min(1, Math.max(0.05, rough + n * 0.2)), metal);
  }, { bump });
}
const flat = (color, roughness = 0.6, metalness = 0, extra = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });
const glow = (color, intensity = 1) =>
  new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: intensity, roughness: 0.4 });

function decal(w, h, draw, extra = {}) {
  const [c, g] = canvas(w, h); draw(g, w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return new THREE.MeshStandardMaterial({ map: t, transparent: true, alphaTest: 0.05, roughness: 0.6,
    polygonOffset: true, polygonOffsetFactor: -2, ...extra });
}
const textDecal = (text, color, w = 1024, h = 128, bg = null, extra) => decal(w, h, g => {
  if (bg) { g.fillStyle = bg; g.fillRect(0, 0, w, h); }
  g.fillStyle = color; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = `bold ${h * 0.7}px Arial, Helvetica, sans-serif`;
  g.fillText(text, w / 2, h / 2 + h * 0.03, w * 0.96);
}, extra);

function makeMaterials(over) {
  const M = {
    stucco: stucco(0xd3c7ae), cream: stucco(0xe6e0d2), stone: stone(0xa39b8c),
    panel: grid(0xaaa89f, { tile: 2.4, nx: 2, ny: 3, rough: 0.45, metal: 0.25 }),
    trim: grain(0x4c4a45, { rough: 0.45, metal: 0.6, amp: 0.08 }),
    canopy: grain(0xcbc6ba, { rough: 0.5, metal: 0.2, amp: 0.05 }),
    alum: grain(0xaeb4b8, { rough: 0.32, metal: 0.9, amp: 0.08, sy: 12 }),
    steel: grain(0x8d9296, { rough: 0.4, metal: 0.85, amp: 0.12 }),
    drywall: grain(0xe9e7e0, { tile: 2, rough: 0.88, amp: 0.04 }),
    accent: grain(0x8fb3b8, { tile: 2, rough: 0.85, amp: 0.04 }),
    vinyl: grid(0xc9c6bb, { tile: 2.4, nx: 4, ny: 4, rough: 0.28, speck: 0.14, jointK: 0.85 }),
    wood: grid(0xa57a4f, { tile: 2, nx: 1, ny: 10, joint: 0.002, rough: 0.45, speck: 0.3, vary: 0.14 }),
    ceiling: grid(0xeeece6, { tile: 1.2, nx: 2, ny: 2, rough: 0.95, speck: 0.14, jointK: 0.75 }),
    asphalt: grain(0x55575a, { tile: 4, rough: 0.93, amp: 0.45, bump: 2 }),
    concrete: grid(0xbab7ae, { tile: 3, nx: 2, ny: 2, rough: 0.85, speck: 0.2, size: 1024 }),
    roof: grain(0x8b8a85, { tile: 4, rough: 0.95, amp: 0.25 }),
    grass: grain(0x647c3c, { tile: 3, rough: 1, amp: 0.55, bump: 3 }),
    mulch: grain(0x5a3b28, { tile: 1, rough: 1, amp: 0.8, bump: 4 }),
    bark: grain(0x66503b, { tile: 1, rough: 1, amp: 0.6, sx: 5, bump: 4 }),
    fabric: grain(0x2f5f7a, { rough: 0.95, amp: 0.25 }),
    vinylPad: grain(0x356e78, { rough: 0.5, amp: 0.06 }),
    white: flat(0xf2f3f0, 0.3, 0.05), black: flat(0x17191b, 0.55, 0.1), plastic: flat(0xc9ccca, 0.45),
    red: flat(0xb51f27, 0.4, 0.05), blue: flat(0x1f5fae, 0.55), yellow: flat(0xe2b21c, 0.5, 0.1),
    green: flat(0x2e7d4f, 0.5), orange: flat(0xe8661a, 0.6), rubber: flat(0x101112, 0.95),
    paint: flat(0xe8e8e2, 0.8), chrome: flat(0xdfe4e8, 0.15, 1), paper: flat(0xf4f1e8, 0.9),
    glass: new THREE.MeshPhysicalMaterial({ color: 0x9fc3cf, transparent: true, opacity: 0.26,
      roughness: 0.04, metalness: 0.1, depthWrite: false, side: THREE.DoubleSide, envMapIntensity: 1.6 }),
    darkGlass: flat(0x16262f, 0.05, 0.7),
    water: new THREE.MeshPhysicalMaterial({ color: 0x8cc8ee, transparent: true, opacity: 0.5, roughness: 0.05 }),
    lampIn: glow(0xfff4e0, 1.6), lampOut: glow(0xffd9a0, 0.1),
    beaconR: glow(0xff1a1a, 0.4), beaconW: glow(0xdde8ff, 0.4), exit: glow(0x22c464, 0.9),
  };
  return Object.assign(M, over);
}

/* ───────────────────────────── MAIN FACTORY ───────────────────────────── */
export function createBuilding(scene, materials = {}, { position, rotationY = 0 } = {}) {
  seed = 4242;
  const M = makeMaterials(materials);
  const root = new THREE.Group(); root.name = 'UrgentCareClinic';
  const S = new THREE.Group();                // static geometry (merged at the end)
  const localBoxes = [], colliders = [], walkables = [], doors = [], pickables = [];
  const lights = { interior: new THREE.Group(), exterior: new THREE.Group() };
  const beacons = [];

  /* ── primitives ── */
  function add(parent, geo, mat, x, y, z, rx = 0, ry = 0, rz = 0) {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z); m.rotation.set(rx, ry, rz);
    m.castShadow = !mat.transparent; m.receiveShadow = true;
    parent.add(m); return m;
  }
  const box = (p, mat, w, h, d, x, y, z, ry = 0) =>
    add(p, new THREE.BoxGeometry(w, h, d), mat, x, y, z, 0, ry);
  const rbox = (p, mat, w, h, d, x, y, z, r = 0.03, ry = 0) =>
    add(p, new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2.1, h / 2.1, d / 2.1)), mat, x, y, z, 0, ry);
  const cyl = (p, mat, r1, r2, h, x, y, z, rx = 0, rz = 0, seg = 16) =>
    add(p, new THREE.CylinderGeometry(r1, r2, h, seg), mat, x, y, z, rx, 0, rz);
  const sphere = (p, mat, r, x, y, z) => add(p, new THREE.SphereGeometry(r, 16, 10), mat, x, y, z);
  const plane = (p, mat, w, h, x, y, z, ry = 0, rx = 0) => {
    const m = add(p, new THREE.PlaneGeometry(w, h), mat, x, y, z, rx, ry); m.castShadow = false; return m;
  };
  const tube = (p, mat, pts, r = 0.04) => add(p, new THREE.TubeGeometry(
    new THREE.CatmullRomCurve3(pts.map(a => new THREE.Vector3(...a)), false, 'catmullrom', 0.05),
    40, r, 8), mat, 0, 0, 0);
  const group = (x, y, z, ry = 0, parent = S) => {
    const g = new THREE.Group(); g.position.set(x, y, z); g.rotation.y = ry; parent.add(g); return g;
  };

  /* ── collision ── */
  function collide(x0, y0, z0, x1, y1, z1) {
    const b = new THREE.Box3(new THREE.Vector3(x0, y0, z0), new THREE.Vector3(x1, y1, z1));
    localBoxes.push(b); colliders.push(b.clone()); return localBoxes.length - 1;
  }
  const solid = (x, z, w, d, h = 1, y = FLOOR) => collide(x - w / 2, y, z - d / 2, x + w / 2, y + h, z + d / 2);
  function walk(mat, x0, x1, z0, z1, top, th = 0.15) {
    const m = box(root, mat, x1 - x0, th, z1 - z0, (x0 + x1) / 2, top - th / 2, (z0 + z1) / 2);
    worldUV(m.geometry, m.position); m.castShadow = false; walkables.push(m); return m;
  }
  function worldUV(geo, offset = { x: 0, y: 0, z: 0 }) {
    const p = geo.attributes.position, n = geo.attributes.normal, uv = geo.attributes.uv;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i) + offset.x, y = p.getY(i) + offset.y, z = p.getZ(i) + offset.z;
      const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
      if (ay >= ax && ay >= az) uv.setXY(i, x, z);
      else if (ax >= az) uv.setXY(i, z, y);
      else uv.setXY(i, x, y);
    }
  }

  /* ── wall system: every solid segment is real geometry + its own AABB ── */
  const put = (axis, mat, u, v, off, len, h, th) => axis === 'x'
    ? box(S, mat, len, h, th, u, v, off) : box(S, mat, th, h, len, off, v, u);

  function wall(axis, at, a, b, y0, y1, o = {}) {
    const { ext = 0, outer = M.stucco, openings = [], base = false, coping = false, inner = M.drywall } = o;
    const t = ext ? 0.3 : 0.12;
    const seg = (u0, u1, v0, v1) => {
      const len = u1 - u0, h = v1 - v0;
      if (len < 0.01 || h < 0.01) return;
      const u = (u0 + u1) / 2, v = (v0 + v1) / 2;
      if (ext) {
        put(axis, outer, u, v, at + ext * t / 4, len, h, t / 2);
        put(axis, inner, u, v, at - ext * t / 4, len, h, t / 2);
      } else put(axis, inner, u, v, at, len, h, t);
      if (v1 > 0.3 && v0 < 3) axis === 'x'
        ? collide(u0, v0, at - t / 2, u1, v1, at + t / 2)
        : collide(at - t / 2, v0, u0, at + t / 2, v1, u1);
      if (base && v0 < BASE) {
        const top = Math.min(v1, BASE);
        put(axis, M.stone, u, (v0 + top) / 2, at + ext * (t / 2 + 0.04), len, top - v0, 0.08);
        put(axis, M.canopy, u, top + 0.035, at + ext * (t / 2 + 0.06), len, 0.07, 0.14);
      }
      if (v0 <= FLOOR + 0.01)                 // interior baseboards
        for (const s of ext ? [-ext] : [-1, 1])
          put(axis, M.trim, u, FLOOR + 0.06, at + s * (t / 2 + 0.008), len, 0.12, 0.016);
    };
    let cur = a;
    for (const op of [...openings].sort((p, q) => p.c - q.c)) {
      const s = op.c - op.w / 2, e = op.c + op.w / 2;
      seg(cur, s, y0, y1); seg(s, e, y0, Math.max(y0, op.b)); seg(s, e, op.t, y1); cur = e;
      if (op.kind === 'win') windowUnit(axis, at, op, t, ext);
      else if (op.kind !== 'open') frame(axis, at, op, t);
    }
    seg(cur, b, y0, y1);
    if (coping) {
      const u = (a + b) / 2, len = b - a;
      put(axis, M.canopy, u, y1 - 0.38, at + ext * (t / 2 + 0.03), len, 0.09, 0.08);
      put(axis, M.trim, u, y1 + 0.07, at, len + 0.06, 0.16, t + 0.14);
      put(axis, M.alum, u, y1 + 0.165, at, len + 0.08, 0.03, t + 0.17);
    }
  }
  function frame(axis, at, op, t) {
    for (const s of [-1, 1])
      put(axis, M.alum, op.c + s * (op.w / 2 + 0.025), (op.b + op.t) / 2, at, 0.07, op.t - op.b, t + 0.04);
    put(axis, M.alum, op.c, op.t + 0.035, at, op.w + 0.12, 0.07, t + 0.04);
    put(axis, M.steel, op.c, FLOOR + 0.004, at, op.w, 0.008, t);
  }
  function windowUnit(axis, at, op, t, ext) {
    const { c, w, b, t: top, mull = 1 } = op, h = top - b, mid = (b + top) / 2;
    for (const v of [b + 0.035, top - 0.035]) put(axis, M.trim, c, v, at, w, 0.07, t + 0.05);
    for (const s of [-1, 1]) put(axis, M.trim, c + s * (w / 2 - 0.035), mid, at, 0.07, h, t + 0.05);
    for (let i = 1; i <= mull; i++) put(axis, M.alum, c - w / 2 + i * w / (mull + 1), mid, at, 0.05, h, 0.12);
    put(axis, M.alum, c, b + h * 0.72, at, w - 0.1, 0.05, 0.11);
    put(axis, M.glass, c, mid, at, w - 0.1, h - 0.1, 0.02);
    put(axis, M.canopy, c, b - 0.04, at + ext * (t / 2 + 0.07), w + 0.2, 0.08, 0.2);   // sill
    put(axis, M.trim, c, top + 0.09, at + ext * (t / 2 + 0.05), w + 0.16, 0.08, 0.14); // drip cap
    put(axis, M.white, c, b - 0.02, at - ext * (t / 2 + 0.04), w + 0.1, 0.05, 0.1);    // stool
    axis === 'x' ? collide(c - w / 2, b, at - 0.08, c + w / 2, top, at + 0.08)
                 : collide(at - 0.08, b, c - w / 2, at + 0.08, top, c + w / 2);
  }

  /* ── doors ── */
  function registerDoor(g, parts, closedBoxes, openBox, apply) {
    g.userData.interactive = 'door';
    const d = { group: g, open: false, t: 0, apply, ids: closedBoxes.map(b => collide(...b)), closedBoxes, openBox };
    d.toggle = () => {
      d.open = !d.open;
      d.ids.forEach(i => { localBoxes[i].makeEmpty(); colliders[i].makeEmpty(); });
    };
    g.userData.door = d; doors.push(d); root.add(g);
  }
  function swingDoor(hx, hz, dx, dz, ox, oz, w, { glazed = false, mat = M.wood, label } = {}) {
    const g = new THREE.Group(); g.position.set(hx, FLOOR, hz);
    const a0 = Math.atan2(-dz, dx);
    let delta = Math.atan2(-oz, ox) - a0;
    delta = Math.atan2(Math.sin(delta), Math.cos(delta));
    g.rotation.y = a0;
    const h = 2.33, cw = w - 0.03;
    if (glazed) {
      for (const x of [0.07, cw - 0.07]) box(g, M.trim, 0.14, h, 0.06, x, h / 2, 0);
      for (const y of [0.12, 1.0, h - 0.07]) box(g, M.trim, cw - 0.28, y < 0.5 ? 0.24 : 0.12, 0.06, cw / 2, y, 0);
      box(g, M.glass, cw - 0.28, h - 0.2, 0.015, cw / 2, h / 2, 0);
    } else {
      rbox(g, mat, cw, h, 0.055, cw / 2, h / 2, 0, 0.008);
      box(g, M.darkGlass, 0.16, 0.55, 0.064, cw * 0.72, 1.6, 0);
      box(g, M.steel, cw - 0.08, 0.22, 0.062, cw / 2, 0.13, 0);
    }
    for (const s of [-1, 1]) {
      cyl(g, M.chrome, 0.018, 0.018, 0.14, cw - 0.17, 1.02, s * 0.075, 0, Math.PI / 2);
      cyl(g, M.chrome, 0.022, 0.022, 0.07, cw - 0.11, 1.02, s * 0.05, Math.PI / 2);
      if (label) plane(g, textDecal(label, '#ffffff', 512, 128, '#24506b'), 0.48, 0.12, cw * 0.42, 1.65, s * 0.034, s > 0 ? 0 : Math.PI);
    }
    for (const y of [0.25, 1.2, 2.1]) cyl(g, M.steel, 0.018, 0.018, 0.12, 0, y, 0);
    const bx = (ex, ez) => [Math.min(hx, hx + ex * w) - 0.04, FLOOR, Math.min(hz, hz + ez * w) - 0.04,
                            Math.max(hx, hx + ex * w) + 0.04, FLOOR + h, Math.max(hz, hz + ez * w) + 0.04];
    registerDoor(g, null, [bx(dx, dz)], bx(ox, oz), k => { g.rotation.y = a0 + delta * k; });
  }
  function slidingDoors(cx, z, w) {
    const g = new THREE.Group(); g.position.set(cx, FLOOR, z);
    const half = w / 2, h = 2.58;
    const leaves = [-1, 1].map(s => {
      const l = new THREE.Group(); l.position.x = s * half / 2; g.add(l);
      for (const x of [-half / 2 + 0.035, half / 2 - 0.035]) box(l, M.alum, 0.07, h, 0.05, x, h / 2, 0);
      box(l, M.alum, half - 0.14, 0.2, 0.05, 0, 0.1, 0);
      box(l, M.alum, half - 0.14, 0.08, 0.05, 0, h - 0.04, 0);
      box(l, M.glass, half - 0.14, h - 0.28, 0.012, 0, h / 2 + 0.06, 0);
      for (const f of [-1, 1]) plane(l, textDecal('AUTOMATIC DOOR', '#ffffff', 512, 96, '#1d5a93'), 0.7, 0.13, 0, 1.25, f * 0.012, f > 0 ? 0 : Math.PI);
      return { l, s };
    });
    rbox(g, M.alum, w * 2, 0.22, 0.16, 0, h + 0.11, 0, 0.02);      // track housing
    box(g, M.black, 0.3, 0.07, 0.06, 0, h + 0.1, 0.11);            // motion sensor
    registerDoor(g, null, [[cx - half, FLOOR, z - 0.08, cx + half, FLOOR + h, z + 0.08]], null,
      k => leaves.forEach(({ l, s }) => { l.position.x = s * (half / 2 + k * (half - 0.08)); }));
  }

  /* ═════════════════════════════ SHELL ═════════════════════════════ */
  const win = (c, w, b = 1.15, t = 3.0, mull = 1) => ({ c, w, b, t, mull, kind: 'win' });
  const door = (c, w = 1.15, t = 2.5) => ({ c, w, b: FLOOR, t, kind: 'door' });
  const wing = { ext: 1, base: true, coping: true };

  // central entrance block
  wall('x', 8, -5.15, 7.15, 0, 5.8, { ...wing, outer: M.cream, openings: [
    win(-2.2, 4.6, 0.55, 3.35, 3), win(1.55, 1.1, 0.55, 3.0, 0),
    { c: 3.5, w: 2.4, b: FLOOR, t: 2.95, kind: 'open' }, win(5.6, 1.5, 0.55, 3.0, 1)] });
  wall('z', -5, 6.15, 7.85, 0, 5.8, { ...wing, ext: -1, outer: M.cream });
  wall('z', 7, 6.15, 7.85, 0, 5.8, { ...wing, outer: M.cream });
  // wings
  wall('x', 6, -13.15, -5.15, 0, 4.6, { ...wing, openings: [win(-11, 2.0), win(-7.2, 2.2)] });
  wall('x', 6, 7.15, 13.15, 0, 4.6, { ...wing, openings: [win(10.2, 2.8, 1.15, 3.0, 2)] });
  wall('z', -13, -7.85, 5.85, 0, 4.6, { ...wing, ext: -1, openings: [win(3.5, 2.2), door(-0.1, 1.2), win(-4.6, 2.2)] });
  wall('z', 13, -7.85, 5.85, 0, 4.6, { ...wing, openings: [win(3.5, 2.2), door(-0.1, 1.2), win(-4.6, 1.8)] });
  wall('x', -8, -13.15, 13.15, 0, 4.6, { ...wing, ext: -1, openings:
    [win(-10.8, 1.6, 1.7, 2.7), win(-6.4, 1.6, 1.7, 2.7), win(-1, 2.0, 1.9, 2.8), win(8.6, 1.0, 1.9, 2.7, 0)] });
  // clerestory parapet of the tall block
  wall('z', -5, -8.15, 6.15, 4.15, 5.8, { ext: -1, outer: M.cream, coping: true });
  wall('z', 7, -8.15, 6.15, 4.15, 5.8, { ext: 1, outer: M.cream, coping: true });
  wall('x', -8, -5.15, 7.15, 4.75, 5.8, { ext: -1, outer: M.cream, coping: true });

  // pilasters that break up the facade
  for (const [x, z, h] of [[-12.9, 6, 4.6], [-9, 6, 4.6], [-5.2, 6, 4.6], [12.9, 6, 4.6], [-4.8, 8, 5.8], [0.55, 8, 5.8], [6.8, 8, 5.8]]) {
    rbox(S, M.panel, 0.42, h - BASE, 0.16, x, BASE + (h - BASE) / 2, z + 0.19, 0.025);
    rbox(S, M.stone, 0.52, BASE, 0.26, x, BASE / 2, z + 0.22, 0.02);
  }
  // metal panel accent bands
  for (const [x, w] of [[-11, 2.4], [-7.2, 2.6], [10.2, 3.2]]) box(S, M.panel, w, 0.7, 0.05, x, 3.6, 6.17);

  // floors, ceiling, roofs
  walk(M.vinyl, -12.85, 12.85, -7.85, 5.85, FLOOR);
  walk(M.vinyl, -4.85, 6.85, 5.85, 8.15, FLOOR);
  const overlay = (m, x0, x1, z0, z1) => walk(m, x0, x1, z0, z1, FLOOR + 0.004, 0.004);
  overlay(M.wood, -4.9, 6.9, 1.06, 7.8); overlay(M.wood, -8.94, -5.06, 1.06, 5.8);
  box(S, M.ceiling, 25.7, 0.08, 13.7, 0, CEIL + 0.04, -1);
  box(S, M.ceiling, 11.7, 0.08, 2.0, 1, CEIL + 0.04, 6.85);
  box(S, M.roof, 7.8, 0.15, 13.7, -8.95, 4.0, -1);
  box(S, M.roof, 5.8, 0.15, 13.7, 9.95, 4.0, -1);
  box(S, M.roof, 11.7, 0.15, 15.7, 1, 5.15, 0);

  /* ── sign: layered extrusion of the lettering ── */
  const signFace = textDecal('URGENT CARE CLINIC', '#bd1f28', 2048, 256, null, { emissive: 0xff2a30, emissiveIntensity: 0 });
  signFace.emissiveMap = signFace.map;
  const signSide = textDecal('URGENT CARE CLINIC', '#5e0c12', 2048, 256);
  rbox(S, M.canopy, 10.2, 1.12, 0.08, 1, 4.82, 8.19, 0.02);
  for (let i = 0; i < 5; i++) plane(S, signSide, 9.8, 1.22, 1, 4.82, 8.24 + i * 0.012);
  plane(root, signFace, 9.8, 1.22, 1, 4.82, 8.305);

  /* ── entry canopy ── */
  rbox(S, M.canopy, 9.4, 0.5, 4.75, 5.1, 3.62, 10.52, 0.04);
  box(S, M.trim, 9.5, 0.12, 4.85, 5.1, 3.93, 10.54);
  box(S, M.alum, 9.46, 0.06, 4.81, 5.1, 3.4, 10.53);
  for (let x = 0.9; x < 9.6; x += 0.55) box(S, M.alum, 0.025, 0.015, 4.55, x, 3.365, 10.5);
  for (const x of [2, 5, 8]) for (const z of [9.3, 11.6]) cyl(S, M.lampOut, 0.13, 0.13, 0.03, x, 3.355, z);
  for (const x of [1.0, 9.2]) {
    rbox(S, M.stone, 0.68, 1.3, 0.68, x, 0.65, 12.3, 0.03);
    rbox(S, M.canopy, 0.8, 0.1, 0.8, x, 1.34, 12.3);
    rbox(S, M.stucco, 0.42, 2.0, 0.42, x, 2.38, 12.3);
    box(S, M.trim, 0.52, 0.12, 0.52, x, 3.32, 12.3);
    solid(x, 12.3, 0.68, 0.68, 3.3, 0);
  }
  slidingDoors(3.5, 7.72, 2.4);
  box(S, M.rubber, 2.6, 0.012, 1.3, 3.5, FLOOR + 0.008, 8.9);
  box(S, M.rubber, 2.4, 0.012, 1.2, 3.5, FLOOR + 0.012, 6.9);

  /* ═════════════════════════ INTERIOR WALLS ═════════════════════════ */
  wall('x', -1.2, -12.85, 12.85, FLOOR, CEIL, { openings:
    [-10.8, -6.4, -1, 4.6, 8.6, 11.6].map(c => door(c, c === -1 ? 1.5 : 1.15)) });
  for (const x of [-8.6, -4.2, 2.2, 7, 10.2]) wall('z', x, -7.85, -1.26, FLOOR, CEIL);
  wall('x', 1, -12.85, 12.85, FLOOR, CEIL, { openings:
    [door(-11), door(-7), { c: 1, w: 4.2, b: FLOOR, t: 2.9, kind: 'open' }, door(8.6)] });
  for (const x of [-9, -5, 7]) wall('z', x, 1.06, 5.85, FLOOR, CEIL);

  const rooms = [[-10.8, 'EXAM 1'], [-6.4, 'EXAM 2'], [-1, 'TRAUMA'], [4.6, 'X-RAY'], [8.6, 'LAB'], [11.6, 'RESTROOM']];
  for (const [c, label] of rooms) { const w = c === -1 ? 1.5 : 1.15; swingDoor(c - w / 2, -1.2, 1, 0, 0, -1, w, { label }); }
  swingDoor(-11.575, 1, 1, 0, 0, 1, 1.15, { label: 'EXAM 3' });
  swingDoor(-7.575, 1, 1, 0, 0, 1, 1.15, { label: 'STAFF ONLY' });
  swingDoor(8.025, 1, 1, 0, 0, 1, 1.15, { label: 'TRIAGE' });
  swingDoor(-13, -0.7, 0, 1, 1, 0, 1.2, { glazed: true });
  swingDoor(13, -0.7, 0, 1, -1, 0, 1.2, { glazed: true });

  /* ═════════════════════════ PICKABLE PROPS ═════════════════════════ */
  function pickable(name, x, y, z, build, ry = 0, mass = 2) {
    const g = new THREE.Group(); g.name = name; g.position.set(x, y, z); g.rotation.y = ry;
    g.userData = { pickable: true, name, mass };
    build(g); root.add(g); pickables.push(g); return g;
  }
  const chair = (x, z, ry, y = FLOOR) => pickable('chair', x, y, z, g => {
    rbox(g, M.fabric, 0.5, 0.09, 0.48, 0, 0.47, 0);
    rbox(g, M.fabric, 0.5, 0.42, 0.07, 0, 0.8, -0.22);
    for (const sx of [-0.23, 0.23]) {
      for (const sz of [-0.2, 0.2]) cyl(g, M.chrome, 0.018, 0.018, 0.44, sx, 0.22, sz);
      cyl(g, M.chrome, 0.016, 0.016, 0.4, sx, 0.65, -0.21);
      rbox(g, M.black, 0.05, 0.035, 0.34, sx * 1.12, 0.66, 0);
      cyl(g, M.chrome, 0.012, 0.012, 0.2, sx * 1.12, 0.56, 0.12);
    }
  }, ry, 6);
  const stool = (x, z) => pickable('stool', x, FLOOR, z, g => {
    cyl(g, M.vinylPad, 0.2, 0.2, 0.09, 0, 0.55, 0);
    cyl(g, M.chrome, 0.03, 0.03, 0.45, 0, 0.29, 0);
    for (let i = 0; i < 5; i++) {
      const a = i * Math.PI * 0.4;
      box(g, M.black, 0.28, 0.035, 0.05, Math.cos(a) * 0.14, 0.09, -Math.sin(a) * 0.14, a);
      sphere(g, M.rubber, 0.035, Math.cos(a) * 0.27, 0.035, -Math.sin(a) * 0.27);
    }
  }, 0, 4);
  const extinguisher = (x, z, y = FLOOR) => pickable('extinguisher', x, y, z, g => {
    cyl(g, M.red, 0.09, 0.09, 0.45, 0, 0.225, 0);
    sphere(g, M.red, 0.09, 0, 0.45, 0);
    cyl(g, M.black, 0.03, 0.03, 0.08, 0, 0.56, 0);
    box(g, M.black, 0.14, 0.025, 0.035, 0.03, 0.6, 0);
    cyl(g, M.rubber, 0.013, 0.013, 0.32, 0.11, 0.42, 0);
    cyl(g, M.paper, 0.092, 0.092, 0.14, 0, 0.25, 0);
  }, 0, 5);
  const bin = (x, z, mat = M.steel, y = FLOOR) => pickable('waste bin', x, y, z, g => {
    cyl(g, mat, 0.17, 0.14, 0.48, 0, 0.24, 0);
    cyl(g, M.black, 0.18, 0.18, 0.04, 0, 0.5, 0);
    sphere(g, M.black, 0.05, 0, 0.52, 0).scale.y = 0.5;
  });
  const oxygen = (x, z, y = FLOOR) => pickable('oxygen tank', x, y, z, g => {
    cyl(g, M.green, 0.1, 0.1, 0.72, 0, 0.36, 0);
    sphere(g, M.green, 0.1, 0, 0.72, 0);
    cyl(g, M.chrome, 0.028, 0.028, 0.12, 0, 0.86, 0);
    add(g, new THREE.TorusGeometry(0.055, 0.012, 8, 20), M.black, 0, 0.93, 0, Math.PI / 2);
  }, 0, 9);
  const smallBox = (x, y, z, mat, name = 'supply box', w = 0.24, h = 0.14, d = 0.16) =>
    pickable(name, x, y, z, g => {
      rbox(g, mat, w, h, d, 0, h / 2, 0, 0.012);
      box(g, M.paper, w * 0.7, h * 0.4, 0.004, 0, h / 2, d / 2 + 0.002);
    }, (rnd() - 0.5) * 0.4, 0.5);
  const bottle = (x, y, z, mat) => pickable('bottle', x, y, z, g => {
    cyl(g, mat, 0.045, 0.045, 0.16, 0, 0.08, 0);
    cyl(g, M.white, 0.022, 0.022, 0.06, 0, 0.19, 0);
  }, 0, 0.3);

  /* ═════════════════════════ FURNITURE KIT ═════════════════════════ */
  const screen = kind => decal(512, 320, (g, w, h) => {
    g.fillStyle = kind === 'xray' ? '#05080a' : '#0b1b2a'; g.fillRect(0, 0, w, h);
    if (kind === 'ecg') {
      ['#3dff7a', '#36d6ff', '#ffd23d'].forEach((col, r) => {
        g.strokeStyle = col; g.lineWidth = 4; g.beginPath();
        for (let x = 0; x < 360; x++) {
          const p = x % 90, y = 60 + r * 95 - (p > 40 && p < 46 ? 45 : p >= 46 && p < 52 ? -16 : Math.sin(x / 9) * 4);
          x ? g.lineTo(x, y) : g.moveTo(x, y);
        }
        g.stroke(); g.fillStyle = col; g.font = 'bold 52px Arial'; g.fillText(['72', '98', '16'][r], 405, 80 + r * 95);
      });
    } else if (kind === 'xray') {
      g.strokeStyle = 'rgba(210,230,240,.7)'; g.lineWidth = 11;
      g.fillStyle = 'rgba(190,210,220,.6)'; g.fillRect(246, 30, 20, 260);
      for (let i = 0; i < 8; i++) for (const s of [-1, 1]) {
        g.beginPath(); g.moveTo(256, 55 + i * 27);
        g.quadraticCurveTo(256 + s * 130, 40 + i * 27, 256 + s * (110 - i * 3), 110 + i * 27); g.stroke();
      }
    } else {
      g.fillStyle = '#e8eef3'; g.fillRect(16, 16, w - 32, h - 32);
      g.fillStyle = '#2a6f97'; g.fillRect(16, 16, w - 32, 42);
      for (let i = 0; i < 8; i++) { g.fillStyle = i % 2 ? '#cbd8e2' : '#b4c6d4'; g.fillRect(34, 78 + i * 27, 200 + rnd() * 230, 16); }
    }
  }, { emissive: 0xffffff, emissiveIntensity: 0.7 });
  const screens = { ui: screen('ui'), ecg: screen('ecg'), xray: screen('xray') };
  Object.values(screens).forEach(m => { m.emissiveMap = m.map; });

  function monitor(x, y, z, ry = 0, kind = 'ui', w = 0.55) {
    const g = group(x, y, z, ry);
    box(g, M.black, 0.22, 0.02, 0.18, 0, 0.01, 0);
    box(g, M.black, 0.05, 0.2, 0.04, 0, 0.11, -0.03);
    rbox(g, M.black, w, w * 0.62, 0.035, 0, 0.2 + w * 0.31, 0, 0.01);
    plane(g, screens[kind], w - 0.04, w * 0.62 - 0.04, 0, 0.2 + w * 0.31, 0.019);
  }
  const keyboard = (x, y, z, ry = 0) => {
    const g = group(x, y, z, ry);
    rbox(g, M.black, 0.42, 0.022, 0.15, 0, 0.012, 0, 0.005);
    for (let r = 0; r < 4; r++) for (let c = 0; c < 12; c++) box(g, M.plastic, 0.026, 0.008, 0.024, -0.175 + c * 0.032, 0.027, -0.05 + r * 0.032);
    rbox(g, M.black, 0.065, 0.035, 0.1, 0.31, 0.018, 0.01, 0.015);
  };
  // cabinet run along local X, front faces +Z
  function cabinets(x, z, len, ry, { sink = false, upper = true } = {}) {
    const g = group(x, FLOOR, z, ry), n = Math.max(1, Math.round(len / 0.6)), w = len / n;
    box(g, M.black, len, 0.1, 0.5, 0, 0.05, -0.03);
    box(g, M.white, len, 0.78, 0.58, 0, 0.49, 0);
    rbox(g, M.trim, len + 0.04, 0.05, 0.64, 0, 0.905, 0.01, 0.012);
    box(g, M.white, len, 0.14, 0.025, 0, 1.0, -0.28);
    for (let i = 0; i < n; i++) {
      const cx = -len / 2 + w * (i + 0.5);
      rbox(g, M.wood, w - 0.025, 0.52, 0.025, cx, 0.4, 0.3, 0.006);
      rbox(g, M.wood, w - 0.025, 0.17, 0.025, cx, 0.77, 0.3, 0.006);
      box(g, M.chrome, 0.13, 0.016, 0.02, cx, 0.77, 0.325); box(g, M.chrome, 0.016, 0.13, 0.02, cx + w * 0.3, 0.53, 0.325);
      if (upper) {
        box(g, M.white, w - 0.01, 0.7, 0.32, cx, 1.85, -0.14);
        rbox(g, M.wood, w - 0.025, 0.68, 0.025, cx, 1.85, 0.032, 0.006);
        box(g, M.chrome, 0.016, 0.13, 0.02, cx + w * 0.3, 1.65, 0.055);
      }
    }
    if (sink) {
      box(g, M.steel, 0.46, 0.012, 0.38, len * 0.2, 0.937, 0.02);
      box(g, M.black, 0.36, 0.014, 0.28, len * 0.2, 0.94, 0.03);
      tube(g, M.chrome, [[len * 0.2, 0.93, -0.2], [len * 0.2, 1.2, -0.19], [len * 0.2, 1.2, -0.04], [len * 0.2, 1.13, -0.02]], 0.018);
    }
    const s = Math.abs(Math.sin(ry)) > 0.5;
    solid(x, z, s ? 0.64 : len, s ? len : 0.64, 0.93);
  }
  function bed(x, z, ry = 0, stretcher = false) {
    const g = group(x, FLOOR, z, ry);       // long axis = local Z, head at -Z
    if (stretcher) {
      for (const sx of [-0.32, 0.32]) for (const sz of [-0.8, 0.8]) {
        cyl(g, M.chrome, 0.025, 0.025, 0.55, sx, 0.4, sz);
        cyl(g, M.rubber, 0.09, 0.09, 0.06, sx, 0.09, sz, 0, Math.PI / 2);
      }
      for (const sx of [-0.4, 0.4]) {
        cyl(g, M.chrome, 0.017, 0.017, 1.3, sx, 0.98, 0.1, Math.PI / 2);
        for (let i = -2; i <= 2; i++) cyl(g, M.chrome, 0.012, 0.012, 0.22, sx, 0.87, 0.1 + i * 0.3);
      }
      box(g, M.steel, 0.74, 0.08, 1.9, 0, 0.68, 0);
    } else {
      rbox(g, M.wood, 0.7, 0.55, 1.6, 0, 0.36, 0);
      box(g, M.black, 0.64, 0.09, 1.54, 0, 0.045, 0);
      for (const sz of [-0.5, 0, 0.5]) box(g, M.chrome, 0.015, 0.02, 0.15, 0.36, 0.45, sz);
    }
    rbox(g, M.vinylPad, 0.72, 0.13, 1.35, 0, 0.78, 0.27, 0.05);
    add(g, new RoundedBoxGeometry(0.72, 0.13, 0.62, 2, 0.05), M.vinylPad, 0, 0.9, -0.66, 0.4);
    box(g, M.paper, 0.5, 0.005, 1.3, 0, 0.848, 0.27);
    rbox(g, M.white, 0.48, 0.11, 0.3, 0, 1.08, -0.78, 0.05);
    const s = Math.abs(Math.sin(ry)) > 0.5;
    solid(x, z, s ? 2 : 0.82, s ? 0.82 : 2, 0.95);
  }
  const ivPole = (x, z) => pickable('IV pole', x, FLOOR, z, g => {
    for (let i = 0; i < 4; i++) box(g, M.chrome, 0.25, 0.03, 0.04, Math.cos(i * Math.PI / 2) * 0.12, 0.05, Math.sin(i * Math.PI / 2) * 0.12, -i * Math.PI / 2);
    cyl(g, M.chrome, 0.016, 0.016, 1.85, 0, 0.97, 0);
    box(g, M.chrome, 0.34, 0.016, 0.016, 0, 1.88, 0);
    rbox(g, M.water, 0.12, 0.22, 0.05, 0.15, 1.7, 0, 0.025);
    tube(g, M.water, [[0.15, 1.59, 0], [0.18, 1.2, 0.03], [0.05, 0.9, 0.05]], 0.006);
  }, 0, 4);
  const poster = (x, y, z, ry, title, bg = '#2a6f97') => {
    const m = decal(256, 340, (g, w, h) => {
      g.fillStyle = '#f6f4ee'; g.fillRect(0, 0, w, h); g.fillStyle = bg; g.fillRect(0, 0, w, 62);
      g.fillStyle = '#fff'; g.font = 'bold 27px Arial'; g.textAlign = 'center'; g.fillText(title, w / 2, 42, w - 16);
      g.beginPath(); g.fillStyle = bg; g.arc(w / 2, 140, 48, 0, 7); g.fill();
      g.fillStyle = '#fff'; g.fillRect(w / 2 - 9, 108, 18, 64); g.fillRect(w / 2 - 32, 131, 64, 18);
      g.fillStyle = '#888'; for (let i = 0; i < 6; i++) g.fillRect(30, 215 + i * 18, 150 + rnd() * 45, 7);
    });
    const g = group(x, y, z, ry); box(g, M.alum, 0.56, 0.74, 0.025, 0, 0, 0); plane(g, m, 0.52, 0.69, 0, 0, 0.015);
  };
  function examRoom(cx, z0, z1, dir) {      // dir: +1 door on low-z side, -1 door on high-z side
    const far = dir > 0 ? z1 : z0, mid = (z0 + z1) / 2;
    cabinets(cx, far - dir * 0.38, 2.4, dir > 0 ? Math.PI : 0, { sink: true, upper: false });
    bed(cx - 1.25, mid, dir > 0 ? Math.PI : 0);
    stool(cx + 0.4, mid);
    chair(cx + 1.35, mid - dir * 0.9, -Math.PI / 2);
    bin(cx + 1.45, far - dir * 0.3, M.red);
    monitor(cx + 0.75, FLOOR + 0.93, far - dir * 0.45, dir > 0 ? Math.PI : 0, 'ui', 0.44);
    smallBox(cx - 0.9, FLOOR + 0.93, far - dir * 0.4, M.blue, 'glove box');
    bottle(cx - 0.55, FLOOR + 0.93, far - dir * 0.35, M.water);
    bottle(cx - 0.4, FLOOR + 0.93, far - dir * 0.45, M.orange);
  }
  examRoom(-10.8, -7.85, -1.26, -1);
  examRoom(-6.4, -7.85, -1.26, -1);
  examRoom(-11, 1.06, 5.85, 1);
  poster(-8.67, 1.8, -4, -Math.PI / 2, 'HAND HYGIENE');
  poster(-4.27, 1.8, -4, -Math.PI / 2, 'FLU SHOTS', '#7a3e8e');
  poster(-9.07, 1.8, 3.4, -Math.PI / 2, 'BLOOD PRESSURE', '#a83838');

  /* ── trauma room ── */
  bed(-1, -4.6, 0, true);
  ivPole(-1.9, -5.4); ivPole(0, -5.4);
  oxygen(-3.8, -7.4); oxygen(-3.5, -7.4);
  cabinets(0.4, -7.45, 2.8, 0, { sink: true });
  cyl(S, M.white, 0.07, 0.07, 0.6, -1, 3.15, -4.4);
  box(S, M.white, 0.07, 0.07, 0.8, -1, 2.85, -4.7);
  cyl(S, M.white, 0.42, 0.32, 0.16, -1, 2.75, -5.05);
  cyl(S, M.lampIn, 0.3, 0.3, 0.02, -1, 2.66, -5.05);
  rbox(S, M.steel, 0.1, 0.5, 0.45, -4.09, 1.7, -5);
  monitor(-3.9, 1.55, -5, Math.PI / 2, 'ecg', 0.62);
  const cart = group(1.45, FLOOR, -3.6, -Math.PI / 2);
  rbox(cart, M.red, 0.8, 0.8, 0.5, 0, 0.56, 0);
  for (let i = 0; i < 4; i++) box(cart, M.chrome, 0.6, 0.02, 0.02, 0, 0.3 + i * 0.18, 0.262);
  for (const sx of [-0.32, 0.32]) for (const sz of [-0.18, 0.18]) sphere(cart, M.rubber, 0.07, sx, 0.08, sz);
  solid(1.45, -3.6, 0.5, 0.8, 0.96);
  smallBox(1.45, FLOOR + 0.96, -3.75, M.yellow, 'defibrillator', 0.34, 0.22, 0.28);
  smallBox(1.45, FLOOR + 0.96, -3.35, M.white, 'first aid kit');

  /* ── x-ray room ── */
  rbox(S, M.white, 0.8, 0.14, 2.1, 4.2, 0.95, -5, 0.05);
  rbox(S, M.plastic, 0.5, 0.75, 0.9, 4.2, 0.52, -5);
  solid(4.2, -5, 0.8, 2.1, 0.9);
  box(S, M.steel, 0.14, 0.08, 4, 3.1, 3.4, -4.8);
  cyl(S, M.white, 0.07, 0.07, 1.25, 3.1, 2.75, -5);
  box(S, M.white, 1.1, 0.1, 0.1, 3.65, 2.15, -5);
  rbox(S, M.white, 0.45, 0.32, 0.38, 4.2, 2.05, -5, 0.1);
  cyl(S, M.black, 0.1, 0.14, 0.1, 4.2, 1.85, -5);
  rbox(S, M.white, 0.12, 2.1, 0.3, 6.75, 1.2, -6.4);
  rbox(S, M.plastic, 0.12, 0.62, 0.62, 6.6, 1.45, -6.4);
  solid(6.7, -6.4, 0.3, 0.65, 1.8);
  cabinets(5.9, -7.45, 1.6, 0, { upper: false });
  monitor(5.9, FLOOR + 0.93, -7.5, 0, 'xray', 0.8); keyboard(5.9, FLOOR + 0.93, -7.25);
  for (let i = 0; i < 2; i++) {
    rbox(S, M.blue, 0.06, 0.95, 0.5, 2.32, 1.35, -3.3 - i * 0.65, 0.02);
    box(S, M.chrome, 0.12, 0.04, 0.4, 2.33, 1.87, -3.3 - i * 0.65);
  }

  /* ── lab / pharmacy ── */
  for (const y of [0.45, 1.0, 1.55, 2.1]) {
    box(S, M.steel, 0.45, 0.03, 4.2, 7.32, y, -5);
    for (let i = 0; i < 9; i++) {
      const z = -6.9 + i * 0.46;
      if ((i + y * 10) % 3 < 1) smallBox(7.32, y + 0.015, z, [M.blue, M.white, M.green][i % 3], 'med box', 0.22, 0.18, 0.28);
      else bottle(7.32, y + 0.015, z, [M.orange, M.white, M.water][i % 3]);
    }
  }
  for (let z = -7.1; z <= -2.9; z += 1.4) for (const x of [7.12, 7.52]) box(S, M.steel, 0.035, 2.25, 0.035, x, 1.27, z);
  solid(7.32, -5, 0.45, 4.2, 2.2);
  cabinets(9.82, -4.2, 2.4, -Math.PI / 2);
  rbox(S, M.white, 0.75, 1.9, 0.7, 9.65, 1.1, -7.35, 0.04);
  box(S, M.glass, 0.6, 1.2, 0.02, 9.65, 1.25, -6.98);
  solid(9.65, -7.35, 0.75, 0.7, 1.9);
  cyl(S, M.plastic, 0.2, 0.22, 0.22, 9.78, 1.2, -4.8);        // centrifuge
  cyl(S, M.black, 0.14, 0.14, 0.04, 9.78, 1.33, -4.8);
  const scope = group(9.75, FLOOR + 0.93, -3.6, -Math.PI / 2);
  rbox(scope, M.white, 0.2, 0.05, 0.25, 0, 0.025, 0);
  box(scope, M.white, 0.06, 0.3, 0.07, 0, 0.19, -0.08);
  cyl(scope, M.black, 0.03, 0.03, 0.22, 0, 0.32, 0.01, 0.5);
  box(scope, M.black, 0.14, 0.015, 0.12, 0, 0.15, 0.03);

  /* ── restroom ── */
  const wc = group(12.2, FLOOR, -7.3);
  cyl(wc, M.white, 0.2, 0.14, 0.4, 0, 0.2, 0.1);
  add(wc, new THREE.TorusGeometry(0.19, 0.045, 10, 24), M.white, 0, 0.43, 0.1, Math.PI / 2);
  rbox(wc, M.white, 0.45, 0.42, 0.18, 0, 0.66, -0.23, 0.05);
  solid(12.2, -7.25, 0.5, 0.75, 0.85);
  tube(S, M.chrome, [[12.83, 0.95, -7.5], [12.72, 0.95, -7.5], [12.72, 0.95, -6.6], [12.83, 0.95, -6.6]], 0.022);
  rbox(S, M.white, 0.45, 0.16, 0.55, 10.5, 0.98, -5.2, 0.07);
  cyl(S, M.white, 0.07, 0.1, 0.75, 10.42, 0.52, -5.2);
  tube(S, M.chrome, [[10.32, 1.06, -5.2], [10.32, 1.22, -5.2], [10.48, 1.2, -5.2]], 0.016);
  box(S, M.chrome, 0.02, 0.9, 0.7, 10.275, 1.7, -5.2);
  solid(10.5, -5.2, 0.45, 0.55, 0.9);
  rbox(S, M.plastic, 0.12, 0.34, 0.28, 10.32, 1.35, -4.6);
  bin(10.55, -4.3);

  /* ── lobby: reception, waiting ── */
  const rx = -2.7, rz = 3.0;
  rbox(S, M.wood, 3.4, 1.05, 0.18, rx, 0.675, rz + 0.55);
  rbox(S, M.white, 3.55, 0.06, 0.4, rx, 1.23, rz + 0.57);
  rbox(S, M.wood, 0.18, 1.05, 1.3, rx + 1.65, 0.675, rz);
  box(S, M.white, 3.2, 0.05, 0.75, rx - 0.05, 0.9, rz + 0.1);
  box(S, M.blue, 3.4, 0.08, 0.02, rx, 0.9, rz + 0.65);
  plane(S, textDecal('CHECK-IN', '#ffffff', 512, 128, '#24506b'), 1.1, 0.27, rx, 0.62, rz + 0.648);
  solid(rx, rz + 0.55, 3.5, 0.4, 1.1); solid(rx + 1.65, rz, 0.2, 1.3, 1.1); solid(rx - 0.05, rz + 0.1, 3.2, 0.75, 0.8);
  for (const x of [rx - 0.9, rx + 0.6]) { monitor(x, 0.925, rz + 0.25, Math.PI); keyboard(x, 0.925, rz - 0.08, Math.PI); chair(x, rz - 0.65, 0); }
  smallBox(rx - 1.45, 1.26, rz + 0.55, M.white, 'tissue box');
  bottle(rx + 1.3, 1.26, rz + 0.55, M.water);
  for (let i = 0; i < 4; i++) { chair(-4.45, 4.5 + i * 0.68, Math.PI / 2); chair(6.45, 2.0 + i * 0.68, -Math.PI / 2); }
  for (let i = 0; i < 3; i++) { chair(-2.6 + i * 0.68, 6.1, 0); chair(-2.6 + i * 0.68, 5.35, Math.PI); }
  rbox(S, M.wood, 1.0, 0.06, 0.6, 5.0, 0.6, 3.0);
  for (const x of [4.6, 5.4]) for (const z of [2.8, 3.2]) cyl(S, M.chrome, 0.025, 0.025, 0.43, x, 0.36, z);
  solid(5.0, 3.0, 1, 0.6, 0.5);
  for (let i = 0; i < 4; i++) smallBox(4.7 + i * 0.2, 0.63 + i * 0.002, 2.95 + (i % 2) * 0.12, [M.red, M.blue, M.yellow, M.green][i], 'magazine', 0.2, 0.012, 0.28);
  const tv = group(6.9, 2.35, 3.0, -Math.PI / 2);
  rbox(tv, M.black, 1.3, 0.75, 0.05, 0, 0, 0.03, 0.01); plane(tv, screens.ui, 1.24, 0.69, 0, 0, 0.058);
  const cooler = group(6.45, FLOOR, 5.3, -Math.PI / 2);
  rbox(cooler, M.white, 0.36, 1.0, 0.36, 0, 0.5, 0);
  cyl(cooler, M.water, 0.15, 0.15, 0.42, 0, 1.22, 0);
  for (const s of [-0.07, 0.07]) box(cooler, s < 0 ? M.blue : M.red, 0.04, 0.05, 0.07, s, 0.82, 0.2);
  solid(6.45, 5.3, 0.4, 0.4, 1.45);
  function plant(x, z, y = FLOOR) {
    pickable('potted plant', x, y, z, g => {
      cyl(g, M.trim, 0.2, 0.15, 0.4, 0, 0.2, 0);
      cyl(g, M.mulch, 0.18, 0.18, 0.02, 0, 0.4, 0);
      const leaf = flat(0x3f7a3a, 0.7);
      for (let i = 0; i < 40; i++) {
        const a = i * 2.4, r = 0.05 + rnd() * 0.2;
        const m = sphere(g, leaf, 0.09, Math.cos(a) * r, 0.55 + rnd() * 0.55, Math.sin(a) * r);
        m.scale.set(1, 0.25, 0.55); m.rotation.set(rnd(), a, rnd() - 0.5);
      }
    }, 0, 7);
  }
  plant(-4.4, 7.35); plant(0.6, 7.3); plant(6.4, 1.6);
  extinguisher(-4.7, 1.4); extinguisher(12.5, 0.7);
  bin(2.0, 7.3);
  poster(-4.92, 1.9, 2.4, Math.PI / 2, 'PATIENT RIGHTS');
  poster(5.2, 1.9, 1.07, 0, 'WASH YOUR HANDS', '#2e7d4f');
  box(S, M.accent, 3.7, 2.6, 0.015, -2.95, 1.75, 1.068);
  plane(S, textDecal('✚ URGENT CARE', '#ffffff', 1024, 160), 2.8, 0.44, -2.95, 2.5, 1.08);
  for (const x of [-12.6, 12.6]) {
    rbox(S, M.exit, 0.06, 0.22, 0.5, x, 2.85, -0.1);
    plane(S, textDecal('EXIT', '#ffffff', 256, 128, '#16824a'), 0.46, 0.2, x + (x < 0 ? 0.035 : -0.035), 2.85, -0.1, x < 0 ? Math.PI / 2 : -Math.PI / 2);
  }

  /* ── break room ── */
  cyl(S, M.white, 0.65, 0.65, 0.05, -7, 0.9, 3.4, 0, 0, 32);
  cyl(S, M.chrome, 0.05, 0.05, 0.74, -7, 0.52, 3.4);
  cyl(S, M.chrome, 0.32, 0.36, 0.04, -7, 0.17, 3.4);
  solid(-7, 3.4, 1.0, 1.0, 0.78);
  chair(-7.9, 3.4, Math.PI / 2); chair(-6.1, 3.4, -Math.PI / 2); chair(-7, 4.35, Math.PI);
  smallBox(-7.15, 0.925, 3.3, M.orange, 'snack box'); bottle(-6.8, 0.925, 3.5, M.red);
  cabinets(-7.4, 5.45, 2.4, Math.PI, { sink: true, upper: false });
  rbox(S, M.black, 0.55, 0.32, 0.38, -8.1, 1.25, 5.5, 0.02);
  box(S, M.darkGlass, 0.34, 0.24, 0.005, -8.16, 1.25, 5.307);
  rbox(S, M.alum, 0.72, 1.8, 0.68, -5.5, 1.05, 5.4, 0.04);
  box(S, M.black, 0.7, 0.012, 0.01, -5.5, 1.35, 5.055);
  box(S, M.chrome, 0.03, 0.6, 0.04, -5.78, 0.9, 5.04);
  solid(-5.5, 5.4, 0.72, 0.68, 1.8);
  for (let i = 0; i < 4; i++) {
    const z = 1.6 + i * 0.46;
    rbox(S, M.blue, 0.45, 1.85, 0.44, -5.32, 1.075, z, 0.015);
    for (let k = 0; k < 4; k++) box(S, M.black, 0.005, 0.015, 0.22, -5.55, 1.75 - k * 0.05, z);
    box(S, M.chrome, 0.03, 0.12, 0.025, -5.555, 1.15, z + 0.13);
  }
  solid(-5.32, 2.3, 0.45, 1.85, 1.85);

  /* ── triage ── */
  cabinets(11, 5.45, 2.4, Math.PI, { sink: true });
  rbox(S, M.wood, 0.8, 0.06, 1.5, 12.35, 0.9, 2.5);
  for (const z of [1.85, 3.15]) box(S, M.steel, 0.7, 0.75, 0.05, 12.35, 0.51, z);
  solid(12.35, 2.5, 0.8, 1.5, 0.8);
  monitor(12.45, 0.93, 2.5, -Math.PI / 2); keyboard(12.15, 0.93, 2.5, -Math.PI / 2);
  chair(11.5, 2.5, Math.PI / 2); chair(10.4, 3.6, -Math.PI / 2);
  bed(8.0, 4.4, Math.PI);
  rbox(S, M.black, 0.45, 0.07, 0.45, 10.0, 0.185, 1.45);
  cyl(S, M.chrome, 0.025, 0.025, 1.2, 10.0, 0.8, 1.22);
  rbox(S, M.white, 0.25, 0.14, 0.06, 10.0, 1.43, 1.22);
  ivPole(9.0, 5.3); oxygen(7.35, 1.4);

  /* ═════════════════════════ INTERIOR LIGHTS ═════════════════════════ */
  for (const [x, z] of [[-10.8, -4.5], [-6.4, -4.5], [-1, -3], [-1, -6.6], [4.6, -4], [8.6, -4.5], [11.6, -4.5],
    [-9, -0.1], [-3, -0.1], [3, -0.1], [9, -0.1], [-11, 3.4], [-7, 3.4], [10, 3.4], [-2.5, 3], [3, 3], [-2.5, 6], [3, 6]]) {
    box(S, M.alum, 1.26, 0.03, 0.66, x, CEIL - 0.012, z);
    box(S, M.lampIn, 1.18, 0.02, 0.58, x, CEIL - 0.032, z);
  }
  for (const [x, z, i] of [[-10.8, -4.5, 9], [-6.4, -4.5, 9], [-1, -4.5, 12], [4.6, -4.5, 10], [10, -4, 10],
    [-6, -0.1, 7], [6, -0.1, 7], [-11, 3.4, 9], [-7, 3.4, 9], [-1.5, 4.5, 14], [4, 4.5, 14], [10, 3.4, 11]]) {
    const l = new THREE.PointLight(0xfff1dc, i, 8, 1.8); l.position.set(x, 2.95, z); l.userData.base = i;
    lights.interior.add(l);
  }

  /* ═════════════════════════ ROOF EQUIPMENT ═════════════════════════ */
  function hvac(x, y, z, ry = 0) {
    const g = group(x, y, z, ry);
    box(g, M.trim, 2.3, 0.18, 1.5, 0, 0.09, 0);
    rbox(g, M.alum, 2.2, 1.0, 1.4, 0, 0.68, 0, 0.05);
    for (let i = 0; i < 9; i++) box(g, M.black, 0.9, 0.03, 0.02, -0.55, 0.35 + i * 0.08, 0.71);
    for (const fx of [-0.55, 0.55]) {
      cyl(g, M.black, 0.42, 0.42, 0.06, fx, 1.21, 0, 0, 0, 28);
      for (let r = 0.12; r < 0.45; r += 0.1) add(g, new THREE.TorusGeometry(r, 0.01, 6, 28), M.steel, fx, 1.25, 0, Math.PI / 2);
    }
    box(g, M.yellow, 0.18, 0.18, 0.01, 0.6, 0.75, 0.71);
  }
  hvac(-9.5, 4.07, -3); hvac(-9.5, 4.07, 1.5); hvac(1.5, 5.22, -3); hvac(10, 4.07, -2, Math.PI / 2);
  for (const [x, y, z] of [[-7, 4.07, -6], [-6.5, 4.07, 2.5], [3, 5.22, 2], [-2, 5.22, -6], [11.5, 4.07, 3]]) {
    cyl(S, M.steel, 0.12, 0.12, 0.6, x, y + 0.3, z);
    cyl(S, M.trim, 0.25, 0.25, 0.09, x, y + 0.64, z);
  }
  box(S, M.alum, 1.0, 0.35, 1.0, 4.5, 5.4, -5);
  tube(S, M.steel, [[1.5, 5.6, -3.8], [1.5, 5.45, -5], [4.5, 5.45, -5]], 0.14);
  tube(S, M.black, [[-9.5, 4.3, -3.8], [-9.5, 4.15, -5], [-7, 4.15, -6]], 0.04);
  cyl(S, M.steel, 0.02, 0.02, 1.8, 5.5, 6.1, -7);
  add(S, new THREE.SphereGeometry(0.45, 20, 10, 0, Math.PI * 2, 0, 0.9), M.white, 5.5, 6.55, -6.85, Math.PI * 1.25);

  /* ── downspouts, utilities, cameras, sconces ── */
  for (const [x, z] of [[-13.25, 5.6], [-13.25, -7.6], [13.25, 5.6], [13.25, -7.6]]) {
    const s = Math.sign(x);
    tube(S, M.trim, [[x, 4.35, z], [x, 0.35, z], [x + s * 0.3, 0.18, z]], 0.06);
    box(S, M.trim, 0.2, 0.28, 0.22, x - s * 0.02, 4.4, z);
    for (const y of [1.2, 2.6, 3.8]) box(S, M.steel, 0.14, 0.04, 0.18, x - s * 0.04, y, z);
  }
  for (let i = 0; i < 3; i++) {
    rbox(S, M.steel, 0.55, 0.8, 0.22, -4 + i * 0.75, 1.4, -8.28);
    cyl(S, M.glass, 0.13, 0.13, 0.1, -4 + i * 0.75, 1.55, -8.42, Math.PI / 2);
    tube(S, M.steel, [[-4 + i * 0.75, 1.8, -8.25], [-4 + i * 0.75, 3.9, -8.22]], 0.035);
  }
  tube(S, M.yellow, [[2, 0.1, -8.3], [2, 0.8, -8.3], [3.2, 0.8, -8.3], [3.2, 1.4, -8.18]], 0.05);
  collide(-4.3, 0, -8.45, -2.2, 1.9, -8.15);
  for (const [x, y, z] of [[-12.9, 3.9, 6.3], [12.9, 3.9, 6.3], [-13.3, 3.6, 0.6]]) {
    box(S, M.white, 0.1, 0.1, 0.2, x, y, z);
    sphere(S, M.darkGlass, 0.09, x, y - 0.09, z + 0.08);
  }
  const sconces = [[-12.4, 2.6, 6.17, 0], [-9, 2.6, 6.3, 0], [-5.45, 2.6, 6.3, 0], [8, 2.6, 6.17, 0], [12.4, 2.6, 6.17, 0],
    [-13.17, 2.75, -0.1, -Math.PI / 2], [13.17, 2.75, -0.1, Math.PI / 2]];
  for (const [x, y, z, ry] of sconces) {
    const g = group(x, y, z, ry);
    rbox(g, M.trim, 0.18, 0.34, 0.12, 0, 0, 0.06);
    for (const s of [-0.18, 0.18]) box(g, M.lampOut, 0.13, 0.015, 0.08, 0, s, 0.07);
  }

  /* ═════════════════════════════ SITE ═════════════════════════════ */
  walk(M.grass, -28, 28, -24, 10.6, 0.0, 0.1);
  walk(M.asphalt, -28, 28, 10.6, 27, 0.02, 0.12);
  walk(M.concrete, -15, -4.85, 6.15, 8.15, FLOOR - 0.002);
  walk(M.concrete, 6.85, 15, 6.15, 8.15, FLOOR - 0.002);
  walk(M.concrete, -15, 10, 8.15, 10.6, FLOOR - 0.001);
  walk(M.concrete, -15, -13.15, -9.8, 6.15, FLOOR - 0.003);
  walk(M.concrete, 13.15, 15, -9.8, 6.15, FLOOR - 0.003);
  walk(M.concrete, -13.15, 13.15, -9.8, -8.15, FLOOR - 0.003);
  // wedge ramp from parking up to the entry walk
  const ramp = new THREE.BoxGeometry(3.4, 0.14, 1.4);
  const rp = ramp.attributes.position;
  for (let i = 0; i < rp.count; i++) if (rp.getZ(i) > 0 && rp.getY(i) > 0) rp.setY(i, -0.055);
  ramp.computeVertexNormals();
  const rm = add(root, ramp, M.concrete, 3.5, 0.08, 11.3); worldUV(ramp, rm.position); walkables.push(rm);
  // kerbs
  for (const [x0, x1] of [[-15, 1.8], [5.2, 10]]) rbox(S, M.concrete, x1 - x0, 0.17, 0.22, (x0 + x1) / 2, 0.085, 10.68, 0.04);
  for (const x of [-22, 22]) rbox(S, M.concrete, 0.25, 0.17, 16, x, 0.085, 18.8, 0.04);

  // parking stripes, accessible stalls, hatched aisle, crosswalk
  const stripe = (x, z, w, d, ry = 0, mat = M.paint) => box(S, mat, w, 0.006, d, x, 0.025, z, ry);
  for (const x of [-18, -15.2, -12.4, -9.6, -6, -3.2, -1.4, 1.4, 8, 10.8, 13.6, 16.4]) stripe(x, 17.5, 0.12, 5);
  for (let i = 0; i < 9; i++) stripe(-2.3, 15.4 + i * 0.55, 2.3, 0.1, 0.65);
  for (let i = 0; i < 7; i++) stripe(2.2 + i * 0.45, 13.3, 0.24, 2.4);
  const access = decal(256, 256, g => {
    g.fillStyle = '#1b5fb0'; g.fillRect(0, 0, 256, 256);
    g.strokeStyle = g.fillStyle = '#fff'; g.lineWidth = 17; g.lineCap = g.lineJoin = 'round';
    g.beginPath(); g.arc(120, 48, 19, 0, 7); g.fill();
    g.beginPath(); g.moveTo(115, 80); g.lineTo(122, 140); g.lineTo(175, 140); g.lineTo(197, 200); g.lineTo(218, 193); g.stroke();
    g.beginPath(); g.moveTo(120, 108); g.lineTo(165, 108); g.stroke();
    g.beginPath(); g.arc(115, 163, 57, -0.25, Math.PI * 1.45); g.stroke();
  });
  for (const x of [-7.8, -4.6, 0]) {
    plane(S, access, 1.5, 1.5, x, 0.031, 17.2, 0, -Math.PI / 2);
    rbox(S, M.concrete, 1.8, 0.14, 0.3, x, 0.09, 15.3, 0.05);
    cyl(S, M.steel, 0.035, 0.035, 2.1, x, 1.2, 10.35);
    const sg = group(x, 2.0, 10.4);
    box(sg, M.alum, 0.45, 0.6, 0.025, 0, 0, 0); plane(sg, access, 0.4, 0.4, 0, 0.07, 0.015);
    plane(sg, textDecal('RESERVED', '#1b5fb0', 256, 64, '#fff'), 0.4, 0.1, 0, -0.22, 0.015);
    solid(x, 10.35, 0.12, 0.12, 2.3, 0);
  }
  for (const x of [1.2, 1.9, 5.3, 6.0, 7.0]) {
    cyl(S, M.yellow, 0.09, 0.09, 0.95, x, 0.62, 10.35);
    sphere(S, M.yellow, 0.09, x, 1.095, 10.35);
    cyl(S, M.black, 0.093, 0.093, 0.08, x, 0.9, 10.35);
    solid(x, 10.35, 0.18, 0.18, 1, FLOOR);
  }

  // lot lamps
  for (const [x, z] of [[-17, 11.6], [18.5, 16]]) {
    cyl(S, M.concrete, 0.3, 0.32, 0.6, x, 0.3, z);
    cyl(S, M.trim, 0.07, 0.11, 5.6, x, 3.4, z);
    box(S, M.trim, 1.0, 0.08, 0.1, x + 0.4, 6.15, z);
    rbox(S, M.trim, 0.65, 0.18, 0.38, x + 1.0, 6.12, z, 0.06);
    box(S, M.lampOut, 0.52, 0.03, 0.28, x + 1.0, 6.02, z);
    solid(x, z, 0.6, 0.6, 3, 0);
    const l = new THREE.SpotLight(0xffd8a6, 180, 22, 1.05, 0.6, 1.8);
    l.position.set(x + 1, 6, z); l.target.position.set(x + 1.4, 0, z); l.userData.base = 180;
    lights.exterior.add(l, l.target);
  }
  for (const [x, y, z, i] of [[3.5, 3.1, 10, 22], [7.5, 3.1, 11, 16], [-9, 2.8, 7.4, 8], [10, 2.8, 7.4, 8], [1, 5.4, 9.6, 8]]) {
    const l = new THREE.PointLight(0xffd29c, i, 10, 1.8); l.position.set(x, y, z); l.userData.base = i;
    lights.exterior.add(l);
  }

  // entrance bench, bins, cones
  const bench = group(-2.4, FLOOR, 8.9);
  for (let i = 0; i < 4; i++) rbox(bench, M.wood, 1.9, 0.05, 0.11, 0, 0.47, -0.2 + i * 0.135, 0.015);
  for (let i = 0; i < 3; i++) rbox(bench, M.wood, 1.9, 0.1, 0.04, 0, 0.65 + i * 0.13, -0.28, 0.015);
  for (const x of [-0.85, 0.85]) {
    box(bench, M.trim, 0.07, 0.45, 0.5, x, 0.225, 0); box(bench, M.trim, 0.07, 0.55, 0.06, x, 0.7, -0.29);
  }
  solid(-2.4, 8.9, 1.9, 0.55, 0.9);
  bin(-0.7, 8.8, M.trim); bin(6.3, 8.8, M.trim);
  const cone = (x, z) => pickable('traffic cone', x, 0.02, z, g => {
    rbox(g, M.black, 0.42, 0.05, 0.42, 0, 0.025, 0);
    cyl(g, M.orange, 0.035, 0.16, 0.65, 0, 0.375, 0);
    cyl(g, M.white, 0.082, 0.106, 0.12, 0, 0.42, 0);
  }, 0, 1.5);
  cone(10.3, 14.4); cone(12.2, 14.4); cone(16.8, 14.2);

  /* ── landscaping ── */
  function foliageTexture() {
    const [c, g] = canvas(256, 256);
    for (let i = 0; i < 170; i++) {
      const a = rnd() * 7, r = Math.sqrt(rnd()) * 105;
      g.fillStyle = `hsl(${80 + rnd() * 35},${35 + rnd() * 25}%,${20 + rnd() * 27}%)`;
      g.beginPath(); g.ellipse(128 + Math.cos(a) * r, 128 + Math.sin(a) * r, 17, 8, rnd() * 3, 0, 7); g.fill();
    }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  }
  const leafMat = new THREE.MeshStandardMaterial({ map: foliageTexture(), alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.85 });
  function foliage(cx, cy, cz, rxz, ry, n, size) {
    const im = new THREE.InstancedMesh(new THREE.PlaneGeometry(size, size), leafMat, n);
    const d = new THREE.Object3D(), col = new THREE.Color();
    for (let i = 0; i < n; i++) {
      const th = rnd() * Math.PI * 2, u = rnd() * 2 - 1, r = 0.45 + 0.55 * Math.cbrt(rnd()), s = Math.sqrt(1 - u * u);
      d.position.set(cx + Math.cos(th) * s * r * rxz, cy + u * r * ry, cz + Math.sin(th) * s * r * rxz);
      d.rotation.set((rnd() - 0.5) * 2, rnd() * 6.3, (rnd() - 0.5) * 2); d.updateMatrix();
      im.setMatrixAt(i, d.matrix); im.setColorAt(i, col.setHSL(0.24, 0.15, 0.6 + rnd() * 0.4));
    }
    im.castShadow = im.receiveShadow = true; root.add(im);
  }
  for (const [x0, x1] of [[-14.6, -5.4], [7.6, 14.6]]) {
    box(S, M.mulch, x1 - x0, 0.04, 1.15, (x0 + x1) / 2, FLOOR + 0.02, 6.95);
    for (let x = x0 + 0.4; x < x1; x += 0.85) {
      foliage(x, 0.48, 6.9, 0.38, 0.3, 90, 0.22);
      for (let i = 0; i < 4; i++) sphere(S, M.stone, 0.05 + rnd() * 0.05, x + rnd() * 0.7 - 0.35, FLOOR + 0.04, 7.42);
    }
    collide(x0, 0, 6.4, x1, 0.85, 7.35);
  }
  for (const [x, z, h] of [[-21, -6, 7], [-18, -14, 8.5], [-10, -15, 7.5], [-2, -16.5, 9], [6, -15, 7], [19, -13, 8.5],
    [22, -3, 7], [-22, 5, 6], [21, 6, 5.5], [-20, 9, 4.5]]) {
    cyl(S, M.bark, 0.13, 0.25, h * 0.6, x, h * 0.3, z, 0, 0, 10);
    for (let i = 0; i < 4; i++) {
      const a = i * 1.7;
      tube(S, M.bark, [[x, h * 0.42 + i * 0.25, z], [x + Math.cos(a) * 1.1, h * 0.65 + i * 0.2, z + Math.sin(a) * 1.1]], 0.06);
    }
    foliage(x, h * 0.74, z, h * 0.32, h * 0.27, 650, 0.75);
    solid(x, z, 0.45, 0.45, 3, 0);
  }

  /* ── rear fence, dumpster enclosure, bulk oxygen cage ── */
  for (let x = -24; x <= 24; x += 0.22) box(S, M.trim, 0.04, 1.6, 0.04, x, 0.88, -20);
  for (let x = -24; x <= 24; x += 2.4) { box(S, M.trim, 0.11, 1.85, 0.11, x, 0.92, -20); sphere(S, M.trim, 0.075, x, 1.89, -20); }
  for (const y of [0.3, 1.5]) box(S, M.trim, 48, 0.06, 0.06, 0, y, -20);
  collide(-24, 0, -20.1, 24, 1.85, -19.9);
  for (const [x, z, w, d] of [[11, -14.2, 4.4, 0.25], [8.9, -12.8, 0.25, 2.6], [13.1, -12.8, 0.25, 2.6]]) {
    box(S, M.stone, w, 1.8, d, x, 0.9, z); box(S, M.canopy, w + 0.08, 0.08, d + 0.08, x, 1.84, z);
    solid(x, z, w, d, 1.85, 0);
  }
  rbox(S, M.green, 2.2, 1.15, 1.4, 11, 0.75, -13.1, 0.05);
  for (const x of [10.45, 11.55]) rbox(S, M.black, 1.08, 0.07, 1.48, x, 1.37, -13.1, 0.02);
  for (const x of [10.1, 11.9]) for (const z of [-13.6, -12.6]) cyl(S, M.rubber, 0.09, 0.09, 0.1, x, 0.1, z, 0, Math.PI / 2);
  solid(11, -13.1, 2.2, 1.4, 1.4, 0);
  cyl(S, M.white, 0.55, 0.55, 2.2, -12, 1.35, -11.6); sphere(S, M.white, 0.55, -12, 2.45, -11.6);
  for (let x = -13.2; x <= -10.8; x += 0.2) for (const z of [-12.6, -10.6]) box(S, M.steel, 0.025, 1.8, 0.025, x, 0.9, z);
  for (let z = -12.6; z <= -10.6; z += 0.2) for (const x of [-13.2, -10.8]) box(S, M.steel, 0.025, 1.8, 0.025, x, 0.9, z);
  collide(-13.2, 0, -12.6, -10.8, 1.8, -10.6);
  for (let i = 0; i < 3; i++) pickable('crate', 8 - i * 0.7, FLOOR, -9, g => {
    rbox(g, M.wood, 0.56, 0.5, 0.56, 0, 0.25, 0);
    for (const s of [-0.29, 0.29]) { box(g, M.trim, 0.02, 0.06, 0.58, s, 0.42, 0); box(g, M.trim, 0.58, 0.06, 0.02, 0, 0.1, s); }
  }, i * 0.2, 8);
  pickable('barrel', 6.6, FLOOR, -9, g => {
    cyl(g, M.blue, 0.3, 0.3, 0.9, 0, 0.45, 0);
    for (const y of [0.05, 0.3, 0.62, 0.88]) add(g, new THREE.TorusGeometry(0.305, 0.015, 8, 28), M.steel, 0, y, 0, Math.PI / 2);
  }, 0, 15);

  /* ═════════════════════════════ AMBULANCE ═════════════════════════════ */
  const amb = group(13.7, 0.02, 12.6);       // nose points +X
  const profile = (pts, depth, mat, bevel = 0.05) => {
    const sh = new THREE.Shape(pts.map(p => new THREE.Vector2(...p)));
    const geo = new THREE.ExtrudeGeometry(sh, { depth, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2 });
    geo.translate(0, 0, -depth / 2); return add(amb, geo, mat, 0, 0, 0);
  };
  rbox(amb, M.white, 3.7, 2.1, 2.25, -1.15, 1.78, 0, 0.12);
  profile([[0.75, 0.65], [3.0, 0.65], [3.0, 1.28], [2.35, 1.48], [1.85, 2.3], [0.75, 2.3]], 1.95, M.white, 0.08);
  profile([[1.0, 1.5], [2.14, 1.5], [1.76, 2.14], [1.0, 2.14]], 2.13, M.darkGlass, 0.01);
  const ws = box(amb, M.darkGlass, 0.02, 0.82, 1.75, 2.18, 1.92, 0); ws.rotation.z = 0.55;
  box(amb, M.black, 5.6, 0.22, 1.9, 0.05, 0.66, 0);
  rbox(amb, M.chrome, 0.22, 0.28, 2.15, 3.1, 0.68, 0, 0.06);
  rbox(amb, M.black, 0.35, 0.12, 2.2, -3.1, 0.55, 0, 0.03);
  for (let i = 0; i < 4; i++) box(amb, M.black, 0.02, 0.035, 0.95, 3.09, 0.9 + i * 0.08, 0);
  for (const s of [-1, 1]) {
    rbox(amb, M.lampOut, 0.06, 0.15, 0.3, 3.08, 1.08, s * 0.75);
    rbox(amb, M.red, 0.06, 0.3, 0.16, -3.02, 1.15, s * 0.95);
    box(amb, M.red, 3.6, 0.3, 0.015, -1.15, 1.3, s * 1.133);
    box(amb, M.red, 1.55, 0.16, 0.015, 1.65, 1.25, s * 1.06);
    box(amb, M.blue, 3.6, 0.07, 0.016, -1.15, 1.06, s * 1.133);
    plane(amb, textDecal('AMBULANCE', '#b51f27'), 2.3, 0.29, -1.45, 1.8, s * 1.145, s > 0 ? 0 : Math.PI);
    plane(amb, textDecal('✚', '#b51f27', 256, 256), 0.55, 0.55, 0.15, 2.25, s * 1.145, s > 0 ? 0 : Math.PI);
    for (const x of [-2.75, -0.55]) box(amb, M.alum, 0.025, 1.55, 0.015, x, 1.65, s * 1.132);
    box(amb, M.black, 0.1, 0.35, 0.18, 2.15, 1.65, s * 1.22);
    box(amb, M.black, 0.04, 0.04, 0.2, 2.15, 1.55, s * 1.1);
    for (const x of [-1.85, 2.15]) {
      cyl(amb, M.rubber, 0.46, 0.46, 0.36, x, 0.46, s * 1.0, Math.PI / 2, 0, 28);
      cyl(amb, M.chrome, 0.27, 0.27, 0.38, x, 0.46, s * 1.0, Math.PI / 2, 0, 24);
      cyl(amb, M.steel, 0.09, 0.09, 0.42, x, 0.46, s * 1.0, Math.PI / 2);
      add(amb, new THREE.TorusGeometry(0.52, 0.055, 8, 24, Math.PI), M.black, x, 0.47, s * 1.14);
    }
    box(amb, M.darkGlass, 0.02, 0.5, 0.65, -3.012, 2.15, s * 0.48);
    box(amb, M.chrome, 0.04, 0.05, 0.2, -3.02, 1.55, s * 0.18);
    for (const x of [-2.6, -1.15, 0.3]) {
      const mat = x === -1.15 ? M.beaconW : M.beaconR;
      rbox(amb, mat, 0.3, 0.12, 0.06, x, 2.68, s * 1.13, 0.02);
    }
  }
  box(amb, M.alum, 0.015, 1.9, 0.02, -3.012, 1.75, 0);
  rbox(amb, M.beaconR, 0.25, 0.13, 0.65, 1.35, 2.46, -0.45);
  rbox(amb, M.beaconW, 0.25, 0.13, 0.25, 1.35, 2.46, 0);
  rbox(amb, M.beaconR, 0.25, 0.13, 0.65, 1.35, 2.46, 0.45);
  solid(13.7, 12.6, 6.4, 2.4, 2.8, 0);
  const beacon = new THREE.PointLight(0xff2222, 0, 9, 1.8); beacon.position.set(15, 3, 12.6);
  lights.exterior.add(beacon); beacons.push(beacon);

  /* ═════════════════════ MERGE STATIC GEOMETRY ═════════════════════ */
  S.updateMatrixWorld(true);
  const buckets = new Map();
  S.traverse(o => {
    if (!o.isMesh) return;
    const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    g.applyMatrix4(o.matrixWorld);
    if (o.material.userData.worldUV) worldUV(g);
    const key = o.material.uuid + o.castShadow;
    if (!buckets.has(key)) buckets.set(key, { mat: o.material, cast: o.castShadow, list: [] });
    buckets.get(key).list.push(g);
  });
  for (const { mat, cast, list } of buckets.values()) {
    const m = new THREE.Mesh(mergeGeometries(list, false), mat);
    m.castShadow = cast; m.receiveShadow = true; root.add(m);
    list.forEach(g => g.dispose());
  }

  /* ═════════════════════════════ API ═════════════════════════════ */
  root.add(lights.interior, lights.exterior);
  if (position) root.position.copy(position);
  root.rotation.y = rotationY;
  scene.add(root);

  // Call after moving the building. Use 90° rotation steps to keep AABBs exact.
  function refreshColliders() {
    root.updateMatrixWorld(true);
    localBoxes.forEach((b, i) => colliders[i].copy(b).applyMatrix4(root.matrixWorld));
  }
  function setDoorBox(d, box6, i) {
    localBoxes[i].min.set(box6[0], box6[1], box6[2]); localBoxes[i].max.set(box6[3], box6[4], box6[5]);
    colliders[i].copy(localBoxes[i]).applyMatrix4(root.matrixWorld);
  }
  refreshColliders();

  const ray = new THREE.Raycaster(); ray.far = 3.2;
  const centre = new THREE.Vector2();
  function interact(camera) {
    ray.setFromCamera(centre, camera);
    let o = ray.intersectObject(root, true)[0]?.object;
    while (o && o.userData.interactive !== 'door') o = o.parent;
    if (!o) return false;
    o.userData.door.toggle(); return true;
  }

  let night = 0, time = 0;
  function setTimeOfDay(hour) {
    const day = THREE.MathUtils.clamp(Math.sin((hour - 6) / 12 * Math.PI) * 2.5, 0, 1);
    night = 1 - day;
    lights.interior.children.forEach(l => { l.intensity = l.userData.base * (0.45 + 0.55 * night); });
    lights.exterior.children.forEach(l => { if (l.userData.base) l.intensity = l.userData.base * night; });
    M.lampOut.emissiveIntensity = 0.05 + 3 * night;
    M.lampIn.emissiveIntensity = 0.9 + night;
    signFace.emissiveIntensity = night * 0.9;
  }

  function update(dt) {
    time += dt;
    for (const d of doors) {
      const goal = d.open ? 1 : 0;
      if (d.t === goal) continue;
      d.t = THREE.MathUtils.clamp(d.t + (d.open ? dt : -dt) * 1.6, 0, 1);
      d.apply(d.t * d.t * (3 - 2 * d.t));
      if (d.t === 1 && d.openBox) setDoorBox(d, d.openBox, d.ids[0]);
      if (d.t === 0) d.ids.forEach((id, k) => setDoorBox(d, d.closedBoxes[k], id));
    }
    const flash = Math.sin(time * 11) > 0;
    M.beaconR.emissiveIntensity = flash ? 2.5 : 0.15;
    M.beaconW.emissiveIntensity = flash ? 0.15 : 2;
    beacons.forEach(l => { l.intensity = flash ? 3 + 20 * night : 0; });
  }
  setTimeOfDay(13);

  return { group: root, colliders, walkables, doors, pickables, lights, materials: M,
           update, interact, setTimeOfDay, refreshColliders };
}