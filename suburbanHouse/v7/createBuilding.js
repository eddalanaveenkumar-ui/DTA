import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createMaterials } from './materials.js';

/*  LAYOUT (metres). Front faces +Z. Origin = centre of footprint at grade.
    Left bay  x[-7,-1.6]  living + kitchen / bedroom + bath
    Mid bay   x[-1.6,1.4] cedar entry + stairs / landing + reading nook
    Right bay x[1.4,7]    garage / bedroom + office                         */

const roofL = (x) => 6.15 + ((x + 7) / 8.4) * 1.5;   // rises toward centre
const roofR = (x) => 6.9 - ((x - 1.4) / 5.6) * 0.85; // falls toward right
const fn = (v) => (typeof v === 'function' ? v : () => v);

/* UVs in metres so every texture has a consistent real-world scale */
function worldUV(g) {
  const p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
    if (ay >= ax && ay >= az) uv.setXY(i, p.getX(i), p.getZ(i));
    else if (ax >= az) uv.setXY(i, p.getZ(i), p.getY(i));
    else uv.setXY(i, p.getX(i), p.getY(i));
  }
  return g;
}

export function createBuilding(scene, materials = {}, options = {}) {
  const M = createMaterials(materials);
  const root = new THREE.Group(); root.name = 'ContemporaryHouse';
  const shell = new THREE.Group(), site = new THREE.Group(), interior = new THREE.Group();
  const doorGroup = new THREE.Group(), propGroup = new THREE.Group(), lightGroup = new THREE.Group();
  root.add(shell, site, interior, doorGroup, propGroup, lightGroup);

  const localColliders = [], colliders = [], walkables = [], doors = [], pickables = [], lights = [];
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

  /* ============ PRIMITIVES ============ */
  function add(geo, mat, parent, x = 0, y = 0, z = 0) {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.castShadow = mat !== M.glass && mat !== M.lamp;
    m.receiveShadow = true;
    parent.add(m);
    return m;
  }
  /* box from min/max; yb/yt may be functions of x (sloped faces) */
  function box(mat, x0, x1, y0, y1, z0, z1, parent = shell) {
    const g = new THREE.BoxGeometry(1, 1, 1), p = g.attributes.position;
    const lo = fn(y0), hi = fn(y1);
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i) < 0 ? x0 : x1, z = p.getZ(i) < 0 ? z0 : z1;
      p.setXYZ(i, x, p.getY(i) < 0 ? lo(x) : hi(x), z);
    }
    g.computeVertexNormals();
    return add(worldUV(g), mat, parent);
  }
  /* bevelled box, centred in XZ, sitting on y */
  function rbox(mat, w, h, d, x, y, z, parent = interior, r = 0.03) {
    const g = new RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 2.1, h / 2.1, d / 2.1));
    return add(g, mat, parent, x, y + h / 2, z);
  }
  function cyl(mat, rt, rb, h, x, y, z, parent = interior, seg = 16) {
    return add(new THREE.CylinderGeometry(rt, rb, h, seg), mat, parent, x, y + h / 2, z);
  }
  function solid(x0, x1, y0, y1, z0, z1) {
    const b = new THREE.Box3(new THREE.Vector3(x0, y0, z0), new THREE.Vector3(x1, y1, z1));
    localColliders.push(b);
    return b;
  }
  function walk(x0, x1, z0, z1, y) {
    const g = new THREE.PlaneGeometry(x1 - x0, z1 - z0).rotateX(-Math.PI / 2);
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial());
    m.position.set((x0 + x1) / 2, y, (z0 + z1) / 2);
    m.visible = false; m.userData.walkable = true;
    root.add(m); walkables.push(m);
    return m;
  }

  /* ============ WALLS WITH OPENINGS + WINDOWS ============ */
  function wall({ axis, p, a, b, y0 = 0, y1, out = 1, ext, int = M.drywall, holes = [], parent = shell }) {
    const top = fn(y1);
    const cuts = [...new Set([a, b, ...holes.flatMap((h) => [h.a, h.b])])]
      .filter((v) => v >= a && v <= b).sort((m, n) => m - n);

    for (let i = 0; i < cuts.length - 1; i++) {
      const s = cuts[i], e = cuts[i + 1], mid = (s + e) / 2;
      const hs = holes.filter((h) => mid > h.a && mid < h.b).sort((m, n) => m.y0 - n.y0);
      const piece = (lo, hi) => {
        const hf = fn(hi);
        const hMax = axis === 'x' ? Math.max(hf(s), hf(e)) : hf(p);
        if (hMax - lo < 0.01) return;
        for (const [mat, off] of [[ext, out * 0.05], [int, -out * 0.05]]) {
          if (axis === 'x') box(mat, s, e, lo, hf, p + off - 0.05, p + off + 0.05, parent);
          else box(mat, p + off - 0.05, p + off + 0.05, lo, hf(p), s, e, parent);
        }
        if (axis === 'x') solid(s, e, lo, hMax, p - 0.1, p + 0.1);
        else solid(p - 0.1, p + 0.1, lo, hMax, s, e);
      };
      let cursor = y0;
      for (const h of hs) { if (h.y0 > cursor) piece(cursor, h.y0); cursor = h.y1; }
      piece(cursor, top);
    }
    holes.filter((h) => h.win).forEach((h) => windowUnit(axis, p, out, h));
  }

  function windowUnit(axis, p, out, { a, b, y0, y1, win }) {
    const wb = (mat, a0, a1, b0, b1, d0, d1) => {
      const q0 = Math.min(p + out * d0, p + out * d1), q1 = Math.max(p + out * d0, p + out * d1);
      return axis === 'x' ? box(mat, a0, a1, b0, b1, q0, q1) : box(mat, q0, q1, b0, b1, a0, a1);
    };
    const f = 0.07;
    // outer frame (proud of siding, gives a deep shadow line)
    wb(M.frame, a - 0.02, b + 0.02, y1 - f, y1 + 0.02, -0.04, 0.15);
    wb(M.frame, a - 0.02, b + 0.02, y0 - 0.02, y0 + f, -0.04, 0.15);
    wb(M.frame, a - 0.02, a + f, y0 + f, y1 - f, -0.04, 0.15);
    wb(M.frame, b - f, b + 0.02, y0 + f, y1 - f, -0.04, 0.15);
    // mullions, transom, operable sash
    const n = win.panes || 1, w = (b - a) / n;
    for (let i = 1; i < n; i++) wb(M.frame, a + i * w - 0.03, a + i * w + 0.03, y0 + f, y1 - f, -0.02, 0.11);
    if (win.transom) wb(M.frame, a + f, b - f, y1 - 0.48, y1 - 0.43, -0.02, 0.11);
    wb(M.frame, a + f, a + w - 0.03, y0 + f, y0 + f + 0.05, 0.02, 0.09);
    wb(M.steel, a + w * 0.5 - 0.06, a + w * 0.5 + 0.06, y0 + f + 0.05, y0 + f + 0.075, -0.05, 0.02);
    wb(M.glass, a + f, b - f, y0 + f, y1 - f, 0.04, 0.055);
    // sill, head flashing, interior stool and casing
    wb(M.trim, a - 0.1, b + 0.1, y0 - 0.08, y0 - 0.02, 0.05, 0.22);
    wb(M.trim, a - 0.07, b + 0.07, y1 + 0.02, y1 + 0.06, 0.08, 0.2);
    wb(M.white, a - 0.08, b + 0.08, y0 - 0.05, y0, -0.22, -0.04);
    wb(M.white, a - 0.07, a, y0, y1 + 0.07, -0.125, -0.1);
    wb(M.white, b, b + 0.07, y0, y1 + 0.07, -0.125, -0.1);
    wb(M.white, a, b, y1, y1 + 0.07, -0.125, -0.1);
    if (axis === 'x') solid(a, b, y0, y1, p - 0.08, p + 0.08);
    else solid(p - 0.08, p + 0.08, y0, y1, a, b);
  }

  /* ============ DOORS ============ */
  function swingDoor({ axis, p, a, b, y0, h = 2.25, swing, mat = M.white, lites = false }) {
    const w = b - a - 0.04;
    const pivot = new THREE.Group();
    const base = axis === 'x' ? 0 : -Math.PI / 2;
    pivot.position.set(axis === 'x' ? a + 0.02 : p, y0, axis === 'x' ? p : a + 0.02);
    pivot.rotation.y = base;
    doorGroup.add(pivot);
    box(mat, 0, w, 0.01, h - 0.02, -0.03, 0.03, pivot);
    for (const s of [-1, 1]) {
      if (lites) for (let i = 0; i < 4; i++) {
        const y = 0.45 + i * 0.43;
        box(M.frame, w * 0.58, w * 0.84, y, y + 0.34, s * 0.028, s * 0.038, pivot);
        box(M.glass, w * 0.61, w * 0.81, y + 0.03, y + 0.31, s * 0.039, s * 0.042, pivot);
      } else for (const [lo, hi] of [[0.2, 0.95], [1.12, h - 0.22]]) {
        box(mat, 0.14, w - 0.14, lo, hi, s * 0.028, s * 0.04, pivot);
      }
      rbox(M.steel, 0.035, lites ? 0.55 : 0.035, 0.035, w - 0.1, lites ? 0.8 : 1.02, s * 0.085, pivot, 0.012);
      box(M.steel, w - 0.115, w - 0.085, 1.03, 1.055, s * 0.03, s * 0.085, pivot);
    }
    // jambs and head casing (static)
    for (const [lo, hi, ya, yb] of [[a - 0.07, a, y0, y0 + h], [b, b + 0.07, y0, y0 + h], [a - 0.07, b + 0.07, y0 + h, y0 + h + 0.07]]) {
      if (axis === 'x') box(M.trim, lo, hi, ya, yb, p - 0.12, p + 0.12);
      else box(M.trim, p - 0.12, p + 0.12, ya, yb, lo, hi);
    }
    const d = { pivot, t: 0, target: 0, moving: true, collider: new THREE.Box3() };
    d.toggle = () => { d.target = d.target ? 0 : 1; d.moving = true; };
    d.animate = (dt) => {
      if (!d.moving) return;
      d.t = THREE.MathUtils.clamp(d.t + Math.sign(d.target - d.t) * dt * 1.6, 0, 1);
      pivot.rotation.y = base + swing * 1.62 * THREE.MathUtils.smoothstep(d.t, 0, 1);
      if (d.t === d.target) {
        d.moving = false;
        pivot.updateWorldMatrix(true, true);
        d.collider.setFromObject(pivot);
      } else d.collider.makeEmpty();
    };
    pivot.userData = { interactive: 'door', door: d };
    doors.push(d); colliders.push(d.collider);
  }

  function garageDoor(a, b, y0, H, z) {
    const g = new THREE.Group(); doorGroup.add(g);
    const n = 4, sh = H / n, sections = [];
    for (let i = 0; i < n; i++) {
      const s = new THREE.Group(); g.add(s); sections.push(s);
      box(M.charcoal, a, b, -sh / 2 + 0.006, sh / 2 - 0.006, -0.035, 0.035, s);
      const cols = 4, cw = (b - a) / cols;
      for (let c = 0; c < cols; c++) {
        const x0 = a + c * cw + 0.08, x1 = a + (c + 1) * cw - 0.08;
        if (i === n - 1) {               // top row of frosted lites
          box(M.frame, x0, x1, -0.2, 0.2, 0.03, 0.05, s);
          box(M.glass, x0 + 0.04, x1 - 0.04, -0.16, 0.16, 0.051, 0.056, s);
        } else {
          box(M.trim, x0, x1, -sh / 2 + 0.08, sh / 2 - 0.08, 0.035, 0.048, s);
        }
      }
    }
    box(M.black, (a + b) / 2 - 0.15, (a + b) / 2 + 0.15, -0.02, 0.02, 0.05, 0.09, sections[1]);
    for (const x of [a - 0.05, b + 0.05]) {     // tracks
      box(M.steel, x - 0.02, x + 0.02, y0, y0 + H, z - 0.1, z - 0.06, interior);
      box(M.steel, x - 0.02, x + 0.02, y0 + H + 0.02, y0 + H + 0.06, z - H - 0.1, z - 0.06, interior);
    }
    box(M.frame, a - 0.12, a, y0, y0 + H + 0.1, z - 0.02, z + 0.17);
    box(M.frame, b, b + 0.12, y0, y0 + H + 0.1, z - 0.02, z + 0.17);
    box(M.frame, a - 0.12, b + 0.12, y0 + H, y0 + H + 0.12, z - 0.02, z + 0.17);

    const closed = new THREE.Box3(new THREE.Vector3(a, y0, z - 0.1), new THREE.Vector3(b, y0 + H, z + 0.1));
    const d = { t: 0, target: 0, moving: true, collider: new THREE.Box3() };
    d.toggle = () => { d.target = d.target ? 0 : 1; d.moving = true; };
    d.animate = (dt) => {
      if (!d.moving) return;
      d.t = THREE.MathUtils.clamp(d.t + Math.sign(d.target - d.t) * dt * 0.45, 0, 1);
      const travel = THREE.MathUtils.smoothstep(d.t, 0, 1) * (H - 0.1);
      sections.forEach((s, i) => {          // each section follows the track
        const along = sh * (i + 0.5) + travel;
        if (along <= H) { s.position.set(0, y0 + along, z); s.rotation.x = 0; }
        else {
          const k = Math.min(1, (along - H) / (sh / 2));
          s.position.set(0, y0 + H + 0.04 * k, z - (along - H));
          s.rotation.x = (-Math.PI / 2) * k;
        }
      });
      d.moving = d.t !== d.target;
      if (d.t > 0.8) d.collider.makeEmpty();
      else d.collider.copy(closed).applyMatrix4(root.matrixWorld);
    };
    g.userData = { interactive: 'door', door: d };
    doors.push(d); colliders.push(d.collider);
  }

  /* ============ SHELL ============ */
  const win = (a, b, y0, y1, panes = 1, transom = false) => ({ a, b, y0, y1, win: { panes, transom } });
  const hole = (a, b, y0, y1) => ({ a, b, y0, y1 });

  // Front
  wall({ axis: 'x', p: 4.5, a: -7, b: -1.6, y1: roofL, ext: M.siding,
    holes: [win(-6.3, -2.4, 0.85, 2.75, 3, true), win(-6.4, -2.3, 4.25, 5.95, 3)] });
  wall({ axis: 'x', p: 5, a: -1.6, b: 1.4, y1: roofL, ext: M.cedar,
    holes: [hole(-1.0, 0.1, 0.2, 2.5), win(0.3, 0.75, 0.3, 2.5), win(-0.65, 0.65, 4.1, 6.4, 2, true)] });
  wall({ axis: 'z', p: -1.6, a: 4.6, b: 5, y1: roofL, out: -1, ext: M.cedar });
  wall({ axis: 'z', p: 1.4, a: 4.6, b: 5, y0: 3.4, y1: roofL, ext: M.cedar });
  wall({ axis: 'x', p: 4.5, a: 1.4, b: 7, y0: 3.4, y1: roofR, ext: M.siding,
    holes: [win(2.1, 3.9, 4.45, 5.65, 2), win(4.55, 6.35, 4.45, 5.65, 2)] });
  // Garage
  wall({ axis: 'x', p: 5.5, a: 1.4, b: 7, y1: 3.25, ext: M.siding, holes: [hole(1.95, 6.45, 0.1, 2.55)] });
  wall({ axis: 'z', p: 1.4, a: 5.0, b: 5.5, y1: 3.25, out: -1, ext: M.cedar });
  // Sides
  wall({ axis: 'z', p: -7, a: -5, b: 4.5, y1: roofL(-7), out: -1, ext: M.siding,
    holes: [win(-3.9, -2.7, 1.35, 2.35, 2), win(2.9, 3.9, 0.9, 2.5), win(-3.4, -2.4, 4.8, 5.6), win(1.2, 3.0, 4.4, 5.7, 2)] });
  wall({ axis: 'z', p: 7, a: -5, b: 5.5, y1: 3.4, ext: M.siding, holes: [win(-2.6, -1.2, 1.6, 2.4, 2)] });
  wall({ axis: 'z', p: 7, a: -5, b: 4.5, y0: 3.4, y1: roofR(7), ext: M.siding,
    holes: [win(-3.6, -2.0, 4.4, 5.5, 2), win(1.2, 2.8, 4.4, 5.5, 2)] });
  // Rear
  wall({ axis: 'x', p: -5, a: -7, b: -1.6, y1: roofL, out: -1, ext: M.siding,
    holes: [win(-5.6, -3.8, 1.35, 2.45, 2), win(-6.0, -4.8, 4.9, 5.7), win(-3.8, -2.4, 4.9, 5.7)] });
  wall({ axis: 'x', p: -5, a: -1.6, b: 1.4, y1: roofL, out: -1, ext: M.cedar,
    holes: [hole(-1.1, -0.1, 0.2, 2.45), win(-0.7, 0.7, 4.3, 5.9, 2)] });
  wall({ axis: 'x', p: -5, a: 1.4, b: 7, y1: (x) => (x < 1.41 ? 6.9 : roofR(x)), out: -1, ext: M.siding,
    holes: [win(3.2, 5.2, 4.4, 5.6, 2)] });
  // Clerestory step between the two shed roofs
  wall({ axis: 'z', p: 1.4, a: -5, b: 4.5, y0: 6.9, y1: roofL(1.4), ext: M.charcoal });

  // Corner boards
  for (const [x, z, h] of [[-7, 4.5, roofL(-7)], [-7, -5, roofL(-7)], [-1.6, 5, roofL(-1.6)], [-1.6, 4.5, roofL(-1.6)],
    [1.4, 5, roofL(1.4)], [7, 5.5, 3.25], [7, 4.5, roofR(7)], [7, -5, roofR(7)], [1.4, 5.5, 3.25]]) {
    box(M.trim, x - 0.11, x + 0.11, 0, h, z - 0.11, z + 0.11);
  }
  // Foundation plinth (split around doors)
  for (const [x0, x1, z] of [[-7.14, -1.6, 4.62], [0.8, 1.4, 5.12], [1.4, 1.85, 5.62], [6.55, 7.14, 5.62], [-7.14, -1.15, -5.12], [-0.05, 7.14, -5.12]])
    box(M.concrete, x0, x1, 0, 0.22, z - 0.05, z + 0.05);
  box(M.concrete, -7.17, -7.08, 0, 0.22, -5.12, 4.62);
  box(M.concrete, 7.08, 7.17, 0, 0.22, -5.12, 5.62);
  // Floor band on front and sides
  box(M.trim, -7.14, -1.6, 3.22, 3.38, 4.58, 4.66);
  box(M.trim, -7.17, -7.09, 3.22, 3.38, -5.1, 4.6);

  /* ============ ROOFS ============ */
  function shedRoof(x0, x1, z0, z1, f) {
    box(M.cedar, x0, x1, f, (x) => f(x) + 0.07, z0, z1);                        // wood soffit
    box(M.trim, x0, x1, (x) => f(x) + 0.07, (x) => f(x) + 0.24, z0, z1);        // structure
    box(M.roof, x0 + 0.04, x1 - 0.04, (x) => f(x) + 0.24, (x) => f(x) + 0.27, z0 + 0.04, z1 - 0.04);
    for (const z of [z0, z1])                                                    // fascia
      box(M.frame, x0, x1, (x) => f(x) + 0.02, (x) => f(x) + 0.31, z - 0.04, z + 0.04);
    for (const x of [x0, x1]) box(M.frame, x - 0.04, x + 0.04, f(x) + 0.02, f(x) + 0.31, z0, z1);
    for (let z = z0 + 0.5; z < z1 - 0.2; z += 0.55)                              // standing seams
      box(M.roof, x0 + 0.05, x1 - 0.05, (x) => f(x) + 0.27, (x) => f(x) + 0.31, z - 0.015, z + 0.015);
  }
  shedRoof(-7.55, 1.55, -5.5, 5.6, roofL);
  shedRoof(1.5, 7.55, -5.45, 5.05, roofR);
  // Garage skirt roof and entry canopy
  for (const [x0, x1, z0, z1, y] of [[1.5, 7.35, 4.55, 6.15, 3.25], [-1.95, 1.5, 5.05, 6.35, 2.85]]) {
    box(M.cedar, x0, x1, y, y + 0.04, z0, z1);
    box(M.frame, x0, x1, y + 0.04, y + 0.24, z0, z1);
    box(M.roof, x0 + 0.05, x1 - 0.05, y + 0.24, y + 0.26, z0 + 0.05, z1 - 0.05);
  }
  // Roof vents, flashing boots, attic fan
  for (const [x, z] of [[-5, -2], [-3.4, -3.2], [4.6, -2.4]]) {
    const y = (x < 1.4 ? roofL(x) : roofR(x)) + 0.27;
    cyl(M.steel, 0.07, 0.07, 0.45, x, y - 0.03, z, shell);
    cyl(M.black, 0.13, 0.13, 0.06, x, y + 0.42, z, shell);
    cyl(M.rubber, 0.09, 0.17, 0.12, x, y - 0.05, z, shell);
  }
  rbox(M.charcoal, 0.6, 0.22, 0.6, -1.8, roofL(-1.8) + 0.24, -3, shell);
  // Gutters and downspouts on the low eaves
  for (const [x, h] of [[-7.55, roofL(-7.55)], [7.55, roofR(7.55)]]) {
    box(M.frame, x - 0.09, x + 0.09, h - 0.06, h + 0.05, -5.4, 4.95);
    const wx = x < 0 ? -7.17 : 7.17;
    box(M.frame, Math.min(x, wx), Math.max(x, wx), h - 0.1, h - 0.03, -4.84, -4.76);
    cyl(M.frame, 0.045, 0.045, h - 0.2, wx, 0.15, -4.8, shell, 10);
    box(M.frame, wx - 0.07, wx + 0.07, 0.04, 0.16, -4.86, -4.5);
  }

  /* ============ FLOORS, CEILINGS, STAIRS ============ */
  box(M.concrete, -6.95, 1.35, 0, 0.17, -4.95, 4.45, interior);
  box(M.concrete, -1.55, 1.35, 0, 0.17, 4.45, 4.95, interior);
  box(M.oak, -6.9, 1.3, 0.17, 0.2, -4.9, 4.4, interior);
  box(M.oak, -1.5, 1.3, 0.17, 0.2, 4.4, 4.9, interior);
  box(M.concrete, 1.5, 6.9, 0, 0.1, -4.9, 5.4, interior);
  walk(-6.95, 1.35, -4.95, 4.45, 0.2); walk(-1.5, 1.3, 4.4, 5.1, 0.2); walk(1.35, 6.95, -4.95, 5.6, 0.1);

  for (const [x0, x1, z0, z1] of [[-6.9, 0.05, -4.9, 4.4], [0.05, 1.35, -4.9, -2], [0.05, 1.35, 2.6, 4.4],
    [1.35, 6.9, -4.9, 4.4], [-1.5, 1.3, 4.4, 4.9]]) {
    box(M.drywall, x0, x1, 3.2, 3.37, z0, z1, interior);
    box(M.oak, x0, x1, 3.37, 3.4, z0, z1, interior);
    walk(x0, x1, z0, z1, 3.4);
  }

  // Stairs: 18 risers, ramp proxy for smooth walking
  const rise = 3.2 / 18, run = 4.6 / 18;
  for (let i = 0; i < 18; i++) {
    const z = 2.6 - i * run, y = 0.2 + (i + 1) * rise;
    box(M.white, 0.12, 1.3, y - rise - 0.1, y - 0.04, z - run, z, interior);
    box(M.oak, 0.1, 1.3, y - 0.04, y, z - run, z + 0.03, interior);
    if (i % 2 === 0) cyl(M.frame, 0.012, 0.012, 0.95, 0.12, y, z - run / 2, interior, 8);
  }
  const len = Math.hypot(4.6, 3.2), ang = Math.atan2(3.2, 4.6);
  const ramp = walk(0.05, 1.35, -len / 2, len / 2, 0);
  ramp.position.set(0.7, 1.8, 0.3); ramp.rotation.x = ang;
  for (const x of [0.12, 1.24]) {
    const rail = rbox(M.oak, 0.06, 0.06, len, x, 0, 0.3, interior);
    rail.position.y = 2.75; rail.rotation.x = ang;
  }
  solid(0.02, 0.1, 0.2, 4.4, -2.0, 2.6);
  solid(0.02, 1.35, 0.2, 3.1, -2.08, -1.98);
  // Upper guard rails
  box(M.oak, 0.0, 0.08, 4.38, 4.45, -2, 2.64, interior);
  box(M.oak, 0.0, 1.32, 4.38, 4.45, 2.58, 2.66, interior);
  for (let z = -1.95; z < 2.6; z += 0.13) box(M.frame, 0.03, 0.05, 3.4, 4.38, z, z + 0.02, interior);
  for (let x = 0.15; x < 1.3; x += 0.13) box(M.frame, x, x + 0.02, 3.4, 4.38, 2.61, 2.63, interior);
  solid(0.02, 1.35, 3.4, 4.45, 2.58, 2.66);

  /* ============ INTERIOR PARTITIONS ============ */
  const I = { ext: M.drywall, int: M.drywall, parent: interior };
  wall({ ...I, axis: 'z', p: -1.6, a: -4.9, b: 4.4, y0: 0.2, y1: 3.2, holes: [hole(-4.2, -2.3, 0.2, 2.6), hole(-0.6, 3.2, 0.2, 2.75)] });
  wall({ ...I, axis: 'z', p: 1.4, a: -4.9, b: 4.95, y0: 0.1, y1: 3.2, holes: [hole(-3.9, -2.9, 0.1, 2.45)] });
  wall({ ...I, axis: 'z', p: -1.6, a: -4.9, b: 4.4, y0: 3.4, y1: roofL(-1.6), holes: [hole(1.0, 2.0, 3.4, 5.65), hole(-3.5, -2.5, 3.4, 5.65)] });
  wall({ ...I, axis: 'z', p: 1.4, a: -4.9, b: 4.4, y0: 3.4, y1: 6.9, holes: [hole(-3.9, -2.9, 3.4, 5.65), hole(3.2, 4.2, 3.4, 5.65)] });
  wall({ ...I, axis: 'x', p: -0.6, a: -6.9, b: -1.7, y0: 3.4, y1: roofL });
  wall({ ...I, axis: 'x', p: -0.6, a: 1.5, b: 6.9, y0: 3.4, y1: roofR });

  /* ============ DOOR INSTANCES ============ */
  swingDoor({ axis: 'x', p: 5, a: -1.0, b: 0.1, y0: 0.2, h: 2.3, swing: 1, mat: M.charcoal, lites: true });
  swingDoor({ axis: 'x', p: -5, a: -1.1, b: -0.1, y0: 0.2, swing: -1, mat: M.charcoal, lites: true });
  swingDoor({ axis: 'z', p: 1.4, a: -3.9, b: -2.9, y0: 0.1, h: 2.35, swing: -1 });
  swingDoor({ axis: 'z', p: -1.6, a: 1.0, b: 2.0, y0: 3.4, swing: -1 });
  swingDoor({ axis: 'z', p: -1.6, a: -3.5, b: -2.5, y0: 3.4, swing: -1 });
  swingDoor({ axis: 'z', p: 1.4, a: -3.9, b: -2.9, y0: 3.4, swing: 1 });
  swingDoor({ axis: 'z', p: 1.4, a: 3.2, b: 4.2, y0: 3.4, swing: 1 });
  garageDoor(1.95, 6.45, 0.1, 2.45, 5.5);

  /* ============ FURNITURE ============ */
  const F = 0.2, U = 3.4;
  const block = (mat, w, h, d, x, y, z, r) => {   // furniture with collider
    rbox(mat, w, h, d, x, y, z, interior, r);
    solid(x - w / 2, x + w / 2, y, y + h, z - d / 2, z + d / 2);
  };
  const legs = (mat, w, d, h, x, y, z) => {
    for (const sx of [-1, 1]) for (const sz of [-1, 1])
      cyl(mat, 0.025, 0.02, h, x + (sx * w) / 2, y, z + (sz * d) / 2, interior, 8);
  };
  const table = (w, d, h, x, y, z, mat = M.oak) => {
    rbox(mat, w, 0.06, d, x, y + h - 0.06, z);
    legs(M.frame, w - 0.15, d - 0.15, h - 0.06, x, y, z);
    solid(x - w / 2, x + w / 2, y, y + h, z - d / 2, z + d / 2);
  };
  const shelfUnit = (x, y, z, w, h, d) => {
    for (const s of [-1, 1]) box(M.oak, x + (s * w) / 2 - 0.02, x + (s * w) / 2 + 0.02, y, y + h, z - d / 2, z + d / 2, interior);
    for (let k = 0; k <= 4; k++) {
      const sy = y + 0.05 + (k * (h - 0.1)) / 4;
      box(M.oak, x - w / 2, x + w / 2, sy, sy + 0.035, z - d / 2, z + d / 2, interior);
      if (k < 4) for (let bx = x - w / 2 + 0.08; bx < x + w / 2 - 0.1; bx += 0.055 + rnd() * 0.05) {
        if (rnd() < 0.3) continue;
        const bh = 0.2 + rnd() * 0.14;
        box([M.blue, M.green, M.linen, M.red, M.charcoal][(rnd() * 5) | 0], bx, bx + 0.04, sy + 0.035, sy + 0.035 + bh, z - d / 3, z + d / 3, interior);
      }
    }
    solid(x - w / 2, x + w / 2, y, y + h, z - d / 2, z + d / 2);
  };

  // Living room
  box(M.rug, -5.6, -2.8, F, F + 0.015, 0.9, 3.6, interior);
  block(M.fabric, 0.95, 0.42, 2.5, -2.95, F, 1.9, 0.1);
  rbox(M.fabric, 0.25, 0.5, 2.5, -2.58, F + 0.35, 1.9, interior, 0.1);
  for (const z of [0.75, 3.05]) rbox(M.fabric, 0.95, 0.3, 0.22, -2.95, F + 0.38, z, interior, 0.1);
  for (const z of [1.25, 1.9, 2.55]) rbox(M.linen, 0.62, 0.12, 0.62, -3.03, F + 0.42, z, interior, 0.06);
  table(0.7, 1.3, 0.42, -4.25, F, 1.9);
  block(M.oak, 0.45, 0.5, 2.2, -6.65, F, 1.3, 0.02);
  rbox(M.black, 0.05, 0.95, 1.65, -6.82, F + 0.85, 1.3);
  box(M.screen, -6.792, -6.788, F + 0.9, F + 1.75, 0.52, 2.08, interior);
  cyl(M.frame, 0.02, 0.02, 1.5, -2.2, F, 4.0);
  cyl(M.lamp, 0.16, 0.24, 0.3, -2.2, F + 1.45, 4.0);
  shelfUnit(-6.0, F, -0.25, 1.6, 1.9, 0.34);

  // Kitchen
  for (let x = -6.5; x < -3.0; x += 0.7) {
    block(M.charcoal, 0.69, 0.86, 0.62, x, F, -4.58, 0.008);
    box(M.steel, x - 0.18, x + 0.18, F + 0.72, F + 0.74, -4.27, -4.245, interior);
    if (x > -4 || x < -5.9) {          // uppers flank the window
      rbox(M.oak, 0.69, 0.75, 0.36, x, F + 1.55, -4.72);
    }
  }
  rbox(M.counter, 3.55, 0.05, 0.68, -5.1, F + 0.86, -4.55);
  box(M.steel, -5.1, -4.4, F + 0.911, F + 0.916, -4.75, -4.35, interior);
  cyl(M.steel, 0.02, 0.025, 0.35, -4.75, F + 0.91, -4.8);
  box(M.steel, -4.77, -4.73, F + 1.23, F + 1.26, -4.8, -4.58, interior);
  rbox(M.black, 0.62, 0.012, 0.55, -3.7, F + 0.91, -4.55);
  for (const [x, z] of [[-3.85, -4.68], [-3.55, -4.68], [-3.85, -4.42], [-3.55, -4.42]]) cyl(M.steel, 0.09, 0.09, 0.008, x, F + 0.922, z);
  block(M.steel, 0.85, 1.95, 0.75, -2.3, F, -4.5, 0.04);
  box(M.black, -2.33, -2.31, F + 0.3, F + 1.75, -4.13, -4.115, interior);
  block(M.charcoal, 2.2, 0.88, 0.8, -4.7, F, -2.85, 0.01);
  rbox(M.counter, 2.45, 0.06, 1.05, -4.7, F + 0.88, -2.8);
  for (const x of [-5.4, -4.7, -4.0]) {
    cyl(M.lamp, 0.07, 0.13, 0.18, x, F + 2.05, -2.8);
    cyl(M.black, 0.006, 0.006, 0.8, x, F + 2.2, -2.8, interior, 6);
  }
  table(1.9, 0.95, 0.76, -4.4, F, -1.2);

  // Laundry / mud area behind stairs
  for (const x of [0.25, 0.95]) {
    block(M.white, 0.64, 0.9, 0.65, x, F, -4.55, 0.05);
    const t = add(new THREE.TorusGeometry(0.19, 0.035, 10, 24), M.steel, interior, x, F + 0.45, -4.21);
    t.castShadow = false;
  }
  rbox(M.oak, 0.3, 0.05, 1.4, -1.35, F + 1.7, 3.95);
  for (let z = 3.45; z < 4.5; z += 0.28) cyl(M.steel, 0.012, 0.012, 0.12, -1.42, F + 1.55, z);

  // Garage
  table(2.2, 0.7, 0.92, 4.6, 0.1, -4.5);
  box(M.charcoal, 3.5, 5.7, 1.3, 2.3, -4.89, -4.86, interior);
  for (let x = 3.7; x < 5.6; x += 0.28) {
    box(M.steel, x, x + 0.035, 1.55, 2.0, -4.85, -4.82, interior);
    box(x % 0.56 < 0.28 ? M.red : M.black, x - 0.025, x + 0.06, 1.45, 1.62, -4.855, -4.8, interior);
  }
  shelfUnit(6.2, 0.1, -3.0, 1.2, 2.0, 0.55);
  cyl(M.white, 0.3, 0.3, 1.5, 2.0, 0.1, -4.45);
  cyl(M.steel, 0.04, 0.04, 1.5, 2.0, 1.6, -4.45);
  solid(1.7, 2.3, 0.1, 1.7, -4.75, -4.15);
  box(M.steel, 6.82, 6.9, 1.3, 2.0, 0.2, 0.7, interior);

  // Primary bedroom (upper left, front)
  box(M.rug, -5.9, -2.9, U, U + 0.015, 0.4, 3.6, interior);
  block(M.oak, 2.2, 0.32, 1.9, -5.7, U, 1.9, 0.03);
  rbox(M.linen, 2.1, 0.24, 1.82, -5.68, U + 0.32, 1.9, interior, 0.1);
  rbox(M.fabric, 1.35, 0.08, 1.9, -5.3, U + 0.53, 1.9);
  rbox(M.fabric, 0.14, 1.15, 2.1, -6.83, U, 1.9);
  for (const z of [1.45, 2.35]) rbox(M.linen, 0.45, 0.16, 0.7, -6.45, U + 0.55, z, interior, 0.08);
  for (const z of [0.65, 3.15]) {
    block(M.oak, 0.45, 0.52, 0.45, -6.6, U, z, 0.02);
    cyl(M.steel, 0.015, 0.015, 0.25, -6.6, U + 0.52, z);
    cyl(M.lamp, 0.09, 0.15, 0.2, -6.6, U + 0.74, z);
  }
  block(M.white, 0.55, 2.2, 2.0, -2.0, U, -0.0 + 0.0 + 3.35, 0.02);
  for (const z of [3.3, 3.4]) box(M.steel, -2.3, -2.28, U + 0.9, U + 1.3, z, z + 0.02, interior);

  // Bathroom (upper left, rear)
  box(M.tile, -6.9, -1.7, U, U + 0.012, -4.9, -0.7, interior);
  box(M.white, -6.85, -5.05, U, U + 0.12, -4.85, -4.0, interior);
  for (const [x0, x1, z0, z1] of [[-6.85, -5.05, -4.85, -4.75], [-6.85, -5.05, -4.1, -4.0], [-6.85, -6.75, -4.75, -4.1], [-5.15, -5.05, -4.75, -4.1]])
    box(M.white, x0, x1, U + 0.12, U + 0.58, z0, z1, interior);
  solid(-6.85, -5.05, U, U + 0.6, -4.85, -4.0);
  block(M.white, 0.42, 0.42, 0.62, -3.6, U, -4.45, 0.15);
  rbox(M.white, 0.5, 0.42, 0.2, -3.6, U + 0.42, -4.77);
  block(M.oak, 0.55, 0.8, 1.6, -6.55, U, -1.9, 0.02);
  rbox(M.counter, 0.62, 0.06, 1.68, -6.53, U + 0.8, -1.9);
  for (const z of [-2.3, -1.5]) cyl(M.white, 0.2, 0.14, 0.12, -6.5, U + 0.86, z);
  box(M.steel, -6.89, -6.87, U + 1.15, U + 2.1, -2.6, -1.2, interior);

  // Reading nook on landing
  block(M.fabric, 0.8, 0.42, 0.8, -0.85, U, 3.9, 0.15);
  rbox(M.fabric, 0.8, 0.55, 0.2, -0.85, U + 0.35, 4.25, interior, 0.09);
  box(M.rug, -1.45, 0.0, U, U + 0.012, 2.8, 4.3, interior);

  // Bedroom 2 (upper right, front)
  block(M.oak, 1.45, 0.3, 2.05, 5.7, U, 1.3, 0.03);
  rbox(M.linen, 1.38, 0.22, 1.98, 5.7, U + 0.3, 1.3, interior, 0.09);
  rbox(M.blue, 1.42, 0.08, 1.3, 5.7, U + 0.5, 1.6);
  rbox(M.linen, 0.8, 0.14, 0.4, 5.7, U + 0.52, 0.55, interior, 0.07);
  shelfUnit(3.0, U, -0.3, 1.5, 1.7, 0.34);

  // Home office (upper right, rear)
  table(1.8, 0.75, 0.75, 4.2, U, -4.4);
  for (const x of [3.8, 4.6]) {
    rbox(M.black, 0.68, 0.4, 0.035, x, U + 0.92, -4.62);
    box(M.screen, x - 0.32, x + 0.32, U + 0.94, U + 1.3, -4.601, -4.598, interior);
    cyl(M.black, 0.02, 0.02, 0.18, x, U + 0.75, -4.63);
  }
  rbox(M.black, 0.45, 0.02, 0.16, 4.1, U + 0.75, -4.25);
  shelfUnit(6.4, U, -1.0, 0.9, 1.8, 0.35);

  // Wall art and baseboards
  for (const [x, y, z, mat] of [[-1.72, F + 1.3, -1.5, M.blue], [-1.72, U + 1.0, -1.4, M.green], [1.52, U + 1.1, 1.5, M.orange]]) {
    box(M.frame, x - 0.02, x + 0.02, y, y + 0.7, z - 0.4, z + 0.4, interior);
    box(mat, x - 0.025, x + 0.025, y + 0.05, y + 0.65, z - 0.35, z + 0.35, interior);
  }
  for (const y of [F, U]) {
    box(M.white, -6.9, -6.88, y, y + 0.1, -4.9, 4.4, interior);
    box(M.white, -6.9, -1.7, y, y + 0.1, -4.9, -4.88, interior);
  }

  /* ============ SITE ============ */
  const ground = (mat, x0, x1, z0, z1, y, t = 0.02) => box(mat, x0, x1, y - t, y, z0, z1, site);
  ground(M.grass, -11, 11, -10, -5.1, 0.015);
  ground(M.grass, -11, -7.1, -5.1, 12, 0.015);
  ground(M.grass, 7.1, 11, -5.1, 12, 0.015);
  ground(M.grass, -7.1, 1.55, 5.1, 12, 0.015);
  ground(M.concrete, 1.7, 6.7, 5.6, 12, 0.07, 0.07);
  ground(M.concrete, -11, 11, 12, 13.5, 0.08, 0.08);
  ground(M.concrete, -11, 11, 13.5, 13.75, 0.14, 0.14);
  ground(M.asphalt, -11, 11, 13.75, 17, 0.02);
  ground(M.concrete, -1.9, 1.3, 5.1, 6.4, 0.2, 0.2);                 // porch
  ground(M.concrete, -1.5, 0.7, 6.4, 6.8, 0.1, 0.1);                 // step
  walk(-1.9, 1.3, 5.1, 6.4, 0.2); walk(-1.5, 0.7, 6.4, 6.8, 0.1);
  for (let z = 6.9; z < 11.8; z += 0.72) ground(M.paver, -1.1, 0.3, z, z + 0.6, 0.055, 0.055);
  ground(M.concrete, -2.0, 0.0, -6.8, -5.15, 0.14, 0.14);            // rear patio
  walk(-2.0, 0.0, -6.8, -5.1, 0.14);
  ground(M.mulch, -7.1, -1.9, 4.65, 6.3, 0.05, 0.04);
  ground(M.mulch, 0.45, 1.6, 6.85, 11.5, 0.05, 0.04);

  const blob = (mat, r, x, y, z, sy = 0.8) => {
    const m = add(new THREE.IcosahedronGeometry(r, 1), mat, site, x, y, z);
    m.scale.y = sy; m.rotation.set(rnd() * 3, rnd() * 3, 0);
  };
  const shrub = (x, z, r) => {
    for (let i = 0; i < 26; i++)
      blob(rnd() < 0.7 ? M.leaf : M.leaf2, r * (0.22 + rnd() * 0.2),
        x + (rnd() - 0.5) * r * 1.4, r * 0.25 + rnd() * r * 0.8, z + (rnd() - 0.5) * r * 1.4);
  };
  const grassClump = (x, z, h) => {
    for (let i = 0; i < 55; i++) {
      const a = rnd() * 6.283, lean = rnd() * 0.55, l = h * (0.6 + rnd() * 0.5);
      const g = new THREE.ConeGeometry(0.012, l, 3).translate(0, l / 2, 0);
      const m = add(g, rnd() < 0.3 ? M.plume : M.leaf2, site, x + Math.cos(a) * 0.08, 0.02, z + Math.sin(a) * 0.08);
      m.rotation.set(Math.sin(a) * lean, 0, -Math.cos(a) * lean);
    }
  };
  for (const [x, r] of [[-6.6, 0.55], [-5.5, 0.4], [-4.4, 0.45], [-3.3, 0.38], [-2.4, 0.5]]) shrub(x, 5.35, r);
  for (let x = -6; x < -2; x += 0.75) grassClump(x, 6.0, 0.45);
  for (let z = 7.2; z < 11.4; z += 0.8) { grassClump(0.95, z, 0.5); if (z % 1.6 < 0.8) shrub(1.15, z + 0.4, 0.25); }
  shrub(-7.8, 5.2, 0.7); shrub(7.7, 5.8, 0.55);

  const tree = (x, z, h, r) => {
    cyl(M.bark, 0.08, 0.18, h, x, 0, z, site, 10);
    for (let i = 0; i < 90; i++) {
      const a = rnd() * 6.283, b = Math.acos(2 * rnd() - 1), q = r * Math.cbrt(rnd());
      blob(rnd() < 0.6 ? M.leaf : M.leaf2, 0.2 + rnd() * 0.25,
        x + q * Math.sin(b) * Math.cos(a), h + q * Math.cos(b) * 0.9, z + q * Math.sin(b) * Math.sin(a));
    }
    solid(x - 0.18, x + 0.18, 0, h, z - 0.18, z + 0.18);
  };
  tree(-9.2, 2.0, 2.6, 1.5); tree(9.3, -3.0, 3.2, 1.8); tree(-8.8, -8.0, 3.6, 2.0);

  // Privacy fence, posts and caps
  const fenceRun = (axis, p, a, b) => {
    const bx = (mat, s, e, y0, y1, t) => axis === 'x'
      ? box(mat, s, e, y0, y1, p - t, p + t, site) : box(mat, p - t, p + t, y0, y1, s, e, site);
    bx(M.fence, a, b, 0.1, 1.75, 0.03);
    bx(M.trim, a, b, 1.75, 1.8, 0.06);
    for (let s = a; s <= b + 0.01; s += (b - a) / Math.ceil((b - a) / 2.2)) bx(M.fence, s - 0.07, s + 0.07, 0, 1.92, 0.08);
    if (axis === 'x') solid(a, b, 0, 1.9, p - 0.08, p + 0.08);
    else solid(p - 0.08, p + 0.08, 0, 1.9, a, b);
  };
  fenceRun('z', -10.5, -9.5, 4); fenceRun('z', 10.5, -9.5, 4); fenceRun('x', -9.5, -10.5, 10.5);
  fenceRun('x', 1.0, -10.5, -8.4); fenceRun('x', 1.0, 9.4, 10.5);     // side returns (gap = gate)

  // Mailbox
  cyl(M.frame, 0.045, 0.045, 1.05, 7.3, 0, 11.4, site);
  rbox(M.black, 0.28, 0.3, 0.5, 7.3, 1.05, 11.4, site, 0.13);
  box(M.red, 7.445, 7.46, 1.2, 1.42, 11.42, 11.46, site);
  solid(7.15, 7.45, 0, 1.35, 11.15, 11.65);
  // AC condenser, utility meter, conduit, hose bib
  rbox(M.steel, 0.8, 0.75, 0.8, -7.75, 0.08, -2.0, site, 0.06);
  cyl(M.black, 0.3, 0.3, 0.03, -7.75, 0.83, -2.0, site, 24);
  for (let y = 0.18; y < 0.75; y += 0.07) box(M.black, -8.17, -8.15, y, y + 0.025, -2.34, -1.66, site);
  solid(-8.15, -7.35, 0, 0.85, -2.4, -1.6);
  rbox(M.steel, 0.14, 0.42, 0.3, 7.18, 1.2, -0.2, site);
  cyl(M.glass, 0.1, 0.1, 0.05, 7.27, 1.42, -0.2, site).rotation.z = Math.PI / 2;
  cyl(M.steel, 0.022, 0.022, 1.25, 7.16, 0, -0.2, site);
  rbox(M.steel, 0.1, 0.08, 0.08, -7.14, 0.45, 0.5, site);

  /* ============ PICKABLE PROPS ============ */
  function prop(name, x, y, z, radius, height, build) {
    const g = new THREE.Group();
    g.name = name; g.position.set(x, y, z);
    g.userData = { pickable: true, radius, height, mass: radius * radius * height * 100 };
    build(g);
    propGroup.add(g); pickables.push(g);
  }
  const chair = (x, y, z, ry, mat = M.charcoal) => prop('chair', x, y, z, 0.28, 0.9, (g) => {
    rbox(mat, 0.45, 0.06, 0.45, 0, 0.43, 0, g);
    rbox(mat, 0.43, 0.4, 0.05, 0, 0.5, -0.2, g);
    for (const a of [-0.18, 0.18]) for (const b of [-0.18, 0.18]) cyl(M.oak, 0.022, 0.016, 0.44, a, 0, b, g, 8);
    g.rotation.y = ry;
  });
  chair(-4.9, F, -0.45, Math.PI); chair(-3.9, F, -0.45, Math.PI); chair(-4.9, F, -1.95, 0); chair(-3.9, F, -1.95, 0);
  chair(4.2, U, -3.7, Math.PI, M.black);
  for (const x of [-5.4, -4.7, -4.0]) prop('stool', x, F, -2.05, 0.18, 0.65, (g) => {
    cyl(M.oak, 0.17, 0.17, 0.05, 0, 0.6, 0, g);
    for (const a of [-0.1, 0.1]) for (const b of [-0.1, 0.1]) cyl(M.frame, 0.015, 0.015, 0.6, a, 0, b, g, 8);
  });
  const carton = (x, y, z, s) => prop('box', x, y, z, s / 2, s * 0.8, (g) => {
    rbox(M.cardboard, s, s * 0.8, s, 0, 0, 0, g, 0.012);
    box(M.linen, -0.04, 0.04, s * 0.8, s * 0.8 + 0.003, -s / 2, s / 2, g);
  });
  carton(6.35, 0.1, 1.8, 0.6); carton(6.4, 0.58, 1.8, 0.45); carton(6.3, 0.1, 2.6, 0.5);
  const extinguisher = (x, y, z) => prop('extinguisher', x, y, z, 0.09, 0.55, (g) => {
    cyl(M.red, 0.08, 0.08, 0.42, 0, 0, 0, g);
    add(new THREE.SphereGeometry(0.08, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), M.red, g, 0, 0.42, 0);
    cyl(M.black, 0.025, 0.025, 0.06, 0, 0.48, 0, g);
    rbox(M.black, 0.14, 0.025, 0.03, 0.04, 0.53, 0, g);
  });
  extinguisher(1.7, 0.1, -2.2); extinguisher(-2.05, F, -3.75);
  prop('toolbox', 4.1, 1.02, -4.45, 0.27, 0.28, (g) => {
    rbox(M.red, 0.5, 0.2, 0.24, 0, 0, 0, g);
    rbox(M.black, 0.3, 0.035, 0.04, 0, 0.24, 0, g);
    for (const x of [-0.14, 0.14]) box(M.black, x - 0.015, x + 0.015, 0.2, 0.26, -0.02, 0.02, g);
  });
  for (const [x, mat] of [[5.1, M.blue], [5.35, M.white], [5.6, M.green]]) prop('paintCan', x, 0.1, -3.9, 0.1, 0.22, (g) => {
    cyl(M.steel, 0.1, 0.1, 0.2, 0, 0, 0, g); cyl(mat, 0.102, 0.102, 0.12, 0, 0.04, 0, g); cyl(M.steel, 0.105, 0.105, 0.015, 0, 0.2, 0, g);
  });
  prop('trafficCone', 2.0, 0.1, 3.6, 0.2, 0.6, (g) => {
    rbox(M.rubber, 0.38, 0.04, 0.38, 0, 0, 0, g, 0.01);
    cyl(M.orange, 0.025, 0.14, 0.56, 0, 0.04, 0, g);
    cyl(M.white, 0.07, 0.093, 0.11, 0, 0.26, 0, g);
  });
  for (const [x, mat] of [[7.65, M.charcoal], [8.45, M.blue]]) prop('wheelieBin', x, 0.02, 2.8, 0.36, 1.1, (g) => {
    rbox(mat, 0.62, 0.95, 0.68, 0, 0.08, 0, g, 0.07);
    rbox(mat, 0.68, 0.09, 0.74, 0, 1.02, 0, g, 0.03);
    for (const s of [-0.26, 0.26]) cyl(M.rubber, 0.1, 0.1, 0.07, s, 0.03, -0.32, g).rotation.z = Math.PI / 2;
  });
  const pot = (x, y, z, s) => prop('planter', x, y, z, 0.22 * s, 0.9 * s, (g) => {
    cyl(M.charcoal, 0.2 * s, 0.14 * s, 0.45 * s, 0, 0, 0, g);
    cyl(M.mulch, 0.18 * s, 0.18 * s, 0.02, 0, 0.44 * s, 0, g);
    for (let i = 0; i < 22; i++) add(new THREE.IcosahedronGeometry((0.06 + rnd() * 0.05) * s, 0), i % 3 ? M.leaf : M.leaf2, g,
      (rnd() - 0.5) * 0.28 * s, (0.5 + rnd() * 0.35) * s, (rnd() - 0.5) * 0.28 * s);
  });
  pot(-1.55, 0.2, 5.45, 1); pot(1.05, 0.2, 5.5, 1.1); pot(-6.4, F, 3.9, 1.2); pot(-1.0, U, -4.4, 0.9);
  prop('wateringCan', -7.5, 0.02, 0.8, 0.18, 0.3, (g) => {
    cyl(M.green, 0.12, 0.13, 0.24, 0, 0, 0, g);
    cyl(M.green, 0.02, 0.035, 0.28, 0.18, 0.05, 0, g).rotation.z = -0.8;
    add(new THREE.TorusGeometry(0.08, 0.015, 8, 16, Math.PI), M.green, g, -0.02, 0.24, 0);
  });
  for (const [x, z, mat] of [[-4.2, 1.6, M.white], [-4.3, 2.3, M.red]]) prop('mug', x, F + 0.42, z, 0.05, 0.1, (g) => cyl(mat, 0.045, 0.04, 0.1, 0, 0, 0, g));
  prop('laptop', 3.0 + 1.9, U + 0.75, -4.25, 0.18, 0.02, (g) => rbox(M.steel, 0.34, 0.022, 0.24, 0, 0, 0, g, 0.008));

  /* ============ LIGHTING ============ */
  function light(x, y, z, power, dist, exterior, color = 0xffd8a8) {
    const l = new THREE.PointLight(color, power, dist, 2);
    l.position.set(x, y, z);
    lightGroup.add(l);
    lights.push({ l, power, exterior });
  }
  const panel = (x, y, z) => {
    cyl(M.white, 0.14, 0.14, 0.025, x, y - 0.025, z);
    cyl(M.lamp, 0.11, 0.11, 0.008, x, y - 0.033, z);
  };
  for (const [x, z] of [[-5.5, 2.8], [-3.4, 2.8], [-5.5, 0.6], [-3.4, 0.6], [-5.5, -3.8], [-3.4, -3.8],
    [-0.7, 3.5], [-0.7, 0], [-0.7, -3.5]]) panel(x, 3.2, z);
  light(-4.3, 2.9, 1.8, 14, 8, false); light(-4.5, 2.8, -2.8, 14, 8, false);
  light(-0.6, 2.9, 1.0, 10, 7, false); light(0.2, 2.9, -3.6, 6, 5, false);
  for (const z of [-2, 2]) {
    rbox(M.lamp, 0.16, 0.05, 1.4, 4.2, 3.12, z);
    light(4.2, 2.95, z, 14, 7, false, 0xeaf2ff);
  }
  light(-4.3, 5.7, 1.9, 9, 6.5, false); light(-4.3, 5.7, -2.7, 9, 6, false);
  light(-0.6, 6.3, 0.5, 10, 8, false); light(4.2, 5.9, 2.0, 9, 6.5, false); light(4.2, 5.9, -2.8, 9, 6, false);
  for (const [x, z] of [[-4.3, 1.9], [-4.3, -2.7], [-0.7, 0.5]]) {
    const y = roofL(x) - 0.02;
    cyl(M.black, 0.006, 0.006, 0.35, x, y - 0.35, z);
    add(new THREE.SphereGeometry(0.14, 16, 10), M.lamp, interior, x, y - 0.45, z);
  }
  // Exterior sconces, soffit downlights, garage floods
  const sconce = (x, y, z) => {
    rbox(M.frame, 0.14, 0.34, 0.1, x, y, z, shell);
    box(M.lamp, x - 0.045, x + 0.045, y - 0.012, y, z - 0.03, z + 0.04, shell);
    box(M.lamp, x - 0.045, x + 0.045, y + 0.34, y + 0.352, z - 0.03, z + 0.04, shell);
    light(x, y + 0.1, z + 0.25, 4, 5, true);
  };
  sconce(1.65, 1.8, 5.66); sconce(6.73, 1.8, 5.66); sconce(-1.3, 1.7, 5.11);
  for (const x of [-1.2, 0.5]) box(M.lamp, x - 0.08, x + 0.08, 2.842, 2.85, 5.6, 5.76);
  light(-0.4, 2.7, 5.7, 7, 6, true);
  light(4.2, 3.1, 6.0, 6, 7, true);
  light(-0.5, 2.7, -5.5, 5, 6, true);
  rbox(M.frame, 0.18, 0.14, 0.14, -0.6, 2.62, -5.17, shell);
  box(M.lamp, -0.66, -0.54, 2.63, 2.72, -5.25, -5.245);

  /* ============ MERGE STATIC MESHES (draw calls) ============ */
  function mergeStatic(group) {
    group.updateMatrixWorld(true);
    const buckets = new Map();
    group.traverse((o) => {
      if (!o.isMesh) return;
      const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
      g.applyMatrix4(o.matrixWorld);
      const key = o.material.uuid + o.castShadow;
      if (!buckets.has(key)) buckets.set(key, { mat: o.material, cast: o.castShadow, list: [] });
      buckets.get(key).list.push(g);
    });
    group.clear();
    for (const { mat, cast, list } of buckets.values()) {
      const m = new THREE.Mesh(mergeGeometries(list, false), mat);
      m.castShadow = cast; m.receiveShadow = true;
      group.add(m);
      list.forEach((g) => g.dispose());
    }
  }
  [shell, site, interior].forEach(mergeStatic);

  /* ============ PUBLIC API ============ */
  const staticWorld = localColliders.map(() => new THREE.Box3());
  colliders.push(...staticWorld);

  function refresh() {
    root.updateMatrixWorld(true);
    localColliders.forEach((b, i) => staticWorld[i].copy(b).applyMatrix4(root.matrixWorld));
    doors.forEach((d) => { d.moving = true; d.animate(0); });
  }
  /* Use 90° rotation steps so the AABB colliders stay tight */
  function placeAt(x, y, z, rotY = 0) {
    root.position.set(x, y, z); root.rotation.y = rotY; refresh();
  }
  function setTimeOfDay(hour) {
    const sun = Math.max(0, Math.sin(((hour - 6) / 12) * Math.PI));
    const night = 1 - THREE.MathUtils.smoothstep(sun, 0, 0.4);
    lights.forEach(({ l, power, exterior }) => (l.intensity = power * (exterior ? night : 0.25 + 0.75 * night)));
    M.lamp.emissiveIntensity = 0.3 + night * 1.8;
    M.screen.emissiveIntensity = 0.4 + night * 0.5;
    Object.values(M).forEach((m) => (m.envMapIntensity = (m === M.glass ? 1.8 : 1) * (0.12 + 0.55 * sun)));
  }
  const camLocal = new THREE.Vector3();
  function update(dt, camera) {
    doors.forEach((d) => d.animate(dt));
    if (camera) {   // skip interior rendering at long range
      root.worldToLocal(camera.getWorldPosition(camLocal));
      interior.visible = camLocal.length() < (options.interiorDistance ?? 70);
    }
  }
  /* Call with a raycaster from the screen centre when E is pressed */
  function interact(raycaster, maxDist = 3) {
    const hit = raycaster.intersectObjects([shell, interior, doorGroup], true)
      .find((h) => h.object.material !== M.glass);
    if (!hit || hit.distance > maxDist) return false;
    for (let o = hit.object; o; o = o.parent)
      if (o.userData.interactive === 'door') { o.userData.door.toggle(); return true; }
    return false;
  }

  scene.add(root);
  refresh();
  setTimeOfDay(options.hour ?? 14);

  return { group: root, colliders, walkables, doors, pickables, lights: lightGroup,
    materials: M, placeAt, setTimeOfDay, update, interact };
}