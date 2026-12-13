import {
  AFFIX_POOL,
  BAG_SIZE,
  CLASSES,
  DUNGEONS,
  ITEM_NAMES,
  MAX_ENHANCE,
  MAX_LEVEL,
  MILESTONE_5,
  POTION_LIMITS,
  QUALITIES,
  QUALITY_ORDER,
  QUALITY_PREFIXES,
  RIFT_TIERS,
  SHOP_BY_ID,
  SLOT_BASE,
  SLOTS,
  SPECIAL_10,
  STAT_LABEL,
  STAT_PERCENT,
  qualityIndex,
  riftTier,
} from './data';
import { GAME_VERSION } from './data';
import type { SaveStorage } from '../platform/types';
import type {
  ClassId,
  DungeonId,
  EquippedMap,
  Item,
  ItemStats,
  LootSource,
  PlayerStats,
  QualityId,
  SaveData,
  SlotId,
  StatKey,
} from './types';

export const SAVE_KEY = 'neon_weiyang_save_v1';
export const SAVE_VERSION = 2;

/** 由 main.ts 注入；未注入时退回 localStorage（Node 测试环境下是内存）。 */
let saveStorage: SaveStorage | null = null;
const memoryFallback = new Map<string, string>();

export function setSaveStorage(storage: SaveStorage): void {
  saveStorage = storage;
}

function store(): SaveStorage {
  if (saveStorage) return saveStorage;
  try {
    const probe = '__neon_probe__';
    localStorage.setItem(probe, '1');
    localStorage.removeItem(probe);
    return {
      durable: true,
      read: (k) => localStorage.getItem(k),
      write: (k, v) => localStorage.setItem(k, v),
      remove: (k) => localStorage.removeItem(k),
    };
  } catch {
    return {
      durable: false,
      read: (k) => memoryFallback.get(k) ?? null,
      write: (k, v) => void memoryFallback.set(k, v),
      remove: (k) => void memoryFallback.delete(k),
    };
  }
}

export function isStorageDurable(): boolean {
  return store().durable;
}

let uidSeq = 0;

export function makeUid(): string {
  uidSeq += 1;
  return `nw_${Date.now().toString(36)}_${uidSeq.toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

export function rand(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

export function randInt(min: number, max: number): number {
  return Math.floor(rand(min, max + 1));
}

export function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function roundStat(key: StatKey, value: number): number {
  if (STAT_PERCENT[key]) return Math.round(value * 10000) / 10000;
  return Math.max(0, Math.round(value));
}

function emptyEquipped(): EquippedMap {
  return { weapon: null, head: null, chest: null, hands: null, feet: null, accessory: null };
}

/* ------------------------------------------------------------------ */
/* 装备生成                                                            */
/* ------------------------------------------------------------------ */

function qualityWeights(dungeon: DungeonId, source: LootSource, tier: number): { q: QualityId; w: number }[] {
  const col = source === 'boss' ? 2 : source === 'elite' ? 1 : 0;
  if (dungeon === 'd1') {
    return QUALITY_ORDER.filter((q) => q === 'white' || q === 'blue' || q === 'purple').map((q) => ({
      q,
      w: QUALITIES[q].d1Weight[col],
    }));
  }
  return (['epic', 'mythic', 'immortal'] as QualityId[]).map((q) => {
    let w = QUALITIES[q].riftWeight[col];
    if (q === 'mythic' && tier >= 7) w *= 1.15;
    if (q === 'immortal' && tier >= 9) w *= 1.4;
    return { q, w };
  });
}

export function rollQuality(dungeon: DungeonId, source: LootSource, tier = 1): QualityId {
  const entries = qualityWeights(dungeon, source, tier);
  const total = entries.reduce((s, e) => s + e.w, 0);
  let roll = Math.random() * total;
  for (const e of entries) {
    roll -= e.w;
    if (roll <= 0) return e.q;
  }
  return entries[entries.length - 1].q;
}

export function d1ItemLevel(playerLevel: number): number {
  return clamp(1 + Math.floor(playerLevel * 0.28) + randInt(0, 2), 1, 15);
}

export function rollItem(
  dungeon: DungeonId,
  source: LootSource,
  tier: number,
  playerLevel: number,
  qualityOverride?: QualityId,
): Item {
  const quality = qualityOverride ?? rollQuality(dungeon, source, tier);
  const q = QUALITIES[quality];
  const slotDef = SLOTS[randInt(0, SLOTS.length - 1)];
  const ilvl = dungeon === 'd1' ? d1ItemLevel(playerLevel) : riftTier(tier).ilvl;
  const variance = rand(0.93, 1.07) * (source === 'boss' ? 1.04 : 1);
  // 平值（攻击/生命/力量）随装备等级成长明显；百分比词条成长更慢，避免单件装备把暴击/攻速顶满。
  const flatScale = (1 + (ilvl - 1) * 0.105) * q.mult * variance;
  const pctScale = (1 + (ilvl - 1) * 0.02) * Math.pow(q.mult, 0.62) * variance;

  const stats: ItemStats = {};
  for (const base of SLOT_BASE[slotDef.id]) {
    const amount = roundStat(base.key, rand(base.min, base.max) * (STAT_PERCENT[base.key] ? pctScale : flatScale));
    stats[base.key] = ((stats[base.key] ?? 0) + amount) as number;
  }

  const pool = [...AFFIX_POOL[slotDef.id]];
  let count = q.affixes;
  while (count > 0 && pool.length > 0) {
    const idx = randInt(0, pool.length - 1);
    const affix = pool.splice(idx, 1)[0];
    const amount = roundStat(affix.key, rand(affix.min, affix.max) * (STAT_PERCENT[affix.key] ? pctScale : flatScale));
    stats[affix.key] = ((stats[affix.key] ?? 0) + amount) as number;
    count -= 1;
  }

  const prefixes = QUALITY_PREFIXES[qualityIndex(quality)];
  return {
    uid: makeUid(),
    slot: slotDef.id,
    quality,
    ilvl,
    enhance: 1,
    prefix: prefixes[randInt(0, prefixes.length - 1)],
    stats,
    createdAt: Date.now(),
  };
}

/** 强化后的实际词条（+5 / +10 觉醒词条都算进来）。 */
export function itemStats(item: Item): ItemStats {
  const mult = 1 + (item.enhance - 1) * 0.055;
  const out: ItemStats = {};
  for (const [k, v] of Object.entries(item.stats)) {
    if (typeof v !== 'number') continue;
    out[k as StatKey] = roundStat(k as StatKey, v * mult);
  }
  if (item.enhance >= 5) {
    const m = MILESTONE_5[item.slot];
    out[m.key] = ((out[m.key] ?? 0) + m.value) as number;
  }
  if (item.enhance >= 10) {
    const s = SPECIAL_10[item.slot];
    out[s.key] = ((out[s.key] ?? 0) + s.value) as number;
  }
  return out;
}

export function itemDisplayName(item: Item): string {
  const base = ITEM_NAMES[item.slot][qualityIndex(item.quality)];
  if (!item.prefix || base.includes(item.prefix)) return base;
  return `${item.prefix}${base}`;
}

export function itemBaseName(item: Item): string {
  return ITEM_NAMES[item.slot][qualityIndex(item.quality)];
}

export function itemPower(item: Item): number {
  const s = itemStats(item);
  return Math.round(
    (s.atk ?? 0) * 9 +
      (s.hp ?? 0) * 0.35 +
      (s.str ?? 0) * 4 +
      (s.int ?? 0) * 4 +
      (s.pdef ?? 0) * 4 +
      (s.mdef ?? 0) * 4 +
      (s.aspd ?? 0) * 320 +
      (s.castSpd ?? 0) * 180 +
      (s.crit ?? 0) * 700 +
      (s.critDmg ?? 0) * 240 +
      (s.moveSpd ?? 0) * 100 +
      ((s.hpPct ?? 0) + (s.dmgPct ?? 0)) * 900,
  );
}

/* ------------------------------------------------------------------ */
/* 角色属性                                                            */
/* ------------------------------------------------------------------ */

export function expNext(level: number): number {
  return Math.round(70 + Math.pow(level, 1.82) * 18);
}

export function totalStats(save: SaveData): PlayerStats {
  const cls = CLASSES[save.classId];
  const base = cls.base;
  const lv = save.level - 1;
  const flat: ItemStats = {};
  for (const slot of SLOTS) {
    const item = save.equipped[slot.id];
    if (!item) continue;
    const s = itemStats(item);
    for (const [k, v] of Object.entries(s)) {
      if (typeof v !== 'number') continue;
      flat[k as StatKey] = ((flat[k as StatKey] ?? 0) + v) as number;
    }
  }

  const str = base.str + lv * 0.8 + (flat.str ?? 0);
  const int = base.int + lv * 0.8 + (flat.int ?? 0);
  const hpPct = (flat.hpPct ?? 0) + (base.hpPct ?? 0);
  const maxHp = Math.round((base.maxHp + lv * 16 + (flat.hp ?? 0) + str * 2) * (1 + hpPct));

  return {
    maxHp,
    atk: Math.round((base.atk + lv * 0.7 + (flat.atk ?? 0)) * 10) / 10,
    str: Math.round(str * 10) / 10,
    int: Math.round(int * 10) / 10,
    aspd: Math.round(clamp(base.aspd + lv * 0.003 + (flat.aspd ?? 0), 0.5, 3.2) * 1000) / 1000,
    castSpd: Math.round(clamp(base.castSpd + lv * 0.003 + (flat.castSpd ?? 0), 0.5, 3.2) * 1000) / 1000,
    pdef: Math.round(base.pdef + lv * 0.75 + (flat.pdef ?? 0)),
    mdef: Math.round(base.mdef + lv * 0.75 + (flat.mdef ?? 0)),
    crit: Math.round(clamp(base.crit + lv * 0.0007 + (flat.crit ?? 0), 0, 0.75) * 10000) / 10000,
    critDmg: Math.round((base.critDmg + (flat.critDmg ?? 0)) * 1000) / 1000,
    moveSpd: Math.round(clamp(base.moveSpd + lv * 0.45 + (flat.moveSpd ?? 0) * 240, 180, 430)),
    hpPct: Math.round(hpPct * 1000) / 1000,
    dmgPct: Math.round(((flat.dmgPct ?? 0) + (base.dmgPct ?? 0)) * 1000) / 1000,
  };
}

/** 主属性提供的隐藏增伤。武器依旧是攻击力的唯一装备来源。 */
export function mainStatBonus(stats: PlayerStats, classId: ClassId): number {
  const main = CLASSES[classId].main;
  const value = main === 'str' ? stats.str : stats.int;
  return 1 + value * 0.012;
}

export function powerOf(stats: PlayerStats, classId: ClassId): number {
  const bonus = mainStatBonus(stats, classId);
  return Math.round(
    stats.maxHp * 0.22 +
      stats.atk * bonus * 7.5 +
      stats.pdef * 2.4 +
      stats.mdef * 2.4 +
      stats.aspd * 240 +
      stats.castSpd * 90 +
      stats.crit * 900 +
      (stats.critDmg - 1) * 240 +
      (stats.moveSpd - 180) * 0.8 +
      (stats.dmgPct + stats.hpPct) * 800,
  );
}

export function expProgress(save: SaveData): { need: number; have: number; pct: number } {
  const need = expNext(save.level);
  return { need, have: save.exp, pct: clamp(save.exp / need, 0, 1) };
}

export function addExp(save: SaveData, amount: number): number {
  if (save.level >= MAX_LEVEL) {
    save.exp = 0;
    return 0;
  }
  save.exp += Math.max(0, Math.round(amount));
  let levels = 0;
  while (save.level < MAX_LEVEL && save.exp >= expNext(save.level)) {
    save.exp -= expNext(save.level);
    save.level += 1;
    levels += 1;
  }
  if (save.level >= MAX_LEVEL) save.exp = 0;
  return levels;
}

/* ------------------------------------------------------------------ */
/* 存档                                                                */
/* ------------------------------------------------------------------ */

function starterItem(slot: SlotId, quality: QualityId, stats: ItemStats, prefix: string): Item {
  return {
    uid: makeUid(),
    slot,
    quality,
    ilvl: 1,
    enhance: 1,
    prefix,
    stats,
    createdAt: Date.now(),
  };
}

export function newSave(classId: ClassId): SaveData {
  const now = Date.now();
  return {
    version: SAVE_VERSION,
    gameVersion: GAME_VERSION,
    classId,
    level: 1,
    exp: 0,
    credits: 240,
    cores: 6,
    tickets: 0,
    reviveCoins: 1,
    protection: 0,
    potions: { heal: 2, overclock: 0 },
    equipped: {
      ...emptyEquipped(),
      weapon: starterItem('weapon', 'white', { atk: 9, str: 1 }, '校准'),
      chest: starterItem('chest', 'white', { hp: 42, pdef: 2, mdef: 1 }, '旧城'),
    },
    bag: [],
    progress: { d1Clears: 0, riftClears: 0, maxTierUnlocked: 1, highestTierCleared: 0 },
    records: {
      runs: 0,
      clears: 0,
      bossKills: 0,
      kills: 0,
      playTimeMs: 0,
      d1BestMs: 0,
      bestTimes: {},
    },
    settings: { sfx: true, music: true, damageNumbers: true, autoSalvage: false, touchControls: true },
    createdAt: now,
    updatedAt: now,
  };
}

function sanitizeItem(raw: unknown): Item | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.uid !== 'string') return null;
  if (!SLOTS.some((s) => s.id === r.slot)) return null;
  if (!QUALITY_ORDER.includes(r.quality as QualityId)) return null;
  if (typeof r.ilvl !== 'number' || r.ilvl < 1 || r.ilvl > 45) return null;
  if (typeof r.enhance !== 'number' || r.enhance < 1 || r.enhance > MAX_ENHANCE) return null;
  if (!r.stats || typeof r.stats !== 'object') return null;
  const stats: ItemStats = {};
  const keys: StatKey[] = ['atk', 'hp', 'str', 'int', 'aspd', 'castSpd', 'pdef', 'mdef', 'crit', 'critDmg', 'moveSpd', 'hpPct', 'dmgPct'];
  for (const key of keys) {
    const v = (r.stats as Record<string, unknown>)[key];
    if (typeof v === 'number' && Number.isFinite(v) && v > 0) stats[key] = v;
  }
  return {
    uid: r.uid,
    slot: r.slot as SlotId,
    quality: r.quality as QualityId,
    ilvl: Math.floor(r.ilvl),
    enhance: Math.floor(r.enhance),
    prefix: typeof r.prefix === 'string' ? r.prefix.slice(0, 8) : '未知',
    stats,
    createdAt: typeof r.createdAt === 'number' ? r.createdAt : Date.now(),
  };
}

export type SaveLoadReason = 'ok' | 'fresh' | 'corrupt' | 'future' | 'migrated';

/**
 * 结构迁移：每次提升 SAVE_VERSION 都在这里补一段。
 * 只做「旧字段 → 新字段」的转换，清洗交给 sanitizeSave。
 */
function migrateSave(raw: Record<string, unknown>): { data: Record<string, unknown>; migrated: boolean } {
  let migrated = false;
  let version = typeof raw.version === 'number' ? raw.version : 1;
  if (version < 2) {
    // v1 → v2：新增 gameVersion 字段，其余结构不变
    raw.gameVersion = typeof raw.gameVersion === 'string' ? raw.gameVersion : '0.2.0';
    version = 2;
    migrated = true;
  }
  raw.version = version;
  return { data: raw, migrated };
}

function sanitizeSave(raw: unknown): { save: SaveData | null; reason: SaveLoadReason; fromVersion?: number } {
  if (!raw || typeof raw !== 'object') return { save: null, reason: 'corrupt' };
  let r = raw as Record<string, unknown>;
  const fromVersion = typeof r.version === 'number' ? r.version : 0;
  if (typeof r.version !== 'number') return { save: null, reason: 'corrupt' };
  if (r.version > SAVE_VERSION) return { save: null, reason: 'future', fromVersion };
  const migratedResult = migrateSave(r);
  r = migratedResult.data;
  const classId = (['cryo', 'blade', 'aegis'] as ClassId[]).includes(r.classId as ClassId)
    ? (r.classId as ClassId)
    : null;
  if (!classId) return { save: null, reason: 'corrupt', fromVersion };
  const fresh = newSave(classId);
  const num = (v: unknown, fallback: number): number =>
    typeof v === 'number' && Number.isFinite(v) ? v : fallback;

  const equipped = emptyEquipped();
  const eqRaw = (r.equipped ?? {}) as Record<string, unknown>;
  for (const slot of SLOTS) equipped[slot.id] = sanitizeItem(eqRaw[slot.id]);

  const bag = Array.isArray(r.bag)
    ? r.bag
        .map(sanitizeItem)
        .filter((x): x is Item => Boolean(x))
        .slice(0, BAG_SIZE)
    : [];
  const p = (r.progress ?? {}) as Record<string, unknown>;
  const rec = (r.records ?? {}) as Record<string, unknown>;
  const st = (r.settings ?? {}) as Record<string, unknown>;
  const pot = (r.potions ?? {}) as Record<string, unknown>;
  const bestTimes: Record<string, number> = {};
  if (rec.bestTimes && typeof rec.bestTimes === 'object') {
    for (const [k, v] of Object.entries(rec.bestTimes as Record<string, unknown>)) {
      if (typeof v === 'number' && Number.isFinite(v) && v >= 0) bestTimes[k] = v;
    }
  }

  return {
    save: {
    version: SAVE_VERSION,
    gameVersion: typeof r.gameVersion === 'string' ? r.gameVersion.slice(0, 16) : GAME_VERSION,
    classId,
    level: clamp(Math.floor(num(r.level, 1)), 1, MAX_LEVEL),
    exp: Math.max(0, Math.floor(num(r.exp, 0))),
    credits: Math.max(0, Math.floor(num(r.credits, fresh.credits))),
    cores: Math.max(0, Math.floor(num(r.cores, fresh.cores))),
    tickets: Math.max(0, Math.floor(num(r.tickets, 0))),
    reviveCoins: Math.max(0, Math.floor(num(r.reviveCoins, fresh.reviveCoins))),
    protection: Math.max(0, Math.floor(num(r.protection, 0))),
    potions: {
      heal: clamp(Math.floor(num(pot.heal, fresh.potions.heal)), 0, POTION_LIMITS.heal),
      overclock: clamp(Math.floor(num(pot.overclock, fresh.potions.overclock)), 0, POTION_LIMITS.overclock),
    },
    equipped,
    bag,
    progress: {
      d1Clears: Math.max(0, Math.floor(num(p.d1Clears, 0))),
      riftClears: Math.max(0, Math.floor(num(p.riftClears, 0))),
      maxTierUnlocked: clamp(Math.floor(num(p.maxTierUnlocked, 1)), 1, 10),
      highestTierCleared: clamp(Math.floor(num(p.highestTierCleared, 0)), 0, 10),
    },
    records: {
      runs: Math.max(0, Math.floor(num(rec.runs, 0))),
      clears: Math.max(0, Math.floor(num(rec.clears, 0))),
      bossKills: Math.max(0, Math.floor(num(rec.bossKills, 0))),
      kills: Math.max(0, Math.floor(num(rec.kills, 0))),
      playTimeMs: Math.max(0, num(rec.playTimeMs, 0)),
      d1BestMs: Math.max(0, num(rec.d1BestMs, 0)),
      bestTimes,
    },
    settings: {
      sfx: st.sfx !== false,
      music: st.music !== false,
      damageNumbers: st.damageNumbers !== false,
      autoSalvage: st.autoSalvage === true,
      touchControls: st.touchControls !== false,
    },
    createdAt: num(r.createdAt, fresh.createdAt),
    updatedAt: Date.now(),
    },
    reason: migratedResult.migrated ? 'migrated' : 'ok',
    fromVersion,
  };
}

export interface LoadResult {
  save: SaveData | null;
  fresh: boolean;
  reason: SaveLoadReason;
  fromVersion?: number;
}

export function loadSave(): LoadResult {
  const storage = store();
  const raw = storage.read(SAVE_KEY);
  if (!raw) return { save: null, fresh: true, reason: 'fresh' };
  try {
    const result = sanitizeSave(JSON.parse(raw));
    if (!result.save) return { save: null, fresh: true, reason: result.reason, fromVersion: result.fromVersion };
    return { save: result.save, fresh: false, reason: result.reason, fromVersion: result.fromVersion };
  } catch {
    return { save: null, fresh: true, reason: 'corrupt' };
  }
}

export function saveGame(save: SaveData): void {
  try {
    save.updatedAt = Date.now();
    store().write(SAVE_KEY, JSON.stringify(save));
  } catch (err) {
    console.warn('存档失败', err);
  }
}

export function clearSave(): void {
  store().remove(SAVE_KEY);
}


/* ------------------------------------------------------------------ */
/* 背包 / 装备                                                         */
/* ------------------------------------------------------------------ */

export function addLoot(save: SaveData, item: Item): { kind: 'bag' | 'salvaged' | 'overflow'; value: number } {
  if (save.settings.autoSalvage && (item.quality === 'white' || item.quality === 'blue')) {
    const value = salvageValue(item);
    save.credits += value;
    return { kind: 'salvaged', value };
  }
  if (save.bag.length >= BAG_SIZE) {
    const value = Math.floor(salvageValue(item) * 0.5);
    save.credits += value;
    return { kind: 'overflow', value };
  }
  save.bag.push(item);
  return { kind: 'bag', value: 0 };
}

export function salvageValue(item: Item): number {
  const q = QUALITIES[item.quality];
  return Math.round(q.salvage * (1 + item.ilvl * 0.09) * (1 + (item.enhance - 1) * 0.08));
}

export function salvageItem(save: SaveData, uid: string): number | null {
  const idx = save.bag.findIndex((i) => i.uid === uid);
  if (idx < 0) return null;
  const item = save.bag[idx];
  const value = salvageValue(item);
  save.bag.splice(idx, 1);
  save.credits += value;
  return value;
}

export function salvageBelowPurple(save: SaveData): { count: number; credits: number } {
  let count = 0;
  let credits = 0;
  const keep: Item[] = [];
  for (const item of save.bag) {
    if (item.quality === 'white' || item.quality === 'blue') {
      credits += salvageValue(item);
      count += 1;
    } else {
      keep.push(item);
    }
  }
  save.bag = keep;
  save.credits += credits;
  return { count, credits };
}

export function equipItem(save: SaveData, uid: string): Item | null {
  const idx = save.bag.findIndex((i) => i.uid === uid);
  if (idx < 0) return null;
  const item = save.bag[idx];
  const old = save.equipped[item.slot];
  save.bag.splice(idx, 1);
  save.equipped[item.slot] = item;
  if (old) save.bag.push(old);
  return old;
}

export function unequipItem(save: SaveData, slot: SlotId): boolean {
  const item = save.equipped[slot];
  if (!item) return false;
  if (save.bag.length >= BAG_SIZE) return false;
  save.equipped[slot] = null;
  save.bag.push(item);
  return true;
}

export function findItem(save: SaveData, uid: string): { item: Item; equipped: boolean; slot: SlotId } | null {
  for (const slot of SLOTS) {
    const item = save.equipped[slot.id];
    if (item && item.uid === uid) return { item, equipped: true, slot: slot.id };
  }
  const bagItem = save.bag.find((i) => i.uid === uid);
  return bagItem ? { item: bagItem, equipped: false, slot: bagItem.slot } : null;
}

export function sortBag(save: SaveData): void {
  const order = new Map(QUALITY_ORDER.map((q, i) => [q, i]));
  save.bag.sort((a, b) => {
    const qa = order.get(a.quality) ?? 0;
    const qb = order.get(b.quality) ?? 0;
    if (qa !== qb) return qb - qa;
    if (a.ilvl !== b.ilvl) return b.ilvl - a.ilvl;
    if (a.enhance !== b.enhance) return b.enhance - a.enhance;
    return itemPower(b) - itemPower(a);
  });
}

export function allItems(save: SaveData): Item[] {
  const items: Item[] = [];
  for (const slot of SLOTS) {
    const item = save.equipped[slot.id];
    if (item) items.push(item);
  }
  items.push(...save.bag);
  return items;
}

/* ------------------------------------------------------------------ */
/* 强化                                                                */
/* ------------------------------------------------------------------ */

export function enhanceCost(item: Item): { credits: number; cores: number } {
  const qi = qualityIndex(item.quality);
  return {
    credits: Math.round(36 * Math.pow(item.enhance, 1.65) * (1 + qi * 0.32) * (1 + item.ilvl * 0.035)),
    cores: Math.round(1 + item.enhance * 0.72 + (qi >= 3 ? 1 : 0)),
  };
}

export function isDangerous(item: Item): boolean {
  return item.enhance >= 8;
}

/** 当前强化等级冲击下一级的成功率。+1～+6 必定成功，之后逐步降低。 */
export function enhanceSuccessRate(item: Item): number {
  if (item.enhance <= 5) return 1;
  const rates: Record<number, number> = { 6: 0.88, 7: 0.78, 8: 0.66, 9: 0.5 };
  return rates[item.enhance] ?? 0.4;
}

export interface EnhanceResult {
  ok: boolean;
  success: boolean;
  perfect: boolean;
  destroyed: boolean;
  protectionUsed: boolean;
  from: number;
  to: number;
  cost: { credits: number; cores: number };
  reason?: string;
}

export function doEnhance(
  save: SaveData,
  uid: string,
  success: boolean,
  perfect: boolean,
  useProtection: boolean,
): EnhanceResult {
  const found = findItem(save, uid);
  const cost = { credits: 0, cores: 0 };
  if (!found) {
    return { ok: false, success: false, perfect: false, destroyed: false, protectionUsed: false, from: 0, to: 0, cost, reason: '装备不存在' };
  }
  const { item, equipped, slot } = found;
  if (item.enhance >= MAX_ENHANCE) {
    return { ok: false, success: false, perfect: false, destroyed: false, protectionUsed: false, from: item.enhance, to: item.enhance, cost, reason: '已经强化到 +10' };
  }
  const price = enhanceCost(item);
  cost.credits = price.credits;
  cost.cores = price.cores;
  if (save.credits < price.credits) {
    return { ok: false, success: false, perfect: false, destroyed: false, protectionUsed: false, from: item.enhance, to: item.enhance, cost, reason: '信用点不足' };
  }
  if (save.cores < price.cores) {
    return { ok: false, success: false, perfect: false, destroyed: false, protectionUsed: false, from: item.enhance, to: item.enhance, cost, reason: '强化核心不足' };
  }

  save.credits -= price.credits;
  save.cores -= price.cores;
  const from = item.enhance;

  if (success) {
    item.enhance = Math.min(MAX_ENHANCE, item.enhance + 1);
    return {
      ok: true,
      success: true,
      perfect,
      destroyed: false,
      protectionUsed: false,
      from,
      to: item.enhance,
      cost,
    };
  }

  const dangerous = from >= 8;
  if (dangerous) {
    if (useProtection && save.protection > 0) {
      save.protection -= 1;
      return {
        ok: true,
        success: false,
        perfect: false,
        destroyed: false,
        protectionUsed: true,
        from,
        to: from,
        cost,
      };
    }
    // 8 上 9、9 上 10 失败会碎裂；用保护栓可避免。
    if (equipped) save.equipped[slot] = null;
    else save.bag = save.bag.filter((i) => i.uid !== item.uid);
    return {
      ok: true,
      success: false,
      perfect: false,
      destroyed: true,
      protectionUsed: false,
      from,
      to: from,
      cost,
    };
  }

  return {
    ok: true,
    success: false,
    perfect: false,
    destroyed: false,
    protectionUsed: false,
    from,
    to: from,
    cost,
  };
}

/* ------------------------------------------------------------------ */
/* 商店                                                                */
/* ------------------------------------------------------------------ */

export function buyShopItem(save: SaveData, id: string, count = 1): { ok: boolean; reason?: string } {
  const shop = SHOP_BY_ID[id];
  if (!shop) return { ok: false, reason: '未知商品' };
  const n = Math.max(1, Math.floor(count));
  const total = shop.price * n;
  if (save.credits < total) return { ok: false, reason: '信用点不足' };

  if (id === 'revive') {
    save.credits -= total;
    save.reviveCoins += n;
    return { ok: true };
  }
  if (id === 'protection') {
    save.credits -= total;
    save.protection += n;
    return { ok: true };
  }
  if (id === 'heal') {
    if (save.potions.heal + n > POTION_LIMITS.heal) return { ok: false, reason: '携带上限 9 瓶' };
    save.credits -= total;
    save.potions.heal += n;
    return { ok: true };
  }
  if (id === 'overclock') {
    if (save.potions.overclock + n > POTION_LIMITS.overclock) return { ok: false, reason: '携带上限 5 支' };
    save.credits -= total;
    save.potions.overclock += n;
    return { ok: true };
  }
  return { ok: false, reason: '商品不可用' };
}

/* ------------------------------------------------------------------ */
/* 进度 / 掉落                                                         */
/* ------------------------------------------------------------------ */

export function recordClear(save: SaveData, dungeon: DungeonId, tier: number, timeMs: number): boolean {
  save.records.clears += 1;
  save.records.bossKills += 1;
  let unlocked = false;
  if (dungeon === 'd1') {
    save.progress.d1Clears += 1;
    if (save.records.d1BestMs === 0 || timeMs < save.records.d1BestMs) save.records.d1BestMs = timeMs;
  } else {
    save.progress.riftClears += 1;
    const key = `rift_${tier}`;
    if (!save.records.bestTimes[key] || timeMs < save.records.bestTimes[key]) save.records.bestTimes[key] = timeMs;
    if (tier > save.progress.highestTierCleared) save.progress.highestTierCleared = tier;
    save.progress.highestTierCleared = Math.max(save.progress.highestTierCleared, tier);
    if (tier >= save.progress.maxTierUnlocked && tier < 10) {
      save.progress.maxTierUnlocked = tier + 1;
      unlocked = true;
    }
  }
  return unlocked;
}

export function ticketsForBoss(dungeon: DungeonId, tier: number): number {
  if (dungeon === 'd1') return Math.random() < 0.32 ? 2 : 1;
  return tier >= 9 ? 1 : 0;
}

export function bossLootRolls(dungeon: DungeonId, tier: number): number {
  if (dungeon === 'd1') return Math.random() < 0.45 ? 2 : 1;
  return 2 + (tier >= 7 ? 1 : 0) + (Math.random() < 0.3 ? 1 : 0);
}

export function mobLootChance(dungeon: DungeonId, source: LootSource): number {
  if (source === 'boss') return 1;
  if (dungeon === 'd1') return source === 'elite' ? 0.75 : 0.09;
  return source === 'elite' ? 0.9 : 0.14;
}

export function mobCoreDrop(dungeon: DungeonId, source: LootSource, tier: number): number {
  if (source === 'boss') return dungeon === 'd1' ? randInt(3, 6) : randInt(5, 10) + Math.floor(tier / 2);
  if (source === 'elite') return randInt(1, 3) + (dungeon === 'rift' ? 1 : 0);
  return Math.random() < (dungeon === 'd1' ? 0.28 : 0.38) ? 1 : 0;
}

export function runCredits(dungeon: DungeonId, tier: number, source: LootSource): number {
  if (dungeon === 'd1') {
    if (source === 'boss') return randInt(150, 230);
    if (source === 'elite') return randInt(36, 62);
    return randInt(8, 16);
  }
  const scale = 1 + (tier - 1) * 0.55;
  if (source === 'boss') return Math.round(randInt(700, 1000) * scale);
  if (source === 'elite') return Math.round(randInt(110, 180) * scale);
  return Math.round(randInt(26, 48) * scale);
}

export function runExp(dungeon: DungeonId, tier: number, source: LootSource): number {
  if (dungeon === 'd1') {
    if (source === 'boss') return randInt(150, 210);
    if (source === 'elite') return randInt(38, 58);
    return randInt(10, 18);
  }
  const base = source === 'boss' ? 1600 : source === 'elite' ? 240 : 60;
  return Math.round(base * riftTier(tier).expMult * rand(0.9, 1.1));
}

/* ------------------------------------------------------------------ */
/* 显示                                                                */
/* ------------------------------------------------------------------ */

export function formatStat(key: StatKey, value: number): string {
  if (STAT_PERCENT[key]) {
    const pct = value * 100;
    const fixed = pct >= 10 ? pct.toFixed(1) : pct.toFixed(1);
    return `+${fixed}%`;
  }
  return `+${Math.round(value)}`;
}

export function statLabel(key: StatKey): string {
  return STAT_LABEL[key];
}

export function slotName(slot: SlotId): string {
  return SLOTS.find((s) => s.id === slot)?.name ?? slot;
}

export function dungeonName(dungeon: DungeonId, tier?: number): string {
  if (dungeon === 'd1') return DUNGEONS.d1.name;
  return `${DUNGEONS.rift.name} · T${tier ?? 1}`;
}

export function qualityColor(quality: QualityId): string {
  return QUALITIES[quality].color;
}

export function maxTierUnlocked(save: SaveData): number {
  return save.progress.maxTierUnlocked;
}

export function riftTiers(): typeof RIFT_TIERS {
  return RIFT_TIERS;
}

/* ------------------------------------------------------------------ */
/* 存档导出 / 导入（换文件、换设备、结构升级时的保底手段）              */
/* ------------------------------------------------------------------ */

const EXPORT_PREFIX = 'NEONWEIYANG2.';

function toBase64(text: string): string {
  if (typeof btoa === 'function') {
    const bytes = new TextEncoder().encode(text);
    let binary = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
    }
    return btoa(binary);
  }
  return (globalThis as { Buffer?: { from(s: string, enc: string): { toString(enc: string): string } } }).Buffer!.from(text, 'utf8').toString('base64');
}

function fromBase64(b64: string): string {
  if (typeof atob === 'function') {
    const binary = atob(b64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }
  return (globalThis as { Buffer?: { from(s: string, enc: string): { toString(enc: string): string } } }).Buffer!.from(b64, 'base64').toString('utf8');
}

/** 把存档编码成可复制的文本（换行已去掉，方便粘贴到聊天窗口）。 */
export function exportSaveText(save: SaveData): string {
  const json = JSON.stringify(save);
  const checksum = json.length.toString(36) + '-' + save.classId;
  return EXPORT_PREFIX + toBase64(checksum + '|' + json);
}

export interface ImportResult {
  ok: boolean;
  save: SaveData | null;
  reason?: 'format' | 'checksum' | 'future' | 'corrupt';
}

/** 解析导出的存档文本。会做长度校验、版本迁移与字段清洗。 */
export function importSaveText(text: string): ImportResult {
  const trimmed = text.trim().replace(/\s+/g, '');
  if (!trimmed.startsWith(EXPORT_PREFIX)) return { ok: false, save: null, reason: 'format' };
  try {
    const decoded = fromBase64(trimmed.slice(EXPORT_PREFIX.length));
    const sep = decoded.indexOf('|');
    if (sep < 0) return { ok: false, save: null, reason: 'format' };
    const checksum = decoded.slice(0, sep);
    const json = decoded.slice(sep + 1);
    const expect = json.length.toString(36) + '-' + (checksum.split('-')[1] ?? '');
    if (checksum !== expect) return { ok: false, save: null, reason: 'checksum' };
    const parsed = sanitizeSave(JSON.parse(json));
    if (!parsed.save) {
      return { ok: false, save: null, reason: parsed.reason === 'future' ? 'future' : 'corrupt' };
    }
    return { ok: true, save: parsed.save };
  } catch {
    return { ok: false, save: null, reason: 'format' };
  }
}
