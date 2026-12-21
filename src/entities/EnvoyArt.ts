/**
 * 五行神使（天劫降临的五位天将）的矢量美术 —— 神像 / 佛像风重设计。
 *
 * 造型语汇取自中国传统神像与佛像：
 *   - **莲台**：仰覆莲瓣托起全身，底部压一条与五行同色的地面光环；
 *   - **头光 + 身光**：头光是不转的静态圆光（画在本体贴图里），
 *     身光是单独一张、局内持续 `setRotation` 的圆环背光；
 *   - **天衣飘带**：从两肩绕臂垂落，填最亮的一档色，是剪影最外沿；
 *   - **长耳垂 + 白毫 + 低眉**：一眼是「像」不是「兵」；
 *   - **胸前宝珠**：沿用 `ElementEmblem` 的五行纹章（形状 + 颜色双区分）。
 *
 * 五行差异落在四处：**身色**（沿用改造前的甲色，老玩家不用重新认）、
 * **法器剪影**（智慧剑 / 杨柳枝 / 净瓶+摩尼珠 / 火焰宝珠 / 须弥宝印）、
 * **背光纹样**（连珠锐芒 / 缠枝叶环 / 水波圆月 / 火焰舌 / 回纹方块）、
 * **面相**（怒目 / 慈悲 / 寂静 / 忿怒 / 沉稳）。
 *
 * 硬约束（改这份文件前先读）：
 *   1. 神使在局内只有约 87 世界像素高（r=30），所以**大色块 + 强剪影 + 少细节**，
 *      细节只放在背光纹样里；
 *   2. 背光层持续旋转，**必须径向对称** —— 椭圆身光、山岳纹这类不对称形状不能放进去；
 *   3. 本体过 `addInkOutline(…, 1.4)`，它按 `alpha > 205` 二值化取剪影再外扩描墨边，
 *      所以柔光（头光、地面光环）一律半透明画，不会被描成一圈脏环；
 *   4. 运行时只有 `art.setPosition`（呼吸浮动）和 `halo.setRotation`，不缩放、不做帧动画，
 *      全身所有形状都必须在同一张贴图里。
 */
import { ELEMENT_COLORS, Element } from '../systems/ElementSystem';
import { drawElementEmblem } from './ElementEmblem';
import {
  GOLD, HAIR, INK_RGB, SKIN, SKIN_SHADOW, TAU,
  fillPoly, hexOf, inkPoly, line, rgba, type Pt,
} from './Art2D';

interface RobeSkin {
  base: number;
  light: number;
  dark: number;
  /** 袈裟 / 腰带 / 冠 / 莲瓣尖的金色 */
  trim: number;
}

/** 五套身色：沿用改造前的甲色，压在中低明度，纸面上靠墨线与金饰立住 */
const ROBE: Record<Exclude<Element, 'none'>, RobeSkin> = {
  metal: { base: 0x9fadb8, light: 0xd8e0e6, dark: 0x6c7a86, trim: 0xc9a227 },
  wood: { base: 0x3d7d55, light: 0x63a878, dark: 0x234a33, trim: 0xd9c56a },
  water: { base: 0x2f5d8c, light: 0x4d84b8, dark: 0x1b3757, trim: 0xc9a227 },
  fire: { base: 0xa8362a, light: 0xd05a42, dark: 0x671d16, trim: 0xf0c04a },
  earth: { base: 0x8a6a3c, light: 0xb08a54, dark: 0x54401f, trim: 0xd8b96a },
};

export function envoyArtSize(radius: number): number {
  return Math.ceil((radius * 2.0 + 30) * 2);
}

export function envoyHaloSize(radius: number): number {
  return Math.ceil((radius * 2.4 + 24) * 2);
}

// ==================== 小工具 ====================

function ring(
  ctx: CanvasRenderingContext2D,
  x: number, y: number, rad: number,
  style: string, lw: number,
): void {
  ctx.beginPath();
  ctx.arc(x, y, rad, 0, TAU);
  ctx.strokeStyle = style;
  ctx.lineWidth = lw;
  ctx.stroke();
}

/** 给当前路径描一条墨线（默认 0.92 不透明，压住形体的边） */
function strokeInk(ctx: CanvasRenderingContext2D, lw: number, alpha = 0.92): void {
  ctx.strokeStyle = rgba(INK_RGB, alpha);
  ctx.lineWidth = lw;
  ctx.lineJoin = 'round';
  ctx.stroke();
}

/** 莲瓣：up=true 仰莲（尖朝上），false 覆莲（尖朝下） */
function petal(
  ctx: CanvasRenderingContext2D,
  x: number, y: number, w: number, h: number,
  up: boolean, fill: string, lw: number,
): void {
  const d = up ? -1 : 1;
  ctx.beginPath();
  ctx.moveTo(x - w / 2, y);
  ctx.quadraticCurveTo(x - w / 2, y + d * h * 0.85, x, y + d * h);
  ctx.quadraticCurveTo(x + w / 2, y + d * h * 0.85, x + w / 2, y);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  strokeInk(ctx, lw * 0.75);
  ctx.beginPath();
  ctx.arc(x, y + d * h * 0.7, Math.max(0.8, w * 0.06), 0, TAU);
  ctx.fillStyle = rgba(GOLD, 0.85);
  ctx.fill();
}

// ==================== 身光（旋转层） ====================

/**
 * 背后的身光：径向渐变底 + 双环 + 16 道放射 + 元素纹样环。
 *
 * 整层**径向对称**，因为局内靠 `halo.setRotation(phase * 0.5)` 持续旋转；
 * 只画静态形态，边缘永远是纹理的硬边。
 */
export function drawEnvoyHalo(
  ctx: CanvasRenderingContext2D,
  cx: number, cy: number,
  r: number,
  el: Element,
): void {
  const c = ELEMENT_COLORS[el];
  const lw = Math.max(1, r * 0.045);

  // 底：径向渐变（中心亮、边缘归零）
  const grd = ctx.createRadialGradient(cx, cy, r * 0.25, cx, cy, r * 1.95);
  grd.addColorStop(0, rgba(c, 0.22));
  grd.addColorStop(0.55, rgba(c, 0.1));
  grd.addColorStop(0.85, rgba(c, 0.03));
  grd.addColorStop(1, rgba(c, 0));
  ctx.fillStyle = grd;
  ctx.beginPath();
  ctx.arc(cx, cy, r * 1.95, 0, TAU);
  ctx.fill();

  // 身光双环
  ring(ctx, cx, cy, r * 1.62, rgba(c, 0.5), Math.max(1.4, r * 0.05));
  ring(ctx, cx, cy, r * 1.74, rgba(GOLD, 0.38), Math.max(1, r * 0.03));

  // 放射（16 道，长短交替）
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * TAU;
    const long = i % 2 === 0;
    const r0 = r * 0.92;
    const r1 = r * (long ? 1.58 : 1.3);
    const w = r * (long ? 0.085 : 0.06);
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
    ctx.lineTo(cx + Math.cos(a - w) * (r0 + r * 0.2), cy + Math.sin(a - w) * (r0 + r * 0.2));
    ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
    ctx.lineTo(cx + Math.cos(a + w) * (r0 + r * 0.2), cy + Math.sin(a + w) * (r0 + r * 0.2));
    ctx.closePath();
    ctx.fillStyle = rgba(c, long ? 0.3 : 0.18);
    ctx.fill();
  }

  // 元素纹样环
  if (el === 'metal') {
    // 金：24 颗连珠 + 8 道锐利金芒
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * TAU;
      ctx.beginPath();
      ctx.arc(cx + Math.cos(a) * r * 1.68, cy + Math.sin(a) * r * 1.68, Math.max(1, r * 0.045), 0, TAU);
      ctx.fillStyle = rgba(GOLD, 0.85);
      ctx.fill();
    }
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU + TAU / 16;
      const r0 = r * 1.0;
      const r1 = r * 1.5;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
      ctx.lineTo(cx + Math.cos(a - 0.1) * (r0 + r * 0.14), cy + Math.sin(a - 0.1) * (r0 + r * 0.14));
      ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
      ctx.lineTo(cx + Math.cos(a + 0.1) * (r0 + r * 0.14), cy + Math.sin(a + 0.1) * (r0 + r * 0.14));
      ctx.closePath();
      ctx.fillStyle = rgba(0xfff3c4, 0.42);
      ctx.fill();
    }
  } else if (el === 'wood') {
    // 木：12 片缠枝叶
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * TAU;
      const rr = r * 1.28;
      const len = r * 0.34;
      const wid = r * 0.15;
      ctx.save();
      ctx.translate(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
      ctx.rotate(a);
      ctx.beginPath();
      ctx.moveTo(-len * 0.5, 0);
      ctx.quadraticCurveTo(0, -wid, len * 0.5, 0);
      ctx.quadraticCurveTo(0, wid, -len * 0.5, 0);
      ctx.fillStyle = rgba(0x9be08a, 0.42);
      ctx.fill();
      ctx.strokeStyle = rgba(0x2e6b3d, 0.6);
      ctx.lineWidth = lw * 0.7;
      ctx.stroke();
      ctx.restore();
    }
    ring(ctx, cx, cy, r * 1.06, rgba(0x9be08a, 0.4), lw * 0.9);
  } else if (el === 'water') {
    // 水：双层水波纹环 + 圆月内环
    const waves: Array<[number, number, number, number]> = [
      [r * 1.24, r * 0.05, 20, 0.55],
      [r * 1.44, r * 0.045, 26, 0.4],
    ];
    for (const [rr, amp, n, al] of waves) {
      ctx.beginPath();
      for (let i = 0; i <= 180; i++) {
        const a = (i / 180) * TAU;
        const rad = rr + Math.sin(a * n) * amp;
        const x = cx + Math.cos(a) * rad;
        const y = cy + Math.sin(a) * rad;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.strokeStyle = rgba(0x9fd8ff, al);
      ctx.lineWidth = lw;
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(cx, cy, r * 1.06, 0, TAU);
    ctx.fillStyle = rgba(0xdff1ff, 0.22);
    ctx.fill();
    ring(ctx, cx, cy, r * 1.06, rgba(0xdff1ff, 0.5), lw);
  } else if (el === 'fire') {
    // 火：12 簇火焰舌
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * TAU;
      const rr = r * 1.14;
      const len = r * 0.44;
      const wid = r * 0.16;
      ctx.save();
      ctx.translate(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
      ctx.rotate(a);
      ctx.beginPath();
      ctx.moveTo(0, -wid);
      ctx.bezierCurveTo(len * 0.45, -wid * 0.9, len * 0.7, -wid * 0.2, len, 0);
      ctx.bezierCurveTo(len * 0.6, wid * 0.5, len * 0.35, wid * 0.9, 0, wid);
      ctx.closePath();
      ctx.fillStyle = rgba(i % 2 ? 0xff9d4d : 0xffd166, 0.42);
      ctx.fill();
      ctx.restore();
    }
    ring(ctx, cx, cy, r * 1.06, rgba(0xffb04d, 0.5), lw * 1.1);
  } else {
    // 土：16 块回纹方 + 8 道山岳齿
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * TAU;
      ctx.save();
      ctx.translate(cx + Math.cos(a) * r * 1.46, cy + Math.sin(a) * r * 1.46);
      ctx.rotate(a);
      const s = r * 0.085;
      ctx.fillStyle = rgba(0xd8b96a, 0.5);
      ctx.fillRect(-s, -s, s * 2, s * 2);
      ctx.restore();
    }
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU + TAU / 16;
      ctx.save();
      ctx.translate(cx + Math.cos(a) * r * 1.16, cy + Math.sin(a) * r * 1.16);
      ctx.rotate(a);
      ctx.beginPath();
      ctx.moveTo(-r * 0.13, r * 0.1);
      ctx.lineTo(0, -r * 0.14);
      ctx.lineTo(r * 0.13, r * 0.1);
      ctx.closePath();
      ctx.fillStyle = rgba(0xc9a227, 0.34);
      ctx.fill();
      ctx.restore();
    }
    ring(ctx, cx, cy, r * 1.06, rgba(0xd8b96a, 0.45), lw * 1.1);
  }
}

// ==================== 本体（静态层） ====================

/**
 * 神使本体：莲台 + 天衣飘带 + 头光 + 下裳 / 躯干 / 袈裟 + 手臂 + 法器 + 面相。
 *
 * 全部**不透明填充** + 墨线勾边（`addInkOutline` 按 alpha>205 二值化）；
 * 头光与地面光环按半透明画，不会被描成一圈脏环。
 */
export function drawEnvoyArt(
  ctx: CanvasRenderingContext2D,
  cx: number, cy: number,
  r: number,
  el: Element,
): void {
  const skin = ROBE[el as Exclude<Element, 'none'>];
  const elC = ELEMENT_COLORS[el];
  const lw = Math.max(1.15, r * 0.056);

  const headCY = cy - r * 1.0;
  const headR = r * 0.27;
  const shoulderY = cy - r * 0.56;
  const chestTop = cy - r * 0.6;
  const waistY = cy + r * 0.04;
  const robeBottom = cy + r * 0.9;
  const lotusCY = cy + r * 1.06;

  // ---- 0. 地面光环（半透明，不进描边） ----
  {
    const gy = cy + r * 1.1;
    const gg = ctx.createRadialGradient(cx, gy, r * 0.15, cx, gy, r * 1.25);
    gg.addColorStop(0, rgba(elC, 0.34));
    gg.addColorStop(1, rgba(elC, 0));
    ctx.save();
    ctx.translate(cx, gy);
    ctx.scale(1, 0.34);
    ctx.translate(-cx, -gy);
    ctx.fillStyle = gg;
    ctx.beginPath();
    ctx.arc(cx, gy, r * 1.25, 0, TAU);
    ctx.fill();
    ctx.restore();
  }

  // ---- 1. 头光（静态，不旋转） ----
  {
    const hg = ctx.createRadialGradient(cx, headCY, headR * 0.5, cx, headCY, r * 0.62);
    hg.addColorStop(0, rgba(elC, 0.4));
    hg.addColorStop(0.7, rgba(elC, 0.15));
    hg.addColorStop(1, rgba(elC, 0));
    ctx.fillStyle = hg;
    ctx.beginPath();
    ctx.arc(cx, headCY, r * 0.62, 0, TAU);
    ctx.fill();
    ring(ctx, cx, headCY, r * 0.47, rgba(GOLD, 0.62), Math.max(1, r * 0.04));
    ring(ctx, cx, headCY, r * 0.54, rgba(elC, 0.45), Math.max(0.8, r * 0.025));
  }

  // ---- 2. 天衣飘带（最外沿的剪影） ----
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(cx + s * r * 0.4, shoulderY + r * 0.02);
    ctx.bezierCurveTo(cx + s * r * 1.04, shoulderY - r * 0.32, cx + s * r * 1.2, cy + r * 0.28, cx + s * r * 0.82, cy + r * 0.84);
    ctx.bezierCurveTo(cx + s * r * 1.0, cy + r * 0.28, cx + s * r * 0.88, shoulderY + r * 0.06, cx + s * r * 0.4, shoulderY + r * 0.26);
    ctx.closePath();
    ctx.fillStyle = hexOf(skin.light);
    ctx.fill();
    strokeInk(ctx, lw * 0.85);
  }

  // ---- 3. 莲台 ----
  {
    ctx.beginPath();
    ctx.ellipse(cx, lotusCY + r * 0.12, r * 0.8, r * 0.17, 0, 0, TAU);
    ctx.fillStyle = hexOf(skin.dark);
    ctx.fill();
    strokeInk(ctx, lw * 0.85);
    // 下层覆莲
    for (const dx of [-0.54, -0.18, 0.18, 0.54]) {
      petal(ctx, cx + r * dx, lotusCY + r * 0.13, r * 0.34, r * 0.24, false, hexOf(skin.base), lw);
    }
    // 上层仰莲
    for (const dx of [-0.63, -0.32, 0, 0.32, 0.63]) {
      petal(ctx, cx + r * dx, lotusCY + r * 0.06, r * 0.3, r * 0.3, true, hexOf(skin.light), lw);
    }
  }

  // ---- 4. 下裳 ----
  {
    const robe: Pt[] = [
      [cx - r * 0.36, waistY],
      [cx + r * 0.36, waistY],
      [cx + r * 0.66, robeBottom],
      [cx - r * 0.66, robeBottom],
    ];
    fillPoly(ctx, robe, hexOf(skin.base));
    inkPoly(ctx, robe, lw);
    for (const t of [-0.34, 0, 0.34]) {
      line(ctx, cx + r * t * 0.86, waistY + r * 0.14, cx + r * t * 1.5, robeBottom - r * 0.07, rgba(INK_RGB, 0.26), Math.max(0.9, lw * 0.5));
    }
    const apron: Pt[] = [
      [cx - r * 0.2, waistY + r * 0.08],
      [cx + r * 0.2, waistY + r * 0.08],
      [cx + r * 0.27, robeBottom - r * 0.04],
      [cx - r * 0.27, robeBottom - r * 0.04],
    ];
    fillPoly(ctx, apron, hexOf(skin.trim));
    inkPoly(ctx, apron, lw * 0.75);
  }

  // ---- 5. 躯干 + 袈裟 + 腰带 ----
  {
    const torso: Pt[] = [
      [cx - r * 0.42, shoulderY],
      [cx + r * 0.42, shoulderY],
      [cx + r * 0.34, waistY],
      [cx - r * 0.34, waistY],
    ];
    fillPoly(ctx, torso, hexOf(skin.dark));
    fillPoly(ctx, [
      [cx - r * 0.42, shoulderY],
      [cx - r * 0.1, shoulderY],
      [cx - r * 0.08, waistY],
      [cx - r * 0.34, waistY],
    ], rgba(skin.base, 0.8));
    inkPoly(ctx, torso, lw);
    const sash: Pt[] = [
      [cx - r * 0.42, shoulderY],
      [cx - r * 0.15, shoulderY],
      [cx + r * 0.34, waistY - r * 0.1],
      [cx + r * 0.34, waistY],
      [cx + r * 0.08, waistY],
    ];
    fillPoly(ctx, sash, hexOf(skin.trim));
    inkPoly(ctx, sash, lw * 0.75);
    const belt: Pt[] = [
      [cx - r * 0.37, waistY - r * 0.05],
      [cx + r * 0.37, waistY - r * 0.05],
      [cx + r * 0.37, waistY + r * 0.08],
      [cx - r * 0.37, waistY + r * 0.08],
    ];
    fillPoly(ctx, belt, hexOf(skin.light));
    inkPoly(ctx, belt, lw * 0.7);
  }

  // ---- 6. 璎珞 + 胸前宝珠 ----
  {
    ctx.beginPath();
    ctx.arc(cx, chestTop + r * 0.02, r * 0.27, Math.PI * 0.16, Math.PI * 0.84);
    ctx.strokeStyle = rgba(GOLD, 0.95);
    ctx.lineWidth = Math.max(1, r * 0.035);
    ctx.stroke();
    for (const t of [-0.55, 0, 0.55]) {
      ctx.beginPath();
      ctx.arc(cx + r * 0.27 * Math.sin(t), chestTop + r * 0.02 + r * 0.27 * Math.cos(t) * 0.98, Math.max(0.9, r * 0.035), 0, TAU);
      ctx.fillStyle = hexOf(GOLD);
      ctx.fill();
    }
    const jx = cx;
    const jy = chestTop + r * 0.36;
    ctx.beginPath();
    ctx.arc(jx, jy, r * 0.2, 0, TAU);
    ctx.fillStyle = hexOf(skin.trim);
    ctx.fill();
    strokeInk(ctx, lw * 0.7);
    // 统一五行纹章（与坊市 / 图鉴 / 伤害明细同源）
    drawElementEmblem(ctx, jx, jy, r * 0.165, el);
  }

  // ---- 7. 手臂 ----
  const handL: Pt = [cx - r * 0.72, shoulderY - r * 0.04]; // 左手：持法器
  const handR: Pt = [cx + r * 0.62, shoulderY + r * 0.08]; // 右手：施无畏印
  {
    // 左臂：上臂外展 + 前臂上扬
    const upL: Pt[] = [
      [cx - r * 0.4, shoulderY + r * 0.02],
      [cx - r * 0.58, shoulderY + r * 0.12],
      [cx - r * 0.66, cy + r * 0.08],
      [cx - r * 0.5, cy + r * 0.1],
    ];
    fillPoly(ctx, upL, hexOf(skin.base));
    inkPoly(ctx, upL, lw * 0.75);
    const foreL: Pt[] = [
      [cx - r * 0.63, cy + r * 0.04],
      [cx - r * 0.76, cy + r * 0.06],
      [cx - r * 0.77, shoulderY - r * 0.02],
      [cx - r * 0.64, shoulderY],
    ];
    fillPoly(ctx, foreL, hexOf(skin.light));
    inkPoly(ctx, foreL, lw * 0.75);
    // 右臂：上臂下垂 + 前臂竖起，掌心朝外
    const upR: Pt[] = [
      [cx + r * 0.4, shoulderY + r * 0.02],
      [cx + r * 0.56, shoulderY + r * 0.14],
      [cx + r * 0.56, cy + r * 0.14],
      [cx + r * 0.4, cy + r * 0.1],
    ];
    fillPoly(ctx, upR, hexOf(skin.base));
    inkPoly(ctx, upR, lw * 0.75);
    const foreR: Pt[] = [
      [cx + r * 0.56, cy + r * 0.1],
      [cx + r * 0.68, cy + r * 0.12],
      [cx + r * 0.68, shoulderY + r * 0.16],
      [cx + r * 0.56, shoulderY + r * 0.16],
    ];
    fillPoly(ctx, foreR, hexOf(skin.light));
    inkPoly(ctx, foreR, lw * 0.75);
  }

  // ---- 8. 法器（先画法器，再压手） ----
  {
    const wx = handL[0];
    const wy = handL[1];
    if (el === 'metal') {
      // 智慧剑：剑尖朝上
      const guard = wy - r * 0.2;
      const tip = wy - r * 1.08;
      const blade: Pt[] = [
        [wx - r * 0.075, guard],
        [wx + r * 0.075, guard],
        [wx + r * 0.055, tip + r * 0.16],
        [wx, tip],
        [wx - r * 0.055, tip + r * 0.16],
      ];
      fillPoly(ctx, blade, '#f6f2e6');
      inkPoly(ctx, blade, lw * 0.6, 0.8);
      line(ctx, wx, guard - r * 0.04, wx, tip + r * 0.18, rgba(INK_RGB, 0.32), Math.max(0.8, lw * 0.4));
      const gd: Pt[] = [
        [wx - r * 0.17, guard - r * 0.03],
        [wx + r * 0.17, guard - r * 0.03],
        [wx + r * 0.13, guard + r * 0.05],
        [wx - r * 0.13, guard + r * 0.05],
      ];
      fillPoly(ctx, gd, hexOf(skin.trim));
      inkPoly(ctx, gd, lw * 0.65);
      line(ctx, wx, guard + r * 0.05, wx, wy + r * 0.14, hexOf(skin.dark), Math.max(1.4, r * 0.07));
    } else if (el === 'wood') {
      // 杨柳枝
      ctx.beginPath();
      ctx.moveTo(wx, wy + r * 0.16);
      ctx.bezierCurveTo(wx - r * 0.06, wy - r * 0.4, wx - r * 0.34, wy - r * 0.72, wx - r * 0.16, wy - r * 1.06);
      ctx.strokeStyle = rgba(INK_RGB, 0.9);
      ctx.lineWidth = Math.max(1.4, r * 0.07);
      ctx.lineCap = 'round';
      ctx.stroke();
      ctx.strokeStyle = '#5b4a2a';
      ctx.lineWidth = Math.max(1, r * 0.04);
      ctx.stroke();
      const leaves: Array<[number, number, number]> = [
        [-0.16, -0.36, -0.5],
        [0.1, -0.52, 0.5],
        [-0.28, -0.68, -0.7],
        [-0.02, -0.84, 0.4],
        [-0.2, -1.0, -0.2],
      ];
      for (const [dx, dy, rot] of leaves) {
        ctx.save();
        ctx.translate(wx + r * dx, wy + r * dy);
        ctx.rotate(rot);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.quadraticCurveTo(r * 0.09, -r * 0.1, 0, -r * 0.24);
        ctx.quadraticCurveTo(-r * 0.09, -r * 0.1, 0, 0);
        ctx.fillStyle = '#7fd08a';
        ctx.fill();
        strokeInk(ctx, lw * 0.5, 0.85);
        ctx.restore();
      }
    } else if (el === 'water') {
      // 净瓶 + 摩尼珠
      const bx = wx;
      const by = wy - r * 0.3;
      ctx.beginPath();
      ctx.moveTo(bx - r * 0.05, by - r * 0.3);
      ctx.lineTo(bx + r * 0.05, by - r * 0.3);
      ctx.lineTo(bx + r * 0.07, by - r * 0.18);
      ctx.bezierCurveTo(bx + r * 0.3, by - r * 0.06, bx + r * 0.26, by + r * 0.24, bx, by + r * 0.26);
      ctx.bezierCurveTo(bx - r * 0.26, by + r * 0.24, bx - r * 0.3, by - r * 0.06, bx - r * 0.07, by - r * 0.18);
      ctx.closePath();
      ctx.fillStyle = '#e7f4ff';
      ctx.fill();
      strokeInk(ctx, lw * 0.7);
      ctx.beginPath();
      ctx.arc(bx, by + r * 0.02, r * 0.11, 0, TAU);
      ctx.fillStyle = rgba(ELEMENT_COLORS.water, 0.85);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(bx, by - r * 0.44, r * 0.1, 0, TAU);
      ctx.fillStyle = '#dff1ff';
      ctx.fill();
      strokeInk(ctx, lw * 0.5);
    } else if (el === 'fire') {
      // 火焰宝珠
      const bx = wx;
      const by = wy - r * 0.32;
      ctx.beginPath();
      ctx.moveTo(bx, by - r * 0.46);
      ctx.bezierCurveTo(bx + r * 0.3, by - r * 0.14, bx + r * 0.24, by + r * 0.24, bx, by + r * 0.24);
      ctx.bezierCurveTo(bx - r * 0.24, by + r * 0.24, bx - r * 0.28, by - r * 0.06, bx - r * 0.08, by - r * 0.14);
      ctx.bezierCurveTo(bx - r * 0.04, by - r * 0.28, bx, by - r * 0.36, bx, by - r * 0.46);
      ctx.closePath();
      ctx.fillStyle = '#ff8a3c';
      ctx.fill();
      strokeInk(ctx, lw * 0.7);
      ctx.beginPath();
      ctx.arc(bx, by + r * 0.04, r * 0.13, 0, TAU);
      ctx.fillStyle = '#ffe08a';
      ctx.fill();
    } else {
      // 须弥宝印
      const bx = wx;
      const by = wy - r * 0.24;
      const sq: Pt[] = [
        [bx - r * 0.2, by - r * 0.1],
        [bx + r * 0.2, by - r * 0.1],
        [bx + r * 0.2, by + r * 0.2],
        [bx - r * 0.2, by + r * 0.2],
      ];
      fillPoly(ctx, sq, hexOf(skin.trim));
      inkPoly(ctx, sq, lw * 0.7);
      const top: Pt[] = [
        [bx - r * 0.2, by - r * 0.1],
        [bx + r * 0.2, by - r * 0.1],
        [bx + r * 0.15, by - r * 0.2],
        [bx - r * 0.15, by - r * 0.2],
      ];
      fillPoly(ctx, top, hexOf(skin.light));
      inkPoly(ctx, top, lw * 0.6);
      ctx.beginPath();
      ctx.arc(bx, by - r * 0.3, r * 0.11, 0, TAU);
      ctx.fillStyle = hexOf(skin.base);
      ctx.fill();
      strokeInk(ctx, lw * 0.6);
      line(ctx, bx - r * 0.09, by + r * 0.05, bx + r * 0.09, by + r * 0.05, rgba(INK_RGB, 0.45), Math.max(0.9, lw * 0.45));
    }
  }

  // ---- 9. 手 ----
  {
    // 左手：握拳
    ctx.beginPath();
    ctx.ellipse(handL[0], handL[1], r * 0.1, r * 0.12, 0, 0, TAU);
    ctx.fillStyle = hexOf(SKIN);
    ctx.fill();
    strokeInk(ctx, lw * 0.6);
    // 右手：施无畏印，掌心朝外 + 两道指缝
    const hx = handR[0];
    const hy = handR[1];
    ctx.beginPath();
    ctx.moveTo(hx - r * 0.085, hy + r * 0.12);
    ctx.lineTo(hx - r * 0.085, hy - r * 0.08);
    ctx.quadraticCurveTo(hx - r * 0.085, hy - r * 0.2, hx, hy - r * 0.2);
    ctx.quadraticCurveTo(hx + r * 0.085, hy - r * 0.2, hx + r * 0.085, hy - r * 0.08);
    ctx.lineTo(hx + r * 0.085, hy + r * 0.12);
    ctx.closePath();
    ctx.fillStyle = hexOf(SKIN);
    ctx.fill();
    strokeInk(ctx, lw * 0.6);
    for (const t of [-0.03, 0.03]) {
      line(ctx, hx + r * t, hy - r * 0.17, hx + r * t, hy - r * 0.04, rgba(INK_RGB, 0.35), Math.max(0.7, lw * 0.35));
    }
  }

  // ---- 10. 颈 + 头 + 耳 + 发 + 肉髻 + 金冠 + 面相 ----
  {
    fillPoly(ctx, [
      [cx - r * 0.09, chestTop - r * 0.02],
      [cx + r * 0.09, chestTop - r * 0.02],
      [cx + r * 0.09, chestTop - r * 0.14],
      [cx - r * 0.09, chestTop - r * 0.14],
    ], hexOf(SKIN_SHADOW));

    // 长耳垂
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.ellipse(cx + s * headR * 0.98, headCY + headR * 0.2, headR * 0.17, headR * 0.48, 0, 0, TAU);
      ctx.fillStyle = hexOf(SKIN);
      ctx.fill();
      strokeInk(ctx, lw * 0.55);
    }

    // 脸
    ctx.beginPath();
    ctx.ellipse(cx, headCY, headR * 0.94, headR * 1.06, 0, 0, TAU);
    ctx.fillStyle = hexOf(SKIN);
    ctx.fill();
    strokeInk(ctx, lw * 0.65);

    // 发（火神用赤发）
    const hair = el === 'fire' ? 0x7a1c14 : HAIR;
    ctx.beginPath();
    ctx.ellipse(cx, headCY - headR * 0.5, headR * 0.98, headR * 0.62, 0, Math.PI, TAU);
    ctx.fillStyle = hexOf(hair);
    ctx.fill();
    strokeInk(ctx, lw * 0.55);

    // 肉髻
    ctx.beginPath();
    ctx.ellipse(cx, headCY - headR * 1.2, headR * 0.44, headR * 0.36, 0, 0, TAU);
    ctx.fillStyle = hexOf(hair);
    ctx.fill();
    strokeInk(ctx, lw * 0.55);

    // 金冠
    const crown: Pt[] = [
      [cx - headR * 0.95, headCY - headR * 0.56],
      [cx + headR * 0.95, headCY - headR * 0.56],
      [cx + headR * 0.8, headCY - headR * 0.86],
      [cx, headCY - headR * 1.04],
      [cx - headR * 0.8, headCY - headR * 0.86],
    ];
    fillPoly(ctx, crown, hexOf(skin.trim));
    inkPoly(ctx, crown, lw * 0.55);
    ctx.beginPath();
    ctx.arc(cx, headCY - headR * 0.76, Math.max(0.8, headR * 0.11), 0, TAU);
    ctx.fillStyle = hexOf(elC);
    ctx.fill();

    // 白毫
    ctx.beginPath();
    ctx.arc(cx, headCY - headR * 0.16, Math.max(0.8, headR * 0.09), 0, TAU);
    ctx.fillStyle = hexOf(GOLD);
    ctx.fill();

    for (const s of [-1, 1]) {
      // 眉
      ctx.beginPath();
      if (el === 'metal' || el === 'fire') {
        // 怒目：内高外低
        ctx.moveTo(cx + s * headR * 0.16, headCY - headR * 0.3);
        ctx.lineTo(cx + s * headR * 0.74, headCY - headR * 0.06);
        ctx.strokeStyle = rgba(INK_RGB, 0.95);
        ctx.lineWidth = Math.max(0.9, headR * 0.14);
        ctx.lineCap = 'round';
        ctx.stroke();
      } else if (el === 'earth') {
        // 沉稳：粗平眉
        ctx.moveTo(cx + s * headR * 0.16, headCY - headR * 0.16);
        ctx.lineTo(cx + s * headR * 0.74, headCY - headR * 0.2);
        ctx.strokeStyle = rgba(INK_RGB, 0.95);
        ctx.lineWidth = Math.max(1.1, headR * 0.2);
        ctx.lineCap = 'round';
        ctx.stroke();
      } else {
        // 慈悲 / 寂静：弯眉
        ctx.moveTo(cx + s * headR * 0.16, headCY - headR * 0.14);
        ctx.quadraticCurveTo(cx + s * headR * 0.45, headCY - headR * 0.34, cx + s * headR * 0.74, headCY - headR * 0.14);
        ctx.strokeStyle = rgba(INK_RGB, 0.9);
        ctx.lineWidth = Math.max(0.8, headR * 0.11);
        ctx.stroke();
      }

      // 眼
      if (el === 'metal' || el === 'fire' || el === 'earth') {
        // 圆睁
        ctx.beginPath();
        ctx.ellipse(cx + s * headR * 0.44, headCY + headR * 0.12, headR * 0.15, headR * 0.13, 0, 0, TAU);
        ctx.fillStyle = rgba(INK_RGB, 0.95);
        ctx.fill();
      } else if (el === 'wood') {
        // 垂目
        ctx.beginPath();
        ctx.moveTo(cx + s * headR * 0.26, headCY + headR * 0.1);
        ctx.quadraticCurveTo(cx + s * headR * 0.44, headCY + headR * 0.22, cx + s * headR * 0.62, headCY + headR * 0.1);
        ctx.strokeStyle = rgba(INK_RGB, 0.9);
        ctx.lineWidth = Math.max(0.8, headR * 0.11);
        ctx.stroke();
      } else {
        // 闭目
        ctx.beginPath();
        ctx.moveTo(cx + s * headR * 0.26, headCY + headR * 0.14);
        ctx.lineTo(cx + s * headR * 0.62, headCY + headR * 0.14);
        ctx.strokeStyle = rgba(INK_RGB, 0.85);
        ctx.lineWidth = Math.max(0.8, headR * 0.1);
        ctx.stroke();
      }
    }

    // 唇
    if (el === 'fire') {
      // 忿怒：张口
      ctx.beginPath();
      ctx.ellipse(cx, headCY + headR * 0.56, headR * 0.26, headR * 0.15, 0, 0, TAU);
      ctx.fillStyle = '#7a1c14';
      ctx.fill();
    } else if (el === 'wood') {
      // 含笑
      ctx.beginPath();
      ctx.moveTo(cx - headR * 0.26, headCY + headR * 0.5);
      ctx.quadraticCurveTo(cx, headCY + headR * 0.68, cx + headR * 0.26, headCY + headR * 0.5);
      ctx.strokeStyle = '#a23b2c';
      ctx.lineWidth = Math.max(0.8, headR * 0.11);
      ctx.stroke();
    } else {
      line(ctx, cx - headR * 0.22, headCY + headR * 0.56, cx + headR * 0.22, headCY + headR * 0.56, '#a23b2c', Math.max(0.8, headR * 0.1));
    }
  }
}
