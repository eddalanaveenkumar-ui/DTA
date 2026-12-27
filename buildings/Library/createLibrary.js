import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/* ============================================================
   PUBLIC LIBRARY  -  origin (0,0,0) = ground, building centre
   Front faces +Z.  Units = metres.  Footprint ~41 x 16 m.
   ============================================================ */

const T = 0.3;          // exterior wall thickness
const F1 = 0.05;        // ground finished floor
const F2 = 4.2;         // upper finished floor
const ROOF = 8.4;       // wing roof deck
const ATR = 11.6;       // atrium roof

/* ---------------- deterministic random ---------------- */
let seed = 1337;
const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
const rr = (a, b) => a + rnd() * (b - a);
const pick = a => a[Math.floor(rnd() * a.length)];

/* ================= PROCEDURAL PBR TEXTURES ================= */
function canvas(s) { const c = document.createElement('canvas'); c.width = c.height = s; return c; }

function speckle(ctx, s, n, alpha, size = 2) {
  for (let i = 0; i < n; i++) {
    const v = rnd() > 0.5 ? 255 : 0;
    ctx.fillStyle = `rgba(${v},${v},${v},${rnd() * alpha})`;
    ctx.fillRect(rnd() * s, rnd() * s, rr(1, size), rr(1, size));
  }
}

function normalFromHeight(src, strength) {
  const s = src.width, h = src.getContext('2d').getImageData(0, 0, s, s).data;
  const out = canvas(s), ctx = out.getContext('2d'), img = ctx.createImageData(s, s);
  const at = (x, y) => h[(((y + s) % s) * s + ((x + s) % s)) * 4] / 255;
  for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
    const dx = (at(x - 1, y) - at(x + 1, y)) * strength;
    const dy = (at(x, y + 1) - at(x, y - 1)) * strength;
    const l = Math.hypot(dx, dy, 1), i = (y * s + x) * 4;
    img.data[i] = (dx / l * 0.5 + 0.5) * 255;
    img.data[i + 1] = (dy / l * 0.5 + 0.5) * 255;
    img.data[i + 2] = (1 / l * 0.5 + 0.5) * 255;
    img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return out;
}

/** draw(color, height, rough, metal, size); tw/th = real-world tile size in metres */
function pbr(size, tw, th, draw, { bump = 2, metal = false, ...params } = {}) {
  const cs = [0, 1, 2, 3].map(() => canvas(size));
  const [c, h, r, m] = cs.map(k => k.getContext('2d', { willReadFrequently: true }));
  h.fillStyle = '#808080'; h.fillRect(0, 0, size, size);
  r.fillStyle = '#d0d0d0'; r.fillRect(0, 0, size, size);
  m.fillStyle = '#000'; m.fillRect(0, 0, size, size);
  draw(c, h, r, m, size);
  const tex = (cv, srgb) => {
    const t = new THREE.CanvasTexture(cv);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(1 / tw, 1 / th);
    t.anisotropy = 8;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  return new THREE.MeshStandardMaterial({
    map: tex(cs[0], true),
    normalMap: tex(normalFromHeight(cs[1], bump)),
    roughnessMap: tex(cs[2]), roughness: 1,
    metalnessMap: metal ? tex(cs[3]) : null, metalness: metal ? 1 : 0,
    ...params
  });
}

function flat(color, roughness = 0.8, metalness = 0, extra = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });
}

function masonry(size, cols, rows, gap, mortar, palette, rough) {
  return (c, h, r) => {
    c.fillStyle = mortar; c.fillRect(0, 0, size, size);
    h.fillStyle = '#303030'; h.fillRect(0, 0, size, size);
    r.fillStyle = '#f0f0f0'; r.fillRect(0, 0, size, size);
    const bw = size / cols, bh = size / rows;
    for (let y = 0; y < rows; y++) {
      const off = (y % 2) * bw / 2;
      for (let x = -1; x <= cols; x++) {
        const px = x * bw + off + gap / 2, py = y * bh + gap / 2;
        // same colour for wrapped bricks keeps the tile seamless
        const idx = ((x + cols) % cols) * 31 + y * 17;
        c.fillStyle = palette[(idx * 7 + (idx >> 2)) % palette.length];
        c.fillRect(px, py, bw - gap, bh - gap);
        h.fillStyle = `hsl(0,0%,${66 + (idx % 5) * 3}%)`; h.fillRect(px, py, bw - gap, bh - gap);
        r.fillStyle = rough; r.fillRect(px, py, bw - gap, bh - gap);
      }
    }
    speckle(c, size, 26000, 0.16, 4); speckle(h, size, 18000, 0.25, 4);
    for (let i = 0; i < 25; i++) { // weather streaks
      c.fillStyle = `rgba(40,25,20,${rr(0.02, 0.07)})`;
      c.fillRect(rnd() * size, rnd() * size, rr(3, 18), rr(40, 220));
    }
  };
}

function grain(base, n = 30000, a = 0.12, rough = '#d8d8d8') {
  return (c, h, r, m, s) => {
    c.fillStyle = base; c.fillRect(0, 0, s, s);
    r.fillStyle = rough; r.fillRect(0, 0, s, s);
    speckle(c, s, n, a, 3); speckle(h, s, n, 0.4, 3); speckle(r, s, n / 3, 0.2, 4);
  };
}

function jointed(base, div, joint) {
  return (c, h, r, m, s) => {
    grain(base, 24000, 0.1)(c, h, r, m, s);
    for (let i = 0; i < div; i++) {
      const p = i * s / div;
      c.fillStyle = joint; c.fillRect(p, 0, 3, s); c.fillRect(0, p, s, 3);
      h.fillStyle = '#202020'; h.fillRect(p, 0, 3, s); h.fillRect(0, p, s, 3);
    }
  };
}

function leafTexture(colors) {
  const c = canvas(256), g = c.getContext('2d');
  for (let i = 0; i < 90; i++) {
    g.save();
    const a = rnd() * 6.28, d = Math.sqrt(rnd()) * 100;
    g.translate(128 + Math.cos(a) * d, 128 + Math.sin(a) * d);
    g.rotate(rnd() * 6.28);
    g.fillStyle = pick(colors);
    g.beginPath(); g.ellipse(0, 0, rr(14, 24), rr(7, 11), 0, 0, 6.29); g.fill();
    g.strokeStyle = 'rgba(220,235,160,.35)';
    g.beginPath(); g.moveTo(-16, 0); g.lineTo(16, 0); g.stroke();
    g.restore();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

function textTexture(text, color = '#f4f1e8', w = 1024, h = 192) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d');
  let px = h * 0.65;
  do { g.font = `600 ${px}px Arial, sans-serif`; px -= 4; } while (g.measureText(text).width > w * 0.95);
  g.fillStyle = color; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, w / 2, h / 2);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}

function makeMaterials() {
  const leafMat = cols => new THREE.MeshStandardMaterial({
    map: leafTexture(cols), alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.75 });
  return {
    brick: pbr(1024, 1.8, 1.2, masonry(1024, 8, 16, 9, '#b9aa9a',
      ['#94482f', '#a0533a', '#8a402c', '#a85d40', '#7d3a29', '#9b4c33'], '#d8d8d8'), { bump: 3 }),
    stone: pbr(1024, 2.4, 1.2, masonry(1024, 4, 4, 10, '#8f897d',
      ['#c6bca8', '#b9ae99', '#cfc6b2', '#aea491'], '#cccccc'), { bump: 3 }),
    trim: pbr(512, 1.5, 1.5, grain('#d5d0c4'), { bump: 1 }),
    concrete: pbr(1024, 3, 3, jointed('#c4beb1', 2, '#8d877c'), { bump: 2 }),
    paver: pbr(512, 1.2, 1.2, jointed('#aaa294', 4, '#77716a')),
    asphalt: pbr(512, 3, 3, grain('#4b4c4e', 60000, 0.3, '#e8e8e8'), { bump: 3 }),
    grass: pbr(512, 3, 3, grain('#56713a', 50000, 0.3, '#f0f0f0'), { bump: 3 }),
    mulch: pbr(512, 1.5, 1.5, grain('#4d3425', 40000, 0.45), { bump: 5 }),
    roof: pbr(512, 4, 4, jointed('#8f9091', 2, '#737475')),
    aluminum: pbr(512, 1.2, 1.2, (c, h, r, m, s) => {
      c.fillStyle = '#c5c9ca'; c.fillRect(0, 0, s, s);
      r.fillStyle = '#707070'; r.fillRect(0, 0, s, s);
      m.fillStyle = '#b0b0b0'; m.fillRect(0, 0, s, s);
      for (let y = 0; y < s; y += 2) { c.fillStyle = `rgba(255,255,255,${rnd() * 0.15})`; c.fillRect(0, y, s, 1); }
    }, { metal: true, bump: 0.5 }),
    bronze: flat('#3b3e40', 0.45, 0.7),
    steel: flat('#8d9295', 0.35, 0.85),
    plaster: pbr(512, 2, 2, grain('#e8e3d8', 15000, 0.05), { bump: 0.8 }),
    ceiling: pbr(512, 1.2, 1.2, jointed('#ecebe6', 2, '#b8b7b2')),
    terrazzo: pbr(512, 2, 2, jointed('#bdb6a8', 2, '#8a857b'), { roughness: 0.45 }),
    carpet: pbr(512, 1.5, 1.5, grain('#53616b', 60000, 0.25, '#ffffff'), { bump: 2 }),
    wood: pbr(512, 1.6, 1.6, (c, h, r, m, s) => {
      for (let i = 0; i < 8; i++) {
        c.fillStyle = pick(['#9a6a3e', '#a87647', '#8d5f37']); c.fillRect(0, i * s / 8, s, s / 8);
        for (let k = 0; k < 40; k++) { c.fillStyle = `rgba(60,30,10,${rr(0.05, 0.2)})`; c.fillRect(rnd() * s, i * s / 8 + rnd() * s / 8, rr(30, 200), 1); }
        h.fillStyle = '#333'; h.fillRect(0, i * s / 8, s, 2);
      }
      r.fillStyle = '#808080'; r.fillRect(0, 0, s, s);
    }),
    fabricRed: flat('#9d4436', 0.95), fabricTeal: flat('#2f6f73', 0.95), fabricGold: flat('#c99a35', 0.95),
    white: flat('#eeeae0', 0.6), black: flat('#17191b', 0.5, 0.2),
    red: flat('#b3231c', 0.4, 0.2), orange: flat('#e8661a', 0.6),
    bark: pbr(256, 0.5, 0.5, grain('#5b4636', 9000, 0.5), { bump: 5 }),
    rock: flat('#8e8a82', 0.95, 0, { flatShading: true }),
    glass: new THREE.MeshPhysicalMaterial({
      color: '#a9c9d4', roughness: 0.04, metalness: 0.1, transparent: true,
      opacity: 0.26, clearcoat: 1, side: THREE.DoubleSide, depthWrite: false, envMapIntensity: 1.8 }),
    lampInt: flat('#ffffff', 0.5, 0, { emissive: '#fff2d8', emissiveIntensity: 1 }),
    lampExt: flat('#fff6e0', 0.5, 0, { emissive: '#ffd595', emissiveIntensity: 0 }),
    screen: flat('#10202c', 0.2, 0, { emissive: '#5aa9e6', emissiveIntensity: 0.8 }),
    leaf: leafMat(['#3f6b2a', '#55822f', '#6b9438', '#34591f']),
    leafLight: leafMat(['#7a9a3c', '#98b04a', '#5f8434']),
    flower: leafMat(['#c9a0d8', '#8e6bb8', '#e8d24a', '#4f7a30', '#4f7a30'])
  };
}

/* ======================== BUILDING ======================== */
export function createBuilding(scene, materials = {}, options = {}) {
  seed = 1337;
  const { signText = 'PUBLIC LIBRARY', position = new THREE.Vector3(), rotationY = 0, site = true } = options;
  const M = { ...makeMaterials(), ...materials };
  const group = new THREE.Group(); group.name = 'PublicLibrary';
  const colliders = [], walkables = [], doors = [], pickables = [];
  const lights = { interior: new THREE.Group(), exterior: new THREE.Group() };
  group.add(lights.interior, lights.exterior);

  /* ---------- geometry batching (1 draw call per material) ---------- */
  const buckets = new Map();
  const push = (mat, geo) => {
    if (geo.index) geo = geo.toNonIndexed();
    if (!buckets.has(mat)) buckets.set(mat, []);
    buckets.get(mat).push(geo);
  };
  function worldUV(g) {
    const p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv;
    for (let i = 0; i < p.count; i++) {
      const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
      if (ay >= ax && ay >= az) uv.setXY(i, p.getX(i), p.getZ(i));
      else if (ax >= az) uv.setXY(i, p.getZ(i), p.getY(i));
      else uv.setXY(i, p.getX(i), p.getY(i));
    }
  }
  function boxGeo(x, y, z, w, h, d, r = 0, ry = 0) {
    r = Math.min(r, w / 2.2, h / 2.2, d / 2.2);
    const g = r > 0 ? new RoundedBoxGeometry(w, h, d, 2, r) : new THREE.BoxGeometry(w, h, d);
    g.translate(x, y, z); worldUV(g);
    if (ry) { g.translate(-x, -y, -z); g.rotateY(ry); g.translate(x, y, z); }
    return g;
  }
  const box = (mat, x, y, z, w, h, d, r = 0, ry = 0) => push(mat, boxGeo(x, y, z, w, h, d, r, ry));
  const col = (x0, y0, z0, x1, y1, z1) => {
    const b = new THREE.Box3(new THREE.Vector3(x0, y0, z0), new THREE.Vector3(x1, y1, z1));
    colliders.push(b); return b;
  };
  const solid = (mat, x, y, z, w, h, d, r = 0) => {
    box(mat, x, y, z, w, h, d, r);
    col(x - w / 2, y - h / 2, z - d / 2, x + w / 2, y + h / 2, z + d / 2);
  };
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  function cyl(mat, a, b, r1, r2 = r1, seg = 10) {
    const dir = b.clone().sub(a), g = new THREE.CylinderGeometry(r2, r1, dir.length(), seg);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), dir.normalize()));
    g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
    push(mat, g);
  }
  function floor(mat, x0, x1, z0, z1, top, th = 0.1) {
    const m = new THREE.Mesh(boxGeo((x0 + x1) / 2, top - th / 2, (z0 + z1) / 2, x1 - x0, th, z1 - z0), mat);
    m.receiveShadow = true; m.userData.walkable = true;
    group.add(m); walkables.push(m); return m;
  }

  /* ================= WALL SYSTEM WITH OPENINGS ================= */
  function wall({ axis, at, from, to, y0, y1, out = 0, ext = M.brick, inner = M.plaster,
                  base = 0, openings = [], frame = M.bronze }) {
    // place a box in wall space: u = along wall, off = perpendicular
    const P = (mat, u, y, off, lu, lh, lt, r = 0) => axis === 'x'
      ? box(mat, u, y, at + off, lu, lh, lt, r)
      : box(mat, at + off, y, u, lt, lh, lu, r);
    const C = (a, b, c, d, t = T) => axis === 'x'
      ? col(a, c, at - t / 2, b, d, at + t / 2)
      : col(at - t / 2, c, a, at + t / 2, d, b);

    const us = [from, to], ys = [y0, y1];
    openings.forEach(o => { us.push(o.a, o.b); ys.push(o.y0, o.y1); });
    if (base) ys.push(base);
    const clean = (arr, lo, hi) => [...new Set(arr.filter(v => v >= lo && v <= hi))].sort((a, b) => a - b);
    const U = clean(us, from, to), Y = clean(ys, y0, y1);

    for (let i = 0; i < U.length - 1; i++) for (let j = 0; j < Y.length - 1; j++) {
      const a = U[i], b = U[i + 1], c = Y[j], d = Y[j + 1], um = (a + b) / 2, ym = (c + d) / 2;
      if (openings.some(o => um > o.a && um < o.b && ym > o.y0 && ym < o.y1)) continue;
      if (out) {
        const low = base && ym < base;
        P(low ? M.stone : ext, um, ym, out * (T / 4 + (low ? 0.03 : 0)), b - a, d - c, T / 2 + (low ? 0.06 : 0));
        P(inner, um, ym, -out * T / 4, b - a, d - c, T / 2);
        if (c === y0) { // baseboards at both storeys
          P(M.wood, um, F1 + 0.07, -out * (T / 2 + 0.015), b - a, 0.14, 0.03);
          if (y1 > F2 + 1) P(M.wood, um, F2 + 0.07, -out * (T / 2 + 0.015), b - a, 0.14, 0.03);
        }
      } else P(inner, um, ym, 0, b - a, d - c, T);
      C(a, b, c, d);
    }
    if (base && out) { // limestone water table cap, skipping openings
      let s = from;
      [...openings.filter(o => o.y0 < base).sort((p, q) => p.a - q.a), { a: to, b: to }].forEach(o => {
        if (o.a - s > 0.05) P(M.trim, (s + o.a) / 2, base, out * (T / 2 + 0.04), o.a - s, 0.1, 0.14, 0.02);
        s = Math.max(s, o.b);
      });
    }

    for (const o of openings) {
      const w = o.b - o.a, h = o.y1 - o.y0, um = (o.a + o.b) / 2, ym = (o.y0 + o.y1) / 2;
      const fm = o.frame || frame, side = out || 1;
      const rim = (mat, t, depth, off) => {
        P(mat, o.a + t / 2, ym, off, t, h, depth, 0.01);
        P(mat, o.b - t / 2, ym, off, t, h, depth, 0.01);
        P(mat, um, o.y1 - t / 2, off, w - 2 * t, t, depth, 0.01);
      };
      if (o.type === 'open') { rim(M.wood, 0.08, T + 0.06, 0); continue; }
      if (o.type === 'door') { rim(fm, 0.07, T + 0.08, 0); continue; }
      rim(fm, 0.07, 0.14, side * 0.02);
      P(fm, um, o.y0 + 0.035, side * 0.02, w - 0.14, 0.07, 0.14, 0.01);
      P(M.glass, um, ym, side * 0.02, w - 0.1, h - 0.1, 0.02);
      C(o.a, o.b, o.y0, o.y1, 0.1);
      if (o.type === 'curtain') {
        const n = Math.max(1, Math.round(w / 1.25));
        for (let k = 1; k < n; k++) P(fm, o.a + k * w / n, ym, side * 0.07, 0.06, h, 0.18, 0.008);
        [1.05, 3.0, 3.85, 4.4, 5.25, 7.3, 8.4, 10.2].forEach(y => {
          if (y > o.y0 + 0.2 && y < o.y1 - 0.2) P(fm, um, y, side * 0.06, w, 0.06, 0.15, 0.008);
        });
        if (o.spandrel && o.y0 < 3.85 && o.y1 > 4.4) P(M.aluminum, um, 4.125, side * 0.02, w - 0.1, 0.5, 0.1);
      } else {
        P(fm, um, ym, side * 0.05, 0.05, h - 0.1, 0.08);
        P(fm, um, o.y0 + h * 0.7, side * 0.05, w - 0.1, 0.05, 0.08);
        if (out) {
          P(M.trim, um, o.y0 - 0.06, out * (T / 2 + 0.05), w + 0.2, 0.12, 0.18, 0.025); // sill
          P(M.trim, um, o.y1 + 0.11, out * (T / 2 + 0.01), w + 0.16, 0.22, 0.08, 0.015); // lintel
          P(M.wood, um, o.y0 + 0.02, -out * (T / 2 + 0.04), w, 0.04, 0.14, 0.01); // stool
        }
      }
    }
  }
  const win = (c, w, y0, y1, type = 'window', extra = {}) => ({ a: c - w / 2, b: c + w / 2, y0, y1, type, ...extra });
  const rows = (centres, w) => centres.flatMap(c => [win(c, w, 1.25, 3.25), win(c, w, 5.1, 7.35)]);
  const corner = (x, z, top, mat = M.brick) => {
    solid(mat, x, top / 2, z, T, top, T);
    solid(M.stone, x, 0.55, z, T + 0.12, 1.1, T + 0.12, 0.02);
  };

  /* ================= FLOORS / CEILINGS / ROOFS ================= */
  floor(M.carpet, -19.85, -5.5, -7.85, 7.85, F1);
  floor(M.terrazzo, -5.5, 5.5, -7.85, 6.95, F1);
  floor(M.wood, 5.5, 20.85, -7.85, 5.85, F1);
  floor(M.terrazzo, -1.7, 1.7, 6.95, 7.2, F1);
  floor(M.carpet, -19.85, -5.45, -7.85, 7.85, F2, 0.25);
  floor(M.carpet, 5.45, 20.85, -7.85, 5.85, F2, 0.25);
  const ceil = (x0, x1, z0, z1, y) => box(M.ceiling, (x0 + x1) / 2, y, (z0 + z1) / 2, x1 - x0, 0.04, z1 - z0);
  ceil(-19.85, -5.65, -7.85, 7.85, 3.9); ceil(5.65, 20.85, -7.85, 5.85, 3.9);
  ceil(-19.85, -5.65, -7.85, 7.85, 8.15); ceil(5.65, 20.85, -7.85, 5.85, 8.15);

  function roofDeck(x0, x1, z0, z1, skipX) {
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, w = x1 - x0, d = z1 - z0;
    box(M.roof, cx, ROOF - 0.1, cz, w, 0.2, d);
    const edge = (x, z, ww, dd) => {
      box(M.brick, x, ROOF + 0.4, z, ww, 0.8, dd);
      box(M.trim, x, ROOF + 0.86, z, ww + 0.16, 0.14, dd + 0.16, 0.03);
      box(M.trim, x, ROOF - 0.12, z, ww + 0.08, 0.16, dd + 0.08, 0.02);
    };
    edge(cx, z1, w, T); edge(cx, z0, w, T);
    edge(skipX > cx ? x0 : x1, cz, T, d);
  }
  roofDeck(-20, -5.5, -8, 8, -5.5);
  roofDeck(5.5, 21, -8, 6, 5.5);

  /* ===================== EXTERIOR WALLS ===================== */
  const WT = ROOF;
  // LEFT WING
  wall({ axis: 'x', at: 8, from: -19.85, to: -5.65, y0: 0, y1: WT, out: 1, base: 0.75, openings: [
    ...rows([-18.7], 1.3),
    win(-13.5, 8.2, 0.35, 7.85, 'curtain', { spandrel: true, frame: M.aluminum }),
    win(-7.6, 1.5, 1.25, 3.25), win(-7.6, 1.5, 4.9, 6.4)
  ] });
  wall({ axis: 'z', at: -20, from: -7.85, to: 7.85, y0: 0, y1: WT, out: -1, base: 0.75, openings: [
    ...rows([-5.5, -2.5, 0.5], 1.6),
    win(5.2, 4.2, 0.75, 7.6, 'curtain', { spandrel: true, frame: M.aluminum })
  ] });
  wall({ axis: 'x', at: -8, from: -19.85, to: -5.65, y0: 0, y1: WT, out: -1, base: 0.75, openings: [
    ...rows([-17.5, -14, -11], 1.6), { a: -8.6, b: -7.4, y0: F1, y1: 2.5, type: 'door' }
  ] });
  // RIGHT WING
  wall({ axis: 'x', at: 6, from: 5.65, to: 20.85, y0: 0, y1: WT, out: 1, base: 1.15,
         openings: rows([7.5, 10.4, 13.3, 16.2, 19.1], 1.8) });
  wall({ axis: 'z', at: 21, from: -7.85, to: 5.85, y0: 0, y1: WT, out: 1, base: 1.15, openings: [
    ...rows([-5.2, 3.4], 1.8), { a: -0.6, b: 0.6, y0: F1, y1: 2.5, type: 'door' }, win(0, 1.6, 5.1, 7.35)
  ] });
  wall({ axis: 'x', at: -8, from: 5.65, to: 20.85, y0: 0, y1: WT, out: -1, base: 1.15,
         openings: rows([8, 11.5, 15, 18.5], 1.8) });
  [[-20, 8], [-20, -8], [21, 6], [21, -8]].forEach(([x, z]) => corner(x, z, WT + 0.8));
  [[-5.5, 8], [-5.5, -8], [5.5, -8]].forEach(([x, z]) => corner(x, z, WT + 0.8));
  corner(5.5, 6, WT + 0.8);

  // ATRIUM front: stone plinth, full height glazing, sliding door gap
  const glazed = (a, b, y0, y1) => ({ a, b, y0, y1, type: 'curtain', frame: M.aluminum });
  wall({ axis: 'x', at: 7, from: -5.35, to: 5.35, y0: 0, y1: ATR, out: 1, ext: M.aluminum, inner: M.aluminum, openings: [
    glazed(-5.25, -1.85, 0.45, 11.25), glazed(1.85, 5.25, 0.45, 11.25),
    { a: -1.7, b: 1.7, y0: F1, y1: 2.95, type: 'door', frame: M.aluminum },
    glazed(-1.7, 1.7, 4.45, 11.25)
  ] });
  [-5.5, 5.5].forEach(x => solid(M.aluminum, x, ATR / 2, 7, 0.34, ATR, 0.34, 0.04));
  // atrium exterior returns
  wall({ axis: 'z', at: 5.5, from: 6.15, to: 6.83, y0: 0, y1: ATR, out: 1, ext: M.aluminum });
  wall({ axis: 'z', at: -5.5, from: 7.17, to: 7.85, y0: 0, y1: ROOF, out: 1 });
  // shared walls (two storeys) with openings to wings and bridge
  for (const x of [-5.5, 5.5]) {
    wall({ axis: 'z', at: x, from: -7.85, to: x < 0 ? 6.83 : 5.85, y0: 0, y1: ROOF, openings: [
      { a: -3.0, b: 3.6, y0: F1, y1: 3.4, type: 'open' },
      { a: -5.75, b: -3.65, y0: F2, y1: 6.9, type: 'open' },
      win(1, 3.6, 5.1, 7.3)
    ] });
    // clerestory above the wing roofs
    wall({ axis: 'z', at: x, from: -7.85, to: 6.83, y0: ROOF, y1: ATR, out: Math.sign(x), ext: M.aluminum,
           openings: [glazed(-7.6, 6.6, 9.0, 11.25)] });
  }
  wall({ axis: 'x', at: -8, from: -5.35, to: 5.35, y0: 0, y1: ATR, out: -1, openings: [
    win(-3, 2.4, 6, 10.4), win(0, 2.4, 6, 10.4), win(3, 2.4, 6, 10.4)
  ] });
  // oversailing atrium roof + fascia + soffit fins
  box(M.roof, 0, ATR + 0.12, -0.3, 12.4, 0.12, 16.6);
  box(M.aluminum, 0, ATR - 0.04, -0.3, 12.8, 0.24, 17, 0.05);
  box(M.trim, 0, ATR + 0.24, -0.3, 12.2, 0.14, 16.4, 0.03);
  for (let x = -5.6; x <= 5.6; x += 1.4) box(M.aluminum, x, ATR - 0.25, 7.6, 0.1, 0.18, 1.3, 0.02);

  // left glass bay projecting frame + thin overhang
  [-17.75, -9.25].forEach(x => solid(M.aluminum, x, 4.1, 8.35, 0.3, 8.2, 0.45, 0.04));
  box(M.aluminum, -13.5, 8.15, 8.45, 9.4, 0.32, 1.0, 0.06);
  box(M.aluminum, -13.5, 4.12, 8.3, 8.2, 0.14, 0.35, 0.03);

  /* ====================== ENTRY CANOPY ====================== */
  box(M.aluminum, 0, 3.55, 8.65, 9.4, 0.34, 3.3, 0.06);
  box(M.bronze, 0, 3.34, 8.65, 9.0, 0.08, 3.0);
  [-4.3, 4.3].forEach(x => {
    cyl(M.steel, V(x, 0, 10), V(x, 3.4, 10), 0.11);
    col(x - 0.12, 0, 9.88, x + 0.12, 3.4, 10.12);
    solid(M.stone, x, 0.45, 10, 0.55, 0.9, 0.55, 0.03);
  });
  [-3, -1, 1, 3].forEach(x => box(M.lampExt, x, 3.29, 8.8, 0.35, 0.03, 0.35));

  /* ====================== SIGNAGE ====================== */
  const sign = (text, w, h, x, y, z, bg) => {
    if (bg) box(M.bronze, x, y, z - 0.04, w + 0.3, h + 0.15, 0.06, 0.02);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({
      map: textTexture(text), transparent: true, roughness: 0.4, emissive: '#ffffff', emissiveIntensity: 0 }));
    m.material.emissiveMap = m.material.map;
    m.position.set(x, y, z); group.add(m); return m;
  };
  const signs = [
    sign(signText, 3.5, 0.66, -7.55, 7.45, 8.19, true),
    sign('LIBRARY ENTRANCE', 3.6, 0.3, 0, 3.55, 10.32, false)
  ];

  /* ====================== DOORS ====================== */
  function doorLeaf(w, h, glazedLeaf) {
    const g = new THREE.Group();
    const add = (mat, x, y, ww, hh, dd) => {
      const m = new THREE.Mesh(boxGeo(x, y, 0, ww, hh, dd, 0.012), mat);
      m.castShadow = mat !== M.glass; g.add(m);
    };
    if (glazedLeaf) {
      add(M.aluminum, -w / 2 + 0.05, h / 2, 0.1, h, 0.07); add(M.aluminum, w / 2 - 0.05, h / 2, 0.1, h, 0.07);
      add(M.aluminum, 0, h - 0.06, w - 0.2, 0.12, 0.07); add(M.aluminum, 0, 0.12, w - 0.2, 0.24, 0.07);
      add(M.glass, 0, h / 2 + 0.06, w - 0.2, h - 0.36, 0.02);
    } else {
      add(M.wood, 0, h / 2, w, h, 0.07);
      add(M.steel, w * 0.36, 1.05, 0.16, 0.05, 0.16);
    }
    return g;
  }
  function addDoor(root, apply, box3) {
    const door = { root, t: 0, target: 0, box: box3, closed: box3.clone(), apply };
    root.userData.interactive = 'door';
    root.userData.door = door;
    root.userData.toggle = () => { door.target = door.target ? 0 : 1; };
    group.add(root); doors.push(door);
  }
  { // main sliding pair
    const root = new THREE.Group(); root.position.set(0, F1, 6.78);
    const L = doorLeaf(1.68, 2.85, true), R = doorLeaf(1.68, 2.85, true);
    L.position.x = -0.84; R.position.x = 0.84; root.add(L, R);
    addDoor(root, t => { L.position.x = -0.84 - t * 1.6; R.position.x = 0.84 + t * 1.6; },
      col(-1.7, F1, 6.72, 1.7, 2.95, 7.05));
  }
  function swingDoor(x, y, z, w, ry, dir, box3) {
    const root = new THREE.Group(); root.position.set(x, y, z); root.rotation.y = ry;
    const leaf = doorLeaf(w, 2.4, false); leaf.position.x = w / 2; root.add(leaf);
    addDoor(root, t => { root.rotation.y = ry + dir * t * Math.PI * 0.52; }, box3);
  }
  swingDoor(-8.55, F1, -8, 1.1, 0, 1, col(-8.6, F1, -8.1, -7.4, 2.5, -7.9));
  swingDoor(21, F1, 0.55, 1.1, Math.PI / 2, -1, col(20.9, F1, -0.6, 21.1, 2.5, 0.6));

  /* =============== STAIR + BRIDGE + RAILINGS =============== */
  function rail(a, b, collide = true) {
    const len = a.distanceTo(b), n = Math.max(1, Math.ceil(len / 1.2));
    cyl(M.wood, a.clone().add(V(0, 1.05, 0)), b.clone().add(V(0, 1.05, 0)), 0.04);
    cyl(M.steel, a.clone().add(V(0, 0.55, 0)), b.clone().add(V(0, 0.55, 0)), 0.015);
    cyl(M.steel, a.clone().add(V(0, 0.2, 0)), b.clone().add(V(0, 0.2, 0)), 0.015);
    for (let i = 0; i <= n; i++) {
      const p = a.clone().lerp(b, i / n);
      cyl(M.steel, p, p.clone().add(V(0, 1.05, 0)), 0.025);
    }
    if (collide) col(Math.min(a.x, b.x) - 0.05, a.y, Math.min(a.z, b.z) - 0.05,
                     Math.max(a.x, b.x) + 0.05, a.y + 1.1, Math.max(a.z, b.z) + 0.05);
  }
  const N = 24, sx = -4, ex = 3.6, run = (ex - sx) / N, rise = (F2 - F1) / N;
  for (let i = 0; i < N; i++) {
    const x = sx + i * run, top = F1 + (i + 1) * rise;
    floor(M.wood, x, x + run + 0.02, -7.85, -5.8, top, 0.22);
    box(M.black, x + 0.03, top + 0.006, -6.82, 0.05, 0.012, 2.0); // anti-slip nosing
    col(x, 0, -5.82, x + run, top + 1.05, -5.72);                  // side guard
  }
  cyl(M.bronze, V(sx, 0.02, -5.8), V(ex, F2 - 0.2, -5.8), 0.09);
  rail(V(sx, F1 + rise, -5.8), V(ex, F2, -5.8), false);
  solid(M.plaster, ex + 0.05, 1.93, -6.82, 0.1, 3.8, 2.05);
  floor(M.wood, ex, 5.4, -7.85, -5.8, F2, 0.25);
  floor(M.wood, -5.4, 5.4, -5.8, -3.6, F2, 0.28);
  box(M.aluminum, 0, F2 - 0.16, -3.6, 10.7, 0.36, 0.08, 0.02);
  rail(V(-5.3, F2, -3.65), V(5.3, F2, -3.65));
  rail(V(-5.3, F2, -5.78), V(ex, F2, -5.78));
  [-2.5, 2.5].forEach(x => { cyl(M.steel, V(x, 0, -3.75), V(x, F2 - 0.25, -3.75), 0.1); col(x - 0.1, 0, -3.85, x + 0.1, F2 - 0.3, -3.65); });

  /* ================= STAFF OFFICE (upper) ================= */
  wall({ axis: 'x', at: 0, from: 15, to: 20.85, y0: F2, y1: 8.15, openings: [
    { a: 15.6, b: 16.8, y0: F2, y1: 6.65, type: 'door' }, win(18.9, 2.4, 5.1, 6.8)
  ] });
  wall({ axis: 'z', at: 15, from: 0.15, to: 5.85, y0: F2, y1: 8.15, openings: [win(3, 2.6, 5.1, 6.8)] });
  swingDoor(15.65, F2, 0, 1.1, 0, -1, col(15.6, F2, -0.1, 16.8, 6.65, 0.1));

  /* ====================== FURNITURE ====================== */
  const books = [];
  const bookColors = ['#8c2f27', '#24506e', '#35633f', '#c39b47', '#5b3766', '#d8d0bc', '#2b2b30', '#b4582a'];
  function shelf(cx, y, cz, len, h, alongX = true, mat = M.wood) {
    const B = (u, yy, v, lu, lh, lv) => alongX
      ? box(mat, cx + u, y + yy, cz + v, lu, lh, lv, 0.008)
      : box(mat, cx + v, y + yy, cz + u, lv, lh, lu, 0.008);
    const levels = Math.floor((h - 0.1) / 0.4);
    B(0, h / 2, 0, len, h, 0.03);
    for (let u = -len / 2; u <= len / 2 + 0.01; u += len / Math.ceil(len / 1.1)) B(u, h / 2, 0, 0.04, h, 0.56);
    for (let l = 0; l <= levels; l++) {
      const yy = 0.08 + l * (h - 0.11) / levels;
      B(0, yy, 0, len, 0.035, 0.56);
      if (l === levels) continue;
      for (const s of [-1, 1]) {
        let u = -len / 2 + 0.06;
        while (u < len / 2 - 0.1) {
          const w = rr(0.028, 0.065), bh = rr(0.22, 0.33);
          if (rnd() < 0.93) books.push({
            x: cx + (alongX ? u + w / 2 : s * 0.15), y: y + yy + 0.018 + bh / 2,
            z: cz + (alongX ? s * 0.15 : u + w / 2),
            sx: alongX ? w * 0.92 : 0.2, sy: bh, sz: alongX ? 0.2 : w * 0.92, c: pick(bookColors) });
          u += w;
        }
      }
    }
    const hx = alongX ? len / 2 : 0.3, hz = alongX ? 0.3 : len / 2;
    col(cx - hx, y, cz - hz, cx + hx, y + h, cz + hz);
  }
  function table(x, y, z, w, d, h = 0.75) {
    box(M.wood, x, y + h, z, w, 0.06, d, 0.02);
    for (const i of [-1, 1]) for (const k of [-1, 1])
      box(M.bronze, x + i * (w / 2 - 0.1), y + h / 2, z + k * (d / 2 - 0.1), 0.07, h, 0.07, 0.01);
    col(x - w / 2, y, z - d / 2, x + w / 2, y + h, z + d / 2);
  }

  /* ---------- pickable props ---------- */
  function prop(name, parts, x, y, z, ry = 0, mass = 2) {
    // parts: [material, geometry] merged per material, origin at base
    const by = new Map();
    parts.forEach(([m, g]) => { if (g.index) g = g.toNonIndexed(); (by.get(m) || by.set(m, []).get(m)).push(g); });
    const g = new THREE.Group();
    by.forEach((list, m) => { const mesh = new THREE.Mesh(mergeGeometries(list), m); mesh.castShadow = mesh.receiveShadow = true; g.add(mesh); });
    g.name = name; g.position.set(x, y, z); g.rotation.y = ry;
    g.userData = { pickable: true, mass };
    group.add(g); pickables.push(g); return g;
  }
  const bg = (x, y, z, w, h, d, r = 0.02) => boxGeo(x, y, z, w, h, d, r);
  const cg = (rt, rb, h, x, y, z, s = 14) => new THREE.CylinderGeometry(rt, rb, h, s).translate(x, y, z);
  function chair(x, y, z, ry, fab = M.fabricTeal) {
    const p = [[fab, bg(0, 0.46, 0, 0.48, 0.08, 0.46)], [fab, bg(0, 0.82, -0.22, 0.46, 0.4, 0.06)]];
    for (const i of [-0.2, 0.2]) {
      p.push([M.steel, cg(0.018, 0.018, 0.44, i, 0.22, 0.19, 8)]);
      p.push([M.steel, cg(0.018, 0.018, 1.0, i, 0.5, -0.21, 8)]);
    }
    prop('chair', p, x, y, z, ry, 4);
  }
  const bookStack = (x, y, z) => prop('books', [
    [M.fabricRed, bg(0, 0.025, 0, 0.24, 0.05, 0.3, 0.005)],
    [M.fabricTeal, bg(0.01, 0.07, 0, 0.22, 0.04, 0.28, 0.005)],
    [M.fabricGold, bg(-0.01, 0.11, 0.01, 0.2, 0.04, 0.26, 0.005)]], x, y, z, rr(-1, 1), 1);
  const extinguisher = (x, y, z) => prop('extinguisher', [
    [M.red, cg(0.09, 0.09, 0.45, 0, 0.225, 0)], [M.black, cg(0.035, 0.05, 0.1, 0, 0.5, 0)],
    [M.black, bg(0.06, 0.53, 0, 0.14, 0.025, 0.03, 0.005)]], x, y, z, 0, 5);
  const bin = (x, y, z) => prop('bin', [
    [M.bronze, cg(0.24, 0.2, 0.75, 0, 0.375, 0)], [M.steel, cg(0.26, 0.26, 0.05, 0, 0.77, 0)]], x, y, z, 0, 6);
  const potted = (x, y, z) => {
    const p = [[M.trim, cg(0.26, 0.18, 0.45, 0, 0.225, 0)]];
    for (let i = 0; i < 14; i++) p.push([M.leaf, new THREE.PlaneGeometry(0.55, 0.55)
      .rotateX(rr(-0.8, 0.8)).rotateY(rr(0, 6.3)).translate(rr(-0.15, 0.15), rr(0.6, 1.15), rr(-0.15, 0.15))]);
    prop('plant', p, x, y, z, 0, 8);
  };
  const cart = (x, y, z) => {
    const p = [[M.steel, bg(-0.42, 0.55, 0, 0.04, 0.9, 0.45)], [M.steel, bg(0.42, 0.55, 0, 0.04, 0.9, 0.45)]];
    [0.25, 0.65].forEach(h => {
      p.push([M.steel, bg(0, h, 0, 0.84, 0.03, 0.45, 0.005)]);
      for (let u = -0.36; u < 0.34; u += 0.075) p.push([pick([M.fabricRed, M.fabricTeal, M.fabricGold, M.white]), bg(u, h + 0.14, 0, 0.055, 0.25, 0.22, 0.004)]);
    });
    for (const i of [-0.4, 0.4]) for (const k of [-0.18, 0.18])
      p.push([M.black, new THREE.CylinderGeometry(0.07, 0.07, 0.04, 10).rotateX(Math.PI / 2).translate(i, 0.07, k)]);
    prop('bookcart', p, x, y, z, 0, 12);
  };

  // ATRIUM: circulation desk, self check, display, seating
  for (let i = 0; i < 7; i++) {
    const a = -0.9 + i * 0.3, x = 2.2 + Math.cos(a) * 1.6 - 0.4, z = 0.4 + Math.sin(a) * 1.9;
    box(M.wood, x, F1 + 0.52, z, 0.55, 1.04, 0.6, 0.03, -a);
    box(M.trim, x, F1 + 1.08, z, 0.72, 0.07, 0.65, 0.02, -a);
    col(x - 0.35, F1, z - 0.33, x + 0.35, 1.15, z + 0.33);
  }
  const monitor = (x, y, z, face = 1) => {
    box(M.black, x, y + 0.3, z, 0.55, 0.34, 0.04, 0.01);
    box(M.screen, x, y + 0.3, z + face * 0.023, 0.5, 0.29, 0.004);
    box(M.black, x, y + 0.08, z, 0.06, 0.16, 0.05); box(M.black, x, y + 0.01, z, 0.24, 0.02, 0.18);
  };
  monitor(2.95, 1.16, -0.45, -1); monitor(2.95, 1.16, 1.25, -1);
  chair(2.2, F1, 0.4, Math.PI / 2, M.fabricRed);
  cart(2.0, F1, -2.3); bookStack(3.2, 1.17, 0.4);
  solid(M.wood, -3.6, F1 + 0.5, -1.5, 1.2, 1.0, 0.7, 0.04); bookStack(-3.9, 1.06, -1.5); bookStack(-3.3, 1.06, -1.5);
  solid(M.fabricGold, -4.6, F1 + 0.25, 3.2, 0.7, 0.45, 2.4, 0.12);
  potted(-4.6, F1, 5.8); potted(4.6, F1, 5.8); bin(2.6, F1, 6.2); extinguisher(-5.15, F1, 6.3);
  prop('wetFloorSign', [[M.fabricGold, bg(0, 0.32, 0.09, 0.32, 0.65, 0.025).rotateX(0)],
    [M.fabricGold, bg(0, 0.32, -0.09, 0.32, 0.65, 0.025)], [M.fabricGold, bg(0, 0.66, 0, 0.32, 0.04, 0.22)]], -2.2, F1, 4.8, 0.4, 1);

  // RIGHT WING ground: stacks + reading tables
  [-6, -3.7, 2.9].forEach(z => shelf(16, F1, z, 6.4, 2.2));
  shelf(9, F1, -7.5, 5, 2.4); shelf(9, F1, -4.8, 4, 1.5);
  [[8.3, 1.0], [8.3, 4.0]].forEach(([x, z]) => {
    table(x, F1, z, 2.2, 1.0);
    chair(x - 0.55, F1, z - 0.7, 0); chair(x + 0.55, F1, z - 0.7, 0);
    chair(x - 0.55, F1, z + 0.7, Math.PI); chair(x + 0.55, F1, z + 0.7, Math.PI);
    bookStack(x, F1 + 0.78, z);
  });
  cart(12, F1, 0.8); extinguisher(20.6, F1, 1.4);

  // LEFT WING ground: children's room + lounge by the glass bay
  box(M.fabricTeal, -15.5, F1 + 0.012, -2.5, 6, 0.015, 4.5);
  box(M.fabricGold, -15.5, F1 + 0.022, -2.5, 4.4, 0.012, 3);
  [-17.5, -14.5, -11.5].forEach(x => shelf(x, F1, -7.45, 2.4, 1.3, true, M.white));
  shelf(-19.45, F1, -3, 5, 1.3, false, M.white); shelf(-10, F1, -2.5, 4, 1.3, false);
  table(-15.5, F1, -2.5, 1.3, 1.3, 0.55);
  [[-1, 0, Math.PI / 2], [1, 0, -Math.PI / 2], [0, -1, 0], [0, 1, Math.PI]].forEach(([i, k, r]) =>
    chair(-15.5 + i * 0.95, F1, -2.5 + k * 0.95, r, M.fabricRed));
  [[-18, -0.4, M.fabricRed], [-12.8, -4.6, M.fabricGold], [-13, -0.3, M.fabricTeal]].forEach(([x, z, m]) =>
    prop('beanbag', [[m, new THREE.SphereGeometry(0.45, 18, 12).scale(1, 0.6, 1).translate(0, 0.27, 0)]], x, F1, z, 0, 3));
  [-16, -13.5, -11].forEach(x => {
    solid(M.fabricTeal, x, F1 + 0.24, 6, 0.9, 0.45, 0.85, 0.12);
    box(M.fabricTeal, x, F1 + 0.72, 5.62, 0.9, 0.55, 0.18, 0.08);
    [-0.52, 0.52].forEach(d => box(M.fabricTeal, x + d, F1 + 0.5, 6, 0.16, 0.3, 0.85, 0.07));
  });
  table(-14.75, F1, 6.1, 0.6, 0.6, 0.45); bookStack(-14.75, F1 + 0.48, 6.1);
  potted(-19.3, F1, 7.3); bin(-6.2, F1, 6.8);

  // LEFT WING upper: computer lab + stacks
  [-3, 0.5, 4].forEach(z => {
    table(-12.5, F2, z, 6, 0.8);
    for (let x = -14.8; x <= -10; x += 1.6) {
      monitor(x, F2 + 0.78, z - 0.15);
      box(M.black, x, F2 + 0.795, z + 0.18, 0.42, 0.025, 0.15, 0.008);
      chair(x, F2, z + 0.7, Math.PI);
    }
  });
  [-6.3, -3.5, -0.7, 2.1, 4.9].forEach(z => shelf(-18, F2, z, 2.6, 2.1));
  extinguisher(-5.9, F2, -2.8);

  // RIGHT WING upper: stacks, study tables, office
  [-6, -3.6].forEach(z => shelf(13, F2, z, 8, 2.2));
  [8, 11.6].forEach(x => {
    table(x, F2, 2.5, 2.2, 1.1);
    chair(x - 0.5, F2, 1.7, 0); chair(x + 0.5, F2, 3.3, Math.PI);
    box(M.bronze, x, F2 + 1.0, 2.5, 0.04, 0.4, 0.04); box(M.lampInt, x, F2 + 1.21, 2.5, 0.7, 0.07, 0.16, 0.03);
  });
  table(18.2, F2, 3.4, 2, 0.9); monitor(18.2, F2 + 0.78, 3.6, -1); chair(18.2, F2, 2.6, 0, M.black);
  shelf(18.5, F2, 5.45, 3.6, 2.0); potted(20.3, F2, 0.7); bin(15.5, F2, 5.3);
  prop('toolbox', [[M.red, bg(0, 0.11, 0, 0.45, 0.22, 0.22)], [M.steel, bg(0, 0.27, 0, 0.28, 0.035, 0.035)]], 19.8, F2, 1.2, 0.5, 3);

  /* ================= ROOF EQUIPMENT, PIPES ================= */
  function hvac(x, z, w, d) {
    box(M.bronze, x, ROOF + 0.1, z, w + 0.2, 0.2, d + 0.2);
    box(M.aluminum, x, ROOF + 0.85, z, w, 1.3, d, 0.08);
    for (let y = 0.5; y < 1.3; y += 0.12) box(M.bronze, x, ROOF + y, z + d / 2 + 0.01, w * 0.7, 0.04, 0.03);
    [-w / 4, w / 4].forEach(o => {
      cyl(M.bronze, V(x + o, ROOF + 1.5, z), V(x + o, ROOF + 1.62, z), Math.min(w / 5, 0.5), Math.min(w / 5, 0.5), 20);
      box(M.steel, x + o, ROOF + 1.64, z, Math.min(w / 2.6, 0.9), 0.02, 0.05);
    });
  }
  hvac(-15, -3, 3, 2); hvac(-10, -4, 2, 1.6); hvac(10, -3, 3.2, 2); hvac(16.5, -2, 2.4, 1.8);
  box(M.aluminum, 13.2, ROOF + 0.45, -2.8, 3.4, 0.5, 0.6, 0.04);
  [[-17, 3], [-8, 1], [8, -5.5], [19, 2], [14, 2]].forEach(([x, z]) => {
    cyl(M.steel, V(x, ROOF, z), V(x, ROOF + 0.6, z), 0.12);
    cyl(M.steel, V(x, ROOF + 0.6, z), V(x, ROOF + 0.72, z), 0.22, 0.05);
  });
  [[5.95, 6.24], [20.55, 6.24], [-19.55, 8.24], [-5.95, 8.24]].forEach(([x, z]) => {
    cyl(M.bronze, V(x, 0.2, z), V(x, 8.3, z), 0.06);
    box(M.bronze, x, 8.35, z, 0.26, 0.24, 0.2, 0.03);
    for (let y = 1.5; y < 8; y += 2) box(M.steel, x, y, z - 0.03, 0.18, 0.05, 0.1);
  });
  box(M.aluminum, 21.25, 1.3, -3, 0.2, 0.8, 0.6, 0.03); // electrical meter
  cyl(M.steel, V(21.25, 1.7, -3), V(21.25, 3.6, -3), 0.035);

  /* ====================== SITE ====================== */
  const leaves = { leaf: [], leafLight: [], flower: [] };
  function cluster(type, c, rx, ry, n, size) {
    for (let i = 0; i < n; i++) {
      let x, y, z;
      do { x = rr(-1, 1); y = rr(-1, 1); z = rr(-1, 1); } while (x * x + y * y + z * z > 1);
      leaves[type].push({ p: V(c.x + x * rx, c.y + y * ry, c.z + z * rx), s: size * rr(0.7, 1.3),
        r: [rr(-1.2, 1.2), rr(0, 6.3), rr(-1, 1)] });
    }
  }
  function tree(x, z, h, spread, type = 'leaf') {
    cyl(M.bark, V(x, 0, z), V(x, h * 0.6, z), h * 0.032, h * 0.018);
    for (let i = 0; i < 6; i++) {
      const a = i * 1.1, s = V(x, h * rr(0.35, 0.55), z);
      cyl(M.bark, s, V(x + Math.cos(a) * spread * 0.7, h * rr(0.62, 0.82), z + Math.sin(a) * spread * 0.7), h * 0.012, h * 0.004, 6);
    }
    cluster(type, V(x, h * 0.73, z), spread, h * 0.27, Math.floor(90 + spread * 110), Math.max(0.45, spread * 0.32));
    col(x - 0.2, 0, z - 0.2, x + 0.2, 2.5, z + 0.2);
  }
  if (site) {
    floor(M.grass, -40, 36, -26, 34, 0, 0.3);
    floor(M.concrete, -18, 17, 6, 24, 0.03);
    floor(M.concrete, -22, -18, 8, 30, 0.03);
    floor(M.concrete, -22, 30, 24, 27, 0.035);
    floor(M.asphalt, -34, -24, -20, 34, 0.02);
    [-23.85, -34.15].forEach(x => box(M.trim, x, 0.07, 7, 0.3, 0.16, 54, 0.04));
    for (let z = -18; z < 34; z += 5) box(M.fabricGold, -29, 0.025, z, 0.14, 0.01, 2.6);
    floor(M.paver, -5, 5, 7.2, 12, 0.045);

    const bed = (x0, x1, z0, z1) => {
      const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, w = x1 - x0, d = z1 - z0;
      box(M.mulch, cx, 0.07, cz, w, 0.1, d);
      [[cx, z0, w, 0.14], [cx, z1, w, 0.14], [x0, cz, 0.14, d], [x1, cz, 0.14, d]]
        .forEach(([x, z, ww, dd]) => box(M.trim, x, 0.1, z, ww, 0.18, dd, 0.04));
      for (let i = 0; i < w * d * 0.55; i++) {
        const x = rr(x0 + 0.5, x1 - 0.5), z = rr(z0 + 0.5, z1 - 0.5), k = rnd();
        if (k < 0.45) cluster('leaf', V(x, 0.4, z), 0.42, 0.32, 24, 0.3);
        else if (k < 0.7) cluster('leafLight', V(x, 0.33, z), 0.35, 0.25, 16, 0.26);
        else if (k < 0.93) cluster('flower', V(x, 0.36, z), 0.4, 0.2, 20, 0.22);
        else {
          const g = new THREE.DodecahedronGeometry(rr(0.25, 0.5), 0).scale(1.3, 0.7, 1).rotateY(rr(0, 6)).translate(x, 0.25, z);
          push(M.rock, g); col(x - 0.4, 0, z - 0.4, x + 0.4, 0.55, z + 0.4);
        }
      }
    };
    bed(-17, -6, 9.2, 13); bed(-15, -5, 17, 21.5); bed(6, 16, 7, 10.5); bed(7.5, 16, 15, 22);

    const bench = (x, z, ry) => {
      const c = Math.cos(ry), s = Math.sin(ry);
      const B = (m, lx, y, lz, w, h, d) => box(m, x + lx * c + lz * s, y, z - lx * s + lz * c, w, h, d, 0.012, ry);
      for (let i = 0; i < 4; i++) B(M.wood, 0, 0.47, -0.2 + i * 0.13, 2, 0.05, 0.11);
      for (let i = 0; i < 3; i++) B(M.wood, 0, 0.65 + i * 0.13, -0.3, 2, 0.1, 0.04);
      [-0.85, 0.85].forEach(u => { B(M.bronze, u, 0.23, 0, 0.07, 0.46, 0.5); B(M.bronze, u, 0.68, -0.33, 0.07, 0.55, 0.05); });
      const hx = Math.abs(c) * 1 + Math.abs(s) * 0.35, hz = Math.abs(s) * 1 + Math.abs(c) * 0.35;
      col(x - hx, 0, z - hz, x + hx, 0.95, z + hz);
    };
    bench(-7, 15, 0); bench(-12, 15, 0); bench(5.6, 13, -Math.PI / 2);

    // wave bike rack, two parallel runs like the photo
    [17, 18.4].forEach(z => {
      const pts = [V(-1.5, 0, z)];
      for (let i = 0; i < 5; i++) pts.push(V(-1.2 + i * 0.95, 0.9, z), V(-0.72 + i * 0.95, i < 4 ? 0.2 : 0, z));
      push(M.steel, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 140, 0.045, 8));
      col(-1.5, 0, z - 0.1, 3.3, 0.9, z + 0.1);
    });

    [[-19, 11], [-19, 22], [6.3, 18], [17.5, 9]].forEach(([x, z]) => {
      cyl(M.bronze, V(x, 0, z), V(x, 4.2, z), 0.09, 0.06);
      cyl(M.bronze, V(x, 0, z), V(x, 0.4, z), 0.17, 0.12);
      cyl(M.lampExt, V(x, 4.2, z), V(x, 4.55, z), 0.14, 0.22);
      cyl(M.bronze, V(x, 4.55, z), V(x, 4.68, z), 0.34, 0.08);
      col(x - 0.15, 0, z - 0.15, x + 0.15, 4.5, z + 0.15);
      const l = new THREE.PointLight('#ffc880', 0, 16, 2); l.position.set(x, 4.3, z);
      l.userData.base = 35; lights.exterior.add(l);
    });
    [[-16, 11], [-8, 19.5], [13, 8.8], [12, 19], [19, 13], [-20.8, 16]].forEach(([x, z]) => tree(x, z, rr(3.8, 4.8), 1.3, 'leafLight'));
    for (let x = -38; x <= 34; x += 5.2) tree(x + rr(-1, 1), rr(-22, -15), rr(10, 15), rr(3, 4));
    [[27, -6], [29, 6], [31, 16], [-38, 0], [-38, 14]].forEach(([x, z]) => tree(x, z, rr(8, 11), 3));

    bin(-4.6, 0.04, 14.5); bin(6, 0.04, 11);
    [[-23.2, 26], [-23.2, 28]].forEach(([x, z]) => prop('cone', [
      [M.black, bg(0, 0.03, 0, 0.42, 0.06, 0.42)], [M.orange, cg(0.03, 0.15, 0.66, 0, 0.39, 0)],
      [M.white, cg(0.077, 0.103, 0.14, 0, 0.42, 0)]], x, 0, z, 0, 1.5));
    prop('bookDrop', [[M.fabricTeal, bg(0, 0.6, 0, 0.8, 1.2, 0.7, 0.14)], [M.black, bg(0, 0.95, 0.36, 0.45, 0.07, 0.02, 0.005)]], 4.9, 0.04, 11.3, 0, 25);
  }

  /* ====================== LIGHTING ====================== */
  const panel = (x, y, z) => { box(M.aluminum, x, y, z, 1.3, 0.05, 0.4, 0.01); box(M.lampInt, x, y - 0.03, z, 1.2, 0.02, 0.32); };
  for (const y of [3.86, 8.11]) {
    for (let x = -18; x <= -7; x += 3.6) for (let z = -5.5; z <= 6; z += 3.6) panel(x, y, z);
    for (let x = 7.5; x <= 19.5; x += 3.6) for (let z = -5; z <= 4.5; z += 3.6) panel(x, y, z);
  }
  [[-2.5, 0], [0, 2.5], [2.5, -1]].forEach(([x, z]) => { // pendant rings in atrium
    cyl(M.black, V(x, 9, z), V(x, ATR - 0.1, z), 0.012);
    push(M.lampInt, new THREE.TorusGeometry(0.7, 0.05, 8, 40).rotateX(Math.PI / 2).translate(x, 9, z));
  });
  const point = (x, y, z, i, d) => {
    const l = new THREE.PointLight('#ffead0', i, d, 2); l.position.set(x, y, z);
    l.userData.base = i; lights.interior.add(l);
  };
  for (const y of [3.3, 7.5]) { point(-15, y, 0, 28, 14); point(-8.5, y, 0, 18, 12); point(10, y, -1, 28, 14); point(17, y, -1, 28, 14); }
  point(0, 7.8, 1, 55, 18);
  [-2.5, 2.5].forEach(x => {
    const l = new THREE.PointLight('#ffd9a0', 0, 9, 2); l.position.set(x, 3, 8.8);
    l.userData.base = 16; lights.exterior.add(l);
  });

  /* ====================== FINALISE ====================== */
  buckets.forEach((list, mat) => {
    const m = new THREE.Mesh(mergeGeometries(list), mat);
    const clear = mat === M.glass;
    m.castShadow = !clear && mat !== M.lampInt; m.receiveShadow = !clear;
    group.add(m);
  });
  const dummy = new THREE.Object3D(), color = new THREE.Color();
  const bookMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), flat('#ffffff', 0.75), books.length);
  books.forEach((b, i) => {
    dummy.position.set(b.x, b.y, b.z); dummy.scale.set(b.sx, b.sy, b.sz); dummy.rotation.set(0, 0, 0); dummy.updateMatrix();
    bookMesh.setMatrixAt(i, dummy.matrix); bookMesh.setColorAt(i, color.set(b.c));
  });
  bookMesh.computeBoundingSphere(); group.add(bookMesh);
  for (const [type, list] of Object.entries(leaves)) {
    if (!list.length) continue;
    const mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), M[type], list.length);
    list.forEach((l, i) => {
      dummy.position.copy(l.p); dummy.rotation.set(...l.r); dummy.scale.setScalar(l.s); dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    });
    mesh.castShadow = mesh.receiveShadow = true; mesh.computeBoundingSphere(); group.add(mesh);
  }

  /* ---------- placement (use 90° steps so AABBs stay tight) ---------- */
  group.position.copy(position); group.rotation.y = rotationY;
  scene.add(group); group.updateMatrixWorld(true);
  colliders.forEach(b => b.applyMatrix4(group.matrixWorld));
  doors.forEach(d => d.closed.copy(d.box));

  /* ====================== API ====================== */
  function update(dt) {
    for (const d of doors) {
      if (d.t === d.target) continue;
      d.t = THREE.MathUtils.clamp(d.t + Math.sign(d.target - d.t) * dt * 1.4, 0, 1);
      d.apply(THREE.MathUtils.smoothstep(d.t, 0, 1));
      // same Box3 instance stays in colliders[]; empty = passable
      if (d.t > 0.35) d.box.makeEmpty(); else d.box.copy(d.closed);
    }
  }
  /** Call on E with a raycaster aimed from the camera. Returns true if a door toggled. */
  function interact(raycaster, maxDist = 3.5) {
    const hit = raycaster.intersectObject(group, true).find(h => h.object.material !== M.leaf);
    if (!hit || hit.distance > maxDist) return false;
    for (let o = hit.object; o; o = o.parent)
      if (o.userData.interactive === 'door') { o.userData.toggle(); return true; }
    return false;
  }
  function setTimeOfDay(hour) {
    const s = THREE.MathUtils.smoothstep;
    const night = 1 - s(hour, 5.5, 7.5) * (1 - s(hour, 17, 19.5));
    lights.interior.children.forEach(l => l.intensity = l.userData.base * (0.45 + 0.55 * night));
    lights.exterior.children.forEach(l => l.intensity = l.userData.base * night);
    M.lampInt.emissiveIntensity = 0.7 + night;
    M.lampExt.emissiveIntensity = night * 2.2;
    M.screen.emissiveIntensity = 0.6 + night * 0.4;
    signs.forEach(m => m.material.emissiveIntensity = night * 0.9);
    Object.values(M).forEach(m => m.envMapIntensity = (m === M.glass ? 1.8 : 1) * (1 - night * 0.85));
  }
  function dispose() {
    scene.remove(group);
    group.traverse(o => {
      o.geometry?.dispose();
      if (o.material) { for (const v of Object.values(o.material)) v?.isTexture && v.dispose(); o.material.dispose(); }
    });
  }
  setTimeOfDay(12);
  return { group, colliders, walkables, doors, pickables, lights, update, interact, setTimeOfDay, dispose };
}