// fireStation.js — Main Fire Station (Three.js r160+)
// Units: metres. Anchor: (0,0,0) = centre of the building footprint at ground level. Front faces +Z.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/* ───────────────────────── PROCEDURAL PBR TEXTURES ───────────────────────── */
let seed = 1337;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const rr = (a, b) => a + (b - a) * rnd();

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return [c, c.getContext('2d', { willReadFrequently: true })];
}

function toTexture(c, tileW, tileH, srgb) {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(1 / tileW, 1 / tileH);       // geometry UVs are in metres
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// Sobel filter: height canvas -> tangent-space normal map (seamless).
function normalFromHeight(src, strength) {
  const { width: w, height: h } = src;
  const s = src.getContext('2d').getImageData(0, 0, w, h).data;
  const [c, g] = canvas(w, h);
  const out = g.createImageData(w, h);
  const H = (x, y) => s[(((y + h) % h) * w + ((x + w) % w)) * 4] / 255;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const dx = (H(x + 1, y) - H(x - 1, y)) * strength;
    const dy = (H(x, y - 1) - H(x, y + 1)) * strength;
    const len = Math.hypot(dx, dy, 1), i = (y * w + x) * 4;
    out.data[i] = (-dx / len * 0.5 + 0.5) * 255;
    out.data[i + 1] = (-dy / len * 0.5 + 0.5) * 255;
    out.data[i + 2] = (1 / len * 0.5 + 0.5) * 255;
    out.data[i + 3] = 255;
  }
  g.putImageData(out, 0, 0);
  return c;
}

const grey = v => `rgb(${v},${v},${v})`;

function speckle(g, w, h, n, alpha, size = 2) {
  for (let i = 0; i < n; i++) {
    g.fillStyle = rnd() > 0.5 ? `rgba(255,255,255,${alpha})` : `rgba(0,0,0,${alpha})`;
    g.fillRect(rnd() * w, rnd() * h, rr(1, size), rr(1, size));
  }
}

function pbr({ size = 512, tile = [2, 2], base, rough = 0.8, metal = 0, strength = 2, paint, extra = {} }) {
  const [cc, c] = canvas(size, size), [hc, h] = canvas(size, size);
  const [rc, r] = canvas(size, size), [mc, m] = canvas(size, size);
  c.fillStyle = base; c.fillRect(0, 0, size, size);
  h.fillStyle = grey(128); h.fillRect(0, 0, size, size);
  r.fillStyle = grey(rough * 255 | 0); r.fillRect(0, 0, size, size);
  m.fillStyle = grey(metal * 255 | 0); m.fillRect(0, 0, size, size);
  paint?.(c, h, r, size, m);
  return new THREE.MeshStandardMaterial({
    map: toTexture(cc, ...tile, true),
    normalMap: toTexture(normalFromHeight(hc, strength), ...tile, false),
    roughnessMap: toTexture(rc, ...tile, false),
    metalnessMap: toTexture(mc, ...tile, false),
    roughness: 1, metalness: 1, ...extra,
  });
}

function brickPaint(c, h, r, S) {
  c.fillStyle = '#a99c90'; c.fillRect(0, 0, S, S);      // mortar
  h.fillStyle = grey(60); h.fillRect(0, 0, S, S);
  const bw = S / 8, bh = S / 16, gap = 6;
  const tones = ['#8e3f30', '#9a4634', '#853a2e', '#a24d38', '#91402f', '#7c362b'];
  for (let row = 0; row < 16; row++) for (let i = -1; i < 8; i++) {
    const x = i * bw + (row % 2) * bw / 2, y = row * bh;
    const tone = tones[rnd() * tones.length | 0], hv = rr(165, 195) | 0, rv = rr(200, 245) | 0;
    // draw with wrap copy so the half-bricks at the seam match
    for (const ox of (x < 0 ? [x, x + S] : [x])) {
      c.fillStyle = tone; c.fillRect(ox + gap / 2, y + gap / 2, bw - gap, bh - gap);
      h.fillStyle = grey(hv); h.fillRect(ox + gap / 2, y + gap / 2, bw - gap, bh - gap);
      r.fillStyle = grey(rv); r.fillRect(ox + gap / 2, y + gap / 2, bw - gap, bh - gap);
    }
  }
  speckle(c, S, S, 14000, 0.09, 3); speckle(h, S, S, 9000, 0.18, 3);
}

const grain = (n, a) => (c, h, r, S) => { speckle(c, S, S, n, a, 3); speckle(h, S, S, n, a * 1.6, 3); speckle(r, S, S, n / 2, a, 6); };

function panelPaint(c, h, r, S) {       // large-format pale cladding with reveals and streaks
  grain(5000, 0.05)(c, h, r, S);
  for (let i = 0; i < 40; i++) { c.fillStyle = 'rgba(90,85,75,0.035)'; c.fillRect(rnd() * S, 0, rr(2, 9), rr(40, S)); }
  for (const g of [c, h]) {
    g.fillStyle = g === c ? '#aaa69c' : grey(40);
    g.fillRect(0, 0, S, 4); g.fillRect(0, S / 2, S, 4); g.fillRect(0, 0, 4, S);
  }
}

function slabPaint(c, h, r, S) {
  grain(16000, 0.07)(c, h, r, S);
  for (let i = 0; i < 22; i++) {            // oil stains / tyre polish
    const x = rr(60, S - 60), y = rr(60, S - 60), rad = rr(10, 55);
    const gr = c.createRadialGradient(x, y, 0, x, y, rad);
    gr.addColorStop(0, 'rgba(35,30,25,0.16)'); gr.addColorStop(1, 'rgba(35,30,25,0)');
    c.fillStyle = gr; c.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    r.fillStyle = 'rgba(40,40,40,0.25)'; r.beginPath(); r.arc(x, y, rad * 0.6, 0, 7); r.fill();
  }
  c.fillStyle = 'rgba(40,40,40,0.5)'; h.fillStyle = grey(50);
  for (const g of [c, h]) { g.fillRect(0, 0, S, 3); g.fillRect(0, 0, 3, S); }
}

function ribPaint(n) {                       // horizontal ribs: sectional / roll-up doors
  return (c, h, r, S) => {
    for (let i = 0; i < n; i++) {
      const y = i * S / n;
      h.fillStyle = grey(190); h.fillRect(0, y + 4, S, S / n - 8);
      h.fillStyle = grey(70); h.fillRect(0, y, S, 4);
      c.fillStyle = 'rgba(0,0,0,0.25)'; c.fillRect(0, y, S, 4);
      c.fillStyle = 'rgba(255,255,255,0.12)'; c.fillRect(0, y + 5, S, 3);
    }
    speckle(c, S, S, 2500, 0.05);
  };
}

function tilePaint(n, line) {
  return (c, h, r, S) => {
    speckle(c, S, S, 6000, 0.05);
    for (let i = 0; i < n; i++) for (const g of [c, h]) {
      g.fillStyle = g === c ? line : grey(60);
      g.fillRect(i * S / n, 0, 3, S); g.fillRect(0, i * S / n, S, 3);
    }
  };
}

function diamondPaint(c, h, r, S) {
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    for (const g of [h, c]) {
      g.save(); g.translate((x + .5) * S / 16, (y + .5) * S / 16); g.rotate((x + y) % 2 ? .78 : -.78);
      g.fillStyle = g === h ? grey(220) : 'rgba(255,255,255,0.25)'; g.fillRect(-11, -3, 22, 6); g.restore();
    }
  }
  speckle(r, S, S, 3000, 0.15, 5);
}

function textTexture(text, { w = 1024, h = 128, font = 'bold 90px Arial', color = '#fff', bg = null } = {}) {
  const [c, g] = canvas(w, h);
  if (bg) { g.fillStyle = bg; g.fillRect(0, 0, w, h); }
  g.font = font; g.fillStyle = color; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, w / 2, h / 2, w * 0.96);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

function screenTexture(kind) {
  const [c, g] = canvas(512, 320);
  g.fillStyle = '#06121f'; g.fillRect(0, 0, 512, 320);
  if (kind === 'map') {
    g.strokeStyle = '#2b6f8f';
    for (let i = 0; i < 26; i++) { g.beginPath(); g.moveTo(rnd() * 512, 0); g.lineTo(rnd() * 512, 320); g.moveTo(0, rnd() * 320); g.lineTo(512, rnd() * 320); g.stroke(); }
    for (let i = 0; i < 7; i++) { g.fillStyle = i < 2 ? '#ff4136' : '#33dd77'; g.beginPath(); g.arc(rr(30, 480), rr(30, 290), 7, 0, 7); g.fill(); }
  } else {
    g.font = '18px monospace';
    ['ENGINE 1   AVAILABLE', 'ENGINE 2   AVAILABLE', 'LADDER 1   IN QUARTERS', 'RESCUE 1   AVAILABLE', 'CH 1 DISPATCH  --  CLEAR']
      .forEach((s, i) => { g.fillStyle = i === 4 ? '#ffcc33' : '#55ee99'; g.fillText(s, 24, 50 + i * 44); });
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function buildMaterials(overrides) {
  seed = 1337;
  const std = (color, roughness = 0.6, metalness = 0, extra = {}) =>
    new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });
  const glow = (color, emissive, k = 1) => std(color, 0.4, 0, { emissive, emissiveIntensity: k });
  return {
    brick: pbr({ size: 1024, tile: [1.8, 1.2], base: '#8e3f30', rough: 0.88, strength: 3.2, paint: brickPaint }),
    panel: pbr({ tile: [2.4, 2.4], base: '#d3d0c6', rough: 0.82, paint: panelPaint }),
    stone: pbr({ tile: [1.5, 1.5], base: '#c9c5ba', rough: 0.75, paint: grain(9000, 0.08) }),
    drywall: pbr({ tile: [2, 2], base: '#dcd9d0', rough: 0.9, strength: 0.8, paint: grain(5000, 0.035) }),
    block: pbr({ tile: [1.6, 1.6], base: '#c4c6c0', rough: 0.85, paint: tilePaint(4, '#9a9c96') }),
    slab: pbr({ size: 1024, tile: [6, 6], base: '#8b8984', rough: 0.68, paint: slabPaint }),
    apron: pbr({ tile: [4, 4], base: '#a5a299', rough: 0.9, paint: slabPaint }),
    asphalt: pbr({ tile: [4, 4], base: '#46474a', rough: 0.93, strength: 3, paint: grain(30000, 0.13) }),
    roofing: pbr({ tile: [4, 4], base: '#66686a', rough: 0.95, paint: grain(14000, 0.12) }),
    grass: pbr({ tile: [3, 3], base: '#566b35', rough: 1, strength: 4, paint: grain(30000, 0.18) }),
    leaf: pbr({ tile: [1, 1], base: '#4d6b31', rough: 0.9, strength: 6, paint: grain(12000, 0.3) }),
    bark: pbr({ tile: [1, 1], base: '#5a4636', rough: 1, strength: 5, paint: grain(8000, 0.25) }),
    ceiling: pbr({ tile: [1.2, 1.2], base: '#e4e2dc', rough: 0.95, paint: tilePaint(2, '#b4b2ac') }),
    floorTile: pbr({ tile: [2, 2], base: '#8f8a80', rough: 0.45, paint: tilePaint(4, '#6d695f') }),
    wood: pbr({ tile: [1.2, 1.2], base: '#8a6844', rough: 0.55, paint: (c, h, r, S) => { for (let i = 0; i < 500; i++) { c.fillStyle = `rgba(50,30,12,${rr(.05, .2)})`; c.fillRect(rnd() * S, rnd() * S, rr(30, 180), rr(1, 3)); } } }),
    bayDoor: pbr({ tile: [1.76, 1.76], base: '#a5251d', rough: 0.45, metal: 0.25, paint: ribPaint(8) }),
    rollup: pbr({ tile: [0.8, 0.8], base: '#b9bec2', rough: 0.35, metal: 0.85, paint: ribPaint(10) }),
    diamond: pbr({ tile: [0.6, 0.6], base: '#a8adb0', rough: 0.35, metal: 0.9, strength: 3, paint: diamondPaint }),

    frame: std(0x2b3036, 0.4, 0.7), steel: std(0x8d949a, 0.35, 0.85), chrome: std(0xe8ecef, 0.12, 1),
    dark: std(0x1b1d20, 0.6, 0.3), rubber: std(0x121212, 0.92), white: std(0xeeeeea, 0.5),
    red: std(0xb11f18, 0.28, 0.35), redTrim: std(0x8f1c17, 0.45, 0.3), yellow: std(0xe6b416, 0.5, 0.2),
    orange: std(0xe8601c, 0.6), blue: std(0x2d4a70, 0.85), tan: std(0x9c8254, 0.9), green: std(0x2f5b43, 0.6, 0.2),
    brass: std(0xc9a24b, 0.22, 1), linen: std(0xd8d6d0, 0.95), sofa: std(0x3b4654, 0.95),
    glass: new THREE.MeshPhysicalMaterial({ color: 0x8fb4c8, roughness: 0.04, metalness: 0.1, transparent: true, opacity: 0.28, depthWrite: false, side: THREE.DoubleSide }),
    lampIn: glow(0xffffff, 0xfff1d6, 1.6), lampOut: glow(0xfff0d0, 0xffc978, 0),
    headlight: glow(0xffffff, 0xfff6dd, 0.3),
    beaconR: glow(0x991111, 0xff1500, 1), beaconW: glow(0xbbbbbb, 0xffffff, 0.2),
    screenA: new THREE.MeshBasicMaterial({ map: screenTexture('map') }),
    screenB: new THREE.MeshBasicMaterial({ map: screenTexture('status') }),
    ...overrides,
  };
}

/* ─────────────────────────────── BUILDING ─────────────────────────────── */
export function createBuilding(scene, materials = {}) {
  const M = buildMaterials(materials);

  const root = new THREE.Group(); root.name = 'MainFireStation';
  const statics = new THREE.Group();     // merged by material at the end
  const walkGroup = new THREE.Group();   // invisible raycast floors and ramps
  const doorGroup = new THREE.Group();
  const propGroup = new THREE.Group();
  const lightIn = new THREE.Group(), lightOut = new THREE.Group();

  const local = [], colliders = [];      // local = building space, colliders = world space
  const walkables = [], doors = [], pickables = [];

  /* ── primitive helpers ── */
  function worldUV(geo, ox, oy, oz) {
    const p = geo.attributes.position, n = geo.attributes.normal, uv = geo.attributes.uv;
    for (let i = 0; i < p.count; i++) {
      const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
      const x = p.getX(i) + ox, y = p.getY(i) + oy, z = p.getZ(i) + oz;
      if (ax >= ay && ax >= az) uv.setXY(i, z, y);
      else if (ay >= az) uv.setXY(i, x, z);
      else uv.setXY(i, x, y);
    }
  }
  function mesh(parent, geo, mat, x = 0, y = 0, z = 0) {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.castShadow = mat !== M.glass; m.receiveShadow = true;
    parent.add(m);
    return m;
  }
  function box(parent, mat, w, h, d, x, y, z, r = 0) {
    const geo = r > 0
      ? new RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 2.1, h / 2.1, d / 2.1))
      : new THREE.BoxGeometry(w, h, d);
    worldUV(geo, x, y, z);
    return mesh(parent, geo, mat, x, y, z);
  }
  const span = (parent, mat, x0, x1, y0, y1, z0, z1, r = 0) =>
    box(parent, mat, x1 - x0, y1 - y0, z1 - z0, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, r);
  function cyl(parent, mat, r, h, x, y, z, rx = 0, rz = 0, seg = 16, r2 = r) {
    const m = mesh(parent, new THREE.CylinderGeometry(r2, r, h, seg), mat, x, y, z);
    m.rotation.set(rx, 0, rz);
    return m;
  }
  function rod(parent, mat, a, b, r = 0.03, seg = 8) {
    const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A);
    const m = mesh(parent, new THREE.CylinderGeometry(r, r, d.length(), seg), mat);
    m.position.copy(A).add(B).multiplyScalar(0.5);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
    return m;
  }
  function collide(x0, x1, y0, y1, z0, z1) {
    const b = new THREE.Box3(new THREE.Vector3(x0, y0, z0), new THREE.Vector3(x1, y1, z1));
    local.push(b); colliders.push(b.clone());
    return local.length - 1;
  }
  const solid = (parent, mat, x0, x1, y0, y1, z0, z1, r = 0) => {
    collide(x0, x1, y0, y1, z0, z1);
    return span(parent, mat, x0, x1, y0, y1, z0, z1, r);
  };
  const hidden = new THREE.MeshBasicMaterial({ visible: false });
  function walk(x0, x1, z0, z1, y) {
    const m = span(walkGroup, hidden, x0, x1, y - 0.05, y, z0, z1);
    m.userData.walkable = true; walkables.push(m);
  }
  function decal(parent, tex, w, h, x, y, z, ry = 0) {
    const m = mesh(parent, new THREE.PlaneGeometry(w, h),
      new THREE.MeshStandardMaterial({ map: tex, transparent: true, alphaTest: 0.3, roughness: 0.5 }), x, y, z);
    m.rotation.y = ry; m.castShadow = false;
    return m;
  }

  /* ── walls with real openings ── */
  // axis 'x': wall runs along X at z=at.  axis 'z': runs along Z at x=at.  out = side facing outdoors.
  function wall({ axis, at, from, to, y0, y1, t = 0.35, out = 1, outer, inner = M.drywall, openings = [] }) {
    const piece = (a, b, lo, hi) => {
      if (b - a < 0.01 || hi - lo < 0.01) return;
      for (const [mat, side] of [[outer, out], [inner, -out]]) {
        const c = at + side * t / 4;
        if (axis === 'x') span(statics, mat, a, b, lo, hi, c - t / 4, c + t / 4);
        else span(statics, mat, c - t / 4, c + t / 4, lo, hi, a, b);
      }
      if (axis === 'x') collide(a, b, lo, hi, at - t / 2, at + t / 2);
      else collide(at - t / 2, at + t / 2, lo, hi, a, b);
    };
    let cur = from;
    for (const o of [...openings].sort((p, q) => p.c - q.c)) {
      const a = o.c - o.w / 2, b = o.c + o.w / 2;
      piece(cur, a, y0, y1);
      piece(a, b, y0, o.y0);
      piece(a, b, o.y1, y1);
      if (o.type === 'window') windowUnit(axis, at, out, t, o);
      cur = b;
    }
    piece(cur, to, y0, y1);
  }

  // local frame: u along wall, v up, n toward outdoors
  function place(axis, at, out, mat, u, v, n, du, dv, dn, r = 0) {
    return axis === 'x'
      ? box(statics, mat, du, dv, dn, u, v, at + out * n, r)
      : box(statics, mat, dn, dv, du, at + out * n, v, u, r);
  }

  function windowUnit(axis, at, out, t, o) {
    const P = (...a) => place(axis, at, out, ...a);
    const h = o.y1 - o.y0, mid = (o.y0 + o.y1) / 2, f = 0.09;
    for (const s of [-1, 1]) P(M.frame, o.c + s * (o.w / 2 - f / 2), mid, 0.04, f, h, 0.14, 0.012);
    for (const v of [o.y0 + f / 2, o.y1 - f / 2]) P(M.frame, o.c, v, 0.04, o.w, f, 0.14, 0.012);
    const cols = o.cols ?? 2;
    for (let i = 1; i < cols; i++) P(M.frame, o.c - o.w / 2 + i * o.w / cols, mid, 0.05, 0.05, h, 0.09);
    P(M.frame, o.c, o.y0 + h * 0.3, 0.05, o.w, 0.05, 0.09);
    P(M.glass, o.c, mid, 0.02, o.w - f, h - f, 0.015);
    P(M.stone, o.c, o.y0 - 0.06, t / 2 + 0.06, o.w + 0.24, 0.12, 0.22, 0.02);      // sill
    P(M.stone, o.c, o.y1 + 0.09, t / 2 + 0.02, o.w + 0.16, 0.18, 0.08, 0.015);     // lintel
    P(M.wood, o.c, o.y0 - 0.02, -t / 2 - 0.04, o.w + 0.1, 0.05, 0.14, 0.01);       // stool
    if (axis === 'x') collide(o.c - o.w / 2, o.c + o.w / 2, o.y0, o.y1, at - 0.06, at + 0.06);
    else collide(at - 0.06, at + 0.06, o.y0, o.y1, o.c - o.w / 2, o.c + o.w / 2);
  }

  /* ── doors ── */
  function registerDoor(group, open, apply, speed) {
    const d = {
      group, open, t: open ? 1 : 0, speed,
      toggle() { this.open = !this.open; },
      update(dt) {
        const goal = this.open ? 1 : 0;
        if (this.t === goal) return false;
        this.t = THREE.MathUtils.clamp(this.t + Math.sign(goal - this.t) * dt * this.speed, 0, 1);
        apply(this.t * this.t * (3 - 2 * this.t));
        return true;
      },
    };
    group.userData.interactive = 'door';
    group.userData.door = d;
    doorGroup.add(group); doors.push(d);
    apply(d.t);
    return d;
  }

  function swingDoor({ axis, at, c, w, h, base = 0, swing = 1, glazed = false, mat = M.redTrim }) {
    const g = new THREE.Group(), pivot = new THREE.Group();
    if (axis === 'x') g.position.set(c - w / 2, base, at);
    else { g.position.set(at, base, c - w / 2); g.rotation.y = -Math.PI / 2; }
    g.add(pivot);
    const lw = w - 0.04;
    if (glazed) {
      for (const x of [0.08, lw - 0.08]) box(pivot, mat, 0.16, h - 0.04, 0.07, x, h / 2, 0, 0.012);
      box(pivot, mat, lw - 0.3, 0.9, 0.07, lw / 2, 0.47, 0, 0.012);
      box(pivot, mat, lw - 0.3, 0.16, 0.07, lw / 2, h - 0.12, 0, 0.012);
      box(pivot, M.glass, lw - 0.3, h - 1.1, 0.015, lw / 2, (h - 0.2 + 0.92) / 2, 0);
    } else {
      box(pivot, mat, lw, h - 0.04, 0.07, lw / 2, h / 2, 0, 0.015);
      for (const y of [0.55, 1.75]) box(pivot, mat, lw - 0.3, 0.55, 0.095, lw / 2, y, 0, 0.02);
    }
    for (const s of [-1, 1]) {
      cyl(pivot, M.chrome, 0.018, 0.16, lw - 0.16, 1.05, s * 0.09, 0, Math.PI / 2);
      cyl(pivot, M.chrome, 0.015, 0.06, lw - 0.09, 1.05, s * 0.06, Math.PI / 2);
    }
    box(g, M.frame, 0.06, h, 0.4, -0.01, h / 2, 0);
    box(g, M.frame, 0.06, h, 0.4, w + 0.01, h / 2, 0);
    box(g, M.frame, w + 0.08, 0.07, 0.4, w / 2, h + 0.01, 0);

    const idx = axis === 'x'
      ? collide(c - w / 2, c + w / 2, base, base + h, at - 0.08, at + 0.08)
      : collide(at - 0.08, at + 0.08, base, base + h, c - w / 2, c + w / 2);
    const closed = local[idx].clone();
    registerDoor(g, false, k => {
      pivot.rotation.y = swing * k * Math.PI * 0.55;
      if (k > 0.15) local[idx].makeEmpty(); else local[idx].copy(closed);
    }, 1.4);
  }

  function bayDoor(cx, w, H, z, open) {
    const g = new THREE.Group(), panels = [], n = 5, ph = H / n;
    for (let i = 0; i < n; i++) {
      const p = new THREE.Group();
      box(p, M.bayDoor, w - 0.08, ph - 0.015, 0.09, 0, 0, 0, 0.012);
      if (i === 2 || i === 3) for (let k = 0; k < 4; k++) {    // vision lites
        const x = -w / 2 + (k + 0.5) * w / 4;
        box(p, M.frame, w / 4 - 0.28, ph - 0.24, 0.11, x, 0, 0, 0.04);
        box(p, M.screenGlass ?? M.chrome, w / 4 - 0.4, ph - 0.36, 0.12, x, 0, 0, 0.03);
      }
      if (i === 0) box(p, M.rubber, w - 0.1, 0.07, 0.11, 0, -ph / 2 + 0.035, 0);
      g.add(p); panels.push(p);
    }
    g.position.set(cx, 0, z);
    for (const s of [-1, 1]) {                                // tracks + push buttons
      box(g, M.steel, 0.07, H, 0.09, s * (w / 2 + 0.02), H / 2, -0.12);
      box(g, M.steel, 0.07, 0.07, H, s * (w / 2 + 0.02), H + 0.08, -H / 2 - 0.1);
    }
    for (const bz of [0.24, -0.46]) {
      box(g, M.yellow, 0.22, 0.34, 0.1, w / 2 + 0.35, 1.3, bz, 0.02);
      cyl(g, M.red, 0.04, 0.04, w / 2 + 0.35, 1.36, bz + Math.sign(bz) * 0.06, Math.PI / 2);
    }
    const idx = collide(cx - w / 2, cx + w / 2, 0, H, z - 0.1, z + 0.1);
    const closed = local[idx].clone();
    registerDoor(g, open, k => {
      panels.forEach((p, i) => {
        const s = (i + 0.5) * ph + k * H;
        const over = s - H;
        const bend = THREE.MathUtils.clamp(over / ph + 0.5, 0, 1);
        p.position.set(0, Math.min(s, H), -0.1 - Math.max(over, 0));
        p.rotation.x = -bend * Math.PI / 2;
      });
      if (k > 0.75) local[idx].makeEmpty();
      else { local[idx].copy(closed); local[idx].min.y = k * H; }
    }, 0.3);
  }

  /* ── dimensions ── */
  const UP = 5.6, BAND = 6.3, ROOF = 9.8, PAR = 10.7, T = 0.35;
  const BAYS = [-7.62, -0.54, 6.54, 13.62], BW = 5.4, BH = 4.4;

  /* ═══ EXTERIOR SHELL ═══ */
  // Front: ground bays (brick) + upper windows (panel)
  wall({ axis: 'x', at: 9.825, from: -12, to: 18, y0: 0, y1: BAND, outer: M.brick,
    openings: BAYS.map(c => ({ c, w: BW, y0: 0, y1: BH, type: 'bay' })) });
  const upWin = (c, w = 2.2, cols = 2) => ({ c, w, y0: 6.75, y1: 9.05, type: 'window', cols });
  wall({ axis: 'x', at: 9.825, from: -12, to: 18, y0: BAND, y1: ROOF, outer: M.panel,
    openings: Array.from({ length: 8 }, (_, i) => upWin(-10.15 + i * 3.6)) });
  // Back
  const loWin = c => ({ c, w: 1.8, y0: 2.2, y1: 3.8, type: 'window' });
  wall({ axis: 'x', at: -9.825, from: -18, to: 18, y0: 0, y1: BAND, out: -1, outer: M.brick,
    openings: [loWin(-12), loWin(-6), { c: 0, w: 1.2, y0: 0, y1: 2.5 }, loWin(6), loWin(12)] });
  wall({ axis: 'x', at: -9.825, from: -18, to: 18, y0: BAND, y1: ROOF, out: -1, outer: M.panel,
    openings: [-14, -9, -1, 3, 9, 13].map(c => upWin(c, 1.8)) });
  // Sides
  for (const s of [-1, 1]) {
    const zTo = s < 0 ? 4.4 : 9.65;
    wall({ axis: 'z', at: s * 17.825, from: -9.65, to: zTo, y0: 0, y1: BAND, out: s, outer: M.brick,
      openings: s > 0 ? [loWin(-6), loWin(0), loWin(6)] : [] });
    wall({ axis: 'z', at: s * 17.825, from: -9.65, to: zTo, y0: BAND, y1: ROOF, out: s, outer: M.panel,
      openings: s > 0 ? [upWin(-8, 1.6), upWin(3.5), upWin(7)] : [upWin(-8, 1.6), upWin(3, 1.6)] });
  }
  // Parapet + coping
  const parapet = (x0, x1, z0, z1) => {
    solid(statics, M.panel, x0, x1, ROOF, PAR, z0, z1);
    span(statics, M.stone, x0 - 0.1, x1 + 0.1, PAR, PAR + 0.16, z0 - 0.1, z1 + 0.1, 0.03);
  };
  parapet(-12, 18, 9.65, 10); parapet(-18, 18, -10, -9.65);
  parapet(-18, -17.65, -9.65, 4.4); parapet(17.65, 18, -9.65, 9.65);

  // Belt course, cornice, plinth, pilasters
  span(statics, M.stone, -12, 18.12, BAND - 0.1, BAND + 0.14, 10, 10.16, 0.025);
  span(statics, M.stone, -18.12, 18.12, BAND - 0.1, BAND + 0.14, -10.16, -10, 0.025);
  span(statics, M.stone, 18, 18.16, BAND - 0.1, BAND + 0.14, -10, 10, 0.025);
  span(statics, M.stone, -18.16, -18, BAND - 0.1, BAND + 0.14, -10, 4.4, 0.025);
  span(statics, M.stone, -12, 18.1, ROOF - 0.12, ROOF + 0.08, 10, 10.2, 0.02);
  for (let i = 0; i <= 8; i++)      // pale pilasters between upper windows
    span(statics, M.stone, -12.02 + i * 3.6, -11.68 + i * 3.6 + (i === 8 ? -0.1 : 0), BAND + 0.14, ROOF, 10, 10.09, 0.02);
  const piers = [-12, ...BAYS.flatMap(c => [c - BW / 2, c + BW / 2]), 18];
  for (let i = 0; i < piers.length; i += 2) {
    span(statics, M.stone, piers[i], piers[i + 1], 0, 0.55, 10, 10.09, 0.02);
  }
  for (const c of BAYS) {
    span(statics, M.stone, c - BW / 2 - 0.25, c + BW / 2 + 0.25, BH, BH + 0.3, 9.98, 10.14, 0.025);
    for (const s of [-1, 1]) span(statics, M.redTrim, c + s * BW / 2 - 0.09, c + s * BW / 2 + 0.09, 0, BH, 9.95, 10.08, 0.02);
  }

  // Signage
  decal(statics, textTexture('MAIN FIRE STATION', { w: 2048, h: 192, font: 'bold 158px Arial' }), 13.5, 1.15, 2.9, 5.38, 10.04);

  /* ═══ HOSE TOWER ═══ */
  const TT = 14.4;
  wall({ axis: 'x', at: 10.425, from: -18, to: -12, y0: 0, y1: ROOF, outer: M.brick, inner: M.block,
    openings: [{ c: -15, w: 1.3, y0: 0, y1: 2.6 }, { c: -15, w: 1.2, y0: 4.2, y1: 9.4, type: 'window', cols: 2 }] });
  wall({ axis: 'x', at: 10.425, from: -18, to: -12, y0: ROOF, y1: TT, outer: M.brick, inner: M.block,
    openings: [{ c: -15, w: 1.2, y0: 10.4, y1: 13.2, type: 'window' }] });
  wall({ axis: 'z', at: -17.825, from: 4.4, to: 10.25, y0: 0, y1: TT, out: -1, outer: M.brick, inner: M.block,
    openings: [{ c: 7.4, w: 1.0, y0: 7, y1: 9.2, type: 'window' }] });
  wall({ axis: 'z', at: -12.175, from: 4.4, to: 10.25, y0: 0, y1: ROOF, outer: M.drywall, inner: M.block });
  wall({ axis: 'z', at: -12.175, from: 4.4, to: 10.25, y0: ROOF, y1: TT, outer: M.brick, inner: M.block,
    openings: [{ c: 7.4, w: 1.0, y0: 11, y1: 13.2, type: 'window' }] });
  wall({ axis: 'x', at: 4.575, from: -17.65, to: -12.35, y0: 0, y1: ROOF, out: -1, outer: M.drywall, inner: M.block,
    openings: [{ c: -14, w: 1.2, y0: 0, y1: 2.5 }] });
  wall({ axis: 'x', at: 4.575, from: -17.65, to: -12.35, y0: ROOF, y1: TT, out: -1, outer: M.brick, inner: M.block });
  // Lantern storey: corner posts, glazing, cap
  span(statics, M.stone, -18.2, -11.8, TT, TT + 0.35, 4.2, 10.8, 0.05);
  for (const x of [-17.75, -15, -12.25]) for (const z of [4.65, 7.5, 10.35]) {
    if (x === -15 && z === 7.5) continue;
    span(statics, M.panel, x - 0.25, x + 0.25, TT + 0.35, 17.1, z - 0.25, z + 0.25, 0.03);
  }
  for (const [z, w] of [[10.35, 2.25], [4.65, 2.25]]) for (const x of [-16.38, -13.62]) {
    box(statics, M.glass, w, 2.4, 0.03, x, 15.95, z);
    for (const y of [15.2, 16.1]) box(statics, M.frame, w, 0.07, 0.1, x, y, z);
  }
  for (const x of [-17.75, -12.25]) for (const z of [6.07, 8.92]) {
    box(statics, M.glass, 0.03, 2.4, 2.35, x, 15.95, z);
    for (const y of [15.2, 16.1]) box(statics, M.frame, 0.1, 0.07, 2.35, x, y, z);
  }
  span(statics, M.stone, -18.1, -11.9, 17.1, 17.4, 4.3, 10.7, 0.04);
  span(statics, M.panel, -18.45, -11.55, 17.4, 17.75, 3.95, 11.05, 0.06);
  span(statics, M.roofing, -18.2, -11.8, 17.75, 17.85, 4.2, 10.8);
  rod(statics, M.steel, [-15, 17.8, 7.5], [-15, 21.5, 7.5], 0.06);
  for (const y of [19.2, 20.2, 21]) rod(statics, M.steel, [-15.6, y, 7.5], [-14.4, y, 7.5], 0.02);
  mesh(statics, new THREE.SphereGeometry(0.13, 12, 8), M.beaconR, -15, 21.6, 7.5);
  // Drying hoses inside the tower
  for (let i = 0; i < 7; i++) {
    const x = -17.2 + i * 0.72, low = 3.2 + (i % 3) * 0.5;
    for (const dz of [-0.14, 0.14]) rod(statics, i % 2 ? M.tan : M.linen, [x, 13.6, 6 + dz], [x, low, 6 + dz], 0.065);
    cyl(statics, M.brass, 0.09, 0.16, x, low - 0.08, 6.14);
  }
  rod(statics, M.steel, [-17.6, 13.7, 6], [-12.4, 13.7, 6], 0.07);
  swingDoor({ axis: 'x', at: 10.425, c: -15, w: 1.3, h: 2.6, swing: 1, glazed: true });
  swingDoor({ axis: 'x', at: 4.575, c: -14, w: 1.2, h: 2.5, swing: 1 });
  span(statics, M.stone, -16, -14, 2.75, 2.95, 10.6, 11.5, 0.04);                 // canopy
  decal(statics, textTexture('STATION 1', { w: 512, h: 128, bg: '#2b3036' }), 1.6, 0.4, -15, 3.35, 10.62);

  /* ═══ FLOORS, ROOF, CEILINGS ═══ */
  span(statics, M.slab, -18, 18, -0.2, 0.04, -10, 10.6);
  const upRects = [[-17.65, 17.65, -9.65, -6.4], [-15.9, 17.65, -6.4, 1], [-17.65, 17.65, 1, 4.4], [-11.85, 17.65, 4.4, 9.65]];
  for (const [x0, x1, z0, z1] of upRects) {
    span(statics, M.drywall, x0, x1, UP - 0.3, UP - 0.04, z0, z1);
    span(statics, M.floorTile, x0, x1, UP - 0.04, UP, z0, z1);
    span(statics, M.ceiling, x0, x1, 9.4, 9.43, z0, z1);
    walk(x0, x1, z0, z1, UP);
  }
  for (const [x0, x1, z0, z1] of [[-17.65, 17.65, -9.65, -4.8], [-17.65, 15.85, -4.8, 0.5], [-17.65, 17.65, 0.5, 4.4], [-12, 17.65, 4.4, 9.65]]) {
    span(statics, M.roofing, x0, x1, ROOF - 0.25, ROOF, z0, z1);
    walk(x0, x1, z0, z1, ROOF);
  }
  for (const z of [-5, 0, 5]) span(statics, M.steel, -11.8, 17.6, 5.05, UP - 0.3, z - 0.1, z + 0.1);   // exposed beams
  swingDoor({ axis: 'x', at: -9.825, c: 0, w: 1.2, h: 2.5, swing: 1 });
  BAYS.forEach(c => bayDoor(c, BW, BH, 9.82, true));

  /* ═══ STAIRS ═══ */
  function stair(x0, x1, zBottom, zTop, y0, y1, railX) {
    const rise = y1 - y0, run = zTop - zBottom, dir = Math.sign(run);
    const n = Math.round(rise / 0.175), tread = run / n;
    for (let i = 0; i < n; i++) {
      const z = zBottom + (i + 0.5) * tread, y = y0 + (i + 1) * rise / n;
      box(statics, M.diamond, x1 - x0, 0.05, Math.abs(tread) + 0.04, (x0 + x1) / 2, y - 0.025, z);
      box(statics, M.dark, x1 - x0, rise / n, 0.03, (x0 + x1) / 2, y - rise / n / 2, z - tread / 2);
      if (i % 3 === 0) rod(statics, M.steel, [railX, y, z], [railX, y + 1, z], 0.025);
    }
    for (const x of [x0, x1]) rod(statics, M.frame, [x, y0, zBottom], [x, y1 - 0.12, zTop], 0.09, 6);
    rod(statics, M.yellow, [railX, y0 + 1.05, zBottom], [railX, y1 + 1, zTop], 0.04);
    for (let i = 0; i < 12; i++) {                       // side rail collision
      const a = zBottom + run * i / 12, b = zBottom + run * (i + 1) / 12;
      collide(railX - 0.04, railX + 0.04, y0, y0 + rise * (i + 1) / 12 + 0.9, Math.min(a, b), Math.max(a, b));
    }
    collide(x0, x1, y0, y1 - 0.5, zTop - dir * 0.1 - 0.04, zTop - dir * 0.1 + 0.04);
    // invisible ramp for smooth walking
    const len = Math.hypot(run, rise);
    const ramp = box(walkGroup, hidden, x1 - x0, 0.05, len, (x0 + x1) / 2, (y0 + y1) / 2, (zBottom + zTop) / 2);
    ramp.rotation.x = -Math.atan(rise / run);
    ramp.userData.walkable = true; walkables.push(ramp);
  }
  stair(-17.6, -16.0, 2.8, -6.4, 0.04, UP, -15.95);
  stair(16.0, 17.6, -6.5, 0.5, UP, ROOF, 15.95);
  function guard(a, b) {
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.ceil(L / 1.2);
    for (let i = 0; i <= n; i++) {
      const x = a[0] + (b[0] - a[0]) * i / n, z = a[1] + (b[1] - a[1]) * i / n;
      rod(statics, M.steel, [x, UP, z], [x, UP + 1.05, z], 0.025);
    }
    for (const y of [0.55, 1.05]) rod(statics, M.yellow, [a[0], UP + y, a[1]], [b[0], UP + y, b[1]], 0.035);
    collide(Math.min(a[0], b[0]) - 0.04, Math.max(a[0], b[0]) + 0.04, UP, UP + 1.05, Math.min(a[1], b[1]) - 0.04, Math.max(a[1], b[1]) + 0.04);
  }
  guard([-15.9, -6.4], [-15.9, 1]); guard([-17.6, 1], [-15.9, 1]);

  // Roof stair penthouse
  wall({ axis: 'z', at: 15.75, from: -4.9, to: 1.9, y0: ROOF, y1: 12.4, t: 0.2, out: -1, outer: M.panel });
  wall({ axis: 'z', at: 17.75, from: -4.9, to: 1.9, y0: ROOF, y1: 12.4, t: 0.2, outer: M.panel });
  wall({ axis: 'x', at: -4.9, from: 15.85, to: 17.65, y0: ROOF, y1: 12.4, t: 0.2, out: -1, outer: M.panel });
  wall({ axis: 'x', at: 1.8, from: 15.85, to: 17.65, y0: ROOF, y1: 12.4, t: 0.2, outer: M.panel,
    openings: [{ c: 16.75, w: 1.2, y0: ROOF, y1: ROOF + 2.3 }] });
  span(statics, M.roofing, 15.55, 17.95, 12.4, 12.55, -5.1, 2.1, 0.03);
  swingDoor({ axis: 'x', at: 1.8, c: 16.75, w: 1.2, h: 2.3, base: ROOF, swing: -1 });

  /* ═══ UPPER INTERIOR ═══ */
  for (const x of [-4, 6]) {
    wall({ axis: 'z', at: x, from: -9.65, to: 9.65, y0: UP, y1: 9.4, t: 0.15, outer: M.drywall,
      openings: [{ c: 3, w: 1.2, y0: UP, y1: UP + 2.4 }] });
    swingDoor({ axis: 'z', at: x, c: 3, w: 1.2, h: 2.4, base: UP, swing: 1, glazed: true, mat: M.wood });
  }

  // Dormitory
  function bed(x, z) {
    solid(statics, M.wood, x - 0.55, x + 0.55, UP + 0.15, UP + 0.45, z - 1.05, z + 1.05, 0.03);
    span(statics, M.linen, x - 0.5, x + 0.5, UP + 0.45, UP + 0.65, z - 1, z + 1, 0.08);
    span(statics, M.blue, x - 0.52, x + 0.52, UP + 0.6, UP + 0.7, z - 0.4, z + 1.02, 0.04);
    span(statics, M.white, x - 0.35, x + 0.35, UP + 0.65, UP + 0.8, z - 0.95, z - 0.55, 0.07);
    span(statics, M.wood, x - 0.58, x + 0.58, UP, UP + 1.05, z - 1.14, z - 1.05, 0.03);
  }
  for (const x of [-14.2, -11.8, -9.4, -7]) bed(x, -8.4);
  for (const x of [-9.4, -7]) bed(x, -3.5);
  for (let i = 0; i < 8; i++) {
    const x = -11.4 + i * 0.75;
    solid(statics, M.blue, x, x + 0.72, UP, UP + 2.1, 9.05, 9.6, 0.02);
    for (let k = 0; k < 4; k++) box(statics, M.dark, 0.4, 0.02, 0.02, x + 0.36, UP + 1.8 - k * 0.07, 9.04);
    box(statics, M.chrome, 0.04, 0.16, 0.05, x + 0.6, UP + 1.1, 9.02);
  }
  cyl(statics, M.brass, 0.06, 3.8, -13, UP + 1.9, -2);                            // fire pole
  cyl(statics, M.steel, 0.6, 0.04, -13, UP + 0.02, -2, 0, 0, 32);
  collide(-13.08, -12.92, UP, 9.4, -2.08, -1.92);

  // Day room + kitchen
  solid(statics, M.wood, -3.8, 3.8, UP, UP + 0.9, -9.6, -8.9, 0.02);
  span(statics, M.stone, -3.85, 3.85, UP + 0.9, UP + 0.96, -9.65, -8.85, 0.015);
  span(statics, M.wood, -3.8, 3.8, UP + 2.35, UP + 3.1, -9.65, -9.25, 0.02);
  for (let x = -3; x <= 3; x += 1) box(statics, M.chrome, 0.3, 0.03, 0.04, x, UP + 0.75, -8.87);
  span(statics, M.chrome, -1.6, -0.6, UP + 0.96, UP + 0.98, -9.5, -9, 0.005);
  rod(statics, M.chrome, [-1.1, UP + 0.96, -9.5], [-1.1, UP + 1.3, -9.4], 0.025);
  span(statics, M.dark, 1, 1.9, UP + 0.96, UP + 0.98, -9.5, -9);
  solid(statics, M.chrome, 4.3, 5.3, UP, UP + 2, -9.6, -8.8, 0.05);
  box(statics, M.dark, 0.04, 0.8, 0.05, 4.45, UP + 1.35, -8.77);
  function table(x, y, z, w, d) {
    solid(statics, M.wood, x - w / 2, x + w / 2, y + 0.72, y + 0.8, z - d / 2, z + d / 2, 0.02);
    for (const sx of [-1, 1]) for (const sz of [-1, 1])
      rod(statics, M.frame, [x + sx * (w / 2 - 0.12), y, z + sz * (d / 2 - 0.12)], [x + sx * (w / 2 - 0.12), y + 0.73, z + sz * (d / 2 - 0.12)], 0.04);
  }
  table(0, UP, -4.5, 4.2, 1.3);
  // sofa + TV
  solid(statics, M.sofa, -2.2, 2.2, UP + 0.1, UP + 0.5, 5.4, 6.4, 0.12);
  span(statics, M.sofa, -2.2, 2.2, UP + 0.4, UP + 1.05, 5.3, 5.6, 0.12);
  for (const x of [-2.3, 2.3]) span(statics, M.sofa, x - 0.15, x + 0.15, UP + 0.1, UP + 0.75, 5.3, 6.4, 0.1);
  solid(statics, M.wood, -1.3, 1.3, UP, UP + 0.5, 8.7, 9.3, 0.03);
  span(statics, M.dark, -1.15, 1.15, UP + 0.65, UP + 1.95, 9.05, 9.15, 0.02);
  decal(statics, M.screenA.map, 2.18, 1.18, 0, UP + 1.3, 9.04, Math.PI);

  // Dispatch / watch office
  solid(statics, M.wood, 8, 13, UP + 0.72, UP + 0.8, 7.2, 8.2, 0.02);
  for (const x of [8.1, 10.5, 12.9]) span(statics, M.dark, x - 0.06, x + 0.06, UP, UP + 0.72, 7.25, 8.15);
  [8.9, 10.5, 12.1].forEach((x, i) => {
    box(statics, M.dark, 1.2, 0.75, 0.07, x, UP + 1.3, 7.95, 0.015);
    decal(statics, (i === 1 ? M.screenA : M.screenB).map, 1.12, 0.68, x, UP + 1.3, 7.905, Math.PI);
    box(statics, M.dark, 0.08, 0.2, 0.08, x, UP + 0.88, 7.98);
    box(statics, M.dark, 0.55, 0.03, 0.2, x, UP + 0.815, 7.45);
  });
  box(statics, M.frame, 4, 2.2, 0.08, 10.5, UP + 1.9, -9.6);
  decal(statics, M.screenA.map, 3.85, 2.05, 10.5, UP + 1.9, -9.55);
  table(9, UP, -4, 2, 1);
  for (let i = 0; i < 4; i++) solid(statics, M.steel, 7 + i * 0.65, 7.6 + i * 0.65, UP, UP + 1.4, -9.6, -9, 0.015);

  /* ═══ APPARATUS HALL FIT-OUT ═══ */
  // Turnout gear racks along the back wall
  function gearBay(x) {
    for (const dx of [-0.42, 0.42]) span(statics, M.steel, x + dx - 0.02, x + dx + 0.02, 0.04, 2.2, -9.6, -9.05);
    span(statics, M.steel, x - 0.44, x + 0.44, 1.85, 1.9, -9.6, -9.05);
    span(statics, M.tan, x - 0.3, x + 0.3, 0.85, 1.72, -9.5, -9.2, 0.13);           // coat
    for (const dx of [-0.38, 0.38]) span(statics, M.tan, x + dx - 0.09, x + dx + 0.09, 0.9, 1.65, -9.48, -9.25, 0.07);
    for (const y of [1.0, 1.25]) box(statics, M.yellow, 0.61, 0.06, 0.02, x, y, -9.19);
    for (const dx of [-0.16, 0.16]) {
      span(statics, M.rubber, x + dx - 0.1, x + dx + 0.1, 0.04, 0.5, -9.4, -9.15, 0.06);
      span(statics, M.rubber, x + dx - 0.1, x + dx + 0.1, 0.04, 0.18, -9.4, -8.98, 0.05);
    }
  }
  for (let i = 0; i < 9; i++) gearBay(-13.5 + i * 0.9);
  collide(-14, -5.8, 0, 2.2, -9.65, -9.05);
  // SCBA cylinder rack
  solid(statics, M.frame, 2, 5, 0.04, 0.2, -9.6, -9);
  for (let i = 0; i < 8; i++) {
    cyl(statics, M.yellow, 0.14, 0.62, 2.25 + i * 0.36, 0.51, -9.3);
    cyl(statics, M.brass, 0.04, 0.12, 2.25 + i * 0.36, 0.87, -9.3);
  }
  // Workbench + pegboard
  solid(statics, M.wood, 8, 13, 0.85, 0.95, -9.65, -8.8, 0.02);
  for (const x of [8.1, 10.5, 12.9]) span(statics, M.frame, x - 0.05, x + 0.05, 0.04, 0.85, -9.5, -8.9);
  span(statics, M.dark, 8, 13, 1.25, 2.3, -9.66, -9.6);
  for (let i = 0; i < 14; i++) {
    const x = 8.3 + i * 0.33, len = 0.3 + (i % 4) * 0.12;
    span(statics, M.chrome, x - 0.02, x + 0.02, 2.05 - len, 2.05, -9.6, -9.56, 0.01);
    box(statics, i % 3 ? M.chrome : M.red, 0.13, 0.08, 0.05, x, 2.08, -9.57, 0.02);
  }
  // Compressor, hose rack, watch desk, hose reels
  cyl(statics, M.blue, 0.42, 1.6, 15.5, 0.65, -9, 0, Math.PI / 2, 24);
  box(statics, M.dark, 0.7, 0.45, 0.5, 15.5, 1.3, -9, 0.08);
  collide(14.7, 16.3, 0, 1.6, -9.5, -8.5);
  for (let row = 0; row < 4; row++) for (let i = 0; i < 6; i++) {
    const c = mesh(statics, new THREE.TorusGeometry(0.28, 0.085, 8, 24), row % 2 ? M.tan : M.linen, 17.35, 0.55 + row * 0.62, -4 + i * 0.68);
    c.rotation.y = Math.PI / 2;
  }
  for (const z of [-4.4, -0.2]) span(statics, M.steel, 17.1, 17.6, 0.04, 2.8, z, z + 0.08);
  collide(17, 17.65, 0, 2.8, -4.4, -0.1);
  table(15.5, 0.04, 6, 1.8, 0.9);
  decal(statics, textTexture('APPARATUS FLOOR · WEAR PPE', { bg: '#b11f18', font: 'bold 62px Arial' }), 5, 0.62, -3, 3.4, -9.63);
  for (const c of BAYS) {                                // floor lane lines + exhaust hose
    for (const s of [-1, 1]) span(statics, M.yellow, c + s * 2.25 - 0.06, c + s * 2.25 + 0.06, 0.04, 0.046, -3, 9.6);
    rod(statics, M.dark, [c + 1.7, 5.1, 2], [c + 1.7, 3, 1.5], 0.11);
    rod(statics, M.steel, [c + 1.7, 5.2, 2], [c + 1.7, 5.2, -9.6], 0.14, 12);
  }

  /* ═══ FIRE APPARATUS ═══ */
  function truck(x, z, { ry = 0, aerial = false, unit = 'ENGINE 1' } = {}) {
    const g = new THREE.Group();
    g.position.set(x, 0.04, z); g.rotation.y = ry;
    span(g, M.dark, -0.9, 0.9, 0.6, 0.95, -4.5, 4.3);
    // cab
    span(g, M.red, -1.25, 1.25, 0.85, 2.15, 1.55, 4.4, 0.16);
    span(g, M.white, -1.22, 1.22, 2.95, 3.14, 1.55, 4.3, 0.08);
    for (const sx of [-1, 1]) for (const zz of [1.65, 2.95, 4.24]) span(g, M.red, sx * 1.2 - 0.07, sx * 1.2 + 0.07, 2.1, 3, zz - 0.07, zz + 0.07, 0.03);
    span(g, M.glass, -1.18, 1.18, 2.15, 2.95, 4.27, 4.3);
    box(g, M.red, 0.08, 0.82, 0.08, 0, 2.55, 4.3);
    for (const sx of [-1, 1]) {
      span(g, M.glass, sx * 1.22 - 0.01, sx * 1.22 + 0.01, 2.15, 2.95, 1.72, 4.17);
      box(g, M.chrome, 0.03, 0.06, 0.22, sx * 1.27, 1.75, 2.75);
      box(g, M.chrome, 0.03, 0.06, 0.22, sx * 1.27, 1.75, 1.85);
      rod(g, M.chrome, [sx * 1.25, 2.4, 4.15], [sx * 1.6, 2.4, 4.45], 0.025);
      box(g, M.dark, 0.14, 0.55, 0.22, sx * 1.62, 2.25, 4.47, 0.05);
      box(g, M.headlight, 0.34, 0.2, 0.06, sx * 0.85, 1.25, 4.42, 0.03);
      box(g, M.beaconR, 0.2, 0.13, 0.05, sx * 0.85, 1.55, 4.42, 0.02);
      span(g, M.white, sx * 1.255 - 0.006, sx * 1.255 + 0.006, 1.42, 1.58, -4.45, 4.3);
      decal(g, textTexture(unit, { w: 512, h: 128, color: '#ffd45a' }), 1.3, 0.32, sx * 1.268, 1.95, 2.4, sx * Math.PI / 2);
      // compartment shutters
      for (const [za, zb] of [[-4.35, -3.75], [-2.45, -1.0], [-0.85, 1.35]]) {
        span(g, M.rollup, sx * 1.255 - 0.02, sx * 1.255 + 0.02, 1.65, 2.55, za, zb);
        box(g, M.chrome, 0.05, 0.05, (zb - za) * 0.8, sx * 1.29, 1.72, (za + zb) / 2);
      }
      span(g, M.diamond, sx * 1.15 - 0.12, sx * 1.15 + 0.12, 0.72, 0.92, -0.9, 1.4);
    }
    for (let i = 0; i < 7; i++) box(g, M.chrome, 1.0, 0.035, 0.04, 0, 1.05 + i * 0.09, 4.42);
    span(g, M.chrome, -1.3, 1.3, 0.65, 1.0, 4.35, 4.75, 0.1);
    decal(g, textTexture('MAIN F.D.', { w: 512, h: 128, color: '#ffd45a' }), 1.1, 0.27, 0, 1.87, 4.41);
    // lightbar
    span(g, M.dark, -1.05, 1.05, 3.14, 3.2, 3.6, 4.0);
    for (let i = 0; i < 6; i++) box(g, i === 2 || i === 3 ? M.beaconW : M.beaconR, 0.32, 0.16, 0.34, -0.85 + i * 0.34, 3.28, 3.8, 0.05);
    // body
    span(g, M.red, -1.25, 1.25, 0.95, 2.65, -4.5, 1.4, 0.07);
    span(g, M.diamond, -1.26, 1.26, 2.65, 2.72, -4.5, 1.4);
    span(g, M.diamond, -1.3, 1.3, 0.65, 0.85, -4.85, -4.45, 0.03);
    // wheels
    for (const sx of [-1, 1]) for (const wz of [3.1, -1.75, -3.05]) {
      const tyre = mesh(g, new THREE.TorusGeometry(0.4, 0.17, 12, 28), M.rubber, sx * 1.14, 0.57, wz);
      tyre.rotation.y = Math.PI / 2;
      cyl(g, M.rubber, 0.42, 0.3, sx * 1.12, 0.57, wz, 0, Math.PI / 2, 24);
      cyl(g, M.chrome, 0.28, 0.34, sx * 1.14, 0.57, wz, 0, Math.PI / 2, 24);
      cyl(g, M.steel, 0.1, 0.42, sx * 1.14, 0.57, wz, 0, Math.PI / 2, 12);
      const arch = mesh(g, new THREE.TorusGeometry(0.66, 0.07, 6, 20, Math.PI), M.dark, sx * 1.24, 0.57, wz);
      arch.rotation.y = Math.PI / 2;
    }
    // ladder
    const ladder = (y, za, zb, halfW) => {
      for (const sx of [-halfW, halfW]) {
        rod(g, M.chrome, [sx, y, za], [sx, y, zb], 0.045);
        rod(g, M.chrome, [sx, y + 0.28, za], [sx, y + 0.28, zb], 0.035);
        for (let zz = za; zz <= zb; zz += 0.6) rod(g, M.chrome, [sx, y, zz], [sx, y + 0.28, Math.min(zz + 0.3, zb)], 0.018);
      }
      for (let zz = za; zz <= zb; zz += 0.3) rod(g, M.chrome, [-halfW, y, zz], [halfW, y, zz], 0.022);
    };
    if (aerial) {
      cyl(g, M.steel, 0.75, 0.55, 0, 3.0, -3.1, 0, 0, 24);
      ladder(3.42, -4.4, 4.9, 0.5);
    } else {
      ladder(2.92, -4.3, 1.1, 0.35);
      const reel = mesh(g, new THREE.TorusGeometry(0.3, 0.14, 10, 24), M.linen, 0, 2.85, 1.0);
      reel.rotation.x = Math.PI / 2;
    }
    statics.add(g);
    const c = Math.abs(Math.cos(ry)), s = Math.abs(Math.sin(ry));
    const hx = 1.35 * c + 4.8 * s, hz = 4.8 * c + 1.35 * s;
    collide(x - hx, x + hx, 0, 3.4, z - hz, z + hz);
  }
  truck(BAYS[0], 3.6, { unit: 'ENGINE 2' });
  truck(BAYS[3], 3.6, { aerial: true, unit: 'LADDER 1' });
  truck(-11.2, 17.6, { ry: 0.12, unit: 'RESCUE 1' });
  truck(6.5, 15.8, { unit: 'ENGINE 1' });

  /* ═══ ROOF EQUIPMENT, PIPES, LAMPS ═══ */
  function hvac(x, z, w, d) {
    solid(statics, M.steel, x - w / 2, x + w / 2, ROOF + 0.2, ROOF + 1.4, z - d / 2, z + d / 2, 0.08);
    for (const dx of [-w / 3, w / 3]) span(statics, M.dark, x + dx - 0.15, x + dx + 0.15, ROOF, ROOF + 0.2, z - d / 2, z + d / 2);
    for (const dx of [-w / 4, w / 4]) {
      cyl(statics, M.dark, 0.5, 0.08, x + dx, ROOF + 1.44, z, 0, 0, 24);
      for (let a = 0; a < 3; a++) rod(statics, M.chrome, [x + dx - 0.5 * Math.cos(a), ROOF + 1.5, z - 0.5 * Math.sin(a)], [x + dx + 0.5 * Math.cos(a), ROOF + 1.5, z + 0.5 * Math.sin(a)], 0.015);
    }
    for (let k = 0; k < 8; k++) box(statics, M.dark, w * 0.6, 0.04, 0.03, x, ROOF + 0.45 + k * 0.1, z + d / 2 + 0.01);
  }
  hvac(-7, -3, 3.2, 2); hvac(1, -4, 2.6, 1.8); hvac(9, -3, 3.2, 2);
  span(statics, M.steel, -5.4, -0.3, ROOF + 0.3, ROOF + 0.8, -3.7, -3.2, 0.05);
  for (const [x, z] of [[-13, -7], [-2, 2], [5, 4], [11, -7], [-9, 5]]) {
    cyl(statics, M.steel, 0.16, 0.8, x, ROOF + 0.4, z);
    cyl(statics, M.dark, 0.28, 0.12, x, ROOF + 0.86, z);
  }
  const dish = mesh(statics, new THREE.SphereGeometry(0.8, 24, 8, 0, Math.PI * 2, 0, 0.75), M.white, 13, ROOF + 1.7, 5);
  dish.rotation.x = Math.PI * 0.75;
  rod(statics, M.steel, [13, ROOF, 5], [13, ROOF + 1.1, 5], 0.07);
  for (const [x, z] of [[-17.3, -10.12], [17.3, -10.12], [18.12, 9.2]]) {          // downpipes
    rod(statics, M.frame, [x, 0.2, z], [x, PAR - 0.3, z], 0.08, 12);
    box(statics, M.frame, 0.35, 0.3, 0.25, x, PAR - 0.2, z, 0.04);
  }
  function lamp(x, y, z, group) {
    box(statics, M.frame, 0.34, 0.45, 0.18, x, y, z + 0.09, 0.05);
    box(statics, M.lampOut, 0.24, 0.22, 0.08, x, y - 0.1, z + 0.18, 0.04);
    if (group) {
      const l = new THREE.PointLight(0xffc27a, 0, 12, 2);
      l.position.set(x, y - 0.2, z + 0.7); l.userData.base = 25; lightOut.add(l);
    }
  }
  BAYS.forEach(c => lamp(c - BW / 2 - 0.8, 3.7, 10, true));
  lamp(17.2, 3.7, 10, true); lamp(-16.4, 2.4, 10.6, true);
  for (const x of [-8, 3, 14]) {                                                   // parapet floodlights
    rod(statics, M.frame, [x, PAR, 10], [x, PAR + 0.3, 10.5], 0.04);
    box(statics, M.frame, 0.55, 0.25, 0.35, x, PAR + 0.3, 10.55, 0.05);
    box(statics, M.lampOut, 0.45, 0.04, 0.26, x, PAR + 0.16, 10.55);
  }
  for (const x of [-6, 9]) {
    const s = new THREE.SpotLight(0xfff0d8, 0, 30, 0.85, 0.6, 2);
    s.position.set(x, PAR + 0.2, 10.8); s.target.position.set(x, 0, 18);
    s.userData.base = 250; lightOut.add(s, s.target);
  }

  /* ═══ INTERIOR LIGHTS ═══ */
  function bulb(x, y, z, base, hang) {
    if (hang) {
      rod(statics, M.frame, [x, y, z], [x, hang, z], 0.015);
      cyl(statics, M.frame, 0.4, 0.22, x, y, z, 0, 0, 20, 0.14);
      cyl(statics, M.lampIn, 0.3, 0.04, x, y - 0.13, z, 0, 0, 20);
    } else box(statics, M.lampIn, 1.4, 0.05, 0.5, x, y, z, 0.02);
    const l = new THREE.PointLight(0xfff0dc, base, 16, 2);
    l.position.set(x, y - 0.4, z); l.userData.base = base; lightIn.add(l);
  }
  for (const x of [-10, 2, 12]) for (const z of [-5, 4]) bulb(x, 4.55, z, 40, 5.3);
  for (const x of [-10, 1, 11.5]) for (const z of [-4, 5]) bulb(x, 9.37, z, 24);
  bulb(-15, 4.6, 8, 18, 5.4);
  bulb(16.8, 12.35, -1, 6);

  /* ═══ SITE ═══ */
  span(statics, M.apron, -22, 22, -0.2, 0.02, 10.6, 22);
  span(statics, M.stone, -30, 30, -0.2, 0.035, 22, 24.4);                          // sidewalk
  for (let x = -30; x <= 30; x += 2) box(statics, M.dark, 0.025, 0.004, 2.4, x, 0.038, 23.2);
  span(statics, M.asphalt, -30, 30, -0.2, 0.01, 24.4, 34);
  for (let x = -28; x < 30; x += 5) span(statics, M.white, x, x + 2.6, 0.01, 0.014, 29.1, 29.25);
  for (const z of [24.8, 33.5]) span(statics, M.white, -30, 30, 0.01, 0.014, z, z + 0.14);
  span(statics, M.apron, -22, 22, -0.2, 0.015, -16, -10);
  for (const s of [-1, 1]) {
    span(statics, M.grass, s < 0 ? -30 : 22, s < 0 ? -22 : 30, -0.2, 0.06, -18, 22);
    span(statics, M.apron, s < 0 ? -22 : 18, s < 0 ? -18 : 22, -0.2, 0.018, -10, 10.6);
  }
  walk(-30, -18, -18, 34, 0.04); walk(18, 30, -18, 34, 0.04);
  walk(-18, 18, 10.6, 34, 0.03); walk(-18, 18, -18, -10, 0.03); walk(-18, 18, -10, 10.6, 0.04);

  for (let i = 0; i <= BAYS.length; i++) {                                          // yellow bollards
    const x = i === 0 ? -11.3 : i === 4 ? 17.1 : (BAYS[i - 1] + BAYS[i]) / 2;
    cyl(statics, M.yellow, 0.13, 1.1, x, 0.57, 11);
    mesh(statics, new THREE.SphereGeometry(0.13, 16, 8), M.yellow, x, 1.12, 11);
    cyl(statics, M.dark, 0.14, 0.09, x, 0.85, 11);
    collide(x - 0.14, x + 0.14, 0, 1.2, 10.86, 11.14);
  }
  function tree(x, z, s = 1) {
    cyl(statics, M.bark, 0.25 * s, 3 * s, x, 1.5 * s, z, 0, 0, 10, 0.16 * s);
    for (let i = 0; i < 11; i++) {
      const p = [x + rr(-1.4, 1.4) * s, rr(3, 5.6) * s, z + rr(-1.4, 1.4) * s];
      rod(statics, M.bark, [x, 2.4 * s, z], p, 0.05 * s, 6);
      const geo = new THREE.IcosahedronGeometry(rr(0.7, 1.15) * s, 3);
      const a = geo.attributes.position;
      for (let k = 0; k < a.count; k++) {
        const vx = a.getX(k), vy = a.getY(k), vz = a.getZ(k);
        const f = 1 + 0.18 * Math.sin(vx * 11 + i) * Math.sin(vy * 13) * Math.sin(vz * 9 + 2);
        a.setXYZ(k, vx * f, vy * f, vz * f);
      }
      mesh(statics, geo, M.leaf, ...p);
    }
    collide(x - 0.25, x + 0.25, 0, 3 * s, z - 0.25, z + 0.25);
  }
  [[-24, 18], [-25, 8, 1.2], [-24, -3], [25, 17], [26, 5, 1.15], [24.5, -9]].forEach(a => tree(...a));
  for (let i = 0; i < 26; i++) {                                                    // shrubs
    const s = i % 2 ? 1 : -1;
    mesh(statics, new THREE.IcosahedronGeometry(rr(0.35, 0.55), 2), M.leaf, s * rr(22.6, 23.6), 0.35, -14 + (i >> 1) * 2.7);
  }
  for (let x = -22; x <= 22; x += 2) {                                              // rear fence
    rod(statics, M.frame, [x, 0, -16], [x, 1.8, -16], 0.05);
    if (x < 22) {
      for (const y of [0.3, 1.65]) rod(statics, M.frame, [x, y, -16], [x + 2, y, -16], 0.03);
      for (let k = 1; k < 10; k++) rod(statics, M.frame, [x + k * 0.2, 0.3, -16], [x + k * 0.2, 1.75, -16], 0.012, 5);
    }
  }
  collide(-22, 22, 0, 1.8, -16.08, -15.92);
  // dumpster
  solid(statics, M.green, 10, 13, 0.25, 1.55, -12.6, -11, 0.07);
  span(statics, M.dark, 9.95, 13.05, 1.55, 1.68, -12.65, -10.95, 0.04);
  for (const x of [10.3, 12.7]) for (const z of [-12.35, -11.25]) cyl(statics, M.rubber, 0.13, 0.12, x, 0.14, z, 0, Math.PI / 2);
  // hydrant
  cyl(statics, M.yellow, 0.18, 0.65, 19, 0.36, 20.5);
  mesh(statics, new THREE.SphereGeometry(0.19, 16, 8, 0, 7, 0, Math.PI / 2), M.red, 19, 0.69, 20.5);
  cyl(statics, M.yellow, 0.09, 0.56, 19, 0.45, 20.5, 0, Math.PI / 2);
  collide(18.75, 19.25, 0, 0.9, 20.25, 20.75);
  // bench
  for (let k = 0; k < 3; k++) span(statics, M.wood, -21.6, -19.4, 0.45, 0.5, 14 + k * 0.17, 14.14 + k * 0.17, 0.015);
  span(statics, M.wood, -21.6, -19.4, 0.65, 0.95, 13.9, 13.96, 0.02);
  for (const x of [-21.4, -19.6]) span(statics, M.frame, x - 0.04, x + 0.04, 0.02, 0.65, 13.95, 14.45);
  collide(-21.6, -19.4, 0, 0.95, 13.9, 14.5);

  /* ═══ PICKABLE PROPS (origin = base of prop) ═══ */
  function prop(name, x, y, z, mass, build) {
    const g = new THREE.Group();
    g.name = name; g.position.set(x, y, z);
    Object.assign(g.userData, { pickable: true, mass });
    build(g); propGroup.add(g); pickables.push(g);
    return g;
  }
  const cone = (x, z) => prop('cone', x, 0.04, z, 2, g => {
    box(g, M.rubber, 0.45, 0.05, 0.45, 0, 0.025, 0, 0.015);
    cyl(g, M.orange, 0.16, 0.65, 0, 0.37, 0, 0, 0, 20, 0.035);
    cyl(g, M.white, 0.115, 0.1, 0, 0.36, 0, 0, 0, 20, 0.095);
  });
  [[-4, 12.5], [2.8, 13], [2.8, 16], [10.5, 14], [-7, 20]].forEach(a => cone(...a));
  const extinguisher = (x, y, z) => prop('extinguisher', x, y, z, 6, g => {
    cyl(g, M.red, 0.11, 0.48, 0, 0.24, 0);
    mesh(g, new THREE.SphereGeometry(0.11, 16, 8, 0, 7, 0, Math.PI / 2), M.red, 0, 0.48, 0);
    cyl(g, M.brass, 0.035, 0.09, 0, 0.62, 0);
    box(g, M.dark, 0.17, 0.035, 0.04, 0.04, 0.67, 0);
    rod(g, M.rubber, [-0.03, 0.64, 0], [-0.14, 0.25, 0.04], 0.018);
  });
  extinguisher(-10.95, 0.04, 9.3); extinguisher(10.1, 0.04, 9.3); extinguisher(5.6, UP, 1.5); extinguisher(-12.8, 0.04, 9.7);
  const chair = (x, y, z, ry) => prop('chair', x, y, z, 7, g => {
    g.rotation.y = ry;
    box(g, M.sofa, 0.48, 0.08, 0.48, 0, 0.47, 0, 0.03);
    box(g, M.sofa, 0.46, 0.42, 0.07, 0, 0.82, -0.23, 0.03);
    for (const sx of [-0.2, 0.2]) {
      for (const sz of [-0.2, 0.2]) rod(g, M.chrome, [sx, 0, sz], [sx, 0.45, sz], 0.022);
      rod(g, M.chrome, [sx, 0.45, -0.22], [sx, 0.9, -0.24], 0.022);
    }
  });
  for (const x of [-1.5, 0, 1.5]) { chair(x, UP, -5.5, 0); chair(x, UP, -3.5, Math.PI); }
  chair(9.3, UP, 6.6, 0); chair(11.6, UP, 6.6, 0); chair(9, UP, -3, Math.PI); chair(15.5, 0.04, 5.1, 0);
  const barrel = (x, z, mat) => prop('barrel', x, 0.04, z, 25, g => {
    cyl(g, mat, 0.3, 0.9, 0, 0.45, 0, 0, 0, 24);
    for (const y of [0.02, 0.3, 0.6, 0.88]) cyl(g, M.steel, 0.315, 0.035, 0, y, 0, 0, 0, 24);
  });
  barrel(14.2, -7.4, M.blue); barrel(15, -7.2, M.red); barrel(14, -11.4, M.blue);
  const crate = (x, y, z, s) => prop('crate', x, y, z, 12, g => {
    box(g, M.wood, s, s, s, 0, s / 2, 0, 0.02);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(g, M.dark, 0.06, s + 0.01, 0.06, sx * (s / 2 - 0.02), s / 2, sz * (s / 2 - 0.02));
    for (const h of [0.08, s - 0.08]) box(g, M.wood, s + 0.03, 0.08, s + 0.03, 0, h, 0, 0.01);
  });
  crate(6.2, 0.04, -8.8, 0.7); crate(7.05, 0.04, -8.9, 0.6); crate(6.2, 0.74, -8.8, 0.55); crate(8.6, 0.015, -11.3, 0.8);
  const helmet = (x, y, z, mat) => prop('helmet', x, y, z, 1.5, g => {
    mesh(g, new THREE.SphereGeometry(0.17, 20, 10, 0, 7, 0, Math.PI / 2), mat, 0, 0.02, 0);
    cyl(g, mat, 0.22, 0.025, 0, 0.02, 0, 0, 0, 24);
    box(g, M.brass, 0.09, 0.1, 0.03, 0, 0.11, 0.165, 0.01);
    box(g, mat, 0.035, 0.035, 0.32, 0, 0.19, 0, 0.012);
  });
  for (let i = 0; i < 9; i++) helmet(-13.5 + i * 0.9, 1.9, -9.3, i === 0 ? M.white : i % 3 ? M.yellow : M.red);
  prop('toolbox', 9, 0.95, -9.15, 8, g => {
    box(g, M.red, 0.6, 0.28, 0.3, 0, 0.14, 0, 0.03);
    box(g, M.chrome, 0.34, 0.04, 0.05, 0, 0.34, 0, 0.015);
    for (const x of [-0.17, 0.17]) box(g, M.chrome, 0.04, 0.08, 0.05, x, 0.31, 0);
  });
  prop('fireAxe', 11.2, 0.95, -9.1, 4, g => {
    rod(g, M.wood, [-0.45, 0.03, 0], [0.4, 0.03, 0], 0.025);
    box(g, M.red, 0.14, 0.05, 0.26, 0.42, 0.03, 0.04, 0.015);
  });
  prop('wrench', 12.3, 0.95, -9.1, 1, g => {
    box(g, M.chrome, 0.4, 0.03, 0.05, 0, 0.015, 0, 0.01);
    box(g, M.chrome, 0.1, 0.035, 0.12, 0.22, 0.018, 0, 0.012);
  });

  /* ═══ MERGE STATIC GEOMETRY (keeps draw calls low) ═══ */
  statics.updateMatrixWorld(true);
  const buckets = new Map();
  statics.traverse(o => {
    if (!o.isMesh) return;
    const geo = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    geo.applyMatrix4(o.matrixWorld);
    if (!buckets.has(o.material)) buckets.set(o.material, []);
    buckets.get(o.material).push(geo);
    o.geometry.dispose();
  });
  const merged = new THREE.Group();
  for (const [mat, list] of buckets) {
    const m = mesh(merged, mergeGeometries(list, false), mat);
    m.castShadow = mat !== M.glass && !mat.transparent;
    list.forEach(g => g.dispose());
  }

  root.add(merged, walkGroup, doorGroup, propGroup, lightIn, lightOut);
  scene.add(root);

  /* ═══ PUBLIC API ═══ */
  function syncColliders() {
    local.forEach((b, i) => {
      if (b.isEmpty()) colliders[i].makeEmpty();
      else colliders[i].copy(b).applyMatrix4(root.matrixWorld);
    });
  }
  // Use 0 / 90 / 180 / 270 degrees for tight AABB collision.
  function setPlacement(x, y, z, rotationY = 0) {
    root.position.set(x, y, z); root.rotation.y = rotationY;
    root.updateMatrixWorld(true); syncColliders();
  }
  let clock = 0;
  function update(dt) {
    clock += dt;
    let moved = false;
    for (const d of doors) moved = d.update(dt) || moved;
    if (moved) syncColliders();
    const flash = Math.sin(clock * 9);
    M.beaconR.emissiveIntensity = flash > 0 ? 2.2 : 0.25;
    M.beaconW.emissiveIntensity = flash < -0.6 ? 1.6 : 0.15;
  }
  const ray = new THREE.Raycaster(), centre = new THREE.Vector2();
  function interact(camera, reach = 6) {
    ray.setFromCamera(centre, camera); ray.far = reach;
    const hit = ray.intersectObject(root, true)
      .find(h => !h.object.userData.walkable && h.object.material !== M.glass);
    for (let o = hit?.object; o; o = o.parent)
      if (o.userData.interactive === 'door') { o.userData.door.toggle(); return true; }
    return false;
  }
  function setTimeOfDay(hour) {
    const day = Math.max(0, Math.sin((hour - 6) / 12 * Math.PI));
    const night = 1 - THREE.MathUtils.smoothstep(day, 0, 0.4);
    lightIn.children.forEach(l => (l.intensity = l.userData.base * (0.45 + 0.55 * night)));
    lightOut.children.forEach(l => { if (l.isLight) l.intensity = l.userData.base * night; });
    M.lampOut.emissiveIntensity = 3 * night;
    M.headlight.emissiveIntensity = 0.2 + 1.5 * night;
  }

  setPlacement(0, 0, 0);
  setTimeOfDay(13);

  return {
    group: root, colliders, walkables, doors, pickables,
    lights: { interior: lightIn, exterior: lightOut },
    update, interact, setTimeOfDay, setPlacement,
  };
}