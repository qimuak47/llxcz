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
const DISCIPLE_ROBE: Robe = { base: 0x9884c6, light: 0xe8e0f8, dark: 0x5b498c };
const ANCESTOR_ROBE: Robe = { base: 0x58388c, light: 0x8862c4, dark: 0x2c174c };
/**
 * 内门执事：石青道袍。
 *
 * 为什么不是"更深的紫"：老祖已经是深紫，执事再用紫就分不出层级；
 * 石青（Y≈0.16）与弟子（0xa0 系浅紫，Y≈0.42）差了 60%+，同屏一眼能分出谁更强。
 */
const INNER_ROBE: Robe = { base: 0x3b6f8e, light: 0x72a6c4, dark: 0x1d3f58 };

/** 弟子层级：外门（普通）/ 内门执事（精英中的精英） */
export type DiscipleTier = 'outer' | 'inner';

/** 纹理边长：盖住脚下光环、道冠、背后符环的最大外扩 */
export const ELITE_BAKE_SS = 2;
export function eliteArtSize(radius: number): number {
  return Math.ceil((radius * 1.7 + 18) * 2 * ELITE_BAKE_SS);
}

/** 背后符环的纹理边长（独立一张，跟着 phase 转） */
export function eliteRingSize(radius: number): number {
  return Math.ceil((radius * 2.1 + 14) * 2 * ELITE_BAKE_SS);
}

/** 地面光环的 Element 版本（Art2D 只认颜色值） */
function aura(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, el: Element): void {
  groundAura(ctx, cx, cy, r, ELEMENT_COLORS[el]);
}

/** 五行重彩辅助色（云肩 / 披帛 / 法器主色；比 1px 滚边醒目得多，远距一眼分五行） */
interface ElAccent { main: string; light: string; dark: string; soft: string; }
const EL_ACCENT: Record<string, ElAccent> = {
  metal: { main: '#d9b34f', light: '#f6dc8e', dark: '#9c7120', soft: '#fff3d2' },
  wood:  { main: '#45975c', light: '#7bc98a', dark: '#265e38', soft: '#dcf5df' },
  water: { main: '#3d90bd', light: '#82cdec', dark: '#21587a', soft: '#e0f5fd' },
  fire:  { main: '#cf4433', light: '#f27256', dark: '#8c251a', soft: '#ffe4dc' },
  earth: { main: '#c48b3d', light: '#e6b86b', dark: '#84561f', soft: '#f9ecd2' },
};

const GOLD_HEX = '#d6ac4c';
const GOLD_HI = '#f6dfa0';
const GOLD_DK = '#946b22';
const INK_STR = 'rgba(26,18,8,0.92)';

function ePoly(
  ctx: CanvasRenderingContext2D, pts: Pt[], fill: string | CanvasGradient, lw: number, stroke = INK_STR,
): void {
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  if (lw > 0) {
    ctx.strokeStyle = stroke; ctx.lineWidth = lw; ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.stroke();
  }
  ctx.restore();
}

function eOval(
  ctx: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number,
  fill: string | CanvasGradient, lw: number, rot = 0,
): void {
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(x, y, Math.max(0.1, rx), Math.max(0.1, ry), rot, 0, TAU);
  ctx.fillStyle = fill;
  ctx.fill();
  if (lw > 0) { ctx.strokeStyle = INK_STR; ctx.lineWidth = lw; ctx.stroke(); }
  ctx.restore();
}

function eLine(ctx: CanvasRenderingContext2D, pts: Pt[], color: string, w: number): void {
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
  ctx.strokeStyle = color; ctx.lineWidth = w; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.stroke();
  ctx.restore();
}

function eLin(ctx: CanvasRenderingContext2D, y0: number, y1: number, c0: string, c1: string, c2: string): CanvasGradient {
  const g = ctx.createLinearGradient(-y1 * 0.4, y0, y1 * 0.4, y1);
  g.addColorStop(0, c0);
  g.addColorStop(0.5, c1);
  g.addColorStop(1, c2);
  return g;
}

function eRobeGrad(ctx: CanvasRenderingContext2D, y0: number, y1: number, robe: Robe): CanvasGradient {
  return eLin(ctx, y0, y1, hexOf(robe.light), hexOf(robe.base), hexOf(robe.dark));
}

function eGoldFill(ctx: CanvasRenderingContext2D, y0: number, y1: number): CanvasGradient {
  return eLin(ctx, y0, y1, GOLD_HI, GOLD_HEX, GOLD_DK);
}

function eSkinFill(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): CanvasGradient {
  const g = ctx.createRadialGradient(x - r * 0.25, y - r * 0.3, r * 0.1, x, y, r * 1.15);
  g.addColorStop(0, '#fbe8d3');
  g.addColorStop(0.65, hexOf(SKIN));
  g.addColorStop(1, hexOf(SKIN_SHADOW));
  return g;
}

/** 四合如意五行云肩（内门另加金护肩甲片） */
function drawCloudCollar(
  ctx: CanvasRenderingContext2D, r: number, shoulderY: number,
  ea: ElAccent, lw: number, innerTier: boolean,
): void {
  const sy = shoulderY;
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(-r * 0.22, sy - r * 0.04);
  ctx.lineTo(r * 0.22, sy - r * 0.04);
  ctx.quadraticCurveTo(r * 0.56, sy - r * 0.02, r * 0.68, sy + r * 0.12);
  ctx.quadraticCurveTo(r * 0.72, sy + r * 0.24, r * 0.42, sy + r * 0.3);
  ctx.quadraticCurveTo(r * 0.2, sy + r * 0.26, 0, sy + r * 0.24);
  ctx.quadraticCurveTo(-r * 0.2, sy + r * 0.26, -r * 0.42, sy + r * 0.3);
  ctx.quadraticCurveTo(-r * 0.72, sy + r * 0.24, -r * 0.68, sy + r * 0.12);
  ctx.quadraticCurveTo(-r * 0.56, sy - r * 0.02, -r * 0.22, sy - r * 0.04);
  ctx.closePath();
  const g = eLin(ctx, sy - r * 0.04, sy + r * 0.3, ea.light, ea.main, ea.dark);
  ctx.fillStyle = g; ctx.fill();
  ctx.strokeStyle = INK_STR; ctx.lineWidth = lw; ctx.stroke();
  ctx.restore();

  // 内圈金线云纹边
  eLine(ctx, [
    [-r * 0.54, sy + r * 0.12], [-r * 0.38, sy + r * 0.22], [0, sy + r * 0.17],
    [r * 0.38, sy + r * 0.22], [r * 0.54, sy + r * 0.12],
  ], GOLD_HI, Math.max(0.8, lw * 0.6));

  if (innerTier) {
    for (const s of [-1, 1]) {
      ePoly(ctx, [
        [s * r * 0.38, sy - r * 0.04], [s * r * 0.68, sy + r * 0.02],
        [s * r * 0.66, sy + r * 0.15], [s * r * 0.36, sy + r * 0.09],
      ], eGoldFill(ctx, sy - r * 0.04, sy + r * 0.15), lw * 0.85);
      eOval(ctx, s * r * 0.52, sy + r * 0.04, r * 0.035, r * 0.035, '#c8352b', lw * 0.35);
    }
  }
}

/** 弟子精绘五官（开脸）与发式 */
function drawDiscipleHead(
  ctx: CanvasRenderingContext2D, r: number, headY: number, shoulderY: number,
  robe: Robe, ea: ElAccent, lw: number, isInner: boolean,
): void {
  // 脖颈
  ePoly(ctx, [[-r * 0.11, headY + r * 0.24], [r * 0.11, headY + r * 0.24], [r * 0.11, shoulderY + r * 0.04], [-r * 0.11, shoulderY + r * 0.04]], hexOf(SKIN_SHADOW), 0);
  // 脸
  eOval(ctx, 0, headY, r * 0.3, r * 0.34, eSkinFill(ctx, 0, headY, r * 0.36), lw);
  // 顶发与鬓角
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(0, headY - r * 0.05, r * 0.315, r * 0.29, 0, Math.PI, TAU);
  ctx.closePath();
  ctx.fillStyle = hexOf(HAIR); ctx.fill();
  ctx.strokeStyle = INK_STR; ctx.lineWidth = lw * 0.8; ctx.stroke();
  ctx.restore();
  for (const s of [-1, 1]) {
    ePoly(ctx, [
      [s * r * 0.27, headY - r * 0.16], [s * r * 0.31, headY + r * 0.05],
      [s * r * 0.23, headY + r * 0.06], [s * r * 0.21, headY - r * 0.12],
    ], hexOf(HAIR), lw * 0.5);
  }
  // 发际高光弧
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(0, headY - r * 0.06, r * 0.25, r * 0.22, 0, Math.PI * 1.15, Math.PI * 1.6);
  ctx.strokeStyle = 'rgba(255,250,240,0.28)'; ctx.lineWidth = lw * 0.55; ctx.stroke();
  ctx.restore();

  // 眉目鼻唇
  for (const s of [-1, 1]) {
    eLine(ctx, [[s * r * 0.05, headY - r * 0.04], [s * r * 0.16, headY - r * 0.06]], INK_STR, Math.max(0.7, lw * 0.55));
    eOval(ctx, s * r * 0.11, headY + r * 0.02, r * 0.045, r * 0.048, '#1a1208', 0);
  }
  eLine(ctx, [[0, headY + r * 0.05], [0, headY + r * 0.1]], 'rgba(140,95,60,0.55)', Math.max(0.6, lw * 0.45));
  eLine(ctx, [[-r * 0.05, headY + r * 0.18], [r * 0.05, headY + r * 0.18]], '#a84840', Math.max(0.7, lw * 0.5));

  if (isInner) {
    // 双髻 + 金莲花冠
    for (const s of [-1, 1]) {
      eOval(ctx, s * r * 0.19, headY - r * 0.38, r * 0.145, r * 0.145, hexOf(HAIR), lw * 0.85);
    }
    eLine(ctx, [[-r * 0.34, headY - r * 0.38], [r * 0.34, headY - r * 0.38]], GOLD_HEX, Math.max(1, lw * 0.8));
    // 束发金冠（梯形冠框 + 顶部五行宝珠 + 横穿金簪）
    ePoly(ctx, [[-r * 0.17, headY - r * 0.26], [r * 0.17, headY - r * 0.26], [r * 0.12, headY - r * 0.44], [-r * 0.12, headY - r * 0.44]], eGoldFill(ctx, headY - r * 0.44, headY - r * 0.26), lw * 0.8);
    eLine(ctx, [[-r * 0.2, headY - r * 0.34], [r * 0.2, headY - r * 0.34]], GOLD_DK, Math.max(0.8, lw * 0.5));
    eOval(ctx, 0, headY - r * 0.47, r * 0.055, r * 0.05, ea.main, lw * 0.55);
  } else {
    // 外门：抹额 + 圆发髻 + 青玉簪
    ePoly(ctx, [[-r * 0.29, headY - r * 0.19], [r * 0.29, headY - r * 0.19], [r * 0.29, headY - r * 0.12], [-r * 0.29, headY - r * 0.12]], hexOf(robe.dark), lw * 0.6);
    eOval(ctx, 0, headY - r * 0.4, r * 0.16, r * 0.18, hexOf(HAIR), lw * 0.85);
    eLine(ctx, [[-r * 0.28, headY - r * 0.42], [r * 0.28, headY - r * 0.42]], '#9fd2bf', Math.max(1, lw * 0.8));
    eOval(ctx, r * 0.29, headY - r * 0.42, r * 0.045, r * 0.045, ea.main, lw * 0.4);
  }
}

// ============================================================================
// 外门弟子 / 内门执事（局内以 1/ELITE_BAKE_SS 缩放显示，世界尺寸与原版一致）
// ============================================================================
export function drawDiscipleArt(
  ctx: CanvasRenderingContext2D,
  cx: number, cy: number,
  r: number,
  el: Element,
  tier: DiscipleTier = 'outer',
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(ELITE_BAKE_SS, ELITE_BAKE_SS);
  ctx.lineJoin = 'round'; ctx.lineCap = 'round';

  const robe = tier === 'inner' ? INNER_ROBE : DISCIPLE_ROBE;
  const isInner = tier === 'inner';
  const elC = ELEMENT_COLORS[el];
  const ea = EL_ACCENT[el] ?? EL_ACCENT.metal;
  const lw = Math.max(0.95, r * 0.072);

  aura(ctx, 0, 0, r, el);

  const hemY = r * 1.06;
  const waistY = -r * 0.06;
  const shoulderY = -r * 0.62;
  const headY = -r * 0.96;

  // ---- 内门背剑（玄铁鞘 + 金箍 + 如意剑格 + 五行剑穗）----
  if (isInner) {
    const x1 = -r * 0.9, y1 = r * 0.88, x2 = r * 0.66, y2 = -r * 1.24;
    const dx = x2 - x1, dy = y2 - y1, len = Math.hypot(dx, dy);
    const nx = -dy / len, ny = dx / len;
    const w = r * 0.13;
    ePoly(ctx, [
      [x1 + nx * w, y1 + ny * w], [x2 + nx * w * 0.8, y2 + ny * w * 0.8],
      [x2 - nx * w * 0.8, y2 - ny * w * 0.8], [x1 - nx * w, y1 - ny * w],
    ], '#26222b', lw);
    for (const t of [0.14, 0.5, 0.86]) {
      const bx = x1 + dx * t, by = y1 + dy * t;
      eLine(ctx, [[bx - nx * w, by - ny * w], [bx + nx * w, by + ny * w]], GOLD_HEX, Math.max(1.2, r * 0.065));
    }
    // 剑柄护手（如意云头金格）
    const gx = x2 + (dx / len) * r * 0.06, gy = y2 + (dy / len) * r * 0.06;
    ctx.save();
    ctx.translate(gx, gy);
    ctx.rotate(Math.atan2(dy, dx));
    ctx.fillStyle = eGoldFill(ctx, -r * 0.06, r * 0.06);
    ctx.strokeStyle = INK_STR; ctx.lineWidth = lw * 0.8;
    ctx.beginPath();
    ctx.moveTo(-r * 0.07, -r * 0.24); ctx.lineTo(r * 0.07, -r * 0.24);
    ctx.quadraticCurveTo(r * 0.12, 0, r * 0.07, r * 0.24);
    ctx.lineTo(-r * 0.07, r * 0.24); ctx.quadraticCurveTo(-r * 0.12, 0, -r * 0.07, -r * 0.24);
    ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillRect(-r * 0.06, -r * 0.045, r * 0.24, r * 0.09);
    ctx.strokeRect(-r * 0.06, -r * 0.045, r * 0.24, r * 0.09);
    ctx.restore();
    // 剑柄末端五行剑穗（从柄尾圆结向右肩外侧自然垂落）
    const hx = x2 + (dx / len) * r * 0.33, hy = y2 + (dy / len) * r * 0.33;
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(hx, hy);
    ctx.quadraticCurveTo(hx + r * 0.3, hy + r * 0.12, hx + r * 0.34, hy + r * 0.52);
    ctx.lineTo(hx + r * 0.22, hy + r * 0.56);
    ctx.quadraticCurveTo(hx + r * 0.16, hy + r * 0.2, hx - r * 0.04, hy + r * 0.06);
    ctx.closePath();
    ctx.fillStyle = ea.main; ctx.fill();
    ctx.strokeStyle = INK_STR; ctx.lineWidth = lw * 0.6; ctx.stroke();
    ctx.restore();
    eOval(ctx, hx + r * 0.26, hy + r * 0.54, r * 0.045, r * 0.05, ea.light, lw * 0.4);
    eOval(ctx, hx, hy, r * 0.055, r * 0.055, GOLD_HEX, lw * 0.5);

    // 护体罡气圆光（低透明金环，alpha<0.8 不进外圈墨线膨胀）
    ctx.save();
    ctx.beginPath();
    ctx.arc(0, -r * 0.08, r * 1.24, 0, TAU);
    ctx.strokeStyle = 'rgba(214,172,76,0.4)'; ctx.lineWidth = Math.max(1.4, r * 0.08); ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, -r * 0.08, r * 1.13, 0, TAU);
    ctx.strokeStyle = 'rgba(240,214,130,0.32)'; ctx.lineWidth = Math.max(1, r * 0.05); ctx.stroke();
    ctx.restore();
  }

  // ---- 黑布云头靴 ----
  for (const s of [-1, 1]) {
    eOval(ctx, s * r * 0.27, hemY + r * 0.02, r * 0.2, r * 0.1, '#2b2228', lw * 0.85);
    eLine(ctx, [[s * r * 0.12, hemY + r * 0.07], [s * r * 0.4, hemY + r * 0.07]], '#ece5d8', Math.max(0.8, lw * 0.5));
  }

  // ---- 袍裙（弧摆 + 深裙襕 + 衣褶 + 宽五行滚边）----
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(-r * 0.8, hemY);
  ctx.quadraticCurveTo(0, hemY + r * 0.14, r * 0.8, hemY);
  ctx.lineTo(r * 0.42, waistY);
  ctx.lineTo(-r * 0.42, waistY);
  ctx.closePath();
  ctx.fillStyle = eRobeGrad(ctx, waistY, hemY, robe); ctx.fill();
  ctx.strokeStyle = INK_STR; ctx.lineWidth = lw; ctx.stroke();
  ctx.restore();

  // 裙襕暗色横带（内缩于本体墨线内）
  ePoly(ctx, [
    [-r * 0.68, r * 0.66], [r * 0.68, r * 0.66],
    [r * 0.76, r * 0.9], [-r * 0.76, r * 0.9],
  ], 'rgba(30,18,52,0.18)', 0);
  for (const t of [-0.44, -0.16, 0.14, 0.42]) {
    eLine(ctx, [[t * r * 0.78, waistY + r * 0.08], [t * r * 1.36, hemY - r * 0.08]], 'rgba(26,18,8,0.2)', Math.max(0.7, lw * 0.55));
  }
  // 底摆宽五行色滚边 + 金色细压线
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(-r * 0.78, hemY - r * 0.01);
  ctx.quadraticCurveTo(0, hemY + r * 0.12, r * 0.78, hemY - r * 0.01);
  ctx.strokeStyle = ea.main; ctx.lineWidth = Math.max(1.8, r * 0.12); ctx.lineCap = 'round'; ctx.stroke();
  ctx.strokeStyle = GOLD_HI; ctx.lineWidth = Math.max(0.8, r * 0.04); ctx.stroke();
  ctx.restore();

  // ---- 广袖（宽袖外展 + 翻白内衬 + 五行袖缘）----
  for (const s of [-1, 1]) {
    const pts: Pt[] = [
      [s * r * 0.46, shoulderY + r * 0.02],
      [s * r * 0.94, r * 0.22],
      [s * r * 0.54, r * 0.33],
      [s * r * 0.32, r * 0.04],
    ];
    ePoly(ctx, pts, eRobeGrad(ctx, shoulderY, r * 0.33, robe), lw);
    eLine(ctx, [[s * r * 0.88, r * 0.2], [s * r * 0.57, r * 0.29]], '#f4efe6', Math.max(1.2, r * 0.075));
    eLine(ctx, [[s * r * 0.95, r * 0.22], [s * r * 0.54, r * 0.33]], ea.main, Math.max(1.5, r * 0.09));
  }

  // ---- 上袍身 ----
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(-r * 0.5, shoulderY + r * 0.1);
  ctx.quadraticCurveTo(-r * 0.54, shoulderY - r * 0.06, -r * 0.28, shoulderY - r * 0.08);
  ctx.lineTo(r * 0.28, shoulderY - r * 0.08);
  ctx.quadraticCurveTo(r * 0.54, shoulderY - r * 0.06, r * 0.5, shoulderY + r * 0.1);
  ctx.lineTo(r * 0.43, waistY + r * 0.02);
  ctx.lineTo(-r * 0.43, waistY + r * 0.02);
  ctx.closePath();
  ctx.fillStyle = eRobeGrad(ctx, shoulderY, waistY, robe); ctx.fill();
  ctx.strokeStyle = INK_STR; ctx.lineWidth = lw; ctx.stroke();
  ctx.restore();

  // 交领右衽（左襟斜向右腰、右襟压其上斜向左胸，形成 Y 字交叉领）
  ePoly(ctx, [[-r * 0.24, shoulderY - r * 0.07], [-r * 0.14, shoulderY - r * 0.08], [r * 0.1, waistY], [r * 0.01, waistY + r * 0.03]], '#f4efe4', lw * 0.6);
  ePoly(ctx, [[r * 0.24, shoulderY - r * 0.07], [r * 0.13, shoulderY - r * 0.08], [-r * 0.09, shoulderY + r * 0.24], [-r * 0.18, shoulderY + r * 0.18]], '#fbf7ee', lw * 0.6);
  eLine(ctx, [[r * 0.2, shoulderY - r * 0.05], [-r * 0.12, shoulderY + r * 0.22]], hexOf(GOLD), Math.max(0.8, lw * 0.5));

  // 五行云肩（外门青莲紫袍 + 醒目五行云肩；内门加金护肩）
  drawCloudCollar(ctx, r, shoulderY, ea, lw, isInner);

  // 腰带（五行色大带 + 金方扣 + 垂丝绦）
  ePoly(ctx, [[-r * 0.45, waistY], [r * 0.45, waistY], [r * 0.45, waistY + r * 0.17], [-r * 0.45, waistY + r * 0.17]], ea.main, lw * 0.85);
  ePoly(ctx, [
    [-r * 0.22, waistY + r * 0.15], [-r * 0.32, r * 0.62], [-r * 0.2, r * 0.66], [-r * 0.12, waistY + r * 0.15],
  ], ea.light, lw * 0.65);
  ePoly(ctx, [[-r * 0.11, waistY - r * 0.01], [r * 0.11, waistY - r * 0.01], [r * 0.11, waistY + r * 0.17], [-r * 0.11, waistY + r * 0.17]], eGoldFill(ctx, waistY, waistY + r * 0.17), lw * 0.7);
  eOval(ctx, 0, waistY + r * 0.08, r * 0.04, r * 0.04, ea.dark, 0);

  // 左手结道印（左袖前掐诀手）
  eOval(ctx, -r * 0.6, r * 0.04, r * 0.115, r * 0.1, hexOf(SKIN), lw * 0.75, -0.4);
  eLine(ctx, [[-r * 0.65, r * 0.02], [-r * 0.62, -r * 0.14]], hexOf(SKIN), Math.max(1.4, r * 0.075));

  // 右手法器：外门精绘朱砂五行符，内门金边五行玉令牌
  if (!isInner) {
    const tx = r * 0.74, ty = -r * 0.12, tw = r * 0.3, th = r * 0.54;
    ePoly(ctx, [[tx - tw / 2, ty], [tx + tw / 2, ty], [tx + tw / 2, ty + th], [tx - tw / 2, ty + th]], '#f8f0da', lw * 0.85);
    ePoly(ctx, [[tx - tw * 0.36, ty + th * 0.08], [tx + tw * 0.36, ty + th * 0.08], [tx + tw * 0.36, ty + th * 0.2], [tx - tw * 0.36, ty + th * 0.2]], ea.main, 0);
    // 三勾符头 + 折线符胆
    for (const ox of [-0.2, 0, 0.2]) {
      eOval(ctx, tx + tw * ox, ty + th * 0.14, r * 0.024, r * 0.024, '#c8352b', 0);
    }
    eLine(ctx, [
      [tx - tw * 0.2, ty + th * 0.32], [tx + tw * 0.22, ty + th * 0.44],
      [tx - tw * 0.2, ty + th * 0.58], [tx + tw * 0.22, ty + th * 0.72],
    ], hexOf(elC), Math.max(1.1, lw * 0.75));
    ePoly(ctx, [[tx - tw * 0.22, ty + th * 0.8], [tx + tw * 0.22, ty + th * 0.8], [tx + tw * 0.22, ty + th * 0.92], [tx - tw * 0.22, ty + th * 0.92]], '#c8352b', lw * 0.4);
  } else {
    const tx = r * 0.76, ty = -r * 0.12, tw = r * 0.32, th = r * 0.52;
    ePoly(ctx, [
      [tx - tw / 2, ty + th], [tx - tw / 2, ty + r * 0.1],
      [tx, ty - r * 0.06], [tx + tw / 2, ty + r * 0.1], [tx + tw / 2, ty + th],
    ], eGoldFill(ctx, ty, ty + th), lw * 0.85);
    ePoly(ctx, [[tx - tw * 0.32, ty + th * 0.88], [tx - tw * 0.32, ty + th * 0.22], [tx, ty + th * 0.1], [tx + tw * 0.32, ty + th * 0.22], [tx + tw * 0.32, ty + th * 0.88]], ea.main, lw * 0.4);
    eLine(ctx, [[tx - tw * 0.16, ty + th * 0.4], [tx + tw * 0.16, ty + th * 0.5], [tx - tw * 0.16, ty + th * 0.66]], '#f8f0da', Math.max(1, lw * 0.6));
  }

  // 头面与冠饰
  drawDiscipleHead(ctx, r, headY, shoulderY, robe, ea, lw, isInner);

  ctx.restore();
}

// ============================================================================
// 宗门老祖：深紫绛金袍 + 五行披风大氅 + 太极护心镜 + 五岳金冠 + 五方令旗 + 灵珠
// ============================================================================
export function drawAncestorArt(
  ctx: CanvasRenderingContext2D,
  cx: number, cy: number,
  r: number,
  el: Element,
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(ELITE_BAKE_SS, ELITE_BAKE_SS);
  ctx.lineJoin = 'round'; ctx.lineCap = 'round';

  const robe = ANCESTOR_ROBE;
  const elC = ELEMENT_COLORS[el];
  const ea = EL_ACCENT[el] ?? EL_ACCENT.metal;
  const lw = Math.max(1.05, r * 0.062);

  aura(ctx, 0, 0, r, el);

  const hemY = r * 1.06;
  const waistY = -r * 0.06;
  const shoulderY = -r * 0.6;
  const headY = -r * 0.94;

  // ---- 背后五行大氅（两片外扩披风，大面积五行色）----
  for (const s of [-1, 1]) {
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(s * r * 0.24, shoulderY - r * 0.04);
    ctx.quadraticCurveTo(s * r * 0.86, shoulderY + r * 0.04, s * r * 1.08, shoulderY + r * 0.4);
    ctx.quadraticCurveTo(s * r * 1.18, r * 0.72, s * r * 1.12, hemY - r * 0.02);
    ctx.quadraticCurveTo(s * r * 0.66, hemY + r * 0.06, s * r * 0.3, hemY - r * 0.04);
    ctx.closePath();
    ctx.fillStyle = eLin(ctx, shoulderY, hemY, ea.light, ea.main, ea.main);
    ctx.fill();
    ctx.strokeStyle = INK_STR; ctx.lineWidth = lw; ctx.stroke();
    ctx.restore();
    // 披风金线外缘饰带
    eLine(ctx, [
      [s * r * 0.98, shoulderY + r * 0.36], [s * r * 1.06, r * 0.68], [s * r * 1.02, hemY - r * 0.08],
    ], GOLD_HI, Math.max(1.2, lw * 0.85));
  }

  // 靴尖
  for (const s of [-1, 1]) eOval(ctx, s * r * 0.3, hemY + r * 0.01, r * 0.2, r * 0.09, '#241b24', lw * 0.8);

  // ---- 深紫大袍裙 ----
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(-r * 0.9, hemY);
  ctx.quadraticCurveTo(0, hemY + r * 0.14, r * 0.9, hemY);
  ctx.lineTo(r * 0.44, waistY);
  ctx.lineTo(-r * 0.44, waistY);
  ctx.closePath();
  ctx.fillStyle = eRobeGrad(ctx, waistY, hemY, robe); ctx.fill();
  ctx.strokeStyle = INK_STR; ctx.lineWidth = lw; ctx.stroke();
  ctx.restore();

  // 衣褶与织金裙襕
  for (const t of [-0.5, -0.2, 0.14, 0.46]) {
    eLine(ctx, [[t * r * 0.8, waistY + r * 0.08], [t * r * 1.38, hemY - r * 0.08]], 'rgba(20,10,35,0.3)', Math.max(0.8, lw * 0.55));
  }
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(-r * 0.86, hemY - r * 0.01);
  ctx.quadraticCurveTo(0, hemY + r * 0.12, r * 0.86, hemY - r * 0.01);
  ctx.strokeStyle = GOLD_HEX; ctx.lineWidth = Math.max(1.6, r * 0.1); ctx.lineCap = 'round'; ctx.stroke();
  ctx.restore();
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(-r * 0.8, hemY - r * 0.22);
  ctx.quadraticCurveTo(0, hemY - r * 0.1, r * 0.8, hemY - r * 0.22);
  ctx.strokeStyle = 'rgba(230,192,98,0.75)'; ctx.lineWidth = Math.max(1, lw * 0.6); ctx.stroke();
  ctx.restore();

  // ---- 宽垂大袖（金绣袖口 + 五行内衬）----
  for (const s of [-1, 1]) {
    const pts: Pt[] = [
      [s * r * 0.48, shoulderY + r * 0.04],
      [s * r * 0.98, r * 0.44],
      [s * r * 0.58, r * 0.52],
      [s * r * 0.3, r * 0.06],
    ];
    ePoly(ctx, pts, eRobeGrad(ctx, shoulderY, r * 0.52, robe), lw);
    eLine(ctx, [[s * r * 0.94, r * 0.4], [s * r * 0.6, r * 0.47]], GOLD_HEX, Math.max(1.5, r * 0.1));
    eLine(ctx, [[s * r * 0.86, r * 0.34], [s * r * 0.6, r * 0.4]], ea.main, Math.max(1.1, r * 0.07));
  }

  // ---- 上袍身 ----
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(-r * 0.48, shoulderY + r * 0.1);
  ctx.quadraticCurveTo(-r * 0.52, shoulderY - r * 0.08, -r * 0.26, shoulderY - r * 0.1);
  ctx.lineTo(r * 0.26, shoulderY - r * 0.1);
  ctx.quadraticCurveTo(r * 0.52, shoulderY - r * 0.08, r * 0.48, shoulderY + r * 0.1);
  ctx.lineTo(r * 0.43, waistY + r * 0.02);
  ctx.lineTo(-r * 0.43, waistY + r * 0.02);
  ctx.closePath();
  ctx.fillStyle = eRobeGrad(ctx, shoulderY, waistY, robe); ctx.fill();
  ctx.strokeStyle = INK_STR; ctx.lineWidth = lw; ctx.stroke();
  ctx.restore();

  // 织金云肩（金宽边底 + 五行填心）
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(-r * 0.24, shoulderY - r * 0.06);
  ctx.lineTo(r * 0.24, shoulderY - r * 0.06);
  ctx.quadraticCurveTo(r * 0.6, shoulderY - r * 0.04, r * 0.7, shoulderY + r * 0.12);
  ctx.quadraticCurveTo(r * 0.7, shoulderY + r * 0.24, r * 0.36, shoulderY + r * 0.25);
  ctx.lineTo(0, shoulderY + r * 0.2);
  ctx.lineTo(-r * 0.36, shoulderY + r * 0.25);
  ctx.quadraticCurveTo(-r * 0.7, shoulderY + r * 0.24, -r * 0.7, shoulderY + r * 0.12);
  ctx.quadraticCurveTo(-r * 0.6, shoulderY - r * 0.04, -r * 0.24, shoulderY - r * 0.06);
  ctx.closePath();
  ctx.fillStyle = eGoldFill(ctx, shoulderY - r * 0.06, shoulderY + r * 0.26);
  ctx.fill();
  ctx.strokeStyle = INK_STR; ctx.lineWidth = lw; ctx.stroke();
  ctx.restore();

  // 交领金线内缘（胸口露出一小段金领，不堆白块）
  eLine(ctx, [[r * 0.18, shoulderY - r * 0.04], [-r * 0.08, shoulderY + r * 0.2]], GOLD_HEX, Math.max(1, lw * 0.7));

  // 织金玉带（两侧青白玉带板 + 正中太极玉扣圆镜）
  ePoly(ctx, [[-r * 0.45, waistY], [r * 0.45, waistY], [r * 0.45, waistY + r * 0.17], [-r * 0.45, waistY + r * 0.17]], eGoldFill(ctx, waistY, waistY + r * 0.17), lw * 0.8);
  for (const ox of [-0.28, 0.28]) {
    ePoly(ctx, [[r * (ox - 0.075), waistY + r * 0.035], [r * (ox + 0.075), waistY + r * 0.035], [r * (ox + 0.075), waistY + r * 0.135], [r * (ox - 0.075), waistY + r * 0.135]], '#f3efe4', lw * 0.45);
  }
  const mirrorY = waistY + r * 0.085;
  eOval(ctx, 0, mirrorY, r * 0.115, r * 0.115, '#f6f0e2', lw * 0.6);
  ctx.save();
  ctx.beginPath(); ctx.arc(0, mirrorY, r * 0.105, -Math.PI / 2, Math.PI / 2); ctx.fillStyle = '#221c26'; ctx.fill();
  ctx.beginPath(); ctx.arc(0, mirrorY - r * 0.052, r * 0.052, 0, TAU); ctx.fillStyle = '#221c26'; ctx.fill();
  ctx.beginPath(); ctx.arc(0, mirrorY + r * 0.052, r * 0.052, 0, TAU); ctx.fillStyle = '#f6f0e2'; ctx.fill();
  ctx.beginPath(); ctx.arc(0, mirrorY - r * 0.052, r * 0.02, 0, TAU); ctx.fillStyle = '#f6f0e2'; ctx.fill();
  ctx.beginPath(); ctx.arc(0, mirrorY + r * 0.052, r * 0.02, 0, TAU); ctx.fillStyle = '#221c26'; ctx.fill();
  ctx.restore();

  // ---- 左手托五行灵珠（移到大袖外端，露在披风外）----
  eOval(ctx, -r * 0.9, r * 0.32, r * 0.13, r * 0.08, hexOf(SKIN), lw * 0.75);
  ctx.save();
  ctx.beginPath(); ctx.arc(-r * 0.9, r * 0.12, r * 0.19, 0, TAU);
  ctx.strokeStyle = 'rgba(246,223,160,0.65)'; ctx.lineWidth = Math.max(1, lw * 0.5); ctx.stroke();
  ctx.restore();
  const orbG = ctx.createRadialGradient(-r * 0.94, r * 0.08, r * 0.02, -r * 0.9, r * 0.12, r * 0.14);
  orbG.addColorStop(0, '#ffffff'); orbG.addColorStop(0.3, ea.light); orbG.addColorStop(1, ea.main);
  eOval(ctx, -r * 0.9, r * 0.12, r * 0.13, r * 0.13, orbG, lw * 0.85);

  // ---- 头面：银鬓白长眉、丹凤眼、三绺长须 ----
  ePoly(ctx, [[-r * 0.1, headY + r * 0.22], [r * 0.1, headY + r * 0.22], [r * 0.1, shoulderY + r * 0.04], [-r * 0.1, shoulderY + r * 0.04]], hexOf(SKIN_SHADOW), 0);
  eOval(ctx, 0, headY, r * 0.27, r * 0.3, eSkinFill(ctx, 0, headY, r * 0.32), lw);
  // 白鬓发
  for (const s of [-1, 1]) {
    ePoly(ctx, [[s * r * 0.22, headY - r * 0.14], [s * r * 0.29, headY + r * 0.1], [s * r * 0.2, headY + r * 0.14], [s * r * 0.18, headY - r * 0.1]], hexOf(BEARD), lw * 0.55);
  }
  ctx.save();
  ctx.beginPath(); ctx.ellipse(0, headY - r * 0.05, r * 0.27, r * 0.25, 0, Math.PI, TAU);
  ctx.fillStyle = hexOf(HAIR); ctx.fill(); ctx.strokeStyle = INK_STR; ctx.lineWidth = lw * 0.6; ctx.stroke();
  ctx.restore();
  // 凤眼与银白长眉
  for (const s of [-1, 1]) {
    eLine(ctx, [[s * r * 0.05, headY + r * 0.01], [s * r * 0.15, headY - r * 0.01]], INK_STR, Math.max(1, lw * 0.7));
    eLine(ctx, [[s * r * 0.04, headY - r * 0.07], [s * r * 0.25, headY - r * 0.15]], hexOf(BEARD), Math.max(1.3, r * 0.055));
  }
  // 三绺长须（须丝高光）
  for (const [ox, len, sway] of [[-0.11, 0.62, -0.05], [0, 0.8, 0], [0.11, 0.62, 0.05]] as const) {
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(r * (ox - 0.055), headY + r * 0.22);
    ctx.quadraticCurveTo(r * (ox + sway - 0.055), headY + r * (0.22 + len * 0.6), r * (ox + sway), headY + r * (0.22 + len));
    ctx.quadraticCurveTo(r * (ox + sway + 0.055), headY + r * (0.22 + len * 0.6), r * (ox + 0.055), headY + r * 0.22);
    ctx.closePath();
    ctx.fillStyle = hexOf(BEARD); ctx.fill();
    ctx.strokeStyle = 'rgba(26,18,8,0.65)'; ctx.lineWidth = Math.max(0.7, lw * 0.5); ctx.stroke();
    ctx.restore();
    eLine(ctx, [[r * ox, headY + r * 0.28], [r * (ox + sway), headY + r * (0.18 + len)]], '#ffffff', Math.max(0.6, lw * 0.35));
  }

  // ---- 五岳金冠 ----
  const crownBase = headY - r * 0.22;
  const crownTop = headY - r * 0.48;
  ePoly(ctx, [[-r * 0.27, crownBase], [r * 0.27, crownBase], [r * 0.18, crownTop], [-r * 0.18, crownTop]], hexOf(robe.dark), lw * 0.9);
  // 五峰金顶山形冠片
  const peaks: Pt[] = [[-r * 0.2, crownTop + r * 0.06]];
  const xs = [-0.19, -0.095, 0, 0.095, 0.19];
  const hs = [0.07, 0.11, 0.16, 0.11, 0.07];
  for (let i = 0; i < 5; i++) {
    peaks.push([r * (xs[i] - 0.045), crownTop + r * 0.05], [r * xs[i], crownTop - r * hs[i]], [r * (xs[i] + 0.045), crownTop + r * 0.05]);
  }
  peaks.push([r * 0.2, crownTop + r * 0.06]);
  ePoly(ctx, peaks, eGoldFill(ctx, crownTop - r * 0.16, crownTop + r * 0.06), lw * 0.7);
  // 横簪与五行冠心宝
  eLine(ctx, [[-r * 0.36, crownBase - r * 0.05], [r * 0.36, crownBase - r * 0.05]], GOLD_HEX, Math.max(1.2, lw * 0.85));
  eOval(ctx, -r * 0.37, crownBase - r * 0.05, r * 0.04, r * 0.04, GOLD_HEX, lw * 0.4);
  eOval(ctx, r * 0.37, crownBase - r * 0.05, r * 0.04, r * 0.04, GOLD_HEX, lw * 0.4);
  eOval(ctx, 0, crownBase - r * 0.11, r * 0.06, r * 0.06, ea.main, lw * 0.5);

  // ---- 右手五方令旗（金顶枪尖 + 缨络 + 金边五行旗面 + 云篆符纹）----
  const sx = r * 0.9;
  const poleTop = -r * 1.32;
  eLine(ctx, [[sx, hemY - r * 0.04], [sx, poleTop]], '#3a2a1e', Math.max(1.8, r * 0.085));
  eLine(ctx, [[sx - r * 0.02, hemY - r * 0.04], [sx - r * 0.02, poleTop]], 'rgba(240,210,150,0.35)', Math.max(0.7, lw * 0.35));
  // 旗面
  const flagPts: Pt[] = [
    [sx + r * 0.03, poleTop + r * 0.08], [sx + r * 0.8, poleTop + r * 0.2],
    [sx + r * 0.68, poleTop + r * 0.44], [sx + r * 0.78, poleTop + r * 0.68],
    [sx + r * 0.03, poleTop + r * 0.62],
  ];
  ePoly(ctx, flagPts, eLin(ctx, poleTop, poleTop + r * 0.68, ea.light, ea.main, ea.dark), lw * 0.95);
  eLine(ctx, [[sx + r * 0.08, poleTop + r * 0.16], [sx + r * 0.66, poleTop + r * 0.25], [sx + r * 0.57, poleTop + r * 0.42], [sx + r * 0.66, poleTop + r * 0.58], [sx + r * 0.08, poleTop + r * 0.54]], GOLD_HI, Math.max(1, lw * 0.55));
  eLine(ctx, [
    [sx + r * 0.2, poleTop + r * 0.25], [sx + r * 0.46, poleTop + r * 0.33],
    [sx + r * 0.22, poleTop + r * 0.41], [sx + r * 0.48, poleTop + r * 0.5],
  ], '#f8f0da', Math.max(1.2, lw * 0.7));
  // 枪头与缨络
  ePoly(ctx, [[sx - r * 0.07, poleTop], [sx, poleTop - r * 0.24], [sx + r * 0.07, poleTop]], eGoldFill(ctx, poleTop - r * 0.24, poleTop), lw * 0.75);
  ePoly(ctx, [[sx - r * 0.1, poleTop + r * 0.02], [sx - r * 0.02, poleTop + r * 0.18], [sx + r * 0.06, poleTop + r * 0.02]], '#c8352b', lw * 0.55);

  // 保留五行元素色引用（与脚下光环同口径）
  void elC;
  ctx.restore();
}

/** 老祖背后三张悬浮精绘符箓（独立纹理，运行时 setRotation 绕转） */
export function drawAncestorRing(
  ctx: CanvasRenderingContext2D,
  cx: number, cy: number,
  r: number,
  el: Element,
): void {
  const elC = ELEMENT_COLORS[el];
  const ea = EL_ACCENT[el] ?? EL_ACCENT.metal;
  const dist = r * 1.52;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(ELITE_BAKE_SS, ELITE_BAKE_SS);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * TAU - Math.PI / 2;
    const px = Math.cos(a) * dist;
    const py = Math.sin(a) * dist;
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(a + Math.PI / 2);
    const w = r * 0.22;
    const h = r * 0.46;
    // 金底外衬 + 黄表符纸（均不透明，本身已有墨线，不再套膨胀墨圈）
    ePoly(ctx, [[-w * 1.15, -h * 0.54], [w * 1.15, -h * 0.54], [w * 1.15, h * 0.54], [-w * 1.15, h * 0.54]], ea.dark, r * 0.03);
    ePoly(ctx, [[-w, -h / 2], [w, -h / 2], [w, h / 2], [-w, h / 2]], '#f6edd6', r * 0.045);
    // 符头三朱砂点 + 符胆云篆折线 + 符尾朱印
    for (const ox of [-0.42, 0, 0.42]) eOval(ctx, w * ox, -h * 0.34, r * 0.024, r * 0.024, '#c8352b', 0);
    eLine(ctx, [
      [-w * 0.5, -h * 0.2], [w * 0.5, -h * 0.05], [-w * 0.5, h * 0.12], [w * 0.45, h * 0.26],
    ], hexOf(elC), Math.max(1.4, r * 0.055));
    ePoly(ctx, [[-w * 0.28, h * 0.32], [w * 0.28, h * 0.32], [w * 0.28, h * 0.42], [-w * 0.28, h * 0.42]], '#c8352b', 0);
    ctx.restore();
  }
  ctx.restore();
}
