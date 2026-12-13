import assert from 'node:assert/strict';
import { Battle } from '../src/game/battle';
import { newSave, totalStats } from '../src/game/state';
import type { RunConfig } from '../src/game/types';

const sfx = { play: () => {}, setMode: () => {}, unlock: () => {} } as never;
const save = newSave('cryo');
save.level = 5;
const b = new Battle({ onEnemyKilled: () => {}, onBossSpawn: () => {}, onVictory: () => {}, onDefeat: () => {}, onPlayerHit: () => {}, onSkill: () => {}, onWave: () => {} }, sfx);
const cfg: RunConfig = { dungeon: 'd1', tier: 1, playerStats: totalStats(save), classId: 'cryo', playerLevel: 5, ilvl: 15, enemyHpMult: 1, enemyAtkMult: 0.8, expMult: 1, lootMult: 1 };
b.start(cfg, { damageNumbers: false });
const step = (n = 1) => { for (let i = 0; i < n; i++) b.update(1 / 60); };
step(180);
assert.ok(b.enemies.length > 0, 'enemies spawned');
const res = b.useSkill(6);
assert.equal(res.ok, true, res.reason);
assert.ok(b.head, 'head should be active');
const hpBefore = b.enemies[0].hp;
let t = 0;
while (b.head && t < 600) { step(1); t++; }
assert.equal(b.head, null, 'head should reattach');
assert.ok(b.enemies[0].hp < hpBefore || b.enemies.some(e => e.hp < e.maxHp), 'head should deal damage');
console.log('head throw ok: reattached in', (t / 60).toFixed(2), 's; combo', b.player.combo);
console.log('basic combo sequence');
for (let i = 0; i < 3; i++) { b.basicAttack(); console.log('combo ->', b.player.combo); step(40); }
