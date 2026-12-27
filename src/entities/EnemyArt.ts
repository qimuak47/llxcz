/**
 * 妖兽美术（Canvas2D，烘焙用）
 *
 * 与 `PlayerArt` / `EnvoyArt` 同一套语言：纸本水墨 + 单一墨线勾边 + 明度阶梯。
 *
 * 2026-12-25 美化版（对标五行神使「明王法相」）：
 *   - 2 倍超采样烘焙（`ENEMY_BAKE_SS`），局内 Image 以 1/2 缩放显示，仅外观贴图变化，碰撞与判定不变；
 *   - 保留原有七种物种剪影、主色色相与相位动画，不做整体墨色压暗；
 *   - 每个体块补内部细墨线勾边（原版只填色靠外圈膨胀黑边，放大后部件糊成一团），
 *     并点缀金泥线纹 / 朱砂 / 石青矿物色，与神使的重彩造像语言呼应。
 *
 * 2026-12-07：从 Phaser `Graphics` 整体迁到 Canvas2D。
 * 原因不是"换个 API"，而是 `Graphics` 只有平涂色块与等宽折线：
 * 体积全靠「亮一块、暗一块」堆，凑近看是色块拼图，也做不了渐变、圆角线帽与内描边。
 * Canvas2D 下每个体块一次径向渐变就能立起来，墨线可以做 0.9px 的内描边与受光边，
 * 与主角 / 神使 / 电影菜单的画法终于统一。
 *
 * 造型原则不变（见 docs/老雷幸存者-美术缺陷复查与修改计划.md P1-02）：
 *   玩家要在 0.3 秒内判断「该躲谁」，靠的是**剪影**与**主色**，不是细节。
 *     1. 轮廓：矮胖长耳 / 瘦长锯齿 / 低伏 S 形 / 宽翼 / 横宽甲壳 / 竖圆角羽 / 蹲坐宽三角；
 *     2. 主色：暖白 / 冷灰蓝 / 深绿 / 深紫 / 水青 / 赭金 / 苔绿（明度阶梯两两差 ≥ 12%）；
 *     3. 附加：红眼绒尾 / 竖脊前爪 / 鳞纹信子 / 翼膜骨架 / 双钳 / 角羽 / 背疣。
 *
 * 全部为**不透明填充**：`addInkOutline` 会按 alpha > 205 二值化剪影，
 * 任何 alpha < 0.8 的部件都会被排除在墨线之外（表现为边缘缺一段墨）。
 * 需要「半透明感」时用两层不透明色叠出，而不是真的调低 alpha。
 */
import type { Element } from '../systems/ElementSystem';
import { ELEMENT_COLORS } from '../systems/ElementSystem';
import type { EnemyKind } from './Enemy';

const TAU = Math.PI * 2;

/** 纹理画布边长：需覆盖耳朵 / 翅膀 / 尖刺 / 五行点的最大外扩 */
export const ENEMY_BAKE_SS = 2;
export function enemyArtSize(radius: number): number {
  return Math.ceil((radius * 1.5 + 22) * 2 * ENEMY_BAKE_SS);
}

/** 每种妖兽的肤色（美术用色，与 COLORS 里的 UI 语义色分开） */
interface Skin {
  base: number;
  light: number;
  dark: number;
  /** 眼睛 */
  eye: number;
}

const SKIN: Record<EnemyKind, Skin> = {
  // 宣纸白 #f0eadc：暖白微旧不塑料，朱砂眼与金线点缀（第三批 #14）
  rabbit: { base: 0xf0eadc, light: 0xfaf6ec, dark: 0xc4b9a4, eye: 0xb3261e },
  // 铁灰青：狼毫铁鬃，银青冷调
  wolf: { base: 0x647887, light: 0x90a8b8, dark: 0x384650, eye: 0xe8453a },
  // 石绿：矿物石绿蟒身，暗鳞金脊
  snake: { base: 0x3f7f4e, light: 0x6aa96c, dark: 0x214429, eye: 0xf2c94c },
  // 绛紫：绛紫翼膜比糖果紫更沉稳，与火行气质相合
  bat: { base: 0x84417f, light: 0xb06aa6, dark: 0x421c46, eye: 0xf7d34d },
  // 石青：青蓝甲壳配铜金棱线
  crab: { base: 0x4f8ca8, light: 0x8bc2d8, dark: 0x29566e, eye: 0xffe066 },
  // 铜羽赭金：雷羽枭改铜金翎羽，减少卡通荧光感
  owl: { base: 0xcf9f38, light: 0xf0cf78, dark: 0x7c5616, eye: 0xffd24a },
  // 苔绿：苔绿蟾身配金蟾背纹
  toad: { base: 0x778a3d, light: 0xa8bc68, dark: 0x445222, eye: 0xf5cf4c },
  boss: { base: 0x1f1a1f, light: 0x3a3040, dark: 0x0d0a0e, eye: 0xffd54f },
};

// ==================== 颜色 / 路径小工具 ====================

/** 墨色，与 Art2D / PlayerArt 同一支笔 */
const INK = '26,18,8';
const ink = (a: number): string => `rgba(${INK},${a})`;
const hex = (c: number): string => '#' + (c >>> 0).toString(16).padStart(6, '0');
const rgba = (c: number, a: number): string =>
  `rgba(${(c >> 16) & 255},${(c >> 8) & 255},${c & 255},${a})`;

type Pt = { x: number; y: number };

function pathOf(ctx: CanvasRenderingContext2D, pts: Pt[]): void {
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
  ctx.closePath();
}

function fillPts(ctx: CanvasRenderingContext2D, pts: Pt[], style: string | CanvasGradient): void {
  pathOf(ctx, pts);
  ctx.fillStyle = style;
  ctx.fill();
}

function ellipsePath(
  ctx: CanvasRenderingContext2D, cx: number, cy: number, rx: number, ry: number,
): void {
  ctx.beginPath();
  ctx.ellipse(cx, cy, Math.max(0.1, rx), Math.max(0.1, ry), 0, 0, TAU);
}

function fillEllipse(
  ctx: CanvasRenderingContext2D, cx: number, cy: number, rx: number, ry: number,
  style: string | CanvasGradient,
): void {
  ellipsePath(ctx, cx, cy, rx, ry);
  ctx.fillStyle = style;
  ctx.fill();
}

/**
 * 体积渐变：光源在左上。
 *
 * 三档色（亮 / 主 / 暗）对齐 `Skin`，所以换主色只改 SKIN 一处；
 * 高光圆心偏到左上 `0.3 × 半径`，右下自然落到暗部，圆形因此读作球体。
 */
function shadeEllipse(
  ctx: CanvasRenderingContext2D, cx: number, cy: number, rx: number, ry: number, s: Skin,
): void {
  const g = ctx.createRadialGradient(
    cx - rx * 0.34, cy - ry * 0.4, Math.min(rx, ry) * 0.12,
    cx, cy, Math.max(rx, ry) * 1.18,
  );
  g.addColorStop(0, hex(s.light));
  g.addColorStop(0.52, hex(s.base));
  g.addColorStop(1, hex(s.dark));
  fillEllipse(ctx, cx, cy, rx, ry, g);
}

/** 受光边：左上 1px 的淡亮弧，让暗部里的体积"咬"出来（与电影菜单的 rim 同法） */
function rim(
  ctx: CanvasRenderingContext2D, cx: number, cy: number, rx: number, ry: number,
  color = 'rgba(255,252,240,0.5)', width = 1.05,
): void {
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(cx, cy, Math.max(0.1, rx), Math.max(0.1, ry), 0, Math.PI * 1.06, Math.PI * 1.96);
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.stroke();
  ctx.restore();
}

/** 一笔墨线（默认圆头圆角，短笔触不会拖出方角） */
function inkLine(
  ctx: CanvasRenderingContext2D, pts: Pt[], alpha = 0.75, width = 1,
): void {
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
  ctx.strokeStyle = ink(alpha);
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.stroke();
  ctx.restore();
}

/** 椭圆一段弧的墨线（用于口部 / 壳纹这类"开口"的线） */
function inkArc(
  ctx: CanvasRenderingContext2D, cx: number, cy: number, rx: number, ry: number,
  a0: number, a1: number, alpha = 0.7, width = 1,
): void {
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(cx, cy, rx, ry, 0, a0, a1);
  ctx.strokeStyle = ink(alpha);
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.stroke();
  ctx.restore();
}

// ==================== 几何小工具 ====================

/**
 * 沿线段展开的锥形四边形（根部宽 w0、尖端宽 w1）。
 *
 * 用于耳朵 / 尾巴 / 爪子 / 尖刺 —— 恒定线宽画不出「根粗尖细」；
 * 解析法线自己算点，既不依赖 canvas 变换，也保证各妖兽同一条锥形算法。
 */
function tapered(x1: number, y1: number, x2: number, y2: number, w0: number, w1: number): Pt[] {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  return [
    { x: x1 + nx * w0 * 0.5, y: y1 + ny * w0 * 0.5 },
    { x: x2 + nx * w1 * 0.5, y: y2 + ny * w1 * 0.5 },
    { x: x2 - nx * w1 * 0.5, y: y2 - ny * w1 * 0.5 },
    { x: x1 - nx * w0 * 0.5, y: y1 - ny * w0 * 0.5 },
  ];
}

/** 把一串「中心线 + 半宽」展开成闭合多边形（根部粗、尖端细的带状体） */
function bandPolygon(pts: { x: number; y: number; w: number }[]): Pt[] {
  const left: Pt[] = [];
  const right: Pt[] = [];
  for (let i = 0; i < pts.length; i++) {
    const prev = pts[Math.max(0, i - 1)];
    const next = pts[Math.min(pts.length - 1, i + 1)];
    let dx = next.x - prev.x;
    let dy = next.y - prev.y;
    const len = Math.hypot(dx, dy) || 1;
    dx /= len;
    dy /= len;
    const nx = -dy;
    const ny = dx;
    left.push({ x: pts[i].x + nx * pts[i].w, y: pts[i].y + ny * pts[i].w });
    right.push({ x: pts[i].x - nx * pts[i].w, y: pts[i].y - ny * pts[i].w });
  }
  return [...left, ...right.reverse()];
}

/** 竖向三档渐变：给长条体（蛇身 / 翼膜）一个「上亮下暗」的体积 */
function verticalShade(
  ctx: CanvasRenderingContext2D, pts: Pt[], s: Skin, lightBias = 0,
): CanvasGradient {
  let top = Infinity;
  let bottom = -Infinity;
  for (const p of pts) {
    top = Math.min(top, p.y);
    bottom = Math.max(bottom, p.y);
  }
  const g = ctx.createLinearGradient(0, top + lightBias, 0, bottom);
  g.addColorStop(0, hex(s.light));
  g.addColorStop(0.45, hex(s.base));
  g.addColorStop(1, hex(s.dark));
  return g;
}

/** 体块外勾细墨线：与明王法相每个部件独立 `fs(..., INK, lw)` 同一做法 */
function inkContourEllipse(
  ctx: CanvasRenderingContext2D, cx: number, cy: number, rx: number, ry: number, lw: number,
): void {
  ctx.save();
  ellipsePath(ctx, cx, cy, rx, ry);
  ctx.strokeStyle = ink(0.88);
  ctx.lineWidth = lw;
  ctx.lineJoin = 'round';
  ctx.stroke();
  ctx.restore();
}

function partEllipse(
  ctx: CanvasRenderingContext2D, cx: number, cy: number, rx: number, ry: number,
  s: Skin, lw: number,
): void {
  shadeEllipse(ctx, cx, cy, rx, ry, s);
  inkContourEllipse(ctx, cx, cy, rx, ry, lw);
}

function partPoly(
  ctx: CanvasRenderingContext2D, pts: Pt[], fill: string | CanvasGradient, lw: number,
): void {
  ctx.save();
  pathOf(ctx, pts);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.strokeStyle = ink(0.88);
  ctx.lineWidth = lw;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.stroke();
  ctx.restore();
}

function goldStroke(ctx: CanvasRenderingContext2D, pts: Pt[], width: number): void {
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
  ctx.strokeStyle = '#e3c068';
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.stroke();
  ctx.restore();
}

// ==================== 主入口 ====================

/**
 * 绘制妖兽美术。
 * 全部以传入的中心点 cx/cy 为基准（局部坐标），使同一份代码可直接烘焙成纹理。
 * 美术统一「朝右」，向左移动时由调用方 `setFlipX`。
 *
 * @param phase 动画相位 0~1，替代原先以 time 驱动的项
 */
export function drawEnemyArt(
  ctx: CanvasRenderingContext2D,
  cx: number, cy: number,
  phase: number,
  kind: EnemyKind,
  radius: number,
  element: Element,
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(ENEMY_BAKE_SS, ENEMY_BAKE_SS);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // 五行地面光环（半透明，alpha < 205 不会被外圈墨线二值化膨胀）
  if (element !== 'none') {
    const elColor = ELEMENT_COLORS[element];
    const gw = radius * 1.05;
    const gh = radius * 0.4;
    const gy = radius * 0.72;
    fillEllipse(ctx, 0, gy, gw, gh, rgba(elColor, 0.22));
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(0, gy, gw, gh, 0, 0, TAU);
    ctx.strokeStyle = rgba(elColor, 0.75);
    ctx.lineWidth = 1.15;
    ctx.stroke();
    ctx.restore();
  }

  switch (kind) {
    case 'rabbit': drawRabbit(ctx, 0, 0, phase, radius); break;
    case 'snake': drawSnake(ctx, 0, 0, phase, radius); break;
    case 'wolf': drawWolf(ctx, 0, 0, phase, radius); break;
    case 'bat': drawBat(ctx, 0, 0, phase, radius); break;
    case 'crab': drawCrab(ctx, 0, 0, phase, radius); break;
    case 'owl': drawOwl(ctx, 0, 0, phase, radius); break;
    case 'toad': drawToad(ctx, 0, 0, phase, radius); break;
    case 'boss': drawBoss(ctx, 0, 0, phase, radius); break;
  }

  ctx.restore();
}

// ==================== 妖兔：矮胖 + 长直耳 ====================

// ==================== 妖兔：宣纸白绒团 + 朱砂眼 + 金铃木缘 ====================

function drawRabbit(
  ctx: CanvasRenderingContext2D, cx: number, cy: number, phase: number, r: number,
): void {
  const s = SKIN.rabbit;
  const lw = Math.max(0.7, r * 0.075 * 0.88); // 第三批 #14：内部墨线同步收细约 12%
  const breathe = Math.sin(phase * TAU) * 0.5;
  const by = breathe * 0.4;

  // 后腿团
  partEllipse(ctx, cx - r * 0.46, cy + r * 0.42, r * 0.6, r * 0.54,
    { base: s.dark, light: s.base, dark: s.dark, eye: s.eye }, lw);

  // 绒球尾（三颗球）
  partEllipse(ctx, cx - r * 0.92, cy + r * 0.4, r * 0.22, r * 0.22, { ...s, base: 0xf3efe6, light: 0xfffdf8 }, lw * 0.8);
  partEllipse(ctx, cx - r * 0.78, cy + r * 0.16, r * 0.29, r * 0.29, { ...s, base: 0xf7f3ea, light: 0xffffff }, lw * 0.8);
  partEllipse(ctx, cx - r * 0.64, cy + r * 0.44, r * 0.2, r * 0.2, { ...s, base: 0xf3efe6, light: 0xffffff }, lw * 0.8);

  // 后耳（短暗）
  partPoly(ctx, tapered(cx + r * 0.44, cy - r * 0.6, cx + r * 0.18, cy - r * 1.88, r * 0.36, r * 0.22), hex(s.dark), lw);
  // 前耳（长亮，朱砂耳内 + 金缘）
  const earPts = tapered(cx + r * 0.78, cy - r * 0.64, cx + r * 0.74, cy - r * 2.0, r * 0.38, r * 0.23);
  partPoly(ctx, earPts, verticalShade(ctx, earPts, s), lw);
  partEllipse(ctx, cx + r * 0.74, cy - r * 1.98, r * 0.115, r * 0.13, { ...s, base: s.light, light: 0xffffff }, lw * 0.7);
  fillPts(ctx, tapered(cx + r * 0.77, cy - r * 0.8, cx + r * 0.75, cy - r * 1.82, r * 0.17, r * 0.09), '#e89688');

  // 躯干
  partEllipse(ctx, cx + r * 0.04, cy + r * 0.16 + by, r * 0.78, r * 0.68, s, lw);
  fillEllipse(ctx, cx + r * 0.28, cy + r * 0.48 + by, r * 0.44, r * 0.34, hex(s.light));
  // 背脊淡金如意云纹（中式瑞兽纹，远看成暗纹近看有金线）
  goldStroke(ctx, [
    { x: cx - r * 0.48, y: cy - r * 0.08 + by },
    { x: cx - r * 0.3, y: cy - r * 0.2 + by },
    { x: cx - r * 0.1, y: cy - r * 0.12 + by },
    { x: cx + r * 0.06, y: cy - r * 0.24 + by },
  ], Math.max(0.7, r * 0.05));

  // 颈间青绿灵索 + 金铃（点出木行灵气，不破暖白轮廓）
  inkLine(ctx, [
    { x: cx + r * 0.18, y: cy - r * 0.06 + by }, { x: cx + r * 0.44, y: cy + r * 0.18 + by },
  ], 0.9, Math.max(1.1, r * 0.11));
  ctx.save();
  ctx.strokeStyle = '#2f6b4f'; ctx.lineWidth = Math.max(0.8, r * 0.07); ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(cx + r * 0.2, cy - r * 0.04 + by); ctx.lineTo(cx + r * 0.43, cy + r * 0.18 + by); ctx.stroke();
  ctx.restore();
  partEllipse(ctx, cx + r * 0.34, cy + r * 0.26 + by, r * 0.13, r * 0.13,
    { base: 0xd6ac4c, light: 0xf6dfa0, dark: 0x946b22, eye: 0 }, lw * 0.7);

  // 头 + 口鼻
  partEllipse(ctx, cx + r * 0.66, cy - r * 0.22 + by, r * 0.58, r * 0.58, s, lw);
  fillEllipse(ctx, cx + r * 0.98, cy + r * 0.02 + by, r * 0.3, r * 0.24, hex(s.light));
  // 腮红与朱砂额点
  fillEllipse(ctx, cx + r * 0.84, cy + r * 0.0 + by, r * 0.12, r * 0.08, 'rgba(232,140,128,0.75)');
  fillEllipse(ctx, cx + r * 0.64, cy - r * 0.5 + by, r * 0.075, r * 0.075, '#c8352b');

  // 前爪
  partEllipse(ctx, cx + r * 0.38, cy + r * 0.8 + by, r * 0.29, r * 0.17, { ...s, base: s.light, light: 0xffffff }, lw * 0.8);
  partEllipse(ctx, cx - r * 0.1, cy + r * 0.82 + by, r * 0.27, r * 0.16, { ...s, base: s.light, light: 0xffffff }, lw * 0.8);

  // 鼻与红眼（深红眼眶 + 高光）
  partEllipse(ctx, cx + r * 1.14, cy - r * 0.02 + by, r * 0.1, r * 0.09, { base: 0xd86a7c, light: 0xf2a2ae, dark: 0xa84656, eye: 0 }, lw * 0.6);
  partEllipse(ctx, cx + r * 0.74, cy - r * 0.34 + by, r * 0.16, r * 0.16, { base: s.eye, light: 0xe85b4c, dark: 0x7c1410, eye: 0 }, lw * 0.7);
  fillEllipse(ctx, cx + r * 0.78, cy - r * 0.39 + by, r * 0.055, r * 0.055, '#fff4ee');
}

// ==================== 灵狼：铁鬃护颈 + 金铜铃 + 露齿狼吻 ====================

function drawWolf(
  ctx: CanvasRenderingContext2D, cx: number, cy: number, phase: number, r: number,
): void {
  const s = SKIN.wolf;
  const lw = Math.max(0.8, r * 0.075);
  const gait = Math.sin(phase * TAU);

  // 尾（上翘带浅银尾尖）
  const tailPts = tapered(cx - r * 0.85, cy - r * 0.14, cx - r * 1.52, cy - r * 0.64 + gait * r * 0.16, r * 0.36, r * 0.15);
  partPoly(ctx, tailPts, verticalShade(ctx, tailPts, s), lw);
  fillPts(ctx, tapered(cx - r * 1.3, cy - r * 0.46 + gait * r * 0.12, cx - r * 1.54, cy - r * 0.65 + gait * r * 0.16, r * 0.16, r * 0.07), hex(s.light));

  // 四肢
  const legs: [number, number][] = [
    [-r * 0.66, -1], [-r * 0.34, 1], [r * 0.24, -1], [r * 0.5, 1],
  ];
  for (const [lx, dir] of legs) {
    const lift = gait * r * 0.06 * dir;
    partPoly(ctx, tapered(cx + lx, cy + r * 0.1, cx + lx + r * 0.06 * dir, cy + r * 0.44 + lift, r * 0.3, r * 0.2), hex(s.dark), lw * 0.85);
    partPoly(ctx, tapered(cx + lx + r * 0.06 * dir, cy + r * 0.42 + lift, cx + lx + r * 0.1 * dir, cy + r * 0.68 + lift, r * 0.2, r * 0.15), hex(s.base), lw * 0.8);
    fillEllipse(ctx, cx + lx + r * 0.13 * dir, cy + r * 0.71 + lift, r * 0.12, r * 0.06, '#e6edf0');
  }

  // 躯干
  partEllipse(ctx, cx - r * 0.1, cy - r * 0.08, r * 0.82, r * 0.36, s, lw);
  // 背脊铁鬃锯齿
  for (let i = 0; i < 5; i++) {
    const bx = cx - r * 0.66 + i * r * 0.26;
    partPoly(ctx, [
      { x: bx - r * 0.1, y: cy - r * 0.32 },
      { x: bx + r * 0.02, y: cy - r * 0.47 },
      { x: bx + r * 0.16, y: cy - r * 0.34 },
    ], hex(i % 2 === 0 ? s.dark : s.base), lw * 0.65);
  }

  // 颈胸银白鬃毛簇（狼的“鬃斗篷”）
  for (let i = 0; i < 4; i++) {
    const a = -0.9 + i * 0.55;
    const mx = cx + r * 0.36 + Math.cos(a) * r * 0.22;
    const my = cy - r * 0.12 + Math.sin(a) * r * 0.3;
    partPoly(ctx, [
      { x: mx - r * 0.12, y: my - r * 0.12 },
      { x: mx + r * 0.16, y: my + r * 0.24 },
      { x: mx + r * 0.18, y: my - r * 0.1 },
    ], i % 2 === 0 ? '#9fb4c2' : hex(s.light), lw * 0.65);
  }

  // 颈间金铜护符铃（金行点缀）
  partEllipse(ctx, cx + r * 0.5, cy + r * 0.2, r * 0.12, r * 0.12,
    { base: 0xd6ac4c, light: 0xf6dfa0, dark: 0x946b22, eye: 0 }, lw * 0.7);

  // 头 + 吻
  partEllipse(ctx, cx + r * 0.82, cy - r * 0.46, r * 0.38, r * 0.37, s, lw);
  partPoly(ctx, tapered(cx + r * 0.98, cy - r * 0.44, cx + r * 1.46, cy - r * 0.28, r * 0.36, r * 0.22), hex(s.base), lw * 0.85);
  fillPts(ctx, tapered(cx + r * 1.0, cy - r * 0.3, cx + r * 1.44, cy - r * 0.22, r * 0.13, r * 0.09), hex(s.light));
  // 鼻头高光 + 上下獠牙
  partEllipse(ctx, cx + r * 1.46, cy - r * 0.3, r * 0.1, r * 0.085, { base: s.dark, light: 0x6c7a84, dark: 0x222b31, eye: 0 }, lw * 0.6);
  for (const fx of [1.18, 1.34]) {
    partPoly(ctx, [
      { x: cx + r * fx, y: cy - r * 0.2 },
      { x: cx + r * (fx + 0.09), y: cy - r * 0.2 },
      { x: cx + r * (fx + 0.035), y: cy - r * 0.04 },
    ], '#f7f3e8', lw * 0.45);
  }
  inkLine(ctx, [{ x: cx + r * 1.02, y: cy - r * 0.31 }, { x: cx + r * 1.42, y: cy - r * 0.25 }], 0.7, lw * 0.7);

  // 三角耳（内耳暗色）
  partPoly(ctx, [
    { x: cx + r * 0.62, y: cy - r * 0.7 },
    { x: cx + r * 0.72, y: cy - r * 1.2 },
    { x: cx + r * 0.95, y: cy - r * 0.68 },
  ], hex(s.dark), lw * 0.85);
  partPoly(ctx, [
    { x: cx + r * 0.88, y: cy - r * 0.68 },
    { x: cx + r * 1.02, y: cy - r * 1.12 },
    { x: cx + r * 1.17, y: cy - r * 0.62 },
  ], hex(s.base), lw * 0.85);
  fillPts(ctx, [
    { x: cx + r * 0.94, y: cy - r * 0.71 },
    { x: cx + r * 1.01, y: cy - r * 0.99 },
    { x: cx + r * 1.08, y: cy - r * 0.67 },
  ], '#2c3842');

  // 凶眉 + 竖瞳红眼
  partEllipse(ctx, cx + r * 0.96, cy - r * 0.51, r * 0.1, r * 0.13, { base: s.eye, light: 0xff7a66, dark: 0x9c1f18, eye: 0 }, lw * 0.6);
  fillEllipse(ctx, cx + r * 0.97, cy - r * 0.51, r * 0.035, r * 0.09, '#140808');
  inkLine(ctx, [{ x: cx + r * 0.84, y: cy - r * 0.64 }, { x: cx + r * 1.06, y: cy - r * 0.58 }], 0.95, lw * 1.3);
}

// ==================== 石蟒：石绿鳞甲 + 石角金瞳 ====================

function drawSnake(
  ctx: CanvasRenderingContext2D, cx: number, cy: number, phase: number, r: number,
): void {
  const s = SKIN.snake;
  const lw = Math.max(0.8, r * 0.07);
  const wave = phase * TAU;

  const x0 = cx - r * 1.5;
  const x1 = cx + r * 0.98;
  const N = 19;
  const spine: { x: number; y: number; w: number }[] = [];
  for (let i = 0; i < N; i++) {
    const t = i / (N - 1);
    spine.push({
      x: x0 + (x1 - x0) * t,
      y: cy + r * 0.16
        + Math.sin(t * Math.PI * 2.1 - wave * 0.9) * r * 0.26 * Math.sin(t * Math.PI * 0.9)
        - t * t * r * 0.5,
      w: r * (0.095 + 0.2 * t),
    });
  }

  // 连续蛇身：先画外墨线带，再叠渐变躯体带，保证细尾部也有利落的墨线轮廓
  const outer = bandPolygon(spine.map(p => ({ ...p, w: p.w + r * 0.04 })));
  fillPts(ctx, outer, hex(s.dark));
  const bodyBand = bandPolygon(spine.map(p => ({ ...p, w: p.w + r * 0.04 })));
  partPoly(ctx, bodyBand, verticalShade(ctx, bodyBand, s), lw);
  const lit = bandPolygon(spine.map(p => ({ x: p.x, y: p.y + p.w * 0.35, w: p.w * 0.34 })));
  fillPts(ctx, lit, rgba(0x9bc98a, 0.85));

  // 交错菱鳞 + 金色脊线点
  for (let i = 3; i < N - 3; i += 2) {
    const p = spine[i];
    const q = spine[i + 1];
    const ang = Math.atan2(q.y - p.y, q.x - p.x);
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(ang);
    for (const oy of [-0.42, 0.12]) {
      const sc = oy < 0 ? 1 : -1;
      pathOf(ctx, [
        { x: -r * 0.11, y: p.w * oy },
        { x: 0, y: p.w * (oy - 0.28 * sc) },
        { x: r * 0.11, y: p.w * oy },
        { x: 0, y: p.w * (oy + 0.28 * sc) },
      ]);
      ctx.fillStyle = i % 4 === 3 ? '#2b5c37' : '#366e42';
      ctx.fill();
    }
    ctx.restore();
    if (i % 4 === 3) fillEllipse(ctx, p.x, p.y - p.w * 0.62, r * 0.04, r * 0.035, '#e6c66a');
  }

  // 头顶一对小石角（点题「石蟒」，强化土行妖兽感）
  for (const ox of [-0.06, 0.08]) {
    partPoly(ctx, [
      { x: cx + r * (1.0 + ox), y: cy - r * 0.48 },
      { x: cx + r * (0.88 + ox), y: cy - r * 0.78 },
      { x: cx + r * (1.12 + ox), y: cy - r * 0.52 },
    ], '#cbbfa6', lw * 0.6);
  }

  // 楔形头
  const head = spine[N - 1];
  const hx = head.x + r * 0.1;
  const hy = head.y;
  const headPts = [
    { x: hx - r * 0.2, y: hy - r * 0.3 },
    { x: hx + r * 0.36, y: hy - r * 0.25 },
    { x: hx + r * 0.56, y: hy + r * 0.01 },
    { x: hx + r * 0.34, y: hy + r * 0.25 },
    { x: hx - r * 0.2, y: hy + r * 0.3 },
  ];
  partPoly(ctx, headPts, verticalShade(ctx, headPts, s), lw);
  // 眉棱与眼（金底竖瞳）
  inkLine(ctx, [{ x: hx - r * 0.04, y: hy - r * 0.2 }, { x: hx + r * 0.28, y: hy - r * 0.12 }], 0.85, lw);
  partEllipse(ctx, hx + r * 0.12, hy - r * 0.06, r * 0.095, r * 0.095,
    { base: s.eye, light: 0xffe88c, dark: 0xa87c16, eye: 0 }, lw * 0.6);
  fillEllipse(ctx, hx + r * 0.125, hy - r * 0.06, r * 0.03, r * 0.085, '#141006');

  // 分叉信子
  const tx = hx + r * 0.56;
  const flick = Math.sin(wave) * r * 0.05;
  ctx.save();
  ctx.strokeStyle = '#d6352b';
  ctx.lineWidth = Math.max(1.2, r * 0.08);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(tx, hy);
  ctx.lineTo(tx + r * 0.2, hy + flick);
  ctx.moveTo(tx + r * 0.2, hy + flick);
  ctx.lineTo(tx + r * 0.38, hy - r * 0.11 + flick);
  ctx.moveTo(tx + r * 0.2, hy + flick);
  ctx.lineTo(tx + r * 0.38, hy + r * 0.11 + flick);
  ctx.stroke();
  ctx.restore();
}

// ==================== 妖蝠：绛紫膜翼 + 骨节双勾 + 金妖印 ====================

function drawBat(
  ctx: CanvasRenderingContext2D, cx: number, cy: number, phase: number, r: number,
): void {
  const s = SKIN.bat;
  const lw = Math.max(0.8, r * 0.08);
  const flap = Math.sin(phase * TAU);
  const span = r * 2.4;
  const tipY = -r * 0.9 - flap * r * 0.55;
  const shoulderX = r * 0.28;
  const shoulderY = -r * 0.1;

  for (const dir of [1, -1]) {
    const sx = cx + dir * shoulderX;
    const sy = cy + shoulderY;
    const tx = cx + dir * span;
    const ty = cy + tipY;

    const membrane = [
      { x: sx, y: sy },
      { x: cx + dir * span * 0.52, y: cy + (tipY - shoulderY) * 0.5 - r * 0.02 },
      { x: tx, y: ty },
      { x: cx + dir * span * 0.84, y: cy + r * 0.34 - flap * r * 0.24 },
      { x: cx + dir * span * 0.6, y: cy + r * 0.62 },
      { x: cx + dir * span * 0.42, y: cy + r * 0.3 - flap * r * 0.1 },
      { x: cx + dir * span * 0.22, y: cy + r * 0.5 },
      { x: cx + dir * shoulderX * 0.6, y: cy + r * 0.4 },
    ];
    partPoly(ctx, membrane, verticalShade(ctx, membrane, s, -r * 0.2), lw);

    // 膜面暗金脉络细纹
    goldStroke(ctx, [
      { x: sx + dir * r * 0.2, y: sy + r * 0.16 },
      { x: cx + dir * span * 0.72, y: cy + r * 0.26 - flap * r * 0.14 },
    ], Math.max(0.6, r * 0.04));

    // 翼骨：先粗墨线打底，再盖浅紫白骨色
    const bones: Array<[number, number]> = [
      [cx + dir * span, ty],
      [cx + dir * span * 0.62, cy + r * 0.52],
      [cx + dir * span * 0.34, cy + r * 0.28 - flap * r * 0.1],
    ];
    for (const [bx, byy] of bones) {
      inkLine(ctx, [{ x: sx, y: sy }, { x: bx, y: byy }], 0.85, Math.max(1.8, r * 0.19));
    }
    ctx.save();
    ctx.strokeStyle = '#d9aed4'; ctx.lineWidth = Math.max(1, r * 0.1); ctx.lineCap = 'round';
    for (const [bx, byy] of bones) {
      ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(bx, byy); ctx.stroke();
    }
    ctx.restore();

    fillEllipse(ctx, cx + dir * span * 0.52, cy + (tipY - shoulderY) * 0.5 - r * 0.02,
      Math.max(1.3, r * 0.11), Math.max(1.3, r * 0.11), '#e4c2df');
  }

  // 尾膜与身体
  partPoly(ctx, tapered(cx, cy + r * 0.6, cx, cy + r * 1.14, r * 0.52, r * 0.14), hex(s.dark), lw * 0.8);
  partEllipse(ctx, cx, cy + r * 0.14, r * 0.41, r * 0.56, s, lw);
  fillEllipse(ctx, cx, cy + r * 0.22, r * 0.21, r * 0.32, '#b87eb0');

  // 头 + 尖耳
  partEllipse(ctx, cx, cy - r * 0.56, r * 0.44, r * 0.44, s, lw);
  for (const dir of [-1, 1]) {
    partPoly(ctx, [
      { x: cx + dir * r * 0.4, y: cy - r * 0.7 },
      { x: cx + dir * r * 0.34, y: cy - r * 1.18 },
      { x: cx + dir * r * 0.1, y: cy - r * 0.78 },
    ], hex(s.dark), lw * 0.85);
  }
  // 额间金妖纹（菱形朱砂金印）
  partPoly(ctx, [
    { x: cx, y: cy - r * 0.96 },
    { x: cx + r * 0.08, y: cy - r * 0.84 },
    { x: cx, y: cy - r * 0.72 },
    { x: cx - r * 0.08, y: cy - r * 0.84 },
  ], '#e8c15a', lw * 0.45);

  for (const dir of [-1, 1]) {
    partEllipse(ctx, cx + dir * r * 0.16, cy - r * 0.58, r * 0.105, r * 0.105,
      { base: s.eye, light: 0xfff29a, dark: 0xb8921c, eye: 0 }, lw * 0.5);
    fillEllipse(ctx, cx + dir * r * 0.16, cy - r * 0.58, r * 0.04, r * 0.06, '#140e06');
  }
  for (const dir of [-1, 1]) {
    partPoly(ctx, [
      { x: cx + dir * r * 0.02, y: cy - r * 0.4 },
      { x: cx + dir * r * 0.08, y: cy - r * 0.4 },
      { x: cx + dir * r * 0.05, y: cy - r * 0.25 },
    ], '#f7f3e8', lw * 0.4);
  }
}

// ==================== 玄水蟹：石青厚甲 + 铜金壳棱 ====================

function drawCrab(
  ctx: CanvasRenderingContext2D, cx: number, cy: number, phase: number, r: number,
): void {
  const s = SKIN.crab;
  const lw = Math.max(0.85, r * 0.068);
  const scuttle = Math.sin(phase * TAU);

  // 步足（三段关节，带墨线与关节点）
  for (const dir of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      const lift = scuttle * r * 0.05 * (i % 2 === 0 ? 1 : -1);
      const rootX = cx + dir * r * 0.96;
      const rootY = cy + r * 0.06 + i * r * 0.14;
      const kneeX = cx + dir * (r * 1.38 + i * r * 0.1);
      const kneeY = rootY - r * 0.12 + lift;
      const tipX = cx + dir * (r * 1.62 + i * r * 0.14);
      const tipY = kneeY + r * 0.36;
      partPoly(ctx, tapered(rootX, rootY, kneeX, kneeY, r * 0.26, r * 0.19), hex(s.dark), lw * 0.8);
      partPoly(ctx, tapered(kneeX, kneeY, tipX, tipY, r * 0.19, r * 0.08), hex(s.dark), lw * 0.75);
      fillEllipse(ctx, kneeX, kneeY, r * 0.08, r * 0.08, hex(s.light));
    }
  }

  // 步足之间的小金铜关节环与甲壳底层
  fillEllipse(ctx, cx, cy + r * 0.08, r * 1.1, r * 0.64, hex(s.dark));
  partEllipse(ctx, cx, cy, r * 1.03, r * 0.57, s, lw * 1.1);

  // 铜金壳缘棱线（承托肉盾厚重感）
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(cx, cy - r * 0.02, r * 0.94, r * 0.5, 0, Math.PI * 1.05, Math.PI * 1.95);
  ctx.strokeStyle = '#e3c068'; ctx.lineWidth = Math.max(1.1, r * 0.09); ctx.lineCap = 'round';
  ctx.stroke();
  ctx.restore();

  // 壳缘三棘（中央金铜棘，两侧石青棘）
  for (let i = -1; i <= 1; i++) {
    const bx = cx + i * r * 0.5;
    partPoly(ctx, [
      { x: bx - r * 0.13, y: cy - r * 0.5 },
      { x: bx + r * 0.13, y: cy - r * 0.5 },
      { x: bx, y: cy - r * 0.82 },
    ], i === 0 ? '#d6ac4c' : hex(s.dark), lw * 0.75);
  }
  // 壳面水波金纹两道
  ctx.save();
  ctx.strokeStyle = 'rgba(214,240,250,0.85)'; ctx.lineWidth = Math.max(0.8, r * 0.055); ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.ellipse(cx - r * 0.08, cy - r * 0.08, r * 0.72, r * 0.34, 0, Math.PI * 1.15, Math.PI * 1.85);
  ctx.stroke();
  ctx.restore();

  // 双钳（铜金关节环 + 圆鼓钳掌）
  for (const dir of [-1, 1]) {
    const sway = scuttle * r * 0.05 * dir;
    partPoly(ctx, tapered(cx + dir * r * 0.78, cy - r * 0.16, cx + dir * r * 1.1, cy - r * 0.5 + sway, r * 0.35, r * 0.27), hex(s.dark), lw * 0.85);

    const palmX = cx + dir * r * 1.32;
    const palmY = cy - r * 0.74 + sway;
    partEllipse(ctx, palmX, palmY, r * 0.31, r * 0.29, s, lw);
    // 钳掌金纹弧
    inkArc(ctx, palmX, palmY + r * 0.02, r * 0.21, r * 0.17, Math.PI * 1.1, Math.PI * 1.8, 0.8, Math.max(1, r * 0.07));
    partPoly(ctx, tapered(
      palmX + dir * r * 0.1, palmY - r * 0.12,
      palmX + dir * r * 0.33, palmY - r * 0.47,
      r * 0.23, r * 0.1,
    ), '#c4e8f4', lw * 0.8);
    partPoly(ctx, tapered(
      palmX - dir * r * 0.1, palmY - r * 0.14,
      palmX + dir * r * 0.02, palmY - r * 0.45,
      r * 0.21, r * 0.09,
    ), '#c4e8f4', lw * 0.8);
  }

  // 眼柄金环黑瞳
  for (const dir of [-1, 1]) {
    inkLine(ctx, [{ x: cx + dir * r * 0.28, y: cy - r * 0.52 }, { x: cx + dir * r * 0.27, y: cy - r * 0.88 }], 0.9, Math.max(2.2, r * 0.14));
    inkLine(ctx, [{ x: cx + dir * r * 0.28, y: cy - r * 0.52 }, { x: cx + dir * r * 0.27, y: cy - r * 0.88 }], 0.4, Math.max(1, r * 0.07));
    partEllipse(ctx, cx + dir * r * 0.3, cy - r * 0.9, r * 0.125, r * 0.125,
      { base: s.eye, light: 0xfff4a8, dark: 0xb89622, eye: 0 }, lw * 0.7);
    fillEllipse(ctx, cx + dir * r * 0.3, cy - r * 0.9, r * 0.06, r * 0.06, '#10131a');
  }
}

// ==================== 雷羽枭：铜金叠羽 + 双心面盘 ====================

function drawOwl(
  ctx: CanvasRenderingContext2D, cx: number, cy: number, phase: number, r: number,
): void {
  const s = SKIN.owl;
  const lw = Math.max(0.8, r * 0.075);
  const beat = Math.sin(phase * TAU);

  // 尾羽 3 片带墨线与羽轴金线
  for (let i = -1; i <= 1; i++) {
    const tipX = cx - r * (0.88 + Math.abs(i) * 0.12);
    const tipY = cy + r * (0.86 + i * 0.16);
    partPoly(ctx, tapered(cx - r * 0.3, cy + r * 0.48, tipX, tipY, r * 0.28, r * 0.11), hex(s.dark), lw * 0.85);
    inkLine(ctx, [{ x: cx - r * 0.4, y: cy + r * 0.52 }, { x: tipX + r * 0.05, y: tipY - r * 0.05 }], 0.7, lw * 0.55);
  }

  // 双翼：外羽 + 3 片叠瓦飞羽
  for (const dir of [-1, 1]) {
    const spread = r * (0.1 + 0.06 * beat) * dir;
    partPoly(ctx, [
      { x: cx + dir * r * 0.34, y: cy - r * 0.34 },
      { x: cx + dir * (r * 0.84 + spread), y: cy + r * 0.1 },
      { x: cx + dir * r * 0.68, y: cy + r * 0.8 },
      { x: cx + dir * r * 0.26, y: cy + r * 0.5 },
    ], hex(s.dark), lw);
    for (let k = 0; k < 3; k++) {
      partPoly(ctx, tapered(
        cx + dir * (r * 0.36 + k * r * 0.08), cy - r * (0.18 - k * 0.12),
        cx + dir * (r * (0.74 - k * 0.08) + spread), cy + r * (0.56 - k * 0.06),
        r * 0.2, r * 0.09,
      ), k === 0 ? hex(s.light) : hex(s.base), lw * 0.65);
    }
  }

  // 躯干 + 胸前羽鳞
  partEllipse(ctx, cx, cy + r * 0.12, r * 0.53, r * 0.67, s, lw);
  fillEllipse(ctx, cx, cy + r * 0.28, r * 0.33, r * 0.42, '#f3da92');
  for (let row = 0; row < 2; row++) {
    for (let k = -1; k <= 1; k++) {
      inkArc(ctx, cx + k * r * 0.14, cy + r * (0.18 + row * 0.15), r * 0.07, r * 0.055, Math.PI * 0.1, Math.PI * 0.9, 0.45, lw * 0.55);
    }
  }

  // 头 + 双心面盘 + 角羽
  for (const dir of [-1, 1]) {
    partPoly(ctx, [
      { x: cx + dir * r * 0.58, y: cy - r * 1.14 },
      { x: cx + dir * r * 0.34, y: cy - r * 1.76 },
      { x: cx + dir * r * 0.14, y: cy - r * 1.2 },
    ], hex(s.dark), lw * 0.9);
  }
  partEllipse(ctx, cx, cy - r * 0.78, r * 0.78, r * 0.78, s, lw);
  for (const dir of [-1, 1]) {
    partEllipse(ctx, cx + dir * r * 0.22, cy - r * 0.76, r * 0.34, r * 0.41,
      { base: 0xf3e2b3, light: 0xfdf3d2, dark: 0xd6bd7e, eye: 0 }, lw * 0.65);
  }

  // 大金瞳
  for (const dir of [-1, 1]) {
    partEllipse(ctx, cx + dir * r * 0.28, cy - r * 0.8, r * 0.21, r * 0.21,
      { base: s.eye, light: 0xfff3a8, dark: 0xb88618, eye: 0 }, lw * 0.8);
    fillEllipse(ctx, cx + dir * r * 0.28, cy - r * 0.8, r * 0.1, r * 0.11, '#1a1206');
    fillEllipse(ctx, cx + dir * r * 0.32, cy - r * 0.85, r * 0.045, r * 0.045, '#fffbe8');
  }
  // 钩喙
  partPoly(ctx, [
    { x: cx - r * 0.1, y: cy - r * 0.62 },
    { x: cx + r * 0.1, y: cy - r * 0.62 },
    { x: cx, y: cy - r * 0.38 },
  ], '#d48b26', lw * 0.7);

  // 双爪
  for (const dir of [-1, 1]) {
    partPoly(ctx, [
      { x: cx + dir * r * 0.28, y: cy + r * 0.76 },
      { x: cx + dir * r * 0.12, y: cy + r * 0.78 },
      { x: cx + dir * r * 0.18, y: cy + r * 0.98 },
    ], '#d48b26', lw * 0.65);
  }
}

// ==================== 泥沼蟾：苔绿金蟾纹 + 横瞳鼓眼 ====================

function drawToad(
  ctx: CanvasRenderingContext2D, cx: number, cy: number, phase: number, r: number,
): void {
  const s = SKIN.toad;
  const lw = Math.max(0.8, r * 0.072);
  const puff = Math.sin(phase * TAU) * 0.5;

  // 后腿与蹼足
  for (const dir of [-1, 1]) {
    partPoly(ctx, [
      { x: cx + dir * r * 0.5, y: cy + r * 0.14 },
      { x: cx + dir * r * 1.04, y: cy + r * 0.3 },
      { x: cx + dir * r * 0.96, y: cy + r * 0.82 },
      { x: cx + dir * r * 0.4, y: cy + r * 0.72 },
    ], hex(s.dark), lw);
    partPoly(ctx, tapered(
      cx + dir * r * 0.88, cy + r * 0.7,
      cx + dir * r * 1.18, cy + r * 0.94,
      r * 0.26, r * 0.36,
    ), hex(s.light), lw * 0.8);
  }

  // 身体
  partEllipse(ctx, cx, cy + r * 0.16 + puff * 0.3, r * 0.94, r * 0.6, s, lw);
  fillEllipse(ctx, cx + r * 0.08, cy + r * 0.5 + puff * 0.3, r * 0.62, r * 0.26, '#cdd590');

  // 金蟾背纹（铜金线小涡纹 + 五枚金顶疣）
  const warts: [number, number][] = [
    [-0.62, -0.2], [-0.28, -0.42], [0.1, -0.46], [0.46, -0.34], [0.72, -0.06],
  ];
  for (const [wx, wy] of warts) {
    fillEllipse(ctx, cx + r * wx, cy + r * wy + puff * 0.3, r * 0.13, r * 0.13, hex(s.dark));
    fillEllipse(ctx, cx + r * wx, cy + r * wy + puff * 0.3, r * 0.065, r * 0.065, '#e3c068');
  }
  goldStroke(ctx, [
    { x: cx - r * 0.12, y: cy - r * 0.06 + puff * 0.3 },
    { x: cx - r * 0.02, y: cy - r * 0.16 + puff * 0.3 },
    { x: cx + r * 0.14, y: cy - r * 0.1 + puff * 0.3 },
    { x: cx + r * 0.24, y: cy - r * 0.2 + puff * 0.3 },
  ], Math.max(0.9, r * 0.055));

  // 口裂与鼓腮鸣囊
  inkLine(ctx, [
    { x: cx - r * 0.42, y: cy + r * 0.04 },
    { x: cx + r * 0.16, y: cy + r * 0.1 },
    { x: cx + r * 0.64, y: cy },
  ], 0.9, Math.max(1.2, r * 0.095));
  partEllipse(ctx, cx + r * 0.26, cy + r * 0.26 + puff * 0.6, r * 0.27, r * 0.18,
    { base: 0xc7d184, light: 0xe2e8b0, dark: 0x8d9a4b, eye: 0 }, lw * 0.6);

  // 鼓眼（金虹膜横瞳）
  for (const dir of [-1, 1]) {
    partEllipse(ctx, cx + dir * r * 0.44, cy - r * 0.6, r * 0.33, r * 0.33, s, lw);
    partEllipse(ctx, cx + dir * r * 0.45, cy - r * 0.62, r * 0.2, r * 0.2,
      { base: s.eye, light: 0xfff099, dark: 0xb28a18, eye: 0 }, lw * 0.7);
    fillEllipse(ctx, cx + dir * r * 0.46, cy - r * 0.62, r * 0.13, r * 0.065, '#12100a');
    fillEllipse(ctx, cx + dir * r * 0.5, cy - r * 0.69, r * 0.04, r * 0.04, '#fffbe8');
  }

  rim(ctx, cx, cy + r * 0.16 + puff * 0.3, r * 0.88, r * 0.54, 'rgba(240,246,200,0.55)', 0.9);
}

// ==================== 妖兽统领 ====================

/**
 * 妖兽统领「镇煞玄魔」：与明王法相同源的青铜金泥线 + 矿物朱砂赤铜体系。
 * 保留玩家熟悉的识别特征（暗黑球体 + 旋转尖刺 + 金色魔瞳 + 朱砂煞气），只升级质感与细节：
 *  - 长短交错的八面铜刃魔棘随 phase 全周旋转（每帧长短互换形成轮转搏动，首尾无缝）；
 *  - 鎏金铆钉甲箍 + 玄紫墨铁魔珠体 + 青铜兽面纹 / 五岳怒眉 / 丹凤竖瞳 / 白玉獠牙 / 朱砂额印。
 * 最外尖刺半径仍为 r + 11.5（与原 r + 11 几乎一致），不碰头顶血条，碰撞半径完全不变。
 */
function drawBoss(
  ctx: CanvasRenderingContext2D, cx: number, cy: number, phase: number, r: number,
): void {
  const lw = Math.max(1.4, r * 0.062);
  const goldArc = (ccx: number, ccy: number, rad: number, a0: number, a1: number, width: number) => {
    const pts: Pt[] = [];
    for (let k = 0; k <= 16; k++) {
      const a = a0 + ((a1 - a0) * k) / 16;
      pts.push({ x: ccx + Math.cos(a) * rad, y: ccy + Math.sin(a) * rad });
    }
    goldStroke(ctx, pts, width);
  };

  // ---- 外圈朱砂煞气与淡金法环（alpha < 0.8，墨线二值化自动排除，不会脏边）----
  const glow = ctx.createRadialGradient(cx, cy, r * 0.7, cx, cy, r * 1.55);
  glow.addColorStop(0, 'rgba(158,40,34,0.30)');
  glow.addColorStop(0.65, 'rgba(128,32,30,0.14)');
  glow.addColorStop(1, 'rgba(128,32,30,0)');
  fillEllipse(ctx, cx, cy, r * 1.55, r * 1.55, glow);
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r * 1.2, 0, TAU);
  ctx.strokeStyle = 'rgba(216,168,80,0.42)';
  ctx.lineWidth = Math.max(1, r * 0.035);
  ctx.stroke();
  ctx.restore();
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU - phase * TAU; // 外圈金珠反向慢转，与魔棘呼应
    fillEllipse(ctx, cx + Math.cos(a) * r * 1.2, cy + Math.sin(a) * r * 1.2, r * 0.045, r * 0.045, 'rgba(232,192,96,0.6)');
  }

  // ---- 八面铜刃魔棘（4 长 + 4 短交错，旋转相位按整周期推进）----
  for (let i = 0; i < 8; i++) {
    const longSpike = i % 2 === 0;
    const a = (i / 8) * TAU + phase * TAU;
    const ux = Math.cos(a), uy = Math.sin(a);
    const vx = -uy, vy = ux;
    const d0 = r * 0.88;
    const tipD = longSpike ? r + 11.5 : r + 7.2;
    const w0 = longSpike ? r * 0.2 : r * 0.16;
    const bx = cx + ux * d0, by = cy + uy * d0;
    const tx = cx + ux * tipD, ty = cy + uy * tipD;
    const l: Pt = { x: bx + vx * w0, y: by + vy * w0 };
    const rr: Pt = { x: bx - vx * w0, y: by - vy * w0 };
    const b0: Pt = { x: bx, y: by };

    // 先整体赤铜刃面勾墨线，再叠右半暗铁棱面
    partPoly(ctx, [l, { x: tx, y: ty }, rr], (() => {
      const g = ctx.createLinearGradient(l.x, l.y, rr.x, rr.y);
      g.addColorStop(0, '#d45238');
      g.addColorStop(0.55, '#a83228');
      g.addColorStop(1, '#7d2022');
      return g;
    })(), lw * 0.8);
    fillPts(ctx, [{ x: b0.x, y: b0.y }, { x: tx, y: ty }, rr], '#3a1f26');
    // 中央金泥棱线 + 刺尖铜高光点
    goldStroke(ctx, [b0, { x: cx + ux * (tipD - (tipD - d0) * 0.08), y: cy + uy * (tipD - (tipD - d0) * 0.08) }], Math.max(0.9, r * 0.038));
    fillEllipse(ctx, tx - ux * r * 0.06, ty - uy * r * 0.06, r * 0.035, r * 0.035, '#f4b08a');
  }

  // ---- 鎏金铆钉甲箍 + 玄紫墨铁魔珠本体 ----
  partEllipse(ctx, cx, cy, r, r, { base: 0x4a3528, light: 0x9c7644, dark: 0x241714, eye: 0xffd54f }, lw);
  // 甲箍内圈细金线
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.87, 0, TAU);
  ctx.strokeStyle = '#e8c46a';
  ctx.lineWidth = Math.max(0.8, r * 0.026);
  ctx.stroke();
  ctx.restore();

  const bodySkin: Skin = { base: 0x2f263b, light: 0x584a6c, dark: 0x15101c, eye: 0xffd54f };
  partEllipse(ctx, cx, cy, r * 0.84, r * 0.84, bodySkin, lw * 0.8);
  rim(ctx, cx, cy, r * 0.78, r * 0.78, 'rgba(222,206,240,0.42)', Math.max(1, r * 0.035));

  // 甲箍 12 颗铜金铆钉（内嵌墨心）
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * TAU + TAU / 24;
    const rx = cx + Math.cos(a) * r * 0.935;
    const ry = cy + Math.sin(a) * r * 0.935;
    fillEllipse(ctx, rx, ry, r * 0.045, r * 0.045, '#e9c566');
    inkContourEllipse(ctx, rx, ry, r * 0.045, r * 0.045, lw * 0.4);
  }

  // ---- 兽面胸甲云雷金纹（三道弧，下移至胸腹避免读作笑脸）----
  for (let i = 0; i < 3; i++) {
    const rad = r * (0.26 + i * 0.13);
    goldArc(cx, cy + r * 0.26, rad, 0.26 * Math.PI, 0.74 * Math.PI, Math.max(0.9, r * 0.032));
  }

  // ---- 额头朱砂火焰魔印（金边菱 + 金芯）----
  const fy = cy - r * 0.53;
  partPoly(ctx, [
    { x: cx, y: fy - r * 0.13 },
    { x: cx + r * 0.075, y: fy },
    { x: cx, y: fy + r * 0.13 },
    { x: cx - r * 0.075, y: fy },
  ], '#c8372d', lw * 0.7);
  goldStroke(ctx, [
    { x: cx, y: fy - r * 0.11 },
    { x: cx + r * 0.06, y: fy },
    { x: cx, y: fy + r * 0.11 },
    { x: cx - r * 0.06, y: fy },
    { x: cx, y: fy - r * 0.11 },
  ], Math.max(0.7, r * 0.02));
  fillEllipse(ctx, cx, fy, r * 0.028, r * 0.035, '#f8dc7e');

  // ---- 五岳怒眉（倒八字鎏金眉骨，内低外高）----
  for (const dir of [-1, 1]) {
    const bpts = [
      { x: cx + dir * r * 0.08, y: cy - r * 0.3 },
      { x: cx + dir * r * 0.52, y: cy - r * 0.39 },
      { x: cx + dir * r * 0.55, y: cy - r * 0.28 },
      { x: cx + dir * r * 0.12, y: cy - r * 0.22 },
    ];
    partPoly(ctx, bpts, '#e2b851', lw * 0.65);
    goldStroke(ctx, [bpts[0], bpts[1]], Math.max(0.7, r * 0.02));
  }

  // ---- 丹凤魔瞳（朱砂眼晕 + 杏形金瞳 + 竖瞳 + 高光）----
  for (const dir of [-1, 1]) {
    const ex = cx + dir * r * 0.27;
    const ey = cy - r * 0.13;
    fillEllipse(ctx, ex, ey, r * 0.19, r * 0.15, 'rgba(204,54,44,0.45)');

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(cx + dir * r * 0.13, cy - r * 0.11);
    ctx.quadraticCurveTo(ex, cy - r * 0.3, cx + dir * r * 0.44, cy - r * 0.15);
    ctx.quadraticCurveTo(ex, cy - r * 0.01, cx + dir * r * 0.13, cy - r * 0.11);
    ctx.closePath();
    const eg = ctx.createRadialGradient(ex, ey - r * 0.03, r * 0.01, ex, ey, r * 0.16);
    eg.addColorStop(0, '#fff4b8');
    eg.addColorStop(0.6, '#f2bd35');
    eg.addColorStop(1, '#b37516');
    ctx.fillStyle = eg;
    ctx.fill();
    ctx.strokeStyle = ink(0.92);
    ctx.lineWidth = lw * 0.8;
    ctx.stroke();
    ctx.restore();

    fillEllipse(ctx, ex, ey - r * 0.005, r * 0.03, r * 0.082, '#130b06');
    fillEllipse(ctx, ex - dir * r * 0.03, ey - r * 0.04, r * 0.022, r * 0.022, '#fffbe8');
  }

  // ---- 鼻梁金准 + 白玉獠牙 ----
  goldStroke(ctx, [
    { x: cx - r * 0.075, y: cy + r * 0.02 },
    { x: cx, y: cy + r * 0.075 },
    { x: cx + r * 0.075, y: cy + r * 0.02 },
  ], Math.max(0.9, r * 0.032));
  // 朱砂阔口（平直凶唇，不上弯成笑）+ 两颗白玉獠牙自上咬下
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(cx - r * 0.23, cy + r * 0.1);
  ctx.quadraticCurveTo(cx, cy + r * 0.155, cx + r * 0.23, cy + r * 0.1);
  ctx.quadraticCurveTo(cx, cy + r * 0.215, cx - r * 0.23, cy + r * 0.1);
  ctx.closePath();
  ctx.fillStyle = '#7e1f22';
  ctx.fill();
  ctx.strokeStyle = ink(0.92);
  ctx.lineWidth = lw * 0.75;
  ctx.stroke();
  ctx.restore();
  for (const dir of [-1, 1]) {
    const tx = cx + dir * r * 0.145;
    partPoly(ctx, [
      { x: tx - r * 0.05, y: cy + r * 0.105 },
      { x: tx + r * 0.05, y: cy + r * 0.105 },
      { x: tx, y: cy + r * 0.235 },
    ], '#f6eed8', lw * 0.6);
  }
}
