import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

/* =====================================================================
   PROCEDURAL PBR TEXTURES
   ===================================================================== */
let seed = 1337;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

function canvas(w, h = w) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

function speckle(g, S, n, colors, max = 3, alpha = 0.25) {
  g.globalAlpha = alpha;
  for (let i = 0; i < n; i++) {
    g.fillStyle = colors[(rnd() * colors.length) | 0];
    g.fillRect(rnd() * S, rnd() * S, 1 + rnd() * max, 1 + rnd() * max);
  }
  g.globalAlpha = 1;
}

function normalFromHeight(src, strength) {
  const S = src.width;
  const h = src.getContext('2d').getImageData(0, 0, S, S).data;
  const out = canvas(S), g = out.getContext('2d'), img = g.createImageData(S, S);
  const at = (x, y) => h[(((y + S) % S) * S + ((x + S) % S)) * 4] / 255;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const nx = (at(x - 1, y) - at(x + 1, y)) * strength;
    const ny = (at(x, y + 1) - at(x, y - 1)) * strength;
    const l = Math.hypot(nx, ny, 1), i = (y * S + x) * 4;
    img.data[i] = (nx / l * 0.5 + 0.5) * 255;
    img.data[i + 1] = (ny / l * 0.5 + 0.5) * 255;
    img.data[i + 2] = (1 / l * 0.5 + 0.5) * 255;
    img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return out;
}

const grey = v => `rgb(${v},${v},${v})`;

/** Returns a MeshStandardMaterial with map, normalMap, roughnessMap and metalnessMap. */
function pbr({ size = 512, base, rough = 0.7, metal = 0, strength = 2, draw }) {
  const [c, h, r, m] = [0, 1, 2, 3].map(() => canvas(size));
  const [cg, hg, rg, mg] = [c, h, r, m].map(x => x.getContext('2d', { willReadFrequently: true }));
  const fill = (g, s) => { g.fillStyle = s; g.fillRect(0, 0, size, size); };
  fill(cg, base); fill(hg, grey(128)); fill(rg, grey(rough * 255 | 0)); fill(mg, grey(metal * 255 | 0));
  draw?.(cg, hg, rg, mg, size);
  const tex = (cv, srgb) => {
    const t = new THREE.CanvasTexture(cv);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  return new THREE.MeshStandardMaterial({
    map: tex(c, true), normalMap: tex(normalFromHeight(h, strength)),
    roughnessMap: tex(r), metalnessMap: tex(m), roughness: 1, metalness: 1
  });
}

/** Rectangular panel / tile joints across colour, height and roughness. */
function joints(cg, hg, rg, S, nx, ny, col, width = 4) {
  for (let i = 0; i <= nx; i++) {
    const x = i * S / nx - width / 2;
    cg.fillStyle = col; cg.fillRect(x, 0, width, S);
    hg.fillStyle = grey(40); hg.fillRect(x, 0, width, S);
    rg.fillStyle = grey(220); rg.fillRect(x, 0, width, S);
  }
  for (let j = 0; j <= ny; j++) {
    const y = j * S / ny - width / 2;
    cg.fillStyle = col; cg.fillRect(0, y, S, width);
    hg.fillStyle = grey(40); hg.fillRect(0, y, S, width);
    rg.fillStyle = grey(220); rg.fillRect(0, y, S, width);
  }
}

/** Weathering: vertical rain streaks. */
function streaks(g, S, n) {
  for (let i = 0; i < n; i++) {
    const x = rnd() * S, y = rnd() * S, len = 30 + rnd() * 180;
    const gr = g.createLinearGradient(0, y, 0, y + len);
    gr.addColorStop(0, 'rgba(60,55,45,0.10)'); gr.addColorStop(1, 'rgba(60,55,45,0)');
    g.fillStyle = gr; g.fillRect(x, y, 2 + rnd() * 5, len);
  }
}

function makeMaterials() {
  const panel = (base, joint, metal, rough) => pbr({
    size: 1024, base, metal, rough, strength: 3,
    draw: (c, h, r, m, S) => {
      speckle(c, S, 9000, ['#ffffff', '#777777'], 2, 0.08);
      streaks(c, S, 45);
      joints(c, h, r, S, 3, 4, joint, 5);
    }
  });
  const grain = (base, cols, rough, strength, n = 30000, extra) => pbr({
    base, rough, strength,
    draw: (c, h, r, m, S) => {
      speckle(c, S, n, cols, 3, 0.35);
      speckle(h, S, n, ['#404040', '#c0c0c0'], 3, 0.5);
      extra?.(c, h, r, m, S);
    }
  });
  const ribbed = (base, ribs, rough, metal) => pbr({
    base, rough, metal, strength: 4,
    draw: (c, h, r, m, S) => {
      for (let y = 0; y < S; y++) {
        h.fillStyle = grey(128 + Math.sin(y / S * Math.PI * 2 * ribs) * 90 | 0);
        h.fillRect(0, y, S, 1);
      }
      streaks(c, S, 30);
      speckle(c, S, 2500, ['#333333', '#ffffff'], 2, 0.12);
    }
  });
  const std = (color, roughness = 0.5, metalness = 0, extra = {}) =>
    new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });
  const glow = (color, emissive) => std(color, 0.4, 0, { emissive, emissiveIntensity: 1 });

  return {
    panel: panel('#c6c8c8', '#8d9092', 0.25, 0.55),
    charcoal: panel('#3b4046', '#22262a', 0.45, 0.4),
    fascia: panel('#dcdedd', '#a3a6a8', 0.3, 0.42),
    inner: grain('#e4e2dc', ['#ffffff', '#c9c6be'], 0.85, 0.6, 12000),
    block: pbr({
      base: '#b9b8b2', rough: 0.85, strength: 3,
      draw: (c, h, r, m, S) => {
        speckle(c, S, 12000, ['#777', '#eee'], 2, 0.2);
        joints(c, h, r, S, 4, 8, '#96958f', 4);
      }
    }),
    tile: pbr({
      size: 1024, base: '#cfccc5', rough: 0.14, metal: 0.05, strength: 1.5,
      draw: (c, h, r, m, S) => {
        speckle(c, S, 25000, ['#ffffff', '#a8a298', '#8f8a80'], 4, 0.16);
        joints(c, h, r, S, 4, 4, '#9d9a93', 3);
      }
    }),
    epoxy: grain('#777b7d', ['#8a8e90', '#606466'], 0.35, 0.5, 18000, (c, h, r, m, S) => {
      for (let i = 0; i < 28; i++) {
        const x = rnd() * S, y = rnd() * S, R = 8 + rnd() * 40;
        const gr = c.createRadialGradient(x, y, 0, x, y, R);
        gr.addColorStop(0, 'rgba(20,16,10,0.45)'); gr.addColorStop(1, 'rgba(20,16,10,0)');
        c.fillStyle = gr; c.fillRect(x - R, y - R, R * 2, R * 2);
      }
    }),
    asphalt: grain('#55585b', ['#2e3033', '#83868a', '#6c6a66'], 0.92, 2.5, 45000),
    concrete: grain('#aaa89f', ['#8d8b84', '#c6c4bc'], 0.88, 1.5, 22000),
    grass: grain('#506b32', ['#38521f', '#718c42', '#8a8a4c'], 0.95, 3, 45000),
    leaves: grain('#3f5e2b', ['#263f18', '#668540', '#7f9a4c'], 0.9, 5, 30000),
    roof: grain('#8e9293', ['#777b7c', '#a7aaab'], 0.9, 1.5, 20000, (c, h, r, m, S) => streaks(c, S, 25)),
    wood: pbr({
      base: '#8a5d38', rough: 0.45, strength: 1,
      draw: (c, h, r, m, S) => {
        for (let i = 0; i < 500; i++) {
          c.fillStyle = rnd() > 0.5 ? 'rgba(60,35,15,.25)' : 'rgba(200,160,110,.15)';
          c.fillRect(rnd() * S, rnd() * S, 80 + rnd() * 200, 1 + rnd() * 2);
        }
      }
    }),
    door: ribbed('#cdd0d1', 8, 0.45, 0.55),
    hvac: ribbed('#b4b8b8', 24, 0.5, 0.6),
    plate: pbr({
      base: '#777d82', rough: 0.4, metal: 0.85, strength: 3,
      draw: (c, h, r, m, S) => {
        h.strokeStyle = '#eeeeee'; h.lineWidth = 7;
        for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
          const px = x * 32 + 16, py = y * 32 + 16, d = (x + y) % 2 ? 9 : -9;
          h.beginPath(); h.moveTo(px - 9, py - d); h.lineTo(px + 9, py + d); h.stroke();
        }
      }
    }),
    frame: std(0x23272b, 0.35, 0.8),
    steel: std(0x9aa0a6, 0.3, 0.9),
    chrome: std(0xe4e8ec, 0.12, 1),
    rubber: std(0x121314, 0.9),
    plastic: std(0x1c1e21, 0.55),
    white: std(0xf0f0ec, 0.45),
    red: std(0xb51f1c, 0.35, 0.3),
    yellow: std(0xe8b318, 0.5, 0.2),
    orange: std(0xe85d12, 0.55),
    blue: std(0x0b3d86, 0.4, 0.2),
    fabric: std(0x33404f, 0.95),
    skin: std(0xb98263, 0.8),
    bark: std(0x4a3628, 0.95),
    glass: new THREE.MeshPhysicalMaterial({
      color: 0x9fc0cf, roughness: 0.04, metalness: 0.1, transparent: true,
      opacity: 0.24, depthWrite: false, envMapIntensity: 2, side: THREE.DoubleSide
    }),
    carGlass: std(0x16222c, 0.05, 0.6, { transparent: true, opacity: 0.82 }),
    lampIn: glow(0xffffff, 0xfff1da),
    lampOut: glow(0xfff6dd, 0xffd99a),
    screen: glow(0x0a1420, 0x2f78c4),
    beacon: glow(0x552200, 0xff7a00),
    headlight: std(0xdfe8ee, 0.08, 0.8),
    taillight: std(0x7a0d0d, 0.2, 0.3, { emissive: 0x220000 })
  };
}

/* =====================================================================
   BUILDING
   ===================================================================== */
export function createBuilding(scene, materials = {}, options = {}) {
  seed = 1337;
  const {
    position = new THREE.Vector3(), rotationY = 0, site = true,
    bindKeys = true, brand = 'Ford'
  } = options;
  const M = { ...makeMaterials(), ...materials };

  const root = new THREE.Group();
  root.name = 'CarDealership';
  root.position.copy(position);
  root.rotation.y = rotationY;

  const solids = [];      // static AABBs in building space
  const colliders = [];   // live world-space AABBs (returned to the caller)
  const walkables = [], doors = [], pickables = [], hitList = [], beacons = [];
  const interiorLights = new THREE.Group(), exteriorLights = new THREE.Group();
  root.add(interiorLights, exteriorLights);

  /* ---------- geometry batching: one mesh per material per group ---------- */
  let bucket = new Map();
  let cur = new THREE.Matrix4();
  const tmp = new THREE.Matrix4(), quat = new THREE.Quaternion(), euler = new THREE.Euler();
  const one = new THREE.Vector3(1, 1, 1), pos = new THREE.Vector3();

  function put(mat, geo, x = 0, y = 0, z = 0, o = {}) {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    quat.setFromEuler(euler.set(o.rx || 0, o.ry || 0, o.rz || 0));
    g.applyMatrix4(tmp.compose(pos.set(x, y, z), quat, one)).applyMatrix4(cur);
    for (const k of Object.keys(g.attributes))
      if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    if (o.solid) { g.computeBoundingBox(); solids.push(g.boundingBox.clone()); }
    if (!bucket.has(mat)) bucket.set(mat, []);
    bucket.get(mat).push(g);
  }

  /** Box with metre-scaled UVs so textures never stretch. o.r adds a bevel. */
  function box(mat, w, h, d, x, y, z, o = {}) {
    let geo;
    if (o.r) geo = new RoundedBoxGeometry(w, h, d, 2, Math.min(o.r, w / 2.1, h / 2.1, d / 2.1));
    else {
      geo = new THREE.BoxGeometry(w, h, d);
      const uv = geo.attributes.uv, t = o.tile || 3;
      const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
      for (let i = 0; i < 24; i++) {
        const [a, b] = dims[(i / 4) | 0];
        uv.setXY(i, uv.getX(i) * a / t, uv.getY(i) * b / t);
      }
    }
    put(mat, geo, x, y, z, o);
  }
  /** Box defined by min/max corners. */
  const slab = (mat, x0, x1, y0, y1, z0, z1, o) =>
    box(mat, x1 - x0, y1 - y0, z1 - z0, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, o);
  const cyl = (mat, rt, rb, h, x, y, z, o = {}) =>
    put(mat, new THREE.CylinderGeometry(rt, rb, h, o.seg || 16), x, y, z, o);
  const beam = (mat, a, b, r = 0.04) => {
    const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A);
    const g = new THREE.CylinderGeometry(r, r, d.length(), 8);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()));
    A.add(B).multiplyScalar(0.5);
    put(mat, g, A.x, A.y, A.z);
  };
  const solidBox = (x0, x1, y0, y1, z0, z1) =>
    solids.push(new THREE.Box3(new THREE.Vector3(x0, y0, z0), new THREE.Vector3(x1, y1, z1)));

  function at(x, y, z, ry, fn) {
    const old = cur;
    cur = old.clone().multiply(new THREE.Matrix4().makeRotationY(ry).setPosition(x, y, z));
    fn();
    cur = old;
  }

  function flush(map, parent) {
    for (const [mat, list] of map) {
      const mesh = new THREE.Mesh(mergeGeometries(list), mat);
      mesh.castShadow = !mat.transparent;
      mesh.receiveShadow = true;
      parent.add(mesh);
      list.forEach(g => g.dispose());
    }
  }
  function group(fn) {
    const oldB = bucket, oldC = cur, g = new THREE.Group();
    bucket = new Map(); cur = new THREE.Matrix4();
    fn();
    flush(bucket, g);
    bucket = oldB; cur = oldC;
    return g;
  }
  function prop(name, x, y, z, mass, fn, ry = 0) {
    const g = group(fn);
    g.name = name;
    g.position.set(x, y, z);
    g.rotation.y = ry;
    g.userData = { pickable: true, mass };
    root.add(g);
    pickables.push(g);
    return g;
  }

  /* ---------- walk surfaces ---------- */
  const walkMat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  function walkQuad(a, b, c, d) {
    const g = new THREE.BufferGeometry().setFromPoints([a, b, c, a, c, d].map(p => new THREE.Vector3(...p)));
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, walkMat);
    m.visible = false;
    root.add(m);
    walkables.push(m);
  }
  const walk = (x0, x1, z0, z1, y) => walkQuad([x0, y, z0], [x0, y, z1], [x1, y, z1], [x1, y, z0]);

  /* ---------- walls with real openings ---------- */
  function wall(axis, fixed, a0, a1, y0, y1, openings, inward, mat = M.panel, liner = M.inner) {
    const seg = (p, q, lo, hi) => {
      if (q - p < 0.01 || hi - lo < 0.01) return;
      const place = (m, off, t, solid) => axis === 'x'
        ? slab(m, p, q, lo, hi, fixed + off - t / 2, fixed + off + t / 2, { solid })
        : slab(m, fixed + off - t / 2, fixed + off + t / 2, lo, hi, p, q, { solid });
      place(mat, 0, 0.3, true);
      if (liner) place(liner, inward * 0.165, 0.03, false);
    };
    let c = a0;
    for (const o of [...openings].sort((m, n) => m.a - n.a)) {
      seg(c, o.a, y0, y1);
      seg(o.a, o.b, y0, o.bottom ?? y0);
      seg(o.a, o.b, o.top, y1);
      c = o.b;
    }
    seg(c, a1, y0, y1);
  }

  /** Aluminium curtain wall: mullions, transoms, caps, glass and a sill. */
  function curtain(axis, fixed, a0, a1, y0, y1) {
    const L = a1 - a0, n = Math.max(1, Math.round(L / 1.6));
    const b = (mat, u, y, w, h, d) => axis === 'x'
      ? box(mat, w, h, d, u, y, fixed) : box(mat, d, h, w, fixed, y, u);
    for (let i = 0; i <= n; i++) b(M.frame, a0 + i * L / n, (y0 + y1) / 2, 0.08, y1 - y0, 0.22);
    for (const y of [y0 + 0.08, 3.5, y1 - 0.05]) b(M.frame, (a0 + a1) / 2, y, L, 0.1, 0.18);
    b(M.charcoal, (a0 + a1) / 2, y0 + 0.18, L, 0.3, 0.26);
    b(M.glass, (a0 + a1) / 2, (y0 + y1) / 2, L, y1 - y0, 0.03);
    if (axis === 'x') solidBox(a0, a1, y0, y1, fixed - 0.1, fixed + 0.1);
    else solidBox(fixed - 0.1, fixed + 0.1, y0, y1, a0, a1);
  }

  /* ---------- signs ---------- */
  function signMat(w, h, draw) {
    const c = canvas(w, h);
    draw(c.getContext('2d'), w, h);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    return new THREE.MeshStandardMaterial({
      map: t, emissiveMap: t, emissive: 0xffffff, emissiveIntensity: 0.15,
      alphaTest: 0.5, roughness: 0.4
    });
  }
  const logo = signMat(1024, 420, (g, w, h) => {
    const oval = (rx, ry, col) => {
      g.fillStyle = col; g.beginPath(); g.ellipse(w / 2, h / 2, rx, ry, 0, 0, Math.PI * 2); g.fill();
    };
    oval(505, 205, '#d9dde2'); oval(485, 188, '#062f6e'); oval(455, 164, '#ffffff'); oval(442, 152, '#073b87');
    g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = "italic bold 210px 'Brush Script MT','Segoe Script',cursive";
    g.fillText(brand, w / 2, h / 2 + 8, 680);
  });
  const textSign = (text, bg = '#232a33', fg = '#ffffff') => signMat(1024, 160, (g, w, h) => {
    g.fillStyle = bg; g.fillRect(0, 0, w, h);
    g.fillStyle = fg; g.font = 'bold 92px Arial, sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(text, w / 2, h / 2 + 4, w - 40);
  });
  const sign = (mat, w, h, x, y, z, ry = 0) => put(mat, new THREE.PlaneGeometry(w, h), x, y, z, { ry });

  /* ---------- vehicles ---------- */
  function carTemplate(type) {
    return group(() => {
      const paint = M.white;
      const extrude = (mat, pts, width, arches = false) => {
        const s = new THREE.Shape();
        if (arches) {
          s.moveTo(-2.3, 0.38); s.lineTo(-1.92, 0.38);
          s.absarc(-1.45, 0.38, 0.47, Math.PI, 0, true);
          s.lineTo(0.98, 0.38);
          s.absarc(1.45, 0.38, 0.47, Math.PI, 0, true);
          s.lineTo(2.28, 0.38);
        } else s.moveTo(...pts[0]);
        pts.slice(arches ? 0 : 1).forEach(p => s.lineTo(...p));
        const depth = width - 0.16;
        const g = new THREE.ExtrudeGeometry(s, {
          depth, bevelEnabled: true, bevelSize: 0.05, bevelThickness: 0.08, bevelSegments: 3
        });
        g.translate(0, 0, -depth / 2);
        put(mat, g);
      };
      extrude(paint, [[2.38, 0.55], [2.34, 0.82], [2.0, 0.96], [1.05, 1.1], [-1.9, 1.14], [-2.32, 1.02], [-2.36, 0.5]], 1.9, true);
      const glassPts = {
        sedan: [[1.05, 1.1], [0.3, 1.58], [-0.85, 1.6], [-1.75, 1.12]],
        suv: [[1.1, 1.1], [0.45, 1.75], [-2.05, 1.78], [-2.25, 1.12]],
        pickup: [[1.1, 1.1], [0.55, 1.8], [-0.55, 1.8], [-0.65, 1.12]]
      }[type];
      extrude(M.carGlass, glassPts, 1.7);
      const [, a, b] = glassPts;
      box(paint, a[0] - b[0] + 0.1, 0.08, 1.66, (a[0] + b[0]) / 2, a[1] + 0.05, 0, { r: 0.04 });
      for (const s of [-0.83, 0.83]) {
        beam(paint, [glassPts[0][0], 1.1, s], [a[0], a[1], s], 0.045);
        beam(paint, [b[0], b[1], s], [glassPts[3][0], 1.12, s], 0.065);
        box(M.plastic, 0.09, a[1] - 1.1, 0.05, (a[0] + b[0]) / 2, (a[1] + 1.1) / 2, s * 1.03);
        box(paint, 0.16, 0.14, 0.26, 0.92, 1.18, s * 1.27, { r: 0.05 });
        box(M.chrome, 0.18, 0.03, 0.04, -0.1, 0.95, s * 1.15);
        box(M.chrome, 0.18, 0.03, 0.04, -1.0, 0.97, s * 1.15);
        box(M.plastic, 1.9, 0.14, 0.08, 0, 0.42, s * 1.12);
      }
      if (type === 'pickup') {
        for (const s of [-0.89, 0.89]) box(paint, 1.55, 0.22, 0.1, -1.5, 1.2, s, { r: 0.03 });
        box(paint, 0.1, 0.22, 1.8, -2.27, 1.2, 0, { r: 0.03 });
      }
      for (const x of [-1.45, 1.45]) for (const z of [-0.87, 0.87]) {
        const out = Math.sign(z);
        put(M.rubber, new THREE.TorusGeometry(0.28, 0.12, 10, 24), x, 0.4, z);
        cyl(M.chrome, 0.23, 0.23, 0.08, x, 0.4, z + out * 0.04, { rx: Math.PI / 2, seg: 24 });
        for (let k = 0; k < 5; k++)
          box(M.plastic, 0.05, 0.17, 0.02, x + Math.sin(k * 1.256) * 0.12, 0.4 + Math.cos(k * 1.256) * 0.12,
            z + out * 0.09, { rz: -k * 1.256 });
      }
      for (const z of [-0.62, 0.62]) {
        box(M.headlight, 0.1, 0.14, 0.42, 2.37, 0.76, z, { r: 0.04 });
        box(M.taillight, 0.08, 0.18, 0.36, -2.37, 0.88, z, { r: 0.03 });
      }
      box(M.plastic, 0.08, 0.28, 0.72, 2.41, 0.66, 0, { r: 0.02 });
      box(M.chrome, 0.03, 0.04, 0.7, 2.46, 0.7, 0);
      for (const x of [-2.4, 2.43]) box(M.white, 0.02, 0.13, 0.36, x, 0.52, 0);
    });
  }
  const templates = { sedan: carTemplate('sedan'), suv: carTemplate('suv'), pickup: carTemplate('pickup') };
  const paints = [0xe9ebec, 0x17191c, 0x777d84, 0xa9afb5, 0x8c1118, 0x12386f, 0x2f343a].map(c =>
    new THREE.MeshPhysicalMaterial({ color: c, metalness: 0.55, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.08 }));

  function car(type, color, x, y, z, ry, collide = true) {
    const c = templates[type].clone();
    c.traverse(o => { if (o.material === M.white && o.isMesh) o.material = paints[color % paints.length]; });
    c.position.set(x, y, z);
    c.rotation.y = ry;
    root.add(c);
    if (collide) {
      const hx = Math.abs(Math.cos(ry)) * 2.45 + Math.abs(Math.sin(ry)) * 1.05;
      const hz = Math.abs(Math.sin(ry)) * 2.45 + Math.abs(Math.cos(ry)) * 1.05;
      solidBox(x - hx, x + hx, y, y + 1.75, z - hz, z + hz);
    }
  }

  /* ================================================================
     SHELL
     ================================================================ */
  const F = 0.06; // finished floor level
  slab(M.tile, -23, 0.85, -0.2, F, -9, 9, { tile: 2.4 });
  slab(M.epoxy, 0.85, 23, -0.2, F, -9, 7, { tile: 6 });
  walk(-23, 1, -9, 9, F);
  walk(1, 23, -9, 7, F);
  // Plinth / baseboard
  slab(M.concrete, -23.1, -23, 0, 0.25, -9.1, 9);
  slab(M.concrete, 22.98, 23.1, 0, 0.25, -9.1, 7);

  /* Showroom: glazed front and front-left corner */
  curtain('x', 8.85, -23, -17, F, 7.2);
  curtain('x', 8.85, -12, 1, F, 7.2);
  curtain('z', -22.85, 0, 8.85, F, 7.2);
  wall('z', -22.85, -9, 0, 0, 7.2, [
    { a: -7.5, b: -5.5, bottom: 4.9, top: 6.4 }, { a: -3.8, b: -1.8, bottom: 4.9, top: 6.4 }], 1);
  for (const z of [-6.5, -2.8]) curtain('z', -22.85, z - 1, z + 1, 4.9, 6.4);
  // Rear wall with staff door
  wall('x', -8.85, -23, 1, 0, 7.2, [{ a: -4, b: -2.8, top: 2.4 }], 1);
  // Fascia / parapet band
  slab(M.fascia, -23.15, 1.15, 7.2, 8.6, 8.7, 9.15, { solid: true });
  slab(M.fascia, -23.15, -22.7, 7.2, 8.6, -9.15, 8.7);
  slab(M.fascia, -23.15, 1.15, 7.2, 8.6, -9.15, -8.7);
  slab(M.fascia, 0.7, 1.15, 7.9, 8.6, -8.7, 8.7);
  // Metal coping, shadow reveal and drip edge
  slab(M.steel, -23.22, 1.22, 8.6, 8.68, 8.64, 9.22);
  slab(M.steel, -23.22, 1.22, 8.6, 8.68, -9.22, -8.64);
  for (const x of [-22.93, 0.93]) slab(M.steel, x - 0.29, x + 0.29, 8.6, 8.68, -8.64, 8.64);
  slab(M.frame, -23.16, 1.16, 7.2, 7.3, 9.15, 9.19);
  // Roof deck and ceiling
  slab(M.roof, -23, 1, 7.68, 7.9, -9, 9, { tile: 6 });
  slab(M.inner, -22.7, 0.7, 7.6, 7.68, -8.7, 8.7, { tile: 1.2 });

  /* Partition between showroom and service (exterior cladding above garage roof) */
  wall('z', 1, -9, 8.7, 0, 7.9, [{ a: -1, b: 0.2, top: 2.4 }], -1);
  slab(M.inner, 1.15, 1.18, F, 5.9, -8.7, -1);
  slab(M.inner, 1.15, 1.18, F, 5.9, 0.2, 6.7);

  /* Entrance portal */
  for (const [x0, x1] of [[-17.2, -16], [-13, -11.8]]) {
    slab(M.charcoal, x0, x1, 0, 10, 8.55, 9.9, { solid: true });
    slab(M.concrete, x0 - 0.05, x1 + 0.05, 0, 0.35, 8.5, 9.95);
  }
  slab(M.charcoal, -16, -13, 3.4, 10, 8.55, 9.9);
  slab(M.steel, -17.28, -11.72, 10, 10.1, 8.48, 9.98);
  slab(M.steel, -16.2, -12.8, 3.4, 3.58, 9.9, 10.8);                 // canopy
  for (const x of [-15.9, -13.1]) beam(M.steel, [x, 4.5, 9.9], [x, 3.56, 10.7], 0.025);
  for (const x of [-15.3, -13.7]) box(M.lampOut, 0.3, 0.04, 0.3, x, 3.38, 10.3);
  sign(logo, 3.8, 1.56, -14.5, 8.35, 9.92);
  sign(textSign('SHOWROOM', '#3b4046'), 3.4, 0.53, -14.5, 6.9, 9.92);
  slab(M.rubber, -15.8, -13.2, F, F + 0.012, 7.3, 8.6);               // entry mat

  /* Service wing */
  const bays = [4, 9.2, 14.4, 19.6];
  wall('x', 6.85, 1.15, 23, 0, 6.2, bays.map(x => ({ a: x - 1.9, b: x + 1.9, top: 4.26 })), -1);
  wall('x', -8.85, 1.15, 23, 0, 6.2, [
    { a: 3, b: 4.2, top: 2.4 },
    ...[8, 13, 18].map(x => ({ a: x - 1, b: x + 1, bottom: 3.2, top: 4.4 }))], 1);
  for (const x of [8, 13, 18]) curtain('x', -8.85, x - 1, x + 1, 3.2, 4.4);
  wall('z', 22.85, -8.7, 6.7, 0, 6.2, [{ a: 1, b: 4, bottom: 3.2, top: 4.4 }], -1);
  curtain('z', 22.85, 1, 4, 3.2, 4.4);
  slab(M.roof, 1.15, 22.7, 5.98, 6.2, -8.7, 6.7, { tile: 6 });
  slab(M.inner, 1.18, 22.67, 5.9, 5.98, -8.7, 6.7, { tile: 1.2 });
  walk(1.15, 23, -9, 7, 6.2);
  const parapet = (x0, x1, z0, z1) => {
    slab(M.panel, x0, x1, 6.2, 7, z0, z1, { solid: true });
    slab(M.steel, x0 - 0.05, x1 + 0.05, 7, 7.07, z0 - 0.05, z1 + 0.05);
  };
  parapet(1.15, 23, 6.7, 7);
  parapet(1.15, 23, -9, -8.7);
  parapet(22.7, 23, -8.7, -5.6);   // gap for roof stair landing
  parapet(22.7, 23, -4, 6.7);
  slab(M.charcoal, 1.15, 23.02, 4.55, 5.35, 7, 7.08);
  sign(textSign('SERVICE  •  PARTS  •  TIRES', '#3b4046'), 9, 0.7, 11.8, 4.95, 7.09);
  sign(logo, 1.5, 0.62, 3.6, 4.95, 7.1);

  /* Bay surrounds, bollards, bay numbers, wall packs */
  bays.forEach((x, i) => {
    for (const s of [-1.96, 1.96]) {
      slab(M.frame, x + s - 0.07, x + s + 0.07, F, 4.35, 6.98, 7.1);
      cyl(M.yellow, 0.11, 0.11, 1.05, x + s * 1.1, 0.53, 7.45);
      put(M.yellow, new THREE.SphereGeometry(0.11, 12, 8), x + s * 1.1, 1.05, 7.45);
      cyl(M.plastic, 0.115, 0.115, 0.12, x + s * 1.1, 0.82, 7.45);
      solidBox(x + s * 1.1 - 0.12, x + s * 1.1 + 0.12, 0, 1.15, 7.33, 7.57);
      slab(M.steel, x + s * 0.93 - 0.03, x + s * 0.93 + 0.03, 4.3, 4.36, 2.3, 6.7); // tracks
    }
    slab(M.frame, x - 2.03, x + 2.03, 4.26, 4.4, 6.98, 7.1);
    sign(textSign(`BAY ${i + 1}`), 1.1, 0.18, x, 4.47, 7.11);
    box(M.frame, 0.5, 0.2, 0.22, x, 5.65, 7.1, { r: 0.03 });
    box(M.lampOut, 0.4, 0.04, 0.16, x, 5.54, 7.12);
    slab(M.yellow, x - 1.9, x - 1.8, F, F + 0.005, -3, 6.5);
    slab(M.yellow, x + 1.8, x + 1.9, F, F + 0.005, -3, 6.5);
  });

  /* ================================================================
     ROOF EQUIPMENT, PIPES, REAR UTILITIES
     ================================================================ */
  function hvac(x, y, z, w = 2.4, d = 1.7) {
    for (const dz of [-d / 3, d / 3]) box(M.frame, w + 0.2, 0.18, 0.18, x, y + 0.09, z + dz);
    box(M.hvac, w, 1.05, d, x, y + 0.7, z, { tile: 1.4 });
    box(M.steel, w + 0.08, 0.08, d + 0.08, x, y + 1.26, z, { r: 0.02 });
    for (const dx of [-w / 4, w / 4]) {
      cyl(M.plastic, 0.42, 0.42, 0.1, x + dx, y + 1.34, z, { seg: 24 });
      put(M.steel, new THREE.TorusGeometry(0.44, 0.035, 8, 28), x + dx, y + 1.4, z, { rx: Math.PI / 2 });
      for (let k = 0; k < 6; k++) box(M.steel, 0.86, 0.02, 0.025, x + dx, y + 1.41, z, { ry: k * Math.PI / 6 });
    }
    box(M.charcoal, w * 0.35, 0.6, 0.03, x - w * 0.2, y + 0.65, z + d / 2 + 0.02);
    solidBox(x - w / 2, x + w / 2, y, y + 1.4, z - d / 2, z + d / 2);
  }
  [[-18, -4], [-11, -5], [-5, 1]].forEach(([x, z]) => hvac(x, 7.9, z, 3, 2));
  [[5, -5], [11, -1], [17, -5], [18, 3], [7, 2]].forEach(([x, z]) => hvac(x, 6.2, z));
  for (let i = 0; i < 9; i++) {
    const x = 3 + i * 2.2, z = 4.8 - (i % 3) * 0.3;
    cyl(M.steel, 0.14, 0.14, 0.55, x, 6.47, z);
    cyl(M.steel, 0.28, 0.2, 0.16, x, 6.8, z);
  }
  beam(M.steel, [4, 6.38, -7.4], [20, 6.38, -7.4], 0.1);            // roof conduit run
  for (const [x, z] of [[-22, -9.1], [0.4, -9.1], [22, -9.1]]) {    // downpipes
    cyl(M.steel, 0.07, 0.07, 6, x, 3, z - 0.05);
    for (const y of [1, 3, 5]) box(M.frame, 0.22, 0.05, 0.14, x, y, z);
  }
  // Waste-oil tank, electrical cabinets, dumpsters
  cyl(M.white, 0.8, 0.8, 2.8, 20, 1.1, -10.6, { rz: Math.PI / 2, seg: 28 });
  for (const x of [19, 21]) box(M.frame, 0.2, 0.45, 1.4, x, 0.22, -10.6);
  solidBox(18.6, 21.4, 0, 1.9, -11.4, -9.8);
  sign(textSign('WASTE OIL', '#f0f0ec', '#a11'), 1.6, 0.25, 20, 1.2, -11.42, Math.PI);
  for (const x of [15.6, 16.6]) {
    box(M.steel, 0.75, 1.2, 0.3, x, 1.4, -9.15, { r: 0.03, solid: true });
    cyl(M.frame, 0.04, 0.04, 0.8, x, 0.4, -9.15);
  }
  for (const x of [8, 11]) {
    box(M.blue, 2.3, 1.3, 1.4, x, 0.8, -11, { r: 0.06, solid: true });
    box(M.plastic, 2.36, 0.09, 1.48, x, 1.5, -11, { rx: -0.08 });
    for (const dx of [-0.9, 0.9]) cyl(M.rubber, 0.13, 0.13, 0.1, x + dx, 0.13, -11.6, { rx: Math.PI / 2 });
  }

  /* ================================================================
     STAIRS AND MEZZANINE
     ================================================================ */
  function stair(cx, width, zBot, yBot, zTop, yTop) {
    const n = Math.round((yTop - yBot) / 0.19), dz = (zTop - zBot) / n, dy = (yTop - yBot) / n;
    for (let i = 0; i < n; i++) {
      box(M.plate, width, 0.06, Math.abs(dz) + 0.04, cx, yBot + dy * (i + 1) - 0.03, zBot + dz * (i + 0.5), { tile: 1 });
      box(M.yellow, width, 0.015, 0.05, cx, yBot + dy * (i + 1) + 0.008, zBot + dz * i);
    }
    for (const s of [-1, 1]) {
      const x = cx + s * (width / 2 + 0.04);
      beam(M.frame, [x, yBot, zBot], [x, yTop - 0.1, zTop], 0.08);
      beam(M.steel, [x, yBot + 1, zBot], [x, yTop + 1, zTop], 0.035);
      for (let i = 0; i <= 6; i++) {
        const t = i / 6, y = yBot + (yTop - yBot) * t, z = zBot + (zTop - zBot) * t;
        cyl(M.steel, 0.025, 0.025, 1, x, y + 0.5, z);
      }
      for (let i = 0; i < 10; i++) {
        const z0 = zBot + (zTop - zBot) * i / 10, z1 = zBot + (zTop - zBot) * (i + 1) / 10;
        solidBox(x - 0.04, x + 0.04, yBot, yBot + (yTop - yBot) * (i + 1) / 10 + 1,
          Math.min(z0, z1), Math.max(z0, z1));
      }
    }
    const l = cx - width / 2, r = cx + width / 2;
    walkQuad([l, yBot, zBot], [r, yBot, zBot], [r, yTop, zTop], [l, yTop, zTop]);
  }

  function railing(axis, fixed, a0, a1, y) {
    const n = Math.max(1, Math.ceil((a1 - a0) / 1.4));
    const P = (u, h) => axis === 'x' ? [u, h, fixed] : [fixed, h, u];
    for (let i = 0; i <= n; i++) beam(M.steel, P(a0 + (a1 - a0) * i / n, y), P(a0 + (a1 - a0) * i / n, y + 1.05), 0.03);
    beam(M.chrome, P(a0, y + 1.05), P(a1, y + 1.05), 0.045);
    if (axis === 'x') {
      box(M.glass, a1 - a0, 0.8, 0.02, (a0 + a1) / 2, y + 0.55, fixed);
      solidBox(a0, a1, y, y + 1.1, fixed - 0.06, fixed + 0.06);
    } else {
      box(M.glass, 0.02, 0.8, a1 - a0, fixed, y + 0.55, (a0 + a1) / 2);
      solidBox(fixed - 0.06, fixed + 0.06, y, y + 1.1, a0, a1);
    }
  }

  const MZ = 4;
  slab(M.wood, -22.7, -6, MZ - 0.06, MZ, -8.7, -3, { tile: 2 });
  slab(M.inner, -22.7, -6, MZ - 0.25, MZ - 0.06, -8.7, -3);
  slab(M.charcoal, -22.7, -6, MZ - 0.3, MZ, -3.04, -2.98);
  walk(-23, -6, -9, -3, MZ);
  for (const x of [-21, -15.2, -10, -6.2]) cyl(M.steel, 0.12, 0.12, MZ - 0.25, x, (MZ - 0.25) / 2, -3.3);
  for (const x of [-21, -15.2, -10, -6.2]) solidBox(x - 0.13, x + 0.13, 0, MZ - 0.3, -3.43, -3.17);
  stair(-7.2, 1.5, 3.8, F, -3, MZ);
  railing('x', -3, -22.7, -8, MZ);
  railing('z', -6, -8.7, -3, MZ);

  /* Upstairs manager office */
  wall('z', -15, -8.7, -3.05, MZ, 7.6, [{ a: -5.6, b: -4.4, top: MZ + 2.3 }], -1, M.inner, null);

  /* Roof access stair */
  stair(23.9, 1.4, 6, 0.02, -4, 6.2);
  slab(M.plate, 23, 24.65, 6.08, 6.2, -5.6, -4, { tile: 1 });
  walk(22.9, 24.65, -5.6, -4, 6.2);
  railing('z', 24.65, -5.6, -4, 6.2);
  railing('x', -5.6, 23, 24.65, 6.2);
  for (const z of [-4.2, -5.4]) {
    cyl(M.frame, 0.08, 0.08, 6.1, 24.5, 3.05, z);
    solidBox(24.4, 24.6, 0, 6, z - 0.1, z + 0.1);
  }

  /* ================================================================
     FURNISHINGS
     ================================================================ */
  function desk(x, y, z, ry) {
    at(x, y, z, ry, () => {
      box(M.wood, 1.8, 0.07, 0.85, 0, 0.76, 0, { r: 0.02 });
      for (const s of [-0.82, 0.82]) box(M.frame, 0.06, 0.73, 0.75, s, 0.37, 0);
      box(M.white, 1.58, 0.5, 0.03, 0, 0.45, 0.33);
      box(M.plastic, 0.62, 0.39, 0.04, -0.2, 1.12, 0.18, { r: 0.015 });
      box(M.screen, 0.57, 0.33, 0.01, -0.2, 1.12, 0.155);
      box(M.plastic, 0.06, 0.16, 0.05, -0.2, 0.87, 0.19);
      box(M.plastic, 0.45, 0.02, 0.16, -0.2, 0.805, -0.17, { r: 0.008 });
      box(M.white, 0.21, 0.012, 0.3, 0.45, 0.803, -0.1, { ry: 0.2 });
      cyl(M.red, 0.045, 0.04, 0.11, 0.68, 0.85, 0.1);
    });
    const hx = Math.abs(Math.cos(ry)) * 0.9 + Math.abs(Math.sin(ry)) * 0.43;
    const hz = Math.abs(Math.sin(ry)) * 0.9 + Math.abs(Math.cos(ry)) * 0.43;
    solidBox(x - hx, x + hx, y, y + 0.8, z - hz, z + hz);
  }
  const chair = (x, y, z, ry, mat = M.fabric) => prop('chair', x, y, z, 7, () => {
    box(mat, 0.52, 0.09, 0.5, 0, 0.48, 0, { r: 0.04 });
    box(mat, 0.5, 0.58, 0.08, 0, 0.86, -0.25, { r: 0.035, rx: -0.08 });
    cyl(M.chrome, 0.035, 0.035, 0.36, 0, 0.26, 0);
    for (let k = 0; k < 5; k++) {
      const a = k * 1.256;
      beam(M.frame, [0, 0.12, 0], [Math.sin(a) * 0.3, 0.07, Math.cos(a) * 0.3], 0.025);
      put(M.rubber, new THREE.SphereGeometry(0.04, 8, 6), Math.sin(a) * 0.3, 0.04, Math.cos(a) * 0.3);
    }
  }, ry);
  const plant = (x, y, z) => prop('plant', x, y, z, 12, () => {
    cyl(M.charcoal, 0.3, 0.22, 0.55, 0, 0.275, 0);
    cyl(M.bark, 0.04, 0.05, 0.7, 0, 0.85, 0);
    for (let i = 0; i < 7; i++)
      put(M.leaves, new THREE.IcosahedronGeometry(0.22 + rnd() * 0.12, 1),
        (rnd() - 0.5) * 0.45, 1.15 + rnd() * 0.5, (rnd() - 0.5) * 0.45);
  });
  function sofa(x, y, z, ry) {
    at(x, y, z, ry, () => {
      box(M.fabric, 2.3, 0.32, 0.9, 0, 0.28, 0, { r: 0.08 });
      box(M.fabric, 2.3, 0.6, 0.24, 0, 0.68, -0.36, { r: 0.1 });
      for (const s of [-1.16, 1.16]) box(M.fabric, 0.22, 0.45, 0.9, s, 0.5, 0, { r: 0.09 });
      for (const s of [-0.55, 0.55]) box(M.fabric, 1.05, 0.16, 0.64, s, 0.5, 0.08, { r: 0.07 });
    });
    const side = Math.abs(Math.sin(ry)) > 0.5;
    solidBox(x - (side ? 0.45 : 1.27), x + (side ? 0.45 : 1.27), y, y + 0.9,
      z - (side ? 1.27 : 0.45), z + (side ? 1.27 : 0.45));
  }

  /* Display vehicles on platforms */
  [[-19.8, 3.8, 0.55, 'pickup', 5], [-3, 3.8, 2.5, 'suv', 4], [-2.8, -4.8, 3.5, 'sedan', 0]]
    .forEach(([x, z, ry, type, col]) => {
      cyl(M.charcoal, 2.75, 2.8, 0.08, x, F + 0.04, z, { seg: 48 });
      put(M.chrome, new THREE.TorusGeometry(2.76, 0.025, 8, 64), x, F + 0.08, z, { rx: Math.PI / 2 });
      car(type, col, x, F + 0.06, z, ry);
    });

  /* Reception counter */
  slab(M.charcoal, -13.3, -9.7, F, 1.08, -1.1, -0.3, { solid: true });
  box(M.wood, 3.8, 0.09, 0.98, -11.5, 1.13, -0.7, { r: 0.025 });
  box(M.lampIn, 3.5, 0.04, 0.02, -11.5, 0.2, -0.29);
  sign(logo, 1.4, 0.57, -11.5, 0.65, -0.28);
  box(M.plastic, 0.5, 0.34, 0.04, -12, 1.36, -0.85);
  box(M.screen, 0.45, 0.29, 0.01, -12, 1.36, -0.875);
  chair(-11.8, F, -1.8, 0);

  /* Sales desks */
  for (const [x, z] of [[-9.8, 5.8], [-20, -1.2], [-17, -1.2]]) {
    desk(x, F, z, 0);
    chair(x, F, z - 0.85, 0);
    chair(x, F, z + 0.95, Math.PI);
  }
  /* Customer lounge under mezzanine */
  slab(M.fabric, -22, -16.5, F, F + 0.012, -8.2, -4.2);
  sofa(-19.5, F, -8.1, 0);
  sofa(-22, F, -6, Math.PI / 2);
  box(M.wood, 1.3, 0.08, 0.7, -19.5, 0.45, -6.2, { r: 0.03, solid: true });
  for (const s of [-0.55, 0.55]) box(M.chrome, 0.06, 0.36, 0.55, -19.5 + s, 0.23, -6.2);
  box(M.plastic, 2.2, 1.25, 0.07, -19.5, 2.4, -8.65);
  box(M.screen, 2.08, 1.13, 0.01, -19.5, 2.4, -8.6);
  /* Coffee station, vending machine, parts shelving */
  box(M.white, 2.2, 0.9, 0.65, -14, 0.51, -8.3, { r: 0.02, solid: true });
  box(M.wood, 2.3, 0.06, 0.72, -14, 0.99, -8.3);
  box(M.plastic, 0.45, 0.5, 0.4, -14.5, 1.27, -8.35, { r: 0.05 });
  for (let i = 0; i < 5; i++) cyl(M.white, 0.045, 0.035, 0.1, -13.8 + i * 0.13, 1.07, -8.2);
  box(M.red, 1, 2, 0.8, -12, 1.06, -8.25, { r: 0.05, solid: true });
  box(M.screen, 0.62, 1.25, 0.02, -12.12, 1.3, -7.84);
  for (let y = 0.3; y < 2.5; y += 0.7) {
    box(M.steel, 3, 0.05, 0.5, -9, y, -8.4);
    for (let i = 0; i < 6; i++)
      box(i % 2 ? M.blue : M.wood, 0.36, 0.3 + rnd() * 0.2, 0.36, -10.2 + i * 0.48, y + 0.22, -8.4, { r: 0.015 });
  }
  for (const x of [-10.5, -7.5]) box(M.frame, 0.06, 2.6, 0.55, x, 1.36, -8.4);
  solidBox(-10.55, -7.45, 0, 2.7, -8.7, -8.1);
  plant(-22, F, 7.8); plant(-0.2, F, 7.8); plant(-17.8, F, 7.8); plant(-11, F, 7.8); plant(-6.5, MZ, -8);

  /* Upstairs: manager office and sales loft */
  desk(-19, MZ, -5.8, -Math.PI / 2);
  chair(-19.9, MZ, -5.8, Math.PI / 2, M.plastic);
  chair(-17.9, MZ, -5.8, -Math.PI / 2);
  for (let i = 0; i < 3; i++) box(M.steel, 0.5, 1.3, 0.6, -22.3, MZ + 0.65, -8.2 + i * 0.55, { r: 0.02, solid: true });
  for (const x of [-12.5, -9.5]) {
    desk(x, MZ, -6, Math.PI);
    chair(x, MZ, -5.1, Math.PI);
  }
  sign(textSign(`${brand.toUpperCase()}  •  BUILT TO LAST`, '#073b87'), 6, 0.94, -10.5, MZ + 2.4, -8.66);

  /* ---------- Garage ---------- */
  function lift(x, z) {
    for (const s of [-1.55, 1.55]) {
      box(M.red, 0.28, 3.7, 0.36, x + s, F + 1.85, z, { r: 0.03, solid: true });
      box(M.plate, 0.7, 0.04, 0.8, x + s, F + 0.02, z);
      for (const dz of [-0.9, 0.9]) {
        beam(M.red, [x + s, 1.82, z], [x + s * 0.45, 1.82, z + dz], 0.065);
        cyl(M.rubber, 0.11, 0.11, 0.08, x + s * 0.45, 1.89, z + dz);
      }
    }
    box(M.red, 3.35, 0.16, 0.18, x, F + 3.75, z);
    box(M.plastic, 0.2, 0.3, 0.14, x - 1.55, 1.3, z + 0.25, { r: 0.02 });
  }
  lift(4, 0); lift(9.2, 0); lift(14.4, 0);
  car('sedan', 2, 4, 1.45, 0, Math.PI / 2, false);
  car('suv', 1, 14.4, 1.45, 0, Math.PI / 2, false);
  car('pickup', 0, 19.6, F, 0, Math.PI / 2);

  /* Workbenches, pegboard tools and tool chests along rear wall */
  for (const x of [6.6, 11.8, 17]) {
    box(M.wood, 2.8, 0.09, 0.85, x, 0.95, -8.2, { r: 0.02 });
    for (const s of [-1.3, 1.3]) box(M.frame, 0.08, 0.86, 0.75, x + s, 0.49, -8.2);
    box(M.steel, 2.6, 0.04, 0.7, x, 0.35, -8.2);
    solidBox(x - 1.4, x + 1.4, 0, 1, -8.65, -7.77);
    box(M.charcoal, 2.6, 1.2, 0.04, x, 1.85, -8.66);
    for (let i = 0; i < 11; i++) {
      const tx = x - 1.15 + i * 0.23, h = 0.25 + (i % 4) * 0.09;
      box(M.chrome, 0.045, h, 0.025, tx, 2.25 - h / 2, -8.62);
      put(M.chrome, new THREE.TorusGeometry(0.05, 0.018, 6, 14, 4.8), tx, 2.3, -8.62);
    }
    box(M.blue, 0.18, 0.14, 0.28, x + 1, 1.07, -8.15, { r: 0.04 });
  }
  for (const x of [3.2, 20.8]) {
    const px = x === 3.2 ? 5 : x;
    box(M.red, 1.3, 1.25, 0.6, px, 0.78, -6.6, { r: 0.04, solid: true });
    for (let k = 0; k < 6; k++) {
      box(M.chrome, 1.16, 0.025, 0.02, px, 0.33 + k * 0.19, -6.28);
      box(M.plastic, 1.2, 0.008, 0.01, px, 0.25 + k * 0.19, -6.295);
    }
    for (const dx of [-0.55, 0.55]) cyl(M.rubber, 0.08, 0.08, 0.08, px + dx, 0.14, -6.6, { rx: Math.PI / 2 });
  }
  /* Tyre rack on right wall */
  for (const y of [0.5, 1.45, 2.4]) {
    for (let z = -7.4; z < -2; z += 0.36)
      put(M.rubber, new THREE.TorusGeometry(0.3, 0.13, 10, 24), 22.15, y, z);
    for (const x of [21.9, 22.4]) beam(M.frame, [x, y - 0.38, -7.8], [x, y - 0.38, -1.8], 0.035);
  }
  solidBox(21.7, 22.7, 0, 3, -7.8, -1.8);
  /* Air compressor, hose reels, overhead pipes */
  cyl(M.red, 0.36, 0.36, 1.5, 2.1, 0.55, -5, { rx: Math.PI / 2 });
  box(M.plastic, 0.45, 0.4, 0.6, 2.1, 1.12, -5, { r: 0.08 });
  solidBox(1.7, 2.5, 0, 1.4, -5.8, -4.2);
  beam(M.blue, [1.5, 5.2, -8.55], [22.4, 5.2, -8.55], 0.05);
  for (const x of [6.6, 11.8, 17]) {
    put(M.red, new THREE.TorusGeometry(0.22, 0.06, 8, 24), x, 3.4, -8.55);
    beam(M.blue, [x, 5.2, -8.55], [x, 3.62, -8.55], 0.025);
  }
  sign(textSign('SAFETY FIRST: EYE PROTECTION REQUIRED', '#e8b318', '#111111'), 5, 0.78, 11.8, 4.7, -8.66);

  /* ---------- pickable shop props ---------- */
  const barrel = (x, z, mat) => prop('barrel', x, F, z, 30, () => {
    cyl(mat, 0.3, 0.3, 0.9, 0, 0.45, 0, { seg: 24 });
    for (const y of [0.03, 0.3, 0.6, 0.88])
      put(M.steel, new THREE.TorusGeometry(0.305, 0.018, 6, 28), 0, y, 0, { rx: Math.PI / 2 });
    cyl(M.chrome, 0.045, 0.045, 0.03, 0.14, 0.92, 0);
  });
  barrel(2, -7.8, M.blue); barrel(2.7, -7.9, M.blue); barrel(2.1, -7, M.charcoal); barrel(21.9, -8.1, M.red);

  const extinguisher = (x, y, z) => prop('extinguisher', x, y, z, 6, () => {
    cyl(M.red, 0.1, 0.1, 0.48, 0, 0.24, 0);
    put(M.red, new THREE.SphereGeometry(0.1, 12, 8), 0, 0.48, 0);
    cyl(M.chrome, 0.03, 0.03, 0.09, 0, 0.61, 0);
    box(M.plastic, 0.13, 0.03, 0.04, 0.03, 0.66, 0);
    beam(M.rubber, [-0.03, 0.62, 0], [-0.13, 0.25, 0], 0.014);
  });
  extinguisher(1.4, F, 1); extinguisher(22.4, F, 6.3); extinguisher(-4.6, F, -8.4); extinguisher(-22.4, MZ, -3.6);

  const cone = (x, y, z) => prop('cone', x, y, z, 2, () => {
    box(M.rubber, 0.42, 0.05, 0.42, 0, 0.025, 0, { r: 0.02 });
    cyl(M.orange, 0.04, 0.17, 0.68, 0, 0.39, 0);
    cyl(M.white, 0.086, 0.11, 0.13, 0, 0.42, 0);
  });
  [[1.8, 8.2], [6.6, 8.6], [11.9, 8.6], [21.8, 9], [-24.5, 10]].forEach(([x, z]) => cone(x, 0.02, z));

  for (const [x, z, s] of [[7, -5.8, 0.5], [7.6, -6, 0.4], [16.8, -6, 0.55], [21, 5.8, 0.6]])
    prop('crate', x, F, z, 10, () => {
      box(M.wood, s, s, s, 0, s / 2, 0, { r: 0.02 });
      for (const y of [0.05, s - 0.05]) box(M.bark, s + 0.03, 0.06, s + 0.03, 0, y, 0);
    }, rnd());
  for (const [x, z] of [[6.4, 2.5], [12, 3], [17, -2]])
    prop('toolbox', x, F, z, 5, () => {
      box(M.red, 0.55, 0.22, 0.26, 0, 0.11, 0, { r: 0.03 });
      put(M.chrome, new THREE.TorusGeometry(0.11, 0.018, 8, 16, Math.PI), 0, 0.22, 0);
    }, rnd() * 3);
  for (let i = 0; i < 4; i++)
    prop('tyre', 12.6, F + 0.13 + i * 0.26, 5.6, 9, () => {
      put(M.rubber, new THREE.TorusGeometry(0.3, 0.13, 10, 28), 0, 0, 0, { rx: Math.PI / 2 });
    });

  /* ---------- ceiling fixtures ---------- */
  for (let x = -20; x <= -1; x += 4.5) for (let z = -1; z <= 7; z += 4) {
    box(M.frame, 1.3, 0.06, 0.45, x, 7.57, z);
    box(M.lampIn, 1.2, 0.03, 0.36, x, 7.53, z);
  }
  for (let x = -20; x <= -8; x += 4) box(M.lampIn, 1.2, 0.03, 0.3, x, MZ - 0.27, -5.8);
  for (let x = 4; x <= 21; x += 5.2) for (const z of [-5, 1.5]) {
    beam(M.frame, [x, 5.9, z], [x, 5.35, z], 0.015);
    cyl(M.steel, 0.12, 0.38, 0.28, x, 5.22, z, { seg: 24 });
    cyl(M.lampIn, 0.3, 0.3, 0.03, x, 5.07, z, { seg: 24 });
  }
  function light(parent, x, y, z, color, intensity, distance) {
    const l = new THREE.PointLight(color, intensity, distance, 1.8);
    l.position.set(x, y, z);
    l.userData.base = intensity;
    parent.add(l);
  }
  [[-18, 6.8, 3], [-10, 6.8, 3], [-3, 6.8, 0]].forEach(p => light(interiorLights, ...p, 0xfff1dc, 55, 18));
  light(interiorLights, -18, 3.4, -5.8, 0xffe4bc, 14, 9);
  light(interiorLights, -10, 3.4, -5.8, 0xffe4bc, 14, 9);
  light(interiorLights, -12, 6.8, -5.8, 0xffe4bc, 18, 9);
  [6.6, 12, 17.5].forEach(x => light(interiorLights, x, 4.8, -1, 0xe9f2ff, 40, 14));
  light(exteriorLights, -14.5, 3, 10.4, 0xffd59a, 18, 10);
  [6.6, 17].forEach(x => light(exteriorLights, x, 5.2, 8.4, 0xffd59a, 40, 15));

  /* ================================================================
     SITE
     ================================================================ */
  if (site) {
    slab(M.asphalt, -36, 32, -0.25, 0, -15, -9, { tile: 6 });
    slab(M.asphalt, -36, -23, -0.25, 0.02, -9, 9, { tile: 6 });
    slab(M.asphalt, 23, 32, -0.25, 0.02, -9, 7, { tile: 6 });
    slab(M.asphalt, 1, 23, -0.25, 0.02, 7, 9, { tile: 6 });
    slab(M.asphalt, -36, 32, -0.25, 0.02, 9, 36, { tile: 6 });
    walk(-36, 32, -15, 36, 0.02);
    // Verge, kerbs, sidewalk and roads
    slab(M.grass, -38, 34, -0.2, 0.08, 36, 39);
    slab(M.concrete, -38, 34, -0.2, 0.14, 35.8, 36);
    slab(M.concrete, -38, 34, -0.2, 0.1, 39, 41);
    slab(M.asphalt, -48, 34, -0.3, -0.01, 41, 50, { tile: 8 });
    slab(M.grass, -38, -36, -0.2, 0.08, -15, 36);
    slab(M.asphalt, -46, -38, -0.3, -0.01, -15, 41, { tile: 8 });
    walk(-38, 34, 36, 41, 0.1); walk(-48, 34, 41, 50, 0); walk(-46, -36, -15, 41, 0.02);
    for (let x = -46; x < 33; x += 5) slab(M.yellow, x, x + 2.5, -0.01, 0.002, 45.4, 45.55);
    for (let z = -13; z < 39; z += 5) slab(M.white, -42.1, -41.95, -0.01, 0.002, z, z + 2.5);
    slab(M.concrete, -23, 1, 0.02, 0.05, 9, 11);
    // Stall lines
    for (const z of [13.5, 22, 30.5]) for (let x = -23.4; x <= 29; x += 2.9)
      if (z !== 13.5 || x < -1) slab(M.white, x, x + 0.1, 0.02, 0.025, z - 2.6, z + 2.6);

    // Parked inventory
    const types = ['sedan', 'suv', 'sedan', 'pickup', 'suv'];
    let k = 0;
    for (const z of [13.5, 22, 30.5]) for (let i = 0; i < 18; i++) {
      const x = -21.9 + i * 2.9;
      k++;
      if (z === 13.5 && (x > -3 || (x > -18 && x < -11))) continue;
      if (rnd() < 0.18) continue;
      car(types[k % 5], (k * 3 + i) % 7, x, 0.02, z, Math.PI / 2);
    }
    for (let i = 0; i < 8; i++) car(types[i % 5], i + 2, -31.5, 0.02, -7 + i * 3.4, 0);

    // Banner flags
    const bannerMat = bg => signMat(192, 768, (g, w, h) => {
      g.fillStyle = bg; g.fillRect(0, 0, w, h);
      g.fillStyle = '#fff'; g.fillRect(0, 520, w, 16);
      g.translate(w / 2, 270); g.rotate(-Math.PI / 2);
      g.font = 'bold 100px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(brand.toUpperCase(), 0, 0, 470);
    });
    const blueB = bannerMat('#0b469b'), redB = bannerMat('#b3202a');
    [[-28, 17.5, blueB], [-25.5, 17.8, redB], [-23, 18, blueB], [-31, 25, redB]].forEach(([x, z, mat]) => {
      cyl(M.chrome, 0.06, 0.09, 7.5, x, 3.75, z);
      put(M.chrome, new THREE.SphereGeometry(0.11, 10, 8), x, 7.55, z);
      beam(M.chrome, [x, 7.3, z], [x + 1.15, 7.3, z], 0.025);
      for (const ry of [0, Math.PI]) sign(mat, 1.05, 4.2, x + 0.6, 5.2, z + (ry ? -0.006 : 0.006), ry);
      solidBox(x - 0.1, x + 0.1, 0, 7.5, z - 0.1, z + 0.1);
    });

    // Lot light poles
    for (const [x, z] of [[-33, 17.5], [-9, 26.2], [13, 26.2], [29, 17.5], [-9, 34.6], [20, 34.6]]) {
      cyl(M.concrete, 0.28, 0.3, 0.5, x, 0.25, z);
      cyl(M.frame, 0.08, 0.13, 8, x, 4.3, z);
      for (const s of [-0.55, 0.55]) {
        box(M.frame, 0.75, 0.16, 0.45, x + s, 8.3, z, { r: 0.05 });
        box(M.lampOut, 0.6, 0.03, 0.34, x + s, 8.2, z);
      }
      solidBox(x - 0.3, x + 0.3, 0, 8, z - 0.3, z + 0.3);
    }
    [[-9, 26.2], [13, 26.2], [-33, 17.5], [29, 17.5]].forEach(([x, z]) =>
      light(exteriorLights, x, 7.9, z, 0xffd9a0, 130, 28));

    // Pylon sign
    for (const x of [-34, -31]) box(M.steel, 0.25, 4.4, 0.25, x, 2.2, 34.5, { solid: true });
    box(M.charcoal, 4.2, 2.2, 0.45, -32.5, 4.8, 34.5, { r: 0.1 });
    sign(logo, 3.6, 1.48, -32.5, 4.8, 34.74);
    sign(logo, 3.6, 1.48, -32.5, 4.8, 34.26, Math.PI);

    // Trees and shrubs
    const tree = (x, z, s) => {
      cyl(M.bark, 0.13 * s, 0.22 * s, 2.6 * s, x, 1.3 * s, z);
      for (let i = 0; i < 9; i++)
        put(M.leaves, new THREE.IcosahedronGeometry((0.7 + rnd() * 0.5) * s, 2),
          x + (rnd() - 0.5) * 2 * s, (2.8 + rnd() * 1.5) * s, z + (rnd() - 0.5) * 2 * s);
      solidBox(x - 0.22 * s, x + 0.22 * s, 0, 2.5 * s, z - 0.22 * s, z + 0.22 * s);
    };
    for (let x = -34; x <= 30; x += 7.5) tree(x, -17 - rnd() * 2, 1.2 + rnd() * 0.3);
    for (const x of [-22, -6, 10, 26]) tree(x, 37.5, 0.8);
    for (let x = -30; x < 32; x += 2.3)
      put(M.leaves, new THREE.IcosahedronGeometry(0.4, 2), x, 0.3, 37.6 + rnd() * 0.5);

    // Bench by entrance
    for (let i = 0; i < 3; i++) box(M.wood, 2, 0.06, 0.15, -20, 0.48, 10 + i * 0.18, { r: 0.015 });
    box(M.wood, 2, 0.35, 0.06, -20, 0.82, 9.9, { r: 0.015 });
    for (const s of [-0.85, 0.85]) box(M.frame, 0.08, 0.46, 0.55, -20 + s, 0.23, 10.18);
    solidBox(-21, -19, 0, 1, 9.85, 10.45);

    // People on the forecourt
    for (const [x, z, shirt, ry] of [[-12, 17.5, M.white, 0.5], [-10.8, 17.8, M.blue, -0.8],
      [8, 16, M.red, 2], [17, 11, M.charcoal, 1]])
      at(x, 0.02, z, ry, () => {
        for (const s of [-0.11, 0.11]) {
          cyl(M.plastic, 0.085, 0.07, 0.82, s, 0.41, 0);
          box(M.rubber, 0.13, 0.08, 0.27, s, 0.04, 0.05, { r: 0.03 });
          beam(shirt, [s * 2, 1.38, 0], [s * 2.7, 0.9, 0], 0.055);
        }
        put(shirt, new THREE.CapsuleGeometry(0.21, 0.38, 4, 12), 0, 1.16, 0);
        put(M.skin, new THREE.SphereGeometry(0.13, 14, 10), 0, 1.66, 0);
      });
  }

  /* Warning beacons over the bays */
  for (const x of [1.8, 22.2]) {
    const mat = M.beacon.clone();
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.14, 12, 8), mat);
    m.position.set(x, 5.75, 7.18);
    root.add(m);
    beacons.push(mat);
  }

  flush(bucket, root);

  /* ================================================================
     DOORS
     ================================================================ */
  scene.add(root);
  root.updateMatrixWorld(true);

  const hitMat = new THREE.MeshBasicMaterial();
  function hitProxy(door, w, h, d, x, y, z) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), hitMat);
    m.visible = false;
    m.position.set(x, y, z);
    m.userData = { interactive: 'door', door };
    root.add(m);
    hitList.push(m);
  }
  function register(door) {
    door.open = 0;
    door.target = 0;
    door.apply(0);
    root.updateMatrixWorld(true);
    door.updateBoxes();
    door.closed = door.boxes.map(b => b.clone().expandByScalar(0.4));
    doors.push(door);
    return door;
  }
  const tag = (obj, door) => {
    obj.userData = { interactive: 'door', door };
    root.add(obj);
    hitList.push(obj);
  };

  function swingDoor(axis, fixed, a0, a1, y, h, dir, glazed = false) {
    const w = a1 - a0, pivot = new THREE.Group(), base = axis === 'x' ? 0 : -Math.PI / 2;
    const leaf = group(() => {
      if (glazed) {
        box(M.glass, w - 0.16, h - 0.16, 0.03, w / 2, h / 2, 0);
        for (const u of [0.05, w - 0.05]) box(M.frame, 0.1, h, 0.08, u, h / 2, 0);
        for (const v of [0.05, h - 0.05]) box(M.frame, w, 0.1, 0.08, w / 2, v, 0);
      } else {
        box(M.charcoal, w - 0.03, h - 0.02, 0.07, w / 2, h / 2, 0, { r: 0.012 });
        box(M.glass, 0.25, 0.7, 0.085, w * 0.7, 1.6, 0);
        box(M.steel, w - 0.15, 0.25, 0.08, w / 2, 0.16, 0);
      }
      for (const s of [-0.09, 0.09]) beam(M.chrome, [w - 0.22, 1.05, s], [w - 0.06, 1.05, s], 0.022);
    });
    pivot.add(leaf);
    pivot.position.set(axis === 'x' ? a0 : fixed, y, axis === 'x' ? fixed : a0);
    const door = { boxes: [new THREE.Box3()] };
    door.apply = t => { pivot.rotation.y = base + dir * t * Math.PI / 2; };
    door.updateBoxes = () => door.boxes[0].setFromObject(leaf);
    tag(pivot, door);
    const c = (a0 + a1) / 2;
    hitProxy(door, axis === 'x' ? w : 0.45, h, axis === 'x' ? 0.45 : w,
      axis === 'x' ? c : fixed, y + h / 2, axis === 'x' ? fixed : c);
    return register(door);
  }

  function slidingDoors(cx, z, y, w, h) {
    const lw = w / 2, g = new THREE.Group();
    const leaves = [-1, 1].map(s => {
      const leaf = group(() => {
        box(M.glass, lw - 0.1, h - 0.14, 0.025, 0, h / 2, 0);
        for (const u of [-lw / 2 + 0.04, lw / 2 - 0.04]) box(M.frame, 0.08, h, 0.07, u, h / 2, 0);
        for (const v of [0.06, h - 0.04]) box(M.frame, lw, 0.1, 0.07, 0, v, 0);
        box(M.chrome, 0.04, 0.8, 0.11, -s * (lw / 2 - 0.16), 1.15, 0, { r: 0.015 });
      });
      leaf.userData.side = s;
      g.add(leaf);
      return leaf;
    });
    const door = { boxes: [new THREE.Box3(), new THREE.Box3()] };
    door.apply = t => leaves.forEach(l =>
      l.position.set(cx + l.userData.side * (lw / 2 + t * (lw - 0.12)), y, z));
    door.updateBoxes = () => leaves.forEach((l, i) => door.boxes[i].setFromObject(l));
    tag(g, door);
    hitProxy(door, w, h, 0.4, cx, y + h / 2, z);
    return register(door);
  }

  /** Sectional overhead door: panels travel up the jambs, then back along the ceiling. */
  function bayDoor(cx) {
    const H = 4.2, n = 6, sh = H / n, z = 6.64, g = new THREE.Group();
    const panels = Array.from({ length: n }, (_, i) => {
      const p = group(() => {
        const windows = i === 3;
        if (windows) {
          box(M.glass, 3.8, sh - 0.2, 0.02, 0, 0, 0);
          for (const v of [-sh / 2 + 0.06, sh / 2 - 0.06]) box(M.door, 3.86, 0.11, 0.07, 0, v, 0);
          for (let k = 0; k <= 4; k++) box(M.door, 0.12, sh, 0.07, -1.87 + k * 0.935, 0, 0);
        } else box(M.door, 3.86, sh - 0.012, 0.06, 0, 0, 0, { tile: 1.4 });
        for (const x of [-1.93, 1.93]) cyl(M.rubber, 0.05, 0.05, 0.08, x, -sh / 2, -0.04, { rz: Math.PI / 2 });
        if (i === 0) box(M.rubber, 3.86, 0.06, 0.09, 0, -sh / 2 + 0.03, 0);
      });
      g.add(p);
      return p;
    });
    const door = { boxes: [new THREE.Box3()], speed: 0.4 };
    door.apply = t => panels.forEach((p, i) => {
      const s = (i + 0.5) * sh + t * H;
      if (s <= H) { p.position.set(cx, F + s, z); p.rotation.x = 0; }
      else { p.position.set(cx, F + H, z - (s - H)); p.rotation.x = -Math.PI / 2; }
    });
    door.updateBoxes = () => {
      const bottom = F + door.open * H;
      if (door.open > 0.98) door.boxes[0].makeEmpty();
      else {
        door.boxes[0].min.set(cx - 1.93, bottom, z - 0.1);
        door.boxes[0].max.set(cx + 1.93, F + H, z + 0.1);
        door.boxes[0].applyMatrix4(root.matrixWorld);
      }
    };
    door.open = 0;
    tag(g, door);
    hitProxy(door, 3.8, H, 0.3, cx, F + H / 2, z);
    // Wall-mounted push button, outside each bay
    const btn = group(() => {
      box(M.yellow, 0.18, 0.3, 0.1, 0, 0, 0, { r: 0.02 });
      cyl(M.red, 0.045, 0.045, 0.05, 0, -0.04, 0.06, { rx: Math.PI / 2 });
    });
    btn.position.set(cx + 2.3, 1.35, 7.06);
    tag(btn, door);
    return register(door);
  }

  slidingDoors(-14.5, 9.05, F, 3, 3.3);
  swingDoor('z', 1, -1, 0.2, F, 2.34, 1);
  swingDoor('x', -8.85, -4, -2.8, F, 2.34, 1);
  swingDoor('x', -8.85, 3, 4.2, F, 2.34, 1);
  swingDoor('z', -15, -5.6, -4.4, MZ, 2.3, -1, true);
  bays.forEach(bayDoor);
  // Two bays start open, as service bays do during business hours
  for (const d of doors.slice(-3, -1)) {
    d.open = d.target = 1;
    d.apply(1);
  }

  /* ================================================================
     RUNTIME API
     ================================================================ */
  function updateColliders() {
    root.updateMatrixWorld(true);
    colliders.length = 0;
    for (const b of solids) colliders.push(b.clone().applyMatrix4(root.matrixWorld));
    for (const d of doors) {
      d.updateBoxes();
      d.closed = d.boxes.map(() => new THREE.Box3());
      const t = d.open;                       // recompute world-space closed volumes
      d.open = 0; d.apply(0); root.updateMatrixWorld(true); d.updateBoxes();
      d.boxes.forEach((b, i) => d.closed[i].copy(b).expandByScalar(0.4));
      d.open = t; d.apply(t); root.updateMatrixWorld(true); d.updateBoxes();
      colliders.push(...d.boxes);
    }
  }
  updateColliders();

  const ray = new THREE.Raycaster(), centre = new THREE.Vector2(), hit = new THREE.Vector3();
  const eye = new THREE.Vector3();
  let looking = null, clock = 0;

  function findDoor(camera) {
    ray.setFromCamera(centre, camera);
    ray.far = 4.5;
    const h = ray.intersectObjects(hitList, true)[0];
    if (!h) return null;
    for (let i = 0; i < colliders.length - doors.reduce((n, d) => n + d.boxes.length, 0); i++)
      if (ray.ray.intersectBox(colliders[i], hit) && hit.distanceTo(ray.ray.origin) < h.distance - 0.35)
        return null;
    let o = h.object;
    while (o && !o.userData.door) o = o.parent;
    return o?.userData.door ?? null;
  }

  function update(dt, camera) {
    clock += dt;
    camera.getWorldPosition(eye);
    looking = findDoor(camera);
    for (const d of doors) {
      if (d.open === d.target) continue;
      // Safety edge: never close on the player
      if (d.target < d.open && d.closed.some(b => b.containsPoint(eye))) continue;
      const step = dt * (d.speed || 1.3);
      d.open = d.target > d.open ? Math.min(d.target, d.open + step) : Math.max(d.target, d.open - step);
      d.apply(d.open * d.open * (3 - 2 * d.open));
      root.updateMatrixWorld(true);
      d.updateBoxes();
    }
    beacons.forEach((m, i) => { m.emissiveIntensity = Math.sin(clock * 5 + i * Math.PI) > 0.4 ? 3 : 0.1; });
  }

  function interact() {
    if (looking) looking.target = looking.target > 0.5 ? 0 : 1;
  }
  const onKey = e => { if (e.code === 'KeyE' && !e.repeat) interact(); };
  if (bindKeys) window.addEventListener('keydown', onKey);

  /** hour: 0..24 */
  function setTimeOfDay(hour) {
    const sun = Math.max(0, Math.sin((hour - 6) / 12 * Math.PI));
    const night = 1 - THREE.MathUtils.smoothstep(sun, 0.05, 0.5);
    interiorLights.children.forEach(l => { l.intensity = l.userData.base * (0.45 + 0.55 * night); });
    exteriorLights.children.forEach(l => { l.intensity = l.userData.base * night; });
    M.lampIn.emissiveIntensity = 0.8 + night;
    M.lampOut.emissiveIntensity = 0.1 + night * 3;
    M.screen.emissiveIntensity = 0.6 + night * 0.6;
    logo.emissiveIntensity = 0.1 + night * 0.9;
  }
  setTimeOfDay(13);

  function dispose() {
    window.removeEventListener('keydown', onKey);
    root.traverse(o => o.geometry?.dispose());
    scene.remove(root);
  }

  return {
    root, colliders, walkables, doors, pickables,
    lights: { interior: interiorLights, exterior: exteriorLights },
    update, interact, setTimeOfDay, updateColliders, dispose,
    get prompt() { return looking ? (looking.target > 0.5 ? 'E: Close' : 'E: Open') : ''; }
  };
}