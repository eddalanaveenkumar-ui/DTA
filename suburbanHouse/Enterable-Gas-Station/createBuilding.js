import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createTextureLibrary, signTexture, textSign, drawShell, mulberry32 } from './textures.js';

/**
 * Gas station + convenience store + car wash. Origin = site centre at ground level.
 * +Z is the street frontage. Footprint 56 x 44 m.
 *
 * @param {THREE.Scene} scene
 * @param {object} materials  optional overrides, e.g. { asphalt: myMat }
 * @param {object} options    { position: Vector3, rotationY: multiple of PI/2, roofAccess: bool }
 */
export function createBuilding(scene, materials = {}, options = {}) {
  const { roofAccess = true } = options;
  const rng = mulberry32(99);

  const root = new THREE.Group(); root.name = 'GasStation';
  const stat = new THREE.Group();          // merged by material at the end
  const walkGroup = new THREE.Group();     // kept separate for floor raycasts
  const interiorLights = new THREE.Group(); interiorLights.name = 'interiorLights';
  const exteriorLights = new THREE.Group(); exteriorLights.name = 'exteriorLights';
  root.add(walkGroup, interiorLights, exteriorLights);

  const localBoxes = [], colliders = [], walkables = [], doors = [], pickables = [];
  const animated = [], glowMats = [];

  // ================= MATERIALS =================
  const std = (color, rough = 0.6, metal = 0, extra = {}) =>
    new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, ...extra });
  const glow = (color, day, night, group = 'ext', extra = {}) => {
    const m = std(color, 0.4, 0, { emissive: color, emissiveIntensity: day, ...extra });
    glowMats.push({ m, day, night, group });
    return m;
  };
  const M = {
    ...createTextureLibrary(),
    red: std('#c9161d', 0.35, 0.2), yellow: std('#ffc914', 0.4, 0.1),
    orange: std('#ee7a12', 0.4, 0.1), blue: std('#1f5fb8', 0.35, 0.25),
    white: std('#f2f2ee', 0.4, 0.1), black: std('#17181a', 0.7),
    dark: std('#3a3d42', 0.55, 0.5), galv: std('#9aa0a5', 0.45, 0.8),
    chrome: std('#dfe3e6', 0.15, 1), rubber: std('#111111', 0.95),
    frame: std('#4a4e53', 0.35, 0.8), paintW: std('#e9e9e4', 0.7), paintY: std('#e8b414', 0.7),
    green: std('#2f7d3b', 0.6), leaf: std('#4d7a33', 0.9), leaf2: std('#6a923f', 0.9),
    bark: std('#5a4332', 0.95), mulch: std('#5a3d2a', 1), porcelain: std('#f7f7f5', 0.12),
    mirror: std('#cfd8dc', 0.03, 1),
    glass: new THREE.MeshPhysicalMaterial({
      color: '#a9cbd6', roughness: 0.04, metalness: 0, transparent: true,
      opacity: 0.22, depthWrite: false, side: THREE.DoubleSide, envMapIntensity: 1.5
    }),
    carGlass: std('#1c2a33', 0.05, 0.6),
    ...materials
  };
  M.panelLight = glow('#fff6e0', 0.9, 1.6, 'int');
  M.canopyLight = glow('#f4f8ff', 0.2, 2.5);
  M.headlight = std('#eef3f7', 0.1, 0.6);
  M.tail = std('#8d0d12', 0.2, 0.2);
  M.beacon = glow('#ff9a00', 0.3, 2);

  const signMat = (tex, day = 0.15, night = 0.9) => {
    const m = new THREE.MeshStandardMaterial({
      map: tex, emissiveMap: tex, emissive: 0xffffff, emissiveIntensity: day,
      roughness: 0.4, transparent: true, alphaTest: 0.05
    });
    glowMats.push({ m, day, night, group: 'ext' });
    return m;
  };

  // ================= GEOMETRY HELPERS =================
  function add(parent, geo, mat, x = 0, y = 0, z = 0, ry = 0, rx = 0, rz = 0) {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z); m.rotation.set(rx, ry, rz);
    m.castShadow = !mat.transparent; m.receiveShadow = true;
    parent.add(m); return m;
  }
  // Box from bounds, with UVs in metres
  function bb(parent, mat, x0, x1, y0, y1, z0, z1) {
    const w = x1 - x0, h = y1 - y0, d = z1 - z0;
    const g = new THREE.BoxGeometry(w, h, d), uv = g.attributes.uv;
    const dims = [[d, h, z0, y0], [d, h, z0, y0], [w, d, x0, z0], [w, d, x0, z0], [w, h, x0, y0], [w, h, x0, y0]];
    for (let i = 0; i < 24; i++) {
      const [du, dv, ou, ov] = dims[i >> 2];
      uv.setXY(i, uv.getX(i) * du + ou, uv.getY(i) * dv + ov);
    }
    return add(parent, g, mat, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  }
  const rbox = (p, mat, w, h, d, x, y, z, r = 0.04, ry = 0) =>
    add(p, new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2.1, h / 2.1, d / 2.1)), mat, x, y, z, ry);
  const cyl = (p, mat, rt, rb, h, x, y, z, seg = 16, rx = 0, rz = 0) =>
    add(p, new THREE.CylinderGeometry(rt, rb, h, seg), mat, x, y, z, 0, rx, rz);
  const tube = (p, mat, pts, r = 0.03, seg = 24) =>
    add(p, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(v => new THREE.Vector3(...v))), seg, r, 7), mat);
  const plane = (p, mat, w, h, x, y, z, ry = 0, rx = 0) => {
    const m = add(p, new THREE.PlaneGeometry(w, h), mat, x, y, z, ry, rx);
    m.castShadow = false; return m;
  };
  const collide = (x0, x1, y0, y1, z0, z1) =>
    localBoxes.push(new THREE.Box3(new THREE.Vector3(x0, y0, z0), new THREE.Vector3(x1, y1, z1)));
  const solid = (p, mat, ...b) => { collide(...b); return bb(p, mat, ...b); };
  const floor = (mat, ...b) => { const m = bb(walkGroup, mat, ...b); walkables.push(m); return m; };

  /**
   * Wall with openings. axis 'x' runs along X at z=c, axis 'z' runs along Z at x=c.
   * Built as two skins so exterior/interior materials differ.
   */
  function wall(axis, c, a, b, y0, y1, outMat, inMat, outSign, openings = [], t = 0.3) {
    const seg = (u0, u1, v0, v1) => {
      if (u1 - u0 < 0.01 || v1 - v0 < 0.01) return;
      for (const [mat, s] of [[outMat, outSign], [inMat, -outSign]]) {
        const n0 = Math.min(c, c + s * t / 2), n1 = Math.max(c, c + s * t / 2);
        axis === 'x' ? bb(stat, mat, u0, u1, v0, v1, n0, n1) : bb(stat, mat, n0, n1, v0, v1, u0, u1);
      }
      axis === 'x' ? collide(u0, u1, v0, v1, c - t / 2, c + t / 2) : collide(c - t / 2, c + t / 2, v0, v1, u0, u1);
    };
    let cursor = a;
    for (const o of [...openings].sort((p, q) => p.a - q.a)) {
      seg(cursor, o.a, y0, y1);
      seg(o.a, o.b, y0, o.y0); seg(o.a, o.b, o.y1, y1);
      cursor = o.b;
    }
    seg(cursor, b, y0, y1);
  }

  // Recessed window: frame, mullions, sill, glass
  function windowUnit(axis, c, a, b, y0, y1, outSign, panes = 3) {
    const put = (mat, u0, u1, v0, v1, n0, n1) => axis === 'x'
      ? bb(stat, mat, u0, u1, v0, v1, c + n0, c + n1)
      : bb(stat, mat, c + n0, c + n1, v0, v1, u0, u1);
    put(M.frame, a, b, y0, y0 + 0.07, -0.07, 0.07);
    put(M.frame, a, b, y1 - 0.07, y1, -0.07, 0.07);
    for (let i = 0; i <= panes; i++) {
      const u = a + (b - a - 0.07) * i / panes;
      put(M.frame, u, u + 0.07, y0, y1, -0.06, 0.06);
    }
    put(M.frame, a, b, y1 - 0.7, y1 - 0.65, -0.05, 0.05); // transom
    put(M.glass, a, b, y0, y1, -0.008, 0.008);
    const s = outSign > 0 ? [0.1, 0.24] : [-0.24, -0.1];
    put(M.stuccoTrim, a - 0.1, b + 0.1, y0 - 0.1, y0, ...s); // sill
    put(M.stuccoTrim, a - 0.1, b + 0.1, y1, y1 + 0.12, ...s); // head trim
    axis === 'x' ? collide(a, b, y0, y1, c - 0.05, c + 0.05) : collide(c - 0.05, c + 0.05, y0, y1, a, b);
  }

  // ================= DOORS =================
  function registerDoor(name, pivot, leaves, apply) {
    const door = { name, pivot, open: false, t: 0, leaves, apply, boxes: leaves.map(() => new THREE.Box3()) };
    pivot.userData.interactive = 'door'; pivot.userData.door = door;
    pivot.traverse(o => { o.userData.interactive = 'door'; o.userData.door = door; });
    door.toggle = () => { door.open = !door.open; };
    root.add(pivot); doors.push(door); colliders.push(...door.boxes);
    return door;
  }
  function doorLeaf(w, h, style) {
    const g = new THREE.Group();
    if (style === 'glass') {
      bb(g, M.frame, -w / 2, w / 2, 0, 0.14, -0.035, 0.035);
      bb(g, M.frame, -w / 2, w / 2, h - 0.08, h, -0.035, 0.035);
      bb(g, M.frame, -w / 2, -w / 2 + 0.07, 0, h, -0.035, 0.035);
      bb(g, M.frame, w / 2 - 0.07, w / 2, 0, h, -0.035, 0.035);
      bb(g, M.glass, -w / 2 + 0.07, w / 2 - 0.07, 0.14, h - 0.08, -0.008, 0.008);
      for (const s of [-1, 1]) cyl(g, M.chrome, 0.018, 0.018, 0.6, w * 0.3, 1.1, s * 0.08);
    } else {
      rbox(g, style === 'steel' ? M.galv : M.wood, w, h, 0.06, 0, h / 2, 0, 0.012);
      for (const s of [-1, 1]) {
        cyl(g, M.chrome, 0.035, 0.035, 0.05, w * 0.35, 1.05, s * 0.05, 12, Math.PI / 2);
        rbox(g, M.chrome, 0.14, 0.03, 0.03, w * 0.31, 1.05, s * 0.085, 0.01);
      }
    }
    return g;
  }
  // dir: which way the leaf extends from hinge; side: which side it swings to
  function swingDoor(name, axis, hx, hy, hz, w, h, dir, side, style = 'wood') {
    const pivot = new THREE.Group(); pivot.position.set(hx, hy, hz);
    const leaf = doorLeaf(w, h, style);
    if (axis === 'x') leaf.position.x = dir * w / 2;
    else { leaf.position.z = dir * w / 2; leaf.rotation.y = -Math.PI / 2; }
    if (dir < 0) leaf.rotation.y += Math.PI; // handle stays opposite hinge
    pivot.add(leaf);
    const angle = (axis === 'x' ? -1 : 1) * side * dir * 1.65;
    return registerDoor(name, pivot, [leaf], t => { pivot.rotation.y = angle * t; });
  }
  function slidingEntrance(x0, x1, y, h, z) {
    const pivot = new THREE.Group(); const w = (x1 - x0) / 2;
    const L = doorLeaf(w, h, 'glass'), R = doorLeaf(w, h, 'glass');
    L.position.set(x0 + w / 2, y, z); R.position.set(x1 - w / 2, y, z); R.rotation.y = Math.PI;
    pivot.add(L, R);
    return registerDoor('entrance', pivot, [L, R], t => {
      L.position.x = x0 + w / 2 - t * w * 0.94;
      R.position.x = x1 - w / 2 + t * w * 0.94;
    });
  }
  function rollDoor(name, x0, x1, yBottom, yTop, z) {
    const pivot = new THREE.Group(); pivot.position.set((x0 + x1) / 2, yTop, z);
    const w = x1 - x0, h = yTop - yBottom, curtain = new THREE.Group();
    bb(curtain, M.rollDoor, -w / 2, w / 2, -h, 0, -0.04, 0.04);
    bb(curtain, M.rubber, -w / 2, w / 2, -h, -h + 0.08, -0.06, 0.06);
    rbox(curtain, M.dark, 0.5, 0.08, 0.14, 0, -h + 0.45, 0, 0.02);
    pivot.add(curtain);
    return registerDoor(name, pivot, [curtain], t => { curtain.scale.y = 1 - 0.93 * t; });
  }

  // ================= PICKABLE PROPS =================
  function pickable(name, x, y, z, height, mass, build, ry = 0) {
    const g = new THREE.Group(); g.name = name;
    build(g);
    g.position.set(x, y, z); g.rotation.y = ry;
    Object.assign(g.userData, { pickable: true, height, mass });
    root.add(g); pickables.push(g); return g;
  }
  const cone = (x, z, y = 0.02) => pickable('cone', x, y, z, 0.72, 2, g => {
    rbox(g, M.black, 0.42, 0.05, 0.42, 0, 0.025, 0, 0.015);
    cyl(g, M.orange, 0.035, 0.16, 0.66, 0, 0.38, 0);
    cyl(g, M.white, 0.082, 0.105, 0.12, 0, 0.38, 0);
  });
  const crate = (x, y, z, color = M.red) => pickable('crate', x, y, z, 0.34, 4, g => {
    bb(g, color, -0.26, 0.26, 0, 0.04, -0.19, 0.19);
    for (const s of [-1, 1]) for (const yy of [0.12, 0.3]) {
      bb(g, color, -0.26, 0.26, yy - 0.035, yy + 0.035, s * 0.19 - 0.015, s * 0.19 + 0.015);
      bb(g, color, s * 0.26 - 0.015, s * 0.26 + 0.015, yy - 0.035, yy + 0.035, -0.19, 0.19);
    }
    for (const sx of [-1, 1]) for (const sz of [-1, 1])
      bb(g, color, sx * 0.26 - 0.025, sx * 0.26 + 0.025, 0, 0.34, sz * 0.19 - 0.025, sz * 0.19 + 0.025);
  }, rng() * 0.5);
  const extinguisher = (x, y, z) => pickable('extinguisher', x, y, z, 0.62, 6, g => {
    cyl(g, M.red, 0.1, 0.1, 0.45, 0, 0.225, 0);
    add(g, new THREE.SphereGeometry(0.1, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), M.red, 0, 0.45, 0);
    cyl(g, M.chrome, 0.03, 0.03, 0.08, 0, 0.57, 0);
    rbox(g, M.black, 0.16, 0.025, 0.035, 0.04, 0.615, 0);
    tube(g, M.rubber, [[0, 0.57, 0], [0.15, 0.48, 0], [0.11, 0.2, 0]], 0.015);
  });
  const barrel = (x, z, color = M.blue) => pickable('barrel', x, 0.02, z, 0.9, 25, g => {
    cyl(g, color, 0.29, 0.29, 0.9, 0, 0.45, 0, 24);
    for (const yy of [0.02, 0.3, 0.6, 0.88]) add(g, new THREE.TorusGeometry(0.29, 0.015, 6, 24), color, 0, yy, 0, 0, Math.PI / 2);
  });
  const chair = (x, y, z, ry) => pickable('chair', x, y, z, 0.95, 5, g => {
    rbox(g, M.blue, 0.46, 0.07, 0.46, 0, 0.47, 0, 0.03);
    rbox(g, M.blue, 0.44, 0.42, 0.06, 0, 0.74, -0.21, 0.03);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) cyl(g, M.chrome, 0.018, 0.018, 0.44, sx * 0.19, 0.22, sz * 0.19, 8);
  }, ry);
  const bucket = (x, z, y = 0.02) => pickable('bucket', x, y, z, 0.3, 2, g => {
    cyl(g, M.dark, 0.17, 0.13, 0.3, 0, 0.15, 0);
    cyl(g, M.blue, 0.155, 0.155, 0.01, 0, 0.29, 0);
    cyl(g, M.wood, 0.015, 0.015, 0.6, 0.08, 0.5, 0, 8, 0, -0.25);
    rbox(g, M.rubber, 0.26, 0.05, 0.06, 0.155, 0.79, 0);
  });
  const toolbox = (x, y, z) => pickable('toolbox', x, y, z, 0.3, 7, g => {
    rbox(g, M.red, 0.5, 0.22, 0.24, 0, 0.11, 0, 0.03);
    tube(g, M.black, [[-0.13, 0.22, 0], [-0.1, 0.29, 0], [0.1, 0.29, 0], [0.13, 0.22, 0]], 0.018);
  });
  const propane = (x, y, z) => pickable('propane', x, y, z, 0.55, 15, g => {
    cyl(g, M.white, 0.16, 0.16, 0.34, 0, 0.23, 0);
    for (const [yy, fl] of [[0.4, 0], [0.06, Math.PI]])
      add(g, new THREE.SphereGeometry(0.16, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), M.white, 0, yy, 0, 0, fl).scale.y = 0.45;
    add(g, new THREE.TorusGeometry(0.09, 0.015, 6, 16), M.white, 0, 0.51, 0, 0, Math.PI / 2);
    cyl(g, M.galv, 0.03, 0.03, 0.08, 0, 0.49, 0);
  });

  // ================= SITE =================
  floor(M.asphalt, -28, 28, -0.2, 0.02, -22, 22);
  // Perimeter curbs, landscaping beds, hedges
  for (const [x0, x1, z0, z1] of [
    [-28, -17, 20, 22], [-9, 10, 20, 22], [19, 28, 20, 22],
    [-28, 28, -22, -20.6], [-28, -26.6, -20.6, 4], [26.6, 28, -20.6, 20]
  ]) {
    floor(M.concrete, x0, x1, 0.02, 0.17, z0, z1);
    bb(stat, M.mulch, x0 + 0.2, x1 - 0.2, 0.17, 0.2, z0 + 0.2, z1 - 0.2);
    const along = x1 - x0 > z1 - z0, len = along ? x1 - x0 : z1 - z0;
    for (let u = 0.6; u < len - 0.4; u += 0.75) {
      const px = along ? x0 + u : (x0 + x1) / 2, pz = along ? (z0 + z1) / 2 : z0 + u;
      const s = add(stat, new THREE.IcosahedronGeometry(0.42, 1), rng() > 0.5 ? M.leaf : M.leaf2, px, 0.45, pz, rng() * 3);
      s.scale.set(1, 0.75 + rng() * 0.25, 1);
    }
  }
  function tree(x, z, s = 1) {
    cyl(stat, M.bark, 0.1 * s, 0.18 * s, 2.4 * s, x, 1.2 * s, z, 8);
    for (let i = 0; i < 11; i++) {
      add(stat, new THREE.IcosahedronGeometry((0.6 + rng() * 0.4) * s, 1), i % 2 ? M.leaf : M.leaf2,
        x + (rng() - 0.5) * 1.7 * s, (2.8 + rng() * 1.4) * s, z + (rng() - 0.5) * 1.7 * s, rng() * 3);
    }
    collide(x - 0.2, x + 0.2, 0, 3, z - 0.2, z + 0.2);
  }
  [-24, -16, -8, 0, 8, 16, 24].forEach(x => tree(x, -21.2, 0.9 + rng() * 0.3));
  [-14, -6, 2].forEach(z => tree(-27.3, z));
  [-15, -7, 3, 12].forEach(z => tree(27.3, z, 0.85));

  // Lane paint
  const paint = (mat, x, z, w, d, ry = 0) => plane(stat, mat, w, d, x, 0.026, z, 0, -Math.PI / 2).rotateZ(ry);
  for (let x = -4.5; x <= 13.5; x += 3) paint(M.paintW, x, -2.9, 0.12, 4.6);   // store parking
  for (let x = 6; x <= 21; x += 3) paint(M.paintW, x, 8.5, 0.12, 5);            // vacuum bays
  paint(M.paintW, 13.5, 6, 15, 0.12);
  paint(M.paintY, -5, 17.6, 40, 0.12); paint(M.paintY, -5, 18, 40, 0.12);
  const arrowShape = new THREE.Shape([[-0.15, -1.2], [0.15, -1.2], [0.15, 0.3], [0.55, 0.3], [0, 1.2], [-0.55, 0.3], [-0.15, 0.3]]
    .map(p => new THREE.Vector2(...p)));
  for (const [x, z, r] of [[-13, 15, -Math.PI / 2], [4, 15, -Math.PI / 2], [17, 1, 0], [17, -4, 0], [-23, -3, Math.PI]])
    add(stat, new THREE.ShapeGeometry(arrowShape), M.paintW, x, 0.027, z, 0, -Math.PI / 2, r);

  // ================= STORE SHELL =================
  const FY = 0.15, ROOF = 4.75, PAR = 5.55;
  floor(M.floorTile, -6, 14, 0.02, FY, -17, -7);
  floor(M.concrete, -7.2, 14, 0.02, FY, -7, -5.3);   // front sidewalk
  floor(M.concrete, -7.2, -6, 0.02, FY, -17, -7);

  const win = (a, b) => ({ a, b, y0: 0.65, y1: 3.2 });
  wall('x', -7, -6.15, 14.15, FY, ROOF - 0.15, M.stucco, M.interiorWall, 1,
    [win(-5.2, -1), { a: 0, b: 2.4, y0: FY, y1: 3.0 }, win(3.4, 7.6), win(8.4, 13.2)]);
  windowUnit('x', -7, -5.2, -1, 0.65, 3.2, 1);
  windowUnit('x', -7, 3.4, 7.6, 0.65, 3.2, 1);
  windowUnit('x', -7, 8.4, 13.2, 0.65, 3.2, 1);
  wall('z', -6, -17, -7, FY, ROOF - 0.15, M.stucco, M.interiorWall, -1, [win(-11, -8)]);
  windowUnit('z', -6, -11, -8, 0.65, 3.2, -1, 2);
  wall('x', -17, -6.15, 14.15, FY, ROOF - 0.15, M.stucco, M.interiorWall, -1, [{ a: 12, b: 13.1, y0: FY, y1: 2.4 }]);
  wall('z', 14, -17, -7, FY, ROOF - 0.15, M.interiorWall, M.interiorWall, 1, [{ a: -15.1, b: -14, y0: FY, y1: 2.4 }]);

  // Stone wainscot, pilasters, cornice
  for (const [a, b] of [[-6.2, -0.05], [2.45, 14.1]]) bb(stat, M.stone, a, b, FY, 0.55, -6.85, -6.76);
  bb(stat, M.stone, -6.24, -6.15, FY, 0.55, -17.1, -6.8);
  for (const x of [-6, -0.45, 2.85, 8, 14]) {
    bb(stat, M.stuccoTrim, x - 0.28, x + 0.28, FY, 4.6, -6.88, -6.7);
    bb(stat, M.stone, x - 0.33, x + 0.33, FY, 1, -6.86, -6.65);
  }
  // Brand bands
  for (const [mat, y0, y1, o] of [[M.red, 4.5, 4.68, 0.08], [M.orange, 4.68, 4.8, 0.07], [M.yellow, 4.8, 4.9, 0.06]]) {
    bb(stat, mat, -6.15 - o, 14.15 + o, y0, y1, -6.85, -6.85 + o);
    bb(stat, mat, -6.15 - o, -6.15, y0, y1, -17.15, -6.85);
  }

  // Entry portal, awnings and signs
  bb(stat, M.stuccoTrim, -0.8, 3.2, 4.4, 6.2, -7.05, -6.6);
  bb(stat, M.red, -0.9, 3.3, 6.2, 6.38, -7.15, -6.5);
  const logoTex = signTexture(512, 512, ctx => drawShell(ctx, 256, 256, 210));
  const logoMat = signMat(logoTex, 0.2, 1);
  plane(stat, logoMat, 1.5, 1.5, 1.2, 5.35, -6.59);
  plane(stat, signMat(textSign('FOOD MART', '#c9161d', '#ffffff', 1024, 160)), 4.6, 0.72, 5.6, 4.0, -6.68);
  plane(stat, signMat(textSign('OPEN 24 HOURS', '#ffc914', '#b5121b', 768, 128)), 3, 0.5, -3.1, 4.0, -6.68);
  plane(stat, signMat(textSign('COFFEE • SNACKS', '#ffffff', '#c9161d', 768, 128)), 3.4, 0.55, 10.8, 4.0, -6.68);
  for (const [a, b] of [[-5.3, -0.9], [3.3, 7.7], [8.3, 13.3]]) {
    add(stat, new THREE.BoxGeometry(b - a, 0.08, 0.95), M.red, (a + b) / 2, 3.45, -6.42, 0, 0.22);
    bb(stat, M.white, a, b, 3.22, 3.36, -5.99, -5.95);
  }
  bb(stat, M.dark, -0.4, 2.8, 3.02, 3.2, -6.95, -5.9); // entry canopy
  bb(stat, M.rubber, 0.1, 2.3, FY, FY + 0.012, -6.6, -5.6); // mat
  slidingEntrance(0, 2.4, FY, 2.83, -7);

  // Roof, parapet, coping
  floor(M.roofMembrane, -6.15, 14.15, ROOF - 0.15, ROOF, -17.15, -6.85);
  const parapet = (axis, c, a, b, sign) => {
    wall(axis, c, a, b, ROOF, PAR, M.stucco, M.stuccoTrim, sign, [], 0.22);
    axis === 'x' ? bb(stat, M.stuccoTrim, a - 0.05, b + 0.05, PAR, PAR + 0.1, c - 0.18, c + 0.18)
      : bb(stat, M.stuccoTrim, c - 0.18, c + 0.18, PAR, PAR + 0.1, a - 0.05, b + 0.05);
  };
  parapet('x', -7, -6.1, 14.1, 1);
  parapet('z', -6, -17, -7, -1);
  parapet('z', 14, -17, -7, 1);
  if (roofAccess) { parapet('x', -17, -6.1, 3.5, -1); parapet('x', -17, 5, 14.1, -1); }
  else parapet('x', -17, -6.1, 14.1, -1);

  // Rooftop HVAC, ducts, vents, dish, hatch
  function hvac(x, z) {
    solid(stat, M.galv, x - 1.1, x + 1.1, ROOF + 0.15, ROOF + 1.15, z - 0.75, z + 0.75);
    bb(stat, M.dark, x - 1, x + 1, ROOF, ROOF + 0.15, z - 0.65, z + 0.65);
    for (let i = 0; i < 9; i++) bb(stat, M.dark, x - 0.9, x - 0.1, ROOF + 0.3 + i * 0.08, ROOF + 0.33 + i * 0.08, z + 0.75, z + 0.77);
    for (const dx of [-0.5, 0.5]) {
      cyl(stat, M.black, 0.38, 0.38, 0.06, x + dx, ROOF + 1.18, z, 24);
      add(stat, new THREE.TorusGeometry(0.4, 0.035, 8, 24), M.galv, x + dx, ROOF + 1.22, z, 0, Math.PI / 2);
      const fan = new THREE.Group(); fan.position.set(x + dx, ROOF + 1.23, z);
      for (let i = 0; i < 4; i++) rbox(fan, M.galv, 0.32, 0.02, 0.1, Math.cos(i * 1.571) * 0.17, 0, Math.sin(i * 1.571) * 0.17, 0.008, -i * 1.571);
      root.add(fan); animated.push(dt => { fan.rotation.y += dt * 7; });
    }
  }
  hvac(-3, -12); hvac(3, -10.5); hvac(9, -13);
  bb(stat, M.galv, -1.9, 1.9, ROOF + 0.3, ROOF + 0.65, -12.2, -11.85);
  bb(stat, M.galv, 1.55, 1.9, ROOF + 0.3, ROOF + 0.65, -11.85, -11);
  for (const [x, z] of [[-4.5, -15], [0, -15.3], [6, -15], [12, -9]]) {
    cyl(stat, M.galv, 0.13, 0.13, 0.6, x, ROOF + 0.3, z);
    cyl(stat, M.galv, 0.25, 0.18, 0.14, x, ROOF + 0.66, z);
  }
  add(stat, new THREE.SphereGeometry(0.7, 24, 10, 0, Math.PI * 2, 0, 0.8), M.white, 12, ROOF + 1.45, -15.5, 0, Math.PI + 0.7);
  cyl(stat, M.dark, 0.05, 0.05, 0.8, 12, ROOF + 0.4, -15.5);
  solid(stat, M.galv, -0.8, 0.4, ROOF, ROOF + 0.3, -9.4, -8.2);
  toolbox(1.2, ROOF, -13.5);

  // Downpipes, conduit, gas meter, wall packs
  for (const [x, z] of [[-6.27, -16.6], [-6.27, -7.5]]) {
    cyl(stat, M.galv, 0.07, 0.07, 4.6, x, 2.35, z);
    for (const y of [0.8, 2.2, 3.6]) bb(stat, M.dark, x - 0.08, x + 0.14, y, y + 0.05, z - 0.09, z + 0.09);
  }
  tube(stat, M.galv, [[-6.25, 0.3, -12], [-6.25, 3.8, -12], [-6.25, 4, -12.3], [-6.25, 4, -15]], 0.035);
  rbox(stat, M.galv, 0.25, 0.8, 0.6, -6.28, 1.4, -12, 0.04);
  for (const x of [-4.5, 8.5, 12.55]) {
    rbox(stat, M.dark, 0.35, 0.18, 0.2, x, 3.2, -17.24, 0.04);
    bb(stat, M.canopyLight, x - 0.13, x + 0.13, 3.09, 3.11, -17.32, -17.19);
  }

  // Rear roof stair
  if (roofAccess) {
    const N = 25, rise = (ROOF - 0.02) / N, run = 0.3, sx = -4;
    for (let i = 0; i < N; i++) {
      const x = sx + i * run, y = 0.02 + (i + 1) * rise;
      floor(M.galv, x, x + run + 0.02, y - 0.05, y, -18.45, -17.15);
      collide(x, x + run, y - 0.1, y + 1.05, -18.55, -18.45);       // outer rail
      if (y > 0.6) collide(x, x + run, 0, y - 0.4, -18.45, -17.15);  // no walking under
      if (i % 3 === 0) cyl(stat, M.yellow, 0.025, 0.025, 1.05, x + 0.15, y + 0.52, -18.45, 8);
    }
    floor(M.galv, 3.5, 5, ROOF - 0.08, ROOF, -18.45, -17.1);
    collide(3.5, 5, ROOF, ROOF + 1.1, -18.55, -18.45);
    collide(5, 5.1, 0, ROOF + 1.1, -18.55, -17.15);
    for (const z of [-18.45, -17.2])
      tube(stat, M.dark, [[sx, 0.05, z], [3.5, ROOF - 0.1, z], [5, ROOF - 0.1, z]], 0.06, 60);
    tube(stat, M.yellow, [[sx + 0.15, rise + 1.07, -18.45], [3.5, ROOF + 1.05, -18.45], [5, ROOF + 1.05, -18.45]], 0.035, 80);
    for (const y of [0.55, 1.05]) bb(stat, M.yellow, 4.97, 5.03, ROOF + y - 0.03, ROOF + y, -18.45, -17.15);
    for (const x of [3.6, 4.95]) solid(stat, M.dark, x - 0.06, x + 0.06, 0, ROOF - 0.08, -18.42, -18.3);
  }

  // ================= STORE INTERIOR =================
  // Ceiling + light panels
  bb(stat, M.ceiling, -5.85, 13.85, 3.95, 4.0, -16.85, -7.15);
  for (let x = -4; x <= 12; x += 4) for (const z of [-9, -12, -14.5]) {
    bb(stat, M.galv, x - 0.65, x + 0.65, 3.92, 3.95, z - 0.35, z + 0.35);
    bb(stat, M.panelLight, x - 0.6, x + 0.6, 3.91, 3.93, z - 0.3, z + 0.3);
  }
  for (const [x, z] of [[-2.5, -10], [4, -10], [10.5, -10], [-0.5, -14], [7, -14], [11.5, -14.7], [-4.5, -15.3]]) {
    const l = new THREE.PointLight('#fff1dc', 14, 9, 1.8);
    l.position.set(x, 3.6, z); l.userData.base = 14; interiorLights.add(l);
  }

  // Interior partitions and doors
  const IW = M.interiorWall;
  wall('x', -13.5, -5.85, -3, FY, 3.95, IW, IW, 1, [{ a: -4.8, b: -3.7, y0: FY, y1: 2.4 }], 0.14);
  wall('z', -3, -16.85, -13.5, FY, 3.95, IW, IW, 1, [], 0.14);
  wall('x', -12.5, 9, 13.85, FY, 3.95, IW, IW, 1, [{ a: 9.5, b: 10.6, y0: FY, y1: 2.4 }], 0.14);
  wall('z', 9, -16.85, -12.5, FY, 3.95, IW, IW, -1, [], 0.14);
  swingDoor('restroom', 'x', -4.8, FY, -13.5, 1.1, 2.23, 1, -1);
  swingDoor('office', 'x', 9.5, FY, -12.5, 1.1, 2.23, 1, -1);
  swingDoor('rearExit', 'x', 13.1, FY, -17, 1.1, 2.23, -1, -1, 'steel');
  swingDoor('washAccess', 'z', 14, FY, -15.1, 1.1, 2.23, 1, 1, 'steel');
  plane(stat, signMat(textSign('RESTROOM', '#1f5fb8', '#fff'), 0.3, 0.5), 0.9, 0.22, -4.25, 2.65, -13.42);
  plane(stat, signMat(textSign('STAFF ONLY', '#c9161d', '#fff'), 0.3, 0.5), 0.9, 0.22, 10.05, 2.65, -12.42);
  plane(stat, signMat(textSign('EXIT', '#16803a', '#fff', 256, 128), 0.8, 1), 0.5, 0.25, 12.55, 2.7, -16.84);

  // Restroom fixtures
  solid(stat, M.porcelain, -5.7, -5.15, FY, FY + 0.45, -16.55, -15.9);
  rbox(stat, M.porcelain, 0.22, 0.55, 0.6, -5.72, FY + 0.72, -16.22, 0.06);
  add(stat, new THREE.TorusGeometry(0.2, 0.05, 8, 24), M.white, -5.35, FY + 0.48, -16.22, 0, Math.PI / 2);
  collide(-5.85, -5.3, FY, 1.05, -14.9, -14.2);
  rbox(stat, M.porcelain, 0.5, 0.16, 0.65, -5.6, 0.95, -14.55, 0.07);
  tube(stat, M.chrome, [[-5.78, 1.03, -14.55], [-5.72, 1.2, -14.55], [-5.55, 1.14, -14.55]], 0.022);
  cyl(stat, M.chrome, 0.03, 0.03, 0.75, -5.65, 0.52, -14.55);
  plane(stat, M.mirror, 0.6, 0.8, -5.84, 1.7, -14.55, Math.PI / 2);
  rbox(stat, M.white, 0.14, 0.35, 0.3, -5.78, 1.45, -13.9);

  // Retail products (instanced)
  const palette = ['#d7262e', '#f4b400', '#1a73e8', '#0f9d58', '#ff7b00', '#7b3fb5', '#eeeeee', '#00acc1', '#8d5524']
    .map(c => new THREE.Color(c));
  const boxItems = [], bottleItems = [];
  const item = (list, x, y, z, sx, sy, sz) =>
    list.push({ x, y, z, sx, sy, sz, c: palette[rng() * palette.length | 0] });

  function gondola(x0, x1, z) {
    collide(x0, x1, FY, 1.75, z - 0.42, z + 0.42);
    bb(stat, M.white, x0, x1, FY, 1.7, z - 0.03, z + 0.03);
    bb(stat, M.dark, x0, x1, FY, FY + 0.12, z - 0.4, z + 0.4);
    for (const x of [x0, x1]) rbox(stat, M.red, 0.07, 1.62, 0.86, x, FY + 0.81, z, 0.02);
    for (const y of [0.3, 0.72, 1.14, 1.54]) for (const s of [-1, 1]) {
      bb(stat, M.galv, x0, x1, y, y + 0.025, Math.min(z, z + s * 0.4), Math.max(z, z + s * 0.4));
      bb(stat, M.yellow, x0, x1, y - 0.015, y + 0.035, z + s * 0.4 - 0.008, z + s * 0.4 + 0.008);
      for (let x = x0 + 0.15; x < x1 - 0.12; x += 0.21) {
        const h = 0.18 + rng() * 0.16;
        if (y > 1.3 && rng() > 0.5) item(bottleItems, x, y + 0.155, z + s * 0.24, 0.07, 0.26, 0.07);
        else item(boxItems, x, y + 0.025 + h / 2, z + s * 0.23, 0.17, h, 0.2);
      }
    }
  }
  gondola(-4.4, -0.6, -9.5); gondola(-4.4, -0.6, -11.7); gondola(1.4, 6, -11.7); gondola(3.4, 7, -9.5);

  // Walk-up beverage coolers with working glass doors
  bb(stat, M.dark, -2.93, 6.1, FY, 0.45, -16.85, -15.75);
  bb(stat, M.dark, -2.93, 6.1, 2.55, 3.0, -16.85, -15.75);
  bb(stat, M.white, -2.93, 6.1, 0.45, 2.55, -16.85, -16.8);
  collide(-2.93, 6.1, FY, 3, -16.85, -15.8);
  plane(stat, signMat(textSign('ICE COLD DRINKS', '#0b4f9c', '#fff', 1024, 96), 0.6, 1), 8, 0.36, 1.55, 2.78, -15.74);
  for (let i = 0; i <= 6; i++) bb(stat, M.frame, -2.95 + i * 1.5, -2.89 + i * 1.5, 0.45, 2.55, -16.8, -15.75);
  for (let i = 0; i < 6; i++) {
    const x0 = -2.89 + i * 1.5;
    bb(stat, M.panelLight, x0, x0 + 0.03, 0.55, 2.45, -15.85, -15.82);
    for (const y of [0.5, 1.02, 1.54, 2.06]) {
      bb(stat, M.galv, x0, x0 + 1.44, y - 0.03, y, -16.75, -15.95);
      for (let x = x0 + 0.1; x < x0 + 1.4; x += 0.14)
        for (const z of [-16.1, -16.35]) item(bottleItems, x, y + 0.17, z, 0.1, 0.33, 0.1);
    }
    swingDoor(`cooler${i + 1}`, 'x', x0, 0.45, -15.76, 1.44, 2.1, 1, 1, 'glass');
  }

  // Coffee bar
  solid(stat, M.wood, 6.4, 8.85, FY, 1.05, -16.85, -16.0);
  bb(stat, M.black, 6.35, 8.9, 1.05, 1.1, -16.85, -15.95);
  for (const x of [6.8, 7.55]) {
    rbox(stat, M.steel, 0.55, 0.65, 0.45, x, 1.43, -16.5, 0.06);
    bb(stat, M.black, x - 0.18, x + 0.18, 1.2, 1.45, -16.28, -16.26);
    bb(stat, M.panelLight, x - 0.12, x + 0.12, 1.55, 1.65, -16.28, -16.265);
  }
  for (let i = 0; i < 5; i++) cyl(stat, M.white, 0.055, 0.04, 0.14 + i * 0.02, 8.05 + i * 0.16, 1.18 + i * 0.01, -16.25);
  plane(stat, signMat(textSign('FRESH COFFEE', '#4a2c17', '#ffd98a'), 0.5, 0.9), 2.2, 0.55, 7.6, 2.4, -16.83);

  // Checkout counter, registers, monitors, back wall rack
  solid(stat, M.wood, 10.4, 11.15, FY, 1.15, -11.2, -7.9);
  bb(stat, M.black, 10.32, 11.22, 1.15, 1.21, -11.28, -7.85);
  bb(stat, M.red, 10.37, 10.4, 0.75, 0.95, -11.2, -7.9);
  solid(stat, M.wood, 11.15, 12.4, FY, 1.15, -8.55, -7.9);
  const screenMat = glow('#4fb4ff', 0.8, 1.2, 'int');
  for (const z of [-10.3, -9]) {
    rbox(stat, M.dark, 0.35, 0.14, 0.4, 10.85, 1.28, z);
    rbox(stat, M.black, 0.05, 0.32, 0.45, 10.75, 1.55, z, 0.015);
    plane(stat, screenMat, 0.4, 0.27, 10.78, 1.55, z, Math.PI / 2);
    rbox(stat, M.dark, 0.1, 0.18, 0.09, 10.45, 1.3, z + 0.45);
  }
  for (let i = 0; i < 12; i++) item(boxItems, 10.55, 1.27, -8.75 + i * 0.065, 0.12, 0.12, 0.05);
  bb(stat, M.dark, 13.55, 13.85, 1.1, 3.0, -11.3, -8);
  for (let y = 1.25; y < 2.8; y += 0.3) {
    bb(stat, M.galv, 13.4, 13.55, y - 0.02, y, -11.25, -8.05);
    for (let z = -11.15; z < -8.1; z += 0.13) item(boxItems, 13.47, y + 0.1, z, 0.1, 0.2, 0.1);
  }
  plane(stat, logoMat, 0.6, 0.6, 13.83, 3.45, -9.6, -Math.PI / 2);

  // Office: desk, CCTV wall, lockers, stock racking
  solid(stat, M.wood, 9.1, 9.9, 0.83, 0.9, -16.4, -14.4);
  for (const z of [-16.3, -14.5]) bb(stat, M.dark, 9.15, 9.85, FY, 0.83, z, z + 0.05);
  for (const z of [-15.85, -14.95]) {
    rbox(stat, M.black, 0.05, 0.42, 0.66, 9.25, 1.2, z, 0.015);
    plane(stat, screenMat, 0.6, 0.36, 9.28, 1.2, z, Math.PI / 2);
    bb(stat, M.black, 9.22, 9.3, 0.9, 1.0, z - 0.06, z + 0.06);
  }
  rbox(stat, M.dark, 0.2, 0.03, 0.55, 9.65, 0.92, -15.4);
  chair(10.35, FY, -15.4, -Math.PI / 2);
  for (let i = 0; i < 3; i++) {
    const x = 9.2 + i * 0.55;
    solid(stat, M.blue, x, x + 0.53, FY, 2.1, -16.85, -16.35);
    for (let k = 0; k < 4; k++) bb(stat, M.black, x + 0.12, x + 0.41, 1.75 + k * 0.05, 1.77 + k * 0.05, -16.35, -16.34);
    bb(stat, M.chrome, x + 0.4, x + 0.44, 1.1, 1.25, -16.35, -16.33);
  }
  collide(13.2, 13.85, FY, 2.2, -13.85, -12.6);
  for (const y of [0.4, 1.05, 1.7]) {
    bb(stat, M.galv, 13.2, 13.85, y, y + 0.03, -13.85, -12.6);
    crate(13.5, y + 0.03, -13.55, M.blue); crate(13.5, y + 0.03, -12.95);
  }
  for (const x of [13.22, 13.8]) for (const z of [-13.83, -12.63]) bb(stat, M.dark, x, x + 0.04, FY, 2.2, z, z + 0.04);

  extinguisher(-5.6, FY, -12.6); extinguisher(8.7, FY, -12.2); extinguisher(13.5, FY, -16.5);
  crate(-5.3, FY, -16.6 + 3.8, M.red); crate(-5.3, FY + 0.34, -12.8, M.yellow);
  chair(-4.9, FY, -7.8, Math.PI * 0.8); chair(-3.6, FY, -7.8, Math.PI * 1.15);
  solid(stat, M.wood, -4.55, -3.95, 0.85, 0.9, -8.25, -7.65);
  cyl(stat, M.chrome, 0.04, 0.04, 0.7, -4.25, 0.5, -7.95);

  // ================= CAR WASH BAY =================
  const WR = 5.2;
  floor(M.concrete, 14.15, 20.15, 0.015, 0.035, -17.15, -6.85);
  const bayDoor = { a: 15, b: 19.2, y0: 0.02, y1: 3.8 };
  wall('x', -7, 14.15, 20.15, 0.02, WR, M.stucco, M.whitePanel, 1, [bayDoor]);
  wall('x', -17, 14.15, 20.15, 0.02, WR, M.stucco, M.whitePanel, -1, [bayDoor]);
  wall('z', 20, -16.85, -7.15, 0.02, WR, M.stucco, M.whitePanel, 1, [{ a: -14, b: -10, y0: 1.6, y1: 3 }]);
  windowUnit('z', 20, -14, -10, 1.6, 3, 1, 4);
  bb(stat, M.roofMembrane, 14.15, 20.15, WR, WR + 0.12, -17.15, -6.85);
  for (const [x0, x1, z0, z1] of [[14.1, 20.25, -7.05, -6.8], [14.1, 20.25, -17.2, -16.95], [20, 20.25, -17, -7]])
    bb(stat, M.red, x0, x1, WR + 0.12, WR + 0.5, z0, z1);
  for (const x of [14.85, 19.35]) bb(stat, M.red, x - 0.15, x + 0.15, 0.02, 3.95, -6.86, -6.74);
  bb(stat, M.red, 14.7, 19.5, 3.82, 4.05, -6.86, -6.72);
  plane(stat, signMat(textSign('CAR WASH', '#1f5fb8', '#fff', 768, 144)), 3.8, 0.72, 17.1, 4.55, -6.83);
  rollDoor('washFront', 15, 19.2, 0.035, 3.8, -7);
  rollDoor('washRear', 15, 19.2, 0.035, 3.8, -17);
  // Track, grate, brushes, spray arches
  for (const x of [15.85, 18.35]) bb(stat, M.yellow, x - 0.05, x + 0.05, 0.035, 0.09, -16.3, -7.7);
  for (let z = -16; z < -8; z += 0.18) bb(stat, M.dark, 16.8, 17.4, 0.035, 0.045, z, z + 0.08);
  function brush(x, z, mat) {
    const g = new THREE.Group(); g.position.set(x, 1.4, z);
    cyl(g, M.galv, 0.08, 0.08, 2.7, 0, 0, 0);
    for (let i = 0; i < 90; i++) {
      const a = i * 2.4, y = -1.2 + (i / 90) * 2.4;
      const s = rbox(g, mat, 0.42, 0.11, 0.04, Math.cos(a) * 0.22, y, Math.sin(a) * 0.22, 0.01);
      s.rotation.y = -a;
    }
    root.add(g); animated.push(dt => { g.rotation.y += dt * 2.5; });
    collide(x - 0.3, x + 0.3, 0, 2.8, z - 0.3, z + 0.3);
    bb(stat, M.galv, Math.min(x, x < 17 ? 14.15 : 19.85), Math.max(x, x < 17 ? 14.15 : 19.85), 2.85, 3, z - 0.08, z + 0.08);
  }
  brush(14.85, -10.5, M.blue); brush(19.3, -10.5, M.blue); brush(14.85, -12.2, M.red); brush(19.3, -12.2, M.red);
  for (const z of [-8.6, -15.8]) {
    tube(stat, M.chrome, [[14.45, 0.05, z], [14.45, 3, z], [15, 3.5, z], [19.2, 3.5, z], [19.7, 3, z], [19.7, 0.05, z]], 0.07, 80);
    for (let x = 15.3; x < 19; x += 0.45) cyl(stat, M.dark, 0.025, 0.045, 0.1, x, 3.4, z, 8);
  }
  rbox(stat, M.galv, 0.18, 0.7, 0.5, 14.25, 1.4, -8, 0.03);
  bb(stat, M.beacon, 14.33, 14.36, 1.55, 1.65, -8.05, -7.95);
  for (const z of [-9.5, -14]) {
    bb(stat, M.panelLight, 16.2, 18, WR - 0.06, WR - 0.02, z - 0.15, z + 0.15);
    const l = new THREE.PointLight('#dceeff', 25, 11, 1.8);
    l.position.set(17.1, 4.5, z); l.userData.base = 25; interiorLights.add(l);
  }
  bucket(14.6, -16.3, 0.035); barrel(19.45, -16.2); barrel(19.45, -15.5, M.white);

  // Exterior drive-through wash gantry
  for (const z of [-12.5, -10.5, -8.5]) {
    for (const x of [21.6, 25.6]) {
      solid(stat, M.blue, x - 0.18, x + 0.18, 0.02, 3.2, z - 0.25, z + 0.25);
      cyl(stat, M.white, 0.22, 0.22, 2.2, x + (x < 23 ? 0.4 : -0.4), 1.4, z, 14);
    }
    tube(stat, z === -10.5 ? M.white : M.blue, [[21.6, 3.1, z], [22.2, 3.8, z], [23.6, 4, z], [25, 3.8, z], [25.6, 3.1, z]], 0.19, 40);
  }
  for (const x of [21.6, 25.6]) bb(stat, M.white, x - 0.1, x + 0.1, 3, 3.15, -12.5, -8.5);
  plane(stat, signMat(textSign('AUTO WASH', '#ffffff', '#1f5fb8')), 2.6, 0.65, 23.6, 3.6, -8.25);

  // ================= FUEL CANOPY =================
  const CX0 = -21, CX1 = 2, CZ0 = 0, CZ1 = 11, CY = 4.8;
  bb(stat, M.whitePanel, CX0, CX1, CY, CY + 0.12, CZ0, CZ1);                 // soffit
  bb(stat, M.canopyDeck, CX0 + 0.2, CX1 - 0.2, CY + 0.55, CY + 0.62, CZ0 + 0.2, CZ1 - 0.2);
  for (let x = CX0 + 0.2; x <= CX1 - 0.1; x += 2.82) bb(stat, M.white, x, x + 0.14, CY + 0.62, CY + 0.76, CZ0 + 0.2, CZ1 - 0.2);
  bb(stat, M.white, CX0, CX1, CY + 0.62, CY + 0.76, 5.43, 5.57);
  const band = (mat, y0, y1, o) => {
    bb(stat, mat, CX0 - o, CX1 + o, y0, y1, CZ1, CZ1 + o);
    bb(stat, mat, CX0 - o, CX1 + o, y0, y1, CZ0 - o, CZ0);
    bb(stat, mat, CX0 - o, CX0, y0, y1, CZ0, CZ1);
    bb(stat, mat, CX1, CX1 + o, y0, y1, CZ0, CZ1);
  };
  band(M.white, CY, CY + 0.95, 0.12);
  band(M.red, CY + 0.08, CY + 0.32, 0.17); band(M.orange, CY + 0.32, CY + 0.43, 0.16);
  band(M.yellow, CY + 0.43, CY + 0.53, 0.15); band(M.red, CY + 0.95, CY + 1.03, 0.16);
  for (const [x, z, ry] of [[-17.5, CZ1 + 0.19, 0], [-1.5, CZ1 + 0.19, 0], [CX1 + 0.19, 5.5, Math.PI / 2], [CX0 - 0.19, 5.5, -Math.PI / 2], [-9.5, CZ0 - 0.19, Math.PI]])
    plane(stat, logoMat, 1.15, 1.15, x, CY + 0.55, z, ry);
  plane(stat, signMat(textSign('Shell', '#f2f2ee', '#c9161d', 384, 128, 0.8)), 1.6, 0.54, -15.7, CY + 0.7, CZ1 + 0.18);

  const pumpFace = signTexture(256, 512, ctx => {
    ctx.fillStyle = '#eeeeea'; ctx.fillRect(0, 0, 256, 512);
    ctx.fillStyle = '#c9161d'; ctx.fillRect(0, 0, 256, 90);
    drawShell(ctx, 128, 46, 34);
    ctx.fillStyle = '#10181c'; ctx.fillRect(28, 115, 200, 120);
    ctx.fillStyle = '#7dffb0'; ctx.font = 'bold 34px monospace';
    ctx.fillText('$  00.00', 45, 165); ctx.fillText('GAL 0.000', 45, 212);
    ['87', '89', '93'].forEach((g, i) => {
      ctx.fillStyle = ['#222', '#1f5fb8', '#c9161d'][i]; ctx.fillRect(30 + i * 70, 270, 56, 70);
      ctx.fillStyle = '#fff'; ctx.fillText(g, 39 + i * 70, 317);
    });
    ctx.fillStyle = '#555'; for (let i = 0; i < 12; i++) ctx.fillRect(70 + (i % 3) * 42, 365 + (i / 3 | 0) * 32, 32, 24);
  });
  const pumpMat = signMat(pumpFace, 0.1, 0.7);

  function pump(x, z) {
    solid(stat, M.white, x - 0.35, x + 0.35, 0.22, 1.95, z - 0.45, z + 0.45);
    rbox(stat, M.red, 0.82, 0.3, 1.02, x, 2.1, z, 0.08);
    rbox(stat, M.red, 0.76, 0.35, 0.96, x, 0.4, z, 0.05);
    for (const s of [-1, 1]) {
      plane(stat, pumpMat, 0.66, 1.32, x + s * 0.356, 1.22, z, s * Math.PI / 2);
      rbox(stat, M.black, 0.08, 0.2, 0.14, x + s * 0.2, 1.2, z + 0.5, 0.02);
      cyl(stat, M.chrome, 0.022, 0.022, 0.24, x + s * 0.2, 1.33, z + 0.55, 8, 0.9);
      tube(stat, M.rubber, [[x + s * 0.2, 1.9, z + 0.45], [x + s * 0.3, 1.2, z + 0.85], [x + s * 0.25, 0.5, z + 0.7], [x + s * 0.2, 1.1, z + 0.55]], 0.028, 36);
    }
  }
  for (const x of [-17, -9.5, -2]) {
    floor(M.concrete, x - 0.75, x + 0.75, 0.02, 0.22, 1.4, 9.6);
    for (const z of [2.4, 8.6]) {
      solid(stat, M.white, x - 0.22, x + 0.22, 0.22, CY, z - 0.22, z + 0.22);
      bb(stat, M.red, x - 0.27, x + 0.27, 0.22, 1.3, z - 0.27, z + 0.27);
      bb(stat, M.yellow, x - 0.28, x + 0.28, 1.3, 1.38, z - 0.28, z + 0.28);
    }
    pump(x, 4.2); pump(x, 6.8);
    for (const z of [1.1, 9.9]) for (const dx of [-0.55, 0.55]) {
      cyl(stat, M.yellow, 0.09, 0.09, 1, x + dx, 0.5, z);
      add(stat, new THREE.SphereGeometry(0.09, 12, 6), M.yellow, x + dx, 1, z);
      collide(x + dx - 0.1, x + dx + 0.1, 0, 1.05, z - 0.1, z + 0.1);
    }
    bucket(x + 0.45, 3.1, 0.22);
    pickable('trashcan', x - 0.4, 0.22, 7.8, 0.8, 8, g => {
      cyl(g, M.dark, 0.2, 0.18, 0.72, 0, 0.36, 0); cyl(g, M.red, 0.22, 0.22, 0.09, 0, 0.76, 0);
    });
    for (const z of [3, 8]) {
      bb(stat, M.galv, x - 0.5, x + 0.5, CY - 0.05, CY, z - 0.5, z + 0.5);
      bb(stat, M.canopyLight, x - 0.42, x + 0.42, CY - 0.07, CY - 0.04, z - 0.42, z + 0.42);
    }
    const l = new THREE.PointLight('#eaf2ff', 0, 14, 1.6);
    l.position.set(x, 4.3, 5.5); l.userData.base = 45; exteriorLights.add(l);
  }

  // ================= PRICE PYLON =================
  const priceTex = signTexture(512, 1024, ctx => {
    ctx.fillStyle = '#f4f4f0'; ctx.fillRect(0, 0, 512, 1024);
    drawShell(ctx, 256, 180, 145);
    ctx.fillStyle = '#c9161d'; ctx.fillRect(0, 340, 512, 110);
    ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.font = 'bold 90px Arial'; ctx.fillText('Shell', 256, 427);
    [['REGULAR', '3.49'], ['PLUS', '3.79'], ['V-POWER', '4.09'], ['DIESEL', '3.89']].forEach(([n, p], i) => {
      const y = 470 + i * 135;
      ctx.fillStyle = '#17181a'; ctx.fillRect(20, y, 472, 120);
      ctx.fillStyle = '#fff'; ctx.textAlign = 'left'; ctx.font = 'bold 44px Arial'; ctx.fillText(n, 36, y + 75);
      ctx.fillStyle = '#ff4a3d'; ctx.textAlign = 'right'; ctx.font = 'bold 82px monospace'; ctx.fillText(p, 478, y + 90);
    });
  });
  const priceMat = signMat(priceTex, 0.2, 1);
  for (const dx of [-0.8, 0.8]) solid(stat, M.galv, -23.5 + dx - 0.12, -23.5 + dx + 0.12, 0.02, 2, 14.9, 15.15);
  solid(stat, M.red, -24.85, -22.15, 1.8, 7, 14.82, 15.22);
  plane(stat, priceMat, 2.5, 5, -23.5, 4.4, 15.23);
  plane(stat, priceMat, 2.5, 5, -23.5, 4.4, 14.81, Math.PI);
  bb(stat, M.stone, -25, -22, 0.02, 0.5, 14.6, 15.45);

  // ================= VACUUMS, LAMPS, SERVICE YARD =================
  for (const x of [7.5, 10.5, 13.5, 16.5, 19.5]) {
    floor(M.concrete, x - 0.5, x + 0.5, 0.02, 0.16, 10.6, 11.6);
    solid(stat, M.blue, x - 0.28, x + 0.28, 0.16, 1.5, 10.85, 11.35);
    rbox(stat, M.yellow, 0.64, 0.3, 0.58, x, 1.65, 11.1, 0.1);
    plane(stat, signMat(textSign('VACUUM', '#fff', '#1f5fb8', 256, 96), 0.1, 0.6), 0.5, 0.19, x, 1.2, 10.84, Math.PI);
    cyl(stat, M.galv, 0.04, 0.04, 1.5, x, 2.4, 11.1, 8);
    tube(stat, M.dark, [[x, 3.1, 11.1], [x + 0.2, 3, 10.4], [x + 0.55, 1.6, 10.5], [x + 0.35, 0.8, 10.85]], 0.05, 40);
  }
  for (const [x, z] of [[-25.5, 19], [-25.5, -12], [5, 19], [25.5, 8], [25.5, -18]]) {
    solid(stat, M.dark, x - 0.11, x + 0.11, 0.02, 6.5, z - 0.11, z + 0.11);
    cyl(stat, M.concrete, 0.25, 0.3, 0.45, x, 0.25, z);
    const d = x < 0 ? 0.6 : -0.6;
    bb(stat, M.dark, Math.min(x, x + d), Math.max(x, x + d), 6.4, 6.5, z - 0.05, z + 0.05);
    rbox(stat, M.dark, 0.7, 0.16, 0.4, x + d, 6.42, z, 0.05);
    bb(stat, M.canopyLight, x + d - 0.28, x + d + 0.28, 6.31, 6.34, z - 0.15, z + 0.15);
    const l = new THREE.SpotLight('#ffe7bf', 0, 22, 1.05, 0.7, 1.5);
    l.position.set(x + d, 6.3, z); l.target.position.set(x + d * 4, 0, z);
    l.userData.base = 110; exteriorLights.add(l, l.target);
  }
  // Dumpster enclosure
  floor(M.concrete, -16, -9, 0.02, 0.05, -19.5, -14.5);
  solid(stat, M.stone, -16, -9, 0.02, 2, -19.7, -19.5);
  solid(stat, M.stone, -16.2, -16, 0.02, 2, -19.7, -14.5);
  solid(stat, M.stone, -9, -8.8, 0.02, 2, -19.7, -14.5);
  for (const x of [-14.2, -11]) {
    solid(stat, M.green, x - 1.2, x + 1.2, 0.25, 1.45, -19, -17.4);
    add(stat, new THREE.BoxGeometry(2.45, 0.08, 1.75), M.black, x, 1.55, -18.2, 0, 0.12);
    for (let dx = -1; dx <= 1; dx += 0.5) bb(stat, M.green, x + dx - 0.04, x + dx + 0.04, 0.3, 1.4, -17.4, -17.34);
    for (const dx of [-0.95, 0.95]) cyl(stat, M.rubber, 0.13, 0.13, 0.1, x + dx, 0.18, -17.55, 12, 0, Math.PI / 2);
  }
  // Perimeter fence behind wash
  for (let x = 14; x <= 26; x += 0.2) bb(stat, M.dark, x, x + 0.04, 0.2, 1.7, -20.4, -20.36);
  for (const y of [0.4, 1.5]) bb(stat, M.dark, 14, 26, y, y + 0.06, -20.41, -20.35);
  collide(14, 26, 0, 1.7, -20.45, -20.3);
  // Ice merchandiser + propane cage
  solid(stat, M.white, -5.6, -3.8, FY, 1.9, -6.8, -6.05);
  plane(stat, signMat(textSign('ICE', '#8fd3ff', '#08427c', 256, 128)), 1.5, 0.75, -4.7, 1.45, -6.04);
  rbox(stat, M.steel, 1.55, 0.75, 0.04, -4.7, 0.6, -6.03, 0.01);
  collide(-3.4, -1.6, FY, 1.6, -6.8, -6.15);
  for (let x = -3.4; x <= -1.6; x += 0.22) bb(stat, M.galv, x, x + 0.025, FY, 1.6, -6.18, -6.16);
  for (const y of [0.2, 0.85, 1.55]) bb(stat, M.galv, -3.4, -1.55, y, y + 0.04, -6.8, -6.16);
  for (const x of [-3.1, -2.5, -1.9]) { propane(x, 0.24, -6.48); propane(x, 0.89, -6.48); }
  extinguisher(-0.6, FY, -6.45);
  [[14.4, -5.2], [19.8, -5.2], [20.9, -6.6], [-10.5, -13.8], [3.6, 12.2], [4.3, 12.6]].forEach(([x, z]) => cone(x, z));
  barrel(-9.6, -15.2); barrel(-10.3, -15.1, M.red); crate(-15.3, 0.05, -15.2); toolbox(20.9, 0.02, -13.4);

  // ================= VEHICLES =================
  function car(x, z, ry, color) {
    const paintM = new THREE.MeshPhysicalMaterial({ color, metalness: 0.5, roughness: 0.28, clearcoat: 1 });
    const g = new THREE.Group(); g.position.set(x, 0.02, z); g.rotation.y = ry;
    const extrude = (pts, width, mat, bevel = 0.08) => {
      const s = new THREE.Shape(pts.map(p => new THREE.Vector2(...p)));
      const geo = new THREE.ExtrudeGeometry(s, { depth: width, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 3 });
      geo.translate(0, 0, -width / 2); add(g, geo, mat);
    };
    extrude([[-2.2, 0.4], [2.15, 0.4], [2.25, 0.75], [1.95, 0.95], [1, 1.05], [-2.1, 1.05], [-2.25, 0.8]], 1.72, paintM);
    extrude([[-1.7, 1.1], [1, 1.1], [0.35, 1.62], [-1.35, 1.62]], 1.56, M.carGlass, 0.05);
    rbox(g, paintM, 1.7, 0.1, 1.62, -0.5, 1.68, 0, 0.05);
    for (const s of [-1, 1]) {
      bb(g, paintM, -0.5, -0.4, 1.1, 1.65, s * 0.83 - 0.02, s * 0.83 + 0.02);
      rbox(g, paintM, 0.18, 0.13, 0.22, 0.9, 1.14, s * 0.98, 0.04);
      rbox(g, M.headlight, 0.08, 0.14, 0.42, 2.3, 0.78, s * 0.58, 0.03);
      rbox(g, M.tail, 0.08, 0.16, 0.38, -2.31, 0.85, s * 0.6, 0.03);
      for (const wx of [-1.4, 1.4]) {
        cyl(g, M.rubber, 0.38, 0.38, 0.26, wx, 0.38, s * 0.86, 24, Math.PI / 2);
        cyl(g, M.chrome, 0.23, 0.23, 0.28, wx, 0.38, s * 0.86, 10, Math.PI / 2);
        cyl(g, M.dark, 0.08, 0.08, 0.3, wx, 0.38, s * 0.86, 8, Math.PI / 2);
      }
    }
    rbox(g, M.black, 0.1, 0.22, 1, 2.3, 0.55, 0, 0.03);
    g.updateMatrixWorld(true);
    const b = new THREE.Box3().setFromObject(g);
    localBoxes.push(b); stat.add(g);
  }
  car(-13.2, 5.6, Math.PI / 2, '#2455a4');
  car(-5.8, 5, -Math.PI / 2, '#e8e8e4');
  car(6, -2.8, Math.PI / 2, '#b3151b');
  car(12, -2.8, Math.PI / 2, '#dadcd8');
  car(17.1, -1.5, Math.PI / 2, '#eeeeee');
  car(15, 8.5, -Math.PI / 2, '#8b9199');

  // ================= MERGE STATIC + INSTANCES =================
  function instanced(geo, list, rough) {
    const m = new THREE.InstancedMesh(geo, std('#ffffff', rough), list.length);
    const d = new THREE.Object3D();
    list.forEach((p, i) => {
      d.position.set(p.x, p.y, p.z); d.scale.set(p.sx, p.sy, p.sz); d.updateMatrix();
      m.setMatrixAt(i, d.matrix); m.setColorAt(i, p.c);
    });
    m.receiveShadow = true; root.add(m);
  }
  instanced(new THREE.BoxGeometry(1, 1, 1), boxItems, 0.65);
  instanced(new THREE.CylinderGeometry(0.3, 0.5, 1, 10), bottleItems, 0.2);

  stat.updateMatrixWorld(true);
  const buckets = new Map();
  stat.traverse(o => {
    if (!o.isMesh) return;
    const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    g.applyMatrix4(o.matrixWorld); g.clearGroups();
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    if (!buckets.has(o.material)) buckets.set(o.material, []);
    buckets.get(o.material).push(g);
    o.geometry.dispose();
  });
  for (const [mat, geos] of buckets) {
    const m = new THREE.Mesh(mergeGeometries(geos, false), mat);
    m.castShadow = !mat.transparent; m.receiveShadow = true;
    root.add(m); geos.forEach(g => g.dispose());
  }

  // ================= PLACEMENT + API =================
  const staticWorld = localBoxes.map(() => new THREE.Box3());
  colliders.push(...staticWorld);

  function place(position, rotationY = 0) {
    root.position.copy(position); root.rotation.y = rotationY;
    root.updateMatrixWorld(true);
    localBoxes.forEach((b, i) => staticWorld[i].copy(b).applyMatrix4(root.matrixWorld));
    refreshDoors(true);
  }
  function refreshDoors(force, dt = 0) {
    for (const d of doors) {
      const target = d.open ? 1 : 0;
      if (!force && d.t === target) continue;
      d.t = target > d.t ? Math.min(target, d.t + dt * 1.6) : Math.max(target, d.t - dt * 1.6);
      d.apply(THREE.MathUtils.smoothstep(d.t, 0, 1));
      d.pivot.updateMatrixWorld(true);
      d.leaves.forEach((leaf, i) => d.boxes[i].setFromObject(leaf));
    }
  }

  function setTimeOfDay(hour) {
    const day = THREE.MathUtils.smoothstep(hour, 5.5, 7.5) * (1 - THREE.MathUtils.smoothstep(hour, 17.5, 19.5));
    const night = 1 - day;
    interiorLights.children.forEach(l => { l.intensity = l.userData.base * (0.55 + 0.45 * night); });
    exteriorLights.children.forEach(l => { if (l.isLight) l.intensity = l.userData.base * night; });
    glowMats.forEach(g => { g.m.emissiveIntensity = THREE.MathUtils.lerp(g.day, g.night, night); });
  }

  scene.add(root);
  place(options.position ?? new THREE.Vector3(), options.rotationY ?? 0);
  setTimeOfDay(12);

  return {
    group: root,
    colliders,          // world-space Box3[]; door boxes update live
    walkables,          // meshes for downward raycasting
    doors, pickables,
    lights: { interior: interiorLights, exterior: exteriorLights },
    place, setTimeOfDay,
    update(dt) { refreshDoors(false, dt); animated.forEach(f => f(dt)); }
  };
}