// ============================================================
//  Race engine: arcade physics, AI opponents, nitro, drift, HUD
// ============================================================
import * as THREE from '../vendor/three.min.js';
import { Track, ROAD_W, OFFROAD } from './track.js';
import { buildCar, animateCar, blobTexture } from './carModel.js';
import { CARS, BRANDS, SLOT_IDS, RARITIES } from './data.js';
import { aiStats, genItem, pick, rand } from './state.js';
import { sfx, engineStart, engineSet, engineStop } from './audio.js';

const AI_NAMES = ['Blaze', 'Kira', 'Rook', 'Viper', 'Nova', 'Tank', 'Juno', 'Moss', 'Echo', 'Rex', 'Pixel', 'Duke'];
const AI_PAINTS = ['#ff7a00', '#00c2a8', '#8f5bff', '#e3e3e3', '#ff2e63', '#39d353', '#ffd000', '#4d96ff'];

// soft cap: past 100 points each stat gives half value, past 250 a quarter
const soft = v => v <= 100 ? v : v <= 250 ? 100 + (v - 100) * 0.5 : 175 + (v - 250) * 0.25;

function derive(raw, fx = {}) {
  const stats = Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, soft(v)]));
  const top = (34 + stats.speed * 0.22) * (1 + (fx.topSpeedPct || 0) / 100);
  return {
    top,
    accel: 9 + stats.accel * 0.11,
    turn: 1.3 + stats.handling * 0.009,
    scrub: Math.max(0.05, 0.3 - stats.handling * 0.0016), // speed lost while steering
    nitroDrain: 100 / (2.6 + stats.nitro * 0.022),
    nitroPower: 1 + (0.26 + stats.nitro * 0.0018) * (1 + (fx.nitroPowerPct || 0) / 100),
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
    this.track = new Track(event.seed, event.theme);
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
      name: 'אתה', isPlayer: true, body: player.body, paint: player.paint, items: player.items,
      stats: player.stats, fx: player.fx,
    });
    // --- AI ---
    const names = [...AI_NAMES].sort(() => Math.random() - 0.5);
    for (let i = 0; i < event.opponents; i++) {
      const car = pick(CARS);
      const items = {};
      // AI cars show some random gear too
      for (const s of SLOT_IDS) if (Math.random() < 0.3 + event.level * 0.04) {
        const rIdx = Math.min(4, Math.floor(Math.random() * (1 + event.level / 4)));
        items[s] = genItem(event.level, RARITIES[rIdx].id, s, pick(BRANDS).id);
      }
      this.makeCar({
        name: names[i], isPlayer: false, body: car.body, paint: pick(AI_PAINTS), items,
        stats: aiStats(event, car.base), fx: {},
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
      c.x = p.x; c.z = p.z;
      const t = this.track.tan[this.track.wrap(Math.round(idx))];
      c.heading = Math.atan2(t.x, t.z);
      const pr = this.track.project(c.x, c.z);
      c.idx = pr.idx; c.along = pr.along; c.prevAlong = pr.along;
      c.lap = 0;
    });

    this.setupParticles();
    this.buildHud();
    this.el.cd.textContent = '3';
    this.bindKeys();
    this.updateCamera(1, true);
  }

  makeCar(o) {
    const mesh = buildCar(o.body, o.paint, o.items);
    this.scene.add(mesh);
    const d = derive(o.stats, o.fx);
    const car = {
      ...o, mesh, d,
      x: 0, z: 0, heading: 0, speed: 0, steer: 0, drift: 0, driftVis: 0,
      nitro: o.isPlayer ? 50 : 40, nitroOn: false, launchT: 0,
      idx: 0, along: 0, prevAlong: 0, lap: 0, finished: false, finishTime: 0,
      ai: { offset: rand(-4, 4), target: rand(-4, 4), timer: rand(1, 3), skill: rand(0.9, 1.05) },
      bumpCd: 0, wallCd: 0, slip: 0,
    };
    // nitro flames at exhausts
    car.flames = mesh.userData.exhausts.map(p => {
      const f = new THREE.Mesh(
        new THREE.ConeGeometry(0.16, 1.1, 8).rotateX(-Math.PI / 2).translate(0, 0, -0.55),
        new THREE.MeshBasicMaterial({ color: 0x66ccff, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }),
      );
      f.position.copy(p);
      f.visible = false;
      mesh.userData.chassis.add(f);
      return f;
    });
    this.cars.push(car);
    return car;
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
    if (k === 'arrowleft' || k === 'a') this.input.left = v;
    else if (k === 'arrowright' || k === 'd') this.input.right = v;
    else if (k === 'arrowdown' || k === 's') this.input.brake = v;
    else if (k === ' ' || k === 'shift' || k === 'arrowup' || k === 'w') this.input.nitro = v;
    else if (k === 'escape' && v) this.togglePause();
    else return;
    e.preventDefault();
  }

  // ---------------- HUD ----------------
  buildHud() {
    const hud = document.createElement('div');
    hud.className = 'race-hud';
    hud.innerHTML = `
      <div class="hud-top">
        <div class="hud-box hud-pos"><span class="big" data-pos>1</span><span>/${this.cars.length}</span></div>
        <div class="hud-box hud-lap">הקפה <b data-lap>1</b>/${this.event.laps}</div>
        <div class="hud-box hud-time" data-time>0:00.0</div>
        <button class="hud-pause" data-pause>❚❚</button>
      </div>
      <canvas class="minimap" width="150" height="150"></canvas>
      <div class="countdown" data-cd></div>
      <div class="toast-race" data-toast></div>
      <div class="hud-speed"><span data-speed>0</span><small>קמ"ש</small>
        <div class="nitro-bar"><div data-nitro></div></div>
      </div>
      <div class="touch-left">
        <button class="tbtn" data-k="left">◀</button>
        <button class="tbtn" data-k="right">▶</button>
      </div>
      <div class="touch-right">
        <button class="tbtn brake" data-k="brake">בלם</button>
        <button class="tbtn nitro" data-k="nitro">🔥<br>NITRO</button>
      </div>
      <div class="pause-menu hidden" data-menu>
        <h2>הפסקה</h2>
        <button class="btn" data-resume>המשך</button>
        <button class="btn ghost" data-quit>פרוש מהמירוץ</button>
      </div>`;
    document.getElementById('app').appendChild(hud);
    this.hud = hud;
    const q = s => hud.querySelector(s);
    this.el = { pos: q('[data-pos]'), lap: q('[data-lap]'), time: q('[data-time]'), speed: q('[data-speed]'), nitro: q('[data-nitro]'), cd: q('[data-cd]'), toast: q('[data-toast]'), menu: q('[data-menu]') };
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

    for (const c of this.cars) this.stepCar(c, dt, racing);
    this.collisions();
    this.updateParticles(dt);
    this.updateCamera(dt);
    this.updateHud();
    engineSet(Math.min(1, Math.max(0, this.player.speed) / (this.player.d.top * 1.3)), this.player.nitroOn);
  }

  onGo() {
    for (const c of this.cars) {
      if (c.isPlayer && c.d.fx.launch) { c.launchT = 1.2 + 0.6 * c.d.fx.launch; this.toast('🚀 זינוק טורבו!'); }
      else if (!c.isPlayer && Math.random() < 0.3) c.launchT = 0.6;
      else c.speed = 2;
    }
  }

  stepCar(c, dt, racing) {
    const d = c.d, tr = this.track;
    let steerIn = 0, brake = 0, wantNitro = false;

    if (c.isPlayer && !c.finished && !Race.autopilot) {
      steerIn = this.input.right - this.input.left;
      brake = this.input.brake;
      wantNitro = !!this.input.nitro;
    } else {
      ({ steerIn, brake, wantNitro } = this.aiControl(c, dt));
    }

    if (!racing) { c.speed = 0; animateCar(c.mesh, dt, 0, 0, this.time); this.place(c, dt); return; }

    c.steer += (steerIn - c.steer) * Math.min(1, dt * (c.isPlayer ? 9 : 6));

    // nitro
    const nitroActive = c.launchT > 0 || (wantNitro && c.nitro > 1);
    if (c.launchT > 0) c.launchT -= dt;
    else if (nitroActive) c.nitro = Math.max(0, c.nitro - d.nitroDrain * dt);
    if (nitroActive && !c.nitroOn && c.isPlayer) sfx('nitro');
    c.nitroOn = nitroActive;

    // passive nitro gain
    let gain = 2.5;
    if (d.fx.nitroRegen) gain += 7 * d.fx.nitroRegen;
    if (c.drift > 0.3 && d.fx.driftNitro) gain += 10 * d.fx.driftNitro * c.drift;
    if (!nitroActive) c.nitro = Math.min(100, c.nitro + gain * dt);

    // where are we
    const pr = tr.project(c.x, c.z, c.idx);
    const absLat = Math.abs(pr.lateral);
    const offroad = absLat > ROAD_W / 2 + 0.6;

    // slipstream
    c.slip = 0;
    if (d.fx.slipstream) {
      for (const o of this.cars) {
        if (o === c) continue;
        const dx = o.x - c.x, dz = o.z - c.z;
        const fwd = dx * Math.sin(c.heading) + dz * Math.cos(c.heading);
        const side = Math.abs(dx * Math.cos(c.heading) - dz * Math.sin(c.heading));
        if (fwd > 3 && fwd < 18 && side < 2.6) { c.slip = 0.05 * d.fx.slipstream; break; }
      }
    }

    // speed
    let target = d.top * (nitroActive ? d.nitroPower : 1) * (offroad ? d.offroad : 1) * (1 + c.slip);
    if (!c.isPlayer) target *= c.ai.skill * this.rubber(c);
    if (c.finished && c.isPlayer) target *= 0.6;
    const acc = d.accel * (nitroActive ? 1.9 : 1);
    if (brake) c.speed -= 32 * dt;
    else if (c.speed < target) c.speed += acc * dt * Math.max(0.12, 1 - c.speed / (target * 1.08));
    else c.speed -= (c.speed - target) * dt * (offroad ? 2.2 : 1.2);
    c.speed -= Math.abs(c.steer) * c.speed * d.scrub * dt;
    c.speed = Math.max(brake ? -6 : 0, c.speed);

    // steering
    const sf = THREE.MathUtils.clamp(Math.abs(c.speed) / 12, 0, 1) * (1 - 0.22 * Math.min(1, c.speed / d.top));
    const driftBoost = 1 + c.drift * 0.35;
    c.heading -= c.steer * d.turn * sf * driftBoost * dt * Math.sign(c.speed || 1);

    // drift state
    const drifting = Math.abs(c.steer) > 0.7 && c.speed > d.top * 0.55 && !offroad;
    c.drift += ((drifting ? 1 : 0) - c.drift) * Math.min(1, dt * 4);
    c.driftVis += ((drifting ? -c.steer * 0.32 : 0) - c.driftVis) * Math.min(1, dt * 5);

    // move
    c.x += Math.sin(c.heading) * c.speed * dt;
    c.z += Math.cos(c.heading) * c.speed * dt;

    // barriers
    const pr2 = tr.project(c.x, c.z, pr.idx);
    const lim = ROAD_W / 2 + OFFROAD - 1.1;
    if (Math.abs(pr2.lateral) > lim) {
      const n = tr.nrm[pr2.idx];
      const push = Math.abs(pr2.lateral) - lim;
      const s = Math.sign(pr2.lateral);
      c.x -= n.x * push * s; c.z -= n.z * push * s;
      // align heading with track
      const t = tr.tan[pr2.idx];
      const th = Math.atan2(t.x, t.z);
      let diff = Math.atan2(Math.sin(th - c.heading), Math.cos(th - c.heading));
      if (Math.abs(diff) < Math.PI / 2) c.heading += diff * 0.25;
      if (c.wallCd <= 0) {
        c.speed *= d.fx.wallResist ? 0.94 : 0.78;
        c.wallCd = 0.4;
        if (c.isPlayer) { sfx('bump'); this.shake = 0.35; }
      }
    }
    c.wallCd -= dt; c.bumpCd -= dt;

    // effects
    if (c.drift > 0.5 && Math.random() < 0.7) {
      const back = -1.4;
      this.puff(c.x + Math.sin(c.heading) * back + (Math.random() - 0.5) * 1.6, 0.4, c.z + Math.cos(c.heading) * back, 0xeeeeee, 1.4, 0.7);
    }
    if (offroad && c.speed > 8 && Math.random() < 0.5) {
      const col = { meadow: 0x7a5a3a, desert: 0xe8c27a, snow: 0xffffff, neon: 0x8844ff }[tr.themeId];
      this.puff(c.x - Math.sin(c.heading) * 1.8, 0.3, c.z - Math.cos(c.heading) * 1.8, col, 1.2, 0.6);
    }
    for (const f of c.flames) {
      f.visible = nitroActive;
      if (nitroActive) { f.scale.set(1, 1, 0.7 + Math.random() * 0.7); f.material.color.setHSL(nitroActive && c.launchT > 0 ? 0.08 : 0.55, 1, 0.6); }
    }

    this.place(c, dt);
    animateCar(c.mesh, dt, c.speed, c.steer, this.time);
    c.mesh.userData.chassis.rotation.z = -c.steer * 0.05 * Math.min(1, c.speed / 20);
    c.mesh.userData.chassis.rotation.x = nitroActive ? -0.035 : 0;

    // laps
    const p3 = tr.project(c.x, c.z, pr2.idx);
    c.idx = p3.idx;
    c.prevAlong = c.along;
    c.along = p3.along;
    const L = tr.length;
    if (c.prevAlong > L * 0.75 && c.along < L * 0.25) this.lapDone(c);
    else if (c.prevAlong < L * 0.25 && c.along > L * 0.75) c.lap--;
  }

  place(c) {
    c.mesh.position.set(c.x, 0, c.z);
    c.mesh.rotation.y = c.heading + c.driftVis;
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
      this.toast(c.lap === this.event.laps ? '🏁 הקפה אחרונה!' : `הקפה ${c.lap}`);
      sfx('lap');
    }
  }

  playerFinished() {
    const place = this.finishOrder.length;
    this.toast(place === 1 ? '🏆 ניצחון!' : `סיימת במקום ${place}`);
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

  rubber(c) {
    const gap = this.progress(c) - this.progress(this.player);
    if (gap > 120) return 0.94;
    if (gap < -120) return 1.06;
    return 1;
  }

  aiControl(c, dt) {
    const tr = this.track, ai = c.ai;
    ai.timer -= dt;
    if (ai.timer <= 0) { ai.timer = rand(1.5, 4); ai.target = rand(-ROAD_W * 0.32, ROAD_W * 0.32); }
    ai.offset += (ai.target - ai.offset) * Math.min(1, dt * 0.8);
    const ahead = Math.round((8 + c.speed * 0.55) / tr.spacing);
    const ti = tr.wrap(c.idx + ahead);
    const tp = tr.pointAt(ti, ai.offset);
    const desired = Math.atan2(tp.x - c.x, tp.z - c.z);
    const diff = Math.atan2(Math.sin(desired - c.heading), Math.cos(desired - c.heading));
    const steerIn = THREE.MathUtils.clamp(-diff * 3.2, -1, 1);
    // corner speed
    const curv = Math.max(tr.curv[c.idx], tr.curv[tr.wrap(c.idx + Math.round(20 / tr.spacing))]);
    const grip = 1.25 - c.d.turn * 0.18;
    const safe = THREE.MathUtils.clamp(1 - curv * grip, 0.55, 1);
    const brake = c.speed > c.d.top * safe * 1.08 ? 1 : 0;
    const wantNitro = c.nitro > 30 && curv < 0.25 && Math.random() < 0.6 ? true : (c.nitroOn && c.nitro > 5 && curv < 0.35);
    return { steerIn, brake, wantNitro };
  }

  collisions() {
    const cs = this.cars;
    for (let i = 0; i < cs.length; i++) for (let j = i + 1; j < cs.length; j++) {
      const a = cs[i], b = cs[j];
      const dx = b.x - a.x, dz = b.z - a.z;
      const dist = Math.hypot(dx, dz);
      const R = 2.5;
      if (dist < R && dist > 0.001) {
        const push = (R - dist) / 2, nx = dx / dist, nz = dz / dist;
        a.x -= nx * push; a.z -= nz * push; b.x += nx * push; b.z += nz * push;
        // the one behind loses speed
        const back = this.progress(a) < this.progress(b) ? a : b;
        if (back.bumpCd <= 0) {
          if (!back.d.fx.bumpResist) back.speed *= 0.9;
          back.bumpCd = 0.3;
          if (a.isPlayer || b.isPlayer) { sfx('bump'); this.shake = 0.2; }
        }
      }
    }
  }

  updateCamera(dt, snap = false) {
    const c = this.player;
    const fwdX = Math.sin(c.heading), fwdZ = Math.cos(c.heading);
    const desired = new THREE.Vector3(c.x - fwdX * 8.5, 3.6, c.z - fwdZ * 8.5);
    if (snap) this.camera.position.copy(desired);
    else this.camera.position.lerp(desired, Math.min(1, dt * 6));
    const look = new THREE.Vector3(c.x + fwdX * 5, 1.2, c.z + fwdZ * 5);
    if (this.shake > 0) {
      this.shake -= dt;
      look.x += (Math.random() - 0.5) * this.shake; look.y += (Math.random() - 0.5) * this.shake;
    }
    this.camera.lookAt(look);
    this.track.followSun(c.x, c.z);
    const fovT = 62 + Math.min(1, Math.max(0, c.speed) / 60) * 10 + (c.nitroOn ? 8 : 0);
    this.camera.fov += (fovT - this.camera.fov) * Math.min(1, dt * 3);
    this.camera.updateProjectionMatrix();
  }

  updateHud() {
    const p = this.player;
    const sorted = [...this.cars].sort((a, b) => {
      if (a.finished && b.finished) return a.finishTime - b.finishTime;
      if (a.finished) return -1; if (b.finished) return 1;
      return this.progress(b) - this.progress(a);
    });
    this.el.pos.textContent = sorted.indexOf(p) + 1;
    this.el.lap.textContent = Math.min(this.event.laps, Math.max(1, p.lap));
    this.el.speed.textContent = Math.round(Math.max(0, p.speed) * 3.6);
    this.el.nitro.style.width = p.nitro + '%';
    this.el.nitro.parentElement.classList.toggle('on', p.nitroOn);
    this.el.time.textContent = fmtTime(this.raceTime);
    this.drawMinimap();
  }

  resize(w, h) { this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); }
  render() { this.renderer.render(this.scene, this.camera); }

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
