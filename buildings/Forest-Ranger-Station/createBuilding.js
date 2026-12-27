import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/* ───────────────────────── deterministic random ───────────────────────── */
let seed = 1337;
const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
const rr = (a, b) => a + rnd() * (b - a);

/* ───────────────────────── procedural PBR textures ───────────────────────── */
function canvas(w, h = w) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return [c, c.getContext('2d', { willReadFrequently: true })];
}
function texture(c, srgb = false) {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
// Sobel filter: height canvas -> tangent-space normal map (tileable)
function normalFromHeight(hc, strength) {
  const s = hc.width;
  const src = hc.getContext('2d').getImageData(0, 0, s, s).data;
  const [c, g] = canvas(s);
  const out = g.createImageData(s, s);
  const H = (x, y) => src[(((y + s) % s) * s + ((x + s) % s)) * 4] / 255;
  for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
    const dx = (H(x - 1, y) - H(x + 1, y)) * strength;
    const dy = (H(x, y + 1) - H(x, y - 1)) * strength;
    const l = Math.hypot(dx, dy, 1), i = (y * s + x) * 4;
    out.data[i] = (dx / l * 0.5 + 0.5) * 255;
    out.data[i + 1] = (dy / l * 0.5 + 0.5) * 255;
    out.data[i + 2] = (1 / l * 0.5 + 0.5) * 255;
    out.data[i + 3] = 255;
  }
  g.putImageData(out, 0, 0);
  return texture(c);
}
const gray = v => `rgb(${v},${v},${v})`;
function speckle(g, s, n, alpha, size = 3) {
  for (let i = 0; i < n; i++) {
    g.fillStyle = rnd() > 0.5 ? `rgba(255,240,210,${alpha})` : `rgba(20,10,0,${alpha})`;
    g.fillRect(rnd() * s, rnd() * s, rr(1, size), rr(1, size));
  }
}
function pbr({ base, tile = 1, rough = 200, metal = 0, strength = 3, draw, size = 512 }) {
  const [cc, c] = canvas(size), [hc, h] = canvas(size), [rc, r] = canvas(size), [mc, m] = canvas(size);
  c.fillStyle = base; c.fillRect(0, 0, size, size);
  h.fillStyle = gray(128); h.fillRect(0, 0, size, size);
  r.fillStyle = gray(rough); r.fillRect(0, 0, size, size);
  m.fillStyle = gray(metal); m.fillRect(0, 0, size, size);
  draw?.(c, h, r, size, m);
  speckle(c, size, 5000, 0.08);
  speckle(h, size, 2500, 0.12);
  const mat = new THREE.MeshStandardMaterial({
    map: texture(cc, true), normalMap: normalFromHeight(hc, strength),
    roughnessMap: texture(rc), roughness: 1,
    metalnessMap: texture(mc), metalness: 1
  });
  mat.userData.tile = tile; // metres covered by one texture repeat
  return mat;
}
// wood grain running along canvas Y (vertical) or X
function grain(c, h, s, n, horizontal = false) {
  for (let i = 0; i < n; i++) {
    const a = rnd() * s, start = rnd() * s, len = rr(s * 0.1, s * 0.6), w = rr(0.6, 2.5), dark = rnd() > 0.35;
    c.fillStyle = dark ? `rgba(55,25,8,${rr(0.15, 0.5)})` : `rgba(255,205,140,${rr(0.08, 0.3)})`;
    h.fillStyle = gray(dark ? 90 : 160);
    for (const ctx of [c, h]) horizontal ? ctx.fillRect(start, a, len, w) : ctx.fillRect(a, start, w, len);
  }
}
function planks(c, h, s, count, horizontal) {
  const w = s / count;
  for (let i = 0; i < count; i++) {
    c.fillStyle = `rgba(${rnd() > 0.5 ? '255,200,130' : '40,20,5'},${rr(0.04, 0.2)})`;
    horizontal ? c.fillRect(0, i * w, s, w) : c.fillRect(i * w, 0, w, s);
    for (const ctx of [c, h]) {
      ctx.fillStyle = ctx === c ? '#2b180b' : gray(20);
      horizontal ? ctx.fillRect(0, i * w, s, 3) : ctx.fillRect(i * w, 0, 3, s);
    }
  }
}
function stones(c, h, s) {
  const cols = ['#8d8478', '#a39581', '#6f6a63', '#b0a591', '#857263', '#978d80'];
  const n = 6, cell = s / n;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const cx = (x + 0.5 + (y % 2) * 0.5) * cell + rr(-8, 8), cy = (y + 0.5) * cell + rr(-6, 6);
    const rx = cell * rr(0.42, 0.52), ry = cell * rr(0.34, 0.45), col = cols[(rnd() * cols.length) | 0];
    for (const ox of [-s, 0, s]) {
      c.fillStyle = col; c.beginPath(); c.ellipse(cx + ox, cy, rx, ry, 0, 0, 7); c.fill();
      const gr = h.createRadialGradient(cx + ox, cy, 2, cx + ox, cy, rx);
      gr.addColorStop(0, gray(235)); gr.addColorStop(1, gray(120));
      h.fillStyle = gr; h.beginPath(); h.ellipse(cx + ox, cy, rx, ry, 0, 0, 7); h.fill();
    }
  }
  speckle(c, s, 9000, 0.18, 4);
}

function createMaterials(overrides = {}) {
  const std = (color, roughness = 0.7, metalness = 0, extra = {}) =>
    new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });
  const M = {
    log: pbr({ base: '#9a5c2e', tile: 1.4, rough: 185, strength: 3, draw: (c, h, r, s) => {
      grain(c, h, s, 1100);
      for (let i = 0; i < 14; i++) { // knots
        const x = rnd() * s, y = rnd() * s;
        c.fillStyle = '#4a2410'; c.beginPath(); c.ellipse(x, y, rr(4, 8), rr(8, 18), 0, 0, 7); c.fill();
      }
    } }),
    endgrain: pbr({ base: '#c08a52', tile: 1, rough: 210, size: 256, draw: (c, h, r, s) => {
      for (let k = 6; k < s / 2; k += rr(7, 13)) for (const ctx of [c, h]) {
        ctx.strokeStyle = ctx === c ? 'rgba(90,45,15,0.7)' : gray(70);
        ctx.lineWidth = 2.5; ctx.beginPath(); ctx.arc(s / 2, s / 2, k, 0, 7); ctx.stroke();
      }
    } }),
    chink: pbr({ base: '#b9a589', tile: 1, rough: 240, size: 256, draw: (c, h, r, s) => speckle(h, s, 5000, 0.4) }),
    roof: pbr({ base: '#356b52', tile: 2, rough: 105, metal: 140, strength: 1.5, draw: (c, h, r, s, m) => {
      for (let i = 0; i < 90; i++) { // rain streaks and oxidation
        const x = rnd() * s, y = rnd() * s, len = rr(20, 180);
        c.fillStyle = `rgba(${rnd() > 0.5 ? '150,190,165' : '15,40,30'},0.12)`; c.fillRect(x, y, rr(2, 8), len);
        r.fillStyle = gray(rr(110, 190)); r.fillRect(x, y, 6, len);
        m.fillStyle = gray(rr(80, 150)); m.fillRect(x, y, 4, len);
      }
    } }),
    stone: pbr({ base: '#5d554b', tile: 1.5, rough: 235, strength: 5, draw: (c, h, r, s) => stones(c, h, s) }),
    rock: pbr({ base: '#938776', tile: 0.7, rough: 230, strength: 4, size: 256, draw: (c, h, r, s) => { speckle(c, s, 2500, 0.3, 8); speckle(h, s, 1500, 0.4, 10); } }),
    floor: pbr({ base: '#8b5a32', tile: 2, rough: 130, draw: (c, h, r, s) => { grain(c, h, s, 700); planks(c, h, s, 10, false); } }),
    board: pbr({ base: '#a8743f', tile: 1.6, rough: 180, draw: (c, h, r, s) => { grain(c, h, s, 600); planks(c, h, s, 8, false); } }),
    timber: pbr({ base: '#76492a', tile: 1.2, rough: 210, draw: (c, h, r, s) => grain(c, h, s, 1200) }),
    gravel: pbr({ base: '#9a8568', tile: 4, rough: 245, strength: 4, size: 512, draw: (c, h, r, s) => {
      for (let i = 0; i < 4500; i++) {
        const x = rnd() * s, y = rnd() * s, q = rr(1, 4), v = rr(80, 190);
        c.fillStyle = `rgb(${v + 12},${v},${v - 20})`; c.beginPath(); c.arc(x, y, q, 0, 7); c.fill();
        h.fillStyle = gray(rr(150, 230)); h.beginPath(); h.arc(x, y, q, 0, 7); h.fill();
      }
    } }),
    trim: std('#28473a', 0.6),
    frame: std('#4a2d1a', 0.65),
    iron: std('#2a2c2d', 0.45, 0.8),
    steel: std('#9aa0a3', 0.35, 0.85),
    white: std('#e8e4da', 0.6),
    red: std('#b32018', 0.4, 0.2),
    yellow: std('#e5b21c', 0.55),
    orange: std('#ee5a0c', 0.55),
    olive: std('#555c36', 0.7),
    fabric: std('#7b2f25', 0.95),
    linen: std('#d8d0ba', 0.95),
    paint: new THREE.MeshPhysicalMaterial({ color: '#1f5238', roughness: 0.35, metalness: 0.45, clearcoat: 1, clearcoatRoughness: 0.15 }),
    rubber: std('#141414', 0.92),
    autoGlass: std('#17242b', 0.06, 0.85),
    glass: new THREE.MeshPhysicalMaterial({ color: '#bcd8df', roughness: 0.04, metalness: 0.1, transparent: true, opacity: 0.2, depthWrite: false, side: THREE.DoubleSide }),
    lamp: std('#fff2cf', 0.4, 0, { emissive: '#ffc773', emissiveIntensity: 1 }),
    screen: std('#0c1a20', 0.2, 0.2, { emissive: '#3fc7a5', emissiveIntensity: 0.9 }),
    fire: std('#ff7a18', 1, 0, { emissive: '#ff5a00', emissiveIntensity: 2.5 }),
    beacon: std('#ff2a1a', 0.3, 0, { emissive: '#ff1500', emissiveIntensity: 0 })
  };
  return Object.assign(M, overrides);
}

/* ───────────────────────── signs / decals ───────────────────────── */
function labelMaterial(w, h, paint) {
  const [c, g] = canvas(w, h);
  paint(g, w, h);
  return new THREE.MeshStandardMaterial({ map: texture(c, true), roughness: 0.6 });
}
function text(g, str, x, y, size, color = '#f2ead3') {
  g.fillStyle = color; g.font = `bold ${size}px Georgia, serif`; g.textAlign = 'center'; g.fillText(str, x, y);
}
function mapPaint(g, w, h) {
  g.fillStyle = '#d9d3ad'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 9; i++) {
    const x = rr(0, w), y = rr(0, h);
    for (let k = 8; k < 90; k += 13) {
      g.strokeStyle = 'rgba(120,85,40,0.55)'; g.beginPath();
      g.ellipse(x, y, k * 1.4, k, i, 0, 7); g.stroke();
    }
  }
  g.strokeStyle = '#3d7fb0'; g.lineWidth = 6; g.beginPath(); g.moveTo(0, h * 0.3);
  g.bezierCurveTo(w * 0.3, h * 0.9, w * 0.6, h * 0.1, w, h * 0.7); g.stroke();
  g.strokeStyle = '#a3261c'; g.lineWidth = 3; g.setLineDash([9, 6]); g.beginPath();
  g.moveTo(w * 0.1, h * 0.9); g.lineTo(w * 0.45, h * 0.4); g.lineTo(w * 0.9, h * 0.2); g.stroke();
}

/* ═════════════════════════════ MAIN FACTORY ═════════════════════════════ */
export function createBuilding(scene, materials = {}, options = {}) {
  seed = 1337;
  const { position = new THREE.Vector3(), rotationY = 0, siteGround = true, trees = true, vehicles = true } = options;
  const M = createMaterials(materials);
  const root = new THREE.Group(); root.name = 'ForestRangerStation';
  const S = new THREE.Group(); root.add(S); // static geometry, merged at the end
  const colliders = [], walkables = [], doors = [], pickables = [], pendingProps = [];
  const lights = { interior: [], exterior: [] };

  const F = 0.6;          // floor height
  const WT = F + 3.2;     // wall top
  const R = 2.8;          // main roof rise
  const LR = 0.155;       // log radius
  const V = (x, y, z) => new THREE.Vector3(x, y, z);

  /* ── primitives ── */
  function add(geo, mat, x = 0, y = 0, z = 0, parent = S, rx = 0, ry = 0, rz = 0) {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z); m.rotation.set(rx, ry, rz);
    m.castShadow = !mat.transparent; m.receiveShadow = true;
    parent.add(m); return m;
  }
  function boxGeo(w, h, d, tile = 1) {
    const g = new THREE.BoxGeometry(w, h, d), uv = g.attributes.uv;
    const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
    for (let i = 0; i < 24; i++) {
      const [a, b] = dims[(i / 4) | 0];
      uv.setXY(i, uv.getX(i) * a / tile, uv.getY(i) * b / tile);
    }
    return g;
  }
  const box = (w, h, d, mat, x, y, z, p = S, rx, ry, rz) => add(boxGeo(w, h, d, mat.userData.tile || 1), mat, x, y, z, p, rx, ry, rz);
  const rbox = (w, h, d, mat, x, y, z, p = S, r = 0.04) => add(new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 3, h / 3, d / 3)), mat, x, y, z, p);
  function cylGeo(r1, r2, len, mat, seg = 12, open = false) {
    const g = new THREE.CylinderGeometry(r1, r2, len, seg, 1, open), uv = g.attributes.uv, t = mat.userData.tile || 1;
    const off = rnd();
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 2 * Math.PI * r2 / t + off, uv.getY(i) * len / t + off);
    return g;
  }
  const cyl = (r1, r2, len, mat, x, y, z, p = S, rx, ry, rz, seg) => add(cylGeo(r1, r2, len, mat, seg), mat, x, y, z, p, rx, ry, rz);
  function beam(a, b, w, mat, p = S, round = false) {
    const d = b.clone().sub(a), len = d.length();
    const m = add(round ? cylGeo(w / 2, w / 2, len, mat) : boxGeo(w, len, w, mat.userData.tile || 1), mat, 0, 0, 0, p);
    m.position.copy(a).add(b).multiplyScalar(0.5);
    m.quaternion.setFromUnitVectors(V(0, 1, 0), d.normalize());
    return m;
  }
  const col = (x0, y0, z0, x1, y1, z1) => {
    const b = new THREE.Box3(V(Math.min(x0, x1), y0, Math.min(z0, z1)), V(Math.max(x0, x1), y1, Math.max(z0, z1)));
    colliders.push(b); return b;
  };
  const walkMat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  function walkQuad(a, b, c, d) {
    const g = new THREE.BufferGeometry().setFromPoints([a, b, c, a, c, d]);
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, walkMat); m.visible = false; m.userData.walkable = true;
    root.add(m); walkables.push(m);
  }
  const walkRect = (x0, z0, x1, z1, y) => walkQuad(V(x0, y, z0), V(x0, y, z1), V(x1, y, z1), V(x1, y, z0));

  /* ── solid sloped slab from 4 top corners (roof panels) ── */
  function slab(pts, th, topMat, botMat) {
    let p = pts.map(q => q.clone());
    const n = p[1].clone().sub(p[0]).cross(p[2].clone().sub(p[0]));
    if (n.y < 0) p.reverse();
    const q = p.map(v => v.clone().add(V(0, -th, 0)));
    const make = (tris, mat) => {
      const g = new THREE.BufferGeometry().setFromPoints(tris), t = mat.userData.tile || 1;
      g.setAttribute('uv', new THREE.Float32BufferAttribute(tris.flatMap(v => [v.x / t, v.z / t]), 2));
      g.computeVertexNormals(); add(g, mat);
    };
    make([p[0], p[1], p[2], p[0], p[2], p[3]], topMat);
    make([q[0], q[2], q[1], q[0], q[3], q[2]], botMat);
    const sides = [];
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      sides.push(p[i], q[i], q[j], p[i], q[j], p[j]);
    }
    make(sides, M.trim);
  }

  /* ═════════ LOG WALLS ═════════ */
  // axis 'x': wall runs along X at z = fixed.  axis 'z': runs along Z at x = fixed.
  const P = (axis, along, y, fixed) => axis === 'x' ? V(along, y, fixed) : V(fixed, y, along);
  const abox = (axis, len, h, th, mat, along, y, fixed, p = S) =>
    axis === 'x' ? box(len, h, th, mat, along, y, fixed, p) : box(th, h, len, mat, fixed, y, along, p);

  function subtract(a, b, holes) {
    const out = []; let cur = a;
    for (const h of [...holes].sort((m, n) => m.at - n.at)) {
      const l = h.at - h.w / 2, r = h.at + h.w / 2;
      if (r <= cur || l >= b) continue;
      if (l > cur) out.push([cur, l]);
      cur = r;
    }
    if (cur < b) out.push([cur, b]);
    return out;
  }
  function logCourse(axis, fixed, a, b, y, holes, capA, capB) {
    const active = holes.filter(h => y > h.y0 - 0.09 && y < h.y1 + 0.09);
    for (const [s, e] of subtract(a, b, active)) {
      if (e - s < 0.05) continue;
      const g = cylGeo(LR * rr(0.97, 1.03), LR * rr(0.97, 1.03), e - s, M.log, 12, true);
      const pos = P(axis, (s + e) / 2, y, fixed);
      add(g, M.log, pos.x, pos.y, pos.z, S, axis === 'z' ? Math.PI / 2 : 0, 0, axis === 'x' ? Math.PI / 2 : 0);
      for (const [end, on, dir] of [[s, capA && s === a, -1], [e, capB && e === b, 1]]) {
        if (!on) continue;
        const c = P(axis, end, y, fixed);
        add(new THREE.CircleGeometry(LR, 14), M.endgrain, c.x, c.y, c.z, S, 0,
          axis === 'x' ? dir * Math.PI / 2 : (dir > 0 ? 0 : Math.PI));
      }
    }
  }
  function windowUnit(axis, fixed, h) {
    const { at, w, y0, y1 } = h, H = y1 - y0, cy = (y0 + y1) / 2;
    for (const s of [-1, 1]) abox(axis, 0.11, H + 0.2, 0.4, M.frame, at + s * (w / 2), cy, fixed);
    abox(axis, w + 0.3, 0.13, 0.42, M.frame, at, y1 + 0.04, fixed);   // lintel
    abox(axis, w + 0.34, 0.09, 0.5, M.timber, at, y0 - 0.02, fixed);  // sill
    abox(axis, w, 0.06, 0.1, M.trim, at, y0 + 0.07, fixed);
    abox(axis, w, 0.06, 0.1, M.trim, at, y1 - 0.06, fixed);
    for (const s of [-1, 0, 1]) abox(axis, 0.055, H, 0.09, M.trim, at + s * (w / 2 - 0.08), cy, fixed);
    abox(axis, w, 0.04, 0.07, M.trim, at, cy + H * 0.12, fixed);
    abox(axis, w - 0.05, H - 0.05, 0.015, M.glass, at, cy, fixed);
  }
  function logWall({ axis, fixed, a, b, holes = [], extA = false, extB = false }) {
    const off = axis === 'z' ? 0.135 : 0;
    for (let y = F + 0.08 + off; y < WT + 0.05; y += 0.27)
      logCourse(axis, fixed, a - (extA ? 0.34 : 0), b + (extB ? 0.34 : 0), y, holes, extA, extB);
    // chinking core, cut precisely around openings
    for (const [s, e] of subtract(a, b, holes)) abox(axis, e - s, WT - F, 0.17, M.chink, (s + e) / 2, (F + WT) / 2, fixed);
    for (const h of holes) {
      if (h.y0 > F + 0.01) abox(axis, h.w, h.y0 - F, 0.17, M.chink, h.at, (F + h.y0) / 2, fixed);
      abox(axis, h.w, WT - h.y1, 0.17, M.chink, h.at, (WT + h.y1) / 2, fixed);
      if (!h.door) windowUnit(axis, fixed, h);
    }
    // collision: one box per solid run; only doors leave gaps
    for (const [s, e] of subtract(a, b, holes.filter(h => h.door))) {
      const p0 = P(axis, s, 0, fixed - LR), p1 = P(axis, e, WT, fixed + LR);
      col(p0.x, 0, p0.z, p1.x, WT, p1.z);
    }
  }
  const win = (at, w = 1.2, y0 = F + 1.0, y1 = F + 2.35) => ({ at, w, y0, y1 });
  const dh = (at, w = 1.15) => ({ at, w, y0: F, y1: F + 2.3, door: true });

  /* ═════════ DOORS ═════════ */
  function makeDoor({ axis, fixed, at, w = 1.15, swing = 1, y = F, glazed = false }) {
    const H = 2.26, pivot = new THREE.Group();
    const hinge = P(axis, at - w / 2 + 0.05, y, fixed);
    pivot.position.copy(hinge);
    const base = axis === 'x' ? 0 : -Math.PI / 2;
    pivot.rotation.y = base;
    const lw = w - 0.1;
    if (glazed) {
      box(lw, 1.15, 0.08, M.board, lw / 2, 0.575, 0, pivot);
      box(lw, 0.18, 0.08, M.board, lw / 2, H - 0.09, 0, pivot);
      for (const x of [0.07, lw - 0.07]) box(0.14, 0.93, 0.08, M.board, x, 1.615, 0, pivot);
      box(lw - 0.28, 0.93, 0.015, M.glass, lw / 2, 1.615, 0, pivot);
      box(0.04, 0.93, 0.05, M.trim, lw / 2, 1.615, 0, pivot);
    } else box(lw, H, 0.08, M.board, lw / 2, H / 2, 0, pivot);
    for (const s of [-1, 1]) {
      for (const by of [0.22, 1.05]) box(lw - 0.1, 0.11, 0.025, M.timber, lw / 2, by, s * 0.05, pivot);
      beam(V(0.12, 0.28, s * 0.05), V(lw - 0.12, 1.0, s * 0.05), 0.07, M.timber, pivot);
      cyl(0.025, 0.025, 0.07, M.iron, lw - 0.13, 1.05, s * 0.08, pivot, Math.PI / 2);
      box(0.18, 0.04, 0.04, M.iron, lw - 0.19, 1.05, s * 0.12, pivot);
      for (const hy of [0.3, 1.9]) box(0.34, 0.06, 0.012, M.iron, 0.17, hy, s * 0.047, pivot);
    }
    for (const s of [-1, 1]) abox(axis, 0.1, H + 0.08, 0.4, M.frame, at + s * (w / 2), y + (H + 0.08) / 2, fixed);
    abox(axis, w + 0.26, 0.13, 0.42, M.frame, at, y + H + 0.08, fixed);
    const d = { pivot, base, swing, t: 0, open: false, box: new THREE.Box3(), dirty: true };
    pivot.userData = { interactive: 'door', door: d, toggle: () => { d.open = !d.open; d.dirty = true; } };
    root.add(pivot); doors.push(d); colliders.push(d.box);
  }

  /* ═════════ SHELL ═════════ */
  logWall({ axis: 'x', fixed: -4, a: -9, b: 9, extA: true, extB: true, holes: [win(-6.5), dh(2), win(5.2), win(7.5, 1.0)] });
  logWall({ axis: 'z', fixed: 9, a: -4, b: 5.5, extA: true, extB: true, holes: [win(-2), win(3)] });
  logWall({ axis: 'x', fixed: 5.5, a: 3.5, b: 9, extA: true, extB: true, holes: [win(5.1, 1.3), win(7.4, 1.3)] });
  logWall({ axis: 'z', fixed: 3.5, a: 4, b: 5.5, extB: true });
  logWall({ axis: 'x', fixed: 4, a: -3, b: 3.5, holes: [win(-1.8, 1.25), dh(0.1), win(2.15, 1.35)] });
  logWall({ axis: 'z', fixed: -3, a: 4, b: 6, extB: true, holes: [win(5.1, 0.8)] });
  logWall({ axis: 'x', fixed: 6, a: -9, b: -3, extA: true, extB: true, holes: [win(-7.4, 1.35), win(-4.7, 1.35)] });
  logWall({ axis: 'z', fixed: -9, a: -4, b: 6, extA: true, extB: true, holes: [win(-1.5), win(2.8)] });

  function gable(axis, fixed, c, hw, rise, holes = []) {
    for (let y = WT + 0.2; y < WT + rise - 0.05; y += 0.27) {
      const k = hw * (1 - (y - WT) / rise);
      logCourse(axis, fixed, c - k, c + k, y, holes, false, false);
      // chinking behind each course, split around the attic window
      const act = holes.filter(h => y > h.y0 && y < h.y1);
      for (const [s, e] of subtract(c - k, c + k, act)) abox(axis, e - s, 0.27, 0.14, M.chink, (s + e) / 2, y, fixed);
    }
    holes.forEach(h => windowUnit(axis, fixed, h));
  }
  gable('x', 6, -6, 3, 2.2, [win(-6, 1.3, WT + 0.35, WT + 1.3)]);
  gable('x', 5.5, 6.25, 2.75, 2.0, [win(6.25, 1.1, WT + 0.3, WT + 1.15)]);
  gable('z', -9, 0, 4, R, [win(0, 1.0, WT + 0.6, WT + 1.5)]);
  gable('z', 9, 0, 4, R, [win(0, 1.0, WT + 0.6, WT + 1.5)]);

  /* ═════════ ROOF ═════════ */
  const RY = WT + 0.22;
  const mainH = z => R * (1 - Math.abs(z) / 4);
  function mainSlope(x0, x1, zEave) {
    const zr = 0;
    slab([V(x0, RY + R, zr), V(x1, RY + R, zr), V(x1, RY + mainH(zEave), zEave), V(x0, RY + mainH(zEave), zEave)], 0.12, M.roof, M.board);
    for (let x = x0 + 0.1; x <= x1; x += 0.48)
      beam(V(x, RY + R + 0.025, zr), V(x, RY + mainH(zEave) + 0.025, zEave), 0.045, M.roof);
    beam(V(x0, RY + mainH(zEave) - 0.07, zEave), V(x1, RY + mainH(zEave) - 0.07, zEave), 0.13, M.trim);
  }
  mainSlope(-9.65, 9.65, -4.65);
  mainSlope(-3, 3.5, 4.7);
  mainSlope(-9.65, -3, 4);
  mainSlope(3.5, 9.65, 4);
  for (const x of [-9.65, 9.65]) for (const z of [-4.65, 4]) beam(V(x, RY + R, 0), V(x, RY + mainH(z), z), 0.2, M.trim);
  beam(V(-9.75, RY + R + 0.07, 0), V(9.75, RY + R + 0.07, 0), 0.22, M.roof, S, true);

  function wingRoof(cx, hw, wr, zf) {
    const ue = hw + 0.55, he = -wr * 0.55 / hw, y = RY + 0.05;
    const zr = 4 * (1 - wr / R), ze = 4 * (1 - he / R);
    for (const s of [-1, 1]) {
      slab([V(cx, y + wr, zr), V(cx, y + wr, zf), V(cx + s * ue, y + he, zf), V(cx + s * ue, y + he, ze)], 0.12, M.roof, M.board);
      for (let z = zr + 0.25; z < zf; z += 0.48) {
        const u = Math.min(ue, hw * (1 - R * (1 - z / 4) / wr));
        if (u > 0.1) beam(V(cx, y + wr + 0.025, z), V(cx + s * u, y + wr * (1 - u / hw) + 0.025, z), 0.045, M.roof);
      }
      beam(V(cx, y + wr - 0.06, zf), V(cx + s * ue, y + he - 0.06, zf), 0.2, M.trim);        // rake board
      beam(V(cx + s * ue, y + he - 0.07, ze), V(cx + s * ue, y + he - 0.07, zf), 0.13, M.trim); // gutter
      beam(V(cx, y + wr + 0.03, zr), V(cx + s * ue, y + he + 0.03, ze), 0.09, M.iron);       // valley flashing
    }
    beam(V(cx, y + wr + 0.07, zr), V(cx, y + wr + 0.07, zf + 0.08), 0.2, M.roof, S, true);
    beam(V(cx, WT + wr - 0.2, zf - 1.2), V(cx, WT + wr - 0.2, zf), 0.22, M.log, S, true); // protruding ridge log
  }
  wingRoof(-6, 3, 2.2, 6.7);
  wingRoof(6.25, 2.75, 2.0, 6.2);

  // interior log trusses
  for (const x of [-6, 0.2, 6]) {
    beam(V(x, WT - 0.05, -4), V(x, WT - 0.05, 4), 0.24, M.log, S, true);
    beam(V(x, WT, 0), V(x, WT + R, 0), 0.18, M.log, S, true);
    for (const s of [-1, 1]) beam(V(x, WT + 0.1, 0), V(x, WT + R * 0.5, s * 2), 0.13, M.log, S, true);
  }
  beam(V(-9, WT + R - 0.05, 0), V(9, WT + R - 0.05, 0), 0.26, M.log, S, true);

  /* ═════════ FOUNDATION, FLOORS, STONEWORK ═════════ */
  const floorRects = [[-9, -4, 9, 4], [-9, 4, -3, 6], [3.5, 4, 9, 5.5], [-3, 4, 3.5, 6.8]];
  floorRects.forEach(([x0, z0, x1, z1], i) => {
    box(x1 - x0, 0.12, z1 - z0, M.floor, (x0 + x1) / 2, F - 0.06 - i * 0.001, (z0 + z1) / 2);
    walkRect(x0, z0, x1, z1, F);
  });
  const rockGeo = new THREE.DodecahedronGeometry(1, 1);
  function rock(x, y, z, sx, sy, sz) {
    const m = add(rockGeo, M.rock, x, y, z, S, rr(-0.3, 0.3), rr(-0.3, 0.3), rr(-0.3, 0.3));
    m.scale.set(sx, sy, sz);
  }
  function rockRow(axis, a, b, fixed, rows = 3) {
    for (let r = 0; r < rows; r++) for (let t = a + (r % 2) * 0.15; t < b; t += 0.36) {
      const p = P(axis, t + rr(-0.04, 0.04), 0.1 + r * 0.18, fixed + rr(-0.03, 0.03));
      rock(p.x, p.y, p.z, rr(0.16, 0.23), rr(0.09, 0.12), rr(0.16, 0.23));
    }
  }
  rockRow('x', -9, 9, -4.1); rockRow('z', -4, 6, -9.1); rockRow('z', -4, 5.5, 9.1);
  rockRow('x', -9, -3, 6.1); rockRow('x', 3.5, 9, 5.6);
  rockRow('x', -3, -1, 6.75); rockRow('x', 1.3, 3.6, 6.75); rockRow('z', 5.6, 6.8, 3.45);

  // chimney + fireplace
  const CX = -1.2, CZ = -3.45;
  box(1.7, 0.95, 0.7, M.stone, CX, F + 1.65, CZ);
  for (const s of [-1, 1]) box(0.4, 1.18, 0.7, M.stone, CX + s * 0.65, F + 0.59, CZ);
  box(0.9, 1.15, 0.1, M.iron, CX, F + 0.58, CZ - 0.3);
  box(1.2, 7.4 - (F + 2.1), 0.65, M.stone, CX, (7.4 + F + 2.1) / 2, CZ);
  for (let y = F + 0.1; y < 7.3; y += 0.24) {
    const w = y < F + 2.1 ? 0.85 : 0.6;
    for (let x = -w; x <= w; x += 0.3) {
      if (y < F + 1.15 && Math.abs(x) < 0.5) continue;
      rock(CX + x + rr(-0.04, 0.04), y, CZ + 0.34, rr(0.12, 0.18), rr(0.09, 0.12), 0.08);
      if (y > WT) rock(CX + x, y, CZ - 0.34, rr(0.12, 0.18), 0.11, 0.08);
    }
    for (const s of [-1, 1]) if (y > WT) rock(CX + s * 0.6, y, CZ + rr(-0.1, 0.1), 0.08, 0.11, 0.2);
  }
  box(1.45, 0.14, 0.9, M.rock, CX, 7.45, CZ);
  cyl(0.16, 0.16, 0.4, M.iron, CX, 7.7, CZ); cyl(0.26, 0.26, 0.05, M.iron, CX, 7.93, CZ);
  box(2.1, 0.14, 0.42, M.timber, CX, F + 1.28, CZ + 0.5);
  box(1.9, 0.08, 0.6, M.rock, CX, F + 0.04, CZ + 0.62);
  for (let i = 0; i < 3; i++) cyl(0.07, 0.07, 0.6, M.log, CX, F + 0.14 + i * 0.05, CZ + 0.05 + (i - 1) * 0.11, S, 0, 0, Math.PI / 2);
  for (let i = 0; i < 6; i++) add(new THREE.ConeGeometry(rr(0.05, 0.1), rr(0.2, 0.45), 7), M.fire, CX + rr(-0.22, 0.22), F + 0.38, CZ + rr(-0.05, 0.15));
  col(CX - 0.9, 0, -4, CX + 0.9, WT, CZ + 0.55);

  /* ═════════ PORCH ═════════ */
  slab([V(-3.15, WT + 0.2, 4), V(3.65, WT + 0.2, 4), V(3.65, WT - 0.45, 7.2), V(-3.15, WT - 0.45, 7.2)], 0.12, M.roof, M.board);
  for (let x = -3.05; x < 3.65; x += 0.48) beam(V(x, WT + 0.225, 4), V(x, WT - 0.425, 7.2), 0.045, M.roof);
  beam(V(-3.15, WT - 0.52, 7.2), V(3.65, WT - 0.52, 7.2), 0.14, M.trim);
  beam(V(-3.1, 3.18, 6.65), V(3.6, 3.18, 6.65), 0.26, M.log, S, true);
  for (const x of [-2.8, -1.1, 1.3, 3.3]) {
    cyl(0.13, 0.15, 2.55, M.log, x, F + 1.27, 6.65);
    cyl(0.19, 0.21, 0.14, M.rock, x, F + 0.07, 6.65);
    beam(V(x, 3.15, 6.65), V(x, 3.55, 4.1), 0.16, M.log, S, true);
    for (const s of [-1, 1]) if (Math.abs(x + s * 0.5) < 3.3) beam(V(x, 2.6, 6.65), V(x + s * 0.5, 3.12, 6.65), 0.1, M.log, S, true);
    col(x - 0.15, 0, 6.5, x + 0.15, 3.2, 6.8);
  }
  function railing(a, b, h = 0.95, mat = M.log) {
    const len = a.distanceTo(b), n = Math.max(1, Math.round(len / 0.24));
    for (const k of [h, 0.18]) beam(a.clone().add(V(0, k, 0)), b.clone().add(V(0, k, 0)), k === h ? 0.13 : 0.08, mat, S, true);
    for (let i = 0; i <= n; i++) {
      const p = a.clone().lerp(b, i / n);
      beam(p.clone().add(V(0, 0.15, 0)), p.clone().add(V(0, h, 0)), 0.06, mat, S, true);
    }
  }
  railing(V(-2.8, F, 6.7), V(-1.1, F, 6.7)); col(-3, 0, 6.62, -1.0, F + 1, 6.78);
  railing(V(1.3, F, 6.7), V(3.3, F, 6.7)); col(1.2, 0, 6.62, 3.5, F + 1, 6.78);
  railing(V(3.4, F, 5.6), V(3.4, F, 6.65)); col(3.35, 0, 5.5, 3.55, F + 1, 6.8);
  railing(V(-2.9, F, 6.1), V(-2.9, F, 6.65)); col(-3.05, 0, 6, -2.85, F + 1, 6.8);
  // front steps
  for (let i = 0; i < 3; i++) box(2.2, 0.45 - i * 0.15, 0.34, M.timber, 0.1, (0.45 - i * 0.15) / 2, 6.97 + i * 0.34);
  walkQuad(V(-1, F, 6.8), V(-1, 0, 7.85), V(1.2, 0, 7.85), V(1.2, F, 6.8));
  for (const x of [-1.05, 1.25]) {
    beam(V(x, 1.55, 6.7), V(x, 0.9, 7.8), 0.1, M.log, S, true);
    cyl(0.06, 0.07, 0.95, M.log, x, 0.47, 7.8);
    col(x - 0.07, 0, 6.8, x + 0.07, 1.4, 7.85);
  }
  // rear stoop
  box(1.8, 0.12, 0.8, M.timber, 2, F - 0.06, -4.5); walkRect(1.1, -4.9, 2.9, -4, F);
  for (let i = 0; i < 3; i++) box(1.8, 0.45 - i * 0.15, 0.32, M.timber, 2, (0.45 - i * 0.15) / 2, -5.06 - i * 0.32);
  walkQuad(V(1.1, F, -4.9), V(1.1, 0, -5.9), V(2.9, 0, -5.9), V(2.9, F, -4.9));

  /* ═════════ PARTITIONS & DOORS ═════════ */
  function partition(axis, fixed, a, b, doorAt) {
    const hole = dh(doorAt);
    for (const [s, e] of subtract(a, b, [hole])) {
      abox(axis, e - s, WT - F, 0.14, M.board, (s + e) / 2, (F + WT) / 2, fixed);
      abox(axis, e - s, 0.14, 0.19, M.frame, (s + e) / 2, F + 0.07, fixed);
      abox(axis, e - s, 0.08, 0.19, M.frame, (s + e) / 2, F + 1.05, fixed);
      const p0 = P(axis, s, 0, fixed - 0.08), p1 = P(axis, e, 0, fixed + 0.08);
      col(p0.x, F, p0.z, p1.x, WT, p1.z);
    }
    abox(axis, hole.w, WT - hole.y1, 0.14, M.board, doorAt, (WT + hole.y1) / 2, fixed);
    abox(axis, b - a, 0.14, 0.2, M.frame, (a + b) / 2, WT, fixed);
  }
  partition('z', -3, -4, 4, 1);
  partition('z', 3.5, -4, 4, 2);
  partition('x', 0, 3.5, 9, 4.8);
  makeDoor({ axis: 'x', fixed: 4, at: 0.1, swing: 1, glazed: true });
  makeDoor({ axis: 'x', fixed: -4, at: 2, swing: -1 });
  makeDoor({ axis: 'z', fixed: -3, at: 1, swing: -1 });
  makeDoor({ axis: 'z', fixed: 3.5, at: 2, swing: 1 });
  makeDoor({ axis: 'x', fixed: 0, at: 4.8, swing: 1 });

  /* ═════════ PICKABLE PROPS ═════════ */
  function prop(name, x, y, z, build) {
    const g = new THREE.Group(); g.name = name; g.position.set(x, y, z);
    g.userData = { pickable: true, name };
    build(g); pendingProps.push(g); return g;
  }
  const chair = (x, z, ry) => prop('chair', x, F, z, g => {
    g.rotation.y = ry;
    rbox(0.48, 0.07, 0.48, M.timber, 0, 0.47, 0, g);
    for (const a of [-0.2, 0.2]) for (const b of [-0.2, 0.2]) box(0.055, 0.45, 0.055, M.timber, a, 0.225, b, g);
    for (const a of [-0.2, 0.2]) box(0.055, 0.55, 0.055, M.timber, a, 0.76, -0.21, g);
    for (const y of [0.76, 0.96]) box(0.42, 0.09, 0.035, M.timber, 0, y, -0.21, g);
  });
  const crate = (x, y, z, s = 0.55) => prop('crate', x, y, z, g => {
    box(s, s, s, M.board, 0, s / 2, 0, g);
    for (const a of [-1, 1]) for (const b of [-1, 1]) {
      box(0.06, s + 0.02, 0.06, M.timber, a * s / 2, s / 2, b * s / 2, g);
      box(s, 0.06, 0.06, M.timber, 0, s / 2 + a * s / 2, b * s / 2, g);
      box(0.06, 0.06, s, M.timber, a * s / 2, s / 2 + b * s / 2, 0, g);
    }
  });
  const extinguisher = (x, z) => prop('extinguisher', x, F, z, g => {
    cyl(0.09, 0.09, 0.45, M.red, 0, 0.23, 0, g);
    add(new THREE.SphereGeometry(0.09, 12, 8), M.red, 0, 0.45, 0, g);
    cyl(0.03, 0.03, 0.08, M.iron, 0, 0.55, 0, g); box(0.15, 0.03, 0.04, M.iron, 0.04, 0.6, 0, g);
    beam(V(0.03, 0.56, 0), V(0.12, 0.25, 0), 0.025, M.rubber, g, true);
  });
  const cone = (x, z) => prop('cone', x, 0, z, g => {
    box(0.42, 0.04, 0.42, M.rubber, 0, 0.02, 0, g);
    cyl(0.04, 0.16, 0.65, M.orange, 0, 0.36, 0, g);
    cyl(0.087, 0.11, 0.12, M.white, 0, 0.4, 0, g);
  });
  const barrel = (x, z) => prop('barrel', x, 0, z, g => {
    cyl(0.3, 0.3, 0.9, M.olive, 0, 0.45, 0, g, 0, 0, 0, 20);
    for (const y of [0.04, 0.3, 0.6, 0.87]) add(new THREE.TorusGeometry(0.305, 0.018, 6, 24), M.iron, 0, y, 0, g, Math.PI / 2);
  });
  const mug = (x, y, z) => prop('mug', x, y, z, g => {
    cyl(0.045, 0.04, 0.1, M.white, 0, 0.05, 0, g);
    add(new THREE.TorusGeometry(0.03, 0.008, 6, 12), M.white, 0.05, 0.05, 0, g);
  });
  const lantern = (x, y, z) => prop('lantern', x, y, z, g => {
    cyl(0.09, 0.1, 0.06, M.red, 0, 0.03, 0, g); cyl(0.06, 0.06, 0.15, M.lamp, 0, 0.135, 0, g);
    cyl(0.03, 0.09, 0.07, M.red, 0, 0.245, 0, g);
    add(new THREE.TorusGeometry(0.09, 0.007, 6, 16, Math.PI), M.iron, 0, 0.25, 0, g);
  });
  const tool = (kind, x, z) => prop(kind, x, F, z, g => {
    g.rotation.x = -0.12;
    cyl(0.022, 0.022, 1.2, M.timber, 0, 0.62, 0, g);
    if (kind === 'axe') { box(0.24, 0.13, 0.035, M.steel, 0.09, 1.16, 0, g); box(0.07, 0.14, 0.05, M.red, 0, 1.16, 0, g); }
    else rbox(0.24, 0.3, 0.03, M.steel, 0, 0.14, 0, g);
  });
  const helmet = (x, y, z) => prop('helmet', x, y, z, g => {
    add(new THREE.SphereGeometry(0.15, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), M.yellow, 0, 0.02, 0, g);
    cyl(0.18, 0.18, 0.02, M.yellow, 0, 0.02, 0, g);
  });
  const radio = (x, y, z) => prop('handheld radio', x, y, z, g => {
    rbox(0.08, 0.17, 0.045, M.rubber, 0, 0.085, 0, g);
    cyl(0.008, 0.008, 0.12, M.iron, 0.025, 0.22, 0, g);
    box(0.05, 0.04, 0.005, M.screen, 0, 0.11, 0.025, g);
  });

  /* ═════════ FURNISHINGS ═════════ */
  function table(x, z, w, d, h = 0.78) {
    rbox(w, 0.07, d, M.timber, x, F + h, z);
    for (const a of [-1, 1]) for (const b of [-1, 1]) box(0.09, h, 0.09, M.timber, x + a * (w / 2 - 0.1), F + h / 2, z + b * (d / 2 - 0.1));
    box(w - 0.25, 0.1, d - 0.25, M.board, x, F + h - 0.09, z);
    col(x - w / 2, F, z - d / 2, x + w / 2, F + h, z + d / 2);
  }
  function monitor(x, y, z, ry = 0) {
    const g = new THREE.Group(); g.position.set(x, y, z); g.rotation.y = ry; S.add(g);
    rbox(0.62, 0.38, 0.045, M.rubber, 0, 0.34, 0, g);
    box(0.57, 0.33, 0.006, M.screen, 0, 0.34, 0.026, g);
    box(0.06, 0.17, 0.04, M.iron, 0, 0.09, -0.02, g); box(0.25, 0.02, 0.18, M.iron, 0, 0.01, 0, g);
    box(0.46, 0.025, 0.16, M.rubber, 0, 0.012, 0.28, g);
  }
  function framed(mat, w, h, x, y, z, ry) {
    const g = new THREE.Group(); g.position.set(x, y, z); g.rotation.y = ry; S.add(g);
    box(w + 0.12, h + 0.12, 0.04, M.frame, 0, 0, 0, g);
    add(new THREE.PlaneGeometry(w, h), mat, 0, 0, 0.025, g);
  }
  const wallMap = labelMaterial(1024, 640, (g, w, h) => {
    mapPaint(g, w, h); g.fillStyle = '#24422f'; g.fillRect(0, 0, w, 80); text(g, 'DISTRICT TRAIL & FIRE MAP', w / 2, 55, 46);
  });
  const badge = labelMaterial(1024, 256, (g, w, h) => {
    g.fillStyle = '#4a2d18'; g.fillRect(0, 0, w, h);
    g.strokeStyle = '#e3c46a'; g.lineWidth = 12; g.strokeRect(14, 14, w - 28, h - 28);
    text(g, 'RANGER STATION', w / 2, 120, 90); text(g, 'VISITOR INFORMATION • PERMITS', w / 2, 200, 44, '#e3c46a');
  });

  // LOBBY: reception counter, benches, brochure rack, rug, antlers
  rbox(0.7, 1.0, 2.6, M.board, 2.35, F + 0.5, -0.9);
  rbox(0.9, 0.08, 2.8, M.timber, 2.3, F + 1.04, -0.9);
  for (let z = -2.1; z <= 0.3; z += 0.3) cyl(0.07, 0.07, 0.96, M.log, 1.98, F + 0.5, z);
  col(1.9, F, -2.3, 2.75, F + 1.1, 0.5);
  monitor(2.35, F + 1.08, -1.3, Math.PI / 2);
  chair(3.0, -0.9, -Math.PI / 2); mug(2.2, F + 1.08, -0.1); radio(2.25, F + 1.08, -1.95);
  for (const x of [-1.9, 2.3]) { // benches under front windows
    rbox(1.4, 0.1, 0.45, M.timber, x, F + 0.45, 3.55);
    for (const s of [-0.6, 0.6]) box(0.1, 0.42, 0.4, M.timber, x + s, F + 0.21, 3.55);
    col(x - 0.7, F, 3.32, x + 0.7, F + 0.5, 3.8);
  }
  box(0.14, 1.4, 1.1, M.timber, -2.82, F + 0.9, -1.4); col(-2.92, F, -1.95, -2.65, F + 1.6, -0.85);
  ['#2f6b4f', '#b4682a', '#2d5d86', '#8a2f26'].forEach((c, i) => {
    const m = new THREE.MeshStandardMaterial({ color: c });
    for (let r = 0; r < 3; r++) box(0.03, 0.28, 0.18, m, -2.73, F + 0.55 + r * 0.4, -1.78 + i * 0.25, S, 0, 0, 0.15);
  });
  box(2.6, 0.015, 1.8, M.fabric, -0.6, F + 0.012, -1.2);
  box(2.2, 0.017, 1.4, M.linen, -0.6, F + 0.013, -1.2);
  box(1.9, 0.019, 1.1, M.olive, -0.6, F + 0.014, -1.2);
  framed(badge, 2.0, 0.5, CX, F + 2.35, CZ + 0.45, 0);
  for (const s of [-1, 1]) { // antlers over mantel
    const base = V(CX + s * 0.08, F + 1.55, CZ + 0.5), mid = V(CX + s * 0.45, F + 1.75, CZ + 0.55);
    beam(base, mid, 0.05, M.linen, S, true);
    beam(mid, V(CX + s * 0.65, F + 2.0, CZ + 0.55), 0.04, M.linen, S, true);
    beam(mid, V(CX + s * 0.4, F + 2.0, CZ + 0.55), 0.03, M.linen, S, true);
  }
  lantern(CX - 0.85, F + 1.35, CZ + 0.5); lantern(CX + 0.85, F + 1.35, CZ + 0.5);
  extinguisher(3.2, -3.4);
  for (let i = 0; i < 6; i++) prop('firewood', 0.15 + (i % 3) * 0.16, F + Math.floor(i / 3) * 0.14, -3.2, g => {
    cyl(0.07, 0.07, 0.45, M.log, 0, 0.07, 0, g, Math.PI / 2);
    for (const s of [-1, 1]) add(new THREE.CircleGeometry(0.07, 10), M.endgrain, 0, 0.07, s * 0.226, g, 0, s < 0 ? Math.PI : 0);
  });

  // OFFICE / DISPATCH (left)
  framed(wallMap, 2.6, 1.6, -6, F + 1.75, -3.79, 0);
  table(-7.9, 0.7, 0.9, 2.2);
  monitor(-8.1, F + 0.82, 0.2, Math.PI / 2); monitor(-8.1, F + 0.82, 1.2, Math.PI / 2);
  chair(-7.1, 0.7, -Math.PI / 2); mug(-7.7, F + 0.82, 1.65);
  table(-5.8, -1.3, 2.0, 1.3, 0.85);
  add(new THREE.PlaneGeometry(1.8, 1.1), wallMap, -5.8, F + 0.89, -1.3, S, -Math.PI / 2);
  radio(-5.1, F + 0.9, -1.0); lantern(-6.6, F + 0.9, -1.7);
  table(-5.6, 5.35, 2.4, 0.8); // radio console in front wing
  for (let i = 0; i < 3; i++) {
    const x = -6.35 + i * 0.75;
    rbox(0.65, 0.42, 0.4, M.iron, x, F + 1.03, 5.5);
    box(0.36, 0.14, 0.01, M.screen, x - 0.08, F + 1.1, 5.295);
    for (let k = 0; k < 4; k++) cyl(0.03, 0.03, 0.03, M.steel, x - 0.22 + k * 0.14, F + 0.93, 5.29, S, Math.PI / 2);
  }
  chair(-5.6, 4.55, 0);
  for (let i = 0; i < 3; i++) { // filing cabinets
    const z = -3.45 + i * 0.62;
    rbox(0.6, 1.35, 0.55, M.olive, -8.5, F + 0.68, z);
    for (let k = 0; k < 4; k++) box(0.02, 0.04, 0.2, M.steel, -8.19, F + 0.3 + k * 0.32, z);
  }
  col(-8.82, F, -3.75, -8.2, F + 1.4, -1.9);
  extinguisher(-3.35, -3.5);

  // GEAR ROOM (front right)
  for (let i = 0; i < 6; i++) {
    const z = 0.55 + i * 0.6;
    rbox(0.55, 1.95, 0.57, M.olive, 8.5, F + 0.98, z);
    for (let k = 0; k < 4; k++) box(0.012, 0.025, 0.32, M.rubber, 8.22, F + 1.65 + k * 0.06, z);
    box(0.03, 0.14, 0.04, M.steel, 8.2, F + 1.05, z + 0.18);
    if (i % 2 === 0) helmet(8.5, F + 1.96, z);
  }
  col(8.2, F, 0.25, 8.85, F + 2, 3.85);
  for (const y of [0.4, 1.1, 1.8]) box(2.4, 0.06, 0.55, M.board, 6.6, F + y, 0.4);
  for (const x of [5.45, 7.75]) for (const z of [0.18, 0.62]) box(0.06, 1.9, 0.06, M.iron, x, F + 0.95, z);
  col(5.4, F, 0.1, 7.8, F + 1.9, 0.7);
  for (let i = 0; i < 4; i++) { crate(5.85 + i * 0.52, F + 0.43, 0.4, 0.4); lantern(5.9 + i * 0.5, F + 1.13, 0.4); }
  crate(4.2, F, 4.8); crate(4.85, F, 4.9, 0.45); crate(4.25, F + 0.56, 4.8, 0.4);
  box(1.4, 0.1, 0.08, M.timber, 7.3, F + 0.9, 5.27);
  tool('axe', 6.8, 5.15); tool('shovel', 7.15, 5.15); tool('shovel', 7.5, 5.15); tool('axe', 7.85, 5.15);
  extinguisher(3.85, 0.45);

  // BUNK ROOM (back right)
  for (const z of [-2.9, -1.1]) {
    for (const x of [6.55, 8.55]) for (const s of [-0.45, 0.45]) box(0.1, 1.85, 0.1, M.timber, x, F + 0.93, z + s);
    for (const y of [0.4, 1.4]) {
      box(2.1, 0.12, 1.0, M.timber, 7.55, F + y, z);
      rbox(1.95, 0.17, 0.9, M.linen, 7.55, F + y + 0.14, z, S, 0.07);
      rbox(1.3, 0.06, 0.93, M.fabric, 7.2, F + y + 0.23, z);
      rbox(0.38, 0.13, 0.6, M.white, 8.25, F + y + 0.28, z, S, 0.06);
    }
    for (const y of [0.3, 0.65, 1.0, 1.35]) box(0.05, 0.04, 0.4, M.timber, 6.5, F + y, z);
    col(6.5, F, z - 0.5, 8.6, F + 1.9, z + 0.5);
    crate(6.0, F, z, 0.45);
  }
  table(4.45, -2.7, 0.9, 0.9); chair(4.45, -1.9, Math.PI); mug(4.3, F + 0.82, -2.6); lantern(4.65, F + 0.82, -2.85);

  /* ═════════ INTERIOR LIGHTING ═════════ */
  function light(list, color, intensity, dist, x, y, z) {
    const l = new THREE.PointLight(color, intensity, dist, 2);
    l.position.set(x, y, z); l.userData.base = intensity; root.add(l); list.push(l); return l;
  }
  for (const [x, z] of [[0.2, 1], [-6, -0.8], [-6, 3.8], [6, 2.6], [6, -2]]) {
    beam(V(x, WT + 0.7, z), V(x, WT - 0.25, z), 0.015, M.iron);
    add(new THREE.ConeGeometry(0.3, 0.2, 20, 1, true), M.iron, x, WT - 0.3, z);
    add(new THREE.SphereGeometry(0.09, 12, 8), M.lamp, x, WT - 0.38, z);
    light(lights.interior, '#ffd9a0', 16, 9, x, WT - 0.55, z);
  }
  const fireLight = light(lights.interior, '#ff7a2a', 9, 7, CX, F + 0.7, CZ + 0.7);

  /* ═════════ EXTERIOR LAMPS & SERVICES ═════════ */
  function lantern2(x, y, z) {
    box(0.16, 0.05, 0.16, M.iron, x, y + 0.15, z); box(0.1, 0.2, 0.1, M.lamp, x, y, z);
    box(0.14, 0.04, 0.14, M.iron, x, y - 0.12, z);
  }
  for (const x of [-0.75, 0.95]) { lantern2(x, F + 1.85, 4.24); light(lights.exterior, '#ffc06a', 8, 7, x, F + 1.8, 4.5); }
  for (const [x, z, s] of [[-9.25, 6.1, -1], [9.25, 5.6, 1], [2.9, -4.25, 0]]) {
    lantern2(x, F + 2.4, z); light(lights.exterior, '#ffd49a', 14, 12, x + s * 0.4, F + 2.3, z + (s ? 0.4 : -0.4));
  }
  // downspouts, roof vents, propane tank, electrical service (rear; inferred)
  for (const x of [-9.3, 9.3]) {
    beam(V(x, 3.55, -4.45), V(x, 0.25, -4.3), 0.09, M.trim, S, true);
    beam(V(x, 0.25, -4.3), V(x, 0.1, -4.75), 0.09, M.trim, S, true);
  }
  for (const x of [-5.5, 4.5]) {
    cyl(0.09, 0.09, 0.7, M.iron, x, RY + mainH(1.8) + 0.3, -1.8);
    cyl(0.17, 0.17, 0.05, M.iron, x, RY + mainH(1.8) + 0.69, -1.8);
  }
  add(new THREE.CapsuleGeometry(0.55, 1.6, 8, 20), M.white, -6.5, 0.85, -6, S, 0, 0, Math.PI / 2);
  for (const x of [-7.1, -5.9]) box(0.18, 0.4, 0.9, M.iron, x, 0.2, -6);
  cyl(0.09, 0.09, 0.18, M.steel, -6.5, 1.45, -6); col(-7.9, 0, -6.6, -5.1, 1.5, -5.4);
  rbox(0.5, 0.7, 0.18, M.steel, -4.2, F + 1.3, -4.25);
  beam(V(-4.2, F + 1.65, -4.25), V(-4.2, WT + 0.5, -4.25), 0.05, M.steel, S, true);

  /* ═════════ FIRE LOOKOUT TOWER ═════════ */
  const TX = 11.5, TZ = -9, TH = 11;
  const T = (x, y, z) => V(TX + x, y, TZ + z);
  const tcol = (x0, y0, z0, x1, y1, z1) => col(TX + x0, y0, TZ + z0, TX + x1, y1, TZ + z1);
  const half = y => 2.7 - 0.8 * (y / TH);
  const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  for (const [a, b] of corners) {
    beam(T(a * 2.7, 0, b * 2.7), T(a * 1.9, TH, b * 1.9), 0.3, M.timber);
    box(0.7, 0.35, 0.7, M.rock, TX + a * 2.7, 0.17, TZ + b * 2.7);
    tcol(a * 2.7 - 0.3, 0, b * 2.7 - 0.3, a * 2.7 + 0.3, 3, b * 2.7 + 0.3);
  }
  const levels = [0.4, 3.0, 5.7, 8.4, TH - 0.2];
  for (let i = 0; i < levels.length - 1; i++) {
    const y0 = levels[i], y1 = levels[i + 1], h0 = half(y0), h1 = half(y1);
    corners.forEach(([a, b], k) => {
      const [c, d] = corners[(k + 1) % 4];
      beam(T(a * h1, y1, b * h1), T(c * h1, y1, d * h1), 0.17, M.timber);
      if (i === 0 && a === -1 && c === -1) return; // open side: stair entrance
      beam(T(a * h0, y0, b * h0), T(c * h1, y1, d * h1), 0.11, M.timber);
      beam(T(c * h0, y0, d * h0), T(a * h1, y1, b * h1), 0.11, M.timber);
    });
  }
  // switchback stairs: 5 flights of 2.2 m
  for (let i = 0; i < 5; i++) {
    const dir = i % 2 ? -1 : 1, lane = i % 2 ? -0.6 : 0.6, y0 = i * 2.2, y1 = y0 + 2.2;
    const x0 = -1.2 * dir, x1 = 1.2 * dir;
    for (let s = 0; s < 11; s++)
      box(0.26, 0.06, 1.1, M.timber, TX + x0 + dir * (s + 0.5) * (2.4 / 11), y0 + (s + 1) * 0.2 - 0.03, TZ + lane);
    for (const e of [-0.56, 0.56]) {
      beam(T(x0, y0, lane + e), T(x1, y1, lane + e), 0.12, M.timber);
      beam(T(x0, y0 + 1, lane + e), T(x1, y1 + 1, lane + e), 0.07, M.timber);
      for (let s = 0; s <= 3; s++) beam(T(x0 + dir * s * 0.8, y0 + s * 0.733, lane + e), T(x0 + dir * s * 0.8, y0 + s * 0.733 + 1, lane + e), 0.06, M.timber);
      for (let s = 0; s < 4; s++) {
        const yy = y0 + s * 0.55, xa = x0 + dir * s * 0.6, xb = xa + dir * 0.6;
        tcol(xa, yy + 0.2, lane + e - 0.02, xb, yy + 1.2, lane + e + 0.02);
      }
    }
    walkQuad(T(x0, y0, lane - 0.55), T(x0, y0, lane + 0.55), T(x1, y1, lane + 0.55), T(x1, y1, lane - 0.55));
    if (i < 4) {
      const lx0 = dir > 0 ? 1.2 : -2.0, lx1 = lx0 + 0.8, edge = dir > 0 ? 2.0 : -2.0;
      box(0.8, 0.1, 2.4, M.board, TX + (lx0 + lx1) / 2, y1 - 0.05, TZ);
      walkRect(TX + lx0, TZ - 1.2, TX + lx1, TZ + 1.2, y1);
      railing(T(edge, y1, -1.2), T(edge, y1, 1.2), 1.0, M.timber);
      tcol(edge - 0.04, y1, -1.2, edge + 0.04, y1 + 1.1, 1.2);
      for (const z of [-1.2, 1.2]) { railing(T(lx0, y1, z), T(lx1, y1, z), 1.0, M.timber); tcol(lx0, y1, z - 0.03, lx1, y1 + 1.1, z + 0.03); }
    }
  }
  // deck with stair opening
  for (const [x0, z0, x1, z1] of [[-2.9, -2.9, 2.9, 0], [-2.9, 1.2, 2.9, 2.9], [-2.9, 0, -1.25, 1.2], [1.2, 0, 2.9, 1.2]]) {
    box(x1 - x0, 0.14, z1 - z0, M.board, TX + (x0 + x1) / 2, TH - 0.07, TZ + (z0 + z1) / 2);
    walkRect(TX + x0, TZ + z0, TX + x1, TZ + z1, TH);
  }
  for (let k = -2.7; k <= 2.7; k += 0.9) beam(T(k, TH - 0.25, -2.95), T(k, TH - 0.25, -1.3), 0.16, M.timber);
  for (const z of [-2.9, 2.9]) { railing(T(-2.9, TH, z), T(2.9, TH, z), 1.05, M.timber); tcol(-2.9, TH, z - 0.06, 2.9, TH + 1.2, z + 0.06); }
  for (const x of [-2.9, 2.9]) { railing(T(x, TH, -2.9), T(x, TH, 2.9), 1.05, M.timber); tcol(x - 0.06, TH, -2.9, x + 0.06, TH + 1.2, 2.9); }
  for (const z of [0, 1.2]) { railing(T(-1.25, TH, z), T(1.2, TH, z), 1.0, M.timber); tcol(-1.25, TH, z - 0.02, 1.2, TH + 1.1, z + 0.02); }
  railing(T(-1.25, TH, 0), T(-1.25, TH, 1.2), 1.0, M.timber); tcol(-1.29, TH, 0, -1.21, TH + 1.1, 1.2);
  // cab: glazed on all sides, door on -Z
  function cabWall(axis, fixed, a, b, doorway) {
    const c = axis === 'x' ? TX : TZ, f = fixed + (axis === 'x' ? TZ : TX);
    const hole = doorway ? [dh(c, 1.0)] : [];
    for (const [s, e] of subtract(c + a, c + b, hole)) {
      const m = (s + e) / 2, len = e - s;
      abox(axis, len, 0.95, 0.12, M.board, m, TH + 0.475, f);
      abox(axis, len, 0.07, 0.2, M.trim, m, TH + 0.98, f);
      abox(axis, len, 1.25, 0.015, M.glass, m, TH + 1.62, f);
      for (let t = s; t <= e + 0.01; t += len / Math.max(1, Math.round(len / 0.9))) abox(axis, 0.07, 1.35, 0.11, M.frame, t, TH + 1.62, f);
      const p0 = P(axis, s, 0, f - 0.07), p1 = P(axis, e, 0, f + 0.07);
      col(p0.x, TH, p0.z, p1.x, TH + 2.4, p1.z);
    }
    abox(axis, b - a, 0.22, 0.16, M.timber, c, TH + 2.38, f);
  }
  cabWall('x', -1.9, -1.9, 1.9, true); cabWall('x', 1.9, -1.9, 1.9);
  cabWall('z', -1.9, -1.9, 1.9); cabWall('z', 1.9, -1.9, 1.9);
  makeDoor({ axis: 'x', fixed: TZ - 1.9, at: TX, w: 1.0, swing: 1, y: TH, glazed: true });
  const apex = T(0, TH + 3.9, 0);
  const eave = corners.map(([a, b]) => T(a * 2.5, TH + 2.45, b * 2.5));
  eave.forEach((p, i) => {
    const q = eave[(i + 1) % 4];
    slab([p, q, apex, apex], 0.1, M.roof, M.board);
    beam(p, apex, 0.11, M.roof, S, true);
    beam(p, q, 0.16, M.trim);
    for (let k = 1; k < 9; k++) {
      const t = k / 9, a = p.clone().lerp(q, t), s = 1 - Math.abs(2 * t - 1);
      beam(a, a.clone().lerp(apex.clone().add(q.clone().sub(p).multiplyScalar(t - 0.5)), s), 0.035, M.roof);
    }
  });
  cyl(0.22, 0.3, 0.3, M.trim, apex.x, apex.y + 0.08, apex.z);
  cyl(0.02, 0.02, 1.2, M.iron, apex.x, apex.y + 0.8, apex.z);
  add(new THREE.SphereGeometry(0.11, 12, 8), M.beacon, apex.x, apex.y + 1.45, apex.z);
  const beaconLight = light(lights.exterior, '#ff2010', 25, 18, apex.x, apex.y + 1.55, apex.z);
  // fire finder
  cyl(0.06, 0.12, 0.9, M.iron, TX, TH + 0.45, TZ - 0.6);
  cyl(0.4, 0.4, 0.05, M.steel, TX, TH + 0.93, TZ - 0.6, S, 0, 0, 0, 32);
  add(new THREE.CircleGeometry(0.36, 32), wallMap, TX, TH + 0.96, TZ - 0.6, S, -Math.PI / 2);
  beam(T(-0.4, TH + 1.02, -0.6), T(0.4, TH + 1.02, -0.6), 0.025, M.iron);
  tcol(-0.4, TH, -1.0, 0.4, TH + 1, -0.2);
  radio(TX - 1.6, TH, TZ - 1.5); lantern(TX + 1.6, TH, TZ - 1.5);
  light(lights.interior, '#ffd9a0', 7, 6, TX, TH + 2.1, TZ);

  /* ═════════ FLAGPOLE ═════════ */
  cyl(0.4, 0.45, 0.25, M.rock, 12.8, 0.12, 4.5);
  cyl(0.045, 0.085, 10, M.steel, 12.8, 5, 4.5);
  add(new THREE.SphereGeometry(0.11, 12, 8), M.yellow, 12.8, 10.08, 4.5);
  col(12.6, 0, 4.3, 13, 10, 4.7);
  const flagMat = labelMaterial(570, 300, (g, w, h) => {
    for (let i = 0; i < 13; i++) { g.fillStyle = i % 2 ? '#f4f1ea' : '#b22234'; g.fillRect(0, i * h / 13, w, h / 13 + 1); }
    g.fillStyle = '#2c2d63'; g.fillRect(0, 0, w * 0.4, h * 7 / 13);
    for (let r = 0; r < 9; r++) for (let c = 0; c < (r % 2 ? 5 : 6); c++) text(g, '★', 19 + c * 38 + (r % 2) * 19, 20 + r * 17, 18, '#fff');
  });
  flagMat.side = THREE.DoubleSide;
  const flagGeo = new THREE.PlaneGeometry(2.2, 1.16, 30, 10).translate(1.1, 0, 0);
  const flagBase = flagGeo.attributes.position.array.slice();
  const flag = add(flagGeo, flagMat, 12.87, 9.3, 4.5, root);

  /* ═════════ INFORMATION KIOSK ═════════ */
  {
    const g = new THREE.Group(); g.position.set(11.2, 0, 9.8); g.rotation.y = -0.35; S.add(g);
    for (const x of [-1, 1]) box(0.16, 2.3, 0.16, M.timber, x, 1.15, 0, g);
    box(2.0, 1.25, 0.08, M.board, 0, 1.35, 0, g);
    const face = labelMaterial(900, 560, (c, w, h) => {
      c.fillStyle = '#e9e2c8'; c.fillRect(0, 0, w, h);
      c.save(); c.translate(30, 120); mapPaint(c, 520, 410); c.restore();
      c.fillStyle = '#e9e2c8'; c.fillRect(550, 100, 350, 460);
      c.fillStyle = '#24422f'; c.fillRect(0, 0, w, 100);
      text(c, 'FOREST RANGER STATIONS', w / 2, 68, 50);
      ['TRAIL MAP', 'FIRE DANGER: MODERATE', 'PERMITS REQUIRED', 'PACK IT IN, PACK IT OUT', 'BEAR AWARE AREA']
        .forEach((s, i) => text(c, s, 725, 170 + i * 80, 27, '#33291b'));
    });
    add(new THREE.PlaneGeometry(1.88, 1.17), face, 0, 1.35, 0.05, g);
    for (const s of [-1, 1]) box(1.45, 0.07, 0.75, M.roof, s * 0.64, 2.34, 0, g, 0, 0, -s * 0.32);
    beam(V(0, 2.57, -0.4), V(0, 2.57, 0.4), 0.1, M.trim, g);
    col(10.1, 0, 9.3, 12.3, 2.4, 10.3);
  }

  /* ═════════ RANGER TRUCKS ═════════ */
  const decal = labelMaterial(512, 256, (g, w, h) => {
    g.fillStyle = '#1f5238'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#e3c46a'; g.beginPath(); g.moveTo(90, 30); g.lineTo(150, 70); g.lineTo(130, 190); g.lineTo(90, 225); g.lineTo(50, 190); g.lineTo(30, 70); g.fill();
    text(g, '🌲', 90, 150, 70, '#1f5238'); text(g, 'FOREST', 325, 115, 66); text(g, 'RANGER', 325, 190, 66);
  });
  function truck(x, z, ry, rack) {
    const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = ry; S.add(g);
    rbox(5.4, 0.5, 1.98, M.paint, 0, 0.82, 0, g, 0.14);
    rbox(1.65, 0.34, 1.94, M.paint, 1.82, 1.2, 0, g, 0.14);
    const cab = new THREE.Shape();
    cab.moveTo(-0.9, 1.05); cab.lineTo(1.2, 1.05); cab.lineTo(1.12, 1.35); cab.lineTo(0.55, 2.02);
    cab.quadraticCurveTo(0.45, 2.12, 0.25, 2.12); cab.lineTo(-0.82, 2.1); cab.quadraticCurveTo(-0.95, 2.08, -0.95, 1.95);
    add(new THREE.ExtrudeGeometry(cab, { depth: 1.76, bevelEnabled: true, bevelSize: 0.06, bevelThickness: 0.07, bevelSegments: 3 }), M.paint, 0, 0, -0.88, g);
    beam(V(1.12, 1.47, 0), V(0.63, 2.05, 0), 0.04, M.autoGlass, g).scale.set(1, 1, 40);
    for (const s of [-1, 1]) {
      for (const pts of [[[-0.82, 1.45], [-0.08, 1.45], [-0.08, 1.98], [-0.82, 1.98]], [[0.04, 1.45], [0.95, 1.45], [0.5, 1.98], [0.04, 1.98]]]) {
        const sh = new THREE.Shape(pts.map(p => new THREE.Vector2(...p)));
        add(new THREE.ShapeGeometry(sh), M.autoGlass, 0, 0, s * 0.956, g).material.side = THREE.DoubleSide;
      }
      add(new THREE.PlaneGeometry(0.7, 0.35), decal, 0.45, 1.17, s * 1.001, g, 0, s > 0 ? 0 : Math.PI);
      for (const px of [-0.05, 0.95]) box(0.012, 0.65, 0.012, M.rubber, px, 1.05, s * 0.995, g);
      for (const px of [0.15, -0.7]) box(0.18, 0.04, 0.03, M.iron, px, 1.33, s * 1.0, g);
      rbox(1.75, 0.45, 0.1, M.paint, -1.82, 1.26, s * 0.93, g);
      box(1.8, 0.05, 0.13, M.rubber, -1.82, 1.51, s * 0.93, g);
      box(2.1, 0.08, 0.28, M.iron, 0.1, 0.52, s * 0.98, g);
      beam(V(0.98, 1.42, s * 0.95), V(1.05, 1.5, s * 1.12), 0.06, M.rubber, g);
      rbox(0.14, 0.28, 0.2, M.paint, 1.05, 1.56, s * 1.18, g);
      for (const wx of [-1.75, 1.75]) {
        add(new THREE.TorusGeometry(0.3, 0.14, 12, 28), M.rubber, wx, 0.44, s * 0.93, g);
        cyl(0.24, 0.24, 0.2, M.rubber, wx, 0.44, s * 0.93, g, Math.PI / 2, 0, 0, 24);
        cyl(0.21, 0.21, 0.24, M.steel, wx, 0.44, s * 0.95, g, Math.PI / 2, 0, 0, 24);
        for (let k = 0; k < 6; k++) cyl(0.028, 0.028, 0.02, M.iron, wx + Math.cos(k * 1.047) * 0.12, 0.44 + Math.sin(k * 1.047) * 0.12, s * 1.075, g, Math.PI / 2);
        add(new THREE.TorusGeometry(0.52, 0.07, 8, 24, Math.PI), M.rubber, wx, 0.46, s * 1.0, g);
      }
      box(0.05, 0.16, 0.36, M.white, 2.7, 1.12, s * 0.7, g);
      box(0.05, 0.28, 0.14, M.red, -2.71, 1.15, s * 0.85, g);
    }
    rbox(0.1, 0.45, 1.86, M.paint, -2.65, 1.26, 0, g);
    box(1.7, 0.04, 1.75, M.iron, -1.82, 1.09, 0, g);
    box(0.05, 0.34, 0.9, M.iron, 2.71, 1.02, 0, g);
    for (let k = 0; k < 4; k++) box(0.03, 0.03, 0.86, M.steel, 2.75, 0.9 + k * 0.08, 0, g);
    for (const px of [-2.75, 2.75]) rbox(0.2, 0.22, 2.02, M.iron, px, 0.66, 0, g);
    for (const px of [-2.86, 2.86]) box(0.01, 0.13, 0.32, M.white, px, 0.66, 0, g);
    rbox(0.22, 0.09, 1.15, M.iron, 0.05, 2.22, 0, g);
    for (const s of [-0.36, 0.36]) box(0.24, 0.09, 0.38, s < 0 ? M.yellow : M.white, 0.05, 2.25, s, g);
    if (rack) {
      for (const s of [-0.9, 0.9]) {
        for (const px of [-2.5, -1.1]) box(0.07, 0.75, 0.07, M.steel, px, 1.85, s, g);
        box(3.1, 0.06, 0.06, M.steel, -1.1, 2.24, s, g);
      }
      for (let px = -2.5; px <= 0.4; px += 0.48) box(0.05, 0.05, 1.8, M.steel, px, 2.27, 0, g);
    }
    for (const d of [-1.8, 0, 1.8]) {
      const cx = x + Math.cos(ry) * d, cz = z - Math.sin(ry) * d;
      col(cx - 1.05, 0, cz - 1.05, cx + 1.05, 2.2, cz + 1.05);
    }
  }
  if (vehicles) {
    truck(-12, 10, -0.45, false);
    truck(-7.8, 12.2, -0.5, false);
    truck(5.8, 12, -2.55, true);
  }
  cone(2.6, 9); cone(3.4, 9.6); cone(-3.6, 9.2);
  barrel(-10, 3.5); barrel(-10, 2.7);
  crate(-10.1, 0, 1.6); crate(-10.1, 0.58, 1.6, 0.4);

  // split-rail fence along the kiosk side
  for (let z = -2; z < 9; z += 2.2) {
    cyl(0.09, 0.11, 1.1, M.timber, 14.5, 0.55, z);
    if (z + 2.2 < 9) for (const y of [0.45, 0.85]) beam(V(14.5, y, z), V(14.5, y, z + 2.2), 0.11, M.log, S, true);
  }
  col(14.35, 0, -2, 14.65, 1.1, 6.9);

  /* ═════════ SITE GROUND & SHRUBS ═════════ */
  if (siteGround) {
    const g = new THREE.CircleGeometry(24, 72), uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 12, uv.getY(i) * 12);
    add(g, M.gravel, 0, 0.012, 0, S, -Math.PI / 2);
    walkRect(-17, -17, 17, 17, 0.012);
  }
  const leaf = new THREE.MeshStandardMaterial({ color: '#4d6b2c', roughness: 0.95, flatShading: true });
  const tuft = new THREE.IcosahedronGeometry(1, 1);
  for (let i = 0; i < 70; i++) {
    const x = i < 35 ? rr(-9, -2) : rr(3.8, 9.8), z = i < 35 ? rr(6.4, 7) : rr(5.9, 6.6), r = rr(0.1, 0.27);
    add(tuft, leaf, x, r * 0.6, z, S, rr(0, 3), rr(0, 3)).scale.set(r, r * 0.8, r);
  }

  /* ═════════ PINE BACKDROP (instanced) ═════════ */
  if (trees) {
    const tiers = [];
    for (let i = 0; i < 11; i++) {
      const r = 2.5 * (1 - i / 12.5), c = new THREE.ConeGeometry(r, 1.7, 17, 2, true), p = c.attributes.position;
      for (let k = 0; k < p.count; k++) {
        const j = rr(0.7, 1.15);
        p.setXYZ(k, p.getX(k) * j, p.getY(k) + rr(-0.2, 0.2), p.getZ(k) * j);
      }
      c.computeVertexNormals(); c.rotateY(rr(0, 6)); c.translate(0, 4 + i * 0.85, 0); tiers.push(c);
    }
    const needles = new THREE.MeshStandardMaterial({ color: '#2f4f2a', roughness: 1, side: THREE.DoubleSide, flatShading: true });
    const N = 110;
    const crowns = new THREE.InstancedMesh(mergeGeometries(tiers), needles, N);
    const trunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.1, 0.34, 11, 9).translate(0, 5.5, 0), M.timber, N);
    const o = new THREE.Object3D(), c = new THREE.Color();
    for (let i = 0; i < N; i++) {
      const a = rr(Math.PI * 0.82, Math.PI * 2.18), d = rr(19, 38), s = rr(0.75, 1.35);
      o.position.set(Math.cos(a) * d, 0, Math.sin(a) * d); o.scale.setScalar(s); o.rotation.y = rr(0, 6); o.updateMatrix();
      crowns.setMatrixAt(i, o.matrix); trunks.setMatrixAt(i, o.matrix);
      crowns.setColorAt(i, c.setHSL(rr(0.25, 0.31), 0.25, rr(0.65, 0.95)));
    }
    crowns.castShadow = trunks.castShadow = true;
    root.add(crowns, trunks);
  }

  /* ═════════ MERGE STATIC GEOMETRY (few draw calls) ═════════ */
  function bake(group) {
    group.updateMatrixWorld(true);
    const inv = group.matrixWorld.clone().invert(), buckets = new Map(), meshes = [];
    group.traverse(m => { if (m.isMesh) meshes.push(m); });
    for (const m of meshes) {
      const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
      g.applyMatrix4(inv.clone().multiply(m.matrixWorld));
      for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
      if (!buckets.has(m.material)) buckets.set(m.material, []);
      buckets.get(m.material).push(g);
    }
    group.clear();
    for (const [mat, list] of buckets) {
      add(mergeGeometries(list, false), mat, 0, 0, 0, group);
      list.forEach(g => g.dispose());
    }
  }
  bake(S);
  doors.forEach(d => bake(d.pivot));
  pendingProps.forEach(bake);

  /* ═════════ PLACEMENT ═════════ */
  root.position.copy(position); root.rotation.y = rotationY;
  scene.add(root); root.updateMatrixWorld(true);
  colliders.forEach(b => { if (!b.isEmpty()) b.applyMatrix4(root.matrixWorld); });
  const q = root.getWorldQuaternion(new THREE.Quaternion());
  for (const p of pendingProps) { // props live directly in the scene for your carry/throw system
    p.position.applyMatrix4(root.matrixWorld); p.quaternion.premultiply(q);
    scene.add(p); pickables.push(p);
  }
  doors.forEach(d => d.box.setFromObject(d.pivot));

  /* ═════════ RUNTIME API ═════════ */
  const ray = new THREE.Raycaster(); ray.far = 3;
  const center = new THREE.Vector2();
  let night = 0, time = 0;

  function getTargetDoor(camera) {
    ray.setFromCamera(center, camera);
    for (const hit of ray.intersectObject(root, true)) {
      if (!hit.object.visible) continue;
      let o = hit.object;
      while (o && o !== root) { if (o.userData.interactive === 'door') return o; o = o.parent; }
      return null; // something solid is in the way
    }
    return null;
  }
  function interact(camera) {
    const d = getTargetDoor(camera);
    d?.userData.toggle();
    return !!d;
  }
  function setTimeOfDay(hour) {
    const day = THREE.MathUtils.clamp(Math.sin((hour - 6) / 12 * Math.PI) * 2.5, 0, 1);
    night = 1 - day;
    lights.interior.forEach(l => l.intensity = l.userData.base * (0.35 + 0.65 * night));
    lights.exterior.forEach(l => l.intensity = l.userData.base * night);
    M.lamp.emissiveIntensity = 0.3 + 2.2 * night;
    M.screen.emissiveIntensity = 0.6 + 0.6 * night;
  }
  function update(dt) {
    time += dt;
    for (const d of doors) {
      const target = d.open ? 1 : 0;
      if (d.t === target && !d.dirty) continue;
      d.t = THREE.MathUtils.clamp(d.t + Math.sign(target - d.t) * dt * 1.8, 0, 1);
      d.pivot.rotation.y = d.base + d.swing * 1.65 * THREE.MathUtils.smootherstep(d.t, 0, 1);
      d.box.makeEmpty(); // no collision mid-swing, so nobody gets trapped
      if (d.t === target) { d.pivot.updateMatrixWorld(true); d.box.setFromObject(d.pivot); d.dirty = false; }
    }
    const p = flagGeo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = flagBase[i * 3];
      p.setZ(i, Math.sin(x * 3.2 - time * 5) * 0.11 * x);
      p.setY(i, flagBase[i * 3 + 1] - x * x * 0.05);
    }
    p.needsUpdate = true; flagGeo.computeVertexNormals();
    fireLight.intensity = fireLight.userData.base * (0.8 + 0.2 * Math.sin(time * 11) * Math.sin(time * 7.3));
    const blink = Math.sin(time * 3.5) > 0.6 ? night : 0;
    M.beacon.emissiveIntensity = blink * 4;
    beaconLight.intensity = blink * beaconLight.userData.base;
  }
  setTimeOfDay(13);

  return {
    group: root, colliders, walkables, doors: doors.map(d => d.pivot), pickables, lights,
    update, interact, getTargetDoor, setTimeOfDay,
    spawn: root.localToWorld(new THREE.Vector3(1, 0, 17))
  };
}