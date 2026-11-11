/**
 * 五行神使（天劫降临的五位天将）的矢量美术。
 *
 * 改造前是「八边形铠甲 + 肤色圆头 + 头顶一颗五行点 + 每帧重绘」：
 *   1. **边缘糊**：内层铠甲用 `elemColor @0.7` 压在深灰底上，两层半透明叠出来的边
 *      是软的；外面再套一圈 `alpha 0.15` 的大圆和 6 个 `alpha 0.5` 的描边小圆，
 *      纸面上等于给每个神使糊了一圈毛边；
 *   2. **不够精细**：铠甲就是一个正八边形，没有甲片、护心镜、肩甲、战裙，
 *      和弟子是同一档的绘制量，却是天劫 BOSS；
 *   3. **每帧重绘**：`gfx.clear()` + 20 多个图元，同屏 1 个不卡，但形态永远定不下来。
 *
 * 现在按「三层烘焙」重做：
 *   - `drawEnvoyHalo` → 背后法相轮（放射 16 道 + 双环 + 径向渐变），单独一张，`setRotation` 转；
 *   - `drawEnvoyArt`  → 本体（披风 / 胸甲 / 护心镜 / 肩甲 / 战裙 / 面甲 / 五行兵器），
 *                       全部**不透明填充** + 墨线勾边（`addInkOutline` 按 alpha>205 二值化）；
 *   - 血条 → 只在掉血时重画。
 *
 * 五行差异落在三处：**甲色**（银白 / 青绿 / 深蓝 / 赤红 / 土黄）、
 * **兵器剪影**（长剑 / 木杖+符 / 冰矛 / 火焰刀 / 巨盾）、**法相轮色**。
 */
import { ELEMENT_COLORS, Element } from '../systems/ElementSystem';
import {
  GOLD, PAPER, TAU,
  fillPoly, groundAura, hexOf, inkPoly, line, rgba, type Pt,
} from './Art2D';

const INK_RGB = 0x1a1208;

interface ArmorSkin {
  base: number;
  light: number;
  dark: number;
  /** 甲缘 / 甲钉的金色 */
  trim: number;
}

/** 五套甲色：都压在中低明度，纸面上靠墨线与金饰立住 */
const ARMOR: Record<Exclude<Element, 'none'>, ArmorSkin> = {
  // 金：钢青而不是银白 —— 原 0xc4ced6 对纸面只有 1.13:1（和妖兔同一个坑），
  // 压到钢青后是 1.57:1，形主要靠墨线与金饰立住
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

// ==================== 法相轮 ====================

/**
 * 背后的法相轮：16 道放射 + 双环 + 一层径向渐变底。
 *
 * 只画静态形态，旋转交给 `Image.setRotation` —— 这样边缘永远是纹理的硬边，
 * 不会像原来那样每帧用 `strokeCircle` 在 alpha 0.5 上叠出一圈毛边。
 */
export function drawEnvoyHalo(
  ctx: CanvasRenderingContext2D,
  cx: number, cy: number,
  r: number,
  el: Element,
): void {
  const c = ELEMENT_COLORS[el];

  // 底：径向渐变（中心亮、边缘归零），比"一个大 alpha 圆"干净得多
  const grd = ctx.createRadialGradient(cx, cy, r * 0.25, cx, cy, r * 1.95);
  // 中心 0.17 就够：再高整层渐变会盖过放射线，读成"一个蓝色圆饼"而不是法相轮
  grd.addColorStop(0, rgba(c, 0.17));
  grd.addColorStop(0.45, rgba(c, 0.085));
  grd.addColorStop(0.78, rgba(c, 0.03));
  grd.addColorStop(1, rgba(c, 0));
  ctx.fillStyle = grd;
  ctx.beginPath();
  ctx.arc(cx, cy, r * 1.95, 0, TAU);
  ctx.fill();

  // 16 道放射（长短交替）
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * TAU;
    const long = i % 2 === 0;
    const r0 = r * 0.92;
    const r1 = r * (long ? 1.58 : 1.34);
    const w0 = long ? r * 0.055 : r * 0.038;
    const nx = Math.cos(a + Math.PI / 2);
    const ny = Math.sin(a + Math.PI / 2);
    const ax = cx + Math.cos(a) * r0;
    const ay = cy + Math.sin(a) * r0;
    const bx = cx + Math.cos(a) * r1;
    const by = cy + Math.sin(a) * r1;
    fillPoly(ctx, [
      [ax + nx * w0, ay + ny * w0],
      [bx, by],
      [ax - nx * w0, ay - ny * w0],
    ], rgba(c, long ? 0.52 : 0.32));
  }

  // 双环
  ctx.beginPath();
  ctx.arc(cx, cy, r * 1.62, 0, TAU);
  ctx.strokeStyle = rgba(c, 0.42);
  ctx.lineWidth = Math.max(1.4, r * 0.05);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, cy, r * 1.74, 0, TAU);
  ctx.strokeStyle = rgba(GOLD, 0.34);
  ctx.lineWidth = Math.max(1, r * 0.03);
  ctx.stroke();

  // 环上 8 枚金点（法相轮上的刻度）
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU + Math.PI / 16;
    ctx.beginPath();
    ctx.arc(cx + Math.cos(a) * r * 1.68, cy + Math.sin(a) * r * 1.68, Math.max(1.2, r * 0.042), 0, TAU);
    ctx.fillStyle = rgba(GOLD, 0.72);
    ctx.fill();
  }
}

// ==================== 本体 ====================

/**
 * 神使本体：天将造型。比例按「高 ≈ 2.9r、宽 ≈ 1.3r」定，比第一版收窄一档 ——
 * 第一版肩甲顶到 ±0.9r、身高只有 2.5r，五个摆一排像五个铁皮罐头。
 *
 * 画序：披风 → 靴 → 甲裙 → 胸甲 → 甲臂 → 肩甲 → 头面盔 → 兵器 → 握拳。
 * 手臂与握拳必须画在肩甲**之后**，否则手和兵器会浮在身侧、没有"握着"的关系。
 */
export function drawEnvoyArt(
  ctx: CanvasRenderingContext2D,
  cx: number, cy: number,
  r: number,
  el: Element,
): void {
  const skin = ARMOR[el as Exclude<Element, 'none'>];
  const elC = ELEMENT_COLORS[el];
  const lw = Math.max(1.2, r * 0.058);

  groundAura(ctx, cx, cy, r, elC, 1.16, 0.32);

  const hemY = cy + r * 1.16;
  const waistY = cy + r * 0.02;
  const chestTop = cy - r * 0.72;
  const shoulderY = cy - r * 0.58;

  // ---- 披风（比本体窄，只在两侧露一条边，避免和甲裙糊成一块）----
  ctx.beginPath();
  ctx.moveTo(cx - r * 0.52, cy - r * 0.56);
  ctx.quadraticCurveTo(cx - r * 0.78, cy + r * 0.36, cx - r * 0.86, hemY + r * 0.02);
  ctx.quadraticCurveTo(cx, hemY + r * 0.18, cx + r * 0.86, hemY + r * 0.02);
  ctx.quadraticCurveTo(cx + r * 0.78, cy + r * 0.36, cx + r * 0.52, cy - r * 0.56);
  ctx.closePath();
  ctx.fillStyle = hexOf(skin.dark);
  ctx.fill();
  ctx.strokeStyle = rgba(INK_RGB, 0.9);
  ctx.lineWidth = lw;
  ctx.lineJoin = 'round';
  ctx.stroke();
  for (const t of [-0.55, 0.55]) {
    line(ctx, cx + r * t * 0.9, cy - r * 0.36, cx + r * t * 1.4, hemY, rgba(INK_RGB, 0.22), Math.max(0.9, lw * 0.55));
  }

  // ---- 靴 ----
  for (const s of [-1, 1]) {
    const pts: Pt[] = [
      [cx + s * r * 0.06, hemY - r * 0.14],
      [cx + s * r * 0.32, hemY - r * 0.14],
      [cx + s * r * 0.30, hemY + r * 0.06],
      [cx + s * r * 0.08, hemY + r * 0.06],
    ];
    fillPoly(ctx, pts, hexOf(skin.dark));
    inkPoly(ctx, pts, Math.max(0.9, lw * 0.7));
  }

  // ---- 甲裙两片（下缘收尖，比第一版三条横板像甲）----
  for (let i = 0; i < 2; i++) {
    const yTop = waistY + r * (0.10 + i * 0.34);
    const yBot = yTop + r * 0.42;
    const hw = r * (0.34 + i * 0.10);
    const pts: Pt[] = [
      [cx - hw, yTop],
      [cx + hw, yTop],
      [cx + hw * 0.92, yBot - r * 0.10],
      [cx, yBot],
      [cx - hw * 0.92, yBot - r * 0.10],
    ];
    fillPoly(ctx, pts, hexOf(i === 0 ? skin.base : skin.dark));
    inkPoly(ctx, pts, lw * 0.8);
    line(ctx, cx - hw * 0.45, yTop + r * 0.10, cx + hw * 0.45, yTop + r * 0.10, rgba(skin.trim, 0.6), Math.max(0.9, lw * 0.55));
  }

  // ---- 胸甲 ----
  ctx.beginPath();
  ctx.moveTo(cx - r * 0.52, shoulderY + r * 0.04);
  ctx.quadraticCurveTo(cx - r * 0.56, chestTop - r * 0.04, cx - r * 0.34, chestTop);
  ctx.lineTo(cx + r * 0.34, chestTop);
  ctx.quadraticCurveTo(cx + r * 0.56, chestTop - r * 0.04, cx + r * 0.52, shoulderY + r * 0.04);
  ctx.lineTo(cx + r * 0.38, waistY);
  ctx.lineTo(cx - r * 0.38, waistY);
  ctx.closePath();
  ctx.fillStyle = hexOf(skin.base);
  ctx.fill();
  ctx.strokeStyle = rgba(INK_RGB, 0.92);
  ctx.lineWidth = lw;
  ctx.stroke();

  // 左受光 / 右压暗
  fillPoly(ctx, [
    [cx - r * 0.52, shoulderY + r * 0.04],
    [cx - r * 0.34, chestTop],
    [cx - r * 0.12, chestTop],
    [cx - r * 0.10, waistY],
    [cx - r * 0.38, waistY],
  ], rgba(skin.light, 0.5));
  fillPoly(ctx, [
    [cx + r * 0.52, shoulderY + r * 0.04],
    [cx + r * 0.34, chestTop],
    [cx + r * 0.16, chestTop],
    [cx + r * 0.16, waistY],
    [cx + r * 0.38, waistY],
  ], rgba(skin.dark, 0.45));

  // 甲片横线
  for (const t of [0.16, 0.42]) {
    line(ctx, cx - r * 0.42, chestTop + r * t * 1.4, cx + r * 0.42, chestTop + r * t * 1.4, rgba(skin.trim, 0.45), Math.max(0.9, lw * 0.55));
  }

  // 护心：金色菱形 + 元素心
  const gem: Pt[] = [
    [cx, chestTop + r * 0.06],
    [cx + r * 0.15, chestTop + r * 0.26],
    [cx, chestTop + r * 0.46],
    [cx - r * 0.15, chestTop + r * 0.26],
  ];
  fillPoly(ctx, gem, hexOf(skin.trim));
  inkPoly(ctx, gem, Math.max(1, lw * 0.8));
  ctx.beginPath();
  ctx.arc(cx, chestTop + r * 0.26, r * 0.065, 0, TAU);
  ctx.fillStyle = rgba(elC, 1);
  ctx.fill();

  // ---- 腰带 + 前垂绶带 ----
  fillPoly(ctx, [
    [cx - r * 0.40, waistY - r * 0.05],
    [cx + r * 0.40, waistY - r * 0.05],
    [cx + r * 0.40, waistY + r * 0.09],
    [cx - r * 0.40, waistY + r * 0.09],
  ], hexOf(skin.trim));
  inkPoly(ctx, [
    [cx - r * 0.40, waistY - r * 0.05],
    [cx + r * 0.40, waistY - r * 0.05],
    [cx + r * 0.40, waistY + r * 0.09],
    [cx - r * 0.40, waistY + r * 0.09],
  ], Math.max(0.9, lw * 0.75));
  for (const s of [-1, 1]) {
    fillPoly(ctx, [
      [cx + s * r * 0.06, waistY + r * 0.08],
      [cx + s * r * 0.20, waistY + r * 0.08],
      [cx + s * r * 0.17, waistY + r * 0.52],
      [cx + s * r * 0.09, waistY + r * 0.52],
    ], rgba(elC, 0.9));
  }

  // ---- 甲臂（画在胸甲之上，让"手臂存在"可读）----
  for (const s of [-1, 1]) {
    const upper: Pt[] = [
      [cx + s * r * 0.44, shoulderY + r * 0.02],
      [cx + s * r * 0.58, shoulderY + r * 0.22],
      [cx + s * r * 0.56, cy + r * 0.18],
      [cx + s * r * 0.38, cy + r * 0.10],
    ];
    fillPoly(ctx, upper, hexOf(skin.light));
    inkPoly(ctx, upper, lw * 0.8);
    const fore: Pt[] = [
      [cx + s * r * 0.56, cy + r * 0.10],
      [cx + s * r * 0.64, cy + r * 0.18],
      [cx + s * r * 0.62, cy + r * 0.46],
      [cx + s * r * 0.48, cy + r * 0.44],
    ];
    fillPoly(ctx, fore, hexOf(skin.base));
    inkPoly(ctx, fore, lw * 0.8);
    // 护腕金环
    line(ctx, cx + s * r * 0.485, cy + r * 0.38, cx + s * r * 0.635, cy + r * 0.40, rgba(skin.trim, 0.9), Math.max(1.1, r * 0.05));
  }

  // ---- 肩甲（两片，压在臂根上）----
  for (const s of [-1, 1]) {
    for (let i = 0; i < 2; i++) {
      const px = cx + s * (r * 0.50 + i * r * 0.02);
      const py = shoulderY - r * 0.06 + i * r * 0.13;
      ctx.beginPath();
      ctx.ellipse(px, py, r * (0.25 - i * 0.02), r * (0.16 - i * 0.015), s * 0.16, 0, TAU);
      ctx.fillStyle = hexOf(i === 0 ? skin.light : skin.base);
      ctx.fill();
      ctx.strokeStyle = rgba(INK_RGB, 0.9);
      ctx.lineWidth = Math.max(0.9, lw * 0.8);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(cx + s * r * 0.50, shoulderY - r * 0.09, r * 0.042, 0, TAU);
    ctx.fillStyle = rgba(skin.trim, 0.95);
    ctx.fill();
  }

  // ---- 颈 + 头 ----
  fillPoly(ctx, [
    [cx - r * 0.09, chestTop - r * 0.02],
    [cx + r * 0.09, chestTop - r * 0.02],
    [cx + r * 0.09, chestTop - r * 0.14],
    [cx - r * 0.09, chestTop - r * 0.14],
  ], hexOf(0xd9b795));

  const headCY = cy - r * 1.04;
  const headR = r * 0.25;
  // 脸
  ctx.beginPath();
  ctx.ellipse(cx, headCY, headR * 0.94, headR * 1.06, 0, 0, TAU);
  ctx.fillStyle = hexOf(0xf2d6b8);
  ctx.fill();
  ctx.strokeStyle = rgba(INK_RGB, 0.9);
  ctx.lineWidth = Math.max(0.9, lw * 0.8);
  ctx.stroke();
  // 怒眉 + 发光眼 + 短须
  for (const s of [-1, 1]) {
    line(ctx, cx + s * headR * 0.24, headCY - headR * 0.34, cx + s * headR * 0.82, headCY - headR * 0.10, rgba(INK_RGB, 0.95), Math.max(1.1, r * 0.038));
    ctx.beginPath();
    ctx.arc(cx + s * headR * 0.50, headCY + headR * 0.04, Math.max(1.2, r * 0.045), 0, TAU);
    ctx.fillStyle = rgba(elC, 1);
    ctx.fill();
    ctx.strokeStyle = rgba(INK_RGB, 0.85);
    ctx.lineWidth = Math.max(0.7, lw * 0.45);
    ctx.stroke();
  }
  line(ctx, cx - headR * 0.22, headCY + headR * 0.58, cx + headR * 0.22, headCY + headR * 0.58, rgba(INK_RGB, 0.7), Math.max(0.9, r * 0.028));
  fillPoly(ctx, [
    [cx - headR * 0.26, headCY + headR * 0.56],
    [cx + headR * 0.26, headCY + headR * 0.56],
    [cx, headCY + headR * 1.05],
  ], rgba(0x2a2230, 0.5));

  // 盔（顶盖 + 眉带 + 护耳 + 顶珠）
  ctx.beginPath();
  ctx.moveTo(cx - headR * 1.10, headCY - headR * 0.30);
  ctx.quadraticCurveTo(cx - headR * 1.06, headCY - headR * 1.55, cx, headCY - headR * 1.55);
  ctx.quadraticCurveTo(cx + headR * 1.06, headCY - headR * 1.55, cx + headR * 1.10, headCY - headR * 0.30);
  ctx.lineTo(cx + headR * 0.96, headCY - headR * 0.18);
  ctx.lineTo(cx - headR * 0.96, headCY - headR * 0.18);
  ctx.closePath();
  ctx.fillStyle = hexOf(skin.base);
  ctx.fill();
  ctx.strokeStyle = rgba(INK_RGB, 0.92);
  ctx.lineWidth = lw;
  ctx.stroke();
  // 眉带（金）
  line(ctx, cx - headR * 1.02, headCY - headR * 0.36, cx + headR * 1.02, headCY - headR * 0.36, rgba(skin.trim, 0.95), Math.max(1.4, r * 0.06));
  // 护耳
  for (const s of [-1, 1]) {
    fillPoly(ctx, [
      [cx + s * headR * 1.02, headCY - headR * 0.26],
      [cx + s * headR * 1.30, headCY - headR * 0.10],
      [cx + s * headR * 1.22, headCY + headR * 0.42],
      [cx + s * headR * 0.96, headCY + headR * 0.34],
    ], hexOf(skin.dark));
    inkPoly(ctx, [
      [cx + s * headR * 1.02, headCY - headR * 0.26],
      [cx + s * headR * 1.30, headCY - headR * 0.10],
      [cx + s * headR * 1.22, headCY + headR * 0.42],
      [cx + s * headR * 0.96, headCY + headR * 0.34],
    ], Math.max(0.8, lw * 0.7));
  }
  // 顶珠
  ctx.beginPath();
  ctx.arc(cx, headCY - headR * 1.62, r * 0.045, 0, TAU);
  ctx.fillStyle = rgba(skin.trim, 1);
  ctx.fill();
  // 盔缨：从盔顶散开的五根短缨，别用"双翎" ——
  // 两根对称的细长三角形在 110px 下会被读成兔耳朵（和妖兔撞剪影）。
  for (let k = -2; k <= 2; k++) {
    const a = -Math.PI / 2 + k * 0.22;
    const baseX = cx + Math.cos(a) * headR * 1.05;
    const baseY = headCY - headR * 1.42 + Math.sin(a) * headR * 0.10;
    const len = headR * (1.55 - Math.abs(k) * 0.22);
    const tipX = cx + Math.cos(a) * (headR * 1.05 + len);
    const tipY = baseY - len;
    const nx = -Math.sin(a) * headR * 0.16;
    const pts: Pt[] = [
      [baseX + nx, baseY],
      [tipX, tipY],
      [baseX - nx, baseY],
    ];
    fillPoly(ctx, pts, rgba(elC, k === 0 ? 0.95 : 0.8));
    inkPoly(ctx, pts, Math.max(0.7, lw * 0.5), 0.75);
  }

  // ---- 兵器（右手中，先画兵器再画握拳）----
  drawWeapon(ctx, cx, cy, r, el, skin, elC, lw);

  // ---- 握拳（盖住兵器柄，形成"握住"的读法）----
  ctx.beginPath();
  ctx.arc(cx + r * 0.62, cy + r * 0.46, r * 0.10, 0, TAU);
  ctx.fillStyle = hexOf(skin.dark);
  ctx.fill();
  ctx.strokeStyle = rgba(INK_RGB, 0.9);
  ctx.lineWidth = Math.max(0.9, lw * 0.75);
  ctx.stroke();
}

/** 沿轴线展开的锥形杆件（法器杆 / 剑身）：按法线算四个角，根粗尖细 */
function pole(
  ctx: CanvasRenderingContext2D,
  x1: number, y1: number, x2: number, y2: number,
  w0: number, w1: number,
  fill: string, inkW: number,
): void {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  const pts: Pt[] = [
    [x1 + nx * w0, y1 + ny * w0],
    [x2 + nx * w1, y2 + ny * w1],
    [x2 - nx * w1, y2 - ny * w1],
    [x1 - nx * w0, y1 - ny * w0],
  ];
  fillPoly(ctx, pts, fill);
  inkPoly(ctx, pts, inkW);
}

/**
 * 五行兵器：长剑 / 木杖 + 符 / 冰矛 / 火焰刀 / 巨盾。
 *
 * 握点固定在右手（`0.62r, 0.46r`），杆件一律从握点向外上方斜出 ——
 * 第一版的核心问题是兵器"浮"在身侧：手被肩甲盖住，剑和身体没有任何连接。
 */
function drawWeapon(
  ctx: CanvasRenderingContext2D,
  cx: number, cy: number,
  r: number,
  el: Element,
  skin: ArmorSkin,
  elC: number,
  lw: number,
): void {
  const hx = cx + r * 0.62;
  const hy = cy + r * 0.46;

  switch (el) {
    case 'metal': {
      // 长剑：柄 → 格 → 剑身（略向外倾），三道剑气
      pole(ctx, hx, hy + r * 0.10, hx + r * 0.06, hy - r * 0.16, r * 0.05, r * 0.05, rgba(0x3a2b1c, 1), Math.max(0.9, lw * 0.7));
      const gx = hx + r * 0.06;
      const gy = hy - r * 0.16;
      fillPoly(ctx, [
        [gx - r * 0.16, gy - r * 0.03],
        [gx + r * 0.18, gy - r * 0.07],
        [gx + r * 0.18, gy + r * 0.03],
        [gx - r * 0.16, gy + r * 0.07],
      ], hexOf(skin.trim));
      inkPoly(ctx, [
        [gx - r * 0.16, gy - r * 0.03],
        [gx + r * 0.18, gy - r * 0.07],
        [gx + r * 0.18, gy + r * 0.03],
        [gx - r * 0.16, gy + r * 0.07],
      ], Math.max(0.8, lw * 0.6));
      pole(ctx, gx + r * 0.01, gy, gx + r * 0.30, cy - r * 1.62, r * 0.075, r * 0.025, hexOf(0xdfe7ec), Math.max(0.9, lw * 0.75));
      for (let k = 0; k < 3; k++) {
        line(
          ctx,
          gx + r * (0.40 + k * 0.06), cy - r * (1.30 - k * 0.34),
          gx + r * (0.52 + k * 0.06), cy - r * (0.96 - k * 0.34),
          rgba(skin.trim, 0.32), Math.max(0.8, r * 0.018),
        );
      }
      break;
    }
    case 'wood': {
      // 木杖（上端三叶）+ 两枚符
      pole(ctx, hx, hy + r * 0.28, hx + r * 0.16, cy - r * 1.34, r * 0.045, r * 0.035, 'rgba(74,54,34,1)', Math.max(1, lw * 0.75));
      for (let k = -1; k <= 1; k++) {
        ctx.beginPath();
        ctx.ellipse(
          hx + r * 0.16 + k * r * 0.12, cy - r * (1.46 + Math.abs(k) * 0.06),
          r * 0.085, r * 0.16, k * 0.55, 0, TAU,
        );
        ctx.fillStyle = hexOf(skin.light);
        ctx.fill();
        ctx.strokeStyle = rgba(INK_RGB, 0.85);
        ctx.lineWidth = Math.max(0.8, lw * 0.55);
        ctx.stroke();
      }
      for (const [tx, ty, rot] of [
        [hx + r * 0.46, cy - r * 0.60, 0.2],
        [hx + r * 0.34, cy - r * 0.06, -0.16],
      ] as const) {
        ctx.save();
        ctx.translate(tx, ty);
        ctx.rotate(rot);
        const w = r * 0.11;
        const h = r * 0.24;
        fillPoly(ctx, [[-w, -h], [w, -h], [w, h], [-w, h]], rgba(PAPER, 0.96));
        inkPoly(ctx, [[-w, -h], [w, -h], [w, h], [-w, h]], Math.max(0.8, lw * 0.55));
        line(ctx, -w * 0.6, -h * 0.42, w * 0.6, -h * 0.12, rgba(elC, 0.95), Math.max(0.9, r * 0.028));
        line(ctx, w * 0.6, h * 0.12, -w * 0.6, h * 0.42, rgba(elC, 0.95), Math.max(0.9, r * 0.028));
        ctx.restore();
      }
      break;
    }
    case 'water': {
      // 冰矛：杆 + 菱形冰晶 + 三片碎冰
      pole(ctx, hx, hy + r * 0.30, hx + r * 0.18, cy - r * 1.10, r * 0.045, r * 0.035, rgba(0x9fd8ff, 0.95), Math.max(1, lw * 0.7));
      const tipX = hx + r * 0.20;
      const tip: Pt[] = [
        [tipX - r * 0.02, cy - r * 1.78],
        [tipX + r * 0.15, cy - r * 1.38],
        [tipX - r * 0.02, cy - r * 1.06],
        [tipX - r * 0.19, cy - r * 1.38],
      ];
      fillPoly(ctx, tip, rgba(0xbfe6ff, 0.92));
      inkPoly(ctx, tip, Math.max(0.9, lw * 0.7));
      line(ctx, tipX - r * 0.02, cy - r * 1.70, tipX - r * 0.02, cy - r * 1.16, rgba(0xffffff, 0.75), Math.max(0.9, r * 0.026));
      for (let k = 0; k < 3; k++) {
        const a = -0.5 + k * 0.85;
        const bx = hx + Math.cos(a) * r * 0.40;
        const by = cy - r * 0.56 + Math.sin(a) * r * 0.40;
        const shard: Pt[] = [[bx, by - r * 0.14], [bx + r * 0.07, by], [bx, by + r * 0.14], [bx - r * 0.07, by]];
        fillPoly(ctx, shard, rgba(0xbfe6ff, 0.72));
        inkPoly(ctx, shard, Math.max(0.7, lw * 0.45), 0.55);
      }
      break;
    }
    case 'fire': {
      // 火焰刀：弯刃 + 火心亮线 + 火舌
      ctx.beginPath();
      ctx.moveTo(hx - r * 0.06, hy + r * 0.06);
      ctx.quadraticCurveTo(hx + r * 0.48, cy - r * 0.62, hx + r * 0.20, cy - r * 1.58);
      ctx.quadraticCurveTo(hx + r * 0.08, cy - r * 0.66, hx - r * 0.18, hy + r * 0.04);
      ctx.closePath();
      ctx.fillStyle = rgba(elC, 0.95);
      ctx.fill();
      ctx.strokeStyle = rgba(INK_RGB, 0.9);
      ctx.lineWidth = Math.max(1, lw * 0.8);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(hx - r * 0.04, cy - r * 0.16);
      ctx.quadraticCurveTo(hx + r * 0.26, cy - r * 0.72, hx + r * 0.16, cy - r * 1.44);
      ctx.strokeStyle = rgba(0xffe082, 0.9);
      ctx.lineWidth = Math.max(1, r * 0.035);
      ctx.stroke();
      for (let k = 0; k < 3; k++) {
        const fx = hx + r * (0.18 + k * 0.09);
        const fy = cy - r * (1.22 - k * 0.30);
        fillPoly(ctx, [
          [fx, fy - r * 0.20],
          [fx + r * 0.09, fy],
          [fx, fy + r * 0.09],
          [fx - r * 0.09, fy],
        ], rgba(k === 0 ? 0xffe082 : elC, 0.75));
      }
      break;
    }
    case 'earth': {
      // 巨盾（左侧）+ 石锤（右手）
      const sx = cx - r * 0.94;
      const sw = r * 0.40;
      const shield: Pt[] = [
        [sx - sw, cy - r * 0.56],
        [sx + sw, cy - r * 0.50],
        [sx + sw * 0.9, cy + r * 0.44],
        [sx, cy + r * 0.62],
        [sx - sw * 0.9, cy + r * 0.44],
      ];
      fillPoly(ctx, shield, hexOf(skin.base));
      inkPoly(ctx, shield, lw);
      const inner: Pt[] = shield.map(([x, y]) => [sx + (x - sx) * 0.6, cy + (y - cy) * 0.6] as Pt);
      inkPoly(ctx, inner, Math.max(0.9, lw * 0.65), 0.5);
      ctx.beginPath();
      ctx.arc(sx, cy, r * 0.09, 0, TAU);
      ctx.fillStyle = rgba(elC, 0.95);
      ctx.fill();
      ctx.strokeStyle = rgba(skin.trim, 0.9);
      ctx.lineWidth = Math.max(1, r * 0.035);
      ctx.stroke();
      // 石锤
      pole(ctx, hx, hy + r * 0.24, hx + r * 0.12, cy - r * 0.72, r * 0.045, r * 0.04, 'rgba(74,54,34,1)', Math.max(1, lw * 0.7));
      const headPts: Pt[] = [
        [hx - r * 0.10, cy - r * 1.00],
        [hx + r * 0.36, cy - r * 0.96],
        [hx + r * 0.30, cy - r * 0.62],
        [hx - r * 0.06, cy - r * 0.64],
      ];
      fillPoly(ctx, headPts, hexOf(skin.dark));
      inkPoly(ctx, headPts, lw);
      line(ctx, hx + r * 0.02, cy - r * 0.88, hx + r * 0.24, cy - r * 0.86, rgba(skin.trim, 0.7), Math.max(0.9, r * 0.028));
      break;
    }
  }
}
