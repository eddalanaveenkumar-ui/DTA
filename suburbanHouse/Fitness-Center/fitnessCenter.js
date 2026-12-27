import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/* =====================================================================
   PROCEDURAL PBR TEXTURES
   ===================================================================== */
function rng(seed) {
  return () => {
    seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const gray = v => `rgb(${v},${v},${v})`;

/** Builds map / normalMap / roughnessMap / metalnessMap that tile every `tile` metres. */
function pbr({ tile, color, rough = 0.8, metal = 0, strength = 2, size = 512, seed = 1, draw }) {
  const make = fill => {
    const c = document.createElement('canvas'); c.width = c.height = size;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.fillStyle = fill; g.fillRect(0, 0, size, size);
    return [c, g];
  };
  const [cc, c] = make(color), [hc, h] = make(gray(128));
  const [rc, r] = make(gray(Math.round(rough * 255))), [mc, m] = make(gray(Math.round(metal * 255)));
  const R = rng(seed);

  // Fine grain + broad weathering
  for (let i = 0; i < size * 14; i++) {
    const x = R() * size, y = R() * size, s = 1 + R() * 2, l = R() > 0.5;
    c.fillStyle = l ? 'rgba(255,255,255,0.045)' : 'rgba(0,0,0,0.06)'; c.fillRect(x, y, s, s);
    h.fillStyle = l ? 'rgba(255,255,255,0.10)' : 'rgba(0,0,0,0.10)'; h.fillRect(x, y, s, s);
  }
  for (let i = 0; i < 24; i++) {
    const x = R() * size, y = R() * size, rad = 20 + R() * 80;
    for (const [ctx, a] of [[c, 0.045], [r, 0.09]]) {
      const gr = ctx.createRadialGradient(x, y, 0, x, y, rad);
      gr.addColorStop(0, `rgba(60,55,45,${a})`); gr.addColorStop(1, 'rgba(60,55,45,0)');
      ctx.fillStyle = gr; ctx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    }
  }
  draw?.({ c, h, r, m, size, R });

  // Height -> tangent-space normal (wrapping Sobel)
  const src = h.getImageData(0, 0, size, size).data;
  const [nc, n] = make('#8080ff');
  const out = n.createImageData(size, size);
  const H = (x, y) => src[(((y + size) % size) * size + ((x + size) % size)) * 4] / 255;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const dx = (H(x - 1, y) - H(x + 1, y)) * strength;
    const dy = (H(x, y + 1) - H(x, y - 1)) * strength;
    const len = Math.hypot(dx, dy, 1), i = (y * size + x) * 4;
    out.data[i] = (dx / len * 0.5 + 0.5) * 255;
    out.data[i + 1] = (dy / len * 0.5 + 0.5) * 255;
    out.data[i + 2] = (1 / len * 0.5 + 0.5) * 255;
    out.data[i + 3] = 255;
  }
  n.putImageData(out, 0, 0);

  const tex = (canvas, srgb) => {
    const t = new THREE.CanvasTexture(canvas);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(1 / tile, 1 / tile);
    t.anisotropy = 8;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  return new THREE.MeshStandardMaterial({
    map: tex(cc, true), normalMap: tex(nc), roughnessMap: tex(rc), metalnessMap: tex(mc),
    roughness: 1, metalness: 1
  });
}

/** Panel joints / tile grout */
const joints = (nx, ny, stagger = false, w = 3) => ({ c, h, r, size }) => {
  const line = (x, y, lw, lh) => {
    c.fillStyle = 'rgba(0,0,0,0.28)'; c.fillRect(x, y, lw, lh);
    h.fillStyle = gray(40); h.fillRect(x, y, lw, lh);
    r.fillStyle = gray(240); r.fillRect(x, y, lw, lh);
  };
  for (let j = 0; j < ny; j++) {
    const y = j * size / ny;
    line(0, y, size, w);
    for (let i = 0; i < nx; i++) line((i + (stagger && j % 2 ? 0.5 : 0)) * size / nx, y, w, size / ny);
  }
};

function makeMaterials() {
  const std = (color, roughness = 0.6, metalness = 0, extra = {}) =>
    new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });
  const glow = (color, emissive, intensity) =>
    new THREE.MeshStandardMaterial({ color, emissive, emissiveIntensity: intensity, roughness: 0.4 });

  return {
    stucco: pbr({ tile: 3, color: '#cfcfcb', rough: 0.85, seed: 2, draw: joints(2, 2) }),
    charcoal: pbr({ tile: 2.4, color: '#3b4046', rough: 0.45, metal: 0.55, seed: 3, draw: joints(2, 3) }),
    drywall: pbr({ tile: 4, color: '#dedcd6', rough: 0.92, strength: 0.7, seed: 4 }),
    concrete: pbr({ tile: 3, color: '#aaa79f', rough: 0.9, seed: 5, draw: joints(2, 2) }),
    asphalt: pbr({ tile: 5, color: '#45474a', rough: 0.95, strength: 4, seed: 6 }),
    roofing: pbr({ tile: 6, color: '#77797a', rough: 0.95, seed: 7, draw: joints(1, 4) }),
    tile: pbr({ tile: 2.4, color: '#b9bec0', rough: 0.3, seed: 8, draw: joints(4, 4) }),
    carpet: pbr({ tile: 1.5, color: '#4d5663', rough: 1, strength: 4, seed: 9 }),
    rubber: pbr({ tile: 2, color: '#34363a', rough: 0.88, seed: 10, draw: (o) => {
      for (let i = 0; i < 2600; i++) {
        o.c.fillStyle = ['#777b80', '#8f3b35', '#585c60'][i % 3];
        o.c.fillRect(o.R() * o.size, o.R() * o.size, 2, 2);
      }
      joints(2, 2, false, 2)(o);
    } }),
    wood: pbr({ tile: 2.4, color: '#b08456', rough: 0.4, seed: 11, draw: (o) => {
      for (let i = 0; i < 16; i++) {
        o.c.fillStyle = `rgba(70,35,10,${o.R() * 0.22})`;
        o.c.fillRect(0, i * o.size / 16, o.size, o.size / 16);
        for (let k = 0; k < 14; k++) {
          o.c.fillStyle = 'rgba(80,45,20,0.25)';
          o.c.fillRect(o.R() * o.size, i * o.size / 16 + o.R() * 30, 40 + o.R() * 150, 1);
        }
      }
      joints(2, 16, true, 2)(o);
    } }),

    frame: std(0x22262b, 0.38, 0.75),
    steel: std(0xaeb3b8, 0.28, 0.95),
    black: std(0x141517, 0.55, 0.3),
    rubberPlain: std(0x1b1b1d, 0.92),
    red: std(0xb3231f, 0.4, 0.3),
    yellow: std(0xe4b416, 0.55),
    orange: std(0xe8611a, 0.6),
    blue: std(0x2b5f9e, 0.5, 0.2),
    green: std(0x2f6b43, 0.6, 0.15),
    white: std(0xeeeeea, 0.45),
    silver: std(0xc3c7cc, 0.25, 0.8),
    skin: std(0xb98566, 0.8),
    soil: std(0x3a2d22, 1),
    leaf: std(0x4d7332, 0.9, 0, { flatShading: true }),
    leaf2: std(0x6b8a3a, 0.9, 0, { flatShading: true }),
    bark: std(0x594435, 1),
    carGlass: std(0x1d2a36, 0.08, 0.8),
    mirror: std(0xdfe8ec, 0.03, 1),
    glass: new THREE.MeshPhysicalMaterial({
      color: 0x9fc3d6, roughness: 0.04, metalness: 0.1, transparent: true,
      opacity: 0.2, depthWrite: false, side: THREE.DoubleSide, envMapIntensity: 1.8
    }),
    // Emissives (driven by setTimeOfDay)
    lampIn: glow(0xffffff, 0xfff1d8, 1.4),
    lampOut: glow(0xfff2d0, 0xffc97a, 0.0),
    screen: glow(0x0b1820, 0x3fa9d8, 0.9),
    beacon: glow(0x550000, 0xff1a1a, 1.0)
  };
}

/* =====================================================================
   MAIN BUILDER
   Local space: +Z = front, origin = centre of footprint at grade.
   ===================================================================== */
export function createBuilding(scene, materials = {}, options = {}) {
  const opt = { site: true, people: true, position: new THREE.Vector3(), rotationY: 0, ...options };
  const M = { ...makeMaterials(), ...materials };

  const root = new THREE.Group(); root.name = 'FitnessCenter';
  const stat = new THREE.Group();       // merged by material at the end
  const doorsGroup = new THREE.Group();
  const lightsIn = new THREE.Group(); lightsIn.name = 'interiorLights';
  const lightsOut = new THREE.Group(); lightsOut.name = 'exteriorLights';
  root.add(stat, doorsGroup, lightsIn, lightsOut);

  const localColliders = [], colliders = [], walkables = [], pickables = [], doors = [];

  /* ---------- primitives ---------- */
  function add(geo, mat, x, y, z, parent = stat) {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.castShadow = !mat.transparent; m.receiveShadow = true;
    parent.add(m);
    return m;
  }
  /** Box with world-scaled planar UVs so textures stay continuous across pieces. */
  function box(w, h, d, mat, x, y, z, parent = stat) {
    const g = new THREE.BoxGeometry(w, h, d);
    const p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv;
    for (let i = 0; i < p.count; i++) {
      const px = p.getX(i) + x, py = p.getY(i) + y, pz = p.getZ(i) + z;
      if (Math.abs(n.getX(i)) > 0.5) uv.setXY(i, pz, py);
      else if (Math.abs(n.getY(i)) > 0.5) uv.setXY(i, px, pz);
      else uv.setXY(i, px, py);
    }
    return add(g, mat, x, y, z, parent);
  }
  const span = (x0, x1, y0, y1, z0, z1, mat, parent) =>
    box(x1 - x0, y1 - y0, z1 - z0, mat, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, parent);
  const rbox = (w, h, d, mat, x, y, z, parent, r = 0.04) =>
    add(new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2.1, h / 2.1, d / 2.1)), mat, x, y, z, parent);
  const cyl = (rt, rb, h, mat, x, y, z, parent, seg = 16) =>
    add(new THREE.CylinderGeometry(rt, rb, h, seg), mat, x, y, z, parent);
  const UP = new THREE.Vector3(0, 1, 0);
  function tube(a, b, r, mat, parent) {
    const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A);
    const m = cyl(r, r, d.length(), mat, 0, 0, 0, parent, 8);
    m.position.copy(A).addScaledVector(d, 0.5);
    m.quaternion.setFromUnitVectors(UP, d.normalize());
    return m;
  }
  function group(x, y, z, ry = 0, parent = stat) {
    const g = new THREE.Group(); g.position.set(x, y, z); g.rotation.y = ry; parent.add(g);
    return g;
  }
  const collide = (x0, x1, y0, y1, z0, z1) =>
    localColliders.push(new THREE.Box3(new THREE.Vector3(x0, y0, z0), new THREE.Vector3(x1, y1, z1)));
  /** Collider for an object-local footprint centred on a group. */
  function solid(g, w, h, d, ox = 0, oz = 0) {
    g.updateMatrix();
    const b = new THREE.Box3(new THREE.Vector3(ox - w / 2, 0, oz - d / 2), new THREE.Vector3(ox + w / 2, h, oz + d / 2));
    localColliders.push(b.applyMatrix4(g.matrix));
  }
  const walkMat = new THREE.MeshBasicMaterial({ visible: false });
  function walk(x0, x1, top, z0, z1) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, 0.04, z1 - z0), walkMat);
    m.position.set((x0 + x1) / 2, top - 0.02, (z0 + z1) / 2);
    m.name = 'walkable'; m.userData.walkable = true;
    root.add(m); walkables.push(m);
  }

  /* ---------- walls with real openings ----------
     axis 'x': runs along X at z=at. axis 'z': runs along Z at x=at.
     out: +1 / -1 = exterior side, 0 = interior partition.              */
  function wall({ axis, at, a, b, y0, y1, out = 0, mat = M.stucco, inner = M.drywall, t = 0.3, openings = [] }) {
    // piece in wall coordinates: u along wall, v height, n across wall
    const piece = (u0, u1, v0, v1, n0, n1, m) => axis === 'x'
      ? span(u0, u1, v0, v1, at + n0, at + n1, m)
      : span(at + n0, at + n1, v0, v1, u0, u1, m);
    const block = (u0, u1, v0, v1) => axis === 'x'
      ? collide(u0, u1, v0, v1, at - t / 2, at + t / 2)
      : collide(at - t / 2, at + t / 2, v0, v1, u0, u1);
    const solidPiece = (u0, u1, v0, v1) => {
      if (u1 - u0 < 0.01 || v1 - v0 < 0.01) return;
      if (out === 0) piece(u0, u1, v0, v1, -t / 2, t / 2, inner);
      else {
        piece(u0, u1, v0, v1, Math.min(0, out * t / 2), Math.max(0, out * t / 2), mat);
        piece(u0, u1, v0, v1, Math.min(0, -out * t / 2), Math.max(0, -out * t / 2), inner);
      }
      block(u0, u1, v0, v1);
    };
    let u = a;
    for (const o of [...openings].sort((p, q) => p.c - q.c)) {
      const l = o.c - o.w / 2, r = o.c + o.w / 2, sill = y0 + o.sill, head = y0 + o.head;
      solidPiece(u, l, y0, y1);
      solidPiece(l, r, y0, sill);
      solidPiece(l, r, head, y1);
      const f = 0.07, d = t / 2 + 0.04;
      // Jambs + head (frame is proud of the wall on both faces)
      piece(l, l + f, sill, head, -d, d, M.frame);
      piece(r - f, r, sill, head, -d, d, M.frame);
      piece(l, r, head - f, head, -d, d, M.frame);
      if (o.kind !== 'door') {
        piece(l, r, sill, sill + f, -d, d, M.frame);
        piece(o.c - 0.025, o.c + 0.025, sill, head, -0.04, 0.04, M.frame);
        piece(l, r, head - 0.55, head - 0.5, -0.04, 0.04, M.frame);
        piece(l + f, r - f, sill + f, head - f, -0.012, 0.012, M.glass);
        if (out) {
          piece(l - 0.08, r + 0.08, sill - 0.08, sill, Math.min(0, out * 0.3), Math.max(0, out * 0.3), M.concrete);
          piece(l - 0.05, r + 0.05, head, head + 0.09, Math.min(0, out * 0.26), Math.max(0, out * 0.26), M.frame);
        }
        block(l, r, sill, head);
      }
      u = r;
    }
    solidPiece(u, b, y0, y1);
  }

  /* ---------- curtain wall ---------- */
  function curtain(axis, at, a, b) {
    const piece = (u0, u1, v0, v1, n0, n1, m) => axis === 'x'
      ? span(u0, u1, v0, v1, at + n0, at + n1, m)
      : span(at + n0, at + n1, v0, v1, u0, u1, m);
    const count = Math.max(1, Math.round((b - a) / 1.6)), step = (b - a) / count;
    for (let i = 0; i <= count; i++) {
      const u = a + i * step;
      piece(u - 0.045, u + 0.045, 0.15, 8.55, -0.09, 0.11, M.frame);
    }
    for (const [v, h] of [[0.15, 0.14], [3.05, 0.08], [7.25, 0.08], [8.43, 0.12]])
      piece(a, b, v, v + h, -0.07, 0.09, M.frame);
    piece(a, b, 4.05, 4.4, -0.05, 0.07, M.charcoal);    // floor-line spandrel
    piece(a, b, 0.29, 4.05, -0.012, 0.012, M.glass);
    piece(a, b, 4.4, 8.43, -0.012, 0.012, M.glass);
    if (axis === 'x') collide(a, b, 0.15, 8.55, at - 0.1, at + 0.1);
    else collide(at - 0.1, at + 0.1, 0.15, 8.55, a, b);
  }

  /* =================================================================
     SHELL
     ================================================================= */
  // Ground slab and finishes
  for (const [x0, x1, z0, z1, m] of [
    [-18, -10, -9, 7, M.wood], [-10, 6, -9, 7, M.rubber], [-10, 6, 7, 9, M.rubber],
    [6, 12, -9, 9.6, M.tile], [12, 18, -9, -1, M.carpet], [12, 18, -1, 7, M.tile]
  ]) { span(x0, x1, 0, 0.15, z0, z1, m); walk(x0, x1, 0.15, z0, z1); }

  // Upper slab (stair void: x -9..-1.8, z -9..-6.8)
  for (const [x0, x1, z0, z1] of [
    [-18, -9, -9, 7], [-9, -1.8, -6.8, 7], [-1.8, 18, -9, 7], [-10, 6, 7, 9], [6, 12, 7, 9.6]
  ]) {
    span(x0, x1, 4.1, 4.3, z0, z1, M.drywall);
    span(x0, x1, 4.3, 4.35, z0, z1, M.rubber);
    walk(x0, x1, 4.35, z0, z1);
  }
  // Roof
  for (const [x0, x1, z0, z1] of [[-18, 18, -9, 7], [-10, 6, 7, 9], [6, 12, 7, 9.6]]) {
    span(x0, x1, 8.55, 8.7, z0, z1, M.drywall);
    span(x0, x1, 8.7, 8.8, z0, z1, M.roofing);
  }

  const win = (c, w = 1.7, sill = 1.0, head = 3.3) => ({ c, w, sill, head });
  const door = (c, w = 1.1, head = 2.5) => ({ c, w, sill: 0, head, kind: 'door' });

  for (const [y0, y1] of [[0.15, 4.35], [4.35, 8.8]]) {
    const ground = y0 < 1;
    // Left wing front + side
    wall({ axis: 'x', at: 7, a: -18.15, b: -10, y0, y1, out: 1, openings: [win(-16), win(-12.5)] });
    wall({ axis: 'z', at: -18, a: -9, b: 7, y0, y1, out: -1, openings: [-6, -2, 2, 5].map(c => win(c)) });
    // Right wing front + side
    wall({ axis: 'x', at: 7, a: 12, b: 18.15, y0, y1, out: 1, openings: [win(13.8), win(16.3)] });
    wall({ axis: 'z', at: 18, a: -9, b: 7, y0, y1, out: 1,
      openings: [-6, -2, 2, 5].map(c => win(c, 1.6, ground && c > -1 ? 2.2 : 1.0, 3.3)) });
    // Rear
    wall({ axis: 'x', at: -9, a: -18.15, b: 18.15, y0, y1, out: -1, openings: [
      win(-15), win(-12), win(0, 1.8, 1.4), ...(ground ? [door(3, 1.2)] : [win(3)]),
      win(9), win(15)
    ] });
    // Tower returns
    wall({ axis: 'z', at: 12, a: 7, b: 9.75, y0, y1, out: 1, mat: M.charcoal });
    wall({ axis: 'z', at: 6, a: 9, b: 9.75, y0, y1, out: -1, mat: M.charcoal });
  }

  // Sign tower front with recessed entrance
  const tw = { axis: 'x', at: 9.6, out: 1, mat: M.charcoal };
  wall({ ...tw, a: 6.15, b: 7.5, y0: 0.15, y1: 4.35 });
  wall({ ...tw, a: 10.5, b: 11.85, y0: 0.15, y1: 4.35 });
  wall({ ...tw, a: 7.5, b: 10.5, y0: 3.35, y1: 4.35 });
  wall({ ...tw, a: 6.15, b: 11.85, y0: 4.35, y1: 8.8 });
  wall({ axis: 'z', at: 7.42, a: 8.75, b: 9.45, y0: 0.15, y1: 3.2, t: 0.16, inner: M.charcoal });
  wall({ axis: 'z', at: 10.58, a: 8.75, b: 9.45, y0: 0.15, y1: 3.2, t: 0.16, inner: M.charcoal });
  span(7.5, 10.5, 3.2, 3.35, 8.5, 9.6, M.charcoal);   // soffit
  span(7.5, 10.5, 3.0, 4.1, 8.5, 8.7, M.charcoal);    // transom
  collide(7.5, 10.5, 3.0, 4.1, 8.5, 8.7);
  for (const x of [8.1, 9.9]) cyl(0.12, 0.12, 0.03, M.lampOut, x, 3.18, 9.15);
  // Tower crown
  span(6, 12, 8.8, 10.4, 9.35, 9.75, M.charcoal);
  span(6, 6.3, 8.8, 10.4, 6, 9.35, M.charcoal);
  span(11.7, 12, 8.8, 10.4, 6, 9.35, M.charcoal);
  span(6, 12, 8.8, 10.4, 6, 6.3, M.charcoal);
  span(5.92, 12.08, 10.4, 10.55, 5.92, 9.83, M.frame);
  // Red entrance portal
  for (const x of [7.46, 10.54]) span(x - 0.07, x + 0.07, 0.15, 3.42, 9.74, 9.86, M.red);
  span(7.39, 10.61, 3.3, 3.44, 9.74, 9.9, M.red);

  // Curtain wall
  curtain('x', 9, -10, 5.9);
  curtain('z', -10, 7.1, 9);

  // Roof fascia overhang + parapets with metal coping
  span(-10.6, 6, 8.55, 9.05, 8.8, 10.0, M.charcoal);
  span(-10.6, -10, 8.55, 9.05, 7, 8.8, M.charcoal);
  span(-10.6, 6, 9.05, 9.12, 8.75, 10.05, M.silver);
  for (let x = -9; x < 6; x += 2.5) cyl(0.11, 0.11, 0.03, M.lampOut, x, 8.54, 9.55);
  for (const [x0, x1, z0, z1] of [
    [-18.15, -10.6, 6.85, 7.15], [12, 18.15, 6.85, 7.15], [-18.15, 18.15, -9.15, -8.85],
    [-18.15, -17.85, -8.85, 6.85], [17.85, 18.15, -8.85, 6.85]
  ]) {
    span(x0, x1, 8.8, 9.3, z0, z1, M.stucco);
    span(x0 - 0.05, x1 + 0.05, 9.3, 9.38, z0 - 0.05, z1 + 0.05, M.frame);
  }
  // Plinth and floor bands
  for (const [x0, x1] of [[-18.2, -10], [12.15, 18.2]]) {
    span(x0, x1, 0.15, 0.55, 7.15, 7.22, M.charcoal);
    span(x0, x1, 4.15, 4.4, 7.15, 7.2, M.frame);
  }
  span(-18.22, -18.15, 4.15, 4.4, -9, 7, M.frame);
  span(18.15, 18.22, 4.15, 4.4, -9, 7, M.frame);

  // Interior columns behind the glass
  for (const x of [-9.4, -4.4, 0.6, 5.4]) {
    cyl(0.18, 0.18, 8.4, M.charcoal, x, 4.35, 8.25);
    cyl(0.25, 0.25, 0.12, M.steel, x, 0.21, 8.25);
    collide(x - 0.18, x + 0.18, 0.15, 8.55, 8.07, 8.43);
  }

  /* ---------- interior partitions + baseboards ---------- */
  const part = { y0: 0.15, y1: 4.1, t: 0.18 };
  wall({ ...part, axis: 'z', at: -10, a: -8.85, b: 7, openings: [door(0)] });
  wall({ ...part, axis: 'z', at: 12, a: -8.85, b: 6.85, openings: [door(-5), door(3)] });
  wall({ ...part, axis: 'x', at: -1, a: 12.09, b: 17.85 });
  for (const z of [-8.82, 6.82]) {
    span(-17.85, -10.1, 0.15, 0.27, z - 0.02, z + 0.02, M.frame);
    span(12.1, 17.85, 0.15, 0.27, z - 0.02, z + 0.02, M.frame);
  }
  for (const x of [-17.82, 17.82]) span(x - 0.02, x + 0.02, 0.15, 0.27, -8.85, 6.85, M.frame);

  /* =================================================================
     STAIR (24 risers) + guard rails
     ================================================================= */
  for (let i = 0; i < 24; i++) {
    const x1 = -1.8 - i * 0.3, x0 = x1 - 0.3, top = 0.15 + (i + 1) * 0.175;
    span(x0, x1 + 0.03, top - 0.06, top, -8.7, -6.85, M.wood);
    span(x0, x0 + 0.04, top - 0.23, top - 0.06, -8.7, -6.85, M.charcoal);
    span(x1 - 0.015, x1 + 0.035, top, top + 0.008, -8.7, -6.85, M.steel);
    walk(x0, x1, top, -8.75, -6.8);
    collide(x0, x1, 0.15, top + 1.0, -6.84, -6.76);
    if (i % 3 === 0) tube([x0, top, -6.82], [x0, top + 1.0, -6.82], 0.025, M.steel);
  }
  tube([-1.8, 1.25, -6.82], [-9, 5.45, -6.82], 0.04, M.steel);
  tube([-1.8, 1.25, -8.66], [-9, 5.45, -8.66], 0.035, M.steel);
  for (const z of [-8.73, -6.83]) tube([-1.8, 0.2, z], [-9, 4.2, z], 0.08, M.frame);
  span(-9.06, -8.98, 0.15, 3.6, -8.7, -6.85, M.drywall);       // under-stair closure
  collide(-9.08, -8.96, 0.15, 3.6, -8.7, -6.8);
  // Upper guard rails
  span(-9, -1.8, 4.4, 5.35, -6.79, -6.77, M.glass);
  tube([-9, 5.4, -6.78], [-1.8, 5.4, -6.78], 0.04, M.steel);
  collide(-9, -1.8, 4.35, 5.45, -6.82, -6.74);
  span(-1.79, -1.77, 4.4, 5.35, -8.85, -6.8, M.glass);
  tube([-1.78, 5.4, -8.85], [-1.78, 5.4, -6.78], 0.04, M.steel);
  collide(-1.82, -1.74, 4.35, 5.45, -8.85, -6.75);

  /* =================================================================
     DOORS
     ================================================================= */
  function doorLeaf(parent, w, h, frameMat, glazed) {
    if (glazed) {
      box(w, 0.14, 0.07, frameMat, w / 2, 0.07, 0, parent);
      box(w, 0.09, 0.07, frameMat, w / 2, h - 0.045, 0, parent);
      for (const x of [0.04, w - 0.04]) box(0.08, h, 0.07, frameMat, x, h / 2, 0, parent);
      box(w - 0.16, h - 0.23, 0.02, M.glass, w / 2, h / 2 + 0.02, 0, parent);
    } else {
      rbox(w - 0.02, h, 0.06, M.charcoal, w / 2, h / 2, 0, parent, 0.012);
      box(0.25, 0.6, 0.075, M.glass, w * 0.7, h * 0.68, 0, parent);
      box(w - 0.1, 0.22, 0.072, M.steel, w / 2, 0.16, 0, parent);
    }
    for (const z of [-0.08, 0.08])
      tube([w * 0.88, 0.95, z], [w * 0.88, 1.35, z], 0.022, M.steel, parent);
  }
  function registerDoor(name, targets, apply, leaves, slide) {
    const d = { name, open: false, t: 0, apply, slide,
      // leaves: [{object, w, h}] -> 4 collider segments per leaf
      leaves, boxes: leaves.flatMap(() => [0, 1, 2, 3].map(() => new THREE.Box3())) };
    d.toggle = () => { d.open = !d.open; };
    for (const target of targets) target.traverse(o => {
      o.userData.interactive = 'door';
      o.userData.doorName = name;
      o.userData.toggle = d.toggle;
    });
    doors.push(d);
  }
  function refreshDoor(d) {
    const m = new THREE.Matrix4();
    let k = 0;
    for (const { object, w, h } of d.leaves) {
      object.updateMatrix(); object.updateMatrixWorld(true);
      m.multiplyMatrices(root.matrixWorld, object.matrix);
      for (let i = 0; i < 4; i++, k++) {
        const b = d.boxes[k];
        if (!d.slide && d.t > 0.02 && d.t < 0.98) b.makeEmpty();   // never trap player mid-swing
        else {
          b.min.set(i * w / 4, 0, -0.05); b.max.set((i + 1) * w / 4, h, 0.05);
          b.applyMatrix4(m);
        }
      }
    }
  }
  function swingDoor(name, axis, at, c, w, swing, glazed = false) {
    const base = axis === 'x' ? 0 : -Math.PI / 2;
    const hinge = axis === 'x' ? group(c - w / 2, 0.15, at, base, doorsGroup)
                               : group(at, 0.15, c - w / 2, base, doorsGroup);
    doorLeaf(hinge, w - 0.08, 2.42, M.frame, glazed);
    registerDoor(name, [hinge], t => { hinge.rotation.y = base + swing * t * Math.PI / 2; },
      [{ object: hinge, w, h: 2.42 }], false);
  }
  swingDoor('studio', 'z', -10, 0, 1.1, -1);
  swingDoor('office', 'z', 12, -5, 1.1, 1);
  swingDoor('lockers', 'z', 12, 3, 1.1, 1);
  swingDoor('rearExit', 'x', -9, 3, 1.2, 1);
  {
    const L = group(7.5, 0.15, 8.6, 0, doorsGroup), R = group(9, 0.15, 8.6, 0, doorsGroup);
    doorLeaf(L, 1.5, 2.85, M.red, true);
    const inner = group(1.5, 0, 0, Math.PI, R);        // mirrored so handles meet
    doorLeaf(inner, 1.5, 2.85, M.red, true);
    registerDoor('entrance', [L, R], t => { L.position.x = 7.5 - 1.38 * t; R.position.x = 9 + 1.38 * t; },
      [{ object: L, w: 1.5, h: 2.85 }, { object: R, w: 1.5, h: 2.85 }], true);
  }

  /* =================================================================
     PICKABLE PROPS (each is ONE mesh, added straight to the scene)
     ================================================================= */
  const P = (geo, mat, pos = [0, 0, 0], rot = [0, 0, 0]) => {
    geo.applyQuaternion(new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)));
    geo.translate(...pos);
    return { geo, mat };
  };
  const C = (rt, rb, h, s = 14) => new THREE.CylinderGeometry(rt, rb, h, s);
  const B = (w, h, d) => new RoundedBoxGeometry(w, h, d, 2, Math.min(w, h, d) * 0.15);
  function pickable(name, parts, x, y, z, ry = 0, mass = 2) {
    const geos = parts.map(p => p.geo.index ? p.geo.toNonIndexed() : p.geo);
    const g = mergeGeometries(geos, true);
    g.computeBoundingBox();
    const c = g.boundingBox.getCenter(new THREE.Vector3());
    const s = g.boundingBox.getSize(new THREE.Vector3());
    g.translate(-c.x, -c.y, -c.z);
    const m = new THREE.Mesh(g, parts.map(p => p.mat));
    m.name = name; m.castShadow = m.receiveShadow = true;
    Object.assign(m.userData, { pickable: true, mass, halfHeight: s.y / 2,
      home: new THREE.Vector3(x, y + s.y / 2, z), homeRY: ry });
    scene.add(m); pickables.push(m);
    return m;
  }
  const dumbbell = (x, y, z, ry = 0) => pickable('dumbbell', [
    P(C(0.022, 0.022, 0.32), M.steel, [0, 0, 0], [0, 0, Math.PI / 2]),
    ...[-0.14, 0.14].map(o => P(C(0.085, 0.085, 0.09, 6), M.black, [o, 0, 0], [0, 0, Math.PI / 2]))
  ], x, y, z, ry, 8);
  const kettlebell = (x, y, z, mat = M.black) => pickable('kettlebell', [
    P(new THREE.SphereGeometry(0.14, 16, 12), mat),
    P(new THREE.TorusGeometry(0.085, 0.025, 8, 16), M.black, [0, 0.15, 0])
  ], x, y, z, 0, 16);
  const ball = (x, y, z, mat) => pickable('medicineBall', [
    P(new THREE.SphereGeometry(0.19, 20, 14), mat),
    P(new THREE.TorusGeometry(0.19, 0.012, 6, 32), M.black)
  ], x, y, z, 0, 5);
  const extinguisher = (x, y, z) => pickable('extinguisher', [
    P(C(0.09, 0.09, 0.45), M.red), P(C(0.035, 0.06, 0.08), M.black, [0, 0.26, 0]),
    P(B(0.16, 0.03, 0.03), M.black, [0.05, 0.31, 0])
  ], x, y, z, 0, 6);
  const cone = (x, y, z) => pickable('cone', [
    P(B(0.42, 0.05, 0.42), M.rubberPlain), P(C(0.03, 0.15, 0.65), M.orange, [0, 0.35, 0]),
    P(C(0.072, 0.092, 0.11), M.white, [0, 0.4, 0])
  ], x, y, z, 0, 2);
  const crate = (x, y, z, ry = 0) => pickable('crate', [
    P(B(0.6, 0.45, 0.45), M.wood),
    ...[-0.22, 0.22].map(o => P(B(0.05, 0.47, 0.47), M.frame, [o, 0, 0]))
  ], x, y, z, ry, 9);
  const bottle = (x, y, z) => pickable('bottle', [
    P(C(0.045, 0.045, 0.22), M.blue), P(C(0.02, 0.025, 0.05), M.white, [0, 0.135, 0])
  ], x, y, z, 0, 0.6);
  const chair = (x, y, z, ry = 0) => pickable('chair', [
    P(B(0.48, 0.07, 0.48), M.blue, [0, 0.46, 0]), P(B(0.48, 0.45, 0.06), M.blue, [0, 0.8, -0.22]),
    ...[[-0.2, -0.2], [0.2, -0.2], [-0.2, 0.2], [0.2, 0.2]].map(([a, b]) => P(C(0.022, 0.022, 0.45), M.steel, [a, 0.22, b]))
  ], x, y, z, ry, 6);
  const toolbox = (x, y, z) => pickable('toolbox', [
    P(B(0.5, 0.22, 0.24), M.red), P(new THREE.TorusGeometry(0.1, 0.018, 6, 16, Math.PI), M.black, [0, 0.11, 0])
  ], x, y, z, 0.3, 7);
  const barrel = (x, y, z) => pickable('barrel', [
    P(C(0.3, 0.3, 0.9, 24), M.blue),
    ...[-0.3, 0, 0.3].map(o => P(C(0.315, 0.315, 0.035, 24), M.steel, [0, o, 0]))
  ], x, y, z, 0, 20);

  /* =================================================================
     GYM EQUIPMENT & FURNITURE
     ================================================================= */
  function treadmill(x, y, z, ry = 0) {
    const g = group(x, y, z, ry);
    rbox(0.85, 0.18, 1.9, M.black, 0, 0.12, 0, g, 0.07);
    box(0.55, 0.02, 1.6, M.rubberPlain, 0, 0.22, -0.05, g);
    for (const s of [-0.37, 0.37]) {
      rbox(0.1, 0.05, 1.6, M.silver, s, 0.23, -0.05, g);
      tube([s, 0.2, 0.75], [s, 1.25, 0.9], 0.04, M.silver, g);
      tube([s, 1.0, 0.86], [s, 1.0, 0.25], 0.028, M.black, g);
    }
    rbox(0.82, 0.35, 0.12, M.black, 0, 1.33, 0.9, g);
    box(0.5, 0.24, 0.02, M.screen, 0, 1.35, 0.835, g);
    solid(g, 0.9, 1.4, 1.9);
  }
  function spinBike(x, y, z, ry = 0) {
    const g = group(x, y, z, ry);
    for (const s of [-0.5, 0.5]) rbox(0.55, 0.07, 0.1, M.black, 0, 0.04, s, g);
    tube([0, 0.07, -0.5], [0, 0.07, 0.5], 0.04, M.frame, g);
    const w = cyl(0.27, 0.27, 0.08, M.silver, 0, 0.4, 0.32, g, 28); w.rotation.z = Math.PI / 2;
    tube([0, 0.1, -0.3], [0, 0.85, -0.25], 0.045, M.red, g);
    tube([0, 0.45, -0.28], [0, 0.95, 0.38], 0.045, M.red, g);
    tube([0, 0.4, 0.32], [0, 1.1, 0.42], 0.035, M.frame, g);
    rbox(0.18, 0.07, 0.3, M.black, 0, 0.9, -0.27, g);
    tube([-0.25, 1.12, 0.45], [0.25, 1.12, 0.45], 0.025, M.black, g);
    box(0.2, 0.13, 0.03, M.screen, 0, 1.22, 0.44, g);
    solid(g, 0.6, 1.1, 1.2);
  }
  function elliptical(x, y, z, ry = 0) {
    const g = group(x, y, z, ry);
    rbox(0.7, 0.12, 1.7, M.black, 0, 0.08, 0, g);
    const f = cyl(0.32, 0.32, 0.22, M.silver, 0, 0.45, 0.55, g, 28); f.rotation.z = Math.PI / 2;
    for (const s of [-0.22, 0.22]) {
      rbox(0.16, 0.05, 0.4, M.rubberPlain, s, 0.3 + s * 0.3, -0.25, g);
      tube([s, 0.3 + s * 0.3, -0.25], [s, 0.45, 0.55], 0.025, M.frame, g);
      tube([s * 1.3, 0.4, 0.5], [s * 1.5, 1.6, 0.25], 0.028, M.silver, g);
    }
    tube([0, 0.45, 0.6], [0, 1.35, 0.7], 0.05, M.frame, g);
    rbox(0.35, 0.25, 0.08, M.black, 0, 1.45, 0.7, g);
    box(0.26, 0.17, 0.01, M.screen, 0, 1.45, 0.655, g);
    solid(g, 0.75, 1.5, 1.7);
  }
  function plate(g, x, y, z, r, mat = M.black) {
    const p = cyl(r, r, 0.06, mat, x, y, z, g, 28); p.rotation.z = Math.PI / 2;
  }
  function benchPress(x, y, z, ry = 0) {
    const g = group(x, y, z, ry);
    rbox(0.34, 0.1, 1.25, M.rubberPlain, 0, 0.48, 0, g);
    for (const s of [-0.45, 0.45]) tube([0, 0.45, s], [0, 0.05, s], 0.045, M.frame, g);
    for (const s of [-0.55, 0.55]) {
      tube([s, 0, -0.55], [s, 1.15, -0.55], 0.04, M.frame, g);
      tube([s, 0.04, -0.55], [s, 0.04, 0.45], 0.035, M.frame, g);
      plate(g, s * 1.4, 1.17, -0.52, 0.23); plate(g, s * 1.55, 1.17, -0.52, 0.18, M.red);
    }
    tube([-1.0, 1.17, -0.52], [1.0, 1.17, -0.52], 0.018, M.steel, g);
    solid(g, 1.8, 1.25, 1.35);
  }
  function squatRack(x, y, z, ry = 0) {
    const g = group(x, y, z, ry);
    for (const a of [-0.65, 0.65]) for (const b of [-0.6, 0.6]) {
      box(0.09, 2.4, 0.09, M.frame, a, 1.2, b, g);
      rbox(0.2, 0.03, 0.2, M.steel, a, 0.015, b, g);
    }
    for (const a of [-0.65, 0.65]) box(0.09, 0.09, 1.29, M.red, a, 2.38, 0, g);
    for (const b of [-0.6, 0.6]) box(1.39, 0.09, 0.09, M.red, 0, 2.38, b, g);
    tube([-1.05, 1.5, 0.65], [1.05, 1.5, 0.65], 0.018, M.steel, g);
    for (const s of [-0.82, -0.9, 0.82, 0.9]) plate(g, s, 1.5, 0.65, 0.23);
    solid(g, 1.5, 2.4, 1.4);
  }
  function cableStation(x, y, z, ry = 0) {
    const g = group(x, y, z, ry);
    for (const s of [-1.1, 1.1]) {
      rbox(0.4, 2.35, 0.5, M.frame, s, 1.18, 0, g);
      for (let i = 0; i < 10; i++) box(0.28, 0.07, 0.03, M.black, s, 0.3 + i * 0.085, 0.27, g);
      tube([s * 0.82, 2.0, 0.15], [s * 0.6, 1.1, 0.35], 0.008, M.steel, g);
      rbox(0.12, 0.05, 0.05, M.rubberPlain, s * 0.6, 1.1, 0.35, g);
    }
    tube([-1.1, 2.4, 0], [1.1, 2.4, 0], 0.06, M.frame, g);
    solid(g, 2.6, 2.45, 0.6);
  }
  function dumbbellRack(x, y, z, ry = 0) {
    const g = group(x, y, z, ry);
    for (const s of [-1.35, 0, 1.35]) box(0.08, 0.85, 0.5, M.frame, s, 0.43, 0, g);
    for (const h of [0.4, 0.82]) rbox(2.8, 0.06, 0.45, M.frame, 0, h, 0, g);
    for (let i = 0; i < 7; i++) for (const s of [-0.17, 0.17]) {   // static lower row
      const d = cyl(0.09, 0.09, 0.08, M.black, -1.15 + i * 0.38, 0.52, s, g, 6); d.rotation.x = Math.PI / 2;
    }
    g.updateMatrix();
    for (let i = 0; i < 6; i++) {                                  // top row is pickable
      const p = new THREE.Vector3(-1.1 + i * 0.44, 0.85, 0).applyMatrix4(g.matrix);
      dumbbell(p.x, p.y, p.z, ry + Math.PI / 2);
    }
    solid(g, 2.85, 0.85, 0.55);
  }
  function desk(x, y, z, ry, w = 1.8) {
    const g = group(x, y, z, ry);
    rbox(w, 0.06, 0.8, M.wood, 0, 0.76, 0, g);
    for (const s of [-w / 2 + 0.06, w / 2 - 0.06]) box(0.06, 0.74, 0.7, M.frame, s, 0.37, 0, g);
    rbox(0.65, 0.4, 0.04, M.black, 0, 1.12, 0.15, g);
    box(0.6, 0.35, 0.005, M.screen, 0, 1.12, 0.126, g);
    tube([0, 0.78, 0.17], [0, 0.95, 0.17], 0.025, M.black, g);
    rbox(0.45, 0.02, 0.16, M.black, 0, 0.8, -0.18, g);
    solid(g, w, 0.82, 0.8);
  }
  function lockerBank(x, y, z, ry, n) {
    const g = group(x, y, z, ry), w = 0.45;
    for (let i = 0; i < n; i++) {
      const u = (i - (n - 1) / 2) * w;
      rbox(w - 0.02, 1.9, 0.5, i % 4 === 0 ? M.red : M.charcoal, u, 1.05, 0, g, 0.015);
      for (let k = 0; k < 4; k++) box(0.25, 0.012, 0.01, M.black, u, 1.65 + k * 0.05, 0.255, g);
      rbox(0.03, 0.12, 0.03, M.steel, u + 0.14, 1.1, 0.265, g);
    }
    box(n * w, 0.1, 0.45, M.black, 0, 0.05, 0, g);
    solid(g, n * w, 2.0, 0.55);
  }
  function bench(x, y, z, ry = 0, w = 1.8) {
    const g = group(x, y, z, ry);
    for (let i = -1; i <= 1; i++) rbox(w, 0.05, 0.12, M.wood, 0, 0.45, i * 0.14, g);
    for (const s of [-w / 2 + 0.2, w / 2 - 0.2]) box(0.08, 0.43, 0.38, M.frame, s, 0.215, 0, g);
    solid(g, w, 0.48, 0.45);
  }
  function plant(x, y, z) {
    cyl(0.28, 0.2, 0.55, M.charcoal, x, y + 0.28, z);
    cyl(0.25, 0.25, 0.03, M.soil, x, y + 0.56, z);
    for (let i = 0; i < 9; i++) {
      const a = i * 2.4;
      add(new THREE.IcosahedronGeometry(0.2, 0), i % 2 ? M.leaf : M.leaf2,
        x + Math.cos(a) * 0.16, y + 0.75 + i * 0.07, z + Math.sin(a) * 0.16);
    }
    collide(x - 0.28, x + 0.28, y, y + 0.6, z - 0.28, z + 0.28);
  }
  function tv(x, y, z, ry) {
    const g = group(x, y, z, ry);
    rbox(1.6, 0.95, 0.07, M.black, 0, 0, 0, g);
    box(1.5, 0.85, 0.005, M.screen, 0, 0, 0.04, g);
  }

  const G = 0.15, U = 4.35;

  // --- Strength floor ---
  for (const x of [-7.5, -4.5]) benchPress(x, G, 4.6);
  squatRack(-7.5, G, 0.5); squatRack(-4.8, G, 0.5);
  cableStation(1.2, G, -3.2);
  dumbbellRack(-2, G, 6.6, Math.PI);
  dumbbellRack(-6, G, -4.6);
  span(-9.85, -9.83, 0.5, 3.0, 1.2, 6.5, M.mirror);
  [-1, -0.4, 0.2].forEach((x, i) => kettlebell(x, G, 2.2, [M.black, M.red, M.blue][i]));
  ball(1.3, G, 2.4, M.red); ball(1.8, G, 2.5, M.blue);
  for (const [x, z] of [[-3.2, 3], [2.6, -1], [-8.8, -2.5]]) bottle(x, G, z);
  extinguisher(5.6, G, -8.5);
  crate(4.9, G, -8.3); crate(4.9, G + 0.46, -8.3, 0.2); toolbox(0.3, G, -8.3);

  // --- Lobby / reception ---
  {
    const g = group(9.2, G, 1.5);
    rbox(3.4, 1.05, 0.5, M.charcoal, 0, 0.53, 0.3, g);
    rbox(3.6, 0.08, 0.75, M.wood, 0, 1.1, 0.3, g);
    box(3.0, 0.08, 0.02, M.red, 0, 0.8, 0.56, g);
    box(3.3, 0.04, 0.02, M.lampIn, 0, 0.08, 0.56, g);
    solid(g, 3.6, 1.15, 0.75, 0, 0.3);
  }
  desk(9.2, G, 0.9, 0, 2.2);
  chair(8.8, G, 0.0); chair(9.8, G, 0.0, 0.2);
  for (let i = 0; i < 3; i++) chair(11.3, G, 4.4 + i * 0.8, -Math.PI / 2);
  plant(6.7, G, 7.9); plant(11.3, G, 7.9);
  {
    const g = group(11.5, G, -2.5, -Math.PI / 2);          // retail shelving
    for (const h of [0.3, 0.9, 1.5, 2.1]) rbox(2.4, 0.05, 0.45, M.wood, 0, h, 0, g);
    for (const s of [-1.2, 1.2]) box(0.05, 2.2, 0.45, M.frame, s, 1.1, 0, g);
    for (let i = 0; i < 9; i++) for (const h of [0.45, 1.65])
      cyl(0.09, 0.09, 0.24, [M.blue, M.red, M.white][i % 3], -1 + i * 0.25, h, 0, g);
    solid(g, 2.45, 2.2, 0.5);
  }
  tv(9, 2.9, -8.8, 0);

  // --- Studio (left wing) ---
  span(-17.83, -17.81, 0.4, 0.9, -8.5, 6.5, M.wood);
  span(-16.5, -11.5, 0.35, 3.2, -8.83, -8.81, M.mirror);
  for (let i = 0; i < 3; i++) for (let k = 0; k < 3; k++)
    rbox(0.8, 0.03, 1.9, [M.blue, M.green, M.red][k], -16.2 + i * 2.2, 0.17, -5.5 + k * 3.6, stat, 0.01);
  [-16.8, -16.2, -15.6].forEach(x => ball(x, G, 6.2, M.green));
  tube([-17.6, 1.15, -7], [-17.6, 1.15, 4], 0.035, M.wood);

  // --- Office ---
  desk(15.5, G, -5.5, Math.PI / 2); chair(14.6, G, -5.5, Math.PI / 2);
  chair(16.5, G, -4.8, -Math.PI / 2);
  lockerBank(15, G, -8.5, 0, 6);
  plant(17.3, G, -1.7); extinguisher(12.4, G, -2);

  // --- Locker room ---
  lockerBank(15.2, G, -0.65, 0, 11);
  lockerBank(15.2, G, 6.55, Math.PI, 11);
  bench(15.2, G, 1.3); bench(15.2, G, 4.6);
  rbox(0.55, 0.85, 3, M.white, 17.5, 0.58, 3);                   // vanity
  span(17.82, 17.84, 1.2, 2.1, 1.5, 4.5, M.mirror);
  for (const z of [2.2, 3, 3.8]) cyl(0.2, 0.15, 0.08, M.steel, 17.45, 1.05, z);
  collide(17.2, 17.8, G, 1.1, 1.5, 4.5);
  bottle(15, 0.63, 1.3);

  // --- Upper floor: cardio deck (visible through glass) ---
  for (let x = -8.6; x < 5; x += 1.55) treadmill(x, U, 6.9);
  for (let x = -8.2; x < 5; x += 1.6) elliptical(x, U, 3.4);
  for (let x = -7.5; x < 4; x += 1.4) spinBike(x, U, 0);
  for (const x of [-16.5, -14.5, -12.5]) for (const z of [-4, -1.5, 1]) spinBike(x, U, z, Math.PI);
  cableStation(9, U, -8.3); benchPress(8, U, -3); benchPress(11, U, -3);
  dumbbellRack(15, U, -8.4);
  squatRack(15.5, U, -4);
  for (let i = 0; i < 3; i++) rbox(1.9, 0.04, 0.85, i % 2 ? M.blue : M.green, 15, U + 0.02, i * 1.6, stat, 0.01);
  [13, 13.6, 14.2].forEach(x => kettlebell(x, U, 5.6, M.yellow));
  ball(16.5, U, 5.5, M.red);
  bench(3.8, U, -5); bottle(3.8, U + 0.48, -5);
  for (const x of [-6, 0]) tv(x, 7.3, -6.5, 0);
  for (const x of [-6, 0]) tube([x, 7.75, -6.55], [x, 8.55, -6.55], 0.025, M.black);
  extinguisher(17.4, U, 6.3);

  /* =================================================================
     INTERIOR LIGHTING
     ================================================================= */
  for (const y of [4.07, 8.52]) for (let x = -16; x <= 16; x += 4) for (let z = -5; z <= 5; z += 5) {
    rbox(1.3, 0.05, 0.6, M.frame, x, y, z);
    box(1.2, 0.02, 0.5, M.lampIn, x, y - 0.03, z);
  }
  for (let x = -7.5; x <= 4; x += 3.8) {                    // hanging bay lights
    tube([x, 8.55, 6], [x, 7.75, 6], 0.012, M.black);
    cyl(0.1, 0.32, 0.22, M.black, x, 7.65, 6);
    cyl(0.28, 0.28, 0.02, M.lampIn, x, 7.53, 6);
  }
  function pointLight(parent, color, base, dist, x, y, z) {
    const l = new THREE.PointLight(color, base, dist, 1.8);
    l.position.set(x, y, z); l.userData.base = base; parent.add(l);
    return l;
  }
  for (const [x, z] of [[-14, -1], [-5, 2], [2, 2], [9, 3], [15, 2]]) pointLight(lightsIn, 0xfff0dc, 22, 13, x, 3.6, z);
  for (const [x, z] of [[-14, -1], [-5, 3], [2, 3], [13, 0]]) pointLight(lightsIn, 0xeef4ff, 26, 15, x, 7.6, z);

  /* =================================================================
     ROOF EQUIPMENT, PIPES, SIGNAGE
     ================================================================= */
  for (const [x, z] of [[-14, -3], [-5, -2], [3, -4], [15, -2]]) {
    const g = group(x, 8.8, z);
    for (const s of [-1, 1]) box(0.15, 0.2, 1.9, M.frame, s, 0.1, 0, g);
    rbox(2.6, 1.2, 1.8, M.silver, 0, 0.8, 0, g, 0.08);
    for (const s of [-0.6, 0.6]) {
      cyl(0.48, 0.48, 0.1, M.black, s, 1.44, 0, g, 28);
      for (let a = 0; a < 3; a++) box(0.9, 0.02, 0.05, M.steel, s, 1.5, 0, g).rotation.y = a * Math.PI / 3;
    }
    for (let i = 0; i < 9; i++) box(1.8, 0.035, 0.03, M.frame, 0, 0.4 + i * 0.09, 0.91, g);
  }
  span(-3.7, 1.6, 9.0, 9.5, -3.9, -3.3, M.silver);             // ductwork
  for (let x = -3.6; x < 1.7; x += 1.3) span(x, x + 0.08, 8.95, 9.55, -3.95, -3.25, M.steel);
  for (const [x, z] of [[-9, -6], [8, -6], [10, -1], [-11, 3]]) {
    cyl(0.14, 0.14, 0.7, M.steel, x, 9.15, z); cyl(0.26, 0.26, 0.12, M.silver, x, 9.56, z);
  }
  tube([-14, 9.0, -4], [-5, 9.0, -4], 0.06, M.yellow);
  cyl(0.08, 0.08, 0.3, M.frame, 11, 10.7, 7); 
  add(new THREE.SphereGeometry(0.13, 12, 8), M.beacon, 11, 10.93, 7);
  const beaconLight = pointLight(lightsOut, 0xff2020, 8, 9, 11, 11.1, 7);
  for (const x of [-17.6, 17.6]) {                              // downpipes
    tube([x, 0.2, -9.25], [x, 8.9, -9.25], 0.07, M.frame);
    for (const y of [1, 3.5, 6, 8]) box(0.2, 0.07, 0.14, M.steel, x, y, -9.2);
  }
  for (const x of [6.6, 7.4]) rbox(0.6, 0.9, 0.22, M.silver, x, 1.3, -9.27);   // meters
  tube([7, 1.75, -9.28], [7, 4.5, -9.28], 0.035, M.steel);

  function sign(lines, w, h, x, y, z, color, ry = 0, depth = 6) {
    const cv = document.createElement('canvas');
    cv.width = 1024; cv.height = Math.round(1024 * h / w);
    const c = cv.getContext('2d');
    const lh = cv.height / lines.length;
    c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = color;
    c.font = `900 ${Math.floor(lh * 0.86)}px "Arial Narrow", "Roboto Condensed", Arial, sans-serif`;
    lines.forEach((t, i) => c.fillText(t, 512, lh * (i + 0.53), 990));
    const map = new THREE.CanvasTexture(cv);
    map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
    const face = new THREE.MeshStandardMaterial({ map, alphaTest: 0.5, roughness: 0.35,
      emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0.15 });
    const side = new THREE.MeshStandardMaterial({ map, alphaTest: 0.5, color: 0x777777, metalness: 0.7, roughness: 0.3 });
    const g = group(x, y, z, ry);
    for (let i = 0; i < depth; i++)                             // stacked layers = extruded letters
      add(new THREE.PlaneGeometry(w, h), i === depth - 1 ? face : side, 0, 0, i * 0.012, g).castShadow = i === 0;
    return face;
  }
  const signMats = [
    sign(['FITNESS', 'CENTER'], 4.8, 2.3, 9, 7.9, 9.77, '#ffffff'),
    sign(['FITNESS CENTER'], 3.0, 0.42, 9, 3.85, 9.77, '#e3322b', 0, 4)
  ];

  /* =================================================================
     SITE
     ================================================================= */
  function car(x, z, ry, paint) {
    const g = group(x, 0.02, z, ry);
    const profile = (pts, width, mat, bevel) => {
      const s = new THREE.Shape(pts.map(p => new THREE.Vector2(...p)));
      const geo = new THREE.ExtrudeGeometry(s, { depth: width, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 3 });
      geo.translate(0, 0, -width / 2); geo.rotateY(-Math.PI / 2);
      add(geo, mat, 0, 0, 0, g);
    };
    profile([[-2.15, 0.38], [2.1, 0.38], [2.2, 0.72], [1.25, 0.95], [-1.55, 1.0], [-2.2, 0.9]], 1.62, paint, 0.1);
    profile([[-1.4, 1.02], [1.1, 1.02], [0.35, 1.48], [-0.75, 1.5]], 1.5, M.carGlass, 0.05);
    rbox(1.5, 0.08, 1.15, paint, 0, 1.53, -0.2, g);
    for (const a of [-0.88, 0.88]) for (const b of [-1.4, 1.4]) {
      const t = cyl(0.35, 0.35, 0.24, M.rubberPlain, a, 0.35, b, g, 28); t.rotation.z = Math.PI / 2;
      const r = cyl(0.21, 0.21, 0.26, M.silver, a, 0.35, b, g, 10); r.rotation.z = Math.PI / 2;
    }
    for (const a of [-0.55, 0.55]) {
      rbox(0.35, 0.12, 0.05, M.white, a, 0.72, 2.27, g);
      rbox(0.35, 0.12, 0.05, M.red, a, 0.8, -2.29, g);
      rbox(0.18, 0.12, 0.1, paint, a * 1.75, 1.05, 0.95, g);
    }
    solid(g, 1.9, 1.55, 4.5);
  }
  function bicycle(x, z, paint) {
    const g = group(x, G, z, Math.PI / 2);                     // local X = bike length
    g.rotation.y = Math.PI / 2 - 0.15;
    for (const s of [-0.55, 0.55]) {
      add(new THREE.TorusGeometry(0.33, 0.025, 8, 32), M.rubberPlain, s, 0.355, 0, g);
      for (let a = 0; a < 4; a++) {
        const c = Math.cos(a * Math.PI / 4) * 0.31, n = Math.sin(a * Math.PI / 4) * 0.31;
        tube([s - c, 0.355 - n, 0], [s + c, 0.355 + n, 0], 0.004, M.steel, g);
      }
    }
    const pts = [[-0.55, 0.355], [-0.08, 0.32], [-0.2, 0.82], [0.35, 0.8], [0.55, 0.355]];
    for (const [i, j] of [[0, 1], [0, 2], [1, 2], [1, 3], [2, 3], [3, 4]])
      tube([...pts[i], 0], [...pts[j], 0], 0.02, paint, g);
    tube([0.35, 0.8, 0], [0.32, 0.98, 0], 0.018, M.steel, g);
    tube([0.32, 0.98, -0.22], [0.32, 0.98, 0.22], 0.016, M.black, g);
    rbox(0.22, 0.05, 0.11, M.black, -0.21, 0.88, 0, g);
  }
  function tree(x, z, s = 1) {
    const R = rng(Math.round(x * 31 + z * 17));
    cyl(0.1 * s, 0.18 * s, 2.6 * s, M.bark, x, 1.3 * s, z);
    for (let i = 0; i < 16; i++) {
      const px = x + (R() - 0.5) * 2.2 * s, py = (2.5 + R() * 2.2) * s, pz = z + (R() - 0.5) * 2.2 * s;
      add(new THREE.IcosahedronGeometry((0.45 + R() * 0.4) * s, 1), i % 3 ? M.leaf : M.leaf2, px, py, pz);
    }
    collide(x - 0.2, x + 0.2, 0, 3, z - 0.2, z + 0.2);
  }
  function shrubBed(x0, x1, z0, z1) {
    const R = rng(Math.round(x0 * 7 + 500));
    span(x0, x1, 0.15, 0.3, z0, z1, M.concrete);
    span(x0 + 0.1, x1 - 0.1, 0.3, 0.32, z0 + 0.1, z1 - 0.1, M.soil);
    for (let x = x0 + 0.35; x < x1 - 0.2; x += 0.55) {
      const m = add(new THREE.IcosahedronGeometry(0.25 + R() * 0.12, 1), R() > 0.5 ? M.leaf : M.leaf2,
        x, 0.48, (z0 + z1) / 2 + (R() - 0.5) * 0.25);
      m.scale.y = 0.8;
    }
    collide(x0, x1, 0, 0.7, z0, z1);
  }
  function lampPost(x, z) {
    cyl(0.18, 0.2, 0.4, M.concrete, x, 0.2, z);
    cyl(0.06, 0.09, 4.6, M.frame, x, 2.5, z);
    rbox(0.55, 0.14, 0.35, M.frame, x, 4.85, z);
    box(0.45, 0.03, 0.27, M.lampOut, x, 4.77, z);
    pointLight(lightsOut, 0xffc98a, 45, 16, x, 4.6, z);
    collide(x - 0.15, x + 0.15, 0, 4.9, z - 0.15, z + 0.15);
  }
  function person(x, z, ry, shirt) {
    const g = group(x, G, z, ry);
    for (const s of [-0.11, 0.11]) {
      tube([s, 0, s], [s * 0.8, 0.85, 0], 0.075, M.charcoal, g);
      tube([s * 2.1, 1.38, 0], [s * 2.6, 0.82, -s], 0.05, M.skin, g);
    }
    add(new THREE.CapsuleGeometry(0.2, 0.42, 4, 12), shirt, 0, 1.17, 0, g).scale.z = 0.65;
    add(new THREE.SphereGeometry(0.14, 16, 12), M.skin, 0, 1.68, 0, g);
    add(new THREE.SphereGeometry(0.145, 16, 8, 0, Math.PI * 2, 0, 1.3), M.black, 0, 1.7, -0.01, g);
  }

  if (opt.site) {
    // Paving
    for (const [x0, x1, z0, z1, m, top] of [
      [-22, -18, -12, 13.5, M.concrete, G], [-18, -10, 7, 13.5, M.concrete, G],
      [-10, 6, 9, 13.5, M.concrete, G], [6, 12, 9.6, 13.5, M.concrete, G],
      [12, 18, 7, 13.5, M.concrete, G], [18, 22, -12, 13.5, M.concrete, G],
      [-18, 18, -12, -9, M.concrete, G], [-24, 24, 13.5, 29, M.asphalt, 0.02]
    ]) { span(x0, x1, 0, top, z0, z1, m); walk(x0, x1, top, z0, z1); }
    span(-22, 22, 0.02, 0.17, 13.38, 13.55, M.concrete);       // curb
    for (let x = -21; x <= 21; x += 3) span(x - 0.06, x + 0.06, 0.021, 0.025, 14.2, 19.2, M.white);
    for (let x = -18; x <= 18; x += 3) span(x - 0.06, x + 0.06, 0.021, 0.025, 23.5, 28.5, M.white);
    car(-7.5, 16.6, Math.PI, M.silver); car(4.5, 16.8, Math.PI, M.white);
    car(13.5, 16.6, 0, M.charcoal); car(-13.5, 26, 0, M.white); car(10.5, 26, Math.PI, M.blue);

    shrubBed(-17.8, -10.6, 7.5, 8.5);
    shrubBed(-9.8, -3, 12, 12.9);
    shrubBed(12.5, 17.8, 7.5, 8.5);
    shrubBed(-1, 4.8, 9.5, 10.3);

    // Bike rack + bikes
    for (let i = 0; i < 6; i++) {
      const x = -17 + i * 0.9;
      tube([x, G, 10.4], [x, 1.0, 10.4], 0.03, M.steel);
      tube([x, 1.0, 10.4], [x, 1.0, 11.2], 0.03, M.steel);
      tube([x, 1.0, 11.2], [x, G, 11.2], 0.03, M.steel);
      if (i < 5) bicycle(x + 0.3, 10.8, [M.red, M.black, M.blue, M.silver, M.green][i]);
    }
    collide(-17.2, -12.2, G, 1.1, 10.2, 11.5);

    bench(3, G, 11.5); bench(14.8, G, 9.8);
    for (const x of [-20, -2, 15, 21]) lampPost(x, 12.7);
    for (const [x, z, s] of [[-21, 5, 1.1], [-21, -3, 1.3], [-21, -10, 1], [21, 7, 1],
      [21, 0, 1.2], [21, -8, 1.1], [-20, 11, 0.8], [19.5, 11.5, 0.8]]) tree(x, z, s);
    for (const x of [6.5, 11.5]) {                             // bollards
      cyl(0.1, 0.1, 0.9, M.steel, x, 0.6, 12.9); collide(x - 0.1, x + 0.1, 0, 1.05, 12.8, 13);
    }

    // Rear service yard (inferred)
    const d = group(-7, G, -10.7);
    rbox(2.4, 1.3, 1.3, M.green, 0, 0.8, 0, d, 0.08);
    for (const s of [-0.6, 0.6]) rbox(1.18, 0.09, 1.38, M.black, s, 1.5, 0, d);
    for (const s of [-0.9, 0.9]) cyl(0.12, 0.12, 1.1, M.rubberPlain, s, 0.12, 0, d).rotation.x = Math.PI / 2;
    solid(d, 2.5, 1.6, 1.4);
    for (let x = -18; x <= 18; x += 2) if (x < 0 || x > 6) tube([x, G, -11.9], [x, 1.9, -11.9], 0.05, M.frame);
    for (const [x0, x1] of [[-18, 0], [8, 18]]) {
      for (const y of [0.45, 1.75]) span(x0, x1, y, y + 0.06, -11.93, -11.87, M.frame);
      for (let x = x0; x < x1; x += 0.16) span(x, x + 0.025, 0.35, 1.85, -11.915, -11.885, M.frame);
      collide(x0, x1, 0, 1.9, -12, -11.8);
    }
    barrel(9.5, G, -10.3); barrel(10.2, G, -10.5); crate(11.3, G, -10.2, 0.4);
    cone(4.8, G, -10.5); cone(-2.5, 0.02, 14.6); cone(1.5, 0.02, 14.6);

    if (opt.people) {
      person(-4, 11.2, Math.PI / 2, M.red); person(1.2, 12, -Math.PI / 2, M.blue);
      person(10.8, 11.4, Math.PI, M.black); person(16, 14.8, -1.2, M.white);
    }
  }
  // Wall-pack exterior lights
  for (const [x, y, z] of [[3, 3.2, -9.22], [-14, 3.6, 7.22], [15, 3.6, 7.22]]) {
    rbox(0.35, 0.22, 0.14, M.frame, x, y, z);
    box(0.28, 0.08, 0.15, M.lampOut, x, y - 0.11, z);
    pointLight(lightsOut, 0xffc98a, 10, 8, x, y - 0.3, z + Math.sign(z) * 0.4);
  }
  pointLight(lightsOut, 0xffdfb0, 12, 7, 9, 3.0, 9.4);          // entrance

  /* =================================================================
     MERGE STATIC GEOMETRY (one draw call per material)
     ================================================================= */
  root.updateMatrixWorld(true);
  const buckets = new Map();
  stat.traverse(o => {
    if (!o.isMesh) return;
    const key = `${o.material.uuid}|${o.castShadow}`;
    if (!buckets.has(key)) buckets.set(key, { mat: o.material, cast: o.castShadow, geos: [] });
    const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    g.applyMatrix4(o.matrixWorld);
    buckets.get(key).geos.push(g);
    o.geometry.dispose();
  });
  stat.clear();
  for (const { mat, cast, geos } of buckets.values()) {
    const mesh = new THREE.Mesh(mergeGeometries(geos, false), mat);
    mesh.castShadow = cast; mesh.receiveShadow = true;
    stat.add(mesh);
    geos.forEach(g => g.dispose());
  }
  scene.add(root);

  /* =================================================================
     PLACEMENT, TIME OF DAY, UPDATE
     ================================================================= */
  /** Move/rotate the whole building. Mutates `colliders` in place. Call before gameplay. */
  function place(position, rotationY = 0) {
    root.position.copy(position); root.rotation.y = rotationY;
    root.updateMatrixWorld(true);
    colliders.length = 0;
    const quarter = Math.abs(Math.sin(rotationY * 2)) < 1e-4;
    for (const b of localColliders) {
      // At odd angles, subdivide so AABBs stay tight around walls
      const nx = quarter ? 1 : Math.ceil((b.max.x - b.min.x) / 0.4) || 1;
      const nz = quarter ? 1 : Math.ceil((b.max.z - b.min.z) / 0.4) || 1;
      const dx = (b.max.x - b.min.x) / nx, dz = (b.max.z - b.min.z) / nz;
      for (let i = 0; i < nx; i++) for (let k = 0; k < nz; k++) {
        const s = b.clone();
        s.min.x = b.min.x + i * dx; s.max.x = s.min.x + dx;
        s.min.z = b.min.z + k * dz; s.max.z = s.min.z + dz;
        colliders.push(s.applyMatrix4(root.matrixWorld));
      }
    }
    for (const d of doors) { refreshDoor(d); colliders.push(...d.boxes); }
    for (const p of pickables) {
      p.position.copy(p.userData.home).applyMatrix4(root.matrixWorld);
      p.rotation.set(0, p.userData.homeRY + rotationY, 0);
    }
  }

  let night = 0;
  function setTimeOfDay(hour) {
    const day = THREE.MathUtils.smoothstep(hour, 5.5, 8) * (1 - THREE.MathUtils.smoothstep(hour, 17, 19.5));
    night = 1 - day;
    lightsIn.children.forEach(l => { l.intensity = l.userData.base * (0.3 + 0.7 * night); });
    lightsOut.children.forEach(l => { l.intensity = l.userData.base * night; });
    M.lampIn.emissiveIntensity = 0.8 + night * 1.4;
    M.lampOut.emissiveIntensity = night * 3;
    M.screen.emissiveIntensity = 0.6 + night * 0.5;
    signMats.forEach(m => { m.emissiveIntensity = 0.08 + night * 0.9; });
  }

  let time = 0;
  function update(dt) {
    time += dt;
    for (const d of doors) {
      const target = d.open ? 1 : 0;
      if (d.t === target) continue;
      d.t = THREE.MathUtils.clamp(d.t + Math.sign(target - d.t) * dt * 1.6, 0, 1);
      d.apply(d.t * d.t * (3 - 2 * d.t));
      refreshDoor(d);
    }
    const on = Math.sin(time * 4) > 0.6;
    M.beacon.emissiveIntensity = on ? 3 : 0.2;
    beaconLight.intensity = on ? beaconLight.userData.base * night : 0;
  }

  const ray = new THREE.Raycaster(), centre = new THREE.Vector2();
  /** Call on E. Toggles the door under the crosshair (walls occlude). */
  function interact(camera, maxDistance = 3.5) {
    ray.setFromCamera(centre, camera); ray.far = maxDistance;
    const hit = ray.intersectObjects([stat, doorsGroup], true)
      .find(h => h.object.userData.interactive || !h.object.material.transparent);
    if (hit?.object.userData.interactive !== 'door') return false;
    hit.object.userData.toggle();
    return true;
  }

  place(opt.position, opt.rotationY);
  setTimeOfDay(12);

  return {
    group: root, colliders, walkables, pickables, doors,
    lights: { interior: lightsIn, exterior: lightsOut },
    spawnPoint: () => new THREE.Vector3(9, 0.15, 12.2).applyMatrix4(root.matrixWorld),
    place, setTimeOfDay, update, interact
  };
}