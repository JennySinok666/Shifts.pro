// Shared geometry helpers for car building
import * as THREE from '../vendor/three.min.js';
import { M } from './look.js';

export const V = (x, y, z) => new THREE.Vector3(x, y, z);

export function mesh(geo, mat, x = 0, y = 0, z = 0) {
  const o = new THREE.Mesh(geo, mat);
  o.position.set(x, y, z);
  o.castShadow = true;
  o.receiveShadow = true;
  return o;
}

/** Extrude a side profile (shape x = car length, y = height) across the car width. */
export function profileGeo(draw, width, bevel = 0.06, seg = 20) {
  const s = new THREE.Shape();
  draw(s);
  const depth = Math.max(0.001, width - 2 * bevel);
  const g = new THREE.ExtrudeGeometry(s, bevel > 0
    ? { depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 4, curveSegments: seg }
    : { depth: width, bevelEnabled: false, curveSegments: seg });
  g.translate(0, 0, -(bevel > 0 ? depth : width) / 2);
  g.rotateY(-Math.PI / 2);
  g.computeVertexNormals();
  return g;
}

/** Box stretched between two points */
export function beam(a, b, tw, th, mat) {
  const o = mesh(new THREE.BoxGeometry(tw, th, a.distanceTo(b)), mat);
  o.position.copy(a).add(b).multiplyScalar(0.5);
  o.lookAt(b);
  return o;
}
/** Round tube between two points */
export function tube(a, b, r, mat, seg = 10) {
  const o = mesh(new THREE.CylinderGeometry(r, r, a.distanceTo(b), seg), mat);
  o.position.copy(a).add(b).multiplyScalar(0.5);
  o.quaternion.setFromUnitVectors(V(0, 1, 0), b.clone().sub(a).normalize());
  return o;
}
export const cylX = (r, len, seg = 24) => new THREE.CylinderGeometry(r, r, len, seg).rotateZ(Math.PI / 2);
export const cylZ = (r, len, seg = 20) => new THREE.CylinderGeometry(r, r, len, seg).rotateX(Math.PI / 2);
export const box = (w, h, l) => new THREE.BoxGeometry(w, h, l);
/** rounded box via extrusion of a rounded rectangle (front view), extruded along Z */
export function roundBox(w, h, l, r) {
  const s = new THREE.Shape();
  const x = -w / 2, y = -h / 2;
  r = Math.min(r, w / 2, h / 2);
  s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + h - r); s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y);
  const g = new THREE.ExtrudeGeometry(s, { depth: l, bevelEnabled: false, curveSegments: 6 });
  g.translate(0, 0, -l / 2);
  g.computeVertexNormals();
  return g;
}

// wheel-arch liner so arches look dark inside
export function archLiner(g, cz, cy, r, width) {
  const geo = new THREE.CylinderGeometry(r - 0.006, r - 0.006, width, 20, 1, true, 0, Math.PI).rotateZ(Math.PI / 2);
  g.add(mesh(geo, M.well(), 0, cy, cz));
}

/**
 * Merge every mesh under `group` into one mesh per material (huge draw-call saving
 * on mobile). Objects with userData.dynamic (and their children) are left alone.
 */
export function mergeStatic(group) {
  group.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(group.matrixWorld).invert();
  const buckets = new Map();
  const victims = [];
  const visit = (o) => {
    for (const c of o.children) {
      if (c.userData.dynamic) continue;
      if (c.isMesh && !c.isSkinnedMesh) victims.push(c);
      visit(c);
    }
  };
  visit(group);
  const m = new THREE.Matrix4(), nm = new THREE.Matrix3();
  for (const mesh of victims) {
    m.multiplyMatrices(inv, mesh.matrixWorld);
    nm.getNormalMatrix(m);
    const flip = m.determinant() < 0;
    const g = mesh.geometry;
    const pos = g.attributes.position, nor = g.attributes.normal, uv = g.attributes.uv;
    const idx = g.index;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const groups = Array.isArray(mesh.material) && g.groups.length ? g.groups : [{ start: 0, count: idx ? idx.count : pos.count, materialIndex: 0 }];
    for (const gr of groups) {
      const mat = mats[gr.materialIndex];
      if (!mat) continue;
      let b = buckets.get(mat);
      if (!b) { b = { p: [], n: [], u: [] }; buckets.set(mat, b); }
      const v = new THREE.Vector3(), n = new THREE.Vector3();
      const end = Math.min(gr.start + gr.count, idx ? idx.count : pos.count);
      for (let t = gr.start; t + 2 < end + 0; t += 3) {
        const tri = [t, t + 1, t + 2];
        if (flip) tri.reverse();
        for (const k of tri) {
          const i = idx ? idx.getX(k) : k;
          v.fromBufferAttribute(pos, i).applyMatrix4(m);
          b.p.push(v.x, v.y, v.z);
          if (nor) { n.fromBufferAttribute(nor, i).applyMatrix3(nm).normalize(); b.n.push(n.x, n.y, n.z); } else b.n.push(0, 1, 0);
          if (uv) b.u.push(uv.getX(i), uv.getY(i)); else b.u.push(0, 0);
        }
      }
    }
  }
  for (const o of victims) { o.parent.remove(o); o.geometry.dispose(); }
  // drop now-empty helper groups
  const prune = (o) => { for (const c of [...o.children]) { if (c.userData.dynamic) continue; prune(c); if (!c.isMesh && c.type === 'Group' && c.children.length === 0) o.remove(c); } };
  prune(group);
  for (const [mat, b] of buckets) {
    if (!b.p.length) continue;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(b.p, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(b.n, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(b.u, 2));
    geo.computeBoundingSphere();
    const mm = new THREE.Mesh(geo, mat);
    mm.castShadow = !mat.transparent; mm.receiveShadow = true;
    group.add(mm);
  }
}
