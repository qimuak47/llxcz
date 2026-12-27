/**
 * 荆棘缠藤 · 纯 Canvas2D 绘制层（Phaser-free）。
 *
 * 定位「铁棘刑笼 · 爆刺绞锁」：硬折角木质荆棘鞭 + 大弯钩骨白倒刺 + 地裂岩块 + 躯干绞索环。
 * 刻意不画绿叶、不画圆润藤蔓曲线、不画刻度法阵外环 —— 与「草根汲取」的细柔玉髓根网彻底分开。
 */

export const THORN_ART_VERSION = 'v1';
export const THORN_SS = 1.5;

export const THORN_DESIGN = {
  crackSize: 360,
  crackR: 164,
  briarW: 420,
  briarH: 200,
  briarRootX: 18,
  briarRootY: 100,
  briarLen: 384,
  /** 从鞭根 briarRootX 到末端最长鹰爪钩尖的水平投影总长（设计像素）：按它缩放保证钩尖不超过逻辑半径 */
  briarReachPx: 416,
  shockSize: 256,
  shockR: 120,
  coilW: 160,
  coilH: 110,
  coilRx: 62,
  coilRy: 34,
} as const;

const INK = '#1d1b12';
const BARK_DARK = '#3e4722';
const BARK_BODY = '#596830';
const BARK_RIDGE = '#a9b86a';
const THORN_AMBER = '#987024';
const THORN_BONE = '#f5e9bf';
const SOIL_DEEP = '#21170c';
const SOIL_TOP = '#7c6648';
const SOIL_SIDE = '#443521';
const SOIL_RIM = '#ab926e';

interface P { x: number; y: number }

function rgba(hex: string, a: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

function makeRnd(seed: number): () => number {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 硬折角折线的法向表（不平均法线，保留尖角，用切角拼接避免自交刺） */
function polyOffsets(pts: P[], halfW: (t: number) => number): { left: P[]; right: P[] } {
  const left: P[] = [], right: P[] = [];
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const prev = pts[Math.max(0, i - 1)], next = pts[Math.min(n - 1, i + 1)];
    const ang = Math.atan2(next.y - prev.y, next.x - prev.x) + Math.PI / 2;
    const hw = halfW(i / (n - 1));
    left.push({ x: pts[i].x + Math.cos(ang) * hw, y: pts[i].y + Math.sin(ang) * hw });
    right.push({ x: pts[i].x - Math.cos(ang) * hw, y: pts[i].y - Math.sin(ang) * hw });
  }
  return { left, right };
}

function fillRibbon(ctx: CanvasRenderingContext2D, pts: P[], wFn: (t: number) => number, fill: string | CanvasGradient): void {
  const { left, right } = polyOffsets(pts, (t) => wFn(t) * 0.5);
  ctx.beginPath();
  ctx.moveTo(left[0].x, left[0].y);
  for (let i = 1; i < left.length; i++) ctx.lineTo(left[i].x, left[i].y);
  for (let i = right.length - 1; i >= 0; i--) ctx.lineTo(right[i].x, right[i].y);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
}

function linePts(ctx: CanvasRenderingContext2D, pts: P[], color: string, width: number): void {
  ctx.beginPath();
  pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
  ctx.lineWidth = width;
  ctx.strokeStyle = color;
  ctx.stroke();
}

/**
 * 弯钩倒刺（局部 +X 为刺生长方向，尖端向 -Y 侧弯钩）：
 * 墨线勾边 + 琥珀根到骨白尖的渐变 + 内弧暗槽，读作带倒钩的硬刺而非等边三角。
 */
function hookThorn(ctx: CanvasRenderingContext2D, x: number, y: number, ang: number, len: number, baseW: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(ang);
  const curve = len * 0.34;
  ctx.beginPath();
  ctx.moveTo(-baseW * 0.55, 0.8);
  // 上缘（外弧，饱满）
  ctx.quadraticCurveTo(len * 0.42, -curve * 0.42 - baseW * 0.42, len, -curve);
  // 下缘（内弧，凹进去收钩）
  ctx.quadraticCurveTo(len * 0.36, -curve * 0.25 + baseW * 0.52, baseW * 0.55, 0.8);
  ctx.closePath();
  const g = ctx.createLinearGradient(0, 0, len, -curve);
  g.addColorStop(0, THORN_AMBER);
  g.addColorStop(0.46, '#e2c87e');
  g.addColorStop(1, THORN_BONE);
  ctx.fillStyle = g;
  ctx.fill();
  ctx.lineJoin = 'round';
  ctx.lineWidth = 1.9;
  ctx.strokeStyle = INK;
  ctx.stroke();
  // 骨白尖一小段高光
  ctx.beginPath();
  ctx.moveTo(len * 0.58, -curve * 0.5);
  ctx.lineTo(len * 0.92, -curve * 0.92);
  ctx.lineWidth = 1.3;
  ctx.strokeStyle = rgba('#fffbe6', 0.85);
  ctx.stroke();
  ctx.restore();
}

/** 在折线上按参数 t 取点与切向角 */
function samplePoly(pts: P[], t: number): { x: number; y: number; ang: number } {
  const scaled = t * (pts.length - 1);
  const i = Math.min(pts.length - 2, Math.floor(scaled));
  const f = scaled - i;
  const a = pts[i], b = pts[i + 1];
  return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, ang: Math.atan2(b.y - a.y, b.x - a.x) };
}

/** 3 个变体的折角控制点横向偏移（硬拐、不对称） */
const BRIAR_KINKS: number[][] = [
  [0, -15, 22, -26, 18, -20, 14, 0],
  [0, 18, -24, 14, -26, 22, -12, 0],
  [0, -12, -22, 24, -14, 26, -16, 0],
];

/**
 * 荆棘鞭：根部在左侧 (briarRootX, briarRootY)，向 +X 延伸，有效长 briarLen。
 * 结构：硬折角粗木鞭（无叶）+ 10 枚交错大弯钩倒刺 + 2 根短硬侧刺枝 + 末端鹰爪三钩。
 */
export function drawThornBriar(ctx: CanvasRenderingContext2D, w: number, h: number, variant: number): void {
  ctx.save();
  ctx.clearRect(0, 0, w, h);
  ctx.scale(w / THORN_DESIGN.briarW, h / THORN_DESIGN.briarH);
  ctx.lineJoin = 'miter';
  ctx.miterLimit = 4;

  const x0 = THORN_DESIGN.briarRootX, y0 = THORN_DESIGN.briarRootY;
  const L = THORN_DESIGN.briarLen;
  const ts = [0, 0.13, 0.27, 0.41, 0.56, 0.71, 0.86, 1.0];
  const kinks = BRIAR_KINKS[variant % 3];
  const pts: P[] = ts.map((t, i) => ({ x: x0 + L * t, y: y0 + kinks[i] }));

  // 木皮渐变：左深右略亮
  const barkGrad = ctx.createLinearGradient(x0, y0, x0 + L, y0);
  barkGrad.addColorStop(0, BARK_DARK);
  barkGrad.addColorStop(0.55, BARK_BODY);
  barkGrad.addColorStop(1, '#6b7c38');
  const wAt = (t: number) => 17 * Math.pow(1 - t, 0.85) + 2.6;

  // 主鞭墨底 + 木身
  fillRibbon(ctx, pts, (t) => wAt(t) + 3.8, INK);
  fillRibbon(ctx, pts, wAt, barkGrad);

  // 上棱受光窄带（沿折点向 -Y 侧偏置，硬折线高光强化棱角）
  const ridgePts = pts.map((p, i) => ({ x: p.x, y: p.y - wAt(i / (pts.length - 1)) * 0.23 }));
  linePts(ctx, ridgePts, rgba(BARK_RIDGE, 0.72), 2.4);

  // 树皮节疤小暗痕
  for (const t of [0.2, 0.38, 0.62, 0.78]) {
    const s = samplePoly(pts, t);
    ctx.save();
    ctx.translate(s.x, s.y);
    ctx.rotate(s.ang + 0.35);
    ctx.fillStyle = rgba('#2c3417', 0.75);
    ctx.fillRect(-2.5, -1.4, 5, 2.8);
    ctx.restore();
  }

  // 沿主鞭 10 枚大弯钩倒刺（左右交错、长短不齐）
  const thornT = [0.08, 0.155, 0.23, 0.31, 0.39, 0.47, 0.56, 0.64, 0.73, 0.82];
  thornT.forEach((t, k) => {
    const s = samplePoly(pts, t);
    const side = k % 2 === 0 ? 1 : -1;
    const dir = s.ang + side * (1.08 + (k % 3) * 0.12);
    const nx = Math.cos(s.ang + side * Math.PI / 2), ny = Math.sin(s.ang + side * Math.PI / 2);
    const surf = wAt(t) * 0.32;
    const len = (k % 3 === 0 ? 29 : k % 3 === 1 ? 23 : 26) - t * 5;
    hookThorn(ctx, s.x + nx * surf, s.y + ny * surf, dir, len, 10.8 - t * 2.2);
  });

  // 2 根硬折侧枝，末端带双倒钩（短而凶，不挂叶）
  for (const [bi, t0] of [[0, 0.33], [1, 0.63]] as const) {
    const s = samplePoly(pts, t0);
    const side = bi === 0 ? -1 : 1;
    const ba = s.ang + side * 0.95;
    const blen = 58 + bi * 10;
    const bpts: P[] = [
      { x: s.x, y: s.y },
      { x: s.x + Math.cos(ba - side * 0.22) * blen * 0.55, y: s.y + Math.sin(ba - side * 0.22) * blen * 0.55 },
      { x: s.x + Math.cos(ba + side * 0.15) * blen, y: s.y + Math.sin(ba + side * 0.15) * blen },
    ];
    fillRibbon(ctx, bpts, (t) => 9 * (1 - t) + 2, INK);
    fillRibbon(ctx, bpts, (t) => 6 * (1 - t) + 1.2, BARK_BODY);
    for (const tt of [0.42, 0.88]) {
      const bx = bpts[0].x + (bpts[2].x - bpts[0].x) * tt;
      const by = bpts[0].y + (bpts[2].y - bpts[0].y) * tt;
      hookThorn(ctx, bx, by, ba + (tt < 0.5 ? 1.1 : -0.9), 15, 6.5);
    }
  }

  // 末端鹰爪三钩（又长又弯，一眼是「钩爪」）
  const tip = samplePoly(pts, 1);
  const prev = samplePoly(pts, 0.97);
  const tipAng = Math.atan2(tip.y - prev.y, tip.x - prev.x);
  for (const [da, len] of [[-0.52, 31], [0.06, 40], [0.58, 29]] as const) {
    hookThorn(ctx, tip.x - Math.cos(tipAng) * 3, tip.y - Math.sin(tipAng) * 3, tipAng + da, len, 11);
  }

  ctx.restore();
}

/**
 * 地裂底盘：锯齿闪电裂沟 + 沿裂沟翻起的 3D 碎岩块（无圆环、无刻度）。
 */
export function drawThornCracks(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  ctx.save();
  ctx.clearRect(0, 0, w, h);
  ctx.scale(w / THORN_DESIGN.crackSize, h / THORN_DESIGN.crackSize);
  const C = THORN_DESIGN.crackSize / 2;
  const R = THORN_DESIGN.crackR;
  const rnd = makeRnd(0x2b71f3);

  // 土壤震松晕染
  const sg = ctx.createRadialGradient(C, C, 0, C, C, R);
  sg.addColorStop(0, rgba(SOIL_DEEP, 0.32));
  sg.addColorStop(0.7, rgba(SOIL_DEEP, 0.2));
  sg.addColorStop(1, rgba(SOIL_DEEP, 0));
  ctx.fillStyle = sg;
  ctx.fillRect(0, 0, 360, 360);

  interface Crack { pts: P[]; w0: number }
  const cracks: Crack[] = [];
  const nMain = 12;
  for (let i = 0; i < nMain; i++) {
    const a0 = (i / nMain) * Math.PI * 2 + (rnd() - 0.5) * 0.3;
    const maxR = R * (0.78 + rnd() * 0.2);
    let ang = a0;
    let cx = C + Math.cos(a0) * 12, cy = C + Math.sin(a0) * 12;
    const pts: P[] = [{ x: cx, y: cy }];
    const segs = 6;
    for (let k = 1; k <= segs; k++) {
      ang = a0 + (rnd() - 0.5) * 0.85; // 大幅折角 → 闪电状锯齿裂
      const segR = (maxR - 12) * (k / segs);
      // 直接沿折后角度推进但控制离圆心半径
      const targetR = 12 + segR;
      cx = pts[pts.length - 1].x + Math.cos(ang) * (maxR / segs);
      cy = pts[pts.length - 1].y + Math.sin(ang) * (maxR / segs);
      const d = Math.hypot(cx - C, cy - C);
      if (d > maxR) { cx = C + (cx - C) / d * maxR; cy = C + (cy - C) / d * maxR; }
      void targetR;
      pts.push({ x: cx, y: cy });
    }
    cracks.push({ pts, w0: i % 3 === 0 ? 8 : 5.5 });

    // 分支小裂沟
    const mid = pts[3];
    const ba = a0 + (i % 2 === 0 ? 0.62 : -0.62);
    cracks.push({
      pts: [
        { x: mid.x, y: mid.y },
        { x: mid.x + Math.cos(ba + 0.3) * 22, y: mid.y + Math.sin(ba + 0.3) * 22 },
        { x: mid.x + Math.cos(ba - 0.2) * 42, y: mid.y + Math.sin(ba - 0.2) * 42 },
      ],
      w0: 3.4,
    });
  }

  // 先画裂沟黑口（变宽三角带）
  for (const cr of cracks) {
    fillRibbon(ctx, cr.pts, (t) => cr.w0 * 1.25 * (1 - t * 0.92) + 0.6, rgba(SOIL_DEEP, 0.92));
  }
  // 裂口深处极淡木绿荧光（只有一线）
  for (const cr of cracks.slice(0, nMain)) {
    linePts(ctx, cr.pts.slice(0, 5), rgba('#93b849', 0.24), 1.3);
  }

  // 沿主裂沟摆 3D 翻土碎岩块：侧面 + 顶面 + 墨线
  for (let i = 0; i < 22; i++) {
    const cr = cracks[i % nMain];
    const t = 0.25 + rnd() * 0.68;
    const s = samplePoly(cr.pts, t);
    const side = i % 2 === 0 ? 1 : -1;
    const off = 7 + rnd() * 8;
    const rx = s.x + Math.cos(s.ang + side * Math.PI / 2) * off;
    const ry = s.y + Math.sin(s.ang + side * Math.PI / 2) * off;
    const rad = 4.5 + rnd() * 5.5;
    const poly: P[] = [];
    const nSide = 5;
    for (let j = 0; j < nSide; j++) {
      const a = (j / nSide) * Math.PI * 2 + rnd() * 0.4;
      const rr = rad * (0.75 + rnd() * 0.45);
      poly.push({ x: rx + Math.cos(a) * rr * 1.25, y: ry + Math.sin(a) * rr * 0.85 });
    }
    const trace = () => {
      ctx.beginPath();
      poly.forEach((p, j) => (j === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.closePath();
    };
    ctx.save();
    ctx.translate(1, 3.2);
    trace();
    ctx.fillStyle = SOIL_SIDE;
    ctx.fill();
    ctx.restore();
    trace();
    ctx.fillStyle = SOIL_TOP;
    ctx.fill();
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = rgba('#2a1f12', 0.85);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(poly[0].x, poly[0].y);
    ctx.lineTo(poly[1].x, poly[1].y);
    ctx.strokeStyle = rgba(SOIL_RIM, 0.65);
    ctx.lineWidth = 1.1;
    ctx.stroke();
  }
  ctx.restore();
}

/** 16 齿棘冠冲击环（外刺内尖的星刺环，一次性外爆用） */
export function drawThornShockRing(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  ctx.save();
  ctx.clearRect(0, 0, w, h);
  ctx.scale(w / THORN_DESIGN.shockSize, h / THORN_DESIGN.shockSize);
  const C = THORN_DESIGN.shockSize / 2;
  const R = THORN_DESIGN.shockR;
  const n = 16;
  ctx.beginPath();
  for (let i = 0; i < n * 4; i++) {
    const a = (i / (n * 4)) * Math.PI * 2;
    const phase = i % 4;
    const rr = phase === 2 ? R + 4 : phase === 0 ? R - 15 : R - 10;
    const px = C + Math.cos(a) * rr, py = C + Math.sin(a) * rr;
    if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fillStyle = rgba('#c8d98a', 0.42);
  ctx.fill();
  ctx.lineWidth = 4.2;
  ctx.strokeStyle = rgba('#fbf4d2', 0.95);
  ctx.stroke();

  // 外圈骨白尖刺三角（径向大尖）
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    ctx.save();
    ctx.translate(C + Math.cos(a) * (R - 16), C + Math.sin(a) * (R - 16));
    ctx.rotate(a);
    ctx.beginPath();
    ctx.moveTo(26, 0);
    ctx.lineTo(-4, -8);
    ctx.lineTo(-4, 8);
    ctx.closePath();
    ctx.fillStyle = THORN_BONE;
    ctx.fill();
    ctx.lineWidth = 1.8;
    ctx.strokeStyle = INK;
    ctx.stroke();
    ctx.restore();
  }
  ctx.restore();
}

/**
 * 躯干绞索刺环：双股编织木刺带（椭圆环）+ 14 根朝圆心内勾的倒刺。
 * 运行时叠 2–3 道在敌人躯干不同高度上，形成真正的圆筒刑笼。
 */
export function drawThornCoil(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  ctx.save();
  ctx.clearRect(0, 0, w, h);
  ctx.scale(w / THORN_DESIGN.coilW, h / THORN_DESIGN.coilH);
  const cx = THORN_DESIGN.coilW / 2, cy = THORN_DESIGN.coilH / 2;
  const rx = THORN_DESIGN.coilRx, ry = THORN_DESIGN.coilRy;

  const pts: P[] = [];
  const N = 64;
  for (let i = 0; i <= N; i++) {
    const a = (i / N) * Math.PI * 2;
    pts.push({ x: cx + Math.cos(a) * rx, y: cy + Math.sin(a) * ry });
  }
  fillRibbon(ctx, pts, () => 13, INK);
  fillRibbon(ctx, pts, () => 8.5, BARK_BODY);
  // 上侧高光细棱
  linePts(ctx, pts.map((p) => ({ x: p.x, y: p.y - 1.8 })), rgba(BARK_RIDGE, 0.75), 1.8);

  // 内勾倒刺：朝椭圆中心扎进去（按住敌人的躯干）
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2;
    const px = cx + Math.cos(a) * rx, py = cy + Math.sin(a) * ry;
    const inward = Math.atan2(cy - py, cx - px) + 0.26; // 略顺切向斜扎 → 螺旋勒紧感
    hookThorn(ctx, px, py, inward, i % 2 === 0 ? 14 : 11, 7.4);
  }
  // 外缘小倒刺增加毛糙剪影
  for (let i = 0; i < 10; i++) {
    const a = ((i + 0.5) / 10) * Math.PI * 2;
    const px = cx + Math.cos(a) * (rx + 3), py = cy + Math.sin(a) * (ry + 2);
    const outward = Math.atan2(py - cy, px - cx) - 0.4;
    hookThorn(ctx, px, py, outward, 8, 5);
  }
  ctx.restore();
}
