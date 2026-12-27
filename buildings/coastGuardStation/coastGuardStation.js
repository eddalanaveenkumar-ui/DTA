import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/*
  AXES:  +Z = waterfront (photo camera side), +X = right, Y = up.
  ORIGIN (0,0,0) = pier deck / ground level. Water surface is at y = -2.2.
*/

// ───────────────────────── PROCEDURAL PBR TEXTURES ─────────────────────────
let seed = 1337;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const R = (a, b) => a + rnd() * (b - a);

function canvas(w, h = w) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return [c, c.getContext('2d', { willReadFrequently: true })];
}

function speckle(g, S, n, alpha, size = 2) {
  for (let i = 0; i < n; i++) {
    const v = rnd() > 0.5 ? 255 : 0;
    g.fillStyle = `rgba(${v},${v},${v},${rnd() * alpha})`;
    g.fillRect(rnd() * S, rnd() * S, R(1, size), R(1, size));
  }
}

function normalFromHeight(src, strength) {
  const S = src.width;
  const h = src.getContext('2d').getImageData(0, 0, S, S).data;
  const [c, g] = canvas(S);
  const out = g.createImageData(S, S);
  const H = (x, y) => h[(((y + S) % S) * S + ((x + S) % S)) * 4] / 255;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const nx = -(H(x + 1, y) - H(x - 1, y)) * strength;
    const ny = (H(x, y + 1) - H(x, y - 1)) * strength;
    const l = Math.hypot(nx, ny, 1), i = (y * S + x) * 4;
    out.data[i] = (nx / l * 0.5 + 0.5) * 255;
    out.data[i + 1] = (ny / l * 0.5 + 0.5) * 255;
    out.data[i + 2] = (1 / l * 0.5 + 0.5) * 255;
    out.data[i + 3] = 255;
  }
  g.putImageData(out, 0, 0);
  return c;
}

/** draw(color, height, rough, metal, size). `meters` = world size of one tile. */
function pbr(S, meters, draw, { rough = 0.8, metal = 0, strength = 3 } = {}) {
  const [cc, c] = canvas(S), [hc, h] = canvas(S), [rc, r] = canvas(S), [mc, m] = canvas(S);
  const gray = v => `rgb(${v * 255},${v * 255},${v * 255})`;
  h.fillStyle = gray(0.5); h.fillRect(0, 0, S, S);
  r.fillStyle = gray(rough); r.fillRect(0, 0, S, S);
  m.fillStyle = gray(metal); m.fillRect(0, 0, S, S);
  draw(c, h, r, m, S);
  const tex = (cv, srgb) => {
    const t = new THREE.CanvasTexture(cv);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(1 / meters, 1 / meters);
    t.anisotropy = 8;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  return new THREE.MeshStandardMaterial({
    map: tex(cc, true), normalMap: tex(normalFromHeight(hc, strength)),
    roughnessMap: tex(rc), metalnessMap: tex(mc), roughness: 1, metalness: 1
  });
}

function sidingTex(base) {
  return pbr(1024, 2, (c, h, r, m, S) => {
    c.fillStyle = base; c.fillRect(0, 0, S, S);
    const n = 12, bh = S / n;
    for (let i = 0; i < n; i++) {
      const y = i * bh;
      const g = h.createLinearGradient(0, y, 0, y + bh);
      g.addColorStop(0, '#444'); g.addColorStop(1, '#ddd');
      h.fillStyle = g; h.fillRect(0, y, S, bh);
      c.fillStyle = `rgba(80,95,110,${R(0, 0.05)})`; c.fillRect(0, y, S, bh);
      c.fillStyle = 'rgba(40,50,60,.28)'; c.fillRect(0, y, S, 4);
      const jx = rnd() * S;
      c.fillRect(jx, y, 2, bh);
    }
    for (let i = 0; i < 90; i++) {           // salt / rain streaks
      c.fillStyle = `rgba(110,100,80,${R(0.01, 0.05)})`;
      c.fillRect(rnd() * S, rnd() * S, R(2, 7), R(30, 180));
    }
    speckle(c, S, 9000, 0.07); speckle(h, S, 5000, 0.08);
  }, { rough: 0.72, strength: 2.5 });
}

function seamRoofTex() {
  return pbr(1024, 2, (c, h, r, m, S) => {
    c.fillStyle = '#48637e'; c.fillRect(0, 0, S, S);
    for (let i = 0; i < 40; i++) {
      c.fillStyle = `rgba(${rnd() > 0.5 ? '190,205,215' : '20,30,45'},${R(0.02, 0.08)})`;
      c.fillRect(rnd() * S, rnd() * S, R(30, 200), R(60, 300));
    }
    for (let x = 0; x < S; x += S / 5) {
      c.fillStyle = 'rgba(200,215,230,.35)'; c.fillRect(x, 0, 5, S);
      c.fillStyle = 'rgba(0,0,0,.3)'; c.fillRect(x + 5, 0, 6, S);
      h.fillStyle = '#fff'; h.fillRect(x, 0, 10, S);
    }
    speckle(c, S, 7000, 0.1); speckle(r, S, 4000, 0.25, 6);
  }, { rough: 0.48, metal: 0.45, strength: 4 });
}

function plankTex(base, meters, n = 8) {
  return pbr(1024, meters, (c, h, r, m, S) => {
    const w = S / n;
    for (let i = 0; i < n; i++) {
      const x = i * w;
      c.fillStyle = base; c.fillRect(x, 0, w, S);
      c.fillStyle = `rgba(${rnd() > 0.5 ? '255,240,210' : '30,20,10'},${R(0.03, 0.2)})`;
      c.fillRect(x, 0, w, S);
      for (let k = 0; k < 70; k++) {
        c.fillStyle = `rgba(45,30,18,${R(0.05, 0.22)})`;
        const gx = x + rnd() * w, gy = rnd() * S, gl = R(40, 260);
        c.fillRect(gx, gy, R(1, 3), gl);
        h.fillStyle = '#666'; h.fillRect(gx, gy, 2, gl);
      }
      c.fillStyle = '#2b2118'; c.fillRect(x, 0, 5, S);
      h.fillStyle = '#000'; h.fillRect(x, 0, 6, S);
      const jy = rnd() * S;
      c.fillRect(x, jy, w, 4); h.fillRect(x, jy, w, 5);
      for (const dx of [w * 0.2, w * 0.8]) {
        c.fillStyle = '#342a22';
        c.beginPath(); c.arc(x + dx, (jy + 18) % S, 5, 0, 7); c.fill();
      }
    }
    speckle(c, S, 12000, 0.12);
  }, { rough: 0.86, strength: 3 });
}

function tileTex(base, grout, meters, n, rough) {
  return pbr(512, meters, (c, h, r, m, S) => {
    c.fillStyle = base; c.fillRect(0, 0, S, S);
    speckle(c, S, 9000, 0.14, 3);
    for (let i = 0; i < n; i++) {
      const p = i * S / n;
      c.fillStyle = grout; c.fillRect(p, 0, 3, S); c.fillRect(0, p, S, 3);
      h.fillStyle = '#111'; h.fillRect(p, 0, 3, S); h.fillRect(0, p, S, 3);
    }
    speckle(r, S, 1500, 0.3, 14);
  }, { rough, strength: 2 });
}

function plasterTex(base, rough = 0.9) {
  return pbr(512, 2, (c, h, r, m, S) => {
    c.fillStyle = base; c.fillRect(0, 0, S, S);
    speckle(c, S, 6000, 0.05); speckle(h, S, 16000, 0.2, 3);
  }, { rough, strength: 1.5 });
}

function labelTex(w, h, draw) {
  const [c, g] = canvas(w, h);
  draw(g, w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

function textMat(text, w, h, bg, fg) {
  const map = labelTex(w, h, g => {
    if (bg) { g.fillStyle = bg; g.fillRect(0, 0, w, h); }
    g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = `bold ${h * 0.68}px Arial`;
    g.fillText(text, w / 2, h / 2 + 2, w * 0.95);
  });
  return new THREE.MeshStandardMaterial({ map, transparent: !bg, roughness: 0.55, polygonOffset: true, polygonOffsetFactor: -2 });
}

function buildMaterials() {
  seed = 1337;
  const std = (color, roughness = 0.7, metalness = 0, extra = {}) =>
    new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });
  const screen = labelTex(256, 160, (g, w, h) => {
    g.fillStyle = '#04131f'; g.fillRect(0, 0, w, h);
    g.strokeStyle = '#2fe0a0';
    for (let i = 1; i < 5; i++) { g.beginPath(); g.arc(80, 80, i * 17, 0, 7); g.stroke(); }
    g.beginPath(); g.moveTo(80, 80); g.lineTo(135, 42); g.stroke();
    g.fillStyle = '#9fffd0';
    for (let i = 0; i < 14; i++) g.fillRect(R(30, 130), R(30, 130), 3, 3);
    g.font = '10px monospace';
    for (let i = 0; i < 11; i++) g.fillText(`VHF ${16 + i}  ${(R(100, 999) | 0)}°`, 170, 18 + i * 12);
  });
  const chart = labelTex(512, 320, (g, w, h) => {
    g.fillStyle = '#bcd9e4'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#e6d9ab'; g.beginPath(); g.moveTo(0, 0);
    for (let x = 0; x <= w; x += 32) g.lineTo(x, 70 + R(-35, 45));
    g.lineTo(w, 0); g.fill();
    g.strokeStyle = 'rgba(30,60,90,.3)';
    for (let x = 0; x < w; x += 64) g.strokeRect(x, 0, 64, h);
    for (let y = 0; y < h; y += 64) g.strokeRect(0, y, w, 64);
    g.fillStyle = '#234'; g.font = '11px serif';
    for (let i = 0; i < 90; i++) g.fillText(String(R(3, 40) | 0), rnd() * w, R(130, h));
  });
  return {
    siding: sidingTex('#e9e9e4'),
    roof: seamRoofTex(),
    trim: std(0xf4f4ef, 0.55),
    trimBlue: std(0x2b4f7a, 0.55, 0.15),
    drywall: plasterTex('#d9d8d0'),
    ceiling: tileTex('#e4e3dc', '#b9b8b0', 2.4, 4, 0.92),
    lino: tileTex('#8c9799', '#687274', 2, 4, 0.45),
    concrete: tileTex('#9a988f', '#77756d', 4, 2, 0.82),
    deck: plankTex('#8d7860', 2.4, 10),
    dock: plankTex('#a39b8c', 1.8),
    wood: plankTex('#9a6b3f', 1.2, 5),
    piling: plankTex('#54422f', 1, 6),
    glass: new THREE.MeshPhysicalMaterial({ color: 0x8fb6c8, roughness: 0.04, metalness: 0.1, transparent: true, opacity: 0.26, depthWrite: false, side: THREE.DoubleSide }),
    steel: std(0x8d969c, 0.35, 0.85),
    dark: std(0x222a30, 0.55, 0.5),
    rubber: std(0x151515, 0.92),
    white: std(0xeef0ee, 0.3, 0.1, { side: THREE.DoubleSide }),
    red: std(0xb41f1c, 0.35, 0.25),
    orange: std(0xe4581b, 0.5, 0.05, { side: THREE.DoubleSide }),
    blue: std(0x214d86, 0.5, 0.2),
    yellow: std(0xe0b62c, 0.5, 0.1),
    olive: std(0x55604a, 0.8),
    mattress: std(0x394d68, 0.95),
    foliage: std(0x3f5f35, 0.95, 0, { flatShading: true }),
    screen: new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xffffff, emissiveMap: screen, emissiveIntensity: 1.1 }),
    chart: new THREE.MeshStandardMaterial({ map: chart, roughness: 0.85 }),
    lampIn: std(0xffffff, 0.4, 0, { emissive: 0xfff1d6, emissiveIntensity: 1 }),
    lampOut: std(0xfff4dd, 0.4, 0, { emissive: 0xffd28a, emissiveIntensity: 0.1 }),
    beacon: std(0xff3020, 0.3, 0, { emissive: 0xff1500, emissiveIntensity: 1 })
  };
}

// ───────────────────────────── GEOMETRY HELPERS ────────────────────────────
const V = (x, y, z) => new THREE.Vector3(x, y, z);

/** World-space box UVs (in metres) so textures line up across wall segments. */
function metricUV(geo) {
  const p = geo.attributes.position, n = geo.attributes.normal, uv = geo.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
    if (ay >= ax && ay >= az) uv.setXY(i, p.getX(i), p.getZ(i));
    else if (ax >= az) uv.setXY(i, p.getZ(i), p.getY(i));
    else uv.setXY(i, p.getX(i), p.getY(i));
  }
  return geo;
}
function gBox(w, h, d, x = 0, y = 0, z = 0, r = 0) {
  const g = r ? new RoundedBoxGeometry(w, h, d, 2, Math.min(r, Math.min(w, h, d) * 0.45))
              : new THREE.BoxGeometry(w, h, d);
  return g.translate(x, y, z);
}
const gCyl = (rt, rb, h, x = 0, y = 0, z = 0, seg = 16) =>
  new THREE.CylinderGeometry(rt, rb, h, seg).translate(x, y, z);

/** Thick quad (roof planes, ramps). Corners go around the top face. */
function gSlab(corners, t) {
  let [a, b, c, d] = corners.map(p => V(...p));
  if (b.clone().sub(a).cross(d.clone().sub(a)).y < 0) [a, b, c, d] = [b, a, d, c];
  const dn = v => v.clone().add(V(0, -t, 0));
  const [e, f, g, h] = [a, b, c, d].map(dn);
  const pos = [], uv = [];
  const quad = (p, q, r, s) => {
    const U = q.distanceTo(p), W = s.distanceTo(p);
    [[p, 0, 0], [q, U, 0], [r, U, W], [p, 0, 0], [r, U, W], [s, 0, W]]
      .forEach(([v, u, w]) => { pos.push(v.x, v.y, v.z); uv.push(u, w); });
  };
  quad(a, b, c, d); quad(h, g, f, e);
  quad(a, e, f, b); quad(b, f, g, c); quad(c, g, h, d); quad(d, h, e, a);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.computeVertexNormals();
  return geo;
}

// ═════════════════════════════ MAIN FACTORY ════════════════════════════════
export function createBuilding(scene, materials = {}, options = {}) {
  const { position = V(0, 0, 0), rotationY = 0, site = true, marina = true } = options;
  const M = { ...buildMaterials(), ...materials };

  const root = new THREE.Group(); root.name = 'CoastGuardStation';
  root.position.copy(position); root.rotation.y = rotationY;
  scene.add(root);
  root.updateMatrixWorld(true);

  const stat = new THREE.Group(), walk = new THREE.Group(), dyn = new THREE.Group();
  const interiorLights = new THREE.Group(), exteriorLights = new THREE.Group();
  root.add(stat, walk, dyn, interiorLights, exteriorLights);

  const colliders = [], walkables = [], doors = [], pickables = [], updaters = [];
  const proxyMat = new THREE.MeshBasicMaterial({ visible: false, side: THREE.DoubleSide });

  // ── primitives ──
  function add(geo, mat, parent = stat) {
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = !mat.transparent; m.receiveShadow = true;
    parent.add(m);
    return m;
  }
  const box = (w, h, d, x, y, z, mat, r = 0, parent = stat) => add(metricUV(gBox(w, h, d, x, y, z, r)), mat, parent);
  const cyl = (rt, rb, h, x, y, z, mat, seg = 16, parent = stat) => add(gCyl(rt, rb, h, x, y, z, seg), mat, parent);
  function beam(a, b, r, mat, parent = stat) {
    const A = V(...a), B = V(...b), d = B.clone().sub(A);
    const g = new THREE.CylinderGeometry(r, r, d.length(), 8);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), d.normalize()));
    g.translate(...A.add(B).multiplyScalar(0.5).toArray());
    return add(g, mat, parent);
  }
  function solid(x0, y0, z0, x1, y1, z1) {
    const b = new THREE.Box3(V(x0, y0, z0), V(x1, y1, z1)).applyMatrix4(root.matrixWorld);
    colliders.push(b);
    return b;
  }
  const block = (w, h, d, x, y, z, mat, r = 0.02) => {   // visible + collidable
    box(w, h, d, x, y, z, mat, r);
    solid(x - w / 2, y - h / 2, z - d / 2, x + w / 2, y + h / 2, z + d / 2);
  };
  function floorProxy(x0, x1, z0, z1, y) {
    const m = add(gBox(x1 - x0, 0.04, z1 - z0, (x0 + x1) / 2, y - 0.02, (z0 + z1) / 2), proxyMat, walk);
    m.castShadow = false; walkables.push(m);
  }
  function rampProxy(corners) {
    const m = add(gSlab(corners, 0.02), proxyMat, walk);
    m.castShadow = false; walkables.push(m);
  }
  function railing(x0, z0, x1, z1, y, collide = true, mat = M.trim) {
    const len = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.ceil(len / 1.4));
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      cyl(0.035, 0.035, 1.05, x0 + (x1 - x0) * t, y + 0.52, z0 + (z1 - z0) * t, mat, 8);
    }
    for (const h of [0.4, 0.73, 1.06]) beam([x0, y + h, z0], [x1, y + h, z1], h > 1 ? 0.045 : 0.022, mat);
    if (collide) solid(Math.min(x0, x1) - 0.05, y, Math.min(z0, z1) - 0.05, Math.max(x0, x1) + 0.05, y + 1.1, Math.max(z0, z1) + 0.05);
  }

  // ── walls with real openings, recessed windows and trim ──
  const T = 0.2;
  function wall({ axis, at, out, from, to, y0, y1, openings = [], ext = M.siding, int = M.drywall }) {
    const piece = (a, b, lo, hi) => {
      if (b - a < 0.01 || hi - lo < 0.01) return;
      const c = (a + b) / 2, y = (lo + hi) / 2;
      [[at - out * T / 4, ext], [at - out * 3 * T / 4, int]].forEach(([p, mat]) => {
        if (axis === 'x') box(b - a, hi - lo, T / 2, c, y, p, mat);
        else box(T / 2, hi - lo, b - a, p, y, c, mat);
      });
      const p0 = Math.min(at, at - out * T), p1 = Math.max(at, at - out * T);
      if (axis === 'x') solid(a, lo, p0, b, hi, p1); else solid(p0, lo, a, p1, hi, b);
    };
    let cur = from;
    [...openings].sort((a, b) => a.c - b.c).forEach(o => {
      const a = o.c - o.w / 2, b = o.c + o.w / 2, lo = y0 + (o.sill || 0), hi = lo + o.h;
      piece(cur, a, y0, y1); piece(a, b, y0, lo); piece(a, b, hi, y1);
      cur = b;
      const mid = at - out * T / 2;
      // helper: u = along wall, p = across wall
      const put = (du, dy, dp, u, y, p, mat, r = 0.012) =>
        axis === 'x' ? box(du, dy, dp, u, y, p, mat, r) : box(dp, dy, du, p, y, u, mat, r);
      for (const u of [a, b]) put(0.09, o.h + 0.09, T + 0.07, u, (lo + hi) / 2, mid, M.trim);
      put(o.w + 0.2, 0.1, T + 0.09, o.c, hi + 0.02, mid, M.trim);
      if (o.window) {
        put(o.w + 0.26, 0.08, T + 0.18, o.c, lo, mid + out * 0.03, M.trim, 0.02);
        put(o.w, o.h, 0.012, o.c, (lo + hi) / 2, mid, M.glass, 0);
        put(o.w, 0.05, 0.06, o.c, lo + o.h * 0.55, mid, M.trim);
        const cols = Math.max(2, Math.round(o.w / 0.7));
        for (let i = 1; i < cols; i++) put(0.045, o.h, 0.055, a + o.w * i / cols, (lo + hi) / 2, mid, M.trim);
        put(o.w + 0.3, 0.07, 0.12, o.c, hi + 0.11, at + out * 0.04, M.trimBlue);
        if (axis === 'x') solid(a, lo, mid - 0.06, b, hi, mid + 0.06);
        else solid(mid - 0.06, lo, a, mid + 0.06, hi, b);
      }
    });
    piece(cur, to, y0, y1);
  }
  const win = (c, sill = 0.95, w = 1.1, h = 1.45) => ({ c, sill, w, h, window: true });
  const gap = (c, w = 1.1, h = 2.4) => ({ c, w, h });

  // ── hinged doors ──
  function hingedDoor({ axis, at, c, y, w = 1.1, h = 2.4, hinge = -1, swing = -1, glazed = true, mat = M.trimBlue }) {
    const base = new THREE.Group(), pivot = new THREE.Group();
    base.position.set(axis === 'x' ? c : at, y, axis === 'x' ? at : c);
    if (axis === 'z') base.rotation.y = -Math.PI / 2;
    const sw = axis === 'z' ? -swing : swing;
    pivot.position.x = hinge * w / 2;
    base.add(pivot); dyn.add(base);
    const cx = -hinge * w / 2, lw = w - 0.08;
    if (glazed) {
      box(lw, 1.15, 0.07, cx, 0.6, 0, mat, 0.015, pivot);
      box(lw, 0.2, 0.07, cx, h - 0.13, 0, mat, 0.015, pivot);
      for (const s of [-1, 1]) box(0.14, h - 1.35, 0.07, cx + s * (lw / 2 - 0.07), (h - 1.35) / 2 + 1.16, 0, mat, 0.012, pivot);
      box(lw - 0.26, h - 1.4, 0.015, cx, (h - 1.35) / 2 + 1.16, 0, M.glass, 0, pivot);
    } else box(lw, h - 0.06, 0.06, cx, h / 2, 0, mat, 0.015, pivot);
    box(lw - 0.2, 0.3, 0.085, cx, 0.25, 0, M.steel, 0.01, pivot);
    for (const s of [-1, 1]) add(gBox(0.16, 0.035, 0.035, -hinge * (w - 0.24), 1.05, s * 0.09, 0.012), M.steel, pivot);
    base.updateMatrixWorld(true);
    const closed = new THREE.Box3(V(-w / 2, 0, -0.07), V(w / 2, h, 0.07)).applyMatrix4(base.matrixWorld);
    const col = closed.clone(); colliders.push(col);
    registerDoor(pivot, col, closed, t => { pivot.rotation.y = hinge * sw * 1.65 * t; });
  }

  // ── sectional overhead bay doors (panels ride up and back along the ceiling) ──
  function bayDoor(c, z, w, h) {
    const g = new THREE.Group(); g.position.set(c, 0, z); dyn.add(g);
    const n = 5, ph = h / n, panels = [];
    for (let i = 0; i < n; i++) {
      const p = new THREE.Group(); g.add(p); panels.push(p);
      box(w - 0.08, ph - 0.015, 0.07, 0, 0, 0, M.white, 0.02, p);
      for (let k = 0; k < 4; k++) {
        const x = -w / 2 + w / 8 + k * w / 4;
        if (i === 3) {
          box(w / 4 - 0.22, ph - 0.18, 0.09, x, 0, 0, M.dark, 0.02, p);
          box(w / 4 - 0.3, ph - 0.26, 0.11, x, 0, 0, M.glass, 0, p);
        } else box(w / 4 - 0.16, ph - 0.2, 0.095, x, 0, 0, M.trim, 0.025, p);
      }
      if (i === 0) add(gBox(0.4, 0.04, 0.06, 0, 0, 0.08, 0.015), M.dark, p);
    }
    for (const s of [-1, 1]) {
      box(0.07, h, 0.07, c + s * (w / 2 - 0.02), h / 2, z - 0.1, M.steel);
      box(0.07, 0.07, h, c + s * (w / 2 - 0.02), h + 0.06, z - h / 2 - 0.1, M.steel);
    }
    const closed = new THREE.Box3(V(c - w / 2, 0, z - 0.08), V(c + w / 2, h, z + 0.08)).applyMatrix4(root.matrixWorld);
    const col = closed.clone(); colliders.push(col);
    registerDoor(g, col, closed, t => panels.forEach((p, i) => {
      const s = (i + 0.5) * ph + t * (h - 0.15), turn = THREE.MathUtils.clamp((s - h + 0.25) / 0.5, 0, 1);
      p.position.set(0, Math.min(s, h + 0.05), -Math.max(0, s - h) - turn * 0.1);
      p.rotation.x = -turn * Math.PI / 2;
    }));
  }

  function registerDoor(group, col, closed, apply) {
    const door = {
      group, open: false, t: 0,
      toggle() { this.open = !this.open; },
      update(dt) {
        this.t = THREE.MathUtils.clamp(this.t + (this.open ? dt : -dt) * 1.4, 0, 1);
        apply(this.t * this.t * (3 - 2 * this.t));
        if (this.t > 0.6) col.makeEmpty(); else col.copy(closed);
      }
    };
    group.traverse(o => { o.userData.interactive = 'door'; o.userData.door = door; });
    door.update(0); doors.push(door);
  }

  // ── pickable props: ONE mesh each, parented to the scene in world space ──
  function prop(name, parts, x, y, z, ry = 0, mass = 5) {
    const geos = parts.map(([g]) => (g.index ? g.toNonIndexed() : g));
    const m = new THREE.Mesh(mergeGeometries(geos, true), parts.map(p => p[1]));
    m.name = name; m.castShadow = m.receiveShadow = true;
    m.position.set(x, y, z).applyMatrix4(root.matrixWorld);
    m.rotation.y = ry + rotationY;
    m.userData = { pickable: true, mass };
    scene.add(m); pickables.push(m);
    return m;
  }
  const chair = (x, y, z, ry) => prop('chair', [
    [gBox(0.48, 0.08, 0.48, 0, 0.48, 0, 0.03), M.mattress],
    [gBox(0.46, 0.5, 0.07, 0, 0.82, -0.22, 0.03), M.mattress],
    ...[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([a, b]) => [gCyl(0.022, 0.022, 0.46, a * 0.2, 0.23, b * 0.2, 8), M.steel])
  ], x, y, z, ry, 6);
  const crate = (x, y, z, ry = 0, s = 0.55) => prop('crate', [
    [metricUV(gBox(s, s, s, 0, s / 2, 0, 0.02)), M.wood],
    [gBox(s + 0.03, 0.06, s + 0.03, 0, 0.07, 0), M.dark],
    [gBox(s + 0.03, 0.06, s + 0.03, 0, s - 0.07, 0), M.dark]
  ], x, y, z, ry, 12);
  const barrel = (x, y, z, mat = M.blue) => prop('barrel', [
    [gCyl(0.3, 0.3, 0.9, 0, 0.45, 0, 20), mat],
    ...[0.04, 0.3, 0.62, 0.88].map(h => [gCyl(0.318, 0.318, 0.04, 0, h, 0, 20), M.steel])
  ], x, y, z, 0, 25);
  const cone = (x, y, z) => prop('cone', [
    [gBox(0.42, 0.04, 0.42, 0, 0.02, 0, 0.015), M.rubber],
    [gCyl(0.035, 0.15, 0.68, 0, 0.38, 0), M.orange],
    [gCyl(0.073, 0.095, 0.13, 0, 0.42, 0), M.white]
  ], x, y, z, 0, 2);
  const extinguisher = (x, y, z) => prop('extinguisher', [
    [gCyl(0.11, 0.11, 0.48, 0, 0.24, 0), M.red],
    [gCyl(0.04, 0.09, 0.08, 0, 0.52, 0), M.red],
    [gBox(0.16, 0.05, 0.05, 0.04, 0.59, 0), M.dark]
  ], x, y, z, 0, 7);
  const toolbox = (x, y, z, ry = 0) => prop('toolbox', [
    [gBox(0.55, 0.22, 0.26, 0, 0.11, 0, 0.03), M.red],
    [gBox(0.57, 0.07, 0.28, 0, 0.26, 0, 0.02), M.dark],
    [new THREE.TorusGeometry(0.11, 0.018, 8, 20, Math.PI).translate(0, 0.29, 0), M.steel]
  ], x, y, z, ry, 8);
  const jerry = (x, y, z, ry = 0) => prop('jerrycan', [
    [gBox(0.34, 0.45, 0.17, 0, 0.225, 0, 0.05), M.red],
    [gBox(0.2, 0.05, 0.05, -0.02, 0.49, 0, 0.015), M.red],
    [gCyl(0.03, 0.03, 0.08, 0.12, 0.49, 0), M.dark]
  ], x, y, z, ry, 10);
  const lifeRing = (x, y, z, ry = 0) => prop('lifeRing', [
    [new THREE.TorusGeometry(0.3, 0.075, 12, 32), M.orange],
    ...[0, 1, 2, 3].map(i => [new THREE.TorusGeometry(0.3, 0.082, 12, 4, 0.3).rotateZ(i * Math.PI / 2 + 0.63), M.white])
  ], x, y, z, ry, 3);

  // ═══════════════════════ MAIN BUILDING SHELL ═══════════════════════
  const X0 = -6, X1 = 14, Z0 = -10, Z1 = 0, F = 3.4, TOP = 6.8;

  // Ground floor
  wall({ axis: 'x', at: Z1, out: 1, from: X0, to: X1, y0: 0, y1: F,
    openings: [gap(-3.6, 1.2), win(-1.5), win(0.3), gap(4.9, 3.5, 2.85), gap(10, 3.5, 2.85), win(13, 0.95, 0.8)] });
  wall({ axis: 'x', at: Z0, out: -1, from: X0, to: X1, y0: 0, y1: F, openings: [win(-3.5), gap(0), win(4.5), win(8), win(11.5)] });
  wall({ axis: 'z', at: X1, out: 1, from: Z0 + T, to: Z1 - T, y0: 0, y1: F, openings: [gap(-8), win(-5), win(-2.5)] });
  wall({ axis: 'z', at: X0, out: -1, from: Z0 + T, to: Z1 - T, y0: 0, y1: F, openings: [win(-8.3), gap(-4, 1.05)] });
  // Upper floor
  wall({ axis: 'x', at: Z1, out: 1, from: X0, to: X1, y0: F, y1: TOP,
    openings: [-4.4, -2.2, 0, 2.2, 4.4, 6.6, 9, 10.6, 12.2].map(x => win(x, 0.95, 1.05)) });
  wall({ axis: 'x', at: Z0, out: -1, from: X0, to: X1, y0: F, y1: TOP, openings: [-3.5, 0, 4, 8, 11.5].map(x => win(x)) });
  wall({ axis: 'z', at: X1, out: 1, from: Z0 + T, to: Z1 - T, y0: F, y1: TOP, openings: [win(-7), win(-3)] });
  wall({ axis: 'z', at: X0, out: -1, from: Z0 + T, to: Z1 - T, y0: F, y1: TOP, openings: [win(-8.3), gap(-4, 1.05)] });

  hingedDoor({ axis: 'x', at: -0.1, c: -3.6, y: 0, w: 1.2 });
  hingedDoor({ axis: 'x', at: -9.9, c: 0, y: 0, swing: 1, hinge: 1 });
  hingedDoor({ axis: 'z', at: 13.9, c: -8, y: 0, swing: -1 });
  hingedDoor({ axis: 'z', at: -5.9, c: -4, y: 0, w: 1.05, swing: 1, glazed: false });
  hingedDoor({ axis: 'z', at: -5.9, c: -4, y: F, w: 1.05, swing: 1, glazed: false });
  bayDoor(4.9, -0.1, 3.5, 2.85);
  bayDoor(10, -0.1, 3.5, 2.85);

  // Interior partitions
  wall({ axis: 'z', at: 2.1, out: 1, from: Z0 + T, to: -T, y0: 0, y1: F - 0.15, openings: [gap(-5)], ext: M.drywall });
  hingedDoor({ axis: 'z', at: 2, c: -5, y: 0, swing: -1, glazed: false, mat: M.wood });
  wall({ axis: 'z', at: 5.1, out: 1, from: Z0 + T, to: -T, y0: F, y1: TOP, openings: [gap(-5)], ext: M.drywall });
  hingedDoor({ axis: 'z', at: 5, c: -5, y: F, swing: 1, glazed: false, mat: M.wood });

  // Floors & ceilings
  box(7.8, 0.03, 9.6, -1.9, 0.008, -5, M.lino);
  box(11.8, 0.03, 9.6, 7.9, 0.008, -5, M.concrete);
  floorProxy(X0, X1, Z0, Z1, 0.02);
  box(19.8, 0.14, 9.6, 3.9, F - 0.09, -5, M.ceiling);
  box(19.8, 0.03, 9.6, 3.9, F - 0.008, -5, M.lino);
  box(0.2, 0.03, 1.05, -5.9, F - 0.008, -4, M.steel);
  floorProxy(X0, X1 - T, Z0 + T, Z1 - T, F);
  box(19.7, 0.1, 9.7, 3.9, TOP - 0.05, -5, M.ceiling);

  // Foundation, corner boards, belt course
  for (const [w, d, x, z] of [[20, 0.06, 4, Z0 - 0.02], [0.06, 10, X1 + 0.02, -5]]) box(w, 0.35, d, x, 0.17, z, M.concrete);
  for (const x of [-4.9, -1.1, 2.3, 7.45, 12.9]) box(x === -4.9 ? 1.3 : x === 2.3 ? 1.6 : x === -1.1 ? 3.9 : x === 7.45 ? 1.5 : 2.2, 0.3, 0.05, x, 0.15, 0.03, M.concrete);
  for (const x of [X0, X1]) for (const z of [Z0, Z1]) box(0.24, TOP, 0.24, x, TOP / 2, z, M.trim, 0.03);
  box(20.2, 0.16, 0.1, 4, F - 0.25, Z0 - 0.04, M.trim, 0.02);
  box(20.2, 0.12, 0.14, 4, F - 0.4, 0.05, M.trim, 0.02);
  box(20.2, 0.12, 0.14, 4, F + 0.55, 0.05, M.trim, 0.02);

  // Station sign
  add(new THREE.PlaneGeometry(14.5, 0.78).translate(3.6, F + 0.08, 0.035),
    textMat('UNITED STATES COAST GUARD STATION', 2048, 112, '#1d4673', '#ffffff'));
  // Racing stripes beside entry
  [[M.red, -5.25, 0.42], [M.white, -4.93, 0.08], [M.blue, -4.73, 0.16]].forEach(([mat, x, w]) =>
    add(gBox(w, 2.3, 0.02).rotateZ(-0.35).translate(x, 1.55, 0.02), mat));

  // ── ROOF ──
  const EY = 6.75, RY = 9.65, RX0 = X0, RX1 = X1 + 0.45;
  add(gSlab([[RX0, EY, 0.5], [RX1, EY, 0.5], [RX1, RY, -5], [RX0, RY, -5]], 0.16), M.roof);
  add(gSlab([[RX0, RY, -5], [RX1, RY, -5], [RX1, EY, -10.5], [RX0, EY, -10.5]], 0.16), M.roof);
  box(RX1 - RX0, 0.14, 0.36, (RX0 + RX1) / 2, RY + 0.02, -5, M.trimBlue, 0.05);
  const tri = new THREE.Shape([[-10, TOP], [0, TOP], [0, 6.87], [-5, 9.5], [-10, 6.87]].map(p => new THREE.Vector2(...p)));
  for (const x of [X1, X0 + T]) add(new THREE.ExtrudeGeometry(tri, { depth: T, bevelEnabled: false }).rotateY(-Math.PI / 2).translate(x, 0, 0), M.siding);
  for (const [z, s] of [[0.52, 1], [-10.52, -1]]) {   // fascia, gutters
    box(RX1 - RX0, 0.22, 0.07, (RX0 + RX1) / 2, EY - 0.1, z, M.trim, 0.02);
    cyl(0.085, 0.085, RX1 - RX0, 0, 0, 0, M.steel, 10).geometry.rotateZ(Math.PI / 2).translate((RX0 + RX1) / 2, EY - 0.19, z + s * 0.08);
  }
  for (const z of [0.5, -10.5]) beam([RX1, EY - 0.08, z], [RX1, RY - 0.08, -5], 0.09, M.trim);
  for (const [x, z] of [[13.82, 0.14], [13.82, -10.14], [-5.7, -10.14], [-0.6, 0.14]]) {  // downspouts
    cyl(0.055, 0.055, 6.45, x, 3.25, z, M.steel, 8);
    beam([x, 6.45, z], [x, 6.56, z + (z > -5 ? 0.45 : -0.45)], 0.055, M.steel);
    for (const y of [1, 3.6, 5.6]) box(0.16, 0.05, 0.14, x, y, z, M.dark);
  }

  // Front cross-gable
  const gx0 = 7.6, gx1 = 13.4, gmid = 10.5, GY = 9.15;
  const gShape = new THREE.Shape([[gx0 + 0.15, TOP], [gx1 - 0.15, TOP], [gmid, GY - 0.22]].map(p => new THREE.Vector2(...p)));
  add(new THREE.ExtrudeGeometry(gShape, { depth: 0.24, bevelEnabled: false }).translate(0, 0, -0.1), M.siding);
  add(gSlab([[gx0 - 0.3, 6.83, 0.75], [gmid, GY, 0.75], [gmid, GY, -4.4], [gx0 - 0.3, 6.83, -1]], 0.14), M.roof);
  add(gSlab([[gmid, GY, 0.75], [gx1 + 0.3, 6.83, 0.75], [gx1 + 0.3, 6.83, -1], [gmid, GY, -4.4]], 0.14), M.roof);
  beam([gx0 - 0.3, 6.76, 0.76], [gmid, GY - 0.07, 0.76], 0.085, M.trim);
  beam([gx1 + 0.3, 6.76, 0.76], [gmid, GY - 0.07, 0.76], 0.085, M.trim);
  cyl(0.47, 0.47, 0.08, 0, 0, 0, M.trim, 24).geometry.rotateX(Math.PI / 2).translate(gmid, 7.7, 0.15);
  cyl(0.36, 0.36, 0.1, 0, 0, 0, M.dark, 24).geometry.rotateX(Math.PI / 2).translate(gmid, 7.7, 0.16);
  box(0.74, 0.04, 0.04, gmid, 7.7, 0.23, M.trim); box(0.04, 0.74, 0.04, gmid, 7.7, 0.23, M.trim);

  // Roof equipment
  for (const x of [-2, 2.5, 6]) {
    cyl(0.17, 0.17, 0.75, x, 9.45, -6, M.steel);
    cyl(0.29, 0.29, 0.08, x, 9.87, -6, M.dark);
  }
  block(0.8, 1.9, 0.8, 11.5, 9.4, -6.2, M.siding);
  box(1, 0.14, 1, 11.5, 10.4, -6.2, M.dark, 0.03);
  add(new THREE.SphereGeometry(0.65, 24, 12, 0, Math.PI * 2, 0, 0.9).rotateX(2.2).translate(4, 10.55, -5), M.white);
  cyl(0.05, 0.05, 1, 4, 9.9, -5, M.steel);
  for (const x of [-1, 8, 13]) beam([x, 9.6, -5], [x, 12, -5], 0.022, M.steel);

  // ═══════════════════════ LOOKOUT TOWER ═══════════════════════
  const TX0 = -11, TZ0 = -6.5, TZ1 = -1.5, CAB = 3 * F, CTOP = CAB + 2.9;
  for (let l = 0; l < 3; l++) {
    const y0 = l * F, y1 = y0 + F;
    wall({ axis: 'x', at: TZ1, out: 1, from: TX0, to: X0, y0, y1, openings: l === 0 ? [gap(-7.2, 1.05)] : [win(-7.2, 1.1, 0.8, 1.3)] });
    wall({ axis: 'x', at: TZ0, out: -1, from: TX0, to: X0, y0, y1, openings: [win(-7.2, 1.1, 0.8, 1.2)] });
    wall({ axis: 'z', at: TX0, out: -1, from: TZ0 + T, to: TZ1 - T, y0, y1, openings: [win(-4, 1.2, 0.9, 1.3)] });
    for (const z of [TZ0, TZ1]) box(5.14, 0.12, 0.12, -8.5, y1, z, M.trim, 0.02);
    box(0.12, 0.12, 5, TX0, y1, -4, M.trim, 0.02);
  }
  wall({ axis: 'z', at: X0, out: 1, from: TZ0 + T, to: TZ1 - T, y0: TOP, y1: CAB });
  for (const z of [TZ0, TZ1]) box(0.24, CAB, 0.24, TX0, CAB / 2, z, M.trim, 0.03);
  hingedDoor({ axis: 'x', at: TZ1 - 0.1, c: -7.2, y: 0, w: 1.05 });

  // Watch room (cab): glass all round
  wall({ axis: 'x', at: TZ1, out: 1, from: TX0, to: X0, y0: CAB, y1: CTOP, openings: [win(-9.45, 0.9, 2.6, 1.55), gap(-7.2, 1.05, 2.45)] });
  wall({ axis: 'x', at: TZ0, out: -1, from: TX0, to: X0, y0: CAB, y1: CTOP, openings: [win(-8.5, 0.9, 4.4, 1.55)] });
  wall({ axis: 'z', at: TX0, out: -1, from: TZ0 + T, to: TZ1 - T, y0: CAB, y1: CTOP, openings: [win(-4, 0.9, 4, 1.55)] });
  wall({ axis: 'z', at: X0, out: 1, from: TZ0 + T, to: TZ1 - T, y0: CAB, y1: CTOP, openings: [win(-4, 0.9, 4, 1.55)] });
  hingedDoor({ axis: 'x', at: TZ1 - 0.1, c: -7.2, y: CAB, w: 1.05, h: 2.45, swing: 1 });

  // Stairs: two flights per storey, landings front (floor) and back (half)
  const AX0 = -10.8, AX1 = -9.6, BX1 = -8.4, ZB = -5.35, ZF = -2.65, STEPS = 10;
  box(4.8, 0.03, 4.6, -8.4, 0.008, -4, M.concrete);
  floorProxy(AX0, X0, TZ0 + T, TZ1 - T, 0.02);
  for (let l = 0; l < 3; l++) {
    const y = l * F, hy = y + F / 2, up = y + F;
    for (let i = 0; i < STEPS; i++) {
      const run = (ZF - ZB) / STEPS, rise = F / 2 / STEPS;
      const za = ZF - (i + 0.5) * run, ya = y + (i + 1) * rise;
      box(1.14, 0.06, run + 0.03, -10.2, ya - 0.03, za, M.steel, 0.01);
      box(1.14, 0.015, 0.05, -10.2, ya + 0.005, za + run / 2, M.yellow);
      const zb = ZB + (i + 0.5) * run, yb = hy + (i + 1) * rise;
      box(1.14, 0.06, run + 0.03, -9, yb - 0.03, zb, M.steel, 0.01);
      box(1.14, 0.015, 0.05, -9, yb + 0.005, zb - run / 2, M.yellow);
    }
    rampProxy([[AX0, y, ZF], [AX1, y, ZF], [AX1, hy, ZB], [AX0, hy, ZB]]);
    rampProxy([[AX1, hy, ZB], [BX1, hy, ZB], [BX1, up, ZF], [AX1, up, ZF]]);
    for (const x of [AX0 + 0.04, AX1 - 0.04]) {
      beam([x, y - 0.1, ZF], [x, hy - 0.1, ZB], 0.06, M.dark);
      beam([x, y + 1, ZF], [x, hy + 1, ZB], 0.03, M.trimBlue);
    }
    for (const x of [AX1 + 0.04, BX1 - 0.04]) {
      beam([x, hy - 0.1, ZB], [x, up - 0.1, ZF], 0.06, M.dark);
      beam([x, hy + 1, ZB], [x, up + 1, ZF], 0.03, M.trimBlue);
    }
    box(2.4, 0.12, 0.95, -9.6, hy - 0.06, ZB - 0.475, M.steel); floorProxy(AX0, BX1, TZ0 + T, ZB, hy);
    box(2.4, 0.12, 0.95, -9.6, up - 0.06, ZF + 0.475, M.steel); floorProxy(AX0, BX1, ZF, TZ1 - T, up);
    box(2.4, 0.14, 4.6, -7.2, up - 0.07, -4, M.lino); floorProxy(BX1, l < 2 ? -5.8 : -6.2, TZ0 + T, TZ1 - T, up);
  }
  for (const x of [AX1, BX1]) {
    solid(x - 0.03, 0, ZB, x + 0.03, CAB + 1.1, ZF);
    for (const z of [ZB, ZF]) cyl(0.04, 0.04, CAB + 1, x, (CAB + 1) / 2, z, M.trimBlue, 8);
  }
  box(1.2, 2.8, 0.05, -9, 1.4, ZF - 0.02, M.drywall); solid(AX1, 0, ZF - 0.05, BX1, 2.8, ZF + 0.01);
  railing(AX0, ZF, AX1, ZF, CAB, true, M.trimBlue);        // guard stair void at top
  railing(AX1, ZB, BX1, ZB, CAB, true, M.trimBlue);
  railing(AX1, TZ0 + T, AX1, ZF, CAB, false, M.trimBlue);
  railing(BX1, TZ0 + T, BX1, ZF, CAB, true, M.trimBlue);

  // Balcony, brackets, cab roof
  const balc = [[-12, -5, -1.5, -0.45], [-12, -5, -7.55, -6.5], [-12, -11, -6.5, -1.5], [-6, -5, -6.5, -1.5]];
  balc.forEach(([a, b, c, d]) => {
    box(b - a, 0.16, d - c, (a + b) / 2, CAB - 0.09, (c + d) / 2, M.trim, 0.03);
    floorProxy(a, b, c, d, CAB);
  });
  floorProxy(-7.75, -6.65, TZ1 - 0.2, TZ1, CAB);
  railing(-12, -0.45, -5, -0.45, CAB); railing(-12, -7.55, -5, -7.55, CAB);
  railing(-12, -7.55, -12, -0.45, CAB); railing(-5, -7.55, -5, -0.45, CAB);
  for (const x of [-10.5, -8.5, -6.5]) {
    beam([x, CAB - 0.9, -1.45], [x, CAB - 0.15, -0.6], 0.06, M.trim);
    beam([x, CAB - 0.9, -6.55], [x, CAB - 0.15, -7.4], 0.06, M.trim);
  }
  box(5.9, 0.22, 5.9, -8.5, CTOP + 0.1, -4, M.trim, 0.05);
  add(new THREE.ConeGeometry(4, 0.9, 4).rotateY(Math.PI / 4).translate(-8.5, CTOP + 0.66, -4), M.roof);
  cyl(0.75, 0.85, 0.5, -8.5, CTOP + 1.15, -4, M.white, 20);
  cyl(0.06, 0.09, 3.2, -8.5, CTOP + 2.8, -4, M.steel);
  for (const [dy, w] of [[2.6, 1.8], [3.6, 1.1]]) {
    box(w, 0.05, 0.05, -8.5, CTOP + dy, -4, M.steel);
    for (const s of [-1, 1]) cyl(0.015, 0.015, 0.8, -8.5 + s * w / 2, CTOP + dy + 0.35, -4, M.white, 6);
  }
  const radar = new THREE.Group(); radar.position.set(-9.9, CTOP + 1.35, -3); dyn.add(radar);
  cyl(0.16, 0.2, 0.6, -9.9, CTOP + 0.9, -3, M.white);
  box(1.7, 0.14, 0.2, 0, 0, 0, M.white, 0.06, radar);
  const beacon = add(new THREE.SphereGeometry(0.14, 16, 10).translate(-8.5, CTOP + 4.5, -4), M.beacon, dyn);
  const beaconLight = new THREE.PointLight(0xff2a10, 0, 25, 2);
  beaconLight.position.copy(beacon.geometry.boundingSphere?.center ?? V(-8.5, CTOP + 4.6, -4));
  exteriorLights.add(beaconLight);
  updaters.push((dt, t) => {
    radar.rotation.y += dt * 2.2;
    beacon.visible = (t % 1.6) < 0.8;
    beaconLight.intensity = beacon.visible ? (exteriorLights.userData.night || 0) * 30 : 0;
  });

  // ═══════════════════════ INTERIOR FURNISHING ═══════════════════════
  function desk(x, y, z, w = 1.8, screens = 2) {      // user sits on +Z side
    box(w, 0.07, 0.85, x, y + 0.77, z, M.wood, 0.02);
    for (const s of [-1, 1]) box(0.07, 0.74, 0.75, x + s * (w / 2 - 0.08), y + 0.37, z, M.dark, 0.01);
    solid(x - w / 2, y, z - 0.43, x + w / 2, y + 0.82, z + 0.43);
    for (let i = 0; i < screens; i++) {
      const sx = x + (i - (screens - 1) / 2) * 0.68;
      box(0.62, 0.4, 0.05, sx, y + 1.13, z - 0.2, M.dark, 0.015);
      add(new THREE.PlaneGeometry(0.57, 0.35).translate(sx, y + 1.13, z - 0.17), M.screen);
      box(0.08, 0.13, 0.06, sx, y + 0.86, z - 0.22, M.dark);
      box(0.4, 0.025, 0.15, sx, y + 0.82, z + 0.12, M.rubber, 0.008);
    }
    cyl(0.045, 0.04, 0.11, x + w / 2 - 0.15, y + 0.86, z + 0.15, M.red, 12);
  }
  function lockers(x, y, z, n, mat = M.blue) {        // faces +Z
    for (let i = 0; i < n; i++) {
      const lx = x + i * 0.55;
      box(0.53, 2, 0.5, lx, y + 1, z, mat, 0.015);
      for (let k = 0; k < 4; k++) box(0.3, 0.02, 0.01, lx, y + 1.6 + k * 0.06, z + 0.255, M.dark);
      box(0.03, 0.16, 0.03, lx + 0.18, y + 1.05, z + 0.27, M.steel);
    }
    solid(x - 0.27, y, z - 0.25, x + n * 0.55 - 0.27, y + 2, z + 0.25);
  }
  function rack(x, y, z, w) {
    for (const sx of [-w / 2, w / 2]) for (const sz of [-0.3, 0.3]) box(0.06, 2.2, 0.06, x + sx, y + 1.1, z + sz, M.blue);
    for (const h of [0.25, 0.95, 1.65]) box(w, 0.05, 0.66, x, y + h, z, M.steel);
    solid(x - w / 2, y, z - 0.33, x + w / 2, y + 2.2, z + 0.33);
    for (let i = 0; i < w / 0.6 - 1; i++) crate(x - w / 2 + 0.45 + i * 0.6, y + (i % 2 ? 0.28 : 0.98), z, R(-0.1, 0.1), 0.4);
  }
  function bunk(x, y, z) {
    for (const h of [0.45, 1.6]) {
      box(2.1, 0.1, 0.95, x, y + h - 0.1, z, M.dark, 0.02);
      box(2, 0.18, 0.9, x, y + h + 0.03, z, M.mattress, 0.07);
      box(0.45, 0.12, 0.65, x - 0.7, y + h + 0.17, z, M.white, 0.05);
    }
    for (const sx of [-1.05, 1.05]) for (const sz of [-0.47, 0.47]) cyl(0.035, 0.035, 2, x + sx, y + 1, z + sz, M.steel, 8);
    for (let h = 0.4; h < 1.7; h += 0.3) box(0.04, 0.03, 0.4, x + 1.09, y + h, z, M.steel);
    solid(x - 1.1, y, z - 0.5, x + 1.1, y + 1.9, z + 0.5);
  }
  function wallClockBoard(x, y, z) {
    add(new THREE.PlaneGeometry(2.6, 1.6).translate(x, y, z), M.chart);
    box(2.75, 0.08, 0.05, x, y + 0.84, z, M.dark); box(2.75, 0.08, 0.05, x, y - 0.84, z, M.dark);
  }

  // Lobby / reception
  block(2.6, 1.05, 0.6, -1.4, 0.55, -6.2, M.blue, 0.04);
  box(2.8, 0.07, 0.75, -1.4, 1.11, -6.2, M.wood, 0.02);
  add(new THREE.PlaneGeometry(1.8, 0.3).translate(-1.4, 0.65, -5.89), textMat('SEMPER PARATUS', 768, 128, '#f2f2ee', '#14365c'));
  desk(-1.4, 0, -7.6, 1.6, 1); chair(-1.4, 0.02, -7.05, Math.PI);
  wallClockBoard(-3.6, 1.9, -9.77);
  for (const z of [-6.8, -7.5, -8.2]) chair(-5.3, 0.02, z, Math.PI / 2);
  lockers(-5.4, 0, -9.5, 2, M.steel);
  extinguisher(1.55, 0.03, -0.6); crate(1.3, 0.03, -9.2);

  // Boat bay
  lockers(2.7, 0, -9.5, 6);
  rack(8.1, 0, -9.4, 2.4);
  box(2.6, 0.1, 0.8, 11.4, 0.92, -9.4, M.wood, 0.02);
  for (const x of [10.2, 12.6]) box(0.08, 0.88, 0.7, x, 0.44, -9.4, M.dark);
  solid(10.1, 0, -9.8, 12.7, 0.97, -9);
  box(2.4, 1, 0.04, 11.4, 1.8, -9.77, M.dark);
  for (let i = 0; i < 9; i++) {
    const x = 10.4 + i * 0.25;
    cyl(0.018, 0.018, R(0.25, 0.55), x, 1.8, -9.72, M.steel, 8);
    box(0.11, 0.08, 0.04, x, 2.08, -9.72, i % 2 ? M.steel : M.red);
  }
  toolbox(10.8, 0.97, -9.35); toolbox(12.1, 0.97, -9.4, 0.3);
  // outboard motor on stand
  block(0.7, 0.8, 0.5, 13, 0.4, -5.6, M.dark);
  box(0.6, 0.5, 0.45, 13, 1.15, -5.6, M.white, 0.14);
  cyl(0.07, 0.09, 0.8, 13.38, 0.65, -5.6, M.dark);
  for (let i = 0; i < 3; i++) add(gBox(0.03, 0.34, 0.12, 0, 0.16, 0).rotateX(i * 2.09).translate(13.5, 0.3, -5.6), M.steel);
  // immersion suits / PFD rail
  beam([13.6, 1.9, -4.4], [13.6, 1.9, -0.7], 0.03, M.steel);
  for (let z = -4.1; z < -0.9; z += 0.55) {
    box(0.16, 0.65, 0.4, 13.62, 1.5, z, M.orange, 0.07);
    box(0.19, 0.06, 0.42, 13.62, 1.35, z, M.dark, 0.02);
  }
  lifeRing(2.35, 1.6, -2, Math.PI / 2); lifeRing(2.35, 1.6, -3.1, Math.PI / 2);
  barrel(2.6, 0.03, -8.4); barrel(3.3, 0.03, -8.6, M.yellow);
  jerry(12.8, 0.03, -8.3); jerry(12.35, 0.03, -8.4, 0.4);
  extinguisher(7.4, 0.03, -0.6); cone(7.4, 0.03, -2.2);
  for (const x of [3, 6.8, 8.1, 11.9]) box(0.1, 0.008, 6, x, 0.028, -3.5, M.yellow);

  // Operations room (upper)
  desk(-2.6, F, -8.9, 2.2, 3); desk(0.5, F, -8.9, 2.2, 3); desk(3.6, F, -8.9, 1.8, 2);
  for (const x of [-2.6, 0.5, 3.6]) chair(x, F, -8.1, Math.PI);
  desk(-2, F, -0.9, 2, 2); chair(-2, F, -1.75, 0);
  block(2.4, 0.9, 1.4, 0.4, F + 0.45, -4.6, M.dark, 0.04);
  add(new THREE.PlaneGeometry(2.25, 1.25).rotateX(-Math.PI / 2).translate(0.4, F + 0.907, -4.6), M.chart);
  wallClockBoard(2.2, F + 1.9, -9.77);
  rack(3.9, F, -0.65, 1.6);
  extinguisher(4.6, F, -3.9);

  // Bunk room (upper)
  bunk(7, F, -8.9); bunk(10.2, F, -8.9);
  lockers(11.9, F, -9.5, 4, M.olive);
  bunk(12.4, F, -5.2);
  block(1.8, 0.75, 0.9, 8.6, F + 0.38, -3, M.wood, 0.03);
  chair(8, F, -2.2, Math.PI); chair(9.2, F, -2.2, Math.PI); chair(8.6, F, -3.8, 0);
  block(2.4, 0.9, 0.6, 7, F + 0.45, -0.55, M.trim);
  box(2.5, 0.06, 0.65, 7, F + 0.93, -0.55, M.dark, 0.01);
  box(0.55, 0.32, 0.4, 7.7, F + 1.13, -0.55, M.steel, 0.03);
  crate(11.5, F, -0.8);

  // Watch room
  desk(-7.2, CAB, -5.8, 1.8, 2);
  chair(-7.2, CAB, -5, Math.PI);
  block(0.6, 0.9, 1.5, -6.55, CAB + 0.45, -3.6, M.dark);
  add(new THREE.PlaneGeometry(1.35, 0.5).rotateX(-Math.PI / 2).rotateY(Math.PI / 2).translate(-6.55, CAB + 0.91, -3.6), M.screen);
  for (const z of [-4.1, -3.6]) {       // binoculars
    cyl(0.05, 0.06, 0.2, 0, 0, 0, M.rubber, 10).geometry.rotateZ(Math.PI / 2).translate(-6.6, CAB + 0.99, z);
  }

  // ═══════════════════════ EXTERIOR FIXTURES ═══════════════════════
  function lamp(x, y, z, zdir = 1) {
    box(0.18, 0.24, 0.07, x, y, z, M.dark, 0.02);
    box(0.3, 0.09, 0.3, x, y + 0.14, z + 0.14 * zdir, M.dark, 0.04);
    add(new THREE.SphereGeometry(0.09, 12, 8).translate(x, y + 0.04, z + 0.15 * zdir), M.lampOut);
  }
  [-4.5, -2.7, 2.4, 7.45, 12.4].forEach(x => lamp(x, 2.75, 0.06));
  lamp(-7.2, 2.75, -1.45); lamp(0, 2.75, -10.05, -1); lamp(-7.2, CAB + 2.65, -1.45);
  for (const [x, y, z, i] of [[-3.6, 2.7, 1, 18], [2.4, 3, 1.2, 18], [7.45, 3, 1.2, 18], [12.4, 3, 1.2, 18], [-7.2, 2.7, -0.6, 10], [0, 2.7, -11, 10]]) {
    const l = new THREE.PointLight(0xffc67a, 0, 14, 2); l.position.set(x, y, z);
    l.userData.base = i; exteriorLights.add(l);
  }
  function ceilingLight(x, y, z, i = 14, light = true) {
    box(1.3, 0.07, 0.4, x, y - 0.03, z, M.trim, 0.02);
    box(1.18, 0.03, 0.3, x, y - 0.075, z, M.lampIn, 0.01);
    if (!light) return;
    const l = new THREE.PointLight(0xfff0d8, i, 9, 2); l.position.set(x, y - 0.4, z);
    l.userData.base = i; interiorLights.add(l);
  }
  ceilingLight(-2, F - 0.16, -3); ceilingLight(-2, F - 0.16, -7.5);
  ceilingLight(5, F - 0.16, -5, 18); ceilingLight(11, F - 0.16, -5, 18);
  ceilingLight(-1, TOP - 0.1, -5, 18); ceilingLight(3, TOP - 0.1, -5, 0, false); ceilingLight(9.5, TOP - 0.1, -5, 16);
  ceilingLight(-7.2, CAB - 0.14, -4, 9); ceilingLight(-7.2, CTOP - 0.02, -4, 7); ceilingLight(-7.2, F - 0.14, -4, 8);

  // HVAC, electrical, pipes, tank
  for (const x of [3, 4.4]) {
    block(1.05, 0.85, 0.55, x, 0.45, -10.45, M.trim, 0.06);
    cyl(0.3, 0.3, 0.03, 0, 0, 0, M.dark, 20).geometry.rotateX(Math.PI / 2).translate(x, 0.47, -10.74);
    beam([x + 0.4, 0.8, -10.2], [x + 0.4, 2.4, -10.05], 0.025, M.dark);
  }
  block(0.6, 0.9, 0.22, 14.12, 1.4, -6.5, M.steel);
  for (const z of [-6.65, -6.35]) cyl(0.035, 0.035, 5, 14.07, 4.3, z, M.steel, 8);
  const tank = cyl(0.65, 0.65, 2.6, 0, 0, 0, M.white, 24);
  tank.geometry.rotateZ(Math.PI / 2).translate(9, 0.95, -11.6);
  for (const x of [8.1, 9.9]) box(0.15, 0.4, 1.2, x, 0.2, -11.6, M.dark);
  solid(7.7, 0, -12.3, 10.3, 1.65, -10.9);

  // ═══════════════════════ PIER, DOCKS, SITE ═══════════════════════
  if (site) {
    const planks = box(36, 0.22, 19, 3, -0.115, -3.5, M.deck);
    planks.castShadow = false;
    floorProxy(-15, 21, -13, 6, 0);
    for (let x = -14.6; x <= 20.6; x += 3.2) for (const z of [-12.6, -8, -3, 1.5, 5.65]) {
      cyl(0.22, 0.25, 4.6, x, -2.45, z, M.piling, 12);
      cyl(0.27, 0.27, 0.45, x, -2.15, z, M.olive, 12);      // tide line growth
    }
    for (const z of [-12.6, 5.75]) box(36, 0.35, 0.3, 3, -0.39, z, M.piling, 0.04);
    for (let x = -14.6; x < 20; x += 3.2) beam([x, -0.5, 5.85], [x + 3.2, -1.8, 5.85], 0.08, M.piling);
    for (let x = -14; x <= 20; x += 2.4) {                  // fender piles
      cyl(0.17, 0.19, 3.8, x + 0.5, -1.4, 6.18, M.piling, 10);
      cyl(0.19, 0.19, 0.08, x + 0.5, 0.52, 6.18, M.dark, 10);
    }
    railing(-15, 5.8, 3, 5.8, 0, true, M.steel); railing(4.8, 5.8, 21, 5.8, 0, true, M.steel);
    railing(-15, -13, -15, 5.8, 0, true, M.steel);

    // Gangway + floating dock
    const DY = -1.7;
    add(gSlab([[3.1, 0, 6], [4.7, 0, 6], [4.7, DY, 11.6], [3.1, DY, 11.6]], 0.12), M.dock);
    rampProxy([[3.1, 0.01, 5.95], [4.7, 0.01, 5.95], [4.7, DY + 0.01, 11.6], [3.1, DY + 0.01, 11.6]]);
    for (let k = 1; k < 16; k++) box(1.55, 0.025, 0.06, 3.9, -k * 0.35 * DY / -5.6 + 0.015, 6 + k * 0.35, M.wood);
    for (const x of [3.12, 4.68]) {
      beam([x, 1, 6], [x, DY + 1, 11.6], 0.045, M.steel);
      beam([x, 0.5, 6], [x, DY + 0.5, 11.6], 0.025, M.steel);
      for (let k = 0; k <= 4; k++) {
        const z = 6 + k * 1.4, y = DY * k / 4;
        cyl(0.03, 0.03, 1, x, y + 0.5, z, M.steel, 8);
        if (k < 4) solid(x - 0.04, y + DY / 4, z, x + 0.04, y + 1, z + 1.4);
      }
    }
    const float = (x0, x1, z0, z1) => {
      box(x1 - x0, 0.14, z1 - z0, (x0 + x1) / 2, DY - 0.07, (z0 + z1) / 2, M.dock, 0.03);
      box(x1 - x0 - 0.1, 0.45, z1 - z0 - 0.1, (x0 + x1) / 2, DY - 0.36, (z0 + z1) / 2, M.dark, 0.08);
      floorProxy(x0, x1, z0, z1, DY);
    };
    float(-14, 19, 11.4, 13.4);
    for (const x of [-8, 1, 10, 17]) float(x, x + 1.1, 13.4, 20);
    for (const [x, z] of [[-14, 13.6], [19.2, 13.6], [-7.4, 20.3], [1.5, 20.3], [10.5, 20.3]])
      cyl(0.19, 0.21, 5, x, -1.6, z, M.piling, 10);
    for (let x = -13; x < 19; x += 3) {
      box(0.35, 0.08, 0.09, x, DY + 0.1, 13.15, M.dark, 0.035);
      cyl(0.04, 0.05, 0.1, x, DY + 0.04, 13.15, M.dark, 8);
      add(new THREE.TorusGeometry(0.28, 0.1, 8, 20).translate(x + 1.2, DY - 0.25, 13.48), M.rubber);
    }
    for (let x = -13; x <= 20; x += 4.4) {                  // bollards
      cyl(0.13, 0.16, 0.4, x, 0.2, 5.35, M.dark, 12);
      cyl(0.19, 0.19, 0.08, x, 0.42, 5.35, M.dark, 12);
    }
    // Light poles
    for (const x of [-14, 20.3]) {
      cyl(0.07, 0.11, 5.4, x, 2.7, 3.6, M.steel, 10);
      box(0.6, 0.18, 0.35, x, 5.45, 3.6, M.dark, 0.06);
      box(0.45, 0.04, 0.25, x, 5.34, 3.6, M.lampOut);
      solid(x - 0.12, 0, 3.48, x + 0.12, 5.4, 3.72);
      const l = new THREE.PointLight(0xffe0ad, 0, 20, 2); l.position.set(x, 5, 3.6);
      l.userData.base = 55; exteriorLights.add(l);
    }
    // Life-ring station, bench, dumpster
    for (const x of [-1, 9]) {
      box(0.1, 1.4, 0.1, x, 0.7, 5.45, M.red);
      box(0.8, 0.8, 0.06, x, 1.3, 5.45, M.white, 0.02);
      lifeRing(x, 1.3, 5.36);
    }
    for (const x of [-12]) {
      block(2, 0.1, 0.55, x, 0.48, 2.5, M.wood);
      box(2, 0.5, 0.08, x, 0.85, 2.22, M.wood, 0.02);
      for (const s of [-0.8, 0.8]) box(0.1, 0.45, 0.5, x + s, 0.22, 2.5, M.dark);
    }
    block(2.2, 1.3, 1.4, 18.6, 0.75, -10.5, M.olive, 0.08);
    box(2.3, 0.1, 1.5, 18.6, 1.46, -10.5, M.dark, 0.04);
    for (const x of [17.7, 19.5]) for (const z of [-11, -10]) cyl(0.1, 0.1, 0.12, x, 0.07, z, M.rubber, 10);

    cone(1.8, 0, 4.9); cone(6, 0, 4.9); cone(15.2, 0, -3);
    crate(-13, 0, -1, 0.2); crate(-13.1, 0.55, -1, -0.3); crate(-12.2, 0, -1.1, 0.5);
    barrel(16, 0, -11); barrel(15.2, 0, -11.2, M.red);
    jerry(-9, 0, 4.8); toolbox(8, 0, 4.8, 0.6);

    // Red response pickup (nose toward water)
    const vx = 17.6, vz = -0.8;
    box(2.1, 0.65, 4.9, vx, 0.82, vz, M.red, 0.18);
    box(1.95, 0.75, 2.1, vx, 1.5, vz + 0.2, M.red, 0.28);
    box(1.98, 0.42, 1.75, vx, 1.57, vz + 0.2, M.dark, 0.08);
    box(1.75, 0.45, 2.14, vx, 1.56, vz + 0.2, M.dark, 0.08);
    for (const s of [-1, 1]) for (const d of [-1.55, 1.6]) {
      cyl(0.45, 0.45, 0.34, 0, 0, 0, M.rubber, 20).geometry.rotateZ(Math.PI / 2).translate(vx + s * 0.98, 0.45, vz + d);
      cyl(0.24, 0.24, 0.36, 0, 0, 0, M.steel, 12).geometry.rotateZ(Math.PI / 2).translate(vx + s * 0.99, 0.45, vz + d);
    }
    for (const s of [-0.7, 0.7]) {
      box(0.4, 0.18, 0.04, vx + s, 0.95, vz + 2.46, M.lampOut, 0.015);
      box(0.3, 0.18, 0.04, vx + s, 0.95, vz - 2.46, M.beacon, 0.015);
    }
    box(1.4, 0.14, 0.3, vx, 1.95, vz + 0.2, M.white, 0.05);
    box(1.5, 0.2, 0.15, vx, 0.65, vz + 2.5, M.steel, 0.05);
    for (const s of [-1.07, 1.07]) box(0.01, 0.12, 3.4, vx + s, 0.95, vz, M.white);
    solid(vx - 1.15, 0, vz - 2.55, vx + 1.15, 1.95, vz + 2.55);

    // Flagpole with waving ensign
    cyl(0.05, 0.11, 10.5, 15.4, 5.25, 4, M.white, 12);
    add(new THREE.SphereGeometry(0.13, 12, 8).translate(15.4, 10.6, 4), M.yellow);
    cyl(0.35, 0.45, 0.3, 15.4, 0.15, 4, M.concrete);
    solid(15.15, 0, 3.75, 15.65, 10.5, 4.25);
    const flagTex = labelTex(570, 300, (g, w, h) => {
      for (let i = 0; i < 13; i++) { g.fillStyle = i % 2 ? '#fff' : '#b22234'; g.fillRect(0, i * h / 13, w, h / 13 + 1); }
      g.fillStyle = '#3c3b6e'; g.fillRect(0, 0, w * 0.4, h * 7 / 13);
      g.fillStyle = '#fff';
      for (let r = 0; r < 9; r++) for (let c = 0; c < (r % 2 ? 5 : 6); c++) {
        g.beginPath(); g.arc((c + (r % 2 ? 1 : 0.5)) * 37.5, (r + 0.7) * 15.8, 4, 0, 7); g.fill();
      }
    });
    const fg = new THREE.PlaneGeometry(2.4, 1.3, 24, 8).translate(1.2, 0, 0);
    const flag = add(fg, new THREE.MeshStandardMaterial({ map: flagTex, side: THREE.DoubleSide, roughness: 0.85 }), dyn);
    flag.position.set(15.47, 9.75, 4);
    updaters.push((dt, t) => {
      const p = fg.attributes.position;
      for (let i = 0; i < p.count; i++) p.setZ(i, Math.sin(p.getX(i) * 3.2 - t * 5) * 0.09 * p.getX(i));
      p.needsUpdate = true; fg.computeVertexNormals();
    });

    // Treeline behind the station
    for (let i = 0; i < 26; i++) {
      const x = -14 + i * 1.4 + R(-0.4, 0.4), z = R(-17.5, -14.5), s = R(0.8, 1.5);
      cyl(0.12, 0.18, 4, x, 0, z, M.piling, 7);
      add(new THREE.IcosahedronGeometry(1.3, 1).scale(s, s * R(1, 1.5), s).translate(x, 2.4 + s, z), M.foliage);
    }
    box(38, 2, 6, 3, -1.3, -16, M.olive, 0.5);
  }

  // ═══════════════════════ BOATS ═══════════════════════
  function hull(L, B, D, mat, stripe) {
    const N = 28;
    const half = t => B / 2 * (t < 0.55 ? 1 : Math.pow(Math.max(0, Math.cos((t - 0.55) / 0.45 * Math.PI / 2)), 0.75));
    const X = t => -L / 2 + L * t;
    const sheer = t => D * (1 + 0.35 * t * t);
    const chine = (t, s) => V(X(t), 0.2 + 0.55 * t ** 3, s * half(t) * 0.86);
    const gun = (t, s) => V(X(t), sheer(t), s * half(t));
    const keel = t => V(X(t), -0.35 + 0.7 * t ** 5, 0);
    const pos = [];
    const tri3 = (...v) => v.forEach(p => pos.push(p.x, p.y, p.z));
    const quad = (a, b, c, d) => { tri3(a, b, c); tri3(a, c, d); };
    for (let i = 0; i < N; i++) {
      const a = i / N, b = (i + 1) / N;
      for (const s of [-1, 1]) {
        quad(keel(a), keel(b), chine(b, s), chine(a, s));
        quad(chine(a, s), chine(b, s), gun(b, s), gun(a, s));
      }
      quad(gun(a, -1), gun(b, -1), gun(b, 1), gun(a, 1));
    }
    tri3(keel(0), chine(0, -1), gun(0, -1)); tri3(keel(0), gun(0, -1), gun(0, 1)); tri3(keel(0), gun(0, 1), chine(0, 1));
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(pos.length / 3 * 2), 2));
    g.computeVertexNormals();
    const parts = [[g, mat]];
    if (stripe) for (const s of [-1, 1]) {
      const P = (t, k) => chine(t, s).lerp(gun(t, s), k).add(V(0, 0, s * 0.025));
      for (const [t0, w, m] of [[0.62, 0.075, M.red], [0.71, 0.015, M.white], [0.74, 0.03, M.blue]]) {
        const p = [P(t0, 0), P(t0 + w, 0), P(t0 + w + 0.07, 1), P(t0 + 0.07, 1)];
        const sg = new THREE.BufferGeometry().setFromPoints([p[0], p[1], p[2], p[0], p[2], p[3]]);
        sg.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(12), 2));
        sg.computeVertexNormals();
        parts.push([sg, m]);
      }
    }
    return { parts, gun };
  }
  function boat(x, z, ry, L, rhib = false) {
    const g = new THREE.Group(); g.position.set(x, -2.2, z); g.rotation.y = ry; dyn.add(g);
    const B = rhib ? 2.5 : L * 0.3, D = rhib ? 0.6 : 1.15;
    const h = hull(L, B, D, rhib ? M.dark : M.white, !rhib);
    h.parts.forEach(([geo, mat]) => add(geo, mat, g));
    for (const s of [-1, 1]) {
      const pts = [];
      for (let i = 0; i <= 20; i++) pts.push(h.gun(i / 20, s).add(V(0, 0.02, 0)));
      add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 40, rhib ? 0.34 : 0.07, 12), rhib ? M.orange : M.dark, g);
    }
    const b = (w, hh, d, px, py, pz, mat, r = 0.06) => box(w, hh, d, px, py, pz, mat, r, g);
    const rail = (a, c) => beam(a, c, 0.025, M.steel, g);
    if (rhib) {
      b(1.1, 0.9, 0.9, -0.2, D + 0.45, 0, M.orange, 0.15);
      b(0.9, 0.35, 0.95, -0.1, D + 1.02, 0, M.glass, 0.05);
      b(0.5, 0.6, 0.8, -1.2, D + 0.3, 0, M.dark, 0.15);
      for (const s of [-0.5, 0.5]) { b(0.5, 0.75, 0.42, -L / 2 - 0.2, D + 0.35, s, M.dark, 0.14); b(0.14, 1, 0.14, -L / 2 - 0.2, 0.2, s, M.dark); }
      for (const s of [-1, 1]) rail([-2, D, s * 0.85], [-2, D + 1.7, s * 0.7]);
      rail([-2, D + 1.7, -0.7], [-2, D + 1.7, 0.7]);
      b(0.2, 0.14, 0.7, -2, D + 1.8, 0, M.beacon);
    } else {
      const cw = B * 0.66, cl = L * 0.34;
      b(cl, 1.15, cw, -L * 0.04, D + 0.62, 0, M.white, 0.22);
      b(cl * 0.92, 0.5, cw + 0.04, -L * 0.04, D + 0.85, 0, M.dark, 0.04);
      b(cl + 0.03, 0.5, cw * 0.88, -L * 0.04, D + 0.85, 0, M.dark, 0.04);
      for (let i = -2; i <= 2; i++) b(0.07, 0.54, cw + 0.08, -L * 0.04 + i * cl * 0.2, D + 0.85, 0, M.white, 0.01);
      b(cl * 1.12, 0.1, cw * 1.08, -L * 0.04, D + 1.24, 0, M.white, 0.04);
      b(cl * 0.55, 0.45, cw * 0.7, -L * 0.1, D + 1.48, 0, M.white, 0.14);
      rail([-L * 0.14, D + 1.7, 0], [-L * 0.18, D + 3.5, 0]);
      rail([-L * 0.17, D + 2.8, -0.7], [-L * 0.17, D + 2.8, 0.7]);
      b(0.9, 0.1, 0.16, -L * 0.15, D + 2.45, 0, M.white);
      for (const s of [-1, 1]) {
        let prev = null;
        for (let i = 2; i <= 19; i += 2) {
          const p = h.gun(i / 20, s * 0.95);
          rail([p.x, p.y, p.z], [p.x, p.y + 0.7, p.z]);
          if (prev) rail([prev.x, prev.y + 0.7, prev.z], [p.x, p.y + 0.7, p.z]);
          prev = p;
        }
        add(new THREE.PlaneGeometry(L * 0.34, 0.36), textMat('U.S. COAST GUARD', 1024, 112, null, '#111820'), g)
          .rotation.y = s > 0 ? 0 : Math.PI;
        const label = g.children[g.children.length - 1];
        label.position.set(-L * 0.17, D * 0.7, s * (B / 2 * 0.98 + 0.03));
        label.rotation.x = 0;
        for (let k = -1; k <= 1; k++) add(new THREE.SphereGeometry(0.19, 10, 8).scale(1, 1.6, 1).translate(k * L * 0.2, D * 0.45, s * (B / 2 + 0.2)), M.rubber, g);
      }
    }
    const phase = x;
    updaters.push((dt, t) => {
      g.position.y = -2.2 + Math.sin(t * 1.1 + phase) * 0.05;
      g.rotation.x = Math.sin(t * 0.9 + phase) * 0.012;
    });
    const c = Math.abs(Math.cos(ry)), s = Math.abs(Math.sin(ry));
    const ex = (L * c + B * s) / 2, ez = (L * s + B * c) / 2;
    solid(x - ex, -2.6, z - ez, x + ex, -0.6, z + ez);
  }
  if (marina) {
    boat(-8.5, 9.2, 0, 11);              // large patrol boat
    boat(-2.2, 16.6, 0.12 + Math.PI, 8.4);
    boat(12.5, 9.4, Math.PI, 6, true);   // orange RHIB
  }

  // ═══════════════════════ STATIC BATCHING ═══════════════════════
  stat.updateMatrixWorld(true);
  const bins = new Map();
  for (const m of [...stat.children]) {
    const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry;
    if (!bins.has(m.material)) bins.set(m.material, []);
    bins.get(m.material).push(g);
    stat.remove(m);
  }
  bins.forEach((geos, mat) => add(mergeGeometries(geos, false), mat));

  // ═══════════════════════ PUBLIC API ═══════════════════════
  let time = 0;
  const ray = new THREE.Raycaster();
  function update(dt) {
    time += dt;
    doors.forEach(d => d.update(dt));
    updaters.forEach(f => f(dt, time));
  }
  /** Call on 'E'. Toggles the door under the crosshair (walls block it). */
  function interact(camera, maxDist = 3.2) {
    root.updateMatrixWorld(true);
    ray.setFromCamera(new THREE.Vector2(0, 0), camera);
    ray.far = maxDist;
    const hit = ray.intersectObject(root, true).find(h => h.object.material.visible !== false);
    const door = hit?.object.userData.door;
    door?.toggle();
    return !!door;
  }
  /** hour: 0..24. Connect to your Time-of-Day slider. */
  function setTimeOfDay(hour) {
    const day = THREE.MathUtils.clamp(Math.sin((hour - 6) / 12 * Math.PI) * 2.5, 0, 1);
    const night = 1 - day;
    exteriorLights.userData.night = night;
    interiorLights.children.forEach(l => (l.intensity = l.userData.base * (0.35 + 0.65 * night)));
    exteriorLights.children.forEach(l => { if (l.userData.base) l.intensity = l.userData.base * night; });
    M.lampIn.emissiveIntensity = 0.5 + night * 1.3;
    M.lampOut.emissiveIntensity = 0.05 + night * 3;
  }
  setTimeOfDay(12);

  return { group: root, colliders, walkables, doors, pickables, interiorLights, exteriorLights, update, interact, setTimeOfDay };
}