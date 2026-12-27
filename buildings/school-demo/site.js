import * as THREE from 'three';
import { BASE, ROOF } from './school.js';
import { propLibrary, dropper } from './interior.js';
import { rng, signTexture } from './textures.js';

export function buildRoofAndSite(ctx, withSite) {
  const { B, lampSpots } = ctx, M = B.M, rnd = rng(2024);

  // ---------------- Rooftop plant ----------------
  const hvac = (x, z, w, d) => {
    const k = B.at(x, ROOF, z, 0, 'ext');
    k.box(w + 0.3, 0.2, d + 0.3, 0, 0, 0, M.darkMetal);
    k.round(w, 1.1, d, 0.07, 0, 0.2, 0, M.metal);
    for (let i = 0; i < 9; i++) k.box(w * 0.75, 0.035, 0.03, 0, 0.4 + i * 0.08, d / 2 + 0.01, M.darkMetal);
    for (const fx of [-w / 4, w / 4]) {
      k.cyl(Math.min(w / 4.6, d / 2.6), 0.14, fx, 1.36, 0, M.darkMetal, 0, 0, 24);
      for (let a = 0; a < 4; a++) k.box(0.03, 0.02, Math.min(w / 2.4, d / 1.4), fx + (a - 1.5) * 0.13, 1.43, 0, M.metal);
    }
    k.solid(w + 0.3, 1.5, d + 0.3, 0, 0, 0);
  };
  hvac(-30, 0, 4, 2.4); hvac(-30, -11, 3, 2); hvac(-16, -8, 3.4, 2.2); hvac(12, -10, 4, 2.4);
  hvac(19, -4, 2.6, 2); hvac(30, -6, 3.6, 2.4);
  // ducts, pipe runs, mushroom vents, skylights
  B.span(-14.3, -9, ROOF + 0.35, ROOF + 0.95, -8.3, -7.7, M.metal);
  B.span(-9.6, -9, ROOF, ROOF + 0.95, -8.3, -7.7, M.metal);
  B.rod([14, ROOF + 0.25, -10], [28.2, ROOF + 0.25, -6], 0.09, M.darkMetal);
  B.rod([-28, ROOF + 0.2, 0], [-28, ROOF + 0.2, -11], 0.07, M.metal);
  for (let i = 0; i < 16; i++) {
    const x = -33 + i * 4.4 + rnd(), z = -13 + rnd() * 2;
    if (Math.abs(x) < 6) continue;
    B.cyl(0.14, 0.14, 0.55, x, ROOF + 0.27, z, M.metal);
    B.cyl(0.05, 0.3, 0.18, x, ROOF + 0.62, z, M.darkMetal);
  }
  for (const x of [-20, -11, 11, 20]) {
    B.span(x - 1.2, x + 1.2, ROOF, ROOF + 0.3, -3.6, -2, M.trim);
    B.span(x - 1.1, x + 1.1, ROOF + 0.3, ROOF + 0.45, -3.5, -2.1, M.autoGlass);
    B.solid(x - 1.2, x + 1.2, ROOF, ROOF + 0.5, -3.6, -2);
  }
  // water tank, antenna, beacon
  B.cyl(1.2, 1.2, 1.8, 31, ROOF + 1.6, -13, M.metal, 'ext', 24);
  B.cyl(0.1, 1.28, 0.45, 31, ROOF + 2.72, -13, M.darkMetal, 'ext', 24);
  for (const dx of [-0.8, 0.8]) for (const dz of [-0.8, 0.8]) B.cyl(0.07, 0.07, 0.75, 31 + dx, ROOF + 0.37, -13 + dz, M.darkMetal);
  B.solid(29.8, 32.2, ROOF, ROOF + 3, -14.2, -11.8);
  B.rod([2, ROOF + 3.3, -13], [2, ROOF + 7, -13], 0.04, M.darkMetal);
  for (const h of [5, 5.6, 6.2]) B.rod([1.4, ROOF + h, -13], [2.6, ROOF + h, -13], 0.015, M.metal);
  B.add(new THREE.SphereGeometry(0.12, 12, 8).translate(2, ROOF + 7.1, -13), M.beacon);

  // Wall floodlights
  for (const [x, z, dz] of [[-30, 10, 1], [30, 6, 1], [-15, 0, 1], [15, 0, 1], [-20, -16, -1], [20, -16, -1]]) {
    B.span(x - 0.25, x + 0.25, BASE + 7.55, BASE + 7.75, z, z + dz * 0.3, M.darkMetal);
    B.span(x - 0.2, x + 0.2, BASE + 7.5, BASE + 7.55, z + dz * 0.08, z + dz * 0.27, M.lamp);
    lampSpots.push(new THREE.Vector3(x, BASE + 7, z + dz * 1.2));
  }

  if (!withSite) return;
  const lib = propLibrary(M), drop = dropper(ctx, lib, ctx.group);
  const flat = (x0, x1, z0, z1, y, m) => B.plane(x0, x1, z0, z1, y, m, 'site');

  // ---------------- Ground, road, bus loop ----------------
  flat(-48, 48, -28, 36, 0.01, M.grass);
  B.walk(-52, 52, -32, 52, 0);
  flat(-52, 52, 36, 46, 0.03, M.asphalt);
  flat(-52, 52, 46, 49, 0.05, M.concrete);
  for (let x = -50; x < 50; x += 4) if (Math.abs(x + 30) > 3) flat(x, x + 2, 40.9, 41.1, 0.04, M.paintYellow);
  for (let z = 36.6; z < 45.6; z += 1.1) flat(-32, -28, z, z + 0.55, 0.045, M.white);   // crosswalk

  const ring = (r0, r1, y, mat, cz = 36) =>
    B.add(new THREE.RingGeometry(r0, r1, 96, 1, 0, Math.PI).rotateX(-Math.PI / 2).translate(0, y, cz), mat, 'site');
  ring(14.6, 21.4, 0.035, M.asphalt);
  ring(14.35, 14.6, 0.07, M.concrete);    // curbs
  ring(21.4, 21.65, 0.07, M.concrete);
  ring(21.65, 23.6, 0.05, M.concrete);    // sidewalk

  // Walks and central garden
  flat(-3, 3, 4.7, 14.6, 0.05, M.concrete);
  flat(-30, 30, 11.5, 13.8, 0.045, M.concrete);
  flat(-37.6, -35.6, -9, 13, 0.04, M.concrete);
  flat(35.6, 37.6, -9, 13, 0.04, M.concrete);
  for (const [r, y, m] of [[3.4, 0.055, M.concrete], [2.2, 0.065, M.grass], [0.8, 0.07, M.soil]])
    B.add(new THREE.CircleGeometry(r, 48).rotateX(-Math.PI / 2).translate(0, y, 26.5), m, 'site');
  for (let i = 0; i < 70; i++) {   // flower bed
    const a = rnd() * 6.28, r = rnd() * 0.75;
    B.add(new THREE.IcosahedronGeometry(0.09, 0).translate(Math.cos(a) * r, 0.14, 26.5 + Math.sin(a) * r),
      [M.red, M.paintYellow, M.green][i % 3], 'site');
  }

  // Foundation shrubs
  const leaves = (cx, cy, cz, rx, ry, count, size) => {
    for (let i = 0; i < count; i++) {
      const d = new THREE.Vector3(rnd() * 2 - 1, rnd() * 2 - 1, rnd() * 2 - 1);
      if (d.lengthSq() > 1) { i--; continue; }
      const g = new THREE.PlaneGeometry(size, size)
        .rotateX(rnd() * 3).rotateY(rnd() * 6)
        .translate(cx + d.x * rx, cy + d.y * ry, cz + d.z * rx);
      d.y += 0.35; d.normalize();
      const n = g.attributes.normal;
      for (let v = 0; v < n.count; v++) n.setXYZ(v, d.x, d.y, d.z);   // soft canopy shading
      B.add(g, M.leaf, 'site', true);
    }
  };
  const shrub = (x, z) => leaves(x, 0.45, z, 0.6, 0.4, 45, 0.45);
  for (let x = -23; x <= -7; x += 1.6) shrub(x, 0.9);
  for (let x = 7; x <= 23; x += 1.6) shrub(x, 0.9);
  for (let x = -35; x <= -25; x += 1.6) shrub(x, 10.8);
  for (let x = 25; x <= 35; x += 1.6) shrub(x, 6.8);

  const tree = (x, z, s = 1) => {
    B.cyl(0.13 * s, 0.25 * s, 2.8 * s, x, 1.4 * s, z, M.bark, 'site', 10);
    for (let i = 0; i < 6; i++) {
      const a = i + rnd();
      B.rod([x, (1.9 + i * 0.15) * s, z], [x + Math.cos(a) * 1.3 * s, (3.4 + rnd()) * s, z + Math.sin(a) * 1.3 * s], 0.06 * s, M.bark, 'site');
    }
    leaves(x, 3.9 * s, z, 2.1 * s, 1.6 * s, 320, 0.8 * s);
    B.solid(x - 0.25, x + 0.25, 0, 3, z - 0.25, z + 0.25);
  };
  [[-14, 7, 0.9], [-19, 8, 0.7], [13, 8, 1], [20, 9, 0.75], [-41, 6, 1.1], [-42, -10, 1], [41, 3, 1.05],
   [42, -13, 0.9], [-5, 30, 0.8], [6, 31, 0.85], [-27, 24, 1.15], [28, 23, 1], [-38, 29, 0.9], [39, 30, 1.1],
   [-30, -23, 1.1], [-10, -24, 0.95], [12, -23, 1.05], [32, -24, 0.9]].forEach(t => tree(...t));

  // ---------------- School buses on the loop ----------------
  const wheel = (k, x, z, r) => {
    k.cyl(r, 0.34, x, r, z, M.rubber, Math.PI / 2, 0, 24);
    k.cyl(r * 0.55, 0.36, x, r, z, M.metal, Math.PI / 2);
    k.cyl(r * 0.18, 0.4, x, r, z, M.darkMetal, Math.PI / 2);
  };
  [32, 68, 112, 148].forEach((deg, n) => {
    const a = THREE.MathUtils.degToRad(deg);
    const k = B.at(18 * Math.cos(a), 0, 36 - 18 * Math.sin(a), a + Math.PI / 2, 'site');
    k.round(7.6, 2.15, 2.5, 0.22, -0.9, 0.75, 0, M.busYellow);       // body
    k.round(7.4, 0.2, 2.25, 0.09, -0.9, 2.86, 0, M.busYellow);       // roof cap
    k.round(1.9, 1.05, 2.3, 0.25, 3.8, 0.75, 0, M.busYellow);        // hood
    k.round(0.35, 1.5, 2.4, 0.1, 2.85, 0.9, 0, M.busYellow);
    k.box(0.06, 0.95, 2.2, 3.03, 1.75, 0, M.autoGlass);              // windshield
    k.box(0.08, 0.95, 0.06, 3.05, 1.75, 0, M.rubber);
    for (let i = 0; i < 8; i++) for (const z of [-1.256, 1.256]) k.box(0.68, 0.72, 0.02, -4.1 + i * 0.86, 1.8, z, M.autoGlass);
    for (const h of [1.12, 1.45]) for (const z of [-1.258, 1.258]) k.box(7.4, 0.07, 0.02, -0.9, h, z, M.rubber);
    k.box(0.02, 1.7, 0.75, -4.71, 0.95, 0, M.darkMetal);             // rear door
    k.box(0.25, 0.3, 2.6, 4.8, 0.55, 0, M.rubber); k.box(0.25, 0.3, 2.6, -4.75, 0.55, 0, M.rubber);
    k.box(0.05, 0.55, 1.3, 4.76, 0.95, 0, M.darkMetal);              // grille
    for (const z of [-0.85, 0.85]) {
      k.box(0.06, 0.2, 0.3, 4.76, 1.3, z, M.lamp);
      k.box(0.06, 0.14, 0.24, -4.72, 1.0, z, M.red);
      k.box(0.06, 0.15, 0.22, 3.03, 2.75, z, M.orange);
      k.box(0.06, 0.45, 0.22, 3.6, 1.9, z * 1.7, M.rubber);          // mirrors
      k.box(0.55, 0.04, 0.04, 3.3, 2.1, z * 1.6, M.darkMetal);
    }
    k.box(0.5, 0.5, 0.05, 0.6, 1.5, -1.32 - (n % 2) * 0.02, M.red);  // stop arm
    for (const x of [-3.2, 3.7]) for (const z of [-1.12, 1.12]) wheel(k, x, z, 0.52);
    for (let i = 0; i < 5; i++) k.solid(1.9, 3, 2.6, -3.8 + i * 1.9, 0, 0);
  });

  // Parked cars at lower left
  for (const [x, z, m] of [[-38, 38.5, M.darkMetal], [-18, 43.5, M.blue], [-10, 43.5, M.white]]) {
    const k = B.at(x, 0, z, 0, 'site');
    k.round(4.4, 0.7, 1.85, 0.25, 0, 0.35, 0, m);
    k.round(2.4, 0.7, 1.7, 0.3, -0.25, 0.9, 0, m);
    k.box(1.9, 0.38, 1.72, -0.25, 1.1, 0, M.autoGlass);
    for (const z2 of [-0.6, 0.6]) { k.box(0.04, 0.14, 0.35, 2.19, 0.7, z2, M.lamp); k.box(0.04, 0.14, 0.35, -2.19, 0.7, z2, M.red); }
    for (const wx of [-1.4, 1.4]) for (const wz of [-0.84, 0.84]) wheel(k, wx, wz, 0.36);
    k.solid(4.4, 1.6, 1.85, 0, 0, 0);
  }

  // ---------------- Street furniture ----------------
  for (const [x, z] of [[-4, 8], [4, 8], [-18, 14.4], [18, 14.4], [-36, 34.5], [-12, 34.5], [12, 34.5], [36, 34.5]]) {
    B.cyl(0.2, 0.24, 0.4, x, 0.2, z, M.darkMetal, 'site');
    B.cyl(0.06, 0.09, 3.6, x, 2.0, z, M.darkMetal, 'site');
    B.cyl(0.24, 0.16, 0.45, x, 4.0, z, M.lamp, 'site', 8);
    B.cyl(0.04, 0.38, 0.22, x, 4.34, z, M.darkMetal, 'site', 8);
    B.solid(x - 0.15, x + 0.15, 0, 4, z - 0.15, z + 0.15);
    lampSpots.push(new THREE.Vector3(x, 3.8, z));
  }
  for (const [x, z] of [[-9, 10.8], [9, 10.8], [-22, 10.8], [22, 10.8]]) {
    const k = B.at(x, 0, z, 0, 'site');
    for (let i = 0; i < 4; i++) k.box(2, 0.05, 0.11, 0, 0.45, -0.18 + i * 0.13, M.wood);
    for (let i = 0; i < 3; i++) k.box(2, 0.11, 0.05, 0, 0.6 + i * 0.14, -0.3, M.wood);
    for (const sx of [-0.85, 0.85]) { k.box(0.07, 0.45, 0.5, sx, 0, 0, M.darkMetal); k.box(0.07, 0.55, 0.06, sx, 0.45, -0.33, M.darkMetal); }
    k.solid(2, 0.9, 0.6, 0, 0, -0.05);
    drop('bin', x + 1.5, 0, z);
  }
  // Flagpole
  B.cyl(0.05, 0.09, 11, -8, 5.5, 8, M.metal, 'site');
  B.add(new THREE.SphereGeometry(0.13, 10, 8).translate(-8, 11.1, 8), M.paintYellow, 'site');
  for (let i = 0; i < 7; i++) B.span(-7.95, -6, 9.6 + i * 0.17, 9.77 + i * 0.17, 7.99, 8.01, i % 2 ? M.white : M.red, 'site');
  B.span(-7.95, -7.05, 10.28, 10.79, 7.975, 8.025, M.blue, 'site');
  B.solid(-8.1, -7.9, 0, 11, 7.9, 8.1);
  // Monument sign
  B.span(8, 13, 0, 0.35, 32, 32.8, M.stone, 'site');
  B.span(8.2, 12.8, 0.35, 1.45, 32.15, 32.65, M.brick, 'site');
  B.span(8.05, 12.95, 1.45, 1.62, 32.05, 32.75, M.stone, 'site');
  B.add(new THREE.PlaneGeometry(4, 0.7).translate(10.5, 0.9, 32.66),
    new THREE.MeshStandardMaterial({ map: signTexture('PUBLIC SCHOOL · EST. 1928', 1024, 180) }), 'site', true);
  B.solid(8, 13, 0, 1.6, 32, 32.8);
  // Bike rack
  for (let i = 0; i < 7; i++)
    B.add(new THREE.TorusGeometry(0.42, 0.03, 8, 20, Math.PI).rotateY(Math.PI / 2).translate(26 + i * 0.65, 0.42, 10), M.metal, 'site');
  B.solid(25.8, 30.2, 0, 0.85, 9.6, 10.4);
  // Rear service yard: dumpsters and chain-link fence
  flat(12, 34, -22, -16, 0.04, M.asphalt);
  for (const x of [25, 28.5]) {
    const k = B.at(x, 0, -19, 0, 'site');
    k.round(2.6, 1.3, 1.5, 0.08, 0, 0.2, 0, M.green);
    k.box(2.7, 0.1, 1.6, 0, 1.5, 0, M.rubber);
    for (const rx of [-0.8, 0, 0.8]) k.box(0.12, 1.1, 0.05, rx, 0.3, 0.77, M.green);
    for (const wx of [-1, 1]) for (const wz of [-0.6, 0.6]) k.cyl(0.14, 0.1, wx, 0.14, wz, M.rubber, Math.PI / 2);
    k.solid(2.7, 1.6, 1.6, 0, 0, 0);
  }
  for (let x = -46; x < 46; x += 3) {
    B.cyl(0.05, 0.05, 2, x, 1, -27, M.metal, 'site', 8);
    B.rod([x, 2, -27], [x + 3, 2, -27], 0.03, M.metal, 'site');
    for (let i = 0; i < 6; i++) {
      B.rod([x + i * 0.5, 0.1, -27], [Math.min(x + i * 0.5 + 1.9, x + 3), 2, -27], 0.008, M.metal, 'site', 3);
      B.rod([x + i * 0.5, 2, -27], [Math.min(x + i * 0.5 + 1.9, x + 3), 0.1, -27], 0.008, M.metal, 'site', 3);
    }
  }
  B.solid(-46, 47, 0, 2.1, -27.1, -26.9);
  // Loose props
  for (let i = 0; i < 5; i++) drop('cone', -27.3, 0, 26 + i * 2);
  drop('crate', 22, 0, -18); drop('crate', 22.7, 0, -18.1, 0.4); drop('barrel', 31, 0, -17.5);
  drop('barrel', 31.8, 0, -17.8); drop('ball', 6, 0, 9); drop('backpack', -8, 0, 11.8);
}