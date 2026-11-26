/**
 * MenuScene - 主菜单
 * 标题 / 开始穿越 / 图鉴 / 修行录（历史战绩）/ 操作说明
 *
 * 视觉主题：深空霓虹 + 五行法阵 + 雷霆（青蓝主色 + 仙途金点缀）。
 * 布局全部按视口比例计算；RESIZE 缩放模式下窗口或横竖屏变化会整体重建。
 */
import Phaser from 'phaser';
import { viewW, viewH, applyRenderScale } from '../utils/render';
import { COLORS, COLOR_STR } from '../utils/colors';
import { SaveSystem } from '../systems/SaveSystem';
import { formatTime, wrapByChars } from '../utils/format';
import { uiScale, scaledFont, scaledStroke } from '../utils/responsive';
import { bakeCanvasTexture } from '../utils/artCache';
import { GAME_VERSION_LABEL } from '../version';
import { CINEMATIC_MENU_SCENE, setPreferredMenuScene } from '../systems/MenuPreference';

// ===== 主题色 =====
const ACCENT = COLORS.PLAYER_GLOW;   // 磁场青（主强调色）
const ACCENT_SOFT = COLORS.PLAYER;   // 次级青
const GOLD = COLORS.TEXT_GOLD;       // 仙途金
const FONT = 'Microsoft YaHei, sans-serif';
const TAU = Math.PI * 2;

export class MenuScene extends Phaser.Scene {
  /** 背景层（含闪电，位于 UI 之下） */
  private bg!: Phaser.GameObjects.Container;
  /** 前景 UI 层 */
  private ui!: Phaser.GameObjects.Container;
  /** 选关浮层；非 null 表示已打开 */
  private overlay: Phaser.GameObjects.Container | null = null;
  /** resize 去抖句柄 */
  private resizeDebounce: Phaser.Time.TimerEvent | null = null;

  constructor() {
    super('Menu');
  }

  create(): void {
    applyRenderScale(this);
    this.build();

    // RESIZE 缩放模式下窗口尺寸 / 横竖屏变化会改变 width/height，需要重建布局。
    // 监听器挂在全局 ScaleManager 上，场景重启不会自动清理 —— 必须在 shutdown 移除，
    // 否则每次重启都多留一个监听器（与竞技场曾经踩过的监听器累积同类问题）。
    this.scale.on('resize', this.onResize);
    this.events.once('shutdown', () => {
      this.scale.off('resize', this.onResize);
    });
  }

  private onResize = (): void => {
    applyRenderScale(this);
    this.resizeDebounce?.remove();
    this.resizeDebounce = this.time.delayedCall(180, () => this.rebuild());
  };

  /** 整体重建：首次创建与尺寸变化共用同一条路径，避免维护两套布局逻辑 */
  private rebuild(): void {
    if (!this.scene.isActive()) return;
    const reopenOverlay = this.overlay !== null;
    this.tweens.killAll();          // 先停掉补间，避免它们继续操作即将销毁的对象
    this.time.removeAllEvents();
    this.overlay = null;
    this.bg?.destroy(true);
    this.ui?.destroy(true);
    this.build();
    if (reopenOverlay) this.showLevelSelect();
  }

  /** 构建全部元素 */
  private build(): void {
    const W = viewW(this);
    const H = viewH(this);
    const k = uiScale(W, H);

    // 场景重启时旧元素已被 Phaser 销毁，但本实例的字段仍指向它们 —— 必须清空，
    // 否则 showLevelSelect() 会被 `if (this.overlay) return` 挡掉，
    // 表现为「进过一次关卡再回菜单，选关浮层再也打不开」。
    this.overlay = null;
    this.resizeDebounce = null;

    this.bg = this.add.container(0, 0);
    this.ui = this.add.container(0, 0);

    this.buildSky(W, H);
    this.buildMoon(W, H, k);
    this.buildSigil(W, H, k);
    this.buildStars(W, H, k);
    this.buildMist(W, H, k);
    this.buildMotes(W, H, k);
    this.buildTitle(W, H, k);
    this.buildMenu(W, H, k);
    this.buildRecords(W, H, k);
    this.buildFooter(W, H, k);
    this.buildMenuSwitch(W, H, k);
    this.startLightning();
  }

  // ============================================================
  // 背景
  // ============================================================

  private bgAdd<T extends Phaser.GameObjects.GameObject>(o: T): T {
    this.bg.add(o);
    return o;
  }

  private uiAdd<T extends Phaser.GameObjects.GameObject>(o: T): T {
    this.ui.add(o);
    return o;
  }

  /** 深空星云 + 远山剪影 + 暗角（静态层只画一次） */
  private buildSky(W: number, H: number): void {
    const g = this.add.graphics();
    g.fillGradientStyle(0x03050f, 0x03050f, 0x0b1430, 0x0b1430, 1, 1, 1, 1);
    g.fillRect(0, 0, W, H);
    g.fillGradientStyle(0x07132a, 0x07132a, 0x160c32, 0x160c32, 0.72, 0.72, 0.72, 0.72);
    g.fillRect(0, H * 0.30, W, H * 0.70);
    this.bgAdd(g);

    const key = bakeCanvasTexture(this, 'menu/nebula-v3', 1280, 720, (ctx, w, h) => {
      const glow = (x: number, y: number, r: number, color: string): void => {
        const gr = ctx.createRadialGradient(x, y, 0, x, y, r);
        gr.addColorStop(0, color);
        gr.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = gr;
        ctx.fillRect(x - r, y - r, r * 2, r * 2);
      };
      glow(w * 0.22, h * 0.20, w * 0.42, 'rgba(0,229,255,0.13)');
      glow(w * 0.80, h * 0.38, w * 0.38, 'rgba(124,77,255,0.16)');
      glow(w * 0.56, h * 0.92, w * 0.50, 'rgba(255,82,160,0.08)');

      let s = 0x51f15e;
      const rnd = (): number => {
        s = (s * 1664525 + 1013904223) >>> 0;
        return s / 4294967296;
      };
      for (let i = 0; i < 170; i++) {
        const x = rnd() * w;
        const y = rnd() * h * 0.72;
        const r = 0.35 + rnd() * 1.25;
        const a = 0.12 + rnd() * 0.45;
        ctx.fillStyle = `rgba(232,241,251,${a})`;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, TAU);
        ctx.fill();
        if (i % 17 === 0) {
          ctx.strokeStyle = `rgba(159,216,255,${a * 0.8})`;
          ctx.lineWidth = 0.7;
          ctx.beginPath();
          ctx.moveTo(x - r * 3, y);
          ctx.lineTo(x + r * 3, y);
          ctx.moveTo(x, y - r * 3);
          ctx.lineTo(x, y + r * 3);
          ctx.stroke();
        }
      }

      // 极光带：青 → 紫的斜向柔光，给静态天空一点方向感
      ctx.save();
      ctx.translate(w * 0.5, h * 0.36);
      ctx.rotate(-0.20);
      const band = ctx.createLinearGradient(-w * 0.5, 0, w * 0.5, 0);
      band.addColorStop(0, 'rgba(0,229,255,0)');
      band.addColorStop(0.45, 'rgba(0,229,255,0.055)');
      band.addColorStop(0.58, 'rgba(124,77,255,0.06)');
      band.addColorStop(1, 'rgba(124,77,255,0)');
      ctx.fillStyle = band;
      ctx.fillRect(-w * 0.5, -34, w, 68);
      ctx.restore();
    });
    this.bgAdd(this.add.image(W / 2, H / 2, key).setDisplaySize(W, H).setAlpha(0.9));

    // 三层远山：越远越淡，避免纯霓虹没有“修仙夜山”的落点
    const mg = this.add.graphics();
    const layers = [
      { base: 0.62, amp: 42, freq: 0.011, color: 0x172542, alpha: 0.78, step: 34 },
      { base: 0.74, amp: 30, freq: 0.017, color: 0x101a30, alpha: 0.9, step: 26 },
      { base: 0.88, amp: 22, freq: 0.024, color: 0x080f20, alpha: 1, step: 20 },
    ];
    for (const L of layers) {
      mg.fillStyle(L.color, L.alpha);
      mg.beginPath();
      mg.moveTo(0, H);
      for (let x = 0; x <= W + L.step; x += L.step) {
        const y = H * L.base
          + Math.sin(x * L.freq) * L.amp
          + Math.sin(x * L.freq * 2.7 + 1.3) * L.amp * 0.35;
        mg.lineTo(x, y);
      }
      mg.lineTo(W, H);
      mg.closePath();
      mg.fillPath();
    }
    this.bgAdd(mg);

    const vg = this.add.graphics();
    vg.fillGradientStyle(COLORS.BLACK, COLORS.BLACK, COLORS.BLACK, COLORS.BLACK, 0.5, 0.5, 0, 0);
    vg.fillRect(0, 0, W, H * 0.18);
    vg.fillGradientStyle(COLORS.BLACK, COLORS.BLACK, COLORS.BLACK, COLORS.BLACK, 0, 0, 0.55, 0.55);
    vg.fillRect(0, H * 0.80, W, H * 0.20);
    this.bgAdd(vg);
  }

  /** 月蚀与刻度环：本体呼吸，外环持续旋转 */
  private buildMoon(W: number, H: number, k: number): void {
    const mx = W * 0.86;
    const my = H * 0.20;
    const r = 34 * k;

    const key = bakeCanvasTexture(this, 'menu/eclipse-v2', 256, 256, (ctx, size) => {
      const c = size / 2;
      const halo = ctx.createRadialGradient(c, c, 0, c, c, c);
      halo.addColorStop(0, 'rgba(0,229,255,0.26)');
      halo.addColorStop(0.28, 'rgba(0,229,255,0.12)');
      halo.addColorStop(0.62, 'rgba(124,77,255,0.07)');
      halo.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = halo;
      ctx.fillRect(0, 0, size, size);

      const body = ctx.createRadialGradient(c - 10, c - 12, 2, c, c, 34);
      body.addColorStop(0, '#eafcff');
      body.addColorStop(0.55, '#9fd8ff');
      body.addColorStop(1, '#1c4c72');
      ctx.fillStyle = body;
      ctx.beginPath();
      ctx.arc(c, c, 34, 0, TAU);
      ctx.fill();
      // 月蚀阴影：不是纯白月亮，而是青蓝冷光里的一颗暗核
      ctx.fillStyle = 'rgba(5,8,24,0.82)';
      ctx.beginPath();
      ctx.arc(c + 10, c - 4, 30, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = 'rgba(159,216,255,0.65)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(c, c, 39, 0, TAU);
      ctx.stroke();
    });
    const moon = this.bgAdd(this.add.image(mx, my, key).setDisplaySize(r * 5, r * 5));
    this.tweens.add({
      targets: moon, alpha: { from: 0.78, to: 1 },
      duration: 2800, yoyo: true, repeat: -1, ease: 'Sine.InOut',
    });

    const ringKey = bakeCanvasTexture(this, 'menu/eclipse-ring-v2', 256, 256, (ctx, size) => {
      const c = size / 2;
      ctx.lineWidth = 1;
      for (let i = 0; i < 24; i++) {
        const a = (i / 24) * TAU;
        const long = i % 3 === 0;
        ctx.strokeStyle = long ? 'rgba(255,213,79,0.55)' : 'rgba(159,216,255,0.35)';
        ctx.beginPath();
        ctx.moveTo(c + Math.cos(a) * (long ? 94 : 100), c + Math.sin(a) * (long ? 94 : 100));
        ctx.lineTo(c + Math.cos(a) * 108, c + Math.sin(a) * 108);
        ctx.stroke();
      }
      const elems = [0xffd54f, 0x66bb6a, 0x4fc3f7, 0xff7043, 0xa1887f];
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * TAU;
        ctx.fillStyle = '#' + elems[i].toString(16).padStart(6, '0');
        ctx.beginPath();
        ctx.arc(c + Math.cos(a) * 108, c + Math.sin(a) * 108, 3, 0, TAU);
        ctx.fill();
      }
    });
    const ring = this.bgAdd(this.add.image(mx, my, ringKey).setDisplaySize(r * 5, r * 5).setAlpha(0.85));
    this.tweens.add({ targets: ring, angle: 360, duration: 26000, repeat: -1 });
  }

  /** 中央五行法阵：两层反向缓转，只作为标题与按钮的背景锚点 */
  private buildSigil(W: number, H: number, _k: number): void {
    const size = Math.min(W, H) * 0.62;
    const cx = W * 0.82;
    const cy = H * 0.50;

    const outer = bakeCanvasTexture(this, 'menu/sigil-outer-v2', 512, 512, (ctx, s) => {
      const c = s / 2;
      ctx.strokeStyle = 'rgba(0,229,255,0.45)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(c, c, 228, 0, TAU);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(124,77,255,0.38)';
      ctx.beginPath();
      ctx.arc(c, c, 198, 0, TAU);
      ctx.stroke();
      for (let i = 0; i < 36; i++) {
        const a = (i / 36) * TAU;
        const long = i % 3 === 0;
        ctx.strokeStyle = long ? 'rgba(255,213,79,0.55)' : 'rgba(0,229,255,0.30)';
        ctx.beginPath();
        ctx.moveTo(c + Math.cos(a) * (long ? 206 : 216), c + Math.sin(a) * (long ? 206 : 216));
        ctx.lineTo(c + Math.cos(a) * 228, c + Math.sin(a) * 228);
        ctx.stroke();
      }
      const elems = [0xffd54f, 0x66bb6a, 0x4fc3f7, 0xff7043, 0xa1887f];
      const pts: { x: number; y: number }[] = [];
      for (let i = 0; i < 5; i++) {
        const a = -Math.PI / 2 + (i / 5) * TAU;
        const x = c + Math.cos(a) * 152;
        const y = c + Math.sin(a) * 152;
        pts.push({ x, y });
        ctx.fillStyle = '#' + elems[i].toString(16).padStart(6, '0');
        ctx.beginPath();
        ctx.arc(x, y, 7, 0, TAU);
        ctx.fill();
        ctx.strokeStyle = 'rgba(232,241,251,0.55)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(x, y, 11, 0, TAU);
        ctx.stroke();
      }
      ctx.strokeStyle = 'rgba(0,229,255,0.26)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      for (const step of [0, 2, 4, 1, 3, 0]) {
        const p = pts[step];
        if (step === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      }
      ctx.stroke();
    });
    const outerImg = this.bgAdd(this.add.image(cx, cy, outer).setDisplaySize(size, size).setAlpha(0.28));
    this.tweens.add({ targets: outerImg, angle: 360, duration: 80000, repeat: -1 });

    const inner = bakeCanvasTexture(this, 'menu/sigil-inner-v2', 512, 512, (ctx, s) => {
      const c = s / 2;
      ctx.lineWidth = 1.2;
      for (let j = 0; j < 3; j++) {
        ctx.strokeStyle = j % 2 ? 'rgba(124,77,255,0.32)' : 'rgba(0,229,255,0.32)';
        ctx.beginPath();
        ctx.arc(c, c, 120 + j * 24, j * 0.5, j * 0.5 + 4.4);
        ctx.stroke();
      }
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * TAU;
        ctx.fillStyle = i % 2 ? '#00e5ff' : '#ffd54f';
        ctx.beginPath();
        ctx.arc(c + Math.cos(a) * 150, c + Math.sin(a) * 150, 2.4, 0, TAU);
        ctx.fill();
      }
    });
    const innerImg = this.bgAdd(this.add.image(cx, cy, inner).setDisplaySize(size * 0.78, size * 0.78).setAlpha(0.26));
    this.tweens.add({ targets: innerImg, angle: -360, duration: 52000, repeat: -1 });
  }

  /** 星空：暗星一次性烘焙进 Graphics，亮星单独做闪烁 */
  private buildStars(W: number, H: number, k: number): void {
    const g = this.add.graphics();
    const count = Math.round(90 * Math.min(1.4, Math.max(0.7, k)));
    for (let i = 0; i < count; i++) {
      const x = Math.random() * W;
      // 星只铺在上半部天空（越靠下越稀）
      const t = Math.random();
      const y = t * t * H * 0.68;
      const r = Math.random() * 1.4 + 0.25;
      g.fillStyle(COLORS.WHITE, Math.random() * 0.5 + 0.15);
      g.fillCircle(x, y, r);
    }
    this.bgAdd(g);

    // 亮星：带十字光芒，各自错开相位闪烁
    for (let i = 0; i < 14; i++) {
      const x = Math.random() * W;
      const y = Math.random() * H * 0.5;
      const s = Math.random() * 1.2 + 0.8;
      const star = this.add.graphics();
      star.fillStyle(COLORS.WHITE, 1);
      star.fillCircle(x, y, s);
      star.fillStyle(0xbfefff, 0.75);
      star.fillRect(x - s * 3.4, y - 0.5, s * 6.8, 1);
      star.fillRect(x - 0.5, y - s * 3.4, 1, s * 6.8);
      this.bgAdd(star);
      this.tweens.add({
        targets: star,
        alpha: { from: 0.25, to: 1 },
        duration: Phaser.Math.Between(1200, 3000),
        delay: Phaser.Math.Between(0, 2000),
        yoyo: true,
        repeat: -1,
        ease: 'Sine.InOut',
      });
    }
  }

  /** 山间流动的雾带 */
  private buildMist(W: number, H: number, k: number): void {
    for (let i = 0; i < 4; i++) {
      const y = H * (0.62 + i * 0.07);
      const w = W * (1.1 + Math.random() * 0.4);
      const h = (12 + Math.random() * 16) * k;
      const band = this.add.graphics();
      band.fillStyle(0x8fb8d8, 0.05 + i * 0.015);
      band.fillEllipse(0, y, w, h);
      band.x = Math.random() * W;
      this.bgAdd(band);

      const span = Phaser.Math.Between(0, Math.round(W * 0.4));
      this.tweens.add({
        targets: band,
        x: { from: band.x - span * 0.5, to: band.x + span * 0.5 },
        duration: 16000 + i * 4200,
        yoyo: true,
        repeat: -1,
        ease: 'Sine.InOut',
      });
    }
  }

  /** 上升的光尘（磁场灵气） */
  private buildMotes(W: number, H: number, k: number): void {
    const count = Math.round(24 * Math.min(1.3, Math.max(0.7, k)));
    for (let i = 0; i < count; i++) {
      const mote = this.add.circle(
        Math.random() * W, Math.random() * H,
        Math.random() * 1.6 + 0.7,
        Math.random() < 0.3 ? GOLD : ACCENT_SOFT,
        0.5,
      );
      this.bgAdd(mote);
      const dur = Phaser.Math.Between(7000, 14000);
      mote.y = H + Math.random() * H * 0.5;
      this.tweens.add({
        targets: mote,
        y: -20,
        alpha: { from: 0, to: 0.6 },
        duration: dur,
        delay: Phaser.Math.Between(0, 6000),
        repeat: -1,
        onRepeat: () => {
          mote.x = Math.random() * W;
        },
      });
    }
  }

  /** 偶发雷霆（老雷的磁场放电），只闪一瞬 */
  private startLightning(): void {
    const schedule = (): void => {
      if (!this.scene.isActive()) return;
      this.time.delayedCall(Phaser.Math.Between(2600, 6800), () => {
        if (!this.scene.isActive() || !this.bg.active) return;
        this.spawnLightning();
        schedule();
      });
    };
    schedule();
  }

  private spawnLightning(): void {
    const W = viewW(this);
    const H = viewH(this);
    // 加入 bg 层：天然位于前景 UI 之下
    const g = this.add.graphics();
    this.bgAdd(g);

    // 从画面上方随机处向下劈出锯齿折线
    let x = Phaser.Math.Between(Math.round(W * 0.08), Math.round(W * 0.92));
    let y = -20;
    const endY = H * Phaser.Math.FloatBetween(0.16, 0.42);
    const pts: number[][] = [[x, y]];
    while (y < endY) {
      y += Phaser.Math.Between(14, 28);
      x += Phaser.Math.Between(-30, 30);
      pts.push([x, y]);
    }

    const stroke = (gfx: Phaser.GameObjects.Graphics, width: number, color: number, alpha: number): void => {
      gfx.lineStyle(width, color, alpha);
      gfx.beginPath();
      gfx.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length; i++) gfx.lineTo(pts[i][0], pts[i][1]);
      gfx.strokePath();
    };
    stroke(g, 6, ACCENT, 0.18);       // 外层余晖
    stroke(g, 2, ACCENT, 0.55);
    stroke(g, 1, COLORS.WHITE, 0.95);     // 亮芯

    // 落点爆闪：给雷霆一个明确的终点，而不是一条线自己淡出
    const end = pts[pts.length - 1];
    const impact = this.add.circle(end[0], end[1], 8, COLORS.WHITE, 0.85);
    const ring = this.add.circle(end[0], end[1], 12, ACCENT, 0).setStrokeStyle(2, ACCENT, 0.85);
    this.bgAdd(impact);
    this.bgAdd(ring);
    this.tweens.add({
      targets: impact, scale: 2.6, alpha: 0, duration: 220,
      onComplete: () => impact.destroy(),
    });
    this.tweens.add({
      targets: ring, scale: 3.4, alpha: 0, duration: 320,
      onComplete: () => ring.destroy(),
    });

    g.setAlpha(0);
    this.tweens.add({
      targets: g,
      alpha: { from: 1, to: 0 },
      duration: 260,
      hold: 60,
      onComplete: () => g.destroy(),
    });
  }

  // ============================================================
  // 前景 UI
  // ============================================================

  /** 发光标题 + 英文副标 + 版本徽标 + 剧情引子 */
  private buildTitle(W: number, H: number, k: number): void {
    const cx = W / 2;
    const titleY = H * 0.165;

    const glow = this.uiAdd(this.add.text(cx, titleY, '老雷幸存者', {
      fontFamily: FONT,
      fontSize: scaledFont(68, k),
      color: COLOR_STR.CYAN,
      fontStyle: 'bold',
    }).setOrigin(0.5).setAlpha(0.38));
    glow.setShadow(0, 0, COLOR_STR.CYAN, 30 * k, true, true);

    const main = this.uiAdd(this.add.text(cx, titleY, '老雷幸存者', {
      fontFamily: FONT,
      fontSize: scaledFont(68, k),
      color: '#f4fbff',
      fontStyle: 'bold',
      stroke: '#061b2c',
      strokeThickness: scaledStroke(7, k),
    }).setOrigin(0.5).setShadow(0, 0, '#00e5ff', 12 * k, true, true));
    void main;

    this.tweens.add({
      targets: glow,
      alpha: { from: 0.26, to: 0.58 },
      scale: { from: 1, to: 1.025 },
      duration: 2200,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.InOut',
    });

    this.uiAdd(this.add.text(cx, titleY + 50 * k, 'L A O L E I  ·  S U R V I V O R', {
      fontFamily: FONT,
      fontSize: `${Math.max(10, Math.round(13 * k))}px`,
      color: COLOR_STR.GOLD,
      fontStyle: 'bold',
    }).setOrigin(0.5).setAlpha(0.88));

    // 分隔线：两端渐隐 + 中央菱形 + 往返光点
    const dy = titleY + 80 * k;
    const g = this.add.graphics();
    const half = Math.min(W * 0.30, 210 * k);
    g.fillStyle(ACCENT, 0.5);
    g.fillRect(cx - half, dy - 0.5, half * 2, 1);
    g.fillStyle(GOLD, 0.85);
    g.fillRect(cx - half - 4 * k, dy - 3 * k, 3 * k, 6 * k);
    g.fillRect(cx + half + 1 * k, dy - 3 * k, 3 * k, 6 * k);
    const dr = 5 * k;
    g.fillStyle(ACCENT, 1);
    g.beginPath();
    g.moveTo(cx, dy - dr); g.lineTo(cx + dr, dy); g.lineTo(cx, dy + dr); g.lineTo(cx - dr, dy);
    g.closePath(); g.fillPath();
    g.fillStyle(COLORS.WHITE, 0.9);
    g.beginPath();
    g.moveTo(cx, dy - dr * 0.45); g.lineTo(cx + dr * 0.45, dy); g.lineTo(cx, dy + dr * 0.45); g.lineTo(cx - dr * 0.45, dy);
    g.closePath(); g.fillPath();
    this.uiAdd(g);
    const dot = this.uiAdd(this.add.circle(cx - half, dy, 2.4, GOLD, 0.95));
    this.tweens.add({
      targets: dot,
      x: { from: cx - half, to: cx + half },
      duration: 2600, yoyo: true, repeat: -1, ease: 'Sine.InOut',
    });

    // 版本徽标：小胶囊，不与标题争夺视觉重心
    const vy = titleY + 104 * k;
    const label = GAME_VERSION_LABEL;
    const vTextSize = Math.max(11, Math.round(13 * k));
    const pillW = label.length * vTextSize * 0.72 + 26 * k;
    const pillH = 22 * k;
    const pill = this.add.graphics();
    pill.fillStyle(0x0d1b2c, 0.85);
    pill.fillRoundedRect(cx - pillW / 2, vy - pillH / 2, pillW, pillH, pillH / 2);
    pill.lineStyle(1, GOLD, 0.55);
    pill.strokeRoundedRect(cx - pillW / 2, vy - pillH / 2, pillW, pillH, pillH / 2);
    this.uiAdd(pill);
    this.uiAdd(this.add.text(cx, vy, label, {
      fontFamily: FONT,
      fontSize: `${vTextSize}px`,
      color: COLOR_STR.GOLD,
    }).setOrigin(0.5));

    // 剧情引子：短句、按宽度折行，避免长段说明压住按钮
    const story = '一道惊雷劈下，老雷坠入群山。磁场转动，放电御敌。';
    const storySize = Math.round(15 * k);
    const perLine = Math.max(8, Math.floor((W * 0.86) / storySize));
    this.uiAdd(this.add.text(cx, vy + 22 * k, wrapByChars(story, perLine), {
      fontFamily: FONT,
      fontSize: `${storySize}px`,
      color: COLOR_STR.DIM,
      align: 'center',
      lineSpacing: Math.round(6 * k),
    }).setOrigin(0.5).setAlpha(0.82));
  }

  /** 右下角切换至独立电影式菜单；偏好由公共导航模块持久化。 */
  private buildMenuSwitch(W: number, H: number, k: number): void {
    const button = this.createButton(W - 96 * k, H - 28 * k, '3A 主菜单', GOLD, () => {
      setPreferredMenuScene(CINEMATIC_MENU_SCENE);
      this.scene.start(CINEMATIC_MENU_SCENE);
    }, { width: 168, height: 38 });
    button.setData('action', 'cinematic-menu');
    this.uiAdd(button);
  }

  /** 主菜单按钮组 */
  private buildMenu(W: number, H: number, k: number): void {
    const cx = W / 2;

    const start = this.createButton(cx, H * 0.49, '开 始 穿 越', ACCENT, () => this.showLevelSelect(), {
      width: 286, height: 64, primary: true,
    });
    this.uiAdd(start);

    const codex = this.createButton(cx, H * 0.615, '图  鉴', GOLD, () => this.scene.start('Codex'), {
      width: 230, height: 52,
    });
    this.uiAdd(codex);
  }

  /**
   * 创建按钮：深色玻璃体 + 主题色边框 + 角饰 + 主按钮扫光/呼吸光晕。
   */
  private createButton(
    x: number, y: number, label: string, color: number, onClick: () => void,
    opts: { width?: number; height?: number; primary?: boolean } = {},
  ): Phaser.GameObjects.Container {
    const k = uiScale(viewW(this), viewH(this));
    const BW = (opts.width ?? 240) * k;
    const BH = (opts.height ?? 56) * k;
    const r = 10 * k;
    const hw = BW / 2;
    const hh = BH / 2;
    const primary = opts.primary === true;

    const c = this.add.container(x, y);
    const gfx = this.add.graphics();
    c.add(gfx);
    const sheen = primary
      ? this.add.rectangle(0, 0, BW * 0.20, BH, COLORS.WHITE, 0.08).setAngle(-16)
      : null;
    if (sheen) c.add(sheen);

    const paint = (hover: boolean): void => {
      gfx.clear();
      // 外圈淡辉光 + 投影
      gfx.fillStyle(color, hover ? 0.16 : 0.08);
      gfx.fillRoundedRect(-hw - 5, -hh - 5, BW + 10, BH + 10, r + 4);
      gfx.fillStyle(COLORS.BLACK, 0.45);
      gfx.fillRoundedRect(-hw, -hh + 4 * k, BW, BH, r);
      // 深色玻璃主体（上亮下暗）
      gfx.fillGradientStyle(0x162a4a, 0x162a4a, 0x070f22, 0x070f22, 0.97, 0.97, 0.97, 0.97);
      gfx.fillRoundedRect(-hw, -hh, BW, BH, r);
      // 左侧主题色薄染 + 顶部高光
      gfx.fillStyle(color, hover ? 0.22 : 0.11);
      gfx.fillRoundedRect(-hw, -hh, BW * 0.42, BH, { tl: r, bl: r, tr: 0, br: 0 });
      gfx.fillStyle(COLORS.WHITE, hover ? 0.14 : 0.07);
      gfx.fillRoundedRect(-hw + 2, -hh + 2, BW - 4, BH * 0.38, { tl: r - 2, tr: r - 2, bl: 0, br: 0 });
      // 内描边 + 主描边
      gfx.lineStyle(1, COLORS.WHITE, 0.08);
      gfx.strokeRoundedRect(-hw + 3, -hh + 3, BW - 6, BH - 6, r - 2);
      gfx.lineStyle(hover ? 2.5 * k : 1.5 * k, color, hover ? 1 : 0.8);
      gfx.strokeRoundedRect(-hw, -hh, BW, BH, r);
      // 四角饰线
      const cl = 12 * k;
      gfx.lineStyle(2 * k, color, hover ? 0.95 : 0.55);
      const corners: number[][] = [
        [-hw, -hh, 1, 1], [hw, -hh, -1, 1], [-hw, hh, 1, -1], [hw, hh, -1, -1],
      ];
      for (const [px, py, sx, sy] of corners) {
        gfx.beginPath();
        gfx.moveTo(px, py + cl * sy);
        gfx.lineTo(px, py);
        gfx.lineTo(px + cl * sx, py);
        gfx.strokePath();
      }
      // 左右箭头
      gfx.fillStyle(color, hover ? 0.95 : 0.6);
      const ax = hw - 22 * k;
      const aw = 5 * k;
      const ah = 7 * k;
      gfx.fillTriangle(ax, -ah, ax + aw, 0, ax, ah);
      gfx.fillTriangle(-ax, -ah, -ax - aw, 0, -ax, ah);
    };
    paint(false);

    const text = this.add.text(0, 0, label, {
      fontFamily: FONT,
      fontSize: scaledFont(primary ? 24 : 21, k),
      color: primary ? '#ffffff' : '#fff8e1',
      fontStyle: 'bold',
    }).setOrigin(0.5);
    if (primary) text.setShadow(0, 0, COLOR_STR.CYAN, 10 * k, true, true);
    c.add(text);

    if (primary) {
      const halo = this.add.graphics();
      halo.lineStyle(2 * k, color, 0.5);
      halo.strokeRoundedRect(-hw - 5 * k, -hh - 5 * k, BW + 10 * k, BH + 10 * k, r + 5 * k);
      c.addAt(halo, 0);
      this.tweens.add({
        targets: halo,
        alpha: { from: 0.15, to: 0.75 },
        scaleX: { from: 1, to: 1.035 },
        scaleY: { from: 1, to: 1.06 },
        duration: 1500,
        yoyo: true,
        repeat: -1,
        ease: 'Sine.InOut',
      });
      if (sheen) {
        this.tweens.add({
          targets: sheen,
          x: { from: -hw * 0.65, to: hw * 0.65 },
          alpha: { from: 0.02, to: 0.14 },
          duration: 1900,
          yoyo: true,
          repeat: -1,
          ease: 'Sine.InOut',
        });
      }
    }

    c.setSize(BW, BH);
    // 命中区以左上角为原点（Phaser 会对容器做 displayOrigin 归一）
    c.setInteractive(new Phaser.Geom.Rectangle(0, 0, BW, BH), Phaser.Geom.Rectangle.Contains);
    c.input!.cursor = 'pointer';

    c.on('pointerover', () => {
      paint(true);
      c.setScale(1.045);
    });
    c.on('pointerout', () => {
      paint(false);
      c.setScale(1);
    });
    c.on('pointerdown', () => {
      // 立即触发，按压动画只作并行反馈
      this.tweens.add({ targets: c, scale: 0.96, duration: 70, yoyo: true });
      onClick();
    });

    return c;
  }

  /** 修行录：玻璃数据卡（保留全部存档字段与武会战绩行） */
  private buildRecords(W: number, H: number, k: number): void {
    const save = SaveSystem.load();
    const hasArena = save.arenaRuns > 0;

    const cx = W / 2;
    const cy = H * 0.79;
    const pw = Math.min(W * 0.9, 470 * k);
    const ph = (hasArena ? 136 : 104) * k;
    const left = cx - pw / 2;
    const top = cy - ph / 2;
    const r = 12 * k;

    const g = this.add.graphics();
    // 外圈淡辉光 + 深色玻璃体 + 内高光
    g.fillStyle(ACCENT, 0.08);
    g.fillRoundedRect(left - 4 * k, top - 4 * k, pw + 8 * k, ph + 8 * k, r + 4 * k);
    g.fillStyle(COLORS.BLACK, 0.42);
    g.fillRoundedRect(left, top + 3 * k, pw, ph, r);
    g.fillGradientStyle(0x101d36, 0x101d36, 0x070f22, 0x070f22, 0.9, 0.9, 0.9, 0.9);
    g.fillRoundedRect(left, top, pw, ph, r);
    g.fillStyle(COLORS.WHITE, 0.045);
    g.fillRoundedRect(left + 2 * k, top + 2 * k, pw - 4 * k, ph * 0.34, { tl: r - 2, tr: r - 2, bl: 0, br: 0 });
    g.lineStyle(1.5 * k, ACCENT, 0.42);
    g.strokeRoundedRect(left, top, pw, ph, r);
    g.lineStyle(1, ACCENT, 0.12);
    g.strokeRoundedRect(left + 3 * k, top + 3 * k, pw - 6 * k, ph - 6 * k, r - 3 * k);
    this.cornerMarks(g, left, top, pw, ph, 14 * k, ACCENT, 0.75);
    this.uiAdd(g);

    // 标题骑缝：背景盖板 + 标题 + 两侧短线
    const titleY = top;
    const titleSize = Math.max(11, Math.round(13 * k));
    const title = '修 行 录';
    const titleW = title.length * titleSize * 0.62 + 18 * k;
    const cap = this.add.graphics();
    cap.fillStyle(0x0a1220, 1);
    cap.fillRect(cx - titleW / 2, titleY - 9 * k, titleW, 18 * k);
    cap.lineStyle(1, ACCENT, 0.3);
    cap.strokeRect(cx - titleW / 2, titleY - 9 * k, titleW, 18 * k);
    this.uiAdd(cap);
    this.uiAdd(this.add.text(cx, titleY, title, {
      fontFamily: FONT,
      fontSize: `${titleSize}px`,
      color: COLOR_STR.CYAN,
    }).setOrigin(0.5).setAlpha(0.95));

    const cells: { label: string; value: string; gold?: boolean }[] = [
      { label: '累计击杀', value: `${save.totalKills}` },
      { label: '游玩次数', value: `${save.totalRuns}` },
      { label: '最高等级', value: `${save.bestLevel}`, gold: true },
      { label: '最长存活', value: formatTime(save.bestTime), gold: true },
    ];
    const colX = [cx - pw * 0.24, cx + pw * 0.24];
    const rowY = [top + ph * 0.36, top + ph * 0.68];
    const labelSize = Math.max(10, Math.round(12 * k));
    const valueSize = Math.max(16, Math.round(20 * k));

    cells.forEach((cell, i) => {
      const x = colX[i % 2];
      const y = rowY[Math.floor(i / 2)];
      this.uiAdd(this.add.text(x, y - 13 * k, cell.label, {
        fontFamily: FONT,
        fontSize: `${labelSize}px`,
        color: COLOR_STR.DIM,
      }).setOrigin(0.5).setAlpha(0.78));
      this.uiAdd(this.add.text(x, y + 8 * k, cell.value, {
        fontFamily: FONT,
        fontSize: `${valueSize}px`,
        color: cell.gold === true ? COLOR_STR.GOLD : '#e3f8ff',
        fontStyle: 'bold',
      }).setOrigin(0.5));
    });

    // 列间竖分隔
    const div = this.add.graphics();
    div.fillStyle(ACCENT, 0.16);
    div.fillRect(cx - 0.5, top + ph * 0.18, 1, ph * 0.5);
    this.uiAdd(div);

    if (hasArena) {
      const arenaY = top + ph - 20 * k;
      const line = this.add.graphics();
      line.fillStyle(ACCENT, 0.14);
      line.fillRect(left + 16 * k, arenaY - 13 * k, pw - 32 * k, 1);
      this.uiAdd(line);
      this.uiAdd(this.add.text(
        cx, arenaY + 1 * k,
        `论星武会   参赛 ${save.arenaRuns}   通关 ${save.arenaWins}   最远第 ${save.arenaBestWave} 波`,
        {
          fontFamily: FONT,
          fontSize: `${Math.max(10, Math.round(12 * k))}px`,
          color: COLOR_STR.PURPLE,
        },
      ).setOrigin(0.5).setAlpha(0.9));
    }
  }

  /** 底部操作说明 */
  private buildFooter(W: number, H: number, k: number): void {
    const cx = W / 2;
    const y = H * 0.925;

    // 分隔线：中间实、两端虚
    const g = this.add.graphics();
    const half = Math.min(W * 0.34, 260 * k);
    g.fillStyle(ACCENT, 0.12);
    g.fillRect(cx - half, y - 17 * k, half * 2, 1);
    this.uiAdd(g);

    const isTouch = ('ontouchstart' in window) || (navigator.maxTouchPoints > 0);
    const hint = isTouch
      ? '左半屏拖动 = 移动    ·    自动攻击最近妖兽'
      : 'WASD / 方向键 = 移动    ·    自动攻击最近妖兽    ·    ESC 暂停';

    this.uiAdd(this.add.text(cx, y, hint, {
      fontFamily: FONT,
      fontSize: `${Math.max(11, Math.round(13 * k))}px`,
      color: COLOR_STR.DIM,
    }).setOrigin(0.5).setAlpha(0.7));
  }

  /** 四角装饰线（科技感边框记号） */
  private cornerMarks(
    g: Phaser.GameObjects.Graphics,
    x: number, y: number, w: number, h: number,
    len: number, color: number, alpha: number,
  ): void {
    g.lineStyle(2, color, alpha);
    const corners: number[][] = [
      [x, y, 1, 1], [x + w, y, -1, 1], [x, y + h, 1, -1], [x + w, y + h, -1, -1],
    ];
    for (const [px, py, sx, sy] of corners) {
      g.beginPath();
      g.moveTo(px, py + len * sy);
      g.lineTo(px, py);
      g.lineTo(px + len * sx, py);
      g.strokePath();
    }
  }

  // ============================================================
  // 选关浮层
  // ============================================================

  /** 选关界面 */
  private showLevelSelect(): void {
    if (this.overlay) return;
    const W = viewW(this);
    const H = viewH(this);
    const k = uiScale(W, H);
    const cx = W / 2;

    const ov = this.add.container(0, 0);
    this.overlay = ov;
    this.ui.add(ov);

    // 遮罩：同时吸收点击，避免穿透到下层按钮
    const mask = this.add.rectangle(cx, H / 2, W, H, 0x04070d, 0.82);
    mask.setInteractive();
    ov.add(mask);

    // 卡片：深色玻璃 + 内高光 + 角饰
    const cw = Math.min(W * 0.92, 520 * k);
    const ch = Math.min(H * 0.82, 430 * k);
    const cardTop = H / 2 - ch / 2;
    const card = this.add.graphics();
    card.fillStyle(ACCENT, 0.08);
    card.fillRoundedRect(cx - cw / 2 - 4 * k, cardTop - 4 * k, cw + 8 * k, ch + 8 * k, 20 * k);
    card.fillGradientStyle(0x101d36, 0x101d36, 0x070f22, 0x070f22, 0.97, 0.97, 0.97, 0.97);
    card.fillRoundedRect(cx - cw / 2, cardTop, cw, ch, 16 * k);
    card.fillStyle(COLORS.WHITE, 0.05);
    card.fillRoundedRect(cx - cw / 2 + 2 * k, cardTop + 2 * k, cw - 4 * k, 52 * k, { tl: 14 * k, tr: 14 * k, bl: 0, br: 0 });
    card.lineStyle(1.5 * k, ACCENT, 0.5);
    card.strokeRoundedRect(cx - cw / 2, cardTop, cw, ch, 16 * k);
    this.cornerMarks(card, cx - cw / 2, cardTop, cw, ch, 20 * k, ACCENT, 0.8);
    ov.add(card);

    ov.add(this.add.text(cx, cardTop + 34 * k, '择 地 而 往', {
      fontFamily: FONT,
      fontSize: scaledFont(28, k),
      color: '#eafcff',
      fontStyle: 'bold',
      stroke: '#062a38',
      strokeThickness: scaledStroke(4, k),
    }).setOrigin(0.5).setShadow(0, 0, COLOR_STR.CYAN, 10 * k, true, true));

    ov.add(this.add.text(cx, cardTop + 62 * k, '选择一处，开始这一世的修行', {
      fontFamily: FONT,
      fontSize: `${Math.max(11, Math.round(13 * k))}px`,
      color: COLOR_STR.DIM,
    }).setOrigin(0.5).setAlpha(0.75));

    // 主线地图卡（论星武会已归档下线）
    const entryH = 76 * k;
    // 单卡在「标题下沿 ~ 返回按钮上沿」之间垂直居中
    const entryY = cardTop + (92 * k + ch - 63 * k) / 2;
    ov.add(this.createMapEntry(
      cx, entryY, cw - 40 * k, entryH,
      '东南山脉', '群山之中，妖兽环伺，灵石矿脉隐现', ACCENT, k,
      () => this.scene.start('Game'),
    ));

    // 返回
    const back = this.createButton(cx, cardTop + ch - 40 * k, '返  回', 0x607d8b, () => this.closeLevelSelect(), {
      width: 170, height: 46,
    });
    ov.add(back);

    // 入场动画
    ov.setAlpha(0);
    card.setAlpha(0);
    this.tweens.add({ targets: ov, alpha: 1, duration: 160 });
    this.tweens.add({
      targets: card,
      alpha: { from: 0, to: 1 },
      y: { from: 12 * k, to: 0 },
      duration: 220,
      ease: 'Cubic.Out',
    });
  }

  private closeLevelSelect(): void {
    this.overlay?.destroy(true);
    this.overlay = null;
  }

  /** 地图条目卡：玻璃底 + 主题色侧条 + 名称/描述，整块可点 */
  private createMapEntry(
    x: number, y: number, w: number, h: number,
    name: string, desc: string, color: number, k: number, onClick: () => void,
  ): Phaser.GameObjects.Container {
    const hw = w / 2;
    const hh = h / 2;
    const r = 10 * k;

    const c = this.add.container(x, y);
    const gfx = this.add.graphics();
    c.add(gfx);

    const paint = (hover: boolean): void => {
      gfx.clear();
      // 外圈辉光 + 投影
      gfx.fillStyle(color, hover ? 0.14 : 0.07);
      gfx.fillRoundedRect(-hw - 4, -hh - 4, w + 8, h + 8, r + 4);
      gfx.fillStyle(COLORS.BLACK, 0.42);
      gfx.fillRoundedRect(-hw, -hh + 3 * k, w, h, r);
      // 深色玻璃主体
      gfx.fillGradientStyle(0x162a4a, 0x162a4a, 0x070f22, 0x070f22, 0.96, 0.96, 0.96, 0.96);
      gfx.fillRoundedRect(-hw, -hh, w, h, r);
      gfx.fillStyle(COLORS.WHITE, hover ? 0.10 : 0.05);
      gfx.fillRoundedRect(-hw + 2, -hh + 2, w - 4, h * 0.42, { tl: r - 2, tr: r - 2, bl: 0, br: 0 });
      // 主描边与左侧色条
      gfx.lineStyle(hover ? 2.5 * k : 1.5 * k, color, hover ? 1 : 0.75);
      gfx.strokeRoundedRect(-hw, -hh, w, h, r);
      gfx.fillStyle(color, hover ? 1 : 0.85);
      gfx.fillRoundedRect(-hw + 6 * k, -hh + 12 * k, 3 * k, h - 24 * k, 1.5 * k);
      // 右侧进入箭头
      gfx.fillStyle(color, hover ? 1 : 0.65);
      const ax = hw - 24 * k;
      gfx.fillTriangle(ax, -6 * k, ax + 7 * k, 0, ax, 6 * k);
    };
    paint(false);

    c.add(this.add.text(-hw + 22 * k, -12 * k, name, {
      fontFamily: FONT,
      fontSize: scaledFont(21, k),
      color: '#ffffff',
      fontStyle: 'bold',
    }).setOrigin(0, 0.5));
    c.add(this.add.text(-hw + 22 * k, 13 * k, desc, {
      fontFamily: FONT,
      fontSize: `${Math.max(10, Math.round(12 * k))}px`,
      color: COLOR_STR.DIM,
    }).setOrigin(0, 0.5).setAlpha(0.78));

    c.setSize(w, h);
    c.setInteractive(new Phaser.Geom.Rectangle(0, 0, w, h), Phaser.Geom.Rectangle.Contains);
    c.input!.cursor = 'pointer';
    c.on('pointerover', () => { paint(true); c.setScale(1.02); });
    c.on('pointerout', () => { paint(false); c.setScale(1); });
    c.on('pointerdown', () => {
      this.tweens.add({ targets: c, scale: 0.97, duration: 70, yoyo: true });
      onClick();
    });

    return c;
  }
}
