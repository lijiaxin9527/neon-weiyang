import assert from 'node:assert/strict';
import {
  SAVE_KEY,
  SAVE_VERSION,
  exportSaveText,
  importSaveText,
  loadSave,
  newSave,
  rollItem,
  saveGame,
  setSaveStorage,
  clearSave,
} from '../src/game/state';
import type { SaveStorage } from '../src/platform/types';

let passed = 0;
function check(name: string, fn: () => void) {
  fn();
  passed++;
  console.log('ok', name);
}

/** 内存存储，模拟不同版本的游戏共用同一个 localStorage */
function memStorage(): SaveStorage & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    durable: true,
    map,
    read: (k) => map.get(k) ?? null,
    write: (k, v) => void map.set(k, v),
    remove: (k) => void map.delete(k),
  };
}

check('新存档带版本号与 gameVersion', () => {
  const s = newSave('cryo');
  assert.equal(s.version, SAVE_VERSION);
  assert.ok(s.gameVersion.length > 0);
});

check('保存后能读回，且进度一致', () => {
  const storage = memStorage();
  setSaveStorage(storage);
  const s = newSave('blade');
  s.level = 17;
  s.credits = 1234;
  s.bag.push(rollItem('rift', 'boss', 10, 45, 'immortal'));
  saveGame(s);
  const loaded = loadSave();
  assert.equal(loaded.fresh, false);
  assert.equal(loaded.reason, 'ok');
  assert.equal(loaded.save!.level, 17);
  assert.equal(loaded.save!.credits, 1234);
  assert.equal(loaded.save!.bag.length, 1);
  assert.equal(loaded.save!.bag[0].quality, 'immortal');
});

check('v1 旧存档能自动迁移到当前版本', () => {
  const storage = memStorage();
  setSaveStorage(storage);
  const old = newSave('aegis') as unknown as Record<string, unknown>;
  old.version = 1;
  delete old.gameVersion;
  storage.map.set(SAVE_KEY, JSON.stringify(old));
  const loaded = loadSave();
  assert.equal(loaded.reason, 'migrated');
  assert.equal(loaded.save!.version, SAVE_VERSION);
  assert.equal(loaded.save!.gameVersion, '0.2.0');
  assert.equal(loaded.save!.classId, 'aegis');
});

check('来自更新版本的存档会被拒绝而不是静默覆盖', () => {
  const storage = memStorage();
  setSaveStorage(storage);
  const future = newSave('cryo') as unknown as Record<string, unknown>;
  future.version = SAVE_VERSION + 5;
  storage.map.set(SAVE_KEY, JSON.stringify(future));
  const loaded = loadSave();
  assert.equal(loaded.save, null);
  assert.equal(loaded.reason, 'future');
});

check('损坏的存档不会抛异常', () => {
  const storage = memStorage();
  setSaveStorage(storage);
  storage.map.set(SAVE_KEY, '{not json');
  const loaded = loadSave();
  assert.equal(loaded.save, null);
  assert.equal(loaded.reason, 'corrupt');
});

check('导出文本可以完整还原（含装备与记录）', () => {
  const s = newSave('blade');
  s.level = 30;
  s.cores = 77;
  s.bag = [rollItem('rift', 'boss', 10, 45, 'mythic'), rollItem('d1', 'boss', 1, 10, 'purple')];
  s.progress.maxTierUnlocked = 6;
  s.records.bossKills = 42;
  const text = exportSaveText(s);
  assert.ok(text.startsWith('NEONWEIYANG2.'));
  const back = importSaveText(text);
  assert.equal(back.ok, true);
  assert.equal(back.save!.level, 30);
  assert.equal(back.save!.cores, 77);
  assert.equal(back.save!.bag.length, 2);
  assert.equal(back.save!.bag[0].quality, 'mythic');
  assert.equal(back.save!.progress.maxTierUnlocked, 6);
  assert.equal(back.save!.records.bossKills, 42);
});

check('导出文本带换行 / 空格也能导入', () => {
  const s = newSave('cryo');
  const text = exportSaveText(s);
  const wrapped = text.replace(/(.{40})/g, '$1\n');
  const back = importSaveText(wrapped);
  assert.equal(back.ok, true);
});

check('乱填的文本会被拒绝', () => {
  assert.equal(importSaveText('hello').reason, 'format');
  assert.equal(importSaveText('NEONWEIYANG2.abc').ok, false);
  const ok = exportSaveText(newSave('cryo'));
  const broken = ok.slice(0, ok.length - 20);
  assert.equal(importSaveText(broken).ok, false);
});

check('清空存档后读回是新档', () => {
  const storage = memStorage();
  setSaveStorage(storage);
  saveGame(newSave('blade'));
  clearSave();
  const loaded = loadSave();
  assert.equal(loaded.fresh, true);
  assert.equal(loaded.reason, 'fresh');
});

console.log(`\n${passed} 项存档测试通过`);
