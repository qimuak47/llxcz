/**
 * 妖兽美术（Canvas2D，烘焙用）
 *
 * 与 `PlayerArt` / `EnvoyArt` 同一套语言：纸本水墨 + 单一墨线勾边 + 明度阶梯。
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
export function enemyArtSize(radius: number): number {
  return Math.ceil((radius * 1.5 + 22) * 2);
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
  // ===== v1.2.41 墨影剪影 =====
  // 妖兽统一压成「宣纸上的浓墨块」：躯体只保留低明度墨色（略带各自色相），
  // 在米色纸面上先靠轮廓立住；红眼 / 白绒尾 / 冰蓝高光等现有细节作为点睛色。
  // 各品种之间仍按色相与明度错开（暖炭 / 冷蓝 / 墨绿 / 暗紫 / 墨青 / 赭墨 / 苔墨）。
  rabbit: { base: 0x403730, light: 0x66584d, dark: 0x211b17, eye: 0xff4a3d },
  wolf: { base: 0x2c3b48, light: 0x4e6579, dark: 0x131c24, eye: 0x8fd6ff },
  snake: { base: 0x27493a, light: 0x43755b, dark: 0x10231a, eye: 0xffd54f },
  bat: { base: 0x402b56, light: 0x684882, dark: 0x1c1129, eye: 0xffd54f },
  crab: { base: 0x264b59, light: 0x417588, dark: 0x10242d, eye: 0xfff176 },
  owl: { base: 0x513c1f, light: 0x7a5d2e, dark: 0x26190a, eye: 0xff6a3d },
  toad: { base: 0x374321, light: 0x576a37, dark: 0x1a220f, eye: 0xd8e85a },
  boss: { base: 0x1d1524, light: 0x3b2d47, dark: 0x08050a, eye: 0xffd54f },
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
  // 五行标识：脚下元素色地面光环（先画，压在本体之下）。
  //
  // 不用「绕体描边」是因为各妖兽的轮廓伸出量差异很大（兔耳 ~21px、蛇信 ~24px），
  // 圆环会切进头部或被身体遮掉大半；地面光环位置固定、不会被本体遮挡，
  // 翻转时也天然稳定。
  if (element !== 'none') {
    const elColor = ELEMENT_COLORS[element];
    const gw = radius * 1.05;
    const gh = radius * 0.4;
    const gy = cy + radius * 0.72;
    fillEllipse(ctx, cx, gy, gw, gh, rgba(elColor, 0.2));
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(cx, gy, gw, gh, 0, 0, TAU);
    ctx.strokeStyle = rgba(elColor, 0.72);
    ctx.lineWidth = 1.3;
    ctx.stroke();
    ctx.restore();
  }

  switch (kind) {
    case 'rabbit': drawRabbit(ctx, cx, cy, phase, radius); break;
    case 'snake': drawSnake(ctx, cx, cy, phase, radius); break;
    case 'wolf': drawWolf(ctx, cx, cy, phase, radius); break;
    case 'bat': drawBat(ctx, cx, cy, phase, radius); break;
    case 'crab': drawCrab(ctx, cx, cy, phase, radius); break;
    case 'owl': drawOwl(ctx, cx, cy, phase, radius); break;
    case 'toad': drawToad(ctx, cx, cy, phase, radius); break;
    case 'boss': drawBoss(ctx, cx, cy, phase, radius); break;
  }

  // 五行徽记：**已移除**。
  //
  // 旧版在右上角固定画一个半径 6px 的实心球 —— 在 r=9~13 的小妖兽身上，
  // 它和头部一样大，正好盖住最容易辨认的部位，四种妖兽因此都成了
  // 「一团颜色 + 一颗大球」。而它要传达的属性信息，脚下那圈元素色光环
  // 已经全程可见（且不会被本体遮挡、翻转时也稳定），徽记纯属重复。
  //
  // 少一个标记、多一个可辨认的剪影，对「0.3 秒判断该躲谁」更有利。
}

// ==================== 妖兔：矮胖 + 长直耳 ====================

function drawRabbit(
  ctx: CanvasRenderingContext2D, cx: number, cy: number, phase: number, r: number,
): void {
  const s = SKIN.rabbit;
  const breathe = Math.sin(phase * TAU) * 0.5;

  // 后腿团（先画，被身体压住一半，形成前后关系）
  fillEllipse(ctx, cx - r * 0.46, cy + r * 0.42, r * 0.61, r * 0.55, hex(s.dark));

  // 躯干：矮胖，宽 > 高；一次径向渐变顶出圆团的体积
  shadeEllipse(ctx, cx + r * 0.04, cy + r * 0.16 + breathe * 0.4, r * 0.78, r * 0.68, s);
  // 腹部受光（右下）—— 比渐变更亮一档，读作"毛的绒感"
  fillEllipse(ctx, cx + r * 0.3, cy + r * 0.5 + breathe * 0.4, r * 0.47, r * 0.37, hex(s.light));
  // 背脊暗部（左上）
  fillEllipse(ctx, cx - r * 0.52, cy - r * 0.24 + breathe * 0.4, r * 0.35, r * 0.31, rgba(s.dark, 0.85));
  // 背脊三笔短毛：只在上缘，缩到 1/2 会化成质感而不是噪点
  inkLine(ctx, [
    { x: cx - r * 0.62, y: cy - r * 0.42 + breathe * 0.4 },
    { x: cx - r * 0.4, y: cy - r * 0.52 + breathe * 0.4 },
  ], 0.22, Math.max(0.8, r * 0.06));

  // 耳朵（长直，耳高 ≈ 体高 1.0）：后耳略短且暗，前耳长且亮
  fillPts(ctx, tapered(cx + r * 0.46, cy - r * 0.62, cx + r * 0.2, cy - r * 1.92, r * 0.38, r * 0.24), hex(s.dark));
  fillEllipse(ctx, cx + r * 0.2, cy - r * 1.92, r * 0.12, r * 0.12, hex(s.dark));
  const earPts = tapered(cx + r * 0.78, cy - r * 0.66, cx + r * 0.74, cy - r * 2.02, r * 0.4, r * 0.24);
  fillPts(ctx, earPts, verticalShade(ctx, earPts, s));
  // 耳尖收圆：锥形四边形是平口，补一颗同宽的小圆才像耳廓而不是"纸片"
  fillEllipse(ctx, cx + r * 0.74, cy - r * 2.02, r * 0.12, r * 0.12, hex(s.light));
  // 耳内粉色（窄一圈，同样不透明）
  fillPts(ctx, tapered(cx + r * 0.78, cy - r * 0.78, cx + r * 0.75, cy - r * 1.84, r * 0.18, r * 0.1), '#f2b8a8');
  // 耳根一道墨：把耳朵与身体分开，否则白耳朵会"长"进白身体里
  inkLine(ctx, [
    { x: cx + r * 0.44, y: cy - r * 0.6 },
    { x: cx + r * 0.72, y: cy - r * 0.72 },
  ], 0.28, Math.max(0.9, r * 0.055));

  // 头（偏前上）
  shadeEllipse(ctx, cx + r * 0.66, cy - r * 0.22, r * 0.58, r * 0.58, s);
  // 口鼻亮部
  fillEllipse(ctx, cx + r * 0.98, cy + r * 0.02, r * 0.31, r * 0.25, hex(s.light));

  // 前爪
  fillEllipse(ctx, cx + r * 0.4, cy + r * 0.78, r * 0.31, r * 0.18, hex(s.light));
  fillEllipse(ctx, cx - r * 0.1, cy + r * 0.82, r * 0.28, r * 0.16, hex(s.light));

  // 绒球尾（三颗球，比单个圆更像毛）
  fillEllipse(ctx, cx - r * 0.8, cy + r * 0.16, r * 0.3, r * 0.3, '#fffdf8');
  fillEllipse(ctx, cx - r * 0.94, cy + r * 0.42, r * 0.22, r * 0.22, '#f6f2e8');
  fillEllipse(ctx, cx - r * 0.66, cy + r * 0.46, r * 0.19, r * 0.19, '#fffdf8');

  // 鼻 / 眼（红眼是唯一的暖色高饱和点，远距即靠它认出妖兔）
  fillEllipse(ctx, cx + r * 1.16, cy - r * 0.02, r * 0.11, r * 0.11, '#e08a96');
  fillEllipse(ctx, cx + r * 0.74, cy - r * 0.34, r * 0.17, r * 0.17, hex(s.eye));
  fillEllipse(ctx, cx + r * 0.79, cy - r * 0.38, r * 0.06, r * 0.06, '#ffe0dd');
  // 腮边一撇墨：让圆头有个"朝向"，不再是无脸的球
  inkArc(ctx, cx + r * 0.98, cy + r * 0.02, r * 0.24, r * 0.2, Math.PI * 0.15, Math.PI * 0.85, 0.22, Math.max(0.8, r * 0.05));

  rim(ctx, cx + r * 0.04, cy + r * 0.16 + breathe * 0.4, r * 0.74, r * 0.64, 'rgba(255,253,247,0.55)');
}

// ==================== 灵狼：瘦长 + 背脊锯齿 ====================

function drawWolf(
  ctx: CanvasRenderingContext2D, cx: number, cy: number, phase: number, r: number,
): void {
  const s = SKIN.wolf;
  const gait = Math.sin(phase * TAU);

  // 尾（后上方扬起；幅度比身体大，是奔跑感的主要来源）
  const tailPts = tapered(
    cx - r * 0.9, cy - r * 0.18,
    cx - r * 1.5, cy - r * 0.62 + gait * r * 0.16,
    r * 0.36, r * 0.14,
  );
  fillPts(ctx, tailPts, verticalShade(ctx, tailPts, s, r * 0.4));

  // 四肢：大腿粗、胫细、爪小。**分开画在躯干下方**才对 ——
  // 塞进身体椭圆里只会露出一排短线，剪影读不出"四足"。
  const legs: [number, number][] = [
    [-r * 0.66, -1], [-r * 0.34, 1], [r * 0.24, -1], [r * 0.5, 1],
  ];
  for (const [lx, dir] of legs) {
    const lift = gait * r * 0.06 * dir;
    // 大腿
    fillPts(ctx, tapered(
      cx + lx, cy + r * 0.1,
      cx + lx + r * 0.06 * dir, cy + r * 0.44 + lift,
      r * 0.3, r * 0.19,
    ), hex(s.dark));
    // 胫
    fillPts(ctx, tapered(
      cx + lx + r * 0.06 * dir, cy + r * 0.42 + lift,
      cx + lx + r * 0.1 * dir, cy + r * 0.7 + lift,
      r * 0.19, r * 0.14,
    ), hex(s.base));
    // 爪：一小块压暗的掌 + 三根爪尖，落地感全在这里
    fillEllipse(ctx, cx + lx + r * 0.11 * dir, cy + r * 0.72 + lift, r * 0.13, r * 0.06, hex(s.dark));
  }

  // 躯干：长 > 高（瘦长，与妖兔的矮胖互为反相）
  shadeEllipse(ctx, cx - r * 0.1, cy - r * 0.08, r * 0.82, r * 0.36, s);
  // 背脊受光
  fillEllipse(ctx, cx - r * 0.1, cy - r * 0.25, r * 0.64, r * 0.11, rgba(s.light, 0.9));
  // 腹部压暗
  fillEllipse(ctx, cx - r * 0.14, cy + r * 0.13, r * 0.56, r * 0.1, rgba(s.dark, 0.75));

  // 肩隆 + 颈毛（狼的"驼峰"：背线在前段抬高，是狼与犬科近亲的共同特征）
  shadeEllipse(ctx, cx + r * 0.4, cy - r * 0.16, r * 0.34, r * 0.33, s);
  fillPts(ctx, [
    { x: cx + r * 0.24, y: cy - r * 0.4 },
    { x: cx + r * 0.5, y: cy - r * 0.6 },
    { x: cx + r * 0.66, y: cy - r * 0.3 },
  ], rgba(s.dark, 0.9));

  // 背毛三笔：沿脊线向后的短线，缩小时化成"毛的走向"
  inkLine(ctx, [
    { x: cx - r * 0.5, y: cy - r * 0.28 }, { x: cx - r * 0.3, y: cy - r * 0.22 },
  ], 0.2, Math.max(0.8, r * 0.05));
  inkLine(ctx, [
    { x: cx - r * 0.2, y: cy - r * 0.28 }, { x: cx, y: cy - r * 0.22 },
  ], 0.2, Math.max(0.8, r * 0.05));

  // 头：偏大（犬科头部占比大），压在肩隆前上方
  shadeEllipse(ctx, cx + r * 0.82, cy - r * 0.48, r * 0.38, r * 0.37, s);

  // 吻：横向锥形 + 下颌亮条。
  // 嘴线要**低于头部圆心**，否则会读成"头上的角"。
  const muzzle = tapered(cx + r * 0.98, cy - r * 0.44, cx + r * 1.46, cy - r * 0.28, r * 0.36, r * 0.22);
  fillPts(ctx, muzzle, hex(s.base));
  fillPts(ctx, tapered(cx + r * 1.0, cy - r * 0.3, cx + r * 1.44, cy - r * 0.22, r * 0.14, r * 0.1), hex(s.light));
  // 鼻头
  fillEllipse(ctx, cx + r * 1.46, cy - r * 0.3, r * 0.1, r * 0.085, hex(s.dark));
  // 獠牙（向下，露在吻部下缘）
  fillPts(ctx, [
    { x: cx + r * 1.2, y: cy - r * 0.2 },
    { x: cx + r * 1.31, y: cy - r * 0.2 },
    { x: cx + r * 1.24, y: cy - r * 0.04 },
  ], '#f3f0e6');
  // 吻部上缘一笔墨：把嘴和头分开，否则吻尖会糊进脸里
  inkLine(ctx, [
    { x: cx + r * 0.98, y: cy - r * 0.46 }, { x: cx + r * 1.42, y: cy - r * 0.36 },
  ], 0.25, Math.max(0.8, r * 0.05));

  // 三角耳（两枚，尖朝上后；耳尖是「狼」与「狐/犬」共同的剪影线索）
  fillPts(ctx, [
    { x: cx + r * 0.62, y: cy - r * 0.72 },
    { x: cx + r * 0.72, y: cy - r * 1.2 },
    { x: cx + r * 0.94, y: cy - r * 0.7 },
  ], hex(s.dark));
  fillPts(ctx, [
    { x: cx + r * 0.88, y: cy - r * 0.7 },
    { x: cx + r * 1.02, y: cy - r * 1.12 },
    { x: cx + r * 1.16, y: cy - r * 0.62 },
  ], hex(s.base));

  // 眼（红，竖条瞳）
  fillEllipse(ctx, cx + r * 0.96, cy - r * 0.52, r * 0.09, r * 0.14, hex(s.eye));
  fillEllipse(ctx, cx + r * 0.97, cy - r * 0.52, r * 0.035, r * 0.1, '#160a0a');
  // 眉骨一笔淡墨：三角眼窝
  inkLine(ctx, [
    { x: cx + r * 0.84, y: cy - r * 0.62 }, { x: cx + r * 1.04, y: cy - r * 0.58 },
  ], 0.22, Math.max(0.7, r * 0.045));

  // 吐息线（两段短横，暗示「冷气」）
  ctx.fillStyle = 'rgba(228,236,242,0.7)';
  ctx.fillRect(cx + r * 1.52, cy - r * 0.34, r * 0.26, Math.max(1, r * 0.055));
  ctx.fillRect(cx + r * 1.54, cy - r * 0.18, r * 0.18, Math.max(1, r * 0.055));

  rim(ctx, cx - r * 0.1, cy - r * 0.08, r * 0.78, r * 0.32, 'rgba(180,206,224,0.5)');
}

// ==================== 石蟒：低伏 S 形 + 鳞纹 + 分叉信子 ====================

function drawSnake(
  ctx: CanvasRenderingContext2D, cx: number, cy: number, phase: number, r: number,
): void {
  const s = SKIN.snake;
  const wave = phase * TAU;

  // 躯干中心线：一个完整正弦周期 = 一个 S。
  // 关键比例（旧版就错在这里）：**体长 2.5r、体厚仅 0.23r**。
  // 旧版把 3 个 8×6 的椭圆并排，厚度接近体长的一半，远看只能读成
  // 「几个气泡连成一排」；细长 + 起伏才是蛇的剪影。
  const x0 = cx - r * 1.5;
  const x1 = cx + r * 0.98;
  const N = 17;
  const spine: { x: number; y: number; w: number }[] = [];
  for (let i = 0; i < N; i++) {
    const t = i / (N - 1);
    spine.push({
      x: x0 + (x1 - x0) * t,
      // 前段起伏成 S，末端抬头（-t² 项），蛇头因此高过身体
      y: cy + r * 0.16
        + Math.sin(t * Math.PI * 2.1 - wave * 0.9) * r * 0.26 * Math.sin(t * Math.PI * 0.9)
        - t * t * r * 0.5,
      w: r * (0.095 + 0.2 * t),
    });
  }

  // 躯体：一条连续带（单个多边形 → 不会出现分段接缝）
  const outline = bandPolygon(spine.map(p => ({ ...p, w: p.w + r * 0.045 })));
  fillPts(ctx, outline, verticalShade(ctx, outline, s));
  // 背脊受光：沿中心线上侧压一条更细更亮的带
  const lit = bandPolygon(spine.map(p => ({ x: p.x, y: p.y - p.w * 0.36, w: p.w * 0.3 })));
  fillPts(ctx, lit, rgba(s.light, 0.85));

  // 背部鳞纹：垂直躯干的短横条，节律均匀才读作「一节一节」
  for (let i = 0; i < 4; i++) {
    const idx = 5 + i * 3;
    const p = spine[Math.min(idx, N - 3)];
    const q = spine[Math.min(idx + 1, N - 2)];
    const dx = q.x - p.x;
    const dy = q.y - p.y;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;
    fillPts(ctx, tapered(
      p.x - nx * p.w * 0.85, p.y - ny * p.w * 0.85,
      p.x + nx * p.w * 0.85, p.y + ny * p.w * 0.85,
      Math.max(1.3, r * 0.12), Math.max(1.3, r * 0.12),
    ), rgba(s.dark, 0.85));
  }

  // 头：楔形（后宽前窄），明显大于躯干断面
  const head = spine[N - 1];
  const hx = head.x + r * 0.1;
  const hy = head.y;
  const headPts = [
    { x: hx - r * 0.18, y: hy - r * 0.3 },
    { x: hx + r * 0.36, y: hy - r * 0.24 },
    { x: hx + r * 0.55, y: hy + r * 0.02 },
    { x: hx + r * 0.34, y: hy + r * 0.24 },
    { x: hx - r * 0.18, y: hy + r * 0.3 },
  ];
  fillPts(ctx, headPts, verticalShade(ctx, headPts, s));
  fillEllipse(ctx, hx + r * 0.02, hy - r * 0.11, r * 0.2, r * 0.07, rgba(s.light, 0.8));

  // 眼（黄底 + 竖瞳）
  fillEllipse(ctx, hx + r * 0.12, hy - r * 0.06, r * 0.09, r * 0.09, hex(s.eye));
  ctx.fillStyle = '#120c06';
  ctx.fillRect(hx + r * 0.11, hy - r * 0.12, Math.max(1, r * 0.035), r * 0.12);

  // 分叉信子（蛇类独有，且是唯一的高饱和红）
  const tx = hx + r * 0.55;
  const flick = Math.sin(wave) * r * 0.05;
  ctx.save();
  ctx.strokeStyle = '#d32f2f';
  ctx.lineWidth = Math.max(1, r * 0.07);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(tx, hy);
  ctx.lineTo(tx + r * 0.2, hy + flick);
  ctx.moveTo(tx + r * 0.2, hy + flick);
  ctx.lineTo(tx + r * 0.36, hy - r * 0.11 + flick);
  ctx.moveTo(tx + r * 0.2, hy + flick);
  ctx.lineTo(tx + r * 0.36, hy + r * 0.11 + flick);
  ctx.stroke();
  ctx.restore();
}

// ==================== 妖蝠：宽翼 + 翼膜骨架 ====================

function drawBat(
  ctx: CanvasRenderingContext2D, cx: number, cy: number, phase: number, r: number,
): void {
  const s = SKIN.bat;
  const flap = Math.sin(phase * TAU);

  // ---- 翼膜：三段扇形（外缘三处凹口，读作「膜」而不是「三角板」）----
  // 翼展 = 2 × 2.4r ≈ 体高的 2.6 倍，远距也能一眼认出「张开的翅膀」。
  const span = r * 2.4;
  const tipY = -r * 0.9 - flap * r * 0.55;
  const shoulderX = r * 0.28;
  const shoulderY = -r * 0.1;

  for (const dir of [1, -1]) {
    const sx = cx + dir * shoulderX;
    const sy = cy + shoulderY;
    const tx = cx + dir * span;
    const ty = cy + tipY;

    // 膜面：一次竖向渐变（翼尖暗 → 近肩亮），比平涂更能读作"一层膜"
    const membrane = [
      { x: sx, y: sy },
      // 腕折：翼展开后前缘不是直线，腕点略低于"肩—尖"连线
      { x: cx + dir * span * 0.52, y: cy + (tipY - shoulderY) * 0.5 - r * 0.02 },
      { x: tx, y: ty },
      // 后缘三道扇形凹口：凹得深一点，才读作膜而不是三角板
      { x: cx + dir * span * 0.84, y: cy + r * 0.34 - flap * r * 0.24 },
      { x: cx + dir * span * 0.6, y: cy + r * 0.62 },
      { x: cx + dir * span * 0.42, y: cy + r * 0.3 - flap * r * 0.1 },
      { x: cx + dir * span * 0.22, y: cy + r * 0.5 },
      { x: cx + dir * shoulderX * 0.6, y: cy + r * 0.4 },
    ];
    fillPts(ctx, membrane, verticalShade(ctx, membrane, s, -r * 0.2));

    // 膜亮部（内圈留一条，形成「膜中间薄、边缘厚」的错觉）
    fillPts(ctx, [
      { x: sx, y: sy + r * 0.1 },
      { x: cx + dir * span * 0.9, y: ty + r * 0.34 },
      { x: cx + dir * span * 0.76, y: cy + r * 0.2 - flap * r * 0.16 },
      { x: cx + dir * span * 0.54, y: cy + r * 0.46 },
      { x: cx + dir * span * 0.3, y: cy + r * 0.3 },
    ], rgba(s.base, 0.75));

    // 骨架：肩 → 翼尖，肩 → 两处凹口；圆头细线才像骨，不像折线
    ctx.save();
    ctx.strokeStyle = rgba(s.light, 0.95);
    ctx.lineWidth = Math.max(1.4, r * 0.17);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(tx, ty);
    ctx.moveTo(sx, sy);
    ctx.lineTo(cx + dir * span * 0.62, cy + r * 0.52);
    ctx.moveTo(sx, sy);
    ctx.lineTo(cx + dir * span * 0.34, cy + r * 0.28 - flap * r * 0.1);
    ctx.stroke();
    ctx.restore();

    // 腕关节：一颗小骨节，把"肩—尖"这根长骨断开，避免一根直棍
    fillEllipse(ctx, cx + dir * span * 0.52, cy + (tipY - shoulderY) * 0.5 - r * 0.02,
      Math.max(1.2, r * 0.09), Math.max(1.2, r * 0.09), rgba(s.light, 0.95));

    // 膜面的两笔细肋：远看是膜的褶皱，近看是骨
    inkLine(ctx, [
      { x: sx + dir * span * 0.16, y: sy + r * 0.06 },
      { x: cx + dir * span * 0.7, y: ty + r * 0.5 },
    ], 0.2, Math.max(0.7, r * 0.045));

    // 爪钩（翼尖上一枚小弯钩）
    ctx.save();
    ctx.strokeStyle = hex(s.base);
    ctx.lineWidth = Math.max(1, r * 0.1);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(tx, ty);
    ctx.lineTo(tx + dir * r * 0.1, ty + r * 0.16);
    ctx.stroke();
    ctx.restore();
  }

  // ---- 身体 ----
  shadeEllipse(ctx, cx, cy + r * 0.14, r * 0.41, r * 0.56, s);
  fillEllipse(ctx, cx, cy + r * 0.1, r * 0.2, r * 0.33, rgba(s.light, 0.75));
  // 尾膜
  fillPts(ctx, tapered(cx, cy + r * 0.6, cx, cy + r * 1.12, r * 0.5, r * 0.12), hex(s.dark));

  // 头 + 尖耳
  shadeEllipse(ctx, cx, cy - r * 0.56, r * 0.44, r * 0.44, s);
  fillPts(ctx, [
    { x: cx - r * 0.4, y: cy - r * 0.7 },
    { x: cx - r * 0.34, y: cy - r * 1.16 },
    { x: cx - r * 0.1, y: cy - r * 0.78 },
  ], hex(s.dark));
  fillPts(ctx, [
    { x: cx + r * 0.4, y: cy - r * 0.7 },
    { x: cx + r * 0.34, y: cy - r * 1.16 },
    { x: cx + r * 0.1, y: cy - r * 0.78 },
  ], hex(s.dark));

  // 眼（黄绿，两只靠近，读作「尖脸」）
  fillEllipse(ctx, cx - r * 0.16, cy - r * 0.6, r * 0.1, r * 0.1, hex(s.eye));
  fillEllipse(ctx, cx + r * 0.16, cy - r * 0.6, r * 0.1, r * 0.1, hex(s.eye));
  fillEllipse(ctx, cx - r * 0.16, cy - r * 0.6, r * 0.04, r * 0.055, '#141008');
  fillEllipse(ctx, cx + r * 0.16, cy - r * 0.6, r * 0.04, r * 0.055, '#141008');
  // 尖牙两口：一张"脸"就靠这两点白
  fillPts(ctx, [
    { x: cx - r * 0.07, y: cy - r * 0.4 },
    { x: cx - r * 0.01, y: cy - r * 0.4 },
    { x: cx - r * 0.04, y: cy - r * 0.26 },
  ], '#f5f1e6');
  fillPts(ctx, [
    { x: cx + r * 0.03, y: cy - r * 0.4 },
    { x: cx + r * 0.09, y: cy - r * 0.4 },
    { x: cx + r * 0.06, y: cy - r * 0.26 },
  ], '#f5f1e6');

  rim(ctx, cx, cy + r * 0.14, r * 0.37, r * 0.51, 'rgba(226,196,236,0.5)');
}

// ==================== 玄水蟹：宽甲壳 + 双钳 + 侧步足 ====================

/**
 * 玄水蟹：横宽剪影（宽 ≈ 体高 2 倍）+ 高举的双钳。
 *
 * 它是全套里唯一的「方形/横向」轮廓，和妖兔的竖长耳、灵狼的横向瘦长、
 * 石蟒的 S 形都不一样：远看是一个扁平的壳 + 两根钳子。
 * 也是唯一的甲壳型肉盾（防御 9），造型要读得出"打不动"。
 */
function drawCrab(
  ctx: CanvasRenderingContext2D, cx: number, cy: number, phase: number, r: number,
): void {
  const s = SKIN.crab;
  const scuttle = Math.sin(phase * TAU);

  // ---- 步足：每侧 3 条，先画（被壳体压住根部）----
  // 关节式：先向外上方抬，再折向下，才像蟹而不是"发丝"。
  for (const dir of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      const lift = scuttle * r * 0.05 * (i % 2 === 0 ? 1 : -1);
      // 根点必须落在壳体边缘之外（±1.0r 起），否则整条腿都被壳压住、看不见
      const rootX = cx + dir * r * 1.0;
      const rootY = cy + r * 0.06 + i * r * 0.14;
      const kneeX = cx + dir * (r * 1.38 + i * r * 0.1);
      const kneeY = rootY - r * 0.12 + lift;
      const tipX = cx + dir * (r * 1.6 + i * r * 0.14);
      const tipY = kneeY + r * 0.36;
      fillPts(ctx, tapered(rootX, rootY, kneeX, kneeY, r * 0.24, r * 0.18), hex(s.dark));
      fillPts(ctx, tapered(kneeX, kneeY, tipX, tipY, r * 0.18, r * 0.09), hex(s.dark));
    }
  }

  // ---- 甲壳：横宽椭圆 + 上缘受光 ----
  // 壳宽 2.1r、高 1.15r，与所有其它妖兽的"竖直/均衡"体型反相。
  fillEllipse(ctx, cx, cy + r * 0.08, r * 1.09, r * 0.63, hex(s.dark));
  shadeEllipse(ctx, cx, cy, r * 1.03, r * 0.56, s);
  // 壳面高光：一条横向的长亮带，读作"硬壳反光"
  fillEllipse(ctx, cx - r * 0.06, cy - r * 0.3, r * 0.71, r * 0.2, rgba(s.light, 0.9));
  // 壳纹：两道淡弧，让甲壳不是一块纯色
  inkArc(ctx, cx, cy - r * 0.06, r * 0.86, r * 0.42, Math.PI * 1.08, Math.PI * 1.92, 0.22, Math.max(0.8, r * 0.05));
  inkArc(ctx, cx, cy + r * 0.06, r * 0.62, r * 0.3, Math.PI * 1.12, Math.PI * 1.88, 0.16, Math.max(0.7, r * 0.045));
  // 壳缘三枚小齿（像不像锯齿不重要，重要的是壳边不平滑）
  for (let i = -1; i <= 1; i++) {
    const bx = cx + i * r * 0.52;
    fillPts(ctx, [
      { x: bx - r * 0.12, y: cy - r * 0.52 },
      { x: bx + r * 0.12, y: cy - r * 0.52 },
      { x: bx, y: cy - r * 0.78 },
    ], hex(s.dark));
  }

  // ---- 双钳：上臂 → 圆掌 → 两指（蟹钳的"肉"全在掌上，指只是收口）----
  for (const dir of [-1, 1]) {
    const sway = scuttle * r * 0.05 * dir;
    const shoulderX = cx + dir * r * 0.78;
    const shoulderY = cy - r * 0.16;
    const elbowX = cx + dir * r * 1.1;
    const elbowY = cy - r * 0.5 + sway;
    // 上臂：根粗尖细
    fillPts(ctx, tapered(shoulderX, shoulderY, elbowX, elbowY, r * 0.34, r * 0.26), hex(s.dark));

    // 掌：一次径向渐变的圆鼓块（旧版这里是两个薄三角，远看像两根触须）
    const palmX = cx + dir * r * 1.32;
    const palmY = cy - r * 0.74 + sway;
    shadeEllipse(ctx, palmX, palmY, r * 0.3, r * 0.28, s);
    fillEllipse(ctx, palmX - dir * r * 0.07, palmY - r * 0.08, r * 0.13, r * 0.09, rgba(s.light, 0.55));

    // 两指：外指长、内指短，中间一道缺口 —— 钳的识别点
    fillPts(ctx, tapered(
      palmX + dir * r * 0.1, palmY - r * 0.12,
      palmX + dir * r * 0.32, palmY - r * 0.46,
      r * 0.22, r * 0.1,
    ), hex(s.light));
    fillPts(ctx, tapered(
      palmX - dir * r * 0.1, palmY - r * 0.14,
      palmX + dir * r * 0.02, palmY - r * 0.44,
      r * 0.2, r * 0.09,
    ), hex(s.light));
    // 指尖压暗一点，钳口才"咬"得住
    fillEllipse(ctx, palmX + dir * r * 0.32, palmY - r * 0.46, r * 0.05, r * 0.05, hex(s.dark));
    fillEllipse(ctx, palmX + dir * r * 0.02, palmY - r * 0.44, r * 0.045, r * 0.045, hex(s.dark));
    // 指缝墨线
    inkLine(ctx, [
      { x: palmX + dir * r * 0.04, y: palmY - r * 0.2 },
      { x: palmX + dir * r * 0.02, y: palmY - r * 0.34 },
    ], 0.32, Math.max(0.8, r * 0.05));
  }

  // ---- 眼柄：两根短柱 + 黑珠，从壳前缘顶出来 ----
  ctx.fillStyle = hex(s.dark);
  ctx.fillRect(cx - r * 0.3, cy - r * 0.86, Math.max(1.6, r * 0.09), r * 0.34);
  ctx.fillRect(cx + r * 0.3, cy - r * 0.86, Math.max(1.6, r * 0.09), r * 0.34);
  fillEllipse(ctx, cx - r * 0.26, cy - r * 0.9, r * 0.12, r * 0.12, hex(s.eye));
  fillEllipse(ctx, cx + r * 0.34, cy - r * 0.9, r * 0.12, r * 0.12, hex(s.eye));
  fillEllipse(ctx, cx - r * 0.26, cy - r * 0.9, r * 0.055, r * 0.055, '#10131a');
  fillEllipse(ctx, cx + r * 0.34, cy - r * 0.9, r * 0.055, r * 0.055, '#10131a');

  rim(ctx, cx, cy, r * 0.98, r * 0.5, 'rgba(214,238,248,0.55)');
}

// ==================== 雷羽枭：圆头 + 角羽 + 收拢的双翼 ====================

/**
 * 雷羽枭：偏「竖直圆润」的鸟形 —— 大头、角羽、收拢的翼。
 *
 * 与妖蝠的区分点是关键：妖蝠是**横向张开**的膜翼（宽 4.8r），枭是**竖直收拢**的羽翼，
 * 再加头顶两枚角羽（蝠没有），即使在同屏也一眼能分出"哪个会飞着放冷箭"。
 */
function drawOwl(
  ctx: CanvasRenderingContext2D, cx: number, cy: number, phase: number, r: number,
): void {
  const s = SKIN.owl;
  const beat = Math.sin(phase * TAU);

  // ---- 尾羽：扇形三片，向后下方 ----
  for (let i = -1; i <= 1; i++) {
    fillPts(ctx, tapered(
      cx - r * 0.3, cy + r * 0.5,
      cx - r * (0.86 + Math.abs(i) * 0.12), cy + r * (0.86 + i * 0.16),
      r * 0.26, r * 0.1,
    ), hex(s.dark));
  }

  // ---- 双翼：收拢在体侧，随拍翼微微张合 ----
  for (const dir of [-1, 1]) {
    const spread = r * (0.1 + 0.06 * beat) * dir;
    fillPts(ctx, [
      { x: cx + dir * r * 0.34, y: cy - r * 0.34 },
      { x: cx + dir * (r * 0.82 + spread), y: cy + r * 0.1 },
      { x: cx + dir * r * 0.66, y: cy + r * 0.78 },
      { x: cx + dir * r * 0.26, y: cy + r * 0.5 },
    ], hex(s.dark));
    // 羽层：两段更亮的窄条，读作"羽毛的分层"
    fillPts(ctx, tapered(
      cx + dir * r * 0.42, cy - r * 0.14,
      cx + dir * (r * 0.74 + spread), cy + r * 0.5,
      r * 0.2, r * 0.1,
    ), hex(s.base));
    fillPts(ctx, tapered(
      cx + dir * r * 0.36, cy - r * 0.06,
      cx + dir * (r * 0.6 + spread), cy + r * 0.3,
      r * 0.08, r * 0.04,
    ), hex(s.light));
    // 三道羽纹：只在翼面内侧，是"羽毛"而不是"披风"的关键
    for (let k = 0; k < 3; k++) {
      inkArc(
        ctx,
        cx + dir * (r * 0.42 + k * r * 0.04), cy + r * (0.18 + k * 0.16),
        r * 0.2, r * 0.1, Math.PI * 0.1, Math.PI * 0.9,
        0.2, Math.max(0.7, r * 0.04),
      );
    }
  }

  // ---- 躯干：竖椭圆（鸟的重心在下）----
  shadeEllipse(ctx, cx, cy + r * 0.12, r * 0.53, r * 0.67, s);
  fillEllipse(ctx, cx + r * 0.1, cy + r * 0.3, r * 0.3, r * 0.43, rgba(s.light, 0.75));

  // ---- 头：与躯干连成一体的大圆（枭的辨识点：头几乎和身体一样大）----
  shadeEllipse(ctx, cx, cy - r * 0.78, r * 0.78, r * 0.78, s);
  // 面盘：枭特有的浅色圆盘
  fillEllipse(ctx, cx, cy - r * 0.74, r * 0.53, r * 0.45, rgba(s.light, 0.92));
  // 面盘外圈一道淡墨：把脸从头上"切"出来
  inkArc(ctx, cx, cy - r * 0.74, r * 0.53, r * 0.45, 0, TAU, 0.16, Math.max(0.7, r * 0.045));

  // ---- 角羽：两枚朝上的小三角（蝠没有，狼的耳朵更靠后）----
  fillPts(ctx, [
    { x: cx - r * 0.56, y: cy - r * 1.16 },
    { x: cx - r * 0.34, y: cy - r * 1.74 },
    { x: cx - r * 0.14, y: cy - r * 1.2 },
  ], hex(s.dark));
  fillPts(ctx, [
    { x: cx + r * 0.56, y: cy - r * 1.16 },
    { x: cx + r * 0.34, y: cy - r * 1.74 },
    { x: cx + r * 0.14, y: cy - r * 1.2 },
  ], hex(s.dark));

  // ---- 眼：两枚大金环 + 竖瞳（枭眼占比大，是第二个识别点）----
  for (const dir of [-1, 1]) {
    fillEllipse(ctx, cx + dir * r * 0.28, cy - r * 0.8, r * 0.22, r * 0.22, hex(s.eye));
    fillEllipse(ctx, cx + dir * r * 0.28, cy - r * 0.8, r * 0.1, r * 0.1, '#1a1206');
    fillEllipse(ctx, cx + dir * r * 0.33, cy - r * 0.86, r * 0.05, r * 0.05, '#fff6d8');
  }
  // 喙：向下的短三角
  fillPts(ctx, [
    { x: cx - r * 0.1, y: cy - r * 0.62 },
    { x: cx + r * 0.1, y: cy - r * 0.62 },
    { x: cx, y: cy - r * 0.4 },
  ], '#d98d2b');

  // ---- 爪：底部两枚 ----
  fillPts(ctx, [
    { x: cx - r * 0.3, y: cy + r * 0.78 },
    { x: cx - r * 0.12, y: cy + r * 0.78 },
    { x: cx - r * 0.22, y: cy + r * 0.98 },
  ], '#d98d2b');
  fillPts(ctx, [
    { x: cx + r * 0.12, y: cy + r * 0.78 },
    { x: cx + r * 0.3, y: cy + r * 0.78 },
    { x: cx + r * 0.22, y: cy + r * 0.98 },
  ], '#d98d2b');

  rim(ctx, cx, cy - r * 0.78, r * 0.74, r * 0.74, 'rgba(255,244,206,0.55)');
}

// ==================== 泥沼蟾：蹲坐宽体 + 鼓眼 + 背疣 ====================

/**
 * 泥沼蟾：**蹲坐的宽三角**。
 *
 * 全身体宽 ≈ 1.9r、高 ≈ 1.2r，重心压得比蟹还低，但外形是"前圆后方的坐姿"：
 * 与蟹的横向壳、兔的圆团都不同；两枚鼓眼顶在轮廓线上，是它最好认的一处凸点。
 */
function drawToad(
  ctx: CanvasRenderingContext2D, cx: number, cy: number, phase: number, r: number,
): void {
  const s = SKIN.toad;
  const puff = Math.sin(phase * TAU) * 0.5;

  // ---- 后腿：折叠在体侧（先画，被身体压住）----
  for (const dir of [-1, 1]) {
    fillPts(ctx, [
      { x: cx + dir * r * 0.5, y: cy + r * 0.16 },
      { x: cx + dir * r * 1.02, y: cy + r * 0.3 },
      { x: cx + dir * r * 0.94, y: cy + r * 0.82 },
      { x: cx + dir * r * 0.4, y: cy + r * 0.72 },
    ], hex(s.dark));
    // 蹼足
    fillPts(ctx, tapered(
      cx + dir * r * 0.9, cy + r * 0.7,
      cx + dir * r * 1.16, cy + r * 0.94,
      r * 0.24, r * 0.34,
    ), hex(s.light));
  }

  // ---- 身体：蹲坐的宽椭圆，底部略平 ----
  fillEllipse(ctx, cx, cy + r * 0.2 + puff * 0.3, r * 0.98, r * 0.65, hex(s.dark));
  shadeEllipse(ctx, cx, cy + r * 0.16 + puff * 0.3, r * 0.92, r * 0.58, s);
  // 腹部亮面（前下方）
  fillEllipse(ctx, cx + r * 0.08, cy + r * 0.52 + puff * 0.3, r * 0.6, r * 0.26, rgba(s.light, 0.88));

  // ---- 背疣：6 枚深色小鼓包，只在背部（上缘）----
  const warts: [number, number][] = [
    [-0.66, -0.2], [-0.3, -0.44], [0.08, -0.5], [0.46, -0.36], [0.72, -0.08], [0.2, -0.14],
  ];
  for (const [wx, wy] of warts) {
    fillEllipse(ctx, cx + r * wx, cy + r * wy + puff * 0.3, r * 0.13, r * 0.13, hex(s.dark));
    // 疣顶一点高光，鼓包才有体积
    fillEllipse(ctx, cx + r * wx - r * 0.03, cy + r * wy - r * 0.04 + puff * 0.3, r * 0.05, r * 0.05, rgba(s.light, 0.6));
  }

  // ---- 头：与身体连成一体（前端略隆起的宽口）----
  shadeEllipse(ctx, cx + r * 0.12, cy - r * 0.16, r * 0.7, r * 0.41, s);

  // ---- 鼓眼：两枚凸出轮廓的半球（剪影上的关键凸点）----
  for (const dir of [-1, 1]) {
    fillEllipse(ctx, cx + dir * r * 0.44, cy - r * 0.6, r * 0.34, r * 0.34, hex(s.dark));
    shadeEllipse(ctx, cx + dir * r * 0.44, cy - r * 0.62, r * 0.28, r * 0.28, s);
    fillEllipse(ctx, cx + dir * r * 0.46, cy - r * 0.64, r * 0.17, r * 0.17, hex(s.eye));
    fillEllipse(ctx, cx + dir * r * 0.47, cy - r * 0.64, r * 0.09, r * 0.15, '#12100a');
    fillEllipse(ctx, cx + dir * r * 0.5, cy - r * 0.7, r * 0.05, r * 0.05, '#fffbe8');
  }

  // ---- 口：一条横向裂缝，跨度大才像蟾 ----
  inkLine(ctx, [
    { x: cx - r * 0.4, y: cy + r * 0.06 },
    { x: cx + r * 0.62, y: cy + r * 0.02 },
  ], 0.6, Math.max(1.2, r * 0.1));
  // 喉部鼓起（鸣囊）
  fillEllipse(ctx, cx + r * 0.24, cy + r * 0.24 + puff * 0.6, r * 0.26, r * 0.17, rgba(s.light, 0.85));
  // 鸣囊下缘一笔淡墨：鼓起来才有边界
  inkArc(ctx, cx + r * 0.24, cy + r * 0.24 + puff * 0.6, r * 0.26, r * 0.17, Math.PI * 0.15, Math.PI * 0.85, 0.18, Math.max(0.7, r * 0.04));

  rim(ctx, cx, cy + r * 0.16 + puff * 0.3, r * 0.88, r * 0.54, 'rgba(232,238,196,0.5)');
}

// ==================== 妖兽统领 ====================

function drawBoss(
  ctx: CanvasRenderingContext2D, cx: number, cy: number, phase: number, r: number,
): void {
  const s = SKIN.boss;

  // 外发光：径向渐变到透明，比平涂圆更"雾"。alpha < 0.8，会被墨线二值化排除（符合预期）
  const glow = ctx.createRadialGradient(cx, cy, r * 0.6, cx, cy, r + 16);
  glow.addColorStop(0, 'rgba(150,36,32,0.34)');
  glow.addColorStop(0.7, 'rgba(124,31,31,0.16)');
  glow.addColorStop(1, 'rgba(124,31,31,0)');
  fillEllipse(ctx, cx, cy, r + 16, r + 16, glow);

  // 尖刺（随相位旋转）：先画，被本体压住根部
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU + phase * TAU;
    const x1 = cx + Math.cos(a) * r * 0.94;
    const y1 = cy + Math.sin(a) * r * 0.94;
    const x2 = cx + Math.cos(a) * (r + 11);
    const y2 = cy + Math.sin(a) * (r + 11);
    const nx = -Math.sin(a);
    const ny = Math.cos(a);
    const tri = [
      { x: x1 + nx * r * 0.13, y: y1 + ny * r * 0.13 },
      { x: x1 - nx * r * 0.13, y: y1 - ny * r * 0.13 },
      { x: x2, y: y2 },
    ];
    fillPts(ctx, tri, '#8c1c1c');
    // 刺尖一点亮：金属感来自"尖上反光"，不是整根提亮
    fillEllipse(ctx, x2, y2, Math.max(1, r * 0.05), Math.max(1, r * 0.05), 'rgba(226,92,74,0.85)');
  }

  // 本体：外环 / 主体 / 内芯受光，三档靠渐变连起来
  fillEllipse(ctx, cx, cy, r, r, hex(s.dark));
  shadeEllipse(ctx, cx, cy - 1, r * 0.92, r * 0.92, s);
  fillEllipse(ctx, cx - r * 0.08, cy - r * 0.12, r * 0.6, r * 0.6, 'rgba(58,48,64,0.9)');

  // 胸甲纹（三道弧）
  for (let i = 0; i < 3; i++) {
    inkArc(ctx, cx, cy + r * 0.2, r * (0.3 + i * 0.16), r * (0.3 + i * 0.16),
      Math.PI * 1.15, Math.PI * 1.85, 0.55, Math.max(1.4, r * 0.07));
  }

  // 眼（金环 + 黑瞳 + 一点高光）
  for (const dir of [-1, 1]) {
    fillEllipse(ctx, cx + dir * r * 0.28, cy - r * 0.16, r * 0.12, r * 0.12, hex(s.eye));
    fillEllipse(ctx, cx + dir * r * 0.28, cy - r * 0.16, r * 0.06, r * 0.06, '#120c06');
    fillEllipse(ctx, cx + dir * r * 0.28 + r * 0.03, cy - r * 0.2, r * 0.025, r * 0.025, '#fff8d8');
  }

  rim(ctx, cx, cy - 1, r * 0.88, r * 0.88, 'rgba(226,180,182,0.4)');

  // 点睛：两道金环弧（随相位缓慢反向旋转）+ 四方金钉，让 Boss 在所有墨色妖兽里
  // 一眼是「带金饰的那只」。弧线留出正面缺口，不盖住眼与胸甲。
  ctx.save();
  ctx.lineCap = 'round';
  for (const dir of [-1, 1]) {
    const rot = phase * TAU * 0.35 * dir;
    ctx.beginPath();
    ctx.arc(cx, cy, r * 1.16, rot + Math.PI * 0.12, rot + Math.PI * 0.42);
    ctx.strokeStyle = 'rgba(226,192,122,0.9)';
    ctx.lineWidth = Math.max(1.5, r * 0.055);
    ctx.stroke();
  }
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TAU + Math.PI / 4 + phase * TAU * 0.18;
    const px = cx + Math.cos(a) * r * 1.16;
    const py = cy + Math.sin(a) * r * 1.16;
    const d = Math.max(1.6, r * 0.075);
    fillPts(ctx, [
      { x: px, y: py - d }, { x: px + d, y: py },
      { x: px, y: py + d }, { x: px - d, y: py },
    ], '#e2c07a');
  }
  ctx.restore();
}
