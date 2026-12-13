import { rollItem, itemStats, itemDisplayName, enhanceCost, doEnhance, newSave, totalStats, equipItem } from '../src/game/state';
import type { QualityId } from '../src/game/types';
import { RIFT_TIERS } from '../src/game/data';

for (const q of ['white', 'blue', 'purple', 'epic', 'mythic', 'immortal'] as QualityId[]) {
  const item = rollItem('rift', 'boss', 10, 45, q);
  console.log(q, item.slot, itemDisplayName(item), item.ilvl, itemStats(item));
}
const save = newSave('cryo');
let item = save.equipped.weapon!;
for (let i = 1; i < 10; i++) {
  const r = doEnhance(save, item.uid, true, false, false);
  if (!r.ok) { console.log('enhance blocked', r.reason); break; }
}
console.log('weapon +', save.equipped.weapon?.enhance, itemStats(save.equipped.weapon!), 'cost+10', enhanceCost({ ...item, enhance: 10 }));
console.log('stats', totalStats(save));

let destroyed = 0;
for (let n = 0; n < 20; n++) {
  const s = newSave('blade');
  const w = s.equipped.weapon!;
  w.enhance = 8;
  s.cores = 999; s.credits = 99999; s.protection = 0;
  const r = doEnhance(s, w.uid, false, false, false);
  if (r.destroyed) destroyed++;
}
console.log('destroyed 8->9 failures', destroyed, '/20');
let protectedCount = 0;
for (let n = 0; n < 20; n++) {
  const s = newSave('blade');
  const w = s.equipped.weapon!;
  w.enhance = 8;
  s.cores = 999; s.credits = 99999; s.protection = 1;
  const r = doEnhance(s, w.uid, false, false, true);
  if (!r.destroyed && r.protectionUsed && s.equipped.weapon) protectedCount++;
}
console.log('protected', protectedCount, '/20');

const s2 = newSave('aegis');
const before = totalStats(s2);
const newChest = rollItem('d1', 'boss', 1, 10, 'purple');
newChest.slot = 'chest';
const oldChest = s2.equipped.chest;
if (oldChest) s2.bag.push(newChest);
const eq = equipItem(s2, s2.bag[0].uid);
const after = totalStats(s2);
console.log('non-weapon atk before/after', before.atk, after.atk, 'eq', newChest.quality, itemStats(newChest));
console.log('tiers', RIFT_TIERS.map(t => t.ilvl).join(','));
