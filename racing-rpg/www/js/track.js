// ============================================================
//  Procedural closed-loop tracks with semi-realistic scenery
// ============================================================
import * as THREE from '../vendor/three.min.js';
import { canvasTex, noise, skyTexture, skyEnv, paintMat } from './look.js';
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
  buildScene(scene, renderer) {
    const th = this.theme, id = this.themeId, night = id === 'neon';
    const group = new THREE.Group();
    scene.add(group);
    this.group = group;

    scene.background = skyTexture(th.sky[0], th.sky[1]);
    scene.fog = new THREE.Fog(th.fog, night ? 90 : 160, night ? 520 : 700);
    const sunset = id === 'desert';
    const sunDir = new THREE.Vector3(0.5, night ? 0.6 : sunset ? 0.32 : 0.75, 0.35).normalize();
    scene.environment = skyEnv(renderer, th.sky[0], th.sky[1], th.ground, sunDir, night ? 0.5 : 16);
    scene.environmentIntensity = night ? 0.6 : 0.85;

    const hemi = new THREE.HemisphereLight(night ? 0x8a8ad0 : 0xcfe2ff, night ? 0x202030 : 0x5a5040, night ? 1.5 : 1.0);
    group.add(hemi);
    const sun = new THREE.DirectionalLight(night ? 0xaab6ff : sunset ? 0xffc48a : 0xfff1dc, night ? 1.8 : sunset ? 3.4 : 3.0);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const sc = sun.shadow.camera;
    sc.left = -40; sc.right = 40; sc.top = 40; sc.bottom = -40; sc.near = 1; sc.far = 260;
    sun.shadow.bias = -0.0005;
    sun.shadow.normalBias = 0.03;
    group.add(sun, sun.target);
    this.sun = sun; this.sunDir = sunDir;

    // ground
    const gt = groundTexture(id);
    gt.repeat.set(220, 220);
    const ground = new THREE.Mesh(new THREE.CircleGeometry(1500, 64).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({ map: gt, roughness: id === 'snow' ? 0.7 : 0.95 }));
    ground.position.y = -0.05;
    ground.receiveShadow = true;
    group.add(ground);

    // road
    const half = ROAD_W / 2;
    const road = this.ribbon(-half, half, 0.02, roadTexture(night), 14,
      { roughness: night ? 0.22 : 0.85, metalness: night ? 0.15 : 0.0 });
    group.add(road);
    // curbs
    const curb = curbTexture();
    group.add(this.ribbon(half, half + 1.2, 0.05, curb, 4, { roughness: 0.6 }));
    group.add(this.ribbon(-half - 1.2, -half, 0.05, curb, 4, { roughness: 0.6 }));
    // gravel/dirt runoff strip
    const dirt = canvasTex(128, 128, (x, w, h) => noise(x, w, h, id === 'snow' ? '#d9dee6' : id === 'neon' ? '#24252c' : '#8a7a62',
      id === 'snow' ? ['#c9d0da', '#eef2f7'] : id === 'neon' ? ['#1d1e24', '#2d2e36'] : ['#7a6a52', '#9a8a72', '#6a5c48'], 3000, 2));
    group.add(this.ribbon(half + 1.2, half + 3.2, 0.03, dirt, 4, { roughness: 1 }));
    group.add(this.ribbon(-half - 3.2, -half - 1.2, 0.03, dirt, 4, { roughness: 1 }));

    this.buildBarriers(group, night);
    if (night) this.buildStreetLights(group);
    this.buildStartGate(group);
    this.buildGantries(group);
    this.buildBillboards(group);
    if (!night) this.buildCliffs(group);
    if (id === 'meadow' || id === 'snow') this.buildLake(group, id === 'snow');
    this.buildScenery(group);
    this.buildMountains(group);
    return group;
  }

  /** keep the shadow camera centered on the player */
  followSun(x, z) {
    if (!this.sun) return;
    this.sun.position.set(x + this.sunDir.x * 120, this.sunDir.y * 120, z + this.sunDir.z * 120);
    this.sun.target.position.set(x, 0, z);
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
    const nrm = new Float32Array(pos.length);
    for (let i = 1; i < nrm.length; i += 3) nrm[i] = 1;
    g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: tex, side: THREE.DoubleSide, ...matOpts }));
    m.receiveShadow = true;
    return m;
  }

  wall(lat, y0, y1, tex, matOpts = {}) {
    const N = this.N;
    const pos = new Float32Array((N + 1) * 2 * 3);
    const uv = new Float32Array((N + 1) * 2 * 2);
    const idx = [];
    for (let j = 0; j <= N; j++) {
      const i = j % N;
      const p = this.pts[i], n = this.nrm[i];
      const x = p.x + n.x * lat, z = p.z + n.z * lat;
      pos.set([x, y0, z, x, y1, z], j * 6);
      const u = (j * this.spacing) / 4;
      uv.set([u, 0, u, 1], j * 4);
      if (j < N) { const a = j * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: tex, side: THREE.DoubleSide, ...matOpts }));
    m.receiveShadow = true; m.castShadow = true;
    return m;
  }

  buildBarriers(group, night) {
    const lat = ROAD_W / 2 + OFFROAD;
    if (night) {
      // concrete jersey walls with LED strip
      const con = canvasTex(128, 64, (x, w, h) => noise(x, w, h, '#8d8f96', ['#7f8188', '#9a9ca3', '#85878e'], 1500, 2));
      for (const s of [-1, 1]) {
        group.add(this.wall(s * lat, 0, 1.0, con, { roughness: 0.9 }));
        group.add(this.wall(s * (lat - 0.02), 0.82, 0.88, null, { color: 0x40e8ff, emissive: 0x40e8ff, emissiveIntensity: 2 }));
      }
      return;
    }
    // galvanized guardrail + posts
    const rail = canvasTex(64, 64, (x, w, h) => {
      const g = x.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, '#9da3aa'); g.addColorStop(0.3, '#d6dade'); g.addColorStop(0.5, '#8a9097'); g.addColorStop(0.7, '#d0d4d8'); g.addColorStop(1, '#8d939a');
      x.fillStyle = g; x.fillRect(0, 0, w, h);
    });
    for (const s of [-1, 1]) group.add(this.wall(s * lat, 0.45, 0.8, rail, { roughness: 0.35, metalness: 0.8 }));
    // posts
    const step = Math.max(1, Math.round(4 / this.spacing));
    const count = Math.ceil(this.N / step) * 2;
    const posts = new THREE.InstancedMesh(new THREE.BoxGeometry(0.12, 0.8, 0.12), new THREE.MeshStandardMaterial({ color: 0x80858c, roughness: 0.5, metalness: 0.7 }), count);
    const d = new THREE.Object3D(); let k = 0;
    for (let i = 0; i < this.N; i += step) for (const s of [-1, 1]) {
      const p = this.pts[i], n = this.nrm[i];
      d.position.set(p.x + n.x * s * (lat + 0.12), 0.4, p.z + n.z * s * (lat + 0.12));
      d.updateMatrix(); posts.setMatrixAt(k++, d.matrix);
    }
    posts.count = k;
    posts.castShadow = true;
    group.add(posts);
  }

  buildStreetLights(group) {
    const step = Math.max(1, Math.round(28 / this.spacing));
    const lat = ROAD_W / 2 + OFFROAD - 0.6;
    const n = Math.ceil(this.N / step);
    const pole = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.09, 0.12, 8, 8).translate(0, 4, 0), new THREE.MeshStandardMaterial({ color: 0x3a3d44, roughness: 0.5, metalness: 0.7 }), n);
    const arm = new THREE.InstancedMesh(new THREE.BoxGeometry(0.12, 0.12, 2.2).translate(0, 8, 1.0), new THREE.MeshStandardMaterial({ color: 0x3a3d44, roughness: 0.5, metalness: 0.7 }), n);
    const lamp = new THREE.InstancedMesh(new THREE.BoxGeometry(0.5, 0.12, 0.9).translate(0, 7.9, 2.0), new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffe2b0, emissiveIntensity: 3 }), n);
    const pool = new THREE.InstancedMesh(new THREE.CircleGeometry(7, 24).rotateX(-Math.PI / 2).translate(0, 0.045, 5),
      new THREE.MeshBasicMaterial({ color: 0xffd9a0, transparent: true, opacity: 0.16, depthWrite: false, blending: THREE.AdditiveBlending }), n);
    const d = new THREE.Object3D(); let k = 0;
    for (let i = 0; i < this.N; i += step) {
      const s = (k % 2) ? 1 : -1;
      const p = this.pts[i], nr = this.nrm[i];
      d.position.set(p.x + nr.x * s * lat, 0, p.z + nr.z * s * lat);
      d.lookAt(p.x, 0, p.z);
      d.updateMatrix();
      for (const im of [pole, arm, lamp, pool]) im.setMatrixAt(k, d.matrix);
      k++;
    }
    for (const im of [pole, arm, lamp, pool]) { im.count = k; group.add(im); }
    pole.castShadow = true;
  }

  buildStartGate(group) {
    const p = this.pts[0], t = this.tan[0];
    const gate = new THREE.Group();
    gate.position.copy(p);
    gate.rotation.y = Math.atan2(t.x, t.z);
    const span = ROAD_W / 2 + 2;
    const steel = new THREE.MeshStandardMaterial({ color: 0x2a2d33, roughness: 0.4, metalness: 0.8 });
    for (const s of [-1, 1]) {
      const pil = new THREE.Mesh(new THREE.BoxGeometry(0.8, 8, 0.8), steel);
      pil.position.set(s * span, 4, 0); pil.castShadow = true; gate.add(pil);
    }
    const bannerTex = canvasTex(1024, 128, (x, w, h) => {
      x.fillStyle = '#111318'; x.fillRect(0, 0, w, h);
      for (let i = 0; i < 64; i++) for (let j = 0; j < 2; j++) { x.fillStyle = (i + j) % 2 ? '#ffffff' : '#111111'; x.fillRect(i * 16, j * 16, 16, 16); x.fillRect(i * 16, h - 32 + j * 16, 16, 16); }
      x.fillStyle = '#fff'; x.font = 'bold italic 54px Arial'; x.textAlign = 'center'; x.textBaseline = 'middle';
      x.fillText('GEAR SAGA  ·  START / FINISH', w / 2, h / 2 + 2);
    }, { repeat: false });
    const banner = new THREE.Mesh(new THREE.BoxGeometry(span * 2 + 0.8, 1.6, 0.35),
      [steel, steel, steel, steel, new THREE.MeshStandardMaterial({ map: bannerTex, roughness: 0.5 }), new THREE.MeshStandardMaterial({ map: bannerTex, roughness: 0.5 })]);
    banner.position.set(0, 7.6, 0); banner.castShadow = true; gate.add(banner);
    const lineTex = canvasTex(256, 32, (x) => { for (let i = 0; i < 16; i++) for (let j = 0; j < 2; j++) { x.fillStyle = (i + j) % 2 ? '#1a1a1a' : '#f0f0f0'; x.fillRect(i * 16, j * 16, 16, 16); } }, { repeat: false });
    const line = new THREE.Mesh(new THREE.PlaneGeometry(ROAD_W, 2).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: lineTex, roughness: 0.7 }));
    line.position.set(0, 0.035, 0); line.receiveShadow = true; gate.add(line);
    group.add(gate);
  }

  /** sponsor gantries spanning the road (checkpoint arches) */
  buildGantries(group) {
    const names = [['CHECKPOINT', '#d62828', '#fff'], ['HOSHI TUNING', '#0fb5c7', '#111'], ['BLITZKRAFT', '#ffcf1a', '#111'], ['PHANTOM LABS', '#3a1d6e', '#c9a2ff'], ['APEX CHAMPIONS', '#f5f2ea', '#b8862a']];
    const steel = new THREE.MeshStandardMaterial({ color: 0x9aa0a8, roughness: 0.35, metalness: 0.85 });
    const span = ROAD_W / 2 + 2.5;
    [0.22, 0.5, 0.76].forEach((f, k) => {
      const i = Math.floor(f * this.N);
      const p = this.pts[i], t = this.tan[i];
      const [name, bg, fg] = names[(k + this.N) % names.length];
      const tex = canvasTex(1024, 128, (x, w, h) => {
        x.fillStyle = bg; x.fillRect(0, 0, w, h);
        x.fillStyle = fg; x.font = 'bold italic 76px Arial'; x.textAlign = 'center'; x.textBaseline = 'middle';
        x.fillText(name, w / 2, h / 2 + 3);
        x.fillStyle = fg; x.globalAlpha = 0.6; x.fillRect(0, 6, w, 5); x.fillRect(0, h - 11, w, 5);
      }, { repeat: false });
      const g = new THREE.Group();
      g.position.copy(p); g.rotation.y = Math.atan2(t.x, t.z);
      // lattice towers
      for (const sx of [-1, 1]) {
        for (const dx of [-0.35, 0.35]) for (const dz of [-0.35, 0.35]) {
          const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 7.4, 6), steel); leg.position.set(sx * span + dx, 3.7, dz); leg.castShadow = true; g.add(leg);
        }
        for (let y = 0.8; y < 7.4; y += 1.1) { const r = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.05, 0.75), steel); r.position.set(sx * span, y, 0); g.add(r); }
      }
      const tm = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.5 });
      const banner = new THREE.Mesh(new THREE.BoxGeometry(span * 2 + 1, 1.5, 0.3), [steel, steel, steel, steel, tm, tm]);
      banner.position.set(0, 7.1, 0); banner.castShadow = true; g.add(banner);
      for (const y of [6.25, 7.95]) { const tr = new THREE.Mesh(new THREE.BoxGeometry(span * 2 + 1, 0.1, 0.7), steel); tr.position.set(0, y, 0); g.add(tr); }
      group.add(g);
    });
  }

  /** canyon walls: stacks of big rocks lining stretches of the circuit */
  buildCliffs(group) {
    const rnd = this.rnd, id = this.themeId;
    const pal = { meadow: ['#7d7468', '#8b8276', '#6c655b'], desert: ['#b5714a', '#c4855a', '#9c5e3e', '#d39a6a'], snow: ['#7c7f86', '#8d9097', '#6b6e75'] }[id];
    const geos = [];
    for (let v = 0; v < 3; v++) {
      const g = new THREE.IcosahedronGeometry(1, 2);
      const p = g.attributes.position;
      const seed = rnd() * 10;
      for (let k = 0; k < p.count; k++) {
        const x = p.getX(k), y = p.getY(k), z = p.getZ(k);
        // layered strata + lumps
        const n = 1 + 0.22 * Math.sin(x * 3.1 + seed) * Math.cos(z * 2.7 + seed) + 0.12 * Math.sin(y * 9 + seed);
        p.setXYZ(k, x * n, y * (0.95 + 0.08 * Math.sin(y * 14)), z * n);
      }
      g.computeVertexNormals();
      geos.push(g.toNonIndexed());
    }
    const lim = ROAD_W / 2 + OFFROAD;
    const spots = [];
    const stretches = id === 'desert' ? 4 : 3;
    for (let s = 0; s < stretches; s++) {
      const start = Math.floor(rnd() * this.N), len = Math.floor(this.N * (0.06 + rnd() * 0.06));
      const side = rnd() < 0.5 ? -1 : 1;
      for (let j = 0; j < len; j += 2) {
        const i = this.wrap(start + j);
        if (i < 12 || i > this.N - 12) continue; // keep the start straight open
        const p = this.pts[i], n = this.nrm[i];
        for (const sd of (rnd() < 0.35 ? [side, -side] : [side])) {
          const lat = lim + 3 + rnd() * 6;
          const h = 5 + rnd() * 11;
          if (this.distToRoad(p.x + n.x * sd * lat, p.z + n.z * sd * lat) < lim + 1.5) continue; // another part of the loop runs close
          spots.push({ x: p.x + n.x * sd * lat, z: p.z + n.z * sd * lat, sx: 3 + rnd() * 3, sy: h, sz: 3 + rnd() * 3, r: rnd() * 6, v: Math.floor(rnd() * 3) });
        }
      }
    }
    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92, flatShading: true });
    const dummy = new THREE.Object3D(), c = new THREE.Color();
    for (let v = 0; v < 3; v++) {
      const list = spots.filter(sp => sp.v === v);
      if (!list.length) continue;
      const im = new THREE.InstancedMesh(geos[v], mat, list.length);
      im.castShadow = true; im.receiveShadow = true;
      list.forEach((sp, i) => {
        dummy.position.set(sp.x, sp.sy * 0.55 - 0.5, sp.z); dummy.rotation.set(0, sp.r, 0); dummy.scale.set(sp.sx, sp.sy, sp.sz);
        dummy.updateMatrix(); im.setMatrixAt(i, dummy.matrix);
        im.setColorAt(i, c.set(pal[i % pal.length]));
      });
      group.add(im);
    }
  }

  /** a reflective lake in an open area away from the road */
  buildLake(group, frozen) {
    const rnd = this.rnd;
    for (let t = 0; t < 200; t++) {
      const x = (rnd() - 0.5) * 700, z = (rnd() - 0.5) * 600;
      if (this.distToRoad(x, z) < 70) continue;
      const shape = new THREE.Shape();
      const R = 38 + rnd() * 20;
      for (let k = 0; k <= 24; k++) { const a = (k / 24) * Math.PI * 2, r = R * (0.75 + 0.25 * Math.sin(a * 3 + rnd())); k ? shape.lineTo(Math.cos(a) * r * 1.4, Math.sin(a) * r) : shape.moveTo(Math.cos(a) * r * 1.4, Math.sin(a) * r); }
      const water = new THREE.Mesh(new THREE.ShapeGeometry(shape, 24).rotateX(-Math.PI / 2),
        new THREE.MeshPhysicalMaterial(frozen ? { color: 0xcfe3f2, roughness: 0.12, metalness: 0.1, clearcoat: 1 } : { color: 0x1d5b7a, roughness: 0.04, metalness: 0.2, clearcoat: 1, clearcoatRoughness: 0.02 }));
      water.position.set(x, 0.02, z); water.receiveShadow = true;
      group.add(water);
      return;
    }
  }

  buildBillboards(group) {
    const brands = [['VOLKAR', '#d62828', '#ffffff'], ['HOSHI TUNING', '#0fb5c7', '#111'], ['BLITZKRAFT', '#ffcf1a', '#111'], ['FORTUNA GARAGE', '#1a9e5c', '#ffd75e'], ['GRIZZLY WORKS', '#e0701e', '#1b1b1b']];
    const lat = ROAD_W / 2 + OFFROAD + 4;
    const steel = new THREE.MeshStandardMaterial({ color: 0x55595f, roughness: 0.5, metalness: 0.7 });
    for (let k = 0; k < 8; k++) {
      const i = Math.floor(((k + 0.5) / 8) * this.N);
      const [name, bg, fg] = brands[k % brands.length];
      const tex = canvasTex(512, 160, (x, w, h) => {
        x.fillStyle = bg; x.fillRect(0, 0, w, h);
        x.fillStyle = fg; x.font = 'bold italic 64px Arial'; x.textAlign = 'center'; x.textBaseline = 'middle';
        x.fillText(name, w / 2, h / 2 - 8);
        x.font = '24px Arial'; x.fillText('performance parts', w / 2, h - 26);
      }, { repeat: false });
      const side = k % 2 ? 1 : -1;
      const p = this.pts[i], n = this.nrm[i];
      const bb = new THREE.Group();
      bb.position.set(p.x + n.x * side * lat, 0, p.z + n.z * side * lat);
      bb.lookAt(p.x, 0, p.z);
      const face = new THREE.Mesh(new THREE.BoxGeometry(9, 2.8, 0.2), [steel, steel, steel, steel, new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6 }), steel]);
      face.position.y = 3.6; face.castShadow = true; bb.add(face);
      for (const sx of [-3, 3]) { const leg = new THREE.Mesh(new THREE.BoxGeometry(0.2, 2.4, 0.2), steel); leg.position.set(sx, 1.2, -0.05); leg.castShadow = true; bb.add(leg); }
      group.add(bb);
    }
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
    const rnd = this.rnd, id = this.themeId;
    const spots = [];
    let tries = 0;
    const minD = ROAD_W / 2 + OFFROAD + (id === 'neon' ? 16 : 4);
    while (spots.length < 320 && tries < 4000) {
      tries++;
      const x = (rnd() - 0.5) * 950, z = (rnd() - 0.5) * 800;
      const d = this.distToRoad(x, z);
      if (d < minD || d > 160) continue;
      spots.push({ x, z, s: 0.75 + rnd() * 0.7, r: rnd() * Math.PI * 2, h: rnd() });
    }
    const std = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.85, flatShading: true, ...o });
    const L = (x, y, z, sx = 1, sy = 1, sz = 1) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion(), new THREE.Vector3(sx, sy, sz));
    const parts = []; // { geo, mat, local, tint? }
    if (id === 'meadow') {
      parts.push({ geo: new THREE.CylinderGeometry(0.22, 0.36, 3.2, 7), mat: std('#5a4232'), local: L(0, 1.6, 0) });
      const leaf = new THREE.IcosahedronGeometry(1.7, 1);
      parts.push({ geo: leaf, mat: std('#ffffff'), local: L(0, 4.2, 0, 1.3, 1.1, 1.3), tint: ['#3d6b2a', '#4a7a30', '#2f5a24', '#56843a'] });
      parts.push({ geo: leaf, mat: std('#ffffff'), local: L(0.9, 3.6, 0.4, 0.9, 0.8, 0.9), tint: ['#355f25', '#46762e', '#3a6a28'] });
      parts.push({ geo: leaf, mat: std('#ffffff'), local: L(-0.7, 5.2, -0.3, 0.9, 0.85, 0.9), tint: ['#4a7c31', '#3e6c2a', '#5a8a3c'] });
    } else if (id === 'desert') {
      const arm = new THREE.CapsuleGeometry(0.32, 1.4, 4, 10);
      parts.push({ geo: new THREE.CapsuleGeometry(0.5, 4.2, 4, 12), mat: std('#4a7a3a', { flatShading: false }), local: L(0, 2.6, 0) });
      parts.push({ geo: arm, mat: std('#4a7a3a', { flatShading: false }), local: L(0.85, 3.0, 0) });
      parts.push({ geo: arm, mat: std('#4a7a3a', { flatShading: false }), local: L(-0.85, 3.6, 0, 1, 0.8, 1) });
      parts.push({ geo: new THREE.DodecahedronGeometry(1.3, 0), mat: std('#ffffff'), local: L(3, 0.4, 2, 1.4, 0.7, 1.1), tint: ['#a8784e', '#b9895a', '#8e6644'] });
    } else if (id === 'snow') {
      parts.push({ geo: new THREE.CylinderGeometry(0.2, 0.3, 1.6, 6), mat: std('#4a3a30'), local: L(0, 0.8, 0) });
      parts.push({ geo: new THREE.ConeGeometry(2.3, 3.4, 9), mat: std('#ffffff'), local: L(0, 2.8, 0), tint: ['#1f4a38', '#24533f', '#1a4232'] });
      parts.push({ geo: new THREE.ConeGeometry(1.8, 2.9, 9), mat: std('#ffffff'), local: L(0, 4.4, 0), tint: ['#24533f', '#1f4a38'] });
      parts.push({ geo: new THREE.ConeGeometry(1.15, 2.2, 9), mat: std('#ffffff'), local: L(0, 5.9, 0), tint: ['#2a5a46', '#24533f'] });
      parts.push({ geo: new THREE.ConeGeometry(0.75, 1.1, 9), mat: std('#f2f6fb'), local: L(0, 6.9, 0) });
    } else {
      const win = canvasTex(128, 256, (x, w, h) => {
        x.fillStyle = '#000'; x.fillRect(0, 0, w, h);
        for (let j = 0; j < 32; j++) for (let i = 0; i < 8; i++) {
          if (Math.random() < 0.45) { x.fillStyle = ['#ffd9a0', '#9fd8ff', '#ffffff', '#ff9ae0'][Math.floor(Math.random() * 4)]; x.globalAlpha = 0.5 + Math.random() * 0.5; x.fillRect(i * 16 + 3, j * 8 + 2, 10, 4); }
        }
        x.globalAlpha = 1;
      });
      parts.push({ geo: new THREE.BoxGeometry(6, 1, 6).translate(0, 0.5, 0), mat: new THREE.MeshStandardMaterial({ color: 0x1c1e26, roughness: 0.4, metalness: 0.6, emissive: 0xffffff, emissiveMap: win, emissiveIntensity: 0.55 }), local: L(0, 0, 0), tall: true });
    }
    const dummy = new THREE.Object3D();
    const c = new THREE.Color();
    for (const part of parts) {
      const im = new THREE.InstancedMesh(part.geo, part.mat, spots.length);
      im.castShadow = true; im.receiveShadow = true;
      spots.forEach((sp, i) => {
        dummy.position.set(sp.x, 0, sp.z);
        dummy.rotation.set(0, sp.r, 0);
        if (part.tall) dummy.scale.set(sp.s, 8 + sp.h * 40, sp.s);
        else dummy.scale.setScalar(sp.s);
        dummy.updateMatrix();
        im.setMatrixAt(i, dummy.matrix.clone().multiply(part.local));
        if (part.tint) im.setColorAt(i, c.set(part.tint[i % part.tint.length]));
      });
      group.add(im);
    }
  }

  buildMountains(group) {
    const rnd = this.rnd;
    const colors = { meadow: ['#5d7553', '#6b7f5c'], desert: ['#b3784e', '#9e6a46'], snow: ['#8a97ab', '#7b889c'], neon: ['#1a1b2a', '#151624'] }[this.themeId];
    for (let i = 0; i < 30; i++) {
      const a = (i / 30) * Math.PI * 2 + rnd() * 0.1;
      const r = 820 + rnd() * 220;
      const h = 90 + rnd() * 170;
      const geo = new THREE.ConeGeometry(120 + rnd() * 90, h, 9, 4);
      const p = geo.attributes.position;
      for (let k = 0; k < p.count; k++) {
        if (p.getY(k) > -h / 2 + 1 && p.getY(k) < h / 2 - 1) { p.setX(k, p.getX(k) * (0.85 + rnd() * 0.3)); p.setZ(k, p.getZ(k) * (0.85 + rnd() * 0.3)); }
      }
      geo.computeVertexNormals();
      const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: colors[i % 2], roughness: 1, flatShading: true }));
      m.position.set(Math.cos(a) * r, h / 2 - 5, Math.sin(a) * r);
      m.rotation.y = rnd() * 3;
      group.add(m);
      if (this.themeId === 'snow' || (this.themeId === 'meadow' && h > 200)) {
        const cap = new THREE.Mesh(new THREE.ConeGeometry((geo.parameters.radius) * 0.32, h * 0.32, 9), new THREE.MeshStandardMaterial({ color: 0xf4f7fb, roughness: 0.8, flatShading: true }));
        cap.position.set(m.position.x, h - 5 - h * 0.16 + 0.5, m.position.z);
        group.add(cap);
      }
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

// ---------- textures ----------
function roadTexture(night) {
  return canvasTex(256, 512, (x, w, h) => {
    noise(x, w, h, night ? '#3a3c45' : '#4a4c52', night ? ['#34363f', '#42444d', '#2f3139'] : ['#45474d', '#52545a', '#3e4046', '#5a5c62', '#404247'], 30000, 2);
    // tire wear darker lanes
    x.fillStyle = 'rgba(0,0,0,0.08)'; x.fillRect(w * 0.18, 0, w * 0.16, h); x.fillRect(w * 0.66, 0, w * 0.16, h);
    // cracks
    x.strokeStyle = 'rgba(20,20,22,0.5)'; x.lineWidth = 1;
    for (let i = 0; i < 8; i++) { x.beginPath(); let px = Math.random() * w, py = Math.random() * h; x.moveTo(px, py); for (let k = 0; k < 6; k++) { px += (Math.random() - 0.5) * 30; py += Math.random() * 20; x.lineTo(px, py); } x.stroke(); }
    // edge lines + dashed center
    x.fillStyle = '#e8e8e2';
    x.fillRect(8, 0, 7, h); x.fillRect(w - 15, 0, 7, h);
    x.fillRect(w / 2 - 3, 0, 6, h * 0.45);
  });
}
function curbTexture() {
  return canvasTex(16, 64, (x, w, h) => {
    x.fillStyle = '#c8222c'; x.fillRect(0, 0, w, h / 2);
    x.fillStyle = '#ececec'; x.fillRect(0, h / 2, w, h / 2);
  });
}
function groundTexture(id) {
  const cfg = {
    meadow: ['#4d7a2e', ['#45702a', '#56873a', '#3f6626', '#5e8f3e', '#4a7430']],
    desert: ['#c9a46c', ['#bf9a62', '#d4b07a', '#b58f5a', '#dcbb86']],
    snow: ['#e6ebf2', ['#dfe5ee', '#f2f5f9', '#d6dde8', '#eaf0f6']],
    neon: ['#16171d', ['#1b1c23', '#121318', '#1f2028']],
  }[id];
  return canvasTex(256, 256, (x, w, h) => noise(x, w, h, cfg[0], cfg[1], 22000, 3));
}
export { skyTexture };
