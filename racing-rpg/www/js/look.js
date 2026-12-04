// ============================================================
//  Realistic look: PBR materials, procedural textures, environment maps
// ============================================================
import * as THREE from '../vendor/three.min.js';

// ---------- shared materials (never disposed) ----------
const cache = {};
function shared(key, make) {
  if (!cache[key]) { const m = make(); m.userData.shared = true; cache[key] = m; }
  return cache[key];
}

export const M = {
  tire: () => shared('tire', () => new THREE.MeshStandardMaterial({ color: 0xffffff, map: tireTex(), roughness: 0.88, metalness: 0, side: THREE.DoubleSide })),
  rimInner: () => shared('rimIn', () => new THREE.MeshStandardMaterial({ color: 0x2a2c30, roughness: 0.55, metalness: 0.7, side: THREE.DoubleSide })),
  rubber: () => shared('rubber', () => new THREE.MeshStandardMaterial({ color: 0x18181a, roughness: 0.9, metalness: 0, side: THREE.DoubleSide })),
  trim: () => shared('trim', () => new THREE.MeshStandardMaterial({ color: 0x101113, roughness: 0.5, metalness: 0.2 })),
  matteBlack: () => shared('matte', () => new THREE.MeshStandardMaterial({ color: 0x0b0b0c, roughness: 0.85 })),
  chrome: () => shared('chrome', () => new THREE.MeshStandardMaterial({ color: 0xf0f0f4, roughness: 0.06, metalness: 1 })),
  alu: () => shared('alu', () => new THREE.MeshStandardMaterial({ color: 0xc4c8d0, roughness: 0.28, metalness: 0.95 })),
  gunmetal: () => shared('gun', () => new THREE.MeshStandardMaterial({ color: 0x3c3f46, roughness: 0.3, metalness: 0.9 })),
  gold: () => shared('gold', () => new THREE.MeshStandardMaterial({ color: 0xd8a83a, roughness: 0.18, metalness: 1 })),
  steel: () => shared('steel', () => new THREE.MeshStandardMaterial({ color: 0x8b8f96, roughness: 0.45, metalness: 0.85 })),
  disc: () => shared('disc', () => new THREE.MeshStandardMaterial({ color: 0x75787e, roughness: 0.42, metalness: 0.85 })),
  glass: () => shared('glass', () => new THREE.MeshPhysicalMaterial({ color: 0x0a0f15, roughness: 0.03, metalness: 0.3, clearcoat: 1, clearcoatRoughness: 0.02 })),
  // car windows: tinted and see-through so the interior shows, still reflective
  tint: () => shared('tint', () => new THREE.MeshPhysicalMaterial({ color: 0x1b2633, roughness: 0.02, metalness: 0.15, clearcoat: 1, clearcoatRoughness: 0.02, transparent: true, opacity: 0.62, envMapIntensity: 1.6 })),
  // clear lamp lens over a reflector
  lens: () => shared('lens', () => new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.02, metalness: 0, clearcoat: 1, transparent: true, opacity: 0.28, depthWrite: false })),
  well: () => shared('well', () => new THREE.MeshStandardMaterial({ color: 0x060606, roughness: 1, side: THREE.DoubleSide })),
  fabric: () => shared('fabric', () => new THREE.MeshStandardMaterial({ color: 0x1d1e22, roughness: 0.95 })),
  carbon: () => shared('carbon', () => new THREE.MeshPhysicalMaterial({ color: 0xffffff, map: carbonTex(), roughness: 0.32, metalness: 0.25, clearcoat: 1, clearcoatRoughness: 0.04 })),
  headlight: () => shared('head', () => new THREE.MeshPhysicalMaterial({ color: 0xf4f6ff, emissive: 0xfff2d6, emissiveIntensity: 3.2, roughness: 0.05, metalness: 0.4, clearcoat: 1 })),
  taillight: () => shared('tail', () => new THREE.MeshPhysicalMaterial({ color: 0x5a0008, emissive: 0xff1428, emissiveIntensity: 2.2, roughness: 0.1, clearcoat: 1 })),
  indicator: () => shared('ind', () => new THREE.MeshPhysicalMaterial({ color: 0x8a4a00, emissive: 0xff8a00, emissiveIntensity: 1.2, roughness: 0.1, clearcoat: 1 })),
  grille: () => shared('grille', () => new THREE.MeshStandardMaterial({ color: 0xffffff, map: grilleTex(), roughness: 0.5, metalness: 0.3 })),
  plate: () => shared('plate', () => new THREE.MeshStandardMaterial({ color: 0xffffff, map: plateTex(), roughness: 0.45, metalness: 0.1 })),
};

/** Glossy clear-coated car paint */
export function paintMat(color, opts = {}) {
  return new THREE.MeshPhysicalMaterial({
    color, roughness: 0.3, metalness: 0.35, clearcoat: 1, clearcoatRoughness: 0.05, ...opts,
  });
}

// ---------- canvas textures ----------
export function canvasTex(w, h, draw, { repeat = true, srgb = true } = {}) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}
export function noise(x, w, h, base, vars, n = 6000, size = 2) {
  x.fillStyle = base; x.fillRect(0, 0, w, h);
  for (let i = 0; i < n; i++) {
    x.fillStyle = vars[i % vars.length];
    const s = size * (0.5 + Math.random());
    x.fillRect(Math.random() * w, Math.random() * h, s, s);
  }
}
/** tire: x = around the wheel, y = across the profile (sidewall | tread | sidewall) */
function tireTex() {
  return canvasTex(1024, 128, (x, w, h) => {
    x.fillStyle = '#1b1b1d'; x.fillRect(0, 0, w, h);
    // tread band with circumferential grooves and angled sipes
    const t0 = h * 0.34, t1 = h * 0.66;
    x.fillStyle = '#202023'; x.fillRect(0, t0, w, t1 - t0);
    x.fillStyle = '#0c0c0d';
    for (const f of [0.4, 0.47, 0.53, 0.6]) x.fillRect(0, h * f - 1.5, w, 3);
    x.strokeStyle = '#111113'; x.lineWidth = 2;
    for (let i = 0; i < w; i += 16) { x.beginPath(); x.moveTo(i, t0); x.lineTo(i + 8, h * 0.4); x.moveTo(i + 8, h * 0.6); x.lineTo(i, t1); x.stroke(); }
    // shoulder shading
    for (const [a, b] of [[t0 - 6, t0], [t1, t1 + 6]]) { x.fillStyle = '#151517'; x.fillRect(0, a, w, b - a); }
    // raised sidewall lettering (both sides, the far one flipped)
    const label = (y, flip) => {
      x.save(); x.translate(0, y); if (flip) x.scale(1, -1);
      x.fillStyle = '#4a4a4f'; x.font = 'bold 22px Arial'; x.textBaseline = 'middle';
      for (const [px, txt] of [[40, 'GEAR SAGA'], [300, 'RACING  245/40 ZR18'], [552, 'GEAR SAGA'], [812, 'SPORT  245/40 ZR18']]) x.fillText(txt, px, 0);
      x.restore();
    };
    label(h * 0.14, false); label(h * 0.86, true);
    x.fillStyle = '#29292c'; x.fillRect(0, h * 0.24, w, 2); x.fillRect(0, h * 0.76, w, 2);
  });
}
function carbonTex() {
  const t = canvasTex(64, 64, (x, w, h) => {
    x.fillStyle = '#121214'; x.fillRect(0, 0, w, h);
    for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) {
      const g = x.createLinearGradient(i * 8, j * 8, i * 8 + 8, j * 8 + 8);
      const a = (i + j) % 2 ? ['#2a2b30', '#141416'] : ['#141416', '#2a2b30'];
      g.addColorStop(0, a[0]); g.addColorStop(1, a[1]);
      x.fillStyle = g; x.fillRect(i * 8, j * 8, 8, 8);
    }
  });
  t.repeat.set(6, 6);
  return t;
}
function grilleTex() {
  const t = canvasTex(64, 64, (x, w, h) => {
    x.fillStyle = '#050505'; x.fillRect(0, 0, w, h);
    x.strokeStyle = '#3a3b40'; x.lineWidth = 2;
    for (let j = 0; j < 9; j++) for (let i = 0; i < 9; i++) {
      const cx = i * 8 + (j % 2) * 4, cy = j * 7;
      x.beginPath();
      for (let k = 0; k < 6; k++) { const a = (k / 6) * Math.PI * 2; x.lineTo(cx + Math.cos(a) * 4, cy + Math.sin(a) * 4); }
      x.closePath(); x.stroke();
    }
  });
  t.repeat.set(4, 1);
  return t;
}
function plateTex() {
  return canvasTex(256, 64, (x, w, h) => {
    x.fillStyle = '#f2f2ea'; x.fillRect(0, 0, w, h);
    x.fillStyle = '#1f4fbf'; x.fillRect(0, 0, 30, h);
    x.strokeStyle = '#222'; x.lineWidth = 4; x.strokeRect(2, 2, w - 4, h - 4);
    x.fillStyle = '#151515'; x.font = 'bold 40px Arial'; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.fillText('GS·' + String(100 + Math.floor(Math.random() * 899)), w / 2 + 14, h / 2 + 2);
  }, { repeat: false });
}

let _blob = null;
export function blobTexture() {
  if (_blob) return _blob;
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const x = c.getContext('2d');
  const gr = x.createRadialGradient(32, 32, 2, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = gr; x.fillRect(0, 0, 64, 64);
  _blob = new THREE.CanvasTexture(c);
  return _blob;
}

export function skyTexture(top, bottom) {
  return canvasTex(4, 256, (x, w, h) => {
    const g = x.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, top); g.addColorStop(1, bottom);
    x.fillStyle = g; x.fillRect(0, 0, w, h);
  }, { repeat: false });
}

// ---------- procedural sky dome: gradient, HDR sun with glow, drifting fbm clouds, stars ----------
const SKY_VERT = `varying vec3 vDir; void main(){ vDir = normalize(position); vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }`;
const SKY_FRAG = `
uniform vec3 top; uniform vec3 horizon; uniform vec3 ground; uniform vec3 sunDir; uniform vec3 sunCol;
uniform float sunSize; uniform float clouds; uniform vec3 cloudCol; uniform float stars; uniform float time;
varying vec3 vDir;
float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
  return mix(mix(h(i), h(i+vec2(1,0)), f.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), f.x), f.y); }
float fbm(vec2 p){ float a = 0.5, s = 0.0; for(int i=0;i<5;i++){ s += a*n(p); p = p*2.03 + 17.1; a *= 0.5; } return s; }
void main(){
  vec3 d = normalize(vDir);
  float y = d.y;
  vec3 col = y > 0.0 ? mix(horizon, top, 1.0 - exp(-clamp(y, 0.0, 1.0) * 7.0)) : mix(horizon, ground, clamp(-y * 6.0, 0.0, 1.0));
  float sd = max(dot(d, normalize(sunDir)), 0.0);
  // atmospheric glow around the sun, warmer near the horizon
  col += sunCol * (pow(sd, 8.0) * 0.25 + pow(sd, 64.0) * 0.6) * (1.0 - 0.5 * clamp(y, 0.0, 1.0));
  if (y > 0.0) {
    if (stars > 0.0) { vec2 sp = d.xz / (y + 0.15) * 160.0; float st = step(0.997, h(floor(sp))); col += vec3(st * stars * (0.5 + 0.5 * sin(time * 2.0 + h(floor(sp)) * 40.0))); }
    // clouds projected onto a flat layer above the track
    vec2 cp = d.xz / (y + 0.12) * 1.1 + vec2(time * 0.006, time * 0.002);
    float c = fbm(cp);
    float cov = smoothstep(0.62 - clouds * 0.32, 0.9, c) * smoothstep(0.0, 0.05, y);
    float lit = 0.75 + 0.6 * pow(sd, 3.0) + 0.25 * fbm(cp * 2.0 + 3.0);
    col = mix(col, cloudCol * lit, cov * 0.92);
  }
  // sun disk drawn on top (HDR -> bloom)
  col += sunCol * smoothstep(1.0 - sunSize, 1.0 - sunSize * 0.7, sd) * 8.0;
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/** settings: { top, horizon, ground, sunDir, sunCol, sunSize, clouds 0..1, cloudCol, stars 0..1 } */
export function skyMaterial(o) {
  return new THREE.ShaderMaterial({
    vertexShader: SKY_VERT, fragmentShader: SKY_FRAG, side: THREE.BackSide, depthWrite: false, fog: false, toneMapped: true,
    uniforms: {
      top: { value: new THREE.Color(o.top) }, horizon: { value: new THREE.Color(o.horizon) }, ground: { value: new THREE.Color(o.ground) },
      sunDir: { value: o.sunDir.clone().normalize() }, sunCol: { value: new THREE.Color(o.sunCol || '#fff2dc') },
      sunSize: { value: o.sunSize ?? 0.0012 }, clouds: { value: o.clouds ?? 0.5 }, cloudCol: { value: new THREE.Color(o.cloudCol || '#ffffff') },
      stars: { value: o.stars || 0 }, time: { value: 0 },
    },
  });
}
/** big sphere that always stays centred on the camera */
export function skyDome(o) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(1000, 32, 16), skyMaterial(o));
  m.frustumCulled = false; m.renderOrder = -10;
  m.onBeforeRender = (r, sc, cam) => { m.position.copy(cam.position); m.updateMatrixWorld(); };
  return m;
}
/** reflections that show the same sky (clouds, sun) the player sees */
export function skyDomeEnv(renderer, o) {
  const scene = new THREE.Scene();
  const m = new THREE.Mesh(new THREE.SphereGeometry(50, 48, 24), skyMaterial({ ...o, sunSize: Math.max(0.004, (o.sunSize ?? 0.0012) * 3) }));
  m.material.uniforms.sunCol.value.multiplyScalar(o.envSun ?? 1);
  m.material.uniforms.sunSize.value = 0.01; // soft, broad highlight instead of a pin-point glare
  scene.add(m);
  return bake(renderer, scene);
}

// ---------- environment maps (for reflections) ----------
function gradientSphere(top, horizon, ground) {
  const geo = new THREE.SphereGeometry(50, 48, 24);
  const cTop = new THREE.Color(top), cHor = new THREE.Color(horizon), cGr = new THREE.Color(ground);
  const col = [], p = geo.attributes.position, c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    const t = p.getY(i) / 50;
    if (t >= 0) c.copy(cHor).lerp(cTop, Math.pow(t, 0.5)); else c.copy(cHor).lerp(cGr, Math.min(1, -t * 4));
    col.push(c.r, c.g, c.b);
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide }));
}

/** Outdoor environment: sky gradient + bright sun */
export function skyEnv(renderer, top, horizon, ground, sunDir, sunStrength = 18) {
  const scene = new THREE.Scene();
  scene.add(gradientSphere(top, horizon, ground));
  const sun = new THREE.Mesh(new THREE.SphereGeometry(3.5, 16, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 0.95, 0.85).multiplyScalar(sunStrength) }));
  sun.position.copy(sunDir).normalize().multiplyScalar(44);
  scene.add(sun);
  return bake(renderer, scene);
}

/** Photo-studio environment with soft boxes (garage) */
export function studioEnv(renderer) {
  const scene = new THREE.Scene();
  scene.add(gradientSphere('#1a1a22', '#2a2a33', '#101014'));
  const box = (w, h, x, y, z, s) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 1, 1).multiplyScalar(s), side: THREE.DoubleSide }));
    m.position.set(x, y, z); m.lookAt(0, 0, 0); scene.add(m);
  };
  // photo-studio rig: big soft overhead panel, long horizontal strips at body height
  // (the classic "line" reflections along a car's flanks) and a softly lit floor
  box(46, 22, 0, 40, 0, 2.2);   // overhead diffuser
  box(70, 3, 40, 6, 0, 3.2);    // side strip right
  box(70, 3, -40, 6, 0, 2.4);   // side strip left
  box(14, 26, 30, 14, 30, 1.6); // key softbox
  box(14, 26, -30, 12, -30, 1.0);
  box(60, 4, 0, 9, -40, 1.6);   // back strip
  box(60, 4, 0, 7, 40, 1.2);
  const floor = new THREE.Mesh(new THREE.CircleGeometry(48, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.09, 0.095, 0.11) }));
  floor.position.y = -4; scene.add(floor);
  return bake(renderer, scene);
}

function bake(renderer, scene) {
  const pm = new THREE.PMREMGenerator(renderer);
  const rt = pm.fromScene(scene, 0.03);
  pm.dispose();
  scene.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
  return rt.texture;
}

export function setupRenderer(renderer) {
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
}

export function disposeObject(obj) {
  obj.traverse(o => {
    if (o.geometry) o.geometry.dispose();
    if (o.material) {
      const ms = Array.isArray(o.material) ? o.material : [o.material];
      ms.forEach(m => { if (!m.userData.shared) m.dispose(); });
    }
  });
}
