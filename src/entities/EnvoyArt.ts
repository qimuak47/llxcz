/**
 * 五行神使（天劫降临的五位天将）矢量美术 —— 方案 A：石窟造像「明王法相」。
 *
 * 造型语汇取自云冈 / 龙门石窟尖顶舟形大背光、敦煌石青石绿朱砂金泥矿物重彩与多臂明王造像：
 *   - **背光双贴图**：外层是随 phase 缓转的实色火焰 / 浪花法轮（径向 16 瓣对称），
 *     内层固定在本体贴图里的尖顶舟形大背光 + 金色圆头光；
 *   - **四臂法相**：后双臂高举五行法器，前双臂结手印（施无畏 / 与愿 / 触地 / 期克）；
 *   - **仰莲须弥座**：赤足立于风化磐石与仰莲刻纹石座之上；
 *   - **五行差异**：身色（蛤粉白 / 石绿 / 月白青 / 朱砂赤 / 金身黄）、法器组合、背光配色与面相（怒目 / 慈悲 / 忿怒）。
 *
 * 尺寸与清晰度约定（改这份文件前先读）：
 *   1. 碰撞与判定只由 `Envoy.radius` / Arcade `setCircle` 决定，本文件只管外观；
 *   2. 纹理按 `ENVOY_BAKE_SS`（2 倍）超采样烘焙，Image 以 `1 / ENVOY_BAKE_SS` 显示，
 *      在 Retina / 高 DPR 手机屏上不虚焦；
 *   3. 统一设计尺度 `u = (r / 30) * ENVOY_BAKE_SS * ENVOY_ART_DISPLAY_SCALE`（r=30 时每 u = 1.9 纹理像素），
 *      使背光外焰（最大半径约 52.8u ≈ 50 世界像素）始终低于血条黑框下沿（`-r - 26`）；
 *   4. 本体过 `addInkOutline(..., 1.4 * ENVOY_BAKE_SS)`（按 alpha>205 二值化外扩），
 *      内部斑驳只在 `ctx.clip()` 内画、外轮廓色块一律不透明，柔光只放半透明层。
 */
import type { Element } from '../systems/ElementSystem';

type FiveElement = 'metal' | 'wood' | 'water' | 'fire' | 'earth';
type Fill = string | CanvasGradient;
type Vec = readonly number[];

/** 烘焙超采样倍率：2 倍像素绘制、Image 按 1/2 缩放显示 */
export const ENVOY_BAKE_SS = 2;
/** 外观整体世界显示倍率（只改贴图缩放，不改碰撞体积与任何判定） */
export const ENVOY_ART_DISPLAY_SCALE = 0.95;

/** 本体烘焙画布像素边长（含法器外展与墨线外扩余量） */
export function envoyArtSize(radius: number): number {
  return Math.ceil((radius * 3.4 + 12) * ENVOY_BAKE_SS);
}

/** 背光烘焙画布像素边长（整圆半径 53u，旋转任意角度不出画布） */
export function envoyHaloSize(radius: number): number {
  return Math.ceil((radius * 3.4 + 12) * ENVOY_BAKE_SS);
}

// ============================================================================
// 0. 纯 Canvas 2D 绘图基础工具（法器均以握持点为原点、正上方 -Y 为 0 弧度）
// ============================================================================
const TAU = Math.PI * 2;
const INK = '#24170d';
const GOLD = '#d6ac4c';
const GOLD_HI = '#f6dfa0';
const GOLD_DK = '#946b22';

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hexToRgb(h: string): [number, number, number] {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function mixColor(h1: string, h2: string, t: number): string {
  const a = hexToRgb(h1), b = hexToRgb(h2);
  const c = a.map((v, i) => Math.round(v + (b[i] - v) * t));
  return '#' + c.map(v => v.toString(16).padStart(2, '0')).join('');
}

function rgba(h: string, a: number): string {
  const [r, g, b] = hexToRgb(h);
  return `rgba(${r},${g},${b},${a})`;
}

function linGrad(ctx: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number, stops: Array<[number, string]>): CanvasGradient {
  const g = ctx.createLinearGradient(x0, y0, x1, y1);
  for (const [t, c] of stops) g.addColorStop(t, c);
  return g;
}

function radGrad(ctx: CanvasRenderingContext2D, x0: number, y0: number, r0: number, x1: number, y1: number, r1: number, stops: Array<[number, string]>): CanvasGradient {
  const g = ctx.createRadialGradient(x0, y0, r0, x1, y1, r1);
  for (const [t, c] of stops) g.addColorStop(t, c);
  return g;
}

function fs(ctx: CanvasRenderingContext2D, fill: Fill | null, stroke: string | null = INK, lw = 1.1): void {
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke && lw > 0) {
    ctx.strokeStyle = stroke; ctx.lineWidth = lw;
    ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.stroke();
  }
}

function oval(ctx: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number, rot = 0): void {
  ctx.beginPath(); ctx.ellipse(x, y, Math.max(0.1, rx), Math.max(0.1, ry), rot, 0, TAU);
}

function circ(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  ctx.beginPath(); ctx.arc(x, y, Math.max(0.1, r), 0, TAU);
}

function poly(ctx: CanvasRenderingContext2D, pts: ReadonlyArray<Vec>): void {
  ctx.beginPath();
  for (let i = 0; i < pts.length; i++) {
    if (i === 0) ctx.moveTo(pts[i][0], pts[i][1]);
    else ctx.lineTo(pts[i][0], pts[i][1]);
  }
  ctx.closePath();
}

function rrect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y); ctx.arcTo(x + w, y, x + w, y + rr, rr);
  ctx.lineTo(x + w, y + h - rr); ctx.arcTo(x + w, y + h, x + w - rr, y + h, rr);
  ctx.lineTo(x + rr, y + h); ctx.arcTo(x, y + h, x, y + h - rr, rr);
  ctx.lineTo(x, y + rr); ctx.arcTo(x, y, x + rr, y, rr);
  ctx.closePath();
}

function lineSeg(ctx: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number, color: string, lw: number): void {
  ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1);
  ctx.strokeStyle = color; ctx.lineWidth = lw; ctx.lineCap = 'round'; ctx.stroke();
}

/** 三次贝塞尔变宽度带状体：水柱、柳枝、飘带通用 */
function tapered(
  ctx: CanvasRenderingContext2D,
  p0: Vec, p1: Vec, p2: Vec, p3: Vec,
  w0: number, w1: number, fill: Fill, stroke: string | null = INK, lw = 0.9, steps = 14,
): void {
  const L: number[][] = [], R: number[][] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps, mt = 1 - t;
    const x = mt * mt * mt * p0[0] + 3 * mt * mt * t * p1[0] + 3 * mt * t * t * p2[0] + t * t * t * p3[0];
    const y = mt * mt * mt * p0[1] + 3 * mt * mt * t * p1[1] + 3 * mt * t * t * p2[1] + t * t * t * p3[1];
    const dx = 3 * mt * mt * (p1[0] - p0[0]) + 6 * mt * t * (p2[0] - p1[0]) + 3 * t * t * (p3[0] - p2[0]);
    const dy = 3 * mt * mt * (p1[1] - p0[1]) + 6 * mt * t * (p2[1] - p1[1]) + 3 * t * t * (p3[1] - p2[1]);
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len, ny = dx / len;
    const hw = (w0 * (1 - t) + w1 * t) / 2;
    L.push([x + nx * hw, y + ny * hw]);
    R.push([x - nx * hw, y - ny * hw]);
  }
  ctx.beginPath();
  ctx.moveTo(L[0][0], L[0][1]);
  for (let i = 1; i < L.length; i++) ctx.lineTo(L[i][0], L[i][1]);
  for (let i = R.length - 1; i >= 0; i--) ctx.lineTo(R[i][0], R[i][1]);
  ctx.closePath();
  fs(ctx, fill, stroke, lw);
}

/** 二次贝塞尔肢体段（手臂） */
function limb(
  ctx: CanvasRenderingContext2D,
  x0: number, y0: number, cx: number, cy: number, x1: number, y1: number,
  w0: number, w1: number, fill: Fill,
): void {
  const L: number[][] = [], R: number[][] = [], N = 12;
  for (let i = 0; i <= N; i++) {
    const t = i / N, mt = 1 - t;
    const x = mt * mt * x0 + 2 * mt * t * cx + t * t * x1;
    const y = mt * mt * y0 + 2 * mt * t * cy + t * t * y1;
    const dx = 2 * mt * (cx - x0) + 2 * t * (x1 - cx);
    const dy = 2 * mt * (cy - y0) + 2 * t * (y1 - cy);
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len, ny = dx / len;
    const hw = (w0 * (1 - t) + w1 * t) / 2;
    L.push([x + nx * hw, y + ny * hw]); R.push([x - nx * hw, y - ny * hw]);
  }
  ctx.beginPath();
  ctx.moveTo(L[0][0], L[0][1]);
  for (let i = 1; i < L.length; i++) ctx.lineTo(L[i][0], L[i][1]);
  for (let i = R.length - 1; i >= 0; i--) ctx.lineTo(R[i][0], R[i][1]);
  ctx.closePath();
  fs(ctx, fill, INK, 1.0);
}

/** 花瓣/浪花瓣：基部 (x,y)，沿 angle（自正上方顺时针弧度）伸展 */
function petal(
  ctx: CanvasRenderingContext2D, x: number, y: number, angle: number,
  len: number, wid: number, bend: number,
  fill: Fill, stroke: string | null = INK, lw = 1.0,
): void {
  ctx.save(); ctx.translate(x, y); ctx.rotate(angle);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.bezierCurveTo(wid * 0.85, -len * 0.28, wid * 0.55 + bend, -len * 0.72, bend, -len);
  ctx.bezierCurveTo(-wid * 0.55 + bend, -len * 0.72, -wid * 0.85, -len * 0.28, 0, 0);
  ctx.closePath();
  ctx.restore();
  fs(ctx, fill, stroke, lw);
}

/** S 形卷尖火舌：基部细收、尖端回勾 */
function flameTongue(
  ctx: CanvasRenderingContext2D, x: number, y: number, angle: number,
  len: number, wid: number, curl: number,
  fill: Fill, stroke: string | null = INK, lw = 0.85,
): void {
  ctx.save(); ctx.translate(x, y); ctx.rotate(angle);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.bezierCurveTo(-wid, -len * 0.3, curl * 0.45 - wid * 0.5, -len * 0.72, curl, -len);
  ctx.bezierCurveTo(curl + wid * 0.42, -len * 0.72, wid * 0.95, -len * 0.28, 0, 0);
  ctx.closePath();
  ctx.restore();
  fs(ctx, fill, stroke, lw);
}

function jewel(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: string): void {
  circ(ctx, x, y, r + 1.1); fs(ctx, GOLD, INK, 0.8);
  circ(ctx, x, y, r); fs(ctx, radGrad(ctx, x - r * 0.3, y - r * 0.3, 0.2, x, y, r, [[0, '#fff6dc'], [0.35, color], [1, mixColor(color, '#1a0e06', 0.45)]]), null, 0);
}

function goldBeads(ctx: CanvasRenderingContext2D, cx: number, cy: number, radius: number, count: number, br: number, color = GOLD_HI): void {
  for (let i = 0; i < count; i++) {
    const a = (i / count) * TAU;
    circ(ctx, cx + Math.cos(a) * radius, cy + Math.sin(a) * radius, br);
    fs(ctx, color, INK, 0.45);
  }
}

/** 矿物斑驳：只在调用者 clip 后的不透明色块内使用，绝不改变外轮廓 alpha */
function mottle(ctx: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number, seed: number, colors: string[], n: number, aMax = 0.2): void {
  const rnd = mulberry32(seed);
  for (let i = 0; i < n; i++) {
    const px = x + (rnd() * 2 - 1) * rx, py = y + (rnd() * 2 - 1) * ry;
    const rr = 0.6 + rnd() * 2.4;
    ctx.fillStyle = rgba(colors[Math.floor(rnd() * colors.length)], rnd() * aMax);
    ctx.beginPath(); ctx.arc(px, py, rr, 0, TAU); ctx.fill();
  }
}

function rotAround(px: number, py: number, angle: number): number[] {
  const c = Math.cos(angle), s = Math.sin(angle);
  return [px * c - py * s, px * s + py * c];
}

function cubicPt(p0: Vec, p1: Vec, p2: Vec, p3: Vec, t: number): number[] {
  const mt = 1 - t;
  return [
    mt * mt * mt * p0[0] + 3 * mt * mt * t * p1[0] + 3 * mt * t * t * p2[0] + t * t * t * p3[0],
    mt * mt * mt * p0[1] + 3 * mt * mt * t * p1[1] + 3 * mt * t * t * p2[1] + t * t * t * p3[1],
  ];
}

// ============================================================================
// 1. 明王法器库
// ============================================================================
interface SwordOpt { flame?: boolean; gem?: string; blade?: Fill }

function drawSword(ctx: CanvasRenderingContext2D, x: number, y: number, angle: number, opt: SwordOpt = {}): void {
  ctx.save(); ctx.translate(x, y); ctx.rotate(angle);
  if (opt.flame) {
    for (let i = 0; i < 5; i++) {
      const yy = -10 - i * 4.2;
      petal(ctx, -3.2, yy, -0.85 - i * 0.05, 8 - i * 0.4, 4.2, -1.6, i % 2 ? '#f4a032' : '#df4b25', INK, 0.6);
      petal(ctx, 3.2, yy, 0.85 + i * 0.05, 8 - i * 0.4, 4.2, 1.6, i % 2 ? '#f4a032' : '#df4b25', INK, 0.6);
    }
  }
  rrect(ctx, -1.7, -6, 3.4, 9.5, 1); fs(ctx, '#7b2820', INK, 0.9);
  lineSeg(ctx, -1.5, -3, 1.5, -3, GOLD_HI, 0.8); lineSeg(ctx, -1.5, 0, 1.5, 0, GOLD_HI, 0.8);
  oval(ctx, 0, -6.5, 6.2, 2.3); fs(ctx, linGrad(ctx, 0, -9, 0, -4, [[0, GOLD_HI], [1, GOLD_DK]]), INK, 1.0);
  jewel(ctx, 0, -6.5, 1.2, opt.gem || '#d93826');
  const bladeGrad = opt.blade || linGrad(ctx, -3.5, -18, 3.5, -18, [[0, '#ffffff'], [0.48, '#e6ecee'], [0.52, '#9fb0b8'], [1, '#d5dee2']]);
  ctx.beginPath();
  ctx.moveTo(0, -30); ctx.lineTo(3.5, -24); ctx.lineTo(3.1, -7); ctx.lineTo(-3.1, -7); ctx.lineTo(-3.5, -24);
  ctx.closePath(); fs(ctx, bladeGrad, INK, 1.05);
  lineSeg(ctx, 0, -27, 0, -8, '#7b8b93', 0.7);
  circ(ctx, 0, 4.2, 2.1); fs(ctx, GOLD, INK, 0.8);
  ctx.restore();
}

function drawVajra(ctx: CanvasRenderingContext2D, x: number, y: number, angle: number, s = 0.86): void {
  ctx.save(); ctx.translate(x, y); ctx.rotate(angle); ctx.scale(s, s);
  for (const dir of [-1, 1]) {
    ctx.save(); ctx.scale(1, dir);
    poly(ctx, [[-4.5, -5], [-5.5, -8], [5.5, -8], [4.5, -5]]); fs(ctx, GOLD, INK, 0.9);
    for (const sx of [-1, 1]) {
      tapered(ctx, [sx * 4.2, -7], [sx * 7.2, -11], [sx * 4.8, -15], [sx * 1.8, -15.5], 2.4, 1.2, GOLD, INK, 0.8);
    }
    poly(ctx, [[-1.3, -7], [-1.0, -17], [0, -19], [1.0, -17], [1.3, -7]]); fs(ctx, GOLD_HI, INK, 0.8);
    ctx.restore();
  }
  circ(ctx, 0, 0, 4.0); fs(ctx, radGrad(ctx, -1.5, -1.5, 0.5, 0, 0, 4.5, [[0, GOLD_HI], [0.6, GOLD], [1, GOLD_DK]]), INK, 1.0);
  ctx.restore();
}

function drawWillow(ctx: CanvasRenderingContext2D, x: number, y: number, angle: number): void {
  ctx.save(); ctx.translate(x, y); ctx.rotate(angle);
  tapered(ctx, [0, 7], [-2, -3], [1, -14], [-4, -25], 2.2, 1.2, '#5d6e34', INK, 0.8);
  const leaves = [
    [-1, -5, -0.95, 10], [0, -8, 0.8, 11], [-1, -12, -0.55, 11],
    [0, -16, 0.55, 10], [-2, -20, -0.3, 9], [-3.5, -23, 0.25, 8],
  ];
  leaves.forEach((L, i) => {
    petal(ctx, L[0], L[1], L[2], L[3], 3.0, L[2] > 0 ? 2 : -2, i % 2 ? '#67b36b' : '#3f8a54', INK, 0.75);
  });
  circ(ctx, -4.5, -25.5, 1.6); fs(ctx, '#f7efd6', INK, 0.6);
  ctx.restore();
}

function drawBottle(ctx: CanvasRenderingContext2D, x: number, y: number, angle: number, s = 1): void {
  ctx.save(); ctx.translate(x, y); ctx.rotate(angle); ctx.scale(s, s);
  poly(ctx, [[-3.2, 7], [-4.2, 10.5], [4.2, 10.5], [3.2, 7]]); fs(ctx, '#3f7268', INK, 0.95);
  ctx.beginPath();
  ctx.moveTo(-2.2, -11.5);
  ctx.lineTo(2.2, -11.5);
  ctx.lineTo(2.7, -3.5);
  ctx.bezierCurveTo(7.6, -1.5, 8.2, 6.5, 3.4, 8.4);
  ctx.lineTo(-3.4, 8.4);
  ctx.bezierCurveTo(-8.2, 6.5, -7.6, -1.5, -2.7, -3.5);
  ctx.closePath();
  fs(ctx, linGrad(ctx, -6, -6, 6, 8, [[0, '#eef9f3'], [0.38, '#a8d2bf'], [0.8, '#69a392'], [1, '#437c6e']]), INK, 1.05);
  poly(ctx, [[-2.2, -11.5], [-4.0, -14.2], [4.0, -14.2], [2.2, -11.5]]); fs(ctx, '#9ccab8', INK, 0.95);
  oval(ctx, 0, -14.2, 4.1, 1.1); fs(ctx, '#d9efe5', INK, 0.8);
  lineSeg(ctx, -2.4, -9.8, 2.4, -9.8, GOLD, 1.0);
  ctx.beginPath(); ctx.moveTo(-5.6, 1.2); ctx.quadraticCurveTo(0, 3.0, 5.6, 1.2);
  ctx.strokeStyle = GOLD; ctx.lineWidth = 1.05; ctx.stroke();
  for (const bx of [-2.6, 0, 2.6]) {
    ctx.beginPath(); ctx.arc(bx, 6.8, 1.5, Math.PI, TAU);
    ctx.strokeStyle = '#2f6559'; ctx.lineWidth = 0.7; ctx.stroke();
  }
  ctx.restore();
}

function drawFireWheel(ctx: CanvasRenderingContext2D, x: number, y: number, s = 1): void {
  ctx.save(); ctx.translate(x, y); ctx.scale(s, s);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU;
    flameTongue(ctx, Math.cos(a) * 8.8, Math.sin(a) * 8.8, a + Math.PI / 2 + 0.55, 10.5, 5.6, 3.5, i % 2 ? '#f29b2c' : '#dc4320', INK, 0.75);
  }
  circ(ctx, 0, 0, 9.4); fs(ctx, GOLD, INK, 1.15);
  circ(ctx, 0, 0, 6.7); fs(ctx, '#8e2418', GOLD_DK, 0.8);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TAU + 0.4;
    lineSeg(ctx, Math.cos(a) * 2, Math.sin(a) * 2, Math.cos(a) * 6.8, Math.sin(a) * 6.8, GOLD_HI, 1.6);
  }
  circ(ctx, 0, 0, 2.5); fs(ctx, GOLD, INK, 0.8);
  ctx.restore();
}

function drawMountainSeal(ctx: CanvasRenderingContext2D, x: number, y: number, s = 1): void {
  ctx.save(); ctx.translate(x, y); ctx.scale(s, s);
  tapered(ctx, [-1.5, 6], [-3, 11], [-3.5, 14], [-4.5, 17], 2.2, 1.2, '#c93222', INK, 0.6);
  tapered(ctx, [1.5, 6], [3, 11], [3.5, 14], [4.5, 17], 2.2, 1.2, '#c93222', INK, 0.6);
  poly(ctx, [[-6.5, -6.5], [-5, -11.5], [-2.5, -8.5], [0, -14.5], [2.5, -8.5], [5, -11.5], [6.5, -6.5]]);
  fs(ctx, linGrad(ctx, 0, -15, 0, -6, [[0, GOLD_HI], [1, GOLD]]), INK, 1.0);
  rrect(ctx, -7.5, -7, 15, 13.5, 1.5); fs(ctx, linGrad(ctx, -7, -7, 7, 6, [[0, '#f6d987'], [0.55, GOLD], [1, GOLD_DK]]), INK, 1.2);
  rrect(ctx, -5.2, -4.5, 10.4, 8.5, 0.8); fs(ctx, '#b53123', GOLD_HI, 0.8);
  ctx.beginPath();
  ctx.moveTo(-3.2, -2.5); ctx.lineTo(3.2, -2.5); ctx.lineTo(3.2, 0); ctx.lineTo(-2.2, 0); ctx.lineTo(-2.2, 2.5); ctx.lineTo(3.2, 2.5);
  ctx.strokeStyle = GOLD_HI; ctx.lineWidth = 1.05; ctx.stroke();
  ctx.restore();
}

function drawRock(ctx: CanvasRenderingContext2D, x: number, y: number, s = 1): void {
  ctx.save(); ctx.translate(x, y); ctx.scale(s, s);
  const pts = [[-10, 7], [-11.5, -1], [-5, -9], [3.5, -10.5], [10.5, -3], [9.5, 7.5], [0, 9]];
  poly(ctx, pts); fs(ctx, '#8f7150', INK, 1.2);
  poly(ctx, [[-11.5, -1], [-5, -9], [0, -2], [-4, 7], [-10, 7]]); fs(ctx, '#b19267', null, 0);
  poly(ctx, [[0, -2], [3.5, -10.5], [10.5, -3], [5, 3]]); fs(ctx, '#a3835c', null, 0);
  poly(ctx, [[-4, 7], [0, -2], [5, 3], [9.5, 7.5], [0, 9]]); fs(ctx, '#6e5338', null, 0);
  lineSeg(ctx, -5, -9, 0, -2, INK, 0.9); lineSeg(ctx, 0, -2, 5, 3, INK, 0.8); lineSeg(ctx, 0, -2, -4, 7, INK, 0.8);
  poly(ctx, pts); ctx.strokeStyle = INK; ctx.lineWidth = 1.2; ctx.stroke();
  ctx.restore();
}

function drawTalisman(ctx: CanvasRenderingContext2D, x: number, y: number, angle: number): void {
  ctx.save(); ctx.translate(x, y); ctx.rotate(angle);
  rrect(ctx, -4.4, -10.5, 8.8, 20, 0.8); fs(ctx, linGrad(ctx, -4, -10, 4, 10, [[0, '#f9e49a'], [1, '#deb348']]), INK, 0.9);
  ctx.strokeStyle = '#b52e20'; ctx.lineWidth = 0.75; ctx.strokeRect(-3.2, -9.2, 6.4, 17.2);
  ctx.fillStyle = '#b52e20'; ctx.fillRect(-3.2, -9.2, 6.4, 2.8);
  ctx.beginPath();
  ctx.moveTo(-1.8, -4.5); ctx.lineTo(1.8, -4.5); ctx.lineTo(-1.8, -1.5); ctx.lineTo(1.8, -1.5); ctx.lineTo(0, 2.2);
  ctx.moveTo(-2, 3.6); ctx.lineTo(-2, 6.2); ctx.moveTo(2, 3.6); ctx.lineTo(2, 6.2);
  ctx.strokeStyle = '#b52e20'; ctx.lineWidth = 1.05; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.stroke();
  ctx.restore();
}

function drawConch(ctx: CanvasRenderingContext2D, x: number, y: number, angle: number, s = 1): void {
  ctx.save(); ctx.translate(x, y); ctx.rotate(angle); ctx.scale(s, s);
  tapered(ctx, [-1.5, 7], [3.5, 4], [6.5, -3], [7.5, -12], 10.5, 2.0, linGrad(ctx, -5, 0, 7, 0, [[0, '#fffdf6'], [0.6, '#e8e0cd'], [1, '#bfb49e']]), INK, 1.05);
  oval(ctx, -2.2, 6.5, 5.2, 3.1, -0.35); fs(ctx, '#f6f0e1', INK, 1.0);
  oval(ctx, -1.6, 6.4, 3.0, 1.6, -0.35); fs(ctx, '#7d6d59', null, 0);
  lineSeg(ctx, 0.5, 1.5, 4.8, 0.2, GOLD, 1.8);
  lineSeg(ctx, 3.2, -4, 6.8, -5.2, GOLD, 1.5);
  ctx.restore();
}

// ============================================================================
// 2. 方案 A：石窟造像 · 明王法相（本体 + 旋转法轮）
// ============================================================================
interface PalA {
  skin: string; skinDk: string; robe: string; robeDk: string;
  mandOut: string; mandIn: string; haloRing: string;
  fl1: string; fl2: string; gem: string; crownGem: string;
  style: 'fierce' | 'mercy' | 'wrath' | 'serene';
}

const PAL_A: Record<FiveElement, PalA> = {
  metal: {
    skin: '#e5d8bf', skinDk: '#b5a282', robe: '#2d6084', robeDk: '#1b3f5c',
    mandOut: '#1f4868', mandIn: '#3a7595', haloRing: '#265878',
    fl1: '#f0c95c', fl2: '#fff1c2', gem: '#d63a28', crownGem: '#d63a28', style: 'fierce',
  },
  wood: {
    skin: '#599a73', skinDk: '#3f7954', robe: '#bc432c', robeDk: '#8d2c1c',
    mandOut: '#8b4b28', mandIn: '#2e677e', haloRing: '#275c50',
    fl1: '#58ad7c', fl2: '#d9f0c8', gem: '#2e9c6b', crownGem: '#2e9c6b', style: 'mercy',
  },
  water: {
    skin: '#e1eceb', skinDk: '#aec6ca', robe: '#285c86', robeDk: '#173c5d',
    mandOut: '#193b5a', mandIn: '#2e6f99', haloRing: '#1f557f',
    fl1: '#58bce8', fl2: '#dcf6ff', gem: '#2d8cdb', crownGem: '#2d8cdb', style: 'mercy',
  },
  fire: {
    skin: '#c6432d', skinDk: '#952b1d', robe: '#2b5c72', robeDk: '#193b4b',
    mandOut: '#7c2317', mandIn: '#d45528', haloRing: '#8c2818',
    fl1: '#e44722', fl2: '#ffd35e', gem: '#ffcf58', crownGem: '#ffcf58', style: 'wrath',
  },
  earth: {
    skin: '#d7a94f', skinDk: '#a87b2d', robe: '#8f562d', robeDk: '#63391b',
    mandOut: '#5c3c20', mandIn: '#b5893f', haloRing: '#7b5428',
    fl1: '#d7a74a', fl2: '#f8e2a4', gem: '#b53423', crownGem: '#b53423', style: 'serene',
  },
};

function palOf(el: Element): PalA {
  return PAL_A[el as FiveElement] || PAL_A.metal;
}

function isFive(el: Element): el is FiveElement {
  return el === 'metal' || el === 'wood' || el === 'water' || el === 'fire' || el === 'earth';
}

/** 统一世界像素尺度：把设计 u 单位换算成当前画布像素（含 2× 超采样） */
function unitPxScale(r: number): number {
  return (r / 30) * ENVOY_BAKE_SS * ENVOY_ART_DISPLAY_SCALE;
}

/**
 * 背光层（旋转）：外指右旋火焰法轮（水行为外卷浪花法轮，土行为厚山仰莲轮）。
 * 整层 16 等分旋转对称，r=30 时外焰尖半径 ≤ 53u。
 */
export function drawEnvoyHalo(
  ctx: CanvasRenderingContext2D,
  cx: number, cy: number,
  r: number,
  el: Element,
): void {
  const P = palOf(el);
  ctx.save(); ctx.translate(cx, cy);
  ctx.scale(unitPxScale(r), unitPxScale(r));
  ctx.lineJoin = 'round'; ctx.lineCap = 'round';

  // 内膛柔和佛光（在背光层，不过墨线外描，半透明安全）
  circ(ctx, 0, 0, 39);
  fs(ctx, radGrad(ctx, 0, 0, 18, 0, 0, 39, [[0, rgba(P.fl2, 0.85)], [0.65, rgba(P.fl2, 0.55)], [1, rgba(P.fl1, 0.35)]]), null, 0);

  // 实色宝轮环带
  ctx.beginPath(); ctx.arc(0, 0, 43.4, 0, TAU);
  ctx.lineWidth = 6.8; ctx.strokeStyle = P.haloRing; ctx.stroke();

  // 环带上泥金卷草弧线（16 组同向右旋卷草纹）
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * TAU;
    ctx.save(); ctx.rotate(a);
    ctx.beginPath();
    ctx.moveTo(-1.5, -41.3);
    ctx.bezierCurveTo(-2.8, -43.6, 1.8, -45.6, 2.4, -43.2);
    ctx.strokeStyle = GOLD_HI; ctx.lineWidth = 0.95; ctx.stroke();
    ctx.restore();
  }

  // 内圈与外圈金边
  for (const [rr, lw] of [[39.8, 2.4], [46.6, 2.2]]) {
    circ(ctx, 0, 0, rr); ctx.strokeStyle = INK; ctx.lineWidth = lw + 1.0; ctx.stroke();
    circ(ctx, 0, 0, rr); ctx.strokeStyle = GOLD; ctx.lineWidth = lw * 0.62; ctx.stroke();
  }

  // 外圈 16 瓣右旋重彩火焰/浪花/厚莲瓣（基部贴合金圈外沿）
  const altMap: Record<FiveElement, string[]> = {
    metal: ['#c83420', '#dca438'],
    wood: ['#c83420', '#3b9a66'],
    water: ['#2174a8', '#5cc8f0'],
    fire: ['#c83420', '#f09a28'],
    earth: ['#8a5528', '#c8943c'],
  };
  const el5: FiveElement = isFive(el) ? el : 'metal';
  const cols = altMap[el5];
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * TAU;
    const bx = Math.sin(a) * 46.8, by = -Math.cos(a) * 46.8;
    const c = cols[i % 2];
    if (el5 === 'water') {
      petal(ctx, bx, by, a + 0.28, 5.4, 5.8, 2.2, c, INK, 0.8);
    } else if (el5 === 'earth') {
      petal(ctx, bx, by, a + 0.12, 5.2, 6.6, 0.4, c, INK, 0.85);
    } else {
      flameTongue(ctx, bx, by, a + 0.16, 5.5, 5.4, 2.3, c, INK, 0.8);
    }
  }

  // 8 颗金色莲苞宝饰 + 内沿连珠纹
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU + Math.PI / 8;
    const px = Math.sin(a) * 43.4, py = -Math.cos(a) * 43.4;
    circ(ctx, px, py, 2.3); fs(ctx, GOLD, INK, 0.7);
    circ(ctx, px, py, 0.95); fs(ctx, P.fl2, null, 0);
  }
  goldBeads(ctx, 0, 0, 40.4, 32, 0.65, GOLD_HI);

  ctx.restore();
}

/** 石窟尖顶舟形大背光 + 金色圆头光 */
function drawBoatMandorla(ctx: CanvasRenderingContext2D, P: PalA): void {
  const pathBoat = (): void => {
    ctx.beginPath();
    ctx.moveTo(-20, 30);
    ctx.bezierCurveTo(-32, 15, -30, -22, 0, -43.0);
    ctx.bezierCurveTo(30, -22, 32, 15, 20, 30);
    ctx.quadraticCurveTo(0, 34.5, -20, 30);
    ctx.closePath();
  };
  pathBoat();
  fs(ctx, linGrad(ctx, -26, -40, 26, 32, [[0, mixColor(P.mandOut, '#ffffff', 0.1)], [1, P.mandOut]]), INK, 1.3);
  ctx.save(); pathBoat(); ctx.clip();
  mottle(ctx, 0, -4, 30, 36, 701, ['#e8c46a', '#4b2c16', '#7fa6b5'], 90, 0.16);
  ctx.restore();

  ctx.beginPath();
  ctx.moveTo(-16.5, 27.5);
  ctx.bezierCurveTo(-26.5, 14, -24.8, -19, 0, -37.6);
  ctx.bezierCurveTo(24.8, -19, 26.5, 14, 16.5, 27.5);
  ctx.quadraticCurveTo(0, 31, -16.5, 27.5);
  ctx.closePath();
  fs(ctx, radGrad(ctx, 0, -20, 4, 0, -4, 33, [[0, mixColor(P.mandIn, '#fff4d2', 0.28)], [0.65, P.mandIn], [1, mixColor(P.mandIn, P.mandOut, 0.5)]]), GOLD_HI, 1.5);

  const L0 = [-15.8, 25.5], L1 = [-25, 13], L2 = [-23.4, -17], L3 = [0, -35.5];
  for (let i = 0; i < 9; i++) {
    const p = cubicPt(L0, L1, L2, L3, i / 8.6);
    circ(ctx, p[0], p[1], 0.95); fs(ctx, GOLD_HI, INK, 0.35);
    circ(ctx, -p[0], p[1], 0.95); fs(ctx, GOLD_HI, INK, 0.35);
  }

  circ(ctx, 0, -21, 15.6);
  fs(ctx, radGrad(ctx, -3, -24, 2, 0, -21, 16, [[0, '#fff3c4'], [0.6, '#ebc35f'], [1, '#c5922f']]), INK, 1.0);
  circ(ctx, 0, -21, 12.6); ctx.strokeStyle = '#b63824'; ctx.lineWidth = 1.1; ctx.stroke();
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * TAU;
    circ(ctx, Math.cos(a) * 14.1, -21 + Math.sin(a) * 14.1, 0.65);
    fs(ctx, '#b63824', null, 0);
  }
}

/** 风化磐石 + 仰莲刻纹须弥座 */
function drawPedestalA(ctx: CanvasRenderingContext2D, wide: number): void {
  poly(ctx, [[-26, 36.5], [-28, 44.5], [28, 44.5], [26, 36.5]]);
  fs(ctx, linGrad(ctx, 0, 36.5, 0, 44.5, [[0, '#9c815d'], [1, '#6b543a']]), INK, 1.2);
  for (let i = -2; i <= 2; i++) {
    petal(ctx, i * 9.6, 43.6, 0, 5.6, 6.4, 0, i % 2 ? '#c9ab78' : '#b59664', INK, 0.8);
    lineSeg(ctx, i * 9.6 + 4.8, 38.2, i * 9.6 + 4.8, 44.2, rgba(INK, 0.45), 0.7);
  }
  oval(ctx, 0, 36.2, 27.5 * wide, 4.8); fs(ctx, '#b1966e', INK, 1.2);
  ctx.save(); oval(ctx, 0, 36.2, 27.5 * wide, 4.8); ctx.clip();
  poly(ctx, [[-28, 35], [-8, 33], [4, 36], [18, 33.5], [28, 37], [28, 41], [-28, 41]]); fs(ctx, '#c7ad84', null, 0);
  mottle(ctx, 0, 36, 26, 4.5, 883, ['#4e3b26', '#e5d2a8'], 30, 0.25);
  ctx.restore();
  drawRock(ctx, -25.5 * wide, 37.5, 0.48);
  drawRock(ctx, 25.5 * wide, 37.8, 0.44);
}

function armSeg(ctx: CanvasRenderingContext2D, sx: number, sy: number, ex: number, ey: number, wx: number, wy: number, skin: string, skinDk: string): void {
  limb(ctx, sx, sy, (sx + ex) / 2, (sy + ey) / 2, ex, ey, 8.0, 6.8, skin);
  limb(ctx, ex, ey, (ex + wx) / 2, (ey + wy) / 2, wx, wy, 6.8, 5.0, skin);
  lineSeg(ctx, ex + (wx - ex) * 0.2, ey + (wy - ey) * 0.2 + 1.4, wx, wy + 1.0, rgba(skinDk, 0.65), 1.5);
  const ax = sx + (ex - sx) * 0.55, ay = sy + (ey - sy) * 0.55;
  oval(ctx, ax, ay, 4.2, 2.1, Math.atan2(ey - sy, ex - sx) + Math.PI / 2); fs(ctx, GOLD, INK, 0.8);
  circ(ctx, wx, wy, 2.9); ctx.strokeStyle = GOLD; ctx.lineWidth = 1.7; ctx.stroke();
  ctx.beginPath(); ctx.arc(wx, wy, 2.9, 0, TAU); ctx.strokeStyle = INK; ctx.lineWidth = 0.5; ctx.stroke();
}

type Mudra = 'grip' | 'fearless' | 'cup' | 'down' | 'krodha';

function handA(ctx: CanvasRenderingContext2D, x: number, y: number, mode: Mudra, skin: string, skinDk: string): void {
  if (mode === 'grip') {
    rrect(ctx, x - 3.2, y - 3.0, 6.4, 6.0, 2.2); fs(ctx, skin, INK, 1.0);
    lineSeg(ctx, x - 1.2, y - 2, x - 1.2, y + 1.8, skinDk, 0.8);
    lineSeg(ctx, x + 1.0, y - 2, x + 1.0, y + 1.8, skinDk, 0.8);
  } else if (mode === 'fearless') {
    oval(ctx, x, y - 1.5, 3.7, 4.8); fs(ctx, skin, INK, 1.0);
    for (const dx of [-1.5, 0, 1.5]) lineSeg(ctx, x + dx, y - 5.2, x + dx, y - 1.8, skinDk, 0.75);
    lineSeg(ctx, x + (x < 0 ? 2.6 : -2.6), y - 1, x + (x < 0 ? 3.6 : -3.6), y - 3.2, skinDk, 1.3);
  } else if (mode === 'cup') {
    oval(ctx, x, y, 4.0, 2.5); fs(ctx, skin, INK, 1.0);
    lineSeg(ctx, x - 2.2, y - 0.4, x + 2.2, y - 0.4, skinDk, 0.8);
  } else if (mode === 'down') {
    oval(ctx, x, y + 1.8, 3.4, 4.2); fs(ctx, skin, INK, 1.0);
    for (const dx of [-1.5, 0, 1.5]) lineSeg(ctx, x + dx, y + 2.2, x + dx, y + 5.2, skinDk, 0.75);
  } else {
    rrect(ctx, x - 3.4, y - 2.4, 6.8, 5.6, 2.0); fs(ctx, skin, INK, 1.0);
    rrect(ctx, x - 1.1, y - 9.5, 2.4, 8.0, 1.1); fs(ctx, skin, INK, 0.95);
  }
}

function cintamani(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, c1: string, c2: string): void {
  circ(ctx, x, y, r + 1.8); ctx.strokeStyle = rgba(GOLD_HI, 0.55); ctx.lineWidth = 1.4; ctx.stroke();
  circ(ctx, x, y, r); fs(ctx, radGrad(ctx, x - r * 0.35, y - r * 0.35, 0.4, x, y, r, [[0, '#ffffff'], [0.45, c1], [1, c2]]), GOLD_DK, 0.9);
  petal(ctx, x - 2, y - r + 0.5, -0.35, 4.5, 2.6, -0.8, GOLD_HI, INK, 0.5);
  petal(ctx, x + 0.5, y - r + 0.5, 0.1, 5.2, 2.8, 0.4, GOLD_HI, INK, 0.5);
}

function drawBackArmsA(ctx: CanvasRenderingContext2D, el: FiveElement, P: PalA): void {
  // 左后臂（观者左侧）
  armSeg(ctx, -12, -8, -23, -15, -27, -23, P.skin, P.skinDk);
  if (el === 'metal') {
    drawVajra(ctx, -27, -24, -0.38, 0.88);
    handA(ctx, -27, -23, 'grip', P.skin, P.skinDk);
  } else if (el === 'wood') {
    drawWillow(ctx, -27, -22, -0.45);
    handA(ctx, -27, -23, 'grip', P.skin, P.skinDk);
  } else if (el === 'water') {
    drawBottle(ctx, -26, -20, -2.15, 1.0);
    handA(ctx, -26, -20, 'grip', P.skin, P.skinDk);
    tapered(ctx, [-36.8, -12.2], [-40, -8], [-41.5, -2], [-43.5, 4.5], 3.4, 1.6, '#6ccbf2', '#1b5d84', 0.7, 12);
    tapered(ctx, [-37, -11.8], [-39.8, -8], [-41.2, -2], [-43.2, 4.2], 1.2, 0.5, '#e8fcff', null, 0, 10);
    circ(ctx, -44.6, 8.6, 1.25); fs(ctx, '#6ccbf2', '#1b5d84', 0.55);
    circ(ctx, -45.5, 12.2, 0.85); fs(ctx, '#6ccbf2', null, 0);
  } else if (el === 'fire') {
    drawSword(ctx, -27, -22, -0.5, { flame: true, gem: '#ffcf58' });
    handA(ctx, -27, -23, 'grip', P.skin, P.skinDk);
  } else {
    handA(ctx, -27, -20, 'cup', P.skin, P.skinDk);
    drawRock(ctx, -28, -27, 1.12);
  }

  // 右后臂（观者右侧）
  armSeg(ctx, 12, -8, 23, -15, 27, -23, P.skin, P.skinDk);
  if (el === 'metal') {
    drawSword(ctx, 27, -22, 0.5, { gem: '#d63a28' });
    handA(ctx, 27, -23, 'grip', P.skin, P.skinDk);
  } else if (el === 'wood') {
    drawBottle(ctx, 27, -22, 0.22, 1.0);
    handA(ctx, 27, -23, 'grip', P.skin, P.skinDk);
    const m = rotAround(0, -14, 0.22);
    const mx = 27 + m[0], my = -22 + m[1];
    tapered(ctx, [mx, my], [mx + 1, my - 4], [mx, my - 8], [mx + 2, my - 11], 1.6, 0.9, '#4c8c4f', INK, 0.5, 6);
    petal(ctx, mx + 0.5, my - 5, -0.55, 8, 3.0, -1.2, '#67b36b', INK, 0.7);
    petal(ctx, mx + 1, my - 7, 0.55, 8, 2.8, 1.0, '#4b9b5c', INK, 0.7);
  } else if (el === 'water') {
    drawConch(ctx, 27, -21, 0.45, 1.05);
    handA(ctx, 27, -23, 'grip', P.skin, P.skinDk);
  } else if (el === 'fire') {
    drawFireWheel(ctx, 28, -27, 1.12);
    handA(ctx, 27, -23, 'grip', P.skin, P.skinDk);
  } else {
    handA(ctx, 27, -20, 'cup', P.skin, P.skinDk);
    drawMountainSeal(ctx, 28, -26, 1.12);
  }
}

function drawTorsoA(ctx: CanvasRenderingContext2D, el: FiveElement, P: PalA, wide: number): void {
  ctx.save(); ctx.scale(wide, 1);
  ctx.beginPath();
  ctx.moveTo(-10.5, 13);
  ctx.quadraticCurveTo(-14, 23, -17.5, 33.5);
  ctx.quadraticCurveTo(0, 36, 17.5, 33.5);
  ctx.quadraticCurveTo(14, 23, 10.5, 13);
  ctx.closePath();
  fs(ctx, linGrad(ctx, 0, 13, 0, 35, [[0, P.robe], [1, P.robeDk]]), INK, 1.2);
  ctx.save();
  ctx.clip();
  mottle(ctx, 0, 24, 16, 11, el === 'wood' ? 331 : 332, [P.robeDk, '#e8c46a'], 32, 0.18);
  ctx.restore();
  for (const fx of [-10, -5, 0, 5, 10]) {
    ctx.beginPath(); ctx.moveTo(fx * 0.8, 16.5);
    ctx.quadraticCurveTo(fx * 1.05, 25, fx * 1.4, 33.2);
    ctx.strokeStyle = rgba(INK, 0.55); ctx.lineWidth = 0.9; ctx.stroke();
  }
  ctx.beginPath(); ctx.moveTo(-17.2, 31.6); ctx.quadraticCurveTo(0, 34, 17.2, 31.6);
  ctx.strokeStyle = GOLD; ctx.lineWidth = 2.2; ctx.stroke();
  for (const fx of [-6.8, 6.8]) {
    oval(ctx, fx, 34.2, 4.3, 2.6); fs(ctx, P.skin, INK, 1.0);
    lineSeg(ctx, fx - 2, 34.8, fx + 2, 34.8, P.skinDk, 0.7);
  }
  rrect(ctx, -11.6, 12.2, 23.2, 3.8, 1.4); fs(ctx, GOLD, INK, 1.0);
  rrect(ctx, -2.8, 12.2, 5.6, 3.8, 0.8); fs(ctx, GOLD_HI, INK, 0.8);
  jewel(ctx, 0, 14.1, 1.1, P.gem);
  tapered(ctx, [-4, 15.5], [-5, 20], [-4.5, 23], [-5.5, 26], 2.2, 1.2, P.skinDk === P.robe ? GOLD : '#e7be5b', INK, 0.6);

  // 胸腹袒露
  ctx.beginPath();
  ctx.moveTo(-15.5, -9);
  ctx.bezierCurveTo(-16.5, -1, -12.5, 8, -10.8, 13);
  ctx.lineTo(10.8, 13);
  ctx.bezierCurveTo(12.5, 8, 16.5, -1, 15.5, -9);
  ctx.quadraticCurveTo(0, -12.5, -15.5, -9);
  ctx.closePath();
  fs(ctx, radGrad(ctx, -3, -5, 2, 0, 2, 20, [[0, mixColor(P.skin, '#ffffff', 0.16)], [0.7, P.skin], [1, P.skinDk]]), INK, 1.2);
  ctx.save(); ctx.clip();
  mottle(ctx, 0, 2, 14, 11, 915, [P.skinDk, '#fff8e8'], 30, 0.14);
  ctx.restore();
  ctx.beginPath();
  ctx.moveTo(-11, -6.5); ctx.quadraticCurveTo(-5, -4.5, -1.5, -6);
  ctx.moveTo(11, -6.5); ctx.quadraticCurveTo(5, -4.5, 1.5, -6);
  ctx.moveTo(-8, -1.5); ctx.quadraticCurveTo(-4, 1.2, 0, 0.5); ctx.quadraticCurveTo(4, 1.2, 8, -1.5);
  ctx.strokeStyle = rgba(P.skinDk, 0.8); ctx.lineWidth = 0.85; ctx.stroke();
  circ(ctx, 0, 8.5, 0.65); fs(ctx, P.skinDk, null, 0);

  // 金项圈 + 胸璎珞
  ctx.beginPath(); ctx.moveTo(-8.5, -9.5); ctx.quadraticCurveTo(0, -4.8, 8.5, -9.5);
  ctx.strokeStyle = INK; ctx.lineWidth = 3.2; ctx.stroke();
  ctx.strokeStyle = GOLD; ctx.lineWidth = 2.0; ctx.stroke();
  ctx.beginPath(); ctx.moveTo(-11, -8); ctx.quadraticCurveTo(0, 7, 11, -8);
  ctx.strokeStyle = INK; ctx.lineWidth = 2.8; ctx.stroke();
  ctx.strokeStyle = GOLD_HI; ctx.lineWidth = 1.5; ctx.stroke();
  for (let i = 1; i < 8; i++) {
    const t = i / 8, mt = 1 - t;
    const x = mt * mt * -11 + 2 * mt * t * 0 + t * t * 11;
    const y = mt * mt * -8 + 2 * mt * t * 7 + t * t * -8;
    circ(ctx, x, y, 1.05); fs(ctx, GOLD_HI, INK, 0.4);
  }
  jewel(ctx, 0, -0.5, 2.3, P.crownGem);
  ctx.restore();
}

function drawFrontArmsA(ctx: CanvasRenderingContext2D, el: FiveElement, P: PalA, wide: number): void {
  ctx.save(); ctx.scale(wide, 1);
  if (el === 'water') {
    armSeg(ctx, -13, -7, -21, 4, -20, 16, P.skin, P.skinDk);
    handA(ctx, -20, 16, 'down', P.skin, P.skinDk);
    lineSeg(ctx, -20, 21.5, -20.2, 25, '#6ccbf2', 1.4);
    circ(ctx, -20.3, 26.8, 1.15); fs(ctx, '#6ccbf2', '#1b5d84', 0.5);
  } else if (el === 'earth') {
    armSeg(ctx, -13.5, -7, -20.5, 9, -21, 25, P.skin, P.skinDk);
    handA(ctx, -21, 26, 'down', P.skin, P.skinDk);
  } else if (el === 'metal' || el === 'wood') {
    armSeg(ctx, -12.5, -7, -19.5, 6, -19, -1, P.skin, P.skinDk);
    if (el === 'wood') {
      handA(ctx, -19, -2, 'grip', P.skin, P.skinDk);
      drawTalisman(ctx, -20, -10.5, -0.1);
    } else {
      handA(ctx, -19, -4, 'fearless', P.skin, P.skinDk);
    }
  } else {
    armSeg(ctx, -12.5, -7, -19.5, 6, -19, -1, P.skin, P.skinDk);
    handA(ctx, -19, -4, 'krodha', P.skin, P.skinDk);
  }

  if (el === 'earth') {
    armSeg(ctx, 13.5, -7, 19.5, 6, 12.5, 11.5, P.skin, P.skinDk);
    handA(ctx, 12.5, 10.5, 'cup', P.skin, P.skinDk);
    rrect(ctx, 8.2, 3.5, 8.6, 7.2, 1); fs(ctx, GOLD, INK, 1.0);
    rrect(ctx, 9.8, 5, 5.4, 4.2, 0.5); fs(ctx, '#b53123', GOLD_HI, 0.6);
  } else if (el === 'wood') {
    armSeg(ctx, 12.5, -7, 19.5, 6, 19, -1, P.skin, P.skinDk);
    handA(ctx, 19, -4, 'fearless', P.skin, P.skinDk);
  } else if (el === 'fire') {
    armSeg(ctx, 12.5, -7, 19.5, 6, 19, -1, P.skin, P.skinDk);
    handA(ctx, 19, -4, 'fearless', P.skin, P.skinDk);
    petal(ctx, 19, -2.5, 0, 4.2, 2.8, 0, '#d63a20', null, 0);
  } else {
    armSeg(ctx, 12.5, -7, 19.5, 7, 13, 11.5, P.skin, P.skinDk);
    handA(ctx, 12.5, 10.5, 'cup', P.skin, P.skinDk);
    if (el === 'metal') cintamani(ctx, 12, 5.8, 3.4, '#fff0b8', '#e09c25');
    else {
      circ(ctx, 12, 6, 3.5); fs(ctx, radGrad(ctx, 11, 5, 0.4, 12, 6, 3.6, [[0, '#ffffff'], [0.5, '#7ad4f7'], [1, '#2479bd']]), GOLD_DK, 0.8);
    }
  }
  ctx.restore();
}

function hairBunBlue(ctx: CanvasRenderingContext2D, y: number, rx: number, ry: number, color: string): void {
  oval(ctx, 0, y, rx, ry); fs(ctx, color, INK, 1.0);
  for (const [dx, dy] of [[-3.5, 0.5], [0, -1.2], [3.5, 0.5], [-1.5, 2.2], [1.8, 2.2]]) {
    circ(ctx, dx, y + dy, 1.2); fs(ctx, mixColor(color, '#7ab2c4', 0.3), INK, 0.35);
  }
}

function crownThreeLeaf(ctx: CanvasRenderingContext2D, x: number, y: number, gemColor: string, s = 1): void {
  ctx.save(); ctx.translate(x, y); ctx.scale(s, s);
  petal(ctx, -5.8, 0.5, -0.42, 10.5, 6.2, -1.4, GOLD, INK, 0.9);
  petal(ctx, 5.8, 0.5, 0.42, 10.5, 6.2, 1.4, GOLD, INK, 0.9);
  petal(ctx, 0, 0, 0, 13.5, 7.4, 0, linGrad(ctx, 0, -13, 0, 2, [[0, GOLD_HI], [0.5, GOLD], [1, GOLD_DK]]), INK, 1.0);
  jewel(ctx, -6.5, -4.2, 1.05, gemColor);
  jewel(ctx, 6.5, -4.2, 1.05, gemColor);
  jewel(ctx, 0, -6.2, 1.6, gemColor);
  rrect(ctx, -9.2, -1.4, 18.4, 3.0, 1.2); fs(ctx, GOLD, INK, 0.9);
  ctx.restore();
}

function drawHeadA(ctx: CanvasRenderingContext2D, el: FiveElement, P: PalA): void {
  const style = P.style;
  if (el !== 'fire') {
    oval(ctx, 0, -25, 11.2, 11.5); fs(ctx, el === 'wood' || el === 'water' ? '#1d3f54' : '#2a211c', INK, 1.0);
  }
  rrect(ctx, -4.6, -12.5, 9.2, 6.5, 2); fs(ctx, P.skinDk, INK, 0.9);
  for (const sx of [-1, 1]) {
    oval(ctx, sx * 10.6, -19.5, 2.5, 5.4); fs(ctx, P.skin, INK, 0.95);
    ctx.beginPath(); ctx.arc(sx * 10.8, -14.5, 2.1, 0, TAU); ctx.strokeStyle = GOLD; ctx.lineWidth = 1.3; ctx.stroke();
  }
  const rw = el === 'earth' ? 11.2 : 10.3, rh = 11.6;
  oval(ctx, 0, -20.5, rw, rh);
  fs(ctx, radGrad(ctx, -3, -24, 2, 0, -20.5, 14, [[0, mixColor(P.skin, '#ffffff', 0.14)], [0.75, P.skin], [1, mixColor(P.skin, P.skinDk, 0.55)]]), INK, 1.15);

  if (style === 'wrath') {
    poly(ctx, [[0, -30], [1.5, -26.5], [0, -23.5], [-1.5, -26.5]]); fs(ctx, '#fff8e6', INK, 0.8);
    lineSeg(ctx, 0, -28.4, 0, -25.0, '#8f1d12', 1.1);
  } else {
    circ(ctx, 0, -24.2, 1.05); fs(ctx, '#fffdf4', GOLD_DK, 0.45);
  }

  if (style === 'fierce' || style === 'wrath') {
    poly(ctx, [[-1.3, -22.0], [-8.8, -26.5], [-9.2, -24.2], [-2.0, -20.6]]); fs(ctx, style === 'wrath' ? '#54120a' : '#211711', INK, 0.45);
    poly(ctx, [[1.3, -22.0], [8.8, -26.5], [9.2, -24.2], [2.0, -20.6]]); fs(ctx, style === 'wrath' ? '#54120a' : '#211711', INK, 0.45);
    lineSeg(ctx, -0.85, -24.4, -0.7, -22.4, rgba(P.skinDk, 0.95), 0.85);
    lineSeg(ctx, 0.85, -24.4, 0.7, -22.4, rgba(P.skinDk, 0.95), 0.85);
    for (const sx of [-1, 1]) {
      ctx.save(); ctx.translate(sx * 4.8, -19.9); ctx.rotate(sx * -0.24);
      oval(ctx, 0, 0, 2.8, 1.5); fs(ctx, style === 'wrath' ? '#f7e3b5' : '#f7f0e2', INK, 0.85);
      circ(ctx, -sx * 0.15, 0.05, 1.3); fs(ctx, style === 'wrath' ? '#c43a1c' : '#1b120c', INK, 0.4);
      if (style !== 'wrath') { circ(ctx, -sx * 0.15, 0.05, 0.75); fs(ctx, '#140d09', null, 0); }
      if (style === 'wrath') { circ(ctx, -sx * 0.15, 0.05, 0.6); fs(ctx, '#1a0b06', null, 0); }
      ctx.beginPath(); ctx.moveTo(-3.0, -0.1); ctx.quadraticCurveTo(0, -2.4, 3.0, -0.3);
      ctx.strokeStyle = INK; ctx.lineWidth = 1.35; ctx.stroke();
      ctx.restore();
    }
  } else {
    for (const sx of [-1, 1]) {
      tapered(ctx, [sx * 1.7, -22.8], [sx * 4.4, -25.2], [sx * 6.8, -25.3], [sx * 8.7, -23.5], 1.75, 0.45, '#2a221a', null, 0, 10);
      oval(ctx, sx * 4.7, -20.1, 1.25, 1.0); fs(ctx, '#2a1d15', null, 0);
      ctx.beginPath();
      ctx.moveTo(sx * 1.9, -20.0); ctx.quadraticCurveTo(sx * 4.8, -21.7, sx * 7.6, -20.2);
      ctx.strokeStyle = INK; ctx.lineWidth = 1.2; ctx.lineCap = 'round'; ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(sx * 2.4, -19.8); ctx.quadraticCurveTo(sx * 4.8, -18.9, sx * 7.0, -20.0);
      ctx.strokeStyle = rgba(P.skinDk, 0.85); ctx.lineWidth = 0.7; ctx.stroke();
    }
  }

  // 鼻梁与鼻准
  ctx.beginPath(); ctx.moveTo(0, -21.5); ctx.lineTo(-0.5, -16.5); ctx.quadraticCurveTo(0, -15.6, 1.4, -16.0);
  ctx.strokeStyle = rgba(P.skinDk, 0.95); ctx.lineWidth = 1.1; ctx.lineCap = 'round'; ctx.stroke();
  lineSeg(ctx, -1.8, -15.8, -1.2, -16.4, P.skinDk, 0.8); lineSeg(ctx, 2.0, -16.0, 1.6, -15.4, P.skinDk, 0.8);

  if (style === 'wrath') {
    oval(ctx, 0, -12.2, 3.9, 2.2); fs(ctx, '#4f110b', INK, 0.85);
    poly(ctx, [[-3.6, -11.0], [-2.6, -14.5], [-1.5, -11.0]]); fs(ctx, '#fff8e6', INK, 0.4);
    poly(ctx, [[3.6, -11.0], [2.6, -14.5], [1.5, -11.0]]); fs(ctx, '#fff8e6', INK, 0.4);
    ctx.beginPath(); ctx.moveTo(-2.6, -13.2); ctx.quadraticCurveTo(0, -14.0, 2.6, -13.2);
    ctx.strokeStyle = '#fff8e6'; ctx.lineWidth = 1.1; ctx.stroke();
  } else {
    ctx.beginPath(); ctx.moveTo(-2.3, -13.0); ctx.quadraticCurveTo(0, -12.1, 2.3, -13.0);
    ctx.strokeStyle = el === 'wood' ? '#7e261a' : '#8f3427'; ctx.lineWidth = 1.2; ctx.stroke();
  }
  if (style === 'fierce') {
    ctx.beginPath();
    ctx.moveTo(0, -13.6);
    ctx.bezierCurveTo(-2, -15.0, -4.6, -14.3, -6.3, -15.8);
    ctx.bezierCurveTo(-5.7, -13.0, -3.0, -12.1, 0, -12.7);
    ctx.bezierCurveTo(3.0, -12.1, 5.7, -13.0, 6.3, -15.8);
    ctx.bezierCurveTo(4.6, -14.3, 2, -15.0, 0, -13.6);
    ctx.closePath();
    fs(ctx, '#241a13', INK, 0.4);
    rrect(ctx, -1.9, -11.3, 3.8, 3.6, 1.2); fs(ctx, '#241a13', INK, 0.4);
  }

  // 冠饰与发髻
  if (el === 'metal') {
    oval(ctx, 0, -31, 7.2, 4.4); fs(ctx, '#261d18', INK, 1.0);
    crownThreeLeaf(ctx, 0, -27.5, P.crownGem, 1.0);
  } else if (el === 'wood') {
    hairBunBlue(ctx, -31.5, 7.4, 5.4, '#1c4356');
    crownThreeLeaf(ctx, 0, -27.8, '#2e9c6b', 0.85);
    tapered(ctx, [-10, -25], [-12.5, -19], [-12, -12], [-13.5, -6], 2.6, 1.6, '#2c7a8c', INK, 0.6);
    tapered(ctx, [10, -25], [12.5, -19], [12, -12], [13.5, -6], 2.6, 1.6, '#2c7a8c', INK, 0.6);
  } else if (el === 'water') {
    hairBunBlue(ctx, -31.8, 7.2, 5.8, '#1d425c');
    petal(ctx, -5.5, -27.5, -0.42, 8.5, 5.2, -1.0, GOLD, INK, 0.85);
    petal(ctx, 5.5, -27.5, 0.42, 8.5, 5.2, 1.0, GOLD, INK, 0.85);
    petal(ctx, 0, -28, 0, 11.5, 7.2, 0, linGrad(ctx, 0, -38, 0, -28, [[0, GOLD_HI], [1, GOLD]]), INK, 1.0);
    jewel(ctx, 0, -32, 1.7, P.crownGem);
    ctx.beginPath(); ctx.moveTo(-10.2, -26); ctx.quadraticCurveTo(0, -29.5, 10.2, -26);
    ctx.strokeStyle = GOLD; ctx.lineWidth = 2.4; ctx.stroke();
    tapered(ctx, [-10.5, -25], [-13, -18], [-12, -10], [-14, -3], 3.0, 1.8, GOLD, INK, 0.6);
    tapered(ctx, [10.5, -25], [13, -18], [12, -10], [14, -3], 3.0, 1.8, GOLD, INK, 0.6);
  } else if (el === 'fire') {
    const outerHair = [[-0.98, 14, -4], [-0.65, 18, -4.5], [-0.32, 21, -3.5], [0, 23, 3], [0.32, 21, 4], [0.65, 18, 4.5], [0.98, 14, 4]];
    for (const [ang, len, c] of outerHair) {
      flameTongue(ctx, Math.sin(ang) * 6, -28.5, ang, len, 7.2, c, '#9a2213', INK, 0.85);
    }
    const midHair = [[-0.72, 12, -3], [-0.4, 16, -3], [-0.1, 19, 3], [0.25, 16, 3.5], [0.6, 12.5, 3]];
    for (const [ang, len, c] of midHair) {
      flameTongue(ctx, Math.sin(ang) * 5, -29, ang, len, 5.8, c, '#e04c20', null, 0);
    }
    const coreHair = [[-0.35, 10, -2], [0.05, 14, 2.5], [0.38, 10, 2]];
    for (const [ang, len, c] of coreHair) {
      flameTongue(ctx, Math.sin(ang) * 3.5, -29.5, ang, len, 4.2, c, '#ffbf45', null, 0);
    }
    ctx.beginPath(); ctx.moveTo(-10.4, -25.5); ctx.quadraticCurveTo(0, -30.5, 10.4, -25.5);
    ctx.strokeStyle = INK; ctx.lineWidth = 4.0; ctx.stroke();
    ctx.strokeStyle = GOLD; ctx.lineWidth = 2.4; ctx.stroke();
    jewel(ctx, 0, -29.2, 2.0, '#ffcf58');
  } else {
    oval(ctx, 0, -31, 8.4, 5.2); fs(ctx, '#9e742d', INK, 1.0);
    for (const [dx, dy] of [[-4, -31], [0, -32.5], [4, -31], [-2, -29], [2, -29]]) {
      circ(ctx, dx, dy, 1.2); fs(ctx, '#caa14e', INK, 0.4);
    }
    crownThreeLeaf(ctx, 0, -27.5, P.crownGem, 1.08);
  }
}

/**
 * 神使本体：舟形背光 + 须弥座 + 四臂法器手印 + 袒胸裙甲 + 头面冠饰。
 * 在 `(cx, cy)` 处按 `unitPxScale(r)` 缩放绘制（已含 2× 超采样与外观显示倍率）。
 */
export function drawEnvoyArt(
  ctx: CanvasRenderingContext2D,
  cx: number, cy: number,
  r: number,
  el: Element,
): void {
  const el5: FiveElement = isFive(el) ? el : 'metal';
  const P = PAL_A[el5];
  const wide = el5 === 'earth' ? 1.15 : 1.0;
  ctx.save();
  ctx.translate(cx, cy);
  const s = unitPxScale(r);
  ctx.scale(s, s);
  ctx.lineJoin = 'round'; ctx.lineCap = 'round';

  drawBoatMandorla(ctx, P);
  drawPedestalA(ctx, wide);
  drawBackArmsA(ctx, el5, P);
  drawTorsoA(ctx, el5, P, wide);
  drawFrontArmsA(ctx, el5, P, wide);
  drawHeadA(ctx, el5, P);

  ctx.restore();
}
