import {
  BASIC_ATTACK_MULT,
  CLASSES,
  allSkills,
  DODGE_COOLDOWN,
  DODGE_DISTANCE,
  ENEMIES,
  RUN_HEAL,
  SLOTS,
} from './data';
import type {
  ClassId,
  DungeonId,
  EnemyDef,
  Item,
  LootSource,
  PlayerStats,
  RunConfig,
  SkillDef,
} from './types';
import type { Sfx } from './audio';
import { mainStatBonus } from './state';

export const ARENA_W = 1180;
export const ARENA_D = 470;

export type BattlePhase = 'intro' | 'wave' | 'boss-intro' | 'boss' | 'victory' | 'defeat' | 'ended';

export interface PlayerActor {
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  shield: number;
  shieldT: number;
  invuln: number;
  hitFlash: number;
  attackAnim: number;
  castAnim: number;
  facing: number;
  moving: boolean;
  movingT: number;
  basicCd: number;
  dodgeCd: number;
  combo: number;
  shieldSkillT: number;
  spinT: number;
  spinTick: number;
  hasteT: number;
  damageBuffT: number;
  damageBuffPct: number;
  enraged: boolean;
}

export interface EnemyActor {
  uid: number;
  def: EnemyDef;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  atk: number;
  radius: number;
  speed: number;
  attackCd: number;
  windup: number;
  hitFlash: number;
  freezeT: number;
  slowT: number;
  slowPct: number;
  burnT: number;
  burnTick: number;
  burnDmg: number;
  markT: number;
  dead: boolean;
  deathT: number;
  facing: number;
  anim: number;
  spawnT: number;
  bossSkillCd: number;
  enraged: boolean;
  chargeT: number;
  chargeVX: number;
  chargeVY: number;
  chargeHit: boolean;
  summoned: boolean;
  isMinion: boolean;
}

export interface FlyingHead {
  x: number;
  y: number;
  targetUid: number;
  phase: 'out' | 'return';
  t: number;
  angle: number;
  damage: number;
  crit: boolean;
  spin: number;
}

export interface FloatText {
  x: number;
  y: number;
  text: string;
  color: string;
  size: number;
  t: number;
  life: number;
  vy: number;
  crit: boolean;
}

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  t: number;
  life: number;
  gravity: number;
  square: boolean;
}

export interface Ring {
  x: number;
  y: number;
  r0: number;
  r1: number;
  t: number;
  life: number;
  color: string;
  width: number;
  fill?: boolean;
}

export interface Slash {
  x: number;
  y: number;
  angle: number;
  radius: number;
  t: number;
  life: number;
  color: string;
  width: number;
}

export interface BeamFx {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  t: number;
  life: number;
  color: string;
  width: number;
}

export interface Projectile {
  uid: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  damage: number;
  crit: boolean;
  hostile: boolean;
  color: string;
  life: number;
  t: number;
  kind: 'ice' | 'fire' | 'pulse' | 'orb' | 'shard';
  pierce: number;
  hits: Set<number>;
  aoeRadius: number;
  mark: boolean;
  trail: boolean;
}

export interface Zone {
  uid: number;
  x: number;
  y: number;
  radius: number;
  t: number;
  duration: number;
  tick: number;
  interval: number;
  color: string;
  kind: 'storm' | 'magma' | 'aura' | 'holy';
  mult: number;
  follow: boolean;
}

export interface Hazard {
  x: number;
  y: number;
  x2: number;
  y2: number;
  radius: number;
  t: number;
  delay: number;
  damage: number;
  color: string;
  kind: 'circle' | 'line';
  hit: boolean;
}

export interface Drone {
  x: number;
  y: number;
  angle: number;
  t: number;
  life: number;
  fireCd: number;
  color: string;
}

export interface LootDrop {
  uid: number;
  item: Item;
  x: number;
  y: number;
  t: number;
  vy: number;
  picked: boolean;
  phase: number;
}

export interface Banner {
  title: string;
  sub: string;
  t: number;
  life: number;
  color: string;
  boss?: boolean;
}

export interface BattleHooks {
  onEnemyKilled: (def: EnemyDef, source: LootSource, x: number, y: number) => void;
  onBossSpawn: (name: string, tier: number) => void;
  onVictory: (timeMs: number, kills: number) => void;
  onDefeat: (timeMs: number, kills: number) => void;
  onPlayerHit: (dmg: number) => void;
  onSkill: (skill: SkillDef) => void;
  onWave: (wave: number, total: number) => void;
}

interface DamageOpts {
  crit?: boolean;
  forceCrit?: boolean;
  source?: 'basic' | 'skill' | 'dot' | 'drone';
  silent?: boolean;
  noHitstop?: boolean;
}

const WAVE_D1: string[][] = [
  ['scav', 'scav', 'drone'],
  ['scav', 'drone', 'scav', 'drone'],
  ['scav', 'drone', 'brute'],
];

const WAVE_RIFT: string[][] = [
  ['crawler', 'crawler', 'gazer'],
  ['crawler', 'gazer', 'crawler', 'gazer'],
  ['crawler', 'crawler', 'guard', 'gazer'],
];

function dist(ax: number, ay: number, bx: number, by: number): number {
  const dx = ax - bx;
  const dy = (ay - by) * 1.15;
  return Math.hypot(dx, dy);
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function angleTo(ax: number, ay: number, bx: number, by: number): number {
  return Math.atan2((by - ay) * 1.1, bx - ax);
}

export class Battle {
  phase: BattlePhase = 'ended';
  cfg: RunConfig | null = null;
  classId: ClassId = 'blade';
  stats: PlayerStats | null = null;
  player: PlayerActor = {
    x: 300,
    y: 300,
    hp: 1,
    maxHp: 1,
    shield: 0,
    shieldT: 0,
    invuln: 0,
    hitFlash: 0,
    attackAnim: 0,
    castAnim: 0,
    facing: 1,
    moving: false,
    movingT: 0,
    basicCd: 0,
    dodgeCd: 0,
    combo: 0,
    shieldSkillT: 0,
    spinT: 0,
    spinTick: 0,
    hasteT: 0,
    damageBuffT: 0,
    damageBuffPct: 0,
    enraged: false,
  };
  enemies: EnemyActor[] = [];
  projectiles: Projectile[] = [];
  particles: Particle[] = [];
  rings: Ring[] = [];
  slashes: Slash[] = [];
  beams: BeamFx[] = [];
  zones: Zone[] = [];
  hazards: Hazard[] = [];
  drones: Drone[] = [];
  head: FlyingHead | null = null;
  lootDrops: LootDrop[] = [];
  texts: FloatText[] = [];
  banner: Banner | null = null;
  runTime = 0;
  kills = 0;
  waveIndex = -1;
  totalWaves = 3;
  boss: EnemyActor | null = null;
  cooldowns = new Map<string, number>();
  paused = false;
  pausedReason = '';
  shake = 0;
  flash = 0;
  flashColor = '#ffffff';
  hitStop = 0;
  victoryT = 0;
  victoryTimeMs = 0;
  bossIntroT = 0;
  introT = 0;
  interWaveT = 0;
  dodgeFlash = 0;
  damageNumbers = true;
  private aimX = 500;
  private aimY = 300;
  private moveX = 0;
  private moveY = 0;
  private spawnQueue: string[] = [];
  private spawnTimer = 0;
  private uidSeq = 1;
  private hooks: BattleHooks;
  private sfx: Sfx;
  private victoryFired = false;
  private defeatFired = false;
  private resumePhase: BattlePhase = 'wave';
  private readonly waveDefs: Record<DungeonId, string[][]> = { d1: WAVE_D1, rift: WAVE_RIFT };

  constructor(hooks: BattleHooks, sfx: Sfx) {
    this.hooks = hooks;
    this.sfx = sfx;
  }

  get isFighting(): boolean {
    return this.phase === 'wave' || this.phase === 'boss' || this.phase === 'boss-intro';
  }

  get bossActor(): EnemyActor | null {
    return this.boss;
  }

  get aim(): { x: number; y: number } {
    return { x: this.aimX, y: this.aimY };
  }

  get playerClass() {
    return CLASSES[this.classId];
  }

  get playerSkills(): SkillDef[] {
    return allSkills(this.classId);
  }

  start(cfg: RunConfig, options?: { damageNumbers?: boolean }): void {
    this.cfg = cfg;
    this.classId = cfg.classId;
    this.stats = cfg.playerStats;
    this.damageNumbers = options?.damageNumbers !== false;
    this.phase = 'intro';
    this.runTime = 0;
    this.kills = 0;
    this.waveIndex = -1;
    this.totalWaves = this.waveDefs[cfg.dungeon].length;
    this.enemies = [];
    this.projectiles = [];
    this.particles = [];
    this.rings = [];
    this.slashes = [];
    this.beams = [];
    this.zones = [];
    this.hazards = [];
    this.drones = [];
    this.head = null;
    this.lootDrops = [];
    this.texts = [];
    this.cooldowns.clear();
    this.paused = false;
    this.pausedReason = '';
    this.shake = 0;
    this.flash = 0;
    this.hitStop = 0;
    this.victoryT = 0;
    this.victoryTimeMs = 0;
    this.bossIntroT = 0;
    this.introT = 1.4;
    this.interWaveT = 0;
    this.boss = null;
    this.victoryFired = false;
    this.defeatFired = false;
    this.spawnQueue = [];
    this.spawnTimer = 0;
    this.player = {
      x: 280,
      y: 310,
      hp: cfg.playerStats.maxHp,
      maxHp: cfg.playerStats.maxHp,
      shield: 0,
      shieldT: 0,
      invuln: 1.2,
      hitFlash: 0,
      attackAnim: 0,
      castAnim: 0,
      facing: 1,
      moving: false,
      movingT: 0,
      basicCd: 0,
      dodgeCd: 0,
      combo: 0,
      shieldSkillT: 0,
      spinT: 0,
      spinTick: 0,
      hasteT: 0,
      damageBuffT: 0,
      damageBuffPct: 0,
      enraged: false,
    };
    this.aimX = this.player.x + 220;
    this.aimY = this.player.y;
    this.banner = {
      title: cfg.dungeon === 'd1' ? '霓虹废巷' : `未央裂隙 · T${cfg.tier}`,
      sub: cfg.dungeon === 'd1' ? '清道夫正在收今晚的保护费。' : '数据神殿的门在你身后合拢。',
      t: 0,
      life: 3,
      color: cfg.dungeon === 'd1' ? '#69e6ff' : '#ff6bd6',
    };
    this.sfx.setMode(cfg.dungeon === 'rift' ? 'battle' : 'battle');
  }

  setAim(x: number, y: number): void {
    this.aimX = clamp(x, 0, ARENA_W);
    this.aimY = clamp(y, 40, ARENA_D - 20);
  }

  setMove(x: number, y: number): void {
    const len = Math.hypot(x, y);
    if (len > 0.001) {
      this.moveX = x / len;
      this.moveY = y / len;
    } else {
      this.moveX = 0;
      this.moveY = 0;
    }
  }

  get moveVector(): { x: number; y: number } {
    return { x: this.moveX, y: this.moveY };
  }

  setPaused(paused: boolean, reason = ''): void {
    this.paused = paused;
    this.pausedReason = reason;
  }

  /* ------------------------------ 更新 ------------------------------ */

  update(rawDt: number): void {
    if (this.phase === 'ended' || this.paused) return;
    let dt = Math.min(rawDt, 0.05);
    this.updateFx(dt);
    if (this.phase === 'defeat') return;

    if (this.hitStop > 0) {
      this.hitStop = Math.max(0, this.hitStop - rawDt);
      return;
    }

    if (this.phase === 'victory') {
      this.victoryT -= dt;
      this.runTime += dt * 0.3;
      if (this.victoryT <= 0 && !this.victoryFired) {
        this.victoryFired = true;
        this.phase = 'ended';
        this.hooks.onVictory(this.victoryTimeMs || Math.round(this.runTime * 1000), this.kills);
      }
      return;
    }

    this.runTime += dt;
    this.shake *= Math.pow(0.0015, dt);
    this.flash = Math.max(0, this.flash - dt * 2.8);
    this.player.hitFlash = Math.max(0, this.player.hitFlash - dt);
    this.player.attackAnim = Math.max(0, this.player.attackAnim - dt);
    this.player.castAnim = Math.max(0, this.player.castAnim - dt);
    this.player.invuln = Math.max(0, this.player.invuln - dt);
    this.player.basicCd = Math.max(0, this.player.basicCd - dt);
    this.player.dodgeCd = Math.max(0, this.player.dodgeCd - dt);
    this.player.shieldT = Math.max(0, this.player.shieldT - dt);
    this.player.shieldSkillT = Math.max(0, this.player.shieldSkillT - dt);
    this.player.hasteT = Math.max(0, this.player.hasteT - dt);
    this.player.damageBuffT = Math.max(0, this.player.damageBuffT - dt);
    this.player.movingT += dt;
    if (this.player.shieldT <= 0) this.player.shield = 0;
    for (const [k, v] of this.cooldowns) {
      if (v > 0) this.cooldowns.set(k, Math.max(0, v - dt));
    }

    if (this.phase === 'intro') {
      this.introT -= dt;
      this.updatePlayer(dt);
      if (this.introT <= 0) this.beginWave(0);
      return;
    }

    if (this.phase === 'boss-intro') {
      this.bossIntroT -= dt;
      if (this.bossIntroT <= 0) {
        this.phase = 'boss';
        this.banner = null;
      }
      this.updatePlayer(dt);
      this.updateEnemies(dt, true);
      return;
    }

    if (this.phase === 'wave' && this.waveIndex < 0) {
      this.beginWave(0);
    }

    this.updateSpawn(dt);
    this.updatePlayer(dt);
    this.updateHead(dt);
    this.updateEnemies(dt, false);
    this.updateProjectiles(dt);
    this.updateZones(dt);
    this.updateHazards(dt);
    this.updateDrones(dt);
    this.updateLoot(dt);

    if (
      this.phase === 'wave' &&
      this.waveIndex >= 0 &&
      this.spawnQueue.length === 0 &&
      this.interWaveT <= 0 &&
      !this.enemies.some((e) => !e.dead)
    ) {
      const heal = Math.round(this.player.maxHp * RUN_HEAL);
      this.player.hp = Math.min(this.player.maxHp, this.player.hp + heal);
      this.texts.push({ x: this.player.x, y: this.player.y - 100, text: `+${heal}`, color: '#7dffb0', size: 20, t: 0, life: 0.9, vy: -34, crit: false });
      if (this.waveIndex + 1 < this.totalWaves) {
        this.interWaveT = 1.5;
        this.banner = { title: '区域清理', sub: '生命回复 8% · 下一波正在靠近', t: 0, life: 1.6, color: '#7dffb0' };
      } else {
        this.beginBoss();
      }
    }

    if (this.interWaveT > 0) {
      this.interWaveT -= dt;
      if (this.interWaveT <= 0) {
        if (this.waveIndex + 1 < this.totalWaves) this.beginWave(this.waveIndex + 1);
        else this.beginBoss();
      }
    }
  }

  private updateFx(dt: number): void {
    this.player.moving = Math.abs(this.moveX) + Math.abs(this.moveY) > 0.01;
    for (const t of this.texts) {
      t.t += dt;
      t.y += t.vy * dt;
      t.vy *= 0.965;
    }
    this.texts = this.texts.filter((t) => t.t < t.life);
    for (const p of this.particles) {
      p.t += dt;
      p.vy += p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 0.985;
    }
    this.particles = this.particles.filter((p) => p.t < p.life);
    for (const r of this.rings) r.t += dt;
    this.rings = this.rings.filter((r) => r.t < r.life);
    for (const s of this.slashes) s.t += dt;
    this.slashes = this.slashes.filter((s) => s.t < s.life);
    for (const b of this.beams) b.t += dt;
    this.beams = this.beams.filter((b) => b.t < b.life);
    if (this.banner) {
      this.banner.t += dt;
      if (this.banner.t > this.banner.life) this.banner = null;
    }
    if (this.particles.length > 520) this.particles.splice(0, this.particles.length - 520);
    if (this.texts.length > 80) this.texts.splice(0, this.texts.length - 80);
    this.dodgeFlash = Math.max(0, this.dodgeFlash - dt);
  }

  private beginWave(index: number): void {
    if (this.phase === 'ended' || this.cfg === null) return;
    this.waveIndex = index;
    this.phase = 'wave';
    this.bossIntroT = 0;
    const base = this.waveDefs[this.cfg.dungeon][index] ?? [];
    const queue = [...base];
    if (this.cfg.dungeon === 'rift') {
      const extra = Math.min(3, Math.floor(this.cfg.tier / 3));
      for (let i = 0; i < extra; i++) queue.push(i % 2 === 0 ? 'crawler' : 'gazer');
      if (this.cfg.tier >= 8 && index === 2) queue.push('guard');
    }
    this.spawnQueue = queue;
    this.spawnTimer = 0.25;
    this.banner = {
      title: `第 ${index + 1} / ${this.totalWaves} 波`,
      sub: this.cfg.dungeon === 'd1' ? '废巷深处传来义体过载的嗡鸣。' : '裂隙正在复制你的恐惧。',
      t: 0,
      life: 2.4,
      color: '#67e9ff',
    };
    this.hooks.onWave(index + 1, this.totalWaves);
  }

  private beginBoss(): void {
    if (this.cfg === null) return;
    this.phase = 'boss-intro';
    this.bossIntroT = 2.4;
    this.spawnBoss();
    this.sfx.play('boss');
  }

  private spawnBoss(): void {
    if (!this.cfg) return;
    const id = this.cfg.dungeon === 'd1' ? 'jaw' : 'warden';
    const def = ENEMIES[id];
    const hpMult = this.cfg.enemyHpMult * (this.cfg.dungeon === 'rift' ? 1 + this.cfg.tier * 0.035 : 1);
    const boss = this.makeEnemy(def, 900, 280, hpMult, this.cfg.enemyAtkMult);
    boss.attackCd = 1.3;
    boss.bossSkillCd = 2.2;
    this.enemies.push(boss);
    this.boss = boss;
    this.banner = {
      title: def.name,
      sub:
        this.cfg.dungeon === 'd1'
          ? '“这条街的规矩，是铁颚定的。”'
          : '“你不该看见未央之心的。”',
      t: 0,
      life: 3.4,
      color: def.color,
      boss: true,
    };
    this.shake = 12;
    this.flash = 0.35;
    this.flashColor = def.color;
    this.rings.push({ x: boss.x, y: boss.y, r0: 10, r1: 260, t: 0, life: 0.8, color: def.color, width: 4 });
    this.hooks.onBossSpawn(def.name, this.cfg.tier);
    this.sfx.setMode('boss');
  }

  private makeEnemy(def: EnemyDef, x: number, y: number, hpMult: number, atkMult: number): EnemyActor {
    return {
      uid: this.uidSeq++,
      def,
      x,
      y,
      hp: Math.round(def.hp * hpMult),
      maxHp: Math.round(def.hp * hpMult),
      atk: def.atk * atkMult,
      radius: def.radius,
      speed: def.speed,
      attackCd: 0.6 + Math.random() * 0.7,
      windup: 0,
      hitFlash: 0,
      freezeT: 0,
      slowT: 0,
      slowPct: 0,
      burnT: 0,
      burnTick: 0,
      burnDmg: 0,
      markT: 0,
      dead: false,
      deathT: 0,
      facing: -1,
      anim: Math.random() * 8,
      spawnT: 0.5,
      bossSkillCd: 0,
      enraged: false,
      chargeT: 0,
      chargeVX: 0,
      chargeVY: 0,
      chargeHit: false,
      summoned: false,
      isMinion: false,
    };
  }

  private updateSpawn(dt: number): void {
    if (this.spawnQueue.length === 0 || this.cfg === null) return;
    this.spawnTimer -= dt;
    if (this.spawnTimer > 0) return;
    const id = this.spawnQueue.shift();
    if (!id) return;
    this.spawnTimer = 0.3;
    const def = ENEMIES[id];
    if (!def) return;
    const lane = Math.floor(Math.random() * 5);
    const x = 930 + Math.random() * 160;
    const y = 90 + lane * 78 + Math.random() * 24;
    const e = this.makeEnemy(def, x, y, this.cfg.enemyHpMult, this.cfg.enemyAtkMult);
    this.enemies.push(e);
    this.rings.push({ x, y, r0: 2, r1: 54, t: 0, life: 0.5, color: def.color, width: 3 });
    this.burst(x, y - 20, 10, def.color, 2);
  }

  /* ------------------------------ 玩家 ------------------------------ */

  private updatePlayer(dt: number): void {
    const p = this.player;
    const st = this.stats;
    if (!st || p.hp <= 0) return;
    const canMove = this.phase === 'wave' || this.phase === 'boss';
    if (canMove) {
      const haste = p.hasteT > 0 ? 1.2 : 1;
      const speed = st.moveSpd * haste;
      p.x = clamp(p.x + this.moveX * speed * dt, 46, ARENA_W - 46);
      p.y = clamp(p.y + this.moveY * speed * 0.72 * dt, 54, ARENA_D - 26);
      if (Math.abs(this.aimX - p.x) > 4) p.facing = this.aimX >= p.x ? 1 : -1;
      p.movingT += dt;
      if (p.moving && Math.random() < dt * 26) {
        this.particles.push({
          x: p.x - p.facing * (10 + Math.random() * 18),
          y: p.y - 4,
          vx: -p.facing * (20 + Math.random() * 30),
          vy: -8 - Math.random() * 18,
          size: 1.5 + Math.random() * 2,
          color: this.playerClass.color,
          t: 0,
          life: 0.35 + Math.random() * 0.25,
          gravity: -8,
          square: false,
        });
      }
    }
    if (p.spinT > 0) {
      p.spinT -= dt;
      p.spinTick -= dt;
      if (p.spinTick <= 0) {
        p.spinTick = 0.3;
        this.damageArea(p.x, p.y, 164, 0.52, { source: 'skill' });
        this.slashes.push({
          x: p.x,
          y: p.y,
          angle: Math.random() * Math.PI * 2,
          radius: 150,
          t: 0,
          life: 0.22,
          color: '#ffca6b',
          width: 7,
        });
        this.burst(p.x, p.y - 18, 8, '#ffb45e', 2);
      }
    }
    if (p.hasteT > 0 && Math.random() < dt * 8) {
      this.particles.push({
        x: p.x + (Math.random() - 0.5) * 40,
        y: p.y - Math.random() * 40,
        vx: 0,
        vy: -18,
        size: 2,
        color: '#a9ffff',
        t: 0,
        life: 0.4,
        gravity: 0,
        square: false,
      });
    }
  }

  private updateHead(dt: number): void {
    const h = this.head;
    if (!h) return;
    const p = this.player;
    h.t += dt;
    h.spin += dt * 16;
    if (h.phase === 'out') {
      const target = this.enemies.find((e) => e.uid === h.targetUid && !e.dead);
      if (!target) {
        h.phase = 'return';
        return;
      }
      const a = angleTo(h.x, h.y, target.x, target.y);
      const speed = 1020;
      h.x += Math.cos(a) * speed * dt;
      h.y += Math.sin(a) * speed * dt * 0.8;
      h.angle = a;
      if (dist(h.x, h.y, target.x, target.y) <= target.radius + 34) {
        this.applyEnemyDamage(target, h.damage, h.crit, 'skill');
        for (const o of this.enemies) {
          if (o.dead || o.uid === target.uid) continue;
          if (dist(h.x, h.y, o.x, o.y) <= 120 + o.radius) {
            this.applyEnemyDamage(o, h.damage * 0.55, false, 'skill');
          }
        }
        if (!target.def.boss) target.freezeT = Math.max(target.freezeT, 1.2);
        else this.slow(target, 0.35, 1.8);
        this.rings.push({ x: h.x, y: h.y, r0: 8, r1: 130, t: 0, life: 0.45, color: '#ffcf6b', width: 5 });
        this.burst(h.x, h.y - 60, 34, '#ffcf6b', 3.5);
        this.flash = Math.max(this.flash, 0.22);
        this.flashColor = '#ffe09a';
        this.shake = Math.max(this.shake, 10);
        this.sfx.play('headHit');
        h.phase = 'return';
      }
    } else {
      const a = angleTo(h.x, h.y, p.x, p.y);
      const speed = 1160;
      h.x += Math.cos(a) * speed * dt;
      h.y += Math.sin(a) * speed * dt * 0.8;
      h.angle = a;
      if (dist(h.x, h.y, p.x, p.y) <= 38) {
        this.head = null;
        const heal = Math.round(p.maxHp * 0.08);
        p.hp = Math.min(p.maxHp, p.hp + heal);
        p.damageBuffT = Math.max(p.damageBuffT, 3);
        p.damageBuffPct = Math.max(p.damageBuffPct, 0.15);
        this.damageArea(p.x, p.y, 190, 0.9, { source: 'skill' });
        this.rings.push({ x: p.x, y: p.y, r0: 10, r1: 210, t: 0, life: 0.6, color: '#ffcf6b', width: 6 });
        this.flash = Math.max(this.flash, 0.18);
        this.flashColor = '#ffe9b3';
        this.shake = Math.max(this.shake, 7);
        this.texts.push({ x: p.x, y: p.y - 115, text: `头颅归位 +${heal}`, color: '#ffe09a', size: 20, t: 0, life: 1, vy: -30, crit: false });
        this.sfx.play('heal');
      }
    }
  }

  basicAttack(): boolean {
    if (!this.isFighting || this.paused || this.phase === 'boss-intro' || this.cfg === null) return false;
    const p = this.player;
    const st = this.stats;
    if (!st || p.basicCd > 0) return false;
    if (this.head) return false;
    const haste = p.hasteT > 0 ? 1.2 : 1;
    p.basicCd = (this.classId === 'blade' ? 0.56 : 0.62) / (st.aspd * haste);
    p.combo = (p.combo % 3) + 1;
    const stage = p.combo - 1;
    p.attackAnim = stage === 2 ? 0.34 : 0.24;
    const aim = this.aimPoint(620);
    p.facing = aim.x >= p.x ? 1 : -1;
    const angle = angleTo(p.x, p.y, aim.x, aim.y);
    const classMult = BASIC_ATTACK_MULT[this.classId];
    const comboMult = [0.9, 1.05, 1.32][stage];
    const crit = Math.random() < st.crit;
    const critMult = crit ? st.critDmg : 1;
    const dmg = this.hitDamage(st.atk * classMult * comboMult * critMult, 'basic');

    if (this.classId === 'blade') {
      const range = [158, 176, 208][stage];
      const half = [1.2, 1.15, Math.PI][stage];
      if (stage === 0) {
        this.slashes.push({ x: p.x, y: p.y, angle, radius: range, t: 0, life: 0.22, color: crit ? '#ffe28a' : '#ff9b6b', width: 9 });
      } else if (stage === 1) {
        this.slashes.push({ x: p.x, y: p.y, angle: angle - 0.22, radius: range, t: 0, life: 0.26, color: crit ? '#ffe28a' : '#ffb066', width: 8 });
        this.slashes.push({ x: p.x, y: p.y, angle: angle + 0.18, radius: range - 10, t: 0, life: 0.22, color: '#fff0c8', width: 4 });
      } else {
        this.slashes.push({ x: p.x, y: p.y, angle, radius: range, t: 0, life: 0.34, color: '#ffd36b', width: 16 });
        this.rings.push({ x: p.x, y: p.y, r0: 18, r1: range, t: 0, life: 0.35, color: '#ffcf6b', width: 4 });
        this.shake = Math.max(this.shake, 7);
        this.hitStop = Math.max(this.hitStop, 0.018);
      }
      this.critBurst(aim.x, aim.y, crit);
      this.sfx.play(stage === 2 ? 'hitHeavy' : crit ? 'crit' : 'slash');
      for (const e of this.enemies) {
        if (e.dead || dist(p.x, p.y, e.x, e.y) > range + e.radius) continue;
        const a = angleTo(p.x, p.y, e.x, e.y);
        let diff = Math.abs(a - angle);
        while (diff > Math.PI) diff = Math.abs(diff - Math.PI * 2);
        if (diff <= half) this.applyEnemyDamage(e, dmg, crit, 'basic');
      }
    } else {
      const color = this.classId === 'cryo' ? '#8feeff' : '#ffe58a';
      const kind: 'ice' | 'pulse' = this.classId === 'cryo' ? 'ice' : 'pulse';
      const speed = this.classId === 'cryo' ? 720 : 860;
      if (stage === 0) {
        this.spawnProjectile({
          x: p.x + p.facing * 26,
          y: p.y,
          angle,
          speed,
          damage: dmg,
          crit,
          color,
          kind,
          life: 0.8,
          pierce: this.classId === 'aegis' ? 1 : 0,
          radius: 14,
        });
        this.sfx.play(this.classId === 'cryo' ? 'ice' : 'laser');
      } else if (stage === 1) {
        for (const offset of [-0.15, 0, 0.15]) {
          this.spawnProjectile({
            x: p.x + p.facing * 26,
            y: p.y,
            angle: angle + offset,
            speed: speed + 40,
            damage: dmg * 0.6,
            crit,
            color,
            kind,
            life: 0.85,
            pierce: this.classId === 'aegis' ? 1 : 0,
            radius: 11,
          });
        }
        this.sfx.play(this.classId === 'cryo' ? 'ice' : 'laser');
      } else if (this.classId === 'cryo') {
        this.spawnProjectile({
          x: p.x + p.facing * 28,
          y: p.y,
          angle,
          speed: 540,
          damage: dmg * 1.28,
          crit,
          color: '#d8fbff',
          kind: 'ice',
          life: 1.15,
          pierce: 0,
          radius: 23,
          aoeRadius: 104,
        });
        this.rings.push({ x: p.x, y: p.y, r0: 12, r1: 90, t: 0, life: 0.35, color: '#9beeff', width: 3 });
        this.shake = Math.max(this.shake, 4);
        this.sfx.play('ice');
      } else {
        this.spawnProjectile({
          x: p.x + p.facing * 28,
          y: p.y,
          angle,
          speed: 760,
          damage: dmg * 1.28,
          crit,
          color: '#fff2a3',
          kind: 'pulse',
          life: 1,
          pierce: 4,
          radius: 23,
        });
        this.beams.push({ x1: p.x, y1: p.y - 44, x2: p.x + Math.cos(angle) * 260, y2: p.y - 44 + Math.sin(angle) * 260, t: 0, life: 0.13, color: '#fff2a3', width: 8 });
        this.shake = Math.max(this.shake, 4);
        this.sfx.play('laser');
      }
    }
    return true;
  }

  useSkill(index: number, targetX?: number, targetY?: number): { ok: boolean; reason?: string } {
    if (!this.isFighting || this.paused || this.phase === 'boss-intro' || this.cfg === null) {
      return { ok: false, reason: '当前无法施放' };
    }
    const def = this.playerSkills[index];
    if (!def) return { ok: false, reason: '技能不存在' };
    if (this.head) return { ok: false, reason: '头颅离体，无法施放' };
    if (this.cfg.playerLevel < def.unlock) return { ok: false, reason: `Lv.${def.unlock} 解锁` };
    if (def.id === 'head_throw' && !this.autoAim) return { ok: false, reason: '没有可锁定的目标' };
    const cd = this.cooldowns.get(def.id) ?? 0;
    if (cd > 0) return { ok: false, reason: '冷却中' };
    const st = this.stats;
    if (!st) return { ok: false, reason: '数据异常' };
    const p = this.player;
    if (p.hp <= 0) return { ok: false };
    if (targetX !== undefined && targetY !== undefined) this.setAim(targetX, targetY);

    const castSpeed = st.castSpd;
    const cdMult = 1 / (1 + (castSpeed - 1) * 0.45);
    const cooldown = Math.max(0.6, def.cooldown * cdMult);
    this.cooldowns.set(def.id, cooldown);
    p.castAnim = 0.32;
    p.facing = this.aimX >= p.x ? 1 : -1;
    this.hooks.onSkill(def);
    this.implementSkill(def, st);
    return { ok: true };
  }

  private implementSkill(def: SkillDef, st: PlayerStats): void {
    const p = this.player;
    const aim = this.aimPoint(def.range > 0 ? def.range : 3000);
    const atk = st.atk;
    const skillDmg = (mult: number, opts: DamageOpts = {}) => this.hitDamage(atk * mult, opts.source ?? 'skill', opts.crit ?? false);

    switch (def.id) {
      case 'head_throw': {
        const target = this.enemies
          .filter((e) => !e.dead)
          .sort((a, b) => dist(p.x, p.y, a.x, a.y) - dist(p.x, p.y, b.x, b.y))[0] ?? null;
        if (!target) break;
        const crit = Math.random() < st.crit;
        this.head = {
          x: p.x,
          y: p.y,
          targetUid: target.uid,
          phase: 'out',
          t: 0,
          angle: angleTo(p.x, p.y, target.x, target.y),
          damage: this.hitDamage(st.atk * def.mult, 'skill', crit),
          crit,
          spin: 0,
        };
        p.invuln = Math.max(p.invuln, 0.35);
        this.rings.push({ x: p.x, y: p.y, r0: 8, r1: 88, t: 0, life: 0.45, color: '#ffcf6b', width: 4 });
        this.burst(p.x, p.y - 96, 18, '#ffcf6b', 2.5);
        this.texts.push({ x: target.x, y: target.y - 120, text: '锁定', color: '#ffe09a', size: 24, t: 0, life: 1.1, vy: -24, crit: true });
        this.sfx.play('headThrow');
        this.shake = Math.max(this.shake, 5);
        break;
      }
      case 'frost_whirl': {
        this.damageArea(p.x, p.y, def.radius, def.mult, { source: 'skill' });
        this.slowArea(p.x, p.y, def.radius + 40, 0.35, 3);
        this.rings.push({ x: p.x, y: p.y, r0: 20, r1: def.radius + 40, t: 0, life: 0.55, color: def.color, width: 4 });
        this.slashes.push({ x: p.x, y: p.y, angle: Math.random() * 6.28, radius: 145, t: 0, life: 0.35, color: def.color, width: 10 });
        this.burst(p.x, p.y - 20, 26, def.color, 3);
        this.sfx.play('ice');
        this.shake = Math.max(this.shake, 4);
        break;
      }
      case 'ice_field': {
        this.rings.push({ x: aim.x, y: aim.y, r0: 10, r1: def.radius, t: 0, life: 0.65, color: def.color, width: 4 });
        this.damageArea(aim.x, aim.y, def.radius, def.mult, { source: 'skill' });
        this.freezeArea(aim.x, aim.y, def.radius, 1.4);
        this.burst(aim.x, aim.y - 10, 30, '#9beeff', 3);
        this.sfx.play('ice');
        this.shake = Math.max(this.shake, 5);
        break;
      }
      case 'cold_shield': {
        this.addShield(0.24, 6);
        p.shieldSkillT = 6;
        this.slowArea(p.x, p.y, 180, 0.3, 4);
        this.rings.push({ x: p.x, y: p.y, r0: 20, r1: 180, t: 0, life: 0.75, color: '#b9f7ff', width: 3, fill: true });
        this.texts.push({ x: p.x, y: p.y - 110, text: '寒潮护盾', color: '#b9f7ff', size: 21, t: 0, life: 1.2, vy: -34, crit: false });
        this.sfx.play('shield');
        break;
      }
      case 'frost_dash': {
        const tx = p.x + Math.cos(angleTo(p.x, p.y, aim.x, aim.y)) * Math.min(def.range, dist(p.x, p.y, aim.x, aim.y));
        const ty = p.y + Math.sin(angleTo(p.x, p.y, aim.x, aim.y)) * Math.min(def.range, dist(p.x, p.y, aim.x, aim.y)) / 1.1;
        const nx = clamp(tx, 50, ARENA_W - 50);
        const ny = clamp(ty, 60, ARENA_D - 30);
        for (let i = 0; i < 8; i++) {
          this.particles.push({
            x: p.x + (nx - p.x) * (i / 8),
            y: p.y + (ny - p.y) * (i / 8) - 28,
            vx: (Math.random() - 0.5) * 40,
            vy: -20,
            size: 4,
            color: '#83efff',
            t: 0,
            life: 0.35,
            gravity: 0,
            square: true,
          });
        }
        p.x = nx;
        p.y = ny;
        p.invuln = Math.max(p.invuln, 0.25);
        this.dodgeFlash = 0.3;
        this.damageArea(p.x, p.y, 130, def.mult, { source: 'skill' });
        this.freezeArea(p.x, p.y, 130, 1);
        this.rings.push({ x: p.x, y: p.y, r0: 10, r1: 140, t: 0, life: 0.4, color: '#7feaff', width: 5 });
        this.sfx.play('dash');
        break;
      }
      case 'frost_storm': {
        this.zones.push({
          uid: this.uidSeq++,
          x: p.x,
          y: p.y,
          radius: def.radius,
          t: 0,
          duration: 3,
          tick: 0,
          interval: 0.5,
          color: '#9ceeff',
          kind: 'storm',
          mult: 0.5,
          follow: true,
        });
        this.sfx.play('ice');
        break;
      }
      case 'absolute_zero': {
        this.flash = 0.65;
        this.flashColor = '#d9fdff';
        this.shake = 16;
        this.damageArea(p.x, p.y, 3000, def.mult, { source: 'skill' });
        this.freezeArea(p.x, p.y, 3000, 2.5);
        this.addShield(0.35, 8);
        this.rings.push({ x: p.x, y: p.y, r0: 30, r1: 780, t: 0, life: 1.2, color: '#d9fdff', width: 8 });
        this.rings.push({ x: p.x, y: p.y, r0: 10, r1: 620, t: 0, life: 0.9, color: '#6ee8ff', width: 14 });
        for (let i = 0; i < 90; i++) {
          const a = Math.random() * Math.PI * 2;
          const d = 40 + Math.random() * 700;
          this.particles.push({
            x: p.x + Math.cos(a) * d,
            y: p.y + Math.sin(a) * d * 0.7,
            vx: Math.cos(a) * -60,
            vy: -60 - Math.random() * 120,
            size: 2 + Math.random() * 5,
            color: Math.random() < 0.5 ? '#d9fdff' : '#80eaff',
            t: 0,
            life: 0.8 + Math.random() * 0.8,
            gravity: 90,
            square: Math.random() < 0.6,
          });
        }
        this.sfx.play('immortal');
        break;
      }
      case 'flame_slash': {
        const angle = angleTo(p.x, p.y, aim.x, aim.y);
        this.damageCone(p.x, p.y, angle, def.radius + 60, 1.1, def.mult, { source: 'skill' });
        this.slashes.push({ x: p.x, y: p.y, angle, radius: 175, t: 0, life: 0.3, color: '#ff9a55', width: 14 });
        this.slashes.push({ x: p.x, y: p.y, angle: angle + 0.18, radius: 155, t: 0, life: 0.24, color: '#ffe08a', width: 5 });
        for (const e of this.enemies) {
          if (!e.dead && dist(p.x, p.y, e.x, e.y) < def.radius + 50) this.burn(e, 0.3, 3);
        }
        this.burst(aim.x, aim.y - 10, 20, '#ff8a3d', 3);
        this.sfx.play('fire');
        this.shake = Math.max(this.shake, 5);
        break;
      }
      case 'blast_shot': {
        this.spawnProjectile({
          x: p.x + p.facing * 30,
          y: p.y,
          angle: angleTo(p.x, p.y, aim.x, aim.y),
          speed: 720,
          damage: skillDmg(def.mult),
          crit: Math.random() < st.crit,
          color: '#ff7a3d',
          kind: 'fire',
          life: 0.9,
          pierce: 0,
          radius: 18,
          aoeRadius: def.radius,
        });
        this.sfx.play('fire');
        break;
      }
      case 'blade_storm': {
        p.spinT = 2.4;
        p.spinTick = 0;
        p.hasteT = Math.max(p.hasteT, 2.6);
        this.texts.push({ x: p.x, y: p.y - 100, text: '剑刃风暴', color: '#ffd36b', size: 22, t: 0, life: 1, vy: -30, crit: false });
        this.sfx.play('slash');
        break;
      }
      case 'shadow_step': {
        const target =
          this.enemies
            .filter((e) => !e.dead)
            .sort((a, b) => dist(p.x, p.y, a.x, a.y) - dist(p.x, p.y, b.x, b.y))[0] ?? null;
        const nx = target ? target.x - 42 : aim.x;
        const ny = target ? target.y : aim.y;
        p.x = clamp(nx, 50, ARENA_W - 50);
        p.y = clamp(ny, 60, ARENA_D - 30);
        p.invuln = Math.max(p.invuln, 0.35);
        p.facing = target ? (target.x >= p.x ? 1 : -1) : p.facing;
        this.slashes.push({ x: p.x, y: p.y, angle: target ? angleTo(p.x, p.y, target.x, target.y) : 0, radius: 130, t: 0, life: 0.25, color: '#ff5a78', width: 16 });
        if (target) this.applyEnemyDamage(target, skillDmg(def.mult, { crit: true }), true, 'skill');
        this.damageArea(p.x, p.y, 110, 1.2, { source: 'skill' });
        this.burst(p.x, p.y - 30, 24, '#ff5470', 3);
        this.sfx.play('dash');
        break;
      }
      case 'magma_zone': {
        this.zones.push({
          uid: this.uidSeq++,
          x: aim.x,
          y: aim.y,
          radius: def.radius,
          t: 0,
          duration: 3.5,
          tick: 0,
          interval: 0.5,
          color: '#ff6330',
          kind: 'magma',
          mult: 0.49,
          follow: false,
        });
        this.sfx.play('fire');
        this.shake = Math.max(this.shake, 6);
        break;
      }
      case 'sky_ruin': {
        this.flash = 0.75;
        this.flashColor = '#ffcf6b';
        this.shake = 18;
        this.damageArea(p.x, p.y, 3000, def.mult, { source: 'skill' });
        p.damageBuffT = 8;
        p.damageBuffPct = 0.15;
        for (let i = 0; i < 28; i++) {
          const x = 60 + Math.random() * (ARENA_W - 120);
          const y = 60 + Math.random() * (ARENA_D - 80);
          this.slashes.push({ x, y, angle: 1.57 + (Math.random() - 0.5) * 0.4, radius: 40 + Math.random() * 65, t: 0, life: 0.35 + Math.random() * 0.5, color: i % 3 === 0 ? '#fff6c0' : '#ffad4d', width: 5 });
        }
        this.sfx.play('explosion');
        this.sfx.play('mythic');
        break;
      }
      case 'pulse_shot': {
        const angle = angleTo(p.x, p.y, aim.x, aim.y);
        this.spawnProjectile({
          x: p.x + p.facing * 28,
          y: p.y,
          angle,
          speed: 1180,
          damage: skillDmg(def.mult),
          crit: Math.random() < st.crit,
          color: '#ffe884',
          kind: 'pulse',
          life: 0.6,
          pierce: 4,
          radius: 16,
        });
        this.beams.push({ x1: p.x, y1: p.y - 44, x2: p.x + Math.cos(angle) * 250, y2: p.y - 44 + Math.sin(angle) * 250, t: 0, life: 0.14, color: '#fff3a0', width: 7 });
        this.sfx.play('laser');
        break;
      }
      case 'repair_field': {
        this.healPlayer(0.28);
        this.addShield(0.2, 6);
        this.rings.push({ x: p.x, y: p.y, r0: 20, r1: def.radius, t: 0, life: 0.7, color: '#72ffd8', width: 5, fill: true });
        this.sfx.play('heal');
        break;
      }
      case 'drone': {
        this.spawnDrone();
        this.sfx.play('shield');
        break;
      }
      case 'time_field': {
        for (const e of this.enemies) {
          if (!e.dead) this.slow(e, 0.55, 4);
        }
        p.hasteT = Math.max(p.hasteT, 4);
        p.shieldT = Math.max(p.shieldT, 0);
        this.rings.push({ x: p.x, y: p.y, r0: 40, r1: 330, t: 0, life: 1, color: '#b6f7ff', width: 3 });
        this.sfx.play('shield');
        this.texts.push({ x: p.x, y: p.y - 115, text: '时滞展开', color: '#a7f7ff', size: 20, t: 0, life: 1.2, vy: -30, crit: false });
        break;
      }
      case 'holy_bomb': {
        const angle = angleTo(p.x, p.y, aim.x, aim.y);
        this.spawnProjectile({
          x: p.x + p.facing * 25,
          y: p.y,
          angle,
          speed: 640,
          damage: skillDmg(def.mult),
          crit: Math.random() < st.crit,
          color: '#fff7b0',
          kind: 'orb',
          life: 0.9,
          pierce: 0,
          radius: 20,
          aoeRadius: def.radius,
          mark: true,
        });
        this.sfx.play('cast');
        break;
      }
      case 'sky_protocol': {
        this.healPlayer(0.5);
        this.addShield(0.55, 10);
        p.damageBuffT = 10;
        p.damageBuffPct = 0.3;
        for (let i = 0; i < 3; i++) this.spawnDrone(i * 2.1);
        this.rings.push({ x: p.x, y: p.y, r0: 30, r1: 480, t: 0, life: 1.1, color: '#fffbe0', width: 7 });
        this.flash = 0.45;
        this.flashColor = '#fffbe0';
        this.sfx.play('victory');
        this.texts.push({ x: p.x, y: p.y - 120, text: '天穹协议', color: '#fffbe0', size: 26, t: 0, life: 1.5, vy: -28, crit: false });
        break;
      }
      default:
        break;
    }
  }

  /* ------------------------------ 伤害 ------------------------------ */

  private hitDamage(raw: number, source: 'basic' | 'skill' | 'dot' | 'drone', forcedCrit = false): number {
    const st = this.stats;
    if (!st) return raw;
    const crit = forcedCrit || Math.random() < st.crit;
    const p = this.player;
    const buff = p.damageBuffT > 0 ? 1 + p.damageBuffPct : 1;
    const main = mainStatBonus(st, this.classId);
    const dmgPct = 1 + st.dmgPct + (p.spinT > 0 ? 0 : 0);
    const variance = 0.92 + Math.random() * 0.16;
    const critMult = crit ? st.critDmg : 1;
    return Math.max(1, raw * main * buff * dmgPct * variance * critMult);
  }

  private damageArea(cx: number, cy: number, radius: number, mult: number, opts: DamageOpts = {}): number {
    let count = 0;
    for (const e of this.enemies) {
      if (e.dead) continue;
      if (dist(cx, cy, e.x, e.y) <= radius + e.radius) {
        const crit = opts.forceCrit || Math.random() < (this.stats?.crit ?? 0.05);
        const dmg = this.hitDamage((this.stats?.atk ?? 1) * mult, opts.source ?? 'skill', crit);
        this.applyEnemyDamage(e, dmg, crit, opts.source ?? 'skill');
        count += 1;
      }
    }
    return count;
  }

  private damageCone(cx: number, cy: number, angle: number, range: number, halfAngle: number, mult: number, opts: DamageOpts): number {
    let count = 0;
    for (const e of this.enemies) {
      if (e.dead) continue;
      if (dist(cx, cy, e.x, e.y) > range + e.radius) continue;
      const a = angleTo(cx, cy, e.x, e.y);
      let diff = Math.abs(a - angle);
      while (diff > Math.PI) diff = Math.abs(diff - Math.PI * 2);
      if (diff > halfAngle) continue;
      const crit = Math.random() < (this.stats?.crit ?? 0.05);
      this.applyEnemyDamage(e, this.hitDamage((this.stats?.atk ?? 1) * mult, opts.source ?? 'skill', crit), crit, opts.source ?? 'skill');
      count += 1;
    }
    return count;
  }

  private applyEnemyDamage(e: EnemyActor, dmg: number, crit: boolean, source: 'basic' | 'skill' | 'dot' | 'drone'): void {
    if (e.dead) return;
    let final = dmg * (100 / (100 + e.def.def * 2.2));
    if (e.markT > 0) final *= 1.2;
    final = Math.max(1, Math.round(final));
    e.hp = Math.max(0, e.hp - final);
    e.hitFlash = 0.12;
    this.shake = Math.max(this.shake, crit ? 7 : 2.2);
    this.hitStop = Math.max(this.hitStop, crit ? 0.032 : 0.01);
    if (this.damageNumbers) {
      this.texts.push({
        x: e.x + (Math.random() * 30 - 15),
        y: e.y - 64 * e.def.scale,
        text: `${final}${crit ? '!' : ''}`,
        color: crit ? '#ffe16b' : source === 'dot' ? '#ff9a6b' : '#f2f8ff',
        size: crit ? (e.def.boss ? 34 : 28) : e.def.boss ? 24 : 20,
        t: 0,
        life: crit ? 0.95 : 0.72,
        vy: -62,
        crit,
      });
    }
    if (crit) {
      this.burst(e.x, e.y - 32, 10, '#ffe16b', 2.4);
      this.sfx.play('crit');
    } else if (!this.isLotOfHits()) {
      this.sfx.play('hit');
    }
    if (e.hp <= 0) this.killEnemy(e);
  }

  private isLotOfHits(): boolean {
    return false;
  }

  private critBurst(x: number, y: number, crit: boolean): void {
    if (!crit) return;
    this.burst(x, y - 50, 16, '#ffe16b', 3);
    this.flash = Math.max(this.flash, 0.12);
    this.flashColor = '#ffe6a0';
  }

  private killEnemy(e: EnemyActor): void {
    if (e.dead) return;
    e.dead = true;
    e.deathT = 0;
    this.kills += 1;
    const source: LootSource = e.def.boss ? 'boss' : e.def.elite ? 'elite' : 'mob';
    this.burst(e.x, e.y - 24 * e.def.scale, e.def.boss ? 90 : e.def.elite ? 34 : 18, e.def.color, e.def.boss ? 6 : 3);
    if (e.def.boss) {
      this.head = null;
      this.flash = 0.65;
      this.flashColor = e.def.color;
      this.shake = 18;
      this.sfx.play('bossDie');
      this.phase = 'victory';
      this.victoryT = 3.2;
      this.victoryTimeMs = Math.round(Math.max(0.1, this.runTime) * 1000);
      this.runTime = Math.max(0.1, this.runTime);
      this.banner = null;
      this.rings.push({ x: e.x, y: e.y, r0: 20, r1: 700, t: 0, life: 1.2, color: e.def.color, width: 8 });
      this.enemies = this.enemies.filter((o) => o.def.boss);
    } else {
      this.sfx.play('kill');
    }
    this.hooks.onEnemyKilled(e.def, source, e.x, e.y);
    if (e.def.boss) this.enemies = this.enemies.filter((o) => o.def.boss);
  }

  private damagePlayer(raw: number, source: 'phys' | 'magic', hostileColor = '#ff5577'): void {
    const p = this.player;
    const st = this.stats;
    if (!st || p.hp <= 0 || p.invuln > 0) return;
    const def = source === 'phys' ? st.pdef : st.mdef;
    let dmg = raw * (260 / (260 + def * 1.7));
    dmg = Math.max(1, Math.round(dmg * (0.92 + Math.random() * 0.16)));
    if (p.shield > 0) {
      const absorbed = Math.min(p.shield, dmg);
      p.shield -= absorbed;
      dmg -= absorbed;
      if (absorbed > 0) {
        this.texts.push({ x: p.x, y: p.y - 100, text: `护盾 -${Math.round(absorbed)}`, color: '#8fffe3', size: 19, t: 0, life: 0.8, vy: -40, crit: false });
        this.rings.push({ x: p.x, y: p.y, r0: 24, r1: 80, t: 0, life: 0.3, color: '#72ffd8', width: 3 });
      }
    }
    if (dmg > 0) {
      p.hp = Math.max(0, p.hp - dmg);
      p.hitFlash = 0.24;
      p.invuln = 0.18;
      this.texts.push({
        x: p.x + (Math.random() * 30 - 15),
        y: p.y - 108,
        text: `-${dmg}`,
        color: '#ff6d7f',
        size: 26,
        t: 0,
        life: 0.9,
        vy: -52,
        crit: false,
      });
      this.burst(p.x, p.y - 44, 10, hostileColor, 2.6);
      this.hooks.onPlayerHit(dmg);
      this.sfx.play('hurt');
      this.shake = Math.max(this.shake, 7);
      this.flash = Math.max(this.flash, 0.18);
      this.flashColor = '#ff2c4b';
    }
    if (p.hp <= 0) this.triggerDefeat();
  }

  private triggerDefeat(): void {
    if (this.phase === 'defeat' || this.victoryFired) return;
    this.head = null;
    this.resumePhase = this.phase === 'boss' ? 'boss' : 'wave';
    this.phase = 'defeat';
    this.paused = true;
    this.pausedReason = 'defeat';
    this.sfx.play('defeat');
    this.shake = 16;
    if (!this.defeatFired) {
      this.defeatFired = true;
      this.hooks.onDefeat(Math.round(this.runTime * 1000), this.kills);
    }
  }

  revivePlayer(): void {
    if (this.phase !== 'defeat') return;
    const p = this.player;
    p.hp = Math.round(p.maxHp * 0.6);
    p.shield = Math.round(p.maxHp * 0.2);
    p.shieldT = 4;
    p.invuln = 2.5;
    p.hitFlash = 0;
    this.phase = this.resumePhase;
    this.paused = false;
    this.pausedReason = '';
    this.defeatFired = false;
    this.flash = 0.5;
    this.flashColor = '#8fffe3';
    this.rings.push({ x: p.x, y: p.y, r0: 10, r1: 240, t: 0, life: 0.8, color: '#8fffe3', width: 6 });
    for (const e of this.enemies) {
      if (!e.dead && dist(p.x, p.y, e.x, e.y) < 230) {
        const a = angleTo(p.x, p.y, e.x, e.y);
        e.x += Math.cos(a) * 110;
        e.y += Math.sin(a) * 80;
        this.slow(e, 0.4, 2);
      }
    }
    this.sfx.play('heal');
  }

  endDefeat(): void {
    if (this.phase !== 'defeat') return;
    this.phase = 'ended';
    this.paused = false;
  }

  abandon(): void {
    this.head = null;
    this.phase = 'ended';
    this.paused = false;
    this.pausedReason = '';
    this.spawnQueue = [];
  }

  healPlayer(pct: number): void {
    const p = this.player;
    const amount = Math.round(p.maxHp * pct);
    p.hp = Math.min(p.maxHp, p.hp + amount);
    this.texts.push({ x: p.x, y: p.y - 112, text: `+${amount}`, color: '#7dffb0', size: 24, t: 0, life: 1, vy: -40, crit: false });
    this.rings.push({ x: p.x, y: p.y, r0: 20, r1: 100, t: 0, life: 0.5, color: '#7dffb0', width: 3 });
    this.sfx.play('heal');
  }

  applyOverclock(): void {
    const p = this.player;
    p.damageBuffT = 20;
    p.damageBuffPct = 0.3;
    this.flash = 0.24;
    this.flashColor = '#ffd36b';
    this.texts.push({ x: p.x, y: p.y - 120, text: '超频！伤害 +30%', color: '#ffd36b', size: 22, t: 0, life: 1.4, vy: -32, crit: false });
    this.sfx.play('levelup');
  }

  private addShield(pct: number, dur: number): void {
    const p = this.player;
    p.shield = Math.max(p.shield, Math.round(p.maxHp * pct));
    p.shieldT = Math.max(p.shieldT, dur);
    this.texts.push({ x: p.x, y: p.y - 90, text: `护盾 +${Math.round(p.maxHp * pct)}`, color: '#8fffe3', size: 19, t: 0, life: 0.9, vy: -36, crit: false });
  }

  private slowArea(cx: number, cy: number, radius: number, pct: number, dur: number): void {
    for (const e of this.enemies) if (!e.dead && dist(cx, cy, e.x, e.y) <= radius) this.slow(e, pct, dur);
  }

  private freezeArea(cx: number, cy: number, radius: number, dur: number): void {
    for (const e of this.enemies) {
      if (e.dead || e.def.boss) continue;
      if (dist(cx, cy, e.x, e.y) <= radius) {
        e.freezeT = Math.max(e.freezeT, dur);
        this.burst(e.x, e.y - 30, 8, '#b9f6ff', 2);
      }
    }
  }

  private slow(e: EnemyActor, pct: number, dur: number): void {
    e.slowT = Math.max(e.slowT, dur);
    e.slowPct = Math.max(e.slowPct, pct);
  }

  private burn(e: EnemyActor, dmgPct: number, dur: number): void {
    e.burnT = Math.max(e.burnT, dur);
    e.burnDmg = Math.max(e.burnDmg, (this.stats?.atk ?? 1) * dmgPct);
    e.burnTick = Math.min(e.burnTick, 0.35);
  }

  private mark(e: EnemyActor, dur: number): void {
    e.markT = Math.max(e.markT, dur);
  }

  tryDodge(): boolean {
    if (!this.isFighting || this.paused || this.player.dodgeCd > 0) return false;
    this.dodge();
    return true;
  }

  private dodge(): void {
    if (!this.isFighting || this.paused || this.player.dodgeCd > 0) return;
    const p = this.player;
    let dx = this.moveX;
    let dy = this.moveY;
    if (Math.abs(dx) + Math.abs(dy) < 0.01) {
      dx = p.facing;
      dy = 0;
    }
    p.x = clamp(p.x + dx * DODGE_DISTANCE, 46, ARENA_W - 46);
    p.y = clamp(p.y + dy * DODGE_DISTANCE * 0.72, 54, ARENA_D - 26);
    p.dodgeCd = DODGE_COOLDOWN;
    p.invuln = Math.max(p.invuln, 0.32);
    this.dodgeFlash = 0.24;
    for (let i = 0; i < 14; i++) {
      this.particles.push({
        x: p.x - dx * i * 7 + (Math.random() - 0.5) * 16,
        y: p.y - dy * i * 5 - 34,
        vx: -dx * 30,
        vy: -dy * 20 - 18,
        size: 2 + Math.random() * 3,
        color: this.playerClass.color,
        t: 0,
        life: 0.25 + Math.random() * 0.18,
        gravity: 0,
        square: true,
      });
    }
    this.sfx.play('dash');
  }

  /* ------------------------------ 敌人 ------------------------------ */

  private updateEnemies(dt: number, frozenIntro: boolean): void {
    const p = this.player;
    const st = this.stats;
    if (!st) return;
    for (const e of this.enemies) {
      if (e.dead) {
        e.deathT += dt;
        continue;
      }
      e.anim += dt;
      e.hitFlash = Math.max(0, e.hitFlash - dt);
      e.freezeT = Math.max(0, e.freezeT - dt);
      e.slowT = Math.max(0, e.slowT - dt);
      e.markT = Math.max(0, e.markT - dt);
      e.spawnT = Math.max(0, e.spawnT - dt);
      if (e.slowT <= 0) e.slowPct = 0;
      if (e.burnT > 0) {
        e.burnT -= dt;
        e.burnTick -= dt;
        if (e.burnTick <= 0) {
          e.burnTick = 0.45;
          const dmg = Math.round(e.burnDmg * (100 / (100 + e.def.def * 2.2)));
          e.hp = Math.max(0, e.hp - dmg);
          if (this.damageNumbers) {
            this.texts.push({ x: e.x, y: e.y - 48, text: `${dmg}`, color: '#ff9d5c', size: 17, t: 0, life: 0.6, vy: -38, crit: false });
          }
          if (e.hp <= 0) {
            this.killEnemy(e);
            continue;
          }
        }
      }
      if (frozenIntro) continue;
      if (e.freezeT > 0) continue;
      if (e.spawnT > 0) continue;
      if (p.hp <= 0) continue;
      if (e.def.boss) {
        this.updateBoss(e, dt);
        continue;
      }
      const d = dist(e.x, e.y, p.x, p.y);
      const speed = e.speed * (1 - e.slowPct);
      e.facing = p.x >= e.x ? 1 : -1;
      if (e.windup > 0) {
        e.windup -= dt;
        if (e.windup <= 0) {
          if (dist(e.x, e.y, p.x, p.y) < e.radius + 82) {
            this.damagePlayer(e.atk * (e.def.elite ? 1.15 : 1), 'phys', e.def.color);
            this.slashes.push({ x: p.x, y: p.y, angle: angleTo(e.x, e.y, p.x, p.y), radius: 66, t: 0, life: 0.18, color: e.def.color, width: 5 });
          }
        }
        continue;
      }
      if (e.def.ranged) {
        if (d < 210) {
          e.x = clamp(e.x - (p.x - e.x) * 0.02 - e.facing * speed * 0.35 * dt, 50, ARENA_W - 50);
        } else if (d > 330) {
          this.moveEnemyToward(e, p.x, p.y, speed * 0.65, dt);
        }
        e.attackCd -= dt;
        if (e.attackCd <= 0 && d < 600) {
          e.attackCd = 1.7 + Math.random() * 0.7;
          const angle = angleTo(e.x, e.y, p.x, p.y);
          this.spawnHostileProjectile(e, angle, 330 + this.cfg!.tier * 12, e.atk * 0.9);
        }
      } else {
        const reach = e.def.elite ? 74 : 54;
        if (d > reach) {
          this.moveEnemyToward(e, p.x, p.y, speed, dt);
        } else {
          e.attackCd -= dt;
          if (e.attackCd <= 0) {
            e.attackCd = (e.def.elite ? 1.5 : 1.35) + Math.random() * 0.45;
            e.windup = e.def.elite ? 0.4 : 0.28;
            e.anim = 0;
          }
        }
      }
    }
    this.separateEnemies();
    this.enemies = this.enemies.filter((e) => !e.dead || e.deathT < 1.0);
  }

  private moveEnemyToward(e: EnemyActor, tx: number, ty: number, speed: number, dt: number): void {
    const dx = tx - e.x;
    const dy = (ty - e.y) * 1.15;
    const len = Math.hypot(dx, dy) || 1;
    e.x += (dx / len) * speed * dt;
    e.y += (dy / len) * speed * 0.7 * dt;
    e.x = clamp(e.x, 40, ARENA_W - 40);
    e.y = clamp(e.y, 50, ARENA_D - 24);
  }

  private separateEnemies(): void {
    for (let i = 0; i < this.enemies.length; i++) {
      const a = this.enemies[i];
      if (a.dead) continue;
      for (let j = i + 1; j < this.enemies.length; j++) {
        const b = this.enemies[j];
        if (b.dead) continue;
        const dx = b.x - a.x;
        const dy = (b.y - a.y) * 1.1;
        const d = Math.hypot(dx, dy);
        const min = (a.radius + b.radius) * 0.72;
        if (d > 0 && d < min) {
          const push = (min - d) / d * 0.5;
          a.x -= dx * push;
          a.y -= dy * push * 0.5;
          b.x += dx * push;
          b.y += dy * push * 0.5;
        }
      }
    }
  }

  private updateBoss(e: EnemyActor, dt: number): void {
    const p = this.player;
    const d = dist(e.x, e.y, p.x, p.y);
    e.bossSkillCd -= dt * (e.enraged ? 1.3 : 1);
    e.attackCd -= dt;
    e.facing = p.x >= e.x ? 1 : -1;
    if (!e.enraged && e.hp < e.maxHp * 0.5) {
      e.enraged = true;
      this.flash = 0.4;
      this.flashColor = e.def.color;
      this.shake = 14;
      this.texts.push({ x: e.x, y: e.y - 140, text: '狂暴化', color: '#ff496b', size: 34, t: 0, life: 1.6, vy: -24, crit: true });
      this.sfx.play('boss');
    }

    if (e.chargeT > 0) {
      e.chargeT -= dt;
      e.x = clamp(e.x + e.chargeVX * dt, 40, ARENA_W - 40);
      e.y = clamp(e.y + e.chargeVY * dt * 0.7, 50, ARENA_D - 24);
      if (!e.chargeHit && dist(e.x, e.y, p.x, p.y) < e.radius + 42) {
        e.chargeHit = true;
        this.damagePlayer(e.atk * 1.5, 'phys', e.def.color);
        this.shake = 12;
      }
      if (Math.random() < 0.7) this.burst(e.x, e.y - 20, 2, e.def.accent, 1.4);
      return;
    }

    if (e.def.id === 'jaw') {
      if (d > 105) this.moveEnemyToward(e, p.x, p.y, e.speed * (e.enraged ? 1.2 : 1), dt);
      if (e.bossSkillCd <= 0) {
        e.bossSkillCd = e.enraged ? 4.2 : 6.2;
        if (Math.random() < 0.45) {
          const a = angleTo(e.x, e.y, p.x, p.y);
          e.chargeT = 0.62;
          e.chargeVX = Math.cos(a) * 760;
          e.chargeVY = Math.sin(a) * 760;
          e.chargeHit = false;
          this.rings.push({ x: e.x, y: e.y, r0: 20, r1: 100, t: 0, life: 0.4, color: '#ff6b5c', width: 4 });
          this.sfx.play('boss');
        } else {
          this.hazards.push({
            x: p.x,
            y: p.y,
            x2: 0,
            y2: 0,
            radius: 120,
            t: 0,
            delay: 0.85,
            damage: e.atk * 1.65,
            color: '#ff5b4d',
            kind: 'circle',
            hit: false,
          });
          this.sfx.play('cast');
        }
      }
      if (d < e.radius + 76 && e.attackCd <= 0) {
        e.attackCd = 1.4;
        this.damagePlayer(e.atk, 'phys', e.def.color);
        this.slashes.push({ x: p.x, y: p.y, angle: angleTo(e.x, e.y, p.x, p.y), radius: 100, t: 0, life: 0.22, color: '#ff6b5c', width: 10 });
      }
    } else {
      // Warden：远程法器 Boss
      if (d < 260) this.moveEnemyToward(e, p.x, p.y, -e.speed * 0.8, dt);
      else if (d > 420) this.moveEnemyToward(e, p.x, p.y, e.speed * 0.55, dt);
      if (e.bossSkillCd <= 0) {
        e.bossSkillCd = e.enraged ? 3.3 : 4.8;
        const roll = Math.random();
        if (roll < 0.34) {
          for (let i = -3; i <= 3; i++) {
            const a = angleTo(e.x, e.y, p.x, p.y) + i * 0.16;
            this.spawnHostileProjectile(e, a, 360, e.atk * 0.55);
          }
          this.sfx.play('cast');
        } else if (roll < 0.68) {
          this.hazards.push({
            x: e.x,
            y: e.y,
            x2: p.x,
            y2: p.y,
            radius: 36,
            t: 0,
            delay: 1.0,
            damage: e.atk * 1.4,
            color: '#ff65d0',
            kind: 'line',
            hit: false,
          });
          this.sfx.play('laser');
        } else {
          this.hazards.push({
            x: p.x,
            y: p.y,
            x2: 0,
            y2: 0,
            radius: 135,
            t: 0,
            delay: 0.9,
            damage: e.atk * 1.35,
            color: '#7dffe1',
            kind: 'circle',
            hit: false,
          });
          this.sfx.play('cast');
        }
      }
      if (!e.summoned && e.hp < e.maxHp * 0.66) {
        e.summoned = true;
        for (let i = 0; i < 2; i++) {
          const minion = this.makeEnemy(ENEMIES.gazer, e.x + (i === 0 ? -130 : 130), e.y + (i === 0 ? -80 : 80), this.cfg!.enemyHpMult, this.cfg!.enemyAtkMult);
          minion.isMinion = true;
          minion.summoned = true;
          minion.spawnT = 0.4;
          this.enemies.push(minion);
          this.rings.push({ x: minion.x, y: minion.y, r0: 4, r1: 70, t: 0, life: 0.6, color: '#ff65d0', width: 4 });
        }
        this.texts.push({ x: e.x, y: e.y - 150, text: '凝视者降临', color: '#ff65d0', size: 26, t: 0, life: 1.4, vy: -25, crit: true });
      }
    }
  }

  /* ------------------------------ 弹道 / 区域 ------------------------------ */

  private spawnProjectile(opts: {
    x: number;
    y: number;
    angle: number;
    speed: number;
    damage: number;
    crit: boolean;
    color: string;
    kind: Projectile['kind'];
    life: number;
    pierce: number;
    radius: number;
    aoeRadius?: number;
    mark?: boolean;
  }): void {
    this.projectiles.push({
      uid: this.uidSeq++,
      x: opts.x,
      y: opts.y,
      vx: Math.cos(opts.angle) * opts.speed,
      vy: Math.sin(opts.angle) * opts.speed,
      radius: opts.radius,
      damage: opts.damage,
      crit: opts.crit,
      hostile: false,
      color: opts.color,
      life: opts.life,
      t: 0,
      kind: opts.kind,
      pierce: opts.pierce,
      hits: new Set(),
      aoeRadius: opts.aoeRadius ?? 0,
      mark: opts.mark ?? false,
      trail: opts.kind !== 'pulse',
    });
  }

  private spawnHostileProjectile(e: EnemyActor, angle: number, speed: number, damage: number): void {
    this.projectiles.push({
      uid: this.uidSeq++,
      x: e.x,
      y: e.y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      radius: 15,
      damage,
      crit: false,
      hostile: true,
      color: e.def.accent,
      life: 3.2,
      t: 0,
      kind: 'orb',
      pierce: 0,
      hits: new Set(),
      aoeRadius: 0,
      mark: false,
      trail: true,
    });
  }

  private updateProjectiles(dt: number): void {
    const p = this.player;
    for (const pr of this.projectiles) {
      pr.t += dt;
      pr.life -= dt;
      pr.x += pr.vx * dt;
      pr.y += pr.vy * dt;
      if (pr.trail && Math.random() < 0.8) {
        this.particles.push({
          x: pr.x,
          y: pr.y,
          vx: -pr.vx * 0.06,
          vy: -pr.vy * 0.06,
          size: 2 + Math.random() * 2,
          color: pr.color,
          t: 0,
          life: 0.22,
          gravity: 0,
          square: false,
        });
      }
      if (pr.hostile) {
        if (dist(pr.x, pr.y, p.x, p.y) < pr.radius + 26) {
          this.damagePlayer(pr.damage, pr.kind === 'orb' ? 'magic' : 'phys', pr.color);
          this.burst(pr.x, pr.y, 12, pr.color, 2);
          pr.life = 0;
        }
      } else {
        for (const e of this.enemies) {
          if (e.dead || pr.hits.has(e.uid)) continue;
          if (dist(pr.x, pr.y, e.x, e.y) < pr.radius + e.radius) {
            pr.hits.add(e.uid);
            if (pr.aoeRadius > 0) {
              for (const o of this.enemies) {
                if (!o.dead && dist(pr.x, pr.y, o.x, o.y) <= pr.aoeRadius + o.radius) {
                  this.applyEnemyDamage(o, pr.damage, pr.crit, 'skill');
                  if (pr.mark) this.mark(o, 5);
                }
              }
              this.rings.push({ x: pr.x, y: pr.y, r0: 10, r1: pr.aoeRadius, t: 0, life: 0.4, color: pr.color, width: 5 });
              this.burst(pr.x, pr.y, 30, pr.color, 3);
              this.sfx.play('explosion');
              this.shake = Math.max(this.shake, 7);
            } else {
              this.applyEnemyDamage(e, pr.damage, pr.crit, 'basic');
              this.burst(pr.x, pr.y, pr.crit ? 16 : 8, pr.color, 2);
              this.sfx.play(pr.crit ? 'crit' : 'hit');
            }
            if (pr.pierce > 0) pr.pierce -= 1;
            else pr.life = 0;
          }
        }
      }
      if (pr.life <= 0 || pr.x < 20 || pr.x > ARENA_W - 20 || pr.y < 20 || pr.y > ARENA_D) pr.life = 0;
    }
    this.projectiles = this.projectiles.filter((pr) => pr.life > 0);
  }

  private updateZones(dt: number): void {
    for (const z of this.zones) {
      z.t += dt;
      z.tick -= dt;
      if (z.follow) {
        z.x = this.player.x;
        z.y = this.player.y;
      }
      if (z.tick <= 0) {
        z.tick = z.interval;
        this.damageArea(z.x, z.y, z.radius, z.mult, { source: 'skill' });
        if (z.kind === 'storm') this.slowArea(z.x, z.y, z.radius, 0.2, 1);
        if (z.kind === 'magma') {
          for (const e of this.enemies) if (!e.dead && dist(z.x, z.y, e.x, e.y) < z.radius) this.burn(e, 0.12, 1.5);
        }
        this.burst(z.x + (Math.random() - 0.5) * z.radius, z.y + (Math.random() - 0.5) * z.radius * 0.5, 8, z.color, 2);
      }
    }
    this.zones = this.zones.filter((z) => z.t < z.duration);
    if (this.player.shieldSkillT > 0 && Math.random() < dt * 6) {
      this.particles.push({ x: this.player.x + (Math.random() - 0.5) * 50, y: this.player.y - Math.random() * 60, vx: 0, vy: -16, size: 2, color: '#a8f6ff', t: 0, life: 0.5, gravity: 0, square: true });
    }
  }

  private updateHazards(dt: number): void {
    for (const h of this.hazards) {
      h.t += dt;
      if (!h.hit && h.t >= h.delay) {
        h.hit = true;
        const p = this.player;
        if (h.kind === 'circle') {
          this.rings.push({ x: h.x, y: h.y, r0: 10, r1: h.radius, t: 0, life: 0.45, color: h.color, width: 6 });
          this.burst(h.x, h.y, 26, h.color, 3);
          this.shake = Math.max(this.shake, 9);
          this.sfx.play('explosion');
          if (dist(h.x, h.y, p.x, p.y) < h.radius + 20) this.damagePlayer(h.damage, 'magic', h.color);
        } else {
          this.beams.push({ x1: h.x, y1: h.y - 40, x2: h.x2, y2: h.y2 - 20, t: 0, life: 0.38, color: h.color, width: 34 });
          this.shake = Math.max(this.shake, 7);
          this.sfx.play('laser');
          const d = pointSegmentDistance(p.x, p.y, h.x, h.y - 40, h.x2, h.y2 - 20);
          if (d < h.radius + 20) this.damagePlayer(h.damage, 'magic', h.color);
        }
      }
    }
    this.hazards = this.hazards.filter((h) => h.t < h.delay + 0.6);
  }

  private updateDrones(dt: number): void {
    for (const d of this.drones) {
      d.t += dt;
      d.life -= dt;
      d.fireCd -= dt;
      const target = this.enemies
        .filter((e) => !e.dead)
        .sort((a, b) => dist(d.x, d.y, a.x, a.y) - dist(d.x, d.y, b.x, b.y))[0];
      if (target) {
        const desired = Math.atan2((target.y - 40 - d.y) * 1.1, target.x - d.x);
        d.angle = desired;
        d.x += (this.player.x + Math.cos(d.angle + 1.2) * 64 - d.x) * dt * 4;
        d.y += (this.player.y + Math.sin(d.angle + 1.2) * 30 - d.y) * dt * 4;
        if (d.fireCd <= 0) {
          d.fireCd = 0.58;
          const angle = angleTo(d.x, d.y, target.x, target.y);
          this.spawnProjectile({
            x: d.x,
            y: d.y,
            angle,
            speed: 950,
            damage: this.hitDamage((this.stats?.atk ?? 1) * 0.85, 'drone'),
            crit: Math.random() < (this.stats?.crit ?? 0),
            color: '#8ffff0',
            kind: 'pulse',
            life: 0.8,
            pierce: 0,
            radius: 10,
          });
          this.sfx.play('laser');
        }
      }
    }
    this.drones = this.drones.filter((d) => d.life > 0);
  }

  private spawnDrone(offset = 0): void {
    const p = this.player;
    this.drones.push({
      x: p.x + Math.cos(offset) * 58,
      y: p.y,
      angle: offset,
      t: 0,
      life: 9,
      fireCd: 0.2,
      color: '#8ffff0',
    });
    this.rings.push({ x: p.x, y: p.y, r0: 8, r1: 80, t: 0, life: 0.4, color: '#8ffff0', width: 3 });
  }

  private updateLoot(dt: number): void {
    for (const drop of this.lootDrops) {
      if (drop.picked) continue;
      drop.t += dt;
      drop.vy += 260 * dt;
      drop.y += drop.vy * dt;
      if (drop.t > 0.55) {
        const d = dist(drop.x, drop.y, this.player.x, this.player.y);
        if (d < 42) {
          drop.picked = true;
          this.burst(this.player.x, this.player.y - 30, 10, '#ffe8a0', 2);
          this.sfx.play('pickup');
        } else {
          const speed = 280 + drop.t * 200;
          const a = angleTo(drop.x, drop.y, this.player.x, this.player.y);
          drop.x += Math.cos(a) * speed * dt;
          drop.y += Math.sin(a) * speed * dt * 0.6;
          drop.vy = 0;
        }
      }
    }
    this.lootDrops = this.lootDrops.filter((d) => !d.picked || d.t < 2.2);
  }

  spawnLootVisual(item: Item, x: number, y: number): void {
    this.lootDrops.push({
      uid: this.uidSeq++,
      item,
      x: clamp(x + (Math.random() - 0.5) * 36, 50, ARENA_W - 50),
      y: clamp(y, 60, ARENA_D - 30),
      t: 0,
      vy: -160 - Math.random() * 80,
      picked: false,
      phase: Math.random() * 6.28,
    });
  }

  /* ------------------------------ 辅助 ------------------------------ */

  private aimPoint(range: number): { x: number; y: number } {
    const p = this.player;
    let x = this.aimX;
    let y = this.aimY;
    const d = dist(p.x, p.y, x, y);
    if (d < 8) {
      x = p.x + p.facing * 100;
      y = p.y;
    } else if (d > range) {
      const a = angleTo(p.x, p.y, x, y);
      x = p.x + Math.cos(a) * range;
      y = p.y + Math.sin(a) * range * 0.87;
    }
    return { x: clamp(x, 30, ARENA_W - 30), y: clamp(y, 40, ARENA_D - 20) };
  }

  burst(x: number, y: number, count: number, color: string, spread: number): void {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const speed = 20 + Math.random() * 100;
      this.particles.push({
        x,
        y: y + (Math.random() - 0.5) * 20,
        vx: Math.cos(a) * speed * spread * 0.4,
        vy: Math.sin(a) * speed * spread * 0.35 - 30,
        size: 1 + Math.random() * 2.8,
        color,
        t: 0,
        life: 0.35 + Math.random() * 0.55,
        gravity: 140,
        square: Math.random() < 0.4,
      });
    }
  }

  skillState(index: number): { cd: number; max: number; unlocked: boolean; def: SkillDef } {
    const def = this.playerSkills[index];
    const cd = this.cooldowns.get(def.id) ?? 0;
    return {
      cd,
      max: Math.max(0.6, def.cooldown / (1 + ((this.stats?.castSpd ?? 1) - 1) * 0.45)),
      unlocked: (this.cfg?.playerLevel ?? 1) >= def.unlock,
      def,
    };
  }

  get basicCooldownRatio(): number {
    const st = this.stats;
    if (!st) return 0;
    const max = (this.classId === 'blade' ? 0.56 : 0.62) / Math.max(0.5, st.aspd);
    return clamp(this.player.basicCd / max, 0, 1);
  }

  get autoAim(): { x: number; y: number } | null {
    const e = this.enemies
      .filter((en) => !en.dead)
      .sort((a, b) => dist(this.player.x, this.player.y, a.x, a.y) - dist(this.player.x, this.player.y, b.x, b.y))[0];
    return e ? { x: e.x, y: e.y } : null;
  }
}

function pointSegmentDistance(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len2 = dx * dx + dy * dy;
  let t = len2 === 0 ? 0 : ((px - x1) * dx + (py - y1) * dy) / len2;
  t = clamp(t, 0, 1);
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}
