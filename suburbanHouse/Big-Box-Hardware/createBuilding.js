import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/* =====================================================================
   HARDWARE & HOME IMPROVEMENT STORE
   Units: metres. Origin: centre of the main footprint, on the ground.
   Front (entrance) faces +Z. Garden centre is on -X.
   ===================================================================== */

// ---------------------------------------------------------------- utilities
let seed = 1337;
const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
const rr = (a, b) => a + rnd() * (b - a);
const pick = (arr) => arr[Math.floor(rnd() * arr.length)];

// ---------------------------------------------------------------- textures
function canvas(size) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  return [c, c.getContext('2d', { willReadFrequently: true })];
}
function speckle(ctx, s, n, alpha, rmax = 2) {
  for (let i = 0; i < n; i++) {
    const v = rnd() > 0.5 ? 255 : 0;
    ctx.fillStyle = `rgba(${v},${v},${v},${rnd() * alpha})`;
    ctx.fillRect(rnd() * s, rnd() * s, rr(1, rmax), rr(1, rmax));
  }
}
function normalFromHeight(hctx, s, strength) {
  const h = hctx.getImageData(0, 0, s, s).data;
  const [c, ctx] = canvas(s);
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
function toTex(c, srgb) {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
/** painter(color, height, rough, metal, size) draws the four channels. */
function pbr(size, painter, { strength = 2, metal = false, ...extra } = {}) {
  const [cc, c] = canvas(size), [hc, h] = canvas(size), [rc, r] = canvas(size), [mc, m] = canvas(size);
  h.fillStyle = '#808080'; h.fillRect(0, 0, size, size);
  r.fillStyle = '#d0d0d0'; r.fillRect(0, 0, size, size);
  m.fillStyle = '#000'; m.fillRect(0, 0, size, size);
  painter(c, h, r, m, size);
  const mat = new THREE.MeshStandardMaterial({
    map: toTex(cc, true), normalMap: toTex(normalFromHeight(h, size, strength)),
    roughnessMap: toTex(rc), roughness: 1, metalness: 0, ...extra
  });
  if (metal) { mat.metalnessMap = toTex(mc); mat.metalness = 1; }
  return mat;
}
const fill = (ctx, color, x, y, w, h) => { ctx.fillStyle = color; ctx.fillRect(x, y, w, h); };

function makeMaterials() {
  const wallPanel = (base) => pbr(1024, (c, h, r, m, s) => {
    fill(c, base, 0, 0, s, s);
    speckle(c, s, 24000, 0.07, 3); speckle(h, s, 30000, 0.12, 3);
    for (let i = 0; i < 70; i++) {                       // rain streaks
      const x = rnd() * s, g = c.createLinearGradient(0, 0, 0, s);
      g.addColorStop(0, 'rgba(90,75,55,0.09)'); g.addColorStop(rr(0.2, 0.8), 'rgba(90,75,55,0)');
      c.fillStyle = g; c.fillRect(x, 0, rr(2, 9), s);
    }
    for (const x of [0, s / 2]) {                        // tilt-up panel joints
      fill(c, 'rgba(60,50,40,0.35)', x, 0, 5, s); fill(h, '#303030', x, 0, 6, s);
    }
    fill(c, 'rgba(60,50,40,0.18)', 0, s / 2, s, 3); fill(h, '#505050', 0, s / 2, s, 4);
  }, { strength: 2.5 });

  const corrugated = (base, metalness) => pbr(512, (c, h, r, m, s) => {
    fill(c, base, 0, 0, s, s);
    for (let x = 0; x < s; x++) {
      const v = Math.round(128 + 110 * Math.sin((x / s) * Math.PI * 32));
      fill(h, `rgb(${v},${v},${v})`, x, 0, 1, s);
    }
    speckle(c, s, 5000, 0.08); fill(r, '#777', 0, 0, s, s);
    fill(m, `rgb(${metalness},${metalness},${metalness})`, 0, 0, s, s);
  }, { strength: 4, metal: true });

  const stone = pbr(512, (c, h, r, m, s) => {
    fill(c, '#77685a', 0, 0, s, s); fill(h, '#202020', 0, 0, s, s);
    const rows = 8, rh = s / rows;
    for (let y = 0; y < rows; y++) for (let x = -(y % 2) * 50; x < s;) {
      const w = rr(70, 150), t = rr(105, 165);
      fill(c, `rgb(${t},${t * 0.87},${t * 0.72})`, x + 3, y * rh + 3, w - 6, rh - 6);
      const v = rr(140, 210);
      fill(h, `rgb(${v},${v},${v})`, x + 4, y * rh + 4, w - 8, rh - 8);
      x += w;
    }
    speckle(c, s, 9000, 0.2, 4); speckle(h, s, 9000, 0.3, 5);
  }, { strength: 4 });

  const concrete = (base, joints, rough) => pbr(1024, (c, h, r, m, s) => {
    fill(c, base, 0, 0, s, s); fill(r, rough, 0, 0, s, s);
    for (let i = 0; i < 90; i++) {
      const x = rnd() * s, y = rnd() * s, R = rr(30, 160), g = c.createRadialGradient(x, y, 0, x, y, R);
      g.addColorStop(0, `rgba(40,35,30,${rr(0.03, 0.12)})`); g.addColorStop(1, 'rgba(40,35,30,0)');
      c.fillStyle = g; c.fillRect(x - R, y - R, R * 2, R * 2);
    }
    speckle(c, s, 30000, 0.1); speckle(h, s, 20000, 0.1);
    if (joints) for (const p of [0, s / 2]) {
      fill(c, '#55514c', p, 0, 3, s); fill(c, '#55514c', 0, p, s, 3);
      fill(h, '#222', p, 0, 4, s); fill(h, '#222', 0, p, s, 4);
    }
  }, { strength: 1.5 });

  const asphalt = pbr(1024, (c, h, r, m, s) => {
    fill(c, '#55575a', 0, 0, s, s); speckle(c, s, 90000, 0.3, 3); speckle(h, s, 60000, 0.5, 3);
    c.strokeStyle = 'rgba(20,20,20,0.5)'; c.lineWidth = 2;
    for (let i = 0; i < 9; i++) {
      let x = rnd() * s, y = rnd() * s; c.beginPath(); c.moveTo(x, y);
      for (let j = 0; j < 12; j++) { x += rr(-30, 30); y += rr(-5, 35); c.lineTo(x, y); }
      c.stroke();
    }
  }, { strength: 2 });

  const wood = pbr(512, (c, h, r, m, s) => {
    fill(c, '#c79a5f', 0, 0, s, s);
    for (let i = 0; i < 350; i++) {
      const y = rnd() * s;
      fill(c, `rgba(110,70,30,${rr(0.05, 0.3)})`, 0, y, s, rr(1, 3));
      fill(h, `rgba(0,0,0,${rr(0.05, 0.25)})`, 0, y, s, 2);
    }
    for (let y = 0; y < s; y += 64) { fill(c, '#6d4a28', 0, y, s, 3); fill(h, '#111', 0, y, s, 4); }
  });

  const cardboard = pbr(256, (c, h, r, m, s) => {
    fill(c, '#b48b5c', 0, 0, s, s); speckle(c, s, 3000, 0.12);
    fill(c, '#d5bd8e', s * 0.42, 0, s * 0.16, s);
    fill(c, '#eee7da', 20, 150, 90, 60); fill(c, '#222', 28, 160, 70, 6); fill(c, '#222', 28, 176, 50, 18);
    c.strokeStyle = '#72532f'; c.lineWidth = 6; c.strokeRect(2, 2, s - 4, s - 4);
    h.strokeStyle = '#222'; h.lineWidth = 6; h.strokeRect(2, 2, s - 4, s - 4);
  });

  const membrane = pbr(1024, (c, h, r, m, s) => {
    fill(c, '#b9b9b3', 0, 0, s, s); speckle(c, s, 40000, 0.1, 3); speckle(h, s, 15000, 0.2);
    for (let x = 0; x < s; x += 256) { fill(c, '#a2a29c', x, 0, 6, s); fill(h, '#c0c0c0', x, 0, 8, s); }
  });

  const std = (color, roughness = 0.6, metalness = 0, extra = {}) =>
    new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });

  return {
    wall: wallPanel('#d9d0bd'), wallLight: wallPanel('#e8e3d6'),
    interior: wallPanel('#e4e1d8'), stone, wood, cardboard, membrane, asphalt,
    floor: concrete('#aaa59c', true, '#6a6a6a'), sidewalk: concrete('#bdb8ae', true, '#e0e0e0'),
    deck: corrugated('#c9ccc9', 90), siding: corrugated('#a8adb0', 200), rollup: corrugated('#b9bec2', 180),
    orange: std('#e8641b', 0.45, 0.15), orangeDark: std('#b94a0e', 0.55, 0.2),
    steel: std('#8d9398', 0.38, 0.85), darkMetal: std('#2b2e31', 0.45, 0.75),
    black: std('#141516', 0.8), white: std('#eeeeea', 0.45), coping: std('#8f908c', 0.4, 0.6),
    red: std('#b9251d', 0.4, 0.2), blue: std('#1f4f8c', 0.4, 0.3), yellow: std('#e7b416', 0.5),
    green: std('#3f7a34', 0.85), leaf: std('#4d7f2e', 0.9, 0, { flatShading: true }),
    leaf2: std('#6f9a37', 0.9, 0, { flatShading: true }), flower: std('#c93f74', 0.8),
    bark: std('#5c4532', 1), soil: std('#3d2b1e', 1), terra: std('#b0613c', 0.85),
    rubber: std('#17181a', 0.95), porcelain: std('#f4f6f5', 0.15),
    carSilver: std('#b9bfc4', 0.25, 0.8), carWhite: std('#e9ebec', 0.25, 0.4),
    carBlue: std('#294c78', 0.25, 0.7), carRed: std('#8f1f22', 0.25, 0.6), carBlack: std('#1c1e22', 0.2, 0.7),
    carGlass: std('#1a2733', 0.05, 0.9), paintLine: std('#e8e8e0', 0.8),
    glass: new THREE.MeshPhysicalMaterial({ color: '#a9cddd', roughness: 0.05, metalness: 0.1,
      transparent: true, opacity: 0.26, depthWrite: false, side: THREE.DoubleSide }),
    skylight: std('#cfe4ee', 0.15, 0.2, { emissive: '#bcd8ea', emissiveIntensity: 0.15 }),
    lampIn: std('#ffffff', 0.4, 0, { emissive: '#f3f7ff', emissiveIntensity: 1.4 }),
    lampOut: std('#fff2d8', 0.4, 0, { emissive: '#ffd59a', emissiveIntensity: 0.1 }),
    screen: std('#08131c', 0.2, 0, { emissive: '#3fa9e0', emissiveIntensity: 0.9 }),
    beacon: std('#ff3b20', 0.4, 0, { emissive: '#ff2a10', emissiveIntensity: 0.3 })
  };
}

function signMaterial(lines, { w = 1024, h = 256, bg = '#f2eee4', fg = '#e0560f', border = true } = {}) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const x = c.getContext('2d');
  fill(x, bg, 0, 0, w, h);
  if (border) { x.strokeStyle = fg; x.lineWidth = h * 0.04; x.strokeRect(h * 0.05, h * 0.05, w - h * 0.1, h * 0.9); }
  x.fillStyle = fg; x.textAlign = 'center'; x.textBaseline = 'middle';
  const lh = (h * 0.84) / lines.length;
  x.font = `900 ${lh * 0.86}px "Arial Black", Impact, sans-serif`;
  lines.forEach((t, i) => x.fillText(t, w / 2, h * 0.09 + lh * (i + 0.5), w * 0.9));
  const map = toTex(c, true);
  return new THREE.MeshStandardMaterial({ map, roughness: 0.5, emissive: '#ffffff', emissiveMap: map, emissiveIntensity: 0.05 });
}

// ================================================================ BUILDING
export function createBuilding(scene, materials = {}, options = {}) {
  seed = 1337;
  const { position = new THREE.Vector3(), rotationY = 0, siteProps = true } = options;
  const M = { ...makeMaterials(), ...materials };

  const root = new THREE.Group(); root.name = 'HardwareStore';
  const statics = new THREE.Group(); root.add(statics);
  const colliders = [], walkables = [], doors = [], pickables = [];
  const interiorLights = new THREE.Group(), exteriorLights = new THREE.Group();
  interiorLights.name = 'interiorLights'; exteriorLights.name = 'exteriorLights';
  root.add(interiorLights, exteriorLights);
  const signs = [];

  // ------------------------------------------------------------ primitives
  const UV_TILE = 4; // metres per texture repeat
  function boxGeo(w, h, d, tile = UV_TILE) {
    const g = new THREE.BoxGeometry(w, h, d), uv = g.attributes.uv;
    const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
    for (let f = 0; f < 6; f++) for (let v = 0; v < 4; v++) {
      const i = f * 4 + v;
      uv.setXY(i, uv.getX(i) * dims[f][0] / tile, uv.getY(i) * dims[f][1] / tile);
    }
    return g;
  }
  function mesh(geo, mat, x, y, z, parent = statics, ry = 0) {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z); m.rotation.y = ry;
    m.castShadow = !mat.transparent; m.receiveShadow = true;
    parent.add(m); return m;
  }
  const box = (w, h, d, mat, x, y, z, parent, ry, tile) => mesh(boxGeo(w, h, d, tile), mat, x, y, z, parent, ry);
  const rbox = (w, h, d, mat, x, y, z, parent, ry, r = 0.04) =>
    mesh(new RoundedBoxGeometry(w, h, d, 2, Math.min(r, Math.min(w, h, d) * 0.45)), mat, x, y, z, parent, ry);
  const cyl = (rt, rb, h, mat, x, y, z, parent, seg = 14) =>
    mesh(new THREE.CylinderGeometry(rt, rb, h, seg), mat, x, y, z, parent);
  function beam(a, b, r, mat, parent) {            // tube between two points
    const va = new THREE.Vector3(...a), d = new THREE.Vector3(...b).sub(va);
    const m = cyl(r, r, d.length(), mat, 0, 0, 0, parent, 6);
    m.position.copy(va).addScaledVector(d, 0.5);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
    return m;
  }
  function collide(x0, x1, y0, y1, z0, z1) {
    const b = new THREE.Box3(new THREE.Vector3(x0, y0, z0), new THREE.Vector3(x1, y1, z1));
    colliders.push(b); return b;
  }
  const collideAt = (x, z, w, d, h, y = 0) => collide(x - w / 2, x + w / 2, y, y + h, z - d / 2, z + d / 2);

  // Invisible walk surfaces for downward raycasting (flat or sloped).
  const walkMat = new THREE.MeshBasicMaterial({ visible: false, side: THREE.DoubleSide });
  function ramp(x0, x1, zS, yS, zE, yE) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([x0, yS, zS, x1, yS, zS, x1, yE, zE, x0, yE, zE], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]); g.computeVertexNormals();
    const m = new THREE.Mesh(g, walkMat); m.userData.walkable = true;
    root.add(m); walkables.push(m); return m;
  }
  const floorArea = (x0, x1, z0, z1, y) => ramp(x0, x1, z0, y, z1, y);

  // Merge all meshes of a group by material (huge draw-call saving).
  function mergeGroup(g) {
    g.updateMatrixWorld(true);
    const inv = g.matrixWorld.clone().invert(), buckets = new Map();
    g.traverse((o) => {
      if (!o.isMesh) return;
      let geo = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
      geo.applyMatrix4(inv.clone().multiply(o.matrixWorld));
      if (!buckets.has(o.material)) buckets.set(o.material, []);
      buckets.get(o.material).push(geo);
    });
    g.clear();
    for (const [mat, list] of buckets) {
      const m = new THREE.Mesh(mergeGeometries(list, false), mat);
      m.castShadow = !mat.transparent; m.receiveShadow = true;
      g.add(m); list.forEach((x) => x.dispose());
    }
  }

  // ------------------------------------------------------------ wall system
  function windowUnit(axis, at, a, b, y0, y1) {
    const along = (u, y, len, h, th, mat) => axis === 'x'
      ? box(len, h, th, mat, u, y, at) : box(th, h, len, mat, at, y, u);
    const mid = (a + b) / 2, w = b - a, h = y1 - y0;
    along(mid, y0 + 0.05, w, 0.1, 0.46, M.darkMetal);
    along(mid, y1 - 0.05, w, 0.1, 0.46, M.darkMetal);
    along(mid, y0 - 0.06, w + 0.2, 0.1, 0.62, M.coping);   // sill
    along(mid, y1 + 0.1, w + 0.2, 0.16, 0.56, M.coping);   // lintel
    const n = Math.max(1, Math.round(w / 1.4));
    for (let i = 0; i <= n; i++) along(a + 0.035 + (i * (w - 0.07)) / n, (y0 + y1) / 2, 0.07, h, 0.2, M.darkMetal);
    along(mid, y0 + h * 0.72, w, 0.06, 0.18, M.darkMetal);
    along(mid, (y0 + y1) / 2, w, h, 0.03, M.glass);
    axis === 'x' ? collide(a, b, y0, y1, at - 0.1, at + 0.1) : collide(at - 0.1, at + 0.1, y0, y1, a, b);
  }
  function wall({ axis, at, from, to, y0 = 0, y1, t = 0.4, out = 1, mo, mi, openings = [] }) {
    const seg = (a, b, ya, yb) => {
      if (b - a < 0.01 || yb - ya < 0.01) return;
      const layers = mi ? [[out * t / 4, t / 2, mo], [-out * t / 4, t / 2, mi]] : [[0, t, mo]];
      for (const [off, th, mat] of layers) {
        if (axis === 'x') box(b - a, yb - ya, th, mat, (a + b) / 2, (ya + yb) / 2, at + off);
        else box(th, yb - ya, b - a, mat, at + off, (ya + yb) / 2, (a + b) / 2);
      }
      axis === 'x' ? collide(a, b, ya, yb, at - t / 2, at + t / 2) : collide(at - t / 2, at + t / 2, ya, yb, a, b);
    };
    let cur = from;
    for (const o of [...openings].sort((p, q) => p.a - q.a)) {
      seg(cur, o.a, y0, y1); seg(o.a, o.b, y0, o.y0); seg(o.a, o.b, o.y1, y1);
      if (o.window) windowUnit(axis, at, o.a, o.b, o.y0, o.y1);
      cur = o.b;
    }
    seg(cur, to, y0, y1);
  }

  // ------------------------------------------------------------ doors
  function registerDoor(group, collider, animate, label) {
    const d = { group, collider, closed: null, t: 0, target: 0, animate, label };
    group.userData.interactive = 'door';
    group.userData.toggle = () => { d.target = d.target ? 0 : 1; };
    group.userData.collider = collider;
    doors.push(d);
  }
  function swingDoor({ axis, at, a, b, h = 2.4, y = 0, dir = 1, mat = M.blue, label = 'door' }) {
    const w = b - a, g = new THREE.Group(), pivot = new THREE.Group();
    g.position.set(axis === 'x' ? a : at, y, axis === 'x' ? at : a);
    g.rotation.y = axis === 'x' ? 0 : -Math.PI / 2;
    g.add(pivot); root.add(g);
    rbox(w - 0.04, h - 0.04, 0.08, mat, w / 2, h / 2, 0, pivot);
    for (const s of [-1, 1]) {
      box(w * 0.5, 0.55, 0.02, M.glass, w / 2, h * 0.7, s * 0.045, pivot);
      box(w * 0.56, 0.04, 0.02, M.steel, w / 2, h * 0.7 + 0.3, s * 0.047, pivot);
      box(w * 0.56, 0.04, 0.02, M.steel, w / 2, h * 0.7 - 0.3, s * 0.047, pivot);
      box(w - 0.12, 0.25, 0.01, M.steel, w / 2, 0.18, s * 0.046, pivot);
      rbox(0.18, 0.04, 0.05, M.steel, w - 0.18, 1.05, s * 0.09, pivot);
    }
    const col = axis === 'x' ? collide(a, b, y, y + h, at - 0.08, at + 0.08) : collide(at - 0.08, at + 0.08, y, y + h, a, b);
    registerDoor(g, col, (e) => { pivot.rotation.y = dir * e * Math.PI * 0.55; }, label);
  }
  function slidingDoor(a, b, at, h) {
    const g = new THREE.Group(), w = (b - a) / 2; g.position.set((a + b) / 2, 0, at); root.add(g);
    const leaves = [-1, 1].map((s) => {
      const leaf = new THREE.Group(); leaf.position.x = s * w / 2; g.add(leaf);
      for (const x of [-w / 2 + 0.04, w / 2 - 0.04]) box(0.08, h, 0.1, M.darkMetal, x, h / 2, 0, leaf);
      for (const y of [0.1, h - 0.05]) box(w, y < 1 ? 0.2 : 0.1, 0.1, M.darkMetal, 0, y, 0, leaf);
      box(w - 0.1, h - 0.2, 0.03, M.glass, 0, h / 2, 0, leaf);
      box(w - 0.2, 0.08, 0.04, M.orange, 0, 1.15, 0, leaf);
      return { leaf, s };
    });
    box(b - a + 0.4, 0.3, 0.5, M.darkMetal, (a + b) / 2, h + 0.15, at);
    registerDoor(g, collide(a, b, 0, h, at - 0.1, at + 0.1),
      (e) => leaves.forEach(({ leaf, s }) => { leaf.position.x = s * (w / 2 + e * w * 0.94); }), 'sliding door');
  }
  function rollDoor(a, b, at, h) {
    const g = new THREE.Group(); g.position.set((a + b) / 2, h, at); root.add(g);
    const curtain = new THREE.Group(); g.add(curtain);
    box(b - a, h, 0.1, M.rollup, 0, -h / 2, 0, curtain, 0, 2);
    for (let y = -h + 0.12; y < 0; y += 0.35) box(b - a, 0.03, 0.14, M.steel, 0, y, 0, curtain);
    box(b - a + 0.3, 0.5, 0.6, M.darkMetal, (a + b) / 2, h + 0.25, at + 0.2);
    registerDoor(g, collide(a, b, 0, h, at - 0.1, at + 0.1),
      (e) => { curtain.scale.y = 1 - e * 0.93; }, 'roll-up door');
  }

  // ============================================================ SHELL
  const H = 9, PARAPET = 10.2;

  // Ground-floor slab
  box(72, 0.2, 48, M.floor, 0, -0.06, 0, statics, 0, 6);
  floorArea(-36, 36, -24, 24, 0.04);

  // Front wall (+Z)
  wall({ axis: 'x', at: 23.8, from: -36, to: 36, y1: PARAPET, out: 1, mo: M.wall, mi: M.interior, openings: [
    { a: 1, b: 4.4, y0: 0.6, y1: 3.4, window: true }, { a: 5, b: 10, y0: 0, y1: 3.4 },
    { a: 10.6, b: 14.4, y0: 0.6, y1: 3.4, window: true }, { a: 15, b: 20, y0: 0, y1: 3.4 },
    { a: 20.6, b: 25, y0: 0.6, y1: 3.4, window: true }
  ] });
  slidingDoor(5, 10, 23.8, 3.4); slidingDoor(15, 20, 23.8, 3.4);

  // Rear wall (-Z): staff door, loading dock, office windows
  wall({ axis: 'x', at: -23.8, from: -36, to: 36, y1: PARAPET, out: -1, mo: M.wall, mi: M.interior, openings: [
    { a: -34, b: -31.5, y0: 1.1, y1: 2.6, window: true }, { a: -28.5, b: -26, y0: 1.1, y1: 2.6, window: true },
    { a: -14, b: -9, y0: 0, y1: 4 }, { a: -5, b: -3.4, y0: 0, y1: 2.4 }
  ] });
  rollDoor(-14, -9, -23.8, 4); swingDoor({ axis: 'x', at: -23.8, a: -5, b: -3.4, dir: 1 });

  // Side walls
  wall({ axis: 'z', at: -35.8, from: -23.6, to: 23.6, y1: PARAPET, out: -1, mo: M.wall, mi: M.interior, openings: [
    { a: -21, b: -17, y0: 1.1, y1: 2.6, window: true }, { a: 8, b: 11, y0: 0, y1: 3 },
    { a: 13, b: 21, y0: 0.9, y1: 3.2, window: true }
  ] });
  swingDoor({ axis: 'z', at: -35.8, a: 8, b: 9.5, h: 3, dir: 1, mat: M.orangeDark, label: 'garden door' });
  swingDoor({ axis: 'z', at: -35.8, a: 9.5, b: 11, h: 3, dir: 1, mat: M.orangeDark, label: 'garden door' });
  wall({ axis: 'z', at: 35.8, from: -23.6, to: 23.6, y1: PARAPET, out: 1, mo: M.wall, mi: M.interior, openings: [
    { a: 14, b: 18, y0: 1, y1: 3, window: true }, { a: 2, b: 3.6, y0: 0, y1: 2.4 }
  ] });
  swingDoor({ axis: 'z', at: 35.8, a: 2, b: 3.6, dir: -1, mat: M.red, label: 'fire exit' });

  // Baseboards, plinth, coping, pilasters
  for (const [w, d, x, z] of [[72.3, 0.12, 0, -24.04], [0.12, 48.3, -36.04, 0], [0.12, 48.3, 36.04, 0]]) {
    if (w > d) { box(21.9, 0.7, d, M.stone, -25.05, 0.35, z); box(39.2, 0.7, d, M.stone, 16.4, 0.35, z); box(4, 0.7, d, M.stone, -7, 0.35, z); }
    else if (x < 0) { box(w, 0.7, 32, M.stone, x, 0.35, -8); box(w, 0.7, 13, M.stone, x, 0.35, 17.5); }
    else { box(w, 0.7, 26, M.stone, x, 0.35, -11); box(w, 0.7, 20.4, M.stone, x, 0.35, 13.8); }
  }
  box(37, 0.7, 0.14, M.stone, -17.5, 0.35, 24.04); box(11, 0.7, 0.14, M.stone, 30.5, 0.35, 24.04);
  for (const z of [-23.8, 23.8]) box(72.5, 0.18, 0.62, M.coping, 0, PARAPET + 0.09, z);
  for (const x of [-35.8, 35.8]) box(0.62, 0.18, 47.1, M.coping, x, PARAPET + 0.09, 0);
  for (let x = -36; x <= 0; x += 9) box(0.5, PARAPET, 0.18, M.wallLight, x, PARAPET / 2, 24.08);
  for (let z = -24; z <= 24; z += 12) for (const x of [-36.08, 36.08]) {
    if (x < 0 && z === 12) continue;
    box(0.18, PARAPET, 0.5, M.wallLight, x, PARAPET / 2, z);
  }
  // Orange accent band
  box(36, 0.55, 0.1, M.orange, -18, 6.2, 24.2); box(10, 0.55, 0.1, M.orange, 31, 6.2, 24.2);
  box(0.1, 0.55, 48, M.orange, 36.2, 6.2, 0);

  // ------------------------------------------------------------ entry bay + sign
  box(26.4, 6.4, 0.7, M.wallLight, 13, 8.4, 24.35);
  box(26.9, 0.25, 0.95, M.coping, 13, 11.7, 24.35);
  box(26.7, 0.45, 0.85, M.orange, 13, 11.3, 24.38);
  for (const x of [-0.5, 26.5]) { box(1, 11.6, 0.9, M.wall, x, 5.8, 24.45); box(1.25, 0.25, 1.1, M.coping, x, 11.72, 24.45); }
  const mainSign = signMaterial(['HARDWARE &', 'HOME IMPROVEMENT'], { w: 2048, h: 612 });
  signs.push(mainSign);
  box(17.4, 4.8, 0.15, M.darkMetal, 13, 8.35, 24.74);
  mesh(new THREE.PlaneGeometry(17, 4.5), mainSign, 13, 8.35, 24.83);
  for (let x = 6; x <= 20; x += 3.5) {             // goose-neck sign lamps
    beam([x, 10.9, 24.7], [x, 11.1, 25.6], 0.035, M.darkMetal);
    cyl(0.1, 0.22, 0.25, M.darkMetal, x, 11.02, 25.6);
    cyl(0.17, 0.17, 0.04, M.lampOut, x, 10.88, 25.6);
  }

  // ------------------------------------------------------------ canopy
  box(32, 0.3, 5.2, M.orange, 13, 4.55, 26.6);
  box(32.3, 0.55, 0.2, M.orangeDark, 13, 4.62, 29.25);
  box(32.3, 0.1, 0.3, M.coping, 13, 4.94, 29.28);
  box(31.6, 0.06, 4.9, M.deck, 13, 4.37, 26.55);
  for (let x = -2; x <= 28; x += 2.5) box(0.08, 0.1, 5.2, M.orangeDark, x, 4.76, 26.6);
  for (const x of [-2.5, 3.2, 12.5, 22.8, 28.5]) {
    box(0.85, 1.25, 0.85, M.stone, x, 0.62, 28.6);
    box(1, 0.14, 1, M.coping, x, 1.31, 28.6);
    rbox(0.42, 3, 0.42, M.wallLight, x, 2.85, 28.6);
    beam([x, 3.4, 28.5], [x, 4.35, 27.3], 0.07, M.darkMetal);
    collideAt(x, 28.6, 0.9, 0.9, 4.4);
  }
  for (let x = 0; x <= 26; x += 5.2) box(0.7, 0.07, 0.7, M.lampOut, x, 4.31, 26.6);

  // ------------------------------------------------------------ roof
  for (const [x0, x1, z0, z1] of [[-35.6, 31, -23.6, 23.6], [31, 35.6, -12.8, 23.6]]) {
    const w = x1 - x0, d = z1 - z0, x = (x0 + x1) / 2, z = (z0 + z1) / 2;
    box(w, 0.08, d, M.membrane, x, 8.96, z, statics, 0, 8);
    box(w, 0.14, d, M.deck, x, 8.85, z, statics, 0, 2);
    floorArea(x0, x1, z0, z1, 9);
  }
  // Exposed steel joists, girders and columns
  for (let z = -21; z <= 21; z += 6) {
    const x1 = z < -12.8 ? 31 : 35.6, len = x1 + 35.6, cx = (x1 - 35.6) / 2;
    box(len, 0.08, 0.1, M.white, cx, 8.74, z); box(len, 0.08, 0.1, M.white, cx, 8.15, z);
    for (let x = -35.5; x < x1 - 1; x += 1.2) {
      beam([x, 8.15, z], [x + 0.6, 8.74, z], 0.025, M.white);
      beam([x + 0.6, 8.74, z], [x + 1.2, 8.15, z], 0.025, M.white);
    }
  }
  for (const x of [-21, -9, 3, 15, 27]) {
    box(0.18, 0.4, 47, M.white, x, 7.95, 0);
    for (const z of [-12, 0, 12]) {
      box(0.26, 7.8, 0.26, M.white, x, 3.9, z);
      box(0.34, 1.1, 0.34, M.yellow, x, 0.55, z); collideAt(x, z, 0.34, 0.34, 8);
    }
  }
  // HVAC units (in rows, as photographed)
  function hvac(x, z, s = 1) {
    box(3.3 * s, 0.25, 2.3 * s, M.darkMetal, x, 9.12, z);
    rbox(3 * s, 1.25 * s, 2 * s, M.siding, x, 9.25 + 0.625 * s, z);
    const top = 9.25 + 1.25 * s;
    for (const dx of [-0.7, 0.7]) {
      cyl(0.55 * s, 0.55 * s, 0.16, M.darkMetal, x + dx * s, top + 0.08, z, statics, 20);
      for (let i = 0; i < 4; i++) box(1.0 * s, 0.02, 0.05, M.steel, x + dx * s, top + 0.18, z, statics, i * Math.PI / 4);
    }
    for (let i = 0; i < 6; i++) box(1.2 * s, 0.05, 0.04, M.darkMetal, x - 0.6 * s, 9.45 + i * 0.13 * s, z + 1.02 * s);
    beam([x + 1.5 * s, 9.5, z - 0.5], [x + 2.6 * s, 9.1, z - 0.5], 0.08, M.steel);
    collideAt(x, z, 3.2 * s, 2.2 * s, 1.6 * s, 9);
  }
  for (const x of [-26, -15, -4, 7, 18]) { hvac(x, -12); hvac(x + 3, 4, 0.85); }
  hvac(28, 14, 1.15);
  for (let x = -30; x <= 24; x += 9) for (const z of [-4, 13]) {
    box(2.2, 0.3, 1.6, M.coping, x, 9.15, z);
    rbox(1.9, 0.18, 1.3, M.skylight, x, 9.37, z, statics, 0, 0.09);
    collideAt(x, z, 2.2, 1.6, 0.5, 9);
  }
  for (let i = 0; i < 14; i++) {
    const x = rr(-32, 26), z = rr(16, 21);
    cyl(0.18, 0.18, 0.6, M.steel, x, 9.3, z); cyl(0.34, 0.28, 0.2, M.coping, x, 9.68, z);
  }
  box(46, 0.45, 0.7, M.siding, -6, 9.35, -17.5);
  for (let x = -28; x <= 16; x += 4) box(0.15, 0.15, 0.9, M.darkMetal, x, 9.08, -17.5);
  collide(-29, 17, 9, 9.6, -17.9, -17.1);
  // Downpipes and service gear
  for (const x of [-30, -18, 4, 16, 28]) {
    box(0.45, 0.5, 0.3, M.coping, x, 9.1, -24.2);
    cyl(0.09, 0.09, 8.8, M.coping, x, 4.4, -24.18);
    beam([x, 0.25, -24.18], [x, 0.08, -24.6], 0.09, M.coping);
  }
  for (let i = 0; i < 5; i++) {
    box(0.45, 0.65, 0.2, M.siding, 8 + i * 0.7, 1.5, -24.15);
    cyl(0.14, 0.14, 0.06, M.glass, 8 + i * 0.7, 1.6, -24.27).rotation.x = Math.PI / 2;
    cyl(0.03, 0.03, 7, M.darkMetal, 8 + i * 0.7, 5.3, -24.12);
  }

  // ============================================================ STAIRS TO ROOF
  wall({ axis: 'z', at: 31, from: -23.6, to: -12.8, y1: 8.8, t: 0.2, out: -1, mo: M.interior });
  wall({ axis: 'x', at: -12.8, from: 30.9, to: 35.6, y1: 8.8, t: 0.2, mo: M.interior,
    openings: [{ a: 33.5, b: 35.3, y0: 0, y1: 2.5 }] });
  swingDoor({ axis: 'x', at: -12.8, a: 33.5, b: 35.3, h: 2.5, dir: -1, mat: M.steel, label: 'stairwell' });
  const RISE = 4.5 / 24, RUN = 0.3;
  function flight(x, zStart, yStart, dir) {
    for (let i = 0; i < 24; i++) {
      const z = zStart + dir * (i + 0.5) * RUN, y = yStart + (i + 1) * RISE;
      box(2, 0.06, RUN + 0.03, M.steel, x, y - 0.03, z);
      box(2, RISE, 0.03, M.darkMetal, x, y - RISE / 2, z - dir * RUN / 2);
      box(1.9, 0.012, 0.05, M.yellow, x, y + 0.006, z - dir * 0.11);
    }
    const zEnd = zStart + dir * 7.2;
    for (const s of [-1.02, 1.02]) {
      beam([x + s, yStart, zStart], [x + s, yStart + 4.5, zEnd], 0.09, M.darkMetal);
      beam([x + s, yStart + 1.05, zStart], [x + s, yStart + 5.55, zEnd], 0.04, M.yellow);
      for (let k = 0; k <= 6; k++) {
        const z = zStart + dir * k * 1.2, y = yStart + k * 0.75;
        beam([x + s, y, z], [x + s, y + 1.05, z], 0.025, M.darkMetal);
      }
    }
    ramp(x - 1.05, x + 1.05, zStart, yStart + 0.04 * (yStart === 0), zEnd, yStart + 4.5);
  }
  flight(34.45, -14.6, 0, -1); flight(32.15, -21.8, 4.5, 1);
  box(4.5, 0.12, 1.8, M.steel, 33.35, 4.44, -22.7); floorArea(31.1, 35.6, -23.6, -21.8, 4.5);
  box(2.2, 0.12, 1.8, M.steel, 32.1, 8.94, -13.7); floorArea(30.9, 33.2, -14.6, -12.8, 9);
  collide(33.25, 33.35, 0, 10.1, -21.8, -14.6);     // centre divider
  collide(33.25, 33.35, 9, 10.1, -14.6, -12.8);     // top guard rail
  collide(33.4, 35.5, 0, 2, -19.6, -19.4);          // under-stair stop
  for (const y of [9.55, 10.05]) beam([33.3, y, -14.6], [33.3, y, -12.9], 0.04, M.yellow);
  for (const z of [-14.55, -13.7, -12.95]) beam([33.3, 9, z], [33.3, 10.05, z], 0.03, M.darkMetal);
  // Roof bulkhead
  wall({ axis: 'z', at: 30.9, from: -23.6, to: -12.7, y0: 9, y1: 12, t: 0.2, out: -1, mo: M.wall, mi: M.interior,
    openings: [{ a: -14.5, b: -12.9, y0: 9, y1: 11.3 }] });
  swingDoor({ axis: 'z', at: 30.9, a: -14.5, b: -12.9, h: 2.3, y: 9, dir: 1, mat: M.steel, label: 'roof door' });
  wall({ axis: 'x', at: -12.8, from: 30.9, to: 35.6, y0: 9, y1: 12, t: 0.2, mo: M.wall, mi: M.interior });
  box(5.3, 0.2, 11.4, M.membrane, 33.4, 12.1, -18.2);
  cyl(0.15, 0.2, 0.3, M.beacon, 33.4, 12.35, -18);

  // ============================================================ INTERIOR
  // Back-of-house: office, break room, restroom
  wall({ axis: 'x', at: -14, from: -35.6, to: -23.9, y1: 3.4, t: 0.2, mo: M.interior, openings: [
    { a: -34.6, b: -32, y0: 1.1, y1: 2.4, window: true }, { a: -31.6, b: -30.2, y0: 0, y1: 2.4 },
    { a: -28, b: -26.6, y0: 0, y1: 2.4 } ] });
  swingDoor({ axis: 'x', at: -14, a: -31.6, b: -30.2, dir: 1, mat: M.wood });
  swingDoor({ axis: 'x', at: -14, a: -28, b: -26.6, dir: 1, mat: M.wood });
  wall({ axis: 'z', at: -29.5, from: -23.6, to: -14, y1: 3.4, t: 0.2, mo: M.interior });
  wall({ axis: 'z', at: -23.9, from: -23.6, to: -14, y1: 3.4, t: 0.2, mo: M.interior });
  box(11.8, 0.12, 9.8, M.interior, -29.75, 3.46, -18.8);
  wall({ axis: 'z', at: -18, from: -23.6, to: -18, y1: 3.4, t: 0.2, mo: M.interior,
    openings: [{ a: -20, b: -18.6, y0: 0, y1: 2.4 }] });
  wall({ axis: 'x', at: -18, from: -23.8, to: -17.9, y1: 3.4, t: 0.2, mo: M.interior });
  swingDoor({ axis: 'z', at: -18, a: -20, b: -18.6, dir: 1, label: 'restroom' });
  box(5.9, 0.12, 5.7, M.interior, -20.95, 3.46, -20.8);
  // Toilet, sink, mirror
  rbox(0.5, 0.45, 0.65, M.porcelain, -22.6, 0.27, -22.9, statics, 0, 0.15);
  rbox(0.6, 0.55, 0.22, M.porcelain, -22.6, 0.75, -23.4);
  rbox(0.7, 0.16, 0.5, M.porcelain, -20.3, 0.9, -23.3, statics, 0, 0.07);
  box(0.8, 1, 0.04, M.carSilver, -20.3, 1.75, -23.55);
  collideAt(-22.6, -23.1, 0.7, 0.9, 1); collideAt(-20.3, -23.3, 0.7, 0.5, 1);

  function desk(x, z) {
    rbox(2, 0.07, 0.9, M.wood, x, 0.8, z);
    for (const dx of [-0.9, 0.9]) box(0.08, 0.76, 0.8, M.darkMetal, x + dx, 0.4, z);
    rbox(0.75, 0.45, 0.05, M.black, x, 1.2, z - 0.2); box(0.68, 0.38, 0.01, M.screen, x, 1.2, z - 0.17);
    box(0.08, 0.2, 0.08, M.black, x, 0.92, z - 0.2); box(0.5, 0.03, 0.18, M.black, x, 0.85, z + 0.15);
    collideAt(x, z, 2, 0.9, 0.9);
  }
  desk(-33, -22.5); desk(-33, -18);
  for (let i = 0; i < 4; i++) {                         // filing cabinets
    rbox(0.6, 1.35, 0.7, M.siding, -35.2, 0.7, -16.8 + i * 0.65);
    for (let j = 0; j < 3; j++) box(0.02, 0.03, 0.25, M.black, -34.89, 0.35 + j * 0.42, -16.8 + i * 0.65);
  }
  collide(-35.6, -34.9, 0, 1.4, -17.2, -14.4);
  for (let i = 0; i < 7; i++) {                         // staff lockers
    const z = -22.8 + i * 0.62;
    rbox(0.55, 2.1, 0.58, M.blue, -24.35, 1.07, z);
    for (let j = 0; j < 4; j++) box(0.02, 0.025, 0.3, M.black, -24.64, 1.75 + j * 0.07, z);
    box(0.03, 0.15, 0.04, M.steel, -24.65, 1.1, z + 0.18);
  }
  collide(-24.7, -24, 0, 2.2, -23.2, -18.7);
  cyl(0.7, 0.7, 0.06, M.white, -27.2, 0.78, -19, statics, 24); cyl(0.07, 0.25, 0.75, M.darkMetal, -27.2, 0.39, -19);
  collideAt(-27.2, -19, 1.2, 1.2, 0.8);
  rbox(0.8, 1.9, 0.7, M.white, -28.9, 0.97, -23.1); collideAt(-28.9, -23.1, 0.8, 0.7, 2);

  // Pallet racking aisles with stock
  const boxMats = [M.cardboard, M.cardboard, M.cardboard, M.white, M.blue, M.yellow, M.red, M.green];
  function rack(x, z0, z1, kind) {
    const D = 1.3, L = z1 - z0, zc = (z0 + z1) / 2, bays = Math.round(L / 2.8), bw = L / bays;
    for (let i = 0; i <= bays; i++) {
      const z = z0 + i * bw;
      for (const dx of [-D / 2, D / 2]) box(0.09, 5.4, 0.09, M.blue, x + dx, 2.7, z);
      for (let y = 0.5; y < 5; y += 1.1) beam([x - D / 2, y, z], [x + D / 2, y + 0.8, z], 0.022, M.blue);
    }
    for (const y of [0.15, 1.6, 3.05, 4.5]) {
      box(D, 0.05, L, M.steel, x, y, zc);
      for (const dx of [-D / 2, D / 2]) box(0.07, 0.14, L, M.orange, x + dx, y, zc);
      for (let z = z0 + 0.15; z < z1 - 0.3;) {
        const s = rr(0.35, 0.85);
        if (z + s > z1) break;
        for (const dx of [-0.32, 0.32]) {
          if (rnd() < 0.1) continue;
          const h = rr(0.3, 1.05), px = x + dx, pz = z + s / 2;
          if (kind === 'paint') {
            for (let k = 0; k < 3; k++) {
              cyl(0.15, 0.15, 0.3, M.steel, px, y + 0.18 + k * 0.32, pz, statics, 12);
              cyl(0.153, 0.153, 0.17, pick(boxMats), px, y + 0.18 + k * 0.32, pz, statics, 12);
            }
          } else if (kind === 'pipe') {
            for (let k = 0; k < 4; k++) cyl(0.055, 0.055, s - 0.03, pick([M.white, M.steel, M.terra]),
              px + rr(-0.15, 0.15), y + 0.1 + k * 0.12, pz, statics, 8).rotation.x = Math.PI / 2;
          } else {
            rbox(0.55, h, s - 0.05, pick(boxMats), px, y + 0.03 + h / 2, pz, statics, 0, 0.02);
            box(0.01, 0.1, s * 0.5, M.white, x + dx * 1.87, y + 0.03 + h * 0.6, pz);
          }
        }
        z += s;
      }
    }
    collide(x - D / 2 - 0.05, x + D / 2 + 0.05, 0, 5.4, z0, z1);
  }
  const depts = ['HARDWARE', 'PLUMBING', 'ELECTRICAL', 'PAINT', 'TOOLS', 'FLOORING', 'LIGHTING'];
  [-30, -24, -18, -12, -6, 0, 6].forEach((x, i) => {
    rack(x, -10, -1.5, i === 1 ? 'pipe' : i === 3 ? 'paint' : 'box');
    rack(x, 1.5, 10, i === 1 ? 'pipe' : i === 3 ? 'paint' : 'box');
    const sm = signMaterial([`AISLE ${i + 1}`, depts[i]], { w: 512, h: 256, bg: '#e8641b', fg: '#ffffff' });
    signs.push(sm);
    for (const face of [0, Math.PI]) mesh(new THREE.PlaneGeometry(2, 1), sm, x + 3, 5.9, 11 + (face ? -0.01 : 0.01), statics, face);
    for (const dx of [-0.8, 0.8]) beam([x + 3 + dx, 6.4, 11], [x + 3 + dx, 8.8, 11], 0.01, M.darkMetal);
  });

  // Lumber yard (cantilever racks)
  for (const x of [15, 20.5, 26]) {
    for (let z = -19; z <= -5; z += 3.5) {
      box(0.18, 4.2, 0.18, M.orange, x, 2.1, z);
      for (const y of [0.25, 1.45, 2.65]) box(1.9, 0.1, 0.14, M.orange, x, y, z);
    }
    for (const y of [0.3, 1.5, 2.7]) for (const dx of [-0.52, 0.52])
      for (let k = 0; k < 7; k++) box(0.82, 0.1, rr(13.6, 14.8), M.wood, x + dx, y + 0.06 + k * 0.105, -12 + rr(-0.1, 0.1), statics, 0, 2);
    collide(x - 1, x + 1, 0, 4.2, -19.4, -4.6);
  }

  // Checkout lanes
  for (const x of [1, 7.5, 12.5, 22.5]) {
    rbox(1, 0.95, 3.4, M.orange, x, 0.52, 17); rbox(1.15, 0.08, 3.6, M.darkMetal, x, 1.04, 17);
    box(0.7, 0.02, 2, M.rubber, x, 1.09, 17.5);
    rbox(0.45, 0.35, 0.05, M.black, x, 1.55, 15.9); box(0.4, 0.29, 0.01, M.screen, x, 1.55, 15.93);
    cyl(0.04, 0.04, 0.35, M.black, x, 1.23, 15.9);
    cyl(0.03, 0.03, 1.7, M.steel, x - 0.45, 1.9, 15.4);
    box(0.4, 0.35, 0.4, M.lampIn, x - 0.45, 2.9, 15.4);
    collideAt(x, 17, 1.15, 3.6, 1.1);
  }
  const checkoutSign = signMaterial(['CHECKOUT'], { bg: '#e8641b', fg: '#ffffff' });
  signs.push(checkoutSign);
  mesh(new THREE.PlaneGeometry(5, 1.2), checkoutSign, 10, 5, 17);
  for (const x of [8, 12]) beam([x, 5.6, 17], [x, 8.8, 17], 0.012, M.darkMetal);

  // Paint / service counter and key cutting
  rbox(1.1, 1.05, 6, M.wood, 30, 0.57, 8); rbox(1.3, 0.08, 6.2, M.darkMetal, 30, 1.13, 8);
  collideAt(30, 8, 1.3, 6.2, 1.2);
  for (const z of [6, 10]) {
    rbox(0.05, 0.4, 0.6, M.black, 30, 1.55, z); box(0.01, 0.33, 0.52, M.screen, 29.97, 1.55, z);
  }
  rbox(0.9, 1.3, 1.2, M.red, 34.7, 0.67, 6); cyl(0.3, 0.3, 0.5, M.steel, 34.7, 1.6, 6); // tint mixer
  for (let y = 0.8; y < 3.5; y += 0.65) {
    box(0.4, 0.05, 4.4, M.steel, 35.35, y, 10);
    for (let z = 8; z < 12.1; z += 0.34) cyl(0.13, 0.13, 0.28, pick(boxMats), 35.35, y + 0.17, z);
  }
  collide(34.2, 35.6, 0, 3.5, 5.4, 12.2);
  const paintSign = signMaterial(['PAINT & KEYS'], { bg: '#1f4f8c', fg: '#ffffff' });
  signs.push(paintSign);
  mesh(new THREE.PlaneGeometry(4.5, 1), paintSign, 35.58, 4.3, 9, statics, -Math.PI / 2);

  // Appliance showroom
  for (let i = 0; i < 5; i++) {
    const z = -10 + i * 2;
    rbox(1, i % 2 ? 0.95 : 1.9, 0.95, i % 2 ? M.white : M.carSilver, 34.8, i % 2 ? 0.52 : 1, z);
    if (i % 2) mesh(new THREE.TorusGeometry(0.28, 0.05, 8, 24), M.darkMetal, 34.28, 0.52, z, statics, Math.PI / 2);
    else box(0.04, 1.1, 0.05, M.darkMetal, 34.27, 1.2, z + 0.2);
    collideAt(34.8, z, 1, 1, 1.9);
  }
  // Pegboard tool wall
  box(10, 2.6, 0.08, M.wood, -18, 1.8, 23.55);
  for (let x = -22.5; x <= -13.5; x += 0.6) for (let y = 0.9; y < 3; y += 0.65) {
    box(0.06, 0.36, 0.05, pick([M.wood, M.black, M.yellow]), x, y, 23.47);
    box(rr(0.18, 0.36), 0.09, 0.07, pick([M.steel, M.darkMetal, M.red]), x, y + 0.2, 23.45);
  }
  // Forklift near the loading dock
  (function forklift(x, z) {
    rbox(1.4, 0.8, 2.2, M.yellow, x, 0.75, z, statics, 0, 0.18); rbox(1.3, 0.9, 0.6, M.darkMetal, x, 0.85, z + 1.2, statics, 0, 0.2);
    for (const dx of [-0.65, 0.65]) for (const dz of [-0.7, 0.8])
      cyl(0.36, 0.36, 0.3, M.rubber, x + dx, 0.36, z + dz).rotation.z = Math.PI / 2;
    for (const dx of [-0.6, 0.6]) for (const dz of [-0.4, 0.7]) box(0.07, 1.3, 0.07, M.black, x + dx, 1.8, z + dz);
    box(1.35, 0.08, 1.3, M.black, x, 2.47, z + 0.15); rbox(0.5, 0.5, 0.5, M.black, x, 1.35, z + 0.45);
    for (const dx of [-0.45, 0.45]) {
      box(0.1, 2.8, 0.1, M.darkMetal, x + dx, 1.45, z - 1.2); box(0.14, 0.06, 1.3, M.steel, x + dx, 0.12, z - 1.9);
    }
    cyl(0.08, 0.1, 0.12, M.beacon, x, 2.57, z + 0.6);
    collide(x - 0.85, x + 0.85, 0, 2.5, z - 2.5, z + 1.5);
  })(-7, -17);

  // High-bay luminaires
  for (let x = -27; x <= 27; x += 9) for (let z = -18; z <= 18; z += 9) {
    if (x > 24 && z < -12) continue;
    cyl(0.01, 0.01, 1.2, M.darkMetal, x, 8.15, z);
    cyl(0.2, 0.45, 0.3, M.darkMetal, x, 7.45, z);
    cyl(0.4, 0.4, 0.04, M.lampIn, x, 7.29, z);
  }

  // ============================================================ PICKABLE PROPS
  function prop(x, y, z, mass, build, name) {
    const g = new THREE.Group(); build(g); mergeGroup(g);
    g.position.set(x, y, z); g.name = name;
    g.userData = { pickable: true, mass };
    root.add(g); pickables.push(g); return g;
  }
  const crate = (x, y, z) => prop(x, y, z, 8, (g) => {
    rbox(0.7, 0.7, 0.7, M.wood, 0, 0.35, 0, g);
    for (const s of [-0.36, 0.36]) { box(0.04, 0.09, 0.74, M.wood, s, 0.66, 0, g); box(0.04, 0.09, 0.74, M.wood, s, 0.05, 0, g);
      box(0.74, 0.09, 0.04, M.wood, 0, 0.66, s, g); box(0.74, 0.09, 0.04, M.wood, 0, 0.05, s, g); }
  }, 'crate');
  const cone = (x, z) => prop(x, 0.03, z, 2, (g) => {
    rbox(0.45, 0.05, 0.45, M.black, 0, 0.025, 0, g);
    cyl(0.04, 0.17, 0.7, M.orange, 0, 0.4, 0, g); cyl(0.083, 0.11, 0.14, M.white, 0, 0.45, 0, g);
  }, 'cone');
  const extinguisher = (x, y, z) => prop(x, y, z, 6, (g) => {
    cyl(0.11, 0.11, 0.55, M.red, 0, 0.275, 0, g); cyl(0.05, 0.11, 0.08, M.red, 0, 0.59, 0, g);
    box(0.14, 0.05, 0.04, M.black, 0.04, 0.67, 0, g); beam([0, 0.63, 0], [0.14, 0.3, 0], 0.015, M.black, g);
  }, 'extinguisher');
  const chair = (x, z) => prop(x, 0.04, z, 7, (g) => {
    rbox(0.5, 0.08, 0.5, M.black, 0, 0.48, 0, g); rbox(0.48, 0.5, 0.07, M.black, 0, 0.82, 0.23, g);
    for (const a of [-0.2, 0.2]) for (const b of [-0.2, 0.2]) box(0.04, 0.45, 0.04, M.steel, a, 0.22, b, g);
  }, 'chair');
  const barrel = (x, z, mat) => prop(x, 0.04, z, 18, (g) => {
    cyl(0.33, 0.33, 0.95, mat, 0, 0.475, 0, g, 20);
    for (const y of [0.08, 0.33, 0.66, 0.9]) cyl(0.345, 0.345, 0.04, M.darkMetal, 0, y, 0, g, 20);
  }, 'barrel');
  const bucket = (x, y, z) => prop(x, y, z, 1, (g) => {
    cyl(0.18, 0.15, 0.36, M.orange, 0, 0.18, 0, g); cyl(0.19, 0.19, 0.03, M.orangeDark, 0, 0.36, 0, g);
  }, 'bucket');
  const toolbox = (x, y, z) => prop(x, y, z, 4, (g) => {
    rbox(0.6, 0.25, 0.28, M.red, 0, 0.125, 0, g); rbox(0.62, 0.05, 0.3, M.black, 0, 0.27, 0, g);
    mesh(new THREE.TorusGeometry(0.12, 0.022, 8, 16, Math.PI), M.black, 0, 0.29, 0, g);
  }, 'toolbox');
  const cart = (x, z, ry = 0) => {
    const c = prop(x, 0.03, z, 15, (g) => {
      box(0.65, 0.04, 1.3, M.orange, 0, 0.3, 0, g);
      for (const a of [-0.28, 0.28]) {
        for (const b of [-0.52, 0.52]) cyl(0.11, 0.11, 0.07, M.rubber, a, 0.11, b, g).rotation.z = Math.PI / 2;
        beam([a, 0.3, 0.62], [a, 1.05, 0.72], 0.025, M.steel, g);
      }
      beam([-0.3, 1.05, 0.72], [0.3, 1.05, 0.72], 0.03, M.orange, g);
    }, 'cart');
    c.rotation.y = ry;
  };
  [[24, -2], [24.8, -2], [24.4, -2], [-10, -20], [-10.8, -20]].forEach(([x, z], i) => crate(x, i === 2 ? 0.74 : 0.04, z));
  for (const [x, z] of [[-8, -13], [-5.5, -13], [33, 0]]) cone(x, z);
  extinguisher(35.3, 0.04, 4.3); extinguisher(3.8, 0.04, 23.2); extinguisher(-23.5, 0.04, -12);
  chair(-33, -21.4); chair(-33, -16.9); chair(-27.2, -17.8); chair(-27.2, -20.2);
  barrel(-16, -21, M.blue); barrel(-15.2, -21.4, M.blue); barrel(-16.1, -22, M.red);
  for (let i = 0; i < 8; i++) bucket(21 + (i % 4) * 0.45, 0.04, 21 + Math.floor(i / 4) * 0.45);
  toolbox(30, 1.17, 9); toolbox(-33.6, 0.84, -18); toolbox(30, 1.17, 7.3);
  for (let i = 0; i < 5; i++) cart(27 + i * 0.85, 20.5);

  // ============================================================ GARDEN CENTRE  x:-60..-36  z:-6..26
  box(24, 0.1, 32, M.sidewalk, -48, -0.02, 10, statics, 0, 6); floorArea(-60, -36, -6, 26, 0.04);
  function fence(axis, at, a, b) {
    const P = (u, y) => axis === 'x' ? [u, y, at] : [at, y, u];
    for (let u = a; u <= b + 0.01; u += 0.22) beam(P(u, 0.1), P(u, 2.2), 0.018, M.black);
    const n = Math.max(1, Math.ceil((b - a) / 2.5));
    for (let i = 0; i <= n; i++) {
      const u = a + (i * (b - a)) / n;
      box(0.14, 2.45, 0.14, M.black, ...P(u, 1.22));
      cyl(0, 0.11, 0.16, M.black, ...P(u, 2.52), statics, 4);
    }
    for (const y of [0.3, 1.95]) beam(P(a, y), P(b, y), 0.035, M.black);
    axis === 'x' ? collide(a, b, 0, 2.3, at - 0.08, at + 0.08) : collide(at - 0.08, at + 0.08, 0, 2.3, a, b);
  }
  fence('z', -60, -6, 26); fence('x', -6, -60, -36); fence('x', 26, -60, -48); fence('x', 26, -45, -36);
  (function gate() {
    const g = new THREE.Group(), p = new THREE.Group(); g.position.set(-48, 0, 26); g.add(p); root.add(g);
    for (let u = 0.1; u < 2.95; u += 0.22) box(0.04, 2, 0.04, M.black, u, 1.15, 0, p);
    for (const y of [0.2, 1.2, 2.15]) box(2.9, 0.08, 0.07, M.black, 1.5, y, 0, p);
    registerDoor(g, collide(-48, -45, 0, 2.3, 25.9, 26.1), (e) => { p.rotation.y = e * 1.7; }, 'garden gate');
  })();
  const gardenSign = signMaterial(['GARDEN CENTER'], { bg: '#2f6b32', fg: '#ffffff' });
  signs.push(gardenSign);
  for (const x of [-48.1, -44.9]) box(0.14, 3.6, 0.14, M.black, x, 1.8, 26);
  mesh(new THREE.PlaneGeometry(3.4, 0.75), gardenSign, -46.5, 3.2, 26.08);
  // White gabled shade house
  const gx0 = -58, gx1 = -44, gmid = -51, half = 7.15, pitch = Math.atan2(1.8, 7);
  for (let z = -3; z <= 11; z += 3.5) {
    for (const x of [gx0, gmid, gx1]) { box(0.14, x === gmid ? 5 : 3.2, 0.14, M.white, x, x === gmid ? 2.5 : 1.6, z); collideAt(x, z, 0.16, 0.16, 3.2); }
    beam([gx0, 3.2, z], [gmid, 5, z], 0.07, M.white); beam([gmid, 5, z], [gx1, 3.2, z], 0.07, M.white);
    beam([gx0, 3.2, z], [gx1, 3.2, z], 0.045, M.white);
  }
  for (const s of [-1, 1]) {
    const r = box(half, 0.06, 14.6, M.wallLight, gmid + s * 3.5, 4.18, 4);
    r.rotation.z = -s * pitch;
    for (let z = -3.2; z <= 11.2; z += 0.9) beam([gmid, 5.07, z], [gmid + s * 7, 3.27, z], 0.025, M.white);
  }
  // Timber pergola
  for (const x of [-56, -50, -44]) for (const z of [15, 21]) { box(0.2, 3, 0.2, M.wood, x, 1.5, z); collideAt(x, z, 0.22, 0.22, 3); }
  for (const z of [15, 21]) box(13, 0.22, 0.18, M.wood, -50, 3.05, z);
  for (let x = -56.3; x <= -43.6; x += 0.55) box(0.09, 0.14, 7.2, M.wood, x, 3.23, 18);

  // Foliage
  function blob(x, y, z, r, mat, parent = statics, detail = 1) {
    const g = new THREE.IcosahedronGeometry(r, detail), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const vx = p.getX(i), vy = p.getY(i), vz = p.getZ(i);
      const k = 1 + 0.22 * Math.sin(vx * 17.3 / r + vy * 9.1 / r) * Math.cos(vz * 13.7 / r);
      p.setXYZ(i, vx * k, vy * k * 0.9, vz * k);
    }
    g.computeVertexNormals();
    return mesh(g, mat, x, y, z, parent);
  }
  function plant(x, y, z, s) {
    cyl(0.17 * s, 0.12 * s, 0.26 * s, M.terra, x, y + 0.13 * s, z, statics, 9);
    blob(x, y + 0.4 * s, z, 0.22 * s, pick([M.leaf, M.leaf2, M.green]));
    if (rnd() < 0.4) for (let i = 0; i < 4; i++) blob(x + rr(-0.14, 0.14) * s, y + 0.55 * s, z + rr(-0.14, 0.14) * s, 0.05 * s, M.flower, statics, 0);
  }
  for (const x of [-56, -53, -49, -46]) {          // plant benches
    box(1.2, 0.07, 10, M.wood, x, 0.85, 4);
    for (let z = -0.8; z <= 9; z += 1.6) for (const dx of [-0.5, 0.5]) box(0.07, 0.82, 0.07, M.darkMetal, x + dx, 0.41, z);
    for (let z = -0.7; z < 9; z += 0.45) for (const dx of [-0.3, 0.3]) plant(x + dx, 0.89, z, rr(0.65, 1));
    collide(x - 0.6, x + 0.6, 0, 1.4, -1, 9);
  }
  for (let x = -55; x <= -44; x += 1) for (const z of [16, 17, 19, 20]) if (rnd() < 0.75) plant(x, 0.04, z, rr(1, 1.9));
  for (let i = 0; i < 4; i++) {                     // soil and mulch bags
    const x = -41 + (i % 2) * 2.2, z = -3 + Math.floor(i / 2) * 2.2;
    box(1.4, 0.15, 1.4, M.wood, x, 0.11, z);
    for (let k = 0; k < 4; k++) for (const dx of [-0.33, 0.33]) rbox(0.62, 0.2, 1.2, pick([M.soil, M.green, M.terra]), x + dx + rr(-0.04, 0.04), 0.3 + k * 0.2, z, statics, 0, 0.09);
    collideAt(x, z, 1.4, 1.4, 1.1);
  }
  for (const [x, z] of [[-43, 9], [-42, 23], [-58, 24]]) barrel(x, z, M.green);
  cart(-41, 13, 1.2); bucket(-44.5, 0.04, 13); crate(-40, 0.04, 19);

  // ============================================================ SITE
  function tree(x, z, s = 1) {
    cyl(0.12 * s, 0.22 * s, 2.4 * s, M.bark, x, 1.2 * s, z, statics, 8);
    for (let i = 0; i < 6; i++) blob(x + rr(-0.8, 0.8) * s, (2.9 + rr(-0.4, 0.8)) * s, z + rr(-0.8, 0.8) * s, rr(0.75, 1.15) * s, i % 2 ? M.leaf : M.leaf2);
    collideAt(x, z, 0.4 * s, 0.4 * s, 2.4 * s);
  }
  function stack(x, z, ry = 0) {                    // banded lumber on pallet
    const n = 2 + Math.floor(rnd() * 3);
    for (const dz of [-0.45, 0, 0.45]) box(2.4, 0.14, 0.14, M.wood, x, 0.11, z + (ry ? 0 : dz));
    for (let k = 0; k < n; k++) {
      rbox(2.3, 0.3, 1.15, M.wood, x + rr(-0.05, 0.05), 0.34 + k * 0.34, z, statics, ry, 0.015);
      for (const dx of [-0.7, 0.7]) box(0.04, 0.32, 1.17, M.darkMetal, x + dx, 0.34 + k * 0.34, z, statics, ry);
    }
    collideAt(x, z, 2.4, 1.2, 0.2 + n * 0.34);
  }
  function car(x, z, ry, paint) {
    const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = ry; statics.add(g);
    const prism = (pts, width, mat) => {
      const s = new THREE.Shape(pts.map(([a, b]) => new THREE.Vector2(a, b)));
      const geo = new THREE.ExtrudeGeometry(s, { depth: width, bevelEnabled: true, bevelSize: 0.08, bevelThickness: 0.08, bevelSegments: 2 });
      geo.translate(0, 0, -width / 2); mesh(geo, mat, 0, 0, 0, g);
    };
    prism([[-2.15, 0.42], [2.15, 0.42], [2.2, 0.82], [1.25, 1.02], [-2.1, 1.05]], 1.7, paint);
    prism([[-1.65, 1.08], [1.05, 1.06], [0.4, 1.58], [-1.25, 1.6]], 1.52, M.carGlass);
    rbox(1.6, 0.09, 1.62, paint, -0.42, 1.69, 0, g);
    for (const a of [-1.38, 1.38]) for (const b of [-0.86, 0.86]) {
      cyl(0.37, 0.37, 0.28, M.rubber, a, 0.38, b, g, 20).rotation.x = Math.PI / 2;
      cyl(0.22, 0.22, 0.3, M.steel, a, 0.38, b, g, 10).rotation.x = Math.PI / 2;
    }
    for (const b of [-0.6, 0.6]) {
      box(0.06, 0.14, 0.34, M.lampOut, 2.27, 0.74, b, g); box(0.06, 0.14, 0.3, M.red, -2.22, 0.85, b, g);
      box(0.14, 0.12, 0.22, paint, 0.85, 1.15, b * 1.6, g);
    }
    const sideways = Math.abs(Math.sin(ry)) > 0.7;
    collideAt(x, z, sideways ? 1.9 : 4.5, sideways ? 4.5 : 1.9, 1.7);
  }
  if (siteProps) {
    // Ground: asphalt lot, rear service road, front walk
    box(116, 0.08, 46, M.asphalt, -4, -0.05, 49, statics, 0, 10);
    box(116, 0.08, 18, M.asphalt, -4, -0.051, -33, statics, 0, 10);
    box(24, 0.08, 50, M.asphalt, 49, -0.052, 2, statics, 0, 10);
    box(74, 0.1, 6.6, M.sidewalk, 1, -0.02, 27.3, statics, 0, 4);
    floorArea(-62, 54, 26, 72, 0.03); floorArea(-62, 54, -42, -24, 0.03);
    floorArea(36, 61, -24, 26, 0.03); floorArea(-36, 36, 24, 26, 0.04);
    // Parking bays
    for (const z of [38, 50, 62]) {
      box(72, 0.012, 0.12, M.paintLine, -1, 0.0, z);
      for (let x = -37; x <= 35; x += 3) box(0.12, 0.012, 9.6, M.paintLine, x, 0.001, z);
      for (let x = -35.5; x < 34; x += 3) for (const dz of [-2.55, 2.55])
        if (rnd() < 0.3) car(x, z + dz, dz > 0 ? Math.PI / 2 : -Math.PI / 2, pick([M.carSilver, M.carWhite, M.carBlue, M.carRed, M.carBlack]));
    }
    for (let x = 4; x <= 21; x += 1.1) box(0.55, 0.012, 3, M.paintLine, x, 0.001, 32.2);  // crosswalk
    // Planter islands, light poles
    for (const x of [-41, 39]) for (const z of [38, 50, 62]) {
      box(3.6, 0.22, 9.6, M.sidewalk, x, 0.1, z); box(3.2, 0.06, 9.2, M.soil, x, 0.22, z);
      tree(x, z - 2.5); tree(x, z + 2.5, 0.85);
      for (let k = -4; k <= 4; k += 1) blob(x + rr(-1, 1), 0.4, z + k, 0.32, M.leaf);
    }
    for (const [x, z] of [[-24, 44], [0, 44], [24, 44], [-24, 57], [24, 57], [48, 14]]) {
      cyl(0.4, 0.4, 0.7, M.sidewalk, x, 0.35, z); cyl(0.09, 0.14, 7.5, M.darkMetal, x, 4.4, z);
      for (const s of [-1, 1]) {
        beam([x, 8, z], [x + s * 0.9, 8.15, z], 0.05, M.darkMetal);
        rbox(0.7, 0.18, 0.42, M.darkMetal, x + s * 1.1, 8.15, z);
        box(0.55, 0.04, 0.3, M.lampOut, x + s * 1.1, 8.04, z);
      }
      collideAt(x, z, 0.8, 0.8, 8);
    }
    for (let x = -60; x <= 52; x += 7) { tree(x, 70 + rr(-0.5, 0.5), rr(0.9, 1.3)); tree(x + 2, -40, rr(1, 1.4)); }
    for (let z = -30; z <= 24; z += 7) tree(58, z, rr(0.9, 1.3));
    // Palletised goods along the facade
    for (let x = -33; x <= -9; x += 3.2) { stack(x, 25.4); if (rnd() < 0.6) stack(x + 0.2, 27); }
    for (let x = 30.5; x <= 35; x += 3) stack(x, 25.6);
    for (const x of [-6, -2, 3, 9]) stack(x, 33.8);
    for (let x = 4; x <= 21; x += 1.7) if (x < 10 || x > 15) {
      cyl(0.11, 0.11, 1, M.yellow, x, 0.5, 29.8); blob(x, 1, 29.8, 0.11, M.yellow); collideAt(x, 29.8, 0.24, 0.24, 1);
    }
    // Cart corral
    for (const x of [27, 30]) {
      for (const y of [0.45, 0.9]) beam([x, y, 40], [x, y, 45], 0.04, M.steel);
      for (const z of [40, 42.5, 45]) beam([x, 0, z], [x, 0.9, z], 0.04, M.steel);
      collide(x - 0.05, x + 0.05, 0, 0.95, 40, 45);
    }
    cart(28, 41); cart(29, 43);
    // Dumpsters, tanks, propane cage (rear)
    for (const x of [14, 17.5, 21]) {
      rbox(2.8, 1.5, 1.8, x === 21 ? M.blue : M.green, x, 0.95, -28, statics, 0, 0.1);
      for (const dx of [-0.7, 0.7]) rbox(1.36, 0.1, 1.9, M.black, x + dx, 1.76, -28);
      for (const dx of [-1.2, 1.2]) cyl(0.12, 0.12, 2, M.rubber, x + dx, 0.12, -28).rotation.x = Math.PI / 2;
      collideAt(x, -28, 2.8, 1.9, 1.8);
    }
    for (const x of [27, 29]) {
      cyl(0.8, 0.8, 2.6, M.white, x, 1.6, -28, statics, 24); blob(x, 2.9, -28, 0.55, M.white, statics, 3);
      for (const dx of [-0.5, 0.5]) box(0.15, 0.4, 0.8, M.darkMetal, x + dx, 0.2, -28);
      collideAt(x, -28, 1.7, 1.7, 3.2);
    }
    for (let y = 0; y < 3; y++) for (let i = 0; i < 6; i++) cyl(0.17, 0.17, 0.45, M.white, 37.2, 0.3 + y * 0.6, 19 + i * 0.45);
    fence('z', 38, 18.5, 22);
    // Loading dock bumpers and guard posts
    for (const x of [-14.7, -8.3]) {
      box(0.3, 0.9, 0.25, M.rubber, x, 0.65, -24.2); cyl(0.14, 0.14, 1.2, M.yellow, x, 0.6, -25); collideAt(x, -25, 0.3, 0.3, 1.2);
    }
    for (const [x, z] of [[-1, 31], [1.5, 31.4], [23.5, 31], [-15, -27], [-8, -27], [32, 27]]) cone(x, z);
    crate(31, 0.04, 29); barrel(-35, 29, M.red); bucket(-20, 0.04, 29);
  }
  // Wall packs
  for (const [x, z, ry] of [[-27, 24.25, 0], [-9, 24.25, 0], [31, 24.25, 0], [-20, -24.25, 0], [0, -24.25, 0], [24, -24.25, 0], [36.25, -12, 1], [36.25, 12, 1]]) {
    rbox(0.6, 0.35, 0.25, M.darkMetal, x, 4.4, z, statics, ry * Math.PI / 2);
    box(0.45, 0.06, 0.2, M.lampOut, x, 4.2, z, statics, ry * Math.PI / 2);
  }

  mergeGroup(statics);

  // ============================================================ LIGHTS
  function addLight(group, color, intensity, distance, x, y, z) {
    const l = new THREE.PointLight(color, intensity, distance, 1.6);
    l.position.set(x, y, z); l.userData.base = intensity; group.add(l);
  }
  for (const x of [-24, -6, 12, 26]) for (const z of [-11, 11]) addLight(interiorLights, '#eef4ff', 60, 28, x, 6.6, z);
  addLight(interiorLights, '#fff0d8', 14, 10, -32.5, 3, -19);
  addLight(interiorLights, '#fff0d8', 8, 8, -26.7, 3, -19);
  addLight(interiorLights, '#eef4ff', 6, 7, -21, 3, -21);
  addLight(interiorLights, '#fff0d8', 16, 12, 33.3, 7.5, -18);
  for (const x of [3, 13, 23]) addLight(exteriorLights, '#ffc98a', 35, 16, x, 4, 26.8);
  addLight(exteriorLights, '#ffd9a8', 30, 14, 13, 11, 26.5);
  for (const x of [-24, 0, 24]) addLight(exteriorLights, '#ffe2b8', 160, 38, x, 7.8, 44);
  addLight(exteriorLights, '#ffc98a', 25, 16, -10, 4.2, -25.5);
  addLight(exteriorLights, '#ffc98a', 25, 18, -48, 3.5, 18);
  addLight(exteriorLights, '#ff3520', 8, 12, 33.4, 12.8, -18);

  // ============================================================ PLACEMENT + API
  root.position.copy(position); root.rotation.y = rotationY;
  scene.add(root); root.updateMatrixWorld(true);
  colliders.forEach((c) => c.applyMatrix4(root.matrixWorld)); // use 0/90/180/270° for tight AABBs
  doors.forEach((d) => { d.closed = d.collider.clone(); });

  let night = 0, clock = 0;
  function setTimeOfDay(hour) {
    const day = THREE.MathUtils.smoothstep(hour, 5.5, 8) * (1 - THREE.MathUtils.smoothstep(hour, 17, 19.5));
    night = 1 - day;
    interiorLights.children.forEach((l) => { l.intensity = l.userData.base * (0.65 + 0.35 * night); });
    exteriorLights.children.forEach((l) => { l.intensity = l.userData.base * night; l.visible = night > 0.02; });
    M.lampOut.emissiveIntensity = 0.1 + 2.4 * night;
    M.skylight.emissiveIntensity = 0.15 + 0.5 * night;
    signs.forEach((s) => { s.emissiveIntensity = 0.05 + 0.65 * night; });
  }
  function update(dt) {
    clock += dt;
    M.beacon.emissiveIntensity = 0.2 + night * 3 * (Math.sin(clock * 4) > 0.3);
    for (const d of doors) {
      if (d.t === d.target) continue;
      d.t = THREE.MathUtils.clamp(d.t + Math.sign(d.target - d.t) * dt * 1.6, 0, 1);
      d.animate(d.t * d.t * (3 - 2 * d.t));
      d.t > 0.6 ? d.collider.makeEmpty() : d.collider.copy(d.closed);
    }
  }
  /** Returns the door under the crosshair (or null). Walls block the ray. */
  const hitPoint = new THREE.Vector3();
  function findDoor(raycaster, maxDist = 4) {
    let best = null, bestDist = maxDist;
    for (const d of doors) {
      if (!raycaster.ray.intersectBox(d.closed, hitPoint)) continue;
      const dist = hitPoint.distanceTo(raycaster.ray.origin);
      if (dist < bestDist) { best = d; bestDist = dist; }
    }
    // Open doors can also be targeted on their moved leaf
    const hit = raycaster.intersectObjects(doors.map((d) => d.group), true)[0];
    if (hit && hit.distance < bestDist) {
      let o = hit.object;
      while (o && o.userData.interactive !== 'door') o = o.parent;
      best = doors.find((d) => d.group === o); bestDist = hit.distance;
    }
    if (best && colliders.some((c) => c !== best.collider && !c.isEmpty() &&
        raycaster.ray.intersectBox(c, hitPoint) && hitPoint.distanceTo(raycaster.ray.origin) < bestDist - 0.4)) return null;
    return best;
  }
  function interact(raycaster) {
    const d = findDoor(raycaster);
    if (d) d.group.userData.toggle();
    return !!d;
  }

  setTimeOfDay(13);
  const spawnPoint = root.localToWorld(new THREE.Vector3(7.5, 0.04, 34));
  return { group: root, colliders, walkables, doors, pickables, materials: M,
    lights: { interior: interiorLights, exterior: exteriorLights },
    update, setTimeOfDay, interact, findDoor, spawnPoint };
}