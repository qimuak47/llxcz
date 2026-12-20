import { ELEMENT_COLORS, Element } from '../systems/ElementSystem';
import {
  BEARD, GOLD, HAIR, INK, SKIN, SKIN_SHADOW, TAU,
  fillPoly, groundAura, hexOf, inkPoly, line, rgba,
  type Pt,
} from './Art2D';

/** 道袍配色（弟子：紫白；老祖：深紫压金） */
interface Robe {
  base: number;
  light: number;
  dark: number;
}

// 弟子：紫下摆 + 近白上袍。原来整体都是 0xd9d2ea（Y=0.668），
// 与宣纸（Y=0.670）对纸面 1.00:1，只能靠墨线勾个轮廓，远看是"白纸人"。
const DISCIPLE_ROBE: Robe = { base: 0x9d8ac9, light: 0xf4f0fb, dark: 0x6f5c9c };
const ANCESTOR_ROBE: Robe = { base: 0x5f3f96, light: 0x8562c4, dark: 0x38235c };
/**
 * 内门执事：石青道袍。
 *
 * 为什么不是"更深的紫"：老祖已经是深紫，执事再用紫就分不出层级；
 * 石青（Y≈0.16）与弟子（0xa0 系浅紫，Y≈0.42）差了 60%+，同屏一眼能分出谁更强。
 */
const INNER_ROBE: Robe = { base: 0x3e6f8c, light: 0x6f9eb8, dark: 0x24455c };

/** 弟子层级：外门（普通）/ 内门执事（精英中的精英） */
export type DiscipleTier = 'outer' | 'inner';

/** 纹理边长：盖住脚下光环、道冠、背后符环的最大外扩 */
export function eliteArtSize(radius: number): number {
  return Math.ceil((radius * 1.7 + 18) * 2);
}

/** 背后符环的纹理边长（独立一张，跟着 phase 转） */
export function eliteRingSize(radius: number): number {
  return Math.ceil((radius * 2.1 + 14) * 2);
}

/** 地面光环的 Element 版本（Art2D 只认颜色值） */
function aura(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, el: Element): void {
  groundAura(ctx, cx, cy, r, ELEMENT_COLORS[el]);
}

/**
 * 弟子发式：额头抹带 + 头顶发髻 + 金簪。
 *
 * 之前用的是「宽梯形冠」，28px 下读成"顶着个黑碗"，还和头发糊成两层黑。
 * 发髻是圆的，剪影上多一个凸点，比任何帽子都更容易被认成"道士"。
 */
function discipleTopknot(
  ctx: CanvasRenderingContext2D,
  cx: number, headY: number, r: number,
  band: string, lw: number,
): void {
  // 抹额（额前一条窄带）
  fillPoly(ctx, [
    [cx - r * 0.33, headY - r * 0.20],
    [cx + r * 0.33, headY - r * 0.20],
    [cx + r * 0.31, headY - r * 0.06],
    [cx - r * 0.31, headY - r * 0.06],
  ], band);
  // 发髻
  ctx.beginPath();
  ctx.ellipse(cx, headY - r * 0.46, r * 0.14, r * 0.17, 0, 0, TAU);
  ctx.fillStyle = hexOf(HAIR);
  ctx.fill();
  ctx.strokeStyle = rgba(0x1a1208, 0.9);
  ctx.lineWidth = Math.max(0.9, lw * 0.8);
  ctx.stroke();
  // 金簪（斜插）
  line(ctx, cx - r * 0.22, headY - r * 0.42, cx + r * 0.24, headY - r * 0.50, hexOf(GOLD), Math.max(1, lw * 0.75));
}

/** 老祖的高冠：梯形冠体 + 金顶 + 横簪 */
function patriarchCrown(
  ctx: CanvasRenderingContext2D,
  cx: number, headY: number, r: number,
  body: string, lw: number,
): void {
  const baseY = headY - r * 0.26;
  const topY = headY - r * 0.72;
  const w0 = r * 0.29;
  const w1 = r * 0.18;
  fillPoly(ctx, [
    [cx - w0, baseY],
    [cx + w0, baseY],
    [cx + w1, topY + r * 0.10],
    [cx - w1, topY + r * 0.10],
  ], body);
  inkPoly(ctx, [
    [cx - w0, baseY],
    [cx + w0, baseY],
    [cx + w1, topY + r * 0.10],
    [cx - w1, topY + r * 0.10],
  ], lw);
  // 金顶片
  fillPoly(ctx, [
    [cx - w1 * 1.15, topY + r * 0.10],
    [cx + w1 * 1.15, topY + r * 0.10],
    [cx + w1 * 0.85, topY],
    [cx - w1 * 0.85, topY],
  ], hexOf(GOLD));
  // 冠体金梁
  line(ctx, cx - w0 * 0.92, baseY - r * 0.06, cx + w0 * 0.92, baseY - r * 0.06, hexOf(GOLD), Math.max(1.1, lw * 0.8));
  // 横簪
  line(ctx, cx - w0 * 1.45, topY + r * 0.16, cx + w0 * 1.45, topY + r * 0.13, INK, Math.max(1, lw * 0.9));
}

// ==================== 门派弟子 ====================

/**
 * 门派弟子：紫白道袍的年轻修士，手持符箓。
 *
 * 尺寸很小（`radius = 14` → 屏幕高约 39px），所以只保留四个可辨认特征：
 * 道冠、宽袖、腰带（五行色）、手中符箓。细节再多就成噪点。
 */
export function drawDiscipleArt(
  ctx: CanvasRenderingContext2D,
  cx: number, cy: number,
  r: number,
  el: Element,
  tier: DiscipleTier = 'outer',
): void {
  const robe = tier === 'inner' ? INNER_ROBE : DISCIPLE_ROBE;
  const isInner = tier === 'inner';
  const elC = ELEMENT_COLORS[el];
  const lw = Math.max(1, r * 0.085);

  aura(ctx, cx, cy, r, el);

  // ---- 内门执事专属：护体罡气（背后一圈金线）+ 背剑 ----
  // 这两样都是为了在 40px 高度上把「执事」和「弟子」分开：
  // 光换颜色在混战里不够用，必须有超出身体轮廓的附加物。
  if (isInner) {
    ctx.beginPath();
    ctx.arc(cx, cy - r * 0.1, r * 1.22, 0, TAU);
    ctx.strokeStyle = rgba(GOLD, 0.55);
    ctx.lineWidth = Math.max(1.4, r * 0.1);
    ctx.stroke();
    // 背剑：从左下到右上贯穿背后，剑鞘压在本体之下
    const sx1 = cx - r * 0.95, sy1 = cy + r * 0.85;
    const sx2 = cx + r * 0.72, sy2 = cy - r * 1.28;
    ctx.beginPath();
    ctx.moveTo(sx1, sy1);
    ctx.lineTo(sx2, sy2);
    ctx.strokeStyle = rgba(0x1a1208, 0.9);
    ctx.lineWidth = Math.max(2.4, r * 0.2);
    ctx.lineCap = 'round';
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(sx1, sy1);
    ctx.lineTo(sx2, sy2);
    ctx.strokeStyle = rgba(0x8a6a3a, 0.95);
    ctx.lineWidth = Math.max(1.2, r * 0.1);
    ctx.stroke();
    // 剑柄护手
    ctx.beginPath();
    ctx.arc(sx2, sy2, Math.max(1.6, r * 0.13), 0, TAU);
    ctx.fillStyle = hexOf(GOLD);
    ctx.fill();
  }

  const hemY = cy + r * 1.10;
  const waistY = cy - r * 0.08;
  const shoulderY = cy - r * 0.66;
  const headY = cy - r * 1.02;

  // ---- 下摆：上窄下宽的袍裙，底边略带弧度 ----
  ctx.beginPath();
  ctx.moveTo(cx - r * 0.82, hemY);
  ctx.quadraticCurveTo(cx, hemY + r * 0.14, cx + r * 0.82, hemY);
  ctx.lineTo(cx + r * 0.42, waistY);
  ctx.lineTo(cx - r * 0.42, waistY);
  ctx.closePath();
  ctx.fillStyle = hexOf(robe.base);
  ctx.fill();
  ctx.strokeStyle = rgba(0x1a1208, 0.92);
  ctx.lineWidth = lw;
  ctx.lineJoin = 'round';
  ctx.stroke();

  // 左侧受光弱、右侧亮（纸本打法：只用两档，不做连续渐变）
  fillPoly(ctx, [
    [cx - r * 0.82, hemY],
    [cx - r * 0.18, hemY + r * 0.10],
    [cx - r * 0.18, waistY],
    [cx - r * 0.42, waistY],
  ], rgba(robe.dark, 0.5));

  // 竖向衣褶
  for (const t of [-0.34, -0.06, 0.24, 0.52]) {
    const topX = cx + r * t * 0.55;
    const botX = cx + r * t * 1.35;
    line(ctx, topX, waistY + r * 0.06, botX, hemY - r * 0.05, rgba(0x1a1208, 0.22), Math.max(0.8, lw * 0.6));
  }

  // 下摆滚边（五行色）
  ctx.beginPath();
  ctx.moveTo(cx - r * 0.82, hemY);
  ctx.quadraticCurveTo(cx, hemY + r * 0.14, cx + r * 0.82, hemY);
  ctx.strokeStyle = rgba(elC, 0.95);
  ctx.lineWidth = Math.max(1.4, r * 0.12);
  ctx.stroke();

  // ---- 上袍 ----
  ctx.beginPath();
  ctx.moveTo(cx - r * 0.52, shoulderY + r * 0.10);
  ctx.quadraticCurveTo(cx - r * 0.56, shoulderY - r * 0.08, cx - r * 0.30, shoulderY - r * 0.10);
  ctx.lineTo(cx + r * 0.30, shoulderY - r * 0.10);
  ctx.quadraticCurveTo(cx + r * 0.56, shoulderY - r * 0.08, cx + r * 0.52, shoulderY + r * 0.10);
  ctx.lineTo(cx + r * 0.44, waistY);
  ctx.lineTo(cx - r * 0.44, waistY);
  ctx.closePath();
  ctx.fillStyle = hexOf(robe.light);
  ctx.fill();
  ctx.strokeStyle = rgba(0x1a1208, 0.92);
  ctx.lineWidth = lw;
  ctx.stroke();

  // ---- 宽袖（先画，压在袍外）----
  for (const s of [-1, 1]) {
    fillPoly(ctx, [
      [cx + s * r * 0.48, shoulderY + r * 0.02],
      [cx + s * r * 0.84, cy + r * 0.26],
      [cx + s * r * 0.56, cy + r * 0.34],
      [cx + s * r * 0.34, shoulderY + r * 0.16],
    ], hexOf(robe.base));
    inkPoly(ctx, [
      [cx + s * r * 0.48, shoulderY + r * 0.02],
      [cx + s * r * 0.84, cy + r * 0.26],
      [cx + s * r * 0.56, cy + r * 0.34],
      [cx + s * r * 0.34, shoulderY + r * 0.16],
    ], lw);
    // 袖口五行色滚边
    line(ctx, cx + s * r * 0.84, cy + r * 0.26, cx + s * r * 0.56, cy + r * 0.34,
      rgba(elC, 0.95), Math.max(1.4, r * 0.11));
    // 手
    ctx.beginPath();
    ctx.arc(cx + s * r * 0.70, cy + r * 0.36, r * 0.11, 0, TAU);
    ctx.fillStyle = hexOf(SKIN);
    ctx.fill();
  }

  // ---- 交领 ----
  fillPoly(ctx, [
    [cx - r * 0.28, shoulderY - r * 0.10],
    [cx - r * 0.02, shoulderY - r * 0.10],
    [cx - r * 0.14, waistY + r * 0.04],
    [cx - r * 0.34, waistY - r * 0.02],
  ], hexOf(robe.light));
  fillPoly(ctx, [
    [cx + r * 0.28, shoulderY - r * 0.10],
    [cx + r * 0.02, shoulderY - r * 0.10],
    [cx + r * 0.14, waistY + r * 0.04],
    [cx + r * 0.34, waistY - r * 0.02],
  ], hexOf(robe.light));
  line(ctx, cx - r * 0.28, shoulderY - r * 0.10, cx - r * 0.12, waistY + r * 0.02, rgba(0x1a1208, 0.55), Math.max(0.8, lw * 0.6));
  line(ctx, cx + r * 0.28, shoulderY - r * 0.10, cx + r * 0.12, waistY + r * 0.02, rgba(0x1a1208, 0.55), Math.max(0.8, lw * 0.6));

  // ---- 腰带（五行色）+ 结 ----
  fillPoly(ctx, [
    [cx - r * 0.45, waistY + r * 0.02],
    [cx + r * 0.45, waistY + r * 0.02],
    [cx + r * 0.45, waistY + r * 0.16],
    [cx - r * 0.45, waistY + r * 0.16],
  ], hexOf(elC));
  ctx.beginPath();
  ctx.arc(cx, waistY + r * 0.09, r * 0.075, 0, TAU);
  ctx.fillStyle = rgba(0x1a1208, 0.55);
  ctx.fill();

  // ---- 头 ----
  // 脸占满整个椭圆，头发只当"帽檐"压在顶上三分之一 ——
  // 上一版头发盖掉上半个头，28px 下整张脸只剩一条亮缝。
  ctx.beginPath();
  ctx.ellipse(cx, headY, r * 0.32, r * 0.35, 0, 0, TAU);
  ctx.fillStyle = hexOf(SKIN);
  ctx.fill();
  ctx.strokeStyle = rgba(0x1a1208, 0.92);
  ctx.lineWidth = lw;
  ctx.stroke();
  // 头发（只盖顶部）
  ctx.beginPath();
  ctx.ellipse(cx, headY - r * 0.20, r * 0.33, r * 0.16, 0, Math.PI, TAU);
  ctx.fillStyle = hexOf(HAIR);
  ctx.fill();
  // 两鬓
  for (const s2 of [-1, 1]) {
    fillPoly(ctx, [
      [cx + s2 * r * 0.28, headY - r * 0.20],
      [cx + s2 * r * 0.33, headY + r * 0.04],
      [cx + s2 * r * 0.24, headY + r * 0.06],
      [cx + s2 * r * 0.22, headY - r * 0.22],
    ], hexOf(HAIR));
  }
  // 脖颈阴影
  fillPoly(ctx, [
    [cx - r * 0.10, headY + r * 0.28],
    [cx + r * 0.10, headY + r * 0.28],
    [cx + r * 0.10, shoulderY - r * 0.04],
    [cx - r * 0.10, shoulderY - r * 0.04],
  ], hexOf(SKIN_SHADOW));
  // 眼 + 唇
  ctx.fillStyle = INK;
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.arc(cx + s * r * 0.12, headY + r * 0.02, Math.max(0.9, r * 0.055), 0, TAU);
    ctx.fill();
  }
  line(ctx, cx - r * 0.05, headY + r * 0.17, cx + r * 0.05, headY + r * 0.17, rgba(0x8c3a32, 0.85), Math.max(0.8, r * 0.04));

  if (isInner) {
    // 双髻：两个圆髻并排，剪影上比单髻宽一截
    for (const s2 of [-1, 1]) {
      ctx.beginPath();
      ctx.arc(cx + s2 * r * 0.17, headY - r * 0.42, r * 0.15, 0, TAU);
      ctx.fillStyle = hexOf(HAIR);
      ctx.fill();
      ctx.strokeStyle = rgba(0x1a1208, 0.9);
      ctx.lineWidth = Math.max(0.9, lw * 0.8);
      ctx.stroke();
    }
    // 金簪横贯双髻
    line(ctx, cx - r * 0.3, headY - r * 0.44, cx + r * 0.3, headY - r * 0.44, hexOf(GOLD), Math.max(1, lw * 0.9));
    // v1.2.41 精英金饰：云肩金线 + 眉心金印，与老祖 / 神使同一套「金饰代表高阶」语言
    for (const s2 of [-1, 1]) {
      line(ctx, cx + s2 * r * 0.46, shoulderY + r * 0.14, cx + s2 * r * 0.24, shoulderY - r * 0.02, hexOf(GOLD), Math.max(1.2, lw * 0.9));
    }
    fillPoly(ctx, [
      [cx, headY - r * 0.10], [cx + r * 0.055, headY - r * 0.04],
      [cx, headY + r * 0.02], [cx - r * 0.055, headY - r * 0.04],
    ], hexOf(GOLD));
  } else {
    discipleTopknot(ctx, cx, headY, r, hexOf(robe.dark), lw);
  }

  // ---- 手中符箓（竖长纸条 + 折线符胆）----
  const tx = cx + r * 0.72;
  const ty = cy - r * 0.06;
  const tw = r * 0.26;
  const th = r * 0.46;
  fillPoly(ctx, [
    [tx - tw / 2, ty],
    [tx + tw / 2, ty],
    [tx + tw / 2, ty + th],
    [tx - tw / 2, ty + th],
  ], hexOf(0xf7f2e4));
  inkPoly(ctx, [
    [tx - tw / 2, ty],
    [tx + tw / 2, ty],
    [tx + tw / 2, ty + th],
    [tx - tw / 2, ty + th],
  ], Math.max(0.9, lw * 0.8));
  ctx.beginPath();
  ctx.moveTo(tx - tw * 0.22, ty + th * 0.24);
  ctx.lineTo(tx + tw * 0.18, ty + th * 0.42);
  ctx.lineTo(tx - tw * 0.18, ty + th * 0.60);
  ctx.lineTo(tx + tw * 0.20, ty + th * 0.78);
  ctx.strokeStyle = hexOf(elC);
  ctx.lineWidth = Math.max(1, lw * 0.85);
  ctx.stroke();
  // 顶部横批
  line(ctx, tx - tw * 0.42, ty + th * 0.10, tx + tw * 0.42, ty + th * 0.10, hexOf(elC), Math.max(1, lw * 0.75));
}

// ==================== 宗门老祖 ====================

/**
 * 宗门老祖：深紫金纹道袍的老者，长须、高冠、掌五行幡。
 *
 * 比弟子大半圈（`radius = 22` → 屏幕高约 58px），所以能承载胡须、金纹、
 * 幡旗这类细节；背后的三枚符箓另外烘焙成一张环，靠 `setRotation` 转。
 */
export function drawAncestorArt(
  ctx: CanvasRenderingContext2D,
  cx: number, cy: number,
  r: number,
  el: Element,
): void {
  const robe = ANCESTOR_ROBE;
  const elC = ELEMENT_COLORS[el];
  const lw = Math.max(1.1, r * 0.075);

  aura(ctx, cx, cy, r, el);

  const hemY = cy + r * 1.08;
  const waistY = cy - r * 0.10;
  const shoulderY = cy - r * 0.62;
  const headY = cy - r * 0.98;

  // ---- 下摆 ----
  ctx.beginPath();
  ctx.moveTo(cx - r * 0.94, hemY);
  ctx.quadraticCurveTo(cx, hemY + r * 0.16, cx + r * 0.94, hemY);
  ctx.lineTo(cx + r * 0.44, waistY);
  ctx.lineTo(cx - r * 0.44, waistY);
  ctx.closePath();
  ctx.fillStyle = hexOf(robe.base);
  ctx.fill();
  ctx.strokeStyle = rgba(0x1a1208, 0.92);
  ctx.lineWidth = lw;
  ctx.lineJoin = 'round';
  ctx.stroke();

  // 暗部
  fillPoly(ctx, [
    [cx - r * 0.94, hemY],
    [cx - r * 0.22, hemY + r * 0.11],
    [cx - r * 0.22, waistY],
    [cx - r * 0.44, waistY],
  ], rgba(robe.dark, 0.55));

  // 衣褶 + 金纹
  for (const t of [-0.40, -0.10, 0.22, 0.55]) {
    line(
      ctx,
      cx + r * t * 0.5, waistY + r * 0.06,
      cx + r * t * 1.5, hemY - r * 0.04,
      rgba(0x1a1208, 0.22), Math.max(0.8, lw * 0.6),
    );
  }
  ctx.beginPath();
  ctx.moveTo(cx - r * 0.80, hemY - r * 0.22);
  ctx.quadraticCurveTo(cx, hemY - r * 0.10, cx + r * 0.80, hemY - r * 0.22);
  ctx.strokeStyle = rgba(GOLD, 0.55);
  ctx.lineWidth = Math.max(1, lw * 0.7);
  ctx.stroke();

  // 下摆滚边（五行色）
  ctx.beginPath();
  ctx.moveTo(cx - r * 0.94, hemY);
  ctx.quadraticCurveTo(cx, hemY + r * 0.16, cx + r * 0.94, hemY);
  ctx.strokeStyle = rgba(elC, 0.95);
  ctx.lineWidth = Math.max(1.8, r * 0.10);
  ctx.stroke();

  // ---- 宽袖（垂到腰下，比弟子更沉）----
  for (const s of [-1, 1]) {
    const pts: Pt[] = [
      [cx + s * r * 0.46, shoulderY + r * 0.02],
      [cx + s * r * 0.92, cy + r * 0.44],
      [cx + s * r * 0.58, cy + r * 0.52],
      [cx + s * r * 0.30, shoulderY + r * 0.20],
    ];
    fillPoly(ctx, pts, hexOf(robe.base));
    inkPoly(ctx, pts, lw);
    // 袖口金边 + 五行色内衬
    line(ctx, cx + s * r * 0.92, cy + r * 0.44, cx + s * r * 0.58, cy + r * 0.52, hexOf(GOLD), Math.max(1.2, lw * 0.8));
    line(ctx, cx + s * r * 0.88, cy + r * 0.36, cx + s * r * 0.56, cy + r * 0.44, rgba(elC, 0.9), Math.max(1.2, lw * 0.8));
  }

  // ---- 上袍 ----
  ctx.beginPath();
  ctx.moveTo(cx - r * 0.50, shoulderY + r * 0.12);
  ctx.quadraticCurveTo(cx - r * 0.56, shoulderY - r * 0.10, cx - r * 0.28, shoulderY - r * 0.12);
  ctx.lineTo(cx + r * 0.28, shoulderY - r * 0.12);
  ctx.quadraticCurveTo(cx + r * 0.56, shoulderY - r * 0.10, cx + r * 0.50, shoulderY + r * 0.12);
  ctx.lineTo(cx + r * 0.44, waistY);
  ctx.lineTo(cx - r * 0.44, waistY);
  ctx.closePath();
  ctx.fillStyle = hexOf(robe.light);
  ctx.fill();
  ctx.strokeStyle = rgba(0x1a1208, 0.92);
  ctx.lineWidth = lw;
  ctx.stroke();

  // 交领
  fillPoly(ctx, [
    [cx - r * 0.26, shoulderY - r * 0.12],
    [cx - r * 0.02, shoulderY - r * 0.12],
    [cx - r * 0.12, waistY + r * 0.06],
    [cx - r * 0.32, waistY],
  ], hexOf(robe.light));
  fillPoly(ctx, [
    [cx + r * 0.26, shoulderY - r * 0.12],
    [cx + r * 0.02, shoulderY - r * 0.12],
    [cx + r * 0.12, waistY + r * 0.06],
    [cx + r * 0.32, waistY],
  ], hexOf(robe.light));
  line(ctx, cx - r * 0.26, shoulderY - r * 0.12, cx - r * 0.10, waistY, hexOf(GOLD), Math.max(1, lw * 0.7));
  line(ctx, cx + r * 0.26, shoulderY - r * 0.12, cx + r * 0.10, waistY, hexOf(GOLD), Math.max(1, lw * 0.7));

  // 腰带
  fillPoly(ctx, [
    [cx - r * 0.46, waistY + r * 0.02],
    [cx + r * 0.46, waistY + r * 0.02],
    [cx + r * 0.46, waistY + r * 0.18],
    [cx - r * 0.46, waistY + r * 0.18],
  ], hexOf(elC));
  inkPoly(ctx, [
    [cx - r * 0.46, waistY + r * 0.02],
    [cx + r * 0.46, waistY + r * 0.02],
    [cx + r * 0.46, waistY + r * 0.18],
    [cx - r * 0.46, waistY + r * 0.18],
  ], Math.max(0.9, lw * 0.8));

  // ---- 头 ----
  ctx.beginPath();
  ctx.ellipse(cx, headY, r * 0.27, r * 0.30, 0, 0, TAU);
  ctx.fillStyle = hexOf(SKIN);
  ctx.fill();
  ctx.strokeStyle = rgba(0x1a1208, 0.92);
  ctx.lineWidth = lw;
  ctx.stroke();
  // 头发 + 鬓
  ctx.beginPath();
  ctx.ellipse(cx, headY - r * 0.08, r * 0.28, r * 0.26, 0, Math.PI, TAU);
  ctx.fillStyle = hexOf(HAIR);
  ctx.fill();
  for (const s of [-1, 1]) {
    fillPoly(ctx, [
      [cx + s * r * 0.24, headY - r * 0.10],
      [cx + s * r * 0.30, headY + r * 0.12],
      [cx + s * r * 0.20, headY + r * 0.10],
      [cx + s * r * 0.18, headY - r * 0.10],
    ], hexOf(HAIR));
  }
  // 眉眼（威严：眉压低）
  ctx.fillStyle = INK;
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.arc(cx + s * r * 0.10, headY + r * 0.02, Math.max(1, r * 0.05), 0, TAU);
    ctx.fill();
    line(ctx, cx + s * r * 0.04, headY - r * 0.09, cx + s * r * 0.16, headY - r * 0.05, INK, Math.max(1, r * 0.045));
  }
  // 长须：三绺垂胸（上一版做成一片宽带，远看像白围兜）
  for (const [ox, len, sway] of [[-0.11, 0.62, -0.05], [0, 0.78, 0], [0.11, 0.62, 0.05]] as const) {
    ctx.beginPath();
    ctx.moveTo(cx + r * (ox - 0.055), headY + r * 0.24);
    ctx.quadraticCurveTo(cx + r * (ox + sway - 0.05), headY + r * (0.24 + len * 0.6), cx + r * (ox + sway), headY + r * (0.24 + len));
    ctx.quadraticCurveTo(cx + r * (ox + sway + 0.05), headY + r * (0.24 + len * 0.6), cx + r * (ox + 0.055), headY + r * 0.24);
    ctx.closePath();
    ctx.fillStyle = hexOf(BEARD);
    ctx.fill();
    ctx.strokeStyle = rgba(0x1a1208, 0.5);
    ctx.lineWidth = Math.max(0.8, lw * 0.45);
    ctx.stroke();
  }

  // v1.2.41 老祖金饰：眉心金印 + 双肩云肩金弧（高冠金顶之外再补两处金边）
  fillPoly(ctx, [
    [cx, headY - r * 0.05], [cx + r * 0.06, headY + r * 0.02],
    [cx, headY + r * 0.09], [cx - r * 0.06, headY + r * 0.02],
  ], hexOf(GOLD));
  for (const s of [-1, 1]) {
    line(ctx, cx + s * r * 0.50, shoulderY + r * 0.16, cx + s * r * 0.27, shoulderY - r * 0.02,
      hexOf(GOLD), Math.max(1.2, lw * 0.85));
    line(ctx, cx + s * r * 0.44, shoulderY + r * 0.28, cx + s * r * 0.24, shoulderY + r * 0.12,
      rgba(GOLD, 0.72), Math.max(0.9, lw * 0.6));
  }

  patriarchCrown(ctx, cx, headY, r, hexOf(robe.dark), lw);

  // ---- 五行幡（右手，长杆 + 旗面）----
  const sx = cx + r * 0.88;
  const topY = cy - r * 1.10;
  line(ctx, sx, topY, sx, hemY - r * 0.10, '#3a2b1c', Math.max(1.4, lw * 0.9));
  ctx.beginPath();
  ctx.moveTo(sx, topY + r * 0.06);
  ctx.lineTo(sx + r * 0.42, topY + r * 0.22);
  ctx.lineTo(sx + r * 0.40, topY + r * 0.60);
  ctx.lineTo(sx, topY + r * 0.52);
  ctx.closePath();
  ctx.fillStyle = rgba(elC, 0.95);
  ctx.fill();
  ctx.strokeStyle = rgba(0x1a1208, 0.8);
  ctx.lineWidth = Math.max(0.9, lw * 0.7);
  ctx.stroke();
  // 旗上符胆
  line(ctx, sx + r * 0.08, topY + r * 0.20, sx + r * 0.34, topY + r * 0.28, hexOf(0xf7f2e4), Math.max(0.9, lw * 0.6));
  line(ctx, sx + r * 0.34, topY + r * 0.34, sx + r * 0.10, topY + r * 0.42, hexOf(0xf7f2e4), Math.max(0.9, lw * 0.6));
}

/**
 * 老祖背后的三枚悬浮符箓：单独一张纹理，靠 `setRotation` 绕本体转。
 * 不画进本体纹理 —— 否则会被墨线二值化成"套着黑圈的三团墨"。
 */
export function drawAncestorRing(
  ctx: CanvasRenderingContext2D,
  cx: number, cy: number,
  r: number,
  el: Element,
): void {
  const elC = ELEMENT_COLORS[el];
  const dist = r * 1.52;
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * TAU - Math.PI / 2;
    const px = cx + Math.cos(a) * dist;
    const py = cy + Math.sin(a) * dist;
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(a + Math.PI / 2);
    const w = r * 0.20;
    const h = r * 0.42;
    // 纸符
    fillPoly(ctx, [[-w, -h / 2], [w, -h / 2], [w, h / 2], [-w, h / 2]], rgba(0xf7f2e4, 0.95));
    inkPoly(ctx, [[-w, -h / 2], [w, -h / 2], [w, h / 2], [-w, h / 2]], Math.max(0.9, r * 0.05), 0.7);
    // 符胆折线
    ctx.beginPath();
    ctx.moveTo(-w * 0.5, -h * 0.24);
    ctx.lineTo(w * 0.5, -h * 0.04);
    ctx.lineTo(-w * 0.5, h * 0.16);
    ctx.strokeStyle = rgba(elC, 0.95);
    ctx.lineWidth = Math.max(1, r * 0.055);
    ctx.stroke();
    ctx.restore();
  }
}
