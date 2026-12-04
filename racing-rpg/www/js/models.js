// ============================================================
//  Detailed car bodies converted from Blender models (see
//  README "Car models"). Each .gltf.json holds one mesh whose materials
//  are named by category (gs_paint, gs_glass, ...); the game swaps
//  in its own materials so paint colour, liveries and lights work.
//  Wheels are not in the files: the game's equipment wheels are used.
// ============================================================
import * as THREE from '../vendor/three.min.js';
import { GLTFLoader } from '../vendor/addons/loaders/GLTFLoader.js';

/** body id -> file + measurements of the converted model (metres, game frame: +z forward) */
export const MODEL_FILES = {
  stallion: { file: 'models/stallion.gltf.json' },
  r34: { file: 'models/r34.gltf.json' },
  jeep: { file: 'models/jeep.gltf.json' },
  supra: { file: 'models/supra.gltf.json' },
};

/** attribution shown on the Credits screen (CC-BY requires naming the author) */
export const MODEL_CREDITS = [
  { car: 'Stallion GT', title: 'Ford Mustang GT', author: null, license: 'CC0 1.0', url: 'https://blendswap.com/blend/21904' },
  { car: 'Trail 4x4', title: 'Jeep Wrangler', author: 'Gorion', license: 'CC-BY-SA 3.0 (fan art, non-commercial)', url: 'https://www.blendswap.com/blends/view/70038' },
  { car: 'MK4 Turbo', title: 'Toyota Supra 1995', author: 'MAC2001', license: 'CC-BY-SA 3.0', url: 'https://blendswap.com/blend/20275' },
  { car: 'Wings & bumpers', title: 'The Breakers Yard 1.0 (car parts kit)', author: 'Britdawgmasterfunk', license: 'CC0', url: 'https://blendswap.com/blend/29497' },
  { car: 'R34 Kaze', title: 'Nissan Skyline R34 GT-R', author: 'tikiteyboo', license: 'CC-BY 3.0', url: 'https://blendswap.com/blend/21982' },
];

const loaded = {};
// equipment parts (wings, bumpers) from the Breakers Yard kit: one geometry per part,
// centred on x/z with its base at y = 0 and the car's front towards +z
const KIT_FILE = 'models/kit.gltf.json';
const kit = {};
export function kitPart(name) { return kit[name] || null; }
 // id -> { cats: { paint: BufferGeometry, ... } }

export function modelFor(id) { return loaded[id] || null; }

async function loadKit(loader) {
  try {
    const gltf = await loader.parseAsync(await fetchAsGlb(KIT_FILE), '');
    gltf.scene.updateMatrixWorld(true);
    gltf.scene.traverse(o => {
      if (!o.isMesh) return;
      const g = o.geometry.clone().applyMatrix4(o.matrixWorld);
      g.computeBoundingBox();
      const bb = g.boundingBox;
      g.translate(-(bb.min.x + bb.max.x) / 2, -bb.min.y, -(bb.min.z + bb.max.z) / 2);
      g.computeBoundingBox();
      kit[o.name] = g;
    });
  } catch (e) { console.warn('parts kit failed to load, using built-in parts', e); }
}

export async function preloadModels() {
  const loader = new GLTFLoader();
  await Promise.all([loadKit(loader), ...Object.entries(MODEL_FILES).map(async ([id, m]) => {
    try {
      const gltf = await loader.parseAsync(await fetchAsGlb(m.file), '');
      const cats = {};
      gltf.scene.updateMatrixWorld(true);
      gltf.scene.traverse(o => {
        if (!o.isMesh) return;
        const cat = (o.material.name || 'gs_black').replace(/^gs_/, '');
        const g = o.geometry.clone().applyMatrix4(o.matrixWorld);
        (cats[cat] ||= []).push(g);
      });
      for (const k in cats) cats[k] = cats[k].length === 1 ? cats[k][0] : mergeGeos(cats[k]);
      if (cats.paint) addLiveryUV(cats.paint);
      if (cats.paint__sp) wingUV(cats.paint__sp);
      loaded[id] = { cats };
    } catch (e) {
      console.warn('model', id, 'failed to load, using the built-in body', e);
    }
  })]);
}

/**
 * The model files are glTF JSON with the binary buffer embedded as base64. Some hosts (the web
 * artifact viewer) forbid fetching data: URLs, so decode the buffer here and hand the loader a
 * GLB in memory: no extra request at all.
 */
async function fetchAsGlb(url) {
  const res = await fetch(url, { cache: 'no-cache' });
  if (!res.ok) throw new Error(url + ': HTTP ' + res.status);
  const json = await res.json();
  const buf = json.buffers[0];
  const b64 = buf.uri.slice(buf.uri.indexOf(',') + 1);
  const bin = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
  delete buf.uri;
  buf.byteLength = bin.length;
  const enc = new TextEncoder().encode(JSON.stringify(json));
  const jLen = (enc.length + 3) & ~3, bLen = (bin.length + 3) & ~3;
  const out = new Uint8Array(12 + 8 + jLen + 8 + bLen);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, 0x46546C67, true); dv.setUint32(4, 2, true); dv.setUint32(8, out.length, true);
  dv.setUint32(12, jLen, true); dv.setUint32(16, 0x4E4F534A, true);
  out.fill(0x20, 20, 20 + jLen); out.set(enc, 20);
  const o = 20 + jLen;
  dv.setUint32(o, bLen, true); dv.setUint32(o + 4, 0x004E4942, true);
  out.set(bin, o + 8);
  return out.buffer;
}

function mergeGeos(list) {
  const pos = [], nor = [], idx = [];
  let base = 0;
  for (const g of list) {
    const p = g.attributes.position, n = g.attributes.normal;
    for (let i = 0; i < p.count; i++) { pos.push(p.getX(i), p.getY(i), p.getZ(i)); nor.push(n.getX(i), n.getY(i), n.getZ(i)); }
    if (g.index) for (let i = 0; i < g.index.count; i++) idx.push(g.index.getX(i) + base); else for (let i = 0; i < p.count; i++) idx.push(i + base);
    base += p.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.setIndex(idx);
  return out;
}

/**
 * Liveries are painted in "arc from the roof centre-line x car length" space
 * (same as the lofted bodies). Approximate that arc for an arbitrary shell:
 * across the top it is |x|, down the sides it adds the drop from the top.
 */
function addLiveryUV(g) {
  const p = g.attributes.position, n = p.count;
  const BINS = 80;
  let zmin = Infinity, zmax = -Infinity;
  for (let i = 0; i < n; i++) { const z = p.getZ(i); if (z < zmin) zmin = z; if (z > zmax) zmax = z; }
  const top = new Float32Array(BINS).fill(-Infinity), half = new Float32Array(BINS);
  const bin = z => Math.min(BINS - 1, Math.max(0, Math.floor((z - zmin) / (zmax - zmin) * BINS)));
  for (let i = 0; i < n; i++) {
    const b = bin(p.getZ(i));
    top[b] = Math.max(top[b], p.getY(i));
    half[b] = Math.max(half[b], Math.abs(p.getX(i)));
  }
  // shoulder height per slice: highest point on the outer 20% of the width. Using the shoulder
  // rather than the roof keeps the side arc smooth along the car (big decimated door triangles
  // span the cabin and the hood, so a roof-based arc jumps across them and smears the decals).
  const sh = new Float32Array(BINS).fill(-Infinity);
  for (let i = 0; i < n; i++) { const b = bin(p.getZ(i)); if (Math.abs(p.getX(i)) > half[b] * 0.8) sh[b] = Math.max(sh[b], p.getY(i)); }
  const H = new Float32Array(BINS);
  for (let b = 0; b < BINS; b++) {
    let s = 0, c = 0;
    for (let k = Math.max(0, b - 3); k <= Math.min(BINS - 1, b + 3); k++) if (sh[k] > -Infinity) { s += sh[k]; c++; }
    H[b] = c ? s / c : top[b];
  }
  const uv = new Float32Array(n * 2), nrm = g.attributes.normal;
  for (let i = 0; i < n; i++) {
    const x = Math.abs(p.getX(i)), y = p.getY(i), z = p.getZ(i), b = bin(z);
    let arc = Math.min(x, half[b] * 0.9) + Math.max(0, H[b] - y) + Math.max(0, x - half[b] * 0.9);
    // flat nose / tail faces below the shoulder: keep stripes off them (they would smear into blobs)
    if (Math.abs(nrm.getZ(i)) > 0.75 && y < H[b] - 0.06) arc = 2.5;
    uv[i * 2] = arc / 2.6;
    uv[i * 2 + 1] = (z + 3) / 6;
  }
  g.userData.side = { H, half, bin };
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}

/** a wing is seen from above: stripes run straight across it by |x| */
function wingUV(g) {
  const p = g.attributes.position, uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) { uv[i * 2] = Math.abs(p.getX(i)) / 2.6; uv[i * 2 + 1] = (p.getZ(i) + 3) / 6; }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}

/** what the body looks like across the side: used to place the race-number roundel */
export function modelSideArc(id) {
  const m = loaded[id];
  if (!m || !m.cats.paint) return null;
  return m.sideArc ??= (() => {
    // arc at mid-door: from the shoulder line ~0.33 m down the side, middle of the car
    const { half, bin } = m.cats.paint.userData.side, k = bin(0);
    return half[k] * 0.9 + 0.33;
  })();
}

/**
 * Height / width profile of a model along its length, in the car frame
 * (fit offset applied): used to put the equipment parts on the real surface.
 */
export function modelProfile(id, fit = {}) {
  const m = loaded[id];
  if (!m) return null;
  const key = 'prof' + (fit.z || 0) + (fit.y || 0) + (fit.s || 1);
  return m[key] ??= (() => {
    const s = fit.s || 1, oy = fit.y || 0, oz = fit.z || 0;
    let zmin = Infinity, zmax = -Infinity;
    const geos = ['paint', 'glass', 'black', 'trim', 'chrome'].map(k => m.cats[k]).filter(Boolean);
    for (const g of geos) { const p = g.attributes.position; for (let i = 0; i < p.count; i++) { const z = p.getZ(i) * s + oz; zmin = Math.min(zmin, z); zmax = Math.max(zmax, z); } }
    const BINS = 96, top = new Float32Array(BINS).fill(-Infinity), bot = new Float32Array(BINS).fill(Infinity), half = new Float32Array(BINS);
    const bin = z => Math.min(BINS - 1, Math.max(0, Math.floor((z - zmin) / (zmax - zmin) * BINS)));
    for (const g of geos) {
      const p = g.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const b = bin(p.getZ(i) * s + oz), y = p.getY(i) * s + oy;
        if (y > top[b]) top[b] = y;
        if (y < bot[b]) bot[b] = y;
        half[b] = Math.max(half[b], Math.abs(p.getX(i) * s));
      }
    }
    const at = arr => z => arr[bin(z)];
    return { zmin, zmax, top: at(top), bot: at(bot), half: at(half) };
  })();
}
