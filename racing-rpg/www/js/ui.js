// ============================================================
//  UI: car select, hub (garage), parts, skills, shop, events,
//  item details, race results
// ============================================================
import {
  STATS, STAT_KEYS, RARITIES, RARITY_INDEX, SLOTS, SLOT_BY_ID, BRANDS, BRAND_BY_ID, SET_THRESHOLDS,
  CARS, CAR_BY_ID, PAINTS, EVENTS, THEMES, SKILLS, SKILL_BRANCHES, SKILL_BY_ID, CRATES, xpToNext, MAX_LEVEL,
} from './data.js';
import { LIVERIES } from './bodies.js';
import * as S from './state.js';
import { sfx, isMuted, setMuted, unlockAudio } from './audio.js';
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
const CLS_COLOR = { D: '#9aa4ae', C: '#52d46a', B: '#3fa2ff', A: '#b86bff', S: '#ff9a1f' };
const SOURCE_TAG = { crate: '🎁 רק בתיבות', race: '🏆 רק בזכייה במירוצים' };

export function initUI(appApi) {
  app = appApi;
  document.addEventListener('pointerdown', unlockAudio, { once: true });
  window.addEventListener('resize', () => layoutShift());
}

const RARITY = id => RARITIES[RARITY_INDEX[id]];
const statLine = (k, v, diff) => `<span class="stat"><i>${STATS[k].icon}</i>${v >= 0 ? '+' : ''}${v} ${STATS[k].he}${diff ? ` <em class="${diff > 0 ? 'up' : 'down'}">${diff > 0 ? '▲' : '▼'}${Math.abs(diff)}</em>` : ''}</span>`;

const FX_TEXT = {
  topSpeedPct: v => `+${v}% מהירות מרבית`,
  launch: () => 'זינוק טורבו בתחילת מירוץ',
  offroadResist: v => `-${Math.min(100, v)}% האטה מחוץ לכביש`,
  driftNitro: v => `דריפט ממלא ניטרו (x${v})`,
  nitroPowerPct: v => `+${v}% עוצמת ניטרו`,
  nitroRegen: () => 'ניטרו מתמלא עם הזמן',
  coinPct: v => `+${v}% מטבעות`,
  xpPct: v => `+${v}% XP`,
  extraLoot: v => `+${v} פריט שלל בכל מירוץ`,
  lootChance: v => `+${v}% סיכוי לשלל נוסף`,
  bumpResist: () => 'עמידות להתנגשויות',
  wallResist: () => 'קירות כמעט לא מאטים',
  slipstream: v => `סליפסטרים (x${v})`,
  lapRefill: () => 'ניטרו מלא בכל הקפה',
  goldenTouch: () => 'ניצחון = פריט נדיר+',
  nitroMin: v => `ניטרו נדלק מחדש כבר ב-${Math.max(5, 25 - v)}%`,
};

// ---------------- Car select ----------------
export function showSelect() {
  panel = null;
  const starters = CARS.filter(c => c.starter);
  const c = starters[selectIdx];
  app.garage.setCar(c.body, c.defaultPaint, {}, c.livery !== 'none' ? { type: c.livery, num: 7 } : null);
  app.garage.setShift('select');
  const max = 50;
  ui().innerHTML = `
    <div class="select-screen">
      <div class="logo">GEAR<span>SAGA</span></div>
      <div class="tagline">RPG של מירוצים — בחר את רכב הפתיחה שלך. עוד ${CARS.length - starters.length} רכבים נפתחים בסוכנות ככל שתעלה רמות</div>
      <div class="car-cards">
        ${starters.map((car, i) => `
          <button class="car-card ${i === selectIdx ? 'sel' : ''}" data-car="${i}">
            <div class="cc-name" style="color:${car.defaultPaint}">${car.name}</div>
            <div class="cc-real">בהשראת ${car.real}</div>
            <div class="cc-desc">${car.he}</div>
            ${STAT_KEYS.map(k => `<div class="bar-row"><span>${STATS[k].icon} ${STATS[k].he}</span><div class="bar"><div style="width:${(car.base[k] / max) * 100}%"></div></div></div>`).join('')}
          </button>`).join('')}
      </div>
      <button class="btn big glow" data-start>🏁 בחר את ${c.name} והתחל</button>
    </div>`;
  ui().querySelectorAll('[data-car]').forEach(b => b.onclick = () => { selectIdx = +b.dataset.car; sfx('click'); showSelect(); });
  $('[data-start]').onclick = () => {
    S.newGame(starters[selectIdx].id);
    sfx('levelup');
    showHub();
    toast('ברוך הבא! קיבלת 2 חלקי מתנה ונקודת כישור 🎁');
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
      <button class="icon-btn gfx-btn" data-gfx title="איכות גרפיקה">⚙️<small>${QUALITIES[gfx.quality]}</small></button>
      <button class="icon-btn" data-mute>${isMuted() ? '🔇' : '🔊'}</button>
    </div>
    ${panel ? `<div class="panel" data-panel>${renderPanel(panel)}</div>` : `
      <div class="hub-hint">
        <div class="car-title">${CAR_BY_ID[st.carId].name}</div>
        <div class="mini-stats">${STAT_KEYS.map(k => `<span>${STATS[k].icon} ${Math.round(total[k])}</span>`).join('')}</div>
        <button class="btn big glow" data-nav="race">🏁 למירוץ!</button>
      </div>`}
    <nav class="bottomnav">
      ${[['race', '🏁', 'מירוצים'], ['parts', '🧰', 'חלקים'], ['skills', '🌳', 'כישורים'], ['shop', '🛒', 'חנות'], ['car', '🚗', 'הרכב']].map(([id, ic, he]) => `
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
  const gq = $('[data-gfx]'); if (gq) gq.onclick = () => { const ks = Object.keys(QUALITIES); gfx.set(ks[(ks.indexOf(gfx.quality) + 1) % ks.length]); sfx('click'); showHub(); };
  const m = $('[data-mute]'); if (m) m.onclick = () => { setMuted(!isMuted()); showHub(); };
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
    if (ev.level > S.state.level + 1) { sfx('error'); toast(`נדרשת רמה ${ev.level - 1}`); return; }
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
    if (!junk.length) { toast('אין חלקים רגילים/לא שכיחים לפירוק'); return; }
    let coins = 0;
    junk.forEach(i => { coins += S.salvageValue(i); S.salvage(i); });
    sfx('loot'); toast(`פורקו ${junk.length} חלקים: +${coins} 🪙`);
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
    if (S.state.coins < cost) { sfx('error'); toast('אין מספיק מטבעות'); return; }
    confirmModal(`לאפס את כל הכישורים תמורת ${cost} 🪙?`, () => { S.state.coins -= cost; S.respecSkills(); showHub('skills'); });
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
        <button class="btn glow" data-buy ${S.state.coins < price ? 'disabled' : ''}>קנה ב-🪙 ${price.toLocaleString()}</button>
        <button class="btn ghost" data-mclose>סגור</button>
      </div>`, m => {
      m.querySelector('[data-buy]').onclick = () => {
        const got = S.buyShopItem(it.id);
        if (!got) { sfx('error'); toast('אין מספיק מטבעות'); return; }
        sfx('loot'); closeModal(); toast(`✅ ${got.name} נוסף לחלקים שלך`); showHub('shop');
      };
    });
  });
  const rr = p.querySelector('[data-reroll]');
  if (rr) rr.onclick = () => { if (S.rerollShop()) { sfx('loot'); showHub('shop'); } else { sfx('error'); toast('אין מספיק מטבעות'); } };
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
    if (!S.carUnlocked(car)) { sfx('error'); toast(`🔒 נפתח ברמה ${car.unlock}`); return; }
    const price = S.carPrice(car);
    if (S.state.coins < price) { sfx('error'); toast(`צריך ${price.toLocaleString()} 🪙`); return; }
    confirmModal(`לקנות את ${car.name} תמורת ${price.toLocaleString()} מטבעות?`, () => {
      S.buyCar(car); sfx('levelup'); dealerSel = null; app.refreshCar(true); showHub('car'); toast(`🚗 ${car.name} נוסף למוסך!`);
    });
  };
  p.querySelectorAll('[data-crate]').forEach(b => b.onclick = () => {
    const crate = CRATES.find(c => c.id === b.dataset.crate);
    const item = S.buyCrate(crate);
    if (!item) { sfx('error'); toast('אין מספיק מטבעות'); return; }
    item.isNew = true; S.save();
    showHub('shop');
    revealModal([item], 'נפתח ארגז!');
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
  const reset = p.querySelector('[data-reset]');
  if (reset) reset.onclick = () => confirmModal('למחוק את כל ההתקדמות ולהתחיל מחדש?', () => { S.resetSave(); showSelect(); });
}

function skillBlockReason(sk) {
  const r = S.state.skills[sk.id] || 0;
  if (r >= sk.max) return 'הכישור בדרגה מקסימלית';
  if (sk.req && (S.state.skills[sk.req[0]] || 0) < sk.req[1]) return `דרוש: ${SKILL_BY_ID[sk.req[0]].he} דרגה ${sk.req[1]}`;
  if (S.state.skillPoints <= 0) return 'אין נקודות כישור — עלה רמה במירוצים';
  return '';
}

// ---------------- Events ----------------
function renderEvents() {
  const lvl = S.state.level;
  return `
    <div class="panel-head"><h2>🏁 אירועי מירוץ</h2><button class="icon-btn" data-close>✕</button></div>
    <div class="event-list">
      ${EVENTS.map(ev => {
        const locked = ev.level > lvl + 1;
        const best = S.state.best[ev.id];
        const th = THEMES[ev.theme];
        return `<button class="event-card ${locked ? 'locked' : ''}" data-event="${ev.id}" style="--sky1:${th.sky[0]};--sky2:${th.sky[1]}">
          <div class="ev-main">
            <div class="ev-name">${ev.name}</div>
            <div class="ev-meta">${th.he} · ${ev.laps} הקפות · ${ev.opponents} יריבים</div>
          </div>
          <div class="ev-side">
            <div class="ev-lvl">${locked ? '🔒 ' : ''}רמה ${ev.level}</div>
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
    <div class="panel-head" data-mark-seen><h2>🧰 חלקים <small>(${st.inventory.length})</small></h2><button class="icon-btn" data-close>✕</button></div>
    <div class="slot-row">
      ${SLOTS.map(s => {
        const it = st.equipped[s.id] && S.getItem(st.equipped[s.id]);
        return `<button class="slot-tile ${partsFilter === s.id ? 'on' : ''}" data-filter="${s.id}" ${it ? `style="--rc:${RARITY(it.rarity).color}"` : ''}>
          <span class="ic">${s.icon}</span><span class="nm">${s.he}</span>${it ? `<i class="dot" style="background:${BRAND_BY_ID[it.brand].color}"></i>` : '<i class="empty">ריק</i>'}
        </button>`;
      }).join('')}
      <button class="slot-tile ${partsFilter === 'all' ? 'on' : ''}" data-filter="all"><span class="ic">📦</span><span class="nm">הכל</span></button>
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
            <div class="ir-name" style="color:${RARITY(it.rarity).color}">${esc(it.name)} ${it.isNew ? '<b class="new">חדש</b>' : ''}</div>
            <div class="ir-meta">${RARITY(it.rarity).he} · ${BRAND_BY_ID[it.brand].name} · Lv${it.level}</div>
          </div>
          <div class="ir-power">${isEq ? '<span class="eq">מותקן</span>' : diff ? `<span class="${diff > 0 ? 'up' : 'down'}">${diff > 0 ? '▲' : '▼'}${Math.abs(diff)}</span>` : ''}<b>${S.itemPower(it)}</b></div>
        </button>`;
      }).join('') : '<div class="empty-list">אין חלקים כאן עדיין. נצח במירוצים או פתח ארגזים!</div>'}
    </div>
    <button class="btn ghost small" data-salvage-commons>♻️ פרק את כל הרגילים/לא שכיחים שאינם מותקנים</button>`;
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
        <div class="ic-rar" style="color:${r.color}">${r.he} (${r.en}) · ${SLOT_BY_ID[it.slot].he} · Lv${it.level}</div>
      </div></div>
      <div class="ic-stats">${[...keys].map(k => statLine(k, it.stats[k] || 0, cmp ? (it.stats[k] || 0) - (cmp.stats[k] || 0) : 0)).join('')}</div>
      <div class="ic-set" style="--bc:${br.color}">
        <div class="set-name">סט ${br.name} <small>— ${br.he}</small> <span>(${have} מותקנים)</span></div>
        ${SOURCE_TAG[br.source] ? `<div class="src-tag">${SOURCE_TAG[br.source]}</div>` : ''}
        ${br.bonuses.map((b, i) => `<div class="set-bonus ${have >= SET_THRESHOLDS[i] ? 'on' : ''}">(${SET_THRESHOLDS[i]}) ${b.text}</div>`).join('')}
      </div>
      ${cmp ? `<div class="ic-cmp">בהשוואה ל: <span style="color:${RARITY(cmp.rarity).color}">${esc(cmp.name)}</span></div>` : ''}
    </div>`;
}

function showItem(it) {
  if (!it) return;
  if (it.isNew) { delete it.isNew; S.save(); }
  const isEq = S.state.equipped[it.slot] === it.id;
  modal(`
    ${itemDetailHtml(it)}
    <div class="modal-actions">
      ${isEq ? '<button class="btn ghost" data-unequip>הסר</button>' : '<button class="btn glow" data-equip>התקן על הרכב</button>'}
      <button class="btn danger" data-salvage>♻️ פרק (+${S.salvageValue(it)} 🪙)</button>
      <button class="btn ghost" data-mclose>סגור</button>
    </div>`, m => {
    const eq = m.querySelector('[data-equip]');
    if (eq) eq.onclick = () => { S.equip(it); sfx('equip'); closeModal(); showHub('parts'); };
    const un = m.querySelector('[data-unequip]');
    if (un) un.onclick = () => { S.unequip(it.slot); sfx('click'); closeModal(); showHub('parts'); };
    m.querySelector('[data-salvage]').onclick = () => {
      const doIt = () => { const v = S.salvageValue(it); S.salvage(it); sfx('loot'); toast(`+${v} 🪙`); closeModal(); showHub('parts'); };
      if (RARITY_INDEX[it.rarity] >= 3 || isEq) confirmModal(`לפרק את ${it.name}?`, doIt); else doIt();
    };
  });
}

// ---------------- Skills ----------------
function renderSkills() {
  const st = S.state;
  return `
    <div class="panel-head"><h2>🌳 עץ כישורים <span class="sp">נקודות: <b>${st.skillPoints}</b></span></h2><button class="icon-btn" data-close>✕</button></div>
    <div class="skill-tree">
      ${SKILL_BRANCHES.map(br => `
        <div class="branch" style="--brc:${br.color}">
          <div class="branch-title">${br.he}</div>
          ${SKILLS.filter(s => s.branch === br.id).map((sk, i) => {
            const r = st.skills[sk.id] || 0;
            const reqOk = !sk.req || (st.skills[sk.req[0]] || 0) >= sk.req[1];
            const cls = r >= sk.max ? 'maxed' : !reqOk ? 'locked' : S.canLearn(sk) ? 'avail' : r > 0 ? 'some' : 'idle';
            return `${i ? `<div class="link ${reqOk ? 'on' : ''}"></div>` : ''}
              <button class="skill ${cls}" data-skill="${sk.id}">
                <div class="sk-name">${sk.he}</div>
                <div class="sk-pips">${Array.from({ length: sk.max }, (_, j) => `<i class="${j < r ? 'on' : ''}"></i>`).join('')}</div>
                <div class="sk-desc">${sk.desc}</div>
                ${sk.req && !reqOk ? `<div class="sk-req">🔒 ${SKILL_BY_ID[sk.req[0]].he} ${sk.req[1]}</div>` : ''}
              </button>`;
          }).join('')}
        </div>`).join('')}
    </div>
    <button class="btn ghost small" data-respec>↺ איפוס כישורים (${S.respecCost()} 🪙)</button>`;
}

// ---------------- Shop ----------------
function renderShop() {
  const tabs = [['parts', '🔧 חלקים'], ['crates', '📦 תיבות'], ['cars', '🚗 סוכנות רכבים']];
  return `
    <div class="panel-head"><h2>🛒 חנות</h2><button class="icon-btn" data-close>✕</button></div>
    <div class="tabs">${tabs.map(([id, he]) => `<button class="tab ${shopTab === id ? 'on' : ''}" data-shoptab="${id}">${he}</button>`).join('')}</div>
    ${shopTab === 'parts' ? renderShopParts() : shopTab === 'crates' ? renderCrates() : renderDealer()}`;
}

function renderShopParts() {
  const items = S.shopStock();
  return `
    <p class="muted">חלקים ספציפיים עד רמת <b style="color:${RARITIES[2].color}">נדיר</b>. המלאי מתחלף אחרי כל מירוץ.
      חלקים <b style="color:${RARITIES[3].color}">אפיים</b> ו<b style="color:${RARITIES[4].color}">אגדיים</b> מגיעים רק מתיבות וממירוצים.</p>
    <div class="shop-grid">
      ${items.length ? items.map(it => {
        const price = S.shopPrice(it);
        const eqItem = S.state.equipped[it.slot] && S.getItem(S.state.equipped[it.slot]);
        const diff = S.itemPower(it) - (eqItem ? S.itemPower(eqItem) : 0);
        return `<button class="shop-item" data-shopitem="${it.id}" style="--rc:${RARITY(it.rarity).color}">
          ${itemIcon(it)}
          <div class="si-name" style="color:${RARITY(it.rarity).color}">${esc(it.name)}</div>
          <div class="si-meta">${SLOT_BY_ID[it.slot].he} · Lv${it.level} ${diff > 0 ? `<span class="up">▲${diff}</span>` : ''}</div>
          <div class="crate-price ${S.state.coins < price ? 'no' : ''}">🪙 ${price.toLocaleString()}</div>
        </button>`;
      }).join('') : '<div class="empty-list">נגמר המלאי! חזור אחרי המירוץ הבא.</div>'}
    </div>
    <button class="btn ghost small" data-reroll>🔄 רענן מלאי (${S.rerollCost()} 🪙)</button>
    <div class="exclusive-note">
      <span style="color:${BRAND_BY_ID.phantom.color}">◆ Phantom Labs</span> — ${SOURCE_TAG.crate} ·
      <span style="color:${BRAND_BY_ID.apex.accent}">◆ Apex Champions</span> — ${SOURCE_TAG.race}
    </div>`;
}

function renderCrates() {
  const { total } = S.computeStats();
  return `
    <p class="muted">הפריטים מותאמים לרמה שלך (${S.state.level}). המזל שלך (${Math.round(total.luck)} 🍀) משפר את הסיכוי לפריטים נדירים.</p>
    <div class="crate-list">
      ${CRATES.map(c => `
        <button class="crate" data-crate="${c.id}" style="--cc:${c.color}">
          <div class="crate-box">${c.id === 'phantom' ? '🔮' : c.id === 'legendary' ? '👑' : '📦'}</div>
          <div class="crate-name">${c.he}</div>
          <div class="crate-odds">${c.minRarity ? `מינימום: <b style="color:${RARITIES[c.minRarity].color}">${RARITIES[c.minRarity].he}</b>` : 'כל הנדירויות'}
            <br><span style="color:${BRAND_BY_ID.phantom.color}">${c.phantom >= 1 ? 'חלק Phantom מובטח' : `${Math.round(c.phantom * 100)}% Phantom`}</span></div>
          <div class="crate-price ${S.state.coins < c.price ? 'no' : ''}">🪙 ${c.price.toLocaleString()}</div>
        </button>`).join('')}
    </div>
    <div class="rarity-legend">${RARITIES.map(r => `<span style="color:${r.color}">● ${r.he}</span>`).join('')}</div>`;
}

function renderDealer() {
  const st = S.state, max = 70;
  const sel = dealerSel && CAR_BY_ID[dealerSel];
  return `
    <p class="muted">רכבים חדשים נפתחים לקנייה כשאתה עולה רמות. לחץ על רכב כדי לראות אותו.</p>
    ${sel ? `<div class="dealer-card" style="--cc:${CLS_COLOR[sel.cls]}">
      <div class="dc-head"><b>${sel.name}</b><i class="cls">${sel.cls}</i></div>
      <div class="cc-real">בהשראת ${sel.real}</div>
      <div class="cc-desc">${sel.he}</div>
      ${STAT_KEYS.map(k => `<div class="bar-row"><span>${STATS[k].icon} ${STATS[k].he}</span><div class="bar"><div style="width:${(sel.base[k] / max) * 100}%"></div></div><em>${sel.base[k]}</em></div>`).join('')}
      ${st.ownedCars.includes(sel.id) ? '<div class="owned">✔ ברשותך</div>'
        : S.carUnlocked(sel) ? `<button class="btn glow" data-buycar="${sel.id}">קנה ב-🪙 ${S.carPrice(sel).toLocaleString()}</button>`
        : `<button class="btn ghost" data-buycar="${sel.id}">🔒 נפתח ברמה ${sel.unlock}</button>`}
    </div>` : ''}
    <div class="car-list">${CARS.map(car => {
      const owned = st.ownedCars.includes(car.id), open = S.carUnlocked(car);
      return `<button class="car-row ${dealerSel === car.id ? 'cur' : ''} ${open ? '' : 'locked'}" data-dealer="${car.id}">
        <i class="cls" style="--cc:${CLS_COLOR[car.cls]}">${car.cls}</i>
        <div><b>${car.name}</b><small>${car.real}</small></div>
        <span>${owned ? '✔' : open ? `🪙 ${car.price.toLocaleString()}` : `🔒 רמה ${car.unlock}`}</span>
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
      <tr><th></th><th>בסיס</th><th>חלקים</th><th>סטים</th><th>כישורים</th><th>סה"כ</th></tr>
      ${STAT_KEYS.map(k => `<tr><td>${STATS[k].icon} ${STATS[k].he}</td><td>${parts.base[k] || 0}</td><td>${parts.gear[k] || 0}</td><td>${parts.sets[k] || 0}</td><td>${parts.skills[k] || 0}</td><td><b>${Math.round(total[k])}</b></td></tr>`).join('')}
    </table>
    <h3>סטים פעילים</h3>
    ${activeSets.length ? activeSets.map(({ brand, count }) => `
      <div class="ic-set" style="--bc:${brand.color}">
        <div class="set-name">${brand.name} <span>(${count}/5)</span></div>
        ${brand.bonuses.map((b, i) => `<div class="set-bonus ${count >= SET_THRESHOLDS[i] ? 'on' : ''}">(${SET_THRESHOLDS[i]}) ${b.text}</div>`).join('')}
      </div>`).join('') : '<p class="muted">התקן 2+ חלקים מאותו יצרן כדי להפעיל בונוס סט.</p>'}
    <h3>אפקטים מיוחדים</h3>
    ${fxList.length ? `<ul class="fx-list">${fxList.map(t => `<li>✨ ${t}</li>`).join('')}</ul>` : '<p class="muted">אין עדיין — השג אותם מסטים ומעץ הכישורים.</p>'}
    <h3>המוסך שלך (${st.ownedCars.length}/${CARS.length})</h3>
    <div class="car-list">${CARS.filter(car => st.ownedCars.includes(car.id)).map(car => {
      const cur = st.carId === car.id;
      return `<button class="car-row ${cur ? 'cur' : ''}" data-car-id="${car.id}">
        <i class="cls" style="--cc:${CLS_COLOR[car.cls]}">${car.cls}</i>
        <div><b>${car.name}</b><small>בהשראת ${car.real}</small></div>
        <span>${cur ? 'בשימוש' : 'בחר'}</span>
      </button>`;
    }).join('')}</div>
    <button class="btn ghost small" data-to-dealer>🚗 לסוכנות הרכבים</button>
    <h3>צבע</h3>
    <div class="paints">${PAINTS.map(p => `<button class="paint ${st.paint === p ? 'on' : ''}" style="background:${p}" data-paint="${p}"></button>`).join('')}</div>
    <h3>מדבקות (ליברי)</h3>
    <div class="liveries">${LIVERIES.map(l => `<button class="liv ${st.livery === l.id ? 'on' : ''}" data-livery="${l.id}">${l.he}</button>`).join('')}</div>
    <h3>סטטיסטיקה</h3>
    <p class="muted">מירוצים: ${st.record.races} · ניצחונות: ${st.record.wins} · פודיומים: ${st.record.podiums}</p>
    <button class="btn danger small" data-reset>🗑️ התחל משחק חדש</button>`;
}

// ---------------- Results ----------------
export function showResults(event, result, rewards, levels) {
  const place = result.place;
  showHub(null);
  const medal = ['', '🥇', '🥈', '🥉'][place] || '🏁';
  modal(`
    <div class="results">
      <div class="res-place">${medal} מקום ${place}</div>
      <div class="res-ev">${event.name} · ${result.time ? fmtTime(result.time) : ''}</div>
      <ol class="standings">${result.standings.map(s => `<li class="${s.isPlayer ? 'me' : ''}">${esc(s.name)} <span>${s.time ? fmtTime(s.time) : 'DNF'}</span></li>`).join('')}</ol>
      <div class="res-rewards"><span>✨ +${rewards.xp} XP</span><span>🪙 +${rewards.coins}</span></div>
      ${levels.length ? `<div class="levelup">⭐ עלית לרמה ${levels[levels.length - 1]}! +${levels.length} נקודות כישור</div>` : ''}
      <h3>שלל (${rewards.items.length})</h3>
      <div class="loot-row">${rewards.items.length ? rewards.items.map((it, i) => `
        <button class="loot-card r-${it.rarity}" data-loot="${it.id}" style="--rc:${RARITY(it.rarity).color};animation-delay:${0.3 + i * 0.35}s">
          ${itemIcon(it)}<div class="lc-name">${esc(it.name)}</div><div class="lc-rar">${RARITY(it.rarity).he}</div>
        </button>`).join('') : '<p class="muted">אין שלל הפעם — נסה להגיע לפודיום!</p>'}</div>
    </div>
    <div class="modal-actions">
      <button class="btn glow" data-again>🔁 מירוץ חוזר</button>
      <button class="btn" data-parts>🧰 לחלקים</button>
      <button class="btn ghost" data-mclose>לחנייה</button>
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
      <button class="btn glow" data-equip>התקן עכשיו</button>
      <button class="btn ghost" data-mclose>שמור במלאי</button>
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
function confirmModal(text, yes) {
  modal(`<p class="confirm-text">${esc(text)}</p><div class="modal-actions"><button class="btn danger" data-yes>כן</button><button class="btn ghost" data-mclose>ביטול</button></div>`,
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
