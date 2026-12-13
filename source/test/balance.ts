import { Battle } from '../src/game/battle';
import { newSave, totalStats, rollItem, equipItem } from '../src/game/state';
import { SLOTS, riftTier } from '../src/game/data';
import type { ClassId, QualityId, RunConfig } from '../src/game/types';

const sfx = { play: () => {}, setMode: () => {}, unlock: () => {} } as never;

function makeEndgame(classId: ClassId) {
  const save = newSave(classId);
  save.level = 45;
  save.credits = 999999;
  save.cores = 9999;
  for (const slot of SLOTS) {
    const q: QualityId = slot.id === 'weapon' ? 'immortal' : 'mythic';
    let item = rollItem('rift', 'boss', 10, 45, q);
    let tries = 0;
    while (item.slot !== slot.id && tries++ < 200) item = rollItem('rift', 'boss', 10, 45, q);
    item.enhance = 10;
    const old = save.equipped[slot.id];
    save.equipped[slot.id] = item;
    if (old) save.bag.push(old);
  }
  return save;
}

function sim(classId: ClassId, tier: number, god: boolean) {
  const save = makeEndgame(classId);
  const stats = totalStats(save);
  const t = riftTier(tier);
  const cfg: RunConfig = {
    dungeon: 'rift', tier, playerStats: stats, classId, playerLevel: 45,
    ilvl: t.ilvl, enemyHpMult: t.hpMult, enemyAtkMult: t.atkMult, expMult: t.expMult, lootMult: t.lootMult,
  };
  let kills = 0;
  const b = new Battle({
    onEnemyKilled: () => { kills++; },
    onBossSpawn: () => console.log('  BOSS at', b.runTime.toFixed(1)),
    onVictory: (ms, k) => console.log('  VICTORY', (ms / 1000).toFixed(1), 'kills', k),
    onDefeat: (ms, k) => console.log('  DEFEAT', (ms / 1000).toFixed(1), 'kills', k),
    onPlayerHit: () => {},
    onSkill: () => {},
    onWave: (w, total) => console.log('  wave', w, '/', total, b.runTime.toFixed(1)),
  }, sfx);
  b.start(cfg, { damageNumbers: false });
  const dt = 1 / 60;
  for (let i = 0; i < 300 * 60; i++) {
    if (b.phase === 'ended' || b.phase === 'defeat') break;
    if (god) b.player.hp = b.player.maxHp;
    const target = b.autoAim;
    if (target) {
      const dx = target.x - b.player.x;
      const dy = target.y - b.player.y;
      b.setMove(Math.abs(dx) > 90 ? Math.sign(dx) : 0, Math.abs(dy) > 45 ? Math.sign(dy) : 0);
      b.setAim(target.x, target.y);
      b.basicAttack();
      for (let s = 0; s < 6; s++) if (b.skillState(s).cd <= 0.01) b.useSkill(s);
    }
    b.update(dt);
    if (i % 1800 === 0) console.log('  t', (i * dt).toFixed(0), b.phase, 'hp', Math.round(b.player.hp), 'enemies', b.enemies.filter(e => !e.dead).length, 'kills', kills);
  }
  console.log(classId, 'T' + tier, 'god', god, '->', b.phase, b.runTime.toFixed(1), 'kills', kills, 'hp', Math.round(b.player.hp), 'power', Math.round(stats.atk), stats.maxHp);
}

for (const cls of ['cryo', 'blade', 'aegis'] as ClassId[]) {
  console.log('===', cls, 'T1');
  sim(cls, 1, false);
  console.log('===', cls, 'T10 god');
  sim(cls, 10, true);
}
