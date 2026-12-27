import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { BASE, FH, ROOF } from './school.js';
import { rng, signTexture } from './textures.js';

/** Small dynamic props. Each prototype's origin is at its base; clones share geometry. */
export function propLibrary(M) {
  const box = (w, h, d, x, y, z) => new THREE.BoxGeometry(w, h, d).translate(x, y + h / 2, z);
  const cyl = (rt, rb, h, x, y, z, s = 14) => new THREE.CylinderGeometry(rt, rb, h, s).translate(x, y + h / 2, z);
  const ball = (r, y) => new THREE.SphereGeometry(r, 20, 14).translate(0, y, 0);

  const make = (name, parts) => {
    const g = new THREE.Group(); g.name = name;
    const byMat = new Map();
    for (const [geo, mat] of parts) {
      if (!byMat.has(mat)) byMat.set(mat, []);
      byMat.get(mat).push(geo.index ? geo.toNonIndexed() : geo);
    }
    for (const [mat, list] of byMat) {
      const m = new THREE.Mesh(mergeGeometries(list), mat);
      m.castShadow = m.receiveShadow = true;
      g.add(m);
    }
    g.userData.pickable = true;
    return g;
  };

  const legs = (w, d, h) => [[-w, -d], [w, -d], [-w, d], [w, d]].map(([x, z]) => [box(0.035, h, 0.035, x, 0, z), M.darkMetal]);

  return {
    chair: make('chair', [...legs(0.19, 0.19, 0.44),
      [box(0.45, 0.05, 0.45, 0, 0.44, 0), M.blue], [box(0.45, 0.34, 0.04, 0, 0.62, 0.21), M.blue],
      [box(0.035, 0.2, 0.035, -0.19, 0.48, 0.21), M.darkMetal], [box(0.035, 0.2, 0.035, 0.19, 0.48, 0.21), M.darkMetal]]),
    stool: make('stool', [...legs(0.13, 0.13, 0.62), [cyl(0.19, 0.19, 0.06, 0, 0.62, 0), M.wood]]),
    cone: make('cone', [[box(0.4, 0.04, 0.4, 0, 0, 0), M.rubber], [cyl(0.03, 0.15, 0.65, 0, 0.04, 0), M.orange],
      [cyl(0.075, 0.098, 0.12, 0, 0.32, 0), M.white]]),
    crate: make('crate', [[box(0.6, 0.6, 0.6, 0, 0, 0), M.wood],
      ...[[-0.29, -0.29], [0.29, -0.29], [-0.29, 0.29], [0.29, 0.29]].map(([x, z]) => [box(0.08, 0.63, 0.08, x, -0.005, z), M.darkMetal])]),
    extinguisher: make('extinguisher', [[cyl(0.09, 0.09, 0.45, 0, 0, 0), M.red], [cyl(0.03, 0.06, 0.08, 0, 0.45, 0), M.darkMetal],
      [box(0.14, 0.025, 0.035, 0.04, 0.53, 0), M.darkMetal]]),
    bin: make('bin', [[cyl(0.24, 0.2, 0.7, 0, 0, 0), M.green], [cyl(0.26, 0.26, 0.06, 0, 0.7, 0), M.darkMetal]]),
    barrel: make('barrel', [[cyl(0.3, 0.3, 0.88, 0, 0, 0, 20), M.blue],
      [cyl(0.32, 0.32, 0.04, 0, 0.25, 0, 20), M.metal], [cyl(0.32, 0.32, 0.04, 0, 0.6, 0, 20), M.metal]]),
    backpack: make('backpack', [[box(0.34, 0.42, 0.18, 0, 0, 0), M.red], [box(0.26, 0.18, 0.06, 0, 0.04, 0.12), M.darkMetal]]),
    books: make('books', [[box(0.3, 0.05, 0.22, 0, 0, 0), M.red], [box(0.28, 0.04, 0.2, 0.01, 0.05, 0), M.blue], [box(0.25, 0.05, 0.19, -0.01, 0.09, 0), M.green]]),
    globe: make('globe', [[cyl(0.12, 0.14, 0.04, 0, 0, 0), M.wood], [cyl(0.015, 0.015, 0.1, 0, 0.04, 0), M.metal], [ball(0.17, 0.3), M.blue]]),
    ball: make('ball', [[ball(0.12, 0.12), M.orange]]),
    toolbox: make('toolbox', [[box(0.5, 0.22, 0.24, 0, 0, 0), M.red], [box(0.3, 0.03, 0.04, 0, 0.3, 0), M.darkMetal],
      [box(0.03, 0.1, 0.04, -0.14, 0.22, 0), M.darkMetal], [box(0.03, 0.1, 0.04, 0.14, 0.22, 0), M.darkMetal]]),
    flask: make('flask', [[cyl(0.025, 0.09, 0.14, 0, 0, 0), M.glass], [cyl(0.025, 0.025, 0.07, 0, 0.14, 0), M.glass], [cyl(0.05, 0.085, 0.06, 0, 0.005, 0), M.green]])
  };
}

export function dropper(ctx, lib, parent) {
  return (type, x, y, z, ry = 0) => {
    const o = lib[type].clone();
    o.position.set(x, y, z); o.rotation.y = ry;
    parent.add(o);
    ctx.pickables.push(o);
    return o;
  };
}

export function furnish(ctx) {
  const { B, lightSpots } = ctx, M = B.M;
  const lib = propLibrary(M), drop = dropper(ctx, lib, ctx.interiorProps);
  const rnd = rng(99);
  const posterMats = ['READ · LEARN · GROW', 'SCIENCE IS FUN', 'WELCOME', 'BE KIND']
    .map(t => new THREE.MeshStandardMaterial({ map: signTexture(t, 512, 128, '#f3e6b8', '#1f4b72'), roughness: 0.9 }));

  const lights = (x0, x1, z0, z1, y) => {
    const nx = Math.max(1, Math.round((x1 - x0) / 4)), nz = Math.max(1, Math.round((z1 - z0) / 4));
    for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
      const x = x0 + (x1 - x0) * (i + 0.5) / nx, z = z0 + (z1 - z0) * (j + 0.5) / nz;
      B.span(x - 0.65, x + 0.65, y + 3.66, y + 3.705, z - 0.34, z + 0.34, M.trim, 'int');
      B.span(x - 0.6, x + 0.6, y + 3.645, y + 3.66, z - 0.3, z + 0.3, M.panel, 'int');
      lightSpots.push(new THREE.Vector3(x, y + 3.3, z));
    }
  };

  const studentDesk = (x, y, z) => {
    const k = B.at(x, y, z);
    k.box(0.6, 0.045, 1.0, 0, 0.72, 0, M.wood);
    k.box(0.5, 0.12, 0.9, 0, 0.56, 0, M.darkMetal);
    for (const sx of [-0.25, 0.25]) for (const sz of [-0.44, 0.44]) k.box(0.04, 0.72, 0.04, sx, 0, sz, M.metal);
    k.solid(0.6, 0.77, 1.0, 0, 0, 0);
  };

  const teacherDesk = (x, y, z) => {
    const k = B.at(x, y, z);
    k.box(0.85, 0.06, 1.7, 0, 0.74, 0, M.wood);
    k.box(0.75, 0.74, 0.45, 0, 0, -0.55, M.wood);
    k.box(0.75, 0.74, 0.45, 0, 0, 0.55, M.wood);
    for (const h of [0.2, 0.45, 0.65]) k.box(0.02, 0.025, 0.16, 0.39, h, 0.55, M.metal);
    k.box(0.05, 0.32, 0.5, -0.15, 0.9, 0.2, M.darkMetal);
    k.box(0.01, 0.28, 0.46, -0.12, 0.92, 0.2, M.screen);
    k.box(0.06, 0.1, 0.1, -0.15, 0.8, 0.2, M.darkMetal);
    k.box(0.18, 0.02, 0.42, 0.15, 0.8, 0.2, M.darkMetal);
    k.solid(0.85, 0.8, 1.7, 0, 0, 0);
    drop('books', x, y + 0.81, z - 0.5);
    drop('globe', x, y + 0.81, z - 0.15);
  };

  const board = (x, y, z, w) => {
    const k = B.at(x, y, z);
    k.box(0.04, 1.35, w + 0.12, 0, 0.9, 0, M.wood);
    k.box(0.02, 1.22, w, 0.025, 0.965, 0, M.board);
    k.box(0.1, 0.04, w, 0.06, 0.9, 0, M.wood);
    for (let i = 0; i < 6; i++)   // chalk marks
      k.box(0.005, 0.025, 0.4 + rnd() * 0.9, 0.04, 1.3 + i * 0.13, -w * 0.2 + rnd() * 0.3, M.white);
    k.box(0.04, 0.02, 0.1, 0.09, 0.94, w * 0.3, M.white);
  };

  const poster = (x, y, z, ry) =>
    B.add(new THREE.PlaneGeometry(1.6, 0.4).rotateY(ry).translate(x, y + 2.5, z),
      posterMats[(rnd() * posterMats.length) | 0], 'int', true);

  const clock = (x, y, z) => {
    B.cyl(0.24, 0.24, 0.05, x, y + 2.95, z, M.darkMetal, 'int', 24, Math.PI / 2);
    B.cyl(0.2, 0.2, 0.06, x, y + 2.95, z, M.white, 'int', 24, Math.PI / 2);
  };

  // ---------------- Room types ----------------
  const rooms = {
    classroom(x0, x1, z0, z1, y) {
      const zm = (z0 + z1) / 2;
      board(x0 + 0.03, y, zm, 3.4);
      teacherDesk(x0 + 1.3, y, zm);
      for (let i = 0; i < 3; i++) for (const dz of [-1.3, 1.3]) {
        const x = x0 + 3.5 + i * 1.6;
        if (x + 1 > x1) continue;
        studentDesk(x, y, zm + dz);
        drop('chair', x + 0.62, y, zm + dz, Math.PI / 2);
        if (rnd() < 0.3) drop('backpack', x + 0.2, y, zm + dz + 0.75, rnd() * 3);
      }
      poster(x1 - 0.09, y, zm, -Math.PI / 2);
      drop('bin', x0 + 0.5, y, z0 + 0.6);
    },

    office(x0, x1, z0, z1, y) {
      const xm = (x0 + x1) / 2, k = B.at(xm, y, z0 + 2.2);
      k.box(4.2, 1.05, 0.6, 0.6, 0, 0, M.wood);
      k.box(4.4, 0.06, 0.8, 0.6, 1.05, 0, M.stone);
      k.solid(4.4, 1.1, 0.8, 0.6, 0, 0);
      for (const dx of [-0.6, 1.5]) {
        k.box(0.5, 0.32, 0.05, dx, 1.2, 0.1, M.darkMetal);
        k.box(0.45, 0.27, 0.01, dx, 1.22, 0.135, M.screen);
        drop('chair', xm + dx, y, z0 + 3.2);
      }
      for (let i = 0; i < 4; i++) {   // filing cabinets
        const c = B.at(x1 - 0.45, y, z0 + 0.8 + i * 0.6);
        c.box(0.6, 1.35, 0.55, 0, 0, 0, M.metal);
        for (const h of [0.3, 0.75, 1.15]) c.box(0.02, 0.03, 0.18, -0.31, h, 0, M.darkMetal);
        c.solid(0.6, 1.35, 0.55, 0, 0, 0);
      }
      clock(xm, y, z0 + 0.1);
      drop('extinguisher', x0 + 0.3, y, z1 - 0.5);
    },

    nurse(x0, x1, z0, z1, y) {
      for (let i = 0; i < 3; i++) {
        const x = x0 + 1.8 + i * 2.5, k = B.at(x, y, z1 - 1.6);
        k.box(0.95, 0.12, 2.0, 0, 0.45, 0, M.metal);
        k.round(0.9, 0.18, 1.95, 0.07, 0, 0.57, 0, M.white);
        k.round(0.7, 0.14, 0.4, 0.06, 0, 0.74, 0.7, M.trim);
        k.round(0.93, 0.05, 1.1, 0.02, 0, 0.74, -0.35, M.blue);
        for (const sx of [-0.42, 0.42]) for (const sz of [-0.92, 0.92]) k.box(0.05, 0.45, 0.05, sx, 0, sz, M.darkMetal);
        k.solid(0.95, 0.75, 2.0, 0, 0, 0);
      }
      const c = B.at(x1 - 0.4, y, z0 + 1.4);
      c.box(0.45, 1.9, 1.4, 0, 0, 0, M.white); c.box(0.02, 0.5, 0.12, -0.24, 1.2, 0, M.red);
      c.box(0.02, 0.12, 0.5, -0.24, 1.39, 0, M.red); c.solid(0.45, 1.9, 1.4, 0, 0, 0);
      drop('stool', x0 + 1, y, z0 + 1.5);
    },

    computers(x0, x1, z0, z1, y) {
      board(x0 + 0.03, y, (z0 + z1) / 2, 3);
      for (const z of [z0 + 1.6, z1 - 1.6]) for (let x = x0 + 2.2; x < x1 - 0.8; x += 1.5) {
        const k = B.at(x, y, z);
        k.box(1.3, 0.05, 0.7, 0, 0.72, 0, M.wood);
        for (const sx of [-0.6, 0.6]) k.box(0.05, 0.72, 0.65, sx, 0, 0, M.darkMetal);
        k.box(0.2, 0.02, 0.15, 0, 0.77, -0.15, M.darkMetal);
        k.box(0.06, 0.18, 0.05, 0, 0.77, -0.2, M.darkMetal);
        k.box(0.62, 0.38, 0.04, 0, 0.9, -0.18, M.darkMetal);
        k.box(0.56, 0.32, 0.01, 0, 0.93, -0.155, M.screen);
        k.box(0.42, 0.02, 0.15, 0, 0.77, 0.14, M.darkMetal);
        k.solid(1.3, 0.77, 0.7, 0, 0, 0);
        drop('chair', x, y, z + 0.65);
      }
    },

    lab(x0, x1, z0, z1, y) {
      board(x0 + 0.03, y, z0 + 4, 4.5);
      teacherDesk(x0 + 1.4, y, z0 + 4);
      for (let x = x0 + 4; x < x1 - 1.5; x += 3) for (let z = z0 + 2.2; z < z1 - 1.5; z += 3.2) {
        const k = B.at(x, y, z);
        k.box(1.9, 0.86, 1.0, 0, 0, 0, M.wood);
        k.box(2.0, 0.07, 1.1, 0, 0.86, 0, M.darkMetal);
        k.box(0.4, 0.015, 0.35, 0.6, 0.93, 0, M.metal);
        k.cyl(0.025, 0.35, 0.6, 1.1, -0.28, M.metal);
        k.box(0.03, 0.03, 0.22, 0.6, 1.26, -0.18, M.metal);
        for (const sx of [-0.45, 0.45]) k.box(0.02, 0.03, 0.2, sx, 0.65, 0.51, M.metal);
        k.solid(2, 0.93, 1.1, 0, 0, 0);
        drop('flask', x - 0.5, y + 0.93, z); drop('flask', x - 0.2, y + 0.93, z + 0.25);
        drop('stool', x - 0.45, y, z + 0.9); drop('stool', x + 0.45, y, z - 0.9);
      }
      drop('extinguisher', x1 - 0.3, y, z0 + 0.4);
    },

    library(x0, x1, z0, z1, y) {
      const bookMats = [M.red, M.blue, M.green, M.orange, M.wood, M.trim];
      const shelf = (x, z, ry, len) => {
        const k = B.at(x, y, z, ry);
        for (let s = -len / 2; s <= len / 2 + 0.01; s += len / 3) k.box(0.05, 2.2, 0.45, s, 0, 0, M.wood);
        for (const h of [0.08, 0.6, 1.12, 1.64, 2.16]) k.box(len, 0.04, 0.45, 0, h, 0, M.wood);
        for (const h of [0.12, 0.64, 1.16, 1.68])
          for (let s = -len / 2 + 0.1; s < len / 2 - 0.1;) {
            const w = 0.04 + rnd() * 0.06, bh = 0.3 + rnd() * 0.15;
            if (rnd() > 0.08) k.box(w * 0.88, bh, 0.3, s + w / 2, h, 0, bookMats[(rnd() * 6) | 0]);
            s += w;
          }
        k.solid(len, 2.2, 0.45, 0, 0, 0);
      };
      for (let z = z0 + 6.5; z < z1 - 1; z += 2.4) shelf((x0 + x1) / 2 + 1.8, z, 0, 6);
      shelf(x0 + 0.3, z0 + 5, Math.PI / 2, 5);
      for (const z of [z0 + 2, z0 + 4.2]) {
        const k = B.at((x0 + x1) / 2, y, z);
        k.box(3, 0.06, 1.1, 0, 0.72, 0, M.wood);
        for (const sx of [-1.35, 1.35]) k.box(0.1, 0.72, 0.8, sx, 0, 0, M.wood);
        k.solid(3, 0.78, 1.1, 0, 0, 0);
        for (const dx of [-0.8, 0.8]) {
          drop('chair', (x0 + x1) / 2 + dx, y, z + 0.8);
          drop('chair', (x0 + x1) / 2 + dx, y, z - 0.8, Math.PI);
        }
        drop('books', (x0 + x1) / 2, y + 0.78, z);
      }
      drop('globe', (x0 + x1) / 2 + 1, y + 0.78, z0 + 2);
    },

    cafeteria(x0, x1, z0, z1, y) {
      const xm = (x0 + x1) / 2;
      for (let z = z0 + 2.2; z < z1 - 3.5; z += 2.8) for (const x of [xm - 2.6, xm + 2.6]) {
        const k = B.at(x, y, z);
        k.round(3.4, 0.06, 0.8, 0.025, 0, 0.73, 0, M.trim);
        for (const dz of [-0.7, 0.7]) k.round(3.4, 0.06, 0.3, 0.025, 0, 0.43, dz, M.blue);
        for (const sx of [-1.4, 1.4]) { k.box(0.07, 0.73, 0.6, sx, 0, 0, M.darkMetal); k.box(0.07, 0.07, 1.6, sx, 0.36, 0, M.darkMetal); }
        k.solid(3.4, 0.8, 1.7, 0, 0, 0);
      }
      const s = B.at(xm, y, z1 - 2);   // serving counter
      s.box(8, 0.95, 0.8, 0, 0, 0, M.metal); s.box(8.1, 0.05, 1, 0, 0.95, 0, M.metal);
      for (let i = -3; i <= 3; i++) s.box(0.7, 0.04, 0.5, i, 1.0, 0, M.darkMetal);
      s.box(8, 0.35, 0.02, 0, 1.25, -0.45, M.glass); s.solid(8.1, 1.3, 1, 0, 0, 0);
      drop('bin', x0 + 0.6, y, z0 + 0.8); drop('bin', x1 - 0.6, y, z0 + 0.8);
      drop('crate', x1 - 0.8, y, z1 - 0.8); drop('crate', x1 - 1.5, y, z1 - 0.8, 0.3);
      clock(xm, y, z0 + 0.1);
    },

    gym(x0, x1, z0, z1, y) {
      const xm = (x0 + x1) / 2;
      B.plane(x0 + 0.1, x1 - 0.1, z0 + 0.1, z1 - 0.1, y + 0.006, M.wood, 'int');
      for (const [a, b, c, d] of [[x0 + 1, x1 - 1, z0 + 1, z0 + 1.08], [x0 + 1, x1 - 1, z1 - 1.08, z1 - 1],
        [x0 + 1, x0 + 1.08, z0 + 1, z1 - 1], [x1 - 1.08, x1 - 1, z0 + 1, z1 - 1], [x0 + 1, x1 - 1, (z0 + z1) / 2, (z0 + z1) / 2 + 0.08]])
        B.plane(a, b, c, d, y + 0.012, M.white, 'int');
      for (const [z, d] of [[z0 + 0.5, 1], [z1 - 0.6, -1]]) {
        B.span(xm - 0.9, xm + 0.9, y + 2.6, y + 3.5, z, z + 0.06 * d, M.white, 'int');
        B.add(new THREE.TorusGeometry(0.23, 0.02, 8, 24).rotateX(Math.PI / 2).translate(xm, y + 2.75, z + 0.32 * d), M.orange, 'int');
      }
      for (let i = 0; i < 5; i++) drop('ball', x0 + 1.5 + i * 0.4, y, (z0 + z1) / 2 + rnd());
      for (let i = 0; i < 4; i++) drop('cone', x1 - 2, y, z0 + 2 + i * 1.5);
    }
  };

  // Room plan per floor: [front-left, front-right] outer→inner handled by x order
  const plan = [
    { front: ['office', 'classroom', 'classroom', 'nurse'], back: ['classroom', 'classroom', 'classroom', 'classroom'], west: 'cafeteria', east: 'gym' },
    { front: ['classroom', 'computers', 'classroom', 'classroom'], back: ['classroom', 'classroom', 'classroom', 'computers'], west: 'library', east: 'classroom' },
    { front: ['classroom', 'classroom', 'computers', 'classroom'], back: ['classroom', 'classroom', 'classroom', 'classroom'], west: 'lab', east: 'lab' }
  ];
  const W = 0.08, E = 0.36;   // partition / exterior wall clearances

  plan.forEach((p, f) => {
    const y = BASE + f * FH;
    [[-24, -15], [-15, -6], [6, 15], [15, 24]].forEach(([a, b], i) => {
      rooms[p.front[i]](a + W, b - W, -6 + W, -E, y);
      lights(a, b, -6, 0, y);
    });
    [[-24, -15], [-15, -4.2], [4.2, 15], [15, 24]].forEach(([a, b], i) => {
      rooms[p.back[i]](a + W, b - W, -16 + E, -9.5 - W, y);
      lights(a, b, -16, -9.5, y);
    });
    rooms[p.west](-36 + E, -24 - W, -6 + W, 10 - E, y); lights(-36, -24, -6, 10, y);
    rooms[p.east](24 + W, 36 - E, -6 + W, 6 - E, y); lights(24, 36, -6, 6, y);
    rooms.classroom(-36 + E, -24 - W, -16 + E, -9.5 - W, y); lights(-36, -24, -16, -9.5, y);
    rooms.classroom(24 + W, 36 - E, -16 + E, -9.5 - W, y); lights(24, 36, -16, -9.5, y);

    // Corridor: lockers with vents and handles, extinguishers, posters
    lights(-35, 35, -9.5, -6, y);
    for (const [a, b] of [[-21.5, -15.5], [-12.4, -4.6], [6.8, 14.6], [17.6, 23.6], [-32.8, -24.6], [27, 35]]) {
      for (let x = a; x + 0.4 <= b; x += 0.42) {
        const k = B.at(x + 0.2, y, -9.21);
        k.box(0.4, 1.95, 0.38, 0, 0.1, 0, M.locker);
        k.box(0.42, 0.1, 0.4, 0, 0, 0, M.darkMetal);
        for (let v = 0; v < 3; v++) k.box(0.22, 0.015, 0.01, 0, 1.75 + v * 0.05, 0.195, M.darkMetal);
        k.box(0.035, 0.14, 0.03, 0.12, 1.1, 0.2, M.metal);
      }
      B.solid(a, b, y, y + 2.05, -9.43, -9.0);
    }
    drop('extinguisher', -23.3, y, -6.3); drop('extinguisher', 23.3, y, -6.3);
    drop('bin', -15.8, y, -6.4); drop('bin', 15.8, y, -6.4);
    poster(-18, y, -6.09, Math.PI); poster(19, y, -6.09, Math.PI); poster(-10, y, -6.09, Math.PI);

    // Lobby: reception bench, trophy case
    for (const sx of [-1, 1]) {
      const k = B.at(sx * 5.3, y, -2.2, -sx * Math.PI / 2);
      if (f === 0 && sx > 0) {
        k.box(2.6, 2.3, 0.5, 0, 0, 0, M.wood);
        k.box(2.4, 1.6, 0.02, 0, 0.55, 0.28, M.glass);
        for (let i = 0; i < 6; i++) { k.cyl(0.09, 0.3, -1 + i * 0.4, 0.95, 0.32, M.paintYellow); k.cyl(0.11, 0.06, -1 + i * 0.4, 0.74, 0.32, M.darkMetal); }
        k.solid(2.6, 2.3, 0.6, 0, 0, 0);
      } else {
        k.box(2.4, 0.08, 0.5, 0, 0.42, 0, M.wood); k.box(2.4, 0.5, 0.06, 0, 0.6, -0.24, M.wood);
        for (const x of [-1.05, 1.05]) k.box(0.08, 0.42, 0.45, x, 0, 0, M.darkMetal);
        k.solid(2.4, 0.5, 0.55, 0, 0, 0);
      }
    }
    lights(-6, 6, -6, 2, y);
  });

  // Roof deck props
  const roofDrop = dropper(ctx, lib, ctx.group);
  roofDrop('toolbox', -6, ROOF, -8, 0.4);
  roofDrop('crate', 6, ROOF, -13); roofDrop('barrel', 7, ROOF, -13);
  roofDrop('cone', -8, ROOF, -4);
}