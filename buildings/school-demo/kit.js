import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

/** World-space box projection so brick courses stay continuous across wall segments. */
function worldUV(geo, tile) {
  const p = geo.attributes.position, n = geo.attributes.normal, uv = geo.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
    let u = p.getX(i), v = p.getY(i);
    if (ay >= ax && ay >= az) v = -p.getZ(i);
    else if (ax >= az) u = p.getZ(i);
    uv.setXY(i, u / tile, v / tile);
  }
}

/**
 * Collects static geometry per (layer, material) and merges it at the end,
 * so thousands of details cost only a few dozen draw calls.
 */
export class Builder {
  constructor(M) {
    this.M = M;
    this.layers = { ext: new Map(), int: new Map(), site: new Map() };
    this.colliders = [];
    this.walkables = [];
    this.hidden = new THREE.MeshBasicMaterial({ visible: false, side: THREE.DoubleSide });
  }

  add(geo, mat, layer = 'ext', keepUV = false) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    if (!keepUV && mat.userData.tile) worldUV(g, mat.userData.tile);
    const map = this.layers[layer];
    if (!map.has(mat)) map.set(mat, []);
    map.get(mat).push(g);
  }

  /** Box from min/max extents (order does not matter). */
  span(x0, x1, y0, y1, z0, z1, mat, layer) {
    const w = Math.abs(x1 - x0), h = Math.abs(y1 - y0), d = Math.abs(z1 - z0);
    if (w < 1e-3 || h < 1e-3 || d < 1e-3) return;
    const g = new THREE.BoxGeometry(w, h, d);
    g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    this.add(g, mat, layer);
  }

  solid(x0, x1, y0, y1, z0, z1) {
    const b = new THREE.Box3(
      new THREE.Vector3(Math.min(x0, x1), Math.min(y0, y1), Math.min(z0, z1)),
      new THREE.Vector3(Math.max(x0, x1), Math.max(y0, y1), Math.max(z0, z1)));
    this.colliders.push(b);
    return b;
  }

  /** Axis-relative box: axis 'x' = runs along X (d = z); axis 'z' = runs along Z (d = x). */
  ab(axis, s, e, y0, y1, d0, d1, mat, layer) {
    if (e - s < 1e-3) return;
    if (axis === 'x') this.span(s, e, y0, y1, d0, d1, mat, layer);
    else this.span(d0, d1, y0, y1, s, e, mat, layer);
  }

  solidAB(axis, s, e, y0, y1, d0, d1) {
    if (e - s < 1e-3) return;
    if (axis === 'x') this.solid(s, e, y0, y1, d0, d1);
    else this.solid(d0, d1, y0, y1, s, e);
  }

  cyl(rt, rb, h, x, y, z, mat, layer, seg = 12, rx = 0, rz = 0) {
    const g = new THREE.CylinderGeometry(rt, rb, h, seg);
    g.rotateX(rx); g.rotateZ(rz); g.translate(x, y, z);
    this.add(g, mat, layer);
  }

  /** Thin rod between two points (rails, pipes, fence wire). */
  rod(a, b, r, mat, layer, seg = 6) {
    const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b);
    const d = B.clone().sub(A);
    const g = new THREE.CylinderGeometry(r, r, d.length(), seg);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()));
    const m = A.add(B).multiplyScalar(0.5);
    g.translate(m.x, m.y, m.z);
    this.add(g, mat, layer);
  }

  /** Horizontal surface; up=false makes a ceiling. */
  plane(x0, x1, z0, z1, y, mat, layer, up = true) {
    const g = new THREE.PlaneGeometry(x1 - x0, z1 - z0);
    g.rotateX(up ? -Math.PI / 2 : Math.PI / 2);
    g.translate((x0 + x1) / 2, y, (z0 + z1) / 2);
    this.add(g, mat, layer);
  }

  /** Invisible floor used by downward raycasts. */
  walk(x0, x1, z0, z1, y) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0, z1 - z0).rotateX(-Math.PI / 2), this.hidden);
    m.position.set((x0 + x1) / 2, y, (z0 + z1) / 2);
    m.userData.walkable = true;
    this.walkables.push(m);
  }

  /** Invisible ramp running along X from (xa,ya) to (xb,yb). */
  ramp(xa, ya, xb, yb, z0, z1) {
    const v = (x, y, z) => new THREE.Vector3(x, y, z);
    const g = new THREE.BufferGeometry().setFromPoints([
      v(xa, ya, z0), v(xa, ya, z1), v(xb, yb, z1),
      v(xa, ya, z0), v(xb, yb, z1), v(xb, yb, z0)]);
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, this.hidden);
    m.userData.walkable = true;
    this.walkables.push(m);
  }

  /** Local frame for furniture / vehicles. y values are the BOTTOM of each part. */
  at(x, y, z, ry = 0, layer = 'int') {
    const mtx = new THREE.Matrix4().makeRotationY(ry).setPosition(x, y, z);
    const put = (g, mat) => { g.applyMatrix4(mtx); this.add(g, mat, layer); };
    return {
      box: (w, h, d, lx, ly, lz, mat) =>
        put(new THREE.BoxGeometry(w, h, d).translate(lx, ly + h / 2, lz), mat),
      round: (w, h, d, r, lx, ly, lz, mat) =>
        put(new RoundedBoxGeometry(w, h, d, 3, r).translate(lx, ly + h / 2, lz), mat),
      cyl: (r, h, lx, ly, lz, mat, rx = 0, rz = 0, seg = 14) =>
        put(new THREE.CylinderGeometry(r, r, h, seg).rotateX(rx).rotateZ(rz).translate(lx, ly, lz), mat),
      solid: (w, h, d, lx, ly, lz) => {
        const b = new THREE.Box3(
          new THREE.Vector3(lx - w / 2, ly, lz - d / 2),
          new THREE.Vector3(lx + w / 2, ly + h, lz + d / 2)).applyMatrix4(mtx);
        this.colliders.push(b);
      }
    };
  }

  build(groups) {
    for (const [name, map] of Object.entries(this.layers)) {
      for (const [mat, list] of map) {
        const mesh = new THREE.Mesh(mergeGeometries(list, false), mat);
        const soft = mat.transparent || mat.emissiveIntensity > 0 && mat.emissive?.getHex();
        mesh.castShadow = !soft;
        mesh.receiveShadow = true;
        mesh.name = `${name}-merged`;
        groups[name].add(mesh);
        list.forEach(g => g.dispose());
      }
    }
  }
}