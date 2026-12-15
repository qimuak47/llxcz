/**
 * 坊市弹窗框体（普通坊市 / 特殊坊市共用）
 *
 * 背景：坊市是局内唯一还会「暂停游戏 + 弹一整屏」的界面，但两处实现都很朴素——
 *   普通坊市：纯黑 0.8 遮罩 + 一行带描边的标题 + 三张卡 + 两个带 backgroundColor 的 Text 按钮；
 *   特殊坊市：黑 0.9 遮罩 + 散落的卡片 + 带 backgroundColor 的按钮，
 *   两者标题位置、配色、按钮形态都不一致，且布局全部按「屏幕高度的百分比」写死，
 *   竖屏 420×800 下标题会跑到屏幕边缘、底部按钮压住卡片。
 *
 * 本模块只负责「框」这一层，沿用主菜单 / PanelFrame 已验证的视觉语言：
 *   外辉光 → 投影 → 竖向渐变主体 → 顶部薄高光 → 内外双描边 → 四角饰线 → 标题骑缝。
 * 内容由调用方塞进来，布局以**像素**计算（不再用 h * 0.35 这种比例），
 * 因此竖屏与横屏都只是「算出来的一组数字」，不存在两套写死的位置。
 *
 * 坐标系约定：坊市在 GameScene 内以**世界坐标**绘制（相机中心 = getCameraCenter()），
 * 所以这里的根容器固定放在 (0,0)，所有子对象直接用绝对坐标，
 * 这样 `root.destroy(true)` 仍能一次性清掉全部 UI，也不会与相机的 scroll 打架。
 */
import Phaser from 'phaser';
import { COLORS } from '../utils/colors';
import { UI_DEPTH } from '../utils/depth';
import { bakeArt } from '../utils/artCache';

const RADIUS = 16;

export interface ShopPanelConfig {
  cx: number;
  cy: number;
  /** 相机视野宽高（世界坐标，等于屏幕尺寸） */
  w: number;
  h: number;
  /** 面板高度（不传则按屏幕高度取一个上限）；宽度同理 */
  height?: number;
  width?: number;
  accent: number;
  title: string;
  subtitle?: string;
  /** 右上角币种（如「击杀 12」/「业值 340」） */
  currency?: string;
  portrait: boolean;
}

export interface ShopPanelHandle {
  root: Phaser.GameObjects.Container;
  width: number;
  height: number;
  halfW: number;
  halfH: number;
  /** 内容区上沿 / 下沿（绝对 y） */
  contentTop: number;
  contentBottom: number;
  /** 页脚按钮中心 y */
  footerY: number;
  add(...objs: Phaser.GameObjects.GameObject[]): void;
  setSubtitle(s: string): void;
  setCurrency(s: string): void;
  /** 页脚上方的浮动提示（自动淡出） */
  tip(scene: Phaser.Scene, msg: string): void;
}

/** 铜钱图标（白色烘焙，使用时 tint）：外圆 + 方孔 + 四道边 */
export function coinTexture(scene: Phaser.Scene): string {
  return bakeArt(scene, 'ui/coin', 48, (g, cx, cy) => {
    g.lineStyle(3, COLORS.WHITE, 0.95);
    g.strokeCircle(cx, cy, 17);
    g.fillStyle(COLORS.WHITE, 0.18);
    g.fillCircle(cx, cy, 17);
    g.lineStyle(1.4, COLORS.WHITE, 0.55);
    g.strokeCircle(cx, cy, 12.5);
    // 方孔
    g.fillStyle(0x000000, 0.85);
    g.fillRect(cx - 5.5, cy - 5.5, 11, 11);
    g.lineStyle(1.6, COLORS.WHITE, 0.9);
    g.strokeRect(cx - 5.5, cy - 5.5, 11, 11);
  });
}

/** 章节小标题：左侧一道竖线 + 文本，和卡片之间形成层次 */
export function createSectionTitle(
  scene: Phaser.Scene, x: number, y: number, text: string, accent: number,
): Phaser.GameObjects.Container {
  const g = scene.add.graphics();
  g.fillStyle(accent, 0.95);
  g.fillRoundedRect(0, -8, 3, 16, 1.5);
  const t = scene.add.text(9, 0, text, {
    fontFamily: 'Microsoft YaHei, sans-serif',
    fontSize: '13px',
    color: '#' + accent.toString(16).padStart(6, '0'),
    fontStyle: 'bold',
  }).setOrigin(0, 0.5);
  return scene.add.container(x, y, [g, t]);
}

/**
 * 段标行右侧的翻页器（`‹ 1/2 ›`）。
 *
 * 只有装不下时才由调用方创建 —— 它和段标同一行，不额外吃高度。
 * 命中区比字形大一圈：手机上 17px 的箭头直接点很难点中。
 */
export function createPager(
  scene: Phaser.Scene, rx: number, y: number,
  page: number, pageCount: number,
  onPrev: () => void, onNext: () => void,
): Phaser.GameObjects.Container {
  const container = scene.add.container(0, 0);
  const addBtn = (x: number, label: string, on: boolean, fn: () => void): void => {
    const txt = scene.add.text(x, y, label, {
      fontFamily: 'Microsoft YaHei, sans-serif',
      fontSize: '17px',
      color: on ? '#8fd6ff' : '#455a64',
      fontStyle: 'bold',
    }).setOrigin(0.5);
    container.add(txt);
    if (!on) return;
    const hit = scene.add.rectangle(x, y, 30, 28, COLORS.BLACK, 0)
      .setInteractive({ useHandCursor: true });
    hit.on('pointerdown', fn);
    container.add(hit);
  };
  addBtn(rx - 76, '‹', page > 0, onPrev);
  container.add(scene.add.text(rx - 44, y, `${page + 1}/${pageCount}`, {
    fontFamily: 'Microsoft YaHei, sans-serif',
    fontSize: '12px',
    color: '#90a4ae',
  }).setOrigin(0.5));
  addBtn(rx - 12, '›', page < pageCount - 1, onNext);
  return container;
}

export function createShopPanel(scene: Phaser.Scene, cfg: ShopPanelConfig): ShopPanelHandle {
  const { cx, cy, w, h, accent, portrait } = cfg;
  const margin = portrait ? 8 : 24;
  const width = Math.min(cfg.width ?? (portrait ? 430 : 900), w - margin * 2);
  const height = Math.min(cfg.height ?? (portrait ? 740 : 600), h - margin * 2);
  const halfW = width / 2;
  const halfH = height / 2;
  const left = cx - halfW;
  const top = cy - halfH;

  // 面板按**世界坐标**铺（以打开瞬间的相机中心为锚点）。
  // 不能改成 scrollFactor(0) + 屏幕坐标：本作相机是「画布超采样 + zoom=RENDER_SCALE」，
  // 屏幕空间对象会跟着 zoom 一起放大，DPR=2 的机器上面板会变成两倍大并溢出屏幕。
  // 面板不错位靠的是「打开弹窗时冻结相机」，见 GameScene.pauseForOverlay。
  const root = scene.add.container(0, 0).setDepth(UI_DEPTH.OVERLAY);

  // ===== 遮罩：压暗 + 轻微冷色，避免纯黑显得突兀 =====
  const mask = scene.add.rectangle(cx, cy, w, h, 0x03060d, portrait ? 0.88 : 0.84)
    .setInteractive();
  root.add(mask);
  // 面板四周的辉光（让框体"浮"在遮罩上）
  const halo = scene.add.graphics();
  halo.fillStyle(accent, 0.05);
  halo.fillRoundedRect(left - 6, top - 6, width + 12, height + 12, RADIUS + 6);
  root.add(halo);

  // ===== 框体 =====
  const frame = scene.add.graphics();
  // 投影
  frame.fillStyle(COLORS.BLACK, 0.55);
  frame.fillRoundedRect(left + 3, top + 7, width, height, RADIUS);
  // 主体：上亮下暗
  frame.fillGradientStyle(0x16213a, 0x16213a, 0x080d16, 0x080d16, 0.97, 0.97, 0.98, 0.98);
  frame.fillRoundedRect(left, top, width, height, RADIUS);
  // 顶部薄高光
  frame.fillStyle(COLORS.WHITE, 0.04);
  frame.fillRoundedRect(left, top, width, 58, RADIUS);
  // 标题带底色（比主体略亮一档，形成"招牌"）
  frame.fillStyle(accent, 0.06);
  frame.fillRoundedRect(left + 1, top + 1, width - 2, 46, RADIUS);
  // 内描边（提亮边缘，制造厚度）
  frame.lineStyle(1, COLORS.WHITE, 0.07);
  frame.strokeRoundedRect(left + 2, top + 2, width - 4, height - 4, RADIUS - 2);
  // 主描边
  frame.lineStyle(2, accent, 0.8);
  frame.strokeRoundedRect(left, top, width, height, RADIUS);
  // 标题带下沿分割线
  frame.lineStyle(1, accent, 0.3);
  frame.lineBetween(left + 14, top + 46, left + width - 14, top + 46);
  // 四角饰线
  const cl = 20;
  frame.lineStyle(2, accent, 0.8);
  for (const [px, py, sx, sy] of [
    [left, top, 1, 1], [left + width, top, -1, 1],
    [left, top + height, 1, -1], [left + width, top + height, -1, -1],
  ] as number[][]) {
    frame.beginPath();
    frame.moveTo(px, py + cl * sy);
    frame.lineTo(px, py);
    frame.lineTo(px + cl * sx, py);
    frame.strokePath();
  }
  root.add(frame);

  // ===== 标题骑缝（压在标题带上沿） =====
  const titleFontSize = portrait ? 20 : 24;
  const title = scene.add.text(cx, top + 24, cfg.title, {
    fontFamily: 'Microsoft YaHei, sans-serif',
    fontSize: `${titleFontSize}px`,
    color: '#' + accent.toString(16).padStart(6, '0'),
    fontStyle: 'bold',
  }).setOrigin(0.5);
  const plaqueW = Math.min(width - 80, title.width + 56);
  const plaque = scene.add.graphics();
  plaque.fillStyle(0x0a1220, 0.98);
  plaque.fillRoundedRect(cx - plaqueW / 2, top + 8, plaqueW, 32, 9);
  plaque.lineStyle(1.2, accent, 0.55);
  plaque.strokeRoundedRect(cx - plaqueW / 2, top + 8, plaqueW, 32, 9);
  plaque.fillStyle(accent, 0.9);
  for (const sx of [-1, 1]) {
    const dx = cx + sx * (plaqueW / 2);
    plaque.fillPoints([
      new Phaser.Geom.Point(dx - 4, top + 24),
      new Phaser.Geom.Point(dx, top + 20),
      new Phaser.Geom.Point(dx + 4, top + 24),
      new Phaser.Geom.Point(dx, top + 28),
    ], true);
  }
  root.add(plaque);
  root.add(title);

  // ===== 副标题（左）与币种（右）=====
  const subY = top + 64;
  const subtitle = scene.add.text(left + 16, subY, cfg.subtitle ?? '', {
    fontFamily: 'Microsoft YaHei, sans-serif',
    fontSize: '12px',
    color: '#90a4ae',
  }).setOrigin(0, 0.5);
  root.add(subtitle);

  const coin = scene.add.image(0, subY, coinTexture(scene)).setDisplaySize(18, 18).setTint(accent);
  const currencyText = scene.add.text(0, subY, cfg.currency ?? '', {
    fontFamily: 'Microsoft YaHei, sans-serif',
    fontSize: '14px',
    color: '#' + accent.toString(16).padStart(6, '0'),
    fontStyle: 'bold',
  }).setOrigin(0, 0.5);
  const chipW = cfg.currency ? currencyText.width + 40 : 0;
  const chip = scene.add.graphics();
  if (cfg.currency) {
    const cxp = left + width - 14 - chipW / 2;
    chip.fillStyle(accent, 0.14);
    chip.fillRoundedRect(cxp - chipW / 2, subY - 13, chipW, 26, 13);
    chip.lineStyle(1.2, accent, 0.55);
    chip.strokeRoundedRect(cxp - chipW / 2, subY - 13, chipW, 26, 13);
    coin.setPosition(cxp - chipW / 2 + 15, subY);
    currencyText.setPosition(cxp - chipW / 2 + 27, subY);
  } else {
    coin.setVisible(false);
    currencyText.setVisible(false);
  }
  root.add(chip);
  root.add(coin);
  root.add(currencyText);

  // ===== 页脚 =====
  const footerH = portrait ? 62 : 70;
  const footerY = top + height - footerH / 2 - 6;
  const footLine = scene.add.graphics();
  footLine.lineStyle(1, accent, 0.22);
  footLine.lineBetween(left + 14, top + height - footerH, left + width - 14, top + height - footerH);
  root.add(footLine);

  const contentTop = subY + 24;
  const contentBottom = top + height - footerH - 8;

  /**
   * 页面内的浮动提示（「灵钱不足：需要 X，当前 Y」）。
   *
   * 两个坑：
   *   1) **被卡片压住**：Container 的子对象只按插入顺序渲染，`setDepth` 对它们无效。
   *      提示若一开始就 add 进 root，后加的卡片永远盖在它上面，手机上只剩一条红边。
   *      做法：提示的图元常驻 root，每次显示时先 remove 再 add —— 重新入列即排到最后，
   *      自然画在所有卡片与页脚按钮之上（不依赖 depth）。
   *   2) **贴到页脚分割线上**：原来锚在 `contentBottom - 4`，字的下半截压着页脚线；
   *      改成上移 18px，并配一块深色胶囊底，长文案也读得清。
   */
  const tipY = contentBottom - 26;
  const tipText = scene.add.text(cx, tipY, '', {
    fontFamily: 'Microsoft YaHei, sans-serif',
    fontStyle: 'bold',
    fontSize: '13px',
    color: '#ff8a80',
    align: 'center',
    wordWrap: { width: Math.max(120, width - 56), useAdvancedWrap: true },
  }).setOrigin(0.5).setVisible(false);
  const tipBg = scene.add.graphics().setVisible(false);
  /** 提示的淡出计时器：连点时先撤旧的，避免两段动画叠在一起抢 alpha */
  let tipTimer: Phaser.Time.TimerEvent | undefined;
  root.add(tipBg);
  root.add(tipText);
  return {
    root,
    width,
    height,
    halfW,
    halfH,
    contentTop,
    contentBottom,
    footerY,
    add: (...objs) => { root.add(objs); },
    setSubtitle: (s: string) => subtitle.setText(s),
    setCurrency: (s: string) => currencyText.setText(s),
    tip: (sc: Phaser.Scene, msg: string) => {
      tipText.setText(msg);
      const bw = tipText.width + 26;
      const bh = tipText.height + 12;
      tipBg.clear();
      tipBg.fillStyle(0x0a1220, 0.96);
      tipBg.fillRoundedRect(cx - bw / 2, tipY - bh / 2, bw, bh, bh / 2);
      tipBg.lineStyle(1.2, 0xff8a80, 0.6);
      tipBg.strokeRoundedRect(cx - bw / 2, tipY - bh / 2, bw, bh, bh / 2);
      // 重新入列 = 排到 root 子列表最后 = 画在卡片与按钮之上
      root.remove(tipBg);
      root.remove(tipText);
      root.add(tipBg);
      root.add(tipText);
      // 不用 tween：`tweens.add({targets:[a,b], alpha:0, delay})` 在这套面板里会出现
      // 「对象明明 alpha=1、visible=true，却整段不画」的怪象（实测杀掉补间立刻可见）。
      // 改成定时器两段式——先亮 1.15 秒，再淡出 0.42 秒，行为可预期。
      tipTimer?.remove();
      tipBg.setVisible(true).setAlpha(1);
      tipText.setVisible(true).setAlpha(1);
      tipTimer = sc.time.delayedCall(1150, () => {
        if (!tipBg.active || !tipText.active) return;
        sc.tweens.add({
          targets: [tipBg, tipText],
          alpha: 0,
          duration: 420,
          onComplete: () => {
            if (!tipBg.active || !tipText.active) return;
            tipBg.setVisible(false);
            tipText.setVisible(false);
          },
        });
      });
    },
  };
}

/**
 * 通用小按钮（坊市页脚用）。
 *
 * 与 ActionButton 的区别：ActionButton 是「主菜单级」的大按钮（带左右箭头与呼吸光晕），
 * 适合结算页；坊市页脚要在一行里并排两个，需要更紧凑的尺寸与更轻的视觉重量。
 */
export interface ShopButtonHandle {
  container: Phaser.GameObjects.Container;
  setLabel(text: string): void;
}

export function createShopButton(
  scene: Phaser.Scene, x: number, y: number, cfg: {
    label: string; width: number; height?: number; color: number;
    primary?: boolean; fontSize?: number; onClick: () => void;
  },
): ShopButtonHandle {
  const BW = cfg.width;
  const BH = cfg.height ?? 42;
  const r = 9;
  const hw = BW / 2;
  const hh = BH / 2;
  const color = cfg.color;

  const container = scene.add.container(x, y).setDepth(UI_DEPTH.OVERLAY_2);
  const g = scene.add.graphics();
  let hovered = false;

  const paint = (): void => {
    g.clear();
    if (cfg.primary) {
      g.fillStyle(color, hovered ? 0.26 : 0.14);
      g.fillRoundedRect(-hw - 3, -hh - 3, BW + 6, BH + 6, r + 3);
    }
    g.fillStyle(COLORS.BLACK, 0.35);
    g.fillRoundedRect(-hw, -hh + 3, BW, BH, r);
    g.fillStyle(color, hovered ? 0.34 : 0.2);
    g.fillRoundedRect(-hw, -hh, BW, BH, r);
    g.fillStyle(COLORS.WHITE, hovered ? 0.1 : 0.06);
    g.fillRoundedRect(-hw, -hh, BW, BH * 0.45, r);
    g.lineStyle(hovered ? 2 : 1.4, color, hovered ? 1 : 0.75);
    g.strokeRoundedRect(-hw, -hh, BW, BH, r);
    // 两端短饰线
    g.lineStyle(2, color, hovered ? 0.9 : 0.45);
    for (const sx of [-1, 1]) {
      g.beginPath();
      g.moveTo(sx * hw, -6);
      g.lineTo(sx * hw, 6);
      g.strokePath();
    }
  };
  paint();

  const label = scene.add.text(0, 0, cfg.label, {
    fontFamily: 'Microsoft YaHei, sans-serif',
    fontSize: `${cfg.fontSize ?? 16}px`,
    color: '#ffffff',
    fontStyle: 'bold',
  }).setOrigin(0.5);

  const hit = scene.add.rectangle(0, 0, BW, BH, COLORS.BLACK, 0).setInteractive({ useHandCursor: true });
  container.add([g, label, hit]);

  hit.on('pointerover', () => { hovered = true; paint(); });
  hit.on('pointerout', () => { hovered = false; paint(); });
  hit.on('pointerdown', () => {
    container.setScale(0.95);
    scene.tweens.add({ targets: container, scale: 1, duration: 130, ease: 'Back.easeOut' });
    cfg.onClick();
  });

  return { container, setLabel: (t: string) => label.setText(t) };
}
