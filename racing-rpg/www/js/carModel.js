// ============================================================
//  Semi-realistic procedural cars with visible equipment.
//  Bodies live in bodies.js (lofted cross-sections modeled after real cars).
//  Forward = +Z, up = +Y.
// ============================================================
import * as THREE from '../vendor/three.min.js';
import { BRAND_BY_ID, RARITIES, RARITY_INDEX } from './data.js';
import { M, paintMat, blobTexture, disposeObject } from './look.js';

export { blobTexture, disposeObject };
import { V, mesh, profileGeo, beam, tube, cylX, cylZ, box, roundBox } from './geom.js';
import { BODIES, buildBody } from './bodies.js';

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
  const [x, y, z, mount] = def.nitroAt;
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
  if (!item) for (const [tx, ty] of def.stockTips || [[0.55, y]]) tip(tx, ty, z, 0.048, M.chrome(), 0.2);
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
  buildBody(chassis, P, def);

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
