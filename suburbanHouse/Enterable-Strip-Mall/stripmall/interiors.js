/* All coordinates are building-local. ctx = { B, M, FY, solid, pick, light } */

/* ───────── pickable props (origin at base) ───────── */
export const props = {
  chair: (ctx, x, y, z, ry = 0, color = 0x34495e) => ctx.pick('chair', x, y, z, ry, (b, M) => {
    b.rbox(M.flat(color), 0.45, 0.07, 0.45, 0, 0.46, 0);
    b.rbox(M.flat(color), 0.45, 0.42, 0.06, 0, 0.76, -0.2);
    for (const sx of [-0.19, 0.19]) for (const sz of [-0.19, 0.19])
      b.cyl(M.frame, 0.018, 0.44, sx, 0.22, sz);
  }),
  carton: (ctx, x, y, z, ry = 0, s = 0.4) => ctx.pick('carton', x, y, z, ry, (b, M) => {
    b.rbox(M.flat(0xa57c50, 0.95), s, s * 0.8, s, 0, s * 0.4, 0, 0, 0.012);
    b.box(M.flat(0xc9b27c, 0.5), s * 0.16, 0.006, s * 1.01, 0, s * 0.8 + 0.001, 0);
  }),
  crate: (ctx, x, y, z, ry = 0) => ctx.pick('crate', x, y, z, ry, (b, M) => {
    for (let i = 0; i < 3; i++) {
      const h = 0.08 + i * 0.15;
      for (const s of [-0.27, 0.27]) {
        b.box(M.wood, 0.58, 0.11, 0.035, 0, h, s);
        b.box(M.wood, 0.035, 0.11, 0.5, s, h, 0);
      }
    }
    b.box(M.wood, 0.54, 0.03, 0.54, 0, 0.03, 0);
    for (const sx of [-0.27, 0.27]) for (const sz of [-0.27, 0.27]) b.box(M.wood, 0.06, 0.46, 0.06, sx, 0.23, sz);
  }),
  extinguisher: (ctx, x, y, z) => ctx.pick('extinguisher', x, y, z, 0, (b, M) => {
    const red = M.flat(0xb81d18, 0.3, 0.2);
    b.cyl(red, 0.09, 0.42, 0, 0.21, 0);
    b.ball(red, 0.09, 0, 0.42, 0, 2);
    b.cyl(M.frame, 0.03, 0.09, 0, 0.53, 0);
    b.box(M.frame, 0.14, 0.025, 0.03, 0.04, 0.59, 0);
    b.cyl(M.frame, 0.012, 0.3, 0.11, 0.42, 0, 0, 0.15);
    b.box(M.flat(0xeeeeee), 0.09, 0.12, 0.005, 0, 0.24, 0.09);
  }),
  bottle: (ctx, x, y, z, color = 0x2e86ab) => ctx.pick('bottle', x, y, z, 0, (b, M) => {
    b.cyl(M.flat(color, 0.25), 0.045, 0.18, 0, 0.09, 0);
    b.cyl(M.flat(color, 0.25), 0.045, 0.04, 0, 0.2, 0, 0, 0, 0.018);
    b.cyl(M.flat(0xffffff), 0.02, 0.04, 0, 0.24, 0);
  }),
  toolbox: (ctx, x, y, z, ry = 0) => ctx.pick('toolbox', x, y, z, ry, (b, M) => {
    b.rbox(M.flat(0xc0392b, 0.35, 0.4), 0.5, 0.2, 0.24, 0, 0.1, 0);
    b.box(M.frame, 0.5, 0.015, 0.25, 0, 0.16, 0);
    for (const s of [-0.12, 0.12]) b.box(M.frame, 0.025, 0.09, 0.025, s, 0.23, 0);
    b.cyl(M.frame, 0.018, 0.27, 0, 0.28, 0, 0, Math.PI / 2);
  }),
  barrel: (ctx, x, y, z, color = 0x1f5f8b) => ctx.pick('barrel', x, y, z, 0, (b, M) => {
    b.cyl(M.flat(color, 0.45, 0.3), 0.29, 0.88, 0, 0.44, 0, 0, 0, 0.29, 20);
    for (const h of [0.02, 0.3, 0.6, 0.87]) b.cyl(M.metal, 0.305, 0.03, 0, h, 0, 0, 0, 0.305, 20);
  }),
  cone: (ctx, x, y, z) => ctx.pick('cone', x, y, z, 0, (b, M) => {
    const o = M.flat(0xff5a0a, 0.55);
    b.rbox(M.flat(0x151515, 0.9), 0.42, 0.05, 0.42, 0, 0.025, 0);
    b.cyl(o, 0.15, 0.65, 0, 0.37, 0, 0, 0, 0.035);
    b.cyl(M.flat(0xf4f4f4, 0.3), 0.108, 0.1, 0, 0.36, 0, 0, 0, 0.09);
  })
};

/* ───────── shared furniture ───────── */
function counter(ctx, x, z, w, d = 0.7) {
  const { B, M, FY, solid } = ctx;
  B.box(M.wood, w, 1.0, d - 0.08, x, FY + 0.55, z);
  B.box(M.frame, w, 0.1, d - 0.14, x, FY + 0.05, z);
  B.rbox(M.flat(0x3a3a3c, 0.22, 0.1), w + 0.1, 0.06, d, x, FY + 1.08, z);
  for (let i = -w / 2 + 0.5; i < w / 2; i += 0.6) B.box(M.frame, 0.015, 0.82, 0.015, x + i, FY + 0.55, z + d / 2 - 0.035);
  solid(x - w / 2, FY, z - d / 2, x + w / 2, FY + 1.11, z + d / 2);
}
function register(ctx, x, y, z) {
  const { B, M } = ctx;
  B.rbox(M.frame, 0.4, 0.1, 0.34, x, y + 0.05, z);
  B.box(M.frame, 0.05, 0.22, 0.05, x, y + 0.2, z);
  B.rbox(M.frame, 0.36, 0.24, 0.035, x, y + 0.38, z);
  B.box(M.screen, 0.32, 0.2, 0.004, x, y + 0.38, z - 0.021);
}
/* shelving unit with stocked products; runs along Z */
function shelving(ctx, x, z, len, h = 1.6, d = 0.6, cartons = false) {
  const { B, M, FY, solid } = ctx;
  const colors = [0xc0392b, 0x2980b9, 0x27ae60, 0xf1c40f, 0xecf0f1, 0x8e44ad, 0xe67e22];
  B.box(M.metal, 0.04, h, len, x, FY + h / 2, z);
  for (const e of [-len / 2, len / 2]) B.box(M.frame, d, h, 0.04, x, FY + h / 2, z + e);
  let k = Math.abs(Math.round(x * 7 + z * 3));
  for (let s = 0.12; s < h; s += 0.4) {
    B.box(M.metal, d, 0.025, len, x, FY + s, z);
    for (let p = -len / 2 + 0.14; p < len / 2 - 0.1; p += cartons ? 0.46 : 0.17, k++) {
      for (const side of [-d / 4, d / 4]) {
        const ph = 0.14 + (k % 4) * 0.045;
        const mat = cartons ? M.flat(k % 3 ? 0xa57c50 : 0xb8936a, 0.95) : M.flat(colors[(k + (side > 0 ? 3 : 0)) % 7], 0.45);
        if (!cartons && k % 3 === 0) B.cyl(mat, 0.05, ph, x + side, FY + s + ph / 2 + 0.013, z + p, 0, 0, 0.05, 8);
        else B.box(mat, cartons ? d / 2 - 0.04 : 0.16, ph + (cartons ? 0.08 : 0), cartons ? 0.38 : 0.12,
          x + side, FY + s + (ph + (cartons ? 0.08 : 0)) / 2 + 0.013, z + p);
      }
    }
  }
  solid(x - d / 2, FY, z - len / 2, x + d / 2, FY + h, z + len / 2);
}
function table(ctx, x, z, w = 0.8, d = 0.8, h = 0.75) {
  const { B, M, FY, solid } = ctx;
  B.rbox(M.wood, w, 0.05, d, x, FY + h, z);
  B.cyl(M.frame, 0.04, h, x, FY + h / 2, z);
  B.cyl(M.frame, 0.25, 0.03, x, FY + 0.015, z);
  solid(x - w / 2, FY, z - d / 2, x + w / 2, FY + h, z + d / 2);
}
function washer(ctx, x, z) {
  const { B, M, FY, solid } = ctx;
  B.rbox(M.flat(0xe8ebee, 0.25, 0.2), 0.75, 1.05, 0.75, x, FY + 0.52, z, 0, 0.05);
  B.cyl(M.metal, 0.25, 0.05, x, FY + 0.5, z + 0.39, Math.PI / 2);
  B.cyl(M.frame, 0.18, 0.06, x, FY + 0.5, z + 0.4, Math.PI / 2);
  B.box(M.screen, 0.2, 0.08, 0.01, x + 0.15, FY + 0.93, z + 0.38);
  solid(x - 0.38, FY, z - 0.38, x + 0.38, FY + 1.05, z + 0.38);
}

/* Back room, shared by every tenant */
function backRoom(ctx, cx, i) {
  const { B, M, FY, solid } = ctx;
  shelving(ctx, cx - 3.0, -5.3, 1.8, 2.1, 0.5, true);
  // lockers on the east side
  for (let k = 0; k < 3; k++) {
    const z = -7.2 + k * 0.45;
    B.rbox(M.flat(0x5d7482, 0.4, 0.5), 0.45, 1.85, 0.43, cx + 3.0, FY + 0.93, z);
    for (let v = 0; v < 4; v++) B.box(M.frame, 0.01, 0.015, 0.22, cx + 2.77, FY + 1.55 + v * 0.05, z);
    B.box(M.metal, 0.03, 0.12, 0.03, cx + 2.76, FY + 1.05, z + 0.12);
  }
  solid(cx + 2.77, FY, -7.42, cx + 3.23, FY + 1.85, -6.08);
  // water heater and electrical panel
  B.cyl(M.flat(0xd8d5cc, 0.35, 0.2), 0.3, 1.4, cx + 0.3, FY + 0.75, -7.3);
  B.cyl(M.metal, 0.05, 1.9, cx + 0.3, FY + 2.4, -7.3);
  solid(cx, FY, -7.65, cx + 0.6, FY + 1.5, -7.0);
  B.rbox(M.metal, 0.55, 0.75, 0.12, cx + 1.5, FY + 1.55, -7.64);
  B.cyl(M.metal, 0.025, 1.5, cx + 1.5, FY + 2.65, -7.66);
  props.carton(ctx, cx - 0.6, FY, -5.0, 0.3, 0.45);
  props.carton(ctx, cx - 0.55, FY + 0.36, -5.0, -0.2, 0.34);
  props.crate(ctx, cx + 0.4, FY, -5.1, 0.15);
  props.extinguisher(ctx, cx - 2.8, FY, -7.45);
  if (i % 2) props.toolbox(ctx, cx + 1.2, FY, -6.6, 0.5);
  else props.barrel(ctx, cx - 2.9, FY, -6.8);
}

/* ───────── tenant fit-outs ───────── */
const fitouts = {
  cleaners(ctx, cx) {
    const { B, M, FY, solid } = ctx;
    counter(ctx, cx - 2.0, 3.2, 2.3);
    register(ctx, cx - 1.6, FY + 1.11, 3.2);
    // motorised garment conveyor with bagged clothes
    const colors = [0xffffff, 0x243b55, 0x7b2d26, 0x9bb7d4, 0x333333, 0xc8b88a];
    for (const x of [cx - 2.9, cx - 1.5]) {
      B.cyl(M.metal, 0.025, 4.2, x, FY + 1.95, 0, Math.PI / 2);
      for (const z of [-2.1, 2.1]) B.cyl(M.frame, 0.035, 1.95, x, FY + 0.98, z);
      for (let z = -1.95, k = 0; z < 2; z += 0.19, k++) {
        B.cyl(M.metal, 0.006, 0.14, x, FY + 1.88, z);
        B.rbox(M.flat(colors[k % 6], 0.85), 0.48, 0.82 + (k % 3) * 0.12, 0.07, x, FY + 1.38 - (k % 3) * 0.06, z, 0, 0.03);
      }
      solid(x - 0.26, FY, -2.15, x + 0.26, FY + 1.95, 2.15);
    }
    shelving(ctx, cx + 3.0, 0.8, 2.4, 1.8, 0.4, true);
    for (let k = 0; k < 3; k++) props.chair(ctx, cx + 2.8, FY, 4.4 + k * 0.7, -Math.PI / 2);
    for (let k = 0; k < 3; k++) washer(ctx, cx - 1.9 + k * 0.85, -7.2);
    // pressing board
    B.rbox(M.flat(0x9aa7b0, 0.9), 1.4, 0.1, 0.45, cx - 1.6, FY + 0.95, -5.7);
    for (const s of [-0.5, 0.5]) B.cyl(M.metal, 0.025, 0.9, cx - 1.6 + s, FY + 0.45, -5.7);
    B.rbox(M.metal, 0.28, 0.14, 0.16, cx - 1.3, FY + 1.07, -5.7);
    solid(cx - 2.3, FY, -5.93, cx - 0.9, FY + 1, -5.47);
  },

  barber(ctx, cx) {
    const { B, M, FY, solid } = ctx;
    const leather = M.flat(0x7a1212, 0.35);
    for (let k = 0; k < 3; k++) {
      const z = -1.6 + k * 2.1, x = cx - 2.15;
      B.cyl(M.metal, 0.34, 0.07, x, FY + 0.04, z);
      B.cyl(M.metal, 0.08, 0.45, x, FY + 0.28, z);
      B.rbox(leather, 0.6, 0.16, 0.58, x, FY + 0.58, z, 0, 0.06);
      B.rbox(leather, 0.14, 0.7, 0.54, x + 0.33, FY + 1.0, z, 0, 0.06);
      B.rbox(leather, 0.12, 0.2, 0.28, x + 0.33, FY + 1.47, z, 0, 0.05);
      for (const s of [-0.34, 0.34]) B.rbox(M.metal, 0.5, 0.06, 0.08, x, FY + 0.8, z + s);
      B.box(M.metal, 0.3, 0.04, 0.42, x - 0.45, FY + 0.28, z);
      solid(x - 0.5, FY, z - 0.4, x + 0.42, FY + 1.3, z + 0.4);
      // mirror station
      B.box(M.wood, 0.45, 0.08, 1.3, cx - 3.05, FY + 0.9, z);
      B.box(M.wood, 0.05, 1.25, 1.1, cx - 3.25, FY + 1.65, z);
      B.box(M.flat(0xcfe0e6, 0.03, 1), 0.01, 1.1, 0.95, cx - 3.22, FY + 1.65, z);
      B.box(M.ceilingLamp, 0.06, 0.06, 0.8, cx - 3.2, FY + 2.34, z);
      props.bottle(ctx, cx - 3.0, FY + 0.94, z - 0.4, 0x1abc9c);
      props.bottle(ctx, cx - 3.0, FY + 0.94, z + 0.42, 0xd35400);
    }
    for (let k = 0; k < 4; k++) props.chair(ctx, cx + 2.85, FY, 2.6 + k * 0.75, -Math.PI / 2, 0x222222);
    table(ctx, cx + 1.8, 5.8, 0.6, 0.6, 0.45);
    counter(ctx, cx + 2.4, 0.4, 1.4);
    register(ctx, cx + 2.4, FY + 1.11, 0.4);
    // hair-wash sink
    B.rbox(M.flat(0xf2f2f2, 0.15), 0.6, 0.18, 0.5, cx - 1.6, FY + 0.95, -7.35, 0, 0.08);
    B.cyl(M.flat(0xf2f2f2, 0.15), 0.1, 0.86, cx - 0.9, FY + 0.43, -7.4);
    solid(cx - 1.9, FY, -7.65, cx - 0.8, FY + 1, -7.1);
  },

  pharmacy(ctx, cx) {
    const { B, M, FY } = ctx;
    shelving(ctx, cx - 1.75, 2.6, 4.2, 1.5);
    shelving(ctx, cx + 1.55, 2.6, 4.2, 1.5);
    shelving(ctx, cx - 3.05, 2.6, 4.6, 2.0, 0.4);
    counter(ctx, cx - 1.15, -1.7, 4.0);
    register(ctx, cx - 0.2, FY + 1.11, -1.7);
    B.box(M.flat(0x0f7c78), 4.0, 0.45, 0.08, cx - 1.15, FY + 2.75, -1.7);
    for (const s of [-1.8, 1.8]) B.box(M.metal, 0.02, 0.5, 0.02, cx - 1.15 + s, FY + 3.2, -1.7);
    ctx.sign('PRESCRIPTIONS', '#0f7c78', 3.2, 0.4, cx - 1.15, FY + 2.75, -1.655);
    shelving(ctx, cx - 3.0, -3.0, 1.4, 2.2, 0.4);
    shelving(ctx, cx - 1.2, -6.0, 2.4, 2.2, 0.55);
    for (let k = 0; k < 4; k++) props.bottle(ctx, cx - 2.4 + k * 0.22, FY + 1.11, -1.6, [0xe67e22, 0xffffff][k % 2]);
    props.chair(ctx, cx + 2.8, FY, 5.6, -Math.PI / 2);
    props.chair(ctx, cx + 2.8, FY, 6.4, -Math.PI / 2);
  },

  deli(ctx, cx) {
    const { B, M, FY } = ctx;
    counter(ctx, cx - 1.55, -1.4, 3.2);
    B.box(M.glass, 1.8, 0.45, 0.55, cx - 2.0, FY + 1.34, -1.4);
    for (let k = 0; k < 14; k++)
      B.ball(M.flat(k % 2 ? 0xc98a3d : 0x8a4b22, 0.8), 0.07, cx - 2.75 + (k % 7) * 0.25, FY + 1.18, -1.52 + Math.floor(k / 7) * 0.24);
    register(ctx, cx - 0.4, FY + 1.11, -1.4);
    // espresso machine on back bar
    counter(ctx, cx - 1.6, -3.55, 3.0, 0.6);
    B.rbox(M.metal, 0.8, 0.45, 0.4, cx - 2.2, FY + 1.33, -3.55);
    for (const s of [-0.2, 0.2]) B.cyl(M.frame, 0.035, 0.12, cx - 2.2 + s, FY + 1.22, -3.3);
    ctx.sign('COFFEE  •  SANDWICHES  •  SOUP', '#1f1a17', 3.0, 0.6, cx - 1.55, FY + 2.4, -3.9);
    for (const [dx, z] of [[-2.1, 1.6], [-2.1, 4.4], [2.1, 2.4], [2.1, 5.2]]) {
      table(ctx, cx + dx, z);
      props.chair(ctx, cx + dx, FY, z - 0.65, 0, 0x6b3f22);
      props.chair(ctx, cx + dx, FY, z + 0.65, Math.PI, 0x6b3f22);
    }
  },

  office(ctx, cx) {
    const { B, M, FY, solid } = ctx;
    for (const [dx, z] of [[-2.1, 3.6], [-2.1, 0.2], [1.9, 3.0]]) {
      B.rbox(M.wood, 1.5, 0.06, 0.75, cx + dx, FY + 0.76, z);
      for (const s of [-0.7, 0.7]) B.box(M.frame, 0.05, 0.74, 0.65, cx + dx + s, FY + 0.37, z);
      B.rbox(M.frame, 0.6, 0.38, 0.03, cx + dx, FY + 1.13, z + 0.15);
      B.box(M.screen, 0.55, 0.33, 0.004, cx + dx, FY + 1.13, z + 0.132);
      B.box(M.frame, 0.05, 0.18, 0.05, cx + dx, FY + 0.87, z + 0.17);
      B.box(M.frame, 0.42, 0.015, 0.14, cx + dx, FY + 0.8, z - 0.12);
      solid(cx + dx - 0.75, FY, z - 0.38, cx + dx + 0.75, FY + 0.8, z + 0.38);
      props.chair(ctx, cx + dx, FY, z - 0.75, 0, 0x1f2d3d);
      props.chair(ctx, cx + dx, FY, z + 0.85, Math.PI, 0x7f8c8d);
    }
    for (let k = 0; k < 4; k++) {
      const x = cx - 2.9 + k * 0.52;
      B.rbox(M.metal, 0.5, 1.3, 0.55, x, FY + 0.65, -3.6);
      for (let d = 0; d < 4; d++) B.box(M.frame, 0.18, 0.025, 0.02, x, FY + 0.2 + d * 0.31, -3.31);
    }
    solid(cx - 3.15, FY, -3.9, cx - 1.1, FY + 1.3, -3.3);
    table(ctx, cx - 1.2, -5.8, 1.2, 0.8);
  },

  salon(ctx, cx) {
    const { B, M, FY, solid } = ctx;
    for (let k = 0; k < 3; k++) {
      const z = -1.2 + k * 2.2;
      table(ctx, cx - 2.1, z, 0.6, 1.1);
      props.chair(ctx, cx - 2.85, FY, z, Math.PI / 2, 0xd98cb3);
      props.chair(ctx, cx - 1.35, FY, z, -Math.PI / 2, 0xeeeeee);
      for (let n = 0; n < 4; n++)
        props.bottle(ctx, cx - 2.2, FY + 0.775, z - 0.3 + n * 0.2, [0xe91e63, 0x9c27b0, 0xff5722, 0xc2185b][n]);
    }
    for (let k = 0; k < 2; k++) {
      const z = 0.2 + k * 1.8;
      B.box(M.wood, 1.1, 0.3, 0.9, cx + 2.6, FY + 0.15, z);
      B.rbox(M.flat(0xe7d6c4, 0.4), 0.6, 0.35, 0.75, cx + 2.75, FY + 0.48, z, 0, 0.12);
      B.rbox(M.flat(0xe7d6c4, 0.4), 0.2, 1.0, 0.75, cx + 3.05, FY + 1.05, z, 0, 0.09);
      B.cyl(M.flat(0xf5f5f5, 0.15), 0.22, 0.16, cx + 2.25, FY + 0.38, z);
      solid(cx + 2.05, FY, z - 0.45, cx + 3.15, FY + 1.5, z + 0.45);
    }
    counter(ctx, cx + 2.4, 5.0, 1.4);
    register(ctx, cx + 2.4, FY + 1.11, 5.0);
    shelving(ctx, cx - 3.05, -3.0, 1.5, 1.8, 0.35);
  },

  pizza(ctx, cx) {
    const { B, M, FY, solid } = ctx;
    counter(ctx, cx - 1.55, -0.9, 3.2);
    register(ctx, cx - 0.4, FY + 1.11, -0.9);
    for (let k = 0; k < 3; k++) {                     // pies on display
      B.cyl(M.flat(0xd9a441, 0.8), 0.24, 0.035, cx - 2.7 + k * 0.6, FY + 1.13, -0.9);
      B.cyl(M.flat(0xb8321f, 0.6), 0.2, 0.012, cx - 2.7 + k * 0.6, FY + 1.153, -0.9);
    }
    for (const dx of [-2.4, -1.0]) {                  // deck ovens
      B.rbox(M.metal, 1.3, 1.6, 0.8, cx + dx, FY + 0.8, -3.5);
      for (const y of [0.75, 1.2]) {
        B.box(M.frame, 0.95, 0.24, 0.02, cx + dx, FY + y, -3.09);
        B.box(M.porchLamp, 0.75, 0.07, 0.01, cx + dx, FY + y, -3.075);
        B.box(M.metal, 0.8, 0.03, 0.05, cx + dx, FY + y + 0.16, -3.06);
      }
      B.cyl(M.metal, 0.12, 1.8, cx + dx, FY + 2.5, -3.6);
      solid(cx + dx - 0.65, FY, -3.9, cx + dx + 0.65, FY + 1.6, -3.1);
    }
    for (const z of [2.0, 4.8]) for (const side of [-2.4, 2.4]) {   // booths
      table(ctx, cx + side, z, 1.1, 0.7);
      for (const s of [-0.75, 0.75]) {
        B.rbox(M.flat(0x8c1c13, 0.4), 1.2, 0.45, 0.45, cx + side, FY + 0.23, z + s, 0, 0.08);
        B.rbox(M.flat(0x8c1c13, 0.4), 1.2, 0.7, 0.14, cx + side, FY + 0.78, z + s * 1.25, 0, 0.06);
        solid(cx + side - 0.6, FY, z + s - 0.25, cx + side + 0.6, FY + 1.1, z + s + 0.25);
      }
      props.bottle(ctx, cx + side, FY + 0.775, z, 0xb71c1c);
    }
  },

  wireless(ctx, cx) {
    const { B, M, FY, solid } = ctx;
    for (const [dx, z] of [[-1.9, 3.8], [1.9, 3.8], [-1.9, 1.0], [1.9, 1.0]]) {
      B.rbox(M.flat(0xf4f4f2, 0.2), 1.3, 0.08, 0.8, cx + dx, FY + 0.92, z);
      B.box(M.wood, 0.9, 0.88, 0.5, cx + dx, FY + 0.44, z);
      for (let k = 0; k < 4; k++) {
        B.box(M.frame, 0.09, 0.17, 0.015, cx + dx - 0.45 + k * 0.3, FY + 1.05, z, 0, -0.3);
        B.box(M.screen, 0.075, 0.145, 0.003, cx + dx - 0.45 + k * 0.3, FY + 1.053, z + 0.01, 0, -0.3);
      }
      solid(cx + dx - 0.65, FY, z - 0.4, cx + dx + 0.65, FY + 0.96, z + 0.4);
    }
    for (let k = 0; k < 4; k++) B.box(M.screen, 0.03, 0.55, 0.9, cx - 3.19, FY + 1.7, -2.6 + k * 1.4);
    counter(ctx, cx - 1.5, -2.6, 2.6);
    register(ctx, cx - 1.5, FY + 1.11, -2.6);
    shelving(ctx, cx + 3.0, -1.6, 2.0, 1.8, 0.4);
  }
};

export function furnishUnit(ctx, type, cx, index) {
  const { B, M, FY, light } = ctx;
  (fitouts[type] || fitouts.office)(ctx, cx);
  backRoom(ctx, cx, index);
  // recessed ceiling troffers
  for (const x of [cx - 1.6, cx + 1.6]) for (const z of [-6, -1.6, 1.8, 5.2]) {
    B.box(M.metal, 0.66, 0.035, 1.26, x, FY + 3.385, z);
    B.box(M.ceilingLamp, 0.58, 0.012, 1.18, x, FY + 3.362, z);
  }
  light(cx, FY + 2.9, 3.4, 'interior', 0xfff1da, 16, 10);
  light(cx, FY + 2.9, -1.0, 'interior', 0xfff1da, 14, 9);
  light(cx, FY + 2.9, -6.0, 'interior', 0xf1f5ff, 9, 6);
  // HVAC diffusers, exit sign, wall clock
  for (const z of [-3, 3.5]) for (let k = 0; k < 4; k++)
    B.box(M.metal, 0.55 - k * 0.12, 0.012, 0.55 - k * 0.12, cx, FY + 3.385 - k * 0.012, z);
  B.box(M.flat(0x0b8a3c, 0.4), 0.45, 0.18, 0.05, cx + 2, FY + 2.65, -3.88);
  B.cyl(M.flat(0xf5f5f0), 0.2, 0.04, cx - 1, FY + 2.6, -3.9, Math.PI / 2);
  B.box(M.frame, 0.015, 0.13, 0.01, cx - 1, FY + 2.65, -3.875);
}