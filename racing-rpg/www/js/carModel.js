// ============================================================
//  Semi-realistic procedural cars with visible equipment.
//  Bodies live in bodies.js (lofted cross-sections modeled after real cars).
//  Forward = +Z, up = +Y.
// ============================================================
import * as THREE from '../vendor/three.min.js';
import { BRAND_BY_ID, RARITIES, RARITY_INDEX } from './data.js';
import { M, paintMat, blobTexture, disposeObject } from './look.js';

export { blobTexture, disposeObject };
import { V, mesh, profileGeo, beam, tube, cylX, cylZ, box, roundBox, mergeStatic } from './geom.js';
import { BODIES, buildBody } from './bodies.js';
import { kitPart } from './models.js';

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
  return { main, acc, led, b, idx, look: b.look ?? b.style };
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
  // tire (lathe profile -> bulging sidewalls, flat tread); UV v runs across the profile
  const prof = [[rr + 0.005, -w / 2 + 0.03], [rr + 0.03, -w / 2], [R * 0.82, -w / 2 - 0.008], [R - 0.05, -w / 2 + 0.002], [R - 0.018, -w / 2 + 0.022], [R, -w / 2 + 0.06],
    [R + 0.002, 0], [R, w / 2 - 0.06], [R - 0.018, w / 2 - 0.022], [R - 0.05, w / 2 - 0.002], [R * 0.82, w / 2 + 0.008], [rr + 0.03, w / 2], [rr + 0.005, w / 2 - 0.03]];
  spin.add(mesh(new THREE.LatheGeometry(prof.map(([a, b]) => new THREE.Vector2(a, b)), 48).rotateZ(Math.PI / 2), off ? M.rubber() : M.tire()));
  if (off) {
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * Math.PI * 2;
      for (const s of [-1, 1]) {
        const t = mesh(box(w * 0.42, 0.045, 0.11), M.rubber(), s * w * 0.24, Math.cos(a + s * 0.09) * R, Math.sin(a + s * 0.09) * R);
        t.rotation.x = a + s * 0.09; spin.add(t);
      }
    }
  }
  // rim barrel (dark inside, so the spokes stand out) + polished outer lip
  spin.add(mesh(new THREE.CylinderGeometry(rr, rr, w * 0.86, 28, 1, true).rotateZ(Math.PI / 2), M.rimInner()));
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
  /** concave split-spoke design: spokes sweep from a recessed hub out to the lip */
  const concave = (n, mat, width, split = 0) => {
    for (let i = 0; i < n; i++) for (const p of split ? [-split / 2, split / 2] : [0]) {
      const a = (i / n) * Math.PI * 2 + p;
      const a2 = (i / n) * Math.PI * 2 + p * 1.6;
      const inner = V(-0.06, Math.cos(a) * 0.08, Math.sin(a) * 0.08), outer = V(0.0, Math.cos(a2) * (rr - 0.03), Math.sin(a2) * (rr - 0.03));
      const sp = beam(inner, outer, width, 0.028, mat);
      sp.rotateZ(0); face.add(sp);
      // spoke tapers wider at the lip
      face.add(beam(outer.clone().lerp(inner, 0.25), outer, width * 1.5, 0.022, mat));
    }
    face.add(mesh(cylX(0.1, 0.04, 24), mat, -0.06, 0, 0)); // recessed hub face
    for (let i = 0; i < 5; i++) { const a = (i / 5) * Math.PI * 2 + 0.3; face.add(mesh(cylX(0.014, 0.05, 6), M.chrome(), -0.035, Math.cos(a) * 0.06, Math.sin(a) * 0.06)); }
    face.add(mesh(cylX(0.035, 0.03, 16), M.gunmetal(), -0.025, 0, 0)); // centre cap
  };
  const lip = mat => face.add(mesh(new THREE.TorusGeometry(rr - 0.012, 0.018, 8, 36).rotateY(Math.PI / 2), mat, 0.0, 0, 0));
  const style = b ? (b.look ?? b.style) : -1;
  if (style === -1) { concave(5, M.alu(), 0.05, 0.12); lip(M.alu()); }
  else if (style === 0) { spokes(5, M.gunmetal(), 0.035, 0.03, 0, 0.11); hub(M.gunmetal()); lip(M.chrome()); }
  else if (style === 1) {
    spokes(12, M.alu(), 0.025, 0.025); hub(M.alu());
    const { main } = brandMats(item, ud); lip(main);
  } else if (style === 2) {
    face.add(mesh(cylX(rr - 0.02, 0.02, 28), M.matteBlack(), -0.03, 0, 0));
    spokes(8, M.alu(), 0.06, 0.03, 0.5); hub(paintMat(b.color)); lip(M.alu());
  } else if (style === 3) { spokes(7, M.gold(), 0.05); hub(M.gold()); lip(M.chrome()); }
  else if (style === 5) { // Phantom turbine aero disc with glowing ring
    face.add(mesh(cylX(rr - 0.02, 0.02, 32), M.carbon(), -0.025, 0, 0));
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2;
      const bl = mesh(box(0.02, rr * 0.62, 0.05), M.gunmetal(), 0.0, Math.cos(a) * rr * 0.5, Math.sin(a) * rr * 0.5);
      bl.rotation.x = a; bl.rotation.y = 0.6; face.add(bl);
    }
    const { led } = brandMats(item, ud);
    face.add(mesh(new THREE.TorusGeometry(rr - 0.03, 0.012, 6, 36).rotateY(Math.PI / 2), led, 0.01, 0, 0));
    hub(M.matteBlack(), 0.06);
  } else {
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

/**
 * A part from the kit, scaled to `width` across the car. `hScale` stretches it vertically
 * (taller uprights on trunks, shorter on hatches); `flip` turns parts modelled facing backwards.
 */
function kitMesh(name, mat, width, { hScale = 1, depth = null, flip = false } = {}) {
  const geo = kitPart(name);
  if (!geo) return null;
  const sz = geo.boundingBox.getSize(new THREE.Vector3());
  const k = width / sz.x;
  const o = mesh(geo, mat);
  o.scale.set(k, k * hScale, depth ? depth / sz.z : k);
  if (flip) o.rotation.y = Math.PI;
  return o;
}
// spoiler look -> kit part (5 = Phantom keeps its own glowing design)
const KIT_SPOILER = {
  0: { name: 'spoiler_gt', h: 1 }, 1: { name: 'spoiler_duck', h: 0.6 }, 2: { name: 'spoiler_twin', h: 1 },
  4: { name: 'spoiler_roof', h: 0.45 },
  // looks without their own library part reuse the closest one (only library parts are shown on cars)
  3: { name: 'spoiler_twin', h: 1 }, 5: { name: 'spoiler_gt', h: 1 },
};
const KIT_BUMPER = {
  0: { name: 'bumper_splitter', w: 1.0, mat: 'carbon' }, 1: { name: 'bumper_lip', w: 1.0, mat: 'carbon' },
  3: { name: 'bumper_chrome', w: 0.98, mat: 'chrome' }, 4: { name: 'bumper_bull', w: 0.8, mat: 'black' },
};

// false: only parts that come from the 3D part library are drawn on the car
const SHOW_ALL_PARTS = false;

function buildSpoiler(def, item, ud) {
  const g = new THREE.Group();
  const { main, acc, led, b, idx } = brandMats(item, ud);
  const s = 1 + idx * 0.05;
  const mt = def.mount.spoiler;
  let look = b.look ?? b.style;
  // a roof fin needs a fixed roof: on open cars it becomes a trunk lip
  if (look === 4 && !def.mount.roofFin) look = 1;
  const span = look === 4 ? def.mount.roofW * 0.95 : mt.span;
  const u = mt.up; // upright height: tall on trunks, short on hatch/roof edges
  g.position.set(...(look === 4 ? def.mount.roofFin : mt.pos));
  const kp = KIT_SPOILER[look];
  const km = kp && kitMesh(kp.name, b.id === 'apex' ? main : look === 0 || look === 3 ? M.carbon() : main, span * s,
    { hScale: kp.h * (look === 4 ? 1 : Math.max(0.55, u)), depth: kp.depth, flip: kp.flip });
  if (km) {
    g.add(km);
    // brand colour accent along the trailing edge, LED strip on higher rarities
    const top = km.geometry.boundingBox.max.y * km.scale.y;
    if (look === 0 || look === 3) g.add(mesh(box(span * s * 0.98, 0.012, 0.02), main, 0, top - 0.01, -0.02));
    if (idx >= 2) g.add(mesh(box(span * s * 0.8, 0.012, 0.012), led, 0, top + 0.005, -0.04));
    return g;
  }
  if (look === 0) { // GT wing
    const up = 0.48 * s * u;
    for (const sx of [-0.45, 0.45]) g.add(mesh(box(0.025, up, 0.18), M.gunmetal(), sx * span / 1.6, up / 2, 0.02));
    const w = mesh(airfoil(span * s, 0.46), b.id === 'apex' ? main : M.carbon(), 0, up + 0.02, -0.05); w.rotation.x = 0.12; g.add(w);
    for (const sx of [-1, 1]) g.add(mesh(box(0.012, 0.2, 0.46), b.id === 'apex' ? M.gold() : main, sx * span * s / 2, up + 0.02, -0.06));
    if (idx >= 2) g.add(mesh(box(span * s * 0.9, 0.012, 0.012), led, 0, up + 0.05, -0.29));
    return g;
  }
  if (look === 5) { // Phantom blade: thin floating wing on swept pylons, glowing end plates
    const up = 0.42 * s * u;
    for (const sx of [-1, 1]) g.add(beam(V(sx * span * 0.28, 0, 0.12), V(sx * span * 0.3, up, -0.12), 0.02, 0.1, M.carbon()));
    const w = mesh(airfoil(span * s * 1.02, 0.36, 0.04), M.carbon(), 0, up + 0.02, -0.12); w.rotation.x = 0.1; g.add(w);
    for (const sx of [-1, 1]) {
      g.add(mesh(roundBox(0.015, 0.16, 0.4, 0.05), M.carbon(), sx * span * s * 0.51, up + 0.03, -0.14));
      g.add(mesh(box(0.018, 0.012, 0.4), led, sx * span * s * 0.51, up + 0.105, -0.14));
    }
    g.add(mesh(box(span * s * 0.95, 0.01, 0.01), led, 0, up + 0.045, -0.3));
    return g;
  }
  if (look === 1) { // ducktail
    g.add(mesh(profileGeo(sh => { sh.moveTo(0.18, 0); sh.lineTo(-0.16, 0); sh.quadraticCurveTo(-0.22, 0.02, -0.25, 0.1 * s); sh.quadraticCurveTo(-0.02, 0.06, 0.18, 0.012); }, span - 0.1, 0.02), main, 0, 0.0, -0.02));
    g.add(mesh(box(span - 0.2, 0.012, 0.012), idx >= 2 ? led : acc, 0, 0.1 * s, -0.26));
  } else if (look === 2) { // twin element
    const k = s * u;
    for (const sx of [-0.5, 0.5]) g.add(mesh(box(0.03, 0.62 * k, 0.12), M.carbon(), sx * span / 1.6, 0.31 * k, 0));
    const w1 = mesh(airfoil(span * s, 0.42), M.carbon(), 0, 0.42 * k, -0.02); w1.rotation.x = 0.08; g.add(w1);
    const w2 = mesh(airfoil(span * s, 0.26, 0.04), main, 0, 0.42 * k + 0.14 * s, -0.2); w2.rotation.x = 0.35; g.add(w2);
    for (const sx of [-1, 1]) g.add(mesh(box(0.012, 0.3, 0.5), main, sx * span * s / 2, 0.42 * k + 0.06, -0.08));
    if (idx >= 2) g.add(mesh(box(span * s * 0.9, 0.012, 0.012), led, 0, 0.42 * k + 0.18 * s, -0.33));
  } else if (look === 3) { // swan neck
    const k = s * u;
    for (const sx of [-0.42, 0.42]) {
      const px = sx * span / 1.6;
      const curve = new THREE.QuadraticBezierCurve3(V(px, 0, 0.1), V(px, 0.8 * k, 0.25), V(px, 0.66 * k, -0.12));
      g.add(mesh(new THREE.TubeGeometry(curve, 16, 0.025, 8), M.gold()));
    }
    const w = mesh(airfoil(span * s, 0.48), main, 0, 0.6 * k, -0.12); w.rotation.x = 0.14; g.add(w);
    for (const sx of [-1, 1]) g.add(mesh(box(0.012, 0.28, 0.56), M.gold(), sx * span * s / 2, 0.6 * k, -0.12));
  } else { // roof fin at the trailing edge of the roof
    g.add(mesh(profileGeo(sh => { sh.moveTo(0.1, -0.02); sh.lineTo(-0.3, -0.03); sh.quadraticCurveTo(-0.42, -0.02, -0.46, 0.04); sh.quadraticCurveTo(-0.1, 0.04, 0.1, 0.0); }, span * s, 0.03), main, 0, 0.0, 0));
    if (idx >= 2) g.add(mesh(box(span * 0.8, 0.02, 0.012), led, 0, 0.03, -0.46));
  }
  return g;
}

function buildBumper(def, item, ud) {
  if (!item) return null;
  const g = new THREE.Group();
  g.position.set(0, 0, def.mount.bumperZ ?? def.front);
  const { main, led, b, idx, look } = brandMats(item, ud);
  const W = def.halfW * 2;
  // heights are authored for a low sports car (nose 0.22 .. 0.9 m) and remapped to this car's nose
  const fb = def.mount.frontBot, ft = def.mount.frontTop;
  const Y = y => fb + (y - 0.22) * (ft - fb) / 0.68;
  // only library parts are shown: skid plate -> bull bar, Phantom -> splitter
  const kb = KIT_BUMPER[look === 5 ? 0 : look === 2 ? 4 : Math.min(look, 4)];
  const mat = kb && (kb.mat === 'carbon' ? (b.id === 'apex' ? main : M.carbon()) : kb.mat === 'chrome' ? M.chrome() : M.matteBlack());
  const kmb = kb && kitMesh(kb.name, mat, W * kb.w, { hScale: look === 4 ? Math.max(0.6, (ft - fb) / 0.7) : 1, flip: kb.flip });
  if (kmb) {
    kmb.position.y = look === 4 ? Y(0.28) : look === 3 ? Y(0.32) : fb - 0.01;
    g.add(kmb);
    return g;
  }
  if (look === 0) { // splitter
    g.add(mesh(roundBox(W * 0.98, 0.025, 0.38, 0.01), b.id === 'apex' ? main : M.carbon(), 0, Y(0.25), 0.02));
    g.add(mesh(box(W * 0.98, 0.012, 0.012), b.id === 'apex' ? M.gold() : main, 0, Y(0.27), 0.21));
    for (const sx of [-1, 1]) g.add(mesh(box(0.012, 0.12, 0.3), M.carbon(), sx * W * 0.48, Y(0.3), 0.04));
  } else if (look === 1) { // canards + lip
    g.add(mesh(roundBox(W * 0.95, 0.03, 0.22, 0.01), M.carbon(), 0, Y(0.25), -0.02));
    for (const sx of [-1, 1]) for (const [dy, a] of [[0.36, 0.3], [0.48, 0.22]]) {
      const c = mesh(box(0.26, 0.01, 0.16), M.carbon(), sx * (W / 2 - 0.12), Y(dy), -0.06); c.rotation.z = sx * a; g.add(c);
    }
    g.add(mesh(box(W * 0.9, 0.01, 0.012), main, 0, Y(0.27), 0.09));
  } else if (look === 2) { // skid plate + tow hook
    const p = mesh(box(W * 0.8, 0.02, 0.5), M.alu(), 0, Y(0.27), -0.12); p.rotation.x = -0.15; g.add(p);
    g.add(mesh(box(0.08, 0.06, 0.12), main, 0.4, Y(0.36), 0.02));
    if (idx >= 2) g.add(mesh(box(W * 0.7, 0.015, 0.015), led, 0, Y(0.3), 0.12));
  } else if (look === 3) { // chrome bar
    g.add(mesh(cylX(0.06, W * 0.92), M.chrome(), 0, Y(0.42), 0.06));
    for (const sx of [-1, 1]) g.add(mesh(cylZ(0.035, 0.15), M.chrome(), sx * W * 0.35, Y(0.42), -0.02));
    g.add(mesh(box(0.4, 0.02, 0.02), M.gold(), 0, Y(0.5), 0.06));
  } else if (look === 5) { // Phantom shadow splitter: deep carbon blade, LED edge, dive planes
    g.add(mesh(roundBox(W * 1.02, 0.03, 0.46, 0.01), M.carbon(), 0, Y(0.24), 0.05));
    g.add(mesh(box(W * 1.0, 0.012, 0.014), led, 0, Y(0.255), 0.28));
    for (const sx of [-1, 1]) {
      const c = mesh(box(0.3, 0.012, 0.2), M.carbon(), sx * (W / 2 - 0.08), Y(0.42), -0.08); c.rotation.z = sx * 0.35; g.add(c);
      g.add(mesh(box(0.012, 0.1, 0.34), M.carbon(), sx * W * 0.5, Y(0.29), 0.06));
      g.add(mesh(box(0.014, 0.012, 0.34), led, sx * W * 0.5, Y(0.34), 0.06));
    }
  } else { // bull bar (scaled to the nose height)
    const T = M.matteBlack();
    const z = 0.22;
    for (const sx of [-0.5, 0.5]) g.add(tube(V(sx, Y(0.28), z), V(sx, Y(0.95), z - 0.05), 0.045, T));
    g.add(tube(V(-0.62, Y(0.62), z), V(0.62, Y(0.62), z), 0.045, T));
    g.add(tube(V(-0.5, Y(0.95), z - 0.05), V(0.5, Y(0.95), z - 0.05), 0.04, T));
    for (const sx of [-0.5, 0.5]) g.add(tube(V(sx, Y(0.4), z), V(sx * 1.1, Y(0.45), -0.12), 0.035, T));
    for (const sx of [-0.28, 0.28]) { g.add(mesh(cylZ(0.08, 0.08), M.trim(), sx, Y(0.78), z + 0.02)); g.add(mesh(cylZ(0.065, 0.02), M.headlight(), sx, Y(0.78), z + 0.065)); }
    g.add(mesh(box(0.4, 0.05, 0.02), main, 0, Y(0.62), z + 0.05));
  }
  return g;
}

function buildTurbo(def, item, ud) {
  const g = new THREE.Group();
  const { main, led, b, idx, look } = brandMats(item, ud);
  const s = (1 + idx * 0.06) * Math.min(1, def.mount.hoodW / 0.8);
  // front-engined: on the hood. mid-engined: roof snorkel. rear-engined: on the engine lid.
  g.position.set(...def.hood);
  if (look === 0) { // ram scoop
    g.add(mesh(profileGeo(sh => { sh.moveTo(-0.45, 0); sh.quadraticCurveTo(-0.3, 0.16 * s, 0.1, 0.17 * s); sh.lineTo(0.3, 0.17 * s); sh.lineTo(0.32, 0.0); sh.closePath(); }, 0.62 * s, 0.04), main));
    g.add(mesh(box(0.48 * s, 0.11 * s, 0.03), M.grille(), 0, 0.09 * s, 0.31));
    if (b.id === 'apex') g.add(mesh(box(0.5 * s, 0.012, 0.012), M.gold(), 0, 0.165 * s, 0.31));
  } else if (look === 1) { // twin snorkels
    for (const sx of [-0.28, 0.28]) {
      g.add(mesh(new THREE.CylinderGeometry(0.075, 0.09, 0.34 * s, 18), M.carbon(), sx * s, 0.17 * s, -0.1));
      g.add(mesh(cylZ(0.085, 0.14, 18), main, sx * s, 0.36 * s, -0.06));
      g.add(mesh(cylZ(0.06, 0.02, 18), M.matteBlack(), sx * s, 0.36 * s, 0.01));
    }
  } else if (look === 2) { // blower with butterfly hat
    g.add(mesh(roundBox(0.62 * s, 0.2, 0.62, 0.04), M.alu(), 0, 0.1, 0));
    g.add(mesh(new THREE.CylinderGeometry(0.2 * s, 0.24 * s, 0.24, 28), main, 0, 0.32, 0));
    g.add(mesh(new THREE.CylinderGeometry(0.17 * s, 0.17 * s, 0.03, 28), M.chrome(), 0, 0.45, 0));
    if (idx >= 2) g.add(mesh(new THREE.TorusGeometry(0.22 * s, 0.01, 6, 28).rotateX(Math.PI / 2), led, 0, 0.22, 0));
  } else if (look === 3) { // NACA style gold intake
    g.add(mesh(profileGeo(sh => { sh.moveTo(-0.4, 0); sh.quadraticCurveTo(0, 0.07, 0.35, 0.06); sh.lineTo(0.36, 0); sh.closePath(); }, 0.8 * s, 0.03), main));
    g.add(mesh(box(0.55 * s, 0.045, 0.02), M.matteBlack(), 0, 0.035, 0.36));
    g.add(mesh(box(0.6 * s, 0.012, 0.02), M.gold(), 0, 0.065, 0.36));
  } else if (look === 5) { // Phantom twin vortex: two exposed glowing compressor wheels
    g.add(mesh(roundBox(0.7 * s, 0.08, 0.5, 0.03), M.carbon(), 0, 0.04, 0));
    for (const sx of [-0.2, 0.2]) {
      const hx = sx * s;
      g.add(mesh(new THREE.TorusGeometry(0.13 * s, 0.045, 10, 28).rotateX(Math.PI / 2), M.gunmetal(), hx, 0.14, 0.02));
      for (let i = 0; i < 8; i++) { const bl = mesh(box(0.11 * s, 0.05, 0.012), M.alu(), hx, 0.15, 0.02); bl.rotation.y = (i / 8) * Math.PI * 2; bl.translateX(0.05); g.add(bl); }
      g.add(mesh(new THREE.TorusGeometry(0.15 * s, 0.008, 6, 28).rotateX(Math.PI / 2), led, hx, 0.18, 0.02));
    }
  } else { // supercharger stack
    const blk = mesh(roundBox(0.66 * s, 0.3 * s, 0.8, 0.05), M.alu(), 0, 0.15 * s, -0.05); g.add(blk);
    for (let i = 0; i < 6; i++) g.add(mesh(box(0.68 * s, 0.015, 0.03), M.chrome(), 0, 0.05 + i * 0.04 * s, 0.36));
    g.add(mesh(roundBox(0.5 * s, 0.16, 0.42, 0.04), main, 0, 0.36 * s, 0.0));
    for (const sx of [-0.13, 0.13]) g.add(mesh(new THREE.CylinderGeometry(0.08, 0.1, 0.24, 18), M.chrome(), sx, 0.56 * s, 0.02));
    g.add(mesh(cylX(0.06, 0.05), M.matteBlack(), 0.36 * s, 0.12, 0.3));
  }
  return g;
}

function bottle(look, main, led, len, r = 0.12) {
  // one nitrous bottle lying along X
  const g = new THREE.Group();
  if (look === 5) { // Phantom plasma cell: glass tube with a glowing core
    g.add(mesh(new THREE.CapsuleGeometry(r, len, 6, 20).rotateZ(Math.PI / 2), M.tint()));
    g.add(mesh(new THREE.CapsuleGeometry(r * 0.45, len * 0.9, 4, 12).rotateZ(Math.PI / 2), led));
    for (const sx of [-1, 1]) g.add(mesh(cylX(r * 1.05, 0.05, 20), M.carbon(), sx * (len / 2 + r * 0.3), 0, 0));
    return g;
  }
  g.add(mesh(new THREE.CapsuleGeometry(r, len, 6, 20).rotateZ(Math.PI / 2), main));
  g.add(mesh(cylX(r * 0.42, 0.1, 12), M.chrome(), len / 2 + r + 0.04, 0, 0));
  g.add(mesh(cylZ(0.03, 0.08, 10), M.chrome(), len / 2 + r + 0.08, 0, 0.02));
  for (const sx of [-0.3, 0.3]) g.add(mesh(new THREE.TorusGeometry(r + 0.005, 0.012, 6, 20).rotateY(Math.PI / 2), M.matteBlack(), sx * len, 0, 0));
  return g;
}

function buildNitro(def, item, ud) {
  const g = new THREE.Group();
  const { main, led, idx, look } = brandMats(item, ud);
  const n = 1 + Math.floor(idx / 2);
  const nm = def.mount.nitro;
  const glow = idx >= 3 || look === 5;
  const ring = (gb, r, len) => { if (glow && look !== 5) gb.add(mesh(new THREE.TorusGeometry(r + 0.003, 0.006, 6, 20).rotateY(Math.PI / 2), led, 0, 0, 0)); };
  if (nm.mode === 'cabin') {
    // standing upright behind the front seats, visible through the windows
    const z = nm.z, y = def.nitroTop != null ? Math.min(def.sp.beltY(z) - 0.1, def.nitroTop - 0.52) : def.sp.beltY(z) - 0.1;
    g.position.set(0, y, z);
    for (let i = 0; i < n + 1; i++) {
      const b = bottle(look, main, led, 0.42, 0.09);
      b.rotation.z = Math.PI / 2;
      b.position.set((i - n / 2) * 0.26, 0.1, 0);
      ring(b, 0.09); g.add(b);
    }
    g.add(mesh(box((n + 1) * 0.26 + 0.1, 0.04, 0.05), M.matteBlack(), 0, 0.05, 0.1)); // mounting bracket
    return g;
  }
  g.position.set(...nm.pos);
  if (nm.mode === 'roof') for (const sz of [-0.32, 0.32]) g.add(mesh(box(1.3, 0.04, 0.05), M.matteBlack(), 0, 0.0, sz)); // roof rack
  if (nm.mode === 'bed') g.add(mesh(box(1.7, 0.06, 0.9), M.gunmetal(), 0, 0.03, 0)); // bed tray
  const len = nm.mode === 'bed' ? 1.1 : nm.mode === 'cockpit' ? 0.62 : 0.8;
  const r = nm.mode === 'bed' ? 0.15 : 0.12;
  for (let i = 0; i < n; i++) {
    const b = bottle(look, main, led, len, r);
    b.position.set(0, r, (i - (n - 1) / 2) * (r * 2.5));
    ring(b, r); g.add(b);
  }
  return g;
}

function buildExhaust(def, item, ud) {
  const g = new THREE.Group();
  const pts = [];
  const z = def.rear + 0.05;
  const y = def.exhaustY;
  const tip = (x, py, pz, r, mat, len = 0.3, dir = 'z', seg = 20) => {
    if (dir === 'z') {
      g.add(mesh(cylZ(r, len, seg), mat, x, py, pz));
      g.add(mesh(cylZ(r * 0.78, 0.02, seg), M.well(), x, py, pz - len / 2 - 0.001));
      pts.push(V(x, py, pz - len / 2));
    } else { // vertical stack
      g.add(mesh(new THREE.CylinderGeometry(r, r, len, 20), mat, x, py, pz));
      g.add(mesh(new THREE.CylinderGeometry(r * 0.78, r * 0.78, 0.02, 16), M.well(), x, py + len / 2 + 0.001, pz));
      pts.push(V(x, py + len / 2, pz));
    }
  };
  if (!item) for (const [tx, ty] of def.stockTips || [[0.55, y]]) {
    // detailed model bodies already have their own factory tailpipes: only keep the flame points
    if (def.hasModel) pts.push(V(tx, ty, z - 0.08)); else tip(tx, ty, z, 0.048, M.chrome(), 0.2);
  }
  else {
    const { main, led, b, idx, look } = brandMats(item, ud);
    const tw = Math.min(0.62, def.halfW - 0.3); // keep tips inside narrow tails
    if (look === 0) for (const x of [-tw, -tw + 0.15, tw - 0.15, tw]) tip(x, y, z, 0.055, b.id === 'apex' ? M.gold() : M.chrome());
    else if (look === 1) { // side pipes exit ahead of the rear wheels, at sill height
      const sy = def.mount.sill + 0.04;
      for (const sx of [-1, 1]) {
        const px = sx * (def.halfW + 0.02);
        g.add(mesh(cylZ(0.06, 0.9, 18), M.chrome(), px, sy, def.axleR + def.archR + 0.55));
        pts.push(V(px, sy, def.axleR + def.archR + 0.1));
        g.add(mesh(cylZ(0.065, 0.05, 18), main, px, sy, def.axleR + def.archR + 0.12));
      }
    } else if (look === 2) {
      for (const x of [-tw * 0.7, tw * 0.7]) { tip(x, y, z, 0.075, M.chrome(), 0.3); if (idx >= 2) g.add(mesh(new THREE.TorusGeometry(0.07, 0.008, 6, 20), led, x, y, z - 0.15)); }
    } else if (look === 3) {
      for (const x of [-tw * 0.8, tw * 0.8]) tip(x, y, z, 0.08, M.gold(), 0.32);
    } else if (look === 5) { // Phantom hex burners in the centre
      for (const x of [-0.13, 0.13]) { tip(x, y + 0.02, z, 0.085, M.gunmetal(), 0.28, 'z', 6); g.add(mesh(new THREE.TorusGeometry(0.075, 0.009, 6, 6), led, x, y + 0.02, z - 0.15)); }
    } else { // stacks: behind the cab / on the engine lid / trunk, per car
      const [sy, sz] = def.mount.stacks;
      for (const x of [-0.45, 0.45]) tip(x, sy, sz, 0.07, M.chrome(), 0.75, 'y');
      g.add(mesh(box(1.0, 0.04, 0.04), main, 0, sy + 0.15, sz));
    }
  }
  ud.exhausts = pts;
  return g;
}

/**
 * Build a full car. `items` = map slotId -> item (or undefined).
 */
export function buildCar(bodyId, paint, items = {}, livery = null) {
  const def = BODIES[bodyId];
  const root = new THREE.Group();
  const chassis = new THREE.Group();
  root.add(chassis);
  const ud = { glowMats: [], wheels: [], frontWheels: [], exhausts: [], chassis, def };
  const P = paintMat(paint);
  buildBody(chassis, P, def, livery);

  const wheelPos = [
    [-def.track, def.axleF, -1, true], [def.track, def.axleF, 1, true],
    [-def.track, def.axleR, -1, false], [def.track, def.axleR, 1, false],
  ];
  for (const [x, z, side, front] of wheelPos) {
    const pivot = new THREE.Group();
    pivot.position.set(x, def.wheelR, z);
    // rims, turbo, nitro and exhaust parts have no library model yet: they change stats only
    pivot.add(buildWheel(def, side, SHOW_ALL_PARTS ? items.wheels : undefined, ud));
    root.add(pivot);
    if (front) ud.frontWheels.push(pivot);
  }

  if (items.spoiler) {
    chassis.add(buildSpoiler(def, items.spoiler, ud));
    // a bolt-on wing replaces the model's factory spoiler instead of stacking on top of it
    chassis.children.filter(o => o.userData.factorySpoiler).forEach(o => chassis.remove(o));
  }
  const bump = buildBumper(def, items.bumper, ud); if (bump) chassis.add(bump);
  if (SHOW_ALL_PARTS && items.turbo) {
    chassis.add(buildTurbo(def, items.turbo, ud));
    // a turbo part replaces factory hood scoops
    const rm = []; chassis.traverse(o => { if (o.name === 'stockScoop') rm.push(o); }); rm.forEach(o => o.parent.remove(o));
  }
  if (SHOW_ALL_PARTS && items.nitro) chassis.add(buildNitro(def, items.nitro, ud));
  chassis.add(buildExhaust(def, SHOW_ALL_PARTS ? items.exhaust : undefined, ud));

  // bake all static parts into one mesh per material (wheels merge into their spinning hubs)
  mergeStatic(chassis);
  for (const w of ud.wheels) mergeStatic(w);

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
