// ============================================================
//  Procedural closed-loop tracks with semi-realistic scenery
// ============================================================
import * as THREE from '../vendor/three.min.js';
import { canvasTex, noise, skyTexture, skyDome, skyDomeEnv, paintMat, blobTexture } from './look.js';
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
  constructor(seed, themeId, layout = {}) {
    this.theme = THEMES[themeId];
    this.themeId = themeId;
    const rnd = mulberry32(seed * 7919 + 13);
    this.rnd = rnd;
    // try layouts until one does not cross or touch itself
    let ctrl = null;
    for (let attempt = 0; attempt < 24 && !ctrl; attempt++) {
      const pts = layoutPoints(layout, rnd, attempt);
      if (trackIsClear(pts)) ctrl = pts;
    }
    if (!ctrl) ctrl = layoutPoints({ style: 'flow', size: 260, n: 10, wobble: 0.2 }, rnd, 0);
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

    scene.background = new THREE.Color(th.fog);
    scene.fog = new THREE.Fog(th.fog, night ? 90 : 160, night ? 520 : 700);
    const sunset = id === 'desert';
    const sunDir = new THREE.Vector3(0.5, night ? 0.6 : sunset ? 0.16 : 0.62, 0.35).normalize();
    const skyOpt = {
      top: th.sky[0], horizon: th.fog, ground: th.ground, sunDir,
      sunCol: night ? '#9fb0ff' : sunset ? '#ffb070' : '#fff3df',
      sunSize: night ? 0.0006 : sunset ? 0.0022 : 0.0012,
      clouds: night ? 0.15 : sunset ? 0.55 : id === 'snow' ? 0.85 : 0.5,
      cloudCol: night ? '#1a1c30' : sunset ? '#ffc49a' : id === 'snow' ? '#e8edf4' : '#ffffff',
      stars: night ? 1 : 0, envSun: night ? 0.1 : sunset ? 0.35 : 0.6,
    };
    this.skyDome = skyDome(skyOpt);
    group.add(this.skyDome);
    scene.environment = skyDomeEnv(renderer, skyOpt);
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
    const am = asphaltMaps(night);
    const road = this.ribbon(-half, half, 0.02, am.map, 14,
      { normalMap: am.normalMap, normalScale: new THREE.Vector2(0.7, 0.7), roughnessMap: am.roughnessMap,
        roughness: night ? 0.45 : 1.0, metalness: night ? 0.15 : 0.0 });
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
    this.buildGrandstands(group);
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
    if (this.skyDome) this.skyDome.material.uniforms.time.value = performance.now() / 1000;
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
    // make every triangle face up (track direction decides the winding); a back-facing
    // DoubleSide ribbon gets its normal flipped downward and renders almost black
    const ax = pos[0], az = pos[2], bx = pos[6], bz = pos[8], cx = pos[3], cz = pos[5];
    const upY = (bz - az) * (cx - ax) - (bx - ax) * (cz - az);
    if (upY < 0) for (let k = 0; k < idx.length; k += 3) { const t = idx[k + 1]; idx[k + 1] = idx[k + 2]; idx[k + 2] = t; }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setIndex(idx);
    const nrm = new Float32Array(pos.length);
    for (let i = 1; i < nrm.length; i += 3) nrm[i] = 1;
    g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: tex, ...matOpts }));
    m.receiveShadow = true;
    return m;
  }

  /** vertical strip along the track at lateral offset `lat`; range = { from, count } (indices, wraps) */
  wall(lat, y0, y1, tex, matOpts = {}, range = null, uLen = 4) {
    const N = range ? range.count : this.N, start = range ? range.from : 0;
    const pos = new Float32Array((N + 1) * 2 * 3);
    const uv = new Float32Array((N + 1) * 2 * 2);
    const idx = [];
    for (let j = 0; j <= N; j++) {
      const i = this.wrap(start + j);
      const p = this.pts[i], n = this.nrm[i];
      const x = p.x + n.x * lat, z = p.z + n.z * lat;
      pos.set([x, y0, z, x, y1, z], j * 6);
      const u = (j * this.spacing) / uLen;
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
    // main straight (around the start line) gets concrete sponsor walls instead
    const half = Math.round(70 / this.spacing);
    const straight = { from: this.wrap(-half), count: half * 2 };
    const rest = { from: half, count: this.N - half * 2 };
    this.straight = straight;
    for (const s of [-1, 1]) group.add(this.wall(s * lat, 0.45, 0.8, rail, { roughness: 0.35, metalness: 0.8 }, rest));
    this.buildSponsorWalls(group, lat, straight);
    // posts
    const step = Math.max(1, Math.round(4 / this.spacing));
    const count = Math.ceil(this.N / step) * 2;
    const posts = new THREE.InstancedMesh(new THREE.BoxGeometry(0.12, 0.8, 0.12), new THREE.MeshStandardMaterial({ color: 0x80858c, roughness: 0.5, metalness: 0.7 }), count);
    const d = new THREE.Object3D(); let k = 0;
    for (let i = rest.from; i < rest.from + rest.count; i += step) for (const s of [-1, 1]) {
      const p = this.pts[this.wrap(i)], n = this.nrm[this.wrap(i)];
      d.position.set(p.x + n.x * s * (lat + 0.12), 0.4, p.z + n.z * s * (lat + 0.12));
      d.updateMatrix(); posts.setMatrixAt(k++, d.matrix);
    }
    posts.count = k;
    posts.castShadow = true;
    group.add(posts);
  }

  /** concrete wall painted with sponsor panels + chain-link catch fence on poles */
  buildSponsorWalls(group, lat, range) {
    const brands = [['VOLKAR', '#d62828', '#fff'], ['HOSHI', '#0fb5c7', '#fff'], ['BLITZKRAFT', '#ffcf1a', '#111'], ['FORTUNA', '#1a9e5c', '#ffd75e'], ['GRIZZLY', '#e0701e', '#111'], ['GEAR SAGA', '#1b1f2a', '#ff8a1c']];
    const tex = canvasTex(1024, 64, (x, w, h) => {
      const pw = w / brands.length;
      brands.forEach(([name, bg, fg], k) => {
        x.fillStyle = bg; x.fillRect(k * pw, 0, pw, h);
        x.fillStyle = fg; x.font = 'bold italic 40px Arial'; x.textAlign = 'center'; x.textBaseline = 'middle';
        x.fillText(name, k * pw + pw / 2, h / 2 + 2);
      });
      x.fillStyle = 'rgba(255,255,255,0.12)'; x.fillRect(0, 0, w, 3);
      x.fillStyle = 'rgba(0,0,0,0.25)'; x.fillRect(0, h - 4, w, 4);
    });
    const fence = canvasTex(64, 64, (x, w, h) => {
      x.clearRect(0, 0, w, h); x.strokeStyle = '#c9cdd2'; x.lineWidth = 2.2;
      x.beginPath(); x.moveTo(0, 0); x.lineTo(w, h); x.moveTo(w, 0); x.lineTo(0, h);
      x.moveTo(-w / 2, h / 2); x.lineTo(w / 2, h * 1.5); x.moveTo(w / 2, -h / 2); x.lineTo(w * 1.5, h / 2);
      x.moveTo(w / 2, -h / 2); x.lineTo(-w / 2, h / 2); x.moveTo(w * 1.5, h / 2); x.lineTo(w / 2, h * 1.5); x.stroke();
    });
    fence.repeat.set(1, 6);
    const fenceMat = { map: fence, alphaTest: 0.4, transparent: false, roughness: 0.4, metalness: 0.8 };
    const post = new THREE.MeshStandardMaterial({ color: 0x9aa0a8, roughness: 0.4, metalness: 0.8 });
    for (const s of [-1, 1]) {
      // text must read left-to-right for a driver looking out at this side
      const n0 = this.nrm[0], t0 = this.tan[0], dir = (t0.x * -n0.z * s + t0.z * n0.x * s) > 0 ? 1 : -1;
      group.add(this.wall(s * lat, 0, 1.15, tex, { roughness: 0.75 }, range, 36 * dir));
      group.add(this.wall(s * (lat + 0.05), 1.15, 4.6, fence, fenceMat, range, 1.2 * 6 / 6));
      const step = Math.max(1, Math.round(6 / this.spacing));
      const n = Math.ceil(range.count / step) + 1;
      const im = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.06, 0.06, 3.6, 6).translate(0, 2.9, 0), post, n);
      const d = new THREE.Object3D(); let k = 0;
      for (let j = 0; j <= range.count; j += step) {
        const i = this.wrap(range.from + j), p = this.pts[i], nr = this.nrm[i];
        d.position.set(p.x + nr.x * s * (lat + 0.1), 0, p.z + nr.z * s * (lat + 0.1)); d.updateMatrix(); im.setMatrixAt(k++, d.matrix);
      }
      im.count = k; im.castShadow = true; group.add(im);
    }
  }

  /** covered grandstands full of spectators beside the main straight */
  buildGrandstands(group) {
    const lat0 = ROAD_W / 2 + OFFROAD + 3;
    const L = 46, rows = 9, depth = 9, height = 6.5;
    const crowd = canvasTex(512, 256, (x, w, h) => {
      x.fillStyle = '#2a2d33'; x.fillRect(0, 0, w, h);
      const shirts = ['#d62828', '#f2f2f2', '#1d4ed8', '#ffcf1a', '#111', '#1a9e5c', '#ff7a1a', '#7c3aed', '#e5e7eb', '#0fb5c7'];
      const skins = ['#f1c7a3', '#d6a27a', '#a8714a', '#6b4429', '#f5d4b8'];
      for (let r = 0; r < 8; r++) for (let i = 0; i < 64; i++) {
        if (Math.random() < 0.12) continue;
        const cx = i * 8 + 4 + (Math.random() - 0.5) * 2, cy = r * 32 + 22;
        x.fillStyle = shirts[Math.floor(Math.random() * shirts.length)]; x.fillRect(cx - 3, cy - 4, 6, 12);
        x.fillStyle = skins[Math.floor(Math.random() * skins.length)]; x.beginPath(); x.arc(cx, cy - 7, 2.6, 0, Math.PI * 2); x.fill();
        if (Math.random() < 0.15) { x.fillStyle = shirts[Math.floor(Math.random() * shirts.length)]; x.fillRect(cx - 1, cy - 18, 2, 8); } // raised arm / flag
      }
    });
    crowd.repeat.set(L / 16, 1);
    const concrete = new THREE.MeshStandardMaterial({ color: 0x9a9ea6, roughness: 0.85 });
    const crowdMat = new THREE.MeshStandardMaterial({ map: crowd, roughness: 0.9 });
    const steel = new THREE.MeshStandardMaterial({ color: 0x3b4048, roughness: 0.4, metalness: 0.8 });
    const roofMat = new THREE.MeshStandardMaterial({ color: 0xe9ecef, roughness: 0.5, metalness: 0.3, side: THREE.DoubleSide });
    const p = this.pts[0], t = this.tan[0];
    for (const side of [-1, 1]) {
      const n = this.nrm[0];
      const cx = p.x + n.x * side * (lat0 + depth / 2) - t.x * 18, cz = p.z + n.z * side * (lat0 + depth / 2) - t.z * 18;
      // keep clear of other parts of the track
      const corners = [[-L / 2, -depth / 2], [L / 2, -depth / 2], [-L / 2, depth / 2], [L / 2, depth / 2]];
      if (corners.some(([a, b]) => this.distToRoad(cx + t.x * a + n.x * side * b, cz + t.z * a + n.z * side * b) < ROAD_W / 2 + OFFROAD + 1.5)) continue;
      const g = new THREE.Group();
      g.position.set(cx, 0, cz);
      g.rotation.y = Math.atan2(n.x * side, n.z * side); // local +z points away from the road
      for (let r = 0; r < rows; r++) {
        const stepH = height / rows, stepD = depth / rows;
        const tread = new THREE.Mesh(new THREE.BoxGeometry(L, 0.18, stepD), concrete);
        tread.position.set(0, (r + 1) * stepH, -depth / 2 + (r + 0.5) * stepD); tread.receiveShadow = true; g.add(tread);
        const riser = new THREE.Mesh(new THREE.PlaneGeometry(L, stepH * 1.6), crowdMat);
        riser.position.set(0, (r + 1) * stepH + stepH * 0.55, -depth / 2 + r * stepD + 0.05); riser.rotation.y = Math.PI; g.add(riser);
      }
      const back = new THREE.Mesh(new THREE.BoxGeometry(L, height + 3.5, 0.3), concrete);
      back.position.set(0, (height + 3.5) / 2, depth / 2); back.castShadow = true; g.add(back);
      for (const sx of [-1, 1]) { const wing = new THREE.Mesh(new THREE.BoxGeometry(0.3, height + 1, depth), concrete); wing.position.set(sx * L / 2, (height + 1) / 2, 0); wing.castShadow = true; g.add(wing); }
      const roof = new THREE.Mesh(new THREE.BoxGeometry(L + 2, 0.25, depth + 3), roofMat);
      roof.position.set(0, height + 3.6, -0.8); roof.rotation.x = -0.08; roof.castShadow = true; g.add(roof);
      for (let i = -2; i <= 2; i++) { const col = new THREE.Mesh(new THREE.BoxGeometry(0.35, height + 3.6, 0.35), steel); col.position.set(i * L / 4.4, (height + 3.6) / 2, depth / 2 - 0.4); g.add(col); }
      (this.noBuild ||= []).push({ x: cx, z: cz, r: L / 2 + 4 });
      group.add(g);
    }
  }

  buildStreetLights(group) {
    const step = Math.max(1, Math.round(28 / this.spacing));
    const lat = ROAD_W / 2 + OFFROAD - 0.6;
    const n = Math.ceil(this.N / step);
    const pole = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.09, 0.12, 8, 8).translate(0, 4, 0), new THREE.MeshStandardMaterial({ color: 0x3a3d44, roughness: 0.5, metalness: 0.7 }), n);
    const arm = new THREE.InstancedMesh(new THREE.BoxGeometry(0.12, 0.12, 2.2).translate(0, 8, 1.0), new THREE.MeshStandardMaterial({ color: 0x3a3d44, roughness: 0.5, metalness: 0.7 }), n);
    const lamp = new THREE.InstancedMesh(new THREE.BoxGeometry(0.5, 0.12, 0.9).translate(0, 7.9, 2.0), new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffe2b0, emissiveIntensity: 3 }), n);
    const pool = new THREE.InstancedMesh(new THREE.CircleGeometry(7, 24).rotateX(-Math.PI / 2).translate(0, 0.045, 5),
      new THREE.MeshBasicMaterial({ color: 0xffd9a0, map: blobTexture(), transparent: true, opacity: 0.22, depthWrite: false, blending: THREE.AdditiveBlending }), n);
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
          if (this.noBuild && this.noBuild.some(b => (b.x - p.x - n.x * sd * lat) ** 2 + (b.z - p.z - n.z * sd * lat) ** 2 < b.r * b.r)) continue;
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

  bounds() {
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const p of this.pts) { minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); minZ = Math.min(minZ, p.z); maxZ = Math.max(maxZ, p.z); }
    return { minX, maxX, minZ, maxZ };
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
    const bb = this.bounds(), want = Math.min(560, Math.round(320 * this.length / 1400));
    while (spots.length < want && tries < want * 14) {
      tries++;
      const x = bb.minX - 150 + rnd() * (bb.maxX - bb.minX + 300), z = bb.minZ - 150 + rnd() * (bb.maxZ - bb.minZ + 300);
      const d = this.distToRoad(x, z);
      if (d < minD || d > 160) continue;
      if (this.noBuild && this.noBuild.some(b => (b.x - x) ** 2 + (b.z - z) ** 2 < b.r * b.r)) continue;
      spots.push({ x, z, s: 0.75 + rnd() * 0.7, r: rnd() * Math.PI * 2, h: rnd() });
    }
    const std = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.85, flatShading: true, ...o });
    const L = (x, y, z, sx = 1, sy = 1, sz = 1) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion(), new THREE.Vector3(sx, sy, sz));
    const parts = []; // { geo, mat, local, tint? }
    if (id === 'meadow') {
      const tex = treeTexture('broad');
      parts.push({ geo: crossQuads(7.5, 9), mat: new THREE.MeshStandardMaterial({ map: tex, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.9 }), local: L(0, 0, 0), tint: ['#ffffff', '#e4f0d8', '#f4f8e6', '#d6e6c8'] });
    } else if (id === 'desert') {
      const arm = new THREE.CapsuleGeometry(0.32, 1.4, 4, 10);
      parts.push({ geo: new THREE.CapsuleGeometry(0.5, 4.2, 4, 12), mat: std('#4a7a3a', { flatShading: false }), local: L(0, 2.6, 0) });
      parts.push({ geo: arm, mat: std('#4a7a3a', { flatShading: false }), local: L(0.85, 3.0, 0) });
      parts.push({ geo: arm, mat: std('#4a7a3a', { flatShading: false }), local: L(-0.85, 3.6, 0, 1, 0.8, 1) });
      parts.push({ geo: new THREE.DodecahedronGeometry(1.3, 0), mat: std('#ffffff'), local: L(3, 0.4, 2, 1.4, 0.7, 1.1), tint: ['#a8784e', '#b9895a', '#8e6644'] });
    } else if (id === 'snow') {
      const tex = treeTexture('pine');
      parts.push({ geo: crossQuads(5.2, 9.5), mat: new THREE.MeshStandardMaterial({ map: tex, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.9 }), local: L(0, 0, 0), tint: ['#ffffff', '#e8f0ec', '#dfe9e4'] });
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

  /** distant ridge line: noise-displaced peaks, coloured by height & slope, hazed toward the horizon colour */
  buildMountains(group) {
    const rnd = this.rnd, id = this.themeId;
    const pal = {
      meadow: { low: '#4d6a3c', mid: '#6d6f62', high: '#eef2f6', snow: 0.72 },
      desert: { low: '#a8643c', mid: '#c27a4a', high: '#d99a68', snow: 9 },
      snow: { low: '#6d7a8c', mid: '#8996a8', high: '#f4f7fb', snow: 0.4 },
      neon: { low: '#0e0f18', mid: '#141522', high: '#1a1b2a', snow: 9 },
    }[id];
    const haze = new THREE.Color(this.theme.fog), cl = new THREE.Color(pal.low), cm = new THREE.Color(pal.mid), ch = new THREE.Color(pal.high);
    const hazeK = id === 'neon' ? 0.2 : 0.5;
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, fog: false });
    const pos = [], col = [], c = new THREE.Color();
    const peak = (x) => { // 1D ridge noise
      let v = 0, a = 1, f = 1; for (let o = 0; o < 5; o++) { v += a * Math.abs(Math.sin(x * f + o * 1.7 + this.seedOff)); a *= 0.5; f *= 2.1; } return v / 1.9;
    };
    this.seedOff = rnd() * 100;
    const SEG = 360, ROWS = 7;
    for (const ring of [{ r: 980, h: 230, s: 0 }, { r: 860, h: 140, s: 40 }]) {
      const grid = [];
      for (let j = 0; j <= ROWS; j++) {
        const row = [];
        for (let i = 0; i <= SEG; i++) {
          const a = (i / SEG) * Math.PI * 2;
          const top = Math.pow(peak(a * 6 + ring.s), 1.6) * ring.h + 20;
          const t = j / ROWS, y = top * (1 - Math.pow(1 - t, 1.0)) - 8;
          const rr = ring.r + (1 - t) * 90 + Math.sin(a * 13 + ring.s) * 20;
          row.push([Math.cos(a) * rr, y, Math.sin(a) * rr, t, top]);
        }
        grid.push(row);
      }
      for (let j = 0; j < ROWS; j++) for (let i = 0; i < SEG; i++) {
        const q = [grid[j][i], grid[j][i + 1], grid[j + 1][i + 1], grid[j + 1][i]];
        for (const k of [0, 2, 1, 0, 3, 2]) {
          const [x, y, z, t, top] = q[k];
          pos.push(x, y, z);
          const hn = (y + 8) / (ring.h + 20);
          if (hn > pal.snow) c.copy(ch); else if (t > 0.45) c.copy(cm).lerp(cl, 0.3 * Math.sin(x * 0.05) + 0.3); else c.copy(cl).lerp(cm, t * 2);
          c.lerp(haze, hazeK + (ring.r > 900 ? 0.15 : 0));
          col.push(c.r, c.g, c.b);
        }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, mat);
    m.frustumCulled = false;
    group.add(m);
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
/** three crossed vertical quads (a classic, cheap volumetric tree) with upward normals so they light evenly */
/**
 * Control points for a track layout.
 *  flow:  sweeping loop (radius noise at several frequencies), `aspect` stretches it into long straights
 *  tech:  many points and inward dents -> hairpins and esses
 *  city:  rounded rectangle with 90-degree corners, optional chicanes on the straights
 */
function layoutPoints(L, rnd, attempt) {
  const style = L.style || 'flow', calm = Math.max(0.35, 1 - attempt * 0.04); // later attempts are gentler
  const size = L.size || 300, aspect = L.aspect || 1.3, rot = (L.rot || 0) + (rnd() - 0.5) * 0.4;
  const out = [];
  const push = (x, z) => out.push(new THREE.Vector3(Math.cos(rot) * x - Math.sin(rot) * z, 0, Math.sin(rot) * x + Math.cos(rot) * z));
  if (style === 'city') {
    const W = size * aspect, H = size, c = 30;
    // corners (a short rounding point each side) and straights held straight by extra points, clockwise
    const corners = [[W, H], [-W, H], [-W, -H], [W, -H]];
    for (let k = 0; k < 4; k++) {
      const [x0, z0] = corners[k], [x1, z1] = corners[(k + 1) % 4];
      const len = Math.hypot(x1 - x0, z1 - z0), dx = (x1 - x0) / len, dz = (z1 - z0) / len;
      const at = (d, off = 0) => push(x0 + dx * d - dz * off, z0 + dz * d + dx * off);
      at(c);
      const ch = L.kink ? k >= 1 && k <= (L.chicanes || 0) : k < (L.chicanes || 0);
      if (ch && len > 300) { // a quick left-right chicane mid straight
        const m = len * (0.45 + rnd() * 0.1), sh = 16 * calm;
        at(m - 90); at(m - 30, sh); at(m + 30, sh); at(m + 90);
      } else { at(len * 0.33); at(len * 0.66); }
      at(len - c);
    }
    // a notch: one side steps inwards (two extra corners), so it is not a plain rectangle
    if (L.kink) {
      const sh = H * 0.45 * calm, xa = W * 0.45, xb = -W * 0.1, r = 26;
      const notch = [[xa + r, H], [xa, H - r], [xa, H - sh + r], [xa - r, H - sh], [xb + r, H - sh], [xb, H - sh + r], [xb, H - r], [xb - r, H]];
      out.splice(1, 2, ...notch.map(([x, z]) => new THREE.Vector3(Math.cos(rot) * x - Math.sin(rot) * z, 0, Math.sin(rot) * x + Math.cos(rot) * z)));
    }
    return out;
  }
  const n = L.n || 12, wob = (L.wobble ?? 0.35) * calm;
  const ph = [rnd() * 6, rnd() * 6, rnd() * 6];
  const dents = new Set();
  if (style === 'tech') for (let k = 0; k < (L.hairpins || 2); k++) dents.add(Math.floor(rnd() * n));
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + (rnd() - 0.5) * (Math.PI / n) * 0.7;
    let r = 1 + wob * (0.55 * Math.sin(a * 2 + ph[0]) + 0.35 * Math.sin(a * 3 + ph[1]) + 0.25 * Math.sin(a * 5 + ph[2])) + (rnd() - 0.5) * wob * 0.5;
    if (dents.has(i)) r *= 0.55 + 0.15 * (1 - calm);
    r = Math.max(0.35, r) * size;
    push(Math.cos(a) * r * aspect, Math.sin(a) * r);
  }
  return out;
}
/** the road (plus run-off and barriers) must never touch another part of itself */
function trackIsClear(ctrl) {
  const curve = new THREE.CatmullRomCurve3(ctrl, true, 'centripetal');
  const len = curve.getLength(), n = Math.round(len / 6);
  const pts = curve.getSpacedPoints(n).slice(0, n);
  const gap = 2 * (ROAD_W / 2 + OFFROAD) + 14, skip = Math.ceil(70 / 6);
  for (let i = 0; i < n; i++) for (let j = i + skip; j < n; j++) {
    if (n - (j - i) < skip) continue;
    const dx = pts[i].x - pts[j].x, dz = pts[i].z - pts[j].z;
    if (dx * dx + dz * dz < gap * gap) return false;
  }
  // no hairpin tighter than ~18 m radius
  const k = 3, tans = pts.map((_, i) => pts[(i + 1) % n].clone().sub(pts[i]).normalize());
  for (let i = 0; i < n; i++) if (tans[i].angleTo(tans[(i + k) % n]) > (k * 6) / 18) return false;
  return true;
}

function crossQuads(w, h) {
  const geos = [0, Math.PI / 3, (2 * Math.PI) / 3].map(a => new THREE.PlaneGeometry(w, h).translate(0, h / 2 - 0.1, 0).rotateY(a));
  const pos = [], uv = [];
  for (const g of geos) { const ng = g.toNonIndexed(); pos.push(...ng.attributes.position.array); uv.push(...ng.attributes.uv.array); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  const nrm = []; for (let i = 0; i < pos.length / 3; i++) nrm.push(0, 0.85, 0.53);
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  return g;
}
/** painted tree sprites: 'broad' (deciduous) or 'pine' (snowy fir) */
function treeTexture(kind) {
  const R = mulberry32(kind === 'pine' ? 5 : 9);
  return canvasTex(256, 320, (x, w, h) => {
    x.clearRect(0, 0, w, h);
    if (kind === 'broad') {
      // trunk + branches
      const tg = x.createLinearGradient(w / 2 - 10, 0, w / 2 + 10, 0); tg.addColorStop(0, '#3b2a1e'); tg.addColorStop(0.5, '#6b4c34'); tg.addColorStop(1, '#2e2016');
      x.fillStyle = tg; x.beginPath(); x.moveTo(w / 2 - 11, h); x.lineTo(w / 2 - 5, h * 0.45); x.lineTo(w / 2 + 5, h * 0.45); x.lineTo(w / 2 + 12, h); x.fill();
      x.strokeStyle = '#4a3526'; x.lineWidth = 5;
      for (const [a, b, c, d] of [[0.5, 0.62, 0.3, 0.42], [0.5, 0.58, 0.72, 0.38], [0.5, 0.5, 0.42, 0.25]]) { x.beginPath(); x.moveTo(w * a, h * b); x.quadraticCurveTo(w * (a + c) / 2, h * b - 10, w * c, h * d); x.stroke(); }
      // foliage: hundreds of leaf clumps, dark core -> sunlit upper right rim
      const cx = w / 2, cy = h * 0.36, rx = w * 0.42, ry = h * 0.3;
      for (let i = 0; i < 900; i++) {
        const a = R() * Math.PI * 2, rr = Math.sqrt(R());
        const px = cx + Math.cos(a) * rx * rr * (0.85 + 0.15 * Math.sin(a * 5)), py = cy + Math.sin(a) * ry * rr;
        const lit = Math.max(0, ((px - cx) / rx) * 0.4 - ((py - cy) / ry) * 0.7) * rr;
        const g = 70 + lit * 90 + R() * 25, r = 40 + lit * 50 + R() * 15, b = 28 + lit * 25;
        x.fillStyle = `rgb(${r | 0},${g | 0},${b | 0})`;
        x.beginPath(); x.arc(px, py, 4 + R() * 7 * (1.2 - rr * 0.5), 0, Math.PI * 2); x.fill();
      }
    } else {
      x.fillStyle = '#3a2a20'; x.fillRect(w / 2 - 6, h * 0.78, 12, h * 0.22);
      const tiers = 9;
      for (let t = 0; t < tiers; t++) {
        const y0 = h * 0.06 + (t / tiers) * h * 0.74, y1 = y0 + h * 0.16, half = w * (0.07 + 0.38 * ((t + 1) / tiers));
        for (let i = 0; i < 160; i++) {
          const f = R(), px = w / 2 + (R() * 2 - 1) * half * (0.3 + 0.7 * f), py = y0 + (y1 - y0) * f;
          const side = (px - w / 2) / half, lit = Math.max(0, side * 0.5 + 0.2);
          x.fillStyle = `rgb(${(22 + lit * 30) | 0},${(60 + lit * 50 + R() * 15) | 0},${(44 + lit * 20) | 0})`;
          x.beginPath(); x.moveTo(px, py - 6); x.lineTo(px - 7, py + 4); x.lineTo(px + 7, py + 4); x.fill();
        }
        // snow resting on top of each tier
        for (let i = 0; i < 40; i++) {
          const px = w / 2 + (R() * 2 - 1) * half * 0.85, py = y0 + (y1 - y0) * (0.25 + R() * 0.3);
          x.fillStyle = R() < 0.5 ? '#f4f7fb' : '#dfe6ef'; x.beginPath(); x.ellipse(px, py, 5 + R() * 6, 2 + R() * 2, 0, 0, Math.PI * 2); x.fill();
        }
      }
    }
  }, { repeat: false });
}

/** Asphalt colour + normal + roughness maps (one road tile = 16 m wide x 14 m long) */
function asphaltMaps(night) {
  const W = 256, H = 512;
  const R = mulberry32(night ? 7 : 3);
  // height field: fine aggregate grain + soft low-frequency undulation
  const hf = new Float32Array(W * H);
  const lf = []; for (let i = 0; i < 16 * 32; i++) lf.push(R());
  const lfAt = (x, y) => { const gx = x / W * 16, gy = y / H * 32; const ix = Math.floor(gx), iy = Math.floor(gy), fx = gx - ix, fy = gy - iy;
    const g = (a, b) => lf[((b % 32) * 16) + (a % 16)];
    return (g(ix, iy) * (1 - fx) + g(ix + 1, iy) * fx) * (1 - fy) + (g(ix, iy + 1) * (1 - fx) + g(ix + 1, iy + 1) * fx) * fy; };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) hf[y * W + x] = R() * 0.55 + (R() < 0.04 ? 0.6 : 0) + lfAt(x, y) * 0.5;
  const lane = (x) => { const u = x / W; return Math.max(0, 1 - Math.abs(u - 0.27) / 0.08) + Math.max(0, 1 - Math.abs(u - 0.73) / 0.08); };
  const map = canvasTex(W, H, (c) => {
    const img = c.createImageData(W, H), d = img.data;
    const base = night ? [52, 54, 62] : [86, 88, 92];
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x, hv = hf[i];
      let k = 0.78 + hv * 0.32 - lane(x) * 0.12 - lfAt(x * 3 % W, y) * 0.08;
      if (R() < 0.012) k += 0.35; // bright stone chips
      d[i * 4] = base[0] * k; d[i * 4 + 1] = base[1] * k; d[i * 4 + 2] = base[2] * k * 1.02; d[i * 4 + 3] = 255;
    }
    c.putImageData(img, 0, 0);
    // repair patches and sealed cracks
    for (let i = 0; i < 3; i++) { c.fillStyle = `rgba(${night ? '30,31,36' : '58,59,63'},0.35)`; c.fillRect(R() * W * 0.8, R() * H, 20 + R() * 50, 30 + R() * 80); }
    c.strokeStyle = 'rgba(15,15,17,0.55)'; c.lineWidth = 1.4;
    for (let i = 0; i < 7; i++) { c.beginPath(); let px = R() * W, py = R() * H; c.moveTo(px, py); for (let k = 0; k < 7; k++) { px += (R() - 0.5) * 26; py += R() * 22; c.lineTo(px, py); } c.stroke(); }
    // rubber skid marks along the racing lines
    for (let i = 0; i < 5; i++) {
      const x0 = W * (R() < 0.5 ? 0.27 : 0.73) + (R() - 0.5) * 30, y0 = R() * H, len = 60 + R() * 160, bend = (R() - 0.5) * 30;
      for (const off of [-9, 9]) {
        c.strokeStyle = `rgba(10,10,12,${0.18 + R() * 0.2})`; c.lineWidth = 4;
        c.beginPath(); c.moveTo(x0 + off, y0); c.quadraticCurveTo(x0 + off + bend, y0 + len / 2, x0 + off + bend * 0.4, y0 + len); c.stroke();
      }
    }
    // painted lines, slightly worn
    const paint = (x, y, w, h) => { for (let yy = y; yy < y + h; yy += 2) { c.globalAlpha = 0.75 + R() * 0.25; c.fillRect(x, yy, w, 2); } c.globalAlpha = 1; };
    c.fillStyle = '#ecebe4';
    paint(8, 0, 7, H); paint(W - 15, 0, 7, H);
    paint(W / 2 - 3, 0, 6, H * 0.45);
  });
  // normal map from the height field
  const normalMap = canvasTex(W, H, (c) => {
    const img = c.createImageData(W, H), d = img.data, s = 2.2;
    const at = (x, y) => hf[((y + H) % H) * W + ((x + W) % W)];
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const dx = (at(x + 1, y) - at(x - 1, y)) * s, dy = (at(x, y + 1) - at(x, y - 1)) * s;
      const l = Math.hypot(dx, dy, 1), i = (y * W + x) * 4;
      d[i] = (-dx / l * 0.5 + 0.5) * 255; d[i + 1] = (dy / l * 0.5 + 0.5) * 255; d[i + 2] = (1 / l * 0.5 + 0.5) * 255; d[i + 3] = 255;
    }
    c.putImageData(img, 0, 0);
  }, { srgb: false });
  // roughness: polished racing lines and painted lines are a bit shinier
  const roughnessMap = canvasTex(W, H, (c) => {
    const img = c.createImageData(W, H), d = img.data;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4, v = (0.92 - lane(x) * 0.22 - hf[y * W + x] * 0.08) * 255;
      d[i] = d[i + 1] = d[i + 2] = v; d[i + 3] = 255;
    }
    c.putImageData(img, 0, 0);
    c.fillStyle = 'rgb(150,150,150)'; c.fillRect(8, 0, 7, H); c.fillRect(W - 15, 0, 7, H); c.fillRect(W / 2 - 3, 0, 6, H * 0.45);
  }, { srgb: false });
  return { map, normalMap, roughnessMap };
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
