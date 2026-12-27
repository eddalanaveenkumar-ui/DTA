import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const matrix = new THREE.Matrix4(), quat = new THREE.Quaternion(), euler = new THREE.Euler();
const one = new THREE.Vector3(1, 1, 1), pos = new THREE.Vector3();

/* World-scale box projection keeps texel density identical on every part */
function boxUV(geo, tile) {
  const p = geo.attributes.position, n = geo.attributes.normal, uv = geo.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
    let u, v;
    if (ax >= ay && ax >= az) { u = p.getZ(i); v = p.getY(i); }
    else if (ay >= az) { u = p.getX(i); v = p.getZ(i); }
    else { u = p.getX(i); v = p.getY(i); }
    uv.setXY(i, u / tile, v / tile);
  }
}

/** Collects parts per material and merges them, so thousands of details cost few draw calls. */
export class Batch {
  constructor() { this.parts = new Map(); }

  add(mat, geo, x, y, z, rx = 0, ry = 0, rz = 0, keepUV = false) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    g.clearGroups();
    matrix.compose(pos.set(x, y, z), quat.setFromEuler(euler.set(rx, ry, rz)), one);
    g.applyMatrix4(matrix);
    if (!keepUV) boxUV(g, mat.userData.tile || 1);
    if (!this.parts.has(mat)) this.parts.set(mat, []);
    this.parts.get(mat).push(g);
  }
  box(m, w, h, d, x, y, z, ry = 0, rx = 0, rz = 0) {
    this.add(m, new THREE.BoxGeometry(w, h, d), x, y, z, rx, ry, rz);
  }
  /* bevelled box */
  rbox(m, w, h, d, x, y, z, ry = 0, r = 0.03) {
    this.add(m, new RoundedBoxGeometry(w, h, d, 1, Math.min(r, Math.min(w, h, d) * 0.45)), x, y, z, 0, ry, 0);
  }
  cyl(m, r, h, x, y, z, rx = 0, rz = 0, rTop = r, seg = 14) {
    this.add(m, new THREE.CylinderGeometry(rTop, r, h, seg), x, y, z, rx, 0, rz);
  }
  ball(m, r, x, y, z, detail = 1) {
    this.add(m, new THREE.IcosahedronGeometry(r, detail), x, y, z);
  }
  /* textured panel that keeps 0..1 UVs (signs) */
  panel(m, w, h, x, y, z, ry = 0) {
    this.add(m, new THREE.PlaneGeometry(w, h), x, y, z, 0, ry, 0, true);
  }
  build(parent) {
    const meshes = [];
    for (const [mat, list] of this.parts) {
      const geo = mergeGeometries(list, false);
      list.forEach(g => g.dispose());
      const mesh = new THREE.Mesh(geo, mat);
      mesh.castShadow = !mat.transparent;
      mesh.receiveShadow = true;
      parent.add(mesh);
      meshes.push(mesh);
    }
    this.parts.clear();
    return meshes;
  }
}