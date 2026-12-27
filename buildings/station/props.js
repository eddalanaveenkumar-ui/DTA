import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Kit, V } from './kit.js';
import { hash, textTexture, needleTexture } from './textures.js';

/* ---------- pickable props (origin at base) ---------- */
const BUILDERS = {
  crate(k, M) {
    k.rbox(M.interior, 0.6, 0.55, 0.6, 0, 0.275, 0);
    for (const s of [-1, 1]) {
      for (const y of [0.05, 0.5]) { k.rbox(M.trim, 0.63, 0.08, 0.03, 0, y, s * 0.305); k.rbox(M.trim, 0.03, 0.08, 0.63, s * 0.305, y, 0); }
      k.beam(M.trim, [-0.27, 0.08, s * 0.31], [0.27, 0.47, s * 0.31], 0.02, 0.07);
    }
  },
  cone(k, M) {
    k.rbox(M.black, 0.4, 0.04, 0.4, 0, 0.02, 0);
    k.cyl(M.orange, 0.035, 0.15, 0.62, 0, 0.35, 0);
    k.cyl(M.white, 0.079, 0.102, 0.12, 0, 0.38, 0);
  },
  extinguisher(k, M) {
    k.cyl(M.red, 0.1, 0.1, 0.48, 0, 0.24, 0);
    k.cyl(M.red, 0.04, 0.1, 0.06, 0, 0.51, 0);
    k.cyl(M.chrome, 0.03, 0.03, 0.08, 0, 0.57, 0);
    k.rbox(M.black, 0.15, 0.025, 0.04, 0.04, 0.62, 0);
    k.beam(M.rubber, [0.02, 0.58, 0], [0.13, 0.28, 0], 0.025, 0.025);
    k.rbox(M.white, 0.1, 0.14, 0.01, 0, 0.27, 0.1);
  },
  chair(k, M) {
    for (const x of [-0.19, 0.19]) for (const z of [-0.19, 0.19]) k.rbox(M.trim, 0.05, 0.45, 0.05, x, 0.225, z);
    k.rbox(M.interior, 0.46, 0.06, 0.46, 0, 0.47, 0);
    for (const x of [-0.19, 0.19]) k.rbox(M.trim, 0.05, 0.5, 0.05, x, 0.73, -0.2);
    for (const y of [0.72, 0.9]) k.rbox(M.interior, 0.42, 0.1, 0.035, 0, y, -0.2);
  },
  barrel(k, M) {
    k.cyl(M.redWood, 0.29, 0.29, 0.88, 0, 0.44, 0, { seg: 24 });
    for (const y of [0.04, 0.29, 0.59, 0.85]) k.cyl(M.metal, 0.305, 0.305, 0.04, 0, y, 0, { seg: 24 });
  },
  jerrycan(k, M) {
    k.rbox(M.red, 0.34, 0.44, 0.17, 0, 0.22, 0, 0.05);
    k.rbox(M.black, 0.2, 0.05, 0.05, -0.02, 0.48, 0);
    k.cyl(M.black, 0.03, 0.03, 0.09, 0.12, 0.48, 0);
  },
  toolbox(k, M) {
    k.rbox(M.red, 0.55, 0.22, 0.26, 0, 0.11, 0);
    k.beam(M.chrome, [-0.16, 0.29, 0], [0.16, 0.29, 0], 0.035, 0.03);
    for (const x of [-0.16, 0.16]) k.rbox(M.chrome, 0.03, 0.08, 0.035, x, 0.25, 0);
  },
  helmet(k, M) {
    const g = new THREE.SphereGeometry(0.15, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2); g.translate(0, 0.02, 0); k.geo(M.yellow, g);
    k.cyl(M.yellow, 0.19, 0.19, 0.02, 0, 0.015, 0);
    k.rbox(M.black, 0.09, 0.07, 0.015, 0, 0.09, 0.145);
  },
  hose(k, M) {
    for (let r = 0.09; r < 0.27; r += 0.045) {
      const g = new THREE.TorusGeometry(r, 0.024, 8, 32); g.rotateX(Math.PI / 2); g.translate(0, 0.03, 0); k.geo(M.tan, g);
    }
    k.cyl(M.chrome, 0.035, 0.035, 0.09, 0.27, 0.035, 0.03, { rx: Math.PI / 2 });
  },
  shovel(k, M) {
    k.cyl(M.interior, 0.022, 0.022, 1.2, 0, 0.85, 0);
    k.rbox(M.metal, 0.22, 0.3, 0.025, 0, 0.15, 0, 0.01);
    k.rbox(M.trim, 0.14, 0.035, 0.035, 0, 1.46, 0);
  },
  pulaski(k, M) {
    k.cyl(M.yellow, 0.022, 0.025, 0.95, 0, 0.475, 0);
    k.rbox(M.metal, 0.2, 0.09, 0.035, 0.09, 0.92, 0);
    k.rbox(M.metal, 0.14, 0.025, 0.09, -0.08, 0.92, 0);
  },
  pump(k, M) {   // wildland backpack water pump
    k.rbox(M.yellow, 0.36, 0.48, 0.18, 0, 0.24, 0, 0.08);
    for (const x of [-0.1, 0.1]) k.rbox(M.black, 0.04, 0.4, 0.015, x, 0.25, 0.097);
    k.cyl(M.chrome, 0.018, 0.018, 0.5, 0.22, 0.27, 0);
  },
  radio(k, M) {
    k.rbox(M.black, 0.08, 0.17, 0.045, 0, 0.085, 0);
    k.cyl(M.black, 0.008, 0.008, 0.12, -0.022, 0.23, 0, { seg: 6 });
    k.rbox(M.screen, 0.055, 0.03, 0.005, 0, 0.12, 0.025);
  },
  mug(k, M) {
    k.cyl(M.white, 0.04, 0.037, 0.1, 0, 0.05, 0);
    const g = new THREE.TorusGeometry(0.028, 0.008, 6, 14); g.translate(0.045, 0.05, 0); k.geo(M.white, g);
  },
};
export function makeProp(type, M, x, y, z, ry = 0) {
  const k = new Kit(); BUILDERS[type](k, M);
  const g = k.build(new THREE.Group());
  g.name = type; g.position.set(x, y, z); g.rotation.y = ry;
  Object.assign(g.userData, { pickable: true, type });
  return g;
}

/* ---------- red brush truck (nose = local +X) ---------- */
export function makeTruck(M, unit) {
  const k = new Kit(), g = new THREE.Group();
  k.rbox(M.black, 5.1, 0.22, 1.3, -0.05, 0.62, 0);
  for (const x of [-1.75, 1.8]) {
    k.cyl(M.black, 0.08, 0.08, 1.8, x, 0.48, 0, { rx: Math.PI / 2 });
    for (const s of [-1, 1]) {
      const z = s * 0.97;
      k.cyl(M.rubber, 0.48, 0.48, 0.34, x, 0.48, z, { rx: Math.PI / 2, seg: 28 });
      k.cyl(M.chrome, 0.27, 0.27, 0.36, x, 0.48, z, { rx: Math.PI / 2, seg: 20 });
      k.cyl(M.black, 0.1, 0.1, 0.4, x, 0.48, z, { rx: Math.PI / 2 });
      for (let a = 0; a < 24; a++) {   // tread blocks
        const t = a / 24 * Math.PI * 2;
        k.beam(M.rubber, [x + Math.cos(t) * 0.485, 0.48 + Math.sin(t) * 0.485, z - 0.16], [x + Math.cos(t) * 0.485, 0.48 + Math.sin(t) * 0.485, z + 0.16], 0.05, 0.035);
      }
      const arc = [];
      for (let a = 0; a <= 8; a++) arc.push([x + Math.cos(a / 8 * Math.PI) * 0.66, 0.48 + Math.sin(a / 8 * Math.PI) * 0.66]);
      for (let a = 8; a >= 0; a--) arc.push([x + Math.cos(a / 8 * Math.PI) * 0.55, 0.48 + Math.sin(a / 8 * Math.PI) * 0.55]);
      k.prism('z', arc, s * 0.82, s * 1.14, M.black);
    }
  }
  // hood, grille, bumper
  k.rbox(M.red, 1.35, 0.55, 1.9, 1.98, 1.12, 0, 0.12);
  k.rbox(M.black, 0.06, 0.42, 1.2, 2.67, 1.08, 0);
  for (let i = 0; i < 4; i++) k.rbox(M.chrome, 0.03, 0.03, 1.18, 2.71, 0.94 + i * 0.1, 0);
  k.rbox(M.chrome, 0.26, 0.24, 2.08, 2.78, 0.72, 0, 0.06);
  for (const z of [-0.5, 0.5]) k.beam(M.black, [2.95, 0.68, z], [2.95, 1.4, z], 0.07, 0.07);
  k.beam(M.black, [2.95, 1.4, -0.5], [2.95, 1.4, 0.5], 0.07, 0.07);
  for (const z of [-0.76, 0.76]) { k.rbox(M.white, 0.05, 0.2, 0.28, 2.67, 1.16, z); k.rbox(M.orange, 0.05, 0.08, 0.2, 2.67, 0.98, z); }
  // cab: lower body, glazed greenhouse, roof
  k.rbox(M.red, 1.65, 0.68, 2.0, 0.5, 1.08, 0, 0.08);
  k.prism('z', [[-0.27, 1.42], [1.28, 1.42], [0.92, 2.08], [-0.27, 2.08]], -0.94, 0.94, M.glass);
  k.rbox(M.red, 1.3, 0.12, 2.0, 0.33, 2.13, 0, 0.05);
  for (const s of [-0.95, 0.95]) {
    k.beam(M.red, [1.3, 1.42, s], [0.93, 2.1, s], 0.09, 0.1);
    for (const x of [-0.27, 0.45]) k.beam(M.red, [x, 1.4, s], [x, 2.1, s], 0.09, 0.1);
    k.rbox(M.chrome, 0.14, 0.03, 0.03, 0.1, 1.25, s * 1.07);
    k.rbox(M.black, 0.1, 0.3, 0.18, 1.3, 1.6, s * 1.3);
    k.beam(M.black, [1.22, 1.45, s], [1.3, 1.5, s * 1.3], 0.03, 0.03);
    k.rbox(M.chrome, 1.6, 0.07, 0.25, 0.45, 0.6, s * 1.03);
    k.rbox(M.white, 3.9, 0.07, 0.015, -0.2, 0.93, s * 1.085, 0.005);
  }
  for (const z of [-0.45, 0.45]) k.rbox(M.black, 0.35, 0.4, 0.45, 0.2, 1.55, z, 0.08);  // seats
  // light bar
  k.rbox(M.black, 0.35, 0.07, 1.55, 0.45, 2.23, 0);
  for (let i = 0; i < 6; i++) k.rbox(i === 2 || i === 3 ? M.white : M.beacon, 0.26, 0.13, 0.22, 0.45, 2.33, -0.6 + i * 0.24);
  // utility body with compartments
  for (const s of [-1, 1]) {
    k.rbox(M.red, 2.3, 0.78, 0.5, -1.55, 1.18, s * 0.82, 0.04);
    for (const x of [-2.3, -1.55, -0.8]) {
      k.rbox(M.red, 0.68, 0.64, 0.02, x, 1.18, s * 1.08, 0.008);
      k.rbox(M.chrome, 0.16, 0.035, 0.03, x, 1.34, s * 1.1);
    }
    k.beam(M.chrome, [-2.65, 1.85, s * 1.0], [-0.45, 1.85, s * 1.0], 0.04, 0.04);
    for (const x of [-2.65, -1.55, -0.45]) k.beam(M.chrome, [x, 1.55, s * 1.0], [x, 1.85, s * 1.0], 0.04, 0.04);
  }
  k.rbox(M.metal, 2.3, 0.1, 1.15, -1.55, 0.9, 0);
  k.rbox(M.white, 1.3, 0.65, 1.0, -1.1, 1.28, 0, 0.18);                 // water tank
  k.cyl(M.tan, 0.3, 0.3, 0.65, -2.2, 1.35, 0, { rx: Math.PI / 2 });      // hose reel
  for (const z of [-0.36, 0.36]) k.cyl(M.black, 0.4, 0.4, 0.05, -2.2, 1.35, z, { rx: Math.PI / 2 });
  k.rbox(M.chrome, 0.25, 0.18, 2.1, -2.82, 0.65, 0);
  for (const z of [-0.85, 0.85]) k.rbox(M.beacon, 0.05, 0.22, 0.14, -2.73, 1.2, z);
  k.build(g);
  const tex = textTexture([`FOREST FIRE  ${unit}`], { w: 1024, h: 128, color: '#f5f0e0', font: 'Arial' });
  const mat = new THREE.MeshStandardMaterial({ map: tex, transparent: true, roughness: 0.4, depthWrite: false });
  for (const s of [-1, 1]) {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(1.35, 0.17), mat);
    p.position.set(0.55, 1.15, s * 1.012); if (s < 0) p.rotation.y = Math.PI; g.add(p);
  }
  return g;
}

/* ---------- ponderosa pines (instanced), shrubs, rocks, grass ---------- */
export function makeLandscape(M) {
  const group = new THREE.Group(), trunkSpots = [];
  const trunkG = new THREE.CylinderGeometry(0.07, 0.3, 14, 12); trunkG.translate(0, 7, 0);
  { const uv = trunkG.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 1.6, uv.getY(i) * 14); }
  const cards = [];
  for (let i = 0; i < 170; i++) {
    const t = i / 170, y = 3.8 + t * 10.4, len = (1 - t) * 2.8 + 0.6 + hash(i, 1) * 0.5;
    const c = new THREE.PlaneGeometry(len, len * 0.75);
    c.rotateX(-Math.PI / 2 + (hash(i, 2) - 0.5) * 1.3);
    c.translate(len / 2, 0, 0);
    c.rotateZ(-0.28 + t * 0.55);
    c.rotateY(i * 2.39996);
    c.translate(0, y, 0);
    cards.push(c);
  }
  for (let r = 0; r < 3; r++) { const c = new THREE.PlaneGeometry(1.6, 1); c.rotateZ(Math.PI / 2); c.rotateY(r * 1.05); c.translate(0, 14, 0); cards.push(c); }
  const leafG = mergeGeometries(cards);
  const leafM = new THREE.MeshStandardMaterial({ map: needleTexture(), alphaTest: 0.35, side: THREE.DoubleSide, roughness: 0.95 });

  const spots = [[-17, 4], [-15, -4], [-18, -12], [-11, -13], [-4, -15], [3, -13], [10, -15], [14, -8], [16, -1], [18, 7], [15, -17],
    [-23, -2], [-21, 11], [23, -9], [22, 15], [-8, -22], [6, -23], [-16, 15], [26, 3], [-27, -15], [27, -20], [0, -28], [12, -27], [-19, -24]];
  const trunks = new THREE.InstancedMesh(trunkG, M.bark, spots.length);
  const leaves = new THREE.InstancedMesh(leafG, leafM, spots.length);
  const d = new THREE.Object3D();
  spots.forEach(([x, z], i) => {
    const s = 0.7 + hash(i, 9) * 0.55;
    d.position.set(x, 0, z); d.scale.setScalar(s); d.rotation.set(0, hash(i, 3) * 6.28, 0); d.updateMatrix();
    trunks.setMatrixAt(i, d.matrix); leaves.setMatrixAt(i, d.matrix);
    trunkSpots.push([x, z, 0.3 * s]);
  });
  trunks.castShadow = leaves.castShadow = true;
  leaves.customDepthMaterial = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: leafM.map, alphaTest: 0.35 });
  group.add(trunks, leaves);

  const k = new Kit();
  const blob = (m, x, y, z, r, sy, seed) => {
    const g = new THREE.IcosahedronGeometry(r, 1), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const v = V(p.getX(i), p.getY(i), p.getZ(i));
      const n = 0.75 + hash(Math.round(v.x * 97) + seed, Math.round(v.y * 89 + v.z * 71)) * 0.5;
      p.setXYZ(i, v.x * n, v.y * n * sy, v.z * n);
    }
    g.computeVertexNormals(); g.translate(x, y, z); k.geo(m, g);
  };
  [[-13, 6], [-12.6, -7], [-13.5, 1], [8, -8], [9, 1], [-6, -10], [12, 5], [-10, 10]].forEach(([x, z], i) => {
    for (let j = 0; j < 7; j++) blob(M.bush, x + (hash(i, j) - 0.5) * 1.6, 0.3, z + (hash(j, i + 9) - 0.5) * 1.6, 0.3 + hash(i + j, 4) * 0.3, 0.85, i * 10 + j);
  });
  [[-11, 7.5, .65], [-10, 8.3, .35], [-12.3, 8, .45], [11, 14, .4], [-7, 12, .25], [13, 8, .55]].forEach(([x, z, r], i) => blob(M.rock, x, r * 0.35, z, r, 0.7, i));
  k.build(group);

  const blade = new THREE.ConeGeometry(0.025, 0.38, 3, 1, true); blade.translate(0, 0.19, 0);
  const grass = new THREE.InstancedMesh(blade, M.grass, 3500);
  let n = 0;
  for (let i = 0; n < 3500; i++) {
    const c = Math.floor(i / 7), x = (hash(c, 1) - 0.5) * 48 + (hash(i, 2) - 0.5) * 0.4, z = (hash(c, 3) - 0.5) * 48 + (hash(i, 4) - 0.5) * 0.4;
    if ((x > -12.5 && x < 7 && z > -8 && z < 8.5) || (x > -5 && x < 13 && z >= 8)) continue;
    d.position.set(x, 0, z); d.scale.setScalar(0.5 + hash(i, 5)); d.rotation.set((hash(i, 6) - 0.5) * 0.7, hash(i, 7) * 6, (hash(i, 8) - 0.5) * 0.7); d.updateMatrix();
    grass.setMatrixAt(n++, d.matrix);
  }
  group.add(grass);
  return { group, trunkSpots };
}

/* ---------- dirt / gravel apron with soft edge ---------- */
export function makeApron(M) {
  const geo = new THREE.CircleGeometry(27, 64); geo.rotateX(-Math.PI / 2);
  const uv = geo.attributes.uv, p = geo.attributes.position;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, p.getX(i), -p.getZ(i));
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const x = c.getContext('2d'), gr = x.createRadialGradient(128, 128, 80, 128, 128, 127);
  gr.addColorStop(0, '#fff'); gr.addColorStop(1, '#000'); x.fillStyle = gr; x.fillRect(0, 0, 256, 256);
  const alpha = new THREE.CanvasTexture(c);
  alpha.repeat.set(1 / 54, 1 / 54); alpha.offset.set(0.5, 0.5);
  const mat = M.dirt.clone(); mat.alphaMap = alpha; mat.transparent = true;
  const mesh = new THREE.Mesh(geo, mat); mesh.position.y = 0.015; mesh.receiveShadow = true;
  return mesh;
}