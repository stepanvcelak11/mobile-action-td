// Meta game: currencies, turret cards & levels, chests, trophy road, battle pass, daily quests, shop, skins, settings.
import { P, save, SANDBOX } from './progress.js';
import { TURRETS, TURRET_ORDER, ABILITIES, ABILITY_ORDER, SKINS, SKIN_ORDER, MAPS } from './config.js';
import { TURRET_POWERS, POWER_UNLOCK, POWER_PRICE, GEARS } from './powers.js';

/* ----------------------------------------------------------------- defaults */
export const DEFAULT_SETTINGS = {
  voice: true,
  lang: 'en',
  theme: 'dark', uiScale: 1, sens: 1.3, volume: 0.8, leftHanded: false, layout: {}, cockpit: true, bunker: false,
  gyro: false, gyroSens: 1, aimAssist: true, clips: true,
};

export function ensureMeta() {
  P.coins ??= 200;
  P.gems ??= 40;
  // E5: tech points are gone — whatever a player had becomes coins
  if (P.tp > 0) { P.coins += P.tp * 150; P.tp = 0; }
  P.trophies ??= 0;
  P.cards ??= {};
  P.tlevel ??= {};
  P.abilities ??= { strike: 5, emp: 3, repair: 2, freeze: 2 };
  for (const [k, n] of Object.entries({ nuke: 1, goldrush: 2, overclock: 2, shieldwall: 1, tarpit: 2, blackhole: 1 })) P.abilities[k] ??= n;
  P.loadout ??= ['strike', 'emp', 'repair', 'freeze'];
  P.abLv ??= {};
  P.abCards ??= {};
  P.powers ??= {};
  P.slots ??= [null, null, null, null];
  P.skins ??= { factory: true };
  P.skinSel ??= {};
  P.pass ??= { season: SEASON.n, xp: 0, premium: false, free: [], prem: [], v: 2 };
  P.road ??= { claimed: [] };
  P.quests ??= { date: '', list: [] };
  P.daily ??= { date: '', gift: false, bought: [] };
  P.pendingChests ??= [];
  P.gift ??= { day: 0 };
  P.weekly ??= { week: -1, list: [] };
  P.pass.bonus ??= 0;
  // v2 redesign: English first, straight to the map. Runs once per save; settings can turn each back on.
  if (P.settings && !(P.settings.v >= 2)) Object.assign(P.settings, { lang: 'en', bunker: false, theme: 'dark', layout: {} });
  P.settings = { ...DEFAULT_SETTINGS, ...(P.settings || {}), v: 2 };
  P.best ??= {};
  for (const t of TURRET_ORDER) if (P.unlocked[t]) P.tlevel[t] ??= 1;
  if (!P.pass.v) { P.pass.xp = Math.round(P.pass.xp * (PASS_TIER_XP / 120)); P.pass.v = 2; }   // tiers got longer: keep the tier already reached
  rollSeason(); // after every other field exists: rolling over grants rewards
  if (SANDBOX) maxEverything();
  refreshDaily();
}

export const today = () => new Date().toISOString().slice(0, 10);
function hashStr(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}
function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/* ------------------------------------------------------------ turret cards */
// cards needed / coins to go from level L to L+1 (index = L-1)
export const CARD_NEED = [2, 4, 10, 20, 40, 80, 150, 250, 400];
export const COIN_NEED = [50, 120, 300, 600, 1200, 2400, 4000, 7000, 12000];
export const MAX_TLEVEL = 10;
export const tlevel = (type) => P.tlevel[type] || 1;
export function levelBonus(type) {
  const L = tlevel(type) - 1;
  return { dmg: 1 + 0.07 * L, range: 1 + 0.015 * L };
}
export function canLevel(type) {
  const L = tlevel(type);
  if (!P.unlocked[type] || L >= MAX_TLEVEL) return false;
  return (P.cards[type] || 0) >= CARD_NEED[L - 1] && P.coins >= COIN_NEED[L - 1];
}
export function levelUp(type) {
  if (!canLevel(type)) return false;
  const L = tlevel(type);
  P.cards[type] -= CARD_NEED[L - 1];
  P.coins -= COIN_NEED[L - 1];
  P.tlevel[type] = L + 1;
  save();
  return true;
}

/* ------------------------------------------------------------ turret powers */
export function powerState(type) {
  P.powers[type] ??= { gadgets: [false, false], gadget: 0, stars: [false, false], star: 0, gears: [null, null], hyper: false };
  return P.powers[type];
}
const spend = (coins) => { if (P.coins < coins) return false; P.coins -= coins; return true; };
export function buyGadget(type, i) {
  const ps = powerState(type);
  if (tlevel(type) < POWER_UNLOCK.gadget || ps.gadgets[i] || !spend(POWER_PRICE.gadget)) return false;
  ps.gadgets[i] = true; ps.gadget = i; save(); return true;
}
export function buyStar(type, i) {
  const ps = powerState(type);
  if (tlevel(type) < POWER_UNLOCK.star || ps.stars[i] || !spend(POWER_PRICE.star)) return false;
  ps.stars[i] = true; ps.star = i; save(); return true;
}
export function selectPower(type, what, i) {
  const ps = powerState(type);
  if (what === 'gadget' && ps.gadgets[i]) ps.gadget = i;
  if (what === 'star' && ps.stars[i]) ps.star = i;
  save();
}
export function buyGear(type, slot, gear) {
  const ps = powerState(type);
  const need = slot === 0 ? POWER_UNLOCK.gear1 : POWER_UNLOCK.gear2;
  if (tlevel(type) < need || !GEARS[gear] || ps.gears.includes(gear) || !spend(POWER_PRICE.gear)) return false;
  ps.gears[slot] = gear; save(); return true;
}
export function buyHyper(type) {
  const ps = powerState(type);
  if (tlevel(type) < POWER_UNLOCK.hyper || ps.hyper || !spend(POWER_PRICE.hyper)) return false;
  ps.hyper = true; save(); return true;
}
/** What a turret brings into a match: selected gadget/star power ids, gear fx and hypercharge. */
export function equippedPowers(type) {
  const ps = powerState(type);
  const tp = TURRET_POWERS[type];
  return {
    gadget: ps.gadgets[ps.gadget] ? tp.gadgets[ps.gadget] : null,
    star: ps.stars[ps.star] ? tp.stars[ps.star] : null,
    gears: ps.gears.filter(Boolean),
    hyper: ps.hyper ? tp.hyper : null,
  };
}
/* ------------------------------------------------------------ turret deck */
// You take 6 turrets into a match (all of them while you own fewer than 6).
export const DECK_SIZE = 6;
export function deckOf() {
  const owned = TURRET_ORDER.filter((t) => P.unlocked[t]);
  const d = (P.deck || []).filter((t, i, a) => P.unlocked[t] && TURRETS[t] && a.indexOf(t) === i).slice(0, DECK_SIZE);
  for (const t of owned) {
    if (d.length >= DECK_SIZE) break;
    if (!d.includes(t)) d.push(t);
  }
  return d;
}
/** Put turret `id` into deck slot `slot`; if it is already in the deck the two slots swap. */
export function setDeck(slot, id) {
  if (!P.unlocked[id]) return false;
  const d = deckOf();
  if (slot >= d.length) return false;
  const cur = d.indexOf(id);
  if (cur >= 0) d[cur] = d[slot];
  d[slot] = id;
  P.deck = d;
  save();
  return true;
}

export function setLoadout(slot, id) {
  if (!ABILITIES[id]) return;
  const cur = P.loadout.indexOf(id);
  if (cur >= 0) P.loadout[cur] = P.loadout[slot];
  P.loadout[slot] = id;
  save();
}

/* ------------------------------------------------------------ chest slots */
export const CHEST_TIME = { wood: 30, iron: 180, gold: 900, epic: 2700 }; // seconds
export function addToSlot(kind) {
  const i = P.slots.findIndex((x) => !x);
  if (i < 0) return -1;
  P.slots[i] = { kind, start: null };
  if (!P.slots.some((x) => x && x.start)) P.slots[i].start = Date.now();
  // E4: the very first chest is ready at once, so a new player opens it right after the first win
  if (!P.firstChestDone) { P.slots[i].start = Date.now() - CHEST_TIME[kind] * 1000; P.firstChestDone = true; }
  save();
  return i;
}
export function slotInfo(i) {
  const sl = P.slots[i];
  if (!sl) return null;
  const dur = CHEST_TIME[sl.kind] * 1000;
  if (!sl.start) return { ...sl, state: 'locked', left: dur };
  const left = sl.start + dur - Date.now();
  return { ...sl, state: left <= 0 ? 'ready' : 'unlocking', left: Math.max(0, left) };
}
export function startUnlock(i) {
  if (!P.slots[i] || P.slots[i].start || P.slots.some((x) => x && x.start && slotInfo(P.slots.indexOf(x)).state === 'unlocking')) return false;
  P.slots[i].start = Date.now();
  save();
  return true;
}
export const skipCost = (i) => Math.max(1, Math.ceil(slotInfo(i).left / 60000 * 2));
export function takeSlot(i, pay = false) {
  const info = slotInfo(i);
  if (!info) return null;
  if (info.state !== 'ready') {
    if (!pay) return null;
    const c = skipCost(i);
    if (P.gems < c) return null;
    P.gems -= c;
  }
  P.slots[i] = null;
  // the next locked chest starts unlocking automatically
  const next = P.slots.findIndex((x) => x && !x.start);
  if (next >= 0 && !P.slots.some((x) => x && x.start)) P.slots[next].start = Date.now();
  save();
  return info.kind;
}
export const slotsReady = () => P.slots.filter((_, i) => slotInfo(i)?.state === 'ready').length;

/* ------------------------------------------------------------------- chests */
export const CHESTS = {
  wood: { name: 'Wooden Chest', color: '#a8743a', coins: [50, 90], cards: 6, kinds: 2, charges: [0, 1], gems: [0, 0, 0], skin: 0 },
  iron: { name: 'Iron Chest', color: '#9aa6b2', coins: [120, 200], cards: 15, kinds: 3, charges: [1, 2], gems: [0.15, 3, 8], skin: 0.01 },
  gold: { name: 'Gold Chest', color: '#ffc62e', coins: [300, 450], cards: 40, kinds: 4, charges: [2, 3], gems: [0.35, 8, 20], skin: 0.04, locked: 0.25 },
  epic: { name: 'Epic Chest', color: '#b46bff', coins: [700, 1000], cards: 100, kinds: 5, charges: [3, 5], gems: [0.7, 20, 40], skin: 0.12, locked: 0.5 },
};

/* --------------------------------------------------------- test mode */
function maxEverything() {
  P.tutorialDone = true;
  P.wins = Math.max(P.wins || 0, 99);
  P.level = Math.max(P.level || 1, 30);
  P.coins = Math.max(P.coins, 999999);
  P.gems = Math.max(P.gems, 99999);
  for (const t of TURRET_ORDER) {
    P.unlocked[t] = true;
    P.tlevel[t] = MAX_TLEVEL;
    P.powers[t] = { gadgets: [true, true], gadget: P.powers[t]?.gadget ?? 0, stars: [true, true], star: P.powers[t]?.star ?? 0, gears: P.powers[t]?.gears?.[0] ? P.powers[t].gears : ['damage', 'speed'], hyper: true };
  }
  for (const s of SKIN_ORDER) P.skins[s] = true;
  for (const a of ABILITY_ORDER) { P.abilities[a] = Math.max(P.abilities[a] || 0, 99); P.abLv[a] = 5; }
  for (const m of MAPS) P.maps[m.id] = { ...(P.maps[m.id] || {}), unlocked: true, stars: 3, cleared: true, best: m.waves, endlessBest: P.maps[m.id]?.endlessBest || 0 };
  P.pass.premium = true;
}

/* ------------------------------------------------------- ability levels */
// Abilities level 1..5 with ability cards (from chests) + coins. Each level: +15 % power
// (damage, heal, duration, radius) and −5 % cooldown — applied in main.js via abilityLevel().
export const AB_MAX = 5;
export const AB_CARD_NEED = [8, 20, 40, 80];
export const AB_COIN_NEED = [250, 700, 1800, 4500];
export const abilityLevel = (id) => Math.min(AB_MAX, P.abLv?.[id] || 1);
export const abilityPower = (id) => 1 + 0.15 * (abilityLevel(id) - 1);
export const abilityCdMult = (id) => 1 - 0.05 * (abilityLevel(id) - 1);
export function canLevelAbility(id) {
  const L = abilityLevel(id);
  return L < AB_MAX && (P.abCards[id] || 0) >= AB_CARD_NEED[L - 1] && P.coins >= AB_COIN_NEED[L - 1];
}
export function levelAbility(id) {
  if (!canLevelAbility(id)) return false;
  const L = abilityLevel(id);
  P.abCards[id] -= AB_CARD_NEED[L - 1];
  P.coins -= AB_COIN_NEED[L - 1];
  P.abLv[id] = L + 1;
  save();
  return true;
}

// chance per chest to find a new turret of each rarity (like the old Brawl Boxes)
export const TURRET_DROP = {
  wood: { common: 0.08, rare: 0.03, epic: 0.01, mythic: 0.003, legendary: 0.001 },
  iron: { common: 0.15, rare: 0.08, epic: 0.03, mythic: 0.01, legendary: 0.004 },
  gold: { common: 0.3, rare: 0.18, epic: 0.08, mythic: 0.03, legendary: 0.012 },
  epic: { common: 0.5, rare: 0.35, epic: 0.18, mythic: 0.07, legendary: 0.03 },
};
export const SKIN_WEIGHT = { common: 60, rare: 25, epic: 10, legendary: 4 };

export function rollChest(kind) {
  const c = CHESTS[kind];
  const r = Math.random;
  const out = { kind, coins: Math.round(c.coins[0] + r() * (c.coins[1] - c.coins[0])), gems: 0, cards: {}, abilities: {}, skin: null, unlocked: [] };
  const all = TURRET_ORDER.filter((t) => P.unlocked[t]);
  const growing = all.filter((t) => tlevel(t) < MAX_TLEVEL);   // maxed turrets need no more cards
  const owned = growing.length ? growing : all;
  const types = [];
  for (let i = 0; i < c.kinds; i++) types.push(owned[Math.floor(r() * owned.length)]);
  // Brawl-box style: a chance to find a NEW turret, rarest first
  const odds = TURRET_DROP[kind] || {};
  for (const rar of ['legendary', 'mythic', 'epic', 'rare', 'common']) {
    const pool = TURRET_ORDER.filter((t) => !P.unlocked[t] && (TURRETS[t].rarity || 'common') === rar);
    if (pool.length && r() < (odds[rar] || 0)) { out.newTurret = pool[Math.floor(r() * pool.length)]; out.cards[out.newTurret] = 1; break; }
  }
  const uniq = [...new Set(types)];
  let left = c.cards;
  uniq.forEach((t, i) => {
    const n = i === uniq.length - 1 ? left : Math.max(1, Math.round(left * (0.3 + r() * 0.4)));
    left -= n;
    out.cards[t] = (out.cards[t] || 0) + n;
  });
  const charges = c.charges[0] + Math.floor(r() * (c.charges[1] - c.charges[0] + 1));
  for (let i = 0; i < charges; i++) {
    const a = ABILITY_ORDER[Math.floor(r() * ABILITY_ORDER.length)];
    out.abilities[a] = (out.abilities[a] || 0) + 1;
  }
  if (r() < c.gems[0]) out.gems = Math.round(c.gems[1] + r() * (c.gems[2] - c.gems[1]));
  // ability cards: about a fifth of the chest's card count, split over one or two abilities
  out.abCards = {};
  let abLeft = Math.max(1, Math.round(c.cards * 0.2));
  const abKinds = c.cards >= 40 ? 2 : 1;
  for (let i = 0; i < abKinds && abLeft > 0; i++) {
    const a = ABILITY_ORDER[Math.floor(r() * ABILITY_ORDER.length)];
    const n = i === abKinds - 1 ? abLeft : Math.ceil(abLeft / 2);
    out.abCards[a] = (out.abCards[a] || 0) + n;
    abLeft -= n;
  }
  if (r() < c.skin) {
    // common skins drop far more often than rare ones
    const missing = SKIN_ORDER.filter((s) => !P.skins[s] && !seasonOnly(s));
    const total = missing.reduce((a, s) => a + (SKIN_WEIGHT[SKINS[s].rarity] || 1), 0);
    let roll = r() * total;
    for (const s of missing) { roll -= SKIN_WEIGHT[SKINS[s].rarity] || 1; if (roll <= 0) { out.skin = s; break; } }
  }
  return out;
}

export const CARD_COINS = 8;
export const skinGems = (id) => Math.max(10, Math.round(SKINS[id].price * 0.3));

/** Applies any reward object: {coins, gems, cards, abilities, skin, chest, pass} */
export function grant(rw) {
  if (rw.coins) P.coins += rw.coins;
  if (rw.gems) P.gems += rw.gems;
  rw.unlocked = rw.unlocked || [];
  rw.converted = {};                 // turret → coins paid for cards it can no longer use
  for (const [t, n] of Object.entries(rw.cards || {})) {
    if (P.unlocked[t] && tlevel(t) >= MAX_TLEVEL) { rw.converted[t] = n * CARD_COINS; P.coins += n * CARD_COINS; continue; }
    P.cards[t] = (P.cards[t] || 0) + n;
    if (!P.unlocked[t]) { P.unlocked[t] = true; P.tlevel[t] = 1; P.cards[t] = Math.max(0, P.cards[t] - 1); rw.unlocked.push(t); }
  }
  for (const [a, n] of Object.entries(rw.abilities || {})) P.abilities[a] = (P.abilities[a] || 0) + n;
  for (const [a, n] of Object.entries(rw.abCards || {})) P.abCards[a] = (P.abCards[a] || 0) + n;
  if (rw.skin) {
    // a skin you already own pays gems instead of nothing
    if (P.skins[rw.skin]) { rw.dupGems = skinGems(rw.skin); P.gems += rw.dupGems; } else P.skins[rw.skin] = true;
  }
  if (rw.chest) P.pendingChests.push(rw.chest);
  if (rw.passXp) addPassXp(rw.passXp);
  save();
  return rw;
}

/* -------------------------------------------------------------- trophy road */
function buildRoad() {
  const rewards = [];
  const skinAt = { 5: 'desert', 12: 'arctic', 20: 'toxic', 28: 'obsidian', 33: 'crystal', 38: 'gold' };
  for (let i = 0; i < 40; i++) {
    const t = (i + 1) * 40;
    let rw;
    if (skinAt[i]) rw = { skin: skinAt[i] };
    else if (i % 5 === 4) rw = { chest: i > 20 ? 'epic' : 'gold' };
    else if (i % 5 === 2) rw = { gems: 15 + i };
    else if (i % 5 === 1) rw = { abilities: { [ABILITY_ORDER[i % ABILITY_ORDER.length]]: 2 } };
    else if (i % 5 === 3) rw = { chest: 'iron' };
    else rw = { coins: 150 + i * 25 };
    rewards.push({ trophies: t, reward: rw });
  }
  return rewards;
}
export const ROAD = buildRoad();
export function claimRoad(i) {
  const m = ROAD[i];
  if (!m || P.trophies < m.trophies || P.road.claimed.includes(i)) return null;
  P.road.claimed.push(i);
  return grant({ ...m.reward });
}
/** One result for several rewards claimed together; chests are listed in `chests` (they wait in pendingChests). */
function mergeRewards(list) {
  const out = { coins: 0, gems: 0, abilities: {}, cards: {}, abCards: {}, skins: [], chests: [], n: list.length };
  for (const rw of list) {
    out.coins += (rw.coins || 0) + Object.values(rw.converted || {}).reduce((a, b) => a + b, 0);
    out.gems += (rw.gems || 0) + (rw.dupGems || 0);
    for (const k of ['abilities', 'cards', 'abCards']) for (const [id, n] of Object.entries(rw[k] || {})) out[k][id] = (out[k][id] || 0) + n;
    if (rw.skin && !rw.dupGems) out.skins.push(rw.skin);
    if (rw.chest) out.chests.push(rw.chest);
  }
  return out;
}
export const claimRoadAll = () => mergeRewards(ROAD.map((_, i) => claimRoad(i)).filter(Boolean));
export const roadClaimable = () => ROAD.filter((m, i) => P.trophies >= m.trophies && !P.road.claimed.includes(i)).length;

/* ------------------------------------------------------------- battle pass */
export const PASS_TIER_XP = 300;
export const PASS_PRICE = 450;
export const PASS_BONUS_XP = 600;   // past the last tier every 600 XP is one more chest
// Seasons run by date. When a new one starts, rewards already reached but not claimed in the
// old pass are granted automatically, then the pass starts over.
export const SEASONS = [
  { n: 1, name: 'Iron Serpent', start: '2026-09-01', end: '2026-09-24', skins: { 9: 'neon', 19: 'royal', 29: 'void' } },
  { n: 2, name: 'Storm Front', start: '2026-09-24', end: '2026-11-05', skins: { 9: 'camo', 19: 'tempest', 29: 'void' } },
  { n: 3, name: 'Frozen Core', start: '2026-11-05', end: '2026-12-17', skins: { 9: 'arctic', 19: 'crystal', 29: 'gold' } },
];
const SEASON_NAMES = ['Molten Dawn', 'Ghost Signal', 'Iron Tide', 'Neon Rain', 'Dust Devils', 'Black Ice'];
// every season ends with its own skin; it stays out of the shop until the season is over
const SEASON_SKINS = ['molten', 'ghost', 'irontide', 'neonrain', 'dust', 'blackice'];
const EPIC_TURN = ['obsidian', 'toxic', 'crystal', 'camo'], LEGEND_TURN = ['royal', 'neon', 'tempest', 'void'];
export const skinHidden = (id) => SKINS[id].season > SEASON.n && !P.skins[id];   // a later season's reward
export const seasonOnly = (id) => SKINS[id].season >= SEASON.n;
const SEASON_MS = 42 * 86400000;
function seasonNow(d = new Date()) {
  const day = d.toISOString().slice(0, 10);
  // past the hand-made list a new six-week season follows automatically, so the pass never runs dry
  while (SEASONS[SEASONS.length - 1].end <= day) {
    const l = SEASONS[SEASONS.length - 1], n = l.n + 1;
    SEASONS.push({ n, name: SEASON_NAMES[(n - 4) % SEASON_NAMES.length], start: l.end, end: new Date(Date.parse(l.end + 'T00:00:00Z') + SEASON_MS).toISOString().slice(0, 10), skins: { 9: EPIC_TURN[n % 4], 19: LEGEND_TURN[n % 4], 29: SEASON_SKINS[(n - 4) % SEASON_SKINS.length] } });
  }
  return SEASONS.find((s) => day >= s.start && day < s.end) || SEASONS[SEASONS.length - 1];
}
export const SEASON = seasonNow();
export const seasonDaysLeft = () => Math.max(0, Math.ceil((Date.parse(SEASON.end + 'T00:00:00Z') - Date.now()) / 86400000));
function rollSeason() {
  if (P.pass.season === SEASON.n) return;
  const old = buildPass(P.pass.season);
  const reached = Math.min(old.length, Math.floor(P.pass.xp / PASS_TIER_XP));
  let n = 0;
  for (let i = 0; i < reached; i++) {
    if (!P.pass.free.includes(i)) { grant({ ...old[i].free }); n++; }
    if (P.pass.premium && !P.pass.prem.includes(i)) { grant({ ...old[i].prem }); n++; }
  }
  const left = Math.floor(Math.max(0, P.pass.xp - old.length * PASS_TIER_XP) / PASS_BONUS_XP) - (P.pass.bonus || 0);
  for (let i = 0; i < left; i++) { grant({ chest: P.pass.premium ? 'gold' : 'iron' }); n++; }
  P.pass = { season: SEASON.n, xp: 0, premium: false, free: [], prem: [], bonus: 0, v: 2, carried: n, from: P.pass.season };
}
function buildPass(season = SEASON.n) {
  const tiers = [];
  const premSkins = (SEASONS.find((s) => s.n === season) || SEASON).skins;
  for (let i = 0; i < 30; i++) {
    const free = i % 5 === 4 ? { chest: 'iron' } : i % 5 === 2 ? { abilities: { [ABILITY_ORDER[i % ABILITY_ORDER.length]]: 1 } } : i % 7 === 6 ? { gems: 10 } : { coins: 80 + i * 10 };
    const prem = premSkins[i] ? { skin: premSkins[i] } : i % 5 === 4 ? { chest: 'gold' } : i % 3 === 0 ? { gems: 25 } : i % 3 === 1 ? { coins: 250 + i * 20 } : { abilities: { [ABILITY_ORDER[(i + 3) % ABILITY_ORDER.length]]: 2 } };
    tiers.push({ free, prem });
  }
  return tiers;
}
export const PASS = buildPass();
export const passTier = () => Math.min(PASS.length, Math.floor(P.pass.xp / PASS_TIER_XP));
export function addPassXp(n) { P.pass.xp += Math.round(n); }
export function claimPass(i, premium) {
  const list = premium ? P.pass.prem : P.pass.free;
  if (i >= passTier() || list.includes(i) || (premium && !P.pass.premium)) return null;
  list.push(i);
  return grant({ ...(premium ? PASS[i].prem : PASS[i].free) });
}
export function buyPremium() {
  if (P.pass.premium || P.gems < PASS_PRICE) return false;
  P.gems -= PASS_PRICE;
  P.pass.premium = true;
  save();
  return true;
}
/** Everything the premium lane holds, for the purchase screen. */
export const passPremiumTotal = () => mergeRewards(PASS.map((t) => t.prem));
/** Bonus chests after the last tier. */
export function passBonus() {
  const over = Math.max(0, P.pass.xp - PASS.length * PASS_TIER_XP);
  return { chest: P.pass.premium ? 'gold' : 'iron', ready: Math.floor(over / PASS_BONUS_XP) - (P.pass.bonus || 0), into: over % PASS_BONUS_XP };
}
export function claimPassBonus() {
  const b = passBonus();
  if (b.ready < 1) return null;
  P.pass.bonus = (P.pass.bonus || 0) + 1;
  return grant({ chest: b.chest });
}
export function claimPassAll() {
  const got = [];
  for (let i = 0; i < passTier(); i++) got.push(claimPass(i, false), claimPass(i, true));
  while (passBonus().ready > 0) got.push(claimPassBonus());
  return mergeRewards(got.filter(Boolean));
}
export const passClaimable = () => {
  const t = passTier();
  let n = Math.max(0, passBonus().ready);
  for (let i = 0; i < t; i++) {
    if (!P.pass.free.includes(i)) n++;
    if (P.pass.premium && !P.pass.prem.includes(i)) n++;
  }
  return n;
};

/* ----------------------------------------------------------- daily quests */
const QUEST_POOL = [
  { id: 'kills', text: 'Destroy {n} enemies', goals: [80, 150, 250] },
  { id: 'weak', text: 'Land {n} weak-point hits', goals: [10, 25, 40] },
  { id: 'waves', text: 'Clear {n} waves', goals: [8, 15, 25] },
  { id: 'wins', text: 'Win {n} maps', goals: [1, 2, 3] },
  { id: 'manualKills', text: 'Get {n} kills while controlling a turret', goals: [15, 30, 50] },
  { id: 'abilities', text: 'Use {n} abilities', goals: [3, 6, 10] },
  { id: 'upgrades', text: 'Buy {n} turret upgrades', goals: [10, 20, 35] },
  { id: 'combo', text: 'Reach a {n}× combo', goals: [8, 12, 18], max: true },
];
const WEEKLY_POOL = [
  { id: 'kills', goal: 1000, xp: 450, gems: 15 }, { id: 'weak', goal: 150, xp: 450, gems: 15 }, { id: 'waves', goal: 80, xp: 450, gems: 15 },
  { id: 'wins', goal: 8, xp: 600, gems: 20 }, { id: 'manualKills', goal: 250, xp: 600, gems: 20 }, { id: 'upgrades', goal: 120, xp: 450, gems: 15 },
];
const weekNo = () => Math.floor((Date.now() / 86400000 - 4) / 7);      // weeks start on Monday, 00:00 UTC
export const weekDaysLeft = () => Math.ceil((weekNo() + 1) * 7 + 4 - Date.now() / 86400000);
export function claimWeekly(i) {
  const q = P.weekly.list[i];
  if (!q || q.claimed || q.prog < q.goal) return null;
  q.claimed = true;
  return grant({ gems: q.gems, passXp: q.xp });
}
export const weeklyClaimable = () => P.weekly.list.filter((q) => !q.claimed && q.prog >= q.goal).length;
/** All three daily quests done and claimed: a gem bonus on top. */
export const QUEST_BONUS_GEMS = 15;
export const questBonusReady = () => !P.quests.bonus && P.quests.list.every((q) => q.claimed);
export function claimQuestBonus() {
  if (!questBonusReady()) return null;
  P.quests.bonus = true;
  return grant({ gems: QUEST_BONUS_GEMS });
}
export function refreshDaily() {
  const d = today();
  if (P.quests.date !== d) {
    const r = rng(hashStr(d));
    const pool = QUEST_POOL.slice();
    const list = [];
    for (let i = 0; i < 3; i++) {
      const q = pool.splice(Math.floor(r() * pool.length), 1)[0];
      const k = Math.floor(r() * 3);
      list.push({ id: q.id, goal: q.goals[k], prog: 0, claimed: false, coins: 100 + k * 80, xp: 60 + k * 40 });
    }
    P.quests = { date: d, list, bonus: false };
  }
  if (P.daily.date !== d) P.daily = { date: d, gift: false, bought: [] };
  // three bigger missions every Monday, paid in pass XP and gems
  const week = weekNo();
  if (P.weekly.week !== week) {
    const r = rng(hashStr(`week-${week}`)), pool = WEEKLY_POOL.slice(), list = [];
    for (let i = 0; i < 3; i++) list.push({ ...pool.splice(Math.floor(r() * pool.length), 1)[0], prog: 0, claimed: false });
    P.weekly = { week, list };
  }
}
export const questText = (q) => QUEST_POOL.find((x) => x.id === q.id).text.replace('{n}', q.goal);
export function questProgress(id, amount = 1) {
  const pool = QUEST_POOL.find((x) => x.id === id);
  for (const q of [...P.quests.list, ...P.weekly.list]) {
    if (q.id !== id || q.claimed) continue;
    q.prog = pool.max ? Math.max(q.prog, amount) : q.prog + amount;
  }
}
export function claimQuest(i) {
  const q = P.quests.list[i];
  if (!q || q.claimed || q.prog < q.goal) return null;
  q.claimed = true;
  return grant({ coins: q.coins, passXp: q.xp });
}
export const questsClaimable = () => P.quests.list.filter((q) => !q.claimed && q.prog >= q.goal).length + (questBonusReady() ? 1 : 0);

/* --------------------------------------------------------------------- shop */
// Rolled once a day and stored, so buying one deal (or unlocking a turret) never changes the others.
const UNLOCK_GEMS = { common: 40, rare: 70, epic: 110, mythic: 160, legendary: 200 };
function rollDeals() {
  const r = rng(hashStr(`deals-${today()}`));
  const pick = (list) => list[Math.floor(r() * list.length)];
  const owned = TURRET_ORDER.filter((t) => P.unlocked[t]);
  const growing = owned.filter((t) => tlevel(t) < MAX_TLEVEL);
  const locked = TURRET_ORDER.filter((t) => !P.unlocked[t]);
  const skins = SKIN_ORDER.filter((s) => !P.skins[s] && !seasonOnly(s));
  const list = [];
  if (growing.length) { const t = pick(growing); list.push({ id: 'cards1', title: `${TURRETS[t].name} cards ×20`, reward: { cards: { [t]: 20 } }, cost: { coins: 250 } }); }
  if (locked.length) { const t = pick(locked); list.push({ id: 'cards2', unlock: t, title: TURRETS[t].name, reward: { cards: { [t]: 3 } }, cost: { gems: UNLOCK_GEMS[TURRETS[t].rarity || 'common'] } }); }
  else if (growing.length) { const t = pick(growing); list.push({ id: 'cards2', title: `${TURRETS[t].name} cards ×40`, reward: { cards: { [t]: 40 } }, cost: { gems: 30 } }); }
  const ab = pick(ABILITY_ORDER);
  list.push({ id: 'ab', title: `${ABILITIES[ab].name} ×3`, reward: { abilities: { [ab]: 3 } }, cost: { coins: 300 } });
  list.push({ id: 'chest', title: CHESTS.iron.name, reward: { chest: 'iron' }, cost: { coins: 500 } });
  if (skins.length) { const sk = pick(skins); list.push({ id: 'skin', title: `${SKINS[sk].name} skin`, reward: { skin: sk }, cost: { gems: Math.round(SKINS[sk].price * 0.7) }, was: SKINS[sk].price, skin: sk }); }
  return list;
}
export function dailyDeals() {
  if (!P.daily.deals) { P.daily.deals = rollDeals(); save(); }
  return P.daily.deals;
}
export const dealDone = (d) => P.daily.bought.includes(d.id) || !!(d.skin && P.skins[d.skin]) || !!(d.unlock && P.unlocked[d.unlock]);
export const SHOP_CHESTS = [
  { chest: 'iron', cost: { gems: 30 } },
  { chest: 'gold', cost: { gems: 80 } },
  { chest: 'epic', cost: { gems: 200 } },
];
export const SHOP_COINS = [
  { coins: 600, cost: { gems: 25 } },
  { coins: 2800, cost: { gems: 100 } },
];
export function canPay(cost) { return (cost.coins || 0) <= P.coins && (cost.gems || 0) <= P.gems; }
export function pay(cost) {
  if (!canPay(cost)) return false;
  P.coins -= cost.coins || 0;
  P.gems -= cost.gems || 0;
  return true;
}
export function buyDeal(i) {
  const deal = dailyDeals()[i];
  if (!deal || dealDone(deal) || !pay(deal.cost)) return null;
  P.daily.bought.push(deal.id);
  return grant({ ...deal.reward });
}
// Seven-day calendar: one claim a day, a missed day only waits (it never resets).
export const GIFTS = [
  { coins: 150 }, { abilities: { strike: 2 } }, { gems: 10 }, { coins: 350 }, { chest: 'iron' }, { gems: 15 }, { chest: 'gold', gems: 25 },
];
export const giftDay = () => P.gift.day % GIFTS.length;
export function claimGift() {
  if (P.daily.gift) return null;
  P.daily.gift = true;
  const rw = GIFTS[giftDay()];
  P.gift.day++;
  return grant({ ...rw });
}
export function buySkin(id) {
  const s = SKINS[id];
  if (!s || P.skins[id] || seasonOnly(id) || !pay({ gems: s.price })) return false;
  P.skins[id] = true;
  save();
  return true;
}
export function selectSkin(type, id) {
  if (!P.skins[id]) return false;
  P.skinSel[type] = id;
  save();
  return true;
}
export const skinOf = (type) => (P.skins[P.skinSel[type]] ? P.skinSel[type] : 'factory');

/* ---------------------------------------------------------- match rewards */
export function matchRewards({ won, stars, waves, mapIndex, kills, mode, manual = 0, priority = 0 }) {
  const trophies = mode === 'endless'
    ? Math.round(waves / 2)
    : won ? 10 + 5 * stars + 3 * mapIndex : -Math.min(P.trophies, 4);
  const gunner = Math.min(120, manual) + priority * 15;      // enemies you shot yourself pay extra
  const coins = Math.round(kills * 0.8 + waves * 6 + (won ? 60 + stars * 30 + mapIndex * 15 : 0)) + gunner;
  const passXp = 25 + waves * 4 + (won ? stars * 20 : 0);
  const chest = !won ? (waves >= 3 ? 'wood' : null) : stars === 3 || mapIndex >= 4 ? 'gold' : 'iron';
  P.trophies = Math.max(0, P.trophies + trophies);
  P.coins += coins;
  addPassXp(passXp);
  let slot = -1, overflow = 0;
  if (chest) {
    slot = addToSlot(chest);
    if (slot < 0) { overflow = CHESTS[chest].coins[0]; P.coins += overflow; }
  }
  save();
  return { trophies, coins, gunner, passXp, chest, slot, overflow };
}
