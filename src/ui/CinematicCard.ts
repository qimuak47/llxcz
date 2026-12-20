/**
 * 电影风 UI 原件（卡片 / 按钮 / 分隔线）。
 *
 * 视觉语言全部来自 `CinematicMenuScene`（主菜单）：近黑底、切角（不是圆角）板、
 * 1px 暖金细线、左侧竖条强调、Georgia 小字号英文注脚、极缓的入场与 hover。
 *
 * 为什么单独成文件：三选一弹层（境界突破 / 天劫馈赠）原先直接用 `UpgradeCard` 的
 * 圆角亮蓝卡，与主菜单是两套语言 —— 一套冷蓝糖果、一套暗金电影。把「电影风」的
 * 画法收口在这里，之后任何弹层要换风格只改这一处，不会再出现第三种观感。
 */
import Phaser from 'phaser';
import { Upgrade } from '../systems/UpgradeSystem';
import { upgradeIcon } from './UpgradeIcon';
import { rarityLabel, stackText } from './UpgradeTier';
import { wrapByChars } from '../utils/format';
import { bakeCanvasTexture } from '../utils/artCache';
import { RENDER_SCALE } from '../utils/render';
import {
  FONT_SANS, FONT_SERIF, PLATE_INK, PLATE_INK_HOVER, PLATE_PAD,
  chamferPath, lacquerPlateKey, traceChamfer,
} from './LacquerStyle';
import {
  STELE_TUNING, STELE_PANEL_TUNING, STELE_ART_VERSION, STELE_SHADOW_PAD,
  buildSteleLayers, buildPanelLayers, drawStoneLayer, drawCrackGlowLayer, drawMistLayer,
  steleDrawOpt, stelePanelOpt, steleBaseVerts, muteColor,
} from './SteleArt';

/** 主菜单同一套色值（改这里之前先看 CinematicMenuScene 顶部常量） */
export const CINE = {
  ivory: '#e8e0cf',
  brightIvory: '#fff0c8',
  muted: '#9b9b94',
  dim: '#737974',
  faint: '#686d68',
  gold: '#c9a86a',
  brightGold: '#f0d49a',
} as const;

const PLATE = 0x0c1215;
const PLATE_HOVER = 0x131b1e;
const LINE = 0x8f8979;
const LINE_GOLD = 0xd3b170;
const ACCENT = 0xa9a391;

/** 品阶的**电影风**配色：比原卡的低饱和一档，避免在暗金底上跳成塑料色 */
export function cineRarityColor(upg: Upgrade): number {
  if (upg.rarity === 'epic') {
    return upg.maxStacks > 0 && upg.maxStacks <= 4 ? 0xb79bd6 : LINE_GOLD;
  }
  return upg.rarity === 'rare' ? 0x8fb3bd : ACCENT;
}

/** 切角矩形路径：左上、右下各切一刀（主菜单按钮的做法，不做圆角） */
export function notchRect(
  g: Phaser.GameObjects.Graphics, w: number, h: number, cut: number,
): void {
  const hw = w / 2;
  const hh = h / 2;
  g.beginPath();
  g.moveTo(-hw + cut, -hh);
  g.lineTo(hw, -hh);
  g.lineTo(hw, hh - cut);
  g.lineTo(hw - cut, hh);
  g.lineTo(-hw, hh);
  g.lineTo(-hw, -hh + cut);
  g.closePath();
}

/** 小菱形（分隔线上的装饰点） */
export function diamond(
  g: Phaser.GameObjects.Graphics, x: number, y: number, r: number, color: number, alpha = 1,
): void {
  g.fillStyle(color, alpha);
  g.fillPoints([
    new Phaser.Geom.Point(x, y - r),
    new Phaser.Geom.Point(x + r, y),
    new Phaser.Geom.Point(x, y + r),
    new Phaser.Geom.Point(x - r, y),
  ], true);
}

/** 细装饰线：一条 1px 金线，左端接一颗小菱形（主菜单标题下的那道） */
export function cineRule(
  scene: Phaser.Scene, x: number, y: number, width: number, alpha = 0.2,
): Phaser.GameObjects.Graphics {
  const g = scene.add.graphics();
  g.lineStyle(1, 0xc9a86a, alpha);
  g.lineBetween(x, y, x + width, y);
  diamond(g, x - 5, y, 2.6, 0xc9a86a, alpha + 0.25);
  return g;
}

/**
 * 电影风三选一竖卡。
 *
 * 与旧卡的区别不只是配色：旧卡是「色块 + 大色条 + 圆角」，一张卡自己就是一块招牌；
 * 新卡是「暗板 + 一条发丝线 + 一个品阶菱形」，靠留白和字距立气质 —— 三张并排时
 * 注意力落在名字上，而不是三种颜色的方块上。
 */
export interface CineCardConfig {
  x: number;
  y: number;
  w: number;
  h: number;
  upg: Upgrade;
  taken?: number;
  index?: number;
  depth?: number;
  /** 默认 true：石碑材质；传 false 退回旧的电影风暗板（留作退路） */
  stele?: boolean;
}

interface SteleTextures {
  stone: string;
  crack: string;
  mist: string;
}

/**
 * 烘焙一张石碑卡的三层纹理（石板 / 裂缝光 / 雾气）。
 *
 * 尺寸与坐标：三层各自带自己的留白 —— 石板只要投影那点，裂缝光裁在碑形内不需要留白，
 * 雾气要 `mistPad`。纹理按「尺寸 + 变体 + 超采样 + 品阶色」缓存，同款只烘一次。
 *
 * 雾气固定 1× 烘：它全是柔光梯度，2× 看不出差别，却要多占 3 倍纹理内存。
 */
function bakeStele(
  scene: Phaser.Scene, w: number, h: number, tint: number, variant: number, mp: number,
  style: 'card' | 'panel',
): SteleTextures {
  const ss = RENDER_SCALE >= 2 ? 2 : 1;
  const panel = style === 'panel';
  // 行卡 / 货架卡走「面板档」：石板更暗、裂缝贴边且更淡，正文压得住
  const layers = panel ? buildPanelLayers(w, h, variant, mp) : buildSteleLayers(w, h, variant, mp);
  const opt = panel ? stelePanelOpt(tint, ss) : steleDrawOpt(tint, ss);
  const mistOpt = panel
    ? { ...opt, s: 1, color: muteColor(tint, STELE_PANEL_TUNING.mistDesat) }
    : { ...opt, s: 1 };
  // 雾区宽度与材质档位都进 key：同一尺寸的卡不能共用纹理
  const base = `stele/${STELE_ART_VERSION}/${w}x${h}/v${variant}/s${ss}/m${mp}/${style}`;
  const sp = STELE_SHADOW_PAD;
  const hex = tint.toString(16).padStart(6, '0');

  const stone = bakeCanvasTexture(
    scene, `${base}/stone`,
    Math.round((w + sp * 2) * ss), Math.round((h + sp * 2) * ss),
    (ctx) => {
      ctx.scale(ss, ss);
      ctx.translate(sp, sp);
      drawStoneLayer(ctx, w, h, layers, opt);
    },
  );
  const crack = bakeCanvasTexture(
    scene, `${base}/crack-${hex}`,
    Math.round(w * ss), Math.round(h * ss),
    (ctx) => {
      ctx.scale(ss, ss);
      drawCrackGlowLayer(ctx, w, h, layers, opt);
    },
  );
  const mist = bakeCanvasTexture(
    scene, `${base}/mist-${hex}`,
    Math.round(w + mp * 2), Math.round(h + mp * 2),
    (ctx) => {
      ctx.translate(mp, mp);
      drawMistLayer(ctx, w, h, layers, mistOpt);
    },
  );
  return { stone, crack, mist };
}

/**
 * 一张石碑卡的**材质层**（雾 / 石板 / 裂缝光 / hover 补光），与内容层解耦。
 *
 * 三选一卡与天意馈赠卡共用这一份：两处都要「石碑 + 裂缝光 + 品阶雾」，
 * 各写一遍就会在调参时漏掉一处。
 */
export interface SteleBackdrop {
  /** 按顺序加进卡片容器：雾气容器 → 石板 → 裂缝光 → hover 补光层 */
  parts: Phaser.GameObjects.GameObject[];
  /** hover 开关：雾往外涨一圈 + 裂缝光再亮一层（不动石板本身） */
  setHover(on: boolean): void;
  /** 卡片销毁时调用：停掉循环补间，否则会一直挂在已销毁的对象上 */
  dispose(): void;
}

/** 漆板卡外圈的品阶 / 五行色柔光（替代石碑卡的雾，缓存烘焙） */
function bakeLacquerHalo(
  scene: Phaser.Scene, w: number, h: number, tint: number, style: 'card' | 'panel',
): string {
  const pad = 24;
  const ss = RENDER_SCALE >= 2 ? 2 : 1;
  const cut = w >= 100 ? 12 : 8;
  const css = '#' + tint.toString(16).padStart(6, '0');
  return bakeCanvasTexture(
    scene, `lacquer/halo/${w}x${h}/${tint.toString(16)}/${style}/${ss}`,
    Math.round((w + pad * 2) * ss), Math.round((h + pad * 2) * ss),
    (ctx) => {
      ctx.scale(ss, ss);
      ctx.translate(pad, pad);
      ctx.save();
      ctx.shadowColor = css;
      ctx.shadowBlur = style === 'card' ? 16 : 11;
      ctx.fillStyle = css + '44';
      chamferPath(ctx, 4, 4, w - 8, h - 8, cut);
      ctx.fill();
      ctx.fill();
      ctx.restore();
    },
  );
}

/**
 * 卡片材质层（v1.2.39 · 玄墨金漆）：切角墨漆板 + 金边 + 品阶/五行色柔光与饰线。
 * 调用方 API 与旧石碑材质完全一致（parts / setHover / dispose），
 * 三选一、天劫馈赠、坊市货牌、红坊行卡共用这一份，保证同屏只有一种材质语言。
 */
export function createSteleBackdrop(
  scene: Phaser.Scene, w: number, h: number, tint: number, _index: number,
  opts: { mistPad?: number; style?: 'card' | 'panel' } = {},
): SteleBackdrop {
  const style = opts.style ?? 'card';
  const cut = w >= 100 ? 12 : 8;
  const HALO_PAD = 24;
  const haloKey = bakeLacquerHalo(scene, w, h, tint, style);
  const halo = scene.add.image(0, 0, haloKey).setDisplaySize(w + HALO_PAD * 2, h + HALO_PAD * 2);
  const keyNormal = lacquerPlateKey(scene, `card-${style}`, w, h, cut, PLATE_INK);
  const keyHover = lacquerPlateKey(scene, `card-${style}`, w, h, cut, PLATE_INK_HOVER);
  const plate = scene.add.image(0, 0, keyNormal).setDisplaySize(w + PLATE_PAD * 2, h + PLATE_PAD * 2);

  // 顶部一道品阶/五行色发丝 + 左侧同色细竖条（与弹窗主题色装饰同一处口径）
  const accent = scene.add.graphics();
  accent.fillStyle(tint, 0.62);
  accent.fillRect(-w / 2 + cut, -h / 2 + 2.2, w - cut * 2, 1.6);
  accent.fillStyle(tint, 0.3);
  accent.fillRect(-w / 2 + 2.2, -h / 2 + cut + 10, 1.8, h - cut * 2 - 20);

  // hover 补光：沿切角轮廓描一圈亮金细线（不重绘板面）
  const hoverLine = scene.add.graphics().setAlpha(0);
  hoverLine.lineStyle(1.4, 0xf0d49a, 0.72);
  traceChamfer(hoverLine, w - 3, h - 3, Math.max(2, cut - 1));
  hoverLine.strokePath();

  let hoverHalo: Phaser.Tweens.Tween | undefined;
  let hoverScale: Phaser.Tweens.Tween | undefined;
  const stopHover = (): void => {
    hoverHalo?.stop();
    hoverScale?.stop();
    hoverHalo = undefined;
    hoverScale = undefined;
  };

  return {
    parts: [halo, plate, accent, hoverLine],
    setHover(on: boolean): void {
      stopHover();
      plate.setTexture(on ? keyHover : keyNormal);
      hoverHalo = scene.tweens.add({
        targets: hoverLine, alpha: on ? 1 : 0, duration: on ? 120 : 150,
      });
      hoverScale = scene.tweens.add({
        targets: halo, alpha: on ? 1 : 0.72, duration: on ? 140 : 170,
      });
    },
    dispose(): void {
      stopHover();
    },
  };
}

/** 石碑卡上的文字：石面比旧暗板亮一档，字要自带一层极淡的刻痕阴影才压得住 */
export const STELE_TEXT_SHADOW = {
  offsetX: 0, offsetY: 1, color: 'rgba(0,0,0,0.55)', blur: 0, fill: true,
} as const;

export function createCineCard(
  scene: Phaser.Scene, cfg: CineCardConfig,
): Phaser.GameObjects.Container {
  const { x, y, upg } = cfg;
  const w = Math.round(cfg.w);
  const h = Math.round(cfg.h);
  const taken = cfg.taken ?? 0;
  const index = cfg.index ?? 0;
  const tint = cineRarityColor(upg);
  const isSmall = h < 250;
  const stele = cfg.stele !== false;

  const children: Phaser.GameObjects.GameObject[] = [];
  let backdrop: SteleBackdrop | null = null;
  let plate: Phaser.GameObjects.Graphics | null = null;
  let paintPlate: (() => void) | null = null;
  let hovered = false;

  if (stele) {
    backdrop = createSteleBackdrop(scene, w, h, tint, index);
    children.push(...backdrop.parts);
  } else {
    plate = scene.add.graphics();
    paintPlate = (): void => {
      if (!plate) return;
      plate.clear();
      // 投影：比旧卡更轻，电影风靠对比不靠阴影堆体积
      plate.fillStyle(0x000000, 0.45);
      notchRect(plate, w + 6, h + 6, 10);
      plate.fillPath();
      // 板面
      plate.fillStyle(hovered ? PLATE_HOVER : PLATE, hovered ? 0.98 : 0.94);
      notchRect(plate, w, h, 10);
      plate.fillPath();
      // 顶部一道品阶色发丝线（只 1.5px，不做色条）
      plate.fillStyle(tint, hovered ? 0.95 : 0.5);
      plate.fillRect(-w / 2 + 10, -h / 2 + 1.5, w - 20, 1.5);
      // 描边
      plate.lineStyle(hovered ? 1.5 : 1, hovered ? LINE_GOLD : LINE, hovered ? 0.85 : 0.34);
      notchRect(plate, w, h, 10);
      plate.strokePath();
      // 左侧竖条强调（主菜单每行按钮的那条），hover 才亮
      plate.fillStyle(tint, hovered ? 0.9 : 0.28);
      plate.fillRect(-w / 2 + 1.5, -h / 2 + 14, 1.6, h - 28);
    };
    paintPlate();
    children.push(plate);
  }
  const repaintPlate = (): void => { hovered = true; paintPlate?.(); };
  const restPlate = (): void => { hovered = false; paintPlate?.(); };

  // 品阶标签 + 分隔线
  const rarityY = -h * 0.39;
  const ruleY = -h * 0.345;

  const dexRule = scene.add.graphics();
  dexRule.lineStyle(1, 0xc9a86a, 0.16);
  dexRule.lineBetween(-w / 2 + 26, ruleY, w / 2 - 14, ruleY);
  diamond(dexRule, -w / 2 + 18, ruleY, 2.4, tint, 0.85);
  children.push(dexRule);

  const rarityText = scene.add.text(w / 2 - 14, rarityY, rarityLabel(upg), {
    fontFamily: FONT_SANS,
    fontSize: isSmall ? '10px' : '11px',
    color: '#' + tint.toString(16).padStart(6, '0'),
    ...(stele ? { shadow: STELE_TEXT_SHADOW } : {}),
  }).setOrigin(1, 0.5);
  children.push(rarityText);

  // 图标：背后一圈极淡暖光，代替旧卡的色块底座
  const iconSize = isSmall ? w * 0.44 : 58;
  // 内容整体略偏下：卡底要留给「已修习」那行，上方则是品阶与细线
  const iconY = -h * 0.03;
  const halo = scene.add.graphics();
  halo.fillStyle(0xc9a86a, 0.05);
  halo.fillCircle(0, iconY, iconSize * 0.72);
  halo.lineStyle(1, 0xc9a86a, 0.22);
  halo.strokeCircle(0, iconY, iconSize * 0.62);
  children.push(halo);

  const iconRef = upgradeIcon(scene, upg);
  const iconImg = scene.add.image(0, iconY, iconRef.tex).setDisplaySize(iconSize, iconSize);
  if (iconRef.tint !== undefined) iconImg.setTint(iconRef.tint);
  children.push(iconImg);

  // 名称
  const nameY = h * 0.16;
  const nameText = scene.add.text(0, nameY, upg.name, {
    fontFamily: FONT_SERIF,
    fontSize: isSmall ? '16px' : '21px',
    color: CINE.ivory,
    fontStyle: 'bold',
    ...(stele ? { shadow: STELE_TEXT_SHADOW } : {}),
  }).setOrigin(0.5);
  children.push(nameText);

  // 描述：暖灰，不再用冷青（冷色在这块暗板上会显脏）。
  // 小卡（竖屏 120px 宽）必须按「卡内剩余高度」截断：长描述原本会溢出卡底，
  // 被卡框硬切掉半个字，比少一行更难读。
  // v1.2.34：长描述先**缩字号**再折行，实在放不下才截断 —— 「背水一战」这类 30 字描述
  // 以前在小卡上被硬切成三行还带半句省略号，读起来像没分行。
  // 小卡（竖屏 109px 宽）高度只有 220：把描述区的上下留白再收一点、字号下限放到 8，
  // 「背水一战」这类 30 字描述才放得下四行，不至于被截成半句。
  const descTop = nameY + (isSmall ? 16 : 24);
  const descBottom = h / 2 - (taken > 0 ? (isSmall ? 30 : 34) : (isSmall ? 8 : 14));
  const minFont = isSmall ? 8 : 11;
  const lineGap = isSmall ? 3 : 4;
  let descFont = isSmall ? 10 : 13;
  let maxLines = 1;
  let allLines: string[] = [];
  for (let i = 0; i < 6; i++) {
    const lineH = descFont + lineGap;
    maxLines = Math.max(1, Math.floor((descBottom - descTop) / lineH));
    // 每行字数跟着字号走：全角字宽 ≈ 字号，右侧再留一点呼吸
    const cpl = Math.max(6, Math.floor((w - (isSmall ? 16 : 40)) / (descFont * 1.08)));
    allLines = wrapByChars(upg.desc, cpl).split('\n');
    if (allLines.length <= maxLines || descFont <= minFont) break;
    descFont -= 1;
  }
  let descBody = allLines.slice(0, maxLines).join('\n');
  if (allLines.length > maxLines) {
    descBody = descBody.replace(/[，。、；：,.]$/, '') + '…';
  }
  const descText = scene.add.text(0, descTop, descBody, {
    fontFamily: FONT_SANS,
    fontSize: `${descFont}px`,
    color: CINE.muted,
    align: 'center',
    lineSpacing: lineGap,
    ...(stele ? { shadow: STELE_TEXT_SHADOW } : {}),
  }).setOrigin(0.5, 0);
  children.push(descText);

  // 卡底：已修习次数（有才显示）
  if (taken > 0) {
    const stackTxt = scene.add.text(0, h * 0.43, stackText(upg, taken), {
      fontFamily: FONT_SANS,
      fontSize: isSmall ? '10px' : '11px',
      color: CINE.dim,
      ...(stele ? { shadow: STELE_TEXT_SHADOW } : {}),
    }).setOrigin(0.5);
    children.push(stackTxt);
  }

  const c = scene.add.container(x, y, children);
  c.setDepth(cfg.depth ?? 20);
  c.setSize(w, h);
  c.setInteractive({ useHandCursor: true });

  // 入场：从下方轻轻托起（主菜单是淡入，不用回弹）
  c.setAlpha(0);
  c.setY(y + 14);
  const enter = scene.tweens.add({
    targets: c,
    alpha: 1,
    y,
    duration: 320,
    delay: index * 90,
    ease: 'Cubic.easeOut',
  });
  c.setData('enterTween', enter);
  c.setData('style', 'cinematic');
  c.setData('stele', stele);

  // 循环补间跟着卡片一起销毁，否则会一直挂在已销毁的对象上
  c.once(Phaser.GameObjects.Events.DESTROY, () => backdrop?.dispose());

  c.on('pointerover', () => {
    (c.getData('enterTween') as Phaser.Tweens.Tween | undefined)?.stop();
    c.setAlpha(1);
    nameText.setColor(CINE.brightIvory);
    scene.tweens.add({ targets: c, scaleX: 1.015, scaleY: 1.015, duration: 120 });
    if (backdrop) backdrop.setHover(true);
    else repaintPlate();
  });
  c.on('pointerout', () => {
    nameText.setColor(CINE.ivory);
    scene.tweens.add({ targets: c, scaleX: 1, scaleY: 1, duration: 120 });
    if (backdrop) backdrop.setHover(false);
    else restPlate();
  });

  return c;
}

/** 电影风按钮：切角板 + 金细线 + 右侧箭头（主菜单每行按钮的同一套） */
export function createCineButton(
  scene: Phaser.Scene,
  x: number, y: number, width: number, height: number,
  label: string, onClick: () => void,
): Phaser.GameObjects.Container {
  const c = scene.add.container(x, y).setSize(width, height);
  const plate = scene.add.graphics();
  let hovered = false;
  const paint = (): void => {
    plate.clear();
    plate.fillStyle(hovered ? 0x332b1e : 0x11171a, hovered ? 0.96 : 0.82);
    notchRect(plate, width, height, 10);
    plate.fillPath();
    plate.lineStyle(hovered ? 1.5 : 1, hovered ? LINE_GOLD : LINE, hovered ? 0.85 : 0.4);
    notchRect(plate, width, height, 10);
    plate.strokePath();
    plate.fillStyle(hovered ? 0xe1bd78 : ACCENT, hovered ? 1 : 0.6);
    plate.fillRect(-width / 2, -height / 2 + 8, 2, height - 16);
  };
  paint();

  const text = scene.add.text(-width / 2 + 22, 0, label, {
    fontFamily: FONT_SANS,
    fontSize: `${Math.round(Phaser.Math.Clamp(height * 0.34, 13, 16))}px`,
    color: CINE.ivory,
  }).setOrigin(0, 0.5);

  const arrow = scene.add.text(width / 2 - 18, -1, '›', {
    fontFamily: 'Georgia, serif',
    fontSize: '22px',
    color: hovered ? CINE.brightGold : CINE.gold,
  }).setOrigin(0.5);

  c.add([plate, text, arrow]);
  const hit = scene.add.zone(0, 0, width, height).setInteractive({ useHandCursor: true });
  c.add(hit);
  hit.on('pointerover', () => { hovered = true; paint(); text.setColor(CINE.brightIvory); arrow.setColor(CINE.brightGold); });
  hit.on('pointerout', () => { hovered = false; paint(); text.setColor(CINE.ivory); arrow.setColor(CINE.gold); });
  hit.on('pointerdown', onClick);
  return c;
}

/**
 * 选中反馈：一条金线从卡面扫过 + 轻微提亮，再结算。
 * 旧版是白光闪一下，放在暗金板上太刺；这里换成「抽出卡牌」的横向金线。
 */
export function confirmCineCard(
  scene: Phaser.Scene, card: Phaser.GameObjects.Container, onConfirm: () => void,
): void {
  if (card.getData('confirming')) return;
  card.setData('confirming', true);
  card.disableInteractive();

  const w = card.width || 200;
  const h = card.height || 260;
  const sweep = scene.add.rectangle(0, 0, w * 0.92, 2, 0xf0d49a, 0)
    .setOrigin(0.5).setScale(0.2, 1);
  // 提亮按漆板切角轮廓走，不会从切角外漏出去
  const wash = scene.add.graphics();
  wash.fillStyle(0xf0d49a, 1);
  traceChamfer(wash, w - 5, h - 5, Math.max(3, w >= 100 ? 11 : 7));
  wash.fillPath();
  wash.setAlpha(0);
  card.add([wash, sweep]);

  scene.tweens.add({ targets: wash, alpha: 0.1, duration: 120, yoyo: true });
  scene.tweens.add({
    targets: sweep, scaleX: 1, alpha: 0.9, duration: 190, ease: 'Quad.easeOut',
    onComplete: () => {
      scene.tweens.add({ targets: sweep, alpha: 0, duration: 160 });
    },
  });
  scene.tweens.add({ targets: card, scaleX: 1.05, scaleY: 1.05, duration: 160, ease: 'Cubic.easeOut' });

  scene.time.delayedCall(220, onConfirm);
}