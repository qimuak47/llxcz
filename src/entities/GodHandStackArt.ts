/**
 * 神之手 · 墨线切片堆叠美术与出手姿态（纯计算 + Canvas2D，不 import Phaser）
 *
 * 原理：把神之手的**水平横截面**按高度 z（腕底 0 → 中指指尖 96）切 28 层，
 * 每层横截面 + 侧面厚度带烘进同一张 2× 超采样图集；运行时用一个 Mesh 把各层四边形
 * 按投影矩阵摆出来（底→顶叠加），实现真正的 2.5D 体积与转向透视。
 *
 * 姿态约定（与 `.shot/mock-slice-stack.html` 预览一致）：
 *   · 常态：yaw = 0、roll = 0，手掌正面对镜头，只做 ±1.6px 的极缓呼吸浮动；
 *   · 出手：倾斜蓄势（统一 dir 轴收腕+掌朝 dir）→ 沿 dir 弧线挥下并保持倾斜 → 落掌跟进压住 → 平滑回正，
 *     到 duration 末尾严格归零（角度 0、位移 0、缩放 1）；
 *   · 约 `spinChance` 概率改为整周腕花：总转角 ±360°（模 360° 等于 0），结束时同样正面朝上。
 *
 * 修改外观后同步把 `STACK_ART_VERSION` +1，避免旧纹理缓存不刷新。
 */
import { COLORS } from '../utils/colors';

const TAU = Math.PI * 2;

/** 图集版本：截面形状、俯角或超采样倍数变化时递增 */
export const STACK_ART_VERSION = 'v7';
export const STACK_ATLAS_KEY = `godhand/stack-atlas-${STACK_ART_VERSION}`;
export const STACK_HALO_KEY = `godhand/stack-halo-${STACK_ART_VERSION}`;
export const STACK_SLAP_RING_KEY = `godhand/stack-slap-ring-${STACK_ART_VERSION}`;

export const STACK_LAYERS = 28;
export const STACK_Z_MAX = 96;
/** 烘焙图集所用的固定俯角（度）。运行时不改俯角，改俯角必须重烘图集 */
export const STACK_PITCH_DEG = 32;
export const STACK_CELL_W = 128;
export const STACK_CELL_H = 62;
export const STACK_ATLAS_COLS = 6;
/** 法印独占图集最后一格（第 28 号格）；UV 只取中间正方形区域 */
export const STACK_SIGIL_CELL = STACK_LAYERS;
export const STACK_SIGIL_UV_SIZE = 64;
/** 每格在图集里留的像素余量（2× 烘焙像素），防止线性采样串到相邻格 */
const CELL_PAD_PX = 1;

/** 全部可调参数集中在这里，运行时只读、改完即生效（俯角除外） */
export const HAND_STACK_TUNING = {
  /** 常态整体缩放：32° 俯角下 1.1 时轮廓高约 105px（与旧立绘体量接近，碰撞圆直径 100） */
  baseScale: 1.1,
  /** 常态视觉中心相对 (this.x, this.y) 的纵向偏移 */
  centerOffsetY: 2,
  /** 常态呼吸浮动幅度（设计像素）与周期（秒） */
  bobAmp: 1.6,
  bobSeconds: 2.6,
  /** 出手动作总时长（秒）：倾斜蓄势 → 沿倾斜方向顺势拍击（命中） → 跟进压住 → 平滑回正 */
  durationNormal: 0.86,
  durationEnraged: 0.56,
  /** 拍击阶段分界（占 duration 比例）：0~0.24 倾斜蓄势，0.24~0.45 沿倾斜轴挥下，0.45 落掌命中 */
  slapTiltRatio: 0.24,
  slapHitRatio: 0.45,
  /** 命中后的顺势跟进/压住段比例（0.45~0.59），随后进入平滑收势 */
  slapHoldRatio: 0.14,
  /** 拍击瞬间保留的倾斜比例：0.94 表示基本保持倾斜劈下去，绝不在拍前回正（旧值 0.18 是割裂根因） */
  slapTiltKeepRatio: 0.94,
  /** 命中跟进段手腕顺势多转出的比例（相对蓄势峰值倾斜角） */
  slapFollowTiltRatio: 1.08,
  /** 随机倾斜幅度范围（度） */
  yawMinDeg: 24,
  yawMaxDeg: 38,
  rollMinDeg: 18,
  rollMaxDeg: 32,
  /** 倾斜蓄势沿拍击反方向收腕的距离（像素）与微抬高度（像素） */
  windupPullBack: 13,
  windupLift: 6,
  /** 拍击位移沿倾斜方向的基准倍率（乘蓄势距离） */
  slapPushMul: 2.8,
  /** 挥拍弧线外弯程度（相对挥拍弦长的比例）与命中后沿原方向跟进位移比例 */
  slapArcBend: 0.32,
  slapFollowThrough: 0.18,
  /** 倾斜与拍击冲击的缩放表现 */
  scaleBoost: 0.045,
  heightSquash: 0.04,
  slapScaleBoost: 0.08,
  slapSquash: 0.14,
  /** 整周腕花概率与角度 */
  spinChance: 0.22,
  spinSecondsRatio: 0.85,
  /** 掌心法印在模型坐标里的位置与半径 */
  sigilX: 1.5,
  sigilZ: 38,
  sigilSurfaceY: 16.5,
  sigilRadius: 15,
  /** 五彩霞光显示直径（像素，直接作为每帧 setScale 的基准，不会被覆盖）、常态缩放与拍击膨胀倍率 */
  haloDisplaySize: 236,
  haloBaseScale: 1,
  /** 淡金法轮慢转速度（弧度/秒）与拍击命中时的额外放大比例 */
  haloSpinSpeed: 0.85,
  haloSlapScaleBoost: 0.6,
  /** 拍击扩散暖金冲击环的基准直径与扩散倍率 */
  slapWaveSize: 250,
} as const;

const HAND_COL = { top: '#fff8e1', wall: '#f2dcb2', ink: 'rgba(26,18,8,1)' }; // 第三批 #13：切片外轮廓墨线加深约 15%
/** 烘焙进图集的参数：改动后必须递增 STACK_ART_VERSION */
const FINGER_TAPER = 0.24;
const INK_LINE_W = 1.0;
const WALL_INK_W = 0.95;
const WALL_INK = 'rgba(26,18,8,0.92)'; // 第三批 #13：侧壁墨线同步加深 15%
const WALL_MUL = 1.25;
const SIGIL_COL = { line: '#ffd54f', spoke: '#ff8f00' };
const INK_RGB = { r: 26, g: 18, b: 8 };

export type StackPoint = [number, number];
export interface StackIsland {
  pts: StackPoint[];
  fill: string;
  wall: string;
}
export interface HandSlice {
  z: number;
  islands: StackIsland[];
}

function ellipsePoly(cx: number, cy: number, rx: number, ry: number, n = 32): StackPoint[] {
  const pts: StackPoint[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU;
    pts.push([cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]);
  }
  return pts;
}

function superPoly(cx: number, cy: number, rx: number, ry: number, p = 2.7, n = 44): StackPoint[] {
  const pts: StackPoint[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU;
    const ca = Math.cos(a), sa = Math.sin(a);
    pts.push([
      cx + Math.sign(ca) * Math.pow(Math.abs(ca), 2 / p) * rx,
      cy + Math.sign(sa) * Math.pow(Math.abs(sa), 2 / p) * ry,
    ]);
  }
  return pts;
}

function clamp01(v: number): number { return Math.max(0, Math.min(1, v)); }
function lerp(a: number, b: number, t: number): number { return a + (b - a) * t; }

function tipFactor(z: number, zEnd: number, tipLen: number): number {
  const t = clamp01((z - (zEnd - tipLen)) / tipLen) * 0.95;
  return Math.sqrt(1 - t * t);
}

/** 横截面模型：z = 0 腕底 → 96 中指指尖（单位：设计像素）。32° 俯角 + 指尖收窄，正面读得出五指张开 */
export function handSliceAt(z: number): HandSlice {
  const islands: StackIsland[] = [];
  if (z <= 56) {
    if (z <= 12) {
      const t = z / 12;
      islands.push({ pts: superPoly(0, 0, lerp(22, 27, t), lerp(14, 17, t), 2.5), fill: HAND_COL.top, wall: HAND_COL.wall });
    } else {
      const t = (z - 12) / 44;
      const cap = z > 51 ? Math.sqrt(Math.max(0.35, 1 - Math.pow((z - 51) / 5.5, 2) * 0.5)) : 1;
      islands.push({ pts: superPoly(1.5, 0, lerp(33, 38.5, t), lerp(17.5, 18.5, t) * cap, 2.7), fill: HAND_COL.top, wall: HAND_COL.wall });
    }
  }
  const finger = (zStart: number, zEnd: number, x0: number, x1: number, y: number, rx: number, ry: number, tipLen: number): void => {
    if (z < zStart || z > zEnd) return;
    const t = (z - zStart) / (zEnd - zStart);
    const f = tipFactor(z, zEnd, tipLen);
    // 沿指长收窄，避免叠出来像等粗圆柱管
    const curRx = lerp(rx, rx * (1 - FINGER_TAPER * 0.9), t) * f;
    const curRy = lerp(ry, ry * (1 - FINGER_TAPER * 0.6), t) * f;
    islands.push({ pts: ellipsePoly(lerp(x0, x1, t), y, curRx, curRy, 26), fill: HAND_COL.top, wall: HAND_COL.wall });
  };
  finger(21, 69, -31, -45, 4, 9.8, 8.8, 7.5);      // 拇指
  finger(48, 88, -21.5, -26.5, 1.5, 8.0, 9.0, 7);  // 食指
  finger(48, 96, 0, 0, 1, 8.6, 9.6, 7.5);          // 中指
  finger(48, 88, 21.5, 26.5, 1.5, 8.0, 9.0, 7);    // 无名指
  finger(34, 76, 34, 47, 3, 6.8, 7.4, 6.5);        // 小指
  return { z, islands };
}

export interface StackCellMeta {
  z: number;
  col: number;
  row: number;
  /** 已按图集尺寸归一化并内缩 1px 的 UV */
  u0: number; v0: number; u1: number; v1: number;
}

export function getStackAtlasSize(): { w: number; h: number; rows: number; ss: number } {
  const ss = 2;
  const rows = Math.ceil((STACK_LAYERS + 1) / STACK_ATLAS_COLS);
  return {
    w: STACK_ATLAS_COLS * STACK_CELL_W * ss,
    h: rows * STACK_CELL_H * ss,
    rows,
    ss,
  };
}

export function getStackCells(): StackCellMeta[] {
  const { w, h, ss } = getStackAtlasSize();
  const dz = STACK_Z_MAX / STACK_LAYERS;
  const cells: StackCellMeta[] = [];
  for (let k = 0; k <= STACK_LAYERS; k++) {
    const col = k % STACK_ATLAS_COLS;
    const row = Math.floor(k / STACK_ATLAS_COLS);
    const x0 = col * STACK_CELL_W * ss + CELL_PAD_PX;
    const y0 = row * STACK_CELL_H * ss + CELL_PAD_PX;
    const x1 = (col + 1) * STACK_CELL_W * ss - CELL_PAD_PX;
    const y1 = (row + 1) * STACK_CELL_H * ss - CELL_PAD_PX;
    cells.push({
      z: k * dz,
      col,
      row,
      u0: x0 / w, v0: y0 / h, u1: x1 / w, v1: y1 / h,
    });
  }
  return cells;
}

/** 法印格的正方形 UV（居中取 STACK_SIGIL_UV_SIZE × STACK_SIGIL_UV_SIZE 设计像素） */
export function getSigilUvRect(): { u0: number; v0: number; u1: number; v1: number } {
  const { w, h, ss } = getStackAtlasSize();
  const col = STACK_SIGIL_CELL % STACK_ATLAS_COLS;
  const row = Math.floor(STACK_SIGIL_CELL / STACK_ATLAS_COLS);
  const half = STACK_SIGIL_UV_SIZE * 0.5;
  const cx = col * STACK_CELL_W + STACK_CELL_W * 0.5;
  const cy = row * STACK_CELL_H + STACK_CELL_H * 0.5;
  return {
    u0: ((cx - half) * ss) / w,
    v0: ((cy - half) * ss) / h,
    u1: ((cx + half) * ss) / w,
    v1: ((cy + half) * ss) / h,
  };
}

function drawSliceCell(ctx: CanvasRenderingContext2D, slice: HandSlice, wall: number): void {
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  for (const isl of slice.islands) {
    // 侧面厚度带：连侧壁底边一起勾墨线 —— 否则整手外轮廓落在浅米色侧壁上，
    // 叠完会和宣纸底融成一块奶油色（静态页 B1/B2 对比实测）。顶面随后盖住内部线段，只留外底边。
    ctx.beginPath();
    isl.pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y + wall) : ctx.lineTo(x, y + wall)));
    ctx.closePath();
    ctx.fillStyle = isl.wall;
    ctx.fill();
    ctx.strokeStyle = WALL_INK;
    ctx.lineWidth = WALL_INK_W;
    ctx.stroke();
    // 顶面 + 墨线外框
    ctx.beginPath();
    isl.pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
    ctx.closePath();
    ctx.fillStyle = isl.fill;
    ctx.fill();
    ctx.strokeStyle = HAND_COL.ink;
    ctx.lineWidth = INK_LINE_W;
    ctx.stroke();
  }
}

function drawSigilCell(ctx: CanvasRenderingContext2D): void {
  // 画在正方形画布坐标里：直径 = STACK_SIGIL_UV_SIZE - 8，留出墨线抗锯齿边距
  const r = STACK_SIGIL_UV_SIZE * 0.5 - 2;
  ctx.lineJoin = 'round';
  ctx.strokeStyle = SIGIL_COL.line;
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, TAU);
  ctx.stroke();
  ctx.strokeStyle = SIGIL_COL.spoke;
  ctx.lineWidth = 1.5;
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * r * 0.2, Math.sin(a) * r * 0.2);
    ctx.lineTo(Math.cos(a) * r * 0.86, Math.sin(a) * r * 0.86);
    ctx.stroke();
  }
  ctx.fillStyle = SIGIL_COL.line;
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.24, 0, TAU);
  ctx.fill();
}

/** 把 28 层横截面 + 1 个法印画进图集画布（ctx 原点为画布左上角） */
export function drawStackAtlas(ctx: CanvasRenderingContext2D, _width: number, _height: number): void {
  const { ss } = getStackAtlasSize();
  const cells = getStackCells();
  const phi = (STACK_PITCH_DEG * Math.PI) / 180;
  const dz = STACK_Z_MAX / STACK_LAYERS;
  // 侧面厚度：屏幕侧壁高度 ≈ 层间距，既不留缝又不压成黑条纹
  const wall = dz * (Math.cos(phi) / Math.sin(phi)) * WALL_MUL;

  for (let k = 0; k < STACK_LAYERS; k++) {
    const c = cells[k];
    ctx.save();
    ctx.translate((c.col * STACK_CELL_W + STACK_CELL_W / 2) * ss, (c.row * STACK_CELL_H + STACK_CELL_H / 2) * ss);
    ctx.scale(ss, ss);
    drawSliceCell(ctx, handSliceAt(c.z), wall);
    ctx.restore();
  }
  // 最后一格：法印（注意 UV 取的是正方形，画圆必须用等比圆，不能按 128×62 拉椭圆）
  const sc = cells[STACK_SIGIL_CELL];
  ctx.save();
  ctx.translate((sc.col * STACK_CELL_W + STACK_CELL_W / 2) * ss, (sc.row * STACK_CELL_H + STACK_CELL_H / 2) * ss);
  ctx.scale(ss, ss);
  drawSigilCell(ctx);
  ctx.restore();
}

/** 法轮外圈五枚极小五行色符文点的矿物低饱和配色（金木水火土） */
const HALO_RUNE_COLORS = ['#e8c468', '#6fa87c', '#5f8fb5', '#cf5b45', '#c49858'];
const HALO_GOLD = 'rgba(232,196,104,0.55)';
const HALO_INK = 'rgba(26,18,8,0.34)';

/**
 * 淡金墨线法轮（第三批 #13）：
 * - 不再用高饱和五彩扇面与加色柔光，改用 source-over 正常混合的「墨线勾底 + 淡金覆面」法轮，
 *   放在亮宣纸上金线依然干净、不洗白；
 * - 外圈等距 5 枚极小的五行色符文点（墨底小金圈 + 矿物色芯 + 中心刻点），随法轮慢转，
 *   保留五行点缀而不再像彩虹摩天轮；手掌几何与旋转机制完全不改。
 */
export function drawStackHalo(ctx: CanvasRenderingContext2D, width: number, height: number): void {
  const cx = width / 2, cy = height / 2;
  const rMax = Math.min(width, height) * 0.5;
  ctx.save();

  // 极淡暖金底晕：只为把金线从亮地面微微托起来，不叠白
  const g = ctx.createRadialGradient(cx, cy, rMax * 0.2, cx, cy, rMax * 0.96);
  g.addColorStop(0, 'rgba(232,196,104,0.05)');
  g.addColorStop(0.75, 'rgba(232,196,104,0.08)');
  g.addColorStop(1, 'rgba(232,196,104,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(cx, cy, rMax * 0.96, 0, TAU);
  ctx.fill();

  const strokeCircle = (r: number, lw: number) => {
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, TAU);
    ctx.strokeStyle = HALO_INK;
    ctx.lineWidth = lw + 1.4;
    ctx.stroke();
    ctx.strokeStyle = HALO_GOLD;
    ctx.lineWidth = lw;
    ctx.stroke();
  };

  // 法轮外辋双环与内毂双环
  strokeCircle(rMax * 0.92, 1.5);
  strokeCircle(rMax * 0.80, 1.0);
  strokeCircle(rMax * 0.32, 1.2);
  strokeCircle(rMax * 0.22, 0.9);

  // 8 根辐条（墨底金面）与辐辋端点小金珠
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU;
    const x0 = cx + Math.cos(a) * rMax * 0.32, y0 = cy + Math.sin(a) * rMax * 0.32;
    const x1 = cx + Math.cos(a) * rMax * 0.80, y1 = cy + Math.sin(a) * rMax * 0.80;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.strokeStyle = HALO_INK;
    ctx.lineWidth = 2.8;
    ctx.stroke();
    ctx.strokeStyle = HALO_GOLD;
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x1, y1, 2.1, 0, TAU);
    ctx.fillStyle = HALO_GOLD;
    ctx.fill();
  }

  // 轮缘内一圈细刻点，增加法相法器的精密感（极淡，不成彩色扇面）
  ctx.fillStyle = 'rgba(232,196,104,0.42)';
  for (let i = 0; i < 32; i++) {
    const a = (i / 32) * TAU + 0.05;
    ctx.beginPath();
    ctx.arc(cx + Math.cos(a) * rMax * 0.56, cy + Math.sin(a) * rMax * 0.56, 0.95, 0, TAU);
    ctx.fill();
  }

  // 外圈等距 5 枚极小的五行色符文点（代替五个大色扇）
  for (let i = 0; i < 5; i++) {
    const a = -Math.PI / 2 + (i / 5) * TAU;
    const rx = cx + Math.cos(a) * rMax * 0.86, ry = cy + Math.sin(a) * rMax * 0.86;
    ctx.beginPath();
    ctx.arc(rx, ry, 5.2, 0, TAU);
    ctx.fillStyle = 'rgba(20,14,6,0.62)';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(rx, ry, 3.3, 0, TAU);
    ctx.fillStyle = hexToRgba(HALO_RUNE_COLORS[i], 0.88);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(rx, ry, 1.05, 0, TAU);
    ctx.fillStyle = 'rgba(26,18,8,0.78)';
    ctx.fill();
  }

  ctx.restore();
}

/** 拍击冲击环：暖金铜色冲击环（落掌瞬间向外扩散淡出；第三批 #13 去五彩，收进墨金主色） */
export function drawSlapRing(ctx: CanvasRenderingContext2D, width: number, height: number): void {
  const cx = width / 2, cy = height / 2;
  const r = Math.min(width, height) * 0.36;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  // 外层柔金晕
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, TAU);
  ctx.strokeStyle = 'rgba(232,196,104,0.32)';
  ctx.lineWidth = 20;
  ctx.shadowColor = 'rgba(232,196,104,0.7)';
  ctx.shadowBlur = 14;
  ctx.stroke();
  // 主金环 + 内亮金细线
  ctx.shadowBlur = 8;
  ctx.strokeStyle = 'rgba(226,178,86,0.85)';
  ctx.lineWidth = 7;
  ctx.stroke();
  ctx.shadowBlur = 0;
  ctx.strokeStyle = 'rgba(255,232,170,0.75)';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.restore();
}

function hexToRgba(hex: string, alpha: number): string {
  const v = parseInt(hex.slice(1), 16);
  return `rgba(${(v >> 16) & 255},${(v >> 8) & 255},${v & 255},${alpha})`;
}

/**
 * 计算 yaw = 0 时所有切片四边形包围盒中心（模型投影坐标，单位：设计像素）。
 * 运行时把每层偏移减去它，手掌的视觉中心就落在 (0, 0)，不会因为随机倾斜而整体跑偏。
 */
export function computeRestCenter(): { cx: number; cy: number } {
  const phi = (STACK_PITCH_DEG * Math.PI) / 180;
  const sinP = Math.sin(phi), cosP = Math.cos(phi);
  const dz = STACK_Z_MAX / STACK_LAYERS;
  // 用截面多边形实际顶点而不是整格边界求中心，避免格内空白把中心拉偏
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (let k = 0; k < STACK_LAYERS; k++) {
    const z = k * dz;
    const s = handSliceAt(z);
    for (const isl of s.islands) {
      for (const [px, py] of isl.pts) {
        const sx = px;
        const sy = py * sinP - z * cosP;
        if (sx < minX) minX = sx;
        if (sx > maxX) maxX = sx;
        if (sy < minY) minY = sy;
        if (sy > maxY) maxY = sy;
      }
    }
  }
  return { cx: (minX + maxX) * 0.5, cy: (minY + maxY) * 0.5 };
}

/** 一次出手动作的随机参数（生成一次，播放时只读） */
export interface HandGesture {
  duration: number;
  yawPeakDeg: number;
  rollPeakDeg: number;
  /** 整周旋转总角度（0 表示不做整周腕花，±360 表示一圈） */
  spinTotalDeg: number;
  /** 拍击命中时的位移（沿目标方向推出 + 向下砸） */
  slapX: number;
  slapY: number;
  /** 拍击方向单位向量 = 倾斜顺势方向（蓄势收腕、挥拍弧线、命中跟进全部共用这个轴） */
  dirX: number;
  dirY: number;
  /** 挥拍弧线外弯左右侧（±1），让轨迹呈顺手弧线而非直线折返 */
  arcSide: number;
}

function easeOutCubic(u: number): number {
  const v = 1 - u;
  return 1 - v * v * v;
}

function lerp01(u: number): number { return Math.max(0, Math.min(1, u)); }

function smoothstep(u: number): number {
  const v = lerp01(u);
  return v * v * (3 - 2 * v);
}

function easeInOutSine(u: number): number {
  return 0.5 - 0.5 * Math.cos(Math.PI * lerp01(u));
}

function easeInOutCubic(u: number): number {
  const v = lerp01(u);
  return v < 0.5 ? 4 * v * v * v : 1 - Math.pow(-2 * v + 2, 3) / 2;
}

/**
 * 拍击冲击包络（0 → 1 → 0）：0~tTilt 为 0，tTilt~tSlap 加速升到 1（正在拍下），
 * 命中后快速衰减回 0。驱动光晕暴涨与挤压感。
 */
export function attackSlapImpulse(t: number, duration: number, tiltEndRatio: number, slapEndRatio: number): number {
  if (t <= 0 || t >= duration) return 0;
  const tTilt = duration * tiltEndRatio;
  const tSlap = duration * slapEndRatio;
  if (t < tTilt) return 0;
  if (t < tSlap) {
    const u = lerp01((t - tTilt) / Math.max(1e-4, tSlap - tTilt));
    return u * u;
  }
  const v = lerp01((t - tSlap) / Math.max(1e-4, duration * 0.32));
  return (1 - v) * (1 - v);
}

/**
 * 倾斜角包络（四段全部 C¹ 平滑相接，各段交界处斜率为 0，末端严格 0）：
 * 0 → 1（蓄势倾斜到位） → 1 → slapTiltKeepRatio（挥拍全程保持倾斜，不回正）
 * → slapFollowTiltRatio（命中后顺势再带一点腕力） → 0（停稳后平滑回正）。
 */
export function attackTiltEnvelope(t: number, duration: number, tiltEndRatio: number, slapEndRatio: number): number {
  if (t <= 0 || t >= duration) return 0;
  const T = HAND_STACK_TUNING;
  const tTilt = duration * tiltEndRatio;
  const tSlap = duration * slapEndRatio;
  const tHold = Math.min(duration * 0.92, tSlap + duration * T.slapHoldRatio);
  if (t < tTilt) return easeInOutSine(t / tTilt);
  if (t < tSlap) {
    const u = lerp01((t - tTilt) / Math.max(1e-4, tSlap - tTilt));
    return lerp(1, T.slapTiltKeepRatio, smoothstep(u));
  }
  if (t < tHold) {
    const u = lerp01((t - tSlap) / Math.max(1e-4, tHold - tSlap));
    return lerp(T.slapTiltKeepRatio, T.slapFollowTiltRatio, easeOutCubic(u));
  }
  const v = lerp01((t - tHold) / Math.max(1e-4, duration - tHold));
  return T.slapFollowTiltRatio * (1 - easeInOutSine(v));
}

export interface HandPoseState {
  yawDeg: number;
  rollDeg: number;
  lungeX: number;
  lungeY: number;
  scaleMul: number;
  heightMul: number;
  /** 拍击冲击强度 0~1（驱动五彩光晕与挤压） */
  slap: number;
}

/**
 * 求 t 秒时的瞬时姿态（纯函数，不写状态）。
 * 顺势逻辑：蓄势收腕方向 = -拍击方向；挥拍沿二次贝塞尔弧线加速到落点，倾斜全程保持；
 * 命中后沿原方向继续跟进一小段减速停住，再从该停点平滑收回正面 —— 没有任何「先转正再拍」。
 */
export function sampleHandPose(g: HandGesture | null, t: number, out: HandPoseState): HandPoseState {
  const T = HAND_STACK_TUNING;
  out.yawDeg = 0;
  out.rollDeg = 0;
  out.lungeX = 0;
  out.lungeY = 0;
  out.scaleMul = 1;
  out.heightMul = 1;
  out.slap = 0;
  if (!g || t <= 0 || t >= g.duration) return out;

  const tTilt = g.duration * T.slapTiltRatio;
  const tSlap = g.duration * T.slapHitRatio;
  const holdEnd = Math.min(g.duration * 0.92, tSlap + g.duration * T.slapHoldRatio);
  const eTilt = attackTiltEnvelope(t, g.duration, T.slapTiltRatio, T.slapHitRatio);
  const slap = attackSlapImpulse(t, g.duration, T.slapTiltRatio, T.slapHitRatio);

  // 蓄势起点：沿拍击反方向收腕并微抬
  const wx = -g.dirX * T.windupPullBack;
  const wy = -g.dirY * T.windupPullBack - T.windupLift;
  // 命中点 → 跟进终点：严格沿拍击单位方向 dir 继续推进 followThrough 比例
  const slapDist = Math.hypot(g.slapX, g.slapY);
  const fx = g.slapX + g.dirX * slapDist * T.slapFollowThrough;
  const fy = g.slapY + g.dirY * slapDist * T.slapFollowThrough;

  let px = 0, py = 0;
  if (t < tTilt) {
    const k = easeInOutSine(t / tTilt);
    px = wx * k; py = wy * k;
  } else if (t < tSlap) {
    // 二次贝塞尔弧线：P0 = 蓄势点，P2 = 落点，控制点向挥拍外侧弯出弧
    const u = lerp01((t - tTilt) / Math.max(1e-4, tSlap - tTilt));
    const s = u * u; // 起步斜率 0（接住蓄势末速），末端加速命中
    const cdx = g.slapX - wx, cdy = g.slapY - wy;
    const clen = Math.hypot(cdx, cdy) || 1;
    const bow = clen * T.slapArcBend * g.arcSide;
    const cx = (wx + g.slapX) * 0.5 + (-cdy / clen) * bow;
    const cy = (wy + g.slapY) * 0.5 + (cdx / clen) * bow;
    const om = 1 - s;
    px = om * om * wx + 2 * om * s * cx + s * s * g.slapX;
    py = om * om * wy + 2 * om * s * cy + s * s * g.slapY;
  } else if (t < holdEnd) {
    const v = lerp01((t - tSlap) / Math.max(1e-4, holdEnd - tSlap));
    const k = easeOutCubic(v); // 沿同一方向继续推出并减速停住（落掌压住）
    px = lerp(g.slapX, fx, k);
    py = lerp(g.slapY, fy, k);
  } else {
    const v = lerp01((t - holdEnd) / Math.max(1e-4, g.duration - holdEnd));
    const rem = 1 - easeInOutSine(v); // 斜率两端为 0，平滑收势回原点
    px = fx * rem;
    py = fy * rem;
  }

  out.yawDeg = g.yawPeakDeg * eTilt;
  out.rollDeg = g.rollPeakDeg * eTilt;
  out.lungeX = px;
  out.lungeY = py;
  out.scaleMul = 1 + T.scaleBoost * Math.max(0, eTilt) + T.slapScaleBoost * slap;
  out.heightMul = 1 - T.heightSquash * Math.max(0, eTilt) - T.slapSquash * slap;
  out.slap = slap;

  if (g.spinTotalDeg !== 0) {
    // 整周腕花在落掌前转完一圈（模 360° = 0），easeInOutCubic 末端速度归零，顺势接落掌
    const su = clamp01(t / Math.max(1e-4, tSlap));
    out.rollDeg += g.spinTotalDeg * easeInOutCubic(su);
  }
  return out;
}

/** 随机生成一次出手参数。纯函数，rng 可注入便于测试 */
export function createHandGesture(
  rng: () => number,
  targetDx: number,
  targetDy: number,
  enraged: boolean,
  element: string,
): HandGesture {
  const T = HAND_STACK_TUNING;
  const side = rng() < 0.5 ? -1 : 1;

  // 统一顺势轴：目标大方向 + 左右随机偏角得到「倾斜拍击方向」dir，
  // 由它反推 yaw 与 roll 的正负，保证手掌朝向拍击方向、手腕倾侧也指向拍击方向。
  const targetAng = Math.atan2(targetDy, targetDx);
  const swingAng = targetAng + side * lerp(0.28, 0.78, rng());
  const dirX = Math.cos(swingAng);
  const dirY = Math.sin(swingAng);

  // 模型中手掌法线水平投影 x ≈ -sin(yaw)：故 yaw 取 dirX 反号，掌面才朝向 dir 一侧
  const yawMag = lerp(T.yawMinDeg, T.yawMaxDeg, Math.min(1, Math.abs(dirX) * 0.85 + rng() * 0.35));
  const yawPeakDeg = (dirX >= 0 ? -1 : 1) * yawMag;
  // roll > 0 屏幕顺时针转，手腕/指尖向 +X 倾：取与 dirX 同号，挥下时顺势继续同向转
  const rollPeakDeg = (dirX >= 0 ? 1 : -1) * lerp(T.rollMinDeg, T.rollMaxDeg, rng());

  // 木行（旋镰环绕）更适合整周腕花；其余行按概率触发
  const spinChance = element === 'wood' ? Math.max(0.4, T.spinChance) : T.spinChance;
  const isSpin = rng() < spinChance;
  const spinTotalDeg = isSpin ? (rng() < 0.5 ? -1 : 1) * 360 : 0;

  const baseDist = lerp(T.windupPullBack, T.windupPullBack + 8, rng()) * (enraged ? 1.1 : 1);
  const slapDist = T.slapPushMul * baseDist;

  return {
    duration: enraged ? T.durationEnraged : T.durationNormal,
    yawPeakDeg: isSpin ? yawPeakDeg * 0.78 : yawPeakDeg,
    rollPeakDeg: isSpin ? rollPeakDeg * 0.7 : rollPeakDeg,
    spinTotalDeg,
    dirX,
    dirY,
    arcSide: side,
    slapX: dirX * slapDist,
    slapY: dirY * slapDist,
  };
}

/** 墨线颜色常量导出给烘焙处核对（防误改） */
export const STACK_INK_RGB = INK_RGB;
export const STACK_GOLD_HEX = COLORS.TEXT_GOLD;
