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
import {
  CINE_GOLD, CINE_GOLD_HEX, CINE_IVORY, paintChamfer,
} from './CinematicStyle';
import { createStelePanelBackdrop } from './StelePanel';
import { FONT_SANS } from './LacquerStyle';
import { HUD_SERIF } from './HudBeautify';

/** 切角尺寸：与 PanelFrame / 主菜单一致 */
const CUT = 14;

/** 坊市页脚按钮默认高度（触屏建议 ≥44px，批次 G） */
export const SHOP_BUTTON_DEFAULT_H = 44;
/** 坊市页脚带高度：竖屏由 62 提到 66 以容纳 44px 按钮并保留上下留白 */
export function shopFooterHeight(portrait: boolean): number {
  return portrait ? 66 : 70;
}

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
  /** 标题文字色（默认 accent；蓝坊可传暖金以免整框荧光青） */
  titleColor?: string;
  /** 币种小签描边与图标色（默认 accent） */
  currencyColorHex?: number;
  /** 币种文字色（默认 accent） */
  currencyColor?: string;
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
  // 段标题：一根主题色短竖条 + 象牙白标题 + 右侧一道收尾细线，
  // 与面板标题「accent 大字 + 两侧金线」同谱系，但小一号、不抢主标题。
  const g = scene.add.graphics();
  g.fillStyle(accent, 0.85);
  g.fillRect(0, -7, 2, 14);
  const label = scene.add.text(9, 0, text, {
    fontFamily: FONT_SANS,
    fontSize: '12px',
    color: CINE_IVORY,
    fontStyle: 'bold',
  }).setOrigin(0, 0.5);
  g.lineStyle(1, CINE_GOLD_HEX, 0.14);
  g.lineBetween(12 + label.width + 8, 0, 12 + label.width + 88, 0);
  const t = label;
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
      fontFamily: FONT_SANS,
      fontSize: '17px',
      color: on ? CINE_GOLD : '#686d68',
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
    fontFamily: FONT_SANS,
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

  // ===== 遮罩：与三选一 / 面板同一个近黑底，不用冷蓝 =====
  const mask = scene.add.rectangle(cx, cy, w, h, 0x020405, portrait ? 0.88 : 0.86)
    .setInteractive();
  root.add(mask);

  // ===== 框体：石碑材质（与属性 / 法宝 / 统计 / 灵宝四个面板同一套，v1.2.34）=====
  // 以前这里是近黑墨底 + 切角金线，框是旧的、里面的卡是石碑，两套材质打架。
  // 三种坊市（普通黄 / 特殊红 / 自选蓝）仍靠 accent 区分：雾与裂缝光用它，
  // 另外保留「顶部发丝 + 左侧竖条 + 标题 + 币种」四处，够认，不破坏材质统一。
  const backdrop = createStelePanelBackdrop(scene, Math.round(width), Math.round(height), accent);
  for (const part of backdrop.parts) {
    (part as Phaser.GameObjects.Image).setPosition(cx, cy);
    root.add(part);
  }
  // 循环补间跟着框体一起销毁，否则会一直挂在已销毁的对象上
  root.once(Phaser.GameObjects.Events.DESTROY, () => backdrop.dispose());

  const frame = scene.add.graphics();
  // 顶部品阶色发丝（石板边缘是崩口，往里收 4px 才落在石面上）
  frame.fillStyle(accent, 0.6);
  frame.fillRect(left + CUT, top + 4, width - CUT * 2, 1.6);
  // 左侧竖条
  frame.fillStyle(accent, 0.36);
  frame.fillRect(left + 4, top + CUT + 10, 1.6, height - CUT * 2 - 20);
  // 标题带下沿的细分隔（金线，不用主题色，避免三色框各画一条）
  frame.lineStyle(1, CINE_GOLD_HEX, 0.16);
  frame.lineBetween(left + 16, top + 52, left + width - 16, top + 52);
  root.add(frame);

  // ===== 标题：主题色大字 + 两侧金细线（不再是圆角招牌） =====
  const titleFontSize = portrait ? 20 : 23;
  const title = scene.add.text(cx, top + 26, cfg.title, {
    fontFamily: HUD_SERIF,
    fontSize: `${titleFontSize}px`,
    color: cfg.titleColor ?? '#' + accent.toString(16).padStart(6, '0'),
    fontStyle: 'bold',
  }).setOrigin(0.5);
  const ornaments = scene.add.graphics();
  const gapp = title.width / 2 + 16;
  for (const sx of [-1, 1]) {
    const from = cx + sx * gapp;
    const to = cx + sx * (halfW - 34);
    ornaments.lineStyle(1, CINE_GOLD_HEX, 0.26);
    ornaments.lineBetween(from, top + 26, to, top + 26);
    ornaments.fillStyle(accent, 0.75);
    ornaments.fillPoints([
      new Phaser.Geom.Point(to - sx * 3, top + 23.4),
      new Phaser.Geom.Point(to, top + 26),
      new Phaser.Geom.Point(to - sx * 3, top + 28.6),
      new Phaser.Geom.Point(to - sx * 6, top + 26),
    ], true);
  }
  root.add(ornaments);
  root.add(title);

  // ===== 副标题（左）与币种（右）=====
  // 64：保持与旧版一致 —— 下游各坊市的「内容区从 subY+24 起」是硬编码的，动它会顶到页脚
  const subY = top + 64;
  const subtitle = scene.add.text(left + 18, subY, cfg.subtitle ?? '', {
    fontFamily: FONT_SANS,
    fontSize: '12px',
    color: '#cfc6b4',
  }).setOrigin(0, 0.5);
  root.add(subtitle);

  const currencyTone = cfg.currencyColorHex ?? accent;
  const coin = scene.add.image(0, subY, coinTexture(scene)).setDisplaySize(16, 16).setTint(currencyTone);
  const currencyText = scene.add.text(0, subY, cfg.currency ?? '', {
    fontFamily: FONT_SANS,
    fontSize: '14px',
    color: cfg.currencyColor ?? '#' + currencyTone.toString(16).padStart(6, '0'),
    fontStyle: 'bold',
  }).setOrigin(0, 0.5);
  const chipW = cfg.currency ? currencyText.width + 38 : 0;
  const chip = scene.add.graphics();
  if (cfg.currency) {
    // 币种小签：窄切角，不用药丸圆角
    const cxp = left + width - 16 - chipW / 2;
    const chipX = cxp - chipW / 2;
    const chipY = subY - 12;
    const chipH = 24;
    const cutC = 5;
    chip.fillStyle(currencyTone, 0.1);
    chip.beginPath();
    chip.moveTo(chipX + cutC, chipY);
    chip.lineTo(chipX + chipW, chipY);
    chip.lineTo(chipX + chipW, chipY + chipH - cutC);
    chip.lineTo(chipX + chipW - cutC, chipY + chipH);
    chip.lineTo(chipX, chipY + chipH);
    chip.lineTo(chipX, chipY + cutC);
    chip.closePath();
    chip.fillPath();
    chip.lineStyle(1, currencyTone, 0.45);
    chip.strokePath();
    coin.setPosition(chipX + 14, subY);
    currencyText.setPosition(chipX + 25, subY);
  } else {
    coin.setVisible(false);
    currencyText.setVisible(false);
  }
  root.add(chip);
  root.add(coin);
  root.add(currencyText);

  // ===== 页脚 =====
  const footerH = shopFooterHeight(portrait);
  const footerY = top + height - footerH / 2 - 6;
  const footLine = scene.add.graphics();
  footLine.lineStyle(1, CINE_GOLD_HEX, 0.16);
  footLine.lineBetween(left + 16, top + height - footerH, left + width - 16, top + height - footerH);
  root.add(footLine);

  const contentTop = subY + 24;
  const contentBottom = top + height - footerH - 8;

  // 货架凹槽：内容区压一层更深的墨，卡片才浮得起来。
  // v1.2.34 框体换成石碑后，这层从 0.72 降到 0.5：既保住「凹槽」的层次，又让石纹透出来，
  // 否则一整块近黑墨板会把石碑材质盖掉，等于白换。
  const well = scene.add.graphics();
  paintChamfer(well, left + 14, contentTop - 10, width - 28, contentBottom - contentTop + 14, {
    cut: 10, fill: 0x04070a, fillAlpha: 0.5, stroke: CINE_GOLD_HEX, strokeAlpha: 0.1,
    lineWidth: 1, shadow: false,
  });
  root.add(well);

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
    fontFamily: FONT_SANS,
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
      paintChamfer(tipBg, cx - bw / 2, tipY - bh / 2, bw, bh, {
        cut: 6, fill: 0x1a0f10, fillAlpha: 0.97, stroke: 0xff8a80, strokeAlpha: 0.65,
        lineWidth: 1, shadow: false,
      });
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
  const BH = cfg.height ?? SHOP_BUTTON_DEFAULT_H;
  const hw = BW / 2;
  const hh = BH / 2;
  const color = cfg.color;

  const container = scene.add.container(x, y).setDepth(UI_DEPTH.OVERLAY_2);
  const g = scene.add.graphics();
  let hovered = false;

  // 电影风小钮：切角墨板 + 主题色细描边；primary 也只是把底压得更实一档，
  // 不再用「发光圆角蓝块」—— 那套亮色按钮在暗金框里像贴纸。
  const paint = (): void => {
    g.clear();
    paintChamfer(g, -hw, -hh, BW, BH, {
      cut: 7,
      fill: hovered ? 0x1d1813 : (cfg.primary ? 0x171310 : 0x0f1416),
      fillAlpha: hovered ? 0.98 : 0.9,
      stroke: color,
      strokeAlpha: hovered ? 0.95 : 0.5,
      lineWidth: hovered ? 1.5 : 1,
      shadow: false,
    });
    // 左端短竖条统一暖金：不再跟按钮描边跑出蓝、绿灰、金三种杂色竖线
    g.fillStyle(CINE_GOLD_HEX, hovered ? 1 : 0.72);
    g.fillRect(-hw + 1.4, -BH / 2 + 8, 1.8, BH - 16);
  };
  paint();

  const label = scene.add.text(2, 0, cfg.label, {
    fontFamily: FONT_SANS,
    fontSize: `${cfg.fontSize ?? 16}px`,
    color: CINE_IVORY,
    fontStyle: 'normal',
  }).setOrigin(0.5);

  const hit = scene.add.rectangle(0, 0, BW, BH, COLORS.BLACK, 0).setInteractive({ useHandCursor: true });
  container.add([g, label, hit]);

  hit.on('pointerover', () => { hovered = true; paint(); label.setColor('#fff0c8'); });
  hit.on('pointerout', () => { hovered = false; paint(); label.setColor(CINE_IVORY); });
  hit.on('pointerdown', () => {
    container.setScale(0.95);
    scene.tweens.add({ targets: container, scale: 1, duration: 130, ease: 'Back.easeOut' });
    cfg.onClick();
  });

  return { container, setLabel: (t: string) => label.setText(t) };
}
