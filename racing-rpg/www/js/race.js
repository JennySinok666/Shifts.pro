// ============================================================
//  Race engine: semi-automatic driving (lanes + nitro), power-ups,
//  arcade physics, AI opponents, HUD
// ============================================================
import * as THREE from '../vendor/three.min.js';
import { Track, ROAD_W, OFFROAD } from './track.js';
import { buildCar, animateCar, blobTexture } from './carModel.js';
import { CARS, BRANDS, SLOT_IDS, RARITIES } from './data.js';
import { aiStats, aiFx, genItem, pick, rand } from './state.js';
import { sfx, engineStart, engineSet, engineStop } from './audio.js';
import { renderFrame, gfx } from './post.js';
import { M } from './look.js';

// nitro can only be (re)engaged once the tank is back above this level
export const NITRO_MIN = 25;
const SUBSTEPS = 2;
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
// 2D helpers (x, z plane). Rotating heading h by w moves offset r with velocity w*(r.z, -r.x)
const crossK = (rx, rz, nx, nz) => rz * nx - rx * nz;

const AI_NAMES = ['Blaze', 'Kira', 'Rook', 'Viper', 'Nova', 'Tank', 'Juno', 'Moss', 'Echo', 'Rex', 'Pixel', 'Duke'];
const AI_PAINTS = ['#ff7a00', '#00c2a8', '#8f5bff', '#e3e3e3', '#ff2e63', '#39d353', '#ffd000', '#4d96ff'];

// stats saturate: every point helps, but no build can push the car past what it can handle
const sat = (v, k = 140) => 1 - Math.exp(-Math.max(0, v || 0) / k);

// three lanes; the driver picks the lane, the car steers, brakes and accelerates by itself
export const LANES = [-5.2, 0, 5.2];

export const POWERUPS = {
  missile:  { icon: '🚀', name: 'Missile',       w: [2, 4] },   // weights: [leading, at the back]
  slow:     { icon: '🐌', name: 'Time Warp',     w: [0.5, 2.5] },
  infnitro: { icon: '♾️', name: 'Endless Nitro', w: [1, 2.5] },
  shield:   { icon: '🛡️', name: 'Shield',        w: [3, 1] },
  boost:    { icon: '⚡', name: 'Mega Boost',    w: [1.5, 3] },
  oil:      { icon: '🛢️', name: 'Oil Slick',     w: [3, 0.5] },
};
const STRONG = new Set(['missile', 'slow', 'infnitro', 'boost']);

function derive(raw, fx = {}) {
  const s = k => sat(raw[k]);
  return {
    top: (36 + 34 * s('speed')) * (1 + Math.min(20, fx.topSpeedPct || 0) / 100),
    accel: 8 + 10 * s('accel'),
    turn: 1.6 + 0.8 * s('handling'),
    corner: 0.85 + 0.4 * s('handling'), // how fast the car can take a corner
    scrub: 0.1 - 0.06 * s('handling'),
    grip: 8 + 8 * s('handling'),
    nitroDrain: 100 / (2.8 + 3.4 * s('nitro')),
    nitroPower: 1 + (0.2 + 0.16 * s('nitro')) * (1 + Math.min(80, fx.nitroPowerPct || 0) / 100),
    offroad: 0.5 + 0.5 * Math.min(1, (fx.offroadResist || 0) / 100),
    fx,
  };
}

export class Race {
  constructor(renderer, event, player, hooks) {
    this.renderer = renderer;
    this.event = event;
    this.hooks = hooks; // { onFinish(result), onQuit() }
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(62, 1, 0.5, 2000);
    this.track = new Track(event.seed, event.theme, event.layout);
    this.track.buildScene(this.scene, renderer);
    this.time = 0;
    this.raceTime = 0;
    this.countdown = 3.6;
    this.finishOrder = [];
    this.cars = [];
    this.input = { left: 0, right: 0, brake: 0, nitro: 0 };
    this.paused = false;
    this.done = false;

    // --- player ---
    const pc = this.makeCar({
      name: 'You', isPlayer: true, body: player.body, mass: player.mass, paint: player.paint, items: player.items, livery: player.livery,
      stats: player.stats, fx: player.fx,
    });
    // --- AI ---
    const names = [...AI_NAMES].sort(() => Math.random() - 0.5);
    for (let i = 0; i < event.opponents; i++) {
      // opponents drive cars that fit the event tier
      const car = pick(CARS.filter(c => (c.starter ? 1 : c.unlock) <= Math.max(3, event.level + 2)));
      const items = {};
      // AI cars show some random gear too
      for (const s of SLOT_IDS) if (Math.random() < 0.3 + event.level * 0.04) {
        const rIdx = Math.min(4, Math.floor(Math.random() * (1 + event.level / 4)));
        items[s] = genItem(event.level, RARITIES[rIdx].id, s, pick(BRANDS.filter(b => b.source === 'all')).id);
      }
      this.makeCar({
        name: names[i], isPlayer: false, body: car.body, mass: car.mass, paint: pick(AI_PAINTS), items,
        livery: Math.random() < 0.6 ? { type: pick(['twin', 'wide', 'side', 'race', 'race', 'tone']), num: 2 + Math.floor(Math.random() * 97) } : null,
        stats: aiStats(event, car.base, player.stats), fx: aiFx(event),
      });
    }
    this.player = pc;
    if (event.theme === 'neon') {
      // real headlight beam for the player car at night
      const hl = new THREE.SpotLight(0xfff4e0, 60, 70, 0.5, 0.5, 1.2);
      hl.position.set(0, 0.8, 2.0);
      hl.target.position.set(0, 0, 20);
      pc.mesh.add(hl, hl.target);
    }

    // grid: player starts at the back (classic RPG underdog)
    const order = [...this.cars.filter(c => !c.isPlayer), pc];
    order.forEach((c, i) => {
      const row = Math.floor(i / 2), col = i % 2 ? 1 : -1;
      const along = this.track.length - 12 - row * 9;
      const idx = along / this.track.spacing;
      const p = this.track.pointAt(idx, col * 3.6);
      c.lane = col < 0 ? 0 : 2; c.laneOff = col * 3.6;
      c.x = p.x; c.z = p.z;
      const t = this.track.tan[this.track.wrap(Math.round(idx))];
      c.heading = Math.atan2(t.x, t.z);
      const pr = this.track.project(c.x, c.z);
      c.idx = pr.idx; c.along = pr.along; c.prevAlong = pr.along;
      c.lap = 0;
    });

    this.setupParticles();
    this.setupPowerups();
    this.buildHud();
    this.el.cd.textContent = '3';
    this.feed('◀ ▶ change lanes · 🔥 hold for nitro · ❓ grab boxes, tap ITEM to use');
    this.bindKeys();
    this.updateCamera(1, true);
  }

  makeCar(o) {
    const mesh = buildCar(o.body, o.paint, o.items, o.livery);
    this.scene.add(mesh);
    const d = derive(o.stats, o.fx);
    const def = mesh.userData.def;
    const mass = (o.mass || 1.6) * (d.fx.bumpResist ? 1.8 : 1);
    const hl = (def.front - def.rear) / 2, hw = def.halfW;
    const car = {
      ...o, mesh, d,
      x: 0, z: 0, heading: 0, speed: 0, steer: 0, drift: 0,
      vx: 0, vz: 0, yawRate: 0, latSpeed: 0,
      mass, inertia: mass * (hl * hl + hw * hw) / 3,
      hl, hw, cOff: (def.front + def.rear) / 2,
      // tall cars (4x4, trucks) get a higher chase cam so they don't hide the road
      camLift: Math.max(0, new THREE.Box3().setFromObject(mesh).max.y - 1.45) * 0.9,
      roll: 0, pitch: 0, rollV: 0, pitchV: 0, bumpY: 0,
      nitro: o.isPlayer ? 50 : 40, nitroOn: false, needRelease: false, launchT: 0,
      idx: 0, along: 0, prevAlong: 0, lap: 0, finished: false, finishTime: 0,
      ai: { timer: rand(1, 3), skill: rand(0.95, 1.02), nitroAt: rand(30, 80), itemT: 0, nitro: false },
      lane: 1, laneOff: 0, lat: 0, items: [], slowT: 0, stunT: 0, shieldT: 0, infT: 0, megaT: 0, cornerT: 9, place: 1,
      bumpCd: 0, wallCd: 0, slip: 0, prevLong: 0,
    };
    // brake lights: own copy of the shared taillight material so only this car lights up
    const tailShared = M.taillight();
    mesh.traverse(o => {
      if (o.material !== tailShared) return;
      if (!car.tail) { car.tail = tailShared.clone(); car.tail.userData = {}; }
      o.material = car.tail;
    });
    // nitro flames at exhausts: outer flame, white-hot core and a glow sprite (all HDR -> bloom)
    car.flames = mesh.userData.exhausts.map(p => {
      const f = new THREE.Group();
      const add = (geo, col, op) => { const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: op, blending: THREE.AdditiveBlending, depthWrite: false, fog: false })); f.add(m); return m; };
      f.userData.outer = add(new THREE.ConeGeometry(0.17, 1.3, 10, 1, true).rotateX(-Math.PI / 2).translate(0, 0, -0.65), new THREE.Color(0.4, 1.2, 3.0), 0.75);
      f.userData.mid = add(new THREE.ConeGeometry(0.12, 0.9, 10, 1, true).rotateX(-Math.PI / 2).translate(0, 0, -0.45), new THREE.Color(1.2, 1.6, 3.2), 0.8);
      add(new THREE.ConeGeometry(0.06, 0.45, 8).rotateX(-Math.PI / 2).translate(0, 0, -0.22), new THREE.Color(4, 4, 4), 1);
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: blobTexture(), color: new THREE.Color(1.5, 2.2, 4), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
      glow.scale.setScalar(1.1); glow.position.z = -0.15; f.add(glow); f.userData.glow = glow;
      f.position.copy(p);
      f.visible = false;
      mesh.userData.chassis.add(f);
      return f;
    });
    this.cars.push(car);
    return car;
  }

  // ---------------- power-ups ----------------
  setupPowerups() {
    const tr = this.track;
    this.projectiles = []; this.hazards = []; this.boxes = []; this.roll = 0; this.emojiTex = {};
    // item boxes: a row across all lanes every ~240 m
    const cv = document.createElement('canvas'); cv.width = cv.height = 128;
    const x = cv.getContext('2d');
    const g = x.createLinearGradient(0, 0, 128, 128); g.addColorStop(0, '#7a5cff'); g.addColorStop(1, '#22d3ff');
    x.fillStyle = g; x.fillRect(0, 0, 128, 128);
    x.strokeStyle = '#fff'; x.lineWidth = 10; x.strokeRect(5, 5, 118, 118);
    x.fillStyle = '#fff'; x.font = 'bold 92px Arial'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('?', 64, 70);
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.MeshStandardMaterial({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.9, transparent: true, opacity: 0.88, roughness: 0.25 });
    const geo = new THREE.BoxGeometry(1.25, 1.25, 1.25);
    for (let a = 150; a < tr.length - 80; a += 240) {
      const idx = a / tr.spacing;
      for (const lat of LANES) {
        const p = tr.pointAt(idx, lat);
        const m = new THREE.Mesh(geo, mat);
        m.position.set(p.x, 1.1, p.z); m.castShadow = true;
        m.rotation.set(0.5, Math.random() * 6, 0.3);
        this.scene.add(m);
        this.boxes.push({ x: p.x, z: p.z, cd: 0, mesh: m, ph: Math.random() * 6 });
      }
    }
    // shield bubbles and status icons per car
    for (const c of this.cars) {
      const sh = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), new THREE.MeshBasicMaterial({
        color: new THREE.Color(0.5, 1.4, 2.6), transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false }));
      sh.scale.set(c.hw + 0.6, 1.1, c.hl + 0.7); sh.position.set(0, 0.7, c.cOff); sh.visible = false;
      c.mesh.add(sh); c.shieldMesh = sh;
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthWrite: false, fog: false }));
      sp.scale.setScalar(1.3); sp.position.set(0, 2.6 + c.camLift, c.cOff); sp.visible = false;
      c.mesh.add(sp); c.statusSprite = sp; c.statusIcon = '';
    }
  }

  emoji(ch) {
    if (!this.emojiTex[ch]) {
      const cv = document.createElement('canvas'); cv.width = cv.height = 96;
      const x = cv.getContext('2d');
      x.font = '72px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';
      x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(ch, 48, 54);
      const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace;
      this.emojiTex[ch] = t;
    }
    return this.emojiTex[ch];
  }

  /** pick a power-up: cars at the back get the strong ones, Box Magnet improves the odds */
  rollPowerup(c) {
    const n = this.cars.length, pos = n > 1 ? (c.place - 1) / (n - 1) : 0;
    const luck = c.d.fx.itemLuck || 0;
    const ids = Object.keys(POWERUPS);
    const w = ids.map(id => { const [a, b] = POWERUPS[id].w; return (a + (b - a) * pos) * (STRONG.has(id) ? 1 + 0.35 * luck : 1); });
    let r = Math.random() * w.reduce((x, y) => x + y, 0);
    for (let i = 0; i < ids.length; i++) { r -= w[i]; if (r <= 0) return ids[i]; }
    return ids[0];
  }
  giveItem(c, id = this.rollPowerup(c)) {
    if (c.items.length >= 1 + (c.d.fx.itemSlots || 0)) return;
    c.items.push(id);
    if (c.isPlayer) { this.roll = 0.7; sfx('loot'); }
    else c.ai.itemT = rand(0.6, 3);
  }

  feed(msg) {
    const el = document.createElement('div');
    el.className = 'feed-msg'; el.textContent = msg;
    this.el.feed.prepend(el);
    while (this.el.feed.children.length > 3) this.el.feed.lastChild.remove();
    setTimeout(() => el.remove(), 2600);
  }

  useItem(c) {
    const id = c.items.shift();
    if (!id) return;
    const P = POWERUPS[id], who = c.isPlayer ? 'You' : c.name;
    if (c.isPlayer) sfx('equip');
    if (id === 'missile') {
      // at the car one place ahead; the leader fires backwards at second place
      const target = this.order[c.place - 2] || this.order[c.place];
      if (!target) return;
      const m = new THREE.Group();
      m.add(new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 1.1, 10).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xeeeeee, metalness: 0.6, roughness: 0.3 })));
      const nose = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.4, 10).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xff2a2a, emissive: 0x550000 }));
      nose.position.z = 0.75; m.add(nose);
      const fl = new THREE.Sprite(new THREE.SpriteMaterial({ map: blobTexture(), color: new THREE.Color(4, 1.6, 0.4), blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
      fl.scale.setScalar(1.4); fl.position.z = -0.7; m.add(fl);
      m.position.set(c.x, 1.0, c.z);
      this.scene.add(m);
      this.projectiles.push({ x: c.x, z: c.z, h: c.heading, owner: c, target, t: 0, mesh: m, v: Math.max(70, c.speed + 35) });
      if (c.isPlayer) this.feed(`🚀 Missile fired at ${target.isPlayer ? 'you' : target.name}!`);
      else if (target.isPlayer) this.feed(`⚠️ ${c.name} fired a missile at you!`);
    } else if (id === 'slow') {
      for (const o of this.cars) if (o !== c) this.hit(o, 'slow', c);
      this.feed(c.isPlayer ? '🐌 Time Warp! Everyone else slows down' : `🐌 ${c.name} slowed everyone down!`);
    } else if (id === 'infnitro') {
      c.infT = 10; c.nitro = 100;
      if (c.isPlayer) this.feed('♾️ Endless nitro for 10 seconds!');
      else if (c.place < this.player.place) this.feed(`♾️ ${c.name} has endless nitro`);
    } else if (id === 'shield') {
      c.shieldT = 8;
      if (c.isPlayer) this.feed('🛡️ Shield up!');
    } else if (id === 'boost') {
      c.megaT = 3; if (c.isPlayer) sfx('nitro');
      if (c.isPlayer) this.feed('⚡ Mega boost!');
    } else if (id === 'oil') {
      const b = -(c.hl + 3.5);
      const m = new THREE.Mesh(new THREE.CircleGeometry(1.9, 24).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x050505, roughness: 0.05, metalness: 0.4, transparent: true, opacity: 0.92 }));
      const x = c.x + Math.sin(c.heading) * b, z = c.z + Math.cos(c.heading) * b;
      m.position.set(x, 0.04, z); this.scene.add(m);
      this.hazards.push({ x, z, owner: c, t: 25, mesh: m });
      if (c.isPlayer) this.feed('🛢️ Oil slick dropped');
    }
    void who; void P;
  }

  /** an attack lands on car o (shield blocks it, armor softens it) */
  hit(o, kind, from) {
    if (o.finished) return;
    if (o.shieldT > 0) {
      o.shieldT = 0;
      if (o.isPlayer) this.feed('🛡️ Your shield blocked it!');
      else if (from.isPlayer && kind !== 'slow') this.feed(`🛡️ ${o.name}'s shield blocked it`);
      return;
    }
    const k = 1 - Math.min(0.8, (o.d.fx.armor || 0) / 100);
    if (kind === 'slow') { o.slowT = 3 * k; if (o.isPlayer) this.shake = 0.15; return; }
    const spin = (Math.random() < 0.5 ? -1 : 1);
    if (kind === 'missile') {
      o.stunT = 1.5 * k;
      o.vx *= 0.35 + 0.4 * (1 - k); o.vz *= 0.35 + 0.4 * (1 - k);
      o.yawRate = clamp(o.yawRate + spin * 3 * k, -3.5, 3.5);
      this.spark(o.x, 1, o.z, 24, 0, 0);
      for (let i = 0; i < 6; i++) this.puff(o.x + rand(-1, 1), 0.8 + Math.random(), o.z + rand(-1, 1), i < 3 ? 0xff7a1a : 0x555555, 2.4, 0.9);
      if (o.isPlayer) { this.shake = 0.9; sfx('bump'); this.feed(`💥 ${from.name} hit you with a missile!`); }
      else if (from.isPlayer) { sfx('bump'); this.feed(`🎯 Direct hit on ${o.name}!`); }
    } else if (kind === 'oil') {
      o.stunT = 1.1 * k;
      o.yawRate = clamp(o.yawRate + spin * 3.2 * k, -3.5, 3.5);
      if (o.isPlayer) { this.shake = 0.4; sfx('bump'); this.feed(from.isPlayer ? '🛢️ You slid on your own oil!' : `🛢️ You hit ${from.name}'s oil!`); }
      else if (from.isPlayer) this.feed(`🛢️ ${o.name} slid on your oil!`);
    }
  }

  updatePowerups(dt, racing) {
    const t = this.time;
    for (const b of this.boxes) {
      if (b.cd > 0) {
        b.cd -= dt;
        b.mesh.visible = b.cd <= 0.5;
        if (b.mesh.visible) b.mesh.scale.setScalar(1 - b.cd * 2);
      }
      b.mesh.rotation.y += dt * 1.8;
      b.mesh.position.y = 1.15 + Math.sin(t * 2.6 + b.ph) * 0.15;
      if (!racing || b.cd > 0) continue;
      for (const c of this.cars) {
        if ((c.x - b.x) ** 2 + (c.z - b.z) ** 2 > 3.6) continue;
        b.cd = 4; b.mesh.visible = false;
        this.spark(b.x, 1.1, b.z, 8, c.vx, c.vz);
        if (!c.finished) this.giveItem(c);
        break;
      }
    }
    if (this.roll > 0) this.roll -= dt;
    // missiles home in on their target
    for (const p of this.projectiles) {
      p.t += dt;
      const tg = p.target, dx = tg.x - p.x, dz = tg.z - p.z, dist = Math.hypot(dx, dz);
      const want = Math.atan2(dx, dz);
      let dh = Math.atan2(Math.sin(want - p.h), Math.cos(want - p.h));
      p.h += clamp(dh, -6 * dt, 6 * dt);
      p.v = Math.max(p.v, tg.speed + 25);
      p.x += Math.sin(p.h) * p.v * dt; p.z += Math.cos(p.h) * p.v * dt;
      p.mesh.position.set(p.x, 1.0, p.z); p.mesh.rotation.y = p.h;
      if (Math.random() < 0.8) this.puff(p.x, 1.0, p.z, 0xcccccc, 0.9, 0.5);
      if (dist < 2.4) { p.dead = true; this.hit(tg, 'missile', p.owner); }
      else if (p.t > 9) p.dead = true;
    }
    this.projectiles = this.projectiles.filter(p => { if (p.dead) { this.scene.remove(p.mesh); p.mesh.traverse(o => o.geometry && o.geometry.dispose()); } return !p.dead; });
    // oil slicks
    for (const h of this.hazards) {
      h.t -= dt;
      for (const c of this.cars) {
        if (c.stunT > 0 || (h.owner === c && h.t > 23.5)) continue;
        if ((c.x - h.x) ** 2 + (c.z - h.z) ** 2 < 3.4) { this.hit(c, 'oil', h.owner); h.t = Math.min(h.t, 0.4); }
      }
      if (h.t <= 0) { this.scene.remove(h.mesh); h.mesh.geometry.dispose(); h.dead = true; }
    }
    this.hazards = this.hazards.filter(h => !h.dead);
    // shields and status icons
    for (const c of this.cars) {
      c.shieldMesh.visible = c.shieldT > 0 && (c.shieldT > 1.5 || Math.sin(t * 25) > 0);
      if (c.shieldMesh.visible) c.shieldMesh.material.opacity = 0.18 + Math.sin(t * 6) * 0.06;
      const ic = c.stunT > 0 ? '💫' : c.slowT > 0 ? '🐌' : c.infT > 0 ? '♾️' : c.megaT > 0 ? '⚡' : '';
      if (ic !== c.statusIcon) {
        c.statusIcon = ic;
        c.statusSprite.visible = !!ic;
        if (ic) { c.statusSprite.material.map = this.emoji(ic); c.statusSprite.material.needsUpdate = true; }
      }
      if (ic) c.statusSprite.position.y = 2.6 + c.camLift + Math.sin(t * 4) * 0.1;
    }
  }

  updateItemHud(p) {
    const el = this.el;
    const ids = Object.keys(POWERUPS);
    const icon = this.roll > 0 ? POWERUPS[ids[Math.floor(this.time * 14) % ids.length]].icon : p.items.length ? POWERUPS[p.items[0]].icon : '?';
    if (el.itemIc.textContent !== icon) el.itemIc.textContent = icon;
    el.item.classList.toggle('empty', !p.items.length);
    el.item.classList.toggle('ready', p.items.length > 0 && this.roll <= 0);
    const second = p.items[1] ? POWERUPS[p.items[1]].icon : '';
    if (el.item2.textContent !== second) el.item2.textContent = second;
  }

  progress(c) { return (c.lap - 1) * this.track.length + c.along; }

  // ---------------- particles ----------------
  setupParticles() {
    this.smoke = [];
    const tex = blobTexture();
    for (let i = 0; i < 60; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, color: 0xffffff, transparent: true, opacity: 0, depthWrite: false }));
      s.visible = false; s.userData = { life: 0 };
      this.scene.add(s);
      this.smoke.push(s);
    }
    this.smokeI = 0;
    // collision sparks
    this.sparks = [];
    const sm = new THREE.SpriteMaterial({ map: tex, color: 0xffb347, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
    for (let i = 0; i < 90; i++) {
      const s = new THREE.Sprite(sm.clone());
      s.visible = false; s.userData = { life: 0, v: new THREE.Vector3() };
      this.scene.add(s);
      this.sparks.push(s);
    }
    this.sparkI = 0;
  }
  spark(x, y, z, n, vx = 0, vz = 0) {
    for (let i = 0; i < n; i++) {
      const s = this.sparks[this.sparkI++ % this.sparks.length];
      s.position.set(x, y, z);
      const u = s.userData;
      u.life = u.max = rand(0.2, 0.5);
      u.v.set(vx * 0.5 + rand(-6, 6), rand(1.5, 5), vz * 0.5 + rand(-6, 6));
      s.material.color.setHSL(rand(0.06, 0.13), 1, rand(0.55, 0.75));
      s.visible = true;
    }
  }
  puff(x, y, z, color = 0xdddddd, size = 1.4, life = 0.8) {
    const s = this.smoke[this.smokeI++ % this.smoke.length];
    s.position.set(x, y, z);
    s.material.color.set(color);
    s.userData = { life, max: life, size, vy: rand(0.5, 1.5) };
    s.visible = true;
  }
  updateParticles(dt) {
    for (const s of this.smoke) {
      if (!s.visible) continue;
      const u = s.userData; u.life -= dt;
      if (u.life <= 0) { s.visible = false; continue; }
      const k = 1 - u.life / u.max;
      s.position.y += u.vy * dt;
      s.scale.setScalar(u.size * (0.6 + k * 1.6));
      s.material.opacity = 0.55 * (1 - k);
    }
    for (const s of this.sparks) {
      if (!s.visible) continue;
      const u = s.userData; u.life -= dt;
      if (u.life <= 0) { s.visible = false; continue; }
      u.v.y -= 18 * dt;
      s.position.addScaledVector(u.v, dt);
      if (s.position.y < 0.05) { s.position.y = 0.05; u.v.y *= -0.3; }
      s.scale.setScalar(0.18 * (u.life / u.max) + 0.05);
      s.material.opacity = u.life / u.max;
    }
  }

  // ---------------- input ----------------
  bindKeys() {
    this._kd = (e) => this.key(e, 1);
    this._ku = (e) => this.key(e, 0);
    window.addEventListener('keydown', this._kd);
    window.addEventListener('keyup', this._ku);
  }
  key(e, v) {
    const k = e.key.toLowerCase();
    if (k === 'arrowleft' || k === 'a') { if (v && !e.repeat) this.changeLane(-1); }
    else if (k === 'arrowright' || k === 'd') { if (v && !e.repeat) this.changeLane(1); }
    else if (k === ' ' || k === 'shift' || k === 'arrowup' || k === 'w') this.input.nitro = v;
    else if (k === 'arrowdown' || k === 's' || k === 'e' || k === 'enter') { if (v && !e.repeat) this.playerItem(); }
    else if (k === 'escape' && v) this.togglePause();
    else return;
    e.preventDefault();
  }
  changeLane(dir) {
    const c = this.player;
    if (this.paused || c.finished || Race.autopilot) return;
    const l = clamp(c.lane + dir, 0, LANES.length - 1);
    if (l !== c.lane) { c.lane = l; sfx('click'); }
  }
  playerItem() {
    if (this.paused || this.countdown > 0.6 || this.roll > 0 || !this.player.items.length) return;
    this.useItem(this.player);
  }

  // ---------------- HUD ----------------
  buildHud() {
    const hud = document.createElement('div');
    hud.className = 'race-hud';
    hud.innerHTML = `
      <div class="hud-top">
        <div class="hud-box hud-pos"><span class="big" data-pos>1</span><span>/${this.cars.length}</span></div>
        <div class="hud-box hud-lap">Lap <b data-lap>1</b>/${this.event.laps}</div>
        <div class="hud-box hud-time" data-time>0:00.0</div>
        <button class="hud-pause" data-pause>❚❚</button>
      </div>
      <canvas class="minimap" width="150" height="150"></canvas>
      <div class="countdown" data-cd></div>
      <div class="toast-race" data-toast></div>
      <div class="hud-speed"><canvas class="gauge" width="300" height="300"></canvas><span data-speed>0</span><small>km/h</small>
      </div>
      <div class="feed" data-feed></div>
      <div class="touch-left">
        <button class="tbtn" data-lane="-1">◀</button>
        <button class="tbtn" data-lane="1">▶</button>
      </div>
      <div class="touch-right">
        <button class="tbtn item empty" data-item><span data-itemic>?</span><small>ITEM</small><i data-item2></i></button>
        <button class="tbtn nitro" data-k="nitro">🔥<br>NITRO</button>
      </div>
      <div class="pause-menu hidden" data-menu>
        <h2>Paused</h2>
        <button class="btn" data-resume>Resume</button>
        <button class="btn ghost" data-quit>Quit race</button>
      </div>`;
    document.getElementById('app').appendChild(hud);
    this.hud = hud;
    const q = s => hud.querySelector(s);
    this.el = { pos: q('[data-pos]'), lap: q('[data-lap]'), time: q('[data-time]'), speed: q('[data-speed]'), cd: q('[data-cd]'), toast: q('[data-toast]'), menu: q('[data-menu]'),
      item: q('[data-item]'), itemIc: q('[data-itemic]'), item2: q('[data-item2]'), feed: q('[data-feed]') };
    hud.querySelectorAll('[data-lane]').forEach(b => b.addEventListener('pointerdown', e => {
      e.preventDefault(); this.changeLane(+b.dataset.lane);
      b.classList.add('on'); setTimeout(() => b.classList.remove('on'), 140);
    }));
    this.el.item.addEventListener('pointerdown', e => { e.preventDefault(); this.playerItem(); });
    hud.querySelectorAll('[data-k]').forEach(b => {
      const k = b.dataset.k;
      const on = (e) => { e.preventDefault(); this.input[k] = 1; b.classList.add('on'); };
      const off = (e) => { e.preventDefault(); this.input[k] = 0; b.classList.remove('on'); };
      b.addEventListener('pointerdown', on);
      b.addEventListener('pointerup', off);
      b.addEventListener('pointercancel', off);
      b.addEventListener('pointerleave', off);
    });
    q('[data-pause]').onclick = () => this.togglePause();
    q('[data-resume]').onclick = () => this.togglePause();
    q('[data-quit]').onclick = () => { this.done = true; this.hooks.onQuit(); };
    // minimap
    this.mmCanvas = q('.minimap');
    this.mmPath = this.track.minimapPath(150);
  }
  togglePause() {
    if (this.done) return;
    this.paused = !this.paused;
    if (this.paused) engineSet(0, false);
    this.el.menu.classList.toggle('hidden', !this.paused);
  }
  toast(msg) {
    this.el.toast.textContent = msg;
    this.el.toast.classList.remove('show'); void this.el.toast.offsetWidth; this.el.toast.classList.add('show');
  }
  drawMinimap() {
    const c = this.mmCanvas.getContext('2d');
    c.clearRect(0, 0, 150, 150);
    c.lineWidth = 6; c.strokeStyle = 'rgba(0,0,0,0.55)'; c.lineJoin = 'round';
    c.beginPath(); this.mmPath.forEach(([x, y], i) => i ? c.lineTo(x, y) : c.moveTo(x, y)); c.closePath(); c.stroke();
    c.lineWidth = 3; c.strokeStyle = '#fff'; c.stroke();
    for (const car of this.cars) {
      const [x, y] = this.track.mm(car.x, car.z);
      c.fillStyle = car.isPlayer ? '#ffe14d' : car.paint;
      c.strokeStyle = '#000'; c.lineWidth = 1.5;
      c.beginPath(); c.arc(x, y, car.isPlayer ? 5 : 3.5, 0, Math.PI * 2); c.fill(); c.stroke();
    }
  }

  // ---------------- simulation ----------------
  update(dt) {
    if (this.paused || this.done) return;
    dt = Math.min(dt, 1 / 20);
    this.time += dt;

    if (this.countdown > 0) {
      const before = Math.ceil(this.countdown - 0.6);
      this.countdown -= dt;
      const n = Math.ceil(this.countdown - 0.6);
      if (n !== before) {
        if (n > 0) { this.el.cd.textContent = n; sfx('beep'); }
        else { this.el.cd.textContent = 'GO!'; sfx('go'); engineStart(); this.onGo(); }
        this.el.cd.classList.remove('pop'); void this.el.cd.offsetWidth; this.el.cd.classList.add('pop');
      }
      if (this.countdown <= 0) this.el.cd.textContent = '';
    }
    const racing = this.countdown <= 0.6;
    if (racing) this.raceTime += dt;
    this.perfWatch(racing);

    this.order = this.standings();
    this.order.forEach((c, i) => { c.place = i + 1; });
    const h = dt / SUBSTEPS;
    for (const c of this.cars) this.controlCar(c, dt, racing);
    this.updatePowerups(dt, racing);
    for (let k = 0; k < SUBSTEPS; k++) {
      for (const c of this.cars) this.integrate(c, h, racing);
      this.collisions();
      for (const c of this.cars) this.walls(c);
    }
    for (const c of this.cars) this.postCar(c, dt, racing);
    this.updateParticles(dt);
    this.updateCamera(dt);
    this.updateHud();
    engineSet(Math.min(1, Math.max(0, this.player.speed) / (this.player.d.top * 1.3)), this.player.boost);
  }

  onGo() {
    for (const c of this.cars) {
      if (c.d.fx.starterItem) this.giveItem(c);
      if (c.isPlayer && c.d.fx.launch) { c.launchT = 1.2 + 0.6 * c.d.fx.launch; this.toast('🚀 Turbo launch!'); }
      else if (!c.isPlayer && Math.random() < 0.3) c.launchT = 0.6;
      else this.setSpeed(c, 2);
    }
  }
  setSpeed(c, v) { c.vx = Math.sin(c.heading) * v; c.vz = Math.cos(c.heading) * v; c.speed = v; }

  /** once per frame: lane choice, autopilot, nitro state machine, power-up effects, targets */
  controlCar(c, dt, racing) {
    const d = c.d, tr = this.track;
    const pr = tr.project(c.x, c.z, c.idx);
    c.idx = pr.idx; c.lat = pr.lateral;
    c.offroad = Math.abs(pr.lateral) > ROAD_W / 2 + 0.6;
    const auto = !c.isPlayer || c.finished || Race.autopilot;
    if (auto && racing) this.aiDecide(c, dt);
    const wantNitro = auto ? c.ai.nitro : !!this.input.nitro;
    const { steerIn, brake, cap } = this.autoDrive(c, dt);
    c.brake = brake; c.cap = cap;
    if (!racing) { c.vx = c.vz = c.speed = 0; c.yawRate = 0; c.nitroOn = false; return; }

    for (const k of ['slowT', 'stunT', 'shieldT', 'infT', 'megaT']) if (c[k] > 0) c[k] -= dt;
    c.steer += (steerIn - c.steer) * Math.min(1, dt * 7);

    // nitro: once engaged it burns until released or empty. When it runs dry the
    // button must be released, and it re-arms only above NITRO_MIN (no flicker pulses).
    if (c.infT > 0) { c.nitro = 100; c.needRelease = false; }
    const was = c.nitroOn;
    if (c.nitroOn) {
      if (!wantNitro || c.nitro <= 0) {
        c.nitroOn = false;
        if (c.nitro <= 0) c.needRelease = true;
      }
    } else if (wantNitro && c.nitro >= this.nitroMin(c) && !c.needRelease) c.nitroOn = true;
    if (!wantNitro) c.needRelease = false;
    if (c.nitroOn && c.infT <= 0) c.nitro = Math.max(0, c.nitro - d.nitroDrain * dt);
    if (c.launchT > 0) c.launchT -= dt;
    c.boost = (c.nitroOn || c.launchT > 0 || c.megaT > 0) && c.stunT <= 0;
    if (c.isPlayer && c.boost && !c.wasBoost) sfx('nitro');
    if (c.isPlayer && wantNitro && !was && !c.nitroOn && c.launchT <= 0 && !c.warnedNitro) {
      c.warnedNitro = true; sfx('bump');
    }
    if (!wantNitro) c.warnedNitro = false;
    c.wasBoost = c.boost;

    // corners: time since the last corner (for corner-exit acceleration) and apex nitro
    const inCorner = tr.curv[c.idx] > 0.3;
    c.cornerT = inCorner ? 0 : c.cornerT + dt;
    let gain = 2.5;
    if (d.fx.nitroRegen) gain += 7 * d.fx.nitroRegen;
    if (inCorner && d.fx.driftNitro) gain += 9 * d.fx.driftNitro;
    if (!c.nitroOn) c.nitro = Math.min(100, c.nitro + gain * dt);
    c.accMul = (c.boost ? 1.9 : 1) * (c.cornerT < 2.5 && d.fx.cornerExit ? 1 + d.fx.cornerExit / 100 : 1);

    // slipstream
    c.slip = 0;
    if (d.fx.slipstream && this.gapAhead(c, c.lat, 18) < 18) c.slip = 0.05 * d.fx.slipstream;
    let target = d.top * (c.boost ? d.nitroPower * (c.megaT > 0 ? 1.12 : 1) : 1) * (c.offroad ? d.offroad : 1) * (1 + c.slip);
    if (!c.isPlayer) target *= c.ai.skill * this.rubber(c);
    if (c.slowT > 0) target *= 0.55;
    if (c.stunT > 0) target *= 0.3;
    target = Math.min(target, cap);
    // traffic: the autopilot will not ram the car right ahead in its lane: change lanes to pass
    const blocker = this.carAhead(c, c.laneOff, 5 + Math.max(0, c.speed) * 0.12);
    if (blocker && !c.boost) target = Math.min(target, Math.max(blocker.speed, 4) + 0.3);
    if (c.finished && c.isPlayer) target *= 0.6;
    c.target = target;
    c.drift = 0;
  }

  /** autopilot: follow the chosen lane, and brake for corners in time */
  autoDrive(c, dt) {
    const tr = this.track, d = c.d;
    const rate = 6.5 * (1 + 0.3 * (d.fx.laneSwitch || 0));
    c.laneOff += clamp(LANES[c.lane] - c.laneOff, -rate * dt, rate * dt);
    const ahead = Math.round((7 + Math.max(0, c.speed) * 0.45) / tr.spacing);
    const tp = tr.pointAt(c.idx + ahead, c.laneOff);
    const desired = Math.atan2(tp.x - c.x, tp.z - c.z);
    const diff = Math.atan2(Math.sin(desired - c.heading), Math.cos(desired - c.heading));
    let steerIn = clamp(-diff * 3.2, -1, 1);
    if (c.stunT > 0) steerIn = clamp(steerIn + Math.sin(this.time * 13) * 0.6, -1, 1); // spinning out
    // corner speed: lateral grip decides the safe speed for each bend ahead
    const aLat = 19 * d.corner * (1 + (d.fx.cornerEntry || 0) / 100);
    const look = 25 + Math.max(0, c.speed) * 1.5;
    let cap = Infinity;
    for (let x = 0; x <= look; x += 6) {
      const i = tr.wrap(c.idx + Math.round(x / tr.spacing));
      const vs = Math.sqrt(aLat * 30 / Math.max(0.02, tr.curv[i]));
      const va = Math.sqrt(vs * vs + 2 * 22 * x);
      if (va < cap) cap = va;
    }
    return { steerIn, brake: c.speed > cap + 2.5 ? 1 : 0, cap };
  }

  /** distance (along the track) to the nearest car ahead around lateral position `lat`, or Infinity */
  gapAhead(c, lat, range) { const o = this.carAhead(c, lat, range); return o ? o._gap : Infinity; }
  carAhead(c, lat, range) {
    const L = this.track.length;
    let best = null, bg = range;
    for (const o of this.cars) {
      if (o === c || Math.abs(o.lat - lat) > 2.3) continue;
      const g = ((o.along - c.along) % L + L) % L;
      if (g > 0.5 && g < bg) { bg = g; best = o; }
    }
    if (best) best._gap = bg;
    return best;
  }
  /** a car beside us in that lane (would block a lane change) */
  laneBusy(c, lat) {
    const L = this.track.length;
    return this.cars.some(o => {
      if (o === c || Math.abs(o.lat - lat) > 2.3) return false;
      const g = (((o.along - c.along) % L) + L * 1.5) % L - L / 2;
      return g > -5 && g < 4;
    });
  }

  /** AI (and test autopilot) decisions: lane, nitro and power-ups */
  aiDecide(c, dt) {
    const ai = c.ai;
    ai.timer -= dt;
    const blocked = this.gapAhead(c, LANES[c.lane], 24) < 24;
    if ((blocked && ai.timer < 2.2) || ai.timer <= 0) {
      let best = c.lane, bs = -Infinity;
      for (let l = 0; l < LANES.length; l++) {
        if (Math.abs(l - c.lane) > 1 || (l !== c.lane && this.laneBusy(c, LANES[l]))) continue;
        const sc = Math.min(45, this.gapAhead(c, LANES[l], 45)) + (l === c.lane ? 4 : 0) + Math.random() * 6;
        if (sc > bs) { bs = sc; best = l; }
      }
      c.lane = best;
      ai.timer = rand(1.8, 4.5);
    }
    // nitro on straights; save it for later on the twisty bits
    const straight = c.cap > c.d.top * 1.25;
    if (!c.nitroOn) {
      ai.nitro = c.nitro > ai.nitroAt && straight;
      if (ai.nitro) ai.nitroAt = rand(30, 85);
    } else ai.nitro = c.cap > c.speed * 1.1;
    // power-ups
    if (c.items.length) {
      ai.itemT -= dt;
      if (ai.itemT <= 0) {
        if (this.aiWantsItem(c, c.items[0])) this.useItem(c);
        else ai.itemT = 0.4;
      }
    }
  }
  aiWantsItem(c, id) {
    const L = this.track.length, waited = -c.ai.itemT;
    if (id === 'boost' || id === 'infnitro') return c.cap > c.d.top * 1.2 || waited > 6;
    if (id === 'oil') return this.cars.some(o => o !== c && ((c.along - o.along) % L + L) % L < 30) || waited > 8;
    if (id === 'missile') return c.place > 1 || this.cars.some(o => o !== c && ((c.along - o.along) % L + L) % L < 60) || waited > 8;
    if (id === 'shield') return this.projectiles.some(p => p.target === c) || waited > 5;
    return true;
  }

  nitroMin(c) { return Math.max(5, NITRO_MIN - (c.d.fx.nitroMin || 0)); }

  /** physics substep: velocity-vector car with lateral grip and free yaw from impacts */
  integrate(c, dt, racing) {
    if (!racing) return;
    const d = c.d;
    let fx = Math.sin(c.heading), fz = Math.cos(c.heading);
    let sx = fz, sz = -fx; // side axis
    let vLong = c.vx * fx + c.vz * fz;
    let vLat = c.vx * sx + c.vz * sz;

    // engine / brakes / drag along the heading
    const acc = d.accel * (c.accMul || 1);
    if (c.brake) vLong -= 32 * dt * (vLong > 0 ? 1 : 0.4);
    else if (vLong < c.target) vLong += acc * dt * Math.max(0.12, 1 - vLong / (c.target * 1.08));
    else vLong -= (vLong - c.target) * dt * (c.offroad ? 2.2 : 1.2);
    vLong -= Math.abs(c.steer) * vLong * d.scrub * dt;
    vLong = Math.max(c.brake ? -6 : -2, vLong);

    // steering (kinematic) + yaw from collisions
    // a little steering even when nearly stopped, so a car pinned on a wall can turn away
    const sf = Math.max(c.brake ? 0 : 0.3, clamp(Math.abs(vLong) / 12, 0, 1)) * (1 - 0.22 * Math.min(1, vLong / d.top));
    const steerRate = -c.steer * d.turn * sf * (1 + c.drift * 0.35) * Math.sign(vLong || 1);
    c.yawRate *= Math.exp(-4.5 * dt);
    const dh = (steerRate + c.yawRate) * dt;
    c.heading += dh;
    // tyres carry most of the velocity through the turn; the rest becomes slide
    const carry = c.offroad ? 0.7 : 0.88 - 0.4 * c.drift;
    const rot = steerRate * dt * carry;
    fx = Math.sin(c.heading), fz = Math.cos(c.heading); sx = fz; sz = -fx;
    // rotate the (long, lat) pair by the un-carried part
    const keep = dh - rot;
    const cl = Math.cos(keep), sl = Math.sin(keep);
    const nl = vLong * cl - vLat * sl, nt = vLong * sl + vLat * cl;
    vLong = nl; vLat = nt;
    // lateral grip
    let grip = d.grip * (c.offroad ? 0.55 : 1) * (1 - 0.6 * c.drift);
    vLat *= Math.exp(-grip * dt);

    c.vx = fx * vLong + sx * vLat;
    c.vz = fz * vLong + sz * vLat;
    c.x += c.vx * dt;
    c.z += c.vz * dt;
    c.speed = vLong;
    c.latSpeed = vLat;
    c.turnRate = steerRate + c.yawRate;
  }

  /** corners of the car's box (world space) */
  corners(c) {
    const fx = Math.sin(c.heading), fz = Math.cos(c.heading), sx = fz, sz = -fx;
    const cx = c.x + fx * c.cOff, cz = c.z + fz * c.cOff;
    const out = [];
    for (const [a, b] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      out.push([cx + fx * c.hl * a + sx * c.hw * b, cz + fz * c.hl * a + sz * c.hw * b]);
    }
    return out;
  }

  /** apply impulse (jx,jz) at world point (px,pz) */
  impulse(c, jx, jz, px, pz, yawScale = 1) {
    c.vx += jx / c.mass; c.vz += jz / c.mass;
    const rx = px - c.x, rz = pz - c.z;
    c.yawRate = clamp(c.yawRate + yawScale * crossK(rx, rz, jx, jz) / c.inertia, -3.5, 3.5);
  }
  pointVel(c, px, pz) {
    const rx = px - c.x, rz = pz - c.z;
    return [c.vx + c.yawRate * rz, c.vz - c.yawRate * rx];
  }

  walls(c) {
    const tr = this.track;
    const lim = ROAD_W / 2 + OFFROAD - 1.1;
    let worst = 0, wp = null, ws = 0, wi = 0;
    for (const [px, pz] of this.corners(c)) {
      const pr = tr.project(px, pz, c.idx);
      const pen = Math.abs(pr.lateral) - lim;
      if (pen > worst) { worst = pen; wp = [px, pz]; ws = Math.sign(pr.lateral); wi = pr.idx; }
    }
    if (!wp) return;
    const n = tr.nrm[wi];
    const nx = -n.x * ws, nz = -n.z * ws; // wall normal, pointing back to the road
    c.x += nx * worst; c.z += nz * worst;
    // nose pointing into the wall: gently yaw back along the track (arcade assist)
    const t = tr.tan[wi], th = Math.atan2(t.x, t.z);
    const diff = Math.atan2(Math.sin(th - c.heading), Math.cos(th - c.heading));
    if (Math.abs(diff) < Math.PI / 2 && (Math.sin(c.heading) * nx + Math.cos(c.heading) * nz) < 0) c.yawRate += diff * 0.6;
    const [pvx, pvz] = this.pointVel(c, wp[0], wp[1]);
    const vn = pvx * nx + pvz * nz;
    if (vn >= 0) return;
    const rx = wp[0] - c.x, rz = wp[1] - c.z;
    const k = crossK(rx, rz, nx, nz);
    const soft = c.d.fx.wallResist;
    const e = soft ? 0.12 : 0.25;
    const j = -(1 + e) * vn / (1 / c.mass + k * k / c.inertia);
    // scraping friction along the wall
    const tx = -nz, tz = nx;
    const vt = pvx * tx + pvz * tz;
    const mu = soft ? 0.15 : 0.4;
    const jt = clamp(-vt * c.mass * 0.5, -mu * j, mu * j);
    this.impulse(c, nx * j + tx * jt, nz * j + tz * jt, wp[0], wp[1], 0.7);
    const hit = -vn;
    if (hit > 1.5 && c.wallCd <= 0) {
      c.wallCd = 0.25;
      this.spark(wp[0], 0.5, wp[1], Math.min(14, 3 + hit * 0.8), c.vx, c.vz);
      if (c.isPlayer) { sfx('bump'); this.shake = Math.min(0.7, 0.1 + hit * 0.04); }
    } else if (Math.abs(vt) > 8 && Math.random() < 0.3) {
      this.spark(wp[0], 0.4, wp[1], 1, c.vx, c.vz);
    }
  }

  collisions() {
    const cs = this.cars;
    for (let i = 0; i < cs.length; i++) for (let j = i + 1; j < cs.length; j++) {
      const a = cs[i], b = cs[j];
      const dx = b.x - a.x, dz = b.z - a.z;
      const rr = a.hl + b.hl + 0.5;
      if (dx * dx + dz * dz > rr * rr) continue;
      this.boxHit(a, b);
    }
  }

  /** oriented-box SAT test + impulse response with restitution and friction */
  boxHit(a, b) {
    const ax = [[Math.sin(a.heading), Math.cos(a.heading)], [Math.cos(a.heading), -Math.sin(a.heading)]];
    const bx = [[Math.sin(b.heading), Math.cos(b.heading)], [Math.cos(b.heading), -Math.sin(b.heading)]];
    const ca = this.corners(a), cb = this.corners(b);
    let best = Infinity, n = null;
    for (const [nx, nz] of [...ax, ...bx]) {
      let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
      for (const [x, z] of ca) { const p = x * nx + z * nz; if (p < a0) a0 = p; if (p > a1) a1 = p; }
      for (const [x, z] of cb) { const p = x * nx + z * nz; if (p < b0) b0 = p; if (p > b1) b1 = p; }
      const o = Math.min(a1, b1) - Math.max(a0, b0);
      if (o <= 0) return; // separating axis
      if (o < best) {
        best = o;
        const sgn = ((b.x - a.x) * nx + (b.z - a.z) * nz) >= 0 ? 1 : -1;
        n = [nx * sgn, nz * sgn];
      }
    }
    const [nx, nz] = n;
    // contact: deepest corner of b toward a, and of a toward b, averaged
    let pb = cb[0], pbv = Infinity, pa = ca[0], pav = -Infinity;
    for (const p of cb) { const v = p[0] * nx + p[1] * nz; if (v < pbv) { pbv = v; pb = p; } }
    for (const p of ca) { const v = p[0] * nx + p[1] * nz; if (v > pav) { pav = v; pa = p; } }
    const px = (pa[0] + pb[0]) / 2, pz = (pa[1] + pb[1]) / 2;
    // positional correction by inverse mass
    const ima = 1 / a.mass, imb = 1 / b.mass, sum = ima + imb;
    a.x -= nx * best * ima / sum; a.z -= nz * best * ima / sum;
    b.x += nx * best * imb / sum; b.z += nz * best * imb / sum;
    // relative velocity at contact
    const [avx, avz] = this.pointVel(a, px, pz), [bvx, bvz] = this.pointVel(b, px, pz);
    const rvx = bvx - avx, rvz = bvz - avz;
    const vn = rvx * nx + rvz * nz;
    if (vn >= 0) return;
    const ka = crossK(px - a.x, pz - a.z, nx, nz), kb = crossK(px - b.x, pz - b.z, nx, nz);
    const e = 0.3;
    const jn = -(1 + e) * vn / (ima + imb + ka * ka / a.inertia + kb * kb / b.inertia);
    const tx = -nz, tz = nx;
    const vt = rvx * tx + rvz * tz;
    const kta = crossK(px - a.x, pz - a.z, tx, tz), ktb = crossK(px - b.x, pz - b.z, tx, tz);
    const jt = clamp(-vt / (ima + imb + kta * kta / a.inertia + ktb * ktb / b.inertia), -0.4 * jn, 0.4 * jn);
    const Jx = nx * jn + tx * jt, Jz = nz * jn + tz * jt;
    this.impulse(a, -Jx, -Jz, px, pz, 0.8);
    this.impulse(b, Jx, Jz, px, pz, 0.8);
    const hit = -vn;
    if (hit > 1 && (a.bumpCd <= 0 || b.bumpCd <= 0)) {
      a.bumpCd = b.bumpCd = 0.25;
      this.spark(px, 0.6, pz, Math.min(16, 2 + hit), (a.vx + b.vx) / 2, (a.vz + b.vz) / 2);
      if (a.isPlayer || b.isPlayer) { sfx('bump'); this.shake = Math.min(0.8, 0.12 + hit * 0.05); }
    }
  }

  /** once per frame after physics: visuals, suspension, laps */
  postCar(c, dt, racing) {
    const tr = this.track;
    c.wallCd -= dt; c.bumpCd -= dt;
    if (!racing) { animateCar(c.mesh, dt, 0, 0, this.time); this.place(c); return; }

    // effects
    const sliding = Math.abs(c.latSpeed) > 3.5 && c.speed > 8;
    if ((c.drift > 0.5 || sliding) && !c.offroad && Math.random() < 0.7) {
      const back = -1.4;
      this.puff(c.x + Math.sin(c.heading) * back + (Math.random() - 0.5) * 1.6, 0.4, c.z + Math.cos(c.heading) * back, 0xeeeeee, 1.4, 0.7);
    }
    if (c.offroad && Math.hypot(c.vx, c.vz) > 8 && Math.random() < 0.5) {
      const col = { meadow: 0x7a5a3a, desert: 0xe8c27a, snow: 0xffffff, neon: 0x8844ff }[tr.themeId];
      this.puff(c.x - Math.sin(c.heading) * 1.8, 0.3, c.z - Math.cos(c.heading) * 1.8, col, 1.2, 0.6);
    }
    for (const f of c.flames) {
      f.visible = c.boost;
      if (c.boost) {
        const fl = 0.75 + Math.random() * 0.6, launch = c.launchT > 0;
        f.scale.set(0.9 + Math.random() * 0.2, 0.9 + Math.random() * 0.2, fl);
        f.userData.outer.material.color.setRGB(launch ? 3 : 0.4, launch ? 1.2 : 1.2, launch ? 0.3 : 3.0);
        f.userData.mid.material.color.setRGB(launch ? 3.2 : 1.2, launch ? 2 : 1.6, launch ? 0.6 : 3.2);
        f.userData.glow.material.color.setRGB(launch ? 3 : 1.5, launch ? 1.6 : 2.2, launch ? 0.5 : 4);
        f.userData.glow.scale.setScalar(0.9 + Math.random() * 0.5);
      }
    }
    if (c.tail) {
      const braking = c.brake || (c.speed > 3 && c.speed - c.prevLong < -14 * dt);
      const tgt = braking ? 7 : 2.2;
      c.tail.emissiveIntensity += (tgt - c.tail.emissiveIntensity) * Math.min(1, dt * 18);
    }

    // suspension: body rolls with lateral load and pitches with acceleration (damped springs)
    const latAcc = c.speed * (c.turnRate || 0);
    const longAcc = (c.speed - c.prevLong) / Math.max(dt, 1e-3);
    c.prevLong = c.speed;
    const rollT = clamp(latAcc * 0.0028, -0.075, 0.075);
    const pitchT = clamp(-longAcc * 0.0025, -0.06, 0.05);
    c.rollV += ((rollT - c.roll) * 90 - c.rollV * 11) * dt; c.roll += c.rollV * dt;
    c.pitchV += ((pitchT - c.pitch) * 90 - c.pitchV * 11) * dt; c.pitch += c.pitchV * dt;
    const spd = Math.hypot(c.vx, c.vz);
    const bumpAmp = c.offroad ? 0.035 * Math.min(1, spd / 15) * (1 - 0.5 * Math.min(1, (c.d.fx.offroadResist || 0) / 100)) : 0;
    c.bumpY += ((Math.random() - 0.5) * 2 * bumpAmp - c.bumpY) * Math.min(1, dt * 18);

    this.place(c);
    animateCar(c.mesh, dt, c.speed, c.steer, this.time);
    const ch = c.mesh.userData.chassis;
    ch.rotation.z = c.roll + (c.offroad ? c.bumpY * 0.6 : 0);
    ch.rotation.x = c.pitch + (c.offroad ? c.bumpY * 0.4 : 0);
    ch.position.y = (ch.userData.baseY ??= ch.position.y) + c.bumpY;

    // laps
    const p3 = tr.project(c.x, c.z, c.idx);
    c.idx = p3.idx;
    c.prevAlong = c.along;
    c.along = p3.along;
    const L = tr.length;
    if (c.prevAlong > L * 0.75 && c.along < L * 0.25) this.lapDone(c);
    else if (c.prevAlong < L * 0.25 && c.along > L * 0.75) c.lap--;
  }

  place(c) {
    c.mesh.position.set(c.x, 0, c.z);
    c.mesh.rotation.y = c.heading;
  }

  lapDone(c) {
    c.lap++;
    if (c.lap > this.event.laps && !c.finished) {
      c.finished = true;
      c.finishTime = this.raceTime;
      this.finishOrder.push(c);
      if (c.isPlayer) this.playerFinished();
    } else if (c.isPlayer && c.lap >= 2) {
      if (c.d.fx.lapRefill) c.nitro = 100;
      this.toast(c.lap === this.event.laps ? '🏁 Final lap!' : `Lap ${c.lap}`);
      sfx('lap');
    }
  }

  playerFinished() {
    const place = this.finishOrder.length;
    this.toast(place === 1 ? '🏆 Victory!' : `You finished P${place}`);
    sfx(place === 1 ? 'win' : 'lap');
    setTimeout(() => {
      if (this.done) return;
      this.done = true;
      // final standings: finished first by order, the rest by progress
      const rest = this.cars.filter(c => !c.finished).sort((a, b) => this.progress(b) - this.progress(a));
      const standings = [...this.finishOrder, ...rest].map(c => ({ name: c.name, isPlayer: c.isPlayer, time: c.finished ? c.finishTime : null }));
      this.hooks.onFinish({ place, standings, time: this.player.finishTime });
    }, 2200);
  }

  standings() {
    return [...this.cars].sort((a, b) => {
      if (a.finished && b.finished) return a.finishTime - b.finishTime;
      if (a.finished) return -1; if (b.finished) return 1;
      return this.progress(b) - this.progress(a);
    });
  }

  rubber(c) {
    const gap = this.progress(c) - this.progress(this.player);
    if (gap > 120) return 0.94;
    if (gap < -120) return 1.06;
    return 1;
  }

  updateCamera(dt, snap = false) {
    const c = this.player;
    const fwdX = Math.sin(c.heading), fwdZ = Math.cos(c.heading);
    // low, tight chase cam that pulls back a little with speed (and more on nitro)
    const sp = clamp(Math.max(0, c.speed) / 60, 0, 1), back = 7.0 + sp * 0.8 + (c.boost ? 0.6 : 0);
    const desired = new THREE.Vector3(c.x - fwdX * back, 2.75 + c.camLift + sp * 0.15, c.z - fwdZ * back);
    if (snap) this.camera.position.copy(desired);
    else this.camera.position.lerp(desired, Math.min(1, dt * 6));
    const look = new THREE.Vector3(c.x + fwdX * 6, 1.05 + c.camLift * 0.5, c.z + fwdZ * 6);
    if (this.shake > 0) {
      this.shake -= dt;
      look.x += (Math.random() - 0.5) * this.shake; look.y += (Math.random() - 0.5) * this.shake;
    }
    this.camera.lookAt(look);
    this.track.followSun(c.x, c.z);
    const fovT = 62 + Math.min(1, Math.max(0, c.speed) / 60) * 10 + (c.boost ? 8 : 0);
    this.camera.fov += (fovT - this.camera.fov) * Math.min(1, dt * 3);
    this.camera.updateProjectionMatrix();
  }

  updateHud() {
    const p = this.player;
    this.el.pos.textContent = p.place;
    this.updateItemHud(p);
    this.el.lap.textContent = Math.min(this.event.laps, Math.max(1, p.lap));
    const kmh = Math.round(Math.max(0, p.speed) * 3.6);
    this.el.speed.textContent = kmh;
    this.drawGauge(kmh, p);
    this.el.time.textContent = fmtTime(this.raceTime);
    this.drawMinimap();
  }

  /** analog speedometer: 0..320 km/h over 240 degrees, red line, nitro arc */
  drawGauge(kmh, p) {
    const cv = this.gaugeCv || (this.gaugeCv = this.hud.querySelector('.gauge'));
    const x = cv.getContext('2d'), S = 300, c = S / 2, R = 132;
    const max = 320, a0 = Math.PI * 0.75, a1 = Math.PI * 2.25;
    const ang = v => a0 + (a1 - a0) * Math.min(1, v / max);
    x.clearRect(0, 0, S, S);
    const g = x.createRadialGradient(c, c, 20, c, c, R + 10);
    g.addColorStop(0, 'rgba(30,34,44,0.92)'); g.addColorStop(1, 'rgba(8,10,14,0.92)');
    x.fillStyle = g; x.beginPath(); x.arc(c, c, R + 10, 0, Math.PI * 2); x.fill();
    x.lineWidth = 4; x.strokeStyle = '#c9ced6'; x.stroke();
    // red zone
    x.lineWidth = 10; x.strokeStyle = '#e0242c'; x.beginPath(); x.arc(c, c, R - 8, ang(260), a1); x.stroke();
    // nitro arc (inner)
    x.lineWidth = 7; x.strokeStyle = 'rgba(255,255,255,0.12)'; x.beginPath(); x.arc(c, c, R - 34, a0, a1); x.stroke();
    x.strokeStyle = p.nitroOn ? '#ffb020' : p.nitro >= this.nitroMin(p) ? '#40d8ff' : '#777';
    x.beginPath(); x.arc(c, c, R - 34, a0, a0 + (a1 - a0) * p.nitro / 100); x.stroke();
    // re-arm threshold tick + label
    const am = a0 + (a1 - a0) * this.nitroMin(p) / 100;
    x.strokeStyle = '#fff'; x.lineWidth = 3; x.beginPath();
    x.moveTo(c + Math.cos(am) * (R - 41), c + Math.sin(am) * (R - 41)); x.lineTo(c + Math.cos(am) * (R - 27), c + Math.sin(am) * (R - 27)); x.stroke();
    // ticks + numbers
    x.fillStyle = '#fff'; x.font = 'bold 19px Arial'; x.textAlign = 'center'; x.textBaseline = 'middle';
    for (let v = 0; v <= max; v += 10) {
      const a = ang(v), big = v % 40 === 0;
      x.strokeStyle = v >= 260 ? '#ff5a5a' : '#fff'; x.lineWidth = big ? 4 : 2;
      x.beginPath(); x.moveTo(c + Math.cos(a) * (R - (big ? 22 : 14)), c + Math.sin(a) * (R - (big ? 22 : 14))); x.lineTo(c + Math.cos(a) * (R - 2), c + Math.sin(a) * (R - 2)); x.stroke();
      if (big) x.fillText(v, c + Math.cos(a) * (R - 48), c + Math.sin(a) * (R - 48));
    }
    // needle
    this.needle = (this.needle ?? 0) + (kmh - (this.needle ?? 0)) * 0.3;
    const a = ang(this.needle);
    x.strokeStyle = '#ff6a13'; x.lineWidth = 6; x.lineCap = 'round';
    x.beginPath(); x.moveTo(c - Math.cos(a) * 16, c - Math.sin(a) * 16); x.lineTo(c + Math.cos(a) * (R - 18), c + Math.sin(a) * (R - 18)); x.stroke();
    x.fillStyle = '#20242c'; x.beginPath(); x.arc(c, c, 14, 0, Math.PI * 2); x.fill(); x.strokeStyle = '#ff6a13'; x.lineWidth = 3; x.stroke();
  }

  /** if the phone can't keep up, step graphics quality down once per few seconds */
  perfWatch(racing) {
    const now = performance.now();
    if (!racing || Race.autopilot || !this._pf) { this._pf = { t0: now, last: now, n: 0, sum: 0 }; return; }
    const f = this._pf, ft = (now - f.last) / 1000; f.last = now;
    if (now - f.t0 < 1500 || ft > 0.5) return; // skip warm-up and tab switches
    f.n++; f.sum += ft;
    if (f.n >= 90) {
      if (f.sum / f.n > 1 / 28 && gfx.quality !== 'low') {
        gfx.set(gfx.quality === 'high' ? 'medium' : 'low');
        this.toast('⚙️ Graphics adjusted for performance');
      }
      this._pf = { t0: now, last: now, n: 0, sum: 0 };
    }
  }

  resize(w, h) { this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); }
  render() {
    const p = this.player;
    // speed blur grows with speed and kicks in hard on nitro
    const sp = Math.max(0, p.speed) / Math.max(30, p.d.top);
    this.blurT = (this.blurT || 0) + (((p.boost ? 0.6 : 0) + Math.max(0, sp - 0.75) * 1.0) - (this.blurT || 0)) * 0.08;
    renderFrame(this.renderer, this.scene, this.camera, { speedBlur: this.blurT, bloom: this.track.themeId === 'neon' ? 0.85 : 0.5, threshold: this.track.themeId === 'neon' ? 1.2 : 1.7, vignette: 0.38, exposure: 1.0 });
  }

  dispose() {
    engineStop();
    window.removeEventListener('keydown', this._kd);
    window.removeEventListener('keyup', this._ku);
    this.hud.remove();
    this.scene.traverse(o => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => {
        if (m.userData.shared) return;
        for (const k of ['map', 'emissiveMap']) if (m[k] && m[k] !== blobTexture()) m[k].dispose();
        m.dispose();
      });
    });
    if (this.scene.background && this.scene.background.dispose) this.scene.background.dispose();
    if (this.scene.environment) this.scene.environment.dispose();
  }
}

export function fmtTime(t) {
  const m = Math.floor(t / 60), s = t - m * 60;
  return `${m}:${s < 10 ? '0' : ''}${s.toFixed(1)}`;
}
export { derive };
