/**
 * MenuScene - 主菜单
 * 标题 / 开始穿越 / 图鉴 / 修行录（历史战绩）/ 操作说明
 *
 * 视觉主题与游戏一致：修仙夜山 + 磁场雷霆（青蓝主色 + 仙途金点缀）。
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

// ===== 主题色 =====
const ACCENT = COLORS.PLAYER_GLOW;   // 磁场青（主强调色）
const ACCENT_SOFT = COLORS.PLAYER;   // 次级青
const GOLD = COLORS.TEXT_GOLD;       // 仙途金
const FONT = 'Microsoft YaHei, sans-serif';

/** 远近三层山脊色（由远及近依次加深） */
const RIDGE = [0x1d2b45, 0x151e33, 0x0b1120];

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
    this.buildStars(W, H, k);
    this.buildRidges(W, H);
    this.buildMist(W, H, k);
    this.buildMotes(W, H, k);
    this.buildTitle(W, H, k);
    this.buildMenu(W, H, k);
    this.buildRecords(W, H, k);
    this.buildFooter(W, H, k);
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

  /** 夜空渐变 + 地平线冷光 */
  private buildSky(W: number, H: number): void {
    const g = this.add.graphics();
    g.fillGradientStyle(0x04070d, 0x04070d, 0x101a2e, 0x101a2e, 1, 1, 1, 1);
    g.fillRect(0, 0, W, H);

    // 山脊后方透出的冷光，避免下半屏死黑（上透明 → 下微亮）
    g.fillGradientStyle(0x1d3350, 0x1d3350, 0x1d3350, 0x1d3350, 0, 0, 0.5, 0.5);
    g.fillRect(0, H * 0.34, W, H * 0.66);

    // 地平线上的一层薄雾光
    g.fillStyle(0x2a4a6e, 0.16);
    g.fillEllipse(W * 0.5, H * 0.72, W * 1.3, H * 0.34);

    this.bgAdd(g);
  }

  /** 月与月晕 */
  private buildMoon(W: number, H: number, k: number): void {
    const mx = W * 0.78;
    const my = H * 0.19;
    const r = 34 * k;

    // 月晕：原来是 4 层等距实心圆（scale 4.6/3.2/2.2/1.5，alpha .045/.07/.1/.16）。
    // 每层交界都是一条硬边，截图里能直接数出 3 道圆环，像同心圆靶而不是光晕。
    // 改用烘焙的径向渐变：连续函数没有"第几层"，且只在菜单加载时算一次。
    // 纹理半径固定 512，显示尺寸按月球半径反算，任何缩放下都是同一份纹理。
    const haloKey = bakeCanvasTexture(this, 'ui/moon-halo', 512, 512, (ctx, size) => {
      const c = size / 2;
      const grd = ctx.createRadialGradient(c, c, 0, c, c, c);
      grd.addColorStop(0.00, 'rgba(159,216,255,0.34)');
      grd.addColorStop(0.10, 'rgba(159,216,255,0.27)');
      grd.addColorStop(0.22, 'rgba(159,216,255,0.16)');
      grd.addColorStop(0.38, 'rgba(159,216,255,0.082)');
      grd.addColorStop(0.60, 'rgba(159,216,255,0.030)');
      grd.addColorStop(0.82, 'rgba(159,216,255,0.009)');
      grd.addColorStop(1.00, 'rgba(159,216,255,0)');
      ctx.fillStyle = grd;
      ctx.fillRect(0, 0, size, size);
    });
    const halo = this.bgAdd(this.add.image(mx, my, haloKey).setDisplaySize(r * 9.2, r * 9.2));

    const g = this.add.graphics();
    // 月体
    g.fillStyle(0xe8f1fb, 0.95);
    g.fillCircle(mx, my, r);
    // 环形山（低透明度淡斑）
    g.fillStyle(0xb9cde0, 0.5);
    g.fillCircle(mx - r * 0.3, my - r * 0.25, r * 0.22);
    g.fillCircle(mx + r * 0.28, my + r * 0.18, r * 0.15);
    g.fillCircle(mx + r * 0.1, my - r * 0.5, r * 0.1);
    this.bgAdd(g);

    // 月晕呼吸（纹理与月体一起呼吸）
    this.tweens.add({
      targets: [halo, g],
      alpha: { from: 0.82, to: 1 },
      duration: 3200,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.InOut',
    });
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

  /** 远近三层山脊剪影 */
  private buildRidges(W: number, H: number): void {
    const g = this.add.graphics();
    // 三层：越远越高越淡，营造纵深
    const layers = [
      { base: 0.60, amp: 40, freq: 0.011, color: RIDGE[0], alpha: 0.85, step: 34 },
      { base: 0.72, amp: 30, freq: 0.017, color: RIDGE[1], alpha: 0.95, step: 26 },
      { base: 0.86, amp: 22, freq: 0.024, color: RIDGE[2], alpha: 1, step: 20 },
    ];
    for (const L of layers) {
      g.fillStyle(L.color, L.alpha);
      g.beginPath();
      g.moveTo(0, H);
      for (let x = 0; x <= W + L.step; x += L.step) {
        const y = H * L.base
          + Math.sin(x * L.freq) * L.amp
          + Math.sin(x * L.freq * 2.7 + 1.3) * L.amp * 0.35;
        g.lineTo(x, y);
      }
      g.lineTo(W, H);
      g.closePath();
      g.fillPath();
    }
    this.bgAdd(g);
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

  /** 标题 + 装饰分隔线 + 版本徽标 + 剧情文字 */
  private buildTitle(W: number, H: number, k: number): void {
    const cx = W / 2;
    const titleY = H * 0.175;

    // 光晕层（同字重影，做呼吸发光）
    const glow = this.uiAdd(this.add.text(cx, titleY, '老雷幸存者', {
      fontFamily: FONT,
      fontSize: scaledFont(64, k),
      color: COLOR_STR.CYAN,
      fontStyle: 'bold',
    }).setOrigin(0.5).setAlpha(0.4));
    glow.setShadow(0, 0, COLOR_STR.CYAN, 26 * k, true, true);

    // 主体
    this.uiAdd(this.add.text(cx, titleY, '老雷幸存者', {
      fontFamily: FONT,
      fontSize: scaledFont(64, k),
      color: '#eafcff',
      fontStyle: 'bold',
      stroke: '#062a38',
      strokeThickness: scaledStroke(6, k),
    }).setOrigin(0.5).setShadow(0, 0, COLOR_STR.CYAN, 12 * k, true, true));

    this.tweens.add({
      targets: glow,
      alpha: { from: 0.28, to: 0.62 },
      scale: { from: 1, to: 1.03 },
      duration: 2200,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.InOut',
    });

    // 分隔线：中线 + 中央菱形 + 两侧渐隐短线
    const dy = titleY + 54 * k;
    const g = this.add.graphics();
    const half = Math.min(W * 0.3, 200 * k);
    g.fillStyle(ACCENT, 0.55);
    g.fillRect(cx - half, dy - 0.5, half * 2, 1);
    // 两侧端点小方块
    g.fillStyle(GOLD, 0.85);
    g.fillRect(cx - half - 4 * k, dy - 3 * k, 3 * k, 6 * k);
    g.fillRect(cx + half + 1 * k, dy - 3 * k, 3 * k, 6 * k);
    // 中央菱形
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

    // 版本徽标（版本号来自 utils/version 单一来源）
    const vy = dy + 26 * k;
    const label = GAME_VERSION_LABEL;
    const vTextSize = Math.max(11, Math.round(13 * k));
    const pillW = label.length * vTextSize * 0.72 + 26 * k;
    const pillH = 22 * k;
    const pill = this.add.graphics();
    pill.fillStyle(0x0d1b2c, 0.85);
    pill.fillRoundedRect(cx - pillW / 2, vy - pillH / 2, pillW, pillH, pillH / 2);
    pill.lineStyle(1, GOLD, 0.5);
    pill.strokeRoundedRect(cx - pillW / 2, vy - pillH / 2, pillW, pillH, pillH / 2);
    this.uiAdd(pill);
    this.uiAdd(this.add.text(cx, vy, label, {
      fontFamily: FONT,
      fontSize: `${vTextSize}px`,
      color: COLOR_STR.GOLD,
    }).setOrigin(0.5));

    // 剧情引子（按可用宽度折行，窄屏不溢出）
    const story = '一道惊雷劈下，老雷坠入群山之中。磁场转动，放电御敌，于妖兽环伺间开辟仙途。';
    const storySize = Math.round(15 * k);
    const perLine = Math.max(8, Math.floor((W * 0.86) / storySize));
    this.uiAdd(this.add.text(cx, vy + pillH / 2 + 26 * k, wrapByChars(story, perLine), {
      fontFamily: FONT,
      fontSize: `${storySize}px`,
      color: COLOR_STR.DIM,
      align: 'center',
      lineSpacing: Math.round(7 * k),
    }).setOrigin(0.5).setAlpha(0.9));
  }

  /** 主菜单按钮组 */
  private buildMenu(W: number, H: number, k: number): void {
    const cx = W / 2;

    const start = this.createButton(cx, H * 0.5, '开 始 穿 越', ACCENT, () => this.showLevelSelect(), {
      width: 268, height: 62, primary: true,
    });
    this.uiAdd(start);

    const codex = this.createButton(cx, H * 0.615, '图  鉴', GOLD, () => this.scene.start('Codex'), {
      width: 220, height: 52,
    });
    this.uiAdd(codex);
  }

  /**
   * 创建按钮。
   * 结构：投影 → 主体 → 顶部高光 → 描边 → 四角装饰 → 左右箭头 → 文字
   * primary 会额外挂一圈呼吸光晕。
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

    const c = this.add.container(x, y);
    const gfx = this.add.graphics();
    c.add(gfx);

    const paint = (hover: boolean): void => {
      gfx.clear();
      // 投影
      gfx.fillStyle(COLORS.BLACK, 0.38);
      gfx.fillRoundedRect(-hw, -hh + 4 * k, BW, BH, r);
      // 主体
      gfx.fillStyle(color, hover ? 0.3 : 0.15);
      gfx.fillRoundedRect(-hw, -hh, BW, BH, r);
      // 顶部高光（模拟玻璃质感）
      gfx.fillStyle(COLORS.WHITE, hover ? 0.1 : 0.06);
      gfx.fillRoundedRect(-hw, -hh, BW, BH * 0.46, r);
      // 描边（悬停加粗提亮）
      gfx.lineStyle(hover ? 2.5 * k : 1.5 * k, color, hover ? 1 : 0.8);
      gfx.strokeRoundedRect(-hw, -hh, BW, BH, r);
      // 四角装饰线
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
      // 左右箭头（指示"可进入"）
      gfx.fillStyle(color, hover ? 0.9 : 0.5);
      const ax = hw - 22 * k;
      const aw = 5 * k;
      const ah = 7 * k;
      gfx.fillTriangle(ax, -ah, ax + aw, 0, ax, ah);
      gfx.fillTriangle(-ax, -ah, -ax - aw, 0, -ax, ah);
    };
    paint(false);

    const text = this.add.text(0, 0, label, {
      fontFamily: FONT,
      fontSize: scaledFont(opts.primary === true ? 24 : 21, k),
      color: opts.primary === true ? '#ffffff' : '#fff8e1',
      fontStyle: 'bold',
    }).setOrigin(0.5);
    if (opts.primary === true) {
      text.setShadow(0, 0, COLOR_STR.CYAN, 10 * k, true, true);
    }
    c.add(text);

    // 主按钮：外侧呼吸光晕，作为页面的视觉焦点
    if (opts.primary === true) {
      const ring = this.add.graphics();
      ring.lineStyle(2 * k, color, 0.5);
      ring.strokeRoundedRect(-hw - 5 * k, -hh - 5 * k, BW + 10 * k, BH + 10 * k, r + 5 * k);
      c.addAt(ring, 0);
      this.tweens.add({
        targets: ring,
        alpha: { from: 0.15, to: 0.75 },
        scaleX: { from: 1, to: 1.035 },
        scaleY: { from: 1, to: 1.06 },
        duration: 1500,
        yoyo: true,
        repeat: -1,
        ease: 'Sine.InOut',
      });
    }

    c.setSize(BW, BH);
    // 命中区必须是「以容器左上角为原点」的矩形：Container.displayOriginX = width / 2，
    // 而 InputManager.pointWithinHitArea() 在测试前会先做 x += displayOriginX 归一到左上角坐标系。
    // 若写成 Rectangle(-w/2, -h/2, w, h)，有效范围会被整体左移半个身位 ——
    // 表现为按钮右半边点不到、而按钮左侧外部反而能点。
    c.setInteractive(new Phaser.Geom.Rectangle(0, 0, BW, BH), Phaser.Geom.Rectangle.Contains);
    c.input!.cursor = 'pointer';

    c.on('pointerover', () => {
      paint(true);
      c.setScale(1.05);
    });
    c.on('pointerout', () => {
      paint(false);
      c.setScale(1);
    });
    c.on('pointerdown', () => {
      // 立即触发跳转，按压动画只作并行的视觉反馈。
      // 若把 onClick 放在 tween 的 onComplete 里，低帧率设备上会明显延迟响应。
      this.tweens.add({ targets: c, scale: 0.96, duration: 70, yoyo: true });
      onClick();
    });

    return c;
  }

  /** 修行录：历史战绩面板 */
  private buildRecords(W: number, H: number, k: number): void {
    const save = SaveSystem.load();
    const hasArena = save.arenaRuns > 0;

    const cx = W / 2;
    const cy = H * 0.775;
    const pw = Math.min(W * 0.9, 470 * k);
    const ph = (hasArena ? 136 : 104) * k;
    const left = cx - pw / 2;
    const top = cy - ph / 2;
    const r = 12 * k;

    const g = this.add.graphics();
    // 面板底 + 描边
    g.fillStyle(0x0a1220, 0.78);
    g.fillRoundedRect(left, top, pw, ph, r);
    g.lineStyle(1.5, ACCENT, 0.3);
    g.strokeRoundedRect(left, top, pw, ph, r);
    // 内嵌细线，增加层次
    g.lineStyle(1, ACCENT, 0.1);
    g.strokeRoundedRect(left + 3 * k, top + 3 * k, pw - 6 * k, ph - 6 * k, r - 3 * k);
    // 四角装饰
    this.cornerMarks(g, left, top, pw, ph, 14 * k, ACCENT, 0.75);
    this.uiAdd(g);

    // 面板标题（骑在面板上边框上，两侧留缺口）
    const titleY = top;
    const titleSize = Math.max(11, Math.round(13 * k));
    const title = '修 行 录';
    const titleW = title.length * titleSize * 0.62 + 18 * k;
    const cap = this.add.graphics();
    cap.fillStyle(0x0a1220, 1);
    cap.fillRect(cx - titleW / 2, titleY - 9 * k, titleW, 18 * k);
    this.uiAdd(cap);
    this.uiAdd(this.add.text(cx, titleY, title, {
      fontFamily: FONT,
      fontSize: `${titleSize}px`,
      color: COLOR_STR.CYAN,
    }).setOrigin(0.5).setAlpha(0.95));

    // 2×2 数据格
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
      }).setOrigin(0.5).setAlpha(0.8));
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

    // 武会战绩（参与过才显示）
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

    // 卡片
    const cw = Math.min(W * 0.92, 520 * k);
    const ch = Math.min(H * 0.82, 430 * k);
    const cardTop = H / 2 - ch / 2;
    const card = this.add.graphics();
    card.fillStyle(0x0c1626, 0.96);
    card.fillRoundedRect(cx - cw / 2, cardTop, cw, ch, 16 * k);
    card.lineStyle(1.5, ACCENT, 0.45);
    card.strokeRoundedRect(cx - cw / 2, cardTop, cw, ch, 16 * k);
    this.cornerMarks(card, cx - cw / 2, cardTop, cw, ch, 20 * k, ACCENT, 0.8);
    // 顶部一道流光带
    card.fillStyle(ACCENT, 0.1);
    card.fillRoundedRect(cx - cw / 2 + 8 * k, cardTop + 8 * k, cw - 16 * k, 3 * k, 2 * k);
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

    // 两张地图卡
    const entryTop = cardTop + 92 * k;
    const entryH = 76 * k;
    const entryGap = 16 * k;
    const entries = [
      {
        name: '东南山脉', color: ACCENT,
        desc: '群山之中，妖兽环伺，灵石矿脉隐现',
        action: () => this.scene.start('Game'),
      },
      {
        name: '论星武会', color: 0xce93d8,
        desc: '武会竞技，七波战斗，力压群雄夺魁首',
        action: () => this.scene.start('ArenaCharSelect'),
      },
    ];
    entries.forEach((entry, i) => {
      const y = entryTop + i * (entryH + entryGap);
      ov.add(this.createMapEntry(cx, y, cw - 40 * k, entryH, entry.name, entry.desc, entry.color, k, entry.action));
    });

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

  /** 地图条目卡：名称 + 描述，整块可点 */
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
      gfx.fillStyle(color, hover ? 0.2 : 0.1);
      gfx.fillRoundedRect(-hw, -hh, w, h, r);
      gfx.lineStyle(hover ? 2.5 * k : 1.5 * k, color, hover ? 1 : 0.7);
      gfx.strokeRoundedRect(-hw, -hh, w, h, r);
      // 左侧色条
      gfx.fillStyle(color, hover ? 1 : 0.8);
      gfx.fillRoundedRect(-hw + 6 * k, -hh + 12 * k, 3 * k, h - 24 * k, 1.5 * k);
      // 右侧进入箭头
      gfx.fillStyle(color, hover ? 1 : 0.6);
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
    }).setOrigin(0, 0.5).setAlpha(0.75));

    c.setSize(w, h);
    // 同 createButton：命中区以左上角为原点（Phaser 会对容器做 displayOrigin 归一）
    c.setInteractive(new Phaser.Geom.Rectangle(0, 0, w, h), Phaser.Geom.Rectangle.Contains);
    c.input!.cursor = 'pointer';
    c.on('pointerover', () => { paint(true); c.setScale(1.02); });
    c.on('pointerout', () => { paint(false); c.setScale(1); });
    c.on('pointerdown', () => {
      // 同按钮：立即跳转，按压动画并行播放
      this.tweens.add({ targets: c, scale: 0.97, duration: 70, yoyo: true });
      onClick();
    });

    return c;
  }
}
