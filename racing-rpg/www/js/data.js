// ============================================================
//  Gear Saga — game data: stats, rarities, slots, brands (sets),
//  starter cars, tracks and the skill tree.
// ============================================================

export const STATS = {
  speed:    { he: 'מהירות',  icon: '⚡' },
  accel:    { he: 'תאוצה',   icon: '🚀' },
  handling: { he: 'שליטה',   icon: '🎯' },
  nitro:    { he: 'ניטרו',   icon: '🔥' },
  luck:     { he: 'מזל',     icon: '🍀' },
};
export const STAT_KEYS = Object.keys(STATS);

export const RARITIES = [
  { id: 'common',    he: 'רגיל',     en: 'Common',    color: '#b9c0c8', mult: 1.00, affixes: 0, weight: 58, glow: 0.0 },
  { id: 'uncommon',  he: 'לא שכיח',  en: 'Uncommon',  color: '#52d46a', mult: 1.25, affixes: 1, weight: 26, glow: 0.0 },
  { id: 'rare',      he: 'נדיר',     en: 'Rare',      color: '#3fa2ff', mult: 1.55, affixes: 1, weight: 11, glow: 0.18 },
  { id: 'epic',      he: 'אפי',      en: 'Epic',      color: '#b86bff', mult: 1.95, affixes: 2, weight: 4,  glow: 0.4 },
  { id: 'legendary', he: 'אגדי',     en: 'Legendary', color: '#ff9a1f', mult: 2.50, affixes: 3, weight: 1,  glow: 0.75 },
];
export const RARITY_INDEX = Object.fromEntries(RARITIES.map((r, i) => [r.id, i]));

// Equipment slots. `primary` stats always roll on the item.
export const SLOTS = [
  { id: 'wheels',  he: 'גלגלים',  icon: '🛞', primary: ['handling', 'accel'] },
  { id: 'spoiler', he: 'ספוילר',  icon: '🪽', primary: ['handling', 'speed'] },
  { id: 'bumper',  he: 'טמבון',   icon: '🛡️', primary: ['accel', 'handling'] },
  { id: 'turbo',   he: 'טורבו',   icon: '🌀', primary: ['speed', 'accel'] },
  { id: 'nitro',   he: 'ניטרו',   icon: '🧪', primary: ['nitro'] },
  { id: 'exhaust', he: 'אגזוז',   icon: '💨', primary: ['speed', 'nitro'] },
];
export const SLOT_IDS = SLOTS.map(s => s.id);
export const SLOT_BY_ID = Object.fromEntries(SLOTS.map(s => [s.id, s]));

// Part names per slot (per brand style index)
export const PART_NAMES = {
  wheels:  ['Blade Rims', 'Drift Spokes', 'Volt Discs', 'Gold Lattice', 'Mud Crushers'],
  spoiler: ['GT Wing', 'Ducktail', 'Twin Deck', 'Swan Neck', 'Roof Fin'],
  bumper:  ['Aero Splitter', 'Canard Lip', 'Shock Plate', 'Chrome Grin', 'Bull Bar'],
  turbo:   ['Ram Scoop', 'Twin Snorkel', 'Spark Blower', 'Golden Intake', 'Big Blower'],
  nitro:   ['Red Line Tanks', 'Ice Bottles', 'Thunder Cells', 'Lucky Flasks', 'Barrel Kit'],
  exhaust: ['Quad Pipes', 'Side Burners', 'Lightning Tips', 'Gilded Duals', 'Stack Pipes'],
};
export const RARITY_SUFFIX = { common: '', uncommon: '', rare: 'Pro', epic: 'X', legendary: 'Ultimate' };

// ---------- Brands (= sets) ----------
// Set bonuses activate at 2 / 3 / 5 equipped pieces of the same brand.
// `fx` keys are special effects read by the race engine.
export const SET_THRESHOLDS = [2, 3, 5];
export const BRANDS = [
  {
    id: 'volkar', name: 'Volkar', style: 0, color: '#ff3b3b', accent: '#ffffff',
    he: 'מהירות טהורה',
    bonuses: [
      { stats: { speed: 8 }, text: '+8 מהירות' },
      { fx: { topSpeedPct: 6 }, text: '+6% מהירות מרבית' },
      { fx: { launch: 1 }, text: 'זינוק: בוסט ניטרו אוטומטי בזינוק' },
    ],
  },
  {
    id: 'hoshi', name: 'Hoshi Tuning', style: 1, color: '#20d6e6', accent: '#ff4fa0',
    he: 'דריפט ושליטה',
    bonuses: [
      { stats: { handling: 8 }, text: '+8 שליטה' },
      { fx: { offroadResist: 50 }, text: '-50% האטה מחוץ לכביש' },
      { fx: { driftNitro: 1 }, text: 'דריפט ממלא ניטרו' },
    ],
  },
  {
    id: 'blitz', name: 'Blitzkraft', style: 2, color: '#ffd21f', accent: '#2b2b2b',
    he: 'ניטרו ועוצמה',
    bonuses: [
      { stats: { nitro: 8 }, text: '+8 ניטרו' },
      { fx: { nitroPowerPct: 15 }, text: '+15% עוצמת ניטרו' },
      { fx: { nitroRegen: 1 }, text: 'ניטרו מתמלא עם הזמן' },
    ],
  },
  {
    id: 'fortuna', name: 'Fortuna Garage', style: 3, color: '#2fd27a', accent: '#ffcc33',
    he: 'מזל ושלל',
    bonuses: [
      { stats: { luck: 8 }, text: '+8 מזל' },
      { fx: { coinPct: 15 }, text: '+15% מטבעות' },
      { fx: { extraLoot: 1 }, text: 'פריט שלל נוסף בכל מירוץ' },
    ],
  },
  {
    id: 'grizzly', name: 'Grizzly Works', style: 4, color: '#ff8a2a', accent: '#3a2a1a',
    he: 'כוח ועמידות',
    bonuses: [
      { stats: { accel: 8 }, text: '+8 תאוצה' },
      { fx: { bumpResist: 1 }, text: 'התנגשויות לא מאטות אותך' },
      { fx: { slipstream: 1 }, text: 'סליפסטרים: בוסט מאחורי יריבים' },
    ],
  },
];
export const BRAND_BY_ID = Object.fromEntries(BRANDS.map(b => [b.id, b]));

// ---------- Cars (modeled after real cars; names kept generic — see README) ----------
export const CARS = [
  {
    id: 'mk4', name: 'MK4 Turbo', real: 'Toyota Supra A80', body: 'mk4', price: 0, starter: true,
    he: 'אגדת הטיונינג היפנית — ניטרו חזק ומהירות מרבית גבוהה',
    base: { speed: 44, accel: 38, handling: 34, nitro: 42, luck: 10 }, mass: 1.5, defaultPaint: '#ff6a13',
  },
  {
    id: 'r34', name: 'R34 Kaze', real: 'Nissan Skyline GT-R R34', body: 'r34', price: 0, starter: true,
    he: 'הנעה כפולה — השליטה והאחיזה הטובות ביותר',
    base: { speed: 38, accel: 42, handling: 46, nitro: 32, luck: 10 }, mass: 1.56, defaultPaint: '#1f56c4',
  },
  {
    id: 'stallion', name: 'Stallion GT', real: 'Ford Mustang GT', body: 'stallion', price: 0, starter: true,
    he: 'מאסל-קאר אמריקאי V8 — מהיר בישורות, כבד בפניות',
    base: { speed: 47, accel: 40, handling: 28, nitro: 34, luck: 8 }, mass: 1.7, defaultPaint: '#c8102e',
  },
  {
    id: 'trail', name: 'Trail 4x4', real: 'Jeep Wrangler Rubicon', body: 'trail', price: 0, starter: true,
    he: 'שטח 4x4 — לא מאט מחוץ לכביש, כבד ודוחף יריבים, ויותר מזל',
    base: { speed: 30, accel: 36, handling: 30, nitro: 30, luck: 22 }, mass: 2.0, defaultPaint: '#3b5a2a', fx: { offroadResist: 65 },
  },
  {
    id: 'c8', name: 'Vortex C8', real: 'Chevrolet Corvette C8', body: 'c8', price: 6000, starter: false,
    he: 'סופר-קאר מנוע אמצעי — הכי מהיר במשחק',
    base: { speed: 52, accel: 46, handling: 42, nitro: 32, luck: 6 }, mass: 1.53, defaultPaint: '#f2b705',
  },
];
export const CAR_PRICE = 2500; // price of any non-owned starter car in the garage
export const CAR_BY_ID = Object.fromEntries(CARS.map(c => [c.id, c]));
export const PAINTS = ['#ff4d6d', '#3d7bff', '#ffb020', '#2fd27a', '#b86bff', '#f5f5f5', '#2b2d42', '#ff7ae0'];

// ---------- Tracks / events ----------
export const THEMES = {
  meadow: { he: 'אחו',        sky: ['#4f8fd6', '#d3e5f2'], ground: '#4d7a2e', fog: '#c4d8e6' },
  desert: { he: 'מדבר',       sky: ['#5d95cf', '#f0dcc0'], ground: '#c9a46c', fog: '#ead8bc' },
  snow:   { he: 'שלג',        sky: ['#7a97c0', '#e4eaf2'], ground: '#e6ebf2', fog: '#dde4ee' },
  neon:   { he: 'ניאון לילי', sky: ['#04050c', '#1a1c38'], ground: '#16171d', fog: '#11121f' },
};

export const EVENTS = [
  { id: 'e1', name: 'Green Valley Sprint', theme: 'meadow', level: 1,  laps: 2, seed: 11, opponents: 3, diff: 0.70 },
  { id: 'e2', name: 'Sunset Dunes',        theme: 'desert', level: 2,  laps: 2, seed: 23, opponents: 3, diff: 0.80 },
  { id: 'e3', name: 'Frostbite Loop',      theme: 'snow',   level: 4,  laps: 3, seed: 37, opponents: 4, diff: 0.88 },
  { id: 'e4', name: 'Neon Boulevard',      theme: 'neon',   level: 6,  laps: 3, seed: 41, opponents: 4, diff: 0.94 },
  { id: 'e5', name: 'Canyon Rush',         theme: 'desert', level: 8,  laps: 3, seed: 59, opponents: 5, diff: 1.00 },
  { id: 'e6', name: 'Alpine Grand Prix',   theme: 'snow',   level: 11, laps: 3, seed: 67, opponents: 5, diff: 1.05 },
  { id: 'e7', name: 'Midnight Circuit',    theme: 'neon',   level: 14, laps: 3, seed: 83, opponents: 5, diff: 1.10 },
  { id: 'e8', name: 'Legends Cup',         theme: 'meadow', level: 18, laps: 4, seed: 97, opponents: 5, diff: 1.18 },
];

// ---------- Skill tree ----------
// effect(rank) returns { stats:{}, fx:{} }
export const SKILL_BRANCHES = [
  { id: 'power',   he: 'כוח',   color: '#ff5a4f' },
  { id: 'control', he: 'שליטה', color: '#3fb6ff' },
  { id: 'fortune', he: 'מזל',   color: '#3ddc84' },
];
export const SKILLS = [
  // Power
  { id: 'p1', branch: 'power', row: 0, he: 'כיוונון מנוע',  desc: '+3 מהירות לדרגה', max: 5, req: null,        eff: r => ({ stats: { speed: 3 * r } }) },
  { id: 'p2', branch: 'power', row: 1, he: 'זינוק מהיר',    desc: '+3 תאוצה לדרגה',  max: 5, req: ['p1', 2],   eff: r => ({ stats: { accel: 3 * r } }) },
  { id: 'p3', branch: 'power', row: 2, he: 'מאסטר טורבו',   desc: '+3% מהירות מרבית לדרגה', max: 3, req: ['p2', 3], eff: r => ({ fx: { topSpeedPct: 3 * r } }) },
  { id: 'p4', branch: 'power', row: 3, he: 'עומס ניטרו',    desc: '+10% עוצמת ניטרו לדרגה', max: 3, req: ['p3', 2], eff: r => ({ fx: { nitroPowerPct: 10 * r } }) },
  { id: 'p5', branch: 'power', row: 4, he: 'מבער אחורי',    desc: 'בוסט ענק בזינוק + ניטרו מלא בכל הקפה', max: 1, req: ['p4', 3], eff: r => ({ fx: { launch: r, lapRefill: r } }) },
  // Control
  { id: 'c1', branch: 'control', row: 0, he: 'היגוי חד',    desc: '+3 שליטה לדרגה', max: 5, req: null,      eff: r => ({ stats: { handling: 3 * r } }) },
  { id: 'c2', branch: 'control', row: 1, he: 'אחיזה',       desc: '-15% האטה מחוץ לכביש לדרגה', max: 3, req: ['c1', 2], eff: r => ({ fx: { offroadResist: 15 * r } }) },
  { id: 'c3', branch: 'control', row: 2, he: 'מלך הדריפט',  desc: 'דריפט ממלא ניטרו (חזק יותר בכל דרגה)', max: 3, req: ['c2', 2], eff: r => ({ fx: { driftNitro: r } }) },
  { id: 'c4', branch: 'control', row: 3, he: 'סליפסטרים',   desc: 'בוסט כשנוסעים מאחורי יריב', max: 2, req: ['c3', 2], eff: r => ({ fx: { slipstream: r } }) },
  { id: 'c5', branch: 'control', row: 4, he: 'קו רפאים',    desc: 'התנגשויות וקירות כמעט לא מאטים', max: 1, req: ['c4', 2], eff: r => ({ fx: { bumpResist: r, wallResist: r } }) },
  // Fortune
  { id: 'f1', branch: 'fortune', row: 0, he: 'בר מזל',      desc: '+3 מזל לדרגה', max: 5, req: null,        eff: r => ({ stats: { luck: 3 * r } }) },
  { id: 'f2', branch: 'fortune', row: 1, he: 'תלמיד חכם',   desc: '+10% XP לדרגה', max: 3, req: ['f1', 2],  eff: r => ({ fx: { xpPct: 10 * r } }) },
  { id: 'f3', branch: 'fortune', row: 2, he: 'מתמקח',       desc: '+10% מטבעות לדרגה', max: 3, req: ['f2', 2], eff: r => ({ fx: { coinPct: 10 * r } }) },
  { id: 'f4', branch: 'fortune', row: 3, he: 'צייד אוצרות', desc: '+12% סיכוי לפריט נוסף לדרגה', max: 3, req: ['f3', 2], eff: r => ({ fx: { lootChance: 12 * r } }) },
  { id: 'f5', branch: 'fortune', row: 4, he: 'מגע הזהב',    desc: 'ניצחון מבטיח פריט נדיר ומעלה', max: 1, req: ['f4', 3], eff: r => ({ fx: { goldenTouch: r } }) },
];
export const SKILL_BY_ID = Object.fromEntries(SKILLS.map(s => [s.id, s]));

// ---------- Shop crates ----------
export const CRATES = [
  { id: 'basic',     he: 'ארגז בסיסי',  price: 150,  minRarity: 0, legendaryBoost: 0,  color: '#9aa4ae' },
  { id: 'premium',   he: 'ארגז פרימיום', price: 600,  minRarity: 2, legendaryBoost: 0,  color: '#3fa2ff' },
  { id: 'legendary', he: 'תיבת אגדות',  price: 2500, minRarity: 3, legendaryBoost: 12, color: '#ff9a1f' },
];

export const xpToNext = lvl => Math.round(100 * Math.pow(lvl, 1.5));
export const MAX_LEVEL = 50;
