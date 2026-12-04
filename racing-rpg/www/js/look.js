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
  well: () => shared('well', () => new THREE.MeshStandardMaterial({ color: 0x060606, roughness: 1, side: THREE.DoubleSide })),
  fabric: () => shared('fabric', () => new THREE.MeshStandardMaterial({ color: 0x1d1e22, roughness: 0.95 })),
  carbon: () => shared('carbon', () => new THREE.MeshPhysicalMaterial({ color: 0xffffff, map: carbonTex(), roughness: 0.32, metalness: 0.25, clearcoat: 1, clearcoatRoughness: 0.04 })),
  headlight: () => shared('head', () => new THREE.MeshPhysicalMaterial({ color: 0xf4f6ff, emissive: 0xfff2d6, emissiveIntensity: 1.2, roughness: 0.05, metalness: 0.4, clearcoat: 1 })),
  taillight: () => shared('tail', () => new THREE.MeshPhysicalMaterial({ color: 0x5a0008, emissive: 0xff1428, emissiveIntensity: 1.1, roughness: 0.1, clearcoat: 1 })),
  indicator: () => shared('ind', () => new THREE.MeshPhysicalMaterial({ color: 0x8a4a00, emissive: 0xff8a00, emissiveIntensity: 0.4, roughness: 0.1, clearcoat: 1 })),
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
  box(30, 6, 0, 40, 0, 5);      // overhead strip
  box(14, 24, 38, 12, 10, 3);   // key softbox
  box(14, 24, -38, 10, -6, 1.8);// fill
  box(40, 4, 0, 8, -40, 2.2);   // back strip
  box(40, 4, 0, 6, 40, 1.4);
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
