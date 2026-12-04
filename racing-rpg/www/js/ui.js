// ============================================================
//  UI: car select, hub (garage), parts, skills, shop, events,
//  item details, race results
// ============================================================
import {
  STATS, STAT_KEYS, RARITIES, RARITY_INDEX, SLOTS, SLOT_BY_ID, BRANDS, BRAND_BY_ID, SET_THRESHOLDS,
  CARS, CAR_BY_ID, PAINTS, EVENTS, THEMES, SKILLS, SKILL_BRANCHES, SKILL_BY_ID, CRATES, xpToNext, MAX_LEVEL,
} from './data.js';
import { LIVERIES } from './bodies.js';
import { MODEL_CREDITS, MODEL_FILES, modelFor } from './models.js';
import * as S from './state.js';
import { sfx, isMuted, setMuted, unlockAudio, getVolume, setVolume } from './audio.js';
import { fmtTime } from './race.js';
import { gfx, QUALITIES } from './post.js';

const $ = (s, el = document) => el.querySelector(s);
const ui = () => $('#ui');
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

let app = null; // { garage, startRace(event), refreshCar() }
let panel = null;
let partsFilter = 'all';
let selectIdx = 0;
let shopTab = 'parts';
let dealerSel = null;
const CLS_COLOR = { D: '#9aa4ae', C: '#52d46a', B: '#3fa2ff', A: '#b86bff', S: '#ff9a1f', L: '#ffd23f' };
const SOURCE_TAG = { crate: '🎁 Crates only', race: '🏆 Race wins only' };

export function initUI(appApi) {
  app = appApi;
  document.addEventListener('pointerdown', unlockAudio, { once: true });
  window.addEventListener('resize', () => layoutShift());
}

const RARITY = id => RARITIES[RARITY_INDEX[id]];
const statLine = (k, v, diff) => `<span class="stat"><i>${STATS[k].icon}</i>${v >= 0 ? '+' : ''}${v} ${STATS[k].label}${diff ? ` <em class="${diff > 0 ? 'up' : 'down'}">${diff > 0 ? '▲' : '▼'}${Math.abs(diff)}</em>` : ''}</span>`;

const FX_TEXT = {
  topSpeedPct: v => `+${v}% top speed`,
  launch: () => 'Turbo launch at the start',
  offroadResist: v => `-${Math.min(100, v)}% off-road slowdown`,
  driftNitro: v => `Corners refill nitro (x${v})`,
  cornerEntry: v => `+${v}% corner speed (late braking)`,
  cornerExit: v => `+${v}% acceleration out of corners`,
  laneSwitch: v => `Faster lane changes (x${v})`,
  itemLuck: v => `Better power-ups from boxes (x${v})`,
  armor: v => `Attacks hit ${Math.min(80, v)}% softer`,
  itemSlots: () => 'Carry 2 power-ups',
  starterItem: () => 'Start with a power-up',
  nitroPowerPct: v => `+${v}% nitro power`,
  nitroRegen: () => 'Nitro recharges over time',
  coinPct: v => `+${v}% coins`,
  xpPct: v => `+${v}% XP`,
  extraLoot: v => `+${v} loot item every race`,
  lootChance: v => `+${v}% extra loot chance`,
  bumpResist: () => 'Collision resistant',
  wallResist: () => 'Walls barely slow you',
  slipstream: v => `Slipstream (x${v})`,
  lapRefill: () => 'Full nitro every lap',
  goldenTouch: () => 'Win = rare+ item',
  nitroMin: v => `Nitro re-arms at just ${Math.max(5, 25 - v)}%`,
};

const ordinal = n => n + (['th', 'st', 'nd', 'rd'][(n % 100 > 10 && n % 100 < 14) ? 0 : n % 10] || 'th');

// ---------------- Car select ----------------
export function showSelect() {
  panel = null;
  const starters = CARS.filter(c => c.starter);
  const c = starters[selectIdx];
  const gift = S.starterGift();
  app.garage.setCar(c.body, c.defaultPaint, { wheels: gift.wheels, spoiler: gift.spoiler }, c.livery !== 'none' ? { type: c.livery, num: gift.raceNum } : null);
  app.garage.setShift('select');
  const max = 50;
  ui().innerHTML = `
    <div class="select-screen">
      <div class="logo">GEAR<span>SAGA</span></div>
      <div class="tagline">Racing RPG — pick your starter car. ${CARS.length - starters.length} more cars unlock at the dealership as you level up</div>
      <div class="car-cards">
        ${starters.map((car, i) => `
          <button class="car-card ${i === selectIdx ? 'sel' : ''}" data-car="${i}">
            <div class="cc-name" style="color:${car.defaultPaint}">${car.name}</div>
            <div class="cc-real">Inspired by ${car.real}</div>
            <div class="cc-desc">${car.label}</div>
            ${STAT_KEYS.map(k => `<div class="bar-row"><span>${STATS[k].icon} ${STATS[k].label}</span><div class="bar"><div style="width:${(car.base[k] / max) * 100}%"></div></div></div>`).join('')}
          </button>`).join('')}
      </div>
      <button class="btn big glow" data-start>🏁 Start with the ${c.name}</button>
    </div>`;
  ui().querySelectorAll('[data-car]').forEach(b => b.onclick = () => { selectIdx = +b.dataset.car; sfx('click'); showSelect(); });
  $('[data-start]').onclick = () => {
    S.newGame(starters[selectIdx].id);
    sfx('levelup');
    showHub();
    toast('Welcome! You got 2 gift parts and a skill point 🎁');
  };
}

// ---------------- Hub ----------------
export function showHub(openPanel = panel) {
  panel = openPanel;
  const st = S.state;
  if (!(panel === 'shop' && shopTab === 'cars' && dealerSel)) app.refreshCar();
  else if (!app.previewing) app.previewCar(CAR_BY_ID[dealerSel]);
  const { total } = S.computeStats();
  const power = STAT_KEYS.reduce((a, k) => a + total[k], 0);
  const need = xpToNext(st.level);
  ui().innerHTML = `
    <div class="topbar">
      <div class="lvl-box">
        <div class="lvl-badge">${st.level}</div>
        <div class="xp-wrap"><div class="xp-label" dir="ltr">${st.level >= MAX_LEVEL ? 'MAX' : `${st.xp} / ${need} XP`}</div><div class="xpbar"><div style="width:${st.level >= MAX_LEVEL ? 100 : (st.xp / need) * 100}%"></div></div></div>
      </div>
      <div class="coins">🪙 ${st.coins.toLocaleString()}</div>
      <div class="power">💪 ${Math.round(power)}</div>
      ${S.admin ? '<button class="admin-tag" data-admin title="Admin tools">ADMIN</button>' : ''}
      <button class="icon-btn" data-settings title="Settings">⚙️</button>
    </div>
    ${panel ? `<div class="panel" data-panel>${renderPanel(panel)}</div>` : `
      <div class="hub-hint">
        <div class="car-title">${CAR_BY_ID[st.carId].name}</div>
        <div class="mini-stats">${STAT_KEYS.map(k => `<span>${STATS[k].icon} ${Math.round(total[k])}</span>`).join('')}</div>
        <button class="btn big glow" data-nav="race">🏁 Race!</button>
      </div>`}
    <nav class="bottomnav">
      ${[['race', '🏁', 'Races'], ['parts', '🧰', 'Parts'], ['skills', '🌳', 'Skills'], ['shop', '🛒', 'Shop'], ['car', '🚗', 'Car']].map(([id, ic, he]) => `
        <button class="nav-btn ${panel === id ? 'on' : ''}" data-nav="${id}">
          <span class="ic">${ic}</span><span>${he}</span>
          ${id === 'skills' && st.skillPoints > 0 ? `<i class="badge">${st.skillPoints}</i>` : ''}
          ${id === 'parts' && newItemsCount() > 0 ? `<i class="badge">${newItemsCount()}</i>` : ''}
        </button>`).join('')}
    </nav>`;
  layoutShift();
  bindHub();
}

function newItemsCount() { return S.state.inventory.filter(i => i.isNew).length; }

function layoutShift() {
  if (!app || !S.state) return;
  const land = window.innerWidth > window.innerHeight;
  if (!panel) { app.garage.setShift(land ? 'hint' : 'none'); return; }
  app.garage.setShift(land ? 'right' : 'bottom');
}

function bindHub() {
  ui().querySelectorAll('[data-nav]').forEach(b => b.onclick = () => {
    sfx('click');
    const id = b.dataset.nav;
    showHub(panel === id && b.classList.contains('nav-btn') ? null : id);
  });
  const st = $('[data-settings]'); if (st) st.onclick = () => { sfx('click'); showSettings(); };
  const ad = $('[data-admin]'); if (ad) ad.onclick = () => { sfx('click'); showAdmin(); };
  const p = $('[data-panel]');
  if (p) bindPanel(p);
}

function renderPanel(id) {
  switch (id) {
    case 'race': return renderEvents();
    case 'parts': return renderParts();
    case 'skills': return renderSkills();
    case 'shop': return renderShop();
    case 'car': return renderCarPanel();
  }
  return '';
}
function bindPanel(p) {
  p.querySelectorAll('[data-close]').forEach(b => b.onclick = () => { sfx('click'); showHub(null); });
  // events
  p.querySelectorAll('[data-event]').forEach(b => b.onclick = () => {
    const ev = EVENTS.find(e => e.id === b.dataset.event);
    if (!S.eventUnlocked(ev)) { sfx('error'); toast(`Requires level ${ev.level - 1}`); return; }
    sfx('click');
    app.startRace(ev);
  });
  // parts
  p.querySelectorAll('[data-filter]').forEach(b => b.onclick = () => { partsFilter = b.dataset.filter; sfx('click'); showHub('parts'); });
  p.querySelectorAll('[data-item]').forEach(b => b.onclick = () => { sfx('click'); showItem(S.getItem(b.dataset.item)); });
  const bulk = p.querySelector('[data-salvage-commons]');
  if (bulk) bulk.onclick = () => {
    const eq = new Set(Object.values(S.state.equipped));
    const junk = S.state.inventory.filter(i => !eq.has(i.id) && RARITY_INDEX[i.rarity] <= 1);
    if (!junk.length) { toast('No common/uncommon parts to salvage'); return; }
    let coins = 0;
    junk.forEach(i => { coins += S.salvageValue(i); S.salvage(i); });
    sfx('loot'); toast(`Salvaged ${junk.length} parts: +${coins} 🪙`);
    showHub('parts');
  };
  const seen = p.querySelector('[data-mark-seen]');
  if (seen) { S.state.inventory.forEach(i => delete i.isNew); S.save(); }
  // skills
  p.querySelectorAll('[data-skill]').forEach(b => b.onclick = () => {
    const sk = SKILL_BY_ID[b.dataset.skill];
    if (S.learn(sk)) { sfx('skill'); showHub('skills'); }
    else { sfx('error'); toast(skillBlockReason(sk)); }
  });
  const rs = p.querySelector('[data-respec]');
  if (rs) rs.onclick = () => {
    const cost = S.respecCost();
    if (S.state.coins < cost) { sfx('error'); toast('Not enough coins'); return; }
    confirmModal(`Reset all skills for ${cost} 🪙?`, () => { S.state.coins -= cost; S.respecSkills(); showHub('skills'); });
  };
  // shop
  p.querySelectorAll('[data-shoptab]').forEach(b => b.onclick = () => {
    shopTab = b.dataset.shoptab; sfx('click');
    if (shopTab !== 'cars') { dealerSel = null; app.refreshCar(true); }
    showHub('shop');
  });
  p.querySelectorAll('[data-shopitem]').forEach(b => b.onclick = () => {
    const it = S.state.shop.items.find(i => i.id === b.dataset.shopitem);
    if (!it) return;
    sfx('click');
    const price = S.shopPrice(it);
    modal(`${itemDetailHtml(it)}
      <div class="modal-actions">
        <button class="btn glow" data-buy ${S.state.coins < price ? 'disabled' : ''}>Buy for 🪙 ${price.toLocaleString()}</button>
        <button class="btn ghost" data-mclose>Close</button>
      </div>`, m => {
      m.querySelector('[data-buy]').onclick = () => {
        const got = S.buyShopItem(it.id);
        if (!got) { sfx('error'); toast('Not enough coins'); return; }
        sfx('loot'); closeModal(); toast(`✅ ${got.name} added to your parts`); showHub('shop');
      };
    });
  });
  const rr = p.querySelector('[data-reroll]');
  if (rr) rr.onclick = () => { if (S.rerollShop()) { sfx('loot'); showHub('shop'); } else { sfx('error'); toast('Not enough coins'); } };
  p.querySelectorAll('[data-dealer]').forEach(b => b.onclick = () => {
    const car = CAR_BY_ID[b.dataset.dealer];
    sfx('click');
    dealerSel = car.id;
    app.previewCar(car);
    showHub('shop');
  });
  const buyCarBtn = p.querySelector('[data-buycar]');
  if (buyCarBtn) buyCarBtn.onclick = () => {
    const car = CAR_BY_ID[buyCarBtn.dataset.buycar];
    if (!S.carUnlocked(car)) { sfx('error'); toast(`🔒 Unlocks at level ${car.unlock}`); return; }
    const price = S.carPrice(car);
    if (S.state.coins < price) { sfx('error'); toast(`You need ${price.toLocaleString()} 🪙`); return; }
    confirmModal(`Buy the ${car.name} for ${price.toLocaleString()} coins?`, () => {
      S.buyCar(car); sfx('levelup'); dealerSel = null; app.refreshCar(true); showHub('car'); toast(`🚗 ${car.name} added to your garage!`);
    });
  };
  p.querySelectorAll('[data-crate]').forEach(b => b.onclick = () => {
    const crate = CRATES.find(c => c.id === b.dataset.crate);
    const item = S.buyCrate(crate);
    if (!item) { sfx('error'); toast('Not enough coins'); return; }
    item.isNew = true; S.save();
    showHub('shop');
    revealModal([item], 'Crate opened!');
  });
  // car
  p.querySelectorAll('[data-car-id]').forEach(b => b.onclick = () => {
    const car = CAR_BY_ID[b.dataset.carId];
    if (S.state.carId === car.id) return;
    S.switchCar(car); sfx('equip'); showHub('car');
  });
  const toDealer = p.querySelector('[data-to-dealer]');
  if (toDealer) toDealer.onclick = () => { shopTab = 'cars'; sfx('click'); showHub('shop'); };
  p.querySelectorAll('[data-livery]').forEach(b => b.onclick = () => { S.state.livery = b.dataset.livery; S.save(); sfx('equip'); showHub('car'); });
  p.querySelectorAll('[data-paint]').forEach(b => b.onclick = () => { S.state.paint = b.dataset.paint; S.save(); sfx('equip'); showHub('car'); });
}

function skillBlockReason(sk) {
  const r = S.state.skills[sk.id] || 0;
  if (r >= sk.max) return 'Skill is at max rank';
  if (sk.req && (S.state.skills[sk.req[0]] || 0) < sk.req[1]) return `Requires: ${SKILL_BY_ID[sk.req[0]].label} rank ${sk.req[1]}`;
  if (S.state.skillPoints <= 0) return 'No skill points — level up by racing';
  return '';
}

// ---------------- Events ----------------
function renderEvents() {
  const lvl = S.state.level;
  return `
    <div class="panel-head"><h2>🏁 Race events</h2><button class="icon-btn" data-close>✕</button></div>
    <div class="event-list">
      ${EVENTS.map(ev => {
        const locked = !S.eventUnlocked(ev);
        const best = S.state.best[ev.id];
        const th = THEMES[ev.theme];
        return `<button class="event-card ${locked ? 'locked' : ''}" data-event="${ev.id}" style="--sky1:${th.sky[0]};--sky2:${th.sky[1]}">
          <div class="ev-main">
            <div class="ev-name">${ev.name}</div>
            <div class="ev-meta">${th.label} · ${ev.laps} laps · ${ev.opponents} rivals</div>
          </div>
          <div class="ev-side">
            <div class="ev-lvl">${locked ? '🔒 ' : ''}Level ${ev.level}</div>
            <div class="ev-best">${best ? ['', '🥇', '🥈', '🥉'][best] || `#${best}` : ''}</div>
          </div>
        </button>`;
      }).join('')}
    </div>`;
}

// ---------------- Parts ----------------
function itemIcon(it, small = false) {
  const r = RARITY(it.rarity);
  return `<div class="item-icon ${small ? 'sm' : ''} r-${it.rarity}" style="--rc:${r.color};--bc:${BRAND_BY_ID[it.brand].color}">${SLOT_BY_ID[it.slot].icon}</div>`;
}
function renderParts() {
  const st = S.state;
  const eqIds = new Set(Object.values(st.equipped));
  let list = st.inventory.slice();
  if (partsFilter !== 'all') list = list.filter(i => i.slot === partsFilter);
  list.sort((a, b) => (eqIds.has(b.id) - eqIds.has(a.id)) || (RARITY_INDEX[b.rarity] - RARITY_INDEX[a.rarity]) || (S.itemPower(b) - S.itemPower(a)));
  const counts = S.brandCounts();
  return `
    <div class="panel-head" data-mark-seen><h2>🧰 Parts <small>(${st.inventory.length})</small></h2><button class="icon-btn" data-close>✕</button></div>
    <div class="slot-row">
      ${SLOTS.map(s => {
        const it = st.equipped[s.id] && S.getItem(st.equipped[s.id]);
        return `<button class="slot-tile ${partsFilter === s.id ? 'on' : ''}" data-filter="${s.id}" ${it ? `style="--rc:${RARITY(it.rarity).color}"` : ''}>
          <span class="ic">${s.icon}</span><span class="nm">${s.label}</span>${it ? `<i class="dot" style="background:${BRAND_BY_ID[it.brand].color}"></i>` : '<i class="empty">empty</i>'}
        </button>`;
      }).join('')}
      <button class="slot-tile ${partsFilter === 'all' ? 'on' : ''}" data-filter="all"><span class="ic">📦</span><span class="nm">All</span></button>
    </div>
    ${Object.keys(counts).length ? `<div class="set-strip">${Object.entries(counts).map(([b, n]) => {
      const br = BRAND_BY_ID[b];
      return `<span class="set-chip" style="--bc:${br.color}">${br.name} ${n}/5 ${SET_THRESHOLDS.map(t => `<i class="${n >= t ? 'on' : ''}"></i>`).join('')}</span>`;
    }).join('')}</div>` : ''}
    <div class="item-list">
      ${list.length ? list.map(it => {
        const eqItem = st.equipped[it.slot] && S.getItem(st.equipped[it.slot]);
        const diff = S.itemPower(it) - (eqItem ? S.itemPower(eqItem) : 0);
        const isEq = eqIds.has(it.id);
        return `<button class="item-row ${isEq ? 'equipped' : ''}" data-item="${it.id}">
          ${itemIcon(it)}
          <div class="ir-body">
            <div class="ir-name" style="color:${RARITY(it.rarity).color}">${esc(it.name)} ${it.isNew ? '<b class="new">NEW</b>' : ''}</div>
            <div class="ir-meta">${RARITY(it.rarity).label} · ${BRAND_BY_ID[it.brand].name} · Lv${it.level}</div>
          </div>
          <div class="ir-power">${isEq ? '<span class="eq">Equipped</span>' : diff ? `<span class="${diff > 0 ? 'up' : 'down'}">${diff > 0 ? '▲' : '▼'}${Math.abs(diff)}</span>` : ''}<b>${S.itemPower(it)}</b></div>
        </button>`;
      }).join('') : '<div class="empty-list">No parts here yet. Win races or open crates!</div>'}
    </div>
    <button class="btn ghost small" data-salvage-commons>♻️ Salvage all unequipped common/uncommon parts</button>`;
}

function itemDetailHtml(it, showCompare = true) {
  const st = S.state;
  const r = RARITY(it.rarity), br = BRAND_BY_ID[it.brand];
  const eqItem = st.equipped[it.slot] && S.getItem(st.equipped[it.slot]);
  const cmp = showCompare && eqItem && eqItem.id !== it.id ? eqItem : null;
  const counts = S.brandCounts();
  const have = counts[br.id] || 0;
  const keys = new Set([...Object.keys(it.stats), ...(cmp ? Object.keys(cmp.stats) : [])]);
  return `
    <div class="item-card r-${it.rarity}" style="--rc:${r.color};--bc:${br.color}">
      <div class="ic-top">${itemIcon(it)}<div>
        <div class="ic-name">${esc(it.name)}</div>
        <div class="ic-rar" style="color:${r.color}">${r.label} · ${SLOT_BY_ID[it.slot].label} · Lv${it.level}</div>
      </div></div>
      <div class="ic-stats">${[...keys].map(k => statLine(k, it.stats[k] || 0, cmp ? (it.stats[k] || 0) - (cmp.stats[k] || 0) : 0)).join('')}</div>
      <div class="ic-set" style="--bc:${br.color}">
        <div class="set-name">${br.name} set <small>— ${br.label}</small> <span>(${have} equipped)</span></div>
        ${SOURCE_TAG[br.source] ? `<div class="src-tag">${SOURCE_TAG[br.source]}</div>` : ''}
        ${br.bonuses.map((b, i) => `<div class="set-bonus ${have >= SET_THRESHOLDS[i] ? 'on' : ''}">(${SET_THRESHOLDS[i]}) ${b.text}</div>`).join('')}
      </div>
      ${cmp ? `<div class="ic-cmp">Compared to: <span style="color:${RARITY(cmp.rarity).color}">${esc(cmp.name)}</span></div>` : ''}
    </div>`;
}

function showItem(it) {
  if (!it) return;
  if (it.isNew) { delete it.isNew; S.save(); }
  const isEq = S.state.equipped[it.slot] === it.id;
  modal(`
    ${itemDetailHtml(it)}
    <div class="modal-actions">
      ${isEq ? '<button class="btn ghost" data-unequip>Unequip</button>' : '<button class="btn glow" data-equip>Equip</button>'}
      <button class="btn danger" data-salvage>♻️ Salvage (+${S.salvageValue(it)} 🪙)</button>
      <button class="btn ghost" data-mclose>Close</button>
    </div>`, m => {
    const eq = m.querySelector('[data-equip]');
    if (eq) eq.onclick = () => { S.equip(it); sfx('equip'); closeModal(); showHub('parts'); };
    const un = m.querySelector('[data-unequip]');
    if (un) un.onclick = () => { S.unequip(it.slot); sfx('click'); closeModal(); showHub('parts'); };
    m.querySelector('[data-salvage]').onclick = () => {
      const doIt = () => { const v = S.salvageValue(it); S.salvage(it); sfx('loot'); toast(`+${v} 🪙`); closeModal(); showHub('parts'); };
      if (RARITY_INDEX[it.rarity] >= 3 || isEq) confirmModal(`Salvage ${it.name}?`, doIt); else doIt();
    };
  });
}

// ---------------- Skills ----------------
function renderSkills() {
  const st = S.state;
  return `
    <div class="panel-head"><h2>🌳 Skill tree <span class="sp">Points: <b>${st.skillPoints}</b></span></h2><button class="icon-btn" data-close>✕</button></div>
    <div class="skill-tree">
      ${SKILL_BRANCHES.map(br => `
        <div class="branch" style="--brc:${br.color}">
          <div class="branch-title">${br.label}</div>
          ${SKILLS.filter(s => s.branch === br.id).map((sk, i) => {
            const r = st.skills[sk.id] || 0;
            const reqOk = !sk.req || (st.skills[sk.req[0]] || 0) >= sk.req[1];
            const cls = r >= sk.max ? 'maxed' : !reqOk ? 'locked' : S.canLearn(sk) ? 'avail' : r > 0 ? 'some' : 'idle';
            return `${i ? `<div class="link ${reqOk ? 'on' : ''}"></div>` : ''}
              <button class="skill ${cls}" data-skill="${sk.id}">
                <div class="sk-name">${sk.label}</div>
                <div class="sk-pips">${Array.from({ length: sk.max }, (_, j) => `<i class="${j < r ? 'on' : ''}"></i>`).join('')}</div>
                <div class="sk-desc">${sk.desc}</div>
                ${sk.req && !reqOk ? `<div class="sk-req">🔒 ${SKILL_BY_ID[sk.req[0]].label} ${sk.req[1]}</div>` : ''}
              </button>`;
          }).join('')}
        </div>`).join('')}
    </div>
    <button class="btn ghost small" data-respec>↺ Reset skills (${S.respecCost()} 🪙)</button>`;
}

// ---------------- Shop ----------------
function renderShop() {
  const tabs = [['parts', '🔧 Parts'], ['crates', '📦 Crates'], ['cars', '🚗 Dealership']];
  return `
    <div class="panel-head"><h2>🛒 Shop</h2><button class="icon-btn" data-close>✕</button></div>
    <div class="tabs">${tabs.map(([id, he]) => `<button class="tab ${shopTab === id ? 'on' : ''}" data-shoptab="${id}">${he}</button>`).join('')}</div>
    ${shopTab === 'parts' ? renderShopParts() : shopTab === 'crates' ? renderCrates() : renderDealer()}`;
}

function renderShopParts() {
  const items = S.shopStock();
  return `
    <p class="muted">Specific parts up to <b style="color:${RARITIES[2].color}">Rare</b>. Stock changes after every race.
      <b style="color:${RARITIES[3].color}">Epic</b> and <b style="color:${RARITIES[4].color}">Legendary</b> parts only come from crates and races.</p>
    <div class="shop-grid">
      ${items.length ? items.map(it => {
        const price = S.shopPrice(it);
        const eqItem = S.state.equipped[it.slot] && S.getItem(S.state.equipped[it.slot]);
        const diff = S.itemPower(it) - (eqItem ? S.itemPower(eqItem) : 0);
        return `<button class="shop-item" data-shopitem="${it.id}" style="--rc:${RARITY(it.rarity).color}">
          ${itemIcon(it)}
          <div class="si-name" style="color:${RARITY(it.rarity).color}">${esc(it.name)}</div>
          <div class="si-meta">${SLOT_BY_ID[it.slot].label} · Lv${it.level} ${diff > 0 ? `<span class="up">▲${diff}</span>` : ''}</div>
          <div class="crate-price ${S.state.coins < price ? 'no' : ''}">🪙 ${price.toLocaleString()}</div>
        </button>`;
      }).join('') : '<div class="empty-list">Sold out! Come back after the next race.</div>'}
    </div>
    <button class="btn ghost small" data-reroll>🔄 Restock (${S.rerollCost()} 🪙)</button>
    <div class="exclusive-note">
      <span style="color:${BRAND_BY_ID.phantom.color}">◆ Phantom Labs</span> — ${SOURCE_TAG.crate} ·
      <span style="color:${BRAND_BY_ID.apex.accent}">◆ Apex Champions</span> — ${SOURCE_TAG.race}
    </div>`;
}

function renderCrates() {
  const { total } = S.computeStats();
  return `
    <p class="muted">Items match your level (${S.state.level}). Your luck (${Math.round(total.luck)} 🍀) improves the odds of rare items.</p>
    <div class="crate-list">
      ${CRATES.map(c => `
        <button class="crate" data-crate="${c.id}" style="--cc:${c.color}">
          <div class="crate-box">${c.id === 'phantom' ? '🔮' : c.id === 'legendary' ? '👑' : '📦'}</div>
          <div class="crate-name">${c.label}</div>
          <div class="crate-odds">${c.minRarity ? `Minimum: <b style="color:${RARITIES[c.minRarity].color}">${RARITIES[c.minRarity].label}</b>` : 'All rarities'}
            <br><span style="color:${BRAND_BY_ID.phantom.color}">${c.phantom >= 1 ? 'Guaranteed Phantom part' : `${Math.round(c.phantom * 100)}% Phantom`}</span></div>
          <div class="crate-price ${S.state.coins < c.price ? 'no' : ''}">🪙 ${c.price.toLocaleString()}</div>
        </button>`).join('')}
    </div>
    <div class="rarity-legend">${RARITIES.map(r => `<span style="color:${r.color}">● ${r.label}</span>`).join('')}</div>`;
}

function renderDealer() {
  const st = S.state, max = 70;
  const sel = dealerSel && CAR_BY_ID[dealerSel];
  return `
    <p class="muted">New cars unlock for purchase as you level up. Tap a car to preview it.</p>
    ${sel ? `<div class="dealer-card ${sel.cls === 'L' ? 'legend' : ''}" style="--cc:${CLS_COLOR[sel.cls]}">
      <div class="dc-head"><b>${sel.name}</b><i class="cls">${sel.cls === 'L' ? '★' : sel.cls}</i></div>
      ${sel.cls === 'L' ? '<div class="legend-tag">★ LEGENDARY</div>' : ''}
      <div class="cc-real">Inspired by ${sel.real}</div>
      <div class="cc-desc">${sel.label}</div>
      ${STAT_KEYS.map(k => `<div class="bar-row"><span>${STATS[k].icon} ${STATS[k].label}</span><div class="bar"><div style="width:${(sel.base[k] / max) * 100}%"></div></div><em>${sel.base[k]}</em></div>`).join('')}
      ${st.ownedCars.includes(sel.id) ? '<div class="owned">✔ Owned</div>'
        : S.carUnlocked(sel) ? `<button class="btn glow" data-buycar="${sel.id}">Buy for 🪙 ${S.carPrice(sel).toLocaleString()}</button>`
        : `<button class="btn ghost" data-buycar="${sel.id}">🔒 Unlocks at level ${sel.unlock}</button>`}
    </div>` : ''}
    <div class="car-list">${CARS.map(car => {
      const owned = st.ownedCars.includes(car.id), open = S.carUnlocked(car);
      return `<button class="car-row ${dealerSel === car.id ? 'cur' : ''} ${open ? '' : 'locked'} ${car.cls === 'L' ? 'legend' : ''}" data-dealer="${car.id}">
        <i class="cls" style="--cc:${CLS_COLOR[car.cls]}">${car.cls === 'L' ? '★' : car.cls}</i>
        <div><b>${car.name}</b><small>${car.real}</small></div>
        <span>${owned ? '✔' : open ? `🪙 ${car.price.toLocaleString()}` : `🔒 Lv ${car.unlock}`}</span>
      </button>`;
    }).join('')}</div>`;
}

// ---------------- Car panel ----------------
function renderCarPanel() {
  const st = S.state;
  const { total, parts, fx, activeSets } = S.computeStats();
  const fxList = Object.entries(fx).filter(([k, v]) => v && FX_TEXT[k]).map(([k, v]) => FX_TEXT[k](v));
  return `
    <div class="panel-head"><h2>🚗 ${CAR_BY_ID[st.carId].name}</h2><button class="icon-btn" data-close>✕</button></div>
    <table class="stat-table">
      <tr><th></th><th>Base</th><th>Parts</th><th>Sets</th><th>Skills</th><th>Total</th></tr>
      ${STAT_KEYS.map(k => `<tr><td>${STATS[k].icon} ${STATS[k].label}</td><td>${parts.base[k] || 0}</td><td>${parts.gear[k] || 0}</td><td>${parts.sets[k] || 0}</td><td>${parts.skills[k] || 0}</td><td><b>${Math.round(total[k])}</b></td></tr>`).join('')}
    </table>
    <h3>Active sets</h3>
    ${activeSets.length ? activeSets.map(({ brand, count }) => `
      <div class="ic-set" style="--bc:${brand.color}">
        <div class="set-name">${brand.name} <span>(${count}/5)</span></div>
        ${brand.bonuses.map((b, i) => `<div class="set-bonus ${count >= SET_THRESHOLDS[i] ? 'on' : ''}">(${SET_THRESHOLDS[i]}) ${b.text}</div>`).join('')}
      </div>`).join('') : '<p class="muted">Equip 2+ parts from the same brand to activate a set bonus.</p>'}
    <h3>Special effects</h3>
    ${fxList.length ? `<ul class="fx-list">${fxList.map(t => `<li>✨ ${t}</li>`).join('')}</ul>` : '<p class="muted">None yet — get them from sets and the skill tree.</p>'}
    <h3>Your garage (${st.ownedCars.length}/${CARS.length})</h3>
    <div class="car-list">${CARS.filter(car => st.ownedCars.includes(car.id)).map(car => {
      const cur = st.carId === car.id;
      return `<button class="car-row ${cur ? 'cur' : ''}" data-car-id="${car.id}">
        <i class="cls" style="--cc:${CLS_COLOR[car.cls]}">${car.cls}</i>
        <div><b>${car.name}</b><small>Inspired by ${car.real}</small></div>
        <span>${cur ? 'In use' : 'Select'}</span>
      </button>`;
    }).join('')}</div>
    <button class="btn ghost small" data-to-dealer>🚗 Go to dealership</button>
    <h3>Paint</h3>
    <div class="paints">${PAINTS.map(p => `<button class="paint ${st.paint === p ? 'on' : ''}" style="background:${p}" data-paint="${p}"></button>`).join('')}</div>
    <h3>Livery</h3>
    <div class="liveries">${LIVERIES.map(l => `<button class="liv ${st.livery === l.id ? 'on' : ''}" data-livery="${l.id}">${l.label}</button>`).join('')}</div>
    <h3>Stats</h3>
    <p class="muted">Races: ${st.record.races} · Wins: ${st.record.wins} · Podiums: ${st.record.podiums}</p>
`;
}

// ---------------- Results ----------------
export function showResults(event, result, rewards, levels) {
  const place = result.place;
  showHub(null);
  const medal = ['', '🥇', '🥈', '🥉'][place] || '🏁';
  modal(`
    <div class="results">
      <div class="res-place">${medal} ${ordinal(place)} place</div>
      <div class="res-ev">${event.name} · ${result.time ? fmtTime(result.time) : ''}</div>
      <ol class="standings">${result.standings.map(s => `<li class="${s.isPlayer ? 'me' : ''}">${esc(s.name)} <span>${s.time ? fmtTime(s.time) : 'DNF'}</span></li>`).join('')}</ol>
      <div class="res-rewards"><span>✨ +${rewards.xp} XP</span><span>🪙 +${rewards.coins}</span></div>
      ${levels.length ? `<div class="levelup">⭐ Level ${levels[levels.length - 1]} reached! +${levels.length} skill points</div>` : ''}
      <h3>Loot (${rewards.items.length})</h3>
      <div class="loot-row">${rewards.items.length ? rewards.items.map((it, i) => `
        <button class="loot-card r-${it.rarity}" data-loot="${it.id}" style="--rc:${RARITY(it.rarity).color};animation-delay:${0.3 + i * 0.35}s">
          ${itemIcon(it)}<div class="lc-name">${esc(it.name)}</div><div class="lc-rar">${RARITY(it.rarity).label}</div>
        </button>`).join('') : '<p class="muted">No loot this time — try for a podium!</p>'}</div>
    </div>
    <div class="modal-actions">
      <button class="btn glow" data-again>🔁 Race again</button>
      <button class="btn" data-parts>🧰 Parts</button>
      <button class="btn ghost" data-mclose>Garage</button>
    </div>`, m => {
    m.querySelector('[data-again]').onclick = () => { closeModal(); app.startRace(event); };
    m.querySelector('[data-parts]').onclick = () => { closeModal(); showHub('parts'); };
    m.querySelectorAll('[data-loot]').forEach(b => b.onclick = () => { const it = S.getItem(b.dataset.loot); closeModal(); showHub('parts'); showItem(it); });
  });
  const best = Math.max(-1, ...rewards.items.map(i => RARITY_INDEX[i.rarity]));
  setTimeout(() => sfx(best >= 4 ? 'legendary' : rewards.items.length ? 'loot' : 'click'), 400);
  if (levels.length) setTimeout(() => sfx('levelup'), 1200);
}

function revealModal(items, title) {
  const it = items[0];
  const best = RARITY_INDEX[it.rarity];
  modal(`
    <div class="reveal r-${it.rarity}" style="--rc:${RARITY(it.rarity).color}">
      <h2>${title}</h2>
      <div class="reveal-burst"></div>
      ${itemDetailHtml(it)}
    </div>
    <div class="modal-actions">
      <button class="btn glow" data-equip>Equip now</button>
      <button class="btn ghost" data-mclose>Keep in inventory</button>
    </div>`, m => {
    m.querySelector('[data-equip]').onclick = () => { S.equip(it); delete it.isNew; S.save(); sfx('equip'); closeModal(); showHub('parts'); };
  });
  sfx(best >= 4 ? 'legendary' : 'loot');
}

// ---------------- modal / toast helpers ----------------
function modal(html, bind) {
  const m = $('#modal');
  m.innerHTML = `<div class="modal-back"></div><div class="modal-box">${html}</div>`;
  m.classList.add('open');
  m.querySelector('.modal-back').onclick = closeModal;
  m.querySelectorAll('[data-mclose]').forEach(b => b.onclick = () => { sfx('click'); closeModal(); });
  if (bind) bind(m);
}
export function closeModal() { const m = $('#modal'); m.classList.remove('open'); m.innerHTML = ''; }
// ---------------- Settings ----------------
const QUALITY_INFO = { high: 'Best look: shadows, reflections, anti-aliasing', medium: 'Balanced for most phones', low: 'Fastest: no shadows, lower resolution' };
function showSettings() {
  const models = Object.keys(MODEL_FILES), ok = models.filter(id => modelFor(id)).length;
  const slider = (k, label) => `<label class="set-row"><span>${label}</span>
    <input type="range" min="0" max="100" step="5" value="${Math.round(getVolume(k) * 100)}" data-vol="${k}"><em data-volv="${k}">${Math.round(getVolume(k) * 100)}%</em></label>`;
  modal(`<h2>⚙️ Settings</h2>
    <h3>Graphics</h3>
    <div class="seg">${Object.entries(QUALITIES).map(([k, l]) => `<button class="seg-btn ${gfx.quality === k ? 'on' : ''}" data-q="${k}">${k === 'medium' ? 'Medium' : l}</button>`).join('')}</div>
    <p class="muted small" data-qinfo>${QUALITY_INFO[gfx.quality]}</p>
    <h3>Sound</h3>
    <label class="set-row"><span>Sound</span><button class="toggle ${isMuted() ? '' : 'on'}" data-mute>${isMuted() ? 'Off' : 'On'}</button></label>
    ${slider('master', 'Master volume')}
    ${slider('sfx', 'Effects')}
    ${slider('engine', 'Engine')}
    <h3>Game</h3>
    <p class="muted small">Detailed car models loaded: ${ok}/${models.length}</p>
    <div class="set-btns">
      <button class="btn ghost small" data-refresh>🔄 Load latest version</button>
      <button class="btn ghost small" data-credits>📜 Credits</button>
    </div>
    <h3>Testing</h3>
    <label class="set-row"><span style="flex:1">🛠️ Admin mode<br><small class="muted">Everything unlocked, on a separate test save</small></span><button class="toggle ${S.admin ? 'on' : ''}" data-admintoggle>${S.admin ? 'On' : 'Off'}</button></label>
    ${S.admin ? '<button class="btn small glow" data-admintools>🛠️ Admin tools</button>' : ''}
    <h3 class="danger-h">Danger zone</h3>
    <button class="btn danger small" data-reset>🗑️ Reset saved progress</button>
    <div class="modal-actions"><button class="btn ghost" data-mclose>Close</button></div>`, m => {
    m.querySelectorAll('[data-q]').forEach(b => b.onclick = () => {
      gfx.set(b.dataset.q); sfx('click');
      m.querySelectorAll('[data-q]').forEach(x => x.classList.toggle('on', x === b));
      m.querySelector('[data-qinfo]').textContent = QUALITY_INFO[b.dataset.q];
    });
    const mu = m.querySelector('[data-mute]');
    mu.onclick = () => { setMuted(!isMuted()); mu.classList.toggle('on', !isMuted()); mu.textContent = isMuted() ? 'Off' : 'On'; sfx('click'); };
    m.querySelectorAll('[data-vol]').forEach(r => {
      r.oninput = () => { setVolume(r.dataset.vol, r.value / 100); m.querySelector(`[data-volv="${r.dataset.vol}"]`).textContent = r.value + '%'; };
      r.onchange = () => sfx('click');
    });
    m.querySelector('[data-refresh]').onclick = () => { sfx('click'); reloadLatest(); };
    m.querySelector('[data-credits]').onclick = () => { sfx('click'); showCredits(); };
    m.querySelector('[data-reset]').onclick = () => { sfx('click'); confirmReset(); };
    m.querySelector('[data-admintoggle]').onclick = () => { sfx('click'); S.admin ? switchAdmin(false) : confirmAdmin(); };
    const at = m.querySelector('[data-admintools]'); if (at) at.onclick = () => { sfx('click'); showAdmin(); };
  });
}

// ---------------- Admin (test) mode ----------------
function confirmAdmin() {
  modal(`<h2>🛠️ Admin mode</h2>
    <p class="confirm-text">Opens <b>everything</b> for testing: all cars, all races and tracks, max level, unlimited coins and skill points, plus a tool to create any part (any slot, brand and rarity).<br><br>
    It runs on a <b>separate test save</b>: your real progress is kept safe and comes back exactly as it was when you turn admin mode off.</p>
    <div class="modal-actions"><button class="btn glow" data-yes>Turn on</button><button class="btn ghost" data-mclose>Cancel</button></div>`,
  m => { m.querySelector('[data-yes]').onclick = () => switchAdmin(true); });
}
function switchAdmin(on) {
  closeModal();
  const st = S.setAdmin(on);
  if (st) showHub(null); else showSelect();
  toast(on ? '🛠️ Admin mode on: test save loaded' : 'Admin mode off: your progress is back');
}

let adminPick = { slot: 'all', brand: 'volkar', rarity: 'legendary', level: null, equip: true };
function showAdmin() {
  const st = S.state, a = adminPick;
  if (a.level == null) a.level = st.level;
  const opt = (list, cur) => list.map(([v, l]) => `<option value="${v}" ${String(cur) === String(v) ? 'selected' : ''}>${esc(l)}</option>`).join('');
  modal(`<h2>🛠️ Admin tools</h2>
    <p class="muted small">Test save · Level ${st.level} · 🪙 ${st.coins.toLocaleString()} · ${st.inventory.length} parts · ${st.skillPoints} skill points</p>
    <h3>Create parts</h3>
    <div class="admin-grid">
      <label>Slot<select data-a="slot">${opt([['all', 'All 6 slots (full set)'], ...SLOTS.map(s => [s.id, `${s.icon} ${s.label}`])], a.slot)}</select></label>
      <label>Brand<select data-a="brand">${opt(BRANDS.map(b => [b.id, b.name + (SOURCE_TAG[b.source] ? ' (' + (b.source === 'crate' ? 'crate' : 'race') + ' only)' : '')]), a.brand)}</select></label>
      <label>Rarity<select data-a="rarity">${opt(RARITIES.map(r => [r.id, r.label]), a.rarity)}</select></label>
      <label>Part level<select data-a="level">${opt(Array.from({ length: MAX_LEVEL }, (_, i) => [i + 1, i + 1]), a.level)}</select></label>
    </div>
    <label class="set-row"><span>Equip right away</span><button class="toggle ${a.equip ? 'on' : ''}" data-aequip>${a.equip ? 'On' : 'Off'}</button></label>
    <div class="set-btns">
      <button class="btn glow small" data-agive>➕ Create</button>
      <button class="btn ghost small" data-aeverything>📦 One of every part (all brands × slots)</button>
    </div>
    <h3>Player</h3>
    <div class="admin-grid">
      <label>Player level<select data-alevel>${opt(Array.from({ length: MAX_LEVEL }, (_, i) => [i + 1, i + 1]), st.level)}</select></label>
    </div>
    <div class="set-btns">
      <button class="btn ghost small" data-acoins>🪙 +1,000,000 coins</button>
      <button class="btn ghost small" data-askmax>🌳 Max all skills</button>
      <button class="btn ghost small" data-askreset>↩️ Reset skills</button>
      <button class="btn ghost small" data-aclear>🧹 Remove unequipped parts</button>
    </div>
    <h3 class="danger-h">Test save</h3>
    <button class="btn danger small" data-arestart>♻️ Start a fresh test save</button>
    <div class="modal-actions"><button class="btn ghost" data-mclose>Close</button></div>`, m => {
    m.querySelectorAll('[data-a]').forEach(sel => sel.onchange = () => { a[sel.dataset.a] = sel.dataset.a === 'level' ? +sel.value : sel.value; });
    const eq = m.querySelector('[data-aequip]');
    eq.onclick = () => { a.equip = !a.equip; eq.classList.toggle('on', a.equip); eq.textContent = a.equip ? 'On' : 'Off'; sfx('click'); };
    const done = msg => { sfx('loot'); toast(msg); showHub(); showAdmin(); };
    m.querySelector('[data-agive]').onclick = () => {
      const slots = a.slot === 'all' ? SLOTS.map(s => s.id) : [a.slot];
      slots.forEach(sl => S.adminGive(sl, a.brand, a.rarity, a.level, a.equip));
      done(`Created ${slots.length} ${RARITY(a.rarity).label} ${BRAND_BY_ID[a.brand].name} part${slots.length > 1 ? 's' : ''}`);
    };
    m.querySelector('[data-aeverything]').onclick = () => {
      BRANDS.forEach(b => SLOTS.forEach(sl => S.adminGive(sl.id, b.id, a.rarity, a.level, false)));
      done(`Created ${BRANDS.length * SLOTS.length} ${RARITY(a.rarity).label} parts`);
    };
    m.querySelector('[data-alevel]').onchange = e => { S.adminSet({ level: +e.target.value, xp: 0 }); done(`Level set to ${e.target.value}`); };
    m.querySelector('[data-acoins]').onclick = () => { S.adminSet({ coins: st.coins + 1000000 }); done('+1,000,000 coins'); };
    m.querySelector('[data-askmax]').onclick = () => { S.adminMaxSkills(); done('All skills maxed'); };
    m.querySelector('[data-askreset]').onclick = () => { S.adminResetSkills(); done('Skills reset'); };
    m.querySelector('[data-aclear]').onclick = () => {
      const eqIds = new Set(Object.values(st.equipped));
      S.adminSet({ inventory: st.inventory.filter(i => eqIds.has(i.id)) });
      done('Unequipped parts removed');
    };
    m.querySelector('[data-arestart]').onclick = () => { S.resetSave(); S.newAdminGame(); done('Fresh test save'); };
  });
}

function confirmReset() {
  modal(`<h2>⚠️ Are you sure?</h2>
    <p class="confirm-text">This deletes <b>all</b> your progress: level, coins, cars, parts and skills. The game starts over from the beginning.<br><b>This cannot be undone.</b></p>
    <div class="modal-actions"><button class="btn danger" data-yes>Yes, delete everything</button><button class="btn ghost" data-mclose>Cancel</button></div>`,
  m => { m.querySelector('[data-yes]').onclick = () => { closeModal(); S.resetSave(); showSelect(); toast('Progress reset'); }; });
}

/** drop the offline copy (service worker + caches) and reload, so the newest files are fetched */
async function reloadLatest() {
  toast('Loading the latest version…');
  try {
    if ('serviceWorker' in navigator) for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister();
    if (window.caches) for (const k of await caches.keys()) await caches.delete(k);
  } catch {}
  const u = new URL(location.href);
  u.searchParams.set('v', Date.now());
  location.replace(u.toString());
}

function showCredits() {
  modal(`<h2>Credits</h2>
    <p class="muted">Gear Saga · built with three.js (MIT) and Capacitor (MIT).</p>
    <h3>3D car models</h3>
    <ul class="credits">${MODEL_CREDITS.map(c => `<li><b>${esc(c.car)}</b>: based on "${esc(c.title)}"${c.author ? ` by ${esc(c.author)}` : " from Blend Swap"}, ${esc(c.license)}, converted and modified for the game.<br><small>${esc(c.url)}</small></li>`).join('')}</ul>
    <div class="modal-actions"><button class="btn ghost" data-mclose>Close</button></div>`);
}

function confirmModal(text, yes) {
  modal(`<p class="confirm-text">${esc(text)}</p><div class="modal-actions"><button class="btn danger" data-yes>Yes</button><button class="btn ghost" data-mclose>Cancel</button></div>`,
    m => { m.querySelector('[data-yes]').onclick = () => { closeModal(); yes(); }; });
}
export function toast(msg) {
  const t = document.createElement('div');
  t.className = 'toast';
  t.textContent = msg;
  $('#toasts').appendChild(t);
  setTimeout(() => t.remove(), 2800);
}
export function clearUI() { ui().innerHTML = ''; closeModal(); }
