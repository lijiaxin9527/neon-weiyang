// 核心类型。存档一经发布只加字段，不改旧字段含义。

export type ClassId = 'cryo' | 'blade' | 'aegis';
export type QualityId = 'white' | 'blue' | 'purple' | 'epic' | 'mythic' | 'immortal';
export type SlotId = 'weapon' | 'head' | 'chest' | 'hands' | 'feet' | 'accessory';
export type DungeonId = 'd1' | 'rift';
export type MainStat = 'str' | 'int';

export type StatKey =
  | 'atk'
  | 'hp'
  | 'str'
  | 'int'
  | 'aspd'
  | 'castSpd'
  | 'pdef'
  | 'mdef'
  | 'crit'
  | 'critDmg'
  | 'moveSpd'
  | 'hpPct'
  | 'dmgPct';

/** 装备上的基础词条。百分比使用小数。 */
export type ItemStats = Partial<Record<StatKey, number>>;

export interface Item {
  uid: string;
  slot: SlotId;
  quality: QualityId;
  /** 装备等级（物品等级）1..45 */
  ilvl: number;
  /** 强化等级 1..10 */
  enhance: number;
  /** 品质词缀，用于生成随机装备名 */
  prefix: string;
  stats: ItemStats;
  createdAt: number;
}

export type EquippedMap = Record<SlotId, Item | null>;

export interface PlayerStats {
  maxHp: number;
  atk: number;
  str: number;
  int: number;
  aspd: number;
  castSpd: number;
  pdef: number;
  mdef: number;
  crit: number;
  critDmg: number;
  moveSpd: number;
  hpPct: number;
  dmgPct: number;
}

export interface SkillDef {
  id: string;
  name: string;
  glyph: string;
  /** 解锁等级 */
  unlock: number;
  cooldown: number;
  /** 基础伤害倍率（0 表示辅助技能） */
  mult: number;
  radius: number;
  range: number;
  color: string;
  brief: string;
  desc: string;
  tags: string[];
}

export interface ClassDef {
  id: ClassId;
  name: string;
  title: string;
  role: '控制' | '输出' | '辅助';
  roleEn: string;
  main: MainStat;
  difficulty: 1 | 2 | 3;
  color: string;
  accent: string;
  desc: string;
  quote: string;
  weapon: string;
  base: PlayerStats;
  skills: SkillDef[];
}

export interface EnemyDef {
  id: string;
  name: string;
  kind: 'melee' | 'ranged' | 'charger' | 'elite' | 'boss';
  hp: number;
  atk: number;
  def: number;
  speed: number;
  radius: number;
  exp: number;
  credits: number;
  color: string;
  accent: string;
  scale: number;
  boss?: boolean;
  elite?: boolean;
  ranged?: boolean;
}

export interface RiftTier {
  tier: number;
  name: string;
  ilvl: number;
  hpMult: number;
  atkMult: number;
  expMult: number;
  lootMult: number;
  color: string;
  mod: string;
}

export interface DungeonDef {
  id: DungeonId;
  name: string;
  code: string;
  subtitle: string;
  desc: string;
  level: string;
  ticketCost: number;
  qualities: QualityId[];
  boss: string;
  rewards: string[];
}

export interface RunConfig {
  dungeon: DungeonId;
  tier: number;
  playerStats: PlayerStats;
  classId: ClassId;
  playerLevel: number;
  ilvl: number;
  enemyHpMult: number;
  enemyAtkMult: number;
  expMult: number;
  lootMult: number;
  /** 身上有 +10 装备时，战斗中显示专属光环。 */
  specialAura?: boolean;
}

export type LootSource = 'mob' | 'elite' | 'boss';

export interface RunSummary {
  victory: boolean;
  timeMs: number;
  kills: number;
  items: Item[];
  credits: number;
  cores: number;
  exp: number;
  tickets: number;
  levelsGained: number;
  dungeon: DungeonId;
  tier: number;
  revivesUsed: number;
}

export interface SaveRecords {
  runs: number;
  clears: number;
  bossKills: number;
  kills: number;
  playTimeMs: number;
  d1BestMs: number;
  bestTimes: Record<string, number>;
}

export interface SaveProgress {
  d1Clears: number;
  riftClears: number;
  maxTierUnlocked: number;
  highestTierCleared: number;
}

export interface Settings {
  sfx: boolean;
  music: boolean;
  damageNumbers: boolean;
  autoSalvage: boolean;
  touchControls: boolean;
}

export interface Potions {
  heal: number;
  overclock: number;
}

export interface SaveData {
  /** 存档结构版本，用于迁移 */
  version: number;
  /** 写入该存档时的游戏版本，用于提示与调试 */
  gameVersion: string;
  classId: ClassId;
  level: number;
  exp: number;
  credits: number;
  cores: number;
  tickets: number;
  reviveCoins: number;
  protection: number;
  potions: Potions;
  equipped: EquippedMap;
  bag: Item[];
  progress: SaveProgress;
  records: SaveRecords;
  settings: Settings;
  createdAt: number;
  updatedAt: number;
}
