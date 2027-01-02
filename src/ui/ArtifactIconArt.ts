/**
 * 墨金法器图标 · 纯 Canvas2D 绘制层（无 Phaser 依赖）
 *
 * 统一视觉规则：
 *   - 墨线勾边（#18120c）+ 鎏金渐变主体 + 朱砂印泥点缀；五行色只做局部灵纹 / 宝光（≤35%）；
 *   - 不画外圈圆底盘（图标井 / 光晕由调用方承担，避免「圆环套圆环」）；
 *   - 坐标以中心为原点，64×64 逻辑框，主剪影控制在 ±23 内；
 *   - 由 `ArtifactIcons.ts` 以 2× 超采样烘成 128×128 纹理，静态页预览直接调用同一函数。
 */
import { ELEMENT_COLORS } from '../systems/ElementSystem';

export type ArtifactKind =
  // 22 个法术（按 unlockSpell.id）
  | 'metal' | 'wood' | 'water' | 'fire' | 'thunder' | 'vine' | 'earth'
  | 'shop_metal' | 'shop_wood' | 'shop_water' | 'shop_fire' | 'shop_metal2'
  | 'shop_earth' | 'shop_earth2' | 'shop_metal3' | 'shop_earth3' | 'shop_fire3'
  | 'shop_metal4' | 'shop_water3' | 'shop_metal5' | 'shop_metal6' | 'shop_water4'
  // 16 个通用强化（按升级 id 前缀归类后的种类）
  | 'u_dmg' | 'u_spd' | 'u_proj' | 'u_chain' | 'u_def' | 'u_resist' | 'u_aura'
  | 'u_hp' | 'u_regen' | 'u_fist' | 'u_move' | 'u_last' | 'u_pickup' | 'u_xp'
  | 'u_elem' | 'u_shield'
  // HUD 按钮 / 状态小图标
  | 'hud_chart' | 'hud_spirit' | 'hud_treasure' | 'hud_stats'
  | 'hud_bolt' | 'hud_clock' | 'hud_talisman';

export const ALL_ARTIFACT_KINDS: ArtifactKind[] = [
  'metal', 'wood', 'water', 'fire', 'thunder', 'vine', 'earth',
  'shop_metal', 'shop_wood', 'shop_water', 'shop_fire', 'shop_metal2',
  'shop_earth', 'shop_earth2', 'shop_metal3', 'shop_earth3', 'shop_fire3',
  'shop_metal4', 'shop_water3', 'shop_metal5', 'shop_metal6', 'shop_water4',
  'u_dmg', 'u_spd', 'u_proj', 'u_chain', 'u_def', 'u_resist', 'u_aura',
  'u_hp', 'u_regen', 'u_fist', 'u_move', 'u_last', 'u_pickup', 'u_xp',
  'u_elem', 'u_shield',
  'hud_chart', 'hud_spirit', 'hud_treasure', 'hud_stats', 'hud_bolt', 'hud_clock', 'hud_talisman',
];

const INK = '#18120c';
const GOLD_L = '#f7e2a8';
const GOLD_M = '#d4aa5c';
const GOLD_D = '#8a6830';
const IVORY = '#f3ead4';
const CIN = '#c63924';
const CIN_D = '#7c1d12';
const STEEL_L = '#eef3f6';
const STEEL_M = '#b5c1cb';
const STEEL_D = '#62707c';
const JADE = '#74d19b';

const numHex = (n: number): string => '#' + n.toString(16).padStart(6, '0');

const E_COL = {
  metal: '#e8d5a2',
  wood: numHex(ELEMENT_COLORS.wood),
  water: numHex(ELEMENT_COLORS.water),
  fire: numHex(ELEMENT_COLORS.fire),
  earth: numHex(ELEMENT_COLORS.earth),
};

type Pt = [number, number];

function hexRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function rgba(hex: string, a: number): string {
  const [r, g, b] = hexRgb(hex);
  return `rgba(${r},${g},${b},${a})`;
}

function gold(ctx: CanvasRenderingContext2D, x0 = -18, y0 = -20, x1 = 18, y1 = 20): CanvasGradient {
  const g = ctx.createLinearGradient(x0, y0, x1, y1);
  g.addColorStop(0, GOLD_L);
  g.addColorStop(0.42, GOLD_M);
  g.addColorStop(1, GOLD_D);
  return g;
}

function steel(ctx: CanvasRenderingContext2D, x0 = -16, y0 = -18, x1 = 16, y1 = 18): CanvasGradient {
  const g = ctx.createLinearGradient(x0, y0, x1, y1);
  g.addColorStop(0, STEEL_L);
  g.addColorStop(0.55, STEEL_M);
  g.addColorStop(1, STEEL_D);
  return g;
}

function cinnabar(ctx: CanvasRenderingContext2D, x0 = -14, y0 = -16, x1 = 14, y1 = 16): CanvasGradient {
  const g = ctx.createLinearGradient(x0, y0, x1, y1);
  g.addColorStop(0, '#ec6645');
  g.addColorStop(0.5, CIN);
  g.addColorStop(1, CIN_D);
  return g;
}

function trace(ctx: CanvasRenderingContext2D, pts: Pt[], close = true): void {
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
  if (close) ctx.closePath();
}

function poly(
  ctx: CanvasRenderingContext2D, pts: Pt[],
  fill: string | CanvasGradient, sw = 2.2,
): void {
  trace(ctx, pts);
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (sw > 0) {
    ctx.strokeStyle = INK;
    ctx.lineWidth = sw;
    ctx.lineJoin = 'round';
    ctx.stroke();
  }
}

function disc(
  ctx: CanvasRenderingContext2D, x: number, y: number, r: number,
  fill: string | CanvasGradient, sw = 2.2,
): void {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (sw > 0) {
    ctx.strokeStyle = INK;
    ctx.lineWidth = sw;
    ctx.stroke();
  }
}

function ring(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, w: number, col: string, outline = 2): void {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.lineCap = 'round';
  ctx.strokeStyle = INK;
  ctx.lineWidth = w + outline * 2;
  ctx.stroke();
  ctx.strokeStyle = col;
  ctx.lineWidth = w;
  ctx.stroke();
}

function strokeLine(
  ctx: CanvasRenderingContext2D, pts: Pt[], col: string, w: number, outline = 2,
): void {
  trace(ctx, pts, false);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (outline > 0) {
    ctx.strokeStyle = INK;
    ctx.lineWidth = w + outline * 2;
    ctx.stroke();
  }
  ctx.strokeStyle = col;
  ctx.lineWidth = w;
  ctx.stroke();
}

function curve(
  ctx: CanvasRenderingContext2D, p0: Pt, p1: Pt, p2: Pt, col: string, w: number, outline = 2,
): void {
  ctx.beginPath();
  ctx.moveTo(p0[0], p0[1]);
  ctx.quadraticCurveTo(p1[0], p1[1], p2[0], p2[1]);
  ctx.lineCap = 'round';
  ctx.strokeStyle = INK;
  ctx.lineWidth = w + outline * 2;
  ctx.stroke();
  ctx.strokeStyle = col;
  ctx.lineWidth = w;
  ctx.stroke();
}

function gem(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, col: string): void {
  const g = ctx.createRadialGradient(x - r * 0.3, y - r * 0.35, r * 0.1, x, y, r);
  g.addColorStop(0, '#ffffff');
  g.addColorStop(0.3, col);
  g.addColorStop(1, rgba(col, 0.85));
  disc(ctx, x, y, r, g, 1.8);
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.beginPath();
  ctx.arc(x - r * 0.32, y - r * 0.34, r * 0.24, 0, Math.PI * 2);
  ctx.fill();
}

/** 带墨边的剑（任意朝向）：剑身从 (0,-len/2) 到 (0,+len/2-10)，护手 + 柄 */
function swordShape(ctx: CanvasRenderingContext2D, x: number, y: number, len: number, rot: number, blade: string | CanvasGradient, accent: string): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  const tipY = -len / 2;
  const baseY = tipY + len * 0.68;
  poly(ctx, [[0, tipY], [4.8, tipY + 8], [4.8, baseY], [-4.8, baseY], [-4.8, tipY + 8]], blade, 2.1);
  strokeLine(ctx, [[0, tipY + 4], [0, baseY - 1]], rgba(INK, 0.45), 1.1, 0);
  // 护手
  poly(ctx, [[-10, baseY - 1], [10, baseY - 1], [8.5, baseY + 3.5], [-8.5, baseY + 3.5]], gold(ctx, -10, baseY - 1, 10, baseY + 4), 1.8);
  // 柄与剑首
  strokeLine(ctx, [[0, baseY + 3.5], [0, baseY + 11]], CIN_D, 3.6, 1.8);
  poly(ctx, [[0, baseY + 10], [3.6, baseY + 12.5], [0, baseY + 15], [-3.6, baseY + 12.5]], gold(ctx), 1.5);
  // 剑穗 / 灵纹
  curve(ctx, [0, baseY + 14], [accent === JADE ? 6 : -6, baseY + 17], [4, baseY + 21], accent, 1.8, 1.2);
  ctx.restore();
}

/** 符纸（可旋转），内部画朱砂/墨胆符文 */
function talismanPaper(ctx: CanvasRenderingContext2D, x: number, y: number, rot: number, w: number, h: number, paper: string | CanvasGradient, rune: string): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  poly(ctx, [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2 - 1, h / 2], [0, h / 2 - 2.5], [-w / 2 + 1, h / 2]], paper, 2);
  // 横批
  ctx.fillStyle = rune;
  ctx.fillRect(-w / 2 + 3, -h / 2 + 3.2, w - 6, 2.6);
  // 符胆折线
  strokeLine(ctx, [[-w * 0.2, -h * 0.22], [w * 0.2, -h * 0.06], [-w * 0.18, h * 0.1], [w * 0.18, h * 0.24]], rune, 1.9, 0.7);
  // 底部小方印
  ctx.fillStyle = rune;
  ctx.fillRect(-2.6, h / 2 - 7.2, 5.2, 3.2);
  ctx.restore();
}

function flameTongue(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, rot: number, col: string): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.beginPath();
  ctx.moveTo(0, -11 * s);
  ctx.bezierCurveTo(7 * s, -4 * s, 8 * s, 5 * s, 0, 9 * s);
  ctx.bezierCurveTo(-8 * s, 5 * s, -7 * s, -3 * s, 0, -11 * s);
  ctx.fillStyle = col;
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.9;
  ctx.stroke();
  ctx.restore();
}

/** 勾玉（逗形火焰/水涡单元），尖端朝角度 a */
function magatama(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, rot: number, col: string | CanvasGradient): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.beginPath();
  ctx.moveTo(0, -r);
  ctx.bezierCurveTo(r * 1.05, -r * 0.85, r * 1.05, r * 0.55, 0, r * 0.78);
  ctx.bezierCurveTo(-r * 0.55, r * 0.92, -r * 0.75, r * 0.2, -r * 0.15, -r * 0.05);
  ctx.bezierCurveTo(r * 0.1, -r * 0.18, r * 0.1, -r * 0.65, 0, -r);
  ctx.fillStyle = col;
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.9;
  ctx.stroke();
  ctx.restore();
}

function drawLightning(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, col: string | CanvasGradient): void {
  poly(ctx, [
    [x + 4 * s, y - 16 * s], [x - 8 * s, y + 1 * s], [x - 1.5 * s, y + 1 * s],
    [x - 4.5 * s, y + 16 * s], [x + 8 * s, y - 2 * s], [x + 1.5 * s, y - 2 * s],
  ], col, 2.2);
}

function drawInner(ctx: CanvasRenderingContext2D, kind: ArtifactKind): void {
  switch (kind) {
    /* ==================== 22 法术 ==================== */
    case 'metal': {
      // 庚金剑气：金锋宝剑斜立 + 金色剑气弧
      curve(ctx, [-18, 16], [-22, -4], [-4, -22], rgba(E_COL.metal, 0.85), 2.2, 1.4);
      swordShape(ctx, 1, -1, 40, -0.38, steel(ctx), E_COL.metal);
      gem(ctx, -12, -13, 2.5, GOLD_M);
      break;
    }
    case 'wood': {
      // 青木长生诀：鎏金青玉灵葫 + 藤叶 + 朱砂绳
      const g = ctx.createLinearGradient(-10, -18, 12, 20);
      g.addColorStop(0, '#b5f0c8'); g.addColorStop(0.5, JADE); g.addColorStop(1, '#2d7a4c');
      disc(ctx, 0, 9, 12.5, g, 2.4);
      disc(ctx, 0, -8, 8.4, g, 2.3);
      poly(ctx, [[-3.5, -15], [3.5, -15], [2.8, -20.5], [-2.8, -20.5]], gold(ctx), 1.8);
      strokeLine(ctx, [[-6.5, -1.5], [6.5, -1.5]], CIN, 3, 1.6);
      curve(ctx, [3, -1.5], [11, 4], [7, 15], CIN, 2.2, 1.3);
      // 藤叶
      poly(ctx, [[3, -18], [14, -21], [16, -13], [6, -13]], JADE, 1.8);
      // 灵珠
      gem(ctx, -15, 14, 3, JADE);
      gem(ctx, 14, 17, 2.5, JADE);
      break;
    }
    case 'water': {
      // 玄冰寒流：六出冰晶 + 外圈水环
      ring(ctx, 0, 0, 19, 2.2, rgba(E_COL.water, 0.85), 1.6);
      for (let i = 0; i < 6; i++) {
        ctx.save();
        ctx.rotate((i * Math.PI) / 3);
        poly(ctx, [[0, -19], [3.8, -11], [0, -6], [-3.8, -11]], steel(ctx, 0, -20, 0, -6), 1.6);
        strokeLine(ctx, [[0, -14], [5, -12]], STEEL_L, 1.4, 0.9);
        strokeLine(ctx, [[0, -14], [-5, -12]], STEEL_L, 1.4, 0.9);
        ctx.restore();
      }
      gem(ctx, 0, 0, 5, '#8fdcff');
      break;
    }
    case 'fire': {
      // 烈焰爆裂：鎏金箍火珠 + 四向火舌
      flameTongue(ctx, 0, -17, 1.0, 0, CIN);
      flameTongue(ctx, -14, -6, 0.85, -0.75, CIN);
      flameTongue(ctx, 14, -6, 0.85, 0.75, CIN);
      flameTongue(ctx, 0, 18, 0.8, Math.PI, GOLD_M);
      const g = ctx.createRadialGradient(-4, -5, 2, 0, 2, 14);
      g.addColorStop(0, '#ffe9a8'); g.addColorStop(0.45, '#f28a2e'); g.addColorStop(1, CIN_D);
      disc(ctx, 0, 2, 13, g, 2.5);
      ctx.beginPath();
      ctx.arc(0, 2, 8, -0.5, 2.2);
      ctx.strokeStyle = GOLD_L;
      ctx.lineWidth = 2.2;
      ctx.stroke();
      break;
    }
    case 'thunder': {
      // 九霄雷引：雷令金牌 + 天降紫电金雷
      poly(ctx, [[-17, -20], [17, -20], [15, -11], [-15, -11]], gold(ctx), 2.2);
      disc(ctx, 0, -15.5, 2.4, CIN, 1.3);
      drawLightning(ctx, 1, 4, 1.12, gold(ctx, -6, -12, 6, 20));
      strokeLine(ctx, [[-17, 4], [-11, 1]], '#b8ecff', 2.2, 1.3);
      strokeLine(ctx, [[11, -4], [17, -7]], '#b8ecff', 2.2, 1.3);
      strokeLine(ctx, [[10, 13], [16, 15]], '#b8ecff', 2, 1.2);
      break;
    }
    case 'vine': {
      // 荆棘缠藤：铁棘刑环（粗藤环 + 外刺 + 内钩）
      ring(ctx, 0, 1, 14, 5.2, '#6e5a34', 2.1);
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        const c = Math.cos(a), s = Math.sin(a);
        const tx = -s, ty = c;
        poly(ctx, [
          [c * 11 + tx * 2.6, 1 + s * 11 + ty * 2.6],
          [c * 23, 1 + s * 23],
          [c * 11 - tx * 2.6, 1 + s * 11 - ty * 2.6],
        ], IVORY, 1.6);
      }
      gem(ctx, 0, 1, 3.6, JADE);
      break;
    }
    case 'earth': {
      // 厚土壁垒：镇岳方印（印钮山形 + 金边方印台）
      poly(ctx, [[-12, -15], [-6, -21], [0, -16], [7, -22], [13, -15], [12, -10], [-12, -10]], '#8f7752', 2);
      poly(ctx, [[-18, -10], [18, -10], [18, 17], [0, 20], [-18, 17]], gold(ctx), 2.4);
      poly(ctx, [[-12, -4], [12, -4], [12, 12], [-12, 12]], CIN_D, 1.8);
      strokeLine(ctx, [[-8, 8], [-3, 2], [1, 7], [6, 0], [9, 5]], GOLD_L, 2, 0);
      break;
    }
    case 'shop_metal': {
      // 杀伐之斧：新月宣花斧斜劈
      ctx.save();
      ctx.rotate(-0.62);
      strokeLine(ctx, [[0, -15], [0, 23]], '#7d4f27', 4.4, 2.2);
      poly(ctx, [[-2, -21], [14, -19], [21, -6], [15, 3], [4, 1], [8, -8], [-2, -9]], steel(ctx), 2.3);
      poly(ctx, [[-2, -21], [-17, -16], [-20, -4], [-12, 3], [-2, 1]], gold(ctx), 2.2);
      disc(ctx, 0, -11, 3.4, CIN, 1.6);
      ctx.restore();
      break;
    }
    case 'shop_wood': {
      // 草根汲取：盘根托灵珠，三根主根向下抓土
      strokeLine(ctx, [[0, -19], [0, -3]], '#7b5a2e', 5, 2);
      curve(ctx, [0, -12], [-13, -10], [-16, 5], '#7b5a2e', 4.5, 2);
      curve(ctx, [0, -12], [13, -10], [16, 5], '#7b5a2e', 4.5, 2);
      curve(ctx, [-15, 4], [-10, 15], [-5, 20], '#7b5a2e', 3.6, 1.8);
      curve(ctx, [15, 4], [10, 15], [5, 20], '#7b5a2e', 3.6, 1.8);
      curve(ctx, [0, -3], [2, 10], [0, 22], '#7b5a2e', 4.2, 1.8);
      gem(ctx, 0, 2, 8.5, JADE);
      poly(ctx, [[0, -20], [11, -22], [9, -15], [1, -15]], JADE, 1.8);
      break;
    }
    case 'shop_water': {
      // 定身寒针：玄冰神针斜贯 + 霜环刻度
      ring(ctx, -3, 3, 16, 2, rgba('#9be8ff', 0.85), 1.5);
      ctx.save();
      ctx.rotate(0.68);
      poly(ctx, [[0, -23], [3.4, -14], [2.2, 18], [0, 23], [-2.2, 18], [-3.4, -14]], steel(ctx), 1.9);
      poly(ctx, [[-5, 14], [5, 14], [3.6, 19], [-3.6, 19]], gold(ctx), 1.6);
      ctx.restore();
      gem(ctx, -14, -12, 3.4, '#9be8ff');
      gem(ctx, 14, 12, 2.6, '#9be8ff');
      break;
    }
    case 'shop_fire': {
      // 火焰漩涡：三勾玉旋火轮
      disc(ctx, 0, 0, 6, '#3a1008', 1.8);
      for (let i = 0; i < 3; i++) {
        const a = (i * Math.PI * 2) / 3;
        magatama(ctx, Math.cos(a) * 9.5, Math.sin(a) * 9.5 + 1, 12.5, a + Math.PI * 0.62, i === 1 ? GOLD_M : cinnabar(ctx));
      }
      ring(ctx, 0, 0, 21, 2, GOLD_M, 1.4);
      gem(ctx, 0, 0, 3, '#ffd66b');
      break;
    }
    case 'shop_metal2': {
      // 千机飞刃：三枚柳叶金刃扇形齐出
      for (const [dx, rot] of [[-12, -0.48], [0, 0], [12, 0.48]] as [number, number][]) {
        ctx.save();
        ctx.translate(dx * 0.9, 4 - Math.abs(dx) * 0.2);
        ctx.rotate(rot);
        poly(ctx, [[0, -21], [6.5, -5], [3, 8], [-3, 8], [-6.5, -5]], steel(ctx), 2);
        poly(ctx, [[-5, 7], [5, 7], [4, 11], [-4, 11]], gold(ctx), 1.6);
        ctx.restore();
      }
      curve(ctx, [-14, 15], [0, 22], [14, 15], CIN, 2.4, 1.4);
      break;
    }
    case 'shop_earth': {
      // 坚震甲胄：玄甲护心镜（山纹胸甲 + 鎏金护心镜 + 铆钉）
      poly(ctx, [[-17, -16], [-7, -20], [7, -20], [17, -16], [20, -4], [14, 18], [0, 22], [-14, 18], [-20, -4]], gold(ctx), 2.4);
      poly(ctx, [[-12, -12], [12, -12], [13, 2], [0, 15], [-13, 2]], '#6d5836', 2);
      disc(ctx, 0, -1, 8.5, steel(ctx), 2);
      gem(ctx, 0, -1, 3.2, CIN);
      for (const [x, y] of [[-15, -12], [15, -12], [-12, 13], [12, 13]]) disc(ctx, x, y, 1.8, GOLD_L, 1);
      break;
    }
    case 'shop_earth2': {
      // 巨门化暗：幽石拱顶巨门 + 门缝紫黑冷光 + 门钉
      ctx.save();
      ctx.shadowColor = 'rgba(120,70,200,0.55)';
      ctx.shadowBlur = 6;
      poly(ctx, [[-15, 20], [-15, -7], [-11, -17], [0, -21], [11, -17], [15, -7], [15, 20]], '#3d3847', 2.5);
      ctx.restore();
      poly(ctx, [[-11, 17], [-11, -5], [-8, -12], [0, -15], [8, -12], [11, -5], [11, 17]], '#26212f', 1.8);
      strokeLine(ctx, [[0, -15], [0, 17]], '#c9a2ff', 1.8, 0);
      for (const x of [-7.5, 7.5]) {
        for (const y of [-7, -1, 5]) disc(ctx, x, y, 1.5, GOLD_M, 0.8);
      }
      poly(ctx, [[-20, -7], [-20, -17], [0, -23], [20, -17], [20, -7], [15, -7], [15, -13], [0, -18], [-15, -13], [-15, -7]], gold(ctx), 2);
      break;
    }
    case 'shop_metal3': {
      // 罡气反震：青铜洪钟 + 外推声波弧
      curve(ctx, [-22, -8], [-26, 2], [-21, 12], GOLD_L, 2.2, 1.3);
      curve(ctx, [22, -8], [26, 2], [21, 12], GOLD_L, 2.2, 1.3);
      disc(ctx, 0, -19, 3.6, GOLD_M, 1.8);
      ctx.beginPath();
      ctx.moveTo(-8, -15);
      ctx.bezierCurveTo(-15, -10, -13, 8, -17, 15);
      ctx.lineTo(17, 15);
      ctx.bezierCurveTo(13, 8, 15, -10, 8, -15);
      ctx.closePath();
      ctx.fillStyle = gold(ctx, -14, -15, 14, 15);
      ctx.fill();
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.3;
      ctx.stroke();
      strokeLine(ctx, [[-16, 10], [16, 10]], GOLD_D, 2, 1);
      disc(ctx, 0, -3, 3.6, CIN, 1.5);
      break;
    }
    case 'shop_earth3': {
      // 化镜为刃：左青铜古镜、右出鞘飞剑
      disc(ctx, -7, 2, 13.5, gold(ctx), 2.3);
      disc(ctx, -7, 2, 9.2, steel(ctx, -15, -6, 1, 10), 1.6);
      curve(ctx, [-11, -3], [-8, -6], [-4, -2], '#ffffff', 1.8, 0.8);
      swordShape(ctx, 10, -3, 34, 0.42, gold(ctx, 0, -20, 16, 14), JADE);
      break;
    }
    case 'shop_fire3': {
      // 焚血符：燃烧朱砂符纸（焦褐符身 + 金红符胆 + 顶焰）
      flameTongue(ctx, 0, -19, 1.1, 0, CIN);
      flameTongue(ctx, -9, -15, 0.75, -0.35, GOLD_M);
      flameTongue(ctx, 9, -15, 0.75, 0.35, GOLD_M);
      talismanPaper(ctx, 0, 4, -0.12, 19, 29, '#e8c98e', CIN_D);
      break;
    }
    case 'shop_metal4': {
      // 引雷印：方形雷纹金印 + 木行青绳（element=wood）+ 叠印光圈
      ring(ctx, 0, 2, 21, 1.8, rgba(JADE, 0.8), 1.3);
      poly(ctx, [[-13, -10], [13, -10], [13, 16], [-13, 16]], gold(ctx), 2.3);
      poly(ctx, [[-9, -6], [9, -6], [9, 12], [-9, 12]], CIN_D, 1.8);
      drawLightning(ctx, 0, 3, 0.45, GOLD_L);
      // 印钮
      poly(ctx, [[-6, -10], [-5, -20], [5, -20], [6, -10]], gold(ctx), 2);
      strokeLine(ctx, [[5, -19], [16, -13]], JADE, 2.4, 1.3);
      break;
    }
    case 'shop_water3': {
      // 残影寒潭：寒潭同心冰纹 + 六角霜心
      ring(ctx, 0, 2, 20, 2.4, rgba(E_COL.water, 0.8), 1.5);
      ring(ctx, 0, 2, 13, 2, '#bfefff', 1.3);
      for (let i = 0; i < 6; i++) {
        ctx.save();
        ctx.translate(0, 2);
        ctx.rotate((i * Math.PI) / 3);
        strokeLine(ctx, [[0, -3], [0, -11]], STEEL_L, 1.8, 1);
        ctx.restore();
      }
      disc(ctx, 0, 2, 3.6, '#ffffff', 1.3);
      break;
    }
    case 'shop_metal5': {
      // 回旋炎波：旋回火刃弯月 + 回旋轨道
      ring(ctx, 0, 0, 20, 1.6, rgba(CIN, 0.7), 1.2);
      ctx.beginPath();
      ctx.moveTo(-18, -6);
      ctx.quadraticCurveTo(4, -24, 19, -5);
      ctx.quadraticCurveTo(2, -8, -11, 11);
      ctx.quadraticCurveTo(-14, 3, -18, -6);
      ctx.fillStyle = cinnabar(ctx);
      ctx.fill();
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.3;
      ctx.stroke();
      poly(ctx, [[-14, 4], [16, -10], [10, 5], [-6, 16]], gold(ctx, -12, -8, 12, 14), 2);
      break;
    }
    case 'shop_metal6': {
      // 剑灵随行：交叉双灵剑 + 木行青灵环
      ring(ctx, 0, 2, 20, 1.8, rgba(JADE, 0.75), 1.3);
      swordShape(ctx, -7, -1, 36, -0.55, steel(ctx), JADE);
      swordShape(ctx, 7, -1, 36, 0.55, gold(ctx), JADE);
      gem(ctx, 0, 4, 3.2, JADE);
      break;
    }
    case 'shop_water4': {
      // 沧溟引潮：潮汐旋涡 + 水珠潮珠（内疏外密三钩玉水旋）
      for (let i = 0; i < 3; i++) {
        const a = (i * Math.PI * 2) / 3 + 0.4;
        magatama(ctx, Math.cos(a) * 9, Math.sin(a) * 9, 12, a + Math.PI * 0.68, steel(ctx, -14, -14, 14, 14));
      }
      ring(ctx, 0, 0, 21, 2, '#7ec8f8', 1.5);
      gem(ctx, 0, 0, 5.4, '#5fd0ff');
      gem(ctx, -17, -13, 2.8, '#9fe6ff');
      break;
    }

    /* ==================== 16 通用强化 ==================== */
    case 'u_dmg': {
      // 雷霆万钧：八棱金瓜雷锤（鼓腹瓜棱弧面 + 吞口金箍 + 朱砂顶珠 + 红缨雷火）
      ctx.save();
      ctx.translate(3, -2);
      ctx.rotate(-0.38);
      strokeLine(ctx, [[0, 4], [0, 25]], '#7a4e29', 4.6, 2);
      curve(ctx, [0, 20], [9, 23], [7, 29], CIN, 2.4, 1.3);
      poly(ctx, [[0, 23], [4.2, 26], [0, 29.5], [-4.2, 26]], gold(ctx), 1.6);
      ctx.beginPath();
      ctx.moveTo(-14, -20);
      ctx.quadraticCurveTo(-23, -8, -14, 4);
      ctx.lineTo(14, 4);
      ctx.quadraticCurveTo(23, -8, 14, -20);
      ctx.closePath();
      ctx.fillStyle = gold(ctx, -20, -20, 20, 4);
      ctx.fill();
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.5;
      ctx.stroke();
      curve(ctx, [-11, -19], [-16, -8], [-11, 3.5], GOLD_D, 1.5, 0.7);
      curve(ctx, [-5, -20], [-7, -8], [-5, 4], GOLD_L, 1.3, 0.6);
      curve(ctx, [5, -20], [7, -8], [5, 4], GOLD_D, 1.5, 0.7);
      curve(ctx, [11, -19], [16, -8], [11, 3.5], GOLD_D, 1.5, 0.7);
      poly(ctx, [[-14.5, -22], [14.5, -22], [15.5, -18.5], [-15.5, -18.5]], gold(ctx), 1.8);
      poly(ctx, [[-15.5, 3.5], [15.5, 3.5], [14.5, 6.5], [-14.5, 6.5]], gold(ctx), 1.8);
      gem(ctx, 0, -24, 3.2, CIN);
      ctx.restore();
      drawLightning(ctx, -19, 13, 0.56, GOLD_L);
      drawLightning(ctx, 20, 11, 0.46, '#fff3c4');
      break;
    }
    case 'u_spd': {
      // 电光石火：鎏金疾风飞梭（流线梭身 + 双翼尾鳍 + 三缕弧形风尾）
      curve(ctx, [-22, -10], [-14, -13], [-7, -8], GOLD_L, 2.2, 1.2);
      curve(ctx, [-24, 1], [-15, -2], [-8, 0], GOLD_M, 2.4, 1.2);
      curve(ctx, [-20, 12], [-12, 8], [-6, 7], GOLD_L, 2.0, 1.2);
      ctx.save();
      ctx.translate(3, -1);
      ctx.rotate(0.62);
      poly(ctx, [[-4, 8], [-14, 17], [-4, 15]], gold(ctx), 1.8);
      poly(ctx, [[4, 8], [14, 17], [4, 15]], gold(ctx), 1.8);
      ctx.beginPath();
      ctx.moveTo(0, -23);
      ctx.bezierCurveTo(10, -10, 11, 5, 0, 19);
      ctx.bezierCurveTo(-11, 5, -10, -10, 0, -23);
      ctx.closePath();
      ctx.fillStyle = gold(ctx, -10, -22, 10, 18);
      ctx.fill();
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.3;
      ctx.stroke();
      strokeLine(ctx, [[0, -17], [0, 12]], CIN, 2.1, 1.0);
      ctx.restore();
      break;
    }
    case 'u_proj': {
      // 磁暴分流：三才御剑扇面（三柄金铁飞剑分三路齐出）
      swordShape(ctx, -13, 3, 34, -0.52, gold(ctx, -10, -20, 10, 10), CIN);
      swordShape(ctx, 13, 3, 34, 0.52, gold(ctx, -10, -20, 10, 10), CIN);
      swordShape(ctx, 0, -1, 40, 0, steel(ctx), GOLD_M);
      break;
    }
    case 'u_chain': {
      // 雷链：三环相扣金铁锁链 + 链心电火
      for (const [x, y] of [[-11, 7], [0, 0], [11, -7]] as Pt[]) {
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(-0.62);
        ctx.beginPath();
        ctx.ellipse(0, 0, 9, 5.6, 0, 0, Math.PI * 2);
        ctx.strokeStyle = INK;
        ctx.lineWidth = 5.8;
        ctx.stroke();
        ctx.strokeStyle = GOLD_M;
        ctx.lineWidth = 3.4;
        ctx.stroke();
        ctx.restore();
      }
      drawLightning(ctx, 0, 0, 0.5, '#fff3c4');
      break;
    }
    case 'u_def': {
      // 超厚脸皮：鎏金玄铁龟盾（弧面厚金包边 + 玄漆盾心 + 朱砂护心宝镜）
      ctx.beginPath();
      ctx.moveTo(-14, -19);
      ctx.quadraticCurveTo(0, -24, 14, -19);
      ctx.quadraticCurveTo(22, -15, 20, -2);
      ctx.quadraticCurveTo(17, 12, 0, 22);
      ctx.quadraticCurveTo(-17, 12, -20, -2);
      ctx.quadraticCurveTo(-22, -15, -14, -19);
      ctx.closePath();
      ctx.fillStyle = gold(ctx, -20, -22, 20, 22);
      ctx.fill();
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.5;
      ctx.stroke();
      poly(ctx, [[-11, -14], [0, -17], [11, -14], [13, -2], [0, 16], [-13, -2]], '#263036', 1.6);
      curve(ctx, [-15, -16], [-19, -6], [-10, 11], GOLD_L, 1.6, 0);
      ring(ctx, 0, -2, 5.8, 3.4, GOLD_M, 1.4);
      gem(ctx, 0, -2, 4.2, CIN);
      for (const [x, y] of [[-13, -11], [13, -11], [0, 15]]) disc(ctx, x, y, 1.5, GOLD_L, 1);
      break;
    }
    case 'u_resist': {
      // 霸体锻炼：鎏金金刚降魔杵
      for (const dir of [-1, 1]) {
        poly(ctx, [[0, dir * 23], [6 * dir, dir * 13], [0, dir * 8], [-6 * dir, dir * 13]], gold(ctx), 1.8);
      }
      disc(ctx, 0, 0, 6.8, gold(ctx), 2);
      disc(ctx, 0, 0, 2.6, CIN, 1.2);
      break;
    }
    case 'u_aura': {
      // 磁场扩张：外扩罗盘金环 + 四极磁钉
      ring(ctx, 0, 0, 20, 2, rgba(GOLD_M, 0.9), 1.4);
      ring(ctx, 0, 0, 12, 2.2, GOLD_L, 1.3);
      disc(ctx, 0, 0, 4.6, cinnabar(ctx), 1.8);
      for (const a of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
        disc(ctx, Math.cos(a) * 16, Math.sin(a) * 16, 2.4, GOLD_L, 1.1);
      }
      break;
    }
    case 'u_hp': {
      // 铜皮铁骨：鎏金托底朱砂心血佩（切面宝石，不再是扁平红心）
      poly(ctx, [[0, 21], [-16, 6], [-17, -5], [-9, -14], [0, -8], [9, -14], [17, -5], [16, 6]], gold(ctx), 2.2);
      poly(ctx, [[0, 15], [-11, 4], [-12, -4], [-7, -9], [0, -4], [7, -9], [12, -4], [11, 4]], cinnabar(ctx), 1.8);
      poly(ctx, [[-9, -6], [-3, -6], [-6, 3]], '#ffb49a', 0);
      disc(ctx, 0, -17, 2.5, GOLD_L, 1.4);
      break;
    }
    case 'u_regen': {
      // 生生不息：青玉灵丹坐金莲托 + 三缕升腾丹气（莲瓣环抱代替平底盘）
      // 三缕丹气悬空缭绕（与丹顶留出空隙，不成樱桃柄）
      curve(ctx, [-11, -10], [-17, -17], [-12, -23], JADE, 1.7, 0.9);
      curve(ctx, [0, -15], [-3, -20], [1, -26], GOLD_L, 1.7, 0.9);
      curve(ctx, [11, -10], [17, -16], [13, -22], JADE, 1.7, 0.9);
      disc(ctx, 0, -28, 1.4, GOLD_L, 0.8);
      poly(ctx, [[-13, 17], [13, 17], [10, 22], [-10, 22]], gold(ctx), 1.8);
      poly(ctx, [[-2, 15], [-20, 5], [-17, -1], [-7, 6]], gold(ctx), 1.9);
      poly(ctx, [[2, 15], [20, 5], [17, -1], [7, 6]], gold(ctx), 1.9);
      gem(ctx, 0, 1, 10.8, JADE);
      poly(ctx, [[-14, 7], [0, 16], [14, 7], [8, 17], [-8, 17]], gold(ctx), 1.8);
      disc(ctx, 0, 11, 2.1, CIN, 1.1);
      break;
    }
    case 'u_fist': {
      // 拳头强化：雷纹护指金甲拳套（握拳弧面 + 四枚钢金护指节 + 朱砂缠腕绳）
      ctx.save();
      ctx.rotate(-0.16);
      poly(ctx, [[-11, 11], [11, 11], [12, 22], [-12, 22]], cinnabar(ctx), 2.2);
      strokeLine(ctx, [[-10, 14], [10, 16]], GOLD_M, 1.6, 0.8);
      strokeLine(ctx, [[-10, 19], [10, 20]], GOLD_M, 1.4, 0.8);
      poly(ctx, [[-12, 9.5], [12, 9.5], [12, 12.5], [-12, 12.5]], gold(ctx), 1.6);
      ctx.beginPath();
      ctx.moveTo(-13, -6);
      ctx.quadraticCurveTo(-14, 9, -11, 10);
      ctx.lineTo(12, 10);
      ctx.quadraticCurveTo(15, 3, 13, -7);
      ctx.closePath();
      ctx.fillStyle = gold(ctx, -14, -8, 14, 10);
      ctx.fill();
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.2;
      ctx.stroke();
      poly(ctx, [[-13, -4], [-19, -1], [-19, 6], [-13, 8], [-12, 2]], gold(ctx), 1.9);
      for (const [x, top] of [[-11.5, -14], [-5.5, -16], [0.5, -16], [6.5, -14]] as [number, number][]) {
        ctx.beginPath();
        ctx.moveTo(x, 2);
        ctx.lineTo(x, top + 3);
        ctx.quadraticCurveTo(x + 2.8, top - 1, x + 5.6, top + 3);
        ctx.lineTo(x + 5.6, 2);
        ctx.closePath();
        ctx.fillStyle = steel(ctx, x, top, x + 5.6, 2);
        ctx.fill();
        ctx.strokeStyle = INK;
        ctx.lineWidth = 1.8;
        ctx.stroke();
      }
      drawLightning(ctx, 0, 5, 0.34, CIN);
      ctx.restore();
      break;
    }
    case 'u_move': {
      // 御风而行：卷云青玉风佩（鎏金云头扣 + 玉环 + 三缕流风垂缨）
      curve(ctx, [-4, 4], [-19, 11], [-12, 22], GOLD_L, 2.4, 1.2);
      curve(ctx, [4, 4], [19, 10], [14, 21], IVORY, 2.2, 1.2);
      ring(ctx, 0, -4, 9.6, 5, JADE, 1.9);
      ring(ctx, 0, -4, 9.6, 1.8, '#a6e3c2', 0);
      disc(ctx, 0, -4, 4.6, '#1e2420', 1.5);
      poly(ctx, [[-6, -14], [-4, -19], [0, -22], [4, -19], [6, -14]], gold(ctx), 1.9);
      disc(ctx, 0, -18.5, 1.6, CIN, 1);
      disc(ctx, 0, 10, 3.2, gold(ctx), 1.5);
      break;
    }
    case 'u_last': {
      // 背水一战：残阳赤轮 + 断岳重剑（孤剑立断水）
      disc(ctx, 0, -2, 19, cinnabar(ctx, -16, -18, 16, 16), 2.2);
      poly(ctx, [[-4.5, -21], [4.5, -21], [4.5, 7], [-4.5, 7]], steel(ctx), 2.2);
      poly(ctx, [[-12, 6], [12, 6], [10, 10], [-10, 10]], gold(ctx), 1.8);
      strokeLine(ctx, [[0, 10], [0, 21]], CIN_D, 4, 1.8);
      strokeLine(ctx, [[-17, 14], [-9, 14]], IVORY, 1.6, 1);
      strokeLine(ctx, [[9, 17], [18, 17]], IVORY, 1.6, 1);
      break;
    }
    case 'u_pickup': {
      // 磁吸之力：玄铁鎏金磁石 + 三颗被吸灵石
      ctx.beginPath();
      ctx.arc(0, -1, 13, Math.PI, Math.PI * 2, false);
      ctx.lineTo(13, 13);
      ctx.lineTo(5, 13);
      ctx.lineTo(5, -1);
      ctx.arc(0, -1, 5, 0, Math.PI, true);
      ctx.lineTo(-5, 13);
      ctx.lineTo(-13, 13);
      ctx.closePath();
      ctx.fillStyle = '#3b4248';
      ctx.fill();
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.3;
      ctx.stroke();
      poly(ctx, [[-13, 6], [-5, 6], [-5, 14], [-13, 14]], gold(ctx), 1.7);
      poly(ctx, [[5, 6], [13, 6], [13, 14], [5, 14]], gold(ctx), 1.7);
      gem(ctx, -15, -17, 3.4, '#8fdcff');
      gem(ctx, 0, -21, 3.8, '#8fdcff');
      gem(ctx, 15, -17, 3.4, '#8fdcff');
      break;
    }
    case 'u_xp': {
      // 悟道通明：展开的金轴玉简书卷（圆轴金头 + 墨书简字 + 朱砂束绳）
      ctx.beginPath();
      ctx.moveTo(-14, -11);
      ctx.quadraticCurveTo(0, -8, 14, -11);
      ctx.lineTo(14, 15);
      ctx.quadraticCurveTo(0, 18, -14, 15);
      ctx.closePath();
      ctx.fillStyle = '#efe3c2';
      ctx.fill();
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.1;
      ctx.stroke();
      for (const x of [-5, 4]) strokeLine(ctx, [[x, -9], [x, 14]], rgba(GOLD_D, 0.45), 0.9, 0);
      for (const x of [-10, -1, 8]) {
        strokeLine(ctx, [[x, -5], [x + 3, -5]], INK, 1.3, 0);
        strokeLine(ctx, [[x, 0], [x + 3, 0]], INK, 1.3, 0);
        strokeLine(ctx, [[x, 5], [x + 2.5, 5]], INK, 1.3, 0);
      }
      for (const x of [-15.5, 15.5]) {
        poly(ctx, [[x - 3, -13], [x + 3, -13], [x + 3, 16], [x - 3, 16]], gold(ctx), 1.8);
        disc(ctx, x, -13, 3.8, gold(ctx), 1.6);
        disc(ctx, x, 16, 3.8, gold(ctx), 1.6);
      }
      poly(ctx, [[-17, -2], [17, 2], [17, 5], [-17, 1]], cinnabar(ctx), 1.4);
      curve(ctx, [1, 2], [8, -8], [13, -18], CIN, 2.1, 1.1);
      gem(ctx, 14, -20, 4.4, '#ffe08a');
      break;
    }
    case 'u_elem': {
      // 五行护身：鎏金五行盘 + 五色灵珠
      disc(ctx, 0, 0, 20, gold(ctx, -20, -20, 20, 20), 2.3);
      disc(ctx, 0, 0, 14.5, '#25201a', 1.6);
      const cols = [E_COL.metal, E_COL.wood, E_COL.water, E_COL.fire, E_COL.earth];
      for (let i = 0; i < 5; i++) {
        const a = -Math.PI / 2 + (i / 5) * Math.PI * 2;
        gem(ctx, Math.cos(a) * 10, Math.sin(a) * 10, 3.4, cols[i]);
      }
      disc(ctx, 0, 0, 3, CIN, 1.4);
      break;
    }
    case 'u_shield': {
      // 磁场护体：青玉磁盾 + 中心护珠 + 外磁场弧
      curve(ctx, [-22, -10], [-25, 6], [-15, 18], GOLD_L, 2, 1.2);
      curve(ctx, [22, -10], [25, 6], [15, 18], GOLD_L, 2, 1.2);
      poly(ctx, [[0, -21], [16, -13], [15, 5], [0, 21], [-15, 5], [-16, -13]], gold(ctx), 2.3);
      poly(ctx, [[0, -15], [10.5, -9], [10, 3], [0, 14], [-10, 3], [-10.5, -9]], '#2b5d46', 1.7);
      gem(ctx, 0, 0, 4.8, JADE);
      break;
    }

    /* ==================== HUD 小图标 ==================== */
    case 'hud_chart': {
      // 战功册：玉轴卷册 + 朱砂战绩柱
      poly(ctx, [[-16, -15], [16, -15], [16, 16], [-16, 16]], IVORY, 2.2);
      strokeLine(ctx, [[-19, -16], [19, -16]], GOLD_M, 4, 1.6);
      strokeLine(ctx, [[-19, 17], [19, 17]], GOLD_M, 4, 1.6);
      poly(ctx, [[-10, 10], [-5, 10], [-5, 0], [-10, 0]], GOLD_M, 1.3);
      poly(ctx, [[-2.5, 10], [2.5, 10], [2.5, -4], [-2.5, -4]], GOLD_M, 1.3);
      poly(ctx, [[5, 10], [10, 10], [10, -9], [5, -9]], CIN, 1.3);
      break;
    }
    case 'hud_spirit': {
      // 先天灵宝：紫金葫芦（上小下大、束腰明显，缩小后不再像圆底试剂瓶）+ 鎏金腰箍 + 朱砂绳
      const g = ctx.createLinearGradient(-11, -18, 12, 20);
      g.addColorStop(0, '#e9d5ff'); g.addColorStop(0.5, '#a477ee'); g.addColorStop(1, '#5b3899');
      // 颈部实心连接先铺底，让上下球外轮廓自然内收
      ctx.fillStyle = '#9d6be8';
      poly(ctx, [[-4.2, -4], [4.2, -4], [6.2, 2.5], [-6.2, 2.5]], '#9d6be8', 0);
      disc(ctx, 0, 10, 10.2, g, 2.3);
      disc(ctx, 0, -8.5, 6.6, g, 2.2);
      // 葫芦嘴与金塞
      poly(ctx, [[-2.8, -14.5], [2.8, -14.5], [2.2, -19.5], [-2.2, -19.5]], gold(ctx), 1.7);
      // 腰间金箍 + 朱砂绳结（盖住上下圆交界缝，一眼认出束腰葫芦）
      strokeLine(ctx, [[-5.8, -1.2], [5.8, -1.2]], GOLD_L, 3.2, 1.4);
      strokeLine(ctx, [[-2.4, -2.8], [0, -0.2], [2.4, -2.8]], CIN, 1.8, 0.8);
      curve(ctx, [4.5, -1], [13, 6], [9, 19], CIN, 2.3, 1.2);
      break;
    }
    case 'hud_treasure': {
      // 聚宝匣：鎏金箱身 + 朱砂宝珠盖
      poly(ctx, [[-19, -5], [19, -5], [17, 16], [-17, 16]], gold(ctx), 2.3);
      poly(ctx, [[-20, -15], [20, -15], [20, -4], [-20, -4]], gold(ctx, -20, -15, 20, -4), 2.3);
      poly(ctx, [[-5, -6], [5, -6], [5, 4], [-5, 4]], cinnabar(ctx), 1.7);
      gem(ctx, -11, -10, 2.6, '#7fd6a4');
      gem(ctx, 11, -10, 2.6, '#8fdcff');
      break;
    }
    case 'hud_stats': {
      // 修行录：展开的青简帛书 + 朱批字行
      poly(ctx, [[-17, -17], [17, -17], [15, 17], [-15, 17]], IVORY, 2.2);
      strokeLine(ctx, [[-19, -17], [-19, 17]], '#6e4726', 4.2, 1.8);
      strokeLine(ctx, [[-10, -10], [9, -10]], CIN_D, 2.2, 0);
      strokeLine(ctx, [[-10, -3], [11, -3]], '#4a3b2a', 2.2, 0);
      strokeLine(ctx, [[-10, 4], [7, 4]], '#4a3b2a', 2.2, 0);
      disc(ctx, 9, 10, 4, CIN, 1.4);
      break;
    }
    case 'hud_bolt': {
      drawLightning(ctx, 0, 0, 1.3, gold(ctx, -10, -20, 10, 20));
      break;
    }
    case 'hud_clock': {
      // 日晷时辰：鎏金日晷盘 + 晷针
      disc(ctx, 0, 0, 20, gold(ctx), 2.3);
      disc(ctx, 0, 0, 15, '#25201a', 1.5);
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4;
        strokeLine(ctx, [[Math.cos(a) * 11.5, Math.sin(a) * 11.5], [Math.cos(a) * 14.5, Math.sin(a) * 14.5]], GOLD_L, 1.5, 0);
      }
      poly(ctx, [[0, -12], [4, 2], [0, 5], [-2, 0]], GOLD_L, 1.5);
      disc(ctx, 0, 1, 2.2, CIN, 1);
      break;
    }
    case 'hud_talisman': {
      talismanPaper(ctx, 0, 0, -0.06, 21, 36, IVORY, CIN_D);
      break;
    }
  }
}

/** 外部入口：在 (w, h) 中心绘制指定图标，内容占画布约 78% */
export function drawArtifactIcon(ctx: CanvasRenderingContext2D, kind: ArtifactKind, w = 64, h = 64): void {
  ctx.save();
  ctx.translate(w / 2, h / 2);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  drawInner(ctx, kind);
  ctx.restore();
}
