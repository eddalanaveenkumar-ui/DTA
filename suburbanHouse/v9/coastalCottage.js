/**
 * COASTAL COTTAGE: enterable two-storey house
 * Origin (0,0,0) = centre of the main footprint at ground level. Front faces +Z. Units = metres.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { createCottageMaterials, rng } from './cottageTextures.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0);

// Key levels
const F1 = 0.45;    // ground-floor finish
const F2 = 3.55;    // second-floor finish
const EAVE = 6.25;  // second-floor ceiling
const GF = 0.08;    // garage slab
const T = 0.15;     // wall thickness

export function createCoastalCottage(scene, materials = {}, options = {}) {
  const { position = V(0, 0, 0), rotationY = 0, includeSite = true } = options;
  const M = { ...createCottageMaterials(), ...materials };
  const rand = rng(1234);

  const root = new THREE.Group();
  root.name = 'CoastalCottage';

  const batches = new Map();
  const localColliders = [];
  const colliders = [];
  const walkables = [];
  const doors = [];
  const pickables = [];
  const interior = new THREE.Group(); interior.name = 'InteriorLights';
  const exterior = new THREE.Group(); exterior.name = 'ExteriorLights';
  root.add(interior, exterior);

  /* ───────────────────────── geometry helpers ───────────────────────── */

  // Project UVs in metres from position + normal so textures stay continuous
  function worldUV(geo, mat) {
    const [tw, th] = mat.userData.tile || [1, 1];
    const p = geo.attributes.position, n = geo.attributes.normal;
    const uv = new Float32Array(p.count * 2);
    const nv = V(0, 0, 0), u = V(0, 0, 0), v = V(0, 0, 0), pv = V(0, 0, 0);
    for (let i = 0; i < p.count; i++) {
      nv.fromBufferAttribute(n, i);
      pv.fromBufferAttribute(p, i);
      if (Math.abs(nv.y) > 0.99) { u.set(1, 0, 0); v.set(0, 0, -1); }
      else { u.crossVectors(UP, nv).normalize(); v.crossVectors(nv, u).normalize(); }
      uv[i * 2] = pv.dot(u) / tw;
      uv[i * 2 + 1] = pv.dot(v) / th;
    }
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  }

  // Queue static geometry; everything sharing a material is merged into one draw call
  function add(geo, mat, keepUV = false) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    if (!keepUV) worldUV(g, mat);
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    g.clearGroups();
    if (!batches.has(mat)) batches.set(mat, []);
    batches.get(mat).push(g);
  }

  function collide(x0, x1, y0, y1, z0, z1) {
    const b = new THREE.Box3(
      V(Math.min(x0, x1), Math.min(y0, y1), Math.min(z0, z1)),
      V(Math.max(x0, x1), Math.max(y0, y1), Math.max(z0, z1)));
    localColliders.push(b);
  }

  // Axis-aligned box from bounds
  function box(mat, x0, x1, y0, y1, z0, z1, solid = false) {
    const g = new THREE.BoxGeometry(Math.abs(x1 - x0), Math.abs(y1 - y0), Math.abs(z1 - z0));
    g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    add(g, mat);
    if (solid) collide(x0, x1, y0, y1, z0, z1);
  }

  // Bevelled box for furniture and trim
  function rbox(mat, x0, x1, y0, y1, z0, z1, r = 0.03, solid = false) {
    const w = Math.abs(x1 - x0), h = Math.abs(y1 - y0), d = Math.abs(z1 - z0);
    const g = new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w * 0.45, h * 0.45, d * 0.45));
    g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    add(g, mat);
    if (solid) collide(x0, x1, y0, y1, z0, z1);
  }

  function cyl(mat, r, h, x, y, z, rTop = r, seg = 16) {
    const g = new THREE.CylinderGeometry(rTop, r, h, seg);
    g.translate(x, y + h / 2, z);
    add(g, mat, true);
  }

  function sphere(mat, r, x, y, z, seg = 10) {
    const g = new THREE.SphereGeometry(r, seg, seg);
    g.translate(x, y, z);
    add(g, mat, true);
  }

  // Square-section member between two points (rails, rakes, pipes)
  function beam(mat, a, b, w, h) {
    const g = new THREE.BoxGeometry(w, h, a.distanceTo(b));
    const m = new THREE.Matrix4().lookAt(a, b, UP);
    m.setPosition(a.clone().add(b).multiplyScalar(0.5));
    g.applyMatrix4(m);
    add(g, mat);
  }

  // Convex polygon extruded along `off` (roof planes, gable triangles)
  function prism(mat, pts, off) {
    let p = pts.map(a => V(...a));
    const o = V(...off);
    const n = p[1].clone().sub(p[0]).cross(p[2].clone().sub(p[0]));
    if (n.dot(o) > 0) p = p.reverse();
    const q = p.map(a => a.clone().add(o));
    const tris = [];
    for (let i = 1; i < p.length - 1; i++) {
      tris.push(p[0], p[i], p[i + 1]);
      tris.push(q[0], q[i + 1], q[i]);
    }
    for (let i = 0; i < p.length; i++) {
      const j = (i + 1) % p.length;
      tris.push(p[i], q[i], q[j], p[i], q[j], p[j]);
    }
    const g = new THREE.BufferGeometry().setFromPoints(tris);
    g.computeVertexNormals();
    add(g, mat);
  }

  // Invisible walk surface (still raycastable)
  const walkMat = new THREE.MeshBasicMaterial({ visible: false, side: THREE.DoubleSide });
  function walkQuad(a, b, c, d, name) {
    const g = new THREE.BufferGeometry().setFromPoints([a, b, c, a, c, d].map(p => V(...p)));
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, walkMat);
    m.name = `walk_${name}`;
    m.userData.walkable = true;
    root.add(m);
    walkables.push(m);
  }
  const walkRect = (x0, x1, y, z0, z1, name) =>
    walkQuad([x0, y, z0], [x0, y, z1], [x1, y, z1], [x1, y, z0], name);

  // Non-merged mesh (doors, props)
  function mesh(parent, geo, mat, x = 0, y = 0, z = 0) {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.castShadow = !mat.transparent;
    m.receiveShadow = true;
    parent.add(m);
    return m;
  }
  const pbox = (parent, mat, w, h, d, x, y, z, r = 0.01) =>
    mesh(parent, new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w * 0.45, h * 0.45, d * 0.45)), mat, x, y, z);
  const pcyl = (parent, mat, r, h, x, y, z, rTop = r) =>
    mesh(parent, new THREE.CylinderGeometry(rTop, r, h, 16), mat, x, y, z);

  /* ───────────────────────── doors ───────────────────────── */

  function registerDoor(obj, name, apply, colliderTarget) {
    const door = { name, object: obj, open: false, t: 0, apply, target: colliderTarget, collider: new THREE.Box3() };
    obj.userData.interactive = 'door';
    obj.traverse(o => { o.userData.interactive = 'door'; o.userData.door = door; });
    doors.push(door);
    colliders.push(door.collider);
    return door;
  }

  function swingDoor({ name, hinge, baseRot, width, height, dir, style = 'panel', mat = M.trim }) {
    const pivot = new THREE.Group();
    pivot.position.copy(hinge);
    pivot.rotation.y = baseRot;
    root.add(pivot);
    const w = width;

    if (style === 'gate') {
      const n = Math.floor(w / 0.15);
      for (let i = 0; i < n; i++) pbox(pivot, M.fence, w / n - 0.012, height, 0.025, (i + 0.5) * w / n, height / 2, 0);
      for (const y of [0.3, height - 0.3]) pbox(pivot, M.fence, w, 0.09, 0.04, w / 2, y, -0.032);
    } else if (style === 'front') {
      // stiles and rails around a glazed upper lite
      pbox(pivot, mat, 0.16, height, 0.055, 0.08, height / 2, 0);
      pbox(pivot, mat, 0.16, height, 0.055, w - 0.08, height / 2, 0);
      pbox(pivot, mat, w - 0.32, 1.25, 0.055, w / 2, 0.625, 0);
      pbox(pivot, mat, w - 0.32, 0.18, 0.055, w / 2, height - 0.09, 0);
      const gh = height - 1.43;
      mesh(pivot, new THREE.BoxGeometry(w - 0.32, gh, 0.012), M.glass, w / 2, 1.25 + gh / 2, 0);
      pbox(pivot, mat, 0.025, gh, 0.035, w / 2, 1.25 + gh / 2, 0);
      pbox(pivot, mat, w - 0.32, 0.025, 0.035, w / 2, 1.25 + gh / 2, 0);
      for (const s of [-1, 1]) for (const x of [0.33, w - 0.33])
        pbox(pivot, mat, 0.24, 0.8, 0.018, x, 0.66, s * 0.032);
    } else {
      pbox(pivot, mat, w, height, 0.045, w / 2, height / 2, 0);
      for (const s of [-1, 1]) {
        for (const [y, h] of [[0.55, 0.75], [1.5, 0.95]]) {
          pbox(pivot, mat, w - 0.26, h, 0.014, w / 2, y, s * 0.026, 0.006);
          pbox(pivot, mat, w - 0.38, h - 0.12, 0.022, w / 2, y, s * 0.028, 0.008);
        }
      }
    }
    for (const s of [-1, 1]) {
      mesh(pivot, new THREE.SphereGeometry(0.032, 12, 10), M.brass, w - 0.09, Math.min(1.0, height - 0.25), s * 0.075);
      pcyl(pivot, M.brass, 0.012, 0.06, w - 0.09, Math.min(1.0, height - 0.25), s * 0.045).rotation.x = Math.PI / 2;
    }
    return registerDoor(pivot, name, k => { pivot.rotation.y = baseRot + dir * k * Math.PI * 0.52; }, pivot);
  }

  /* ───────────────────────── walls, windows, openings ───────────────────────── */

  /**
   * axis 'x' = wall runs along X at z=at.  axis 'z' = runs along Z at x=at.
   * out = +1/-1 outward direction. Openings: {a, b, y0, y1, type, ...}
   */
  function wall({ axis, at, from, to, y0, y1, out = 1, outer = M.drywall, inner = M.drywall, openings = [], solidFrom = y0 }) {
    // local frame: u along wall, n outward
    const lbox = (mat, u0, u1, ya, yb, n0, n1) => {
      if (axis === 'x') box(mat, u0, u1, ya, yb, at + n0 * out, at + n1 * out);
      else box(mat, at + n0 * out, at + n1 * out, ya, yb, u0, u1);
    };
    const lcol = (u0, u1, ya, yb) => {
      if (axis === 'x') collide(u0, u1, ya, yb, at - T / 2, at + T / 2);
      else collide(at - T / 2, at + T / 2, ya, yb, u0, u1);
    };
    const seg = (u0, u1, ya, yb) => {
      if (u1 - u0 < 0.005 || yb - ya < 0.005) return;
      lbox(outer, u0, u1, ya, yb, 0, T / 2);
      lbox(inner, u0, u1, ya, yb, -T / 2, 0);
      lcol(u0, u1, ya === y0 ? solidFrom : ya, yb);
    };

    let u = from;
    for (const o of [...openings].sort((p, q) => p.a - q.a)) {
      seg(u, o.a, y0, y1);
      seg(o.a, o.b, y0, o.y0);
      seg(o.a, o.b, o.y1, y1);
      u = o.b;
      const exteriorWall = outer !== M.drywall;

      if (o.type === 'window') {
        windowUnit(lbox, o, exteriorWall);
        lcol(o.a, o.b, o.y0, o.y1);
        continue;
      }
      // casing on both faces + jamb liners
      for (const s of [-1, 1]) {
        const n0 = s * T / 2, n1 = s * (T / 2 + 0.022);
        lbox(M.trim, o.a - 0.09, o.a, o.y0, o.y1, n0, n1);
        lbox(M.trim, o.b, o.b + 0.09, o.y0, o.y1, n0, n1);
        lbox(M.trim, o.a - 0.11, o.b + 0.11, o.y1, o.y1 + 0.11, n0, n1);
      }
      lbox(M.trim, o.a, o.a + 0.02, o.y0, o.y1, -T / 2, T / 2);
      lbox(M.trim, o.b - 0.02, o.b, o.y0, o.y1, -T / 2, T / 2);
      lbox(M.trim, o.a, o.b, o.y1 - 0.02, o.y1, -T / 2, T / 2);
      if (o.type !== 'arch') lbox(M.wood, o.a, o.b, o.y0 - 0.01, o.y0 + 0.008, -T / 2 - 0.02, T / 2 + 0.02);

      if (o.type === 'swing') {
        const hinge = axis === 'x' ? V(o.a + 0.025, o.y0 + 0.012, at) : V(at, o.y0 + 0.012, o.a + 0.025);
        swingDoor({
          name: o.name, hinge, baseRot: axis === 'x' ? 0 : -Math.PI / 2,
          width: o.b - o.a - 0.05, height: o.y1 - o.y0 - 0.04, dir: o.dir, style: o.style, mat: o.mat || M.trim
        });
      }
      if (o.type === 'slide') slidingDoor(o, at, out);
    }
    seg(u, to, y0, y1);
  }

  // Double-hung window(s) with recessed sash, muntins, sills and head trim
  function windowUnit(lbox, o, exteriorWall) {
    const { a, b, y0, y1 } = o;
    const units = Math.max(1, Math.round((b - a) / 0.85));
    const w = (b - a) / units;
    // reveal liners
    lbox(M.trim, a, a + 0.03, y0, y1, -T / 2, T / 2);
    lbox(M.trim, b - 0.03, b, y0, y1, -T / 2, T / 2);
    lbox(M.trim, a, b, y1 - 0.03, y1, -T / 2, T / 2);
    lbox(M.trim, a, b, y0, y0 + 0.03, -T / 2, T / 2);
    for (let i = 0; i < units; i++) {
      const l = a + i * w, r = l + w, mid = (y0 + y1) / 2;
      if (i) lbox(M.trim, l - 0.035, l + 0.035, y0, y1, -0.03, T / 2 + 0.015);
      for (const [lo, hi, n] of [[y0 + 0.03, mid + 0.02, -0.022], [mid - 0.02, y1 - 0.03, 0.012]]) {
        lbox(M.trim, l + 0.03, l + 0.08, lo, hi, n, n + 0.03);
        lbox(M.trim, r - 0.08, r - 0.03, lo, hi, n, n + 0.03);
        lbox(M.trim, l + 0.08, r - 0.08, lo, lo + 0.05, n, n + 0.03);
        lbox(M.trim, l + 0.08, r - 0.08, hi - 0.05, hi, n, n + 0.03);
        lbox(M.glass, l + 0.08, r - 0.08, lo + 0.05, hi - 0.05, n + 0.012, n + 0.016);
      }
      // colonial grid on upper sash
      for (const k of [1 / 3, 2 / 3])
        lbox(M.trim, l + w * k - 0.008, l + w * k + 0.008, mid + 0.03, y1 - 0.08, 0.02, 0.038);
      lbox(M.trim, l + 0.08, r - 0.08, (mid + y1) / 2 - 0.008, (mid + y1) / 2 + 0.008, 0.02, 0.038);
      lbox(M.brass, (l + r) / 2 - 0.03, (l + r) / 2 + 0.03, mid + 0.02, mid + 0.04, -0.04, -0.01);
    }
    const f = T / 2;
    if (exteriorWall) {
      lbox(M.trim, a - 0.11, a, y0, y1, f, f + 0.035);
      lbox(M.trim, b, b + 0.11, y0, y1, f, f + 0.035);
      lbox(M.trim, a - 0.13, b + 0.13, y1, y1 + 0.14, f, f + 0.045);
      lbox(M.trim, a - 0.17, b + 0.17, y1 + 0.14, y1 + 0.175, f, f + 0.09); // drip cap
      lbox(M.trim, a - 0.15, b + 0.15, y0 - 0.06, y0, f, f + 0.1);          // sill
      lbox(M.trim, a - 0.11, b + 0.11, y0 - 0.14, y0 - 0.06, f, f + 0.03);  // apron
    }
    lbox(M.trim, a - 0.08, a, y0, y1 + 0.08, -f - 0.018, -f);
    lbox(M.trim, b, b + 0.08, y0, y1 + 0.08, -f - 0.018, -f);
    lbox(M.trim, a, b, y1, y1 + 0.08, -f - 0.018, -f);
    lbox(M.trim, a - 0.1, b + 0.1, y0 - 0.035, y0, -f - 0.07, -f);
  }

  // Two-panel patio slider (wall running along X)
  function slidingDoor(o, z, out) {
    const w = (o.b - o.a) / 2 + 0.03, h = o.y1 - o.y0 - 0.02;
    const panel = (x, dz) => {
      const g = new THREE.Group();
      g.position.set(x, o.y0 + 0.01, z + dz);
      pbox(g, M.trim, 0.07, h, 0.04, 0.035, h / 2, 0);
      pbox(g, M.trim, 0.07, h, 0.04, w - 0.035, h / 2, 0);
      pbox(g, M.trim, w - 0.14, 0.1, 0.04, w / 2, 0.05, 0);
      pbox(g, M.trim, w - 0.14, 0.07, 0.04, w / 2, h - 0.035, 0);
      mesh(g, new THREE.BoxGeometry(w - 0.14, h - 0.17, 0.01), M.glass, w / 2, h / 2 + 0.015, 0);
      pbox(g, M.black, 0.025, 0.2, 0.08, w - 0.09, 1.05, 0);
      root.add(g);
      return g;
    };
    panel(o.a, out * 0.025);
    collide(o.a, o.a + w, o.y0, o.y1, z - T / 2, z + T / 2);
    const moving = panel(o.b - w, -out * 0.025);
    registerDoor(moving, o.name, k => { moving.position.x = o.b - w - k * (w - 0.12); }, moving);
  }

  // Sectional overhead garage door that follows a track up and back
  function garageDoor() {
    const x0 = 1.35, x1 = 6.15, H = 2.47, n = 4, ph = H / n, zd = 4.94;
    const w = x1 - x0;
    const group = new THREE.Group();
    group.position.set((x0 + x1) / 2, 0, 0);
    root.add(group);
    const panels = [];
    for (let i = 0; i < n; i++) {
      const p = new THREE.Group();
      if (i < n - 1) {
        pbox(p, M.trim, w, ph - 0.008, 0.05, 0, 0, 0);
        for (let k = 0; k < 4; k++) {
          const x = -w / 2 + (k + 0.5) * w / 4;
          pbox(p, M.trim, w / 4 - 0.16, ph - 0.17, 0.02, x, 0, 0.033, 0.009);
          pbox(p, M.trim, w / 4 - 0.3, ph - 0.29, 0.03, x, 0, 0.035, 0.012);
        }
      } else {
        // glazed top section
        pbox(p, M.trim, w, 0.12, 0.05, 0, ph / 2 - 0.064, 0);
        pbox(p, M.trim, w, 0.12, 0.05, 0, -ph / 2 + 0.064, 0);
        for (let k = 0; k <= 8; k++) pbox(p, M.trim, k % 2 ? 0.06 : 0.14, ph - 0.24, 0.05,
          THREE.MathUtils.clamp(-w / 2 + k * w / 8, -w / 2 + 0.07, w / 2 - 0.07), 0, 0);
        mesh(p, new THREE.BoxGeometry(w - 0.1, ph - 0.22, 0.008), M.glass);
      }
      if (i === 0) pbox(p, M.black, 0.22, 0.04, 0.05, 0, -0.05, 0.05);
      for (const s of [-1, 1]) if (i === 1) pbox(p, M.black, 0.28, 0.035, 0.015, s * (w / 2 - 0.2), 0, 0.05);
      group.add(p);
      panels.push(p);
    }
    const point = s => s <= H ? [GF + s, zd] : [GF + H, zd - (s - H)];
    const apply = k => panels.forEach((p, i) => {
      const [ya, za] = point(i * ph + k * H), [yb, zb] = point((i + 1) * ph + k * H);
      p.position.set(0, (ya + yb) / 2, (za + zb) / 2);
      p.rotation.x = Math.atan2(zb - za, yb - ya);
    });
    apply(0);
    registerDoor(group, 'garage', apply, group);
    for (const x of [x0 - 0.04, x1 + 0.04]) {
      box(M.steel, x - 0.02, x + 0.02, GF, GF + H, 4.86, 4.9);
      box(M.steel, x - 0.02, x + 0.02, GF + H + 0.04, GF + H + 0.08, 2.3, 4.88);
    }
    box(M.black, 3.6, 3.9, 2.8, 3.0, 2.0, 2.4); // opener motor
    box(M.steel, 3.73, 3.77, 2.82, 2.86, 2.4, 4.8);
  }

  /* ───────────────────────── SHELL ───────────────────────── */

  const win = (a, b, y0, y1) => ({ a, b, y0, y1, type: 'window' });
  const ext = { outer: M.siding, inner: M.drywall };

  function buildShell() {
    // ── Foundation + floors
    box(M.foundation, -6.55, 1.0, 0, F1 - 0.12, -4.55, 3.04);
    box(M.foundation, 1.0, 6.55, 0, F1 - 0.12, -4.55, -1.45);
    box(M.floor, -6.45, 1.0, F1 - 0.12, F1, -4.45, 2.95);
    box(M.floor, 1.0, 6.45, F1 - 0.12, F1, -4.45, -1.5);
    walkRect(-6.45, 1.0, F1, -4.45, 3.1, 'ground');
    walkRect(1.0, 6.45, F1, -4.45, -1.4, 'kitchen');
    box(M.concrete, 1.05, 6.45, 0, GF, -1.45, 5.02);
    walkRect(1.07, 6.43, GF, -1.43, 5.1, 'garage');

    // ── Ground-floor exterior walls
    wall({ axis: 'x', at: 3.0, from: -6.575, to: 1.075, y0: F1, y1: F2, out: 1, ...ext, solidFrom: 0, openings: [
      win(-5.3, -2.7, F1 + 0.65, F1 + 2.25),
      { a: -1.22, b: -0.18, y0: F1, y1: F1 + 2.25, type: 'swing', name: 'front', dir: 1, style: 'front' }
    ] });
    wall({ axis: 'z', at: -6.5, from: -4.425, to: 2.925, y0: F1, y1: F2, out: -1, ...ext, solidFrom: 0, openings: [
      win(-3.3, -1.7, F1 + 0.9, F1 + 2.2)
    ] });
    wall({ axis: 'x', at: -4.5, from: -6.575, to: 6.575, y0: F1, y1: F2, out: -1, ...ext, solidFrom: 0, openings: [
      { a: -5.0, b: -2.6, y0: F1, y1: F1 + 2.25, type: 'slide', name: 'patio' },
      win(-1.0, 0.0, F1 + 0.9, F1 + 2.2),
      win(2.8, 4.4, F1 + 1.15, F1 + 2.2)
    ] });
    wall({ axis: 'z', at: 6.5, from: -4.425, to: -1.5, y0: F1, y1: F2, out: 1, ...ext, solidFrom: 0, openings: [
      win(-3.5, -2.3, F1 + 1.0, F1 + 2.2)
    ] });

    // ── Garage walls
    wall({ axis: 'z', at: 6.5, from: -1.5, to: 3.0, y0: GF, y1: F2, out: 1, ...ext, solidFrom: 0, openings: [
      win(0.4, 1.6, 1.3, 2.3)
    ] });
    wall({ axis: 'z', at: 6.5, from: 3.0, to: 4.925, y0: 0, y1: 3.1, out: 1, ...ext });
    wall({ axis: 'z', at: 1.0, from: 3.075, to: 4.925, y0: 0, y1: 3.1, out: -1, ...ext });
    wall({ axis: 'z', at: 1.0, from: -1.5, to: 3.075, y0: GF, y1: F2, out: -1 });
    wall({ axis: 'x', at: -1.5, from: 1.075, to: 6.425, y0: GF, y1: F2, out: 1, openings: [
      { a: 1.55, b: 2.55, y0: F1, y1: F1 + 2.15, type: 'swing', name: 'garage-entry', dir: 1 }
    ] });
    // garage front piers + header
    for (const [a, b] of [[0.925, 1.35], [6.15, 6.575]]) box(M.siding, a, b, 0, 2.55, 4.85, 5.08, true);
    box(M.siding, 0.925, 6.575, 2.55, 3.15, 4.85, 5.08);
    collide(0.925, 6.575, 2.55, 3.15, 4.85, 5.08);
    for (const [a, b] of [[1.22, 1.35], [6.15, 6.28]]) box(M.trim, a, b, GF, 2.55, 5.06, 5.12);
    box(M.trim, 1.22, 6.28, 2.55, 2.72, 5.06, 5.13);
    box(M.trim, 1.16, 6.34, 2.72, 2.76, 5.06, 5.17);
    box(M.drywall, 1.07, 6.43, 3.02, 3.1, -1.43, 4.86);
    garageDoor();

    // garage entry steps
    box(M.wood, 1.45, 2.65, GF, F1, -1.43, -1.05);
    box(M.wood, 1.45, 2.65, GF, 0.33, -1.05, -0.77);
    box(M.wood, 1.45, 2.65, GF, 0.2, -0.77, -0.5);
    walkRect(1.45, 2.65, F1, -1.45, -1.05, 'garageLanding');
    walkQuad([1.45, F1, -1.05], [1.45, GF, -0.35], [2.65, GF, -0.35], [2.65, F1, -1.05], 'garageSteps');

    // ── Second floor slab (leaves stairwell open)
    for (const [x0, x1, z0, z1] of [[-6.45, -0.08, -4.45, 2.95], [-0.08, 0.96, -4.45, -2.7],
      [-0.08, 0.96, 0.95, 2.95], [0.96, 6.45, -4.45, 2.95]]) {
      box(M.drywall, x0, x1, F2 - 0.25, F2 - 0.025, z0, z1);
      box(M.floor, x0, x1, F2 - 0.025, F2, z0, z1);
      walkRect(x0, x1, F2, z0, z1, 'upper');
    }

    // ── Upper exterior walls
    wall({ axis: 'x', at: 3.0, from: -6.575, to: 6.575, y0: F2, y1: EAVE, out: 1, ...ext, openings: [
      win(-4.35, -3.25, F2 + 0.8, F2 + 2.25), win(-2.95, -1.85, F2 + 0.8, F2 + 2.25),
      win(2.0, 3.3, F2 + 0.95, F2 + 2.2), win(4.35, 5.65, F2 + 0.95, F2 + 2.2)
    ] });
    wall({ axis: 'x', at: -4.5, from: -6.575, to: 6.575, y0: F2, y1: EAVE, out: -1, ...ext, openings: [
      win(-4.6, -3.7, F2 + 1.2, F2 + 2.2), win(-0.7, 0.3, F2 + 0.9, F2 + 2.2), win(2.9, 4.5, F2 + 0.9, F2 + 2.2)
    ] });
    wall({ axis: 'z', at: -6.5, from: -4.425, to: 2.925, y0: F2, y1: EAVE, out: -1, ...ext, openings: [
      win(0.2, 1.5, F2 + 0.9, F2 + 2.2)
    ] });
    wall({ axis: 'z', at: 6.5, from: -4.425, to: 2.925, y0: F2, y1: EAVE, out: 1, ...ext, openings: [
      win(-3.0, -1.9, F2 + 0.9, F2 + 2.2), win(0.4, 1.6, F2 + 0.9, F2 + 2.2)
    ] });
    box(M.drywall, -6.45, 6.45, EAVE - 0.02, EAVE + 0.06, -4.45, 2.95);

    // ── Interior walls
    const up = { y0: F2, y1: EAVE - 0.02 };
    const dr = (a, b, name, dir) => ({ a, b, y0: F2, y1: F2 + 2.15, type: 'swing', name, dir });
    wall({ axis: 'z', at: -1.5, from: -0.75, to: 2.925, y0: F1, y1: F2 - 0.25, openings: [
      { a: 0.0, b: 1.8, y0: F1, y1: F1 + 2.35, type: 'arch' }] });
    wall({ axis: 'x', at: -0.75, from: -6.425, to: -1.425, y0: F1, y1: F2 - 0.25, openings: [
      { a: -3.7, b: -1.9, y0: F1, y1: F1 + 2.35, type: 'arch' }] });
    wall({ axis: 'z', at: -1.5, from: -4.425, to: 2.925, ...up, openings: [
      dr(-2.7, -1.75, 'bathroom', -1), dr(0.2, 1.15, 'primary-bedroom', -1)] });
    wall({ axis: 'z', at: 1.0, from: -4.425, to: 2.925, ...up, openings: [
      dr(-3.8, -2.85, 'office', 1), dr(1.5, 2.45, 'bedroom-2', 1)] });
    wall({ axis: 'x', at: -1.0, from: -6.425, to: -1.575, ...up });
    wall({ axis: 'x', at: -0.75, from: 1.075, to: 6.425, ...up });

    // ── Baseboards
    const base = (y, x0, x1, z) => box(M.trim, x0, x1, y, y + 0.11, z - 0.012, z + 0.012);
    const baseZ = (y, z0, z1, x) => box(M.trim, x - 0.012, x + 0.012, y, y + 0.11, z0, z1);
    for (const y of [F1, F2]) {
      baseZ(y, -4.42, 2.92, -6.41);
      base(y, -6.42, -5.1, -4.41);
      base(y, -2.5, 6.42, -4.41);
    }
    base(F2, -6.42, 6.42, 2.91);
    base(F1, -6.42, -1.32, 2.91);
    baseZ(F2, -4.42, 2.92, 6.41);
  }

  /* ───────────────────────── STAIRS ───────────────────────── */

  function buildStairs() {
    const n = 17, rise = (F2 - F1) / n, run = 4.3 / n, x0 = -0.05, x1 = 0.91, z0 = 1.6;
    for (let i = 0; i < n; i++) {
      const top = F1 + (i + 1) * rise, za = z0 - i * run, zb = za - run;
      box(M.wood, x0, x1, top - 0.045, top, zb, za + 0.025);
      box(M.trim, x0 + 0.02, x1 - 0.02, top - rise, top - 0.045, za - 0.02, za);
      // stepped side skirts
      for (const x of [x0, x1 - 0.04]) box(M.drywall, x, x + 0.04, Math.max(F1, top - 0.55), top - 0.045, zb, za);
      if (top - 0.45 > F1) {
        collide(x0 - 0.04, x0 + 0.02, F1, top - 0.4, zb, za);
        collide(x1 - 0.02, x1 + 0.02, F1, top - 0.4, zb, za);
      }
      cyl(M.trim, 0.018, 0.9, x0 + 0.04, top, za - run / 2);
    }
    const zEnd = z0 - 4.3;
    collide(x0, x1, F1, F2 - 0.6, zEnd - 0.04, zEnd);
    beam(M.wood, V(x0 + 0.04, F1 + 0.95, z0), V(x0 + 0.04, F2 + 0.92, zEnd), 0.07, 0.06);
    beam(M.wood, V(x1 - 0.05, F1 + 0.95, z0), V(x1 - 0.05, F2 + 0.92, zEnd), 0.05, 0.05);
    rbox(M.trim, x0 - 0.01, x0 + 0.09, F1, F1 + 1.1, z0, z0 + 0.1, 0.015);
    walkQuad([x0, F1, z0], [x0, F2, zEnd], [x1 + 0.03, F2, zEnd], [x1 + 0.03, F1, z0], 'stairs');

    // guard rail around the upper opening
    beam(M.wood, V(x0 - 0.04, F2 + 0.98, zEnd), V(x0 - 0.04, F2 + 0.98, 0.99), 0.07, 0.06);
    beam(M.wood, V(x0 - 0.04, F2 + 0.98, 0.99), V(0.93, F2 + 0.98, 0.99), 0.07, 0.06);
    for (let z = zEnd; z <= 0.99; z += 0.13) cyl(M.trim, 0.016, 0.96, x0 - 0.04, F2, z);
    for (let x = x0; x <= 0.9; x += 0.13) cyl(M.trim, 0.016, 0.96, x, F2, 0.99);
    collide(x0 - 0.08, x0, F2, F2 + 1.0, zEnd, 1.02);
    collide(x0 - 0.04, 0.93, F2, F2 + 1.0, 0.95, 1.03);
  }

  /* ───────────────────────── ROOF ───────────────────────── */

  function buildRoof() {
    const k = 0.62, ridgeY = 6.37 + 3.75 * k, eaveY = 6.37 - 0.4 * k;
    const drop = [0, -0.14, 0];
    // main side-gable
    prism(M.roof, [[-6.85, eaveY, 3.4], [6.85, eaveY, 3.4], [6.85, ridgeY, -0.75], [-6.85, ridgeY, -0.75]], drop);
    prism(M.roof, [[-6.85, eaveY, -4.9], [-6.85, ridgeY, -0.75], [6.85, ridgeY, -0.75], [6.85, eaveY, -4.9]], drop);
    beam(M.roof, V(-6.87, ridgeY + 0.02, -0.75), V(6.87, ridgeY + 0.02, -0.75), 0.24, 0.07);
    for (const [x, s] of [[-6.5, -1], [6.5, 1]]) {
      prism(M.siding, [[x + s * 0.07, EAVE, 3.0], [x + s * 0.07, ridgeY - 0.13, -0.75], [x + s * 0.07, EAVE, -4.5]], [-s * 0.14, 0, 0]);
      const rx = x + s * 0.36;
      beam(M.trim, V(rx, eaveY - 0.1, 3.42), V(rx, ridgeY - 0.1, -0.75), 0.05, 0.2);
      beam(M.trim, V(rx, eaveY - 0.1, -4.92), V(rx, ridgeY - 0.1, -0.75), 0.05, 0.2);
    }
    // eaves: fascia, soffit, gutters
    for (const [z, s] of [[3.4, 1], [-4.9, -1]]) {
      box(M.trim, -6.85, 6.85, eaveY - 0.24, eaveY - 0.09, z - 0.04, z);
      box(M.trim, -6.82, 6.82, EAVE - 0.14, EAVE - 0.11, z - s * 0.36, z - s * 0.03);
      box(M.trim, -6.87, 6.87, eaveY - 0.18, eaveY - 0.07, z, z + s * 0.11);
    }

    // front cross-gable with cedar shakes
    const cx = -3.1, hw = 2.6, o = 0.25, m = 0.72, zf = 3.62;
    const peak = 6.37 + hw * m, low = 6.37 - o * m;
    const zAt = y => 3.0 - (y - 6.37) / k;
    for (const s of [-1, 1]) {
      const ex = cx + s * (hw + o);
      prism(M.roof, [[ex, low, zf], [cx, peak, zf], [cx, peak, zAt(peak)], [ex, low, zAt(low)]], drop);
      beam(M.trim, V(ex, low - 0.11, zf), V(cx, peak - 0.11, zf), 0.07, 0.22);
      beam(M.trim, V(ex - s * 0.18, low - 0.13, 3.12), V(cx, peak - 0.27, 3.12), 0.05, 0.12);
    }
    beam(M.roof, V(cx, peak + 0.02, zf + 0.01), V(cx, peak + 0.02, zAt(peak)), 0.22, 0.06);
    prism(M.shake, [[cx - hw, 6.36, 3.09], [cx, peak - 0.1, 3.09], [cx + hw, 6.36, 3.09]], [0, 0, -0.14]);
    box(M.trim, cx - hw - 0.05, cx + hw + 0.05, 6.3, 6.46, 3.05, 3.17);
    // louvred gable vent
    box(M.trim, cx - 0.3, cx + 0.3, 7.05, 7.6, 3.08, 3.13);
    for (let i = 0; i < 7; i++) beam(M.trim, V(cx - 0.24, 7.11 + i * 0.068, 3.15), V(cx + 0.24, 7.11 + i * 0.068, 3.15), 0.035, 0.022);

    // porch shed roof
    prism(M.roof, [[-6.8, 3.62, 3.07], [-6.8, 3.14, 5.45], [1.0, 3.14, 5.45], [1.0, 3.62, 3.07]], [0, -0.09, 0]);
    box(M.trim, -6.8, 1.0, 2.96, 3.08, 5.38, 5.44);
    box(M.trim, -6.82, 1.02, 3.02, 3.12, 5.44, 5.52); // gutter

    // entry gable
    const ex = -0.7, ew = 1.15;
    for (const s of [-1, 1]) {
      prism(M.roof, [[ex + s * ew, 3.2, 5.62], [ex, 3.98, 5.62], [ex, 3.98, 3.08], [ex + s * ew, 3.2, 5.14]], [0, -0.08, 0]);
      beam(M.trim, V(ex + s * ew, 3.13, 5.62), V(ex, 3.91, 5.62), 0.06, 0.15);
    }
    prism(M.trim, [[ex - ew + 0.1, 3.08, 5.5], [ex, 3.84, 5.5], [ex + ew - 0.1, 3.08, 5.5]], [0, 0, -0.1]);
    prism(M.shake, [[ex - 0.6, 3.19, 5.52], [ex, 3.66, 5.52], [ex + 0.6, 3.19, 5.52]], [0, 0, -0.02]);

    // garage pent roof
    prism(M.roof, [[0.98, 3.98, 3.07], [0.98, 3.22, 5.45], [6.82, 3.22, 5.45], [6.82, 3.98, 3.07]], [0, -0.11, 0]);
    box(M.trim, 0.98, 6.82, 3.02, 3.14, 5.39, 5.45);
    box(M.trim, 0.98, 6.84, 3.1, 3.2, 5.45, 5.53);
    for (const x of [1.0, 6.5]) prism(M.siding, [[x - 0.06, 3.1, 3.07], [x - 0.06, 3.85, 3.07], [x - 0.06, 3.1, 5.08]], [0.12, 0, 0]);
    beam(M.trim, V(6.8, 3.88, 3.09), V(6.8, 3.12, 5.47), 0.05, 0.15);

    // corner boards
    for (const [x, z, y0, y1] of [[-6.57, 3.07, F1, EAVE], [6.57, 3.07, 3.6, EAVE], [-6.57, -4.57, F1, EAVE],
      [6.57, -4.57, F1, EAVE], [6.57, 5.07, 0, 3.1], [0.93, 5.07, 0, 3.1]])
      box(M.trim, x - 0.085, x + 0.085, y0, y1, z - 0.085, z + 0.085);
    // belly band between storeys
    box(M.trim, -6.6, 6.6, F2 - 0.18, F2, -4.62, -4.57);
    box(M.trim, -6.62, -6.57, F2 - 0.18, F2, -4.6, 3.1);
    box(M.trim, 6.57, 6.62, F2 - 0.18, F2, -4.6, 3.1);

    // downspouts, plumbing stacks, roof vents
    for (const [x, z] of [[-6.62, -4.68], [6.62, -4.68], [-6.7, 3.14]]) {
      beam(M.trim, V(x, 0.2, z), V(x, 5.85, z), 0.07, 0.07);
      beam(M.trim, V(x, 5.85, z), V(x, eaveY - 0.15, z < 0 ? -4.95 : 3.45), 0.07, 0.07);
      beam(M.trim, V(x, 0.2, z), V(x, 0.08, z + (z < 0 ? -0.3 : 0.3)), 0.07, 0.07);
    }
    for (const [x, z] of [[-3, -2.2], [2.5, -2.6]]) {
      const y = 6.37 + (z + 4.5) * k;
      cyl(M.black, 0.05, 0.45, x, y - 0.08, z);
      cyl(M.black, 0.11, 0.04, x, y - 0.02, z);
    }
    for (const x of [0, 4.5]) rbox(M.black, x - 0.2, x + 0.2, ridgeY - 0.35, ridgeY - 0.17, -1.45, -1.1, 0.04);
  }

  /* ───────────────────────── PORCH + EXTERIOR FITTINGS ───────────────────────── */

  function buildPorch() {
    box(M.deck, -6.55, 0.93, F1 - 0.08, F1, 3.07, 5.25);
    box(M.trim, -6.57, 0.93, F1 - 0.2, F1 - 0.08, 5.18, 5.23);
    for (let x = -6.45; x < 0.9; x += 0.09) box(M.trim, x, x + 0.035, 0.04, F1 - 0.2, 5.15, 5.18); // skirt lattice
    box(M.mulch, -6.5, 0.9, 0, 0.03, 3.1, 5.1);
    walkRect(-6.55, 0.93, F1, 3.0, 5.25, 'porch');

    box(M.drywall, -6.6, 0.93, 3.0, 3.03, 3.07, 5.05);
    box(M.trim, -6.6, 0.95, 2.84, 3.06, 5.0, 5.2);
    box(M.trim, -6.55, -6.4, 2.84, 3.06, 3.07, 5.0);

    // square tapered columns with base and capital
    for (const x of [-6.4, -4.1, -1.8, 0.4]) {
      rbox(M.trim, x - 0.13, x + 0.13, F1, F1 + 0.18, 4.97, 5.23);
      rbox(M.trim, x - 0.085, x + 0.085, F1 + 0.18, 2.7, 5.015, 5.185, 0.015);
      rbox(M.trim, x - 0.11, x + 0.11, 2.7, 2.76, 4.99, 5.21);
      rbox(M.trim, x - 0.13, x + 0.13, 2.76, 2.84, 4.97, 5.23);
      collide(x - 0.13, x + 0.13, F1, 2.84, 4.97, 5.23);
    }
    const rail = (a, b) => {
      const len = a.distanceTo(b), n = Math.floor(len / 0.13);
      for (const h of [0.14, 0.92]) beam(M.trim, a.clone().setY(F1 + h), b.clone().setY(F1 + h), 0.07, h > 0.5 ? 0.08 : 0.05);
      for (let i = 1; i < n; i++) {
        const p = a.clone().lerp(b, i / n);
        box(M.trim, p.x - 0.02, p.x + 0.02, F1 + 0.14, F1 + 0.9, p.z - 0.02, p.z + 0.02);
      }
      collide(a.x - 0.05, b.x + 0.05, F1, F1 + 0.96, a.z - 0.05, b.z + 0.05);
    };
    rail(V(-6.4, 0, 5.1), V(-4.1, 0, 5.1));
    rail(V(-4.1, 0, 5.1), V(-1.8, 0, 5.1));
    rail(V(-6.4, 0, 3.12), V(-6.4, 0, 5.1));
    rail(V(0.4, 0, 5.1), V(0.9, 0, 5.1));

    // steps
    for (let i = 0; i < 2; i++) {
      const top = F1 - (i + 1) * 0.15, z = 5.25 + i * 0.32;
      box(M.deck, -1.66, 0.26, top - 0.05, top, z, z + 0.34);
      box(M.trim, -1.64, 0.24, 0, top - 0.05, z, z + 0.3);
    }
    walkQuad([-1.66, F1, 5.25], [-1.66, 0, 6.2], [0.26, 0, 6.2], [0.26, F1, 5.25], 'porchSteps');

    // wall lantern, doormat, hose bib, electric meter, AC unit
    box(M.black, -0.02, 0.14, 2.06, 2.12, 3.07, 3.2);
    box(M.porchGlow, 0.0, 0.12, 1.84, 2.06, 3.09, 3.19);
    for (const x of [-0.005, 0.11]) box(M.black, x, x + 0.015, 1.83, 2.07, 3.185, 3.2);
    box(M.black, -0.01, 0.13, 1.8, 1.84, 3.08, 3.2);
    rbox(M.rug, -1.15, -0.25, F1, F1 + 0.018, 3.15, 3.7, 0.008);
    cyl(M.brass, 0.025, 0.1, -6.66, 0.55, -0.5);
    rbox(M.steel, -6.72, -6.57, 1.2, 1.65, -4.0, -3.65);
    cyl(M.black, 0.03, 1.2, -6.64, 0, -3.82);
    rbox(M.steel, 4.6, 5.5, 0.1, 0.9, -5.55, -4.85, 0.05, true);
    cyl(M.black, 0.27, 0.02, 5.05, 0.9, -5.2);
    for (let y = 0.22; y < 0.82; y += 0.06) box(M.black, 4.66, 5.44, y, y + 0.014, -5.562, -5.548);
    box(M.concrete, 4.5, 5.6, 0, 0.1, -5.65, -4.75);
    beam(M.black, V(5.3, 0.6, -4.85), V(5.3, 0.9, -4.57), 0.04, 0.04);
    // rear patio
    box(M.concrete, -5.8, -1.8, 0, 0.15, -6.6, -4.55);
    box(M.concrete, -5.0, -2.6, 0.15, 0.3, -5.0, -4.55);
    walkRect(-5.8, -1.8, 0.15, -6.6, -5.0, 'patio');
    walkRect(-5.0, -2.6, 0.3, -5.0, -4.45, 'patioStep');
  }

  /* ───────────────────────── INTERIOR ───────────────────────── */

  function ceilingLight(x, y, z, intensity = 9) {
    cyl(M.steel, 0.22, 0.025, x, y - 0.025, z);
    cyl(M.lampGlow, 0.17, 0.05, x, y - 0.07, z, 0.19);
    const l = new THREE.PointLight(0xffdcae, intensity, 8, 2);
    l.position.set(x, y - 0.3, z);
    l.userData.base = intensity;
    interior.add(l);
  }

  function legs(mat, x0, x1, z0, z1, y, h, r = 0.028) {
    for (const x of [x0 + 0.06, x1 - 0.06]) for (const z of [z0 + 0.06, z1 - 0.06]) cyl(mat, r * 0.7, h, x, y, z, r);
  }

  function table(mat, x0, x1, z0, z1, y, h) {
    rbox(mat, x0, x1, y + h - 0.05, y + h, z0, z1, 0.015);
    legs(mat, x0, x1, z0, z1, y, h - 0.05);
    collide(x0, x1, y, y + h, z0, z1);
  }

  function bed(x0, x1, z0, z1, y, throwMat) {
    // headboard on the -x side
    rbox(M.wood, x0, x0 + 0.1, y, y + 1.15, z0 - 0.05, z1 + 0.05);
    rbox(M.wood, x0 + 0.1, x1, y + 0.12, y + 0.34, z0, z1);
    legs(M.wood, x0, x1, z0, z1, y, 0.12, 0.04);
    rbox(M.linen, x0 + 0.12, x1 - 0.03, y + 0.34, y + 0.56, z0 + 0.03, z1 - 0.03, 0.09);
    rbox(throwMat, x0 + 0.8, x1, y + 0.52, y + 0.61, z0, z1, 0.04);
    const mid = (z0 + z1) / 2;
    rbox(M.linen, x0 + 0.18, x0 + 0.62, y + 0.55, y + 0.72, z0 + 0.1, mid - 0.05, 0.08);
    rbox(M.linen, x0 + 0.18, x0 + 0.62, y + 0.55, y + 0.72, mid + 0.05, z1 - 0.1, 0.08);
    collide(x0, x1, y, y + 0.65, z0, z1);
  }

  function dresser(x0, x1, z0, z1, y, h, face = 1) {
    rbox(M.cabinet, x0, x1, y + 0.06, y + h, z0, z1, 0.02, true);
    legs(M.wood, x0, x1, z0, z1, y, 0.06);
    const fz = face > 0 ? z1 : z0;
    const rows = Math.max(2, Math.floor(h / 0.24));
    for (let i = 0; i < rows; i++) {
      const ya = y + 0.1 + i * (h - 0.12) / rows, yb = ya + (h - 0.12) / rows - 0.025;
      rbox(M.cabinet, x0 + 0.04, x1 - 0.04, ya, yb, fz - 0.005, fz + face * 0.022, 0.006);
      sphere(M.brass, 0.018, (x0 + x1) / 2, (ya + yb) / 2, fz + face * 0.035);
    }
  }

  function frameArt(x, y, z, w, h, axis = 'x') {
    const b = (mat, hw, hh, d) => axis === 'x'
      ? box(mat, x - hw, x + hw, y - hh, y + hh, z - d, z + d)
      : box(mat, x - d, x + d, y - hh, y + hh, z - hw, z + hw);
    b(M.wood, w / 2 + 0.035, h / 2 + 0.035, 0.012);
    b(M.linen, w / 2, h / 2, 0.016);
    b(M.navy, w / 2 - 0.08, h / 2 - 0.08, 0.018);
  }

  function buildLiving() {
    rbox(M.rug, -5.5, -2.7, F1, F1 + 0.016, 0.1, 2.3, 0.006);
    // sofa facing -x toward the TV
    rbox(M.fabric, -3.2, -2.3, F1 + 0.1, F1 + 0.42, 0.0, 2.4, 0.08, true);
    rbox(M.fabric, -2.55, -2.27, F1 + 0.3, F1 + 0.92, 0.0, 2.4, 0.11);
    for (const [a, b] of [[0.0, 0.24], [2.16, 2.4]]) rbox(M.fabric, -3.2, -2.3, F1 + 0.3, F1 + 0.66, a, b, 0.1);
    for (let i = 0; i < 3; i++) {
      const z = 0.26 + i * 0.63;
      rbox(M.fabric, -3.18, -2.5, F1 + 0.42, F1 + 0.57, z, z + 0.61, 0.07);
      rbox(i === 1 ? M.linen : M.navy, -2.72, -2.52, F1 + 0.56, F1 + 0.92, z + 0.1, z + 0.52, 0.09);
    }
    legs(M.wood, -3.2, -2.3, 0.0, 2.4, F1, 0.1);
    table(M.wood, -4.55, -3.75, 0.55, 1.85, F1, 0.42);
    // media console + TV
    dresser(-6.4, -5.95, 0.15, 2.15, F1, 0.55);
    rbox(M.black, -6.4, -6.33, F1 + 0.95, F1 + 1.85, 0.35, 1.95, 0.015);
    const scr = new THREE.PlaneGeometry(1.52, 0.82);
    scr.rotateY(Math.PI / 2);
    scr.translate(-6.32, F1 + 1.4, 1.15);
    add(scr, M.screen, true);
    // bookshelf
    for (const x of [-6.0, -4.55]) box(M.wood, x, x + 0.04, F1, F1 + 2.0, -0.67, -0.33);
    for (let i = 0; i < 5; i++) {
      const y = F1 + 0.05 + i * 0.46;
      box(M.wood, -5.96, -4.55, y, y + 0.035, -0.67, -0.33);
      if (i === 4) break;
      for (let x = -5.92; x < -4.65;) {
        const w = 0.03 + rand() * 0.045, h = 0.22 + rand() * 0.14;
        const mats = [M.navy, M.linen, M.red, M.fabric, M.cardboard];
        if (rand() > 0.12) box(mats[(rand() * 5) | 0], x, x + w, y + 0.035, y + 0.035 + h, -0.64, -0.4);
        x += w + 0.004;
      }
    }
    collide(-6.0, -4.5, F1, F1 + 2.0, -0.67, -0.33);
    // floor lamp
    cyl(M.black, 0.16, 0.03, -2.0, F1, 2.6);
    cyl(M.black, 0.015, 1.5, -2.0, F1, 2.6);
    cyl(M.lampGlow, 0.22, 0.28, -2.0, F1 + 1.45, 2.6, 0.14);
    frameArt(-1.59, F1 + 1.6, 2.4, 0.5, 0.7, 'z');
    ceilingLight(-4.0, F2 - 0.25, 1.1, 12);
    ceilingLight(-0.75, F2 - 0.25, 2.2, 6);
  }

  function buildKitchenDining() {
    // base cabinets along the back wall
    const cab = (a, b) => {
      box(M.black, a + 0.02, b - 0.02, F1, F1 + 0.1, -4.4, -3.9);
      box(M.cabinet, a, b, F1 + 0.1, F1 + 0.88, -4.425, -3.83);
      const n = Math.max(1, Math.round((b - a) / 0.55)), w = (b - a) / n;
      for (let i = 0; i < n; i++) {
        const x = a + i * w;
        rbox(M.cabinet, x + 0.02, x + w - 0.02, F1 + 0.13, F1 + 0.66, -3.84, -3.805, 0.008);
        rbox(M.cabinet, x + 0.02, x + w - 0.02, F1 + 0.69, F1 + 0.85, -3.84, -3.805, 0.008);
        box(M.brass, x + w / 2 - 0.07, x + w / 2 + 0.07, F1 + 0.765, F1 + 0.78, -3.805, -3.78);
        box(M.brass, x + w - 0.08, x + w - 0.065, F1 + 0.45, F1 + 0.6, -3.805, -3.78);
      }
      rbox(M.counter, a, b, F1 + 0.88, F1 + 0.93, -4.425, -3.78, 0.012);
      collide(a, b, F1, F1 + 0.93, -4.425, -3.8);
    };
    cab(1.1, 4.7);
    cab(5.46, 5.5);
    // range
    rbox(M.steel, 4.7, 5.46, F1, F1 + 0.91, -4.425, -3.8, 0.02, true);
    box(M.black, 4.78, 5.38, F1 + 0.2, F1 + 0.62, -3.802, -3.79);
    box(M.steel, 4.8, 5.36, F1 + 0.66, F1 + 0.685, -3.78, -3.75);
    box(M.black, 4.72, 5.44, F1 + 0.91, F1 + 0.925, -4.38, -3.84);
    for (const x of [4.9, 5.26]) for (const z of [-4.24, -3.98]) cyl(M.steel, 0.09, 0.008, x, F1 + 0.925, z);
    for (let i = 0; i < 4; i++) sphere(M.black, 0.025, 4.83 + i * 0.17, F1 + 0.83, -3.79);
    // hood
    box(M.steel, 4.7, 5.46, F1 + 1.65, F1 + 1.75, -4.425, -3.95);
    box(M.steel, 4.95, 5.21, F1 + 1.75, F2 - 0.25, -4.425, -4.15);
    // sink + tap
    box(M.steel, 3.2, 4.0, F1 + 0.93, F1 + 0.945, -4.3, -3.9);
    box(M.black, 3.26, 3.94, F1 + 0.945, F1 + 0.947, -4.25, -3.95);
    cyl(M.steel, 0.02, 0.3, 3.6, F1 + 0.93, -4.34);
    beam(M.steel, V(3.6, F1 + 1.22, -4.34), V(3.6, F1 + 1.2, -4.12), 0.028, 0.028);
    // upper cabinets
    for (const [a, b] of [[1.1, 2.6], [5.55, 6.4]]) {
      box(M.cabinet, a, b, F1 + 1.45, F1 + 2.35, -4.425, -4.08);
      for (let x = a; x < b - 0.1; x += (b - a) / 2) {
        rbox(M.cabinet, x + 0.02, x + (b - a) / 2 - 0.02, F1 + 1.47, F1 + 2.33, -4.09, -4.055, 0.008);
        box(M.brass, x + 0.08, x + 0.095, F1 + 1.55, F1 + 1.72, -4.055, -4.03);
      }
    }
    // fridge
    rbox(M.steel, 5.6, 6.4, F1, F1 + 1.85, -2.35, -1.62, 0.04, true);
    box(M.black, 5.59, 5.6, F1 + 1.2, F1 + 1.215, -2.34, -1.63);
    for (const [y0, y1] of [[0.35, 1.1], [1.3, 1.7]]) box(M.black, 5.55, 5.58, F1 + y0, F1 + y1, -2.25, -2.22);
    // island
    box(M.navy, 3.0, 4.7, F1, F1 + 0.88, -2.9, -2.4);
    rbox(M.counter, 2.9, 4.8, F1 + 0.88, F1 + 0.94, -3.0, -2.15, 0.015);
    collide(2.9, 4.8, F1, F1 + 0.94, -3.0, -2.15);
    for (const x of [3.3, 4.4]) {
      beam(M.black, V(x, F1 + 1.95, -2.6), V(x, F2 - 0.25, -2.6), 0.012, 0.012);
      cyl(M.lampGlow, 0.15, 0.18, x, F1 + 1.78, -2.6, 0.06);
    }
    ceilingLight(3.6, F2 - 0.25, -3.1, 11);
    // dining
    rbox(M.rug, -5.4, -2.4, F1, F1 + 0.014, -3.6, -1.4, 0.005);
    table(M.wood, -4.8, -3.0, -3.0, -2.0, F1, 0.76);
    ceilingLight(-3.9, F2 - 0.25, -2.5, 10);
    frameArt(-5.2, F1 + 1.6, -0.84, 0.8, 0.55);
  }

  function buildUpstairs() {
    const y = F2, c = EAVE - 0.02;
    // primary bedroom (front left)
    rbox(M.rug, -5.6, -2.8, y, y + 0.014, -0.4, 2.2, 0.005);
    bed(-6.38, -4.2, 0.0, 1.8, y, M.navy);
    for (const z of [-0.55, 2.1]) {
      dresser(-6.4, -5.95, z, z + 0.45, y, 0.55);
      cyl(M.ceramic, 0.07, 0.22, -6.18, y + 0.55, z + 0.22, 0.04);
      cyl(M.lampGlow, 0.14, 0.18, -6.18, y + 0.77, z + 0.22, 0.09);
    }
    dresser(-3.6, -2.2, -0.9, -0.4, y, 0.95);
    frameArt(-6.41, y + 1.7, 0.9, 1.1, 0.6, 'z');
    ceilingLight(-4.0, c, 1.0, 10);
    // bathroom (back left)
    box(M.tile, -6.42, -1.58, y, y + 0.008, -4.42, -1.08);
    // tub
    box(M.ceramic, -6.4, -5.6, y, y + 0.1, -4.4, -2.7);
    for (const [a, b, d, e] of [[-6.4, -6.3, -4.4, -2.7], [-5.7, -5.6, -4.4, -2.7], [-6.3, -5.7, -4.4, -4.28], [-6.3, -5.7, -2.82, -2.7]])
      rbox(M.ceramic, a, b, y + 0.08, y + 0.56, d, e, 0.045);
    collide(-6.4, -5.6, y, y + 0.56, -4.4, -2.7);
    cyl(M.steel, 0.018, 0.2, -6.34, y + 0.56, -3.5);
    // vanity + mirror
    dresser(-5.0, -3.5, -1.6, -1.1, y, 0.84, -1);
    rbox(M.counter, -5.04, -3.46, y + 0.84, y + 0.88, -1.64, -1.08, 0.01);
    cyl(M.ceramic, 0.16, 0.09, -4.25, y + 0.88, -1.36, 0.22);
    cyl(M.steel, 0.015, 0.2, -4.25, y + 0.88, -1.14);
    box(M.wood, -4.75, -3.75, y + 1.15, y + 2.05, -1.1, -1.075);
    box(M.steel, -4.71, -3.79, y + 1.19, y + 2.01, -1.108, -1.098);
    // toilet
    rbox(M.ceramic, -2.95, -2.4, y + 0.42, y + 0.85, -4.42, -4.2, 0.04);
    cyl(M.ceramic, 0.13, 0.36, -2.68, y, -3.98, 0.2);
    cyl(M.ceramic, 0.22, 0.05, -2.68, y + 0.36, -3.95);
    collide(-2.95, -2.4, y, y + 0.85, -4.42, -3.72);
    ceilingLight(-4.0, c, -2.7, 7);
    // bedroom 2 (front right)
    bed(2.4 - 1.3, 2.4 + 0.8, -0.55, 0.65, y, M.fabric);
    dresser(5.3, 6.35, -0.65, -0.15, y, 0.95);
    table(M.wood, 5.5, 6.4, 1.75, 2.75, y, 0.74);
    rbox(M.rug, 2.8, 5.0, y, y + 0.014, 0.6, 2.3, 0.005);
    ceilingLight(3.8, c, 1.1, 9);
    // office (back right)
    table(M.wood, 4.8, 6.4, -4.4, -3.65, y, 0.75);
    rbox(M.black, 5.25, 5.95, y + 0.98, y + 1.4, -4.28, -4.24, 0.01);
    cyl(M.black, 0.1, 0.015, 5.6, y + 0.75, -4.22);
    cyl(M.black, 0.018, 0.24, 5.6, y + 0.75, -4.27);
    const mon = new THREE.PlaneGeometry(0.65, 0.37);
    mon.translate(5.6, y + 1.19, -4.233);
    add(mon, M.screen, true);
    rbox(M.black, 5.3, 5.8, y + 0.75, y + 0.772, -4.0, -3.82, 0.006);
    dresser(1.15, 2.4, -1.3, -0.85, y, 1.1, -1);
    frameArt(3.8, y + 1.6, -0.84, 0.9, 0.6);
    ceilingLight(3.8, c, -2.6, 9);
    ceilingLight(-0.5, c, -3.5, 6);
    ceilingLight(-0.8, c, 2.0, 6);
  }

  function buildGarage() {
    // workbench + pegboard on right wall
    table(M.wood, 5.7, 6.4, -1.3, 0.3, GF, 0.92);
    box(M.cardboard, 6.39, 6.42, 1.15, 2.1, -1.3, 0.25);
    for (let i = 0; i < 6; i++) {
      const z = -1.15 + i * 0.25;
      box(M.wood, 6.35, 6.39, 1.35, 1.65, z, z + 0.035);
      box(i % 2 ? M.steel : M.red, 6.34, 6.39, 1.65, 1.76, z - 0.05, z + 0.09);
    }
    // storage rack
    for (const x of [3.6, 5.3]) for (const z of [-1.4, -0.9]) box(M.steel, x, x + 0.04, GF, 2.1, z, z + 0.04);
    for (const h of [0.35, 0.95, 1.55, 2.08]) box(M.steel, 3.6, 5.34, h, h + 0.03, -1.4, -0.86);
    for (const h of [0.38, 0.98, 1.58]) for (let x = 3.7; x < 5.0; x += 0.55)
      rbox(rand() > 0.35 ? M.cardboard : M.navy, x, x + 0.45, h, h + 0.3 + rand() * 0.15, -1.36, -0.92, 0.015);
    collide(3.6, 5.34, GF, 2.1, -1.4, -0.86);
    ceilingLight(3.75, 3.02, 1.8, 14);
  }

  /* ───────────────────────── PICKABLE PROPS ───────────────────────── */

  function prop(name, x, y, z, build, ry = 0) {
    const g = new THREE.Group();
    g.name = name;
    build(g);
    g.position.set(x, y, z);
    g.rotation.y = ry;
    g.userData = { pickable: true, name };
    root.add(g);
    pickables.push(g);
    return g;
  }

  function buildProps() {
    const chair = mat => g => {
      pbox(g, mat, 0.44, 0.05, 0.44, 0, 0.46, 0, 0.015);
      for (const x of [-0.18, 0.18]) {
        pbox(g, mat, 0.04, 0.45, 0.04, x, 0.225, 0.18);
        pbox(g, mat, 0.04, 0.95, 0.04, x, 0.475, -0.19);
      }
      pbox(g, mat, 0.4, 0.1, 0.025, 0, 0.88, -0.19);
      for (const x of [-0.08, 0, 0.08]) pbox(g, mat, 0.03, 0.35, 0.015, x, 0.66, -0.19);
    };
    for (const x of [-4.35, -3.45]) {
      prop('diningChair', x, F1, -3.3, chair(M.wood));
      prop('diningChair', x, F1, -1.7, chair(M.wood), Math.PI);
    }
    prop('deskChair', 5.55, F2, -3.2, chair(M.black), Math.PI);
    prop('porchChair', -5.3, F1, 3.85, chair(M.trim), 0.35);
    prop('porchChair', -3.3, F1, 3.85, chair(M.trim), -0.35);
    prop('sideTable', -4.3, F1, 3.9, g => {
      pcyl(g, M.wood, 0.27, 0.04, 0, 0.53, 0);
      pcyl(g, M.wood, 0.03, 0.51, 0, 0.255, 0);
      pcyl(g, M.wood, 0.18, 0.03, 0, 0.015, 0);
    });
    for (const x of [3.3, 3.85, 4.4]) prop('barStool', x, F1, -1.85, g => {
      pcyl(g, M.wood, 0.17, 0.06, 0, 0.66, 0);
      for (const a of [0, 1, 2, 3]) {
        const q = a * Math.PI / 2 + 0.78;
        pcyl(g, M.black, 0.018, 0.64, Math.cos(q) * 0.11, 0.32, Math.sin(q) * 0.11);
      }
      mesh(g, new THREE.TorusGeometry(0.12, 0.012, 8, 20), M.black, 0, 0.22, 0).rotation.x = Math.PI / 2;
    });
    const mug = mat => g => {
      pcyl(g, mat, 0.04, 0.1, 0, 0.05, 0);
      mesh(g, new THREE.TorusGeometry(0.028, 0.008, 8, 14), mat, 0.045, 0.05, 0);
    };
    prop('mug', -4.0, F1 + 0.42, 1.0, mug(M.ceramic));
    prop('mug', 3.2, F1 + 0.94, -2.5, mug(M.navy));
    prop('book', -4.2, F1 + 0.42, 1.45, g => {
      pbox(g, M.red, 0.22, 0.04, 0.3, 0, 0.02, 0);
      pbox(g, M.linen, 0.215, 0.03, 0.29, 0.006, 0.02, 0);
    }, 0.3);
    prop('ball', 2.0, F2, 1.0, g => mesh(g, new THREE.SphereGeometry(0.14, 24, 16), M.orange, 0, 0.14, 0));
    prop('fireExtinguisher', 1.25, GF, -0.1, g => {
      pcyl(g, M.red, 0.085, 0.42, 0, 0.21, 0);
      mesh(g, new THREE.SphereGeometry(0.085, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), M.red, 0, 0.42, 0);
      pcyl(g, M.black, 0.025, 0.08, 0, 0.53, 0);
      pbox(g, M.black, 0.14, 0.02, 0.03, 0.04, 0.575, 0);
      pbox(g, M.linen, 0.09, 0.12, 0.005, 0, 0.23, 0.086, 0.001);
    });
    prop('toolbox', 6.0, GF + 0.92, -0.35, g => {
      pbox(g, M.red, 0.26, 0.2, 0.5, 0, 0.1, 0, 0.025);
      pbox(g, M.black, 0.27, 0.015, 0.51, 0, 0.15, 0);
      for (const z of [-0.12, 0.12]) pbox(g, M.black, 0.03, 0.07, 0.03, 0, 0.23, z);
      pbox(g, M.black, 0.035, 0.03, 0.27, 0, 0.27, 0);
    });
    for (const [x, z, m] of [[5.9, 1.0, M.ceramic], [6.15, 1.2, M.steel], [6.05, 0.75, M.steel]])
      prop('paintCan', x, GF, z, g => {
        pcyl(g, m, 0.1, 0.22, 0, 0.11, 0);
        pcyl(g, M.black, 0.105, 0.012, 0, 0.225, 0);
      });
    for (const [x, y, z] of [[5.8, GF, 2.3], [5.82, GF + 0.42, 2.32], [5.7, GF, 2.95]])
      prop('movingBox', x, y, z, g => {
        pbox(g, M.cardboard, 0.5, 0.42, 0.45, 0, 0.21, 0, 0.012);
        pbox(g, M.linen, 0.09, 0.004, 0.452, 0, 0.422, 0, 0.001);
      }, (x * 7 % 1) * 0.3);
    for (const [x, z, m] of [[1.6, 3.5, M.navy], [1.6, 4.2, M.black]])
      prop('wheelieBin', x, GF, z, g => {
        pbox(g, m, 0.55, 0.85, 0.6, 0, 0.51, 0, 0.06);
        pbox(g, m, 0.59, 0.07, 0.66, 0, 0.97, 0, 0.025);
        for (const s of [-0.22, 0.22]) pcyl(g, M.black, 0.1, 0.07, s, 0.1, -0.28).rotation.z = Math.PI / 2;
      });
    const planter = g => {
      pcyl(g, M.terracotta, 0.13, 0.3, 0, 0.15, 0, 0.19);
      pcyl(g, M.mulch, 0.175, 0.02, 0, 0.3, 0);
      for (let i = 0; i < 24; i++) {
        const a = rand() * 6.28, r = rand() * 0.16;
        mesh(g, new THREE.IcosahedronGeometry(0.075, 0), i % 7 ? M.leafB : M.flowerW,
          Math.cos(a) * r, 0.36 + rand() * 0.18, Math.sin(a) * r);
      }
    };
    prop('planter', -1.55, F1, 3.35, planter);
    prop('planter', 0.55, F1, 3.4, planter);
    prop('planter', 1.5, F2, -4.0, planter);
    prop('wateringCan', -6.0, F1, 4.7, g => {
      pcyl(g, M.steel, 0.12, 0.24, 0, 0.12, 0);
      pcyl(g, M.steel, 0.018, 0.3, 0.18, 0.19, 0).rotation.z = -0.9;
      mesh(g, new THREE.TorusGeometry(0.09, 0.012, 8, 16, Math.PI), M.steel, -0.02, 0.24, 0);
    });
  }

  /* ───────────────────────── SITE ───────────────────────── */

  // Leaf cluster made of many small quads
  function foliage(mat, x, y, z, rx, ry, rz, count, size) {
    const pos = [], nor = [], uv = [];
    for (let i = 0; i < count; i++) {
      const d = V(rand() - 0.5, rand() - 0.5, rand() - 0.5).normalize();
      const r = 0.6 + rand() * 0.4;
      const c = V(x + d.x * rx * r, y + d.y * ry * r, z + d.z * rz * r);
      const a = V(rand() - 0.5, rand() - 0.5, rand() - 0.5).normalize().multiplyScalar(size);
      const b = a.clone().cross(d).normalize().multiplyScalar(size * 0.55);
      const q = [c.clone().sub(a), c.clone().add(b), c.clone().add(a), c.clone().sub(b)];
      for (const k of [0, 1, 2, 0, 2, 3]) {
        pos.push(q[k].x, q[k].y, q[k].z);
        nor.push(d.x, d.y, d.z);
        uv.push(0, 0);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    add(g, mat, true);
  }

  function shrub(x, z, r) {
    foliage(rand() > 0.5 ? M.leafA : M.leafB, x, r * 0.75, z, r, r * 0.85, r, (r * 700) | 0, 0.07);
    sphere(M.leafA, r * 0.62, x, r * 0.62, z, 8);
  }

  function flowers(x0, x1, z0, z1, n) {
    for (let i = 0; i < n; i++) {
      const x = x0 + rand() * (x1 - x0), z = z0 + rand() * (z1 - z0), h = 0.1 + rand() * 0.18;
      foliage(M.leafB, x, h * 0.6, z, 0.09, h * 0.5, 0.09, 8, 0.045);
      for (let k = 0; k < 4; k++)
        sphere(i % 3 ? M.flowerW : M.flowerP, 0.022, x + (rand() - 0.5) * 0.14, h + rand() * 0.04, z + (rand() - 0.5) * 0.14, 5);
    }
  }

  function tree(x, z, s) {
    cyl(M.bark, 0.2 * s, 2.6 * s, x, 0, z, 0.11 * s);
    for (const [dx, dy, dz, r] of [[0, 3.6, 0, 1.6], [-0.9, 3.0, 0.3, 1.1], [0.9, 3.1, -0.3, 1.2], [0.1, 4.6, 0.1, 1.1]]) {
      beam(M.bark, V(x, 2.0 * s, z), V(x + dx * s, dy * s, z + dz * s), 0.08 * s, 0.08 * s);
      foliage(dx > 0 ? M.leafB : M.leafA, x + dx * s, dy * s, z + dz * s, r * s, r * s * 0.8, r * s, 700, 0.14 * s);
    }
    collide(x - 0.2, x + 0.2, 0, 2.5, z - 0.2, z + 0.2);
  }

  // Board-on-board privacy fence
  function fence(a, b) {
    const len = a.distanceTo(b), dir = b.clone().sub(a).normalize();
    for (let d = 0.07; d < len; d += 0.15) {
      const p = a.clone().addScaledVector(dir, d);
      const alongX = Math.abs(dir.x) > 0.5;
      const h = 1.75 + rand() * 0.03;
      box(M.fence, p.x - (alongX ? 0.068 : 0.012), p.x + (alongX ? 0.068 : 0.012), 0.05, h,
        p.z - (alongX ? 0.012 : 0.068), p.z + (alongX ? 0.012 : 0.068));
    }
    for (const h of [0.4, 1.5]) beam(M.fence, a.clone().setY(h), b.clone().setY(h), 0.06, 0.09);
    const posts = Math.ceil(len / 2.2);
    for (let i = 0; i <= posts; i++) {
      const p = a.clone().lerp(b, i / posts);
      box(M.fence, p.x - 0.06, p.x + 0.06, 0, 1.88, p.z - 0.06, p.z + 0.06);
    }
    collide(a.x - 0.07, b.x + 0.07, 0, 1.8, a.z - 0.07, b.z + 0.07);
  }

  function buildSite() {
    // ground (top at y=0)
    box(M.lawn, -12, 12, -0.12, -0.005, -9, 8.4);
    walkRect(-12, 12, 0, -9, 12.8, 'site');
    box(M.concrete, 1.15, 6.35, -0.1, 0.012, 5.02, 9.9);     // driveway
    box(M.concrete, -1.45, 0.05, -0.1, 0.01, 5.9, 8.4);      // walkway
    box(M.concrete, -12, 1.15, -0.1, 0.008, 8.4, 9.6);       // sidewalk
    box(M.concrete, 6.35, 12, -0.1, 0.008, 8.4, 9.6);
    box(M.lawn, -12, 1.15, -0.12, -0.005, 9.6, 10.15);
    box(M.lawn, 6.35, 12, -0.12, -0.005, 9.6, 10.15);
    rbox(M.concrete, -12, 1.15, -0.1, 0.09, 10.15, 10.35);   // kerb
    rbox(M.concrete, 6.35, 12, -0.1, 0.09, 10.15, 10.35);
    box(M.concrete, 1.15, 6.35, -0.1, 0.01, 9.9, 10.35);
    box(M.asphalt, -12, 12, -0.12, -0.002, 10.35, 12.8);

    // planting beds, shrubs, flowers
    box(M.mulch, -7.2, -1.75, 0, 0.025, 5.28, 6.35);
    box(M.mulch, 0.35, 1.1, 0, 0.025, 5.28, 6.2);
    for (let x = -6.6; x < -2.0; x += 0.8) shrub(x, 5.65, 0.28 + rand() * 0.12);
    shrub(0.7, 5.6, 0.3);
    shrub(-7.0, 4.6, 0.45);
    shrub(-7.05, 3.5, 0.55);
    shrub(7.0, 4.9, 0.42);
    shrub(7.1, 3.7, 0.55);
    flowers(-6.9, -1.9, 6.0, 6.3, 38);
    flowers(0.4, 1.0, 5.95, 6.15, 6);

    // fences, with gates into the back yard
    fence(V(-10.5, 0, -8), V(10.5, 0, -8));
    fence(V(-10.5, 0, -8), V(-10.5, 0, 1.0));
    fence(V(10.5, 0, -8), V(10.5, 0, 1.0));
    fence(V(-10.5, 0, 1.0), V(-8.3, 0, 1.0));
    fence(V(-7.1, 0, 1.0), V(-6.65, 0, 1.0));
    fence(V(6.65, 0, 1.0), V(7.1, 0, 1.0));
    fence(V(8.3, 0, 1.0), V(10.5, 0, 1.0));
    for (const [x, n] of [[-8.24, 'gate-west'], [7.16, 'gate-east']])
      swingDoor({ name: n, hinge: V(x, 0.05, 1.0), baseRot: 0, width: 1.08, height: 1.65, dir: 1, style: 'gate' });

    // mailbox
    box(M.trim, 6.75, 6.87, 0, 1.15, 7.75, 7.87, true);
    box(M.trim, 6.75, 6.87, 0.95, 1.03, 7.87, 8.15);
    rbox(M.navy, 6.68, 6.94, 1.15, 1.34, 7.65, 8.2, 0.02);
    const dome = new THREE.CylinderGeometry(0.13, 0.13, 0.55, 20, 1, false, Math.PI / 2, Math.PI);
    dome.rotateX(Math.PI / 2);
    dome.translate(6.81, 1.34, 7.925);
    add(dome, M.navy, true);
    box(M.red, 6.945, 6.96, 1.3, 1.52, 7.8, 7.83);
    box(M.red, 6.945, 6.96, 1.44, 1.52, 7.83, 7.93);
    flowers(6.5, 7.15, 7.55, 8.2, 8);

    tree(-9.2, -5.5, 1.15);
    tree(-4.5, -10.2, 1.3);
    tree(3.5, -10.4, 1.1);
    tree(9.3, -5.0, 1.25);
    tree(-10.0, 3.5, 0.75);

    // instanced grass blades
    const blade = new THREE.BufferGeometry().setFromPoints([V(-0.012, 0, 0), V(0.012, 0, 0), V(0.004, 0.085, 0.015)]);
    blade.computeVertexNormals();
    const count = 9000;
    const grass = new THREE.InstancedMesh(blade,
      new THREE.MeshStandardMaterial({ color: '#739447', roughness: 1, side: THREE.DoubleSide }), count);
    const dummy = new THREE.Object3D();
    const blocked = (x, z) =>
      (x > -6.7 && x < 6.7 && z > -4.7 && z < 5.3) || (x > 1.1 && x < 6.4 && z > 4.9) ||
      (x > -1.5 && x < 0.1 && z > 5) || (x > -7.2 && x < 1.1 && z > 5.2 && z < 6.4) ||
      (x > -5.9 && x < -1.7 && z < -4.5 && z > -6.7);
    for (let i = 0; i < count;) {
      const x = -11.8 + rand() * 23.6, z = -7.8 + rand() * 16.1;
      if (blocked(x, z)) continue;
      dummy.position.set(x, -0.005, z);
      dummy.rotation.y = rand() * 6.28;
      dummy.scale.setScalar(0.6 + rand() * 0.8);
      dummy.updateMatrix();
      grass.setMatrixAt(i++, dummy.matrix);
    }
    grass.receiveShadow = true;
    root.add(grass);
  }

  /* ───────────────────────── ASSEMBLY ───────────────────────── */

  buildShell();
  buildStairs();
  buildRoof();
  buildPorch();
  buildLiving();
  buildKitchenDining();
  buildUpstairs();
  buildGarage();
  buildProps();
  if (includeSite) buildSite();

  for (const [x, y, z, i] of [[0.06, 1.9, 3.45, 6], [-4.1, 2.8, 4.4, 5], [3.75, 2.85, 5.6, 8]]) {
    const l = new THREE.PointLight(0xffc27a, 0, 9, 2);
    l.position.set(x, y, z);
    l.userData.base = i;
    exterior.add(l);
  }
  cyl(M.porchGlow, 0.12, 0.04, -4.1, 2.96, 4.3);
  box(M.porchGlow, 3.55, 3.95, 2.86, 2.93, 5.14, 5.2);

  // merge static batches
  for (const [mat, list] of batches) {
    const merged = mergeGeometries(list, false);
    list.forEach(g => g.dispose());
    const m = new THREE.Mesh(merged, mat);
    m.castShadow = !mat.transparent;
    m.receiveShadow = true;
    root.add(m);
  }

  root.position.copy(position);
  root.rotation.y = rotationY;
  scene.add(root);

  /* ───────────────────────── RUNTIME API ───────────────────────── */

  const staticColliders = localColliders.map(() => new THREE.Box3());
  colliders.push(...staticColliders);

  const refreshDoor = d => d.collider.setFromObject(d.target);

  // Call again if you move the house. Use 90° rotation steps so AABBs stay tight.
  function refreshColliders() {
    root.updateMatrixWorld(true);
    localColliders.forEach((b, i) => staticColliders[i].copy(b).applyMatrix4(root.matrixWorld));
    doors.forEach(refreshDoor);
  }
  refreshColliders();

  function update(dt) {
    for (const d of doors) {
      const goal = d.open ? 1 : 0;
      if (d.t === goal) continue;
      d.t = goal > d.t ? Math.min(goal, d.t + dt * 1.4) : Math.max(goal, d.t - dt * 1.4);
      d.apply(d.t * d.t * (3 - 2 * d.t));
      if (d.t === goal) { d.object.updateMatrixWorld(true); refreshDoor(d); }
      else d.collider.makeEmpty();
    }
  }

  const ray = new THREE.Raycaster();
  const hitPoint = V(0, 0, 0);
  function lookedAtDoor(camera, reach = 3) {
    ray.setFromCamera({ x: 0, y: 0 }, camera);
    ray.far = reach;
    const hit = ray.intersectObjects(doors.map(d => d.object), true)[0];
    if (!hit) return null;
    const door = hit.object.userData.door;
    // reject if a wall is in front of the door
    for (const b of staticColliders) {
      if (ray.ray.intersectBox(b, hitPoint) && ray.ray.origin.distanceTo(hitPoint) < hit.distance - 0.15) return null;
    }
    return door;
  }

  function interact(camera) {
    const door = lookedAtDoor(camera);
    if (door) door.open = !door.open;
    return door;
  }

  // hour: 0..24, wire this to your Time-of-Day slider
  function setTimeOfDay(hour) {
    const sun = Math.sin((hour - 6) / 12 * Math.PI);
    const night = 1 - THREE.MathUtils.smoothstep(sun, -0.05, 0.35);
    interior.children.forEach(l => { l.intensity = l.userData.base * (0.45 + 0.55 * night); });
    exterior.children.forEach(l => { l.intensity = l.userData.base * night; });
    M.lampGlow.emissiveIntensity = 0.4 + night * 1.4;
    M.porchGlow.emissiveIntensity = night * 2.5;
  }
  setTimeOfDay(14);

  function dispose() {
    scene.remove(root);
    root.traverse(o => {
      o.geometry?.dispose();
      if (o.material) {
        for (const v of Object.values(o.material)) if (v?.isTexture) v.dispose();
        o.material.dispose();
      }
    });
  }

  return {
    group: root, colliders, walkables, doors, pickables,
    lights: { interior, exterior },
    update, interact, lookedAtDoor, setTimeOfDay, refreshColliders, dispose
  };
}

export { createCoastalCottage as createBuilding };