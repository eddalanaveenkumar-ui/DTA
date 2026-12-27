import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

/* =====================================================================
   PROCEDURAL PBR TEXTURES
===================================================================== */
let seed = 1337;
const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
const rr = (a, b) => a + rand() * (b - a);

function canvas(size) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  return [c, c.getContext('2d', { willReadFrequently: true })];
}

// Tileable speckle noise
function speckle(ctx, size, count, rMin, rMax, styleFn) {
  for (let i = 0; i < count; i++) {
    const x = rand() * size, y = rand() * size, r = rr(rMin, rMax);
    ctx.fillStyle = styleFn();
    for (const ox of [-size, 0, size]) for (const oy of [-size, 0, size]) {
      if (x + ox < -r || x + ox > size + r || y + oy < -r || y + oy > size + r) continue;
      ctx.beginPath(); ctx.arc(x + ox, y + oy, r, 0, Math.PI * 2); ctx.fill();
    }
  }
}

// Sobel filter: height canvas -> tangent-space normal map
function normalFromHeight(src, strength) {
  const n = src.width;
  const h = src.getContext('2d').getImageData(0, 0, n, n).data;
  const [c, ctx] = canvas(n);
  const out = ctx.createImageData(n, n);
  const H = (x, y) => h[(((y + n) % n) * n + ((x + n) % n)) * 4] / 255;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const dx = (H(x + 1, y) - H(x - 1, y)) * strength;
    const dy = (H(x, y + 1) - H(x, y - 1)) * strength;
    const len = Math.hypot(dx, dy, 1), i = (y * n + x) * 4;
    out.data[i] = (-dx / len * 0.5 + 0.5) * 255;
    out.data[i + 1] = (dy / len * 0.5 + 0.5) * 255;
    out.data[i + 2] = (1 / len * 0.5 + 0.5) * 255;
    out.data[i + 3] = 255;
  }
  ctx.putImageData(out, 0, 0);
  return c;
}

/**
 * tile = real-world size (metres) covered by one texture repeat.
 * All geometry in this file uses metre-based UVs.
 */
function pbr({ size = 512, tile = 2, base, rough = 0.85, metal = 0, strength = 2, draw }) {
  const [cm, m] = canvas(size), [ch, h] = canvas(size), [cr, r] = canvas(size), [cmt, mt] = canvas(size);
  const gray = v => `rgb(${v},${v},${v})`;
  m.fillStyle = base; m.fillRect(0, 0, size, size);
  h.fillStyle = gray(128); h.fillRect(0, 0, size, size);
  r.fillStyle = gray(Math.round(rough * 255)); r.fillRect(0, 0, size, size);
  mt.fillStyle = gray(Math.round(metal * 255)); mt.fillRect(0, 0, size, size);
  draw?.({ m, h, r, mt, size });

  const tex = (cv, srgb) => {
    const t = new THREE.CanvasTexture(cv);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(1 / tile, 1 / tile);
    t.anisotropy = 8;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  return new THREE.MeshStandardMaterial({
    map: tex(cm, true),
    normalMap: tex(normalFromHeight(ch, strength)),
    roughnessMap: tex(cr), roughness: 1,
    metalnessMap: tex(cmt), metalness: 1,
  });
}

function stuccoDraw(dark, light) {
  return ({ m, h, size }) => {
    speckle(m, size, 500, 10, 60, () => `rgba(${dark},${rr(0.01, 0.035)})`);
    speckle(m, size, 5000, 0.6, 2.2, () => `rgba(${rand() > 0.5 ? dark : light},0.12)`);
    speckle(h, size, 900, 5, 18, () => `rgba(${rand() > 0.5 ? '255,255,255' : '0,0,0'},0.12)`);
    speckle(h, size, 9000, 0.8, 3, () => `rgba(${rand() > 0.5 ? '255,255,255' : '0,0,0'},0.3)`);
  };
}

function plankDraw(colors, count, vertical) {
  return ({ m, h, r, size }) => {
    if (vertical) for (const c of [m, h, r]) { c.save(); c.translate(size, 0); c.rotate(Math.PI / 2); }
    const ph = size / count;
    for (let i = 0; i < count; i++) {
      m.fillStyle = colors[i % colors.length];
      m.fillRect(0, i * ph, size, ph);
      for (let g = 0; g < 45; g++) {               // wood grain
        const y = i * ph + rand() * ph, amp = rr(0, 4), ph0 = rand() * 6;
        for (const [ctx, style] of [[m, `rgba(30,12,4,${rr(0.05, 0.25)})`], [h, 'rgba(0,0,0,0.18)']]) {
          ctx.strokeStyle = style; ctx.lineWidth = rr(0.5, 2); ctx.beginPath();
          for (let x = 0; x <= size; x += 16) ctx.lineTo(x, y + Math.sin((x / size) * Math.PI * 4 + ph0) * amp);
          ctx.stroke();
        }
      }
      m.fillStyle = 'rgba(20,8,2,0.7)'; m.fillRect(0, i * ph, size, 2);
      h.fillStyle = '#000'; h.fillRect(0, i * ph, size, 4);
      r.fillStyle = `rgba(255,255,255,${rr(0, 0.15)})`; r.fillRect(0, i * ph, size, ph);
    }
    if (vertical) for (const c of [m, h, r]) c.restore();
  };
}

function gridDraw(colors, nx, ny, grout, gap = 6, offset = false) {
  return ({ m, h, r, size }) => {
    const w = size / nx, t = size / ny;
    m.fillStyle = grout; m.fillRect(0, 0, size, size);
    h.fillStyle = '#333'; h.fillRect(0, 0, size, size);
    r.fillStyle = '#eee'; r.fillRect(0, 0, size, size);
    for (let j = 0; j < ny; j++) for (let i = -1; i < nx; i++) {
      const x = i * w + (offset && j % 2 ? w / 2 : 0) + gap / 2, y = j * t + gap / 2;
      m.fillStyle = colors[Math.floor(rand() * colors.length)];
      m.fillRect(x, y, w - gap, t - gap);
      h.fillStyle = '#999'; h.fillRect(x, y, w - gap, t - gap);
      r.fillStyle = '#999'; r.fillRect(x, y, w - gap, t - gap);
    }
    speckle(m, size, 3500, 0.5, 3, () => `rgba(40,25,15,${rr(0.04, 0.16)})`);
    speckle(h, size, 2500, 0.5, 2, () => 'rgba(0,0,0,0.25)');
  };
}

function createMaterials(overrides) {
  seed = 1337;
  const M = {
    stucco: pbr({ size: 1024, tile: 2.5, base: '#eee7d8', rough: 0.92, strength: 2.2, draw: stuccoDraw('120,96,62', '255,252,240') }),
    trim: pbr({ tile: 1.5, base: '#f3eee1', rough: 0.8, strength: 1, draw: stuccoDraw('130,110,80', '255,255,250') }),
    paint: pbr({ tile: 2, base: '#e9dfcc', rough: 0.9, strength: 0.7, draw: stuccoDraw('140,110,70', '255,248,230') }),
    garageWood: pbr({ size: 1024, tile: 1.6, base: '#6a3c1e', rough: 0.55, draw: plankDraw(['#714120', '#66391c', '#784724', '#5e331a'], 8, true) }),
    wood: pbr({ tile: 1.2, base: '#5a341d', rough: 0.5, draw: plankDraw(['#5c351d', '#53301a', '#663c21'], 5) }),
    floorWood: pbr({ size: 1024, tile: 2, base: '#8a5a34', rough: 0.45, strength: 1.2, draw: plankDraw(['#8d5c35', '#80512e', '#976640', '#845630'], 12) }),
    fence: pbr({ tile: 1.5, base: '#8c623f', rough: 0.9, draw: plankDraw(['#91664200', '#8b603d', '#99704b', '#805838'], 9, true) }),
    saltillo: pbr({ tile: 1.8, base: '#b0663f', rough: 0.7, draw: gridDraw(['#b4663d', '#a95c36', '#bd7248', '#a35633'], 6, 6, '#cdb99b') }),
    bathTile: pbr({ tile: 1.2, base: '#dfe3df', rough: 0.2, draw: gridDraw(['#e5e8e3', '#d9dfda', '#cfd9d8'], 8, 8, '#a9aca6', 4) }),
    concrete: pbr({ tile: 3, base: '#bcb7ad', rough: 0.9, draw: stuccoDraw('70,62,50', '235,230,220') }),
    paver: pbr({ tile: 1.6, base: '#b9ab98', rough: 0.85, draw: gridDraw(['#bdaf9b', '#afa18e', '#c6b9a5'], 4, 8, '#8b8173', 5, true) }),
    asphalt: pbr({ tile: 3, base: '#55565a', rough: 0.95, draw: stuccoDraw('0,0,0', '170,170,170') }),
    grass: pbr({ tile: 2, base: '#5d7a36', rough: 1, strength: 3, draw: ({ m, h, size }) => {
      speckle(m, size, 9000, 0.6, 3, () => `hsl(${rr(68, 100)},${rr(35, 55)}%,${rr(20, 40)}%)`);
      speckle(h, size, 6000, 0.6, 2, () => `rgba(255,255,255,${rr(0.2, 0.7)})`);
    } }),
    iron: pbr({ size: 256, tile: 0.5, base: '#1b1a19', rough: 0.45, metal: 0.8, draw: ({ m, mt, size }) => {
      speckle(m, size, 200, 1, 5, () => 'rgba(90,50,25,0.25)');
      speckle(mt, size, 200, 1, 5, () => 'rgba(0,0,0,0.5)');
    } }),
    metal: pbr({ size: 256, tile: 1, base: '#9a9d9f', rough: 0.4, metal: 0.9, draw: stuccoDraw('40,40,40', '230,230,230') }),
    fabric: pbr({ size: 256, tile: 0.6, base: '#b9a78a', rough: 1, draw: gridDraw(['#bcab8e', '#b3a184', '#c2b194'], 64, 64, '#9d8d73', 1) }),
    fabricRed: pbr({ size: 256, tile: 0.6, base: '#8e3f2c', rough: 1, draw: gridDraw(['#93422e', '#863a29', '#9c4a34'], 64, 64, '#6d2e20', 1) }),
    linen: pbr({ size: 256, tile: 1, base: '#f4f1ea', rough: 0.95, draw: stuccoDraw('120,110,95', '255,255,255') }),
    cardboard: pbr({ size: 256, tile: 0.8, base: '#a98255', rough: 0.95, draw: stuccoDraw('70,45,20', '210,180,135') }),
    terracotta: pbr({ size: 256, tile: 0.8, base: '#ad5c38', rough: 0.85, draw: stuccoDraw('75,30,15', '225,160,120') }),
    roofBase: pbr({ tile: 1.3, base: '#8f442a', rough: 0.85, draw: gridDraw(['#9a4a2d', '#8a3f27', '#a65836'], 6, 4, '#4e2517', 8, true) }),
  };
  M.roofBase.side = THREE.DoubleSide;
  // Barrel tiles use 0..1 UVs + per-instance tint
  M.tile = M.terracotta.clone();
  M.tile.color.set(0xffffff);
  M.tile.side = THREE.DoubleSide;
  M.glass = new THREE.MeshPhysicalMaterial({ color: 0xaecbd6, roughness: 0.04, metalness: 0, transparent: true,
    opacity: 0.26, side: THREE.DoubleSide, depthWrite: false, clearcoat: 1, envMapIntensity: 1.6 });
  M.ceramic = new THREE.MeshPhysicalMaterial({ color: 0xf5f5f1, roughness: 0.12, clearcoat: 1 });
  M.brass = new THREE.MeshStandardMaterial({ color: 0xb08d4a, metalness: 1, roughness: 0.3 });
  M.red = new THREE.MeshStandardMaterial({ color: 0xb3211b, roughness: 0.35, metalness: 0.3 });
  M.plastic = new THREE.MeshStandardMaterial({ color: 0x33553d, roughness: 0.6 });
  M.black = new THREE.MeshStandardMaterial({ color: 0x0c0c0d, roughness: 0.35 });
  M.leaf = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, side: THREE.DoubleSide });
  M.screen = new THREE.MeshStandardMaterial({ color: 0x0a1420, emissive: 0x4b8fd0, emissiveIntensity: 0.9 });
  M.bulb = new THREE.MeshStandardMaterial({ color: 0xfff1d0, emissive: 0xffc16b, emissiveIntensity: 1 });
  M.lamp = M.bulb.clone();          // exterior bulbs, dimmed separately
  M.fire = new THREE.MeshStandardMaterial({ color: 0x331100, emissive: 0xff6a14, emissiveIntensity: 1.4 });
  return Object.assign(M, overrides);
}

/* =====================================================================
   BUILDING
===================================================================== */
export function createBuilding(scene, materials = {}, options = {}) {
  const M = createMaterials(materials);
  const group = new THREE.Group();
  group.name = 'MediterraneanHouse';
  group.position.copy(options.position ?? new THREE.Vector3());
  group.rotation.y = options.rotationY ?? 0;   // use multiples of PI/2 (AABB colliders)

  const colliders = [];   // { local: Box3, world: Box3, on: bool }
  const walkableMeshes = [], doors = [], pickables = [];
  const interiorLights = new THREE.Group(), exteriorLights = new THREE.Group();
  interiorLights.name = 'interiorLights'; exteriorLights.name = 'exteriorLights';
  group.add(interiorLights, exteriorLights);

  /* ------------------------------ helpers ------------------------------ */
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const V2 = (x, y) => new THREE.Vector2(x, y);

  function add(mesh, parent = group, cast = true) {
    mesh.castShadow = cast; mesh.receiveShadow = true; parent.add(mesh); return mesh;
  }
  // Box centred at (x,y,z) with metre-scaled UVs
  function box(w, h, d, mat, x, y, z, parent = group) {
    const g = new THREE.BoxGeometry(w, h, d);
    const uv = g.attributes.uv;
    [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]].forEach(([a, b], f) => {
      for (let i = f * 4; i < f * 4 + 4; i++) uv.setXY(i, uv.getX(i) * a, uv.getY(i) * b);
    });
    const m = new THREE.Mesh(g, mat); m.position.set(x, y, z);
    return add(m, parent);
  }
  // Box defined by min/max extents
  const block = (x0, x1, y0, y1, z0, z1, mat, parent) =>
    box(x1 - x0, y1 - y0, z1 - z0, mat, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, parent);
  const soft = (w, h, d, mat, x, y, z, parent = group, r = 0.05) => {
    const m = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 2.1, h / 2.1, d / 2.1)), mat);
    m.position.set(x, y, z); return add(m, parent);
  };
  const cyl = (rt, rb, h, mat, x, y, z, parent = group, seg = 16) => {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), mat);
    m.position.set(x, y, z); return add(m, parent);
  };
  const sphere = (r, mat, x, y, z, parent = group) => {
    const m = new THREE.Mesh(new THREE.SphereGeometry(r, 14, 10), mat);
    m.position.set(x, y, z); return add(m, parent);
  };
  function rod(a, b, r, mat, parent = group) {
    const d = b.clone().sub(a);
    const m = cyl(r, r, d.length(), mat, 0, 0, 0, parent, 8);
    m.position.copy(a).addScaledVector(d, 0.5);
    m.quaternion.setFromUnitVectors(V(0, 1, 0), d.normalize());
    return m;
  }
  function collide(x0, x1, y0, y1, z0, z1) {
    const c = { local: new THREE.Box3(V(x0, y0, z0), V(x1, y1, z1)), world: new THREE.Box3(), on: true };
    colliders.push(c); return c;
  }
  const walk = m => (walkableMeshes.push(m), m);
  const floor = (x0, x1, top, z0, z1, mat, th = 0.2) => walk(block(x0, x1, top - th, top, z0, z1, mat));

  /* ---------------------------- arch profiles --------------------------- */
  // Points from bottom-left, over the head, to bottom-right (centred on u=0)
  function archPts(w, sill, head, kind = 'flat') {
    const rise = kind === 'round' ? Math.min(w / 2, head - sill) : kind === 'seg' ? Math.min(0.32, w * 0.16) : 0;
    const spring = head - rise, pts = [V2(-w / 2, sill)];
    if (rise) for (let i = 0; i <= 20; i++) {
      const a = Math.PI * (1 - i / 20);
      pts.push(V2(Math.cos(a) * w / 2, spring + Math.sin(a) * rise));
    } else pts.push(V2(-w / 2, head), V2(w / 2, head));
    pts.push(V2(w / 2, sill));
    return pts;
  }
  function extrude(shape, depth, mat, parent = group, bevel = 0) {
    const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: bevel > 0, bevelSize: bevel,
      bevelThickness: bevel, bevelSegments: 2, curveSegments: 20 });
    return add(new THREE.Mesh(g, mat), parent);
  }
  // Moulding around an opening. Closed ring for windows, U shape for doors.
  function ring(w, sill, head, kind, t, depth, mat, parent, z, isDoor = false) {
    const inner = archPts(w, sill, head, kind);
    const outer = archPts(w + t * 2, isDoor ? sill : sill - t, head + t, kind);
    let s;
    if (isDoor) s = new THREE.Shape(outer.concat(inner.slice().reverse()));
    else { s = new THREE.Shape(outer); s.holes.push(new THREE.Path(inner)); }
    const m = extrude(s, depth, mat, parent, 0.008);
    m.position.z = z;
    return m;
  }

  /* -------------------------------- walls ------------------------------- */
  // Local frame on a wall: x = along wall, y = up, z = outward
  function frame(axis, at, u, y, out) {
    const g = new THREE.Group();
    g.position.set(axis === 'x' ? u : at, y, axis === 'x' ? at : u);
    g.rotation.y = axis === 'x' ? (out > 0 ? 0 : Math.PI) : (out > 0 ? Math.PI / 2 : -Math.PI / 2);
    group.add(g); return g;
  }
  function wallLayer(axis, at, u0, u1, y0, y1, ops, t, offset, mat) {
    const H = y1 - y0, pts = [V2(u0, 0)];
    const doorsIn = ops.filter(o => !o.sill && o.c - o.w / 2 >= u0 && o.c + o.w / 2 <= u1).sort((a, b) => a.c - b.c);
    for (const o of doorsIn) pts.push(...archPts(o.w, 0, o.head, o.arch).map(p => V2(p.x + o.c, p.y)));
    pts.push(V2(u1, 0), V2(u1, H), V2(u0, H));
    const shape = new THREE.Shape(pts);
    for (const o of ops.filter(o => o.sill > 0))
      shape.holes.push(new THREE.Path(archPts(o.w, o.sill, o.head, o.arch).map(p => V2(p.x + o.c, p.y))));
    const m = extrude(shape, t, mat);
    if (axis === 'x') m.position.set(0, y0, at + offset - t / 2);
    else { m.rotation.y = -Math.PI / 2; m.position.set(at + offset + t / 2, y0, 0); }
  }
  function wallColliders(axis, at, u0, u1, y0, y1, ops) {
    const put = (a, b, lo, hi) => {
      if (b - a < 0.01 || hi - lo < 0.01) return;
      axis === 'x' ? collide(a, b, lo, hi, at - 0.125, at + 0.125) : collide(at - 0.125, at + 0.125, lo, hi, a, b);
    };
    let cur = u0;
    for (const o of ops.filter(o => !o.sill).sort((a, b) => a.c - b.c)) {
      put(cur, o.c - o.w / 2, y0, y1);
      put(o.c - o.w / 2, o.c + o.w / 2, y0 + o.head, y1);
      cur = o.c + o.w / 2;
    }
    put(cur, u1, y0, y1);
  }
  /** Exterior wall: stucco outer skin + painted inner skin */
  function extWall(axis, at, u0, u1, y0, y1, out, ops = [], inner = M.paint) {
    const e = axis === 'x' ? 0.125 : -0.055;
    wallLayer(axis, at, u0 - e, u1 + e, y0, y1, ops, 0.18, out * 0.035, M.stucco);
    const i = axis === 'x' ? 0.055 : -0.125;
    wallLayer(axis, at, u0 - i, u1 + i, y0, y1, ops, 0.07, -out * 0.09, inner);
    wallColliders(axis, at, u0 - 0.125, u1 + 0.125, y0, y1, ops);
    for (const o of ops) if (o.type === 'window') windowUnit(axis, at, out, y0, o);
  }
  function partition(axis, at, u0, u1, y0, y1, ops = [], mat = M.paint) {
    wallLayer(axis, at, u0, u1, y0, y1, ops, 0.16, 0, mat);
    wallColliders(axis, at, u0, u1, y0, y1, ops);
  }

  function windowUnit(axis, at, out, y0, o) {
    const g = frame(axis, at, o.c, y0, out);
    const { w, sill, head, arch } = o;
    // Recessed iron-black frame, glazing and muntins
    ring(w - 0.14, sill + 0.07, head - 0.07, arch, 0.07, 0.07, M.iron, g, -0.04);
    const glass = new THREE.Mesh(new THREE.ShapeGeometry(new THREE.Shape(archPts(w - 0.12, sill + 0.06, head - 0.06, arch))), M.glass);
    glass.position.z = -0.005; g.add(glass);
    const rise = arch === 'round' ? w / 2 : arch === 'seg' ? 0.18 : 0;
    const spring = head - rise - 0.04;
    box(0.035, head - sill - 0.14, 0.045, M.iron, 0, (head + sill) / 2, 0, g);
    box(w - 0.14, 0.035, 0.045, M.iron, 0, spring, 0, g);
    box(w - 0.14, 0.025, 0.04, M.iron, 0, sill + (spring - sill) / 2, 0, g);
    // Exterior surround, projecting sill with corbels, interior casing and stool
    ring(w, sill, head, arch, 0.09, 0.05, M.trim, g, 0.11);
    soft(w + 0.34, 0.1, 0.22, M.trim, 0, sill - 0.09, 0.17, g, 0.025);
    for (const s of [-1, 1]) soft(0.11, 0.16, 0.12, M.trim, s * w * 0.36, sill - 0.21, 0.17, g, 0.035);
    ring(w, sill, head, arch, 0.07, 0.025, M.wood, g, -0.15);
    box(w + 0.18, 0.05, 0.14, M.wood, 0, sill - 0.035, -0.17, g);
  }

  /* -------------------------------- doors ------------------------------- */
  function registerDoor(root, anim, col) {
    const d = { object: root, t: 0, target: 0,
      toggle() { this.target = this.target ? 0 : 1; if (this.target) col.on = false; refresh(col); },
      update(dt) {
        if (this.t === this.target) return;
        this.t = THREE.MathUtils.clamp(this.t + Math.sign(this.target - this.t) * dt * 1.2, 0, 1);
        anim(this.t * this.t * (3 - 2 * this.t));
        if (this.t === 0) { col.on = true; refresh(col); }
      } };
    root.userData.interactive = 'door';
    root.userData.door = d;
    doors.push(d);
  }
  const doorCollider = (axis, at, c, w, y0, h) => axis === 'x'
    ? collide(c - w / 2, c + w / 2, y0, y0 + h, at - 0.09, at + 0.09)
    : collide(at - 0.09, at + 0.09, y0, y0 + h, c - w / 2, c + w / 2);

  function swingDoor(axis, at, y0, out, o, { glazed = false, dir = 1 } = {}) {
    const g = frame(axis, at, o.c, y0, out);
    const { w, head, arch } = o;
    ring(w, 0, head, arch, 0.09, 0.05, M.trim, g, 0.11, true);
    ring(w, 0, head, arch, 0.07, 0.03, M.wood, g, -0.155, true);
    const pivot = new THREE.Group(); pivot.position.set(-w / 2 + 0.02, 0, -0.02); g.add(pivot);
    const leaf = new THREE.Group(); leaf.position.x = w / 2 - 0.02; pivot.add(leaf);
    const outline = archPts(w - 0.04, 0.015, head - 0.02, arch);
    if (glazed) {
      const s = new THREE.Shape(outline);
      s.holes.push(new THREE.Path(archPts(w - 0.26, 0.28, head - 0.14, arch)));
      extrude(s, 0.055, M.iron, leaf).position.z = -0.028;
      const gl = new THREE.Mesh(new THREE.ShapeGeometry(new THREE.Shape(archPts(w - 0.24, 0.26, head - 0.13, arch))), M.glass);
      leaf.add(gl);
      box(0.03, head - 0.45, 0.04, M.iron, 0, head / 2 + 0.05, 0, leaf);
      for (const y of [0.95, 1.55]) box(w - 0.25, 0.025, 0.04, M.iron, 0, y, 0, leaf);
    } else {
      extrude(new THREE.Shape(outline), 0.065, M.wood, leaf, 0.008).position.z = -0.033;
      for (const s of [-1, 1]) {                     // raised panels, both faces
        for (const [y, h] of [[0.45, 0.55], [1.25, 0.75]])
          for (const x of [-1, 1]) soft(w * 0.33, h, 0.025, M.garageWood, x * w * 0.2, y, s * 0.043, leaf, 0.012);
        soft(w * 0.72, 0.09, 0.03, M.wood, 0, 1.74, s * 0.043, leaf, 0.012);
        for (let x = -2; x <= 2; x++) sphere(0.018, M.iron, x * w * 0.14, 1.74, s * 0.065, leaf);
      }
    }
    for (const s of [-1, 1]) {                       // handles
      sphere(0.035, M.brass, w / 2 - 0.13, 1.02, s * 0.085, leaf);
      box(0.035, 0.2, 0.012, M.iron, w / 2 - 0.13, 1.0, s * 0.043, leaf);
    }
    for (const y of [0.3, 1.7]) box(0.05, 0.14, 0.09, M.iron, -w / 2 + 0.03, y, 0, leaf);
    registerDoor(g, k => (pivot.rotation.y = dir * k * Math.PI * 0.52), doorCollider(axis, at, o.c, w, y0, head));
  }

  function slidingDoor(axis, at, y0, out, o) {
    const g = frame(axis, at, o.c, y0, out), pw = o.w / 2;
    ring(o.w, 0, o.head, 'flat', 0.09, 0.05, M.trim, g, 0.11, true);
    const panel = (x, z) => {
      const p = new THREE.Group(); p.position.set(x, 0, z); g.add(p);
      for (const s of [-1, 1]) box(0.07, o.head - 0.02, 0.05, M.iron, s * (pw / 2 - 0.035), o.head / 2, 0, p);
      for (const y of [0.05, o.head - 0.05]) box(pw, 0.08, 0.05, M.iron, 0, y, 0, p);
      box(pw - 0.1, o.head - 0.15, 0.012, M.glass, 0, o.head / 2, 0, p).castShadow = false;
      return p;
    };
    panel(-pw / 2, -0.04);
    const mover = panel(pw / 2, 0.03);
    box(0.03, 0.3, 0.09, M.brass, -pw / 2 + 0.1, 1.05, 0, mover);
    const lx = o.c - (out > 0 ? 1 : -1) * pw / 2, rx = o.c + (out > 0 ? 1 : -1) * pw / 2;
    doorCollider(axis, at, lx, pw, y0, o.head);      // fixed pane
    registerDoor(g, k => (mover.position.x = pw / 2 - k * (pw - 0.08)), doorCollider(axis, at, rx, pw, y0, o.head));
  }

  function garageDoor(c, z, y0, w, head) {
    const g = frame('x', z, c, y0, 1);
    ring(w, 0, head, 'seg', 0.16, 0.08, M.trim, g, 0.11, true);
    const sh = head / 4, rise = 0.32, track = head - 0.3, R = 0.3, sections = [];
    for (let i = 0; i < 4; i++) {
      const s = new THREE.Group(); g.add(s); sections.push(s);
      if (i < 3) box(w - 0.04, sh - 0.012, 0.08, M.garageWood, 0, 0, -0.04, s);
      else {
        const shape = new THREE.Shape(archPts(w - 0.04, -sh / 2, sh / 2 - 0.02, 'seg'));
        extrude(shape, 0.08, M.garageWood, s).position.z = -0.08;
      }
      for (let k = 0; k < 4; k++) {                  // carriage-house panel frames
        const px = -w / 2 + (k + 0.5) * w / 4, hh = i === 3 ? sh - rise - 0.08 : sh - 0.1;
        for (const sx of [-1, 1]) box(0.06, hh, 0.035, M.wood, px + sx * (w / 8 - 0.07), i === 3 ? -sh / 2 + hh / 2 + 0.05 : 0, 0.015, s);
        box(w / 4 - 0.14, 0.055, 0.035, M.wood, px, -sh / 2 + 0.08, 0.015, s);
        box(w / 4 - 0.14, 0.055, 0.035, M.wood, px, -sh / 2 + hh, 0.015, s);
      }
      if (i === 1) for (const sx of [-1, 1]) {
        const h = new THREE.Mesh(new THREE.TorusGeometry(0.07, 0.014, 8, 20), M.iron);
        h.position.set(sx * 0.2, 0.05, 0.05); add(h, s);
        box(0.55, 0.045, 0.015, M.iron, sx * (w / 2 - 0.34), 0.08, 0.04, s);
      }
    }
    for (const sx of [-1, 1]) {
      box(0.06, track, 0.06, M.metal, sx * (w / 2 + 0.03), track / 2, -0.2, g);
      box(0.06, 0.06, head, M.metal, sx * (w / 2 + 0.03), track + R, -head / 2 - 0.4, g);
    }
    // Sections follow vertical track -> quarter arc -> ceiling track
    const pose = k => sections.forEach((s, i) => {
      const d = sh * (i + 0.5) + k * head, arc = R * Math.PI / 2;
      if (d <= track) { s.position.set(0, d, 0); s.rotation.x = 0; }
      else if (d <= track + arc) {
        const a = (d - track) / R;
        s.position.set(0, track + Math.sin(a) * R, -R + Math.cos(a) * R); s.rotation.x = -a;
      } else { s.position.set(0, track + R, -R - (d - track - arc)); s.rotation.x = -Math.PI / 2; }
    });
    pose(0);
    registerDoor(g, pose, doorCollider('x', z, c, w, y0, head));
  }

  /* -------------------------------- roofs ------------------------------- */
  const tileMatrices = [];
  const TILE_LEN = 0.42, ROW = 0.33, COL = 0.21;
  // One roof plane. origin = eave start, U = along eave (CCW seen from above)
  function slope(origin, U, L, run, pitch, insL = 0, insR = 0) {
    const inward = V(U.z, 0, -U.x);
    const up = inward.clone().multiplyScalar(Math.cos(pitch)).setY(Math.sin(pitch)).normalize();
    const N = U.clone().cross(up).normalize(), S = run / Math.cos(pitch);
    const uv = [[0, 0], [L, 0], [L - insR, S], [insL, S]];
    const pos = uv.map(([u, v]) => origin.clone().addScaledVector(U, u).addScaledVector(up, v));
    const g = new THREE.BufferGeometry().setFromPoints(pos);
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv.flat(), 2));
    g.setIndex([0, 1, 2, 0, 2, 3]); g.computeVertexNormals();
    add(new THREE.Mesh(g, M.roofBase));
    const basis = new THREE.Matrix4().makeBasis(U, up, N);
    for (let v = 0; v < S - 0.08; v += ROW) {
      const len = Math.min(TILE_LEN, S - v), f = (v + len / 2) / S;
      for (let u = COL / 2; u < L; u += COL) {
        if (u < insL * f + 0.07 || u > L - insR * f - 0.07) continue;
        const p = origin.clone().addScaledVector(U, u).addScaledVector(up, v + len / 2).addScaledVector(N, 0.028);
        const m = basis.clone().scale(V(1, len / TILE_LEN, 1)).setPosition(p);
        tileMatrices.push(m);
      }
    }
  }
  function ridgeCap(a, b) {
    const n = Math.max(1, Math.round(a.distanceTo(b) / 0.34));
    for (let i = 0; i < n; i++) {
      const p = a.clone().lerp(b, i / n), q = a.clone().lerp(b, (i + 1.12) / n);
      const m = rod(p, q, 0.1, M.terracotta);
      m.scale.set(1.08, 1, 1.08);
    }
  }
  function hipRoof(x0, x1, z0, z1, y, pitch) {
    const w = x1 - x0, d = z1 - z0, run = Math.min(w, d) / 2, top = y + run * Math.tan(pitch);
    slope(V(x0, y, z1), V(1, 0, 0), w, run, pitch, run, run);
    slope(V(x1, y, z1), V(0, 0, -1), d, run, pitch, run, run);
    slope(V(x1, y, z0), V(-1, 0, 0), w, run, pitch, run, run);
    slope(V(x0, y, z0), V(0, 0, 1), d, run, pitch, run, run);
    const r0 = w >= d ? V(x0 + run, top, (z0 + z1) / 2) : V((x0 + x1) / 2, top, z0 + run);
    const r1 = w >= d ? V(x1 - run, top, (z0 + z1) / 2) : V((x0 + x1) / 2, top, z1 - run);
    ridgeCap(r0, r1);
    for (const [cx, cz] of [[x0, z0], [x1, z0], [x1, z1], [x0, z1]]) {
      const end = V(cx, y, cz).distanceTo(r0) < V(cx, y, cz).distanceTo(r1) ? r0 : r1;
      ridgeCap(V(cx, y + 0.02, cz), end);
    }
    // Fascia, gutter line, soffit ring and exposed rafter tails
    for (const z of [z0, z1]) {
      block(x0, x1, y - 0.16, y, z - 0.04, z + 0.04, M.wood);
      block(x0, x1, y - 0.12, y - 0.09, z === z0 ? z : z - 0.5, z === z0 ? z + 0.5 : z, M.trim);
      for (let x = x0 + 0.4; x < x1 - 0.2; x += 0.55)
        box(0.1, 0.13, 0.46, M.wood, x, y - 0.18, z + (z === z0 ? 0.24 : -0.24));
    }
    for (const x of [x0, x1]) {
      block(x - 0.04, x + 0.04, y - 0.16, y, z0, z1, M.wood);
      block(x === x0 ? x : x - 0.5, x === x0 ? x + 0.5 : x, y - 0.121, y - 0.091, z0 + 0.5, z1 - 0.5, M.trim);
      for (let z = z0 + 0.6; z < z1 - 0.4; z += 0.55)
        box(0.46, 0.13, 0.1, M.wood, x + (x === x0 ? 0.24 : -0.24), y - 0.18, z);
    }
  }

  /* ------------------------------ ironwork ------------------------------ */
  function railing(a, b, h = 0.95, scrolls = true, solid = true) {
    const d = b.clone().sub(a), n = Math.ceil(d.length() / 0.13);
    const up = V(0, h, 0);
    rod(a.clone().add(up), b.clone().add(up), 0.03, M.iron);
    rod(a.clone().add(V(0, 0.1, 0)), b.clone().add(V(0, 0.1, 0)), 0.018, M.iron);
    rod(a.clone().add(V(0, h - 0.14, 0)), b.clone().add(V(0, h - 0.14, 0)), 0.012, M.iron);
    for (let i = 0; i <= n; i++) {
      const p = a.clone().addScaledVector(d, i / n);
      rod(p, p.clone().add(up), i === 0 || i === n ? 0.028 : 0.01, M.iron);
      if (scrolls && i % 3 === 1) {
        const t = new THREE.Mesh(new THREE.TorusGeometry(0.055, 0.008, 6, 16), M.iron);
        t.position.copy(p).y += h * 0.55;
        t.rotation.y = Math.atan2(-d.z, d.x);
        add(t);
      }
    }
    if (solid) collide(Math.min(a.x, b.x) - 0.04, Math.max(a.x, b.x) + 0.04, Math.min(a.y, b.y),
      Math.max(a.y, b.y) + h, Math.min(a.z, b.z) - 0.04, Math.max(a.z, b.z) + 0.04);
  }

  /* =================================================================
     DIMENSIONS
     Main block x[-8,3] z[-4.5,4.5], garage wing x[3,9]. Front = +Z.
  ================================================================= */
  const G = 0.45, U = 3.65, TOP = 6.85, GF = 0.06, GTOP = 6.45;
  const win = (c, w, sill, head, arch = 'seg') => ({ type: 'window', c, w, sill, head, arch });
  const door = (c, w, head, arch = 'flat') => ({ c, w, sill: 0, head, arch });

  /* ------------------------ foundation & floors ------------------------- */
  floor(-8, 3, G, -4.5, 2.5, M.floorWood, 0.45);
  floor(-8, -5, G, 2.5, 4.5, M.floorWood, 0.45);
  floor(-5, 3, G - 0.005, 2.5, 4.62, M.saltillo, 0.445);
  floor(3.12, 8.88, GF, -4.38, 4.62, M.concrete, 0.1);
  // Plinth band
  block(-8.17, -8.1, 0, G, -4.6, 4.6, M.concrete);
  block(-8.17, 3, 0, G, -4.67, -4.5, M.concrete);
  block(-8.17, -5, 0, G, 4.5, 4.65, M.concrete);
  // Upper floor with stairwell opening x[1.55,3] z[-3.19,0.6]
  const HZ0 = -3.19, HZ1 = 0.6, HX = 1.55;
  floor(-7.9, HX, U, -4.4, 4.4, M.floorWood);
  floor(HX, 3, U, -4.4, HZ0, M.floorWood);
  floor(HX, 3, U, HZ1, 4.4, M.floorWood);
  floor(3, 8.9, U, -4.4, 4.4, M.floorWood);
  // Upper ceilings
  block(-7.9, 2.9, TOP - 0.15, TOP, -4.4, 4.4, M.paint);
  block(3.1, 8.9, GTOP - 0.15, GTOP, -4.4, 3.1, M.paint);
  // Timber beams
  for (let x = -7; x < 1.4; x += 1.4) block(x, x + 0.14, U - 0.34, U - 0.2, -4.35, 2.35, M.wood);
  for (let z = -3.2; z < 3; z += 1.5) block(3.15, 8.85, GTOP - 0.3, GTOP - 0.15, z, z + 0.14, M.wood);

  /* --------------------------- ground floor ----------------------------- */
  extWall('x', 4.5, -8, -5, G, U, 1, [win(-6.5, 1.5, 0.65, 2.55, 'round')]);
  extWall('z', -5, 2.5, 4.5, G, U, 1, []);
  extWall('x', 2.5, -5, 3, G, U, 1, [win(-3.0, 1.8, 0.55, 2.6, 'round'), door(0.55, 1.15, 2.65, 'round')]);
  swingDoor('x', 2.5, G, 1, door(0.55, 1.15, 2.65, 'round'));
  extWall('z', -8, -4.5, 4.5, G, U, -1, [win(-2.6, 1.1, 0.8, 2.5), win(2.6, 1.1, 0.8, 2.5)]);
  const slider = door(-2.4, 2.4, 2.45);
  extWall('x', -4.5, -8, 3, G, U, -1, [win(-6, 1.6, 0.8, 2.5), slider, win(0.6, 1.3, 1.15, 2.4)]);
  slidingDoor('x', -4.5, G, -1, slider);
  floor(-3.8, -1.0, 0.3, -5.1, -4.62, M.saltillo, 0.3);
  floor(-3.8, -1.0, 0.15, -5.55, -5.1, M.saltillo, 0.15);

  // Wall between house and garage + exterior porch cheek
  const garDoor = door(-3.75, 0.9, 2.2);
  partition('z', 3, -4.38, 2.4, G, U, [garDoor]);
  block(2.9, 3.1, 0, G, -4.4, -4.2, M.concrete);
  swingDoor('z', 3, G, 1, garDoor);
  partition('z', 3, 2.4, 4.4, G, U, [], M.stucco);
  floor(3.08, 3.4, 0.32, -4.25, -3.25, M.concrete, 0.3);
  floor(3.4, 3.72, 0.19, -4.25, -3.25, M.concrete, 0.15);

  // Living room divider with wide Spanish arch
  partition('z', -4, -4.38, 2.38, G, U - 0.2, [door(0, 2.4, 2.65, 'round')]);

  /* ------------------------------- loggia ------------------------------- */
  const arches = [-3.7, -1.0, 1.7].map(c => door(c, 2.3, 2.78, 'round'));
  wallLayer('x', 4.5, -4.93, 2.93, G, U, arches, 0.34, 0, M.stucco);
  wallColliders('x', 4.5, -5, 3, G, U, arches);
  arches.forEach(a => {
    const g = frame('x', 4.5, a.c, G, 1);
    ring(a.w, 1.63, a.head, 'round', 0.13, 0.06, M.trim, g, 0.16, true);
    soft(0.18, 0.26, 0.12, M.trim, 0, a.head + 0.09, 0.22, g, 0.02); // keystone
  });
  // Columns with stepped bases and capitals at every pier
  for (const x of [-4.93, -2.35, 0.35, 2.93]) {
    soft(0.52, 0.12, 0.52, M.trim, x, G + 0.06, 4.55, group, 0.02);
    soft(0.44, 0.14, 0.44, M.trim, x, G + 0.18, 4.55, group, 0.04);
    cyl(0.165, 0.19, 1.28, M.trim, x, G + 0.89, 4.67, group, 24);
    cyl(0.23, 0.17, 0.12, M.trim, x, G + 1.56, 4.67, group, 24);
    soft(0.52, 0.1, 0.52, M.trim, x, G + 1.66, 4.55, group, 0.02);
  }
  block(-5.12, 3.12, U - 0.2, U - 0.06, 4.6, 4.76, M.trim);   // string course
  block(-5.12, 3.12, U - 0.06, U, 4.6, 4.82, M.trim);
  railing(V(-4.75, G, 4.55), V(-2.55, G, 4.55), 0.9);
  railing(V(-2.15, G, 4.55), V(0.15, G, 4.55), 0.9);
  // Entry steps in front of third arch
  for (let i = 0; i < 3; i++)
    floor(0.6, 2.8, G - 0.11 * (i + 1), 4.62 + 0.3 * i, 4.92 + 0.3 * i, M.saltillo, G - 0.11 * (i + 1));
  for (const x of [0.65, 2.75]) {
    const a = V(x, G, 4.7), b = V(x, 0.1, 5.55), h = V(0, 0.9, 0);
    rod(a.clone().add(h), b.clone().add(h), 0.028, M.iron);
    for (let i = 0; i <= 3; i++) { const p = a.clone().lerp(b, i / 3); rod(p, p.clone().add(h), 0.016, M.iron); }
    collide(x - 0.04, x + 0.04, 0, 1.35, 4.7, 5.55);
  }

  /* --------------------------- upper storey ----------------------------- */
  const french = door(-2.3, 1.1, 2.7, 'round');
  extWall('x', 4.5, -8, 3, U, TOP, 1, [win(-6.5, 1.4, 0.75, 2.45), win(-3.65, 0.85, 0.65, 2.5, 'round'), french,
    win(-0.95, 0.85, 0.65, 2.5, 'round'), win(1.55, 1.2, 0.85, 2.4)]);
  swingDoor('x', 4.5, U, 1, french, { glazed: true });
  extWall('z', -8, -4.5, 4.5, U, TOP, -1, [win(-2, 1.1, 0.9, 2.4), win(2, 1.1, 0.9, 2.4)]);
  extWall('x', -4.5, -8, 3, U, TOP, -1, [win(-6, 1.3, 0.9, 2.4), win(-2.7, 0.7, 1.4, 2.3), win(1, 1.3, 0.9, 2.4)]);
  const bed2Door = door(-3.75, 0.9, 2.2);
  partition('z', 3, -4.38, 3.08, U, TOP, [bed2Door]);
  swingDoor('z', 3, U, 1, bed2Door, { dir: -1 });
  partition('z', 3, 3.08, 4.4, U, TOP, [], M.stucco);
  // Garage wing upper room
  extWall('x', 3.2, 3.12, 8.9, U, GTOP, 1, [win(4.8, 0.95, 0.75, 2.3, 'round'), win(7.2, 0.95, 0.75, 2.3, 'round')]);
  extWall('z', 9, -4.5, 3.2, U, GTOP, 1, [win(-1, 1.1, 0.8, 2.2)]);
  extWall('x', -4.5, 3.12, 9, U, GTOP, -1, [win(6, 1.4, 0.8, 2.2)]);
  // Interior partitions
  const bed1Door = door(0, 0.95, 2.25);
  partition('z', -4.2, -4.38, 4.38, U, TOP - 0.15, [bed1Door]);
  swingDoor('z', -4.2, U, 1, bed1Door);
  const bathDoor = door(-2.95, 0.85, 2.2);
  partition('x', -1.8, -4.12, -1.12, U, TOP - 0.15);
  partition('z', -1.2, -4.38, -1.88, U, TOP - 0.15, [bathDoor]);
  swingDoor('z', -1.2, U, 1, bathDoor);
  floor(-4.12, -1.28, U + 0.008, -4.38, -1.88, M.bathTile, 0.02);

  /* ------------------------------ balcony ------------------------------- */
  floor(-4.4, -0.2, U, 4.6, 5.25, M.saltillo, 0.14);
  block(-4.45, -0.15, U - 0.19, U - 0.14, 4.6, 5.3, M.trim);
  for (const x of [-4.1, -2.9, -1.7, -0.5]) {
    soft(0.16, 0.2, 0.5, M.wood, x, U - 0.29, 4.87, group, 0.03);
    soft(0.16, 0.2, 0.22, M.wood, x, U - 0.45, 4.73, group, 0.05);
  }
  railing(V(-4.35, U, 5.2), V(-0.25, U, 5.2));
  railing(V(-4.35, U, 4.66), V(-4.35, U, 5.2), 0.95, false);
  railing(V(-0.25, U, 4.66), V(-0.25, U, 5.2), 0.95, false);

  /* --------------------------- garage shell ----------------------------- */
  extWall('x', 4.5, 3.12, 9, GF, U, 1, [door(6.05, 4.5, 2.85, 'seg')]);
  garageDoor(6.05, 4.5, GF, 4.5, 2.85);
  extWall('z', 9, -4.5, 4.5, GF, U, 1, [win(-1.2, 1.1, 1.3, 2.4)]);
  extWall('x', -4.5, 3.12, 9, GF, U, -1, [win(6, 1.1, 1.3, 2.4)]);

  /* -------------------------------- roofs ------------------------------- */
  const PITCH = THREE.MathUtils.degToRad(24);
  hipRoof(-8.55, 3.45, -5.05, 5.05, TOP, PITCH);
  hipRoof(3.05, 9.55, -5.05, 3.75, GTOP, PITCH);
  // Pent roof over garage
  slope(V(3.15, U - 0.02, 5.2), V(1, 0, 0), 6.3, 2.0, THREE.MathUtils.degToRad(20));
  block(3.15, 9.45, U - 0.17, U - 0.02, 5.14, 5.22, M.wood);
  for (let x = 3.4; x < 9.3; x += 0.6) box(0.1, 0.12, 0.6, M.wood, x, U - 0.19, 4.9);
  // Central front gable
  const gx0 = -4.55, gx1 = -0.05, gRun = (gx1 - gx0) / 2, gP = THREE.MathUtils.degToRad(27);
  const gRise = gRun * Math.tan(gP), gMid = (gx0 + gx1) / 2, gz = 5.3;
  const tri = new THREE.Shape([V2(gx0 + 0.25, 0), V2(gx1 - 0.25, 0), V2(gMid, gRise - 0.14)]);
  extrude(tri, 0.3, M.stucco).position.set(0, TOP - 0.02, 4.45);
  block(gx0 + 0.3, gx1 - 0.3, TOP - 0.08, TOP + 0.05, 4.6, 4.8, M.trim);
  slope(V(gx0, TOP + 0.04, 2.6), V(0, 0, 1), gz - 2.6, gRun, gP);
  slope(V(gx1, TOP + 0.04, gz), V(0, 0, -1), gz - 2.6, gRun, gP);
  ridgeCap(V(gMid, TOP + gRise + 0.06, 2.6), V(gMid, TOP + gRise + 0.06, gz));
  for (const x of [gx0, gx1]) rod(V(x, TOP, gz - 0.04), V(gMid, TOP + gRise, gz - 0.04), 0.07, M.wood);
  // Decorative round vents in the gable
  for (const x of [gMid - 0.24, gMid + 0.24]) {
    const t = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.045, 10, 28), M.terracotta);
    t.position.set(x, TOP + 0.42, 4.78); add(t);
    const d = cyl(0.15, 0.15, 0.02, M.black, x, TOP + 0.42, 4.76, group, 24); d.rotation.x = Math.PI / 2;
    for (const r of [0, Math.PI / 2]) box(0.3, 0.022, 0.025, M.iron, x, TOP + 0.42, 4.785).rotation.z = r;
  }
  // Chimney with arched lantern cap
  const cx = 2.0, cz = -0.6;
  box(0.95, 2.7, 0.8, M.stucco, cx, 8.45, cz);
  box(1.12, 0.14, 0.97, M.trim, cx, 9.83, cz);
  for (const sx of [-0.34, 0.34]) for (const sz of [-0.27, 0.27]) box(0.17, 0.42, 0.17, M.stucco, cx + sx, 10.11, cz + sz);
  box(0.5, 0.3, 0.35, M.black, cx, 10.05, cz);
  box(1.02, 0.12, 0.87, M.trim, cx, 10.38, cz);
  const cap = cyl(0.04, 0.74, 0.42, M.terracotta, cx, 10.65, cz, group, 4); cap.rotation.y = Math.PI / 4;
  sphere(0.07, M.iron, cx, 10.9, cz);
  // Roof vent pipes
  for (const [x, z, y] of [[-5.5, -2.5, 7.95], [-3, -3, 7.75]]) {
    cyl(0.07, 0.07, 0.55, M.metal, x, y, z); cyl(0.13, 0.13, 0.05, M.metal, x, y + 0.3, z);
  }

  /* ------------------------------- stairs ------------------------------- */
  const STEPS = 18, rise = (U - G) / STEPS, run = 0.255, SZ = 1.4, SX0 = 1.65, SX1 = 2.875;
  for (let i = 0; i < STEPS; i++) {
    const z1 = SZ - i * run, y = G + (i + 1) * rise;
    block(SX0, SX1, G, y - 0.04, z1 - run, z1, M.paint);
    block(SX0 - 0.03, SX1, y - 0.04, y, z1 - run, z1 + 0.025, M.wood);
    block(SX0, SX1, y - rise, y - 0.04, z1 - 0.002, z1 + 0.004, M.saltillo);
    if (i % 2 === 0) {
      rod(V(SX0 + 0.04, y, z1 - 0.1), V(SX0 + 0.04, y + 0.92, z1 - 0.1), 0.014, M.iron);
      collide(SX0 - 0.03, SX0 + 0.06, G, y + 1.0, z1 - run * 2, z1);
    }
  }
  const zEnd = SZ - STEPS * run;
  rod(V(SX0 + 0.04, G + rise + 0.92, SZ - 0.1), V(SX0 + 0.04, U + 0.92, zEnd), 0.035, M.wood);
  // Invisible smooth ramp for the ground raycast
  const ramp = new THREE.BufferGeometry().setFromPoints([
    V(SX0, G, SZ + run), V(SX1, G, SZ + run), V(SX1, U, zEnd), V(SX0, U, zEnd)]);
  ramp.setIndex([0, 1, 2, 0, 2, 3]); ramp.computeVertexNormals();
  const rampMesh = new THREE.Mesh(ramp, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  rampMesh.visible = false; group.add(rampMesh); walk(rampMesh);
  railing(V(HX, U, HZ0), V(HX, U, HZ1), 0.98);
  railing(V(HX, U, HZ1), V(2.85, U, HZ1), 0.98);

  /* ============================ FURNISHINGS ============================ */
  function prop(name, x, y, z, ry = 0) {       // pickable prop, pivot at base
    const g = new THREE.Group();
    g.name = name; g.position.set(x, y, z); g.rotation.y = ry;
    g.userData.pickable = true;
    group.add(g); pickables.push(g); return g;
  }
  function piece(x, y, z, ry = 0) {            // static furniture group
    const g = new THREE.Group(); g.position.set(x, y, z); g.rotation.y = ry; group.add(g); return g;
  }
  function solidPiece(g, w, h, d) {
    const swap = Math.abs(Math.sin(g.rotation.y)) > 0.5, a = swap ? d : w, b = swap ? w : d;
    collide(g.position.x - a / 2, g.position.x + a / 2, g.position.y, g.position.y + h,
      g.position.z - b / 2, g.position.z + b / 2);
  }
  function chair(x, y, z, ry) {
    const g = prop('chair', x, y, z, ry);
    for (const sx of [-0.2, 0.2]) {
      box(0.05, 0.45, 0.05, M.wood, sx, 0.225, 0.2, g);
      box(0.05, 0.98, 0.05, M.wood, sx, 0.49, -0.2, g);
    }
    soft(0.48, 0.08, 0.48, M.fabricRed, 0, 0.47, 0, g);
    soft(0.44, 0.12, 0.04, M.wood, 0, 0.9, -0.2, g);
    for (const sx of [-0.09, 0, 0.09]) box(0.03, 0.36, 0.02, M.iron, sx, 0.67, -0.2, g);
  }
  function table(x, y, z, w, d, h, round = false) {
    const g = piece(x, y, z);
    if (round) cyl(w / 2, w / 2, 0.06, M.wood, 0, h, 0, g, 32);
    else soft(w, 0.07, d, M.wood, 0, h, 0, g, 0.02);
    for (const sx of [-1, 1]) for (const sz of [-1, 1])
      cyl(0.035, 0.05, h, M.wood, sx * (w / 2 - 0.15), h / 2, sz * (d / 2 - 0.12), g, 10);
    solidPiece(g, w, h, d); return g;
  }
  function sofa(x, y, z, ry, w) {
    const g = piece(x, y, z, ry);
    soft(w, 0.3, 0.95, M.fabric, 0, 0.27, 0, g, 0.08);
    soft(w, 0.65, 0.24, M.fabric, 0, 0.64, -0.36, g, 0.1);
    for (const s of [-1, 1]) soft(0.22, 0.35, 0.95, M.fabric, s * (w / 2 - 0.11), 0.57, 0, g, 0.1);
    const n = Math.round(w / 0.75), cw = (w - 0.44) / n;
    for (let i = 0; i < n; i++) {
      const px = -w / 2 + 0.22 + cw * (i + 0.5);
      soft(cw - 0.02, 0.17, 0.68, M.fabric, px, 0.5, 0.1, g, 0.07);
      soft(cw - 0.08, 0.42, 0.16, M.fabric, px, 0.77, -0.2, g, 0.08);
    }
    for (const s of [-1, 1]) {
      soft(0.4, 0.36, 0.13, M.fabricRed, s * (w / 2 - 0.45), 0.72, -0.08, g, 0.07).rotation.z = s * 0.18;
      for (const t of [-0.4, 0.4]) cyl(0.03, 0.02, 0.12, M.wood, s * (w / 2 - 0.1), 0.06, t, g);
    }
    solidPiece(g, w, 0.9, 0.95);
  }
  function bed(x, z, ry, cover) {
    const g = piece(x, U, z, ry);
    soft(1.8, 0.3, 2.1, M.wood, 0, 0.22, 0, g);
    soft(1.72, 0.26, 2.02, M.linen, 0, 0.48, 0, g, 0.1);
    soft(1.8, 0.1, 1.35, cover, 0, 0.62, 0.35, g, 0.05);
    for (const s of [-1, 1]) soft(0.66, 0.16, 0.4, M.linen, s * 0.42, 0.67, -0.72, g, 0.08);
    const hb = extrude(new THREE.Shape(archPts(1.95, 0, 1.35, 'seg')), 0.1, M.wood, g, 0.015);
    hb.position.z = -1.16;
    solidPiece(g, 1.95, 0.8, 2.25);
  }
  function cabinet(x, y, z, ry, w, h, d, doorsN, mat = M.wood) {
    const g = piece(x, y, z, ry);
    soft(w, h, d, mat, 0, h / 2, 0, g, 0.015);
    for (let i = 0; i < doorsN; i++) {
      const px = -w / 2 + (w / doorsN) * (i + 0.5);
      soft(w / doorsN - 0.05, h - 0.18, 0.03, mat, px, h / 2, d / 2 + 0.01, g, 0.012);
      soft(w / doorsN - 0.18, h - 0.34, 0.015, mat, px, h / 2, d / 2 + 0.028, g, 0.006);
      sphere(0.022, M.brass, px + (i % 2 ? -1 : 1) * (w / doorsN / 2 - 0.09), h * 0.62, d / 2 + 0.05, g);
    }
    solidPiece(g, w, h, d); return g;
  }
  const bookColors = [0x7a2e22, 0x2f4a5c, 0x556b3a, 0xc29a55, 0x3d2d45, 0xd8cdb4]
    .map(c => new THREE.MeshStandardMaterial({ color: c, roughness: 0.8 }));
  function bookshelf(x, y, z, ry, w) {
    const g = piece(x, y, z, ry);
    for (const s of [-1, 1]) box(0.05, 2, 0.34, M.wood, s * w / 2, 1, 0, g);
    box(w, 2, 0.02, M.wood, 0, 1, -0.17, g);
    for (let k = 0; k < 5; k++) {
      box(w, 0.04, 0.34, M.wood, 0, 0.08 + k * 0.47, 0, g);
      if (k === 4) break;
      for (let px = -w / 2 + 0.1; px < w / 2 - 0.1;) {
        const bw = rr(0.03, 0.07), bh = rr(0.22, 0.36);
        box(bw * 0.9, bh, 0.24, bookColors[Math.floor(rand() * 6)], px, 0.1 + k * 0.47 + bh / 2, 0, g);
        px += bw + (rand() > 0.9 ? 0.15 : 0);
      }
    }
    solidPiece(g, w, 2, 0.34);
  }
  function pot(x, y, z, s = 1, plant = true) {
    const g = prop('pot', x, y, z);
    const profile = [[0, 0], [0.13, 0], [0.19, 0.12], [0.22, 0.28], [0.17, 0.38], [0.2, 0.42], [0.16, 0.42], [0.14, 0.35]]
      .map(([a, b]) => V2(a * s, b * s));
    add(new THREE.Mesh(new THREE.LatheGeometry(profile, 20), M.terracotta), g);
    if (plant) foliage(0, 0.55 * s, 0, 0.23 * s, 0.22 * s, 0.23 * s, 180, 100, g);
  }
  function crate(x, y, z, s, mat = M.cardboard) {
    const g = prop('box', x, y, z, rr(-0.2, 0.2));
    box(s, s * 0.75, s, mat, 0, s * 0.375, 0, g);
    box(s * 0.14, 0.006, s + 0.006, M.fabric, 0, s * 0.75 + 0.003, 0, g);
  }
  function lantern(x, y, z, parent = group) {
    const g = new THREE.Group(); g.position.set(x, y, z); parent.add(g);
    box(0.1, 0.26, 0.03, M.iron, 0, 0, -0.14, g);
    rod(V(0, 0.08, -0.13), V(0, 0.22, 0), 0.012, M.iron, g);
    box(0.13, 0.23, 0.13, M.lamp, 0, 0, 0, g).castShadow = false;
    for (const sx of [-0.075, 0.075]) for (const sz of [-0.075, 0.075]) box(0.018, 0.27, 0.018, M.iron, sx, 0, sz, g);
    cyl(0.02, 0.14, 0.12, M.iron, 0, 0.19, 0, g, 4).rotation.y = Math.PI / 4;
    cyl(0.09, 0.02, 0.07, M.iron, 0, -0.17, 0, g, 4).rotation.y = Math.PI / 4;
  }

  /* ---- living room ---- */
  floor(-7.4, -4.6, G + 0.012, -2.0, 1.6, M.fabricRed, 0.012);
  sofa(-5.0, G, -0.2 - 1.9, 0, 1.8);
  sofa(-6.0, G, 1.75, Math.PI, 2.3);
  table(-6.1, G, -0.1, 1.2, 0.7, 0.42);
  // Fireplace on the left wall
  const fp = piece(-7.65, G, 0, Math.PI / 2);
  for (const s of [-1, 1]) soft(0.35, 1.15, 0.45, M.trim, s * 0.75, 0.575, 0, fp);
  soft(2.1, 0.16, 0.56, M.wood, 0, 1.23, 0.03, fp);
  box(1.2, 1.1, 0.06, M.black, 0, 0.55, -0.18, fp);
  soft(2.1, 0.12, 0.75, M.saltillo, 0, 0.06, 0.12, fp, 0.02);
  extrude(new THREE.Shape(archPts(1.3, 0, 1.15, 'seg').concat(archPts(0.95, 0, 0.9, 'round').reverse())), 0.16, M.trim, fp)
    .position.z = 0.06;
  for (const s of [-1, 0, 1]) {
    const log = cyl(0.065, 0.065, 0.65, M.wood, 0, 0.2 + Math.abs(s) * -0.02, s * 0.1, fp, 10);
    log.rotation.z = Math.PI / 2; log.rotation.y = s * 0.25;
    cyl(0, 0.07, 0.25, M.fire, s * 0.17, 0.36, 0, fp, 8).castShadow = false;
  }
  solidPiece(fp, 2.1, 1.3, 0.6);
  pot(-7.6, G + 1.31, -0.65, 0.6);
  bookshelf(-4.3, G, 2.9 - 4.4, -Math.PI / 2, 0.95);
  pot(-7.45, G, 3.9, 1.4);
  chair(-5.7, G, 3.5, -2.2);

  /* ---- dining & kitchen ---- */
  table(-1.9, G, 0.2, 2.0, 1.05, 0.76);
  for (const x of [-2.45, -1.35]) { chair(x, G, -0.55, 0); chair(x, G, 0.95, Math.PI); }
  pot(-1.9, G + 0.8, 0.2, 0.55);
  cabinet(0.25, G, -4.02, 0, 2.3, 0.88, 0.66, 4);
  soft(2.4, 0.06, 0.72, M.ceramic, 0.25, G + 0.91, -4.0);
  box(0.6, 0.012, 0.45, M.metal, 0.6, G + 0.947, -3.98);
  rod(V(0.6, G + 0.94, -4.25), V(0.6, G + 1.25, -4.25), 0.022, M.brass);
  rod(V(0.6, G + 1.25, -4.25), V(0.6, G + 1.2, -4.02), 0.018, M.brass);
  for (const x of [-0.6, -0.3]) for (const z of [-4.15, -3.85]) cyl(0.1, 0.1, 0.015, M.black, x, G + 0.95, z);
  box(2.4, 0.6, 0.02, M.bathTile, 0.25, G + 1.24 - 0.45, -4.37);
  cabinet(-0.55, G + 1.65, -4.2, 0, 0.9, 0.8, 0.36, 2);
  cabinet(-0.7, G, -2.2, 0, 1.5, 0.9, 0.7, 3);           // island
  soft(1.65, 0.07, 0.9, M.wood, -0.7, G + 0.93, -2.2);
  for (const [x, col] of [[-1.1, M.terracotta], [-0.3, M.metal]]) {
    const g = prop('cookware', x, G + 0.97, -2.2);
    cyl(0.13, 0.11, 0.14, col, 0, 0.07, 0, g); sphere(0.03, M.iron, 0, 0.16, 0, g);
  }
  // Refrigerator
  const fr = piece(-3.6, G, -3.0, Math.PI / 2);
  soft(0.85, 1.85, 0.68, M.metal, 0, 0.925, 0, fr);
  box(0.83, 0.012, 0.01, M.black, 0, 1.25, 0.345, fr);
  for (const y of [0.9, 1.5]) box(0.03, 0.4, 0.04, M.iron, 0.32, y, 0.37, fr);
  solidPiece(fr, 0.85, 1.85, 0.68);

  /* ---- upstairs: master bedroom ---- */
  bed(-6.2, -2.9, 0, M.fabricRed);
  for (const x of [-7.45, -4.95]) {
    cabinet(x, U, -4.05, 0, 0.45, 0.55, 0.45, 1);
    cyl(0.03, 0.09, 0.3, M.brass, x, U + 0.7, -4.05);
    cyl(0.11, 0.18, 0.22, M.bulb, x, U + 0.95, -4.05).castShadow = false;
  }
  cabinet(-6.8, U, 4.02, Math.PI, 1.8, 2.2, 0.6, 4);
  floor(-7.2, -5.2, U + 0.012, -1.6, 1.0, M.fabric, 0.012);
  chair(-5.0, U, 2.2, -2.4);

  /* ---- study ---- */
  table(0.7, U, 3.65, 1.5, 0.75, 0.75);
  chair(0.7, U, 2.95, 0);
  const mon = prop('monitor', 0.7, U + 0.79, 3.85, Math.PI);
  box(0.66, 0.4, 0.04, M.black, 0, 0.32, 0, mon);
  box(0.62, 0.36, 0.005, M.screen, 0, 0.32, 0.023, mon);
  box(0.05, 0.14, 0.05, M.metal, 0, 0.07, -0.02, mon); box(0.25, 0.02, 0.17, M.metal, 0, 0.01, 0, mon);
  const kb = prop('keyboard', 0.7, U + 0.79, 3.5); box(0.45, 0.025, 0.16, M.black, 0, 0.013, 0, kb);
  bookshelf(-3.9, U, 2.0, Math.PI / 2, 1.6);
  sofa(-1.9, U, -1.2, 0, 1.7);
  pot(-3.75, U, 3.9, 1.2);

  /* ---- bathroom ---- */
  const tub = piece(-3.2, U, -3.95);
  soft(1.7, 0.55, 0.78, M.ceramic, 0, 0.3, 0, tub, 0.22);
  soft(1.45, 0.02, 0.56, M.bathTile, 0, 0.577, 0, tub, 0.01);
  rod(V(0.65, 0.55, -0.3), V(0.65, 0.85, -0.3), 0.022, M.brass, tub);
  solidPiece(tub, 1.7, 0.6, 0.78);
  const wc = piece(-3.7, U, -2.45, Math.PI / 2);
  cyl(0.2, 0.13, 0.4, M.ceramic, 0, 0.2, 0.08, wc);
  soft(0.44, 0.07, 0.54, M.ceramic, 0, 0.43, 0.1, wc, 0.03);
  soft(0.46, 0.45, 0.2, M.ceramic, 0, 0.65, -0.24, wc);
  solidPiece(wc, 0.5, 0.8, 0.7);
  cabinet(-2.2, U, -2.18, Math.PI, 1.0, 0.85, 0.52, 2);
  soft(1.05, 0.05, 0.56, M.ceramic, -2.2, U + 0.88, -2.18);
  cyl(0.19, 0.13, 0.11, M.ceramic, -2.2, U + 0.96, -2.2);
  box(0.8, 1.0, 0.02, new THREE.MeshStandardMaterial({ color: 0xdfe8ea, metalness: 1, roughness: 0.05 }), -2.2, U + 1.65, -1.9);

  /* ---- guest room over garage ---- */
  bed(6.8, -0.4, -Math.PI / 2 + Math.PI, M.fabric);
  cabinet(8.55, U, 2.2, -Math.PI / 2, 1.4, 1.0, 0.5, 3);
  table(4.4, U, 2.3, 0.8, 0.8, 0.65, true);
  chair(4.4, U, 1.6, 0); chair(5.2, U, 2.3, -Math.PI / 2);
  pot(4.4, U + 0.68, 2.3, 0.5);
  floor(4.8, 7.8, U + 0.012, -1.8, 1.2, M.fabricRed, 0.012);

  /* ---- garage contents ---- */
  const bench = table(7.0, GF, -3.95, 2.2, 0.7, 0.9);
  box(2.2, 1.0, 0.04, M.fence, 0, 1.6, -0.32, bench);
  for (let i = 0; i < 7; i++) {
    const t = prop(i % 2 ? 'wrench' : 'hammer', 6.1 + i * 0.3, GF + 0.94, -3.85, rr(-0.4, 0.4));
    box(0.035, 0.03, 0.3, i % 2 ? M.metal : M.wood, 0, 0.015, 0, t);
    box(0.13, 0.05, 0.05, M.metal, 0, 0.025, 0.15, t);
  }
  const tb = prop('toolbox', 7.8, GF + 0.94, -4.0);
  soft(0.45, 0.2, 0.22, M.red, 0, 0.1, 0, tb, 0.02);
  rod(V(-0.14, 0.25, 0), V(0.14, 0.25, 0), 0.015, M.iron, tb);
  const rack = piece(8.6, GF, 0.6, -Math.PI / 2);
  for (const sx of [-0.9, 0.9]) for (const sz of [-0.22, 0.22]) box(0.04, 1.9, 0.04, M.metal, sx, 0.95, sz, rack);
  for (const y of [0.15, 0.75, 1.35, 1.88]) box(1.85, 0.035, 0.5, M.metal, 0, y, 0, rack);
  solidPiece(rack, 1.85, 1.9, 0.5);
  for (const y of [0.17, 0.77, 1.37]) for (const z of [0.05, 0.65, 1.2]) crate(8.6, GF + y, z, rr(0.3, 0.45));
  crate(8.3, GF, 2.6, 0.6); crate(8.35, GF + 0.45, 2.6, 0.4); crate(7.8, GF, 3.4, 0.5);
  const ext = prop('extinguisher', 3.35, GF, 3.9);
  cyl(0.09, 0.09, 0.44, M.red, 0, 0.22, 0, ext); sphere(0.09, M.red, 0, 0.44, 0, ext);
  cyl(0.025, 0.025, 0.09, M.iron, 0, 0.55, 0, ext); box(0.14, 0.025, 0.035, M.black, 0.05, 0.6, 0, ext);
  cyl(0.33, 0.33, 1.5, M.ceramic, 3.6, GF + 0.85, -1.6, group, 24);       // water heater
  cyl(0.05, 0.05, 1.9, M.metal, 3.6, GF + 2.55, -1.6);
  collide(3.25, 3.95, GF, 1.75, -1.95, -1.25);
  for (const [z, mat] of [[0.2, M.plastic], [1.1, M.iron]]) {
    const g = prop('trashBin', 3.6, GF, z);
    cyl(0.33, 0.27, 0.95, mat, 0, 0.53, 0, g, 4).rotation.y = Math.PI / 4;
    soft(0.55, 0.08, 0.55, mat, 0, 1.04, 0, g);
    for (const s of [-1, 1]) cyl(0.08, 0.08, 0.05, M.black, s * 0.2, 0.08, -0.2, g).rotation.z = Math.PI / 2;
  }
  const barrel = prop('barrel', 8.3, GF, -3.0);
  cyl(0.28, 0.28, 0.85, M.plastic, 0, 0.425, 0, barrel, 24);
  for (const y of [0.15, 0.7]) cyl(0.295, 0.295, 0.04, M.iron, 0, y, 0, barrel, 24);

  /* ============================ SITE / EXTERIOR ========================= */
  function foliage(x, y, z, rx, ry, rz, n, hue, parent = group) {
    const g = new THREE.SphereGeometry(1, 5, 3); g.scale(0.045, 0.014, 0.028);
    const inst = new THREE.InstancedMesh(g, M.leaf, n), o = new THREE.Object3D(), c = new THREE.Color();
    for (let i = 0; i < n; i++) {
      const a = rand() * Math.PI * 2, b = Math.acos(rr(-1, 1)), r = Math.cbrt(rr(0.25, 1));
      o.position.set(x + Math.sin(b) * Math.cos(a) * rx * r, y + Math.cos(b) * ry * r, z + Math.sin(b) * Math.sin(a) * rz * r);
      o.rotation.set(rr(-1, 1), rr(0, 6), rr(-1, 1)); o.scale.setScalar(rr(0.8, 1.5)); o.updateMatrix();
      inst.setMatrixAt(i, o.matrix);
      inst.setColorAt(i, c.setHSL((hue + rr(-10, 10)) / 360, rr(0.3, 0.55), rr(0.17, 0.36)));
    }
    add(inst, parent);
  }
  // Ground: lawn pieces, drive, walk, sidewalk, kerb, street
  floor(-11, 0.9, 0.025, 4.66, 9.6, M.grass, 0.03);
  floor(2.5, 3.1, 0.025, 4.66, 9.6, M.grass, 0.03);
  floor(8.95, 12, 0.025, 4.66, 9.6, M.grass, 0.03);
  floor(-11, -8.18, 0.025, -8, 4.66, M.grass, 0.03);
  floor(9.14, 12, 0.025, -8, 4.66, M.grass, 0.03);
  floor(-8.18, 9.14, 0.02, -8, -4.68, M.grass, 0.03);
  floor(0.9, 2.5, 0.035, 5.5, 9.6, M.paver, 0.05);
  floor(3.1, 8.95, 0.045, 4.62, 9.6, M.paver, 0.06);
  floor(-11, 12, 0.06, 9.6, 11.1, M.concrete, 0.08);
  floor(3.1, 8.95, 0.065, 11.1, 11.9, M.concrete, 0.08);
  for (const [a, b] of [[-11, 3.1], [8.95, 12]]) {
    floor(a, b, 0.03, 11.1, 11.7, M.grass, 0.04);
    floor(a, b, 0.15, 11.7, 11.9, M.concrete, 0.16);
  }
  floor(-11, 12, 0.012, 11.9, 14.5, M.asphalt, 0.02);
  for (let x = -10; x < 12; x += 2.2) box(0.02, 0.005, 1.5, M.asphalt, x, 0.061, 10.35);
  // Grass blades
  const blade = new THREE.ConeGeometry(0.008, 0.09, 3); blade.translate(0, 0.045, 0);
  const lawns = [[-10.9, 0.8, 4.8, 9.5], [-10.9, -8.3, -7.8, 4.6], [9.2, 11.9, -7.8, 9.5], [-8, 9, -7.9, -5.7]];
  const grass = new THREE.InstancedMesh(blade, M.leaf, 9000), go = new THREE.Object3D(), gc = new THREE.Color();
  for (let i = 0; i < 9000; i++) {
    const a = lawns[i % 7 < 4 ? 0 : (i % 7) - 3];
    go.position.set(rr(a[0], a[1]), 0.02, rr(a[2], a[3]));
    go.rotation.set(rr(-0.3, 0.3), 0, rr(-0.3, 0.3)); go.scale.setScalar(rr(0.5, 1.3)); go.updateMatrix();
    grass.setMatrixAt(i, go.matrix);
    grass.setColorAt(i, gc.setHSL(rr(0.2, 0.27), 0.45, rr(0.22, 0.36)));
  }
  grass.receiveShadow = true; group.add(grass);
  // Foundation planting, flowers and mulch
  block(-8.6, 0.45, 0.02, 0.06, 4.66, 5.75, M.wood);
  for (let x = -8; x < 0.2; x += 0.85) {
    const r = rr(0.3, 0.45);
    foliage(x, r * 0.8, 5.2, r * 1.15, r, r, 420, x % 2 > -1 ? 95 : 75);
  }
  const petals = [0xc0392b, 0xe8e2d0, 0x9b59b6].map(c => new THREE.MeshStandardMaterial({ color: c }));
  for (let i = 0; i < 130; i++) sphere(0.025, petals[i % 3], rr(-8.2, 0.3), rr(0.07, 0.22), rr(5.55, 5.85)).castShadow = false;
  for (const x of [-8.55, -5.0, 9.35]) {                // columnar cypresses
    cyl(0.06, 0.09, 0.5, M.wood, x, 0.25, 4.95);
    foliage(x, 1.6, 4.95, 0.32, 1.4, 0.32, 1100, 110);
  }
  foliage(9.7, 0.4, 7.4, 0.55, 0.45, 0.55, 500, 85);
  foliage(-9.8, 0.45, 7.8, 0.7, 0.55, 0.7, 700, 90);
  // Background trees
  for (const [x, z] of [[-9.9, -6.2], [10.8, -6.5]]) {
    cyl(0.14, 0.24, 3, M.wood, x, 1.5, z);
    for (let i = 0; i < 6; i++) foliage(x + rr(-1, 1), rr(3, 4.8), z + rr(-0.8, 0.8), 1, 0.85, 1, 650, 100);
    collide(x - 0.22, x + 0.22, 0, 3, z - 0.22, z + 0.22);
  }
  // Wooden privacy fences
  function fence(x0, z0, x1, z1) {
    const len = Math.hypot(x1 - x0, z1 - z0), n = Math.ceil(len / 0.17);
    const g = piece((x0 + x1) / 2, 0, (z0 + z1) / 2, Math.atan2(-(z1 - z0), x1 - x0));
    for (let i = 0; i < n; i++) box(0.155, 1.75 + (i % 2) * 0.015, 0.025, M.fence, -len / 2 + (i + 0.5) * len / n, 0.92, 0, g);
    for (const y of [0.35, 1.5]) box(len, 0.09, 0.05, M.fence, 0, y, -0.04, g);
    for (let i = 0; i <= Math.ceil(len / 2.2); i++) {
      const x = -len / 2 + i * len / Math.ceil(len / 2.2);
      box(0.12, 1.95, 0.12, M.fence, x, 0.975, -0.07, g); box(0.16, 0.05, 0.16, M.wood, x, 1.97, -0.07, g);
    }
    collide(Math.min(x0, x1) - 0.08, Math.max(x0, x1) + 0.08, 0, 1.9, Math.min(z0, z1) - 0.08, Math.max(z0, z1) + 0.08);
  }
  fence(-11, -8, 12, -8);
  fence(-11, -8, -11, 3.5); fence(12, -8, 12, 3.5);
  fence(-11, 3.5, -8.15, 3.5); fence(9.15, 3.5, 12, 3.5);
  // Mailbox
  const mb = piece(9.55, 0, 11.3);
  box(0.11, 1.05, 0.11, M.wood, 0, 0.52, 0, mb);
  box(0.09, 0.09, 0.55, M.wood, 0, 1.0, 0.1, mb);
  box(0.26, 0.16, 0.46, M.iron, 0, 1.13, 0.15, mb);
  const dome = cyl(0.13, 0.13, 0.46, M.iron, 0, 1.21, 0.15, mb, 20); dome.rotation.x = Math.PI / 2;
  box(0.012, 0.2, 0.04, M.red, 0.145, 1.27, 0.08, mb);
  box(0.012, 0.07, 0.11, M.red, 0.145, 1.34, 0.11, mb);
  collide(9.4, 9.7, 0, 1.35, 11.15, 11.7);
  // Downpipes
  for (const [x, z, top] of [[-8.18, 4.25, TOP], [-8.18, -4.25, TOP], [9.18, -4.25, GTOP]]) {
    rod(V(x, 0.25, z), V(x, top - 0.15, z), 0.045, M.metal);
    rod(V(x, 0.25, z), V(x + Math.sign(x) * 0.25, 0.08, z), 0.045, M.metal);
    for (let y = 1; y < top - 0.5; y += 1.5) box(0.11, 0.04, 0.12, M.iron, x, y, z);
  }
  // AC condenser, utility meter, conduit
  box(0.9, 0.08, 0.9, M.concrete, -5.2, 0.04, -5.35);
  soft(0.75, 0.75, 0.75, M.metal, -5.2, 0.46, -5.35);
  for (let y = 0.18; y < 0.75; y += 0.07) box(0.62, 0.022, 0.01, M.black, -5.2, y, -5.73);
  cyl(0.3, 0.3, 0.02, M.black, -5.2, 0.845, -5.35, group, 24);
  collide(-5.6, -4.8, 0, 0.85, -5.75, -4.95);
  soft(0.34, 0.5, 0.14, M.metal, -8.22, 1.4, 0);
  cyl(0.11, 0.11, 0.08, M.glass, -8.32, 1.48, 0).rotation.z = Math.PI / 2;
  rod(V(-8.2, 0, 0.1), V(-8.2, 1.15, 0.1), 0.025, M.metal);
  // Loose outdoor props
  pot(-4.55, G, 3.0, 1.2); pot(1.55, G, 2.95, 1.0); pot(2.6, G, 4.15, 0.9);
  pot(3.4, 0.045, 5.15, 1.3); pot(8.8, 0.045, 5.15, 1.3);
  const can = prop('wateringCan', -7, 0.02, -5.6);
  cyl(0.14, 0.14, 0.28, M.metal, 0, 0.14, 0, can);
  rod(V(0.1, 0.08, 0), V(0.38, 0.32, 0), 0.025, M.metal, can);
  const handle = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.015, 8, 20, Math.PI), M.metal);
  handle.position.y = 0.28; add(handle, can);
  // Patio set
  table(0.6, 0.02, -6.4, 0.9, 0.9, 0.7, true);
  chair(-0.15, 0.02, -6.4, Math.PI / 2); chair(1.35, 0.02, -6.4, -Math.PI / 2);
  // House number plaque
  const [nc, nx] = canvas(256);
  nx.fillStyle = '#eadcc0'; nx.fillRect(0, 0, 256, 256);
  nx.strokeStyle = '#1f4a73'; nx.lineWidth = 14; nx.strokeRect(14, 64, 228, 128);
  nx.fillStyle = '#1f4a73'; nx.font = 'bold 92px Georgia'; nx.textAlign = 'center'; nx.fillText('10', 128, 160);
  const nt = new THREE.CanvasTexture(nc); nt.colorSpace = THREE.SRGBColorSpace;
  nt.repeat.set(1, 0.5); nt.offset.set(0, 0.25);
  const plaque = new THREE.Mesh(new THREE.PlaneGeometry(0.4, 0.2), new THREE.MeshStandardMaterial({ map: nt }));
  plaque.position.set(1.55, G + 1.65, 2.64); add(plaque);

  /* ============================== LIGHTING ============================== */
  function light(parent, x, y, z, intensity, dist, color = 0xffca88) {
    const l = new THREE.PointLight(color, intensity, dist, 2);
    l.position.set(x, y, z); l.userData.base = intensity; parent.add(l); return l;
  }
  function ceilingLamp(x, y, z, intensity) {
    cyl(0.02, 0.02, 0.2, M.iron, x, y - 0.1, z);
    cyl(0.1, 0.24, 0.16, M.iron, x, y - 0.27, z).castShadow = false;
    sphere(0.1, M.bulb, x, y - 0.37, z).castShadow = false;
    light(interiorLights, x, y - 0.55, z, intensity, 9);
  }
  ceilingLamp(-6, U - 0.2, 0, 12);
  ceilingLamp(-1.9, U - 0.2, 0.2, 12);
  ceilingLamp(0, U - 0.2, -3, 8);
  ceilingLamp(-6, TOP - 0.15, 0, 10);
  ceilingLamp(-1.2, TOP - 0.15, 0.8, 12);
  ceilingLamp(-2.6, TOP - 0.15, -3.1, 5);
  ceilingLamp(6, GTOP - 0.15, -0.5, 10);
  for (const z of [-2, 2]) {
    box(1.4, 0.07, 0.22, M.metal, 6, U - 0.24, z);
    box(1.3, 0.04, 0.16, M.bulb, 6, U - 0.29, z).castShadow = false;
    light(interiorLights, 6, U - 0.55, z, 8, 8, 0xeef4ff);
  }
  light(interiorLights, -7.1, G + 0.5, 0, 3, 4, 0xff7722);
  lantern(-0.4, G + 2.0, 2.78); lantern(1.3, G + 2.0, 2.78);
  lantern(3.45, 2.2, 4.78); lantern(8.65, 2.2, 4.78);
  light(exteriorLights, 0.45, G + 2.0, 3.2, 8, 8);
  light(exteriorLights, -3.0, U - 0.5, 3.6, 5, 6);
  light(exteriorLights, 3.45, 2.2, 5.1, 6, 7);
  light(exteriorLights, 8.65, 2.2, 5.1, 6, 7);
  light(exteriorLights, -2.4, 3.0, -5.3, 8, 9);
  lantern(-0.8, 2.9, -4.8);

  /* ---------------------------- roof tiles ------------------------------ */
  const tg = new THREE.CylinderGeometry(0.082, 0.108, TILE_LEN, 8, 1, true, -Math.PI / 2, Math.PI);
  const tiles = new THREE.InstancedMesh(tg, M.tile, tileMatrices.length), tc = new THREE.Color();
  tileMatrices.forEach((m, i) => {
    tiles.setMatrixAt(i, m);
    tiles.setColorAt(i, tc.setRGB(1, 1, 1).multiplyScalar(rr(0.75, 1.18)).offsetHSL(rr(-0.012, 0.012), 0, 0));
  });
  add(tiles);

  /* ============================== PUBLIC API ============================ */
  scene.add(group);
  const collisionBoxes = colliders.map(c => c.world);
  function refresh(c) { c.on ? c.world.copy(c.local).applyMatrix4(group.matrixWorld) : c.world.makeEmpty(); }
  function refreshColliders() { group.updateMatrixWorld(true); colliders.forEach(refresh); }
  refreshColliders();

  const raycaster = new THREE.Raycaster();
  /** Call on 'E'. Returns true if a door was toggled. */
  function interact(camera, maxDistance = 3) {
    raycaster.setFromCamera(new THREE.Vector2(0, 0), camera);
    raycaster.far = maxDistance;
    const hit = raycaster.intersectObject(group, true)
      .find(h => h.object.visible && h.object.material !== M.glass);
    let o = hit?.object;
    // Glass-only doors still need to be targetable
    if (!o) o = raycaster.intersectObjects(doors.map(d => d.object), true)[0]?.object;
    while (o && !o.userData.door) o = o.parent;
    if (!o) {
      const g = raycaster.intersectObjects(doors.map(d => d.object), true)[0];
      if (g && (!hit || g.distance <= hit.distance + 0.2)) { o = g.object; while (o && !o.userData.door) o = o.parent; }
    }
    o?.userData.door.toggle();
    return !!o;
  }

  /** hour: 0..24. Drives lamps and emissive surfaces. */
  function setTimeOfDay(hour) {
    const sun = Math.sin(((hour - 6) / 12) * Math.PI);
    const night = 1 - THREE.MathUtils.smoothstep(sun, -0.05, 0.4);
    interiorLights.children.forEach(l => (l.intensity = l.userData.base * (0.25 + 0.75 * night)));
    exteriorLights.children.forEach(l => (l.intensity = l.userData.base * night));
    exteriorLights.visible = night > 0.01;
    M.lamp.emissiveIntensity = 0.05 + night * 2.2;
    M.bulb.emissiveIntensity = 0.35 + night * 1.4;
  }
  setTimeOfDay(options.hour ?? 14);

  return {
    group, collisionBoxes, walkableMeshes, doors, pickables,
    lights: { interior: interiorLights, exterior: exteriorLights },
    interact, setTimeOfDay, refreshColliders,
    update: dt => doors.forEach(d => d.update(dt)),
  };
}