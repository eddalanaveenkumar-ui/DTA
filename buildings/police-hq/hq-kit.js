import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const UP = new THREE.Vector3(0, 1, 0);

/** Collects geometry per material and merges it into very few draw calls. */
export class Kit {
  constructor(lib, colliders = []) {
    this.lib = lib; this.colliders = colliders;
    this.parts = new Map(); this.base = new THREE.Matrix4();
  }

  /** Run fn inside a translated/rotated local frame */
  place(x, y, z, ry, fn) {
    const prev = this.base.clone();
    this.base.multiply(new THREE.Matrix4().makeRotationY(ry).setPosition(x, y, z));
    fn();
    this.base.copy(prev);
  }

  geo(key, g, { p = [0, 0, 0], r = [0, 0, 0], q = null, keepUV = false } = {}) {
    if (g.index) g = g.toNonIndexed();
    const quat = q || new THREE.Quaternion().setFromEuler(new THREE.Euler(...r));
    g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(...p), quat, new THREE.Vector3(1, 1, 1)));
    g.applyMatrix4(this.base);
    if (!keepUV) {                          // world-space planar UVs, in metres
      const P = g.attributes.position, N = g.attributes.normal, uv = g.attributes.uv;
      for (let i = 0; i < P.count; i++) {
        const ax = Math.abs(N.getX(i)), ay = Math.abs(N.getY(i)), az = Math.abs(N.getZ(i));
        if (ax >= ay && ax >= az) uv.setXY(i, P.getZ(i), P.getY(i));
        else if (ay >= az) uv.setXY(i, P.getX(i), P.getZ(i));
        else uv.setXY(i, P.getX(i), P.getY(i));
      }
    }
    if (!this.parts.has(key)) this.parts.set(key, []);
    this.parts.get(key).push(g);
  }

  box(key, w, h, d, x, y, z, { bevel = 0, r } = {}) {
    const min = Math.min(w, h, d);
    const g = bevel && min > 0.02
      ? new RoundedBoxGeometry(w, h, d, 2, Math.min(bevel, min * 0.45))
      : new THREE.BoxGeometry(w, h, d);
    this.geo(key, g, { p: [x, y, z], r });
  }

  cyl(key, rt, rb, h, x, y, z, { seg = 16, r } = {}) {
    this.geo(key, new THREE.CylinderGeometry(rt, rb, h, seg), { p: [x, y, z], r });
  }

  /** Cylinder between two points (rails, lattice, pipes) */
  rod(key, a, b, radius = 0.03, seg = 8) {
    const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A);
    this.geo(key, new THREE.CylinderGeometry(radius, radius, d.length(), seg), {
      p: A.add(B).multiplyScalar(0.5).toArray(),
      q: new THREE.Quaternion().setFromUnitVectors(UP, d.normalize())
    });
  }

  plane(key, w, h, x, y, z, r = [0, 0, 0]) {
    this.geo(key, new THREE.PlaneGeometry(w, h), { p: [x, y, z], r, keepUV: true });
  }

  /** AABB collider in the current local frame */
  col(x0, y0, z0, x1, y1, z1) {
    const b = new THREE.Box3(new THREE.Vector3(x0, y0, z0), new THREE.Vector3(x1, y1, z1))
      .applyMatrix4(this.base);
    this.colliders.push(b);
    return b;
  }

  solid(key, w, h, d, x, y, z, opt) {
    this.box(key, w, h, d, x, y, z, opt);
    this.col(x - w / 2, y - h / 2, z - d / 2, x + w / 2, y + h / 2, z + d / 2);
  }

  /**
   * Wall with rectangular openings. axis 'x' runs along X at z=c; 'z' runs along Z at x=c.
   * openings: [{a, b, y0, y1}]. key=null creates colliders only.
   */
  wall(axis, c, from, to, y0, y1, t, key, openings = [], collide = true) {
    const cuts = [...new Set([from, to, ...openings.flatMap(o => [o.a, o.b])])]
      .filter(v => v >= from && v <= to).sort((a, b) => a - b);
    for (let i = 0; i < cuts.length - 1; i++) {
      const a = cuts[i], b = cuts[i + 1], mid = (a + b) / 2, len = b - a;
      const emit = (lo, hi) => {
        if (hi - lo < 0.01) return;
        const [w, d, x, z] = axis === 'x' ? [len, t, mid, c] : [t, len, c, mid];
        if (key) this.box(key, w, hi - lo, d, x, (lo + hi) / 2, z);
        if (collide) this.col(x - w / 2, lo, z - d / 2, x + w / 2, hi, z + d / 2);
      };
      let y = y0;
      for (const o of openings.filter(o => o.a < mid && o.b > mid).sort((p, q) => p.y0 - q.y0)) {
        if (o.y0 > y) emit(y, Math.min(o.y0, y1));
        y = Math.max(y, o.y1);
      }
      if (y < y1) emit(y, y1);
    }
  }

  build(parent, { shadows = true } = {}) {
    const meshes = [];
    for (const [key, list] of this.parts) {
      const mat = this.lib[key];
      if (!mat) throw new Error(`Missing material "${key}"`);
      const mesh = new THREE.Mesh(mergeGeometries(list, false), mat);
      mesh.castShadow = shadows && !mat.transparent && !mat.emissiveIntensity?.valueOf?.() > 0 || shadows && !mat.transparent;
      mesh.receiveShadow = true;
      mesh.name = key;
      list.forEach(g => g.dispose());
      parent.add(mesh); meshes.push(mesh);
    }
    this.parts.clear();
    return meshes;
  }
}