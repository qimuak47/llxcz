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
import { paintBirds, paintCliff, paintHero, paintPagoda } from '../ui/CinematicKeyArt';
import { SaveSystem } from '../systems/SaveSystem';
import { formatDeathLine } from '../systems/DeathRecord';
import { formatVictoryDate, VictoryRecord } from '../systems/VictoryRecord';
import { DAMAGE_SOURCES, DAMAGE_SOURCE_LABELS, DamageSource } from '../systems/DamageStats';
import { Element, ELEMENT_NAMES, ELEMENT_COLOR_STR } from '../systems/ElementSystem';
import { spellElementOf } from '../systems/UpgradeSystem';
import { GRADE_NAMES } from '../systems/TreasureSystem';
import { formatTime } from '../utils/format';
import { GAME_VERSION_LABEL } from '../version';

const FONT = 'Microsoft YaHei, PingFang SC, sans-serif';
const DISPLAY_FONT = 'STKaiti, KaiTi, Noto Serif CJK SC, serif';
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
    const bakeScale = Math.min(1.5, 1600 / W, 1000 / H);
    const bw = Math.max(2, Math.round(W * bakeScale));
    const bh = Math.max(2, Math.round(H * bakeScale));
    const key = bakeCanvasTexture(this, `cinematic-menu/storm-v2-${bw}x${bh}`, bw, bh, (ctx, w, h) => {
      const random = rng(7419 + bw * 3 + bh);
      const portrait = h > w * 1.12;

      const sky = ctx.createLinearGradient(0, 0, 0, h);
      sky.addColorStop(0, '#03070c');
      sky.addColorStop(0.46, '#111a20');
      sky.addColorStop(1, '#171914');
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, w, h);

      // 雷云后的冷色光域。
      const stormX = w * (portrait ? 0.66 : 0.73);
      const stormY = h * 0.25;
      const stormR = Math.min(w, h) * 0.56;
      const coldGlow = ctx.createRadialGradient(stormX, stormY, 0, stormX, stormY, stormR);
      coldGlow.addColorStop(0, 'rgba(153,183,190,0.30)');
      coldGlow.addColorStop(0.35, 'rgba(83,111,122,0.14)');
      coldGlow.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = coldGlow;
      ctx.fillRect(0, 0, w, h);

      // 蚀月：明亮外圈、暗核和横向云带。
      const moonR = Math.min(w, h) * (portrait ? 0.19 : 0.205);
      const halo = ctx.createRadialGradient(stormX, stormY, moonR * 0.4, stormX, stormY, moonR * 1.8);
      halo.addColorStop(0, 'rgba(226,218,184,0.30)');
      halo.addColorStop(0.55, 'rgba(185,179,149,0.12)');
      halo.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = halo;
      ctx.fillRect(stormX - moonR * 2, stormY - moonR * 2, moonR * 4, moonR * 4);
      const moon = ctx.createRadialGradient(
        stormX - moonR * 0.25, stormY - moonR * 0.28, moonR * 0.08,
        stormX, stormY, moonR,
      );
      moon.addColorStop(0, '#e4dfca');
      moon.addColorStop(0.68, '#a9aa9c');
      moon.addColorStop(1, '#5f6c6c');
      ctx.fillStyle = moon;
      ctx.beginPath();
      ctx.arc(stormX, stormY, moonR, 0, TAU);
      ctx.fill();
      ctx.fillStyle = 'rgba(5,11,15,0.70)';
      ctx.beginPath();
      ctx.arc(stormX + moonR * 0.32, stormY - moonR * 0.12, moonR * 0.91, 0, TAU);
      ctx.fill();

      for (let i = 0; i < 9; i++) {
        const y = stormY - moonR * 0.8 + i * moonR * 0.22;
        const cloud = ctx.createLinearGradient(stormX - moonR * 1.6, y, stormX + moonR * 1.6, y);
        cloud.addColorStop(0, 'rgba(5,10,14,0)');
        cloud.addColorStop(0.45, `rgba(6,12,16,${0.10 + random() * 0.16})`);
        cloud.addColorStop(1, 'rgba(5,10,14,0)');
        ctx.fillStyle = cloud;
        ctx.fillRect(stormX - moonR * 1.7, y, moonR * 3.4, moonR * (0.10 + random() * 0.08));
      }

      // 远处天光穿透云层。
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      for (let i = 0; i < 4; i++) {
        const x = stormX + (i - 1.5) * moonR * 0.42;
        const ray = ctx.createLinearGradient(x, stormY, x - w * 0.12, h * 0.82);
        ray.addColorStop(0, 'rgba(184,194,178,0.09)');
        ray.addColorStop(1, 'rgba(184,194,178,0)');
        ctx.fillStyle = ray;
        ctx.beginPath();
        ctx.moveTo(x - moonR * 0.10, stormY + moonR * 0.2);
        ctx.lineTo(x + moonR * 0.10, stormY + moonR * 0.2);
        ctx.lineTo(x - w * 0.02, h * 0.82);
        ctx.lineTo(x - w * 0.22, h * 0.82);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();

      this.paintMountainLayer(ctx, w, h, h * 0.50, h * 0.15, 15, random, '#1b292d');
      this.paintMountainLayer(ctx, w, h, h * 0.59, h * 0.19, 13, random, '#142023');
      this.paintMountainLayer(ctx, w, h, h * 0.70, h * 0.20, 11, random, '#0d1719');

      // 月前几只飞鸟：纯尺度参照，让月亮显得更大。
      paintBirds(ctx, stormX - moonR * 0.5, stormY + moonR * 0.9, moonR * 1.2, random);

      // 孤峰上的殿宇，作为远处尺度参照。
      const templeX = w * (portrait ? 0.22 : 0.60);
      const templeY = h * 0.565;
      paintPagoda(ctx, templeX, templeY, Math.min(w, h) * 0.052);

      // 前景岩壁与人物。
      const figureX = w * (portrait ? 0.70 : 0.76);
      const figureY = h * 0.79;
      const figureScale = Math.min(w, h) * (portrait ? 0.0030 : 0.0032);
      paintCliff(ctx, { x: figureX, y: figureY, w, h, random });
      paintHero(ctx, figureX, figureY, figureScale);

      this.paintMountainLayer(ctx, w, h, h * 0.92, h * 0.15, 9, random, '#060b0c');

      // 左侧阅读区压暗，保留右侧关键美术的明暗层次。
      const readability = ctx.createLinearGradient(0, 0, w, 0);
      readability.addColorStop(0, 'rgba(2,5,7,0.88)');
      readability.addColorStop(portrait ? 0.72 : 0.42, 'rgba(2,5,7,0.30)');
      readability.addColorStop(1, 'rgba(2,5,7,0.04)');
      ctx.fillStyle = readability;
      ctx.fillRect(0, 0, w, h);

      const vignette = ctx.createRadialGradient(w * 0.54, h * 0.46, Math.min(w, h) * 0.2, w * 0.54, h * 0.46, Math.max(w, h) * 0.72);
      vignette.addColorStop(0, 'rgba(0,0,0,0)');
      vignette.addColorStop(0.72, 'rgba(0,0,0,0.16)');
      vignette.addColorStop(1, 'rgba(0,0,0,0.72)');
      ctx.fillStyle = vignette;
      ctx.fillRect(0, 0, w, h);

      // 静态胶片颗粒，避免平滑渐变的塑料感。
      ctx.fillStyle = 'rgba(225,220,198,0.055)';
      const grains = Math.min(5200, Math.floor(w * h / 390));
      for (let i = 0; i < grains; i++) {
        const s = random() > 0.94 ? 1.4 : 0.65;
        ctx.fillRect(random() * w, random() * h, s, s);
      }
    });

    const image = this.add.image(W / 2, H / 2, key).setDisplaySize(W, H);
    this.backgroundRoot.add(image);
  }

  private paintMountainLayer(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    baseY: number,
    amplitude: number,
    segments: number,
    random: () => number,
    color: string,
  ): void {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, h);
    ctx.lineTo(0, baseY);
    for (let i = 0; i <= segments; i++) {
      const x = (i / segments) * w;
      const peak = Math.sin(i * 1.73) * amplitude * 0.24 + random() * amplitude;
      ctx.lineTo(x, baseY - peak);
      if (i < segments) {
        ctx.lineTo(x + w / segments * 0.46, baseY - random() * amplitude * 0.36);
      }
    }
    ctx.lineTo(w, h);
    ctx.closePath();
    ctx.fill();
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
    const startX = W * (0.64 + Math.random() * 0.18);
    const endY = H * (0.46 + Math.random() * 0.15);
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
    const gap = compact ? 44 : landscape ? Math.min(64, H * 0.115) : 72;
    const startY = landscape ? H * (compact ? 0.46 : 0.50) : H * 0.44;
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
      onClick: () => void;
    },
  ): Phaser.GameObjects.Container {
    const primary = options.primary === true;
    const container = this.add.container(x, y).setSize(width, height).setData('action', options.action);
    const plate = this.add.graphics();
    const cut = 10;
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
      plate.lineStyle(hover ? 1.5 : 1, primary ? 0xd3b170 : 0x8f8979, hover ? 0.88 : primary ? 0.62 : 0.32);
      plate.strokePath();
      plate.fillStyle(primary ? 0xe1bd78 : 0xa9a391, hover ? 1 : 0.68);
      plate.fillRect(-width / 2, -height / 2 + 9, primary ? 3 : 2, height - 18);
      if (primary) {
        plate.fillStyle(0xc9a86a, hover ? 0.14 : 0.07);
        plate.fillTriangle(-width / 2 + 4, -height / 2, width / 2, -height / 2, -width / 2 + 4, height / 2);
      }
    };
    drawPlate(false);
    container.add(plate);

    const textX = -width / 2 + (primary ? 28 : 23);
    const label = this.add.text(textX, options.subtitle ? -9 : -2, options.label, {
      fontFamily: FONT,
      fontSize: `${Math.round(clamp(height * 0.32, 16, 21))}px`,
      color: primary ? BRIGHT_GOLD : IVORY,
      fontStyle: primary ? 'bold' : 'normal',
    }).setOrigin(0, 0.5);
    container.add(label);

    if (options.subtitle) {
      const subtitle = this.add.text(textX, height * 0.25, options.subtitle, {
        fontFamily: FONT,
        fontSize: `${Math.round(clamp(height * 0.18, 10, 12))}px`,
        color: '#8f918b',
      }).setOrigin(0, 0.5);
      container.add(subtitle);
    }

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

    const hit = this.add.zone(0, 0, width, height).setInteractive({ useHandCursor: true });
    container.add(hit);
    hit.on('pointerover', () => {
      if (this.navigating) return;
      drawPlate(true);
      label.setColor(primary ? '#fff0c8' : '#ffffff');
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
    const panel = this.createModal('chapter');
    const bounds = this.modalPanelBounds(panel);
    const left = -bounds.width / 2 + 38;
    const top = -bounds.height / 2;
    panel.add(this.add.text(left, top + 38, 'CHAPTER 01  /  THE SOUTHEAST RIDGE', {
      fontFamily: 'Georgia, serif', fontSize: '11px', color: GOLD,
    }));
    panel.add(this.add.text(left, top + 70, '东 南 山 脉', {
      fontFamily: DISPLAY_FONT, fontSize: '38px', color: IVORY,
    }).setShadow(0, 3, '#000000', 8));
    panel.add(this.add.text(left, top + 132, '惊雷撕开长夜，群山深处的妖潮随之苏醒。\n在五行术法与随机奇遇中求生，走到这场雷暴的尽头。', {
      fontFamily: FONT,
      fontSize: '14px',
      color: '#aaa9a1',
      lineSpacing: 8,
      wordWrap: { width: bounds.width - 76 },
    }));

    const tags = ['妖 兽 潮', '五 行 术 法', '随 机 奇 遇'];
    const tagY = top + Math.min(250, bounds.height * 0.57);
    const tagW = Math.min(160, (bounds.width - 96) / 3);
    tags.forEach((tag, index) => {
      const x = left + index * (tagW + 10);
      const g = this.add.graphics();
      g.fillStyle(0x192024, 0.82);
      g.fillRect(x, tagY, tagW, 38);
      g.lineStyle(1, 0x8f8979, 0.30);
      g.strokeRect(x, tagY, tagW, 38);
      panel.add(g);
      panel.add(this.add.text(x + tagW / 2, tagY + 19, tag, {
        fontFamily: FONT, fontSize: '12px', color: '#c2bbaa',
      }).setOrigin(0.5));
    });

    this.createButton(panel, 0, bounds.height / 2 - 48, bounds.width - 76, 56, {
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
    const statRowGap = twoCol ? 66 : 56;
    const statRows = Math.ceil(stats.length / 2);
    stats.forEach(([label, value], index) => {
      const col = index % 2;
      const row = Math.floor(index / 2);
      const x = left + col * colW;
      const y = top + 145 + row * statRowGap;
      panel.add(this.add.text(x, y, label, {
        fontFamily: FONT, fontSize: '11px', color: '#858a85',
      }));
      const valueText = this.add.text(x, y + 23, value, {
        fontFamily: 'Georgia, Microsoft YaHei, serif', fontSize: '22px', color: '#e0d5bd',
      });
      panel.add(valueText);
      const line = this.add.graphics();
      line.lineStyle(1, 0x8f8979, 0.16);
      line.lineBetween(x, y + 52, x + colW - 24, y + 52);
      panel.add(line);

      // 「胜利次数」可点：亮金色 + 金下划线 + 右侧小字提示，点开胜利记录详情页
      if (label === '胜利次数') {
        const VICTORY_GOLD = '#f0d49a';
        valueText.setColor(VICTORY_GOLD).setInteractive({ useHandCursor: true });
        valueText.on('pointerover', () => valueText.setColor('#fff3d6'));
        valueText.on('pointerout', () => valueText.setColor(VICTORY_GOLD));
        valueText.on('pointerdown', () => this.showVictoryLog(0, 0));
        line.lineStyle(1, 0xc9a86a, 0.55);
        line.lineBetween(x, y + 50, x + valueText.width, y + 50);
        panel.add(this.add.text(x + valueText.width + 12, y + 36, '查看每局详情 ›', {
          fontFamily: FONT, fontSize: '11px', color: GOLD,
        }).setOrigin(0, 0.5));
      }
    });

    // ---- 陨落记录（最近 50 条，分页）----
    const log = SaveSystem.getDeathLog();
    const listX = twoCol ? left + statsW + 26 : left;
    const listW = twoCol ? contentW - statsW - 26 : contentW;
    const statBottom = top + 145 + (statRows - 1) * statRowGap + 54;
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

    this.createButton(panel, 0, bounds.height / 2 - 42, Math.min(250, contentW), 48, {
      label: '返  回',
      english: 'BACK',
      action: 'close-records',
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
      this.createButton(panel, 0, bottom - 44, Math.min(240, contentW), 46, {
        label: '返  回', english: 'BACK', action: 'close-victory', onClick: backToRecords,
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

    this.createButton(panel, 0, bottom - 44, Math.min(240, contentW), 46, {
      label: '返  回', english: 'BACK', action: 'close-victory', onClick: backToRecords,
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
          fontFamily: 'Georgia, Microsoft YaHei, serif', fontSize: '17px', color: c.color,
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
        fontFamily: 'Georgia, Microsoft YaHei, serif', fontSize: '24px', color: BRIGHT_GOLD, fontStyle: 'bold',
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
          fontFamily: 'Georgia, Microsoft YaHei, serif', fontSize: '11px', color: SRC_COLOR[src],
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
          fontFamily: 'Georgia, Microsoft YaHei, serif', fontSize: '10px', color: '#b8b3a7',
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
