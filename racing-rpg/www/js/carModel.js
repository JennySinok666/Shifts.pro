// ============================================================
//  Semi-realistic procedural cars with visible equipment.
//  Bodies are extruded side profiles (rounded edges, wheel arches),
//  with glass greenhouse, pillars, lights, grille, mirrors and plates.
//  Forward = +Z, up = +Y.
// ============================================================
import * as THREE from '../vendor/three.min.js';
import { BRAND_BY_ID, RARITIES, RARITY_INDEX } from './data.js';
import { M, paintMat, blobTexture, disposeObject } from './look.js';

export { blobTexture, disposeObject };

const V = (x, y, z) => new THREE.Vector3(x, y, z);

function mesh(geo, mat, x = 0, y = 0, z = 0) {
  const o = new THREE.Mesh(geo, mat);
  o.position.set(x, y, z);
  o.castShadow = true;
  o.receiveShadow = true;
  return o;
}

/** Extrude a side profile (shape x = car length, y = height) across the car width. */
function profileGeo(draw, width, bevel = 0.06, seg = 20) {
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
function beam(a, b, tw, th, mat) {
  const o = mesh(new THREE.BoxGeometry(tw, th, a.distanceTo(b)), mat);
  o.position.copy(a).add(b).multiplyScalar(0.5);
  o.lookAt(b);
  return o;
}
/** Round tube between two points */
function tube(a, b, r, mat, seg = 10) {
  const o = mesh(new THREE.CylinderGeometry(r, r, a.distanceTo(b), seg), mat);
  o.position.copy(a).add(b).multiplyScalar(0.5);
  o.quaternion.setFromUnitVectors(V(0, 1, 0), b.clone().sub(a).normalize());
  return o;
}
const cylX = (r, len, seg = 24) => new THREE.CylinderGeometry(r, r, len, seg).rotateZ(Math.PI / 2);
const cylZ = (r, len, seg = 20) => new THREE.CylinderGeometry(r, r, len, seg).rotateX(Math.PI / 2);
const box = (w, h, l) => new THREE.BoxGeometry(w, h, l);
/** rounded box via extrusion of a rounded rectangle (front view), extruded along Z */
function roundBox(w, h, l, r) {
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
function archLiner(g, cz, cy, r, width) {
  const geo = new THREE.CylinderGeometry(r - 0.006, r - 0.006, width, 20, 1, true, 0, Math.PI).rotateZ(Math.PI / 2);
  g.add(mesh(geo, M.well(), 0, cy, cz));
}

// common detailing
function details(g, d) {
  const hw = d.halfW;
  // door gaps + handles
  for (const sx of [-1, 1]) {
    for (const z of d.doors) g.add(mesh(box(0.006, d.belt - 0.42, 0.012), M.trim(), sx * (hw + 0.002), (d.belt + 0.4) / 2 + 0.02, z));
    if (d.doors.length) g.add(mesh(box(0.02, 0.035, 0.16), M.chrome(), sx * (hw + 0.006), d.belt - 0.12, d.doors[1] + 0.22));
    // side skirt
    g.add(mesh(box(0.05, 0.07, d.axleF - d.axleR - d.archR * 2 - 0.05), M.trim(), sx * (hw - 0.01), 0.29, (d.axleF + d.axleR) / 2));
    // mirror
    if (d.mirror) {
      const [mz, my] = d.mirror;
      g.add(mesh(box(0.06, 0.04, 0.06), M.trim(), sx * (hw + 0.03), my - 0.02, mz));
      const cap = mesh(roundBox(0.2, 0.11, 0.1, 0.04), M.trim(), sx * (hw + 0.13), my + 0.04, mz - 0.02);
      g.add(cap);
      g.add(mesh(box(0.16, 0.08, 0.01), M.chrome(), sx * (hw + 0.13), my + 0.04, mz - 0.075));
    }
  }
  // grille
  if (d.grille) { const [w, h, y, z] = d.grille; g.add(mesh(box(w, h, 0.06), M.grille(), 0, y, z)); }
  // plates
  g.add(mesh(box(0.5, 0.12, 0.02), M.plate(), 0, d.plateF[0], d.plateF[1]));
  const rp = mesh(box(0.5, 0.12, 0.02), M.plate(), 0, d.plateR[0], d.plateR[1]); rp.rotation.y = Math.PI; g.add(rp);
  // underbody (dark, avoids see-through)
  g.add(mesh(box(d.halfW * 2 - 0.2, 0.05, d.front - d.rear - 0.4), M.matteBlack(), 0, 0.26, (d.front + d.rear) / 2));
}

// ---------- body definitions ----------
// pillar beam that follows the body shaping (endpoints warped later)
function PB(a, b, tw, th, mat) { const o = beam(a, b, tw, th, mat); o.userData.beam = { a, b, tw, th }; return o; }

// body panels flagged for plan-view shaping
function B(geo, mat) { const o = mesh(geo, mat); o.userData.warp = true; return o; }

/** Taper the body toward the nose/tail and pull the greenhouse inward (tumblehome). */
function warpBody(chassis, def) {
  const zc = (def.front + def.rear) / 2, hl = (def.front - def.rear) / 2;
  const fac = (Y, Z) => {
    const e = Math.max(0, (Math.abs(Z - zc) / hl - 0.45) / 0.55);
    let f = 1 - def.taper * e * e;
    if (Y > def.belt) f *= 1 - def.tumble * Math.min(1, (Y - def.belt) / 0.5);
    if (Y < 0.42) f *= 1 - 0.05 * (0.42 - Y) / 0.18;
    return f;
  };
  chassis.traverse(o => {
    if (o.userData.beam) {
      const { a, b } = o.userData.beam;
      const A = a.clone(), Bv = b.clone();
      A.x *= fac(A.y, A.z); Bv.x *= fac(Bv.y, Bv.z);
      o.position.copy(A).add(Bv).multiplyScalar(0.5);
      o.lookAt(Bv);
      o.scale.z = A.distanceTo(Bv) / a.distanceTo(b);
      return;
    }
    if (!o.userData.warp) return;
    const p = o.geometry.attributes.position;
    const ox = o.position.x, oy = o.position.y, oz = o.position.z;
    for (let i = 0; i < p.count; i++) {
      const X = p.getX(i) + ox, Y = p.getY(i) + oy, Z = p.getZ(i) + oz;
      p.setX(i, X * fac(Y, Z) - ox);
    }
    p.needsUpdate = true;
    o.geometry.computeBoundingSphere();
  });
}

const BODIES = {
  hatch: {
    wheelR: 0.34, tireW: 0.25, track: 0.79, axleF: 1.3, axleR: -1.25, archR: 0.44, archY: 0.34,
    front: 2.12, rear: -2.08, halfW: 0.91, belt: 0.93, taper: 0.11, tumble: 0.13,
    doors: [0.8, -0.45], mirror: [0.78, 0.98],
    grille: [0.8, 0.14, 0.5, 2.125], plateF: [0.33, 2.115], plateR: [0.62, -2.08],
    hood: [0, 0.875, 1.42], deck: [0, 0.93, -1.86], roof: [0, 1.41, -0.5], nitro: [0, 1.44, -0.55, 'roof'],
    exhaustY: 0.3,
    build(g, P) {
      g.add(B(profileGeo(s => {
        s.moveTo(-2.0, 0.3); s.lineTo(-2.07, 0.55); s.quadraticCurveTo(-2.1, 0.88, -1.95, 0.93);
        s.lineTo(0.95, 0.93); s.quadraticCurveTo(1.7, 0.87, 2.03, 0.72);
        s.quadraticCurveTo(2.15, 0.6, 2.11, 0.38); s.lineTo(2.03, 0.24);
        s.lineTo(1.74, 0.24); s.absarc(1.3, 0.34, 0.44, 0, Math.PI, false);
        s.lineTo(0.86, 0.24); s.lineTo(-0.81, 0.24); s.absarc(-1.25, 0.34, 0.44, 0, Math.PI, false);
        s.lineTo(-1.69, 0.24); s.lineTo(-1.96, 0.24); s.closePath();
      }, 1.82, 0.11), P));
      archLiner(g, 1.3, 0.34, 0.44, 1.7); archLiner(g, -1.25, 0.34, 0.44, 1.7);
      // greenhouse glass
      g.add(B(profileGeo(s => {
        s.moveTo(-1.92, 0.9); s.lineTo(-1.82, 1.04); s.quadraticCurveTo(-1.62, 1.33, -1.25, 1.38);
        s.lineTo(-0.1, 1.4); s.quadraticCurveTo(0.12, 1.39, 0.25, 1.3); s.lineTo(0.9, 0.9); s.closePath();
      }, 1.56, 0.12), M.glass()));
      // roof skin
      g.add(B(profileGeo(s => {
        s.moveTo(-1.36, 1.32); s.quadraticCurveTo(-1.3, 1.398, -1.2, 1.404); s.lineTo(-0.1, 1.418);
        s.quadraticCurveTo(0.12, 1.41, 0.2, 1.33); s.closePath();
      }, 1.54, 0.05), P));
      for (const sx of [-1, 1]) {
        g.add(PB(V(sx * 0.76, 0.93, 0.86), V(sx * 0.72, 1.36, 0.22), 0.07, 0.07, P));            // A
        g.add(PB(V(sx * 0.785, 0.93, -0.45), V(sx * 0.785, 1.37, -0.45), 0.03, 0.08, M.trim())); // B
        // lights
        const hl = mesh(roundBox(0.42, 0.12, 0.12, 0.05), M.headlight(), sx * 0.58, 0.68, 2.02); hl.rotation.x = -0.5; g.add(hl);
        g.add(mesh(box(0.1, 0.04, 0.05), M.indicator(), sx * 0.75, 0.42, 2.08));
        const tl = mesh(roundBox(0.36, 0.13, 0.06, 0.04), M.taillight(), sx * 0.6, 0.8, -2.05); g.add(tl);
      }
      g.add(mesh(box(0.7, 0.05, 0.03), M.taillight(), 0, 0.84, -2.065)); // light bar
      g.add(mesh(box(1.1, 0.1, 0.05), M.grille(), 0, 0.3, 2.04)); // lower intake
    },
  },
  muscle: {
    wheelR: 0.36, tireW: 0.3, track: 0.83, axleF: 1.5, axleR: -1.42, archR: 0.47, archY: 0.36,
    front: 2.4, rear: -2.38, halfW: 0.98, belt: 0.97, taper: 0.09, tumble: 0.13,
    doors: [0.62, -0.62], mirror: [0.56, 1.0],
    grille: [1.0, 0.2, 0.62, 2.38], plateF: [0.36, 2.41], plateR: [0.56, -2.38],
    hood: [0, 0.96, 1.25], deck: [0, 0.97, -2.05], roof: [0, 1.42, -0.3], nitro: [0, 1.0, -1.95, 'deck'],
    exhaustY: 0.3,
    build(g, P) {
      g.add(B(profileGeo(s => {
        s.moveTo(-2.3, 0.3); s.lineTo(-2.37, 0.6); s.quadraticCurveTo(-2.4, 0.93, -2.22, 0.97);
        s.lineTo(0.55, 0.97); s.quadraticCurveTo(1.8, 0.96, 2.3, 0.84);
        s.quadraticCurveTo(2.43, 0.72, 2.39, 0.42); s.lineTo(2.3, 0.24);
        s.lineTo(1.97, 0.24); s.absarc(1.5, 0.36, 0.47, 0, Math.PI, false);
        s.lineTo(1.03, 0.24); s.lineTo(-0.95, 0.24); s.absarc(-1.42, 0.36, 0.47, 0, Math.PI, false);
        s.lineTo(-1.89, 0.24); s.lineTo(-2.2, 0.24); s.closePath();
      }, 1.96, 0.12), P));
      archLiner(g, 1.5, 0.36, 0.47, 1.84); archLiner(g, -1.42, 0.36, 0.47, 1.84);
      // hood power bulge
      g.add(B(profileGeo(s => {
        s.moveTo(0.7, 0.95); s.quadraticCurveTo(0.8, 1.03, 1.0, 1.03); s.lineTo(1.7, 1.0); s.quadraticCurveTo(2.0, 0.96, 2.1, 0.9); s.lineTo(2.1, 0.88); s.closePath();
      }, 0.8, 0.06), P));
      g.add(B(profileGeo(s => {
        s.moveTo(-1.62, 0.95); s.quadraticCurveTo(-1.0, 1.34, -0.55, 1.39); s.lineTo(-0.02, 1.4);
        s.quadraticCurveTo(0.15, 1.39, 0.24, 1.32); s.lineTo(0.66, 0.95); s.closePath();
      }, 1.62, 0.12), M.glass()));
      g.add(B(profileGeo(s => {
        s.moveTo(-0.75, 1.33); s.quadraticCurveTo(-0.65, 1.41, -0.5, 1.416); s.lineTo(0.0, 1.422);
        s.quadraticCurveTo(0.14, 1.412, 0.22, 1.34); s.closePath();
      }, 1.6, 0.05), P));
      for (const sx of [-1, 1]) {
        g.add(PB(V(sx * 0.79, 0.97, 0.64), V(sx * 0.75, 1.37, 0.2), 0.07, 0.07, P));
        g.add(PB(V(sx * 0.815, 0.97, -0.38), V(sx * 0.815, 1.38, -0.38), 0.03, 0.08, M.trim()));
        // quad round headlights
        for (const dx of [0.52, 0.76]) g.add(mesh(cylZ(0.085, 0.08), M.headlight(), sx * dx, 0.66, 2.37));
        g.add(mesh(roundBox(0.55, 0.1, 0.06, 0.03), M.taillight(), sx * 0.52, 0.8, -2.36));
      }
      // racing stripes
      const W = paintMat('#f4f4f4');
      for (const sx of [-0.17, 0.17]) {
        const st = B(profileGeo(s => {
          s.moveTo(0.58, 0.965); s.quadraticCurveTo(1.8, 0.955, 2.3, 0.835); s.lineTo(2.3, 0.849); s.quadraticCurveTo(1.8, 0.969, 0.58, 0.979); s.closePath();
        }, 0.22, 0), W);
        st.position.x = sx; g.add(st);
        g.add(mesh(box(0.22, 0.012, 0.55), W, sx, 1.428, -0.25));
        g.add(mesh(box(0.22, 0.012, 0.62), W, sx, 0.977, -1.9));
      }
      g.add(mesh(box(1.5, 0.1, 0.05), M.trim(), 0, 0.3, 2.36));
      g.add(mesh(box(1.4, 0.06, 0.08), M.chrome(), 0, 0.5, -2.37));
    },
  },
  buggy: {
    wheelR: 0.5, tireW: 0.4, track: 0.98, axleF: 1.32, axleR: -1.25, archR: 0.6, archY: 0.52,
    front: 1.95, rear: -1.86, halfW: 0.75, belt: 1.0, taper: 0.1, tumble: 0,
    doors: [], mirror: null,
    grille: null, plateF: [0.62, 1.93], plateR: [0.75, -1.87],
    hood: [0, 1.0, 1.15], deck: [0, 1.05, -1.5], roof: [0, 1.99, -0.32], nitro: [0, 1.12, -1.15, 'deck'],
    exhaustY: 0.82, offroadTires: true,
    build(g, P) {
      g.add(B(profileGeo(s => {
        s.moveTo(-1.8, 0.56); s.lineTo(-1.86, 0.96); s.lineTo(-1.2, 1.02); s.lineTo(0.6, 1.02);
        s.quadraticCurveTo(1.4, 1.0, 1.9, 0.8); s.lineTo(1.95, 0.56);
        s.absarc(1.32, 0.52, 0.6, 0, Math.PI, false); s.lineTo(0.72, 0.42); s.lineTo(-0.65, 0.42);
        s.absarc(-1.25, 0.52, 0.6, 0, Math.PI, false); s.closePath();
      }, 1.5, 0.08), P));
      archLiner(g, 1.32, 0.52, 0.6, 1.4); archLiner(g, -1.25, 0.52, 0.6, 1.4);
      // open cockpit floor + seats
      g.add(mesh(box(1.25, 0.06, 1.3), M.fabric(), 0, 1.04, -0.35));
      for (const sx of [-0.33, 0.33]) {
        g.add(mesh(roundBox(0.42, 0.12, 0.5, 0.05), M.fabric(), sx, 1.12, -0.35));
        const back = mesh(roundBox(0.42, 0.7, 0.12, 0.08), M.fabric(), sx, 1.42, -0.66); back.rotation.x = -0.15; g.add(back);
      }
      { const sw = mesh(new THREE.TorusGeometry(0.16, 0.02, 8, 24), M.trim(), 0.33, 1.42, 0.12); sw.rotation.x = -0.4; g.add(sw); }
      // roll cage
      const C = M.gunmetal();
      for (const sx of [-1, 1]) {
        g.add(tube(V(sx * 0.66, 1.0, -0.8), V(sx * 0.6, 1.95, -0.8), 0.045, C));
        g.add(tube(V(sx * 0.64, 1.0, 0.55), V(sx * 0.58, 1.92, 0.1), 0.045, C));
        g.add(tube(V(sx * 0.58, 1.92, 0.1), V(sx * 0.6, 1.95, -0.8), 0.045, C));
        g.add(tube(V(sx * 0.6, 1.95, -0.8), V(sx * 0.5, 1.05, -1.65), 0.04, C));
        g.add(tube(V(sx * 0.62, 1.05, -0.2), V(sx * 0.62, 1.5, -0.8), 0.03, C));
      }
      g.add(tube(V(-0.6, 1.95, -0.8), V(0.6, 1.95, -0.8), 0.045, C));
      g.add(tube(V(-0.58, 1.92, 0.1), V(0.58, 1.92, 0.1), 0.045, C));
      g.add(tube(V(-0.6, 1.95, -0.8), V(0.58, 1.92, 0.1), 0.035, C));
      g.add(mesh(box(1.12, 0.03, 0.86), P, 0, 1.975, -0.35));
      // light bar
      g.add(mesh(box(1.0, 0.08, 0.08), M.trim(), 0, 2.03, 0.08));
      for (let i = 0; i < 4; i++) g.add(mesh(cylZ(0.06, 0.05), M.headlight(), -0.36 + i * 0.24, 2.03, 0.13));
      // exposed engine
      g.add(mesh(roundBox(0.8, 0.42, 0.6, 0.06), M.alu(), 0, 1.22, -1.3));
      g.add(mesh(box(0.7, 0.08, 0.5), M.trim(), 0, 1.46, -1.3));
      for (const sx of [-1, 1]) {
        g.add(mesh(cylZ(0.07, 0.05), M.headlight(), sx * 0.45, 0.88, 1.9));
        g.add(mesh(cylZ(0.06, 0.04), M.taillight(), sx * 0.55, 0.85, -1.87));
      }
      g.add(mesh(box(1.3, 0.14, 0.12), M.matteBlack(), 0, 0.6, 1.92));
    },
  },
};

// ---------- equipment ----------
function glowInfo(item) {
  const r = RARITIES[RARITY_INDEX[item.rarity]];
  return { idx: RARITY_INDEX[item.rarity], glow: r.glow };
}
function brandMats(item, ud) {
  const b = BRAND_BY_ID[item.brand];
  const { glow, idx } = glowInfo(item);
  const main = paintMat(b.color);
  const acc = paintMat(b.accent);
  const led = new THREE.MeshStandardMaterial({ color: b.color, emissive: new THREE.Color(b.color), emissiveIntensity: 0.4 + glow * 2, roughness: 0.2 });
  if (idx >= 3) ud.glowMats.push({ m: led, base: 0.4 + glow * 2 });
  return { main, acc, led, b, idx };
}

// airfoil (chord along z, leading edge forward), extruded across `span`
function airfoil(span, chord, thick = 0.06) {
  const c = chord / 2;
  return profileGeo(s => {
    s.moveTo(c, 0);
    s.bezierCurveTo(c * 0.6, thick, -c * 0.4, thick * 0.9, -c, thick * 0.2);
    s.lineTo(-c, thick * 0.05);
    s.bezierCurveTo(-c * 0.3, -thick * 0.15, c * 0.5, -thick * 0.25, c, 0);
  }, span, 0.008, 16);
}

function buildWheel(def, side, item, ud) {
  const root = new THREE.Group();
  const spin = new THREE.Group();
  root.add(spin);
  const off = !!def.offroadTires || (item && item.brand === 'grizzly');
  const R = def.wheelR * (item && item.brand === 'grizzly' ? 1.06 : 1);
  const w = def.tireW;
  const rr = R * (off ? 0.58 : 0.68);
  // tire (lathe profile -> rounded sidewalls)
  const pts = [[rr + 0.01, -w / 2], [R - 0.05, -w / 2], [R - 0.015, -w / 2 + 0.02], [R, -w / 2 + 0.06],
    [R, w / 2 - 0.06], [R - 0.015, w / 2 - 0.02], [R - 0.05, w / 2], [rr + 0.01, w / 2]].map(([a, b]) => new THREE.Vector2(a, b));
  spin.add(mesh(new THREE.LatheGeometry(pts, 40).rotateZ(Math.PI / 2), M.rubber()));
  if (off) {
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * Math.PI * 2;
      for (const s of [-1, 1]) {
        const t = mesh(box(w * 0.42, 0.045, 0.11), M.rubber(), s * w * 0.24, Math.cos(a + s * 0.09) * R, Math.sin(a + s * 0.09) * R);
        t.rotation.x = a + s * 0.09; spin.add(t);
      }
    }
  }
  // rim barrel
  spin.add(mesh(new THREE.CylinderGeometry(rr, rr, w * 0.86, 28, 1, true).rotateZ(Math.PI / 2), M.alu()));
  // brake disc (spins) + caliper (static)
  spin.add(mesh(cylX(rr * 0.8, 0.03, 28), M.disc(), side * (w / 2 - 0.13), 0, 0));
  const b = item && BRAND_BY_ID[item.brand];
  const calMat = b ? paintMat(b.color) : paintMat('#5a5d63', { metalness: 0.6 });
  const cal = mesh(roundBox(0.06, 0.2, 0.12, 0.03), calMat, side * (w / 2 - 0.09), rr * 0.5, -rr * 0.35);
  cal.rotation.x = 0.6; root.add(cal);

  // rim face (built facing +x, mirrored for left side)
  const face = new THREE.Group();
  face.position.x = side * (w / 2 - 0.05);
  face.scale.x = side;
  spin.add(face);
  const spokes = (n, mat, width = 0.05, depth = 0.03, twist = 0, pair = 0) => {
    for (let i = 0; i < n; i++) for (const p of pair ? [-pair, pair] : [0]) {
      const a = (i / n) * Math.PI * 2 + p;
      const len = rr - 0.06;
      const s = mesh(box(depth, len, width), mat, -0.01, Math.cos(a) * (0.06 + len / 2), Math.sin(a) * (0.06 + len / 2));
      s.rotation.x = a; s.rotation.y = twist;
      face.add(s);
    }
  };
  const hub = (mat, r = 0.075) => {
    face.add(mesh(cylX(r, 0.05, 20), mat, 0.005, 0, 0));
    for (let i = 0; i < 5; i++) { const a = (i / 5) * Math.PI * 2; face.add(mesh(cylX(0.012, 0.03, 8), M.chrome(), 0.03, Math.cos(a) * r * 0.65, Math.sin(a) * r * 0.65)); }
  };
  const lip = mat => face.add(mesh(new THREE.TorusGeometry(rr - 0.012, 0.018, 8, 36).rotateY(Math.PI / 2), mat, 0.0, 0, 0));
  const style = b ? b.style : -1;
  if (style === -1) { spokes(5, M.alu(), 0.07); hub(M.alu()); lip(M.alu()); }
  else if (style === 0) { spokes(5, M.gunmetal(), 0.035, 0.03, 0, 0.11); hub(M.gunmetal()); lip(M.chrome()); }
  else if (style === 1) {
    spokes(12, M.alu(), 0.025, 0.025); hub(M.alu());
    const { main } = brandMats(item, ud); lip(main);
  } else if (style === 2) {
    face.add(mesh(cylX(rr - 0.02, 0.02, 28), M.matteBlack(), -0.03, 0, 0));
    spokes(8, M.alu(), 0.06, 0.03, 0.5); hub(paintMat(b.color)); lip(M.alu());
  } else if (style === 3) { spokes(7, M.gold(), 0.05); hub(M.gold()); lip(M.chrome()); }
  else {
    face.add(mesh(cylX(rr - 0.02, 0.025, 28), M.matteBlack(), -0.02, 0, 0));
    for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; face.add(mesh(cylX(0.045, 0.03, 12), M.well(), 0.0, Math.cos(a) * rr * 0.55, Math.sin(a) * rr * 0.55)); }
    for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2; face.add(mesh(cylX(0.012, 0.03, 6), M.chrome(), 0.01, Math.cos(a) * (rr - 0.03), Math.sin(a) * (rr - 0.03))); }
    hub(paintMat(b.color));
  }
  // epic/legendary: LED ring on the brake disc edge
  if (item && RARITY_INDEX[item.rarity] >= 3) {
    const { led } = brandMats(item, ud);
    root.add(mesh(new THREE.TorusGeometry(rr * 0.82, 0.008, 6, 36).rotateY(Math.PI / 2), led, side * (w / 2 - 0.115), 0, 0));
  }
  ud.wheels.push(spin);
  return root;
}

function buildSpoiler(def, item, ud) {
  const g = new THREE.Group();
  const { main, acc, led, b, idx } = brandMats(item, ud);
  const s = 1 + idx * 0.05;
  const span = def.halfW * 2 - 0.1;
  const [x, y, z] = b.style === 4 ? def.roof : def.deck;
  g.position.set(x, y, z);
  if (b.style === 0) { // GT wing
    for (const sx of [-0.45, 0.45]) g.add(mesh(box(0.025, 0.48 * s, 0.18), M.gunmetal(), sx, 0.24 * s, 0.02));
    const w = mesh(airfoil(span * s, 0.46), M.carbon(), 0, 0.5 * s, -0.05); w.rotation.x = 0.12; g.add(w);
    for (const sx of [-1, 1]) g.add(mesh(box(0.012, 0.2, 0.46), main, sx * span * s / 2, 0.5 * s, -0.06));
    if (idx >= 2) g.add(mesh(box(span * s * 0.9, 0.012, 0.012), led, 0, 0.53 * s, -0.29));
  } else if (b.style === 1) { // ducktail
    g.add(mesh(profileGeo(sh => { sh.moveTo(0.18, 0); sh.lineTo(-0.16, 0); sh.quadraticCurveTo(-0.22, 0.02, -0.25, 0.1 * s); sh.quadraticCurveTo(-0.02, 0.06, 0.18, 0.012); }, span - 0.1, 0.02), main, 0, 0.0, -0.02));
    g.add(mesh(box(span - 0.2, 0.012, 0.012), idx >= 2 ? led : acc, 0, 0.1 * s, -0.26));
  } else if (b.style === 2) { // twin element
    for (const sx of [-0.5, 0.5]) g.add(mesh(box(0.03, 0.62 * s, 0.12), M.carbon(), sx, 0.31 * s, 0));
    const w1 = mesh(airfoil(span * s, 0.42), M.carbon(), 0, 0.42 * s, -0.02); w1.rotation.x = 0.08; g.add(w1);
    const w2 = mesh(airfoil(span * s, 0.26, 0.04), main, 0, 0.56 * s, -0.2); w2.rotation.x = 0.35; g.add(w2);
    for (const sx of [-1, 1]) g.add(mesh(box(0.012, 0.3, 0.5), main, sx * span * s / 2, 0.48 * s, -0.08));
    if (idx >= 2) g.add(mesh(box(span * s * 0.9, 0.012, 0.012), led, 0, 0.6 * s, -0.33));
  } else if (b.style === 3) { // swan neck
    for (const sx of [-0.42, 0.42]) {
      const curve = new THREE.QuadraticBezierCurve3(V(sx, 0, 0.1), V(sx, 0.8 * s, 0.25), V(sx, 0.66 * s, -0.12));
      g.add(mesh(new THREE.TubeGeometry(curve, 16, 0.025, 8), M.gold()));
    }
    const w = mesh(airfoil(span * s, 0.48), main, 0, 0.6 * s, -0.12); w.rotation.x = 0.14; g.add(w);
    for (const sx of [-1, 1]) g.add(mesh(box(0.012, 0.28, 0.56), M.gold(), sx * span * s / 2, 0.6 * s, -0.12));
  } else { // roof spoiler
    g.add(mesh(profileGeo(sh => { sh.moveTo(0.1, -0.02); sh.lineTo(-0.3, -0.03); sh.quadraticCurveTo(-0.42, -0.02, -0.46, 0.04); sh.quadraticCurveTo(-0.1, 0.04, 0.1, 0.0); }, 1.4 * s, 0.03), main, 0, 0.0, -0.72));
    if (idx >= 2) g.add(mesh(box(1.1, 0.02, 0.012), led, 0, 0.03, -1.18));
  }
  return g;
}

function buildBumper(def, item, ud) {
  if (!item) return null;
  const g = new THREE.Group();
  g.position.set(0, 0, def.front);
  const { main, acc, led, b, idx } = brandMats(item, ud);
  const W = def.halfW * 2;
  if (b.style === 0) { // splitter
    g.add(mesh(roundBox(W * 0.98, 0.025, 0.38, 0.01), M.carbon(), 0, 0.25, 0.02));
    g.add(mesh(box(W * 0.98, 0.012, 0.012), main, 0, 0.27, 0.21));
    for (const sx of [-1, 1]) g.add(mesh(box(0.012, 0.12, 0.3), M.carbon(), sx * W * 0.48, 0.3, 0.04));
  } else if (b.style === 1) { // canards + lip
    g.add(mesh(roundBox(W * 0.95, 0.03, 0.22, 0.01), M.carbon(), 0, 0.25, -0.02));
    for (const sx of [-1, 1]) for (const [dy, a] of [[0.36, 0.3], [0.48, 0.22]]) {
      const c = mesh(box(0.26, 0.01, 0.16), M.carbon(), sx * (W / 2 - 0.12), dy, -0.06); c.rotation.z = sx * a; g.add(c);
    }
    g.add(mesh(box(W * 0.9, 0.01, 0.012), main, 0, 0.27, 0.09));
  } else if (b.style === 2) { // skid plate + tow hook
    const p = mesh(box(W * 0.8, 0.02, 0.5), M.alu(), 0, 0.27, -0.12); p.rotation.x = -0.15; g.add(p);
    g.add(mesh(box(0.08, 0.06, 0.12), main, 0.4, 0.36, 0.02));
    if (idx >= 2) g.add(mesh(box(W * 0.7, 0.015, 0.015), led, 0, 0.3, 0.12));
  } else if (b.style === 3) { // chrome bar
    g.add(mesh(cylX(0.06, W * 0.92), M.chrome(), 0, 0.42, 0.06));
    for (const sx of [-1, 1]) g.add(mesh(cylZ(0.035, 0.15), M.chrome(), sx * W * 0.35, 0.42, -0.02));
    g.add(mesh(box(0.4, 0.02, 0.02), M.gold(), 0, 0.5, 0.06));
  } else { // bull bar
    const T = M.matteBlack();
    const z = 0.22;
    for (const sx of [-0.5, 0.5]) g.add(tube(V(sx, 0.28, z), V(sx, 0.95, z - 0.05), 0.045, T));
    g.add(tube(V(-0.62, 0.62, z), V(0.62, 0.62, z), 0.045, T));
    g.add(tube(V(-0.5, 0.95, z - 0.05), V(0.5, 0.95, z - 0.05), 0.04, T));
    for (const sx of [-0.5, 0.5]) g.add(tube(V(sx, 0.4, z), V(sx * 1.1, 0.45, -0.12), 0.035, T));
    for (const sx of [-0.28, 0.28]) { g.add(mesh(cylZ(0.08, 0.08), M.trim(), sx, 0.78, z + 0.02)); g.add(mesh(cylZ(0.065, 0.02), M.headlight(), sx, 0.78, z + 0.065)); }
    g.add(mesh(box(0.4, 0.05, 0.02), main, 0, 0.62, z + 0.05));
  }
  return g;
}

function buildTurbo(def, item, ud) {
  const g = new THREE.Group();
  const { main, acc, led, b, idx } = brandMats(item, ud);
  const s = 1 + idx * 0.06;
  g.position.set(...def.hood);
  if (b.style === 0) { // ram scoop
    g.add(mesh(profileGeo(sh => { sh.moveTo(-0.45, 0); sh.quadraticCurveTo(-0.3, 0.16 * s, 0.1, 0.17 * s); sh.lineTo(0.3, 0.17 * s); sh.lineTo(0.32, 0.0); sh.closePath(); }, 0.62 * s, 0.04), main));
    g.add(mesh(box(0.48 * s, 0.11 * s, 0.03), M.grille(), 0, 0.09 * s, 0.31));
  } else if (b.style === 1) { // twin snorkels
    for (const sx of [-0.28, 0.28]) {
      g.add(mesh(new THREE.CylinderGeometry(0.075, 0.09, 0.34 * s, 18), M.carbon(), sx, 0.17 * s, -0.1));
      const top = mesh(cylZ(0.085, 0.14, 18), main, sx, 0.36 * s, -0.06); g.add(top);
      g.add(mesh(cylZ(0.06, 0.02, 18), M.matteBlack(), sx, 0.36 * s, 0.01));
    }
  } else if (b.style === 2) { // blower with butterfly hat
    g.add(mesh(roundBox(0.62 * s, 0.2, 0.62, 0.04), M.alu(), 0, 0.1, 0));
    g.add(mesh(new THREE.CylinderGeometry(0.2 * s, 0.24 * s, 0.24, 28), main, 0, 0.32, 0));
    g.add(mesh(new THREE.CylinderGeometry(0.17 * s, 0.17 * s, 0.03, 28), M.chrome(), 0, 0.45, 0));
    if (idx >= 2) g.add(mesh(new THREE.TorusGeometry(0.22 * s, 0.01, 6, 28).rotateX(Math.PI / 2), led, 0, 0.22, 0));
  } else if (b.style === 3) { // NACA style gold intake
    g.add(mesh(profileGeo(sh => { sh.moveTo(-0.4, 0); sh.quadraticCurveTo(0, 0.07, 0.35, 0.06); sh.lineTo(0.36, 0); sh.closePath(); }, 0.8 * s, 0.03), main));
    g.add(mesh(box(0.55 * s, 0.045, 0.02), M.matteBlack(), 0, 0.035, 0.36));
    g.add(mesh(box(0.6 * s, 0.012, 0.02), M.gold(), 0, 0.065, 0.36));
  } else { // supercharger stack
    const blk = mesh(roundBox(0.66 * s, 0.3 * s, 0.8, 0.05), M.alu(), 0, 0.15 * s, -0.05); g.add(blk);
    for (let i = 0; i < 6; i++) g.add(mesh(box(0.68 * s, 0.015, 0.03), M.chrome(), 0, 0.05 + i * 0.04 * s, 0.36));
    g.add(mesh(roundBox(0.5 * s, 0.16, 0.42, 0.04), main, 0, 0.36 * s, 0.0));
    for (const sx of [-0.13, 0.13]) g.add(mesh(new THREE.CylinderGeometry(0.08, 0.1, 0.24, 18), M.chrome(), sx, 0.56 * s, 0.02));
    g.add(mesh(cylX(0.06, 0.05), M.matteBlack(), 0.36 * s, 0.12, 0.3));
  }
  return g;
}

function buildNitro(def, item, ud) {
  const g = new THREE.Group();
  const { main, led, idx } = brandMats(item, ud);
  const n = 1 + Math.floor(idx / 2);
  const [x, y, z, mount] = def.nitro;
  g.position.set(x, y, z);
  if (mount === 'roof') { // roof rack
    for (const sz of [-0.32, 0.32]) g.add(mesh(box(1.3, 0.04, 0.05), M.matteBlack(), 0, 0.0, sz));
  }
  for (let i = 0; i < n; i++) {
    const zz = (i - (n - 1) / 2) * 0.3;
    const len = 0.8;
    g.add(mesh(new THREE.CapsuleGeometry(0.12, len, 6, 20).rotateZ(Math.PI / 2), main, 0, 0.12, zz));
    g.add(mesh(cylX(0.05, 0.1, 12), M.chrome(), len / 2 + 0.16, 0.12, zz));
    g.add(mesh(cylZ(0.03, 0.08, 10), M.chrome(), len / 2 + 0.2, 0.12, zz + 0.02));
    for (const sx of [-0.25, 0.25]) g.add(mesh(new THREE.TorusGeometry(0.125, 0.012, 6, 20).rotateY(Math.PI / 2), M.matteBlack(), sx, 0.12, zz));
    if (idx >= 3) g.add(mesh(new THREE.TorusGeometry(0.123, 0.006, 6, 20).rotateY(Math.PI / 2), led, 0, 0.12, zz));
  }
  return g;
}

function buildExhaust(def, item, ud) {
  const g = new THREE.Group();
  const pts = [];
  const z = def.rear + 0.05;
  const y = def.exhaustY;
  const tip = (x, py, pz, r, mat, len = 0.3, dir = 'z') => {
    if (dir === 'z') {
      g.add(mesh(cylZ(r, len, 20), mat, x, py, pz));
      g.add(mesh(cylZ(r * 0.78, 0.02, 16), M.well(), x, py, pz - len / 2 - 0.001));
      pts.push(V(x, py, pz - len / 2));
    } else { // vertical stack
      g.add(mesh(new THREE.CylinderGeometry(r, r, len, 20), mat, x, py, pz));
      g.add(mesh(new THREE.CylinderGeometry(r * 0.78, r * 0.78, 0.02, 16), M.well(), x, py + len / 2 + 0.001, pz));
      pts.push(V(x, py + len / 2, pz));
    }
  };
  if (!item) tip(0.55, y, z, 0.045, M.steel(), 0.2);
  else {
    const { main, led, b, idx } = brandMats(item, ud);
    if (b.style === 0) for (const x of [-0.62, -0.46, 0.46, 0.62]) tip(x, y, z, 0.055, M.chrome());
    else if (b.style === 1) {
      for (const sx of [-1, 1]) {
        const px = sx * (def.halfW + 0.02);
        g.add(mesh(cylZ(0.06, 0.9, 18), M.chrome(), px, 0.32, def.axleR + def.archR + 0.55));
        pts.push(V(px, 0.32, def.axleR + def.archR + 0.1));
        g.add(mesh(cylZ(0.065, 0.05, 18), main, px, 0.32, def.axleR + def.archR + 0.12));
      }
    } else if (b.style === 2) {
      for (const x of [-0.42, 0.42]) { tip(x, y, z, 0.075, M.chrome(), 0.3); if (idx >= 2) g.add(mesh(new THREE.TorusGeometry(0.07, 0.008, 6, 20), led, x, y, z - 0.15)); }
    } else if (b.style === 3) {
      for (const x of [-0.5, 0.5]) tip(x, y, z, 0.08, M.gold(), 0.32);
    } else {
      for (const x of [-0.45, 0.45]) tip(x, def.deck[1] + 0.3, def.deck[2] + 0.6, 0.07, M.chrome(), 0.75, 'y');
      g.add(mesh(box(1.0, 0.04, 0.04), main, 0, def.deck[1] + 0.45, def.deck[2] + 0.6));
    }
  }
  ud.exhausts = pts;
  return g;
}

/**
 * Build a full car. `items` = map slotId -> item (or undefined).
 */
export function buildCar(bodyId, paint, items = {}) {
  const def = BODIES[bodyId];
  const root = new THREE.Group();
  const chassis = new THREE.Group();
  root.add(chassis);
  const ud = { glowMats: [], wheels: [], frontWheels: [], exhausts: [], chassis, def };
  const P = paintMat(paint);
  def.build(chassis, P);
  warpBody(chassis, def);
  details(chassis, def);

  const wheelPos = [
    [-def.track, def.axleF, -1, true], [def.track, def.axleF, 1, true],
    [-def.track, def.axleR, -1, false], [def.track, def.axleR, 1, false],
  ];
  for (const [x, z, side, front] of wheelPos) {
    const pivot = new THREE.Group();
    pivot.position.set(x, def.wheelR * (items.wheels && items.wheels.brand === 'grizzly' ? 1.06 : 1), z);
    pivot.add(buildWheel(def, side, items.wheels, ud));
    root.add(pivot);
    if (front) ud.frontWheels.push(pivot);
  }
  if (items.wheels && items.wheels.brand === 'grizzly') chassis.position.y = def.wheelR * 0.06;

  if (items.spoiler) chassis.add(buildSpoiler(def, items.spoiler, ud));
  const bump = buildBumper(def, items.bumper, ud); if (bump) chassis.add(bump);
  if (items.turbo) chassis.add(buildTurbo(def, items.turbo, ud));
  if (items.nitro) chassis.add(buildNitro(def, items.nitro, ud));
  chassis.add(buildExhaust(def, items.exhaust, ud));

  // legendary underglow
  const legend = Object.values(items).find(it => it && it.rarity === 'legendary');
  if (legend) {
    const glow = new THREE.Mesh(
      new THREE.PlaneGeometry(2.6, 4.8).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: BRAND_BY_ID[legend.brand].color, transparent: true, opacity: 0.5, depthWrite: false, blending: THREE.AdditiveBlending, map: blobTexture() }),
    );
    glow.position.y = 0.025;
    root.add(glow);
    ud.underglow = glow;
  }
  // soft contact shadow (ambient occlusion under the car)
  const sh = new THREE.Mesh(
    new THREE.PlaneGeometry(def.halfW * 2 + 0.6, def.front - def.rear + 0.6).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.55, depthWrite: false, map: blobTexture() }),
  );
  sh.position.set(0, 0.015, (def.front + def.rear) / 2);
  root.add(sh);

  root.userData = ud;
  return root;
}

/** per-frame visual animation */
export function animateCar(car, dt, speed, steer, t) {
  const ud = car.userData;
  const spin = (speed * dt) / ud.def.wheelR;
  for (const w of ud.wheels) w.rotation.x += spin;
  for (const p of ud.frontWheels) p.rotation.y = -steer * 0.45;
  for (const g of ud.glowMats) g.m.emissiveIntensity = g.base * (0.75 + 0.35 * Math.sin(t * 4));
  if (ud.underglow) ud.underglow.material.opacity = 0.4 + 0.12 * Math.sin(t * 3);
}
