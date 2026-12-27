import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  createMaterials, graphicMaterial, neonText, signMaterial, logoMaterial,
  muralMaterial, screenMaterial, laneMaterial, drawPin, drawBall, rng,
} from './textures.js';

const FLOOR = 0.15, CEIL = 5.9, ROOF = 6.2;

/**
 * createBuilding(scene, materialOverrides, options)
 * Origin = centre of the main footprint on the ground. Front faces +Z. Units = metres.
 */
export function createBuilding(scene, materials = {}, options = {}) {
  const { position = new THREE.Vector3(), rotationY = 0, includeSite = true } = options;
  const M = createMaterials(materials);
  const rand = rng(2024);

  const root = new THREE.Group(); root.name = 'BowlingArcade';
  const stat = new THREE.Group();   // merged per material at the end
  const walk = new THREE.Group();   // floors, stairs, roof (kept separate for raycasts)
  walk.name = 'walkables';
  root.add(stat, walk);

  const walkables = [], doors = [], pickables = [];
  const localBoxes = [], colliders = [], enabled = [];
  const lights = { interior: [], exterior: [] };
  const lightGroups = { interior: new THREE.Group(), exterior: new THREE.Group() };
  lightGroups.interior.name = 'interiorLights';
  lightGroups.exterior.name = 'exteriorLights';
  root.add(lightGroups.interior, lightGroups.exterior);

  /* ================= geometry helpers ================= */
  function worldUV(geo, tile, ox, oy, oz) {
    const p = geo.attributes.position, n = geo.attributes.normal, uv = geo.attributes.uv;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i) + ox, y = p.getY(i) + oy, z = p.getZ(i) + oz;
      const nx = n.getX(i), ny = n.getY(i), nz = n.getZ(i);
      const ax = Math.abs(nx), ay = Math.abs(ny), az = Math.abs(nz);
      let u, v;
      if (ay >= ax && ay >= az) { u = x; v = -z; }
      else if (ax >= az) { u = -z * Math.sign(nx); v = y; }
      else { u = x * Math.sign(nz); v = y; }
      uv.setXY(i, u / tile[0], v / tile[1]);
    }
  }

  function mesh(parent, geo, mat, x = 0, y = 0, z = 0, ry = 0) {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z); m.rotation.y = ry;
    m.castShadow = !mat.transparent; m.receiveShadow = true;
    parent.add(m);
    return m;
  }
  function B(p, w, h, d, mat, x, y, z, ry = 0) {
    const g = new THREE.BoxGeometry(w, h, d);
    if (mat.userData.tile) worldUV(g, mat.userData.tile, x, y, z);
    return mesh(p, g, mat, x, y, z, ry);
  }
  function R(p, w, h, d, mat, x, y, z, r = 0.05, ry = 0) {
    const g = new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2.1, h / 2.1, d / 2.1));
    if (mat.userData.tile) worldUV(g, mat.userData.tile, x, y, z);
    return mesh(p, g, mat, x, y, z, ry);
  }
  const C = (p, rt, rb, h, mat, x, y, z, seg = 16) =>
    mesh(p, new THREE.CylinderGeometry(rt, rb, h, seg), mat, x, y, z);
  const S = (p, r, mat, x, y, z) => mesh(p, new THREE.SphereGeometry(r, 18, 12), mat, x, y, z);
  const P = (p, w, h, mat, x, y, z, ry = 0) => {
    const m = mesh(p, new THREE.PlaneGeometry(w, h), mat, x, y, z, ry);
    m.castShadow = false;
    return m;
  };
  /** Box defined by min/max corners */
  const BB = (p, x0, y0, z0, x1, y1, z1, mat) =>
    B(p, x1 - x0, y1 - y0, z1 - z0, mat, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);

  function solid(x0, y0, z0, x1, y1, z1) {
    const b = new THREE.Box3(new THREE.Vector3(x0, y0, z0), new THREE.Vector3(x1, y1, z1));
    localBoxes.push(b); colliders.push(b.clone()); enabled.push(true);
    return localBoxes.length - 1;
  }
  const solidAt = (x, z, w, d, h, y = FLOOR) => solid(x - w / 2, y, z - d / 2, x + w / 2, y + h, z + d / 2);

  function floor(x0, z0, x1, z1, top, mat, thick = 0.15) {
    const m = BB(walk, x0, top - thick, z0, x1, top, z1, mat);
    m.castShadow = false;
    walkables.push(m);
    return m;
  }

  function pointLight(group, color, intensity, dist, x, y, z) {
    const l = new THREE.PointLight(color, intensity, dist, 1.7);
    l.position.set(x, y, z);
    l.userData.base = intensity;
    lightGroups[group].add(l); lights[group].push(l);
    return l;
  }

  /* ================= walls / windows ================= */
  /**
   * axis 'x': wall runs along X at z = at. axis 'z': runs along Z at x = at.
   * out: +1 / -1, direction of the exterior face.
   */
  function wall({ axis, at, from, to, top, out, bands, openings = [], inner = M.interior }) {
    const piece = (parent, u0, u1, y0, y1, off, thick, mat) => {
      if (u1 - u0 < 0.01 || y1 - y0 < 0.01) return;
      return axis === 'x'
        ? BB(parent, u0, y0, at + off - thick / 2, u1, y1, at + off + thick / 2, mat)
        : BB(parent, at + off - thick / 2, y0, u0, at + off + thick / 2, y1, u1, mat);
    };
    const col = (u0, u1, y0, y1) => {
      if (u1 - u0 < 0.01) return;
      axis === 'x' ? solid(u0, y0, at - 0.18, u1, y1, at + 0.18)
                   : solid(at - 0.18, y0, u0, at + 0.18, y1, u1);
    };
    const layered = (u0, u1, y0, y1) => {
      for (const b of bands) {
        piece(stat, u0, u1, Math.max(y0, b[0]), Math.min(y1, b[1]), out * 0.09, 0.18, b[2]);
      }
      piece(stat, u0, u1, y0, Math.min(y1, CEIL), -out * 0.085, 0.17, inner);
    };

    let cur = from;
    for (const o of [...openings].sort((a, b) => a.u - b.u)) {
      const a = o.u - o.w / 2, b = o.u + o.w / 2;
      layered(cur, a, 0, top); col(cur, a, 0, top);
      layered(a, b, 0, o.y);
      layered(a, b, o.y + o.h, top);
      if (o.kind === 'window') { windowUnit(piece, o, out); col(a, b, 0, top); }
      else {
        col(a, b, o.y + o.h, top);
        // door casing
        piece(stat, a - 0.12, a, FLOOR, o.y + o.h + 0.12, out * 0.2, 0.08, M.frame);
        piece(stat, b, b + 0.12, FLOOR, o.y + o.h + 0.12, out * 0.2, 0.08, M.frame);
        piece(stat, a, b, o.y + o.h, o.y + o.h + 0.12, out * 0.2, 0.08, M.frame);
      }
      cur = b;
    }
    layered(cur, to, 0, top); col(cur, to, 0, top);
  }

  function windowUnit(piece, o, out) {
    const a = o.u - o.w / 2, b = o.u + o.w / 2, y0 = o.y, y1 = o.y + o.h;
    piece(stat, a, b, y0, y1, out * 0.02, 0.025, M.glass);
    const f = (u0, u1, v0, v1) => piece(stat, u0, u1, v0, v1, out * 0.07, 0.14, M.frame);
    f(a, a + 0.09, y0, y1); f(b - 0.09, b, y0, y1);
    f(a, b, y0, y0 + 0.09); f(a, b, y1 - 0.09, y1);
    f(a, b, y1 - 0.75, y1 - 0.69);                                 // transom
    const n = Math.max(1, Math.round(o.w / 1.3));
    for (let i = 1; i < n; i++) f(a + i * o.w / n - 0.03, a + i * o.w / n + 0.03, y0, y1);
    piece(stat, a - 0.1, b + 0.1, y0 - 0.1, y0, out * 0.2, 0.22, M.coping);     // sill
    piece(stat, a - 0.1, b + 0.1, y1, y1 + 0.14, out * 0.2, 0.14, M.coping);    // head
    piece(stat, a + 0.1, b - 0.1, y1 - 0.14, y1 - 0.11, out * 0.15, 0.03, M.neonPurple);
  }

  /* ================= doors ================= */
  const doorHit = new THREE.MeshBasicMaterial({ visible: false });
  function makeDoor({ name, x, z, axis = 'x', width, height = 2.8, type = 'swing', leaves = 2,
                      swing = 1, glass = true, mat = M.frame }) {
    const g = new THREE.Group();
    g.name = name;
    g.position.set(x, FLOOR, z);
    if (axis === 'z') g.rotation.y = Math.PI / 2;
    root.add(g);
    const parts = [];
    const lw = width / leaves;
    for (let i = 0; i < leaves; i++) {
      const side = leaves === 1 ? -1 : (i === 0 ? -1 : 1);
      const pivot = new THREE.Group();
      pivot.position.x = side * width / 2;
      g.add(pivot);
      const cx = -side * lw / 2, w = lw - 0.03;
      if (glass) {
        B(pivot, w - 0.16, height - 0.4, 0.025, M.glass, cx, height / 2 + 0.05, 0);
        for (const s of [-1, 1]) B(pivot, 0.09, height, 0.07, mat, cx + s * (w / 2 - 0.045), height / 2, 0);
        B(pivot, w, 0.28, 0.07, mat, cx, 0.14, 0);
        B(pivot, w, 0.12, 0.07, mat, cx, height - 0.06, 0);
      } else {
        R(pivot, w, height, 0.07, mat, cx, height / 2, 0, 0.02);
        for (const y of [0.7, 1.8]) B(pivot, w * 0.65, 0.7, 0.09, mat, cx, y, 0);
      }
      const hx = cx - side * (w / 2 - 0.18);
      for (const s of [-1, 1]) {
        C(pivot, 0.022, 0.022, 0.7, M.chrome, hx, 1.15, s * 0.09, 8);
        for (const y of [0.85, 1.45]) B(pivot, 0.03, 0.03, 0.08, M.chrome, hx, y, s * 0.05);
      }
      parts.push({ pivot, side, baseX: pivot.position.x });
    }
    // invisible interaction volume so an open door can still be targeted
    mesh(g, new THREE.BoxGeometry(width, height, 0.3), doorHit, 0, height / 2, 0).castShadow = false;

    const idx = axis === 'x'
      ? solid(x - width / 2, FLOOR, z - 0.15, x + width / 2, FLOOR + height, z + 0.15)
      : solid(x - 0.15, FLOOR, z - width / 2, x + 0.15, FLOOR + height, z + width / 2);

    const state = { t: 0, target: 0 };
    g.userData = {
      interactive: 'door', isOpen: false, colliderIndex: idx,
      toggle() { this.isOpen = !this.isOpen; state.target = this.isOpen ? 1 : 0; },
    };
    g.userData.update = dt => {
      if (state.t === state.target) return;
      state.t = THREE.MathUtils.clamp(state.t + Math.sign(state.target - state.t) * dt * 1.6, 0, 1);
      const e = state.t * state.t * (3 - 2 * state.t);
      for (const p of parts) {
        if (type === 'slide') {
          p.pivot.position.x = p.baseX + p.side * e * (lw - 0.12);
          p.pivot.position.z = 0.1 * Math.min(1, e * 4);
        } else p.pivot.rotation.y = p.side * swing * e * 1.6;
      }
      const solidNow = state.t < 0.6;
      if (solidNow !== enabled[idx]) { enabled[idx] = solidNow; refresh(idx); }
    };
    doors.push(g);
    return g;
  }

  function refresh(i) {
    if (enabled[i]) colliders[i].copy(localBoxes[i]).applyMatrix4(root.matrixWorld);
    else colliders[i].makeEmpty();
  }

  /* ================= pickable props ================= */
  function pickable(name, x, y, z, build, mass = 2) {
    const g = new THREE.Group();
    g.name = name; g.position.set(x, y, z);
    g.userData = { pickable: true, mass };
    build(g);
    root.add(g); pickables.push(g);
    return g;
  }
  const cone = (x, z, y = 0.02) => pickable('cone', x, y, z, g => {
    R(g, 0.42, 0.05, 0.42, M.rubber, 0, 0.025, 0, 0.02);
    C(g, 0.035, 0.16, 0.65, M.orange, 0, 0.375, 0);
    C(g, 0.085, 0.108, 0.12, M.white, 0, 0.38, 0);
  }, 1.5);
  const extinguisher = (x, z, y = FLOOR) => pickable('extinguisher', x, y, z, g => {
    C(g, 0.11, 0.11, 0.5, M.red, 0, 0.25, 0);
    S(g, 0.11, M.red, 0, 0.5, 0);
    C(g, 0.035, 0.035, 0.1, M.chrome, 0, 0.64, 0, 8);
    B(g, 0.18, 0.03, 0.05, M.black, 0.04, 0.7, 0);
  }, 6);
  const stool = (x, z) => pickable('stool', x, FLOOR, z, g => {
    C(g, 0.23, 0.23, 0.1, M.vinylRed, 0, 0.78, 0);
    C(g, 0.035, 0.035, 0.72, M.chrome, 0, 0.38, 0, 8);
    C(g, 0.22, 0.25, 0.04, M.chrome, 0, 0.02, 0);
  }, 5);
  const chair = (x, z, ry = 0, mat = M.teal) => pickable('chair', x, FLOOR, z, g => {
    R(g, 0.48, 0.08, 0.48, mat, 0, 0.46, 0, 0.035);
    R(g, 0.48, 0.5, 0.07, mat, 0, 0.78, -0.22, 0.03);
    for (const sx of [-1, 1]) for (const sz of [-1, 1])
      C(g, 0.022, 0.018, 0.44, M.chrome, sx * 0.2, 0.22, sz * 0.2, 8);
    g.rotation.y = ry;
  }, 4);
  const ball = (x, y, z, mat) => pickable('bowlingBall', x, y, z, g => {
    S(g, 0.11, mat, 0, 0.11, 0);
    for (const [a, b] of [[0, 0], [0.04, 0.015], [0.015, 0.045]]) S(g, 0.014, M.black, a, 0.215, b);
  }, 6);
  const cup = (x, y, z) => pickable('sodaCup', x, y, z, g => {
    C(g, 0.055, 0.04, 0.17, M.red, 0, 0.085, 0, 12);
    C(g, 0.006, 0.006, 0.14, M.white, 0.015, 0.22, 0, 6);
  }, 0.3);
  const crate = (x, y, z, s = 0.6) => pickable('crate', x, y, z, g => {
    R(g, s, s, s, M.walnut, 0, s / 2, 0, 0.02);
    for (const yy of [0.08, s - 0.08]) B(g, s + 0.03, 0.08, s + 0.03, M.approach, 0, yy, 0);
  }, 8);
  const barrel = (x, z, mat) => pickable('barrel', x, 0.02, z, g => {
    C(g, 0.3, 0.3, 0.9, mat, 0, 0.45, 0, 20);
    for (const y of [0.05, 0.3, 0.6, 0.85]) C(g, 0.315, 0.315, 0.035, M.steel, 0, y, 0, 20);
  }, 20);

  /* ================= SHELL ================= */
  function shell() {
    const bandsSide = (mid, up, top) => [[0, 0.65, M.stone], [0.65, 4.1, mid], [4.1, top, up]];

    // Left wing front
    wall({ axis: 'x', at: 11, from: -24, to: -13, top: 7.8, out: 1,
      bands: bandsSide(M.darkBrick, M.charcoal, 7.8),
      openings: [
        { u: -21, w: 3.8, y: 0.5, h: 3.1, kind: 'window' },
        { u: -16, w: 4.4, y: 0.5, h: 3.1, kind: 'window' }] });
    // Centre block front
    wall({ axis: 'x', at: 14, from: -13, to: 3, top: 10.2, out: 1,
      bands: [[0, 0.65, M.stone], [0.65, 4.1, M.navy], [4.1, 4.7, M.coping], [4.7, 10.2, M.crimson]],
      openings: [
        { u: -10.2, w: 4.4, y: 0.45, h: 3.25, kind: 'window' },
        { u: -5, w: 3.4, y: FLOOR, h: 3.0, kind: 'door' },
        { u: -0.4, w: 4.8, y: 0.45, h: 3.25, kind: 'window' }] });
    // Centre block returns
    for (const [x, out] of [[-13, -1], [3, 1]]) {
      wall({ axis: 'z', at: x, from: 11, to: 14, top: 10.2, out, bands: bandsSide(M.navy, M.charcoal, 10.2) });
    }
    // Right wing front
    wall({ axis: 'x', at: 11, from: 3, to: 24, top: 7.4, out: 1,
      bands: [[0, 0.65, M.stone], [0.65, 4.1, M.navy], [4.1, 7.4, M.blueGray]],
      openings: [
        { u: 7.6, w: 2.0, y: FLOOR, h: 2.8, kind: 'door' },
        { u: 10.2, w: 2.6, y: 0.5, h: 3.1, kind: 'window' },
        { u: 12.8, w: 2.2, y: 0.5, h: 3.1, kind: 'window' },
        { u: 15.35, w: 1.8, y: FLOOR, h: 2.8, kind: 'door' },
        { u: 18.4, w: 3.4, y: 0.5, h: 3.1, kind: 'window' }] });
    // Sides
    wall({ axis: 'z', at: -24, from: -14, to: 11, top: 7.8, out: -1,
      bands: bandsSide(M.darkBrick, M.charcoal, 7.8),
      openings: [7, 2, -3].map(u => ({ u, w: 2.6, y: 1.0, h: 2.5, kind: 'window' })) });
    wall({ axis: 'z', at: 24, from: -14, to: 11, top: 7.4, out: 1,
      bands: bandsSide(M.tanBrick, M.tanBrick, 7.4) });
    // Back (to roof level) + parapets with a gap for the roof stair
    wall({ axis: 'x', at: -14, from: -24, to: 24, top: ROOF, out: -1,
      bands: [[0, 0.65, M.stone], [0.65, ROOF, M.tanBrick]],
      openings: [{ u: 1.5, w: 1.2, y: FLOOR, h: 2.4, kind: 'door' }] });
    for (const [a, b, top, mat] of [[-24, -13, 7.8, M.charcoal], [-13, 9.2, 7.2, M.tanBrick], [10.7, 24, 7.2, M.tanBrick]]) {
      BB(stat, a, ROOF, -14.18, b, top, -14, mat);
      BB(stat, a - 0.05, top, -14.28, b + 0.05, top + 0.12, -13.9, M.coping);
      solid(a, ROOF, -14.2, b, top + 0.12, -13.95);
    }

    // Raised screen behind the big sign
    for (const [x0, z0, x1, z1] of [[-13.18, 5, -13, 11], [3, 5, 3.18, 11], [-13, 5, 3, 5.18]]) {
      BB(stat, x0, ROOF, z0, x1, 10.2, z1, M.charcoal);
      BB(stat, x0 - 0.08, 10.2, z0 - 0.08, x1 + 0.08, 10.34, z1 + 0.08, M.coping);
      solid(x0, ROOF, z0, x1, 10.34, z1);
    }

    // Copings / cornices
    const cap = (x0, z0, x1, z1, y) => {
      BB(stat, x0, y, z0, x1, y + 0.16, z1, M.coping);
      BB(stat, x0 + 0.06, y - 0.22, z0 + 0.06, x1 - 0.06, y, z1 - 0.06, M.frame);
    };
    cap(-24.3, 10.85, -13, 11.32, 7.8);
    cap(-13.3, 13.85, 3.3, 14.32, 10.2);
    cap(-13.3, 11, -12.85, 13.85, 10.2); cap(2.85, 11, 3.3, 13.85, 10.2);
    cap(3.3, 10.85, 24.3, 11.32, 7.4);
    cap(-24.3, -14, -23.85, 10.85, 7.8); cap(23.85, -14, 24.3, 10.85, 7.4);

    // Floors
    floor(-24, -14, -13, 11, FLOOR, M.carpet);
    floor(-13, -14, 7, 11, FLOOR, M.lobbyFloor);
    floor(-13, 11, 3, 14, FLOOR, M.lobbyFloor);
    floor(7, -14, 24, 11, FLOOR, M.laneFloor);
    // Roof slab (walkable) and ceiling
    floor(-23.9, -14, 23.9, 11, ROOF, M.roof, 0.28);
    floor(-13, 11, 3, 14, ROOF, M.roof, 0.28);
    BB(stat, -23.8, CEIL - 0.02, -13.8, 23.8, CEIL, 10.8, M.ceiling);
    BB(stat, -12.8, CEIL - 0.02, 10.8, 2.8, CEIL, 13.8, M.ceiling);
    // Wing divider above roof
    BB(stat, -13.1, ROOF, -14, -12.9, 6.8, 5, M.coping);
    solid(-13.1, ROOF, -14, -12.9, 6.8, 5);
  }

  /* ================= FACADE DRESSING ================= */
  const chase = [];
  function facade() {
    // Pilasters with neon reveals
    for (const [x, z, h] of [[-23.85, 11.25, 7.8], [-18.65, 11.25, 7.8], [-13.35, 11.25, 7.8],
      [-12.75, 14.25, 10.2], [-7.35, 14.25, 4.1], [-3.0, 14.25, 4.1], [2.7, 14.25, 10.2],
      [20.4, 11.25, 7.4], [23.85, 11.25, 7.4]]) {
      R(stat, 0.42, h, 0.22, M.charcoal, x, h / 2, z, 0.05);
      R(stat, 0.55, 0.7, 0.3, M.stone, x, 0.35, z, 0.04);
      B(stat, 0.05, h - 1.2, 0.03, x > 0 ? M.neonCyan : M.neonPink, x, h / 2 + 0.2, z + 0.13);
      solidAt(x, z, 0.55, 0.3, h, 0);
    }
    // Canopies
    const canopy = (x0, x1, z0, depth, y) => {
      BB(stat, x0, y, z0, x1, y + 0.22, z0 + depth, M.frame);
      BB(stat, x0, y + 0.22, z0, x1, y + 0.27, z0 + depth + 0.04, M.coping);
      BB(stat, x0 + 0.1, y + 0.07, z0 + depth, x1 - 0.1, y + 0.13, z0 + depth + 0.04, M.neonPink);
      for (let x = x0 + 0.8; x < x1; x += 2.2) B(stat, 0.5, 0.03, 0.2, M.lampGlow, x, y - 0.015, z0 + depth * 0.6);
    };
    canopy(-23.5, -13.5, 11.18, 1.1, 3.95);
    canopy(-8.2, -1.8, 14.18, 2.2, 3.85);
    canopy(6.2, 20.2, 11.18, 1.1, 3.95);
    for (const x of [-7.9, -2.1]) {
      C(stat, 0.09, 0.09, 3.85, M.chrome, x, 1.92, 16.15);
      C(stat, 0.16, 0.18, 0.25, M.stone, x, 0.27, 16.15);
      solidAt(x, 16.15, 0.25, 0.25, 3.8, 0);
    }
    // Entrance header + mat
    const open = graphicMaterial(512, 96, (c, W, H) => {
      c.fillStyle = '#0c0820'; c.fillRect(0, 0, W, H);
      neonText(c, 'ENTRANCE • OPEN LATE', W / 2, H / 2, W * 0.92, 54, '#22d3ee');
    });
    P(stat, 3.3, 0.55, open, -5, 3.5, 14.2);
    B(stat, 3, 0.02, 1.2, M.rubber, -5, FLOOR + 0.012, 15);

    // Big sign and secondary sign (boxed cabinets)
    R(stat, 10.7, 4.7, 0.3, M.frame, -6.4, 7.35, 14.3, 0.1);
    P(stat, 10.4, 4.4, signMaterial(1536, 650), -6.4, 7.35, 14.46);
    R(stat, 5.8, 2.6, 0.25, M.frame, -16.5, 5.9, 11.28, 0.08);
    P(stat, 5.6, 2.4, signMaterial(1024, 439), -16.5, 5.9, 11.42);

    // Logo discs
    const logo = logoMaterial();
    for (const [x, y, z, r] of [[-21.7, 5.9, 11.18, 1.4], [0.8, 7.35, 14.18, 1.45]]) {
      C(stat, r + 0.1, r + 0.1, 0.22, M.frame, x, y, z + 0.11, 40).rotation.x = Math.PI / 2;
      mesh(stat, new THREE.CircleGeometry(r, 48), logo, x, y, z + 0.235);
      mesh(stat, new THREE.TorusGeometry(r + 0.06, 0.04, 8, 64), M.neonCyan, x, y, z + 0.25);
    }
    // Right wing strip sign + mural
    const strip = graphicMaterial(1536, 160, (c, W, H) => {
      c.fillStyle = '#17112f'; c.fillRect(0, 0, W, H);
      neonText(c, 'LANES  ★  GAMES  ★  EATS  ★  PARTIES', W / 2, H / 2, W * 0.94, 84, '#a855f7');
    });
    R(stat, 11.2, 1.25, 0.18, M.frame, 13.4, 5.5, 11.26, 0.05);
    P(stat, 11, 1.1, strip, 13.4, 5.5, 11.36);
    R(stat, 3.0, 4.9, 0.14, M.frame, 22.1, 3.9, 11.25, 0.05);
    P(stat, 2.8, 4.7, muralMaterial(), 22.1, 3.9, 11.33);
    // Posters beside doors
    ['COSMIC BOWL', 'PRIZE ZONE'].forEach((t, i) => {
      const m = screenMaterial(70 + i, t);
      B(stat, 0.66, 1.06, 0.06, M.frame, [-7.8, 5.0][1 - i] ?? 0, 1.9, i ? -0 : 0).visible = false;
      const x = i === 0 ? -18.65 : 20.4;
      P(stat, 0.38, 1.1, m, x, 2.2, 11.38);
    });

    /* --- Retro striped pylon --- */
    const tx = 4.5, tz = 12.8;
    R(stat, 2.6, 12.4, 2.8, M.crimson, tx, 6.2, tz, 0.18);
    R(stat, 2.9, 0.8, 3.1, M.stone, tx, 0.4, tz, 0.08);
    const arch = (r, depth, mat, z) => {
      const s = new THREE.Shape();
      s.moveTo(-r, 0); s.absarc(0, 0, r, Math.PI, 0, true); s.lineTo(-r, 0);
      const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelSize: 0.05, bevelThickness: 0.05, curveSegments: 32 });
      mesh(stat, g, mat, tx, 12.4, z);
    };
    arch(1.45, 3.0, M.yellow, tz - 1.5);
    arch(1.1, 0.12, M.orange, tz + 1.52);
    arch(0.72, 0.12, M.red, tz + 1.62);
    [[-0.98, M.yellow], [-0.55, M.orange], [0.55, M.orange], [0.98, M.yellow]].forEach(([dx, mat]) =>
      B(stat, 0.26, 11.4, 0.1, mat, tx + dx, 6.55, tz + 1.44));
    for (const dx of [-1.2, -0.76, 0.76, 1.2]) B(stat, 0.06, 11.4, 0.08, M.neonPink, tx + dx, 6.55, tz + 1.47);
    const vert = graphicMaterial(160, 1024, (c, W, H) => {
      c.fillStyle = '#1b0d33'; c.fillRect(0, 0, W, H);
      [...'BOWL'].forEach((ch, i) => neonText(c, ch, W / 2, 140 + i * 248, W * 0.8, 150, '#ff2d55'));
    });
    R(stat, 0.82, 6.0, 0.2, M.frame, tx, 7.8, tz + 1.5, 0.05);
    P(stat, 0.72, 5.9, vert, tx, 7.8, tz + 1.61);
    for (let i = 0; i <= 14; i++) {
      const a = Math.PI * i / 14;
      const mat = M.neonYellow.clone();
      S(root, 0.085, mat, tx + Math.cos(a) * 1.3, 12.4 + Math.sin(a) * 1.3, tz + 1.62);
      chase.push(mat);
    }
    C(stat, 0.05, 0.05, 0.9, M.chrome, tx, 14.2, tz);
    S(stat, 0.16, M.beacon, tx, 14.75, tz);
    solid(tx - 1.45, 0, 11.18, tx + 1.45, 13.8, tz + 1.55);

    // Side-wall neon band, rear conduit, downpipes
    for (const x of [-24.22, 24.22]) B(stat, 0.05, 0.07, 24.6, M.neonPurple, x, 4.15, -1.5);
    for (const x of [-23.4, -12, 13, 23.4]) {
      C(stat, 0.08, 0.08, 6.6, M.steel, x, 3.4, -14.3, 10);
      B(stat, 0.3, 0.25, 0.25, M.steel, x, 6.75, -14.3);
      for (const y of [1, 3.2, 5.4]) B(stat, 0.22, 0.06, 0.1, M.frame, x, y, -14.23);
    }
    // Utility meters, electrical cabinet, louvres
    for (let i = 0; i < 3; i++) {
      R(stat, 0.5, 0.7, 0.2, M.hvac, -8 + i * 0.65, 1.4, -14.3);
      C(stat, 0.13, 0.13, 0.08, M.glass, -8 + i * 0.65, 1.55, -14.43).rotation.x = Math.PI / 2;
    }
    for (const x of [-19, -16, 18]) for (let i = 0; i < 6; i++)
      B(stat, 1.4, 0.07, 0.12, M.steel, x, 4.3 + i * 0.14, -14.23);
    // Wall packs + security cameras
    for (const [x, z] of [[-15, -14.3], [1.5, -14.3], [6, -14.3], [20, -14.3]]) {
      R(stat, 0.4, 0.22, 0.22, M.frame, x, 3.5, z);
      B(stat, 0.32, 0.04, 0.16, M.lampGlow, x, 3.38, z);
    }
    for (const [x, z] of [[-23.9, 11.45], [23.9, 11.45], [2.6, 14.45]]) {
      B(stat, 0.08, 0.08, 0.35, M.white, x, 4.6, z);
      R(stat, 0.18, 0.16, 0.32, M.white, x, 4.5, z + 0.25);
      C(stat, 0.05, 0.05, 0.03, M.black, x, 4.5, z + 0.42).rotation.x = Math.PI / 2;
    }
  }

  /* ================= ROOF EQUIPMENT + STAIR ================= */
  const fans = [];
  function roof() {
    const hvac = (x, z, w, d) => {
      B(stat, w + 0.3, 0.18, d + 0.3, M.steel, x, ROOF + 0.09, z);
      R(stat, w, 1.2, d, M.hvac, x, ROOF + 0.78, z, 0.08);
      for (let i = 0; i < 7; i++) B(stat, w * 0.6, 0.05, 0.04, M.black, x, ROOF + 0.4 + i * 0.11, z + d / 2 + 0.01);
      for (const dx of w > 2.5 ? [-w / 4, w / 4] : [0]) {
        C(stat, 0.55, 0.55, 0.12, M.steel, x + dx, ROOF + 1.44, z, 24);
        C(stat, 0.48, 0.48, 0.02, M.black, x + dx, ROOF + 1.505, z, 24);
        const fan = new THREE.Group();
        fan.position.set(x + dx, ROOF + 1.53, z);
        for (let k = 0; k < 4; k++) B(fan, 0.85, 0.015, 0.13, M.coping, 0, 0, 0, k * Math.PI / 4);
        root.add(fan); fans.push(fan);
      }
      solidAt(x, z, w, d, 1.5, ROOF);
    };
    hvac(-19, -6, 3.2, 2); hvac(-19, 3, 2, 2); hvac(-6, -5, 4, 2.4);
    hvac(8, -3, 3.2, 2); hvac(16, -7, 3.2, 2); hvac(18, 4, 2, 1.8);
    // Ducts
    B(stat, 6, 0.6, 0.8, M.hvac, -1, ROOF + 0.55, -5);
    B(stat, 0.8, 0.6, 4, M.hvac, 1.6, ROOF + 0.55, -3);
    solid(-4, ROOF, -5.4, 2, ROOF + 0.9, -4.6); solid(1.2, ROOF, -4.6, 2, ROOF + 0.9, -1);
    // Vent stacks, hatch, dish
    for (const [x, z] of [[-10, -11], [-8, -11], [-2, -9], [12, 1], [21, -11], [-22, -11]]) {
      C(stat, 0.16, 0.16, 0.8, M.steel, x, ROOF + 0.4, z, 12);
      C(stat, 0.3, 0.24, 0.14, M.coping, x, ROOF + 0.86, z, 12);
    }
    R(stat, 1.4, 0.35, 1.4, M.hvac, -15.5, ROOF + 0.18, -10);
    C(stat, 0.05, 0.05, 1.2, M.steel, 21, ROOF + 0.6, 7, 8);
    const dish = mesh(stat, new THREE.SphereGeometry(0.65, 24, 8, 0, Math.PI * 2, 0, 0.8), M.white, 21, ROOF + 1.7, 7);
    dish.rotation.x = 2.4;

    /* Rear steel stair: 31 risers from ground to roof */
    for (let i = 0; i < 31; i++) {
      const x1 = 20 - i * 0.3, x0 = x1 - 0.3, top = (i + 1) * 0.2;
      floor(x0, -15.85, x1 + 0.02, -14.2, top, M.steel, 0.2);
      B(stat, 0.04, 0.02, 1.6, M.yellow, x1 - 0.02, top + 0.005, -15.02);
      if (i % 3 === 0) C(stat, 0.025, 0.025, 1.05, M.yellow, x0 + 0.15, top + 0.52, -15.82, 8);
      solid(x0, top - 0.2, -15.95, x1, top + 1.05, -15.85);
    }
    const rail = B(stat, Math.hypot(9.3, 6.2), 0.06, 0.06, M.yellow, 15.35, 4.2, -15.82);
    rail.rotation.z = -Math.atan2(6.2, 9.3);
    floor(9.2, -15.85, 10.72, -13.95, ROOF + 0.001, M.steel, 0.12);
    BB(stat, 9.2, ROOF + 1.0, -15.88, 10.7, ROOF + 1.06, -15.82, M.yellow);
    BB(stat, 9.2, ROOF + 1.0, -15.85, 9.26, ROOF + 1.06, -14.2, M.yellow);
    for (const [x, z] of [[9.23, -15.82], [10.6, -15.82], [9.23, -14.3]]) {
      C(stat, 0.03, 0.03, 1.05, M.yellow, x, ROOF + 0.52, z, 8);
      C(stat, 0.07, 0.07, ROOF, M.steel, x, ROOF / 2, z, 10);
    }
    solid(9.2, ROOF, -15.95, 10.7, ROOF + 1.1, -15.85);
    solid(9.1, ROOF, -15.95, 9.2, ROOF + 1.1, -14.2);
    crate(-3, ROOF, 1); crate(-2.2, ROOF, 1.2, 0.45);
    pickable('toolbox', 7, ROOF, -0.8, g => {
      R(g, 0.5, 0.22, 0.24, M.red, 0, 0.11, 0, 0.02);
      B(g, 0.3, 0.04, 0.04, M.black, 0, 0.27, 0);
    }, 4);
  }

  /* ================= BOWLING LANES ================= */
  function lanes() {
    const lane = laneMaterial();
    const pinProfile = [[0, 0], [0.032, 0], [0.048, 0.04], [0.061, 0.12], [0.045, 0.2], [0.024, 0.255],
      [0.025, 0.29], [0.033, 0.33], [0.024, 0.37], [0, 0.381]].map(([x, y]) => new THREE.Vector2(x, y));
    const pins = new THREE.InstancedMesh(new THREE.LatheGeometry(pinProfile, 20), M.porcelain, 80);
    const bands = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.027, 0.029, 0.022, 16, 1, true), M.red, 80);
    const dummy = new THREE.Object3D();
    let n = 0;
    const balls = [M.red, M.blue, M.purple, M.teal, M.black, M.orange];
    const centres = [9.5, 13.4, 17.3, 21.2];

    centres.forEach((cx, pair) => {
      for (const side of [-1, 1]) {
        const x = cx + side * 0.95;
        const lm = mesh(stat, new THREE.PlaneGeometry(1.05, 16), lane, x, FLOOR + 0.035, -4);
        lm.rotation.x = -Math.PI / 2; lm.castShadow = false;
        for (const g of [-1, 1]) {
          B(stat, 0.23, 0.01, 16, M.black, x + g * 0.645, FLOOR + 0.006, -4);
          B(stat, 0.025, 0.06, 16, M.chrome, x + g * 0.772, FLOOR + 0.03, -4);
        }
        B(stat, 1.55, 0.012, 0.05, M.black, x, FLOOR + 0.04, 4.02);
        // pin deck
        for (let row = 0; row < 4; row++) for (let i = 0; i <= row; i++) {
          dummy.position.set(x + (i - row / 2) * 0.3, FLOOR + 0.037, -10.9 - row * 0.264);
          dummy.updateMatrix(); pins.setMatrixAt(n, dummy.matrix);
          dummy.position.y += 0.27; dummy.updateMatrix(); bands.setMatrixAt(n, dummy.matrix);
          n++;
        }
        B(stat, 1.5, 0.05, 0.06, M.neonCyan, x, 1.05, -11.55);
        B(stat, 1.5, 0.9, 0.1, M.black, x, 0.65, -12.6);
        const num = pair * 2 + (side > 0 ? 2 : 1);
        P(stat, 0.45, 0.45, screenMaterial(100 + num, String(num)), x, 1.4, -11.52);
      }
      // approach
      floor(cx - 1.8, 4.04, cx + 1.8, 7.2, FLOOR + 0.035, M.approach, 0.03);
      // divider / return track
      R(stat, 0.32, 0.14, 15.5, M.frame, cx, FLOOR + 0.07, -3.75, 0.05);
      B(stat, 0.04, 0.02, 15.5, pair % 2 ? M.neonPink : M.neonPurple, cx, FLOOR + 0.15, -3.75);
      // ball return hood and rack
      R(stat, 0.55, 0.65, 1.0, M.navy, cx, 0.5, 5.2, 0.22);
      B(stat, 0.3, 0.2, 0.02, M.black, cx, 0.5, 5.71);
      for (const dx of [-0.17, 0.17]) C(stat, 0.025, 0.025, 1.7, M.chrome, cx + dx, 0.55, 6.6, 8).rotation.x = Math.PI / 2;
      for (const z of [5.9, 7.35]) B(stat, 0.42, 0.4, 0.07, M.frame, cx, 0.35, z);
      for (let k = 0; k < 5; k++) ball(cx, 0.545, 6.1 + k * 0.245, balls[(pair + k) % 6]);
      solid(cx - 0.3, FLOOR, 4.7, cx + 0.3, 1.0, 7.4);
      // seating: curved-back bench + table + scoring console
      R(stat, 2.3, 0.45, 0.7, M.vinylRed, cx, 0.4, 9.7, 0.14);
      R(stat, 2.3, 0.75, 0.22, M.vinylRed, cx, 0.9, 10.05, 0.1);
      for (const s of [-1, 1]) {
        R(stat, 0.55, 0.45, 1.3, M.vinylRed, cx + s * 1.4, 0.4, 9.2, 0.14);
        R(stat, 0.2, 0.75, 1.3, M.purple, cx + s * 1.66, 0.75, 9.2, 0.09);
        solidAt(cx + s * 1.45, 9.2, 0.65, 1.3, 1.0);
      }
      solidAt(cx, 9.8, 2.3, 0.8, 1.1);
      C(stat, 0.45, 0.45, 0.05, M.walnut, cx, 0.82, 8.7, 28);
      C(stat, 0.05, 0.05, 0.65, M.chrome, cx, 0.48, 8.7, 8);
      solidAt(cx, 8.7, 0.7, 0.7, 0.75);
      cup(cx - 0.2, 0.845, 8.6); cup(cx + 0.18, 0.845, 8.85);
      R(stat, 0.5, 0.9, 0.4, M.frame, cx, 0.6, 7.9, 0.08);
      const con = P(stat, 0.44, 0.3, screenMaterial(120 + pair, 'SCORE'), cx, 1.1, 8.05);
      con.rotation.x = -0.6;
      // overhead monitors
      C(stat, 0.03, 0.03, 2, M.steel, cx, 4.9, 4.4, 8);
      for (const s of [-1, 1]) {
        R(stat, 1.55, 0.95, 0.12, M.black, cx + s * 0.82, 3.55, 4.4);
        P(stat, 1.45, 0.85, screenMaterial(140 + pair * 2 + s, s < 0 ? 'STRIKE!' : 'SPARE!'), cx + s * 0.82, 3.55, 4.47);
      }
    });
    pins.instanceMatrix.needsUpdate = bands.instanceMatrix.needsUpdate = true;
    pins.castShadow = true;
    root.add(pins, bands);

    // Masking wall with cosmic mural
    const mask = graphicMaterial(2048, 256, (c, W, H) => {
      const g = c.createLinearGradient(0, 0, W, 0);
      ['#1e1b4b', '#7e22ce', '#db2777', '#0e7490', '#1e1b4b'].forEach((s, i) => g.addColorStop(i / 4, s));
      c.fillStyle = g; c.fillRect(0, 0, W, H);
      for (let i = 0; i < 8; i++) { drawPin(c, 100 + i * 265, 128, 190); drawBall(c, 215 + i * 265, 150, 55, '#2563eb'); }
      neonText(c, 'COSMIC BOWL', W / 2, H / 2, 900, 130, '#22d3ee');
    }, 0.6);
    BB(stat, 7.4, 1.25, -11.75, 23.8, 3.0, -11.6, M.black);
    P(stat, 16.2, 1.65, mask, 15.6, 2.12, -11.59);
    BB(stat, 7.4, 3.0, -11.75, 23.8, CEIL, -11.6, M.interior);
    solid(7.4, FLOOR, -11.4, 23.8, CEIL, -10.6);
    // Half-height divider to lobby
    BB(stat, 7.0, FLOOR, -11.7, 7.25, 1.15, 4, M.navy);
    BB(stat, 6.95, 1.15, -11.7, 7.3, 1.23, 4, M.walnut);
    B(stat, 0.03, 0.05, 15.7, M.neonCyan, 6.98, 0.4, -3.85);
    solid(7.0, FLOOR, -11.7, 7.25, 1.23, 4);
    // House-ball racks along the front windows
    for (const x of [11.45, 19.25]) {
      for (const y of [0.45, 0.95]) B(stat, 1.0, 0.05, 0.3, M.chrome, x, y, 10.45);
      for (const dx of [-0.5, 0.5]) B(stat, 0.05, 0.9, 0.3, M.frame, x + dx, 0.6, 10.45);
      for (let k = 0; k < 4; k++) for (const y of [0.475, 0.975]) ball(x - 0.36 + k * 0.24, y, 10.45, balls[(k + (y > 0.6)) % 6]);
      solidAt(x, 10.45, 1.05, 0.35, 1.1);
    }
  }

  /* ================= ARCADE ================= */
  function arcade() {
    const titles = ['GALAXY', 'TURBO', 'NINJA', 'PIXEL', 'ZOMBIE', 'HOOPS', 'RACER', 'BLASTER'];
    const screens = titles.map((t, i) => screenMaterial(200 + i, t));
    const sides = [M.purple, M.blue, M.red, M.teal];

    const cabinet = (x, z, ry, i) => {
      const g = new THREE.Group(); g.position.set(x, FLOOR, z); g.rotation.y = ry; stat.add(g);
      const side = sides[i % 4];
      for (const s of [-1, 1]) {
        R(g, 0.07, 1.85, 0.75, side, s * 0.4, 0.925, 0, 0.025);
        B(g, 0.015, 1.7, 0.03, M.neonPink, s * 0.4, 0.95, 0.385);
      }
      R(g, 0.74, 1.0, 0.65, M.black, 0, 0.5, -0.03, 0.03);
      B(g, 0.74, 0.85, 0.3, M.black, 0, 1.38, -0.2);
      P(g, 0.66, 0.56, screens[i % 8], 0, 1.39, -0.03).rotation.x = -0.14;
      R(g, 0.74, 0.1, 0.34, M.frame, 0, 1.01, 0.24, 0.03).rotation.x = 0.16;
      C(g, 0.012, 0.012, 0.1, M.chrome, -0.17, 1.11, 0.25, 8);
      S(g, 0.035, M.red, -0.17, 1.17, 0.25);
      [M.neonYellow, M.neonCyan, M.neonPink].forEach((m, k) => C(g, 0.028, 0.028, 0.035, m, 0.05 + k * 0.1, 1.07, 0.27, 10));
      P(g, 0.72, 0.2, screens[(i + 3) % 8], 0, 1.93, 0.14);
      B(g, 0.8, 0.24, 0.3, M.black, 0, 1.93, -0.02);
      B(g, 0.18, 0.24, 0.02, M.steel, 0, 0.55, 0.31);
      const turned = Math.abs(Math.sin(ry)) > 0.5;
      solidAt(x, z, turned ? 0.8 : 0.9, turned ? 0.9 : 0.8, 2.05);
    };
    for (let i = 0; i < 12; i++) cabinet(-23.35, -7.5 + i * 1.25, Math.PI / 2, i);
    for (let i = 0; i < 6; i++) {
      cabinet(-19.45, -5 + i * 0.95, -Math.PI / 2, i + 2);
      cabinet(-18.55, -5 + i * 0.95, Math.PI / 2, i + 5);
      if (i % 2 === 0) { stool(-20.45, -5 + i * 0.95); stool(-17.55, -5 + i * 0.95); }
    }
    // Claw machines
    const plush = [M.yellow, M.neonPink, M.teal, M.orange, M.purple];
    for (let k = 0; k < 3; k++) {
      const x = -15.6 + k * 0.0, z = -3 + k * 1.3;
      R(stat, 1.1, 0.85, 1.1, sides[k], x, 0.575, z, 0.05);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) B(stat, 0.06, 1.15, 0.06, M.chrome, x + sx * 0.5, 1.57, z + sz * 0.5);
      for (const s of [-1, 1]) {
        B(stat, 0.98, 1.1, 0.01, M.glass, x, 1.55, z + s * 0.52);
        B(stat, 0.01, 1.1, 0.98, M.glass, x + s * 0.52, 1.55, z);
      }
      R(stat, 1.14, 0.3, 1.14, sides[k], x, 2.3, z, 0.05);
      B(stat, 1.0, 0.05, 1.0, M.neonCyan, x, 2.12, z);
      for (let i = 0; i < 22; i++) S(stat, 0.1 + rand() * 0.04, plush[i % 5], x + (rand() - 0.5) * 0.75, 1.08 + rand() * 0.18, z + (rand() - 0.5) * 0.75);
      C(stat, 0.01, 0.01, 0.45, M.chrome, x, 1.9, z, 6);
      for (let j = 0; j < 3; j++) B(stat, 0.02, 0.2, 0.02, M.chrome, x + Math.cos(j * 2.1) * 0.06, 1.6, z + Math.sin(j * 2.1) * 0.06);
      solidAt(x, z, 1.15, 1.15, 2.3);
    }
    // Air hockey
    for (const z of [3.5, 6.8]) {
      const x = -17;
      R(stat, 2.4, 0.28, 1.3, M.blue, x, 0.85, z, 0.1);
      B(stat, 2.15, 0.02, 1.05, M.porcelain, x, 0.995, z);
      B(stat, 0.03, 0.022, 1.05, M.red, x, 0.997, z);
      for (const s of [-1, 1]) {
        B(stat, 2.3, 0.07, 0.07, M.chrome, x, 1.02, z + s * 0.57);
        B(stat, 0.07, 0.07, 1.2, M.chrome, x + s * 1.12, 1.02, z);
        for (const t of [-1, 1]) B(stat, 0.14, 0.6, 0.14, M.frame, x + s * 0.95, 0.45, z + t * 0.45);
        pickable('mallet', x + s * 0.8, 1.005, z, g => {
          C(g, 0.07, 0.07, 0.03, s < 0 ? M.red : M.blue, 0, 0.015, 0);
          C(g, 0.025, 0.03, 0.08, M.black, 0, 0.07, 0, 10);
        }, 0.3);
      }
      C(stat, 0.045, 0.045, 0.015, M.neonYellow, x + 0.2, 1.012, z + 0.15);
      solidAt(x, z, 2.4, 1.3, 0.9);
    }
    // Skee-ball along the back wall
    for (let k = 0; k < 4; k++) {
      const x = -22.6 + k * 1.15;
      R(stat, 0.95, 0.7, 2.6, M.walnut, x, 0.5, -11.6, 0.04);
      B(stat, 0.7, 0.03, 1.9, M.maple, x, 0.87, -11.3);
      const ramp = B(stat, 0.7, 0.04, 0.9, M.maple, x, 1.12, -12.5); ramp.rotation.x = 0.6;
      R(stat, 0.95, 1.4, 0.3, M.navy, x, 1.65, -13.2, 0.06);
      [0.34, 0.22, 0.1].forEach((r, i) => mesh(stat, new THREE.TorusGeometry(r, 0.025, 8, 32), [M.neonCyan, M.neonYellow, M.neonPink][i], x, 1.55, -13.03));
      P(stat, 0.8, 0.25, screenMaterial(260 + k, 'SKEE'), x, 2.2, -13.04);
      for (let j = 0; j < 3; j++) pickable('skeeBall', x - 0.2 + j * 0.2, 0.85, -10.5, g => S(g, 0.065, M.walnut, 0, 0.065, 0), 0.4);
      solid(x - 0.5, FLOOR, -13.4, x + 0.5, 2.4, -10.3);
    }
    // Racing cockpits by the front windows
    for (const x of [-22, -20.6, -15.2]) {
      R(stat, 0.9, 0.2, 1.8, M.frame, x, 0.25, 8.8, 0.06);
      R(stat, 0.55, 0.15, 0.55, M.red, x, 0.65, 8.3, 0.06);
      R(stat, 0.55, 0.9, 0.16, M.red, x, 1.1, 8.0, 0.08);
      R(stat, 0.85, 1.25, 0.4, M.black, x, 0.98, 9.55, 0.08);
      P(stat, 0.75, 0.5, screens[6], x, 1.32, 9.34, Math.PI);
      mesh(stat, new THREE.TorusGeometry(0.17, 0.028, 8, 24), M.rubber, x, 1.0, 9.15);
      solidAt(x, 8.8, 0.95, 1.9, 1.5);
    }
    // Prize counter + wall shelves
    R(stat, 0.8, 1.0, 4, M.walnut, -14.9, 0.65, -9.5, 0.05);
    B(stat, 0.82, 0.04, 4.02, M.glass, -14.9, 1.19, -9.5);
    B(stat, 0.02, 0.06, 3.9, M.neonPink, -15.31, 0.9, -9.5);
    solid(-15.3, FLOOR, -11.5, -14.5, 1.2, -7.5);
    for (const y of [1.0, 1.7, 2.4]) {
      BB(stat, -13.55, y, -11.8, -13.05, y + 0.05, -7.2, M.white);
      for (let i = 0; i < 9; i++) pickable('plushPrize', -13.3, y + 0.05, -11.5 + i * 0.5, g => {
        const m = plush[(i + (y * 3 | 0)) % 5];
        S(g, 0.13, m, 0, 0.13, 0); S(g, 0.09, m, 0, 0.31, 0);
        for (const s of [-1, 1]) { S(g, 0.035, m, 0, 0.4, s * 0.065); S(g, 0.014, M.black, -0.08, 0.33, s * 0.035); }
      }, 0.4);
    }
    // Arch wall between arcade and lobby
    wall({ axis: 'z', at: -13, from: -13.8, to: -6, top: CEIL, out: 1, bands: [[0, CEIL, M.interior]] });
    BB(stat, -13.15, 3.6, -6, -12.85, CEIL, 10.8, M.interior);
    B(stat, 0.05, 0.08, 16.8, M.neonCyan, -12.82, 3.65, 2.4);
    for (const z of [-6, 2, 10]) { C(stat, 0.2, 0.2, CEIL, M.chrome, -13, CEIL / 2, z, 20); solidAt(-13, z, 0.4, 0.4, CEIL); }
  }

  /* ================= LOBBY, SNACK BAR, ROOMS ================= */
  function lobby() {
    // Shoe rental / front desk
    R(stat, 5, 1.05, 0.8, M.walnut, 2.6, 0.68, 4.5, 0.06);
    R(stat, 5.2, 0.08, 0.95, M.porcelain, 2.6, 1.24, 4.5, 0.03);
    B(stat, 4.8, 0.07, 0.03, M.neonPink, 2.6, 0.5, 4.91);
    solid(0.1, FLOOR, 4.1, 5.1, 1.3, 4.9);
    for (const x of [1.2, 3.8]) {
      B(stat, 0.55, 0.36, 0.05, M.black, x, 1.55, 4.4);
      P(stat, 0.5, 0.3, screenMaterial(300 + x * 10 | 0, 'DESK'), x, 1.55, 4.37, Math.PI);
    }
    BB(stat, 0.2, FLOOR, 1.7, 5.0, 2.7, 1.8, M.navy);
    for (let r = 0; r <= 5; r++) BB(stat, 0.2, 0.3 + r * 0.45, 1.8, 5.0, 0.33 + r * 0.45, 2.2, M.walnut);
    for (let c = 0; c <= 12; c++) BB(stat, 0.2 + c * 0.4 - 0.012, 0.3, 1.8, 0.2 + c * 0.4 + 0.012, 2.58, 2.2, M.walnut);
    for (let r = 0; r < 5; r++) for (let c = 0; c < 12; c++) {
      const x = 0.4 + c * 0.4, y = 0.33 + r * 0.45, mat = [M.red, M.blue, M.black][(r + c) % 3];
      const build = p => {
        for (const s of [-1, 1]) {
          R(p, 0.12, 0.09, 0.28, mat, s * 0.075, 0.055, 0, 0.04);
          B(p, 0.125, 0.025, 0.29, M.white, s * 0.075, 0.012, 0);
        }
      };
      if (r === 2 && c % 3 === 0) pickable('rentalShoes', x, y, 2.02, build, 1);
      else { const g = new THREE.Group(); g.position.set(x, y, 2.02); stat.add(g); build(g); }
    }
    solid(0.2, FLOOR, 1.7, 5.0, 2.7, 2.25);
    const shoeSign = graphicMaterial(768, 128, (c, W, H) => {
      c.fillStyle = '#100a24'; c.fillRect(0, 0, W, H);
      neonText(c, 'SHOE RENTAL', W / 2, H / 2, W * 0.9, 80, '#22d3ee');
    });
    P(stat, 3, 0.5, shoeSign, 2.6, 3.05, 2.22);

    // Snack bar
    R(stat, 6, 1.05, 0.75, M.crimson, -9, 0.68, -3.5, 0.06);
    R(stat, 6.2, 0.08, 0.95, M.walnut, -9, 1.24, -3.45, 0.03);
    B(stat, 5.8, 0.06, 0.03, M.neonAmber, -9, 0.35, -3.11);
    solid(-12.1, FLOOR, -3.95, -5.9, 1.3, -3.0);
    for (let i = 0; i < 6; i++) stool(-11.4 + i * 0.95, -2.55);
    for (let i = 0; i < 6; i++) cup(-11.5 + i * 0.8, 1.28, -3.4);
    R(stat, 6, 0.95, 0.7, M.steel, -9, 0.62, -6.2, 0.04);
    solid(-12, FLOOR, -6.55, -6, 1.1, -5.85);
    BB(stat, -12.2, FLOOR, -6.75, -5.8, 3.9, -6.6, M.darkBrick);
    solid(-12.2, FLOOR, -6.75, -5.8, 3.9, -6.6);
    // Soda fountain, popcorn machine, pizza oven
    R(stat, 1.1, 0.7, 0.55, M.hvac, -11, 1.46, -6.2);
    for (let i = 0; i < 6; i++) { B(stat, 0.11, 0.2, 0.03, [M.red, M.blue, M.orange][i % 3], -11.4 + i * 0.16, 1.62, -5.9); C(stat, 0.02, 0.02, 0.1, M.chrome, -11.4 + i * 0.16, 1.4, -5.9, 8); }
    B(stat, 0.8, 0.25, 0.6, M.red, -9, 1.23, -6.2);
    B(stat, 0.76, 0.65, 0.56, M.glass, -9, 1.68, -6.2);
    R(stat, 0.86, 0.2, 0.66, M.red, -9, 2.1, -6.2);
    for (let i = 0; i < 40; i++) S(stat, 0.04, M.neonYellow, -9 + (rand() - 0.5) * 0.6, 1.4 + rand() * 0.15, -6.2 + (rand() - 0.5) * 0.4);
    R(stat, 1.3, 0.8, 0.65, M.chrome, -7, 1.5, -6.22);
    B(stat, 0.9, 0.3, 0.02, M.neonAmber, -7, 1.45, -5.88);
    [['PIZZA $12', 'WINGS $9', 'NACHOS $7'], ['BURGER $8', 'FRIES $4', 'HOT DOG $5'], ['SODA $3', 'SLUSH $4', 'SHAKE $5']].forEach((items, i) => {
      const m = graphicMaterial(512, 320, (c, W, H) => {
        c.fillStyle = '#14100e'; c.fillRect(0, 0, W, H);
        items.forEach((t, k) => neonText(c, t, W / 2, 65 + k * 95, W * 0.85, 58, '#ffa51f'));
      }, 0.7);
      P(stat, 1.8, 1.1, m, -11 + i * 2, 3.1, -6.58);
    });

    // Cafe tables
    for (const [x, z] of [[-10.5, 2], [-7.5, 4.8], [-10.5, 7.6], [-1.5, -3], [2.8, -4.5]]) {
      C(stat, 0.6, 0.6, 0.05, M.porcelain, x, 0.9, z, 32);
      mesh(stat, new THREE.TorusGeometry(0.6, 0.025, 8, 40), M.chrome, x, 0.9, z).rotation.x = Math.PI / 2;
      C(stat, 0.05, 0.05, 0.73, M.chrome, x, 0.52, z, 10);
      C(stat, 0.32, 0.36, 0.04, M.frame, x, 0.17, z, 20);
      solidAt(x, z, 0.85, 0.85, 0.8);
      chair(x, z - 0.95, 0); chair(x, z + 0.95, Math.PI);
      chair(x - 0.95, z, Math.PI / 2, M.vinylRed); chair(x + 0.95, z, -Math.PI / 2, M.vinylRed);
      cup(x + 0.2, 0.925, z);
    }

    // Restrooms and office partitions
    const plain = [[0, CEIL, M.interior]];
    wall({ axis: 'x', at: -9, from: -12.8, to: 6.8, top: CEIL, out: 1, bands: plain,
      openings: [-9.5, -4.5, 2].map(u => ({ u, w: 1.2, y: FLOOR, h: 2.4, kind: 'door' })) });
    for (const x of [-7, -2, 6.8]) wall({ axis: 'z', at: x, from: -13.8, to: -9.2, top: CEIL, out: 1, bands: plain });
    [['RESTROOM ♂', -9.5], ['RESTROOM ♀', -4.5], ['STAFF ONLY', 2]].forEach(([t, x]) => {
      const m = graphicMaterial(512, 128, (c, W, H) => {
        c.fillStyle = '#0c0820'; c.fillRect(0, 0, W, H);
        neonText(c, t, W / 2, H / 2, W * 0.9, 68, '#a855f7');
      });
      P(stat, 1.2, 0.3, m, x, 2.85, -8.79);
    });
    for (const x0 of [-12.6, -6.6]) {
      for (let i = 0; i < 2; i++) {        // toilets + stall dividers
        const x = x0 + 0.7 + i * 1.4;
        R(stat, 0.4, 0.4, 0.55, M.porcelain, x, 0.35, -13.3, 0.15);
        R(stat, 0.48, 0.45, 0.2, M.porcelain, x, 0.75, -13.65, 0.05);
        B(stat, 0.05, 1.8, 1.6, M.steel, x + 0.65, 1.2, -13);
        solid(x + 0.62, FLOOR, -13.8, x + 0.68, 2.1, -12.2);
        solidAt(x, -13.45, 0.5, 0.75, 0.9);
      }
      const vx = x0 + 3.6;                 // vanity on the right side
      R(stat, 0.55, 0.12, 1.6, M.porcelain, vx + 0.7, 0.95, -11.2, 0.04);
      for (const z of [-11.6, -10.8]) { C(stat, 0.18, 0.13, 0.04, M.steel, vx + 0.7, 1.02, z); C(stat, 0.02, 0.02, 0.2, M.chrome, vx + 0.88, 1.1, z, 8); }
      P(stat, 1.5, 0.9, M.mirror, vx + 0.99, 1.75, -11.2, -Math.PI / 2);
      solid(vx + 0.4, FLOOR, -12, vx + 1.0, 1.05, -10.4);
    }
    // Office: desk, monitors, server rack, lockers
    R(stat, 2, 0.08, 0.8, M.walnut, 4.7, 0.9, -12.9, 0.02);
    for (const x of [3.8, 5.6]) B(stat, 0.08, 0.72, 0.7, M.frame, x, 0.5, -12.9);
    for (const x of [4.2, 5.2]) { B(stat, 0.75, 0.45, 0.05, M.black, x, 1.3, -13.1); P(stat, 0.7, 0.4, screenMaterial(x * 77 | 0, 'CCTV'), x, 1.3, -13.07); B(stat, 0.06, 0.2, 0.06, M.frame, x, 1.02, -13.1); }
    solidAt(4.7, -12.9, 2, 0.8, 0.85);
    chair(4.7, -12, Math.PI, M.black);
    R(stat, 0.7, 2.1, 0.9, M.black, 6.2, 1.2, -10.6, 0.02);
    for (let i = 0; i < 9; i++) B(stat, 0.02, 0.04, 0.6, i % 2 ? M.neonCyan : M.neonYellow, 5.84, 0.5 + i * 0.18, -10.6);
    solidAt(6.2, -10.6, 0.7, 0.9, 2.1);
    for (let i = 0; i < 4; i++) {
      R(stat, 0.45, 2, 0.5, M.blue, -1.55, 1.15, -13 + i * 0.47, 0.02, Math.PI / 2);
      B(stat, 0.02, 0.15, 0.04, M.chrome, -1.28, 1.2, -13 + i * 0.47);
    }
    solid(-1.85, FLOOR, -13.3, -1.25, 2.2, -11.3);
    crate(0, FLOOR, -13); crate(0, 0.75, -13, 0.45);
    extinguisher(-0.6, -9.5); extinguisher(-12.6, -2); extinguisher(6.6, 10.4); extinguisher(-23.5, 9.8);
    // Bins, planters
    for (const [x, z] of [[-7.6, 13.2], [-2.4, 13.2], [-12, -1], [6.3, 6]]) pickable('trashCan', x, FLOOR, z, g => {
      C(g, 0.27, 0.23, 0.85, M.steel, 0, 0.425, 0); C(g, 0.29, 0.29, 0.08, M.black, 0, 0.89, 0);
    }, 7);
  }

  /* ================= LIGHTING ================= */
  function lighting() {
    for (let x = -21; x <= 21; x += 6) for (let z = -7; z <= 7; z += 7) {
      B(stat, 1.4, 0.06, 0.5, M.ceilingPanel, x, CEIL - 0.05, z);
      B(stat, 1.5, 0.08, 0.6, M.frame, x, CEIL - 0.01, z);
    }
    for (const z of [-8, -3, 2]) B(stat, 16, 0.05, 0.08, z === -3 ? M.neonPink : M.neonPurple, 15.5, CEIL - 0.06, z);
    pointLight('interior', 0xb98cff, 45, 18, -18.5, 4.5, -6);
    pointLight('interior', 0xff7ac0, 40, 18, -18.5, 4.5, 5);
    pointLight('interior', 0xffdcb0, 45, 17, -9, 4.5, -2);
    pointLight('interior', 0xffe8cc, 45, 17, -5, 4.8, 9);
    pointLight('interior', 0xd8e4ff, 35, 14, 2.5, 4.2, 3);
    pointLight('interior', 0x8fb4ff, 55, 20, 11.5, 4.8, 3);
    pointLight('interior', 0xc48cff, 55, 20, 19.5, 4.8, 3);
    pointLight('interior', 0xfff2dd, 45, 16, 15.5, 3.8, -9.5);
    pointLight('interior', 0xfff0dd, 14, 8, -7, 3.5, -11.2);
    pointLight('interior', 0xfff0dd, 14, 9, 2.5, 3.5, -11);

    pointLight('exterior', 0xff3f77, 45, 16, -6, 6.5, 17);
    pointLight('exterior', 0xffd9a0, 30, 11, -5, 3.4, 15.5);
    pointLight('exterior', 0x9b6bff, 25, 11, -18, 3.4, 13);
    pointLight('exterior', 0x55cfff, 25, 11, 13, 3.4, 13);
    pointLight('exterior', 0xffa040, 30, 13, 4.5, 9, 16);
    pointLight('exterior', 0xffd9a0, 18, 10, 1.5, 3.1, -15.5);
  }

  /* ================= SITE ================= */
  function car(x, z, ry, color) {
    const paint = new THREE.MeshPhysicalMaterial({ color, roughness: 0.28, metalness: 0.6, clearcoat: 1 });
    const g = new THREE.Group(); g.position.set(x, 0.02, z); g.rotation.y = ry; stat.add(g);
    const extrude = (pts, width, mat, bevel = 0.08) => {
      const s = new THREE.Shape(pts.map(([a, b]) => new THREE.Vector2(a, b)));
      const geo = new THREE.ExtrudeGeometry(s, { depth: width, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 3 });
      geo.translate(0, 0, -width / 2);
      return mesh(g, geo, mat);
    };
    extrude([[-2.15, 0.38], [2.1, 0.38], [2.2, 0.68], [1.95, 0.86], [1.05, 0.98], [-1.55, 1.0], [-2.15, 0.9]], 1.65, paint, 0.1);
    extrude([[-1.45, 0.98], [1.0, 0.98], [0.35, 1.47], [-0.85, 1.5]], 1.54, M.carGlass, 0.05);
    extrude([[-0.9, 1.49], [0.38, 1.46], [0.2, 1.56], [-0.75, 1.58]], 1.5, paint, 0.04);
    for (const sz of [-0.8, 0.8]) {
      B(g, 0.08, 0.52, 0.04, paint, -0.25, 1.23, sz);
      for (const sx of [-1.4, 1.4]) {
        C(g, 0.36, 0.36, 0.26, M.rubber, sx, 0.36, sz * 1.07, 24).rotation.x = Math.PI / 2;
        C(g, 0.22, 0.22, 0.28, M.chrome, sx, 0.36, sz * 1.07, 16).rotation.x = Math.PI / 2;
      }
      R(g, 0.18, 0.12, 0.2, paint, 0.85, 1.05, sz * 1.18);
      B(g, 0.06, 0.13, 0.36, M.white, 2.27, 0.72, sz * 0.7);
      B(g, 0.06, 0.13, 0.36, M.red, -2.24, 0.78, sz * 0.7);
    }
    const along = Math.abs(Math.sin(ry)) > 0.5;
    solidAt(x, z, along ? 1.95 : 4.55, along ? 4.55 : 1.95, 1.6, 0);
  }

  function person(x, z, shirt, ry = 0) {
    const g = new THREE.Group(); g.position.set(x, z < 18 ? FLOOR : 0.02, z); g.rotation.y = ry; stat.add(g);
    for (const s of [-1, 1]) {
      mesh(g, new THREE.CapsuleGeometry(0.085, 0.65, 4, 8), M.frame, s * 0.11, 0.42, s * 0.08).rotation.x = -s * 0.12;
      mesh(g, new THREE.CapsuleGeometry(0.055, 0.55, 4, 8), shirt, s * 0.29, 1.12, 0).rotation.z = s * 0.1;
    }
    mesh(g, new THREE.CapsuleGeometry(0.21, 0.4, 4, 12), shirt, 0, 1.16, 0);
    S(g, 0.14, M.skin, 0, 1.67, 0);
    S(g, 0.147, M.bark, 0, 1.71, -0.025);
  }

  function shrub(x, y, z, r) {
    mesh(stat, new THREE.IcosahedronGeometry(r, 1), M.leaf, x, y + r * 0.7, z, rand() * 6);
  }

  function site() {
    floor(-34, -26, 34, 40, 0.02, M.asphalt, 0.2);
    // Sidewalks
    floor(-26, 11.18, -13, 18, FLOOR, M.concrete);
    floor(-13, 14.18, 3, 18, FLOOR, M.concrete);
    floor(3, 11.18, 26, 18, FLOOR, M.concrete);
    floor(-26, -14.18, -24.18, 11.18, FLOOR, M.concrete);
    floor(24.18, -14.18, 26, 11.18, FLOOR, M.concrete);
    BB(stat, -26, 0.02, 18, -8, 0.19, 18.2, M.white); BB(stat, -2, 0.02, 18, 26, 0.19, 18.2, M.white);
    // Parking stripes + crosswalk
    const line = (x, z, w, d) => B(stat, w, 0.012, d, M.paintLine, x, 0.026, z);
    for (const [z, d] of [[21.3, 5.4], [31.2, 5.4]]) for (let x = -27.8; x <= 28; x += 2.8) if (x < -8 || x > -2) line(x, z, 0.12, d);
    line(0, 33.95, 56, 0.12);
    for (let z = 18.6; z < 24; z += 0.9) line(-5, z, 4.4, 0.45);
    // Kerbed islands with planting
    for (const [x, z, w, d] of [[-30, 21.3, 2.6, 5.6], [29.6, 21.3, 2.6, 5.6], [29.6, 31.2, 2.6, 5.6], [-30, 31.2, 2.6, 5.6], [13, 37, 18, 2], [-15, 37, 18, 2]]) {
      R(stat, w, 0.22, d, M.concrete, x, 0.11, z, 0.07);
      B(stat, w - 0.3, 0.03, d - 0.3, M.green, x, 0.235, z);
      for (let i = 0; i < 16; i++) shrub(x + (rand() - 0.5) * (w - 0.8), 0.22, z + (rand() - 0.5) * (d - 0.8), 0.18 + rand() * 0.2);
      solidAt(x, z, w, d, 0.6, 0);
    }
    // Foundation planters
    for (const x of [-23, -18.6, -13.8, 11.6, 19.6, 23]) {
      R(stat, 1.1, 0.45, 0.55, M.stone, x, 0.37, 12.9, 0.05);
      for (let i = 0; i < 5; i++) shrub(x - 0.36 + i * 0.18, 0.55, 12.9, 0.17);
      solidAt(x, 12.9, 1.1, 0.55, 0.9);
    }
    // Bollards, benches, bike rack
    for (let x = -12; x <= 2; x += 1.4) if (Math.abs(x + 5) > 2.2) {
      C(stat, 0.09, 0.09, 0.9, M.steel, x, 0.6, 17.6); C(stat, 0.095, 0.095, 0.08, M.yellow, x, 0.98, 17.6); solidAt(x, 17.6, 0.2, 0.2, 0.95);
    }
    for (const x of [-10.5, 0, 17.8]) {
      for (let i = 0; i < 4; i++) B(stat, 1.9, 0.04, 0.11, M.walnut, x, 0.62, 15.9 + i * 0.13);
      for (let i = 0; i < 3; i++) B(stat, 1.9, 0.11, 0.04, M.walnut, x, 0.8 + i * 0.15, 15.82);
      for (const s of [-0.8, 0.8]) B(stat, 0.08, 0.5, 0.5, M.frame, x + s, 0.38, 16.1);
      solidAt(x, 16.1, 1.9, 0.65, 0.9);
    }
    for (let i = 0; i < 5; i++) mesh(stat, new THREE.TorusGeometry(0.4, 0.03, 8, 20, Math.PI), M.chrome, 9 + i * 0.6, FLOOR + 0.35, 16.5, Math.PI / 2);
    solid(8.8, 0, 16.1, 11.6, 0.9, 16.9);
    // Vehicles
    const colors = [0xd9dde2, 0x20242c, 0x8b949e, 0xf4f4f2, 0x9b1c2c, 0x1e4e8c];
    [[-24.9, 21.4], [-19.3, 21.4], [-16.5, 21.4], [-10.9, 21.4], [4.6, 21.4], [10.2, 21.4], [15.8, 21.4], [24.2, 21.4],
      [-22.1, 31.2], [-13.7, 31.2], [1.8, 31.2], [13, 31.2], [21.4, 31.2]].forEach(([x, z], i) =>
      car(x, z, z < 25 ? Math.PI / 2 : -Math.PI / 2, colors[(i * 5 + 1) % 6]));
    // Visitors
    [[-6, 16.5, M.red, 3.1], [-5.4, 16.8, M.blue, 3], [-3.6, 17.3, M.white, 0.4], [-9, 15.4, M.yellow, 1.5],
      [0.8, 15.6, M.purple, -1], [1.4, 15.3, M.teal, -1.4], [8, 14.4, M.blue, 2.6], [15, 15, M.red, -2], [-17, 15, M.white, 1.2], [-4.4, 23, M.black, 3.14]]
      .forEach(([x, z, m, r]) => person(x, z, m, r));
    // Lot light poles
    for (const [x, z] of [[-30, 26.2], [-8, 36.8], [10, 36.8], [29.6, 26.2]]) {
      C(stat, 0.22, 0.26, 0.5, M.concrete, x, 0.25, z);
      C(stat, 0.08, 0.12, 6.5, M.frame, x, 3.5, z, 10);
      R(stat, 0.9, 0.18, 0.45, M.frame, x, 6.8, z, 0.05);
      B(stat, 0.75, 0.04, 0.32, M.lampGlow, x, 6.7, z);
      solidAt(x, z, 0.5, 0.5, 6.8, 0);
      pointLight('exterior', 0xffe4bc, 130, 26, x, 6.4, z);
    }
    // Trees behind and beside the building
    for (const [x, z] of [[-29, -20], [-21, -23], [-12, -22], [-3, -23.5], [6, -22], [15, -23], [28, -19], [30, -8], [30, 5], [-30, -6], [-30, 7]]) {
      const h = 2.4 + rand();
      C(stat, 0.14, 0.24, h, M.bark, x, h / 2, z, 8);
      for (let i = 0; i < 9; i++) mesh(stat, new THREE.IcosahedronGeometry(0.8 + rand() * 0.7, 1), M.leaf,
        x + (rand() - 0.5) * 2, h + 0.4 + rand() * 1.8, z + (rand() - 0.5) * 2);
      solidAt(x, z, 0.5, 0.5, h, 0);
    }
    // Dumpster enclosure (board fence) + dumpster
    for (let x = -23; x <= -18; x += 0.25) B(stat, 0.22, 2, 0.06, M.walnut, x, 1.02, -19.6);
    for (const fx of [-23.1, -17.9]) for (let z = -19.5; z <= -16.6; z += 0.25) B(stat, 0.06, 2, 0.22, M.walnut, fx, 1.02, z);
    solid(-23.1, 0, -19.7, -17.9, 2, -19.5); solid(-23.2, 0, -19.6, -23, 2, -16.5); solid(-18, 0, -19.6, -17.8, 2, -16.5);
    R(stat, 2.6, 1.25, 1.6, M.green, -20.6, 0.8, -18.4, 0.06);
    for (const s of [-0.65, 0.65]) R(stat, 1.25, 0.08, 1.7, M.black, -20.6 + s, 1.47, -18.4, 0.03);
    for (const sx of [-1.1, 1.1]) for (const sz of [-0.6, 0.6]) S(stat, 0.11, M.rubber, -20.6 + sx, 0.13, -18.4 + sz);
    solidAt(-20.6, -18.4, 2.6, 1.7, 1.5, 0);
    barrel(-5, -15, M.blue); barrel(-4.3, -15.1, M.red); crate(-3.2, 0.02, -15.1);
    cone(-7.6, 18.8); cone(-2.4, 18.8); cone(-18.8, -15.8); cone(3.3, -15.2);
  }

  /* ================= BUILD + MERGE ================= */
  shell(); facade(); roof(); lanes(); arcade(); lobby(); lighting();
  if (includeSite) site();

  makeDoor({ name: 'mainEntrance', x: -5, z: 14, width: 3.4, height: 3.0, type: 'slide' });
  makeDoor({ name: 'eastEntrance', x: 7.6, z: 11, width: 2.0 });
  makeDoor({ name: 'lanesEntrance', x: 15.35, z: 11, width: 1.8 });
  makeDoor({ name: 'rearExit', x: 1.5, z: -14, width: 1.2, height: 2.4, leaves: 1, swing: -1, glass: false, mat: M.steel });
  for (const [name, x] of [['restroomM', -9.5], ['restroomF', -4.5], ['office', 2]])
    makeDoor({ name, x, z: -9, width: 1.2, height: 2.4, leaves: 1, swing: -1, glass: false, mat: M.walnut });

  function mergeStatic() {
    stat.updateMatrixWorld(true);
    const buckets = new Map(), old = [];
    stat.traverse(o => {
      if (!o.isMesh || !o.visible) return;
      const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
      for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
      g.clearGroups();
      g.applyMatrix4(o.matrixWorld);
      if (!buckets.has(o.material)) buckets.set(o.material, []);
      buckets.get(o.material).push(g);
      old.push(o.geometry);
    });
    stat.clear();
    for (const [mat, geos] of buckets) {
      mesh(stat, mergeGeometries(geos, false), mat);
      geos.forEach(g => g.dispose());
    }
    old.forEach(g => g.dispose());
  }
  mergeStatic();

  /* ================= PLACE + API ================= */
  root.position.copy(position);
  root.rotation.y = rotationY;       // use multiples of PI/2 to keep AABBs tight
  scene.add(root);

  function updateColliders() {
    root.updateMatrixWorld(true);
    for (let i = 0; i < localBoxes.length; i++) refresh(i);
  }
  updateColliders();

  // Emissive materials driven by time of day: [material, dayIntensity, nightIntensity]
  const emissives = [];
  const seen = new Set();
  root.traverse(o => {
    const m = o.material;
    if (!m || seen.has(m) || !m.emissiveIntensity || !m.emissive || m.emissive.getHex() === 0) return;
    seen.add(m);
    const b = m.emissiveIntensity;
    if (m === M.lampGlow) emissives.push([m, 0.1, b]);
    else if (m.emissiveMap) emissives.push([m, b * 0.6, b]);
    else emissives.push([m, b * 0.45, b]);
  });

  let night = 0, time = 0;
  function setTimeOfDay(hour) {
    const elevation = Math.sin((hour - 6) / 12 * Math.PI);
    night = 1 - THREE.MathUtils.smoothstep(elevation, -0.1, 0.35);
    lights.interior.forEach(l => l.intensity = l.userData.base * (0.65 + 0.35 * night));
    lights.exterior.forEach(l => l.intensity = l.userData.base * night);
    emissives.forEach(([m, d, n]) => m.emissiveIntensity = THREE.MathUtils.lerp(d, n, night));
    return night;
  }

  function update(dt) {
    time += dt;
    doors.forEach(d => d.userData.update(dt));
    fans.forEach(f => f.rotation.y += dt * 7);
    chase.forEach((m, i) => m.emissiveIntensity = ((i + Math.floor(time * 8)) % 3 === 0 ? 3 : 0.5) * (0.4 + 0.6 * night));
    M.beacon.emissiveIntensity = Math.sin(time * 4) > 0.3 ? 4 : 0.2;
  }

  /** Call on 'E'. Raycaster should come from the camera centre. */
  function interact(raycaster, maxDistance = 3.5) {
    const hit = raycaster.intersectObject(root, true)[0];
    if (!hit || hit.distance > maxDistance) return null;
    for (let o = hit.object; o && o !== root; o = o.parent) {
      if (o.userData.interactive === 'door') { o.userData.toggle(); return o; }
    }
    return null;
  }

  setTimeOfDay(14);
  return {
    group: root, colliders, walkables, doors, pickables, lights, lightGroups,
    update, interact, setTimeOfDay, updateColliders,
    spawnPoint: root.localToWorld(new THREE.Vector3(-5, FLOOR, 27)),
  };
}