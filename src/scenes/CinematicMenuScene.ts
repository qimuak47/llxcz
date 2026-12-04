/**
 * 电影式主菜单：东方暗黑奇幻 / 雷暴山脉 / 金属与灰烬。
 *
 * 与经典菜单完全独立：视觉资源在此单独烘焙，场景只复用战斗、图鉴和存档契约。
 * 整幅渐变美术一律走 Canvas2D 烘焙；每帧只更新雾、余烬和闪电透明度。
 */
import Phaser from 'phaser';
import { applyRenderScale, viewH, viewW } from '../utils/render';
import { bakeCanvasTexture } from '../utils/artCache';
import { SaveSystem } from '../systems/SaveSystem';
import { formatDeathLine } from '../systems/DeathRecord';
import { formatTime } from '../utils/format';
import {
  CLASSIC_MENU_SCENE,
  setPreferredMenuScene,
} from '../systems/MenuPreference';
import { GAME_VERSION_LABEL } from '../version';

const FONT = 'Microsoft YaHei, PingFang SC, sans-serif';
const DISPLAY_FONT = 'STKaiti, KaiTi, Noto Serif CJK SC, serif';
const IVORY = '#e8e0cf';
const MUTED = '#9b9b94';
const GOLD = '#c9a86a';
const BRIGHT_GOLD = '#f0d49a';
const TAU = Math.PI * 2;

type ModalKind = 'chapter' | 'records' | null;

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
    this.backgroundRoot?.destroy(true);
    this.effectsRoot?.destroy(true);
    this.uiRoot?.destroy(true);
    this.build(false);
    if (reopen === 'chapter') this.showChapter();
    if (reopen === 'records') this.showRecords();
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
    const key = bakeCanvasTexture(this, `cinematic-menu/storm-v1-${bw}x${bh}`, bw, bh, (ctx, w, h) => {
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

      // 孤峰上的殿宇，作为远处尺度参照。
      const templeX = w * (portrait ? 0.22 : 0.60);
      const templeY = h * 0.565;
      this.paintPagoda(ctx, templeX, templeY, Math.min(w, h) * 0.052);

      // 前景岩壁与人物。
      const figureX = w * (portrait ? 0.70 : 0.76);
      const figureY = h * 0.79;
      const figureScale = Math.min(w, h) * (portrait ? 0.0030 : 0.0032);
      ctx.fillStyle = '#070c0d';
      ctx.beginPath();
      ctx.moveTo(figureX - w * 0.18, h);
      ctx.lineTo(figureX - w * 0.09, figureY + h * 0.035);
      ctx.lineTo(figureX - w * 0.025, figureY - h * 0.006);
      ctx.lineTo(figureX + w * 0.04, figureY + h * 0.012);
      ctx.lineTo(figureX + w * 0.16, h);
      ctx.closePath();
      ctx.fill();
      this.paintWanderer(ctx, figureX, figureY, figureScale);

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

  private paintPagoda(ctx: CanvasRenderingContext2D, x: number, y: number, size: number): void {
    ctx.save();
    ctx.translate(x, y);
    ctx.fillStyle = 'rgba(4,9,10,0.94)';
    for (let level = 0; level < 3; level++) {
      const ly = -level * size * 0.48;
      const lw = size * (1.35 - level * 0.25);
      ctx.fillRect(-lw * 0.42, ly - size * 0.28, lw * 0.84, size * 0.30);
      ctx.beginPath();
      ctx.moveTo(-lw, ly - size * 0.24);
      ctx.lineTo(-lw * 0.32, ly - size * 0.48);
      ctx.lineTo(lw * 0.32, ly - size * 0.48);
      ctx.lineTo(lw, ly - size * 0.24);
      ctx.lineTo(lw * 0.48, ly - size * 0.30);
      ctx.lineTo(-lw * 0.48, ly - size * 0.30);
      ctx.closePath();
      ctx.fill();
    }
    ctx.fillRect(-size * 0.035, -size * 1.72, size * 0.07, size * 0.34);
    ctx.restore();
  }

  private paintWanderer(ctx: CanvasRenderingContext2D, x: number, y: number, scale: number): void {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scale, scale);
    ctx.fillStyle = '#030607';
    ctx.beginPath();
    ctx.arc(0, -102, 10, 0, TAU);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(-12, -91);
    ctx.lineTo(12, -91);
    ctx.lineTo(25, -44);
    ctx.lineTo(38, -4);
    ctx.lineTo(4, -13);
    ctx.lineTo(-24, -2);
    ctx.lineTo(-19, -50);
    ctx.closePath();
    ctx.fill();
    ctx.lineWidth = 5;
    ctx.strokeStyle = '#030607';
    ctx.beginPath();
    ctx.moveTo(9, -81);
    ctx.lineTo(31, -53);
    ctx.lineTo(43, -54);
    ctx.stroke();
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(37, -48);
    ctx.lineTo(58, -132);
    ctx.stroke();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = 'rgba(211,190,137,0.65)';
    ctx.beginPath();
    ctx.arc(-1, -103, 10, Math.PI * 0.9, Math.PI * 1.65);
    ctx.moveTo(-12, -90);
    ctx.lineTo(-19, -50);
    ctx.lineTo(-24, -3);
    ctx.stroke();
    ctx.restore();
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

    const eyebrow = this.add.text(left, titleY, '东方暗黑幸存者  /  A DARK EASTERN TALE', {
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
    // 保证最下面那个按钮不会压到版本号与「经典界面」切换。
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

    this.createTextSwitch(
      W - 20,
      H - 24,
      '经典界面  ↗',
      'classic',
      () => this.switchToClassic(),
    );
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

  private createTextSwitch(x: number, y: number, label: string, action: string, onClick: () => void): void {
    const text = this.add.text(x, y, label, {
      fontFamily: FONT,
      fontSize: '12px',
      color: '#b8b3a7',
      backgroundColor: '#090d0e',
      padding: { left: 12, right: 12, top: 8, bottom: 8 },
    }).setOrigin(1, 0.5).setData('action', action);
    text.setInteractive({ useHandCursor: true });
    text.on('pointerover', () => text.setColor(BRIGHT_GOLD));
    text.on('pointerout', () => text.setColor('#b8b3a7'));
    text.on('pointerdown', onClick);
    this.uiRoot.add(text);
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
    const stats: Array<[string, string]> = [
      ['累计修行', `${save.totalRuns} 次`],
      ['累计击杀', `${save.totalKills}`],
      ['最高等级', `Lv.${save.bestLevel}`],
      ['最长存活', formatTime(save.bestTime)],
      ['累计灵石', `${save.totalGems}`],
      ['武会参赛', `${save.arenaRuns} 次`],
    ];
    const statsW = twoCol ? contentW * 0.46 : contentW;
    const colW = statsW / 2;
    stats.forEach(([label, value], index) => {
      const col = index % 2;
      const row = Math.floor(index / 2);
      const x = left + col * colW;
      const y = top + 145 + row * 66;
      panel.add(this.add.text(x, y, label, {
        fontFamily: FONT, fontSize: '11px', color: '#858a85',
      }));
      panel.add(this.add.text(x, y + 23, value, {
        fontFamily: 'Georgia, Microsoft YaHei, serif', fontSize: '22px', color: '#e0d5bd',
      }));
      const line = this.add.graphics();
      line.lineStyle(1, 0x8f8979, 0.16);
      line.lineBetween(x, y + 52, x + colW - 24, y + 52);
      panel.add(line);
    });

    // ---- 陨落记录（最近 50 条，分页）----
    const log = SaveSystem.getDeathLog();
    const listX = twoCol ? left + statsW + 26 : left;
    const listW = twoCol ? contentW - statsW - 26 : contentW;
    const listTop = twoCol ? top + 136 : top + 356;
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

  private modalPanelBounds(_panel: Phaser.GameObjects.Container): { width: number; height: number } {
    return { width: this.modalWidth, height: this.modalHeight };
  }

  private closeModal(): void {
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

  private switchToClassic(): void {
    if (this.navigating) return;
    this.navigating = true;
    setPreferredMenuScene(CLASSIC_MENU_SCENE);
    this.cameras.main.fadeOut(180, 0, 0, 0);
    this.time.delayedCall(180, () => this.scene.start(CLASSIC_MENU_SCENE));
  }
}
