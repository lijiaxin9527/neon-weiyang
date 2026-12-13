import {
  BAG_SIZE,
  CLASSES,
  CLASS_ORDER,
  DUNGEONS,
  MAX_ENHANCE,
  MAX_LEVEL,
  MILESTONE_5,
  POTION_LIMITS,
  QUALITIES,
  RIFT_TIERS,
  allSkills,
  SHOP_ITEMS,
  SLOTS,
  SLOT_BY_ID,
  SPECIAL_10,
  STAT_LABEL,
  STAT_PERCENT,
  qualityIndex,
  riftTier,
} from './game/data';
import {
  addLoot,
  allItems,
  buyShopItem,
  clearSave,
  doEnhance,
  enhanceCost,
  enhanceSuccessRate,
  equipItem,
  expNext,
  expProgress,
  findItem,
  formatStat,
  isDangerous,
  itemBaseName,
  itemDisplayName,
  itemPower,
  itemStats,
  mainStatBonus,
  powerOf,
  salvageBelowPurple,
  salvageItem,
  salvageValue,
  saveGame,
  sortBag,
  statLabel,
  totalStats,
  unequipItem,
} from './game/state';
import type {
  ClassId,
  DungeonId,
  Item,
  ItemStats,
  PlayerStats,
  QualityId,
  RunSummary,
  SaveData,
  SlotId,
  StatKey,
} from './game/types';
import { renderClassPortrait } from './game/renderer';
import type { Battle } from './game/battle';

export interface UICallbacks {
  startRun: (dungeon: DungeonId, tier: number) => void;
  retryRun: () => void;
  returnHub: () => void;
  retreat: () => void;
  useHeal: () => void;
  useOverclock: () => void;
  revive: () => void;
  finishDefeat: () => void;
  pause: (paused: boolean) => void;
  chooseClass: (id: ClassId) => void;
  save: () => void;
  settingsChanged: () => void;
  resetSave: () => void;
  /** 当前游戏版本，用于界面显示与存档提示 */
  gameVersion: string;
  platformKind: 'web' | 'steam';
  canQuit: boolean;
  toggleFullscreen: () => void;
  isFullscreen: () => boolean;
  /** 把当前存档编码成可复制文本 */
  exportSaveText: () => string;
  /** 解析并应用一段存档文本 */
  importSaveText: (text: string) => { ok: boolean; reason?: string };
  quit: () => void;
}

interface ForgeResult {
  text: string;
  tone: 'good' | 'bad' | 'warn';
  detail: string;
}

const KEY_LABELS = ['Q', 'E', 'R', '1', '2', '3', '4'];

function pct(v: number): string {
  return `${(v * 100).toFixed(1)}%`;
}

function fmtTime(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  const m = Math.floor(total / 60).toString().padStart(2, '0');
  const s = (total % 60).toString().padStart(2, '0');
  return `${m}:${s}`;
}

function qcolor(q: QualityId): string {
  return QUALITIES[q].color;
}

function itemStatsRows(item: Item, compareItem?: Item | null): string {
  const stats = itemStats(item);
  const compare = compareItem ? itemStats(compareItem) : null;
  const keys: StatKey[] = ['atk', 'hp', 'str', 'int', 'pdef', 'mdef', 'aspd', 'castSpd', 'crit', 'critDmg', 'moveSpd', 'hpPct', 'dmgPct'];
  const rows = keys
    .filter((k) => (stats[k] ?? 0) > 0)
    .map((k) => {
      const val = stats[k] ?? 0;
      let diff = '';
      if (compare) {
        const d = val - (compare[k] ?? 0);
        if (Math.abs(d) > 0.0001) {
          diff = `<em class="${d > 0 ? 'up' : 'down'}">${d > 0 ? '+' : ''}${STAT_PERCENT[k] ? (d * 100).toFixed(1) + '%' : Math.round(d)}</em>`;
        }
      }
      return `<div class="stat-row"><span>${STAT_LABEL[k]}</span><b>${formatStat(k, val)}</b>${diff}</div>`;
    });
  return rows.join('');
}

function itemCard(item: Item, equipped = false, selected = false, compact = false, interactive = true): string {
  const slot = SLOT_BY_ID[item.slot];
  const tag = interactive ? 'button' : 'div';
  const attrs = interactive ? `data-action="select-item" data-uid="${item.uid}"` : '';
  return `
    <${tag} class="item-card q-${item.quality} ${equipped ? 'is-equipped' : ''} ${selected ? 'is-selected' : ''} ${compact ? 'compact' : ''} ${interactive ? '' : 'static'}"
      ${attrs} title="${itemDisplayName(item)}">
      <span class="item-card-glow"></span>
      <span class="item-icon">${slot.glyph}</span>
      <span class="item-main">
        <b>${itemDisplayName(item)}</b>
        <small>iLv.${item.ilvl} · 强化 +${item.enhance}</small>
      </span>
      <span class="item-right">
        <em>${QUALITIES[item.quality].name}</em>
        <small>${itemPower(item)}</small>
      </span>
      ${equipped ? '<span class="equipped-tag">已装备</span>' : ''}
    </${tag}>`;
}

function qualityBadge(q: QualityId): string {
  const def = QUALITIES[q];
  return `<span class="quality-badge q-${q}"><i></i>${def.name} · ${def.flavor}</span>`;
}

export class GameUI {
  private root: HTMLElement;
  private modalRoot: HTMLElement;
  private toastRoot: HTMLElement;
  private revealRoot: HTMLElement;
  private cb: UICallbacks;
  private save: SaveData | null = null;
  private invFilter: 'all' | SlotId = 'all';
  private invSelected: string | null = null;
  private forgeUid: string | null = null;
  private forgeMode: 'ready' | 'result' = 'ready';
  private forgeResult: ForgeResult | null = null;
  private forgeUseProtection = false;
  private forgeBusy = false;
  private forgeKeyHandler: ((ev: KeyboardEvent) => void) | null = null;
  private settingsFromPause = false;
  private selectedRiftTier = 1;
  private resetArmed = false;
  private revealTimer = 0;
  private toastTimer = 0;
  private lastLogAt = 0;
  private hubBuilt = false;

  constructor(root: HTMLElement, cb: UICallbacks) {
    this.root = root;
    this.cb = cb;
    this.modalRoot = document.getElementById('modal-root') ?? this.makeRoot('modal-root');
    this.toastRoot = document.getElementById('toast-root') ?? this.makeRoot('toast-root');
    this.revealRoot = document.getElementById('loot-reveal-root') ?? this.makeRoot('loot-reveal-root');
  }

  private makeRoot(id: string): HTMLElement {
    const el = document.createElement('div');
    el.id = id;
    document.body.appendChild(el);
    return el;
  }

  setSave(save: SaveData): void {
    this.save = save;
  }

  get hasModal(): boolean {
    return this.modalRoot.childElementCount > 0;
  }

  /* ============================== 选角 ============================== */

  showClassSelect(): void {
    this.closeModal();
    document.body.classList.remove('in-battle');
    document.body.classList.add('in-select');
    const cards = CLASS_ORDER.map((id) => {
      const c = CLASSES[id];
      const skillIcons = c.skills
        .slice(0, 3)
        .map((s) => `<span class="mini-skill" title="${s.name}">${s.glyph}</span>`)
        .join('');
      return `
        <article class="class-card" style="--c:${c.color};--c2:${c.accent}" data-class="${id}">
          <div class="class-card-noise"></div>
          <div class="class-role">${c.role} <span>${c.roleEn}</span></div>
          <canvas class="class-art" data-art="${id}"></canvas>
          <div class="class-body">
            <h3>${c.name}</h3>
            <div class="class-title">${c.title}</div>
            <p>${c.desc}</p>
            <div class="class-tags">
              <span>${c.main === 'str' ? '力量' : '智力'}主属性</span>
              <span>操作难度 ${'●'.repeat(c.difficulty)}${'○'.repeat(3 - c.difficulty)}</span>
              <span>${c.weapon}</span>
            </div>
            <div class="class-skills">${skillIcons}<span class="mini-skill lock">＋4</span></div>
            <button class="btn btn-primary class-pick" data-pick="${id}">选择该路线 <em>05</em></button>
          </div>
        </article>`;
    }).join('');

    this.root.innerHTML = `
      <div class="screen select-screen">
        <div class="select-bg"><div class="select-grid"></div><div class="select-glow"></div><div class="select-rain"></div></div>
        <header class="select-top">
          <div class="brand">
            <span class="brand-mark">未</span>
            <div><b>霓虹未央</b><small>NEON WEIYANG // 第七区</small></div>
          </div>
          <div class="select-top-right">义体适配终端 <span>v${this.cb.gameVersion}</span></div>
        </header>
        <main class="select-main">
          <div class="select-copy">
            <span class="eyebrow">CHARACTER INITIALIZATION</span>
            <h1>选择你的<br><em>义体路线</em></h1>
            <p>三条被城市抛弃的进化分支。没有正确答案，只有活下来的那一个。</p>
            <div class="select-rule"><span></span>进度自动保存于本机</div>
          </div>
          <div class="class-grid">${cards}</div>
        </main>
        <footer class="select-foot">
          <span>WASD 移动 · 鼠标左键攻击 · Q / E / R / 1 / 2 / 3 技能</span>
          <span>支持平板触屏 · 建议横屏游玩</span>
        </footer>
      </div>`;

    this.paintPortraits('.class-art');
    this.root.querySelectorAll<HTMLElement>('[data-pick]').forEach((el) => {
      el.addEventListener('click', (ev) => {
        ev.stopPropagation();
        const id = el.dataset.pick as ClassId;
        this.cb.chooseClass(id);
      });
    });
    this.root.querySelectorAll<HTMLElement>('.class-card').forEach((el) => {
      el.addEventListener('click', () => {
        const id = el.dataset.class as ClassId;
        this.cb.chooseClass(id);
      });
    });
  }

  private paintPortraits(selector: string): void {
    this.root.querySelectorAll<HTMLCanvasElement>(selector).forEach((canvas) => {
      const id = canvas.dataset.art as ClassId;
      if (CLASSES[id]) renderClassPortrait(canvas, id);
    });
  }

  /* ============================== 主城 ============================== */

  showHub(): void {
    const save = this.requireSave();
    this.closeModal();
    document.body.classList.remove('in-select');
    document.body.classList.remove('in-battle');
    const stats = totalStats(save);
    const cls = CLASSES[save.classId];
    const exp = expProgress(save);
    const power = powerOf(stats, save.classId);
    const eqSlots = SLOTS.map((slot) => {
      const item = save.equipped[slot.id];
      return `
        <button class="gear-mini ${item ? `q-${item.quality}` : 'empty'}" data-act="inventory" data-slot="${slot.id}">
          <span class="gear-glyph">${slot.glyph}</span>
          <span class="gear-meta"><b>${item ? itemBaseName(item) : slot.name}</b><small>${item ? `iLv.${item.ilvl} · +${item.enhance}` : '未装备'}</small></span>
          <em>${item ? itemPower(item) : '—'}</em>
        </button>`;
    }).join('');

    const d1Time = save.records.d1BestMs ? fmtTime(save.records.d1BestMs) : '—';
    const d2Unlocked = save.progress.maxTierUnlocked;
    const d2Best = save.progress.highestTierCleared;

    this.root.innerHTML = `
      <div class="screen hub-screen">
        <canvas id="hub-canvas" class="hub-canvas"></canvas>
        <div class="hub-veil"></div>
        <header class="hub-top">
          <div class="brand">
            <span class="brand-mark">未</span>
            <div><b>霓虹未央</b><small>NEON WEIYANG // 第七区</small></div>
          </div>
          <div class="hub-resources">
            <div class="resource" title="信用点"><i>₡</i><b data-res="credits">${save.credits}</b></div>
            <div class="resource" title="强化核心"><i class="core">◆</i><b data-res="cores">${save.cores}</b></div>
            <div class="resource" title="未央通行证"><i class="ticket">▣</i><b data-res="tickets">${save.tickets}</b></div>
            <div class="resource" title="复活币"><i class="revive">✚</i><b data-res="revive">${save.reviveCoins}</b></div>
            <button class="icon-btn" data-act="settings" title="设置">⚙</button>
          </div>
        </header>
        <main class="hub-layout">
          <section class="hub-panel hero-panel">
            <div class="panel-head"><span>01 // 角色档案</span><em>OPERATIVE</em></div>
            <div class="hero-portrait-wrap">
              <canvas id="hub-portrait" class="hub-portrait"></canvas>
              <div class="hero-level">LV.<b data-res="level">${save.level}</b></div>
              <div class="hero-scan"></div>
            </div>
            <div class="hero-name">
              <div>
                <span class="hero-class">${cls.name}</span>
                <small>${cls.title} · ${cls.role}位</small>
              </div>
              <span class="hero-power"><em>战力</em><b data-res="power">${power.toLocaleString()}</b></span>
            </div>
            <div class="exp-line">
              <span>经验</span>
              <div class="bar exp"><i data-res="expbar" style="width:${exp.pct * 100}%"></i></div>
              <small data-res="exptext">${exp.have} / ${exp.need}</small>
            </div>
            <div class="hero-stats">
              <div><span>攻击</span><b>${Math.round(stats.atk)}</b></div>
              <div><span>生命</span><b>${stats.maxHp}</b></div>
              <div><span>暴击</span><b>${pct(stats.crit)}</b></div>
              <div><span>${CLASSES[save.classId].main === 'str' ? '力量' : '智力'}</span><b>${Math.round(cls.main === 'str' ? stats.str : stats.int)}</b></div>
            </div>
            <div class="equip-mini-list">${eqSlots}</div>
            <button class="btn btn-block btn-cyan" data-act="inventory">打开义体仓库 <em>B</em></button>
          </section>

          <section class="hub-center">
            <div class="section-head">
              <div><span class="eyebrow">OPERATIONS TERMINAL</span><h2>作战终端</h2></div>
              <div class="section-note">选择一条街，或者一道裂缝。</div>
            </div>
            <div class="dungeon-grid">
              <button class="dungeon-card d1" data-act="open-d1" type="button">
                <div class="d-portal"></div>
                <div class="d-top"><span class="d-code">NEON-01</span><span class="d-level">装备 1–15</span></div>
                <div class="d-body">
                  <h3>霓虹废巷</h3>
                  <p>清道夫、义体打手，以及一条会掉落通行证的后巷。白色 / 蓝色 / 紫色装备。</p>
                  <div class="d-tags"><span>无需门票</span><span>推荐 Lv.1+</span><span>已清理 ${save.progress.d1Clears}</span></div>
                  <div class="d-foot"><span>最快 ${d1Time}</span><b>进入副本 <i>→</i></b></div>
                </div>
              </button>
              <button class="dungeon-card rift ${save.tickets < 1 ? 'need-ticket' : ''}" data-act="open-rift" type="button">
                <div class="d-portal"></div>
                <div class="d-top"><span class="d-code">RIFT-∞</span><span class="d-level">装备 5–45</span></div>
                <div class="d-body">
                  <h3>未央裂隙</h3>
                  <p>十层深渊。门票入场，史诗 / 神品 / 仙品装备。每一层都埋着更好的东西。</p>
                  <div class="d-tags"><span>消耗通行证 ×1</span><span>T${d2Unlocked} 已解锁</span><span>最高 T${d2Best || '—'}</span></div>
                  <div class="d-foot"><span>持有通行证 ${save.tickets}</span><b>选择难度 <i>→</i></b></div>
                </div>
              </button>
            </div>
            <div class="tip-strip">
              <span class="tip-icon">!</span>
              <p>击败副本 Boss 会掉落 <b>未央通行证</b> 与装备。普通副本只掉白色、蓝色、紫色；裂隙只掉史诗、神品、仙品。</p>
            </div>
          </section>

          <aside class="hub-side">
            <div class="panel-head"><span>02 // 街区设施</span><em>SERVICES</em></div>
            <button class="npc-card forge" data-act="forge">
              <div class="npc-icon">锻</div>
              <div class="npc-copy"><b>锻刀师 · 熔</b><small>装备强化 / +5 与 +10 觉醒</small><p>+8 前失败不碎。+9 起，落锤之前想清楚。</p></div>
              <span class="npc-arrow">→</span>
            </button>
            <button class="npc-card shop" data-act="shop">
              <div class="npc-icon">贩</div>
              <div class="npc-copy"><b>霓虹当铺</b><small>复活币 / 药剂 / 保险栓</small><p>“命只有一条，但可以分期付款。”</p></div>
              <span class="npc-arrow">→</span>
            </button>
            <div class="record-card">
              <div class="panel-head"><span>03 // 夜行记录</span><em>RECORDS</em></div>
              <div class="record-row"><span>累计下潜</span><b>${save.records.runs}</b></div>
              <div class="record-row"><span>击杀</span><b>${save.records.kills}</b></div>
              <div class="record-row"><span>Boss 击杀</span><b>${save.records.bossKills}</b></div>
              <div class="record-row"><span>裂隙最高层</span><b>${save.progress.highestTierCleared ? 'T' + save.progress.highestTierCleared : '—'}</b></div>
              <div class="record-note">角色等级上限 Lv.${MAX_LEVEL} · 当前装备强化上限 +${MAX_ENHANCE}</div>
            </div>
          </aside>
        </main>
        <footer class="hub-foot">
          <span><kbd>WASD</kbd> 移动 <kbd>左键</kbd> 攻击 <kbd>Q E R 1 2 3 4</kbd> 技能 <kbd>Space</kbd> 闪避</span>
          <span>存档已写入本机 · 关闭页面不会丢失进度</span>
        </footer>
      </div>`;

    const portrait = document.getElementById('hub-portrait') as HTMLCanvasElement | null;
    if (portrait) renderClassPortrait(portrait, save.classId);
    this.hubBuilt = true;
    this.bindHub();
    this.applyTouchMode();
  }

  private bindHub(): void {
    this.root.querySelectorAll<HTMLElement>('[data-act]').forEach((el) => {
      el.addEventListener('click', () => {
        const act = el.dataset.act;
        if (act === 'inventory') this.openInventory();
        else if (act === 'forge') this.openForge();
        else if (act === 'shop') this.openShop();
        else if (act === 'settings') this.openSettings();
        else if (act === 'open-d1') this.openDungeon('d1');
        else if (act === 'open-rift') this.openDungeon('rift', this.save?.progress.maxTierUnlocked ?? 1);
      });
    });
  }

  updateHub(): void {
    const save = this.save;
    if (!save || !this.hubBuilt) return;
    const set = (key: string, value: string) => {
      const el = this.root.querySelector<HTMLElement>(`[data-res="${key}"]`);
      if (el) el.textContent = value;
    };
    const stats = totalStats(save);
    const exp = expProgress(save);
    set('credits', String(save.credits));
    set('cores', String(save.cores));
    set('tickets', String(save.tickets));
    set('revive', String(save.reviveCoins));
    set('level', String(save.level));
    set('power', powerOf(stats, save.classId).toLocaleString());
    set('exptext', `${exp.have} / ${exp.need}`);
    const expbar = this.root.querySelector<HTMLElement>('[data-res="expbar"]');
    if (expbar) expbar.style.width = `${exp.pct * 100}%`;
  }

  /* ============================== 副本选择 ============================== */

  openDungeon(dungeon: DungeonId, tier = 1): void {
    const save = this.requireSave();
    this.selectedRiftTier = tier;
    if (dungeon === 'd1') {
      const d = DUNGEONS.d1;
      this.openModal(`
        <div class="modal dungeon-modal">
          <button class="modal-close" data-action="close">×</button>
          <div class="modal-kicker">${d.code} // ${d.subtitle}</div>
          <div class="dungeon-modal-head">
            <div><h2>${d.name}</h2><p>${d.desc}</p></div>
            <div class="boss-chip"><span>BOSS</span><b>${d.boss}</b></div>
          </div>
          <div class="dungeon-info-grid">
            <div class="info-tile"><span>装备等级</span><b>${d.level}</b></div>
            <div class="info-tile"><span>门票</span><b>免费</b></div>
            <div class="info-tile"><span>品质</span><b class="q-preview">白 / 蓝 / 紫</b></div>
            <div class="info-tile"><span>通关次数</span><b>${save.progress.d1Clears}</b></div>
          </div>
          <div class="drop-preview">
            <span>可能掉落</span>
            ${d.rewards.map((r) => `<em>${r}</em>`).join('')}
          </div>
          <div class="modal-note">首领会掉落 <b>未央通行证 ×1–2</b>。裂隙的入场券只在这里产出。</div>
          <div class="modal-actions">
            <button class="btn btn-ghost" data-action="close">取消</button>
            <button class="btn btn-primary" data-action="start-d1">进入废巷 <em>→</em></button>
          </div>
        </div>`);
      this.modalRoot.querySelector('[data-action="start-d1"]')?.addEventListener('click', () => {
        this.closeModal();
        this.cb.startRun('d1', 1);
      });
      return;
    }

    const unlocked = save.progress.maxTierUnlocked;
    const rows = RIFT_TIERS.map((t) => {
      const locked = t.tier > unlocked;
      const best = save.records.bestTimes[`rift_${t.tier}`];
      return `<button class="tier-row ${t.tier === this.selectedRiftTier ? 'selected' : ''} ${locked ? 'locked' : ''}"
        data-tier="${t.tier}" ${locked ? 'disabled' : ''} style="--t:${t.color}">
        <span class="tier-num">T${t.tier}</span>
        <span class="tier-main"><b>${t.name}</b><small>${t.mod} · 装备等级 ${t.ilvl}</small></span>
        <span class="tier-right">${locked ? '未解锁' : best ? fmtTime(best) : '未通关'}</span>
      </button>`;
    }).join('');
    const sel = riftTier(this.selectedRiftTier);
    const canEnter = save.tickets >= 1 && this.selectedRiftTier <= unlocked;
    this.openModal(`
      <div class="modal rift-modal">
        <button class="modal-close" data-action="close">×</button>
        <div class="modal-kicker">RIFT-∞ // ${DUNGEONS.rift.subtitle}</div>
        <div class="dungeon-modal-head">
          <div><h2>未央裂隙</h2><p>${DUNGEONS.rift.desc}</p></div>
          <div class="ticket-chip"><span>通行证</span><b>${save.tickets}</b></div>
        </div>
        <div class="rift-layout">
          <div class="rift-list">${rows}</div>
          <div class="rift-detail" style="--t:${sel.color}">
            <div class="rift-sigil"><span>${sel.tier.toString().padStart(2, '0')}</span></div>
            <span class="eyebrow">DIFFICULTY ${sel.tier} / 10</span>
            <h3>${sel.name}</h3>
            <p>${sel.mod}。Boss：未央守望者。</p>
            <div class="rift-stat"><span>掉落装备等级</span><b>iLv.${sel.ilvl}</b></div>
            <div class="rift-stat"><span>敌人生命 / 攻击</span><b>×${sel.hpMult.toFixed(1)} / ×${sel.atkMult.toFixed(2)}</b></div>
            <div class="rift-stat"><span>经验倍率</span><b>×${sel.expMult.toFixed(1)}</b></div>
            <div class="rift-loot"><span class="q-epic">史诗</span><span class="q-mythic">神品</span><span class="q-immortal">仙品</span></div>
            <div class="modal-note">消耗通行证 ×1。Boss 必掉 2–4 件高品质装备。</div>
            <button class="btn btn-primary btn-block" data-action="start-rift" ${canEnter ? '' : 'disabled'}>
              ${save.tickets < 1 ? '缺少通行证' : '进入裂隙'} <em>→</em>
            </button>
          </div>
        </div>
      </div>`);
    this.bindRiftModal();
  }

  private bindRiftModal(): void {
    this.modalRoot.querySelectorAll<HTMLElement>('[data-tier]').forEach((el) => {
      el.addEventListener('click', () => {
        const tier = Number(el.dataset.tier);
        if (!Number.isFinite(tier)) return;
        this.selectedRiftTier = tier;
        this.openDungeon('rift', tier);
      });
    });
    this.modalRoot.querySelector('[data-action="start-rift"]')?.addEventListener('click', () => {
      this.closeModal();
      this.cb.startRun('rift', this.selectedRiftTier);
    });
  }

  /* ============================== 背包 / 角色 ============================== */

  openInventory(selectedUid?: string): void {
    const save = this.requireSave();
    if (selectedUid) this.invSelected = selectedUid;
    if (!this.invSelected || !findItem(save, this.invSelected)) {
      this.invSelected = save.bag[0]?.uid ?? SLOTS.map((s) => save.equipped[s.id]).find(Boolean)?.uid ?? null;
    }
    const stats = totalStats(save);
    const exp = expProgress(save);
    const cls = CLASSES[save.classId];
    const eq = SLOTS.map((slot) => {
      const item = save.equipped[slot.id];
      const selected = item && item.uid === this.invSelected;
      return `
        <button class="equip-slot ${item ? `q-${item.quality}` : 'empty'} ${selected ? 'selected' : ''}"
          data-action="${item ? 'select-item' : 'none'}" ${item ? `data-uid="${item.uid}"` : ''} data-slot="${slot.id}">
          <span class="slot-glyph">${slot.glyph}</span>
          <span class="slot-label">${slot.name}</span>
          ${item ? `<b>${itemDisplayName(item)}</b><small>iLv.${item.ilvl} · +${item.enhance}</small>` : '<small class="dim">空</small>'}
        </button>`;
    }).join('');
    const filters: { id: 'all' | SlotId; label: string }[] = [{ id: 'all', label: '全部' }, ...SLOTS.map((s) => ({ id: s.id, label: s.name }))];
    const filtered = this.invFilter === 'all' ? save.bag : save.bag.filter((i) => i.slot === this.invFilter);
    const selected = this.invSelected ? findItem(save, this.invSelected) : null;
    const detail = selected ? this.itemDetailHtml(selected.item, selected.equipped) : '';
    const grid = filtered.length
      ? filtered.map((item) => itemCard(item, false, item.uid === this.invSelected, true)).join('')
      : `<div class="empty-bag"><span>◈</span><b>没有符合条件的装备</b><small>去副本里捡点东西回来。</small></div>`;

    this.openModal(`
      <div class="modal inventory-modal">
        <button class="modal-close" data-action="close">×</button>
        <div class="modal-kicker">LOADOUT // 义体仓库</div>
        <div class="inv-head">
          <div><h2>${cls.name} <span>LV.${save.level}</span></h2><p>${cls.title} · 战力 ${powerOf(stats, save.classId).toLocaleString()}</p></div>
          <div class="inv-res">
            <span>₡ ${save.credits}</span><span>◆ ${save.cores}</span><span>▣ ${save.tickets}</span>
          </div>
        </div>
        <div class="inv-layout">
          <section class="inv-equip">
            <div class="subhead">装备槽位</div>
            <div class="equip-grid">${eq}</div>
            <div class="subhead">属性面板</div>
            <div class="stat-panel">
              ${this.statPanelHtml(stats)}
            </div>
            <div class="exp-line inv-exp">
              <span>Lv.${save.level}</span>
              <div class="bar exp"><i style="width:${exp.pct * 100}%"></i></div>
              <small>${exp.have}/${exp.need}</small>
            </div>
          </section>
          <section class="inv-bag">
            <div class="bag-toolbar">
              <div class="filter-row">
                ${filters.map((f) => `<button class="filter ${this.invFilter === f.id ? 'active' : ''}" data-action="filter" data-filter="${f.id}">${f.label}</button>`).join('')}
              </div>
              <div class="bag-tools">
                <button class="mini-btn" data-action="sort">整理</button>
                <button class="mini-btn danger" data-action="salvage-low">分解白/蓝</button>
              </div>
            </div>
            <div class="bag-count">${save.bag.length} / ${BAG_SIZE}</div>
            <div class="bag-grid">${grid}</div>
          </section>
          <aside class="inv-detail">${detail}</aside>
        </div>
      </div>`);
    this.bindInventory();
  }

  private statPanelHtml(stats: PlayerStats): string {
    const cls = this.requireSave();
    const main = CLASSES[cls.classId].main;
    const rows: [string, string][] = [
      ['攻击力', `${Math.round(stats.atk)}`],
      ['生命上限', `${stats.maxHp}`],
      ['力量', `${Math.round(stats.str)}`],
      ['智力', `${Math.round(stats.int)}`],
      ['攻击速度', `${stats.aspd.toFixed(2)}`],
      ['释放速度', `${stats.castSpd.toFixed(2)}`],
      ['物理防御', `${stats.pdef}`],
      ['魔法防御', `${stats.mdef}`],
      ['暴击率', pct(stats.crit)],
      ['暴击伤害', pct(stats.critDmg)],
      ['移动速度', `${stats.moveSpd}`],
      [`${main === 'str' ? '力量' : '智力'}增伤`, pct(mainStatBonus(stats, cls.classId) - 1)],
      ['额外伤害', pct(stats.dmgPct)],
    ];
    return rows.map(([k, v]) => `<div class="stat-row"><span>${k}</span><b>${v}</b></div>`).join('');
  }

  private itemDetailHtml(item: Item, equipped: boolean): string {
    const save = this.requireSave();
    const slot = SLOT_BY_ID[item.slot];
    const compare = !equipped ? save.equipped[item.slot] : null;
    const q = QUALITIES[item.quality];
    const special = item.enhance >= 10 ? SPECIAL_10[item.slot] : null;
    const m5 = item.enhance >= 5 ? MILESTONE_5[item.slot] : null;
    const next = item.enhance < MAX_ENHANCE ? itemStats({ ...item, enhance: item.enhance + 1 }) : null;
    return `
      <div class="detail-card q-${item.quality}">
        <div class="detail-glow"></div>
        <div class="detail-top">
          ${qualityBadge(item.quality)}
          <span class="detail-slot">${slot.name} · iLv.${item.ilvl}</span>
        </div>
        <h3>${itemDisplayName(item)}</h3>
        <div class="detail-enhance">强化 <b>+${item.enhance}</b><span>${q.flavor}级义体</span></div>
        <div class="detail-stats">${itemStatsRows(item, compare)}</div>
        ${m5 ? `<div class="awaken-line"><span>+5 觉醒</span><b>${m5.label}</b><em>${m5.desc}</em></div>` : ''}
        ${special ? `<div class="awaken-line special"><span>+10 专属</span><b>${special.label}</b><em>${special.desc}</em></div>` : ''}
        ${next ? `<div class="next-peek">下一级预览：${this.statDeltaHtml(item, { ...item, enhance: item.enhance + 1 })}</div>` : ''}
        <div class="detail-actions">
          ${equipped
            ? `<button class="btn btn-ghost" data-action="unequip" data-uid="${item.uid}">卸下</button>`
            : `<button class="btn btn-primary" data-action="equip" data-uid="${item.uid}">装备</button>`}
          <button class="btn btn-cyan" data-action="open-forge" data-uid="${item.uid}">前往强化</button>
          ${equipped ? '' : `<button class="btn btn-danger" data-action="salvage" data-uid="${item.uid}">分解 +${salvageValue(item)}₡</button>`}
        </div>
        <div class="detail-hint">${compare ? `对比当前装备：${itemBaseName(compare)} +${compare.enhance}` : '该部位暂无对比装备'}</div>
      </div>`;
  }

  private statDeltaHtml(from: Item, to: Item): string {
    const a = itemStats(from);
    const b = itemStats(to);
    const keys: StatKey[] = ['atk', 'hp', 'str', 'int', 'pdef', 'mdef', 'aspd', 'castSpd', 'crit', 'critDmg', 'moveSpd', 'hpPct', 'dmgPct'];
    return keys
      .filter((k) => Math.abs((b[k] ?? 0) - (a[k] ?? 0)) > 0.00001)
      .slice(0, 4)
      .map((k) => `<span>${STAT_LABEL[k]} <b>${formatStat(k, b[k] ?? 0)}</b></span>`)
      .join('');
  }

  private bindInventory(): void {
    this.modalRoot.querySelectorAll<HTMLElement>('[data-action]').forEach((el) => {
      const action = el.dataset.action;
      if (!action || action === 'close' || action === 'none') return;
      el.addEventListener('click', (ev) => {
        ev.stopPropagation();
        if (action === 'select-item') {
          this.invSelected = el.dataset.uid ?? null;
          this.openInventory();
        } else if (action === 'filter') {
          this.invFilter = (el.dataset.filter as 'all' | SlotId) ?? 'all';
          this.openInventory();
        } else if (action === 'sort') {
          const save = this.requireSave();
          sortBag(save);
          this.cb.save();
          this.openInventory();
        } else if (action === 'salvage-low') {
          const save = this.requireSave();
          const res = salvageBelowPurple(save);
          this.cb.save();
          this.toast('分解完成', `分解 ${res.count} 件装备，获得 ${res.credits} 信用点`, '#8fffe3');
          this.openInventory();
          this.updateHub();
        } else if (action === 'equip') {
          const save = this.requireSave();
          const old = equipItem(save, el.dataset.uid ?? '');
          if (old) this.toast('已更换装备', `${itemDisplayName(old)} 已放回仓库`, '#69e6ff');
          this.cb.save();
          this.openInventory(el.dataset.uid);
          this.updateHub();
        } else if (action === 'unequip') {
          const save = this.requireSave();
          const found = el.dataset.uid ? findItem(save, el.dataset.uid) : null;
          if (found && unequipItem(save, found.slot)) {
            this.cb.save();
            this.openInventory();
            this.updateHub();
          }
        } else if (action === 'salvage') {
          const save = this.requireSave();
          const uid = el.dataset.uid ?? '';
          const item = findItem(save, uid)?.item;
          const value = salvageItem(save, uid);
          if (item && value !== null) {
            this.invSelected = save.bag[0]?.uid ?? null;
            this.cb.save();
            this.toast('已分解', `${itemBaseName(item)} → ${value} 信用点`, '#ffcf6b');
            this.openInventory();
            this.updateHub();
          }
        } else if (action === 'open-forge') {
          this.openForge(el.dataset.uid);
        }
      });
    });
  }

  /* ============================== 锻刀 ============================== */

  openForge(uid?: string, keepResult = false): void {
    const save = this.requireSave();
    const items = allItems(save).sort((a, b) => b.enhance - a.enhance || qualityIndex(b.quality) - qualityIndex(a.quality));
    if (uid) this.forgeUid = uid;
    if (!this.forgeUid || !findItem(save, this.forgeUid)) this.forgeUid = items[0]?.uid ?? null;
    if (!keepResult) {
      this.forgeMode = 'ready';
      this.forgeResult = null;
    }
    const selected = this.forgeUid ? findItem(save, this.forgeUid) : null;
    const list = items.map((item) => {
      const equipped = findItem(save, item.uid)?.equipped ?? false;
      return itemCard(item, equipped, item.uid === this.forgeUid, true);
    }).join('');
    const detail = selected ? this.forgeDetailHtml(selected.item, selected.equipped) : '<div class="empty-bag"><span>锻</span><b>没有可强化的装备</b><small>先从副本里带点东西回来。</small></div>';
    this.openModal(`
      <div class="modal forge-modal ${this.forgeResult ? `forge-result-${this.forgeResult.tone}` : ''}">
        <button class="modal-close" data-action="close">×</button>
        <div class="modal-kicker">FORGE // 锻刀师 · 熔</div>
        <div class="forge-head">
          <div><h2>锻刀工坊</h2><p>“火焰不会骗人。手会。”</p></div>
          <div class="forge-res"><span>₡ ${save.credits}</span><span>◆ ${save.cores}</span><span>◈ 保险栓 ${save.protection}</span></div>
        </div>
        <div class="forge-layout">
          <aside class="forge-list">
            <div class="subhead">选择装备</div>
            <div class="forge-items">${list || '<p class="dim">仓库为空</p>'}</div>
          </aside>
          <section class="forge-stage">
            <div class="forge-visual" id="forge-visual">
              <div class="forge-ring"></div>
              <div class="forge-anvil"><span></span></div>
              <div class="forge-work"><i>${selected ? SLOT_BY_ID[selected.item.slot].glyph : '刃'}</i></div>
              <div class="forge-hammer"></div>
              <div class="forge-impact"></div>
              <div class="forge-sparks">${Array.from({ length: 14 }, (_, i) => `<i style="--i:${i}"></i>`).join('')}</div>
              <div class="forge-heat"></div>
            </div>
            <div class="enhance-track">
              ${Array.from({ length: MAX_ENHANCE }, (_, i) => {
                const lv = i + 1;
                const item = selected?.item;
                const done = item ? item.enhance >= lv : false;
                const current = item ? item.enhance === lv : false;
                const milestone = lv === 5 || lv === 10;
                return `<span class="node ${done ? 'done' : ''} ${current ? 'current' : ''} ${milestone ? 'milestone' : ''}" title="${milestone ? (lv === 5 ? '觉醒 +5' : '专属 +10') : `+${lv}`}">${lv}</span>`;
              }).join('')}
            </div>
          </section>
          <aside class="forge-detail">${detail}</aside>
        </div>
      </div>`);
    const stage = this.modalRoot.querySelector<HTMLElement>('.forge-stage');
    if (stage && selected) stage.insertAdjacentHTML('beforeend', this.forgeActionHtml(selected.item, selected.equipped));
    this.bindForge();
  }

  private forgeActionHtml(item: Item, equipped: boolean): string {
    if (item.enhance >= MAX_ENHANCE) {
      return `<div class="forge-result good"><b>已达强化上限 +10</b><span>专属词条与特效已完全解放。后续版本开放更高上限。</span></div>`;
    }
    const cost = enhanceCost(item);
    const dangerous = isDangerous(item);
    const rate = Math.round(enhanceSuccessRate(item) * 100);
    const resultBanner = this.forgeMode === 'result' && this.forgeResult
      ? `<div class="forge-result ${this.forgeResult.tone} forge-inline"><b>${this.forgeResult.text}</b><span>${this.forgeResult.detail}</span></div>`
      : '';
    return `
      ${resultBanner}
      <div class="forge-mini hammer-mode">
        <div class="mini-head">
          <span>锤击锻造 · 每次落锤消耗材料</span>
          <b>目标 +${item.enhance + 1}</b>
        </div>
        <div class="forge-rate">
          <span>成功率 <b>${rate}%</b></span>
          <span class="rate-bar"><i style="width:${rate}%"></i></span>
          ${dangerous ? '<em class="danger-text">+8 以上失败会碎裂</em>' : '<em class="safe-text">+8 前失败不碎</em>'}
        </div>
        <div class="forge-cost">
          <span>消耗：<b>₡ ${cost.credits}</b> · <b>◆ ${cost.cores}</b></span>
          <span class="forge-hit-tip">点击锤子 / 按 Space 落锤</span>
        </div>
        <div class="forge-actions">
          <button class="btn btn-primary hammer-btn" data-action="strike">🔨 挥锤强化 <em>SPACE</em></button>
          ${dangerous ? `<label class="protect-check ${this.requireSave().protection > 0 ? '' : 'disabled'}">
            <input type="checkbox" id="use-protection" ${this.forgeUseProtection && this.requireSave().protection > 0 ? 'checked' : ''} ${this.requireSave().protection > 0 ? '' : 'disabled'}>
            <span>使用锻火保险栓 <b>◈ ${this.requireSave().protection}</b></span>
          </label>` : ''}
        </div>
      </div>`;
  }

  private forgeDetailHtml(item: Item, equipped: boolean): string {
    const save = this.requireSave();
    const next: Item = { ...item, enhance: Math.min(MAX_ENHANCE, item.enhance + 1) };
    const current = itemStats(item);
    const after = itemStats(next);
    const cost = enhanceCost(item);
    const dangerous = isDangerous(item);
    const m5 = item.enhance >= 5 ? MILESTONE_5[item.slot] : null;
    const special = item.enhance >= 10 ? SPECIAL_10[item.slot] : null;
    return `
      <div class="detail-card q-${item.quality}">
        <div class="detail-glow"></div>
        <div class="detail-top">${qualityBadge(item.quality)}<span class="detail-slot">${SLOT_BY_ID[item.slot].name} · ${equipped ? '已装备' : '仓库'}</span></div>
        <h3>${itemDisplayName(item)}</h3>
        <div class="detail-enhance">强化 <b>+${item.enhance}</b><span>iLv.${item.ilvl}</span></div>
        <div class="forge-preview">
          ${this.forgePreviewRows(current, after, Object.keys(after) as StatKey[])}
        </div>
        ${m5 ? `<div class="awaken-line"><span>+5 觉醒</span><b>${m5.label}</b><em>${m5.desc}</em></div>` : ''}
        ${special ? `<div class="awaken-line special"><span>+10 专属</span><b>${special.label}</b><em>${special.desc}</em></div>` : '<div class="awaken-line locked"><span>+10 解锁</span><b>专属词条</b><em>强化到 +10 后觉醒更强属性与战斗特效。</em></div>'}
        <div class="forge-risk ${dangerous ? 'danger' : 'safe'}">
          <span>${dangerous ? '危险等级：高' : '安全区间'}</span>
          <p>${dangerous ? '失败会消耗材料，且装备有概率碎裂。可使用锻火保险栓抵消。' : '强化失败只消耗材料，装备不会损坏。'}</p>
        </div>
        <div class="forge-cost-line"><span>本次消耗</span><b>₡ ${cost.credits}</b><b>◆ ${cost.cores}</b></div>
      </div>`;
  }

  private forgePreviewRows(current: ItemStats, after: ItemStats, keys: StatKey[]): string {
    return keys
      .filter((k) => (after[k] ?? 0) > 0)
      .map((k) => {
        const a = current[k] ?? 0;
        const b = after[k] ?? 0;
        return `<div class="stat-row"><span>${STAT_LABEL[k]}</span><b>${formatStat(k, b)}</b>${Math.abs(b - a) > 0.00001 ? `<em class="up">+${STAT_PERCENT[k] ? ((b - a) * 100).toFixed(1) + '%' : Math.round(b - a)}</em>` : ''}</div>`;
      })
      .join('');
  }

  private bindForge(): void {
    this.unbindForgeKey();
    this.modalRoot.querySelectorAll<HTMLElement>('[data-action="select-item"]').forEach((el) => {
      el.addEventListener('click', () => {
        this.forgeUid = el.dataset.uid ?? null;
        this.openForge();
      });
    });
    const strike = this.modalRoot.querySelector<HTMLElement>('[data-action="strike"]');
    strike?.addEventListener('click', () => this.strikeForge());
    const protect = this.modalRoot.querySelector<HTMLInputElement>('#use-protection');
    protect?.addEventListener('change', () => {
      this.forgeUseProtection = Boolean(protect.checked);
    });
    this.forgeKeyHandler = (ev: KeyboardEvent) => {
      if (ev.code === 'Space' && this.modalRoot.querySelector('.forge-modal')) {
        ev.preventDefault();
        this.strikeForge();
      }
    };
    window.addEventListener('keydown', this.forgeKeyHandler);
  }

  private unbindForgeKey(): void {
    if (this.forgeKeyHandler) {
      window.removeEventListener('keydown', this.forgeKeyHandler);
      this.forgeKeyHandler = null;
    }
  }

  private strikeForge(): void {
    if (this.forgeBusy) return;
    const save = this.requireSave();
    if (!this.forgeUid) return;
    const uid = this.forgeUid;
    const found = findItem(save, uid);
    if (!found) return;
    const item = found.item;
    if (item.enhance >= MAX_ENHANCE) return;
    const cost = enhanceCost(item);
    if (save.credits < cost.credits) {
      this.toast('信用点不足', `本次需要 ₡${cost.credits}`, '#ff6b7f');
      return;
    }
    if (save.cores < cost.cores) {
      this.toast('强化核心不足', `本次需要 ◆${cost.cores}`, '#ff6b7f');
      return;
    }
    const protect = this.modalRoot.querySelector<HTMLInputElement>('#use-protection');
    const useProtection = Boolean(protect?.checked) && save.protection > 0;
    const rate = enhanceSuccessRate(item);
    this.forgeBusy = true;
    const visual = this.modalRoot.querySelector<HTMLElement>('#forge-visual');
    visual?.classList.add('striking');
    const button = this.modalRoot.querySelector<HTMLButtonElement>('[data-action="strike"]');
    if (button) {
      button.disabled = true;
      button.textContent = '锤击中…';
    }
    this.playForgeSound('hammerStrike');
    window.setTimeout(() => {
      if (!this.modalRoot.querySelector('.forge-modal')) {
        this.forgeBusy = false;
        return;
      }
      this.forgeBusy = false;
      const success = Math.random() < rate;
      const result = doEnhance(save, uid!, success, false, useProtection);
      this.forgeMode = 'result';
      if (!result.ok) {
        this.forgeResult = { text: '无法锻打', tone: 'warn', detail: result.reason ?? '条件不足' };
        this.cb.save();
        this.updateHub();
        this.openForge(uid ?? undefined, true);
        return;
      }
      if (result.success) {
        const lv = result.to;
        let detail = `装备提升至 +${lv} · 成功率 ${Math.round(rate * 100)}%`;
        if (lv === 5) detail += ' · 觉醒 +5 词条';
        if (lv === 10) detail += ' · 解放 +10 专属特效';
        this.forgeResult = { text: `锤击成功 → +${lv}`, tone: 'good', detail };
        this.toast('锤击成功', `${itemBaseName(item)} → +${lv}`, '#8fffe3');
        this.playForgeSound('enhanceSuccess');
        if (lv === 5 || lv === 10) this.toast('锻造突破', `${itemBaseName(item)} 达到 +${lv}`, '#ffd36b');
      } else if (result.destroyed) {
        this.forgeResult = { text: '装备碎裂', tone: 'bad', detail: '锤击失败，义体结构崩解。' };
        this.toast('锤击失败', `${itemBaseName(item)} 已碎裂`, '#ff4f6e');
        this.playForgeSound('break');
        this.toast('装备碎裂', `${itemBaseName(item)} 已损毁`, '#ff4f6e');
        this.forgeUid = allItems(save).find((i) => i.uid !== item.uid)?.uid ?? null;
      } else if (result.protectionUsed) {
        this.forgeResult = { text: '锤击失败，保险栓触发', tone: 'warn', detail: '装备完好，材料已消耗。' };
        this.toast('锤击失败', '锻火保险栓已触发，装备完好', '#ffcf6b');
        this.playForgeSound('enhanceFail');
      } else {
        this.forgeResult = { text: '锤击失败', tone: 'bad', detail: `成功率 ${Math.round(rate * 100)}%，材料已消耗，装备无损。` };
        this.toast('锤击失败', `成功率 ${Math.round(rate * 100)}%，装备无损`, '#ff6b7f');
        this.playForgeSound('enhanceFail');
      }
      this.forgeUseProtection = false;
      this.cb.save();
      this.updateHub();
      this.openForge(this.forgeUid ?? undefined, true);
    }, 620);
  }

  private playForgeSound(name: string): void {
    // 由主循环的 Sfx 播放，UI 通过自定义事件转交，避免直接依赖音频实例。
    window.dispatchEvent(new CustomEvent('neon-sfx', { detail: name }));
  }

  /* ============================== 商店 ============================== */

  openShop(): void {
    const save = this.requireSave();
    const owned = (id: string): number => {
      if (id === 'revive') return save.reviveCoins;
      if (id === 'heal') return save.potions.heal;
      if (id === 'overclock') return save.potions.overclock;
      if (id === 'protection') return save.protection;
      return 0;
    };
    const cards = SHOP_ITEMS.map((s) => `
      <article class="shop-card" style="--s:${s.id === 'revive' ? '#7dffe1' : s.id === 'heal' ? '#6ee8ff' : s.id === 'overclock' ? '#ffd36b' : '#ff8a5c'}">
        <div class="shop-glyph">${s.glyph}</div>
        <div class="shop-copy"><h3>${s.name}</h3><p>${s.desc}</p><small>${s.detail}</small></div>
        <div class="shop-buy">
          <span class="owned">持有 ${owned(s.id)}</span>
          <button class="btn btn-buy" data-action="buy" data-id="${s.id}">₡ ${s.price}</button>
        </div>
      </article>`).join('');
    this.openModal(`
      <div class="modal shop-modal">
        <button class="modal-close" data-action="close">×</button>
        <div class="modal-kicker">NIGHT MARKET // 霓虹当铺</div>
        <div class="shop-head">
          <div><h2>霓虹当铺</h2><p>“命只有一条，但可以分期付款。”</p></div>
          <div class="shop-wallet">₡ <b>${save.credits}</b></div>
        </div>
        <div class="shop-list">${cards}</div>
        <div class="modal-note">强化核心只能从副本掉落。这里卖的是让你活着把核心带回来的东西。</div>
      </div>`);
    this.modalRoot.querySelectorAll<HTMLElement>('[data-action="buy"]').forEach((el) => {
      el.addEventListener('click', () => {
        const id = el.dataset.id ?? '';
        const res = buyShopItem(save, id);
        if (!res.ok) {
          this.playClick();
          this.toast('无法购买', res.reason ?? '条件不足', '#ff6b7f');
          return;
        }
        this.cb.save();
        this.playForgeSound('pickup');
        this.updateHub();
        this.openShop();
        this.toast('购买成功', SHOP_ITEMS.find((s) => s.id === id)?.name ?? '', '#8fffe3');
      });
    });
  }

  /* ============================== 设置 ============================== */

  openSettings(fromPause = false): void {
    this.settingsFromPause = fromPause;
    const save = this.requireSave();
    const s = save.settings;
    const toggles: [keyof typeof s, string, string][] = [
      ['sfx', '打击音效', '攻击、技能、掉落与锻造反馈'],
      ['music', '氛围音乐', '低音量合成器背景循环'],
      ['damageNumbers', '伤害数字', '关闭后画面更干净'],
      ['autoSalvage', '自动分解白/蓝', '刷图时自动换成信用点'],
      ['touchControls', '显示触屏按键', '平板 / 触屏设备'],
    ];
    const rows = toggles
      .map(([key, name, desc]) => `<div class="setting-row"><div><b>${name}</b><small>${desc}</small></div><button class="switch ${s[key] ? 'on' : ''}" data-action="toggle" data-key="${key}"><i></i></button></div>`)
      .join('');
    this.openModal(`
      <div class="modal settings-modal">
        <button class="modal-close" data-action="close">×</button>
        <div class="modal-kicker">SYSTEM // 设置</div>
        <h2>系统设置</h2>
        <div class="settings-list">${rows}</div>
        <div class="settings-info">
          <div><span>存档</span><b>${this.cb.platformKind === 'steam' ? '本地文件 · Steam Cloud' : '浏览器本地 · 自动保存'}</b></div>
          <div><span>职业</span><b>${CLASSES[save.classId].name}</b></div>
          <div><span>版本</span><b>${this.cb.gameVersion} · 双副本</b></div>
        </div>
        <div class="setting-row">
          <div><b>显示模式</b><small>全屏可以获得更大的战斗视野</small></div>
          <button class="btn btn-ghost mini-wide" data-action="fullscreen">${this.cb.isFullscreen() ? '退出全屏' : '进入全屏'}</button>
        </div>
        <div class="setting-row">
          <div><b>存档备份</b><small>导出成一段文本，换设备 / 换文件都能恢复</small></div>
          <button class="btn btn-cyan mini-wide" data-action="export-save">导出存档</button>
        </div>
        <div class="setting-row">
          <div><b>导入存档</b><small>粘贴之前导出的文本，覆盖当前进度</small></div>
          <button class="btn btn-ghost mini-wide" data-action="import-save">导入存档</button>
        </div>
        ${this.cb.canQuit ? `<div class="setting-row"><div><b>退出游戏</b><small>保存后关闭程序</small></div><button class="btn btn-ghost mini-wide" data-action="quit">退出</button></div>` : ''}
        <div class="danger-zone">
          <div><b>重置存档</b><small>清空角色、装备、进度与设置。不可恢复。</small></div>
          <button class="btn btn-danger" data-action="reset">${this.resetArmed ? '再次点击确认清空' : '清空存档'}</button>
        </div>
      </div>`);
    this.modalRoot.querySelectorAll<HTMLElement>('[data-action="toggle"]').forEach((el) => {
      el.addEventListener('click', () => {
        const key = el.dataset.key as keyof typeof s;
        if (!key) return;
        const current = save.settings[key];
        if (typeof current === 'boolean') save.settings[key] = !current;
        this.cb.save();
        this.cb.settingsChanged();
        this.applyTouchMode();
        this.openSettings();
      });
    });
    this.modalRoot.querySelector<HTMLElement>('[data-action="fullscreen"]')?.addEventListener('click', () => {
      this.cb.toggleFullscreen();
      window.setTimeout(() => this.openSettings(this.settingsFromPause), 120);
    });
    this.modalRoot.querySelector<HTMLElement>('[data-action="export-save"]')?.addEventListener('click', () => {
      this.openSaveTransfer('export');
    });
    this.modalRoot.querySelector<HTMLElement>('[data-action="import-save"]')?.addEventListener('click', () => {
      this.openSaveTransfer('import');
    });
    this.modalRoot.querySelector<HTMLElement>('[data-action="quit"]')?.addEventListener('click', () => {
      this.cb.save();
      this.cb.quit();
    });
    this.modalRoot.querySelector<HTMLElement>('[data-action="reset"]')?.addEventListener('click', () => {
      if (!this.resetArmed) {
        this.resetArmed = true;
        this.openSettings();
        return;
      }
      clearSave();
      this.cb.resetSave();
    });
    this.modalRoot.querySelector<HTMLElement>('[data-action="close"]')?.addEventListener('click', () => {
      this.resetArmed = false;
      const fromPause = this.settingsFromPause;
      this.settingsFromPause = false;
      this.closeModal();
      if (fromPause) this.showPause();
    });
  }

  /** 存档导出 / 导入面板 */
  openSaveTransfer(mode: 'export' | 'import'): void {
    const fromPause = this.settingsFromPause;
    if (mode === 'export') {
      const text = this.cb.exportSaveText();
      this.openModal(`
        <div class="modal save-modal">
          <button class="modal-close" data-action="close">×</button>
          <div class="modal-kicker">SAVE // 存档导出</div>
          <h2>你的存档</h2>
          <p>把下面整段文字复制保存好。换设备、换文件、清缓存后都能用它恢复进度。</p>
          <textarea id="save-text" class="save-text" readonly>${text}</textarea>
          <div class="save-actions">
            <button class="btn btn-primary" data-action="copy-save">复制到剪贴板</button>
            <button class="btn btn-ghost" data-action="back">返回设置</button>
          </div>
          <div class="modal-note">这段文本包含你全部的装备、等级与进度，不要发给你不信任的人。</div>
        </div>`);
      const area = this.modalRoot.querySelector<HTMLTextAreaElement>('#save-text');
      this.modalRoot.querySelector<HTMLElement>('[data-action="copy-save"]')?.addEventListener('click', () => {
        const value = area?.value ?? '';
        const done = () => this.toast('已复制', '存档文本已复制到剪贴板', '#8fffe3');
        if (navigator.clipboard?.writeText) {
          navigator.clipboard.writeText(value).then(done).catch(() => {
            area?.select();
            document.execCommand('copy');
            done();
          });
        } else {
          area?.select();
          document.execCommand('copy');
          done();
        }
      });
    } else {
      this.openModal(`
        <div class="modal save-modal">
          <button class="modal-close" data-action="close">×</button>
          <div class="modal-kicker">SAVE // 存档导入</div>
          <h2>导入存档</h2>
          <p>粘贴之前导出的那段文字，确认后会覆盖当前进度。</p>
          <textarea id="save-text" class="save-text" placeholder="NEONWEIYANG2...."></textarea>
          <div class="save-actions">
            <button class="btn btn-primary" data-action="apply-save">覆盖并导入</button>
            <button class="btn btn-ghost" data-action="back">返回设置</button>
          </div>
          <div class="modal-note">导入前建议先导出当前存档做备份，导入不可撤销。</div>
        </div>`);
      const area = this.modalRoot.querySelector<HTMLTextAreaElement>('#save-text');
      this.modalRoot.querySelector<HTMLElement>('[data-action="apply-save"]')?.addEventListener('click', () => {
        const text = area?.value ?? '';
        if (!text.trim()) {
          this.toast('没有内容', '请先粘贴存档文本', '#ff6b7f');
          return;
        }
        const res = this.cb.importSaveText(text);
        if (!res.ok) {
          this.toast('导入失败', res.reason ?? '存档无法识别', '#ff6b7f');
          return;
        }
        // importSaveText 内部已重建存档并回到主城
      });
    }
    this.modalRoot.querySelector<HTMLElement>('[data-action="back"]')?.addEventListener('click', () => {
      this.openSettings(fromPause);
    });
  }

  /* ============================== 战斗 HUD ============================== */

  showBattle(classId: ClassId, dungeon: DungeonId, tier: number, playerLevel: number): void {
    const cls = CLASSES[classId];
    const skills = allSkills(classId);
    const buttons = skills
      .map((s, i) => {
        const locked = playerLevel < s.unlock;
        return `<button class="skill-btn ${locked ? 'locked' : ''}" data-skill="${i}" style="--s:${s.color}" title="${s.name}：${s.desc}">
          <span class="skill-glyph">${locked ? '🔒' : s.glyph}</span>
          <span class="skill-key">${KEY_LABELS[i]}</span>
          <span class="skill-cd"></span>
          <span class="skill-cdtext"></span>
          <span class="skill-lock">${locked ? `Lv.${s.unlock}` : ''}</span>
          <span class="skill-name">${s.name}</span>
        </button>`;
      })
      .join('');
    document.body.classList.add('in-battle');
    document.body.classList.remove('in-select');
    this.root.innerHTML = `
      <div class="screen battle-screen">
        <canvas id="battle-canvas" class="battle-canvas"></canvas>
        <div class="battle-hud">
          <div class="battle-top-left">
            <div class="battle-location"><span>${dungeon === 'd1' ? 'NEON-01' : `RIFT-∞ / T${tier}`}</span><b>${dungeon === 'd1' ? '霓虹废巷' : riftTier(tier).name}</b></div>
            <div class="battle-meta"><span id="battle-wave">第 1 波</span><i></i><span id="battle-time">00:00</span></div>
            <div class="battle-log" id="battle-log"></div>
          </div>
          <div class="battle-top-right">
            <button class="hud-icon" data-battle-act="pause" title="暂停 (Esc)">Ⅱ</button>
          </div>
          <div class="battle-bottom-left">
            <div class="player-plate">
              <div class="plate-name"><span class="plate-role">${cls.role}</span><b>${cls.name}</b><em>Lv.${playerLevel}</em></div>
              <div class="hp-bar big"><i id="hud-hp"></i><span id="hud-shield"></span><b id="hud-hp-text">100 / 100</b></div>
              <div class="hud-buffs"><span class="combo-chip" id="hud-combo">连击 1A</span><span class="buff-chip" id="hud-buff"></span></div>
            </div>
            <div class="hud-consumables">
              <button class="consume-btn" data-battle-act="heal"><span>H</span><b>修复剂</b><em id="hud-heal">×0</em></button>
              <button class="consume-btn" data-battle-act="overclock"><span>G</span><b>超频剂</b><em id="hud-overclock">×0</em></button>
            </div>
          </div>
          <div class="joystick-wrap">
            <div class="joystick" id="joystick"><div class="stick" id="stick"></div><span class="joy-ring"></span></div>
            <small>移动</small>
          </div>
          <div class="battle-controls">
            <div class="action-pad">
              <button class="act-btn dodge" data-battle-act="dodge"><span>SPACE</span><b>闪避</b></button>
              <button class="act-btn attack" data-battle-act="attack"><span>J / 左键</span><b>攻击</b></button>
              <div class="skill-pad">${buttons}</div>
            </div>
          </div>
          <div class="battle-help">
            <span><kbd>WASD</kbd> 移动</span><span><kbd>左键 / J</kbd> 普攻</span><span><kbd>Space</kbd> 闪避</span><span><kbd>Esc</kbd> 暂停</span>
          </div>
        </div>
      </div>`;
    // 自动攻击按住态绑定在 main 通过 data-battle-act 处理
    this.updateTouchClass();
  }

  private lastCombo = 0;

  updateBattle(battle: Battle): void {
    const hp = this.root.querySelector<HTMLElement>('#hud-hp');
    const shield = this.root.querySelector<HTMLElement>('#hud-shield');
    const hpText = this.root.querySelector<HTMLElement>('#hud-hp-text');
    const timer = this.root.querySelector<HTMLElement>('#battle-time');
    const wave = this.root.querySelector<HTMLElement>('#battle-wave');
    const heal = this.root.querySelector<HTMLElement>('#hud-heal');
    const overclock = this.root.querySelector<HTMLElement>('#hud-overclock');
    const buff = this.root.querySelector<HTMLElement>('#hud-buff');
    const combo = this.root.querySelector<HTMLElement>('#hud-combo');
    const save = this.save;
    if (!save) return;
    if (hp) hp.style.width = `${clampPct((battle.player.hp / battle.player.maxHp) * 100)}%`;
    if (shield) shield.style.width = `${clampPct((battle.player.shield / battle.player.maxHp) * 100)}%`;
    if (hpText) hpText.textContent = `${Math.ceil(battle.player.hp)} / ${battle.player.maxHp}`;
    if (timer) timer.textContent = fmtTime(battle.runTime * 1000);
    if (wave) wave.textContent = battle.phase === 'boss' || battle.phase === 'victory' ? 'BOSS' : `第 ${Math.max(1, battle.waveIndex + 1)} / ${battle.totalWaves} 波`;
    if (heal) heal.textContent = `×${save.potions.heal}`;
    if (overclock) overclock.textContent = `×${save.potions.overclock}`;
    if (combo) {
      const stage = Math.max(1, Math.min(3, battle.player.combo || 1));
      combo.textContent = `连击 ${stage}A`;
      combo.classList.toggle('active', battle.player.attackAnim > 0);
      if (this.lastCombo !== stage) {
        this.lastCombo = stage;
        combo.classList.remove('pop');
        void combo.offsetWidth;
        combo.classList.add('pop');
      }
    }
    if (buff) {
      const b = battle.player;
      const parts = [];
      if (b.shield > 0) parts.push('护盾');
      if (b.hasteT > 0) parts.push('加速');
      if (b.damageBuffT > 0) parts.push(`增伤 ${Math.round(b.damageBuffPct * 100)}%`);
      if (b.spinT > 0) parts.push('剑刃风暴');
      buff.textContent = parts.join(' · ');
      buff.classList.toggle('visible', parts.length > 0);
    }
    this.root.querySelectorAll<HTMLElement>('[data-skill]').forEach((el, index) => {
      const state = battle.skillState(index);
      el.classList.toggle('locked', !state.unlocked);
      el.classList.toggle('on-cd', state.cd > 0);
      const cd = el.querySelector<HTMLElement>('.skill-cd');
      if (cd) cd.style.height = `${clampPct((state.cd / state.max) * 100)}%`;
      const sub = el.querySelector<HTMLElement>('.skill-cdtext');
      if (sub) sub.textContent = state.cd > 0.1 ? Math.ceil(state.cd).toString() : '';
      const act = el.querySelector<HTMLElement>('.skill-lock');
      if (act && state.unlocked) act.textContent = '';
    });
    const healBtn = this.root.querySelector<HTMLElement>('[data-battle-act="heal"]');
    const ocBtn = this.root.querySelector<HTMLElement>('[data-battle-act="overclock"]');
    if (healBtn) healBtn.classList.toggle('disabled', save.potions.heal <= 0);
    if (ocBtn) ocBtn.classList.toggle('disabled', save.potions.overclock <= 0);
  }

  setTouchMove(nx: number, ny: number): void {
    const stick = this.root.querySelector<HTMLElement>('#stick');
    const joy = this.root.querySelector<HTMLElement>('#joystick');
    if (!stick || !joy) return;
    const rect = joy.getBoundingClientRect();
    const max = Math.max(24, rect.width * 0.38);
    const len = Math.hypot(nx, ny);
    const scale = len > 1 ? 1 / len : 1;
    const dx = nx * scale * max;
    const dy = ny * scale * max;
    stick.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
    joy.classList.toggle('active', len > 0.06);
  }

  battleLog(text: string, color = '#dceaff'): void {
    const log = this.root.querySelector<HTMLElement>('#battle-log');
    if (!log) return;
    const now = performance.now();
    if (now - this.lastLogAt < 60) return;
    this.lastLogAt = now;
    const line = document.createElement('div');
    line.className = 'log-line';
    line.style.color = color;
    line.textContent = text;
    log.prepend(line);
    while (log.childElementCount > 4) log.lastElementChild?.remove();
    window.setTimeout(() => line.classList.add('fade'), 2600);
    window.setTimeout(() => line.remove(), 3600);
  }

  setWave(wave: number, total: number): void {
    const el = this.root.querySelector<HTMLElement>('#battle-wave');
    if (el) el.textContent = `第 ${wave} / ${total} 波`;
  }

  /* ============================== 暂停 / 失败 / 结算 ============================== */

  showPause(): void {
    const save = this.save;
    if (!save) return;
    this.openModal(`
      <div class="modal pause-modal">
        <div class="modal-kicker">SYSTEM // PAUSED</div>
        <h2>战斗暂停</h2>
        <p class="pause-copy">义体冷却中。关闭页面不会丢失当前进度。</p>
        <div class="settings-info">
          <div><span>副本</span><b>${save.progress.d1Clears ? '进度已同步' : '进行中'}</b></div>
          <div><span>音效</span><b>${save.settings.sfx ? '开启' : '关闭'}</b></div>
          <div><span>操作</span><b>键鼠 / 触屏</b></div>
        </div>
        <div class="pause-actions">
          <button class="btn btn-primary" data-action="resume">继续战斗 <em>Esc</em></button>
          <button class="btn btn-ghost" data-action="settings">设置</button>
          <button class="btn btn-danger" data-action="leave">撤离副本</button>
        </div>
        <div class="modal-note">撤离会保留已经拾取的装备和资源，但会消耗本次裂隙门票。</div>
      </div>`);
    this.modalRoot.querySelector('[data-action="resume"]')?.addEventListener('click', () => {
      this.closeModal();
      this.cb.pause(false);
    });
    this.modalRoot.querySelector('[data-action="settings"]')?.addEventListener('click', () => {
      this.openSettings(true);
    });
    this.modalRoot.querySelector('[data-action="leave"]')?.addEventListener('click', () => {
      this.closeModal();
      this.cb.retreat();
    });
  }

  showDefeat(reviveCoins: number, credits: number): void {
    const canBuy = credits >= 120;
    this.openModal(`
      <div class="modal defeat-modal">
        <div class="defeat-glitch">CONNECTION LOST</div>
        <h2>义体停机</h2>
        <p class="defeat-copy">生命体征归零。霓虹还在闪，但和你没关系了。</p>
        <div class="defeat-res">
          <span>复活币 <b>${reviveCoins}</b></span>
          <span>信用点 <b>₡ ${credits}</b></span>
        </div>
        <div class="defeat-actions">
          <button class="btn btn-primary" data-action="revive" ${reviveCoins > 0 ? '' : 'disabled'}>使用复活币 <em>×1</em></button>
          ${reviveCoins <= 0 ? `<button class="btn btn-cyan" data-action="buy-revive" ${canBuy ? '' : 'disabled'}>紧急购买（₡120）</button>` : ''}
          <button class="btn btn-ghost" data-action="give-up">放弃本次副本</button>
        </div>
        <div class="modal-note">复活后恢复 60% 生命并获得 1.5 秒无敌。本次副本已获得的战利品会保留。</div>
      </div>`);
    this.modalRoot.querySelector('[data-action="revive"]')?.addEventListener('click', () => {
      this.closeModal();
      this.cb.revive();
    });
    this.modalRoot.querySelector('[data-action="buy-revive"]')?.addEventListener('click', () => {
      const save = this.requireSave();
      const res = buyShopItem(save, 'revive');
      if (!res.ok) {
        this.toast('购买失败', res.reason ?? '信用点不足', '#ff6b7f');
        return;
      }
      this.cb.save();
      this.playForgeSound('pickup');
      this.toast('紧急补给', '已购买复活币 ×1', '#7dffe1');
      this.showDefeat(this.requireSave().reviveCoins, this.requireSave().credits);
    });
    this.modalRoot.querySelector('[data-action="give-up"]')?.addEventListener('click', () => {
      this.closeModal();
      this.cb.finishDefeat();
    });
  }

  showResults(summary: RunSummary, save: SaveData, nextTierUnlocked: boolean): void {
    const win = summary.victory;
    const items = summary.items.length
      ? summary.items.map((item) => itemCard(item, false, false, false, false)).join('')
      : '<div class="empty-bag"><span>◈</span><b>这次什么都没捡到</b><small>下次记得把 Boss 打死。</small></div>';
    this.openModal(`
      <div class="modal result-modal ${win ? 'win' : 'lose'}">
        <div class="result-flare"></div>
        <div class="modal-kicker">${win ? 'MISSION COMPLETE' : 'MISSION FAILED'}</div>
        <h2>${win ? '副本已清' : '撤离记录'}</h2>
        <p class="result-sub">${win ? '街道暂时安静了。战利品已经装进你的义体。' : '你活着离开了。装备和资源保留。'}</p>
        <div class="result-stats">
          <div><span>用时</span><b>${fmtTime(summary.timeMs)}</b></div>
          <div><span>击杀</span><b>${summary.kills}</b></div>
          <div><span>经验</span><b>+${summary.exp}</b></div>
          <div><span>信用点</span><b>+${summary.credits}</b></div>
          <div><span>强化核心</span><b>+${summary.cores}</b></div>
          <div><span>通行证</span><b>+${summary.tickets}</b></div>
        </div>
        ${summary.levelsGained > 0 ? `<div class="level-up-banner">角色提升 ${summary.levelsGained} 级 · 现在 Lv.${save.level}</div>` : ''}
        ${nextTierUnlocked ? `<div class="unlock-banner">裂隙 T${save.progress.maxTierUnlocked} 已解锁</div>` : ''}
        <div class="result-loot">
          <div class="subhead">本次战利品 <span>${summary.items.length} 件</span></div>
          <div class="result-items">${items}</div>
        </div>
        <div class="modal-actions">
          <button class="btn btn-ghost" data-action="result-hub">返回夜城</button>
          <button class="btn btn-primary" data-action="result-retry">再战一次 <em>→</em></button>
        </div>
      </div>`);
    this.modalRoot.querySelector('[data-action="result-hub"]')?.addEventListener('click', () => {
      this.closeModal();
      this.cb.returnHub();
    });
    this.modalRoot.querySelector('[data-action="result-retry"]')?.addEventListener('click', () => {
      this.closeModal();
      this.cb.retryRun();
    });
  }

  /* ============================== 掉落演出 ============================== */

  showLootReveal(item: Item, onDone: () => void): void {
    window.clearTimeout(this.revealTimer);
    const q = QUALITIES[item.quality];
    const high = item.quality;
    const stats = itemStats(item);
    const rows = (['atk', 'hp', 'str', 'int', 'aspd', 'castSpd', 'crit', 'critDmg', 'pdef', 'mdef'] as StatKey[])
      .filter((k) => (stats[k] ?? 0) > 0)
      .slice(0, 4)
      .map((k) => `<span>${STAT_LABEL[k]} <b>${formatStat(k, stats[k] ?? 0)}</b></span>`)
      .join('');
    const special = item.enhance >= 10 ? SPECIAL_10[item.slot] : null;
    this.revealRoot.innerHTML = `
      <div class="loot-reveal-backdrop q-${item.quality}">
        <div class="loot-rays"></div>
        <div class="loot-particles">${Array.from({ length: high === 'immortal' ? 28 : 16 }, (_, i) => `<i style="--i:${i};--d:${(i % 7) * 0.08}s"></i>`).join('')}</div>
        <div class="loot-reveal-card q-${item.quality}">
          <div class="loot-kicker">${high === 'immortal' ? '仙品降临' : high === 'mythic' ? '神品掉落' : '史诗掉落'}</div>
          <div class="loot-quality">${q.name} · ${q.flavor}</div>
          <div class="loot-glyph">${SLOT_BY_ID[item.slot].glyph}</div>
          <h2>${itemDisplayName(item)}</h2>
          <div class="loot-meta">${SLOT_BY_ID[item.slot].name} · iLv.${item.ilvl} · 强化 +${item.enhance}</div>
          <div class="loot-stats">${rows}</div>
          ${special ? `<div class="loot-special">+10 专属 · ${special.label} — ${special.desc}</div>` : ''}
          <div class="loot-actions"><button class="btn btn-primary" data-action="loot-close">收入义体仓库 <em>→</em></button></div>
          <div class="loot-hint">点击任意位置继续</div>
        </div>
      </div>`;
    this.revealRoot.classList.add('show');
    const close = () => {
      if (!this.revealRoot.classList.contains('show')) return;
      window.clearTimeout(this.revealTimer);
      this.revealRoot.classList.remove('show');
      this.revealRoot.innerHTML = '';
      this.revealRoot.onclick = null;
      onDone();
    };
    this.revealRoot.querySelector('[data-action="loot-close"]')?.addEventListener('click', (ev) => {
      ev.stopPropagation();
      close();
    });
    this.revealRoot.onclick = close;
    this.revealTimer = window.setTimeout(close, high === 'immortal' ? 4200 : 2800);
  }

  /* ============================== 通用 ============================== */

  announceLoot(item: Item, label = '史诗掉落'): void {
    const q = QUALITIES[item.quality];
    const el = document.createElement('div');
    el.className = `loot-announce q-${item.quality}`;
    el.style.setProperty('--q', q.color);
    el.innerHTML = `
      <span class="announce-kicker">${label}</span>
      <div class="announce-main"><span class="announce-glyph">${SLOT_BY_ID[item.slot].glyph}</span><div><b>${itemDisplayName(item)}</b><small>${SLOT_BY_ID[item.slot].name} · iLv.${item.ilvl} · 强化 +${item.enhance}</small></div></div>
      <span class="announce-glow"></span>`;
    this.toastRoot.appendChild(el);
    window.setTimeout(() => el.classList.add('out'), 2300);
    window.setTimeout(() => el.remove(), 3000);
  }

  toast(title: string, sub: string, color = '#69e6ff'): void {
    const el = document.createElement('div');
    el.className = 'toast';
    el.style.setProperty('--t', color);
    el.innerHTML = `<b>${title}</b><span>${sub}</span>`;
    this.toastRoot.appendChild(el);
    window.setTimeout(() => el.classList.add('out'), 2800);
    window.setTimeout(() => el.remove(), 3400);
    while (this.toastRoot.childElementCount > 4) this.toastRoot.firstElementChild?.remove();
  }

  playClick(): void {
    this.playForgeSound('click');
  }

  private openModal(html: string): void {
    this.unbindForgeKey();
    this.modalRoot.innerHTML = `<div class="modal-backdrop">${html}</div>`;
    document.body.classList.add('modal-open');
    const close = this.modalRoot.querySelector<HTMLElement>('[data-action="close"]');
    close?.addEventListener('click', () => this.closeModal());
    const backdrop = this.modalRoot.querySelector<HTMLElement>('.modal-backdrop');
    backdrop?.addEventListener('click', (ev) => {
      if (ev.target === backdrop) {
        const modal = backdrop.firstElementChild;
        if (modal && !modal.classList.contains('defeat-modal') && !modal.classList.contains('result-modal') && !modal.classList.contains('pause-modal') && !modal.classList.contains('settings-modal')) this.closeModal();
      }
    });
  }

  closeModal(): void {
    this.unbindForgeKey();
    this.forgeBusy = false;
    this.modalRoot.innerHTML = '';
    document.body.classList.remove('modal-open');
    this.resetArmed = false;
  }

  applyTouchMode(): void {
    this.updateTouchClass();
  }

  private updateTouchClass(): void {
    const touch = this.save?.settings.touchControls ?? true;
    const isCoarse = window.matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
    document.body.classList.toggle('touch', touch && isCoarse);
  }

  private requireSave(): SaveData {
    if (!this.save) throw new Error('存档尚未初始化');
    return this.save;
  }
}

function clampPct(v: number): number {
  return Math.max(0, Math.min(100, v));
}
