import { Battle } from '../src/game/battle';
import { newSave, totalStats, itemStats, rollItem, equipItem } from '../src/game/state';
import type { ClassId, RunConfig } from '../src/game/types';

const sfx = {
  play: () => {},
  setMode: () => {},
  unlock: () => {},
  setSfx: () => {},
  setMusic: () => {},
} as never;

function runSim(classId: ClassId, god = true, seconds = 120) {
  const save = newSave(classId);
  const stats = totalStats(save);
  const cfg: RunConfig = {
    dungeon: 'd1',
    tier: 1,
    playerStats: stats,
    classId,
    playerLevel: 1,
    ilvl: 15,
    enemyHpMult: 1,
    enemyAtkMult: 0.8,
    expMult: 1,
    lootMult: 1,
  };
  let killed = 0;
  let loot = 0;
  const b = new Battle({
    onEnemyKilled: () => { killed++; },
    onBossSpawn: () => console.log('BOSS SPAWN', b.runTime.toFixed(1)),
    onVictory: (t, k) => console.log('VICTORY', (t / 1000).toFixed(1), k),
    onDefeat: (t, k) => console.log('DEFEAT', (t / 1000).toFixed(1), k),
    onPlayerHit: () => {},
    onSkill: () => {},
    onWave: (w, t) => console.log('WAVE', w, '/', t, b.runTime.toFixed(1)),
  }, sfx);
  b.start(cfg, { damageNumbers: false });
  const dt = 1 / 60;
  for (let i = 0; i < seconds * 60; i++) {
    if (b.phase === 'ended' || b.phase === 'defeat') break;
    if (god) b.player.hp = b.player.maxHp;
    const target = b.autoAim;
    if (target) {
      const dx = target.x - b.player.x;
      const dy = target.y - b.player.y;
      b.setMove(Math.abs(dx) > 90 ? Math.sign(dx) : 0, Math.abs(dy) > 45 ? Math.sign(dy) : 0);
      b.setAim(target.x, target.y);
      b.basicAttack();
      for (let s = 0; s < 3; s++) if (b.skillState(s).cd <= 0.01) b.useSkill(s);
    } else {
      b.setMove(0, 0);
    }
    b.update(dt);
    if (i % 300 === 0) {
      console.log(
        't',
        (i * dt).toFixed(0),
        b.phase,
        'wave',
        b.waveIndex,
        'hp',
        Math.round(b.player.hp),
        'enemies',
        b.enemies.filter((e) => !e.dead).map((e) => `${e.def.id}:${Math.round(e.hp)}@${Math.round(e.x)},${Math.round(e.y)}`).join(' '),
        'proj',
        b.projectiles.length,
        'kills',
        killed,
      );
    }
  }
  console.log('END', classId, b.phase, 'time', b.runTime.toFixed(1), 'kills', killed, 'hp', Math.round(b.player.hp));
}

for (const cls of ['cryo', 'blade', 'aegis'] as ClassId[]) runSim(cls, false, 120);
