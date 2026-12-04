// ============================================================
//  Gear Saga — game data: stats, rarities, slots, brands (sets),
//  starter cars, tracks and the skill tree.
// ============================================================

export const STATS = {
  speed:    { label: 'Speed',  icon: '⚡' },
  accel:    { label: 'Accel',   icon: '🚀' },
  handling: { label: 'Handling',   icon: '🎯' },
  nitro:    { label: 'Nitro',   icon: '🔥' },
  luck:     { label: 'Luck',     icon: '🍀' },
};
export const STAT_KEYS = Object.keys(STATS);

export const RARITIES = [
  { id: 'common',    label: 'Common',      color: '#b9c0c8', mult: 1.00, affixes: 0, weight: 58, glow: 0.0 },
  { id: 'uncommon',  label: 'Uncommon',   color: '#52d46a', mult: 1.25, affixes: 1, weight: 26, glow: 0.0 },
  { id: 'rare',      label: 'Rare',          color: '#3fa2ff', mult: 1.55, affixes: 1, weight: 11, glow: 0.18 },
  { id: 'epic',      label: 'Epic',           color: '#b86bff', mult: 1.95, affixes: 2, weight: 4,  glow: 0.4 },
  { id: 'legendary', label: 'Legendary',     color: '#ff9a1f', mult: 2.50, affixes: 3, weight: 1,  glow: 0.75 },
];
export const RARITY_INDEX = Object.fromEntries(RARITIES.map((r, i) => [r.id, i]));

// Equipment slots. `primary` stats always roll on the item.
export const SLOTS = [
  { id: 'wheels',  label: 'Wheels',  icon: '🛞', primary: ['handling', 'accel'] },
  { id: 'spoiler', label: 'Spoiler',  icon: '🪽', primary: ['handling', 'speed'] },
  { id: 'bumper',  label: 'Bumper',   icon: '🛡️', primary: ['accel', 'handling'] },
  { id: 'turbo',   label: 'Turbo',   icon: '🌀', primary: ['speed', 'accel'] },
  { id: 'nitro',   label: 'Nitro',   icon: '🧪', primary: ['nitro'] },
  { id: 'exhaust', label: 'Exhaust',   icon: '💨', primary: ['speed', 'nitro'] },
];
export const SLOT_IDS = SLOTS.map(s => s.id);
export const SLOT_BY_ID = Object.fromEntries(SLOTS.map(s => [s.id, s]));

// Part names per slot (per brand style index)
export const PART_NAMES = {
  wheels:  ['Blade Rims', 'Drift Spokes', 'Volt Discs', 'Gold Lattice', 'Mud Crushers', 'Turbine Discs', 'Champion Forged'],
  spoiler: ['GT Wing', 'Ducktail', 'Twin Deck', 'Swan Neck', 'Roof Fin', 'Phantom Blade', 'Victory Wing'],
  bumper:  ['Aero Splitter', 'Canard Lip', 'Shock Plate', 'Chrome Grin', 'Bull Bar', 'Shadow Splitter', 'Podium Lip'],
  turbo:   ['Ram Scoop', 'Twin Snorkel', 'Spark Blower', 'Golden Intake', 'Big Blower', 'Twin Vortex', 'Trophy Scoop'],
  nitro:   ['Red Line Tanks', 'Ice Bottles', 'Thunder Cells', 'Lucky Flasks', 'Barrel Kit', 'Plasma Cells', 'Gold Rush Tanks'],
  exhaust: ['Quad Pipes', 'Side Burners', 'Lightning Tips', 'Gilded Duals', 'Stack Pipes', 'Hex Burners', 'Laurel Tips'],
};
export const RARITY_SUFFIX = { common: '', uncommon: '', rare: 'Pro', epic: 'X', legendary: 'Ultimate' };

// ---------- Brands (= sets) ----------
// Set bonuses activate at 2 / 3 / 5 equipped pieces of the same brand.
// `source`: where the brand's parts can be found — 'all' (shop, crates, races),
// 'crate' (crates only) or 'race' (race rewards only).
// `fx` keys are special effects read by the race engine.
export const SET_THRESHOLDS = [2, 3, 5];
export const BRANDS = [
  {
    id: 'volkar', name: 'Volkar', style: 0, color: '#ff3b3b', accent: '#ffffff',
    label: 'Pure speed',
    bonuses: [
      { stats: { speed: 8 }, text: '+8 Speed' },
      { fx: { topSpeedPct: 6 }, text: '+6% top speed' },
      { fx: { launch: 1 }, text: 'Launch: automatic nitro boost at the start' },
    ],
  },
  {
    id: 'hoshi', name: 'Hoshi Tuning', style: 1, color: '#20d6e6', accent: '#ff4fa0',
    label: 'Drift & control',
    bonuses: [
      { stats: { handling: 8 }, text: '+8 Handling' },
      { fx: { cornerEntry: 8 }, text: 'Late braking: +8% corner speed' },
      { fx: { driftNitro: 1 }, text: 'Apex nitro: corners refill nitro' },
    ],
  },
  {
    id: 'blitz', name: 'Blitzkraft', style: 2, color: '#ffd21f', accent: '#2b2b2b',
    label: 'Nitro & power',
    bonuses: [
      { stats: { nitro: 8 }, text: '+8 Nitro' },
      { fx: { nitroPowerPct: 15 }, text: '+15% nitro power' },
      { fx: { nitroRegen: 1 }, text: 'Nitro recharges over time' },
    ],
  },
  {
    id: 'fortuna', name: 'Fortuna Garage', style: 3, color: '#2fd27a', accent: '#ffcc33',
    label: 'Luck & loot',
    bonuses: [
      { stats: { luck: 8 }, text: '+8 Luck' },
      { fx: { coinPct: 15 }, text: '+15% coins' },
      { fx: { extraLoot: 1, itemLuck: 1 }, text: 'Lucky boxes: better power-ups + extra loot every race' },
    ],
  },
  {
    id: 'grizzly', name: 'Grizzly Works', style: 4, color: '#ff8a2a', accent: '#3a2a1a',
    label: 'Power & toughness',
    bonuses: [
      { stats: { accel: 8 }, text: '+8 Accel' },
      { fx: { cornerExit: 15 }, text: 'Corner exit: +15% acceleration out of corners' },
      { fx: { armor: 50, bumpResist: 1 }, text: 'Armor: missiles, oil and slowdowns hit 50% softer' },
    ],
  },
  {
    id: 'phantom', name: 'Phantom Labs', style: 5, color: '#a259ff', accent: '#22f0ff', source: 'crate',
    label: 'Crates only — experimental nitro',
    bonuses: [
      { stats: { nitro: 7, handling: 5 }, text: '+7 Nitro, +5 Handling' },
      { fx: { nitroPowerPct: 20 }, text: '+20% nitro power' },
      { fx: { nitroMin: 15, nitroRegen: 1 }, text: 'Nitro recharges and re-arms at just 10%' },
    ],
  },
  {
    id: 'apex', name: 'Apex Champions', style: 6, look: 0, color: '#f5f2ea', accent: '#d8a83a', source: 'race',
    label: 'Race wins only — champion gear',
    bonuses: [
      { stats: { speed: 6, accel: 6 }, text: '+6 Speed, +6 Accel' },
      { fx: { topSpeedPct: 5, xpPct: 15 }, text: '+5% top speed, +15% XP' },
      { fx: { launch: 1, slipstream: 1, starterItem: 1, coinPct: 20 }, text: 'Turbo launch, slipstream, a power-up at the start and +20% coins' },
    ],
  },
];
BRANDS.forEach(b => { b.source = b.source || 'all'; });
export const BRAND_BY_ID = Object.fromEntries(BRANDS.map(b => [b.id, b]));

// ---------- Cars (modeled after real cars; names kept generic — see README) ----------
// starter: choosable at the start. unlock: player level that opens the car in the dealership.
export const CARS = [
  // ---- starters ----
  {
    id: 'r34', name: 'R34 Kaze', real: 'Nissan Skyline GT-R R34', body: 'r34', price: 2500, starter: true, unlock: 1, cls: 'D',
    label: 'All-wheel drive — the best grip and handling',
    base: { speed: 38, accel: 42, handling: 46, nitro: 32, luck: 10 }, mass: 1.56, defaultPaint: '#1f56c4', livery: 'none',
  },
  {
    id: 'stallion', name: 'Stallion GT', real: 'Ford Mustang GT', body: 'stallion', price: 2500, starter: true, unlock: 1, cls: 'D',
    label: 'American V8 muscle — fast on straights, heavy in corners',
    base: { speed: 47, accel: 40, handling: 28, nitro: 34, luck: 8 }, mass: 1.7, defaultPaint: '#c8102e', livery: 'twin',
  },
  {
    id: 'trail', name: 'Trail 4x4', real: 'Jeep Wrangler Unlimited', body: 'trail', price: 2500, starter: true, unlock: 1, cls: 'D',
    label: '4x4 off-roader — no off-road slowdown, heavy, shoves rivals, extra luck',
    base: { speed: 36, accel: 38, handling: 32, nitro: 34, luck: 26 }, mass: 2.0, defaultPaint: '#7a9a3f', fx: { offroadResist: 65 }, livery: 'none',
  },
  // ---- dealership (unlock by level, then buy) ----
  {
    id: 'hatch', name: 'Volta GTi', real: 'Volkswagen Golf GTI', body: 'hatch', price: 1800, unlock: 2, cls: 'D',
    label: 'Light hot hatch — great acceleration and handling, modest top speed',
    base: { speed: 34, accel: 46, handling: 44, nitro: 32, luck: 14 }, mass: 1.35, defaultPaint: '#e8e8e6', livery: 'none',
  },
  {
    id: 'roadster', name: 'Kaze Roadster', real: 'Mazda MX-5 (ND)', body: 'roadster', price: 2200, unlock: 3, cls: 'D',
    label: 'Lightweight roadster — best handling in its class',
    base: { speed: 36, accel: 40, handling: 52, nitro: 30, luck: 16 }, mass: 1.08, defaultPaint: '#b5121b', livery: 'none',
  },
  {
    id: 'rally', name: 'Pleiad STI', real: 'Subaru WRX STI', body: 'rally', price: 3600, unlock: 5, cls: 'C',
    label: 'Turbo AWD rally sedan — grips even off-road',
    base: { speed: 43, accel: 47, handling: 45, nitro: 38, luck: 12 }, mass: 1.5, defaultPaint: '#1b3f9b', fx: { offroadResist: 30 }, livery: 'none',
  },
  {
    id: 'm3', name: 'Bavaria M3', real: 'BMW M3 (E46)', body: 'm3', price: 4200, unlock: 6, cls: 'C',
    label: 'Balanced German coupe with an inline-six',
    base: { speed: 46, accel: 44, handling: 47, nitro: 36, luck: 10 }, mass: 1.55, defaultPaint: '#2c3e5c', livery: 'none',
  },
  {
    id: 'muscle', name: 'Hellcat RT', real: 'Dodge Challenger SRT', body: 'muscle', price: 5200, unlock: 8, cls: 'B',
    label: 'Heavy supercharged muscle car — a straight-line monster',
    base: { speed: 55, accel: 47, handling: 30, nitro: 44, luck: 8 }, mass: 1.95, defaultPaint: '#ff5a00', livery: 'wide',
  },
  {
    id: 'raptor', name: 'Ranger Raptor', real: 'Ford F-150 Raptor', body: 'raptor', price: 5600, unlock: 9, cls: 'B',
    label: 'Huge desert truck — flies off-road and pushes everything aside',
    base: { speed: 46, accel: 44, handling: 32, nitro: 40, luck: 22 }, mass: 2.5, defaultPaint: '#d9dbdc', fx: { offroadResist: 80 }, livery: 'side',
  },
  {
    id: 'p911', name: 'Neun 911', real: 'Porsche 911 (992)', body: 'p911', price: 7200, unlock: 11, cls: 'B',
    label: 'Rear engine, perfect traction and precise brakes',
    base: { speed: 53, accel: 52, handling: 54, nitro: 38, luck: 10 }, mass: 1.5, defaultPaint: '#9ea6ad', livery: 'none',
  },
  {
    id: 'c8', name: 'Vortex C8', real: 'Chevrolet Corvette C8', body: 'c8', price: 8800, unlock: 13, cls: 'A',
    label: 'Mid-engine supercar — fast and sharp',
    base: { speed: 58, accel: 54, handling: 48, nitro: 40, luck: 8 }, mass: 1.53, defaultPaint: '#f2b705', livery: 'none',
  },
  {
    id: 'r35', name: 'Godzilla R', real: 'Nissan GT-R (R35)', body: 'r35', price: 10500, unlock: 15, cls: 'A',
    label: 'Tech monster — insane acceleration and AWD',
    base: { speed: 58, accel: 62, handling: 52, nitro: 42, luck: 8 }, mass: 1.75, defaultPaint: '#5e6266', livery: 'none',
  },
  {
    id: 'toro', name: 'Toro V10', real: 'Lamborghini Huracán', body: 'toro', price: 14000, unlock: 18, cls: 'S',
    label: 'Italian V10 supercar — the fastest in the game',
    base: { speed: 66, accel: 60, handling: 52, nitro: 46, luck: 6 }, mass: 1.42, defaultPaint: '#7cc21b', livery: 'none',
  },
  // ---- legendary ----
  {
    id: 'mk4', name: 'MK4 Turbo', real: 'Toyota Supra A80', body: 'mk4', price: 25000, unlock: 22, cls: 'L',
    label: 'LEGENDARY — the 2JZ tuning icon: top speed, monster nitro and lucky drops',
    base: { speed: 68, accel: 64, handling: 56, nitro: 60, luck: 18 }, mass: 1.45, defaultPaint: '#ff6a13', livery: 'none',
  },
];
export const CAR_BY_ID = Object.fromEntries(CARS.map(c => [c.id, c]));
export const PAINTS = ['#ff4d6d', '#3d7bff', '#ffb020', '#2fd27a', '#b86bff', '#f5f5f5', '#2b2d42', '#ff7ae0'];

// ---------- Tracks / events ----------
export const THEMES = {
  meadow: { label: 'Meadow',        sky: ['#4f8fd6', '#d3e5f2'], ground: '#4d7a2e', fog: '#c4d8e6' },
  desert: { label: 'Sunset Canyon', sky: ['#3f5f9a', '#f7a85e'], ground: '#c9a46c', fog: '#efc49a' },
  snow:   { label: 'Snow',        sky: ['#7a97c0', '#e4eaf2'], ground: '#e6ebf2', fog: '#dde4ee' },
  neon:   { label: 'Neon Night', sky: ['#04050c', '#1a1c38'], ground: '#16171d', fog: '#11121f' },
};

// layout: see layoutPoints() in track.js (flow = sweeping, tech = hairpins & esses, city = 90-degree street circuit)
export const EVENTS = [
  { id: 'e1', name: 'Green Valley Sprint', theme: 'meadow', level: 1,  laps: 2, seed: 11, opponents: 3, diff: 0.70, layout: { style: 'flow', size: 290, aspect: 1.7, n: 10, wobble: 0.25 } },
  { id: 'e2', name: 'Sunset Dunes',        theme: 'desert', level: 2,  laps: 2, seed: 23, opponents: 3, diff: 0.80, layout: { style: 'flow', size: 330, aspect: 1.25, n: 13, wobble: 0.45 } },
  { id: 'e3', name: 'Frostbite Loop',      theme: 'snow',   level: 4,  laps: 2, seed: 37, opponents: 4, diff: 0.88, layout: { style: 'tech', size: 320, aspect: 1.15, n: 16, wobble: 0.4, hairpins: 2 } },
  { id: 'e4', name: 'Neon Boulevard',      theme: 'neon',   level: 6,  laps: 3, seed: 41, opponents: 4, diff: 0.94, layout: { style: 'city', size: 230, aspect: 1.6, chicanes: 2 } },
  { id: 'e5', name: 'Canyon Rush',         theme: 'desert', level: 8,  laps: 2, seed: 59, opponents: 5, diff: 1.00, layout: { style: 'tech', size: 400, aspect: 1.5, n: 18, wobble: 0.35, hairpins: 3, rot: 0.8 } },
  { id: 'e6', name: 'Alpine Grand Prix',   theme: 'snow',   level: 11, laps: 2, seed: 67, opponents: 5, diff: 1.05, layout: { style: 'flow', size: 400, aspect: 1.35, n: 18, wobble: 0.5 } },
  { id: 'e7', name: 'Midnight Circuit',    theme: 'neon',   level: 14, laps: 2, seed: 83, opponents: 5, diff: 1.10, layout: { style: 'city', size: 260, aspect: 1.45, chicanes: 3, kink: 1, rot: 0.5 } },
  { id: 'e8', name: 'Legends Cup',         theme: 'meadow', level: 18, laps: 2, seed: 97, opponents: 5, diff: 1.18, layout: { style: 'tech', size: 440, aspect: 1.35, n: 22, wobble: 0.42, hairpins: 4 } },
];

// ---------- Skill tree ----------
// effect(rank) returns { stats:{}, fx:{} }
export const SKILL_BRANCHES = [
  { id: 'power',   label: 'Power',   color: '#ff5a4f' },
  { id: 'control', label: 'Handling', color: '#3fb6ff' },
  { id: 'fortune', label: 'Tactics',   color: '#3ddc84' },
];
export const SKILLS = [
  // Power
  { id: 'p1', branch: 'power', row: 0, label: 'Engine Tune',  desc: '+3 Speed per rank', max: 5, req: null,        eff: r => ({ stats: { speed: 3 * r } }) },
  { id: 'p2', branch: 'power', row: 1, label: 'Corner Exit',   desc: '+8% acceleration out of corners per rank', max: 3, req: ['p1', 2], eff: r => ({ fx: { cornerExit: 8 * r } }) },
  { id: 'p3', branch: 'power', row: 2, label: 'Turbo Master',   desc: '+3% top speed per rank', max: 3, req: ['p2', 2], eff: r => ({ fx: { topSpeedPct: 3 * r } }) },
  { id: 'p4', branch: 'power', row: 3, label: 'Nitro Overload',    desc: '+10% nitro power per rank', max: 3, req: ['p3', 2], eff: r => ({ fx: { nitroPowerPct: 10 * r } }) },
  { id: 'p5', branch: 'power', row: 4, label: 'Afterburner',    desc: 'Huge launch boost + full nitro every lap', max: 1, req: ['p4', 3], eff: r => ({ fx: { launch: r, lapRefill: r } }) },
  // Control
  { id: 'c1', branch: 'control', row: 0, label: 'Late Braking',    desc: '+3% corner speed per rank (brake less into corners)', max: 5, req: null, eff: r => ({ fx: { cornerEntry: 3 * r } }) },
  { id: 'c2', branch: 'control', row: 1, label: 'Quick Lanes',  desc: 'Faster lane changes (+30% per rank)', max: 2, req: ['c1', 2], eff: r => ({ fx: { laneSwitch: r } }) },
  { id: 'c3', branch: 'control', row: 2, label: 'Apex Nitro',  desc: 'Corners refill nitro (stronger each rank)', max: 3, req: ['c2', 1], eff: r => ({ fx: { driftNitro: r } }) },
  { id: 'c4', branch: 'control', row: 3, label: 'Slipstream',   desc: 'Boost while driving behind a rival', max: 2, req: ['c3', 2], eff: r => ({ fx: { slipstream: r } }) },
  { id: 'c5', branch: 'control', row: 4, label: 'Ghost Line',    desc: 'Collisions and walls barely slow you', max: 1, req: ['c4', 2], eff: r => ({ fx: { bumpResist: r, wallResist: r } }) },
  // Tactics (power-ups) and fortune
  { id: 'f1', branch: 'fortune', row: 0, label: 'Box Magnet',      desc: 'Better power-ups from boxes (per rank)', max: 3, req: null,  eff: r => ({ fx: { itemLuck: r } }) },
  { id: 'f2', branch: 'fortune', row: 1, label: 'Armor Plating',   desc: 'Missiles, oil and slowdowns hit 15% softer per rank', max: 3, req: ['f1', 1],  eff: r => ({ fx: { armor: 15 * r } }) },
  { id: 'f3', branch: 'fortune', row: 2, label: 'Double Pocket',       desc: 'Carry 2 power-ups at once', max: 1, req: ['f2', 2], eff: r => ({ fx: { itemSlots: r } }) },
  { id: 'f4', branch: 'fortune', row: 3, label: 'Head Start', desc: 'Start every race holding a power-up', max: 1, req: ['f3', 1], eff: r => ({ fx: { starterItem: r } }) },
  { id: 'f5', branch: 'fortune', row: 4, label: 'Golden Touch',    desc: 'A win guarantees a rare-or-better item, +20% coins', max: 1, req: ['f4', 1], eff: r => ({ fx: { goldenTouch: r, coinPct: 20 * r } }) },
];
export const SKILL_BY_ID = Object.fromEntries(SKILLS.map(s => [s.id, s]));

// ---------- Shop crates ----------
// phantom: chance that the part is from the crate-only Phantom Labs brand
export const CRATES = [
  { id: 'basic',     label: 'Basic Crate',   price: 150,  minRarity: 0, legendaryBoost: 0,  phantom: 0.08, color: '#9aa4ae' },
  { id: 'premium',   label: 'Premium Crate',  price: 600,  minRarity: 2, legendaryBoost: 0,  phantom: 0.2,  color: '#3fa2ff' },
  { id: 'phantom',   label: 'Phantom Crate',    price: 1400, minRarity: 2, legendaryBoost: 4,  phantom: 1,    color: '#a259ff' },
  { id: 'legendary', label: 'Legend Crate',   price: 2500, minRarity: 3, legendaryBoost: 12, phantom: 0.25, color: '#ff9a1f' },
];
// the parts shop sells specific items, but only up to this rarity (epic/legendary: crates & races only)
export const SHOP_MAX_RARITY = 2;
export const SHOP_SIZE = 6;

export const xpToNext = lvl => Math.round(100 * Math.pow(lvl, 1.5));
export const MAX_LEVEL = 50;
