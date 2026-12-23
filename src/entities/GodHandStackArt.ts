/**
 * 神之手 · 墨线切片堆叠美术与出手姿态（纯计算 + Canvas2D，不 import Phaser）
 *
 * 原理：把神之手的**水平横截面**按高度 z（腕底 0 → 中指指尖 96）切 28 层，
 * 每层横截面 + 侧面厚度带烘进同一张 2× 超采样图集；运行时用一个 Mesh 把各层四边形
 * 按投影矩阵摆出来（底→顶叠加），实现真正的 2.5D 体积与转向透视。
 *
 * 姿态约定（与 `.shot/mock-slice-stack.html` 预览一致）：
 *   · 常态：yaw = 0、roll = 0，手掌正面对镜头，只做 ±1.6px 的极缓呼吸浮动；
 *   · 出手：0.055s 冲顶（随机 yaw / roll + 朝目标方向前探）→ 0.075s 定势 → 阻尼回正，
 *     到 duration 末尾严格归零（角度 0、位移 0、缩放 1）；
 *   · 约 `spinChance` 概率改为整周腕花：总转角 ±360°（模 360° 等于 0），结束时同样正面朝上。
 *
 * 修改外观后同步把 `STACK_ART_VERSION` +1，避免旧纹理缓存不刷新。
 */
import { COLORS } from '../utils/colors';

const TAU = Math.PI * 2;

/** 图集版本：截面形状、俯角或超采样倍数变化时递增 */
export const STACK_ART_VERSION = 'v4';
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
  /** 出手动作总时长（秒）：倾斜蓄势 → 顺势拍击 → 收势回正 */
  durationNormal: 0.86,
  durationEnraged: 0.56,
  /** 拍击阶段分界（占 duration 比例）：0~0.2 倾斜蓄势，0.2~0.33 拍下，0.33 落掌命中 */
  slapTiltRatio: 0.2,
  slapHitRatio: 0.33,
  /** 随机倾斜幅度范围（度） */
  yawMinDeg: 22,
  yawMaxDeg: 40,
  rollMinDeg: 15,
  rollMaxDeg: 32,
  /** 倾斜蓄势时向后收腕的距离（像素）与前倾抬手高度 */
  windupPullBack: 7,
  windupLift: 5,
  /** 拍击落点：沿目标方向的推出倍率（乘基准距离）与向下砸的位移（像素） */
  slapPushMul: 2.4,
  slapDropY: 16,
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
} as const;

const HAND_COL = { top: '#fff8e1', wall: '#f2dcb2', ink: 'rgba(26,18,8,0.88)' };
/** 烘焙进图集的参数：改动后必须递增 STACK_ART_VERSION */
const FINGER_TAPER = 0.24;
const INK_LINE_W = 1.0;
const WALL_INK_W = 0.95;
const WALL_INK = 'rgba(26,18,8,0.80)';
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

const HALO_COLORS = ['#ffd54f', '#4dd0e1', '#64b5f6', '#ce93d8', '#ff8a65', '#81c784'];

/**
 * 五彩神光：六团五行/虹彩色柔光绕中心排布，`lighter` 叠加交融成斑斓光雾。
 * 烘成一张静态纹理，运行时靠 `halo.rotation` 缓慢旋转实现流转，拍击时放大提亮。
 */
export function drawStackHalo(ctx: CanvasRenderingContext2D, width: number, height: number): void {
  const cx = width / 2, cy = height / 2;
  const rMax = Math.min(width, height) * 0.5;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < HALO_COLORS.length; i++) {
    const a = (i / HALO_COLORS.length) * TAU;
    const bx = cx + Math.cos(a) * rMax * 0.36;
    const by = cy + Math.sin(a) * rMax * 0.36;
    const br = rMax * 0.62;
    const g = ctx.createRadialGradient(bx, by, 0, bx, by, br);
    g.addColorStop(0, hexToRgba(HALO_COLORS[i], 0.34));
    g.addColorStop(0.45, hexToRgba(HALO_COLORS[i], 0.16));
    g.addColorStop(1, hexToRgba(HALO_COLORS[i], 0));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(bx, by, br, 0, TAU);
    ctx.fill();
  }
  // 中心留一点柔和暖白，避免掌底颜色太杂
  const core = ctx.createRadialGradient(cx, cy, 0, cx, cy, rMax * 0.55);
  core.addColorStop(0, 'rgba(255, 246, 214, 0.12)');
  core.addColorStop(1, 'rgba(255, 246, 214, 0)');
  ctx.fillStyle = core;
  ctx.beginPath();
  ctx.arc(cx, cy, rMax * 0.55, 0, TAU);
  ctx.fill();
  ctx.restore();
}

/** 拍击冲击环：一圈柔边彩色光带（落掌瞬间向外扩散淡出） */
export function drawSlapRing(ctx: CanvasRenderingContext2D, width: number, height: number): void {
  const cx = width / 2, cy = height / 2;
  const r = Math.min(width, height) * 0.36;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const n = 12;
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * TAU;
    const col = HALO_COLORS[i % HALO_COLORS.length];
    ctx.beginPath();
    ctx.arc(cx, cy, r, a0 - 0.02, a0 + (TAU / n) + 0.03);
    ctx.strokeStyle = hexToRgba(col, 0.9);
    ctx.lineWidth = 11;
    ctx.shadowColor = col;
    ctx.shadowBlur = 12;
    ctx.stroke();
  }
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
  /** 拍击方向单位向量（倾斜蓄势阶段向后收腕用） */
  dirX: number;
  dirY: number;
}

function easeOutCubic(u: number): number {
  const v = 1 - u;
  return 1 - v * v * v;
}

function lerp01(u: number): number { return Math.max(0, Math.min(1, u)); }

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
 * 倾斜角包络：蓄势升到 1 → 拍下瞬间手腕回正到 0.18（掌拍下去时是摊开的，不歪着拍）
 * → 收势回到 0（带轻微回弹，末端严格 0）。
 */
export function attackTiltEnvelope(t: number, duration: number, tiltEndRatio: number, slapEndRatio: number): number {
  if (t <= 0 || t >= duration) return 0;
  const tTilt = duration * tiltEndRatio;
  const tSlap = duration * slapEndRatio;
  if (t < tTilt) return easeOutCubic(lerp01(t / tTilt));
  if (t < tSlap) {
    const u = lerp01((t - tTilt) / Math.max(1e-4, tSlap - tTilt));
    return lerp(1, 0.18, u * u);
  }
  const v = lerp01((t - tSlap) / Math.max(1e-4, duration - tSlap));
  return 0.18 * (1 - v) * (1 - v) * Math.cos(v * Math.PI * 2);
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
 * 三段节奏：倾斜蓄势（收腕后仰）→ 加速拍下（手腕转正 + 向目标推砸 + 下坠）→ 短暂压住 → 浮回正面。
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
  const eTilt = attackTiltEnvelope(t, g.duration, T.slapTiltRatio, T.slapHitRatio);
  const slap = attackSlapImpulse(t, g.duration, T.slapTiltRatio, T.slapHitRatio);

  // 蓄势姿态位置（向后收腕 + 略抬起）与拍击落点位置
  const wx = -g.dirX * T.windupPullBack;
  const wy = -g.dirY * T.windupPullBack - T.windupLift;

  let px = 0, py = 0;
  if (t < tTilt) {
    const u = easeOutCubic(lerp01(t / tTilt));
    px = wx * u; py = wy * u;
  } else if (t < tSlap) {
    const u = lerp01((t - tTilt) / Math.max(1e-4, tSlap - tTilt));
    const k = u * u; // 加速拍下，末段最快
    px = lerp(wx, g.slapX, k);
    py = lerp(wy, g.slapY, k);
  } else {
    // 命中后压住一小段（总时长 8%），再平滑收回原点
    const holdEnd = tSlap + g.duration * 0.08;
    if (t < holdEnd) {
      px = g.slapX; py = g.slapY;
    } else {
      const v = lerp01((t - holdEnd) / Math.max(1e-4, g.duration - holdEnd));
      const rem = 1 - easeOutCubic(v);
      px = g.slapX * rem;
      py = g.slapY * rem;
    }
  }

  out.yawDeg = g.yawPeakDeg * eTilt;
  out.rollDeg = g.rollPeakDeg * eTilt;
  out.lungeX = px;
  out.lungeY = py;
  out.scaleMul = 1 + T.scaleBoost * Math.max(0, eTilt) + T.slapScaleBoost * slap;
  out.heightMul = 1 - T.heightSquash * Math.max(0, eTilt) - T.slapSquash * slap;
  out.slap = slap;

  if (g.spinTotalDeg !== 0) {
    // 整周腕花在下拍前转完一圈（模 360° 等于 0），接着顺势拍下
    const su = clamp01(t / Math.max(1e-4, tSlap));
    out.rollDeg += g.spinTotalDeg * easeOutCubic(su);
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
  const yawPeakDeg = side * lerp(T.yawMinDeg, T.yawMaxDeg, rng());
  const rollSign = rng() < 0.75 ? side : -side;
  const rollPeakDeg = rollSign * lerp(T.rollMinDeg, T.rollMaxDeg, rng());
  // 木行（旋镰环绕）更适合整周腕花；其余行按概率触发
  const spinChance = element === 'wood' ? Math.max(0.4, T.spinChance) : T.spinChance;
  const isSpin = rng() < spinChance;
  const spinTotalDeg = isSpin ? (rng() < 0.5 ? -1 : 1) * 360 : 0;

  const len = Math.hypot(targetDx, targetDy);
  const ux = len > 1 ? targetDx / len : 0;
  const uy = len > 1 ? targetDy / len : 1;
  const baseDist = lerp(T.windupPullBack, T.windupPullBack + 9, rng()) * (enraged ? 1.12 : 1);
  const slapDist = T.slapPushMul * baseDist;
  const dropMul = enraged ? 1.15 : 1;

  return {
    duration: enraged ? T.durationEnraged : T.durationNormal,
    yawPeakDeg: isSpin ? yawPeakDeg * 0.7 : yawPeakDeg,
    rollPeakDeg: isSpin ? rollPeakDeg * 0.5 : rollPeakDeg,
    spinTotalDeg,
    dirX: ux,
    dirY: uy,
    slapX: ux * slapDist,
    slapY: uy * slapDist + T.slapDropY * dropMul,
  };
}

/** 墨线颜色常量导出给烘焙处核对（防误改） */
export const STACK_INK_RGB = INK_RGB;
export const STACK_GOLD_HEX = COLORS.TEXT_GOLD;
