import { newSave, rollItem } from '../src/game/state';
const s = newSave('blade');
for (let i = 0; i < 30; i++) s.bag.push(rollItem('rift', 'boss', 10, 45));
const json = JSON.stringify(s);
console.log('满背包存档 JSON 字节数:', Buffer.byteLength(json), '字符数:', json.length);
