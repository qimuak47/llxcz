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
import type { Upgrade, PlayerStats } from '../systems/UpgradeSystem';
import { cardCapsuleTags, buildGainPreview } from '../systems/BuildPreview';
import { Element } from '../systems/ElementSystem';
import { emblemTexture } from '../entities/ElementEmblem';
import { upgradeIcon } from './UpgradeIcon';
import { rarityColor, rarityLabel, rarityTextColor, cardRuleLabel } from './UpgradeTier';
import { drawCapacityRing } from './CapacityRing';
import { wrapByChars } from '../utils/format';
import { bakeCanvasTexture } from '../utils/artCache';
import { FONT_SERIF, FONT_SANS } from './LacquerStyle';
import { RENDER_SCALE } from '../utils/render';
import {
  STELE_TUNING, STELE_PANEL_TUNING, STELE_ART_VERSION, STELE_SHADOW_PAD,
  buildSteleLayers, buildPanelLayers, drawStoneLayer, drawCrackGlowLayer, drawMistLayer,
  steleDrawOpt, stelePanelOpt, steleBaseVerts, muteColor,
} from './SteleArt';

/** 主菜单同一套色值（改这里之前先看 CinematicMenuScene 顶部常量） */
export const CINE = {
  ivory: '#e8e0cf',
  brightIvory: '#fff0c8',
  muted: '#d6ccb8',
  dim: '#c2b9a8',
  faint: '#686d68',
  gold: '#c9a86a',
  brightGold: '#f0d49a',
} as const;

const PLATE = 0x0c1215;
const PLATE_HOVER = 0x131b1e;
const LINE = 0x8f8979;
const LINE_GOLD = 0xd3b170;
const ACCENT = 0xa9a391;

/** 品阶的电影风主题色：统一读 `UpgradeTier.rarityColor`，不再按 maxStacks 把四阶仙品染成紫 */
export function cineRarityColor(upg: Upgrade): number {
  return rarityColor(upg);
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
  /** 玩家当前属性（传入后开启精确的「当前 → 选后」增益对比行） */
  stats?: PlayerStats;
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

export function createSteleBackdrop(
  scene: Phaser.Scene, w: number, h: number, tint: number, index: number,
  opts: { mistPad?: number; style?: 'card' | 'panel'; mistAlpha?: number; crackAlpha?: number } = {},
): SteleBackdrop {
  const variants = Math.max(1, STELE_TUNING.variants);
  const variant = ((index % variants) + variants) % variants;
  /**
   * 雾区宽度：默认 44（三选一竖卡）。行卡 / 货架卡彼此只隔 10px，
   * 用 44 的雾会压到上下邻居的石面上，所以调用方传一个收窄的值。
   */
  const mp = opts.mistPad ?? STELE_TUNING.mistPad;
  /**
   * 材质档位：`card` = 三选一竖卡（裂缝贯穿、裂缝光当品阶标识）；
   * `panel` = 面板档（石板更暗、裂缝只在左右边缘、更淡），给「整行都是正文」的行卡 / 货架卡用。
   */
  const style = opts.style ?? 'card';
  const tex = bakeStele(scene, w, h, tint, variant, mp, style);
  const sp = STELE_SHADOW_PAD;

  // 雾气在最底下：石板盖住板内部分，所以雾不会压到卡内文字
  const mistImg = scene.add.image(0, 0, tex.mist).setDisplaySize(w + mp * 2, h + mp * 2);
  const mistWrap = scene.add.container(0, 0, [mistImg]);
  // 容器 alpha 与内部雾层呼吸 alpha 相乘：只调外雾浓度，不改石碑本体石纹
  if (opts.mistAlpha !== undefined) mistWrap.setAlpha(opts.mistAlpha);
  const stoneImg = scene.add.image(0, 0, tex.stone).setDisplaySize(w + sp * 2, h + sp * 2);
  const crackImg = scene.add.image(0, 0, tex.crack).setDisplaySize(w, h);
  // hover 额外叠的一层裂缝光：复用同一张纹理，不额外占内存
  const glowBoost = scene.add.image(0, 0, tex.crack).setDisplaySize(w, h).setAlpha(0);

  // 运行时零重绘：只改 alpha（呼吸 / 起伏）；漂移默认关（`mistDrift: 0`）
  const loops: Phaser.Tweens.Tween[] = [];
  const breath = Math.max(200, STELE_TUNING.breathSeconds * 1000);
  loops.push(scene.tweens.add({
    targets: crackImg, alpha: { from: 0.68, to: 1 },
    duration: breath / 2, yoyo: true, repeat: -1, ease: 'Sine.easeInOut',
  }));
  const mistBreath = STELE_TUNING.mistBreath;
  if (mistBreath > 0) {
    const dur = Math.max(400, STELE_TUNING.mistBreathSeconds * 1000);
    loops.push(scene.tweens.add({
      targets: mistImg, alpha: { from: 1 - mistBreath, to: 1 },
      duration: dur / 2, yoyo: true, repeat: -1, ease: 'Sine.easeInOut',
    }));
  }
  const drift = STELE_TUNING.mistDrift;
  if (drift > 0) {
    const dur = Math.max(400, STELE_TUNING.mistBreathSeconds * 1000);
    loops.push(scene.tweens.add({
      targets: mistImg, x: { from: -drift, to: drift },
      duration: dur, yoyo: true, repeat: -1, ease: 'Sine.easeInOut',
    }));
    loops.push(scene.tweens.add({
      targets: mistImg, y: { from: -drift * 0.7, to: drift * 0.7 },
      duration: dur * 1.37, yoyo: true, repeat: -1, ease: 'Sine.easeInOut',
    }));
  }

  let hoverMist: Phaser.Tweens.Tween | undefined;
  let hoverGlow: Phaser.Tweens.Tween | undefined;
  const stopHover = (): void => {
    hoverMist?.stop();
    hoverGlow?.stop();
    hoverMist = undefined;
    hoverGlow = undefined;
  };

  const crackWrap = scene.add.container(0, 0, [crackImg, glowBoost]);
  if (opts.crackAlpha !== undefined) crackWrap.setAlpha(opts.crackAlpha);

  return {
    parts: [mistWrap, stoneImg, crackWrap],
    setHover(on: boolean): void {
      stopHover();
      const s = on ? STELE_TUNING.hoverMistScale : 1;
      hoverMist = scene.tweens.add({
        targets: mistWrap, scaleX: s, scaleY: s,
        duration: on ? 140 : 160, ease: 'Sine.easeOut',
      });
      hoverGlow = scene.tweens.add({
        targets: glowBoost, alpha: on ? STELE_TUNING.hoverGlowBoost : 0,
        duration: on ? 140 : 160,
      });
    },
    dispose(): void {
      for (const t of loops) t.stop();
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
  // 窄卡判据同时看宽度：手机卡高加到 264 后仍是窄卡，不能切进 21px 大卡标题档
  const isSmall = w < 160 || h < 250;
  const stele = cfg.stele !== false;

  const children: Phaser.GameObjects.GameObject[] = [];
  let backdrop: SteleBackdrop | null = null;
  let plate: Phaser.GameObjects.Graphics | null = null;
  let paintPlate: (() => void) | null = null;
  let hovered = false;

  if (stele) {
    // 保留石碑材质本体，压低外雾晕与亮裂纹辉光浓度，避免灰雾糊卡和亮裂纹横穿名字。
    backdrop = createSteleBackdrop(scene, w, h, tint, index, {
      mistPad: isSmall ? 22 : 30, mistAlpha: 0.5, crackAlpha: 0.34,
    });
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

  // 顶边 2px 品阶细线：只给顶边中段上色（避开左上/右下切角，且与下方徽章、印章相距 20px 以上）
  const topEdge = scene.add.graphics();
  topEdge.fillStyle(tint, 0.9);
  topEdge.fillRect(-w / 2 + 14, -h / 2 + 3, w - 28, 2);
  children.push(topEdge);

  // 品阶标签 + 分隔线（细线放在顶部徽章下方，避免穿过徽章与印章）
  const rarityY = -h * 0.385;
  const ruleY = rarityY + (isSmall ? 20 : 23);

  // v1.2.41：五行法术卡左上角统一五行纹章角标（形状 + 颜色双区分），
  // 只给带五行的法术卡；通用 / 悟性等卡片保持原样。有纹章时细线让出左侧位置。
  const spellEl: Element | null =
    (upg.effect?.unlockSpell?.element as Element | undefined)
    ?? ((upg.id.match(/^(?:spell|shop)_(metal|wood|water|fire|earth)/)?.[1] as Element | undefined) ?? null);
  const sealSize = isSmall ? 20 : 23;
  if (spellEl && spellEl !== 'none') {
    const tex = emblemTexture(scene, spellEl);
    if (tex) {
      const seal = scene.add.image(-w / 2 + 20, rarityY, tex).setDisplaySize(sealSize, sealSize);
      if (stele) seal.setAlpha(0.96);
      children.push(seal);
    }
  }

  // 类别前缀（法术 / 心法）嵌在金细线中段：不占徽章位，任何卡宽都不与徽章或五行印章相挤
  const catText = scene.add.text(0, ruleY, cardRuleLabel(upg, { compact: isSmall || w < 150 }), {
    fontFamily: FONT_SANS,
    fontSize: '11px',
    color: '#e2d4b4',
    fontStyle: 'bold',
    ...(stele ? { shadow: STELE_TEXT_SHADOW } : {}),
  }).setOrigin(0.5);
  const catHalfGap = Math.ceil(catText.width / 2) + 9;
  const dexRule = scene.add.graphics();
  dexRule.lineStyle(1, 0xc9a86a, 0.3);
  const ruleLeft = -w / 2 + 12;
  dexRule.lineBetween(ruleLeft, ruleY, -catHalfGap, ruleY);
  dexRule.lineBetween(catHalfGap, ruleY, w / 2 - 14, ruleY);
  diamond(dexRule, ruleLeft - 6, ruleY, 2.4, tint, 0.85);
  children.push(dexRule, catText);

  // 品质小切角墨底牌：浅灰「凡品」直接压在浅灰石纹上几乎看不见，垫墨牌后四档字色清晰分明。
  const rarityText = scene.add.text(0, 0, rarityLabel(upg), {
    fontFamily: FONT_SANS,
    fontSize: '11px',
    color: rarityTextColor(upg),
    fontStyle: 'bold',
  }).setOrigin(0.5);
  const badgeW = Math.ceil(rarityText.width) + 14;
  const badgeH = isSmall ? 18 : 20;
  const badgeBg = scene.add.graphics();
  badgeBg.fillStyle(0x12100d, 0.92);
  notchRect(badgeBg, badgeW, badgeH, 4);
  badgeBg.fillPath();
  badgeBg.lineStyle(1, tint, 0.65);
  notchRect(badgeBg, badgeW, badgeH, 4);
  badgeBg.strokePath();
  const badgeBox = scene.add.container(w / 2 - 11 - badgeW / 2, rarityY, [badgeBg, rarityText]);
  children.push(badgeBox);

  // 图标与名称重排（批次 F）：原「5层进化」独立行并入下方机制胶囊行首枚，省出一整行空间给构筑信息
  const iconSize = isSmall ? Math.min(w * 0.56, h * 0.23, 62) : Math.min(w * 0.40, h * 0.24, 68);
  const iconY = -h * (isSmall ? 0.135 : 0.13);
  const halo = scene.add.graphics();
  halo.fillStyle(0xc9a86a, 0.04);
  halo.fillCircle(0, iconY, iconSize * 0.47);
  // 图标外圈画「叠加上限分段容量环」：4 段 vs 4+4 两组刻度弧，已修习层点亮，0 上限画整环
  drawCapacityRing(halo, 0, iconY, iconSize * 0.47 + 3, upg.maxStacks, taken, { lineWidth: isSmall ? 2.8 : 3.4 });
  children.push(halo);

  const iconRef = upgradeIcon(scene, upg);
  const iconImg = scene.add.image(0, iconY, iconRef.tex).setDisplaySize(iconSize, iconSize);
  if (iconRef.tint !== undefined) iconImg.setTint(iconRef.tint);
  children.push(iconImg);

  // 名称
  const nameY = h * (isSmall ? 0.108 : 0.11);
  const nameText = scene.add.text(0, nameY, upg.name, {
    fontFamily: FONT_SERIF,
    fontSize: isSmall ? '16px' : '21px',
    color: CINE.ivory,
    fontStyle: 'bold',
    ...(stele ? { shadow: STELE_TEXT_SHADOW } : {}),
  }).setOrigin(0.5);
  children.push(nameText);

  // 机制胶囊行（批次 F）：名称下方 1～3 枚 11px 墨底切角小胶囊；可进化法术首枚固定「5层进化」暖金胶囊。
  // 宽度自适应排布，窄卡超宽时按顺序少放一枚（不缩字、不截断胶囊文字，保证字色与字号下限不破）。
  const capsuleTags = cardCapsuleTags(upg, { compact: isSmall });
  const pillH = isSmall ? 16 : 18;
  const pillFont = 11;
  const pillGap = isSmall ? 5 : 6;
  const tagY = nameY + (isSmall ? 22 : 28);
  const tagMaxW = w - (isSmall ? 14 : 24);
  const builtPills: Array<{ w: number; box: Phaser.GameObjects.Container }> = [];
  let pillsTotalW = 0;
  for (const tag of capsuleTags) {
    const t = scene.add.text(0, 0, tag.label, {
      fontFamily: FONT_SANS,
      fontSize: `${pillFont}px`,
      color: tag.kind === 'evolution' ? '#ffe09a' : tag.kind === 'element' ? '#e8f0ea' : '#e8dfc8',
      fontStyle: 'bold',
    }).setOrigin(0.5);
    const pw = Math.ceil(t.width) + (isSmall ? 10 : 13);
    const extraGap = builtPills.length > 0 ? pillGap : 0;
    if (builtPills.length > 0 && pillsTotalW + extraGap + pw > tagMaxW) {
      t.destroy();
      continue;
    }
    const ph = pillH;
    const borderCol = tag.kind === 'evolution' ? 0xf0d49a : tag.kind === 'element' ? tint : 0x8f8060;
    const g = scene.add.graphics();
    g.fillStyle(0x14110d, 0.88);
    notchRect(g, pw, ph, 3);
    g.fillPath();
    g.lineStyle(1, borderCol, tag.kind === 'evolution' ? 0.85 : 0.55);
    notchRect(g, pw, ph, 3);
    g.strokePath();
    const box = scene.add.container(0, 0, [g, t]);
    box.setData('capsuleKind', tag.kind);
    box.setData('capsuleLabel', tag.label);
    builtPills.push({ w: pw, box });
    pillsTotalW += extraGap + pw;
  }
  let pillCursor = -pillsTotalW / 2;
  builtPills.forEach((p) => {
    const cx = pillCursor + p.w / 2;
    p.box.setPosition(cx, tagY);
    pillCursor += p.w + pillGap;
    children.push(p.box);
  });

  // 增益对比行（批次 F）：卡底固定槽位，暖金高亮显示「当前 → 选后」或首层预览（11～12px，不写 11px 以下灰字）
  const gainY = h / 2 - (isSmall ? 15 : 17);
  const gainStr = buildGainPreview(upg, cfg.stats ?? null, taken, { compact: isSmall });
  const gainText = scene.add.text(0, gainY, gainStr, {
    fontFamily: FONT_SANS,
    fontSize: isSmall ? '11px' : '12px',
    color: CINE.brightGold,
    fontStyle: 'bold',
    ...(stele ? { shadow: STELE_TEXT_SHADOW } : {}),
  }).setOrigin(0.5);
  // 窄卡超宽兜底：去箭头两侧空格再压紧一次；仍超宽才允许微调字号（硬下限 11px）
  const gainMaxW = w - (isSmall ? 12 : 20);
  if (gainText.width > gainMaxW) gainText.setText(gainStr.replace(/ → /g, '→').replace(' → ', '→'));
  gainText.setData('gainPreview', gainStr);
  children.push(gainText);

  // 描述：胶囊行下方到增益行上方；字号下限锁死 11px，行距 2px 保证 3 行描述（与新增信息行共存不缩水）
  const descTop = Math.round(tagY) + (isSmall ? 12 : 13);
  const descBottom = gainY - (isSmall ? 11 : 12);
  const minFont = 11;
  const lineGap = 2;
  let descFont = isSmall ? 11 : 13;
  let maxLines = 1;
  let allLines: string[] = [];
  for (let i = 0; i < 6; i++) {
    const lineH = descFont + lineGap;
    maxLines = Math.max(1, Math.floor((descBottom - descTop) / lineH));
    const cpl = Math.max(6, Math.floor((w - (isSmall ? 14 : 40)) / (descFont * 1.04)));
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
  descText.setData('cardDesc', true);
  children.push(descText);

  const c = scene.add.container(x, y, children);
  c.setData('cineCard', true);
  c.setData('upgId', upg.id);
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
  opts: { centered?: boolean } = {},
): Phaser.GameObjects.Container {
  const centered = !!opts.centered;
  const c = scene.add.container(x, y).setSize(width, height);
  const plate = scene.add.graphics();
  let hovered = false;
  const paint = (): void => {
    plate.clear();
    plate.fillStyle(hovered ? 0x332b1e : 0x11171a, hovered ? 0.96 : 0.86);
    notchRect(plate, width, height, 10);
    plate.fillPath();
    plate.lineStyle(hovered ? 1.5 : 1, hovered ? LINE_GOLD : LINE, hovered ? 0.85 : (centered ? 0.5 : 0.4));
    notchRect(plate, width, height, 10);
    plate.strokePath();
    if (!centered) {
      plate.fillStyle(hovered ? 0xe1bd78 : ACCENT, hovered ? 1 : 0.6);
      plate.fillRect(-width / 2, -height / 2 + 8, 2, height - 16);
    }
  };
  paint();

  const text = scene.add.text(centered ? 0 : -width / 2 + 22, 0, label, {
    fontFamily: FONT_SANS,
    fontSize: `${Math.round(Phaser.Math.Clamp(height * 0.34, 13, 16))}px`,
    color: centered ? CINE.brightGold : CINE.ivory,
    fontStyle: centered ? 'bold' : 'normal',
  }).setOrigin(centered ? 0.5 : 0, 0.5);

  const arrow = scene.add.text(width / 2 - 18, -1, '›', {
    fontFamily: 'Georgia, serif',
    fontSize: '22px',
    color: CINE.gold,
  }).setOrigin(0.5);

  c.add(centered ? [plate, text] : [plate, text, arrow]);
  const hit = scene.add.zone(0, 0, width, height).setInteractive({ useHandCursor: true });
  c.add(hit);
  hit.on('pointerover', () => { hovered = true; paint(); text.setColor(centered ? CINE.brightGold : CINE.brightIvory); arrow.setColor(CINE.brightGold); });
  hit.on('pointerout', () => { hovered = false; paint(); text.setColor(centered ? CINE.brightGold : CINE.ivory); arrow.setColor(CINE.gold); });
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
  // 石碑卡的提亮要按碑形走：整块矩形会从两个大斜角和崩口外面漏出去
  let wash: Phaser.GameObjects.Rectangle | Phaser.GameObjects.Graphics;
  if (card.getData('stele') === true) {
    const g = scene.add.graphics();
    const inset = 10;
    const pts = steleBaseVerts(w, h).map(([px, py]) => new Phaser.Geom.Point(
      (px - w / 2) * (1 - (inset * 2) / w),
      (py - h / 2) * (1 - (inset * 2) / h),
    ));
    g.fillStyle(0xc9a86a, 1);
    g.fillPoints(pts, true);
    g.setAlpha(0);
    wash = g;
  } else {
    wash = scene.add.rectangle(0, 0, w, h, 0xc9a86a, 0).setOrigin(0.5);
  }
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