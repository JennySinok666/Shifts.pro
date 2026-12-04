// ============================================================
//  Car bodies modeled after real cars, built by lofting smooth
//  cross-sections along the car length (like a real body shell):
//  wheel arches are cut into the sections, the greenhouse is a second
//  loft whose panels are glass / paint / trim per region.
//  Forward = +Z, up = +Y, units = meters (real dimensions).
// ============================================================
import * as THREE from '../vendor/three.min.js';
import { M, paintMat } from './look.js';
import { V, mesh, box, cylZ, cylX, roundBox, profileGeo, tube } from './geom.js';

// ---------- 1D smooth curve through keyframes (cubic Hermite) ----------
function curve(keys) {
  const n = keys.length;
  const m = keys.map((k, i) => {
    const a = keys[Math.max(0, i - 1)], b = keys[Math.min(n - 1, i + 1)];
    return (b[1] - a[1]) / (b[0] - a[0] || 1);
  });
  return z => {
    if (z <= keys[0][0]) return keys[0][1];
    if (z >= keys[n - 1][0]) return keys[n - 1][1];
    let i = 0; while (z > keys[i + 1][0]) i++;
    const [z1, v1] = keys[i], [z2, v2] = keys[i + 1];
    const h = z2 - z1, t = (z - z1) / h, t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * v1 + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * v2 + (t3 - t2) * h * m[i + 1];
  };
}
const K = v => (typeof v === 'number' ? () => v : curve(v));

// ---------- loft ----------
/**
 * stations: [{ z, ring: [[x,y], ...] }] — half ring from bottom center (x=0)
 * around the right side to top center (x=0). Mirrored for the left side.
 * segMat(zMid, h) -> material index, h = half-ring segment index.
 */
function loft(stations, segMat, mats) {
  const S = stations.length, n = stations[0].ring.length, R = 2 * n - 2;
  const pos = [];
  for (const st of stations) {
    const full = st.ring.slice();
    for (let k = n - 2; k >= 1; k--) full.push([-st.ring[k][0], st.ring[k][1]]);
    for (const [x, y] of full) pos.push(x, y, st.z);
  }
  const half = k => (k <= n - 1 ? k : 2 * n - 2 - k);
  const groups = mats.map(() => []);
  for (let i = 0; i < S - 1; i++) {
    const zMid = (stations[i].z + stations[i + 1].z) / 2;
    for (let k = 0; k < R; k++) {
      const k2 = (k + 1) % R;
      const h = Math.min(half(k), half(k2));
      const a = i * R + k, b = (i + 1) * R + k, c = (i + 1) * R + k2, d = i * R + k2;
      groups[segMat(zMid, h)].push(a, c, b, a, d, c);
    }
  }
  // end caps (own vertices so the shell normals stay smooth)
  const caps = [];
  for (const [si, dir] of [[0, -1], [S - 1, 1]]) {
    const base = pos.length / 3;
    let cx = 0, cy = 0;
    for (let k = 0; k < R; k++) { cx += pos[(si * R + k) * 3]; cy += pos[(si * R + k) * 3 + 1]; }
    pos.push(cx / R, cy / R, stations[si].z);
    for (let k = 0; k < R; k++) pos.push(pos[(si * R + k) * 3], pos[(si * R + k) * 3 + 1], stations[si].z);
    for (let k = 0; k < R; k++) caps.push([base, base + 1 + k, base + 1 + ((k + 1) % R), dir]);
  }
  const idx = [];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  // orient shell: a side triangle on the right must face +x
  const P = (i) => new THREE.Vector3(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]);
  const triN = (a, b, c) => P(b).sub(P(a)).cross(P(c).sub(P(a)));
  const midSt = Math.floor(S / 2), sideK = n - 4;
  const testN = triN(midSt * R + sideK, (midSt + 1) * R + sideK + 1, (midSt + 1) * R + sideK);
  const flip = testN.x < 0;
  groups.forEach((tris, mi) => {
    if (!tris.length) return;
    const start = idx.length;
    for (let t = 0; t < tris.length; t += 3) flip ? idx.push(tris[t], tris[t + 2], tris[t + 1]) : idx.push(tris[t], tris[t + 1], tris[t + 2]);
    if (mi === 0) for (const [a, b, c, dir] of caps) { const nz = triN(a, b, c).z; (nz * dir >= 0) ? idx.push(a, b, c) : idx.push(a, c, b); }
    g.addGroup(start, idx.length - start, mi);
  });
  g.setIndex(idx);
  g.computeVertexNormals();
  return new THREE.Mesh(g, mats);
}

const sampleZ = (z0, z1, step, endStep = 0.015, endLen = 0.12) => {
  const zs = [];
  for (let z = z0; z < z0 + endLen; z += endStep) zs.push(z);
  for (let z = z0 + endLen; z < z1 - endLen; z += step) zs.push(z);
  for (let z = z1 - endLen; z < z1; z += endStep) zs.push(z);
  zs.push(z1);
  return zs;
};

// lower body cross-section with wheel arches cut in
function lowerRing(sp, z) {
  const w = sp.halfW(z), yb = sp.botY(z), yt = sp.topY(z);
  const yB = Math.min(sp.beltY(z), yt - 0.005);
  let sill = yb + 0.04, inner = w - 0.06;
  for (const a of sp.arches) {
    const dz = z - a.z;
    if (Math.abs(dz) < a.r) {
      const ay = a.y + Math.sqrt(a.r * a.r - dz * dz);
      if (ay > sill) { sill = ay; inner = Math.min(inner, a.inner); }
    }
  }
  sill = Math.min(sill, yB - 0.06);
  const sh = yB - sill;
  const sq = sp.square || 0; // boxier shoulders
  return [[0, yb], [inner, yb], [inner, sill], [w - 0.035, sill], [w, sill + sh * 0.3], [w * 0.998, sill + sh * 0.78],
    [w * (0.975 + sq * 0.02), yB], [w * (0.9 + sq * 0.07), yB + (yt - yB) * 0.7], [w * 0.55, yt - 0.004], [0, yt]];
}
function greenRing(gs, sp, z) {
  const base = sp.beltY(z) - 0.02;
  const roof = Math.max(base, gs.roof(z));
  const h = roof - base, k = Math.min(1, h / 0.25);
  const wb = gs.wb(z), wt = gs.wt(z);
  return [[0, base - 0.08], [wb, base], [wb - (wb - wt) * 0.5, base + h * 0.5], [wt + 0.05 * k, roof - 0.06 * k],
    [wt * 0.8, roof - 0.012 * k], [wt * 0.35, roof], [0, roof]];
}

// ---------- shared detail helpers ----------
function mirrorAt(g, sp, z, y, P) {
  const w = sp.halfW(z);
  for (const sx of [-1, 1]) {
    g.add(mesh(box(0.08, 0.05, 0.08), M.trim(), sx * (w + 0.03), y, z));
    g.add(mesh(roundBox(0.22, 0.12, 0.1, 0.045), P, sx * (w + 0.15), y + 0.06, z - 0.02));
    g.add(mesh(box(0.18, 0.09, 0.01), M.chrome(), sx * (w + 0.15), y + 0.06, z - 0.072));
  }
}
function doorLines(g, sp, zs, handleZ, yTop) {
  for (const sx of [-1, 1]) {
    for (const z of zs) {
      const w = sp.halfW(z) + 0.002, yb = sp.botY(z) + 0.1;
      g.add(mesh(box(0.006, yTop - yb, 0.012), M.trim(), sx * w, (yTop + yb) / 2, z));
    }
    if (handleZ !== undefined) g.add(mesh(box(0.024, 0.035, 0.17), M.chrome(), sx * (sp.halfW(handleZ) + 0.008), yTop - 0.1, handleZ));
  }
}
function plates(g, front, rear) {
  if (front) g.add(mesh(box(0.52, 0.12, 0.02), M.plate(), 0, front[0], front[1]));
  const rp = mesh(box(0.52, 0.12, 0.02), M.plate(), 0, rear[0], rear[1]); rp.rotation.y = Math.PI; g.add(rp);
}
function lamp(g, mat, geo, x, y, z, rx = 0, ry = 0, rz = 0) {
  const o = mesh(geo, mat, x, y, z); o.rotation.set(rx, ry, rz); g.add(o); return o;
}

// ---------- body factory ----------
function makeBody(spec) {
  const sp = {
    halfW: K(spec.halfW), botY: K(spec.botY), topY: K(spec.topY), beltY: K(spec.beltY),
    square: spec.square || 0,
    arches: [spec.axleF, spec.axleR].map(z => ({ z, y: spec.wheelR, r: spec.archR, inner: spec.track - spec.tireW / 2 - 0.05 })),
  };
  const gs = { roof: K(spec.green.roof), wb: K(spec.green.wb), wt: K(spec.green.wt) };
  let maxW = 0;
  for (let z = spec.z0; z <= spec.z1; z += 0.05) maxW = Math.max(maxW, sp.halfW(z));
  const def = {
    ...spec, sp, gs,
    front: spec.z1, rear: spec.z0, halfW: maxW, belt: sp.beltY(0),
    hood: [0, sp.topY(spec.hoodZ), spec.hoodZ],
    deck: spec.deck || [0, sp.topY(spec.deckZ), spec.deckZ],
    roof: [0, gs.roof(spec.roofZ), spec.roofZ],
  };
  return def;
}

export function buildBody(g, P, def) {
  const { sp, gs, green } = def;
  // lower shell: paint outside, black underside / wheel wells
  const low = loft(sampleZ(def.z0, def.z1, 0.05).map(z => ({ z, ring: lowerRing(sp, z) })), (z, h) => (h <= 2 ? 1 : 0), [P, M.matteBlack()]);
  low.castShadow = low.receiveShadow = true;
  g.add(low);
  // greenhouse: glass / paint / trim / roof
  const roofMat = green.roofMat === 'black' ? paintMat('#111214', { metalness: 0.2, roughness: 0.45 }) : P;
  const seg = (z, h) => {
    if (h === 0) return 0;
    if (h === 1 || h === 2) {
      for (const [a, b] of green.bpillars || []) if (z > a && z < b) return 2;
      for (const [a, b] of green.side) if (z > a && z < b) return 1;
      return 0;
    }
    if (h === 3) return green.railMat === 'black' ? 3 : 0;
    return z > green.plateau[0] && z < green.plateau[1] ? 3 : 1;
  };
  const gh = loft(sampleZ(green.z0, green.z1, 0.04, 0.02, 0.1).map(z => ({ z, ring: greenRing(gs, sp, z) })), seg, [P, M.glass(), M.trim(), roofMat]);
  gh.castShadow = gh.receiveShadow = true;
  g.add(gh);
  def.extra(g, P, def);
}

// =====================================================================
//  The cars (dimensions after the real models)
// =====================================================================
export const BODIES = {
  // ---- Toyota Supra A80 (MK4) inspired ----
  mk4: makeBody({
    z0: -2.26, z1: 2.26, wheelR: 0.33, tireW: 0.25, track: 0.76, axleF: 1.33, axleR: -1.22, archR: 0.42,
    halfW: [[-2.26, 0.7], [-2.2, 0.83], [-2.0, 0.89], [-1.3, 0.905], [-0.3, 0.885], [0.7, 0.89], [1.4, 0.9], [1.9, 0.86], [2.15, 0.77], [2.26, 0.6]],
    botY: [[-2.26, 0.38], [-2.05, 0.25], [1.9, 0.22], [2.26, 0.3]],
    topY: [[-2.26, 0.72], [-2.17, 0.86], [-1.95, 0.93], [-1.45, 0.95], [0.6, 0.91], [1.2, 0.84], [1.8, 0.72], [2.15, 0.6], [2.26, 0.5]],
    beltY: [[-2.26, 0.68], [-2.12, 0.83], [-1.6, 0.9], [0.6, 0.865], [1.3, 0.79], [1.9, 0.67], [2.2, 0.56], [2.26, 0.47]],
    green: {
      z0: -1.55, z1: 0.74,
      roof: [[-1.55, 0.9], [-1.3, 1.05], [-0.9, 1.19], [-0.5, 1.255], [0.0, 1.265], [0.25, 1.235], [0.74, 0.86]],
      wb: 0.8, wt: [[-1.55, 0.58], [0, 0.6], [0.74, 0.66]],
      plateau: [-0.72, 0.2], side: [[-1.12, 0.66]], bpillars: [],
    },
    hoodZ: 1.55, deckZ: -1.85, roofZ: -0.25, exhaustY: 0.3, stockTips: [[0.5, 0.3], [0.62, 0.3]],
    nitroAt: [0, 0.97, -1.8, 'deck'],
    extra(g, P, d) {
      const { sp } = d;
      for (const sx of [-1, 1]) {
        // teardrop headlight clusters with three projectors
        const hl = lamp(g, M.glass(), roundBox(0.5, 0.15, 0.05, 0.07), sx * 0.56, 0.665, 2.0, -0.62, sx * 0.28);
        for (let i = 0; i < 3; i++) lamp(g, M.headlight(), cylZ(0.045, 0.03, 16), sx * (0.4 + i * 0.13), 0.66 + i * 0.008, 2.02 - i * 0.07, -0.62);
        g.add(mesh(roundBox(0.24, 0.1, 0.03, 0.04), M.grille(), sx * 0.6, 0.36, 2.245)); // side intakes
        // round double taillights on a dark tail panel
        for (const tx of [0.42, 0.66]) {
          lamp(g, M.chrome(), cylZ(0.098, 0.02, 24), sx * tx, 0.74, -2.255);
          lamp(g, M.taillight(), cylZ(0.085, 0.03, 24), sx * tx, 0.74, -2.262);
        }
      }
      g.add(mesh(roundBox(1.56, 0.22, 0.02, 0.08), M.trim(), 0, 0.74, -2.25));
      g.add(mesh(roundBox(0.72, 0.18, 0.03, 0.07), M.grille(), 0, 0.37, 2.255)); // big center mouth
      g.add(mesh(roundBox(1.6, 0.04, 0.3, 0.02), M.trim(), 0, 0.21, 2.1)); // front lip
      mirrorAt(g, sp, 0.6, 0.93, P);
      doorLines(g, sp, [0.72, -0.62], -0.4, 0.85);
      plates(g, [0.52, 2.262], [0.5, -2.265]);
    },
  }),

  // ---- Nissan Skyline GT-R R34 inspired ----
  r34: makeBody({
    z0: -2.3, z1: 2.3, wheelR: 0.34, tireW: 0.26, track: 0.765, axleF: 1.4, axleR: -1.265, archR: 0.43, square: 0.6,
    halfW: [[-2.3, 0.78], [-2.24, 0.86], [-1.9, 0.895], [0, 0.88], [1.6, 0.895], [2.1, 0.86], [2.3, 0.77]],
    botY: [[-2.3, 0.34], [-2.12, 0.25], [2.0, 0.22], [2.3, 0.27]],
    topY: [[-2.3, 0.86], [-2.22, 0.97], [-1.6, 0.995], [-1.15, 0.995], [0.75, 0.95], [1.6, 0.87], [2.18, 0.78], [2.3, 0.62]],
    beltY: [[-2.3, 0.83], [-2.16, 0.94], [-1.4, 0.955], [0.75, 0.925], [1.8, 0.83], [2.24, 0.72], [2.3, 0.6]],
    green: {
      z0: -1.2, z1: 0.84,
      roof: [[-1.2, 0.95], [-0.88, 1.18], [-0.56, 1.33], [0.1, 1.355], [0.36, 1.31], [0.84, 0.93]],
      wb: 0.8, wt: [[-1.2, 0.66], [0, 0.63], [0.84, 0.69]],
      plateau: [-0.56, 0.3], side: [[-0.98, 0.76]], bpillars: [[-0.47, -0.37]],
    },
    hoodZ: 1.6, deckZ: -1.85, roofZ: -0.1, exhaustY: 0.32, stockTips: [[0.55, 0.32]],
    nitroAt: [0, 1.02, -1.78, 'deck'],
    extra(g, P, d) {
      const { sp } = d;
      for (const sx of [-1, 1]) {
        lamp(g, M.glass(), roundBox(0.46, 0.15, 0.05, 0.03), sx * 0.56, 0.75, 2.2, -0.4, sx * 0.2);
        lamp(g, M.headlight(), roundBox(0.16, 0.08, 0.03, 0.03), sx * 0.66, 0.75, 2.215, -0.4, sx * 0.2);
        lamp(g, M.headlight(), roundBox(0.16, 0.08, 0.03, 0.03), sx * 0.46, 0.752, 2.235, -0.4, sx * 0.2);
        // quad round taillights
        for (const tx of [0.48, 0.71]) {
          lamp(g, M.chrome(), cylZ(0.105, 0.02, 24), sx * tx, 0.83, -2.29);
          lamp(g, M.taillight(), cylZ(0.09, 0.03, 24), sx * tx, 0.83, -2.297);
        }
        g.add(mesh(roundBox(0.28, 0.14, 0.03, 0.03), M.grille(), sx * 0.66, 0.4, 2.29));
      }
      g.add(mesh(roundBox(0.62, 0.1, 0.03, 0.03), M.grille(), 0, 0.7, 2.29));   // upper grille
      g.add(mesh(roundBox(0.82, 0.2, 0.03, 0.04), M.grille(), 0, 0.42, 2.295)); // big lower intake
      g.add(mesh(roundBox(1.62, 0.05, 0.25, 0.02), M.trim(), 0, 0.22, 2.17));
      g.add(mesh(box(0.06, 0.01, 0.4), M.trim(), -0.3, 0.955, 1.25)); // hood vent
      g.add(mesh(box(0.06, 0.01, 0.4), M.trim(), 0.3, 0.955, 1.25));
      mirrorAt(g, sp, 0.7, 0.98, P);
      doorLines(g, sp, [0.8, -0.42], -0.2, 0.9);
      plates(g, [0.6, 2.302], [0.56, -2.302]);
    },
  }),

  // ---- Jeep Wrangler Rubicon (2-door) inspired ----
  trail: makeBody({
    z0: -1.82, z1: 2.02, wheelR: 0.42, tireW: 0.32, track: 0.85, axleF: 1.23, axleR: -1.23, archR: 0.5, square: 1,
    offroadTires: true,
    halfW: [[-1.82, 0.77], [-1.76, 0.8], [1.0, 0.8], [1.85, 0.78], [2.02, 0.74]],
    botY: [[-1.82, 0.62], [2.02, 0.62]],
    topY: [[-1.82, 1.16], [-1.74, 1.21], [0.6, 1.22], [1.9, 1.17], [2.02, 1.09]],
    beltY: [[-1.82, 1.12], [-1.74, 1.19], [0.6, 1.19], [1.9, 1.14], [2.02, 1.05]],
    green: {
      z0: -1.79, z1: 0.74,
      roof: [[-1.79, 1.19], [-1.77, 1.86], [0.42, 1.89], [0.74, 1.22]],
      wb: 0.78, wt: 0.75,
      plateau: [-1.76, 0.4], side: [[-1.62, -0.52], [-0.32, 0.4]], bpillars: [[-0.52, -0.32]], roofMat: 'black', railMat: 'black',
    },
    hoodZ: 1.45, deckZ: -1.6, roofZ: -0.6, deck: [0, 1.89, -1.5], exhaustY: 0.55, stockTips: [[0.6, 0.55]],
    nitroAt: [0, 1.92, -0.65, 'roof'],
    extra(g, P, d) {
      const { sp } = d;
      // flared black fenders over the big tires
      for (const az of [d.axleF, d.axleR]) for (const sx of [-1, 1]) {
        const fl = mesh(profileGeo(s => {
          s.absarc(0, 0, 0.64, 0, Math.PI, false); s.lineTo(-0.52, 0); s.absarc(0, 0, 0.52, Math.PI, 0, true); s.closePath();
        }, 0.28, 0.02, 24), M.matteBlack(), sx * 0.88, d.wheelR, az);
        g.add(fl);
      }
      // seven-slot grille + round headlights
      for (let i = -3; i <= 3; i++) g.add(mesh(roundBox(0.065, 0.3, 0.03, 0.03), M.matteBlack(), i * 0.115, 0.9, 2.02));
      for (const sx of [-1, 1]) {
        lamp(g, M.chrome(), cylZ(0.125, 0.03, 28), sx * 0.56, 0.9, 2.02);
        lamp(g, M.headlight(), cylZ(0.105, 0.04, 28), sx * 0.56, 0.9, 2.03);
        lamp(g, M.indicator(), roundBox(0.09, 0.05, 0.03, 0.02), sx * 0.79, 0.85, 1.85, 0, sx * 0.9);
        lamp(g, M.taillight(), roundBox(0.1, 0.24, 0.04, 0.02), sx * 0.72, 0.95, -1.83);
        g.add(mesh(box(0.06, 0.03, 0.08), M.matteBlack(), sx * 0.66, 1.21, 1.9)); // hood latches
        g.add(mesh(box(0.1, 0.06, 1.7), M.matteBlack(), sx * 0.83, 0.6, -0.05));  // rock rails
        for (const hz of [0.35, 0.1]) g.add(mesh(box(0.02, 0.06, 0.09), M.matteBlack(), sx * 0.81, 1.08 - (0.35 - hz) * 1.6, 0.48)); // hinges
      }
      // steel bumper with winch
      g.add(mesh(roundBox(1.9, 0.22, 0.26, 0.03), M.matteBlack(), 0, 0.6, 2.12));
      g.add(mesh(roundBox(0.4, 0.14, 0.18, 0.03), M.gunmetal(), 0, 0.62, 2.28));
      g.add(mesh(roundBox(1.9, 0.2, 0.2, 0.03), M.matteBlack(), 0, 0.6, -1.88));
      // windshield frame
      g.add(mesh(box(1.5, 0.06, 0.06), P, 0, 1.87, 0.43));
      // spare wheel on the tailgate
      const sp2 = new THREE.Group();
      sp2.position.set(0, 1.12, -1.98);
      sp2.add(mesh(new THREE.TorusGeometry(0.31, 0.12, 14, 32), M.rubber()));
      sp2.add(mesh(cylZ(0.22, 0.2, 24), M.matteBlack()));
      sp2.add(mesh(cylZ(0.08, 0.22, 12), M.gunmetal()));
      g.add(sp2);
      g.add(mesh(box(0.25, 0.25, 0.12), M.matteBlack(), 0, 1.12, -1.88));
      mirrorAt(g, sp, 0.5, 1.28, M.matteBlack());
      doorLines(g, sp, [0.55, -0.48], -0.32, 1.17);
      plates(g, [0.72, 2.255], [0.75, -1.99]);
    },
  }),

  // ---- Ford Mustang GT (S550) inspired ----
  stallion: makeBody({
    z0: -2.4, z1: 2.4, wheelR: 0.35, tireW: 0.27, track: 0.8, axleF: 1.48, axleR: -1.24, archR: 0.44,
    halfW: [[-2.4, 0.8], [-2.3, 0.9], [-1.9, 0.955], [-1.2, 0.962], [0, 0.93], [1.2, 0.94], [1.9, 0.9], [2.3, 0.8], [2.4, 0.66]],
    botY: [[-2.4, 0.36], [-2.15, 0.25], [2.1, 0.23], [2.4, 0.32]],
    topY: [[-2.4, 0.9], [-2.32, 0.98], [-1.8, 1.0], [-1.3, 1.0], [0.55, 0.98], [1.2, 0.95], [1.9, 0.87], [2.3, 0.77], [2.4, 0.64]],
    beltY: [[-2.4, 0.86], [-2.25, 0.95], [-1.5, 0.97], [0.5, 0.94], [1.5, 0.88], [2.3, 0.72], [2.4, 0.6]],
    green: {
      z0: -1.62, z1: 0.64,
      roof: [[-1.62, 0.97], [-1.2, 1.1], [-0.7, 1.29], [-0.3, 1.365], [0.05, 1.37], [0.25, 1.33], [0.64, 0.95]],
      wb: 0.84, wt: [[-1.62, 0.6], [-0.4, 0.61], [0.64, 0.7]],
      plateau: [-0.55, 0.15], side: [[-0.92, 0.56]], bpillars: [],
    },
    hoodZ: 1.3, deckZ: -2.0, roofZ: -0.2, exhaustY: 0.33, stockTips: [[-0.66, 0.33], [-0.5, 0.33], [0.5, 0.33], [0.66, 0.33]],
    nitroAt: [0, 1.02, -1.95, 'deck'],
    extra(g, P, d) {
      const { sp } = d;
      // shark-nose trapezoid grille
      g.add(mesh(profileGeo(s => { s.moveTo(-0.02, 0.0); s.lineTo(0.02, 0.0); s.lineTo(0.02, 0.32); s.lineTo(-0.02, 0.32); }, 1.0, 0.02), M.grille(), 0, 0.42, 2.39));
      g.add(mesh(roundBox(1.25, 0.09, 0.03, 0.03), M.grille(), 0, 0.3, 2.37));
      for (const sx of [-1, 1]) {
        lamp(g, M.glass(), roundBox(0.46, 0.11, 0.05, 0.04), sx * 0.6, 0.73, 2.25, -0.65, sx * 0.4);
        lamp(g, M.headlight(), roundBox(0.38, 0.03, 0.03, 0.012), sx * 0.6, 0.715, 2.27, -0.65, sx * 0.4);
        // tri-bar taillights
        g.add(mesh(roundBox(0.42, 0.24, 0.03, 0.03), M.trim(), sx * 0.58, 0.84, -2.39));
        for (const tx of [0.46, 0.58, 0.7]) lamp(g, M.taillight(), roundBox(0.065, 0.2, 0.03, 0.02), sx * tx, 0.84, -2.402);
        // hood vents
        g.add(mesh(roundBox(0.22, 0.02, 0.32, 0.01), M.grille(), sx * 0.34, 0.968, 1.05));
      }
      g.add(mesh(roundBox(1.3, 0.12, 0.2, 0.03), M.trim(), 0, 0.3, -2.3)); // diffuser
      mirrorAt(g, sp, 0.52, 0.99, P);
      doorLines(g, sp, [0.62, -0.68], -0.48, 0.92);
      plates(g, [0.36, 2.405], [0.58, -2.405]);
    },
  }),

  // ---- Chevrolet Corvette C8 inspired (mid-engine) ----
  c8: makeBody({
    z0: -2.32, z1: 2.32, wheelR: 0.35, tireW: 0.29, track: 0.82, axleF: 1.38, axleR: -1.34, archR: 0.44,
    halfW: [[-2.32, 0.82], [-2.24, 0.92], [-1.6, 0.98], [-1.0, 0.985], [-0.2, 0.95], [0.6, 0.92], [1.4, 0.935], [2.0, 0.86], [2.32, 0.7]],
    botY: [[-2.32, 0.34], [-2.1, 0.22], [2.1, 0.2], [2.32, 0.27]],
    topY: [[-2.32, 0.9], [-2.24, 0.99], [-1.9, 1.01], [-1.0, 1.035], [-0.5, 1.045], [0.9, 0.86], [1.5, 0.78], [2.0, 0.66], [2.32, 0.5]],
    beltY: [[-2.32, 0.86], [-2.2, 0.95], [-1.2, 0.985], [-0.4, 0.96], [1.0, 0.82], [1.8, 0.7], [2.32, 0.46]],
    green: {
      z0: -0.62, z1: 1.1,
      roof: [[-0.62, 1.02], [-0.46, 1.16], [-0.1, 1.215], [0.35, 1.215], [0.62, 1.15], [1.1, 0.84]],
      wb: [[-0.62, 0.8], [1.1, 0.76]], wt: [[-0.62, 0.6], [0.3, 0.6], [1.1, 0.64]],
      plateau: [-0.3, 0.42], side: [[-0.2, 0.92]], bpillars: [],
    },
    hoodZ: 1.65, deckZ: -1.95, roofZ: 0.1, exhaustY: 0.42, stockTips: [[-0.2, 0.42], [-0.07, 0.42], [0.07, 0.42], [0.2, 0.42]],
    nitroAt: [0, 1.06, -1.15, 'deck'],
    extra(g, P, d) {
      const { sp } = d;
      for (const sx of [-1, 1]) {
        // big side intakes ahead of the rear wheels
        const w = sp.halfW(-0.75);
        lamp(g, M.grille(), roundBox(0.04, 0.3, 0.6, 0.02), sx * (w - 0.005), 0.66, -0.72, 0, 0, sx * -0.1);
        lamp(g, P, box(0.05, 0.035, 0.7), sx * (w + 0.01), 0.83, -0.68);
        // slim angular headlights
        lamp(g, M.glass(), roundBox(0.5, 0.09, 0.05, 0.03), sx * 0.6, 0.68, 2.12, -0.95, sx * 0.32);
        lamp(g, M.headlight(), roundBox(0.42, 0.022, 0.03, 0.01), sx * 0.6, 0.675, 2.135, -0.95, sx * 0.32);
        // thin angular taillights
        lamp(g, M.taillight(), roundBox(0.5, 0.06, 0.03, 0.02), sx * 0.58, 0.88, -2.31, 0, 0, sx * 0.12);
        g.add(mesh(roundBox(0.3, 0.1, 0.03, 0.03), M.grille(), sx * 0.65, 0.4, 2.3));
      }
      g.add(mesh(roundBox(1.1, 0.12, 0.03, 0.04), M.grille(), 0, 0.33, 2.3));
      g.add(mesh(roundBox(1.6, 0.24, 0.03, 0.04), M.grille(), 0, 0.56, -2.32)); // rear mesh
      // engine cover glass with louvers
      g.add(mesh(roundBox(1.0, 0.95, 0.02, 0.06), M.glass(), 0, 1.055, -1.15).rotateX(Math.PI / 2 - 0.02));
      for (let i = 0; i < 6; i++) g.add(mesh(box(0.98, 0.012, 0.03), M.trim(), 0, 1.068, -0.8 - i * 0.14));
      g.add(mesh(roundBox(1.7, 0.04, 0.3, 0.02), M.trim(), 0, 0.2, 2.15));
      mirrorAt(g, sp, 0.78, 0.96, P);
      doorLines(g, sp, [0.95, -0.3], -0.15, 0.84);
      plates(g, null, [0.62, -2.325]);
    },
  }),
};
