// ============================================================
//  Player state, persistence, loot generation and stat math
// ============================================================
import {
  STAT_KEYS, RARITIES, RARITY_INDEX, SLOTS, SLOT_IDS, SLOT_BY_ID, PART_NAMES, RARITY_SUFFIX,
  BRANDS, BRAND_BY_ID, SET_THRESHOLDS, CAR_BY_ID, CARS, SHOP_MAX_RARITY, SHOP_SIZE, SKILLS, SKILL_BY_ID, xpToNext, MAX_LEVEL,
} from './data.js';

const SAVE_KEY = 'gearsaga.save.v1';
// Admin (test) mode plays on its own sandbox save, so the real progress is never touched
const ADMIN_SAVE_KEY = 'gearsaga.save.admin';
const ADMIN_FLAG = 'gearsaga.admin';
export let admin = (() => { try { return localStorage.getItem(ADMIN_FLAG) === '1'; } catch { return false; } })();
const saveKey = () => (admin ? ADMIN_SAVE_KEY : SAVE_KEY);

const memoryStore = {}; // fallback when localStorage is unavailable (sandboxed previews)
function storeGet() {
  try { return localStorage.getItem(saveKey()); } catch { return memoryStore[saveKey()] ?? null; }
}
function storeSet(v) {
  try { localStorage.setItem(saveKey(), v); } catch { memoryStore[saveKey()] = v; }
}

export let state = null;

/** the gift parts + race number a new player gets; made before the choice so the
 *  select screen can show the car exactly as it will look in the garage */
let pendingGift = null;
export function starterGift() {
  if (!pendingGift) pendingGift = { wheels: genItem(1, 'common', 'wheels'), spoiler: genItem(1, 'uncommon', 'spoiler'), raceNum: 2 + Math.floor(Math.random() * 97) };
  return pendingGift;
}
export function newGame(carId) {
  const car = CAR_BY_ID[carId];
  const gift = starterGift();
  pendingGift = null;
  state = {
    version: 1,
    carId,
    ownedCars: [carId],
    paints: {},
    liveries: {},
    livery: car.livery || 'none',
    raceNum: gift.raceNum,
    shop: null,
    paint: car.defaultPaint,
    level: 1, xp: 0, coins: 200, skillPoints: 1,
    skills: {}, skillTree: 2,
    inventory: [],
    equipped: {},
    record: { races: 0, wins: 0, podiums: 0 },
    best: {},
    nextId: 1,
  };
  // starter gift: two common parts
  const w = { ...gift.wheels, id: 'i' + (state.nextId++) };
  const s = { ...gift.spoiler, id: 'i' + (state.nextId++) };
  state.inventory.push(w, s);
  state.equipped.wheels = w.id;
  state.equipped.spoiler = s.id;
  save();
  return state;
}

export function load() {
  const raw = storeGet();
  if (!raw) return null;
  try {
    state = JSON.parse(raw);
    // migrate saves from the first version (cartoon cars)
    const old = { stinger: 'r34', bullhorn: 'stallion', dunerat: 'trail' };
    if (old[state.carId]) { state.carId = old[state.carId]; state.paint = CAR_BY_ID[state.carId].defaultPaint; }
    if (!CAR_BY_ID[state.carId]) state.carId = 'r34';
    state.ownedCars = (state.ownedCars || [state.carId]).map(c => old[c] || c).filter(c => CAR_BY_ID[c]);
    if (!state.ownedCars.includes(state.carId)) state.ownedCars.push(state.carId);
    state.paints = state.paints || {};
    state.liveries = state.liveries || {};
    if (!state.livery) state.livery = CAR_BY_ID[state.carId].livery || 'none';
    if (!state.raceNum) state.raceNum = 2 + Math.floor(Math.random() * 97);
    // skill tree v2 (racing abilities): refund every point spent on the old tree once
    if ((state.skillTree || 1) < 2) {
      let spent = 0;
      for (const id in state.skills) spent += state.skills[id] || 0;
      state.skills = {}; state.skillPoints = (state.skillPoints || 0) + spent; state.skillTree = 2;
      if (spent) state.skillsRefunded = spent;
    }
    return state;
  } catch { return null; }
}
export function save() { if (state) storeSet(JSON.stringify(state)); }
export function resetSave() { state = null; try { localStorage.removeItem(saveKey()); } catch {} delete memoryStore[saveKey()]; }

// ---------- Admin / test mode ----------
/** switch admin mode on or off; loads the matching save (the admin sandbox is made on first use).
 *  Returns the loaded state, or null when the real save does not exist yet. */
export function setAdmin(on) {
  save();
  admin = !!on;
  try { localStorage.setItem(ADMIN_FLAG, admin ? '1' : '0'); } catch {}
  state = null;
  if (load()) return state;
  return admin ? newAdminGame() : null;
}
/** a sandbox save with everything open: every car, max level, lots of coins and skill points */
export function newAdminGame() {
  newGame(CARS.find(c => c.starter).id);
  state.admin = true;
  state.ownedCars = CARS.map(c => c.id);
  state.level = MAX_LEVEL; state.xp = 0;
  state.coins = 9999999;
  state.skillPoints = 999;
  for (const sl of SLOT_IDS) adminGive(sl, 'volkar', 'legendary', MAX_LEVEL, true);
  save();
  return state;
}
/** admin: put a part of any slot / brand / rarity / level in the inventory (and optionally equip it) */
export function adminGive(slotId, brandId, rarityId, level = state.level, equipIt = false) {
  const it = genItem(level, rarityId, slotId, brandId, BRAND_BY_ID[brandId].source === 'all' ? 'shop' : BRAND_BY_ID[brandId].source);
  it.isNew = !equipIt;
  state.inventory.push(it);
  if (equipIt) state.equipped[slotId] = it.id;
  save();
  return it;
}
export function adminSet(patch) { Object.assign(state, patch); save(); }
export function adminMaxSkills() {
  for (const sk of SKILLS) state.skills[sk.id] = sk.max;
  save();
}
export function adminResetSkills() { state.skills = {}; state.skillPoints = 999; save(); }

// ---------- random helpers ----------
export const rand = (a, b) => a + Math.random() * (b - a);
export const pick = arr => arr[Math.floor(Math.random() * arr.length)];

// ---------- Loot ----------
export function rollRarity(luck = 0, minRarity = 0, legendaryBoost = 0) {
  const weights = RARITIES.map((r, i) => {
    if (i < minRarity) return 0;
    let w = r.weight * (1 + (luck / 100) * i * 0.6);
    if (i === 4) w += legendaryBoost;
    return w;
  });
  const total = weights.reduce((a, b) => a + b, 0);
  let x = Math.random() * total;
  for (let i = 0; i < weights.length; i++) { x -= weights[i]; if (x <= 0) return RARITIES[i].id; }
  return RARITIES[minRarity].id;
}

// brands that can drop from a given source ('shop' | 'crate' | 'race')
export const brandPool = src => BRANDS.filter(b => b.source === 'all' || b.source === src);
export const commonBrands = () => BRANDS.filter(b => b.source === 'all');

export function genItem(level, rarityId, slotId, brandId, source = 'race') {
  const rarity = RARITIES[RARITY_INDEX[rarityId]];
  const slot = slotId ? SLOT_BY_ID[slotId] : pick(SLOTS);
  const brand = brandId ? BRAND_BY_ID[brandId] : pick(commonBrands()); // exclusive brands are always chosen explicitly
  const stats = {};
  for (const k of slot.primary) {
    stats[k] = Math.max(1, Math.round((4 + level * 1.3) * rarity.mult * rand(0.85, 1.15)));
  }
  // random affixes, prefer brand theme stat a bit
  const brandStat = Object.keys(brand.bonuses[0].stats)[0];
  for (let i = 0; i < rarity.affixes; i++) {
    const k = Math.random() < 0.35 ? brandStat : pick(STAT_KEYS);
    stats[k] = (stats[k] || 0) + Math.max(1, Math.round((2 + level * 0.7) * rarity.mult * rand(0.8, 1.2)));
  }
  const base = PART_NAMES[slot.id][brand.style];
  const suffix = RARITY_SUFFIX[rarity.id];
  const item = {
    id: state ? 'i' + (state.nextId++) : 'i' + Math.floor(Math.random() * 1e9),
    slot: slot.id, brand: brand.id, rarity: rarity.id, level, src: source,
    name: `${base.startsWith(brand.name.split(' ')[0]) ? '' : brand.name.split(' ')[0] + ' '}${base}${suffix ? ' ' + suffix : ''}`,
    stats,
  };
  return item;
}

export const itemPower = it => Object.values(it.stats).reduce((a, b) => a + b, 0);
export const salvageValue = it => Math.round((8 + it.level * 3) * RARITIES[RARITY_INDEX[it.rarity]].mult ** 2);

export function getItem(id) { return state.inventory.find(i => i.id === id); }
export function equippedItems() {
  return SLOT_IDS.map(s => state.equipped[s] && getItem(state.equipped[s])).filter(Boolean);
}

export function equip(item) {
  state.equipped[item.slot] = item.id;
  save();
}
export function unequip(slotId) { delete state.equipped[slotId]; save(); }
export function salvage(item) {
  if (state.equipped[item.slot] === item.id) delete state.equipped[item.slot];
  state.inventory = state.inventory.filter(i => i.id !== item.id);
  state.coins += salvageValue(item);
  save();
}

// ---------- Stats ----------
export function brandCounts(items = equippedItems()) {
  const c = {};
  for (const it of items) c[it.brand] = (c[it.brand] || 0) + 1;
  return c;
}

function addFx(fx, add) {
  for (const k in add) fx[k] = (fx[k] || 0) + add[k];
}

/** Full stat computation with breakdown: base + gear + sets + skills */
export function computeStats(s = state) {
  const car = CAR_BY_ID[s.carId];
  const parts = { base: { ...car.base }, gear: {}, sets: {}, skills: {} };
  const fx = {};
  if (car.fx) addFx(fx, car.fx);
  const items = SLOT_IDS.map(sl => s.equipped[sl] && s.inventory.find(i => i.id === s.equipped[sl])).filter(Boolean);
  for (const it of items) for (const k in it.stats) parts.gear[k] = (parts.gear[k] || 0) + it.stats[k];
  const counts = brandCounts(items);
  const activeSets = [];
  for (const b of BRANDS) {
    const n = counts[b.id] || 0;
    SET_THRESHOLDS.forEach((t, i) => {
      if (n >= t) {
        const bon = b.bonuses[i];
        if (bon.stats) for (const k in bon.stats) parts.sets[k] = (parts.sets[k] || 0) + bon.stats[k];
        if (bon.fx) addFx(fx, bon.fx);
      }
    });
    if (n > 0) activeSets.push({ brand: b, count: n });
  }
  for (const id in s.skills) {
    const r = s.skills[id]; if (!r) continue;
    const e = SKILL_BY_ID[id].eff(r);
    if (e.stats) for (const k in e.stats) parts.skills[k] = (parts.skills[k] || 0) + e.stats[k];
    if (e.fx) addFx(fx, e.fx);
  }
  const total = {};
  for (const k of STAT_KEYS) total[k] = (parts.base[k] || 0) + (parts.gear[k] || 0) + (parts.sets[k] || 0) + (parts.skills[k] || 0);
  return { total, parts, fx, activeSets };
}

// ---------- Skills ----------
export function canLearn(skill) {
  const rank = state.skills[skill.id] || 0;
  if (rank >= skill.max) return false;
  if (state.skillPoints <= 0) return false;
  if (skill.req) { const [rid, rr] = skill.req; if ((state.skills[rid] || 0) < rr) return false; }
  return true;
}
export function learn(skill) {
  if (!canLearn(skill)) return false;
  state.skills[skill.id] = (state.skills[skill.id] || 0) + 1;
  state.skillPoints--;
  save();
  return true;
}
export function respecSkills() {
  let spent = 0;
  for (const id in state.skills) spent += state.skills[id];
  state.skills = {};
  state.skillPoints += spent;
  save();
}
export const respecCost = () => 100 + state.level * 40;

// ---------- XP ----------
export function addXp(amount) {
  const levelsGained = [];
  state.xp += amount;
  while (state.level < MAX_LEVEL && state.xp >= xpToNext(state.level)) {
    state.xp -= xpToNext(state.level);
    state.level++;
    state.skillPoints += 1;
    levelsGained.push(state.level);
  }
  return levelsGained;
}

// ---------- Race rewards ----------
export function computeRewards(event, place, totalRacers) {
  const { total, fx } = computeStats();
  const placeFactor = [1, 0.7, 0.55, 0.45, 0.38, 0.32][place - 1] ?? 0.3;
  const baseXp = 40 + event.level * 22;
  const baseCoins = 50 + event.level * 30;
  const xp = Math.round(baseXp * placeFactor * (1 + (fx.xpPct || 0) / 100));
  const coins = Math.round(baseCoins * placeFactor * (1 + (fx.coinPct || 0) / 100));

  let drops = place === 1 ? 2 : place <= 3 ? 1 : (Math.random() < 0.5 ? 1 : 0);
  if (Math.random() * 100 < (fx.lootChance || 0) + total.luck * 0.15) drops++;
  if (fx.extraLoot) drops += 1;
  const items = [];
  const lvl = Math.max(1, event.level + Math.floor(rand(-1, 2)));
  for (let i = 0; i < drops; i++) {
    let minR = place === 1 && event.level >= 6 ? 1 : 0;
    if (i === 0 && place === 1 && fx.goldenTouch) minR = 2;
    // race-exclusive Apex Champions parts: mostly for winners, more in higher events
    const apexChance = place === 1 ? 0.22 + event.level * 0.012 : place <= 3 ? 0.08 : 0;
    const brand = Math.random() < apexChance ? 'apex' : undefined;
    items.push(genItem(lvl, rollRarity(total.luck, brand ? Math.max(minR, 1) : minR, place === 1 ? event.level * 0.08 : 0), undefined, brand, 'race'));
  }
  return { xp, coins, items };
}

export function applyRewards(event, place, rewards) {
  state.coins += rewards.coins;
  state.inventory.push(...rewards.items);
  state.record.races++;
  if (place === 1) state.record.wins++;
  if (place <= 3) state.record.podiums++;
  const prev = state.best[event.id];
  if (!prev || place < prev) state.best[event.id] = place;
  state.shop = null; // new parts in the shop after every race
  const levels = addXp(rewards.xp);
  save();
  return levels;
}

// ---------- Car dealership / garage ----------
export function carPrice(car) { return car.price; }
export const carUnlocked = car => admin || car.starter || state.level >= car.unlock;
export const eventUnlocked = ev => admin || ev.level <= state.level + 1;
export function buyCar(car) {
  if (state.ownedCars.includes(car.id)) return true;
  if (!carUnlocked(car)) return false;
  const price = carPrice(car);
  if (state.coins < price) return false;
  state.coins -= price;
  state.ownedCars.push(car.id);
  switchCar(car);
  return true;
}
export function switchCar(car) {
  state.paints[state.carId] = state.paint;
  state.liveries[state.carId] = state.livery;
  state.carId = car.id;
  state.paint = state.paints[car.id] || car.defaultPaint;
  state.livery = state.liveries[car.id] || car.livery || 'none';
  save();
}
export const liveryOf = () => (state.livery && state.livery !== 'none' ? { type: state.livery, num: state.raceNum } : null);

// ---------- Shop ----------
export const shopPrice = it => Math.round((60 + it.level * 22) * RARITIES[RARITY_INDEX[it.rarity]].mult ** 2.2);
export const rerollCost = () => 40 + state.level * 10;
/** parts shop stock: specific parts from the regular brands, up to rare */
export function shopStock() {
  if (!state.shop) {
    const { total } = computeStats();
    const items = [];
    for (let i = 0; i < SHOP_SIZE; i++) {
      let r = RARITY_INDEX[rollRarity(total.luck)];
      r = Math.min(r, SHOP_MAX_RARITY);
      const lvl = Math.max(1, state.level + Math.floor(rand(-1, 1.5)));
      const it = genItem(lvl, RARITIES[r].id, undefined, undefined, 'shop');
      it.id = 's' + Math.floor(Math.random() * 1e9);
      items.push(it);
    }
    state.shop = { items };
    save();
  }
  return state.shop.items;
}
export function buyShopItem(id) {
  const it = state.shop && state.shop.items.find(i => i.id === id);
  if (!it) return null;
  const price = shopPrice(it);
  if (state.coins < price) return null;
  state.coins -= price;
  state.shop.items = state.shop.items.filter(i => i !== it);
  it.id = 'i' + (state.nextId++);
  it.isNew = true;
  state.inventory.push(it);
  save();
  return it;
}
export function rerollShop() {
  const c = rerollCost();
  if (state.coins < c) return false;
  state.coins -= c; state.shop = null; shopStock();
  return true;
}
export function buyCrate(crate) {
  if (state.coins < crate.price) return null;
  state.coins -= crate.price;
  const { total } = computeStats();
  const brand = Math.random() < crate.phantom ? 'phantom' : undefined;
  const item = genItem(state.level, rollRarity(total.luck, crate.minRarity, crate.legendaryBoost), undefined, brand, 'crate');
  state.inventory.push(item);
  save();
  return item;
}

// ---------- AI stat generation ----------
/** rival stats: the event's level sets a floor, and rivals keep up with the player's build
 *  (so a fully upgraded car still has to race, not just cruise to the win) */
export function aiStats(event, carBase, playerStats = null) {
  const L = event.level;
  const out = {};
  for (const k of STAT_KEYS) {
    const floor = carBase[k] + (6 + 4.2 * L) * event.diff * rand(0.85, 1.12);
    // matched in "real performance" (the race saturates stats at ~140 points), a few % behind the player
    const f = (0.84 + 0.1 * Math.min(1.2, event.diff)) * rand(0.95, 1.04);
    const ps = 1 - Math.exp(-Math.max(0, (playerStats && playerStats[k]) || 0) / 140);
    const match = playerStats ? -140 * Math.log(1 - Math.min(0.995, ps * f)) : 0;
    out[k] = Math.max(floor, match);
  }
  return out;
}
/** rivals get racing abilities too: a random brand's set bonuses (more of them in later events) */
export function aiFx(event) {
  const fx = {};
  const tiers = Math.min(3, Math.max(1, Math.floor(event.level / 5) + (Math.random() < 0.5 ? 1 : 0)));
  const b = pick(BRANDS);
  for (let i = 0; i < tiers; i++) if (b.bonuses[i].fx) addFx(fx, b.bonuses[i].fx);
  if (Math.random() < 0.3 + event.level * 0.02) addFx(fx, { cornerEntry: 3 * Math.ceil(Math.random() * 3) });
  if (Math.random() < event.level * 0.025) addFx(fx, { armor: 15 });
  return fx;
}
