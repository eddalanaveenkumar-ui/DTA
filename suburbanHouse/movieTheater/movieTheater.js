// movieTheater.js — enterable Art-Deco cinema + drive-in. Units: metres.
// Anchor: (0,0,0) = ground level, centre of the 30 x 26 m building footprint. Front faces +Z.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

/* ───────────────────────── PROCEDURAL PBR TEXTURES ───────────────────────── */
let seed = 1337;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const canvas = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });

function tex(c, srgb) {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// Sobel filter: height canvas -> tangent-space normal map (tiles seamlessly)
function normalFromHeight(c, strength) {
  const { width: w, height: h } = c;
  const src = c.getContext('2d').getImageData(0, 0, w, h).data;
  const out = canvas(w, h), g = out.getContext('2d'), img = g.createImageData(w, h);
  const H = (x, y) => src[(((y + h) % h) * w + ((x + w) % w)) * 4] / 255;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const dx = (H(x - 1, y) - H(x + 1, y)) * strength;
    const dy = (H(x, y + 1) - H(x, y - 1)) * -strength;
    const l = Math.hypot(dx, dy, 1), i = (y * w + x) * 4;
    img.data[i] = (dx / l * .5 + .5) * 255;
    img.data[i + 1] = (-dy / l * .5 + .5) * 255;
    img.data[i + 2] = (1 / l * .5 + .5) * 255;
    img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return out;
}

function speckle(g, S, n, size, alpha) {
  for (let i = 0; i < n; i++) {
    g.fillStyle = rnd() > .5 ? `rgba(255,255,255,${alpha})` : `rgba(0,0,0,${alpha})`;
    g.fillRect(rnd() * S, rnd() * S, 1 + rnd() * size, 1 + rnd() * size);
  }
}

// draw(albedoCtx, heightCtx, roughCtx, size). "tile" = metres covered by one repeat.
function pbr(draw, { size = 1024, tile = 2, strength = 3, rough = .85, metal = 0 } = {}) {
  const a = canvas(size, size), h = canvas(size, size), r = canvas(size, size), m = canvas(4, 4);
  const [ag, hg, rg, mg] = [a, h, r, m].map(c => c.getContext('2d', { willReadFrequently: true }));
  hg.fillStyle = '#808080'; hg.fillRect(0, 0, size, size);
  const v = Math.round(rough * 255);
  rg.fillStyle = `rgb(${v},${v},${v})`; rg.fillRect(0, 0, size, size);
  draw(ag, hg, rg, size);
  const mv = Math.round(metal * 255);
  mg.fillStyle = `rgb(${mv},${mv},${mv})`; mg.fillRect(0, 0, 4, 4);
  const mat = new THREE.MeshStandardMaterial({
    map: tex(a, true), normalMap: tex(normalFromHeight(h, strength)),
    roughnessMap: tex(r), metalnessMap: tex(m), roughness: 1, metalness: 1
  });
  mat.userData.tile = tile;
  return mat;
}

const noisy = (color, opts = {}) => pbr((a, h, r, S) => {
  a.fillStyle = color; a.fillRect(0, 0, S, S);
  speckle(a, S, S * 24, 3, .06);
  speckle(h, S, S * 18, 3, .22);
  speckle(r, S, S * 3, 5, .1);
  // vertical weather streaks
  for (let i = 0; i < 40; i++) {
    const x = rnd() * S, y = rnd() * S * .5, grd = a.createLinearGradient(0, y, 0, y + S * .4);
    grd.addColorStop(0, 'rgba(60,45,30,.07)'); grd.addColorStop(1, 'rgba(60,45,30,0)');
    a.fillStyle = grd; a.fillRect(x, y, 3 + rnd() * 14, S * .4);
  }
}, opts);

const brick = () => pbr((a, h, r, S) => {
  a.fillStyle = '#b7a68f'; a.fillRect(0, 0, S, S);
  h.fillStyle = '#303030'; h.fillRect(0, 0, S, S);
  const bw = S / 8, bh = S / 24;
  for (let y = 0; y < 24; y++) for (let x = -1; x < 8; x++) {
    const px = x * bw + (y % 2) * bw / 2 + 3, py = y * bh + 3;
    a.fillStyle = `hsl(${18 + rnd() * 9},${34 + rnd() * 14}%,${30 + rnd() * 13}%)`;
    a.fillRect(px, py, bw - 6, bh - 6);
    h.fillStyle = `hsl(0,0%,${62 + rnd() * 14}%)`;
    h.fillRect(px, py, bw - 6, bh - 6);
  }
  speckle(a, S, 16000, 4, .09); speckle(h, S, 14000, 4, .18);
}, { tile: 2, strength: 5, rough: .9 });

const pavers = () => pbr((a, h, r, S) => {
  const n = 4, c = S / n;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    a.fillStyle = `hsl(32,9%,${56 + rnd() * 8}%)`; a.fillRect(x * c, y * c, c, c);
  }
  speckle(a, S, 30000, 3, .08); speckle(h, S, 15000, 3, .15);
  a.fillStyle = '#6d665c'; h.fillStyle = '#222';
  for (let i = 0; i < n; i++) for (const g of [a, h]) { g.fillRect(i * c, 0, 5, S); g.fillRect(0, i * c, S, 5); }
}, { tile: 2.4, rough: .88 });

const carpet = () => pbr((a, h, r, S) => {
  a.fillStyle = '#3a0d18'; a.fillRect(0, 0, S, S);
  const c = S / 4;
  for (let y = 0; y <= 4; y++) for (let x = 0; x <= 4; x++) {
    const px = x * c, py = y * c;
    a.strokeStyle = '#b8893a'; a.lineWidth = 5;
    for (let k = 1; k < 4; k++) { a.beginPath(); a.arc(px, py + c / 2, k * c / 8, Math.PI, 0); a.stroke(); }
    a.fillStyle = '#1d3b66';
    a.beginPath(); a.moveTo(px + c / 2, py - 24); a.lineTo(px + c / 2 + 18, py);
    a.lineTo(px + c / 2, py + 24); a.lineTo(px + c / 2 - 18, py); a.fill();
  }
  speckle(a, S, 50000, 2, .12); speckle(h, S, 50000, 2, .3);
}, { tile: 2, rough: .98 });

const wood = () => pbr((a, h, r, S) => {
  for (let i = 0; i < 8; i++) {
    a.fillStyle = `hsl(22,48%,${22 + rnd() * 9}%)`; a.fillRect(i * S / 8, 0, S / 8, S);
    h.fillStyle = '#222'; h.fillRect(i * S / 8, 0, 3, S);
  }
  for (let i = 0; i < 1400; i++) {
    a.fillStyle = `rgba(30,12,3,${rnd() * .25})`;
    a.fillRect(rnd() * S, rnd() * S, 1 + rnd() * 3, 40 + rnd() * 200);
  }
}, { tile: 1.6, rough: .45 });

const brushed = (color, rough) => pbr((a, h, r, S) => {
  a.fillStyle = color; a.fillRect(0, 0, S, S);
  for (let i = 0; i < 2500; i++) {
    const y = rnd() * S;
    a.fillStyle = `rgba(255,255,255,${rnd() * .08})`; a.fillRect(0, y, S, 1);
    r.fillStyle = `rgba(255,255,255,${rnd() * .15})`; r.fillRect(0, y, S, 1);
  }
}, { size: 512, tile: 1, strength: 1, rough, metal: .9 });

const ceilingTile = () => pbr((a, h, r, S) => {
  a.fillStyle = '#d8d0c0'; a.fillRect(0, 0, S, S);
  speckle(a, S, 9000, 3, .09); speckle(h, S, 9000, 4, .35);
  for (const g of [a, h]) { g.strokeStyle = '#5b554b'; g.lineWidth = 8; g.strokeRect(0, 0, S, S); }
}, { size: 512, tile: 1.2 });

function art(w, h, draw) {
  const c = canvas(w, h); draw(c.getContext('2d'), w, h);
  return tex(c, true);
}
function text(g, s, x, y, px, color, font = 'Impact, Arial Black', max) {
  g.fillStyle = color; g.font = `${px}px ${font}`; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(s, x, y, max);
}

/* ───────────────────────────── MAIN FACTORY ───────────────────────────── */
export function createBuilding(scene, materials = {}, opts = {}) {
  seed = 1337;
  const root = new THREE.Group(); root.name = 'MovieTheater';
  const bld = new THREE.Group(), site = new THREE.Group();      // static, merged at end
  const dyn = new THREE.Group();                                // doors, props, proxies, lights
  root.add(bld, site, dyn);
  const colliders = [], walkables = [], doors = [], pickables = [], emissives = [];
  const lights = { interior: new THREE.Group(), exterior: new THREE.Group() };
  dyn.add(lights.interior, lights.exterior);

  /* ── materials (override any by passing the same key) ── */
  const std = (color, roughness = .6, metalness = 0, extra = {}) =>
    new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });
  const glow = (color, day, night, base = 0x111111) => {
    const m = std(base, .4, 0, { emissive: color, emissiveIntensity: day });
    emissives.push({ m, day, night }); return m;
  };
  const M = {
    stucco: noisy('#c9ae86', { tile: 3 }), stuccoDark: noisy('#a98d69', { tile: 3 }),
    cream: noisy('#e6d5b4', { tile: 3, strength: 1.5 }), brick: brick(),
    interior: noisy('#6e2630', { tile: 3, strength: 1.5 }), acoustic: noisy('#241a22', { tile: 1.5, strength: 6 }),
    paver: pavers(), asphalt: noisy('#414245', { tile: 4, strength: 6, rough: .95 }),
    roof: noisy('#77746d', { tile: 4, strength: 4 }), concrete: noisy('#9b968c', { tile: 2.5 }),
    carpet: carpet(), wood: wood(), ceiling: ceilingTile(),
    bronze: brushed('#76532f', .38), steel: brushed('#aeb3b8', .32), dark: brushed('#2d2d31', .48),
    red: std(0xa51f2b, .38, .15), blue: std(0x1d5295, .38, .15), white: std(0xece8de, .55),
    black: std(0x111113, .6), rubber: std(0x151515, .92), velvet: std(0x8d1020, .95),
    gold: std(0xd0a24a, .28, .85), leaf: std(0x49682d, .9), trunk: std(0x5b412b, .95),
    paint: std(0xe9d36a, .8), paper: std(0xe8ddc0, .9), orange: std(0xe86112, .6),
    glass: new THREE.MeshPhysicalMaterial({ color: 0xa9cbd6, roughness: .04, metalness: 0,
      transparent: true, opacity: .2, clearcoat: 1, depthWrite: false, side: THREE.DoubleSide }),
    carGlass: std(0x17232e, .06, .6),
    neonRed: glow(0xff2436, .9, 4, 0x551015), neonBlue: glow(0x2e8cff, .9, 4, 0x0c2450),
    warm: glow(0xffcf88, .8, 2.6, 0x665544), panel: glow(0xfff0d6, 1.1, 1.8, 0x777777),
    head: glow(0xfff4d8, .1, .5, 0xcccccc), tail: glow(0xff1808, .1, .6, 0x550500),
    ...materials
  };

  /* ── geometry helpers ── */
  function scaleUV(geo, w, h, d, tile) {
    const uv = geo.attributes.uv, dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
    dims.forEach(([u, v], f) => {
      for (let i = f * 4; i < f * 4 + 4; i++) uv.setXY(i, uv.getX(i) * u / tile, uv.getY(i) * v / tile);
    });
  }
  function mesh(geo, mat, x = 0, y = 0, z = 0, parent = bld) {
    const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z);
    m.castShadow = !mat.transparent; m.receiveShadow = true;
    parent.add(m); return m;
  }
  function box(w, h, d, mat, x, y, z, parent = bld) {
    const g = new THREE.BoxGeometry(w, h, d);
    if (mat.userData.tile) scaleUV(g, w, h, d, mat.userData.tile);
    return mesh(g, mat, x, y, z, parent);
  }
  const rbox = (w, h, d, mat, x, y, z, parent = bld, r = .05) =>
    mesh(new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2.1, h / 2.1, d / 2.1)), mat, x, y, z, parent);
  const cyl = (rt, rb, h, mat, x, y, z, parent = bld, seg = 16) =>
    mesh(new THREE.CylinderGeometry(rt, rb, h, seg), mat, x, y, z, parent);
  const solid = (x0, y0, z0, x1, y1, z1) => {
    const b = new THREE.Box3(new THREE.Vector3(x0, y0, z0), new THREE.Vector3(x1, y1, z1));
    colliders.push(b); return b;
  };
  const solidBox = (w, h, d, mat, x, y, z, parent = bld) => {
    solid(x - w / 2, y - h / 2, z - d / 2, x + w / 2, y + h / 2, z + d / 2);
    return box(w, h, d, mat, x, y, z, parent);
  };
  // invisible floor proxy for downward raycasts
  const proxyMat = new THREE.MeshBasicMaterial({ visible: false });
  function walk(x0, x1, z0, z1, top) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, .06, z1 - z0), proxyMat);
    m.position.set((x0 + x1) / 2, top - .03, (z0 + z1) / 2);
    m.userData.walkProxy = true; dyn.add(m); walkables.push(m);
  }
  const floor = (x0, x1, z0, z1, top, mat, th = .1, parent = bld) => {
    box(x1 - x0, th, z1 - z0, mat, (x0 + x1) / 2, top - th / 2, (z0 + z1) / 2, parent);
    walk(x0, x1, z0, z1, top);
  };

  // Wall with rectangular holes. axis 'x' runs along X at z=at; axis 'z' runs along Z at x=at.
  function wall(axis, at, from, to, y0, y1, th, mat, holes = [], collide = true) {
    const cuts = [...new Set([from, to, ...holes.flatMap(o => [o.a, o.b])])]
      .filter(v => v >= from && v <= to).sort((a, b) => a - b);
    for (let i = 0; i < cuts.length - 1; i++) {
      const a = cuts[i], b = cuts[i + 1], mid = (a + b) / 2;
      let y = y0;
      const emit = top => {
        if (top - y < .001) return;
        const L = b - a, h = top - y, cy = y + h / 2;
        const args = axis === 'x' ? [L, h, th, mat, mid, cy, at] : [th, h, L, mat, at, cy, mid];
        collide ? solidBox(...args) : box(...args);
      };
      holes.filter(o => mid > o.a && mid < o.b).sort((p, q) => p.y0 - q.y0)
        .forEach(o => { emit(Math.min(o.y0, y1)); y = Math.max(y, o.y1); });
      emit(y1);
    }
  }

  // Framed, recessed window with sill, header, mullions and see-through glass
  function windowUnit(axis, at, out, a, b, y0, y1) {
    const g = new THREE.Group(), w = b - a, h = y1 - y0;
    g.position.set(axis === 'x' ? (a + b) / 2 : at, y0, axis === 'x' ? at : (a + b) / 2);
    g.rotation.y = axis === 'x' ? (out > 0 ? 0 : Math.PI) : out * Math.PI / 2;
    bld.add(g);
    for (const sx of [-w / 2 + .04, 0, w / 2 - .04]) box(.08, h, .14, M.bronze, sx, h / 2, 0, g);
    for (const sy of [.04, h * .72, h - .04]) box(w, .08, .14, M.bronze, 0, sy, 0, g);
    box(w, h, .02, M.glass, 0, h / 2, 0, g);
    rbox(w + .3, .12, .6, M.cream, 0, -.06, .12, g);
    rbox(w + .4, .22, .5, M.cream, 0, h + .11, .1, g);
    box(.14, h, .12, M.cream, -w / 2 - .07, h / 2, .24, g);
    box(.14, h, .12, M.cream, w / 2 + .07, h / 2, .24, g);
    g.updateMatrixWorld(true);
    colliders.push(new THREE.Box3().setFromCenterAndSize(
      new THREE.Vector3(g.position.x, y0 + h / 2, g.position.z),
      new THREE.Vector3(axis === 'x' ? w : .15, h, axis === 'x' ? .15 : w)));
  }

  /* ── interactive doors ── */
  // hinge (x,z), leaf width, dir(+1/-1 along local x), swing(+1 local +z), rot = 0 or PI/2
  function door(x, y, z, w, h, dir, swing, { rot = 0, glazed = false, slide = false } = {}) {
    const holder = new THREE.Group(), leaf = new THREE.Group();
    holder.position.set(x, y, z); holder.rotation.y = rot; holder.add(leaf); dyn.add(holder);
    const cx = dir * w / 2;
    if (glazed) {
      for (const sx of [.06, w - .06]) box(.12, h, .08, M.bronze, dir * sx, h / 2, 0, leaf);
      box(w, .3, .08, M.bronze, cx, .15, 0, leaf);
      box(w, .12, .08, M.bronze, cx, h - .06, 0, leaf);
      box(w - .2, h - .4, .02, M.glass, cx, h / 2 + .08, 0, leaf);
    } else {
      box(w, h, .08, M.wood, cx, h / 2, 0, leaf);
      for (const py of [h * .28, h * .7]) for (const s of [-1, 1])
        rbox(w * .68, h * .32, .025, M.wood, cx, py, s * .048, leaf, .012);
      for (const s of [-1, 1]) box(w * .8, .22, .012, M.bronze, cx, .15, s * .047, leaf);
    }
    for (const s of [-1, 1]) {
      cyl(.022, .022, .55, M.gold, dir * (w - .18), 1.15, s * .11, leaf, 10);
      for (const py of [.93, 1.37]) box(.03, .03, .08, M.gold, dir * (w - .18), py, s * .07, leaf);
    }
    holder.updateMatrixWorld(true);
    const closed = new THREE.Box3().setFromObject(leaf);
    const d = { holder, leaf, closed, box: closed.clone(), open: false, t: 0, dir, swing, w, slide };
    colliders.push(d.box);
    leaf.traverse(o => { if (o.isMesh) { o.userData.interactive = 'door'; o.userData.door = d; } });
    holder.userData.interactive = 'door'; holder.userData.door = d;
    doors.push(d); return d;
  }

  /* ── pickable props: ONE mesh each (multi-material), pivot at base centre ── */
  function prop(name, x, y, z, parts, ry = 0) {
    const geos = [], mats = [];
    for (const [geo, mat, px = 0, py = 0, pz = 0, rx = 0, rz = 0] of parts) {
      const g = geo.index ? geo.toNonIndexed() : geo.clone();
      g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(px, py, pz),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, 0, rz)), new THREE.Vector3(1, 1, 1)));
      geos.push(g); mats.push(mat);
    }
    const g = mergeGeometries(geos, true);
    g.computeBoundingBox();
    const m = new THREE.Mesh(g, mats);
    m.name = name; m.position.set(x, y, z); m.rotation.y = ry; m.castShadow = m.receiveShadow = true;
    m.userData = { pickable: true, size: g.boundingBox.getSize(new THREE.Vector3()) };
    dyn.add(m); pickables.push(m); return m;
  }
  const B = (w, h, d) => new THREE.BoxGeometry(w, h, d);
  const C = (rt, rb, h, s = 14) => new THREE.CylinderGeometry(rt, rb, h, s);
  const cone = (x, y, z) => prop('cone', x, y, z, [
    [B(.42, .05, .42), M.rubber, 0, .025], [C(.04, .16, .68), M.orange, 0, .39],
    [C(.085, .11, .12), M.white, 0, .44]]);
  const extinguisher = (x, y, z) => prop('extinguisher', x, y, z, [
    [C(.11, .11, .5), M.red, 0, .25], [new THREE.SphereGeometry(.11, 12, 8), M.red, 0, .5],
    [C(.03, .03, .1), M.steel, 0, .63], [B(.16, .03, .03), M.black, .04, .68],
    [new THREE.TorusGeometry(.1, .014, 6, 12, Math.PI), M.rubber, .07, .55]]);
  const chair = (x, y, z, ry) => prop('chair', x, y, z, [
    [B(.5, .08, .5), M.velvet, 0, .48], [B(.5, .5, .07), M.velvet, 0, .82, -.22],
    ...[[-.2, -.2], [.2, -.2], [-.2, .2], [.2, .2]].map(([a, b]) => [C(.022, .022, .46, 8), M.dark, a, .23, b])], ry);
  const bin = (x, y, z) => prop('trashCan', x, y, z, [
    [C(.3, .26, .9), M.dark, 0, .45], [C(.33, .33, .08), M.steel, 0, .94], [C(.14, .14, .02), M.black, 0, .99]]);
  const bucket = (x, y, z) => prop('popcorn', x, y, z, [
    [C(.11, .08, .22, 10), M.red, 0, .11], [C(.112, .107, .04, 10), M.white, 0, .17],
    ...Array.from({ length: 14 }, () =>
      [new THREE.IcosahedronGeometry(.035, 0), M.paint, (rnd() - .5) * .14, .23 + rnd() * .04, (rnd() - .5) * .14])]);
  const cup = (x, y, z) => prop('soda', x, y, z, [
    [C(.055, .04, .18), M.blue, 0, .09], [C(.058, .058, .015), M.white, 0, .188], [C(.006, .006, .12, 6), M.red, 0, .25]]);
  const crate = (x, y, z, s = .6) => prop('crate', x, y, z, [
    [B(s, s, s), M.wood, 0, s / 2],
    ...[.06, s - .06].map(h => [B(s + .03, .07, s + .03), M.bronze, 0, h])]);
  const barrel = (x, y, z) => prop('barrel', x, y, z, [
    [C(.34, .34, .95), M.blue, 0, .475],
    ...[.15, .48, .82].map(h => [new THREE.TorusGeometry(.345, .018, 6, 20), M.steel, 0, h, 0, Math.PI / 2])]);
  const reel = (x, y, z) => prop('filmCan', x, y, z, [
    [C(.24, .24, .07, 20), M.steel, 0, .035], [C(.08, .08, .075), M.paper, 0, .04]]);
  const toolbox = (x, y, z) => prop('toolbox', x, y, z, [
    [B(.55, .24, .26), M.red, 0, .12], [B(.56, .05, .27), M.dark, 0, .26], [B(.24, .08, .03), M.steel, 0, .32]]);
  const stanchion = (x, y, z) => prop('stanchion', x, y, z, [
    [C(.17, .19, .05), M.gold, 0, .025], [C(.025, .025, .95), M.gold, 0, .52],
    [new THREE.SphereGeometry(.055, 12, 8), M.gold, 0, 1.03]]);

  /* ════════════════════ SHELL: walls, floors, roof ════════════════════ */
  const entry = [[-4.2, -1.8], [-1.2, 1.2], [1.8, 4.2]].map(([a, b]) => ({ a, b, y0: 0, y1: 3.6 }));
  const lowWin = [[-6.8, -4.9], [4.9, 6.8]].map(([a, b]) => ({ a, b, y0: .9, y1: 3.4 }));
  const upWin = [-13.4, -10.4, -6.6, -4, 2.8, 5.4, 9.2, 12.2].filter(a => Math.abs(a + .6) > 7)
    .map(a => ({ a, b: a + 1.3, y0: 6.1, y1: 8 }));
  const front = [...entry, ...lowWin, ...upWin];

  // Front: brick plinth + stucco, raised centre bay
  wall('x', 12.8, -15, 15, 0, 1.1, .4, M.brick, front);
  wall('x', 12.8, -15, -7.5, 1.1, 9.6, .4, M.stucco, front);
  wall('x', 12.8, 7.5, 15, 1.1, 9.6, .4, M.stucco, front);
  wall('x', 12.8, -7.5, 7.5, 1.1, 11.5, .4, M.stuccoDark, front);
  [...lowWin, ...upWin].forEach(o => windowUnit('x', 12.85, 1, o.a, o.b, o.y0, o.y1));

  // Sides + rear
  const sideWin = [-6, -1, 7].map(a => ({ a, b: a + 1.5, y0: 6.1, y1: 8 }));
  const exit = { a: -12.1, b: -10.7, y0: 0, y1: 2.5 };
  for (const [x, holes] of [[-14.8, [...sideWin, exit]], [14.8, [sideWin[2]]]]) {
    wall('z', x, -13, 12.6, 0, 1.1, .4, M.brick, holes);
    wall('z', x, -13, 12.6, 1.1, 9.6, .4, M.stucco, holes);
  }
  sideWin.forEach(o => windowUnit('z', -14.85, -1, o.a, o.b, o.y0, o.y1));
  windowUnit('z', 14.85, 1, sideWin[2].a, sideWin[2].b, 6.1, 8);
  wall('x', -12.8, -14.6, 14.6, 0, 1.1, .4, M.brick);
  wall('x', -12.8, -14.6, 14.6, 1.1, 9.6, .4, M.stucco);

  // Interior liners
  wall('x', 12.58, -14.6, 14.6, 0, 9, .04, M.interior, front, false);
  wall('z', -14.58, -12.6, 12.6, 0, 9, .04, M.interior, [...sideWin, exit], false);
  wall('z', 14.58, -12.6, 12.6, 0, 9, .04, M.interior, [sideWin[2]], false);
  wall('x', -12.58, -14.6, 14.6, 0, 9, .04, M.acoustic, [], false);

  // Lobby / auditorium partition
  const partHoles = [
    { a: -14.2, b: -12.6, y0: 0, y1: 2.5 }, { a: 12.2, b: 13.3, y0: 0, y1: 2.5 },
    { a: 13.55, b: 14.55, y0: 5.2, y1: 7.6 },
    { a: -1.6, b: -.5, y0: 6.5, y1: 7.4 }, { a: .5, b: 1.6, y0: 6.5, y1: 7.4 }];
  wall('x', 4, -14.6, 14.6, 0, 9, .24, M.interior, partHoles);
  partHoles.slice(3).forEach(o => windowUnit('x', 4, 1, o.a, o.b, o.y0, o.y1));

  // Corridor / stair-shaft walls
  wall('z', -12, -12.6, 3.88, 0, 9, .24, M.acoustic, [{ a: -12.4, b: -9.4, y0: 0, y1: 2.8 }]);
  wall('z', 12, -12.6, 3.88, 0, 9, .24, M.acoustic);

  // Ground floors
  floor(-14.6, 14.6, 4, 12.6, .04, M.carpet);
  floor(-14.6, 14.6, -12.6, 4, .03, M.carpet);
  for (const o of entry) floor(o.a, o.b, 12.6, 13, .04, M.bronze);

  // Upper floor (= lobby ceiling)
  floor(-14.6, 14.6, 4.12, 12.6, 5.2, M.wood, .08);
  box(29.2, .12, 8.5, M.ceiling, 0, 5.06, 8.35);

  // Roof slab with stair hatch (x 7..13, z 11.1..12.6)
  for (const [x0, x1, z0, z1] of [[-14.6, 14.6, -12.6, 11.1], [-14.6, 7, 11.1, 12.6], [13, 14.6, 11.1, 12.6]]) {
    floor(x0, x1, z0, z1, 9.2, M.roof);
    box(x1 - x0, .1, z1 - z0, M.ceiling, (x0 + x1) / 2, 9.04, (z0 + z1) / 2);
  }
  // parapet safety colliders
  solid(-15, 9.2, -13, 15, 10.4, -12.6); solid(-15, 9.2, 12.6, 15, 10.4, 13);
  solid(-15, 9.2, -13, -14.6, 10.4, 13); solid(14.6, 9.2, -13, 15, 10.4, 13);

  /* ═══════════════ FAÇADE DETAIL: cornices, pilasters, base ═══════════════ */
  const ledge = (x, y, z, w, d) => {
    rbox(w, .18, d, M.cream, x, y, z); rbox(w + .2, .14, d + .2, M.cream, x, y + .16, z);
    for (let i = -w / 2 + .3; i < w / 2 - .2; i += .45) box(.18, .14, d - .1, M.cream, x + i, y - .15, z);
  };
  for (const s of [-1, 1]) {
    ledge(s * 11.3, 9.5, 12.95, 7.6, .55);
    ledge(s * 11.3, 4.75, 13, 7.4, .3);
    for (const x of [7.75, 11.3, 14.75]) {              // pilasters: plinth, shaft, flutes, capital
      rbox(.75, 1.2, .35, M.brick, s * x, .6, 13.12);
      rbox(.6, 8, .22, M.cream, s * x, 5.2, 13.08);
      for (const f of [-.15, 0, .15]) box(.045, 6.8, .04, M.stuccoDark, s * x + f, 5, 13.21);
      rbox(.82, .3, .4, M.cream, s * x, 9.05, 13.12);
      solid(s * x - .38, 0, 13, s * x + .38, 2, 13.3);
    }
    box(.04, .35, 25.8, M.cream, s * 15.02, 4.8, 0);
    rbox(.6, .32, 26.4, M.cream, s * 14.95, 9.7, 0);
    rbox(.6, 11.3, .8, M.stucco, s * 7.3, 5.65, 12.95);  // centre-bay shoulders
    rbox(.9, .35, 1, M.cream, s * 7.3, 11.45, 12.95);
    solid(s * 7.3 - .3, 0, 12.95, s * 7.3 + .3, 9, 13.35);
    for (let k = 0; k < 3; k++) box(.09, 4.6, .05, k % 2 ? M.neonBlue : M.neonRed, s * (6.2 - k * .28), 8.6, 13.03);
  }
  ledge(0, 11.45, 12.9, 14.2, .55);
  rbox(30.4, .32, .6, M.cream, 0, 9.7, -12.95);
  // entry surrounds and transoms
  for (const o of entry) {
    const c = (o.a + o.b) / 2;
    box(2.4, .1, .2, M.bronze, c, 2.93, 12.9); box(2.4, .65, .03, M.glass, c, 3.28, 12.9);
    for (const x of [o.a + .04, c, o.b - .04]) box(.08, .7, .16, M.bronze, x, 3.3, 12.9);
    solid(o.a, 2.9, 12.85, o.b, 3.6, 12.95);
    door(o.a, .04, 12.9, 1.18, 2.82, 1, 1, { glazed: true });
    door(o.b, .04, 12.9, 1.18, 2.82, -1, 1, { glazed: true });
  }
  for (const x of [-4.5, -1.5, 1.5, 4.5]) {
    rbox(.46, 3.9, .2, M.bronze, x, 1.95, 13.08);
    box(.1, .5, .08, M.warm, x, 2.7, 13.22);
  }

  // Interior doors
  door(-14.2, .04, 4, .8, 2.45, 1, 1); door(-12.6, .04, 4, .8, 2.45, -1, 1);
  door(12.2, .04, 4, 1.1, 2.45, 1, 1);
  door(13.55, 5.2, 4, 1.0, 2.38, 1, 1);
  door(-14.8, .04, -10.7, 1.4, 2.45, 1, -1, { rot: Math.PI / 2 });   // side emergency exit
  const exitTex = art(256, 96, (g, w, h) => { g.fillStyle = '#063'; g.fillRect(0, 0, w, h); text(g, 'EXIT', w / 2, h / 2, 70, '#fff'); });
  const exitMat = new THREE.MeshBasicMaterial({ map: exitTex });
  for (const [x, y, z, ry] of [[-14.53, 2.8, -11.4, Math.PI / 2], [-13.4, 2.8, 4.14, 0], [12.75, 2.8, 4.14, 0]])
    mesh(new THREE.PlaneGeometry(.8, .3), exitMat, x, y, z).rotation.y = ry;

  /* ═════════════════════ PYLON TOWER + SPIRE ═════════════════════ */
  function slab(w, y0, y1, depth, mat, z) {        // Art-Deco slab with rounded, bevelled crown
    const s = new THREE.Shape(), h = w / 2;
    s.moveTo(-h, y0); s.lineTo(h, y0); s.lineTo(h, y1 - .7);
    s.quadraticCurveTo(h, y1, 0, y1); s.quadraticCurveTo(-h, y1, -h, y1 - .7); s.closePath();
    const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelSize: .06, bevelThickness: .06, bevelSegments: 2 });
    if (mat.userData.tile) { const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / mat.userData.tile, uv.getY(i) / mat.userData.tile); }
    return mesh(g, mat, 0, 0, z);
  }
  slab(6.6, 5.6, 13, .35, M.cream, 12.85);
  slab(4.8, 5.6, 14.5, .4, M.stucco, 13.05);
  slab(3.3, 5.6, 16.2, .45, M.blue, 13.15);
  slab(2.0, 5.6, 17.9, .5, M.red, 13.3);
  for (const s of [-1, 1]) {
    for (const [x, top, z, m] of [[2.95, 11.9, 13.29, M.neonRed], [2.65, 12.3, 13.29, M.neonBlue],
      [2.1, 13.5, 13.54, M.neonRed], [1.85, 13.9, 13.54, M.cream], [1.38, 15.3, 13.69, M.neonBlue],
      [.83, 16.9, 13.89, M.neonRed], [.68, 17.1, 13.89, M.warm]])
      box(.09, top - 6, .09, m, s * x, (top + 6) / 2, z);
  }
  const vSign = art(192, 1024, (g, w, h) => {
    g.fillStyle = '#8f141f'; g.fillRect(0, 0, w, h);
    g.strokeStyle = '#ffd98a'; g.lineWidth = 10; g.strokeRect(8, 8, w - 16, h - 16);
    [...'CINEMA'].forEach((ch, i) => text(g, ch, w / 2, 100 + i * 165, 155, '#fff3d2'));
  });
  const vMat = glow(0xffffff, .25, 1.3, 0x777777); vMat.map = vMat.emissiveMap = vSign;
  mesh(new THREE.PlaneGeometry(1.15, 9), vMat, 0, 11.7, 13.875);
  for (let i = 0; i < 4; i++) cyl(.55 - i * .12, .65 - i * .12, .25, i % 2 ? M.red : M.gold, 0, 18 + i * .25, 13.5);
  cyl(.03, .12, 3, M.steel, 0, 20.4, 13.5);
  mesh(new THREE.SphereGeometry(.16, 14, 10), M.neonRed, 0, 21.95, 13.5);

  /* ═════════════════════════ MARQUEE ═════════════════════════ */
  function prism(pts, y, h, mat) {                  // extrude a plan polygon [x,z] upward
    const s = new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, -z)));
    const g = new THREE.ExtrudeGeometry(s, { depth: h, bevelEnabled: true, bevelSize: .05, bevelThickness: .05, bevelSegments: 2 });
    g.rotateX(-Math.PI / 2); return mesh(g, mat, 0, y, 0);
  }
  const plan = k => [[-8 - k, 13], [8 + k, 13], [5.6 + k, 16.2 + k], [-5.6 - k, 16.2 + k]];
  prism(plan(0), 4.25, 1.55, M.cream);
  prism(plan(.18), 4.02, .24, M.red); prism(plan(.18), 5.8, .24, M.red);
  prism(plan(.08), 6.04, .12, M.gold); prism(plan(-.2), 3.98, .03, M.white);
  const board = lines => {
    const t = art(1536, 210, (g, w, h) => {
      g.fillStyle = '#f7f3e6'; g.fillRect(0, 0, w, h);
      g.fillStyle = 'rgba(0,0,0,.16)'; for (let y = 12; y < h; y += 46) g.fillRect(0, y + 40, w, 2);
      lines.forEach((l, i) => text(g, l, w / 2, 55 + i * 100, 78, i ? '#a21521' : '#141414', 'Arial Narrow, Arial Black', w - 60));
    });
    const m = glow(0xffffff, .3, .95, 0x999999); m.map = m.emissiveMap = t; return m;
  };
  mesh(new THREE.PlaneGeometry(10.6, 1.4), board(['NOW SHOWING  •  THE LAST PREMIERE', 'NIGHTLY 7:00 & 9:30  •  DRIVE-IN OPEN']), 0, 5.02, 16.27);
  for (const s of [-1, 1]) {
    const m = mesh(new THREE.PlaneGeometry(3.7, 1.4), board(['MATINEE DAILY', 'ALL SEATS $8']), s * 6.85, 5.02, 14.65);
    m.rotation.y = s * Math.atan2(3.2, 2.4);
  }
  // chasing bulbs (instanced)
  const bulbPos = [];
  const path = plan(.25);
  for (const y of [4.14, 5.92]) for (const [i, j] of [[0, 3], [3, 2], [2, 1]]) {
    const [ax, az] = path[i], [bx, bz] = path[j], n = Math.floor(Math.hypot(bx - ax, bz - az) / .24);
    for (let k = 0; k < n; k++) bulbPos.push([ax + (bx - ax) * k / n, y, az + (bz - az) * k / n]);
  }
  for (let x = -5; x <= 5; x += .8) for (let z = 13.6; z < 15.9; z += .7) bulbPos.push([x, 3.94, z]);
  const bulbs = new THREE.InstancedMesh(new THREE.SphereGeometry(.065, 8, 6),
    new THREE.MeshBasicMaterial({ toneMapped: false }), bulbPos.length);
  const dummy = new THREE.Object3D(), col = new THREE.Color();
  bulbPos.forEach((p, i) => {
    dummy.position.set(...p); dummy.updateMatrix();
    bulbs.setMatrixAt(i, dummy.matrix); bulbs.setColorAt(i, col.set(0xffe2a0));
  });
  dyn.add(bulbs);

  /* ── poster cases (original art) ── */
  const titles = [['MOONRISE', '#1d3f78', '#f2c65a'], ['THE HEIST', '#6b1520', '#f0e3c0'],
    ['STAR DRIFT', '#14142e', '#62d4ff'], ['WILD ROAD', '#b4561c', '#2a1608']];
  const posters = titles.map(([t, bg, fg]) => {
    const tx = art(512, 768, (g, w, h) => {
      const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, bg); gr.addColorStop(1, '#08080c');
      g.fillStyle = gr; g.fillRect(0, 0, w, h);
      g.fillStyle = fg; g.beginPath(); g.arc(w / 2, 290, 150, 0, 7); g.fill();
      g.fillStyle = '#0a0a10'; g.beginPath(); g.moveTo(0, 560);
      for (let x = 0; x <= w; x += 64) g.lineTo(x, 390 + rnd() * 150);
      g.lineTo(w, 560); g.fill();
      text(g, t, w / 2, 610, 86, '#fff', 'Impact', w - 40);
      text(g, 'COMING SOON', w / 2, 700, 34, fg, 'Arial');
    });
    const m = glow(0xffffff, .3, .8, 0x888888); m.map = m.emissiveMap = tx; return m;
  });
  function poster(i, x, y, z, ry = 0, parent = bld) {
    const g = new THREE.Group(); g.position.set(x, y, z); g.rotation.y = ry; parent.add(g);
    rbox(1.5, 2.15, .1, M.bronze, 0, 0, 0, g);
    mesh(new THREE.PlaneGeometry(1.3, 1.95), posters[i % 4], 0, 0, .056, g);
    mesh(new THREE.PlaneGeometry(1.34, 2), M.glass, 0, 0, .075, g);
    box(1.6, .1, .22, M.gold, 0, 1.15, .05, g);
  }
  [-13, -9.55, 9.55, 13].forEach((x, i) => poster(i, x, 2.3, 13.08));

  /* ═════════════════════════ LOBBY ═════════════════════════ */
  // concession counter with bevelled top, fluted front, display glass
  rbox(8, 1.05, .9, M.wood, -3, .56, 6.3); rbox(8.3, .1, 1.1, M.gold, -3, 1.13, 6.3);
  for (let x = -6.7; x < 1; x += .4) rbox(.14, .8, .05, M.bronze, x, .55, 6.77);
  box(8, .07, .05, M.neonRed, -3, 1.0, 6.79);
  solid(-7.1, 0, 5.8, 1.1, 1.2, 6.85);
  box(2.4, .5, .03, M.glass, -4.8, 1.43, 6.7); box(2.4, .03, .5, M.glass, -4.8, 1.69, 6.45);
  for (let i = 0; i < 36; i++) box(.16, .08, .24, [M.red, M.blue, M.paint][i % 3], -5.9 + (i % 12) * .2, 1.22 + ((i / 12) | 0) * .09, 6.4);
  // back bar, popcorn machine, soda fountain, registers
  rbox(8, .95, .6, M.dark, -3, .52, 4.45); box(8.1, .06, .7, M.steel, -3, 1.02, 4.48); solid(-7, 0, 4.1, 1, 1.1, 4.8);
  box(1.1, .12, .6, M.red, -6, 1.12, 4.5); box(1.2, .25, .65, M.red, -6, 2.25, 4.5);
  for (const x of [-6.52, -5.48]) for (const z of [4.23, 4.77]) box(.05, 1.05, .05, M.gold, x, 1.65, z);
  box(1.05, .95, .55, M.glass, -6, 1.65, 4.5);
  for (let i = 0; i < 180; i++) mesh(new THREE.IcosahedronGeometry(.045, 0), M.paint, -6.45 + rnd() * .9, 1.21 + rnd() * .22, 4.3 + rnd() * .4);
  cyl(.18, .14, .2, M.steel, -6, 1.9, 4.5);
  rbox(1.4, .75, .45, M.steel, -3.2, 1.43, 4.45);
  for (let i = 0; i < 6; i++) { box(.14, .2, .02, i % 2 ? M.red : M.blue, -3.75 + i * .22, 1.63, 4.69); box(.04, .1, .12, M.black, -3.75 + i * .22, 1.38, 4.73); }
  for (const x of [-1.4, .4]) { rbox(.4, .14, .35, M.black, x, 1.25, 6.2); box(.36, .26, .04, M.panel, x, 1.48, 6.15); }
  const menu = art(2048, 320, (g, w, h) => {
    g.fillStyle = '#17100f'; g.fillRect(0, 0, w, h);
    [['POPCORN', 'S 5  M 7  L 9'], ['DRINKS', 'S 3  M 4  L 5'], ['CANDY', 'ALL BOXES 4'], ['COMBO', 'POP + 2 SODA 15']]
      .forEach(([a, b], i) => { text(g, a, 256 + i * 512, 110, 96, '#ffcf5a'); text(g, b, 256 + i * 512, 230, 48, '#fff', 'Arial', 470); });
  });
  const menuMat = glow(0xffffff, .8, 1, 0x222222); menuMat.map = menuMat.emissiveMap = menu;
  mesh(new THREE.PlaneGeometry(8, 1.25), menuMat, -3, 3.3, 4.15);
  for (let i = 0; i < 5; i++) bucket(-4 + i * .35, 1.18, 6.15);
  for (let i = 0; i < 5; i++) cup(-.9 + i * .18, 1.18, 6.35);
  // ticket booth
  solidBox(2.6, 1.1, .2, M.wood, 9, .59, 9.6); solidBox(.2, 1.1, 1.6, M.wood, 7.8, .59, 8.8); solidBox(.2, 1.1, 1.6, M.wood, 10.2, .59, 8.8);
  rbox(2.8, .08, .45, M.gold, 9, 1.18, 9.6); box(2.4, 1.2, .03, M.glass, 9, 1.82, 9.6);
  for (const x of [7.8, 9, 10.2]) box(.07, 1.3, .08, M.gold, x, 1.85, 9.6);
  rbox(2.8, .4, .5, M.red, 9, 2.65, 9.6); chair(9, .04, 8.7, 0);
  const tix = glow(0xffffff, .7, 1.1, 0x333333);
  tix.map = tix.emissiveMap = art(512, 96, (g, w, h) => { g.fillStyle = '#801019'; g.fillRect(0, 0, w, h); text(g, 'TICKETS', w / 2, h / 2, 72, '#ffe9a8'); });
  mesh(new THREE.PlaneGeometry(2.2, .36), tix, 9, 2.65, 9.86);
  // queue ropes, benches, posters, bins, columns
  for (const x of [-4, -2, 0]) stanchion(x, .04, 8.2);
  for (const x of [-3, -1]) {
    const c = new THREE.QuadraticBezierCurve3(new THREE.Vector3(x - 1, 1.02, 8.2), new THREE.Vector3(x, .7, 8.2), new THREE.Vector3(x + 1, 1.02, 8.2));
    mesh(new THREE.TubeGeometry(c, 16, .03, 8), M.velvet);
  }
  for (const x of [-10.5, -13]) {
    rbox(1.9, .25, .65, M.velvet, x, .5, 12, bld, .1); rbox(1.9, .6, .16, M.velvet, x, .92, 12.3, bld, .08);
    for (const s of [-.8, .8]) box(.08, .38, .55, M.gold, x + s, .23, 12);
    solid(x - .95, 0, 11.65, x + .95, 1.2, 12.4);
  }
  for (const [x, z] of [[-7.8, 8.5], [5.5, 8.5]]) {
    cyl(.28, .28, 4.95, M.cream, x, 2.52, z, bld, 24); cyl(.42, .42, .25, M.gold, x, .16, z); cyl(.45, .3, .3, M.gold, x, 4.85, z);
    solid(x - .3, 0, z - .3, x + .3, 5, z + .3);
  }
  [-10.5, -8.5].forEach((x, i) => poster(i + 2, x, 2.3, 4.19));
  [5, 7.2, 9.4].forEach((x, i) => poster(i, x, 2.3, 4.19));
  bin(2.2, .04, 5); bin(-11.5, .04, 9); bin(6, .04, 12);
  extinguisher(11.5, .04, 4.4); extinguisher(-14.3, .04, 11);
  for (const x of [-10, -3.5, 3.5, 10]) for (const z of [6.5, 10]) {
    rbox(1.3, .08, 1.3, M.gold, x, 4.98, z); box(1.1, .03, 1.1, M.panel, x, 4.93, z);
  }

  /* ═════════════════════════ AUDITORIUM ═════════════════════════ */
  const screenTex = art(1536, 576, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#16306b'); gr.addColorStop(.65, '#e9875a'); gr.addColorStop(1, '#241225');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
    g.fillStyle = '#160d1c'; g.beginPath(); g.moveTo(0, h);
    for (let x = 0; x <= w; x += 96) g.lineTo(x, 360 + rnd() * 130);
    g.lineTo(w, h); g.fill();
    text(g, 'FEATURE PRESENTATION', w / 2, h * .4, 110, '#fff6df');
  });
  const scr = glow(0xffffff, .85, .85, 0x222222); scr.emissiveMap = screenTex;
  mesh(new THREE.PlaneGeometry(17, 6.4), scr, 0, 4.4, -12.5);
  for (const s of [-1, 1]) {
    for (let i = 0; i < 9; i++) cyl(.2, .2, 8, M.velvet, s * (9 + i * .32), 4.6, -12.3 + (i % 2) * .15, bld, 10);
    box(3, .3, .5, M.gold, s * 10.3, 8.65, -12.2);
    for (const z of [-7, -3, 1]) {                       // sconces on auditorium walls
      rbox(.08, .8, .35, M.gold, s * 11.82, 4.5, z); box(.09, .6, .2, M.warm, s * 11.77, 4.5, z);
    }
  }
  box(18.6, .9, .4, M.velvet, 0, 8.3, -12.3); solid(-11.9, 0, -12.6, 11.9, 1, -12);
  // stadium tiers, half-steps, step lights
  const tiers = [];
  for (let i = 0; i < 5; i++) {
    const z0 = -7 + i * 2.2, y = (i + 1) * .4;
    floor(-11.88, 11.88, z0, z0 + 2.2, y, M.carpet, .4);
    for (const s of [-1, 1]) {
      floor(s * 10.8 - .9, s * 10.8 + .9, z0 - .4, z0, y - .2, M.carpet, .2);
      box(1.7, .025, .04, M.warm, s * 10.8, y + .015, z0 + .03);
    }
    tiers.push({ y, z: z0 + 1.3 });
  }
  // theatre seats (merged later into a few draw calls)
  function seat(x, y, z) {
    rbox(.6, .14, .55, M.velvet, x, y + .46, z, bld, .06);
    const b = rbox(.6, .78, .15, M.velvet, x, y + .9, z + .32, bld, .07); b.rotation.x = .12;
    for (const s of [-.35, .35]) { rbox(.09, .08, .55, M.black, x + s, y + .66, z + .05); box(.07, .65, .35, M.dark, x + s, y + .32, z + .08); }
  }
  for (const t of tiers) for (const s of [-1, 1]) {
    for (let k = 0; k < 11; k++) seat(s * (1.1 + k * .75), t.y, t.z);
    solid(Math.min(s * .75, s * 9.1), t.y, t.z - .2, Math.max(s * .75, s * 9.1), t.y + 1.1, t.z + .4);
  }
  bucket(1.1, .85 + .08, tiers[1].z); cup(-1.85, .93, tiers[0].z);
  for (let x = -9; x <= 9; x += 3) for (let z = -10; z <= 2; z += 4) cyl(.14, .14, .04, M.warm, x, 8.97, z);
  for (let x = -9; x <= 9; x += 4.5) box(.3, .35, 16, M.dark, x, 8.8, -4.3);

  /* ═════════════════ STAIRS (ground → booth → roof) ═════════════════ */
  for (let i = 0; i < 26; i++) {
    const z0 = -6 + i * 9 / 26, y = (i + 1) * .2;
    floor(13.5, 14.56, z0, z0 + 9 / 26 + .01, y, M.concrete, .2);
    box(1.06, .025, .05, M.paint, 14.03, y + .012, z0 + .03);
  }
  floor(13.5, 14.56, 3, 3.9, 5.2, M.concrete, .15); floor(13.5, 14.56, 3.9, 4.15, 5.2, M.concrete, .15);
  const rail = (a, b, parent = bld) => {
    const d = b.clone().sub(a), m = cyl(.035, .035, d.length(), M.steel, 0, 0, 0, parent, 8);
    m.position.copy(a).addScaledVector(d, .5); m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
  };
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  rail(V(13.46, 1.1, -6), V(13.46, 6.2, 3)); rail(V(13.46, 6.2, 3), V(13.46, 6.2, 4));
  for (let i = 0; i <= 9; i++) rail(V(13.46, i * 5.2 / 9, -6 + i), V(13.46, i * 5.2 / 9 + 1.1, -6 + i));
  solid(13.42, 0, -6, 13.5, 6.4, 3.9);
  for (let i = 0; i < 20; i++) {
    const x0 = 6 + i * .35, y = 5.2 + (i + 1) * .2;
    floor(x0, x0 + .36, 11.2, 12.54, y, M.dark, .08);
  }
  rail(V(6, 6.3, 11.15), V(13, 10.3, 11.15));
  for (let i = 0; i <= 7; i++) rail(V(6 + i, 5.2 + i * 4 / 7, 11.15), V(6 + i, 6.3 + i * 4 / 7, 11.15));
  solid(6.3, 5.2, 11.08, 13, 10.3, 11.17);
  rail(V(7, 10.2, 11.15), V(13, 10.2, 11.15)); rail(V(7, 10.2, 11.15), V(7, 10.2, 12.55));
  for (const x of [7, 9, 11, 13]) rail(V(x, 9.2, 11.15), V(x, 10.2, 11.15));
  solid(6.95, 9.2, 11.1, 7.05, 10.2, 12.6);

  /* ═════════════════ UPPER FLOOR: projection booth + office ═════════════════ */
  for (const x of [-1.05, 1.05]) {                      // projectors on pedestals
    cyl(.12, .3, 1.2, M.dark, x, 5.8, 5.1); rbox(.7, .5, 1, M.dark, x, 6.65, 5, bld, .1);
    const l = cyl(.13, .16, .35, M.steel, x, 6.7, 4.4); l.rotation.x = Math.PI / 2;
    for (const z of [4.8, 5.45]) { const r = cyl(.28, .28, .07, M.steel, x, 7.15, z); r.rotation.z = Math.PI / 2; }
    solid(x - .4, 5.2, 4.5, x + .4, 7.4, 5.6);
  }
  for (let i = 0; i < 4; i++) {                          // server racks
    const x = -12.5 + i * .85;
    solidBox(.75, 2.2, .8, M.black, x, 6.3, 4.6);
    for (let j = 0; j < 9; j++) { box(.65, .15, .02, M.dark, x, 5.5 + j * .21, 5.01); box(.04, .03, .02, j % 3 ? M.neonBlue : M.neonRed, x + .24, 5.5 + j * .21, 5.03); }
  }
  solidBox(2.6, .08, .9, M.wood, -6, 5.98, 5.2);          // desk
  for (const x of [-7.2, -4.8]) box(.08, .74, .8, M.dark, x, 5.57, 5.2);
  for (const x of [-6.6, -5.5]) { box(.85, .5, .05, M.black, x, 6.45, 4.95); box(.78, .43, .01, M.neonBlue, x, 6.45, 4.985); box(.08, .2, .08, M.dark, x, 6.1, 4.95); }
  chair(-6, 5.2, 6.1, Math.PI); toolbox(-4.9, 6.02, 5.3); cup(-7, 6.02, 5.3);
  for (let i = 0; i < 6; i++) {                           // lockers
    const x = 3.2 + i * .62;
    solidBox(.6, 2, .55, i % 2 ? M.blue : M.steel, x, 6.2, 4.45);
    for (let v = 0; v < 4; v++) box(.36, .025, .02, M.black, x, 6.85 + v * .07, 4.74);
    box(.04, .16, .04, M.gold, x + .2, 6.1, 4.75);
  }
  for (const y of [5.6, 6.4, 7.2]) box(.6, .06, 4, M.steel, -14.2, y, 8.5);
  for (const z of [6.55, 10.45]) box(.6, 2.2, .06, M.dark, -14.2, 6.3, z);
  solid(-14.5, 5.2, 6.5, -13.9, 7.4, 10.5);
  for (let i = 0; i < 8; i++) reel(-14.2, 5.63 + (i % 3) * .8, 7 + i * .4);
  crate(-11, 5.2, 11); crate(-10.2, 5.2, 11.3, .5); crate(-10.8, 5.8, 11.1, .45);
  extinguisher(2, 5.2, 4.4);
  for (const x of [-9, 0, 9]) box(2.4, .06, .3, M.panel, x, 8.95, 8);

  /* ═════════════════════════ ROOF + BACK OF HOUSE ═════════════════════════ */
  for (const [x, z] of [[-8, -6], [1, -6], [-7, 4]]) {    // HVAC units with fans + ducts
    rbox(3.4, .2, 2.4, M.concrete, x, 9.3, z); rbox(3, 1.3, 2, M.steel, x, 10.05, z, bld, .1);
    for (const s of [-.7, .7]) { cyl(.55, .55, .12, M.black, x + s, 10.76, z); for (let a = 0; a < 3; a++) box(1.05, .02, .08, M.steel, x + s, 10.84, z).rotation.y = a * Math.PI / 3; }
    for (let k = 0; k < 8; k++) box(2.6, .05, .03, M.dark, x, 9.65 + k * .12, z + 1.01);
    box(.7, .5, 3, M.steel, x + .8, 9.55, z - 2.4);
    solid(x - 1.7, 9.2, z - 1.2, x + 1.7, 10.9, z + 1.2);
  }
  for (const [x, z] of [[7, -9], [9, -3], [-12, -10], [5, 2]]) { cyl(.18, .18, .8, M.steel, x, 9.6, z); cyl(.34, .18, .18, M.steel, x, 10.08, z); }
  for (const x of [9.3, 10.7]) for (const z of [-8.7, -7.3]) cyl(.07, .07, 1.4, M.dark, x, 9.9, z);
  cyl(1.2, 1.2, 1.8, M.concrete, 10, 11.5, -8, bld, 28); mesh(new THREE.ConeGeometry(1.35, .6, 28), M.dark, 10, 12.7, -8);
  solid(8.8, 9.2, -9.2, 11.2, 12.4, -6.8);
  cyl(.04, .04, 3.5, M.steel, -13, 10.95, -11); for (const y of [11.6, 12.1, 12.6]) box(1, .04, .04, M.steel, -13, y, -11);
  toolbox(-5.8, 9.2, -5); barrel(12, 9.2, 3); crate(12, 9.2, 4.2); cone(-3, 9.2, 9);
  for (const x of [-14.3, -5, 5, 14.3]) {                 // downpipes with brackets
    cyl(.09, .09, 9.1, M.dark, x, 4.6, -13.12); box(.35, .3, .3, M.dark, x, 9.25, -13.15);
    for (const y of [1, 4, 7]) box(.26, .06, .18, M.steel, x, y, -13.08);
  }
  for (const x of [-10, -2, 8]) { box(1.2, .8, .1, M.dark, x, 6.5, -13.05); for (let k = 0; k < 6; k++) box(1.1, .04, .08, M.steel, x, 6.2 + k * .12, -13.11); }
  solidBox(1.2, 1.5, .35, M.steel, 11, 1.4, -13.18); cyl(.04, .04, 4, M.steel, 11.3, 4.1, -13.1);
  for (const x of [-6, -2.8]) {                           // dumpsters
    solidBox(2.4, 1.3, 1.4, M.blue, x, .85, -14.3, site); rbox(2.5, .12, 1.5, M.black, x, 1.56, -14.3, site);
    for (const s of [-.9, -.3, .3, .9]) box(.08, 1.1, .06, M.blue, x + s, .85, -15.03, site);
    for (const s of [-1, 1]) cyl(.13, .13, .12, M.rubber, x + s, .13, -14.3, site);
  }
  barrel(0, 0, -13.7); barrel(.8, 0, -13.7); crate(2, 0, -13.8); crate(2.7, 0, -14, .5); cone(3.8, 0, -13.8);

  /* ═════════════════════════ SITE ═════════════════════════ */
  floor(-20, 16, 13, 20, .02, M.paver, .06, site);
  floor(-20, -15, -16, 13, .015, M.paver, .06, site);
  floor(-20, 62, 20, 36, .008, M.asphalt, .05, site);
  floor(16, 62, -30, 20, .008, M.asphalt, .05, site);
  floor(-15, 16, -30, -13, .006, M.asphalt, .05, site);
  for (let x = -19.5; x < 15; x += 1) rbox(.96, .16, .3, M.concrete, x, .08, 20.1, site);
  for (let z = -13; z < 20; z += 1) rbox(.3, .16, .96, M.concrete, 16.1, .08, z + .5, site);
  for (let x = -8; x <= 8; x += 2) if (x) {               // bollards
    cyl(.11, .11, .9, M.dark, x, .47, 18.8, site); cyl(.125, .125, .08, M.gold, x, .85, 18.8, site);
    solid(x - .12, 0, 18.68, x + .12, .95, 18.92);
  }
  const leafGeo = new THREE.IcosahedronGeometry(1, 1);
  function foliage(x, y, z, r, n) {
    for (let i = 0; i < n; i++) {
      const m = mesh(leafGeo, M.leaf, x + (rnd() - .5) * r * 1.6, y + (rnd() - .5) * r, z + (rnd() - .5) * r * 1.6, site);
      m.scale.setScalar(r * (.32 + rnd() * .3)); m.rotation.set(rnd() * 3, rnd() * 3, 0);
    }
  }
  for (const x of [-13, -9.5, 9.5, 13]) {                 // planters
    rbox(2, .6, .8, M.brick, x, .3, 14.2, site); rbox(2.15, .1, .95, M.cream, x, .64, 14.2, site);
    foliage(x, .9, 14.2, .55, 10); solid(x - 1.08, 0, 13.72, x + 1.08, .9, 14.68);
  }
  for (const [x, z] of [[-18, 15], [-18.5, 4], [-18, -8], [-12, -19], [0, -22], [12, -21], [20, -32], [32, -34], [56, -26], [60, -6], [60, 14]]) {
    cyl(.16, .26, 3, M.trunk, x, 1.5, z, site, 10); foliage(x, 4.3, z, 1.9, 22); solid(x - .25, 0, z - .25, x + .25, 3, z + .25);
  }
  const lampPts = [[-17, 18.5], [15, 18.5], [33, 21], [50, 21], [33, -2], [50, -2]];
  for (const [x, z] of lampPts) {
    cyl(.25, .3, .5, M.concrete, x, .25, z, site); cyl(.07, .11, 6, M.dark, x, 3.3, z, site);
    box(1.1, .07, .07, M.dark, x, 6.25, z, site);
    for (const s of [-.6, .6]) { rbox(.5, .16, .34, M.dark, x + s, 6.2, z, site); box(.4, .04, .26, M.warm, x + s, 6.11, z, site); }
    solid(x - .28, 0, z - .28, x + .28, 6, z + .28);
  }
  // parked cars: extruded side profile, glasshouse, wheels, lamps
  const profile = (pts, width, bevel) => {
    const s = new THREE.Shape(pts.map(p => new THREE.Vector2(...p)));
    const g = new THREE.ExtrudeGeometry(s, { depth: width, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 3 });
    g.translate(0, 0, -width / 2); g.rotateY(Math.PI / 2); return g;   // nose points -Z
  };
  const bodyG = profile([[-2.15, .4], [2.15, .4], [2.2, .72], [1.95, .92], [.9, 1.02], [-1.75, 1.05], [-2.15, .9]], 1.7, .1);
  const cabG = profile([[-1.45, 1.08], [.85, 1.05], [.2, 1.55], [-.95, 1.57]], 1.55, .07);
  const roofG = new RoundedBoxGeometry(1.6, .09, 1.15, 2, .04), wheelG = new THREE.CylinderGeometry(.36, .36, .26, 20).rotateZ(Math.PI / 2);
  const hubG = new THREE.CylinderGeometry(.2, .2, .28, 12).rotateZ(Math.PI / 2);
  const carPaint = [0x9b1b20, 0xd9dadd, 0x1c3d6e, 0x222428, 0x8d949c, 0x5a1f1a, 0xb9b39f]
    .map(c => new THREE.MeshPhysicalMaterial({ color: c, metalness: .65, roughness: .3, clearcoat: 1 }));
  function car(x, z) {
    const p = carPaint[(rnd() * carPaint.length) | 0];
    mesh(bodyG, p, x, 0, z, site); mesh(cabG, M.carGlass, x, 0, z, site); mesh(roofG, p, x, 1.61, z + .38, site);
    for (const sx of [-.88, .88]) for (const sz of [-1.4, 1.4]) { mesh(wheelG, M.rubber, x + sx, .37, z + sz, site); mesh(hubG, M.steel, x + sx, .37, z + sz, site); }
    for (const s of [-.6, .6]) { box(.38, .13, .06, M.head, x + s, .75, z - 2.29, site); box(.38, .13, .06, M.tail, x + s, .8, z + 2.25, site); }
    box(.5, .14, .03, M.white, x, .62, z + 2.3, site);
    solid(x - .98, 0, z - 2.3, x + .98, 1.65, z + 2.3);
  }
  for (const z of [-3, 5.5, 14]) for (let x = 20; x <= 56; x += 3.2) {
    box(.1, .006, 5.2, M.white, x - 1.6, .012, z, site);
    if (rnd() < .72) car(x, z);
  }
  for (let x = -14; x <= 56; x += 3.2) { box(.1, .006, 5.2, M.white, x - 1.6, .012, 28, site); if (rnd() < .55) car(x, 28); }
  // drive-in screen on steel truss
  const bigTex = art(1024, 512, (g, w, h) => { g.drawImage(screenTex.image, 0, 0, w, h); });
  const big = glow(0xffffff, 0, .9, 0xf1f1ee); big.color.set(0xeeeeea); big.emissiveMap = bigTex;
  box(19, 9.6, .4, M.black, 40, 8, -22, site);
  mesh(new THREE.PlaneGeometry(18, 8.8), big, 40, 8, -21.78, site);
  for (const x of [32, 37.3, 42.7, 48]) {
    solidBox(.35, 12.8, .35, M.dark, x, 6.4, -22.5, site);
    const br = box(.14, 6.4, .14, M.dark, x, 2.7, -24.2, site); br.rotation.x = .55;
  }
  for (const y of [1.2, 3, 12.9]) box(16.5, .16, .16, M.dark, 40, y, -22.5, site);
  for (let x = 30; x <= 50; x += 4) for (const z of [-8, 1, 10]) {   // speaker posts
    cyl(.035, .035, 1.2, M.steel, x + 1.6, .6, z, site, 6); rbox(.26, .3, .14, M.dark, x + 1.6, 1.25, z, site);
  }
  for (const [x, z] of [[17, 19], [18, 17], [19.5, 19], [18, -12]]) cone(x, 0, z);
  bin(-15.8, .02, 17); bin(14, .02, 15.5);

  /* ═════════════════════════ LIGHTING ═════════════════════════ */
  const lamp = (grp, color, base, dist, x, y, z) => {
    const l = new THREE.PointLight(color, base, dist, 1.8);
    l.position.set(x, y, z); l.userData.base = base; lights[grp].add(l); return l;
  };
  for (const x of [-8, 0, 8]) lamp('interior', 0xffd9a8, 35, 16, x, 4.3, 8.8);
  lamp('interior', 0xffb478, 40, 22, 0, 7.5, -2);
  lamp('interior', 0x9db8ff, 25, 18, 0, 5, -10);
  lamp('interior', 0xffd9a8, 12, 14, -13.3, 4, -4);
  lamp('interior', 0xffd9a8, 16, 14, 13, 6.5, -1);
  lamp('interior', 0xfff0d8, 30, 20, 0, 8.3, 8);
  lamp('exterior', 0xffc377, 55, 16, -4, 3.6, 15);
  lamp('exterior', 0xffc377, 55, 16, 4, 3.6, 15);
  lamp('exterior', 0xff4a66, 70, 20, 0, 12, 16);
  lamp('exterior', 0xffdcae, 120, 25, -17, 5.8, 18.5);
  lamp('exterior', 0xffdcae, 150, 30, 33, 5.8, 8);
  lamp('exterior', 0xffdcae, 150, 30, 50, 5.8, 8);
  const beacon = lamp('exterior', 0xff1500, 30, 14, 0, 22.2, 13.5);

  /* ═══════════════ MERGE STATIC GEOMETRY BY MATERIAL ═══════════════ */
  function merge(group) {
    group.updateMatrixWorld(true);
    const buckets = new Map();
    group.traverse(o => {
      if (!o.isMesh) return;
      const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
      for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
      g.applyMatrix4(o.matrixWorld);
      (buckets.get(o.material) || buckets.set(o.material, []).get(o.material)).push(g);
    });
    group.clear();
    for (const [mat, list] of buckets) mesh(mergeGeometries(list), mat, 0, 0, 0, group);
  }
  merge(bld); merge(site);

  /* ═════════════════════════ PLACEMENT + API ═════════════════════════ */
  if (opts.position) root.position.copy(opts.position);
  root.rotation.y = opts.rotationY || 0;                  // use multiples of PI/2 (AABBs)
  scene.add(root); root.updateMatrixWorld(true);
  colliders.forEach(b => b.applyMatrix4(root.matrixWorld));
  doors.forEach(d => d.closed.applyMatrix4(root.matrixWorld));

  const ray = new THREE.Raycaster(), centre = new THREE.Vector2();
  let time = 0, night = 0;
  const api = {
    group: root, colliders, walkables, doors, pickables, lights,
    /** Call on 'E'. Walls block the ray, so doors can't be opened through them. */
    interact(camera, reach = 3.5) {
      ray.setFromCamera(centre, camera); ray.far = reach;
      const hit = ray.intersectObject(root, true).find(h => !h.object.userData.walkProxy);
      const d = hit?.object.userData.door;
      if (d) d.open = !d.open;
      return !!d;
    },
    update(dt) {
      time += dt;
      for (const d of doors) {
        const target = d.open ? 1 : 0;
        if (d.t === target) continue;
        d.t = THREE.MathUtils.clamp(d.t + Math.sign(target - d.t) * dt * 1.8, 0, 1);
        const k = d.t * d.t * (3 - 2 * d.t);
        if (d.slide) d.leaf.position.x = -d.dir * d.w * .92 * k;
        else d.leaf.rotation.y = -d.dir * d.swing * k * Math.PI / 2;
        d.t > .6 ? d.box.makeEmpty() : d.box.copy(d.closed);
      }
      const step = Math.floor(time * 8);
      bulbPos.forEach((_, i) => bulbs.setColorAt(i,
        col.set(0xffd58a).multiplyScalar(((i + step) % 4 ? 1 : .25) * (1 + night * 1.8))));
      bulbs.instanceColor.needsUpdate = true;
      beacon.intensity = night * (Math.sin(time * 4) > 0 ? 30 : 0);
    },
    /** hours 0..24 */
    setTimeOfDay(hours) {
      const day = THREE.MathUtils.clamp(Math.sin((hours - 6) / 12 * Math.PI) * 2.2, 0, 1);
      night = 1 - day;
      lights.interior.children.forEach(l => l.intensity = l.userData.base * (.55 + .45 * night));
      lights.exterior.children.forEach(l => l.intensity = l.userData.base * night);
      emissives.forEach(e => e.m.emissiveIntensity = THREE.MathUtils.lerp(e.day, e.night, night));
    }
  };
  api.setTimeOfDay(opts.time ?? 17.8);
  return api;
}