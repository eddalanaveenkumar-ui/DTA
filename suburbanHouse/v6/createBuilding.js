// createBuilding.js: Traditional Brick & Stone house (Three.js r160+)
// Units: metres. Origin: ground level, centre of the main body. Front faces +Z.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const T = 0.25;          // exterior wall thickness
const F1 = 0.30;         // ground floor height
const F2 = 3.50;         // second floor height
const EAVE = 6.65;       // main eave height
const GAR = 0.06;        // garage slab height

/* ====================================================================== */
/*  PROCEDURAL PBR TEXTURES                                               */
/* ====================================================================== */
let seed = 1337;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const rr = (a, b) => a + rnd() * (b - a);
const hsl = (h, s, l) => `hsl(${h},${s}%,${l}%)`;
const grey = v => `rgb(${v | 0},${v | 0},${v | 0})`;

function canvas(size) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  return c;
}

function speckle(ctx, size, n, dark, light, max = 3) {
  for (let i = 0; i < n; i++) {
    ctx.fillStyle = rnd() < 0.5 ? dark : light;
    ctx.fillRect(rnd() * size, rnd() * size, rr(1, max), rr(1, max));
  }
}

// Sobel-style height -> tangent space normal map (tiles seamlessly)
function normalFromHeight(src, strength) {
  const s = src.width;
  const h = src.getContext('2d').getImageData(0, 0, s, s).data;
  const out = canvas(s), octx = out.getContext('2d');
  const img = octx.createImageData(s, s);
  const H = (x, y) => h[(((y + s) % s) * s + ((x + s) % s)) * 4] / 255;
  for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
    const dx = (H(x + 1, y) - H(x - 1, y)) * strength;
    const dy = (H(x, y - 1) - H(x, y + 1)) * strength;
    const l = Math.hypot(dx, dy, 1), i = (y * s + x) * 4;
    img.data[i] = (-dx / l * 0.5 + 0.5) * 255;
    img.data[i + 1] = (-dy / l * 0.5 + 0.5) * 255;
    img.data[i + 2] = (1 / l * 0.5 + 0.5) * 255;
    img.data[i + 3] = 255;
  }
  octx.putImageData(img, 0, 0);
  return out;
}

function tex(c, srgb = false) {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// draw(color, height, rough, size, metal)
function pbr(draw, { tile = [1, 1], size = 1024, strength = 3, metalness = 0, useMetalMap = false } = {}) {
  const cc = canvas(size), hc = canvas(size), rc = canvas(size), mc = canvas(size);
  const [c, h, r, m] = [cc, hc, rc, mc].map(k => k.getContext('2d', { willReadFrequently: true }));
  h.fillStyle = grey(128); h.fillRect(0, 0, size, size);
  r.fillStyle = grey(220); r.fillRect(0, 0, size, size);
  m.fillStyle = grey(255); m.fillRect(0, 0, size, size);
  draw(c, h, r, size, m);
  const mat = new THREE.MeshStandardMaterial({
    map: tex(cc, true), normalMap: tex(normalFromHeight(hc, strength)),
    roughnessMap: tex(rc), roughness: 1, metalness, envMapIntensity: 0.5,
  });
  if (useMetalMap) mat.metalnessMap = tex(mc);
  mat.userData.tile = tile;
  return mat;
}

// Fill a rect that wraps horizontally so the texture tiles
function wrapRect(ctx, s, x, y, w, h) {
  ctx.fillRect(x, y, w, h);
  if (x + w > s) ctx.fillRect(x - s, y, w, h);
}

function brickMaterial(soldier = false) {
  return pbr((c, h, r, s) => {
    c.fillStyle = '#b7aa9b'; c.fillRect(0, 0, s, s);
    h.fillStyle = grey(60); h.fillRect(0, 0, s, s);
    speckle(c, s, 9000, '#9d9083', '#cbc0b2');
    const cols = soldier ? 24 : 8, rows = soldier ? 4 : 24;
    const bw = s / cols, bh = s / rows, g = 6;
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
      const x = i * bw + (!soldier && j % 2 ? bw / 2 : 0), y = j * bh;
      const dark = rnd() < 0.13;
      c.fillStyle = hsl(rr(8, 17), rr(34, 50), dark ? rr(22, 28) : rr(33, 45));
      wrapRect(c, s, x + g / 2, y + g / 2, bw - g, bh - g);
      h.fillStyle = grey(rr(170, 205)); wrapRect(h, s, x + g / 2, y + g / 2, bw - g, bh - g);
      r.fillStyle = grey(rr(190, 235)); wrapRect(r, s, x + g / 2, y + g / 2, bw - g, bh - g);
      for (let k = 0; k < 90; k++) {
        const px = (x + rr(g, bw - g)) % s, py = y + rr(g, bh - g);
        c.fillStyle = rnd() < 0.6 ? 'rgba(50,20,10,.28)' : 'rgba(225,180,150,.22)';
        c.fillRect(px, py, rr(1, 4), rr(1, 3));
        h.fillStyle = grey(rr(130, 220)); h.fillRect(px, py, 3, 2);
      }
    }
  }, { tile: soldier ? [1.8, 0.96] : [1.8, 1.8] });
}

function stoneMaterial() {
  return pbr((c, h, r, s) => {
    c.fillStyle = '#8f877b'; c.fillRect(0, 0, s, s);
    h.fillStyle = grey(40); h.fillRect(0, 0, s, s);
    let y = 0;
    const rowH = [120, 80, 140, 100, 90, 130, 110, 100, 154];
    rowH.forEach(rh => {
      let x = rr(0, 100); const end = x + s;
      while (x < end - 1) {
        let w = rr(100, 260); if (end - x - w < 90) w = end - x;
        const col = hsl(rr(25, 40), rr(8, 24), rr(42, 68));
        [[c, col], [h, grey(rr(150, 215))]].forEach(([ctx, f]) => {
          ctx.fillStyle = f;
          for (const ox of [0, -s]) {
            ctx.beginPath(); ctx.roundRect((x % s) + ox + 5, y + 5, w - 10, rh - 10, 18); ctx.fill();
          }
        });
        for (let k = 0; k < 220; k++) {
          const px = (x + rr(8, w - 8)) % s, py = y + rr(8, rh - 8);
          c.fillStyle = rnd() < 0.5 ? 'rgba(60,50,40,.25)' : 'rgba(255,248,230,.2)';
          c.fillRect(px, py, rr(2, 6), rr(2, 5));
          h.fillStyle = grey(rr(120, 235)); h.fillRect(px, py, rr(3, 9), rr(3, 7));
        }
        x += w;
      }
      y += rh;
    });
  }, { tile: [1.6, 1.6], strength: 4 });
}

function shingleMaterial() {
  return pbr((c, h, r, s) => {
    const rows = 14, rh = s / rows;
    c.fillStyle = '#34312f'; c.fillRect(0, 0, s, s);
    for (let j = 0; j < rows; j++) {
      let x = rr(0, 60); const end = x + s;
      while (x < end - 1) {
        let w = rr(55, 130); if (end - x - w < 50) w = end - x;
        c.fillStyle = hsl(rr(15, 35), rr(3, 10), rr(15, 27));
        wrapRect(c, s, x % s, j * rh, w - 3, rh);
        const g = h.createLinearGradient(0, j * rh, 0, (j + 1) * rh);
        g.addColorStop(0, grey(80)); g.addColorStop(1, grey(rr(180, 220)));
        h.fillStyle = g; wrapRect(h, s, x % s, j * rh, w - 4, rh);
        x += w;
      }
      c.fillStyle = 'rgba(0,0,0,.45)'; c.fillRect(0, (j + 1) * rh - 6, s, 6);
    }
    speckle(c, s, 45000, 'rgba(0,0,0,.35)', 'rgba(190,180,170,.22)', 3);
    speckle(h, s, 25000, grey(100), grey(190), 3);
    speckle(r, s, 8000, grey(190), grey(250));
  }, { tile: [2, 2], strength: 2.5 });
}

function plankMaterial(hue, sat, lum, planks, tile, rough = 130) {
  return pbr((c, h, r, s) => {
    const ph = s / planks;
    r.fillStyle = grey(rough); r.fillRect(0, 0, s, s);
    for (let j = 0; j < planks; j++) {
      c.fillStyle = hsl(hue + rr(-3, 3), sat, lum + rr(-6, 6));
      c.fillRect(0, j * ph, s, ph);
      for (let k = 0; k < 90; k++) {
        c.fillStyle = `rgba(40,20,5,${rr(0.04, 0.18)})`;
        c.fillRect(rnd() * s, j * ph + rnd() * ph, rr(30, 260), rr(1, 3));
      }
      c.fillStyle = 'rgba(0,0,0,.4)'; c.fillRect(0, j * ph, s, 2);
      const jx = rnd() * s; c.fillRect(jx, j * ph, 3, ph);
      h.fillStyle = grey(60); h.fillRect(0, j * ph, s, 3); h.fillRect(jx, j * ph, 3, ph);
    }
  }, { tile, size: 1024, strength: 1.5 });
}

function noiseMaterial(base, dark, light, tile, { n = 30000, rough = 230, joints = 0, strength = 1.5 } = {}) {
  return pbr((c, h, r, s) => {
    c.fillStyle = base; c.fillRect(0, 0, s, s);
    r.fillStyle = grey(rough); r.fillRect(0, 0, s, s);
    for (let i = 0; i < 70; i++) {
      c.fillStyle = rnd() < 0.5 ? 'rgba(0,0,0,.025)' : 'rgba(255,255,255,.025)';
      c.beginPath(); c.arc(rnd() * s, rnd() * s, rr(10, 70), 0, 7); c.fill();
    }
    speckle(c, s, n, dark, light);
    speckle(h, s, n / 2, grey(100), grey(165));
    if (joints) for (let i = 0; i < joints; i++) {
      const p = (i * s) / joints;
      c.fillStyle = 'rgba(40,40,40,.45)'; c.fillRect(p, 0, 4, s); c.fillRect(0, p, s, 4);
      h.fillStyle = grey(30); h.fillRect(p, 0, 4, s); h.fillRect(0, p, s, 4);
    }
  }, { tile, size: 512, strength });
}

function sidingMaterial() {
  return noiseMaterial('#c3b092', 'rgba(80,60,40,.12)', 'rgba(255,240,215,.12)', [1, 1], { n: 8000, rough: 180 });
}

function metalMaterial(base, tile = [1, 1], rough = 90) {
  return pbr((c, h, r, s, m) => {
    c.fillStyle = base; c.fillRect(0, 0, s, s);
    r.fillStyle = grey(rough); r.fillRect(0, 0, s, s);
    for (let i = 0; i < 2500; i++) {
      const y = rnd() * s;
      c.fillStyle = `rgba(255,255,255,${rr(0, 0.07)})`; c.fillRect(rnd() * s, y, rr(20, 200), 1);
      r.fillStyle = grey(rough + rr(-30, 40)); r.fillRect(rnd() * s, y, rr(20, 200), 1);
    }
    for (let i = 0; i < 40; i++) {
      m.fillStyle = grey(rr(150, 230)); m.beginPath(); m.arc(rnd() * s, rnd() * s, rr(2, 14), 0, 7); m.fill();
    }
  }, { tile, size: 512, strength: 0.5, metalness: 1, useMetalMap: true });
}

function leafMaterial(hue, light) {
  const c = canvas(256), x = c.getContext('2d');
  for (let i = 0; i < 170; i++) {
    const a = rnd() * 6.28, d = Math.sqrt(rnd()) * 108;
    x.save();
    x.translate(128 + Math.cos(a) * d, 128 + Math.sin(a) * d); x.rotate(rnd() * 6.28);
    x.fillStyle = hsl(hue + rr(-10, 10), rr(30, 52), light + rr(-9, 11));
    x.beginPath(); x.ellipse(0, 0, rr(10, 18), rr(4, 8), 0, 0, 7); x.fill();
    x.restore();
  }
  return new THREE.MeshStandardMaterial({ map: tex(c, true), alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.85 });
}

function buildMaterials() {
  seed = 1337;
  const flat = (color, roughness = 0.7, metalness = 0, extra = {}) =>
    new THREE.MeshStandardMaterial({ color, roughness, metalness, envMapIntensity: 0.5, ...extra });
  const paint = (hex, tile = [2, 2]) =>
    noiseMaterial(hex, 'rgba(0,0,0,.05)', 'rgba(255,255,255,.07)', tile, { n: 9000, rough: 190, strength: 0.6 });
  return {
    brick: brickMaterial(),
    soldier: brickMaterial(true),
    stone: stoneMaterial(),
    shingle: shingleMaterial(),
    siding: sidingMaterial(),
    trim: paint('#ece8de'),
    drywall: paint('#ddd5c6', [3, 3]),
    wood: plankMaterial(28, 45, 40, 12, [1.8, 1.8], 100),
    darkWood: plankMaterial(20, 40, 21, 6, [1.2, 1.2], 110),
    fence: plankMaterial(30, 36, 44, 5, [1, 1], 225),
    concrete: noiseMaterial('#aaa69d', '#8d897f', '#c5c1b8', [1.5, 1.5], { joints: 1 }),
    garageFloor: noiseMaterial('#86847f', '#6f6d68', '#9b9994', [2, 2], { rough: 160 }),
    asphalt: noiseMaterial('#3d3e40', '#29292b', '#66676a', [2, 2]),
    grass: noiseMaterial('#587536', '#3d5724', '#789548', [2.5, 2.5], { rough: 250 }),
    mulch: noiseMaterial('#4a2f20', '#27160d', '#7a5138', [1, 1], { strength: 4 }),
    tile: noiseMaterial('#cfccc4', '#bbb8b0', '#e0ddd6', [0.9, 0.9], { joints: 3, rough: 70 }),
    garageDoor: paint('#b7a284', [1.5, 1.5]),
    steel: metalMaterial('#aeb1b4'),
    blackMetal: metalMaterial('#242527', [1, 1], 120),
    shutter: flat('#23262a', 0.55),
    doorPaint: paint('#3a241d', [1, 1]),
    fabric: noiseMaterial('#7d858c', '#5f676e', '#99a1a8', [0.6, 0.6], { rough: 250 }),
    linen: noiseMaterial('#e6e0d3', '#cdc6b8', '#f7f2e8', [0.6, 0.6], { rough: 245 }),
    navy: noiseMaterial('#34465f', '#253347', '#4a5e7a', [0.6, 0.6], { rough: 250 }),
    ceramic: flat('#f4f4f1', 0.15),
    red: flat('#b3231c', 0.35),
    orange: flat('#e8641a', 0.55),
    yellow: flat('#d9a619', 0.5),
    green: flat('#2f5a3b', 0.6),
    cardboard: noiseMaterial('#a98054', '#8c6740', '#c0986b', [0.5, 0.5], { n: 6000 }),
    bark: noiseMaterial('#5a4636', '#362a20', '#7d6650', [0.5, 0.5], { strength: 5 }),
    leaf: leafMaterial(95, 30),
    leafLight: leafMaterial(78, 38),
    glass: flat('#9fbccb', 0.04, 0.2, { transparent: true, opacity: 0.26, depthWrite: false, envMapIntensity: 1.6 }),
    mirror: flat('#dfe6e8', 0.03, 1),
    bulb: flat('#fff1d0', 0.4, 0, { emissive: '#ffd597', emissiveIntensity: 0.2 }),
    screen: flat('#0b1016', 0.2, 0, { emissive: '#3f7fc4', emissiveIntensity: 0.6 }),
  };
}

/* ====================================================================== */
/*  GEOMETRY HELPERS                                                      */
/* ====================================================================== */
// World-aligned box projection so textures flow seamlessly across pieces
function projectUV(geo, material) {
  const p = geo.attributes.position, n = geo.attributes.normal, uv = geo.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const m = Array.isArray(material) ? material[Math.floor(i / 4)] : material;
    const tile = m.userData.tile;
    if (!tile) continue;
    const nx = n.getX(i), ny = n.getY(i), nz = n.getZ(i);
    const ax = Math.abs(nx), ay = Math.abs(ny), az = Math.abs(nz);
    let u, v;
    if (ax >= ay && ax >= az) { u = -p.getZ(i) * Math.sign(nx); v = p.getY(i); }
    else if (ay >= az) { u = p.getX(i); v = -p.getZ(i); }
    else { u = p.getX(i) * Math.sign(nz); v = p.getY(i); }
    uv.setXY(i, u / tile[0], v / tile[1]);
  }
}

function addMesh(parent, geo, mat, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.castShadow = !mat.transparent;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}

// Centred box (optionally rounded)
function box(parent, mat, w, h, d, x, y, z, r = 0) {
  const geo = r ? new RoundedBoxGeometry(w, h, d, 3, r) : new THREE.BoxGeometry(w, h, d);
  projectUV(geo, mat);
  return addMesh(parent, geo, mat, x, y, z);
}

// Box from extents, world-aligned UVs
function block(parent, mat, x0, x1, y0, y1, z0, z1) {
  const geo = new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0);
  geo.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  projectUV(geo, mat);
  return addMesh(parent, geo, mat);
}

const cyl = (parent, mat, rt, rb, h, x, y, z, seg = 16) =>
  addMesh(parent, new THREE.CylinderGeometry(rt, rb, h, seg), mat, x, y, z);

/* ====================================================================== */
/*  MAIN FACTORY                                                          */
/* ====================================================================== */
export function createBuilding(scene, materials = {}, options = {}) {
  const M = { ...buildMaterials(), ...materials };
  const house = new THREE.Group(); house.name = 'TraditionalBrickStoneHouse';
  const lightsIn = new THREE.Group(); lightsIn.name = 'interiorLights';
  const lightsOut = new THREE.Group(); lightsOut.name = 'exteriorLights';
  house.add(lightsIn, lightsOut);

  const colliders = [];        // world-space Box3 (live references)
  const localBoxes = [];       // matching local-space Box3
  const walkables = [], doors = [], props = [];

  const solid = (x0, x1, y0, y1, z0, z1) => {
    const b = new THREE.Box3(new THREE.Vector3(x0, y0, z0), new THREE.Vector3(x1, y1, z1));
    localBoxes.push(b); colliders.push(b.clone());
  };
  const walk = m => { m.userData.walkable = true; m.userData.noBake = true; walkables.push(m); return m; };

  /* ---------------- Walls with openings ---------------- */
  // axis 'x': wall runs along X at z=at.  axis 'z': runs along Z at x=at.
  function wall({ axis, at, a, b, y0, y1, out = 1, outer = M.drywall, inner = M.drywall, t = T, openings = [] }) {
    const ops = openings.filter(o => o.u1 > a && o.u0 < b && o.v1 > y0 && o.v0 < y1);
    const cuts = [...new Set([a, b, ...ops.flatMap(o => [o.u0, o.u1]).filter(u => u > a && u < b)])].sort((p, q) => p - q);
    const mats = Array(6).fill(outer);
    const faceIn = axis === 'x' ? (out > 0 ? 5 : 4) : (out > 0 ? 1 : 0);
    mats[faceIn] = inner;
    const piece = (u0, u1, v0, v1) => {
      if (v1 - v0 < 0.01) return;
      const e = axis === 'x' ? [u0, u1, v0, v1, at - t / 2, at + t / 2] : [at - t / 2, at + t / 2, v0, v1, u0, u1];
      block(house, mats, ...e); solid(...e);
    };
    for (let i = 0; i < cuts.length - 1; i++) {
      const u0 = cuts[i], u1 = cuts[i + 1], mid = (u0 + u1) / 2;
      let v = y0;
      ops.filter(o => mid > o.u0 && mid < o.u1).sort((p, q) => p.v0 - q.v0).forEach(o => {
        piece(u0, u1, v, Math.min(o.v0, y1)); v = Math.max(v, o.v1);
      });
      piece(u0, u1, v, y1);
    }
    // Glass stops the player
    ops.filter(o => o.glass).forEach(o => axis === 'x'
      ? solid(o.u0, o.u1, o.v0, o.v1, at - 0.04, at + 0.04)
      : solid(at - 0.04, at + 0.04, o.v0, o.v1, o.u0, o.u1));
  }

  /* ---------------- Windows ---------------- */
  function windowUnit(axis, at, out, o) {
    const w = o.u1 - o.u0, h = o.v1 - o.v0, uc = (o.u0 + o.u1) / 2, vc = (o.v0 + o.v1) / 2;
    const g = new THREE.Group(); house.add(g);
    g.position.set(axis === 'x' ? uc : at, vc, axis === 'x' ? at : uc);
    g.rotation.y = axis === 'x' ? (out > 0 ? 0 : Math.PI) : (out > 0 ? Math.PI / 2 : -Math.PI / 2);
    const f = T / 2;
    // exterior brickmould + interior casing
    for (const [z, d] of [[f - 0.02, 0.09], [-f - 0.012, 0.035]]) {
      box(g, M.trim, w + 0.14, 0.09, d, 0, h / 2, z);
      box(g, M.trim, w + 0.14, 0.07, d, 0, -h / 2, z);
      box(g, M.trim, 0.075, h, d, -w / 2, 0, z);
      box(g, M.trim, 0.075, h, d, w / 2, 0, z);
    }
    // double-hung sashes with colonial muntins
    const units = o.double ? 2 : 1, uw = w / units;
    for (let k = 0; k < units; k++) {
      const cx = -w / 2 + uw * (k + 0.5);
      for (const [cy, z] of [[h / 4, 0.035], [-h / 4, 0.0]]) {
        const sh = h / 2 - 0.02, sw = uw - 0.08;
        box(g, M.trim, sw, 0.055, 0.04, cx, cy + sh / 2 - 0.02, z);
        box(g, M.trim, sw, 0.055, 0.04, cx, cy - sh / 2 + 0.02, z);
        box(g, M.trim, 0.05, sh, 0.04, cx - sw / 2 + 0.02, cy, z);
        box(g, M.trim, 0.05, sh, 0.04, cx + sw / 2 - 0.02, cy, z);
        for (const m of [-1, 1]) box(g, M.trim, 0.018, sh - 0.06, 0.022, cx + m * sw / 6, cy, z + 0.006);
        box(g, M.trim, sw - 0.06, 0.018, 0.022, cx, cy, z + 0.006);
        box(g, M.glass, sw - 0.04, sh - 0.04, 0.008, cx, cy, z);
      }
      box(g, M.steel, 0.07, 0.025, 0.03, cx, 0.0, 0.035);
    }
    if (units === 2) box(g, M.trim, 0.09, h, 0.1, 0, 0, 0.03);
    // stone sill, soldier-course lintel, interior stool
    box(g, M.concrete, w + 0.22, 0.09, 0.2, 0, -h / 2 - 0.065, f + 0.02, 0.012);
    box(g, M.trim, w + 0.18, 0.035, 0.12, 0, -h / 2 - 0.02, -f - 0.04);
    if (o.lintel !== false) box(g, M.soldier, w + 0.22, 0.24, 0.05, 0, h / 2 + 0.17, f + 0.01);
    // raised-panel louvred shutters
    if (o.shutters) for (const side of [-1, 1]) {
      const sw = 0.38, x = side * (w / 2 + 0.08 + sw / 2), z = f + 0.03;
      for (const dx of [-1, 1]) box(g, M.shutter, 0.055, h + 0.04, 0.05, x + dx * (sw / 2 - 0.027), 0, z, 0.008);
      for (const y of [-h / 2 + 0.03, 0, h / 2 - 0.03]) box(g, M.shutter, sw - 0.1, 0.08, 0.048, x, y, z);
      box(g, M.shutter, sw - 0.08, h - 0.04, 0.012, x, 0, f + 0.008);
      for (let y = -h / 2 + 0.11; y < h / 2 - 0.08; y += 0.065) {
        if (Math.abs(y) < 0.06) continue;
        box(g, M.shutter, sw - 0.1, 0.05, 0.012, x, y, z).rotation.x = 0.55;
      }
      for (const y of [-h / 3, h / 3]) box(g, M.blackMetal, 0.07, 0.025, 0.02, x - side * sw / 2, y, z + 0.03);
    }
    // curtains
    if (o.curtain !== false) {
      box(g, M.blackMetal, w + 0.4, 0.025, 0.025, 0, h / 2 + 0.14, -f - 0.09);
      for (const side of [-1, 1]) for (let i = 0; i < 4; i++)
        cyl(g, M.linen, 0.035, 0.045, h + 0.25, side * (w / 2 + 0.14 - i * 0.065), 0, -f - 0.09 - (i % 2) * 0.02, 8);
    }
  }

  // Wall + its windows in one call
  function facade(def, windows = [], holes = []) {
    const openings = [...windows.map(w => ({ ...w, glass: true })), ...holes];
    wall({ ...def, openings });
    windows.forEach(w => windowUnit(def.axis, def.at, def.out, w));
  }
  const W = (c, width, v0, v1, extra = {}) => ({ u0: c - width / 2, u1: c + width / 2, v0, v1, ...extra });

  /* ====================== EXTERIOR SHELL ====================== */
  const ext = { outer: M.brick, y0: 0, y1: EAVE };
  // left wing front
  facade({ ...ext, axis: 'x', at: 4.2, a: -7.125, b: -1.475, out: 1 }, [
    W(-5.6, 1.1, 1.0, 2.7, { shutters: true }), W(-3.0, 1.1, 1.0, 2.7, { shutters: true }),
    W(-5.6, 1.1, 4.2, 5.75, { shutters: true }), W(-3.0, 1.1, 4.2, 5.75, { shutters: true }),
  ]);
  facade({ ...ext, axis: 'z', at: -1.6, a: 3.125, b: 4.075, out: 1 });
  // entry wall: stone below, brick above
  facade({ axis: 'x', at: 3, a: -1.475, b: 1.075, out: 1, outer: M.stone, y0: 0, y1: F2 }, [],
    [{ u0: -0.75, u1: 0.35, v0: F1, v1: 2.55 }]);
  facade({ axis: 'x', at: 3, a: -1.475, b: 1.075, out: 1, outer: M.brick, y0: F2, y1: EAVE },
    [W(-0.2, 1.0, 4.35, 5.75)]);
  facade({ ...ext, axis: 'z', at: 1.2, a: 3.0, b: 5.075, out: -1 });
  // garage front: brick ground storey, siding above
  facade({ axis: 'x', at: 5.2, a: 1.075, b: 7.125, out: 1, outer: M.brick, y0: 0, y1: F2 }, [],
    [{ u0: 1.65, u1: 6.55, v0: 0, v1: 2.6 }]);
  facade({ axis: 'x', at: 5.2, a: 1.075, b: 7.125, out: 1, outer: M.siding, y0: F2, y1: EAVE },
    [W(4.1, 2.0, 4.15, 5.65, { double: true, lintel: false })]);
  // sides
  facade({ ...ext, axis: 'z', at: -7, a: -4.875, b: 4.075, out: -1 }, [
    W(-2.8, 1.0, 1.4, 2.7), W(2.0, 1.0, 1.0, 2.7), W(-2.8, 1.0, 4.4, 5.7), W(2.0, 1.0, 4.4, 5.7)]);
  facade({ ...ext, axis: 'z', at: 7, a: -4.875, b: 5.075, out: 1 }, [
    W(-3.1, 1.1, 1.2, 2.7), W(-3.1, 0.8, 4.9, 5.7, { curtain: false }), W(2.2, 1.0, 4.4, 5.7)]);
  // rear
  facade({ ...ext, axis: 'x', at: -5, a: -7.125, b: 7.125, out: -1 }, [
    W(-5.2, 1.5, 1.45, 2.7, { curtain: false }), W(4.2, 1.6, 1.1, 2.6),
    W(-4.4, 1.2, 4.3, 5.7), W(-0.7, 0.9, 4.5, 5.7), W(4.2, 0.8, 4.9, 5.7, { curtain: false }),
  ], [{ u0: -3.05, u1: -2.0, v0: F1, v1: 2.5 }]);

  // stone water table + brick belt course
  const skirt = (x0, x1, z0, z1) => block(house, M.stone, x0, x1, 0, 0.55, z0, z1);
  skirt(-7.18, -1.53, 4.32, 4.39); skirt(-1.475, -0.82, 3.12, 3.19); skirt(0.42, 1.075, 3.12, 3.19);
  skirt(1.08, 1.65, 5.32, 5.39); skirt(6.55, 7.18, 5.32, 5.39);
  skirt(-7.19, -7.12, -5.18, 4.32); skirt(7.12, 7.19, -5.18, 5.32);
  skirt(-7.12, -3.05, -5.19, -5.12); skirt(-2.0, 7.12, -5.19, -5.12);
  block(house, M.soldier, -7.16, -1.54, 3.3, 3.5, 4.32, 4.36);
  block(house, M.trim, 1.07, 7.16, F2 - 0.02, F2 + 0.16, 5.3, 5.37);

  // corner boards + real clapboards on the garage upper storey
  for (const x of [1.14, 7.07]) block(house, M.trim, x - 0.08, x + 0.08, F2, EAVE, 5.31, 5.36);
  const board = (x0, x1, y) => {
    if (x1 - x0 < 0.05) return;
    const b = box(house, M.siding, x1 - x0, 0.165, 0.022, (x0 + x1) / 2, y, 5.343);
    b.rotation.x = -0.09;
  };
  for (let y = F2 + 0.24; y < EAVE + 2.0; y += 0.15) {
    const half = y > EAVE ? 2.9 * (1 - (y - EAVE) / 2.15) - 0.05 : 2.86;
    const x0 = 4.1 - half, x1 = 4.1 + half;
    if (y > 4.04 && y < 5.82) { board(x0, 3.0, y); board(5.2, x1, y); } else board(x0, x1, y);
  }

  /* ====================== ROOFS ====================== */
  function roof({ axis, c, half, a, b, eave, rise, oh = 0.4 }) {
    const pitch = rise / half, ang = Math.atan(pitch), run = half + oh;
    const slope = run / Math.cos(ang), len = b - a;
    const place = geo => {
      if (axis === 'x') { geo.rotateY(Math.PI / 2); geo.translate((a + b) / 2, 0, c); }
      else geo.translate(c, 0, (a + b) / 2);
      return geo;
    };
    for (const s of [-1, 1]) {
      const geo = new THREE.BoxGeometry(slope, 0.11, len);
      const p = geo.attributes.position, uv = geo.attributes.uv;
      for (let i = 0; i < p.count; i++) uv.setXY(i, p.getZ(i) / 2, -s * p.getX(i) / 2);
      geo.rotateZ(-s * ang);
      geo.translate(s * run / 2, eave + rise - pitch * run / 2 + 0.06, 0);
      addMesh(house, place(geo), [M.trim, M.trim, M.shingle, M.trim, M.trim, M.trim]);
      // rake boards at both gable ends
      for (const e of [-1, 1]) {
        const r = new THREE.BoxGeometry(slope, 0.2, 0.05);
        r.rotateZ(-s * ang);
        r.translate(s * run / 2, eave + rise - pitch * run / 2 - 0.02, e * (len / 2 + 0.01));
        addMesh(house, place(r), M.trim);
      }
      // K-style gutter
      const gut = new THREE.CylinderGeometry(0.075, 0.075, len, 10, 1, true, -Math.PI / 2, Math.PI);
      gut.rotateX(Math.PI / 2);
      gut.translate(s * (run + 0.04), eave - pitch * oh + 0.02, 0);
      addMesh(house, place(gut), M.trim);
    }
    const cap = new THREE.CylinderGeometry(0.075, 0.075, len + 0.04, 8);
    cap.rotateX(Math.PI / 2); cap.translate(0, eave + rise + 0.1, 0);
    addMesh(house, place(cap), M.shingle);
  }

  function gableEnd(mat, axis, at, c, half, base, rise) {
    const s = new THREE.Shape();
    s.moveTo(-half, 0); s.lineTo(half, 0); s.lineTo(0, rise); s.closePath();
    const geo = new THREE.ExtrudeGeometry(s, { depth: T, bevelEnabled: false });
    geo.translate(0, 0, -T / 2);
    if (axis === 'z') { geo.rotateY(Math.PI / 2); geo.translate(at, base, c); }
    else geo.translate(c, base, at);
    projectUV(geo, mat);
    addMesh(house, geo, mat);
  }

  roof({ axis: 'x', c: -1, half: 4, a: -7.45, b: 7.45, eave: EAVE, rise: 2.67, oh: 0.45 });
  gableEnd(M.brick, 'z', -7, -1, 4, EAVE, 2.67);
  gableEnd(M.brick, 'z', 7, -1, 4, EAVE, 2.67);
  roof({ axis: 'z', c: -4.3, half: 2.7, a: -0.3, b: 4.6, eave: EAVE, rise: 2.0, oh: 0.35 });
  gableEnd(M.brick, 'x', 4.2, -4.3, 2.7, EAVE, 2.0);
  roof({ axis: 'z', c: 4.1, half: 2.9, a: -0.5, b: 5.6, eave: EAVE, rise: 2.15, oh: 0.35 });
  gableEnd(M.siding, 'x', 5.2, 4.1, 2.9, EAVE, 2.15);

  // gable louvre vents
  for (const [x, y, z] of [[-4.3, 7.45, 4.34], [4.1, 7.75, 5.36]]) {
    box(house, M.trim, 0.56, 0.7, 0.06, x, y, z);
    for (let i = 0; i < 7; i++) box(house, M.shutter, 0.44, 0.055, 0.03, x, y - 0.25 + i * 0.083, z + 0.04).rotation.x = 0.6;
  }
  // roof penetrations on rear slope
  for (const [x, z] of [[-3, -3], [2.5, -3.4]]) {
    const y = EAVE + (z + 5) * 0.667;
    cyl(house, M.blackMetal, 0.06, 0.06, 0.5, x, y + 0.25, z);
    box(house, M.blackMetal, 0.4, 0.18, 0.4, x + 1, y + 0.15, z);
  }
  // downspouts
  for (const [x, z] of [[-7.2, 4.2], [-7.2, -5.1], [7.2, -5.1], [7.2, 5.2], [-1.45, 4.3]]) {
    cyl(house, M.trim, 0.045, 0.045, EAVE - 0.45, x, (EAVE - 0.45) / 2 + 0.15, z, 8);
    box(house, M.trim, 0.1, 0.08, 0.28, x, 0.14, z + (z < 0 ? -0.1 : 0.1));
    for (let y = 1; y < 6; y += 1.6) box(house, M.steel, 0.12, 0.04, 0.12, x, y, z);
  }
  // skirt roof above garage door
  const pent = box(house, M.shingle, 6.1, 0.09, 0.62, 4.12, 3.18, 5.55);
  pent.rotation.x = 0.5;
  box(house, M.trim, 6.14, 0.13, 0.05, 4.12, 2.99, 5.84);
  for (const x of [1.3, 4.1, 6.9]) box(house, M.trim, 0.1, 0.24, 0.28, x, 2.88, 5.46);

  /* ====================== PORTICO ====================== */
  walk(block(house, M.concrete, -1.475, 1.075, 0, F1, 3.0, 5.2));
  walk(block(house, M.concrete, -1.1, 0.7, 0, 0.2, 5.2, 5.55));
  walk(block(house, M.concrete, -1.1, 0.7, 0, 0.1, 5.55, 5.9));
  for (const x of [-1.25, 0.85]) {
    block(house, M.stone, x - 0.24, x + 0.24, F1, 1.2, 4.76, 5.24);
    box(house, M.concrete, 0.58, 0.09, 0.58, x, 1.245, 5.0, 0.02);
    solid(x - 0.27, x + 0.27, F1, 1.3, 4.73, 5.27);
    box(house, M.trim, 0.32, 0.12, 0.32, x, 1.35, 5.0, 0.015);
    cyl(house, M.trim, 0.1, 0.13, 1.55, x, 2.185, 5.0, 24);
    box(house, M.trim, 0.3, 0.1, 0.3, x, 3.01, 5.0, 0.015);
    solid(x - 0.14, x + 0.14, 1.3, 3.0, 4.86, 5.14);
  }
  block(house, M.trim, -1.45, 1.05, 3.05, 3.27, 4.88, 5.12);
  for (const x of [-1.37, 0.97]) block(house, M.trim, x - 0.08, x + 0.08, 3.05, 3.27, 3.1, 4.9);
  block(house, M.trim, -1.4, 1.0, 3.21, 3.25, 3.1, 4.9);
  roof({ axis: 'z', c: -0.2, half: 1.3, a: 3.1, b: 5.3, eave: 3.3, rise: 0.75, oh: 0.15 });
  gableEnd(M.trim, 'x', 5.05, -0.2, 1.3, 3.27, 0.75);
  // door surround
  for (const x of [-0.82, 0.42]) box(house, M.trim, 0.14, 2.32, 0.08, x, F1 + 1.16, 3.15);
  box(house, M.trim, 1.5, 0.18, 0.12, -0.2, 2.66, 3.16);
  box(house, M.trim, 1.6, 0.05, 0.16, -0.2, 2.77, 3.17);
  box(house, M.darkWood, 0.9, 0.025, 0.55, -0.2, F1 + 0.015, 3.5, 0.008); // door mat

  /* ====================== DOORS ====================== */
  function hinged({ name, x, y, z, ry = 0, w, h, dir, mat = M.trim, glazed = false }) {
    const pivot = new THREE.Group(); pivot.position.set(x, y, z); pivot.rotation.y = ry; house.add(pivot);
    const leaf = new THREE.Group(); pivot.add(leaf);
    box(leaf, mat, w - 0.02, h - 0.02, 0.05, w / 2, h / 2, 0, 0.006);
    for (const s of [-1, 1]) {
      const rows = glazed ? [[0.45, 0.55], [1.15, 0.6]] : [[0.4, 0.45], [1.05, 0.65], [1.77, 0.5]];
      for (const [cy, ph] of rows) for (const cx of [w * 0.3, w * 0.7]) {
        box(leaf, mat, w * 0.28, ph, 0.014, cx, cy, s * 0.028, 0.006);
        box(leaf, mat, w * 0.2, ph - 0.1, 0.014, cx, cy, s * 0.038, 0.006);
      }
      if (glazed) {
        box(leaf, M.glass, w * 0.68, 0.45, 0.01, w / 2, h - 0.4, s * 0.031);
        for (let i = -1; i <= 1; i++) box(leaf, mat, 0.022, 0.45, 0.015, w / 2 + i * w * 0.17, h - 0.4, s * 0.036);
      }
      addMesh(leaf, new THREE.SphereGeometry(0.035, 16, 12), M.steel, w - 0.1, 1.0, s * 0.08);
      cyl(leaf, M.steel, 0.012, 0.012, 0.06, w - 0.1, 1.0, s * 0.05).rotation.x = Math.PI / 2;
      cyl(leaf, M.steel, 0.028, 0.028, 0.02, w - 0.1, 1.15, s * 0.035).rotation.x = Math.PI / 2;
    }
    for (const yy of [0.25, h / 2, h - 0.25]) cyl(leaf, M.steel, 0.014, 0.014, 0.1, 0.01, yy, 0.03, 8);
    registerDoor(name, pivot, leaf, s => { pivot.rotation.y = ry + dir * 1.66 * s; }, 1.8);
  }

  function registerDoor(name, root, leaf, pose, speed) {
    const index = colliders.length;
    colliders.push(new THREE.Box3()); localBoxes.push(null);
    const d = {
      name, root, t: 0, target: 0,
      toggle() { d.target = d.target ? 0 : 1; },
      refresh() {
        const box3 = colliders[index];
        if (d.t !== d.target || (name === 'garage' && d.t === 1)) return box3.makeEmpty();
        house.updateMatrixWorld(true); box3.setFromObject(leaf);
      },
      update(dt) {
        if (d.t === d.target) return;
        d.t = THREE.MathUtils.clamp(d.t + Math.sign(d.target - d.t) * dt * speed / 1.66, 0, 1);
        pose(d.t * d.t * (3 - 2 * d.t));
        d.refresh();
      },
    };
    root.traverse(o => {
      o.userData.interactive = 'door'; o.userData.toggle = d.toggle; o.userData.door = d; o.userData.noBake = true;
    });
    root.name = `door_${name}`;
    doors.push(d);
  }

  hinged({ name: 'front', x: -0.75, y: F1, z: 3, w: 1.1, h: 2.25, dir: 1, mat: M.doorPaint, glazed: true });
  hinged({ name: 'back', x: -3.05, y: F1, z: -5, w: 1.05, h: 2.2, dir: -1, mat: M.trim, glazed: true });
  const zDoor = (name, x, z0, y, dir) => hinged({ name, x, y, z: z0, ry: -Math.PI / 2, w: 1.0, h: 2.15, dir });
  zDoor('toGarage', 1.2, 1.7, F1, 1);
  zDoor('study', 1.2, -4.5, F1, 1);
  zDoor('master', -1.6, 1.4, F2, -1);
  zDoor('bedroom2', -1.6, -4.5, F2, -1);
  zDoor('bonusRoom', 1.2, 1.6, F2, 1);
  zDoor('bathroom', 1.2, -4.5, F2, 1);

  // Sectional overhead garage door that follows its ceiling track
  {
    const g = new THREE.Group(); g.position.set(4.1, 0, 5.2); house.add(g);
    const H = 2.6, sh = H / 4, sections = [];
    for (let i = 0; i < 4; i++) {
      const s = new THREE.Group(); g.add(s); sections.push(s);
      box(s, M.garageDoor, 4.88, sh - 0.012, 0.05, 0, 0, 0, 0.008);
      for (let k = 0; k < 8; k++) {
        const x = -2.135 + k * 0.61;
        if (i === 3) {
          box(s, M.trim, 0.52, 0.42, 0.02, x, 0, 0.032);
          box(s, M.screen.clone(), 0.01, 0.01, 0.01, x, 0, 0); // hidden backing point
          box(s, M.shutter, 0.44, 0.34, 0.012, x, 0, 0.043);
          box(s, M.glass, 0.44, 0.34, 0.006, x, 0, 0.052);
          box(s, M.trim, 0.018, 0.34, 0.012, x, 0, 0.055);
        } else {
          box(s, M.garageDoor, 0.52, 0.45, 0.018, x, 0, 0.032, 0.008);
          box(s, M.garageDoor, 0.4, 0.33, 0.018, x, 0, 0.044, 0.008);
        }
      }
      if (i === 1) box(s, M.blackMetal, 0.3, 0.04, 0.05, 0, -0.1, 0.07);
    }
    const pose = t => sections.forEach((s, i) => {
      const d = sh * (i + 0.5) + t * H;
      const k = THREE.MathUtils.clamp((d - H + 0.3) / 0.6, 0, 1);
      s.position.set(0, Math.min(d, H + 0.04), -Math.max(0, d - H));
      s.rotation.x = -k * Math.PI / 2;
    });
    pose(0);
    registerDoor('garage', g, g, pose, 0.9);
    for (const x of [1.72, 6.48]) {
      box(house, M.steel, 0.05, H, 0.05, x, H / 2, 5.04);
      box(house, M.steel, 0.05, 0.05, H, x, H + 0.08, 3.7);
    }
    for (const x of [1.6, 6.6]) box(house, M.trim, 0.12, 2.68, 0.08, x, 1.34, 5.34);
    box(house, M.trim, 5.12, 0.12, 0.08, 4.1, 2.66, 5.34);
  }

  /* ====================== FLOORS & CEILINGS ====================== */
  const floor = (mat, x0, x1, z0, z1, top, thick = 0.3) =>
    walk(block(house, [M.trim, M.trim, mat, M.drywall, M.trim, M.trim], x0, x1, top - thick, top, z0, z1));
  floor(M.wood, -6.88, 1.2, -4.88, 3.0, F1);
  floor(M.wood, -6.88, -1.6, 3.0, 4.08, F1);
  floor(M.wood, 1.2, 6.88, -4.88, -1.2, F1);
  floor(M.garageFloor, 1.2, 6.88, -1.2, 5.2, GAR, 0.06);
  floor(M.wood, -6.88, 0, -4.88, 2.88, F2);
  floor(M.wood, -6.88, -1.6, 2.88, 4.08, F2);
  floor(M.wood, 0, 1.2, -4.88, -3.12, F2);
  floor(M.wood, 0, 1.2, 1.2, 2.88, F2);
  floor(M.wood, 1.2, 6.88, -1, 5.08, F2);
  floor(M.tile, 1.2, 6.88, -4.88, -1, F2);
  block(house, M.drywall, -6.88, 6.88, 6.3, 6.42, -4.88, 2.88);
  block(house, M.drywall, -6.88, -1.72, 6.3, 6.42, 2.88, 4.08);
  block(house, M.drywall, 1.32, 6.88, 6.3, 6.42, 2.88, 5.08);
  walk(block(house, M.wood, 0.98, 1.4, GAR, 0.18, 1.7, 2.7)); // garage step

  /* ====================== INTERIOR WALLS ====================== */
  const iw = { t: 0.15 };
  const door = (u0, y, w = 1.0, h = 2.15) => ({ u0, u1: u0 + w, v0: y, v1: y + h });
  wall({ ...iw, axis: 'z', at: -1.6, a: -4.88, b: 2.88, y0: F1, y1: 3.2,
    openings: [{ u0: -4.5, u1: -3.0, v0: F1, v1: 2.6 }, { u0: 0.6, u1: 2.6, v0: F1, v1: 2.7 }] });
  wall({ ...iw, axis: 'x', at: 0, a: -6.88, b: -1.68, y0: F1, y1: 3.2,
    openings: [{ u0: -5.0, u1: -2.8, v0: F1, v1: 2.7 }] });
  wall({ ...iw, axis: 'z', at: 1.2, a: -4.88, b: 3.0, y0: 0, y1: 3.2,
    openings: [door(-4.5, F1), door(1.7, F1)] });
  wall({ ...iw, axis: 'x', at: -1.2, a: 1.28, b: 6.88, y0: 0, y1: 3.2 });
  wall({ ...iw, axis: 'z', at: -1.6, a: -4.88, b: 2.88, y0: F2, y1: 6.3,
    openings: [door(-4.5, F2), door(1.4, F2)] });
  wall({ ...iw, axis: 'x', at: -0.5, a: -6.88, b: -1.68, y0: F2, y1: 6.3 });
  wall({ ...iw, axis: 'z', at: 1.2, a: -4.88, b: 2.88, y0: F2, y1: 6.3,
    openings: [door(-4.5, F2), door(1.6, F2)] });
  wall({ ...iw, axis: 'x', at: -1, a: 1.28, b: 6.88, y0: F2, y1: 6.3 });
  wall({ t: 0.08, axis: 'x', at: -3.12, a: 0, b: 1.12, y0: F1, y1: 3.05 }); // under-stair wall

  // baseboards & crown moulding
  const moulding = (x0, x1, z0, z1, y, h = 3) => {
    for (const [yy, hh] of [[y, 0.12], [y + h - 0.22 - 0.07, 0.07]]) {
      if (yy === y && h === 0) continue;
      block(house, M.trim, x0, x1, yy, yy + hh, z0, z0 + 0.025);
      block(house, M.trim, x0, x1, yy, yy + hh, z1 - 0.025, z1);
    }
  };
  moulding(-6.87, -1.68, -4.87, -0.08, F1, 3.19);
  moulding(-6.87, -1.68, -0.42, 2.0, F2, 3.09);
  moulding(1.29, 6.87, -0.92, 2.0, F2, 3.09);
  for (const [x, z0, z1, y] of [[-6.86, -4.8, 4.0, F1], [-6.86, -4.8, 4.0, F2], [6.86, -0.9, 5.0, F2], [6.86, -4.8, -1.3, F1]])
    box(house, M.trim, 0.025, 0.12, z1 - z0, x, y + 0.06, (z0 + z1) / 2);

  /* ====================== STAIRCASE ====================== */
  const rise = 0.2, run = 0.27, z0 = 1.2;
  for (let i = 1; i <= 16; i++) {
    const top = F1 + rise * i, zb = z0 - run * i, zf = zb + run;
    block(house, M.trim, 0.04, 1.12, Math.max(F1, top - 0.42), top - 0.045, zb, zf);
    block(house, M.darkWood, 0.02, 1.12, top - 0.045, top, zb, zf + 0.035);
    solid(-0.05, 0.05, F1, top + 0.95, zb, zf);
    cyl(house, M.trim, 0.018, 0.018, 0.92, 0.04, top + 0.46, zb + run / 2, 8);
    box(house, M.fabric, 0.6, 0.008, run, 0.6, top + 0.004, zb + run / 2);
  }
  const rail = box(house, M.darkWood, 0.075, 0.065, Math.hypot(16 * run, 16 * rise), 0.04, F1 + 1.72 + 0.8, z0 - 8 * run);
  rail.position.y = F1 + 8.5 * rise + 0.92;
  rail.rotation.x = Math.atan(rise / run);
  box(house, M.trim, 0.12, 1.15, 0.12, 0.04, F1 + 0.575, z0 + 0.03, 0.01);
  // smooth invisible ramp for the ground raycast
  const rampGeo = new THREE.BufferGeometry();
  rampGeo.setAttribute('position', new THREE.Float32BufferAttribute([
    0, F1, z0 + run, 1.12, F1, z0 + run, 1.12, F2, z0 - 15 * run,
    0, F1, z0 + run, 1.12, F2, z0 - 15 * run, 0, F2, z0 - 15 * run], 3));
  rampGeo.computeVertexNormals();
  const ramp = walk(new THREE.Mesh(rampGeo, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })));
  ramp.visible = false; house.add(ramp);
  const topPad = walk(block(house, M.darkWood, 0, 1.12, F2 - 0.02, F2, z0 - 16 * run, z0 - 15 * run));
  topPad.visible = false;
  // upstairs guard rail
  for (let z = -2.95; z <= 1.2; z += 0.14) cyl(house, M.trim, 0.016, 0.016, 0.95, 0.02, F2 + 0.475, z, 8);
  for (let x = 0.14; x < 1.1; x += 0.14) cyl(house, M.trim, 0.016, 0.016, 0.95, x, F2 + 0.475, 1.22, 8);
  box(house, M.darkWood, 0.075, 0.06, 4.3, 0.02, F2 + 0.97, -0.92);
  box(house, M.darkWood, 1.14, 0.06, 0.075, 0.57, F2 + 0.97, 1.22);
  solid(-0.05, 0.06, F2, F2 + 1, -3.12, 1.25);
  solid(0, 1.12, F2, F2 + 1, 1.17, 1.27);

  /* ====================== FURNITURE ====================== */
  // Builds a group at (x,y,z); optional collider from its bounds
  function piece(x, y, z, ry, build, isSolid = true) {
    const g = new THREE.Group(); build(g);
    g.position.set(x, y, z); g.rotation.y = ry; house.add(g);
    if (isSolid) {
      g.updateMatrixWorld(true);
      const b = new THREE.Box3().setFromObject(g);
      solid(b.min.x, b.max.x, b.min.y, b.max.y, b.min.z, b.max.z);
    }
    return g;
  }
  const legs = (g, mat, w, d, h) => {
    for (const x of [-1, 1]) for (const z of [-1, 1]) box(g, mat, 0.06, h, 0.06, x * (w / 2 - 0.06), h / 2, z * (d / 2 - 0.06));
  };
  const sofa = (w, mat) => g => {
    legs(g, M.darkWood, w, 0.9, 0.12);
    box(g, mat, w, 0.25, 0.9, 0, 0.245, 0, 0.05);
    const n = w > 1.4 ? 3 : 1, cw = (w - 0.4) / n;
    for (let i = 0; i < n; i++) {
      const x = -w / 2 + 0.2 + cw * (i + 0.5);
      box(g, mat, cw - 0.02, 0.17, 0.66, x, 0.45, 0.09, 0.07);
      box(g, mat, cw - 0.02, 0.45, 0.2, x, 0.73, -0.24, 0.09).rotation.x = -0.12;
    }
    box(g, mat, w, 0.55, 0.18, 0, 0.6, -0.37, 0.07);
    for (const s of [-1, 1]) box(g, mat, 0.2, 0.42, 0.9, s * (w / 2 - 0.1), 0.5, 0, 0.08);
    if (n === 3) for (const s of [-1, 1]) box(g, M.linen, 0.4, 0.34, 0.12, s * (w / 2 - 0.45), 0.7, -0.08, 0.055).rotation.z = s * 0.2;
  };
  const table = (w, d, h, mat = M.darkWood) => g => {
    box(g, mat, w, 0.05, d, 0, h - 0.025, 0, 0.012); legs(g, mat, w, d, h - 0.05);
    box(g, mat, w - 0.14, 0.08, d - 0.14, 0, h - 0.09, 0);
  };
  const shelf = (w, h, d) => g => {
    for (const s of [-1, 1]) box(g, M.darkWood, 0.04, h, d, s * w / 2, h / 2, 0);
    box(g, M.darkWood, w, h, 0.02, 0, h / 2, -d / 2);
    for (let i = 0; i <= 4; i++) {
      const y = 0.03 + i * (h - 0.06) / 4;
      box(g, M.darkWood, w, 0.035, d, 0, y, 0);
      if (i < 4) for (let x = -w / 2 + 0.06; x < w / 2 - 0.1;) {
        const bw = rr(0.025, 0.06), bh = rr(0.17, 0.3);
        box(g, [M.red, M.navy, M.green, M.linen, M.cardboard][rnd() * 5 | 0], bw, bh, d * 0.7, x + bw / 2, y + bh / 2 + 0.018, 0);
        x += bw + (rnd() < 0.12 ? 0.14 : 0.004);
      }
    }
  };
  const tv = w => g => {
    box(g, M.blackMetal, w, w * 0.57, 0.05, 0, 0, 0, 0.012);
    box(g, M.screen, w - 0.05, w * 0.57 - 0.05, 0.008, 0, 0, 0.03);
  };
  const rug = (x, y, z, w, d, mat) => {
    box(house, M.linen, w, 0.012, d, x, y + 0.006, z);
    box(house, mat, w - 0.24, 0.014, d - 0.24, x, y + 0.008, z);
  };
  const art = (x, y, z, ry, w = 0.8, h = 0.6) => piece(x, y, z, ry, g => {
    box(g, M.darkWood, w, h, 0.035, 0, 0, 0);
    box(g, M.linen, w - 0.08, h - 0.08, 0.01, 0, 0, 0.02);
    box(g, M.navy, w * 0.5, h * 0.28, 0.005, -0.06, -0.08, 0.027);
    box(g, M.green, w * 0.34, h * 0.4, 0.005, 0.14, 0.0, 0.029);
  }, false);
  const bed = (w, cover) => g => {
    legs(g, M.darkWood, w, 2.1, 0.18);
    box(g, M.darkWood, w + 0.08, 0.2, 2.14, 0, 0.27, 0, 0.02);
    box(g, M.linen, w, 0.24, 2.05, 0, 0.47, 0, 0.09);
    box(g, cover, w + 0.05, 0.1, 1.4, 0, 0.6, 0.35, 0.045);
    box(g, M.linen, w + 0.06, 0.04, 0.25, 0, 0.66, -0.35, 0.018);
    box(g, M.darkWood, w + 0.12, 1.15, 0.1, 0, 0.6, -1.1, 0.03);
    for (const s of w > 1.3 ? [-1, 1] : [0]) box(g, M.linen, 0.6, 0.16, 0.38, s * w * 0.23, 0.66, -0.75, 0.075);
  };
  const cabinet = (w, h, d, doorsN = 2, top = M.stone) => g => {
    box(g, M.blackMetal, w, 0.1, d - 0.08, 0, 0.05, -0.04);
    box(g, M.trim, w, h - 0.14, d, 0, (h - 0.04) / 2 + 0.03, 0);
    const dw = w / doorsN;
    for (let i = 0; i < doorsN; i++) {
      const x = -w / 2 + dw * (i + 0.5);
      box(g, M.trim, dw - 0.03, h - 0.3, 0.02, x, h / 2 - 0.02, d / 2 + 0.008, 0.006);
      box(g, M.trim, dw - 0.14, h - 0.42, 0.012, x, h / 2 - 0.02, d / 2 + 0.022, 0.004);
      box(g, M.steel, 0.14, 0.018, 0.025, x, h - 0.24, d / 2 + 0.04);
    }
    box(g, top, w + 0.03, 0.045, d + 0.04, 0, h, 0.01, 0.01);
  };

  // --- Living room ---
  rug(-4.3, F1, 2.1, 3.2, 2.4, M.navy);
  piece(-4.3, F1, 0.6, 0, sofa(2.3, M.fabric));
  piece(-4.3, F1, 2.0, 0, table(1.2, 0.6, 0.42));
  piece(-6.2, F1, 2.9, 2.2, sofa(1.0, M.navy));
  piece(-4.3, F1, 3.8, Math.PI, cabinet(1.9, 0.55, 0.42, 4, M.darkWood));
  piece(-4.3, F1 + 1.05, 3.92, Math.PI, tv(1.3), false);
  piece(-2.05, F1, 3.7, Math.PI, shelf(0.75, 1.9, 0.32));
  art(-6.85, 2.0, 1.0, Math.PI / 2);

  // --- Kitchen & dining ---
  piece(-4.8, F1, -4.55, 0, cabinet(3.0, 0.92, 0.62, 5));
  piece(-6.55, F1, -3.1, Math.PI / 2, cabinet(1.6, 0.92, 0.6, 3));
  for (const [x, w] of [[-6.15, 0.55], [-4.2, 0.9]]) {
    box(house, M.trim, w, 0.8, 0.34, x, 2.35, -4.7);
    box(house, M.trim, w - 0.08, 0.7, 0.02, x, 2.35, -4.52, 0.006);
  }
  piece(-5.2, F1 + 0.95, -4.5, 0, g => {        // sink
    box(g, M.steel, 0.72, 0.012, 0.44, 0, 0, 0);
    box(g, M.blackMetal, 0.62, 0.008, 0.34, 0, 0.008, 0);
    addMesh(g, new THREE.TorusGeometry(0.11, 0.016, 8, 20, Math.PI), M.steel, 0, 0.22, -0.13).rotation.y = Math.PI / 2;
    cyl(g, M.steel, 0.018, 0.018, 0.22, 0, 0.11, -0.24);
  }, false);
  piece(-6.52, F1 + 0.945, -3.1, Math.PI / 2, g => {   // cooktop
    box(g, M.blackMetal, 0.75, 0.02, 0.5, 0, 0, 0, 0.005);
    for (const x of [-0.2, 0.2]) for (const z of [-0.12, 0.12])
      addMesh(g, new THREE.TorusGeometry(0.075, 0.009, 6, 20), M.steel, x, 0.018, z).rotation.x = Math.PI / 2;
  }, false);
  box(house, M.steel, 0.5, 0.18, 0.8, -6.62, 2.15, -3.1);
  box(house, M.steel, 0.28, 0.8, 0.3, -6.72, 2.65, -3.1);
  piece(-6.42, F1, -1.65, Math.PI / 2, g => {     // fridge
    box(g, M.steel, 0.92, 1.85, 0.75, 0, 0.93, 0, 0.025);
    box(g, M.blackMetal, 0.012, 1.78, 0.01, 0, 0.93, 0.378);
    for (const x of [-0.07, 0.07]) box(g, M.steel, 0.03, 0.8, 0.05, x, 1.1, 0.41, 0.01);
  });
  piece(-4.7, F1, -3.05, 0, cabinet(1.6, 0.92, 0.75, 3));
  rug(-3.4, F1, -1.35, 2.4, 1.7, M.fabric);
  piece(-3.4, F1, -1.35, 0, table(1.6, 0.9, 0.76, M.wood));

  // --- Foyer & hall ---
  piece(-1.3, F1, -1.2, Math.PI / 2, table(1.1, 0.36, 0.82));
  art(-1.5, 2.0, -1.2, Math.PI / 2, 0.7, 0.9);
  piece(-1.5, F1 + 1.5, -0.2, Math.PI / 2, g => box(g, M.mirror, 0.4, 0.8, 0.02, 0, 0, 0), false);

  // --- Study (ground, right rear) ---
  piece(4.2, F1, -4.4, 0, table(1.7, 0.75, 0.76));
  piece(4.2, F1 + 1.06, -4.55, 0, tv(0.62), false);
  box(house, M.blackMetal, 0.06, 0.16, 0.06, 4.2, F1 + 0.83, -4.57);
  box(house, M.blackMetal, 0.44, 0.022, 0.16, 4.2, F1 + 0.775, -4.22);
  piece(6.6, F1, -2.0, -Math.PI / 2, shelf(1.2, 2.1, 0.34));
  piece(2.6, F1, -1.55, Math.PI, shelf(1.4, 1.2, 0.34));
  rug(4.0, F1, -3.2, 2.6, 1.8, M.green);

  // --- Garage ---
  piece(6.45, GAR, 0.3, -Math.PI / 2, table(2.2, 0.7, 0.92, M.wood));
  box(house, M.cardboard, 0.03, 0.9, 2.0, 6.84, 1.7, 0.3);             // pegboard
  for (let i = 0; i < 6; i++) {
    cyl(house, M.steel, 0.014, 0.014, 0.35, 6.8, 1.7, -0.45 + i * 0.3, 8);
    box(house, i % 2 ? M.red : M.blackMetal, 0.04, 0.08, 0.12, 6.79, 1.9, -0.45 + i * 0.3, 0.01);
  }
  piece(3.0, GAR, -0.85, 0, g => {                                     // steel racking
    for (const x of [-1, 1]) for (const z of [-0.22, 0.22]) box(g, M.blackMetal, 0.04, 1.9, 0.04, x, 0.95, z);
    for (const y of [0.15, 0.75, 1.35, 1.88]) box(g, M.steel, 2.04, 0.03, 0.5, 0, y, 0);
  });
  piece(6.35, GAR, -0.65, 0, g => {                                    // water heater
    cyl(g, M.ceramic, 0.3, 0.3, 1.45, 0, 0.8, 0, 24);
    cyl(g, M.steel, 0.29, 0.3, 0.08, 0, 1.56, 0, 24);
    cyl(g, M.steel, 0.03, 0.03, 1.5, 0.12, 2.35, 0, 8);
  });

  // --- Master bedroom ---
  rug(-4.3, F2, 2.0, 3.0, 2.6, M.fabric);
  piece(-5.4, F2, 1.8, Math.PI / 2, bed(1.7, M.navy));
  for (const z of [0.55, 3.05]) {
    piece(-6.55, F2, z, Math.PI / 2, cabinet(0.5, 0.55, 0.42, 1, M.darkWood));
    piece(-6.55, F2 + 0.57, z, 0, g => {
      cyl(g, M.ceramic, 0.04, 0.09, 0.28, 0, 0.14, 0); cyl(g, M.bulb, 0.11, 0.16, 0.2, 0, 0.38, 0);
    }, false);
  }
  piece(-4.3, F2, 3.75, Math.PI, cabinet(1.5, 0.85, 0.48, 3, M.darkWood));
  piece(-2.15, F2, -0.1, 0, cabinet(0.8, 2.0, 0.55, 2, M.trim));
  art(-6.85, 5.1, 1.8, Math.PI / 2, 1.2, 0.5);

  // --- Bedroom 2 ---
  piece(-6.1, F2, -2.6, 0, bed(1.05, M.green));
  piece(-3.3, F2, -0.95, Math.PI, table(1.3, 0.62, 0.76, M.wood));
  piece(-4.7, F2, -0.82, Math.PI, shelf(0.9, 1.7, 0.32));
  rug(-4.0, F2, -2.8, 2.0, 1.8, M.navy);

  // --- Bonus room over garage ---
  rug(4.1, F2, 2.0, 3.4, 2.8, M.green);
  piece(4.1, F2, 0.0, 0, sofa(2.4, M.navy));
  piece(4.1, F2, 1.7, 0, table(1.1, 0.6, 0.4));
  piece(4.1, F2, 4.7, Math.PI, cabinet(2.0, 0.5, 0.42, 4, M.darkWood));
  piece(4.1, F2 + 0.95, 4.82, Math.PI, tv(1.4), false);
  piece(6.65, F2, 0.3, -Math.PI / 2, shelf(1.5, 1.8, 0.34));

  // --- Bathroom ---
  piece(6.45, F2, -2.9, 0, g => {                                      // tub
    box(g, M.ceramic, 0.8, 0.12, 1.8, 0, 0.1, 0, 0.04);
    for (const s of [-1, 1]) {
      box(g, M.ceramic, 0.1, 0.48, 1.8, s * 0.36, 0.34, 0, 0.045);
      box(g, M.ceramic, 0.8, 0.48, 0.1, 0, 0.34, s * 0.86, 0.045);
    }
    cyl(g, M.steel, 0.02, 0.02, 0.25, 0, 0.7, -0.86);
    box(g, M.steel, 0.04, 0.03, 0.18, 0, 0.82, -0.78);
  });
  piece(3.4, F2, -4.55, 0, cabinet(1.5, 0.86, 0.55, 3));
  for (const x of [3.05, 3.75]) {
    cyl(house, M.ceramic, 0.2, 0.14, 0.1, x, F2 + 0.94, -4.5, 24);
    cyl(house, M.steel, 0.014, 0.014, 0.18, x, F2 + 0.97, -4.74);
  }
  box(house, M.mirror, 1.4, 0.55, 0.02, 3.4, F2 + 1.38, -4.86);
  piece(2.8, F2, -1.45, Math.PI, g => {                                // toilet
    cyl(g, M.ceramic, 0.14, 0.11, 0.38, 0, 0.19, 0.05);
    cyl(g, M.ceramic, 0.21, 0.16, 0.08, 0, 0.42, 0.08, 24);
    box(g, M.ceramic, 0.42, 0.42, 0.18, 0, 0.62, -0.2, 0.04);
  });

  /* ====================== LIGHTING ====================== */
  const lamps = { in: [], out: [] };
  function light(kind, x, y, z, intensity, dist, color = '#ffd9a8') {
    const l = new THREE.PointLight(color, intensity, dist, 2);
    l.position.set(x, y, z); l.userData.base = intensity;
    (kind === 'in' ? lightsIn : lightsOut).add(l); lamps[kind].push(l);
  }
  for (const [x, y, z, i] of [
    [-4.3, 3.2, 2.0, 12], [-4.2, 3.2, -2.6, 14], [-0.7, 3.2, 2.0, 7], [4.0, 3.2, -3.1, 10], [4.1, 3.2, 1.8, 12],
    [-4.3, 6.3, 1.8, 10], [-4.2, 6.3, -2.7, 10], [-0.7, 6.3, -1.0, 9], [4.1, 6.3, 2.0, 12], [4.0, 6.3, -3.0, 8],
  ]) {
    cyl(house, M.steel, 0.2, 0.2, 0.035, x, y - 0.018, z, 24);
    cyl(house, M.bulb, 0.165, 0.13, 0.06, x, y - 0.065, z, 24);
    light('in', x, y - 0.3, z, i, 7);
  }
  function lantern(x, y, z) {
    box(house, M.blackMetal, 0.12, 0.3, 0.03, x, y, z);
    box(house, M.blackMetal, 0.04, 0.04, 0.14, x, y + 0.15, z + 0.07);
    box(house, M.bulb, 0.1, 0.18, 0.1, x, y, z + 0.14);
    for (const dx of [-1, 1]) for (const dz of [-1, 1]) box(house, M.blackMetal, 0.015, 0.22, 0.015, x + dx * 0.057, y, z + 0.14 + dz * 0.057);
    cyl(house, M.blackMetal, 0.02, 0.11, 0.09, x, y + 0.15, z + 0.14, 4).rotation.y = Math.PI / 4;
    box(house, M.blackMetal, 0.13, 0.025, 0.13, x, y - 0.11, z + 0.14);
    light('out', x, y, z + 0.35, 5, 7);
  }
  lantern(0.72, 1.95, 3.15); lantern(1.38, 2.0, 5.35); lantern(6.85, 2.0, 5.35);
  // security floodlights on the rear
  for (const x of [-0.2, 0.2]) cyl(house, M.bulb, 0.09, 0.06, 0.12, x, 3.35, -5.22).rotation.x = -1.1;
  box(house, M.blackMetal, 0.3, 0.1, 0.08, 0, 3.45, -5.16);
  light('out', 0, 3.1, -5.8, 18, 12, '#e8f0ff');
  // house number plaque
  const nc = canvas(256), nx = nc.getContext('2d');
  nx.fillStyle = '#1b1c1e'; nx.fillRect(0, 0, 256, 256);
  nx.fillStyle = '#e8d9ae'; nx.font = 'bold 170px Georgia'; nx.textAlign = 'center'; nx.textBaseline = 'middle';
  nx.fillText('5', 128, 140);
  box(house, new THREE.MeshStandardMaterial({ map: tex(nc, true), roughness: 0.4 }), 0.24, 0.24, 0.02, -1.12, 2.0, 3.14);

  /* ====================== SITE & LANDSCAPING ====================== */
  if (options.site !== false) buildSite();

  function buildSite() {
    const slab = (mat, x0, x1, z0, z1, top) => walk(block(house, mat, x0, x1, top - 0.08, top, z0, z1));
    slab(M.grass, -13, 12, -10, 10.9, 0.005);
    slab(M.concrete, 1.45, 6.75, 5.2, 11.1, 0.025);
    slab(M.concrete, -0.8, 0.4, 5.9, 9.3, 0.022);
    slab(M.concrete, -13, 12, 9.3, 10.4, 0.03);
    slab(M.asphalt, -13, 12, 11.1, 15, 0.008);
    block(house, M.concrete, -13, 1.45, 0, 0.14, 10.9, 11.1);
    block(house, M.concrete, 6.75, 12, 0, 0.14, 10.9, 11.1);
    slab(M.concrete, -4.2, -1.2, -7.2, -5.2, 0.12); // rear patio
    slab(M.concrete, -3.1, -1.95, -5.5, -5.2, 0.21);
    block(house, M.mulch, -7.3, -1.55, 0, 0.04, 4.35, 5.6);
    block(house, M.mulch, 0.75, 1.4, 0, 0.04, 5.35, 5.9);

    // grass tufts (instanced)
    const blade = new THREE.ConeGeometry(0.012, 0.09, 3); blade.translate(0, 0.045, 0);
    const N = 9000, inst = new THREE.InstancedMesh(blade, new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 1 }), N);
    const d = new THREE.Object3D(), col = new THREE.Color();
    const hit = (x, z) => (x > -7.4 && x < 7.3 && z > -5.3 && z < 6) || (x > 1.35 && x < 6.85 && z > 5)
      || (x > -0.9 && x < 0.5 && z > 5) || (z > 9.2 && z < 10.5) || (x > -4.3 && x < -1.1 && z < -5 && z > -7.3);
    for (let i = 0; i < N; i++) {
      let x, z; do { x = rr(-13, 12); z = rr(-10, 10.85); } while (hit(x, z));
      d.position.set(x, 0, z); d.rotation.set(rr(-0.3, 0.3), rr(0, 6), rr(-0.3, 0.3)); d.scale.setScalar(rr(0.5, 1.2));
      d.updateMatrix(); inst.setMatrixAt(i, d.matrix);
      inst.setColorAt(i, col.setHSL(rr(0.22, 0.27), rr(0.4, 0.55), rr(0.2, 0.34)));
    }
    inst.userData.noBake = true; inst.receiveShadow = true; house.add(inst);

    const foliage = (x, y, z, rx, ry, count, size, mat) => {
      const g = new THREE.PlaneGeometry(size, size);
      for (let i = 0; i < count; i++) {
        const u = rr(-1, 1), a = rr(0, 6.28), r = Math.cbrt(rnd()), s = Math.sqrt(1 - u * u);
        const m = addMesh(house, g, mat, x + Math.cos(a) * s * r * rx, y + u * r * ry, z + Math.sin(a) * s * r * rx);
        m.rotation.set(rr(-1, 1), rr(0, 6.28), rr(-1, 1));
      }
    };
    // foundation shrubs
    for (let i = 0; i < 7; i++) {
      const x = -6.7 + i * 0.8, big = i % 2 === 0;
      foliage(x, big ? 0.42 : 0.28, 4.92, big ? 0.34 : 0.26, big ? 0.34 : 0.22, big ? 90 : 55, 0.24, big ? M.leaf : M.leafLight);
      addMesh(house, new THREE.SphereGeometry(big ? 0.23 : 0.16, 10, 8), M.green, x, big ? 0.3 : 0.2, 4.92);
    }
    foliage(1.05, 0.5, 5.65, 0.24, 0.55, 110, 0.2, M.leaf);
    foliage(7.6, 0.45, 5.4, 0.45, 0.45, 110, 0.28, M.leafLight);

    const tree = (x, z, h) => {
      cyl(house, M.bark, h * 0.028, h * 0.05, h * 0.6, x, h * 0.3, z, 10);
      for (let i = 0; i < 5; i++) {
        const b = cyl(house, M.bark, 0.025, 0.06, h * 0.32, x + Math.cos(i * 1.3) * h * 0.08, h * 0.6, z + Math.sin(i * 1.3) * h * 0.08, 6);
        b.rotation.set(Math.sin(i * 1.3) * 0.6, 0, -Math.cos(i * 1.3) * 0.6);
      }
      foliage(x, h * 0.76, z, h * 0.27, h * 0.27, 480, 0.55, M.leaf);
      solid(x - 0.25, x + 0.25, 0, h * 0.6, z - 0.25, z + 0.25);
    };
    tree(-11.2, -1, 7.5); tree(-10.8, -8, 8.5); tree(10, -7, 8); tree(1, -9.3, 6.5);

    // wood privacy fence with gate-width gap at the rear
    const fence = (x0, z0f, x1, z1f) => {
      const len = Math.hypot(x1 - x0, z1f - z0f), n = Math.floor(len / 0.155);
      const ang = Math.atan2(-(z1f - z0f), x1 - x0);
      for (let i = 0; i <= n; i++) {
        const t = i / n, x = x0 + (x1 - x0) * t, z = z0f + (z1f - z0f) * t;
        box(house, M.fence, 0.14, 1.75, 0.022, x, 0.92, z).rotation.y = ang;
        if (i % 14 === 0) box(house, M.fence, 0.11, 1.95, 0.11, x, 0.975, z);
      }
      for (const y of [0.4, 1.5]) box(house, M.fence, len, 0.09, 0.05, (x0 + x1) / 2, y, (z0f + z1f) / 2).rotation.y = ang;
      solid(Math.min(x0, x1) - 0.07, Math.max(x0, x1) + 0.07, 0, 1.85, Math.min(z0f, z1f) - 0.07, Math.max(z0f, z1f) + 0.07);
    };
    fence(-9.8, 1.8, -7.2, 1.8); fence(-9.8, 1.8, -9.8, -9.5); fence(7.2, -1.5, 10, -1.5); fence(10, -1.5, 10, -8);

    // AC condenser, meters, hose reel
    piece(7.7, 0, -3.8, 0, g => {
      box(g, M.concrete, 1.0, 0.08, 1.0, 0, 0.04, 0);
      box(g, M.steel, 0.82, 0.78, 0.82, 0, 0.47, 0, 0.05);
      for (let y = 0.18; y < 0.8; y += 0.055) box(g, M.blackMetal, 0.84, 0.014, 0.7, 0, y, 0);
      addMesh(g, new THREE.TorusGeometry(0.28, 0.018, 6, 24), M.blackMetal, 0, 0.88, 0).rotation.x = Math.PI / 2;
      for (let a = 0; a < 3; a++) box(g, M.blackMetal, 0.54, 0.01, 0.08, 0, 0.87, 0).rotation.y = a * 2.09;
    });
    box(house, M.steel, 0.14, 0.45, 0.32, 7.22, 1.3, -2.0);
    cyl(house, M.glass, 0.1, 0.1, 0.08, 7.32, 1.4, -2.0).rotation.z = Math.PI / 2;
    cyl(house, M.blackMetal, 0.025, 0.025, 1.1, 7.2, 0.55, -2.0, 8);
    for (let i = 0; i < 4; i++)
      addMesh(house, new THREE.TorusGeometry(0.22 - i * 0.018, 0.018, 8, 32), M.green, -7.19 - i * 0.015, 0.75, -0.6).rotation.y = Math.PI / 2;
    // mailbox
    piece(-1.6, 0, 10.65, 0, g => {
      box(g, M.darkWood, 0.11, 1.15, 0.11, 0, 0.575, 0);
      box(g, M.blackMetal, 0.24, 0.14, 0.46, 0, 1.2, 0);
      cyl(g, M.blackMetal, 0.12, 0.12, 0.46, 0, 1.27, 0).rotation.x = Math.PI / 2;
      box(g, M.red, 0.015, 0.2, 0.05, 0.135, 1.36, -0.05);
    });
  }

  /* ====================== BAKE STATIC GEOMETRY ====================== */
  // Merge static meshes by material: thousands of parts -> a few dozen draw calls
  (function bake() {
    house.updateMatrixWorld(true);
    const buckets = new Map(), dead = [];
    house.traverse(o => {
      if (!o.isMesh || o.isInstancedMesh || o.userData.noBake) return;
      const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
      g.applyMatrix4(o.matrixWorld);
      const arr = Array.isArray(o.material);
      const groups = arr ? g.groups : [{ start: 0, count: g.attributes.position.count, materialIndex: 0 }];
      for (const gr of groups) {
        const mat = arr ? o.material[gr.materialIndex] : o.material;
        const part = new THREE.BufferGeometry();
        for (const name of ['position', 'normal', 'uv']) {
          const a = g.attributes[name];
          part.setAttribute(name, new THREE.BufferAttribute(
            a.array.slice(gr.start * a.itemSize, (gr.start + gr.count) * a.itemSize), a.itemSize));
        }
        if (!buckets.has(mat)) buckets.set(mat, []);
        buckets.get(mat).push(part);
      }
      g.dispose(); dead.push(o);
    });
    dead.forEach(o => { o.removeFromParent(); o.geometry.dispose(); });
    buckets.forEach((list, mat) => {
      addMesh(house, mergeGeometries(list, false), mat);
      list.forEach(g => g.dispose());
    });
  })();

  /* ====================== PICKABLE PROPS ====================== */
  // Each prop is ONE mesh (origin at its base) so any pick-up system can grab it
  const P = (geo, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => {
    geo.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(1, 1, 1)));
    return [geo, mat];
  };
  const B = (w, h, d) => new THREE.BoxGeometry(w, h, d);
  const C = (a, b, h, s = 16) => new THREE.CylinderGeometry(a, b, h, s);
  function prop(name, parts, x, y, z, ry = 0, mass = 3) {
    const by = new Map();
    for (const [g, m] of parts) {
      if (!by.has(m)) by.set(m, []);
      by.get(m).push(g.index ? g.toNonIndexed() : g);
    }
    const merged = [...by.values()].map(l => mergeGeometries(l, false));
    const mesh = new THREE.Mesh(mergeGeometries(merged, true), [...by.keys()]);
    mesh.name = name; mesh.castShadow = mesh.receiveShadow = true;
    Object.assign(mesh.userData, { pickable: true, mass, home: { pos: new THREE.Vector3(x, y, z), ry } });
    props.push(mesh);
  }
  const chair = (x, y, z, ry) => prop('chair', [
    P(B(0.45, 0.05, 0.45), M.wood, 0, 0.46),
    ...[-0.19, 0.19].flatMap(px => [-0.19, 0.19].map(pz => P(B(0.045, 0.44, 0.045), M.darkWood, px, 0.22, pz))),
    P(B(0.045, 0.52, 0.045), M.darkWood, -0.19, 0.74, -0.2), P(B(0.045, 0.52, 0.045), M.darkWood, 0.19, 0.74, -0.2),
    P(B(0.42, 0.11, 0.03), M.wood, 0, 0.93, -0.2), P(B(0.36, 0.06, 0.025), M.wood, 0, 0.72, -0.2),
  ], x, y, z, ry, 5);
  for (const [x, z, r] of [[-3.8, -2.0, 0], [-3.0, -2.0, 0], [-3.8, -0.7, Math.PI], [-3.0, -0.7, Math.PI]]) chair(x, F1, z, r);
  chair(4.2, F1, -3.75, Math.PI);
  chair(-3.3, F2, -1.65, 0);
  for (const x of [-5.1, -4.4]) prop('stool', [
    P(C(0.18, 0.18, 0.06), M.darkWood, 0, 0.66), P(C(0.025, 0.04, 0.64), M.blackMetal, 0, 0.32), P(C(0.2, 0.2, 0.025), M.blackMetal, 0, 0.012),
  ], x, F1, -2.35);

  const cone = (x, y, z) => prop('cone', [
    P(B(0.34, 0.035, 0.34), M.blackMetal, 0, 0.018), P(C(0.03, 0.13, 0.55), M.orange, 0, 0.31),
    P(C(0.067, 0.087, 0.1), M.ceramic, 0, 0.34),
  ], x, y, z, 0, 1.5);
  cone(1.8, GAR, -0.2); cone(2.2, GAR, 0.1);
  const carton = (x, y, z, s, ry) => prop('box', [
    P(B(s, s * 0.8, s), M.cardboard, 0, s * 0.4), P(B(s * 0.14, 0.004, s * 1.005), M.linen, 0, s * 0.801),
  ], x, y, z, ry, 2);
  carton(2.4, GAR + 0.765, -0.85, 0.42, 0.1); carton(3.0, GAR + 0.765, -0.85, 0.36, -0.2);
  carton(3.6, GAR + 1.365, -0.85, 0.4, 0); carton(1.8, GAR, 0.8, 0.55, 0.3);
  prop('extinguisher', [
    P(C(0.085, 0.085, 0.42), M.red, 0, 0.21), P(new THREE.SphereGeometry(0.085, 16, 8), M.red, 0, 0.42),
    P(C(0.025, 0.025, 0.08), M.blackMetal, 0, 0.52), P(B(0.13, 0.025, 0.03), M.blackMetal, 0.035, 0.57),
    P(B(0.08, 0.12, 0.004), M.linen, 0, 0.25, 0.085),
  ], 1.45, GAR, 3.4, 0, 4);
  prop('toolbox', [
    P(B(0.48, 0.2, 0.22), M.red, 0, 0.1), P(B(0.5, 0.04, 0.23), M.blackMetal, 0, 0.21),
    P(new THREE.TorusGeometry(0.09, 0.014, 8, 16, Math.PI), M.steel, 0, 0.23),
  ], 6.45, GAR + 0.92, 0.9, Math.PI / 2, 4);
  prop('hammer', [P(C(0.016, 0.02, 0.32), M.wood, 0, 0.025, 0, 0, 0, Math.PI / 2), P(B(0.05, 0.05, 0.13), M.steel, 0.16, 0.025)],
    6.35, GAR + 0.92, 0.1, 0.5, 1);
  prop('wrench', [P(B(0.26, 0.012, 0.028), M.steel, 0, 0.012),
    P(new THREE.TorusGeometry(0.03, 0.01, 6, 16, 4.7), M.steel, 0.155, 0.012, 0, Math.PI / 2, 0, 0.8)],
    6.4, GAR + 0.92, -0.35, -0.3, 0.5);
  for (const [x, m] of [[2.2, M.navy], [2.5, M.green]]) prop('paintCan', [
    P(C(0.1, 0.1, 0.22), M.steel, 0, 0.11), P(C(0.102, 0.102, 0.12), m, 0, 0.11), P(C(0.085, 0.085, 0.008), M.blackMetal, 0, 0.224),
  ], x, GAR + 0.165, -0.8, 0, 3);
  prop('barrel', [
    P(C(0.29, 0.29, 0.88, 24), M.navy, 0, 0.44),
    ...[0.04, 0.3, 0.6, 0.86].map(y => P(new THREE.TorusGeometry(0.292, 0.014, 8, 32), M.blackMetal, 0, y, 0, Math.PI / 2)),
  ], 6.4, GAR, 2.2, 0, 18);
  const bin = (x, z, mat) => prop('wheelieBin', [
    P(B(0.6, 0.95, 0.65), mat, 0, 0.56), P(B(0.66, 0.07, 0.72), mat, 0, 1.07), P(B(0.6, 0.04, 0.05), M.blackMetal, 0, 1.06, -0.4),
    ...[-0.3, 0.3].map(px => P(C(0.11, 0.11, 0.06), M.blackMetal, px, 0.11, -0.27, 0, 0, Math.PI / 2)),
    P(B(0.5, 0.09, 0.1), mat, 0, 0.045, 0.2),
  ], x, 0, z, Math.PI / 2, 12);
  bin(7.6, 1.2, M.green); bin(7.6, 2.1, M.navy);
  const pot = (x, y, z) => {
    const leaves = [];
    for (let i = 0; i < 40; i++) leaves.push(P(new THREE.PlaneGeometry(0.2, 0.2), M.leaf,
      rr(-0.14, 0.14), rr(0.4, 0.75), rr(-0.14, 0.14), rr(-1, 1), rr(0, 6), rr(-1, 1)));
    prop('pottedPlant', [P(C(0.19, 0.13, 0.36), M.stone, 0, 0.18), P(C(0.17, 0.17, 0.02), M.mulch, 0, 0.36), ...leaves], x, y, z, 0, 5);
  };
  pot(0.75, F1, 3.45); pot(-6.4, F1, 0.4);
  prop('books', [P(B(0.24, 0.045, 0.17), M.red, 0, 0.023), P(B(0.22, 0.04, 0.16), M.navy, 0.01, 0.066, 0, 0, 0.2)], -4.6, F1 + 0.42, 2.0);
  prop('mug', [P(C(0.045, 0.04, 0.1), M.ceramic, 0, 0.05), P(new THREE.TorusGeometry(0.028, 0.007, 6, 12), M.ceramic, 0.05, 0.05)],
    4.75, F1 + 0.76, -4.25, 0, 0.3);

  /* ====================== API ====================== */
  const propParent = options.propsToScene === false ? house : scene;
  props.forEach(p => propParent.add(p));
  scene.add(house);

  function place(position = new THREE.Vector3(), rotationY = 0) {
    house.position.copy(position); house.rotation.y = rotationY; house.updateMatrixWorld(true);
    localBoxes.forEach((b, i) => { if (b) colliders[i].copy(b).applyMatrix4(house.matrixWorld); });
    doors.forEach(d => d.refresh());
    props.forEach(p => {
      const { pos, ry } = p.userData.home;
      p.position.copy(pos); p.rotation.set(0, ry, 0);
      if (propParent !== house) { p.position.applyMatrix4(house.matrixWorld); p.rotation.y += rotationY; }
    });
  }

  function setTimeOfDay(hours) {
    const sun = Math.max(0, Math.sin((hours - 6) / 12 * Math.PI));
    const night = 1 - THREE.MathUtils.smoothstep(sun, 0, 0.35);
    lamps.in.forEach(l => { l.intensity = l.userData.base * (0.3 + 0.7 * night); });
    lamps.out.forEach(l => { l.intensity = l.userData.base * night; });
    M.bulb.emissiveIntensity = 0.15 + 2.2 * night;
    M.screen.emissiveIntensity = 0.4 + 0.5 * night;
  }

  const ray = new THREE.Raycaster(), centre = new THREE.Vector2();
  function tryInteract(camera, maxDistance = 2.8) {
    ray.setFromCamera(centre, camera); ray.far = maxDistance;
    const hit = ray.intersectObject(house, true).find(h => h.object.visible && !h.object.material.transparent || h.object.userData.door);
    hit?.object.userData.door?.toggle();
    return !!hit?.object.userData.door;
  }

  place(options.position, options.rotationY);
  setTimeOfDay(options.hours ?? 14);

  return {
    group: house, colliders, walkables, doors, props,
    lights: { interior: lightsIn, exterior: lightsOut },
    update: dt => doors.forEach(d => d.update(dt)),
    setTimeOfDay, tryInteract, place,
  };
}