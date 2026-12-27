import * as THREE from 'three';
import { createMaterials, createSignTexture } from './materials.js';
import { Batch } from './kit.js';
import { furnishUnit, props } from './interiors.js';
import { buildSite } from './site.js';

/** Edit names/colours to match your reference exactly. Order: left → right. */
export const UNITS = [
  { name: 'DRY CLEANERS', color: '#1d5f96', type: 'cleaners', top: 5.55 },
  { name: 'BARBER SHOP', color: '#a3231f', type: 'barber', top: 5.45 },
  { name: 'PHARMACY', color: '#146d72', type: 'pharmacy', top: 5.9, slide: true },
  { name: 'COFFEE & DELI', color: '#6b4a2b', type: 'deli', top: 5.45 },
  { name: 'INSURANCE', color: '#a8561d', type: 'office', top: 5.75 },
  { name: 'NAIL SPA', color: '#8b3a2e', type: 'salon', top: 5.4 },
  { name: 'PIZZERIA', color: '#b0451c', type: 'pizza', top: 5.8 },
  { name: 'WIRELESS', color: '#7a3b22', type: 'wireless', top: 5.5 }
];

const FY = 0.12, RY = 4.5, W = 7, HALF = 28;

/**
 * Anchored at (0,0,0) on the ground, storefronts face +Z.
 * options: { position: Vector3, rotationY: multiple of PI/2, site: boolean, lightPool: number }
 */
export function createBuilding(scene, materials = {}, options = {}) {
  const M = createMaterials(materials);
  const root = new THREE.Group();
  root.name = 'StripMall';
  if (options.position) root.position.copy(options.position);
  root.rotation.y = options.rotationY || 0;
  scene.add(root);

  let B = new Batch();
  const colliders = [], localBoxes = [], walkables = [], doors = [], pickables = [], anchors = [];
  const signMats = [], signCache = new Map();

  /* ───────── helpers ───────── */
  const solid = (x0, y0, z0, x1, y1, z1) => {
    localBoxes.push(new THREE.Box3(new THREE.Vector3(x0, y0, z0), new THREE.Vector3(x1, y1, z1)));
    colliders.push(new THREE.Box3());
  };
  const invisible = new THREE.MeshBasicMaterial({ visible: false, side: THREE.DoubleSide });
  const walkQuad = (a, b, c, d) => {                  // corners in order, may be sloped
    const g = new THREE.BufferGeometry().setFromPoints([a, b, c, a, c, d].map(p => new THREE.Vector3(...p)));
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, invisible);
    m.userData.walkable = true;
    root.add(m); walkables.push(m);
  };
  const floorRect = (x0, z0, x1, z1, y) => walkQuad([x0, y, z0], [x0, y, z1], [x1, y, z1], [x1, y, z0]);
  const sign = (text, bg, w, h, x, y, z, ry = 0) => {
    const key = `${text}|${bg}|${w / h}`;
    if (!signCache.has(key)) {
      const map = createSignTexture(text, bg, '#fff6e4', 1024, Math.round(1024 * h / w));
      const mat = new THREE.MeshStandardMaterial({ map, emissiveMap: map, emissive: 0xffffff, emissiveIntensity: 0.05, roughness: 0.55 });
      signMats.push(mat); signCache.set(key, mat);
    }
    B.panel(signCache.get(key), w, h, x, y, z, ry);
  };
  const light = (x, y, z, kind, color, intensity, distance) =>
    anchors.push({ p: new THREE.Vector3(x, y, z), kind, color, intensity, distance });
  const pick = (name, x, y, z, ry, fn) => {
    const g = new THREE.Group(), b = new Batch();
    fn(b, M); b.build(g);
    g.name = name; g.position.set(x, y, z); g.rotation.y = ry;
    g.userData.pickable = true;
    root.add(g); pickables.push(g);
    return g;
  };
  const ctx = { get B() { return B; }, M, FY, root, solid, sign, light, pick, newBatch: () => new Batch() };

  /* wall along 'x' or 'z' with openings, two finishes, one collider per segment */
  function wall(axis, at, from, to, y0, y1, t, matNeg, matPos, openings = []) {
    const seg = (s, e, lo, hi) => {
      if (e - s < 0.01 || hi - lo < 0.01) return;
      const len = e - s, mid = (s + e) / 2, h = hi - lo, yc = (lo + hi) / 2;
      if (axis === 'x') {
        B.box(matNeg, len, h, t / 2, mid, yc, at - t / 4);
        B.box(matPos, len, h, t / 2, mid, yc, at + t / 4);
        solid(s, lo, at - t / 2, e, hi, at + t / 2);
      } else {
        B.box(matNeg, t / 2, h, len, at - t / 4, yc, mid);
        B.box(matPos, t / 2, h, len, at + t / 4, yc, mid);
        solid(at - t / 2, lo, s, at + t / 2, hi, e);
      }
    };
    let cur = from;
    for (const o of openings) {                       // must be sorted
      seg(cur, o.a, y0, y1);
      seg(o.a, o.b, y0, o.bottom ?? y0);
      seg(o.a, o.b, o.top, y1);
      cur = o.b;
    }
    seg(cur, to, y0, y1);
  }

  /* ───────── doors ───────── */
  function makeDoor({ x, z, w, h, style = 'glass', kind = 'swing', label }) {
    const door = new THREE.Group();
    door.userData = { interactive: 'door', open: false, t: 0, dir: 1, label };
    const leaves = [];
    const n = kind === 'slide' ? 2 : 1, lw = w / n;
    for (let i = 0; i < n; i++) {
      const pivot = new THREE.Group(), b = new Batch();
      const x0 = x - w / 2 + i * lw;
      pivot.position.set(x0, FY, z);
      if (style === 'glass') {
        for (const s of [0.04, lw - 0.04]) b.rbox(M.frame, 0.08, h, 0.07, s, h / 2, 0);
        b.box(M.frame, lw, 0.2, 0.07, lw / 2, 0.1, 0);
        b.box(M.frame, lw, 0.09, 0.07, lw / 2, h - 0.045, 0);
        b.box(M.glass, lw - 0.14, h - 0.28, 0.015, lw / 2, h / 2 + 0.05, 0);
        const hx = i === 0 ? lw - 0.16 : 0.16;
        for (const s of [-0.07, 0.07]) {
          b.cyl(M.metal, 0.02, 0.6, hx, 1.1, s);
          for (const y of [0.84, 1.36]) b.box(M.metal, 0.02, 0.02, 0.07, hx, y, s / 2);
        }
      } else {
        const mat = style === 'steel' ? M.flat(0x6d6a60, 0.5, 0.6) : M.wood;
        b.rbox(mat, lw, h, 0.06, lw / 2, h / 2, 0, 0, 0.012);
        for (const s of [-0.055, 0.055]) {
          b.ball(M.metal, 0.042, lw - 0.13, 1.05, s, 2);
          b.box(M.metal, lw - 0.16, 0.22, 0.004, lw / 2, 0.15, s * 0.6);
        }
      }
      b.build(pivot);
      door.add(pivot);
      const collider = new THREE.Box3();
      colliders.push(collider); localBoxes.push(null);   // dynamic slot
      leaves.push({ pivot, x0, i, lw, collider });
    }
    door.userData.leaves = leaves;
    door.userData.kind = kind;
    door.userData.toggle = (viewerWorld) => {
      const d = door.userData;
      if (!d.open && viewerWorld) {                    // always swing away from the player
        const local = root.worldToLocal(viewerWorld.clone());
        d.dir = local.z > z ? 1 : -1;
      }
      d.open = !d.open;
    };
    root.add(door); doors.push(door);
  }

  function poseDoor(door) {
    const d = door.userData, e = d.t * d.t * (3 - 2 * d.t);
    const moving = d.t > 0 && d.t < 1;
    for (const l of d.leaves) {
      if (d.kind === 'slide') {
        l.pivot.position.x = l.x0 + (l.i ? 1 : -1) * l.lw * 0.95 * e;
        l.pivot.position.z = l.pivot.position.z;       // track stays fixed
      } else l.pivot.rotation.y = d.dir * e * Math.PI * 0.53;
      l.pivot.updateWorldMatrix(true, true);
      if (moving) l.collider.makeEmpty(); else l.collider.setFromObject(l.pivot);
    }
  }

  /* ───────── units ───────── */
  UNITS.forEach((u, i) => {
    B = new Batch();                                   // one chunk per unit for culling
    const x0 = -HALF + i * W, x1 = x0 + W, cx = x0 + W / 2;
    const a = x0 + 0.35, b = x1 - 0.35, dl = cx - 0.68, dr = cx + 0.68;

    B.box(M.floor, W, FY, 15.4, cx, FY / 2, 0);
    B.box(M.ceiling, W, 0.06, 15.4, cx, FY + 3.43, 0);
    B.box(M.roof, W, 0.16, 15.4, cx, RY - 0.08, 0);
    floorRect(x0, -7.95, x1, 8, FY);

    /* front and back walls */
    wall('x', 7.85, x0, x1, 0, RY, 0.3, M.paint, M.stucco, [{ a, b, top: 3.12 }]);
    wall('x', -7.85, x0, x1, 0, RY, 0.3, M.brickTan, M.paint, [{ a: cx - 2.37, b: cx - 1.23, bottom: FY, top: FY + 2.4 }]);
    wall('x', -4, x0, x1, FY, FY + 3.4, 0.14, M.paint, M.paint, [{ a: cx + 1.43, b: cx + 2.57, top: FY + 2.4 }]);

    /* storefront glazing */
    for (const [s, e] of [[a, dl], [dr, b]]) {
      const w = e - s, m = (s + e) / 2;
      B.box(M.brick, w, 0.5, 0.24, m, FY + 0.25, 7.86);
      B.rbox(M.concrete, w + 0.02, 0.07, 0.34, m, FY + 0.535, 7.9);
      B.box(M.glass, w - 0.08, 2.43, 0.018, m, FY + 1.785, 7.86);
      for (let k = 0; k <= 3; k++) B.rbox(M.frame, 0.07, 2.45, 0.11, s + 0.035 + (w - 0.07) * k / 3, FY + 1.785, 7.86);
      for (const y of [FY + 0.6, FY + 2.25, 3.085]) B.rbox(M.frame, w, 0.07, 0.11, m, y, 7.86);
      solid(s, FY, 7.77, e, 3.12, 7.95);
    }
    B.box(M.frame, 1.36, 0.08, 0.14, cx, FY + 2.62, 7.86);
    B.box(M.glass, 1.3, 0.36, 0.018, cx, 2.92, 7.86);
    B.box(M.frame, 1.36, 0.06, 0.14, cx, 3.09, 7.86);
    for (const s of [dl, dr]) B.box(M.frame, 0.06, 3.0, 0.14, s, FY + 1.5, 7.86);
    B.box(M.metal, 1.34, 0.025, 0.42, cx, FY + 0.008, 7.88);
    B.box(M.flat(0x2a2a2a, 1), 1.2, 0.02, 0.7, cx, FY + 0.012, 8.55);
    makeDoor({ x: cx, z: 7.86, w: 1.28, h: 2.5, kind: u.slide ? 'slide' : 'swing', label: u.name });
    makeDoor({ x: cx + 2, z: -4, w: 1.1, h: 2.38, style: 'wood', label: 'Back room' });
    makeDoor({ x: cx - 1.8, z: -7.85, w: 1.1, h: 2.38, style: 'steel', label: 'Service door' });

    /* raised parapet, cornice, coping */
    B.box(i % 2 ? M.cream : M.stucco, W - 0.02, u.top - RY, 0.3, cx, (u.top + RY) / 2, 7.85);
    for (const [dy, d, h] of [[0.04, 0.55, 0.09], [-0.06, 0.46, 0.11], [-0.17, 0.38, 0.11]])
      B.rbox(M.cream, W + 0.04, h, d, cx, u.top + dy, 7.92);
    for (let x = x0 + 0.3; x < x1; x += 0.4) B.rbox(M.cream, 0.16, 0.14, 0.14, x, u.top - 0.29, 8.05);
    B.rbox(M.cream, W, 0.12, 0.2, cx, 3.2, 8.06);      // storefront header
    solid(x0, RY, 7.7, x1, u.top, 8.0);

    /* sign box with frame and gooseneck lamps */
    B.rbox(M.frame, 5.1, 0.9, 0.12, cx, 4.12, 8.05);
    sign(u.name, u.color, 4.95, 0.76, cx, 4.12, 8.116);
    for (const dx of [-1.6, 0, 1.6]) {
      B.cyl(M.frame, 0.018, 0.5, cx + dx, 4.82, 8.24, Math.PI / 2);
      B.cyl(M.frame, 0.11, 0.14, cx + dx, 4.76, 8.5, 0, 0, 0.04);
      B.cyl(M.porchLamp, 0.08, 0.02, cx + dx, 4.68, 8.5);
    }
    light(cx, 3.0, 9.4, 'exterior', 0xffc983, 14, 8);

    /* fabric awning: slope, gussets, scalloped valance, frame */
    const cloth = M.tint(u.color), angle = Math.atan2(0.55, 1.15), len = Math.hypot(1.15, 0.55);
    B.box(cloth, 6.0, 0.035, len, cx, 3.12, 8.575, 0, angle);
    B.box(cloth, 6.0, 0.2, 0.025, cx, 2.76, 9.155);
    for (let k = 0; k < 20; k++)
      B.cyl(cloth, 0.15, 0.022, cx - 2.85 + k * 0.3, 2.67, 9.155, Math.PI / 2);
    for (const s of [-3, 3]) {
      const tri = new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(1.15, 0), new THREE.Vector2(0, 0.55)]);
      B.add(cloth, new THREE.ExtrudeGeometry(tri, { depth: 0.025, bevelEnabled: false }), cx + s, 2.85, 8.0, 0, -Math.PI / 2, 0);
      B.cyl(M.frame, 0.015, 1.15, cx + s, 2.85, 8.57, Math.PI / 2);
    }

    /* posted hours decal and address number */
    sign('OPEN 9–7', '#222222', 0.55, 0.28, cx + 1.25, FY + 1.6, 7.885);
    sign(String(1200 + i * 4), '#2b2b2b', 0.5, 0.2, cx, 3.4, 8.01);

    /* rear: canopy, lamp, meter, conduit, downspout, AC line */
    B.box(M.metal, 1.6, 0.07, 0.75, cx - 1.8, 2.82, -8.35, 0, -0.15);
    B.rbox(M.frame, 0.3, 0.18, 0.14, cx - 0.8, 2.65, -8.07);
    B.box(M.porchLamp, 0.22, 0.03, 0.1, cx - 0.8, 2.55, -8.09);
    light(cx - 1.2, 2.4, -8.7, 'exterior', 0xffd59a, 7, 6);
    B.rbox(M.metal, 0.45, 0.6, 0.18, cx + 1.4, 1.3, -8.09);
    B.cyl(M.glass, 0.13, 0.12, cx + 1.4, 1.42, -8.22, Math.PI / 2);
    B.cyl(M.metal, 0.035, 3.2, cx + 1.4, 3.1, -8.06);
    B.cyl(M.metal, 0.06, 4.6, x0 + 0.45, 2.35, -8.08);
    B.rbox(M.metal, 0.3, 0.3, 0.24, x0 + 0.45, 4.7, -8.1);
    B.cyl(M.metal, 0.06, 0.4, x0 + 0.45, 0.14, -8.22, 1.25);

    /* rooftop package unit, fans, ducts and vents */
    const rz = i % 2 ? -1.8 : 1.6, rx = cx + (i % 3 - 1) * 0.7;
    B.box(M.frame, 2.3, 0.18, 1.6, rx, RY + 0.09, rz);
    B.rbox(M.metal, 2.15, 0.95, 1.45, rx, RY + 0.65, rz, 0, 0.06);
    for (let k = 0; k < 9; k++) B.box(M.frame, 0.85, 0.025, 0.02, rx - 0.55, RY + 0.34 + k * 0.075, rz + 0.73);
    for (const dx of [-0.5, 0.5]) {
      B.cyl(M.frame, 0.4, 0.07, rx + dx, RY + 1.15, rz);
      for (let k = 0; k < 4; k++) B.box(M.metal, 0.82, 0.015, 0.025, rx + dx, RY + 1.2, rz, k * Math.PI / 4);
    }
    solid(rx - 1.15, RY, rz - 0.8, rx + 1.15, RY + 1.2, rz + 0.8);
    B.box(M.metal, 0.5, 0.38, 2.0, rx + 0.5, RY + 0.35, rz - 1.7);
    for (const k of [-0.7, 0, 0.7]) B.box(M.frame, 0.54, 0.42, 0.04, rx + 0.5, RY + 0.35, rz - 1.7 + k);
    for (const [dx, dz] of [[-2.4, -4.5], [1.8, -5.5], [2.6, 4.6]]) {
      B.cyl(M.metal, 0.11, 0.55, cx + dx, RY + 0.27, dz);
      B.cyl(M.metal, 0.22, 0.14, cx + dx, RY + 0.6, dz, 0, 0, 0.05);
    }
    B.cyl(M.metal, 0.3, 0.3, cx - 1.8, RY + 0.15, 4.5);
    B.ball(M.metal, 0.33, cx - 1.8, RY + 0.42, 4.5, 2);

    furnishUnit(ctx, u.type, cx, i);
    B.build(root);
  });

  /* ───────── shell: party walls, end walls, pilasters, parapets ───────── */
  B = new Batch();
  for (let i = 1; i < UNITS.length; i++)
    wall('z', -HALF + i * W, -7.7, 7.7, FY, RY - 0.16, 0.2, M.paint, M.paint);
  wall('z', -HALF + 0.15, -8, 8, 0, RY, 0.3, M.stucco, M.paint);
  wall('z', HALF - 0.15, -8, 8, 0, RY, 0.3, M.paint, M.stucco);

  for (let i = 0; i <= UNITS.length; i++) {
    const x = -HALF + i * W + (i === 0 ? 0.3 : i === UNITS.length ? -0.3 : 0);
    const top = Math.max(UNITS[Math.max(0, i - 1)].top, UNITS[Math.min(i, UNITS.length - 1)].top) + 0.2;
    B.rbox(M.concrete, 0.86, 0.24, 0.56, x, FY + 0.12, 8.12);
    B.box(M.brick, 0.74, 2.9, 0.44, x, FY + 1.69, 8.1);
    B.rbox(M.concrete, 0.88, 0.16, 0.58, x, 3.2, 8.12);
    B.box(M.stucco, 0.62, top - 3.2, 0.36, x, (top + 3.2) / 2, 8.08);
    B.rbox(M.cream, 0.82, 0.16, 0.54, x, top, 8.08);
    B.rbox(M.cream, 0.72, 0.1, 0.46, x, top + 0.12, 8.08);
    // wall lantern
    B.rbox(M.frame, 0.2, 0.34, 0.12, x, 2.45, 8.37);
    B.box(M.porchLamp, 0.14, 0.24, 0.02, x, 2.45, 8.44);
    solid(x - 0.43, 0, 7.95, x + 0.43, 3.28, 8.4);
  }

  /* end-wall dressing */
  for (const s of [-1, 1]) {
    B.box(M.brick, 0.1, 1.1, 16.1, s * (HALF + 0.04), 0.55, 0);
    B.rbox(M.concrete, 0.2, 0.09, 16.2, s * (HALF + 0.05), 1.14, 0);
    B.rbox(M.cream, 0.22, 0.14, 16.1, s * (HALF + 0.03), 3.7, 0);
  }
  sign('MAPLE PLAZA', '#5a3b28', 6, 0.9, -HALF - 0.02, 2.7, 1, -Math.PI / 2);

  /* side + rear parapets (gap on east side for the stair) */
  const parapet = (x0, z0, x1, z1) => {
    const w = x1 - x0, d = z1 - z0, x = (x0 + x1) / 2, z = (z0 + z1) / 2;
    B.box(M.stucco, w, 0.7, d, x, RY + 0.35, z);
    B.rbox(M.metal, w + 0.12, 0.08, d + 0.12, x, RY + 0.74, z);
    solid(x0, RY, z0, x1, RY + 0.8, z1);
  };
  parapet(-HALF, -8, -HALF + 0.3, 7.7);
  parapet(HALF - 0.3, -8, HALF, -3.0);
  parapet(HALF - 0.3, -1.5, HALF, 7.7);
  parapet(-HALF + 0.3, -8, HALF - 0.3, -7.7);
  floorRect(-HALF, -8, HALF, 8, RY);

  /* ───────── steel roof stair on the east end ───────── */
  const steps = 25, zStart = 6, zTop = -1.5, sx0 = HALF + 0.1, sx1 = HALF + 1.55, mid = (sx0 + sx1) / 2;
  const run = (zStart - zTop) / steps, rise = RY / steps;
  for (let k = 0; k < steps; k++) {
    const z = zStart - run * (k + 0.5), y = rise * (k + 1);
    B.box(M.metal, sx1 - sx0, 0.045, run + 0.04, mid, y - 0.04, z);
    B.box(M.flat(0xd9b02c), sx1 - sx0, 0.015, 0.04, mid, y - 0.01, z + run / 2);
    if (k % 3 === 0) B.cyl(M.frame, 0.025, 1.05, sx1, y + 0.5, z);
    solid(sx1 - 0.04, y - rise, z - run / 2, sx1 + 0.06, y + 1.05, z + run / 2);
  }
  const slope = Math.atan2(RY, zStart - zTop), slen = Math.hypot(RY, zStart - zTop);
  for (const x of [sx0, sx1]) {
    B.box(M.frame, 0.07, 0.24, slen, x, RY / 2 - 0.1, (zStart + zTop) / 2, 0, slope);
    B.box(M.frame, 0.06, 0.06, slen, x, RY / 2 + 1.05, (zStart + zTop) / 2, 0, slope);
  }
  B.box(M.metal, 1.6, 0.08, 1.5, HALF + 0.8, RY - 0.04, -2.25);
  for (const z of [-2.95, -1.55]) B.box(M.frame, 0.1, RY, 0.1, sx1, RY / 2, z);
  B.box(M.frame, 0.06, 0.06, 1.5, sx1, RY + 1.05, -2.25);
  B.box(M.frame, 1.55, 0.06, 0.06, mid, RY + 1.05, -3);
  for (const [x, z] of [[sx1, -3], [sx1, -2.25], [sx1, -1.5], [mid, -3]]) B.cyl(M.frame, 0.025, 1.05, x, RY + 0.52, z);
  solid(sx1 - 0.04, RY, -3, sx1 + 0.06, RY + 1.1, -1.5);
  solid(HALF, RY, -3.08, sx1, RY + 1.1, -2.96);
  walkQuad([sx0, 0, zStart], [sx1, 0, zStart], [sx1, RY, zTop], [sx0, RY, zTop]);
  floorRect(HALF - 0.35, -3, sx1, zTop, RY);

  /* roof extras: hatch, dish, warning beacons */
  B.rbox(M.metal, 1.1, 0.3, 1.1, 24.5, RY + 0.15, -5.5);
  solid(23.95, RY, -6.05, 25.05, RY + 0.3, -4.95);
  B.cyl(M.frame, 0.04, 0.9, -24, RY + 0.45, -6);
  B.cyl(M.flat(0xdddddd, 0.3, 0.3), 0.55, 0.08, -24, RY + 0.95, -5.9, 1.1, 0, 0.45, 24);
  for (const x of [-27.6, 27.6]) {
    B.cyl(M.frame, 0.05, 0.8, x, RY + 1.1, -7.8);
    B.ball(M.beacon, 0.14, x, RY + 1.55, -7.8, 2);
  }
  B.build(root);

  /* barber pole (animated) */
  const poleCanvas = document.createElement('canvas');
  poleCanvas.width = poleCanvas.height = 128;
  const pg = poleCanvas.getContext('2d');
  pg.fillStyle = '#f4f4f4'; pg.fillRect(0, 0, 128, 128);
  for (let k = -256; k < 256; k += 64) for (const [off, col] of [[0, '#c0182b'], [32, '#1c49a0']]) {
    pg.fillStyle = col; pg.beginPath();
    pg.moveTo(0, k + off); pg.lineTo(128, k + off + 128); pg.lineTo(128, k + off + 148); pg.lineTo(0, k + off + 20); pg.fill();
  }
  const poleTex = new THREE.CanvasTexture(poleCanvas);
  poleTex.wrapS = poleTex.wrapT = THREE.RepeatWrapping;
  poleTex.colorSpace = THREE.SRGBColorSpace;
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.8, 20),
    new THREE.MeshStandardMaterial({ map: poleTex, roughness: 0.25 }));
  pole.position.set(-HALF + W + 0.45, 1.75, 8.46);
  root.add(pole);
  B = new Batch();
  for (const y of [1.3, 2.2]) B.ball(M.metal, 0.13, pole.position.x, y, 8.46, 2);
  if (options.site !== false) buildSite(ctx, UNITS);
  else floorRect(-30, 8, 30, 11.2, FY);
  B.build(root);
  if (options.site !== false) {
    floorRect(-52, -33, 52, 49, 0);
    floorRect(-29.5, 8, 29.5, 11.2, FY);
  }

  /* ───────── light pool: constant light count, nearest anchors win ───────── */
  const pool = Array.from({ length: options.lightPool ?? 12 }, () => {
    const l = new THREE.PointLight(0xffffff, 0, 10, 1.8);
    root.add(l);
    return l;
  });
  const factor = { interior: 0.6, exterior: 0 };
  let hour = 13, clock = 0, sortTimer = 0;
  const viewer = new THREE.Vector3();

  function setTimeOfDay(h) {
    hour = h;
    const sun = Math.max(0, Math.sin((h - 6) / 12 * Math.PI));
    const night = 1 - THREE.MathUtils.smoothstep(sun, 0, 0.35);
    factor.exterior = night;
    factor.interior = 0.55 + night * 0.45;
    M.porchLamp.emissiveIntensity = 0.15 + night * 2.8;
    M.ceilingLamp.emissiveIntensity = 0.8 + night * 0.7;
    signMats.forEach(m => (m.emissiveIntensity = 0.03 + night * 0.75));
    sortTimer = 0;
  }

  /** Call after moving/rotating the building. */
  function updateColliders() {
    root.updateWorldMatrix(true, true);
    localBoxes.forEach((box, i) => { if (box) colliders[i].copy(box).applyMatrix4(root.matrixWorld); });
    doors.forEach(poseDoor);
  }

  function update(dt, camera) {
    clock += dt;
    for (const door of doors) {
      const d = door.userData, goal = d.open ? 1 : 0;
      if (d.t === goal) continue;
      d.t = goal ? Math.min(1, d.t + dt * 1.8) : Math.max(0, d.t - dt * 1.8);
      poseDoor(door);
    }
    poleTex.offset.y = (clock * 0.35) % 1;
    M.beacon.emissiveIntensity = factor.exterior * (Math.sin(clock * 4) > 0.6 ? 4 : 0.1);
    sortTimer -= dt;
    if (camera && sortTimer <= 0) {
      sortTimer = 0.3;
      root.worldToLocal(camera.getWorldPosition(viewer));
      anchors.sort((a, b) => a.p.distanceToSquared(viewer) - b.p.distanceToSquared(viewer));
      pool.forEach((l, i) => {
        const a = anchors[i];
        if (!a) return;
        l.position.copy(a.p); l.color.set(a.color); l.distance = a.distance;
        l.intensity = a.intensity * factor[a.kind];
      });
    }
  }

  /** Door under the crosshair (walls block the ray). */
  const ray = new THREE.Raycaster();
  function getLookedAtDoor(camera, reach = 3) {
    ray.setFromCamera(new THREE.Vector2(0, 0), camera);
    ray.far = reach;
    const hit = ray.intersectObject(root, true).find(h => h.object.material.visible !== false);
    for (let o = hit?.object; o; o = o.parent) if (o.userData.interactive === 'door') return o;
    return null;
  }
  function interact(camera) {
    const door = getLookedAtDoor(camera);
    if (door) door.userData.toggle(camera.getWorldPosition(new THREE.Vector3()));
    return door;
  }

  updateColliders();
  setTimeOfDay(hour);

  return { group: root, colliders, walkables, doors, pickables, materials: M,
    update, interact, getLookedAtDoor, setTimeOfDay, updateColliders, props };
}