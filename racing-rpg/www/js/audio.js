// Tiny WebAudio synth: sound effects + engine hum (no audio files needed)
let ctx = null, master = null, sfxBus = null, engBus = null, engine = null, muted = false;
// volumes 0..1, saved on the device: master, sound effects, engine
const vol = { master: 0.8, sfx: 1, engine: 1 };
try {
  muted = localStorage.getItem('gearsaga.muted') === '1';
  Object.assign(vol, JSON.parse(localStorage.getItem('gearsaga.volume') || '{}'));
} catch {}
const masterGain = () => (muted ? 0 : vol.master * 0.625);

function ac() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = masterGain();
    master.connect(ctx.destination);
    sfxBus = ctx.createGain(); sfxBus.gain.value = vol.sfx; sfxBus.connect(master);
    engBus = ctx.createGain(); engBus.gain.value = vol.engine; engBus.connect(master);
  }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}
export function unlockAudio() { ac(); }
export function isMuted() { return muted; }
export function setMuted(m) {
  muted = m;
  try { localStorage.setItem('gearsaga.muted', m ? '1' : '0'); } catch {}
  if (master) master.gain.value = masterGain();
}
export function getVolume(k) { return vol[k]; }
export function setVolume(k, v) {
  vol[k] = Math.max(0, Math.min(1, v));
  try { localStorage.setItem('gearsaga.volume', JSON.stringify(vol)); } catch {}
  if (master) { master.gain.value = masterGain(); sfxBus.gain.value = vol.sfx; engBus.gain.value = vol.engine; }
}

function tone(freq, dur, type = 'square', vol = 0.2, slide = 0, delay = 0) {
  const c = ac(); if (!c) return;
  const t = c.currentTime + delay;
  const o = c.createOscillator(), g = c.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t + dur);
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g); g.connect(sfxBus);
  o.start(t); o.stop(t + dur + 0.02);
}
function noise(dur, vol = 0.2, freq = 800) {
  const c = ac(); if (!c) return;
  const len = Math.floor(c.sampleRate * dur);
  const buf = c.createBuffer(1, len, c.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const s = c.createBufferSource(); s.buffer = buf;
  const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = freq;
  const g = c.createGain(); g.gain.value = vol;
  s.connect(f); f.connect(g); g.connect(sfxBus); s.start();
}

export function sfx(name) {
  switch (name) {
    case 'beep': tone(440, 0.18, 'square', 0.15); break;
    case 'go': tone(880, 0.4, 'square', 0.18); break;
    case 'nitro': noise(0.6, 0.35, 1800); tone(200, 0.5, 'sawtooth', 0.08, 400); break;
    case 'bump': noise(0.18, 0.4, 400); break;
    case 'lap': tone(660, 0.12, 'triangle', 0.2); tone(990, 0.2, 'triangle', 0.2, 0, 0.12); break;
    case 'win': [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.25, 'triangle', 0.22, 0, i * 0.13)); break;
    case 'click': tone(1200, 0.05, 'triangle', 0.1); break;
    case 'equip': tone(300, 0.08, 'square', 0.12, 200); tone(700, 0.1, 'triangle', 0.12, 0, 0.06); break;
    case 'loot': tone(500, 0.12, 'triangle', 0.18, 300); tone(900, 0.2, 'triangle', 0.18, 300, 0.1); break;
    case 'legendary': [392, 523, 659, 784, 1046, 1318].forEach((f, i) => tone(f, 0.3, 'triangle', 0.2, 0, i * 0.09)); break;
    case 'levelup': [523, 784, 1046, 1568].forEach((f, i) => tone(f, 0.35, 'square', 0.12, 0, i * 0.1)); break;
    case 'skill': tone(600, 0.1, 'triangle', 0.15, 600); break;
    case 'error': tone(160, 0.2, 'sawtooth', 0.12); break;
  }
}

export function engineStart() {
  const c = ac(); if (!c || engine) return;
  const o1 = c.createOscillator(), o2 = c.createOscillator();
  o1.type = 'sawtooth'; o2.type = 'square';
  const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 600;
  const g = c.createGain(); g.gain.value = 0.05;
  o1.connect(f); o2.connect(f); f.connect(g); g.connect(engBus);
  o1.start(); o2.start();
  engine = { o1, o2, f, g };
}
export function engineSet(speed01, nitro) {
  if (!engine) return;
  const t = ctx.currentTime;
  const base = 55 + speed01 * 140 + (nitro ? 30 : 0);
  engine.o1.frequency.setTargetAtTime(base, t, 0.08);
  engine.o2.frequency.setTargetAtTime(base * 0.5, t, 0.08);
  engine.f.frequency.setTargetAtTime(400 + speed01 * 1400 + (nitro ? 800 : 0), t, 0.1);
  engine.g.gain.setTargetAtTime(0.04 + speed01 * 0.04, t, 0.1);
}
export function engineStop() {
  if (!engine) return;
  const e = engine; engine = null;
  e.g.gain.setTargetAtTime(0, ctx.currentTime, 0.05);
  setTimeout(() => { try { e.o1.stop(); e.o2.stop(); } catch {} }, 300);
}
