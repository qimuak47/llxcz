/**
 * 电影式主菜单：东方暗黑奇幻 / 雷暴山脉 / 金属与灰烬。
 *
 * 2026-12-15 起是**唯一**的主菜单（旧版经典菜单与其切换入口已删除）：
 * 视觉资源在此单独烘焙，场景只复用战斗、图鉴和存档契约。
 * 整幅渐变美术一律走 Canvas2D 烘焙；每帧只更新雾、余烬和闪电透明度。
 */
import Phaser from 'phaser';
import { applyRenderScale, viewH, viewW } from '../utils/render';
import { bakeCanvasTexture } from '../utils/artCache';
import { paintSwordTombKeyArt } from '../ui/CinematicSwordTombArt';
import { SaveSystem } from '../systems/SaveSystem';
import { formatDeathLine } from '../systems/DeathRecord';
import { formatVictoryDate, VictoryRecord } from '../systems/VictoryRecord';
import { DAMAGE_SOURCES, DAMAGE_SOURCE_LABELS, DamageSource } from '../systems/DamageStats';
import { Element, ELEMENT_NAMES, ELEMENT_COLOR_STR } from '../systems/ElementSystem';
import { spellElementOf } from '../systems/UpgradeSystem';
import { GRADE_NAMES } from '../systems/TreasureSystem';
import { formatTime } from '../utils/format';
import { GAME_VERSION_LABEL } from '../version';
import { FONT_SERIF, FONT_SANS } from '../ui/LacquerStyle';
import { paintChamfer } from '../ui/CinematicStyle';
import { glyphTexture } from '../ui/Glyphs';

const FONT = FONT_SANS;
const DISPLAY_FONT = FONT_SERIF;
const IVORY = '#e8e0cf';
const MUTED = '#9b9b94';
const GOLD = '#c9a86a';
const BRIGHT_GOLD = '#f0d49a';
const TAU = Math.PI * 2;

type ModalKind = 'chapter' | 'records' | 'victory' | null;

interface Ember {
  image: Phaser.GameObjects.Image;
  speed: number;
  drift: number;
  phase: number;
}

interface FogBand {
  image: Phaser.GameObjects.Image;
  speed: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function rng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

// ---------------------------------------------------------------------------
// 章节弹窗专属「雷暴剑冢」小景：与主菜单同源的黑日蚀环 + 斜插古剑红绸 + 水墨层山
// ---------------------------------------------------------------------------

function paintChapterVista(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  const u = h / 100;
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // 1. 雷暴夜空
  const sky = ctx.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, '#05090f');
  sky.addColorStop(0.35, '#0e1a22');
  sky.addColorStop(0.7, '#1b282e');
  sky.addColorStop(1, '#0b1014');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);

  // 2. 黑日蚀环（暖金日冕）
  const sx = w * 0.6, sy = h * 0.28, sr = Math.min(w, h) * 0.23;
  const glow = ctx.createRadialGradient(sx, sy, sr * 0.6, sx, sy, sr * 3.1);
  glow.addColorStop(0, 'rgba(226,190,110,0.34)');
  glow.addColorStop(0.45, 'rgba(201,168,106,0.12)');
  glow.addColorStop(1, 'rgba(201,168,106,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = 'rgba(232,201,130,0.22)';
  ctx.lineWidth = u * 0.45;
  ctx.beginPath(); ctx.arc(sx, sy, sr * 1.14, 0, Math.PI * 2); ctx.stroke();
  ctx.fillStyle = '#05080c';
  ctx.beginPath(); ctx.arc(sx, sy, sr, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#e5c47e';
  ctx.lineWidth = Math.max(1.2, u * 0.85);
  ctx.beginPath(); ctx.arc(sx, sy, sr, 0, Math.PI * 2); ctx.stroke();

  // 3. 远处天际两道细雷丝
  const drawBolt = (bx: number, by: number, len: number, seed: number): void => {
    let x = bx, y = by, s = seed;
    ctx.strokeStyle = 'rgba(240,212,154,0.30)';
    ctx.lineWidth = u * 0.55;
    ctx.beginPath(); ctx.moveTo(x, y);
    for (let i = 0; i < 6; i++) {
      s = (s * 16807) % 2147483647;
      x += ((s % 100) / 100 - 0.35) * len * 0.42;
      y += len * 0.16;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  };
  drawBolt(w * 0.17, 0, h * 0.32, 37);
  drawBolt(w * 0.87, h * 0.04, h * 0.28, 91);

  // 4. 圆柔高斯山脊（绝不出尖三角锯齿）
  const drawRidge = (baseY: number, peaks: Array<[number, number, number]>, color: string): void => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, h);
    for (let i = 0; i <= 96; i++) {
      const fx = i / 96;
      let y = baseY + Math.sin(fx * 21) * u * 0.55 + Math.sin(fx * 9) * u * 0.8;
      for (const [cx, amp, sig] of peaks) {
        const d = (fx - cx) / sig;
        y -= amp * h * Math.exp(-d * d);
      }
      ctx.lineTo(fx * w, y);
    }
    ctx.lineTo(w, h);
    ctx.closePath();
    ctx.fill();
  };
  drawRidge(h * 0.58, [[0.12, 0.18, 0.14], [0.36, 0.21, 0.13], [0.62, 0.17, 0.14], [0.88, 0.2, 0.15]], 'rgba(41,56,64,0.88)');
  const mist1 = ctx.createLinearGradient(0, h * 0.44, 0, h * 0.62);
  mist1.addColorStop(0, 'rgba(180,198,202,0)');
  mist1.addColorStop(0.5, 'rgba(180,198,202,0.09)');
  mist1.addColorStop(1, 'rgba(180,198,202,0)');
  ctx.fillStyle = mist1;
  ctx.fillRect(0, h * 0.44, w, h * 0.18);
  drawRidge(h * 0.74, [[0.18, 0.23, 0.15], [0.48, 0.22, 0.16], [0.83, 0.24, 0.16]], '#172329');
  const mist2 = ctx.createLinearGradient(0, h * 0.58, 0, h * 0.76);
  mist2.addColorStop(0, 'rgba(180,198,202,0)');
  mist2.addColorStop(0.5, 'rgba(180,198,202,0.07)');
  mist2.addColorStop(1, 'rgba(180,198,202,0)');
  ctx.fillStyle = mist2;
  ctx.fillRect(0, h * 0.58, w, h * 0.18);
  drawRidge(h * 0.9, [[0.08, 0.2, 0.16], [0.52, 0.24, 0.2], [0.93, 0.18, 0.16]], '#0d1419');

  // 5. 斜插古剑（剑尖入石，剑柄映在黑日前）+ 朱砂红绸
  const tx = w * 0.53, ty = h * 0.77;
  const bl = h * 0.37;
  const bw = Math.max(3.6, h * 0.026);
  ctx.save();
  ctx.translate(tx, ty);
  ctx.rotate(-0.17);

  const bladeGrad = ctx.createLinearGradient(-bw, 0, bw, 0);
  bladeGrad.addColorStop(0, '#3f4d57');
  bladeGrad.addColorStop(0.48, '#aebec8');
  bladeGrad.addColorStop(0.52, '#e2edf2');
  bladeGrad.addColorStop(1, '#5b6b76');
  ctx.fillStyle = bladeGrad;
  ctx.beginPath();
  ctx.moveTo(-bw, -bl);
  ctx.lineTo(-bw * 0.92, -bl * 0.12);
  ctx.lineTo(0, 0);
  ctx.lineTo(bw * 0.92, -bl * 0.12);
  ctx.lineTo(bw, -bl);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = '#0a1015';
  ctx.lineWidth = u * 0.65;
  ctx.stroke();
  ctx.strokeStyle = 'rgba(238,246,250,0.6)';
  ctx.lineWidth = u * 0.55;
  ctx.beginPath(); ctx.moveTo(0, -bl * 0.94); ctx.lineTo(0, -bl * 0.06); ctx.stroke();

  const gy = -bl;
  const hiltLen = h * 0.105;

  // 红绸飘带（先画在护手后方）
  const ribbon = (dir: number, len: number, lift: number, col: string): void => {
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.moveTo(-bw * 1.2, gy + u * 0.6);
    ctx.bezierCurveTo(dir * len * 0.34, gy - lift * h - u * 3.5, dir * len * 0.72, gy + lift * h * 0.55 + u * 1.5, dir * len, gy - lift * h * 0.4);
    // 飘向末端的燕尾尖角（不用平切方头）
    ctx.lineTo(dir * len * 0.86, gy - lift * h * 0.38 + u * 3.8);
    ctx.bezierCurveTo(dir * len * 0.68, gy + lift * h * 0.55 + u * 5.2, dir * len * 0.32, gy - lift * h - u * 3.5 + u * 5.4, -bw * 1.2, gy + u * 3.2);
    ctx.closePath();
    ctx.fill();
  };
  ribbon(-1, w * 0.2, 0.075, '#c94f3a');
  ribbon(-1, w * 0.15, -0.05, '#9e3325');
  ribbon(1, w * 0.14, 0.06, '#b84432');

  // 鎏金护手（云头翼形）
  ctx.fillStyle = '#d8b574';
  ctx.beginPath();
  ctx.moveTo(-bw * 2.7, gy - u * 1.8);
  ctx.quadraticCurveTo(-bw * 1.5, gy - u * 0.5, 0, gy - u * 2.2);
  ctx.quadraticCurveTo(bw * 1.5, gy - u * 0.5, bw * 2.7, gy - u * 1.8);
  ctx.quadraticCurveTo(bw * 1.8, gy + u * 1.8, 0, gy + u * 2.4);
  ctx.quadraticCurveTo(-bw * 1.8, gy + u * 1.8, -bw * 2.7, gy - u * 1.8);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = '#2a1f10';
  ctx.lineWidth = u * 0.5;
  ctx.stroke();

  // 缠绳剑柄 + 金箍
  ctx.fillStyle = '#1a1613';
  ctx.fillRect(-bw * 0.46, gy - hiltLen, bw * 0.92, hiltLen);
  ctx.strokeStyle = '#c9a86a';
  ctx.lineWidth = u * 0.7;
  for (let i = 0; i < 4; i++) {
    const yy = gy - hiltLen + (i + 0.5) * (hiltLen / 4);
    ctx.beginPath(); ctx.moveTo(-bw * 0.44, yy - u); ctx.lineTo(bw * 0.44, yy + u); ctx.stroke();
  }
  ctx.strokeStyle = '#d8b574';
  ctx.lineWidth = u * 1.1;
  ctx.beginPath(); ctx.arc(0, gy - hiltLen - bw * 0.85, bw * 0.78, 0, Math.PI * 2); ctx.stroke();
  ctx.restore();

  // 剑冢石唇（压住剑尖，让剑真正「插进石头里」）
  ctx.fillStyle = '#0b1015';
  ctx.beginPath();
  ctx.moveTo(tx - u * 15, ty + u * 12);
  ctx.lineTo(tx - u * 9, ty - u * 3.5);
  ctx.lineTo(tx - u * 2, ty - u * 5.5);
  ctx.lineTo(tx + u * 6, ty - u * 3);
  ctx.lineTo(tx + u * 14, ty + u * 10);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(216,181,116,0.32)';
  ctx.lineWidth = u * 0.6;
  ctx.beginPath();
  ctx.moveTo(tx - u * 9, ty - u * 3.5); ctx.lineTo(tx - u * 2, ty - u * 5.5); ctx.lineTo(tx + u * 6, ty - u * 3);
  ctx.stroke();

  // 周围半埋断剑剪影
  const broken: Array<[number, number, number, number]> = [
    [0.17, 0.88, 0.12, 0.11], [0.3, 0.84, -0.16, 0.09], [0.74, 0.85, 0.18, 0.12], [0.87, 0.92, -0.1, 0.1],
  ];
  for (const [fx, fy, ang, lh] of broken) {
    ctx.save();
    ctx.translate(w * fx, h * fy);
    ctx.rotate(ang);
    const bl2 = h * lh, bw2 = Math.max(2, bw * 0.52);
    ctx.fillStyle = '#070b0f';
    ctx.fillRect(-bw2, -bl2, bw2 * 2, bl2);
    ctx.fillRect(-bw2 * 2.6, -bl2 - 1, bw2 * 5.2, 2.4);
    ctx.strokeStyle = 'rgba(201,168,106,0.24)';
    ctx.lineWidth = u * 0.45;
    ctx.beginPath(); ctx.moveTo(-bw2, -bl2); ctx.lineTo(-bw2, 0); ctx.stroke();
    ctx.restore();
  }

  // 6. 底部压暗与浮金余烬
  const vig = ctx.createLinearGradient(0, h * 0.72, 0, h);
  vig.addColorStop(0, 'rgba(8,12,15,0)');
  vig.addColorStop(1, 'rgba(8,12,15,0.88)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, h * 0.72, w, h * 0.28);

  let s = 20261229;
  for (let i = 0; i < 26; i++) {
    s = (s * 16807) % 2147483647;
    const ex = (s % 1000) / 1000 * w;
    s = (s * 16807) % 2147483647;
    const ey = (0.25 + (s % 1000) / 1000 * 0.68) * h;
    ctx.fillStyle = `rgba(232,198,128,${0.2 + (i % 5) * 0.1})`;
    ctx.beginPath(); ctx.arc(ex, ey, u * (0.35 + (i % 3) * 0.2), 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}

function chapterVistaTexture(scene: Phaser.Scene, w: number, h: number): string {
  const rw = Math.max(120, Math.round(w)), rh = Math.max(80, Math.round(h));
  const key = `chapter-vista/v1/${rw}x${rh}`;
  return bakeCanvasTexture(scene, key, rw * 2, rh * 2, (ctx) => {
    ctx.scale(2, 2);
    paintChapterVista(ctx, rw, rh);
  });
}

/** 章节徽章：切角墨金底 + 小图标 + 暖象牙字（替代普通灰方框） */
function drawChapterBadge(
  scene: Phaser.Scene,
  parent: Phaser.GameObjects.Container,
  x: number, y: number, w: number, h: number,
  label: string, glyph: 'beast' | 'metal' | 'orb',
): void {
  const g = scene.add.graphics();
  paintChamfer(g, x, y, w, h, {
    cut: 7, fill: 0x12181c, fillAlpha: 0.92, stroke: 0xc9a86a, strokeAlpha: 0.46, lineWidth: 1, shadow: false,
  });
  g.fillStyle(0xc9a86a, 0.5);
  g.fillRect(x + 9, y + 1, w - 18, 1);
  parent.add(g);
  const iconSize = h >= 32 ? 15 : 14;
  const fs = 11;
  const totalW = iconSize + 5 + label.length * (fs + 1.2);
  const startX = x + (w - totalW) / 2;
  const icon = scene.add.image(startX + iconSize / 2, y + h / 2, glyphTexture(scene, glyph))
    .setDisplaySize(iconSize, iconSize).setTint(0xd9b46c);
  parent.add(icon);
  parent.add(scene.add.text(startX + iconSize + 5, y + h / 2, label, {
    fontFamily: FONT, fontSize: `${fs}px`, color: '#e6dcc6',
  }).setOrigin(0, 0.5));
}

/** 画卷装裱金线外框 + 内细线 + 右下角朱砂小印「壹」 */
function frameChapterVista(
  scene: Phaser.Scene,
  parent: Phaser.GameObjects.Container,
  x: number, y: number, w: number, h: number,
): void {
  const key = chapterVistaTexture(scene, w, h);
  parent.add(scene.add.image(x + w / 2, y + h / 2, key).setDisplaySize(w, h));
  const g = scene.add.graphics();
  paintChamfer(g, x, y, w, h, {
    cut: 10, fill: 0x000000, fillAlpha: 0, stroke: 0xc9a86a, strokeAlpha: 0.58, lineWidth: 1.2, shadow: false,
  });
  g.lineStyle(1, 0xc9a86a, 0.16);
  g.strokeRect(x + 6, y + 6, w - 12, h - 12);
  // 右下角朱砂小印
  const seal = 23, sx = x + w - seal - 14, sy = y + h - seal - 14;
  g.fillStyle(0xb83f2e, 0.92);
  g.fillRect(sx, sy, seal, seal);
  g.lineStyle(1, 0xf0d49a, 0.7);
  g.strokeRect(sx + 2, sy + 2, seal - 4, seal - 4);
  parent.add(g);
  parent.add(scene.add.text(sx + seal / 2, sy + seal / 2 - 0.5, '壹', {
    fontFamily: DISPLAY_FONT, fontSize: '12px', color: '#f7e7cf',
  }).setOrigin(0.5));
}

export class CinematicMenuScene extends Phaser.Scene {
  private backgroundRoot!: Phaser.GameObjects.Container;
  private effectsRoot!: Phaser.GameObjects.Container;
  private uiRoot!: Phaser.GameObjects.Container;
  private modal: Phaser.GameObjects.Container | null = null;
  private modalKind: ModalKind = null;
  /** 浮层特有的清理（滚动监听 / 遮罩），关闭或重建时调用 */
  private modalCleanup: (() => void) | null = null;
  /** 当前浮层面板的尺寸（createModal 写入，内容排布读它） */
  private modalWidth = 0;
  private modalHeight = 0;
  private resizeDebounce: Phaser.Time.TimerEvent | null = null;
  private embers: Ember[] = [];
  private fogBands: FogBand[] = [];
  private lightning!: Phaser.GameObjects.Graphics;
  private flash!: Phaser.GameObjects.Rectangle;
  private lightningCountdown = 1.4;
  private lightningAlpha = 0;
  private elapsed = 0;
  private navigating = false;

  constructor() {
    super('MenuCinematic');
  }

  create(): void {
    applyRenderScale(this);
    this.navigating = false;
    // 场景实例是复用的：`scene.start()` 只会重跑 create，不会重新 new。
    // 这两个字段若不清，从游戏 / 图鉴 / 说明返回主菜单后仍指向早已销毁的旧容器，
    // `showChapter()` / `showRecords()` 开头的 `if (this.modal) return` 会直接返回
    // —— 表现就是「点按钮完全没反应」。
    this.modal = null;
    this.modalKind = null;
    this.build(true);
    this.scale.on('resize', this.onResize);
    this.input.keyboard?.on('keydown-ESC', this.onEscape, this);
    this.events.once('shutdown', this.onShutdown, this);
  }

  private onShutdown(): void {
    this.scale.off('resize', this.onResize);
    this.input.keyboard?.off('keydown-ESC', this.onEscape, this);
    this.resizeDebounce?.remove();
    this.resizeDebounce = null;
    // 销毁时一并断掉引用，别把已死的容器留在字段里
    this.modalCleanup?.();
    this.modalCleanup = null;
    this.modal = null;
    this.modalKind = null;
  }

  private onEscape(): void {
    if (this.modal) this.closeModal();
  }

  private onResize = (): void => {
    applyRenderScale(this);
    this.resizeDebounce?.remove();
    this.resizeDebounce = this.time.delayedCall(160, () => this.rebuild());
  };

  private rebuild(): void {
    if (!this.scene.isActive()) return;
    const reopen = this.modalKind;
    this.tweens.killAll();
    this.time.removeAllEvents();
    this.modal = null;
    this.modalKind = null;
    this.modalCleanup?.();
    this.modalCleanup = null;
    this.backgroundRoot?.destroy(true);
    this.effectsRoot?.destroy(true);
    this.uiRoot?.destroy(true);
    this.build(false);
    if (reopen === 'chapter') this.showChapter();
    if (reopen === 'records') this.showRecords();
    if (reopen === 'victory') this.showVictoryLog(0, 0);
  }

  private build(animate: boolean): void {
    const W = viewW(this);
    const H = viewH(this);
    this.embers = [];
    this.fogBands = [];
    this.lightningCountdown = 1.4;
    this.lightningAlpha = 0;
    this.backgroundRoot = this.add.container(0, 0).setDepth(0);
    this.effectsRoot = this.add.container(0, 0).setDepth(2);
    this.uiRoot = this.add.container(0, 0).setDepth(10);

    this.buildBackdrop(W, H);
    this.buildAtmosphere(W, H);
    this.buildInterface(W, H);
    this.buildFrame(W, H);

    if (animate) {
      this.cameras.main.fadeIn(420, 0, 0, 0);
      this.uiRoot.setAlpha(0);
      this.uiRoot.y = 12;
      this.tweens.add({
        targets: this.uiRoot,
        alpha: 1,
        y: 0,
        duration: 650,
        ease: 'Cubic.Out',
      });
    }
  }

  // ---------------------------------------------------------------------------
  // 静态美术：整幅只烘焙一次
  // ---------------------------------------------------------------------------

  private buildBackdrop(W: number, H: number): void {
    // 右侧主视觉烘焙上限提升到 1920×1200，高分屏下剑格浮雕与山体棱线更锐利
    const bakeScale = Math.min(2, 1920 / W, 1200 / H);
    const bw = Math.max(2, Math.round(W * bakeScale));
    const bh = Math.max(2, Math.round(H * bakeScale));
    const key = bakeCanvasTexture(this, `cinematic-menu/swordtomb-v5-${bw}x${bh}`, bw, bh, (ctx, w, h) => {
      paintSwordTombKeyArt(ctx, w, h, rng(20261223 + bw * 3 + bh));
    });

    const image = this.add.image(W / 2, H / 2, key).setDisplaySize(W, H);
    this.backgroundRoot.add(image);
  }

  // ---------------------------------------------------------------------------
  // 动态气氛
  // ---------------------------------------------------------------------------

  private buildAtmosphere(W: number, H: number): void {
    const fogKey = bakeCanvasTexture(this, 'cinematic-menu/fog-v1', 768, 192, (ctx, w, h) => {
      const random = rng(991);
      for (let i = 0; i < 14; i++) {
        const x = random() * w;
        const y = h * (0.30 + random() * 0.42);
        const r = h * (0.28 + random() * 0.45);
        const g = ctx.createRadialGradient(x, y, 0, x, y, r);
        g.addColorStop(0, 'rgba(174,184,177,0.18)');
        g.addColorStop(1, 'rgba(174,184,177,0)');
        ctx.fillStyle = g;
        ctx.fillRect(x - r, y - r, r * 2, r * 2);
      }
    });

    for (let i = 0; i < 3; i++) {
      const width = W * (1.0 + i * 0.18);
      const fog = this.add.image(W * (0.15 + i * 0.37), H * (0.52 + i * 0.13), fogKey)
        .setDisplaySize(width, width / 4)
        .setAlpha(0.20 - i * 0.035);
      this.effectsRoot.add(fog);
      this.fogBands.push({ image: fog, speed: 3.2 + i * 1.8 });
    }

    const emberKey = bakeCanvasTexture(this, 'cinematic-menu/ember-v1', 20, 20, (ctx) => {
      const g = ctx.createRadialGradient(10, 10, 0, 10, 10, 10);
      g.addColorStop(0, 'rgba(255,231,170,0.95)');
      g.addColorStop(0.20, 'rgba(224,158,73,0.75)');
      g.addColorStop(1, 'rgba(184,87,24,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 20, 20);
    });
    const random = rng(20261126);
    const count = W < 600 ? 16 : 26;
    for (let i = 0; i < count; i++) {
      const ember = this.add.image(random() * W, random() * H, emberKey)
        .setScale(0.20 + random() * 0.48)
        .setAlpha(0.18 + random() * 0.48);
      this.effectsRoot.add(ember);
      this.embers.push({
        image: ember,
        speed: 5 + random() * 15,
        drift: -4 + random() * 10,
        phase: random() * TAU,
      });
    }

    this.lightning = this.add.graphics();
    this.effectsRoot.add(this.lightning);
    this.flash = this.add.rectangle(W / 2, H / 2, W, H, 0xc6d9dc, 0);
    this.effectsRoot.add(this.flash);
  }

  private strikeLightning(): void {
    const W = viewW(this);
    const H = viewH(this);
    const portraitSky = H > W * 1.12;
    const startX = W * (portraitSky ? 0.46 + Math.random() * 0.1 : 0.64 + Math.random() * 0.18);
    const endY = H * (portraitSky ? 0.40 + Math.random() * 0.04 : 0.46 + Math.random() * 0.15);
    const points: Array<{ x: number; y: number }> = [{ x: startX, y: -8 }];
    const segments = 11;
    for (let i = 1; i <= segments; i++) {
      const t = i / segments;
      points.push({
        x: startX + Math.sin(t * 2.8) * W * 0.055 + (Math.random() - 0.5) * W * 0.055,
        y: endY * t,
      });
    }
    this.lightning.clear();
    this.lightning.lineStyle(7, 0xb9d8df, 0.09);
    this.lightning.beginPath();
    this.lightning.moveTo(points[0].x, points[0].y);
    for (let i = 1; i < points.length; i++) this.lightning.lineTo(points[i].x, points[i].y);
    this.lightning.strokePath();
    this.lightning.lineStyle(1.6, 0xe5f4f3, 0.92);
    this.lightning.beginPath();
    this.lightning.moveTo(points[0].x, points[0].y);
    for (let i = 1; i < points.length; i++) this.lightning.lineTo(points[i].x, points[i].y);
    this.lightning.strokePath();
    for (let i = 3; i < points.length - 2; i += 4) {
      const p = points[i];
      this.lightning.lineStyle(1, 0xd7eeed, 0.58);
      this.lightning.beginPath();
      this.lightning.moveTo(p.x, p.y);
      this.lightning.lineTo(p.x + W * 0.045, p.y + H * 0.055);
      this.lightning.lineTo(p.x + W * 0.025, p.y + H * 0.12);
      this.lightning.strokePath();
    }
    this.lightningAlpha = 1;
    this.flash.setAlpha(0.075);
  }

  update(_time: number, delta: number): void {
    const dt = Math.min(0.05, Math.max(0, delta / 1000));
    this.elapsed += dt;
    const W = viewW(this);
    const H = viewH(this);

    for (const band of this.fogBands) {
      band.image.x += band.speed * dt;
      if (band.image.x - band.image.displayWidth / 2 > W) {
        band.image.x = -band.image.displayWidth / 2;
      }
    }
    for (const ember of this.embers) {
      ember.image.y -= ember.speed * dt;
      ember.image.x += (ember.drift + Math.sin(this.elapsed * 0.8 + ember.phase) * 3) * dt;
      if (ember.image.y < -20 || ember.image.x < -30 || ember.image.x > W + 30) {
        ember.image.setPosition(Math.random() * W, H + 15 + Math.random() * 45);
      }
    }

    this.lightningCountdown -= dt;
    if (this.lightningCountdown <= 0) {
      this.strikeLightning();
      this.lightningCountdown = 4.2 + Math.random() * 4.8;
    }
    if (this.lightningAlpha > 0) {
      this.lightningAlpha = Math.max(0, this.lightningAlpha - dt * 4.8);
      this.lightning.setAlpha(this.lightningAlpha * (0.72 + Math.random() * 0.28));
      this.flash.setAlpha(this.lightningAlpha * 0.065);
    }
  }

  // ---------------------------------------------------------------------------
  // 界面
  // ---------------------------------------------------------------------------

  private buildInterface(W: number, H: number): void {
    const landscape = W >= 760 && W / H >= 1.25;
    const compact = landscape && H < 480;
    const k = landscape
      ? clamp(Math.min(W / 1280, H / 720), 0.68, 1.15)
      : clamp(W / 430, 0.78, 1.12);
    const left = landscape ? Math.max(40, W * 0.058) : W / 2;
    const titleY = landscape ? H * (compact ? 0.085 : 0.105) : H * 0.075;
    const origin = landscape ? 0 : 0.5;

    const eyebrow = this.add.text(left, titleY, '幸存者肉鸽  /  Survivors-like GAME', {
      fontFamily: FONT,
      fontSize: `${Math.round(11 * k)}px`,
      color: GOLD,
    }).setOrigin(origin, 0);
    this.uiRoot.add(eyebrow);

    const titleSize = Math.round((compact ? 62 : landscape ? 82 : 68) * k);
    const title = this.add.text(left, titleY + 24 * k, '老  雷', {
      fontFamily: DISPLAY_FONT,
      fontSize: `${titleSize}px`,
      color: IVORY,
      stroke: '#4d402d',
      strokeThickness: 1,
    }).setOrigin(origin, 0).setShadow(0, 5, '#000000', 12);
    this.uiRoot.add(title);

    const subtitleY = titleY + (compact ? 94 : 116) * k;
    const subtitle = this.add.text(left, subtitleY, '幸  存  者', {
      fontFamily: DISPLAY_FONT,
      fontSize: `${Math.round((compact ? 23 : 30) * k)}px`,
      color: BRIGHT_GOLD,
    }).setOrigin(origin, 0).setShadow(0, 3, '#000000', 8);
    this.uiRoot.add(subtitle);

    const englishY = subtitleY + 40 * k;
    const english = this.add.text(left, englishY, 'T H U N D E R B O U N D   ·   S U R V I V O R', {
      fontFamily: 'Georgia, serif',
      fontSize: `${Math.round(10 * k)}px`,
      color: MUTED,
    }).setOrigin(origin, 0);
    this.uiRoot.add(english);

    const ruleWidth = landscape ? Math.min(360, W * 0.29) : Math.min(300, W * 0.68);
    const ruleX = landscape ? left : left - ruleWidth / 2;
    const rule = this.add.graphics();
    rule.lineStyle(1, 0xc9a86a, 0.36);
    rule.lineBetween(ruleX, englishY + 25 * k, ruleX + ruleWidth, englishY + 25 * k);
    rule.fillStyle(0xc9a86a, 0.72);
    rule.fillTriangle(
      ruleX - 1, englishY + 22 * k,
      ruleX + 5, englishY + 25 * k,
      ruleX - 1, englishY + 28 * k,
    );
    this.uiRoot.add(rule);

    const buttonW = landscape ? clamp(W * 0.30, 310, 420) : Math.min(W - 40, 430);
    // 四个按钮（启程 / 图鉴 / 说明 / 战绩）：行高与间距按屏高收紧，
    // 保证最下面那个按钮不会压到左下角的版本号。
    const buttonH = compact ? 44 : landscape ? 56 : 60;
    const gap = compact ? 44 : landscape ? Math.min(64, H * 0.115) : Math.min(72, H * 0.088);
    // 竖屏按钮组下移到 0.545H 起：把上方整块净空留给黑日巨剑主视觉，同时底部仍给版本号留足空位
    const startY = landscape ? H * (compact ? 0.46 : 0.50) : H * 0.545;
    const buttonX = landscape ? left + buttonW / 2 : W / 2;

    this.createButton(this.uiRoot, buttonX, startY, buttonW, buttonH, {
      label: '启  程',
      subtitle: '第一章 · 东南山脉',
      english: 'BEGIN THE JOURNEY',
      action: 'chapter',
      primary: true,
      onClick: () => this.showChapter(),
    });
    this.createButton(this.uiRoot, buttonX, startY + gap, buttonW, buttonH, {
      label: '万法图鉴',
      subtitle: '法术、妖兽与灵宝',
      english: 'THE CODEX',
      action: 'codex',
      onClick: () => this.navigateTo('Codex'),
    });
    this.createButton(this.uiRoot, buttonX, startY + gap * 2, buttonW, buttonH, {
      label: '玩法说明',
      subtitle: '玩法流程与各类减益',
      english: 'HOW TO PLAY',
      action: 'guide',
      onClick: () => this.navigateTo('Guide'),
    });
    this.createButton(this.uiRoot, buttonX, startY + gap * 3, buttonW, buttonH, {
      label: '修行战绩',
      subtitle: '查看此生的修行痕迹',
      english: 'LEGACY & RECORDS',
      action: 'records',
      onClick: () => this.showRecords(),
    });

    if (landscape && W >= 1000) {
      const chapter = this.add.text(W - 44, H - 92, '第一章  /  东南山脉\n\n雷暴将至，诸邪退散', {
        fontFamily: FONT,
        fontSize: '12px',
        color: '#b5b2a8',
        align: 'right',
        lineSpacing: 4,
      }).setOrigin(1, 0.5);
      this.uiRoot.add(chapter);
      const mark = this.add.graphics();
      mark.lineStyle(1, 0xc9a86a, 0.48);
      mark.lineBetween(W - 44, H - 132, W - 44, H - 52);
      this.uiRoot.add(mark);
    }

    const version = this.add.text(18, H - 20, `${GAME_VERSION_LABEL}  ·  CINEMATIC`, {
      fontFamily: FONT,
      fontSize: '10px',
      color: '#737974',
    }).setOrigin(0, 0.5);
    this.uiRoot.add(version);

  }

  private buildFrame(W: number, H: number): void {
    const frame = this.add.graphics();
    frame.fillStyle(0x000000, 0.82);
    frame.fillRect(0, 0, W, 4);
    frame.fillRect(0, H - 4, W, 4);
    frame.lineStyle(1, 0xc9a86a, 0.15);
    frame.lineBetween(18, 16, W - 18, 16);
    this.uiRoot.add(frame);
  }

  private createButton(
    root: Phaser.GameObjects.Container,
    x: number,
    y: number,
    width: number,
    height: number,
    options: {
      label: string;
      subtitle?: string;
      english: string;
      action: string;
      primary?: boolean;
      /** 居中对称款（用于「返回」等次级按钮）：文字居中、两侧短金线、不挂右侧圆点与右下英文 */
      centered?: boolean;
      onClick: () => void;
    },
  ): Phaser.GameObjects.Container {
    const primary = options.primary === true;
    const container = this.add.container(x, y).setSize(width, height).setData('action', options.action);
    const plate = this.add.graphics();
    const cut = 10;
    const centered = options.centered === true;
    const drawPlate = (hover: boolean): void => {
      plate.clear();
      plate.fillStyle(primary ? 0x332b1e : 0x11171a, hover ? 0.96 : primary ? 0.86 : 0.78);
      plate.beginPath();
      plate.moveTo(-width / 2 + cut, -height / 2);
      plate.lineTo(width / 2, -height / 2);
      plate.lineTo(width / 2, height / 2 - cut);
      plate.lineTo(width / 2 - cut, height / 2);
      plate.lineTo(-width / 2, height / 2);
      plate.lineTo(-width / 2, -height / 2 + cut);
      plate.closePath();
      plate.fillPath();
      plate.lineStyle(hover ? 1.5 : 1, primary || centered ? 0xc9a86a : 0x8f8979,
        hover ? 0.88 : primary ? 0.62 : centered ? 0.45 : 0.32);
      plate.strokePath();
      if (centered && !primary) {
        plate.fillStyle(0xc9a86a, hover ? 0.9 : 0.55);
        plate.fillRect(-width / 2 + 18, -0.5, 22, 1);
        plate.fillRect(width / 2 - 40, -0.5, 22, 1);
        plate.fillPoints([
          new Phaser.Geom.Point(-width / 2 + 44, -2.5), new Phaser.Geom.Point(-width / 2 + 47, 0),
          new Phaser.Geom.Point(-width / 2 + 44, 2.5), new Phaser.Geom.Point(-width / 2 + 41, 0),
        ], true);
        plate.fillPoints([
          new Phaser.Geom.Point(width / 2 - 44, -2.5), new Phaser.Geom.Point(width / 2 - 41, 0),
          new Phaser.Geom.Point(width / 2 - 44, 2.5), new Phaser.Geom.Point(width / 2 - 47, 0),
        ], true);
      }
      if (!centered || primary) {
        plate.fillStyle(primary ? 0xe1bd78 : 0xa9a391, hover ? 1 : 0.68);
        plate.fillRect(-width / 2, -height / 2 + 9, primary ? 3 : 2, height - 18);
      }
      if (primary) {
        plate.fillStyle(0xc9a86a, hover ? 0.14 : 0.07);
        plate.fillTriangle(-width / 2 + 4, -height / 2, width / 2, -height / 2, -width / 2 + 4, height / 2);
      }
    };
    drawPlate(false);
    container.add(plate);

    const textX = centered && !primary ? 0 : -width / 2 + (primary ? 28 : 23);
    const label = this.add.text(textX, options.subtitle && !centered ? -9 : -2, options.label, {
      fontFamily: centered && !primary ? DISPLAY_FONT : FONT,
      fontSize: `${Math.round(clamp(height * (centered ? 0.33 : 0.32), 16, 21))}px`,
      color: primary ? BRIGHT_GOLD : centered ? '#e6dcc6' : IVORY,
      fontStyle: primary ? 'bold' : 'normal',
    }).setOrigin(centered && !primary ? 0.5 : 0, 0.5);
    container.add(label);

    if (options.subtitle) {
      const subtitle = this.add.text(textX, height * 0.25, options.subtitle, {
        fontFamily: FONT,
        fontSize: `${Math.round(clamp(height * 0.18, 10, 12))}px`,
        color: '#8f918b',
      }).setOrigin(0, 0.5);
      container.add(subtitle);
    }

    if (!centered) {
      const arrow = this.add.text(width / 2 - 22, -1, primary ? '›' : '·', {
        fontFamily: 'Georgia, serif',
        fontSize: primary ? '30px' : '22px',
        color: primary ? BRIGHT_GOLD : GOLD,
      }).setOrigin(0.5);
      container.add(arrow);

      const english = this.add.text(width / 2 - 20, height / 2 - 10, options.english, {
        fontFamily: 'Georgia, serif',
        fontSize: '8px',
        color: '#686d68',
      }).setOrigin(1, 0.5);
      container.add(english);
    }

    const hit = this.add.zone(0, 0, width, height).setInteractive({ useHandCursor: true });
    container.add(hit);
    hit.on('pointerover', () => {
      if (this.navigating) return;
      drawPlate(true);
      label.setColor(primary ? '#fff0c8' : BRIGHT_GOLD);
      this.tweens.add({ targets: container, scaleX: 1.012, scaleY: 1.012, duration: 110 });
    });
    hit.on('pointerout', () => {
      drawPlate(false);
      label.setColor(primary ? BRIGHT_GOLD : IVORY);
      this.tweens.add({ targets: container, scaleX: 1, scaleY: 1, duration: 110 });
    });
    hit.on('pointerdown', () => {
      if (!this.navigating) options.onClick();
    });
    root.add(container);
    return container;
  }

  // ---------------------------------------------------------------------------
  // 章节与战绩浮层
  // ---------------------------------------------------------------------------

  private createModal(
    kind: Exclude<ModalKind, null>,
    size?: { width?: number; height?: number },
  ): Phaser.GameObjects.Container {
    this.closeModal();
    this.modalKind = kind;
    const W = viewW(this);
    const H = viewH(this);
    const modal = this.add.container(0, 0).setDepth(100);
    this.modal = modal;
    const blocker = this.add.zone(W / 2, H / 2, W, H).setInteractive();
    modal.add(blocker);
    modal.add(this.add.rectangle(W / 2, H / 2, W, H, 0x020405, 0.80));

    const portrait = H > W * 1.12;
    const width = size?.width ?? (portrait ? W - 30 : Math.min(800, W - 56));
    const height = size?.height ?? Math.min(portrait ? 570 : 450, H - 64);
    // 面板尺寸记在场景上：内容排布要读它，而内容又是由调用方按尺寸算的
    this.modalWidth = width;
    this.modalHeight = height;
    const panel = this.add.container(W / 2, H / 2);
    modal.add(panel);
    const cut = 16;
    const plate = this.add.graphics();
    plate.fillStyle(0x0c1215, 0.98);
    plate.beginPath();
    plate.moveTo(-width / 2 + cut, -height / 2);
    plate.lineTo(width / 2 - cut, -height / 2);
    plate.lineTo(width / 2, -height / 2 + cut);
    plate.lineTo(width / 2, height / 2 - cut);
    plate.lineTo(width / 2 - cut, height / 2);
    plate.lineTo(-width / 2 + cut, height / 2);
    plate.lineTo(-width / 2, height / 2 - cut);
    plate.lineTo(-width / 2, -height / 2 + cut);
    plate.closePath();
    plate.fillPath();
    plate.lineStyle(1, 0xc9a86a, 0.55);
    plate.strokePath();
    plate.lineStyle(1, 0xc9a86a, 0.12);
    plate.strokeRect(-width / 2 + 10, -height / 2 + 10, width - 20, height - 20);
    panel.add(plate);

    const close = this.add.text(width / 2 - 27, -height / 2 + 25, '×', {
      fontFamily: 'Arial, sans-serif',
      fontSize: '26px',
      color: '#b8b3a7',
      padding: { left: 8, right: 8, top: 2, bottom: 4 },
    }).setOrigin(0.5).setData('action', 'close-modal');
    close.setInteractive({ useHandCursor: true });
    close.on('pointerover', () => close.setColor('#ffffff'));
    close.on('pointerout', () => close.setColor('#b8b3a7'));
    close.on('pointerdown', () => this.closeModal());
    panel.add(close);

    panel.setScale(0.985).setAlpha(0);
    this.tweens.add({ targets: panel, scaleX: 1, scaleY: 1, alpha: 1, duration: 180, ease: 'Cubic.Out' });
    return panel;
  }

  private showChapter(): void {
    if (this.modal) return;
    const W = viewW(this);
    const H = viewH(this);
    const portrait = H > W * 1.12;
    if (!portrait) {
      // 横屏：左栏章节信息 + 要点行卡 + 主按钮，右栏整幅「雷暴剑冢」画卷（消灭右半屏纯黑空白）
      const mw = Math.min(840, W - 56);
      const mh = Math.min(430, H - 56);
      const panel = this.createModal('chapter', { width: mw, height: mh });
      const bounds = this.modalPanelBounds(panel);
      const left = -bounds.width / 2 + 38;
      const top = -bounds.height / 2;
      const leftColW = Math.min(352, bounds.width * 0.44);
      const rx = left + leftColW + 26;
      const rw = (bounds.width / 2 - 36) - rx;
      frameChapterVista(this, panel, rx, top + 30, rw, bounds.height - 60);

      panel.add(this.add.text(left, top + 34, 'CHAPTER 01  /  THE SOUTHEAST RIDGE', {
        fontFamily: 'Georgia, serif', fontSize: '10.5px', color: GOLD,
      }));
      panel.add(this.add.text(left, top + 56, '东 南 山 脉', {
        fontFamily: DISPLAY_FONT, fontSize: '34px', color: IVORY,
      }).setShadow(0, 3, '#000000', 8));
      panel.add(this.add.text(left, top + 106, '惊雷撕开长夜，群山深处的妖潮随之苏醒。\n在五行术法与随机奇遇中求生，走到这场雷暴的尽头。', {
        fontFamily: FONT,
        fontSize: '12.5px',
        color: '#aaa69b',
        lineSpacing: 6,
        wordWrap: { width: leftColW },
      }));

      const badges: Array<[string, 'beast' | 'metal' | 'orb']> = [
        ['妖兽潮', 'beast'], ['五行术法', 'metal'], ['随机奇遇', 'orb'],
      ];
      const badgeGap = 8;
      const badgeW = (leftColW - badgeGap * 2) / 3;
      const tagY = top + 162;
      badges.forEach(([label, glyph], index) => {
        drawChapterBadge(this, panel, left + index * (badgeW + badgeGap), tagY, badgeW, 32, label, glyph);
      });

      // 本关要点小行卡（真实机制：妖潮成长、五行克制 ×2、三色坊市分工）
      const points: Array<[string, string, 'beast' | 'metal' | 'orb', number]> = [
        ['剑冢妖潮', '妖兽随时间变强变多', 'beast', 0xc94f3a],
        ['五行相克', '克制伤害 ×2 · 神使同属性免疫', 'metal', 0xd9b46c],
        ['三色坊市', '普通法术 · 灵宝熔铸 · 自选升级', 'orb', 0x6fa89e],
      ];
      const pW = leftColW;
      points.forEach(([title, sub, glyph, tint], i) => {
        const py = top + 208 + i * 40;
        const pg = this.add.graphics();
        paintChamfer(pg, left, py, pW, 34, {
          cut: 5, fill: 0x0f1519, fillAlpha: 0.75, stroke: 0xc9a86a, strokeAlpha: 0.18, lineWidth: 1, shadow: false,
        });
        panel.add(pg);
        panel.add(this.add.image(left + 19, py + 17, glyphTexture(this, glyph))
          .setDisplaySize(16, 16).setTint(tint));
        panel.add(this.add.text(left + 34, py + 17, title, {
          fontFamily: FONT, fontSize: '11.5px', color: '#e6dcc6',
        }).setOrigin(0, 0.5));
        panel.add(this.add.text(left + pW - 10, py + 17, sub, {
          fontFamily: FONT, fontSize: '10px', color: '#9b9588',
        }).setOrigin(1, 0.5));
      });

      this.createButton(panel, left + leftColW / 2, bounds.height / 2 - 42, leftColW, 52, {
        label: '进 入 关 卡',
        english: 'ENTER THE STORM',
        action: 'start-game',
        primary: true,
        onClick: () => this.navigateTo('Game'),
      });
      return;
    }

    // 竖屏：眉题 → 标题 → 描述 → 切角墨金徽章 → 水墨关卡小景 + 要点小注 → 主按钮（收紧多余高度）
    const mh = Math.min(512, H - 64);
    const panel = this.createModal('chapter', { width: W - 30, height: mh });
    const bounds = this.modalPanelBounds(panel);
    const left = -bounds.width / 2 + 32;
    const contentW = bounds.width - 64;
    const top = -bounds.height / 2;
    panel.add(this.add.text(left, top + 32, 'CHAPTER 01  /  THE SOUTHEAST RIDGE', {
      fontFamily: 'Georgia, serif', fontSize: '10.5px', color: GOLD,
    }));
    panel.add(this.add.text(left, top + 56, '东 南 山 脉', {
      fontFamily: DISPLAY_FONT, fontSize: '34px', color: IVORY,
    }).setShadow(0, 3, '#000000', 8));
    panel.add(this.add.text(left, top + 110, '惊雷撕开长夜，群山深处的妖潮随之苏醒。\n在五行术法与随机奇遇中求生，走到这场雷暴的尽头。', {
      fontFamily: FONT,
      fontSize: '13px',
      color: '#aaa69b',
      lineSpacing: 6,
      wordWrap: { width: contentW },
    }));

    const badges: Array<[string, 'beast' | 'metal' | 'orb']> = [
      ['妖兽潮', 'beast'], ['五行术法', 'metal'], ['随机奇遇', 'orb'],
    ];
    const badgeGap = 8;
    const badgeW = (contentW - badgeGap * 2) / 3;
    const tagY = top + 178;
    badges.forEach(([label, glyph], index) => {
      drawChapterBadge(this, panel, left + index * (badgeW + badgeGap), tagY, badgeW, 33, label, glyph);
    });

    const artY = top + 224;
    const artH = Math.max(100, (bounds.height / 2 - 108) - artY);
    frameChapterVista(this, panel, left, artY, contentW, artH);

    panel.add(this.add.text(0, artY + artH + 7, '五行轮劫 · 神使镇守 · 终章神之手', {
      fontFamily: FONT, fontSize: '10px', color: '#a89f8d',
    }).setOrigin(0.5, 0));

    this.createButton(panel, 0, bounds.height / 2 - 42, contentW, 50, {
      label: '进 入 关 卡',
      english: 'ENTER THE STORM',
      action: 'start-game',
      primary: true,
      onClick: () => this.navigateTo('Game'),
    });
  }

  private showRecords(): void {
    if (this.modal) return;
    const W = viewW(this);
    const H = viewH(this);
    const portrait = H > W * 1.12;
    // 战绩浮层要装下「最近 50 条陨落记录」，比章节浮层高一档
    const panel = this.createModal('records', {
      width: portrait ? W - 30 : Math.min(880, W - 56),
      height: Math.min(portrait ? 640 : 540, H - 56),
    });
    const bounds = this.modalPanelBounds(panel);
    const left = -bounds.width / 2 + 38;
    const top = -bounds.height / 2;
    const contentW = bounds.width - 76;
    // 横屏宽面板：左侧统计、右侧记录；窄面板（竖屏）：统计在上、记录在下
    const twoCol = !portrait && bounds.width >= 640;

    panel.add(this.add.text(left, top + 38, 'LEGACY  /  RECORDS OF CULTIVATION', {
      fontFamily: 'Georgia, serif', fontSize: '11px', color: GOLD,
    }));
    panel.add(this.add.text(left, top + 70, '修 行 战 绩', {
      fontFamily: DISPLAY_FONT, fontSize: '36px', color: IVORY,
    }));

    const save = SaveSystem.load();
    const victoryCount = SaveSystem.getVictoryLog().length;
    const stats: Array<[string, string]> = [
      ['累计修行', `${save.totalRuns} 次`],
      ['胜利次数', `${victoryCount} 次`],
      ['累计击杀', `${save.totalKills}`],
      ['最高等级', `Lv.${save.bestLevel}`],
      ['最长存活', formatTime(save.bestTime)],
      ['累计灵石', `${save.totalGems}`],
      ['武会参赛', `${save.arenaRuns} 次`],
    ];
    const statsW = twoCol ? contentW * 0.46 : contentW;
    const colW = statsW / 2;
    // 竖屏面板要横竖都排得下：7 项 = 4 行，行距从 66 收到 56，给下方陨落记录留出位置
    const statRowGap = twoCol ? 70 : 64;
    const statRows = Math.ceil(stats.length / 2);
    stats.forEach(([label, value], index) => {
      const col = index % 2;
      const row = Math.floor(index / 2);
      const x = left + col * colW;
      const y = top + 144 + row * statRowGap;
      panel.add(this.add.text(x, y, label, {
        fontFamily: FONT, fontSize: '11px', color: '#8e928c',
      }));
      const valueText = this.add.text(x, y + 20, value, {
        fontFamily: FONT_SERIF, fontSize: '21px', color: '#e8dcc4',
      });
      panel.add(valueText);
      if (row < statRows - 1) {
        const line = this.add.graphics();
        line.lineStyle(1, 0xc9a86a, 0.14);
        line.lineBetween(x, y + 54, x + colW - 24, y + 54);
        panel.add(line);
      }

      // 「胜利次数」可点：亮金色 + 金下划线 + 右侧小字提示，点开胜利记录详情页
      if (label === '胜利次数') {
        const VICTORY_GOLD = '#f0d49a';
        valueText.setColor(VICTORY_GOLD).setInteractive({ useHandCursor: true });
        valueText.on('pointerover', () => valueText.setColor('#fff3d6'));
        valueText.on('pointerout', () => valueText.setColor(VICTORY_GOLD));
        valueText.on('pointerdown', () => this.showVictoryLog(0, 0));
        const vg = this.add.graphics();
        vg.lineStyle(1, 0xc9a86a, 0.55);
        vg.lineBetween(x, y + 47, x + valueText.width, y + 47);
        panel.add(vg);
        panel.add(this.add.text(x + valueText.width + 16, y + 33, '查看每局详情 ›', {
          fontFamily: FONT, fontSize: '11px', color: GOLD,
        }).setOrigin(0, 0.5));
      }
    });

    // ---- 陨落记录（最近 50 条，分页）----
    const log = SaveSystem.getDeathLog();
    const listX = twoCol ? left + statsW + 26 : left;
    const listW = twoCol ? contentW - statsW - 26 : contentW;
    const statBottom = top + 144 + (statRows - 1) * statRowGap + 48;
    const listTop = twoCol ? top + 136 : statBottom + 28;
    const listBottom = bounds.height / 2 - 96;
    const rowH = 44;
    const perPage = Math.max(1, Math.floor((listBottom - listTop - 30) / rowH));
    const pageCount = Math.max(1, Math.ceil(log.length / perPage));

    const divider = this.add.graphics();
    divider.lineStyle(1, 0x8f8979, 0.22);
    if (twoCol) {
      divider.lineBetween(listX - 13, top + 136, listX - 13, listBottom);
    } else {
      divider.lineBetween(left, listTop - 16, left + contentW, listTop - 16);
    }
    panel.add(divider);

    // 翻页只重绘本区：统计与按钮不动
    const pageRoot = this.add.container(0, 0);
    panel.add(pageRoot);
    let page = 0;

    const renderPage = (): void => {
      pageRoot.removeAll(true);

      pageRoot.add(this.add.text(listX, listTop - 6, `陨 落 记 录`, {
        fontFamily: FONT, fontSize: '13px', color: BRIGHT_GOLD,
      }));
      pageRoot.add(this.add.text(listX + listW, listTop - 6, `共 ${log.length} 条`, {
        fontFamily: FONT, fontSize: '11px', color: '#858a85',
      }).setOrigin(1, 0));

      const startY = listTop + 24;
      if (log.length === 0) {
        pageRoot.add(this.add.text(listX + listW / 2, startY + 40, '尚无陨落记录 —— 活下来才是本事', {
          fontFamily: FONT, fontSize: '13px', color: '#858a85',
        }).setOrigin(0.5));
        return;
      }

      const slice = log.slice(page * perPage, (page + 1) * perPage);
      slice.forEach((rec, i) => {
        const y = startY + i * rowH;
        const no = page * perPage + i + 1;
        pageRoot.add(this.add.text(listX, y, `${String(no).padStart(2, '0')}   Lv.${rec.level}   存活 ${formatTime(rec.time)}`, {
          fontFamily: FONT, fontSize: '11px', color: '#858a85',
        }));
        pageRoot.add(this.add.text(listX, y + 16, formatDeathLine(rec), {
          fontFamily: FONT,
          fontSize: '13px',
          color: '#e0d5bd',
          wordWrap: { width: listW, useAdvancedWrap: true },
        }));
        const line = this.add.graphics();
        line.lineStyle(1, 0x8f8979, 0.12);
        line.lineBetween(listX, y + rowH - 6, listX + listW, y + rowH - 6);
        pageRoot.add(line);
      });

      if (pageCount > 1) {
        const pagerY = listBottom - 4;
        const prev = this.add.text(listX + listW / 2 - 58, pagerY, '‹ 上一页', {
          fontFamily: FONT, fontSize: '12px', color: page > 0 ? BRIGHT_GOLD : '#55585a',
        }).setOrigin(0.5);
        const next = this.add.text(listX + listW / 2 + 58, pagerY, '下一页 ›', {
          fontFamily: FONT, fontSize: '12px', color: page < pageCount - 1 ? BRIGHT_GOLD : '#55585a',
        }).setOrigin(0.5);
        const indicator = this.add.text(listX + listW / 2, pagerY, `${page + 1} / ${pageCount}`, {
          fontFamily: 'Georgia, serif', fontSize: '12px', color: '#b8b3a7',
        }).setOrigin(0.5);
        pageRoot.add([prev, next, indicator]);

        if (page > 0) {
          prev.setInteractive({ useHandCursor: true });
          prev.on('pointerdown', () => { page--; renderPage(); });
        }
        if (page < pageCount - 1) {
          next.setInteractive({ useHandCursor: true });
          next.on('pointerdown', () => { page++; renderPage(); });
        }
      }
    };
    renderPage();

    this.createButton(panel, 0, bounds.height / 2 - 38, Math.min(236, contentW), 44, {
      label: '返  回',
      english: 'BACK',
      action: 'close-records',
      centered: true,
      onClick: () => this.closeModal(),
    });
  }

  // ---------------------------------------------------------------------------
  // 胜利记录（每局通关的完整构建 + 伤害统计）
  // ---------------------------------------------------------------------------

  /**
   * 胜利记录详情页：顶部逐场切换（最新在前），下方四个页签。
   * 数据来自 `SaveSystem.getVictoryLog()` —— 由 `GameScene.showVictory` 落盘。
   */
  private showVictoryLog(initial = 0, initialTab = 0): void {
    const W = viewW(this);
    const H = viewH(this);
    const portrait = H > W * 1.12;
    const panel = this.createModal('victory', {
      width: portrait ? W - 30 : Math.min(880, W - 56),
      height: Math.min(portrait ? 640 : 560, H - 56),
    });
    const bounds = this.modalPanelBounds(panel);
    const left = -bounds.width / 2 + 38;
    const top = -bounds.height / 2;
    const contentW = bounds.width - 76;
    const bottom = bounds.height / 2;

    panel.add(this.add.text(left, top + 38, 'LEGACY  /  VICTORIES OF THE STORM', {
      fontFamily: 'Georgia, serif', fontSize: '11px', color: GOLD,
    }));
    panel.add(this.add.text(left, top + 68, '胜 利 记 录', {
      fontFamily: DISPLAY_FONT, fontSize: '34px', color: IVORY,
    }));

    const records = SaveSystem.getVictoryLog();
    const backToRecords = (): void => { this.closeModal(); this.showRecords(); };

    if (records.length === 0) {
      panel.add(this.add.text(0, -24, '尚无胜利记录', {
        fontFamily: FONT, fontSize: '18px', color: IVORY,
      }).setOrigin(0.5));
      panel.add(this.add.text(0, 8, '击败最终决战的神之手、通关东南山脉后，\n这一局的完整修行痕迹都会留在这里。', {
        fontFamily: FONT, fontSize: '12px', color: MUTED, align: 'center', lineSpacing: 6,
      }).setOrigin(0.5));
      this.createButton(panel, 0, bottom - 44, Math.min(236, contentW), 44, {
        label: '返  回', english: 'BACK', action: 'close-victory', centered: true, onClick: backToRecords,
      });
      return;
    }

    const tabDefs = ['属性', '五行法术', '法宝·灵宝', '伤害统计'];
    let cur = clamp(initial, 0, records.length - 1);
    let tab = clamp(initialTab, 0, tabDefs.length - 1);

    const selectorY = top + 116;
    const summaryY = top + 130;
    const tabY = summaryY + (portrait ? 42 : 24);
    const bodyTop = tabY + 32;
    const bodyBottom = bottom - 92;
    const availH = bodyBottom - bodyTop;

    const prevText = this.add.text(left, selectorY, '‹ 上一场', {
      fontFamily: FONT, fontSize: '13px', color: BRIGHT_GOLD,
    }).setOrigin(0, 0.5).setInteractive({ useHandCursor: true });
    const nextText = this.add.text(left + contentW, selectorY, '下一场 ›', {
      fontFamily: FONT, fontSize: '13px', color: BRIGHT_GOLD,
    }).setOrigin(1, 0.5).setInteractive({ useHandCursor: true });
    const indexText = this.add.text(left + contentW / 2, selectorY, '', {
      fontFamily: FONT, fontSize: '13px', color: IVORY,
    }).setOrigin(0.5);
    const summaryText = this.add.text(left + contentW / 2, summaryY, '', {
      fontFamily: FONT, fontSize: '11px', color: MUTED, align: 'center', lineSpacing: 4,
    }).setOrigin(0.5, 0);
    panel.add([prevText, nextText, indexText, summaryText]);

    const headG = this.add.graphics();
    panel.add(headG);

    const tabW = Math.min(140, contentW / tabDefs.length);
    const tabTexts = tabDefs.map((label, i) => {
      const t = this.add.text(left + i * tabW + tabW / 2, tabY, label, {
        fontFamily: FONT, fontSize: '12px', color: MUTED,
      }).setOrigin(0.5).setInteractive({ useHandCursor: true });
      t.on('pointerdown', () => { if (tab !== i) { tab = i; render(); } });
      panel.add(t);
      return t;
    });

    const body = this.add.container(0, 0);
    panel.add(body);

    // 内容超出可视区时：裁剪 + 拖动/滚轮滚动，替代旧的「…另有 N 项」截断。
    // 遮罩用世界坐标（panel 在屏幕中心），几何遮罩不随 body 平移。
    const maskShape = this.make.graphics({ x: 0, y: 0 }, false);
    maskShape.fillStyle(0xffffff, 1);
    maskShape.fillRect(W / 2 + left, H / 2 + bodyTop, contentW, availH);
    const bodyMask = maskShape.createGeometryMask();
    body.setMask(bodyMask);

    let scroll = 0;
    let scrollMax = 0;
    let dragStartY: number | null = null;
    let dragStartScroll = 0;
    let dragging = false;
    const dragRect = { x: W / 2 + left, y: H / 2 + bodyTop, w: contentW, h: availH };
    const scrollHint = this.add.text(left + contentW / 2, bodyBottom + 3, '', {
      fontFamily: FONT, fontSize: '10px', color: '#9b9b94',
    }).setOrigin(0.5, 0).setVisible(false);
    panel.add(scrollHint);
    const refreshHint = (): void => {
      if (scrollMax <= 0) { scrollHint.setVisible(false); return; }
      scrollHint.setVisible(true);
      scrollHint.setText(scroll >= scrollMax - 1
        ? '— 已到末尾 —'
        : (scroll <= 1 ? '↕ 上下拖动查看更多' : '↕ 上下拖动查看剩余内容'));
    };
    const setScroll = (next: number): void => {
      scroll = clamp(next, 0, scrollMax);
      body.y = -scroll;
      refreshHint();
    };
    const onScrollWheel = (_p: Phaser.Input.Pointer, _o: unknown, _dx: number, dy: number): void => {
      if (scrollMax <= 0) return;
      setScroll(scroll + (dy > 0 ? 32 : -32));
    };
    const onScrollDown = (pointer: Phaser.Input.Pointer): void => {
      if (scrollMax <= 0) return;
      // 用 worldX / worldY（设计像素），p.x / p.y 在 DPR≥2 手机上会放大 RENDER_SCALE 倍
      const px = pointer.worldX;
      const py = pointer.worldY;
      const r = dragRect;
      if (px < r.x || px > r.x + r.w || py < r.y || py > r.y + r.h) return;
      dragging = true;
      dragStartY = py;
      dragStartScroll = scroll;
    };
    const onScrollMove = (pointer: Phaser.Input.Pointer): void => {
      if (!dragging || dragStartY === null) return;
      setScroll(dragStartScroll + (dragStartY - pointer.worldY));
    };
    const onScrollUp = (): void => {
      dragging = false;
      dragStartY = null;
    };
    this.input.on('wheel', onScrollWheel);
    this.input.on('pointerdown', onScrollDown);
    this.input.on('pointermove', onScrollMove);
    this.input.on('pointerup', onScrollUp);
    this.modalCleanup = () => {
      this.input.off('wheel', onScrollWheel);
      this.input.off('pointerdown', onScrollDown);
      this.input.off('pointermove', onScrollMove);
      this.input.off('pointerup', onScrollUp);
      bodyMask.destroy();
      maskShape.destroy();
    };

    prevText.on('pointerdown', () => { if (cur > 0) { cur--; render(); } });
    nextText.on('pointerdown', () => { if (cur < records.length - 1) { cur++; render(); } });

    this.createButton(panel, 0, bottom - 44, Math.min(236, contentW), 44, {
      label: '返  回', english: 'BACK', action: 'close-victory', centered: true, onClick: backToRecords,
    });

    // ---- 绘图小工具 ----
    const estWidth = (str: string, fs: number): number => {
      let w = 0;
      for (const ch of str) w += /[\u2e80-\u9fff\uff00-\uffef]/.test(ch) ? fs : fs * 0.56;
      return w;
    };
    const ellipsize = (str: string, fs: number, maxW: number): string => {
      if (maxW <= 0) return '';
      if (estWidth(str, fs) <= maxW) return str;
      let out = '';
      for (const ch of str) {
        if (estWidth(out + ch + '…', fs) > maxW) break;
        out += ch;
      }
      return out + '…';
    };
    const hex = (c: number): string => '#' + c.toString(16).padStart(6, '0');
    const fmtInt = (v: number): string => String(Math.round(v)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    /** 切角小板（与主菜单按钮同切法：左上 / 右下各一刀）+ 左侧强调色竖条 */
    const plate = (g: Phaser.GameObjects.Graphics, x: number, y: number, w: number, h: number, accent: string, cut = 6): void => {
      const color = parseInt(accent.slice(1), 16);
      const path = (): void => {
        g.beginPath();
        g.moveTo(x + cut, y); g.lineTo(x + w, y); g.lineTo(x + w, y + h - cut);
        g.lineTo(x + w - cut, y + h); g.lineTo(x, y + h); g.lineTo(x, y + cut);
        g.closePath();
      };
      g.fillStyle(0x141c20, 0.92);
      path(); g.fillPath();
      g.lineStyle(1, 0x8f8979, 0.26);
      path(); g.strokePath();
      g.fillStyle(color, 0.8);
      g.fillRect(x + 1.4, y + 6, 1.8, Math.max(4, h - 12));
    };

    // ---- 页签 1：属性（与局内「老雷·修行录」同一套 11 格）----
    const renderStatsTab = (rec: VictoryRecord): void => {
      const st = rec.stats;
      const shieldParts: string[] = [];
      if (st.shieldEarth > 0) shieldParts.push(`土+${st.shieldEarth}`);
      if (st.shieldFire > 0) shieldParts.push(`火+${st.shieldFire}`);
      if (st.shieldVoid > 0) shieldParts.push(`塔+${st.shieldVoid}`);
      const chips: Array<{ label: string; value: string; color: string }> = [
        { label: '生命', value: `${st.hp}/${st.maxHp}`, color: '#ff6b6b' },
        { label: '护盾', value: shieldParts.length ? shieldParts.join(' ') : '—', color: '#c9a86a' },
        { label: '防御', value: String(st.defense), color: '#b0bec5' },
        { label: '伤害', value: String(st.damage), color: '#ffe066' },
        { label: '普攻伤害', value: String(st.basicAttackDamage), color: '#ffe066' },
        { label: '攻速', value: `${st.attackSpeed}/s`, color: '#ffe066' },
        { label: '暴击率', value: `${Math.round(st.critChance * 100)}%`, color: '#ffe066' },
        { label: '移速', value: String(st.moveSpeed), color: '#4fc3f7' },
        { label: '生命回复', value: `${st.hpRegen}/s`, color: '#66bb6a' },
        { label: '五行减伤', value: `${Math.round(st.elementReduction * 100)}%`, color: '#b388ff' },
        { label: '状态抗性', value: `${Math.round(st.statusResistance * 100)}%`, color: '#4dd0e1' },
      ];
      const cols = portrait ? 2 : 4;
      const gap = 8;
      const rows = Math.ceil(chips.length / cols);
      const cellH = Math.min(56, Math.max(34, Math.floor((availH - gap * (rows - 1)) / rows)));
      const cellW = (contentW - gap * (cols - 1)) / cols;
      const g = this.add.graphics();
      body.add(g);
      chips.forEach((c, i) => {
        const x = left + (i % cols) * (cellW + gap);
        const y = bodyTop + Math.floor(i / cols) * (cellH + gap);
        plate(g, x, y, cellW, cellH, c.color, 6);
      });
      chips.forEach((c, i) => {
        const x = left + (i % cols) * (cellW + gap);
        const y = bodyTop + Math.floor(i / cols) * (cellH + gap);
        body.add(this.add.text(x + 12, y + cellH / 2 - 15, c.label, {
          fontFamily: FONT, fontSize: '10px', color: '#858a85',
        }));
        body.add(this.add.text(x + 12, y + cellH / 2 + 1, c.value, {
          fontFamily: FONT_SANS, fontSize: '17px', color: c.color,
        }));
      });
    };

    // ---- 页签 2：五行法术 ----
    const renderSpellsTab = (rec: VictoryRecord): void => {
      if (rec.spells.length === 0) {
        body.add(this.add.text(left + contentW / 2, bodyTop + 48, '（本局未习得五行法术）', {
          fontFamily: FONT, fontSize: '13px', color: '#858a85',
        }).setOrigin(0.5));
        return;
      }
      const cols = portrait ? 2 : 3;
      const gap = 8;
      const rows = Math.ceil(rec.spells.length / cols);
      const cardH = Math.min(56, Math.max(40, Math.floor((availH - gap * (rows - 1)) / rows)));
      const cardW = (contentW - gap * (cols - 1)) / cols;
      const g = this.add.graphics();
      body.add(g);
      const elemHex: Record<string, string> = {
        metal: '#ffd54f', wood: '#66bb6a', earth: '#c5a68a', water: '#4fc3f7', fire: '#ff7043', none: '#9e9e9e',
      };
      rec.spells.forEach((sp, i) => {
        const x = left + (i % cols) * (cardW + gap);
        const y = bodyTop + Math.floor(i / cols) * (cardH + gap);
        const ec = elemHex[sp.element] ?? '#9e9e9e';
        plate(g, x, y, cardW, cardH, ec, 6);
        const lv = sp.cap > 0 ? `Lv.${sp.stacks}/${sp.cap}` : `Lv.${sp.stacks}`;
        const name = `${sp.name}${sp.evolved ? ' ★' : ''}`;
        const lvW = estWidth(lv, 10) + 6;
        body.add(this.add.text(x + 10, y + cardH / 2 - 13, ellipsize(name, 12, cardW - 20 - lvW), {
          fontFamily: FONT, fontSize: '12px', color: IVORY, fontStyle: 'bold',
        }));
        body.add(this.add.text(x + cardW - 10, y + cardH / 2 - 12, lv, {
          fontFamily: FONT, fontSize: '10px', color: MUTED,
        }).setOrigin(1, 0));
        body.add(this.add.text(x + 10, y + cardH / 2 + 3, sp.valueLabel, {
          fontFamily: FONT, fontSize: '12px', color: ec,
        }));
      });
    };

    // ---- 页签 3：法宝 · 先天灵宝 ----
    const renderBuildTab = (rec: VictoryRecord): number => {
      interface Row { badge: string; badgeColor: string; name: string; desc: string; }
      const rowH = 22;
      let y = bodyTop;
      const addSection = (title: string): void => {
        body.add(this.add.text(left, y, title, {
          fontFamily: FONT, fontSize: '12px', color: BRIGHT_GOLD, fontStyle: 'bold',
        }));
        y += 20;
      };
      const drawRow = (row: Row): void => {
        const b = this.add.text(left, y + 10, row.badge, {
          fontFamily: FONT, fontSize: '10px', color: row.badgeColor,
        }).setOrigin(0, 0.5);
        const n = this.add.text(left + b.width + 6, y + 10, row.name, {
          fontFamily: FONT, fontSize: '12px', color: IVORY, fontStyle: 'bold',
        }).setOrigin(0, 0.5);
        body.add([b, n]);
        const descX = n.x + n.width + 10;
        const avail = left + contentW - descX;
        if (avail > 30 && row.desc) {
          body.add(this.add.text(descX, y + 10, ellipsize(row.desc, 11, avail), {
            fontFamily: FONT, fontSize: '11px', color: MUTED,
          }).setOrigin(0, 0.5));
        } else if (avail > 30 && !row.desc) {
          // 没描述时给名字留出更宽的截断余量
          n.setText(ellipsize(row.name, 12, avail + n.width - 4));
        }
        y += rowH;
      };

      const gradeColor: Record<string, string> = {
        mortal: '#a9a391', human: '#8fb3bd', earth: '#4dd0e1', heaven: '#f0d49a',
      };
      const equipped = rec.treasures.filter(t => t.equipped);
      const bag = rec.treasures.filter(t => !t.equipped);
      const treasureRows: Row[] = rec.treasures.map(t => ({
        badge: `${GRADE_NAMES[t.grade as keyof typeof GRADE_NAMES] ?? '凡品'}·${ELEMENT_NAMES[t.element as Element] ?? '无'}${t.equipped ? '' : '·背包'}`,
        badgeColor: gradeColor[t.grade] ?? '#a9a391',
        name: t.name,
        desc: t.desc,
      }));
      const spiritRows: Row[] = rec.spiritTreasures.map(sp => ({
        badge: '灵宝', badgeColor: '#ff8a80', name: sp.name, desc: sp.desc,
      }));

      addSection(`法 宝 · 在身 ${equipped.length} / 背包 ${bag.length}`);
      if (treasureRows.length === 0) {
        body.add(this.add.text(left, y, '（本局未携带法宝）', {
          fontFamily: FONT, fontSize: '11px', color: '#858a85',
        }));
        y += 20;
      } else {
        for (const r of treasureRows) drawRow(r);
      }
      y += 8;
      addSection(`先天灵宝 · ${rec.spiritTreasures.length} 件`);
      if (spiritRows.length === 0) {
        body.add(this.add.text(left, y, '（未寻得先天灵宝）', {
          fontFamily: FONT, fontSize: '11px', color: '#858a85',
        }));
        y += 20;
      } else {
        for (const r of spiritRows) drawRow(r);
      }
      return y;
    };

    // ---- 页签 4：伤害统计 ----
    const renderDamageTab = (rec: VictoryRecord): number => {
      const dmg = rec.damage;
      const total = Math.max(0, dmg.total);
      if (total <= 0) {
        body.add(this.add.text(left + contentW / 2, bodyTop + 48, '（本局没有伤害统计）', {
          fontFamily: FONT, fontSize: '13px', color: '#858a85',
        }).setOrigin(0.5));
        return bodyTop + 60;
      }
      const SRC_COLOR: Record<DamageSource, string> = {
        basic: '#4fc3f7', spell: '#ff8a65', treasure: '#ffd54f', spirit: '#b388ff', other: '#80cbc4',
      };
      let y = bodyTop;
      body.add(this.add.text(left, y, '总伤害', {
        fontFamily: FONT, fontSize: '10px', color: '#858a85',
      }));
      body.add(this.add.text(left, y + 13, fmtInt(total), {
        fontFamily: FONT_SERIF, fontSize: '24px', color: BRIGHT_GOLD, fontStyle: 'bold',
      }));
      body.add(this.add.text(left + contentW, y + 4, `对神之手 / Boss   ${fmtInt(dmg.byTarget.boss.total)}`, {
        fontFamily: FONT, fontSize: '11px', color: '#c2bbaa',
      }).setOrigin(1, 0));
      body.add(this.add.text(left + contentW, y + 22, `对普通敌人   ${fmtInt(dmg.byTarget.nonBoss.total)}`, {
        fontFamily: FONT, fontSize: '11px', color: MUTED,
      }).setOrigin(1, 0));
      y += 50;

      const g = this.add.graphics();
      body.add(g);
      const srcRowH = Math.min(24, Math.max(18, Math.floor((availH - 100) / 5)));
      const barX = left + 76;
      const barW = Math.max(30, contentW - 76 - 116);
      for (const src of DAMAGE_SOURCES) {
        const val = dmg[src] ?? 0;
        const pct = Math.round((val / total) * 100);
        const col = parseInt(SRC_COLOR[src].slice(1), 16);
        const cy = y + srcRowH / 2;
        body.add(this.add.text(left, cy, DAMAGE_SOURCE_LABELS[src], {
          fontFamily: FONT, fontSize: '11px', color: '#c2bbaa',
        }).setOrigin(0, 0.5));
        g.fillStyle(0x1a2226, 0.9);
        g.fillRect(barX, cy - 3, barW, 6);
        g.fillStyle(col, 0.85);
        g.fillRect(barX, cy - 3, val > 0 ? Math.max(2, barW * (val / total)) : 0, 6);
        body.add(this.add.text(left + contentW, cy, `${fmtInt(val)} · ${pct}%`, {
          fontFamily: FONT_SANS, fontSize: '11px', color: SRC_COLOR[src],
        }).setOrigin(1, 0.5));
        y += srcRowH;
      }
      y += 8;

      const details: Array<{ src: DamageSource; key: string; label: string; level?: number; value: number }> = [];
      for (const src of DAMAGE_SOURCES) {
        for (const d of dmg.details[src] ?? []) {
          if (d.value > 0) details.push({ src, key: d.key, label: d.label, level: d.level, value: d.value });
        }
      }
      details.sort((a, b) => b.value - a.value);
      body.add(this.add.text(left, y, '伤 害 明 细', {
        fontFamily: FONT, fontSize: '12px', color: BRIGHT_GOLD, fontStyle: 'bold',
      }));
      if (details.length > 0) {
        body.add(this.add.text(left + contentW, y + 1, `共 ${details.length} 项`, {
          fontFamily: FONT, fontSize: '10px', color: '#858a85',
        }).setOrigin(1, 0));
      }
      y += 20;
      if (details.length === 0) {
        body.add(this.add.text(left, y, '（无明细）', {
          fontFamily: FONT, fontSize: '11px', color: '#858a85',
        }));
        return y + 24;
      }
      const dRowH = 20;
      const cols = (!portrait && contentW >= 620) ? 2 : 1;
      const colGap = cols === 2 ? 30 : 0;
      const colW = (contentW - colGap * (cols - 1)) / cols;
      const yStart = y;
      // 全部画出，超出一屏的部分靠拖动滚动查看
      details.forEach((d, i) => {
        const cc = i % cols;
        const rr = Math.floor(i / cols);
        const x0 = left + cc * (colW + colGap);
        const cy0 = yStart + rr * dRowH;
        const color = parseInt(SRC_COLOR[d.src].slice(1), 16);
        g.fillStyle(color, 0.9);
        g.fillCircle(x0 + 4, cy0 + dRowH / 2, 2.6);
        const tail = `${fmtInt(d.value)} · ${Math.round((d.value / total) * 100)}%`;
        const tailW = estWidth(tail, 10) + 8;
        const rawLabel = `${d.label}${d.level !== undefined && d.level > 0 ? `  Lv.${d.level}` : ''}`;
        const labelColor = d.src === 'spell'
          ? (ELEMENT_COLOR_STR[spellElementOf(d.key)] ?? '#e0d5bd')
          : '#e0d5bd';
        body.add(this.add.text(x0 + 14, cy0 + dRowH / 2, ellipsize(rawLabel, 11, colW - 24 - tailW), {
          fontFamily: FONT, fontSize: '11px', color: labelColor,
        }).setOrigin(0, 0.5));
        body.add(this.add.text(x0 + colW, cy0 + dRowH / 2, tail, {
          fontFamily: FONT_SANS, fontSize: '10px', color: '#b8b3a7',
        }).setOrigin(1, 0.5));
      });
      return yStart + Math.ceil(details.length / cols) * dRowH;
    };

    const render = (): void => {
      const rec = records[cur];
      indexText.setText(`第 ${cur + 1} / ${records.length} 场`);
      summaryText.setText(portrait
        ? `${formatVictoryDate(rec.at)} · 境界 Lv.${rec.level}\n存活 ${formatTime(rec.time)} · 击杀 ${rec.kills} · 灵石 ${rec.gems}`
        : `${formatVictoryDate(rec.at)} · 境界 Lv.${rec.level} · 存活 ${formatTime(rec.time)} · 击杀 ${rec.kills} · 灵石 ${rec.gems}`);
      prevText.setColor(cur > 0 ? BRIGHT_GOLD : '#55585a');
      nextText.setColor(cur < records.length - 1 ? BRIGHT_GOLD : '#55585a');

      headG.clear();
      headG.lineStyle(1, 0x8f8979, 0.22);
      headG.lineBetween(left, tabY + 14, left + contentW, tabY + 14);
      tabTexts.forEach((t, i) => {
        const active = i === tab;
        t.setColor(active ? BRIGHT_GOLD : '#858a85');
        if (active) {
          headG.lineStyle(2, 0xc9a86a, 0.9);
          headG.lineBetween(left + i * tabW + 12, tabY + 14, left + i * tabW + tabW - 12, tabY + 14);
        }
      });

      body.removeAll(true);
      scroll = 0;
      body.y = 0;
      let contentBottom = bodyTop;
      if (tab === 0) { renderStatsTab(rec); contentBottom = bodyTop + availH; }
      else if (tab === 1) { renderSpellsTab(rec); contentBottom = bodyTop + availH; }
      else if (tab === 2) contentBottom = renderBuildTab(rec);
      else contentBottom = renderDamageTab(rec);
      scrollMax = Math.max(0, contentBottom - bodyBottom);
      refreshHint();
    };

    render();
  }

  private modalPanelBounds(_panel: Phaser.GameObjects.Container): { width: number; height: number } {
    return { width: this.modalWidth, height: this.modalHeight };
  }

  private closeModal(): void {
    this.modalCleanup?.();
    this.modalCleanup = null;
    this.modal?.destroy(true);
    this.modal = null;
    this.modalKind = null;
  }

  // ---------------------------------------------------------------------------
  // 导航
  // ---------------------------------------------------------------------------

  private navigateTo(sceneKey: 'Game' | 'Codex' | 'Guide'): void {
    if (this.navigating) return;
    this.navigating = true;
    this.cameras.main.fadeOut(220, 0, 0, 0);
    this.time.delayedCall(220, () => this.scene.start(sceneKey));
  }

}
