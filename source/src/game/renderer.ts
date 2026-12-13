import { ARENA_D, ARENA_W, Battle, EnemyActor } from './battle';
import { CLASSES, QUALITIES } from './data';
import type { ClassId } from './types';

const VIEW_W = 1280;
const VIEW_H = 720;
const FLOOR_TOP = 286;
const FLOOR_BOTTOM = 684;
const FONT = '"Noto Sans SC", "PingFang SC", "Microsoft YaHei", "Source Han Sans SC", sans-serif';

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function project(x: number, y: number): { x: number; y: number; scale: number } {
  const depth = clamp(y / ARENA_D, -0.15, 1.15);
  const sx = 50 + (clamp(x, 0, ARENA_W) / ARENA_W) * (VIEW_W - 100);
  const sy = FLOOR_TOP + Math.pow(clamp(depth, 0, 1.05), 1.04) * (FLOOR_BOTTOM - FLOOR_TOP);
  return { x: sx, y: sy, scale: 0.62 + clamp(depth, 0, 1.05) * 0.5 };
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  ctx.lineTo(x + rr, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
  ctx.lineTo(x, y + rr);
  ctx.quadraticCurveTo(x, y, x + rr, y);
  ctx.closePath();
}

function alpha(hex: string, a: number): string {
  const h = hex.replace('#', '');
  const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
  const r = parseInt(full.slice(0, 2), 16);
  const g = parseInt(full.slice(2, 4), 16);
  const b = parseInt(full.slice(4, 6), 16);
  return `rgba(${r},${g},${b},${a})`;
}

function shape(
  ctx: CanvasRenderingContext2D,
  points: [number, number][],
  fill: string,
  stroke = '#08070d',
  lineWidth = 3.2,
): void {
  ctx.beginPath();
  ctx.moveTo(points[0][0], points[0][1]);
  for (let i = 1; i < points.length; i++) ctx.lineTo(points[i][0], points[i][1]);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lineWidth;
    ctx.lineJoin = 'round';
    ctx.stroke();
  }
}

function ellipse(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  rx: number,
  ry: number,
  fill: string,
  stroke = '',
  lineWidth = 2,
): void {
  ctx.beginPath();
  ctx.ellipse(x, y, Math.max(0.1, rx), Math.max(0.1, ry), 0, 0, Math.PI * 2);
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lineWidth;
    ctx.stroke();
  }
}

function glow(ctx: CanvasRenderingContext2D, color: string, blur: number): void {
  ctx.shadowColor = color;
  ctx.shadowBlur = blur;
}

function clearGlow(ctx: CanvasRenderingContext2D): void {
  ctx.shadowBlur = 0;
  ctx.shadowColor = 'transparent';
}

/* ================================================================== */
/* 战斗场景                                                            */
/* ================================================================== */

export class SceneRenderer {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private dpr = 1;
  private cssW = VIEW_W;
  private cssH = VIEW_H;
  private backdrop: HTMLCanvasElement | null = null;
  private backdropKey = '';
  private vignette: HTMLCanvasElement | null = null;
  private scanlines: HTMLCanvasElement | null = null;
  showReticle = true;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
    this.resize();
  }

  resize(): void {
    const rect = this.canvas.getBoundingClientRect();
    this.cssW = Math.max(320, rect.width || window.innerWidth);
    this.cssH = Math.max(240, rect.height || window.innerHeight);
    this.dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const pw = Math.round(this.cssW * this.dpr);
    const ph = Math.round(this.cssH * this.dpr);
    if (this.canvas.width !== pw || this.canvas.height !== ph) {
      this.canvas.width = pw;
      this.canvas.height = ph;
    }
  }

  clientToWorld(clientX: number, clientY: number): { x: number; y: number } {
    const rect = this.canvas.getBoundingClientRect();
    const scale = Math.min(rect.width / VIEW_W, rect.height / VIEW_H);
    const ox = (rect.width - VIEW_W * scale) / 2;
    const oy = (rect.height - VIEW_H * scale) / 2;
    const vx = (clientX - rect.left - ox) / scale;
    const vy = (clientY - rect.top - oy) / scale;
    const x = ((vx - 50) / (VIEW_W - 100)) * ARENA_W;
    const depth = Math.pow(clamp((vy - FLOOR_TOP) / (FLOOR_BOTTOM - FLOOR_TOP), 0, 1.05), 1 / 1.04);
    return { x, y: depth * ARENA_D };
  }

  render(battle: Battle, timeMs: number): void {
    const ctx = this.ctx;
    const t = timeMs / 1000;
    this.resize();
    const { width: cw, height: ch } = this.canvas;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#05040b';
    ctx.fillRect(0, 0, cw, ch);
    const scale = Math.min(cw / VIEW_W, ch / VIEW_H);
    const ox = (cw - VIEW_W * scale) / 2;
    const oy = (ch - VIEW_H * scale) / 2;
    ctx.setTransform(scale, 0, 0, scale, ox, oy);
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, VIEW_W, VIEW_H);
    ctx.clip();

    const dungeon = battle.cfg?.dungeon ?? 'd1';
    const tier = battle.cfg?.tier ?? 1;
    this.ensureBackdrop(dungeon, tier);
    if (this.backdrop) ctx.drawImage(this.backdrop, 0, 0);
    this.drawAmbient(ctx, t, dungeon, tier);

    const shake = battle.shake;
    ctx.save();
    if (shake > 0.2) ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);

    this.drawZones(ctx, battle, t);
    this.drawHazards(ctx, battle, t);
    this.drawLootBeams(ctx, battle, t);
    this.drawActors(ctx, battle, t);
    this.drawProjectiles(ctx, battle, t);
    this.drawSlashes(ctx, battle);
    this.drawRings(ctx, battle);
    this.drawBeams(ctx, battle);
    this.drawParticles(ctx, battle);
    this.drawTexts(ctx, battle);
    this.drawReticle(ctx, battle, t);
    ctx.restore();

    this.drawRain(ctx, t, dungeon);
    this.drawVignette(ctx, battle);
    this.drawBossBar(ctx, battle, t);
    this.drawBanner(ctx, battle, t);
    this.drawReticleLabel(ctx, battle, t);

    if (battle.flash > 0.01) {
      ctx.fillStyle = alpha(battle.flashColor, Math.min(0.62, battle.flash * 0.9));
      ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    }
    if (battle.phase === 'defeat') {
      ctx.fillStyle = 'rgba(35,0,10,0.38)';
      ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    }
    this.drawScanlines(ctx);
    ctx.restore();
  }

  /* ------------------------------ 背景 ------------------------------ */

  private ensureBackdrop(dungeon: 'd1' | 'rift', tier: number): void {
    const key = `${dungeon}-${tier}`;
    if (this.backdrop && this.backdropKey === key) return;
    this.backdropKey = key;
    this.backdrop = dungeon === 'd1' ? this.buildAlley() : this.buildRift(tier);
  }

  private buildBaseSky(ctx: CanvasRenderingContext2D, rnd: () => number, rift: boolean): void {
    const sky = ctx.createLinearGradient(0, 0, 0, FLOOR_TOP + 70);
    if (rift) {
      sky.addColorStop(0, '#05030f');
      sky.addColorStop(0.35, '#130a2b');
      sky.addColorStop(0.68, '#2a0d3f');
      sky.addColorStop(1, '#331147');
    } else {
      sky.addColorStop(0, '#04050e');
      sky.addColorStop(0.34, '#0b0c23');
      sky.addColorStop(0.68, '#24102f');
      sky.addColorStop(1, '#3a1639');
    }
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    for (let i = 0; i < 120; i++) {
      const x = rnd() * VIEW_W;
      const y = rnd() * 300;
      const a = 0.1 + rnd() * 0.5;
      ctx.fillStyle = `rgba(190,220,255,${a})`;
      ctx.fillRect(x, y, rnd() < 0.15 ? 2 : 1, 1);
    }
    // 巨大的全息行星 / 数据月
    const mx = rift ? 820 : 940;
    const my = 150;
    const glowGrad = ctx.createRadialGradient(mx, my, 10, mx, my, 200);
    glowGrad.addColorStop(0, rift ? 'rgba(255,90,210,0.22)' : 'rgba(80,230,255,0.16)');
    glowGrad.addColorStop(0.5, rift ? 'rgba(170,60,255,0.08)' : 'rgba(255,80,180,0.06)');
    glowGrad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = glowGrad;
    ctx.fillRect(mx - 220, my - 220, 440, 440);
    ctx.save();
    ctx.translate(mx, my);
    if (rift) {
      ctx.strokeStyle = 'rgba(255,110,220,0.55)';
      ctx.lineWidth = 2;
      for (let i = 0; i < 3; i++) {
        ctx.beginPath();
        ctx.ellipse(0, 0, 102 + i * 16, 28 + i * 8, -0.35 + i * 0.2, 0, Math.PI * 2);
        ctx.stroke();
      }
      const moon = ctx.createRadialGradient(-18, -18, 4, 0, 0, 82);
      moon.addColorStop(0, '#ffe0f6');
      moon.addColorStop(0.25, '#ff7ee1');
      moon.addColorStop(1, '#431a66');
      ctx.fillStyle = moon;
      ctx.beginPath();
      ctx.arc(0, 0, 82, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#0a0614';
      ctx.lineWidth = 4;
      ctx.stroke();
    } else {
      const moon = ctx.createRadialGradient(-26, -26, 6, 0, 0, 78);
      moon.addColorStop(0, '#d7fbff');
      moon.addColorStop(0.5, '#64d9f4');
      moon.addColorStop(1, '#174a7e');
      ctx.fillStyle = moon;
      ctx.beginPath();
      ctx.arc(0, 0, 76, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#0a0614';
      ctx.lineWidth = 4;
      ctx.stroke();
      ctx.strokeStyle = 'rgba(150,245,255,0.18)';
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.ellipse(0, 0, 128, 20, -0.22, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawSkyline(ctx: CanvasRenderingContext2D, rnd: () => number, rift: boolean): void {
    // 远景
    for (let layer = 0; layer < 3; layer++) {
      const base = 330 - layer * 20;
      const tint = ['#080713', '#0b0918', '#100c1c'][layer];
      ctx.fillStyle = tint;
      ctx.beginPath();
      ctx.moveTo(0, base);
      let x = 0;
      while (x < VIEW_W + 60) {
        const w = 42 + rnd() * 95;
        const h = 50 + rnd() * (layer === 0 ? 150 : 220);
        ctx.lineTo(x, base - h);
        ctx.lineTo(x + w, base - h);
        ctx.lineTo(x + w, base);
        // 霓虹轮廓
        if (rnd() < 0.38) {
          ctx.fillStyle = tint;
          ctx.fill();
          ctx.strokeStyle = rift ? 'rgba(255,90,210,0.15)' : 'rgba(80,220,255,0.14)';
          ctx.lineWidth = 1.4;
          ctx.strokeRect(x + 4, base - h + 5, w - 8, h - 8);
          ctx.fillStyle = tint;
        }
        x += w + 8 + rnd() * 24;
      }
      ctx.lineTo(VIEW_W, base);
      ctx.lineTo(VIEW_W, FLOOR_TOP + 20);
      ctx.lineTo(0, FLOOR_TOP + 20);
      ctx.closePath();
      ctx.fill();
    }
    // 窗户
    for (let i = 0; i < 260; i++) {
      const x = rnd() * VIEW_W;
      const y = 100 + rnd() * 210;
      const colors = rift ? ['#ff5fd2', '#a56bff', '#72ffe3'] : ['#59e5ff', '#ff5f9e', '#ffd36b', '#8a7dff'];
      ctx.fillStyle = alpha(colors[Math.floor(rnd() * colors.length)], 0.2 + rnd() * 0.55);
      ctx.fillRect(x, y, 1.5 + rnd() * 3, 1.5 + rnd() * 2);
    }
  }

  private drawStreetArchitecture(ctx: CanvasRenderingContext2D, rnd: () => number, rift: boolean): void {
    const neon = rift ? '#ff63d8' : '#58e8ff';
    const neon2 = rift ? '#7dffe1' : '#ff5f9e';
    // 两侧楼体
    for (const side of [-1, 1]) {
      const x = side < 0 ? 0 : VIEW_W - 210;
      ctx.fillStyle = '#0a0814';
      ctx.beginPath();
      ctx.moveTo(x, 170);
      ctx.lineTo(x + 210, 244);
      ctx.lineTo(x + 210, FLOOR_BOTTOM);
      ctx.lineTo(x, FLOOR_BOTTOM);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(120,240,255,0.14)';
      ctx.lineWidth = 2;
      ctx.stroke();
      for (let i = 0; i < 8; i++) {
        const wy = 270 + i * 48 + rnd() * 12;
        ctx.fillStyle = alpha(i % 2 ? neon : neon2, 0.08 + rnd() * 0.14);
        ctx.fillRect(side < 0 ? 18 + rnd() * 24 : VIEW_W - 84 - rnd() * 20, wy, 24 + rnd() * 34, 10 + rnd() * 8);
      }
      // 竖排霓虹招牌
      for (let i = 0; i < 3; i++) {
        const sx = side < 0 ? 36 + i * 52 : VIEW_W - 78 - i * 52;
        const sy = 286 + i * 54;
        ctx.save();
        ctx.translate(sx, sy);
        ctx.strokeStyle = alpha(i % 2 ? neon2 : neon, 0.8);
        ctx.lineWidth = 2;
        roundRect(ctx, -15, 0, 30, 88, 5);
        ctx.stroke();
        glow(ctx, i % 2 ? neon2 : neon, 12);
        ctx.fillStyle = alpha(i % 2 ? neon2 : neon, 0.65);
        ctx.font = `700 12px ${FONT}`;
        ctx.textAlign = 'center';
        const txt = rift ? ['未', '央', '裂'][i] : ['第', '七', '区'][i];
        for (let j = 0; j < txt.length; j++) ctx.fillText(txt[j], 0, 22 + j * 24);
        clearGlow(ctx);
        ctx.restore();
      }
    }
    // 高架管道
    ctx.strokeStyle = '#171326';
    ctx.lineWidth = 18;
    ctx.beginPath();
    ctx.moveTo(0, 170);
    ctx.bezierCurveTo(300, 130, 920, 210, VIEW_W, 150);
    ctx.stroke();
    ctx.strokeStyle = alpha(neon, 0.25);
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.strokeStyle = '#231b33';
    ctx.lineWidth = 10;
    for (const x of [160, 420, 760, 1080]) {
      ctx.beginPath();
      ctx.moveTo(x, 160);
      ctx.lineTo(x, FLOOR_TOP + 40);
      ctx.stroke();
    }
  }

  private buildAlley(): HTMLCanvasElement {
    const c = document.createElement('canvas');
    c.width = VIEW_W;
    c.height = VIEW_H;
    const ctx = c.getContext('2d')!;
    const rnd = mulberry32(20261213);
    this.buildBaseSky(ctx, rnd, false);
    this.drawSkyline(ctx, rnd, false);
    this.drawStreetArchitecture(ctx, rnd, false);

    // 中央街面
    const ground = ctx.createLinearGradient(0, FLOOR_TOP, 0, VIEW_H);
    ground.addColorStop(0, '#161022');
    ground.addColorStop(0.35, '#171225');
    ground.addColorStop(1, '#080711');
    ctx.fillStyle = ground;
    ctx.fillRect(0, FLOOR_TOP, VIEW_W, VIEW_H - FLOOR_TOP);
    // 透视地砖
    const vpX = VIEW_W * 0.52;
    const vpY = FLOOR_TOP - 40;
    ctx.strokeStyle = 'rgba(94,236,255,0.11)';
    ctx.lineWidth = 1.2;
    for (let i = -14; i <= 14; i++) {
      ctx.beginPath();
      ctx.moveTo(vpX + i * 20, vpY);
      ctx.lineTo(vpX + i * 150, VIEW_H);
      ctx.stroke();
    }
    for (let i = 0; i < 13; i++) {
      const p = i / 13;
      const y = FLOOR_TOP + Math.pow(p, 1.55) * (VIEW_H - FLOOR_TOP);
      ctx.strokeStyle = `rgba(120,180,255,${0.04 + p * 0.07})`;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(VIEW_W, y);
      ctx.stroke();
    }
    // 霓虹地线
    ctx.strokeStyle = 'rgba(255,88,170,0.55)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(100, 460);
    ctx.lineTo(470, 635);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(79,232,255,0.7)';
    ctx.beginPath();
    ctx.moveTo(1000, 450);
    ctx.lineTo(820, 650);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(79,232,255,0.12)';
    ctx.lineWidth = 22;
    ctx.stroke();

    // 水洼反光
    for (let i = 0; i < 18; i++) {
      const x = rnd() * VIEW_W;
      const y = 390 + rnd() * 300;
      const w = 30 + rnd() * 130;
      const col = rnd() < 0.5 ? 'rgba(79,232,255,0.06)' : 'rgba(255,88,170,0.06)';
      ellipse(ctx, x, y, w, 6 + rnd() * 12, col);
    }

    // 左右道具：垃圾箱、货箱、自动售货机
    this.drawPropCrate(ctx, 128, 585, 1.2);
    this.drawPropCrate(ctx, 205, 615, 0.8);
    this.drawPropVending(ctx, 1040, 545);
    this.drawPropBarrel(ctx, 1110, 610);
    this.drawPropCrate(ctx, 940, 625, 0.7);

    // 右后方光门
    const gateX = 1015;
    const gateY = 395;
    const gg = ctx.createRadialGradient(gateX, gateY - 40, 8, gateX, gateY - 40, 130);
    gg.addColorStop(0, 'rgba(255,95,200,0.2)');
    gg.addColorStop(0.5, 'rgba(110,90,255,0.12)');
    gg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = gg;
    ctx.fillRect(gateX - 150, gateY - 180, 300, 300);
    ctx.strokeStyle = 'rgba(255,100,210,0.6)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.ellipse(gateX, gateY - 62, 42, 88, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(100,235,255,0.3)';
    ctx.lineWidth = 10;
    ctx.stroke();

    // 电线与吊灯
    ctx.strokeStyle = '#0b0814';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, 210);
    ctx.bezierCurveTo(260, 300, 390, 250, 540, 320);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(VIEW_W, 190);
    ctx.bezierCurveTo(1050, 270, 890, 250, 760, 315);
    ctx.stroke();
    for (const [x, y] of [[410, 285], [820, 288]]) {
      ctx.strokeStyle = '#2b2240';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x, y + 28);
      ctx.stroke();
      glow(ctx, '#ffcf6b', 20);
      ellipse(ctx, x, y + 34, 9, 14, '#ffe6a0', '#241a12', 2);
      clearGlow(ctx);
    }

    // 雾
    const fog = ctx.createLinearGradient(0, 300, 0, 620);
    fog.addColorStop(0, 'rgba(255,80,180,0)');
    fog.addColorStop(0.55, 'rgba(255,80,180,0.045)');
    fog.addColorStop(1, 'rgba(80,220,255,0)');
    ctx.fillStyle = fog;
    ctx.fillRect(0, 300, VIEW_W, 340);
    return c;
  }

  private buildRift(tier: number): HTMLCanvasElement {
    const c = document.createElement('canvas');
    c.width = VIEW_W;
    c.height = VIEW_H;
    const ctx = c.getContext('2d')!;
    const rnd = mulberry32(770000 + tier * 91);
    this.buildBaseSky(ctx, rnd, true);
    this.drawSkyline(ctx, rnd, true);
    this.drawStreetArchitecture(ctx, rnd, true);

    const ground = ctx.createLinearGradient(0, FLOOR_TOP, 0, VIEW_H);
    ground.addColorStop(0, '#120a20');
    ground.addColorStop(0.4, '#180d2a');
    ground.addColorStop(1, '#070510');
    ctx.fillStyle = ground;
    ctx.fillRect(0, FLOOR_TOP, VIEW_W, VIEW_H - FLOOR_TOP);
    const vpX = VIEW_W * 0.5;
    const vpY = FLOOR_TOP - 50;
    ctx.strokeStyle = 'rgba(223,110,255,0.15)';
    ctx.lineWidth = 1.2;
    for (let i = -16; i <= 16; i++) {
      ctx.beginPath();
      ctx.moveTo(vpX + i * 16, vpY);
      ctx.lineTo(vpX + i * 145, VIEW_H);
      ctx.stroke();
    }
    for (let i = 0; i < 12; i++) {
      const p = i / 12;
      const y = FLOOR_TOP + Math.pow(p, 1.6) * (VIEW_H - FLOOR_TOP);
      ctx.strokeStyle = `rgba(120,255,225,${0.03 + p * 0.06})`;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(VIEW_W, y);
      ctx.stroke();
    }
    // 巨型数据法阵
    const cx = VIEW_W * 0.5;
    const cy = 525;
    for (let ring = 0; ring < 4; ring++) {
      ctx.strokeStyle = alpha(ring % 2 ? '#ff63d8' : '#6effdf', 0.1 + ring * 0.04);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(cx, cy, 130 + ring * 95, 42 + ring * 31, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const x = cx + Math.cos(a) * 320;
      const y = cy + Math.sin(a) * 105;
      ctx.fillStyle = i % 2 ? 'rgba(255,99,216,0.35)' : 'rgba(110,255,223,0.3)';
      shape(ctx, [[x, y - 9], [x + 5, y], [x, y + 9], [x - 5, y]], i % 2 ? '#c141ff' : '#55ffe0', '#080414', 1.5);
    }
    // 悬浮碎片
    for (let i = 0; i < 15; i++) {
      const x = 120 + rnd() * 1040;
      const y = 160 + rnd() * 300;
      const s = 8 + rnd() * 28;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(rnd() * 6.28);
      shape(ctx, [[0, -s], [s * 0.45, 0], [0, s], [-s * 0.4, 0]], i % 3 ? '#2a1745' : '#3c1b54', '#0a0512', 2);
      ctx.strokeStyle = i % 2 ? 'rgba(255,99,216,0.4)' : 'rgba(110,255,223,0.35)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.restore();
    }
    // 支柱
    for (const x of [70, 1130]) {
      ctx.fillStyle = '#0c0818';
      ctx.fillRect(x, 230, 80, 450);
      ctx.strokeStyle = 'rgba(180,110,255,0.18)';
      ctx.lineWidth = 2;
      ctx.strokeRect(x, 230, 80, 450);
      ctx.fillStyle = 'rgba(255,99,216,0.18)';
      ctx.fillRect(x + 8, 260, 64, 3);
      ctx.fillRect(x + 8, 600, 64, 3);
    }
    this.drawPropCrate(ctx, 1080, 600, 1.1);
    this.drawPropBarrel(ctx, 170, 600);
    return c;
  }

  private drawPropCrate(ctx: CanvasRenderingContext2D, x: number, y: number, scale: number): void {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scale, scale);
    shape(ctx, [[-34, 0], [-30, -48], [26, -52], [32, -4]], '#241c30', '#08060e', 3);
    ctx.strokeStyle = 'rgba(255,198,80,0.4)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-30, -14);
    ctx.lineTo(29, -18);
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,198,80,0.7)';
    ctx.fillRect(-18, -34, 16, 7);
    ctx.restore();
  }

  private drawPropBarrel(ctx: CanvasRenderingContext2D, x: number, y: number): void {
    ctx.save();
    ctx.translate(x, y);
    ellipse(ctx, 0, 0, 22, 8, '#0b0812');
    shape(ctx, [[-18, 0], [-22, -42], [22, -42], [18, 0]], '#211a30', '#08060e', 3);
    ctx.strokeStyle = 'rgba(89,235,255,0.35)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-20, -30);
    ctx.lineTo(20, -30);
    ctx.moveTo(-19, -14);
    ctx.lineTo(19, -14);
    ctx.stroke();
    ctx.restore();
  }

  private drawPropVending(ctx: CanvasRenderingContext2D, x: number, y: number): void {
    ctx.save();
    ctx.translate(x, y);
    shape(ctx, [[-30, 0], [-32, -92], [30, -96], [32, 0]], '#171326', '#08060e', 3);
    const w = ctx.createLinearGradient(0, -88, 0, -30);
    w.addColorStop(0, 'rgba(255,92,190,0.55)');
    w.addColorStop(1, 'rgba(93,225,255,0.25)');
    ctx.fillStyle = w;
    ctx.fillRect(-23, -83, 46, 52);
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
      ctx.fillStyle = j % 2 ? '#ffe6a0' : '#7dffe1';
      ctx.fillRect(-19 + j * 14, -76 + i * 15, 8, 9);
    }
    ctx.fillStyle = 'rgba(255,255,255,0.7)';
    ctx.font = `700 10px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillText('义体饮料', 0, -20);
    ctx.restore();
  }

  private drawAmbient(ctx: CanvasRenderingContext2D, t: number, dungeon: 'd1' | 'rift', tier: number): void {
    // 飞车 / 全息广告
    for (let i = 0; i < 3; i++) {
      const x = ((t * (18 + i * 9) + i * 430) % (VIEW_W + 200)) - 100;
      const y = 115 + i * 48 + Math.sin(t + i) * 8;
      glow(ctx, i % 2 ? '#ff5fae' : '#64e8ff', 12);
      ctx.fillStyle = i % 2 ? '#ff8ccf' : '#8ef4ff';
      ctx.beginPath();
      ctx.ellipse(x, y, 14, 4, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.8)';
      ctx.fillRect(x - 1, y - 1, 2, 2);
      clearGlow(ctx);
    }
    // 全息大字
    ctx.save();
    ctx.globalAlpha = 0.12 + Math.sin(t * 1.3) * 0.03;
    glow(ctx, dungeon === 'rift' ? '#ff63d8' : '#58e8ff', 18);
    ctx.fillStyle = dungeon === 'rift' ? '#ff8fe4' : '#9df4ff';
    ctx.font = `900 58px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillText(dungeon === 'rift' ? `RIFT // 0${tier}` : 'NEON // 07', VIEW_W * 0.5, 108);
    clearGlow(ctx);
    ctx.restore();
    // 漂浮尘埃
    for (let i = 0; i < 28; i++) {
      const x = ((t * (8 + (i % 5) * 4) + i * 173) % (VIEW_W + 40)) - 20;
      const y = 300 + ((i * 83 + Math.sin(t * 0.7 + i) * 30) % 300);
      ctx.fillStyle = alpha(i % 3 ? '#6fe7ff' : '#ff6fc8', 0.08 + (i % 4) * 0.03);
      ctx.fillRect(x, y, 1.5, 1.5);
    }
  }

  /* ------------------------------ 场景元素 ------------------------------ */

  private drawZones(ctx: CanvasRenderingContext2D, battle: Battle, t: number): void {
    for (const z of battle.zones) {
      const p = project(z.x, z.y);
      const rx = z.radius * p.scale * 0.9;
      const ry = z.radius * p.scale * 0.34;
      ctx.save();
      const grad = ctx.createRadialGradient(p.x, p.y, 4, p.x, p.y, rx);
      grad.addColorStop(0, alpha(z.color, 0.18));
      grad.addColorStop(0.65, alpha(z.color, 0.07));
      grad.addColorStop(1, alpha(z.color, 0));
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = alpha(z.color, 0.65);
      ctx.lineWidth = 2;
      ctx.setLineDash([10, 8]);
      ctx.lineDashOffset = -t * 30;
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, rx, ry, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      // 内部符文
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 + t * 0.4;
        const x = p.x + Math.cos(a) * rx * 0.62;
        const y = p.y + Math.sin(a) * ry * 0.62;
        ctx.fillStyle = alpha(z.color, 0.6);
        ctx.fillRect(x - 2, y - 2, 4, 4);
      }
      ctx.restore();
    }
  }

  private drawHazards(ctx: CanvasRenderingContext2D, battle: Battle, t: number): void {
    for (const h of battle.hazards) {
      const a = project(h.x, h.y);
      const progress = clamp(h.t / h.delay, 0, 1);
      if (h.kind === 'circle') {
        const rx = h.radius * a.scale * 0.9;
        const ry = h.radius * a.scale * 0.34;
        ctx.save();
        ctx.fillStyle = alpha(h.color, 0.08 + progress * 0.12);
        ctx.beginPath();
        ctx.ellipse(a.x, a.y, rx, ry, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = alpha(h.color, 0.45 + Math.sin(t * 16) * 0.18);
        ctx.lineWidth = 3;
        ctx.setLineDash([8, 7]);
        ctx.beginPath();
        ctx.ellipse(a.x, a.y, rx * progress, ry * progress, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
      } else {
        const b = project(h.x2, h.y2);
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const len = Math.hypot(dx, dy) || 1;
        const nx = -dy / len;
        const ny = dx / len;
        ctx.save();
        ctx.fillStyle = alpha(h.color, 0.07 + progress * 0.12);
        ctx.beginPath();
        ctx.moveTo(a.x + nx * 18, a.y - 30 + ny * 18);
        ctx.lineTo(b.x + nx * 18, b.y - 20 + ny * 18);
        ctx.lineTo(b.x - nx * 18, b.y - 20 - ny * 18);
        ctx.lineTo(a.x - nx * 18, a.y - 30 - ny * 18);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = alpha(h.color, 0.45 + Math.sin(t * 20) * 0.2);
        ctx.lineWidth = 2;
        ctx.setLineDash([12, 8]);
        ctx.lineDashOffset = -t * 60;
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
      }
    }
  }

  private drawLootBeams(ctx: CanvasRenderingContext2D, battle: Battle, t: number): void {
    for (const drop of battle.lootDrops) {
      if (drop.picked && drop.t > 1.2) continue;
      const p = project(drop.x, drop.y);
      const q = QUALITIES[drop.item.quality];
      const high = drop.item.quality === 'epic' || drop.item.quality === 'mythic' || drop.item.quality === 'immortal';
      const h = (high ? 190 : 90) * (0.3 + Math.min(1, drop.t * 2)) * p.scale;
      ctx.save();
      const grad = ctx.createLinearGradient(p.x, p.y, p.x, p.y - h);
      grad.addColorStop(0, alpha(q.color, 0.8));
      grad.addColorStop(0.5, alpha(q.color, 0.18));
      grad.addColorStop(1, alpha(q.color, 0));
      ctx.fillStyle = grad;
      ctx.fillRect(p.x - (high ? 9 : 4), p.y - h, high ? 18 : 8, h);
      glow(ctx, q.color, high ? 24 : 10);
      ctx.fillStyle = '#fff8dc';
      ctx.save();
      ctx.translate(p.x, p.y - 18 - Math.sin(t * 6 + drop.phase) * 7);
      ctx.rotate(Math.sin(t * 2 + drop.phase) * 0.15);
      const s = (high ? 13 : 8) * p.scale;
      shape(ctx, [[0, -s], [s * 0.7, 0], [0, s], [-s * 0.7, 0]], q.color, '#fff8dc', 1.6);
      ctx.restore();
      clearGlow(ctx);
      ctx.strokeStyle = alpha(q.color, 0.6);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, 24 * p.scale * (1 + Math.sin(t * 5) * 0.1), 8 * p.scale, 0, 0, Math.PI * 2);
      ctx.stroke();
      if (high) {
        ctx.strokeStyle = alpha(q.color, 0.3);
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.ellipse(p.x, p.y, 42 * p.scale, 14 * p.scale, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  private drawActors(ctx: CanvasRenderingContext2D, battle: Battle, t: number): void {
    const list: { y: number; draw: () => void }[] = [];
    for (const e of battle.enemies) {
      if (e.dead && e.deathT > 0.9) continue;
      list.push({ y: e.y, draw: () => this.drawEnemy(ctx, battle, e, t) });
    }
    for (const d of battle.drones) {
      list.push({ y: d.y + 1, draw: () => this.drawDrone(ctx, d, t) });
    }
    for (const drop of battle.lootDrops) {
      // 掉落用 beam 绘制，不参与排序
      void drop;
    }
    list.push({ y: battle.player.y, draw: () => this.drawPlayer(ctx, battle, t) });
    list.sort((a, b) => a.y - b.y);
    for (const item of list) item.draw();
  }

  private drawShadow(ctx: CanvasRenderingContext2D, x: number, y: number, scale: number, alphaVal = 0.5): void {
    ctx.save();
    ctx.fillStyle = `rgba(2,0,8,${alphaVal})`;
    ctx.beginPath();
    ctx.ellipse(x, y, 34 * scale, 11 * scale, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  private drawPlayer(ctx: CanvasRenderingContext2D, battle: Battle, t: number): void {
    const p = battle.player;
    const pos = project(p.x, p.y);
    const cls = CLASSES[battle.classId];
    const moving = p.moving;
    const bob = moving ? Math.sin(t * 16) * 3.4 : Math.sin(t * 2.2) * 1.1;
    this.drawShadow(ctx, pos.x, pos.y, pos.scale, 0.55);

    // 冲刺残影
    if (p.invuln > 0.05 && p.dodgeCd > 1.9) {
      ctx.save();
      ctx.globalAlpha = 0.18;
      for (let i = 1; i <= 3; i++) {
        this.drawHeroBody(ctx, battle.classId, pos.x - p.facing * i * 22, pos.y - i * 2, pos.scale, p.facing, 0, 0, t, false, 0, false, 0, false);
      }
      ctx.restore();
    }

    // 状态护盾
    if (p.shield > 0) {
      ctx.save();
      glow(ctx, '#7dffe1', 16);
      ctx.strokeStyle = 'rgba(125,255,225,0.65)';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.ellipse(pos.x, pos.y - 52 * pos.scale, 47 * pos.scale, 66 * pos.scale, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = 'rgba(125,255,225,0.07)';
      ctx.fill();
      clearGlow(ctx);
      ctx.restore();
    }
    if (battle.cfg?.specialAura) this.drawSpecialAura(ctx, pos.x, pos.y, pos.scale, battle.classId, t);

    this.drawHeroBody(
      ctx,
      battle.classId,
      pos.x,
      pos.y + bob,
      pos.scale,
      p.facing,
      p.attackAnim,
      p.castAnim,
      t,
      moving,
      p.hitFlash,
      p.spinT > 0,
      p.combo || 1,
      Boolean(battle.head),
    );

    if (battle.head) this.drawFlyingHead(ctx, battle, t);

    // 头顶职业标记
    ctx.save();
    ctx.globalAlpha = 0.9;
    ctx.fillStyle = cls.color;
    ctx.font = `700 10px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillText(cls.role, pos.x, pos.y - 122 * pos.scale);
    ctx.restore();
  }

  private drawFlyingHead(ctx: CanvasRenderingContext2D, battle: Battle, t: number): void {
    const h = battle.head;
    if (!h) return;
    const pos = project(h.x, h.y);
    const body = project(battle.player.x, battle.player.y);
    const cls = CLASSES[battle.classId];
    const skin = battle.classId === 'blade' ? '#e7b08c' : '#ffd7bd';
    const hair = battle.classId === 'cryo' ? '#e8f6ff' : battle.classId === 'blade' ? '#1b1119' : '#4b3122';
    const dark = '#09070f';
    const hx = pos.x;
    const hy = pos.y - 94 * pos.scale;
    // 颈部能量牵引线
    ctx.save();
    ctx.globalAlpha = 0.55;
    ctx.strokeStyle = h.phase === 'return' ? '#ffe09a' : cls.color;
    ctx.lineWidth = 2;
    ctx.setLineDash([7, 6]);
    ctx.lineDashOffset = -t * 70;
    ctx.beginPath();
    ctx.moveTo(body.x, body.y - 94 * body.scale);
    ctx.lineTo(hx, hy);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();

    // 目标锁定框
    const target = battle.enemies.find((e) => e.uid === h.targetUid && !e.dead);
    if (target) {
      const tp = project(target.x, target.y);
      const cy = tp.y - 70 * tp.scale;
      const r = 34 * tp.scale + Math.sin(t * 10) * 3;
      ctx.save();
      ctx.strokeStyle = '#ffcf6b';
      ctx.lineWidth = 2;
      ctx.globalAlpha = 0.8;
      for (let i = 0; i < 4; i++) {
        const a = i * Math.PI / 2 + Math.PI / 4;
        const x = tp.x + Math.cos(a) * r;
        const y = cy + Math.sin(a) * r * 0.72;
        ctx.beginPath();
        ctx.arc(x, y, 8 * tp.scale, a - 0.45, a + 0.45);
        ctx.stroke();
      }
      ctx.fillStyle = 'rgba(255,207,107,0.9)';
      ctx.font = `700 9px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.fillText('LOCK', tp.x, cy - r - 8);
      ctx.restore();
    }

    // 飞行的头
    ctx.save();
    ctx.translate(hx, hy);
    ctx.rotate(Math.sin(h.spin) * 0.28);
    ctx.scale(pos.scale * 1.08, pos.scale * 1.08);
    glow(ctx, cls.color, 18);
    // 头发
    if (battle.classId === 'blade') {
      shape(ctx, [[-20, -12], [-28, -32], [-9, -25], [-14, -44], [2, -28], [9, -46], [14, -27], [26, -36], [21, -12], [10, -20], [-8, -18]], hair, dark, 3);
      ctx.fillStyle = cls.accent;
      ctx.fillRect(9, -27, 3, 13);
    } else if (battle.classId === 'cryo') {
      shape(ctx, [[-19, -12], [-24, -31], [-11, -25], [-5, -39], [5, -27], [17, -37], [20, -14], [14, -22], [-3, -18]], hair, dark, 3);
      ctx.fillStyle = 'rgba(255,255,255,0.9)';
      ctx.fillRect(-16, -20, 30, 2);
    } else {
      shape(ctx, [[-20, -12], [-19, -28], [-4, -22], [4, -34], [15, -22], [21, -15], [16, -23], [-2, -17]], hair, dark, 3);
      ctx.fillStyle = '#2a2e3a';
      ctx.fillRect(-16, -18, 30, 7);
      glow(ctx, cls.color, 8);
      ctx.fillStyle = cls.color;
      ctx.fillRect(-12, -16, 9, 3);
      ctx.fillRect(4, -16, 8, 3);
      clearGlow(ctx);
    }
    // 脸
    shape(ctx, [[-18, 10], [17, 10], [20, -12], [12, -29], [-9, -30], [-19, -15]], skin, dark, 3.2);
    if (battle.classId !== 'aegis') {
      ctx.fillStyle = battle.classId === 'blade' ? '#ff5b4d' : '#173a58';
      ctx.fillRect(-8, -13, 5, 3);
      ctx.fillRect(6, -13, 5, 3);
    }
    // 断颈
    ellipse(ctx, 0, 12, 10, 5, '#2a1a26', dark, 2);
    ctx.fillStyle = '#ffcf6b';
    ctx.fillRect(-6, 10, 12, 2);
    clearGlow(ctx);
    // 飞行拖尾
    ctx.globalAlpha = 0.35;
    for (let i = 1; i <= 3; i++) {
      const tx = -Math.cos(h.angle) * i * 16;
      const ty = -Math.sin(h.angle) * i * 10;
      ellipse(ctx, tx, ty, 7 - i, 5 - i, cls.color);
    }
    ctx.restore();
  }

  private drawSpecialAura(ctx: CanvasRenderingContext2D, x: number, y: number, scale: number, classId: ClassId, t: number): void {
    const color = CLASSES[classId].color;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(t * 0.25);
    for (let i = 0; i < 3; i++) {
      ctx.strokeStyle = alpha(color, 0.18 + i * 0.06);
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.ellipse(0, -8, (46 + i * 10) * scale, (12 + i * 3) * scale, i * 0.6, 0, Math.PI * 2);
      ctx.stroke();
    }
    glow(ctx, color, 18);
    ctx.fillStyle = alpha(color, 0.8);
    for (let i = 0; i < 6; i++) {
      const a = t * 1.4 + (i / 6) * Math.PI * 2;
      ctx.fillRect(Math.cos(a) * 50 * scale - 1.5, Math.sin(a) * 17 * scale - 1.5, 3, 3);
    }
    clearGlow(ctx);
    ctx.restore();
  }

  private drawHeroBody(
    ctx: CanvasRenderingContext2D,
    classId: ClassId,
    x: number,
    y: number,
    scale: number,
    facing: number,
    attackAnim: number,
    castAnim: number,
    t: number,
    moving: boolean,
    hitFlash = 0,
    spinning = false,
    comboStage = 1,
    headless = false,
  ): void {
    const cls = CLASSES[classId];
    const cy = hitFlash > 0 ? -2 : 0;
    const swing = moving ? Math.sin(t * 18) * 9 : Math.sin(t * 2) * 1.2;
    ctx.save();
    ctx.translate(x, y + cy);
    ctx.rotate(moving ? 0.035 : 0);
    ctx.scale(scale * facing, scale);
    if (spinning) ctx.rotate(Math.sin(t * 34) * 0.28);
    if (comboStage === 3 && attackAnim > 0) ctx.rotate(Math.sin((1 - attackAnim / 0.34) * Math.PI) * -0.22);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    const skin = classId === 'blade' ? '#e7b08c' : '#ffd7bd';
    const dark = '#09070f';
    const leg = classId === 'cryo' ? '#182b48' : classId === 'blade' ? '#21131d' : '#1b202b';
    const coat = classId === 'cryo' ? '#d9f4ff' : classId === 'blade' ? '#30161e' : '#f4e8b8';
    const coat2 = classId === 'cryo' ? '#6b9ec7' : classId === 'blade' ? '#7e1f32' : '#2f3644';
    const neon = cls.color;
    const hair = classId === 'cryo' ? '#e8f6ff' : classId === 'blade' ? '#1b1119' : '#4b3122';

    // 腿
    ctx.strokeStyle = dark;
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.moveTo(-9, -30);
    ctx.lineTo(-11 + swing * 0.8, -2);
    ctx.moveTo(9, -30);
    ctx.lineTo(11 - swing * 0.8, -2);
    ctx.stroke();
    ctx.strokeStyle = leg;
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(-9, -30);
    ctx.lineTo(-11 + swing * 0.8, -4);
    ctx.moveTo(9, -30);
    ctx.lineTo(11 - swing * 0.8, -4);
    ctx.stroke();
    // 靴
    shape(ctx, [[-18, -4], [-4, -4], [-2, 4], [-22, 4]], '#15121f', dark, 2.5);
    shape(ctx, [[4, -4], [18, -4], [22, 4], [2, 4]], '#15121f', dark, 2.5);
    ctx.fillStyle = neon;
    ctx.fillRect(-20, 1, 15, 2);
    ctx.fillRect(4, 1, 17, 2);

    // 躯干外套
    shape(ctx, [[-20, -68], [18, -68], [24, -27], [10, -21], [-12, -23], [-25, -30]], coat, dark, 3.4);
    // 内衬
    shape(ctx, [[-7, -66], [10, -66], [13, -26], [-2, -24], [-9, -30]], coat2, dark, 2);
    // 霓虹边
    ctx.strokeStyle = neon;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-18, -62);
    ctx.lineTo(-22, -31);
    ctx.moveTo(16, -62);
    ctx.lineTo(19, -31);
    ctx.stroke();
    // 胸口灯
    glow(ctx, neon, 10);
    ctx.fillStyle = neon;
    ctx.fillRect(5, -58, 4, 14);
    clearGlow(ctx);
    // 腰带
    shape(ctx, [[-15, -31], [15, -31], [14, -24], [-14, -24]], '#181320', dark, 2);
    ctx.fillStyle = '#ffd36b';
    ctx.fillRect(-3, -30, 6, 4);

    // 手臂
    const armSwing = attackAnim > 0 ? -0.9 + (1 - attackAnim / 0.24) * 1.8 : 0;
    ctx.save();
    ctx.translate(15, -61);
    ctx.rotate(armSwing * 0.6 + (castAnim > 0 ? -0.5 : 0));
    ctx.strokeStyle = dark;
    ctx.lineWidth = 9;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(11, 24);
    ctx.stroke();
    ctx.strokeStyle = coat2;
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(11, 24);
    ctx.stroke();
    ctx.fillStyle = skin;
    ellipse(ctx, 12, 27, 6, 6, skin, dark, 2);
    clearGlow(ctx);
    ctx.restore();
    // 左手
    ctx.strokeStyle = dark;
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.moveTo(-16, -60);
    ctx.lineTo(-22, -37);
    ctx.stroke();
    ctx.strokeStyle = coat;
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(-16, -60);
    ctx.lineTo(-22, -37);
    ctx.stroke();

    if (headless) {
      // 无头状态：颈部断口发出义体荧光
      ellipse(ctx, 0, -93, 10, 6, '#2a1a26', '#09070f', 2);
      glow(ctx, '#ffcf6b', 12);
      ctx.fillStyle = '#ffcf6b';
      ctx.fillRect(-6, -96, 12, 3);
      clearGlow(ctx);
    } else {
      // 头
      shape(ctx, [[-18, -91], [17, -91], [20, -112], [12, -128], [-9, -129], [-19, -115]], skin, dark, 3.2);
      // 头发
      if (classId === 'blade') {
        shape(ctx, [[-20, -111], [-26, -132], [-9, -124], [-14, -143], [2, -128], [7, -146], [12, -126], [24, -136], [20, -112], [10, -120], [-8, -118]], hair, dark, 3);
        ctx.fillStyle = cls.accent;
        ctx.fillRect(8, -126, 3, 13);
      } else if (classId === 'cryo') {
        shape(ctx, [[-19, -112], [-24, -130], [-11, -124], [-5, -138], [5, -126], [17, -136], [20, -114], [14, -121], [-3, -117]], hair, dark, 3);
        ctx.fillStyle = 'rgba(255,255,255,0.9)';
        ctx.fillRect(-16, -119, 30, 2);
      } else {
        shape(ctx, [[-20, -111], [-19, -127], [-4, -121], [4, -133], [15, -121], [21, -114], [16, -122], [-2, -116]], hair, dark, 3);
        // 护目镜
        ctx.fillStyle = '#2a2e3a';
        ctx.fillRect(-16, -116, 30, 7);
        glow(ctx, neon, 8);
        ctx.fillStyle = neon;
        ctx.fillRect(-12, -114, 9, 3);
        ctx.fillRect(4, -114, 8, 3);
        clearGlow(ctx);
      }
      // 眼睛 / 面罩
      if (classId !== 'aegis') {
        ctx.fillStyle = classId === 'blade' ? '#ff5b4d' : '#173a58';
        ctx.fillRect(-8, -112, 5, 3);
        ctx.fillRect(6, -112, 5, 3);
      }
      // 嘴
      ctx.strokeStyle = 'rgba(90,40,50,0.6)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(-2, -103);
      ctx.lineTo(5, -104);
      ctx.stroke();

    }

    // 职业特征
    if (classId === 'cryo') {
      // 围巾
      shape(ctx, [[-16, -75], [14, -77], [30, -68], [12, -64], [-18, -68]], '#69d9ff', dark, 2.2);
      ctx.strokeStyle = 'rgba(150,245,255,0.8)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-18, -69);
      ctx.quadraticCurveTo(-40, -58, -45, -36);
      ctx.stroke();
      // 霜环
      ctx.save();
      ctx.translate(0, -140);
      ctx.strokeStyle = 'rgba(145,246,255,0.65)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.ellipse(0, 0, 22, 6, 0.2 + Math.sin(t * 1.5) * 0.1, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    } else if (classId === 'aegis') {
      // 无人机背包
      shape(ctx, [[-26, -66], [-38, -59], [-30, -45], [-19, -51]], '#2a303c', dark, 2);
      glow(ctx, neon, 8);
      ellipse(ctx, -34, -55, 4, 4, neon);
      clearGlow(ctx);
      // 肩甲
      shape(ctx, [[7, -67], [25, -65], [25, -54], [10, -58]], '#ddc577', dark, 2);
    } else {
      // 肩甲
      shape(ctx, [[-22, -66], [-32, -61], [-29, -49], [-17, -55]], '#20141c', dark, 2);
      ctx.fillStyle = cls.accent;
      ctx.fillRect(-29, -59, 7, 3);
    }

    // 武器
    const wAngle = this.weaponAngle(classId, attackAnim, castAnim, t, comboStage);
    ctx.save();
    ctx.translate(20, -46);
    ctx.rotate(wAngle);
    this.drawWeapon(ctx, classId, neon, t, castAnim > 0);
    ctx.restore();

    // 受击反馈由屏幕闪红、粒子和短暂无敌处理，避免整块矩形染色。
    void hitFlash;
    ctx.restore();
  }

  private weaponAngle(classId: ClassId, attackAnim: number, castAnim: number, t: number, comboStage = 1): number {
    if (attackAnim > 0) {
      if (comboStage === 3) {
        const p = 1 - attackAnim / 0.34;
        return -1.5 + p * 3.9;
      }
      const p = 1 - attackAnim / 0.24;
      if (comboStage === 2) return 1.25 - Math.sin(p * Math.PI) * 2.5;
      return -1.05 + Math.sin(p * Math.PI) * 2.25;
    }
    if (castAnim > 0) return -1.2 + Math.sin(t * 8) * 0.06;
    return -0.18 + Math.sin(t * 2.2) * 0.05;
  }

  private drawWeapon(ctx: CanvasRenderingContext2D, classId: ClassId, neon: string, t: number, casting: boolean): void {
    const dark = '#09070f';
    if (classId === 'blade') {
      // 大太刀
      ctx.strokeStyle = dark;
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(3, -52);
      ctx.stroke();
      ctx.strokeStyle = '#5a2b32';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(3, -46);
      ctx.stroke();
      ctx.save();
      ctx.translate(3, -48);
      glow(ctx, neon, 18);
      shape(ctx, [[-7, 0], [8, -4], [13, -74], [2, -88], [-6, -70]], '#ff5c47', dark, 3);
      ctx.strokeStyle = '#ffe08a';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(1, -12);
      ctx.lineTo(5, -74);
      ctx.stroke();
      clearGlow(ctx);
      ctx.restore();
      ctx.fillStyle = '#ffd36b';
      ctx.fillRect(-10, -2, 20, 4);
    } else if (classId === 'cryo') {
      ctx.strokeStyle = dark;
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(2, -42);
      ctx.stroke();
      ctx.save();
      ctx.translate(2, -42);
      glow(ctx, '#8feeff', casting ? 28 : 14);
      shape(ctx, [[-4, 0], [4, 0], [7, -84], [0, -98], [-7, -82]], '#d8fbff', dark, 2.6);
      ctx.strokeStyle = '#74ecff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, -8);
      ctx.lineTo(0, -82);
      ctx.stroke();
      clearGlow(ctx);
      ctx.restore();
      ctx.fillStyle = '#8feeff';
      ctx.fillRect(-9, -4, 18, 3);
    } else {
      // 脉冲铳
      shape(ctx, [[-3, 3], [10, 1], [12, -20], [50, -24], [54, -10], [14, -8], [4, 6]], '#333947', dark, 2.8);
      shape(ctx, [[8, -6], [22, -8], [24, 9], [13, 11]], '#222631', dark, 2);
      glow(ctx, neon, casting ? 24 : 10);
      ctx.fillStyle = neon;
      ctx.fillRect(48, -20, 10, 6);
      clearGlow(ctx);
      ctx.strokeStyle = '#ffe37a';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(8, -12);
      ctx.lineTo(40, -15);
      ctx.stroke();
    }
  }

  private drawEnemy(ctx: CanvasRenderingContext2D, battle: Battle, e: EnemyActor, t: number): void {
    const pos = project(e.x, e.y);
    const scale = pos.scale * e.def.scale;
    const alphaVal = clamp(1 - Math.max(0, e.deathT - 0.2) / 0.8, 0, 1);
    const bob = e.def.boss ? Math.sin(t * 2.4) * 5 : Math.sin(t * 5 + e.uid) * 1.6;
    this.drawShadow(ctx, pos.x, pos.y, scale, 0.45 * alphaVal);
    ctx.save();
    ctx.globalAlpha = alphaVal;
    ctx.translate(pos.x, pos.y + bob);
    ctx.scale(scale * e.facing, scale);
    if (e.dead) {
      ctx.rotate(clamp(e.deathT * 1.4, 0, 1) * -0.9);
      ctx.globalAlpha = alphaVal * 0.8;
    }
    const flash = e.hitFlash > 0;
    if (flash) ctx.filter = 'brightness(2.4) saturate(0.4)';
    if (e.def.id === 'scav') this.drawScav(ctx, e, t);
    else if (e.def.id === 'drone') this.drawDroneEnemy(ctx, e, t);
    else if (e.def.id === 'brute') this.drawBrute(ctx, e, t);
    else if (e.def.id === 'jaw') this.drawJaw(ctx, e, t);
    else if (e.def.id === 'crawler') this.drawCrawler(ctx, e, t);
    else if (e.def.id === 'gazer') this.drawGazer(ctx, e, t);
    else if (e.def.id === 'guard') this.drawGuard(ctx, e, t);
    else if (e.def.id === 'warden') this.drawWarden(ctx, e, t);
    else this.drawScav(ctx, e, t);
    ctx.filter = 'none';
    ctx.restore();

    // 冻结 / 减速
    if (e.freezeT > 0) {
      ctx.save();
      ctx.globalAlpha = 0.7;
      ctx.strokeStyle = '#b9f6ff';
      ctx.fillStyle = 'rgba(140,240,255,0.14)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(pos.x, pos.y - 42 * scale, 30 * scale, 55 * scale, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + t;
        ctx.beginPath();
        ctx.moveTo(pos.x + Math.cos(a) * 26 * scale, pos.y - 42 * scale + Math.sin(a) * 50 * scale);
        ctx.lineTo(pos.x + Math.cos(a) * 38 * scale, pos.y - 42 * scale + Math.sin(a) * 67 * scale);
        ctx.stroke();
      }
      ctx.restore();
    } else if (e.slowT > 0) {
      ctx.save();
      ctx.globalAlpha = 0.35;
      ctx.fillStyle = '#66eaff';
      ctx.beginPath();
      ctx.ellipse(pos.x, pos.y, 34 * scale, 11 * scale, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    if (e.markT > 0) {
      ctx.save();
      ctx.globalAlpha = 0.9;
      ctx.strokeStyle = '#ffe37a';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(pos.x, pos.y - 72 * scale, 8, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // 攻击前摇预警
    if (e.windup > 0) {
      ctx.save();
      ctx.globalAlpha = 0.12 + (1 - e.windup / 0.45) * 0.25;
      ctx.fillStyle = '#ff405a';
      ctx.beginPath();
      ctx.ellipse(pos.x, pos.y, 70 * scale, 24 * scale, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 血条
    const showBar = e.def.elite || e.def.boss || e.hp < e.maxHp;
    if (showBar && !e.dead) {
      const w = e.def.boss ? 140 : e.def.elite ? 64 : 42;
      const bx = pos.x - w / 2;
      const by = pos.y - 120 * scale;
      ctx.save();
      ctx.fillStyle = 'rgba(3,2,8,0.8)';
      roundRect(ctx, bx - 2, by - 2, w + 4, 8, 3);
      ctx.fill();
      ctx.fillStyle = e.def.elite ? '#ffb14d' : '#ff546f';
      const pct = clamp(e.hp / e.maxHp, 0, 1);
      roundRect(ctx, bx, by, w * pct, 4, 2);
      ctx.fill();
      if (e.def.boss) {
        ctx.fillStyle = 'rgba(255,255,255,0.2)';
        ctx.fillRect(bx, by, w, 1);
      }
      ctx.restore();
    }
  }

  private drawScav(ctx: CanvasRenderingContext2D, e: EnemyActor, t: number): void {
    const dark = '#08060e';
    const swing = Math.sin(t * 6 + e.uid) * 3;
    // legs
    ctx.strokeStyle = dark;
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.moveTo(-8, -25);
    ctx.lineTo(-10 + swing, -2);
    ctx.moveTo(8, -25);
    ctx.lineTo(10 - swing, -2);
    ctx.stroke();
    // body
    shape(ctx, [[-16, -60], [15, -62], [20, -25], [-16, -25]], '#4a1b2c', dark, 2.8);
    ctx.fillStyle = '#ff5f8e';
    ctx.fillRect(-9, -54, 4, 18);
    ctx.fillStyle = '#efc7a5';
    ctx.fillRect(-18, -55, 4, 7);
    // head
    ellipse(ctx, 1, -72, 14, 15, '#e8b48f', dark, 2.6);
    shape(ctx, [[-12, -80], [-10, -95], [-2, -86], [4, -98], [8, -84], [16, -88], [13, -76], [-10, -76]], e.def.color, dark, 2.4);
    ctx.fillStyle = '#1b0c14';
    ctx.fillRect(-7, -72, 4, 3);
    ctx.fillRect(5, -72, 4, 3);
    // bat
    ctx.save();
    ctx.translate(15, -50);
    ctx.rotate(-0.7 + (e.windup > 0 ? 1.2 : 0.1));
    ctx.strokeStyle = dark;
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(5, 44);
    ctx.stroke();
    shape(ctx, [[1, 40], [12, 40], [17, 60], [0, 64], [-8, 54]], '#7e8394', dark, 2.4);
    ctx.restore();
  }

  private drawDroneEnemy(ctx: CanvasRenderingContext2D, e: EnemyActor, t: number): void {
    const dark = '#08060e';
    const bob = Math.sin(t * 4 + e.uid) * 4;
    ctx.save();
    ctx.translate(0, -70 + bob);
    // 旋翼
    ctx.strokeStyle = alpha('#9ff8ff', 0.6);
    ctx.lineWidth = 2;
    for (const sx of [-30, 30]) {
      ctx.beginPath();
      ctx.ellipse(sx, -6, 16, 4, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = dark;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(sx * 0.6, 0);
      ctx.lineTo(sx, -6);
      ctx.stroke();
      ctx.strokeStyle = alpha('#9ff8ff', 0.6);
    }
    shape(ctx, [[-20, -6], [18, -9], [26, 9], [0, 20], [-24, 10]], e.def.color, dark, 2.8);
    glow(ctx, '#ff4f9e', 10);
    ellipse(ctx, 0, 2, 7, 7, '#ff4f9e');
    clearGlow(ctx);
    ctx.strokeStyle = dark;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, -9);
    ctx.lineTo(0, -23);
    ctx.stroke();
    ctx.fillStyle = '#8ef4ff';
    ctx.fillRect(-2, -26, 4, 4);
    ctx.restore();
    // 底部推进光
    ctx.save();
    glow(ctx, '#8ef4ff', 12);
    ctx.fillStyle = alpha('#8ef4ff', 0.5);
    ctx.beginPath();
    ctx.ellipse(0, -44, 9, 18, 0, 0, Math.PI * 2);
    ctx.fill();
    clearGlow(ctx);
    ctx.restore();
  }

  private drawBrute(ctx: CanvasRenderingContext2D, e: EnemyActor, t: number): void {
    const dark = '#08060e';
    const swing = Math.sin(t * 4 + e.uid) * 2;
    // 腿
    shape(ctx, [[-20, -28], [-8, -28], [-5, 0], [-25, 0]], '#2c2537', dark, 3);
    shape(ctx, [[8, -28], [20, -28], [24, 0], [5, 0]], '#2c2537', dark, 3);
    // 躯干
    shape(ctx, [[-31, -80], [25, -82], [35, -33], [10, -24], [-25, -28]], '#49251f', dark, 3.5);
    shape(ctx, [[-29, -77], [24, -79], [26, -60], [-22, -57]], '#f07a3c', dark, 2.5);
    ctx.fillStyle = '#ffd36b';
    ctx.fillRect(-15, -50, 30, 4);
    // 头
    ellipse(ctx, 0, -92, 13, 13, '#e7b08c', dark, 2.5);
    shape(ctx, [[-14, -101], [13, -102], [17, -93], [-12, -91]], '#ff7b3a', dark, 2);
    ctx.fillStyle = '#1b0c14';
    ctx.fillRect(-7, -94, 4, 3);
    ctx.fillRect(4, -94, 4, 3);
    // 肩甲
    shape(ctx, [[-32, -79], [-48, -69], [-42, -49], [-28, -58]], '#7e442b', dark, 3);
    shape(ctx, [[24, -80], [45, -70], [42, -53], [23, -58]], '#7e442b', dark, 3);
    // 锤
    ctx.save();
    ctx.translate(32, -51);
    ctx.rotate(-0.9 + (e.windup > 0 ? 1.4 : 0) + swing * 0.02);
    ctx.strokeStyle = dark;
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, 52);
    ctx.stroke();
    shape(ctx, [[-22, 44], [22, 44], [28, 70], [-28, 70]], '#6d7588', dark, 3);
    ctx.fillStyle = '#ffce58';
    ctx.fillRect(-16, 50, 32, 3);
    ctx.restore();
  }

  private drawJaw(ctx: CanvasRenderingContext2D, e: EnemyActor, t: number): void {
    const dark = '#07050c';
    const pulse = 0.5 + Math.sin(t * 4) * 0.5;
    // 腿
    shape(ctx, [[-34, -34], [-12, -34], [-8, 0], [-42, 0]], '#28223c', dark, 4);
    shape(ctx, [[12, -34], [36, -34], [42, 0], [8, 0]], '#28223c', dark, 4);
    // 核心躯干
    shape(ctx, [[-54, -116], [40, -120], [62, -50], [24, -32], [-38, -36]], '#451d2e', dark, 4.5);
    shape(ctx, [[-48, -112], [34, -114], [48, -64], [10, -50], [-36, -55]], '#1d1829', dark, 3);
    // 胸口
    glow(ctx, '#ff4b4b', 20 + pulse * 20);
    ellipse(ctx, 0, -82, 19, 19, '#ff4b4b', '#ffe36b', 3);
    clearGlow(ctx);
    ctx.fillStyle = '#ffe16b';
    ctx.beginPath();
    ctx.arc(0, -82, 7, 0, Math.PI * 2);
    ctx.fill();
    // 肩炮
    shape(ctx, [[-60, -112], [-82, -106], [-78, -82], [-56, -86]], '#342837', dark, 3);
    ctx.fillStyle = '#ff5b4d';
    ctx.fillRect(-80, -100, 12, 6);
    shape(ctx, [[40, -116], [66, -108], [64, -88], [42, -92]], '#342837', dark, 3);
    // 头
    shape(ctx, [[-31, -125], [27, -127], [34, -151], [14, -164], [-16, -160], [-34, -145]], '#5a2630', dark, 3.5);
    // 颚
    shape(ctx, [[-27, -137], [25, -138], [20, -127], [-21, -126]], '#16111d', dark, 2.5);
    for (let i = 0; i < 5; i++) {
      const x = -19 + i * 9;
      shape(ctx, [[x, -137], [x + 5, -137], [x + 2, -145]], '#e7e0c8', dark, 1.2);
      shape(ctx, [[x, -127], [x + 5, -127], [x + 2, -120]], '#e7e0c8', dark, 1.2);
    }
    // 眼
    glow(ctx, '#ff334b', 18);
    ctx.fillStyle = '#ff334b';
    ctx.fillRect(-22, -155, 16, 5);
    ctx.fillRect(7, -155, 16, 5);
    clearGlow(ctx);
    // 拳
    ellipse(ctx, -54, -55, 18, 18, '#6d7588', dark, 3);
    ellipse(ctx, 54, -55, 18, 18, '#6d7588', dark, 3);
    // 蒸汽
    for (let i = 0; i < 3; i++) {
      const a = t * 1.5 + i * 2;
      ctx.fillStyle = alpha('#ff8a70', 0.12);
      ctx.beginPath();
      ctx.arc(Math.sin(a) * 30, -165 - ((t * 30 + i * 30) % 60), 10 + i * 4, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  private drawCrawler(ctx: CanvasRenderingContext2D, e: EnemyActor, t: number): void {
    const dark = '#08060e';
    const gait = Math.sin(t * 9 + e.uid) * 6;
    for (const side of [-1, 1]) {
      for (let i = 0; i < 2; i++) {
        ctx.strokeStyle = dark;
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.moveTo(side * 12, -26);
        ctx.lineTo(side * (30 + i * 14), -12 + (i === 0 ? gait : -gait));
        ctx.lineTo(side * (38 + i * 15), 0);
        ctx.stroke();
      }
    }
    // 身体
    shape(ctx, [[-28, -36], [27, -37], [38, -18], [22, -8], [-22, -10], [-38, -22]], e.def.color, dark, 3);
    // 背部脊刺
    for (let i = 0; i < 4; i++) {
      const x = -18 + i * 13;
      shape(ctx, [[x, -36], [x + 5, -54 - i * 2], [x + 10, -36]], i % 2 ? '#ff5fd2' : '#8dffe6', dark, 1.6);
    }
    // 头
    shape(ctx, [[23, -34], [44, -30], [46, -17], [29, -10], [19, -18]], '#2a1636', dark, 2.8);
    glow(ctx, '#8dffe6', 12);
    ellipse(ctx, 37, -24, 4, 4, '#8dffe6');
    clearGlow(ctx);
    // 尾
    ctx.strokeStyle = e.def.accent;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-35, -20);
    ctx.quadraticCurveTo(-56, -30, -48, -43 + Math.sin(t * 4) * 5);
    ctx.stroke();
  }

  private drawGazer(ctx: CanvasRenderingContext2D, e: EnemyActor, t: number): void {
    const dark = '#08060e';
    const bob = Math.sin(t * 3 + e.uid) * 5;
    ctx.save();
    ctx.translate(0, -80 + bob);
    // 触手
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      ctx.strokeStyle = '#4b2a66';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * 20, 8 + Math.sin(a) * 6);
      ctx.quadraticCurveTo(Math.cos(a) * 38, 28, Math.cos(a + t * 0.4) * 30, 54);
      ctx.stroke();
      ctx.strokeStyle = alpha('#ff5fd2', 0.6);
      ctx.lineWidth = 1.4;
      ctx.stroke();
    }
    // 球体
    ellipse(ctx, 0, 0, 32, 30, e.def.color, dark, 3.2);
    ellipse(ctx, 0, -4, 18, 18, '#f4e8ff', dark, 2);
    glow(ctx, '#ff5fd2', 14);
    ellipse(ctx, 0, -4, 9, 11, '#ff5fd2');
    ellipse(ctx, 0, -4, 3, 4, '#1a0716');
    clearGlow(ctx);
    // 环
    ctx.strokeStyle = alpha('#8dffe6', 0.55);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(0, 0, 46, 15, -0.2, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  private drawGuard(ctx: CanvasRenderingContext2D, e: EnemyActor, t: number): void {
    const dark = '#07050c';
    // 腿
    shape(ctx, [[-20, -40], [-4, -40], [-4, 0], [-24, 0]], '#243543', dark, 3);
    shape(ctx, [[4, -40], [21, -40], [25, 0], [4, 0]], '#243543', dark, 3);
    // 身体
    shape(ctx, [[-30, -108], [28, -110], [38, -46], [12, -32], [-24, -38]], '#2a4c58', dark, 3.6);
    shape(ctx, [[-24, -104], [22, -106], [27, -56], [0, -42], [-20, -55]], '#58b9c4', dark, 2.4);
    // 晶体
    glow(ctx, e.def.color, 16);
    shape(ctx, [[-12, -92], [2, -116], [15, -92], [4, -78], [-8, -80]], e.def.color, dark, 2);
    clearGlow(ctx);
    // 头盔
    shape(ctx, [[-18, -112], [15, -113], [23, -132], [3, -148], [-15, -140], [-22, -124]], '#36586b', dark, 3);
    ctx.fillStyle = '#d9fff9';
    ctx.fillRect(-13, -130, 25, 4);
    // 盾
    shape(ctx, [[-42, -96], [-54, -82], [-46, -46], [-26, -42], [-20, -64], [-28, -90]], '#1d323d', dark, 3);
    ctx.strokeStyle = alpha(e.def.color, 0.7);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-38, -84);
    ctx.lineTo(-33, -55);
    ctx.stroke();
    // 矛
    ctx.save();
    ctx.translate(38, -70);
    ctx.rotate(0.15 + (e.windup > 0 ? 1.1 : 0));
    ctx.strokeStyle = dark;
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, -80);
    ctx.stroke();
    shape(ctx, [[-7, -78], [0, -104], [7, -78]], e.def.color, dark, 2);
    ctx.restore();
  }

  private drawWarden(ctx: CanvasRenderingContext2D, e: EnemyActor, t: number): void {
    const dark = '#07050c';
    const bob = Math.sin(t * 2.2) * 8;
    ctx.save();
    ctx.translate(0, -110 + bob);
    // 光环
    glow(ctx, '#ff65d0', 22);
    ctx.strokeStyle = 'rgba(255,101,208,0.8)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse(0, -92, 52, 14, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(125,255,225,0.55)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.ellipse(0, -92, 64, 19, 0, 0, Math.PI * 2);
    ctx.stroke();
    clearGlow(ctx);
    // 翼
    for (const side of [-1, 1]) {
      ctx.save();
      ctx.scale(side, 1);
      ctx.strokeStyle = 'rgba(255,101,208,0.32)';
      ctx.lineWidth = 2;
      for (let i = 0; i < 4; i++) {
        ctx.beginPath();
        ctx.moveTo(32, -57);
        ctx.quadraticCurveTo(76 + i * 10, -80 - i * 16, 112 + i * 8, -35 - i * 12);
        ctx.stroke();
      }
      ctx.restore();
    }
    // 长袍
    shape(ctx, [[-34, -70], [33, -72], [50, 16], [20, 34], [-25, 30], [-45, 12]], '#2a1338', dark, 3.5);
    shape(ctx, [[-26, -68], [28, -70], [26, -20], [0, -8], [-24, -16]], '#532154', dark, 2.2);
    // 能量核心
    glow(ctx, '#7dffe1', 20);
    ellipse(ctx, 0, -48, 12, 12, '#7dffe1', '#ffe0ff', 2);
    clearGlow(ctx);
    // 头 / 面
    shape(ctx, [[-22, -108], [22, -110], [27, -137], [6, -152], [-17, -143], [-27, -124]], '#1c1128', dark, 3);
    ctx.fillStyle = 'rgba(255,255,255,0.8)';
    ctx.fillRect(-15, -130, 30, 3);
    // 面具眼
    glow(ctx, '#ff65d0', 14);
    ctx.fillStyle = '#ff65d0';
    ctx.fillRect(-13, -122, 8, 3);
    ctx.fillRect(5, -122, 8, 3);
    clearGlow(ctx);
    // 法杖
    ctx.save();
    ctx.translate(52, -26);
    ctx.rotate(-0.15 + (e.windup > 0 ? 0.3 : 0));
    ctx.strokeStyle = dark;
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(0, 36);
    ctx.lineTo(0, -76);
    ctx.stroke();
    ctx.strokeStyle = '#ff65d0';
    ctx.lineWidth = 2;
    ctx.stroke();
    glow(ctx, '#7dffe1', 18);
    shape(ctx, [[0, -98], [12, -78], [0, -60], [-12, -78]], '#7dffe1', dark, 2);
    clearGlow(ctx);
    ctx.restore();
    // 裙摆粒子
    for (let i = 0; i < 4; i++) {
      const a = t * 1.4 + i * 1.5;
      ctx.fillStyle = alpha(i % 2 ? '#ff65d0' : '#7dffe1', 0.5);
      ctx.fillRect(Math.cos(a) * 58, 26 + Math.sin(a) * 12, 3, 3);
    }
    ctx.restore();
  }

  private drawDrone(ctx: CanvasRenderingContext2D, d: { x: number; y: number; angle: number; t: number; color: string }, t: number): void {
    const p = project(d.x, d.y);
    const bob = Math.sin(t * 6) * 3;
    ctx.save();
    ctx.translate(p.x, p.y - 92 * p.scale + bob);
    ctx.scale(p.scale, p.scale);
    glow(ctx, d.color, 12);
    shape(ctx, [[-12, 0], [0, -8], [12, 0], [0, 8]], d.color, '#08060e', 2);
    ctx.strokeStyle = alpha(d.color, 0.5);
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.ellipse(0, -10, 18, 4, 0, 0, Math.PI * 2);
    ctx.stroke();
    clearGlow(ctx);
    ctx.fillStyle = '#fff';
    ctx.fillRect(-2, -3, 4, 4);
    ctx.restore();
  }

  private drawProjectiles(ctx: CanvasRenderingContext2D, battle: Battle, t: number): void {
    for (const pr of battle.projectiles) {
      const p = project(pr.x, pr.y);
      const sy = p.y - 44 * p.scale;
      ctx.save();
      ctx.translate(p.x, sy);
      ctx.rotate(Math.atan2(pr.vy, pr.vx));
      glow(ctx, pr.color, 18);
      if (pr.kind === 'ice') {
        shape(ctx, [[-12, 0], [4, -7], [18, 0], [4, 7]], pr.color, '#e9ffff', 1.4);
        ctx.strokeStyle = 'rgba(255,255,255,0.7)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(-8, 0);
        ctx.lineTo(12, 0);
        ctx.stroke();
      } else if (pr.kind === 'fire') {
        ellipse(ctx, 0, 0, 17, 10, pr.color);
        ellipse(ctx, -3, 0, 9, 5, '#ffe08a');
      } else if (pr.kind === 'orb') {
        ellipse(ctx, 0, 0, 13, 13, pr.color, '#ffffff', 1);
        ellipse(ctx, -2, -2, 5, 5, '#ffffff');
      } else if (pr.kind === 'shard') {
        shape(ctx, [[-10, -5], [12, 0], [-10, 5]], pr.color);
      } else {
        ellipse(ctx, 0, 0, 14, 6, pr.color);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(-3, -2, 8, 4);
      }
      clearGlow(ctx);
      ctx.restore();
      // 拖尾
      ctx.save();
      ctx.globalAlpha = 0.18;
      ctx.strokeStyle = pr.color;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(p.x, sy);
      ctx.lineTo(p.x - pr.vx * 0.03, sy - pr.vy * 0.03);
      ctx.stroke();
      ctx.restore();
    }
  }

  private drawSlashes(ctx: CanvasRenderingContext2D, battle: Battle): void {
    for (const s of battle.slashes) {
      const p = project(s.x, s.y);
      const life = 1 - s.t / s.life;
      ctx.save();
      ctx.translate(p.x, p.y - 58 * p.scale);
      ctx.rotate(s.angle);
      ctx.scale(p.scale, p.scale);
      ctx.globalAlpha = Math.max(0, life);
      glow(ctx, s.color, 16);
      ctx.strokeStyle = s.color;
      ctx.lineWidth = s.width * (0.4 + life * 0.6);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(0, 0, s.radius, -0.9, 0.9);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,0.8)';
      ctx.lineWidth = Math.max(1, s.width * 0.25);
      ctx.beginPath();
      ctx.arc(0, 0, s.radius, -0.75, 0.75);
      ctx.stroke();
      clearGlow(ctx);
      ctx.restore();
    }
  }

  private drawRings(ctx: CanvasRenderingContext2D, battle: Battle): void {
    for (const r of battle.rings) {
      const p = project(r.x, r.y);
      const prog = clamp(r.t / r.life, 0, 1);
      const rad = r.r0 + (r.r1 - r.r0) * (1 - Math.pow(1 - prog, 2));
      const rx = rad * p.scale * 0.88;
      const ry = rad * p.scale * 0.34;
      ctx.save();
      ctx.globalAlpha = Math.max(0, 1 - prog);
      ctx.strokeStyle = r.color;
      ctx.lineWidth = r.width * (1 - prog * 0.5);
      glow(ctx, r.color, 12);
      ctx.beginPath();
      ctx.ellipse(p.x, p.y - 2, rx, ry, 0, 0, Math.PI * 2);
      if (r.fill) {
        ctx.fillStyle = alpha(r.color, 0.08);
        ctx.fill();
      }
      ctx.stroke();
      clearGlow(ctx);
      ctx.restore();
    }
  }

  private drawBeams(ctx: CanvasRenderingContext2D, battle: Battle): void {
    for (const b of battle.beams) {
      const a = project(b.x1, b.y1);
      const b2 = project(b.x2, b.y2);
      const life = 1 - b.t / b.life;
      ctx.save();
      ctx.globalAlpha = life;
      glow(ctx, b.color, 20);
      ctx.strokeStyle = b.color;
      ctx.lineWidth = b.width * (0.5 + life * 0.5);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(a.x, a.y - 40 * a.scale);
      ctx.lineTo(b2.x, b2.y - 40 * b2.scale);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,0.85)';
      ctx.lineWidth = Math.max(1, b.width * 0.25);
      ctx.stroke();
      clearGlow(ctx);
      ctx.restore();
    }
  }

  private drawParticles(ctx: CanvasRenderingContext2D, battle: Battle): void {
    for (const p of battle.particles) {
      const pos = project(p.x, p.y);
      const life = clamp(1 - p.t / p.life, 0, 1);
      ctx.save();
      ctx.globalAlpha = life;
      ctx.fillStyle = p.color;
      if (p.square) ctx.fillRect(pos.x - p.size / 2, pos.y - p.size / 2, p.size, p.size);
      else {
        ctx.beginPath();
        ctx.arc(pos.x, pos.y, p.size, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  private drawTexts(ctx: CanvasRenderingContext2D, battle: Battle): void {
    for (const t of battle.texts) {
      const p = project(t.x, t.y);
      const life = clamp(1 - t.t / t.life, 0, 1);
      const pop = t.crit ? 1 + Math.max(0, 0.25 - t.t) * 1.2 : 1;
      ctx.save();
      ctx.globalAlpha = Math.min(1, life * 2);
      ctx.translate(p.x, p.y);
      ctx.scale(pop * p.scale, pop * p.scale);
      ctx.font = `900 ${t.size}px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.lineWidth = 5;
      ctx.strokeStyle = 'rgba(4,2,10,0.85)';
      ctx.strokeText(t.text, 0, 0);
      ctx.fillStyle = t.color;
      ctx.fillText(t.text, 0, 0);
      ctx.restore();
    }
  }

  private drawReticle(ctx: CanvasRenderingContext2D, battle: Battle, t: number): void {
    if (!this.showReticle) return;
    const aim = battle.aim;
    const p = project(aim.x, aim.y);
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(t * 0.8);
    ctx.strokeStyle = 'rgba(120,245,255,0.55)';
    ctx.lineWidth = 1.5;
    for (let i = 0; i < 4; i++) {
      ctx.rotate(Math.PI / 2);
      ctx.beginPath();
      ctx.arc(0, 0, 15, -0.28, 0.28);
      ctx.stroke();
    }
    ctx.rotate(-t * 0.8);
    ctx.fillStyle = 'rgba(120,245,255,0.9)';
    ctx.fillRect(-2, -2, 4, 4);
    ctx.restore();
  }

  private drawReticleLabel(ctx: CanvasRenderingContext2D, battle: Battle, t: number): void {
    if (!this.showReticle) return;
    // 技能指向范围提示
    const active = battle.aim;
    const p = project(active.x, active.y);
    ctx.save();
    ctx.globalAlpha = 0.4 + Math.sin(t * 3) * 0.1;
    ctx.strokeStyle = 'rgba(120,245,255,0.4)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.ellipse(p.x, p.y, 26, 9, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  private drawBossBar(ctx: CanvasRenderingContext2D, battle: Battle, t: number): void {
    const boss = battle.boss;
    if (!boss || boss.dead || (battle.phase !== 'boss' && battle.phase !== 'boss-intro')) return;
    const pct = clamp(boss.hp / boss.maxHp, 0, 1);
    const w = 680;
    const x = (VIEW_W - w) / 2;
    const y = 36;
    ctx.save();
    ctx.fillStyle = 'rgba(5,3,12,0.72)';
    roundRect(ctx, x - 18, y - 16, w + 36, 60, 12);
    ctx.fill();
    ctx.strokeStyle = alpha(boss.def.color, 0.5);
    ctx.lineWidth = 1;
    ctx.stroke();
    // 名字
    ctx.font = `800 17px ${FONT}`;
    ctx.textAlign = 'left';
    ctx.fillStyle = '#f5efff';
    ctx.fillText(boss.def.name, x, y + 2);
    ctx.font = `700 11px ${FONT}`;
    ctx.fillStyle = '#ff8fc1';
    ctx.textAlign = 'right';
    const bossTag = battle.cfg?.dungeon === 'd1' ? `废巷首领${boss.enraged ? ' · 狂暴' : ''}` : `T${battle.cfg?.tier ?? 1} ${boss.enraged ? '· 狂暴' : '· 深渊守望'}`;
    ctx.fillText(bossTag, x + w, y + 2);
    // 底槽
    roundRect(ctx, x, y + 10, w, 18, 5);
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    ctx.fill();
    // 血量
    const grad = ctx.createLinearGradient(x, 0, x + w, 0);
    grad.addColorStop(0, '#ff3b6e');
    grad.addColorStop(0.5, boss.def.color);
    grad.addColorStop(1, '#ffd36b');
    ctx.save();
    roundRect(ctx, x, y + 10, Math.max(0, w * pct), 18, 5);
    ctx.clip();
    ctx.fillStyle = grad;
    ctx.fillRect(x, y + 10, w * pct, 18);
    // 斜纹
    ctx.globalAlpha = 0.18;
    ctx.fillStyle = '#fff';
    for (let i = 0; i < 38; i++) {
      const bx = x + ((t * 40 + i * 20) % w);
      ctx.save();
      ctx.translate(bx, y + 19);
      ctx.rotate(-0.4);
      ctx.fillRect(0, -10, 5, 30);
      ctx.restore();
    }
    ctx.restore();
    // 刻度
    ctx.strokeStyle = 'rgba(255,255,255,0.16)';
    ctx.lineWidth = 1;
    for (let i = 1; i < 10; i++) {
      const bx = x + (w / 10) * i;
      ctx.beginPath();
      ctx.moveTo(bx, y + 10);
      ctx.lineTo(bx, y + 28);
      ctx.stroke();
    }
    // 值
    ctx.font = `700 11px ${FONT}`;
    ctx.textAlign = 'right';
    ctx.fillStyle = 'rgba(255,255,255,0.8)';
    ctx.fillText(`${Math.ceil(boss.hp)} / ${boss.maxHp}`, x + w, y + 44);
    ctx.restore();
  }

  private drawBanner(ctx: CanvasRenderingContext2D, battle: Battle, t: number): void {
    const b = battle.banner;
    if (!b) return;
    const inT = Math.min(1, b.t / 0.25);
    const outT = Math.min(1, Math.max(0, (b.life - b.t) / 0.35));
    const a = Math.min(inT, outT);
    const y = b.boss ? 232 : 210;
    ctx.save();
    ctx.globalAlpha = a;
    ctx.translate(VIEW_W / 2, y);
    const w = b.boss ? 720 : 560;
    const grad = ctx.createLinearGradient(-w / 2, 0, w / 2, 0);
    grad.addColorStop(0, 'rgba(5,3,14,0)');
    grad.addColorStop(0.2, 'rgba(5,3,14,0.72)');
    grad.addColorStop(0.8, 'rgba(5,3,14,0.72)');
    grad.addColorStop(1, 'rgba(5,3,14,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(-w / 2, -36, w, 86);
    ctx.fillStyle = b.color;
    ctx.fillRect(-w / 2 + 30, -36, 2, 86);
    ctx.fillRect(w / 2 - 32, -36, 2, 86);
    glow(ctx, b.color, 20);
    ctx.font = `${b.boss ? 900 : 800} ${b.boss ? 46 : 28}px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffffff';
    ctx.fillText(b.title, 0, 4);
    clearGlow(ctx);
    ctx.font = `500 13px ${FONT}`;
    ctx.fillStyle = 'rgba(230,240,255,0.72)';
    ctx.fillText(b.sub, 0, 32);
    ctx.restore();
  }

  private drawRain(ctx: CanvasRenderingContext2D, t: number, dungeon: 'd1' | 'rift'): void {
    ctx.save();
    ctx.strokeStyle = dungeon === 'rift' ? 'rgba(255,120,230,0.12)' : 'rgba(150,235,255,0.16)';
    ctx.lineWidth = 1;
    for (let i = 0; i < 60; i++) {
      const x = ((i * 79 + t * 260) % (VIEW_W + 80)) - 40;
      const y = ((i * 53 + t * 620) % (VIEW_H + 40)) - 20;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x - 7, y + 20);
      ctx.stroke();
    }
    // 前景雨丝
    ctx.strokeStyle = 'rgba(180,240,255,0.06)';
    ctx.lineWidth = 2;
    for (let i = 0; i < 14; i++) {
      const x = ((i * 211 + t * 420) % (VIEW_W + 200)) - 100;
      const y = ((i * 97 + t * 900) % (VIEW_H + 60)) - 30;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x - 12, y + 42);
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawVignette(ctx: CanvasRenderingContext2D, battle: Battle): void {
    if (!this.vignette) {
      const c = document.createElement('canvas');
      c.width = VIEW_W;
      c.height = VIEW_H;
      const g = c.getContext('2d')!;
      const grad = g.createRadialGradient(VIEW_W / 2, VIEW_H / 2, VIEW_H * 0.3, VIEW_W / 2, VIEW_H / 2, VIEW_H * 0.8);
      grad.addColorStop(0, 'rgba(0,0,0,0)');
      grad.addColorStop(0.72, 'rgba(0,0,0,0.18)');
      grad.addColorStop(1, 'rgba(0,0,0,0.72)');
      g.fillStyle = grad;
      g.fillRect(0, 0, VIEW_W, VIEW_H);
      this.vignette = c;
    }
    ctx.drawImage(this.vignette, 0, 0);
    // 低血量脉冲
    if (battle.player.hp / battle.player.maxHp < 0.3) {
      const p = 0.06 + Math.sin(performance.now() / 190) * 0.03;
      ctx.fillStyle = `rgba(255,20,60,${p})`;
      ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    }
  }

  private drawScanlines(ctx: CanvasRenderingContext2D): void {
    if (!this.scanlines) {
      const c = document.createElement('canvas');
      c.width = 4;
      c.height = 4;
      const g = c.getContext('2d')!;
      g.fillStyle = 'rgba(0,0,0,0.13)';
      g.fillRect(0, 0, 4, 1);
      this.scanlines = c;
    }
    const pat = ctx.createPattern(this.scanlines, 'repeat');
    if (pat) {
      ctx.fillStyle = pat;
      ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    }
  }
}

/* ================================================================== */
/* 主城背景                                                            */
/* ================================================================== */

export class HubRenderer {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private dpr = 1;
  private bg: HTMLCanvasElement | null = null;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
    this.resize();
  }

  resize(): void {
    const rect = this.canvas.getBoundingClientRect();
    const w = Math.max(320, rect.width || window.innerWidth);
    const h = Math.max(240, rect.height || window.innerHeight);
    this.dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const pw = Math.round(w * this.dpr);
    const ph = Math.round(h * this.dpr);
    if (this.canvas.width !== pw || this.canvas.height !== ph) {
      this.canvas.width = pw;
      this.canvas.height = ph;
    }
  }

  render(timeMs: number, classId: ClassId): void {
    this.resize();
    const ctx = this.ctx;
    const cw = this.canvas.width;
    const ch = this.canvas.height;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#05040b';
    ctx.fillRect(0, 0, cw, ch);
    const scale = Math.min(cw / VIEW_W, ch / VIEW_H);
    const ox = (cw - VIEW_W * scale) / 2;
    const oy = (ch - VIEW_H * scale) / 2;
    ctx.setTransform(scale, 0, 0, scale, ox, oy);
    if (!this.bg) this.bg = this.build();
    ctx.drawImage(this.bg, 0, 0);
    const t = timeMs / 1000;
    // 全息招牌闪烁
    ctx.save();
    ctx.globalAlpha = 0.65 + Math.sin(t * 2.2) * 0.12;
    glow(ctx, '#ff5fbe', 24);
    ctx.fillStyle = '#ff8cd6';
    ctx.font = `900 72px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillText('未央', 640, 238);
    clearGlow(ctx);
    ctx.font = `700 18px ${FONT}`;
    ctx.fillStyle = 'rgba(130,245,255,0.7)';
    ctx.fillText('N E O N   W E I Y A N G', 640, 266);
    ctx.restore();
    // 雨
    ctx.save();
    ctx.strokeStyle = 'rgba(150,235,255,0.16)';
    ctx.lineWidth = 1;
    for (let i = 0; i < 70; i++) {
      const x = ((i * 83 + t * 200) % (VIEW_W + 80)) - 40;
      const y = ((i * 57 + t * 560) % (VIEW_H + 40)) - 20;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x - 7, y + 19);
      ctx.stroke();
    }
    ctx.restore();
    // 角色立绘（站在街道左侧）
    const pos = project(250, 380);
    const bob = Math.sin(t * 2) * 1.5;
    const shadow = ctx.createRadialGradient(pos.x, pos.y, 2, pos.x, pos.y, 58);
    shadow.addColorStop(0, 'rgba(0,0,0,0.55)');
    shadow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = shadow;
    ctx.beginPath();
    ctx.ellipse(pos.x, pos.y, 64, 18, 0, 0, Math.PI * 2);
    ctx.fill();
    this.drawHero(ctx, classId, pos.x, pos.y + bob, 1.55, 1, t);
    // 右侧锻炉与商店投影
    this.drawAnvil(ctx, 1040, 560, t);
    ctx.save();
    glow(ctx, '#ffe37a', 18);
    ctx.font = `800 15px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(255,227,122,0.8)';
    ctx.fillText('锻 刀 师 · 熔', 1040, 470);
    clearGlow(ctx);
    ctx.restore();
    // 托底暗角
    const grad = ctx.createLinearGradient(0, 0, 0, VIEW_H);
    grad.addColorStop(0, 'rgba(3,2,8,0.35)');
    grad.addColorStop(0.4, 'rgba(3,2,8,0)');
    grad.addColorStop(1, 'rgba(3,2,8,0.8)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  }

  private build(): HTMLCanvasElement {
    const c = document.createElement('canvas');
    c.width = VIEW_W;
    c.height = VIEW_H;
    const ctx = c.getContext('2d')!;
    const rnd = mulberry32(9170701);
    const sky = ctx.createLinearGradient(0, 0, 0, 420);
    sky.addColorStop(0, '#05040e');
    sky.addColorStop(0.45, '#0d0920');
    sky.addColorStop(0.78, '#2b1035');
    sky.addColorStop(1, '#39153d');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    for (let i = 0; i < 90; i++) {
      ctx.fillStyle = `rgba(190,230,255,${0.08 + rnd() * 0.45})`;
      ctx.fillRect(rnd() * VIEW_W, rnd() * 260, 1, 1);
    }
    // 巨大月亮
    glow(ctx, '#58e8ff', 30);
    const moon = ctx.createRadialGradient(980, 150, 8, 980, 150, 92);
    moon.addColorStop(0, '#dcfbff');
    moon.addColorStop(0.45, '#5cd9f4');
    moon.addColorStop(1, '#11306c');
    ctx.fillStyle = moon;
    ctx.beginPath();
    ctx.arc(980, 150, 90, 0, Math.PI * 2);
    ctx.fill();
    clearGlow(ctx);
    ctx.strokeStyle = 'rgba(150,245,255,0.2)';
    ctx.lineWidth = 12;
    ctx.beginPath();
    ctx.ellipse(980, 150, 155, 27, -0.2, 0, Math.PI * 2);
    ctx.stroke();
    // 楼群
    for (let layer = 0; layer < 3; layer++) {
      const base = 390 - layer * 30;
      ctx.fillStyle = ['#080713', '#0b0918', '#110d20'][layer];
      ctx.beginPath();
      ctx.moveTo(0, base);
      let x = 0;
      while (x < VIEW_W + 80) {
        const w = 40 + rnd() * 100;
        const h = 60 + rnd() * (140 + layer * 70);
        ctx.lineTo(x, base - h);
        ctx.lineTo(x + w, base - h);
        ctx.lineTo(x + w, base);
        x += w + 6 + rnd() * 18;
      }
      ctx.lineTo(VIEW_W, base);
      ctx.lineTo(VIEW_W, VIEW_H);
      ctx.lineTo(0, VIEW_H);
      ctx.closePath();
      ctx.fill();
    }
    for (let i = 0; i < 240; i++) {
      const colors = ['#59e5ff', '#ff5f9e', '#ffd36b', '#8a7dff'];
      ctx.fillStyle = alpha(colors[Math.floor(rnd() * colors.length)], 0.18 + rnd() * 0.55);
      ctx.fillRect(rnd() * VIEW_W, 120 + rnd() * 230, 1.5 + rnd() * 3, 1.5 + rnd() * 2);
    }
    // 前景地面
    const ground = ctx.createLinearGradient(0, 420, 0, VIEW_H);
    ground.addColorStop(0, '#141020');
    ground.addColorStop(0.35, '#100c1a');
    ground.addColorStop(1, '#06050d');
    ctx.fillStyle = ground;
    ctx.fillRect(0, 420, VIEW_W, VIEW_H - 420);
    const vpX = 640;
    for (let i = -16; i <= 16; i++) {
      ctx.strokeStyle = 'rgba(90,230,255,0.08)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(vpX + i * 10, 400);
      ctx.lineTo(vpX + i * 130, VIEW_H);
      ctx.stroke();
    }
    for (let i = 0; i < 10; i++) {
      const y = 430 + Math.pow(i / 10, 1.6) * 290;
      ctx.strokeStyle = `rgba(255,95,190,${0.03 + i * 0.008})`;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(VIEW_W, y);
      ctx.stroke();
    }
    // 街道两侧建筑
    for (const side of [-1, 1]) {
      const x = side < 0 ? 0 : VIEW_W - 250;
      ctx.fillStyle = '#090713';
      ctx.beginPath();
      ctx.moveTo(x, 180);
      ctx.lineTo(x + 250, 300);
      ctx.lineTo(x + 250, VIEW_H);
      ctx.lineTo(x, VIEW_H);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(100,230,255,0.12)';
      ctx.lineWidth = 2;
      ctx.stroke();
      for (let i = 0; i < 12; i++) {
        const wy = 280 + i * 34 + rnd() * 10;
        ctx.fillStyle = alpha(i % 2 ? '#58e8ff' : '#ff5f9e', 0.12 + rnd() * 0.25);
        ctx.fillRect(side < 0 ? 36 + rnd() * 30 : VIEW_W - 90 - rnd() * 30, wy, 20 + rnd() * 30, 8);
      }
      // 霓虹竖牌
      const sx = side < 0 ? 70 : VIEW_W - 92;
      glow(ctx, side < 0 ? '#58e8ff' : '#ff5f9e', 16);
      ctx.strokeStyle = side < 0 ? 'rgba(88,232,255,0.75)' : 'rgba(255,95,158,0.75)';
      ctx.lineWidth = 2;
      roundRect(ctx, sx - 20, 300, 40, 130, 6);
      ctx.stroke();
      ctx.font = `800 22px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.fillStyle = side < 0 ? 'rgba(150,245,255,0.8)' : 'rgba(255,150,200,0.8)';
      const chars = side < 0 ? ['义', '体', '诊', '所'] : ['霓', '虹', '当', '铺'];
      for (let i = 0; i < 4; i++) ctx.fillText(chars[i], sx, 330 + i * 27);
      clearGlow(ctx);
    }
    // 路灯
    for (const x of [330, 930]) {
      ctx.strokeStyle = '#0a0712';
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.moveTo(x, 440);
      ctx.lineTo(x, 570);
      ctx.stroke();
      glow(ctx, '#ffce68', 22);
      ctx.fillStyle = '#ffe6a0';
      ctx.beginPath();
      ctx.arc(x, 432, 8, 0, Math.PI * 2);
      ctx.fill();
      clearGlow(ctx);
    }
    return c;
  }

  private drawHero(ctx: CanvasRenderingContext2D, classId: ClassId, x: number, y: number, scale: number, facing: number, t: number): void {
    const cls = CLASSES[classId];
    const dark = '#09070f';
    const leg = classId === 'cryo' ? '#182b48' : classId === 'blade' ? '#21131d' : '#1b202b';
    const coat = classId === 'cryo' ? '#d9f4ff' : classId === 'blade' ? '#30161e' : '#f4e8b8';
    const coat2 = classId === 'cryo' ? '#6b9ec7' : classId === 'blade' ? '#7e1f32' : '#2f3644';
    const skin = classId === 'blade' ? '#e7b08c' : '#ffd7bd';
    const hair = classId === 'cryo' ? '#e8f6ff' : classId === 'blade' ? '#1b1119' : '#4b3122';
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scale, scale);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    // 腿
    ctx.strokeStyle = dark;
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.moveTo(-9, -30);
    ctx.lineTo(-11, -2);
    ctx.moveTo(9, -30);
    ctx.lineTo(11, -2);
    ctx.stroke();
    ctx.strokeStyle = leg;
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(-9, -30);
    ctx.lineTo(-11, -4);
    ctx.moveTo(9, -30);
    ctx.lineTo(11, -4);
    ctx.stroke();
    shape(ctx, [[-18, -4], [-4, -4], [-2, 4], [-22, 4]], '#15121f', dark, 2.5);
    shape(ctx, [[4, -4], [18, -4], [22, 4], [2, 4]], '#15121f', dark, 2.5);
    // 躯干
    shape(ctx, [[-20, -68], [18, -68], [24, -27], [10, -21], [-12, -23], [-25, -30]], coat, dark, 3.4);
    shape(ctx, [[-7, -66], [10, -66], [13, -26], [-2, -24], [-9, -30]], coat2, dark, 2);
    ctx.strokeStyle = cls.color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-18, -62);
    ctx.lineTo(-22, -31);
    ctx.moveTo(16, -62);
    ctx.lineTo(19, -31);
    ctx.stroke();
    glow(ctx, cls.color, 10);
    ctx.fillStyle = cls.color;
    ctx.fillRect(5, -58, 4, 14);
    clearGlow(ctx);
    // 头
    shape(ctx, [[-18, -91], [17, -91], [20, -112], [12, -128], [-9, -129], [-19, -115]], skin, dark, 3.2);
    shape(ctx, [[-20, -111], [-22, -130], [-7, -125], [-1, -140], [9, -124], [21, -133], [20, -112], [10, -119], [-8, -117]], hair, dark, 3);
    if (classId === 'blade') {
      ctx.fillStyle = cls.accent;
      ctx.fillRect(8, -126, 3, 13);
    }
    ctx.fillStyle = classId === 'blade' ? '#ff5b4d' : '#173a58';
    ctx.fillRect(-8, -112, 5, 3);
    ctx.fillRect(6, -112, 5, 3);
    // 手臂
    ctx.strokeStyle = dark;
    ctx.lineWidth = 9;
    ctx.beginPath();
    ctx.moveTo(15, -61);
    ctx.lineTo(24, -39);
    ctx.stroke();
    ctx.strokeStyle = coat2;
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(15, -61);
    ctx.lineTo(24, -39);
    ctx.stroke();
    ellipse(ctx, 25, -36, 6, 6, skin, dark, 2);
    // 武器
    ctx.save();
    ctx.translate(24, -36);
    ctx.rotate(-0.25);
    if (classId === 'blade') {
      ctx.strokeStyle = dark;
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(2, -54);
      ctx.stroke();
      shape(ctx, [[-7, -52], [7, -56], [12, -122], [2, -136], [-6, -118]], '#ff5c47', dark, 3);
      ctx.strokeStyle = '#ffe08a';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(2, -66);
      ctx.lineTo(6, -122);
      ctx.stroke();
    } else if (classId === 'cryo') {
      ctx.strokeStyle = dark;
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(2, -42);
      ctx.stroke();
      shape(ctx, [[-4, -42], [4, -42], [7, -120], [0, -134], [-7, -118]], '#d8fbff', dark, 2.6);
      ctx.strokeStyle = '#74ecff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, -52);
      ctx.lineTo(0, -120);
      ctx.stroke();
    } else {
      shape(ctx, [[-3, 3], [10, 1], [12, -20], [56, -24], [60, -10], [14, -8], [4, 6]], '#333947', dark, 2.8);
      glow(ctx, cls.color, 10);
      ctx.fillStyle = cls.color;
      ctx.fillRect(54, -20, 10, 6);
      clearGlow(ctx);
    }
    ctx.restore();
    // 围巾 / 光环
    if (classId === 'cryo') {
      shape(ctx, [[-16, -75], [14, -77], [30, -68], [12, -64], [-18, -68]], '#69d9ff', dark, 2.2);
    } else if (classId === 'aegis') {
      shape(ctx, [[-26, -66], [-38, -59], [-30, -45], [-19, -51]], '#2a303c', dark, 2);
      glow(ctx, cls.color, 8);
      ellipse(ctx, -34, -55, 4, 4, cls.color);
      clearGlow(ctx);
    }
    // 脚下光环
    ctx.strokeStyle = alpha(cls.color, 0.3 + Math.sin(t * 2) * 0.08);
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.ellipse(0, 2, 42, 12, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  private drawAnvil(ctx: CanvasRenderingContext2D, x: number, y: number, t: number): void {
    ctx.save();
    ctx.translate(x, y);
    const glowGrad = ctx.createRadialGradient(0, -30, 4, 0, -30, 120);
    glowGrad.addColorStop(0, 'rgba(255,150,60,0.28)');
    glowGrad.addColorStop(1, 'rgba(255,80,20,0)');
    ctx.fillStyle = glowGrad;
    ctx.fillRect(-140, -160, 280, 220);
    // 铁砧
    shape(ctx, [[-46, 0], [46, 0], [34, -24], [26, -58], [-26, -58], [-34, -24]], '#2a2630', '#08060e', 3);
    shape(ctx, [[-34, -58], [34, -58], [24, -72], [-24, -72]], '#45404d', '#08060e', 3);
    // 锤子
    ctx.save();
    ctx.translate(18, -74);
    ctx.rotate(-0.8 + Math.sin(t * 1.4) * 0.08);
    ctx.strokeStyle = '#3b2b24';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, -54);
    ctx.stroke();
    shape(ctx, [[-22, -54], [22, -54], [18, -76], [-18, -76]], '#666b78', '#08060e', 3);
    ctx.restore();
    // 火星
    for (let i = 0; i < 9; i++) {
      const a = t * 2 + i * 0.7;
      ctx.fillStyle = alpha(i % 2 ? '#ffce5c' : '#ff7a3d', 0.45);
      ctx.fillRect(Math.sin(a) * (20 + i * 8), -80 - ((t * 60 + i * 20) % 75), 2, 2);
    }
    ctx.restore();
  }
}

/** 选角卡立绘。 */
export function renderClassPortrait(canvas: HTMLCanvasElement, classId: ClassId): void {
  const rect = canvas.getBoundingClientRect();
  const w = Math.max(200, rect.width || 240);
  const h = Math.max(230, rect.height || 280);
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  const ctx = canvas.getContext('2d')!;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  const cls = CLASSES[classId];
  const grad = ctx.createRadialGradient(w / 2, h * 0.45, 10, w / 2, h * 0.5, h * 0.7);
  grad.addColorStop(0, alpha(cls.color, 0.22));
  grad.addColorStop(0.6, alpha(cls.accent, 0.08));
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);
  // 光环
  ctx.save();
  ctx.translate(w / 2, h * 0.47);
  ctx.rotate(-0.18);
  ctx.strokeStyle = alpha(cls.color, 0.55);
  ctx.lineWidth = 1.6;
  for (let i = 0; i < 3; i++) {
    ctx.beginPath();
    ctx.ellipse(0, 0, 50 + i * 14, 14 + i * 4, i * 0.4, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();
  const scale = Math.min(w / 260, h / 260) * 1.45;
  drawPortraitHero(ctx, classId, w / 2, h * 0.92, scale, 1);
  ctx.save();
  ctx.font = `800 11px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.fillStyle = alpha(cls.color, 0.9);
  ctx.fillText(cls.roleEn, w / 2, h - 16);
  ctx.restore();
}

function drawPortraitHero(ctx: CanvasRenderingContext2D, classId: ClassId, x: number, y: number, scale: number, facing: number): void {
  const cls = CLASSES[classId];
  const dark = '#09070f';
  const leg = classId === 'cryo' ? '#182b48' : classId === 'blade' ? '#21131d' : '#1b202b';
  const coat = classId === 'cryo' ? '#d9f4ff' : classId === 'blade' ? '#30161e' : '#f4e8b8';
  const coat2 = classId === 'cryo' ? '#6b9ec7' : classId === 'blade' ? '#7e1f32' : '#2f3644';
  const skin = classId === 'blade' ? '#e7b08c' : '#ffd7bd';
  const hair = classId === 'cryo' ? '#e8f6ff' : classId === 'blade' ? '#1b1119' : '#4b3122';
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale * facing, scale);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.strokeStyle = dark;
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.moveTo(-9, -30);
  ctx.lineTo(-11, -2);
  ctx.moveTo(9, -30);
  ctx.lineTo(11, -2);
  ctx.stroke();
  ctx.strokeStyle = leg;
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.moveTo(-9, -30);
  ctx.lineTo(-11, -4);
  ctx.moveTo(9, -30);
  ctx.lineTo(11, -4);
  ctx.stroke();
  shape(ctx, [[-18, -4], [-4, -4], [-2, 4], [-22, 4]], '#15121f', dark, 2.5);
  shape(ctx, [[4, -4], [18, -4], [22, 4], [2, 4]], '#15121f', dark, 2.5);
  shape(ctx, [[-20, -68], [18, -68], [24, -27], [10, -21], [-12, -23], [-25, -30]], coat, dark, 3.4);
  shape(ctx, [[-7, -66], [10, -66], [13, -26], [-2, -24], [-9, -30]], coat2, dark, 2);
  ctx.strokeStyle = cls.color;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(-18, -62);
  ctx.lineTo(-22, -31);
  ctx.moveTo(16, -62);
  ctx.lineTo(19, -31);
  ctx.stroke();
  glow(ctx, cls.color, 10);
  ctx.fillStyle = cls.color;
  ctx.fillRect(5, -58, 4, 14);
  clearGlow(ctx);
  shape(ctx, [[-18, -91], [17, -91], [20, -112], [12, -128], [-9, -129], [-19, -115]], skin, dark, 3.2);
  shape(ctx, [[-20, -111], [-22, -130], [-7, -125], [-1, -140], [9, -124], [21, -133], [20, -112], [10, -119], [-8, -117]], hair, dark, 3);
  if (classId === 'blade') {
    ctx.fillStyle = cls.accent;
    ctx.fillRect(8, -126, 3, 13);
  }
  ctx.fillStyle = classId === 'blade' ? '#ff5b4d' : '#173a58';
  ctx.fillRect(-8, -112, 5, 3);
  ctx.fillRect(6, -112, 5, 3);
  ctx.strokeStyle = dark;
  ctx.lineWidth = 9;
  ctx.beginPath();
  ctx.moveTo(15, -61);
  ctx.lineTo(24, -39);
  ctx.stroke();
  ctx.strokeStyle = coat2;
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(15, -61);
  ctx.lineTo(24, -39);
  ctx.stroke();
  ellipse(ctx, 25, -36, 6, 6, skin, dark, 2);
  ctx.save();
  ctx.translate(24, -36);
  ctx.rotate(-0.25);
  if (classId === 'blade') {
    ctx.strokeStyle = dark;
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(2, -54);
    ctx.stroke();
    shape(ctx, [[-7, -52], [7, -56], [12, -122], [2, -136], [-6, -118]], '#ff5c47', dark, 3);
    ctx.strokeStyle = '#ffe08a';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(2, -66);
    ctx.lineTo(6, -122);
    ctx.stroke();
  } else if (classId === 'cryo') {
    ctx.strokeStyle = dark;
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(2, -42);
    ctx.stroke();
    shape(ctx, [[-4, -42], [4, -42], [7, -120], [0, -134], [-7, -118]], '#d8fbff', dark, 2.6);
    ctx.strokeStyle = '#74ecff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, -52);
    ctx.lineTo(0, -120);
    ctx.stroke();
  } else {
    shape(ctx, [[-3, 3], [10, 1], [12, -20], [56, -24], [60, -10], [14, -8], [4, 6]], '#333947', dark, 2.8);
    glow(ctx, cls.color, 10);
    ctx.fillStyle = cls.color;
    ctx.fillRect(54, -20, 10, 6);
    clearGlow(ctx);
  }
  ctx.restore();
  if (classId === 'cryo') {
    shape(ctx, [[-16, -75], [14, -77], [30, -68], [12, -64], [-18, -68]], '#69d9ff', dark, 2.2);
  } else if (classId === 'aegis') {
    shape(ctx, [[-26, -66], [-38, -59], [-30, -45], [-19, -51]], '#2a303c', dark, 2);
    glow(ctx, cls.color, 8);
    ellipse(ctx, -34, -55, 4, 4, cls.color);
    clearGlow(ctx);
  }
  ctx.restore();
}

export { VIEW_W, VIEW_H, FLOOR_TOP, FLOOR_BOTTOM };
