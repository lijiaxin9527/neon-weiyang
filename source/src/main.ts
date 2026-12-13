import './style.css';
import { Battle } from './game/battle';
import { HubRenderer, SceneRenderer } from './game/renderer';
import { Sfx } from './game/audio';
import { GameUI } from './ui';
import {
  addExp,
  addLoot,
  bossLootRolls,
  clearSave,
  exportSaveText,
  importSaveText,
  isStorageDurable,
  loadSave,
  SAVE_KEY,
  setSaveStorage,
  mobCoreDrop,
  mobLootChance,
  newSave,
  recordClear,
  rollItem,
  runCredits,
  runExp,
  saveGame,
  ticketsForBoss,
  totalStats,
  itemDisplayName,
} from './game/state';
import { CLASSES, GAME_VERSION, QUALITIES, SLOTS, riftTier } from './game/data';
import { createPlatform } from './platform';
import type {
  ClassId,
  DungeonId,
  Item,
  RunConfig,
  RunSummary,
  SaveData,
} from './game/types';

const platform = createPlatform();
setSaveStorage(platform.storage);

const params = new URLSearchParams(window.location.search);
if (params.has('reset')) {
  platform.storage.remove(SAVE_KEY);
  try {
    window.history.replaceState(null, '', window.location.pathname);
  } catch {
    /* ignore */
  }
}

const storageWorks = isStorageDurable();
const loadResult = loadSave();
const loaded = loadResult.save;
const fresh = loadResult.fresh;
const loadReason = loadResult.reason;
let save: SaveData | null = loaded;
let screen: 'select' | 'hub' | 'battle' = 'select';
const sfx = new Sfx();

if (save) {
  sfx.setSfx(save.settings.sfx);
  sfx.setMusic(save.settings.music);
}

const root = document.getElementById('app');
if (!root) throw new Error('缺少 #app');

interface RunAccum {
  dungeon: DungeonId;
  tier: number;
  items: Item[];
  credits: number;
  cores: number;
  exp: number;
  tickets: number;
  levels: number;
  revives: number;
  kills: number;
  finished: boolean;
  victory: boolean;
  startMs: number;
}

let run: RunAccum | null = null;
let activeConfig: RunConfig | null = null;
let renderer: SceneRenderer | null = null;
let hubRenderer: HubRenderer | null = null;
let battle: Battle;
let ui: GameUI;
let lastFrame = performance.now();
let saveAcc = 0;
let hudAcc = 0;
let attackHeld = false;
let mouseHeld = false;
let healCd = 0;
let overclockCd = 0;
let autoPaused = false;
let lootRevealActive = false;
let lootRevealQueue: Item[] = [];
let pendingVictory: { summary: RunSummary; nextTier: boolean } | null = null;
const keys = new Set<string>();
let touchMove = { x: 0, y: 0 };
let joystickPointer: number | null = null;

function isTouchUI(): boolean {
  return document.body.classList.contains('touch');
}

function persist(): void {
  if (save) saveGame(save);
}

function summary(victory: boolean, timeMs: number, kills: number): RunSummary {
  const r = run;
  if (!r) {
    return {
      victory,
      timeMs,
      kills,
      items: [],
      credits: 0,
      cores: 0,
      exp: 0,
      tickets: 0,
      levelsGained: 0,
      dungeon: 'd1',
      tier: 1,
      revivesUsed: 0,
    };
  }
  return {
    victory,
    timeMs,
    kills,
    items: r.items.slice(),
    credits: r.credits,
    cores: r.cores,
    exp: r.exp,
    tickets: r.tickets,
    levelsGained: r.levels,
    dungeon: r.dungeon,
    tier: r.tier,
    revivesUsed: r.revives,
  };
}

function makeConfig(dungeon: DungeonId, tier: number): RunConfig {
  if (!save) throw new Error('没有存档');
  const stats = totalStats(save);
  const t = riftTier(tier);
  const d1Scale = 1 + Math.max(0, save.level - 1) * 0.19;
  const specialAura = SLOTS.some((slot) => (save!.equipped[slot.id]?.enhance ?? 0) >= 10);
  if (dungeon === 'd1') {
    return {
      dungeon,
      tier: 1,
      playerStats: stats,
      classId: save.classId,
      playerLevel: save.level,
      ilvl: 15,
      enemyHpMult: d1Scale,
      enemyAtkMult: 0.8 + Math.max(0, save.level - 1) * 0.08,
      expMult: 1,
      lootMult: 1,
      specialAura,
    };
  }
  return {
    dungeon,
    tier,
    playerStats: stats,
    classId: save.classId,
    playerLevel: save.level,
    ilvl: t.ilvl,
    enemyHpMult: t.hpMult,
    enemyAtkMult: t.atkMult,
    expMult: t.expMult,
    lootMult: t.lootMult,
    specialAura,
  };
}

function startRun(dungeon: DungeonId, tier: number): void {
  if (!save || screen === 'battle') return;
  if (dungeon === 'rift') {
    if (save.tickets < 1) {
      ui.toast('缺少通行证', '先去霓虹废巷击败铁颚，取得未央通行证。', '#ff6b7f');
      ui.openDungeon('d1');
      return;
    }
    save.tickets -= 1;
  }
  ui.closeModal();
  save.records.runs += 1;
  run = {
    dungeon,
    tier,
    items: [],
    credits: 0,
    cores: 0,
    exp: 0,
    tickets: 0,
    levels: 0,
    revives: 0,
    kills: 0,
    finished: false,
    victory: false,
    startMs: performance.now(),
  };
  activeConfig = makeConfig(dungeon, tier);
  screen = 'battle';
  lootRevealQueue = [];
  lootRevealActive = false;
  pendingVictory = null;
  attackHeld = false;
  mouseHeld = false;
  keys.clear();
  touchMove = { x: 0, y: 0 };
  healCd = 0;
  overclockCd = 0;
  battle.start(activeConfig, { damageNumbers: save.settings.damageNumbers });
  ui.showBattle(save.classId, dungeon, tier, save.level);
  const canvas = document.getElementById('battle-canvas') as HTMLCanvasElement | null;
  if (!canvas) throw new Error('缺少战斗画布');
  renderer = new SceneRenderer(canvas);
  renderer.showReticle = !isTouchUI();
  bindBattleCanvas(canvas);
  bindBattleControls();
  bindJoystick();
  sfx.unlock();
  sfx.setMode(dungeon === 'rift' ? 'battle' : 'battle');
  ui.battleLog(dungeon === 'd1' ? '进入霓虹废巷 · 清道夫的夜班开始了。' : `进入未央裂隙 T${tier} · ${riftTier(tier).name}`, '#69e6ff');
  if (dungeon === 'd1') {
    ui.battleLog('击败 Boss 可取得未央通行证。', '#ffcf6b');
  } else {
    ui.battleLog('史诗 / 神品 / 仙品装备只在这里掉落。', '#ff9be3');
  }
  hudAcc = 0;
  lastFrame = performance.now();
  persist();
  ui.updateBattle(battle);
  resizeRenderer();
}

function returnHub(): void {
  if (!save) return;
  screen = 'hub';
  attackHeld = false;
  mouseHeld = false;
  keys.clear();
  touchMove = { x: 0, y: 0 };
  battle.abandon();
  run = null;
  activeConfig = null;
  pendingVictory = null;
  lootRevealQueue = [];
  lootRevealActive = false;
  ui.closeModal();
  ui.setSave(save);
  ui.showHub();
  const canvas = document.getElementById('hub-canvas') as HTMLCanvasElement | null;
  if (canvas) hubRenderer = new HubRenderer(canvas);
  sfx.setMode('hub');
  sfx.setMusic(save.settings.music);
  saveAcc = 0;
  lastFrame = performance.now();
  persist();
}

function endRunAndShow(victory: boolean): void {
  if (!save || !run) {
    returnHub();
    return;
  }
  if (run.finished) {
    returnHub();
    return;
  }
  run.finished = true;
  run.victory = victory;
  const summaryData = summary(victory, Math.round(battle.runTime * 1000), battle.kills);
  persist();
  ui.showResults(summaryData, save, false);
}

function showPendingVictory(): void {
  if (!pendingVictory) return;
  const p = pendingVictory;
  pendingVictory = null;
  if (run) run.finished = true;
  ui.showResults(p.summary, save!, p.nextTier);
}

function processLootReveal(): void {
  if (lootRevealActive) return;
  if (lootRevealQueue.length === 0) {
    if (pendingVictory) window.setTimeout(showPendingVictory, 220);
    return;
  }
  const item = lootRevealQueue.shift();
  if (!item) return;
  lootRevealActive = true;
  if (battle.isFighting) battle.setPaused(true, 'loot');
  const q = item.quality;
  sfx.play(q === 'immortal' ? 'immortal' : 'mythic');
  ui.showLootReveal(item, () => {
    lootRevealActive = false;
    if (screen === 'battle' && battle.phase !== 'defeat' && battle.phase !== 'victory' && battle.phase !== 'ended') {
      battle.setPaused(false);
    }
    processLootReveal();
  });
}

function handleKill(def: import('./game/types').EnemyDef, source: import('./game/types').LootSource, x: number, y: number): void {
  if (!save || !run) return;
  save.records.kills += 1;
  run.kills = battle.kills;
  const dungeon = run.dungeon;
  const tier = run.tier;

  const credits = runCredits(dungeon, tier, source);
  save.credits += credits;
  run.credits += credits;

  const cores = mobCoreDrop(dungeon, source, tier);
  save.cores += cores;
  run.cores += cores;

  const exp = runExp(dungeon, tier, source);
  run.exp += exp;
  const gained = addExp(save, exp);
  if (gained > 0) {
    run.levels += gained;
    if (activeConfig) activeConfig.playerLevel = save.level;
    if (battle.cfg) battle.cfg.playerLevel = save.level;
    sfx.play('levelup');
    if (save.level >= 20) platform.unlock('LEVEL_20');
    if (save.level >= 45) platform.unlock('LEVEL_45');
    ui.toast('义体升级', `角色达到 Lv.${save.level} · 技能随等级增强`, '#ffe37a');
    ui.battleLog(`等级提升至 Lv.${save.level}。`, '#ffe37a');
    if (save.level === 10 || save.level === 20 || save.level === 30) {
      const unlocked = CLASSES[save.classId].skills.find((s) => s.unlock === save!.level);
      if (unlocked) ui.battleLog(`新技能解锁：${unlocked.name}`, '#7dffe1');
    }
  }

  let rolls = 0;
  if (source === 'boss') rolls = bossLootRolls(dungeon, tier);
  else if (Math.random() < mobLootChance(dungeon, source)) rolls = 1;
  if (save.settings.autoSalvage) rolls = Math.max(rolls, source === 'boss' ? 2 : 0);

  for (let i = 0; i < rolls; i++) {
    const item = rollItem(dungeon, source, tier, save.level);
    const res = addLoot(save, item);
    battle.spawnLootVisual(item, x + (Math.random() - 0.5) * 80, y + (Math.random() - 0.5) * 30);
    if (res.kind === 'bag') {
      run.items.push(item);
      if (item.quality === 'mythic' || item.quality === 'immortal') {
        ui.battleLog(`掉落 ${QUALITIES[item.quality].name}：${itemDisplayName(item)}`, QUALITIES[item.quality].color);
        lootRevealQueue.push(item);
      } else if (item.quality === 'epic') {
        ui.announceLoot(item);
        ui.battleLog(`掉落史诗：${itemDisplayName(item)}`, QUALITIES.epic.color);
        sfx.play('epic');
      } else if (item.quality === 'purple') {
        ui.battleLog(`拾取紫色装备：${itemDisplayName(item)}`, QUALITIES.purple.color);
      }
    } else {
      ui.battleLog(`背包已满，${itemDisplayName(item)} 自动分解 +${res.value}₡`, '#ffcf6b');
    }
  }

  if (source === 'boss') {
    platform.unlock(dungeon === 'd1' ? 'D1_BOSS' : 'RIFT_BOSS');
    if (dungeon === 'rift' && tier >= 10) platform.unlock('RIFT_T10');
    const tickets = ticketsForBoss(dungeon, tier);
    save.tickets += tickets;
    run.tickets += tickets;
    ui.battleLog(`Boss 击破 · 获得未央通行证 ×${tickets}`, '#ffd36b');
    ui.toast('击破首领', `未央通行证 ×${tickets} · 战利品已入仓`, '#ffd36b');
    sfx.play('victory');
  }

  persist();
  if (lootRevealQueue.length > 0) processLootReveal();
  if (source === 'boss') persist();
}

function handleVictory(timeMs: number, kills: number): void {
  if (!save || !run || run.finished) return;
  const nextTier = recordClear(save, run.dungeon, run.tier, timeMs);
  const s = summary(true, timeMs, kills);
  pendingVictory = { summary: s, nextTier };
  battle.setPaused(true, 'result');
  sfx.play('victory');
  sfx.setMode('hub');
  persist();
  if (!lootRevealActive && lootRevealQueue.length === 0) {
    window.setTimeout(showPendingVictory, 300);
  }
}

function handleDefeat(): void {
  if (!save) return;
  ui.showDefeat(save.reviveCoins, save.credits);
}

function revivePlayer(): void {
  if (!save || !run) return;
  if (save.reviveCoins <= 0) {
    ui.toast('没有复活币', '去霓虹当铺补给，或放弃本次副本。', '#ff6b7f');
    return;
  }
  save.reviveCoins -= 1;
  run.revives += 1;
  battle.revivePlayer();
  persist();
  ui.battleLog('复活币已使用 · 生命恢复 60%', '#7dffe1');
  ui.toast('重新上线', '生命恢复 60% · 1.5 秒无敌', '#7dffe1');
}

const battleObj = new Battle(
  {
    onEnemyKilled: (def, source, x, y) => handleKill(def, source, x, y),
    onBossSpawn: (name, tier) => {
      ui.battleLog(`${name} 现身 · T${tier}`, '#ff6b7f');
      ui.toast('首领现身', name, '#ff6b7f');
      sfx.play('boss');
    },
    onVictory: (timeMs, kills) => handleVictory(timeMs, kills),
    onDefeat: () => handleDefeat(),
    onPlayerHit: () => undefined,
    onSkill: (skill) => {
      if (skill.unlock >= 30) ui.battleLog(`${skill.name} 释放！`, skill.color);
    },
    onWave: (wave, total) => ui.setWave(wave, total),
  },
  sfx,
);
battle = battleObj;

ui = new GameUI(root, {
  startRun: (dungeon, tier) => startRun(dungeon, tier),
  retryRun: () => {
    if (!run) {
      returnHub();
      return;
    }
    const d = run.dungeon;
    const t = run.tier;
    returnHub();
    startRun(d, t);
  },
  returnHub: () => returnHub(),
  retreat: () => {
    battle.abandon();
    endRunAndShow(false);
  },
  useHeal: () => useHeal(),
  useOverclock: () => useOverclock(),
  revive: () => revivePlayer(),
  finishDefeat: () => {
    battle.endDefeat();
    endRunAndShow(false);
  },
  pause: (paused) => {
    if (!battle.isFighting) return;
    if (paused) {
      battle.setPaused(true, 'pause');
      ui.showPause();
      sfx.play('open');
    } else {
      battle.setPaused(false);
      ui.closeModal();
      sfx.play('close');
    }
  },
  chooseClass: (id) => chooseClass(id),
  save: () => persist(),
  settingsChanged: () => applySettings(),
  resetSave: () => {
    clearSave();
    window.location.reload();
  },
  gameVersion: GAME_VERSION,
  platformKind: platform.kind,
  canQuit: platform.canQuit,
  toggleFullscreen: () => {
    platform.setFullscreen(!platform.isFullscreen());
  },
  isFullscreen: () => platform.isFullscreen(),
  exportSaveText: () => (save ? exportSaveText(save) : ''),
  importSaveText: (text: string) => {
    const result = importSaveText(text);
    if (!result.ok || !result.save) {
      const map: Record<string, string> = {
        format: '存档文本格式不对，请完整复制',
        checksum: '存档文本不完整，可能被截断',
        future: '这个存档来自更新版本的游戏',
        corrupt: '存档内容已损坏',
      };
      return { ok: false, reason: map[result.reason ?? 'corrupt'] ?? '导入失败' };
    }
    save = result.save;
    saveGame(save);
    ui.setSave(save);
    returnHub();
    ui.toast('存档已导入', `Lv.${save.level} ${CLASSES[save.classId].name} · 信用点 ${save.credits}`, '#8fffe3');
    return { ok: true };
  },
  quit: () => platform.quit(),
});

function chooseClass(id: ClassId): void {
  save = newSave(id);
  ui.setSave(save);
  persist();
  sfx.unlock();
  sfx.play('levelup');
  returnHub();
  if (save) {
    ui.toast(`${CLASSES[id].name} 已上线`, '义体初始化完成 · 前往霓虹废巷', CLASSES[id].color);
  }
  window.setTimeout(() => {
    if (!save) return;
    ui.toast('任务提示', '先刷普通副本取得通行证，再挑战未央裂隙。', '#69e6ff');
  }, 1400);
}

function applySettings(): void {
  if (!save) return;
  sfx.setSfx(save.settings.sfx);
  sfx.setMusic(save.settings.music);
  battle.damageNumbers = save.settings.damageNumbers;
  ui.applyTouchMode();
  if (renderer) renderer.showReticle = !isTouchUI();
  persist();
}

function useHeal(): void {
  if (!save || screen !== 'battle' || battle.paused) return;
  if (healCd > 0) {
    ui.toast('修复剂冷却中', `${healCd.toFixed(1)} 秒后可再次使用`, '#ffcf6b');
    return;
  }
  if (save.potions.heal <= 0) {
    ui.toast('没有修复剂', '可在霓虹当铺购买。', '#ff6b7f');
    return;
  }
  if (battle.player.hp >= battle.player.maxHp) {
    ui.toast('生命已满', '把修复剂留给更危险的时候。', '#8fffe3');
    return;
  }
  save.potions.heal -= 1;
  healCd = 8;
  battle.healPlayer(0.4);
  persist();
  ui.updateBattle(battle);
}

function useOverclock(): void {
  if (!save || screen !== 'battle' || battle.paused) return;
  if (overclockCd > 0) {
    ui.toast('超频冷却中', `${overclockCd.toFixed(1)} 秒后可再次使用`, '#ffcf6b');
    return;
  }
  if (save.potions.overclock <= 0) {
    ui.toast('没有超频剂', '可在霓虹当铺购买。', '#ff6b7f');
    return;
  }
  save.potions.overclock -= 1;
  overclockCd = 24;
  battle.applyOverclock();
  persist();
  ui.updateBattle(battle);
}

/* ------------------------------------------------------------------ */
/* 战斗输入                                                            */
/* ------------------------------------------------------------------ */

function setAimToNearest(): void {
  const target = battle.autoAim;
  if (target) battle.setAim(target.x, target.y);
}

function skillIndexForCode(code: string): number {
  if (code === 'KeyQ') return 0;
  if (code === 'KeyE') return 1;
  if (code === 'KeyR') return 2;
  if (code === 'Digit1') return 3;
  if (code === 'Digit2') return 4;
  if (code === 'Digit3') return 5;
  if (code === 'Digit4') return 6;
  return -1;
}

function togglePause(): void {
  if (!battle.isFighting || lootRevealActive) return;
  if (battle.paused) {
    battle.setPaused(false);
    ui.closeModal();
    sfx.play('close');
  } else {
    battle.setPaused(true, 'pause');
    attackHeld = false;
    mouseHeld = false;
    keys.clear();
    ui.showPause();
    sfx.play('open');
  }
}

window.addEventListener('keydown', (ev) => {
  const target = ev.target as HTMLElement | null;
  const tag = target?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

  if (screen === 'battle') {
    if (lootRevealActive) return;
    if (ui.hasModal) {
      if (ev.code === 'Escape' && battle.isFighting) {
        ev.preventDefault();
        battle.setPaused(false);
        ui.closeModal();
      }
      return;
    }
    if (ev.code === 'Escape') {
      ev.preventDefault();
      togglePause();
      return;
    }
    if (!battle.isFighting) return;
    if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(ev.code)) {
      keys.add(ev.code);
      ev.preventDefault();
      return;
    }
    if (ev.code === 'KeyJ') {
      keys.add('attack');
      attackHeld = true;
      setAimToNearestIfTouch();
      battle.basicAttack();
      ev.preventDefault();
      return;
    }
    if (ev.code === 'Space') {
      ev.preventDefault();
      battle.tryDodge();
      sfx.play('dash');
      return;
    }
    const skill = skillIndexForCode(ev.code);
    if (skill >= 0) {
      ev.preventDefault();
      setAimToNearestIfTouch();
      battle.useSkill(skill);
      return;
    }
    if (ev.code === 'KeyH') {
      ev.preventDefault();
      useHeal();
      return;
    }
    if (ev.code === 'KeyG') {
      ev.preventDefault();
      useOverclock();
      return;
    }
    return;
  }

  if (screen === 'hub' && !ui.hasModal) {
    if (ev.code === 'KeyB') {
      ui.openInventory();
      ev.preventDefault();
    } else if (ev.code === 'KeyF') {
      ui.openForge();
      ev.preventDefault();
    } else if (ev.code === 'Escape') {
      ui.openSettings();
      ev.preventDefault();
    }
  }
});

window.addEventListener('keyup', (ev) => {
  keys.delete(ev.code);
  if (ev.code === 'KeyJ') attackHeld = false;
});

function setAimToNearestIfTouch(): void {
  if (isTouchUI()) setAimToNearest();
}

function bindBattleCanvas(canvas: HTMLCanvasElement): void {
  canvas.addEventListener('pointermove', (ev) => {
    if (screen !== 'battle' || !renderer || isTouchUI()) return;
    const p = renderer.clientToWorld(ev.clientX, ev.clientY);
    battle.setAim(p.x, p.y);
  });
  canvas.addEventListener('pointerdown', (ev) => {
    if (screen !== 'battle' || !renderer) return;
    sfx.unlock();
    if (isTouchUI()) return;
    if (ev.button === 2) {
      battle.tryDodge();
      ev.preventDefault();
      return;
    }
    if (ev.button !== 0) return;
    const p = renderer.clientToWorld(ev.clientX, ev.clientY);
    battle.setAim(p.x, p.y);
    mouseHeld = true;
    attackHeld = true;
    battle.basicAttack();
    ev.preventDefault();
  });
  canvas.addEventListener('contextmenu', (ev) => ev.preventDefault());
}

function activateBattleAction(act: string): void {
  sfx.unlock();
  if (act === 'attack') {
    attackHeld = true;
    setAimToNearestIfTouch();
    battle.basicAttack();
  } else if (act === 'dodge') {
    battle.tryDodge();
  } else if (act === 'heal') {
    useHeal();
  } else if (act === 'overclock') {
    useOverclock();
  } else if (act === 'pause') {
    togglePause();
  }
}

function bindBattleControls(): void {
  const rootEl = root as HTMLElement;
  rootEl.querySelectorAll<HTMLElement>('[data-battle-act]').forEach((el) => {
    const act = el.dataset.battleAct ?? '';
    // 普攻需要按住连发；其余按钮使用 click，键鼠、触屏和键盘激活都可靠。
    if (act === 'attack') {
      el.addEventListener('pointerdown', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        activateBattleAction(act);
      });
      el.addEventListener('click', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        // click 只补一次普攻；按住连发由 pointerdown / pointerup 控制，避免触屏点一次后永久连发。
        setAimToNearestIfTouch();
        battle.basicAttack();
      });
    } else {
      el.addEventListener('click', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        activateBattleAction(act);
      });
    }
  });
  rootEl.querySelectorAll<HTMLElement>('[data-skill]').forEach((el) => {
    el.addEventListener('click', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      sfx.unlock();
      const idx = Number(el.dataset.skill);
      if (!Number.isFinite(idx)) return;
      setAimToNearestIfTouch();
      const res = battle.useSkill(idx);
      if (!res.ok && res.reason && res.reason !== '冷却中') {
        ui.toast('技能不可用', res.reason, '#ffcf6b');
      }
    });
  });
}

window.addEventListener('pointerup', () => {
  mouseHeld = false;
  attackHeld = false;
  keys.delete('attack');
});
window.addEventListener('pointercancel', () => {
  mouseHeld = false;
  attackHeld = false;
});
window.addEventListener('blur', () => {
  keys.clear();
  attackHeld = false;
  mouseHeld = false;
  touchMove = { x: 0, y: 0 };
});

function bindJoystick(): void {
  const joy = document.getElementById('joystick');
  const stick = document.getElementById('stick');
  if (!joy || !stick) return;
  const reset = () => {
    joystickPointer = null;
    touchMove = { x: 0, y: 0 };
    stick.style.transform = 'translate(-50%, -50%)';
    joy.classList.remove('active');
    try {
      joy.releasePointerCapture?.(joystickPointer ?? 0);
    } catch {
      /* ignore */
    }
  };
  const update = (ev: PointerEvent) => {
    const rect = joy.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const max = rect.width * 0.38;
    let dx = ev.clientX - cx;
    let dy = ev.clientY - cy;
    const len = Math.hypot(dx, dy);
    if (len > max) {
      dx = (dx / len) * max;
      dy = (dy / len) * max;
    }
    const nx = dx / max;
    const ny = dy / max;
    touchMove = { x: Math.abs(nx) < 0.1 ? 0 : nx, y: Math.abs(ny) < 0.1 ? 0 : ny };
    stick.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
  };
  joy.addEventListener('pointerdown', (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
    joystickPointer = ev.pointerId;
    joy.classList.add('active');
    try {
      joy.setPointerCapture(ev.pointerId);
    } catch {
      /* ignore */
    }
    update(ev);
  });
  joy.addEventListener('pointermove', (ev) => {
    if (joystickPointer !== ev.pointerId) return;
    ev.preventDefault();
    update(ev);
  });
  const finish = (ev: PointerEvent) => {
    if (joystickPointer === ev.pointerId) reset();
  };
  joy.addEventListener('pointerup', finish);
  joy.addEventListener('pointercancel', finish);
  joy.addEventListener('lostpointercapture', () => {
    joystickPointer = null;
    touchMove = { x: 0, y: 0 };
    stick.style.transform = 'translate(-50%, -50%)';
    joy.classList.remove('active');
  });
}

function updateMovement(): void {
  if (!battle.isFighting || battle.paused) {
    battle.setMove(0, 0);
    return;
  }
  let x = 0;
  let y = 0;
  if (keys.has('KeyA') || keys.has('ArrowLeft')) x -= 1;
  if (keys.has('KeyD') || keys.has('ArrowRight')) x += 1;
  if (keys.has('KeyW') || keys.has('ArrowUp')) y -= 1;
  if (keys.has('KeyS') || keys.has('ArrowDown')) y += 1;
  if (Math.abs(x) + Math.abs(y) < 0.01 && (Math.abs(touchMove.x) + Math.abs(touchMove.y) > 0.01)) {
    x = touchMove.x;
    y = touchMove.y;
  }
  battle.setMove(x, y);
  if (isTouchUI()) {
    if (Math.abs(x) + Math.abs(y) > 0.01) {
      const target = battle.autoAim;
      if (target) battle.setAim(target.x, target.y);
    }
    // 键盘 / 触屏共用：让左下摇杆跟随移动方向
    if (joystickPointer === null) ui.setTouchMove(x, y);
  }
}

/* ------------------------------------------------------------------ */
/* 帧循环 / 存档                                                       */
/* ------------------------------------------------------------------ */

function resizeRenderer(): void {
  if (screen === 'battle' && renderer) renderer.resize();
  if (screen === 'hub' && hubRenderer) hubRenderer.resize();
}

window.addEventListener('resize', () => resizeRenderer());
if (typeof ResizeObserver !== 'undefined') {
  const app = document.getElementById('app');
  if (app) new ResizeObserver(() => resizeRenderer()).observe(app);
}

function frame(now: number): void {
  const dt = Math.min(0.1, Math.max(0, (now - lastFrame) / 1000));
  lastFrame = now;
  step(dt, now);
  requestAnimationFrame(frame);
}

function step(dt: number, now: number, draw = true): void {
  if (screen === 'hub' && hubRenderer && save) {
    if (draw) hubRenderer.render(now, save.classId);
    save.records.playTimeMs += dt * 1000;
  } else if (screen === 'battle' && renderer) {
    updateMovement();
    if (isTouchUI() && battle.isFighting && !battle.paused) {
      const target = battle.autoAim;
      if (target) battle.setAim(target.x, target.y);
    }
    if (attackHeld && !battle.paused && !ui.hasModal) {
      setAimToNearestIfTouch();
      battle.basicAttack();
    }
    battle.update(dt);
    if (draw) renderer.render(battle, now);
    hudAcc += dt;
    if (hudAcc > 0.1) {
      hudAcc = 0;
      ui.updateBattle(battle);
    }
    healCd = Math.max(0, healCd - dt);
    overclockCd = Math.max(0, overclockCd - dt);
    if (save) save.records.playTimeMs += dt * 1000;
  }

  if (save) {
    saveAcc += dt;
    if (saveAcc > 5) {
      saveAcc = 0;
      saveGame(save);
    }
  }
}

requestAnimationFrame(frame);

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    persist();
    if (screen === 'battle' && battle.isFighting && !battle.paused) {
      battle.setPaused(true, 'hidden');
      autoPaused = true;
    }
  } else if (autoPaused) {
    autoPaused = false;
    if (screen === 'battle') ui.showPause();
  }
});
window.addEventListener('pagehide', () => persist());
window.addEventListener('beforeunload', () => persist());

window.addEventListener('neon-sfx', (ev) => {
  const name = (ev as CustomEvent<string>).detail;
  if (name) sfx.play(name);
});

document.addEventListener('pointerdown', () => sfx.unlock(), { once: true });

window.addEventListener('error', (ev) => {
  showFatal(`[error] ${ev.message} @ ${ev.filename}:${ev.lineno}`);
});
window.addEventListener('unhandledrejection', (ev) => {
  showFatal(`[promise] ${String(ev.reason)}`);
});

function showFatal(message: string): void {
  let box = document.getElementById('fatal');
  if (!box) {
    box = document.createElement('div');
    box.id = 'fatal';
    box.style.cssText =
      'position:fixed;left:0;right:0;bottom:0;z-index:9999;background:#4b0715;color:#ffd9e4;font:12px/1.5 monospace;padding:8px 12px;white-space:pre-wrap;max-height:40vh;overflow:auto;border-top:1px solid #ff3b6e';
    document.body.appendChild(box);
  }
  box.textContent += `${message}\n`;
}

/* ------------------------------------------------------------------ */
/* 启动                                                                */
/* ------------------------------------------------------------------ */




window.__neon = {
  get save() {
    return save;
  },
  get battle() {
    return battle;
  },
  get screen() {
    return screen;
  },
  ui,
  sfx,
  startRun,
  returnHub,
};

if (save) {
  ui.setSave(save);
  returnHub();
  if (!fresh) {
    window.setTimeout(() => {
      if (save) ui.toast('存档已读取', `Lv.${save.level} ${CLASSES[save.classId].name} · 通行证 ${save.tickets}`, '#69e6ff');
    }, 600);
  }
} else {
  screen = 'select';
  ui.showClassSelect();
}

if (!storageWorks) {
  window.setTimeout(() => {
    ui.toast('当前打开方式无法存档', '请使用 Chrome / Edge / Safari 打开文件；QQ 内置预览不执行游戏存档。', '#ff6b7f');
  }, 1200);
}

declare global {
  interface Window {
    __neon: unknown;
  }
}
