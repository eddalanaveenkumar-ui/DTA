// createBuilding.js: enterable two-storey mall. Units = metres, ground = y 0, front = +Z
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { createMallMaterials } from './mallTextures.js';

const G = 0.15, L2 = 5.5, ROOF = 11, PARAPET = 12.2, EAVE = 14, RIDGE = 19;
const FRONT = 15, HUB_BACK = -15, HW = 13, WL = 46, WD = 22, ANG = THREE.MathUtils.degToRad(16);

/** 2D oriented frame. u = along the wall, w = outward normal */
class Frame {
  constructor(x = 0, z = 0, yaw = 0) {
    Object.assign(this, { x, z, yaw, c: Math.cos(yaw), s: Math.sin(yaw), len: 0 });
  }
  static between(a, b) {
    const f = new Frame(a[0], a[1], Math.atan2(-(b[1] - a[1]), b[0] - a[0]));
    f.len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    return f;
  }
  pt(u, w) { return [this.x + u * this.c + w * this.s, this.z - u * this.s + w * this.c]; }
  child(u, w, dyaw = 0) { const [x, z] = this.pt(u, w); return new Frame(x, z, this.yaw + dyaw); }
}

export function createBuilding(scene, materials = {}, opts = {}) {
  const M = { ...createMallMaterials(), ...materials };
  const { position = new THREE.Vector3(), rotationY = 0, site = true, name = 'NORTHGATE PLAZA' } = opts;

  const root = new THREE.Group(); root.name = 'ShoppingMall';
  const staticG = new THREE.Group(), dynamicG = new THREE.Group(), propsG = new THREE.Group();
  const interiorLights = new THREE.Group(), exteriorLights = new THREE.Group();
  interiorLights.name = 'interiorLights'; exteriorLights.name = 'exteriorLights';
  root.add(staticG, dynamicG, propsG, interiorLights, exteriorLights);

  const obbs = [], walkables = [], doors = [], pickables = [], doorHits = [];
  const lamps = [], glows = [], fans = [], beacons = [];
  const I = new Frame();
  const hidden = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });

  // ───────────── primitives ─────────────
  function mesh(geo, mat, x, y, z, ry = 0, parent = staticG) {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z); m.rotation.y = ry;
    m.castShadow = !mat.transparent; m.receiveShadow = true;
    parent.add(m); return m;
  }
  function boxGeo(w, h, d) { // UVs in metres
    const g = new THREE.BoxGeometry(w, h, d), uv = g.attributes.uv;
    const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
    for (let i = 0; i < 24; i++) {
      const [a, b] = dims[Math.floor(i / 4)];
      uv.setXY(i, uv.getX(i) * a, uv.getY(i) * b);
    }
    return g;
  }
  function box(f, u0, u1, y0, y1, w0, w1, mat, parent = staticG) {
    const [x, z] = f.pt((u0 + u1) / 2, (w0 + w1) / 2);
    return mesh(boxGeo(u1 - u0, y1 - y0, w1 - w0), mat, x, (y0 + y1) / 2, z, f.yaw, parent);
  }
  function rbox(f, u, y, w, sx, sy, sz, mat, r = 0.06, parent = staticG) {
    const [x, z] = f.pt(u, w);
    return mesh(new RoundedBoxGeometry(sx, sy, sz, 2, Math.min(r, sx / 3, sy / 3, sz / 3)), mat, x, y + sy / 2, z, f.yaw, parent);
  }
  function cyl(f, u, y, w, r, h, mat, parent = staticG, rTop = r, seg = 16) {
    const [x, z] = f.pt(u, w);
    return mesh(new THREE.CylinderGeometry(rTop, r, h, seg), mat, x, y + h / 2, z, f.yaw, parent);
  }
  // Collision: long rotated boxes are sliced so their AABBs stay tight
  function solid(f, u0, u1, y0, y1, w0, w1) {
    const square = Math.abs(Math.sin(2 * (f.yaw + rotationY))) < 0.001;
    const nu = square ? 1 : Math.max(1, Math.ceil((u1 - u0) / 0.75));
    const nw = square ? 1 : Math.max(1, Math.ceil((w1 - w0) / 0.75));
    for (let i = 0; i < nu; i++) for (let j = 0; j < nw; j++) {
      const du = (u1 - u0) / nu, dw = (w1 - w0) / nw;
      const [x, z] = f.pt(u0 + du * (i + 0.5), w0 + dw * (j + 0.5));
      obbs.push({ x, z, yaw: f.yaw, w: du, d: dw, y0, y1 });
    }
  }
  const block = (f, u0, u1, y0, y1, w0, w1, mat) => {
    box(f, u0, u1, y0, y1, w0, w1, mat); solid(f, u0, u1, y0, y1, w0, w1);
  };
  function slab(points, yTop, th, mat, walk = true, holes = []) {
    const v2 = p => p.map(([x, z]) => new THREE.Vector2(x, -z));
    const shape = new THREE.Shape(v2(points));
    holes.forEach(h => shape.holes.push(new THREE.Path(v2(h))));
    const g = new THREE.ExtrudeGeometry(shape, { depth: th, bevelEnabled: false });
    g.rotateX(-Math.PI / 2);
    const m = mesh(g, mat, 0, yTop - th, 0, 0, walk ? dynamicG : staticG);
    if (walk) walkables.push(m);
    return m;
  }
  const rect = (x0, x1, z0, z1) => [[x0, z1], [x1, z1], [x1, z0], [x0, z0]];

  // ───────────── signs ─────────────
  function sign(f, u, y, w, text, sw, sh, bg = '#23303a', fg = '#fff4dc', parent = staticG) {
    const c = document.createElement('canvas');
    c.width = 1024; c.height = Math.max(64, Math.round(1024 * sh / sw));
    const g = c.getContext('2d');
    g.fillStyle = bg; g.fillRect(0, 0, c.width, c.height);
    g.strokeStyle = fg; g.lineWidth = 6; g.strokeRect(10, 10, c.width - 20, c.height - 20);
    g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = `bold ${c.height * 0.55}px Georgia, serif`;
    g.fillText(text, c.width / 2, c.height / 2, c.width * 0.92);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    const mat = new THREE.MeshStandardMaterial({ map: t, emissiveMap: t, emissive: 0xffffff, roughness: 0.5 });
    glows.push({ mat, day: 0.08, night: 1.2 });
    const [x, z] = f.pt(u, w);
    return mesh(new THREE.PlaneGeometry(sw, sh), mat, x, y, z, f.yaw, parent);
  }

  // ───────────── doors ─────────────
  function doorRecord(group, label, f, u0, u1, y, h, w, apply) {
    const start = obbs.length;
    solid(f, u0, u1, y, y + h, w - 0.08, w + 0.08);
    const d = { object: group, t: 0, target: 0, apply, ids: [] };
    for (let i = start; i < obbs.length; i++) { obbs[i].door = true; d.ids.push(i); }
    group.userData = { interactive: 'door', label, door: d, toggle: () => { d.target = d.target ? 0 : 1; } };
    // fixed invisible volume, so an open door can still be targeted
    const hit = box(f, u0, u1, y, y + h, w - 0.1, w + 0.1, hidden, dynamicG);
    hit.visible = false; hit.userData.doorGroup = group; doorHits.push(hit);
    doors.push(group);
  }
  function swingDoor(f, u0, u1, y, h, w, mat = M.wood, label = 'Door') {
    const W = u1 - u0, g = new THREE.Group(), pivot = new THREE.Group();
    const [x, z] = f.pt(u0, w);
    g.position.set(x, y, z); g.rotation.y = f.yaw; g.add(pivot); dynamicG.add(g);
    box(I, 0.02, W - 0.02, 0.02, h - 0.02, -0.04, 0.04, mat, pivot);
    for (const s of [-1, 1]) {
      box(I, W - 0.25, W - 0.1, 1.0, 1.05, s * 0.09 - 0.02, s * 0.09 + 0.02, M.steel, pivot);
      box(I, 0.15, W - 0.35, 0.05, 0.3, s * 0.043 - 0.003, s * 0.043 + 0.003, M.steel, pivot);
      if (W > 1) box(I, W * 0.35, W * 0.65, 1.4, 2.1, s * 0.043 - 0.003, s * 0.043 + 0.003, M.glass, pivot);
    }
    for (const [a, b] of [[u0 - 0.08, u0], [u1, u1 + 0.08]]) box(f, a, b, y, y + h, w - 0.1, w + 0.1, M.frame);
    box(f, u0 - 0.08, u1 + 0.08, y + h, y + h + 0.1, w - 0.1, w + 0.1, M.frame);
    doorRecord(g, label, f, u0, u1, y, h, w, t => { pivot.rotation.y = t * Math.PI * 0.55; });
  }
  function slideDoor(f, u0, u1, y, h, w, label = 'Sliding door') {
    const W = (u1 - u0) / 2, g = new THREE.Group();
    const [x, z] = f.pt((u0 + u1) / 2, w);
    g.position.set(x, y, z); g.rotation.y = f.yaw; dynamicG.add(g);
    const leaves = [-1, 1].map(s => {
      const leaf = new THREE.Group(); leaf.position.x = s * W / 2; g.add(leaf);
      box(I, -W / 2 + 0.05, W / 2 - 0.05, 0.1, h - 0.1, -0.012, 0.012, M.glass, leaf);
      for (const a of [-W / 2, W / 2 - 0.07]) box(I, a, a + 0.07, 0, h, -0.035, 0.035, M.frame, leaf);
      for (const b of [0, h - 0.1]) box(I, -W / 2, W / 2, b, b + 0.1, -0.035, 0.035, M.frame, leaf);
      box(I, -s * (W / 2 - 0.2) - 0.02, -s * (W / 2 - 0.2) + 0.02, 0.9, 1.5, -0.08, 0.08, M.steel, leaf);
      return { leaf, s };
    });
    box(f, u0 - 0.1, u1 + 0.1, y + h, y + h + 0.22, w - 0.12, w + 0.12, M.frame);
    doorRecord(g, label, f, u0, u1, y, h, w, t => {
      leaves.forEach(({ leaf, s }) => { leaf.position.x = s * (W / 2 + t * W * 0.95); });
    });
  }

  // ───────────── walls & windows ─────────────
  function windowUnit(f, u0, u1, y0, y1, t = 0.35) {
    const w = -t / 2;
    box(f, u0, u1, y0, y1, w - 0.012, w + 0.012, M.glass);
    solid(f, u0, u1, y0, y1, w - 0.05, w + 0.05);
    const n = Math.max(1, Math.round((u1 - u0) / 1.5));
    for (let i = 0; i <= n; i++) {
      const u = u0 + (u1 - u0 - 0.07) * i / n;
      box(f, u, u + 0.07, y0, y1, w - 0.07, w + 0.07, M.frame);
    }
    for (const y of [y0, y1 - 0.07, y0 + (y1 - y0) * 0.74]) box(f, u0, u1, y, y + 0.07, w - 0.06, w + 0.06, M.frame);
    box(f, u0 - 0.12, u1 + 0.12, y0 - 0.12, y0, -t - 0.08, 0.14, M.stone); // sill
    box(f, u0 - 0.12, u1 + 0.12, y1, y1 + 0.18, -0.02, 0.09, M.stone);     // head
  }
  function wallRun(f, { h, openings = [], bands = [], mat = M.cream, t = 0.35, linerTop = ROOF - 0.3, trim = true }) {
    const cuts = new Set([0, f.len]);
    [...openings, ...bands].forEach(o => { cuts.add(o.u0); cuts.add(o.u1); });
    const list = [...cuts].sort((a, b) => a - b);
    for (let i = 0; i < list.length - 1; i++) {
      const a = list[i], b = list[i + 1], mid = (a + b) / 2;
      if (b - a < 0.01) continue;
      const band = bands.find(o => mid > o.u0 && mid < o.u1);
      const m = band?.mat ?? mat, H = band?.h ?? h;
      const piece = (y0, y1) => {
        box(f, a, b, y0, y1, -t, 0, m);
        const top = Math.min(y1, linerTop);
        if (top > y0) box(f, a, b, y0, top, -t - 0.03, -t, M.paint);
        solid(f, a, b, y0, y1, -t - 0.03, 0);
      };
      let y = 0;
      openings.filter(o => mid > o.u0 && mid < o.u1).sort((p, q) => p.y0 - q.y0).forEach(o => {
        if (o.y0 > y + 0.01) piece(y, o.y0);
        y = Math.max(y, o.y1);
      });
      if (H > y + 0.01) {
        piece(y, H);
        if (trim) {
          box(f, a, b, H, H + 0.18, -t - 0.08, 0.14, M.stone);        // coping
          box(f, a, b, H - 0.75, H - 0.55, 0, 0.18, M.stone);         // cornice
          box(f, a, b, H - 0.55, H - 0.48, 0, 0.1, M.tan);
        }
      }
      if (trim && !openings.some(o => o.y0 < 1 && mid > o.u0 && mid < o.u1)) {
        box(f, a, b, 0, 0.75, 0, 0.07, M.stone);                      // plinth
      }
    }
    openings.filter(o => o.type === 'window').forEach(o => windowUnit(f, o.u0, o.u1, o.y0, o.y1, t));
  }

  function railing(f, u0, u1, y, w = 0) {
    if (u1 - u0 < 0.2) return;
    const n = Math.ceil((u1 - u0) / 1.5);
    for (let i = 0; i <= n; i++) cyl(f, u0 + (u1 - u0) * i / n, y, w, 0.03, 1.05, M.steel, staticG, 0.03, 8);
    box(f, u0, u1, y + 1.05, y + 1.12, w - 0.05, w + 0.05, M.steel);
    box(f, u0, u1, y + 0.12, y + 0.95, w - 0.008, w + 0.008, M.glass);
    solid(f, u0, u1, y, y + 1.15, w - 0.07, w + 0.07);
  }

  // Stair running along local w from (wa, ya) to (wb, yb)
  function stair(f, u0, u1, wa, wb, ya, yb) {
    const n = Math.ceil((yb - ya) / 0.18), dw = (wb - wa) / n, dy = (yb - ya) / n;
    for (let i = 0; i < n; i++) {
      const a = wa + dw * i, b = a + dw, top = ya + dy * (i + 1);
      box(f, u0, u1, top - 0.28, top, Math.min(a, b), Math.max(a, b), M.stone);
      box(f, u0, u1, top, top + 0.012, Math.min(a, a + dw * 0.18), Math.max(a, a + dw * 0.18), M.black);
    }
    const P = (u, y, w) => { const [x, z] = f.pt(u, w); return [x, y, z]; };
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(
      [...P(u0, ya, wa), ...P(u1, ya, wa), ...P(u1, yb, wb), ...P(u0, yb, wb)], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    const ramp = new THREE.Mesh(g, hidden); ramp.visible = false;
    dynamicG.add(ramp); walkables.push(ramp);

    const len = Math.hypot(wb - wa, yb - ya), pitch = Math.atan2(-(yb - ya), wb - wa);
    for (const u of [u0 - 0.06, u1 + 0.06]) {
      for (const [off, th, hh, mat] of [[0.55, 0.02, 0.8, M.glass], [1.05, 0.09, 0.07, M.black], [-0.15, 0.1, 0.45, M.steel]]) {
        const [x, z] = f.pt(u, (wa + wb) / 2);
        const m = mesh(boxGeo(th, hh, len), mat, x, (ya + yb) / 2 + off, z);
        m.rotation.set(pitch, f.yaw, 0, 'YXZ');
      }
    }
    const segs = Math.ceil(Math.abs(wb - wa) / 0.7);
    for (let i = 0; i < segs; i++) {
      const a = wa + (wb - wa) * i / segs, b = wa + (wb - wa) * (i + 1) / segs;
      const lo = ya + (yb - ya) * i / segs, hi = ya + (yb - ya) * (i + 1) / segs;
      const [p, q] = [Math.min(a, b), Math.max(a, b)];
      solid(f, u0 - 0.12, u0, lo - 0.1, hi + 1.05, p, q);
      solid(f, u1, u1 + 0.12, lo - 0.1, hi + 1.05, p, q);
      if (lo - 0.35 > ya + 0.3) solid(f, u0, u1, ya, lo - 0.35, p, q);
    }
  }

  // ───────────── pickable props ─────────────
  function prop(label, f, u, y, w, mass, build) {
    const g = new THREE.Group(), [x, z] = f.pt(u, w);
    g.position.set(x, y, z); g.rotation.y = f.yaw + Math.sin(x * 13 + z * 7) * 0.4;
    g.name = label; g.userData = { pickable: true, mass };
    build(g); propsG.add(g); pickables.push(g); return g;
  }
  const crate = (f, u, y, w) => prop('crate', f, u, y, w, 12, g => {
    box(I, -0.3, 0.3, 0, 0.6, -0.3, 0.3, M.wood, g);
    for (const a of [-0.31, 0.25]) {
      box(I, a, a + 0.06, -0.001, 0.61, -0.31, 0.31, M.tan, g);
    }
  });
  const cone = (f, u, y, w) => prop('cone', f, u, y, w, 2, g => {
    box(I, -0.22, 0.22, 0, 0.05, -0.22, 0.22, M.rubber, g);
    cyl(I, 0, 0.05, 0, 0.16, 0.65, M.orange, g, 0.03);
    cyl(I, 0, 0.3, 0, 0.11, 0.12, M.white, g, 0.087);
  });
  const extinguisher = (f, u, y, w) => prop('extinguisher', f, u, y, w, 6, g => {
    cyl(I, 0, 0, 0, 0.11, 0.48, M.red, g);
    cyl(I, 0, 0.48, 0, 0.05, 0.1, M.black, g);
    box(I, -0.02, 0.15, 0.56, 0.6, -0.02, 0.02, M.black, g);
  });
  const barrel = (f, u, y, w) => prop('barrel', f, u, y, w, 18, g => {
    cyl(I, 0, 0, 0, 0.3, 0.9, M.blue, g);
    for (const h of [0.04, 0.3, 0.6, 0.86]) cyl(I, 0, h, 0, 0.315, 0.035, M.steel, g);
  });
  const toolbox = (f, u, y, w) => prop('toolbox', f, u, y, w, 7, g => {
    rbox(I, 0, 0, 0, 0.55, 0.25, 0.25, M.red, 0.03, g);
    box(I, -0.15, 0.15, 0.31, 0.34, -0.02, 0.02, M.black, g);
    for (const a of [-0.15, 0.12]) box(I, a, a + 0.03, 0.25, 0.31, -0.02, 0.02, M.black, g);
  });
  const chair = (f, u, y, w, mat = M.red) => prop('chair', f, u, y, w, 4, g => {
    for (const a of [-0.2, 0.17]) for (const b of [-0.2, 0.17]) box(I, a, a + 0.03, 0, 0.45, b, b + 0.03, M.steel, g);
    rbox(I, 0, 0.45, 0, 0.46, 0.07, 0.46, mat, 0.03, g);
    rbox(I, 0, 0.62, -0.21, 0.46, 0.34, 0.05, mat, 0.02, g);
    for (const a of [-0.2, 0.17]) box(I, a, a + 0.03, 0.45, 0.7, -0.22, -0.19, M.steel, g);
  });
  const bin = (f, u, y, w) => prop('bin', f, u, y, w, 8, g => {
    cyl(I, 0, 0, 0, 0.25, 0.85, M.frame, g);
    cyl(I, 0, 0.85, 0, 0.28, 0.08, M.steel, g);
  });
  const bag = (f, u, y, w, mat) => prop('shopping bag', f, u, y, w, 1, g => {
    box(I, -0.18, 0.18, 0, 0.38, -0.09, 0.09, mat, g);
    mesh(new THREE.TorusGeometry(0.09, 0.012, 6, 12, Math.PI), M.black, 0, 0.38, 0, 0, g);
  });

  // ───────────── furniture ─────────────
  const goods = [M.red, M.blue, M.yellow, M.green, M.white, M.orange, M.black];
  function shelf(f, u, y, w, len) {
    for (const a of [u - len / 2, u + len / 2 - 0.05]) box(f, a, a + 0.05, y, y + 2, w - 0.3, w + 0.3, M.frame);
    for (let k = 0; k < 4; k++) {
      const h = y + 0.15 + k * 0.55;
      box(f, u - len / 2, u + len / 2, h, h + 0.04, w - 0.3, w + 0.3, M.wood);
      for (let a = u - len / 2 + 0.12, i = 0; a < u + len / 2 - 0.3; a += 0.27, i++) {
        const tall = 0.22 + ((i * 7 + k * 3) % 5) * 0.045;
        box(f, a, a + 0.2, h + 0.04, h + 0.04 + tall, w - 0.2, w + 0.2, goods[(i + k * 2) % goods.length]);
      }
    }
    solid(f, u - len / 2, u + len / 2, y, y + 2, w - 0.3, w + 0.3);
  }
  function counter(f, u, y, w, len) {
    block(f, u - len / 2, u + len / 2, y, y + 1, w - 0.35, w + 0.35, M.wood);
    box(f, u - len / 2 - 0.05, u + len / 2 + 0.05, y + 1, y + 1.07, w - 0.42, w + 0.42, M.stone);
    screen(f, u - len / 4, y + 1.07, w, 0.5);
    rbox(f, u + len / 4, y + 1.07, w, 0.35, 0.12, 0.3, M.black);
  }
  const screenMat = (() => {
    const c = document.createElement('canvas'); c.width = 256; c.height = 160;
    const g = c.getContext('2d');
    g.fillStyle = '#07131f'; g.fillRect(0, 0, 256, 160);
    g.strokeStyle = '#38e0c0'; g.beginPath();
    for (let x = 0; x < 256; x += 8) g.lineTo(x, 80 + Math.sin(x / 17) * 30 + Math.sin(x / 7) * 9);
    g.stroke();
    g.fillStyle = '#3b86d6'; for (let i = 0; i < 10; i++) g.fillRect(12 + i * 24, 150 - (i * 37 % 45), 14, 45);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.MeshStandardMaterial({ map: t, emissiveMap: t, emissive: 0xffffff, roughness: 0.2 });
    glows.push({ mat, day: 0.7, night: 1 }); return mat;
  })();
  function screen(f, u, y, w, sw = 0.6) {
    box(f, u - 0.04, u + 0.04, y, y + 0.18, w - 0.04, w + 0.04, M.black);
    box(f, u - sw / 2, u + sw / 2, y + 0.14, y + 0.14 + sw * 0.62, w - 0.02, w + 0.02, M.black);
    const [x, z] = f.pt(u, w + 0.023);
    mesh(new THREE.PlaneGeometry(sw - 0.04, sw * 0.62 - 0.04), screenMat, x, y + 0.14 + sw * 0.31, z, f.yaw);
  }
  function table(f, u, y, w, sx = 1.4, sz = 0.8, h = 0.75) {
    box(f, u - sx / 2, u + sx / 2, y + h, y + h + 0.05, w - sz / 2, w + sz / 2, M.wood);
    cyl(f, u, y, w, 0.06, h, M.steel); cyl(f, u, y, w, 0.3, 0.04, M.steel);
    solid(f, u - sx / 2, u + sx / 2, y, y + h + 0.05, w - sz / 2, w + sz / 2);
  }
  function person(f, u, y, w, mat, parent = staticG) {
    for (const a of [-0.1, 0.1]) cyl(f, u + a, y, w, 0.07, 0.85, M.black, parent, 0.09, 8);
    cyl(f, u, y + 0.82, w, 0.17, 0.65, mat, parent, 0.23, 10);
    const [x, z] = f.pt(u, w);
    mesh(new THREE.SphereGeometry(0.13, 12, 10), M.skin, x, y + 1.63, z, 0, parent);
  }
  function clothesRack(f, u, y, w) {
    for (const a of [-1, 0.96]) box(f, u + a, u + a + 0.04, y, y + 1.55, w - 0.02, w + 0.02, M.steel);
    box(f, u - 1, u + 1, y + 1.52, y + 1.56, w - 0.02, w + 0.02, M.steel);
    for (let i = 0; i < 12; i++) rbox(f, u - 0.85 + i * 0.155, y + 0.55, w, 0.07, 0.92, 0.48, goods[(i * 3) % 7], 0.03);
    solid(f, u - 1.02, u + 1.02, y, y + 1.55, w - 0.28, w + 0.28);
  }
  function plant(f, u, y, w, s = 1) {
    cyl(f, u, y, w, 0.3 * s, 0.55 * s, M.stone, staticG, 0.4 * s);
    const [x, z] = f.pt(u, w);
    mesh(new THREE.IcosahedronGeometry(0.5 * s, 2), M.leaf, x, y + 0.9 * s, z);
    solid(f, u - 0.35 * s, u + 0.35 * s, y, y + 1.3 * s, w - 0.35 * s, w + 0.35 * s);
  }

  // Shop frame: origin = centre, +w faces the concourse. Centre aisle stays clear.
  const furnish = {
    fashion(f, y, hw, windowed) {
      for (const u of [-hw * 0.58, hw * 0.58]) for (const w of [-1.4, 1]) clothesRack(f, u, y, w);
      for (const u of [-1, 1]) { block(f, u - 0.3, u + 0.3, y, y + 0.3, -3.1, -2.5, M.white); person(f, u, y + 0.3, -2.8, goods[u > 0 ? 0 : 1]); }
      if (!windowed) counter(f, hw * 0.55, y, -2.9, 2);
      bag(f, 0.2, y, 2, M.red); chair(f, -hw + 0.7, y, 2.8, M.black);
    },
    tech(f, y, hw) {
      for (const u of [-hw * 0.55, hw * 0.55]) for (const w of [-1.6, 1.2]) {
        table(f, u, y, w, 2.4, 1, 0.9);
        for (const a of [-0.7, 0, 0.7]) screen(f, u + a, y + 0.95, w, 0.5);
      }
      counter(f, 0, y, -2.8, 2.4); crate(f, -hw + 0.7, y, -3); bag(f, 1.5, y, 2.5, M.blue);
    },
    books(f, y, hw, windowed) {
      for (const u of [-hw * 0.56, hw * 0.56]) for (const w of [-1.8, 0, 1.8]) shelf(f, u, y, w, Math.min(3, hw));
      if (!windowed) shelf(f, 0, y, -3.3, 3);
      table(f, 0, y, -1.2, 1.2, 0.8); chair(f, 0, y, -2); extinguisher(f, -hw + 0.4, y, 3.2);
    },
    cafe(f, y, hw) {
      counter(f, 0, y, -2.2, Math.min(5, hw * 1.4));
      for (const a of [-0.9, 0.2]) { cyl(f, a, y + 1.07, -2.2, 0.14, 0.4, M.steel); }
      for (const u of [-hw * 0.58, hw * 0.58]) for (const w of [0, 2]) {
        table(f, u, y, w, 0.8, 0.8);
        chair(f, u - 0.75, y, w); chair(f, u + 0.75, y, w);
      }
      sign(f, 0, y + 3, -3.3, 'COFFEE · BAKERY · JUICE', 4, 0.7);
      plant(f, -hw + 0.7, y, -3); bin(f, hw - 0.6, y, 3);
    },
    market(f, y, hw) {
      for (const u of [-hw * 0.62, -hw * 0.3, hw * 0.3, hw * 0.62]) {
        const c = f.child(u, -0.4, Math.PI / 2); shelf(c, 0, y, 0, 4.2);
      }
      counter(f, 0, y, -3, 2); crate(f, -1, y, 2.8); crate(f, -1, y + 0.6, 2.8); barrel(f, hw - 0.6, y, 3);
    },
    security(f, y, hw) {
      counter(f, -hw * 0.4, y, -1.6, 2.6);
      for (let a = -2; a <= 2; a++) for (let k = 0; k < 2; k++) screen(f, a * 0.95, y + 1.2 + k * 0.65, -3.4, 0.85);
      block(f, -2.5, 2.5, y, y + 0.9, -3.5, -2.9, M.frame);
      for (const u of [-1, 0, 1]) chair(f, u, y, -2.3, M.black);
      for (let i = 0; i < 5; i++) block(f, hw - 0.7, hw - 0.1, y, y + 1.95, -3 + i * 0.6, -2.45 + i * 0.6, M.blue);
      extinguisher(f, -hw + 0.4, y, 3);
    },
    storage(f, y, hw) {
      for (const u of [-hw + 1.8, hw - 1.8]) shelf(f, u, y, -3, 2.8);
      for (let i = 0; i < 5; i++) crate(f, -hw + 0.8 + i * 0.75, y, -1.2);
      crate(f, -hw + 1.1, y + 0.6, -1.2); barrel(f, hw - 0.7, y, -0.5); barrel(f, hw - 1.4, y, -0.5);
      toolbox(f, 2, y, 1); cone(f, 2.8, y, 1.5); cone(f, 3.4, y, 1.5);
    }
  };

  // ───────────── wings ─────────────
  const c = Math.cos(ANG), s = Math.sin(ANG), depthX = WD / c;
  function buildWing(side) { // +1 right, -1 left
    const R = side > 0;
    const A = [side * HW, FRONT];
    const B = [side * (HW + WL * c), FRONT - WL * s];
    const Cc = [B[0] - side * s * WD, B[1] - c * WD];
    const E = [side * HW, FRONT - depthX];
    const f = R ? Frame.between(A, B) : Frame.between(B, A);
    const U = sv => R ? sv : WL - sv;                    // distance from hub -> u
    const R2 = (a, b) => R ? [a, b] : [WL - b, WL - a];
    const poly = [A, B, Cc, E];
    if (!R) poly.reverse();

    // floors, ceilings, roof
    slab(poly, G, G, M.tile);
    slab(poly, L2, 0.3, M.tile);
    slab(poly, L2 - 0.3, 0.02, M.ceiling, false);
    const hole = R ? [[39, 19.3], [44.5, 19.3], [44.5, 21.5], [39, 21.5]].map(([a, v]) => f.pt(a, -v)) : null;
    slab(poly, ROOF, 0.28, M.roof, true, hole ? [hole] : []);
    slab(poly, ROOF - 0.28, 0.02, M.ceiling, false, hole ? [hole] : []);

    // FRONT facade
    const openings = [], starts = [0, 11.5, 23, 34.5];
    starts.forEach((s0, i) => {
      const a = s0 + (i === 0 ? 2.6 : 1.3), b = s0 + 10.2;
      let [u0, u1] = R2(a, b);
      openings.push({ u0, u1, y0: 0.6, y1: 4, type: 'window' });
      const mid = (a + b) / 2;
      for (const [p, q] of [[a + 0.2, mid - 0.6], [mid + 0.6, b - 0.2]]) {
        [u0, u1] = R2(p, q);
        openings.push({ u0, u1, y0: 6.4, y1: 8.9, type: 'window' });
      }
    });
    const [e0, e1] = R2(34.5, WL);
    wallRun(f, { h: PARAPET, openings, bands: [{ u0: e0, u1: e1, mat: M.brick, h: 13.4 }] });

    // pilasters, awnings, signs, lamps, downpipes
    const names = R ? ['URBAN THREAD', 'VOLT ELECTRONICS', 'PAGE & CO', 'ANCHOR MARKET']
      : ['MAPLE HOME', 'DAILY GRIND', 'STRIDE SPORTS', 'BELLA MODA'];
    [0.5, 11.5, 23, 34.5, 45.6].forEach(sv => {
      const u = U(sv);
      block(f, u - 0.45, u + 0.45, 0, PARAPET + 0.5, 0, 0.3, sv >= 34.5 ? M.brick : M.tan);
      box(f, u - 0.55, u + 0.55, 0, 0.9, 0, 0.4, M.stone);
      box(f, u - 0.55, u + 0.55, PARAPET + 0.5, PARAPET + 0.75, -0.1, 0.42, M.stone);
      rbox(f, u, 3.6, 0.45, 0.22, 0.4, 0.2, M.lamp);
      cyl(f, U(sv + (sv > 45 ? -0.65 : 0.65)), 0, 0.14, 0.07, PARAPET - 0.8, M.frame);
    });
    starts.forEach((s0, i) => {
      const mid = U(s0 + (i === 0 ? 6.4 : 5.75)), hw = i === 0 ? 3.9 : 4.5;
      for (let k = 0, x = mid - hw; x < mid + hw - 0.01; x += hw / 6, k++) {
        const m = box(f, x, x + hw / 6, 4.25, 4.33, 0, 1.5, k % 2 ? M.white : (i % 2 ? M.green : M.red));
        m.rotation.set(0.22, f.yaw, 0, 'YXZ');
        box(f, x, x + hw / 6, 3.88, 4.13, 1.46, 1.49, k % 2 ? M.white : (i % 2 ? M.green : M.red));
      }
      sign(f, mid, 5.3, 0.04, names[i], hw * 1.5, 1, i === 3 ? '#7d231c' : '#23303a');
    });

    // END wall (brick) with entrance
    const end = R ? Frame.between(B, Cc) : Frame.between(Cc, B);
    wallRun(end, {
      h: 13.4, mat: M.brick,
      openings: [
        { u0: 9.5, u1: 12.5, y0: 0, y1: 3.2 },
        ...[2, 7, 13, 18].map(u => ({ u0: u, u1: u + 2.2, y0: 6.4, y1: 8.9, type: 'window' })),
        ...[2, 17].map(u => ({ u0: u, u1: u + 3, y0: 0.6, y1: 3.6, type: 'window' }))
      ]
    });
    slideDoor(end, 9.5, 12.5, G, 3.05, -0.45);
    box(end, 8.8, 13.2, 3.6, 3.85, 0, 2, M.frame);
    sign(end, 11, 10.3, 0.05, name, 9, 1.4, '#efe6d2', '#5a2a1d');

    // BACK wall with service door
    const back = R ? Frame.between(Cc, E) : Frame.between(E, Cc);
    const BU = sv => R ? WL - sv : sv - WD * Math.tan(ANG);
    const du = BU(17);
    wallRun(back, {
      h: PARAPET, mat: M.tan,
      openings: [
        { u0: du - 0.7, u1: du + 0.7, y0: 0, y1: 2.55 },
        ...[5, 13, 21, 29].map(u => ({ u0: u, u1: u + 2.4, y0: 7, y1: 8.8, type: 'window' }))
      ]
    });
    swingDoor(back, du - 0.6, du + 0.6, G, 2.3, -0.17, M.frame, 'Service door');
    box(back, du - 0.7, du - 0.6, G, 2.55, -0.3, 0, M.frame);
    box(back, du + 0.6, du + 0.7, G, 2.55, -0.3, 0, M.frame);
    box(back, du - 1.2, du + 1.2, 2.9, 3.05, 0, 1.1, M.steel);
    // loading dock, roll-up doors, dumpsters, meters, pipes
    for (const u of [du + 5, du + 10].map(v => Math.min(v, back.len - 3))) {
      box(back, u - 1.8, u + 1.8, 0, 3.6, 0, 0.06, M.hvac);
      for (let y = 0.3; y < 3.5; y += 0.3) box(back, u - 1.8, u + 1.8, y, y + 0.03, 0.06, 0.09, M.frame);
      for (const a of [-2.1, 1.9]) block(back, u + a, u + a + 0.2, 0, 1, 0.3, 0.5, M.yellow);
    }
    for (const u of [8, 11.5]) {
      block(back, u - 1.3, u + 1.3, 0.25, 1.6, 1.6, 3.1, M.green);
      box(back, u - 1.35, u + 1.35, 1.6, 1.72, 1.55, 3.15, M.black);
      for (const a of [-1.1, 1.1]) for (const w of [1.8, 2.9]) cyl(back, u + a, 0, w, 0.12, 0.25, M.rubber);
    }
    for (let i = 0; i < 4; i++) {
      rbox(back, 2 + i * 0.7, 1, 0.14, 0.5, 0.7, 0.25, M.hvac);
      cyl(back, 2 + i * 0.7, 1.7, 0.1, 0.04, 9.5, M.steel);
    }
    barrel(back, 14.5, 0, 1); crate(back, 15.5, 0, 1.2); cone(back, du + 2, 0, 3); bin(back, du - 2, 0, 0.8);

    // ── interior ──
    const P = (sv, y0, y1, v0, v1) => { const u = U(sv); block(f, u - 0.08, u + 0.08, y0, y1, -v1, -v0, M.paint); };
    const types = R
      ? [[['fashion', 'tech', 'books', 'market'], ['cafe', 'fashion', 'storage']], [['books', 'fashion', 'tech', 'cafe'], ['tech', 'books', 'roofStair']]]
      : [[['market', 'cafe', 'fashion', 'fashion'], ['books', 'tech', 'storage']], [['fashion', 'books', 'cafe', 'tech'], ['cafe', 'security', 'fashion']]];

    [G, L2].forEach((y, floor) => {
      const ceil = floor ? ROOF - 0.3 : L2 - 0.3;
      // partitions
      [2.5, 11.5, 23, 34.5].forEach(sv => P(sv, y, ceil, 0.38, 8));
      [6.8, 11.5, 23, 34.5].forEach(sv => P(sv, y, ceil, 14, WD - 0.38));

      for (const front of [true, false]) {
        const b = front ? [2.5, 11.5, 23, 34.5, 45.62] : [11.5, 23, 34.5, 45.62];
        for (let i = 0; i < b.length - 1; i++) {
          const mid = (b[i] + b[i + 1]) / 2, hw = (b[i + 1] - b[i]) / 2 - 0.1;
          const shop = f.child(U(mid), front ? -4.18 : -17.82, front ? Math.PI : 0);
          const type = types[floor][front ? 0 : 1][i];
          const solidFront = !front && ['storage', 'security', 'roofStair'].includes(type);
          // storefront on the concourse (local w = +3.82)
          for (const [p, q] of [[-hw, -1.5], [1.5, hw]]) {
            if (solidFront) block(shop, p, q, y, ceil, 3.74, 3.9, M.paint);
            else {
              box(shop, p, q, y + 0.35, y + 3.4, 3.8, 3.84, M.glass);
              solid(shop, p, q, y, y + 3.4, 3.76, 3.88);
              box(shop, p, q, y, y + 0.35, 3.74, 3.9, M.stone);
              for (let x = p; x <= q; x += (q - p) / 3 - 0.001) box(shop, x - 0.03, x + 0.03, y, y + 3.4, 3.76, 3.88, M.frame);
            }
          }
          block(shop, -hw, hw, y + 3.4, ceil, 3.74, 3.9, M.paint);
          if (solidFront) swingDoor(shop, -0.7, 0.7, y, 2.4, 3.82, M.frame, type);
          if (solidFront) for (const [p, q] of [[-1.5, -0.7], [0.7, 1.5]]) block(shop, p, q, y, y + 3.4, 3.74, 3.9, M.paint);
          if (solidFront) block(shop, -0.7, 0.7, y + 2.5, y + 3.4, 3.74, 3.9, M.paint);
          const label = { storage: 'STAFF ONLY', security: 'SECURITY CONTROL', roofStair: 'ROOF ACCESS' }[type]
            ?? { fashion: 'FASHION', tech: 'TECH LAB', books: 'BOOKS', cafe: 'CAFÉ', market: 'FRESH MARKET' }[type];
          sign(shop, 0, y + 3.9, 3.92, label, Math.min(4.5, hw * 1.4), 0.6);
          if (furnish[type]) furnish[type](shop, y, hw, front);
          if (type === 'fashion' || type === 'market') slab([[-hw, -3.6], [hw, -3.6], [hw, 3.6], [-hw, 3.6]].map(([a, w]) => shop.pt(a, w)), y + 0.008, 0.008, M.wood, false);
          if (type === 'security' || type === 'books') slab([[-hw, -3.6], [hw, -3.6], [hw, 3.6], [-hw, 3.6]].map(([a, w]) => shop.pt(a, w)), y + 0.008, 0.008, M.carpet, false);
        }
      }

      // restrooms (back, first bay)
      const rr = f.child(U(9.15), -17.82), hw = 2.25;
      for (const [p, q] of [[-hw, -0.55], [0.55, hw]]) block(rr, p, q, y, ceil, 3.74, 3.9, M.paint);
      block(rr, -0.55, 0.55, y + 2.4, ceil, 3.74, 3.9, M.paint);
      swingDoor(rr, -0.55, 0.55, y, 2.3, 3.82, M.wood, 'Restroom');
      sign(rr, 0, y + 2.8, 3.92, 'RESTROOMS', 1.8, 0.4, '#1f4e79', '#ffffff');
      for (const u of [-1.4, 0, 1.4]) {
        rbox(rr, u, y, -3, 0.45, 0.45, 0.65, M.white, 0.15);
        rbox(rr, u, y + 0.45, -3.4, 0.5, 0.45, 0.2, M.white);
        solid(rr, u - 0.25, u + 0.25, y, y + 0.9, -3.5, -2.7);
      }
      for (const u of [-0.7, 0.7]) block(rr, u - 0.03, u + 0.03, y + 0.15, y + 2.1, -3.7, -2, M.blue);
      block(rr, -hw + 0.1, -hw + 0.7, y, y + 0.9, -0.5, 2, M.stone);
      box(rr, -hw + 0.05, -hw + 0.08, y + 1.15, y + 2.2, -0.4, 1.9, M.steel);

      // concourse furniture + ceiling panels
      for (const sv of [13, 25, 37]) {
        const bn = f.child(U(sv), -11);
        block(bn, -1, 1, y + 0.4, y + 0.5, -0.3, 0.3, M.wood);
        for (const a of [-0.8, 0.7]) box(bn, a, a + 0.1, y, y + 0.4, -0.25, 0.25, M.frame);
        plant(bn, 1.8, y, 0); bin(bn, -1.6, y, 0);
      }
      for (let sv = 8; sv < 45; sv += 5) for (const v of [4, 11, 18]) {
        box(f, U(sv) - 0.8, U(sv) + 0.8, ceil - 0.07, ceil - 0.02, -v - 0.3, -v + 0.3, M.panel);
      }
      for (const sv of [14, 34]) {
        const [x, z] = f.pt(U(sv), -11);
        const l = new THREE.PointLight(0xfff1dc, 40, 24, 1.8); l.position.set(x, ceil - 0.6, z);
        interiorLights.add(l); lamps.push({ light: l, day: 30, night: 55 });
      }
      extinguisher(f, U(22.6), y, -13.6); extinguisher(f, U(34.9), y, -8.4);
    });

    // ── rooftop ──
    for (const [sv, v, w, d] of [[9, 6, 3.6, 2.4], [18, 15, 4.5, 3], [27, 6, 3, 3], [31, 16, 3.6, 2.4], [40, 7, 5, 3.2]]) {
      const u = U(sv);
      block(f, u - w / 2 - 0.2, u + w / 2 + 0.2, ROOF, ROOF + 0.2, -v - d / 2 - 0.2, -v + d / 2 + 0.2, M.concrete);
      rbox(f, u, ROOF + 0.2, -v, w, 1.4, d, M.hvac, 0.1);
      solid(f, u - w / 2, u + w / 2, ROOF, ROOF + 1.6, -v - d / 2, -v + d / 2);
      for (let y = 0.4; y < 1.3; y += 0.14) box(f, u - w / 2 + 0.2, u + w / 2 - 0.2, ROOF + y, ROOF + y + 0.05, -v + d / 2, -v + d / 2 + 0.05, M.frame);
      for (const a of [-w / 4, w / 4]) {
        cyl(f, u + a, ROOF + 1.6, -v, 0.6, 0.18, M.frame);
        const [x, z] = f.pt(u + a, -v), fan = new THREE.Group();
        fan.position.set(x, ROOF + 1.82, z); dynamicG.add(fan);
        for (let k = 0; k < 2; k++) box(I, -0.5, 0.5, -0.01, 0.01, -0.08, 0.08, M.black, fan).rotation.y = k * Math.PI / 2;
        fans.push(fan);
      }
    }
    for (let sv = 10; sv < 33; sv += 1.5) box(f, U(sv) - 0.7, U(sv) + 0.7, ROOF + 0.45, ROOF + 0.9, -10.8, -10.2, M.hvac);
    for (let sv = 11; sv < 33; sv += 4) box(f, U(sv) - 0.08, U(sv) + 0.08, ROOF, ROOF + 0.45, -10.7, -10.3, M.frame);
    for (const sv of [6, 14, 22, 33]) { cyl(f, U(sv), ROOF, -12.5, 0.15, 0.7, M.steel); cyl(f, U(sv), ROOF + 0.7, -12.5, 0.32, 0.18, M.steel, staticG, 0.05); }

    if (R) { // stairwell from level 2 to roof + headhouse
      stair(f.child(0, 0, Math.PI / 2), 19.4, 21.4, 35.5, 44.5, L2, ROOF);
      const H = ROOF + 2.7;
      block(f, 38.8, 39, ROOF, H, -21.75, -18.8, M.cream);
      block(f, 45.6, 45.8, ROOF, H, -21.75, -18.8, M.cream);
      block(f, 39, 45.6, ROOF, H, -21.75, -21.6, M.cream);
      block(f, 39, 44.3, ROOF, H, -18.95, -18.8, M.cream);
      block(f, 45.5, 45.6, ROOF, H, -18.95, -18.8, M.cream);
      block(f, 44.3, 45.5, ROOF + 2.4, H, -18.95, -18.8, M.cream);
      box(f, 38.7, 45.9, H, H + 0.15, -21.85, -18.7, M.roof);
      swingDoor(f, 44.3, 45.5, ROOF, 2.4, -18.87, M.frame, 'Roof door');
      railing(f.child(39, -19.3, -Math.PI / 2), 0, 2.2, ROOF);
    } else { // water tank + skylight on left wing
      for (const a of [-1.4, 1.4]) for (const b of [-1.4, 1.4]) block(f, U(36) + a - 0.1, U(36) + a + 0.1, ROOF, ROOF + 2, -17 + b - 0.1, -17 + b + 0.1, M.frame);
      cyl(f, U(36), ROOF + 2, -17, 2.1, 2.8, M.steel); cyl(f, U(36), ROOF + 4.8, -17, 2.25, 0.7, M.frame, staticG, 0.15);
      for (let sv = 7; sv < 23; sv += 2) {
        box(f, U(sv) - 0.95, U(sv) + 0.95, ROOF + 0.5, ROOF + 0.56, -14.5, -13, M.skylight);
        box(f, U(sv) - 1, U(sv) - 0.92, ROOF, ROOF + 0.62, -14.55, -12.95, M.frame);
      }
    }
    // beacon + site details along the frontage
    const [bx, bz] = f.pt(U(45), -2);
    cyl(f, U(45), ROOF, -2, 0.06, 3.4, M.steel);
    beacons.push(mesh(new THREE.SphereGeometry(0.18, 12, 8), M.beacon, bx, ROOF + 3.5, bz, 0, dynamicG));
    for (let sv = 5; sv < 46; sv += 7) tree(f, U(sv), 5.2, 0.9);
    for (const sv of [9, 26]) { cone(f, U(sv), 0, 2.6); bin(f, U(sv + 3), 0, 1.2); }
  }

  // ───────────── central atrium ─────────────
  function buildHub() {
    slab(rect(-HW, HW, HUB_BACK, FRONT), G, G, M.tile);
    slab(rect(-HW, HW, HUB_BACK, -6), L2, 0.3, M.tile);
    for (const k of [-1, 1]) slab(rect(Math.min(k * 9.5, k * HW), Math.max(k * 9.5, k * HW), -6, FRONT - 0.4), L2, 0.3, M.tile);

    const front = Frame.between([-HW, FRONT], [HW, FRONT]);
    // curtain wall: grid of glass with door voids
    const doorsAt = [[7.5, 11.5], [14.5, 18.5]];
    const cuts = [1.4, 3.4, 5.4, 7.5, 9.5, 11.5, 13, 14.5, 16.5, 18.5, 20.6, 22.6, 24.6];
    const rows = [G, 3.4, L2, 8, 10.5, 12.5, EAVE];
    for (let i = 0; i < cuts.length - 1; i++) for (let j = 0; j < rows.length - 1; j++) {
      const a = cuts[i], b = cuts[i + 1], y0 = rows[j], y1 = rows[j + 1];
      if (j === 0 && doorsAt.some(([p, q]) => a >= p && b <= q)) continue;
      box(front, a, b, y0, y1, -0.19, -0.165, M.glass);
      solid(front, a, b, y0, y1, -0.25, -0.1);
    }
    cuts.forEach(u => {
      const inDoor = doorsAt.some(([p, q]) => u > p && u < q);
      box(front, u - 0.06, u + 0.06, inDoor ? 3.4 : 0, EAVE, -0.28, 0.02, M.frame);
    });
    rows.slice(1).forEach(y => box(front, 1.4, 24.6, y - 0.07, y + 0.07, -0.27, 0, M.frame));
    doorsAt.forEach(([a, b]) => {
      slideDoor(front, a, b, G, 3.05, -0.45, 'Main entrance');
      box(front, a, b, G + 3.05, 3.4, -0.2, -0.16, M.glass);
    });
    for (const u of [0, 24.6]) {
      block(front, u, u + 1.4, 0, EAVE + 0.6, -0.5, 0.5, M.tan);
      box(front, u - 0.15, u + 1.55, 0, 1.2, -0.6, 0.65, M.stone);
      box(front, u - 0.15, u + 1.55, EAVE + 0.6, EAVE + 1, -0.6, 0.65, M.stone);
      rbox(front, u + 0.7, 4.2, 0.65, 0.35, 0.7, 0.25, M.lamp);
    }
    // gable glazing
    const tri = new THREE.Shape([new THREE.Vector2(-HW, 0), new THREE.Vector2(HW, 0), new THREE.Vector2(0, RIDGE - EAVE)]);
    mesh(new THREE.ShapeGeometry(tri), M.skylight, 0, EAVE, FRONT - 0.18);
    mesh(new THREE.ExtrudeGeometry(tri, { depth: 0.35, bevelEnabled: false }), M.tan, 0, EAVE, HUB_BACK);
    for (let x = -10; x <= 10; x += 2.5) {
      const h = (RIDGE - EAVE) * (1 - Math.abs(x) / HW);
      box(I, x - 0.06, x + 0.06, EAVE, EAVE + h, FRONT - 0.26, FRONT - 0.08, M.frame);
    }
    // pitched skylight roof
    const rise = RIDGE - EAVE, len = Math.hypot(HW, rise), pitch = Math.atan2(rise, HW);
    for (const k of [-1, 1]) {
      const g = mesh(boxGeo(len, 0.04, 30), M.skylight, k * HW / 2, EAVE + rise / 2, 0);
      g.rotation.z = -k * pitch;
      for (let z = HUB_BACK; z <= FRONT; z += 2.5) {
        const r = mesh(boxGeo(len + 0.2, 0.22, 0.12), M.frame, k * HW / 2, EAVE + rise / 2, z);
        r.rotation.z = -k * pitch;
      }
      for (const t of [0.02, 0.5]) box(I, k * HW * (1 - t) - 0.1, k * HW * (1 - t) + 0.1, EAVE + rise * t - 0.1, EAVE + rise * t + 0.1, HUB_BACK, FRONT, M.frame);
    }
    box(I, -0.2, 0.2, RIDGE - 0.1, RIDGE + 0.25, HUB_BACK, FRONT + 0.2, M.steel);

    // side and back walls
    const jz = FRONT - depthX;
    for (const k of [-1, 1]) {
      const junction = k > 0 ? Frame.between([HW, FRONT], [HW, jz]) : Frame.between([-HW, jz], [-HW, FRONT]);
      wallRun(junction, {
        h: EAVE, linerTop: EAVE,
        openings: [{ u0: 0, u1: junction.len, y0: 0, y1: ROOF },
          ...[2, 7, 12, 17].map(u => ({ u0: u, u1: u + 3.5, y0: 11.7, y1: 13.1, type: 'window' }))],
        trim: false
      });
      const rear = k > 0 ? Frame.between([HW, jz], [HW, HUB_BACK]) : Frame.between([-HW, HUB_BACK], [-HW, jz]);
      wallRun(rear, { h: EAVE, linerTop: EAVE });
    }
    const back = Frame.between([HW, HUB_BACK], [-HW, HUB_BACK]);
    wallRun(back, {
      h: EAVE, mat: M.tan, linerTop: EAVE,
      openings: [{ u0: 12, u1: 14, y0: 0, y1: 2.6 },
        ...[3, 10.5, 18].map(u => ({ u0: u, u1: u + 5, y0: 7, y1: 11, type: 'window' }))]
    });
    swingDoor(back, 12, 13, G, 2.45, -0.17, M.frame, 'Rear exit');
    block(back, 13, 14, 0, 2.6, -0.25, -0.1, M.frame);

    // stairs, railings
    for (const [a, b] of [[-8.1, -5.6], [5.6, 8.1]]) stair(I, a, b, 6, -6, G, L2);
    const edge = new Frame(0, -6);
    for (const [a, b] of [[-9.5, -8.22], [-5.48, 5.48], [8.22, 9.5]]) railing(edge, a, b, L2);
    for (const x of [-9.5, 9.5]) railing(new Frame(x, FRONT - 0.5, Math.PI / 2), 0, FRONT + 5.5, L2);
    // columns
    for (const x of [-9.7, 9.7]) for (const z of [-6.2, 2, 9]) {
      cyl(I, x, G, z, 0.3, L2 - 0.45, M.stone); solid(I, x - 0.3, x + 0.3, G, L2 - 0.3, z - 0.3, z + 0.3);
      cyl(I, x, G, z, 0.42, 0.3, M.frame);
    }
    // info desk, directory, café seating, planting
    block(I, -2, 2, G, 1.2, -1, 0.4, M.wood); box(I, -2.15, 2.15, 1.2, 1.28, -1.1, 0.5, M.stone);
    screen(I, -0.8, 1.28, -0.3); screen(I, 0.8, 1.28, -0.3);
    sign(I, 0, 0.75, 0.43, 'INFORMATION', 3, 0.55, '#1f4e79', '#ffffff');
    chair(I, -0.8, G, -1.8, M.black);
    block(I, -0.8, 0.8, G, 2.6, 7.8, 8, M.frame); sign(I, 0, 1.7, 8.02, 'MALL DIRECTORY', 1.4, 1.6);
    for (const x of [-3, 3]) for (const z of [-11, -8.5]) { table(I, x, G, z, 0.9, 0.9); chair(I, x - 0.8, G, z); chair(I, x + 0.8, G, z); }
    for (const x of [-11, 11]) for (const z of [-12, 12]) plant(I, x, G, z, 1.3);
    for (const x of [-3.5, 3.5]) plant(I, x, G, 4, 1.4);
    sign(I, 0, 8.5, HUB_BACK + 0.42, 'FOOD · FASHION · FUN', 12, 1.4);
    [[-1.5, 5, 0x7cc], [2, 10, 0], [-4, 11, 1]].forEach(([x, z], i) => person(I, x, G, z, goods[i]));
    // hanging pendants + lights
    for (const [x, z] of [[-3, 8], [3, 2], [-3, -4], [0, 11]]) {
      cyl(I, x, 10, z, 0.015, 6.5, M.black); cyl(I, x, 9.6, z, 0.55, 0.4, M.frame, staticG, 0.15);
      const [px, pz] = I.pt(x, z);
      mesh(new THREE.SphereGeometry(0.28, 16, 10), M.lamp, px, 9.6, pz);
    }
    for (const [y, z] of [[9, 5], [4.6, -10], [10, -9]]) {
      const l = new THREE.PointLight(0xffe7c2, 80, 30, 1.8); l.position.set(0, y, z);
      interiorLights.add(l); lamps.push({ light: l, day: 30, night: 90 });
    }
    // entrance canopy on round columns + main sign
    box(I, -9.5, 9.5, 3.9, 4.25, FRONT, FRONT + 3.6, M.frame);
    box(I, -9.3, 9.3, 4.25, 4.32, FRONT + 0.1, FRONT + 3.4, M.hvac);
    for (let x = -8; x <= 8; x += 3.2) box(I, x - 0.3, x + 0.3, 3.87, 3.9, FRONT + 1.6, FRONT + 2.2, M.lamp);
    for (const x of [-9, -3.2, 3.2, 9]) { cyl(I, x, 0, FRONT + 3.2, 0.18, 3.9, M.steel); solid(I, x - 0.18, x + 0.18, 0, 3.9, FRONT + 3.02, FRONT + 3.38); }
    sign(I, 0, 4.95, FRONT + 3.55, name, 12, 1.25, '#efe6d2', '#24333f');
  }

  // ───────────── site ─────────────
  function tree(f, u, w, k = 1) {
    cyl(f, u, 0, w, 0.18 * k, 2.6 * k, M.wood, staticG, 0.1 * k, 8);
    const [x, z] = f.pt(u, w);
    [[0, 3.4, 0, 1.3], [0.7, 3, 0.3, 0.9], [-0.7, 3.1, -0.2, 0.95], [0.1, 4.3, -0.3, 0.85], [-0.2, 3, 0.7, 0.8]]
      .forEach(([a, b, d, r]) => mesh(new THREE.IcosahedronGeometry(r * k, 2), M.leaf, x + a * k, b * k, z + d * k, x + a));
    cyl(f, u, 0, w, 0.9 * k, 0.12, M.stone);
    solid(f, u - 0.2, u + 0.2, 0, 3, w - 0.2, w + 0.2);
  }
  function car(x, z, yaw, mat) {
    const f = new Frame(x, z, yaw);
    rbox(f, 0, 0.35, 0, 1.85, 0.65, 4.4, mat, 0.25);
    rbox(f, 0, 0.92, -0.25, 1.68, 0.62, 2.3, mat, 0.28);
    box(f, -0.855, 0.855, 1.08, 1.4, -1.15, 0.65, M.black);
    box(f, -0.7, 0.7, 1.08, 1.4, -1.42, 0.92, M.black);
    for (const a of [-0.88, 0.88]) for (const b of [-1.45, 1.45]) {
      const [px, pz] = f.pt(a, b);
      const t = mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.26, 16), M.rubber, px, 0.36, pz);
      t.rotation.set(0, yaw, Math.PI / 2, 'YXZ');
      const h = mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.28, 10), M.steel, px, 0.36, pz);
      h.rotation.copy(t.rotation);
    }
    for (const a of [-0.62, 0.62]) {
      box(f, a - 0.2, a + 0.2, 0.68, 0.82, 2.17, 2.22, M.white);
      box(f, a - 0.2, a + 0.2, 0.7, 0.84, -2.22, -2.17, M.red);
    }
    solid(f, -0.95, 0.95, 0, 1.55, -2.2, 2.2);
  }
  function lampPost(x, z) {
    const f = new Frame(x, z);
    cyl(f, 0, 0, 0, 0.22, 0.5, M.concrete); cyl(f, 0, 0.5, 0, 0.09, 5.5, M.frame, staticG, 0.06);
    box(f, -0.8, 0.8, 5.9, 5.98, -0.06, 0.06, M.frame);
    for (const a of [-0.8, 0.8]) rbox(f, a, 5.65, 0, 0.45, 0.25, 0.35, M.lamp);
    solid(f, -0.22, 0.22, 0, 6, -0.22, 0.22);
  }
  function buildSite() {
    slab(rect(-82, 82, -52, 76), 0, 0.2, M.asphalt);
    // curved plaza
    const plaza = [[-20, FRONT]];
    for (let i = 0; i <= 24; i++) {
      const a = Math.PI * i / 24;
      plaza.push([-Math.cos(a) * 27, FRONT + 4 + Math.sin(a) * 19]);
    }
    plaza.push([20, FRONT]);
    slab(plaza, 0.03, 0.03, M.pavers);
    // sidewalks and lawns around the building
    for (const k of [-1, 1]) {
      const f = k > 0 ? Frame.between([HW, FRONT], [HW + WL * c, FRONT - WL * s]) : Frame.between([-HW - WL * c, FRONT - WL * s], [-HW, FRONT]);
      slab([[0, 0], [WL, 0], [WL, 7], [0, 7]].map(([u, w]) => f.pt(u, w)), 0.05, 0.05, M.pavers);
    }
    // fountain
    const fz = FRONT + 14;
    const ring = (r, h, mat, y = 0) => mesh(new THREE.LatheGeometry(
      [[r - 0.3, 0], [r + 0.2, 0], [r + 0.2, h], [r + 0.3, h + 0.12], [r - 0.35, h + 0.12], [r - 0.3, h], [r - 0.3, 0]]
        .map(p => new THREE.Vector2(...p)), 48), mat, 0, y, fz);
    ring(4, 0.45, M.stone);
    const water = mesh(new THREE.CircleGeometry(3.75, 48), M.water, 0, 0.38, fz, 0, dynamicG);
    water.rotation.x = -Math.PI / 2; water.castShadow = false;
    cyl(I, 0, 0, fz, 0.6, 1.3, M.stone); cyl(I, 0, 1.3, fz, 0.5, 0.3, M.stone, staticG, 1.4);
    cyl(I, 0, 1.6, fz, 0.15, 0.9, M.stone);
    for (let i = 0; i < 16; i++) for (let j = 0; j < 8; j++) {
      const a = i / 16 * Math.PI * 2, t = j / 8, r = 0.2 + t * 2.4;
      mesh(new THREE.SphereGeometry(0.055, 6, 4), M.water, Math.cos(a) * r, 2.5 + t * 1.2 - t * t * 3.2, fz + Math.sin(a) * r);
    }
    solid(I, -3, 3, 0, 0.6, fz - 4.2, fz + 4.2); solid(I, -4.2, 4.2, 0, 0.6, fz - 3, fz + 3);
    // planters, benches, shoppers, props
    for (const [x, z] of [[-11, 24], [11, 24], [-18, 22], [18, 22], [-8, 33], [8, 33]]) {
      const f = new Frame(x, z);
      block(f, -1.6, 1.6, 0, 0.5, -1.6, 1.6, M.stone);
      box(f, -1.4, 1.4, 0.5, 0.56, -1.4, 1.4, M.grass);
      tree(f, 0, 0, 1);
    }
    for (const [x, z, yaw] of [[-6.5, fz, Math.PI / 2], [6.5, fz, -Math.PI / 2], [-14, 28, 2.4], [14, 28, -2.4]]) {
      const f = new Frame(x, z, yaw);
      for (let i = 0; i < 4; i++) box(f, -1.1, 1.1, 0.45, 0.5, -0.3 + i * 0.16, -0.17 + i * 0.16, M.wood);
      for (let i = 0; i < 3; i++) box(f, -1.1, 1.1, 0.62 + i * 0.14, 0.73 + i * 0.14, -0.38, -0.33, M.wood);
      for (const a of [-1, 0.92]) box(f, a, a + 0.08, 0, 0.9, -0.38, 0.28, M.frame);
      solid(f, -1.1, 1.1, 0, 0.9, -0.4, 0.3);
    }
    [[-5, 21], [-4.2, 21.4], [7, 27], [13, 19], [-16, 26], [3, 35], [-2, 22]].forEach(([x, z], i) => person(I, x, 0, z, goods[i % 7]));
    bag(I, 6.6, 0, 27.3, M.orange); bin(I, -10, 0, 19); bin(I, 10, 0, 19); cone(I, -12, 0, 34); cone(I, 12, 0, 34);
    // parking: stripes, cars, islands
    const paints = [M.white, M.black, M.red, M.blue, M.steel, M.frame];
    let n = 0;
    const row = (x0, x1, z, yaw) => {
      for (let x = x0; x < x1; x += 2.8) {
        box(I, x - 0.06, x + 0.06, 0, 0.012, z - 2.5, z + 2.5, M.line);
        if ((n++ * 7) % 11 < 8) car(x + 1.4, z, yaw, paints[n % paints.length]);
      }
      box(I, x0, x1, 0, 0.012, z - 0.05, z + 0.05, M.line);
    };
    for (const z of [42, 55]) { row(-74, -35, z, 0); row(35, 74, z, Math.PI); }
    row(-25, 25, 45, 0); row(-25, 25, 57, Math.PI);
    for (const x of [-77, -31, 31, 77]) for (const z of [42, 55]) {
      const f = new Frame(x, z);
      block(f, -1.2, 1.2, 0, 0.18, -3, 3, M.concrete); box(f, -1, 1, 0.18, 0.21, -2.8, 2.8, M.grass); tree(f, 0, 0, 0.8);
    }
    for (const x of [-55, -30, 30, 55]) for (const z of [36, 49]) lampPost(x, z);
    for (const x of [-10, 10]) lampPost(x, 31);
    // street, curbs, markings, street trees
    for (let x = -80; x < 80; x += 6) box(I, x, x + 3, 0, 0.012, 68.9, 69.1, M.yellow);
    for (const z of [63, 74.5]) {
      box(I, -82, 82, 0, 0.18, z, z + 0.5, M.concrete);
    }
    box(I, -82, 82, 0, 0.04, 60, 63, M.grass);
    for (let x = -76; x <= 76; x += 9.5) tree(I, x, 61.5, 0.85);
    // exterior lights
    for (const [x, y, z] of [[0, 3.5, FRONT + 2.5], [-30, 6, 42], [30, 6, 42], [0, 6, 35], [-45, 6, 12], [45, 6, 12]]) {
      const l = new THREE.PointLight(0xffd9a0, 0, 35, 1.6); l.position.set(x, y, z);
      exteriorLights.add(l); lamps.push({ light: l, day: 0, night: 110 });
    }
  }

  buildHub();
  buildWing(1);
  buildWing(-1);
  if (site) buildSite();

  // ───────────── batch static meshes by material ─────────────
  function batch() {
    const groups = new Map();
    staticG.updateMatrixWorld(true);
    staticG.children.forEach(m => {
      const key = m.material.uuid + m.castShadow;
      if (!groups.has(key)) groups.set(key, { mat: m.material, cast: m.castShadow, list: [] });
      const geo = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
      geo.applyMatrix4(m.matrix); geo.clearGroups();
      groups.get(key).list.push(geo);
      m.geometry.dispose();
    });
    staticG.clear();
    groups.forEach(({ mat, cast, list }) => {
      const merged = new THREE.Mesh(mergeGeometries(list, false), mat);
      merged.castShadow = cast; merged.receiveShadow = true;
      staticG.add(merged);
      list.forEach(g => g.dispose());
    });
  }
  batch();

  root.position.copy(position); root.rotation.y = rotationY;
  scene.add(root);

  // ───────────── world-space colliders ─────────────
  const colliders = obbs.map(() => new THREE.Box3());
  const wallBoxes = colliders.filter((_, i) => !obbs[i].door);
  const corner = new THREE.Vector3();
  function computeBox(i) {
    const o = obbs[i], b = colliders[i].makeEmpty(), cs = Math.cos(o.yaw), sn = Math.sin(o.yaw);
    for (const a of [-0.5, 0.5]) for (const d of [-0.5, 0.5]) for (const y of [o.y0, o.y1]) {
      corner.set(o.x + a * o.w * cs + d * o.d * sn, y, o.z - a * o.w * sn + d * o.d * cs);
      b.expandByPoint(corner.applyMatrix4(root.matrixWorld));
    }
  }
  /** Call after moving the root */
  function refreshColliders() {
    root.updateMatrixWorld(true);
    obbs.forEach((_, i) => computeBox(i));
    doors.forEach(g => { if (g.userData.door.t > 0.5) g.userData.door.ids.forEach(i => colliders[i].makeEmpty()); });
  }
  refreshColliders();

  // ───────────── runtime ─────────────
  const ray = new THREE.Raycaster(), hitPt = new THREE.Vector3();
  function interact(camera, maxDist = 4) {
    ray.setFromCamera(new THREE.Vector2(0, 0), camera); ray.far = maxDist;
    const hit = ray.intersectObjects(doorHits, false)[0];
    if (!hit) return null;
    const blocked = wallBoxes.some(b => ray.ray.intersectBox(b, hitPt) && hitPt.distanceTo(ray.ray.origin) < hit.distance - 0.4);
    if (blocked) return null;
    const group = hit.object.userData.doorGroup, d = group.userData.door;
    if (d.target) { // never close a door on the player
      const p = camera.getWorldPosition(new THREE.Vector3());
      const inWay = d.ids.some(i => { computeBox(i); const r = colliders[i].clone().expandByScalar(0.45); colliders[i].makeEmpty(); return r.containsPoint(p); });
      if (inWay) return null;
    }
    group.userData.toggle();
    return group;
  }
  let time = 0;
  function update(dt) {
    time += dt;
    doors.forEach(g => {
      const d = g.userData.door;
      if (d.t === d.target) return;
      const was = d.t;
      d.t = THREE.MathUtils.clamp(d.t + Math.sign(d.target - d.t) * dt * 1.8, 0, 1);
      d.apply(d.t * d.t * (3 - 2 * d.t));
      if (was <= 0.5 && d.t > 0.5) d.ids.forEach(i => colliders[i].makeEmpty());
      if (was > 0.5 && d.t <= 0.5) d.ids.forEach(computeBox);
    });
    fans.forEach((fan, i) => { fan.rotation.y += dt * (6 + i % 3); });
    const blink = Math.sin(time * 4) > 0.6;
    M.beacon.emissiveIntensity = blink ? 3 : 0.1;
    if (M.water.normalMap) M.water.normalMap.offset.x += dt * 0.05;
  }
  /** hour 0..24 */
  function setTimeOfDay(hour) {
    const day = THREE.MathUtils.clamp(Math.sin((hour - 6) / 12 * Math.PI) * 3, 0, 1), night = 1 - day;
    lamps.forEach(l => { l.light.intensity = THREE.MathUtils.lerp(l.day, l.night, night); });
    glows.forEach(g => { g.mat.emissiveIntensity = THREE.MathUtils.lerp(g.day, g.night, night); });
    M.lamp.emissiveIntensity = 0.15 + night * 2.2;
    M.panel.emissiveIntensity = 0.7 + night * 0.8;
  }
  setTimeOfDay(14);

  return {
    group: root, colliders, walkables, doors, pickables,
    lights: { interior: interiorLights, exterior: exteriorLights },
    update, interact, setTimeOfDay, refreshColliders
  };
}