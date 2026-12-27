import * as THREE from 'three';
import { Kit } from './hq-kit.js';
import { rng, textMaterial } from './hq-textures.js';

/* =================== PICKABLE PROPS (origin at base) =================== */
const PICKABLES = {
  chair(k) {
    k.box('fabric', 0.48, 0.08, 0.48, 0, 0.48, 0, { bevel: 0.03 });
    k.box('fabric', 0.46, 0.42, 0.07, 0, 0.82, -0.22, { bevel: 0.03 });
    for (const x of [-0.2, 0.2]) for (const z of [-0.2, 0.2]) k.cyl('frame', 0.02, 0.02, 0.46, x, 0.23, z, { seg: 8 });
    for (const x of [-0.2, 0.2]) k.rod('frame', [x, 0.46, -0.22], [x, 0.8, -0.24], 0.018);
  },
  cone(k) {
    k.box('rubber', 0.38, 0.05, 0.38, 0, 0.025, 0, { bevel: 0.015 });
    k.cyl('orange', 0.035, 0.14, 0.62, 0, 0.36, 0);
    k.cyl('white', 0.078, 0.097, 0.11, 0, 0.4, 0);
  },
  extinguisher(k) {
    k.cyl('red', 0.09, 0.09, 0.46, 0, 0.23, 0);
    k.geo('red', new THREE.SphereGeometry(0.09, 12, 8, 0, 6.3, 0, 1.6), { p: [0, 0.46, 0] });
    k.cyl('frame', 0.025, 0.035, 0.09, 0, 0.58, 0);
    k.box('black', 0.13, 0.025, 0.035, 0.03, 0.63, 0);
    k.rod('rubber', [0, 0.57, 0.02], [0.11, 0.25, 0.06], 0.012);
    k.box('white', 0.09, 0.14, 0.008, 0, 0.27, 0.09);
  },
  evidence(k) {
    k.box('cardboard', 0.42, 0.28, 0.34, 0, 0.14, 0, { bevel: 0.008 });
    k.box('cardboard', 0.45, 0.06, 0.37, 0, 0.3, 0, { bevel: 0.008 });
    k.box('white', 0.18, 0.11, 0.004, 0, 0.15, 0.172);
    k.box('red', 0.452, 0.012, 0.05, 0, 0.332, 0);
  },
  crate(k) {
    k.box('wood', 0.6, 0.6, 0.6, 0, 0.3, 0, { bevel: 0.01 });
    for (const y of [0.04, 0.56]) for (const s of [-0.3, 0.3]) {
      k.box('frame', 0.62, 0.05, 0.025, 0, y, s); k.box('frame', 0.025, 0.05, 0.62, s, y, 0);
    }
  },
  barrel(k) {
    k.cyl('blue', 0.29, 0.29, 0.88, 0, 0.44, 0, { seg: 24 });
    for (const y of [0.03, 0.29, 0.59, 0.86])
      k.geo('frame', new THREE.TorusGeometry(0.292, 0.016, 8, 24), { p: [0, y, 0], r: [Math.PI / 2, 0, 0] });
  },
  trashcan(k) {
    k.cyl('frame', 0.24, 0.2, 0.75, 0, 0.375, 0);
    k.cyl('steel', 0.26, 0.26, 0.05, 0, 0.77, 0);
    k.cyl('black', 0.13, 0.13, 0.01, 0, 0.8, 0);
  },
  toolbox(k) {
    k.box('red', 0.5, 0.2, 0.22, 0, 0.1, 0, { bevel: 0.02 });
    k.rod('steel', [-0.15, 0.2, 0], [-0.15, 0.27, 0], 0.012);
    k.rod('steel', [0.15, 0.2, 0], [0.15, 0.27, 0], 0.012);
    k.rod('black', [-0.16, 0.27, 0], [0.16, 0.27, 0], 0.018);
  },
  flashlight(k) {
    k.cyl('black', 0.025, 0.025, 0.24, 0, 0.042, 0, { r: [0, 0, Math.PI / 2] });
    k.cyl('frame', 0.042, 0.03, 0.07, 0.15, 0.042, 0, { r: [0, 0, -Math.PI / 2] });
  },
  mug(k) {
    k.cyl('navy', 0.045, 0.04, 0.11, 0, 0.055, 0);
    k.geo('navy', new THREE.TorusGeometry(0.032, 0.008, 6, 12), { p: [0.05, 0.055, 0] });
  },
  helmet(k) {
    k.geo('black', new THREE.SphereGeometry(0.15, 18, 10, 0, 6.3, 0, 1.75), { p: [0, 0.03, 0] });
    k.box('glass', 0.23, 0.1, 0.02, 0, 0.07, 0.15);
  }
};

export function createPickableFactory(lib, parent, list) {
  const cache = new Map();
  return (type, x, y, z, ry = 0) => {
    if (!cache.has(type)) {
      const proto = new THREE.Group(), k = new Kit(lib);
      PICKABLES[type](k); k.build(proto);
      cache.set(type, proto);
    }
    const o = cache.get(type).clone(true);     // geometry is shared
    o.position.set(x, y, z); o.rotation.y = ry; o.name = type;
    o.userData = { pickable: true, type, restOffset: 0 };
    parent.add(o); list.push(o);
    return o;
  };
}

/* =================== FURNITURE (merged, static) =================== */
export function desk(k, x, y, z, ry, screen = 'screenA') {
  k.place(x, y, z, ry, () => {
    k.box('wood', 1.6, 0.06, 0.8, 0, 0.76, 0, { bevel: 0.012 });
    for (const s of [-0.74, 0.74]) k.box('frame', 0.05, 0.73, 0.72, s, 0.365, 0);
    k.box('frame', 1.44, 0.4, 0.03, 0, 0.5, 0.33);
    k.box('galv', 0.42, 0.6, 0.62, 0.48, 0.42, 0, { bevel: 0.01 });
    for (const h of [0.24, 0.45, 0.62]) k.box('steel', 0.14, 0.018, 0.02, 0.48, h, -0.32);
    k.box('black', 0.62, 0.38, 0.035, -0.15, 1.13, 0.2, { bevel: 0.008 });
    k.plane(screen, 0.58, 0.34, -0.15, 1.13, 0.18, [0, Math.PI, 0]);
    k.box('black', 0.05, 0.18, 0.04, -0.15, 0.87, 0.22);
    k.box('black', 0.24, 0.015, 0.18, -0.15, 0.8, 0.22);
    k.box('black', 0.44, 0.022, 0.15, -0.15, 0.8, -0.14, { bevel: 0.006 });
    k.box('black', 0.07, 0.025, 0.1, 0.18, 0.8, -0.14, { bevel: 0.01 });
    k.box('white', 0.22, 0.012, 0.3, 0.48, 0.797, -0.05);
    k.col(-0.8, 0, -0.4, 0.8, 0.8, 0.4);
  });
}

export function lockers(k, x, y, z, ry, n) {
  k.place(x, y, z, ry, () => {
    for (let i = 0; i < n; i++) {
      const px = (i - (n - 1) / 2) * 0.42;
      k.box('navy', 0.4, 1.9, 0.5, px, 1.0, 0, { bevel: 0.012 });
      for (let v = 0; v < 4; v++) k.box('black', 0.22, 0.018, 0.01, px, 1.7 - v * 0.05, 0.253);
      k.box('steel', 0.025, 0.12, 0.035, px + 0.13, 1.05, 0.26);
    }
    k.col(-n * 0.21, 0, -0.25, n * 0.21, 1.95, 0.25);
  });
}

export function shelving(k, x, y, z, ry, len, seed = 1) {
  const rand = rng(seed);
  k.place(x, y, z, ry, () => {
    for (let px = -len / 2; px <= len / 2 + 0.01; px += len / 3)
      for (const pz of [-0.28, 0.28]) k.box('frame', 0.05, 2.2, 0.05, px, 1.1, pz);
    for (const h of [0.15, 0.82, 1.49, 2.16]) {
      k.box('galv', len, 0.04, 0.6, 0, h, 0);
      if (h > 2) continue;
      for (let px = -len / 2 + 0.3; px < len / 2 - 0.2; px += 0.5) {
        if (rand() < 0.25) continue;
        const bh = 0.25 + rand() * 0.25;
        k.box('cardboard', 0.42, bh, 0.46, px, h + 0.02 + bh / 2, 0, { bevel: 0.008 });
        k.box('white', 0.16, 0.09, 0.005, px, h + 0.02 + bh / 2, 0.233);
      }
    }
    k.col(-len / 2, 0, -0.3, len / 2, 2.2, 0.3);
  });
}

export function bunk(k, x, y, z, ry) {
  k.place(x, y, z, ry, () => {
    k.box('frame', 0.95, 0.12, 2.05, 0, 0.35, 0, { bevel: 0.02 });
    for (const a of [-0.43, 0.43]) for (const b of [-0.97, 0.97]) k.box('frame', 0.06, 0.35, 0.06, a, 0.17, b);
    k.box('linen', 0.9, 0.16, 1.98, 0, 0.49, 0, { bevel: 0.06 });
    k.box('blue', 0.92, 0.06, 1.3, 0, 0.58, 0.33, { bevel: 0.025 });
    k.box('white', 0.6, 0.12, 0.36, 0, 0.62, -0.75, { bevel: 0.055 });
    k.box('frame', 0.98, 0.55, 0.06, 0, 0.65, -1.04, { bevel: 0.02 });
    k.col(-0.5, 0, -1.07, 0.5, 0.65, 1.04);
  });
}

export function bench(k, x, y, z, ry, len = 2.2) {
  k.place(x, y, z, ry, () => {
    for (let i = 0; i < 4; i++) k.box('wood', len, 0.045, 0.11, 0, 0.47, -0.19 + i * 0.13, { bevel: 0.01 });
    for (let i = 0; i < 3; i++) k.box('wood', len, 0.11, 0.04, 0, 0.62 + i * 0.14, -0.27, { bevel: 0.01 });
    for (const s of [-len / 2 + 0.15, len / 2 - 0.15]) {
      k.box('frame', 0.07, 0.46, 0.5, s, 0.23, 0);
      k.box('frame', 0.07, 0.55, 0.05, s, 0.67, -0.3);
    }
    k.col(-len / 2, 0, -0.33, len / 2, 0.95, 0.26);
  });
}

/* =================== VEHICLES =================== */
export function policeCar(lib, colliders, parent, x, z, ry, unit) {
  const car = new THREE.Group(), k = new Kit(lib);
  const extrude = (key, pts, width, bevel) => {
    const s = new THREE.Shape(pts.map(p => new THREE.Vector2(...p)));
    k.geo(key, new THREE.ExtrudeGeometry(s, { depth: width - bevel * 2, bevelEnabled: true,
      bevelThickness: bevel, bevelSize: bevel, bevelSegments: 4 }), { p: [0, 0, -width / 2 + bevel] });
  };
  // Front of the car points to +X
  extrude('carBlack', [[-2.35, 0.5], [-1.9, 0.42], [-1.72, 0.74], [-1.45, 0.86], [-1.15, 0.74], [-0.98, 0.4],
    [0.98, 0.4], [1.15, 0.74], [1.45, 0.86], [1.72, 0.74], [1.9, 0.42], [2.35, 0.5], [2.37, 0.82],
    [2.05, 0.95], [1.05, 1.08], [-1.55, 1.1], [-2.3, 1.02]], 1.94, 0.08);
  extrude('carGlass', [[-1.65, 1.1], [-1.15, 1.62], [0.35, 1.64], [1.12, 1.1]], 1.72, 0.07);
  extrude('carWhite', [[-1.22, 1.64], [-0.9, 1.73], [0.15, 1.74], [0.45, 1.64]], 1.7, 0.05);
  const label = `unit${unit}`;
  lib[label] ??= textMaterial(['POLICE', `UNIT ${unit}`], { w: 512, h: 256, color: '#14305c',
    font: 'bold 92px Arial' });
  for (const s of [-1, 1]) {
    k.box('carWhite', 1.95, 0.6, 0.035, -0.02, 0.76, s * 0.975, { bevel: 0.015 });
    k.plane(label, 1.3, 0.56, -0.02, 0.77, s * 0.997, [0, s > 0 ? 0 : Math.PI, 0]);
    for (const px of [-0.98, 0.02, 0.98]) k.box('black', 0.012, 0.58, 0.01, px, 0.77, s * 0.995);
    for (const px of [-0.7, 0.3]) k.box('frame', 0.17, 0.035, 0.035, px, 0.98, s * 1.0);
    k.rod('black', [-0.38, 1.1, s * 0.85], [-0.38, 1.65, s * 0.84], 0.04);
    k.box('carBlack', 0.15, 0.14, 0.24, 0.98, 1.16, s * 1.07, { bevel: 0.05 });
    for (const wx of [-1.45, 1.45]) {
      k.geo('rubber', new THREE.TorusGeometry(0.27, 0.11, 12, 28), { p: [wx, 0.38, s * 0.9] });
      k.cyl('galv', 0.22, 0.22, 0.18, wx, 0.38, s * 0.9, { r: [Math.PI / 2, 0, 0], seg: 24 });
      for (let a = 0; a < 5; a++) {
        const t = a * Math.PI * 2 / 5;
        k.rod('steel', [wx, 0.38, s * 1.0], [wx + Math.cos(t) * 0.2, 0.38 + Math.sin(t) * 0.2, s * 1.0], 0.022);
      }
      k.cyl('frame', 0.065, 0.065, 0.05, wx, 0.38, s * 1.01, { r: [Math.PI / 2, 0, 0] });
    }
    k.box('lampOut', 0.06, 0.13, 0.42, 2.39, 0.76, s * 0.64, { bevel: 0.025 });
    k.box('red', 0.06, 0.17, 0.36, -2.37, 0.85, s * 0.68, { bevel: 0.025 });
  }
  k.box('black', 0.1, 0.22, 0.8, 2.41, 0.7, 0, { bevel: 0.02 });            // grille
  for (const s of [-0.45, 0.45]) k.box('frame', 0.09, 0.55, 0.08, 2.53, 0.66, s, { bevel: 0.02 });
  for (const h of [0.55, 0.82]) k.box('frame', 0.07, 0.07, 1.25, 2.53, h, 0, { bevel: 0.02 });
  k.box('black', 0.12, 0.2, 1.8, -2.36, 0.56, 0, { bevel: 0.04 });
  k.box('white', 0.015, 0.14, 0.36, -2.43, 0.74, 0);
  k.box('black', 0.34, 0.06, 1.3, -0.4, 1.78, 0, { bevel: 0.02 });
  k.box('barRed', 0.3, 0.12, 0.55, -0.4, 1.86, -0.35, { bevel: 0.05 });
  k.box('barBlue', 0.3, 0.12, 0.55, -0.4, 1.86, 0.35, { bevel: 0.05 });
  k.rod('black', [-1.8, 1.1, 0.6], [-1.95, 1.9, 0.6], 0.008);
  k.build(car);
  car.position.set(x, 0, z); car.rotation.y = ry; parent.add(car);
  car.updateMatrix();
  colliders.push(new THREE.Box3(new THREE.Vector3(-2.55, 0, -1.05), new THREE.Vector3(2.6, 1.8, 1.05))
    .applyMatrix4(car.matrix));
}

/* =================== VEGETATION =================== */
export function foliage(lib, parent, clusters, seed = 3) {
  const rand = rng(seed), total = clusters.reduce((n, c) => n + c.n, 0);
  const mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), lib.leaf, total);
  const d = new THREE.Object3D(), color = new THREE.Color();
  let i = 0;
  for (const c of clusters) for (let j = 0; j < c.n; j++, i++) {
    const u = rand() * 2 - 1, a = rand() * 6.283, r = Math.cbrt(rand()), q = Math.sqrt(1 - u * u);
    d.position.set(c.x + Math.cos(a) * q * r * c.rx, c.y + u * r * c.ry, c.z + Math.sin(a) * q * r * c.rz);
    d.rotation.set(rand() * 3, rand() * 6, rand() * 3);
    d.scale.setScalar(c.s * (0.7 + rand() * 0.6));
    d.updateMatrix(); mesh.setMatrixAt(i, d.matrix);
    mesh.setColorAt(i, color.setScalar(0.7 + rand() * 0.45));
  }
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.computeBoundingSphere();
  parent.add(mesh);
}

export function tree(k, clusters, x, z, h = 6, seed = 1) {
  const rand = rng(seed);
  k.cyl('bark', 0.13, 0.24, h * 0.55, x, h * 0.275, z, { seg: 10 });
  for (let i = 0; i < 7; i++) {
    const a = i * 0.9 + rand(), r = 0.8 + rand(), y = h * (0.6 + rand() * 0.3);
    const tip = [x + Math.cos(a) * r, y, z + Math.sin(a) * r];
    k.rod('bark', [x, h * (0.35 + i * 0.025), z], tip, 0.055);
    clusters.push({ x: tip[0], y: tip[1] + 0.2, z: tip[2], rx: 1.1, ry: 0.9, rz: 1.1, n: 110, s: 0.6 });
  }
  clusters.push({ x, y: h * 0.9, z, rx: 1.5, ry: 1.3, rz: 1.5, n: 220, s: 0.65 });
  k.col(x - 0.25, 0, z - 0.25, x + 0.25, 3, z + 0.25);
}