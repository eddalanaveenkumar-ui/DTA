// publicWorksYard.js  (Three.js r160+)
// Anchor: (0,0,0) = centre of the yard on the ground. +Z = front (photo camera side), +X = right. Units = metres.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

/* ───────────────────────── 1. PROCEDURAL PBR TEXTURES ───────────────────────── */
let seed = 7;
const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const hash = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
function noise(u, v, f) {                       // tileable value noise
  const x = u * f, y = v * f, xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi, sx = xf * xf * (3 - 2 * xf), sy = yf * yf * (3 - 2 * yf);
  const h = (i, j) => hash(((i % f) + f) % f, ((j % f) + f) % f);
  return THREE.MathUtils.lerp(
    THREE.MathUtils.lerp(h(xi, yi), h(xi + 1, yi), sx),
    THREE.MathUtils.lerp(h(xi, yi + 1), h(xi + 1, yi + 1), sx), sy);
}
const fbm = (u, v, f) => noise(u, v, f) * 0.55 + noise(u, v, f * 2) * 0.28 + noise(u, v, f * 4) * 0.17;

function canvasTex(canvas, srgb) {
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// fn(u, v, o) fills: o.c=[r,g,b], o.h=height 0..1, o.r=roughness, o.m=metalness
function pbr(size, bump, fn, extra = {}) {
  const mk = () => { const c = document.createElement('canvas'); c.width = c.height = size; return c; };
  const cC = mk(), cN = mk(), cO = mk();
  const gC = cC.getContext('2d'), gN = cN.getContext('2d'), gO = cO.getContext('2d');
  const iC = gC.createImageData(size, size), iN = gN.createImageData(size, size), iO = gO.createImageData(size, size);
  const H = new Float32Array(size * size), o = { c: [0, 0, 0] };
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = y * size + x, p = i * 4;
    o.h = 0.5; o.r = 0.8; o.m = 0;
    fn(x / size, 1 - y / size, o);
    H[i] = o.h;
    iC.data.set([o.c[0], o.c[1], o.c[2], 255], p);
    iO.data.set([255, o.r * 255, o.m * 255, 255], p);
  }
  const at = (x, y) => H[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const nx = -(at(x + 1, y) - at(x - 1, y)) * bump, ny = -(at(x, y - 1) - at(x, y + 1)) * bump;
    const l = Math.hypot(nx, ny, 1);
    iN.data.set([(nx / l * 0.5 + 0.5) * 255, (ny / l * 0.5 + 0.5) * 255, (1 / l * 0.5 + 0.5) * 255, 255], (y * size + x) * 4);
  }
  gC.putImageData(iC, 0, 0); gN.putImageData(iN, 0, 0); gO.putImageData(iO, 0, 0);
  const orm = canvasTex(cO);
  return new THREE.MeshStandardMaterial({
    map: canvasTex(cC, true), normalMap: canvasTex(cN), roughnessMap: orm, metalnessMap: orm,
    roughness: 1, metalness: 1, ...extra
  });
}
const tint = (o, base, k) => { o.c[0] = base[0] * k; o.c[1] = base[1] * k; o.c[2] = base[2] * k; };

function ribbed(base, ribs, rough, metal, grime) {
  return pbr(512, 5, (u, v, o) => {
    const p = (u * ribs) % 1;
    const rib = p < 0.18 ? Math.sin((p / 0.18) * Math.PI) : 0;
    const streak = noise(u, v * 0.08, 48);
    const dirt = grime * (Math.max(0, 0.35 - v) * 1.4 + Math.max(0, streak - 0.62) * 0.7);
    tint(o, base, 0.93 + fbm(u, v, 8) * 0.14 + rib * 0.04 - dirt * 0.5);
    o.h = rib; o.r = rough + dirt * 0.3; o.m = metal;
  });
}

function granular(base, spread, f, bump) {
  return pbr(512, bump, (u, v, o) => {
    const a = noise(u, v, f), b = noise(u, v, f * 2), big = fbm(u, v, 5);
    tint(o, base, 1 - spread / 2 + a * spread * 0.6 + b * spread * 0.4 + (big - 0.5) * 0.25);
    o.h = a * 0.65 + b * 0.35; o.r = 0.95;
  });
}

function makeMaterials() {
  const std = (color, roughness = 0.6, metalness = 0, extra = {}) =>
    new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });
  const paint = (base) => pbr(256, 1.5, (u, v, o) => {
    const chip = fbm(u, v, 24) > 0.74, dust = Math.max(0, fbm(u, v, 5) - 0.45);
    if (chip) { tint(o, [98, 62, 40], 0.8 + noise(u, v, 64) * 0.4); o.r = 0.85; o.h = 0.35; }
    else { tint(o, base, 1 - dust * 0.5); o.r = 0.38 + dust; o.m = 0.15; o.h = 0.5; }
  });

  const M = {
    siding: ribbed([196, 178, 144], 10, 0.6, 0.15, 0.6),
    liner: ribbed([205, 207, 202], 10, 0.7, 0.05, 0.25),
    roof: ribbed([214, 217, 214], 6, 0.45, 0.35, 0.3),
    white: ribbed([226, 226, 220], 10, 0.55, 0.15, 0.4),
    bay: pbr(512, 4, (u, v, o) => {
      const seam = (v * 4) % 1 < 0.06;
      tint(o, [176, 166, 142], (seam ? 0.6 : 1) * (0.9 + fbm(u, v, 12) * 0.2));
      o.h = seam ? 0 : 0.6; o.r = 0.55; o.m = 0.25;
    }),
    dome: pbr(1024, 4, (u, v, o) => {            // brown shingle courses
      const row = Math.floor(v * 14), fu = (u * 12 + (row % 2) * 0.5) % 1;
      const lap = (v * 14) % 1, gap = fu < 0.025 || lap < 0.07;
      const k = 0.82 + hash(row, Math.floor(u * 12 + (row % 2) * 0.5) % 12) * 0.22 + fbm(u, v, 40) * 0.2;
      tint(o, [137, 106, 77], gap ? k * 0.65 : k);
      o.h = gap ? 0 : 1 - lap * 0.5; o.r = 0.92;
    }),
    concrete: pbr(512, 2.5, (u, v, o) => {
      const stain = Math.max(0, fbm(u, v, 6) - 0.55);
      tint(o, [164, 160, 150], 0.88 + noise(u, v, 128) * 0.14 + fbm(u, v, 16) * 0.15 - stain);
      o.h = noise(u, v, 128) * 0.4; o.r = 0.9 - stain;
    }),
    yard: pbr(1024, 3, (u, v, o) => {            // compacted dirt / broken asphalt
      const patch = fbm(u, v, 4), peb = noise(u, v, 256);
      const c = patch > 0.52 ? [128, 122, 113] : [164, 141, 112];
      tint(o, c, 0.82 + peb * 0.22 + fbm(u, v, 32) * 0.18);
      o.h = peb * 0.5; o.r = 0.96;
    }),
    gravel: granular([158, 155, 148], 0.7, 64, 5),
    salt: granular([188, 170, 146], 0.4, 96, 3),
    sand: granular([160, 126, 88], 0.35, 96, 3),
    grass: granular([92, 112, 52], 0.55, 128, 3),
    wood: pbr(512, 2, (u, v, o) => {
      const plank = Math.floor(u * 8), grain = noise(u * 1, v, 6) * 0.3 + noise(u, v * 0.1, 64) * 0.3;
      const gap = (u * 8) % 1 < 0.04;
      tint(o, [142, 104, 66], gap ? 0.4 : 0.7 + grain + hash(plank, 3) * 0.2);
      o.h = gap ? 0 : 0.5 + grain * 0.3; o.r = 0.75;
    }),
    plate: pbr(256, 4, (u, v, o) => {            // diamond plate
      const a = (u * 8) % 1 - 0.5, b = (v * 8) % 1 - 0.5, alt = (Math.floor(u * 8) + Math.floor(v * 8)) % 2;
      const on = alt ? Math.abs(a) < 0.35 && Math.abs(b) < 0.08 : Math.abs(b) < 0.35 && Math.abs(a) < 0.08;
      tint(o, [128, 132, 134], 0.85 + fbm(u, v, 16) * 0.25);
      o.h = on ? 1 : 0; o.r = 0.45; o.m = 0.75;
    }),
    yellow: paint([222, 158, 24]),
    orange: paint([208, 108, 28]),
    truckWhite: paint([222, 222, 216]),
    truckDark: paint([52, 58, 66]),
    red: paint([168, 36, 30]),
    blue: paint([40, 78, 128]),
    green: paint([54, 92, 58]),
    steel: std(0x777d80, 0.45, 0.75),
    darkSteel: std(0x2d3032, 0.55, 0.6),
    galv: std(0xa9b0b3, 0.4, 0.7),
    rubber: std(0x151515, 0.92),
    trim: std(0x6d6251, 0.55, 0.3),
    black: std(0x0b0c0d, 0.8),
    cone: std(0xff5a0a, 0.6),
    reflective: std(0xf2f2ee, 0.3, 0.1),
    leaf: std(0x3f5a2a, 0.95, 0, { flatShading: true }),
    bark: std(0x4c3b2a, 0.95),
    glass: new THREE.MeshPhysicalMaterial({
      color: 0x9fc0cc, roughness: 0.05, metalness: 0, transparent: true, opacity: 0.28,
      side: THREE.DoubleSide, depthWrite: false
    }),
    cabGlass: std(0x1d2b33, 0.08, 0.6),
    lampIn: std(0xffffff, 0.4, 0, { emissive: 0xfff1d6, emissiveIntensity: 1 }),
    lampOut: std(0xffffff, 0.4, 0, { emissive: 0xffd9a0, emissiveIntensity: 0 }),
    screen: std(0x08131c, 0.2, 0, { emissive: 0x2f86b8, emissiveIntensity: 0.9 }),
    beacon: std(0xff9a00, 0.3, 0, { emissive: 0xff8800, emissiveIntensity: 1 })
  };

  // Chain link (alpha-tested)
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d'); g.strokeStyle = '#b7bec1'; g.lineWidth = 3;
  for (let i = -256; i <= 512; i += 32) {
    g.beginPath(); g.moveTo(i, 0); g.lineTo(i + 256, 256); g.stroke();
    g.beginPath(); g.moveTo(i, 0); g.lineTo(i - 256, 256); g.stroke();
  }
  M.chain = std(0xffffff, 0.45, 0.5, { map: canvasTex(c, true), alphaTest: 0.35, side: THREE.DoubleSide });
  return M;
}

function textMaterial(lines, w, h, bg, fg) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d');
  g.fillStyle = bg; g.fillRect(0, 0, w, h);
  g.strokeStyle = fg; g.lineWidth = 8; g.strokeRect(12, 12, w - 24, h - 24);
  g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle';
  lines.forEach((t, i) => {
    g.font = `bold ${Math.floor(h / (lines.length + 1.6))}px Arial`;
    g.fillText(t, w / 2, (h * (i + 1)) / (lines.length + 1), w - 60);
  });
  return new THREE.MeshStandardMaterial({ map: canvasTex(c, true), roughness: 0.6 });
}

/* ───────────────────────── 2. BUILDER ───────────────────────── */
export function createBuilding(scene, materials = {}, options = {}) {
  seed = 7;
  const { position = new THREE.Vector3(), rotationY = 0, includeSurroundings = true } = options;
  const M = { ...makeMaterials(), ...materials };
  const root = new THREE.Group(); root.name = 'PublicWorksYard';
  const colliders = [], walkables = [], doors = [], pickables = [], beacons = [];
  const lights = { interior: new THREE.Group(), exterior: new THREE.Group() };
  root.add(lights.interior, lights.exterior);

  /* ── primitives ── */
  function add(geo, mat, x = 0, y = 0, z = 0, parent = root) {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.castShadow = !mat.transparent; m.receiveShadow = true;
    parent.add(m); return m;
  }
  const collider = (x0, y0, z0, x1, y1, z1) => {
    const b = new THREE.Box3(new THREE.Vector3(x0, y0, z0), new THREE.Vector3(x1, y1, z1));
    colliders.push(b); return b;
  };
  // Architecture block: geometry is baked in root space so textures tile continuously
  function block(w, h, d, x, y, z, mat, { collide = false, walk = false, tile = 3 } = {}) {
    const g = new THREE.BoxGeometry(w, h, d); g.translate(x, y, z);
    const p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv;
    for (let i = 0; i < p.count; i++) {
      if (Math.abs(n.getX(i)) > 0.5) uv.setXY(i, p.getZ(i) / tile, p.getY(i) / tile);
      else if (Math.abs(n.getY(i)) > 0.5) uv.setXY(i, p.getX(i) / tile, p.getZ(i) / tile);
      else uv.setXY(i, p.getX(i) / tile, p.getY(i) / tile);
    }
    const m = add(g, mat);
    if (collide) collider(x - w / 2, y - h / 2, z - d / 2, x + w / 2, y + h / 2, z + d / 2);
    if (walk) walkables.push(m);
    return m;
  }
  const rbox = (w, h, d, mat, x, y, z, parent, r = 0.06) =>
    add(new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2.1, h / 2.1, d / 2.1)), mat, x, y, z, parent);
  const cyl = (rt, rb, h, mat, x, y, z, parent, seg = 16) =>
    add(new THREE.CylinderGeometry(rt, rb, h, seg), mat, x, y, z, parent);
  function rod(a, b, r, mat, parent = root) {
    const va = new THREE.Vector3(...a), vb = new THREE.Vector3(...b), d = vb.clone().sub(va);
    const m = add(new THREE.CylinderGeometry(r, r, d.length(), 8), mat, 0, 0, 0, parent);
    m.position.copy(va).addScaledVector(d, 0.5);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
    return m;
  }
  function segmentColliders(x0, z0, x1, z1, t, y0, y1) {   // for angled walls
    const len = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.ceil(len / 0.4));
    for (let i = 0; i <= n; i++) {
      const x = x0 + (x1 - x0) * i / n, z = z0 + (z1 - z0) * i / n;
      collider(x - t / 2, y0, z - t / 2, x + t / 2, y1, z + t / 2);
    }
  }
  function objectCollider(o) {
    o.updateMatrixWorld(true);
    const b = new THREE.Box3().setFromObject(o); colliders.push(b); return b;
  }

  /* ── walls, windows, doors ── */
  // axis 'x': wall runs along X at z=fixed. axis 'z': runs along Z at x=fixed. out = exterior normal sign.
  function wall(axis, fixed, a0, a1, y0, y1, openings, out, outer, inner = M.liner, t = 0.3) {
    const mats = Array(6).fill(outer);
    const innerFace = axis === 'x' ? (out > 0 ? 5 : 4) : (out > 0 ? 1 : 0);
    mats[innerFace] = inner;
    const piece = (s, e, lo, hi) => {
      if (e - s < 0.01 || hi - lo < 0.01) return;
      const c = (s + e) / 2, L = e - s, yc = (lo + hi) / 2;
      if (axis === 'x') block(L, hi - lo, t, c, yc, fixed, mats, { collide: true });
      else block(t, hi - lo, L, fixed, yc, c, mats, { collide: true });
    };
    let cur = a0;
    [...openings].sort((p, q) => p.a - q.a).forEach(o => {
      piece(cur, o.a, y0, y1); piece(o.a, o.b, y0, o.y0); piece(o.a, o.b, o.y1, y1); cur = o.b;
    });
    piece(cur, a1, y0, y1);
  }
  // box helper in wall space (a = along wall, d = across wall)
  const wbox = (axis, fixed, a, y, d, la, h, ld, mat, opt) => axis === 'x'
    ? block(la, h, ld, a, y, fixed + d, mat, opt)
    : block(ld, h, la, fixed + d, y, a, mat, opt);

  function windowUnit(axis, fixed, o) {
    const w = o.b - o.a, h = o.y1 - o.y0, c = (o.a + o.b) / 2, yc = (o.y0 + o.y1) / 2;
    [o.y0 + 0.04, o.y1 - 0.04].forEach(y => wbox(axis, fixed, c, y, 0, w, 0.08, 0.36, M.trim));
    [o.a + 0.04, o.b - 0.04, c].forEach(a => wbox(axis, fixed, a, yc, 0, 0.07, h, 0.34, M.trim));
    wbox(axis, fixed, c, yc, 0, w - 0.1, 0.05, 0.14, M.trim);
    wbox(axis, fixed, c, yc, 0, w, h, 0.03, M.glass, { collide: true });
    [-0.22, 0.22].forEach(d => wbox(axis, fixed, c, o.y0 - 0.05, d, w + 0.2, 0.09, 0.16, M.concrete));
  }

  function registerDoor(name, meshesRoot, apply, startOpen = false) {
    const door = { name, open: startOpen, t: startOpen ? 1 : 0, apply,
      toggle() { this.open = !this.open; } };
    doors.push(door);
    door.tag = obj => obj.traverse(o => { o.userData.interactive = 'door'; o.userData.door = door; });
    door.tag(meshesRoot);
    return door;
  }

  function swingDoor(name, axis, fixed, a, b, h, sign = 1) {
    const w = b - a, pivot = new THREE.Group(), base = axis === 'x' ? 0 : -Math.PI / 2;
    pivot.position.set(axis === 'x' ? a : fixed, 0, axis === 'x' ? fixed : a);
    pivot.rotation.y = base; root.add(pivot);
    rbox(w - 0.06, h - 0.08, 0.07, M.trim, w / 2, h / 2, 0, pivot, 0.015);
    add(new THREE.BoxGeometry(w * 0.45, 0.6, 0.09), M.glass, w / 2, h - 0.65, 0, pivot);
    rbox(w - 0.2, 0.28, 0.09, M.plate, w / 2, 0.22, 0, pivot, 0.01);
    [-0.09, 0.09].forEach(dz => rod([w - 0.3, 1.02, dz], [w - 0.12, 1.02, dz], 0.025, M.galv, pivot));
    // jambs
    [a - 0.03, b + 0.03].forEach(p => wbox(axis, fixed, p, h / 2, 0, 0.09, h, 0.38, M.darkSteel));
    wbox(axis, fixed, (a + b) / 2, h + 0.04, 0, w + 0.18, 0.09, 0.38, M.darkSteel);
    const box = new THREE.Box3();
    if (axis === 'x') box.set(new THREE.Vector3(a, 0, fixed - 0.1), new THREE.Vector3(b, h, fixed + 0.1));
    else box.set(new THREE.Vector3(fixed - 0.1, 0, a), new THREE.Vector3(fixed + 0.1, h, b));
    const live = box.clone(); colliders.push(live);
    registerDoor(name, pivot, t => {
      pivot.rotation.y = base + sign * t * 1.65;
      if (t > 0.25) live.makeEmpty(); else live.copy(box).applyMatrix4(root.matrixWorld);
    });
  }

  function overheadDoor(name, x0, x1, H, z, startOpen) {
    const w = x1 - x0, cx = (x0 + x1) / 2, g = new THREE.Group(); root.add(g);
    g.position.set(cx, 0, z - 0.24);
    const n = 6, ph = H / n, panels = [];
    for (let i = 0; i < n; i++) {
      const p = new THREE.Group(); g.add(p); panels.push(p);
      rbox(w + 0.1, ph - 0.02, 0.08, M.bay, 0, 0, 0, p, 0.015);
      rbox(w, 0.05, 0.04, M.trim, 0, 0, 0.055, p);
      if (i === 3) for (let k = -1.5; k <= 1.5; k++) rbox(0.8, 0.36, 0.1, M.cabGlass, k * 1.15, 0, 0, p);
    }
    // tracks, jambs, header drum, bollards
    [-1, 1].forEach(s => {
      block(0.1, H, 0.12, cx + s * (w / 2 + 0.1), H / 2, z - 0.32, M.galv);
      block(0.08, 0.08, H, cx + s * (w / 2 + 0.1), H + 0.15, z - 0.3 - H / 2, M.galv);
      block(0.16, H + 0.1, 0.1, cx + s * (w / 2 + 0.06), H / 2, z + 0.19, M.darkSteel);
      const bx = cx + s * (w / 2 + 0.35);
      cyl(0.11, 0.11, 1.1, M.yellow, bx, 0.55, z + 0.55);
      add(new THREE.SphereGeometry(0.11, 12, 8), M.yellow, bx, 1.1, z + 0.55);
      collider(bx - 0.11, 0, z + 0.44, bx + 0.11, 1.2, z + 0.66);
    });
    block(w + 0.4, 0.14, 0.14, cx, H + 0.08, z + 0.2, M.darkSteel);
    const closed = new THREE.Box3(new THREE.Vector3(x0, 0, z - 0.34), new THREE.Vector3(x1, H, z - 0.14));
    const live = closed.clone(); colliders.push(live);
    const door = registerDoor(name, g, t => {
      panels.forEach((p, i) => {
        const s = (i + 0.5) * ph + t * H;
        if (s <= H) { p.position.set(0, s, 0); p.rotation.x = 0; }
        else { p.position.set(0, H + 0.1, -(s - H)); p.rotation.x = -Math.PI / 2; }
      });
      live.copy(closed); live.min.y = t * H; live.applyMatrix4(root.matrixWorld);
    }, startOpen);
    // wall push-button station (lets you close an open door)
    const btn = new THREE.Group(); root.add(btn);
    btn.position.set(x1 + 0.45, 1.35, z - 0.2);
    rbox(0.22, 0.36, 0.1, M.darkSteel, 0, 0, 0, btn);
    [[0.08, M.green], [-0.08, M.red]].forEach(([y, m]) => rbox(0.09, 0.09, 0.06, m, 0, y, -0.06, btn));
    door.tag(btn);
  }

  /* ── pickable props (origin = base) ── */
  function pickable(g, x, y, z, name) {
    g.position.set(x, y, z); g.name = name; g.userData.pickable = true;
    g.traverse(o => { if (o !== g) o.userData.pickableRoot = g; });
    root.add(g); pickables.push(g); return g;
  }
  function cone(x, z, y = 0) {
    const g = new THREE.Group();
    rbox(0.42, 0.05, 0.42, M.rubber, 0, 0.025, 0, g);
    cyl(0.035, 0.16, 0.66, M.cone, 0, 0.38, 0, g);
    cyl(0.078, 0.104, 0.12, M.reflective, 0, 0.42, 0, g);
    return pickable(g, x, y, z, 'cone');
  }
  function barrel(x, z, mat = M.blue, y = 0) {
    const g = new THREE.Group();
    cyl(0.3, 0.3, 0.9, mat, 0, 0.45, 0, g, 20);
    [0.03, 0.3, 0.6, 0.87].forEach(h => add(new THREE.TorusGeometry(0.303, 0.018, 6, 24), M.darkSteel, 0, h, 0, g).rotation.x = Math.PI / 2);
    cyl(0.05, 0.05, 0.04, M.galv, 0.14, 0.92, 0, g);
    return pickable(g, x, y, z, 'barrel');
  }
  function crate(x, z, y = 0, s = 0.6) {
    const g = new THREE.Group();
    rbox(s, s, s, M.wood, 0, s / 2, 0, g, 0.015);
    [0.04, s - 0.04].forEach(h => rbox(s + 0.04, 0.07, s + 0.04, M.wood, 0, h, 0, g, 0.01));
    return pickable(g, x, y, z, 'crate');
  }
  function extinguisher(x, z, y = 0) {
    const g = new THREE.Group();
    cyl(0.09, 0.09, 0.45, M.red, 0, 0.23, 0, g);
    add(new THREE.SphereGeometry(0.09, 12, 8), M.red, 0, 0.45, 0, g);
    cyl(0.025, 0.03, 0.1, M.darkSteel, 0, 0.56, 0, g);
    rod([0, 0.6, 0], [0.14, 0.62, 0], 0.012, M.black, g);
    rod([0.03, 0.58, 0], [0.12, 0.25, 0], 0.014, M.black, g);
    return pickable(g, x, y, z, 'extinguisher');
  }
  function chair(x, z, y = 0, rot = 0) {
    const g = new THREE.Group();
    rbox(0.5, 0.09, 0.5, M.black, 0, 0.48, 0, g, 0.04);
    rbox(0.46, 0.55, 0.08, M.black, 0, 0.84, -0.23, g, 0.04);
    cyl(0.035, 0.035, 0.4, M.galv, 0, 0.26, 0, g);
    for (let i = 0; i < 5; i++) {
      const a = i * Math.PI * 0.4, p = [Math.cos(a) * 0.3, 0.06, Math.sin(a) * 0.3];
      rod([0, 0.1, 0], p, 0.025, M.darkSteel, g);
      add(new THREE.SphereGeometry(0.04, 8, 6), M.rubber, p[0], 0.04, p[2], g);
    }
    g.rotation.y = rot; return pickable(g, x, y, z, 'chair');
  }
  function toolbox(x, z, y = 0) {
    const g = new THREE.Group();
    rbox(0.55, 0.22, 0.25, M.red, 0, 0.11, 0, g, 0.03);
    rbox(0.57, 0.04, 0.27, M.darkSteel, 0, 0.22, 0, g);
    rod([-0.14, 0.32, 0], [0.14, 0.32, 0], 0.016, M.black, g);
    [-0.14, 0.14].forEach(px => rod([px, 0.23, 0], [px, 0.32, 0], 0.012, M.black, g));
    return pickable(g, x, y, z, 'toolbox');
  }
  function shovel(x, z, y = 0) {
    const g = new THREE.Group();
    rbox(0.28, 0.36, 0.04, M.steel, 0, 0.18, 0, g);
    rod([0, 0.34, 0], [0, 1.4, 0], 0.022, M.wood, g);
    rod([-0.1, 1.4, 0], [0.1, 1.4, 0], 0.022, M.wood, g);
    return pickable(g, x, y, z, 'shovel');
  }
  function looseTire(x, z, y = 0) {
    const g = new THREE.Group();
    const t = add(new THREE.TorusGeometry(0.42, 0.17, 12, 28), M.rubber, 0, 0.17, 0, g); t.rotation.x = Math.PI / 2;
    cyl(0.24, 0.24, 0.18, M.steel, 0, 0.17, 0, g);
    return pickable(g, x, y, z, 'tire');
  }

  /* ── vehicles ── */
  function wheel(g, x, z, r = 0.58, w = 0.45) {
    const h = new THREE.Group(); h.position.set(x, r, z); h.rotation.z = Math.PI / 2; g.add(h);
    cyl(r - 0.06, r - 0.06, w, M.rubber, 0, 0, 0, h, 24);
    [-w / 2 + 0.07, w / 2 - 0.07].forEach(o => add(new THREE.TorusGeometry(r - 0.09, 0.09, 8, 28), M.rubber, 0, o, 0, h).rotation.x = Math.PI / 2);
    cyl(r * 0.52, r * 0.52, w + 0.04, M.galv, 0, 0, 0, h, 16);
    cyl(r * 0.2, r * 0.2, w + 0.14, M.darkSteel, 0, 0, 0, h, 8);
    for (let i = 0; i < 6; i++) cyl(0.03, 0.03, w + 0.1, M.steel, Math.cos(i * 1.047) * r * 0.34, 0, Math.sin(i * 1.047) * r * 0.34, h, 6);
  }
  function beaconLamp(g, x, y, z) {
    cyl(0.11, 0.13, 0.05, M.darkSteel, x, y, z, g);
    beacons.push(cyl(0.08, 0.09, 0.13, M.beacon.clone(), x, y + 0.09, z, g));
  }
  function truck(x, z, rot, paint = M.yellow, { plow = false, spreader = false, load = null, collide = true } = {}) {
    const g = new THREE.Group(); root.add(g);
    [-0.55, 0.55].forEach(s => rbox(0.18, 0.28, 7.6, M.darkSteel, s, 0.95, -0.1, g));
    [3.0, -1.5, -2.85].forEach((wz, i) => {
      [-1.08, 1.08].forEach(s => wheel(g, s, wz));
      rod([-1, 0.58, wz], [1, 0.58, wz], 0.09, M.darkSteel, g);
      if (i === 0) [-1.08, 1.08].forEach(s => rbox(0.55, 0.14, 1.45, paint, s, 1.3, wz, g));
    });
    rbox(1.7, 0.95, 1.55, paint, 0, 1.6, 3.15, g, 0.22);                 // hood
    rbox(1.2, 0.7, 0.08, M.darkSteel, 0, 1.55, 3.94, g);                 // grille
    for (let i = 0; i < 5; i++) rbox(1.1, 0.035, 0.05, M.galv, 0, 1.3 + i * 0.12, 3.99, g);
    rbox(2.55, 0.32, 0.3, M.darkSteel, 0, 0.95, 4.05, g);                // bumper
    [-0.88, 0.88].forEach(s => {
      rbox(0.26, 0.2, 0.12, M.lampOut, s, 1.55, 3.9, g);
      rbox(0.22, 0.14, 0.06, M.red, s * 1.2, 1.05, -4.05, g);
    });
    rbox(2.4, 0.9, 1.7, paint, 0, 1.6, 1.55, g, 0.1);                    // cab lower
    rbox(2.3, 0.95, 1.5, paint, 0, 2.5, 1.5, g, 0.2);                    // cab upper
    rbox(2.0, 0.62, 0.05, M.cabGlass, 0, 2.55, 2.27, g);                 // windscreen
    rbox(0.05, 0.8, 0.02, paint, 0, 2.55, 2.31, g);
    [-1, 1].forEach(s => {
      rbox(0.05, 0.6, 1.0, M.cabGlass, s * 1.16, 2.52, 1.6, g);
      rbox(0.03, 1.55, 0.025, M.black, s * 1.21, 1.95, 1.0, g);
      rbox(0.05, 0.05, 0.22, M.galv, s * 1.23, 1.95, 1.25, g);
      rod([s * 1.2, 2.2, 2.2], [s * 1.5, 2.4, 2.35], 0.025, M.darkSteel, g);
      rbox(0.09, 0.42, 0.2, M.darkSteel, s * 1.52, 2.4, 2.35, g);
      rbox(0.42, 0.08, 0.8, M.plate, s * 1.15, 0.82, 1.55, g);
    });
    rod([0.9, 1.1, 0.62], [0.9, 3.5, 0.62], 0.09, M.darkSteel, g);       // exhaust
    cyl(0.36, 0.36, 1.1, M.galv, -0.95, 0.95, 0.35, g).rotation.x = Math.PI / 2; // fuel tank
    beaconLamp(g, -0.6, 3.0, 1.5); beaconLamp(g, 0.6, 3.0, 1.5);
    // dump body
    const bed = new THREE.Group(); bed.position.set(0, 1.25, -1.75); g.add(bed);
    rbox(2.5, 0.14, 4.5, M.darkSteel, 0, 0.07, 0, bed);
    [-1.23, 1.23].forEach(s => {
      rbox(0.1, 1.15, 4.5, paint, s, 0.65, 0, bed);
      rbox(0.18, 0.12, 4.6, paint, s, 1.25, 0, bed);
      for (let k = -1.8; k <= 1.8; k += 0.9) rbox(0.08, 1.05, 0.14, paint, s * 1.06, 0.65, k, bed);
    });
    rbox(2.5, 1.45, 0.12, paint, 0, 0.8, 2.25, bed);
    rbox(2.5, 0.1, 0.55, paint, 0, 1.55, 2.5, bed);
    rbox(2.5, 1.1, 0.1, paint, 0, 0.62, -2.25, bed);
    if (load) {
      const pile = add(new THREE.ConeGeometry(1.15, 0.75, 24, 3), load, 0, 0.9, 0, bed);
      pile.scale.z = 1.8;
    }
    if (spreader) {
      cyl(0.28, 0.12, 0.35, M.darkSteel, 0, 0.9, -4.3, g);
      cyl(0.35, 0.35, 0.04, M.steel, 0, 0.68, -4.3, g);
    }
    if (plow) {
      const blade = add(new THREE.CylinderGeometry(1, 1, 3.6, 24, 1, true, Math.PI - 0.8, 1.6),
        paint.clone(), 0, 0.82, 5.65, g);
      blade.material.side = THREE.DoubleSide; blade.rotation.z = Math.PI / 2;
      rbox(3.6, 0.1, 0.1, M.darkSteel, 0, 0.13, 4.96, g);
      [-0.7, 0.7].forEach(s => rod([s, 1, 4.1], [s, 0.7, 4.7], 0.08, M.darkSteel, g));
      [-1.6, 1.6].forEach(s => rod([s, 1.4, 4.9], [s, 2.3, 4.85], 0.02, M.orange, g));
    }
    g.position.set(x, 0, z); g.rotation.y = rot;
    if (collide) objectCollider(g);
    return g;
  }
  function loader(x, z, rot) {
    const g = new THREE.Group(); root.add(g);
    [-1.15, 1.15].forEach(s => [1.4, -1.4].forEach(wz => wheel(g, s, wz, 0.82, 0.6)));
    rbox(1.7, 0.65, 3.8, M.yellow, 0, 1.15, 0, g, 0.12);
    rbox(1.8, 1.0, 1.5, M.yellow, 0, 1.95, -1.45, g, 0.25);
    for (let i = 0; i < 6; i++) rbox(1.3, 0.04, 0.04, M.black, 0, 1.65 + i * 0.12, -2.22, g);
    rbox(1.55, 1.4, 1.35, M.cabGlass, 0, 2.6, -0.1, g, 0.08);
    [-0.78, 0.78].forEach(s => [-0.77, 0.57].forEach(pz => rbox(0.09, 1.5, 0.09, M.darkSteel, s, 2.6, pz, g)));
    rbox(1.75, 0.16, 1.6, M.yellow, 0, 3.4, -0.1, g);
    beaconLamp(g, 0, 3.5, -0.1);
    [-0.72, 0.72].forEach(s => {
      rod([s, 1.75, 0.5], [s, 0.75, 3.0], 0.13, M.yellow, g);
      rod([s * 0.6, 1.1, 0.9], [s * 0.8, 1.15, 2.1], 0.06, M.galv, g);
    });
    rbox(2.8, 0.12, 1.1, M.darkSteel, 0, 0.14, 3.45, g);
    rbox(2.8, 0.9, 0.12, M.yellow, 0, 0.55, 2.95, g);
    [-1.38, 1.38].forEach(s => rbox(0.1, 0.7, 1.05, M.yellow, s, 0.45, 3.45, g));
    for (let i = -3; i <= 3; i++) rbox(0.1, 0.07, 0.24, M.steel, i * 0.4, 0.12, 4.1, g);
    g.position.set(x, 0, z); g.rotation.y = rot; objectCollider(g);
  }

  /* ── ground ── */
  if (includeSurroundings) block(128, 0.1, 108, 0, -0.08, 0, M.grass, { walk: true, tile: 8 });
  block(92, 0.1, 72, 0, -0.04, 0, M.yard, { walk: true, tile: 14 });

  /* ═════════ 3. MAIN GARAGE (36 × 18 m) ═════════ */
  const GX = 16, GZ = -12, EAVE = 6.5, RIDGE = 8.7;
  const X0 = GX - 18, X1 = GX + 18, Z0 = GZ - 9, Z1 = GZ + 9, PX = GX + 10, MEZ = 3.2;
  block(36, 0.12, 18, GX, -0.01, GZ, M.concrete, { walk: true, tile: 4 });
  block(30, 0.05, 6, GX - 3, 0.005, Z1 + 3, M.concrete, { walk: true, tile: 4 });

  // Front wall: 4 bays + office door + windows
  const bays = [-17.2, -10.2, -3.2, 3.8].map(a => ({ a: GX + a, b: GX + a + 5.4, y0: 0, y1: 4.8 }));
  const officeDoor = { a: GX + 13.2, b: GX + 14.4, y0: 0, y1: 2.3 };
  const fw = { a: GX + 15.2, b: GX + 17.0, y0: 0.95, y1: 2.3 };
  wall('x', Z1, X0, X1, 0, MEZ, [...bays.map(b => ({ ...b, y1: MEZ })), officeDoor, fw], 1, M.siding);
  const upF = [{ a: GX + 11.2, b: GX + 13, y0: 4.1, y1: 5.3 }, { a: GX + 15, b: GX + 16.8, y0: 4.1, y1: 5.3 }];
  wall('x', Z1, X0, X1, MEZ, EAVE, [...bays.map(b => ({ ...b, y0: MEZ })), ...upF], 1, M.siding);
  [fw, ...upF].forEach(o => windowUnit('x', Z1, o));
  bays.forEach((b, i) => overheadDoor(`bay${i + 1}`, b.a, b.b, 4.8, Z1, i !== 3));
  swingDoor('officeFront', 'x', Z1, officeDoor.a, officeDoor.b, 2.3, 1);

  // Back wall with high windows + rear exit
  const rear = [-14, -8, -2].map(a => ({ a: GX + a, b: GX + a + 2.2, y0: 3.7, y1: 4.9 }));
  const rearDoor = { a: GX - 16.5, b: GX - 15.3, y0: 0, y1: 2.3 };
  wall('x', Z0, X0, X1, 0, MEZ, [rearDoor], -1, M.siding);
  wall('x', Z0, X0, X1, MEZ, EAVE, rear, -1, M.siding);
  rear.forEach(o => windowUnit('x', Z0, o));
  swingDoor('rearExit', 'x', Z0, rearDoor.a, rearDoor.b, 2.3, 1);
  // Gable side walls
  wall('z', X0, Z0 + 0.15, Z1 - 0.15, 0, EAVE, [], -1, M.siding);
  const sideDoor = { a: GZ + 4, b: GZ + 5.2, y0: 0, y1: 2.3 };
  const sideLow = [{ a: GZ - 5.5, b: GZ - 3.5, y0: 1, y1: 2.3 }, { a: GZ - 0.5, b: GZ + 1.5, y0: 1, y1: 2.3 }];
  const sideUp = sideLow.map(o => ({ ...o, y0: 4.1, y1: 5.3 }));
  wall('z', X1, Z0 + 0.15, Z1 - 0.15, 0, MEZ, [...sideLow, sideDoor], 1, M.siding);
  wall('z', X1, Z0 + 0.15, Z1 - 0.15, MEZ, EAVE, sideUp, 1, M.siding);
  [...sideLow, ...sideUp].forEach(o => windowUnit('z', X1, o));
  swingDoor('officeSide', 'z', X1, sideDoor.a, sideDoor.b, 2.3, -1);

  // Base trim, corner trim, gutters, downspouts
  [X0, X1].forEach(x => [Z0, Z1].forEach(z => block(0.42, EAVE, 0.42, x, EAVE / 2, z, M.trim)));
  block(36.4, 0.4, 0.08, GX, 0.2, Z0 - 0.18, M.concrete);
  block(0.08, 0.4, 18.4, X0 - 0.18, 0.2, GZ, M.concrete);
  [Z0 - 0.55, Z1 + 0.55].forEach(z => block(37.2, 0.18, 0.2, GX, EAVE - 0.08, z, M.trim));
  [X0 + 0.4, X1 - 0.4].forEach(x => [[Z0, -1], [Z1, 1]].forEach(([z, s]) => {
    rod([x, EAVE - 0.1, z + s * 0.55], [x, EAVE - 0.6, z + s * 0.24], 0.07, M.trim);
    rod([x, EAVE - 0.6, z + s * 0.24], [x, 0.25, z + s * 0.24], 0.07, M.trim);
    rod([x, 0.25, z + s * 0.24], [x, 0.1, z + s * 0.6], 0.07, M.trim);
  }));

  // Gable triangles
  [X0 - 0.15, X1 - 0.15].forEach(x => {
    const s = new THREE.Shape([new THREE.Vector2(-9.15, 0), new THREE.Vector2(9.15, 0), new THREE.Vector2(0, RIDGE - EAVE)]);
    const geo = new THREE.ExtrudeGeometry(s, { depth: 0.3, bevelEnabled: false });
    const uv = geo.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / 3, uv.getY(i) / 3);
    add(geo, M.siding, x, EAVE, GZ).rotation.y = Math.PI / 2;
  });

  // Roof slopes with standing seams and skylights
  const slope = Math.atan2(RIDGE - EAVE, 9), sl = Math.hypot(9.7, 9.7 * Math.tan(slope));
  [-1, 1].forEach(s => {
    const r = new THREE.Group(); root.add(r);
    r.position.set(GX, (EAVE + RIDGE) / 2 - 0.35 * Math.tan(slope) + 0.1, GZ + s * 4.85);
    r.rotation.x = s * slope;
    const geo = new THREE.BoxGeometry(37, 0.14, sl);
    const uv = geo.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 12, uv.getY(i) * 3);
    add(geo, [M.trim, M.trim, M.roof, M.liner, M.trim, M.trim], 0, 0, 0, r);
    for (let x = -18.4; x <= 18.4; x += 0.92) rbox(0.05, 0.07, sl, M.roof, x, 0.1, 0, r, 0.01);
    [-11, 0, 11].forEach(x => rbox(1.6, 0.05, 3, M.glass, x + 0.46, 0.17, 0, r));
    [-18.5, 18.5].forEach(x => rbox(0.14, 0.24, sl, M.trim, x, 0.02, 0, r));
  });
  rbox(37.1, 0.14, 0.7, M.galv, GX, RIDGE + 0.2, GZ, root, 0.05);
  [-12, -4, 4, 12].forEach(x => {                           // ridge vents
    cyl(0.32, 0.36, 0.55, M.galv, GX + x, RIDGE + 0.5, GZ);
    cyl(0.52, 0.52, 0.12, M.galv, GX + x, RIDGE + 0.86, GZ);
    cyl(0.05, 0.5, 0.2, M.galv, GX + x, RIDGE + 1.0, GZ);
  });
  rod([GX + 15, 7, GZ - 4], [GX + 15, 9.6, GZ - 4], 0.15, M.darkSteel);
  cyl(0.28, 0.28, 0.1, M.darkSteel, GX + 15, 9.7, GZ - 4);
  rbox(1.6, 0.9, 1.0, M.galv, X1 + 0.75, 0.5, Z0 + 2.5);    // HVAC condenser
  cyl(0.36, 0.36, 0.05, M.black, X1 + 0.75, 0.97, Z0 + 2.5);
  collider(X1, 0, Z0 + 2, X1 + 1.55, 1, Z0 + 3);
  rbox(0.5, 0.7, 0.18, M.galv, X1 + 0.24, 1.4, Z0 + 5);     // electric meter + conduit
  rod([X1 + 0.22, 1.75, Z0 + 5], [X1 + 0.22, EAVE, Z0 + 5], 0.04, M.galv);

  // Steel frame: columns, trusses, purlins
  [-18, -10.9, -3.9, 3.1, 10, 18].forEach(lx => {
    const x = GX + THREE.MathUtils.clamp(lx, -17.7, 17.7);
    rod([x, EAVE - 0.2, Z0 + 0.3], [x, EAVE - 0.2, Z1 - 0.3], 0.08, M.red);
    [-1, 1].forEach(s => rod([x, EAVE - 0.1, GZ + s * 8.8], [x, RIDGE - 0.2, GZ], 0.09, M.red));
    for (let k = -6; k <= 6; k += 3) rod([x, EAVE - 0.2, GZ + k], [x, RIDGE - 0.25 - Math.abs(k) * 0.245, GZ + k], 0.045, M.red);
  });
  [-6, -3, 0, 3, 6].forEach(k => {
    const y = RIDGE - 0.12 - Math.abs(k) * 0.245;
    rod([X0 + 0.2, y, GZ + k], [X1 - 0.2, y, GZ + k], 0.045, M.galv);
  });

  // Partition, office ceiling / mezzanine
  const inDoor = { a: GZ + 1, b: GZ + 2.2, y0: 0, y1: 2.3 };
  const inWin = { a: GZ + 3.5, b: GZ + 6.5, y0: 1.1, y1: 2.3 };
  wall('z', PX, Z0 + 0.15, Z1 - 0.15, 0, MEZ - 0.2, [inDoor, inWin], -1, M.liner, M.liner, 0.2);
  windowUnit('z', PX, inWin);
  swingDoor('officeInner', 'z', PX, inDoor.a, inDoor.b, 2.3, 1);
  block(8, 0.2, 17.7, GX + 14, MEZ - 0.1, GZ, M.wood, { walk: true, collide: true });
  // (collider top = floor height, so it never blocks someone standing on it)

  // Stairs along back wall (walkable)
  const steps = 16, run = 6.7 / steps, rise = MEZ / steps, SX = PX - 6.7, SZ = Z0 + 0.15;
  for (let i = 0; i < steps; i++) {
    const x = SX + run * (i + 0.5), top = rise * (i + 1);
    block(run + 0.03, 0.08, 2.1, x, top - 0.04, SZ + 1.05, M.plate, { walk: true, tile: 1 });
    block(0.04, rise, 2.1, x - run / 2, top - rise / 2, SZ + 1.05, M.darkSteel);
    collider(x - run / 2, 0, SZ + 2.1, x + run / 2, top + 1.05, SZ + 2.2);
    if (i % 3 === 0) rod([x, top, SZ + 2.15], [x, top + 1.05, SZ + 2.15], 0.03, M.yellow);
  }
  [SZ + 0.04, SZ + 2.12].forEach(z => rod([SX, 0, z], [PX, MEZ - 0.08, z], 0.09, M.darkSteel));
  rod([SX, 1.15, SZ + 2.15], [PX, MEZ + 1.05, SZ + 2.15], 0.04, M.yellow);
  // Mezzanine guard rail (gap at stair head)
  const railZ0 = SZ + 2.15, railZ1 = Z1 - 0.2;
  [0.55, 1.08].forEach(h => rod([PX, MEZ + h, railZ0], [PX, MEZ + h, railZ1], 0.035, M.yellow));
  for (let z = railZ0; z <= railZ1; z += 1.5) rod([PX, MEZ, z], [PX, MEZ + 1.08, z], 0.035, M.yellow);
  block(0.04, 0.14, railZ1 - railZ0, PX, MEZ + 0.07, (railZ0 + railZ1) / 2, M.yellow);
  collider(PX - 0.06, MEZ, railZ0, PX + 0.06, MEZ + 1.15, railZ1);

  /* ── shop interior ── */
  [-10.9, -3.9, 3.1].forEach(x => [-5.5, 7.5].forEach(z => block(0.1, 0.01, 2.5, GX + x, 0.056, GZ + z, M.yellow)));
  [-14.5, -7.5, -0.5, 6.5].forEach(x => {                 // trench drains
    block(0.4, 0.015, 7, GX + x, 0.058, GZ + 1, M.darkSteel);
    for (let z = -2.4; z <= 4.4; z += 0.25) block(0.36, 0.012, 0.05, GX + x, 0.07, GZ + z, M.galv);
  });
  truck(GX - 14.3, GZ, 0, M.orange, { plow: true });
  // two-post lift
  [-2, 2].forEach(s => {
    const x = GX - 0.5 + s;
    block(0.35, 3.8, 0.45, x, 1.9, GZ, M.blue, { collide: true, tile: 1 });
    block(0.8, 0.06, 0.9, x, 0.08, GZ, M.darkSteel);
    rod([x, 1.0, GZ], [x - s * 0.7, 1.0, GZ + 1.2], 0.07, M.darkSteel);
    rod([x, 1.0, GZ], [x - s * 0.7, 1.0, GZ - 1.2], 0.07, M.darkSteel);
  });
  rod([GX - 2.5, 3.85, GZ], [GX + 1.5, 3.85, GZ], 0.07, M.blue);
  // workbench + pegboard with tools
  const bz = Z0 + 0.65;
  block(8, 0.1, 0.9, GX - 7, 0.95, bz, M.wood, { tile: 1.5 });
  collider(GX - 11, 0, bz - 0.45, GX - 3, 1, bz + 0.45);
  for (let x = -10.8; x <= -3.2; x += 1.9) [-0.35, 0.35].forEach(d => block(0.08, 0.9, 0.08, GX + x, 0.45, bz + d, M.darkSteel));
  block(8, 0.04, 0.8, GX - 7, 0.32, bz, M.steel);
  block(7.6, 1.3, 0.05, GX - 7, 1.85, Z0 + 0.19, M.wood);
  for (let i = 0; i < 26; i++) {
    const x = GX - 10.6 + i * 0.29, len = 0.22 + rand() * 0.4, y = 2.25;
    rod([x, y, Z0 + 0.25], [x, y - len, Z0 + 0.25], 0.02, M.steel);
    add(new THREE.TorusGeometry(0.05, 0.018, 6, 12, i % 2 ? Math.PI * 1.5 : Math.PI * 2), M.steel, x, y - len - 0.04, Z0 + 0.25);
  }
  rbox(0.35, 0.22, 0.3, M.blue, GX - 3.6, 1.11, bz);        // vise
  rod([GX - 3.9, 1.18, bz + 0.2], [GX - 3.3, 1.18, bz + 0.2], 0.02, M.galv);
  toolbox(GX - 9, bz, 1.0); toolbox(GX - 6, bz, 1.0);
  // rolling tool chests, compressor, welder
  [-10.9, -3.9].forEach(x => {
    rbox(1.1, 1.3, 0.55, M.red, GX + x, 0.77, GZ - 7);
    for (let i = 0; i < 6; i++) rbox(0.9, 0.03, 0.03, M.galv, GX + x, 0.35 + i * 0.19, GZ - 6.71);
    [-0.45, 0.45].forEach(s => cyl(0.07, 0.07, 0.06, M.rubber, GX + x + s, 0.13, GZ - 6.8).rotation.z = Math.PI / 2);
    collider(GX + x - 0.55, 0, GZ - 7.3, GX + x + 0.55, 1.45, GZ - 6.72);
  });
  cyl(0.4, 0.4, 1.6, M.blue, GX + 1.2, 0.65, Z0 + 0.8).rotation.z = Math.PI / 2;
  rbox(0.6, 0.45, 0.45, M.darkSteel, GX + 1.2, 1.28, Z0 + 0.8);
  add(new THREE.TorusGeometry(0.22, 0.03, 8, 20), M.galv, GX + 1.65, 1.3, Z0 + 1.05);
  collider(GX + 0.4, 0, Z0 + 0.3, GX + 2, 1.55, Z0 + 1.25);
  rbox(0.6, 0.55, 0.8, M.red, GX + 2.8, 0.45, Z0 + 1);
  [-0.15, 0.15].forEach(s => cyl(0.12, 0.12, 1.4, s < 0 ? M.green : M.red, GX + 2.8 + s, 0.75, Z0 + 0.45));
  collider(GX + 2.45, 0, Z0 + 0.25, GX + 3.15, 1.45, Z0 + 1.4);
  // tyre rack on left wall
  [0.6, 1.9].forEach(y => {
    [-0.3, 0.3].forEach(d => rod([X0 + 0.65 + d, y - 0.45, GZ - 6], [X0 + 0.65 + d, y - 0.45, GZ + 1], 0.04, M.darkSteel));
    for (let z = -5.5; z <= 0.6; z += 0.55) {
      const t = add(new THREE.TorusGeometry(0.4, 0.16, 10, 24), M.rubber, X0 + 0.65, y, GZ + z);
      t.scale.z = 1.5;
    }
  });
  [-6.1, -2.5, 1.1].forEach(z => rod([X0 + 0.95, 0, GZ + z], [X0 + 0.95, 2.4, GZ + z], 0.05, M.darkSteel));
  collider(X0 + 0.15, 0, GZ - 6.1, X0 + 1.2, 2.5, GZ + 1.1);
  barrel(X0 + 0.7, GZ + 2.6); barrel(X0 + 0.7, GZ + 3.4, M.red); barrel(X0 + 0.7, GZ + 4.2);
  extinguisher(X0 + 0.4, GZ + 6); extinguisher(PX - 0.35, GZ + 3);
  looseTire(GX - 2.5, GZ + 3); cone(GX + 2, GZ + 4); cone(GX + 2.6, GZ + 4.5);
  crate(GX + 6, GZ + 5); crate(GX + 6.7, GZ + 5.1); crate(GX + 6.3, GZ + 5, 0.6);
  shovel(PX - 0.3, GZ + 4.2); shovel(PX - 0.3, GZ + 4.7);

  /* ── office (ground) ── */
  function desk(x, z, y, face) {
    rbox(1.8, 0.07, 0.85, M.wood, x, y + 0.76, z, root, 0.02);
    [-0.82, 0.82].forEach(s => rbox(0.08, 0.73, 0.78, M.darkSteel, x + s, y + 0.37, z));
    [-0.4, 0.4].forEach(s => {
      rbox(0.62, 0.38, 0.04, M.black, x + s, y + 1.14, z - face * 0.22);
      add(new THREE.PlaneGeometry(0.56, 0.32), M.screen, x + s, y + 1.14, z - face * (0.22 - 0.023)).rotation.y = face > 0 ? 0 : Math.PI;
      rod([x + s, y + 0.8, z - face * 0.24], [x + s, y + 0.96, z - face * 0.24], 0.025, M.darkSteel);
    });
    rbox(0.5, 0.025, 0.18, M.black, x, y + 0.81, z + face * 0.14);
    collider(x - 0.9, y, z - 0.43, x + 0.9, y + 0.8, z + 0.43);
    chair(x, z + face * 0.85, y, face > 0 ? Math.PI : 0);
  }
  desk(GX + 15.5, GZ + 5.5, 0.05, -1);
  desk(GX + 15.5, GZ - 2, 0.05, 1);
  for (let i = 0; i < 4; i++) {                              // filing cabinets
    const x = GX + 10.6 + i * 0.62;
    rbox(0.58, 1.35, 0.6, M.steel, x, 0.72, Z0 + 0.48);
    [0.35, 0.78, 1.2].forEach(y => rbox(0.24, 0.035, 0.04, M.galv, x, y, Z0 + 0.8));
  }
  collider(GX + 10.3, 0, Z0 + 0.15, GX + 12.8, 1.4, Z0 + 0.8);
  add(new THREE.PlaneGeometry(3, 1.6), textMaterial(['SNOW ROUTES', 'A: NORTH   B: EAST', 'C: SOUTH   D: WEST'], 768, 410, '#f4f4ef', '#1d4568'), GX + 15.5, 1.9, Z0 + 0.17);
  rbox(1.4, 0.9, 0.6, M.wood, GX + 11.2, 0.5, GZ - 4);       // radio dispatch table
  rbox(0.6, 0.25, 0.35, M.darkSteel, GX + 11.2, 1.08, GZ - 4);
  rbox(0.25, 0.08, 0.02, M.screen, GX + 11.2, 1.1, GZ - 3.81);
  rod([GX + 11.4, 1.2, GZ - 4], [GX + 11.4, 1.8, GZ - 4], 0.01, M.black);
  collider(GX + 10.5, 0, GZ - 4.3, GX + 11.9, 1.2, GZ - 3.7);
  cyl(0.18, 0.18, 1.0, M.truckWhite, X1 - 0.5, 0.55, GZ + 7.8); // water cooler
  cyl(0.15, 0.15, 0.4, M.glass, X1 - 0.5, 1.25, GZ + 7.8);
  extinguisher(X1 - 0.4, GZ + 3.2);

  /* ── mezzanine: parts racks, lockers, break table ── */
  function rack(x, z, y) {
    [-1.2, 1.2].forEach(a => [-0.35, 0.35].forEach(d => rod([x + a, y, z + d], [x + a, y + 2.2, z + d], 0.035, M.blue)));
    [0.25, 0.95, 1.65].forEach(h => {
      rbox(2.5, 0.06, 0.75, M.orange, x, y + h, z);
      for (let k = -0.85; k <= 0.9; k += 0.58) if (rand() > 0.2)
        rbox(0.45, 0.25 + rand() * 0.25, 0.5, rand() > 0.5 ? M.wood : M.steel, x + k, y + h + 0.2, z);
    });
    collider(x - 1.25, y, z - 0.4, x + 1.25, y + 2.2, z + 0.4);
  }
  rack(GX + 14.5, Z0 + 0.65, MEZ); rack(GX + 14.5, GZ - 4.2, MEZ);
  for (let i = 0; i < 8; i++) {
    const z = GZ - 1 + i * 0.52;
    rbox(0.5, 1.9, 0.5, M.blue, X1 - 0.42, MEZ + 0.95, z);
    for (let k = 0; k < 4; k++) rbox(0.02, 0.025, 0.3, M.black, X1 - 0.68, MEZ + 1.55 + k * 0.06, z);
    rbox(0.04, 0.12, 0.03, M.galv, X1 - 0.69, MEZ + 1, z + 0.14);
  }
  collider(X1 - 0.7, MEZ, GZ - 1.3, X1 - 0.15, MEZ + 1.9, GZ + 2.9);
  rbox(1.8, 0.07, 1.0, M.wood, GX + 13, MEZ + 0.76, GZ + 5.5);
  rod([GX + 13, MEZ, GZ + 5.5], [GX + 13, MEZ + 0.74, GZ + 5.5], 0.08, M.darkSteel);
  collider(GX + 12.1, MEZ, GZ + 5, GX + 13.9, MEZ + 0.8, GZ + 6);
  chair(GX + 13, GZ + 4.5, MEZ); chair(GX + 13, GZ + 6.5, MEZ, Math.PI);
  crate(GX + 11, Z0 + 2.8, MEZ); toolbox(GX + 13, GZ + 5.5, MEZ + 0.8);

  /* ═════════ 4. SALT DOME ═════════ */
  const DX = -25, DZ = -10, R = 13, TH = 0.72, sin = Math.sin(TH), cos = Math.cos(TH);
  const toW = (lx, lz) => [DX + lx * cos + lz * sin, DZ - lx * sin + lz * cos];
  const inMouth = (x, z) => x * sin + z * cos > 0 && Math.abs(x * cos - z * sin) < 4.3;
  const floor = cyl(R, R, 0.1, M.concrete, DX, 0.005, DZ, root, 64); walkables.push(floor);
  for (let i = 0; i < 72; i++) {                             // concrete ring wall
    const a = (i + 0.5) / 72 * Math.PI * 2, x = Math.sin(a) * R, z = Math.cos(a) * R;
    if (inMouth(x, z)) continue;
    rbox(1.16, 3, 0.55, M.concrete, DX + x, 1.5, DZ + z).rotation.y = a;
    rbox(1.18, 0.18, 0.75, M.concrete, DX + x, 3.02, DZ + z).rotation.y = a;
    if (i % 4 === 0) rbox(0.35, 2.9, 0.3, M.concrete, DX + Math.sin(a) * (R + 0.38), 1.45, DZ + Math.cos(a) * (R + 0.38)).rotation.y = a;
    segmentColliders(DX + x, DZ + z, DX + x, DZ + z, 0.9, 0, 3.1);
  }
  const roofR = y => 13.4 - 12.2 * Math.pow(Math.max(0, (y - 3) / 9.8), 1.12);
  const pos = [], uvs = [], NA = 144, NY = 28;
  for (let j = 0; j < NY; j++) for (let i = 0; i < NA; i++) {
    const a0 = i / NA * Math.PI * 2, a1 = (i + 1) / NA * Math.PI * 2;
    const y0 = 3.05 + j / NY * 9.75, y1 = 3.05 + (j + 1) / NY * 9.75;
    const am = (a0 + a1) / 2, rm = roofR((y0 + y1) / 2);
    if ((y0 + y1) / 2 < 7.5 && inMouth(Math.sin(am) * rm, Math.cos(am) * rm)) continue;
    const P = (a, y) => [Math.sin(a) * roofR(y), y, Math.cos(a) * roofR(y)];
    const U = (a, y) => [a / (Math.PI * 2) * 12, (y - 3) / 9.8 * 1.5];
    const q = [[a0, y0], [a1, y0], [a1, y1], [a0, y1]];
    [0, 1, 2, 0, 2, 3].forEach(k => { pos.push(...P(...q[k])); uvs.push(...U(...q[k])); });
  }
  const domeGeo = new THREE.BufferGeometry();
  domeGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  domeGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  domeGeo.computeVertexNormals();
  add(domeGeo, M.dome, DX, 0, DZ);
  const under = M.wood.clone(); under.side = THREE.BackSide;
  add(domeGeo, under, DX, 0, DZ);
  for (let i = 0; i < 24; i++) {                             // hip ribs inside and out
    const a = i / 24 * Math.PI * 2;
    for (let j = 0; j < 8; j++) {
      const y0 = 3.05 + j * 1.22, y1 = y0 + 1.22, r0 = roofR(y0), r1 = roofR(y1);
      if (y0 < 7.4 && inMouth(Math.sin(a) * r0, Math.cos(a) * r0)) continue;
      const P = (r, y, o) => [DX + Math.sin(a) * (r + o), y, DZ + Math.cos(a) * (r + o)];
      rod(P(r0, y0, 0.03), P(r1, y1, 0.03), 0.055, M.trim);
      rod(P(r0, y0, -0.18), P(r1, y1, -0.18), 0.09, M.wood);
    }
  }
  cyl(1.3, 1.45, 0.5, M.trim, DX, 12.9, DZ); cyl(0.15, 1.5, 0.7, M.darkSteel, DX, 13.5, DZ);
  // entry hood
  const hood = new THREE.Group(); hood.position.set(DX, 0, DZ); hood.rotation.y = TH; root.add(hood);
  [-4.4, 4.4].forEach(lx => {
    rbox(0.5, 7.4, 8.8, M.wood, lx, 3.7, 10.8, hood);
    rbox(0.7, 2.4, 8.9, M.concrete, lx, 1.2, 10.85, hood);
    rbox(0.35, 7.4, 0.3, M.trim, lx, 3.7, 15.25, hood);
    const [ax, az] = toW(lx, 6.4), [bx, bz2] = toW(lx, 15.25);
    segmentColliders(ax, az, bx, bz2, 0.7, 0, 7.4);
  });
  [-1, 1].forEach(s => {                                     // pitched hood roof
    const p = rbox(5.1, 0.22, 9.8, M.dome, s * 2.4, 7.95, 10.7, hood); p.rotation.z = -s * 0.22;
    rod([0, 8.55, 15.6], [s * 4.9, 7.45, 15.6], 0.13, M.trim, hood);
  });
  const gable = new THREE.Shape([new THREE.Vector2(-4.6, 0), new THREE.Vector2(4.6, 0), new THREE.Vector2(0, 1.05)]);
  add(new THREE.ExtrudeGeometry(gable, { depth: 0.2, bevelEnabled: false }), M.wood, 0, 7.4, 15.05, hood);
  rbox(9.2, 0.45, 0.4, M.trim, 0, 7.2, 15.15, hood);
  // piles
  function pile(x, z, r, h, mat) {
    const g = new THREE.ConeGeometry(r, h, 72, 20, true);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const vx = p.getX(i), vy = p.getY(i), vz = p.getZ(i);
      const a = Math.atan2(vx, vz), t = 0.5 - vy / h;
      const k = 1 + (noise(a / 6.2832 + 0.5, t, 9) - 0.5) * 0.22 + (noise(a / 6.2832 + 0.5, t, 36) - 0.5) * 0.07;
      p.setXYZ(i, vx * k, vy - (1 - t) * 0.12 * r / 6, vz * k);
    }
    g.computeVertexNormals();
    const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * r, uv.getY(i) * r / 3);
    add(g, mat, x, h / 2, z);
    const c = r * 0.55;
    collider(x - c, 0, z - c, x + c, h * 0.6, z + c);
    const rocks = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(0.09), mat, 180), d = new THREE.Object3D();
    for (let i = 0; i < 180; i++) {
      const a = rand() * 6.283, rr = r * (0.9 + rand() * 0.3);
      d.position.set(x + Math.cos(a) * rr, 0.05, z + Math.sin(a) * rr);
      d.rotation.set(rand() * 3, rand() * 3, 0); d.scale.setScalar(0.4 + rand()); d.updateMatrix();
      rocks.setMatrixAt(i, d.matrix);
    }
    rocks.receiveShadow = true; root.add(rocks);
  }
  { const [px, pz] = toW(0, -3); pile(px, pz, 8, 5.8, M.salt); }
  { const [px, pz] = toW(5.5, 17); pile(px, pz, 2.6, 1.5, M.sand); }
  { const [px, pz] = toW(-3.2, 13); shovel(px, pz, 0.06); }
  { const [px, pz] = toW(3.3, 14); cone(px, pz, 0.06); }

  /* ═════════ 5. WHITE OUTBUILDING (enterable) ═════════ */
  const sx0 = -40, sx1 = -30, sz0 = -33, sz1 = -26;
  block(10, 0.1, 7, -35, 0.01, -29.5, M.concrete, { walk: true });
  const sd = { a: -33.2, b: -32, y0: 0, y1: 2.3 }, swn = { a: -38.5, b: -36, y0: 1, y1: 2.3 };
  wall('x', sz1, sx0, sx1, 0, 3.6, [sd, swn], 1, M.white, M.liner, 0.22);
  wall('x', sz0, sx0, sx1, 0, 3.6, [], -1, M.white, M.liner, 0.22);
  wall('z', sx0, sz0, sz1, 0, 3.6, [], -1, M.white, M.liner, 0.22);
  wall('z', sx1, sz0, sz1, 0, 3.6, [], 1, M.white, M.liner, 0.22);
  windowUnit('x', sz1, swn);
  swingDoor('storeDoor', 'x', sz1, sd.a, sd.b, 2.3, 1);
  block(10.8, 0.2, 7.8, -35, 3.7, -29.5, M.roof);
  block(10.9, 0.16, 7.9, -35, 3.55, -29.5, M.trim);
  rbox(1.2, 0.5, 1, M.galv, -37, 4.05, -30);
  rack(-37, -32.3, 0.06); rack(-33.5, -32.3, 0.06);
  barrel(-39.2, -28, M.green, 0.06); crate(-31, -31, 0.06); extinguisher(-30.5, -26.5, 0.06);

  /* ═════════ 6. YARD: FLEET, PILES, PROPS ═════════ */
  // left front row
  truck(-35, 9, 1.15, M.truckDark, { load: M.sand });
  truck(-27, 13, 1.25, M.yellow, { load: M.gravel, spreader: true });
  truck(-19, 18, 1.3, M.yellow, { plow: true });
  truck(-31, 22, 1.4, M.orange);
  // right front row
  truck(14, 17, -1.0, M.yellow, { plow: true, spreader: true });
  truck(23, 16, -0.95, M.truckDark, { load: M.gravel });
  truck(31, 13, -0.9, M.truckWhite, { load: M.sand });
  truck(36, 5, -1.45, M.truckWhite);
  truck(27, 25, -1.3, M.orange);
  // rear equipment line
  [-8, -3, 2].forEach((x, i) => truck(x - 3, -29, 0, [M.orange, M.yellow, M.truckDark][i]));
  loader(10, 4.5, -0.9);
  loader(5, -29, 0.15);
  pile(-1, 25, 7, 4.3, M.gravel);
  pile(-9, -15, 3.2, 2.1, M.sand);
  // stacked plow blades and pipes
  for (let i = 0; i < 4; i++) {
    const x = 14 + i * 4.2;
    rbox(3.4, 0.9, 0.18, i % 2 ? M.orange : M.yellow, x, 0.55, -30).rotation.x = -0.3;
    [-1.2, 1.2].forEach(s => rbox(0.15, 0.2, 1.2, M.darkSteel, x + s, 0.1, -29.8));
    collider(x - 1.7, 0, -30.4, x + 1.7, 1.1, -29.2);
  }
  [[0, 0.4], [0.82, 0.4], [1.64, 0.4], [0.41, 1.1], [1.23, 1.1]].forEach(([dz, y]) => {
    const p = add(new THREE.CylinderGeometry(0.4, 0.4, 5, 20, 1, true), M.concrete.clone(), 37, y, -29 + dz);
    p.material.side = THREE.DoubleSide; p.rotation.z = Math.PI / 2;
  });
  collider(34.5, 0, -29.4, 39.5, 1.5, -27);
  // fuel tank in containment
  const tank = cyl(1.2, 1.2, 4.2, M.truckWhite, 39.5, 1.9, -13, root, 32); tank.rotation.x = Math.PI / 2;
  [-2.1, 2.1].forEach(s => add(new THREE.SphereGeometry(1.2, 24, 12), M.truckWhite, 39.5, 1.9, -13 + s).scale.z = 0.3);
  [-1.3, 1.3].forEach(s => rbox(1.9, 0.9, 0.35, M.concrete, 39.5, 0.45, -13 + s));
  block(3.4, 0.45, 0.2, 39.5, 0.22, -16, M.concrete, { collide: true });
  block(3.4, 0.45, 0.2, 39.5, 0.22, -10, M.concrete, { collide: true });
  [37.8, 41.2].forEach(x => block(0.2, 0.45, 6.2, x, 0.22, -13, M.concrete, { collide: true }));
  rod([39.5, 3.0, -13], [39.5, 3.6, -13], 0.07, M.darkSteel);
  collider(38.2, 0, -15.6, 40.8, 3.2, -10.4);
  // dumpster
  const dump = new THREE.Group(); dump.position.set(38, 0, -1); root.add(dump);
  rbox(2.2, 1.4, 3.6, M.green, 0, 0.9, 0, dump, 0.08);
  rbox(2.35, 0.12, 3.75, M.darkSteel, 0, 1.65, 0, dump);
  for (let z = -1.2; z <= 1.2; z += 1.2) [-1.13, 1.13].forEach(x => rbox(0.08, 1.3, 0.16, M.green, x, 0.9, z, dump));
  objectCollider(dump);
  // jersey barriers
  const js = new THREE.Shape([[-0.35, 0], [0.35, 0], [0.32, 0.2], [0.13, 0.35], [0.1, 0.85], [-0.1, 0.85], [-0.13, 0.35], [-0.32, 0.2]].map(p => new THREE.Vector2(...p)));
  const jGeo = new THREE.ExtrudeGeometry(js, { depth: 2.4, bevelEnabled: true, bevelSize: 0.03, bevelThickness: 0.03 });
  [-10, -7.4, 5.4, 8].forEach(x => {
    add(jGeo, M.concrete, x, 0, 29).rotation.y = Math.PI / 2;
    collider(x, 0, 28.65, x + 2.4, 0.85, 29.35);
  });
  [[9, 9], [11, 10], [13, 10.4], [33, 30], [35, 29], [-12, 6], [-10, 7], [25, -1.5]].forEach(p => cone(...p));
  [[35, -20], [36, -20.3], [35.4, -19.2]].forEach(p => barrel(p[0], p[1], M.blue));
  crate(35, -5); crate(35.7, -5.2); crate(35.2, -5, 0.6);
  looseTire(36, -24); looseTire(36.1, -24, 0.34); shovel(-8, -12); shovel(3, 22);

  /* ── fence, gate, sign ── */
  const posts = [];
  function fenceRun(x0, z0, x1, z1) {
    const L = Math.hypot(x1 - x0, z1 - z0), a = Math.atan2(-(z1 - z0), x1 - x0);
    const g = new THREE.PlaneGeometry(L, 2.2), uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * L / 0.8, uv.getY(i) * 2.2 / 0.8);
    add(g, M.chain, (x0 + x1) / 2, 1.15, (z0 + z1) / 2).rotation.y = a;
    [0.1, 2.27, 2.45, 2.6].forEach((y, i) => rod([x0, y, z0], [x1, y, z1], i < 2 ? 0.025 : 0.008, M.galv));
    const n = Math.ceil(L / 3);
    for (let i = 0; i <= n; i++) posts.push([x0 + (x1 - x0) * i / n, z0 + (z1 - z0) * i / n]);
    segmentColliders(x0, z0, x1, z1, 0.15, 0, 2.6);
  }
  fenceRun(-46, -36, 46, -36); fenceRun(-46, -36, -46, 36); fenceRun(46, -36, 46, 36);
  fenceRun(-46, 36, 28, 36); fenceRun(36, 36, 46, 36);
  const postMesh = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.05, 0.05, 2.7, 8), M.galv, posts.length);
  const dummy = new THREE.Object3D();
  posts.forEach(([x, z], i) => { dummy.position.set(x, 1.35, z); dummy.updateMatrix(); postMesh.setMatrixAt(i, dummy.matrix); });
  postMesh.castShadow = true; root.add(postMesh);
  const gate = new THREE.Group(); gate.position.set(28, 0, 36.2); root.add(gate);
  const gg = new THREE.PlaneGeometry(8, 2), guv = gg.attributes.uv;
  for (let i = 0; i < guv.count; i++) guv.setXY(i, guv.getX(i) * 10, guv.getY(i) * 2.5);
  add(gg, M.chain, 4, 1.15, 0, gate);
  [0.15, 2.15].forEach(y => rod([0, y, 0], [8, y, 0], 0.05, M.galv, gate));
  [0, 2.66, 5.33, 8].forEach(x => rod([x, 0.1, 0], [x, 2.2, 0], 0.05, M.galv, gate));
  [0.4, 7.6].forEach(x => cyl(0.1, 0.1, 0.08, M.rubber, x, 0.1, 0, gate).rotation.x = Math.PI / 2);
  const gateClosed = new THREE.Box3(new THREE.Vector3(28, 0, 36.05), new THREE.Vector3(36, 2.3, 36.35));
  const gateLive = gateClosed.clone(); colliders.push(gateLive);
  registerDoor('yardGate', gate, t => {
    gate.position.x = 28 + t * 8;
    gateLive.copy(gateClosed).translate(new THREE.Vector3(t * 8, 0, 0)).applyMatrix4(root.matrixWorld);
  });
  add(new THREE.BoxGeometry(5, 1.4, 0.08), textMaterial(['PUBLIC WORKS', 'ROAD MAINTENANCE YARD'], 1024, 288, '#1f4d34', '#ffffff'), 23, 1.6, 36.15);

  /* ── lighting ── */
  function lamp(group, light, base, x, y, z) {
    light.position.set(x, y, z); light.userData.base = base; light.intensity = base;
    lights[group].add(light); return light;
  }
  [-12, -2, 6].forEach(x => [-3.5, 3].forEach((z, i) => {   // high-bay fixtures
    const px = GX + x, pz = GZ + z;
    rod([px, 7.6, pz], [px, 5.95, pz], 0.012, M.black);
    cyl(0.15, 0.45, 0.3, M.darkSteel, px, 5.82, pz);
    cyl(0.36, 0.36, 0.03, M.lampIn, px, 5.66, pz);
    if (i === 0) lamp('interior', new THREE.PointLight(0xfff0d8, 1, 22, 1.8), 55, px, 5.3, GZ);
  }));
  [[GX + 14, 2.96, GZ - 2], [GX + 14, 2.96, GZ + 5], [GX + 14, 6.3, GZ]].forEach(([x, y, z]) => {
    rbox(1.6, 0.07, 0.5, M.lampIn, x, y, z);
    lamp('interior', new THREE.PointLight(0xf2f6ff, 1, 11, 1.8), 14, x, y - 0.25, z);
  });
  rbox(1, 0.15, 0.4, M.lampIn, -35, 3.45, -29.5);
  lamp('interior', new THREE.PointLight(0xf2f6ff, 1, 10, 1.8), 12, -35, 3.1, -29.5);
  rod([DX, 12.5, DZ], [DX, 9, DZ], 0.02, M.black);
  cyl(0.1, 0.45, 0.3, M.darkSteel, DX, 9, DZ);
  add(new THREE.SphereGeometry(0.18, 12, 8), M.lampIn, DX, 8.8, DZ);
  lamp('interior', new THREE.PointLight(0xffdfb0, 1, 24, 1.6), 45, DX, 8.3, DZ);
  // wall packs above bay piers
  [-18, -10.9, -3.9, 3.1, 10].forEach(x => {
    const px = GX + THREE.MathUtils.clamp(x, -17.5, 18);
    rbox(0.5, 0.26, 0.24, M.darkSteel, px, 5.5, Z1 + 0.28);
    rbox(0.4, 0.06, 0.18, M.lampOut, px, 5.36, Z1 + 0.3);
  });
  [GX - 9, GX + 4].forEach(x => lamp('exterior', new THREE.PointLight(0xffd9a0, 1, 18, 1.7), 40, x, 5.1, Z1 + 1.2));
  [[-42, 31], [42, 31], [-8, -34], [43, -20], [-43, -2]].forEach(([x, z]) => {
    cyl(0.12, 0.2, 10, M.galv, x, 5, z); cyl(0.35, 0.4, 0.5, M.concrete, x, 0.25, z);
    collider(x - 0.35, 0, z - 0.35, x + 0.35, 10, z + 0.35);
    const d = new THREE.Vector3(-x, 0, -z).normalize();
    const hx = x + d.x * 0.7, hz = z + d.z * 0.7;
    rod([x, 9.9, z], [hx, 10.1, hz], 0.06, M.galv);
    rbox(0.7, 0.25, 0.5, M.darkSteel, hx, 10.1, hz);
    rbox(0.55, 0.05, 0.38, M.lampOut, hx, 9.96, hz);
    const s = lamp('exterior', new THREE.SpotLight(0xffe2b5, 1, 45, 1.0, 0.6, 1.5), 450, hx, 9.8, hz);
    s.target.position.set(x + d.x * 10, 0, z + d.z * 10); lights.exterior.add(s.target);
  });

  /* ── treeline and grass tufts ── */
  if (includeSurroundings) {
    const d = new THREE.Object3D(), spots = [];
    for (let i = 0; i < 150; i++) {
      const side = i % 5;                                    // denser at back
      const x = side < 3 ? -62 + rand() * 124 : (side === 3 ? -1 : 1) * (50 + rand() * 12);
      const z = side < 3 ? -40 - rand() * 13 : -50 + rand() * 90;
      spots.push([x, z, 0.7 + rand() * 0.8]);
    }
    const trunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.15, 0.28, 3, 7), M.bark, spots.length);
    const crowns = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1.5, 2), M.leaf, spots.length * 6);
    const cp = crowns.geometry.attributes.position;
    for (let i = 0; i < cp.count; i++) {
      const v = new THREE.Vector3().fromBufferAttribute(cp, i);
      v.multiplyScalar(0.8 + hash(v.x * 9 + v.z, v.y * 9) * 0.4); cp.setXYZ(i, v.x, v.y, v.z);
    }
    crowns.geometry.computeVertexNormals();
    spots.forEach(([x, z, s], i) => {
      d.rotation.set(0, 0, 0); d.scale.setScalar(s); d.position.set(x, 1.5 * s, z); d.updateMatrix();
      trunks.setMatrixAt(i, d.matrix);
      for (let k = 0; k < 6; k++) {
        d.position.set(x + (rand() - 0.5) * 2.4 * s, (3 + rand() * 2) * s, z + (rand() - 0.5) * 2.4 * s);
        d.rotation.set(rand() * 3, rand() * 3, 0); d.scale.setScalar(s * (0.6 + rand() * 0.5)); d.updateMatrix();
        crowns.setMatrixAt(i * 6 + k, d.matrix);
        crowns.setColorAt(i * 6 + k, new THREE.Color().setHSL(0.25 + rand() * 0.06, 0.2, 0.6 + rand() * 0.3));
      }
    });
    crowns.castShadow = true; root.add(trunks, crowns);
    const tufts = new THREE.InstancedMesh(new THREE.ConeGeometry(0.12, 0.35, 5), M.leaf, 2500);
    for (let i = 0; i < 2500; i++) {
      let x = -60 + rand() * 120, z = -50 + rand() * 100;
      if (Math.abs(x) < 47 && Math.abs(z) < 37) z = (z < 0 ? -1 : 1) * (37 + rand() * 12);
      d.position.set(x, 0.1, z); d.rotation.set(0, rand() * 3, 0); d.scale.setScalar(0.5 + rand()); d.updateMatrix();
      tufts.setMatrixAt(i, d.matrix);
    }
    root.add(tufts);
  }

  /* ═════════ 7. PLACEMENT + API ═════════ */
  root.position.copy(position); root.rotation.y = rotationY;   // use multiples of PI/2 (AABBs)
  scene.add(root); root.updateMatrixWorld(true);
  colliders.forEach(b => b.applyMatrix4(root.matrixWorld));
  doors.forEach(d => d.apply(d.t));

  let night = 0, clock = 0;
  const ray = new THREE.Raycaster(), centre = new THREE.Vector2();

  function setTimeOfDay(hour) {                                // 0..24
    const day = THREE.MathUtils.smoothstep(hour, 5.5, 7.5) * (1 - THREE.MathUtils.smoothstep(hour, 17.5, 19.5));
    night = 1 - day;
    lights.exterior.children.forEach(l => { if (l.isLight) l.intensity = l.userData.base * night; });
    lights.interior.children.forEach(l => { l.intensity = l.userData.base * (0.45 + 0.55 * night); });
    M.lampOut.emissiveIntensity = night * 3;
    M.lampIn.emissiveIntensity = 0.7 + night * 1.5;
  }
  function update(dt) {
    clock += dt;
    doors.forEach(d => {
      const goal = d.open ? 1 : 0;
      if (d.t === goal) return;
      d.t = THREE.MathUtils.clamp(d.t + Math.sign(goal - d.t) * dt * 0.8, 0, 1);
      d.apply(d.t * d.t * (3 - 2 * d.t));
      root.updateMatrixWorld(true);
    });
    beacons.forEach((b, i) => { b.material.emissiveIntensity = Math.sin(clock * 6 + i * 1.7) > 0.6 ? 3 : 0.15; });
  }
  function interact(object) {
    let o = object;
    while (o && o.userData.interactive !== 'door') o = o.parent;
    if (!o) return false;
    o.userData.door.toggle(); return true;
  }
  function tryInteract(camera, maxDist = 6) {                  // call on 'E'
    ray.setFromCamera(centre, camera); ray.far = maxDist;
    const hit = ray.intersectObject(root, true)[0];
    return hit ? interact(hit.object) : false;
  }
  setTimeOfDay(12);
  return { group: root, colliders, walkables, doors, pickables, lights, materials: M, update, interact, tryInteract, setTimeOfDay };
}