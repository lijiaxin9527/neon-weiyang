import assert from 'node:assert/strict';
import {
  addExp,
  addLoot,
  buyShopItem,
  doEnhance,
  equipItem,
  itemDisplayName,
  itemStats,
  newSave,
  rollItem,
  salvageBelowPurple,
  totalStats,
} from '../src/game/state';
import { BAG_SIZE, MAX_LEVEL, RIFT_TIERS } from '../src/game/data';
import type { QualityId } from '../src/game/types';

let passed = 0;
function check(name: string, fn: () => void) {
  fn();
  passed++;
  console.log('ok', name);
}

check('新角色初始武器提供攻击力', () => {
  const save = newSave('blade');
  const stats = totalStats(save);
  assert.equal(save.equipped.weapon?.slot, 'weapon');
  assert.ok(stats.atk > 0);
  assert.ok(save.equipped.chest);
});

check('普通副本只掉白蓝紫', () => {
  const allowed = new Set<QualityId>(['white', 'blue', 'purple']);
  for (let i = 0; i < 500; i++) {
    const item = rollItem('d1', i % 3 === 0 ? 'boss' : 'mob', 1, 10);
    assert.ok(allowed.has(item.quality), item.quality);
    assert.ok(item.ilvl >= 1 && item.ilvl <= 15);
  }
});

check('裂隙只掉史诗以上且等级对应难度', () => {
  const allowed = new Set<QualityId>(['epic', 'mythic', 'immortal']);
  for (let tier = 1; tier <= 10; tier++) {
    const expected = RIFT_TIERS[tier - 1].ilvl;
    for (let i = 0; i < 40; i++) {
      const item = rollItem('rift', i % 5 === 0 ? 'boss' : i % 3 === 0 ? 'elite' : 'mob', tier, 45);
      assert.ok(allowed.has(item.quality), item.quality);
      assert.equal(item.ilvl, expected);
    }
  }
});

check('非武器不会出现攻击力词条', () => {
  for (let i = 0; i < 300; i++) {
    const item = rollItem('rift', 'boss', 10, 45);
    if (item.slot !== 'weapon') assert.equal(itemStats(item).atk, undefined, `${item.slot} ${JSON.stringify(itemStats(item))}`);
  }
});

check('装备名不会出现重复词缀', () => {
  for (let i = 0; i < 300; i++) {
    const item = rollItem('rift', 'boss', 10, 45);
    const name = itemDisplayName(item);
    assert.ok(!name.includes('霓虹霓虹'));
    assert.ok(!name.includes('紫电紫电'));
    assert.ok(!name.includes('神铸神铸'));
  }
});

check('+7 失败不会损坏装备', () => {
  const save = newSave('cryo');
  const w = save.equipped.weapon!;
  w.enhance = 7;
  save.cores = 999;
  save.credits = 99999;
  const r = doEnhance(save, w.uid, false, false, false);
  assert.equal(r.destroyed, false);
  assert.ok(save.equipped.weapon);
});

check('+8 失败会损坏装备，保护栓可抵消', () => {
  const save = newSave('cryo');
  const w = save.equipped.weapon!;
  w.enhance = 8;
  save.cores = 999;
  save.credits = 99999;
  const r = doEnhance(save, w.uid, false, false, false);
  assert.equal(r.destroyed, true);
  assert.equal(save.equipped.weapon, null);

  const save2 = newSave('cryo');
  const w2 = save2.equipped.weapon!;
  w2.enhance = 8;
  save2.cores = 999;
  save2.credits = 99999;
  save2.protection = 1;
  const r2 = doEnhance(save2, w2.uid, false, false, true);
  assert.equal(r2.destroyed, false);
  assert.equal(r2.protectionUsed, true);
  assert.ok(save2.equipped.weapon);
  assert.equal(save2.protection, 0);
});

check('+10 解锁专属词条', () => {
  const save = newSave('aegis');
  const w = save.equipped.weapon!;
  w.enhance = 10;
  const s = itemStats(w);
  assert.ok((s.dmgPct ?? 0) > 0, JSON.stringify(s));
});

check('装备替换会把旧装备放回背包', () => {
  const save = newSave('blade');
  const old = save.equipped.weapon!;
  const item = rollItem('d1', 'boss', 1, 1, 'purple');
  item.slot = 'weapon';
  item.stats = { ...item.stats, atk: 30 };
  save.bag.push(item);
  equipItem(save, item.uid);
  assert.equal(save.equipped.weapon?.uid, item.uid);
  assert.ok(save.bag.some((i) => i.uid === old.uid));
});

check('等级上限 45', () => {
  const save = newSave('cryo');
  addExp(save, 999999999);
  assert.equal(save.level, MAX_LEVEL);
});

check('商店购买与携带上限', () => {
  const save = newSave('aegis');
  save.credits = 9999;
  assert.equal(buyShopItem(save, 'revive', 2).ok, true);
  assert.equal(save.reviveCoins, 3);
  assert.equal(buyShopItem(save, 'heal', 9).ok, false); // 初始 2 + 9 超上限
  assert.equal(buyShopItem(save, 'heal', 7).ok, true);
  assert.equal(save.potions.heal, 9);
});

check('背包满时自动折价分解', () => {
  const save = newSave('blade');
  save.bag = [];
  for (let i = 0; i < BAG_SIZE; i++) {
    const item = rollItem('d1', 'mob', 1, 1, 'white');
    save.bag.push(item);
  }
  const credits = save.credits;
  const extra = rollItem('d1', 'mob', 1, 1, 'white');
  const res = addLoot(save, extra);
  assert.equal(res.kind, 'overflow');
  assert.ok(save.credits > credits);
  assert.equal(save.bag.length, BAG_SIZE);
});

check('一键分解白蓝保留紫以上', () => {
  const save = newSave('cryo');
  save.bag = [
    rollItem('d1', 'boss', 1, 1, 'white'),
    rollItem('d1', 'boss', 1, 1, 'blue'),
    rollItem('d1', 'boss', 1, 1, 'purple'),
  ];
  const res = salvageBelowPurple(save);
  assert.equal(res.count, 2);
  assert.equal(save.bag.length, 1);
  assert.equal(save.bag[0].quality, 'purple');
});

console.log(`\n${passed} 项状态测试通过`);
