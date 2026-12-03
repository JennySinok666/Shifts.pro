// ============================================================
//  Procedural closed-loop tracks with toon scenery
// ============================================================
import * as THREE from '../vendor/three.min.js';
import { toon, outline, getGradient } from './carModel.js';
import { THEMES } from './data.js';

export const ROAD_W = 16;            // road width (m)
export const OFFROAD = 6;            // grass margin before the barrier

export function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class Track {
  constructor(seed, themeId) {
    this.theme = THEMES[themeId];
    this.themeId = themeId;
    const rnd = mulberry32(seed * 7919 + 13);
    this.rnd = rnd;
    const n = 9 + (seed % 5);
    const R = 230;
    const ctrl = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + (rnd() - 0.5) * (Math.PI / n) * 0.8;
      const r = R * (0.55 + rnd() * 0.45);
      ctrl.push(new THREE.Vector3(Math.cos(a) * r * 1.25, 0, Math.sin(a) * r));
    }
    this.curve = new THREE.CatmullRomCurve3(ctrl, true, 'centripetal');
    this.length = this.curve.getLength();
    const N = Math.round(this.length / 2);
    this.N = N;
    this.spacing = this.length / N;
    this.pts = []; this.tan = []; this.nrm = []; this.cum = [];
    for (let i = 0; i < N; i++) {
      const u = i / N;
      const p = this.curve.getPointAt(u);
      const t = this.curve.getTangentAt(u).setY(0).normalize();
      this.pts.push(p);
      this.tan.push(t);
      this.nrm.push(new THREE.Vector3(-t.z, 0, t.x)); // lateral (one consistent side)
      this.cum.push(u * this.length);
    }
    // curvature (turn angle over the next ~30 m)
    const k = Math.round(30 / this.spacing);
    this.curv = this.tan.map((t, i) => {
      const t2 = this.tan[(i + k) % N];
      return Math.acos(THREE.MathUtils.clamp(t.dot(t2), -1, 1));
    });
  }

  wrap(i) { return ((i % this.N) + this.N) % this.N; }

  /** project world (x,z) onto the track. hint = previous index for local search */
  project(x, z, hint) {
    let best = -1, bd = Infinity;
    const scan = (i) => {
      const p = this.pts[i];
      const d = (p.x - x) ** 2 + (p.z - z) ** 2;
      if (d < bd) { bd = d; best = i; }
    };
    if (hint === undefined || hint < 0) for (let i = 0; i < this.N; i++) scan(i);
    else for (let o = -25; o <= 25; o++) scan(this.wrap(hint + o));
    const p = this.pts[best], t = this.tan[best], nr = this.nrm[best];
    const dx = x - p.x, dz = z - p.z;
    const along = (this.cum[best] + dx * t.x + dz * t.z + this.length) % this.length;
    return { idx: best, lateral: dx * nr.x + dz * nr.z, along };
  }

  pointAt(idx, lateral = 0) {
    const i = this.wrap(Math.round(idx));
    const p = this.pts[i], n = this.nrm[i];
    return new THREE.Vector3(p.x + n.x * lateral, 0, p.z + n.z * lateral);
  }

  // ---------- visuals ----------
  buildScene(scene) {
    const th = this.theme;
    const group = new THREE.Group();
    scene.add(group);
    this.group = group;

    scene.background = skyTexture(th.sky[0], th.sky[1]);
    scene.fog = new THREE.Fog(th.fog, 120, 520);

    const hemi = new THREE.HemisphereLight(0xffffff, 0x667788, this.themeId === 'neon' ? 0.9 : 1.3);
    group.add(hemi);
    const sun = new THREE.DirectionalLight(0xffffff, this.themeId === 'neon' ? 1.0 : 1.8);
    sun.position.set(80, 140, 60);
    group.add(sun);

    // ground
    const ground = new THREE.Mesh(new THREE.CircleGeometry(1400, 48).rotateX(-Math.PI / 2), toon(th.ground));
    ground.position.y = -0.05;
    group.add(ground);

    // road
    const half = ROAD_W / 2;
    group.add(this.ribbon(-half, half, 0.02, roadTexture(th.road, this.themeId === 'neon'), 10, toonOpts()));
    // curbs
    const curb = curbTexture(this.themeId === 'neon');
    const curbMat = this.themeId === 'neon' ? { emissive: new THREE.Color('#ff3ad8'), emissiveIntensity: 0.5 } : {};
    group.add(this.ribbon(half, half + 1.3, 0.05, curb, 4, curbMat));
    group.add(this.ribbon(-half - 1.3, -half, 0.05, curb, 4, curbMat));
    // barriers
    const bar = barrierTexture(this.themeId);
    group.add(this.wall(half + OFFROAD, 1.0, bar));
    group.add(this.wall(-half - OFFROAD, 1.0, bar));

    this.buildStartGate(group);
    this.buildScenery(group);
    this.buildMountains(group);
    return group;
  }

  ribbon(l0, l1, y, tex, vRepeatLen, matOpts = {}) {
    const N = this.N;
    const pos = new Float32Array((N + 1) * 2 * 3);
    const uv = new Float32Array((N + 1) * 2 * 2);
    const idx = [];
    for (let j = 0; j <= N; j++) {
      const i = j % N;
      const p = this.pts[i], n = this.nrm[i];
      pos.set([p.x + n.x * l0, y, p.z + n.z * l0, p.x + n.x * l1, y, p.z + n.z * l1], j * 6);
      const v = (j * this.spacing) / vRepeatLen;
      uv.set([0, v, 1, v], j * 4);
      if (j < N) { const a = j * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    // make sure normals point up regardless of winding
    const nr = g.attributes.normal;
    for (let i = 0; i < nr.count; i++) nr.setXYZ(i, 0, 1, 0);
    const m = toon('#ffffff', { map: tex, side: THREE.DoubleSide, ...matOpts });
    return new THREE.Mesh(g, m);
  }

  wall(lat, h, tex) {
    const N = this.N;
    const pos = new Float32Array((N + 1) * 2 * 3);
    const uv = new Float32Array((N + 1) * 2 * 2);
    const idx = [];
    for (let j = 0; j <= N; j++) {
      const i = j % N;
      const p = this.pts[i], n = this.nrm[i];
      const x = p.x + n.x * lat, z = p.z + n.z * lat;
      pos.set([x, 0, z, x, h, z], j * 6);
      const u = (j * this.spacing) / 4;
      uv.set([u, 0, u, 1], j * 4);
      if (j < N) { const a = j * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    return new THREE.Mesh(g, toon('#ffffff', { map: tex, side: THREE.DoubleSide }));
  }

  buildStartGate(group) {
    const p = this.pts[0], n = this.nrm[0], t = this.tan[0];
    const gate = new THREE.Group();
    gate.position.copy(p);
    gate.rotation.y = Math.atan2(t.x, t.z);
    const span = ROAD_W / 2 + 2;
    const P = toon('#ff4d6d');
    for (const s of [-1, 1]) {
      const pil = new THREE.Mesh(new THREE.BoxGeometry(1, 8, 1), P);
      pil.position.set(s * span, 4, 0); outline(pil, 0.08); gate.add(pil);
    }
    const banner = new THREE.Mesh(new THREE.BoxGeometry(span * 2 + 1, 1.8, 0.4), toon('#ffffff', { map: checkerTexture(16, 2) }));
    banner.position.set(0, 8, 0); outline(banner, 0.08); gate.add(banner);
    // checker line on the road
    const line = new THREE.Mesh(new THREE.PlaneGeometry(ROAD_W, 2).rotateX(-Math.PI / 2), toon('#ffffff', { map: checkerTexture(8, 1) }));
    line.position.set(0, 0.04, 0); gate.add(line);
    group.add(gate);
  }

  distToRoad(x, z) {
    let bd = Infinity;
    for (let i = 0; i < this.N; i += 3) {
      const p = this.pts[i];
      const d = (p.x - x) ** 2 + (p.z - z) ** 2;
      if (d < bd) bd = d;
    }
    return Math.sqrt(bd);
  }

  buildScenery(group) {
    const rnd = this.rnd;
    const spots = [];
    let tries = 0;
    while (spots.length < 260 && tries < 3000) {
      tries++;
      const x = (rnd() - 0.5) * 900, z = (rnd() - 0.5) * 760;
      const d = this.distToRoad(x, z);
      if (d < ROAD_W / 2 + OFFROAD + (this.themeId === 'neon' ? 16 : 3) || d > 140) continue;
      spots.push([x, z, 0.7 + rnd() * 0.8, rnd() * Math.PI * 2]);
    }
    const th = this.themeId;
    const parts = []; // [geometry, color, yOffset(scale), emissive]
    if (th === 'meadow') {
      parts.push([new THREE.CylinderGeometry(0.35, 0.5, 3, 7), '#8a5a3c', 1.5]);
      parts.push([new THREE.IcosahedronGeometry(2.4, 0), '#3fb54f', 4.3]);
    } else if (th === 'desert') {
      parts.push([new THREE.CapsuleGeometry(0.6, 3.6, 3, 8), '#3d9a4a', 2.4]);
      parts.push([new THREE.DodecahedronGeometry(1.4, 0), '#c98a55', 0.4]);
    } else if (th === 'snow') {
      parts.push([new THREE.CylinderGeometry(0.3, 0.4, 2, 6), '#6b4a3a', 1]);
      parts.push([new THREE.ConeGeometry(2.4, 4.2, 7), '#2f7d5b', 3.6]);
      parts.push([new THREE.ConeGeometry(1.4, 2.4, 7), '#f4f8ff', 5.6]);
    } else {
      parts.push([new THREE.BoxGeometry(6, 1, 6).translate(0, 0.5, 0), '#2a2050', 0, null, true]);
      parts.push([new THREE.BoxGeometry(6.2, 0.4, 6.2), '#ff3ad8', 0, '#ff3ad8']);
    }
    const dummy = new THREE.Object3D();
    for (const [geo, color, y, emi, scaleY] of parts) {
      const mat = toon(color, emi ? { emissive: new THREE.Color(emi), emissiveIntensity: 0.9 } : {});
      const im = new THREE.InstancedMesh(geo, mat, spots.length);
      const om = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ color: 0x15131f, side: THREE.BackSide }), spots.length);
      spots.forEach(([x, z, s, r], i) => {
        if (th === 'neon') {
          const h = 6 + ((x * 13 + z * 7) % 30 + 30) % 30;
          if (scaleY) { dummy.position.set(x, 0, z); dummy.scale.set(s, h, s); }
          else { dummy.position.set(x, h * 1 + 0.2, z); dummy.scale.set(s, 1, s); }
        } else {
          dummy.position.set(x, y * s, z); dummy.scale.setScalar(s);
        }
        dummy.rotation.set(0, r, 0);
        dummy.updateMatrix();
        im.setMatrixAt(i, dummy.matrix);
        if (th === 'neon') dummy.scale.set(dummy.scale.x * 1.05, dummy.scale.y, dummy.scale.z * 1.05);
        else dummy.scale.multiplyScalar(1.07);
        dummy.updateMatrix();
        om.setMatrixAt(i, dummy.matrix);
      });
      group.add(im, om);
    }
  }

  buildMountains(group) {
    const rnd = this.rnd;
    const colors = { meadow: ['#5f9e7a', '#4f8a6a'], desert: ['#d0875a', '#b9734a'], snow: ['#b9c7e6', '#a3b3d6'], neon: ['#3a2370', '#2a1a55'] }[this.themeId];
    for (let i = 0; i < 26; i++) {
      const a = (i / 26) * Math.PI * 2;
      const r = 700 + rnd() * 200;
      const h = 80 + rnd() * 140;
      const m = new THREE.Mesh(new THREE.ConeGeometry(90 + rnd() * 70, h, 5), toon(colors[i % 2], { fog: false }));
      m.position.set(Math.cos(a) * r, h / 2 - 5, Math.sin(a) * r);
      m.rotation.y = rnd() * 3;
      group.add(m);
    }
  }

  /** Minimap path in normalized coords */
  minimapPath(size, pad = 8) {
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const p of this.pts) { minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); minZ = Math.min(minZ, p.z); maxZ = Math.max(maxZ, p.z); }
    const sc = (size - pad * 2) / Math.max(maxX - minX, maxZ - minZ);
    const ox = (size - (maxX - minX) * sc) / 2, oz = (size - (maxZ - minZ) * sc) / 2;
    this.mm = (x, z) => [ox + (x - minX) * sc, oz + (z - minZ) * sc];
    return this.pts.filter((_, i) => i % 3 === 0).map(p => this.mm(p.x, p.z));
  }
}

function toonOpts() { return {}; }

// ---------- canvas textures ----------
function canvasTex(w, h, draw, repeat = true) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; }
  t.anisotropy = 4;
  return t;
}
export function skyTexture(top, bottom) {
  return canvasTex(4, 256, (x, w, h) => {
    const g = x.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, top); g.addColorStop(1, bottom);
    x.fillStyle = g; x.fillRect(0, 0, w, h);
  }, false);
}
function roadTexture(color, neon) {
  return canvasTex(128, 128, (x, w, h) => {
    x.fillStyle = color; x.fillRect(0, 0, w, h);
    // speckles
    for (let i = 0; i < 120; i++) { x.fillStyle = `rgba(255,255,255,${Math.random() * 0.05})`; x.fillRect(Math.random() * w, Math.random() * h, 2, 2); }
    x.fillStyle = neon ? '#40f0ff' : '#ffffff';
    x.fillRect(4, 0, 4, h); x.fillRect(w - 8, 0, 4, h);
    x.fillStyle = neon ? '#ff3ad8' : '#ffd84a';
    x.fillRect(w / 2 - 2, 0, 4, h * 0.55);
  });
}
function curbTexture(neon) {
  return canvasTex(16, 64, (x, w, h) => {
    x.fillStyle = neon ? '#ff3ad8' : '#ff3b3b'; x.fillRect(0, 0, w, h / 2);
    x.fillStyle = neon ? '#2a1a55' : '#ffffff'; x.fillRect(0, h / 2, w, h / 2);
  });
}
function barrierTexture(theme) {
  const a = { meadow: '#ffffff', desert: '#ffcc66', snow: '#3d7bff', neon: '#40f0ff' }[theme];
  const b = { meadow: '#ff4d6d', desert: '#8a5a3c', snow: '#ffffff', neon: '#120a2e' }[theme];
  return canvasTex(64, 16, (x, w, h) => {
    x.fillStyle = a; x.fillRect(0, 0, w, h);
    x.fillStyle = b; x.fillRect(0, 0, w / 2, h);
  });
}
function checkerTexture(nx, ny) {
  return canvasTex(nx * 16, ny * 16, (x) => {
    for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) {
      x.fillStyle = (i + j) % 2 ? '#111111' : '#ffffff'; x.fillRect(i * 16, j * 16, 16, 16);
    }
  }, false);
}
export { getGradient };
