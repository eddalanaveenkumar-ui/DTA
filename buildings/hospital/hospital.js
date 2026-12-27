import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

/* =====================================================================
   MAJOR CITY HOSPITAL / TRAUMA CENTER
   Units: metres. Origin: ground centre of the central tower. Front: +Z.
   ===================================================================== */

const H = 4;          // storey height
const SLAB = 0.15;    // finished floor height above storey datum

/* ---------------------------- TEXTURES ------------------------------ */
let seed = 1337;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

function canvas(size) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  return [c, c.getContext('2d')];
}

function tex(c, srgb = false) {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const gray = v => { const n = Math.round(THREE.MathUtils.clamp(v, 0, 1) * 255); return `rgb(${n},${n},${n})`; };

/** Generic layered PBR generator: albedo, bump, roughness, metalness. */
function surface({ color, rough = 0.8, metal = 0, tile = 2, size = 512, joints, stagger = false,
  jointColor = '#8d8a84', speckle = 9000, stains = 0, streak = 0, chips = 0, bump = 1.2, vary = 0.05 }) {
  const [a, A] = canvas(size), [b, B] = canvas(size), [r, R] = canvas(size), [m, M] = canvas(size);
  A.fillStyle = color; A.fillRect(0, 0, size, size);
  B.fillStyle = gray(0.6); B.fillRect(0, 0, size, size);
  R.fillStyle = gray(rough); R.fillRect(0, 0, size, size);
  M.fillStyle = gray(metal); M.fillRect(0, 0, size, size);

  if (joints) {                       // per-panel tonal variation
    const [cols, rows] = joints, w = size / cols, h = size / rows;
    for (let j = 0; j < rows; j++) for (let i = -1; i < cols; i++) {
      const off = stagger && j % 2 ? w / 2 : 0;
      A.fillStyle = rnd() > 0.5 ? `rgba(255,255,255,${rnd() * vary})` : `rgba(0,0,0,${rnd() * vary})`;
      A.fillRect(i * w + off, j * h, w, h);
    }
  }
  for (let i = 0; i < speckle; i++) { // fine grain
    const x = rnd() * size, y = rnd() * size, s = 1 + rnd() * 2, l = rnd() > 0.5;
    A.fillStyle = l ? 'rgba(255,255,255,0.09)' : 'rgba(0,0,0,0.09)';
    A.fillRect(x, y, s, s);
    B.fillStyle = gray(l ? 0.7 : 0.5); B.fillRect(x, y, s, s);
  }
  for (let i = 0; i < chips; i++) {   // terrazzo / gravel aggregate
    A.fillStyle = ['#d9d4c8', '#8f9498', '#b7a58d', '#f4f2ec'][i % 4];
    A.beginPath(); A.arc(rnd() * size, rnd() * size, 1 + rnd() * 3, 0, 7); A.fill();
  }
  for (let i = 0; i < streak; i++) {  // wood grain / brushed metal
    const y = rnd() * size;
    A.fillStyle = `rgba(${rnd() > 0.5 ? '255,255,255' : '40,20,0'},0.08)`;
    A.fillRect(0, y, size, 1 + rnd() * 2);
    R.fillStyle = gray(rough + (rnd() - 0.5) * 0.2); R.fillRect(0, y, size, 1);
  }
  for (let i = 0; i < stains; i++) {  // weathering
    const x = rnd() * size, y = rnd() * size, rad = 15 + rnd() * 60;
    const g = A.createRadialGradient(x, y, 0, x, y, rad);
    g.addColorStop(0, 'rgba(70,60,45,0.07)'); g.addColorStop(1, 'rgba(70,60,45,0)');
    A.fillStyle = g; A.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    R.fillStyle = 'rgba(255,255,255,0.05)'; R.beginPath(); R.arc(x, y, rad / 2, 0, 7); R.fill();
  }
  if (joints) {                       // recessed grout lines
    const [cols, rows] = joints, w = size / cols, h = size / rows;
    const line = (x, y, lw, lh) => {
      A.fillStyle = jointColor; A.fillRect(x, y, lw, lh);
      B.fillStyle = gray(0.15); B.fillRect(x, y, lw, lh);
      R.fillStyle = gray(0.95); R.fillRect(x, y, lw, lh);
    };
    for (let j = 0; j < rows; j++) {
      line(0, j * h, size, 3);
      const off = stagger && j % 2 ? w / 2 : 0;
      for (let i = 0; i < cols; i++) line(i * w + off, j * h, 3, h);
    }
  }
  const mat = new THREE.MeshStandardMaterial({
    map: tex(a, true), bumpMap: tex(b), bumpScale: bump,
    roughnessMap: tex(r), metalnessMap: tex(m), roughness: 1, metalness: 1
  });
  mat.userData.tile = tile;
  return mat;
}

/** Text / logo sign. Emissive so it glows at night. */
function signMat(text, { w = 1024, h = 128, bg = '#f2f0ea', fg = '#b3141c', cross = false } = {}) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d');
  g.fillStyle = bg; g.fillRect(0, 0, w, h);
  if (cross) {
    g.fillStyle = '#c4161c'; g.beginPath(); g.arc(w / 2, h / 2, w * 0.46, 0, 7); g.fill();
    g.fillStyle = '#fff';
    g.fillRect(w * 0.4, h * 0.18, w * 0.2, h * 0.64);
    g.fillRect(w * 0.18, h * 0.4, w * 0.64, h * 0.2);
  } else {
    g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle';
    let fs = h * 0.66;
    do { g.font = `bold ${fs}px Arial`; fs -= 2; } while (g.measureText(text).width > w * 0.95);
    g.fillText(text, w / 2, h / 2 + 2);
  }
  const t = tex(c, true);
  return new THREE.MeshStandardMaterial({ map: t, emissiveMap: t, emissive: 0xffffff, emissiveIntensity: 0.1, roughness: 0.45 });
}

function helipadMat() {
  const [c, g] = canvas(1024);
  g.fillStyle = '#565b5e'; g.fillRect(0, 0, 1024, 1024);
  for (let i = 0; i < 14000; i++) { g.fillStyle = `rgba(${rnd() > 0.5 ? 255 : 0},${rnd() > 0.5 ? 255 : 0},200,0.05)`; g.fillRect(rnd() * 1024, rnd() * 1024, 3, 3); }
  g.lineWidth = 34; g.strokeStyle = '#e8b923'; g.beginPath(); g.arc(512, 512, 470, 0, 7); g.stroke();
  g.lineWidth = 18; g.strokeStyle = '#eee'; g.beginPath(); g.arc(512, 512, 370, 0, 7); g.stroke();
  g.fillStyle = '#f4f4f4';
  g.fillRect(345, 285, 85, 455); g.fillRect(594, 285, 85, 455); g.fillRect(345, 470, 334, 85);
  return new THREE.MeshStandardMaterial({ map: tex(c, true), roughness: 0.85 });
}

function chainLinkMat() {
  const [c, g] = canvas(128);
  g.strokeStyle = '#aab0b4'; g.lineWidth = 4;
  for (let i = -128; i < 256; i += 32) {
    g.beginPath(); g.moveTo(i, 0); g.lineTo(i + 128, 128); g.stroke();
    g.beginPath(); g.moveTo(i + 128, 0); g.lineTo(i, 128); g.stroke();
  }
  const m = new THREE.MeshStandardMaterial({ map: tex(c, true), alphaTest: 0.4, side: THREE.DoubleSide, metalness: 0.7, roughness: 0.4 });
  m.userData.tile = 1;
  return m;
}

function makeMaterials() {
  const flat = (color, roughness = 0.6, metalness = 0, extra = {}) =>
    new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });
  return {
    stone: surface({ color: '#d9d5cb', joints: [4, 8], stagger: true, tile: 4, size: 1024, stains: 45, rough: 0.78 }),
    stoneDark: surface({ color: '#77787a', joints: [4, 4], tile: 2.4, rough: 0.42, speckle: 16000 }),
    trim: surface({ color: '#eeebe3', joints: [2, 1], tile: 3, rough: 0.6, stains: 10 }),
    concrete: surface({ color: '#b4b2ac', tile: 3, stains: 40, rough: 0.9 }),
    paving: surface({ color: '#bdb8ae', joints: [4, 4], tile: 2.4, stains: 25, rough: 0.88 }),
    asphalt: surface({ color: '#45474a', tile: 4, speckle: 30000, stains: 30, rough: 0.95 }),
    roof: surface({ color: '#8e9092', joints: [2, 2], tile: 6, chips: 1500, rough: 0.95 }),
    terrazzo: surface({ color: '#cbc7bd', joints: [2, 2], tile: 2, chips: 2500, rough: 0.22, bump: 0.4 }),
    vinyl: surface({ color: '#a9c2c4', joints: [2, 2], tile: 2.4, rough: 0.35, bump: 0.3, jointColor: '#93acae' }),
    paint: surface({ color: '#e9ebe6', tile: 3, speckle: 5000, stains: 8, rough: 0.88, bump: 0.4 }),
    ceiling: surface({ color: '#f0f0ec', joints: [4, 4], tile: 2.4, rough: 0.95, jointColor: '#b9bab6' }),
    metal: surface({ color: '#b9bec2', metal: 0.85, rough: 0.35, streak: 500, tile: 1 }),
    darkMetal: surface({ color: '#4c545b', metal: 0.7, rough: 0.42, streak: 300, tile: 1 }),
    wood: surface({ color: '#a9784b', streak: 700, rough: 0.5, tile: 1.2 }),
    grass: surface({ color: '#5d7d38', tile: 3, speckle: 30000, rough: 1 }),
    glass: new THREE.MeshPhysicalMaterial({
      color: 0x5f93ad, metalness: 0.25, roughness: 0.04, transparent: true, opacity: 0.36,
      clearcoat: 1, envMapIntensity: 2, side: THREE.DoubleSide, depthWrite: false
    }),
    white: flat(0xf3f4f2, 0.32, 0.1), red: flat(0xb81820, 0.35, 0.15), black: flat(0x15171a, 0.75),
    yellow: flat(0xe8b21f, 0.55), orange: flat(0xf2621b, 0.55), green: flat(0x2e7d4f, 0.5),
    blue: flat(0x2e5f94, 0.7), sheet: flat(0xdfeaf2, 0.95), chrome: flat(0xe2e6e8, 0.14, 1),
    leaf: flat(0x47702d, 0.9, 0, { flatShading: true }), bark: flat(0x5a4332, 1),
    carPaint: flat(0x33475f, 0.25, 0.7), curtain: flat(0x86b4bd, 0.95),
    screen: flat(0x06121a, 0.2, 0, { emissive: 0x2ec6b0, emissiveIntensity: 0.8 }),
    panel: flat(0xffffff, 0.5, 0, { emissive: 0xfff4e0, emissiveIntensity: 1.2 }),
    lamp: flat(0xfff2cc, 0.4, 0, { emissive: 0xffc870, emissiveIntensity: 0 }),
    beacon: flat(0xff2020, 0.4, 0, { emissive: 0xff1010, emissiveIntensity: 1 }),
    blueBeacon: flat(0x2060ff, 0.4, 0, { emissive: 0x1050ff, emissiveIntensity: 1 }),
    fence: chainLinkMat(), pad: helipadMat(),
    crossSign: signMat('', { w: 512, h: 512, cross: true }),
    mainSign: signMat('MAJOR CITY HOSPITAL'),
    erSign: signMat('EMERGENCY  &  TRAUMA CENTER'),
    ambSign: signMat('AMBULANCE', { w: 512 }),
    exitSign: signMat('EXIT  /  STAIRS', { w: 512, bg: '#14713f', fg: '#ffffff' })
  };
}

/* --------------------------- GEOMETRY ------------------------------- */
const Bx = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const Rb = (w, h, d, r = 0.05) => new RoundedBoxGeometry(w, h, d, 2, Math.min(r, Math.min(w, h, d) * 0.45));
const Cy = (rt, rb, h, s = 12) => new THREE.CylinderGeometry(rt, rb, h, s);
const Ico = (r, d = 1) => new THREE.IcosahedronGeometry(r, d);
const Tor = (r, t) => new THREE.TorusGeometry(r, t, 8, 24);

function matrix(x, y, z, rx = 0, ry = 0, rz = 0) {
  return new THREE.Matrix4().compose(new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(1, 1, 1));
}

function worldUV(g, tile) {
  const p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
    if (ay >= ax && ay >= az) uv.setXY(i, p.getX(i) / tile, p.getZ(i) / tile);
    else if (ax >= az) uv.setXY(i, p.getZ(i) / tile, p.getY(i) / tile);
    else uv.setXY(i, p.getX(i) / tile, p.getY(i) / tile);
  }
}

function mergeBuckets(buckets) {
  const out = [];
  for (const [mat, list] of buckets) {
    const geo = mergeGeometries(list.map(g => g.index ? g.toNonIndexed() : g), false);
    geo.computeBoundingSphere();
    out.push({ mat, geo });
  }
  return out;
}
const push = (map, mat, g) => { if (!map.has(mat)) map.set(mat, []); map.get(mat).push(g); };

/* ------------------------------ PREFABS ----------------------------- */
function prefabDefs(M) {
  const wheels = (p, xs, z, r) => xs.forEach(x => [-z, z].forEach(s => {
    p(M.black, Cy(r, r, 0.3, 18), x, r, s, Math.PI / 2);
    p(M.chrome, Cy(r * 0.55, r * 0.55, 0.32, 12), x, r, s, Math.PI / 2);
  }));
  return {
    bed(p) {          // head at -Z
      p(M.metal, Rb(1.05, 0.12, 2.2), 0, 0.5, 0);
      p(M.sheet, Rb(0.98, 0.2, 2.1, 0.08), 0, 0.66, 0);
      p(M.blue, Rb(1.02, 0.08, 1.2), 0, 0.78, 0.4);
      p(M.white, Rb(0.65, 0.14, 0.4, 0.07), 0, 0.82, -0.75);
      p(M.white, Rb(1.1, 0.7, 0.08), 0, 0.85, -1.12);
      p(M.white, Rb(1.1, 0.45, 0.08), 0, 0.72, 1.12);
      for (const x of [-0.55, 0.55]) {
        p(M.chrome, Bx(0.04, 0.04, 1.1), x, 0.95, -0.2);
        for (const z of [-0.7, 0.3]) p(M.chrome, Bx(0.04, 0.35, 0.04), x, 0.78, z);
        for (const z of [-0.9, 0.9]) {
          p(M.chrome, Cy(0.035, 0.035, 0.36), x * 0.85, 0.28, z);
          p(M.black, Cy(0.08, 0.08, 0.07), x * 0.85, 0.08, z, 0, 0, Math.PI / 2);
        }
      }
    },
    chair(p) {
      p(M.blue, Rb(0.5, 0.08, 0.5), 0, 0.46, 0);
      p(M.blue, Rb(0.5, 0.45, 0.07), 0, 0.78, -0.23, -0.08);
      for (const x of [-0.21, 0.21]) for (const z of [-0.21, 0.21]) p(M.chrome, Cy(0.022, 0.022, 0.44, 8), x, 0.22, z);
    },
    stool(p) {
      p(M.black, Cy(0.2, 0.2, 0.08), 0, 0.6, 0); p(M.chrome, Cy(0.03, 0.03, 0.55), 0, 0.3, 0);
      p(M.chrome, Cy(0.22, 0.25, 0.04), 0, 0.03, 0);
    },
    cone(p) {
      p(M.black, Rb(0.42, 0.05, 0.42), 0, 0.025, 0); p(M.orange, Cy(0.04, 0.16, 0.7), 0, 0.4, 0);
      p(M.white, Cy(0.085, 0.11, 0.13), 0, 0.42, 0);
    },
    extinguisher(p) {
      p(M.red, Cy(0.11, 0.11, 0.5, 16), 0, 0.25, 0); p(M.red, Ico(0.11, 2), 0, 0.5, 0);
      p(M.black, Cy(0.04, 0.04, 0.1), 0, 0.63, 0); p(M.black, Bx(0.18, 0.035, 0.05), 0.05, 0.69, 0);
      p(M.black, Tor(0.09, 0.015), 0.09, 0.52, 0);
    },
    iv(p) {
      p(M.chrome, Cy(0.018, 0.018, 1.7, 8), 0, 0.9, 0); p(M.chrome, Bx(0.4, 0.02, 0.02), 0, 1.74, 0);
      p(M.sheet, Rb(0.14, 0.24, 0.06), 0.15, 1.56, 0);
      for (const a of [0, Math.PI / 2]) p(M.darkMetal, Bx(0.55, 0.04, 0.06), 0, 0.06, 0, 0, a);
    },
    cart(p) {
      p(M.red, Rb(0.75, 0.75, 0.5), 0, 0.55, 0);
      for (let i = 0; i < 4; i++) p(M.chrome, Bx(0.5, 0.025, 0.02), 0, 0.3 + i * 0.17, 0.26);
      p(M.metal, Rb(0.8, 0.04, 0.55), 0, 0.95, 0); p(M.darkMetal, Rb(0.3, 0.24, 0.2), -0.15, 1.09, 0);
      p(M.screen, Bx(0.24, 0.17, 0.01), -0.15, 1.1, 0.105);
      wheels(p, [-0.28, 0.28], 0.18, 0.09);
    },
    wheelchair(p) {
      p(M.black, Rb(0.5, 0.06, 0.45), 0, 0.5, 0); p(M.black, Rb(0.5, 0.5, 0.05), 0, 0.8, -0.23);
      for (const x of [-0.31, 0.31]) {
        p(M.black, Tor(0.3, 0.025), x, 0.32, -0.08, 0, Math.PI / 2);
        p(M.chrome, Cy(0.05, 0.05, 0.07), x, 0.32, -0.08, 0, 0, Math.PI / 2);
        p(M.black, Cy(0.08, 0.08, 0.05), x * 0.8, 0.08, 0.32, 0, 0, Math.PI / 2);
        p(M.chrome, Bx(0.04, 0.04, 0.55), x * 0.85, 0.68, 0);
        p(M.chrome, Bx(0.03, 0.4, 0.03), x * 0.8, 0.29, 0.28);
      }
    },
    crate(p) {
      p(M.wood, Bx(0.6, 0.6, 0.6), 0, 0.3, 0);
      for (const y of [0.04, 0.56]) p(M.darkMetal, Bx(0.63, 0.06, 0.63), 0, y, 0);
    },
    oxygen(p) {
      p(M.green, Cy(0.13, 0.13, 0.95, 16), 0, 0.48, 0); p(M.green, Ico(0.13, 2), 0, 0.95, 0);
      p(M.chrome, Cy(0.04, 0.04, 0.14), 0, 1.13, 0);
    },
    bin(p) { p(M.yellow, Cy(0.22, 0.18, 0.6, 14), 0, 0.3, 0); p(M.black, Cy(0.23, 0.23, 0.05, 14), 0, 0.62, 0); },
    desk(p) {          // user sits at -Z side
      p(M.wood, Rb(1.6, 0.06, 0.8), 0, 0.76, 0); p(M.white, Bx(0.05, 0.72, 0.72), -0.75, 0.37, 0);
      p(M.white, Rb(0.45, 0.72, 0.72), 0.55, 0.37, 0); p(M.black, Rb(0.6, 0.38, 0.04), 0, 1.12, 0.15);
      p(M.screen, Bx(0.55, 0.33, 0.005), 0, 1.12, 0.127); p(M.black, Bx(0.06, 0.16, 0.06), 0, 0.86, 0.16);
      p(M.darkMetal, Bx(0.45, 0.02, 0.16), 0, 0.8, -0.18);
    },
    shelf(p) {
      for (const x of [-0.95, 0.95]) p(M.darkMetal, Bx(0.05, 2.2, 0.55), x, 1.1, 0);
      const cols = [M.white, M.blue, M.orange, M.green, M.sheet];
      for (let s = 0; s < 5; s++) {
        p(M.metal, Bx(1.9, 0.04, 0.55), 0, 0.15 + s * 0.48, 0);
        for (let i = 0; i < 8; i++) if (s < 4) {
          const h = 0.18 + rnd() * 0.18;
          p(cols[(s + i) % 5], Rb(0.18, h, 0.3, 0.02), -0.8 + i * 0.228, 0.17 + s * 0.48 + h / 2, 0);
        }
      }
    },
    lockers(p) {
      for (let i = 0; i < 5; i++) {
        const x = -1 + i * 0.5;
        p(M.blue, Rb(0.48, 1.9, 0.5, 0.02), x, 0.97, 0); p(M.chrome, Bx(0.03, 0.18, 0.02), x + 0.16, 1.05, 0.26);
        for (let s = 0; s < 3; s++) p(M.black, Bx(0.26, 0.02, 0.01), x, 1.65 + s * 0.06, 0.252);
      }
    },
    bench(p) {
      p(M.wood, Rb(1.8, 0.08, 0.5), 0, 0.46, 0); p(M.wood, Rb(1.8, 0.4, 0.06), 0, 0.78, -0.25, -0.1);
      for (const x of [-0.75, 0.75]) p(M.darkMetal, Bx(0.08, 0.44, 0.45), x, 0.22, 0);
    },
    plant(p) {
      p(M.stoneDark, Cy(0.35, 0.28, 0.55, 16), 0, 0.28, 0);
      [[0, 0.9, 0, 0.38], [0.18, 1.2, 0.08, 0.28], [-0.15, 1.25, -0.05, 0.25]].forEach(([x, y, z, r]) => p(M.leaf, Ico(r), x, y, z));
    },
    vending(p) {
      p(M.red, Rb(1, 1.9, 0.75, 0.06), 0, 0.95, 0); p(M.screen, Bx(0.62, 1.2, 0.02), -0.12, 1.15, 0.38);
      p(M.black, Bx(0.18, 0.5, 0.03), 0.34, 1.1, 0.38); p(M.black, Bx(0.6, 0.18, 0.03), -0.12, 0.3, 0.38);
    },
    tree(p) {
      p(M.bark, Cy(0.14, 0.22, 2.6, 9), 0, 1.3, 0);
      [[0, 3.5, 0, 1.4], [0.8, 3.1, 0.2, 0.9], [-0.7, 3.2, -0.3, 1], [0.1, 4.4, 0.1, 0.9], [-0.2, 3, 0.8, 0.8]]
        .forEach(([x, y, z, r]) => p(M.leaf, Ico(r, 1), x, y, z));
      p(M.concrete, Tor(0.8, 0.08), 0, 0.05, 0, Math.PI / 2);
    },
    streetLamp(p) {
      p(M.darkMetal, Cy(0.08, 0.13, 5.5), 0, 2.75, 0); p(M.darkMetal, Bx(1.1, 0.09, 0.09), 0.5, 5.45, 0);
      p(M.darkMetal, Rb(0.6, 0.18, 0.34), 1.1, 5.4, 0); p(M.lamp, Bx(0.45, 0.04, 0.24), 1.1, 5.29, 0);
    },
    ambulance(p) {     // front at +X
      p(M.white, Rb(3.9, 2.15, 2.35, 0.18), -1, 1.65, 0);
      p(M.white, Rb(1.5, 1.55, 2.2, 0.35), 1.7, 1.35, 0); p(M.white, Rb(0.9, 0.75, 2.15, 0.25), 2.65, 0.95, 0);
      p(M.glass, Bx(0.05, 0.65, 1.9), 2.47, 1.72, 0, 0, 0, 0.18);
      p(M.black, Bx(0.12, 0.3, 1.5), 3.1, 0.82, 0); p(M.darkMetal, Rb(0.2, 0.25, 2.3), 3.1, 0.55, 0);
      p(M.darkMetal, Rb(0.25, 0.22, 2.3), -2.98, 0.6, 0); p(M.darkMetal, Bx(5.5, 0.25, 2.1), 0, 0.6, 0);
      for (const s of [-1, 1]) {
        p(M.red, Bx(3.92, 0.28, 0.02), -1, 1.3, s * 1.19); p(M.red, Bx(1.3, 0.22, 0.02), 1.7, 1.15, s * 1.11);
        p(M.glass, Bx(0.85, 0.55, 0.03), 1.6, 1.72, s * 1.11);
        p(M.ambSign, new THREE.PlaneGeometry(2, 0.5), -0.6, 1.9, s * 1.195, 0, s > 0 ? 0 : Math.PI);
        p(M.crossSign, new THREE.CircleGeometry(0.34, 24), -2.3, 1.9, s * 1.197, 0, s > 0 ? 0 : Math.PI);
        p(M.lamp, Bx(0.05, 0.16, 0.32), 3.11, 1.05, s * 0.8); p(M.beacon, Bx(0.05, 0.3, 0.2), -2.97, 1.3, s * 0.95);
        p(M.black, Bx(0.12, 0.3, 0.22), 2.25, 1.6, s * 1.3);
      }
      p(M.black, Bx(0.02, 1.7, 0.04), -2.96, 1.65, 0);
      p(M.beacon, Rb(0.3, 0.16, 0.7), 0.6, 2.82, -0.55); p(M.blueBeacon, Rb(0.3, 0.16, 0.7), 0.6, 2.82, 0.55);
      wheels(p, [-1.9, 2.1], 1.05, 0.45);
    },
    car(p) {
      p(M.carPaint, Rb(4.2, 0.65, 1.85, 0.25), 0, 0.72, 0); p(M.glass, Rb(2.3, 0.6, 1.68, 0.28), -0.2, 1.3, 0);
      p(M.carPaint, Rb(1.6, 0.1, 1.65, 0.04), -0.3, 1.62, 0);
      for (const z of [-0.65, 0.65]) { p(M.lamp, Bx(0.05, 0.14, 0.36), 2.1, 0.78, z); p(M.red, Bx(0.05, 0.14, 0.36), -2.1, 0.8, z); }
      wheels(p, [-1.35, 1.35], 0.82, 0.34);
    },
    helicopter(p) {    // nose at +X
      p(M.white, Ico(1.25, 3), 0.9, 1.7, 0); p(M.white, Rb(3.2, 1.9, 2, 0.8), -0.2, 1.75, 0);
      p(M.glass, Ico(1.05, 3), 1.6, 1.85, 0); p(M.red, Rb(3.3, 0.55, 2.06, 0.2), -0.2, 1.35, 0);
      p(M.red, Cy(0.16, 0.45, 4.6, 14), -3.9, 2.1, 0, 0, 0, Math.PI / 2);
      p(M.red, Rb(0.7, 1.7, 0.14), -6.1, 2.7, 0, 0, 0, 0.35); p(M.white, Rb(0.6, 0.08, 2.1), -5.3, 2.1, 0);
      p(M.white, Rb(1.8, 0.5, 1.2, 0.2), -0.2, 2.85, 0); p(M.darkMetal, Cy(0.14, 0.18, 0.6), 0, 3.3, 0);
      for (const z of [-1, 1]) {
        p(M.darkMetal, Cy(0.08, 0.08, 4, 10), 0.1, 0.15, z * 1.1, 0, 0, Math.PI / 2);
        for (const x of [-0.8, 0.9]) p(M.darkMetal, Cy(0.06, 0.06, 1, 8), x, 0.6, z * 0.9, -z * 0.45);
        p(M.crossSign, new THREE.CircleGeometry(0.35, 24), -0.7, 1.95, z * 1.035, 0, z > 0 ? 0 : Math.PI);
      }
    }
  };
}

/* ============================ BUILDER =============================== */
export function createBuilding(scene, materials = {}, options = {}) {
  seed = 1337;
  const M = { ...makeMaterials(), ...materials };
  const group = new THREE.Group(); group.name = 'TraumaCenter';
  const props = new THREE.Group(), interiorLights = new THREE.Group(), exteriorLights = new THREE.Group();
  group.add(props, interiorLights, exteriorLights);

  const statics = new Map(), colliders = [], walkables = [], doors = [], pickables = [];
  const inAnchors = [], outAnchors = [], rotors = [];
  const walkMat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });

  /* ---------- primitives ---------- */
  function add(mat, geo, x, y, z, rx = 0, ry = 0, rz = 0, planar = false) {
    geo.applyMatrix4(matrix(x, y, z, rx, ry, rz));
    if (planar && mat.userData.tile) worldUV(geo, mat.userData.tile);
    push(statics, mat, geo);
  }
  const solid = (x0, x1, y0, y1, z0, z1) =>
    colliders.push(new THREE.Box3(new THREE.Vector3(x0, y0, z0), new THREE.Vector3(x1, y1, z1)));
  function box(mat, x0, x1, y0, y1, z0, z1, collide = false, bevel = 0) {
    const w = x1 - x0, h = y1 - y0, d = z1 - z0;
    add(mat, bevel ? Rb(w, h, d, bevel) : Bx(w, h, d), (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, 0, 0, 0, true);
    if (collide) solid(x0, x1, y0, y1, z0, z1);
  }
  function walkBox(x0, x1, y0, y1, z0, z1) {
    const m = new THREE.Mesh(Bx(x1 - x0, y1 - y0, z1 - z0), walkMat);
    m.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    m.visible = false; group.add(m); walkables.push(m);
  }
  /** Rectangle split around an optional hole [hx0,hx1,hz0,hz1]. */
  function rects(x0, x1, z0, z1, hole) {
    if (!hole) return [[x0, x1, z0, z1]];
    const [a, b, c, d] = hole;
    return [[x0, a, z0, z1], [b, x1, z0, z1], [a, b, z0, c], [a, b, d, z1]].filter(r => r[1] - r[0] > 0.01 && r[3] - r[2] > 0.01);
  }
  function floorSlab(mat, x0, x1, z0, z1, y, hole, ceiling = true) {
    for (const [a, b, c, d] of rects(x0, x1, z0, z1, hole)) {
      box(M.concrete, a, b, y - SLAB, y + SLAB - 0.02, c, d);
      box(mat, a, b, y + SLAB - 0.02, y + SLAB, c, d);
      walkBox(a, b, y - SLAB, y + SLAB, c, d);
      if (ceiling) box(M.ceiling, a, b, y - SLAB - 0.03, y - SLAB - 0.005, c, d);
    }
  }

  /* ---------- prefabs ---------- */
  const defs = prefabDefs(M), cache = {};
  function prefab(name) {
    if (!cache[name]) {
      const b = new Map();
      defs[name]((mat, geo, x, y, z, rx, ry, rz) => { geo.applyMatrix4(matrix(x, y, z, rx, ry, rz)); push(b, mat, geo); });
      const parts = mergeBuckets(b), bounds = new THREE.Box3();
      parts.forEach(p => { p.geo.computeBoundingBox(); bounds.union(p.geo.boundingBox); });
      cache[name] = { parts, bounds };
    }
    return cache[name];
  }
  /** Static copy: merged into the building, no extra draw calls. */
  function stamp(name, x, y, z, ry = 0, collide = true) {
    const m = matrix(x, y, z, 0, ry, 0), p = prefab(name);
    p.parts.forEach(q => push(statics, q.mat, q.geo.clone().applyMatrix4(m)));
    if (collide) colliders.push(p.bounds.clone().applyMatrix4(m));
  }
  /** Pickable copy: its own Group, shares geometry with all other copies. */
  function spawn(name, x, y, z, ry = 0) {
    const g = new THREE.Group(), p = prefab(name);
    p.parts.forEach(q => { const m = new THREE.Mesh(q.geo, q.mat); m.castShadow = m.receiveShadow = true; g.add(m); });
    g.position.set(x, y, z); g.rotation.y = ry; g.name = name;
    g.userData = { pickable: true, size: p.bounds.getSize(new THREE.Vector3()) };
    props.add(g); pickables.push(g);
    return g;
  }

  /* ---------- doors ---------- */
  function door({ axis, at, c, y, w, h = 2.6, slide = false, glazed = false, swing = 1 }) {
    const root = new THREE.Group();
    root.position.set(axis === 'x' ? c : at, y + SLAB, axis === 'x' ? at : c);
    if (axis === 'z') root.rotation.y = Math.PI / 2;
    const leaves = [], two = slide || w > 1.6, lw = two ? w / 2 : w;
    const part = (parent, mat, geo, x, yy, z) => {
      const m = new THREE.Mesh(geo, mat); m.position.set(x, yy, z); m.castShadow = mat !== M.glass;
      m.userData.interactive = 'door'; parent.add(m);
    };
    for (const side of two ? [-1, 1] : [-1]) {
      const pivot = new THREE.Group(); pivot.position.x = side * w / 2; root.add(pivot);
      const cx = -side * lw / 2, fm = glazed ? M.darkMetal : M.wood;
      if (glazed) {
        part(pivot, M.glass, Bx(lw - 0.14, h - 0.2, 0.025), cx, h / 2, 0);
        for (const e of [-1, 1]) part(pivot, fm, Bx(0.07, h, 0.07), cx + e * (lw / 2 - 0.045), h / 2, 0);
        for (const yy of [0.08, h - 0.05]) part(pivot, fm, Bx(lw - 0.02, 0.1, 0.07), cx, yy, 0);
      } else {
        part(pivot, fm, Rb(lw - 0.03, h - 0.03, 0.07, 0.015), cx, h / 2, 0);
        for (const e of [-1, 1]) {
          part(pivot, M.glass, Bx(0.22, 0.55, 0.09), cx, 1.7, e * 0.002);
          part(pivot, M.metal, Bx(lw - 0.15, 0.3, 0.01), cx, 0.2, e * 0.042);
        }
      }
      for (const e of [-1, 1]) part(pivot, M.chrome, Rb(0.05, 0.4, 0.05), -side * (lw - 0.14), 1.1, e * 0.08);
      leaves.push({ pivot, side });
    }
    const hw = w / 2, box3 = new THREE.Box3(
      new THREE.Vector3(axis === 'x' ? c - hw : at - 0.1, y + SLAB, axis === 'x' ? at - 0.1 : c - hw),
      new THREE.Vector3(axis === 'x' ? c + hw : at + 0.1, y + SLAB + h, axis === 'x' ? at + 0.1 : c + hw));
    const d = { root, leaves, slide, lw, swing, t: 0, open: false, closedLocal: box3, collider: box3.clone() };
    d.toggle = () => { d.open = !d.open; };
    root.userData = { interactive: 'door', door: d, toggle: d.toggle };
    colliders.push(d.collider); doors.push(d); group.add(root);
  }

  /* ---------- walls with openings ---------- */
  function wall({ axis, at, from, to, y, h = H, t = 0.4, mat = M.stone, openings = [], out = 0, liner = true }) {
    const P = (m, u0, u1, v0, v1, d0, d1, col = false, bev = 0) => axis === 'x'
      ? box(m, u0, u1, v0, v1, at + d0, at + d1, col, bev)
      : box(m, at + d0, at + d1, v0, v1, u0, u1, col, bev);
    const piece = (u0, u1, v0, v1) => {
      if (u1 - u0 < 0.02 || v1 - v0 < 0.02) return;
      P(mat, u0, u1, v0, v1, -t / 2, t / 2, true);
      const sides = out ? (liner ? [-out] : []) : [-1, 1];
      for (const s of sides) {
        const a = s * t / 2, b = s * (t / 2 + 0.012), c = s * (t / 2 + 0.03);
        if (out) P(M.paint, u0, u1, v0, v1, Math.min(a, b), Math.max(a, b));
        if (v0 <= y + 0.01) {
          P(M.darkMetal, u0, u1, y + SLAB, y + SLAB + 0.12, Math.min(a, c), Math.max(a, c));   // baseboard
          if (!out) P(M.blue, u0, u1, y + 1.05, y + 1.15, Math.min(a, c), Math.max(a, c));      // wayfinding / crash rail
        }
      }
    };
    let cur = from;
    for (const o of [...openings].sort((p, q) => p.c - q.c)) {
      const a = o.c - o.w / 2, b = o.c + o.w / 2, v0 = y + o.sill, v1 = y + o.head;
      piece(cur, a, y, y + h);
      if (o.sill > 0.01) piece(a, b, y, v0);
      piece(a, b, v1, y + h);
      if (o.type === 'window') {
        const d = out * 0.06, f = 0.07;
        P(M.darkMetal, a, a + f, v0, v1, d - 0.07, d + 0.07);
        P(M.darkMetal, b - f, b, v0, v1, d - 0.07, d + 0.07);
        P(M.darkMetal, a + f, b - f, v0, v0 + f, d - 0.07, d + 0.07);
        P(M.darkMetal, a + f, b - f, v1 - f, v1, d - 0.07, d + 0.07);
        P(M.darkMetal, o.c - 0.025, o.c + 0.025, v0 + f, v1 - f, d - 0.04, d + 0.04);
        P(M.darkMetal, a + f, b - f, v1 - 0.55, v1 - 0.5, d - 0.04, d + 0.04);
        P(M.glass, a + f, b - f, v0 + f, v1 - f, d - 0.01, d + 0.01);
        if (out && o.sill > 0.3) {        // projecting sill + lintel
          const s0 = out * (t / 2), s1 = out * (t / 2 + 0.16);
          P(M.trim, a - 0.08, b + 0.08, v0 - 0.1, v0, Math.min(s0, s1), Math.max(s0, s1), false, 0.025);
          P(M.trim, a - 0.05, b + 0.05, v1, v1 + 0.08, Math.min(s0, s1), Math.max(s0, s1), false, 0.02);
        }
        if (axis === 'x') solid(a, b, v0, v1, at + d - 0.05, at + d + 0.05);
        else solid(at + d - 0.05, at + d + 0.05, v0, v1, a, b);
      }
      cur = b;
    }
    piece(cur, to, y, y + h);
  }
  const bays = (from, to, pitch, w, sill = 0.95, head = 3.15) => {
    const n = Math.max(1, Math.round((to - from) / pitch)), bw = (to - from) / n;
    return Array.from({ length: n }, (_, i) => ({ c: from + bw * (i + 0.5), w: Math.min(w, bw - 0.3), sill, head, type: 'window' }));
  };
  const gap = (c, w) => ({ c, w, sill: 0, head: SLAB + 2.62 });

  /* ---------- lighting fixtures ---------- */
  function ceilingLight(x, y, z) {
    const cy = y + H - SLAB - 0.05;
    box(M.metal, x - 0.66, x + 0.66, cy - 0.02, cy + 0.02, z - 0.36, z + 0.36);
    box(M.panel, x - 0.6, x + 0.6, cy - 0.035, cy - 0.02, z - 0.3, z + 0.3);
    inAnchors.push(new THREE.Vector3(x, cy - 0.4, z));
  }
  function wallLamp(x, y, z) {
    box(M.darkMetal, x - 0.2, x + 0.2, y, y + 0.3, z - 0.12, z + 0.12, false, 0.04);
    box(M.lamp, x - 0.14, x + 0.14, y - 0.04, y, z - 0.08, z + 0.08);
    outAnchors.push(new THREE.Vector3(x, y - 0.4, z + 0.3));
  }

  /* =================== SHELL: CENTRAL TOWER ========================= */
  const C = { x: 16, z: 10, floors: 7 };
  const hole = [8, 14, -9.8, -3.5];
  const L = { s: -1, x0: -40, x1: -16, z0: -9, z1: 8, floors: 6 };
  const R = { s: 1, x0: 16, x1: 38, z0: -9, z1: 9, floors: 5 };

  for (let l = 0; l <= C.floors; l++) {
    const y = l * H, roof = l === C.floors;
    floorSlab(roof ? M.roof : l === 0 ? M.terrazzo : M.vinyl, -16, 16, -10, 10, y, l ? hole : null, l > 0);
    if (roof) break;

    // Front facade
    if (l === 0) {
      wall({ axis: 'x', at: 10, from: -16.2, to: 16.2, y, out: 1, mat: M.stoneDark, openings: [
        gap(0, 4.4), ...[-8.4, -5, 5, 8.4].map(c => ({ c, w: 3, sill: 0.3, head: 3.5, type: 'window' })),
        ...[-13.4, 13.4].map(c => ({ c, w: 2.6, sill: 0.9, head: 3.2, type: 'window' }))] });
      door({ axis: 'x', at: 10, c: 0, y, w: 4.4, slide: true, glazed: true });
    } else {
      for (const s of [-1, 1]) wall({ axis: 'x', at: 10, from: s < 0 ? -16.2 : 11, to: s < 0 ? -11 : 16.2, y, out: 1,
        openings: bays(s < 0 ? -15.8 : 11.2, s < 0 ? -11.2 : 15.8, 2.3, 1.5) });
      wall({ axis: 'x', at: 10.25, from: -11, to: 11, y, t: 0.16, mat: M.metal, out: 1, liner: false,
        openings: bays(-10.9, 10.9, 2.2, 2.06, 0.45, 3.9) });
      for (let x = -11; x <= 11.01; x += 4.36) box(M.trim, x - 0.07, x + 0.07, y, y + H, 10.3, 10.6, false, 0.03);
      box(M.darkMetal, -11, 11, y - 0.12, y + 0.42, 10.33, 10.4);             // spandrel
    }
    // Rear facade
    const rear = bays(-15.6, 15.6, 3.1, 1.9);
    if (l === 0) {
      wall({ axis: 'x', at: -10, from: -16.2, to: 16.2, y, out: -1, openings: [...rear.filter(o => Math.abs(o.c + 4) > 2.5), gap(-4, 1.4)] });
      door({ axis: 'x', at: -10, c: -4, y, w: 1.4, swing: -1 });
      wallLamp(-4, 3.1, -10.35);
    } else wall({ axis: 'x', at: -10, from: -16.2, to: 16.2, y, out: -1, openings: rear });

    // Side walls: link to wings, open onto wing roofs, or exterior windows
    for (const W of [L, R]) {
      const x = W.s * 16, base = { axis: 'z', at: x, from: -9.8, to: 9.8, y };
      if (l < W.floors) {
        wall({ ...base, openings: [gap(1, 2.2)] });
        for (const s of [-1, 1]) box(M.paint, x + s * 0.2 - 0.006, x + s * 0.2 + 0.006, y + 2.9, y + H, -9, 8);
        door({ axis: 'z', at: x, c: 1, y, w: 2.2, glazed: l === 0 });
      } else {
        const win = bays(-9.4, 9.4, 3.1, 1.9);
        if (l === W.floors) {
          wall({ ...base, out: W.s, openings: [...win.filter(o => Math.abs(o.c - 1) > 2.4), gap(1, 1.5)] });
          door({ axis: 'z', at: x, c: 1, y, w: 1.5, glazed: true });
        } else wall({ ...base, out: W.s, openings: win });
      }
    }
    // Floor-line cornices
    if (l > 0) {
      box(M.trim, -16.5, -11, y - 0.14, y + 0.14, 10.15, 10.5, false, 0.05);
      box(M.trim, 11, 16.5, y - 0.14, y + 0.14, 10.15, 10.5, false, 0.05);
      box(M.trim, -16.4, 16.4, y - 0.12, y + 0.12, -10.45, -10.15, false, 0.05);
    }
    for (let x = -12; x <= 12; x += 6) for (const z of [-6.5, 0, 6]) if (!(x > 7 && z < -3)) ceilingLight(x, y, z);
    for (const x of [-10, 0, 6]) box(M.metal, x - 0.3, x + 0.3, y + 3.82, y + 3.84, 3, 3.6);  // HVAC diffusers
  }

  /* ========================= STAIRWELL ============================== */
  function ramp(x0, x1, zA, yA, zB, yB) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([x0, yA, zA, x1, yA, zA, x1, yB, zB, x0, yB, zB], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]); g.computeVertexNormals();
    const m = new THREE.Mesh(g, walkMat); m.visible = false; group.add(m); walkables.push(m);
  }
  function flight(x0, x1, zA, yA, zB, yB) {
    const n = 12, dz = (zB - zA) / n, dy = (yB - yA) / n;
    for (let i = 0; i < n; i++) {
      const z = zA + dz * i, top = yA + dy * (i + 1);
      box(M.stoneDark, x0 + 0.12, x1 - 0.12, top - 0.24, top, Math.min(z, z + dz), Math.max(z, z + dz));
      box(M.yellow, x0 + 0.12, x1 - 0.12, top, top + 0.008, z - 0.03, z + 0.03);
    }
    ramp(x0, x1, zA, yA, zB, yB);
    const len = Math.hypot(zB - zA, yB - yA), ang = -Math.atan2(yB - yA, zB - zA);
    for (const x of [x0 + 0.18, x1 - 0.18]) {
      add(M.chrome, Bx(0.06, 0.06, len), x, (yA + yB) / 2 + 1, (zA + zB) / 2, ang);
      for (let i = 0; i <= 4; i++) box(M.metal, x - 0.02, x + 0.02, yA + (yB - yA) * i / 4, yA + (yB - yA) * i / 4 + 1,
        zA + (zB - zA) * i / 4 - 0.02, zA + (zB - zA) * i / 4 + 0.02);
    }
  }
  for (let l = 0; l < C.floors; l++) {
    const y = l * H + SLAB;
    flight(8, 11, -3.5, y, -7.7, y + 2);
    flight(11, 14, -7.7, y + 2, -3.5, y + 4);
    box(M.concrete, 8, 14, y + 1.76, y + 2, -9.8, -7.7);
    walkBox(8, 14, y + 1.76, y + 2, -9.8, -7.7);
    ceilingLight(11, l * H, -2.6);
    add(M.exitSign, new THREE.PlaneGeometry(1.8, 0.45), 11, y + 2.9, -3.45);
    spawn('extinguisher', 7.6, y, -2.6);
  }
  for (const x of [8, 14]) wall({ axis: 'z', at: x, from: -9.8, to: -3.5, y: 0, h: C.floors * H, t: 0.16, mat: M.paint });
  solid(10.93, 11.07, 0, C.floors * H + 1.1, -7.7, -3.5);       // divider between flights
  solid(11, 14, 0, 1.9, -7.7, -5.6);                             // no walking into stair underside

  // Roof bulkhead
  const RY = C.floors * H;
  for (const x of [8, 14]) wall({ axis: 'z', at: x, from: -9.8, to: -1.8, y: RY, h: 3.3, t: 0.2, out: x === 8 ? -1 : 1, mat: M.trim });
  wall({ axis: 'x', at: -9.8, from: 7.9, to: 14.1, y: RY, h: 3.3, t: 0.2, out: -1, mat: M.trim });
  wall({ axis: 'x', at: -1.8, from: 7.9, to: 14.1, y: RY, h: 3.3, t: 0.2, out: 1, mat: M.trim, openings: [gap(12.5, 1.3)] });
  door({ axis: 'x', at: -1.8, c: 12.5, y: RY, w: 1.3 });
  box(M.roof, 7.7, 14.3, RY + 3.3, RY + 3.55, -10, -1.6, false, 0.06);
  box(M.chrome, 8, 11, RY + 1.1, RY + 1.18, -3.53, -3.47); solid(8, 11, RY, RY + 1.2, -3.55, -3.45);

  /* ============================ WINGS =============================== */
  function parapet(x0, x1, z0, z1, y, sides) {
    const run = (a, b, c, d) => {
      box(M.stone, a, b, y - 0.15, y + 1.1, c, d, true);
      box(M.trim, a - 0.08, b + 0.08, y + 1.1, y + 1.28, c - 0.08, d + 0.08, false, 0.05);
    };
    if (sides.includes('f')) run(x0, x1, z1 - 0.15, z1 + 0.2);
    if (sides.includes('b')) run(x0, x1, z0 - 0.2, z0 + 0.15);
    if (sides.includes('l')) run(x0 - 0.2, x0 + 0.15, z0, z1);
    if (sides.includes('r')) run(x1 - 0.15, x1 + 0.2, z0, z1);
  }

  for (const W of [L, R]) {
    const { s, x0, x1, z0, z1, floors } = W, outerX = s < 0 ? x0 : x1;
    const span = x1 - x0, nb = Math.round(span / 3), bw = span / nb;
    const cuts = [x0, x0 + bw * Math.round(nb / 3), x0 + bw * Math.round(nb * 2 / 3), x1];
    const inner0 = s < 0 ? x0 : x0 + 0.2, inner1 = s < 0 ? x1 - 0.2 : x1;

    for (let l = 0; l <= floors; l++) {
      const y = l * H, roof = l === floors;
      floorSlab(roof ? M.roof : l === 0 ? M.terrazzo : M.vinyl, inner0, inner1, z0, z1, y, null, l > 0);
      if (roof) break;

      const front = bays(x0 + 0.2, x1 - 0.2, 3, 2.35);
      const dc = l === 0 ? front[s < 0 ? 4 : 3].c : null, dw = s < 0 ? 2.6 : 1.8;
      const fo = l === 0 ? front.filter(o => Math.abs(o.c - dc) > 1).concat(gap(dc, dw)) : front;
      const fx0 = s < 0 ? x0 - 0.2 : x0 + 0.2, fx1 = s < 0 ? x1 - 0.2 : x1 + 0.2;
      wall({ axis: 'x', at: z1, from: fx0, to: fx1, y, out: 1, openings: fo, mat: l === 0 ? M.stoneDark : M.stone });
      wall({ axis: 'x', at: z0, from: fx0, to: fx1, y, out: -1, openings: bays(x0 + 0.2, x1 - 0.2, 3, 1.9) });
      wall({ axis: 'z', at: outerX, from: z0 + 0.2, to: z1 - 0.2, y, out: s, openings: bays(z0 + 0.5, z1 - 0.5, 3.2, 2) });
      if (l === 0) door({ axis: 'x', at: z1, c: dc, y, w: dw, slide: s < 0, glazed: true });

      if (l > 0) {      // ledges and continuous sun-shade fins
        box(M.trim, x0 - 0.4, x1 + 0.4, y - 0.16, y + 0.16, z1 + 0.15, z1 + 0.55, false, 0.06);
        box(M.trim, x0 - 0.3, x1 + 0.3, y - 0.1, y + 0.1, z0 - 0.45, z0 - 0.15, false, 0.04);
        box(M.trim, outerX - 0.45, outerX + 0.45, y - 0.12, y + 0.12, z0, z1, false, 0.04);
      }
      for (let i = 0; i <= nb; i += 2) box(M.stone, x0 + i * bw - 0.14, x0 + i * bw + 0.14, y, y + H, z1 + 0.2, z1 + 0.36, false, 0.04);

      // Interior layout: two corridor walls plus room dividers
      const open = l === 0 && s < 0;
      if (!open) for (const [zc, sw] of [[-1, -1], [3, 1]]) {
        const mids = [0, 1, 2].map(i => (cuts[i] + cuts[i + 1]) / 2);
        wall({ axis: 'x', at: zc, from: x0 + 0.2, to: x1 - 0.2, y, h: H - SLAB, t: 0.16, mat: M.paint, openings: mids.map(c => gap(c, 1.3)) });
        mids.forEach(c => door({ axis: 'x', at: zc, c, y, w: 1.3, swing: sw }));
        for (const x of [cuts[1], cuts[2]])
          wall({ axis: 'z', at: x, from: sw < 0 ? z0 + 0.2 : zc + 0.08, to: sw < 0 ? zc - 0.08 : z1 - 0.2, y, h: H - SLAB, t: 0.14, mat: M.paint });
      }
      for (let i = 0; i < 3; i++) {
        const cx = (cuts[i] + cuts[i + 1]) / 2;
        ceilingLight(cx, y, -5); ceilingLight(cx, y, 1); ceilingLight(cx, y, 5.4);
        if (open) continue;
        const back = s < 0 ? ['ward', 'ward', 'ward', 'ward', 'ward'] : ['pharmacy', 'lab', 'ward', 'ward', 'office'];
        const fr = s < 0 ? ['office', 'icu', 'surgery', 'ward', 'lockers', 'records'] : ['office', 'lab', 'lockers', 'ward', 'office'];
        const specialBack = s < 0 && l === 2 && i < 2 ? 'surgery' : s < 0 && l === 1 ? 'icu' : back[l];
        furnish(specialBack, cuts[i], cuts[i + 1], z0, -1, y, 1);
        furnish(fr[l], cuts[i], cuts[i + 1], 3, z1, y, -1);
      }
      if (open) traumaHall(x0, x1, z0, z1, y);
      spawn('bin', s * 18, y + SLAB, 2.6); spawn('cart', s * 30, y + SLAB, -0.3);
    }
    const ry = floors * H;
    parapet(x0, x1, z0, z1, ry, s < 0 ? 'fbl' : 'fbr');
    box(M.trim, x0 - 0.45, x1 + 0.45, ry - 0.3, ry, z1 + 0.15, z1 + 0.6, false, 0.08);
  }
  parapet(-16, 16, -10, 10, RY, 'fblr');

  /* ========================== FURNISHING ============================ */
  // d = +1: room's outer wall is at z0. d = -1: outer wall is at z1.
  function furnish(type, x0, x1, z0, z1, y, d) {
    const f = y + SLAB, cx = (x0 + x1) / 2, wz = d > 0 ? z0 : z1, at = k => wz + d * k;
    const face = d > 0 ? 0 : Math.PI;
    if (type === 'ward' || type === 'icu') {
      for (const x of [x0 + 1.5, x1 - 1.5]) {
        stamp('bed', x, f, at(1.5), face);
        box(M.wood, x + 0.68, x + 1.1, f, f + 0.65, at(0.6) - 0.22, at(0.6) + 0.22, true, 0.03);
        spawn('iv', x - 0.82, f, at(0.7));
        box(M.darkMetal, x - 0.35, x + 0.35, f + 1.6, f + 2.05, at(0.24) - 0.04, at(0.24) + 0.04, false, 0.03);
        box(M.screen, x - 0.3, x + 0.3, f + 1.65, f + 2, at(0.29) - 0.005, at(0.29) + 0.005);
        if (type === 'icu') { spawn('cart', x + 0.95, f, at(2)); spawn('oxygen', x - 0.9, f, at(1.8)); }
      }
      box(M.metal, cx - 0.03, cx + 0.03, f + 2.85, f + 2.9, at(0.3) - 0.03, at(0.3) + 0.03);
      for (let k = 0.5; k < 2.6; k += 0.16) box(M.curtain, cx - 0.04, cx + 0.04 * ((k * 6) % 2), f + 0.35, f + 2.85, at(k) - 0.08, at(k) + 0.08);
      spawn('chair', x0 + 0.7, f, at(3.4), Math.PI / 2);
    } else if (type === 'surgery') {
      box(M.chrome, cx - 0.25, cx + 0.25, f, f + 0.8, at(2.4) - 0.3, at(2.4) + 0.3, true, 0.05);
      box(M.green, cx - 0.4, cx + 0.4, f + 0.8, f + 0.96, at(2.4) - 1, at(2.4) + 1, true, 0.06);
      add(M.metal, Cy(0.06, 0.06, 0.9), cx, f + 3.25, at(2.4));
      add(M.white, Cy(0.35, 0.65, 0.25, 24), cx, f + 2.7, at(2.4));
      add(M.panel, Cy(0.55, 0.55, 0.03, 24), cx, f + 2.56, at(2.4));
      inAnchors.push(new THREE.Vector3(cx, f + 2.3, at(2.4)));
      spawn('cart', cx - 1.5, f, at(1.6)); spawn('cart', cx + 1.5, f, at(3)); spawn('oxygen', cx + 1.2, f, at(1));
      spawn('stool', cx - 1, f, at(3)); spawn('iv', cx - 0.9, f, at(1.4));
    } else if (type === 'lab') {
      for (const x of [x0 + 0.65, x1 - 0.65]) {
        box(M.white, x - 0.45, x + 0.45, f, f + 0.88, at(2.3) - 1.6, at(2.3) + 1.6, true, 0.03);
        box(M.stoneDark, x - 0.5, x + 0.5, f + 0.88, f + 0.95, at(2.3) - 1.65, at(2.3) + 1.65, false, 0.02);
        for (const k of [1.2, 2.3, 3.4]) {
          add(M.black, Cy(0.05, 0.08, 0.35), x, f + 1.14, at(k), 0.3);
          add(k === 2.3 ? M.white : M.chrome, Cy(0.16, 0.16, 0.22), x, f + 1.06, at(k + 0.4));
        }
        spawn('stool', x + (x < cx ? 0.85 : -0.85), f, at(2));
      }
    } else if (type === 'office') {
      for (const x of [x0 + 1.4, x1 - 1.4]) {
        stamp('desk', x, f, at(1.8), face + Math.PI);
        spawn('chair', x, f, at(1), face);
        box(M.metal, x - 0.3, x + 0.3, f, f + 1.35, at(0.55) - 0.25, at(0.55) + 0.25, true, 0.02);
      }
      spawn('crate', x0 + 0.6, f, at(3.6));
    } else if (type === 'pharmacy' || type === 'records') {
      for (const x of [x0 + 1.25, x1 - 1.25]) for (const k of [0.65, 2.4]) stamp('shelf', x, f, at(k), face);
      spawn('crate', x0 + 0.8, f, at(3.8)); spawn('crate', x1 - 0.8, f, at(3.8), 0.4);
    } else if (type === 'lockers') {
      stamp('lockers', x0 + 1.55, f, at(0.55), face); stamp('lockers', x1 - 1.55, f, at(0.55), face);
      stamp('bench', cx, f, at(2), face, true);
      spawn('crate', x1 - 0.6, f, at(3.4));
    }
  }

  function traumaHall(x0, x1, z0, z1, y) {
    const f = y + SLAB;
    for (let x = x0 + 2.8; x < x1 - 3; x += 4.6) {
      stamp('bed', x, f, z0 + 1.7);
      spawn('iv', x - 0.9, f, z0 + 0.9); spawn('cart', x + 1.2, f, z0 + 1.2); spawn('oxygen', x - 1, f, z0 + 2.2);
      box(M.metal, x + 2.27, x + 2.33, f + 2.6, f + 2.66, z0 + 0.2, z0 + 3.6);
      for (let z = z0 + 0.5; z < z0 + 3.4; z += 0.18) box(M.curtain, x + 2.25, x + 2.32 + ((z * 9) % 1) * 0.04, f + 0.35, f + 2.6, z, z + 0.17);
      box(M.screen, x - 0.35, x + 0.35, f + 1.6, f + 2.05, z0 + 0.22, z0 + 0.25);
    }
    box(M.blue, -31, -25, f, f + 1.1, -0.5, 0.5, true, 0.08);           // ER triage station
    box(M.white, -31.2, -24.8, f + 1.1, f + 1.18, -0.65, 0.65, false, 0.03);
    stamp('desk', -29, f, -1.2, 0); spawn('chair', -29, f, -1.9);
    for (let x = x0 + 2; x < x0 + 12; x += 0.8) spawn('chair', x, f, z1 - 0.8, Math.PI);
    spawn('wheelchair', -20, f, 5, -1); spawn('wheelchair', -36, f, 3, 1.2);
  }

  /* --------- central tower interiors --------- */
  for (let l = 0; l < C.floors; l++) {
    const f = l * H + SLAB;
    for (const x of [-12, -8.6, -5.2]) {                      // lift lobby
      box(M.darkMetal, x - 1.15, x + 1.15, f, f + 2.75, -9.8, -9.68);
      for (const s of [-0.5, 0.5]) box(M.chrome, x + s - 0.47, x + s + 0.47, f, f + 2.55, -9.68, -9.64);
      box(M.screen, x - 0.3, x + 0.3, f + 2.85, f + 3.1, -9.8, -9.74);
    }
    if (l === 0) continue;
    box(M.wood, -7, -2, f, f + 1.05, 0.5, 1.3, true, 0.08);    // nurse station
    box(M.white, -7.2, -1.8, f + 1.05, f + 1.12, 0.4, 1.45, false, 0.03);
    stamp('desk', -4.5, f, -0.3, 0); spawn('chair', -4.5, f, -1.1);
    if (l < 6) {
      for (let x = -9; x <= 9; x += 0.75) if (Math.abs(x) > 1.2) spawn('chair', x, f, 8.3, Math.PI);
    } else {                                                   // hospital command centre
      for (let x = -9; x <= 9; x += 3) { stamp('desk', x, f, 7.3); spawn('chair', x, f, 6.4); }
      box(M.black, -15.8, -15.7, f + 0.9, f + 3, -7.5, -2.5); box(M.screen, -15.7, -15.69, f + 1, f + 2.9, -7.4, -2.6);
    }
    stamp('plant', -14.5, f, 8.5); stamp('plant', 14.5, f, 8.5);
    spawn('wheelchair', -12, f, 3, 0.7); spawn('bin', 5, f, 1);
  }
  { // Ground floor lobby
    const f = SLAB;
    for (let i = -6; i <= 6; i++) {                            // curved reception desk
      const a = i * 0.12, x = Math.sin(a) * 6, z = 2.5 - Math.cos(a) * 6;
      add(M.wood, Rb(0.76, 1.05, 0.5, 0.04), x, f + 0.52, z, 0, -a);
      add(M.white, Rb(0.78, 0.07, 0.72, 0.025), x, f + 1.09, z, 0, -a);
      solid(x - 0.4, x + 0.4, f, f + 1.1, z - 0.35, z + 0.35);
    }
    for (const x of [-2, 2]) { stamp('desk', x, f, -4.6, 0); spawn('chair', x, f, -5.4); }
    add(M.mainSign, new THREE.PlaneGeometry(8, 1), 0, 3.1, -9.7);
    for (const s of [-1, 1]) {
      for (let r = 0; r < 3; r++) for (let i = 0; i < 6; i++) spawn('chair', s * (6 + i * 0.75), f, 2 + r * 1.8);
      stamp('plant', s * 3.3, f, 8.8); stamp('plant', s * 14.8, f, 8.8);
      for (const z of [-2, 6]) box(M.stone, s * 10 - 0.3, s * 10 + 0.3, f, 3.85, z - 4.3, z - 3.7, true, 0.08);
    }
    stamp('vending', -15.2, f, -3, Math.PI / 2); stamp('vending', -15.2, f, -4.3, Math.PI / 2);
    spawn('wheelchair', 4, f, 8); spawn('wheelchair', 5.2, f, 8);
    spawn('extinguisher', -15.4, f, 5);
  }

  /* ======================= ENTRANCE CANOPY ========================== */
  box(M.trim, -11.5, 11.5, 4.1, 4.55, 10.4, 18, false, 0.18);
  box(M.metal, -11.2, 11.2, 4.55, 4.7, 10.5, 17.7, false, 0.05);
  box(M.darkMetal, -11.55, 11.55, 3.95, 4.1, 17.7, 18.05, false, 0.04);
  add(M.erSign, new THREE.PlaneGeometry(14, 1.1), 0, 5.2, 18.02);
  box(M.trim, -7.15, 7.15, 4.6, 5.8, 17.8, 18, false, 0.04);
  for (const x of [-10, -4, 4, 10]) {
    add(M.chrome, Cy(0.22, 0.22, 4, 24), x, 2.05, 17);
    add(M.stoneDark, Cy(0.36, 0.4, 0.45, 24), x, 0.22, 17);
    solid(x - 0.35, x + 0.35, 0, 4.1, 16.65, 17.35);
  }
  for (const x of [-8, -3, 3, 8]) for (const z of [12.5, 15.5]) {
    box(M.lamp, x - 0.3, x + 0.3, 4.07, 4.1, z - 0.3, z + 0.3);
    outAnchors.push(new THREE.Vector3(x, 3.6, z));
  }

  /* ======================= SIGNAGE & ROOFTOPS ======================= */
  box(M.trim, -11.8, 11.8, RY - 0.5, RY + 2, 10.2, 10.7, false, 0.1);
  add(M.mainSign, new THREE.PlaneGeometry(17, 1.8), 0, RY + 0.75, 10.72);
  add(M.crossSign, new THREE.CircleGeometry(1.25, 48), 13.7, RY - 1.9, 10.55);
  add(M.crossSign, new THREE.CircleGeometry(1.7, 48), -36.8, 22, 8.62);
  add(M.metal, Tor(1.75, 0.09), -36.8, 22, 8.62);

  function hvac(x, y, z, w = 3, d = 2) {
    box(M.metal, x - w / 2, x + w / 2, y + 0.4, y + 1.7, z - d / 2, z + d / 2, true, 0.1);
    for (const s of [-1, 1]) box(M.darkMetal, x + s * w * 0.35 - 0.12, x + s * w * 0.35 + 0.12, y + 0.15, y + 0.4, z - d / 2, z + d / 2);
    for (let i = 0; i < 6; i++) box(M.darkMetal, x - w * 0.4, x + w * 0.4, y + 0.6 + i * 0.16, y + 0.66 + i * 0.16, z + d / 2, z + d / 2 + 0.03);
    for (const s of [-0.22, 0.22]) {
      add(M.darkMetal, Cy(0.55, 0.55, 0.18, 24), x + s * w, y + 1.79, z);
      add(M.black, Cy(0.45, 0.45, 0.02, 24), x + s * w, y + 1.89, z);
    }
  }
  hvac(-9, RY, -5); hvac(-3, RY, -5); hvac(3, RY, -5); hvac(-9, RY, 2, 4, 3);
  hvac(-34, 24, -4); hvac(-28, 24, -4); hvac(-22, 24, -4, 4, 3);
  box(M.trim, -36, -22, 24, 26.4, 0, 5, true, 0.15);                                  // plant room
  for (let x = -35; x < -23; x += 1) box(M.darkMetal, x, x + 0.6, 24.5, 26, 5, 5.06);
  for (const [x, z, h] of [[-13, -7, 6], [-11, 6, 3.5], [5, 5, 4.5]]) {
    add(M.metal, Cy(0.05, 0.1, h), x, RY + h / 2, z);
    for (let i = 1; i < 4; i++) box(M.metal, x - 0.5, x + 0.5, RY + h * i / 4, RY + h * i / 4 + 0.04, z - 0.02, z + 0.02);
    add(M.beacon, Ico(0.14), x, RY + h + 0.1, z);
  }
  add(M.white, new THREE.SphereGeometry(1, 24, 10, 0, Math.PI * 2, 0, 1), 2, RY + 1.9, 2, Math.PI * 0.75);
  add(M.darkMetal, Cy(0.08, 0.08, 1.6), 2, RY + 0.8, 2);
  for (let x = -38; x <= -20; x += 3) add(M.metal, Cy(0.18, 0.18, 0.9), x, 24.45, -7.5);

  /* --------- helipad on right wing roof --------- */
  const PY = 20 + SLAB;
  add(M.darkMetal, Cy(7.9, 7.9, 0.2, 64), 28.5, PY + 0.1, 0);
  add(M.pad, new THREE.CircleGeometry(7.8, 64), 28.5, PY + 0.21, 0, -Math.PI / 2);
  add(M.yellow, Tor(7.95, 0.08), 28.5, PY + 0.2, 0, Math.PI / 2);
  const padWalk = new THREE.Mesh(Cy(8, 8, 0.2, 32), walkMat);
  padWalk.position.set(28.5, PY + 0.1, 0); padWalk.visible = false; group.add(padWalk); walkables.push(padWalk);
  for (let i = 0; i < 16; i++) {
    const a = i / 16 * Math.PI * 2, x = 28.5 + Math.cos(a) * 7.75, z = Math.sin(a) * 7.75;
    add(i % 2 ? M.lamp : M.blueBeacon, Cy(0.09, 0.12, 0.14), x, PY + 0.28, z);
  }
  stamp('helicopter', 29, PY + 0.2, 0, 0.35, false);
  solid(25.5, 31.5, PY, PY + 3.2, -1.8, 1.8);
  for (const [px, py, pz, len, vertical] of [[29, PY + 3.85, 0, 11, false], [23.25, PY + 3, 2.35, 1.8, true]]) {
    const rotor = new THREE.Group(); rotor.position.set(px, py, pz);
    for (let i = 0; i < 2; i++) {
      const blade = new THREE.Mesh(Rb(len, 0.05, vertical ? 0.14 : 0.32), M.black);
      blade.rotation.y = i * Math.PI / 2; blade.castShadow = true; rotor.add(blade);
    }
    if (vertical) { rotor.rotation.x = Math.PI / 2; rotor.rotation.order = 'XYZ'; }
    group.add(rotor); rotors.push(rotor);
  }
  add(M.darkMetal, Cy(0.05, 0.05, 4), 37, 22, 8); add(M.orange, Cy(0.12, 0.35, 1.5), 36.2, 23.8, 8, 0, 0, Math.PI / 2);

  /* ====================== PIPES & SERVICE YARD ====================== */
  for (const [x, z, h] of [[-39.4, -9.4, 24], [-17, -9.4, 24], [17, -9.4, 20], [37.4, -9.4, 20], [-15.2, -10.4, 28], [15.2, -10.4, 28]]) {
    add(M.darkMetal, Cy(0.11, 0.11, h), x, h / 2, z);
    for (let y = 1; y < h; y += 3) box(M.metal, x - 0.18, x + 0.18, y, y + 0.08, z - 0.05, z + 0.2);
  }
  for (const x of [-37, -28, -19, 20, 28, 35]) wallLamp(x, 3.3, x < 0 ? 8.35 : 9.35);

  if (options.site !== false) buildSite();

  function buildSite() {
    box(M.paving, -55, 55, -0.25, 0.01, -26, 24); walkBox(-55, 55, -0.25, 0.01, -26, 24);
    box(M.asphalt, -55, 55, -0.25, 0.015, 24, 48); walkBox(-55, 55, -0.25, 0.015, 24, 48);
    for (const z of [23.8, 32.6]) for (const [a, b] of [[-55, -4], [4, 55]]) box(M.trim, a, b, 0, 0.14, z, z + 0.3, false, 0.04);
    for (let x = -54; x < 54; x += 5) if (Math.abs(x) > 6) box(M.yellow, x, x + 2.6, 0.016, 0.02, 28.3, 28.5);
    for (let z = 24.6; z < 32.4; z += 1.1) box(M.white, -3.5, 3.5, 0.016, 0.022, z, z + 0.6);
    for (let x = -48; x <= 48; x += 3.2) box(M.white, x, x + 0.1, 0.016, 0.02, 37, 45);
    ['ambulance:-22:20:0', 'ambulance:17:21:3.14', 'ambulance:30:28:3.14'].forEach(s => {
      const [n, x, z, r] = s.split(':'); stamp(n, +x, 0.02, +z, +r);
    });
    for (let i = 0; i < 16; i++) if (i % 5 !== 2) stamp('car', -44.8 + i * 6.4 - (i % 2) * 0.0, 0.02, 41, Math.PI / 2);
    for (const x of [-42, -28, -14, 14, 28, 42]) {
      stamp('streetLamp', x, 0, 34.5, Math.PI / 2 * (1), false); solid(x - 0.15, x + 0.15, 0, 5.5, 34.35, 34.65);
      outAnchors.push(new THREE.Vector3(x, 4.9, 33.4));
    }
    for (const [x, z] of [[-48, 20], [-42, 20], [-36, 20], [36, 20], [42, 20], [48, 20], [-48, 8], [-48, -6], [47, 8], [47, -6], [-18, 46], [0, 46], [18, 46]]) {
      stamp('tree', x, 0, z, rnd() * 6, false); solid(x - 0.25, x + 0.25, 0, 3, z - 0.25, z + 0.25);
    }
    for (const [a, b, z] of [[-40, -33, 11], [-24, -13, 11], [13, 24, 12], [28, 37, 12]]) {
      box(M.concrete, a, b, 0, 0.35, z - 0.7, z + 0.7, true, 0.08);
      box(M.grass, a + 0.15, b - 0.15, 0.35, 0.4, z - 0.55, z + 0.55);
      for (let x = a + 0.5; x < b - 0.3; x += 0.55) add(M.leaf, Ico(0.42 + rnd() * 0.1), x, 0.62, z);
    }
    for (let x = -12; x <= 12; x += 2) if (Math.abs(x) > 3) {
      add(M.chrome, Cy(0.11, 0.11, 0.9), x, 0.45, 22.5); solid(x - 0.12, x + 0.12, 0, 0.9, 22.38, 22.62);
    }
    for (const x of [-14.5, 14.5]) { stamp('bench', x, 0.01, 15, x < 0 ? Math.PI / 2 : -Math.PI / 2); spawn('bin', x, 0.01, 17); }
    for (let i = 0; i < 6; i++) spawn('cone', -18 + i * 1.3, 0.01, 23);
    for (let i = 0; i < 3; i++) spawn('cone', 22 + i * 1.3, 0.01, 17);
    for (const [x, m] of [[-44, M.blue], [-46, M.red], [-48, M.white]]) {          // flags
      add(M.chrome, Cy(0.05, 0.08, 9), x, 4.5, 14); box(m, x + 0.05, x + 1.7, 7.8, 8.9, 13.98, 14.02);
    }
    // Service yard: dumpsters, liquid oxygen tank, generator, chain-link fence
    for (const x of [-33, -29.5]) {
      box(M.green, x, x + 2.6, 0.25, 1.6, -15, -13.4, true, 0.12);
      box(M.black, x - 0.05, x + 2.65, 1.6, 1.72, -15.05, -13.35, false, 0.04);
      for (const s of [0.3, 2.3]) add(M.black, Cy(0.15, 0.15, 1.7), x + s, 0.16, -14.2, Math.PI / 2);
    }
    add(M.white, Cy(1.3, 1.3, 5, 32), 25, 3.2, -18); add(M.white, new THREE.SphereGeometry(1.3, 32, 12, 0, 7, 0, Math.PI / 2), 25, 5.7, -18);
    for (const s of [-0.8, 0.8]) for (const t of [-0.8, 0.8]) add(M.darkMetal, Cy(0.1, 0.1, 0.8), 25 + s, 0.4, -18 + t);
    solid(23.7, 26.3, 0, 6.5, -19.3, -16.7);
    add(M.metal, Cy(0.09, 0.09, 6), 25, 1.2, -13.5, Math.PI / 2);
    box(M.yellow, 29, 33.5, 0.2, 2.2, -19, -16.5, true, 0.15);
    for (let i = 0; i < 10; i++) box(M.black, 29.3 + i * 0.4, 29.55 + i * 0.4, 0.6, 1.8, -16.5, -16.46);
    for (const [a, b, c, d] of [[21, 36, -22, -22], [21, 21, -22, -12], [36, 36, -22, -12], [21, 27, -12, -12], [30, 36, -12, -12]]) {
      const w = Math.max(b - a, 0.04), dp = Math.max(d - c, 0.04);
      box(M.fence, a, a + w, 0.1, 2.3, c, c + dp, true);
      box(M.metal, a, a + w + 0.04, 2.3, 2.36, c, c + dp + 0.04);
      const n = Math.ceil(Math.max(w, dp) / 2.5);
      for (let i = 0; i <= n; i++) add(M.metal, Cy(0.05, 0.05, 2.4), a + (b - a) * i / n, 1.2, c + (d - c) * i / n);
    }
    spawn('oxygen', 22, 0.01, -14); spawn('oxygen', 22.4, 0.01, -14); spawn('crate', -25, 0.01, -13); spawn('crate', -24.2, 0.01, -13.2, 0.5);
  }

  /* ============================ FINALIZE ============================ */
  const staticMeshes = mergeBuckets(statics).map(({ mat, geo }) => {
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = mat !== M.glass && mat !== M.panel && mat !== M.fence;
    m.receiveShadow = true;
    group.add(m);
    return m;
  });

  // Placement. Collision boxes are AABBs, so rotation snaps to 90 degrees.
  group.position.copy(options.position ?? new THREE.Vector3());
  group.rotation.y = Math.round((options.rotationY ?? 0) / (Math.PI / 2)) * Math.PI / 2;
  group.updateMatrixWorld(true);
  const doorColliders = new Set(doors.map(d => d.collider));
  colliders.forEach(b => { if (!doorColliders.has(b)) b.applyMatrix4(group.matrixWorld); });
  doors.forEach(d => { d.closedWorld = d.closedLocal.clone().applyMatrix4(group.matrixWorld); d.collider.copy(d.closedWorld); });
  scene.add(group);

  /* ---------- pooled lights: constant count, follows the player ------- */
  const pool = (n, color, dist, parent) => Array.from({ length: n }, () => {
    const l = new THREE.PointLight(color, 0, dist, 1.6); parent.add(l); return l;
  });
  const inPool = pool(10, 0xfff1dc, 13, interiorLights), outPool = pool(8, 0xffc47a, 18, exteriorLights);
  let inPower = 8, outPower = 0, timer = 1, clock = 0;
  const local = new THREE.Vector3();
  function assign(lights, anchors, p) {
    const score = a => (a.x - p.x) ** 2 + (a.z - p.z) ** 2 + ((a.y - p.y - 1) * 3) ** 2;
    const near = [...anchors].sort((a, b) => score(a) - score(b));
    lights.forEach((l, i) => near[i] && l.position.copy(near[i]));
  }

  function setTimeOfDay(hour) {
    const day = THREE.MathUtils.smoothstep(hour, 5.5, 8) * (1 - THREE.MathUtils.smoothstep(hour, 17, 19.5));
    const night = 1 - day;
    inPower = 7 + night * 7; outPower = night * 28;
    M.panel.emissiveIntensity = 0.7 + night * 0.9;
    M.lamp.emissiveIntensity = night * 2.5;
    M.screen.emissiveIntensity = 0.5 + night * 0.6;
    for (const m of [M.crossSign, M.mainSign, M.erSign]) m.emissiveIntensity = 0.05 + night * 0.9;
  }
  setTimeOfDay(12);

  function update(dt, playerWorldPos) {
    clock += dt; timer += dt;
    local.copy(playerWorldPos); group.worldToLocal(local);
    if (timer > 0.25) { timer = 0; assign(inPool, inAnchors, local); assign(outPool, outAnchors, local); }
    inPool.forEach(l => (l.intensity = inPower));
    outPool.forEach(l => (l.intensity = outPower));
    props.visible = local.length() < 180;

    for (const d of doors) {
      d.t = THREE.MathUtils.clamp(d.t + (d.open ? dt : -dt) * 1.6, 0, 1);
      const e = d.t * d.t * (3 - 2 * d.t);
      for (const { pivot, side } of d.leaves) {
        if (d.slide) pivot.position.x = side * (d.lw + e * (d.lw - 0.08));
        else pivot.rotation.y = side * d.swing * e * 1.6;
      }
      if (d.t > 0.7) d.collider.makeEmpty(); else d.collider.copy(d.closedWorld);
    }
    rotors[0].rotation.y += dt * 1.2;
    rotors[1].rotateY(dt * 4);
    const blink = Math.sin(clock * 6) > 0;
    M.beacon.emissiveIntensity = blink ? 2.5 : 0.15;
    M.blueBeacon.emissiveIntensity = blink ? 0.15 : 2.5;
  }

  /** Call on 'E'. Walls block the ray, so doors cannot be opened through them. */
  function interact(raycaster) {
    const far = raycaster.far; raycaster.far = 3.5;
    const hit = raycaster.intersectObjects([...staticMeshes.filter(m => m.material !== M.glass), ...doors.map(d => d.root)], true)[0];
    raycaster.far = far;
    let o = hit?.object;
    while (o && !o.userData.door) o = o.parent;
    if (o) o.userData.door.toggle();
    return !!o;
  }

  const world = (x, y, z) => group.localToWorld(new THREE.Vector3(x, y, z));
  return {
    group, colliders, walkables, doors, pickables, interact, update, setTimeOfDay,
    lights: { interior: interiorLights, exterior: exteriorLights },
    spawnPoints: { front: world(0, 0, 30), lobby: world(0, SLAB, 6), stairs: world(9.5, SLAB, -2.3), helipad: world(20, PY, 5), roof: world(0, RY + SLAB, 5) }
  };
}