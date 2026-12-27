import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
const rr = (a, b) => a + rnd() * (b - a);
const pick = a => a[(rnd() * a.length) | 0];
const gray = v => `rgb(${v | 0},${v | 0},${v | 0})`;
const V = (x, y, z) => new THREE.Vector3(x, y, z);

/* ═════════════════════ PROCEDURAL PBR TEXTURES ═════════════════════ */
function canvas(s) {
  const c = document.createElement('canvas'); c.width = c.height = s;
  return [c, c.getContext('2d', { willReadFrequently: true })];
}
function texture(c, srgb) {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
function normalFromHeight(hc, strength) {
  const s = hc.width, src = hc.getContext('2d').getImageData(0, 0, s, s).data;
  const [c, g] = canvas(s), out = g.createImageData(s, s);
  const H = (x, y) => src[(((y + s) % s) * s + ((x + s) % s)) * 4] / 255;
  for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
    const dx = (H(x - 1, y) - H(x + 1, y)) * strength, dy = (H(x, y + 1) - H(x, y - 1)) * strength;
    const l = Math.hypot(dx, dy, 1), i = (y * s + x) * 4;
    out.data[i] = (dx / l * 0.5 + 0.5) * 255; out.data[i + 1] = (dy / l * 0.5 + 0.5) * 255;
    out.data[i + 2] = (1 / l * 0.5 + 0.5) * 255; out.data[i + 3] = 255;
  }
  g.putImageData(out, 0, 0);
  return texture(c, false);
}
/* Every painter has the same signature: (colorCtx, heightCtx, roughCtx, size) */
function pbr({ base, tile = 1, rough = 210, metal = 0, strength = 3, size = 512, world = true, paint }) {
  const [cc, c] = canvas(size), [hc, h] = canvas(size), [rc, r] = canvas(size), [mc, m] = canvas(size);
  c.fillStyle = base; h.fillStyle = gray(128); r.fillStyle = gray(rough); m.fillStyle = gray(metal);
  for (const x of [c, h, r, m]) x.fillRect(0, 0, size, size);
  paint?.(c, h, r, size);
  for (let i = 0; i < size * 14; i++) { // fine grit and wear
    const x = rnd() * size, y = rnd() * size, q = rr(1, 3);
    c.fillStyle = rnd() > 0.5 ? 'rgba(255,240,215,0.09)' : 'rgba(20,10,0,0.11)'; c.fillRect(x, y, q, q);
    h.fillStyle = rnd() > 0.5 ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.1)'; h.fillRect(x, y, q, q);
  }
  const mat = new THREE.MeshStandardMaterial({
    map: texture(cc, true), normalMap: normalFromHeight(hc, strength),
    roughnessMap: texture(rc, false), roughness: 1, metalnessMap: texture(mc, false), metalness: 1
  });
  mat.userData = { tile, world };
  return mat;
}
function paintBrick(c, h, r, s) {
  c.fillStyle = '#a99a89'; c.fillRect(0, 0, s, s);
  h.fillStyle = gray(60); h.fillRect(0, 0, s, s);
  const nx = 6, ny = 18, bw = s / nx, bh = s / ny;
  const cols = ['#8e3f2e', '#9b4a34', '#7a3327', '#a4553a', '#6a2f27', '#924432'];
  for (let j = 0; j < ny; j++) {
    const row = Array.from({ length: nx }, () => pick(cols));
    for (let i = -1; i <= nx; i++) {
      const x = i * bw + (j % 2) * bw / 2 + 3, y = j * bh + 3;
      c.fillStyle = row[(i + nx) % nx]; c.fillRect(x, y, bw - 6, bh - 6);
      h.fillStyle = gray(rr(170, 205)); h.fillRect(x, y, bw - 6, bh - 6);
    }
  }
}
function paintStone(c, h, r, s) {
  c.fillStyle = '#aaa08e'; c.fillRect(0, 0, s, s);
  h.fillStyle = gray(50); h.fillRect(0, 0, s, s);
  const cols = ['#b9a888', '#a08f74', '#c7b99b', '#8f8371', '#ad9a7c', '#988b7a'];
  const rows = 9, rh = s / rows;
  for (let j = 0; j < rows; j++) {
    const widths = []; let total = 0;
    while (total < s) { const w = rr(0.09, 0.22) * s; widths.push(w); total += w; }
    const k = s / total; let x = rr(0, 80);
    for (let w of widths) {
      w *= k;
      const y = j * rh, q = () => rr(3, 12), col = pick(cols), shade = rr(165, 235);
      const pts = [[q(), q()], [w / 2, rr(2, 8)], [w - q(), q()], [w - rr(2, 7), rh / 2],
        [w - q(), rh - q()], [w / 2, rh - rr(2, 8)], [q(), rh - q()], [rr(2, 7), rh / 2]];
      for (const o of [-s, 0]) for (const [ctx, fill] of [[c, col], [h, gray(shade)]]) {
        ctx.fillStyle = fill; ctx.beginPath();
        pts.forEach(([px, py], i) => i ? ctx.lineTo(x + o + px, y + py) : ctx.moveTo(x + o + px, y + py));
        ctx.closePath(); ctx.fill();
      }
      x += w;
    }
  }
}
function paintShingle(c, h, r, s) {
  const cols = ['#54483e', '#4a4038', '#615348', '#403832', '#59493c'];
  const rows = 10, rh = s / rows;
  for (let j = 0; j < rows; j++) {
    let x = 0;
    while (x < s) {
      const w = Math.min(rr(40, 95), s - x), y = j * rh;
      c.fillStyle = pick(cols); c.fillRect(x, y, w, rh);
      const g = h.createLinearGradient(0, y, 0, y + rh);
      g.addColorStop(0, gray(70)); g.addColorStop(1, gray(rr(180, 220)));
      h.fillStyle = g; h.fillRect(x, y, w, rh);
      c.fillStyle = 'rgba(10,8,5,0.55)'; c.fillRect(x, y, 3, rh); c.fillRect(x, y + rh - 5, w, 5);
      h.fillStyle = gray(30); h.fillRect(x, y, 3, rh);
      x += w;
    }
  }
}
function paintWood(c, h, r, s) {
  for (let i = 0; i < 1300; i++) {
    const x = rnd() * s, y = rnd() * s, w = rr(1, 3), len = rr(30, 260), dark = rnd() > 0.35;
    c.fillStyle = dark ? 'rgba(20,8,0,0.3)' : 'rgba(255,210,150,0.13)'; c.fillRect(x, y, w, len);
    h.fillStyle = gray(dark ? 95 : 155); h.fillRect(x, y, w, len);
    r.fillStyle = gray(rr(130, 210)); r.fillRect(x, y, w, len);
  }
}
function paintPlanks(c, h, r, s) {
  paintWood(c, h, r, s);
  for (let i = 0; i < 10; i++) {
    const x = i * s / 10;
    c.fillStyle = `rgba(${rnd() > 0.5 ? '255,205,140' : '40,20,0'},0.13)`; c.fillRect(x, 0, s / 10, s);
    c.fillStyle = '#35200f'; c.fillRect(x, 0, 2, s); c.fillRect(x, rnd() * s, s / 10, 2);
    h.fillStyle = gray(30); h.fillRect(x, 0, 2, s);
  }
}
function paintTile(c, h, r, s) {
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
    c.fillStyle = `rgba(90,75,55,${rr(0, 0.14)})`; c.fillRect(i * s / 4, j * s / 4, s / 4, s / 4);
  }
  for (let i = 0; i < 4; i++) for (const [ctx, col] of [[c, '#8d8478'], [h, gray(40)], [r, gray(230)]]) {
    ctx.fillStyle = col; ctx.fillRect(i * s / 4, 0, 4, s); ctx.fillRect(0, i * s / 4, s, 4);
  }
}
function paintBlotch(c, h, r, s) {
  for (let i = 0; i < 260; i++) {
    const x = rnd() * s, y = rnd() * s, q = rr(4, 28);
    c.fillStyle = rnd() > 0.5 ? 'rgba(255,245,220,0.05)' : 'rgba(60,45,25,0.05)';
    c.beginPath(); c.arc(x, y, q, 0, 7); c.fill();
    h.fillStyle = rnd() > 0.5 ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.12)';
    h.beginPath(); h.arc(x, y, q / 3, 0, 7); h.fill();
  }
}

function createMaterials(overrides) {
  const std = (color, roughness = 0.7, metalness = 0, extra = {}) =>
    new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });
  return Object.assign({
    brick: pbr({ base: '#8e3f2e', tile: 1.35, size: 1024, strength: 4, paint: paintBrick }),
    stone: pbr({ base: '#a99a80', tile: 1.5, size: 1024, strength: 5, paint: paintStone }),
    stucco: pbr({ base: '#ddd0b4', tile: 2, rough: 235, paint: paintBlotch }),
    plaster: pbr({ base: '#e8e1d2', tile: 2.5, rough: 230, strength: 1, paint: paintBlotch }),
    shingle: pbr({ base: '#4d423a', tile: 1.5, size: 1024, rough: 225, strength: 4, world: false, paint: paintShingle }),
    timber: pbr({ base: '#3f2a1c', tile: 1.2, world: false, paint: paintWood }),
    wood: pbr({ base: '#764a2a', tile: 1.2, rough: 160, world: false, paint: paintWood }),
    floor: pbr({ base: '#93653c', tile: 1.6, rough: 140, paint: paintPlanks }),
    tile: pbr({ base: '#c9bda8', tile: 1.6, rough: 90, paint: paintTile }),
    concrete: pbr({ base: '#aaa69c', tile: 2.5, rough: 235, paint: paintBlotch }),
    asphalt: pbr({ base: '#46474a', tile: 2, rough: 240, paint: paintBlotch }),
    soil: pbr({ base: '#4a3524', tile: 1, rough: 250, strength: 5, size: 256, paint: paintBlotch }),
    lawn: pbr({ base: '#566f2d', tile: 3, rough: 250, paint: paintBlotch }),
    frame: std('#251c16', 0.5, 0.1),
    cream: std('#e9e3d3', 0.6),
    stoneTrim: std('#c4b8a0', 0.85),
    iron: std('#1d1e1f', 0.45, 0.8),
    steel: std('#b7bbbd', 0.28, 0.9),
    white: std('#eeeae2', 0.3),
    linen: std('#d9d0bc', 0.95),
    navy: std('#2e3f57', 0.95),
    sofa: std('#6b7062', 0.95),
    rug: std('#7c342b', 1),
    red: std('#a92318', 0.45, 0.2),
    orange: std('#e8590c', 0.6),
    blue: std('#245a8a', 0.6),
    green: std('#33533a', 0.7),
    terracotta: std('#a65a38', 0.9),
    rubber: std('#161616', 0.9),
    glass: new THREE.MeshPhysicalMaterial({ color: '#9fbac4', roughness: 0.03, metalness: 0.2, transparent: true, opacity: 0.24, depthWrite: false, side: THREE.DoubleSide }),
    lamp: std('#fff0c8', 0.4, 0, { emissive: '#ffc26b', emissiveIntensity: 1 }),
    screen: std('#0b151b', 0.15, 0.3, { emissive: '#3d7fb5', emissiveIntensity: 0.6 }),
    fire: std('#ff7a18', 1, 0, { emissive: '#ff5200', emissiveIntensity: 2.5 })
  }, overrides);
}

/* ═════════════════════════ MAIN FACTORY ═════════════════════════ */
export function createBuilding(scene, materials = {}, options = {}) {
  seed = 7;
  const { position = V(0, 0, 0), rotationY = 0, site = true, backdrop = true } = options;
  const M = createMaterials(materials);
  const root = new THREE.Group(); root.name = 'TudorHouse';
  const G = new THREE.Group(); root.add(G); // static geometry, merged at the end
  const colliders = [], walkables = [], doors = [], pickables = [], props = [], leaves = [];
  const lights = { interior: [], exterior: [] };

  const F = 0.35;   // ground floor
  const U = 3.35;   // upper floor
  const WT = 6.1;   // upper wall top
  const MR = 3.6, MC = -0.5, MH = 4.5; // main roof rise, centre Z, half depth

  /* ───────── primitives ───────── */
  function add(geo, mat, x = 0, y = 0, z = 0, p = G, rx = 0, ry = 0, rz = 0) {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z); m.rotation.set(rx, ry, rz);
    m.castShadow = !mat.transparent; m.receiveShadow = true;
    p.add(m); return m;
  }
  function boxGeo(w, h, d, t = 1) {
    const g = new THREE.BoxGeometry(w, h, d), uv = g.attributes.uv;
    const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]], o = rnd();
    for (let i = 0; i < 24; i++) {
      const [a, b] = dims[(i / 4) | 0];
      uv.setXY(i, uv.getX(i) * a / t + o, uv.getY(i) * b / t + o);
    }
    return g;
  }
  const box = (w, h, d, mat, x, y, z, p = G, rx, ry, rz) => add(boxGeo(w, h, d, mat.userData.tile || 1), mat, x, y, z, p, rx, ry, rz);
  const rbox = (w, h, d, mat, x, y, z, p = G, r = 0.04) => add(new RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 3, h / 3, d / 3)), mat, x, y, z, p);
  const cyl = (r1, r2, h, mat, x, y, z, p = G, rx, ry, rz, seg = 16) => add(new THREE.CylinderGeometry(r1, r2, h, seg), mat, x, y, z, p, rx, ry, rz);
  function beam(a, b, w, mat, p = G, round = false) {
    const d = b.clone().sub(a), len = d.length();
    const m = add(round ? new THREE.CylinderGeometry(w / 2, w / 2, len, 10) : boxGeo(w, len, w), mat, 0, 0, 0, p);
    m.position.copy(a).add(b).multiplyScalar(0.5);
    m.quaternion.setFromUnitVectors(V(0, 1, 0), d.normalize());
    return m;
  }
  const col = (x0, y0, z0, x1, y1, z1) => {
    const b = new THREE.Box3(V(x0, y0, z0), V(x1, y1, z1)); colliders.push(b); return b;
  };
  const walkMat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  function walkQuad(a, b, c, d) {
    const g = new THREE.BufferGeometry().setFromPoints([a, b, c, a, c, d]);
    const m = new THREE.Mesh(g, walkMat); m.visible = false; m.userData.walkable = true;
    root.add(m); walkables.push(m);
  }
  const walkRect = (x0, z0, x1, z1, y) => walkQuad(V(x0, y, z0), V(x0, y, z1), V(x1, y, z1), V(x1, y, z0));
  function slabRect(x0, z0, x1, z1, y0, y1, mat) {
    box(x1 - x0, y1 - y0, z1 - z0, mat, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  }

  /* ───────── wall system: axis 'x' runs along X, 'z' along Z ───────── */
  const P = (axis, u, y, v) => axis === 'x' ? V(u, y, v) : V(v, y, u);
  const abox = (axis, len, h, th, mat, u, y, v, p = G) =>
    axis === 'x' ? box(len, h, th, mat, u, y, v, p) : box(th, h, len, mat, v, y, u, p);
  const hole = (at, w, y0, y1, extra = {}) => ({ at, w, y0, y1, ...extra });

  function windowUnit(axis, fixed, out, { at, w, y0, y1, cols = 2 }) {
    const H = y1 - y0, cy = (y0 + y1) / 2, v = fixed + out * 0.05, inV = fixed - out * 0.15;
    for (const s of [-1, 1]) abox(axis, 0.08, H, 0.11, M.frame, at + s * (w / 2 - 0.04), cy, v);
    for (const y of [y0 + 0.04, y1 - 0.04]) abox(axis, w, 0.08, 0.11, M.frame, at, y, v);
    abox(axis, w - 0.08, H - 0.08, 0.012, M.glass, at, cy, v);
    const sw = w / cols;
    for (let i = 0; i < cols; i++) {
      const cx = at - w / 2 + sw * (i + 0.5);
      if (i) abox(axis, 0.09, H, 0.12, M.frame, at - w / 2 + sw * i, cy, v);
      abox(axis, 0.025, H - 0.1, 0.045, M.frame, cx, cy, v);
      for (const k of [1, 2]) abox(axis, sw - 0.06, 0.025, 0.047, M.frame, cx, y0 + H * k / 3, v);
    }
    abox(axis, w + 0.22, 0.09, 0.2, M.stoneTrim, at, y0 - 0.045, fixed + out * 0.13);
    abox(axis, w + 0.18, 0.13, 0.08, y0 < U ? M.stoneTrim : M.timber, at, y1 + 0.065, fixed + out * 0.165);
    // interior casing and stool
    for (const s of [-1, 1]) abox(axis, 0.09, H + 0.09, 0.04, M.cream, at + s * (w / 2 + 0.045), cy + 0.045, inV);
    abox(axis, w + 0.18, 0.09, 0.045, M.cream, at, y1 + 0.045, inV);
    abox(axis, w + 0.24, 0.05, 0.14, M.cream, at, y0 - 0.025, fixed - out * 0.18);
  }

  function wall({ axis, fixed, a, b, y0, y1, out = 1, skin = M.plaster, holes = [] }) {
    const sorted = [...holes].sort((m, n) => m.at - n.at);
    const piece = (u0, u1, v0, v1) => {
      if (u1 - u0 < 0.005 || v1 - v0 < 0.005) return;
      for (const [s, mat] of [[1, skin], [-1, M.plaster]])
        abox(axis, u1 - u0, v1 - v0, 0.14, mat, (u0 + u1) / 2, (v0 + v1) / 2, fixed + s * out * 0.07);
    };
    const solid = (u0, u1) => {
      if (u1 - u0 < 0.02) return;
      const p = P(axis, u0, y0, fixed - 0.14), q = P(axis, u1, y1, fixed + 0.14);
      col(p.x, p.y, p.z, q.x, q.y, q.z);
    };
    let cur = a, run = a;
    for (const h of sorted) {
      const l = h.at - h.w / 2, r = h.at + h.w / 2;
      piece(cur, l, y0, y1); piece(l, r, y0, h.y0); piece(l, r, h.y1, y1); cur = r;
      if (h.door) { solid(run, l); run = r; } else windowUnit(axis, fixed, out, h);
    }
    piece(cur, b, y0, y1); solid(run, b);
  }

  /* ───────── doors ───────── */
  function register(pivot, apply) {
    const d = { pivot, apply, t: 0, open: false, dirty: true, box: new THREE.Box3() };
    pivot.userData = { interactive: 'door', door: d, toggle: () => { d.open = !d.open; d.dirty = true; } };
    doors.push(d); colliders.push(d.box); return d;
  }
  function makeDoor(axis, fixed, at, y, swing, w = 1.1, mat = M.wood) {
    const pivot = new THREE.Group(); pivot.position.copy(P(axis, at - w / 2 + 0.03, y, fixed));
    const base = axis === 'x' ? 0 : -Math.PI / 2; pivot.rotation.y = base; root.add(pivot);
    const lw = w - 0.06, H = 2.17;
    box(lw, H, 0.055, mat, lw / 2, H / 2 + 0.01, 0, pivot);
    for (const s of [-1, 1]) {
      for (const [py, ph] of [[0.55, 0.75], [1.55, 0.95]]) for (const px of [0.3, 0.7])
        rbox(lw * 0.3, ph, 0.015, mat, lw * px, py, s * 0.032, pivot);
      add(new THREE.SphereGeometry(0.035, 12, 8), M.steel, lw - 0.1, 1.02, s * 0.08, pivot);
      cyl(0.018, 0.018, 0.05, M.steel, lw - 0.1, 1.02, s * 0.05, pivot, Math.PI / 2);
    }
    for (const s of [-1, 1]) abox(axis, 0.07, H + 0.07, 0.32, M.cream, at + s * w / 2, y + H / 2 + 0.035, fixed);
    abox(axis, w + 0.14, 0.09, 0.33, M.cream, at, y + H + 0.07, fixed);
    register(pivot, k => pivot.rotation.y = base + swing * 1.65 * k);
  }

  /* ═════════════ GROUND FLOOR SHELL ═════════════ */
  const win = (at, w, base, cols = 2, h = 1.35, sill = 0.85) => hole(at, w, base + sill, base + sill + h, { cols });
  const dh = (at, w, base, h = 2.22) => hole(at, w, base, base + h, { door: true });

  wall({ axis: 'x', fixed: -5, a: -7, b: 7, y0: 0, y1: U, out: -1, skin: M.brick,
    holes: [win(-5.4, 1.4, F), win(-3.0, 1.4, F), win(2.4, 1.3, F, 2, 1.0, 1.15), dh(5.0, 1.1, F)] });
  wall({ axis: 'z', fixed: -7, a: -5, b: 5.2, y0: 0, y1: U, out: -1, skin: M.brick, holes: [win(-2.6, 1.3, F), win(3.8, 0.9, F, 1)] });
  wall({ axis: 'z', fixed: 7, a: -5, b: 5.2, y0: 0, y1: U, out: 1, skin: M.brick, holes: [win(-3.3, 1.2, F), win(1.5, 1.0, F, 1)] });
  wall({ axis: 'x', fixed: 5.2, a: -7, b: -1.6, y0: 0, y1: U, skin: M.brick, holes: [win(-4.3, 2.7, F, 3, 1.6, 0.7)] });
  wall({ axis: 'x', fixed: 5.2, a: 1.4, b: 7, y0: 0, y1: U, skin: M.brick, holes: [hole(4.2, 4.6, 0.06, 2.56, { door: true })] });
  wall({ axis: 'z', fixed: -1.6, a: 5.34, b: 5.6, y0: 0, y1: 3.1, out: -1, skin: M.stone });
  wall({ axis: 'z', fixed: 1.4, a: 5.34, b: 5.6, y0: 0, y1: 3.1, out: 1, skin: M.stone });

  // interior walls
  wall({ axis: 'z', fixed: -1.6, a: -4.86, b: 5.06, y0: F, y1: U - 0.2, holes: [dh(-3.2, 1.6, F, 2.4), dh(3.2, 1.1, F)] });
  wall({ axis: 'z', fixed: 1.4, a: -1.46, b: 5.06, y0: 0, y1: U - 0.2 });
  wall({ axis: 'x', fixed: -1.6, a: 1.4, b: 6.86, y0: 0, y1: U - 0.2, holes: [dh(3.0, 1.1, F)] });

  // brick corners, soldier course, plinth
  for (const [x, z] of [[-7, -5], [7, -5], [-7, 5.2], [7, 5.2]]) box(0.29, U, 0.29, M.brick, x, U / 2, z);
  for (const [axis, v, u0, u1] of [['x', 5.36, -7.16, -1.6], ['x', 5.36, 1.4, 7.16], ['z', -7.16, -5.16, 5.36], ['z', 7.16, -5.16, 5.36], ['x', -5.16, -7.16, 7.16]])
    for (let u = u0 + 0.04; u < u1; u += 0.078) abox(axis, 0.068, 0.22, 0.05, M.brick, u, U - 0.13, v);
  for (const [x0, x1] of [[-7.19, -1.6], [1.4, 1.9], [6.5, 7.19]]) box(x1 - x0, 0.36, 0.08, M.stoneTrim, (x0 + x1) / 2, 0.18, 5.36);

  /* ═════════════ STONE ENTRY + ARCHED DOOR ═════════════ */
  const EX = -0.1;
  {
    const sh = new THREE.Shape([[-1.74, 0], [1.54, 0], [1.54, 3.1], [-1.74, 3.1]].map(p => new THREE.Vector2(...p)));
    const h = new THREE.Path();
    h.moveTo(EX - 0.59, F); h.lineTo(EX - 0.59, F + 1.7);
    h.absarc(EX, F + 1.7, 0.59, Math.PI, 0, true); h.lineTo(EX + 0.59, F); h.closePath();
    sh.holes.push(h);
    add(new THREE.ExtrudeGeometry(sh, { depth: 0.28, bevelEnabled: false, curveSegments: 24 }), M.stone, 0, 0, 5.46);
    col(-1.74, 0, 5.46, EX - 0.59, 3.1, 5.74); col(EX + 0.59, 0, 5.46, 1.54, 3.1, 5.74);
    for (let i = 0; i <= 12; i++) { // voussoirs
      const a = Math.PI * i / 12;
      rbox(0.18, 0.28, 0.12, M.stoneTrim, EX + Math.cos(a) * 0.73, F + 1.7 + Math.sin(a) * 0.73, 5.75).rotation.z = a - Math.PI / 2;
    }
    for (const s of [-1, 1]) for (let i = 0; i < 6; i++)
      rbox(i % 2 ? 0.24 : 0.34, 0.27, 0.11, M.stoneTrim, EX + s * (0.6 + (i % 2 ? 0.12 : 0.17)), F + 0.14 + i * 0.285, 5.75);
    for (const x of [-1.6, 1.4]) for (let i = 0; i < 9; i++) rbox(i % 2 ? 0.32 : 0.46, 0.3, 0.36, M.stone, x, 0.17 + i * 0.335, 5.6, G, 0.06);

    // arched plank door
    const pivot = new THREE.Group(); pivot.position.set(EX - 0.57, F, 5.56); root.add(pivot);
    const leaf = new THREE.Shape();
    leaf.moveTo(0, 0.01); leaf.lineTo(1.14, 0.01); leaf.lineTo(1.14, 1.7); leaf.absarc(0.57, 1.7, 0.57, 0, Math.PI, false); leaf.closePath();
    const peep = new THREE.Path(); peep.absarc(0.57, 1.7, 0.17, 0, Math.PI * 2, true); leaf.holes.push(peep);
    add(new THREE.ExtrudeGeometry(leaf, { depth: 0.07, bevelEnabled: false, curveSegments: 24 }).translate(0, 0, -0.035), M.wood, 0, 0, 0, pivot);
    add(new THREE.CircleGeometry(0.17, 24), M.glass, 0.57, 1.7, 0, pivot);
    for (const s of [-1, 1]) {
      add(new THREE.TorusGeometry(0.18, 0.025, 8, 32), M.iron, 0.57, 1.7, s * 0.04, pivot);
      for (const x of [0.19, 0.38, 0.57, 0.76, 0.95]) box(0.012, 1.45, 0.008, M.frame, x, 0.75, s * 0.038, pivot);
      for (const y of [0.3, 1.3]) {
        box(0.75, 0.065, 0.015, M.iron, 0.39, y, s * 0.046, pivot);
        for (let x = 0.1; x < 0.75; x += 0.16) add(new THREE.SphereGeometry(0.018, 8, 6), M.iron, x, y, s * 0.058, pivot);
      }
      add(new THREE.TorusGeometry(0.065, 0.012, 8, 20), M.iron, 0.93, 1.05, s * 0.065, pivot);
    }
    register(pivot, k => pivot.rotation.y = 1.65 * k);
  }

  /* ═════════════ GARAGE OVERHEAD DOOR (sectional) ═════════════ */
  {
    const pivot = new THREE.Group(); pivot.position.set(4.2, 0.06, 5.22); root.add(pivot);
    const sections = [];
    for (let i = 0; i < 5; i++) {
      const s = new THREE.Group(); pivot.add(s); sections.push(s);
      box(4.56, 0.49, 0.07, M.wood, 0, 0, 0, s);
      for (let k = 0; k < 4; k++) {
        const x = -1.71 + k * 1.14;
        if (i === 4) {
          box(0.9, 0.3, 0.012, M.screen, x, 0, 0.04, s);
          box(0.025, 0.3, 0.015, M.frame, x, 0, 0.05, s);
        } else rbox(0.92, 0.33, 0.03, M.wood, x, 0, 0.042, s);
        for (const e of [-1, 1]) box(1.0, 0.035, 0.03, M.timber, x, e * 0.2, 0.05, s);
      }
      for (const x of [-2.26, -1.14, 0, 1.14, 2.26]) box(0.07, 0.49, 0.035, M.timber, x, 0, 0.047, s);
      if (i === 2) for (const x of [-0.25, 0.25]) box(0.05, 0.2, 0.04, M.iron, x, 0, 0.08, s);
    }
    const apply = k => sections.forEach((s, i) => {
      const h = 0.25 + i * 0.5 + k * 2.5, over = Math.max(0, h - 2.5);
      s.position.set(0, Math.min(h, 2.5), -over);
      s.rotation.x = -Math.PI / 2 * THREE.MathUtils.clamp(over / 0.25, 0, 1);
    });
    apply(0);
    register(pivot, apply);
    for (const s of [-1, 1]) {
      box(0.14, 2.6, 0.16, M.timber, 4.2 + s * 2.36, 1.33, 5.32);
      box(0.05, 2.5, 0.05, M.steel, 4.2 + s * 2.31, 1.3, 5.02);
      box(0.05, 0.05, 2.8, M.steel, 4.2 + s * 2.31, 2.62, 3.65);
    }
    box(5.0, 0.22, 0.2, M.timber, 4.2, 2.69, 5.33);
  }

  /* ═════════════ UPPER SHELL: STUCCO ═════════════ */
  const up = { y0: U, y1: WT, skin: M.stucco };
  const faces = [
    { axis: 'x', fixed: -5, a: -7, b: 7, out: -1, holes: [win(-4.3, 2.0, U, 3), win(-0.1, 0.7, U, 1, 0.8, 1.4), win(4.2, 1.8, U, 2)] },
    { axis: 'z', fixed: -7, a: -5, b: 5.2, out: -1, holes: [win(-2.6, 1.2, U), win(3.5, 1.0, U, 1)] },
    { axis: 'z', fixed: 7, a: -5, b: 5.2, out: 1, holes: [win(-2.6, 1.2, U), win(2.0, 1.2, U)] },
    { axis: 'x', fixed: 5.2, a: -7, b: -1.6, out: 1, holes: [win(-4.3, 2.5, U, 3)] },
    { axis: 'x', fixed: 4, a: -1.6, b: 1.4, out: 1, holes: [win(EX, 0.8, U, 1, 0.65, 1.95)] },
    { axis: 'x', fixed: 5.2, a: 1.4, b: 7, out: 1, holes: [win(4.2, 2.3, U, 3)] },
    { axis: 'z', fixed: -1.6, a: 4, b: 5.06, out: 1, holes: [] },
    { axis: 'z', fixed: 1.4, a: 4, b: 5.06, out: -1, holes: [] }
  ];
  faces.forEach(f => wall({ ...up, ...f }));

  // half-timbering on a flat face
  function timber(axis, fixed, out, u0, y0, u1, y1, w = 0.16) {
    const du = u1 - u0, dy = y1 - y0, len = Math.hypot(du, dy);
    const p = P(axis, (u0 + u1) / 2, (y0 + y1) / 2, fixed + out * (0.163 + rr(0, 0.008)));
    if (axis === 'x') box(w, len, 0.06, M.timber, p.x, p.y, p.z, G, 0, 0, -Math.atan2(du, dy));
    else box(0.06, len, w, M.timber, p.x, p.y, p.z, G, Math.atan2(du, dy), 0, 0);
  }
  for (const { axis, fixed, a, b, out, holes } of faces) {
    const T = (u0, y0, u1, y1, w) => timber(axis, fixed, out, u0, y0, u1, y1, w);
    T(a - 0.1, U + 0.1, b + 0.1, U + 0.1, 0.24); T(a - 0.1, WT - 0.09, b + 0.1, WT - 0.09, 0.2);
    T(a, U, a, WT, 0.22); T(b, U, b, WT, 0.22);
    let cur = a;
    for (const h of [...holes].sort((m, n) => m.at - n.at).concat({ at: b, w: 0 })) {
      const l = h.at - h.w / 2, span = l - cur;
      if (span > 0.5) {
        const n = Math.ceil(span / 1.15);
        for (let i = 1; i < n; i++) T(cur + span * i / n, U, cur + span * i / n, WT);
        T(cur, U + 0.85, l, U + 0.85, 0.13);
        T(cur + 0.08, U + 0.15, cur + span / n - 0.05, U + 0.8, 0.12);
        if (n > 1) T(l - 0.08, U + 0.15, l - span / n + 0.05, U + 0.8, 0.12);
      }
      if (h.w) {
        T(l - 0.07, U, l - 0.07, WT, 0.13); T(l + h.w + 0.07, U, l + h.w + 0.07, WT, 0.13);
        if (h.y0 - U > 0.5) { T(l, h.y0 - 0.16, l + h.w, h.y0 - 0.16, 0.12); T(h.at, U, h.at, h.y0 - 0.14, 0.12); }
      }
      cur = h.at + h.w / 2;
    }
  }

  /* ═════════════ GABLES ═════════════ */
  function gable(axis, fixed, out, c, hw, y, rise, skin, decorate = true) {
    const sh = new THREE.Shape([[c - hw, y], [c + hw, y], [c, y + rise]].map(p => new THREE.Vector2(...p)));
    const g = new THREE.ExtrudeGeometry(sh, { depth: 0.28, bevelEnabled: false });
    if (axis === 'x') add(g, skin, 0, 0, fixed - 0.14);
    else { g.rotateY(-Math.PI / 2); add(g, skin, fixed + 0.14, 0, 0); }
    if (!decorate) return;
    const T = (u0, y0, u1, y1, w) => timber(axis, fixed, out, u0, y0, u1, y1, w);
    T(c - hw, y + 0.08, c + hw, y + 0.08, 0.2);
    T(c - hw + 0.15, y, c, y + rise - 0.1, 0.17); T(c + hw - 0.15, y, c, y + rise - 0.1, 0.17);
    T(c, y, c, y + rise - 0.1, 0.17);
    T(c - hw * 0.38, y + rise * 0.55, c + hw * 0.38, y + rise * 0.55, 0.14);
    for (const s of [-1, 1]) {
      T(c + s * hw * 0.5, y, c + s * hw * 0.5, y + rise * 0.48, 0.13);
      T(c + s * hw * 0.48, y + 0.1, c + s * 0.08, y + rise * 0.54, 0.12);
    }
  }
  gable('x', 5.2, 1, -4.3, 2.7, WT, 3.1, M.stucco);
  gable('x', 5.2, 1, 4.2, 2.8, WT, 2.8, M.stucco);
  gable('z', -7, -1, MC, MH, WT, MR, M.stucco);
  gable('z', 7, 1, MC, MH, WT, MR, M.stucco);
  gable('x', 5.6, 1, EX, 1.64, 3.1, 2.05, M.stone, false);

  /* ═════════════ ROOF ═════════════ */
  function slab(pts, th = 0.14) {
    let p = pts.slice();
    const normal = () => p[1].clone().sub(p[0]).cross(p[2].clone().sub(p[0])).normalize();
    if (normal().y < 0) p.reverse();
    const n = normal(), e = V(0, 1, 0).cross(n).normalize(), d = n.clone().cross(e);
    const q = p.map(v => v.clone().add(V(0, -th, 0)));
    const make = (tris, mat) => {
      const g = new THREE.BufferGeometry().setFromPoints(tris), t = mat.userData.tile || 1;
      g.setAttribute('uv', new THREE.Float32BufferAttribute(tris.flatMap(v => [v.dot(e) / t, v.dot(d) / t]), 2));
      g.computeVertexNormals(); add(g, mat);
    };
    make([p[0], p[1], p[2], p[0], p[2], p[3]], M.shingle);
    make([q[0], q[2], q[1], q[0], q[3], q[2]], M.wood);
    const sides = [];
    for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; sides.push(p[i], q[i], q[j], p[i], q[j], p[j]); }
    make(sides, M.timber);
  }
  const RY = WT + 0.16;
  const mainY = z => RY + MR * (1 - Math.abs(z - MC) / MH);
  const mainSlope = (x0, x1, ze) => slab([V(x0, mainY(MC), MC), V(x1, mainY(MC), MC), V(x1, mainY(ze), ze), V(x0, mainY(ze), ze)]);
  mainSlope(-7.4, 7.4, -5.45);
  mainSlope(-7.4, -1.6, 4.0); mainSlope(-1.6, 1.4, 4.45); mainSlope(1.4, 7.4, 4.0);
  for (let x = -7.3; x < 7.35; x += 0.32) cyl(0.085, 0.095, 0.34, M.shingle, x, mainY(MC) + 0.03, MC, G, 0, 0, Math.PI / 2);
  for (const x of [-7.4, 7.4]) for (const z of [-5.45, 4.0]) beam(V(x, mainY(MC) - 0.06, MC), V(x, mainY(z) - 0.06, z), 0.16, M.timber);

  function crossGable(cx, hw, rise, base, zf, o, zBackRidge, zBackEave) {
    const ue = hw + o, he = base - rise * o / hw, apex = base + rise;
    for (const s of [-1, 1]) {
      slab([V(cx, apex, zBackRidge), V(cx, apex, zf), V(cx + s * ue, he, zf), V(cx + s * ue, he, zBackEave)]);
      beam(V(cx, apex - 0.1, zf), V(cx + s * ue, he - 0.1, zf), 0.19, M.timber);                 // bargeboard
      beam(V(cx + s * ue, he - 0.1, zBackEave), V(cx + s * ue, he - 0.1, zf), 0.11, M.iron);     // gutter
      beam(V(cx, apex + 0.02, zBackRidge), V(cx + s * ue, he + 0.02, zBackEave), 0.07, M.iron); // valley flashing
    }
    for (let z = zBackRidge + 0.15; z < zf; z += 0.3) cyl(0.075, 0.085, 0.32, M.shingle, cx, apex + 0.03, z, G, Math.PI / 2);
    cyl(0.025, 0.06, 0.42, M.timber, cx, apex + 0.14, zf - 0.04); // finial
  }
  const back = r => MC + MH * (1 - r / MR);
  crossGable(-4.3, 2.7, 3.1, RY, 5.62, 0.38, back(3.1), 4.0);
  crossGable(4.2, 2.8, 2.8, RY, 5.62, 0.38, back(2.8), 4.0);
  crossGable(EX, 1.64, 2.05, 3.16, 5.98, 0.07, 4.14, 4.14);

  // eave gutters, downspouts, vents (rear layout inferred)
  beam(V(-7.4, mainY(-5.45) - 0.12, -5.47), V(7.4, mainY(-5.45) - 0.12, -5.47), 0.12, M.iron);
  beam(V(-1.3, mainY(4.45) - 0.12, 4.47), V(1.1, mainY(4.45) - 0.12, 4.47), 0.11, M.iron);
  for (const x of [-7.22, 7.22]) {
    beam(V(x, 5.65, -5.45), V(x, 5.3, -5.2), 0.09, M.iron, G, true);
    beam(V(x, 5.3, -5.2), V(x, 0.2, -5.2), 0.09, M.iron, G, true);
    beam(V(x, 0.2, -5.2), V(x, 0.08, -5.55), 0.09, M.iron, G, true);
  }
  for (const x of [-4, 0.5]) {
    cyl(0.07, 0.07, 0.65, M.iron, x, mainY(-2.6) + 0.25, -2.6);
    cyl(0.12, 0.12, 0.05, M.iron, x, mainY(-2.6) + 0.6, -2.6);
  }
  for (const x of [3, 5]) box(0.5, 0.18, 0.4, M.iron, x, mainY(-1.8) + 0.06, -1.8, G, -Math.atan(MR / MH));

  /* ═════════════ CHIMNEY + FIREPLACE ═════════════ */
  box(0.72, 3.6, 1.7, M.brick, -7.5, 1.8, 1.5);
  for (let i = 0; i < 5; i++) box(0.72, 0.14, 1.62 - i * 0.11, M.brick, -7.5, 3.67 + i * 0.14, 1.5);
  box(0.72, 6.0, 1.08, M.brick, -7.5, 7.3, 1.5);
  box(0.86, 0.12, 1.22, M.brick, -7.5, 10.15, 1.5); box(0.96, 0.14, 1.32, M.stoneTrim, -7.5, 10.36, 1.5);
  for (const z of [1.2, 1.8]) {
    cyl(0.14, 0.19, 0.55, M.terracotta, -7.5, 10.7, z);
    add(new THREE.TorusGeometry(0.14, 0.03, 8, 18), M.terracotta, -7.5, 10.98, z, G, Math.PI / 2);
  }
  col(-7.86, 0, 0.65, -7.14, 4, 2.35);
  // interior fireplace
  for (const s of [-1, 1]) box(0.45, 1.15, 0.35, M.stone, -6.64, F + 0.575, 1.5 + s * 0.68);
  box(0.45, 0.35, 1.71, M.stone, -6.64, F + 1.32, 1.5);
  box(0.03, 1.15, 1.02, M.iron, -6.83, F + 0.575, 1.5);
  box(0.6, 0.1, 1.95, M.timber, -6.6, F + 1.55, 1.5);
  box(0.26, 1.4, 1.3, M.stone, -6.73, F + 2.2, 1.5);
  box(0.65, 0.07, 1.8, M.stoneTrim, -6.3, F + 0.035, 1.5);
  for (let i = 0; i < 3; i++) cyl(0.06, 0.06, 0.7, M.timber, -6.65 + (i - 1) * 0.08, F + 0.14 + i * 0.04, 1.5, G, Math.PI / 2);
  for (let i = 0; i < 8; i++) add(new THREE.ConeGeometry(rr(0.04, 0.08), rr(0.18, 0.42), 7), M.fire, -6.65 + rr(-0.08, 0.08), F + 0.35, 1.5 + rr(-0.28, 0.28));
  col(-6.86, F, 0.55, -6.0, F + 1.6, 2.45);

  /* ═════════════ FLOORS, CEILINGS, STAIRS ═════════════ */
  for (const [x0, z0, x1, z1, mat] of [[-7, -5, -1.6, 5.2, M.floor], [-1.6, -5, 1.4, 5.6, M.floor], [1.4, -5, 7, -1.6, M.tile]]) {
    slabRect(x0, z0, x1, z1, 0, F, mat); walkRect(x0, z0, x1, z1, F);
  }
  slabRect(1.4, -1.6, 7, 5.34, 0, 0.06, M.concrete); walkRect(1.4, -1.6, 7, 5.34, 0.06);
  slabRect(2.45, -1.46, 3.55, -1.05, 0.06, 0.2, M.concrete);
  walkQuad(V(2.45, F, -1.5), V(2.45, 0.06, -0.8), V(3.55, 0.06, -0.8), V(3.55, F, -1.5));
  slabRect(-1.6, 4, 1.4, 5.46, 3.04, 3.1, M.plaster);           // vestibule ceiling
  slabRect(-1.74, 3.93, 1.54, 4.07, 3.1, U, M.stucco);
  for (const [x0, z0, x1, z1] of [[-7, -5, 0.2, 4], [0.2, -5, 1.4, -1.3], [0.2, 2, 1.4, 4], [1.4, -5, 7, 4], [-7, 4, -1.6, 5.2], [1.4, 4, 7, 5.2]]) {
    slabRect(x0, z0, x1, z1, U - 0.04, U, M.floor); slabRect(x0, z0, x1, z1, U - 0.2, U - 0.04, M.plaster);
    walkRect(x0, z0, x1, z1, U);
  }
  for (const [x0, z0, x1, z1] of [[-7, -5, 7, 4], [-7, 4, -1.6, 5.2], [1.4, 4, 7, 5.2]]) slabRect(x0, z0, x1, z1, WT, WT + 0.06, M.plaster);

  const rise = (U - F) / 16, run = 4.3 / 16;
  for (let i = 0; i < 16; i++) {
    const z = 3 - (i + 0.5) * run, y = F + (i + 1) * rise;
    box(1.02, 0.05, run + 0.04, M.wood, 0.75, y - 0.025, z);
    box(1.0, rise, 0.025, M.cream, 0.75, y - rise / 2 - 0.04, z + run / 2);
    beam(V(0.23, y, z), V(0.23, y + 0.92, z), 0.04, M.cream);
  }
  for (const x of [0.25, 1.24]) beam(V(x, F, 3), V(x, U, -1.3), 0.09, M.wood);
  beam(V(0.23, F + 1.0, 3), V(0.23, U + 0.95, -1.3), 0.075, M.wood);
  box(0.12, 1.15, 0.12, M.wood, 0.23, F + 0.57, 3.05);
  walkQuad(V(0.2, F, 3), V(1.3, F, 3), V(1.3, U, -1.3), V(0.2, U, -1.3));
  for (let k = 0; k < 4; k++) col(0.17, F, 3 - (k + 1) * 1.075, 0.26, F + (k + 1) * 0.75 + 0.9, 3 - k * 1.075);
  col(0.17, 0, -1.34, 1.3, 2.9, -1.28);
  // upper guard rails
  for (let z = -1.3; z <= 2.01; z += 0.15) beam(V(0.2, U, z), V(0.2, U + 0.95, z), 0.035, M.cream);
  for (let x = 0.35; x < 1.3; x += 0.15) beam(V(x, U, 2), V(x, U + 0.95, 2), 0.035, M.cream);
  beam(V(0.2, U + 0.98, -1.3), V(0.2, U + 0.98, 2), 0.08, M.wood); beam(V(0.2, U + 0.98, 2), V(1.26, U + 0.98, 2), 0.08, M.wood);
  col(0.17, U, -1.3, 0.25, U + 1, 2.03); col(0.17, U, 1.97, 1.3, U + 1, 2.03);

  /* ═════════════ UPPER PARTITIONS + INTERIOR DOORS ═════════════ */
  wall({ axis: 'z', fixed: -1.6, a: -4.86, b: 4, y0: U, y1: WT, holes: [dh(-2.3, 1.0, U)] });
  wall({ axis: 'z', fixed: 1.4, a: -4.86, b: 4, y0: U, y1: WT, holes: [dh(-2.3, 1.0, U)] });
  wall({ axis: 'x', fixed: -3.3, a: -1.46, b: 1.26, y0: U, y1: WT, holes: [dh(-0.1, 1.0, U)] });
  makeDoor('z', -1.6, -2.3, U, -1, 1.0, M.cream);
  makeDoor('z', 1.4, -2.3, U, 1, 1.0, M.cream);
  makeDoor('x', -3.3, -0.1, U, 1, 1.0, M.cream);
  makeDoor('z', -1.6, 3.2, F, -1);
  makeDoor('x', -1.6, 3.0, F, 1, 1.1, M.cream);
  makeDoor('x', -5, 5.0, F, -1);

  /* ═════════════ PICKABLE PROPS ═════════════ */
  function prop(name, x, y, z, build) {
    const g = new THREE.Group(); g.name = name; g.position.set(x, y, z);
    g.userData = { pickable: true, name }; build(g); props.push(g); return g;
  }
  const chair = (x, y, z, ry) => prop('chair', x, y, z, g => {
    g.rotation.y = ry;
    rbox(0.46, 0.07, 0.46, M.wood, 0, 0.47, 0, g);
    for (const a of [-0.19, 0.19]) for (const b of [-0.19, 0.19]) box(0.05, 0.45, 0.05, M.wood, a, 0.225, b, g);
    for (const a of [-0.19, 0.19]) box(0.05, 0.55, 0.05, M.wood, a, 0.76, -0.2, g);
    for (const h of [0.74, 0.98]) rbox(0.42, 0.09, 0.035, M.wood, 0, h, -0.2, g);
  });
  const mug = (x, y, z) => prop('mug', x, y, z, g => {
    cyl(0.045, 0.04, 0.1, M.blue, 0, 0.05, 0, g);
    add(new THREE.TorusGeometry(0.03, 0.008, 6, 14), M.blue, 0.05, 0.05, 0, g);
  });
  const book = (x, y, z, mat) => prop('book', x, y, z, g => {
    box(0.22, 0.045, 0.3, mat, 0, 0.023, 0, g); box(0.21, 0.035, 0.29, M.linen, 0.012, 0.023, 0.008, g);
  });
  const lamp = (x, y, z) => prop('table lamp', x, y, z, g => {
    cyl(0.07, 0.1, 0.05, M.iron, 0, 0.025, 0, g); cyl(0.015, 0.015, 0.25, M.iron, 0, 0.17, 0, g);
    cyl(0.1, 0.17, 0.2, M.lamp, 0, 0.38, 0, g);
  });
  const cone = (x, y, z) => prop('cone', x, y, z, g => {
    box(0.36, 0.04, 0.36, M.rubber, 0, 0.02, 0, g);
    cyl(0.03, 0.14, 0.55, M.orange, 0, 0.31, 0, g); cyl(0.073, 0.095, 0.1, M.white, 0, 0.34, 0, g);
  });
  const extinguisher = (x, y, z) => prop('extinguisher', x, y, z, g => {
    cyl(0.085, 0.085, 0.42, M.red, 0, 0.21, 0, g); add(new THREE.SphereGeometry(0.085, 14, 8), M.red, 0, 0.42, 0, g);
    cyl(0.025, 0.025, 0.09, M.iron, 0, 0.52, 0, g); box(0.14, 0.03, 0.035, M.iron, 0.04, 0.57, 0, g);
  });
  const crate = (x, y, z, s = 0.45) => prop('crate', x, y, z, g => {
    box(s, s, s, M.wood, 0, s / 2, 0, g);
    for (const a of [-1, 1]) for (const b of [-1, 1]) box(0.05, s + 0.02, 0.05, M.timber, a * s / 2, s / 2, b * s / 2, g);
  });
  const paintCan = (x, y, z, mat) => prop('paint can', x, y, z, g => {
    cyl(0.11, 0.11, 0.24, M.steel, 0, 0.12, 0, g); cyl(0.112, 0.112, 0.11, mat, 0, 0.12, 0, g);
  });
  const pot = (x, y, z) => prop('flower pot', x, y, z, g => {
    cyl(0.21, 0.14, 0.38, M.terracotta, 0, 0.19, 0, g);
    add(new THREE.TorusGeometry(0.21, 0.025, 8, 24), M.terracotta, 0, 0.38, 0, g, Math.PI / 2);
    for (let i = 0; i < 28; i++)
      add(new THREE.IcosahedronGeometry(rr(0.035, 0.065), 0), i % 4 ? M.green : M.red, rr(-0.14, 0.14), rr(0.4, 0.56), rr(-0.14, 0.14), g);
  });

  /* ═════════════ FURNISHINGS ═════════════ */
  function table(x, y, z, w, d, h = 0.76) {
    rbox(w, 0.06, d, M.wood, x, y + h, z);
    for (const a of [-1, 1]) for (const b of [-1, 1]) box(0.07, h, 0.07, M.wood, x + a * (w / 2 - 0.08), y + h / 2, z + b * (d / 2 - 0.08));
    col(x - w / 2, y, z - d / 2, x + w / 2, y + h, z + d / 2);
  }
  function seat(x, y, z, w, ry, mat) { // sofa / armchair
    const g = new THREE.Group(); g.position.set(x, y, z); g.rotation.y = ry; G.add(g);
    rbox(w, 0.3, 0.9, mat, 0, 0.25, 0, g, 0.1); rbox(w, 0.62, 0.24, mat, 0, 0.66, -0.34, g, 0.11);
    for (const s of [-1, 1]) rbox(0.22, 0.42, 0.9, mat, s * (w / 2 - 0.1), 0.5, 0, g, 0.1);
    const n = w > 1.5 ? 3 : 1, cw = (w - 0.42) / n;
    for (let i = 0; i < n; i++) {
      const cx = -(w - 0.42) / 2 + cw * (i + 0.5);
      rbox(cw - 0.02, 0.17, 0.66, mat, cx, 0.48, 0.09, g, 0.07);
      rbox(cw - 0.05, 0.4, 0.18, mat, cx, 0.76, -0.18, g, 0.08);
    }
    for (const a of [-1, 1]) for (const b of [-0.35, 0.35]) cyl(0.035, 0.025, 0.11, M.timber, a * (w / 2 - 0.1), 0.055, b, g);
    const s = Math.abs(Math.sin(ry)) > 0.7, ex = s ? 0.45 : w / 2, ez = s ? w / 2 : 0.45;
    col(x - ex, y, z - ez, x + ex, y + 0.9, z + ez);
  }
  function bed(x, y, z, headDir, w, mat) { // headDir: -1 head toward -X, +1 toward +X
    rbox(2.15, 0.3, w + 0.08, M.wood, x, y + 0.27, z);
    rbox(2.05, 0.24, w, M.linen, x, y + 0.52, z, G, 0.09);
    rbox(1.4, 0.09, w + 0.05, mat, x - headDir * 0.34, y + 0.66, z, G, 0.04);
    rbox(0.12, 1.15, w + 0.14, M.wood, x + headDir * 1.11, y + 0.62, z);
    for (const s of [-0.24, 0.24]) rbox(0.42, 0.16, w * 0.4, M.white, x + headDir * 0.75, y + 0.71, z + s * w, G, 0.07);
    col(x - 1.15, y, z - w / 2, x + 1.17, y + 0.75, z + w / 2);
  }
  function cabinet(x, y, z, w, h, d, mat) { // front faces +Z
    rbox(w, h, d, mat, x, y + h / 2, z);
    const n = Math.max(1, Math.round(w / 0.55));
    for (let i = 0; i < n; i++) {
      const cx = x - w / 2 + w / n * (i + 0.5);
      rbox(w / n - 0.05, h - 0.14, 0.025, mat, cx, y + h / 2, z + d / 2 + 0.008);
      box(0.02, 0.14, 0.025, M.steel, cx + w / n * 0.3, y + h * 0.6, z + d / 2 + 0.035);
    }
    col(x - w / 2, y, z - d / 2, x + w / 2, y + h, z + d / 2);
  }
  // living + dining
  box(3.0, 0.014, 2.5, M.rug, -5.0, F + 0.008, 1.5); box(2.6, 0.016, 2.1, M.linen, -5.0, F + 0.01, 1.5); box(2.35, 0.018, 1.85, M.navy, -5.0, F + 0.012, 1.5);
  seat(-3.45, F, 1.5, 2.2, -Math.PI / 2, M.sofa);
  seat(-5.0, F, 3.55, 1.0, Math.PI, M.rug);
  table(-4.9, F, 1.5, 0.65, 1.2, 0.42); book(-4.9, F + 0.45, 1.2, M.red); mug(-4.85, F + 0.45, 1.8);
  cabinet(-6.6, F, -0.6, 0.45, 0.6, 0.45, M.wood); lamp(-6.6, F + 0.6, -0.6);
  box(2.0, 2.2, 0.04, M.wood, -4.2, F + 1.1, -4.83);
  for (let s = 0; s < 5; s++) {
    box(2.0, 0.04, 0.3, M.wood, -4.2, F + 0.08 + s * 0.48, -4.68);
    if (s < 4) for (let x = -5.15; x < -3.3; x += 0.07) {
      const h = rr(0.24, 0.38); box(0.055, h, 0.22, pick([M.red, M.navy, M.green, M.linen, M.terracotta]), x, F + 0.1 + s * 0.48 + h / 2, -4.68);
    }
  }
  for (const s of [-1, 1]) box(0.05, 2.0, 0.3, M.wood, -4.2 + s, F + 1.0, -4.68);
  col(-5.25, F, -4.86, -3.15, F + 2.2, -4.5);
  table(-4.6, F, -2.6, 1.8, 1.0);
  for (const x of [-5.1, -4.1]) { chair(x, F, -3.35, 0); chair(x, F, -1.85, Math.PI); mug(x, F + 0.8, -2.6); }
  extinguisher(-1.95, F, -4.6);
  // foyer
  cabinet(-1.25, F, 1.0, 0.35, 0.75, 0.35, M.wood); lamp(-1.25, F + 0.75, 1.0);
  box(0.75, 0.014, 2.2, M.rug, -0.65, F + 0.008, 4.2);
  // kitchen
  for (const [x, w] of [[2.4, 3.2], [5.95, 0.6]]) {
    cabinet(x, F, -4.56, w, 0.86, 0.6, M.cream);
    rbox(w + 0.06, 0.05, 0.66, M.stoneTrim, x, F + 0.89, -4.54);
  }
  rbox(0.7, 0.02, 0.42, M.steel, 2.4, F + 0.925, -4.54);
  beam(V(2.4, F + 0.92, -4.75), V(2.4, F + 1.2, -4.75), 0.035, M.steel, G, true);
  beam(V(2.4, F + 1.2, -4.75), V(2.4, F + 1.18, -4.55), 0.035, M.steel, G, true);
  box(0.65, 0.015, 0.5, M.rubber, 3.55, F + 0.923, -4.54);
  for (const x of [-0.16, 0.16]) for (const z of [-0.11, 0.11]) add(new THREE.TorusGeometry(0.08, 0.008, 6, 20), M.iron, 3.55 + x, F + 0.94, -4.54 + z, G, Math.PI / 2);
  rbox(0.75, 0.3, 0.5, M.steel, 3.55, F + 2.0, -4.6); box(0.35, 0.55, 0.3, M.steel, 3.55, F + 2.43, -4.7);
  rbox(0.75, 1.9, 0.7, M.steel, 6.45, F + 0.95, -4.45);
  for (const y of [0.8, 1.45]) box(0.035, 0.45, 0.05, M.iron, 6.2, F + y, -4.07);
  col(6.05, F, -4.86, 6.86, F + 1.9, -4.08);
  cabinet(3.4, F, -3.05, 1.4, 0.86, 0.6, M.navy); rbox(1.6, 0.06, 0.8, M.wood, 3.4, F + 0.89, -3.05);
  for (const x of [4.5, 4.95]) prop('stool', x, F, -2.8, g => {
    cyl(0.17, 0.17, 0.06, M.wood, 0, 0.65, 0, g);
    for (let k = 0; k < 4; k++) beam(V(Math.cos(k * 1.57) * 0.18, 0, Math.sin(k * 1.57) * 0.18), V(Math.cos(k * 1.57) * 0.1, 0.63, Math.sin(k * 1.57) * 0.1), 0.035, M.iron, g);
  });
  prop('kettle', 1.3, F + 0.92, -4.5, g => {
    add(new THREE.SphereGeometry(0.11, 16, 12), M.red, 0, 0.11, 0, g);
    add(new THREE.TorusGeometry(0.09, 0.012, 6, 20, Math.PI), M.iron, 0, 0.17, 0, g);
    beam(V(0.08, 0.11, 0), V(0.18, 0.19, 0), 0.035, M.red, g, true);
  });
  mug(3.0, F + 0.92, -3.0); mug(3.8, F + 0.92, -3.1);
  // garage
  rbox(0.65, 0.08, 2.4, M.wood, 6.45, 0.96, 0.2);
  for (const x of [6.18, 6.72]) for (const z of [-0.9, 1.3]) box(0.08, 0.92, 0.08, M.iron, x, 0.52, z);
  col(6.1, 0, -1.0, 6.86, 1.0, 1.4);
  box(0.03, 1.0, 2.2, M.timber, 6.83, 1.9, 0.2);
  for (let i = 0; i < 7; i++) {
    const z = -0.7 + i * 0.3;
    beam(V(6.78, 1.6, z), V(6.78, 2.15, z), 0.03, M.wood);
    box(0.04, 0.09, i % 2 ? 0.18 : 0.12, M.steel, 6.77, 2.18, z);
  }
  for (const y of [0.45, 1.15, 1.85]) box(2.0, 0.05, 0.5, M.wood, 5.4, y, -1.2);
  for (const x of [4.4, 6.0]) for (const z of [-1.4, -1.0]) box(0.05, 2.0, 0.05, M.iron, x, 1.06, z);
  col(4.35, 0, -1.46, 6.05, 2.1, -0.95);
  crate(4.8, 0.48, -1.2, 0.4); crate(5.4, 0.48, -1.2, 0.4); paintCan(4.7, 1.18, -1.2, M.red); paintCan(5.0, 1.18, -1.2, M.blue); paintCan(5.3, 1.18, -1.2, M.green);
  for (const z of [-0.4, 0.5]) prop('toolbox', 6.45, 1.0, z, g => {
    rbox(0.28, 0.2, 0.5, M.red, 0, 0.1, 0, g); add(new THREE.TorusGeometry(0.1, 0.014, 6, 18, Math.PI), M.iron, 0, 0.2, 0, g, 0, Math.PI / 2);
  });
  extinguisher(1.75, 0.06, -1.25); cone(2.0, 0.06, 0.2); cone(2.0, 0.06, 0.7);
  { // bicycle against the left wall
    const a = V(1.8, 0.4, 2.0), b = V(1.8, 0.4, 3.1), c = V(1.8, 0.42, 2.52), s = V(1.8, 0.9, 2.35), h = V(1.8, 0.93, 2.92);
    for (const w of [a, b]) {
      add(new THREE.TorusGeometry(0.32, 0.028, 8, 36), M.rubber, w.x, w.y, w.z, G, 0, Math.PI / 2);
      for (let k = 0; k < 8; k++) beam(w, V(w.x, w.y + Math.sin(k * 0.785) * 0.3, w.z + Math.cos(k * 0.785) * 0.3), 0.008, M.steel);
    }
    for (const [p, q] of [[a, c], [a, s], [c, s], [c, h], [s, h], [h, b]]) beam(p, q, 0.032, M.blue, G, true);
    rbox(0.09, 0.05, 0.24, M.rubber, 1.8, 0.97, 2.32); box(0.45, 0.03, 0.03, M.iron, 1.8, 1.02, 2.9);
    col(1.54, 0, 1.65, 2.05, 1.05, 3.45);
  }
  // master bedroom
  bed(-5.7, U, 0.0, -1, 1.8, M.navy);
  for (const z of [-1.25, 1.25]) { cabinet(-6.6, U, z, 0.45, 0.55, 0.45, M.wood); lamp(-6.6, U + 0.55, z); }
  box(2.8, 0.014, 2.6, M.linen, -5.0, U + 0.008, 0);
  cabinet(-2.9, U, -4.55, 2.2, 2.2, 0.6, M.wood);
  table(-4.3, U, 4.55, 1.3, 0.55); chair(-4.3, U, 3.9, 0); book(-4.6, U + 0.79, 4.55, M.green); lamp(-3.85, U + 0.79, 4.6);
  // second bedroom
  bed(5.7, U, -0.3, 1, 1.4, M.rug);
  cabinet(3.0, U, -4.6, 1.6, 0.9, 0.5, M.cream); lamp(3.0, U + 0.9, -4.6); book(3.5, U + 0.9, -4.55, M.blue);
  table(4.2, U, 4.55, 1.4, 0.55); chair(4.2, U, 3.9, 0);
  box(0.65, 0.4, 0.04, M.rubber, 4.2, U + 1.09, 4.62); box(0.6, 0.35, 0.008, M.screen, 4.2, U + 1.09, 4.595); box(0.07, 0.1, 0.05, M.iron, 4.2, U + 0.84, 4.64);
  crate(6.4, U, 2.6); crate(6.35, U + 0.45, 2.6, 0.35);
  // bathroom
  rbox(1.6, 0.14, 0.75, M.white, -0.6, U + 0.07, -4.45);
  for (const s of [-1, 1]) { rbox(1.6, 0.48, 0.09, M.white, -0.6, U + 0.31, -4.45 + s * 0.34); rbox(0.09, 0.48, 0.66, M.white, -0.6 + s * 0.76, U + 0.31, -4.45); }
  col(-1.4, U, -4.86, 0.2, U + 0.55, -4.07);
  cyl(0.19, 0.14, 0.4, M.white, 0.75, U + 0.2, -4.45); add(new THREE.TorusGeometry(0.18, 0.04, 8, 24), M.white, 0.75, U + 0.42, -4.45, G, Math.PI / 2);
  rbox(0.45, 0.55, 0.2, M.white, 0.75, U + 0.65, -4.73); col(0.5, U, -4.86, 1.0, U + 0.9, -4.2);
  cabinet(-1.18, U, -3.72, 0.5, 0.82, 0.4, M.wood); add(new THREE.SphereGeometry(0.17, 20, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), M.white, -1.18, U + 0.98, -3.72);
  // wall art
  for (const [x, y, z, ry] of [[-1.76, F + 1.7, 0.8, -Math.PI / 2], [1.25, U + 1.6, 3.0, -Math.PI / 2], [-1.76, U + 1.6, 1.0, -Math.PI / 2], [1.56, U + 1.6, 1.0, Math.PI / 2]]) {
    box(0.05, 0.62, 0.82, M.timber, x, y, z); const f = Math.sign(Math.sin(ry)) * 0.03;
    box(0.01, 0.5, 0.7, M.linen, x + f, y, z); box(0.012, 0.18, 0.7, M.green, x + f, y - 0.15, z); box(0.012, 0.14, 0.45, M.blue, x + f, y + 0.05, z);
  }

  /* ═════════════ LIGHTING ═════════════ */
  function light(list, color, intensity, dist, x, y, z) {
    const l = new THREE.PointLight(color, intensity, dist, 2);
    l.position.set(x, y, z); l.userData.base = intensity; root.add(l); list.push(l); return l;
  }
  for (const [x, y, z] of [[-4.3, U - 0.2, 0], [-0.7, U - 0.2, 3.4], [3.6, U - 0.2, -3.2], [4.2, U - 0.2, 2], [-4.3, WT, 0.6], [4.2, WT, 0.6], [-0.7, WT, 0], [-0.1, WT, -4.1]]) {
    cyl(0.22, 0.24, 0.035, M.iron, x, y - 0.018, z, G, 0, 0, 0, 24);
    add(new THREE.SphereGeometry(0.18, 20, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), M.lamp, x, y - 0.03, z);
    light(lights.interior, '#ffdcab', 12, 8, x, y - 0.4, z);
  }
  const fire = light(lights.interior, '#ff7426', 8, 6, -6.2, F + 0.6, 1.5);
  function lantern(x, y, z) {
    box(0.1, 0.34, 0.04, M.iron, x, y, z - 0.11);
    box(0.12, 0.2, 0.12, M.lamp, x, y, z);
    for (const a of [-0.065, 0.065]) for (const b of [-0.065, 0.065]) box(0.016, 0.23, 0.016, M.iron, x + a, y, z + b);
    add(new THREE.ConeGeometry(0.13, 0.12, 4), M.iron, x, y + 0.17, z, G, 0, Math.PI / 4);
    box(0.15, 0.025, 0.15, M.iron, x, y - 0.115, z);
    light(lights.exterior, '#ffbd66', 5, 6, x, y, z + 0.2);
  }
  lantern(EX - 1.12, 2.1, 5.87); lantern(EX + 1.12, 2.1, 5.87);
  lantern(1.68, 2.15, 5.49); lantern(6.78, 2.15, 5.49);
  lantern(3.9, 2.4, -5.3);

  /* ═════════════ SITE ═════════════ */
  function foliage(x, y, z, rx, ry, rz, count, size, hue) {
    for (let i = 0; i < count; i++) {
      const u = rr(-1, 1), a = rr(0, 6.283), k = Math.sqrt(1 - u * u), d = Math.pow(rnd(), 0.35);
      leaves.push({ p: V(x + Math.cos(a) * k * rx * d, y + u * ry * d, z + Math.sin(a) * k * rz * d), s: size * rr(0.7, 1.3), hue: hue + rr(-0.025, 0.025) });
    }
  }
  function tree(x, z, h, r, count, size) {
    cyl(r * 0.07, r * 0.14, h, M.timber, x, h / 2, z);
    for (let i = 0; i < 6; i++) {
      const a = i * 1.05, end = V(x + Math.cos(a) * r * 0.65, h + rr(-0.2, r * 0.7), z + Math.sin(a) * r * 0.65);
      beam(V(x, h * 0.72, z), end, r * 0.07, M.timber, G, true);
      foliage(end.x, end.y, end.z, r * 0.62, r * 0.55, r * 0.62, count, size, 0.26);
    }
    foliage(x, h + r * 0.6, z, r * 0.8, r * 0.7, r * 0.8, count, size, 0.27);
  }
  // planting beds + foundation shrubs
  for (const [x0, x1, z0, z1] of [[-7.6, -1.9, 5.36, 6.5], [-7.9, -7.15, -3, 0.5]]) slabRect(x0, z0, x1, z1, 0, 0.07, M.soil);
  for (let x = -6.9; x < -2; x += 0.82) foliage(x, 0.36, 5.9, 0.42, 0.33, 0.4, 420, 0.075, x % 2 ? 0.25 : 0.3);
  for (const x of [-1.95, 1.45]) foliage(x, 0.5, 6.15, 0.27, 0.55, 0.27, 450, 0.065, 0.33);
  foliage(7.45, 0.4, 5.6, 0.35, 0.4, 0.35, 350, 0.07, 0.27);
  for (let i = 0; i < 55; i++) add(new THREE.IcosahedronGeometry(0.045, 0), pick([M.white, M.red, M.orange]), rr(-7.2, -2.2), rr(0.13, 0.22), rr(6.25, 6.45));
  pot(EX - 1.05, 0, 6.3); pot(EX + 1.05, 0, 6.3);
  // front step, stoop, patio
  slabRect(EX - 0.85, 5.74, EX + 0.85, 6.15, 0, 0.18, M.stoneTrim);
  walkQuad(V(EX - 0.85, F, 5.6), V(EX - 0.85, 0.02, 6.4), V(EX + 0.85, 0.02, 6.4), V(EX + 0.85, F, 5.6));
  slabRect(4.2, -5.55, 5.8, -5.14, 0, 0.18, M.stoneTrim);
  walkQuad(V(4.2, F, -5), V(4.2, 0.02, -5.95), V(5.8, 0.02, -5.95), V(5.8, F, -5));
  slabRect(0, -7.8, 7, -5.55, 0, 0.04, M.concrete);
  table(1.6, 0.04, -6.7, 0.9, 0.9); chair(0.7, 0.04, -6.7, Math.PI / 2); chair(2.5, 0.04, -6.7, -Math.PI / 2);
  // AC unit + meter
  rbox(0.9, 0.8, 0.9, M.cream, -5.8, 0.45, -5.8);
  for (let y = 0.2; y < 0.75; y += 0.07) box(0.82, 0.025, 0.92, M.iron, -5.8, y, -5.8);
  add(new THREE.TorusGeometry(0.3, 0.025, 8, 28), M.iron, -5.8, 0.87, -5.8, G, Math.PI / 2);
  col(-6.3, 0, -6.3, -5.3, 0.9, -5.3);
  rbox(0.35, 0.5, 0.16, M.steel, -1.2, 1.4, -5.22); beam(V(-1.2, 1.1, -5.22), V(-1.2, 0, -5.22), 0.05, M.steel, G, true);
  // wheeled bins
  for (const [z, mat] of [[-2.2, M.green], [-1.3, M.blue]]) prop('trash bin', 7.6, 0, z, g => {
    rbox(0.62, 0.95, 0.68, mat, 0, 0.56, 0, g, 0.08); rbox(0.68, 0.09, 0.74, mat, 0, 1.07, 0, g);
    for (const s of [-0.24, 0.24]) cyl(0.11, 0.11, 0.08, M.rubber, s, 0.11, -0.3, g, 0, 0, Math.PI / 2);
  });

  if (site) {
    slabRect(-13, -12, 13, 10.3, -0.1, 0, M.lawn);
    slabRect(1.7, 5.34, 6.7, 10.3, -0.02, 0.022, M.concrete);
    slabRect(EX - 0.65, 6.15, EX + 0.65, 10.3, -0.02, 0.025, M.concrete);
    for (let z = 7; z < 10; z += 1.5) { box(5, 0.004, 0.025, M.iron, 4.2, 0.023, z); box(1.3, 0.004, 0.02, M.iron, EX, 0.026, z); }
    slabRect(-13, 10.3, 13, 11.6, -0.05, 0.03, M.concrete);
    for (let x = -13; x < 13; x += 1.5) box(0.025, 0.004, 1.3, M.iron, x, 0.031, 10.95);
    slabRect(-13, 11.6, 13, 12.3, -0.08, 0.012, M.lawn);
    slabRect(-13, 12.3, 13, 12.55, -0.05, 0.1, M.concrete);
    slabRect(-13, 12.55, 13, 18, -0.1, 0.004, M.asphalt);
    walkRect(-13, -12, 13, 18, 0.025);
    // mailbox
    box(0.11, 1.1, 0.11, M.timber, 7.5, 0.55, 11.9); box(0.3, 0.05, 0.6, M.timber, 7.5, 1.11, 11.9);
    box(0.25, 0.15, 0.55, M.iron, 7.5, 1.21, 11.9);
    cyl(0.125, 0.125, 0.55, M.iron, 7.5, 1.285, 11.9, G, Math.PI / 2, 0, 0, 24);
    box(0.02, 0.2, 0.04, M.red, 7.66, 1.36, 11.8); box(0.02, 0.07, 0.13, M.red, 7.66, 1.43, 11.85);
    col(7.35, 0, 11.6, 7.65, 1.4, 12.2);
    // board fence: sides and rear
    const fence = (axis, v, u0, u1) => {
      for (let u = u0 + 0.09; u < u1; u += 0.19) {
        const h = rr(1.68, 1.76); abox(axis, 0.17, h, 0.035, M.wood, u, h / 2, v + rr(-0.004, 0.004));
      }
      for (const y of [0.35, 1.4]) abox(axis, u1 - u0, 0.09, 0.09, M.timber, (u0 + u1) / 2, y, v - 0.05);
      for (let u = u0; u <= u1; u += (u1 - u0) / 6) abox(axis, 0.14, 1.85, 0.14, M.timber, u, 0.925, v - 0.05);
      const p = P(axis, u0, 0, v - 0.12), q = P(axis, u1, 1.8, v + 0.08); col(p.x, p.y, p.z, q.x, q.y, q.z);
    };
    fence('z', -11, -11, 4); fence('z', 11, -11, 4); fence('x', -11, -11, 11);
    tree(-9.8, 6.5, 2.0, 1.2, 420, 0.13);
    tree(10.2, 5.8, 1.7, 0.9, 300, 0.11);
  }
  if (backdrop) for (const [x, z] of [[-13, -9], [-9, -15], [-3, -17], [4, -16], [10, -14], [14, -8], [-15, -1], [15, 0]])
    tree(x, z, rr(3.8, 5.5), rr(2.3, 3.2), 260, 0.33);

  /* ═════════════ MERGE STATIC GEOMETRY ═════════════ */
  function worldUV(g, t) {
    const p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv;
    for (let i = 0; i < p.count; i++) {
      const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
      if (ay >= ax && ay >= az) uv.setXY(i, p.getX(i) / t, -p.getZ(i) / t);
      else if (ax >= az) uv.setXY(i, p.getZ(i) / t, p.getY(i) / t);
      else uv.setXY(i, p.getX(i) / t, p.getY(i) / t);
    }
  }
  function bake(group) {
    group.updateMatrixWorld(true);
    const inv = group.matrixWorld.clone().invert(), buckets = new Map();
    const meshes = group.children.slice(), flat = [];
    meshes.forEach(c => c.traverse(m => { if (m.isMesh) flat.push(m); }));
    for (const m of flat) {
      const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
      g.applyMatrix4(inv.clone().multiply(m.matrixWorld));
      if (m.material.userData.world) worldUV(g, m.material.userData.tile);
      if (!buckets.has(m.material)) buckets.set(m.material, []);
      buckets.get(m.material).push(g);
    }
    group.clear();
    for (const [mat, list] of buckets) add(mergeGeometries(list, false), mat, 0, 0, 0, group);
  }
  bake(G);
  for (const d of doors) {
    const subs = d.pivot.children.filter(c => c.isGroup);
    subs.length ? subs.forEach(bake) : bake(d.pivot);
  }
  props.forEach(bake);

  // instanced leaves and grass
  const dummy = new THREE.Object3D(), color = new THREE.Color();
  const leafGeo = new THREE.BufferGeometry().setFromPoints([V(0, -1, 0), V(0.55, 0, 0.12), V(0, 1, 0), V(0, -1, 0), V(0, 1, 0), V(-0.55, 0, 0.12)]);
  leafGeo.computeVertexNormals();
  const leafMat = new THREE.MeshStandardMaterial({ roughness: 0.8, side: THREE.DoubleSide });
  const foliageMesh = new THREE.InstancedMesh(leafGeo, leafMat, leaves.length);
  leaves.forEach((l, i) => {
    dummy.position.copy(l.p); dummy.scale.setScalar(l.s); dummy.rotation.set(rr(-1.2, 1.2), rr(0, 6.28), rr(-1.2, 1.2)); dummy.updateMatrix();
    foliageMesh.setMatrixAt(i, dummy.matrix); foliageMesh.setColorAt(i, color.setHSL(l.hue, rr(0.4, 0.55), rr(0.17, 0.32)));
  });
  foliageMesh.castShadow = true; foliageMesh.receiveShadow = true; root.add(foliageMesh);
  if (site) {
    const blade = new THREE.BufferGeometry().setFromPoints([V(-0.012, 0, 0), V(0.012, 0, 0), V(0.004, 0.09, 0.015)]);
    blade.computeVertexNormals();
    const grass = new THREE.InstancedMesh(blade, leafMat, 14000);
    let n = 0;
    while (n < 14000) {
      const x = rr(-11, 11), z = rr(-10.8, 10.2);
      const paved = (x > -8 && x < 7.3 && z > -8 && z < 6.5) || (x > 1.65 && x < 6.75 && z > 5) || (Math.abs(x - EX) < 0.7 && z > 5);
      if (paved) continue;
      dummy.position.set(x, 0, z); dummy.rotation.set(rr(-0.3, 0.3), rr(0, 6.28), rr(-0.3, 0.3)); dummy.scale.setScalar(rr(0.6, 1.3)); dummy.updateMatrix();
      grass.setMatrixAt(n, dummy.matrix); grass.setColorAt(n++, color.setHSL(rr(0.21, 0.27), 0.5, rr(0.22, 0.36)));
    }
    grass.receiveShadow = true; root.add(grass);
  }

  /* ═════════════ PLACEMENT ═════════════ */
  root.position.copy(position); root.rotation.y = rotationY;
  scene.add(root); root.updateMatrixWorld(true);
  colliders.forEach(b => { if (!b.isEmpty()) b.applyMatrix4(root.matrixWorld); });
  const rq = root.getWorldQuaternion(new THREE.Quaternion());
  for (const p of props) {
    p.position.applyMatrix4(root.matrixWorld); p.quaternion.premultiply(rq);
    scene.add(p); pickables.push(p);
  }

  /* ═════════════ RUNTIME API ═════════════ */
  const ray = new THREE.Raycaster(); ray.far = 3.2;
  const centre = new THREE.Vector2();
  let time = 0;
  function getTargetDoor(camera) {
    ray.setFromCamera(centre, camera);
    for (const hit of ray.intersectObject(root, true)) {
      if (!hit.object.visible) continue;
      for (let o = hit.object; o && o !== root; o = o.parent) if (o.userData.interactive === 'door') return o;
      return null;
    }
    return null;
  }
  function interact(camera) {
    const d = getTargetDoor(camera); d?.userData.toggle(); return !!d;
  }
  function setTimeOfDay(hour) {
    const night = 1 - THREE.MathUtils.clamp(Math.sin((hour - 6) / 12 * Math.PI) * 2.5, 0, 1);
    lights.interior.forEach(l => l.intensity = l.userData.base * (0.3 + 0.7 * night));
    lights.exterior.forEach(l => l.intensity = l.userData.base * night);
    M.lamp.emissiveIntensity = 0.25 + 2 * night;
    M.screen.emissiveIntensity = 0.15 + 0.7 * night;
  }
  function update(dt) {
    time += dt;
    for (const d of doors) {
      const target = d.open ? 1 : 0;
      if (d.t === target && !d.dirty) continue;
      d.t = THREE.MathUtils.clamp(d.t + Math.sign(target - d.t) * dt * 1.4, 0, 1);
      d.apply(THREE.MathUtils.smootherstep(d.t, 0, 1));
      d.box.makeEmpty(); // no collision while moving, so nobody gets trapped
      if (d.t === target) { d.pivot.updateMatrixWorld(true); d.box.setFromObject(d.pivot); d.dirty = false; }
    }
    M.fire.emissiveIntensity = 2.3 + Math.sin(time * 13) * Math.sin(time * 7) * 0.8;
    if (fire.intensity > 0) fire.distance = 6 + Math.sin(time * 9) * 0.4;
  }
  setTimeOfDay(13); update(0);

  return {
    group: root, colliders, walkables, doors: doors.map(d => d.pivot), pickables, lights,
    update, interact, getTargetDoor, setTimeOfDay,
    spawn: root.localToWorld(V(-1.5, 0, 16.5)),
    lookTarget: root.localToWorld(V(0, 3.8, 0))
  };
}