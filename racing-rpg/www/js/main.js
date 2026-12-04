// ============================================================
//  Gear Saga — entry point: renderer, game loop, mode switching
// ============================================================
import * as THREE from '../vendor/three.min.js';
import { Garage } from './garage.js';
import { setupRenderer } from './look.js';
import { Post, gfx } from './post.js';
import { Race } from './race.js';
import * as S from './state.js';
import { CAR_BY_ID, SLOT_IDS } from './data.js';
import { initUI, showSelect, showHub, showResults, clearUI, toast } from './ui.js';
import { preloadModels } from './models.js';

await preloadModels();

const canvas = document.getElementById('gl');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
setupRenderer(renderer);
gfx.renderer = renderer;
gfx.post = new Post(renderer);
gfx.apply();

const garage = new Garage(renderer);
garage.active = true;
gfx.onChange = () => resize();
let race = null;
// test helpers: ?autopilot=1 drives the player car, ?fast=N runs N sim steps per frame
const params = new URLSearchParams(location.search);
Race.autopilot = params.has('autopilot');
const FAST = Math.max(1, +params.get('fast') || 1);
window.__game = { get race() { return race; }, S, garage };

function equippedMap() {
  const m = {};
  for (const s of SLOT_IDS) if (S.state.equipped[s]) m[s] = S.getItem(S.state.equipped[s]);
  return m;
}

const api = {
  garage,
  refreshCar(force = false) {
    const car = CAR_BY_ID[S.state.carId];
    const sig = JSON.stringify([S.state.carId, S.state.paint, S.state.livery, S.state.equipped]);
    if (force || api.previewing || sig !== api._sig) { garage.setCar(car.body, S.state.paint, equippedMap(), S.liveryOf()); api._sig = sig; api.previewing = false; }
  },
  /** show a dealership car on the turntable exactly as it will look once bought:
   *  its paint & livery, your race number and the parts you have equipped */
  previewCar(car) {
    const paint = S.state.paints?.[car.id] || car.defaultPaint;
    const liv = S.state.liveries?.[car.id] || car.livery || 'none';
    garage.setCar(car.body, paint, equippedMap(), liv !== 'none' ? { type: liv, num: S.state.raceNum } : null);
    api.previewing = true;
  },
  startRace(event) {
    clearUI();
    const { total, fx } = S.computeStats();
    const car = CAR_BY_ID[S.state.carId];
    document.body.classList.add('racing');
    garage.active = false;
    race = new Race(renderer, event, { body: car.body, mass: car.mass, livery: S.liveryOf(), paint: S.state.paint, items: equippedMap(), stats: total, fx }, {
      onFinish(result) {
        const rewards = S.computeRewards(event, result.place, race.cars.length);
        rewards.items.forEach(i => { i.isNew = true; });
        const levels = S.applyRewards(event, result.place, rewards);
        endRace();
        showResults(event, result, rewards, levels);
      },
      onQuit() { endRace(); showHub(null); toast('You quit the race'); },
    });
    resize();
  },
};

function endRace() {
  if (race) { race.dispose(); race = null; }
  document.body.classList.remove('racing');
  garage.active = true;
  api._sig = null;
  resize();
}

function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false);
  garage.resize(w, h);
  if (race) race.resize(w, h);
}
window.addEventListener('resize', resize);

let last = performance.now();
function loop(now) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (race) { for (let i = 0; i < FAST && race; i++) race.update(FAST > 1 ? 1 / 30 : dt); if (race) race.render(); }
  else { garage.update(dt); garage.render(); }
  requestAnimationFrame(loop);
}

// pause race when app goes to background
document.addEventListener('visibilitychange', () => {
  if (document.hidden && race && !race.paused && !race.done) race.togglePause();
});

initUI(api);
resize();
if (S.load()) {
  showHub(null);
  if (S.state.skillsRefunded) {
    toast(`🌳 New skill tree! ${S.state.skillsRefunded} skill points refunded`);
    delete S.state.skillsRefunded; S.save();
  }
} else showSelect();
requestAnimationFrame(loop);
document.getElementById('loading')?.remove();

// Android hardware back button (Capacitor) -> pause race / close panels
document.addEventListener('backbutton', () => {
  if (race) race.togglePause(); else showHub(null);
});

try {
  if ('serviceWorker' in navigator && location.protocol.startsWith('http') && !window.Capacitor) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
} catch { /* sandboxed preview */ }
