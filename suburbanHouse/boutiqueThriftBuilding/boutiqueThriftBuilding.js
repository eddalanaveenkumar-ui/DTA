// boutiqueThriftBuilding.js  (Three.js r160+)
// Origin (0,0,0) = center of the building footprint at ground level. Front faces +Z. Units = meters.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/* ───────────────────────── 1. PROCEDURAL PBR TEXTURES ───────────────────────── */
const fract = v => v - Math.floor(v);
const hash = (x, y) => fract(Math.sin(x * 127.1 + y * 311.7) * 43758.5453);
function vnoise(u, v, p) {                       // tileable value noise, period p
  const x = u * p, y = v * p, xi = Math.floor(x), yi = Math.floor(y);
  let fx = x - xi, fy = y - yi; fx *= fx * (3 - 2 * fx); fy *= fy * (3 - 2 * fy);
  const h = (i, j) => hash(((i % p) + p) % p, ((j % p) + p) % p);
  const a = h(xi, yi), b = h(xi + 1, yi), c = h(xi, yi + 1), d = h(xi + 1, yi + 1);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}
const fbm = (u, v, p = 4) => vnoise(u, v, p) * .55 + vnoise(u, v, p * 4) * .3 + vnoise(u, v, p * 16) * .15;
const rgb = hex => [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255];

function canvasTex(c, srgb) {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** paint(u,v,o) fills o = {c:[r,g,b], h:0..1, r:roughness, m:metalness}. v=0 is the canvas top. */
function pbr(size, tile, paint, { bump = 2, ...params } = {}) {
  const cv = () => { const c = document.createElement('canvas'); c.width = c.height = size; return c; };
  const A = cv(), N = cv(), ORM = cv();
  const [a, n, orm] = [A, N, ORM].map(c => c.getContext('2d'));
  const ai = a.createImageData(size, size), ni = n.createImageData(size, size), oi = orm.createImageData(size, size);
  const H = new Float32Array(size * size), o = { c: [0, 0, 0], h: .5, r: .8, m: 0 };
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    o.h = .5; o.r = .8; o.m = 0;
    paint(x / size, y / size, o);
    const i = y * size + x, k = i * 4;
    H[i] = o.h;
    ai.data.set([o.c[0], o.c[1], o.c[2], 255], k);
    oi.data.set([255, o.r * 255, o.m * 255, 255], k);
  }
  const at = (x, y) => H[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const nx = (at(x - 1, y) - at(x + 1, y)) * bump, ny = (at(x, y + 1) - at(x, y - 1)) * bump;
    const l = Math.hypot(nx, ny, 1);
    ni.data.set([(nx / l * .5 + .5) * 255, (ny / l * .5 + .5) * 255, (1 / l * .5 + .5) * 255, 255], (y * size + x) * 4);
  }
  a.putImageData(ai, 0, 0); n.putImageData(ni, 0, 0); orm.putImageData(oi, 0, 0);
  const ormT = canvasTex(ORM);
  const m = new THREE.MeshStandardMaterial({
    map: canvasTex(A, true), normalMap: canvasTex(N), roughnessMap: ormT, metalnessMap: ormT,
    roughness: 1, metalness: 1, ...params
  });
  m.userData.tile = tile;                          // meters covered by one texture repeat
  return m;
}

function brick(base, mortar, variance, size = 1024) {
  const B = rgb(base), M = rgb(mortar);
  return pbr(size, [1.8, 1.8], (u, v, o) => {
    const row = Math.floor(v * 24), bu = u * 8 + (row % 2) * .5, col = Math.floor(bu) % 8;
    const fx = fract(bu), fy = fract(v * 24), n = fbm(u, v, 8);
    const gap = fx < .035 || fy < .11;
    const tone = 1 + (hash(col, row) - .5) * variance + (n - .5) * .35;
    const grime = 1 - Math.max(0, fbm(u, v, 3) - .55) * .5;
    const src = gap ? M : B, k = (gap ? .9 + n * .2 : tone) * grime;
    o.c = [src[0] * k, src[1] * k, src[2] * k];
    o.h = gap ? .2 : .7 + (n - .5) * .5;
    o.r = gap ? .95 : .75 + n * .2;
  }, { bump: 3 });
}
function mottled(hex, amp, rough, tile = [2, 2], size = 512, bump = 1.5, metal = 0) {
  const B = rgb(hex);
  return pbr(size, tile, (u, v, o) => {
    const n = fbm(u, v, 6), g = vnoise(u, v, 128), k = 1 + (n - .5) * amp + (g - .5) * amp * .5;
    o.c = [B[0] * k, B[1] * k, B[2] * k];
    o.h = n * .5 + g * .5; o.r = rough + (n - .5) * .15; o.m = metal;
  }, { bump });
}
function planks(hex, rough) {
  const B = rgb(hex);
  return pbr(1024, [2.4, 2.4], (u, v, o) => {
    const row = Math.floor(u * 16), off = hash(row, 3), seg = Math.floor(fract(v + off) * 2);
    const grain = vnoise(u * 8 % 1, v, 64) * .5 + fbm(u, v, 4) * .5;
    const gap = fract(u * 16) < .03 || fract((v + off) * 2) < .006;
    const k = gap ? .45 : .82 + hash(row, seg) * .3 + (grain - .5) * .35;
    o.c = [B[0] * k, B[1] * k, B[2] * k];
    o.h = gap ? .1 : .6 + grain * .15; o.r = rough + (grain - .5) * .2;
  }, { bump: 2 });
}
function paintedMetal(hex) {                       // chipped paint: bare metal shows through
  const B = rgb(hex);
  return pbr(512, [1.2, 1.2], (u, v, o) => {
    const n = fbm(u, v, 6), chip = fbm(u, v, 12) > .71, streak = vnoise(u, v * .08, 64);
    const k = .9 + n * .2 - Math.max(0, streak - .65) * .35;
    o.c = chip ? [120, 112, 104] : [B[0] * k, B[1] * k, B[2] * k];
    o.h = chip ? .35 : .55; o.r = chip ? .45 : .5 + n * .2; o.m = chip ? .9 : .15;
  });
}
function stripes(a, b, count) {
  const A = rgb(a), B = rgb(b);
  return pbr(512, [1.6, 1.6], (u, v, o) => {
    const s = fract(u * count) < .5, weave = (Math.sin(u * 1600) * Math.sin(v * 1600)) * .5 + .5;
    const k = .92 + weave * .1 + (fbm(u, v, 5) - .5) * .2, c = s ? A : B;
    o.c = [c[0] * k, c[1] * k, c[2] * k]; o.h = weave; o.r = .9;
  }, { bump: .6, side: THREE.DoubleSide });
}

function signMaterial(text, bg, fg, w = 2048, h = 384) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d');
  g.fillStyle = bg; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 9000; i++) { g.fillStyle = `rgba(90,70,45,${hash(i, 1) * .07})`; g.fillRect(hash(i, 2) * w, hash(i, 3) * h, 3, 3); }
  g.strokeStyle = fg; g.lineWidth = 9; g.strokeRect(34, 34, w - 68, h - 68);
  g.lineWidth = 3; g.strokeRect(54, 54, w - 108, h - 108);
  g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = `600 ${h * .5}px Georgia, "Times New Roman", serif`;
  if ('letterSpacing' in g) g.letterSpacing = '8px';
  g.fillText(text, w / 2, h / 2 + h * .03, w - 180);
  const t = canvasTex(c, true);
  return new THREE.MeshStandardMaterial({ map: t, bumpMap: t, bumpScale: -.6, roughness: .65 });
}

function buildMaterials(overrides = {}) {
  const std = (color, roughness = .7, metalness = 0, extra = {}) =>
    new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });
  const M = {
    brickWhite: brick(0xe6e0d2, 0xd2cbbd, .08),
    brickTan:   brick(0x9c6249, 0xb9ab98, .38),
    brickRed:   brick(0x83452f, 0xa89a89, .35),
    trimWhite:  mottled(0xeae5d8, .08, .55),
    trimDark:   mottled(0x3d2a1f, .22, .55),
    stone:      mottled(0xb7ab97, .2, .85),
    plaster:    mottled(0xede7db, .06, .92),
    plasterSage:mottled(0xc9c7b4, .1, .92),
    ceiling:    mottled(0xf1eee6, .05, .95),
    oak:        planks(0xb58a5c, .45),
    walnut:     planks(0x78533a, .55),
    sidewalk:   pbr(1024, [3, 3], (u, v, o) => {
      const joint = fract(u * 2) < .006 || fract(v * 2) < .006, n = fbm(u, v, 8), s = vnoise(u, v, 256);
      const k = joint ? 105 : 172 + (n - .5) * 45 + (s - .5) * 28;
      o.c = [k, k - 3, k - 9]; o.h = joint ? 0 : .5 + s * .2; o.r = .9;
    }),
    asphalt:    mottled(0x4a4b4d, .5, .93, [3, 3], 1024, 3),
    roof:       mottled(0x66635e, .45, .96, [2, 2], 512, 3),
    metal:      paintedMetal(0xa9aca8),
    greenMetal: paintedMetal(0x36513f),
    redMetal:   paintedMetal(0xa8231c),
    iron:       std(0x1c1d1f, .45, .7),
    chrome:     std(0xd8dade, .18, 1),
    brass:      std(0xb8914a, .3, 1),
    awningCream:stripes(0xeee6d3, 0xcdbd9e, 16),
    awningBrown:stripes(0x6e5846, 0xb19d80, 12),
    glass: new THREE.MeshPhysicalMaterial({ color: 0xbfd6dc, roughness: .04, metalness: 0, transparent: true,
      opacity: .17, clearcoat: 1, side: THREE.DoubleSide, depthWrite: false }),
    mirror:     std(0xe8eef0, .02, 1),
    skin:       std(0xc9a084, .65),
    mannequin:  std(0xd8cfc2, .4),
    leaf:       std(0x4f6b32, .85, 0, { side: THREE.DoubleSide }),
    bark:       mottled(0x5a4636, .5, .95, [.6, .6], 512, 4),
    terracotta: mottled(0x9b5a3c, .25, .85),
    cardboard:  mottled(0xa98458, .18, .9, [.8, .8]),
    wood:       planks(0x9a7046, .65),
    carPaint: new THREE.MeshPhysicalMaterial({ color: 0xe9ebec, roughness: .25, metalness: .35, clearcoat: 1 }),
    carGlass:   std(0x1d2a33, .06, .8),
    rubber:     std(0x161616, .92),
    orange:     std(0xe8641b, .6),
    white:      std(0xf2f2ee, .6),
    lampGlow:   std(0xfff2d6, .4, 0, { emissive: 0xffc97a, emissiveIntensity: 1 }),
    screen:     std(0x0b1418, .2, 0, { emissive: 0x4fa8c9, emissiveIntensity: .9 }),
    tail:       std(0x8a1010, .25, 0, { emissive: 0x550000 }),
    beacon:     std(0x701010, .3, 0, { emissive: 0xff2010, emissiveIntensity: 1 }),
  };
  M.fabrics = [0x2f3e5c, 0x8c3b3b, 0xd9c7a8, 0x5d7a68, 0xe8e2d6, 0x2b2b2e, 0xc08a4f, 0x9bb0c4, 0x7a4f6d, 0xc9777a]
    .map(c => std(c, .95, 0, { side: THREE.DoubleSide }));
  return Object.assign(M, overrides);
}

/* ───────────────────────── 2. BUILDER ───────────────────────── */
export function createBuilding(scene, materials = {}, options = {}) {
  const opt = { site: true, people: true, position: new THREE.Vector3(), rotationY: 0, camera: null, ...options };
  const M = buildMaterials(materials);
  const group = new THREE.Group(); group.name = 'BoutiqueThriftBuilding';
  const statics = new THREE.Group(), walkRoot = new THREE.Group(), doorRoot = new THREE.Group(), propRoot = new THREE.Group();
  const interior = new THREE.Group(), exterior = new THREE.Group();
  interior.name = 'interiorLights'; exterior.name = 'exteriorLights';
  group.add(statics, walkRoot, doorRoot, propRoot, interior, exterior);

  const localBoxes = [], colliders = [], walkables = [], doors = [], pickables = [];
  const collide = (x0, y0, z0, x1, y1, z1) => localBoxes.push(new THREE.Box3(
    new THREE.Vector3(Math.min(x0, x1), Math.min(y0, y1), Math.min(z0, z1)),
    new THREE.Vector3(Math.max(x0, x1), Math.max(y0, y1), Math.max(z0, z1))));

  /* ── geometry helpers ── */
  function worldUV(geo, cx, cy, cz, tile) {
    const p = geo.attributes.position, n = geo.attributes.normal, uv = geo.attributes.uv;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i) + cx, y = p.getY(i) + cy, z = p.getZ(i) + cz;
      const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
      const [u, v] = ay > ax && ay > az ? [x, z] : ax > az ? [z, y] : [x, y];
      uv.setXY(i, u / tile[0], v / tile[1]);
    }
  }
  function mesh(geo, mat, x = 0, y = 0, z = 0, parent = statics, rx = 0, ry = 0, rz = 0) {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z); m.rotation.set(rx, ry, rz);
    m.castShadow = !mat.transparent; m.receiveShadow = true;
    parent.add(m); return m;
  }
  function box(w, h, d, mat, x, y, z, parent = statics, bevel = 0) {
    const g = bevel ? new RoundedBoxGeometry(w, h, d, 2, Math.min(bevel, w / 2.1, h / 2.1, d / 2.1))
                    : new THREE.BoxGeometry(w, h, d);
    if (mat.userData.tile) worldUV(g, x, y, z, mat.userData.tile);
    return mesh(g, mat, x, y, z, parent);
  }
  // box from min/max corners
  const slab = (x0, y0, z0, x1, y1, z1, mat, parent, bevel) =>
    box(x1 - x0, y1 - y0, z1 - z0, mat, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, parent, bevel);
  const floor = (...a) => { const m = slab(...a.slice(0, 7), walkRoot); walkables.push(m); return m; };
  const solid = (x0, y0, z0, x1, y1, z1, mat, bevel) => { slab(x0, y0, z0, x1, y1, z1, mat, statics, bevel); collide(x0, y0, z0, x1, y1, z1); };
  const cyl = (rt, rb, h, mat, x, y, z, parent = statics, seg = 16) =>
    mesh(new THREE.CylinderGeometry(rt, rb, h, seg), mat, x, y, z, parent);
  const tube = (pts, r, mat, parent = statics) =>
    mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(p => new THREE.Vector3(...p))), 24, r, 8), mat, 0, 0, 0, parent);

  /**
   * Layered wall with openings. axis 'x': runs along X at z=c. axis 'z': runs along Z at x=c.
   * out = +1/-1 is the exterior direction. openings: {a,b,y0,y1,type:'window'|'door'}
   */
  function wall(axis, c, from, to, y0, y1, t, out, extMat, intMat, openings = []) {
    const piece = (a, b, lo, hi) => {
      if (b - a < .001 || hi - lo < .001) return;
      for (const [off, mat] of [[out * t / 4, extMat], [-out * t / 4, intMat]]) {
        const p = c + off;
        axis === 'x' ? slab(a, lo, p - t / 4, b, hi, p + t / 4, mat) : slab(p - t / 4, lo, a, p + t / 4, hi, b, mat);
      }
      axis === 'x' ? collide(a, lo, c - t / 2, b, hi, c + t / 2) : collide(c - t / 2, lo, a, c + t / 2, hi, b);
    };
    let cur = from;
    for (const o of [...openings].sort((p, q) => p.a - q.a)) {
      piece(cur, o.a, y0, y1); piece(o.a, o.b, y0, o.y0); piece(o.a, o.b, o.y1, y1);
      if (o.type === 'window') axis === 'x'
        ? collide(o.a, o.y0, c - t / 2, o.b, o.y1, c + t / 2) : collide(c - t / 2, o.y0, o.a, c + t / 2, o.y1, o.b);
      cur = o.b;
    }
    piece(cur, to, y0, y1);
  }

  /** Framed glazing in the XY plane at depth z, with mullions, sill and drip cap. */
  function windowX(a, b, y0, y1, z, frame, cols = 3, transom = true) {
    const w = b - a, h = y1 - y0, cx = (a + b) / 2, cy = (y0 + y1) / 2;
    mesh(new THREE.PlaneGeometry(w, h), M.glass, cx, cy, z);
    for (const x of [a + .04, b - .04]) box(.08, h, .14, frame, x, cy, z, statics, .012);
    for (const y of [y0 + .04, y1 - .04]) box(w, .08, .14, frame, cx, y, z, statics, .012);
    for (let i = 1; i < cols; i++) box(.045, h, .09, frame, a + w * i / cols, cy, z, statics, .008);
    if (transom) box(w, .06, .1, frame, cx, y1 - .5, z, statics, .008);
  }
  /** Same, running along Z (vestibule returns). */
  function windowZ(z0, z1, y0, y1, x, frame) {
    const d = z1 - z0, cz = (z0 + z1) / 2, cy = (y0 + y1) / 2;
    mesh(new THREE.PlaneGeometry(d, y1 - y0), M.glass, x, cy, cz, statics, 0, Math.PI / 2);
    for (const z of [z0 + .03, z1 - .03]) box(.09, y1 - y0, .06, frame, x, cy, z, statics, .008);
    for (const y of [y0 + .04, y1 - .5, y1 - .04]) box(.09, .07, d, frame, x, y, cz, statics, .008);
  }

  /* ── doors ── */
  function swingDoor(name, hx, z, width, height, frame, glazed) {
    const pivot = new THREE.Group(); pivot.position.set(hx, .16, z); doorRoot.add(pivot);
    const w = width - .02, part = (pw, ph, pd, mat, x, y, pz = 0) => box(pw, ph, pd, mat, x, y, pz, pivot, .008);
    if (glazed) {
      for (const x of [.07, w - .07]) part(.14, height, .06, frame, x, height / 2);
      part(w - .28, .34, .06, frame, w / 2, .17); part(w - .28, .14, .06, frame, w / 2, height - .07);
      part(w - .28, .07, .06, frame, w / 2, 1.0);
      mesh(new THREE.PlaneGeometry(w - .28, height - .48), M.glass, w / 2, .34 + (height - .48) / 2, 0, pivot);
      part(w - .42, .18, .075, frame, w / 2, .17);                 // raised kick panel
    } else {
      part(w, height, .055, frame, w / 2, height / 2);
      for (const y of [.55, 1.55]) part(w - .3, .7, .075, frame, w / 2, y);
    }
    for (const s of [-1, 1]) {
      cyl(.018, .018, .28, M.brass, w - .11, 1.05, s * .085, pivot, 10);
      for (const y of [.94, 1.16]) part(.025, .025, .06, M.brass, w - .11, y, s * .055);
    }
    for (const y of [.25, height / 2, height - .25]) cyl(.014, .014, .11, M.chrome, 0, y, .035, pivot, 8);
    registerDoor(name, pivot, p => { pivot.rotation.y = p * 1.68; });
  }
  function registerDoor(name, pivot, apply) {
    const d = { name, pivot, apply, t: 0, target: 0, box: new THREE.Box3(), closed: new THREE.Box3(), open: new THREE.Box3() };
    pivot.traverse(o => { o.userData.interactive = 'door'; o.userData.door = d; });
    d.toggle = () => { d.target = d.target ? 0 : 1; };
    doors.push(d);
  }

  /* ── props: merged into ONE mesh each so pick-up systems get the root directly ── */
  const P = (geo, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => ({ geo, mat, x, y, z, rx, ry, rz });
  const B = (w, h, d, r = .01) => new RoundedBoxGeometry(w, h, d, 1, Math.min(r, w / 2.1, h / 2.1, d / 2.1));
  const C = (rt, rb, h, s = 14) => new THREE.CylinderGeometry(rt, rb, h, s);
  const S = r => new THREE.SphereGeometry(r, 14, 10);
  function prop(name, parts, x, y, z, ry = 0, pickable = true) {
    const geos = parts.map(p => {
      const g = p.geo.index ? p.geo.toNonIndexed() : p.geo.clone();
      g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(p.x, p.y, p.z),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(p.rx, p.ry, p.rz)), new THREE.Vector3(1, 1, 1)));
      return g;
    });
    const m = mesh(mergeGeometries(geos, true), M.white, x, y, z, propRoot, 0, ry);
    m.material = parts.map(p => p.mat); m.name = name;
    if (pickable) { m.userData.pickable = true; pickables.push(m); }
    return m;
  }
  const crate = (x, y, z, ry = 0) => {
    const parts = [P(B(.5, .04, .4), M.wood, 0, .02)];
    for (const yy of [.1, .21, .32]) for (const s of [-1, 1])
      parts.push(P(B(.5, .08, .025), M.wood, 0, yy, s * .19), P(B(.025, .08, .36), M.wood, s * .237, yy));
    for (const a of [-1, 1]) for (const b of [-1, 1]) parts.push(P(B(.04, .36, .04), M.wood, a * .22, .18, b * .17));
    return prop('crate', parts, x, y, z, ry);
  };
  const carton = (x, y, z, s = 1, ry = 0) => prop('box', [P(B(.48 * s, .36 * s, .4 * s), M.cardboard, 0, .18 * s),
    P(B(.07 * s, .005, .405 * s), M.brass, 0, .362 * s)], x, y, z, ry);
  const cone = (x, y, z) => prop('cone', [P(B(.38, .04, .38), M.rubber, 0, .02), P(C(.035, .14, .62), M.orange, 0, .35),
    P(C(.078, .098, .1), M.white, 0, .38)], x, y, z);
  const extinguisher = (x, y, z) => prop('extinguisher', [P(C(.085, .085, .45), M.redMetal, 0, .225), P(S(.085), M.redMetal, 0, .45),
    P(C(.025, .025, .08), M.iron, 0, .55), P(B(.14, .025, .03), M.iron, .04, .6),
    P(new THREE.TorusGeometry(.09, .012, 6, 16, Math.PI), M.rubber, .07, .48, 0, 0, 0, -1.3)], x, y, z);
  const barrel = (x, y, z) => prop('barrel', [P(C(.29, .29, .88, 24), M.greenMetal, 0, .44),
    ...[.04, .3, .6, .86].map(h => P(new THREE.TorusGeometry(.292, .014, 6, 28), M.metal, 0, h, 0, Math.PI / 2))], x, y, z);
  const chair = (x, y, z, ry, fab = 2) => prop('chair', [P(B(.46, .07, .45, .03), M.fabrics[fab], 0, .47),
    P(B(.46, .42, .06, .03), M.fabrics[fab], 0, .76, -.2),
    ...[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([a, b]) => P(C(.022, .016, .45, 8), M.wood, a * .18, .225, b * .17)),
    ...[-1, 1].map(a => P(C(.018, .018, .3, 8), M.wood, a * .18, .62, -.2))], x, y, z, ry);
  const vase = (x, y, z, fab) => {
    const pts = [[0, 0], [.07, 0], [.11, .08], [.1, .16], [.045, .24], [.06, .29]].map(p => new THREE.Vector2(...p));
    return prop('vase', [P(new THREE.LatheGeometry(pts, 20), M.fabrics[fab])], x, y, z);
  };
  const shoes = (x, y, z, fab, ry = 0) => prop('shoes', [-1, 1].flatMap(s => [
    P(B(.1, .025, .27), M.rubber, s * .07, .012), P(B(.095, .07, .16, .035), M.fabrics[fab], s * .07, .06, .05),
    P(B(.095, .11, .11, .035), M.fabrics[fab], s * .07, .08, -.07)]), x, y, z, ry);
  const folded = (x, y, z, fab) => prop('folded clothes', [0, 1, 2].map(i =>
    P(B(.34, .045, .28, .02), M.fabrics[(fab + i) % 10], (i - 1) * .006, .023 + i * .046)), x, y, z);
  const hammer = (x, y, z) => prop('hammer', [P(C(.018, .022, .32, 8), M.wood, 0, .03, 0, 0, 0, Math.PI / 2),
    P(B(.06, .06, .15), M.iron, .17, .03)], x, y, z);
  const topiary = (x, z) => prop('planter', [P(C(.22, .16, .45), M.terracotta, 0, .225),
    P(new THREE.TorusGeometry(.215, .025, 8, 24), M.terracotta, 0, .45, 0, Math.PI / 2), P(C(.025, .03, .35, 6), M.bark, 0, .6),
    P(new THREE.IcosahedronGeometry(.24, 2), M.leaf, 0, .92), P(new THREE.IcosahedronGeometry(.15, 2), M.leaf, 0, 1.24)], x, .15, z);

  /* ── garments, racks, mannequins, furniture ── */
  function garmentGeo(kind) {
    const s = new THREE.Shape();
    const pts = kind === 0   // shirt
      ? [[-.06, 0], [-.22, -.05], [-.3, -.42], [-.22, -.45], [-.17, -.2], [-.18, -.68], [.18, -.68], [.17, -.2], [.22, -.45], [.3, -.42], [.22, -.05], [.06, 0]]
      : [[-.06, 0], [-.2, -.05], [-.17, -.22], [-.12, -.4], [-.27, -1.08], [.27, -1.08], [.12, -.4], [.17, -.22], [.2, -.05], [.06, 0]];
    pts.forEach(([x, y], i) => i ? s.lineTo(x, y) : s.moveTo(x, y));
    return new THREE.ExtrudeGeometry(s, { depth: .025, bevelEnabled: true, bevelSize: .012, bevelThickness: .012, bevelSegments: 2 });
  }
  const garments = [garmentGeo(0), garmentGeo(1)];
  function rack(x, z0, z1, seed) {                  // rail runs along Z
    const len = z1 - z0, cz = (z0 + z1) / 2;
    box(.035, .035, len, M.chrome, x, 1.75, cz);
    for (const z of [z0, z1]) {
      cyl(.02, .02, 1.6, M.chrome, x, .95, z);
      box(.55, .04, .05, M.chrome, x, .17, z, statics, .01);
    }
    for (let i = 0, z = z0 + .1; z < z1 - .08; i++, z += .095) {
      const k = (i + seed) % 10, kind = hash(i, seed) > .7 ? 1 : 0;
      mesh(garments[kind], M.fabrics[k], x, 1.66, z, statics, 0, (hash(seed, i) - .5) * .25);
      mesh(new THREE.TorusGeometry(.03, .004, 6, 12, 4.5), M.chrome, x, 1.73, z, statics, 0, Math.PI / 2);
    }
    collide(x - .32, .15, z0, x + .32, 1.8, z1);
  }
  function mannequin(x, y, z, fab, dress = true, ry = 0) {
    const g = new THREE.Group(); g.position.set(x, y, z); g.rotation.y = ry; statics.add(g);
    const lathe = (pts, mat) => mesh(new THREE.LatheGeometry(pts.map(p => new THREE.Vector2(...p)), 24), mat, 0, 0, 0, g);
    cyl(.2, .22, .03, M.chrome, 0, .015, 0, g, 24); cyl(.018, .018, .85, M.chrome, 0, .45, -.07, g);
    for (const s of [-1, 1]) {
      cyl(.055, .035, .82, dress ? M.mannequin : M.fabrics[5], s * .08, .46, 0, g);
      const arm = cyl(.035, .025, .62, M.mannequin, s * .22, 1.14, 0, g); arm.rotation.z = s * .12;
    }
    lathe([[.13, .86], [.15, .95], [.1, 1.08], [.15, 1.3], [.17, 1.42], [.06, 1.5], [.04, 1.58]], M.mannequin);
    if (dress) lathe([[.3, .48], [.2, .8], [.115, 1.08], [.165, 1.3], [.175, 1.42], [.09, 1.47]], M.fabrics[fab]);
    else lathe([[.165, .9], [.13, 1.08], [.175, 1.3], [.19, 1.43], [.07, 1.51]], M.fabrics[fab]);
    mesh(new THREE.SphereGeometry(.095, 20, 16), M.mannequin, 0, 1.68, 0, g).scale.set(.88, 1.15, .95);
  }
  function shelves(x0, x1, z0, z1, levels, h) {
    for (const x of [x0 + .02, x1 - .02]) for (const z of [z0 + .02, z1 - .02]) box(.04, h, .04, M.iron, x, .15 + h / 2, z);
    for (let i = 0; i < levels; i++) slab(x0, .3 + i * (h - .2) / levels, z0, x1, .34 + i * (h - .2) / levels, z1, M.wood);
    collide(x0, .15, z0, x1, .15 + h, z1);
    return i => .34 + i * (h - .2) / levels;
  }
  function counter(x0, z0, x1, z1, body, top) {
    slab(x0, .15, z0, x1, 1.1, z1, body, statics, .02);
    slab(x0 - .05, 1.1, z0 - .05, x1 + .05, 1.17, z1 + .05, top, statics, .02);
    for (let x = x0 + .12; x < x1 - .3; x += .42) slab(x, .32, z1 - .01, x + .32, .95, z1 + .02, body, statics, .01);
    collide(x0 - .05, .15, z0 - .05, x1 + .05, 1.17, z1 + .05);
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    box(.42, .3, .03, M.iron, cx, 1.45, cz, statics, .008);
    mesh(new THREE.PlaneGeometry(.38, .26), M.screen, cx, 1.45, cz - .017, statics, 0, Math.PI);   // faces the clerk
    box(.04, .14, .04, M.iron, cx, 1.23, cz); box(.34, .02, .13, M.iron, cx, 1.18, cz - .16);
    box(.24, .12, .24, M.iron, cx + .45, 1.23, cz, statics, .02);
  }

  /* ── facade elements ── */
  function awning(x0, x1, mat) {
    const zA = 5.52, zB = 6.45, yA = 3.55, yB = 3.05;
    const tri = (verts, uvs) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(verts.flat(), 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs.flat(), 2));
      g.computeVertexNormals(); mesh(g, mat);
    };
    const a = [x0, yA, zA], b = [x1, yA, zA], c = [x1, yB, zB], d = [x0, yB, zB];
    const u0 = x0 / 1.6, u1 = x1 / 1.6;
    tri([a, d, c, a, c, b], [[u0, 1], [u0, 0], [u1, 0], [u0, 1], [u1, 0], [u1, 1]]);
    for (const x of [x0, x1]) tri([[x, yA, zA], [x, yB, zB], [x, yB, zA]], [[0, 1], [.5, 0], [0, 0]]);
    const n = Math.round((x1 - x0) / .28), sw = (x1 - x0) / n, s = new THREE.Shape();   // scalloped valance
    s.moveTo(x0, yB); s.lineTo(x1, yB); s.lineTo(x1, yB - .15);
    for (let i = n - 1; i >= 0; i--) s.quadraticCurveTo(x0 + (i + .5) * sw, yB - .3, x0 + i * sw, yB - .15);
    const g = new THREE.ShapeGeometry(s); worldUV(g, 0, 0, 0, [1.6, 1.6]); mesh(g, mat, 0, 0, zB);
    tube([[x0, yB, zB], [x1, yB, zB]], .022, M.iron);
    for (const x of [x0 + .05, x1 - .05]) tube([[x, 2.95, 5.5], [x, 3.02, 6.0], [x, yB, zB]], .016, M.iron);
  }
  function lantern(x, y, z) {
    box(.12, .2, .04, M.iron, x, y + .1, z + .02);
    tube([[x, y + .15, z], [x, y + .28, z + .1], [x, y + .18, z + .17]], .012, M.iron);
    box(.14, .2, .14, M.lampGlow, x, y, z + .17, statics, .02);
    for (const a of [-1, 1]) for (const b of [-1, 1]) box(.014, .22, .014, M.iron, x + a * .072, y, z + .17 + b * .072);
    cyl(.02, .13, .09, M.iron, x, y + .15, z + .17, statics, 4).rotation.y = Math.PI / 4;
    box(.16, .03, .16, M.iron, x, y - .12, z + .17);
  }
  function gooseneck(x, y) {
    tube([[x, y, 5.5], [x, y + .25, 5.72], [x, y + .18, 5.98], [x, y + .04, 6.0]], .016, M.iron);
    mesh(new THREE.ConeGeometry(.14, .13, 20, 1, true), M.iron, x, y - .01, 6.0);
    mesh(new THREE.SphereGeometry(.05, 10, 8), M.lampGlow, x, y - .05, 6.0);
  }
  function light(parent, color, intensity, dist, x, y, z) {
    const l = new THREE.PointLight(color, intensity, dist, 1.8);
    l.position.set(x, y, z); l.userData.base = intensity; parent.add(l); return l;
  }

  /* ───────────── 3. SHELL ───────────── */
  const units = [
    { x0: -8.4, x1: 0, front: M.brickWhite, side: M.brickWhite, trim: M.trimWhite, inner: M.plaster, floor: M.oak },
    { x0: 0, x1: 8.4, front: M.brickTan, side: M.brickRed, trim: M.trimDark, inner: M.plasterSage, floor: M.walnut },
  ];
  units.forEach((u, idx) => {
    const { x0, x1, trim } = u, cx = (x0 + x1) / 2;
    floor(x0, 0, -5.5, x1, .15, 5.5, u.floor);
    slab(x0 + .15, 3.9, -5.25, x1 - .15, 3.98, 5.25, M.ceiling);
    floor(x0, 4.05, -5.5, x1, 4.25, 5.5, M.roof);

    // front wall, parapet, glazing
    const winL = [x0 + .5, cx - .85], winR = [cx + .85, x1 - .5];
    wall('x', 5.375, x0, x1, 0, 4.25, .25, 1, u.front, u.inner, [
      { a: winL[0], b: winL[1], y0: .75, y1: 3.0, type: 'window' },
      { a: cx - .85, b: cx + .85, y0: .15, y1: 3.0, type: 'door' },
      { a: winR[0], b: winR[1], y0: .75, y1: 3.0, type: 'window' }]);
    wall('x', 5.375, x0, x1, 4.25, idx ? 6.05 : 6.2, .25, 1, u.front, u.front);
    for (const [a, b] of [winL, winR]) {
      windowX(a, b, .75, 3.0, 5.4, trim, 3);
      slab(a - .06, .68, 5.38, b + .06, .76, 5.62, idx ? M.stone : M.trimWhite, statics, .015);    // sill
      slab(a - .06, 3.0, 5.45, b + .06, 3.1, 5.57, trim, statics, .02);                            // head
      slab(a, .15, 5.49, b, .68, 5.53, trim);                                                      // bulkhead
      for (let i = 0; i < 3; i++) {                                                                // raised panels
        const w = (b - a) / 3, px = a + i * w;
        slab(px + .1, .24, 5.52, px + w - .1, .58, 5.56, trim, statics, .018);
      }
      slab(a, .15, 4.35, b, .5, 5.25, M.wood, statics, .02);                                       // display deck
      collide(a, .15, 4.35, b, 1.8, 5.25);
    }
    // recessed entrance
    for (const s of [-1, 1]) {
      const x = cx + s * .85;
      slab(x - .05, .15, 4.55, x + .05, .75, 5.25, trim, statics, .01);
      windowZ(4.55, 5.25, .75, 3.0, x, trim);
      collide(x - .05, .15, 4.5, x + .05, 3.0, 5.5);
      slab(cx + s * .56 - .02, .15, 4.5, cx + s * .56 + .02, 3.0, 4.6, trim);
      mesh(new THREE.PlaneGeometry(.25, 2.8), M.glass, cx + s * .71, 1.6, 4.55);
      collide(cx + s * .56, .15, 4.5, cx + s * .85, 3.0, 4.6);
    }
    slab(cx - .9, 3.0, 4.5, cx + .9, 3.08, 5.25, trim);                                             // soffit
    slab(cx - .56, 2.52, 4.49, cx + .56, 2.62, 4.61, trim, statics, .012);
    mesh(new THREE.PlaneGeometry(1.1, .38), M.glass, cx, 2.81, 4.55);
    slab(cx - .85, .15, 4.55, cx + .85, .158, 5.5, M.stone);                                        // entry mat stone
    swingDoor(idx ? 'thriftFront' : 'boutiqueFront', cx - .55, 4.55, 1.1, 2.35, trim, true);

    // pilasters with base, shaft flutes and capital
    for (const x of [x0 + .22, x1 - .22]) {
      const zf = 5.55;
      box(.38, 4.0, .12, idx ? u.front : trim, x, 2.15, zf, statics, .02);
      box(.46, .35, .18, idx ? M.stone : trim, x, .32, zf, statics, .025);
      box(.48, .12, .2, trim, x, 3.68, zf, statics, .025);
      box(.44, .1, .17, trim, x, 4.12, zf, statics, .02);
      if (!idx) for (const dx of [-.09, 0, .09]) box(.035, 2.9, .03, trim, x + dx, 2.0, 5.62, statics, .012);
    }
    awning(x0 + .4, x1 - .4, idx ? M.awningBrown : M.awningCream);
    slab(x0, 3.72, 5.5, x1, 3.86, 5.62, trim, statics, .025);                                       // frieze mold

    // party-neutral side walls + stockroom partition + rear wall
    const sx = idx ? x1 - .125 : x0 + .125;
    wall('z', sx, -5.25, 5.25, 0, 4.25, .25, idx ? 1 : -1, u.side, u.inner);
    wall('z', sx, -5.25, 5.25, 4.25, 5.05, .25, idx ? 1 : -1, u.side, u.side);
    slab(sx - .18, 5.05, -5.5, sx + .18, 5.14, 5.25, M.stone, statics, .02);
    const dA = idx ? 2.0 : -3.0;
    wall('x', -2.6, idx ? .15 : x0 + .25, idx ? x1 - .25 : -.15, .15, 3.9, .12, 1, u.inner, u.inner,
      [{ a: dA, b: dA + 1.1, y0: .15, y1: 2.55, type: 'door' }]);
    for (const x of [dA - .04, dA + 1.14]) box(.08, 2.45, .16, trim, x, 1.37, -2.6, statics, .012);
    box(1.26, .09, .16, trim, dA + .55, 2.6, -2.6, statics, .012);
    swingDoor(idx ? 'thriftStock' : 'boutiqueStock', dA, -2.6, 1.1, 2.35, trim, false);
    const rA = idx ? 5.9 : -7.2;
    wall('x', -5.375, x0, x1, 0, 4.25, .25, -1, M.brickRed, u.inner, [{ a: rA, b: rA + 1.1, y0: .15, y1: 2.55, type: 'door' }]);
    swingDoor(idx ? 'thriftRear' : 'boutiqueRear', rA, -5.42, 1.1, 2.35, M.greenMetal, false);
    slab(rA - .1, 2.55, -5.62, rA + 1.2, 2.68, -5.5, M.stone, statics, .02);

    // baseboards + crown molding
    const ix0 = x0 + (idx ? .15 : .25), ix1 = x1 - (idx ? .25 : .15);
    for (const y of [.21, 3.84]) {
      const outer = idx ? ix1 : ix0, party = idx ? ix0 : ix1, so = idx ? -1 : 1;
      box(.04, .12, 10.5, trim, outer + so * .02, y, 0, statics, .01);
      for (const [za, zb] of [[-5.25, -.75], [.75, 5.25]]) box(.04, .12, zb - za, trim, party - so * .02, y, (za + zb) / 2, statics, .01);
    }
    // ceiling fixtures + lights
    for (const x of [cx - 2, cx + 2]) for (const z of [-.6, 2.6]) {
      box(1.2, .05, .3, M.iron, x, 3.875, z, statics, .01);
      box(1.12, .02, .24, M.lampGlow, x, 3.845, z);
    }
    light(interior, idx ? 0xffd9a8 : 0xfff1dc, 14, 9, cx, 3.4, 2.3);
    light(interior, idx ? 0xffd9a8 : 0xfff1dc, 11, 8, cx, 3.4, -.8);
    box(.8, .04, .14, M.lampGlow, cx, 3.87, -4);
    light(interior, 0xe8f0ff, 7, 6, cx, 3.3, -4);
  });

  // party wall with sliding barn door
  wall('z', 0, -5.25, 5.25, .15, 3.9, .3, 1, M.plasterSage, M.plaster, [{ a: -.7, b: .7, y0: .15, y1: 2.55, type: 'door' }]);
  wall('z', 0, -5.25, -1.2, 4.25, 4.55, .3, 1, M.brickRed, M.brickRed);
  wall('z', 0, 1.2, 5.25, 4.25, 4.55, .3, 1, M.brickRed, M.brickRed);
  box(.05, .07, 3.0, M.iron, .19, 2.72, -.7);
  {
    const g = new THREE.Group(); g.position.set(.21, .17, 0); doorRoot.add(g);
    box(.06, 2.44, 1.5, M.wood, 0, 1.22, 0, g, .01);
    for (const y of [.15, 1.22, 2.3]) box(.085, .14, 1.5, M.walnut, 0, y, 0, g, .01);
    for (const z of [-.5, .5]) { box(.02, .28, .05, M.iron, .04, 2.48, z, g); mesh(new THREE.TorusGeometry(.06, .015, 8, 20), M.iron, .02, 2.57, z, g, 0, Math.PI / 2); }
    box(.04, .32, .04, M.iron, .07, 1.05, .55, g, .01);
    registerDoor('sliding', g, p => { g.position.z = -1.48 * p; });
  }

  /* ── boutique parapet: panels, sign, dentil cornice ── */
  slab(-7.1, 4.32, 5.5, -1.3, 5.62, 5.57, M.trimWhite, statics, .02);
  mesh(new THREE.PlaneGeometry(5.5, 1.04), signMaterial('BOUTIQUE', '#eee7d6', '#2c2a27'), -4.2, 4.97, 5.575);
  for (const [a, b] of [[-8.1, -7.35], [-1.05, -.3]]) {
    for (const x of [a, b]) box(.06, 1.2, .06, M.trimWhite, x, 4.97, 5.53, statics, .015);
    for (const y of [4.37, 5.57]) box(b - a, .06, .06, M.trimWhite, (a + b) / 2, y, 5.53, statics, .015);
  }
  slab(-8.45, 5.82, 5.45, .02, 5.94, 5.62, M.trimWhite, statics, .02);
  for (let x = -8.3; x < -.05; x += .2) box(.1, .13, .13, M.trimWhite, x, 6.01, 5.57, statics, .01);
  slab(-8.5, 6.08, 5.2, .02, 6.2, 5.72, M.trimWhite, statics, .03);
  slab(-8.58, 6.2, 5.15, .04, 6.34, 5.82, M.trimWhite, statics, .04);
  for (const x of [-4.2 - .98, -4.2 + .98]) lantern(x, 2.35, 5.5);

  /* ── thrift parapet: corbelled brick, soldier course, sign ── */
  for (let x = .1; x < 8.35; x += .085) box(.07, .24, .05, M.brickRed, x, 3.99, 5.52, statics, .006);
  slab(1.7, 4.35, 5.5, 6.7, 5.27, 5.57, M.trimDark, statics, .025);
  mesh(new THREE.PlaneGeometry(4.82, .77), signMaterial('THRIFT STORE', '#e4d6b7', '#33241a', 2400), 4.2, 4.81, 5.576);
  [0, 1, 2].forEach(i => slab(0, 5.55 + i * .1, 5.5, 8.4, 5.65 + i * .1, 5.55 + i * .05, M.brickTan));
  for (let x = .15; x < 8.3; x += .26) box(.13, .18, .14, M.brickRed, x, 5.47, 5.56, statics, .008);
  slab(-.02, 6.05, 5.18, 8.48, 6.18, 5.75, M.stone, statics, .025);
  for (const x of [.25, 4.2, 8.15]) box(.42, .24, .5, M.stone, x, 6.28, 5.45, statics, .03);
  for (const x of [2.4, 4.2, 6.0]) gooseneck(x, 5.33);
  light(exterior, 0xffc57a, 7, 6, -4.2, 2.5, 6.0);
  light(exterior, 0xffc57a, 7, 6, 4.2, 5.2, 6.2);

  /* ───────────── 4. INTERIORS ───────────── */
  // window mannequins
  [[-7.2, 2], [-6.1, 9], [-2.45, 4], [-1.3, 0]].forEach(([x, f], i) => mannequin(x, .5, 4.8, f, i !== 3));
  mannequin(1.4, .5, 4.8, 6, false, .2); mannequin(7.0, .5, 4.8, 3, true, -.2);
  // thrift window clothing rails
  rack(2.55, 4.45, 5.15, 4); rack(5.7, 4.45, 5.15, 7);

  // Boutique
  rack(-7.7, -.6, 2.9, 1); rack(-.55, 1.3, 3.8, 5);
  slab(-5.1, .151, -.1, -3.3, .162, 2.1, M.fabrics[9]);                                   // rug
  slab(-4.9, .85, .55, -3.5, .93, 1.45, M.trimWhite, statics, .02); collide(-4.9, .15, .55, -3.5, .93, 1.45);
  for (const x of [-4.8, -3.6]) for (const z of [.65, 1.35]) box(.07, .72, .07, M.trimWhite, x, .51, z, statics, .012);
  [-4.6, -4.2, -3.8].forEach((x, i) => { folded(x, .93, .8, i * 3); folded(x, .93, 1.2, i * 3 + 1); });
  counter(-2.6, -1.55, -.9, -.95, M.trimWhite, M.oak);
  vase(-2.45, 1.17, -1.25, 7); chair(-1.7, .15, -2.05, 0, 4);
  // fitting rooms
  for (const x of [-7.15, -6.15]) solid(x - .03, .15, -2.54, x + .03, 2.35, -1.25, M.trimWhite, .01);
  tube([[-8.15, 2.35, -1.25], [-6.15, 2.35, -1.25]], .015, M.brass);
  for (let i = 0; i < 16; i++) {
    const x = -8.1 + i * .055;
    cyl(.035, .045, 2.0, M.fabrics[9], x, 1.32, -1.25 + (i % 2) * .03, statics, 8);       // tied-back curtain
    cyl(.035, .045, 2.0, M.fabrics[9], -6.98 + i * .05, 1.32, -1.25 + (i % 2) * .03, statics, 8);
  }
  box(.6, 1.6, .02, M.mirror, -7.65, 1.3, -2.52);
  box(.02, 1.9, .85, M.brass, -8.14, 1.25, 3.7); box(.022, 1.82, .77, M.mirror, -8.13, 1.25, 3.7);
  prop('ottoman', [P(C(.3, .3, .3, 24), M.fabrics[9], 0, .25), P(C(.25, .27, .1, 24), M.brass, 0, .05)], -6.7, .15, -.4);
  extinguisher(-.35, .15, 4.2);

  // Thrift
  rack(2.0, -.9, 2.8, 2); rack(3.0, -.4, 2.6, 8); rack(5.7, -.4, 2.4, 6);
  const shelfY = shelves(7.7, 8.12, -2.2, .9, 5, 2.4);
  for (let lvl = 0; lvl < 3; lvl++) for (let z = -2.1, i = 0; z < -.7; z += .07, i++) {    // books
    const h = .24 + hash(i, lvl) * .12;
    box(.22, h, .055, M.fabrics[(i + lvl * 3) % 10], 7.9, shelfY(lvl) + h / 2, z, statics, .006);
  }
  [-.3, .15, .6].forEach((z, i) => { vase(7.9, shelfY(1), z, i + 6); shoes(7.9, shelfY(0), z, i + 1, -Math.PI / 2); });
  folded(7.9, shelfY(2), 0, 3); vase(7.9, shelfY(3), -1.4, 1); vase(7.9, shelfY(3), .4, 3);
  counter(6.1, 3.0, 7.8, 3.6, M.walnut, M.wood);
  chair(7.2, .15, 2.55, 0, 3);
  // vintage sofa
  slab(4.0, .27, -2.48, 6.0, .58, -1.75, M.fabrics[3], statics, .09);
  slab(4.0, .55, -2.52, 6.0, 1.08, -2.27, M.fabrics[3], statics, .11);
  for (const x of [3.95, 5.87]) slab(x, .27, -2.5, x + .18, .8, -1.73, M.fabrics[3], statics, .08);
  for (const x of [4.15, 5.06]) slab(x, .55, -2.26, x + .8, .7, -1.78, M.fabrics[6], statics, .07);
  for (const x of [4.1, 5.9]) for (const z of [-2.4, -1.85]) cyl(.035, .02, .12, M.walnut, x, .21, z);
  collide(3.95, .15, -2.52, 6.05, 1.08, -1.73);
  // floor lamp
  cyl(.18, .2, .04, M.brass, 6.6, .17, -2.2); cyl(.018, .018, 1.45, M.brass, 6.6, .9, -2.2);
  cyl(.16, .28, .32, M.lampGlow, 6.6, 1.75, -2.2);
  crate(1.0, .15, 3.6, .2); crate(1.55, .15, 3.75, -.15); crate(1.2, .51, 3.65, .5);
  folded(1.55, .51, 3.75, 4); shoes(3.9, .15, 3.6, 6, .7); extinguisher(.45, .15, -2.3);

  // Stockrooms (both)
  for (const [a, b, seed] of [[-5.6, -3.4, 1], [3.5, 5.5, 5]]) {
    const y = shelves(a, b, -5.2, -4.65, 4, 2.3);
    for (let l = 0; l < 3; l++) for (let i = 0; i < 3; i++)
      if (hash(l + seed, i) > .2) carton(a + .38 + i * .65, y(l), -4.92, .8, (hash(i, l) - .5) * .25);
  }
  carton(-1.0, .15, -4.6, 1.2, .3); carton(-1.0, .582, -4.6, .9, -.2); hammer(-1.8, .15, -4.2);
  carton(1.0, .15, -4.7, 1.1); crate(1.1, .15, -3.9, .4); barrel(7.7, .15, -3.3); hammer(7.2, .15, -4.2);

  /* ───────────── 5. ROOF, REAR & STAIR ───────────── */
  wall('x', -5.375, -8.4, 2.2, 4.25, 4.85, .25, -1, M.brickRed, M.brickRed);
  wall('x', -5.375, 3.55, 8.4, 4.25, 4.85, .25, -1, M.brickRed, M.brickRed);
  for (const [a, b] of [[-8.45, 2.2], [3.55, 8.45]]) slab(a, 4.85, -5.56, b, 4.93, -5.2, M.stone, statics, .02);
  function hvac(x, z) {
    solid(x - .8, 4.4, z - .55, x + .8, 5.3, z + .55, M.metal, .05);
    for (const dx of [-.6, .6]) slab(x + dx - .08, 4.25, z - .6, x + dx + .08, 4.4, z + .6, M.iron);
    cyl(.38, .38, .05, M.iron, x + .3, 5.32, z, statics, 28);
    for (let r = .1; r <= .36; r += .085) mesh(new THREE.TorusGeometry(r, .008, 5, 32), M.chrome, x + .3, 5.36, z, statics, Math.PI / 2);
    for (let y = 4.55; y < 5.15; y += .07) box(.6, .022, .03, M.iron, x - .4, y, z + .56);
    tube([[x - .8, 4.5, z], [x - 1.1, 4.45, z], [x - 1.15, 4.27, z]], .035, M.iron);
  }
  hvac(-4.5, -1.5); hvac(4.6, -.5);
  for (const [x, z] of [[-6.8, -3.8], [-2, 2.5], [1.8, -3.5], [6.8, 1.8]]) {
    cyl(.09, .09, .55, M.metal, x, 4.52, z); cyl(.17, .17, .05, M.metal, x, 4.86, z); cyl(.13, .15, .05, M.iron, x, 4.28, z);
  }
  solid(6.2, 4.25, -4.4, 7.2, 4.55, -3.4, M.metal, .04);                                   // roof hatch
  cyl(.02, .03, 1.5, M.iron, -7.6, 5.0, -4.6);
  mesh(new THREE.SphereGeometry(.07, 12, 8), M.beacon, -7.6, 5.8, -4.6);
  const beacon = light(exterior, 0xff2a18, 3, 5, -7.6, 5.9, -4.6);
  // downpipes, conduits, meters
  for (const x of [-8.15, -.35, 8.15]) {
    tube([[x, 4.6, -5.45], [x, 4.4, -5.62], [x, .5, -5.62], [x, .22, -5.85]], .055, M.metal);
    box(.26, .24, .2, M.metal, x, 4.62, -5.58, statics, .02);
    for (const y of [1, 2.4, 3.8]) box(.16, .04, .1, M.iron, x, y, -5.57);
  }
  for (const x of [-5.4, -4.9]) {
    box(.34, .46, .14, M.metal, x, 1.55, -5.57, statics, .02);
    cyl(.1, .1, .06, M.chrome, x, 1.62, -5.66).rotation.x = Math.PI / 2;
    tube([[x, 1.8, -5.58], [x, 3.4, -5.58], [x + .3, 3.6, -5.55]], .022, M.iron);
  }
  // rear floodlights
  for (const x of [-6.65, 6.45]) {
    box(.34, .2, .14, M.iron, x, 3.1, -5.6, statics, .02);
    box(.28, .14, .02, M.lampGlow, x, 3.09, -5.68);
    light(exterior, 0xdde8ff, 10, 8, x, 3.0, -6.1);
  }
  // steel stair to roof (rises toward +X along rear wall)
  const steps = 22, rise = (4.25 - .15) / steps, run = .28, sx0 = -4;
  for (let i = 0; i < steps; i++) {
    const x = sx0 + i * run, top = .15 + (i + 1) * rise;
    floor(x, top - .05, -6.65, x + run + .02, top, -5.65, M.metal);
    box(.025, .05, 1.0, M.iron, x + .01, top - .02, -6.15);
    if (i % 3 === 0) cyl(.022, .022, 1.0, M.iron, x + .14, top + .5, -6.66);
    collide(x, top, -6.72, x + run, top + 1.05, -6.66);
  }
  const sx1 = sx0 + steps * run;
  for (const z of [-6.67, -5.65]) tube([[sx0, .15, z], [sx1, 4.18, z]], .055, M.iron);
  tube([[sx0 + .14, 1.35, -6.66], [sx1, 5.25, -6.66], [3.6, 5.25, -6.66], [3.6, 5.25, -5.55]], .028, M.iron);
  floor(sx1, 4.19, -6.65, 3.6, 4.25, -5.5, M.metal);
  collide(sx1, 4.25, -6.72, 3.66, 5.3, -6.65); collide(3.58, 4.25, -6.7, 3.66, 5.3, -5.55);
  for (const [x, z] of [[2.4, -6.6], [3.55, -6.6], [3.55, -5.65]]) { cyl(.05, .05, 4.05, M.iron, x, 2.17, z); cyl(.022, .022, 1, M.iron, x, 4.75, z); }

  /* ───────────── 6. SITE (sidewalk, alley, street, vehicle, people) ───────────── */
  let leaves = null;
  if (opt.site) {
    floor(-12, 0, 5.5, 12, .15, 8.5, M.sidewalk);
    floor(-12, 0, -9, 12, .15, -5.5, M.sidewalk);
    floor(-12, 0, 8.5, 12, .15, 8.72, M.stone);                                             // curb
    floor(-12, -.05, 8.72, 12, .02, 15.5, M.asphalt);
    for (const z of [12.9, 13.1]) slab(-12, .021, z, 12, .024, z + .09, M.brass);
    slab(-12, .021, 11.3, 12, .024, 11.4, M.white);

    // white sedan, parked at curb
    const car = new THREE.Group(); car.position.set(5, .02, 10); statics.add(car);
    const extrude = (pts, depth, mat, bevel) => {
      const s = new THREE.Shape(); pts.forEach(([x, y], i) => i ? s.lineTo(x, y) : s.moveTo(x, y));
      const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 4 });
      g.translate(0, 0, -depth / 2); return mesh(g, mat, 0, 0, 0, car);
    };
    extrude([[-2.2, .42], [-2.22, .82], [-1.9, .92], [-1.15, .96], [1.0, .94], [2.05, .78], [2.25, .58], [2.18, .34], [-2.05, .32]], 1.62, M.carPaint, .09);
    extrude([[-1.35, .97], [-.75, 1.39], [.35, 1.4], [1.18, .96]], 1.46, M.carGlass, .05);
    extrude([[-.82, 1.39], [-.55, 1.47], [.2, 1.47], [.45, 1.39]], 1.38, M.carPaint, .05);
    for (const s of [-1, 1]) {
      box(.08, .45, .02, M.carPaint, -.2, 1.18, s * .79, car);
      for (const x of [-.2, .7]) box(.14, .025, .02, M.chrome, x - .2, .82, s * .905, car);
      box(.16, .1, .14, M.carPaint, 1.0, 1.02, s * .93, car, .04);
      for (const x of [-1.42, 1.45]) {
        const ax = (r, d, mat, off) => { cyl(r, r, d, mat, x, .33, s * off, car, 28).rotation.x = Math.PI / 2; };
        ax(.4, .06, M.iron, .87); ax(.33, .24, M.rubber, .84); ax(.21, .03, M.chrome, .965); ax(.06, .03, M.iron, .985);
      }
      box(.06, .12, .36, M.lampGlow, 2.28, .66, s * .56, car, .02);
      box(.06, .14, .38, M.tail, -2.29, .72, s * .56, car, .02);
    }
    collide(2.65, .02, 9.05, 7.35, 1.5, 10.95);

    // street lamp, parking meter, bench, bin
    for (const [x, z] of [[9.6, 8.2], [-9.9, 8.2]]) {
      cyl(.16, .22, .45, M.iron, x, .37, z); cyl(.055, .085, 3.6, M.iron, x, 2.3, z);
      cyl(.2, .13, .38, M.lampGlow, x, 4.3, z, statics, 8); cyl(.03, .28, .2, M.iron, x, 4.6, z, statics, 8);
      collide(x - .2, .15, z - .2, x + .2, 3.5, z + .2);
      light(exterior, 0xffc67d, 18, 11, x, 4.2, z);
    }
    cyl(.035, .035, 1.0, M.iron, .6, .65, 8.25); box(.2, .34, .15, M.metal, .6, 1.3, 8.25, statics, .06);
    box(.12, .08, .01, M.screen, .6, 1.36, 8.33);
    for (let i = 0; i < 3; i++) {
      box(1.6, .04, .12, M.wood, -7, .6, 7.85 + i * .14, statics, .012);
      box(1.6, .11, .035, M.wood, -7, .76 + i * .13, 7.78 - i * .02, statics, .01);
    }
    for (const x of [-7.7, -6.3]) { box(.06, .45, .45, M.iron, x, .37, 7.98); box(.05, .55, .05, M.iron, x, .84, 7.74); }
    collide(-7.8, .15, 7.72, -6.2, 1.1, 8.2);
    prop('trash can', [P(C(.27, .23, .85, 20), M.greenMetal, 0, .43), P(C(.3, .3, .07, 20), M.iron, 0, .89)], 8.6, .15, 6.1);

    // planters, A-frame sign
    for (const x of [-5.3, -3.1, 3.1, 5.3]) topiary(x, 5.85);
    const sale = signMaterial('OPEN', '#2a2b28', '#f3efe2', 512, 640);
    prop('sandwich board', [-1, 1].flatMap(s => [
      P(B(.6, .85, .035), M.wood, 0, .42, s * .14, -s * .3),
      P(new THREE.PlaneGeometry(.5, .68), sale, 0, .44, s * .162, -s * .3, s < 0 ? Math.PI : 0)]), -1.5, .15, 6.9);
    cone(8.0, .02, 9.2); cone(8.4, .15, -6.4); cone(9.0, .15, -6.8);

    // rear dumpster + clutter
    solid(-2.6, .3, -8.5, -.6, 1.4, -7.4, M.greenMetal, .06);
    slab(-2.65, 1.4, -8.55, -1.62, 1.48, -7.35, M.iron, statics, .025);
    slab(-1.58, 1.4, -8.55, -.55, 1.48, -7.35, M.iron, statics, .025);
    for (const x of [-2.4, -.8]) for (const z of [-8.3, -7.6]) cyl(.1, .1, .08, M.rubber, x, .25, z).rotation.z = Math.PI / 2;
    for (const x of [-2.1, -1.6, -1.1]) box(.06, .9, .04, M.greenMetal, x, .85, -7.39, statics, .012);
    barrel(.3, .15, -8.0); barrel(.95, .15, -8.2); crate(-3.4, .15, -7.8, .3); carton(-3.4, .51, -7.8, .8);

    // street tree with instanced leaves
    cyl(.1, .17, 2.6, M.bark, -11, 1.45, 7.3);
    for (const [dx, dy, dz] of [[.7, 3.7, .2], [-.7, 3.6, -.2], [.1, 4.1, .6], [0, 4.2, -.5]])
      tube([[-11, 2.5, 7.3], [-11 + dx * .4, 3.1, 7.3 + dz * .4], [-11 + dx, dy, 7.3 + dz]], .045, M.bark);
    const lg = new THREE.CircleGeometry(.09, 6); lg.scale(1, .55, 1);
    leaves = new THREE.InstancedMesh(lg, M.leaf, 2600);
    const d = new THREE.Object3D();
    for (let i = 0; i < 2600; i++) {
      const th = hash(i, 1) * 6.283, ph = Math.acos(2 * hash(i, 2) - 1), r = 1.35 * Math.cbrt(hash(i, 3));
      d.position.set(-11 + r * Math.sin(ph) * Math.cos(th), 3.9 + r * Math.cos(ph) * .85, 7.3 + r * Math.sin(ph) * Math.sin(th));
      d.rotation.set(hash(i, 4) * 6, hash(i, 5) * 6, 0); d.updateMatrix(); leaves.setMatrixAt(i, d.matrix);
    }
    leaves.castShadow = true; group.add(leaves);
    collide(-11.2, .15, 7.1, -10.8, 2.7, 7.5);

    if (opt.people) [[-6.2, 6.8, 7, 1.4], [-2.7, 7.4, 0, -1.6], [1.8, 6.9, 5, .3], [7.4, 7.3, 2, -1.2]].forEach(([x, z, f, ry]) => {
      const g = new THREE.Group(); g.position.set(x, .15, z); g.rotation.y = ry; statics.add(g);
      const cap = (r, l, mat, px, py, pz = 0) => mesh(new THREE.CapsuleGeometry(r, l, 6, 14), mat, px, py, pz, g);
      for (const s of [-1, 1]) {
        cap(.07, .68, M.fabrics[5], s * .09, .48, s * .06).rotation.x = -s * .07;
        box(.11, .08, .25, M.rubber, s * .09, .04, s * .09 + .03, g, .035);
        cap(.045, .5, M.fabrics[f], s * .24, 1.14).rotation.z = s * .09;
        mesh(new THREE.SphereGeometry(.042, 10, 8), M.skin, s * .27, .81, 0, g);
      }
      cap(.165, .36, M.fabrics[f], 0, 1.23).scale.z = .7;
      cap(.05, .08, M.skin, 0, 1.55);
      mesh(new THREE.SphereGeometry(.11, 20, 16), M.skin, 0, 1.7, 0, g);
      mesh(new THREE.SphereGeometry(.12, 20, 12, 0, 6.3, 0, 1.75), M.fabrics[(f + 5) % 10], 0, 1.72, -.012, g, -.35);
    });
  }

  /* ───────────── 7. BAKE STATIC GEOMETRY (merge by material) ───────────── */
  statics.updateMatrixWorld(true);
  const buckets = new Map();
  statics.traverse(o => {
    if (!o.isMesh) return;
    const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    g.applyMatrix4(o.matrixWorld); g.clearGroups();
    if (!buckets.has(o.material)) buckets.set(o.material, []);
    buckets.get(o.material).push(g);
  });
  statics.clear();
  for (const [mat, geos] of buckets) { mesh(mergeGeometries(geos, false), mat); geos.forEach(g => g.dispose()); }

  /* ───────────── 8. PLACEMENT, INTERACTION, API ───────────── */
  scene.add(group);
  function refresh() {                               // call after moving/rotating `group`
    group.updateMatrixWorld(true);
    colliders.length = 0;
    for (const b of localBoxes) colliders.push(b.clone().applyMatrix4(group.matrixWorld));
    for (const d of doors) {
      d.apply(1); d.pivot.updateMatrixWorld(true); d.open.setFromObject(d.pivot);
      d.apply(0); d.pivot.updateMatrixWorld(true); d.closed.setFromObject(d.pivot);
      d.apply(d.t);
      d.box.copy(d.t >= 1 ? d.open : d.closed); colliders.push(d.box);
    }
  }
  group.position.copy(opt.position); group.rotation.y = opt.rotationY; refresh();

  const ray = new THREE.Raycaster(), center = new THREE.Vector2();
  function interact(camera, reach = 2.8) {
    ray.setFromCamera(center, camera); ray.far = reach;
    const hit = ray.intersectObject(group, true)[0];
    const door = hit?.object.userData.door;
    if (door) door.toggle();
    return !!door;
  }
  const onKey = e => { if (e.code === 'KeyE' && !e.repeat) interact(opt.camera); };
  if (opt.camera) window.addEventListener('keydown', onKey);

  let clock = 0, night = 0;
  function update(dt) {
    clock += dt;
    for (const d of doors) {
      if (d.t === d.target) continue;
      d.t = THREE.MathUtils.clamp(d.t + Math.sign(d.target - d.t) * dt * 1.6, 0, 1);
      d.apply(THREE.MathUtils.smootherstep(d.t, 0, 1));
      if (d.t === 0) d.box.copy(d.closed); else if (d.t === 1) d.box.copy(d.open); else d.box.makeEmpty();
    }
    const on = Math.sin(clock * 4) > .4 ? 1 : .05;
    beacon.intensity = beacon.userData.base * on * night;
    M.beacon.emissiveIntensity = .2 + on * 2 * night;
  }
  function setTimeOfDay(hour) {                      // 0..24
    const sun = Math.sin((hour - 6) / 12 * Math.PI);
    night = 1 - THREE.MathUtils.smoothstep(sun, -.05, .4);
    interior.children.forEach(l => l.intensity = l.userData.base * (.45 + .55 * night));
    exterior.children.forEach(l => l.intensity = l.userData.base * night);
    M.lampGlow.emissiveIntensity = .25 + 2.2 * night;
  }
  setTimeOfDay(14);

  return {
    group, colliders, walkables, doors, pickables, materials: M,
    lights: { interior, exterior },
    update, interact, setTimeOfDay, refresh,
    dispose() {
      window.removeEventListener('keydown', onKey);
      group.traverse(o => o.geometry?.dispose());
      scene.remove(group);
    }
  };
}