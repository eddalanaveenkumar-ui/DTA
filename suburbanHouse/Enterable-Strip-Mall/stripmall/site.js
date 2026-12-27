import * as THREE from 'three';
import { props } from './interiors.js';

/* Sedan / SUV built from bevelled side profiles */
function car(ctx, x, z, ry, color, suv = false) {
  const { M } = ctx;
  const b = ctx.newBatch();
  const paint = M.flat(color, 0.22, 0.55);
  const profile = (pts, width, mat, bevel) => {
    const s = new THREE.Shape();
    pts.forEach(([px, py], i) => (i ? s.lineTo(px, py) : s.moveTo(px, py)));
    const g = new THREE.ExtrudeGeometry(s, {
      depth: width, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2
    });
    g.translate(0, 0, -width / 2);
    b.add(mat, g, 0, 0, 0, 0, -Math.PI / 2, 0);        // profile X becomes +Z
  };
  profile([[-2.15, 0.38], [2.15, 0.38], [2.2, 0.72], [1.95, 0.88], [0.9, 0.98], [-1.55, 1.02], [-2.18, 0.92]], 1.64, paint, 0.09);
  const roofY = suv ? 1.72 : 1.45, rear = suv ? -1.95 : -0.95;
  profile([[rear - 0.25, 1.04], [0.95, 1.02], [0.3, roofY], [rear, roofY]], 1.55, M.flat(0x172530, 0.06, 0.7), 0.04);
  b.rbox(paint, 1.62, 0.09, 0.3 - rear, 0, roofY + 0.04, (0.3 + rear) / 2, 0, 0.04);
  for (const sx of [-0.8, 0.8]) {
    b.box(paint, 0.06, roofY - 1.0, 0.09, sx, (roofY + 1.0) / 2, -0.35);
    b.rbox(paint, 0.22, 0.13, 0.12, sx * 1.22, 1.08, 0.82);
    for (const wz of [-1.38, 1.38]) {
      b.cyl(M.flat(0x111111, 0.9), 0.36, 0.26, sx * 1.08, 0.36, wz, 0, Math.PI / 2, 0.36, 22);
      b.cyl(M.metal, 0.22, 0.28, sx * 1.08, 0.36, wz, 0, Math.PI / 2, 0.22, 16);
      b.cyl(M.frame, 0.07, 0.3, sx * 1.08, 0.36, wz, 0, Math.PI / 2);
    }
    b.rbox(M.flat(0xf4f7ff, 0.1, 0.4), 0.36, 0.13, 0.06, sx * 0.7, 0.72, 2.27);
    b.rbox(M.flat(0x8f0d0d, 0.2), 0.34, 0.14, 0.06, sx * 0.72, 0.82, -2.27);
  }
  b.box(M.frame, 0.85, 0.22, 0.04, 0, 0.58, 2.29);
  b.box(M.flat(0xeeeeee), 0.4, 0.14, 0.02, 0, 0.62, -2.3);
  const g = new THREE.Group();
  g.position.set(x, 0, z); g.rotation.y = ry;
  b.build(g); ctx.root.add(g);
  const c = Math.abs(Math.cos(ry)), s = Math.abs(Math.sin(ry));
  const hx = 1.0 * c + 2.3 * s, hz = 2.3 * c + 1.0 * s;
  ctx.solid(x - hx, 0, z - hz, x + hx, 1.6, z + hz);
}

function tree(ctx, x, z, s = 1) {
  const { B, M, solid } = ctx;
  B.cyl(M.flat(0x5b4330, 0.95), 0.18 * s, 2.4 * s, x, 1.2 * s, z, 0, 0, 0.1 * s);
  const leaves = [M.flat(0x3f6b2c, 0.95), M.flat(0x55803a, 0.95), M.flat(0x6a9142, 0.95)];
  for (let i = 0; i < 26; i++) {
    const a = i * 2.4, r = (0.3 + (i % 5) * 0.22) * s;
    B.ball(leaves[i % 3], (0.38 + (i % 4) * 0.1) * s, x + Math.cos(a) * r, (2.5 + (i % 7) * 0.24) * s, z + Math.sin(a) * r);
  }
  solid(x - 0.2, 0, z - 0.2, x + 0.2, 2.4, z + 0.2);
}

function lightPole(ctx, x, z) {
  const { B, M, solid, light } = ctx;
  B.cyl(M.concrete, 0.3, 0.55, x, 0.27, z);
  B.cyl(M.frame, 0.1, 6, x, 3.5, z, 0, 0, 0.07);
  B.box(M.frame, 1.5, 0.08, 0.08, x, 6.45, z);
  for (const s of [-0.75, 0.75]) {
    B.rbox(M.frame, 0.6, 0.18, 0.36, x + s, 6.4, z);
    B.box(M.porchLamp, 0.46, 0.02, 0.26, x + s, 6.3, z);
  }
  solid(x - 0.3, 0, z - 0.3, x + 0.3, 6.5, z + 0.3);
  light(x, 6.0, z, 'exterior', 0xffd9a0, 110, 22);
}

export function buildSite(ctx, units) {
  const { B, M, FY, solid } = ctx;

  /* ground: lawn, lot, sidewalks, street (thin layers avoid z-fighting) */
  B.box(M.grass, 104, 0.1, 82, 0, -0.08, 8);
  B.box(M.asphalt, 82, 0.05, 48, 0, -0.025, 8);
  B.box(M.asphalt, 104, 0.05, 8, 0, -0.02, 38);
  B.box(M.concrete, 59, FY, 3.2, 0, FY / 2, 9.6);
  B.box(M.concrete, 104, 0.1, 1.6, 0, 0.02, 33.2);
  const yellow = M.flat(0xd9b02c, 0.8), white = M.flat(0xdcdcd4, 0.85);
  for (let x = -50; x < 50; x += 4) B.box(yellow, 2.2, 0.01, 0.12, x, 0.012, 38);
  for (const z of [34.4, 41.6]) B.box(white, 104, 0.01, 0.1, 0, 0.012, z);

  /* parking stalls, wheel stops, accessible bays */
  for (let x = -28.6; x <= 28.6; x += 2.6) {
    B.box(white, 0.1, 0.008, 5, x, 0.006, 14.1);
    B.box(white, 0.1, 0.008, 5, x, 0.006, 25.2);
    if (x < 27) {
      B.rbox(M.concrete, 1.8, 0.13, 0.22, x + 1.3, 0.065, 12.1);
      B.rbox(M.concrete, 1.8, 0.13, 0.22, x + 1.3, 0.065, 27.2);
    }
  }
  for (const x of [-1.3, 1.3]) {
    B.box(M.flat(0x1f5fbf, 0.8), 2.3, 0.006, 2, x, 0.008, 14);
    B.cyl(white, 0.38, 0.006, x, 0.012, 14.25);
    B.cyl(M.flat(0x1f5fbf, 0.8), 0.27, 0.006, x, 0.015, 14.25);
    B.box(white, 0.14, 0.006, 0.85, x, 0.019, 13.75);
  }

  /* cars */
  const cars = [[-24.7, 14.3, 0xf2f2f0], [-14.3, 14.3, 0x1c1f24, true], [-6.5, 14.3, 0xa81d1d], [6.5, 14.3, 0xbfc3c7, true],
    [16.9, 14.3, 0xf2f2f0], [24.7, 14.3, 0x2b4a77], [-19.5, 25, 0xbfc3c7], [-3.9, 25, 0xf2f2f0, true],
    [11.7, 25, 0x8a1f1f], [19.5, 25, 0x333a40, true]];
  cars.forEach(([x, z, c, suv], i) => car(ctx, x, z, z < 20 ? Math.PI : 0, c, suv));

  /* curbed planting islands */
  for (let x = -38; x <= 38; x += 1.3) {
    if (x > -6 && x < 6) continue;                    // driveway entrance
    B.rbox(M.concrete, 1.28, 0.18, 0.2, x, 0.09, 29.3);
    B.box(M.flat(0x4a3526, 1), 1.3, 0.08, 1.8, x, 0.04, 30.3);
    for (let k = 0; k < 3; k++)
      B.ball(M.flat(k % 2 ? 0x46702f : 0x5d8a3b, 0.95), 0.36 + k * 0.04, x + (k - 1) * 0.3, 0.3, 30.1 + (k % 2) * 0.4);
  }
  solid(-38.6, 0, 29.4, -6, 0.7, 31.2);
  solid(6, 0, 29.4, 38.6, 0.7, 31.2);

  /* pylon sign with tenant panels */
  const px = 34, pz = 27;
  for (const dx of [-1.7, 1.7]) {
    B.box(M.brick, 0.6, 1.4, 0.7, px + dx, 0.7, pz);
    B.rbox(M.concrete, 0.72, 0.14, 0.82, px + dx, 1.47, pz);
    B.box(M.cream, 0.34, 5.2, 0.4, px + dx, 4.1, pz);
  }
  B.rbox(M.cream, 4.2, 0.35, 0.55, px, 6.85, pz);
  B.rbox(M.frame, 3.1, 5.0, 0.24, px, 4.0, pz);
  for (const [face, ry] of [[0.13, 0], [-0.13, Math.PI]]) {
    ctx.sign('MAPLE PLAZA', '#1e6b3f', 3, 0.85, px, 6.0, pz + face, ry);
    units.forEach((u, i) => ctx.sign(u.name, u.color, 1.44, 0.82,
      px + (i % 2 ? 0.76 : -0.76) * (ry ? -1 : 1), 5.05 - Math.floor(i / 2) * 0.9, pz + face, ry));
  }
  solid(px - 2.1, 0, pz - 0.45, px + 2.1, 7, pz + 0.45);

  [-27, -9, 9, 27].forEach(x => lightPole(ctx, x, 20));
  [[-38, 26], [-36, 2], [-37, -12], [39, 12], [38, -8], [-24, 31], [18, 31]].forEach(([x, z], i) => tree(ctx, x, z, 0.9 + (i % 3) * 0.15));

  /* sidewalk furniture */
  for (const x of [-17.5, 3.5, 17.5]) {               // benches
    for (let k = 0; k < 4; k++) B.rbox(M.wood, 1.6, 0.05, 0.11, x, FY + 0.46, 8.45 + k * 0.13);
    for (let k = 0; k < 3; k++) B.rbox(M.wood, 1.6, 0.11, 0.04, x, FY + 0.64 + k * 0.14, 8.36);
    for (const s of [-0.7, 0.7]) B.box(M.frame, 0.07, 0.46, 0.5, x + s, FY + 0.23, 8.63);
    solid(x - 0.8, FY, 8.3, x + 0.8, FY + 1, 8.95);
  }
  for (const x of [-21, 0 - 3.0, 14]) {               // bins
    B.cyl(M.frame, 0.3, 0.9, x, FY + 0.45, 8.6);
    B.cyl(M.metal, 0.34, 0.1, x, FY + 0.93, 8.6, 0, 0, 0.2);
    solid(x - 0.34, FY, 8.26, x + 0.34, FY + 1, 8.94);
  }
  for (let x = -27; x <= 27; x += 6) {                // bollards
    B.cyl(yellow, 0.09, 0.9, x, FY + 0.45, 10.85);
    B.ball(yellow, 0.09, x, FY + 0.9, 10.85, 2);
    solid(x - 0.09, FY, 10.76, x + 0.09, FY + 0.95, 10.94);
  }

  /* rear service yard: dumpsters, fence, pallets */
  for (const x of [-15, 8]) {
    const green = M.flat(0x23503a, 0.55, 0.4);
    B.rbox(green, 2.2, 1.25, 1.35, x, 0.8, -13);
    B.box(M.frame, 2.24, 0.08, 1.45, x, 1.51, -13, 0, 0.1);
    for (let k = -0.8; k <= 0.8; k += 0.8) B.box(green, 0.1, 1.15, 0.08, x + k, 0.8, -12.3);
    for (const sx of [-0.9, 0.9]) for (const sz of [-0.5, 0.5]) B.cyl(M.frame, 0.11, 0.1, x + sx, 0.11, -13 + sz, 0, Math.PI / 2);
    solid(x - 1.15, 0, -13.75, x + 1.15, 1.55, -12.25);
  }
  for (let x = -40; x <= 40; x += 2.5) B.cyl(M.metal, 0.04, 2.1, x, 1.05, -15.8);
  B.box(M.metal, 80, 0.05, 0.05, 0, 2.05, -15.8);
  B.box(M.chainLink, 80, 1.95, 0.004, 0, 1.02, -15.8);
  solid(-40, 0, -15.9, 40, 2.1, -15.7);

  [[-25, -10], [-24.5, -10.6], [20, -11]].forEach(([x, z]) => props.crate(ctx, x, 0, z, x));
  props.barrel(ctx, 12, 0, -9, 0x8a3b12);
  props.barrel(ctx, 12.7, 0, -9.2);
  [[-11, 11.8], [-9.6, 12.4], [30.6, 7], [21, 11.6], [-30, 9]].forEach(([x, z]) => props.cone(ctx, x, 0, z));
}