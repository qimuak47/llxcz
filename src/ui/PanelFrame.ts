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
import {
  CINE_DIM, CINE_GOLD_HEX,
} from './CinematicStyle';
import {
  FONT_SANS, FONT_SERIF, PLATE_INK, PLATE_INK_HOVER, createLacquerPlate, traceChamfer,
} from './LacquerStyle';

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
  /**
   * 框体材质：默认 `ink`（切角墨板 + 金细线）；
   * `stele` = 石碑材质（石板 + 四角裂缝 + 主题色雾气），与三选一卡同一套材质。
   * 属性 / 法宝 / 伤害统计 / 先天灵宝四个面板用它。
   */
  material?: 'ink' | 'stele';
  /**
   * 石碑材质的雾 / 裂缝光主色，默认与 `color` 相同。
   * 伤害统计用它单独指定紫色：标题仍是原来的亮黄，只有雾与裂缝光换色。
   */
  steleColor?: number;
}

/** 标题带高度：标题文字骑在这条带的上下缝之间 */
const TITLE_BAND = 46;
/** 切角尺寸（左上 / 右下各切一刀，代替圆角） */
const CUT = 12;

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
  /** 副标题文本（存在时），宿主可动态改文案 */
  subtitleText?: Phaser.GameObjects.Text;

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
      this.mask = scene.add.rectangle(0, 0, W, H, 0x020405, opts.maskAlpha ?? 0.84).setInteractive();
      this.root.add(this.mask);
    }

    // ---- 框体 ----
    // v1.2.39：全部面板统一「玄墨金漆」切角漆板（与 HUD 名牌 / 坊市同款）。
    // `material: 'stele'` 保留在接口里兼容旧调用，但不再切换材质。
    const plate = createLacquerPlate(
      scene, 'panel', Math.round(this.width), Math.round(this.height), CUT, PLATE_INK,
    );
    this.root.add(plate);
    const accent = scene.add.graphics();
    this.drawAccent(accent);
    this.root.add(accent);

    // 面板主体挡板：吞掉落在面板空白处的点击。
    // 没有它的话，点面板内部（不是按钮/行）会穿透到下面的遮罩，把整个面板关掉。
    const bodyHit = scene.add.rectangle(0, 0, this.width, this.height, COLORS.BLACK, 0)
      .setInteractive();
    bodyHit.on('pointerdown', () => { /* 仅拦截，不处理 */ });
    this.root.add(bodyHit);

    // ---- 标题骑缝 ----
    // 标题沿用该面板的主题色（统计紫 / 灵宝红 / 法宝金 / 属性青），
    // 但取消圆角底板 —— 电影风里标题是「压在一条金细线上的字」，不是一块招牌。
    const titleY = -this.halfH + 26;
    const titleText = scene.add.text(0, titleY, opts.title, {
      fontFamily: FONT_SERIF,
      fontSize: '22px',
      color: colorToStr(this.color),
      fontStyle: 'bold',
    }).setOrigin(0.5);

    const ornaments = scene.add.graphics();
    const gap = titleText.width / 2 + 16;
    for (const sx of [-1, 1]) {
      const from = sx * gap;
      const to = sx * (this.halfW - 30);
      ornaments.lineStyle(1, CINE_GOLD_HEX, 0.26);
      ornaments.lineBetween(from, titleY, to, titleY);
      // 线头一颗小菱形，收口不秃
      ornaments.fillStyle(CINE_GOLD_HEX, 0.5);
      ornaments.fillPoints([
        new Phaser.Geom.Point(to - sx * 3, titleY - 2.6),
        new Phaser.Geom.Point(to, titleY),
        new Phaser.Geom.Point(to - sx * 3, titleY + 2.6),
        new Phaser.Geom.Point(to - sx * 6, titleY),
      ], true);
    }
    this.root.add(ornaments);
    this.root.add(titleText);

    if (opts.subtitle) {
      this.subtitleText = scene.add.text(0, -this.halfH + TITLE_BAND + 8, opts.subtitle, {
        fontFamily: FONT_SANS,
        fontSize: '12px',
        color: '#9b9b94',
      }).setOrigin(0.5);
      this.root.add(this.subtitleText);
    }

    // ---- 关闭按钮（右上角切角小漆章 X，与漆板语言一致）----
    if (this.closable) {
      const cx = this.halfW - 28;
      const cy = -this.halfH + 26;
      const CLOSE_SIZE = 24;
      const closeG = scene.add.graphics();
      const paintClose = (hover: boolean): void => {
        closeG.clear();
        closeG.fillStyle(hover ? 0x3a2f20 : 0x14191b, hover ? 0.98 : 0.92);
        traceChamfer(closeG, CLOSE_SIZE, CLOSE_SIZE, 5, cx, cy);
        closeG.fillPath();
        closeG.lineStyle(hover ? 1.4 : 1, hover ? CINE_GOLD_HEX : 0xa98648, hover ? 0.95 : 0.55);
        traceChamfer(closeG, CLOSE_SIZE, CLOSE_SIZE, 5, cx, cy);
        closeG.strokePath();
        // X
        closeG.lineStyle(1.8, hover ? 0xf0d49a : 0xd8c7a4, hover ? 1 : 0.85);
        closeG.beginPath();
        closeG.moveTo(cx - 4, cy - 4);
        closeG.lineTo(cx + 4, cy + 4);
        closeG.moveTo(cx + 4, cy - 4);
        closeG.lineTo(cx - 4, cy + 4);
        closeG.strokePath();
      };
      paintClose(false);
      this.root.add(closeG);
      const closeHit = scene.add.rectangle(cx, cy, 32, 32, COLORS.BLACK, 0)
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
        fontFamily: FONT_SANS,
        fontSize: '11px',
        color: CINE_DIM,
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

  /**
   * 主题色装饰：顶部一道发丝 + 左侧一条竖条（漆板本体已烘焙金边 / 内金线）。
   * 主题色只留在这两处与标题上，保留四个面板各自的身份色而不破坏统一框体。
   */
  private drawAccent(g: Phaser.GameObjects.Graphics): void {
    const hw = this.halfW;
    const hh = this.halfH;
    const w = this.width;
    const h = this.height;
    // 顶部主题色发丝（只到切角为止）
    g.fillStyle(this.color, 0.55);
    g.fillRect(-hw + CUT, -hh + 2, w - CUT * 2, 1.5);
    // 左侧主题色竖条
    g.fillStyle(this.color, 0.42);
    g.fillRect(-hw + 1.8, -hh + CUT + 10, 1.8, h - CUT * 2 - 20);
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
