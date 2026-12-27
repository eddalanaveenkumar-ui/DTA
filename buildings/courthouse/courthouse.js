// courthouse.js  (Three.js r160+)
// Units: metres. Origin: centre of the main block at ground level. Front faces +Z.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/* ───────────────────────── PROCEDURAL PBR TEXTURES ───────────────────────── */
function rng(seed) {
  return () => {
    seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function cv(w, h = w) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return [c, c.getContext('2d', { willReadFrequently: true })];
}
const grey = v => `rgb(${v},${v},${v})`;

function speckle(ctx, s, R, n, a, size = 3) {
  for (let i = 0; i < n; i++) {
    ctx.fillStyle = R() > 0.5 ? `rgba(255,250,235,${R() * a})` : `rgba(50,42,30,${R() * a})`;
    const d = 0.5 + R() * size;
    ctx.fillRect(R() * s, R() * s, d, d);
  }
}

// Sobel-style tangent-space normal map from a height canvas (tiles seamlessly)
function normalFromHeight(src, strength) {
  const s = src.width;
  const h = src.getContext('2d').getImageData(0, 0, s, s).data;
  const [c, ctx] = cv(s);
  const out = ctx.createImageData(s, s);
  const at = (x, y) => h[(((y + s) % s) * s + ((x + s) % s)) * 4] / 255;
  for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
    const dx = (at(x - 1, y) - at(x + 1, y)) * strength;
    const dy = (at(x, y + 1) - at(x, y - 1)) * -strength;
    const l = Math.hypot(dx, dy, 1), i = (y * s + x) * 4;
    out.data[i] = (dx / l * 0.5 + 0.5) * 255;
    out.data[i + 1] = (dy / l * 0.5 + 0.5) * 255;
    out.data[i + 2] = (1 / l * 0.5 + 0.5) * 255;
    out.data[i + 3] = 255;
  }
  ctx.putImageData(out, 0, 0);
  return c;
}

// tile = metres covered by one texture repeat (all UVs in this module are in metres)
function pbr(size, tile, seed, paint, { strength = 2, rough = 220, metal = null, params = {} } = {}) {
  const [mc, m] = cv(size), [hc, h] = cv(size), [rc, r] = cv(size);
  h.fillStyle = grey(160); h.fillRect(0, 0, size, size);
  r.fillStyle = grey(rough); r.fillRect(0, 0, size, size);
  paint(m, h, r, size, rng(seed));
  const tex = (c, srgb) => {
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(1 / tile, 1 / tile);
    t.anisotropy = 8;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  const mat = new THREE.MeshStandardMaterial({
    map: tex(mc, true), normalMap: tex(normalFromHeight(hc, strength)),
    roughnessMap: tex(rc), roughness: 1, metalness: 0, ...params
  });
  if (metal !== null) {
    const [xc, x] = cv(size);
    x.fillStyle = grey(metal); x.fillRect(0, 0, size, size);
    speckle(x, size, rng(seed + 9), size * 4, 0.5, 6);
    mat.metalnessMap = tex(xc); mat.metalness = 1;
  }
  return mat;
}

// Running-bond blocks / tiles
function blocks(cols, rows, hues, joint, offset = true) {
  return (m, h, r, s, R) => {
    const bw = s / cols, bh = s / rows;
    m.fillStyle = joint; m.fillRect(0, 0, s, s);
    h.fillStyle = grey(70); h.fillRect(0, 0, s, s);
    for (let j = 0; j < rows; j++) for (let i = -1; i < cols; i++) {
      const x = i * bw + (offset && j % 2 ? bw / 2 : 0), y = j * bh;
      const idx = ((i + cols) % cols) + j * cols;
      const k = rng(idx * 77 + 5)();           // same colour for wrapped halves
      m.fillStyle = hues[Math.floor(k * hues.length)];
      m.fillRect(x + 1.5, y + 1.5, bw - 3, bh - 3);
      h.fillStyle = grey(155 + (k * 25 | 0));
      h.fillRect(x + 2, y + 2, bw - 4, bh - 4);
    }
    speckle(m, s, R, s * 18, 0.22);
    speckle(h, s, R, s * 10, 0.25);
    speckle(r, s, R, s * 3, 0.3, 5);
    for (let i = 0; i < 70; i++) {             // rain streaks and grime
      const x = R() * s, y = R() * s, len = 20 + R() * s * 0.25;
      const g = m.createLinearGradient(0, y, 0, y + len);
      g.addColorStop(0, 'rgba(80,70,52,0.10)'); g.addColorStop(1, 'rgba(80,70,52,0)');
      m.fillStyle = g; m.fillRect(x, y, 2 + R() * 9, len);
    }
  };
}
function grain(base, lines, planks) {
  return (m, h, r, s, R) => {
    m.fillStyle = base; m.fillRect(0, 0, s, s);
    for (let i = 0; i < 1400; i++) {
      const y = R() * s, x = R() * s;
      m.strokeStyle = lines[i % lines.length]; m.lineWidth = 0.5 + R() * 2;
      m.beginPath(); m.moveTo(x, y);
      m.bezierCurveTo(x + 40, y + R() * 6 - 3, x + 90, y + R() * 6 - 3, x + 140, y);
      m.stroke();
    }
    if (planks) for (let i = 0; i < planks; i++) {
      m.fillStyle = h.fillStyle = 'rgba(20,10,4,0.7)';
      m.fillRect(0, i * s / planks, s, 2); h.fillRect(0, i * s / planks, s, 3);
    }
    speckle(r, s, R, s * 4, 0.3, 4);
  };
}
function plain(base, n = 20, a = 0.12) {
  return (m, h, r, s, R) => {
    m.fillStyle = base; m.fillRect(0, 0, s, s);
    speckle(m, s, R, s * n, a);
    speckle(h, s, R, s * n, a * 1.5);
    speckle(r, s, R, s * 4, 0.25, 6);
  };
}
function marble(a, b) {
  return (m, h, r, s, R) => {
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
      m.fillStyle = (i + j) % 2 ? a : b; m.fillRect(i * s / 4, j * s / 4, s / 4, s / 4);
    }
    for (let v = 0; v < 90; v++) {
      let x = R() * s, y = R() * s;
      m.strokeStyle = `rgba(90,85,80,${0.08 + R() * 0.2})`; m.lineWidth = R() * 1.8;
      m.beginPath(); m.moveTo(x, y);
      for (let k = 0; k < 8; k++) { x += R() * 40 - 14; y += R() * 40 - 20; m.lineTo(x, y); }
      m.stroke();
    }
    h.fillStyle = grey(90);
    for (let i = 0; i < 4; i++) { h.fillRect(i * s / 4, 0, 2, s); h.fillRect(0, i * s / 4, s, 2); }
  };
}

function canvasMat(w, h, draw, params = {}) {
  const [c, ctx] = cv(w, h);
  draw(ctx, w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return new THREE.MeshStandardMaterial({ map: t, roughness: 0.7, ...params });
}

function createMaterials() {
  const S = (color, roughness = 0.7, metalness = 0, extra = {}) =>
    new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });
  const M = {
    stone: pbr(1024, 3.6, 1, blocks(3, 6, ['#d3cab6', '#cdc3ae', '#d8d0bd', '#c8bea8'], '#a89f8b'), { strength: 2.5 }),
    base: pbr(1024, 3.6, 2, blocks(3, 6, ['#c4bba7', '#bcb29d', '#c9c1ae'], '#8f8775'), { strength: 3 }),
    trim: pbr(512, 2, 3, plain('#dcd5c4'), { strength: 1.2, rough: 200 }),
    plaster: pbr(512, 3, 4, plain('#e6dfce', 14, 0.07), { strength: 0.8, rough: 235 }),
    marble: pbr(1024, 3.2, 5, marble('#d9d4c9', '#8d8880'), { strength: 1, rough: 70 }),
    wood: pbr(512, 1.6, 6, grain('#8a5a33', ['rgba(60,30,12,.35)', 'rgba(190,140,90,.25)'], 8), { rough: 120 }),
    woodDark: pbr(512, 1.4, 7, grain('#4a2817', ['rgba(20,8,2,.4)', 'rgba(150,90,50,.2)'], 0), { rough: 100 }),
    carpet: pbr(512, 1.5, 8, plain('#5b2229', 60, 0.3), { strength: 3, rough: 250 }),
    paving: pbr(1024, 4, 9, blocks(4, 4, ['#c9bfaa', '#bfb5a1', '#d0c7b3'], '#8c8474', false), { strength: 3 }),
    roofing: pbr(512, 4, 10, plain('#77756f', 60, 0.4), { strength: 4, rough: 240 }),
    grass: pbr(512, 4, 11, plain('#55732f', 90, 0.45), { strength: 4, rough: 250 }),
    dome: pbr(512, 2.2, 12, blocks(4, 2, ['#7f8d89', '#788682', '#86938e'], '#56615e', false), { strength: 3, rough: 140, metal: 110 }),
    bronze: pbr(512, 1, 13, plain('#4d5a48', 40, 0.3), { strength: 2, rough: 130, metal: 190 }),
    bark: pbr(256, 1, 14, grain('#54432f', ['rgba(20,14,8,.6)', 'rgba(140,120,90,.3)'], 0), { strength: 5 }),
    iron: S(0x1d1f21, 0.5, 0.8), steel: S(0x9aa0a4, 0.35, 0.9), gold: S(0xc9a44c, 0.3, 1),
    frame: S(0x8f8a7c, 0.55, 0.3), black: S(0x151515, 0.6), white: S(0xf1efe8, 0.6),
    orange: S(0xe8620f, 0.55), red: S(0xa81818, 0.45), blue: S(0x1c2f5c, 0.7),
    green: S(0x2f5a36, 0.6), leather: S(0x2c1b14, 0.45), cardboard: S(0x9c7a4f, 0.95),
    hedge: S(0x3c5a28, 0.95, 0, { flatShading: true }),
    glass: new THREE.MeshPhysicalMaterial({
      color: 0x6f8794, roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.32,
      envMapIntensity: 1.8, side: THREE.DoubleSide, depthWrite: false
    }),
    ceilingLight: S(0xffffff, 0.4, 0, { emissive: 0xfff0d2, emissiveIntensity: 1 }),
    lamp: S(0xfff4d8, 0.3, 0, { emissive: 0xffd58a, emissiveIntensity: 0 }),
    screen: S(0x08131c, 0.25, 0, { emissive: 0x3f86c4, emissiveIntensity: 0.9 }),
  };
  M.books = canvasMat(1024, 256, (c, w, h) => {
    const R = rng(21), cols = ['#5a1d1d', '#1f3350', '#2e4a2c', '#6b4a22', '#3b2a1c', '#7a6a50'];
    c.fillStyle = '#1a120c'; c.fillRect(0, 0, w, h);
    for (let x = 0; x < w;) {
      const bw = 10 + R() * 22, bh = h * (0.7 + R() * 0.28);
      c.fillStyle = cols[R() * cols.length | 0]; c.fillRect(x, h - bh, bw - 2, bh);
      c.fillStyle = '#c9a44c';
      c.fillRect(x + 2, h - bh + 18, bw - 6, 4); c.fillRect(x + 2, h - 40, bw - 6, 3);
      x += bw;
    }
  });
  M.seal = canvasMat(512, 512, (c) => {
    c.translate(256, 256);
    [[254, '#b8933f'], [232, '#1c2f5c'], [170, '#b8933f'], [160, '#eee5cc']].forEach(([r, col]) => {
      c.fillStyle = col; c.beginPath(); c.arc(0, 0, r, 0, 7); c.fill();
    });
    c.strokeStyle = c.fillStyle = '#6d5520'; c.lineWidth = 9;
    c.beginPath(); c.moveTo(0, -105); c.lineTo(0, 110); c.moveTo(-100, -60); c.lineTo(100, -60);
    c.moveTo(-50, 110); c.lineTo(50, 110); c.stroke();
    [-100, 100].forEach(x => {
      c.beginPath(); c.moveTo(x - 40, 25); c.lineTo(x, -60); c.lineTo(x + 40, 25); c.stroke();
      c.beginPath(); c.arc(x, 25, 40, 0, Math.PI); c.fill();
    });
    c.fillStyle = '#f3e3ad'; c.font = 'bold 34px Georgia'; c.textAlign = 'center';
    const txt = 'EQUAL JUSTICE UNDER LAW';
    [...txt].forEach((ch, i) => {
      c.save(); c.rotate((i - (txt.length - 1) / 2) * 0.155); c.fillText(ch, 0, -190); c.restore();
    });
  });
  M.flag = canvasMat(512, 320, (c, w, h) => {
    for (let i = 0; i < 13; i++) { c.fillStyle = i % 2 ? '#eee' : '#a8202c'; c.fillRect(0, i * h / 13, w, h / 13 + 1); }
    c.fillStyle = '#1c2f5c'; c.fillRect(0, 0, w * 0.42, h * 7 / 13);
    c.fillStyle = '#fff';
    for (let i = 0; i < 6; i++) for (let j = 0; j < 5; j++) c.fillRect(14 + i * 34, 14 + j * 31, 7, 7);
  }, { side: THREE.DoubleSide });
  M.leaf = canvasMat(128, 128, (c) => {
    const R = rng(33);
    for (let i = 0; i < 26; i++) {
      c.fillStyle = `hsl(${78 + R() * 30},${40 + R() * 20}%,${24 + R() * 20}%)`;
      c.beginPath(); c.ellipse(20 + R() * 88, 20 + R() * 88, 16, 7, R() * 6, 0, 7); c.fill();
    }
  }, { side: THREE.DoubleSide, alphaTest: 0.5, roughness: 0.85 });
  return M;
}

/* ───────────────────────────── BUILDING FACTORY ──────────────────────────── */
export function createBuilding(scene, materials = {}, options = {}) {
  const opt = { inscription: 'COURTHOUSE', site: true, detachProps: false, ...options };
  const M = { ...createMaterials(), ...materials };
  const group = new THREE.Group(); group.name = 'Courthouse';
  scene.add(group);

  const batch = new Map();                  // material -> geometries (merged at the end)
  const colliders = [], records = [], walkables = [], doors = [], pickables = [];
  const interiorLights = new THREE.Group(), exteriorLights = new THREE.Group();
  interiorLights.name = 'interiorLights'; exteriorLights.name = 'exteriorLights';
  group.add(interiorLights, exteriorLights);
  const R = rng(99);
  const V = (x, y, z) => new THREE.Vector3(x, y, z);

  /* ── core helpers ── */
  const push = (geo, mat) => { if (!batch.has(mat)) batch.set(mat, []); batch.get(mat).push(geo); };
  const clean = geo => {
    const g = geo.index ? geo.toNonIndexed() : geo;
    g.clearGroups();
    return g;
  };
  function add(geo, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
    const g = clean(geo);
    g.applyMatrix4(new THREE.Matrix4().compose(V(x, y, z),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), V(1, 1, 1)));
    push(g, mat);
  }
  // box with metre-based, position-continuous UVs
  function ubox(w, h, d, ox = 0, oy = 0, oz = 0) {
    const g = new THREE.BoxGeometry(w, h, d);
    const p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i) + ox, y = p.getY(i) + oy, z = p.getZ(i) + oz;
      if (Math.abs(n.getX(i)) > 0.5) uv.setXY(i, z, y);
      else if (Math.abs(n.getY(i)) > 0.5) uv.setXY(i, x, z);
      else uv.setXY(i, x, y);
    }
    return g;
  }
  const scaleUV = (g, su, sv) => {
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv);
    return g;
  };
  const cyl = (rt, rb, h, seg = 16, open = false) =>
    scaleUV(new THREE.CylinderGeometry(rt, rb, h, seg, 1, open), Math.PI * 2 * rb, h);

  function collider(x0, x1, y0, y1, z0, z1) {
    const rec = { local: new THREE.Box3(V(x0, y0, z0), V(x1, y1, z1)), world: new THREE.Box3(), active: true };
    records.push(rec); colliders.push(rec.world);
    return rec;
  }
  const proxyMat = new THREE.MeshBasicMaterial();
  function walk(x0, x1, y, z0, z1) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, 0.04, z1 - z0), proxyMat);
    m.position.set((x0 + x1) / 2, y - 0.02, (z0 + z1) / 2);
    m.visible = false; m.userData.walkable = true;
    group.add(m); walkables.push(m);
  }
  // axis-aligned block from extents. mats may be one material or six [+x,-x,+y,-y,+z,-z]
  function bx(x0, x1, y0, y1, z0, z1, mats, { col = false, floor = false } = {}) {
    const w = x1 - x0, h = y1 - y0, d = z1 - z0;
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, cz = (z0 + z1) / 2;
    const g = ubox(w, h, d, cx, cy, cz);
    g.translate(cx, cy, cz);
    if (Array.isArray(mats)) {
      const n = g.toNonIndexed();
      for (let f = 0; f < 6; f++) {
        const part = new THREE.BufferGeometry();
        for (const [name, a] of Object.entries(n.attributes)) {
          part.setAttribute(name, new THREE.BufferAttribute(
            a.array.slice(f * 6 * a.itemSize, (f + 1) * 6 * a.itemSize), a.itemSize));
        }
        push(part, mats[f]);
      }
    } else push(clean(g), mats);
    if (col) collider(x0, x1, y0, y1, z0, z1);
    if (floor) walk(x0, x1, y1, z0, z1);
  }
  // box in wall space: u = along wall, n = outward from wall centreline
  function fbox(F, u, y, n, w, h, t, mat) {
    const c = F.c + F.out * n;
    if (F.axis === 'x') bx(u - w / 2, u + w / 2, y - h / 2, y + h / 2, c - t / 2, c + t / 2, mat);
    else bx(c - t / 2, c + t / 2, y - h / 2, y + h / 2, u - w / 2, u + w / 2, mat);
  }
  const fpos = (F, u, y, n) => F.axis === 'x' ? V(u, y, F.c + F.out * n) : V(F.c + F.out * n, y, u);
  const faceRot = F => F.axis === 'x' ? (F.out > 0 ? 0 : Math.PI) : (F.out > 0 ? Math.PI / 2 : -Math.PI / 2);

  function triangle(F, u, y, n, w, h, depth, mat) {
    const s = new THREE.Shape();
    s.moveTo(-w / 2, 0); s.lineTo(w / 2, 0); s.lineTo(0, h); s.closePath();
    const p = fpos(F, u, y, n);
    add(new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false }), mat, p.x, p.y, p.z, 0, faceRot(F), 0);
  }

  /* ── windows ── */
  function windowUnit(F, o, t, style) {
    const { u, w, sill, head } = o, h = head - sill, cy = sill + h / 2;
    // recessed joinery
    [-1, 1].forEach(s => fbox(F, u + s * (w / 2 - 0.05), cy, -0.05, 0.1, h, 0.12, M.frame));
    [sill + 0.05, head - 0.05, sill + h * 0.68].forEach(y => fbox(F, u, y, -0.05, w, 0.09, 0.12, M.frame));
    fbox(F, u, cy, -0.05, 0.06, h, 0.09, M.frame);
    fbox(F, u, sill + h * 0.34, -0.05, w, 0.04, 0.07, M.frame);
    fbox(F, u, cy, -0.07, w - 0.08, h - 0.08, 0.015, M.glass);
    // stone surround, sill and hood
    const n = t / 2;
    fbox(F, u, sill - 0.1, n + 0.08, w + 0.45, 0.16, 0.26, M.trim);
    fbox(F, u, sill - 0.08, -n - 0.06, w + 0.2, 0.1, 0.16, M.woodDark);
    [-1, 1].forEach(s => fbox(F, u + s * (w / 2 + 0.11), cy, n + 0.04, 0.22, h, 0.09, M.trim));
    fbox(F, u, head + 0.13, n + 0.05, w + 0.44, 0.26, 0.11, M.trim);
    if (style === 'ground') {
      fbox(F, u, head + 0.24, n + 0.11, 0.28, 0.5, 0.14, M.trim);        // keystone
    } else {
      fbox(F, u, head + 0.4, n + 0.15, w + 0.7, 0.12, 0.34, M.trim);     // hood cornice
      [-1, 1].forEach(s => fbox(F, u + s * (w / 2 + 0.15), head + 0.2, n + 0.14, 0.14, 0.3, 0.22, M.trim));
      if (style === 'main') triangle(F, u, head + 0.46, n, w + 0.7, 0.45, 0.24, M.trim);
      if (style === 'main') fbox(F, u, sill - 0.5, n + 0.02, w + 0.1, 0.55, 0.06, M.trim); // apron panel
    }
  }

  /* ── walls with real openings + matching collision ── */
  function wall(F, u0, u1, y0, y1, t, openings = [], o = {}) {
    const outer = o.outer || M.plaster, inner = o.inner || M.plaster;
    const mats = [outer, outer, outer, outer, outer, outer];
    const oi = F.axis === 'x' ? (F.out > 0 ? 4 : 5) : (F.out > 0 ? 0 : 1);
    mats[oi ^ 1] = inner;
    const solid = (a, b, ya, yb) => {
      if (b - a < 0.02 || yb - ya < 0.02) return;
      const lo = F.c - t / 2, hi = F.c + t / 2;
      if (F.axis === 'x') bx(a, b, ya, yb, lo, hi, mats, { col: true });
      else bx(lo, hi, ya, yb, a, b, mats, { col: true });
      if (o.rustic) for (let y = y0 + 0.62; y < y1 - 0.3; y += 0.56) {
        const c0 = Math.max(ya, y), c1 = Math.min(yb, y + 0.48);
        if (c1 - c0 > 0.05) fbox(F, (a + b) / 2, (c0 + c1) / 2, t / 2 + 0.035, b - a, c1 - c0, 0.07, M.base);
      }
    };
    let cur = u0;
    openings.filter(p => p.u > u0 && p.u < u1).sort((a, b) => a.u - b.u).forEach(p => {
      const a = p.u - p.w / 2, b = p.u + p.w / 2;
      solid(cur, a, y0, y1); solid(a, b, y0, p.sill); solid(a, b, p.head, y1);
      if (p.kind === 'window') {
        windowUnit(F, p, t, o.style);
        const lo = F.c - 0.12, hi = F.c + 0.12;
        if (F.axis === 'x') collider(a, b, p.sill, p.head, lo, hi);
        else collider(lo, hi, p.sill, p.head, a, b);
      } else {                                        // doorway casing + threshold
        [-1, 1].forEach(s => [-1, 1].forEach(side =>
          fbox(F, p.u + s * (p.w / 2 + 0.1), (p.sill + p.head) / 2, side * (t / 2 + 0.04),
            0.2, p.head - p.sill, 0.09, side > 0 && o.rustic !== undefined ? M.trim : M.woodDark)));
        [-1, 1].forEach(side => fbox(F, p.u, p.head + 0.14, side * (t / 2 + 0.07), p.w + 0.6, 0.28, 0.15, M.trim));
        fbox(F, p.u, p.sill + 0.008, 0, p.w, 0.016, t + 0.04, M.trim);
      }
      cur = b;
    });
    solid(cur, u1, y0, y1);
  }

  /* ── interactive doors (swing or slide) ── */
  function door(F, u, y, w, h, { double = false, slide = false, mat = M.woodDark, bars = false } = {}) {
    const root = new THREE.Group();
    root.position.copy(fpos(F, u, y, 0));
    root.rotation.y = faceRot(F);
    root.updateMatrix();
    group.add(root);
    const state = { t: 0, target: 0, leaves: [], slide, root };
    root.userData = { interactive: 'door', door: state };
    const leafW = double ? w / 2 : w;
    const part = (p, g, m, x, py, z) => {
      const mesh = new THREE.Mesh(g, m); mesh.position.set(x, py, z);
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.userData.interactive = 'door'; p.add(mesh); return mesh;
    };
    (double ? [-1, 1] : [-1]).forEach(side => {
      const pivot = new THREE.Group();
      pivot.position.x = side * w / 2;
      root.add(pivot);
      const cx = -side * leafW / 2;                   // leaf centre relative to hinge
      if (bars) {
        for (let x = -leafW / 2 + 0.06; x < leafW / 2; x += 0.14) part(pivot, cyl(0.022, 0.022, h, 8), M.iron, cx + x, h / 2, 0);
        [0.08, h * 0.5, h - 0.08].forEach(py => part(pivot, ubox(leafW, 0.08, 0.07), M.iron, cx, py, 0));
      } else {
        part(pivot, ubox(leafW - 0.02, h - 0.02, 0.09), mat, cx, h / 2, 0);
        [-1, 1].forEach(z => {                         // raised panels both sides
          [[h * 0.2, h * 0.24], [h * 0.52, h * 0.28], [h * 0.82, h * 0.2]].forEach(([py, ph]) => {
            part(pivot, ubox(leafW * 0.7, ph, 0.03), mat, cx, py, z * 0.055);
            part(pivot, ubox(leafW * 0.54, ph * 0.72, 0.03), M.wood, cx, py, z * 0.07);
          });
          part(pivot, new THREE.SphereGeometry(0.06, 12, 8), M.gold, cx - side * leafW * 0.38, 1.05, z * 0.12);
        });
      }
      state.leaves.push({ pivot, side, leafW });
    });
    const local = (x0, x1, z0, z1) =>
      new THREE.Box3(V(x0, 0, z0), V(x1, h, z1)).applyMatrix4(root.matrix);
    const rec = b => { const r = collider(0, 1, 0, 1, 0, 1); r.local.copy(b); return r; };
    state.closed = rec(local(-w / 2, w / 2, -0.08, 0.08));
    state.open = state.leaves.map(l => {
      const hx = l.side * w / 2;
      const r = rec(slide
        ? local(hx + l.side * -leafW + leafW, hx + 2 * leafW, 0.1, 0.2)
        : local(hx - 0.07, hx + 0.07, -leafW, 0));
      r.active = false; return r;
    });
    doors.push(state);
    return state;
  }

  /* ── classical elements ── */
  function column(x, z, y0, h, r, solid = true) {
    add(ubox(r * 2.8, 0.25, r * 2.8), M.trim, x, y0 + 0.125, z);
    [[1.22, 0.33], [1.1, 0.52]].forEach(([k, dy]) =>
      add(new THREE.TorusGeometry(r * k, r * 0.14, 8, 32), M.trim, x, y0 + dy, z, Math.PI / 2));
    const capH = r * 2.1, sh = h - capH - 0.85;
    const shaft = new THREE.CylinderGeometry(1, 1, sh, 96, 10, true);
    const p = shaft.attributes.position;
    for (let i = 0; i < p.count; i++) {              // fluting + entasis
      const px = p.getX(i), pz = p.getZ(i), t = p.getY(i) / sh + 0.5;
      const a = Math.atan2(pz, px);
      const rad = r * (1 - 0.14 * t * t) * (1 - 0.07 * Math.pow(Math.abs(Math.sin(a * 12)), 0.6));
      p.setX(i, Math.cos(a) * rad); p.setZ(i, Math.sin(a) * rad);
    }
    shaft.computeVertexNormals();
    add(scaleUV(shaft, 6.28 * r, sh), M.trim, x, y0 + 0.6 + sh / 2, z);
    const top = y0 + 0.6 + sh;
    add(new THREE.TorusGeometry(r * 0.9, r * 0.09, 8, 32), M.trim, x, top, z, Math.PI / 2);
    add(cyl(r * 1.2, r * 0.85, capH, 24), M.trim, x, top + capH / 2, z);
    for (let tier = 0; tier < 2; tier++) for (let i = 0; i < 10; i++) {   // acanthus
      const a = (i + tier * 0.5) / 10 * Math.PI * 2;
      const rr = r * (0.94 + tier * 0.14), ly = top + capH * (0.22 + tier * 0.3);
      const leaf = new THREE.SphereGeometry(1, 8, 6);
      leaf.scale(r * 0.2, capH * 0.24, r * 0.1);
      leaf.rotateX(0.3);
      add(leaf, M.trim, x + Math.sin(a) * rr, ly, z + Math.cos(a) * rr, 0, a, 0);
      add(new THREE.SphereGeometry(r * 0.1, 8, 6), M.trim,
        x + Math.sin(a) * rr * 1.13, ly + capH * 0.2, z + Math.cos(a) * rr * 1.13);
    }
    for (const sx of [-1, 1]) for (const sz of [-1, 1])   // corner volutes
      add(new THREE.TorusGeometry(r * 0.17, r * 0.08, 8, 14), M.trim,
        x + sx * r, top + capH * 0.86, z + sz * r, 0, Math.atan2(sx, sz) + Math.PI / 2, 0);
    add(ubox(r * 2.7, 0.25, r * 2.7), M.trim, x, y0 + h - 0.125, z);
    if (solid) collider(x - r, x + r, y0, y0 + h, z - r, z + r);
  }

  const balusterGeo = new THREE.LatheGeometry(
    [[0.09, 0], [0.09, 0.05], [0.05, 0.09], [0.11, 0.24], [0.085, 0.36], [0.04, 0.55], [0.085, 0.66], [0.085, 0.7]]
      .map(([x, y]) => new THREE.Vector2(x, y)), 8);
  function balustrade(x0, z0, x1, z1, y, col = true) {
    const alongX = Math.abs(x1 - x0) > Math.abs(z1 - z0);
    const len = alongX ? x1 - x0 : z1 - z0;
    const rail = (ya, yb, w) => alongX
      ? bx(x0, x1, ya, yb, z0 - w / 2, z0 + w / 2, M.trim)
      : bx(x0 - w / 2, x0 + w / 2, ya, yb, z0, z1, M.trim);
    rail(y, y + 0.2, 0.34); rail(y + 0.9, y + 1.05, 0.36);
    const n = Math.floor(len / 0.34);
    for (let i = 0; i <= n; i++) {
      const d = i * len / n, x = alongX ? x0 + d : x0, z = alongX ? z0 : z0 + d;
      if (i % 9 === 0 || i === n) {
        add(ubox(0.4, 1.12, 0.4), M.trim, x, y + 0.56, z);
        add(ubox(0.5, 0.1, 0.5), M.trim, x, y + 1.17, z);
      } else add(balusterGeo.clone(), M.trim, x, y + 0.2, z);
    }
    if (col) {
      if (alongX) collider(x0, x1, y, y + 1.2, z0 - 0.2, z0 + 0.2);
      else collider(x0 - 0.2, x0 + 0.2, y, y + 1.2, z0, z1);
    }
  }

  /* ── floor slabs with rectangular holes ── */
  function slab(y, top, bottom, holes = []) {
    const xs = [-30, -21, -9, 9, 21, 30], zs = [-12, 12, 13];
    holes.forEach(h => { xs.push(h[0], h[1]); zs.push(h[2], h[3]); });
    const uniq = a => [...new Set(a)].sort((p, q) => p - q);
    const X = uniq(xs), Z = uniq(zs);
    for (let i = 0; i < X.length - 1; i++) for (let j = 0; j < Z.length - 1; j++) {
      const cx = (X[i] + X[i + 1]) / 2, cz = (Z[j] + Z[j + 1]) / 2;
      if (cz > 12 && Math.abs(cx) < 21) continue;
      if (holes.some(h => cx > h[0] && cx < h[1] && cz > h[2] && cz < h[3])) continue;
      const mat = typeof top === 'function' ? top(cx) : top;
      bx(X[i], X[i + 1], y - 0.35, y, Z[j], Z[j + 1], [M.trim, M.trim, mat, bottom, M.trim, M.trim], { floor: true });
    }
  }

  /* ═════════════════════════════ EXTERIOR SHELL ═══════════════════════════ */
  const FRONT = { axis: 'x', c: 12, out: 1 }, PAV = { axis: 'x', c: 13, out: 1 };
  const REAR = { axis: 'x', c: -12, out: -1 };
  const LEFT = { axis: 'z', c: -30, out: -1 }, RIGHT = { axis: 'z', c: 30, out: 1 };
  const RET_L = { axis: 'z', c: -21, out: 1 }, RET_R = { axis: 'z', c: 21, out: -1 };
  const faces = [[PAV, -30.3, -20.7], [FRONT, -21, 21], [PAV, 20.7, 30.3], [REAR, -30.3, 30.3],
  [LEFT, -11.7, 12.7], [RIGHT, -11.7, 12.7], [RET_L, 12.3, 12.7], [RET_R, 12.3, 12.7]];

  const win = (u, w, sill, head) => ({ u, w, sill, head, kind: 'window' });
  const gap = (u, w, sill, head) => ({ u, w, sill, head, kind: 'door' });
  const wings = [12.8, 16, 19.2, 23.5, 27.5].flatMap(x => [-x, x]);
  const rearX = [12, 16, 20, 24, 27.5].flatMap(x => [-x, x]);
  const sideZ = [-8, -3, 2, 7];
  const storeys = [
    { y0: 0, y1: 4.5, sill: 1.3, head: 3.3, w: 1.5, style: 'ground' },
    { y0: 4.5, y1: 10.5, sill: 5.7, head: 8.7, w: 1.55, style: 'main' },
    { y0: 10.5, y1: 15.5, sill: 11.5, head: 13.8, w: 1.45, style: 'upper' }
  ];
  storeys.forEach((s, lvl) => {
    const ws = u => win(u, s.w, s.sill, s.head);
    faces.forEach(([F, a, b]) => {
      let o = [];
      if (F === FRONT) {
        o = wings.map(ws);
        if (lvl === 1) o.push(...[-7.6, 7.6].map(ws), ...[-3.8, 0, 3.8].map(u => gap(u, 2.2, 4.5, 8.6)));
        if (lvl === 2) o.push(...[-7.6, -3.8, 0, 3.8, 7.6].map(ws));
      } else if (F === PAV) o = wings.map(ws);
      else if (F === REAR) {
        o = rearX.map(ws);
        o.push(lvl === 0 ? gap(-7, 2.2, 0, 3.2) : ws(-7), ws(7));
      } else if (F === LEFT || F === RIGHT) {
        o = sideZ.map(ws);
        if (lvl === 0 && F === LEFT) o[2] = gap(2, 1.6, 0, 3.0);
      }
      wall(F, a, b, s.y0, s.y1, 0.6, o,
        { outer: lvl === 0 ? M.base : M.stone, inner: M.plaster, rustic: lvl === 0, style: s.style });
    });
  });
  // exterior doors
  [-3.8, 0, 3.8].forEach(u => {
    door(FRONT, u, 4.5, 2.2, 3.35, { double: true });
    fbox(FRONT, u, 7.92, 0, 2.2, 0.14, 0.2, M.woodDark);
    fbox(FRONT, u, 8.3, 0, 2.2, 0.6, 0.03, M.glass);
    [-0.55, 0, 0.55].forEach(d => fbox(FRONT, u + d, 8.3, 0, 0.05, 0.6, 0.07, M.frame));
    collider(u - 1.1, u + 1.1, 7.85, 8.6, 11.9, 12.1);
  });
  door(REAR, -7, 0, 2.2, 3.2, { double: true });
  door(LEFT, 2, 0, 1.6, 3.0);

  // belt courses, main cornice, dentils and pilasters
  faces.forEach(([F, a, b]) => {
    const mid = (a + b) / 2, len = b - a;
    const band = (y, h, proj) => fbox(F, mid, y, 0.3 + proj / 2, len + (len > 1 ? proj : 0), h, proj, M.trim);
    band(4.33, 0.34, 0.28); band(4.08, 0.16, 0.14);
    band(10.35, 0.24, 0.14);
    band(14.55, 0.5, 0.12); band(15.1, 0.18, 0.3); band(15.42, 0.3, 0.75); band(15.68, 0.22, 0.95);
    for (let u = a + 0.25; u < b - 0.1; u += 0.48)
      if (!(F === FRONT && Math.abs(u) < 10.8)) fbox(F, u, 14.91, 0.46, 0.24, 0.2, 0.32, M.trim);
  });
  function pilaster(F, u) {
    fbox(F, u, 9.45, 0.39, 0.7, 9.6, 0.18, M.trim);
    fbox(F, u, 4.75, 0.42, 0.95, 0.5, 0.26, M.trim);
    fbox(F, u, 14.05, 0.43, 0.9, 0.45, 0.28, M.trim);
    fbox(F, u, 13.74, 0.4, 0.8, 0.14, 0.2, M.trim);
  }
  [-20.3, -17.6, -14.4, -11.4, 11.4, 14.4, 17.6, 20.3].forEach(u => pilaster(FRONT, u));
  [-29.5, -25.5, -21.6, 21.6, 25.5, 29.5].forEach(u => pilaster(PAV, u));
  [-11.2, -5.5, -0.5, 4.5, 12.2].forEach(u => { pilaster(LEFT, u); pilaster(RIGHT, u); });

  /* ═══════════════════════════ PORTICO + STAIRS ═══════════════════════════ */
  // podium
  bx(-11, 11, 0, 4.5, 12.3, 17.2, [M.base, M.base, M.paving, M.base, M.base, M.base], { floor: true });
  collider(-11, 11, 0, 4.45, 12.3, 17.2);
  for (let y = 0.6; y < 4; y += 0.56) {
    [-1, 1].forEach(s => {
      bx(s * 11 - 0.07, s * 11 + 0.07, y, y + 0.48, 12.3, 17.2, M.base);
      bx(Math.min(s * 9.2, s * 11), Math.max(s * 9.2, s * 11), y, y + 0.48, 17.2, 17.28, M.base);
    });
  }
  bx(-11.2, 11.2, 4.14, 4.46, 17.1, 17.4, M.trim);
  // 25-step grand staircase
  for (let i = 0; i < 25; i++) {
    const top = (i + 1) * 0.18, z1 = 25.7 - i * 0.34, z0 = z1 - 0.34;
    bx(-8, 8, 0, top, z0, z1, M.trim, { floor: true });
    bx(-8, 8, top - 0.04, top + 0.004, z1 - 0.02, z1 + 0.045, M.paving);   // nosing
  }
  [-1, 1].forEach(s => {
    const a = Math.min(s * 8, s * 9.3), b = Math.max(s * 8, s * 9.3);
    for (let k = 0; k < 5; k++) {                       // stepped cheek walls
      const z1 = 25.9 - k * 1.74, z0 = z1 - 1.74, top = (k + 1) * 0.9 + 0.55;
      bx(a, b, 0, top, z0, z1, M.base, { col: true });
      bx(a - 0.1, b + 0.1, top, top + 0.18, z0, z1 + 0.1, M.trim);
    }
    balustrade(s * 10.85, 12.5, s * 10.85, 17.0, 4.5);
    balustrade(Math.min(s * 9.3, s * 10.65), 17.0, Math.max(s * 9.3, s * 10.65), 17.0, 4.5);
    collider(Math.min(s * 8, s * 9.3), Math.max(s * 8, s * 9.3), 4.5, 5.7, 17.1, 17.3);
    for (let y = 0; y < 1; y++) {                       // handrail on each side
      const len = Math.hypot(8.5, 4.5);
      add(cyl(0.05, 0.05, len, 8), M.iron, s * 7.75, 3.25, 21.45, -Math.atan2(8.5, 4.5), 0, 0);
      for (let i = 1; i < 25; i += 4)
        add(cyl(0.035, 0.035, 1, 8), M.iron, s * 7.75, (i + 1) * 0.18 + 0.5, 25.53 - i * 0.34);
    }
  });
  // columns + wall pilasters behind
  [-9.5, -5.7, -1.9, 1.9, 5.7, 9.5].forEach(x => {
    column(x, 16, 4.5, 9.5, 0.55);
    pilaster(FRONT, x);
  });
  // entablature, coffered ceiling and roof
  bx(-10.4, 10.4, 14, 14.55, 15.35, 16.6, M.trim);
  bx(-10.3, 10.3, 14.55, 15.2, 15.4, 16.55, M.trim);
  [-1, 1].forEach(s => bx(Math.min(s * 9.2, s * 10.35), Math.max(s * 9.2, s * 10.35), 14, 15.2, 12.3, 15.4, M.trim));
  bx(-10.3, 10.3, 14.75, 15.2, 12.3, 15.4, M.plaster);
  for (let x = -9.5; x <= 9.5; x += 1.9) bx(x - 0.1, x + 0.1, 14.55, 14.75, 12.3, 15.4, M.trim);
  for (let x = -10.1; x <= 10.1; x += 0.48) bx(x - 0.12, x + 0.12, 15.0, 15.2, 16.55, 16.9, M.trim);
  bx(-11, 11, 15.2, 15.5, 12.3, 17.05, M.trim);
  bx(-11.3, 11.3, 15.5, 15.75, 12.3, 17.3, M.trim);
  triangle({ axis: 'x', c: 0, out: 1 }, 0, 15.75, 16.05, 21.6, 3.3, 0.4, M.trim);
  const ang = Math.atan2(3.45, 11.2), slope = Math.hypot(11.2, 3.45);
  [-1, 1].forEach(s => {
    add(ubox(slope + 0.2, 0.28, 0.95), M.trim, s * 5.6, 17.65, 16.8, 0, 0, -s * ang);
    add(ubox(slope, 0.14, 0.7), M.trim, s * 5.6, 17.42, 16.65, 0, 0, -s * ang);
    add(ubox(slope + 0.1, 0.18, 5.4), M.dome, s * 5.6, 17.75, 13.9, 0, 0, -s * ang);
  });
  // tympanum relief: central cartouche + reclining figures
  add(new THREE.TorusGeometry(0.75, 0.14, 10, 32), M.trim, 0, 17.05, 16.52);
  add(new THREE.CircleGeometry(0.66, 32), M.seal, 0, 17.05, 16.49);
  [-1, 1].forEach(s => [[1.7, 1.5], [3.1, 1.1], [4.5, 0.85], [5.9, 0.55], [7.2, 0.35]].forEach(([x, h], i) => {
    add(new THREE.CapsuleGeometry(0.17 + h * 0.08, h, 4, 8), M.trim,
      s * x, 16.0 + h * 0.55, 16.52, 0, 0, s * (0.15 + i * 0.28));
    add(new THREE.SphereGeometry(0.17, 10, 8), M.trim, s * (x - 0.2), 16.3 + h, 16.55);
  }));
  [[0, 19.2], [-11, 15.95], [11, 15.95]].forEach(([x, y]) => {   // acroteria
    add(ubox(0.6, 0.35, 0.6), M.trim, x, y, 16.8);
    add(new THREE.ConeGeometry(0.28, 0.9, 10), M.trim, x, y + 0.6, 16.8);
  });
  if (opt.inscription) {
    const mat = canvasMat(2048, 128, (c, w, h) => {
      c.clearRect(0, 0, w, h); c.font = '600 88px Georgia'; c.textAlign = 'center'; c.textBaseline = 'middle';
      const text = opt.inscription.split('').join('\u2009\u2009');
      c.fillStyle = 'rgba(255,250,230,0.9)'; c.fillText(text, w / 2 + 3, h / 2 + 4);
      c.fillStyle = '#5c5344'; c.fillText(text, w / 2, h / 2);
    }, { transparent: true });
    add(new THREE.PlaneGeometry(10, 0.62), mat, 0, 14.87, 16.57);
  }

  /* ═══════════════════════ FLOORS, ROOF, PARAPET ═════════════════════════ */
  const SHAFT = [-4.15, 4.15, -11.7, -6.6], ATRIUM = [-3.5, 3.5, -3.5, 3.5];
  slab(0.02, M.marble, M.trim);
  slab(4.5, x => x > 9 ? M.wood : M.marble, M.plaster, [SHAFT]);
  slab(10.5, x => Math.abs(x) > 9 ? M.wood : M.marble, M.plaster, [SHAFT, ATRIUM]);
  slab(15.5, M.roofing, M.plaster, [SHAFT, ATRIUM]);

  // parapet balustrades
  [-1, 1].forEach(s => {
    const o = (a, b) => [Math.min(s * a, s * b), Math.max(s * a, s * b)];
    let [a, b] = o(11.5, 20.8); balustrade(a, 12.15, b, 12.15, 15.8);
    [a, b] = o(20.8, 30.15); balustrade(a, 13.15, b, 13.15, 15.8);
    balustrade(s * 30.15, -12.15, s * 30.15, 13.15, 15.8);
    balustrade(s * 20.85, 12.15, s * 20.85, 13.15, 15.8);
    [-30, -21, 21, 30].forEach(x => {                 // urns on pavilion corners
      if (Math.sign(x) !== s) return;
      add(cyl(0.34, 0.16, 0.55, 14), M.trim, x, 17.35, 13.15);
      add(new THREE.SphereGeometry(0.24, 14, 10), M.trim, x, 17.72, 13.15);
    });
  });
  balustrade(-30.15, -12.15, 30.15, -12.15, 15.8);
  faces.forEach(([F, a, b]) => fbox(F, (a + b) / 2, 15.65, 0, b - a, 0.3, 0.6, M.trim));
  collider(-30.4, -11.3, 15.5, 16.2, 11.95, 12.35); collider(11.3, 30.4, 15.5, 16.2, 11.95, 12.35);
  collider(-11.5, 11.5, 15.5, 19, 11.6, 12.0);

  // roof plant: HVAC, fans, vents, duct runs, water tank, chimneys
  [[-23, -5], [-17, -5], [18, -5], [23, 3]].forEach(([x, z]) => {
    bx(x - 1.5, x + 1.5, 15.62, 16.9, z - 1.1, z + 1.1, M.steel, { col: true });
    [-0.8, 0.8].forEach(d => {
      add(cyl(0.6, 0.6, 0.12, 24), M.black, x + d, 16.96, z);
      for (let a = 0; a < 3; a++) add(ubox(1.1, 0.03, 0.08), M.steel, x + d, 17.04, z, 0, a * Math.PI / 3, 0);
    });
    for (let y = 15.8; y < 16.8; y += 0.14) bx(x - 1.3, x + 1.3, y, y + 0.05, z + 1.1, z + 1.14, M.iron);
    bx(x - 0.3, x + 0.3, 15.5, 16.0, z + 1.1, z + 3.6, M.steel);
  });
  [[-13, 5], [-26, 6], [13, 6], [14, -8], [27, -8]].forEach(([x, z]) => {
    add(cyl(0.16, 0.16, 1, 12), M.steel, x, 16, z);
    add(cyl(0.34, 0.34, 0.18, 12), M.steel, x, 16.6, z);
  });
  add(cyl(1.6, 1.6, 2.4, 28), M.dome, -25, 17.5, 3);
  add(new THREE.ConeGeometry(1.75, 0.7, 28), M.dome, -25, 19.05, 3);
  for (const dx of [-1, 1]) for (const dz of [-1, 1]) add(cyl(0.09, 0.09, 0.8, 8), M.iron, -25 + dx, 15.9, 3 + dz);
  collider(-26.6, -23.4, 15.5, 19, 1.4, 4.6);
  [[-19, 7], [19, 7]].forEach(([x, z]) => {
    bx(x - 0.7, x + 0.7, 15.5, 18, z - 0.5, z + 0.5, M.stone, { col: true });
    bx(x - 0.85, x + 0.85, 18, 18.2, z - 0.65, z + 0.65, M.trim);
  });
  // downpipes on rear
  [-29, -18, -10, 10, 18, 29].forEach(x => {
    add(cyl(0.09, 0.09, 15, 10), M.iron, x, 7.6, -12.45);
    add(ubox(0.35, 0.4, 0.3), M.iron, x, 15.1, -12.45);
  });

  /* ═══════════════════════════════ DOME ═══════════════════════════════════ */
  [-1, 1].forEach(s => {
    bx(-6, 6, 15.5, 18, s * 5 - 0.3, s * 5 + 0.3, M.stone, { col: true });
    bx(s * 6 - 0.3, s * 6 + 0.3, 15.5, 18, -4.7, 4.7, M.stone, { col: true });
    bx(-6.55, 6.55, 17.8, 18.15, s * 5.2 - 0.35, s * 5.2 + 0.35, M.trim);
    bx(s * 6.2 - 0.35, s * 6.2 + 0.35, 17.8, 18.15, -4.85, 4.85, M.trim);
    [-3.6, -1.2, 1.2, 3.6].forEach(x => {
      bx(x - 0.55, x + 0.55, 16.3, 17.4, s * 5.3 - 0.03, s * 5.3 + 0.03, M.black);
      bx(x - 0.7, x + 0.7, 17.4, 17.55, s * 5.3 - 0.12, s * 5.3 + 0.12, M.trim);
    });
  });
  const deck = new THREE.Shape();
  deck.moveTo(-6, -5); deck.lineTo(6, -5); deck.lineTo(6, 5); deck.lineTo(-6, 5); deck.closePath();
  const hole = new THREE.Path(); hole.absarc(0, 0, 4.2, 0, Math.PI * 2, true); deck.holes.push(hole);
  add(new THREE.ExtrudeGeometry(deck, { depth: 0.25, bevelEnabled: false, curveSegments: 48 }), M.trim, 0, 18.15, 0, Math.PI / 2);

  const inside = M.plaster.clone(); inside.side = THREE.BackSide;
  add(cyl(4.55, 4.55, 5, 64, true), M.stone, 0, 20.5, 0);
  add(cyl(4.2, 4.2, 5, 64, true), inside, 0, 20.5, 0);
  const ring = (r, tube, y, mat = M.trim) =>
    add(new THREE.TorusGeometry(r, tube, 8, 72), mat, 0, y, 0, Math.PI / 2);
  ring(4.7, 0.2, 18.3); ring(4.25, 0.14, 18.2); ring(4.25, 0.18, 23);
  for (let i = 0; i < 16; i++) {
    const a = i / 16 * Math.PI * 2, am = a + Math.PI / 16;
    column(Math.sin(a) * 5.1, Math.cos(a) * 5.1, 18.15, 4.6, 0.24, false);
    const pane = (r, ry, mat) => {                     // arched drum windows, inside and out
      const s = new THREE.Shape();
      s.moveTo(-0.48, 0); s.lineTo(0.48, 0); s.lineTo(0.48, 2.3);
      s.absarc(0, 2.3, 0.48, 0, Math.PI, false); s.closePath();
      add(new THREE.ShapeGeometry(s, 16), mat, Math.sin(am) * r, 18.9, Math.cos(am) * r, 0, ry, 0);
    };
    pane(4.575, am, M.black);
    pane(4.17, am + Math.PI, M.screen);
    const px = Math.sin(am) * 4.62, pz = Math.cos(am) * 4.62;
    add(new THREE.TorusGeometry(0.56, 0.09, 8, 20, Math.PI), M.trim, px, 21.2, pz, 0, am, 0);
    add(ubox(0.06, 2.6, 0.04), M.frame, px, 20.2, pz, 0, am, 0);
    add(ubox(1.25, 0.14, 0.2), M.trim, px, 18.84, pz, 0, am, 0);
  }
  add(cyl(5.5, 5.5, 0.35, 64), M.trim, 0, 22.95, 0);    // disc hides drum top from outside
  add(cyl(5.7, 5.5, 0.25, 64), M.trim, 0, 23.25, 0);
  add(cyl(4.6, 4.6, 1.2, 64, true), M.stone, 0, 23.9, 0);
  ring(4.65, 0.16, 24.5);
  for (let i = 0; i < 16; i++) {
    const a = (i + 0.5) / 16 * Math.PI * 2;
    add(new THREE.TorusGeometry(0.28, 0.08, 8, 20), M.trim, Math.sin(a) * 4.66, 23.9, Math.cos(a) * 4.66, 0, a, 0);
    add(new THREE.CircleGeometry(0.25, 20), M.black, Math.sin(a) * 4.63, 23.9, Math.cos(a) * 4.63, 0, a, 0);
  }
  const DR = 4.5, DH = 5.6, DY = 24.5, aMax = Math.acos(1.25 / DR);
  const profile = [];
  for (let i = 0; i <= 28; i++) {
    const a = i / 28 * aMax;
    profile.push(new THREE.Vector2(DR * Math.cos(a), DH * Math.sin(a)));
  }
  add(scaleUV(new THREE.LatheGeometry(profile, 64), 28, 7), M.dome, 0, DY, 0);
  for (let i = 0; i < 16; i++) {                        // ribs
    const a = i / 16 * Math.PI * 2;
    const curve = new THREE.CatmullRomCurve3(profile.map(p =>
      V(Math.sin(a) * (p.x + 0.04), DY + p.y, Math.cos(a) * (p.x + 0.04))));
    add(new THREE.TubeGeometry(curve, 24, 0.09, 6), M.dome);
  }
  // interior dome shell (the ceiling seen from the rotunda)
  add(new THREE.SphereGeometry(4.2, 48, 20, 0, Math.PI * 2, 0, Math.PI / 2), inside, 0, 23, 0);
  for (let i = 0; i < 16; i++)
    add(new THREE.TorusGeometry(4.15, 0.06, 6, 24, Math.PI / 2), M.gold, 0, 23, 0, 0, i / 16 * Math.PI * 2, 0);
  // lantern
  const LY = DY + DH * Math.sin(aMax);
  add(cyl(1.55, 1.6, 0.35, 32), M.trim, 0, LY + 0.1, 0);
  add(cyl(0.85, 0.85, 2, 24), M.stone, 0, LY + 1.25, 0);
  for (let i = 0; i < 8; i++) {
    const a = i / 8 * Math.PI * 2, am = a + Math.PI / 8;
    add(cyl(0.11, 0.13, 2, 12), M.trim, Math.sin(a) * 1.2, LY + 1.25, Math.cos(a) * 1.2);
    add(new THREE.PlaneGeometry(0.36, 1.35), M.black, Math.sin(am) * 0.87, LY + 1.2, Math.cos(am) * 0.87, 0, am, 0);
  }
  add(cyl(1.45, 1.4, 0.3, 32), M.trim, 0, LY + 2.4, 0);
  add(new THREE.SphereGeometry(1.15, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2), M.dome, 0, LY + 2.55, 0);
  add(cyl(0.18, 0.3, 0.7, 12), M.trim, 0, LY + 3.95, 0);
  add(new THREE.SphereGeometry(0.28, 20, 14), M.gold, 0, LY + 4.5, 0);
  add(cyl(0.03, 0.06, 1.4, 8), M.gold, 0, LY + 5.35, 0);

  /* ═════════════════════════ INTERIOR STRUCTURE ══════════════════════════ */
  const levels = [{ y: 0.02, c: 4.15 }, { y: 4.5, c: 10.15 }, { y: 10.5, c: 15.15 }];
  levels.forEach(({ y, c }) => {
    [-9, 9].forEach(x => {
      wall({ axis: 'z', c: x, out: 1 }, -11.7, 11.7, y, c, 0.3, [gap(0, 2.4, y, y + 3.2)]);
      door({ axis: 'z', c: x, out: x < 0 ? 1 : -1 }, 0, y, 2.4, 3.2, { double: true });
    });
    // baseboards + crown moulding
    [[REAR, -29.7, 29.7], [LEFT, -11.7, 11.7], [RIGHT, -11.7, 11.7]].forEach(([F, a, b]) => {
      fbox(F, (a + b) / 2, c - 0.12, -0.38, b - a, 0.22, 0.16, M.trim);
      let segs = [[a, b]];
      if (y < 1 && F === REAR) segs = [[a, -8.3], [-5.7, b]];
      if (y < 1 && F === LEFT) segs = [[a, 1], [3, b]];
      segs.forEach(([p, q]) => fbox(F, (p + q) / 2, y + 0.11, -0.33, q - p, 0.22, 0.06, M.woodDark));
    });
  });
  wall({ axis: 'z', c: 19.5, out: 1 }, -11.7, 11.7, 10.5, 15.15, 0.25, [gap(0, 1.6, 10.5, 13.6)]);
  door({ axis: 'z', c: 19.5, out: -1 }, 0, 10.5, 1.6, 3.1);

  /* ── switchback stairwell: ground → main → upper → roof ── */
  [[0.02, 4.5], [4.5, 10.5], [10.5, 15.5]].forEach(([a, b]) => {
    const half = (b - a) / 2, n = Math.ceil(half / 0.21), rise = half / n, tread = 3.8 / n;
    for (let i = 0; i < n; i++) {
      const ya = a + (i + 1) * rise, za = -6.6 - (i + 1) * tread;
      bx(-4, -0.15, ya - 0.34, ya, za, za + tread, M.marble, { floor: true });
      const yb = a + half + (i + 1) * rise, zb = -10.4 + i * tread;
      bx(0.15, 4, yb - 0.34, yb, zb, zb + tread, M.marble, { floor: true });
    }
    bx(-4, 4, a + half - 0.25, a + half, -11.7, -10.4, M.marble, { floor: true });
    const len = Math.hypot(3.8, half), tilt = Math.atan2(half, 3.8);
    add(cyl(0.05, 0.05, len, 8), M.gold, -0.2, a + half / 2 + 1, -8.5, Math.PI / 2 - tilt + Math.PI, 0, 0);
    add(cyl(0.05, 0.05, len, 8), M.gold, 0.2, a + half * 1.5 + 1, -8.5, Math.PI / 2 - tilt, 0, 0);
    for (let k = 0; k <= 4; k++) {
      const z = -6.6 - k * 0.95;
      add(cyl(0.025, 0.025, 1, 6), M.iron, -0.2, a + half * k / 4 + 0.5, z);
      add(cyl(0.025, 0.025, 1, 6), M.iron, 0.2, b - half * k / 4 + 0.5, z);
    }
  });
  collider(-0.15, 0.15, 0, 16.5, -10.4, -6.6);
  [-4.3, 4.3].forEach(x => bx(x - 0.15, x + 0.15, 0, 15.5, -11.7, -6.6, M.plaster, { col: true }));
  // headhouse on roof with a sliding door
  const HH = { axis: 'x', c: -5.6, out: 1 };
  wall(HH, -4.45, 4.45, 15.5, 18.5, 0.25, [gap(1.9, 1.5, 15.5, 18)], { outer: M.stone });
  door(HH, 1.9, 15.5, 1.5, 2.5, { slide: true, mat: M.frame });
  [-4.3, 4.3].forEach(x => bx(x - 0.15, x + 0.15, 15.5, 18.5, -11.85, -5.72, M.stone, { col: true }));
  bx(-4.45, 4.45, 15.5, 18.5, -11.95, -11.7, M.stone, { col: true });
  bx(-4.65, 4.65, 18.5, 18.75, -12.1, -5.35, M.trim);

  // atrium railings (upper floor) with brass cap
  balustrade(-3.65, -3.65, 3.65, -3.65, 10.5); balustrade(-3.65, 3.65, 3.65, 3.65, 10.5);
  balustrade(-3.65, -3.65, -3.65, 3.65, 10.5); balustrade(3.65, -3.65, 3.65, 3.65, 10.5);
  // interior rotunda columns
  [-4.6, 4.6].forEach(x => [-4.6, 4.6].forEach(z => {
    column(x, z, 4.5, 5.65, 0.34);
    column(x, z, 10.5, 4.65, 0.28);
  }));

  /* ═════════════════════════ FURNITURE & PROPS ════════════════════════════ */
  // parts: [geometry, material, x, y, z]. Pickable props stay separate meshes.
  function prop(parts, x, y, z, ry = 0, pickable = false, name = 'prop') {
    if (!pickable) {
      const m = new THREE.Matrix4().makeRotationY(ry).setPosition(x, y, z);
      parts.forEach(([g, mat, px = 0, py = 0, pz = 0]) => {
        const c = clean(g.clone()); c.translate(px, py, pz); c.applyMatrix4(m); push(c, mat);
      });
      return null;
    }
    const obj = new THREE.Group();
    obj.name = name; obj.position.set(x, y, z); obj.rotation.y = ry;
    parts.forEach(([g, mat, px = 0, py = 0, pz = 0]) => {
      const mesh = new THREE.Mesh(g, mat);
      mesh.position.set(px, py, pz); mesh.castShadow = mesh.receiveShadow = true;
      obj.add(mesh);
    });
    obj.userData.pickable = true;
    group.add(obj); pickables.push(obj);
    return obj;
  }
  const P = (w, h, d, mat, x, y, z) => [ubox(w, h, d), mat, x, y, z];
  const C = (rt, rb, h, mat, x, y, z, s = 14) => [cyl(rt, rb, h, s), mat, x, y, z];

  // chair faces +Z (backrest at -Z)
  const chair = (x, y, z, ry, pick = false, mat = M.leather) => prop([
    P(0.52, 0.09, 0.5, mat, 0, 0.47, 0), P(0.52, 0.6, 0.08, mat, 0, 0.84, -0.23),
    P(0.56, 0.06, 0.09, M.woodDark, 0, 1.16, -0.23),
    ...[-0.22, 0.22].flatMap(px => [-0.2, 0.2].map(pz => P(0.06, 0.43, 0.06, M.woodDark, px, 0.215, pz)))
  ], x, y, z, ry, pick, 'chair');

  function table(x, y, z, w, d, mat = M.woodDark, col = true) {
    bx(x - w / 2, x + w / 2, y + 0.73, y + 0.8, z - d / 2, z + d / 2, mat);
    bx(x - w / 2 + 0.08, x + w / 2 - 0.08, y + 0.62, y + 0.73, z - d / 2 + 0.08, z + d / 2 - 0.08, mat);
    [-1, 1].forEach(sx => [-1, 1].forEach(sz =>
      add(cyl(0.055, 0.04, 0.73, 10), mat, x + sx * (w / 2 - 0.12), y + 0.365, z + sz * (d / 2 - 0.12))));
    if (col) collider(x - w / 2, x + w / 2, y, y + 0.8, z - d / 2, z + d / 2);
  }
  const monitor = (x, y, z, ry) => prop([
    P(0.62, 0.38, 0.04, M.black, 0, 0.36, 0), P(0.56, 0.32, 0.005, M.screen, 0, 0.36, 0.024),
    P(0.07, 0.18, 0.05, M.black, 0, 0.09, -0.02), P(0.26, 0.02, 0.18, M.black, 0, 0.01, 0),
    P(0.45, 0.025, 0.16, M.black, 0, 0.012, 0.3)
  ], x, y, z, ry);
  const bankerLamp = (x, y, z) => prop([
    C(0.1, 0.12, 0.03, M.gold, 0, 0.015, 0), C(0.015, 0.015, 0.32, M.gold, 0, 0.18, 0),
    P(0.36, 0.09, 0.14, M.green, 0, 0.36, 0), P(0.3, 0.01, 0.1, M.lamp, 0, 0.31, 0)
  ], x, y, z);
  const book = (x, y, z, ry) => prop([
    P(0.24, 0.07, 0.32, [M.red, M.blue, M.green, M.leather][R() * 4 | 0], 0, 0.035, 0),
    P(0.23, 0.05, 0.31, M.white, 0.012, 0.035, 0)
  ], x, y, z, ry, true, 'book');
  const extinguisher = (x, y, z) => prop([
    C(0.11, 0.11, 0.5, M.red, 0, 0.25, 0), [new THREE.SphereGeometry(0.11, 14, 8), M.red, 0, 0.5, 0],
    C(0.03, 0.03, 0.1, M.black, 0, 0.64, 0), P(0.16, 0.03, 0.04, M.black, 0.04, 0.7, 0)
  ], x, y, z, 0, true, 'extinguisher');
  const bin = (x, y, z) => prop([
    C(0.2, 0.17, 0.5, M.iron, 0, 0.25, 0), [new THREE.TorusGeometry(0.2, 0.018, 8, 20).rotateX(Math.PI / 2), M.steel, 0, 0.5, 0]
  ], x, y, z, 0, true, 'bin');
  const crate = (x, y, z, ry = 0) => prop([
    P(0.5, 0.34, 0.38, M.cardboard, 0, 0.17, 0), P(0.53, 0.06, 0.41, M.cardboard, 0, 0.36, 0),
    P(0.2, 0.1, 0.005, M.white, 0, 0.2, 0.194)
  ], x, y, z, ry, true, 'archiveBox');
  const cone = (x, z) => prop([
    P(0.42, 0.05, 0.42, M.black, 0, 0.025, 0), C(0.04, 0.16, 0.65, M.orange, 0, 0.37, 0),
    C(0.082, 0.105, 0.11, M.white, 0, 0.39, 0)
  ], x, 0.06, z, 0, true, 'cone');
  const bench = (x, y, z, ry, w = 2.4) => {
    prop([
      P(w, 0.08, 0.5, M.wood, 0, 0.45, 0), P(w, 0.5, 0.07, M.wood, 0, 0.82, -0.24),
      ...[-w / 2 + 0.05, 0, w / 2 - 0.05].map(px => P(0.09, 0.66, 0.56, M.woodDark, px, 0.33, -0.01))
    ], x, y, z, ry);
    const q = Math.abs(Math.sin(ry)) > 0.5;
    collider(x - (q ? 0.3 : w / 2), x + (q ? 0.3 : w / 2), y, y + 1.05, z - (q ? w / 2 : 0.3), z + (q ? w / 2 : 0.3));
  };
  // bookcase: length along x (alongX) or z, books on both sides
  function bookcase(x, y, z, len, alongX, h = 2.6) {
    const w = alongX ? len : 0.6, d = alongX ? 0.6 : len;
    bx(x - w / 2, x + w / 2, y, y + 0.12, z - d / 2, z + d / 2, M.woodDark);
    for (let s = 0; s <= 4; s++) {
      const sy = y + 0.12 + s * (h - 0.18) / 4;
      bx(x - w / 2, x + w / 2, sy, sy + 0.05, z - d / 2, z + d / 2, M.woodDark);
      if (s === 4) continue;
      [-1, 1].forEach(side => {
        const g = scaleUV(new THREE.PlaneGeometry(len - 0.1, (h - 0.18) / 4 - 0.1), len / 2.4, 1);
        const off = side * 0.24;
        if (!M.books.map.wrapS || M.books.map.wrapS !== THREE.RepeatWrapping) {
          M.books.map.wrapS = THREE.RepeatWrapping; M.books.map.needsUpdate = true;
        }
        add(g, M.books, x + (alongX ? 0 : off), sy + 0.05 + ((h - 0.18) / 4 - 0.1) / 2, z + (alongX ? off : 0),
          0, alongX ? (side > 0 ? 0 : Math.PI) : side * Math.PI / 2, 0);
      });
    }
    [-1, 1].forEach(e => add(ubox(alongX ? 0.06 : 0.6, h, alongX ? 0.6 : 0.06), M.woodDark,
      x + (alongX ? e * len / 2 : 0), y + h / 2, z + (alongX ? 0 : e * len / 2)));
    add(ubox(alongX ? len : 0.08, h, alongX ? 0.08 : len), M.woodDark, x, y + h / 2, z);
    collider(x - w / 2, x + w / 2, y, y + h, z - d / 2, z + d / 2);
  }
  function flagStand(x, y, z, mat) {
    add(cyl(0.22, 0.26, 0.08, 16), M.gold, x, y + 0.04, z);
    add(cyl(0.025, 0.025, 2.6, 8), M.gold, x, y + 1.3, z);
    add(new THREE.SphereGeometry(0.07, 10, 8), M.gold, x, y + 2.65, z);
    const g = new THREE.PlaneGeometry(0.75, 1.3, 10, 6), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) p.setZ(i, Math.sin(p.getX(i) * 14) * 0.07);
    g.computeVertexNormals();
    add(g, mat, x, y + 1.9, z + 0.39, 0, Math.PI / 2, 0);
  }

  /* ── MAIN FLOOR: lobby ── */
  const Y1 = 4.5;
  add(new THREE.CircleGeometry(2.3, 64), M.seal, 0, Y1 + 0.012, 0, -Math.PI / 2);
  // walk-through metal detector
  [-0.65, 0.65].forEach(x => bx(x - 0.1, x + 0.1, Y1, Y1 + 2.25, 8.1, 8.6, M.steel, { col: true }));
  bx(-0.75, 0.75, Y1 + 2.25, Y1 + 2.45, 8.1, 8.6, M.steel);
  bx(-0.08, 0.08, Y1 + 2.3, Y1 + 2.4, 8.6, 8.62, M.screen);
  // security desk + x-ray unit
  bx(2, 4.6, Y1, Y1 + 1.05, 7.6, 8.5, M.woodDark, { col: true });
  bx(1.9, 4.7, Y1 + 1.05, Y1 + 1.13, 7.5, 8.6, M.marble);
  monitor(2.7, Y1 + 1.13, 8.0, Math.PI); monitor(3.7, Y1 + 1.13, 8.0, Math.PI);
  chair(3.2, Y1, 6.9, 0, true);
  bx(-4.2, -2.0, Y1, Y1 + 0.75, 7.8, 8.7, M.iron, { col: true });
  bx(-3.7, -2.5, Y1 + 0.75, Y1 + 1.5, 7.75, 8.75, M.steel);
  [-7.9, 7.9].forEach(x => { bench(x, Y1, 5.5, x < 0 ? Math.PI / 2 : -Math.PI / 2); bench(x, Y1, -4, x < 0 ? Math.PI / 2 : -Math.PI / 2); });
  extinguisher(-8.6, Y1, 10.9); bin(8.4, Y1, 10.8);
  prop([P(0.45, 0.75, 0.04, M.orange, 0, 0.37, 0.1), P(0.45, 0.75, 0.04, M.orange, 0, 0.37, -0.1),
  P(0.3, 0.25, 0.005, M.black, 0, 0.45, 0.123)], -5, Y1, 3, 0.4, true, 'wetFloorSign');

  /* ── MAIN FLOOR, east wing: courtroom (bench faces -X) ── */
  [-1.0, 1.0].forEach(s => bx(9.2, 17.8, Y1, Y1 + 0.012, s < 0 ? -1 : 0, s < 0 ? 0 : 1, M.carpet));
  // raised dais with side steps
  bx(25.6, 29.7, Y1, Y1 + 0.6, -4, 4, M.wood, { floor: true });
  [-1, 1].forEach(s => [0, 1].forEach(i => {
    const a = 4 + (1 - i) * 0.35;
    bx(27, 29.7, Y1, Y1 + 0.2 * (i + 1), Math.min(s * 4, s * (a + 0.0)), Math.max(s * 4, s * (a + 0.0)), M.wood, { floor: true });
  }));
  // judge's bench
  bx(25.6, 26.1, Y1, Y1 + 1.75, -3.2, 3.2, M.woodDark, { col: true });
  bx(25.45, 26.45, Y1 + 1.75, Y1 + 1.85, -3.35, 3.35, M.wood);
  for (let z = -2.4; z <= 2.4; z += 1.2) bx(25.55, 25.6, Y1 + 0.25, Y1 + 1.55, z - 0.45, z + 0.45, M.wood);
  add(new THREE.CircleGeometry(0.55, 40), M.seal, 25.53, Y1 + 1.05, 0, 0, -Math.PI / 2, 0);
  chair(27, Y1 + 0.6, 0, -Math.PI / 2);
  bx(27.15, 27.35, Y1 + 1.7, Y1 + 2.5, -0.35, 0.35, M.leather);
  prop([C(0.05, 0.05, 0.16, M.wood, 0, 0.05, 0), P(0.04, 0.04, 0.3, M.woodDark, 0, 0.05, 0.18)],
    26.2, Y1 + 1.85, -0.8, 0.6, true, 'gavel');
  bankerLamp(26.1, Y1 + 1.85, 1.8); monitor(26.1, Y1 + 1.85, -1.9, Math.PI / 2);
  // wood-panelled backdrop
  bx(29.55, 29.7, Y1 + 0.6, Y1 + 4.6, -1.2, 1.2, M.woodDark);
  add(new THREE.CircleGeometry(0.95, 48), M.seal, 29.53, Y1 + 3.3, 0, 0, -Math.PI / 2, 0);
  flagStand(29, Y1 + 0.6, -3.4, M.flag); flagStand(29, Y1 + 0.6, 2.7, M.blue);
  // witness stand
  bx(23.6, 25.4, Y1, Y1 + 0.3, 4.6, 6.4, M.wood, { floor: true });
  bx(23.6, 23.75, Y1 + 0.3, Y1 + 1.35, 4.6, 6.4, M.woodDark, { col: true });
  bx(23.75, 25.4, Y1 + 0.3, Y1 + 1.35, 4.6, 4.75, M.woodDark, { col: true });
  chair(24.8, Y1 + 0.3, 5.6, -Math.PI / 2);
  // jury box: two tiers of six
  bx(19.5, 24.5, Y1, Y1 + 0.2, -9.6, -7.6, M.wood, { floor: true });
  bx(19.5, 24.5, Y1, Y1 + 0.4, -11.2, -9.6, M.wood, { floor: true });
  bx(19.4, 24.6, Y1, Y1 + 1.0, -7.6, -7.45, M.woodDark, { col: true });
  for (let i = 0; i < 6; i++) {
    chair(20 + i * 0.8, Y1 + 0.2, -8.5, 0);
    chair(20 + i * 0.8, Y1 + 0.4, -10.4, 0);
  }
  // counsel tables, court reporter
  [-3.3, 3.3].forEach(z => {
    table(20.8, Y1, z, 1.1, 2.8);
    [-0.7, 0.7].forEach(d => chair(19.8, Y1, z + d, Math.PI / 2, true));
    book(20.8, Y1 + 0.8, z - 0.6, R()); book(20.9, Y1 + 0.8, z + 0.8, R());
  });
  table(23.6, Y1, -3.2, 0.7, 1.2); chair(24.3, Y1, -3.2, -Math.PI / 2); monitor(23.6, Y1 + 0.8, -3.2, Math.PI / 2);
  // the bar rail
  [[-11.6, -1], [1, 11.6]].forEach(([a, b]) => {
    bx(17.95, 18.05, Y1 + 0.88, Y1 + 0.98, a, b, M.wood);
    for (let z = a + 0.1; z < b; z += 0.3) add(balusterGeo.clone(), M.woodDark, 18, Y1 + 0.18, z);
    bx(17.9, 18.1, Y1, Y1 + 0.18, a, b, M.woodDark);
    collider(17.9, 18.1, Y1, Y1 + 1, a, b);
  });
  // gallery pews
  for (let x = 10.8; x < 17; x += 1.3) [-5.8, 5.8].forEach(z => bench(x, Y1, z, Math.PI / 2, 7.6));
  // wainscot
  bx(9.2, 29.7, Y1, Y1 + 1.2, -11.7, -11.64, M.woodDark);
  bx(9.2, 29.7, Y1, Y1 + 1.2, 11.64, 11.7, M.woodDark);
  extinguisher(9.5, Y1, -11.3);

  /* ── MAIN FLOOR, west wing: clerk of court ── */
  [[-11.5, -1.3], [1.3, 11.5]].forEach(([a, b]) => {
    bx(-15, -14.3, Y1, Y1 + 1.05, a, b, M.woodDark, { col: true });
    bx(-15.1, -14.2, Y1 + 1.05, Y1 + 1.13, a, b, M.marble);
    for (let z = a + 0.2; z < b; z += 2) {
      bx(-14.68, -14.62, Y1 + 1.13, Y1 + 2.3, z - 0.03, z + 0.03, M.gold);
      if (z + 2 < b + 0.3) bx(-14.66, -14.64, Y1 + 1.45, Y1 + 2.25, z + 0.05, Math.min(z + 1.95, b), M.glass);
    }
  });
  [-19, -24].forEach(x => [-7, -1.5, 4, 8.5].forEach((z, i) => {
    table(x, Y1, z, 0.9, 1.8, M.wood);
    monitor(x, Y1 + 0.8, z, -Math.PI / 2);
    chair(x - 0.85, Y1, z, Math.PI / 2, true);
    book(x + 0.1, Y1 + 0.8, z + 0.6, i);
    if (i % 2) bin(x + 0.2, Y1, z - 1.3);
  }));
  for (let z = -10; z <= 10; z += 1.02) {             // filing cabinets
    bx(-29.65, -29.0, Y1, Y1 + 1.35, z - 0.48, z + 0.48, M.steel, { col: true });
    [0.3, 0.72, 1.14].forEach(h => bx(-29.0, -28.96, Y1 + h, Y1 + h + 0.05, z - 0.15, z + 0.15, M.iron));
  }
  [-11, 11].forEach(x => bench(x, Y1, 6, x < 0 ? -Math.PI / 2 : Math.PI / 2, 3));

  /* ── UPPER FLOOR: law library (west) ── */
  const Y2 = 10.5;
  [-27, -23.5, -20].forEach(x => {
    bookcase(x, Y2, -7, 7, false);
    bookcase(x, Y2, 7, 7, false);
  });
  bookcase(-14, Y2, -11.3, 8, true); bookcase(-14, Y2, 11.3, 8, true);
  [-13.5].forEach(x => [-5, 4].forEach(z => {
    table(x, Y2, z, 3.2, 1.3);
    bankerLamp(x - 0.8, Y2 + 0.8, z); bankerLamp(x + 0.8, Y2 + 0.8, z);
    [-0.9, 0.9].forEach(d => { chair(x + d, Y2, z - 1, 0, true); chair(x + d, Y2, z + 1, Math.PI, true); });
    book(x, Y2 + 0.8, z + 0.3, 0.3); book(x + 1.3, Y2 + 0.8, z - 0.2, -0.5);
  }));
  /* jury deliberation room */
  table(14.3, Y2, 0, 2, 7);
  for (let i = 0; i < 6; i++) {
    chair(12.9, Y2, -3 + i * 1.2, Math.PI / 2, true);
    chair(15.7, Y2, -3 + i * 1.2, -Math.PI / 2, true);
  }
  bx(11, 17.5, Y2 + 1.1, Y2 + 2.8, -11.7, -11.66, M.white);
  crate(17.8, Y2, 9.8, 0.5);
  /* judge's chambers */
  bx(21.5, 28, Y2, Y2 + 0.012, -4, 4, M.carpet);
  table(26, Y2, 0, 1.3, 2.8);
  chair(27.2, Y2, 0, -Math.PI / 2, true);
  [-0.8, 0.8].forEach(z => chair(24.5, Y2, z, Math.PI / 2, true));
  bankerLamp(26, Y2 + 0.8, -1); monitor(26.1, Y2 + 0.8, 0.5, Math.PI / 2); book(25.7, Y2 + 0.8, 1, 0.2);
  bookcase(29.3, Y2, -6, 5, false, 3); bookcase(29.3, Y2, 6, 5, false, 3);
  flagStand(28.8, Y2, -2.5, M.flag);
  bx(21.5, 25, Y2, Y2 + 0.45, 8.6, 9.8, M.leather, { col: true });
  bx(21.5, 25, Y2 + 0.45, Y2 + 1.05, 9.5, 9.8, M.leather);
  [21.3, 25.2].forEach(x => bx(x - 0.2, x + 0.2, Y2, Y2 + 0.75, 8.6, 9.8, M.leather));

  /* ── GROUND FLOOR: records archive (west) ── */
  for (let x = -27; x <= -13; x += 3.5) [-6.5, 6.5].forEach(z => {
    [-3, -1, 1, 3].forEach(d => [-0.42, 0.42].forEach(e => add(ubox(0.07, 2.6, 0.07), M.iron, x + e, 1.32, z + d)));
    [0.3, 1.1, 1.9].forEach(h => {
      bx(x - 0.48, x + 0.48, h, h + 0.05, z - 3.05, z + 3.05, M.steel);
      for (let d = -2.6; d < 2.8; d += 0.65)
        if (R() > 0.2) prop([P(0.7, 0.45, 0.55, M.cardboard, 0, 0.225, 0), P(0.005, 0.12, 0.25, M.white, 0.353, 0.25, 0)],
          x, h + 0.05, z + d, R() > 0.5 ? Math.PI : 0);
    });
    collider(x - 0.48, x + 0.48, 0, 2.6, z - 3.05, z + 3.05);
  });
  [[-11, -2], [-11.7, 3], [-25, 0], [-18, 1], [-11, 9]].forEach(([x, z], i) => crate(x, 0.02, z, i));
  crate(-11, 0.42, -2, 0.3);
  /* security office + holding cell (east) */
  table(13, 0.02, 8, 3.5, 1);
  [-1, 0, 1].forEach(i => monitor(13 + i * 0.85, 0.82, 8.2, Math.PI));
  [-1.8, -0.6, 0.6, 1.8].forEach(dx => [1.6, 2.4].forEach(y => {
    bx(13 + dx - 0.55, 13 + dx + 0.55, y, y + 0.68, 11.6, 11.68, M.black);
    bx(13 + dx - 0.5, 13 + dx + 0.5, y + 0.05, y + 0.63, 11.58, 11.6, M.screen);
  }));
  chair(12.5, 0.02, 7, 0, true); chair(14, 0.02, 7, 0, true);
  for (let x = 16.5; x < 21; x += 0.72) {             // lockers
    bx(x, x + 0.7, 0.02, 2.1, 11.05, 11.65, M.blue, { col: true });
    [1.7, 1.78, 1.86].forEach(y => bx(x + 0.15, x + 0.55, y, y + 0.025, 11.03, 11.05, M.black));
  }
  extinguisher(9.5, 0.02, 10.8); bin(15.5, 0.02, 9);
  prop([P(0.6, 0.22, 0.28, M.red, 0, 0.11, 0), P(0.4, 0.04, 0.05, M.black, 0, 0.3, 0),
  P(0.04, 0.08, 0.05, M.black, -0.18, 0.25, 0), P(0.04, 0.08, 0.05, M.black, 0.18, 0.25, 0)],
    10.5, 0.02, -10, 0.7, true, 'toolbox');
  prop([C(0.3, 0.3, 0.9, M.blue, 0, 0.45, 0, 20), C(0.32, 0.32, 0.04, M.steel, 0, 0.3, 0, 20),
  C(0.32, 0.32, 0.04, M.steel, 0, 0.65, 0, 20)], 11.6, 0.02, -10.8, 0, true, 'barrel');
  // holding cell x 23..29.7, z -11.7..-4
  const cellF = { axis: 'x', c: -4, out: 1 };
  for (let x = 23; x <= 29.7; x += 0.16)
    if (x < 25.3 || x > 26.7) add(cyl(0.025, 0.025, 4.1, 8), M.iron, x, 2.07, -4);
  [0.15, 2.6, 4].forEach(y => {
    bx(23, 25.3, y, y + 0.08, -4.05, -3.95, M.iron); bx(26.7, 29.7, y, y + 0.08, -4.05, -3.95, M.iron);
  });
  bx(25.3, 26.7, 2.6, 2.7, -4.05, -3.95, M.iron);
  collider(23, 25.3, 0, 4.1, -4.08, -3.92); collider(26.7, 29.7, 0, 4.1, -4.08, -3.92);
  door(cellF, 26, 0.02, 1.4, 2.55, { bars: true });
  wall({ axis: 'z', c: 23, out: -1 }, -11.7, -4, 0.02, 4.15, 0.2);
  bx(27.3, 29.6, 0.4, 0.52, -11.6, -10.6, M.steel, { col: true });
  bx(27.4, 29.5, 0.52, 0.62, -11.55, -10.65, M.blue);
  add(cyl(0.24, 0.18, 0.42, 18), M.steel, 23.6, 0.23, -11.2);

  /* ═════════════════════════════ LIGHT FIXTURES ═══════════════════════════ */
  function lamp(grp, x, y, z, intensity, distance, color = 0xffe7c2) {
    const l = new THREE.PointLight(color, intensity, distance, 1.8);
    l.position.set(x, y, z); l.userData.base = intensity; grp.add(l);
  }
  levels.forEach(({ c }) => {
    [-25, -19.5, -14, 14, 24.5].forEach(x => [-6, 0.5, 7].forEach(z => {
      bx(x - 0.8, x + 0.8, c - 0.08, c, z - 0.35, z + 0.35, M.frame);
      bx(x - 0.72, x + 0.72, c - 0.095, c - 0.08, z - 0.28, z + 0.28, M.ceilingLight);
    }));
    [-6.8, 6.8].forEach(x => [-8, 0, 8].forEach(z => {
      add(cyl(0.3, 0.3, 0.07, 24), M.gold, x, c - 0.04, z);
      add(cyl(0.24, 0.24, 0.03, 24), M.ceilingLight, x, c - 0.09, z);
    }));
  });
  [[-20, 3.4, 0], [20, 3.4, 2], [0, 3.4, 4],
  [-21, 9, -3], [-21, 9, 6], [16, 9.2, 0], [25, 9.2, 0], [0, 9, 6.5],
  [-19, 14.3, 0], [14, 14.3, 0], [25, 14.3, 0], [0, 14.3, 7]
  ].forEach(([x, y, z]) => lamp(interiorLights, x, y, z, 45, 20));
  // rotunda chandelier
  add(cyl(0.025, 0.025, 8, 6), M.gold, 0, 19, 0);
  [[1.3, 14.6], [0.75, 15.4]].forEach(([r, y]) => {
    ring(r, 0.05, y, M.gold);
    for (let i = 0; i < 12; i++) {
      const a = i / 12 * Math.PI * 2;
      add(new THREE.SphereGeometry(0.09, 10, 8), M.lamp, Math.sin(a) * r, y + 0.16, Math.cos(a) * r);
      if (i % 3 === 0) add(cyl(0.015, 0.015, r, 6), M.gold, Math.sin(a) * r / 2, y, Math.cos(a) * r / 2, Math.PI / 2, a, 0);
    }
  });
  lamp(interiorLights, 0, 15, 0, 90, 24);
  // entrance lanterns under portico
  [-1.9, 1.9, -5.7, 5.7].forEach(x => {
    add(cyl(0.015, 0.015, 3.6, 6), M.iron, x, 13, 14.2);
    add(cyl(0.2, 0.16, 0.55, 8), M.lamp, x, 10.9, 14.2);
    add(new THREE.ConeGeometry(0.3, 0.25, 8), M.iron, x, 11.3, 14.2);
  });
  lamp(exteriorLights, 0, 10.4, 14.5, 90, 22, 0xffc985);
  lamp(exteriorLights, 0, 21, 8, 80, 18, 0xfff0d8);    // dome floodlight
  add(new THREE.SphereGeometry(0.12, 10, 8), M.lamp, 0, LY + 6.1, 0);

  /* ═════════════════════════════════ SITE ═════════════════════════════════ */
  if (opt.site) {
    const lawn = (x0, x1, z0, z1) => {
      bx(x0, x1, 0, 0.09, z0, z1, M.grass, { floor: true });
      [[x0, x1, z0 - 0.12, z0], [x0, x1, z1, z1 + 0.12], [x0 - 0.12, x0, z0, z1], [x1, x1 + 0.12, z0, z1]]
        .forEach(([a, b, c, d]) => bx(a, b, 0, 0.16, c, d, M.trim));
    };
    bx(-9.3, 9.3, 0, 0.05, 25.9, 48, M.paving, { floor: true });
    [-1, 1].forEach(s => {
      const X = (a, b) => [Math.min(s * a, s * b), Math.max(s * a, s * b)];
      bx(...X(9.3, 34), 0, 0.05, 26, 31, M.paving, { floor: true });
      lawn(...X(9.6, 34), 31.3, 46);
      lawn(...X(12, 34), 14.5, 25.6);
      // clipped hedges with individual leaf clumps
      const [a, b] = X(12, 29);
      bx(a, b, 0, 0.85, 14.0, 14.8, M.hedge, { col: true });
      for (let x = a; x < b; x += 0.45) {
        const g = new THREE.IcosahedronGeometry(0.42, 1);
        add(g, M.hedge, x + 0.2, 0.78, 14.4, R(), R(), 0);
      }
      // bollards
      for (let x = 3; x <= 9; x += 2) {
        add(cyl(0.13, 0.16, 0.9, 12), M.iron, s * x, 0.45, 48);
        add(new THREE.SphereGeometry(0.15, 12, 8), M.iron, s * x, 0.93, 48);
        collider(s * x - 0.18, s * x + 0.18, 0, 1, 47.8, 48.2);
      }
      bench(s * 7.9, 0.05, 39, -s * Math.PI / 2);
      bin(s * 7.9, 0.05, 41.2);
      // flagpoles
      add(cyl(0.06, 0.12, 12, 12), M.steel, s * 13, 6, 29);
      add(new THREE.SphereGeometry(0.16, 12, 8), M.gold, s * 13, 12.1, 29);
      const fg = new THREE.PlaneGeometry(2.4, 1.5, 20, 8), p = fg.attributes.position;
      for (let i = 0; i < p.count; i++) p.setZ(i, Math.sin(p.getX(i) * 3.5) * 0.14 * (p.getX(i) + 1.2) / 2.4);
      fg.computeVertexNormals();
      add(fg, s < 0 ? M.flag : M.blue, s * 13 + 1.27, 11.1, 29);
      collider(s * 13 - 0.15, s * 13 + 0.15, 0, 12, 28.85, 29.15);
    });
    // lamp posts
    [[-9, 29], [9, 29], [-9, 44], [9, 44], [-22, 30.6], [22, 30.6]].forEach(([x, z], i) => {
      add(cyl(0.2, 0.28, 0.5, 12), M.iron, x, 0.25, z);
      add(cyl(0.07, 0.11, 3.8, 12), M.iron, x, 2.3, z);
      add(new THREE.TorusGeometry(0.14, 0.04, 8, 16), M.iron, x, 4.2, z, Math.PI / 2);
      add(new THREE.SphereGeometry(0.28, 18, 14), M.lamp, x, 4.5, z);
      add(new THREE.ConeGeometry(0.18, 0.25, 10), M.iron, x, 4.86, z);
      collider(x - 0.2, x + 0.2, 0, 4.8, z - 0.2, z + 0.2);
      if (i < 2) lamp(exteriorLights, x, 4.4, z + 0.4, 40, 16, 0xffc878);
    });
    // statue on stepped pedestal
    const SZ = 36;
    [[1.8, 0, 0.25], [1.4, 0.25, 0.5], [0.95, 0.5, 2.2], [1.15, 2.2, 2.45]].forEach(([r, a, b]) =>
      bx(-r, r, a, b, SZ - r, SZ + r, M.base, { col: true }));
    bx(-0.6, 0.6, 1.0, 1.75, SZ + 0.95, SZ + 0.99, M.bronze);
    const coat = [[0.5, 0], [0.42, 0.5], [0.3, 1.0], [0.36, 1.45], [0.14, 1.65]]
      .map(([x, y]) => new THREE.Vector2(x, y));
    add(new THREE.LatheGeometry(coat, 18), M.bronze, 0, 2.55, SZ);
    [-0.16, 0.16].forEach(x => add(cyl(0.11, 0.14, 0.4, 10), M.bronze, x, 2.6, SZ + 0.1));
    add(new THREE.SphereGeometry(0.2, 18, 14), M.bronze, 0, 4.38, SZ);
    add(new THREE.CapsuleGeometry(0.09, 0.75, 4, 10), M.bronze, -0.42, 3.65, SZ, 0, 0, -0.2);
    add(new THREE.CapsuleGeometry(0.09, 0.75, 4, 10), M.bronze, 0.4, 3.85, SZ + 0.28, -1.0, 0, 0.3);
    add(cyl(0.05, 0.05, 0.4, 10), M.bronze, 0.5, 3.75, SZ + 0.65, 0, 0, 1.3);

    // trees: branching trunks + instanced leaf cards
    const spots = [[-17, 36], [17, 36], [-27, 40], [27, 40], [-30, 21], [30, 21], [-21, 20], [21, 20],
    [-37, 5], [37, 5], [-37, -10], [37, -10]];
    const PER = 1100;
    const leaves = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.75, 0.75), M.leaf, spots.length * PER);
    const d = new THREE.Object3D(), tint = new THREE.Color();
    let k = 0;
    spots.forEach(([x, z]) => {
      const h = 3 + R() * 1.2;
      add(cyl(0.2, 0.36, h, 12), M.bark, x, h / 2, z);
      for (let i = 0; i < 6; i++) {
        const a = i * 1.05 + R();
        add(cyl(0.05, 0.14, 2.6, 8), M.bark, x + Math.sin(a) * 0.7, h + 0.7, z + Math.cos(a) * 0.7,
          Math.cos(a) * 0.6, 0, -Math.sin(a) * 0.6);
      }
      for (let i = 0; i < PER; i++) {
        const u = R() * 2 - 1, th = R() * 6.283, r = Math.cbrt(R()), q = Math.sqrt(1 - u * u);
        d.position.set(x + q * Math.cos(th) * r * 3.1, h + 2.2 + u * r * 2.4, z + q * Math.sin(th) * r * 3.1);
        d.rotation.set(R() * 3, R() * 6, R() * 3); d.scale.setScalar(0.7 + R() * 0.7); d.updateMatrix();
        leaves.setMatrixAt(k, d.matrix);
        leaves.setColorAt(k++, tint.setHSL(0.24, 0.15, 0.65 + (u + 1) * 0.17));
      }
      collider(x - 0.35, x + 0.35, 0, h, z - 0.35, z + 0.35);
    });
    leaves.castShadow = true; leaves.receiveShadow = true;
    group.add(leaves);

    // rear service yard
    bx(-32, 32, 0, 0.04, -19, -12.3, M.paving, { floor: true });
    bx(16, 19, 0.2, 1.6, -17.4, -15.6, M.green, { col: true });
    bx(15.95, 19.05, 1.6, 1.72, -17.45, -15.55, M.black);
    [16.3, 18.7].forEach(x => [-17.1, -15.9].forEach(z => add(cyl(0.14, 0.14, 0.12, 12), M.black, x, 0.18, z, 0, 0, Math.PI / 2)));
    [22, 24].forEach(x => {
      bx(x - 0.7, x + 0.7, 0, 1.1, -14, -12.9, M.steel, { col: true });
      add(cyl(0.45, 0.45, 0.05, 24), M.black, x, 1.14, -13.45);
    });
    [[14.5, -14.8], [20.5, -15], [-10, -14], [-4, -14]].forEach(([x, z]) => cone(x, z));
  }

  /* ═══════════════════════ MERGE STATIC GEOMETRY ═════════════════════════ */
  const merged = [];
  batch.forEach((list, mat) => {
    const geo = mergeGeometries(list, false);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = !mat.transparent; mesh.receiveShadow = true;
    group.add(mesh); merged.push(mesh);
    list.forEach(g => g.dispose());
  });
  batch.clear();

  /* ══════════════════════════════ PUBLIC API ═════════════════════════════ */
  function refresh() {
    group.updateMatrixWorld(true);
    records.forEach(r => r.active ? r.world.copy(r.local).applyMatrix4(group.matrixWorld) : r.world.makeEmpty());
  }
  refresh();

  const ray = new THREE.Raycaster();
  const api = {
    group, colliders, walkables, doors, pickables, interiorLights, exteriorLights, materials: M,

    /** Call once per frame */
    update(dt) {
      let changed = false;
      for (const d of doors) {
        if (d.t === d.target) continue;
        d.t = d.target > d.t ? Math.min(d.target, d.t + dt * 1.4) : Math.max(d.target, d.t - dt * 1.4);
        const e = d.t * d.t * (3 - 2 * d.t);
        d.leaves.forEach(l => {
          if (d.slide) l.pivot.position.set(l.side * l.leafW / 2 + e * l.leafW, 0, e * 0.16);
          else l.pivot.rotation.y = -l.side * e * Math.PI / 2;
        });
        d.closed.active = d.t === 0;
        d.open.forEach(r => r.active = d.t === 1);
        changed = true;
      }
      if (changed) refresh();
    },

    /** Call when E is pressed. Returns true if a door was toggled. */
    interact(camera, reach = 4) {
      ray.setFromCamera(new THREE.Vector2(0, 0), camera);
      ray.far = reach;
      const hit = ray.intersectObjects([...merged, ...doors.map(d => d.root)], true)[0];
      let o = hit?.object;
      while (o && !o.userData.door) o = o.parent;
      if (!o) return false;
      o.userData.door.target = o.userData.door.target ? 0 : 1;
      return true;
    },

    /** Hour 0..24 */
    setTimeOfDay(hour) {
      const s = THREE.MathUtils.smoothstep;
      const day = s(hour, 5, 8) * (1 - s(hour, 17, 20));
      const night = 1 - day;
      interiorLights.children.forEach(l => l.intensity = l.userData.base * (0.35 + 0.65 * night));
      exteriorLights.children.forEach(l => l.intensity = l.userData.base * night);
      M.lamp.emissiveIntensity = 0.1 + night * 2.4;
      M.ceilingLight.emissiveIntensity = 0.6 + night * 0.9;
    },

    /** Place on your map. rotY snaps to 90° so AABB collision stays tight. */
    place(x, y, z, rotY = 0) {
      group.position.set(x, y, z);
      group.rotation.y = Math.round(rotY / (Math.PI / 2)) * (Math.PI / 2);
      refresh();
    },

    dispose() {
      const geos = new Set(), mats = new Set();
      group.traverse(o => {
        if (o.geometry) geos.add(o.geometry);
        if (o.material) mats.add(o.material);
      });
      geos.forEach(g => g.dispose());
      mats.forEach(m => { m.map?.dispose(); m.normalMap?.dispose(); m.roughnessMap?.dispose(); m.metalnessMap?.dispose(); m.dispose(); });
      group.removeFromParent();
    }
  };
  if (opt.detachProps) pickables.forEach(p => scene.attach(p));
  api.setTimeOfDay(14);
  return api;
}