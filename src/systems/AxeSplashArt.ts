/**
 * 杀伐之斧 · 进化溢出溅射 —— 纯 Canvas2D 绘制层（Phaser-free）。
 *
 * 与 `AxeSplashFx.ts` 的分工：
 * - 本文件只有「怎么画」，不碰 scene / 全局状态，可直接拿到静态 HTML 或 Node 里预览；
 * - `AxeSplashFx.ts` 负责 `bakeCanvasTexture` 超采样烘焙与 tween 节拍。
 *
 * 配色针对宣纸 `#ded5c2` 亮底设计：墨金描边 + 饱和金面 + 白金刃口，
 * 不走纯 ADD 泛白（亮纸底上加法混合会把金色洗成一片白）。
 */

export const AXE_SPLASH_ART_VERSION = 'v1';
/** 超采样倍数（手机 RENDER_SCALE=2 下刃口仍清晰，又不把 840² 烘成 1680² 吃显存） */
export const AXE_SPLASH_SS = 1.5;

export const AXE_SPLASH_DESIGN = {
  /** 斩阵法盘：外环半径 400，对应设计溅射半径 */
  sealSize: 840,
  sealRadius: 400,
  /** 新月金刃（竖构图：+X 为径向向外，Y 为切向弧长） */
  bladeW: 160,
  bladeH: 400,
  /** 中心爆闪 */
  flashSize: 200,
} as const;

const INK_GOLD = '#3d2806';
const DEEP_GOLD = '#c97a00';
const MID_GOLD = '#f5b81a';
const BRIGHT_GOLD = '#ffd54f';
const PALE_GOLD = '#fff3c4';
const EDGE_WHITE = '#fffdf2';

/** 归一化色值转 rgba 字符串 */
function rgba(hex: string, alpha: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
}

/** 圆心 (cx, cy)，过弦两端 (xChord, cy±halfChord) 且弧中点在 (midX, cy) 的圆弧采样点 */
function chordArcPoints(
  xChord: number, cy: number, halfChord: number, midX: number,
  fromTop: boolean, steps = 36,
): Array<{ x: number; y: number }> {
  const s = midX - xChord;
  const r = (s * s + halfChord * halfChord) / (2 * s);
  const cx = midX - r;
  const aTip = Math.atan2(halfChord, xChord - cx); // 正数（底端）
  const pts: Array<{ x: number; y: number }> = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const a = fromTop ? -aTip + 2 * aTip * t : aTip - 2 * aTip * t;
    pts.push({ x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r });
  }
  return pts;
}

/** 取一条弧的子段（t0..t1，0=顶端、1=底端） */
function subArc(
  pts: Array<{ x: number; y: number }>, t0: number, t1: number,
): Array<{ x: number; y: number }> {
  const out: Array<{ x: number; y: number }> = [];
  const n = 24;
  for (let i = 0; i <= n; i++) {
    const t = t0 + (t1 - t0) * (i / n);
    const f = t * (pts.length - 1);
    const i0 = Math.floor(f);
    const i1 = Math.min(pts.length - 1, i0 + 1);
    const k = f - i0;
    out.push({ x: pts[i0].x + (pts[i1].x - pts[i0].x) * k, y: pts[i0].y + (pts[i1].y - pts[i0].y) * k });
  }
  return out;
}

function tracePoly(ctx: CanvasRenderingContext2D, pts: Array<{ x: number; y: number }>): void {
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
}

/**
 * 长弧金刃（斧刃气浪）：凸刃朝 +X（径向向外），长弧沿切向展开约 348px。
 * 中段厚 44px、两端收成针尖；排成一圈时就是 8 道交错外扩的斧刃风暴。
 */
export function drawAxeCrescent(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  ctx.save();
  ctx.clearRect(0, 0, w, h);
  ctx.scale(w / AXE_SPLASH_DESIGN.bladeW, h / AXE_SPLASH_DESIGN.bladeH);

  const cy = 200;
  const xChord = 92;
  const halfChord = 176;
  const outerMid = 142;
  const innerMid = 98;

  const outer = chordArcPoints(xChord, cy, halfChord, outerMid, true);
  const innerBack = chordArcPoints(xChord, cy, halfChord, innerMid, false);
  const innerFwd = chordArcPoints(xChord, cy, halfChord, innerMid, true);
  const fullCrescent = outer.concat(innerBack);

  // 1) 外圈淡金晕
  const halo = ctx.createRadialGradient(112, cy, 10, 112, cy, 195);
  halo.addColorStop(0, rgba(BRIGHT_GOLD, 0.3));
  halo.addColorStop(0.65, rgba(BRIGHT_GOLD, 0.12));
  halo.addColorStop(1, rgba(BRIGHT_GOLD, 0));
  ctx.fillStyle = halo;
  ctx.fillRect(0, 0, 160, 400);

  // 2) 刃身主体：凹边深金 → 中段亮金 → 凸边白金
  const bodyGrad = ctx.createLinearGradient(88, cy, outerMid, cy);
  bodyGrad.addColorStop(0, DEEP_GOLD);
  bodyGrad.addColorStop(0.45, MID_GOLD);
  bodyGrad.addColorStop(0.85, BRIGHT_GOLD);
  bodyGrad.addColorStop(1, PALE_GOLD);
  tracePoly(ctx, fullCrescent);
  ctx.fillStyle = bodyGrad;
  ctx.fill();

  // 3) 内部细节
  ctx.save();
  ctx.clip();

  // 3a) 凸刃白金锋口
  tracePoly(ctx, subArc(outer, 0.04, 0.96));
  ctx.lineCap = 'round';
  ctx.strokeStyle = rgba(EDGE_WHITE, 0.94);
  ctx.lineWidth = 13;
  ctx.stroke();

  // 3b) 刃脊金筋线（深金 + 亮芯，中段粗两端细靠渐隐）
  tracePoly(ctx, subArc(chordArcPoints(xChord + 2, cy, halfChord * 0.94, innerMid + 15, true), 0.06, 0.94));
  ctx.strokeStyle = rgba(INK_GOLD, 0.4);
  ctx.lineWidth = 3.4;
  ctx.stroke();
  tracePoly(ctx, subArc(chordArcPoints(xChord + 3, cy, halfChord * 0.93, innerMid + 17, true), 0.12, 0.88));
  ctx.strokeStyle = rgba(PALE_GOLD, 0.8);
  ctx.lineWidth = 1.4;
  ctx.stroke();

  // 3c) 凹边暗金厚背
  tracePoly(ctx, innerFwd);
  ctx.strokeStyle = rgba(DEEP_GOLD, 0.9);
  ctx.lineWidth = 8;
  ctx.stroke();
  tracePoly(ctx, innerFwd);
  ctx.strokeStyle = rgba(INK_GOLD, 0.5);
  ctx.lineWidth = 2.6;
  ctx.stroke();

  ctx.restore();

  // 4) 墨金勾边
  tracePoly(ctx, fullCrescent);
  ctx.closePath();
  ctx.lineJoin = 'round';
  ctx.strokeStyle = rgba(INK_GOLD, 0.88);
  ctx.lineWidth = 3;
  ctx.stroke();

  ctx.restore();
}

/**
 * 金纹斩阵法盘：双金环 + 8 道放射斩裂纹 + 8 组外指金刃符。
 * 外环正好落在 r = sealRadius = 400，玩家能直接读出 400 溅射边界。
 */
export function drawAxeSplashSeal(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  ctx.save();
  ctx.clearRect(0, 0, w, h);
  ctx.translate(w / 2, h / 2);
  const k = Math.min(w, h) / AXE_SPLASH_DESIGN.sealSize;
  ctx.scale(k, k);

  // 1) 地面淡金晕染（很轻，不盖地板细节）
  const wash = ctx.createRadialGradient(0, 0, 30, 0, 0, 400);
  wash.addColorStop(0, rgba(BRIGHT_GOLD, 0.2));
  wash.addColorStop(0.65, rgba(BRIGHT_GOLD, 0.12));
  wash.addColorStop(1, rgba(BRIGHT_GOLD, 0.02));
  ctx.fillStyle = wash;
  ctx.beginPath();
  ctx.arc(0, 0, 400, 0, Math.PI * 2);
  ctx.fill();

  // 2) 8 道放射斩裂纹（折线三段，确定性偏移，墨金底 + 金芯）
  for (let i = 0; i < 8; i++) {
    const a = i * (Math.PI / 4) + 0.1;
    const jitter = (i % 2 === 0 ? 1 : -1) * 0.045;
    const pts = [
      { r: 118, off: 0 },
      { r: 205, off: jitter },
      { r: 292, off: -jitter * 0.8 },
      { r: 382, off: jitter * 0.5 },
    ].map(({ r, off }) => ({ x: Math.cos(a + off) * r, y: Math.sin(a + off) * r }));
    tracePoly(ctx, pts);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = rgba(INK_GOLD, 0.62);
    ctx.lineWidth = 6;
    ctx.stroke();
    tracePoly(ctx, pts);
    ctx.strokeStyle = rgba(BRIGHT_GOLD, 0.92);
    ctx.lineWidth = 2.4;
    ctx.stroke();
  }

  // 3) 内副环（r = 332）
  ctx.strokeStyle = rgba(INK_GOLD, 0.42);
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(0, 0, 332, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = rgba(MID_GOLD, 0.85);
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(0, 0, 332, 0, Math.PI * 2);
  ctx.stroke();

  // 4) 外环主金环（r = 400：墨金粗底 + 亮金主体）
  ctx.strokeStyle = rgba(INK_GOLD, 0.68);
  ctx.lineWidth = 9;
  ctx.beginPath();
  ctx.arc(0, 0, 400, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = rgba(BRIGHT_GOLD, 0.96);
  ctx.lineWidth = 4.8;
  ctx.beginPath();
  ctx.arc(0, 0, 400, 0, Math.PI * 2);
  ctx.stroke();

  // 5) 8 组断金刻印（在裂纹之间）：外指双折刃符 + 内珠
  for (let i = 0; i < 8; i++) {
    const a = i * (Math.PI / 4) + Math.PI / 8 + 0.1;
    ctx.save();
    ctx.rotate(a);
    // 外指人字刃（顶在 r=392，两翼退到 r=368、横向 ±20）
    ctx.beginPath();
    ctx.moveTo(392, 0);
    ctx.lineTo(368, -20);
    ctx.lineTo(372, -9);
    ctx.lineTo(382, 0);
    ctx.lineTo(372, 9);
    ctx.lineTo(368, 20);
    ctx.closePath();
    ctx.fillStyle = MID_GOLD;
    ctx.fill();
    ctx.strokeStyle = rgba(INK_GOLD, 0.8);
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = BRIGHT_GOLD;
    ctx.strokeStyle = rgba(INK_GOLD, 0.7);
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(354, 0, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  ctx.restore();
}

/** 中心八芒爆闪：白金核心 + 4 长 4 短星芒，半径 ≤ 100 设计像素 */
export function drawAxeSplashFlash(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  ctx.save();
  ctx.clearRect(0, 0, w, h);
  ctx.translate(w / 2, h / 2);
  const k = Math.min(w, h) / AXE_SPLASH_DESIGN.flashSize;
  ctx.scale(k, k);

  const glow = ctx.createRadialGradient(0, 0, 2, 0, 0, 96);
  glow.addColorStop(0, rgba(EDGE_WHITE, 0.96));
  glow.addColorStop(0.28, rgba(PALE_GOLD, 0.88));
  glow.addColorStop(0.6, rgba(BRIGHT_GOLD, 0.42));
  glow.addColorStop(1, rgba(BRIGHT_GOLD, 0));
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(0, 0, 96, 0, Math.PI * 2);
  ctx.fill();

  // 八芒星：4 长 4 短交替，腰部收窄
  ctx.beginPath();
  for (let i = 0; i < 16; i++) {
    const a = (i * Math.PI) / 8;
    const isTip = i % 2 === 0;
    const long = i % 4 === 0;
    const r = isTip ? (long ? 92 : 64) : 9;
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fillStyle = rgba(PALE_GOLD, 0.95);
  ctx.fill();
  ctx.strokeStyle = rgba(MID_GOLD, 0.85);
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = EDGE_WHITE;
  ctx.beginPath();
  ctx.arc(0, 0, 16, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}
