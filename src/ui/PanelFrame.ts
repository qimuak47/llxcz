import { viewW, viewH, applyRenderScale } from '../utils/render';
/**
 * PanelFrame —— 统一弹窗容器
 *
 * 背景：属性 / 法宝 / 灵宝三个面板此前各自手写「遮罩 + 矩形 + 标题 + 关闭按钮」，
 * 样式互不统一（描边色各异、标题写死绝对坐标、关闭逻辑各写一份），
 * 且灵宝面板的标题用 `H/2-160` 硬编码，面板尺寸一变标题就飞出面板。
 *
 * 本组件把「框」这一层统一收口，视觉沿用主菜单已验证的层次：
 *   外辉光 → 投影 → 渐变主体 → 顶部薄高光 → 描边 → 四角饰线 → 标题骑缝。
 *
 * 生命周期约定（与项目既有规则一致）：
 *   - ESC 监听在这里注册，close() 时用**同一个函数引用**注销（不用 off('keydown-ESC') 裸调用，
 *     那会把场景里其它 ESC 监听一起摘掉）；
 *   - `pauseScene` 指定的场景在打开时暂停、关闭时恢复；
 *   - 关闭幂等，重复调用不会二次 resume。
 *
 * 实现要点：整块面板是一个 Container。Container 内子对象按**加入顺序**渲染
 * （深度值在容器内不参与排序），因此内容必须通过 `content.add()` 追加到框体之后。
 */
import Phaser from 'phaser';
import { COLORS } from '../utils/colors';
import { UI_DEPTH } from '../utils/depth';

export interface PanelFrameOptions {
  title: string;
  /** 标题下方的副标题（小字），留空则不占位 */
  subtitle?: string;
  /** 主题色：描边 / 角饰 / 标题 */
  color?: number;
  width?: number;
  height?: number;
  /** 打开时暂停的场景 key（关闭时恢复），留空则不暂停 */
  pauseScene?: string;
  /** 点击遮罩是否关闭，默认 true */
  maskClose?: boolean;
  /** 关闭时回调（用于宿主清理自己的状态引用） */
  onClose?: () => void;
  /**
   * 是否创建全屏遮罩，默认 true。
   * 结算页这类「整屏本身就是面板」的场景传 false，之后可自由调整 root 位置。
   */
  mask?: boolean;
  /** 遮罩不透明度（配合 mask 使用） */
  maskAlpha?: number;
  /** 是否可关闭（关闭按钮 / ESC / 点遮罩），默认 true。结算卡传 false */
  closable?: boolean;
  /** 底部提示文案；传 null 隐藏整行 */
  hint?: string | null;
  /** 面板垂直中心（默认屏幕中心），结算页用它把框体放到标题下方 */
  y?: number;
}

/** 标题带高度：标题文字骑在这条带的上下缝之间 */
const TITLE_BAND = 46;
/** 圆角半径 */
const RADIUS = 14;

export class PanelFrame {
  readonly scene: Phaser.Scene;
  /** 面板根容器（世界坐标原点在屏幕中心，子对象用面板局部坐标） */
  readonly root: Phaser.GameObjects.Container;
  /** 内容容器：调用方把内容加到这里（坐标原点 = 面板中心） */
  readonly content: Phaser.GameObjects.Container;
  /** 面板可视尺寸 */
  readonly width: number;
  readonly height: number;
  /** 半宽 / 半高，便于内容排版 */
  readonly halfW: number;
  readonly halfH: number;

  private color: number;
  private closed = false;
  private escHandler: () => void;
  private mask?: Phaser.GameObjects.Rectangle;
  private maskClose: boolean;
  private closable: boolean;
  private pauseScene?: string;
  private onClose?: () => void;

  constructor(scene: Phaser.Scene, opts: PanelFrameOptions) {
    this.scene = scene;
    this.color = opts.color ?? COLORS.PLAYER;
    this.closable = opts.closable ?? true;
    this.maskClose = (opts.maskClose ?? true) && this.closable;
    this.pauseScene = opts.pauseScene;
    this.onClose = opts.onClose;

    const W = viewW(scene);
    const H = viewH(scene);
    // 边距 24；小屏再收一档，避免面板贴边
    const margin = W < 520 || H < 560 ? 20 : 28;
    this.width = Math.min(opts.width ?? 520, W - margin * 2);
    this.height = Math.min(opts.height ?? 520, H - margin * 2);
    this.halfW = this.width / 2;
    this.halfH = this.height / 2;

    this.root = scene.add.container(W / 2, opts.y ?? H / 2).setDepth(UI_DEPTH.OVERLAY);

    // ---- 遮罩 ----
    if (opts.mask !== false) {
      this.mask = scene.add.rectangle(0, 0, W, H, COLORS.BLACK, opts.maskAlpha ?? 0.78).setInteractive();
      this.root.add(this.mask);
    }

    // ---- 框体 ----
    const g = scene.add.graphics();
    this.drawFrame(g);
    this.root.add(g);

    // 面板主体挡板：吞掉落在面板空白处的点击。
    // 没有它的话，点面板内部（不是按钮/行）会穿透到下面的遮罩，把整个面板关掉。
    const bodyHit = scene.add.rectangle(0, 0, this.width, this.height, COLORS.BLACK, 0)
      .setInteractive();
    bodyHit.on('pointerdown', () => { /* 仅拦截，不处理 */ });
    this.root.add(bodyHit);

    // ---- 标题骑缝 ----
    const titleText = scene.add.text(0, -this.halfH + 24, opts.title, {
      fontFamily: 'Microsoft YaHei, sans-serif',
      fontSize: '21px',
      color: colorToStr(this.color),
      fontStyle: 'bold',
    }).setOrigin(0.5);

    // 标题底板：压住横线，形成「骑缝」效果
    const plaqueW = Math.min(this.width - 60, titleText.width + 44);
    const plaque = scene.add.graphics();
    plaque.fillStyle(COLORS.BG_DARK, 0.98);
    plaque.fillRoundedRect(-plaqueW / 2, -this.halfH + 10, plaqueW, 28, 8);
    plaque.lineStyle(1, this.color, 0.5);
    plaque.strokeRoundedRect(-plaqueW / 2, -this.halfH + 10, plaqueW, 28, 8);
    // 两端小菱形
    plaque.fillStyle(this.color, 0.9);
    for (const sx of [-1, 1]) {
      const dx = sx * (plaqueW / 2);
      plaque.fillPoints([
        new Phaser.Geom.Point(dx - 4, -this.halfH + 24),
        new Phaser.Geom.Point(dx, -this.halfH + 20),
        new Phaser.Geom.Point(dx + 4, -this.halfH + 24),
        new Phaser.Geom.Point(dx, -this.halfH + 28),
      ], true);
    }
    this.root.add(plaque);
    this.root.add(titleText);

    if (opts.subtitle) {
      this.root.add(scene.add.text(0, -this.halfH + TITLE_BAND + 8, opts.subtitle, {
        fontFamily: 'Microsoft YaHei, sans-serif',
        fontSize: '12px',
        color: '#90a4ae',
      }).setOrigin(0.5));
    }

    // ---- 关闭按钮（右上角圆形 X）----
    if (this.closable) {
      const cx = this.halfW - 26;
      const cy = -this.halfH + 24;
      const closeG = scene.add.graphics();
      const paintClose = (hover: boolean): void => {
        closeG.clear();
        closeG.fillStyle(COLORS.BLACK, 0.5);
        closeG.fillCircle(cx, cy, 13);
        closeG.fillStyle(hover ? COLORS.DANGER : COLORS.BG_DARK, hover ? 0.9 : 0.85);
        closeG.fillCircle(cx, cy, 12);
        closeG.lineStyle(1.6, hover ? COLORS.WHITE : COLORS.DANGER, hover ? 1 : 0.8);
        closeG.strokeCircle(cx, cy, 12);
        // X
        closeG.lineStyle(2.2, hover ? COLORS.WHITE : 0xff8a80, 1);
        closeG.beginPath();
        closeG.moveTo(cx - 4, cy - 4);
        closeG.lineTo(cx + 4, cy + 4);
        closeG.moveTo(cx + 4, cy - 4);
        closeG.lineTo(cx - 4, cy + 4);
        closeG.strokePath();
      };
      paintClose(false);
      this.root.add(closeG);
      const closeHit = scene.add.rectangle(cx, cy, 30, 30, COLORS.BLACK, 0)
        .setInteractive({ useHandCursor: true });
      this.root.add(closeHit);
      closeHit.on('pointerover', () => paintClose(true));
      closeHit.on('pointerout', () => paintClose(false));
      closeHit.on('pointerdown', () => this.close());
    }

    // ---- 底部提示 ----
    const hint = opts.hint === undefined ? '点击空白处或按 ESC 关闭' : opts.hint;
    if (hint) {
      this.root.add(scene.add.text(0, this.halfH - 16, hint, {
        fontFamily: 'Microsoft YaHei, sans-serif',
        fontSize: '11px',
        color: '#546e7a',
      }).setOrigin(0.5));
    }

    // ---- 内容层 ----
    this.content = scene.add.container(0, 0);
    this.root.add(this.content);

    // ---- 交互 ----
    if (this.mask) {
      this.mask.on('pointerdown', () => {
        if (this.maskClose) this.close();
      });
    }

    this.escHandler = () => this.close();
    if (this.closable) scene.input.keyboard?.on('keydown-ESC', this.escHandler);

    if (this.pauseScene) scene.scene.pause(this.pauseScene);
  }

  /** 框体轮廓 + 装饰（局部坐标，原点为面板中心） */
  private drawFrame(g: Phaser.GameObjects.Graphics): void {
    const hw = this.halfW;
    const hh = this.halfH;
    const w = this.width;
    const h = this.height;

    // 外层辉光（比主体大 4px，低透明度）
    g.fillStyle(this.color, 0.07);
    g.fillRoundedRect(-hw - 4, -hh - 4, w + 8, h + 8, RADIUS + 4);
    // 投影
    g.fillStyle(COLORS.BLACK, 0.5);
    g.fillRoundedRect(-hw + 2, -hh + 6, w, h, RADIUS);
    // 主体：上亮下暗的竖向渐变（深色玻璃）
    g.fillGradientStyle(0x18243a, 0x18243a, 0x0a1018, 0x0a1018, 0.97, 0.97, 0.97, 0.97);
    g.fillRoundedRect(-hw, -hh, w, h, RADIUS);
    // 顶部薄高光
    g.fillStyle(COLORS.WHITE, 0.045);
    g.fillRoundedRect(-hw, -hh, w, 56, RADIUS);
    // 内描边（提亮边缘，制造厚度）
    g.lineStyle(1, COLORS.WHITE, 0.07);
    g.strokeRoundedRect(-hw + 2, -hh + 2, w - 4, h - 4, RADIUS - 2);
    // 主描边
    g.lineStyle(2, this.color, 0.8);
    g.strokeRoundedRect(-hw, -hh, w, h, RADIUS);

    // 标题分隔横线（左右各留一小段，被标题底板压住中段）
    g.lineStyle(1, this.color, 0.32);
    g.beginPath();
    g.moveTo(-hw + 14, -hh + 24);
    g.lineTo(hw - 44, -hh + 24);
    g.strokePath();

    // 四角饰线（与 IconButton 同一手法）
    const cl = 16;
    const corners: number[][] = [
      [-hw, -hh, 1, 1], [hw, -hh, -1, 1], [-hw, hh, 1, -1], [hw, hh, -1, -1],
    ];
    g.lineStyle(2, this.color, 0.75);
    for (const [px, py, sx, sy] of corners) {
      g.beginPath();
      g.moveTo(px, py + cl * sy);
      g.lineTo(px, py);
      g.lineTo(px + cl * sx, py);
      g.strokePath();
    }
  }

  /** 添加内容（放进 content 容器；按调用顺序叠放） */
  add(...objs: Phaser.GameObjects.GameObject[]): this {
    this.content.add(objs);
    return this;
  }

  /** 关闭面板（幂等） */
  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.scene.input.keyboard?.off('keydown-ESC', this.escHandler);
    this.root.destroy(true);
    if (this.pauseScene) {
      // 场景可能已被切走，resume 前确认仍在暂停中
      const sc = this.scene.scene.get(this.pauseScene);
      if (sc && this.scene.scene.isPaused(this.pauseScene)) this.scene.scene.resume(this.pauseScene);
    }
    this.onClose?.();
  }

  get isClosed(): boolean {
    return this.closed;
  }
}

/** 数字色 → CSS 字符串 */
export function colorToStr(c: number): string {
  return '#' + c.toString(16).padStart(6, '0');
}
