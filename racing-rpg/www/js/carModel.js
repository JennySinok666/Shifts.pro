// ============================================================
//  Toon-style procedural car models with visible equipment
// ============================================================
import * as THREE from '../vendor/three.min.js';
import { BRAND_BY_ID, RARITIES, RARITY_INDEX } from './data.js';

// ---------- toon material helpers ----------
let gradientMap = null;
export function getGradient() {
  if (gradientMap) return gradientMap;
  const data = new Uint8Array([70, 150, 210, 255]);
  gradientMap = new THREE.DataTexture(data, data.length, 1, THREE.RedFormat);
  gradientMap.minFilter = THREE.NearestFilter;
  gradientMap.magFilter = THREE.NearestFilter;
  gradientMap.generateMipmaps = false;
  gradientMap.needsUpdate = true;
  return gradientMap;
}
export function toon(color, opts = {}) {
  const m = new THREE.MeshToonMaterial({ color, gradientMap: getGradient(), ...opts });
  return m;
}
const OUTLINE_MAT = new THREE.MeshBasicMaterial({ color: 0x15131f, side: THREE.BackSide });

/** Inverted-hull outline with an (approximately) constant thickness. */
export function outline(mesh, t = 0.035) {
  const g = mesh.geometry;
  if (!g.boundingBox) g.computeBoundingBox();
  const bb = g.boundingBox;
  const size = new THREE.Vector3(); bb.getSize(size);
  const c = new THREE.Vector3(); bb.getCenter(c);
  const o = new THREE.Mesh(g, OUTLINE_MAT);
  o.scale.set(1 + (2 * t) / Math.max(size.x, 0.01), 1 + (2 * t) / Math.max(size.y, 0.01), 1 + (2 * t) / Math.max(size.z, 0.01));
  o.position.copy(c).multiplyScalar(-1).multiply(o.scale).add(c);
  o.raycast = () => {};
  mesh.add(o);
  return mesh;
}

function mesh(geo, mat, x = 0, y = 0, z = 0, ol = 0.035) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  if (ol) outline(m, ol);
  return m;
}

/** Box whose top face can be narrowed / shortened / shifted -> car-ish shapes */
export function shapedBox(w, h, l, topW = 1, topL = 1, topZ = 0) {
  const g = new THREE.BoxGeometry(w, h, l);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    if (p.getY(i) > 0) {
      p.setX(i, p.getX(i) * topW);
      p.setZ(i, p.getZ(i) * topL + topZ);
    }
  }
  g.computeVertexNormals();
  return g;
}

const cyl = (rt, rb, h, seg = 14) => new THREE.CylinderGeometry(rt, rb, h, seg);
const box = (w, h, l) => new THREE.BoxGeometry(w, h, l);

// ---------- body definitions ----------
const BODIES = {
  hatch: {
    wheelR: 0.42, wheelW: 0.32, track: 0.86, axleF: 1.22, axleR: -1.2,
    front: 1.9, rear: -1.9, hood: [0, 0.86, 1.25], deck: [0, 0.86, -1.55], roof: [0, 1.42, -0.5],
    exhaustY: 0.38,
    build(g, paint) {
      const P = toon(paint);
      g.add(mesh(shapedBox(1.8, 0.55, 3.8, 0.94, 0.96), P, 0, 0.58, 0));
      g.add(mesh(shapedBox(1.62, 0.56, 2.2, 0.82, 0.62, -0.12), toon('#26324f'), 0, 1.13, -0.4));
      g.add(mesh(shapedBox(1.36, 0.08, 1.38, 0.98, 0.98), P, 0, 1.43, -0.5, 0.025));
    },
  },
  muscle: {
    wheelR: 0.45, wheelW: 0.38, track: 0.92, axleF: 1.45, axleR: -1.38,
    front: 2.25, rear: -2.2, hood: [0, 0.88, 1.35], deck: [0, 0.88, -1.75], roof: [0, 1.36, -0.65],
    exhaustY: 0.36,
    build(g, paint) {
      const P = toon(paint);
      g.add(mesh(shapedBox(1.96, 0.58, 4.5, 0.97, 0.97), P, 0, 0.58, 0));
      g.add(mesh(shapedBox(1.64, 0.48, 1.9, 0.8, 0.6, -0.2), toon('#26324f'), 0, 1.1, -0.55));
      g.add(mesh(shapedBox(1.3, 0.08, 1.12, 0.98, 0.98), P, 0, 1.36, -0.65, 0.025));
      // racing stripes
      const S = toon('#ffffff');
      g.add(mesh(box(0.22, 0.02, 4.4), S, -0.22, 0.88, 0, 0));
      g.add(mesh(box(0.22, 0.02, 4.4), S, 0.22, 0.88, 0, 0));
    },
  },
  buggy: {
    wheelR: 0.52, wheelW: 0.42, track: 0.98, axleF: 1.3, axleR: -1.25,
    front: 1.75, rear: -1.75, hood: [0, 1.0, 1.05], deck: [0, 1.0, -1.35], roof: [0, 1.85, -0.25],
    exhaustY: 0.62,
    build(g, paint) {
      const P = toon(paint);
      const D = toon('#2a2a33');
      g.add(mesh(shapedBox(1.5, 0.4, 3.4, 0.92, 0.9), P, 0, 0.78, 0));
      g.add(mesh(shapedBox(1.1, 0.35, 1.2, 0.85, 0.7), P, 0, 0.95, 1.0)); // nose
      g.add(mesh(box(0.6, 0.55, 0.55), D, 0, 1.15, -0.45)); // seat
      // roll cage
      const C = toon('#e8e8e8');
      const bar = (x, y, z, h, rx = 0, rz = 0) => {
        const m = mesh(cyl(0.05, 0.05, h, 8), C, x, y, z, 0.02); m.rotation.x = rx; m.rotation.z = rz; g.add(m);
      };
      bar(-0.6, 1.45, -0.9, 1.0); bar(0.6, 1.45, -0.9, 1.0);
      bar(-0.55, 1.5, 0.15, 1.05, -0.35); bar(0.55, 1.5, 0.15, 1.05, -0.35);
      const top1 = mesh(cyl(0.05, 0.05, 1.2, 8), C, 0, 1.95, -0.9, 0.02); top1.rotation.z = Math.PI / 2; g.add(top1);
      const top2 = mesh(cyl(0.05, 0.05, 1.12, 8), C, 0, 1.95, -0.35, 0.02); top2.rotation.z = Math.PI / 2; g.add(top2);
      const side1 = mesh(cyl(0.05, 0.05, 0.62, 8), C, -0.6, 1.95, -0.62, 0.02); side1.rotation.x = Math.PI / 2; g.add(side1);
      const side2 = mesh(cyl(0.05, 0.05, 0.62, 8), C, 0.6, 1.95, -0.62, 0.02); side2.rotation.x = Math.PI / 2; g.add(side2);
      g.add(mesh(box(1.2, 0.06, 0.62), P, 0, 1.99, -0.62, 0.025)); // roof panel
      g.add(mesh(box(0.9, 0.5, 0.7), D, 0, 1.1, -1.25)); // engine
    },
  },
};

// ---------- parts ----------
function glowInfo(item) {
  const r = RARITIES[RARITY_INDEX[item.rarity]];
  return { idx: RARITY_INDEX[item.rarity], glow: r.glow, rcolor: r.color };
}
function brandMats(item, ud) {
  const b = BRAND_BY_ID[item.brand];
  const { glow, idx } = glowInfo(item);
  const main = toon(b.color, { emissive: new THREE.Color(b.color), emissiveIntensity: glow * 0.5 });
  const acc = toon(b.accent, { emissive: new THREE.Color(b.accent), emissiveIntensity: glow * 0.4 });
  if (idx >= 3) ud.glowMats.push({ m: main, base: glow * 0.5 }, { m: acc, base: glow * 0.4 });
  return { main, acc, b, idx };
}

function buildWheel(def, side, item, ud) {
  const r = def.wheelR, w = def.wheelW;
  const g = new THREE.Group();
  const tireR = item && item.brand === 'grizzly' ? r * 1.08 : r;
  const tire = mesh(cyl(tireR, tireR, w, 20).rotateZ(Math.PI / 2), toon('#22222a'), 0, 0, 0, 0.03);
  g.add(tire);
  const ox = side * (w / 2 + 0.01);
  if (!item) {
    g.add(mesh(cyl(r * 0.55, r * 0.55, 0.05, 14).rotateZ(Math.PI / 2), toon('#9aa0a8'), ox, 0, 0, 0.015));
    return g;
  }
  const { main, acc, b } = brandMats(item, ud);
  const style = b.style;
  const disc = (rad, mat, dx = 0) => g.add(mesh(cyl(rad, rad, 0.05, 18).rotateZ(Math.PI / 2), mat, ox + side * dx, 0, 0, 0.015));
  const spokes = (n, len, thick, mat, dx = 0.03) => {
    for (let i = 0; i < n; i++) {
      const s = mesh(box(0.04, len, thick), mat, ox + side * dx, 0, 0, 0);
      s.rotation.x = (i / n) * Math.PI * 2;
      g.add(s);
    }
  };
  if (style === 0) { disc(r * 0.68, toon('#1b1b1f')); spokes(5, r * 1.25, 0.09, main); disc(r * 0.14, acc, 0.05); }
  else if (style === 1) { disc(r * 0.7, acc); spokes(6, r * 1.3, 0.05, main); disc(r * 0.16, main, 0.05); }
  else if (style === 2) { disc(r * 0.7, main); disc(r * 0.45, acc, 0.02); spokes(3, r * 1.0, 0.07, main, 0.05); }
  else if (style === 3) { disc(r * 0.72, toon('#ffcc33')); spokes(8, r * 1.32, 0.04, main); disc(r * 0.18, toon('#ffcc33'), 0.05); }
  else {
    disc(r * 0.5, main); disc(r * 0.2, acc, 0.03);
    for (let i = 0; i < 10; i++) { // chunky treads
      const a = (i / 10) * Math.PI * 2;
      const t = mesh(box(w * 1.02, 0.08, 0.12), toon('#1a1a20'), 0, Math.cos(a) * tireR, Math.sin(a) * tireR, 0);
      t.rotation.x = a; g.add(t);
    }
  }
  return g;
}

function buildSpoiler(def, item, ud) {
  const g = new THREE.Group();
  const { main, acc, b, idx } = brandMats(item, ud);
  const s = 1 + idx * 0.06;
  const [x, y, z] = b.style === 4 ? def.roof : def.deck;
  g.position.set(x, y, z);
  if (b.style === 0) {
    g.add(mesh(box(0.08, 0.5 * s, 0.12), acc, -0.5, 0.25 * s, 0));
    g.add(mesh(box(0.08, 0.5 * s, 0.12), acc, 0.5, 0.25 * s, 0));
    const w = mesh(box(1.8 * s, 0.07, 0.5), main, 0, 0.52 * s, -0.05); w.rotation.x = -0.12; g.add(w);
    g.add(mesh(box(0.05, 0.28, 0.55), main, -0.9 * s, 0.52 * s, -0.05));
    g.add(mesh(box(0.05, 0.28, 0.55), main, 0.9 * s, 0.52 * s, -0.05));
  } else if (b.style === 1) {
    const d = mesh(shapedBox(1.6, 0.18 * s, 0.4, 1, 1.2, -0.08), main, 0, 0.09, -0.05); d.rotation.x = -0.2; g.add(d);
    g.add(mesh(box(1.62, 0.04, 0.06), acc, 0, 0.2 * s, -0.22, 0.015));
  } else if (b.style === 2) {
    g.add(mesh(box(0.1, 0.62 * s, 0.1), acc, -0.55, 0.31 * s, 0));
    g.add(mesh(box(0.1, 0.62 * s, 0.1), acc, 0.55, 0.31 * s, 0));
    g.add(mesh(box(1.7 * s, 0.06, 0.42), main, 0, 0.4 * s, -0.04));
    g.add(mesh(box(1.7 * s, 0.06, 0.42), main, 0, 0.66 * s, -0.08));
    g.add(mesh(box(0.06, 0.4, 0.5), acc, -0.85 * s, 0.53 * s, -0.06));
    g.add(mesh(box(0.06, 0.4, 0.5), acc, 0.85 * s, 0.53 * s, -0.06));
  } else if (b.style === 3) {
    const gold = toon('#ffcc33');
    for (const sx of [-0.45, 0.45]) {
      const st = mesh(box(0.07, 0.62 * s, 0.1), gold, sx, 0.31 * s, 0.05); st.rotation.x = 0.35; g.add(st);
    }
    const w = mesh(box(1.75 * s, 0.07, 0.5), main, 0, 0.62 * s, -0.12); w.rotation.x = -0.18; g.add(w);
    g.add(mesh(box(0.06, 0.32, 0.6), gold, -0.88 * s, 0.6 * s, -0.12));
    g.add(mesh(box(0.06, 0.32, 0.6), gold, 0.88 * s, 0.6 * s, -0.12));
  } else {
    const f = mesh(shapedBox(1.3 * s, 0.16, 0.5, 1, 0.7, -0.12), main, 0, 0.08, -0.4); f.rotation.x = -0.15; g.add(f);
    g.add(mesh(box(0.06, 0.35 * s, 0.5), acc, 0, 0.3 * s, -0.4));
  }
  return g;
}

function buildBumper(def, item, ud) {
  const g = new THREE.Group();
  g.position.set(0, 0.36, def.front);
  if (!item) { g.add(mesh(box(1.7, 0.2, 0.15), toon('#33333d'), 0, 0, 0, 0.02)); return g; }
  const { main, acc, b, idx } = brandMats(item, ud);
  const s = 1 + idx * 0.05;
  if (b.style === 0) {
    g.add(mesh(box(1.8, 0.24, 0.18), main, 0, 0.02, 0));
    g.add(mesh(box(2.0 * s, 0.05, 0.42 * s), acc, 0, -0.14, 0.15));
    g.add(mesh(box(0.05, 0.18, 0.4), main, -0.98 * s, -0.06, 0.12));
    g.add(mesh(box(0.05, 0.18, 0.4), main, 0.98 * s, -0.06, 0.12));
  } else if (b.style === 1) {
    g.add(mesh(box(1.8, 0.26, 0.2), main, 0, 0, 0));
    for (const sx of [-1, 1]) for (const dy of [0.08, -0.08]) {
      const c = mesh(box(0.35 * s, 0.04, 0.18), acc, sx * 0.88, dy, 0.02, 0.015); c.rotation.z = sx * 0.3; g.add(c);
    }
  } else if (b.style === 2) {
    const n = 6;
    for (let i = 0; i < n; i++) g.add(mesh(box(1.9 / n, 0.32 * s, 0.24), i % 2 ? acc : main, -0.95 + (i + 0.5) * (1.9 / n), 0, 0.04, 0.015));
  } else if (b.style === 3) {
    const bar = mesh(cyl(0.13 * s, 0.13 * s, 1.85, 14).rotateZ(Math.PI / 2), toon('#d9dde3'), 0, 0, 0.06); g.add(bar);
    g.add(mesh(box(1.2, 0.08, 0.06), toon('#ffcc33'), 0, 0.16, 0.12, 0.015));
    g.add(mesh(box(0.5, 0.18, 0.08), main, 0, -0.02, 0.16, 0.015));
  } else {
    const T = main;
    for (const sx of [-0.55, -0.2, 0.2, 0.55]) g.add(mesh(cyl(0.05, 0.05, 0.7 * s, 8), T, sx, 0.2, 0.25, 0.02));
    for (const y of [0.0, 0.5 * s]) g.add(mesh(cyl(0.06, 0.06, 1.4, 8).rotateZ(Math.PI / 2), T, 0, y, 0.25, 0.02));
    g.add(mesh(box(1.7, 0.2, 0.15), acc, 0, -0.05, 0.0, 0.02));
  }
  return g;
}

function buildTurbo(def, item, ud) {
  const g = new THREE.Group();
  const { main, acc, b, idx } = brandMats(item, ud);
  const s = 1 + idx * 0.07;
  g.position.set(...def.hood);
  if (b.style === 0) {
    g.add(mesh(shapedBox(0.6 * s, 0.22 * s, 1.0, 0.85, 0.7, -0.12), main, 0, 0.11 * s, 0));
    g.add(mesh(box(0.42 * s, 0.14 * s, 0.04), toon('#111'), 0, 0.12 * s, 0.38, 0));
  } else if (b.style === 1) {
    for (const sx of [-0.3, 0.3]) {
      g.add(mesh(cyl(0.11, 0.11, 0.4 * s, 12), main, sx, 0.2 * s, -0.1));
      g.add(mesh(cyl(0.13, 0.13, 0.08, 12), acc, sx, 0.42 * s, -0.1, 0.02));
    }
  } else if (b.style === 2) {
    g.add(mesh(box(0.7 * s, 0.25, 0.7), acc, 0, 0.12, 0));
    g.add(mesh(cyl(0.2 * s, 0.25 * s, 0.32, 14), main, 0, 0.4, 0));
    g.add(mesh(cyl(0.12, 0.12, 0.06, 10), toon('#ffffff', { emissive: new THREE.Color('#ffee66'), emissiveIntensity: 0.6 }), 0, 0.58, 0, 0.015));
  } else if (b.style === 3) {
    g.add(mesh(shapedBox(0.9 * s, 0.12, 0.9, 0.9, 0.8, -0.05), main, 0, 0.06, 0));
    g.add(mesh(box(0.7 * s, 0.07, 0.05), toon('#ffcc33'), 0, 0.12, 0.38, 0.015));
  } else {
    g.add(mesh(box(0.75 * s, 0.32 * s, 0.75), toon('#c9ccd2'), 0, 0.16 * s, 0));
    g.add(mesh(box(0.55 * s, 0.18, 0.4), main, 0, 0.4 * s, 0.05));
    for (const sx of [-0.15, 0.15]) g.add(mesh(cyl(0.09, 0.11, 0.3, 10), acc, sx, 0.62 * s, 0.05, 0.02));
  }
  return g;
}

function buildNitro(def, item, ud) {
  const g = new THREE.Group();
  const { main, acc, idx } = brandMats(item, ud);
  const n = 1 + Math.floor(idx / 2);
  g.position.set(def.deck[0], def.deck[1] + 0.12, def.deck[2] + 0.35);
  const spacing = 0.34;
  for (let i = 0; i < n; i++) {
    const x = (i - (n - 1) / 2) * spacing;
    const b = mesh(new THREE.CapsuleGeometry(0.13, 0.55, 4, 12).rotateX(Math.PI / 2), main, x, 0.05, 0);
    g.add(b);
    g.add(mesh(cyl(0.135, 0.135, 0.08, 12).rotateX(Math.PI / 2), acc, x, 0.05, 0.12, 0.012));
    g.add(mesh(cyl(0.04, 0.04, 0.1, 8).rotateX(Math.PI / 2), toon('#cccccc'), x, 0.05, 0.42, 0.012));
  }
  return g;
}

function buildExhaust(def, item, ud) {
  const g = new THREE.Group();
  const pts = [];
  const z = def.rear + 0.02;
  const y = def.exhaustY;
  const pipe = (x, py, pz, r, mat, len = 0.35, vertical = false) => {
    const geo = cyl(r, r, len, 12);
    if (!vertical) geo.rotateX(Math.PI / 2);
    g.add(mesh(geo, mat, x, py, pz, 0.015));
    pts.push(new THREE.Vector3(x, vertical ? py + len / 2 : py, vertical ? pz : pz - len / 2));
  };
  if (!item) {
    pipe(0.55, y, z, 0.06, toon('#8a8f98'));
  } else {
    const { main, acc, b } = brandMats(item, ud);
    if (b.style === 0) { for (const x of [-0.6, -0.42, 0.42, 0.6]) pipe(x, y, z, 0.065, main); }
    else if (b.style === 1) {
      for (const sx of [-1, 1]) {
        const p = mesh(cyl(0.07, 0.07, 0.9, 10).rotateX(Math.PI / 2), main, sx * 0.97, 0.32, -0.2, 0.015); g.add(p);
        g.add(mesh(cyl(0.085, 0.085, 0.08, 10).rotateX(Math.PI / 2), acc, sx * 0.97, 0.32, -0.66, 0.012));
        pts.push(new THREE.Vector3(sx * 0.97, 0.32, -0.7));
      }
    } else if (b.style === 2) {
      for (const x of [-0.45, 0.45]) {
        pipe(x, y, z, 0.09, main);
        g.add(mesh(cyl(0.1, 0.1, 0.06, 12).rotateX(Math.PI / 2), toon('#fff', { emissive: new THREE.Color('#66e0ff'), emissiveIntensity: 0.8 }), x, y, z - 0.18, 0.01));
      }
    } else if (b.style === 3) {
      for (const x of [-0.5, 0.5]) { pipe(x, y, z, 0.1, toon('#ffcc33')); g.add(mesh(cyl(0.06, 0.06, 0.05, 10).rotateX(Math.PI / 2), main, x, y, z - 0.19, 0)); }
    } else {
      for (const x of [-0.5, 0.5]) pipe(x, def.deck[1] + 0.35, def.deck[2] + 0.85, 0.09, main, 0.8, true);
      g.add(mesh(box(1.1, 0.06, 0.06), acc, 0, def.deck[1] + 0.5, def.deck[2] + 0.85, 0.012));
    }
  }
  ud.exhausts = pts;
  return g;
}

/**
 * Build a full car. `items` = map slotId -> item (or undefined).
 * Forward direction is +Z.
 */
export function buildCar(bodyId, paint, items = {}) {
  const def = BODIES[bodyId];
  const root = new THREE.Group();
  const chassis = new THREE.Group(); // tilts / bounces
  root.add(chassis);
  const ud = { glowMats: [], wheels: [], frontWheels: [], exhausts: [], chassis, def };
  def.build(chassis, paint);

  // lights
  const HL = toon('#fffbe0', { emissive: new THREE.Color('#fff3a0'), emissiveIntensity: 0.6 });
  const TL = toon('#ff2a3a', { emissive: new THREE.Color('#ff2a3a'), emissiveIntensity: 0.5 });
  for (const sx of [-0.55, 0.55]) {
    chassis.add(mesh(box(0.38, 0.14, 0.06), HL, sx, 0.66, def.front - 0.02, 0.015));
    chassis.add(mesh(box(0.38, 0.12, 0.06), TL, sx, 0.68, def.rear + 0.02, 0.015));
  }

  // wheels
  const wheelPos = [
    [-def.track, def.axleF, -1, true], [def.track, def.axleF, 1, true],
    [-def.track, def.axleR, -1, false], [def.track, def.axleR, 1, false],
  ];
  for (const [x, z, side, front] of wheelPos) {
    const pivot = new THREE.Group();
    pivot.position.set(x, def.wheelR, z);
    const w = buildWheel(def, side, items.wheels, ud);
    pivot.add(w);
    root.add(pivot);
    ud.wheels.push(w);
    if (front) ud.frontWheels.push(pivot);
  }

  if (items.spoiler) chassis.add(buildSpoiler(def, items.spoiler, ud));
  chassis.add(buildBumper(def, items.bumper, ud));
  if (items.turbo) chassis.add(buildTurbo(def, items.turbo, ud));
  if (items.nitro) chassis.add(buildNitro(def, items.nitro, ud));
  chassis.add(buildExhaust(def, items.exhaust, ud));

  // legendary underglow
  const legend = Object.values(items).find(it => it && it.rarity === 'legendary');
  if (legend) {
    const glow = new THREE.Mesh(
      new THREE.PlaneGeometry(2.4, 4.6).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: BRAND_BY_ID[legend.brand].color, transparent: true, opacity: 0.45, depthWrite: false, blending: THREE.AdditiveBlending, map: blobTexture() }),
    );
    glow.position.y = 0.03;
    root.add(glow);
    ud.underglow = glow;
  }

  // blob shadow
  const sh = new THREE.Mesh(
    new THREE.PlaneGeometry(2.6, 4.9).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.35, depthWrite: false, map: blobTexture() }),
  );
  sh.position.y = 0.02;
  root.add(sh);

  root.userData = ud;
  return root;
}

let _blob = null;
export function blobTexture() {
  if (_blob) return _blob;
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const x = c.getContext('2d');
  const gr = x.createRadialGradient(32, 32, 4, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = gr; x.fillRect(0, 0, 64, 64);
  _blob = new THREE.CanvasTexture(c);
  return _blob;
}

/** per-frame visual animation */
export function animateCar(car, dt, speed, steer, t) {
  const ud = car.userData;
  const spin = (speed * dt) / ud.def.wheelR;
  for (const w of ud.wheels) w.rotation.x += spin;
  for (const p of ud.frontWheels) p.rotation.y = -steer * 0.45;
  for (const g of ud.glowMats) g.m.emissiveIntensity = g.base * (0.7 + 0.5 * Math.sin(t * 4));
  if (ud.underglow) ud.underglow.material.opacity = 0.35 + 0.15 * Math.sin(t * 3);
}

export function disposeObject(obj) {
  obj.traverse(o => {
    if (o.geometry) o.geometry.dispose();
    if (o.material && o.material !== OUTLINE_MAT) {
      const ms = Array.isArray(o.material) ? o.material : [o.material];
      ms.forEach(m => m.dispose());
    }
  });
}
