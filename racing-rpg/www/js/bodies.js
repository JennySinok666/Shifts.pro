// ============================================================
//  Car bodies modeled after real cars, built by lofting smooth
//  cross-sections along the car length (like a real body shell):
//  wheel arches are cut into the sections, the greenhouse is a second
//  loft whose panels are glass / paint / trim per region.
//  Forward = +Z, up = +Y, units = meters (real dimensions).
// ============================================================
import * as THREE from '../vendor/three.min.js';
import { M, paintMat, canvasTex } from './look.js';
import { V, mesh, box, cylZ, cylX, roundBox, profileGeo, tube, beam } from './geom.js';
import { modelFor, modelSideArc, modelProfile } from './models.js';

const LIV_U = 2.6, LIV_Z = 3.0; // livery texture covers 2.6 m of arc and z in [-3, 3]

// ---------- liveries (painted into a texture mapped on the body shell) ----------
export const LIVERIES = [
  { id: 'none', label: 'Clean' },
  { id: 'twin', label: 'Racing stripes' },
  { id: 'wide', label: 'Wide stripe' },
  { id: 'side', label: 'Side stripe' },
  { id: 'race', label: 'Race number' },
  { id: 'tone', label: 'Two-tone' },
];
function lum(hex) { const c = new THREE.Color(hex); return 0.3 * c.r + 0.59 * c.g + 0.11 * c.b; }
function liveryMat(paint, liv, def) {
  if (!liv || liv.type === 'none') return null;
  const W = 256, H = 512;
  const stripe = liv.color || (lum(paint) > 0.55 ? '#15171b' : '#f4f4f2');
  const X = a => (a / LIV_U) * W, Y = z => (1 - (z + LIV_Z) / (2 * LIV_Z)) * H;
  const tex = canvasTex(W, H, (x) => {
    x.fillStyle = paint; x.fillRect(0, 0, W, H);
    x.fillStyle = stripe;
    const t = liv.type;
    if (t === 'twin' || t === 'race') { x.fillRect(X(0.06), 0, X(0.2) - X(0.06), H); }
    if (t === 'wide') { x.fillRect(0, 0, X(0.2), H); x.fillRect(X(0.24), 0, X(0.27) - X(0.24), H); }
    if (t === 'side') {
      const a = def.sideArc;
      x.fillRect(X(a - 0.06), 0, X(a + 0.03) - X(a - 0.06), H);
      x.fillRect(X(a + 0.06), 0, X(a + 0.085) - X(a + 0.06), H);
    }
    if (t === 'tone') { x.fillStyle = liv.color || '#111216'; x.fillRect(0, 0, X(def.sideArc - 0.12), H); }
    if (t === 'race') {
      // number roundel on the doors (the texture is mirrored, so digits are symmetric ones)
      const cx = X(def.sideArc - 0.02), cy = Y(def.doorZ), r = X(0.3) - X(0);
      x.fillStyle = '#f7f7f2'; x.beginPath(); x.ellipse(cx, cy, r * 0.62, r * 0.58 * (W / LIV_U) / (H / (2 * LIV_Z)) * 1.0, 0, 0, Math.PI * 2); x.fill();
      x.save(); x.translate(cx, cy); x.rotate(-Math.PI / 2); x.scale(1, (W / LIV_U) / (H / (2 * LIV_Z)));
      x.fillStyle = '#111'; x.font = `900 ${Math.round(r * 0.9)}px Arial`; x.textAlign = 'center'; x.textBaseline = 'middle';
      x.fillText(String(liv.num ?? 8), 0, r * 0.05);
      x.restore();
    }
  }, { repeat: false });
  return paintMat('#ffffff', { map: tex });
}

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
  // uv: u = arc length from the top centre line (m / 2.5), v = z (m) -> livery textures
  const uv = [];
  for (const st of stations) {
    const arc = [0];
    for (let k = 1; k < n; k++) arc.push(arc[k - 1] + Math.hypot(st.ring[k][0] - st.ring[k - 1][0], st.ring[k][1] - st.ring[k - 1][1]));
    const tot = arc[n - 1];
    for (let k = 0; k < R; k++) uv.push((tot - arc[half(k)]) / LIV_U, (st.z + LIV_Z) / (2 * LIV_Z));
  }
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
    pos.push(cx / R, cy / R, stations[si].z); uv.push(0.99, 0.5);
    for (let k = 0; k < R; k++) { pos.push(pos[(si * R + k) * 3], pos[(si * R + k) * 3 + 1], stations[si].z); uv.push(0.99, 0.5); }
    for (let k = 0; k < R; k++) caps.push([base, base + 1 + k, base + 1 + ((k + 1) % R), dir]);
  }
  const idx = [];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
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
    // tapered stalk, aero teardrop housing in body colour, glass on the back face
    const stalk = mesh(new THREE.CylinderGeometry(0.018, 0.03, 0.13, 8).rotateZ(Math.PI / 2), M.trim(), sx * (w + 0.06), y + 0.02, z);
    stalk.rotation.z = sx * -0.35; g.add(stalk);
    const house = mesh(roundBox(0.23, 0.12, 0.11, 0.05), P, sx * (w + 0.15), y + 0.07, z);
    house.rotation.y = sx * 0.12; g.add(house);
    const glassM = mesh(roundBox(0.19, 0.085, 0.01, 0.035), M.chrome(), sx * (w + 0.15), y + 0.07, z - 0.058);
    glassM.rotation.y = sx * 0.12; g.add(glassM);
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
    hood: spec.turboAt || [0, sp.topY(spec.hoodZ), spec.hoodZ],
    deck: spec.deck || [0, sp.topY(spec.deckZ), spec.deckZ],
  };
  // ---- where each equipment slot sits on THIS car (see carModel.js) ----
  const open = !!spec.open || !spec.green;
  const rz = spec.green && !open ? spec.green.plateau[0] : null;
  def.mount = {
    // wing: on the trunk lid / tailgate / hatch edge, with upright height & span per body
    spoiler: { pos: def.deck, up: spec.spoilerUp ?? 1, span: spec.spoilerSpan ?? maxW * 2 - 0.1 },
    // roof fin: rear edge of the roof; cars without a fixed roof get a trunk lip instead
    roofFin: open ? null : [0, gs.roof(rz) + 0.005, rz + 0.12],
    roofW: spec.green ? (typeof spec.green.wt === 'number' ? spec.green.wt : K(spec.green.wt)(rz ?? 0)) * 2 : 1.2,
    engine: spec.engine || 'front',
    hoodW: Math.min(1.0, sp.halfW(def.hood[2]) * 1.1),
    nitro: spec.nitroMount || { mode: 'cabin' },
    stacks: spec.stackAt || [def.deck[1] + 0.3, def.deck[2] + 0.6],
    frontBot: sp.botY(spec.z1 - 0.15), frontTop: sp.topY(spec.z1 - 0.3),
    sill: sp.botY(0) + 0.1,
  };
  // arc length (from the top centre) of the side "body line" for liveries
  const doorZ = spec.doorZ ?? (spec.green ? (spec.green.z0 + spec.green.z1) / 2 + 0.15 : 0);
  const ring = lowerRing(sp, doorZ);
  let arc = 0; const arcs = [0];
  for (let k = ring.length - 2; k >= 0; k--) { arc += Math.hypot(ring[k][0] - ring[k + 1][0], ring[k][1] - ring[k + 1][1]); arcs.push(arc); }
  def.sideArc = arcs[ring.length - 1 - 5]; // ring point 5 = upper door surface
  def.doorZ = doorZ;
  return def;
}

export function buildBody(g, P, def, livery) {
  const { sp, gs, green } = def;
  const mdl = def.model && modelFor(def.model);
  def.hasModel = !!mdl;
  if (mdl) { def.sideArc = modelSideArc(def.model) ?? def.sideArc; fitMounts(def); }
  const PL = liveryMat('#' + P.color.getHexString(), livery, def) || P;
  if (mdl) { if (PL !== P) g.userData.liveryMat = PL; modelBody(g, PL, def, mdl); return; }
  if (PL !== P) g.userData.liveryMat = PL;
  // lower shell: paint outside, black underside / wheel wells
  const cz0 = def.cabinZ ? def.cabinZ[0] : green ? green.z0 + 0.08 : 0, cz1 = def.cabinZ ? def.cabinZ[1] : green ? green.z1 - 0.06 : 0;
  const low = loft(sampleZ(def.z0, def.z1, 0.05).map(z => ({ z, ring: lowerRing(sp, z) })),
    (z, h) => (h <= 2 || (green && h >= 8 && z > cz0 && z < cz1) ? 1 : 0), [PL, M.matteBlack()]);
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
  if (green && !def.open) {
    const gh = loft(sampleZ(green.z0, green.z1, 0.04, 0.02, 0.1).map(z => ({ z, ring: greenRing(gs, sp, z) })), seg, [PL, M.tint(), M.trim(), roofMat === P ? PL : roofMat]);
    gh.castShadow = gh.receiveShadow = true;
    g.add(gh);
  }
  interior(g, def);
  if (green && !def.open) details(g, PL, def);
  def.extra(g, P, def);
}

/** detailed body converted from a Blender model (models.js), fitted onto this car's wheelbase */
/** move the equipment mounts from the loft estimate onto the converted model's real surface */
function fitMounts(def) {
  if (def._fitted) return;
  const pr = modelProfile(def.model, def.modelFit);
  if (!pr) return;
  def._fitted = true;
  const mt = def.mount, top = pr.top, bot = pr.bot;
  // the nose: parts bolt on just behind the tip so splitters tuck under the bumper
  const zf = pr.zmax - 0.12;
  mt.bumperZ = zf - (def.modelFit?.bumperBack ?? 0.1);
  mt.frontBot = bot(pr.zmax - 0.2) + 0.02;
  mt.frontTop = top(pr.zmax - 0.35);
  // wing on the trunk lid, scoop on the hood, fin at the end of the roof
  mt.spoiler.pos = [0, top(def.deckZ) - 0.01, def.deckZ];
  def.deck = mt.spoiler.pos;
  def.hood = [0, top(def.hoodZ) - 0.015, def.hoodZ];
  if (mt.roofFin) { const rz = mt.roofFin[2]; mt.roofFin = [0, top(rz) - 0.01, rz]; }
  mt.stacks = [def.deck[1] + 0.3, def.deck[2] + 0.6];
  // nitro bottles behind the seats: keep them well under the roof line
  if (mt.nitro.mode === 'cabin') def.nitroTop = top(mt.nitro.z) - 0.12;
  if (mt.nitro.mode === 'roof') mt.nitro = { ...mt.nitro, pos: [0, top(mt.nitro.pos[2]) + 0.03, mt.nitro.pos[2]] };
  mt.sill = bot(0) + 0.1;
}

function modelBody(g, PL, def, mdl) {
  const mats = {
    paint: PL, glass: M.glass(), black: M.matteBlack(), trim: M.trim(), chrome: M.chrome(),
    headlight: M.headlight(), lens: M.lens(), taillight: M.taillight(), indicator: M.indicator(),
  };
  const fit = def.modelFit || {};
  let factory = null; // the model's own spoiler (materials *__sp): hidden when a wing is equipped
  for (const [key, geo] of Object.entries(mdl.cats)) {
    const sp = key.endsWith('__sp'), cat = sp ? key.slice(0, -4) : key;
    const o = mesh(geo, mats[cat] || M.trim(), 0, fit.y || 0, fit.z || 0);
    if (fit.s) o.scale.setScalar(fit.s);
    o.castShadow = cat !== 'glass' && cat !== 'lens';
    if (sp) { if (!factory) { factory = new THREE.Group(); factory.userData.factorySpoiler = true; g.add(factory); } factory.add(o); }
    else g.add(o);
  }
}

/** small realism cues every closed car shares: wipers resting on the windshield, fuel filler flap */
function details(g, P, def) {
  const { sp, gs, green } = def;
  const zb = green.z1 - 0.04, yb = gs.roof(zb) + 0.012;
  const zt = zb - 0.1, yt = gs.roof(zt) + 0.01;
  const wb = gs.wb(zb) * 0.9;
  // parked wipers lie almost flat along the bottom of the glass
  for (const [x0, x1] of [[-wb * 0.8, -wb * 0.02], [wb * 0.08, wb * 0.82]]) {
    g.add(beam(V(x1, yb, zb), V(x0, yt, zt), 0.016, 0.01, M.matteBlack()));
    g.add(mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.02, 8), M.matteBlack(), x1, yb, zb)); // pivot
  }
  // fuel flap on the right rear fender
  const zf = (def.axleR || -1.3) + def.archR + 0.25;
  if (zf < green.z1 - 0.4) {
    const w = sp.halfW(zf), y = sp.beltY(zf) - 0.12;
    const flap = mesh(cylX(0.075, 0.012, 20), P, w + 0.002, y, zf);
    g.add(flap);
    g.add(mesh(new THREE.TorusGeometry(0.075, 0.004, 6, 24).rotateY(Math.PI / 2), M.trim(), w + 0.006, y, zf));
  }
}

// ---------- interior: visible through the tinted glass / open cockpit ----------
function interior(g, def) {
  const { sp, gs, green } = def;
  if (!green) return;
  const cab = def.cabin || {};
  const zDash = cab.dash ?? green.z1 - 0.3;
  const zSeat = cab.seat ?? zDash - 0.95;
  const drv = (cab.rhd ? -1 : 1) * 0.37;
  const belt = sp.beltY(zSeat);
  const headTop = cab.head ?? gs.roof(zSeat - 0.3) - 0.12;
  const wbz = K(green.wb)(zSeat);
  const F = M.fabric(), T = M.trim();
  // dashboard + steering wheel
  g.add(mesh(roundBox(wbz * 2 - 0.12, 0.16, 0.46, 0.05), T, 0, sp.beltY(zDash), zDash));
  const sw = mesh(new THREE.TorusGeometry(0.17, 0.022, 8, 24), T, drv, sp.beltY(zDash) + 0.12, zDash - 0.36);
  sw.rotation.x = -0.4; g.add(sw);
  g.add(mesh(cylZ(0.03, 0.2, 8), T, drv, sp.beltY(zDash) + 0.1, zDash - 0.26));
  // front bucket seats (only the part above the door line is visible)
  for (const sx of [-1, 1]) {
    const y0 = belt - 0.25, y1 = headTop - 0.16;
    const back = mesh(roundBox(0.46, y1 - y0, 0.13, 0.08), F, sx * 0.37, (y0 + y1) / 2, zSeat - 0.2);
    back.rotation.x = -0.18; g.add(back);
    for (const bx of [-0.2, 0.2]) g.add(mesh(roundBox(0.07, y1 - y0 - 0.1, 0.18, 0.03), F, sx * 0.37 + bx, (y0 + y1) / 2 - 0.05, zSeat - 0.16)); // bolsters
    g.add(mesh(roundBox(0.24, 0.15, 0.1, 0.05), F, sx * 0.37, headTop - 0.08, zSeat - 0.3));
  }
  if (cab.rear !== undefined) g.add(mesh(roundBox(wbz * 1.7, 0.3, 0.14, 0.06), F, 0, belt - 0.05, cab.rear));
  if (def.open) { // roll hoops behind the seats
    for (const sx of [-1, 1]) g.add(mesh(new THREE.TorusGeometry(0.2, 0.028, 8, 20, Math.PI), M.alu(), sx * 0.37, belt + 0.02, zSeat - 0.45));
  }
}

// =====================================================================
//  The cars (dimensions after the real models)
// =====================================================================
export const BODIES = {
  // ---- Toyota Supra A80 (MK4) inspired ----
  mk4: makeBody({
    z0: -2.235, z1: 2.31, wheelR: 0.333, tireW: 0.25, track: 0.76, axleF: 1.33, axleR: -1.22, archR: 0.42,
    model: 'supra', modelFit: { z: 0.055, bumperBack: 0.24 },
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
    hoodZ: 1.55, deckZ: -1.85, roofZ: -0.25, exhaustY: 0.3, stockTips: [[0.52, 0.3]],
    nitroMount: { mode: 'cabin', z: -1.05 }, cabin: { rhd: true },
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
    z0: -2.26, z1: 2.34, wheelR: 0.34, tireW: 0.26, track: 0.74, axleF: 1.4, axleR: -1.265, archR: 0.43, square: 0.6,
    model: 'r34', modelFit: { z: 0.0675 },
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
    hoodZ: 1.6, deckZ: -1.85, roofZ: -0.1, exhaustY: 0.32, stockTips: [[0.41, 0.33]],
    nitroMount: { mode: 'cabin', z: -0.92 }, cabin: { rhd: true },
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
    z0: -2.21, z1: 2.16, wheelR: 0.4, tireW: 0.31, track: 0.86, axleF: 1.475, axleR: -1.475, archR: 0.5, square: 1,
    offroadTires: true, model: 'jeep', modelFit: { z: 0 },
    halfW: [[-2.21, 0.88], [-2.1, 0.92], [1.9, 0.92], [2.16, 0.86]],
    botY: [[-2.093, 0.62], [2.323, 0.62]],
    topY: [[-2.093, 1.16], [-2.001, 1.21], [0.69, 1.22], [2.185, 1.17], [2.323, 1.09]],
    beltY: [[-2.093, 1.12], [-2.001, 1.19], [0.69, 1.19], [2.185, 1.14], [2.323, 1.05]],
    green: {
      z0: -2.06, z1: 0.85,
      roof: [[-2.058, 1.19], [-2.035, 1.86], [0.483, 1.89], [0.851, 1.22]],
      wb: 0.78, wt: 0.75,
      plateau: [-2.02, 0.46], side: [[-1.86, -0.6], [-0.37, 0.46]], bpillars: [[-0.6, -0.37]], roofMat: 'black', railMat: 'black',
    },
    hoodZ: 1.6, deckZ: -1.9, roofZ: -0.7, deck: [0, 1.89, -1.8], exhaustY: 0.55, stockTips: [[0.6, 0.55]],
    nitroMount: { mode: 'roof', pos: [0, 1.92, -0.75] }, cabin: { rear: -1.15 },
    spoilerUp: 0.35, spoilerSpan: 1.45, stackAt: [1.22, 0.95],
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
    z0: -2.36, z1: 2.43, wheelR: 0.345, tireW: 0.27, track: 0.83, axleF: 1.48, axleR: -1.24, archR: 0.44,
    model: 'stallion', modelFit: { z: 0.12 },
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
    nitroMount: { mode: 'cabin', z: -1.12 },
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
    engine: 'mid', turboAt: [0, 1.215, -0.02], spoilerUp: 0.8,
    nitroMount: { mode: 'engine', pos: [0, 1.075, -1.2] }, stackAt: [1.0, -1.7],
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

// =====================================================================
//  Dealership cars
// =====================================================================
function windshieldFrame(g, P, z0, y0, z1, y1, halfB, halfT) {
  // open-top windshield: tinted glass pane + A-pillars + top rail
  const len = Math.hypot(z1 - z0, y1 - y0), ang = Math.atan2(y1 - y0, z0 - z1);
  const pane = mesh(roundBox((halfB + halfT) - 0.04, 0.012, len, 0.01), M.tint(), 0, (y0 + y1) / 2, (z0 + z1) / 2);
  pane.rotation.x = ang; g.add(pane);
  for (const sx of [-1, 1]) g.add(tube(V(sx * halfB, y0, z0), V(sx * halfT, y1, z1), 0.028, P, 8));
  g.add(tube(V(-halfT, y1, z1), V(halfT, y1, z1), 0.03, P, 8));
}

Object.assign(BODIES, {
  // ---- Volkswagen Golf GTI (Mk7) inspired hot hatch ----
  hatch: makeBody({
    z0: -2.13, z1: 2.13, wheelR: 0.32, tireW: 0.23, track: 0.77, axleF: 1.25, axleR: -1.38, archR: 0.41,
    halfW: [[-2.13, 0.74], [-2.07, 0.85], [-1.8, 0.89], [0, 0.895], [1.4, 0.89], [1.9, 0.84], [2.13, 0.66]],
    botY: [[-2.13, 0.4], [-1.95, 0.26], [1.9, 0.24], [2.13, 0.32]],
    topY: [[-2.13, 0.92], [-2.05, 0.97], [-1.6, 1.0], [0.7, 0.99], [1.3, 0.93], [1.9, 0.83], [2.1, 0.7], [2.13, 0.62]],
    beltY: [[-2.13, 0.93], [-2.0, 0.98], [-1.5, 0.98], [0.7, 0.955], [1.4, 0.87], [2.0, 0.74], [2.13, 0.6]],
    green: {
      z0: -1.98, z1: 0.95,
      roof: [[-1.98, 0.99], [-1.86, 1.24], [-1.62, 1.39], [-1.1, 1.45], [0, 1.465], [0.35, 1.43], [0.95, 0.98]],
      wb: 0.82, wt: [[-1.98, 0.56], [-1.2, 0.63], [0, 0.66], [0.95, 0.7]],
      plateau: [-1.6, 0.32], side: [[-1.28, 0.85]], bpillars: [[-0.5, -0.4]],
    },
    hoodZ: 1.5, deck: [0, 1.38, -1.66], spoilerUp: 0.3, spoilerSpan: 1.2, roofZ: 0,
    exhaustY: 0.3, stockTips: [[-0.62, 0.3], [0.62, 0.3]],
    nitroMount: { mode: 'cabin', z: -1.55 }, cabin: { rear: -1.05 }, stackAt: [1.05, -1.95],
    extra(g, P, d) {
      const { sp } = d;
      for (const sx of [-1, 1]) {
        // slim headlights joined by the grille's red pin-stripe
        lamp(g, M.glass(), roundBox(0.46, 0.13, 0.05, 0.03), sx * 0.55, 0.79, 2.02, -0.5, sx * 0.22);
        lamp(g, M.headlight(), roundBox(0.14, 0.07, 0.03, 0.03), sx * 0.66, 0.79, 2.03, -0.5, sx * 0.22);
        lamp(g, M.headlight(), roundBox(0.22, 0.015, 0.03, 0.005), sx * 0.48, 0.75, 2.05, -0.5, sx * 0.22);
        // wrap-around taillights on the hatch
        lamp(g, M.taillight(), roundBox(0.34, 0.1, 0.04, 0.03), sx * 0.56, 0.93, -2.115, 0, sx * -0.2);
        g.add(mesh(roundBox(0.24, 0.12, 0.03, 0.03), M.grille(), sx * 0.62, 0.42, 2.1)); // fog-light bays
        lamp(g, M.headlight(), cylZ(0.035, 0.02, 12), sx * 0.62, 0.42, 2.115);
      }
      g.add(mesh(roundBox(0.62, 0.11, 0.03, 0.03), M.grille(), 0, 0.77, 2.06));
      g.add(mesh(box(1.12, 0.012, 0.02), paintMat('#d4141f'), 0, 0.735, 2.075)); // red stripe
      g.add(mesh(roundBox(1.0, 0.22, 0.03, 0.05), M.grille(), 0, 0.44, 2.12));    // honeycomb mouth
      g.add(mesh(roundBox(1.5, 0.05, 0.22, 0.02), M.trim(), 0, 0.23, 2.02));
      g.add(mesh(roundBox(1.3, 0.13, 0.2, 0.03), M.trim(), 0, 0.33, -2.08));      // rear diffuser
      g.add(mesh(box(0.02, 0.06, 0.18), M.trim(), 0, 1.49, -1.6));                // antenna
      mirrorAt(g, sp, 0.78, 1.03, P);
      doorLines(g, sp, [0.9, -0.45], -0.3, 0.96);
      plates(g, [0.36, 2.135], [0.74, -2.135]);
    },
  }),

  // ---- Mazda MX-5 (ND) inspired roadster: open top, no fixed roof ----
  roadster: makeBody({
    z0: -1.96, z1: 1.96, wheelR: 0.3, tireW: 0.21, track: 0.74, axleF: 1.2, axleR: -1.11, archR: 0.39,
    open: true,
    halfW: [[-1.96, 0.7], [-1.9, 0.8], [-1.5, 0.86], [-1.0, 0.865], [-0.2, 0.84], [0.8, 0.855], [1.4, 0.84], [1.8, 0.76], [1.96, 0.6]],
    botY: [[-1.96, 0.36], [-1.75, 0.24], [1.7, 0.22], [1.96, 0.3]],
    topY: [[-1.96, 0.74], [-1.88, 0.83], [-1.5, 0.87], [-0.9, 0.87], [-0.6, 0.85], [0.7, 0.83], [1.2, 0.79], [1.7, 0.69], [1.96, 0.55]],
    beltY: [[-1.96, 0.7], [-1.85, 0.8], [-1.3, 0.84], [0.6, 0.8], [1.3, 0.74], [1.8, 0.63], [1.96, 0.52]],
    green: { z0: -0.95, z1: 0.28, roof: [[-0.95, 0.85], [-0.4, 1.2], [0.28, 0.85]], wb: 0.74, wt: 0.6, plateau: [0, 0], side: [] },
    cabinZ: [-0.98, 0.3], cabin: { dash: 0.06, seat: -0.62, head: 1.17 },
    hoodZ: 1.35, deckZ: -1.55, spoilerUp: 0.55, roofZ: 0,
    exhaustY: 0.3, stockTips: [[-0.42, 0.3], [0.42, 0.3]],
    nitroMount: { mode: 'cockpit', pos: [0, 0.88, -1.12] }, stackAt: [0.87, -1.25],
    extra(g, P, d) {
      const { sp } = d;
      windshieldFrame(g, P, 0.3, 0.83, -0.12, 1.16, 0.74, 0.62);
      for (const sx of [-1, 1]) {
        // narrow, angry headlights and slim taillights with round inner lamp
        lamp(g, M.glass(), roundBox(0.4, 0.08, 0.05, 0.03), sx * 0.52, 0.71, 1.8, -0.75, sx * 0.4);
        lamp(g, M.headlight(), roundBox(0.3, 0.025, 0.03, 0.01), sx * 0.52, 0.7, 1.815, -0.75, sx * 0.4);
        lamp(g, M.taillight(), roundBox(0.34, 0.07, 0.04, 0.03), sx * 0.55, 0.8, -1.93, 0, sx * -0.3);
        lamp(g, M.chrome(), cylZ(0.04, 0.02, 16), sx * 0.6, 0.8, -1.955);
        g.add(mesh(roundBox(0.03, 0.03, 0.5, 0.01), M.trim(), sx * 0.75, 0.86, -0.4)); // door top trim
      }
      g.add(mesh(roundBox(0.72, 0.2, 0.03, 0.08), M.grille(), 0, 0.44, 1.95)); // smiling mouth
      g.add(mesh(roundBox(1.3, 0.04, 0.2, 0.02), M.trim(), 0, 0.22, 1.85));
      g.add(mesh(roundBox(1.3, 0.04, 0.4, 0.02), M.trim(), 0, 0.875, -1.05)); // folded-top cover
      mirrorAt(g, sp, 0.22, 0.88, P);
      doorLines(g, sp, [0.3, -0.92], -0.8, 0.83);
      plates(g, [0.36, 1.962], [0.55, -1.962]);
    },
  }),

  // ---- Subaru WRX STI inspired rally sedan ----
  rally: makeBody({
    z0: -2.3, z1: 2.3, wheelR: 0.34, tireW: 0.245, track: 0.78, axleF: 1.37, axleR: -1.28, archR: 0.43,
    halfW: [[-2.3, 0.76], [-2.22, 0.86], [-1.9, 0.9], [0, 0.9], [1.6, 0.9], [2.1, 0.84], [2.3, 0.7]],
    botY: [[-2.3, 0.38], [-2.1, 0.27], [2.0, 0.24], [2.3, 0.32]],
    topY: [[-2.3, 0.94], [-2.24, 1.0], [-1.8, 1.03], [-1.25, 1.02], [0.85, 1.0], [1.5, 0.95], [2.0, 0.86], [2.3, 0.68]],
    beltY: [[-2.3, 0.9], [-2.18, 0.97], [-1.5, 0.99], [0.85, 0.96], [1.6, 0.89], [2.1, 0.78], [2.3, 0.64]],
    green: {
      z0: -1.3, z1: 0.95,
      roof: [[-1.3, 1.0], [-1.05, 1.22], [-0.7, 1.42], [-0.2, 1.47], [0.3, 1.45], [0.95, 1.0]],
      wb: 0.84, wt: [[-1.3, 0.64], [0, 0.66], [0.95, 0.7]],
      plateau: [-0.72, 0.3], side: [[-1.1, 0.82]], bpillars: [[-0.25, -0.12]],
    },
    hoodZ: 1.45, deckZ: -1.95, roofZ: 0, spoilerUp: 1.1,
    exhaustY: 0.32, stockTips: [[-0.62, 0.32], [-0.5, 0.32], [0.5, 0.32], [0.62, 0.32]],
    nitroMount: { mode: 'cabin', z: -0.95 }, cabin: { rear: -0.85 },
    extra(g, P, d) {
      const { sp } = d;
      // hood scoop (removed when a turbo part is installed)
      const sc = mesh(profileGeo(s => { s.moveTo(-0.3, 0); s.quadraticCurveTo(-0.15, 0.09, 0.15, 0.1); s.lineTo(0.2, 0); s.closePath(); }, 0.6, 0.03), P, 0, sp.topY(1.4), 1.4);
      sc.name = 'stockScoop'; g.add(sc);
      const scm = mesh(box(0.5, 0.06, 0.02), M.grille(), 0, sp.topY(1.4) + 0.05, 1.6); scm.name = 'stockScoop'; g.add(scm);
      for (const sx of [-1, 1]) {
        lamp(g, M.glass(), roundBox(0.48, 0.13, 0.05, 0.04), sx * 0.56, 0.84, 2.17, -0.55, sx * 0.3);
        lamp(g, M.headlight(), cylZ(0.05, 0.03, 16), sx * 0.66, 0.84, 2.18, -0.55);
        lamp(g, M.headlight(), roundBox(0.2, 0.02, 0.03, 0.008), sx * 0.48, 0.8, 2.2, -0.55, sx * 0.3);
        lamp(g, M.taillight(), roundBox(0.42, 0.11, 0.05, 0.04), sx * 0.58, 0.95, -2.27, 0, sx * -0.25);
        g.add(mesh(roundBox(0.26, 0.14, 0.03, 0.04), M.grille(), sx * 0.64, 0.44, 2.28));
        lamp(g, M.headlight(), cylZ(0.045, 0.02, 14), sx * 0.64, 0.44, 2.295);
      }
      g.add(mesh(profileGeo(s => { s.moveTo(-0.02, 0); s.lineTo(0.02, 0); s.lineTo(0.02, 0.18); s.lineTo(-0.02, 0.18); }, 0.62, 0.02), M.grille(), 0, 0.7, 2.27)); // hex grille
      g.add(mesh(roundBox(0.85, 0.16, 0.03, 0.04), M.grille(), 0, 0.42, 2.3));
      g.add(mesh(roundBox(1.65, 0.05, 0.25, 0.02), M.trim(), 0, 0.23, 2.17));
      mirrorAt(g, sp, 0.75, 1.03, P);
      doorLines(g, sp, [0.92, -0.18, -1.2], -0.05, 0.98);
      plates(g, [0.6, 2.302], [0.72, -2.302]);
    },
  }),

  // ---- BMW M3 (E46) inspired coupe ----
  m3: makeBody({
    z0: -2.245, z1: 2.245, wheelR: 0.34, tireW: 0.245, track: 0.77, axleF: 1.4, axleR: -1.33, archR: 0.43,
    halfW: [[-2.245, 0.74], [-2.18, 0.85], [-1.9, 0.89], [0, 0.88], [1.5, 0.89], [2.05, 0.84], [2.245, 0.7]],
    botY: [[-2.245, 0.38], [-2.05, 0.26], [2.0, 0.23], [2.245, 0.3]],
    topY: [[-2.245, 0.9], [-2.2, 0.96], [-1.8, 0.985], [-1.2, 0.98], [0.8, 0.96], [1.5, 0.91], [2.0, 0.82], [2.245, 0.66]],
    beltY: [[-2.245, 0.86], [-2.15, 0.94], [-1.5, 0.95], [0.8, 0.925], [1.6, 0.85], [2.1, 0.74], [2.245, 0.62]],
    green: {
      z0: -1.32, z1: 0.9,
      roof: [[-1.32, 0.96], [-1.05, 1.15], [-0.7, 1.33], [-0.2, 1.37], [0.3, 1.355], [0.9, 0.96]],
      wb: 0.82, wt: [[-1.32, 0.62], [0, 0.64], [0.9, 0.68]],
      plateau: [-0.72, 0.28], side: [[-1.12, 0.78]], bpillars: [],
    },
    hoodZ: 1.5, deckZ: -1.9, roofZ: 0,
    exhaustY: 0.3, stockTips: [[-0.6, 0.3], [-0.47, 0.3], [0.47, 0.3], [0.6, 0.3]],
    nitroMount: { mode: 'cabin', z: -1.0 }, cabin: { rear: -0.92 },
    extra(g, P, d) {
      const { sp } = d;
      g.add(mesh(roundBox(0.5, 0.025, 0.9, 0.02), P, 0, sp.topY(1.4) - 0.005, 1.4)); // power dome
      for (const sx of [-1, 1]) {
        // twin round lamps under one glass cover, kidney grille, L-shaped taillights
        lamp(g, M.glass(), roundBox(0.46, 0.14, 0.05, 0.05), sx * 0.58, 0.76, 2.12, -0.55, sx * 0.3);
        for (const tx of [0.48, 0.68]) lamp(g, M.headlight(), cylZ(0.055, 0.03, 18), sx * tx, 0.76, 2.13 - (tx - 0.48) * 0.25, -0.55);
        g.add(mesh(roundBox(0.17, 0.17, 0.05, 0.06), M.chrome(), sx * 0.11, 0.77, 2.215));
        g.add(mesh(roundBox(0.14, 0.14, 0.05, 0.05), M.grille(), sx * 0.11, 0.77, 2.225));
        lamp(g, M.taillight(), roundBox(0.4, 0.13, 0.05, 0.03), sx * 0.58, 0.88, -2.22, 0, sx * -0.25);
        g.add(mesh(roundBox(0.3, 0.06, 0.04, 0.03), M.taillight(), sx * 0.3, 0.84, -2.235));
        g.add(mesh(roundBox(0.22, 0.12, 0.03, 0.04), M.grille(), sx * 0.6, 0.42, 2.225));
      }
      g.add(mesh(roundBox(0.95, 0.15, 0.03, 0.04), M.grille(), 0, 0.42, 2.24));
      g.add(mesh(roundBox(1.6, 0.05, 0.22, 0.02), M.trim(), 0, 0.23, 2.1));
      g.add(mesh(roundBox(1.4, 0.11, 0.18, 0.03), M.trim(), 0, 0.31, -2.17));
      mirrorAt(g, sp, 0.7, 0.98, P);
      doorLines(g, sp, [0.86, -0.75], -0.55, 0.92);
      plates(g, [0.55, 2.25], [0.6, -2.25]);
    },
  }),

  // ---- Dodge Challenger SRT inspired muscle car ----
  muscle: makeBody({
    z0: -2.5, z1: 2.5, wheelR: 0.36, tireW: 0.28, track: 0.82, axleF: 1.53, axleR: -1.42, archR: 0.45, square: 0.8,
    halfW: [[-2.5, 0.86], [-2.44, 0.93], [-2.0, 0.96], [0, 0.95], [2.0, 0.95], [2.42, 0.92], [2.5, 0.84]],
    botY: [[-2.5, 0.4], [-2.3, 0.27], [2.25, 0.25], [2.5, 0.32]],
    topY: [[-2.5, 0.98], [-2.44, 1.02], [-1.9, 1.04], [-1.3, 1.04], [0.75, 1.02], [1.6, 1.0], [2.35, 0.96], [2.5, 0.86]],
    beltY: [[-2.5, 0.94], [-2.4, 0.99], [-1.5, 1.0], [0.75, 0.99], [1.7, 0.97], [2.4, 0.92], [2.5, 0.82]],
    green: {
      z0: -1.45, z1: 0.8,
      roof: [[-1.45, 1.03], [-1.1, 1.22], [-0.75, 1.4], [-0.3, 1.45], [0.2, 1.44], [0.8, 1.02]],
      wb: 0.86, wt: [[-1.45, 0.66], [0, 0.68], [0.8, 0.72]],
      plateau: [-0.8, 0.22], side: [[-1.0, 0.7]], bpillars: [],
    },
    hoodZ: 1.55, deckZ: -2.05, roofZ: 0,
    exhaustY: 0.33, stockTips: [[-0.6, 0.33], [0.6, 0.33]],
    nitroMount: { mode: 'cabin', z: -1.12 }, cabin: { rear: -1.0 },
    extra(g, P, d) {
      const { sp } = d;
      // full-width recessed grille with quad round headlights
      g.add(mesh(roundBox(1.72, 0.3, 0.06, 0.04), M.grille(), 0, 0.78, 2.48));
      for (const sx of [-1, 1]) for (const tx of [0.6, 0.78]) {
        lamp(g, M.chrome(), cylZ(0.105, 0.03, 24), sx * tx, 0.78, 2.5);
        lamp(g, M.headlight(), cylZ(0.085, 0.03, 24), sx * tx, 0.78, 2.51);
      }
      // ring of taillights across the tail panel
      g.add(mesh(roundBox(1.75, 0.2, 0.03, 0.04), M.trim(), 0, 0.88, -2.49));
      g.add(mesh(roundBox(1.65, 0.12, 0.03, 0.03), M.taillight(), 0, 0.88, -2.5));
      g.add(mesh(roundBox(1.2, 0.05, 0.035, 0.02), M.trim(), 0, 0.88, -2.505));
      for (const sx of [-1, 1]) g.add(mesh(roundBox(0.24, 0.025, 0.4, 0.01), M.grille(), sx * 0.3, sp.topY(1.2) + 0.01, 1.2)); // hood vents
      g.add(mesh(roundBox(0.56, 0.07, 0.55, 0.03), P, 0, sp.topY(1.0) + 0.02, 1.0)); // centre scoop
      g.add(mesh(box(0.4, 0.04, 0.02), M.grille(), 0, sp.topY(1.0) + 0.04, 1.28));
      g.add(mesh(profileGeo(s => { s.moveTo(0.05, 0); s.lineTo(-0.12, 0); s.quadraticCurveTo(-0.15, 0.02, -0.16, 0.06); s.closePath(); }, 1.6, 0.01), P, 0, 1.0, -2.3)); // ducktail lip
      g.add(mesh(roundBox(1.8, 0.07, 0.25, 0.02), M.trim(), 0, 0.26, 2.38));
      g.add(mesh(roundBox(0.9, 0.12, 0.03, 0.04), M.grille(), 0, 0.42, 2.5));
      mirrorAt(g, sp, 0.6, 1.04, P);
      doorLines(g, sp, [0.78, -0.85], -0.65, 0.98);
      plates(g, [0.5, 2.505], [0.6, -2.505]);
    },
  }),

  // ---- Ford F-150 Raptor inspired desert pickup (open cargo bed) ----
  raptor: makeBody({
    z0: -2.75, z1: 2.75, wheelR: 0.45, tireW: 0.33, track: 0.93, axleF: 1.72, axleR: -1.58, archR: 0.55, square: 1,
    offroadTires: true,
    halfW: [[-2.75, 0.99], [-2.7, 1.01], [1.9, 1.01], [2.6, 0.98], [2.75, 0.92]],
    botY: [[-2.75, 0.72], [2.75, 0.72]],
    topY: [[-2.75, 1.02], [-0.62, 1.02], [-0.5, 1.4], [1.0, 1.42], [2.3, 1.38], [2.75, 1.24]],
    beltY: [[-2.75, 0.99], [-0.62, 0.99], [-0.5, 1.37], [1.0, 1.39], [2.3, 1.35], [2.75, 1.2]],
    green: {
      z0: -0.5, z1: 0.98,
      roof: [[-0.5, 1.4], [-0.48, 1.98], [0.45, 2.0], [0.98, 1.4]],
      wb: 0.96, wt: 0.9, plateau: [-0.49, 0.44], side: [[-0.42, 0.44]], bpillars: [[-0.04, 0.06]], roofMat: 'paint',
    },
    cabinZ: [-0.45, 0.9], cabin: { dash: 0.7, seat: -0.1, head: 1.86 },
    hoodZ: 1.7, deck: [0, 1.42, -2.62], spoilerUp: 0.9, spoilerSpan: 1.9, roofZ: 0,
    exhaustY: 0.72, stockTips: [[0.75, 0.74]],
    nitroMount: { mode: 'bed', pos: [0, 1.03, -1.6] }, stackAt: [1.52, -0.72],
    extra(g, P, d) {
      const { sp } = d;
      // cargo bed: painted walls, black liner, tailgate
      const W = 1.0, z0 = -2.72, z1 = -0.6, L = z1 - z0;
      for (const sx of [-1, 1]) {
        g.add(mesh(box(0.08, 0.4, L), P, sx * (W - 0.04), 1.21, (z0 + z1) / 2));
        g.add(mesh(box(0.1, 0.03, L), M.matteBlack(), sx * (W - 0.05), 1.42, (z0 + z1) / 2)); // bed rail caps
      }
      g.add(mesh(box(W * 2 - 0.16, 0.02, L - 0.08), M.matteBlack(), 0, 1.035, (z0 + z1) / 2));
      g.add(mesh(box(W * 2, 0.42, 0.08), P, 0, 1.2, z0 + 0.03)); // tailgate
      g.add(mesh(box(W * 2 - 0.16, 0.4, 0.04), M.matteBlack(), 0, 1.2, z1 - 0.03)); // cab back wall
      g.add(mesh(roundBox(0.9, 0.32, 0.03, 0.04), M.tint(), 0, 1.68, -0.505)); // rear cab window
      // big grille with three bars, marker lights on the roof
      g.add(mesh(roundBox(1.5, 0.5, 0.06, 0.06), M.matteBlack(), 0, 1.06, 2.73));
      for (const y of [0.92, 1.06, 1.2]) g.add(mesh(box(1.42, 0.05, 0.03), M.gunmetal(), 0, y, 2.77));
      for (const x of [-0.12, 0, 0.12]) lamp(g, M.indicator(), roundBox(0.07, 0.03, 0.04, 0.012), x, 1.13, 2.78);
      for (const x of [-0.18, 0, 0.18]) lamp(g, M.indicator(), roundBox(0.09, 0.03, 0.05, 0.012), x, 2.01, 0.42);
      for (const sx of [-1, 1]) {
        lamp(g, M.glass(), roundBox(0.32, 0.22, 0.05, 0.04), sx * 0.86, 1.15, 2.7, 0, sx * 0.25);
        lamp(g, M.headlight(), roundBox(0.24, 0.035, 0.03, 0.012), sx * 0.86, 1.2, 2.72, 0, sx * 0.25);
        lamp(g, M.headlight(), cylZ(0.05, 0.03, 14), sx * 0.86, 1.1, 2.72);
        lamp(g, M.taillight(), roundBox(0.1, 0.4, 0.05, 0.02), sx * 0.97, 1.2, -2.72);
        // fender flares + rock sliders / side steps
        for (const az of [d.axleF, d.axleR]) {
          g.add(mesh(profileGeo(s => { s.absarc(0, 0, 0.7, 0, Math.PI, false); s.lineTo(-0.58, 0); s.absarc(0, 0, 0.58, Math.PI, 0, true); s.closePath(); }, 0.22, 0.02, 24), M.matteBlack(), sx * 1.02, d.wheelR + 0.12, az));
        }
        g.add(mesh(roundBox(0.18, 0.06, 1.7, 0.02), M.matteBlack(), sx * 1.0, 0.66, 0.12));
      }
      g.add(mesh(roundBox(2.0, 0.26, 0.26, 0.04), M.matteBlack(), 0, 0.8, 2.75)); // front steel bumper
      g.add(mesh(roundBox(0.6, 0.1, 0.25, 0.03), M.alu(), 0, 0.62, 2.62));      // skid plate
      g.add(mesh(roundBox(2.0, 0.22, 0.2, 0.04), M.matteBlack(), 0, 0.82, -2.8));
      for (const sx of [-1, 1]) g.add(mesh(roundBox(0.06, 0.12, 0.12, 0.02), paintMat('#d4141f'), sx * 0.5, 0.74, 2.88)); // tow hooks
      mirrorAt(g, sp, 0.78, 1.5, M.matteBlack());
      doorLines(g, sp, [0.94, 0.0, -0.5], 0.2, 1.38);
      plates(g, null, [0.82, -2.9]);
    },
  }),

  // ---- Porsche 911 (992) inspired: rear engine, round headlamps, light bar ----
  p911: makeBody({
    z0: -2.26, z1: 2.26, wheelR: 0.35, tireW: 0.27, track: 0.79, axleF: 1.27, axleR: -1.18, archR: 0.44,
    halfW: [[-2.26, 0.78], [-2.18, 0.9], [-1.6, 0.935], [-1.0, 0.925], [-0.3, 0.86], [0.6, 0.86], [1.3, 0.885], [1.9, 0.82], [2.26, 0.64]],
    botY: [[-2.26, 0.38], [-2.05, 0.24], [2.0, 0.22], [2.26, 0.3]],
    topY: [[-2.26, 0.88], [-2.18, 0.95], [-1.7, 0.98], [-1.2, 0.96], [0.5, 0.88], [1.0, 0.85], [1.4, 0.84], [1.85, 0.74], [2.2, 0.58], [2.26, 0.5]],
    beltY: [[-2.26, 0.84], [-2.1, 0.92], [-1.4, 0.93], [0.4, 0.86], [1.3, 0.8], [2.0, 0.66], [2.26, 0.48]],
    green: {
      z0: -1.58, z1: 0.75,
      roof: [[-1.58, 0.97], [-1.2, 1.12], [-0.8, 1.24], [-0.35, 1.3], [0.1, 1.3], [0.35, 1.26], [0.75, 0.88]],
      wb: 0.8, wt: [[-1.58, 0.56], [-0.5, 0.6], [0.75, 0.66]],
      plateau: [-0.82, 0.24], side: [[-1.05, 0.62]], bpillars: [],
    },
    engine: 'rear', turboAt: [0, 0.98, -1.82], hoodZ: 1.4, deck: [0, 0.96, -2.05], spoilerUp: 0.75, roofZ: 0,
    exhaustY: 0.33, stockTips: [[-0.18, 0.33], [0.18, 0.33]],
    nitroMount: { mode: 'cabin', z: -0.95 }, cabin: { rear: -0.92 }, stackAt: [0.98, -1.75],
    extra(g, P, d) {
      const { sp } = d;
      for (const sx of [-1, 1]) {
        // round headlamps standing on the front fenders
        const hz = 1.79, hx = sx * 0.6, hy = 0.72, t = -0.75;
        lamp(g, M.chrome(), cylZ(0.118, 0.03, 28), hx, hy, hz, t);
        lamp(g, M.headlight(), cylZ(0.1, 0.03, 28), hx, hy + 0.006, hz + 0.008, t);
        for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + 0.6; lamp(g, M.headlight(), cylZ(0.022, 0.02, 10), hx + Math.cos(a) * 0.05, hy + 0.012 + Math.sin(a) * 0.035, hz + 0.02 + Math.sin(a) * 0.03, t); }
        g.add(mesh(roundBox(0.32, 0.12, 0.03, 0.05), M.grille(), sx * 0.58, 0.42, 2.2));
        lamp(g, M.indicator(), roundBox(0.14, 0.03, 0.03, 0.01), sx * 0.58, 0.51, 2.21);
      }
      g.add(mesh(roundBox(0.6, 0.1, 0.03, 0.04), M.grille(), 0, 0.42, 2.24));
      // full-width rear light bar + engine-lid grille slats
      g.add(mesh(roundBox(1.5, 0.05, 0.04, 0.02), M.taillight(), 0, 0.8, -2.262));
      for (const sx of [-1, 1]) lamp(g, M.taillight(), roundBox(0.2, 0.07, 0.04, 0.02), sx * 0.7, 0.8, -2.25, 0, sx * -0.3);
      for (let i = 0; i < 9; i++) g.add(mesh(box(0.035, 0.012, 0.32), M.trim(), -0.32 + i * 0.08, sp.topY(-1.55) + 0.006, -1.55));
      g.add(mesh(roundBox(1.4, 0.12, 0.18, 0.03), M.trim(), 0, 0.3, -2.18));
      mirrorAt(g, sp, 0.5, 0.92, P);
      doorLines(g, sp, [0.66, -0.95], -0.75, 0.88);
      plates(g, [0.45, 2.262], [0.6, -2.262]);
    },
  }),

  // ---- Nissan GT-R (R35) inspired ----
  r35: makeBody({
    z0: -2.355, z1: 2.355, wheelR: 0.36, tireW: 0.28, track: 0.81, axleF: 1.43, axleR: -1.35, archR: 0.45,
    halfW: [[-2.355, 0.8], [-2.28, 0.9], [-1.8, 0.95], [-1.0, 0.95], [0, 0.92], [1.4, 0.93], [2.0, 0.89], [2.355, 0.72]],
    botY: [[-2.355, 0.38], [-2.15, 0.25], [2.1, 0.22], [2.355, 0.29]],
    topY: [[-2.355, 0.95], [-2.28, 1.0], [-1.8, 1.02], [-1.2, 1.01], [0.8, 0.97], [1.5, 0.9], [2.1, 0.78], [2.355, 0.6]],
    beltY: [[-2.355, 0.91], [-2.2, 0.98], [-1.4, 0.99], [0.8, 0.94], [1.6, 0.85], [2.2, 0.7], [2.355, 0.56]],
    green: {
      z0: -1.45, z1: 0.95,
      roof: [[-1.45, 1.0], [-1.1, 1.17], [-0.6, 1.33], [-0.1, 1.37], [0.3, 1.35], [0.95, 0.97]],
      wb: 0.84, wt: [[-1.45, 0.6], [0, 0.64], [0.95, 0.7]],
      plateau: [-0.55, 0.28], side: [[-1.0, 0.8]], bpillars: [],
    },
    hoodZ: 1.55, deckZ: -2.0, roofZ: 0, spoilerUp: 0.9,
    exhaustY: 0.32, stockTips: [[-0.66, 0.32], [-0.52, 0.32], [0.52, 0.32], [0.66, 0.32]],
    nitroMount: { mode: 'cabin', z: -1.0 }, cabin: { rear: -0.92 },
    extra(g, P, d) {
      const { sp } = d;
      for (const sx of [-1, 1]) {
        lamp(g, M.glass(), roundBox(0.5, 0.15, 0.05, 0.03), sx * 0.58, 0.82, 2.18, -0.65, sx * 0.35);
        lamp(g, M.headlight(), roundBox(0.12, 0.08, 0.03, 0.03), sx * 0.7, 0.82, 2.17, -0.65, sx * 0.35);
        lamp(g, M.headlight(), roundBox(0.12, 0.08, 0.03, 0.03), sx * 0.52, 0.82, 2.2, -0.65, sx * 0.35);
        lamp(g, M.headlight(), roundBox(0.3, 0.015, 0.03, 0.005), sx * 0.6, 0.76, 2.215, -0.65, sx * 0.35);
        // big quad round taillights
        for (const tx of [0.42, 0.68]) {
          lamp(g, M.trim(), cylZ(0.13, 0.03, 28), sx * tx, 0.92, -2.345);
          lamp(g, M.taillight(), new THREE.TorusGeometry(0.095, 0.025, 10, 28), sx * tx, 0.92, -2.36);
          lamp(g, M.taillight(), cylZ(0.04, 0.02, 14), sx * tx, 0.92, -2.355);
        }
        g.add(mesh(roundBox(0.26, 0.2, 0.03, 0.04), M.grille(), sx * 0.68, 0.45, 2.33)); // brake ducts
        g.add(mesh(box(0.008, 0.18, 0.6), M.trim(), sx * (sp.halfW(0.9) + 0.003), 0.7, 0.9)); // fender vent
      }
      g.add(mesh(profileGeo(s => { s.moveTo(-0.02, 0); s.lineTo(0.02, 0); s.lineTo(0.02, 0.26); s.lineTo(-0.02, 0.26); }, 0.95, 0.02), M.grille(), 0, 0.4, 2.33));
      g.add(mesh(roundBox(1.7, 0.05, 0.28, 0.02), M.carbon(), 0, 0.22, 2.2));
      g.add(mesh(roundBox(1.5, 0.15, 0.22, 0.03), M.carbon(), 0, 0.31, -2.27)); // diffuser
      g.add(mesh(profileGeo(s => { s.moveTo(0.05, 0); s.lineTo(-0.1, 0); s.lineTo(-0.12, 0.05); s.closePath(); }, 1.5, 0.01), P, 0, 1.0, -2.25)); // integrated lip
      mirrorAt(g, sp, 0.75, 1.0, P);
      doorLines(g, sp, [0.92, -0.85], -0.6, 0.94);
      plates(g, [0.6, 2.36], [0.62, -2.36]);
    },
  }),

  // ---- Lamborghini Huracán inspired: wedge, mid-mounted V10 ----
  toro: makeBody({
    z0: -2.26, z1: 2.26, wheelR: 0.35, tireW: 0.3, track: 0.84, axleF: 1.33, axleR: -1.29, archR: 0.44,
    halfW: [[-2.26, 0.85], [-2.18, 0.94], [-1.5, 0.965], [-0.9, 0.96], [-0.2, 0.92], [0.6, 0.9], [1.4, 0.93], [1.95, 0.86], [2.26, 0.7]],
    botY: [[-2.26, 0.34], [-2.05, 0.2], [2.0, 0.17], [2.26, 0.23]],
    topY: [[-2.26, 0.84], [-2.18, 0.91], [-1.6, 0.94], [-1.0, 0.96], [-0.5, 0.96], [0.4, 0.84], [1.2, 0.72], [1.9, 0.58], [2.26, 0.42]],
    beltY: [[-2.26, 0.8], [-2.12, 0.88], [-1.2, 0.92], [-0.4, 0.9], [0.6, 0.78], [1.5, 0.64], [2.26, 0.4]],
    green: {
      z0: -1.7, z1: 1.08,
      roof: [[-1.7, 0.93], [-1.2, 1.03], [-0.6, 1.12], [-0.1, 1.165], [0.3, 1.15], [0.62, 1.07], [1.08, 0.8]],
      wb: [[-1.7, 0.7], [1.08, 0.74]], wt: [[-1.7, 0.5], [-0.2, 0.58], [1.08, 0.62]],
      plateau: [-1.72, 0.4], side: [[-0.55, 0.78]], bpillars: [],
    },
    cabin: { dash: 0.72, seat: -0.2 },
    engine: 'mid', turboAt: [0, 1.17, -0.18], hoodZ: 1.6, deck: [0, 0.93, -2.0], spoilerUp: 0.85, roofZ: 0,
    exhaustY: 0.5, stockTips: [[-0.1, 0.5], [0.1, 0.5]],
    nitroMount: { mode: 'engine', pos: [0, 1.06, -1.15] }, stackAt: [0.98, -1.75],
    extra(g, P, d) {
      const { sp } = d;
      for (const sx of [-1, 1]) {
        // Y-shaped headlights and taillights
        lamp(g, M.glass(), roundBox(0.5, 0.08, 0.05, 0.03), sx * 0.6, 0.62, 2.0, -1.0, sx * 0.38);
        lamp(g, M.headlight(), roundBox(0.36, 0.015, 0.03, 0.005), sx * 0.6, 0.625, 2.015, -1.0, sx * 0.38, sx * 0.3);
        lamp(g, M.headlight(), roundBox(0.36, 0.015, 0.03, 0.005), sx * 0.6, 0.61, 2.015, -1.0, sx * 0.38, -sx * 0.3);
        lamp(g, M.taillight(), roundBox(0.5, 0.03, 0.03, 0.01), sx * 0.58, 0.82, -2.255, 0, 0, sx * 0.25);
        lamp(g, M.taillight(), roundBox(0.5, 0.03, 0.03, 0.01), sx * 0.58, 0.78, -2.255, 0, 0, -sx * 0.25);
        // huge side intakes and front air dams
        const w = sp.halfW(-0.7);
        lamp(g, M.grille(), roundBox(0.04, 0.3, 0.7, 0.02), sx * (w - 0.004), 0.6, -0.72, 0, 0, sx * -0.15);
        g.add(mesh(roundBox(0.45, 0.18, 0.03, 0.03), M.grille(), sx * 0.55, 0.36, 2.2));
      }
      // hexagonal engine cover louvers & rear mesh
      for (let i = 0; i < 5; i++) g.add(mesh(box(0.9, 0.012, 0.035), M.trim(), 0, 1.03 - i * 0.012, -0.9 - i * 0.16));
      g.add(mesh(roundBox(1.6, 0.3, 0.03, 0.04), M.grille(), 0, 0.55, -2.26));
      g.add(mesh(roundBox(1.75, 0.04, 0.3, 0.02), M.carbon(), 0, 0.18, 2.12));
      g.add(mesh(roundBox(1.5, 0.12, 0.25, 0.03), M.carbon(), 0, 0.26, -2.18));
      mirrorAt(g, sp, 0.85, 0.9, P);
      doorLines(g, sp, [1.0, -0.6], -0.4, 0.82);
      plates(g, null, [0.48, -2.27]);
    },
  }),
});
