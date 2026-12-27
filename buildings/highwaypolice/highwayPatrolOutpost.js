// highwayPatrolOutpost.js  (Three.js r160+, ES modules)
// Origin (0,0,0) = center of the building footprint at ground level.
// +Z = front (faces the road), -X = the gable end seen on the left of the reference. Units = meters.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/* ───────────────────────── Procedural PBR textures ───────────────────────── */
function rng(seed) {
  return () => (seed = (seed * 16807) % 2147483647) / 2147483647;
}
const gray = v => `rgb(${v|0},${v|0},${v|0})`;
function canvas(w, h = w) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; return c;
}
function speckle(ctx, S, n, rnd, lo, hi, alpha, max = 3) {
  for (let i = 0; i < n; i++) {
    ctx.fillStyle = `rgba(${[0,0,0].fill(lo + rnd() * (hi - lo) | 0)},${alpha})`;
    ctx.fillRect(rnd() * S, rnd() * S, 1 + rnd() * max, 1 + rnd() * max);
  }
}
function normalFromHeight(src, strength) {
  const S = src.width, h = src.getContext('2d').getImageData(0, 0, S, S).data;
  const out = canvas(S), ctx = out.getContext('2d'), img = ctx.createImageData(S, S);
  const at = (x, y) => h[(((y + S) % S) * S + ((x + S) % S)) * 4] / 255;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const nx = -(at(x+1, y) - at(x-1, y)) * strength, ny = (at(x, y+1) - at(x, y-1)) * strength;
    const l = Math.hypot(nx, ny, 1), i = (y * S + x) * 4;
    img.data[i] = (nx / l * .5 + .5) * 255; img.data[i+1] = (ny / l * .5 + .5) * 255;
    img.data[i+2] = (1 / l * .5 + .5) * 255; img.data[i+3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return out;
}
// tile = real-world size (m) covered by one texture repeat (geometry UVs are in meters)
function pbr({ size = 512, tile = 2, base, rough = 200, metal = 0, strength = 3, seed = 7, draw }) {
  const [c, h, r, m] = [0,1,2,3].map(() => canvas(size));
  const [C, H, R, M] = [c, h, r, m].map(x => x.getContext('2d', { willReadFrequently: true }));
  [[C, base], [H, gray(128)], [R, gray(rough)], [M, gray(metal)]].forEach(([x, f]) => {
    x.fillStyle = f; x.fillRect(0, 0, size, size);
  });
  draw?.({ C, H, R, M, S: size, rnd: rng(seed) });
  const tex = (cv, srgb) => {
    const t = new THREE.CanvasTexture(cv);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(1 / tile, 1 / tile); t.anisotropy = 8;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  const rm = tex(r), mm = tex(m);
  return new THREE.MeshStandardMaterial({
    map: tex(c, true), normalMap: tex(normalFromHeight(h, strength)),
    roughnessMap: rm, metalnessMap: mm, roughness: 1, metalness: 1
  });
}
function textMaterial(text, { w = 2048, h = 160, bg = '#e9e3cf', fg = '#17202b', border = true } = {}) {
  const c = canvas(w, h), x = c.getContext('2d');
  if (bg) { x.fillStyle = bg; x.fillRect(0, 0, w, h); }
  if (border) { x.strokeStyle = fg; x.lineWidth = h * .05; x.strokeRect(h*.08, h*.08, w - h*.16, h*.84); }
  x.fillStyle = fg; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.font = `900 ${h * .56}px "Arial Narrow", Arial, sans-serif`;
  x.fillText(text, w / 2, h * .54, w * .93);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return new THREE.MeshStandardMaterial({ map: t, roughness: .55, transparent: !bg, alphaTest: bg ? 0 : .4 });
}

function buildMaterials(signText) {
  const solid = (color, roughness = .6, metalness = 0, extra = {}) =>
    new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });

  const siding = pbr({ size: 1024, tile: 2.4, base: '#b9ac91', rough: 205, strength: 5,
    draw: ({ C, H, R, S, rnd }) => {
      const lap = S / 14;
      for (let i = 0; i < 14; i++) {
        const g = H.createLinearGradient(0, i*lap, 0, (i+1)*lap);
        g.addColorStop(0, gray(90)); g.addColorStop(1, gray(200));
        H.fillStyle = g; H.fillRect(0, i*lap, S, lap);
        C.fillStyle = `rgba(70,55,35,${rnd()*.08})`; C.fillRect(0, i*lap, S, lap);
        C.fillStyle = 'rgba(40,30,18,.45)'; C.fillRect(0, i*lap, S, 3);
      }
      speckle(C, S, 9000, rnd, 60, 220, .10); speckle(R, S, 3000, rnd, 150, 250, .4, 8);
      for (let i = 0; i < 90; i++) { C.fillStyle = 'rgba(80,65,45,.05)'; C.fillRect(rnd()*S, rnd()*S, 2+rnd()*5, 30+rnd()*120); }
    } });

  const stone = pbr({ size: 1024, tile: 1.6, base: '#57514a', rough: 230, strength: 6, seed: 31,
    draw: ({ C, H, R, S, rnd }) => {
      H.fillStyle = gray(50); H.fillRect(0, 0, S, S);
      const rows = 10, rh = S / rows, tones = ['#8d8274','#a29683','#6f675d','#b0a28b','#807565','#968b7c'];
      for (let r = 0; r < rows; r++) {
        let x = -rnd() * 100;
        while (x < S) {
          const w = 90 + rnd() * 150, col = tones[rnd() * tones.length | 0], lift = 140 + rnd() * 80;
          for (const dx of [0, S]) {   // wrap for seamless tiling
            C.fillStyle = col; C.beginPath(); C.roundRect(x+dx+4, r*rh+4, w-8, rh-8, 10); C.fill();
            H.fillStyle = gray(lift); H.beginPath(); H.roundRect(x+dx+4, r*rh+4, w-8, rh-8, 14); H.fill();
          }
          x += w;
        }
      }
      speckle(C, S, 16000, rnd, 30, 230, .18, 4); speckle(H, S, 9000, rnd, 60, 220, .3, 8);
      speckle(R, S, 2000, rnd, 170, 255, .5, 6);
    } });

  const roof = pbr({ size: 1024, tile: 1.8, base: '#4b5056', rough: 110, metal: 150, strength: 2, seed: 5,
    draw: ({ C, H, R, M, S, rnd }) => {
      for (let i = 0; i < 4; i++) {
        const x = i * S / 4;
        C.fillStyle = 'rgba(0,0,0,.25)'; C.fillRect(x, 0, 6, S);
        H.fillStyle = gray(230); H.fillRect(x, 0, 12, S);
      }
      speckle(C, S, 12000, rnd, 30, 180, .12); speckle(R, S, 1500, rnd, 80, 210, .3, 20);
      for (let i = 0; i < 60; i++) {
        const x = rnd()*S, y = rnd()*S, len = 40 + rnd()*200;
        C.fillStyle = 'rgba(190,195,195,.07)'; C.fillRect(x, y, 3 + rnd()*6, len);
        M.fillStyle = gray(210); M.fillRect(x, y, 3, len);
      }
    } });

  const asphalt = pbr({ size: 1024, tile: 4, base: '#5b5b59', rough: 225, strength: 3, seed: 11,
    draw: ({ C, H, R, S, rnd }) => {
      speckle(C, S, 45000, rnd, 25, 185, .35); speckle(H, S, 45000, rnd, 40, 220, .5);
      speckle(R, S, 3000, rnd, 160, 250, .4, 10);
      C.strokeStyle = 'rgba(20,20,20,.55)'; C.lineWidth = 2;
      for (let i = 0; i < 7; i++) {
        let x = rnd()*S, y = rnd()*S; C.beginPath(); C.moveTo(x, y);
        for (let k = 0; k < 9; k++) C.lineTo(x += rnd()*60-30, y += rnd()*50-10);
        C.stroke();
      }
    } });

  const gravel = pbr({ size: 512, tile: 3, base: '#8b836f', rough: 240, strength: 4, seed: 13,
    draw: ({ C, H, S, rnd }) => { speckle(C, S, 16000, rnd, 60, 200, .4, 5); speckle(H, S, 16000, rnd, 40, 230, .6, 5); } });

  const concrete = pbr({ size: 512, tile: 2, base: '#aaa69d', rough: 215, strength: 2, seed: 17,
    draw: ({ C, H, S, rnd }) => {
      speckle(C, S, 9000, rnd, 70, 210, .2); speckle(H, S, 9000, rnd, 80, 180, .4);
      H.fillStyle = gray(60); H.fillRect(0, 0, S, 3); C.fillStyle = '#77736b'; C.fillRect(0, 0, S, 3);
    } });

  const drywall = pbr({ size: 512, tile: 2, base: '#d8d4c8', rough: 230, strength: 1, seed: 19,
    draw: ({ C, H, S, rnd }) => { speckle(H, S, 14000, rnd, 90, 170, .5); speckle(C, S, 2500, rnd, 140, 230, .08); } });

  const tileFloor = pbr({ size: 512, tile: 1.2, base: '#8f9292', rough: 80, strength: 2, seed: 23,
    draw: ({ C, H, R, S, rnd }) => {
      speckle(C, S, 14000, rnd, 60, 210, .22); speckle(R, S, 500, rnd, 60, 180, .4, 24);
      for (let i = 0; i < 2; i++) {
        C.fillStyle = '#5f6263'; C.fillRect(i*S/2, 0, 3, S); C.fillRect(0, i*S/2, S, 3);
        H.fillStyle = gray(70); H.fillRect(i*S/2, 0, 3, S); H.fillRect(0, i*S/2, S, 3);
      }
    } });

  const wood = pbr({ size: 512, tile: 1.2, base: '#7a5a39', rough: 140, strength: 2, seed: 29,
    draw: ({ C, H, S, rnd }) => {
      for (let i = 0; i < 260; i++) {
        const y = rnd()*S;
        C.fillStyle = `rgba(${rnd() < .5 ? '40,22,8' : '190,150,100'},.18)`; C.fillRect(0, y, S, 1 + rnd()*3);
        H.fillStyle = gray(90 + rnd()*80); H.fillRect(0, y, S, 1);
      }
    } });

  const galv = pbr({ size: 512, tile: 1, base: '#a2a7a8', rough: 105, metal: 220, strength: 1, seed: 37,
    draw: ({ C, R, S, rnd }) => { speckle(C, S, 2500, rnd, 100, 220, .25, 18); speckle(R, S, 2500, rnd, 60, 180, .4, 18); } });

  // chain-link (alpha-tested)
  const fc = canvas(256), f = fc.getContext('2d'); f.strokeStyle = '#b8bcbc'; f.lineWidth = 7;
  for (let i = -256; i <= 512; i += 64) {
    f.beginPath(); f.moveTo(i, 0); f.lineTo(i+256, 256); f.moveTo(i, 256); f.lineTo(i+256, 0); f.stroke();
  }
  const ft = new THREE.CanvasTexture(fc); ft.wrapS = ft.wrapT = THREE.RepeatWrapping;
  ft.repeat.set(2, 2); ft.colorSpace = THREE.SRGBColorSpace;

  return {
    siding, stone, roof, asphalt, gravel, concrete, drywall, tileFloor, wood, galv,
    chain: new THREE.MeshStandardMaterial({ map: ft, alphaTest: .4, side: THREE.DoubleSide, metalness: .6, roughness: .5 }),
    trim: solid('#e4dfd0', .5), darkTrim: solid('#34383d', .45, .5), frame: solid('#2e3033', .4, .6),
    glass: new THREE.MeshPhysicalMaterial({ color: '#9fbccc', roughness: .04, metalness: 0,
      transparent: true, opacity: .26, depthWrite: false, side: THREE.DoubleSide, envMapIntensity: 1.8 }),
    carGlass: solid('#141c24', .06, .8), black: solid('#0f1114', .22, .45), white: solid('#e9ebec', .25, .2),
    rubber: solid('#121212', .92), chrome: solid('#c9cdd0', .18, 1), red: solid('#a9231c', .35, .15),
    blue: solid('#213d68', .5, .1), orange: solid('#e66416', .6), yellow: solid('#d9a514', .65),
    paintLine: solid('#dedbd0', .7), fabric: solid('#27303b', .95), cardboard: solid('#9b7b4f', .95),
    olive: solid('#4d5440', .6, .3), pole: solid('#584331', .95), bark: solid('#4a3626', 1), pine: solid('#2b4a2a', .95),
    ceilingLamp: solid('#ffffff', .4, 0, { emissive: '#fff1d6', emissiveIntensity: 1 }),
    porchLamp: solid('#fff0cc', .4, 0, { emissive: '#ffc46b', emissiveIntensity: .1 }),
    screen: solid('#061017', .2, 0, { emissive: '#3fa8d8', emissiveIntensity: .9 }),
    beacon: solid('#661111', .3, 0, { emissive: '#ff1a10', emissiveIntensity: .3 }),
    barRed: solid('#b01212', .2, 0, { emissive: '#ff1010', emissiveIntensity: .15 }),
    barBlue: solid('#1236b0', .2, 0, { emissive: '#1040ff', emissiveIntensity: .15 }),
    sign: textMaterial(signText), decal: textMaterial('HIGHWAY PATROL', { w: 1024, h: 160, bg: null, border: false }),
    unit: textMaterial('POLICE', { w: 512, h: 160, bg: null, fg: '#f2f2f2', border: false }),
    wanted: textMaterial('REPORT ROAD HAZARDS', { w: 768, h: 256, bg: '#f4f1e6' }),
    roadSign: textMaterial('PATROL OUTPOST', { w: 768, h: 256, bg: '#f4f4ee', fg: '#1b3766' })
  };
}

/* ───────────────────────────── Geometry helpers ───────────────────────────── */
// Planar UVs in meters, so textures stay continuous across wall segments
function worldUV(geo) {
  const p = geo.attributes.position, n = geo.attributes.normal, uv = geo.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
    if (ax >= ay && ax >= az) uv.setXY(i, p.getZ(i), p.getY(i));
    else if (ay >= az) uv.setXY(i, p.getX(i), p.getZ(i));
    else uv.setXY(i, p.getX(i), p.getY(i));
  }
  return geo;
}
const boxGeo = (w, h, d, x = 0, y = 0, z = 0) => worldUV(new THREE.BoxGeometry(w, h, d).translate(x, y, z));
const roundGeo = (w, h, d, x = 0, y = 0, z = 0, r = .03) =>
  new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w*.45, h*.45, d*.45)).translate(x, y, z);
const cylGeo = (rt, rb, h, x = 0, y = 0, z = 0, seg = 14) => new THREE.CylinderGeometry(rt, rb, h, seg).translate(x, y, z);
function strutGeo(a, b, r, seg = 6) {
  const va = new THREE.Vector3(...a), vb = new THREE.Vector3(...b), d = vb.clone().sub(va);
  const g = new THREE.CylinderGeometry(r, r, d.length(), seg);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,1,0), d.normalize()));
  return g.translate(...va.add(vb).multiplyScalar(.5).toArray());
}

/* ══════════════════════════════ MAIN FACTORY ══════════════════════════════ */
export function createBuilding(scene, materials = {}, options = {}) {
  const opt = {
    position: new THREE.Vector3(), rotationY: 0,
    signText: 'COUNTY HIGHWAY PATROL OUTPOST',
    includeSite: true, includeRoad: true, includeTrees: true, includeVehicles: true,
    ...options
  };
  const M = { ...buildMaterials(opt.signText), ...materials };

  const root = new THREE.Group(); root.name = 'HighwayPatrolOutpost';
  const localBoxes = [], colliders = [], walkables = [], doors = [], pickables = [];
  const lights = { interior: [], exterior: [] };
  const interiorLights = new THREE.Group(), exteriorLights = new THREE.Group();
  interiorLights.name = 'interiorLights'; exteriorLights.name = 'exteriorLights';
  root.add(interiorLights, exteriorLights);

  /* Static geometry is merged per material to keep draw calls low */
  const batches = new Map();
  function add(mat, geo) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    for (const k of Object.keys(g.attributes)) if (!['position','normal','uv'].includes(k)) g.deleteAttribute(k);
    g.clearGroups();
    if (!batches.has(mat)) batches.set(mat, []);
    batches.get(mat).push(g);
  }
  const box = (mat, w, h, d, x, y, z) => add(mat, boxGeo(w, h, d, x, y, z));
  const rbox = (mat, w, h, d, x, y, z, r) => add(mat, roundGeo(w, h, d, x, y, z, r));
  const cyl = (mat, rt, rb, h, x, y, z, s) => add(mat, cylGeo(rt, rb, h, x, y, z, s));
  const strut = (mat, a, b, r) => add(mat, strutGeo(a, b, r));
  const plane = (mat, w, h, x, y, z, ry = 0) => add(mat, new THREE.PlaneGeometry(w, h).rotateY(ry).translate(x, y, z));
  const collide = (x0, x1, z0, z1, y0 = 0, y1 = 3.5) =>
    localBoxes.push(new THREE.Box3(new THREE.Vector3(x0, y0, z0), new THREE.Vector3(x1, y1, z1)));
  const solidBox = (mat, w, h, d, x, y, z, r = .03) => {
    rbox(mat, w, h, d, x, y, z, r); collide(x-w/2, x+w/2, z-d/2, z+d/2, y-h/2, y+h/2);
  };
  function walk(mat, geo, name) {
    const m = new THREE.Mesh(geo, mat); m.receiveShadow = true; m.name = name;
    m.userData.walkable = true; root.add(m); walkables.push(m); return m;
  }

  const L = 18, D = 10, F = .15, H = 3.4, T = .25, TOP = F + H, SLOPE = .42, RIDGE = TOP + (D/2)*SLOPE;

  /* ───── Foundation and floors ───── */
  walk(M.concrete, boxGeo(L + .1, .2, D + .1, 0, F - .102, 0), 'slab');
  walk(M.tileFloor, boxGeo(L - 2*T, .012, D - 2*T, 0, F - .004, 0), 'floor');

  /* ───── Wall system (u = along wall, n = across wall) ───── */
  const place = (axis, at, u, y, n) => axis === 'x' ? [u, y, at + n] : [at + n, y, u];
  const wbox = (mat, axis, at, u, y, n, su, sy, sn) =>
    box(mat, ...(axis === 'x' ? [su, sy, sn] : [sn, sy, su]), ...place(axis, at, u, y, n));

  function wall({ axis, at, from, to, h, t, out, inner, sign = 1, openings = [] }) {
    const list = [...openings].sort((a, b) => a.c - b.c);
    const piece = (a, b, lo, hi) => {
      if (b - a < .001 || hi - lo < .001) return;
      const u = (a+b)/2, y = F + (lo+hi)/2;
      wbox(out, axis, at, u, y,  sign*t/4, b-a, hi-lo, t/2);
      wbox(inner, axis, at, u, y, -sign*t/4, b-a, hi-lo, t/2);
    };
    let cur = from;
    for (const o of list) {
      const a = o.c - o.w/2, b = o.c + o.w/2;
      piece(cur, a, 0, h); piece(a, b, 0, o.sill); piece(a, b, o.head, h); cur = b;
    }
    piece(cur, to, 0, h);
    // Colliders: gaps only at doorways (windows stay solid)
    let c = from;
    const solidRun = (a, b) => axis === 'x'
      ? collide(a, b, at - t/2, at + t/2, 0, F+h) : collide(at - t/2, at + t/2, a, b, 0, F+h);
    for (const o of list.filter(o => o.sill === 0)) { solidRun(c, o.c - o.w/2); c = o.c + o.w/2; }
    solidRun(c, to);
  }

  function windowUnit(axis, at, sign, o) {
    const { c, w, sill, head } = o, hh = head - sill, y = F + (sill+head)/2, face = sign*(T/2 + .035);
    for (const s of [-1, 1]) {
      wbox(M.trim, axis, at, c + s*(w/2+.05), y, face, .11, hh+.2, .09);          // casing
      wbox(M.frame, axis, at, c + s*(w/2-.03), y, 0, .06, hh, .1);                // frame
    }
    wbox(M.trim, axis, at, c, F+head+.07, face+sign*.02, w+.32, .13, .13);        // head drip cap
    wbox(M.trim, axis, at, c, F+sill-.05, face+sign*.05, w+.3, .08, .2);          // projecting sill
    wbox(M.trim, axis, at, c, F+sill-.13, face, w+.14, .08, .07);                 // apron
    for (const yy of [sill+.03, head-.03]) wbox(M.frame, axis, at, c, F+yy, 0, w, .06, .1);
    wbox(M.frame, axis, at, c, y, 0, .045, hh, .07);                              // mullion
    wbox(M.frame, axis, at, c, F+sill+hh*.68, 0, w, .04, .065);                   // transom bar
    wbox(M.wood, axis, at, c, F+sill+.01, -sign*(T/2+.05), w+.12, .045, .14);     // inside stool
    wbox(M.glass, axis, at, c, y, 0, w-.08, hh-.08, .012);
    for (let i = 0; i < 4; i++) wbox(M.trim, axis, at, c, F+head-.09-i*.065, -sign*.09, w-.14, .025, .045); // blinds
  }

  const win = (c, w = 1.3, sill = 1, head = 2.3) => ({ c, w, sill, head });
  const gap = (c, w = 1.2, head = 2.35) => ({ c, w, sill: 0, head });
  const exterior = [
    { axis:'x', at: D/2-T/2, from:-L/2, to:L/2, sign:1,
      openings:[win(-7), win(-4.8), win(-1.6,1.4), gap(1), win(3.2,1.4), win(7,1.6)] },
    { axis:'x', at:-D/2+T/2, from:-L/2, to:L/2, sign:-1,
      openings:[win(-7), win(-4.6), win(-1.4,1.1), gap(1,1.1), win(7,.7,1.8,2.3)] },
    { axis:'z', at:-L/2+T/2, from:-D/2+T, to:D/2-T, sign:-1, openings:[win(-2.2,1.2), win(2.2,1.2)] },
    { axis:'z', at: L/2-T/2, from:-D/2+T, to:D/2-T, sign:1,  openings:[win(2.5,1.2)] }
  ];
  for (const w of exterior) {
    wall({ ...w, h: H, t: T, out: M.siding, inner: M.drywall });
    w.openings.filter(o => o.sill > 0).forEach(o => windowUnit(w.axis, w.at, w.sign, o));
    // Stone wainscot + cast cap, interrupted at doors; interior baseboard
    let cur = w.from;
    const runs = [];
    for (const o of w.openings.filter(o => o.sill === 0).sort((a,b) => a.c-b.c)) {
      runs.push([cur, o.c - o.w/2 - .1]); cur = o.c + o.w/2 + .1;
    }
    runs.push([cur, w.to]);
    for (const [a, b] of runs) {
      wbox(M.stone, w.axis, w.at, (a+b)/2, .48, w.sign*(T/2+.045), b-a, .96, .09);
      wbox(M.concrete, w.axis, w.at, (a+b)/2, .995, w.sign*(T/2+.065), b-a, .075, .14);
      wbox(M.darkTrim, w.axis, w.at, (a+b)/2, F+.06, -w.sign*(T/2+.01), b-a, .12, .025);
    }
    wbox(M.trim, w.axis, w.at, (w.from+w.to)/2, TOP-.1, w.sign*(T/2+.03), w.to-w.from, .2, .06); // frieze
  }
  for (const x of [-L/2, L/2]) for (const z of [-D/2, D/2]) box(M.trim, .18, H, .18, x, F+H/2, z); // corner boards

  /* ───── Gable roof ───── */
  const th = Math.atan(SLOPE), over = .65, run = D/2 + over, slopeLen = run / Math.cos(th);
  for (const s of [-1, 1]) {
    const cy = RIDGE - (run/2)*SLOPE + .1, cz = s*run/2;
    const slab = (mat, w, h, d, x, lift) =>
      add(mat, boxGeo(w, h, d).translate(0, lift, 0).rotateX(s*th).translate(x, cy, cz));
    slab(M.roof, L+1.1, .1, slopeLen, 0, 0);
    slab(M.trim, L+1.0, .04, slopeLen-.05, 0, -.07);                                  // soffit
    for (let x = -L/2-.45; x <= L/2+.46; x += .45) slab(M.roof, .035, .045, slopeLen, x, .07); // seams
    for (const x of [-L/2-.55, L/2+.55]) slab(M.darkTrim, .07, .22, slopeLen, x, -.02);        // rake boards
    const ey = RIDGE - run*SLOPE;
    box(M.darkTrim, L+1.1, .2, .06, 0, ey+.02, s*run);                                 // fascia
    box(M.darkTrim, L+1.1, .09, .13, 0, ey+.03, s*(run+.08));                          // gutter
    for (const x of [-L/2+.12, L/2-.12]) {                                             // downspouts
      strut(M.darkTrim, [x, ey, s*(run+.08)], [x, TOP-.35, s*(D/2+.12)], .045);
      strut(M.darkTrim, [x, TOP-.35, s*(D/2+.12)], [x, .22, s*(D/2+.12)], .045);
      strut(M.darkTrim, [x, .22, s*(D/2+.12)], [x, .08, s*(D/2+.45)], .045);
    }
  }
  add(M.darkTrim, boxGeo(L+1.15, .12, .34).translate(0, RIDGE+.19, 0));                // ridge cap
  // Gable triangles with louvred vents
  const tri = new THREE.Shape();
  tri.moveTo(-D/2, 0); tri.lineTo(D/2, 0); tri.lineTo(0, (D/2)*SLOPE); tri.closePath();
  for (const s of [-1, 1]) {
    const g = new THREE.ExtrudeGeometry(tri, { depth: T, bevelEnabled: false });
    g.rotateY(Math.PI/2).translate(s < 0 ? -L/2 : L/2 - T, TOP, 0);
    add(M.siding, worldUV(g));
    const x = s*(L/2+.03);
    box(M.trim, .06, .75, 1.0, x, TOP+.85, 0);
    for (let i = 0; i < 7; i++) add(M.darkTrim, boxGeo(.04, .05, .84).rotateZ(-s*.5).translate(x+s*.035, TOP+.58+i*.09, 0));
  }
  // Roof equipment: ridge vents, plumbing stacks, exhaust cowl, chimney
  const roofY = z => RIDGE - Math.abs(z)*SLOPE + .12;
  for (const x of [-5.5, 0, 5.5]) { rbox(M.galv, .6, .25, .42, x, RIDGE+.35, 0, .06); box(M.darkTrim, .7, .05, .52, x, RIDGE+.5, 0); }
  for (const [x, z] of [[-3,-2.2],[4,-1.6],[6.8,-2.8]]) { cyl(M.galv, .08,.08,.55, x, roofY(z)+.22, z); cyl(M.darkTrim, .15,.15,.05, x, roofY(z)+.53, z); }
  solidBox(M.stone, .7, 1.3, .7, -6.8, roofY(2)+.35, -2);
  box(M.darkTrim, .86, .09, .86, -6.8, roofY(2)+1.04, -2);

  /* ───── Front sign, canopy, stoops, wall services ───── */
  box(M.darkTrim, 9.25, .72, .09, 1, F+2.86, D/2+.05);
  plane(M.sign, 9.05, .58, 1, F+2.86, D/2+.101);
  for (const x of [-2.5, 1, 4.5]) {                              // gooseneck sign lamps
    strut(M.frame, [x, TOP-.02, D/2], [x, TOP+.02, D/2+.45], .018);
    add(M.frame, new THREE.ConeGeometry(.12, .14, 12).translate(x, TOP-.03, D/2+.45));
    cyl(M.porchLamp, .07,.07,.025, x, TOP-.11, D/2+.45);
  }
  box(M.darkTrim, 1.9, .09, .85, 1, F+2.45, D/2+.42);
  for (const x of [.15, 1.85]) strut(M.frame, [x, F+2.4, D/2+.75], [x, F+1.95, D/2+.05], .022);
  for (const s of [1, -1]) {                                     // front and rear stoops + ramps
    walk(M.concrete, boxGeo(2.8, .2, 1.1, 1, F-.1, s*(D/2+.6)), 'stoop');
    const a = Math.atan(.13/1.2);
    walk(M.concrete, worldUV(new THREE.BoxGeometry(2.8, .1, Math.hypot(1.2,.13)))
      .rotateX(s*a).translate(1, .035, s*(D/2+1.75)), 'ramp');
  }
  for (const [x, z, s] of [[-.1, D/2, 1], [2.1, D/2, 1], [1.9, -D/2, -1]]) {  // porch lamps
    rbox(M.frame, .18, .34, .1, x, F+2.05, z+s*.06); rbox(M.porchLamp, .12, .2, .1, x, F+2.03, z+s*.12);
  }
  // Right side: electric meter, conduit, AC condenser; rear: propane tank
  rbox(M.galv, .14, .6, .45, L/2+.08, 1.6, -1.5); cyl(M.glass, .13,.13,.1, L/2+.17, 1.75, -1.5);
  strut(M.galv, [L/2+.08, 1.9, -1.5], [L/2+.08, TOP, -1.5], .035);
  solidBox(M.galv, .9, .85, .9, L/2+.75, .55, -3.3, .08);
  for (let i = 0; i < 8; i++) box(M.darkTrim, .02, .035, .75, L/2+1.21, .26+i*.085, -3.3);
  cyl(M.darkTrim, .34,.34,.03, L/2+.75, .99, -3.3, 24);
  add(M.white, new THREE.CapsuleGeometry(.48, 1.6, 8, 18).rotateZ(Math.PI/2).translate(-6, .75, -D/2-1.3));
  for (const x of [-6.6, -5.4]) box(M.concrete, .2, .35, .8, x, .17, -D/2-1.3);
  cyl(M.galv, .06,.06,.2, -6, 1.3, -D/2-1.3); collide(-7.35, -4.65, -D/2-1.8, -D/2-.8, 0, 1.3);

  /* ───── Interior partitions, ceiling ───── */
  const inner = { h: 3.2, t: .15, out: M.drywall, inner: M.drywall };
  wall({ ...inner, axis:'z', at:-3, from:-4.75, to:4.75, openings:[gap(2, 1.1)] });
  wall({ ...inner, axis:'z', at: 5, from:0, to:4.75, openings:[gap(2.4, 1.1)] });
  wall({ ...inner, axis:'x', at: 0, from:5.075, to:8.75 });
  wall({ ...inner, axis:'x', at: 0, from:-2.925, to:4.925, openings:[gap(3.2, 1.1)] });
  box(M.drywall, L-2*T, .08, D-2*T, 0, F+3.24, 0);

  /* ───── Holding-cell bars ───── */
  for (let z = -4.7; z < -.05; z += .13) if (z < -2.98 || z > -1.82) cyl(M.galv, .022,.022,3.2, 5, F+1.6, z, 8);
  for (const [a, b] of [[-4.75,-2.95],[-1.85,0]]) {
    for (const y of [.12, 1.15, 2.35, 3.1]) box(M.darkTrim, .07, .07, b-a, 5, F+y, (a+b)/2);
    collide(4.93, 5.07, a, b);
  }
  box(M.darkTrim, .12, .12, 2.5, 5.08, F+2.45, -1.85);   // slider track

  /* ───── Interactive doors ───── */
  function makeDoor({ name, axis, at, c, w, h = 2.3, style = 'solid', swing = 1, slide = false }) {
    const pivot = new THREE.Group(); pivot.name = name;
    const base = axis === 'x' ? 0 : -Math.PI/2, u0 = c - w/2;
    pivot.position.set(...place(axis, at, u0, F, slide ? .1 : 0)); pivot.rotation.y = base;
    const part = (mat, sx, sy, sz, x, y, z = 0) => {
      const m = new THREE.Mesh(roundGeo(sx, sy, sz, x, y, z, .008), mat);
      m.castShadow = mat !== M.glass; m.receiveShadow = true; pivot.add(m);
    };
    if (style === 'bars') {
      for (let x = .05; x < w; x += .13) part(M.galv, .044, h, .044, x, h/2);
      for (const y of [.06, 1.1, h-.04]) part(M.darkTrim, w, .08, .07, w/2, y);
      part(M.darkTrim, .16, .24, .1, w-.12, 1.1);
    } else {
      const mat = style === 'glass' ? M.frame : style === 'steel' ? M.darkTrim : M.wood;
      const sw = .14, gw = w - .03;
      for (const x of [sw/2+.015, w-sw/2-.015]) part(mat, sw, h-.03, .06, x, h/2);
      part(mat, gw-2*sw, .14, .06, w/2, h-.085);
      part(mat, gw-2*sw, .95, .05, w/2, .49);                                  // lower panel
      part(style === 'steel' ? mat : M.glass, gw-2*sw, h-1.12, .015, w/2, (h+.82)/2);
      for (const z of [-.065, .065]) {
        part(M.chrome, .04, .3, .035, w-.14, 1.05, z);
        for (const y of [.93, 1.17]) part(M.chrome, .035, .035, .07, w-.14, y, z*.6);
      }
      for (const y of [.25, 1.15, 2.05]) part(M.chrome, .03, .12, .075, .025, y);   // hinges
      part(M.chrome, w-.3, .14, .065, w/2, .12);                                    // kick plate
    }
    root.add(pivot);
    const door = { pivot, t: 0, target: 0, swing, slide, base, w, axis, start: pivot.position.clone(),
      center: new THREE.Vector3(...place(axis, at, c, F+1, 0)),
      localBox: new THREE.Box3().setFromCenterAndSize(
        new THREE.Vector3(...place(axis, at, c, F+h/2, 0)),
        new THREE.Vector3(axis === 'x' ? w : .12, h, axis === 'x' ? .12 : w)),
      box: new THREE.Box3() };
    Object.assign(pivot.userData, { interactive: 'door', door, open: false });
    pivot.traverse(o => { if (o !== pivot) o.userData.doorRoot = pivot; });
    doors.push(door);
    // jamb casing
    for (const u of [c-w/2-.04, c+w/2+.04]) if (!slide) wbox(M.trim, axis, at, u, F+h/2, 0, .08, h, .29);
    if (!slide) wbox(M.trim, axis, at, c, F+h+.045, 0, w+.16, .09, .29);
  }
  makeDoor({ name:'frontDoor', axis:'x', at:D/2-T/2, c:1, w:1.2, style:'glass', swing:-1 });
  makeDoor({ name:'rearDoor', axis:'x', at:-D/2+T/2, c:1, w:1.1, style:'steel', swing:1 });
  makeDoor({ name:'squadDoor', axis:'z', at:-3, c:2, w:1.1, swing:-1 });
  makeDoor({ name:'dispatchDoor', axis:'z', at:5, c:2.4, w:1.1, swing:1 });
  makeDoor({ name:'breakRoomDoor', axis:'x', at:0, c:3.2, w:1.1, swing:1 });
  makeDoor({ name:'cellDoor', axis:'z', at:5, c:-2.4, w:1.1, style:'bars', slide:true });

  /* ───── Furniture ───── */
  function desk(x, z, face = 1) {          // face: +1 = user sits on the +Z side
    rbox(M.wood, 1.6, .06, .8, x, F+.76, z, .02);
    for (const dx of [-.74, .74]) box(M.darkTrim, .05, .73, .7, x+dx, F+.37, z);
    rbox(M.galv, .45, .55, .65, x+.45, F+.45, z);
    for (let i = 0; i < 3; i++) box(M.frame, .2, .025, .02, x+.45, F+.27+i*.17, z+face*.335);
    box(M.frame, .08, .24, .06, x-.15, F+.91, z-face*.2); box(M.frame, .28, .02, .18, x-.15, F+.8, z-face*.2);
    rbox(M.frame, .64, .4, .045, x-.15, F+1.14, z-face*.19);
    plane(M.screen, .59, .35, x-.15, F+1.14, z-face*.19+face*.025, face > 0 ? 0 : Math.PI);
    rbox(M.black, .46, .025, .16, x-.15, F+.805, z+face*.12);
    rbox(M.white, .22, .012, .3, x+.4, F+.8, z+face*.1);
    collide(x-.8, x+.8, z-.4, z+.4, 0, F+.8);
  }
  function lockers(x, z, n) {              // faces +Z
    for (let i = 0; i < n; i++) {
      const lx = x + i*.46;
      rbox(M.blue, .44, 1.95, .5, lx, F+1.03, z, .012);
      for (let k = 0; k < 4; k++) box(M.black, .24, .018, .01, lx, F+1.75-k*.05, z+.255);
      box(M.chrome, .025, .14, .04, lx+.14, F+1.05, z+.265);
    }
    collide(x-.22, x+(n-1)*.46+.22, z-.25, z+.25, 0, 2.2);
  }
  function shelves(x, z, w) {
    for (const dx of [-w/2, w/2]) for (const dz of [-.22, .22]) box(M.galv, .04, 2.1, .04, x+dx, F+1.05, z+dz);
    for (const y of [.15, .75, 1.35, 1.95]) {
      box(M.galv, w, .035, .5, x, F+y, z);
      for (let i = 0; i < Math.floor(w/.5); i++) rbox(M.cardboard, .38, .28, .38, x-w/2+.3+i*.5, F+y+.16, z, .015);
    }
    collide(x-w/2, x+w/2, z-.27, z+.27, 0, 2.3);
  }

  // Lobby: reception counter, bench, notice board, map, water cooler
  solidBox(M.wood, 2.6, 1.0, .55, 3.2, F+.5, 1.25, .02);
  rbox(M.darkTrim, 2.75, .07, .7, 3.2, F+1.04, 1.25);
  for (let x = 2.1; x < 4.4; x += .35) box(M.darkTrim, .04, .86, .025, x, F+.48, 1.535);
  rbox(M.frame, .5, .33, .04, 3.5, F+1.3, 1.15); plane(M.screen, .46, .29, 3.5, F+1.3, 1.128, Math.PI);
  for (let i = 0; i < 5; i++) rbox(M.wood, .5, .05, 1.9, -2.55 + 0*i, F+.45, 3.6 + 0*i);
  box(M.wood, .07, .4, 1.9, -2.85, F+.75, 3.6);
  for (const z of [2.8, 4.4]) box(M.frame, .45, .43, .06, -2.55, F+.215, z);
  collide(-2.9, -2.3, 2.65, 4.55, 0, 1);
  box(M.wood, .05, 1.0, 1.4, -2.9, F+1.6, .65);
  for (let i = 0; i < 6; i++) box(i%3 ? M.white : M.yellow, .012, .3, .24, -2.865, F+1.38+(i%2)*.42, .2+(i>>1)*.43);
  plane(M.wanted, 1.5, .5, 0, F+2.0, .085);
  solidBox(M.white, .36, 1.0, .36, 4.65, F+.5, 4.3); cyl(M.glass, .15,.15,.42, 4.65, F+1.22, 4.3);

  // Squad room: desks, lockers, briefing board, gun cabinet, filing cabinets
  desk(-6.9, -.9); desk(-4.7, -.9); desk(-6.9, 2.4);
  lockers(-8.4, -4.45, 7);
  box(M.darkTrim, .04, 1.3, 2.3, -8.73, F+1.65, 0); box(M.white, .02, 1.18, 2.18, -8.70, F+1.65, 0);
  for (let i = 0; i < 9; i++) box(i%2 ? M.blue : M.red, .006, .018, .35+(i%3)*.25, -8.685, F+1.2+i*.11, -.5+(i%4)*.3);
  solidBox(M.darkTrim, 1.3, 2.0, .4, -4.1, F+1, -4.5);
  plane(M.glass, 1.15, 1.6, -4.1, F+1.15, -4.29);
  for (let i = 0; i < 5; i++) { strut(M.black, [-4.55+i*.23, F+.4, -4.295], [-4.55+i*.23, F+1.6, -4.295], .022); box(M.wood, .09, .3, .03, -4.55+i*.23, F+.45, -4.295); }
  for (let i = 0; i < 3; i++) {
    solidBox(M.galv, .6, 1.35, .5, -8.4, F+.675, 3.3+i*.55);
    for (let k = 0; k < 4; k++) box(M.frame, .02, .03, .2, -8.09, F+.25+k*.31, 3.3+i*.55);
  }

  // Dispatch: L-shaped console, monitor wall, radio rack
  solidBox(M.darkTrim, .8, .78, 3.2, 8.3, F+.39, 2.4);
  rbox(M.wood, .9, .06, 3.3, 8.27, F+.81, 2.4);
  for (let i = 0; i < 4; i++) {
    const z = 1.2 + i*.8;
    rbox(M.frame, .05, .45, .7, 8.66, F+1.5, z); plane(M.screen, .65, .4, 8.63, F+1.5, z, -Math.PI/2);
    box(M.black, .16, .025, .45, 8.05, F+.855, z); box(M.frame, .06, .4, .06, 8.68, F+1.05, z);
  }
  solidBox(M.black, .7, 1.9, .6, 5.6, F+.95, .45);
  for (let i = 0; i < 9; i++) {
    box(M.darkTrim, .6, .15, .02, 5.6, F+.2+i*.19, .76);
    box(i%3 ? M.screen : M.porchLamp, .03, .03, .01, 5.4+(i%4)*.1, F+.2+i*.19, .775);
  }

  // Holding cell: bunk, steel toilet and sink
  solidBox(M.galv, 2.0, .09, .8, 7.7, F+.5, -4.3);
  rbox(M.fabric, 1.9, .12, .74, 7.7, F+.61, -4.3, .05); rbox(M.white, .4, .1, .6, 8.4, F+.71, -4.3, .05);
  for (const x of [6.85, 8.55]) box(M.galv, .07, .46, .7, x, F+.23, -4.3);
  cyl(M.chrome, .22,.17,.42, 8.35, F+.21, -.65); rbox(M.chrome, .2, .8, .46, 8.63, F+.65, -.65);
  cyl(M.chrome, .2,.12,.14, 8.45, F+.9, -1.5); collide(8.1, 8.75, -.9, -.4, 0, 1);

  // Break / evidence room: kitchenette, fridge, table, evidence shelving
  solidBox(M.wood, 2.0, .88, .6, -1.85, F+.44, -.4);
  rbox(M.darkTrim, 2.05, .05, .65, -1.85, F+.9, -.4);
  rbox(M.black, .34, .4, .3, -2.4, F+1.13, -.35); rbox(M.white, .5, .3, .35, -1.4, F+1.07, -.35);
  solidBox(M.chrome, .75, 1.85, .7, -.35, F+.925, -.45, .06);
  box(M.frame, .04, .6, .05, -.1, F+1.3, -.82);
  cyl(M.wood, .6,.6,.05, -1.1, F+.75, -2.6, 28); cyl(M.frame, .05,.05,.72, -1.1, F+.37, -2.6);
  cyl(M.frame, .35,.35,.03, -1.1, F+.02, -2.6); collide(-1.6, -.6, -3.1, -2.1, 0, .95);
  shelves(3.6, -4.45, 2.2);

  /* ───── Pickable props (origin at base) ───── */
  function prop(name, x, y, z, parts, ry = 0) {
    const g = new THREE.Group(); g.name = name; g.position.set(x, y, z); g.rotation.y = ry;
    g.userData.pickable = true;
    for (const [mat, geo] of parts) {
      const m = new THREE.Mesh(geo, mat); m.castShadow = m.receiveShadow = true; g.add(m);
    }
    root.add(g); pickables.push(g); return g;
  }
  const cone = (x, z, y = .02) => prop('cone', x, y, z, [
    [M.rubber, roundGeo(.42,.05,.42, 0,.025,0)], [M.orange, cylGeo(.035,.15,.66, 0,.38,0)],
    [M.white, cylGeo(.078,.101,.12, 0,.43,0)]]);
  const chair = (x, z, ry = 0) => prop('chair', x, F, z, [
    [M.fabric, roundGeo(.5,.09,.5, 0,.47,0)], [M.fabric, roundGeo(.46,.5,.08, 0,.85,.23)],
    [M.frame, cylGeo(.035,.035,.38, 0,.24,0)], [M.frame, roundGeo(.6,.04,.07, 0,.05,0)],
    [M.frame, roundGeo(.07,.04,.6, 0,.05,0)], [M.frame, roundGeo(.05,.3,.05, 0,.6,.23)]], ry);
  const extinguisher = (x, y, z) => prop('extinguisher', x, y, z, [
    [M.red, cylGeo(.09,.09,.45, 0,.225,0)], [M.red, new THREE.SphereGeometry(.09,14,8).translate(0,.45,0)],
    [M.black, cylGeo(.025,.025,.09, 0,.57,0)], [M.chrome, roundGeo(.15,.025,.035, .04,.61,0)],
    [M.black, strutGeo([0,.57,.02],[.11,.2,.08],.012)]]);
  const crate = (x, y, z, ry = 0) => prop('crate', x, y, z, [
    [M.wood, roundGeo(.55,.45,.55, 0,.225,0)],
    ...[-.24,.24].flatMap(d => [[M.darkTrim, roundGeo(.05,.47,.58, d,.225,0)]])], ry);
  const barrel = (x, y, z) => prop('barrel', x, y, z, [
    [M.olive, cylGeo(.3,.3,.9, 0,.45,0,24)],
    ...[.04,.31,.6,.87].map(h => [M.darkTrim, new THREE.TorusGeometry(.305,.018,6,28).rotateX(Math.PI/2).translate(0,h,0)])]);
  const mug = (x, y, z) => prop('mug', x, y, z, [
    [M.white, cylGeo(.045,.04,.11, 0,.055,0)], [M.white, new THREE.TorusGeometry(.03,.008,6,14).translate(.055,.055,0)]]);

  chair(-6.9, -.15); chair(-4.7, -.15); chair(-6.9, 3.15); chair(7.4, 1.7, Math.PI/2); chair(7.4, 3.2, Math.PI/2);
  chair(3.2, .65, Math.PI); chair(-1.1, -1.75); chair(-1.1, -3.45, Math.PI);
  extinguisher(-.15, F, 4.5); extinguisher(-2.75, F, -4.5);
  crate(2.6, F, -3.6, .2); crate(4.4, F, -3.4, -.3); crate(2.6, F+.47, -3.6, -.1);
  mug(-6.3, F+.8, -.8); mug(-1.0, F+.78, -2.5); mug(2.3, F+1.08, 1.3);
  prop('flashlight', -4.25, F+.8, -.75, [[M.black, cylGeo(.028,.028,.24).rotateZ(Math.PI/2).translate(0,.04,0)], [M.chrome, cylGeo(.042,.035,.07).rotateZ(-Math.PI/2).translate(.15,.04,0)]]);
  prop('handRadio', 8.0, F+.84, 3.9, [[M.black, roundGeo(.07,.16,.04, 0,.08,0)], [M.black, cylGeo(.007,.007,.12, .02,.22,0)]]);
  prop('trashBin', 4.6, F, .45, [[M.darkTrim, cylGeo(.19,.15,.5, 0,.25,0)]]);
  prop('toolbox', 8.0, F, -3.0, [[M.red, roundGeo(.5,.24,.24, 0,.12,0)], [M.chrome, roundGeo(.28,.03,.04, 0,.31,0)],
    [M.chrome, roundGeo(.025,.08,.03, -.13,.27,0)], [M.chrome, roundGeo(.025,.08,.03, .13,.27,0)]]);
  barrel(-8.4, 0, -5.9); barrel(-7.7, 0, -6.1);

  /* ───── Radio tower, fenced compound, utility pole ───── */
  const beaconLights = [];
  if (opt.includeSite) {
    const tx = -5, tz = -11, TH = 22, sect = 11;
    const leg = (i, y) => {
      const r = 1.55 - (y/TH)*1.15, a = i/3 * Math.PI*2;
      return [tx + Math.cos(a)*r, y, tz + Math.sin(a)*r];
    };
    solidBox(M.concrete, 3.6, .3, 3.6, tx, .15, tz);
    for (let s = 0; s < sect; s++) for (let i = 0; i < 3; i++) {
      const y0 = .3 + s*(TH-.3)/sect, y1 = .3 + (s+1)*(TH-.3)/sect, j = (i+1)%3;
      strut(M.galv, leg(i,y0), leg(i,y1), .065);
      strut(M.galv, leg(i,y1), leg(j,y1), .028);
      strut(M.galv, leg(i,y0), leg(j,y1), .022);
      strut(M.galv, leg(j,y0), leg(i,y1), .022);
    }
    for (const y of [TH-.4, TH-3.8]) for (let i = 0; i < 3; i++) {   // sector antenna arrays
      const a = i/3*Math.PI*2 + Math.PI/3, ax = tx+Math.cos(a)*1.05, az = tz+Math.sin(a)*1.05;
      strut(M.galv, [tx, y, tz], [ax, y, az], .035);
      add(M.white, roundGeo(.22, 1.5, .13).rotateY(-a+Math.PI/2).translate(ax, y, az));
    }
    for (const [y, a] of [[15, 1.2], [12.5, -2]]) {                 // microwave dishes
      add(M.white, cylGeo(.55,.55,.22,0,0,0,24).rotateX(Math.PI/2).rotateY(a).translate(tx+Math.sin(a)*.95, y, tz+Math.cos(a)*.95));
    }
    strut(M.galv, [tx, TH, tz], [tx, TH+3.2, tz], .045);
    for (const dx of [-.45, .45]) { strut(M.galv, [tx, TH, tz], [tx+dx, TH, tz], .03); strut(M.galv, [tx+dx, TH, tz], [tx+dx, TH+1.8, tz], .018); }
    add(M.beacon, new THREE.SphereGeometry(.14, 14, 10).translate(tx, TH+3.32, tz));
    const bl = new THREE.PointLight('#ff2418', 0, 25, 2); bl.position.set(tx, TH+3.4, tz);
    exteriorLights.add(bl); beaconLights.push(bl);
    // Chain-link enclosure and equipment shelter
    const R = 3.2;
    for (const [ax, az, bx, bz] of [[-R,-R,R,-R],[R,-R,R,R],[R,R,-R,R],[-R,R,-R,-R]]) {
      const len = Math.hypot(bx-ax, bz-az), mx = tx+(ax+bx)/2, mz = tz+(az+bz)/2;
      plane(M.chain, len, 1.9, mx, 1.0, mz, az === bz ? 0 : Math.PI/2);
      for (let i = 0; i <= 3; i++) cyl(M.galv, .04,.04,2.1, tx+ax+(bx-ax)*i/3, 1.05, tz+az+(bz-az)*i/3, 8);
      strut(M.galv, [tx+ax, 2, tz+az], [tx+bx, 2, tz+bz], .028);
      collide(Math.min(tx+ax,tx+bx)-.05, Math.max(tx+ax,tx+bx)+.05, Math.min(tz+az,tz+bz)-.05, Math.max(tz+az,tz+bz)+.05, 0, 2.1);
    }
    solidBox(M.galv, 1.3, 1.5, .8, tx+2.1, .75, tz+1.8, .05);

    // Utility pole and sagging lines
    const px = 15.5, pz = 3;
    cyl(M.pole, .14,.2,11, px, 5.5, pz); collide(px-.2, px+.2, pz-.2, pz+.2, 0, 11);
    for (const y of [10.6, 9.7]) {
      box(M.pole, .12, .13, 2.3, px, y, pz);
      for (const dz of [-1,-.4,.4,1]) {
        cyl(M.blue, .045,.06,.14, px, y+.14, pz+dz, 8);
        for (const ex of [-28, 40]) {
          const pts = [0,.25,.5,.75,1].map(t => new THREE.Vector3(px+(ex-px)*t, y+.2-Math.sin(t*Math.PI)*.7, pz+dz));
          add(M.black, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 32, .012, 4));
        }
      }
    }
    cyl(M.galv, .32,.32,.85, px-.4, 8.5, pz);

    // Ground, parking stripes, wheel stops, sign, delineators
    walk(M.gravel, boxGeo(40, .1, 34, 0, -.045, -2), 'gravel');
    walk(M.asphalt, boxGeo(34, .1, 10, 0, -.033, 10), 'parking');
    for (let x = -15; x <= 15; x += 3) box(M.paintLine, .1, .006, 3.4, x, .022, 11.6);
    for (let x = -13.5; x <= -3; x += 3) rbox(M.concrete, 1.8, .14, .25, x, .08, 12.6);
    for (const x of [-16.6, -15.4]) cyl(M.galv, .045,.045,1.4, x, .7, 14.3);
    box(M.darkTrim, 1.8, .7, .05, -16, 1.4, 14.3); plane(M.roadSign, 1.72, .62, -16, 1.4, 14.33);
    for (let x = -18; x <= 18; x += 4) {
      cyl(M.white, .065,.065,.9, x, .45, 15.4, 10); cyl(M.yellow, .07,.07,.1, x, .8, 15.4, 10);
      collide(x-.07, x+.07, 15.33, 15.47, 0, .9);
    }
    cone(-2.4, 8.2); cone(-1.5, 9.1); cone(4.2, 7.1); cone(9.9, -2.5);
    solidBox(M.olive, 2.1, 1.25, 1.2, 12, .68, -5, .08); rbox(M.black, 2.18, .08, 1.28, 12, 1.34, -5);
    // Flagless site bench by the entry
    for (const dz of [-.17, 0, .17]) rbox(M.wood, 1.7, .05, .14, -2.4, .48, 5.55+dz);
    for (const x of [-3.1, -1.7]) box(M.frame, .08, .46, .45, x, .23, 5.55);
    collide(-3.25, -1.55, 5.3, 5.8, 0, .6);
  }

  if (opt.includeRoad) {
    walk(M.asphalt, boxGeo(70, .1, 8, 0, -.02, 19.8), 'road');
    for (const z of [16.2, 23.4]) box(M.paintLine, 70, .006, .13, 0, .034, z);
    for (const z of [19.68, 19.92]) box(M.yellow, 70, .006, .11, 0, .035, z);
  }

  /* ───── Patrol cruisers ───── */
  function cruiser(x, z, ry) {
    const mtx = new THREE.Matrix4().makeRotationY(ry).setPosition(x, .02, z);
    const put = (mat, g) => add(mat, g.applyMatrix4(mtx));
    const profile = (pts, width, bevel) => {
      const s = new THREE.Shape(); s.moveTo(...pts[0]); pts.slice(1).forEach(p => s.lineTo(...p)); s.closePath();
      return new THREE.ExtrudeGeometry(s, { depth: width-2*bevel, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 4 })
        .translate(0, 0, -(width-2*bevel)/2);
    };
    // body with real wheel-arch cut-outs (front = +X)
    const s = new THREE.Shape(); s.moveTo(-2.4, .48);
    s.lineTo(-1.94, .36); s.absarc(-1.5, .36, .44, Math.PI, 0, true);
    s.lineTo(1.06, .36); s.absarc(1.5, .36, .44, Math.PI, 0, true);
    [[2.38,.45],[2.42,.7],[2.2,.86],[1.05,1.0],[-1.7,1.05],[-2.4,.96]].forEach(p => s.lineTo(...p));
    s.closePath();
    put(M.black, new THREE.ExtrudeGeometry(s, { depth: 1.74, bevelThickness: .09, bevelSize: .055, bevelSegments: 4, curveSegments: 16 }).translate(0, 0, -.87));
    put(M.carGlass, profile([[-1.65,1.04],[1.1,1.0],[.42,1.56],[-1.05,1.57]], 1.68, .07));
    put(M.white, profile([[-1.08,1.55],[.45,1.54],[.25,1.65],[-.9,1.67]], 1.66, .05));
    for (const side of [-1, 1]) {
      const zs = side*.972;
      put(M.white, roundGeo(2.0, .52, .025, -.12, .72, zs*.985, .01));           // white doors
      for (const dx of [-1.11, -.12, .87]) put(M.frame, roundGeo(.012, .5, .006, dx, .72, zs+side*.004));
      for (const dx of [-.4, .58]) put(M.chrome, roundGeo(.16, .035, .03, dx, .9, zs+side*.012));
      put(M.decal, new THREE.PlaneGeometry(1.6, .25).rotateY(side > 0 ? 0 : Math.PI).translate(-.12, .7, zs+side*.006));
      put(M.black, strutGeo([-.3,1.03,side*.85],[-.3,1.57,side*.82],.035));        // B pillar
      put(M.black, roundGeo(.2, .15, .26, 1.0, 1.1, side*1.04, .05));              // mirrors
      put(M.porchLamp, roundGeo(.06, .14, .38, 2.42, .7, side*.66));
      put(M.barRed, roundGeo(.06, .15, .4, -2.44, .82, side*.67));
      for (const wx of [-1.5, 1.5]) {
        const wheel = (mat, g) => put(mat, g.rotateX(Math.PI/2).translate(wx, .36, side*.86));
        wheel(M.rubber, cylGeo(.36,.36,.27,0,0,0,32));
        put(M.chrome, new THREE.TorusGeometry(.22, .025, 8, 28).translate(wx, .36, side*1.0));
        wheel(M.darkTrim, cylGeo(.22,.22,.28,0,0,0,24));
        wheel(M.chrome, cylGeo(.07,.07,.31,0,0,0,12));
        for (let k = 0; k < 6; k++) put(M.chrome, roundGeo(.4,.035,.02).rotateZ(k*Math.PI/6).translate(wx, .36, side*1.005));
      }
    }
    put(M.black, roundGeo(.32, .08, 1.3, -.25, 1.72, 0));                          // light bar
    put(M.barRed, roundGeo(.28, .12, .55, -.25, 1.81, -.34, .05));
    put(M.barBlue, roundGeo(.28, .12, .55, -.25, 1.81, .34, .05));
    for (const dz of [-.55, .55]) put(M.black, strutGeo([2.56,.35,dz],[2.56,.93,dz],.035)); // push bar
    for (const y of [.55, .85]) put(M.black, strutGeo([2.57,y,-.75],[2.57,y,.75],.03));
    for (let i = 0; i < 4; i++) put(M.darkTrim, roundGeo(.03,.03,.75, 2.47, .52+i*.06, 0));
    put(M.white, roundGeo(.02,.16,.34, 2.49,.45,0)); put(M.white, roundGeo(.02,.16,.34, -2.47,.66,0));
    put(M.unit, new THREE.PlaneGeometry(.7,.22).rotateY(-Math.PI/2).translate(-2.463,.86,0));
    put(M.black, strutGeo([-1.9,1.04,.6],[-2.0,1.8,.6],.012));
    const b = new THREE.Box3(new THREE.Vector3(-2.5,0,-1.05), new THREE.Vector3(2.65,1.8,1.05)).applyMatrix4(mtx);
    localBoxes.push(b);
  }
  if (opt.includeVehicles) {
    cruiser(-13.2, 6.3, .12);
    cruiser(7.6, 8.8, Math.PI + .12);
    cruiser(11.4, 7.6, -Math.PI/2 - .35);
    cruiser(14.6, 9.4, -Math.PI/2 - .35);
  }

  /* ───── Pine backdrop (instanced) ───── */
  if (opt.includeTrees) {
    const rnd = rng(99), tiers = [];
    for (let i = 0; i < 9; i++) {
      const g = new THREE.ConeGeometry(2.0-i*.19, 1.5, 11, 3, true), p = g.attributes.position;
      for (let v = 0; v < p.count; v++) {
        const k = .75 + .4*Math.abs(Math.sin(p.getX(v)*7.3 + p.getZ(v)*11.1));
        p.setX(v, p.getX(v)*k); p.setZ(v, p.getZ(v)*k);
      }
      g.computeVertexNormals(); tiers.push(g.rotateY(i*.7).translate(0, 2+i*.7, 0));
    }
    const crownMat = M.pine.clone(); crownMat.side = THREE.DoubleSide;
    const spots = [];
    for (let i = 0; i < 110; i++) spots.push([-34 + rnd()*68, -20 - rnd()*16, .65 + rnd()*.65]);
    for (const [geo, mat] of [[mergeGeometries(tiers), crownMat], [cylGeo(.12,.26,3.4,0,1.7,0,8), M.bark]]) {
      const inst = new THREE.InstancedMesh(geo, mat, spots.length), d = new THREE.Object3D();
      spots.forEach(([x, z, s], i) => { d.position.set(x, 0, z); d.scale.setScalar(s); d.updateMatrix(); inst.setMatrixAt(i, d.matrix); });
      inst.castShadow = true; root.add(inst);
    }
  }

  /* ───── Lights ───── */
  for (const [x, z] of [[1,2.6],[-6,1.8],[-6,-2.4],[7,2.6],[.6,-2.6],[7,-2.5]]) {
    rbox(M.frame, 1.25, .05, .42, x, F+3.18, z); box(M.ceilingLamp, 1.16, .02, .34, x, F+3.145, z);
    const l = new THREE.PointLight('#ffeed4', 10, 9, 1.8); l.position.set(x, F+2.85, z);
    l.userData.base = 12; interiorLights.add(l); lights.interior.push(l);
  }
  for (const [x, y, z, power] of [[1, 2.35, 5.6, 12], [1.6, 2.2, -5.5, 8]]) {
    const l = new THREE.PointLight('#ffc273', 0, 9, 2); l.position.set(x, y, z);
    l.userData.base = power; exteriorLights.add(l); lights.exterior.push(l);
  }
  for (const s of [-1, 1]) {      // eave floodlights over the lot
    const x = s*8.3;
    rbox(M.frame, .34, .2, .2, x, TOP-.3, D/2+.18); plane(M.porchLamp, .28, .14, x, TOP-.3, D/2+.285);
    const l = new THREE.SpotLight('#ffe2b0', 0, 28, .9, .5, 1.6);
    l.position.set(x, TOP-.3, D/2+.4); l.target.position.set(x+s*2, 0, 13);
    l.userData.base = 120; exteriorLights.add(l, l.target); lights.exterior.push(l);
  }

  /* ───── Merge static batches ───── */
  for (const [mat, list] of batches) {
    const mesh = new THREE.Mesh(mergeGeometries(list), mat);
    mesh.castShadow = !mat.transparent; mesh.receiveShadow = true; root.add(mesh);
    list.forEach(g => g.dispose());
  }

  /* ───── Placement, collisions, API ───── */
  root.position.copy(opt.position); root.rotation.y = opt.rotationY;
  scene.add(root);

  function updateTransform() {
    root.updateMatrixWorld(true);
    colliders.length = 0;
    const q = root.rotation.y / (Math.PI/2), square = Math.abs(q - Math.round(q)) < 1e-4;
    for (const b of localBoxes) {
      // For odd angles, subdivide long walls so their world AABBs stay tight
      const nx = square ? 1 : Math.max(1, Math.ceil((b.max.x-b.min.x)/.35));
      const nz = square ? 1 : Math.max(1, Math.ceil((b.max.z-b.min.z)/.35));
      const sx = (b.max.x-b.min.x)/nx, sz = (b.max.z-b.min.z)/nz;
      for (let i = 0; i < nx; i++) for (let k = 0; k < nz; k++) {
        const c = b.clone();
        c.min.x = b.min.x+i*sx; c.max.x = c.min.x+sx; c.min.z = b.min.z+k*sz; c.max.z = c.min.z+sz;
        colliders.push(c.applyMatrix4(root.matrixWorld));
      }
    }
    for (const d of doors) {
      if (d.t < .15) d.box.copy(d.localBox).applyMatrix4(root.matrixWorld); else d.box.makeEmpty();
      colliders.push(d.box);
    }
  }
  updateTransform();

  function toggleDoor(door, playerPos) {
    if (door.target === 1 && playerPos) {       // never close a door on the player
      const p = root.worldToLocal(playerPos.clone());
      if (Math.hypot(p.x - door.center.x, p.z - door.center.z) < .75) return false;
    }
    door.target = door.target ? 0 : 1;
    door.pivot.userData.open = !!door.target;
    return true;
  }
  function interact(object, playerPos) {
    let o = object;
    while (o && o.userData.interactive !== 'door') o = o.userData.doorRoot || o.parent;
    return o ? toggleDoor(o.userData.door, playerPos) : false;
  }

  let night = 0, time = 0;
  function setNight(f) {
    night = THREE.MathUtils.clamp(f, 0, 1);
    lights.interior.forEach(l => l.intensity = l.userData.base * (.45 + .55*night));
    lights.exterior.forEach(l => l.intensity = l.userData.base * night);
    M.porchLamp.emissiveIntensity = .05 + 2.5*night;
    M.ceilingLamp.emissiveIntensity = .8 + .8*night;
    M.screen.emissiveIntensity = .6 + .5*night;
  }
  const setTimeOfDay = hour => setNight(Math.max(
    THREE.MathUtils.smoothstep(hour, 17, 19.5), 1 - THREE.MathUtils.smoothstep(hour, 5, 7.5)));
  setNight(0);

  function update(dt) {
    time += dt;
    for (const d of doors) {
      if (d.t === d.target) continue;
      d.t = THREE.MathUtils.clamp(d.t + Math.sign(d.target - d.t) * dt * 1.6, 0, 1);
      const e = d.t*d.t*(3 - 2*d.t);
      if (d.slide) d.pivot.position[d.axis] = d.start[d.axis] + e * d.w;
      else d.pivot.rotation.y = d.base + d.swing * e * Math.PI * .52;
      if (d.t < .15) d.box.copy(d.localBox).applyMatrix4(root.matrixWorld); else d.box.makeEmpty();
    }
    const on = (time % 1.6) < .5;
    M.beacon.emissiveIntensity = on ? 2 + 3*night : .15;
    beaconLights.forEach(l => l.intensity = on ? 30*night : 0);
  }

  function dispose() {
    scene.remove(root);
    const mats = new Set();
    root.traverse(o => { o.geometry?.dispose(); if (o.material) mats.add(o.material); });
    mats.forEach(m => { for (const v of Object.values(m)) if (v?.isTexture) v.dispose(); m.dispose(); });
  }

  return { group: root, colliders, walkables, doors, pickables, lights, materials: M,
    interact, toggleDoor, update, setNight, setTimeOfDay, updateTransform, dispose };
}