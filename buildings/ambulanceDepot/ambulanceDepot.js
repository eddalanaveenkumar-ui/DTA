// ambulanceDepot.js : Three.js r160+ ES module
// Units are metres. Origin (0,0,0) = centre of the building footprint at ground level. Front faces +Z.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/* ───────────────────────── Procedural PBR textures ───────────────────────── */
let seed = 1337;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const rr = (a, b) => a + rnd() * (b - a);

function canvas(w, h = w) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  return [c, c.getContext('2d', { willReadFrequently: true })];
}
function tex(c, srgb = false) {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
function normalFromHeight(hc, strength) {
  const w = hc.width, h = hc.height;
  const src = hc.getContext('2d').getImageData(0, 0, w, h).data;
  const [c, g] = canvas(w, h);
  const out = g.createImageData(w, h);
  const H = (x, y) => src[(((y + h) % h) * w + ((x + w) % w)) * 4] / 255;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const dx = (H(x - 1, y) - H(x + 1, y)) * strength;
    const dy = (H(x, y + 1) - H(x, y - 1)) * -strength;
    const l = Math.hypot(dx, dy, 1), i = (y * w + x) * 4;
    out.data[i] = (dx / l * 0.5 + 0.5) * 255;
    out.data[i + 1] = (-dy / l * 0.5 + 0.5) * 255;
    out.data[i + 2] = (1 / l * 0.5 + 0.5) * 255;
    out.data[i + 3] = 255;
  }
  g.putImageData(out, 0, 0);
  return c;
}
const grey = v => `rgb(${v},${v},${v})`;
function speckle(g, S, n, alpha, size = 2) {
  for (let i = 0; i < n; i++) {
    g.fillStyle = rnd() > 0.5 ? `rgba(255,255,255,${alpha})` : `rgba(0,0,0,${alpha})`;
    g.fillRect(rnd() * S, rnd() * S, rr(1, size), rr(1, size));
  }
}
/** Build a full PBR material. `draw(color, height, rough, metal, size)` paints the maps. */
function pbr({ size = 512, tile = 2, base, rough = 0.8, metal = 0, grain = 0.05, bump = 2, draw }) {
  const [cc, c] = canvas(size), [hc, h] = canvas(size), [rc, r] = canvas(size), [mc, m] = canvas(size);
  c.fillStyle = base; c.fillRect(0, 0, size, size);
  h.fillStyle = grey(128); h.fillRect(0, 0, size, size);
  r.fillStyle = grey(rough * 255 | 0); r.fillRect(0, 0, size, size);
  m.fillStyle = grey(metal * 255 | 0); m.fillRect(0, 0, size, size);
  speckle(c, size, size * 24, grain);
  speckle(h, size, size * 16, 0.12);
  speckle(r, size, size * 6, 0.08, 4);
  draw?.(c, h, r, m, size);
  const mat = new THREE.MeshStandardMaterial({
    map: tex(cc, true), normalMap: tex(normalFromHeight(hc, bump)),
    roughnessMap: tex(rc), metalnessMap: tex(mc), roughness: 1, metalness: 1,
  });
  mat.userData.tile = tile;
  return mat;
}
function stains(c, S, n, color = '80,70,55') {
  for (let i = 0; i < n; i++) {
    const x = rnd() * S, y = rnd() * S, r = rr(S * 0.02, S * 0.12);
    const gr = c.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, `rgba(${color},${rr(0.03, 0.12)})`); gr.addColorStop(1, `rgba(${color},0)`);
    c.fillStyle = gr; c.fillRect(x - r, y - r, r * 2, r * 2);
  }
}
function seams(c, h, S, nx, ny, w = 3, dark = 'rgba(60,60,60,.45)') {
  for (let i = 0; i < nx; i++) { c.fillStyle = dark; c.fillRect(i * S / nx, 0, w, S); h.fillStyle = grey(50); h.fillRect(i * S / nx, 0, w, S); }
  for (let j = 0; j < ny; j++) { c.fillStyle = dark; c.fillRect(0, j * S / ny, S, w); h.fillStyle = grey(50); h.fillRect(0, j * S / ny, S, w); }
}
const flat = (color, roughness = 0.6, metalness = 0, extra = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });

function decal(w, h, paint, extra = {}) {
  const [c, g] = canvas(w, h); paint(g, w, h);
  const m = new THREE.MeshStandardMaterial({
    map: tex(c, true), transparent: true, alphaTest: 0.15, roughness: 0.55,
    polygonOffset: true, polygonOffsetFactor: -2, ...extra,
  });
  m.userData.keepUV = true;
  return m;
}
function textDecal(text, color, w = 1024, h = 128, bg = null) {
  return decal(w, h, g => {
    if (bg) { g.fillStyle = bg; g.fillRect(0, 0, w, h); }
    g.fillStyle = color; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = `900 ${h * 0.72}px "Arial Narrow", Arial, sans-serif`;
    g.fillText(text, w / 2, h / 2 + h * 0.03, w * 0.97);
  });
}
function starOfLife() {
  return decal(256, 256, g => {
    g.translate(128, 128); g.fillStyle = '#1556a8';
    for (let i = 0; i < 3; i++) { g.fillRect(-28, -118, 56, 236); g.rotate(Math.PI / 3); }
    g.strokeStyle = '#fff'; g.lineWidth = 10; g.lineCap = 'round';
    g.beginPath(); g.moveTo(0, -80); g.lineTo(0, 80); g.stroke();
    g.beginPath();
    for (let t = 0; t <= 1; t += 0.02) g.lineTo(Math.sin(t * Math.PI * 4) * 18 * (1 - t * 0.4), -60 + t * 125);
    g.stroke();
  });
}

function makeMaterials() {
  seed = 1337;
  const M = {};
  M.wall = pbr({ size: 1024, tile: 4, base: '#cfd0cb', rough: 0.72, grain: 0.035, bump: 3, draw(c, h, r, m, S) {
    seams(c, h, S, 4, 2, 4);
    for (let x = 0; x < S; x += 32) { h.fillStyle = grey(150); h.fillRect(x, 0, 14, S); c.fillStyle = 'rgba(255,255,255,.06)'; c.fillRect(x, 0, 14, S); }
    for (let i = 0; i < 90; i++) { c.fillStyle = `rgba(90,85,75,${rr(0.02, 0.07)})`; c.fillRect(rnd() * S, rnd() * S, rr(1, 4), rr(30, 180)); }
    stains(c, S, 40);
  } });
  M.office = pbr({ size: 1024, tile: 4, base: '#dcdad3', rough: 0.85, bump: 2.5, draw(c, h, r, m, S) { seams(c, h, S, 2, 4, 3); stains(c, S, 35); } });
  M.plinth = pbr({ tile: 2, base: '#8b8b86', rough: 0.9, grain: 0.1, draw(c, h, r, m, S) { seams(c, h, S, 2, 1); stains(c, S, 30, '40,35,25'); } });
  M.inner = pbr({ tile: 3, base: '#e6e5df', rough: 0.9, grain: 0.02, bump: 1, draw(c, h, r, m, S) { stains(c, S, 8); } });
  M.floor = pbr({ size: 1024, tile: 5, base: '#878984', rough: 0.45, grain: 0.07, bump: 1, draw(c, h, r, m, S) {
    seams(c, h, S, 1, 1, 3); stains(c, S, 60, '20,18,12');
    for (let i = 0; i < 14; i++) { c.strokeStyle = 'rgba(25,25,25,.12)'; c.lineWidth = rr(8, 20); c.beginPath(); c.arc(rnd() * S, rnd() * S, rr(100, 400), rnd() * 6, rnd() * 6); c.stroke(); }
  } });
  M.tile = pbr({ tile: 2.4, base: '#b9b4a8', rough: 0.35, grain: 0.06, draw(c, h, r, m, S) { seams(c, h, S, 4, 4, 2); } });
  M.ceiling = pbr({ tile: 2.4, base: '#e9e8e3', rough: 0.95, grain: 0.08, draw(c, h, r, m, S) { seams(c, h, S, 4, 4, 3); } });
  M.asphalt = pbr({ size: 1024, tile: 8, base: '#4a4c4e', rough: 0.93, grain: 0.18, bump: 3, draw(c, h, r, m, S) {
    stains(c, S, 50, '10,10,10');
    for (let i = 0; i < 9; i++) { let x = rnd() * S, y = rnd() * S; c.strokeStyle = 'rgba(15,15,15,.5)'; c.lineWidth = 1.5; c.beginPath(); c.moveTo(x, y); for (let k = 0; k < 14; k++) c.lineTo(x += rr(-18, 30), y += rr(-22, 22)); c.stroke(); }
  } });
  M.concrete = pbr({ tile: 3, base: '#aaa9a3', rough: 0.88, grain: 0.1, draw(c, h, r, m, S) { seams(c, h, S, 2, 2, 3); stains(c, S, 25); } });
  M.grass = pbr({ tile: 4, base: '#54682f', rough: 1, grain: 0.2, bump: 4, draw(c, h, r, m, S) {
    for (let i = 0; i < 6000; i++) { c.fillStyle = `hsl(${rr(65, 100)},${rr(30, 55)}%,${rr(18, 40)}%)`; c.fillRect(rnd() * S, rnd() * S, 2, rr(3, 9)); }
  } });
  M.roof = pbr({ tile: 4, base: '#76787a', rough: 0.9, grain: 0.14, draw(c, h, r, m, S) { seams(c, h, S, 3, 1, 5); stains(c, S, 30, '30,30,25'); } });
  M.door = pbr({ tile: 2, base: '#6d7378', rough: 0.48, metal: 0.55, grain: 0.04, draw(c, h, r, m, S) {
    for (let y = 0; y < S; y += 64) { h.fillStyle = grey(175); h.fillRect(0, y, S, 20); c.fillStyle = 'rgba(255,255,255,.05)'; c.fillRect(0, y, S, 20); }
    stains(c, S, 25); for (let i = 0; i < 60; i++) { m.fillStyle = grey(40); m.fillRect(rnd() * S, rr(S * 0.8, S), rr(2, 12), 2); }
  } });
  M.steel = pbr({ tile: 1, base: '#a7abad', rough: 0.38, metal: 0.85, draw(c, h, r, m, S) { stains(c, S, 18, '90,55,30'); } });
  M.wood = pbr({ tile: 1.5, base: '#9a7048', rough: 0.55, draw(c, h, r, m, S) {
    for (let i = 0; i < 500; i++) { c.fillStyle = `rgba(60,35,15,${rr(0.05, 0.25)})`; c.fillRect(rnd() * S, rnd() * S, rr(40, 200), rr(1, 3)); }
  } });
  M.trim = flat(0x3d444a, 0.45, 0.6);
  M.coping = flat(0x9aa0a4, 0.4, 0.7);
  M.red = flat(0xb3211d, 0.45, 0.1);
  M.white = flat(0xf1f1ee, 0.28, 0.15);
  M.black = flat(0x17181a, 0.7);
  M.rubber = flat(0x101011, 0.95);
  M.yellow = flat(0xe4b51c, 0.6);
  M.orange = flat(0xe85a12, 0.6);
  M.blue = flat(0x1e4f8f, 0.5, 0.2);
  M.green = flat(0x2c5a43, 0.55, 0.4);
  M.fabric = flat(0x34506b, 0.95);
  M.linen = flat(0xdde2e6, 0.95);
  M.line = flat(0xd9d9d2, 0.8);
  M.bark = flat(0x4d3b2a, 1);
  M.glass = new THREE.MeshPhysicalMaterial({ color: 0x8fb4c4, roughness: 0.04, metalness: 0.1, transparent: true, opacity: 0.28, side: THREE.DoubleSide, depthWrite: false, clearcoat: 1 });
  M.autoGlass = flat(0x1d2b36, 0.06, 0.8);
  M.lamp = flat(0xfff3d6, 0.4, 0, { emissive: 0xffdca0, emissiveIntensity: 0.2 });
  M.panel = flat(0xffffff, 0.4, 0, { emissive: 0xf2f6ff, emissiveIntensity: 0.9 });
  M.beaconR = flat(0xd01515, 0.25, 0, { emissive: 0xff1a1a, emissiveIntensity: 0.4 });
  M.beaconB = flat(0x1550d0, 0.25, 0, { emissive: 0x1a55ff, emissiveIntensity: 0.4 });
  M.screen = decal(512, 288, (g, w, h) => {
    g.fillStyle = '#071a2b'; g.fillRect(0, 0, w, h);
    g.strokeStyle = '#1d6f8c'; for (let i = 0; i < 26; i++) { g.beginPath(); g.moveTo(rnd() * w, rnd() * h); g.lineTo(rnd() * w, rnd() * h); g.stroke(); }
    for (let i = 0; i < 9; i++) { g.fillStyle = i % 3 ? '#3fe08a' : '#ff5040'; g.beginPath(); g.arc(rnd() * w, rnd() * h, 6, 0, 7); g.fill(); }
    g.fillStyle = '#cfe8ff'; g.font = 'bold 22px monospace'; g.fillText('CAD DISPATCH  •  UNITS 7/8', 14, 28);
  }, { emissive: 0xffffff, emissiveIntensity: 0.6 });
  M.screen.emissiveMap = M.screen.map;
  M.sign = textDecal('AMBULANCE DEPOT & SERVICES', '#1f2a36', 2048, 144);
  M.entrance = textDecal('RECEPTION  •  DISPATCH', '#ffffff', 1024, 128, '#9c1c19');
  M.ambText = textDecal('AMBULANCE', '#b3211d', 1024, 160);
  M.star = starOfLife();
  M.fence = decal(128, 128, g => {
    g.strokeStyle = '#8d9397'; g.lineWidth = 5;
    for (let k = -128; k <= 256; k += 32) { g.beginPath(); g.moveTo(k, 0); g.lineTo(k + 128, 128); g.moveTo(k, 128); g.lineTo(k + 128, 0); g.stroke(); }
  }, { side: THREE.DoubleSide, metalness: 0.6, polygonOffset: false });
  M.leaf = decal(128, 128, g => {
    for (let i = 0; i < 90; i++) {
      g.fillStyle = `hsl(${rr(75, 115)},${rr(35, 55)}%,${rr(18, 38)}%)`;
      g.beginPath(); g.ellipse(rr(20, 108), rr(20, 108), rr(6, 12), rr(3, 6), rnd() * 6, 0, 7); g.fill();
    }
  }, { side: THREE.DoubleSide, transparent: false, alphaTest: 0.5, polygonOffset: false });
  return M;
}

/* ───────────────────────────── Main factory ───────────────────────────── */
export function createBuilding(scene, materials = {}, options = {}) {
  const { position = new THREE.Vector3(), rotationY = 0, includeSite = true } = options;
  const M = { ...makeMaterials(), ...materials };
  const group = new THREE.Group(); group.name = 'AmbulanceDepot';
  const buckets = new Map();
  const localBoxes = [], colliders = [], walkables = [], interactables = [], pickables = [], doors = [];
  const lights = { interior: [], exterior: [], group: new THREE.Group() };
  group.add(lights.group);

  /* ── geometry batching: one draw call per material ── */
  let xf = new THREE.Matrix4();
  const V = () => new THREE.Vector3();
  const matrix = (x, y, z, rx = 0, ry = 0, rz = 0) =>
    new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(1, 1, 1));

  function worldUV(g, tile) {
    const p = g.attributes.position, uv = g.attributes.uv;
    const a = V(), b = V(), c = V(), n = V(), e = V();
    for (let i = 0; i < p.count; i += 3) {
      a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1); c.fromBufferAttribute(p, i + 2);
      n.subVectors(c, b).cross(e.subVectors(a, b));
      const ax = Math.abs(n.x), ay = Math.abs(n.y), az = Math.abs(n.z);
      [a, b, c].forEach((v, k) => {
        if (ax > ay && ax > az) uv.setXY(i + k, v.z / tile, v.y / tile);
        else if (ay > az) uv.setXY(i + k, v.x / tile, v.z / tile);
        else uv.setXY(i + k, v.x / tile, v.y / tile);
      });
    }
  }
  function prep(geo, mat, m) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    g.applyMatrix4(m);
    if (!mat.userData.keepUV) worldUV(g, mat.userData.tile || 1);
    return g;
  }
  function add(geo, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
    const g = prep(geo, mat, xf.clone().multiply(matrix(x, y, z, rx, ry, rz)));
    if (!buckets.has(mat)) buckets.set(mat, []);
    buckets.get(mat).push(g);
  }
  const boxGeo = (w, h, d, r = 0) => r ? new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2.1, h / 2.1, d / 2.1)) : new THREE.BoxGeometry(w, h, d);
  const box = (mat, w, h, d, x, y, z, r = 0, rx = 0, ry = 0, rz = 0) => add(boxGeo(w, h, d, r), mat, x, y, z, rx, ry, rz);
  const bx = (mat, x0, x1, y0, y1, z0, z1) => box(mat, x1 - x0, y1 - y0, z1 - z0, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  const cyl = (mat, r, h, x, y, z, rx = 0, ry = 0, rz = 0, seg = 16, r2 = r) => add(new THREE.CylinderGeometry(r, r2, h, seg), mat, x, y, z, rx, ry, rz);
  const plane = (mat, w, h, x, y, z, ry = 0, rx = 0) => add(new THREE.PlaneGeometry(w, h), mat, x, y, z, rx, ry, 0);
  function pipe(mat, pts, r = 0.05) {
    const path = new THREE.CurvePath();
    for (let i = 1; i < pts.length; i++) path.add(new THREE.LineCurve3(new THREE.Vector3(...pts[i - 1]), new THREE.Vector3(...pts[i])));
    add(new THREE.TubeGeometry(path, pts.length * 16, r, 8), mat);
    pts.slice(1, -1).forEach(p => add(new THREE.SphereGeometry(r * 1.15, 8, 6), mat, ...p));
  }
  function withTransform(m, fn) { const old = xf; xf = old.clone().multiply(m); fn(); xf = old; }

  /* ── collision & walkable helpers ── */
  function col(x0, x1, y0, y1, z0, z1) {
    const b = new THREE.Box3(new THREE.Vector3(x0, y0, z0), new THREE.Vector3(x1, y1, z1)).applyMatrix4(xf);
    localBoxes.push({ box: b, door: null });
  }
  const solid = (mat, x0, x1, y0, y1, z0, z1) => { bx(mat, x0, x1, y0, y1, z0, z1); col(x0, x1, y0, y1, z0, z1); };
  const hidden = new THREE.MeshBasicMaterial();
  function walk(x0, x1, top, z0, z1) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, 0.06, z1 - z0), hidden);
    m.position.set((x0 + x1) / 2, top - 0.03, (z0 + z1) / 2);
    m.visible = false; m.userData.walkable = true;
    group.add(m); walkables.push(m);
  }
  const floor = (mat, x0, x1, top, z0, z1, t = 0.2) => { bx(mat, x0, x1, top - t, top, z0, z1); walk(x0, x1, top, z0, z1); };

  /* ── walls with true openings ── */
  function wall({ axis, at, out = 1, u0, u1, y0, y1, open = [], outer = M.wall, inner = M.inner }) {
    const uniq = a => [...new Set(a)].sort((p, q) => p - q);
    const us = uniq([u0, u1, ...open.flatMap(o => [o.u - o.w / 2, o.u + o.w / 2])]).filter(u => u >= u0 && u <= u1);
    const ys = uniq([y0, y1, ...open.flatMap(o => [o.y0, o.y1])]).filter(y => y >= y0 && y <= y1);
    const piece = (mat, a, b, c, d, off, t) => {
      const p = at + off * out;
      axis === 'x' ? bx(mat, a, b, c, d, p - t / 2, p + t / 2) : bx(mat, p - t / 2, p + t / 2, c, d, a, b);
    };
    const solidCell = (a, b, c, d) => {
      piece(outer, a, b, c, d, 0.045, 0.16);
      piece(inner, a, b, c, d, -0.08, 0.09);
      axis === 'x' ? col(a, b, c, d, at - 0.125, at + 0.125) : col(at - 0.125, at + 0.125, c, d, a, b);
    };
    for (let j = 0; j < ys.length - 1; j++) {
      let start = null;
      for (let i = 0; i < us.length; i++) {
        const mu = (us[i] + us[i + 1]) / 2, my = (ys[j] + ys[j + 1]) / 2;
        const isSolid = i < us.length - 1 && !open.some(o => Math.abs(mu - o.u) < o.w / 2 && my > o.y0 && my < o.y1);
        if (isSolid && start === null) start = us[i];
        if (!isSolid && start !== null) { solidCell(start, us[i], ys[j], ys[j + 1]); start = null; }
      }
    }
    open.filter(o => o.win).forEach(o => windowUnit(axis, at, out, o));
  }
  function windowUnit(axis, at, out, { u, w, y0, y1 }) {
    const wb = (mat, du, h, dt, uu, y, off) => axis === 'x'
      ? box(mat, du, h, dt, uu, y, at + off * out, 0.008)
      : box(mat, dt, h, du, at + off * out, y, uu, 0.008);
    const h = y1 - y0, cy = (y0 + y1) / 2;
    [y0 + 0.035, y1 - 0.035].forEach(y => wb(M.trim, w, 0.07, 0.14, u, y, 0.02));
    [-1, 1].forEach(s => wb(M.trim, 0.07, h, 0.14, u + s * (w / 2 - 0.035), cy, 0.02));
    wb(M.trim, 0.05, h, 0.09, u, cy, 0.02);
    wb(M.trim, w, 0.05, 0.09, u, y0 + h * 0.68, 0.02);
    wb(M.glass, w - 0.1, h - 0.1, 0.02, u, cy, 0.02);
    wb(M.coping, w + 0.2, 0.08, 0.24, u, y0 - 0.04, 0.12);   // sill
    wb(M.coping, w + 0.16, 0.1, 0.16, u, y1 + 0.05, 0.11);   // head flashing
    wb(M.inner, w + 0.1, 0.05, 0.2, u, y0 - 0.01, -0.16);    // inner stool
    axis === 'x' ? col(u - w / 2, u + w / 2, y0, y1, at - 0.08, at + 0.08) : col(at - 0.08, at + 0.08, y0, y1, u - w / 2, u + w / 2);
  }

  /* ── doors ── */
  function mesh(parent, mat, w, h, d, x, y, z, r = 0.008) {
    const m = new THREE.Mesh(boxGeo(w, h, d, r), mat);
    m.position.set(x, y, z); m.castShadow = mat !== M.glass; m.receiveShadow = true;
    parent.add(m); return m;
  }
  function registerDoor(door) {
    door.t = 0; door.target = 0;
    group.add(door.root); door.root.updateMatrixWorld(true);
    localBoxes.push({ box: new THREE.Box3().setFromObject(door.root), door });
    door.root.traverse(o => { if (o.isMesh) { o.userData.interactive = 'door'; o.userData.door = door; interactables.push(o); } });
    doors.push(door);
  }
  /** Hinged door. (x,z) is the centre of the opening; axis is the wall direction. */
  function swingDoor({ x, y = 0.1, z, w = 1.2, h = 2.3, axis = 'x', swing = 1, mat = M.blue }) {
    const root = new THREE.Group(); root.position.set(x, y, z); if (axis === 'z') root.rotation.y = -Math.PI / 2;
    const pivot = new THREE.Group(); pivot.position.x = -w / 2; root.add(pivot);
    const lw = w - 0.04, cx = lw / 2 + 0.02;
    // stiles and rails around a real see-through vision panel
    mesh(pivot, mat, lw, 1.25, 0.06, cx, 0.64, 0);
    mesh(pivot, mat, lw, h - 2.05, 0.06, cx, (h + 2.05) / 2 - 0.02, 0);
    [0.13, lw - 0.09].forEach(px => mesh(pivot, mat, 0.22, 0.8, 0.06, px + 0.0, 1.65, 0));
    mesh(pivot, M.glass, lw - 0.4, 0.8, 0.015, cx, 1.65, 0);
    mesh(pivot, M.steel, lw - 0.1, 0.22, 0.075, cx, 0.14, 0);
    [-1, 1].forEach(s => {
      mesh(pivot, M.steel, 0.16, 0.035, 0.035, lw - 0.16, 1.05, s * 0.085);
      mesh(pivot, M.steel, 0.035, 0.035, 0.06, lw - 0.1, 1.05, s * 0.055);
    });
    registerDoor({ root, update(t) { pivot.rotation.y = swing * t * Math.PI * 0.55; }, speed: 2 });
  }
  /** Sectional overhead door that rides a curved track into the garage ceiling. */
  function bayDoor(x, z, w = 4.2, h = 4.3, n = 6) {
    const root = new THREE.Group(); root.position.set(x, 0.08, z);
    const sh = h / n, secs = [], R = 0.35, H = h + 0.05;
    for (let i = 0; i < n; i++) {
      const s = new THREE.Group(); root.add(s); secs.push(s);
      if (i === 3) { // glazed row
        [-1, 1].forEach(k => mesh(s, M.door, w, sh * 0.2, 0.07, 0, k * sh * 0.39, 0));
        for (let p = 0; p <= 4; p++) mesh(s, M.door, 0.18, sh * 0.6, 0.07, -w / 2 + 0.09 + p * (w - 0.18) / 4, 0, 0);
        mesh(s, M.glass, w - 0.1, sh * 0.6, 0.015, 0, 0, 0);
      } else {
        mesh(s, M.door, w, sh - 0.015, 0.07, 0, 0, 0, 0.015);
        for (let p = 0; p < 4; p++) mesh(s, M.door, w / 4 - 0.18, sh * 0.55, 0.03, -w * 0.375 + p * w / 4, 0, 0.04, 0.012);
      }
      if (i === 0) { mesh(s, M.rubber, w, 0.05, 0.09, 0, -sh / 2, 0); mesh(s, M.black, 0.5, 0.05, 0.08, 0, 0, 0.07); }
    }
    registerDoor({ root, speed: 0.45, update(t) {
      secs.forEach((s, i) => {
        const d = i * sh + sh / 2 + t * h;
        if (d <= H) { s.position.set(0, d, 0); s.rotation.x = 0; return; }
        const a = (d - H) / R;
        if (a < Math.PI / 2) { s.position.set(0, H + R * Math.sin(a), -R * (1 - Math.cos(a))); s.rotation.x = -a; }
        else { s.position.set(0, H + R, -R - (d - H - R * Math.PI / 2)); s.rotation.x = -Math.PI / 2; }
      });
    } });
    doors.at(-1).update(0);
    localBoxes.at(-1).box.setFromObject(root);
    // static tracks, torsion shaft and jambs
    [-1, 1].forEach(k => {
      const tx = x + k * (w / 2 + 0.06);
      bx(M.steel, tx - 0.04, tx + 0.04, 0.08, 4.45, z - 0.08, z);
      bx(M.steel, tx - 0.04, tx + 0.04, 4.76, 4.84, z - 4.4, z - 0.35);
      cyl(M.steel, 0.02, 1.6, tx, 5.6, z - 4.2);
      box(M.trim, 0.14, h, 0.34, x + k * (w / 2 + 0.07), h / 2 + 0.08, z + 0.13, 0.02);
    });
    cyl(M.steel, 0.05, w + 0.3, x, 5.0, z - 0.12, 0, 0, Math.PI / 2);
    box(M.trim, w + 0.3, 0.16, 0.34, x, h + 0.16, z + 0.13, 0.02);
  }

  /* ── pickable props: each is ONE mesh with its origin at the base ── */
  function prop(name, x, y, z, ry, parts, mass = 5) {
    const byMat = new Map();
    for (const [geo, mat, px = 0, py = 0, pz = 0, rx = 0, rry = 0, rz = 0] of parts) {
      if (!byMat.has(mat)) byMat.set(mat, []);
      byMat.get(mat).push(prep(geo, mat, matrix(px, py, pz, rx, rry, rz)));
    }
    const mats = [...byMat.keys()];
    const geo = mergeGeometries(mats.map(m => mergeGeometries(byMat.get(m))), true);
    geo.computeBoundingBox();
    const m = new THREE.Mesh(geo, mats);
    m.name = name; m.position.set(x, y, z); m.rotation.y = ry;
    m.castShadow = m.receiveShadow = true;
    m.userData = { pickable: true, mass, halfHeight: geo.boundingBox.max.y / 2 };
    group.add(m); pickables.push(m);
  }
  const C = (r, h, r2 = r) => new THREE.CylinderGeometry(r, r2, h, 16);
  const B = boxGeo;
  const cone = (x, z, y = 0.04) => prop('cone', x, y, z, 0, [
    [B(0.42, 0.05, 0.42, 0.01), M.black, 0, 0.025], [C(0.035, 0.68, 0.16), M.orange, 0, 0.39],
    [C(0.078, 0.12, 0.101), M.white, 0, 0.45], [C(0.05, 0.08, 0.064), M.white, 0, 0.62]], 1);
  const extinguisher = (x, y, z) => prop('extinguisher', x, y, z, 0, [
    [C(0.1, 0.45), M.red, 0, 0.23], [new THREE.SphereGeometry(0.1, 16, 8), M.red, 0, 0.45],
    [C(0.03, 0.1), M.black, 0, 0.58], [B(0.16, 0.025, 0.04), M.black, 0.05, 0.63], [B(0.1, 0.12, 0.005), M.white, 0, 0.28, 0.101]], 6);
  const crate = (x, y, z, ry = 0, mat = M.wood) => prop('crate', x, y, z, ry, [
    [B(0.6, 0.45, 0.45, 0.02), mat, 0, 0.225], [B(0.63, 0.05, 0.48, 0.01), M.trim, 0, 0.45],
    [B(0.2, 0.04, 0.01), M.black, 0, 0.32, 0.23]], 8);
  const barrel = (x, y, z, mat = M.blue) => prop('barrel', x, y, z, 0, [
    [C(0.3, 0.9), mat, 0, 0.45], ...[0.05, 0.3, 0.62, 0.88].map(h => [new THREE.TorusGeometry(0.303, 0.015, 6, 24), M.steel, 0, h, 0, Math.PI / 2])], 20);
  const o2 = (x, y, z) => prop('oxygen cylinder', x, y, z, 0, [
    [C(0.11, 0.8), M.green, 0, 0.4], [new THREE.SphereGeometry(0.11, 16, 8), M.white, 0, 0.8],
    [C(0.03, 0.1), M.steel, 0, 0.94], [C(0.055, 0.015), M.black, 0, 1]], 14);
  const toolbox = (x, y, z, ry = 0) => prop('toolbox', x, y, z, ry, [
    [B(0.5, 0.22, 0.24, 0.02), M.red, 0, 0.11], [new THREE.TorusGeometry(0.1, 0.015, 8, 16, Math.PI), M.black, 0, 0.22],
    [B(0.06, 0.05, 0.02), M.steel, 0, 0.17, 0.12]], 4);
  const medbag = (x, y, z, ry = 0) => prop('trauma bag', x, y, z, ry, [
    [B(0.55, 0.3, 0.32, 0.08), M.red, 0, 0.15], [B(0.16, 0.05, 0.01), M.white, 0, 0.16, 0.161],
    [B(0.05, 0.16, 0.01), M.white, 0, 0.16, 0.162], [new THREE.TorusGeometry(0.11, 0.018, 8, 16, Math.PI), M.black, 0, 0.29]], 5);
  const chair = (x, y, z, ry = 0) => prop('chair', x, y, z, ry, [
    [B(0.5, 0.09, 0.48, 0.04), M.fabric, 0, 0.5], [B(0.46, 0.5, 0.08, 0.04), M.fabric, 0, 0.88, -0.23, -0.1],
    [B(0.06, 0.3, 0.04), M.black, 0, 0.66, -0.23], [C(0.035, 0.4), M.steel, 0, 0.27],
    ...[0, 1, 2, 3, 4].flatMap(i => { const a = i * Math.PI * 0.4; return [
      [B(0.32, 0.04, 0.05), M.black, Math.cos(a) * 0.15, 0.09, Math.sin(a) * 0.15, 0, -a],
      [new THREE.SphereGeometry(0.035, 8, 6), M.black, Math.cos(a) * 0.3, 0.035, Math.sin(a) * 0.3]]; })], 7);

  /* ── lights ── */
  function light(kind, color, intensity, distance, x, y, z) {
    const l = new THREE.PointLight(color, intensity, distance, 2);
    l.position.set(x, y, z); l.userData.base = intensity;
    lights.group.add(l); lights[kind].push(l);
  }

  /* ── vehicles ── */
  function ambulance(x, z, ry, y = 0.04, n = 1) {
    withTransform(matrix(x, y, z, 0, ry, 0), () => {
      const profile = pts => {
        const s = new THREE.Shape(pts.map(p => new THREE.Vector2(...p)));
        const g = new THREE.ExtrudeGeometry(s, { depth: 2, bevelEnabled: true, bevelSize: 0.05, bevelThickness: 0.06, bevelSegments: 3 });
        g.rotateY(-Math.PI / 2); g.translate(1, 0, 0); return g;
      };
      add(profile([[0.6, 0.6], [2.95, 0.6], [2.98, 1.25], [2.75, 1.45], [2.12, 1.6], [1.68, 2.35], [0.6, 2.42]]), M.white);
      box(M.white, 2.34, 2.05, 3.5, 0, 1.82, -1.18, 0.12);               // patient module
      box(M.black, 1.8, 0.3, 5.6, 0, 0.6, 0, 0.05);                      // chassis
      box(M.autoGlass, 1.84, 0.82, 0.03, 0, 2.01, 1.97, 0.01, -0.54);    // windshield
      for (const s of [-1, 1]) {
        box(M.autoGlass, 0.025, 0.52, 0.8, s * 1.065, 1.93, 1.24, 0.01);
        box(M.red, 0.02, 0.2, 2.25, s * 1.07, 1.35, 1.75);
        box(M.red, 0.02, 0.28, 3.4, s * 1.18, 1.35, -1.18);
        box(M.yellow, 0.022, 0.07, 3.4, s * 1.182, 1.13, -1.18);
        box(M.autoGlass, 0.02, 0.45, 0.7, s * 1.175, 2.15, -0.3);
        box(M.coping, 0.02, 1.7, 0.02, s * 1.178, 1.75, -0.8);
        box(M.coping, 0.02, 1.7, 0.02, s * 1.178, 1.75, 0.15);
        plane(M.ambText, 1.9, 0.3, s * 1.19, 2.55, -1.6, s * Math.PI / 2);
        plane(M.star, 0.65, 0.65, s * 1.192, 1.85, -1.9, s * Math.PI / 2);
        box(M.black, 0.1, 0.36, 0.2, s * 1.28, 1.75, 1.98, 0.04);        // mirrors
        box(M.black, 0.24, 0.04, 0.04, s * 1.15, 1.65, 1.98);
        box(M.lamp, 0.38, 0.17, 0.05, s * 0.7, 1.12, 3.02, 0.02);
        box(M.beaconR, 0.14, 0.2, 0.04, s * 0.75, 1.0, -2.94);
        for (const wz of [2.1, -1.75]) {
          add(new THREE.TorusGeometry(0.31, 0.13, 12, 24), M.rubber, s * 1.06, 0.44, wz, 0, Math.PI / 2);
          cyl(M.steel, 0.23, 0.2, s * 1.07, 0.44, wz, 0, 0, Math.PI / 2);
          cyl(M.trim, 0.08, 0.25, s * 1.08, 0.44, wz, 0, 0, Math.PI / 2);
          add(new THREE.TorusGeometry(0.5, 0.055, 6, 20, Math.PI), M.black, s * 1.12, 0.44, wz, 0, Math.PI / 2);
        }
        box(M.beaconR, 0.34, 0.13, 0.12, s * 0.9, 2.93, 0.54, 0.03);
      }
      box(M.black, 1.1, 0.26, 0.04, 0, 1.08, 3.02);
      for (let i = 0; i < 4; i++) box(M.steel, 1.05, 0.015, 0.02, 0, 0.99 + i * 0.06, 3.045);
      box(M.coping, 2.2, 0.22, 0.22, 0, 0.72, 2.98, 0.07);
      box(M.steel, 2.34, 0.14, 0.34, 0, 0.62, -3.02, 0.03);
      box(M.coping, 0.025, 1.75, 0.02, 0, 1.75, -2.94);
      for (const s of [-1, 1]) box(M.autoGlass, 0.55, 0.45, 0.02, s * 0.45, 2.15, -2.94);
      box(M.trim, 1.5, 0.06, 0.34, 0, 2.5, 1.2, 0.02);
      for (let i = 0; i < 6; i++) box(i % 2 ? M.beaconB : M.beaconR, 0.22, 0.12, 0.3, -0.6 + i * 0.24, 2.59, 1.2, 0.04);
      box(M.coping, 1.2, 0.18, 1.0, 0, 2.93, -1.6, 0.06);
      plane(textDecalCache(n), 0.7, 0.35, 0, 2.86, -0.6, 0, -Math.PI / 2);
      col(-1.2, 1.2, 0, 2.95, -3.15, 3.1);
    });
  }
  const unitDecals = {};
  function textDecalCache(n) { return unitDecals[n] ||= textDecal(`A-${String(n).padStart(2, '0')}`, '#111111', 256, 128); }

  /* ═════════════ SHELL ═════════════ */
  floor(M.floor, -20.75, 8.875, 0.08, -6.75, 6.75);
  floor(M.tile, 9.125, 20.75, 0.1, -6.75, 7.25);
  floor(M.concrete, 8.875, 9.125, 0.1, -6.75, 7.25);

  const bays = [-17, -11.8, -6.6, -1.4, 3.8];
  // Garage front, back, left
  wall({ axis: 'x', at: 6.875, u0: -21, u1: 8.875, y0: 0, y1: 6.6, open: [
    ...bays.map(u => ({ u, w: 4.2, y0: 0, y1: 4.38 })), { u: 7.4, w: 1.2, y0: 0, y1: 2.42 }] });
  wall({ axis: 'x', at: -6.875, out: -1, u0: -21, u1: 8.875, y0: 0, y1: 6.6, open: [
    ...[-17, -11.8, -6.6, -1.4].map(u => ({ u, w: 2.2, y0: 3.6, y1: 4.8, win: true })), { u: 4, w: 1.2, y0: 0, y1: 2.42 }] });
  wall({ axis: 'z', at: -20.875, out: -1, u0: -6.75, u1: 6.75, y0: 0, y1: 6.6,
    open: [-3.5, 0, 3.5].map(u => ({ u, w: 1.8, y0: 2.6, y1: 4.0, win: true })) });
  // Office wing
  const W = (u, y0, w = 1.8) => ({ u, w, y0, y1: y0 + 1.5, win: true });
  wall({ axis: 'x', at: 7.375, u0: 8.875, u1: 21, y0: 0, y1: 8, outer: M.office, open: [
    { u: 11, w: 1.3, y0: 0, y1: 2.42 }, W(14, 1.1), W(16.6, 1.1), W(19.2, 1.1),
    W(10.9, 5), W(13.6, 5), W(16.3, 5), W(19.1, 5)] });
  wall({ axis: 'x', at: -6.875, out: -1, u0: 8.875, u1: 21, y0: 0, y1: 8, outer: M.office,
    open: [W(11.5, 1.2), W(16, 1.2), W(11.5, 5), W(16.5, 5)] });
  wall({ axis: 'z', at: 20.875, u0: -6.75, u1: 7.25, y0: 0, y1: 8, outer: M.office,
    open: [W(-4.5, 1.2), W(5.6, 1.2, 1.4), W(-4.5, 5), W(0, 5.4), W(4.8, 5)] });
  // Shared wall: interior below the garage roof, exterior cladding above it
  wall({ axis: 'z', at: 9, out: -1, u0: -6.75, u1: 7.25, y0: 0, y1: 6.6, outer: M.inner, open: [{ u: 2, w: 1.2, y0: 0, y1: 2.42 }] });
  wall({ axis: 'z', at: 9, out: -1, u0: -6.75, u1: 7.25, y0: 6.6, y1: 8, outer: M.office });

  // Plinth, red band, corner trims
  for (const [a, b] of [[-21.06, -19.25], [5.95, 6.75], [8.05, 8.87]]) bx(M.plinth, a, b, 0, 0.6, 6.95, 7.07);
  bx(M.plinth, -21.08, -21, 0, 0.6, -7.06, 7.06);
  bx(M.plinth, -21.06, 3.35, 0, 0.6, -7.08, -7); bx(M.plinth, 4.65, 21.06, 0, 0.6, -7.08, -7);
  bx(M.plinth, 21, 21.08, 0, 0.6, -7.06, 7.56);
  bx(M.plinth, 8.87, 10.3, 0, 0.6, 7.5, 7.58); bx(M.plinth, 11.7, 21.06, 0, 0.6, 7.5, 7.58);
  bx(M.red, 8.82, 21.12, 3.75, 4.35, 7.49, 7.56);
  bx(M.red, 20.99, 21.07, 3.75, 4.35, -7, 7.5);
  bx(M.coping, 8.82, 21.14, 4.35, 4.43, 7.49, 7.6);
  bx(M.red, -21.03, -19.2, 4.75, 4.95, 6.98, 7.03);
  bx(M.red, 5.95, 8.87, 4.75, 4.95, 6.98, 7.03);
  for (const [x, z, h] of [[-21, 7, 6.6], [-21, -7, 6.6], [21, 7.5, 8], [21, -7, 8], [8.9, 7.5, 8]]) box(M.coping, 0.16, h, 0.16, x, h / 2, z, 0.03);

  // Signage
  plane(M.sign, 19, 1.34, -6.6, 5.5, 7.012);
  plane(M.star, 1.1, 1.1, 7.4, 5.6, 7.012);
  plane(M.entrance, 3.6, 0.45, 15, 3.35, 7.515);
  plane(M.star, 1.2, 1.2, 15, 7.25, 7.515);
  bays.forEach((x, i) => plane(textDecal(String(i + 1), '#ffffff', 128, 128, '#9c1c19'), 0.45, 0.45, x, 4.83, 7.015));

  // Entrance canopy and steel posts
  box(M.trim, 2.6, 0.16, 1.5, 11, 2.75, 8.2, 0.03);
  box(M.red, 2.64, 0.08, 1.54, 11, 2.86, 8.2, 0.02);
  for (const x of [9.85, 12.15]) { cyl(M.steel, 0.06, 2.65, x, 1.35, 8.8); col(x - 0.07, x + 0.07, 0, 2.7, 8.73, 8.87); }
  box(M.lamp, 0.7, 0.05, 0.3, 11, 2.65, 8.1);
  light('exterior', 0xffd9a0, 18, 8, 11, 2.5, 8.2);

  // Roofs, ceilings, parapets
  bx(M.roof, -20.75, 8.875, 6.4, 6.6, -6.75, 6.75);
  bx(M.roof, 9.125, 20.75, 7.8, 8.0, -6.75, 7.25);
  bx(M.ceiling, 9.125, 20.75, 7.55, 7.6, -6.75, 7.25);
  const parapet = (x0, x1, z0, z1, y, skin) => {
    for (const [a, b, c, d] of [[x0, x1, z1 - 0.25, z1], [x0, x1, z0, z0 + 0.25], [x0, x0 + 0.25, z0 + 0.25, z1 - 0.25], [x1 - 0.25, x1, z0 + 0.25, z1 - 0.25]]) {
      bx(skin, a, b, y, y + 0.6, c, d);
      bx(M.coping, a - 0.07, b + 0.07, y + 0.6, y + 0.7, c - 0.07, d + 0.07);
    }
  };
  parapet(-21, 8.875, -7, 7, 6.6, M.wall);
  parapet(8.875, 21, -7, 7.5, 8, M.office);

  // Exposed steel beams and purlins
  for (let x = -19.6; x < 8; x += 5.2) {
    bx(M.trim, x - 0.09, x + 0.09, 6.05, 6.12, -6.75, 6.75);
    bx(M.trim, x - 0.02, x + 0.02, 6.12, 6.4, -6.75, 6.75);
    for (const z of [-6.65, 6.65]) solid(M.trim, x - 0.1, x + 0.1, 0.08, 6.05, z - 0.09, z + 0.09);
  }
  for (let z = -5; z <= 5; z += 2.5) bx(M.steel, -20.75, 8.875, 6.3, 6.4, z - 0.05, z + 0.05);

  /* ── roof equipment ── */
  const hvac = (x, y, z, w = 2.6, d = 1.8) => {
    for (const s of [-1, 1]) box(M.trim, w, 0.18, 0.14, x, y + 0.09, z + s * d * 0.38);
    box(M.coping, w, 1.0, d, x, y + 0.68, z, 0.07);
    for (let i = 0; i < 9; i++) box(M.black, w * 0.42, 0.03, 0.02, x - w * 0.23, y + 0.35 + i * 0.08, z + d / 2 + 0.005);
    for (const s of [-1, 1]) {
      cyl(M.black, 0.42, 0.06, x + s * w * 0.24, y + 1.21, z, 0, 0, 0, 24);
      for (let r = 0.12; r < 0.45; r += 0.1) add(new THREE.TorusGeometry(r, 0.012, 4, 24), M.steel, x + s * w * 0.24, y + 1.26, z, Math.PI / 2);
    }
  };
  hvac(-14, 6.6, -2); hvac(-4, 6.6, -3); hvac(13, 8, -2.5); hvac(17.5, 8, 2, 2, 1.5);
  for (const [x, z] of [[-18, 2], [-9, 1], [1, -1], [5.5, 3]]) {
    cyl(M.steel, 0.22, 0.6, x, 6.9, z); cyl(M.coping, 0.45, 0.18, x, 7.28, z, 0, 0, 0, 20, 0.5); cyl(M.coping, 0.1, 0.14, x, 7.43, z, 0, 0, 0, 20, 0.4);
  }
  for (const x of [-10, -7.5, 3]) pipe(M.steel, [[x, 6.6, -5], [x, 7.6, -5], [x, 7.6, -4.6], [x, 7.4, -4.6]], 0.09);
  pipe(M.trim, [[-14, 6.75, -2.9], [-14, 6.75, -5.8], [2, 6.75, -5.8]], 0.07);
  // radio mast + dish
  cyl(M.steel, 0.06, 4, 19.5, 10, -5.5);
  for (const [y, w] of [[10.6, 1.4], [11.3, 1.0], [11.9, 0.6]]) box(M.steel, w, 0.04, 0.04, 19.5, y, -5.5);
  add(new THREE.SphereGeometry(0.6, 24, 8, 0, Math.PI * 2, 0, 0.8), M.white, 18.2, 9.3, -5.3, -2.2);
  cyl(M.steel, 0.05, 0.9, 18.2, 8.45, -5.5);
  box(M.beaconR, 0.14, 0.14, 0.14, 19.5, 12.08, -5.5, 0.05);

  /* ── exterior services ── */
  for (const [x, z, h] of [[-20.6, 7.1, 6.6], [6.4, 7.1, 6.6], [-20.6, -7.1, 6.6], [8.2, -7.1, 6.6], [20.6, 7.62, 8], [20.6, -7.14, 8]]) {
    pipe(M.coping, [[x, h + 0.1, z], [x, 0.35, z], [x, 0.15, z + Math.sign(z) * 0.3]], 0.065);
    box(M.coping, 0.3, 0.25, 0.22, x, h + 0.05, z, 0.04);
  }
  for (const x of [-10, -9.3, -8.6]) { box(M.coping, 0.55, 0.8, 0.22, x, 1.5, -7.12, 0.03); cyl(M.autoGlass, 0.12, 0.06, x, 1.65, -7.25, Math.PI / 2); pipe(M.steel, [[x, 1.9, -7.1], [x, 3, -7.1], [-6, 3, -7.1]], 0.03); }
  for (const x of [-19.55, -14.4, -9.2, -4, 1.2, 6.2]) {
    box(M.trim, 0.45, 0.22, 0.2, x, 4.75, 7.1, 0.05);
    box(M.lamp, 0.36, 0.05, 0.14, x, 4.63, 7.13);
  }
  for (const x of [-14.4, -4, 6.2]) light('exterior', 0xffd7a0, 40, 13, x, 4.4, 8.1);
  const beacons = [];
  bays.forEach(x => {
    const m = M.beaconR.clone();
    box(m, 0.16, 0.2, 0.16, x + 2.55, 4.75, 7.08, 0.05); beacons.push(m);
  });

  /* ═════════════ GARAGE INTERIOR ═════════════ */
  bays.forEach(x => bayDoor(x, 6.68));
  swingDoor({ x: 7.4, y: 0.08, z: 6.875, swing: 1 });
  swingDoor({ x: 4, y: 0.08, z: -6.875, swing: 1, mat: M.green });
  swingDoor({ x: 9, z: 2, axis: 'z', swing: -1, mat: M.red });
  // bay markings and drains
  for (let x = -19.6; x <= 6.5; x += 5.2) bx(M.yellow, x - 0.05, x + 0.05, 0.08, 0.084, -3.6, 6.6);
  for (const x of bays) {
    bx(M.black, x - 0.18, x + 0.18, 0.08, 0.083, -1.5, 3.5);
    for (let z = -1.4; z < 3.5; z += 0.15) bx(M.steel, x - 0.16, x + 0.16, 0.083, 0.087, z, z + 0.05);
    // exhaust extraction hose
    pipe(M.coping, [[x - 1.8, 6.35, -1], [x - 1.8, 5.6, -1], [x - 1.2, 4.0, 0], [x - 1.5, 3.3, 0.8]], 0.1);
    cyl(M.black, 0.17, 0.3, x - 1.5, 3.2, 0.85);
    box(M.panel, 1.4, 0.06, 0.35, x, 5.98, 1.5);
    box(M.trim, 1.5, 0.1, 0.45, x, 6.06, 1.5);
    for (const s of [-0.6, 0.6]) cyl(M.steel, 0.008, 0.3, x + s, 6.25, 1.5);
  }
  for (const x of [-14.4, -4, 4]) for (const z of [-3, 3]) light('interior', 0xf4f7ff, 38, 13, x, 5.6, z);
  ambulance(-17, 0.8, 0, 0.08, 8);

  // Workbenches with pegboard and tools
  for (const x of [-18.3, -14.8]) {
    solid(M.wood, x - 1.5, x + 1.5, 0.98, 1.06, -6.7, -5.9);
    for (const a of [-1.4, 1.4]) for (const z of [-6.6, -6]) bx(M.trim, x + a - 0.04, x + a + 0.04, 0.08, 0.98, z - 0.04, z + 0.04);
    bx(M.trim, x - 1.45, x + 1.45, 0.3, 0.35, -6.65, -5.95);
    bx(M.blue, x - 1.5, x + 1.5, 1.4, 2.7, -6.74, -6.7);
    for (let i = 0; i < 11; i++) {
      const tx = x - 1.25 + i * 0.25, len = rr(0.25, 0.55);
      box(M.steel, 0.045, len, 0.03, tx, 2.45 - len / 2, -6.67, 0.01);
      add(new THREE.TorusGeometry(0.055, 0.018, 6, 12), M.steel, tx, 2.48, -6.67);
    }
    col(x - 1.5, x + 1.5, 0, 1, -6.7, -5.9);
    toolbox(x - 0.8, 1.06, -6.3); toolbox(x + 0.9, 1.06, -6.3, 0.4);
  }
  // Heavy shelving of medical stock
  for (const x of [-10.5, -7.4]) {
    for (const a of [-1.35, 1.35]) for (const z of [-6.65, -6]) bx(M.blue, x + a - 0.04, x + a + 0.04, 0.08, 2.9, z - 0.04, z + 0.04);
    for (const y of [0.3, 1.15, 2.0, 2.8]) {
      bx(M.orange, x - 1.4, x + 1.4, y - 0.05, y, -6.7, -5.95);
      if (y < 2.5) for (let i = 0; i < 4; i++) {
        const cx = x - 1.0 + i * 0.66;
        if (y === 1.15 && i % 2) crate(cx, y, -6.3, 0, M.white);
        else box([M.wood, M.white, M.blue, M.red][(i + Math.round(y)) % 4], 0.55, rr(0.3, 0.6), 0.55, cx, y + 0.22, -6.33, 0.03);
      }
    }
    col(x - 1.4, x + 1.4, 0, 2.9, -6.7, -5.95);
  }
  // Oxygen cage
  for (let x = -4.6; x <= -2.0; x += 0.2) bx(M.steel, x - 0.012, x + 0.012, 1.2, 1.24, -6.75, -6.15);
  bx(M.yellow, -4.7, -1.9, 1.0, 1.05, -6.12, -6.08);
  for (let i = 0; i < 7; i++) o2(-4.4 + i * 0.38, 0.08, -6.45);
  plane(textDecal('OXYGEN - NO SMOKING', '#111', 1024, 128, '#f2c51f'), 2.2, 0.28, -3.3, 2, -6.735);
  // Compressor
  cyl(M.red, 0.38, 1.6, 0.2, 0.75, -6.2, 0, 0, Math.PI / 2);
  box(M.trim, 0.7, 0.45, 0.5, 0.2, 1.35, -6.2, 0.08);
  pipe(M.black, [[0.8, 1.2, -6.3], [1.2, 2, -6.7], [1.2, 3, -6.7]], 0.025);
  col(-0.6, 1, 0, 1.6, -6.6, -5.8);
  // Turnout lockers on the left wall
  for (let i = 0; i < 9; i++) {
    const z = -4.4 + i * 0.62;
    solid(M.red, -20.75, -20.2, 0.08, 2.1, z, z + 0.6);
    for (let k = 0; k < 4; k++) box(M.black, 0.01, 0.018, 0.3, -20.19, 1.75 + k * 0.06, z + 0.3);
    box(M.steel, 0.03, 0.14, 0.03, -20.18, 1.1, z + 0.48);
  }
  // Spare stretchers
  for (const x of [3.3, 5]) {
    const z = -3.8;
    box(M.fabric, 0.65, 0.14, 1.9, x, 0.92, z, 0.06); box(M.linen, 0.5, 0.1, 0.35, x, 1.02, z - 0.7, 0.05);
    for (const s of [-0.34, 0.34]) { cyl(M.steel, 0.02, 2, x + s, 0.86, z, Math.PI / 2); for (const k of [-0.7, 0.7]) { cyl(M.steel, 0.022, 0.75, x + s, 0.5, z + k); cyl(M.rubber, 0.09, 0.06, x + s, 0.17, z + k, 0, 0, Math.PI / 2); } }
    for (const k of [-0.4, 0.2, 0.7]) box(M.black, 0.68, 0.015, 0.06, x, 1.0, z + k);
    col(x - 0.4, x + 0.4, 0, 1.1, z - 1, z + 1);
  }
  // Hose reels, eyewash, wall equipment
  for (const z of [-2, 3]) { add(new THREE.TorusGeometry(0.33, 0.09, 8, 24), M.yellow, 8.7, 2.6, z - 2, 0, Math.PI / 2); cyl(M.red, 0.38, 0.06, 8.82, 2.6, z - 2, 0, 0, Math.PI / 2); }
  box(M.green, 0.3, 0.3, 0.45, 8.72, 1.3, 4.5, 0.05); plane(textDecal('EYE WASH', '#fff', 512, 128, '#1c7a45'), 0.8, 0.2, 8.86, 2, 4.5, -Math.PI / 2);
  barrel(6.8, 0.08, -6); barrel(7.55, 0.08, -6); barrel(8.3, 0.08, -5.8, M.yellow);
  extinguisher(8.55, 0.08, 3.3); extinguisher(-20.4, 0.08, 5.8); extinguisher(5.3, 0.08, -6.5);
  medbag(-13, 0.08, -4.8, 0.3); medbag(-12.2, 0.08, -4.9, -0.2); crate(1.8, 0.08, -5.9, 0.2); crate(1.85, 0.56, -5.9, -0.1);
  cone(-14.4, 3, 0.08); cone(-9.2, 4.5, 0.08);

  /* ═════════════ OFFICE: GROUND FLOOR ═════════════ */
  swingDoor({ x: 11, z: 7.375, w: 1.3, swing: 1, mat: M.red });
  // Dispatch room partition
  wall({ axis: 'x', at: -1.5, u0: 9.125, u1: 17, y0: 0.1, y1: 3.8, outer: M.inner, open: [
    { u: 10.6, w: 1.2, y0: 0.1, y1: 2.42 }, { u: 14, w: 3.2, y0: 1.2, y1: 2.6, win: true }] });
  swingDoor({ x: 10.6, z: -1.5, swing: 1 });

  function desk(x, y, z, monitors = 1, w = 1.8) {
    solid(M.wood, x - w / 2, x + w / 2, y + 0.72, y + 0.77, z - 0.4, z + 0.4);
    for (const s of [-1, 1]) bx(M.trim, x + s * (w / 2 - 0.08) - 0.025, x + s * (w / 2 - 0.08) + 0.025, y, y + 0.72, z - 0.35, z + 0.35);
    bx(M.trim, x - w / 2 + 0.1, x + w / 2 - 0.1, y + 0.3, y + 0.68, z - 0.34, z - 0.31);
    col(x - w / 2, x + w / 2, y, y + 0.77, z - 0.4, z + 0.4);
    for (let i = 0; i < monitors; i++) {
      const mx = x + (i - (monitors - 1) / 2) * 0.66;
      box(M.black, 0.62, 0.38, 0.035, mx, y + 1.14, z - 0.2, 0.012);
      plane(M.screen, 0.58, 0.33, mx, y + 1.14, z - 0.18);
      box(M.black, 0.05, 0.2, 0.04, mx, y + 0.87, z - 0.23); box(M.black, 0.22, 0.015, 0.16, mx, y + 0.778, z - 0.2);
    }
    box(M.black, 0.44, 0.02, 0.15, x, y + 0.782, z + 0.1, 0.005); box(M.black, 0.06, 0.025, 0.1, x + 0.36, y + 0.784, z + 0.12, 0.01);
    cyl(M.white, 0.04, 0.1, x - w / 2 + 0.2, y + 0.82, z + 0.1);
  }
  // dispatch consoles + wall map
  for (const x of [12.6, 15.2]) { desk(x, 0.1, -5.2, 3, 2.3); chair(x, 0.1, -4.3, Math.PI); }
  plane(M.screen, 3.6, 2.0, 13.9, 2.55, -6.735);
  for (let i = 0; i < 3; i++) { solid(M.coping, 17.6 + i * 0.75, 18.3 + i * 0.75, 0.1, 2.2, -6.75, -6.1); for (let k = 0; k < 8; k++) box(M.beaconB, 0.04, 0.02, 0.01, 17.8 + i * 0.75, 0.5 + k * 0.2, -6.09); }
  // reception counter and waiting area
  solid(M.wood, 12.6, 15.6, 0.1, 1.15, 1.6, 2.2);
  bx(M.coping, 12.5, 15.7, 1.15, 1.2, 1.5, 2.35); bx(M.red, 12.6, 15.6, 0.85, 0.95, 2.2, 2.22);
  desk(14.1, 0.1, 0.6, 2); chair(14.1, 0.1, -0.2, 0);
  for (let i = 0; i < 4; i++) chair(14 + i * 0.75, 0.1, 6.6, Math.PI);
  // water cooler and kitchenette
  solid(M.white, 9.2, 9.6, 0.1, 1.15, 4.6, 5.0); cyl(M.glass, 0.16, 0.45, 9.4, 1.38, 4.8);
  solid(M.white, 15.0, 16.9, 0.1, 0.95, -1.36, -0.75); bx(M.trim, 14.95, 16.95, 0.95, 1.0, -1.37, -0.7);
  box(M.steel, 0.5, 0.3, 0.35, 15.45, 1.15, -1.1, 0.03); cyl(M.black, 0.09, 0.3, 16.4, 1.15, -1.1);
  solid(M.coping, 17.0, 17.65, 0.1, 1.9, -1.5, -0.85);
  extinguisher(9.4, 0.1, 6.8); medbag(16.4, 0.1, 5.2, 0.5);

  /* ── stairwell ── */
  const N = 22, rise = 3.9 / N, run = 6.4 / N;
  for (let i = 0; i < N; i++) {
    const top = 0.1 + (i + 1) * rise, z1 = 4.2 - i * run, z0 = z1 - run;
    bx(M.concrete, 18.95, 20.75, top - 0.24, top, z0, z1);
    bx(M.yellow, 18.97, 20.73, top, top + 0.005, z1 - 0.05, z1);
    walk(18.95, 20.75, top, z0, z1);
    if (i % 3 === 0) cyl(M.steel, 0.02, 1.0, 19.0, top + 0.5, z0 + run / 2);
  }
  pipe(M.steel, [[19, 1.3, 4.1], [19, 5.05, -2.2]], 0.035);
  col(18.9, 18.98, 0, 5.1, -2.2, 4.2);       // open side of stair + upper guard
  col(18.95, 20.75, 0, 3.7, -2.28, -2.2);    // blocks walking under the flight
  // upper slab, cut around the stair opening
  floor(M.tile, 9.125, 18.95, 4.0, -6.75, 7.25);
  floor(M.tile, 18.95, 20.75, 4.0, -6.75, -2.2);
  floor(M.tile, 18.95, 20.75, 4.0, 4.2, 7.25);
  bx(M.ceiling, 9.125, 18.95, 3.75, 3.8, -6.75, 7.25);
  bx(M.ceiling, 18.95, 20.75, 3.75, 3.8, -6.75, -2.2);
  bx(M.ceiling, 18.95, 20.75, 3.75, 3.8, 4.2, 7.25);
  for (let z = -2.2; z <= 4.2; z += 0.8) cyl(M.steel, 0.02, 1.05, 18.98, 4.52, z);
  pipe(M.steel, [[18.98, 5.05, -2.2], [18.98, 5.05, 4.2], [20.7, 5.05, 4.2]], 0.035);
  for (let x = 19.4; x <= 20.6; x += 0.4) cyl(M.steel, 0.02, 1.05, x, 4.52, 4.22);
  col(18.95, 20.75, 4.0, 5.1, 4.2, 4.28);

  /* ═════════════ OFFICE: UPPER FLOOR ═════════════ */
  wall({ axis: 'z', at: 14.8, u0: -6.75, u1: 7.25, y0: 4, y1: 7.55, outer: M.inner, open: [{ u: 0, w: 1.2, y0: 4, y1: 6.34 }] });
  swingDoor({ x: 14.8, y: 4, z: 0, axis: 'z', swing: -1 });
  // crew bunk room
  for (const z of [-5.6, -3.2, 2.6, 5.4]) {
    solid(M.wood, 9.15, 11.3, 4.0, 4.35, z - 0.55, z + 0.55);
    box(M.linen, 2.05, 0.22, 1.02, 10.22, 4.46, z, 0.08);
    box(M.fabric, 1.35, 0.08, 1.08, 10.6, 4.6, z, 0.03);
    box(M.white, 0.4, 0.14, 0.7, 9.45, 4.64, z, 0.07);
    bx(M.wood, 9.13, 9.19, 4.35, 5.0, z - 0.55, z + 0.55);
    crate(11.65, 4, z, Math.PI / 2, M.green);
  }
  for (let i = 0; i < 6; i++) {
    const z = -2.0 + i * 0.6; if (z > -0.8 && z < 0.8) continue;
    solid(M.coping, 14.2, 14.67, 4, 5.95, z, z + 0.58);
    box(M.steel, 0.02, 0.12, 0.03, 14.18, 5, z + 0.45);
  }
  // admin office
  desk(16.6, 4, -4.8, 2); chair(16.6, 4, -4, Math.PI);
  desk(16.6, 4, 3.2, 1); chair(16.6, 4, 4, Math.PI);
  solid(M.wood, 16, 17.8, 4.72, 4.78, -1.2, 0.4); cyl(M.trim, 0.1, 0.72, 16.9, 4.36, -0.4);
  chair(16.9, 4, -1.8, 0); chair(16.9, 4, 1.0, Math.PI); chair(15.6, 4, -0.4, Math.PI / 2);
  for (let i = 0; i < 4; i++) { solid(M.green, 18 + i * 0.6, 18.55 + i * 0.6, 4, 5.4, -6.75, -6.15); for (const y of [4.4, 4.85, 5.25]) box(M.steel, 0.18, 0.025, 0.03, 18.27 + i * 0.6, y, -6.13); }
  plane(textDecal('SHIFT ROSTER   A • B • C', '#123', 1024, 512, '#f7f7f2'), 2.2, 1.1, 14.935, 5.7, 3.5, Math.PI / 2);
  extinguisher(15.2, 4, 1.2); medbag(17.6, 4, 6.4);
  // ceiling panels and lights
  for (const y of [3.74, 7.54]) for (const x of [11.8, 16.8]) for (const z of [-4.2, 1, 5]) box(M.panel, 1.2, 0.03, 0.6, x, y, z);
  for (const y of [3.3, 7.1]) for (const [x, z] of [[12, 3], [17, 2], [13.5, -4.2]]) light('interior', 0xfff1dd, 14, 8, x, y, z);

  /* ═════════════ SITE ═════════════ */
  if (includeSite) {
    floor(M.grass, -36, 31, 0.02, -18, 36, 0.1);
    floor(M.asphalt, -31, 25, 0.04, 7, 24, 0.05);
    floor(M.concrete, -36, 31, 0.14, 24, 26, 0.16);
    floor(M.asphalt, -36, 31, 0.06, 26, 35, 0.07);
    for (let x = -36; x < 31; x += 1.2) box(M.concrete, 1.17, 0.18, 0.22, x + 0.6, 0.09, 26, 0.04);
    for (let x = -35; x < 30; x += 5) bx(M.line, x, x + 2.6, 0.061, 0.064, 30.4, 30.55);
    bx(M.line, -36, 31, 0.061, 0.064, 26.6, 26.72); bx(M.line, -36, 31, 0.061, 0.064, 34.3, 34.42);
    for (let x = -26.6; x <= 18; x += 5.4) bx(M.line, x, x + 0.12, 0.041, 0.045, 13, 21);
    // ambulance line-up, as photographed
    [-23.8, -18.4, -13, -7.6, -2.2, 3.2, 14].forEach((x, i) => ambulance(x, 17, -0.38, 0.04, i + 1));
    // bollards
    for (const x of [-19.4, -14.4, -9.2, -4, 1.2, 6.2]) {
      cyl(M.yellow, 0.11, 1.0, x, 0.54, 7.55); add(new THREE.SphereGeometry(0.11, 12, 8), M.yellow, x, 1.04, 7.55);
      cyl(M.black, 0.115, 0.12, x, 0.85, 7.55); col(x - 0.11, x + 0.11, 0, 1.1, 7.44, 7.66);
    }
    // lamp posts
    for (const x of [-29, -10, 9, 23]) {
      cyl(M.concrete, 0.25, 0.5, x, 0.25, 23.2); cyl(M.trim, 0.07, 6.5, x, 3.5, 23.2, 0, 0, 0, 12, 0.1);
      pipe(M.trim, [[x, 6.7, 23.2], [x, 6.9, 22.2]], 0.05);
      box(M.trim, 0.4, 0.16, 0.7, x, 6.9, 22, 0.06); box(M.lamp, 0.3, 0.04, 0.5, x, 6.81, 22);
      col(x - 0.25, x + 0.25, 0, 6.5, 22.95, 23.45);
      light('exterior', 0xffcf8a, 90, 18, x, 6.5, 22);
    }
    // chain-link fence with barbed strands
    function fence(x0, z0, x1, z1) {
      const len = Math.hypot(x1 - x0, z1 - z0), ang = Math.atan2(-(z1 - z0), x1 - x0);
      const g = new THREE.PlaneGeometry(len, 2);
      const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * len * 2.5, uv.getY(i) * 5);
      add(g, M.fence, (x0 + x1) / 2, 1.05, (z0 + z1) / 2, 0, ang);
      const n = Math.ceil(len / 2.5);
      for (let i = 0; i <= n; i++) cyl(M.steel, 0.04, 2.35, x0 + (x1 - x0) * i / n, 1.17, z0 + (z1 - z0) * i / n);
      for (const y of [2.05, 2.2, 2.32]) pipe(M.steel, [[x0, y, z0], [x1, y, z1]], 0.012);
      col(Math.min(x0, x1) - 0.05, Math.max(x0, x1) + 0.05, 0, 2.3, Math.min(z0, z1) - 0.05, Math.max(z0, z1) + 0.05);
    }
    fence(-33, 20, -33, -15); fence(-33, -15, 28, -15); fence(28, -15, 28, 20);
    // dumpsters
    for (const x of [-18, -15]) {
      solid(M.green, x - 1.1, x + 1.1, 0.25, 1.45, -10, -8.6);
      box(M.black, 2.28, 0.09, 1.5, x, 1.52, -9.3, 0.03, 0.06);
      for (let k = -0.8; k <= 0.8; k += 0.4) box(M.green, 0.08, 1.1, 0.05, x + k, 0.85, -8.57);
      for (const a of [-0.9, 0.9]) for (const b of [-9.8, -8.8]) cyl(M.rubber, 0.13, 0.1, x + a, 0.15, b, 0, 0, Math.PI / 2);
    }
    // standby generator + diesel tank
    bx(M.concrete, 22.2, 25.2, 0, 0.2, -5.5, -1.5);
    solid(M.coping, 22.5, 24.9, 0.2, 1.8, -5.2, -1.8);
    for (let k = 0; k < 14; k++) bx(M.black, 24.9, 24.92, 0.5 + k * 0.07, 0.53 + k * 0.07, -4.8, -2.8);
    pipe(M.trim, [[23, 1.8, -4.8], [23, 2.8, -4.8], [23.4, 2.8, -4.8]], 0.09);
    cyl(M.white, 0.75, 3, 24, 1.15, 1.6, Math.PI / 2, 0, 0, 24);
    for (const z of [0.1, 3.1]) add(new THREE.SphereGeometry(0.75, 24, 12), M.white, 24, 1.15, z);
    for (const z of [0.5, 2.7]) bx(M.trim, 23.4, 24.6, 0, 0.55, z - 0.12, z + 0.12);
    plane(textDecal('DIESEL  ⚠', '#b3211d', 512, 128), 1.6, 0.4, 24.76, 1.15, 1.6, Math.PI / 2);
    col(23.2, 24.8, 0, 1.9, -0.6, 3.8);
    pipe(M.yellow, [[23.3, 1.2, 0.3], [22.5, 0.5, -0.5], [23, 0.5, -1.8]], 0.035);
    // bench and site props
    for (let k = 0; k < 3; k++) box(M.wood, 2, 0.05, 0.13, 18, 0.52, 8.15 + k * 0.16, 0.012);
    for (let k = 0; k < 2; k++) box(M.wood, 2, 0.13, 0.04, 18, 0.74 + k * 0.17, 8.0, 0.012);
    for (const s of [-0.85, 0.85]) { bx(M.trim, 18 + s - 0.04, 18 + s + 0.04, 0.04, 0.5, 8.05, 8.55); bx(M.trim, 18 + s - 0.04, 18 + s + 0.04, 0.5, 1.0, 7.96, 8.0); }
    col(17, 19, 0, 0.9, 7.95, 8.6);
    for (const [x, z] of [[7.6, 9], [8.4, 10.2], [-22.5, 8.5], [-22.5, 10], [9.8, 12]]) cone(x, z);
    barrel(-22.3, 0.02, 2, M.orange); barrel(-22.3, 0.02, 1.2); crate(-22.2, 0.02, -0.5); crate(-22.2, 0.5, -0.5, 0.2);
    // trees: branching trunks with alpha-cut leaf cards
    const trees = [[-30, -11], [-24, -12], [-17, -13], [-8, -12], [1, -13], [11, -12], [19, -13], [26, -9], [-29, 1], [-28, 12], [27, 12]];
    for (const [x, z] of trees) {
      const h = rr(4, 6);
      cyl(M.bark, 0.14, h, x, h / 2, z, 0, 0, 0, 10, 0.3);
      for (let b = 0; b < 6; b++) { const a = b * 1.05; pipe(M.bark, [[x, h * rr(0.6, 0.9), z], [x + Math.cos(a) * 1.4, h + rr(0, 1.2), z + Math.sin(a) * 1.4]], 0.06); }
      for (let i = 0; i < 260; i++) {
        const v = new THREE.Vector3(rr(-1, 1), rr(-1, 1), rr(-1, 1)); if (v.lengthSq() > 1) v.setLength(rr(0.6, 1));
        plane(M.leaf, 0.9, 0.9, x + v.x * 2.3, h + 1.1 + v.y * 2, z + v.z * 2.3, rnd() * 6.28, rr(-1, 1));
      }
      col(x - 0.3, x + 0.3, 0, h, z - 0.3, z + 0.3);
    }
  }

  /* ═════════════ FINALISE ═════════════ */
  const noShadow = new Set([M.glass, M.sign, M.star, M.ambText, M.screen, M.panel]);
  for (const [mat, geos] of buckets) {
    const m = new THREE.Mesh(mergeGeometries(geos), mat);
    m.castShadow = !noShadow.has(mat); m.receiveShadow = true;
    group.add(m);
    geos.forEach(g => g.dispose());
  }
  scene.add(group);

  function refreshColliders() {
    localBoxes.forEach((e, i) => {
      colliders[i] ||= new THREE.Box3();
      if (e.door && e.door.t > 0.7) colliders[i].makeEmpty();
      else colliders[i].copy(e.box).applyMatrix4(group.matrixWorld);
      if (e.door) e.door.index = i;
    });
  }
  /** Move/rotate on your map. Use 90° steps so AABB colliders stay tight. */
  function place(pos, ry = 0) {
    const loose = pickables.filter(p => p.parent === scene);
    loose.forEach(p => group.attach(p));
    group.position.copy(pos); group.rotation.y = ry; group.updateMatrixWorld(true);
    // props become direct scene children so external carry/throw code can treat them as world objects
    pickables.forEach(p => { if (p.parent === group) scene.attach(p); });
    refreshColliders();
  }
  place(position, rotationY);

  const ray = new THREE.Raycaster();
  /** Call on E keypress. Walls occlude, so doors can't be used through them. */
  function tryInteract(camera, maxDist = 4) {
    ray.setFromCamera(new THREE.Vector2(0, 0), camera);
    ray.far = maxDist;
    const hit = ray.intersectObject(group, true).find(h => h.object.visible && h.object.material !== M.glass);
    const door = hit?.object.userData.door;
    if (door) door.target = door.target ? 0 : 1;
    return !!door;
  }

  let clock = 0, night = 0;
  function update(dt, playerPos) {
    clock += dt;
    for (const d of doors) {
      if (d.t === d.target) continue;
      // don't close onto the player
      if (!d.target && playerPos) {
        const wb = localBoxes[d.index].box.clone().applyMatrix4(group.matrixWorld).expandByScalar(0.45);
        if (playerPos.x > wb.min.x && playerPos.x < wb.max.x && playerPos.z > wb.min.z && playerPos.z < wb.max.z &&
            playerPos.y > wb.min.y - 1 && playerPos.y < wb.max.y + 1) continue;
      }
      d.t = THREE.MathUtils.clamp(d.t + Math.sign(d.target - d.t) * d.speed * dt, 0, 1);
      d.update(d.t * d.t * (3 - 2 * d.t));
      d.root.updateMatrixWorld(true);
      refreshColliders();
    }
    beacons.forEach((m, i) => {
      const bay = doors[i];
      m.emissiveIntensity = bay.t > 0.01 ? (Math.sin(clock * 10) > 0 ? 4 : 0.1) : 0.2;
    });
  }

  /** hour in [0, 24). Only intensities change, so no shader recompiles. */
  function setTimeOfDay(hour) {
    const s = THREE.MathUtils.smoothstep;
    const day = s(hour, 5.5, 7.5) * (1 - s(hour, 17.5, 19.5));
    night = 1 - day;
    lights.interior.forEach(l => l.intensity = l.userData.base * (0.45 + 0.55 * night));
    lights.exterior.forEach(l => l.intensity = l.userData.base * night);
    M.lamp.emissiveIntensity = 0.1 + 2.4 * night;
    M.panel.emissiveIntensity = 0.6 + 0.9 * night;
    Object.values(M).forEach(m => m.envMapIntensity = 0.12 + 0.68 * day);
  }
  setTimeOfDay(12);

  return { group, colliders, walkables, interactables, pickables, lights, doors, update, tryInteract, setTimeOfDay, place };
}