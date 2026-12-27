import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

export const V = (x, y, z) => new THREE.Vector3(x, y, z);

/** Collects geometry per material and emits one mesh per material. */
export class Kit {
  constructor() { this.buckets = new Map(); this.solids = []; }

  _b(m) {
    let b = this.buckets.get(m);
    if (!b) this.buckets.set(m, b = { p: [], n: [], u: [] });
    return b;
  }
  _uv(p, n) {  // world-scale planar projection
    const ax = Math.abs(n.x), ay = Math.abs(n.y), az = Math.abs(n.z);
    if (ay >= ax && ay >= az) return [p.x, -p.z];
    if (ax >= az) return [n.x > 0 ? -p.z : p.z, p.y];
    return [n.z > 0 ? p.x : -p.x, p.y];
  }
  tri(m, a, b, c, uv) {
    const n = b.clone().sub(a).cross(c.clone().sub(a)).normalize(), k = this._b(m);
    [a, b, c].forEach((p, i) => {
      k.p.push(p.x, p.y, p.z); k.n.push(n.x, n.y, n.z);
      k.u.push(...(uv ? uv[i] : this._uv(p, n)));
    });
  }
  quad(m, a, b, c, d, uv) {
    this.tri(m, a, b, c, uv && [uv[0], uv[1], uv[2]]);
    this.tri(m, a, c, d, uv && [uv[0], uv[2], uv[3]]);
  }
  solid(x0, y0, z0, x1, y1, z1) {
    this.solids.push(new THREE.Box3(V(Math.min(x0, x1), y0, Math.min(z0, z1)), V(Math.max(x0, x1), y1, Math.max(z0, z1))));
  }
  /** Axis box. m = material, or {all, px, nx, py, ny, pz, nz} */
  box(x0, y0, z0, x1, y1, z1, m, collide = false) {
    const f = k => m.isMaterial ? m : (m[k] || m.all);
    const P = V;
    this.quad(f('px'), P(x1, y0, z1), P(x1, y0, z0), P(x1, y1, z0), P(x1, y1, z1));
    this.quad(f('nx'), P(x0, y0, z0), P(x0, y0, z1), P(x0, y1, z1), P(x0, y1, z0));
    this.quad(f('py'), P(x0, y1, z1), P(x1, y1, z1), P(x1, y1, z0), P(x0, y1, z0));
    this.quad(f('ny'), P(x0, y0, z0), P(x1, y0, z0), P(x1, y0, z1), P(x0, y0, z1));
    this.quad(f('pz'), P(x0, y0, z1), P(x1, y0, z1), P(x1, y1, z1), P(x0, y1, z1));
    this.quad(f('nz'), P(x1, y0, z0), P(x0, y0, z0), P(x0, y1, z0), P(x1, y1, z0));
    if (collide) this.solid(x0, y0, z0, x1, y1, z1);
  }
  geo(m, g) {
    const s = g.index ? g.toNonIndexed() : g;
    const p = s.attributes.position, n = s.attributes.normal, k = this._b(m);
    const a = V(), b = V(), c = V();
    for (let i = 0; i < p.count; i += 3) {
      a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1); c.fromBufferAttribute(p, i + 2);
      const fn = b.clone().sub(a).cross(c.clone().sub(a));
      [a, b, c].forEach((q, j) => {
        k.p.push(q.x, q.y, q.z);
        k.n.push(n.getX(i + j), n.getY(i + j), n.getZ(i + j));
        k.u.push(...this._uv(q, fn));
      });
    }
  }
  /** bevelled box by centre */
  rbox(m, w, h, d, x, y, z, r = 0.03, ry = 0) {
    const g = new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2.01, h / 2.01, d / 2.01));
    g.rotateY(ry); g.translate(x, y, z); this.geo(m, g);
  }
  cyl(m, r0, r1, h, x, y, z, { rx = 0, ry = 0, rz = 0, seg = 16, open = false } = {}) {
    const g = new THREE.CylinderGeometry(r0, r1, h, seg, 1, open);
    g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)));
    g.translate(x, y, z); this.geo(m, g);
  }
  beam(m, a, b, w = 0.1, h = 0.1) {
    const A = V(...a), B = V(...b), d = B.clone().sub(A), len = d.length(); d.normalize();
    const up = Math.abs(d.y) > 0.99 ? V(0, 0, 1) : V(0, 1, 0);
    const y = up.sub(d.clone().multiplyScalar(up.dot(d))).normalize(), z = d.clone().cross(y);
    const g = new THREE.BoxGeometry(len, h, w);
    g.applyMatrix4(new THREE.Matrix4().makeBasis(d, y, z).setPosition(A.add(B).multiplyScalar(0.5)));
    this.geo(m, g);
  }
  /** Extruded polygon. axis 'z': pts=(x,y), t=z.  axis 'x': pts=(z,y), t=x. */
  prism(axis, pts, t0, t1, front, back = front, side = front, holes = []) {
    const v2 = a => a.map(p => new THREE.Vector2(p[0], p[1]));
    let c = v2(pts); if (THREE.ShapeUtils.isClockWise(c)) c.reverse();
    const hs = holes.map(h => { const q = v2(h); if (!THREE.ShapeUtils.isClockWise(q)) q.reverse(); return q; });
    const faces = THREE.ShapeUtils.triangulateShape(c, hs), all = c.concat(...hs);
    const flip = axis === 'x';
    const P = (p, t) => flip ? V(t, p.y, p.x) : V(p.x, p.y, t);
    for (const [i, j, k] of faces) {
      const [a, b, d] = flip ? [i, k, j] : [i, j, k];
      this.tri(front, P(all[a], t1), P(all[b], t1), P(all[d], t1));
      this.tri(back, P(all[d], t0), P(all[b], t0), P(all[a], t0));
    }
    for (const loop of [c, ...hs]) loop.forEach((p, i) => {
      const q = loop[(i + 1) % loop.length];
      if (flip) this.quad(side, P(p, t1), P(q, t1), P(q, t0), P(p, t0));
      else this.quad(side, P(p, t0), P(q, t0), P(q, t1), P(p, t1));
    });
  }
  /** Sloped slab; top points counter-clockwise seen from above */
  slab(pts, th, top, bottom, side, uvFn) {
    const t = pts.map(p => V(...p)), b = t.map(p => V(p.x, p.y - th, p.z));
    this.quad(top, t[0], t[1], t[2], t[3], uvFn && t.map(uvFn));
    this.quad(bottom, b[3], b[2], b[1], b[0]);
    for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; this.quad(side, b[i], b[j], t[j], t[i]); }
  }
  build(parent) {
    for (const [m, d] of this.buckets) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(d.p, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(d.n, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(d.u, 2));
      g.computeBoundingSphere();
      const mesh = new THREE.Mesh(g, m);
      mesh.castShadow = !m.transparent; mesh.receiveShadow = true;
      parent.add(mesh);
    }
    this.buckets.clear();
    return parent;
  }
}