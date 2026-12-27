// building.js — Pawn Shop & Antiques (Three.js r160+)
// Units: metres. Origin: centre of the main footprint at ground level. Front faces +Z.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

/* ───────────────────────── PROCEDURAL PBR TEXTURES ───────────────────────── */
let seed = 1337;
const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
const rr = (a, b) => a + rnd() * (b - a);
const pick = a => a[Math.floor(rnd() * a.length)];

function cv(w, h = w) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  return [c, c.getContext('2d', { willReadFrequently: true })];
}

// Tileable value-noise fBm, generated once and shared by every texture
const NS = 512;
let NOISE = null;
function noiseField() {
  if (NOISE) return NOISE;
  NOISE = new Float32Array(NS * NS);
  let amp = 0.5;
  for (const p of [8, 32, 128, 256]) {
    const g = Array.from({ length: p * p }, rnd);
    for (let y = 0; y < NS; y++) for (let x = 0; x < NS; x++) {
      const fx = x / NS * p, fy = y / NS * p, ix = fx | 0, iy = fy | 0;
      const tx = fx - ix, ty = fy - iy, sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
      const a = g[iy * p + ix], b = g[iy * p + (ix + 1) % p];
      const c = g[((iy + 1) % p) * p + ix], d = g[((iy + 1) % p) * p + (ix + 1) % p];
      NOISE[y * NS + x] += amp * ((a + (b - a) * sx) * (1 - sy) + (c + (d - c) * sx) * sy);
    }
    amp *= 0.55;
  }
  return NOISE;
}

function grain(ctx, size, strength) {
  const n = noiseField(), img = ctx.getImageData(0, 0, size, size), d = img.data;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = (y * size + x) * 4;
    const v = (n[(y % NS) * NS + (x % NS)] - 0.52) * strength + (rnd() - 0.5) * strength * 0.25;
    d[i] += v; d[i + 1] += v; d[i + 2] += v;
  }
  ctx.putImageData(img, 0, 0);
}

function normalFromHeight(hc, strength) {
  const s = hc.width, src = hc.getContext('2d').getImageData(0, 0, s, s).data;
  const [c, ctx] = cv(s); const out = ctx.createImageData(s, s);
  const h = (x, y) => src[(((y + s) % s) * s + ((x + s) % s)) * 4] / 255;
  for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
    const dx = (h(x - 1, y) - h(x + 1, y)) * strength, dy = (h(x, y + 1) - h(x, y - 1)) * -strength;
    const l = Math.hypot(dx, dy, 1), i = (y * s + x) * 4;
    out.data[i] = (dx / l * 0.5 + 0.5) * 255;
    out.data[i + 1] = (-dy / l * 0.5 + 0.5) * 255;
    out.data[i + 2] = (1 / l * 0.5 + 0.5) * 255;
    out.data[i + 3] = 255;
  }
  ctx.putImageData(out, 0, 0);
  return c;
}

function tex(canvas, srgb = false) {
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// paint(colorCtx, heightCtx, roughCtx, metalCtx, size)
function pbr(size, paint, { tile = 2, bump = 3, rough = 0.85, metal = 0, noise = 40, ...extra } = {}) {
  const [c, C] = cv(size), [h, H] = cv(size), [r, R] = cv(size), [m, M] = cv(size);
  const g = v => `rgb(${v},${v},${v})`;
  H.fillStyle = g(128); H.fillRect(0, 0, size, size);
  R.fillStyle = g(rough * 255 | 0); R.fillRect(0, 0, size, size);
  M.fillStyle = g(metal * 255 | 0); M.fillRect(0, 0, size, size);
  paint(C, H, R, M, size);
  grain(C, size, noise); grain(H, size, noise * 0.8); grain(R, size, noise * 0.7);
  const mat = new THREE.MeshStandardMaterial({
    map: tex(c, true), normalMap: tex(normalFromHeight(h, bump)), roughnessMap: tex(r),
    metalnessMap: tex(m), roughness: 1, metalness: 1, ...extra
  });
  mat.userData.tile = tile;
  return mat;
}

const fill = (ctx, col, x, y, w, h) => { ctx.fillStyle = col; ctx.fillRect(x, y, w, h); };

function brickMat(hue, sat, light, mortar) {
  return pbr(1024, (C, H, R, M, s) => {
    fill(C, mortar, 0, 0, s, s); fill(H, '#444', 0, 0, s, s);
    const rows = 26, cols = 9, bh = s / rows, bw = s / cols;
    for (let y = 0; y < rows; y++) {
      const tones = Array.from({ length: cols }, () => [hue + rr(-6, 6), sat + rr(-8, 8), light + rr(-9, 8), rnd()]);
      for (let x = -1; x <= cols; x++) {
        const [hh, ss, ll, k] = tones[(x + cols) % cols];
        const px = x * bw + (y % 2) * bw / 2 + 4, py = y * bh + 4;
        fill(C, `hsl(${hh},${ss}%,${k < 0.08 ? ll - 12 : ll}%)`, px, py, bw - 8, bh - 7);
        fill(H, '#bbb', px, py, bw - 8, bh - 7);
        fill(C, 'rgba(0,0,0,.18)', px, py + bh - 11, bw - 8, 4);
        fill(R, '#ccc', px, py, bw - 8, bh - 7);
      }
    }
    for (let i = 0; i < 70; i++) { // soot, efflorescence, run-off streaks
      fill(C, rnd() < 0.6 ? 'rgba(30,18,12,.07)' : 'rgba(225,210,190,.06)', rr(0, s), rr(0, s), rr(8, 60), rr(30, 220));
    }
  }, { tile: 2, bump: 4, noise: 46 });
}

function plankMat(base, { tile = 2, rough = 0.6, planks = 12 } = {}) {
  return pbr(512, (C, H, R, M, s) => {
    const w = s / planks;
    for (let i = 0; i < planks; i++) {
      fill(C, base, i * w, 0, w, s);
      fill(C, `rgba(${rnd() < 0.5 ? '0,0,0' : '255,220,170'},${rr(0.02, 0.14)})`, i * w, 0, w, s);
      for (let k = 0; k < 14; k++) fill(C, `rgba(25,10,0,${rr(0.06, 0.25)})`, i * w + rr(2, w - 3), rr(0, s), rr(0.6, 2), rr(40, 300));
      const j = rr(0, s);
      fill(C, '#1c1008', i * w, j, w, 2); fill(H, '#333', i * w, j, w, 2);
      fill(C, '#1c1008', i * w, 0, 2, s); fill(H, '#333', i * w, 0, 3, s);
    }
  }, { tile, rough, bump: 2, noise: 24 });
}

function paintMat(color, { rough = 0.55, metal = 0, wear = 'rgba(150,110,70,.35)', tile = 1.5 } = {}) {
  return pbr(512, (C, H, R, M, s) => {
    fill(C, color, 0, 0, s, s);
    for (let i = 0; i < 220; i++) {
      const x = rr(0, s), y = rr(0, s), w = rr(1, 5), h = rr(1, 12);
      fill(C, wear, x, y, w, h); fill(H, '#666', x, y, w, h); fill(R, '#ddd', x, y, w, h);
    }
  }, { rough, metal, tile, bump: 1.2, noise: 16 });
}

function stoneMat(color, { tile = 1.5, joint = true, rough = 0.9, noise = 50 } = {}) {
  return pbr(512, (C, H, R, M, s) => {
    fill(C, color, 0, 0, s, s);
    for (let i = 0; i < 900; i++) fill(C, `rgba(${rnd() < 0.5 ? '40,30,20' : '255,250,235'},.16)`, rr(0, s), rr(0, s), rr(1, 5), rr(1, 4));
    if (joint) for (const p of [0, s / 2]) {
      fill(C, 'rgba(40,35,30,.5)', p, 0, 3, s); fill(H, '#222', p, 0, 4, s);
      fill(C, 'rgba(40,35,30,.5)', 0, p, s, 3); fill(H, '#222', 0, p, s, 4);
    }
  }, { tile, rough, noise, bump: 2.5 });
}

function tinCeilingMat() {
  return pbr(512, (C, H, R, M, s) => {
    fill(C, '#c9c1ad', 0, 0, s, s);
    for (let x = 0; x < 4; x++) for (let y = 0; y < 4; y++) {
      const u = s / 4, cx = x * u + u / 2, cy = y * u + u / 2;
      H.strokeStyle = '#eee'; H.lineWidth = 6; H.strokeRect(x * u + 8, y * u + 8, u - 16, u - 16);
      for (const rad of [40, 26, 10]) { H.beginPath(); H.arc(cx, cy, rad, 0, 7); H.stroke(); }
    }
  }, { tile: 2.4, rough: 0.45, metal: 0.35, bump: 2, noise: 14 });
}

/* Text/sign textures */
function signTex(w, h, bg, lines, { fg = '#e6c46a', border = true, wear = true } = {}) {
  const [c, x] = cv(w, h);
  if (bg) fill(x, bg, 0, 0, w, h);
  if (border) {
    x.strokeStyle = fg; x.lineWidth = h * 0.035; x.strokeRect(h * 0.07, h * 0.07, w - h * 0.14, h - h * 0.14);
    x.lineWidth = h * 0.012; x.strokeRect(h * 0.13, h * 0.13, w - h * 0.26, h - h * 0.26);
  }
  x.textAlign = 'center'; x.textBaseline = 'middle';
  for (const [text, cy, size] of lines) {
    x.font = `bold ${size * h}px "Rockwell","Clarendon",Georgia,serif`;
    x.fillStyle = 'rgba(0,0,0,.6)'; x.fillText(text, w / 2 + 3, cy * h + 4, w * 0.86);
    x.fillStyle = fg; x.fillText(text, w / 2, cy * h, w * 0.86);
  }
  if (wear && bg) for (let i = 0; i < 350; i++) fill(x, 'rgba(120,100,70,.18)', rr(0, w), rr(0, h), rr(1, 4), rr(1, 9));
  const t = tex(c, true); t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

/* ───────────────────────────── MATERIAL LIBRARY ───────────────────────────── */
function makeMaterials(o = {}) {
  const std = (color, roughness = 0.6, metalness = 0, extra = {}) =>
    new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });
  return {
    brick: brickMat(12, 48, 37, '#b3a290'),
    brickDark: brickMat(8, 42, 29, '#8f8174'),
    stone: stoneMat('#c4b399'),
    sidewalk: stoneMat('#a7a49d', { tile: 3 }),
    asphalt: stoneMat('#3b3c3f', { joint: false, noise: 80 }),
    roof: stoneMat('#46433f', { joint: false, noise: 70 }),
    plaster: stoneMat('#d8cbb0', { joint: false, noise: 14, tile: 3 }),
    greenWall: stoneMat('#66705c', { joint: false, noise: 14, tile: 3 }),
    floor: plankMat('#8a5a32'),
    floorDark: plankMat('#5c3a22'),
    wood: plankMat('#5a351d', { tile: 1, planks: 5, rough: 0.5 }),
    woodLight: plankMat('#a97a48', { tile: 1, planks: 5 }),
    brownPaint: paintMat('#4a2c1c'),
    greenPaint: paintMat('#1f3a2d'),
    corniceGreen: paintMat('#3d5a4a', { wear: 'rgba(170,170,140,.35)' }),
    black: paintMat('#171718', { rough: 0.45, metal: 0.4, wear: 'rgba(120,70,40,.4)' }),
    metal: paintMat('#8d9296', { rough: 0.4, metal: 0.85, wear: 'rgba(110,70,40,.4)' }),
    tin: tinCeilingMat(),
    brass: std(0xc59b4a, 0.3, 0.9), chrome: std(0xd8dde2, 0.18, 1),
    silverPaint: std(0xaeb5bd, 0.28, 0.75), rubber: std(0x111112, 0.92),
    cream: std(0xe8dcc0, 0.7), red: std(0x8f2019, 0.55), blue: std(0x24466b, 0.55),
    teal: std(0x2e6b67, 0.4), orange: std(0xe4621c, 0.6), white: std(0xeeeae0, 0.6),
    cardboard: std(0x9a7747, 0.95), velvet: std(0x5b1425, 0.95), foliage: std(0x41622c, 0.9),
    bin: std(0x1f5a35, 0.55, 0.2), ceramic: std(0x3a5f8a, 0.15, 0.1), terracotta: std(0xa65a38, 0.9),
    glass: new THREE.MeshPhysicalMaterial({ color: 0xb8d2d8, roughness: 0.04, metalness: 0.1,
      transparent: true, opacity: 0.17, depthWrite: false, side: THREE.DoubleSide, clearcoat: 1 }),
    darkGlass: std(0x1d2a33, 0.08, 0.7),
    screen: std(0x0a1418, 0.2, 0, { emissive: 0x4fd0ff, emissiveIntensity: 0.9 }),
    bulbIn: std(0xfff0d0, 0.4, 0, { emissive: 0xffc877, emissiveIntensity: 1.5 }),
    bulbOut: std(0xfff0d0, 0.4, 0, { emissive: 0xffb65c, emissiveIntensity: 0 }),
    ...o
  };
}

/* ═══════════════════════════════ BUILDING ═══════════════════════════════ */
export function createBuilding(scene, materials = {}, options = {}) {
  const { position = new THREE.Vector3(), rotationY = 0, neighbor = true, siteProps = true } = options;
  seed = options.seed ?? 1337;
  const M = makeMaterials(materials);
  const group = new THREE.Group(); group.name = 'PawnAndAntiques';
  group.position.copy(position); group.rotation.y = rotationY;

  const buckets = new Map(), localBoxes = [], colliders = [], walkables = [], doors = [], pickables = [];
  const lights = { interior: new THREE.Group(), exterior: new THREE.Group() };
  group.add(lights.interior, lights.exterior);

  /* ── geometry helpers ── */
  function worldUV(g, tile) {
    const p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv;
    for (let i = 0; i < p.count; i++) {
      const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
      if (ax >= ay && ax >= az) uv.setXY(i, p.getZ(i) / tile, p.getY(i) / tile);
      else if (ay >= az) uv.setXY(i, p.getX(i) / tile, p.getZ(i) / tile);
      else uv.setXY(i, p.getX(i) / tile, p.getY(i) / tile);
    }
  }
  function add(geo, mat, x = 0, y = 0, z = 0, ry = 0, rx = 0, rz = 0) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')), new THREE.Vector3(1, 1, 1)));
    if (mat.userData.tile) worldUV(g, mat.userData.tile);
    if (!buckets.has(mat)) buckets.set(mat, []);
    buckets.get(mat).push(g);
  }
  const boxGeo = (w, h, d, r = 0) => r > 0
    ? new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2.1, h / 2.1, d / 2.1))
    : new THREE.BoxGeometry(w, h, d);
  const B = (mat, w, h, d, x, y, z, ry = 0, r = 0) => add(boxGeo(w, h, d, r), mat, x, y, z, ry);
  // box from min/max extents
  const E = (mat, x0, x1, y0, y1, z0, z1, r = 0) =>
    B(mat, x1 - x0, y1 - y0, z1 - z0, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, 0, r);
  const cyl = (mat, rt, rb, h, x, y, z, seg = 16, rx = 0, rz = 0) =>
    add(new THREE.CylinderGeometry(rt, rb, h, seg), mat, x, y, z, 0, rx, rz);
  const collide = (x0, x1, y0, y1, z0, z1) =>
    localBoxes.push(new THREE.Box3(new THREE.Vector3(x0, y0, z0), new THREE.Vector3(x1, y1, z1)));
  const solid = (mat, x0, x1, y0, y1, z0, z1, r = 0) => { E(mat, x0, x1, y0, y1, z0, z1, r); collide(x0, x1, y0, y1, z0, z1); };
  const hidden = new THREE.MeshBasicMaterial({ visible: false });
  function walk(x0, x1, top, z0, z1) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, 0.1, z1 - z0), hidden);
    m.position.set((x0 + x1) / 2, top - 0.05, (z0 + z1) / 2);
    m.userData.walkable = true; walkables.push(m); group.add(m);
  }
  function tube(mat, pts, rad = 0.04) {
    const curve = new THREE.CatmullRomCurve3(pts.map(p => new THREE.Vector3(...p)), false, 'catmullrom', 0.05);
    add(new THREE.TubeGeometry(curve, pts.length * 10, rad, 8), mat);
  }
  function plane(texture, w, h, x, y, z, ry = 0, { glow = 0, transparent = false } = {}) {
    const mat = new THREE.MeshStandardMaterial({ map: texture, roughness: 0.55, transparent,
      emissive: 0xffffff, emissiveMap: texture, emissiveIntensity: glow });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    m.position.set(x, y, z); m.rotation.y = ry; group.add(m);
    return m;
  }

  /* ── multi-material single meshes (doors + pickables) ── */
  function compound(parts) {
    const geos = [], mats = [];
    for (const [g, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0] of parts) {
      const q = g.index ? g.toNonIndexed() : g;
      q.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)).setPosition(x, y, z));
      geos.push(q); mats.push(mat);
    }
    const mesh = new THREE.Mesh(mergeGeometries(geos, true), mats);
    mesh.castShadow = !mats.includes(M.glass); mesh.receiveShadow = true;
    return mesh;
  }
  function prop(name, parts, x, y, z, ry = 0) {
    const m = compound(parts);
    m.name = name; m.position.set(x, y, z); m.rotation.y = ry;
    m.userData.pickable = true;
    pickables.push(m); group.add(m);
    return m;
  }
  const bx = (w, h, d, mat, x = 0, y = 0, z = 0, r = 0.01) => [boxGeo(w, h, d, r), mat, x, y, z];
  const cy = (rt, rb, h, mat, x = 0, y = 0, z = 0, rx = 0, rz = 0) =>
    [new THREE.CylinderGeometry(rt, rb, h, 14), mat, x, y, z, rx, 0, rz];
  const lathe = (pts, mat, x = 0, y = 0, z = 0) =>
    [new THREE.LatheGeometry(pts.map(p => new THREE.Vector2(...p)), 20), mat, x, y, z];
  const vaseParts = mat => [lathe([[0, 0], [.08, 0], [.14, .12], [.11, .26], [.045, .33], [.07, .4]], mat)];

  /* ── walls with openings ── */
  const wallPt = (w, u, n) => w.axis === 'x' ? [u, w.c + w.n * n] : [w.c + w.n * n, u];
  function wb(w, mat, u0, u1, y0, y1, n0, n1, r = 0) {
    const [xa, za] = wallPt(w, u0, n0), [xb, zb] = wallPt(w, u1, n1);
    E(mat, Math.min(xa, xb), Math.max(xa, xb), y0, y1, Math.min(za, zb), Math.max(za, zb), r);
  }
  function wcollide(w, u0, u1, y0, y1, n0, n1) {
    const [xa, za] = wallPt(w, u0, n0), [xb, zb] = wallPt(w, u1, n1);
    collide(Math.min(xa, xb), Math.max(xa, xb), y0, y1, Math.min(za, zb), Math.max(za, zb));
  }
  function wall(w) {
    const t = w.t ?? 0.35, open = w.open ?? [];
    const cuts = [...new Set([w.from, w.to, ...open.flatMap(o => [o.a, o.b])])].sort((a, b) => a - b);
    for (let i = 0; i < cuts.length - 1; i++) {
      const u0 = cuts[i], u1 = cuts[i + 1];
      const piece = (a, b) => {
        if (b - a < 0.01) return;
        wb(w, w.ext, u0, u1, a, b, -0.02, t / 2);
        wb(w, w.int, u0, u1, a, b, -t / 2, -0.02);
        wcollide(w, u0, u1, a, b, -t / 2, t / 2);
      };
      let y = w.y0;
      for (const o of open.filter(o => o.a <= u0 + 1e-3 && o.b >= u1 - 1e-3).sort((a, b) => a.y0 - b.y0)) {
        piece(y, o.y0); y = Math.max(y, o.y1);
      }
      piece(y, w.y1);
    }
    return w;
  }

  // Recessed double-hung window: frame, sash, mullions, sill, lintel/arch, glass
  function windowUnit(w, a, b, y0, y1, frame, { arch = true } = {}) {
    const f = 0.08, mid = (a + b) / 2;
    wb(w, frame, a, a + f, y0, y1, -0.06, 0.07, 0.012);
    wb(w, frame, b - f, b, y0, y1, -0.06, 0.07, 0.012);
    wb(w, frame, a, b, y1 - f, y1, -0.06, 0.07, 0.012);
    wb(w, frame, a, b, y0, y0 + f, -0.06, 0.07, 0.012);
    wb(w, frame, a + f, b - f, (y0 + y1) / 2 - 0.035, (y0 + y1) / 2 + 0.035, -0.03, 0.08, 0.01);
    wb(w, frame, mid - 0.018, mid + 0.018, y0 + f, y1 - f, -0.02, 0.04);
    wb(w, M.glass, a + f, b - f, y0 + f, y1 - f, 0.005, 0.015);
    wcollide(w, a, b, y0, y1, -0.04, 0.05);
    wb(w, M.stone, a - 0.12, b + 0.12, y0 - 0.13, y0, 0.02, 0.29, 0.02); // sill
    wb(w, M.wood, a - 0.05, b + 0.05, y0 - 0.05, y0 + 0.01, -0.25, -0.1, 0.01); // interior stool
    for (const [u0, u1] of [[a - 0.08, a], [b, b + 0.08]]) wb(w, M.wood, u0, u1, y0, y1 + 0.08, -0.2, -0.17);
    wb(w, M.wood, a - 0.08, b + 0.08, y1, y1 + 0.09, -0.2, -0.17);
    if (!arch) { wb(w, M.stone, a - 0.15, b + 0.15, y1, y1 + 0.24, 0.1, 0.22, 0.02); return; }
    const count = Math.ceil((b - a + 0.36) / 0.09), span = b - a + 0.36, rise = 0.2;
    for (let i = 0; i < count; i++) { // segmental soldier-brick arch
      const k = (i + 0.5) / count * 2 - 1, u = mid + k * span / 2;
      const slope = Math.atan(-4 * rise * k / span), [x, z] = wallPt(w, u, 0.19);
      const g = boxGeo(w.axis === 'x' ? 0.075 : 0.07, 0.27, w.axis === 'x' ? 0.07 : 0.075, 0.008);
      add(g, i === (count >> 1) ? M.stone : M.brickDark, x, y1 + 0.12 + rise * (1 - k * k), z,
        0, w.axis === 'z' ? -slope : 0, w.axis === 'x' ? slope : 0);
    }
  }

  /* ── doors ── */
  function makeDoor({ x, y, z, ry = 0, w = 1.2, h = 2.5, angle = 1.65, slide = 0, paint = M.wood, glazed = true }) {
    const pivot = new THREE.Group(); pivot.position.set(x, y, z); pivot.rotation.y = ry;
    const leaf = new THREE.Group(); pivot.add(leaf);
    const parts = [], s = 0.13;
    parts.push(bx(s, h, 0.07, paint, s / 2, h / 2), bx(s, h, 0.07, paint, w - s / 2, h / 2),
      bx(w - 2 * s, s, 0.07, paint, w / 2, h - s / 2), bx(w - 2 * s, 0.24, 0.07, paint, w / 2, 0.12),
      bx(w - 2 * s, 0.14, 0.07, paint, w / 2, 1.0));
    parts.push(bx(w - 2 * s, 0.7, 0.03, paint, w / 2, 0.59), bx(w - 2.8 * s, 0.5, 0.055, paint, w / 2, 0.59, 0, 0.02));
    if (glazed) parts.push(bx(w - 2 * s, h - 1.2, 0.012, M.glass, w / 2, (h + 0.94) / 2, 0, 0),
      bx(0.03, h - 1.2, 0.04, paint, w / 2, (h + 0.94) / 2));
    else parts.push(bx(w - 2 * s, h - 1.2, 0.035, paint, w / 2, (h + 0.94) / 2));
    for (const side of [-1, 1]) parts.push(
      bx(0.07, 0.24, 0.012, M.brass, w - 0.1, 1.08, side * 0.042),
      [new THREE.SphereGeometry(0.038, 14, 10), M.brass, w - 0.1, 1.08, side * 0.09]);
    const mesh = compound(parts); leaf.add(mesh);
    const door = { pivot, leaf, mesh, open: false, t: 0, angle, slide, box: new THREE.Box3(), state: -1 };
    for (const o of [pivot, leaf, mesh]) { o.userData.interactive = 'door'; o.userData.door = door; }
    doors.push(door); group.add(pivot);
    return door;
  }
  function doorBox(d) { // collider uses the closed or open pose (never the mid-swing AABB)
    const state = d.t > 0.5 ? 1 : 0;
    const p = d.leaf.position.x, r = d.leaf.rotation.y;
    d.leaf.position.x = state * d.slide; d.leaf.rotation.y = d.slide ? 0 : state * d.angle;
    d.pivot.updateWorldMatrix(true, true);
    d.box.setFromObject(d.mesh);
    d.leaf.position.x = p; d.leaf.rotation.y = r; d.pivot.updateWorldMatrix(true, true);
    d.state = state;
  }

  /* ════════ SHELL ════════ */
  const winOpen = (xs, y0, y1, w = 1.15) => xs.map(c => ({ a: c - w / 2, b: c + w / 2, y0, y1 }));
  const pawnUpper = winOpen([-6.5, -4, -1.5], 4.85, 6.65);
  const antUpper = winOpen([2.1, 4.25, 6.4], 4.95, 7.25);

  const frontP = wall({ axis: 'x', c: 5.825, n: 1, from: -8.5, to: 0.5, y0: 0, y1: 8.2, ext: M.brick, int: M.plaster,
    open: [{ a: -8, b: -5.3, y0: 0.7, y1: 3.25 }, { a: -5.1, b: -2.9, y0: 0, y1: 3.25 },
      { a: -2.7, b: 0, y0: 0.7, y1: 3.25 }, ...pawnUpper] });
  const frontA = wall({ axis: 'x', c: 5.825, n: 1, from: 0.5, to: 8, y0: 0, y1: 9.2, ext: M.brick, int: M.greenWall,
    open: [{ a: 1.1, b: 3.3, y0: 0, y1: 3.2 }, { a: 3.6, b: 7.4, y0: 0.7, y1: 3.2 }, ...antUpper] });
  const sideOpen = [{ a: 2.2, b: 4.4, y0: 0.9, y1: 3.0 }, { a: -3.2, b: -1.4, y0: 0.9, y1: 3.0 },
    ...winOpen([4.4, 0.4, -2, -4.3], 4.95, 6.95, 1.0)];
  const side = wall({ axis: 'z', c: 7.825, n: 1, from: -5.65, to: 5.65, y0: 0, y1: 9.0, ext: M.brick, int: M.greenWall, open: sideOpen });
  wall({ axis: 'z', c: -8.325, n: -1, from: -5.65, to: 5.65, y0: 0, y1: 8.2, ext: M.brickDark, int: M.plaster });
  const backWins = winOpen([-6, -0.6], 4.9, 6.5);
  const backP = wall({ axis: 'x', c: -5.825, n: -1, from: -8.5, to: 0.5, y0: 0, y1: 8.1, ext: M.brickDark, int: M.plaster,
    open: [{ a: -3.1, b: -1.9, y0: 0, y1: 2.5 }, ...backWins] });
  const backAW = winOpen([2.6, 5.8], 4.95, 6.95);
  const backA = wall({ axis: 'x', c: -5.825, n: -1, from: 0.5, to: 8, y0: 0, y1: 8.8, ext: M.brickDark, int: M.greenWall, open: backAW });
  const doorway = { a: 2.5, b: 3.7 };
  wall({ axis: 'z', c: 0.5, n: 1, from: -5.65, to: 5.65, y0: 0, y1: 7.5, ext: M.greenWall, int: M.plaster,
    open: [{ ...doorway, y0: 0, y1: 2.5 }, { ...doorway, y0: 4.1, y1: 6.6 }] });
  wall({ axis: 'z', c: 0.5, n: 1, from: -5.65, to: 5.65, y0: 7.5, y1: 9.0, ext: M.brick, int: M.brickDark });

  pawnUpper.forEach(o => windowUnit(frontP, o.a, o.b, o.y0, o.y1, M.brownPaint));
  antUpper.forEach(o => windowUnit(frontA, o.a, o.b, o.y0, o.y1, M.greenPaint));
  sideOpen.forEach(o => windowUnit(side, o.a, o.b, o.y0, o.y1, M.greenPaint));
  backWins.forEach(o => windowUnit(backP, o.a, o.b, o.y0, o.y1, M.brownPaint, { arch: false }));
  backAW.forEach(o => windowUnit(backA, o.a, o.b, o.y0, o.y1, M.brownPaint, { arch: false }));

  /* ── storefronts ── */
  function displayWindow(a, b, y1, paint, divisions) {
    const w = frontP, y0 = 0.7, tr = y1 - 0.55;
    wb(w, paint, a, b, y0, y0 + 0.1, -0.02, 0.21, 0.02);
    wb(w, paint, a, b, y1 - 0.1, y1, -0.02, 0.21, 0.02);
    wb(w, paint, a, b, tr - 0.05, tr + 0.05, -0.02, 0.2, 0.015);
    for (let i = 0; i <= divisions; i++) {
      const u = a + 0.04 + (b - a - 0.08) * i / divisions;
      wb(w, paint, u - 0.04, u + 0.04, y0, y1, 0, 0.19, 0.012);
    }
    for (let u = a + 0.3; u < b - 0.1; u += 0.3) wb(w, paint, u - 0.012, u + 0.012, tr, y1, 0.04, 0.1);
    wb(w, M.glass, a, b, y0, y1, 0.07, 0.082);
    wcollide(w, a, b, y0, y1, 0.03, 0.12);
    wb(w, M.stone, a - 0.05, b + 0.05, y0 - 0.08, y0, 0.1, 0.3, 0.02);
    // raised-panel stall riser
    wb(w, paint, a, b, 0.05, y0 - 0.08, 0.175, 0.215, 0.01);
    const n = Math.max(2, Math.round((b - a) / 0.9)), pw = (b - a) / n;
    for (let i = 0; i < n; i++) wb(w, paint, a + i * pw + 0.1, a + (i + 1) * pw - 0.1, 0.15, 0.52, 0.2, 0.25, 0.025);
    // interior display deck
    solid(M.woodLight, a, b, 0.04, 0.68, 5.05, 5.65, 0.02);
  }
  displayWindow(-8, -5.3, 3.25, M.brownPaint, 2);
  displayWindow(-2.7, 0, 3.25, M.brownPaint, 2);
  displayWindow(3.6, 7.4, 3.2, M.greenPaint, 3);

  function entrance(c, hw, top, paint) {
    for (const s of [-1, 1]) {
      const edge = c + s * hw, inner = c + s * 0.62;
      const [x0, x1] = [Math.min(edge, inner), Math.max(edge, inner)];
      E(paint, x0, x1, 0.04, 0.7, 5.12, 5.2, 0.01);
      E(M.glass, x0, x1, 0.7, 2.55, 5.155, 5.167);
      E(paint, inner - 0.045, inner + 0.045, 0.04, top, 5.1, 5.22, 0.01);
      collide(x0 - 0.03, x1 + 0.03, 0, top, 5.1, 5.22);
      // alcove returns
      E(paint, edge - 0.05, edge + 0.05, 0.04, 0.7, 5.15, 6.02, 0.01);
      E(M.glass, edge - 0.006, edge + 0.006, 0.7, top, 5.2, 5.98);
      E(paint, edge - 0.06, edge + 0.06, 0.04, top, 5.94, 6.06, 0.015);
      collide(edge - 0.05, edge + 0.05, 0, top, 5.15, 6.02);
    }
    E(paint, c - hw, c + hw, 2.55, 2.65, 5.1, 5.22, 0.01);
    E(M.glass, c - hw, c + hw, 2.65, top - 0.06, 5.155, 5.167);
    E(paint, c - hw, c + hw, top - 0.07, top, 5.1, 5.22, 0.01);
    collide(c - hw, c + hw, 2.55, top, 5.1, 5.22);
    E(M.stone, c - hw, c + hw, -0.02, 0.045, 5.1, 6.15, 0.01);
    makeDoor({ x: c - 0.57, y: 0.05, z: 5.16, w: 1.14, paint });
  }
  entrance(-4, 1.1, 3.25, M.brownPaint);
  entrance(2.2, 1.1, 3.2, M.greenPaint);

  // Pilasters with plinths, flutes and capitals
  for (const [x, paint] of [[-8.3, M.brownPaint], [-5.2, M.brownPaint], [-2.8, M.brownPaint], [0.2, M.brownPaint],
    [0.85, M.greenPaint], [3.45, M.greenPaint], [7.75, M.greenPaint]]) {
    E(paint, x - 0.13, x + 0.13, 0, 3.35, 6.0, 6.13, 0.02);
    E(M.stone, x - 0.17, x + 0.17, 0, 0.28, 6.0, 6.18, 0.025);
    E(paint, x - 0.18, x + 0.18, 3.2, 3.38, 6.0, 6.2, 0.03);
    for (const dx of [-0.055, 0.055]) E(paint, x + dx - 0.022, x + dx + 0.022, 0.4, 3.05, 6.12, 6.155, 0.01);
  }

  /* ── signs, cornices, parapets ── */
  function signBoard(x0, x1, y0, y1, texture, paint) {
    E(paint, x0 - 0.1, x1 + 0.1, y0 - 0.06, y1 + 0.06, 6.0, 6.17, 0.025);
    E(paint, x0 - 0.2, x1 + 0.2, y1 + 0.06, y1 + 0.17, 6.0, 6.3, 0.035);
    plane(texture, x1 - x0, y1 - y0, (x0 + x1) / 2, (y0 + y1) / 2, 6.176, 0, { glow: 0.04 });
    for (let x = x0 + 0.8; x < x1; x += 1.9) { // gooseneck lamps
      tube(M.black, [[x, y1 + 0.45, 6.0], [x, y1 + 0.62, 6.25], [x, y1 + 0.5, 6.52], [x, y1 + 0.35, 6.55]], 0.018);
      add(new THREE.ConeGeometry(0.12, 0.13, 16, 1, true), M.black, x, y1 + 0.3, 6.55);
      add(new THREE.SphereGeometry(0.05, 10, 8), M.bulbOut, x, y1 + 0.26, 6.55);
    }
  }
  signBoard(-7.2, -1.2, 3.48, 4.38, signTex(1536, 232, '#151312', [['PAWN SHOP', 0.54, 0.66]]), M.black);
  signBoard(1.5, 7.0, 3.45, 4.35, signTex(1408, 232, '#17281f', [['ANTIQUES', 0.54, 0.68]]), M.greenPaint);

  function cornice(x0, x1, y, mat, z = 6) {
    E(M.brickDark, x0, x1, y - 0.55, y - 0.42, z, z + 0.07);
    for (let x = x0 + 0.1; x < x1 - 0.1; x += 0.22) { // corbelled dentils
      E(M.brick, x, x + 0.11, y - 0.42, y - 0.3, z, z + 0.08);
      E(M.brick, x, x + 0.11, y - 0.3, y - 0.18, z, z + 0.14);
    }
    E(M.brickDark, x0, x1, y - 0.18, y - 0.05, z, z + 0.18);
    E(mat, x0 - 0.08, x1 + 0.08, y - 0.05, y + 0.08, z - 0.4, z + 0.28, 0.03);
    E(M.stone, x0 - 0.12, x1 + 0.12, y + 0.08, y + 0.17, z - 0.42, z + 0.33, 0.025);
  }
  cornice(-8.5, 0.45, 8.2, M.stone);
  cornice(0.55, 8, 9.2, M.brownPaint);
  for (let x = 0.9; x < 7.8; x += 0.85) { // scrolled brackets
    E(M.brownPaint, x - 0.06, x + 0.06, 8.55, 9.15, 6.0, 6.12, 0.02);
    E(M.brownPaint, x - 0.06, x + 0.06, 8.9, 9.15, 6.1, 6.25, 0.04);
  }
  E(M.stone, -8.5, 0.5, 4.5, 4.62, 6.0, 6.09, 0.02);
  E(M.stone, 0.5, 8, 4.55, 4.67, 6.0, 6.09, 0.02);
  // copings
  E(M.stone, 7.6, 8.12, 9.0, 9.14, -5.9, 5.9, 0.03);
  E(M.stone, -8.6, -8.1, 8.2, 8.32, -5.9, 5.9, 0.03);
  E(M.stone, -8.55, 0.45, 8.1, 8.2, -6.05, -5.6, 0.02);
  E(M.stone, 0.45, 8.1, 8.8, 8.92, -6.05, -5.6, 0.02);
  E(M.stone, 0.28, 0.72, 9.0, 9.12, -5.65, 5.65, 0.02);
  // corner quoins + foundation
  for (let y = 0.3, i = 0; y < 8.4; y += 0.32, i++) {
    const L = i % 2 ? 0.28 : 0.46;
    E(M.brickDark, 8 - L, 8.04, y, y + 0.28, 6.0, 6.04, 0.008);
    E(M.brickDark, 8.0, 8.04, y, y + 0.28, 6.04 - L, 6.04, 0.008);
  }
  E(M.stone, 8.0, 8.07, 0, 0.35, -6, 6, 0.015);
  E(M.stone, 0.5, 8, 0, 0.3, -6.07, -6.0, 0.015);

  /* ── side-wall sign, hanging sign, window lettering ── */
  E(M.wood, 8.0, 8.06, 4.75, 7.35, 1.35, 3.45, 0.02);
  plane(signTex(512, 640, '#ddd2b6', [['ANTIQUES', .17, .12], ['&', .31, .1], ['COLLECTIBLES', .45, .09],
    ['BUY · SELL', .65, .08], ['TRADE', .78, .09]], { fg: '#3a2416' }), 1.9, 2.45, 8.066, 6.05, 2.4, Math.PI / 2);

  tube(M.black, [[7.85, 5.05, 6.0], [7.85, 5.05, 7.25]], 0.028);
  tube(M.black, [[7.85, 4.35, 6.0], [7.85, 4.6, 6.45], [7.85, 5.02, 7.0]], 0.018);
  add(new THREE.TorusGeometry(0.17, 0.014, 8, 24), M.black, 7.85, 4.82, 6.3, Math.PI / 2);
  for (const z of [6.45, 7.05]) cyl(M.black, 0.008, 0.008, 0.2, 7.85, 4.95, z, 6);
  E(M.black, 7.81, 7.89, 4.0, 4.86, 6.3, 7.2, 0.035);
  const hang = signTex(512, 480, '#1a1a17', [['ANTIQUES', .4, .2], ['EST. 1952', .68, .11]]);
  plane(hang, 0.82, 0.76, 7.895, 4.43, 6.75, Math.PI / 2);
  plane(hang, 0.82, 0.76, 7.805, 4.43, 6.75, -Math.PI / 2);

  const decal = (lines, x, y, w, h) =>
    plane(signTex(512, 256, null, lines, { border: false, wear: false }), w, h, x, y, 5.92, 0, { transparent: true, glow: 0.25 });
  decal([['WE BUY GOLD', .35, .25], ['CASH LOANS', .7, .22]], -6.65, 2.25, 1.8, 0.9);
  decal([['JEWELRY · TOOLS', .35, .2], ['GUITARS', .7, .24]], -1.35, 2.25, 1.8, 0.9);
  decal([['RARE FINDS', .35, .25], ['& CURIOS', .7, .22]], 5.5, 2.25, 1.8, 0.9);

  /* ── downspouts, conduits, meters ── */
  for (const [x, z, top] of [[0.5, 6.14, 7.7], [8.13, -5.4, 8.6], [-8.0, -6.13, 7.8]]) {
    tube(M.metal, [[x, top, z], [x, 0.35, z], [x + 0.18, 0.12, z]], 0.055);
    B(M.metal, 0.26, 0.24, 0.2, x, top + 0.08, z, 0, 0.03);
    for (let y = 1; y < top; y += 1.6) B(M.black, 0.15, 0.04, 0.15, x, y, z);
  }
  for (let i = 0; i < 3; i++) {
    const x = 3 + i * 0.55;
    B(M.metal, 0.4, 0.55, 0.18, x, 1.45, -6.1, 0, 0.03);
    cyl(M.chrome, 0.12, 0.12, 0.06, x, 1.52, -6.22, 16, Math.PI / 2);
    tube(M.metal, [[x, 1.72, -6.05], [x, 3.6, -6.05], [x + 0.3, 4.3, -6.05]], 0.025);
  }

  /* ════════ FLOORS, CEILINGS, ROOFS ════════ */
  E(M.sidewalk, -8.5, 8, -0.12, 0.0, -6, 6);
  E(M.floor, -8.15, 0.33, 0, 0.04, -5.65, 5.65);
  E(M.floorDark, 0.33, 7.65, 0, 0.04, -5.65, 5.65);
  walk(-8.5, 8, 0.04, -6.3, 6.3);
  const upper = [[-6.9, 0.33, -5.65, 5.65], [-8.15, -6.9, -5.65, -4.66], [-8.15, -6.9, 1.5, 5.65], [0.33, 7.65, -5.65, 5.65]];
  upper.forEach(([x0, x1, z0, z1], i) => {
    E(M.tin, x0, x1, 3.88, 3.92, z0, z1);
    E(M.wood, x0, x1, 3.92, 4.06, z0, z1);
    E(i === 3 ? M.floorDark : M.floor, x0, x1, 4.06, 4.1, z0, z1);
    walk(x0, x1, 4.1, z0, z1);
  });
  for (const [x0, x1, z0, z1] of [[-8.15, -0.96, -5.65, 5.65], [-0.96, 0.33, -5.65, -3.54], [-0.96, 0.33, 1.5, 5.65]]) {
    E(M.plaster, x0, x1, 7.28, 7.34, z0, z1);
    E(M.roof, x0, x1, 7.34, 7.5, z0, z1);
    walk(x0, x1, 7.5, z0, z1);
  }
  E(M.plaster, 0.67, 7.65, 8.18, 8.24, -5.65, 5.65);
  E(M.roof, 0.67, 7.65, 8.24, 8.4, -5.65, 5.65);
  for (let z = -4.5; z <= 4.5; z += 1.8) { // exposed ceiling beams upstairs
    E(M.wood, -8.15, -1.0, 7.12, 7.28, z - 0.07, z + 0.07, 0.015);
    E(M.wood, 0.67, 7.65, 8.02, 8.18, z - 0.07, z + 0.07, 0.015);
  }
  // baseboards + crown (skipping doorways)
  for (const y of [0.04, 4.1]) {
    for (const [x0, x1] of [[-8.15, 0.33], [0.67, 7.65]]) E(M.wood, x0, x1, y, y + 0.14, -5.65, -5.62);
    for (const x of [-8.15, 0.295, 0.675, 7.615]) for (const [z0, z1] of [[-5.65, 2.45], [3.75, 5.65]])
      E(M.wood, x, x + 0.035, y, y + 0.14, z0, z1);
    for (const x of [0.29, 0.66]) {
      for (const z of [2.46, 3.74]) E(M.wood, x, x + 0.05, y, y + 2.5, z - 0.05, z + 0.05, 0.01);
      E(M.wood, x, x + 0.05, y + 2.45, y + 2.57, 2.42, 3.78, 0.01);
    }
  }

  /* ════════ STAIRS ════════ */
  function stair(x0, x1, zStart, yStart, rise, steps, railX) {
    const run = 0.28, len = steps * run, h = rise / steps;
    for (let i = 0; i < steps; i++) {
      const z1 = zStart - i * run, top = yStart + (i + 1) * h;
      E(M.wood, x0, x1, top - 0.05, top, z1 - run - 0.02, z1 + 0.02, 0.012);
      E(M.brownPaint, x0, x1, top - h, top - 0.05, z1 - 0.04, z1 - 0.01);
      E(M.brownPaint, railX - 0.025, railX + 0.025, yStart, top - 0.02, z1 - run, z1); // closed stringer
      cyl(M.black, 0.014, 0.014, 0.92, railX, top + 0.44, z1 - run / 2, 8);
      collide(railX - 0.04, railX + 0.04, yStart, top + 0.95, z1 - run, z1);
    }
    tube(M.wood, [[railX, yStart + 0.95, zStart + 0.05], [railX, yStart + rise + 0.95, zStart - len]], 0.035);
    B(M.wood, 0.11, 1.1, 0.11, railX, yStart + 0.55, zStart + 0.05, 0, 0.02);
    collide(x0, x1, yStart, yStart + rise - 0.4, zStart - len - 0.04, zStart - len + 0.02);
    // smooth invisible walking ramp
    const g = new THREE.BufferGeometry(), zT = zStart - len, yT = yStart + rise;
    g.setAttribute('position', new THREE.Float32BufferAttribute(
      [x0, yStart, zStart, x1, yStart, zStart, x1, yT, zT, x0, yT, zT], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]); g.computeVertexNormals();
    const ramp = new THREE.Mesh(g, hidden); ramp.userData.walkable = true;
    walkables.push(ramp); group.add(ramp);
  }
  stair(-8.15, -6.95, 1.5, 0.04, 4.06, 22, -6.9);
  stair(-0.92, 0.32, 1.5, 4.1, 3.4, 18, -0.96);
  // upper-floor guard rails
  collide(-6.94, -6.86, 4.1, 5.15, -4.66, 1.5);
  E(M.wood, -6.95, -6.85, 5.05, 5.13, -4.6, 1.55, 0.02);
  for (let z = -4.6; z <= 1.55; z += 0.2) cyl(M.black, 0.014, 0.014, 0.98, -6.9, 4.58, z, 8);
  E(M.wood, -8.15, -6.86, 5.05, 5.13, 1.51, 1.6, 0.02);
  for (let x = -8.05; x < -6.9; x += 0.19) cyl(M.black, 0.014, 0.014, 0.98, x, 4.58, 1.55, 8);
  collide(-8.15, -6.86, 4.1, 5.15, 1.51, 1.59);

  /* ════════ ROOF: bulkhead, HVAC, vents, chimneys ════════ */
  const bulk = wall({ axis: 'z', c: -1.05, n: -1, t: 0.16, from: -4.65, to: 1.65, y0: 7.5, y1: 10,
    ext: M.brickDark, int: M.plaster, open: [{ a: -4.5, b: -3.6, y0: 7.5, y1: 9.7 }] });
  for (const z of [1.65, -4.65]) wall({ axis: 'x', c: z, n: Math.sign(z), t: 0.16, from: -1.13, to: 0.33, y0: 7.5, y1: 10, ext: M.brickDark, int: M.plaster });
  E(M.metal, -1.25, 0.45, 10, 10.12, -4.82, 1.82, 0.03);
  wb(bulk, M.metal, -4.62, -3.48, 9.7, 9.8, 0.02, 0.22, 0.02);
  makeDoor({ x: -1.05, y: 7.51, z: -3.6, ry: Math.PI / 2, w: 0.9, h: 2.18, paint: M.metal, glazed: false });

  function hvac(x, y, z, w, d) {
    solid(M.metal, x - w / 2, x + w / 2, y + 0.15, y + 1.0, z - d / 2, z + d / 2, 0.05);
    for (const dx of [-w / 2 + 0.15, w / 2 - 0.15]) E(M.black, x + dx - 0.06, x + dx + 0.06, y, y + 0.15, z - d / 2, z + d / 2);
    for (let v = 0.3; v < 0.9; v += 0.09) E(M.black, x - w / 2 + 0.1, x + w / 2 - 0.1, y + v, y + v + 0.03, z + d / 2, z + d / 2 + 0.02);
    add(new THREE.TorusGeometry(0.34, 0.035, 8, 28), M.black, x, y + 1.02, z, 0, Math.PI / 2);
    for (let a = 0; a < Math.PI; a += Math.PI / 6) B(M.black, 0.68, 0.015, 0.025, x, y + 1.04, z, a);
  }
  hvac(-5.5, 7.5, -2.5, 1.7, 1.3); hvac(4, 8.4, -2, 2, 1.5);
  tube(M.metal, [[-4.65, 8.1, -2.5], [-3.6, 8.1, -2.5], [-3.6, 7.5, -2.5]], 0.17);
  for (const [x, y, z] of [[-6.8, 7.5, 2.5], [-3, 7.5, 3.2], [2, 8.4, 2], [6, 8.4, -4]]) {
    cyl(M.metal, 0.11, 0.13, 0.65, x, y + 0.32, z); cyl(M.black, 0.23, 0.23, 0.05, x, y + 0.72, z);
  }
  for (const [x, z, top] of [[7.35, -3, 10.2], [-7.8, -4.8, 9.1]]) {
    solid(M.brickDark, x - 0.3, x + 0.3, 7.5, top, z - 0.45, z + 0.45);
    E(M.stone, x - 0.38, x + 0.38, top, top + 0.12, z - 0.53, z + 0.53, 0.02);
    for (const dz of [-0.2, 0.2]) cyl(M.terracotta, 0.11, 0.13, 0.35, x, top + 0.28, z + dz);
  }

  /* ════════ DOORS (interior / rear / sliding) ════════ */
  makeDoor({ x: 0.5, y: 0.05, z: 3.7, ry: Math.PI / 2, w: 1.2, h: 2.43, paint: M.wood });
  makeDoor({ x: -3.08, y: 0.05, z: -5.84, w: 1.16, h: 2.43, angle: -1.65, paint: M.metal, glazed: false });
  wall({ axis: 'x', c: -2, n: 1, t: 0.14, from: 0.67, to: 7.65, y0: 4.1, y1: 8.18, ext: M.greenWall, int: M.greenWall,
    open: [{ a: 3.2, b: 4.5, y0: 4.1, y1: 6.55 }] });
  E(M.black, 3.1, 5.95, 6.62, 6.67, -1.9, -1.86);
  makeDoor({ x: 3.15, y: 4.12, z: -1.87, w: 1.4, h: 2.47, slide: 1.35, paint: M.woodLight, glazed: false });

  /* ════════ INTERIOR FURNISHING ════════ */
  const goods = [M.red, M.blue, M.teal, M.cream, M.wood, M.brass, M.black, M.ceramic];
  // Open shelving. ry = 0 faces +Z
  function shelf(x, y, z, ry, w, kind) {
    const c = Math.cos(ry), s = Math.sin(ry);
    const at = (lx, lz) => [x + lx * c + lz * s, z - lx * s + lz * c];
    const part = (mat, sx, sy, sz, lx, ly, lz = 0) => { const [px, pz] = at(lx, lz); B(mat, sx, sy, sz, px, y + ly, pz, ry, 0.012); };
    for (const lx of [-w / 2, w / 2]) part(M.wood, 0.06, 2.2, 0.5, lx, 1.1);
    part(M.brownPaint, w, 2.2, 0.03, 0, 1.1, -0.25);
    [0.12, 0.65, 1.18, 1.71, 2.2].forEach((h, row) => {
      part(M.wood, w, 0.045, 0.5, 0, h);
      if (row === 4) return;
      for (let lx = -w / 2 + 0.28; lx < w / 2 - 0.2; lx += 0.45) {
        const [px, pz] = at(lx, 0.04), py = y + h + 0.025, mat = pick(goods);
        if (rnd() < 0.16) continue;
        if (kind === 'antique') {
          const r = rnd();
          if (r < 0.45) prop('vase', vaseParts(mat), px, py, pz);
          else if (r < 0.65) prop('clock', [bx(.26, .24, .12, M.wood, 0, .12), cy(.085, .085, .02, M.cream, 0, .13, .065, Math.PI / 2)], px, py, pz, ry);
          else for (let i = 0; i < 4; i++) B(pick(goods), 0.055, rr(0.22, 0.34), 0.22, px + c * i * 0.065, py + 0.14, pz - s * i * 0.065, ry);
        } else {
          const r = rnd();
          if (r < 0.3) prop('radio', [bx(.34, .22, .16, mat, 0, .11, 0, .03), cy(.065, .065, .02, M.metal, -.08, .11, .085, Math.PI / 2), bx(.12, .05, .01, M.cream, .08, .14, .085)], px, py, pz, ry);
          else if (r < 0.55) prop('drill', [bx(.24, .1, .09, pick([M.orange, M.teal]), 0, .2), bx(.08, .17, .07, M.black, -.03, .085), cy(.018, .018, .09, M.chrome, .16, .2, 0, 0, Math.PI / 2)], px, py, pz, ry);
          else if (r < 0.75) prop('camera', [bx(.2, .13, .09, M.black, 0, .065), cy(.05, .05, .07, M.chrome, 0, .065, .075, Math.PI / 2)], px, py, pz, ry);
          else B(pick([M.cardboard, M.black, M.blue]), rr(.25, .38), rr(.2, .36), .3, px, py + 0.14, pz, ry, 0.015);
        }
      }
    });
    const hw = Math.abs(c) * w / 2 + Math.abs(s) * 0.27, hd = Math.abs(s) * w / 2 + Math.abs(c) * 0.27;
    collide(x - hw, x + hw, y, y + 2.25, z - hd, z + hd);
  }
  // Pawn ground floor
  shelf(-5.5, 0.04, -5.35, 0, 2.2, 'pawn'); shelf(-0.55, 0.04, -5.35, 0, 1.5, 'pawn');
  shelf(0.03, 0.04, -2.6, -Math.PI / 2, 2.4, 'pawn'); shelf(0.03, 0.04, 0.2, -Math.PI / 2, 2.4, 'pawn');

  function showcase(x0, x1, z0, z1) {
    solid(M.wood, x0, x1, 0.04, 0.7, z0, z1, 0.025);
    E(M.velvet, x0 + .05, x1 - .05, 0.7, 0.72, z0 + .05, z1 - .05);
    E(M.glass, x0, x1, 1.06, 1.072, z0, z1); E(M.glass, x0, x1, 0.72, 1.06, z1 - .012, z1);
    for (const x of [x0 + .02, x1 - .02]) for (const z of [z0 + .02, z1 - .02]) E(M.brass, x - .015, x + .015, .7, 1.08, z - .015, z + .015);
    E(M.brass, x0, x1, 1.055, 1.085, z1 - .03, z1); E(M.brass, x0, x1, 1.055, 1.085, z0, z0 + .03);
    collide(x0, x1, 0.7, 1.09, z0, z1);
    for (let x = x0 + .18; x < x1 - .12; x += .2) {
      add(new THREE.TorusGeometry(rr(.025, .05), .007, 8, 18), pick([M.brass, M.chrome]), x, 0.73, (z0 + z1) / 2 + rr(-.12, .12), 0, Math.PI / 2);
      add(new THREE.OctahedronGeometry(.018), pick([M.red, M.teal, M.chrome]), x + .07, 0.74, (z0 + z1) / 2 + rr(-.15, .15));
    }
  }
  showcase(-5.8, -4.0, -2.5, -1.85); showcase(-4.0, -2.2, -2.5, -1.85);
  prop('cashRegister', [bx(.46, .14, .4, M.brass, 0, .07, 0, .03), bx(.4, .2, .24, M.brass, 0, .22, -.05, .05),
    bx(.28, .12, .05, M.cream, 0, .38, -.08), bx(.3, .03, .14, M.black, 0, .19, .13)], -2.7, 1.085, -2.2, Math.PI);
  solid(M.black, -4.9, -4.1, 0.04, 1.3, -5.6, -4.95, 0.06); // floor safe
  add(new THREE.TorusGeometry(0.13, 0.022, 8, 24), M.chrome, -4.5, 0.82, -4.93);
  B(M.brass, 0.05, 0.22, 0.05, -4.25, 0.8, -4.92);

  function guitarParts(bodyMat) {
    const s = new THREE.Shape();
    s.moveTo(0, 0); s.bezierCurveTo(.25, 0, .24, .28, .12, .31); s.bezierCurveTo(.21, .4, .15, .52, 0, .5);
    s.bezierCurveTo(-.15, .52, -.21, .4, -.12, .31); s.bezierCurveTo(-.24, .28, -.25, 0, 0, 0);
    return [[new THREE.ExtrudeGeometry(s, { depth: .07, bevelThickness: .012, bevelSize: .012, bevelSegments: 2 }), bodyMat, 0, 0, -.035],
      bx(.055, .5, .035, M.wood, 0, .73, .02), bx(.1, .16, .03, M.black, 0, 1.04, .02),
      cy(.052, .052, .01, M.black, 0, .3, .05, Math.PI / 2), bx(.1, .03, .02, M.black, 0, .14, .055), bx(.012, .86, .004, M.chrome, 0, .57, .06)];
  }
  [-4.9, -4.35, -3.8, -3.25].forEach(x => prop('guitar', guitarParts(pick([M.woodLight, M.red, M.blue, M.black])), x, 2.35, -5.56));
  E(M.wood, -5.3, -2.95, 2.28, 2.33, -5.65, -5.45, .01);
  for (const [x, z] of [[-6.3, -3.8], [-6.3, -3.0]]) { // amps
    prop('amplifier', [bx(.6, .5, .32, M.black, 0, .25, 0, .04), bx(.5, .32, .01, M.cardboard, 0, .2, .165), bx(.5, .07, .02, M.chrome, 0, .43, .165)], x, .04, z, Math.PI / 2);
  }
  // window merchandise
  prop('guitar', guitarParts(M.red), -6.0, .68, 5.3);
  prop('tv', [bx(.7, .5, .4, M.wood, 0, .33, 0, .05), bx(.48, .36, .01, M.darkGlass, -.06, .34, .205), bx(.3, .08, .24, M.black, 0, .04)], -7.2, .68, 5.3);
  prop('mantelClock', [bx(.4, .3, .15, M.wood, 0, .15, 0, .05), cy(.1, .1, .02, M.cream, 0, .17, .08, Math.PI / 2)], -2.1, .68, 5.3);
  prop('brassLamp', [cy(.11, .13, .03, M.brass, 0, .015), cy(.015, .015, .4, M.brass, 0, .22), cy(.08, .18, .18, M.cream, 0, .46)], -1.3, .68, 5.3);
  prop('toolbox', [bx(.5, .22, .24, M.red, 0, .11, 0, .03), bx(.24, .03, .04, M.chrome, 0, .27), bx(.03, .06, .04, M.chrome, -.11, .24), bx(.03, .06, .04, M.chrome, .11, .24)], -.55, .68, 5.3);
  [4.2, 4.9, 5.7, 6.6].forEach((x, i) => prop('vase', vaseParts([M.ceramic, M.terracotta, M.teal, M.cream][i]), x, .68, 5.32));

  // Antiques ground floor
  function rug(x0, x1, y, z0, z1) { E(M.velvet, x0, x1, y, y + .008, z0, z1); E(M.brass, x0 + .12, x1 - .12, y + .008, y + .01, z0 + .12, z1 - .12); E(M.velvet, x0 + .18, x1 - .18, y + .01, y + .012, z0 + .18, z1 - .18); }
  rug(2.6, 6, .04, -1.8, 1.4);
  function table(x, y, z, w, d, h = .76) {
    E(M.wood, x - w / 2, x + w / 2, y + h - .06, y + h, z - d / 2, z + d / 2, .02);
    for (const dx of [-1, 1]) for (const dz of [-1, 1])
      add(new THREE.LatheGeometry([[.02, 0], [.045, .04], [.028, .15], [.05, .45], [.035, h - .06]].map(p => new THREE.Vector2(...p)), 12), M.wood, x + dx * (w / 2 - .1), y, z + dz * (d / 2 - .1));
    collide(x - w / 2, x + w / 2, y, y + h, z - d / 2, z + d / 2);
  }
  const chair = (x, y, z, ry, mat = M.wood) => prop('chair', [
    bx(.46, .06, .46, mat, 0, .46, 0, .02), bx(.4, .035, .38, M.velvet, 0, .505),
    ...[-.19, .19].flatMap(dx => [cy(.022, .016, .45, mat, dx, .225, .19), bx(.045, 1.0, .045, mat, dx, .5, -.2)]),
    bx(.42, .1, .03, mat, 0, .94, -.2), bx(.12, .36, .02, mat, 0, .7, -.2)], x, y, z, ry);
  table(4.3, .04, -.2, 1.8, 1.0);
  chair(3.7, .04, -1.05, 0); chair(4.9, .04, -1.05, 0); chair(3.7, .04, .65, Math.PI); chair(4.9, .04, .65, Math.PI);
  [3.9, 4.7].forEach(x => prop('candlestick', [cy(.07, .09, .03, M.brass, 0, .015), cy(.015, .02, .28, M.brass, 0, .17), cy(.022, .022, .14, M.cream, 0, .38)], x, .8, -.2));
  prop('gramophone', [bx(.4, .18, .4, M.wood, 0, .09, 0, .03), cy(.17, .17, .015, M.black, 0, .19),
    lathe([[.015, 0], [.04, .12], [.1, .24], [.22, .33]], M.brass, .1, .24, -.05)], 4.3, .8, -.2);
  shelf(7.35, .04, .4, -Math.PI / 2, 2.4, 'antique'); shelf(7.35, .04, -4.6, -Math.PI / 2, 1.8, 'antique');
  shelf(1.6, .04, -5.35, 0, 1.6, 'antique');
  // armoire
  solid(M.wood, 2.7, 4.2, .12, 2.3, -5.6, -4.95, .03);
  E(M.wood, 2.62, 4.28, 2.3, 2.45, -5.65, -4.88, .05);
  for (const x of [3.08, 3.82]) { E(M.wood, x - .3, x + .3, .35, 2.1, -4.95, -4.92, .015); E(M.brass, x + (x < 3.45 ? .22 : -.26), x + (x < 3.45 ? .26 : -.22), 1.15, 1.35, -4.92, -4.89); }
  // grandfather clock
  solid(M.wood, 4.9, 5.4, .04, .6, -5.55, -5.2, .03); solid(M.wood, 4.98, 5.32, .6, 1.7, -5.55, -5.25, .02);
  solid(M.wood, 4.9, 5.4, 1.7, 2.3, -5.55, -5.2, .05);
  cyl(M.cream, .17, .17, .03, 5.15, 2.0, -5.19, 28, Math.PI / 2);
  B(M.black, .015, .12, .01, 5.15, 2.05, -5.17); B(M.black, .09, .015, .01, 5.19, 2.0, -5.17);
  cyl(M.brass, .07, .07, .02, 5.15, .95, -5.23, 18, Math.PI / 2); E(M.glass, 5.02, 5.28, .72, 1.6, -5.24, -5.23);
  showcase(5.2, 7.0, -3.3, -2.7);
  prop('globe', [cy(.14, .17, .04, M.wood, 0, .02), cy(.02, .02, .14, M.brass, 0, .1), [new THREE.SphereGeometry(.19, 24, 16), M.teal, 0, .34, 0]], 5.6, 1.085, -3.0);
  function chest(x, y, z, ry) {
    prop('trunk', [bx(.9, .4, .5, M.wood, 0, .2, 0, .04), bx(.92, .14, .52, M.brownPaint, 0, .46, 0, .06),
      bx(.06, .55, .53, M.brass, -.28, .27), bx(.06, .55, .53, M.brass, .28, .27), bx(.1, .12, .02, M.brass, 0, .36, .27)], x, y, z, ry);
  }
  chest(6.7, .04, 4.4, 0);
  // framed paintings
  function painting(x, y, z, ry, w, h) {
    const [c, g] = cv(256, 200);
    const sky = g.createLinearGradient(0, 0, 0, 200); sky.addColorStop(0, pick(['#7f9bb0', '#c99a68', '#59687a'])); sky.addColorStop(1, '#e4d2a8');
    fill(g, sky, 0, 0, 256, 200);
    for (const [col, base] of [['#5d6e58', 120], ['#4a5238', 145], ['#3a321f', 172]]) {
      g.fillStyle = col; g.beginPath(); g.moveTo(0, 200);
      for (let i = 0; i <= 256; i += 32) g.lineTo(i, base + rr(-22, 16));
      g.lineTo(256, 200); g.fill();
    }
    B(M.brass, w + .12, h + .12, .04, x, y, z, ry, .02);
    plane(tex(c, true), w, h, x + Math.sin(ry) * .025, y, z + Math.cos(ry) * .025, ry);
  }
  painting(7.62, 2.2, -.0 + 1.6, -Math.PI / 2, .6, .5);
  painting(.7, 2.0, -.5, Math.PI / 2, 1.2, .9); painting(.7, 2.3, -2.4, Math.PI / 2, .7, .9); painting(.7, 1.9, 1.3, Math.PI / 2, .8, .6);
  painting(6.4, 2.2, -5.62, 0, 1.1, .85);

  // Upper pawn: stockroom + office
  for (const x of [-5.3, -3.2]) for (const z of [-3.0, -.3]) {
    for (const dx of [-.55, .55]) for (const dz of [-.9, .9]) E(M.metal, x + dx - .025, x + dx + .025, 4.1, 6.3, z + dz - .025, z + dz + .025);
    for (const h of [4.3, 5.0, 5.7, 6.3]) {
      E(M.metal, x - .57, x + .57, h - .025, h, z - .92, z + .92);
      if (h < 6.3) for (let dz = -.6; dz <= .6; dz += .6)
        prop('box', [bx(.55, rr(.3, .45), .45, M.cardboard, 0, .2, 0, .02), bx(.56, .02, .08, M.cream, 0, .3)], x + rr(-.15, .15), h, z + dz, rr(-.15, .15));
    }
    collide(x - .58, x + .58, 4.1, 6.3, z - .93, z + .93);
  }
  for (let i = 0; i < 5; i++) { // lockers
    const x = -5.4 + i * .5;
    solid(M.metal, x, x + .48, 4.1, 6.05, -5.62, -5.15, .02);
    for (let k = 0; k < 4; k++) E(M.black, x + .1, x + .38, 5.75 - k * .06, 5.77 - k * .06, -5.15, -5.14);
    E(M.chrome, x + .38, x + .41, 5.0, 5.14, -5.15, -5.12);
  }
  table(-4, 4.1, 3.9, 1.7, .85);
  E(M.black, -4.45, -3.75, 4.98, 5.42, 4.05, 4.1, .015); E(M.screen, -4.42, -3.78, 5.01, 5.39, 4.044, 4.05);
  E(M.black, -4.14, -4.06, 4.86, 5.0, 4.1, 4.14);
  E(M.black, -4.35, -3.85, 4.86, 4.885, 3.68, 3.86, .008);
  chair(-4, 4.1, 3.0, 0, M.black);
  prop('mug', [cy(.045, .04, .1, M.red, 0, .05), [new THREE.TorusGeometry(.03, .008, 8, 16), M.red, .05, .05, 0]], -3.4, 4.86, 3.8);
  prop('extinguisher', [cy(.09, .09, .46, M.red, 0, .23), cy(.03, .05, .08, M.black, 0, .5), bx(.14, .025, .03, M.chrome, .04, .56)], -6.5, 4.1, 5.3);
  prop('extinguisher', [cy(.09, .09, .46, M.red, 0, .23), cy(.03, .05, .08, M.black, 0, .5), bx(.14, .025, .03, M.chrome, .04, .56)], -1.3, .04, -5.3);

  // Upper antiques: parlour (front) + restoration workshop (back)
  rug(2.4, 6.4, 4.1, 1, 4.6);
  solid(M.velvet, 3.2, 5.6, 4.28, 4.55, 3.9, 4.75, .1); solid(M.velvet, 3.2, 5.6, 4.5, 5.15, 4.65, 4.95, .14);
  for (const x of [3.2, 5.6]) solid(M.velvet, x - .16, x + .16, 4.28, 4.85, 3.9, 4.9, .13);
  for (const x of [3.2, 5.6]) for (const z of [4, 4.8]) cyl(M.wood, .04, .025, .18, x, 4.19, z);
  table(4.4, 4.1, 2.7, 1.1, .6, .45);
  prop('teapot', [lathe([[0, 0], [.09, 0], [.12, .08], [.08, .15], [.03, .17], [.035, .2], [0, .21]], M.ceramic), cy(.015, .025, .14, M.ceramic, .14, .1, 0, 0, -.8)], 4.4, 4.55, 2.7);
  // antique iron bed
  solid(M.white, 6.0, 7.45, 4.45, 4.72, -.9, 1.3, .1); E(M.red, 5.97, 7.48, 4.55, 4.76, -.9, .6, .06);
  E(M.white, 6.15, 7.3, 4.72, 4.86, .8, 1.2, .07);
  for (const [z, h] of [[-1, 1.0], [1.4, 1.35]]) {
    for (let x = 6.0; x <= 7.46; x += .242) cyl(M.black, .015, .015, h, x, 4.1 + h / 2, z, 8);
    tube(M.brass, [[6, 4.1 + h, z], [7.45, 4.1 + h, z]], .028);
    collide(5.98, 7.47, 4.1, 4.1 + h, z - .04, z + .04);
  }
  painting(7.62, 6.0, 2.6, -Math.PI / 2, .9, .7);
  table(2.4, 4.1, -5.1, 2.2, .75, .9);
  E(M.wood, 1.3, 3.5, 5.5, 6.3, -5.65, -5.61);
  for (let x = 1.5; x < 3.4; x += .25) {
    cyl(M.metal, .015, .015, rr(.25, .45), x, 5.9, -5.58, 8);
    B(M.black, .11, .06, .04, x, 6.14, -5.58);
  }
  prop('hammer', [cy(.018, .018, .32, M.woodLight, 0, .025, 0, 0, Math.PI / 2), bx(.06, .05, .14, M.metal, .17, .025)], 1.9, 5.0, -5.0, .3);
  prop('paintCan', [cy(.09, .09, .18, M.metal, 0, .09), cy(.092, .092, .09, M.blue, 0, .08)], 2.8, 5.0, -5.15);
  chair(5.6, 4.1, -4.4, -.7); chair(6.4, 4.1, -4.8, .5); chest(1.4, 4.1, -2.7, 0); chest(6.6, 4.1, -2.7, Math.PI);
  prop('barrel', [lathe([[0, 0], [.27, 0], [.33, .4], [.27, .8], [0, .8]], M.woodLight),
    ...[.12, .68].map(y => [new THREE.TorusGeometry(.295, .018, 8, 28), M.black, 0, y, 0, Math.PI / 2])], 7.1, 4.1, -5.1);

  /* ════════ LIGHTS ════════ */
  function lamp(grp, x, y, z, intensity, dist, color = 0xffd09a) {
    const l = new THREE.PointLight(color, intensity, dist, 2);
    l.position.set(x, y, z); l.userData.base = intensity; grp.add(l);
  }
  function pendant(x, ceil, z, drop, light = true) {
    cyl(M.black, .008, .008, drop, x, ceil - drop / 2, z, 6);
    add(new THREE.ConeGeometry(.26, .2, 24, 1, true), M.brass, x, ceil - drop - .08, z);
    add(new THREE.SphereGeometry(.075, 14, 10), M.bulbIn, x, ceil - drop - .17, z);
    if (light) lamp(lights.interior, x, ceil - drop - .35, z, 14, 11);
  }
  pendant(-4, 3.88, 1.8, .6); pendant(-4, 3.88, -3, .6); pendant(-1.4, 3.88, 3.8, .7, false);
  pendant(4.2, 3.88, -3, .6); pendant(5.8, 3.88, 3.5, .7, false);
  // chandelier
  cyl(M.brass, .012, .012, .7, 4.3, 3.52, -.2, 8);
  add(new THREE.TorusGeometry(.45, .022, 8, 36), M.brass, 4.3, 3.12, -.2, 0, Math.PI / 2);
  for (let i = 0; i < 8; i++) {
    const a = i * Math.PI / 4, x = 4.3 + Math.cos(a) * .45, z = -.2 + Math.sin(a) * .45;
    tube(M.brass, [[4.3, 3.2, -.2], [(4.3 + x) / 2, 3.02, (z - .2) / 2], [x, 3.12, z]], .012);
    cyl(M.cream, .02, .02, .1, x, 3.18, z, 8);
    add(new THREE.SphereGeometry(.032, 8, 8), M.bulbIn, x, 3.27, z);
  }
  lamp(lights.interior, 4.3, 3.0, -.2, 18, 12);
  for (const [x, y, z] of [[-4.2, 7.1, -1.6], [-4, 7.1, 3.4], [4.2, 8.0, 2.4], [3.5, 8.0, -4]]) {
    E(M.metal, x - .62, x + .62, y, y + .07, z - .18, z + .18, .02);
    E(M.bulbIn, x - .56, x + .56, y - .012, y, z - .13, z + .13);
    lamp(lights.interior, x, y - .25, z, 14, 10, 0xfff0d8);
  }
  lamp(lights.exterior, -4, 4.6, 7.0, 16, 10); lamp(lights.exterior, 4.2, 4.6, 7.0, 16, 10);
  function sconce(x, y, z, n) {
    B(M.black, .16, .3, .06, x, y, z, 0, .02);
    B(M.black, .24, .05, .24, x, y + .22, z + n * .13, 0, .015);
    B(M.bulbOut, .14, .22, .14, x, y + .06, z + n * .13, 0, .03);
  }
  sconce(-8.3, 2.6, 6.18, 1); sconce(7.75, 2.6, 6.18, 1);
  sconce(-3.5, 2.7, -6.04, -1); lamp(lights.exterior, -3.5, 2.8, -6.6, 12, 8);

  /* ════════ SITE: sidewalk, street furniture, car, trees ════════ */
  if (siteProps) {
    E(M.sidewalk, -15.5, 11, -.12, 0, 6, 9.6);
    E(M.stone, -15.5, 11, -.12, .02, 9.6, 9.85, .02);
    E(M.asphalt, -15.5, 11, -.12, -.08, 9.85, 15);
    walk(-15.5, 11, 0, 6, 9.85); walk(-15.5, 11, -.08, 9.85, 15);
    for (let x = -14; x < 10; x += 3) E(M.cream, x, x + 1.5, -.08, -.075, 14.3, 14.42);
    // lamp post
    cyl(M.black, .16, .22, .4, .5, .2, 9.1); cyl(M.black, .06, .09, 3.9, .5, 2.3, 9.1);
    for (const y of [.45, 1.3, 4.2]) add(new THREE.TorusGeometry(.1, .025, 8, 18), M.black, .5, y, 9.1, 0, Math.PI / 2);
    cyl(M.bulbOut, .2, .13, .4, .5, 4.5, 9.1, 6); add(new THREE.ConeGeometry(.3, .22, 6), M.black, .5, 4.82, 9.1);
    add(new THREE.SphereGeometry(.05, 8, 8), M.black, .5, 4.97, 9.1);
    for (let a = 0; a < 6; a++) cyl(M.black, .012, .012, .45, .5 + Math.cos(a * 1.047) * .17, 4.5, 9.1 + Math.sin(a * 1.047) * .17, 6);
    lamp(lights.exterior, .5, 4.4, 9.1, 35, 16);
    collide(.3, .7, 0, 4.5, 8.9, 9.3);
    // sandwich boards
    const aframe = (x, z, ry, lines) => {
      const [c, g] = cv(256, 360); g.drawImage(signTex(256, 360, '#1d211e', lines, { fg: '#eee8d5' }).image, 0, 0);
      const face = new THREE.MeshStandardMaterial({ map: tex(c, true), roughness: .8 });
      prop('signBoard', [
        [boxGeo(.62, .95, .04), M.wood, 0, .46, .17, -.34], [boxGeo(.62, .95, .04), M.wood, 0, .46, -.17, .34],
        [new THREE.PlaneGeometry(.52, .8), face, 0, .469, .195, -.34]], x, 0, z, ry);
    };
    aframe(-2.3, 7.3, .2, [['OPEN', .25, .17], ['WE BUY', .55, .12], ['GOLD', .72, .14]]);
    aframe(3.7, 7.7, -.25, [['ANTIQUES', .25, .12], ['NEW FINDS', .55, .09], ['COME IN', .74, .1]]);
    // sidewalk antiques display
    table(5.3, 0, 6.85, 1.5, .65, .72);
    [4.75, 5.15, 5.85].forEach(x => prop('vase', vaseParts(pick([M.ceramic, M.terracotta, M.brass])), x, .72, 6.85));
    prop('lantern', [bx(.18, .04, .18, M.black, 0, .02), bx(.13, .2, .13, M.glass, 0, .14), bx(.2, .05, .2, M.black, 0, .26)], 5.5, .72, 6.9);
    chair(6.8, 0, 6.9, -.4); chair(-5.8, 0, 6.65, .3); chest(7.3, 0, 7.6, -.3); chest(-7, 0, 6.7, .1);
    prop('crate', [bx(.55, .4, .45, M.woodLight, 0, .2), bx(.57, .05, .47, M.wood, 0, .1), bx(.57, .05, .47, M.wood, 0, .32)], 4.6, 0, 7.55, .4);
    // bench
    for (let i = 0; i < 4; i++) { E(M.wood, -8, -6.2, .45, .49, 8.5 + i * .13, 8.6 + i * .13, .01); if (i < 3) E(M.wood, -8, -6.2, .6 + i * .14, .7 + i * .14, 8.42, 8.46, .01); }
    for (const x of [-7.9, -6.3]) { E(M.black, x - .03, x + .03, 0, .45, 8.5, 9.0); E(M.black, x - .03, x + .03, 0, 1.0, 8.4, 8.46); }
    collide(-8, -6.2, 0, 1, 8.4, 9.02);
    // planters
    for (const x of [-8.1, .75, 8.4]) {
      prop('planter', [cy(.23, .17, .4, M.terracotta, 0, .2),
        ...Array.from({ length: 9 }, () => [new THREE.IcosahedronGeometry(rr(.09, .15), 1), M.foliage, rr(-.14, .14), rr(.43, .62), rr(-.14, .14)])],
        x, 0, 6.5);
    }
    // green trash bin
    prop('trashBin', [bx(.7, 1.0, .72, M.bin, 0, .55, 0, .09), bx(.76, .09, .8, M.bin, 0, 1.09, 0, .04),
      bx(.5, .05, .05, M.black, 0, 1.1, -.43), cy(.09, .09, .08, M.rubber, -.34, .09, -.3, 0, Math.PI / 2), cy(.09, .09, .08, M.rubber, .34, .09, -.3, 0, Math.PI / 2)], 9, 0, 7);
    // rear dumpster + cones
    solid(M.bin, 3.8, 5.8, .15, 1.3, -7.6, -6.6, .06); E(M.black, 3.75, 5.85, 1.3, 1.4, -7.65, -6.55, .03);
    for (const x of [-1.2, -.5]) prop('cone', [bx(.36, .04, .36, M.rubber, 0, .02), cy(.025, .14, .6, M.orange, 0, .34), cy(.066, .089, .1, M.white, 0, .37)], x, 0, -7);
    // parked silver sedan
    const cx = -9.2, cz = 11.4;
    const profile = pts => { const s = new THREE.Shape(); s.moveTo(...pts[0]); pts.slice(1).forEach(p => p.length === 4 ? s.quadraticCurveTo(...p) : s.lineTo(...p)); return s; };
    const ex = (s, depth, mat, bevel) => add(new THREE.ExtrudeGeometry(s, { depth, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 4, curveSegments: 16 }), mat, cx, 0, cz - depth / 2);
    ex(profile([[-2.2, .35], [2.15, .35], [2.3, .55, 2.25, .75], [1.9, .95, 1.1, 1.0], [-1.6, 1.05], [-2.25, 1.0, -2.25, .75]]), 1.6, M.silverPaint, .1);
    ex(profile([[-1.5, 1.08], [1.0, 1.05], [.4, 1.55], [-.1, 1.62, -.7, 1.55], [-1.15, 1.45]]), 1.42, M.darkGlass, .06);
    ex(profile([[-1.05, 1.56], [.33, 1.58], [-.2, 1.66, -.8, 1.6]]), 1.44, M.silverPaint, .05);
    for (const dz of [-.78, .78]) B(M.silverPaint, .08, .5, .04, cx - .35, 1.32, cz + dz);
    for (const dx of [-1.45, 1.45]) for (const dz of [-.82, .82]) {
      cyl(M.rubber, .36, .36, .24, cx + dx, .28, cz + dz, 28, Math.PI / 2);
      cyl(M.chrome, .22, .22, .26, cx + dx, .28, cz + dz, 20, Math.PI / 2);
      for (let a = 0; a < Math.PI; a += Math.PI / 5) add(boxGeo(.4, .035, .28), M.metal, cx + dx, .28, cz + dz, 0, 0, a);
    }
    for (const dz of [-.55, .55]) { B(M.white, .06, .14, .3, cx + 2.34, .72, cz + dz, 0, .025); B(M.red, .06, .16, .28, cx - 2.32, .82, cz + dz, 0, .025); }
    collide(cx - 2.35, cx + 2.4, 0, 1.65, cz - .95, cz + .95);
    // trees with alpha-card foliage
    const [lc, lx] = cv(128);
    for (let i = 0; i < 60; i++) { lx.fillStyle = `hsl(${rr(75, 110)},${rr(30, 55)}%,${rr(22, 42)}%)`; lx.beginPath(); lx.ellipse(rr(18, 110), rr(18, 110), rr(6, 13), rr(3, 7), rr(0, 3), 0, 7); lx.fill(); }
    const leafMat = new THREE.MeshStandardMaterial({ map: tex(lc, true), alphaTest: .5, side: THREE.DoubleSide, roughness: .9 });
    for (const [x, z] of [[-13.5, 8.8], [10.4, 2]]) {
      cyl(M.wood, .12, .2, 3, x, 1.5, z, 10);
      for (let i = 0; i < 6; i++) tube(M.wood, [[x, 2.4, z], [x + rr(-.5, .5), 3.3, z + rr(-.5, .5)], [x + rr(-1.2, 1.2), rr(3.8, 5), z + rr(-1.2, 1.2)]], .045);
      const inst = new THREE.InstancedMesh(new THREE.PlaneGeometry(.55, .55), leafMat, 650), d = new THREE.Object3D();
      for (let i = 0; i < 650; i++) {
        const v = new THREE.Vector3(rr(-1, 1), rr(-1, 1), rr(-1, 1)).normalize().multiplyScalar(Math.cbrt(rnd()) * 1.8);
        d.position.set(x + v.x, 4.4 + v.y * .9, z + v.z); d.rotation.set(rr(-1.5, 1.5), rr(0, 6.3), rr(-1, 1)); d.updateMatrix(); inst.setMatrixAt(i, d.matrix);
      }
      inst.castShadow = true; group.add(inst);
      collide(x - .2, x + .2, 0, 3, z - .2, z + .2);
    }
  }

  /* ── neighbouring facade (exterior shell only, not enterable) ── */
  if (neighbor) {
    solid(M.brickDark, -15.5, -8.52, 0, 7.7, -5.5, 5.8);
    for (const x of [-14.3, -12, -9.9]) {
      E(M.cream, x - .65, x + .65, 4.7, 6.55, 5.8, 5.86, .015);
      E(M.darkGlass, x - .55, x + .55, 4.8, 6.45, 5.86, 5.875);
      E(M.cream, x - .55, x + .55, 5.6, 5.66, 5.87, 5.9); E(M.stone, x - .75, x + .75, 4.57, 4.7, 5.8, 5.97, .02);
      E(M.stone, x - .75, x + .75, 6.55, 6.78, 5.8, 5.92, .02);
    }
    E(M.corniceGreen, -15.6, -8.55, 7.35, 7.6, 5.8, 6.15, .04); E(M.corniceGreen, -15.65, -8.55, 7.6, 7.85, 5.7, 6.3, .06);
    for (let x = -15.3; x < -8.7; x += .55) E(M.corniceGreen, x, x + .14, 7.05, 7.35, 5.8, 6.05, .025);
    E(M.greenPaint, -15.3, -8.8, .1, 3.2, 5.8, 5.9, .02);
    for (let x = -15.1; x < -9.3; x += 1.55) E(M.darkGlass, x, x + 1.4, .8, 2.65, 5.9, 5.915);
    add(boxGeo(6.4, .06, 1.35), M.corniceGreen, -12.05, 3.25, 6.45, 0, .38);
    for (let x = -15.1; x < -8.9; x += .4) add(new THREE.CircleGeometry(.2, 12, Math.PI, Math.PI), M.corniceGreen, x, 3.0, 7.08);
  }

  /* ════════ FINALISE ════════ */
  for (const [mat, geos] of buckets) {
    const mesh = new THREE.Mesh(mergeGeometries(geos, false), mat);
    mesh.castShadow = !mat.transparent; mesh.receiveShadow = true;
    if (mat.transparent) mesh.renderOrder = 2;
    group.add(mesh);
    geos.forEach(g => g.dispose());
  }
  scene.add(group);

  /* ── public API ── */
  function refreshColliders() { // call after moving the group. Use 90° rotation steps for exact AABBs
    group.updateMatrixWorld(true);
    colliders.length = 0;
    for (const b of localBoxes) colliders.push(b.clone().applyMatrix4(group.matrixWorld));
    for (const d of doors) { doorBox(d); colliders.push(d.box); }
  }
  refreshColliders();

  function toggleDoor(object) {
    for (let o = object; o; o = o.parent) if (o.userData.door) { o.userData.door.open = !o.userData.door.open; return true; }
    return false;
  }
  const api = {
    group, colliders, walkables, doors, pickables, lights, materials: M, refreshColliders, toggleDoor,
    interact(raycaster, maxDistance = 3) {
      const hit = raycaster.intersectObjects(doors.map(d => d.pivot), true)[0];
      return !!hit && hit.distance <= maxDistance && toggleDoor(hit.object);
    },
    update(dt) {
      for (const d of doors) {
        const goal = d.open ? 1 : 0;
        if (d.t === goal) continue;
        d.t = THREE.MathUtils.clamp(d.t + (d.open ? dt : -dt) * 1.8, 0, 1);
        const e = d.t * d.t * (3 - 2 * d.t);
        if (d.slide) d.leaf.position.x = e * d.slide; else d.leaf.rotation.y = e * d.angle;
        if ((d.t > 0.5 ? 1 : 0) !== d.state) doorBox(d);
      }
    },
    setTimeOfDay(hour) {
      const sun = Math.sin((hour - 6) / 12 * Math.PI);
      const night = 1 - THREE.MathUtils.smoothstep(sun, -0.05, 0.35);
      lights.interior.children.forEach(l => l.intensity = l.userData.base * (0.35 + 0.65 * night));
      lights.exterior.children.forEach(l => { l.intensity = l.userData.base * night; l.visible = night > 0.01; });
      M.bulbOut.emissiveIntensity = 3 * night;
      M.bulbIn.emissiveIntensity = 0.8 + 1.6 * night;
    },
    dispose() {
      scene.remove(group);
      group.traverse(o => {
        o.geometry?.dispose();
        for (const m of [].concat(o.material || [])) {
          ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap'].forEach(k => m[k]?.dispose());
          m.dispose();
        }
      });
    }
  };
  api.setTimeOfDay(14);
  group.userData.api = api;
  return api;
}