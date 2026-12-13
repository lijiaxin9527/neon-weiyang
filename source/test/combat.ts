import assert from 'node:assert/strict';
import { Battle } from '../src/game/battle';
import { newSave, totalStats } from '../src/game/state';
import { allSkills } from '../src/game/data';

const sfx = { play: () => {}, setMode: () => {}, unlock: () => {} } as never;
const save = newSave('blade');
save.level = 10;
const b = new Battle({ onEnemyKilled: () => {}, onBossSpawn: () => {}, onVictory: () => {}, onDefeat: () => {}, onPlayerHit: () => {}, onSkill: () => {}, onWave: () => {} }, sfx);
b.start({ dungeon: 'd1', tier: 1, playerStats: totalStats(save), classId: 'blade', playerLevel: 10, ilvl: 15, enemyHpMult: 1, enemyAtkMult: 0.8, expMult: 1, lootMult: 1 }, { damageNumbers: false });
for (let i = 0; i < 180; i++) b.update(1 / 60);
assert.equal(allSkills('blade').length, 7);
assert.equal(b.playerSkills.length, 7);
assert.equal(b.playerSkills[6].id, 'head_throw');

// three-stage combo cycles 1,2,3,1...
const seen: number[] = [];
for (let i = 0; i < 7; i++) {
  b.player.basicCd = 0;
  b.basicAttack();
  seen.push(b.player.combo);
  b.update(1 / 60);
}
assert.deepEqual(seen, [1, 2, 3, 1, 2, 3, 1], JSON.stringify(seen));

// head throw locks, damages, reattaches
b.player.basicCd = 0;
const target = b.enemies.find((e) => !e.dead)!;
const hpBefore = target.hp;
const res = b.useSkill(6);
assert.equal(res.ok, true, res.reason);
assert.ok(b.head, 'head active');
assert.equal(b.useSkill(0).ok, false, 'other skills blocked while headless');
let frames = 0;
while (b.head && frames < 600) { b.update(1 / 60); frames++; }
assert.equal(b.head, null);
assert.ok(target.hp < hpBefore, 'head damaged target');
assert.ok(b.cooldowns.get('head_throw')! > 0, 'skill on cooldown');

// basic combo damage rises
const dummy = b.enemies.find((e) => !e.dead)!;
const dmg: number[] = [];
for (let stage = 0; stage < 3; stage++) {
  b.player.basicCd = 0;
  const hp = dummy.hp;
  b.basicAttack();
  dmg.push(hp - dummy.hp);
  b.update(1 / 60);
}
console.log('combo damage', dmg, 'head reattach frames', frames);
console.log('combat tests passed');
