// scandiHouse.js : enterable Scandinavian house (Three.js r160+)
// Units are metres. Front faces +Z. Origin is at ground level, centre of the house.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const F0 = 0.45;          // ground floor level
const F1 = 3.55;          // upper floor level
const CEIL = 6.25;        // upper ceiling / wall top
const EAVE = 6.38;        // roof top surface at wall line
const RISE = 2.4;         // gable rise (equal for both roofs, so valleys meet cleanly)
const V = (x, y, z) => new THREE.Vector3(x, y, z);

/* ───────────────────────── procedural PBR textures ───────────────────────── */
const hash = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
function noise(u, v, px, py) {                       // tileable value noise, u,v in 0..1
  const x = u * px, y = v * py, xi = Math.floor(x), yi = Math.floor(y);
  const fx = x - xi, fy = y - yi, sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const h = (i, j) => hash((i % px + px) % px, (j % py + py) % py);
  const a = h(xi, yi), b = h(xi + 1, yi), c = h(xi, yi + 1), d = h(xi + 1, yi + 1);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}
const fbm = (u, v, p) => noise(u, v, p, p) * .55 + noise(u, v, p * 4, p * 4) * .3 + noise(u, v, p * 16, p * 16) * .15;

// fn(u,v) -> [r,g,b,height,roughness,metalness]
function pbr(size, tile, fn, { normal = 2, params = {} } = {}) {
  const make = () => { const c = document.createElement('canvas'); c.width = c.height = size; return c; };
  const [cm, cn, cr, cmt] = [make(), make(), make(), make()];
  const ctx = [cm, cn, cr, cmt].map(c => c.getContext('2d'));
  const img = ctx.map(c => c.createImageData(size, size));
  const H = new Float32Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = y * size + x, p = i * 4, s = fn(x / size, 1 - y / size);
    img[0].data.set([s[0], s[1], s[2], 255], p);
    H[i] = s[3];
    const r = s[4] * 255, m = s[5] * 255;
    img[2].data.set([r, r, r, 255], p);
    img[3].data.set([m, m, m, 255], p);
  }
  const at = (x, y) => H[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const dx = (at(x - 1, y) - at(x + 1, y)) * normal, dy = (at(x, y + 1) - at(x, y - 1)) * normal;
    const l = Math.hypot(dx, dy, 1);
    img[1].data.set([(dx / l * .5 + .5) * 255, (dy / l * .5 + .5) * 255, (1 / l * .5 + .5) * 255, 255], (y * size + x) * 4);
  }
  const tex = [cm, cn, cr, cmt].map((c, i) => {
    ctx[i].putImageData(img[i], 0, 0);
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    if (i === 0) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  });
  const m = new THREE.MeshStandardMaterial({
    map: tex[0], normalMap: tex[1], roughnessMap: tex[2], metalnessMap: tex[3],
    roughness: 1, metalness: 1, ...params
  });
  m.userData.tile = tile;   // metres covered by one texture repeat
  return m;
}

function buildMaterials(overrides = {}) {
  const solid = (color, roughness = .7, metalness = 0, extra = {}) =>
    new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });

  const wood = (base, planks, tile, rough, size = 1024, vertical = false) => pbr(size, tile, (u0, v0) => {
    const u = vertical ? v0 : u0, v = vertical ? u0 : v0;
    const row = Math.floor(v * planks), pv = v * planks - row;
    const seam = pv < .025 || Math.abs(((u + hash(row, 3)) % 1) - .5) < .0015;
    const grain = noise(u, v, 4, 160) * .6 + noise(u, v, 24, 480) * .4;
    const k = (.78 + hash(row, 7) * .3 + (grain - .5) * .45) * (seam ? .45 : 1);
    return [base[0] * k, base[1] * k, base[2] * k, seam ? 0 : .7 + grain * .25, rough + grain * .15, 0];
  });

  const M = {
    siding: pbr(1024, 1.83, (u, v) => {                // charcoal painted timber, 6 boards/repeat
      const b = Math.floor(u * 6), pu = u * 6 - b;
      const g = noise(u, v, 180, 5) * .6 + noise(u, v, 600, 24) * .4;
      const wear = fbm(u, v, 4);
      const c = 33 + g * 13 + hash(b, 1) * 5 + (wear > .68 ? 5 : 0);
      const groove = pu < .02;
      return [c, c + 1, c + 2, groove ? 0 : .6 + g * .2, .68 + wear * .2, 0];
    }, { normal: 2.5 }),
    roof: pbr(512, 1.6, (u, v) => {                    // matte black coated steel
      const n = fbm(u, v, 6), c = 32 + n * 12;
      return [c, c + 2, c + 5, n * .25 + Math.sin(u * Math.PI * 24) * .03, .36 + n * .2, .65];
    }, { normal: 1 }),
    oak:   wood([184, 128, 76], 6, 1.2, .5),
    oakV:  wood([184, 128, 76], 7, 1.0, .45, 512, true),
    deck:  wood([158, 112, 74], 8, 1.2, .65, 512),
    floor: wood([196, 160, 118], 10, 1.8, .38),
    fence: wood([150, 108, 70], 6, 1.2, .8, 512, true),
    concrete: pbr(512, 2, (u, v) => {
      const n = fbm(u, v, 8), s = hash(u * 512 | 0, v * 512 | 0);
      const c = 150 + n * 50 - (s > .96 ? 30 : 0);
      return [c, c - 2, c - 7, n + s * .15, .85, 0];
    }),
    drywall: pbr(256, 1.5, (u, v) => { const n = fbm(u, v, 32); return [232 + n * 8, 229 + n * 8, 222 + n * 8, n * .25, .93, 0]; }),
    lawn: pbr(512, 3, (u, v) => {
      const n = fbm(u, v, 8), f = noise(u, v, 256, 256);
      return [62 + n * 40 + f * 20, 94 + n * 45 + f * 30, 36 + n * 20, f, .95, 0];
    }),
    fabric: pbr(256, .5, (u, v) => {
      const w = (Math.sin(u * 400) * Math.sin(v * 400)) * .5 + .5, c = 130 + w * 30 + fbm(u, v, 8) * 25;
      return [c, c - 5, c - 12, w, .95, 0];
    }),
    linen: pbr(256, .8, (u, v) => { const n = fbm(u, v, 12); return [225 + n * 20, 222 + n * 20, 214 + n * 20, n, .9, 0]; }),
    tile: pbr(512, 1.2, (u, v) => {
      const g = (u * 4) % 1 < .025 || (v * 4) % 1 < .025, c = g ? 130 : 200 + fbm(u, v, 6) * 30;
      return [c, c, c - 4, g ? 0 : 1, g ? .9 : .22, 0];
    }),
    black:  solid(0x141517, .45, .55),
    trim:   solid(0x1b1d1f, .6, .25),
    garage: solid(0x303338, .5, .4),
    steel:  solid(0xaeb4b8, .28, .9),
    white:  solid(0xf1efe9, .4),
    stone:  solid(0x3b3d40, .22, .1),
    soil:   solid(0x3a2a1d, 1),
    leaf:   solid(0x4f6b35, .9, 0, { side: THREE.DoubleSide }),
    pine:   solid(0x24402a, .95, 0, { flatShading: true }),
    straw:  solid(0xb6a368, .9, 0, { side: THREE.DoubleSide }),
    red:    solid(0xb42318, .35, .2),
    orange: solid(0xe8641b, .55),
    blue:   solid(0x32566e, .7),
    mirror: solid(0xdde6ea, .03, 1),
    screen: solid(0x07090c, .15, .3, { emissive: 0x3b79b8, emissiveIntensity: .5 }),
    lamp:   solid(0xfff1d6, .5, 0, { emissive: 0xffc47a, emissiveIntensity: 1 }),
    outLamp:solid(0xfff1d6, .5, 0, { emissive: 0xffb45c, emissiveIntensity: 1 }),
    beacon: solid(0x55110a, .4, 0, { emissive: 0xff2a10, emissiveIntensity: 0 }),
    glass:  new THREE.MeshPhysicalMaterial({
      color: 0x9fb8c4, roughness: .04, metalness: 0, transparent: true, opacity: .24,
      clearcoat: 1, envMapIntensity: 1.8, side: THREE.DoubleSide, depthWrite: false
    })
  };
  return Object.assign(M, overrides);
}

/* ───────────────────────── geometry helpers ───────────────────────── */
function worldUV(geo, tile = 1) {                     // box-projected UVs, constant texel density
  const p = geo.attributes.position, n = geo.attributes.normal;
  const uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
    const top = ay >= ax && ay >= az, side = !top && ax > az;
    uv[i * 2] = (side ? p.getZ(i) : p.getX(i)) / tile;
    uv[i * 2 + 1] = (top ? p.getZ(i) : p.getY(i)) / tile;
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return geo;
}

function prismGeo(poly, off) {                        // extrude a planar convex polygon by vector `off`
  const n = V(0, 0, 0);
  poly.forEach((a, i) => {
    const b = poly[(i + 1) % poly.length];
    n.x += (a.y - b.y) * (a.z + b.z); n.y += (a.z - b.z) * (a.x + b.x); n.z += (a.x - b.x) * (a.y + b.y);
  });
  const base = n.dot(off) < 0 ? [...poly].reverse() : poly;
  const top = base.map(p => p.clone().add(off)), out = [];
  const tri = (a, b, c) => [a, b, c].forEach(p => out.push(p.x, p.y, p.z));
  for (let i = 1; i < base.length - 1; i++) { tri(top[0], top[i], top[i + 1]); tri(base[0], base[i + 1], base[i]); }
  base.forEach((a, i) => {
    const j = (i + 1) % base.length;
    tri(a, base[j], top[j]); tri(a, top[j], top[i]);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(out, 3));
  g.computeVertexNormals();
  return g;
}

/* ═════════════════════════════ main builder ═════════════════════════════ */
export function createBuilding(scene, materials = {}, { position = V(0, 0, 0), rotationY = 0 } = {}) {
  const M = buildMaterials(materials);
  const root = new THREE.Group();
  root.name = 'ScandiHouse';
  const bins = new Map();                             // static geometry, merged per material
  const colliders = [], walkables = [], doors = [], pickables = [];
  const interiorLights = new THREE.Group(), exteriorLights = new THREE.Group();
  root.add(interiorLights, exteriorLights);

  const add = (mat, geo) => {
    if (geo.index) geo = geo.toNonIndexed();
    worldUV(geo, mat.userData.tile || 1);
    if (!bins.has(mat)) bins.set(mat, []);
    bins.get(mat).push(geo);
  };
  // box from min/max extents
  const B = (mat, x0, x1, y0, y1, z0, z1) =>
    add(mat, new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2));
  // bevelled box from centre + size
  const R = (mat, x, y, z, w, h, d, r = .02) =>
    add(mat, new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2.1, h / 2.1, d / 2.1)).translate(x, y, z));
  const Cyl = (mat, x, y, z, rt, rb, h, seg = 16) =>
    add(mat, new THREE.CylinderGeometry(rt, rb, h, seg).translate(x, y, z));
  const Rod = (mat, a, b, r = .025) => {
    const d = b.clone().sub(a);
    const g = new THREE.CylinderGeometry(r, r, d.length(), 8);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), d.normalize()));
    g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
    add(mat, g);
  };
  const solid = (x0, x1, y0, y1, z0, z1) => colliders.push(new THREE.Box3(V(x0, y0, z0), V(x1, y1, z1)));

  // invisible walk surfaces; `axis` + y0/y1 make a ramp
  const walkMat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  const walk = (x0, x1, z0, z1, y0, y1 = y0, axis = 'z') => {
    const hx0 = y0, hx1 = y1;
    const p = axis === 'z'
      ? [V(x0, hx0, z0), V(x1, hx0, z0), V(x1, hx1, z1), V(x0, hx1, z1)]
      : [V(x0, hx0, z0), V(x0, hx0, z1), V(x1, hx1, z1), V(x1, hx1, z0)];
    const g = new THREE.BufferGeometry().setFromPoints([p[0], p[1], p[2], p[0], p[2], p[3]]);
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, walkMat);
    m.visible = false; m.userData.walkable = true;
    walkables.push(m); root.add(m);
  };

  /* ── walls with real openings ──
     axis 'x': runs along X at z=c.  axis 'z': runs along Z at x=c.
     out: +1/-1 exterior direction, 0 for partition.  holes: [a,b,y0,y1] */
  function wall(axis, c, a, b, y0, y1, holes = [], out = 0) {
    const T = out ? .24 : .12;
    const put = (mat, u0, u1, v0, v1, w0, w1) => axis === 'x'
      ? B(mat, u0, u1, v0, v1, Math.min(w0, w1), Math.max(w0, w1))
      : B(mat, Math.min(w0, w1), Math.max(w0, w1), v0, v1, u0, u1);
    const cuts = [...new Set([a, b, ...holes.flatMap(h => [h[0], h[1]])])]
      .filter(u => u >= a && u <= b).sort((p, q) => p - q);
    for (let i = 0; i < cuts.length - 1; i++) {
      const u0 = cuts[i], u1 = cuts[i + 1], mid = (u0 + u1) / 2;
      let v = y0;
      const spans = [];
      holes.filter(h => mid > h[0] && mid < h[1]).sort((p, q) => p[2] - q[2]).forEach(h => {
        if (h[2] > v) spans.push([v, h[2]]);
        v = Math.max(v, h[3]);
      });
      if (v < y1) spans.push([v, y1]);
      for (const [s0, s1] of spans) {
        if (out) {
          put(M.siding, u0, u1, s0, s1, c, c + out * T / 2);
          put(M.drywall, u0, u1, s0, s1, c - out * T / 2, c);
          for (let k = Math.ceil(u0 / .305); k * .305 < u1; k++) {       // battens
            const u = k * .305;
            if (u - .022 > u0 && u + .022 < u1) put(M.siding, u - .022, u + .022, s0, s1, c + out * T / 2, c + out * (T / 2 + .028));
          }
        } else put(M.drywall, u0, u1, s0, s1, c - T / 2, c + T / 2);
        if (axis === 'x') solid(u0, u1, s0, s1, c - T / 2, c + T / 2);
        else solid(c - T / 2, c + T / 2, s0, s1, u0, u1);
        if (s0 === y0 && (y0 === F0 || y0 === F1)) {                    // interior baseboards
          const sides = out ? [-out] : [-1, 1];
          sides.forEach(s => put(M.white, u0, u1, s0, s0 + .09, c + s * T / 2, c + s * (T / 2 + .015)));
        }
      }
    }
  }

  // framed window: frame, mullions, glass, sill, head flashing, interior casing
  function windowUnit(axis, c, a, b, y0, y1, out, panes = 2) {
    const put = (mat, u0, u1, v0, v1, d0, d1) => {
      const w0 = c + out * d0, w1 = c + out * d1;
      axis === 'x' ? B(mat, u0, u1, v0, v1, Math.min(w0, w1), Math.max(w0, w1))
                   : B(mat, Math.min(w0, w1), Math.max(w0, w1), v0, v1, u0, u1);
    };
    const f = .07;
    put(M.black, a, a + f, y0, y1, -.04, .15); put(M.black, b - f, b, y0, y1, -.04, .15);
    put(M.black, a + f, b - f, y1 - f, y1, -.04, .15); put(M.black, a + f, b - f, y0, y0 + f, -.04, .15);
    for (let i = 1; i < panes; i++) {
      const u = a + (b - a) * i / panes;
      put(M.black, u - .025, u + .025, y0 + f, y1 - f, .0, .1);
    }
    put(M.glass, a + f, b - f, y0 + f, y1 - f, .045, .055);
    put(M.black, a - .08, b + .08, y0 - .06, y0, .1, .24);               // exterior sill
    put(M.black, a - .08, b + .08, y1, y1 + .06, .1, .2);                // drip cap
    put(M.black, a - .06, a, y0, y1, .12, .165); put(M.black, b, b + .06, y0, y1, .12, .165);
    put(M.oak, a - .05, b + .05, y0 - .04, y0 + .005, -.2, -.1);         // interior stool
    put(M.white, a - .06, a, y0, y1 + .06, -.14, -.12); put(M.white, b, b + .06, y0, y1 + .06, -.14, -.12);
    put(M.white, a, b, y1, y1 + .06, -.14, -.12);
    axis === 'x' ? solid(a, b, y0, y1, c - .06, c + .08) : solid(c - .06, c + .08, y0, y1, a, b);
  }

  /* ── foundation and floors ── */
  B(M.concrete, -6.66, .88, 0, F0 - .03, -5.16, 3.16);
  B(M.concrete, .88, 6.66, 0, F0 - .03, -5.16, -1);
  B(M.floor, -6.5, 1.0, F0 - .03, F0, -5, 3);
  B(M.floor, 1.0, 6.5, F0 - .03, F0, -5, -1);
  walk(-6.5, 1.12, -5, 3.05, F0);
  walk(1.12, 6.5, -5, -1, F0);
  B(M.concrete, 1.0, 6.5, 0, .06, -1, 5.05);                              // garage slab
  walk(1.0, 6.5, -1, 5.05, .06);

  // upper slab with stair opening x[-.25,.95] z[-3.4,.5]
  [[-6.5, -.25, -5, 3], [.95, 6.5, -5, 3], [-.25, .95, -5, -3.4], [-.25, .95, .5, 3]].forEach(([x0, x1, z0, z1]) => {
    B(M.drywall, x0, x1, F1 - .25, F1 - .03, z0, z1);
    B(M.floor, x0, x1, F1 - .03, F1, z0, z1);
    walk(x0, x1, z0, z1, F1);
  });
  B(M.drywall, -6.5, 6.5, CEIL, CEIL + .08, -5, 3);                        // upper ceiling

  /* ── exterior walls ── */
  const up = (a, b) => [a, b, F1 + .7, F1 + 2.15];
  const front = [[-5.6, -3.0, F0 + .5, F0 + 2.4], [-1.2, -.15, F0, F0 + 2.25], [-.03, .45, F0, F0 + 2.25],
                 up(-5.2, -3.7), up(-2.5, -1.0)];
  wall('x', 3, -6.62, 1.0, 0, CEIL, front, 1);
  windowUnit('x', 3, -5.6, -3.0, F0 + .5, F0 + 2.4, 1, 3);
  windowUnit('x', 3, -.03, .45, F0, F0 + 2.25, 1, 1);
  [[-5.2, -3.7], [-2.5, -1.0]].forEach(([a, b]) => windowUnit('x', 3, a, b, F1 + .7, F1 + 2.15, 1));
  wall('x', 3, 1.0, 6.62, F1 - .4, CEIL, [up(1.9, 3.1), up(3.9, 5.6)], 1);
  windowUnit('x', 3, 1.9, 3.1, F1 + .7, F1 + 2.15, 1);
  windowUnit('x', 3, 3.9, 5.6, F1 + .7, F1 + 2.15, 1);

  const backHoles = [[-5.2, -3.0, F0 + .8, F0 + 2.3], [2.2, 4.6, F0, F0 + 2.3], up(-5.0, -3.4), up(3.0, 4.2)];
  wall('x', -5, -6.62, 6.62, 0, CEIL, backHoles, -1);
  windowUnit('x', -5, -5.2, -3.0, F0 + .8, F0 + 2.3, -1);
  windowUnit('x', -5, -5.0, -3.4, F1 + .7, F1 + 2.15, -1);
  windowUnit('x', -5, 3.0, 4.2, F1 + .7, F1 + 2.15, -1);

  const left = [[-3.6, -1.8, F0 + .8, F0 + 2.3], [0, 1.4, F0 + .8, F0 + 2.3], up(-3.7, -2.3), up(.2, 1.6)];
  wall('z', -6.5, -4.88, 2.88, 0, CEIL, left, -1);
  left.forEach(([a, b, y0, y1]) => windowUnit('z', -6.5, a, b, y0, y1, -1));
  const right = [[-3.9, -2.3, F0 + 1.1, F0 + 2.25], [-3.3, -2.5, F1 + 1.2, F1 + 2.1], up(.1, 1.7)];
  wall('z', 6.5, -4.88, 2.88, 0, CEIL, right, 1);
  right.forEach(([a, b, y0, y1]) => windowUnit('z', 6.5, a, b, y0, y1, 1, b - a > 1 ? 2 : 1));

  // garage bump-out
  wall('x', 5, 1.0, 6.62, 0, 3.15, [[1.45, 6.05, 0, 2.55]], 1);
  wall('z', 1.0, 3.12, 4.88, 0, 3.15, [], -1);
  wall('z', 6.5, 2.88, 4.88, 0, 3.15, [], 1);
  [[1.37, 1.45], [6.05, 6.13]].forEach(([a, b]) => B(M.black, a, b, 0, 2.63, 5.1, 5.17));
  B(M.black, 1.37, 6.13, 2.55, 2.66, 5.1, 5.18);

  // corner boards
  [[-6.63, 3.13], [-6.63, -5.13], [6.63, -5.13]].forEach(([x, z]) => R(M.trim, x, CEIL / 2, z, .1, CEIL, .1));
  R(M.trim, 6.63, 1.6, 5.13, .1, 3.2, .1); R(M.trim, .88, 1.6, 5.13, .1, 3.2, .1);

  /* ── gable ends ── */
  function gable(axis, c, a, b, out) {
    const mid = (a + b) / 2, half = (b - a) / 2;
    const P = (u, y, d) => axis === 'x' ? V(u, y, c + out * d) : V(c + out * d, y, u);
    const n = axis === 'x' ? V(0, 0, out * .24) : V(out * .24, 0, 0);
    add(M.siding, prismGeo([P(a, CEIL, -.12), P(b, CEIL, -.12), P(mid, CEIL + RISE, -.12)], n));
    for (let k = Math.ceil(a / .305); k * .305 < b; k++) {
      const u = k * .305, h = RISE * (1 - (Math.abs(u - mid) + .03) / half);
      if (h < .06) continue;
      const p = P(u, CEIL + h / 2, .134);
      add(M.siding, new THREE.BoxGeometry(axis === 'x' ? .044 : .028, h, axis === 'x' ? .028 : .044).translate(p.x, p.y, p.z));
    }
  }
  gable('x', 3, -6.5, .5, 1);
  gable('x', -5, -6.5, .5, -1);
  gable('z', 6.5, -5, 3, 1);

  /* ── standing-seam roofs ── */
  // pts: top surface polygon. run: plan axis ('x'|'z') the seams follow (down-slope).
  function roof(pts, run, thick = .13) {
    add(M.roof, prismGeo(pts.map(p => p.clone().add(V(0, -thick, 0))), V(0, thick, 0)));
    const cross = run === 'x' ? 'z' : 'x';
    const lo = Math.min(...pts.map(p => p[cross])), hi = Math.max(...pts.map(p => p[cross]));
    for (let s = lo + .04; s < hi; s += .42) {
      const hits = [];
      pts.forEach((p, i) => {
        const q = pts[(i + 1) % pts.length];
        if ((p[cross] - s) * (q[cross] - s) < 0) hits.push(p.clone().lerp(q, (s - p[cross]) / (q[cross] - p[cross])));
      });
      if (hits.length >= 2) Rod(M.roof, hits[0].add(V(0, .018, 0)), hits[1].add(V(0, .018, 0)), .022);
    }
    pts.forEach((p, i) => Rod(M.trim, p.clone().add(V(0, -.07, 0)), pts[(i + 1) % pts.length].clone().add(V(0, -.07, 0)), .045));
  }
  const ridge = EAVE + RISE;
  // front-facing gable (ridge along Z at x=-3)
  const dropX = .35 * RISE / 3.5;
  roof([V(-6.85, EAVE - dropX, 3.4), V(-3, ridge, 3.4), V(-3, ridge, -5.4), V(-6.85, EAVE - dropX, -5.4)], 'x');
  roof([V(-3, ridge, 3.4), V(.85, EAVE - dropX, 3.4), V(.85, EAVE - dropX, -5.4), V(-3, ridge, -5.4)], 'x');
  // side gable (ridge along X at z=-1), trimmed along the valleys
  const dropZ = .4 * RISE / 4, vx = -3 + 3.5 * (1 + dropZ / RISE);
  roof([V(vx, EAVE - dropZ, 3.4), V(6.85, EAVE - dropZ, 3.4), V(6.85, ridge, -1), V(-3, ridge, -1)], 'z');
  roof([V(-3, ridge, -1), V(6.85, ridge, -1), V(6.85, EAVE - dropZ, -5.4), V(vx, EAVE - dropZ, -5.4)], 'z');
  Rod(M.black, V(-3, ridge + .04, 3.42), V(-3, ridge + .04, -5.42), .07);    // ridge caps
  Rod(M.black, V(-3, ridge + .04, -1), V(6.87, ridge + .04, -1), .07);

  // gutters + downspouts
  [[3.46, vx], [-5.46, vx]].forEach(([z, x0]) => Rod(M.black, V(x0, EAVE - dropZ - .12, z), V(6.85, EAVE - dropZ - .12, z), .06));
  [[6.75, -5.2], [6.75, 3.18], [-6.75, -5.2]].forEach(([x, z]) => {
    Rod(M.black, V(x, .25, z), V(x, 6.05, z), .045);
    Rod(M.black, V(x, .25, z), V(x, .08, z + (z > 0 ? .3 : -.3)), .045);
    for (let y = 1; y < 6; y += 1.5) Cyl(M.steel, x, y, z, .055, .055, .04);
  });
  // roof vents and flue
  [[2.2, -3], [3.1, -3.2]].forEach(([x, z]) => {
    const y = EAVE + RISE * (1 - Math.abs(z + 1) / 4);
    Cyl(M.black, x, y + .2, z, .06, .06, .45); Cyl(M.black, x, y + .45, z, .1, .1, .06);
  });
  Cyl(M.steel, 4.9, ridge - .1, -1.7, .13, .13, 1.2); Cyl(M.black, 4.9, ridge + .55, -1.7, .22, .22, .08);
  Cyl(M.beacon, 4.9, ridge + .65, -1.7, .045, .045, .09, 10);

  /* ── front shed roof, porch, timber frame ── */
  roof([V(-6.85, 3.75, 3.1), V(6.85, 3.75, 3.1), V(6.85, 3.2, 5.4), V(-6.85, 3.2, 5.4)], 'z', .12);
  add(M.oak, prismGeo([V(-6.6, 3.55, 3.14), V(.85, 3.55, 3.14), V(.85, 3.08, 5.1), V(-6.6, 3.08, 5.1)], V(0, .05, 0))); // soffit
  B(M.oak, -6.6, .88, 2.82, 3.07, 4.76, 4.96);                               // front beam
  [-6.45, -4.35, -2.15, .72].forEach(x => {
    R(M.oak, x, (F0 + 2.82) / 2, 4.86, .18, 2.82 - F0, .18, .012);
    R(M.black, x, F0 + .06, 4.86, .24, .12, .24);
    R(M.black, x, 2.79, 4.86, .22, .07, .22);
    solid(x - .1, x + .1, F0, 2.82, 4.76, 4.96);
    Rod(M.oak, V(x, 3.0, 3.16), V(x, 2.95, 4.8), .06);                       // rafters
  });
  // deck boards
  for (let z = 3.13; z < 5.02; z += .158) B(M.deck, -6.62, .88, F0 - .05, F0, z, Math.min(z + .15, 5.05));
  B(M.trim, -6.62, .88, .08, F0 - .05, 4.93, 4.99);
  walk(-6.62, .88, 3.05, 5.05, F0);
  // steps
  function steps(x0, x1, zTop, dir) {
    for (let i = 0; i < 2; i++) {
      const za = zTop + dir * i * .34, zb = zTop + dir * (i + 1) * .34, top = F0 - (i + 1) * .15;
      B(M.concrete, x0, x1, 0, top - .04, Math.min(za, zb), Math.max(za, zb));
      B(M.deck, x0 - .03, x1 + .03, top - .04, top, Math.min(za, zb), Math.max(za, zb) + .02);
    }
    dir > 0 ? walk(x0, x1, zTop, zTop + .9, F0, .02) : walk(x0, x1, zTop - .9, zTop, .02, F0);
  }
  steps(-2.0, .6, 5.05, 1);

  // back deck
  for (let z = -6.6; z < -5.17; z += .158) B(M.deck, 1.6, 5.2, F0 - .05, F0, z, Math.min(z + .15, -5.14));
  B(M.trim, 1.65, 5.15, 0, F0 - .05, -6.55, -5.2);
  walk(1.6, 5.2, -6.6, -4.95, F0);
  steps(2.4, 4.4, -6.6, -1);

  /* ── doors ── */
  function registerDoor(obj, name, apply) {
    const box = new THREE.Box3();
    Object.assign(obj.userData, { interactive: 'door', name, open: false, t: 0, collider: box, apply });
    obj.userData.toggle = () => { obj.userData.open = !obj.userData.open; };
    colliders.push(box); doors.push(obj); root.add(obj);
  }
  const part = (g, mat, w, h, d, x, y, z, r = .008) => {
    const geo = new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2.1, h / 2.1, d / 2.1));
    const m = new THREE.Mesh(worldUV(geo, mat.userData.tile || 1), mat);
    m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; g.add(m);
    return m;
  };
  const cylPart = (g, mat, rt, rb, h, x, y, z, seg = 16) => {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), mat);
    m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; g.add(m);
    return m;
  };

  function swingDoor(name, x, y, z, w, h, base, angle, mat, entry = false) {
    const g = new THREE.Group();
    g.position.set(x, y, z); g.rotation.y = base;
    part(g, mat, w - .02, h - .02, .055, w / 2, h / 2, 0);
    for (const s of [-1, 1]) {
      part(g, M.steel, .14, .025, .025, w - .16, 1.02, s * .075);
      part(g, M.steel, .025, .025, .05, w - .1, 1.02, s * .05);
      if (entry) {
        for (let i = 1; i < 5; i++) part(g, M.trim, .008, h - .1, .004, w * i / 5.6, h / 2, s * .029);
        part(g, M.black, .14, h - .5, .012, w * .76, h / 2 + .05, s * .031);
        part(g, M.glass, .09, h - .58, .006, w * .76, h / 2 + .05, s * .039);
      }
    }
    for (const hy of [.25, h / 2, h - .25]) cylPart(g, M.steel, .015, .015, .12, 0, hy, .04, 8);
    registerDoor(g, name, t => { g.rotation.y = base + angle * t; });
    // casing
    const along = Math.abs(base) > .1;
    for (const off of [-.035, w + .035]) along
      ? B(M.trim, x - .13, x + .13, y, y + h + .07, z + off - .035, z + off + .035)
      : B(M.trim, x + off - .035, x + off + .035, y, y + h + .07, z - .14, z + .14);
    along ? B(M.trim, x - .13, x + .13, y + h, y + h + .07, z, z + w)
          : B(M.trim, x, x + w, y + h, y + h + .07, z - .14, z + .14);
  }
  swingDoor('Front door', -1.2, F0, 3.02, 1.05, 2.25, 0, 1.55, M.oakV, true);
  swingDoor('Garage entry', 1.0, F0, 1.5, .95, 2.15, -Math.PI / 2, -1.55, M.white);
  swingDoor('Bedroom 1', -1.8, F1, .9, .9, 2.15, -Math.PI / 2, -1.55, M.oakV);
  swingDoor('Bedroom 2', -1.8, F1, -2.6, .9, 2.15, -Math.PI / 2, -1.55, M.oakV);
  swingDoor('Office', 1.0, F1, 1.3, .9, 2.15, -Math.PI / 2, 1.55, M.oakV);
  swingDoor('Bathroom', 1.0, F1, -4.6, .9, 2.15, -Math.PI / 2, 1.55, M.oakV);

  // sliding patio door (fixed leaf + moving leaf)
  const leaf = (g, ox) => {
    [[0, .035, .07, 2.26], [0, 1.165, .07, 2.26]].forEach(([, x, w, h]) => part(g, M.black, w, h, .05, ox + x, h / 2, 0));
    part(g, M.black, 1.2, .08, .05, ox + .6, .04, 0); part(g, M.black, 1.2, .08, .05, ox + .6, 2.24, 0);
    part(g, M.glass, 1.08, 2.12, .012, ox + .6, 1.14, 0);
  };
  const fixed = new THREE.Group(); fixed.position.set(2.2, F0, -5.06); leaf(fixed, 0); root.add(fixed);
  solid(2.2, 3.4, F0, F0 + 2.3, -5.1, -5.02);
  const slide = new THREE.Group(); slide.position.set(3.4, F0, -4.99); leaf(slide, 0);
  part(slide, M.steel, .03, .35, .06, .12, 1.05, .04);
  registerDoor(slide, 'Patio slider', t => { slide.position.x = 3.4 - 1.12 * t; });
  B(M.black, 2.2, 4.6, F0 + 2.28, F0 + 2.34, -5.14, -4.92);

  // sectional overhead garage door: panels ride up, then back under the ceiling
  const gd = new THREE.Group(); gd.position.set(3.75, 0, 4.96);
  const PH = .51;
  const sections = [...Array(5)].map((_, i) => {
    const s = new THREE.Group();
    part(s, M.garage, 4.58, PH - .008, .06, 0, 0, 0);
    for (let k = 0; k < 4; k++) part(s, M.garage, 1.0, PH - .14, .025, -1.71 + k * 1.14, 0, .035, .01);
    if (i === 1) part(s, M.steel, .28, .035, .05, 0, 0, .065);
    gd.add(s); return s;
  });
  const layout = t => sections.forEach((s, i) => {
    const d = i * PH + PH / 2 + t * 2.45, H = 2.62;
    const bend = THREE.MathUtils.clamp((d - H + .25) / .5, 0, 1);
    s.position.set(0, Math.min(d, H), -Math.max(0, d - H));
    s.rotation.x = -bend * Math.PI / 2;
  });
  layout(0);
  registerDoor(gd, 'Garage door', layout);
  [1.55, 5.95].forEach(x => { Rod(M.steel, V(x, .06, 4.85), V(x, 2.65, 4.85), .025); Rod(M.steel, V(x, 2.68, 4.8), V(x, 2.68, 2.3), .025); });
  R(M.white, 3.75, 3.0, 2.4, .35, .16, .5); Rod(M.steel, V(3.75, 2.95, 2.6), V(3.75, 2.8, 4.8), .012);

  /* ── interior walls ── */
  const DH = 2.15;
  wall('z', -1.8, -1, 2.88, F0, F1 - .25, [[0, 2.2, F0, F0 + 2.4]]);
  wall('z', 1.0, -1, 2.88, 0, F1 - .25, [[1.5, 2.45, F0, F0 + DH]]);
  wall('x', -1, 1.06, 6.38, 0, F1 - .25);
  wall('z', -1.8, -4.88, 2.88, F1, CEIL, [[.9, 1.8, F1, F1 + DH], [-2.6, -1.7, F1, F1 + DH]]);
  wall('z', 1.0, -4.88, 2.88, F1, CEIL, [[1.3, 2.2, F1, F1 + DH], [-4.6, -3.7, F1, F1 + DH]]);
  wall('x', -1, -6.38, -1.86, F1, CEIL);
  wall('x', -1, 1.06, 6.38, F1, CEIL);

  // garage-entry steps
  B(M.concrete, 1.06, 1.5, .06, .3, 1.35, 2.6); B(M.concrete, 1.5, 1.85, .06, .18, 1.35, 2.6);
  walk(1.12, 1.95, 1.35, 2.6, F0, .06, 'x');

  /* ── staircase ── */
  const N = 17, run = 4.6 / N, rise = (F1 - F0) / N, z0 = 1.2;
  for (let i = 0; i < N; i++) {
    const za = z0 - i * run, top = F0 + (i + 1) * rise;
    B(M.oak, -.25, .94, top - .05, top, za - run, za + .025);
    B(M.white, -.22, .92, top - rise, top - .05, za - .02, za);
  }
  for (const x of [-.25, .91]) add(M.white, prismGeo(
    [V(x, F0, z0), V(x, F0 + .22, z0), V(x, F1, z0 - 4.6), V(x, F1 - .32, z0 - 4.6), V(x, F0, z0 - .45)], V(.04, 0, 0)));
  walk(-.25, .94, -3.4, z0, F1, F0);
  const hAt = z => F0 + (z0 - z) / 4.6 * (F1 - F0);
  for (let i = 0; i <= N; i += 2) {
    const z = z0 - i * run;
    Rod(M.black, V(-.22, hAt(z), z), V(-.22, hAt(z) + .95, z), .015);
  }
  Rod(M.oak, V(-.22, F0 + .95, z0), V(-.22, F1 + .95, -3.4), .035);
  for (let i = 0; i < 6; i++) {
    const za = z0 - i * 4.6 / 6, zb = za - 4.6 / 6;
    solid(-.28, -.22, F0, hAt(zb) + .9, zb, za);
    if (za <= -.9) solid(.93, .99, F0, hAt(zb) + .9, zb, za);
  }
  solid(-.25, .95, F0, F1 - .3, -3.45, -3.38);
  // guard rail around the stair opening
  Rod(M.oak, V(-.27, F1 + 1, -3.4), V(-.27, F1 + 1, .52), .035);
  Rod(M.oak, V(-.27, F1 + 1, .52), V(.94, F1 + 1, .52), .035);
  for (let z = -3.4; z <= .52; z += .14) Rod(M.black, V(-.27, F1, z), V(-.27, F1 + 1, z), .01);
  for (let x = -.13; x < .95; x += .14) Rod(M.black, V(x, F1, .52), V(x, F1 + 1, .52), .01);
  solid(-.3, -.23, F1, F1 + 1, -3.4, .55);
  solid(-.3, .95, F1, F1 + 1, .49, .56);

  /* ═══════════ furniture (static) ═══════════ */
  const block = (x, z, w, d, y, h) => solid(x - w / 2, x + w / 2, y, y + h, z - d / 2, z + d / 2);
  const table = (x, y, z, w, d, h, top = M.oak, leg = M.black) => {
    R(top, x, y + h, z, w, .06, d, .02);
    for (const sx of [-1, 1]) for (const sz of [-1, 1])
      Cyl(leg, x + sx * (w / 2 - .1), y + h / 2, z + sz * (d / 2 - .1), .028, .02, h, 8);
    block(x, z, w, d, y, h);
  };

  // living room
  R(M.linen, -4.3, F0 + .012, -.2, 3.2, .02, 3.0, .008);
  R(M.fabric, -3.0, F0 + .27, -.2, .95, .26, 2.5, .09);
  R(M.fabric, -2.58, F0 + .68, -.2, .22, .62, 2.5, .09);
  for (const z of [-1.38, .98]) R(M.fabric, -3.0, F0 + .5, z, .95, .34, .2, .08);
  for (let i = 0; i < 3; i++) {
    R(M.fabric, -3.08, F0 + .47, -.91 + i * .71, .76, .16, .69, .07);
    R(M.linen, -2.77, F0 + .72, -.91 + i * .71, .18, .4, .5, .08);
  }
  block(-2.95, -.2, 1.05, 2.6, F0, .9);
  table(-4.35, F0, -.2, .75, 1.3, .38);
  R(M.blue, -4.3, F0 + .435, -.4, .28, .05, .36); R(M.white, -4.32, F0 + .475, -.38, .24, .03, .32);
  R(M.oak, -6.1, F0 + .3, -.3, .45, .45, 2.2, .02); block(-6.1, -.3, .45, 2.2, F0, .55);
  for (let i = -1; i <= 1; i++) B(M.black, -5.88, -5.865, F0 + .14, F0 + .46, -.3 + i * .72 - .33, -.3 + i * .72 + .33);
  R(M.black, -6.32, F0 + 1.4, -.3, .06, .9, 1.55); B(M.screen, -6.285, -6.28, F0 + 1.0, F0 + 1.8, -1.03, .43);
  // wood stove with flue
  R(M.black, -2.5, F0 + .55, -4.45, .65, .75, .5, .06); Cyl(M.black, -2.5, F0 + 1.9, -4.55, .09, .09, 1.9);
  B(M.lamp, -2.68, -2.32, F0 + .4, F0 + .68, -4.195, -4.19);
  B(M.stone, -3.0, -2.0, F0, F0 + .03, -4.85, -3.9);
  for (const sx of [-.25, .25]) Rod(M.black, V(-2.5 + sx, F0, -4.45), V(-2.5 + sx * .8, F0 + .2, -4.45), .03);
  block(-2.5, -4.45, .65, .5, F0, 1);
  // bookshelf
  for (let k = 0; k < 5; k++) R(M.oak, -4.2, F0 + .05 + k * .45, 2.66, 1.4 * (k ? 1 : .98), .035, .3);
  for (const x of [-4.9, -3.5]) R(M.oak, x, F0 + .48, 2.66, .04, .95, .3);
  for (let k = 0; k < 2; k++) for (let i = 0; i < 20; i++) {
    const h = .22 + hash(i, k) * .14;
    B([M.blue, M.white, M.red, M.trim, M.straw][i % 5], -4.82 + i * .062, -4.77 + i * .062, F0 + .07 + k * .45, F0 + .07 + k * .45 + h, 2.55, 2.76);
  }
  // floor lamp
  Cyl(M.black, -6.0, F0 + .02, 2.3, .18, .18, .04); Rod(M.black, V(-6, F0, 2.3), V(-6, F0 + 1.55, 2.3), .015);
  Cyl(M.linen, -6.0, F0 + 1.65, 2.3, .16, .24, .3); Cyl(M.lamp, -6, F0 + 1.6, 2.3, .05, .05, .1);

  // kitchen (along right wall + back)
  const counter = (x0, x1, z0c, z1c) => {
    B(M.trim, x0 + .04, x1 - .04, F0, F0 + .1, z0c + .04, z1c - .04);
    B(M.oak, x0, x1, F0 + .1, F0 + .87, z0c, z1c);
    R(M.stone, (x0 + x1) / 2, F0 + .9, (z0c + z1c) / 2, x1 - x0 + .04, .055, z1c - z0c + .04, .012);
    solid(x0, x1, F0, F0 + .93, z0c, z1c);
  };
  counter(5.72, 6.34, -4.2, -1.1);
  for (let z = -4.15; z < -1.2; z += .6) {
    B(M.trim, 5.712, 5.722, F0 + .12, F0 + .85, z - .006, z + .006);
    B(M.black, 5.69, 5.715, F0 + .72, F0 + .74, z + .15, z + .45);
  }
  B(M.steel, 5.82, 6.22, F0 + .928, F0 + .935, -3.4, -2.75);
  Rod(M.black, V(6.25, F0 + .93, -3.05), V(6.25, F0 + 1.25, -3.05), .022);
  Rod(M.black, V(6.25, F0 + 1.25, -3.05), V(5.98, F0 + 1.22, -3.05), .022);
  B(M.black, 5.77, 6.3, F0 + .928, F0 + .94, -2.0, -1.3);
  for (const z of [-1.82, -1.48]) for (const x of [5.9, 6.16]) Cyl(M.steel, x, F0 + .945, z, .09, .09, .008, 20);
  R(M.black, 6.12, F0 + 1.75, -1.65, .5, .14, .8); R(M.black, 6.24, F0 + 2.3, -1.65, .26, 1.0, .3);
  R(M.steel, 1.5, F0 + 1.0, -4.5, .8, 2.0, .7, .03);
  B(M.trim, 1.12, 1.88, F0 + .78, F0 + .795, -4.16, -4.145);
  for (const y of [.55, 1.25]) Rod(M.black, V(1.78, F0 + y - .2, -4.1), V(1.78, F0 + y + .2, -4.1), .016);
  block(1.5, -4.5, .8, .7, F0, 2);
  counter(2.8, 4.6, -2.85, -2.15);                                           // island
  table(-.95 - 3.0, F0, -3.0, 1.1, 1.8, .74);                                 // dining table
  // pendants
  [[3.25, -2.5], [4.15, -2.5], [-3.95, -3.0]].forEach(([x, z]) => {
    Rod(M.black, V(x, F1 - .25, z), V(x, F0 + 1.95, z), .006);
    Cyl(M.black, x, F0 + 1.86, z, .04, .18, .2, 24); Cyl(M.lamp, x, F0 + 1.755, z, .1, .1, .015, 24);
  });
  // entry: coat rail, console, mirror, mat
  R(M.oak, -1.69, F0 + 1.7, -.55, .04, .09, .75);
  for (let i = 0; i < 4; i++) Rod(M.black, V(-1.68, F0 + 1.7, -.82 + i * .18), V(-1.57, F0 + 1.73, -.82 + i * .18), .012);
  R(M.fabric, -1.57, F0 + 1.28, -.64, .12, .75, .34, .05);
  R(M.mirror, -1.73, F0 + 1.5, 2.55, .015, 1.0, .45);
  R(M.trim, -.68, F0 + .012, 2.55, .9, .02, .55);
  R(M.trim, -.68, F0 + .012, 3.55, .95, .025, .6);

  // beds, nightstands, wardrobes
  function bed(x, z, w) {
    R(M.oak, x, F1 + .22, z, 2.15, .24, w + .12, .03);
    R(M.linen, x + .02, F1 + .45, z, 2.02, .24, w, .09);
    R(M.blue, x + .35, F1 + .555, z, 1.35, .08, w + .06, .035);
    R(M.oak, x - 1.12, F1 + .62, z, .1, 1.05, w + .2, .03);
    for (const s of w > 1.3 ? [-.38, .38] : [0]) R(M.white, x - .75, F1 + .63, z + s, .42, .14, .62, .07);
    block(x, z, 2.25, w + .15, F1, .6);
    R(M.oak, x - .9, F1 + .28, z + w / 2 + .36, .45, .5, .42);
    block(x - .9, z + w / 2 + .36, .45, .42, F1, .55);
    Cyl(M.black, x - .9, F1 + .66, z + w / 2 + .36, .025, .08, .26); Cyl(M.lamp, x - .9, F1 + .86, z + w / 2 + .36, .09, .14, .17);
  }
  bed(-5.1, .75, 1.65);
  bed(-5.1, -3.3, 1.2);
  for (const [x, z] of [[-2.7, 2.55], [-2.7, -4.55]]) {
    R(M.white, x, F1 + 1.1, z, 1.4, 2.2, .6, .015);
    for (const s of [-.04, .04]) R(M.black, x + s, F1 + 1.1, z + (z > 0 ? -.31 : .31), .018, .5, .025);
    block(x, z, 1.4, .6, F1, 2.2);
  }
  // office
  table(5.75, F1, 1.0, .75, 1.7, .74);
  for (const z of [.65, 1.35]) {
    R(M.black, 6.0, F1 + 1.15, z, .04, .4, .66); B(M.screen, 5.975, 5.979, F1 + .97, F1 + 1.33, z - .31, z + .31);
    Rod(M.black, V(6.02, F1 + .76, z), V(6.02, F1 + 1.05, z), .025);
  }
  R(M.black, 5.57, F1 + .79, 1.0, .16, .025, .45);
  for (let k = 0; k < 3; k++) R(M.oak, 3.2, F1 + 1.3 + k * .4, -.82, 2.0, .035, .24);
  for (let i = 0; i < 24; i++) B([M.blue, M.white, M.trim, M.red][i % 4], 2.3 + i * .06, 2.35 + i * .06, F1 + 1.32, F1 + 1.55 + hash(i, 4) * .1, -.9, -.74);
  R(M.linen, 4.5, F1 + .012, 1.0, 2.2, .02, 2.2);

  // bathroom
  B(M.tile, 1.06, 6.38, F1, F1 + .012, -4.88, -1.06);
  R(M.oak, 2.7, F1 + .6, -1.33, 1.2, .5, .5);
  R(M.white, 2.7, F1 + .88, -1.33, 1.24, .08, .54);
  Cyl(M.stone, 2.7, F1 + .93, -1.35, .19, .14, .08, 24);
  Rod(M.black, V(2.7, F1 + .9, -1.11), V(2.7, F1 + 1.12, -1.11), .018); Rod(M.black, V(2.7, F1 + 1.12, -1.11), V(2.7, F1 + 1.1, -1.28), .018);
  R(M.mirror, 2.7, F1 + 1.65, -1.075, 1.0, .8, .012);
  block(2.7, -1.33, 1.24, .54, F1, .95);
  R(M.white, 4.4, F1 + .22, -1.55, .38, .42, .56, .15); R(M.white, 4.4, F1 + .62, -1.18, .48, .42, .2, .04);
  R(M.white, 4.4, F1 + .45, -1.58, .42, .05, .5, .02);
  block(4.4, -1.45, .5, .75, F1, .85);
  B(M.tile, 6.34, 6.38, F1, F1 + 2.2, -4.88, -3.7); B(M.tile, 4.9, 6.38, F1, F1 + 2.2, -4.88, -4.84);
  R(M.white, 5.65, F1 + .05, -4.25, 1.4, .08, 1.15);
  B(M.glass, 4.94, 4.96, F1 + .1, F1 + 2.0, -4.84, -3.7);
  solid(4.92, 4.98, F1, F1 + 2, -4.84, -3.7);
  Rod(M.steel, V(6.3, F1 + 1, -4.3), V(6.3, F1 + 2.1, -4.3), .015); Cyl(M.steel, 6.14, F1 + 2.1, -4.3, .12, .12, .025);

  // garage workbench, shelving, pegboard
  table(5.85, .06, .2, .7, 2.0, .9, M.deck);
  R(M.trim, 6.33, 1.7, .2, .04, .9, 1.9);
  for (let i = 0; i < 7; i++) {
    const z = -.55 + i * .25;
    Rod(M.steel, V(6.29, 1.95, z), V(6.29, 1.5 + hash(i, 2) * .2, z), .014);
    R(i % 2 ? M.red : M.black, 6.28, 2.0, z, .045, .09, .12);
  }
  for (let k = 0; k < 4; k++) R(M.steel, 2.6, .2 + k * .62, -.68, 2.2, .04, .5, .008);
  for (const x of [1.52, 3.68]) for (const z of [-.91, -.45]) Rod(M.black, V(x, .06, z), V(x, 2.15, z), .022);
  block(2.6, -.68, 2.2, .5, .06, 2.1);

  /* ═══════════ exterior details & site ═══════════ */
  // wall sconces + house number
  [[-1.5, 2.25], [.72, 2.25], [1.2, 2.25], [6.3, 2.25]].forEach(([x, y]) => {
    const z = x > 1 ? 5.17 : 3.19;
    R(M.black, x, y, z, .12, .34, .1); B(M.outLamp, x - .035, x + .035, y - .19, y - .165, z - .03, z + .03);
  });
  for (const x of [-5.4, -3.2, -.7]) Cyl(M.outLamp, x, 3.22, 4.5, .07, .07, .03);
  const numC = document.createElement('canvas'); numC.width = numC.height = 128;
  const nx = numC.getContext('2d');
  nx.fillStyle = '#16181a'; nx.fillRect(0, 0, 128, 128);
  nx.fillStyle = '#e9e6df'; nx.font = '600 92px sans-serif'; nx.textAlign = 'center'; nx.textBaseline = 'middle'; nx.fillText('9', 64, 70);
  const numT = new THREE.CanvasTexture(numC); numT.colorSpace = THREE.SRGBColorSpace;
  const plate = new THREE.Mesh(new THREE.PlaneGeometry(.26, .26), new THREE.MeshStandardMaterial({ map: numT }));
  plate.position.set(.7, 1.75, 3.16); root.add(plate);

  // AC condenser, utility meter, conduit
  B(M.concrete, -7.45, -6.7, 0, .1, -4.3, -3.2);
  R(M.white, -7.07, .5, -3.75, .6, .8, .9, .05);
  for (let y = .2; y < .86; y += .07) B(M.trim, -7.385, -7.37, y, y + .025, -4.1, -3.4);
  block(-7.07, -3.75, .65, .95, 0, .9);
  Rod(M.steel, V(-7.0, .7, -3.3), V(-6.64, 1.0, -3.3), .025);
  R(M.steel, -6.7, 1.5, 1.95, .12, .45, .32); Cyl(M.glass, -6.79, 1.55, 1.95, .09, .09, .08);
  Rod(M.steel, V(-6.69, 0, 1.95), V(-6.69, 1.3, 1.95), .025);

  // ground: lawn, walkway, driveway, sidewalk, curb
  B(M.lawn, -9, 9, -.08, .01, -9, 10);
  walk(-9, 9, -9, 10, .01);
  for (let z = 5.75; z < 9.9; z += .9) R(M.concrete, -.7, .02, z + .42, 1.7, .05, .84, .012);
  for (let z = 5.08; z < 9.9; z += 1.64) R(M.concrete, 3.75, .022, z + .8, 4.9, .08, 1.6, .012);
  for (let x = -9; x < 8.9; x += 2) R(M.concrete, x + 1, .02, 10.75, 1.98, .08, 1.5, .01);
  R(M.concrete, 0, .05, 11.6, 18, .14, .2, .03);
  walk(-9, 9, 10, 11.5, .06);

  // planting beds
  for (const [x0, x1] of [[-6.8, -2.2], [-9, -6.8]]) B(M.soil, x0, x1, .005, .035, 5.15, 6.15);

  // timber fence with posts and rails
  function fence(axis, c, a, b) {
    const P = (u, y, d) => axis === 'x' ? V(u, y, c + d) : V(c + d, y, u);
    for (let u = a; u < b; u += .16) {
      const p = P(u + .07, .9 + hash(u, c) * .015, 0);
      R(M.fence, p.x, p.y, p.z, axis === 'x' ? .145 : .025, 1.7, axis === 'x' ? .025 : .145, .006);
    }
    for (let u = a; u <= b; u += 2) { const p = P(u, .93, -.07); R(M.fence, p.x, p.y, p.z, .11, 1.86, .11); }
    for (const y of [.35, 1.5]) Rod(M.fence, P(a, y, -.04), P(b, y, -.04), .035);
    axis === 'x' ? solid(a, b, 0, 1.8, c - .1, c + .1) : solid(c - .1, c + .1, 0, 1.8, a, b);
  }
  fence('z', -9, -9, 6); fence('z', 9, -9, 6); fence('x', -9, -9, 9);
  fence('x', 3.2, -9, -7.7); fence('x', 3.2, 7.7, 9);                         // side gates left open

  // instanced grass clumps and lawn tufts
  const blade = new THREE.ConeGeometry(.012, 1, 3).translate(0, .5, 0);
  function grass(mat, count, place) {
    const im = new THREE.InstancedMesh(blade, mat, count), o = new THREE.Object3D();
    for (let i = 0; i < count; i++) { place(o, i); o.updateMatrix(); im.setMatrixAt(i, o.matrix); }
    im.receiveShadow = true; root.add(im);
  }
  const clumps = [[-6.3, 5.6], [-5.3, 5.8], [-4.2, 5.55], [-3.1, 5.75], [-7.6, 5.6], [-8.4, 5.7], [1.1, 5.5], [7.1, 5.6], [8, 5.3]];
  grass(M.straw, clumps.length * 110, (o, i) => {
    const [x, z] = clumps[i % clumps.length], a = hash(i, 1) * 6.28, r = hash(i, 2) * .18;
    o.position.set(x + Math.cos(a) * r, 0, z + Math.sin(a) * r);
    o.rotation.set(Math.sin(a) * r * 2.8, 0, -Math.cos(a) * r * 2.8);
    o.scale.set(1, .35 + hash(i, 3) * .4, 1);
  });
  grass(M.leaf, 6000, (o, i) => {
    let x = -8.8 + hash(i, 5) * 17.6, z = 5.2 + hash(i, 6) * 4.7;
    if (x > -2.1 && x < 6.3) x = -8.8 + hash(i, 7) * 6.6;                    // keep paths clear
    o.position.set(x, 0, z); o.rotation.set(hash(i, 8) - .5, 0, hash(i, 9) - .5);
    o.scale.set(.5, .05 + hash(i, 10) * .08, .5);
  });
  // shrubs (clusters of leaves) and background conifers
  const leafGeo = new THREE.CircleGeometry(.055, 6);
  const shrubs = [[-5.9, 5.45], [-3.7, 5.45], [-7.9, 4.4], [7.6, 4.3], [-7.8, -1], [7.8, -3]];
  const leaves = new THREE.InstancedMesh(leafGeo, M.leaf, shrubs.length * 420), lo = new THREE.Object3D();
  for (let i = 0; i < leaves.count; i++) {
    const [x, z] = shrubs[i % shrubs.length], a = hash(i, 11) * 6.28, c = hash(i, 12) * 2 - 1;
    const s = Math.sqrt(1 - c * c), r = .28 + hash(i, 13) * .13;
    lo.position.set(x + s * Math.cos(a) * r, .33 + c * r * .8, z + s * Math.sin(a) * r);
    lo.rotation.set(hash(i, 14) * 6, hash(i, 15) * 6, 0); lo.updateMatrix(); leaves.setMatrixAt(i, lo.matrix);
  }
  leaves.castShadow = true; root.add(leaves);
  [[-7.6, -7.4, 1.15], [-5.4, -8, .9], [7.4, -7.5, 1.2], [5.2, -8.1, .85], [-8, -4.6, .8]].forEach(([x, z, s]) => {
    Cyl(M.soil, x, s, z, .1 * s, .17 * s, 2 * s, 8);
    for (let k = 0; k < 6; k++) Cyl(M.pine, x, (1.4 + k * .65) * s, z, 0, (1.15 - k * .15) * s, 1.25 * s, 11);
    block(x, z, .35, .35, 0, 3);
  });

  /* ═══════════ pickable props ═══════════ */
  function prop(name, x, y, z, build, ry = 0) {
    const g = new THREE.Group();
    g.name = name; g.position.set(x, y, z); g.rotation.y = ry;
    g.userData.pickable = true;
    build(g); root.add(g); pickables.push(g);
  }
  const chair = g => {
    part(g, M.oak, .44, .05, .44, 0, .46, 0, .02);
    for (const sx of [-.18, .18]) for (const sz of [-.18, .18]) cylPart(g, M.black, .018, .018, .45, sx, .225, sz, 8);
    for (const sx of [-.18, .18]) cylPart(g, M.black, .016, .016, .46, sx, .7, -.19, 8);
    part(g, M.oak, .44, .16, .035, 0, .86, -.19, .012);
  };
  [[-4.8, -3.4, Math.PI / 2], [-4.8, -2.6, Math.PI / 2], [-3.1, -3.4, -Math.PI / 2], [-3.1, -2.6, -Math.PI / 2]]
    .forEach(([x, z, r], i) => prop('Dining chair ' + i, x, F0, z, chair, r));
  prop('Office chair', 4.95, F1, 1.0, chair, Math.PI / 2);
  for (let i = 0; i < 3; i++) prop('Stool ' + i, 3.15 + i * .55, F0, -1.8, g => {
    cylPart(g, M.oak, .18, .18, .06, 0, .66, 0, 24);
    for (let k = 0; k < 4; k++) cylPart(g, M.black, .016, .016, .64, Math.cos(k * 1.57) * .12, .32, Math.sin(k * 1.57) * .12, 8);
  });
  const mug = g => cylPart(g, M.white, .045, .04, .1, 0, .05, 0);
  prop('Mug', -4.2, F0 + .41, .25, mug); prop('Island mug', 3.0, F0 + .93, -2.5, mug); prop('Desk mug', 5.6, F1 + .77, 1.6, mug);
  prop('Fruit bowl', 3.9, F0 + .93, -2.45, g => {
    cylPart(g, M.stone, .2, .11, .08, 0, .04, 0, 24);
    for (let i = 0; i < 5; i++) {
      const s = new THREE.Mesh(new THREE.SphereGeometry(.055, 16, 12), i % 2 ? M.orange : M.red);
      s.position.set(Math.cos(i * 1.26) * .09, .11, Math.sin(i * 1.26) * .09); g.add(s);
    }
  });
  const extinguisher = g => {
    cylPart(g, M.red, .085, .085, .45, 0, .225, 0);
    cylPart(g, M.black, .03, .05, .09, 0, .495, 0);
    part(g, M.black, .15, .025, .035, .04, .55, 0);
  };
  prop('Extinguisher (garage)', 1.35, .06, .9, extinguisher); prop('Extinguisher (kitchen)', 2.3, F0, -4.6, extinguisher);
  const crate = g => {
    part(g, M.deck, .5, .36, .4, 0, .2, 0);
    for (const y of [.06, .34]) part(g, M.fence, .53, .06, .43, 0, y, 0);
  };
  prop('Crate A', 4.6, .06, -.4, crate); prop('Crate B', 5.15, .06, -.55, crate, .3); prop('Crate C', 4.6, .44, -.4, crate, -.15);
  for (let i = 0; i < 3; i++) prop('Storage box ' + i, 1.95 + i * .65, .84, -.68, g => {
    part(g, i === 1 ? M.blue : M.garage, .5, .28, .38, 0, .14, 0, .03); part(g, M.black, .53, .05, .41, 0, .3, 0);
  });
  prop('Toolbox', 5.85, .99, .7, g => {
    part(g, M.red, .26, .2, .5, 0, .1, 0, .02); part(g, M.black, .04, .05, .28, 0, .24, 0);
  });
  prop('Barrel', 5.9, .06, 2.6, g => {
    cylPart(g, M.blue, .28, .28, .85, 0, .425, 0, 24);
    for (const y of [.08, .42, .77]) cylPart(g, M.black, .292, .292, .035, 0, y, 0, 24);
  });
  for (const [i, z] of [[0, 3.6], [1, 4.15]]) prop('Cone ' + i, 6.0, .06, z, g => {
    part(g, M.black, .34, .04, .34, 0, .02, 0);
    cylPart(g, M.orange, .025, .13, .55, 0, .31, 0);
    cylPart(g, M.white, .066, .086, .1, 0, .33, 0);
  });
  for (const [i, x, mat] of [[0, 7.25, M.garage], [1, 8.0, M.blue]]) prop('Wheelie bin ' + i, x, .01, 1.7, g => {
    part(g, mat, .6, .95, .65, 0, .55, 0, .06); part(g, M.black, .66, .08, .72, 0, 1.06, 0, .02);
    for (const sx of [-.27, .27]) cylPart(g, M.black, .1, .1, .07, sx, .1, -.3).rotation.z = Math.PI / 2;
  });
  prop('Porch bench', -5.0, F0, 3.55, g => {
    for (let i = 0; i < 4; i++) part(g, M.oak, 1.3, .04, .09, 0, .45, -.15 + i * .1);
    for (const sx of [-.55, .55]) part(g, M.black, .05, .43, .4, sx, .215, 0);
    part(g, M.linen, .38, .1, .34, -.38, .52, 0, .05);
  });
  const planter = g => {
    cylPart(g, M.stone, .2, .15, .4, 0, .2, 0, 24); cylPart(g, M.soil, .18, .18, .02, 0, .4, 0);
    for (let i = 0; i < 40; i++) {
      const l = new THREE.Mesh(leafGeo, M.leaf), a = i * 2.4, r = .04 + hash(i, 20) * .15;
      l.position.set(Math.cos(a) * r, .45 + hash(i, 21) * .4, Math.sin(a) * r);
      l.scale.setScalar(1.3); l.rotation.set(hash(i, 22) * 3, a, 0); g.add(l);
    }
  };
  prop('Porch planter L', -1.65, F0, 3.4, planter); prop('Porch planter R', .6, F0, 3.5, planter);
  prop('Living plant', -6.0, F0, -4.4, planter); prop('Office plant', 1.6, F1, -.5, planter);
  prop('Hose reel', -7.0, .01, .4, g => {
    const t = new THREE.Mesh(new THREE.TorusGeometry(.2, .065, 10, 28), M.leaf);
    t.position.y = .3; t.rotation.y = Math.PI / 2; g.add(t);
    part(g, M.black, .22, .05, .45, 0, .025, 0); part(g, M.black, .05, .32, .05, 0, .18, 0);
  });

  /* ═══════════ lights ═══════════ */
  function light(group, x, y, z, power, dist, color = 0xffd2a1) {
    const l = new THREE.PointLight(color, power, dist, 2);
    l.position.set(x, y, z); l.userData.base = power; group.add(l);
  }
  const panel = (x, y, z) => { Cyl(M.black, x, y - .015, z, .24, .24, .03, 32); Cyl(M.lamp, x, y - .035, z, .2, .2, .012, 32); };
  const g0 = F1 - .25;
  [[-4.2, -.2], [-4, -3], [3.6, -2.8], [-1.0, 1.6], [3.8, 1.8]].forEach(([x, z]) => { panel(x, g0, z); light(interiorLights, x, g0 - .35, z, 7, 7); });
  [[-4.2, 1], [-4.2, -3], [-.8, -.8], [3.7, 1], [3.6, -3]].forEach(([x, z]) => { panel(x, CEIL, z); light(interiorLights, x, CEIL - .35, z, 6, 6); });
  light(exteriorLights, -3.8, 2.8, 4.4, 5, 7); light(exteriorLights, -.7, 2.8, 4.3, 5, 7);
  light(exteriorLights, 3.75, 2.4, 5.6, 6, 8);
  R(M.black, 4.9, 3.05, -5.2, .3, .18, .12); B(M.outLamp, 4.79, 5.01, 2.99, 3.11, -5.275, -5.262);
  light(exteriorLights, 4.9, 2.9, -5.6, 10, 11, 0xffe4c4);

  /* ── merge static geometry ── */
  for (const [mat, geos] of bins) {
    const mesh = new THREE.Mesh(mergeGeometries(geos, false), mat);
    mesh.castShadow = mat !== M.glass; mesh.receiveShadow = true;
    root.add(mesh); geos.forEach(g => g.dispose());
  }

  /* ── place in world ── */
  root.position.copy(position); root.rotation.y = rotationY;
  scene.add(root);
  root.updateMatrixWorld(true);
  const doorBoxes = new Set(doors.map(d => d.userData.collider));
  colliders.forEach(b => { if (!doorBoxes.has(b)) b.applyMatrix4(root.matrixWorld); });
  const refreshDoor = d => { d.updateWorldMatrix(true, true); d.userData.collider.setFromObject(d); };
  doors.forEach(refreshDoor);

  /* ── runtime API ── */
  const ray = new THREE.Raycaster(); ray.far = 3;
  const center = new THREE.Vector2();
  let blink = 0, night = 0;

  function doorUnderCrosshair(camera) {
    ray.setFromCamera(center, camera);
    const hit = ray.intersectObject(root, true).find(h => h.object.visible);
    for (let o = hit?.object; o; o = o.parent) if (o.userData.interactive === 'door') return o;
    return null;
  }
  function tryInteract(camera) {
    const d = doorUnderCrosshair(camera);
    d?.userData.toggle();
    return d;
  }
  function update(dt) {
    for (const d of doors) {
      const u = d.userData, target = u.open ? 1 : 0;
      if (u.t === target) continue;
      u.t = THREE.MathUtils.clamp(u.t + Math.sign(target - u.t) * dt * 1.3, 0, 1);
      u.apply(u.t * u.t * (3 - 2 * u.t));
      if (u.t === target) refreshDoor(d); else u.collider.makeEmpty();   // never trap player mid-swing
    }
    blink += dt;
    M.beacon.emissiveIntensity = night * (blink % 1.6 < .2 ? 5 : .1);
  }
  function setTimeOfDay(hour) {
    const day = THREE.MathUtils.smoothstep(hour, 5.5, 8) * (1 - THREE.MathUtils.smoothstep(hour, 17, 20));
    night = 1 - day;
    interiorLights.children.forEach(l => l.intensity = l.userData.base * (.3 + .7 * night));
    exteriorLights.children.forEach(l => l.intensity = l.userData.base * night);
    M.lamp.emissiveIntensity = .5 + 2 * night;
    M.outLamp.emissiveIntensity = .05 + 3 * night;
    M.screen.emissiveIntensity = .25 + .75 * night;
  }
  setTimeOfDay(14);

  return {
    group: root, colliders, walkables, doors, pickables,
    lights: { interior: interiorLights, exterior: exteriorLights },
    update, setTimeOfDay, tryInteract, doorUnderCrosshair
  };
}