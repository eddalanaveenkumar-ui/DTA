// animalShelter.js  (Three.js r160+)
// Units: metres. Origin: centre of the building footprint at ground level. +Z = front (parking lot).
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const FY = 0.15;       // finished floor height
const WH = 4.2;        // exterior wall height

/* ───────────────────────── PROCEDURAL PBR TEXTURES ───────────────────────── */
let seed = 7;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const rr = (a, b) => a + rnd() * (b - a);
const grey = v => `rgb(${v | 0},${v | 0},${v | 0})`;

// draw(color, height, rough, metal, size). tileU/V = metres covered by one texture repeat.
function pbr(tileU, tileV, draw, { size = 1024, roughness = 1, metalness = 0, bump = 1, ...extra } = {}) {
  const cv = [0, 1, 2, 3].map(() => {
    const c = document.createElement('canvas');
    c.width = c.height = size;
    return c;
  });
  const [C, H, R, Mt] = cv.map(c => c.getContext('2d'));
  H.fillStyle = grey(128); H.fillRect(0, 0, size, size);
  R.fillStyle = grey(200); R.fillRect(0, 0, size, size);
  Mt.fillStyle = grey(0);  Mt.fillRect(0, 0, size, size);
  draw(C, H, R, Mt, size);
  const tex = (c, srgb) => {
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(1 / tileU, 1 / tileV);
    t.anisotropy = 8;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  return new THREE.MeshStandardMaterial({
    map: tex(cv[0], true), bumpMap: tex(cv[1]), roughnessMap: tex(cv[2]), metalnessMap: tex(cv[3]),
    bumpScale: bump, roughness, metalness, ...extra
  });
}

function speckle(ctx, s, n, lo, hi, alpha, max = 3) {
  ctx.globalAlpha = alpha;
  for (let i = 0; i < n; i++) {
    ctx.fillStyle = grey(rr(lo, hi));
    ctx.fillRect(rnd() * s, rnd() * s, rr(1, max), rr(1, max));
  }
  ctx.globalAlpha = 1;
}

function surface(tile, base, { rough = 200, grain = 9000, lines = null, ...opts } = {}) {
  return pbr(tile, tile, (C, H, R, Mt, s) => {
    C.fillStyle = base; C.fillRect(0, 0, s, s);
    R.fillStyle = grey(rough); R.fillRect(0, 0, s, s);
    if (opts.metalness) { Mt.fillStyle = grey(255); Mt.fillRect(0, 0, s, s); }
    speckle(C, s, grain, 40, 220, 0.12);
    speckle(H, s, grain, 70, 190, 0.5);
    speckle(R, s, grain / 3, 100, 255, 0.3, 8);
    for (let i = 0; i < 40; i++) {                        // soft weathering blotches
      const x = rnd() * s, y = rnd() * s, r = rr(20, 110);
      const g = C.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, 'rgba(50,40,30,0.06)'); g.addColorStop(1, 'rgba(50,40,30,0)');
      C.fillStyle = g; C.fillRect(x - r, y - r, r * 2, r * 2);
    }
    if (lines) lines(C, H, R, s);
  }, { size: 512, ...opts });
}

function brickMaterial() {
  return pbr(1.8, 1.8, (C, H, R, Mt, s) => {
    C.fillStyle = '#a89b8c'; C.fillRect(0, 0, s, s);      // mortar
    H.fillStyle = grey(60);  H.fillRect(0, 0, s, s);
    R.fillStyle = grey(245); R.fillRect(0, 0, s, s);
    const cols = 8, rows = 24, bw = s / cols, bh = s / rows;
    const palette = ['#8c4a35', '#9a5640', '#7d3f2e', '#a3644a', '#874b39', '#6f3a2c', '#96604a'];
    for (let r = 0; r < rows; r++)
      for (let c = -1; c < cols; c++) {
        const x = c * bw + (r % 2) * bw / 2 + 3, y = r * bh + 3, w = bw - 6, h = bh - 6;
        C.fillStyle = palette[(((c + cols) % cols) * 5 + r * 3 + (r * r) % 7) % palette.length];
        C.fillRect(x, y, w, h);
        H.fillStyle = grey(rr(165, 200)); H.fillRect(x, y, w, h);
        R.fillStyle = grey(rr(190, 230)); R.fillRect(x, y, w, h);
      }
    speckle(C, s, 26000, 20, 230, 0.16);
    speckle(H, s, 20000, 60, 220, 0.35);
  }, { bump: 2.5 });
}

function chainMaterial() {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d');
  g.strokeStyle = '#b9c0c2'; g.lineWidth = 5;
  for (let i = -256; i <= 512; i += 42.67) {
    g.beginPath(); g.moveTo(i, 0); g.lineTo(i + 256, 256); g.stroke();
    g.beginPath(); g.moveTo(i, 256); g.lineTo(i + 256, 0); g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(2, 2); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return new THREE.MeshStandardMaterial({ map: t, transparent: true, alphaTest: 0.15, side: THREE.DoubleSide, metalness: 0.5, roughness: 0.45 });
}

function textMaterial(lines, w, h, bg, fg) {
  const c = document.createElement('canvas'); c.width = 1024; c.height = Math.round(1024 * h / w);
  const g = c.getContext('2d');
  g.fillStyle = bg; g.fillRect(0, 0, c.width, c.height);
  g.strokeStyle = fg; g.lineWidth = 8; g.strokeRect(14, 14, c.width - 28, c.height - 28);
  g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle';
  const lh = c.height / (lines.length + 0.4);
  lines.forEach((l, i) => {
    g.font = `bold ${lh * 0.68}px Arial`;
    g.fillText(l, 512, lh * (i + 0.7), 960);
  });
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return new THREE.MeshStandardMaterial({ map: t, roughness: 0.6 });
}

function createMaterials() {
  const std = (color, roughness = 0.7, metalness = 0, extra = {}) =>
    new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });
  const joints = (nx, ny, col) => (C, H, R, s) => {
    for (let i = 0; i < nx; i++) { C.fillStyle = col; C.fillRect(i * s / nx, 0, 3, s); H.fillStyle = grey(30); H.fillRect(i * s / nx, 0, 4, s); }
    for (let i = 0; i < ny; i++) { C.fillStyle = col; C.fillRect(0, i * s / ny, s, 3); H.fillStyle = grey(30); H.fillRect(0, i * s / ny, s, 4); }
  };
  return {
    brick: brickMaterial(),
    roof: surface(2, '#969da0', { rough: 120, metalness: 0.45, roughness: 1 }),
    siding: surface(1.6, '#b9bab4', { lines: joints(0, 8, '#80827d'), bump: 2 }),
    paint: surface(2.5, '#dcd9cf', { rough: 225 }),
    cmu: surface(1.6, '#b8bbb4', { lines: joints(4, 8, '#888b85') }),
    floor: surface(2.4, '#a7a398', { rough: 90, lines: joints(4, 4, '#817e75') }),
    ceiling: surface(1.2, '#e4e3de', { rough: 240, grain: 16000, lines: joints(2, 2, '#aaa9a3') }),
    concrete: surface(3, '#bcb8ae', { rough: 230, grain: 18000, lines: joints(2, 2, '#8f8b83') }),
    asphalt: surface(4, '#55585b', { rough: 225, grain: 40000, bump: 2 }),
    grass: surface(4, '#587238', { rough: 250, grain: 40000, bump: 3 }),
    mulch: surface(1.5, '#5b4031', { rough: 250, grain: 30000, bump: 4 }),
    wood: surface(1.5, '#9a7248', { rough: 150, lines: (C, H, R, s) => {
      C.strokeStyle = 'rgba(60,35,15,0.25)';
      for (let y = 0; y < s; y += 9) { C.beginPath(); C.moveTo(0, y); C.bezierCurveTo(s / 3, y + rr(-8, 8), s * 0.66, y + rr(-8, 8), s, y); C.stroke(); }
    } }),
    trim: std('#e8e6de', 0.55),
    darkTrim: std('#3d4245', 0.5, 0.4),
    steel: std('#b7bdc0', 0.32, 0.8),
    fencePost: std('#263a30', 0.5, 0.5),
    chain: chainMaterial(),
    glass: new THREE.MeshStandardMaterial({ color: '#9fc4cf', roughness: 0.05, metalness: 0.3, transparent: true, opacity: 0.28, depthWrite: false, side: THREE.DoubleSide }),
    carGlass: std('#1d2a33', 0.08, 0.6),
    white: std('#eef0ef', 0.28, 0.25), maroon: std('#6d1822', 0.28, 0.45),
    navy: std('#232c3d', 0.28, 0.45), slate: std('#687887', 0.28, 0.5),
    black: std('#17181a', 0.8), rubber: std('#202122', 0.95),
    red: std('#b3231d', 0.45, 0.2), orange: std('#ee6a12', 0.6),
    blue: std('#2465a8', 0.6), yellow: std('#e0b52c', 0.6), green: std('#31543c', 0.6, 0.2),
    line: std('#e9e9e2', 0.8), trunk: std('#66503c', 0.95),
    leaf: std('#54803a', 0.85, 0, { side: THREE.DoubleSide }),
    leaf2: std('#749546', 0.85, 0, { side: THREE.DoubleSide }),
    furTan: std('#b98a55', 0.95), furDark: std('#3b2d25', 0.95), furGrey: std('#85827d', 0.95),
    // emissive fixtures (driven by setTimeOfDay)
    lamp: std('#fff8e8', 0.4, 0, { emissive: '#fff1d0', emissiveIntensity: 0.8 }),
    porch: std('#ffe3b0', 0.4, 0, { emissive: '#ffbd66', emissiveIntensity: 0 }),
    screen: std('#0b1a24', 0.3, 0, { emissive: '#3aa0d8', emissiveIntensity: 0.9 })
  };
}

/* ───────────────────────── MAIN FACTORY ───────────────────────── */
export function createBuilding(scene, materials = {}, { position = new THREE.Vector3(), rotationY = 0 } = {}) {
  seed = 7;
  const M = Object.assign(createMaterials(), materials);
  const root = new THREE.Group(); root.name = 'AnimalShelter';
  const interiorLights = new THREE.Group(); interiorLights.name = 'interiorLights';
  const exteriorLights = new THREE.Group(); exteriorLights.name = 'exteriorLights';
  root.add(interiorLights, exteriorLights);
  const solids = [], walkables = [], pickables = [], doors = [];

  /* ── geometry helpers ── */
  // World-scaled planar UVs so textures are continuous across separate pieces
  function planarUV(geo, o) {
    const p = geo.attributes.position, n = geo.attributes.normal, uv = geo.attributes.uv;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i) + o.x, y = p.getY(i) + o.y, z = p.getZ(i) + o.z;
      if (Math.abs(n.getX(i)) > 0.7) uv.setXY(i, z, y);
      else if (Math.abs(n.getY(i)) > 0.7) uv.setXY(i, x, z);
      else uv.setXY(i, x, y);
    }
  }
  function add(geo, mat, x, y, z, parent = root) {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.castShadow = !(mat.transparent);
    m.receiveShadow = true;
    parent.add(m);
    return m;
  }
  function box(w, h, d, mat, x, y, z, parent = root, solid = false) {
    const g = new THREE.BoxGeometry(w, h, d);
    planarUV(g, { x, y, z });
    const m = add(g, mat, x, y, z, parent);
    if (solid) solids.push(m);
    return m;
  }
  const rbox = (w, h, d, r, mat, x, y, z, parent = root) =>
    add(new RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 2.01, h / 2.01, d / 2.01)), mat, x, y, z, parent);
  const cyl = (rt, rb, h, mat, x, y, z, parent = root, seg = 16) =>
    add(new THREE.CylinderGeometry(rt, rb, h, seg), mat, x, y, z, parent);
  const ball = (r, mat, x, y, z, parent = root) => add(new THREE.SphereGeometry(r, 16, 12), mat, x, y, z, parent);
  function tube(a, b, r, mat, parent = root) {
    const va = new THREE.Vector3(...a), vb = new THREE.Vector3(...b), d = vb.clone().sub(va);
    const m = cyl(r, r, d.length(), mat, 0, 0, 0, parent, 8);
    m.position.copy(va).addScaledVector(d, 0.5);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
    return m;
  }
  function group(x, y, z, parent = root, ry = 0) {
    const g = new THREE.Group(); g.position.set(x, y, z); g.rotation.y = ry; parent.add(g); return g;
  }
  // invisible AABB blocker for furniture, vehicles, etc.
  function blocker(w, h, d, x, y, z) {
    const m = box(w, h, d, M.black, x, y, z, root, true); m.visible = false; return m;
  }

  /* ── walls with real openings ── */
  // axis 'x': runs along X at z=at.  axis 'z': runs along Z at x=at.
  function wall(axis, at, from, to, y0, y1, t, plus, minus, openings = []) {
    const mats = axis === 'x'
      ? [plus, plus, M.trim, M.trim, plus, minus]
      : [plus, minus, M.trim, M.trim, plus, plus];
    const piece = (a, b, lo, hi) => {
      if (b - a < 0.01 || hi - lo < 0.01) return;
      const c = (a + b) / 2, y = (lo + hi) / 2;
      if (axis === 'x') box(b - a, hi - lo, t, mats, c, y, at, root, true);
      else box(t, hi - lo, b - a, mats, at, y, c, root, true);
    };
    let cur = from;
    [...openings].sort((a, b) => a.c - b.c).forEach(o => {
      const a = o.c - o.w / 2, b = o.c + o.w / 2, lo = FY + o.sill, hi = lo + o.h;
      piece(cur, a, y0, y1);
      piece(a, b, y0, lo);
      piece(a, b, hi, y1);
      cur = b;
    });
    piece(cur, to, y0, y1);
  }

  // Framed, recessed window. out = +1/-1 is the exterior side of the wall.
  function windowUnit(axis, at, o, out, exterior = true) {
    const g = axis === 'x' ? group(o.c, FY + o.sill, at) : group(at, FY + o.sill, o.c, root, -Math.PI / 2);
    const s = axis === 'x' ? out : -out;           // local z direction that faces outside
    const { w, h } = o, f = 0.08;
    box(w, f, 0.14, M.darkTrim, 0, f / 2, 0, g);
    box(w, f, 0.14, M.darkTrim, 0, h - f / 2, 0, g);
    [-w / 2 + f / 2, 0, w / 2 - f / 2].forEach(x => box(f, h, 0.14, M.darkTrim, x, h / 2, 0, g));
    box(w, 0.045, 0.1, M.darkTrim, 0, h * 0.68, 0, g);
    box(w - f, h - f, 0.02, M.glass, 0, h / 2, 0, g, true);
    if (exterior) {
      box(w + 0.3, 0.1, 0.28, M.trim, 0, -0.04, s * 0.18, g);      // stone sill
      box(w + 0.3, 0.24, 0.07, M.trim, 0, h + 0.12, s * 0.165, g); // lintel
      box(w + 0.14, 0.05, 0.12, M.darkTrim, 0, h + 0.27, s * 0.19, g); // drip cap
      box(w + 0.1, 0.05, 0.22, M.wood, 0, -0.01, -s * 0.17, g);    // inner stool
    }
  }

  /* ── interactive doors ── */
  function makeDoor({ x, z, axis = 'x', y = FY, w = 1.1, h = 2.35, type = 'swing', hinge = 1, swing = 1, style = 'wood', frame = true }) {
    const base = group(x, y, z, root, axis === 'z' ? -Math.PI / 2 : 0);
    if (frame) {
      [-1, 1].forEach(s => box(0.09, h + 0.09, 0.36, M.darkTrim, s * (w / 2 + 0.02), (h + 0.09) / 2, 0, base));
      box(w + 0.13, 0.09, 0.36, M.darkTrim, 0, h + 0.045, 0, base);
      box(w, 0.03, 0.34, M.steel, 0, 0.012, 0, base);
    }
    const door = { t: 0, target: 0, leaves: [], boxes: [], parts: [] };

    function leafContents(g, lw, cx) {
      if (style === 'gate') {
        [0.05, h * 0.5, h - 0.03].forEach(py => box(lw - 0.04, 0.045, 0.045, M.steel, cx, py, 0, g));
        [-1, 1].forEach(s => box(0.045, h, 0.045, M.steel, cx + s * (lw / 2 - 0.04), h / 2, 0, g));
        box(lw - 0.08, h - 0.08, 0.008, M.chain, cx, h / 2, 0, g);
        box(0.1, 0.08, 0.09, M.darkTrim, cx + hinge * (lw / 2 - 0.09), 1.0, 0, g);
        return;
      }
      const m = style === 'wood' ? M.wood : M.darkTrim;
      const glazed = style !== 'metal';
      const gl = style === 'glass' ? 0.25 : 1.35, gh = h - 0.18 - gl;
      if (glazed) {                                   // real see-through lite
        const st = 0.15;
        box(lw - 0.02, gl, 0.06, m, cx, gl / 2 + 0.02, 0, g);
        box(lw - 0.02, 0.15, 0.06, m, cx, h - 0.095, 0, g);
        [-1, 1].forEach(s => box(st, gh, 0.06, m, cx + s * (lw / 2 - st / 2 - 0.01), gl + gh / 2 + 0.02, 0, g));
        box(lw - 2 * st, gh, 0.015, M.glass, cx, gl + gh / 2 + 0.02, 0, g);
      } else {
        box(lw - 0.02, h - 0.03, 0.06, m, cx, h / 2, 0, g);
      }
      box(lw - 0.12, 0.22, 0.068, M.steel, cx, 0.15, 0, g);                 // kick plate
      const hx = cx + (type === 'slide' ? -Math.sign(cx) : hinge) * (lw / 2 - 0.1);
      [-1, 1].forEach(s => {
        tube([hx, 0.95, s * 0.075], [hx, 1.25, s * 0.075], 0.018, M.steel, g);
        box(0.03, 0.03, 0.08, M.steel, hx, 1.1, s * 0.045, g);
      });
    }

    if (type === 'slide') {
      box(w * 2 + 0.2, 0.14, 0.12, M.darkTrim, 0, h + 0.13, 0.22, base);    // track
      [-1, 1].forEach(s => {
        const leaf = group(s * w / 4, 0, 0.22, base);
        leafContents(leaf, w / 2, 0.0001 * s);
        leaf.userData.closedX = leaf.position.x;
        leaf.userData.openX = s * w * 0.76;
        door.leaves.push(leaf);
      });
    } else {
      const pivot = group(-hinge * w / 2, 0, 0, base);
      leafContents(pivot, w, hinge * w / 2);
      pivot.userData.openAngle = -swing * hinge * Math.PI * 0.52;
      door.leaves.push(pivot);
    }
    door.leaves.forEach(l => {
      l.userData.interactive = 'door';
      l.userData.toggle = () => { door.target = door.target ? 0 : 1; };
      door.boxes.push(new THREE.Box3());
    });
    doors.push(door);
    return door;
  }

  /* ── pickable props (origin at the base of each prop) ── */
  function prop(name, x, y, z, build) {
    const g = group(x, y, z);
    g.name = name; g.userData.pickable = true;
    build(g); pickables.push(g);
    return g;
  }
  const cone = (x, z, y = 0.02) => prop('cone', x, y, z, g => {
    box(0.4, 0.04, 0.4, M.rubber, 0, 0.02, 0, g);
    cyl(0.035, 0.15, 0.65, M.orange, 0, 0.36, 0, g);
    cyl(0.072, 0.093, 0.11, M.line, 0, 0.42, 0, g);
  });
  const extinguisher = (x, z, y = FY) => prop('extinguisher', x, y, z, g => {
    cyl(0.09, 0.09, 0.46, M.red, 0, 0.23, 0, g);
    ball(0.09, M.red, 0, 0.46, 0, g);
    cyl(0.025, 0.025, 0.1, M.black, 0, 0.58, 0, g);
    tube([0, 0.6, 0], [0.12, 0.35, 0.05], 0.012, M.black, g);
  });
  const bowl = (x, z, y = FY) => prop('bowl', x, y, z, g => {
    cyl(0.14, 0.18, 0.08, M.steel, 0, 0.04, 0, g);
    cyl(0.11, 0.11, 0.012, M.mulch, 0, 0.084, 0, g);
  });
  const crate = (x, z, y = FY) => prop('crate', x, y, z, g => {
    rbox(0.8, 0.08, 0.55, 0.02, M.slate, 0, 0.04, 0, g);
    rbox(0.8, 0.08, 0.55, 0.02, M.slate, 0, 0.56, 0, g);
    for (let i = -0.36; i <= 0.37; i += 0.12) [-0.25, 0.25].forEach(dz => tube([i, 0.08, dz], [i, 0.52, dz], 0.009, M.steel, g));
    [-0.39, 0.39].forEach(dx => box(0.025, 0.46, 0.53, M.slate, dx, 0.3, 0, g));
  });
  const bag = (x, z, y = FY) => prop('feedBag', x, y, z, g => {
    rbox(0.45, 0.65, 0.22, 0.09, M.yellow, 0, 0.325, 0, g);
    box(0.3, 0.2, 0.23, M.red, 0, 0.36, 0, g);
  });
  const bucket = (x, z, y = FY, mat = M.blue) => prop('bucket', x, y, z, g => {
    cyl(0.17, 0.13, 0.34, mat, 0, 0.17, 0, g);
    add(new THREE.TorusGeometry(0.17, 0.008, 6, 20, Math.PI), M.steel, 0, 0.33, 0, g);
  });
  const chair = (x, z, ry = 0, y = FY, mat = M.blue) => prop('chair', x, y, z, g => {
    g.rotation.y = ry;                                      // seat faces +Z
    rbox(0.5, 0.08, 0.5, 0.035, mat, 0, 0.47, 0, g);
    rbox(0.5, 0.48, 0.07, 0.03, mat, 0, 0.78, -0.23, g);
    [-0.21, 0.21].forEach(dx => [-0.21, 0.21].forEach(dz => tube([dx, 0, dz], [dx, 0.45, dz], 0.018, M.steel, g)));
  });
  const mop = (x, z, y = FY) => prop('mop', x, y, z, g => {
    tube([0, 0.05, 0], [0, 1.45, 0], 0.018, M.wood, g);
    rbox(0.35, 0.09, 0.16, 0.035, M.furGrey, 0, 0.045, 0, g);
  });

  /* ── animals ── */
  function animal(x, y, z, fur, scale = 1, ry = 0, cat = false) {
    const g = group(x, y, z, root, ry); g.scale.setScalar(scale); g.name = cat ? 'cat' : 'dog';
    const body = add(new THREE.CapsuleGeometry(0.17, 0.4, 6, 14), fur, 0, 0.42, 0, g); body.rotation.x = Math.PI / 2;
    ball(0.15, fur, 0, 0.68, 0.36, g);
    rbox(0.13, 0.1, cat ? 0.07 : 0.18, 0.04, fur, 0, 0.64, cat ? 0.49 : 0.52, g);
    ball(0.028, M.black, 0, 0.66, cat ? 0.53 : 0.61, g);
    [-1, 1].forEach(s => {
      ball(0.022, M.black, s * 0.065, 0.72, 0.49, g);
      const ear = add(new THREE.ConeGeometry(0.06, 0.15, 8), cat ? fur : M.furDark, s * 0.1, 0.82, 0.33, g);
      ear.rotation.z = -s * (cat ? 0.2 : 0.5);
      [-0.21, 0.21].forEach(dz => cyl(0.045, 0.038, 0.38, fur, s * 0.11, 0.19, dz, g, 8));
    });
    tube([0, 0.48, -0.34], [0, 0.75, -0.55], 0.03, fur, g);
    return g;
  }

  /* ════════════════ SHELL ════════════════ */
  walkables.push(box(36, FY, 16, M.floor, 0, FY / 2, 0));
  const win = (c, w = 1.6, sill = 1.35, h = 1.45) => ({ c, w, sill, h });
  const hole = (c, w, h = 2.35) => ({ c, w, sill: 0, h });

  const frontW = [win(-15), win(-11), win(-7), win(-3),
    win(2, 1.8, 0.8, 1.95), win(4.6, 1.8, 0.8, 1.95), win(7, 0.8, 0.3, 2.4), win(11, 0.8, 0.3, 2.4),
    win(13.8, 1.5, 0.9, 1.7), win(16.3, 1.5, 0.9, 1.7)];
  const backW = [win(-15), win(-11), win(-7), win(-3), win(3, 1.6, 1.4, 1.2), win(9, 1.4, 1.5, 1.1), win(13, 1.1, 1.5, 1.1)];
  const leftW = [win(-4, 1.5, 1.4, 1.3), win(4, 1.5, 1.4, 1.3)];
  const rightW = [win(-4, 1.6, 1.0, 1.6), win(4, 1.6, 1.0, 1.6)];

  wall('x', 7.85, -18, 18, 0, WH, 0.3, M.brick, M.paint, [...frontW, hole(9, 2.4, 2.7)]);
  wall('x', -7.85, -18, 18, 0, WH, 0.3, M.paint, M.brick, [...backW, hole(15.5, 1.2)]);
  wall('z', -17.85, -7.7, 7.7, 0, WH, 0.3, M.paint, M.brick, [...leftW, hole(0, 1.3)]);
  wall('z', 17.85, -7.7, 7.7, 0, WH, 0.3, M.brick, M.paint, rightW);
  frontW.forEach(o => windowUnit('x', 7.85, o, 1));
  backW.forEach(o => windowUnit('x', -7.85, o, -1));
  leftW.forEach(o => windowUnit('z', -17.85, o, -1));
  rightW.forEach(o => windowUnit('z', 17.85, o, 1));

  // Plinth, soldier course, cornice, corner pilasters (gaps left at doors)
  const band = (y, h, d, mat) => {
    [[-18, 7.8], [10.2, 18]].forEach(([a, b]) => box(b - a, h, d, mat, (a + b) / 2, y, 8 + d / 2));
    [[-18, 14.9], [16.1, 18]].forEach(([a, b]) => box(b - a, h, d, mat, (a + b) / 2, y, -8 - d / 2));
    [[-8, -0.65], [0.65, 8]].forEach(([a, b]) => box(d, h, b - a, mat, -18 - d / 2, y, (a + b) / 2));
    box(d, h, 16, mat, 18 + d / 2, y, 0);
  };
  band(0.27, 0.54, 0.07, M.concrete);
  band(3.55, 0.14, 0.06, M.trim);
  band(4.08, 0.2, 0.12, M.darkTrim);
  [-18, -13, -9, -5, 0, 6, 12, 18].forEach(x => {
    box(0.42, WH - 0.2, 0.1, M.brick, x, WH / 2 - 0.1, 8.05);
    box(0.42, WH - 0.2, 0.1, M.brick, x, WH / 2 - 0.1, -8.05);
  });

  /* ════════════════ ROOF ════════════════ */
  // Sloped slab running along X, rising/falling along Z (z0 < z1), with standing seams
  function slopeZ(x0, x1, z0, y0, z1, y1, parent = root) {
    const len = Math.hypot(z1 - z0, y1 - y0), w = x1 - x0;
    const g = group((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, parent);
    g.rotation.x = -Math.atan2(y1 - y0, z1 - z0);
    box(w, 0.12, len, M.roof, 0, 0, 0, g);
    const n = Math.floor(w / 0.5);
    const seams = new THREE.InstancedMesh(new THREE.BoxGeometry(0.035, 0.07, len), M.roof, n + 1);
    const mtx = new THREE.Matrix4();
    for (let i = 0; i <= n; i++) seams.setMatrixAt(i, mtx.makeTranslation(-w / 2 + i * (w / n), 0.085, 0));
    seams.castShadow = true; g.add(seams);
  }
  const ridge = (x0, x1, y, z = 0) => box(x1 - x0, 0.14, 0.36, M.steel, (x0 + x1) / 2, y + 0.1, z);
  const yMain = z => 6.0 - Math.abs(z) * (1.65 / 8.6);

  // main roof, left open under the clerestory monitor (x -15..5)
  [[-18.5, -15], [5, 11]].forEach(([a, b]) => {
    slopeZ(a, b, -8.6, 4.35, 0, 6); slopeZ(a, b, 0, 6, 8.6, 4.35); ridge(a, b, 6);
  });
  slopeZ(-15, 5, -8.6, 4.35, -2.2, yMain(2.2));
  slopeZ(-15, 5, 2.2, yMain(2.2), 8.6, 4.35);
  // lower right wing
  slopeZ(11, 18.5, -8.6, 4.35, 0, 5.45); slopeZ(11, 18.5, 0, 5.45, 8.6, 4.35); ridge(11, 18.5, 5.45);

  // gable infill polygons
  function gableX(x, pts, mat, t = 0.25) {            // pts in [z,y]
    const s = new THREE.Shape(pts.map(p => new THREE.Vector2(...p)));
    const m = add(new THREE.ExtrudeGeometry(s, { depth: t, bevelEnabled: false }), mat, x + t / 2, 0, 0);
    m.rotation.y = -Math.PI / 2;
  }
  const tri = (h, half = 8) => [[-half, WH], [half, WH], [half, yMain(half) - 0.05], [0, h], [-half, yMain(half) - 0.05]];
  gableX(-17.85, tri(5.95), M.brick);
  gableX(0, tri(5.95, 7.7), M.paint, 0.15);
  gableX(11, tri(5.95), M.brick);
  gableX(17.85, [[-8, WH], [8, WH], [0, 5.42]], M.brick);

  // Clerestory monitor
  [-2.2, 2.2].forEach(z => {
    box(20, 0.35, 0.16, M.siding, -5, 5.72, z);
    box(20, 0.28, 0.16, M.siding, -5, 6.8, z);
    for (let x = -15; x <= 5.01; x += 1.25) box(0.12, 0.8, 0.18, M.trim, x, 6.27, z);
    box(20, 0.78, 0.025, M.glass, -5, 6.27, z);
    box(20.2, 0.06, 0.28, M.darkTrim, -5, 5.9, z);
  });
  [-15, 5].forEach(x => gableX(x, [[-2.28, 5.55], [2.28, 5.55], [2.28, 6.95], [0, 7.38], [-2.28, 6.95]], M.siding, 0.18));
  slopeZ(-15.4, 5.4, -2.7, 6.93, 0, 7.45);
  slopeZ(-15.4, 5.4, 0, 7.45, 2.7, 6.93);
  ridge(-15.4, 5.4, 7.45);

  // Entry cross-gable (grey lap siding)
  const entry = new THREE.Shape([[6, WH], [12, WH], [12, 5.2], [9, 6.35], [6, 5.2]].map(p => new THREE.Vector2(...p)));
  add(new THREE.ExtrudeGeometry(entry, { depth: 0.3, bevelEnabled: false }), M.siding, 0, 0, 7.75);
  [[5.6, 9, 5.12, 6.45], [9, 12.4, 6.45, 5.12]].forEach(([x0, x1, y0, y1]) => {
    const len = Math.hypot(x1 - x0, y1 - y0);
    const s = box(len, 0.13, 5.9, M.roof, (x0 + x1) / 2, (y0 + y1) / 2, 5.75);
    s.rotation.z = Math.atan2(y1 - y0, x1 - x0);
    tube([x0, y0, 8.72], [x1, y1, 8.72], 0.08, M.trim);
    for (let z = 3; z <= 8.6; z += 0.5) tube([x0, y0 + 0.09, z], [x1, y1 + 0.09, z], 0.022, M.roof);
  });
  box(0.3, 0.14, 5.9, M.steel, 9, 6.56, 5.75);
  [8, 9, 10].forEach(x => {
    box(0.82, 0.72, 0.06, M.darkTrim, x, 4.92, 8.07);
    box(0.7, 0.6, 0.02, M.carGlass, x, 4.92, 8.11);
  });

  // Canopy with columns, ceiling and sign
  box(6, 0.16, 3.6, M.roof, 9, 3.62, 9.8);
  box(6.1, 0.42, 0.14, M.trim, 9, 3.36, 11.6);
  [6, 12].forEach(x => box(0.14, 0.42, 3.6, M.trim, x, 3.36, 9.8));
  box(5.8, 0.06, 3.4, M.ceiling, 9, 3.2, 9.7);
  [6.35, 11.65].forEach(x => {
    box(0.45, 0.8, 0.45, M.brick, x, 0.4, 11.25, root, true);
    box(0.55, 0.1, 0.55, M.concrete, x, 0.85, 11.25);
    box(0.26, 2.3, 0.26, M.trim, x, 2.05, 11.25, root, true);
    box(0.4, 0.1, 0.4, M.trim, x, 3.14, 11.25);
  });
  add(new THREE.PlaneGeometry(4.8, 0.55), textMaterial(['ANIMAL SHELTER'], 4.8, 0.55, '#24414c', '#ffffff'), 9, 3.37, 11.68);

  // Gutters, downspouts, roof vents, exhaust fans
  [-8.62, 8.62].forEach(z => tube([-18.5, 4.27, z], [18.5, 4.27, z], 0.09, M.darkTrim));
  [-17.6, -0.5, 17.6].forEach(x => [-1, 1].forEach(s => {
    tube([x, 4.25, s * 8.58], [x, 3.9, s * 8.17], 0.055, M.darkTrim);
    tube([x, 3.9, s * 8.17], [x, 0.2, s * 8.17], 0.055, M.darkTrim);
    tube([x, 0.2, s * 8.17], [x, 0.08, s * 8.5], 0.055, M.darkTrim);
  }));
  [[-12, -5], [-6, -5], [1, -5], [14, -3]].forEach(([x, z]) => {
    const y = x > 11 ? 5.45 - Math.abs(z) * 0.128 : yMain(z);
    cyl(0.18, 0.18, 0.6, M.steel, x, y + 0.3, z);
    cyl(0.34, 0.3, 0.14, M.steel, x, y + 0.66, z);
  });
  [8, 16].forEach((x, i) => {
    const y = i ? 5.0 : 5.2;
    box(0.9, 0.5, 0.9, M.steel, x, y, -3.8);
    cyl(0.42, 0.48, 0.25, M.darkTrim, x, y + 0.36, -3.8);
  });

  /* ════════════════ DOORS ════════════════ */
  makeDoor({ x: 9, z: 7.85, w: 2.4, h: 2.7, type: 'slide', style: 'glass' });
  makeDoor({ x: -17.85, z: 0, axis: 'z', w: 1.3, style: 'metal', swing: 1 });
  makeDoor({ x: 15.5, z: -7.85, w: 1.2, style: 'metal', swing: -1 });

  /* ════════════════ INTERIOR PARTITIONS ════════════════ */
  wall('z', 0, -7.7, 7.7, FY, WH, 0.15, M.paint, M.cmu, [hole(2.8, 1.2), win(-2, 1.4, 1.2, 1.1)]);
  windowUnit('z', 0, win(-2, 1.4, 1.2, 1.1), 1, false);
  wall('x', 0, 0.08, 17.7, FY, WH, 0.15, M.paint, M.paint,
    [hole(3.8, 1.1), win(1.5, 1.8, 0.9, 1.5), hole(9, 1.1), hole(15, 1.1)]);
  windowUnit('x', 0, win(1.5, 1.8, 0.9, 1.5), 1, false);
  wall('z', 6, -7.7, -0.08, FY, WH, 0.15, M.paint, M.paint);
  wall('z', 12, -7.7, -0.08, FY, WH, 0.15, M.paint, M.paint);
  wall('z', 12, 0.08, 7.7, FY, WH, 0.15, M.paint, M.paint, [hole(4, 1.1)]);
  makeDoor({ x: 0, z: 2.8, axis: 'z', w: 1.2, swing: 1 });
  makeDoor({ x: 3.8, z: 0, swing: -1 });
  makeDoor({ x: 9, z: 0, swing: -1, hinge: -1 });
  makeDoor({ x: 12, z: 4, axis: 'z', swing: -1 });
  makeDoor({ x: 15, z: 0, swing: -1 });

  // drop ceiling over front-of-house rooms, plus baseboards
  box(17.7, 0.08, 15.4, M.ceiling, 8.93, 3.35, 0);
  [[0.16, -7.64, 5.9, -7.64], [6.1, -7.64, 11.9, -7.64], [12.1, -7.64, 14.85, -7.64], [0.1, 0.1, 3.2, 0.1], [4.4, 0.1, 8.4, 0.1], [9.6, 0.1, 11.9, 0.1]]
    .forEach(([x0, z0, x1]) => box(x1 - x0, 0.12, 0.03, M.darkTrim, (x0 + x1) / 2, FY + 0.06, z0));

  /* ════════════════ KENNEL HALL ════════════════ */
  for (let x = -15; x <= -1; x += 3.5) {           // exposed steel trusses
    tube([x, 4.15, -7.7], [x, 4.15, 7.7], 0.06, M.darkTrim);
    tube([x, 4.2, -7.7], [x, 5.85, 0], 0.05, M.darkTrim);
    tube([x, 5.85, 0], [x, 4.2, 7.7], 0.05, M.darkTrim);
    [-4, 0, 4].forEach(z => tube([x, 4.15, z], [x, yMain(z) - 0.15, z], 0.035, M.darkTrim));
  }
  tube([-17.5, 4.6, -3.5], [-0.3, 4.6, -3.5], 0.28, M.steel);      // HVAC duct
  for (let x = -15; x < 0; x += 3) box(0.6, 0.12, 0.35, M.darkTrim, x, 4.34, -3.5);

  function fencePanel(x0, z0, x1, z1, y, h, mat = M.steel) {       // axis-aligned chain-link panel
    const alongX = Math.abs(x1 - x0) > Math.abs(z1 - z0);
    const len = alongX ? x1 - x0 : z1 - z0;
    if (len < 0.05) return;
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    box(alongX ? len : 0.012, h, alongX ? 0.012 : len, M.chain, cx, y + h / 2, cz, root, true);
    [y + 0.06, y + h].forEach(py => tube([x0, py, z0], [x1, py, z1], 0.025, mat));
    const n = Math.max(1, Math.ceil(len / 2.4));
    for (let i = 0; i <= n; i++) {
      const px = x0 + (x1 - x0) * i / n, pz = z0 + (z1 - z0) * i / n;
      cyl(0.035, 0.035, h + 0.06, mat, px, y + h / 2, pz, root, 8);
    }
  }

  [-1, 1].forEach(side => {                         // two rows of indoor runs
    const zf = side * 5, zb = side * 7.68;
    for (let i = 0; i <= 6; i++) {
      const x = -16.4 + i * 2.4, a = Math.min(zf, zb), b = Math.max(zf, zb);
      box(0.12, 1.1, b - a, M.cmu, x, FY + 0.55, (a + b) / 2, root, true);
      fencePanel(x, a, x, b, FY + 1.1, 1.0);
    }
    for (let i = 0; i < 6; i++) {
      const x0 = -16.4 + i * 2.4, cx = x0 + 1.2;
      fencePanel(x0, zf, cx - 0.5, zf, FY, 2.1);
      fencePanel(cx + 0.5, zf, x0 + 2.4, zf, FY, 2.1);
      makeDoor({ x: cx, z: zf, w: 1.0, h: 2.0, style: 'gate', swing: -side, frame: false });
      rbox(0.95, 0.14, 0.65, 0.06, i % 2 ? M.red : M.blue, cx - 0.45, FY + 0.07, side * 7.1);
      bowl(cx + 0.55, side * 6.0);
      bowl(cx + 0.9, side * 6.0);
      box(0.5, 0.35, 0.02, textMaterial([`K-${side < 0 ? i + 1 : i + 7}`, 'ADOPT ME'], 0.5, 0.35, '#f4f0dc', '#222222'), cx - 0.85, FY + 1.6, zf - side * 0.04);
      if ((i + (side > 0 ? 1 : 0)) % 2 === 0)
        animal(cx - 0.2, FY, side * 6.3, [M.furTan, M.furDark, M.furGrey][i % 3], rr(0.8, 1.15), side < 0 ? rr(-0.4, 0.4) : Math.PI + rr(-0.4, 0.4));
    }
    box(14.4, 0.015, 0.25, M.darkTrim, -9.2, FY + 0.008, side * 4.75);   // trench drain
  });

  // wash station, food cart, hose reel, supplies
  box(1.6, 0.8, 0.8, M.steel, -8, FY + 0.45, 0, root, true);
  box(1.45, 0.06, 0.65, M.carGlass, -8, FY + 0.87, 0);
  tube([-8.7, 1.0, 0], [-8.7, 1.55, 0], 0.025, M.steel); tube([-8.7, 1.55, 0], [-8.35, 1.45, 0], 0.025, M.steel);
  [0.35, 0.95].forEach(y => box(1.2, 0.05, 0.6, M.steel, -4, y, 0, root, true));
  [-4.57, -3.43].forEach(x => [-0.27, 0.27].forEach(z => { tube([x, 0.2, z], [x, 1.1, z], 0.02, M.steel); ball(0.07, M.rubber, x, 0.22, z); }));
  bowl(-4.3, 0, 0.975); bowl(-3.8, 0, 0.975);
  const reel = add(new THREE.TorusGeometry(0.3, 0.09, 10, 28), M.green, -0.2, 1.4, -5.5); reel.rotation.y = Math.PI / 2;
  [-12.5, -12, -11.6].forEach((x, i) => bag(x, 0.2 * (i % 2)));
  bucket(-6.5, 0.6); bucket(-6.1, 0.3, FY, M.yellow); mop(-6.9, 0.2);
  crate(-14.5, -0.3); crate(-14.5, -0.3, FY + 0.6); crate(-13.5, 0.4);
  extinguisher(-0.35, 4.1); extinguisher(-17.45, 1.2);

  /* ════════════════ LOBBY ════════════════ */
  box(3.2, 1.05, 0.7, M.wood, 4, FY + 0.525, 3.4, root, true);     // reception counter
  box(3.4, 0.07, 0.85, M.darkTrim, 4, FY + 1.1, 3.4);
  for (let x = 2.6; x <= 5.5; x += 0.4) box(0.06, 0.9, 0.03, M.trim, x, FY + 0.52, 3.76);
  function monitor(x, y, z, ry = 0) {
    const g = group(x, y, z, root, ry);
    box(0.62, 0.38, 0.04, M.black, 0, 0.3, 0, g);
    box(0.57, 0.33, 0.005, M.screen, 0, 0.3, 0.025, g);
    box(0.05, 0.14, 0.04, M.black, 0, 0.07, 0, g);
    box(0.24, 0.02, 0.16, M.black, 0, 0.01, 0, g);
  }
  monitor(3.3, FY + 1.135, 3.3, Math.PI); monitor(4.7, FY + 1.135, 3.3, Math.PI);
  chair(3.3, 2.4, 0); chair(4.7, 2.4, 0);
  [1.2, 1.9, 2.6, 3.3].forEach(x => chair(x, 6.9, Math.PI, FY, M.slate));
  [10.6, 11.3].forEach(x => chair(x, 1.0, 0, FY, M.slate));
  box(0.9, 0.06, 0.6, M.wood, 4.6, FY + 0.45, 6.4, root, true);
  [-0.38, 0.38].forEach(dx => box(0.05, 0.42, 0.5, M.darkTrim, 4.6 + dx, FY + 0.21, 6.4));
  const board = add(new THREE.PlaneGeometry(2.4, 1.3), textMaterial(['MEET YOUR NEW FRIEND', 'ADOPTIONS • LOST & FOUND', 'OPEN DAILY 10–6'], 2.4, 1.3, '#2d5a52', '#fff6dd'), 0.09, 2.0, 5.5);
  board.rotation.y = Math.PI / 2;
  [1.4, 2.2].forEach((z, i) => { box(0.04, 0.6, 0.5, M.wood, 11.9, 1.8, z); box(0.02, 0.48, 0.4, i ? M.blue : M.green, 11.87, 1.8, z); });
  box(2.2, 0.02, 1.1, M.rubber, 9, FY + 0.012, 7.0);
  extinguisher(11.6, 7.3);
  function plant(x, z) {
    cyl(0.25, 0.18, 0.45, M.darkTrim, x, FY + 0.22, z);
    foliage(x, FY + 0.85, z, 0.38, 0.45, 220, 0.11, M.leaf);
    blocker(0.5, 1.2, 0.5, x, FY + 0.6, z);
  }
  plant(0.6, 7.2); plant(11.4, 6.3);

  /* ════════════════ CAT ROOM ════════════════ */
  for (let c = 0; c < 5; c++) for (let r = 0; r < 3; r++) {      // cat condo wall
    const x = 0.75 + c * 1.02, y = FY + 0.2 + r * 0.72, z = -7.3;
    box(1.0, 0.05, 0.7, M.trim, x, y, z);
    box(1.0, 0.7, 0.04, M.paint, x, y + 0.36, z - 0.33);
    [-0.49, 0.49].forEach(dx => box(0.03, 0.7, 0.7, M.trim, x + dx, y + 0.36, z));
    box(0.96, 0.67, 0.008, M.chain, x, y + 0.36, z + 0.35);
    if ((c * 2 + r) % 3 === 0) animal(x, y + 0.03, z, [M.furTan, M.furDark, M.furGrey][(c + r) % 3], 0.48, 0.6, true);
  }
  box(5.1, 0.05, 0.7, M.trim, 2.79, FY + 2.36, -7.3);
  blocker(5.1, 2.4, 0.7, 2.79, FY + 1.2, -7.3);
  const post = (x, z, h) => { cyl(0.08, 0.08, h, M.furTan, x, FY + h / 2, z); cyl(0.28, 0.28, 0.07, M.furGrey, x, FY + h, z); };
  post(1, -3, 1.5); post(1.5, -3.4, 0.9); post(1.2, -2.5, 0.45);
  animal(1, FY + 1.54, -3, M.furTan, 0.5, 1, true);
  animal(3.4, FY, -3.6, M.furGrey, 0.5, -0.7, true);
  chair(4.8, -2.5, -1.2); crate(5.3, -5.5); bowl(2.5, -4.5); bowl(2.9, -4.5);

  /* ════════════════ EXAM ROOM ════════════════ */
  box(1.4, 0.07, 0.75, M.steel, 9, FY + 0.95, -3.8, root, true);
  cyl(0.12, 0.3, 0.9, M.darkTrim, 9, FY + 0.47, -3.8);
  box(4.4, 0.85, 0.65, M.trim, 9, FY + 0.425, -7.35, root, true);
  box(4.5, 0.06, 0.72, M.darkTrim, 9, FY + 0.88, -7.33);
  for (let x = 7.1; x < 11; x += 0.73) box(0.03, 0.18, 0.02, M.steel, x, FY + 0.6, -7.01);
  [7.1, 10.9].forEach(x => {
    box(1.2, 0.8, 0.35, M.trim, x, 2.45, -7.52);
    box(0.5, 0.65, 0.01, M.glass, x - 0.27, 2.45, -7.33);
    [-0.35, -0.15, 0.2, 0.4].forEach(dx => cyl(0.05, 0.05, 0.18, M.orange, x + dx, 2.28, -7.34));
  });
  cyl(0.2, 0.2, 0.03, M.steel, 8.2, FY + 0.93, -7.3);
  tube([9, 3.3, -3.8], [9, 2.6, -3.8], 0.03, M.steel);
  cyl(0.12, 0.3, 0.2, M.trim, 9, 2.55, -3.8); cyl(0.24, 0.24, 0.02, M.lamp, 9, 2.44, -3.8);
  chair(7, -2.2, 1.2); bucket(10.9, -1.0, FY, M.red); extinguisher(6.35, -0.6);
  prop('scale', 10.8, FY, -4.8, g => { rbox(0.8, 0.08, 0.55, 0.03, M.steel, 0, 0.04, 0, g); box(0.2, 0.03, 0.08, M.screen, 0, 0.09, 0.22, g); });

  /* ════════════════ OFFICE ════════════════ */
  [[13.5, 2], [16.4, 6]].forEach(([x, z]) => {
    box(1.7, 0.06, 0.8, M.wood, x, FY + 0.76, z, root, true);
    [-0.8, 0.8].forEach(dx => box(0.05, 0.74, 0.75, M.darkTrim, x + dx, FY + 0.37, z));
    monitor(x, FY + 0.79, z - 0.15);
    box(0.45, 0.02, 0.16, M.black, x, FY + 0.8, z + 0.18);
    chair(x, z + 0.75, Math.PI, FY, M.black);
    prop('clipboard', x + 0.55, FY + 0.79, z + 0.1, g => { box(0.23, 0.015, 0.31, M.wood, 0, 0.008, 0, g); box(0.2, 0.004, 0.27, M.line, 0, 0.018, 0, g); });
  });
  for (let z = 0.8; z <= 3; z += 0.55) {                      // filing cabinets
    box(0.6, 1.35, 0.5, M.slate, 17.35, FY + 0.675, z, root, true);
    [0.3, 0.72, 1.14].forEach(y => box(0.02, 0.04, 0.18, M.steel, 17.04, FY + y, z));
  }
  plant(12.6, 7.1);

  /* ════════════════ STAFF / LAUNDRY / STORAGE ════════════════ */
  [12.6, 13.4].forEach(x => {                                 // washer + dryer
    rbox(0.75, 0.95, 0.7, 0.04, M.white, x, FY + 0.48, -7.3);
    add(new THREE.TorusGeometry(0.22, 0.04, 8, 24), M.steel, x, FY + 0.48, -6.94);
    add(new THREE.CircleGeometry(0.21, 24), M.carGlass, x, FY + 0.48, -6.93);
    blocker(0.75, 0.95, 0.7, x, FY + 0.48, -7.3);
  });
  [0.15, 0.85, 1.55, 2.25].forEach(y => box(0.6, 0.04, 4, M.steel, 17.35, FY + y, -4));
  [-6, -4, -2].forEach(z => [17.08, 17.62].forEach(x => tube([x, FY, z], [x, FY + 2.3, z], 0.022, M.steel)));
  blocker(0.6, 2.3, 4, 17.35, FY + 1.15, -4);
  for (let z = -5.7; z < -2; z += 0.8) { bag(17.35, z, FY + 0.17); bucket(17.35, z, FY + 0.87, z < -4 ? M.blue : M.trim); }
  for (let z = -6.8; z < -2.5; z += 0.55) {                   // lockers
    box(0.5, 1.9, 0.52, M.blue, 12.38, FY + 0.95, z, root, true);
    [1.6, 1.66, 1.72].forEach(y => box(0.02, 0.02, 0.3, M.black, 12.64, FY + y, z));
    box(0.04, 0.12, 0.03, M.steel, 12.65, FY + 1.0, z + 0.17);
  }
  mop(13, -1); bucket(13.4, -0.9, FY, M.yellow); crate(14.3, -4); extinguisher(16.4, -0.4);

  /* ════════════════ SITE ════════════════ */
  function slab(x0, x1, z0, z1, top, mat, walk = true) {
    const m = box(x1 - x0, 0.2, z1 - z0, mat, (x0 + x1) / 2, top - 0.1, (z0 + z1) / 2);
    if (walk) walkables.push(m);
    return m;
  }
  slab(-38, 34, -18, 49, 0, M.grass);
  slab(-15, 27, 13.2, 34, 0.02, M.asphalt);
  slab(27, 33, 13.2, 40, 0.019, M.asphalt);
  slab(-38, 34, 40, 47, 0.025, M.asphalt);                      // street
  slab(-18, 25, 11.6, 13.2, 0.09, M.concrete);                  // front walk
  slab(-18, -16.2, 13.2, 36, 0.09, M.concrete);
  slab(-38, 34, 37.6, 39.4, 0.09, M.concrete);
  [39.7, 47.1].forEach(z => box(72, 0.16, 0.25, M.concrete, -2, 0.08, z));
  for (let x = -36; x < 34; x += 4) box(2, 0.006, 0.12, M.yellow, x, 0.03, 43.5);

  // entry ramp (sloped, walkable)
  const ramp = box(4.4, 0.08, 3.62, M.concrete, 9, (FY + 0.09) / 2 - 0.04, 9.8);
  ramp.rotation.x = Math.atan2(FY - 0.09, 3.6); walkables.push(ramp);

  // parking striping, wheel stops, accessible stalls, arrow
  const paint = (w, d, x, z, mat = M.line, ry = 0) => { const m = box(w, 0.006, d, mat, x, 0.026, z); m.rotation.y = ry; return m; };
  for (let x = -12; x <= 24; x += 3.6) { paint(0.12, 5.4, x, 16.1); paint(0.12, 5.4, x, 28.6); }
  for (let x = -6.6; x <= 22.2; x += 3.6) rbox(1.9, 0.14, 0.22, 0.04, M.concrete, x, 0.09, 13.8);
  [-10.2, -3].forEach(x => {
    paint(2.4, 2.4, x, 16, M.blue);
    const icon = add(new THREE.PlaneGeometry(1.8, 1.8), textMaterial(['♿'], 1.8, 1.8, '#2465a8', '#ffffff'), x, 0.033, 16);
    icon.rotation.x = -Math.PI / 2; icon.castShadow = false;
  });
  for (let z = 14; z < 19; z += 0.9) paint(3.9, 0.1, -6.6, z, M.line, 0.75);
  paint(3, 0.22, -6, 22.5);
  [-1, 1].forEach(s => paint(1.1, 0.22, -7.15, 22.5 + s * 0.35, M.line, s * 0.7));

  // vehicles
  function vehicle(x, z, ry, paintMat, van) {
    const g = group(x, 0.02, z, root, ry);                     // nose points to local +X
    const side = (pts, width, mat, bevel = 0.08) => {
      const s = new THREE.Shape(pts.map(p => new THREE.Vector2(...p)));
      const geo = new THREE.ExtrudeGeometry(s, { depth: width - bevel * 2, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 3 });
      geo.translate(0, 0, -(width - bevel * 2) / 2);
      return add(geo, mat, 0, 0, 0, g);
    };
    if (van) {
      side([[-2.6, 0.45], [2.55, 0.45], [2.65, 1.05], [2.1, 1.35], [1.4, 2.25], [-2.55, 2.3], [-2.65, 1.9]], 2.05, paintMat, 0.1);
      [-1.04, 1.04].forEach(dz => side([[0.55, 1.4], [1.9, 1.4], [1.38, 2.08], [0.55, 2.08]], 0.03, M.carGlass, 0.008).position.z = dz);
      const ws = box(0.04, 0.95, 1.8, M.carGlass, 1.83, 1.82, 0, g); ws.rotation.z = 0.66;
      [-1.04, 1.04].forEach(dz => [-0.9, 0.45].forEach(dx => box(0.025, 1.55, 0.015, M.darkTrim, dx, 1.35, dz, g)));
    } else {
      side([[-2.2, 0.38], [2.2, 0.38], [2.3, 0.82], [1.95, 0.98], [-2.15, 1.05], [-2.28, 0.8]], 1.85, paintMat, 0.12);
      side([[-1.45, 1.05], [1.05, 1.02], [0.38, 1.54], [-0.8, 1.56]], 1.65, M.carGlass, 0.05);
      side([[-0.88, 1.52], [0.42, 1.51], [0.2, 1.63], [-0.66, 1.64]], 1.62, paintMat, 0.05);
      [-0.83, 0.83].forEach(dz => tube([-0.2, 1.03, dz], [-0.2, 1.55, dz], 0.035, paintMat, g));
    }
    const half = van ? 1.02 : 0.93, len = van ? 2.62 : 2.27;
    [-len * 0.63, len * 0.65].forEach(wx => [-half, half].forEach(wz => {
      const t = cyl(0.38, 0.38, 0.26, M.rubber, wx, 0.38, wz, g, 28); t.rotation.x = Math.PI / 2;
      const r = cyl(0.23, 0.23, 0.28, M.steel, wx, 0.38, wz, g, 20); r.rotation.x = Math.PI / 2;
      const h = cyl(0.07, 0.07, 0.3, M.darkTrim, wx, 0.38, wz, g, 10); h.rotation.x = Math.PI / 2;
    }));
    [-1, 1].forEach(s => {
      rbox(0.08, 0.16, 0.38, 0.03, M.trim, len + 0.04, 0.82, s * 0.62, g);
      rbox(0.08, 0.2, 0.3, 0.03, M.red, -len - 0.04, 0.9, s * 0.65, g);
      rbox(0.18, 0.2, 0.16, 0.05, M.black, van ? 1.75 : 0.95, van ? 1.45 : 1.12, s * (half + 0.14), g);
    });
    [-len, len].forEach(bx => rbox(0.22, 0.24, half * 1.9, 0.07, M.darkTrim, bx, 0.52, 0, g));
    // vehicle footprint (all parked square to the lot)
    blocker(van ? 2.2 : 2.0, van ? 2.3 : 1.6, len * 2 + 0.2, x, van ? 1.15 : 0.8, z);
  }
  vehicle(1.8, 16.5, Math.PI / 2, M.white, true);              // vans & cars nose toward building
  vehicle(5.4, 16.6, Math.PI / 2, M.white, true);
  vehicle(16.2, 16.6, Math.PI / 2, M.white, true);
  vehicle(19.8, 16.3, Math.PI / 2, M.navy, false);
  vehicle(12.6, 28.5, -Math.PI / 2, M.slate, false);
  vehicle(19.8, 28.3, -Math.PI / 2, M.navy, false);
  vehicle(23.4, 28.4, -Math.PI / 2, M.maroon, false);

  // vegetation (instanced leaf cards)
  function foliage(x, y, z, rx, ry, count, size, mat) {
    const geo = new THREE.CircleGeometry(size, 5); geo.scale(1, 0.55, 1);
    const im = new THREE.InstancedMesh(geo, mat, count), d = new THREE.Object3D();
    for (let i = 0; i < count; i++) {
      const u = rr(-1, 1), a = rr(0, Math.PI * 2), r = Math.cbrt(rnd()), q = Math.sqrt(1 - u * u);
      d.position.set(q * Math.cos(a) * rx * r, u * ry * r, q * Math.sin(a) * rx * r);
      d.rotation.set(rr(-1.5, 1.5), rr(0, 6.3), rr(-1, 1));
      d.updateMatrix(); im.setMatrixAt(i, d.matrix);
    }
    im.position.set(x, y, z); im.castShadow = im.receiveShadow = true;
    root.add(im);
  }
  function tree(x, z, s = 1) {
    cyl(0.07 * s, 0.14 * s, 2.4 * s, M.trunk, x, 1.2 * s, z);
    for (let i = 0; i < 5; i++) tube([x, (1.5 + i * 0.22) * s, z], [x + rr(-0.8, 0.8) * s, (2.6 + i * 0.25) * s, z + rr(-0.8, 0.8) * s], 0.03 * s, M.trunk);
    foliage(x, 3.1 * s, z, 1.3 * s, 1.5 * s, 1100, 0.13, rnd() > 0.5 ? M.leaf : M.leaf2);
    blocker(0.3, 2.4, 0.3, x, 1.2, z);
  }
  function island(x, z, w, d) {
    rbox(w + 0.25, 0.16, d + 0.25, 0.07, M.concrete, x, 0.08, z);
    box(w, 0.03, d, M.mulch, x, 0.175, z);
  }
  island(-13.5, 16.2, 2.4, 5); tree(-13.5, 16.2);
  island(9, 28.6, 2.4, 5); tree(9, 28.6);
  island(1, 33, 8, 1.8); tree(1, 33, 1.1);
  island(25.5, 16.2, 2.4, 5); tree(25.5, 16.2, 0.9);
  [[-1.5, 6.6], [14.8, 7]].forEach(([x, w]) => {               // foundation planting
    box(w, 0.1, 1.8, M.mulch, x + (x > 0 ? 0 : 0), 0.05, 9.3);
    for (let i = -w / 2 + 0.5; i < w / 2; i += 0.85) foliage(x + i, 0.4, 9.3 + rr(-0.3, 0.3), 0.4, 0.35, 180, 0.09, i % 1.7 < 0.85 ? M.leaf : M.leaf2);
  });
  box(12, 0.1, 1.8, M.mulch, -11.5, 0.05, 9.3);
  for (let x = -17; x < -6; x += 1.25) foliage(x, 0.38, 9.3, 0.45, 0.33, 170, 0.09, M.leaf);
  tree(-15.5, 27, 1.2); tree(-28, 22, 1.4); tree(-33, -15, 1.7); tree(-12, -14, 1.6); tree(6, -15, 1.8); tree(25, -10, 1.6); tree(29, 4, 1.3);

  /* ── outdoor kennel runs (left of building) ── */
  slab(-31.4, -18, -7.8, 7.8, 0.08, M.concrete);
  [-1, 1].forEach(side => {
    const zi = side * 1.3, zo = side * 7.2;
    for (let i = 0; i <= 6; i++) fencePanel(-31 + i * 2, Math.min(zi, zo), -31 + i * 2, Math.max(zi, zo), 0.08, 1.9);
    fencePanel(-31, zo, -19, zo, 0.08, 1.9);
    for (let i = 0; i < 6; i++) {
      const x0 = -31 + i * 2;
      fencePanel(x0, zi, x0 + 0.5, zi, 0.08, 1.9); fencePanel(x0 + 1.5, zi, x0 + 2, zi, 0.08, 1.9);
      makeDoor({ x: x0 + 1, z: zi, y: 0.08, w: 1.0, h: 1.85, style: 'gate', swing: -side, frame: false });
      bowl(x0 + 0.4, side * 2.0, 0.08);
      if (i % 3 === 1) animal(x0 + 1, 0.08, side * 4.5, i > 2 ? M.furTan : M.furDark, 1, rr(0, 6));
      if (i % 2 === 0) {                                        // dog house
        box(1.0, 0.65, 0.9, M.wood, x0 + 1, 0.4, side * 6.4, root, true);
        slopeZ(x0 + 0.4, x0 + 1.6, side * 6.4 - 0.6, 0.72, side * 6.4, 1.05);
        slopeZ(x0 + 0.4, x0 + 1.6, side * 6.4, 1.05, side * 6.4 + 0.6, 0.72);
        box(0.42, 0.45, 0.02, M.black, x0 + 1, 0.33, side * 5.94);
      }
    }
  });
  // dark-green perimeter fence with a walk gate
  fencePanel(-35, -10.5, -18.2, -10.5, 0, 2.2, M.fencePost);
  fencePanel(-35, -10.5, -35, 11, 0, 2.2, M.fencePost);
  fencePanel(-35, 11, -23, 11, 0, 2.2, M.fencePost);
  fencePanel(-21.8, 11, -18.2, 11, 0, 2.2, M.fencePost);
  fencePanel(-18.2, -10.5, -18.2, -8.1, 0, 2.2, M.fencePost);
  fencePanel(-18.2, 8.1, -18.2, 11, 0, 2.2, M.fencePost);
  makeDoor({ x: -22.4, z: 11, y: 0.03, w: 1.2, h: 2.1, style: 'gate', frame: false });
  crate(-32.5, -3, 0); bucket(-32.3, 2, 0); cone(-32.8, 4, 0); bag(-32.4, -1, 0);

  /* ── yard equipment ── */
  [[-8, -9.2], [-5.8, -9.2], [3, -9.2]].forEach(([x, z]) => {  // condensers
    box(1.5, 0.12, 1.3, M.concrete, x, 0.06, z);
    rbox(1.2, 1.0, 1.0, 0.08, M.steel, x, 0.62, z);
    for (let y = 0.3; y < 1; y += 0.09) box(1.05, 0.025, 0.01, M.darkTrim, x, y, z - 0.505);
    cyl(0.36, 0.36, 0.04, M.black, x, 1.14, z);
    tube([x, 0.5, z + 0.5], [x, 0.9, -8.02], 0.035, M.black);
    blocker(1.2, 1.1, 1.0, x, 0.55, z);
  });
  const tank = add(new THREE.CapsuleGeometry(0.6, 2, 8, 24), M.white, 8, 0.95, -11); tank.rotation.z = Math.PI / 2;
  [7.2, 8.8].forEach(x => box(0.2, 0.4, 1, M.concrete, x, 0.2, -11));
  blocker(3.3, 1.55, 1.2, 8, 0.78, -11);
  slab(17.5, 23, -13, -8.5, 0.06, M.concrete);
  rbox(2.6, 1.4, 1.6, 0.08, M.green, 20.5, 0.9, -11);          // dumpster
  [-0.66, 0.66].forEach(dx => rbox(1.28, 0.1, 1.7, 0.04, M.black, 20.5 + dx, 1.66, -11));
  for (let x = 19.4; x <= 21.7; x += 0.55) box(0.08, 1.2, 0.04, M.green, x, 0.9, -10.18);
  blocker(2.6, 1.7, 1.6, 20.5, 0.85, -11);
  box(0.3, 0.6, 0.2, M.slate, -1.5, 1.4, -8.12);               // meter + conduit
  tube([-1.5, 1.7, -8.1], [-1.5, 4, -8.1], 0.03, M.steel);

  // bench, bin, monument sign, cones
  [0.48, 0.56].forEach((y, i) => box(1.7, 0.05, 0.2, M.wood, -1.2, y - i * 0.08, 10.45 + i * 0.22));
  box(1.7, 0.3, 0.06, M.wood, -1.2, 0.85, 10.3);
  [-1.95, -0.45].forEach(x => { box(0.08, 0.48, 0.55, M.darkTrim, x, 0.25, 10.55); tube([x, 0.4, 10.35], [x, 1.0, 10.28], 0.03, M.darkTrim); });
  blocker(1.7, 1, 0.55, -1.2, 0.5, 10.5);
  prop('trashBin', 0.6, 0.05, 10.6, g => { cyl(0.3, 0.26, 0.85, M.darkTrim, 0, 0.425, 0, g); cyl(0.33, 0.33, 0.08, M.steel, 0, 0.89, 0, g); });
  box(3.6, 1.3, 0.45, M.brick, -8, 0.65, 35.5, root, true);
  box(3.8, 0.14, 0.6, M.concrete, -8, 1.37, 35.5);
  add(new THREE.PlaneGeometry(3.1, 0.9), textMaterial(['ANIMAL SHELTER', 'POUND • ADOPTION CENTER'], 3.1, 0.9, '#e9e4d4', '#263f36'), -8, 0.7, 35.74);
  cone(-12, 19.5); cone(-1, 19.5); cone(14, -9.5, 0); cone(12.4, 12.4, 0.09);

  /* ════════════════ LIGHTING ════════════════ */
  const lights = [];
  function light(parent, x, y, z, color, day, night, dist) {
    const l = new THREE.PointLight(color, day, dist, 2);
    l.position.set(x, y, z); parent.add(l); lights.push({ l, day, night });
  }
  [-13.5, -8.5, -3.5].forEach(x => {                           // hanging bay lights
    tube([x, 5.4, 0], [x, 4.1, 0], 0.015, M.black);
    cyl(0.12, 0.45, 0.3, M.darkTrim, x, 3.95, 0);
    cyl(0.4, 0.4, 0.03, M.lamp, x, 3.79, 0);
    light(interiorLights, x, 3.6, 0, '#fff0d8', 14, 28, 16);
  });
  [[3, 4], [9, 4], [3, -4], [9, -4], [15, 4], [15, -4]].forEach(([x, z]) => {
    [-1.3, 1.3].forEach(dx => { box(1.25, 0.04, 0.65, M.darkTrim, x + dx, 3.29, z); box(1.15, 0.02, 0.55, M.lamp, x + dx, 3.265, z); });
    light(interiorLights, x, 2.9, z, '#f4f6ff', 8, 14, 10);
  });
  function sconce(x, y, z) { rbox(0.28, 0.2, 0.16, 0.04, M.darkTrim, x, y, z); ball(0.07, M.porch, x, y - 0.11, z); }
  sconce(6.3, 2.8, 8.1); sconce(11.6, 2.8, 8.1); sconce(-18.1, 2.9, 0); sconce(15.5, 2.9, -8.1);
  [7.6, 10.4].forEach(x => cyl(0.14, 0.14, 0.03, M.porch, x, 3.16, 9.8));
  light(exteriorLights, 9, 3.0, 9.8, '#ffd9a0', 0, 22, 12);
  light(exteriorLights, -18.8, 2.7, 0, '#ffd9a0', 0, 14, 12);
  light(exteriorLights, 15.5, 2.7, -8.8, '#ffd9a0', 0, 14, 12);
  [[-12.5, 23], [8, 22], [25.5, 23]].forEach(([x, z]) => {     // lot lamps
    cyl(0.28, 0.32, 0.45, M.concrete, x, 0.22, z);
    cyl(0.07, 0.1, 5.4, M.darkTrim, x, 3.1, z);
    rbox(0.8, 0.18, 0.4, 0.06, M.darkTrim, x, 5.85, z);
    box(0.6, 0.02, 0.28, M.porch, x, 5.75, z);
    blocker(0.5, 3, 0.5, x, 1.5, z);
    light(exteriorLights, x, 5.5, z, '#ffe2b5', 0, 90, 26);
  });

  /* ════════════════ FINALISE ════════════════ */
  root.position.copy(position);
  root.rotation.y = rotationY;                  // use multiples of PI/2 for tight AABBs
  scene.add(root);
  root.updateMatrixWorld(true);

  const colliders = solids.map(m => new THREE.Box3().setFromObject(m));
  const refresh = d => d.leaves.forEach((l, i) => { l.updateWorldMatrix(true, true); d.boxes[i].setFromObject(l); });
  doors.forEach(d => { refresh(d); colliders.push(...d.boxes); });

  function update(dt) {
    for (const d of doors) {
      if (d.t === d.target) continue;
      d.t = THREE.MathUtils.clamp(d.t + Math.sign(d.target - d.t) * dt * 1.8, 0, 1);
      const k = THREE.MathUtils.smoothstep(d.t, 0, 1);
      d.leaves.forEach(l => {
        if (l.userData.openX !== undefined) l.position.x = THREE.MathUtils.lerp(l.userData.closedX, l.userData.openX, k);
        else l.rotation.y = l.userData.openAngle * k;
      });
      // boxes are disabled mid-motion so a sweeping AABB never traps the player
      if (d.t === d.target) refresh(d); else d.boxes.forEach(b => b.makeEmpty());
    }
  }

  const ray = new THREE.Raycaster();
  function interact(camera, maxDistance = 3) {  // call on 'E'
    ray.setFromCamera(new THREE.Vector2(), camera);
    ray.far = maxDistance;
    let o = ray.intersectObject(root, true).find(h => h.object.visible)?.object;
    while (o && o !== root) {
      if (o.userData.interactive === 'door') { o.userData.toggle(); return true; }
      o = o.parent;
    }
    return false;
  }

  function setTimeOfDay(hour) {                 // 0..24
    const night = THREE.MathUtils.clamp((0.3 - Math.sin((hour - 6) / 12 * Math.PI)) / 0.5, 0, 1);
    lights.forEach(e => { e.l.intensity = THREE.MathUtils.lerp(e.day, e.night, night); });
    M.porch.emissiveIntensity = night * 3;
    M.lamp.emissiveIntensity = 0.8 + night * 0.8;
  }

  return { group: root, colliders, walkables, pickables, doors, interiorLights, exteriorLights, update, interact, setTimeOfDay };
}