/**
 * 草根汲取 · 纯 Canvas2D 绘制层（Phaser-free）。
 *
 * 定位「腐土根网 · 聚灵归元」：精细分叉的地下根网 + 玉髓荧光 + 灵滴汇流，
 * 刻意不用叶片、不做刻度法阵、不做 8 条放射大藤，与「荆棘缠藤」的粗粝枯木倒刺彻底区分。
 *
 * 所有函数只依赖 CanvasRenderingContext2D 与设计尺寸，可直接进静态 HTML 预览。
 */

export const WOOD_DRAIN_ART_VERSION = 'v2';
export const WOOD_DRAIN_SS = 1.5;

export const DRAIN_DESIGN = {
  fieldSize: 320,
  fieldR: 144,
  heartSize: 96,
  ringSize: 256,
  ringR: 118,
  wispSize: 36,
} as const;

// 色板：苔绿 / 玉髓青（锚定 ELEMENT_COLORS.wood #66bb6a）+ 根皮褐绿
const MOSS_DEEP = '#2b5c33';
const MOSS_MID = '#4b8f49';
const SAP_JADE = '#7be07c';
const SAP_PALE = '#e6ffd0';
const ROOT_INK = '#1e301b';
const ROOT_BARK = '#496835';
const ROOT_LIGHT = '#84a95a';
const ROOT_HAIR = '#5f7f43';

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

interface P { x: number; y: number }

/** Catmull-Rom 平滑采样，让根须柔软弯曲（区别于荆棘的硬折角） */
function smoothPath(pts: P[], perSeg = 8): P[] {
  const out: P[] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(pts.length - 1, i + 2)];
    for (let j = 0; j < perSeg; j++) {
      const t = j / perSeg;
      const t2 = t * t, t3 = t2 * t;
      out.push({
        x: 0.5 * ((2 * p1.x) + (-p0.x + p2.x) * t + (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 + (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3),
        y: 0.5 * ((2 * p1.y) + (-p0.y + p2.y) * t + (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 + (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3),
      });
    }
  }
  out.push(pts[pts.length - 1]);
  return out;
}

/** 沿平滑采样点画变宽度圆头带状根条 */
function ribbon(
  ctx: CanvasRenderingContext2D, samples: P[], w0: number, w1: number,
  fill: string, offsetY = 0,
): void {
  if (samples.length < 2) return;
  const left: P[] = [], right: P[] = [];
  const n = samples.length;
  for (let i = 0; i < n; i++) {
    const a = samples[Math.max(0, i - 1)], b = samples[Math.min(n - 1, i + 1)];
    const ang = Math.atan2(b.y - a.y, b.x - a.x) + Math.PI / 2;
    const t = i / (n - 1);
    const half = (w0 + (w1 - w0) * t) * 0.5;
    left.push({ x: samples[i].x + Math.cos(ang) * half, y: samples[i].y + Math.sin(ang) * half + offsetY });
    right.push({ x: samples[i].x - Math.cos(ang) * half, y: samples[i].y - Math.sin(ang) * half + offsetY });
  }
  ctx.beginPath();
  ctx.moveTo(left[0].x, left[0].y);
  for (let i = 1; i < left.length; i++) ctx.lineTo(left[i].x, left[i].y);
  for (let i = right.length - 1; i >= 0; i--) ctx.lineTo(right[i].x, right[i].y);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
}

function strokeSmooth(ctx: CanvasRenderingContext2D, samples: P[], width: number, color: string): void {
  ctx.beginPath();
  samples.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
  ctx.lineWidth = width;
  ctx.strokeStyle = color;
  ctx.stroke();
}

/** 单根须：中心线 + 由粗到细多边形 */
function drawRootBranch(
  ctx: CanvasRenderingContext2D, ctrl: P[], w0: number, w1: number,
  glowSap: boolean,
): void {
  const pts = smoothPath(ctrl, 8);
  // 墨底 + 根皮体 + 上缘受光细棱
  ribbon(ctx, pts, w0 + 1.8, w1 + 0.8, ROOT_INK);
  ribbon(ctx, pts, w0, w1, ROOT_BARK);
  ribbon(ctx, pts, Math.max(0.6, w0 * 0.34), Math.max(0.4, w1 * 0.5), rgba(ROOT_LIGHT, 0.72), -w0 * 0.16);
  if (glowSap && w0 >= 3.2) {
    ctx.save();
    ctx.shadowColor = rgba(SAP_JADE, 0.85);
    ctx.shadowBlur = 5;
    strokeSmooth(ctx, pts, Math.max(1.1, w0 * 0.24), rgba(SAP_PALE, 0.78));
    ctx.restore();
  }
}

/**
 * 地面苔土：柔和沉积 + 苔斑 + 腐土气孔（无圆环硬边、无刻度）。
 * 绘制在 320×320 设计坐标内，逻辑半径 fieldR=144。
 */
export function drawDrainGround(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  ctx.save();
  ctx.clearRect(0, 0, w, h);
  ctx.scale(w / DRAIN_DESIGN.fieldSize, h / DRAIN_DESIGN.fieldSize);
  const C = DRAIN_DESIGN.fieldSize / 2;
  const R = DRAIN_DESIGN.fieldR;

  // 主径向沉积：边缘在 R 附近仍有约 0.12 浓度，外沿柔和散到 R+14
  const g = ctx.createRadialGradient(C, C, 0, C, C, R + 14);
  g.addColorStop(0, rgba(MOSS_DEEP, 0.26));
  g.addColorStop(0.42, rgba(MOSS_MID, 0.24));
  g.addColorStop(0.84, rgba(MOSS_MID, 0.15));
  g.addColorStop(0.94, rgba(MOSS_DEEP, 0.11));
  g.addColorStop(1, rgba(MOSS_DEEP, 0));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 320, 320);

  const rnd = makeRnd(0x771203);
  // 苔斑（柔光小团，让地面有斑块肌理而不是均匀绿饼）
  for (let i = 0; i < 22; i++) {
    const a = rnd() * Math.PI * 2;
    const r = Math.sqrt(rnd()) * R * 0.9;
    const bx = C + Math.cos(a) * r, by = C + Math.sin(a) * r;
    const br = 16 + rnd() * 28;
    const bg = ctx.createRadialGradient(bx, by, 0, bx, by, br);
    bg.addColorStop(0, rgba(i % 2 === 0 ? MOSS_MID : MOSS_DEEP, 0.2 + rnd() * 0.12));
    bg.addColorStop(1, rgba(MOSS_MID, 0));
    ctx.fillStyle = bg;
    ctx.fillRect(bx - br, by - br, br * 2, br * 2);
  }
  // 天然苔边：24 段断续错落的苔草弧线，标出领域半径但不构成几何法阵
  ctx.lineCap = 'round';
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2 + (rnd() - 0.5) * 0.05;
    const span = 0.13 + rnd() * 0.08;
    ctx.beginPath();
    ctx.arc(C, C, R - 1 + (rnd() - 0.5) * 3, a, a + span);
    ctx.lineWidth = 3.2 + rnd() * 2.8;
    ctx.strokeStyle = rgba(i % 3 === 0 ? MOSS_DEEP : MOSS_MID, 0.26 + rnd() * 0.1);
    ctx.stroke();
  }

  // 腐土气孔小点
  ctx.fillStyle = rgba('#20361f', 0.28);
  for (let i = 0; i < 46; i++) {
    const a = rnd() * Math.PI * 2;
    const r = (0.2 + Math.sqrt(rnd()) * 0.75) * R;
    ctx.beginPath();
    ctx.arc(C + Math.cos(a) * r, C + Math.sin(a) * r, 1.1 + rnd() * 1.3, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

interface RootWebSpec {
  mainPts: P[][];
  hairPts: P[][];
  nodes: P[];
}

const webCache: RootWebSpec[] = [];

function buildWeb(variant: number): RootWebSpec {
  if (webCache[variant]) return webCache[variant];
  const rnd = makeRnd(variant === 0 ? 0x51a2c9 : 0x93d14f);
  const C = DRAIN_DESIGN.fieldSize / 2;
  const R = DRAIN_DESIGN.fieldR * 0.94;
  const mainPts: P[][] = [];
  const hairPts: P[][] = [];
  const nodes: P[] = [];

  // 5 个错位的根簇种子，各自像树根一样蜿蜒分岔，不做中心向外放射
  const seedAngles = variant === 0 ? [0.2, 1.42, 2.65, 3.95, 5.15] : [0.85, 2.08, 3.3, 4.52, 5.75];
  for (let s = 0; s < seedAngles.length; s++) {
    const a0 = seedAngles[s];
    const rStart = 20 + rnd() * 14;
    const start: P = { x: C + Math.cos(a0) * rStart, y: C + Math.sin(a0) * rStart };
    // 切向大偏置：让主根横着爬过根网，而不是直指圆外
    let heading = a0 + (s % 2 === 0 ? 0.95 : -0.95) + (rnd() - 0.5) * 0.5;
    const ctrl: P[] = [start];
    let cur = { ...start };
    const steps = 7 + Math.floor(rnd() * 3);
    for (let k = 0; k < steps; k++) {
      // 朝外缓偏 + 随机游走，形成网状交织
      const toCenterAng = Math.atan2(cur.y - C, cur.x - C);
      const radialErr = Math.atan2(Math.sin(toCenterAng - heading), Math.cos(toCenterAng - heading));
      heading += radialErr * 0.24 + (rnd() - 0.5) * 0.85;
      const stepLen = 18 + rnd() * 14;
      cur = { x: cur.x + Math.cos(heading) * stepLen, y: cur.y + Math.sin(heading) * stepLen };
      // 收在 R 内
      const dx = cur.x - C, dy = cur.y - C;
      const d = Math.hypot(dx, dy);
      if (d > R) { cur.x = C + dx / d * R; cur.y = C + dy / d * R; }
      ctrl.push(cur);

      // 侧向须根（锐角 Y 分叉，长曲线 + 末梢细毛）
      if (k >= 1 && rnd() > 0.22) {
        const side = rnd() > 0.5 ? 1 : -1;
        let ha = heading + side * (0.55 + rnd() * 0.6);
        let hp = { ...cur };
        const hCtrl: P[] = [{ ...hp }];
        const hSteps = 2 + Math.floor(rnd() * 2);
        for (let m = 0; m < hSteps; m++) {
          ha += (rnd() - 0.5) * 0.7;
          hp = { x: hp.x + Math.cos(ha) * (11 + rnd() * 10), y: hp.y + Math.sin(ha) * (11 + rnd() * 10) };
          hCtrl.push(hp);
        }
        hairPts.push(hCtrl);
        nodes.push({ ...cur });
      }
    }
    mainPts.push(ctrl);
  }
  webCache[variant] = { mainPts, hairPts, nodes };
  return webCache[variant];
}

/** 根网（2 张互补变体，运行时错峰浮现，拼成完整地下根网） */
export function drawDrainRootWeb(ctx: CanvasRenderingContext2D, w: number, h: number, variant: number): void {
  ctx.save();
  ctx.clearRect(0, 0, w, h);
  ctx.scale(w / DRAIN_DESIGN.fieldSize, h / DRAIN_DESIGN.fieldSize);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const spec = buildWeb(variant & 1);

  // 细须先画（压在主根下面）
  for (const hp of spec.hairPts) {
    drawRootBranch(ctx, hp, 3.0, 0.8, false);
    // 末梢两根细毛根
    const tip = hp[hp.length - 1], prev = hp[hp.length - 2];
    const baseA = Math.atan2(tip.y - prev.y, tip.x - prev.x);
    for (const da of [-0.45, 0.42]) {
      const a = baseA + da;
      ribbon(ctx, [{ x: tip.x, y: tip.y }, { x: tip.x + Math.cos(a) * 8, y: tip.y + Math.sin(a) * 8 }], 1.6, 0.5, ROOT_HAIR);
    }
  }

  // 主根：按长度顺序由粗到细
  spec.mainPts.forEach((ctrl, idx) => {
    drawRootBranch(ctx, ctrl, 7.2 - idx * 0.35, 1.2, idx % 2 === 0);
  });

  // 分叉处根瘤小亮点
  for (const nd of spec.nodes) {
    ctx.fillStyle = rgba(SAP_PALE, 0.72);
    ctx.beginPath();
    ctx.arc(nd.x, nd.y, 1.5, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/** 木髓根结心：交织根须拧成的根结 + 玉髓柔光（不是几何法阵） */
export function drawDrainHeart(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  ctx.save();
  ctx.clearRect(0, 0, w, h);
  ctx.scale(w / DRAIN_DESIGN.heartSize, h / DRAIN_DESIGN.heartSize);
  ctx.lineCap = 'round';
  const C = DRAIN_DESIGN.heartSize / 2;

  const halo = ctx.createRadialGradient(C, C, 2, C, C, 42);
  halo.addColorStop(0, rgba(SAP_PALE, 0.55));
  halo.addColorStop(0.4, rgba(SAP_JADE, 0.26));
  halo.addColorStop(1, rgba(SAP_JADE, 0));
  ctx.fillStyle = halo;
  ctx.fillRect(0, 0, 96, 96);

  // 6 条切向缠绕根弧：围成天然根巢
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const r = 16;
    const sx = C + Math.cos(a) * r, sy = C + Math.sin(a) * r;
    const ctrl: P[] = [
      { x: sx, y: sy },
      { x: C + Math.cos(a + 0.75) * (r + 4), y: C + Math.sin(a + 0.75) * (r + 4) },
      { x: C + Math.cos(a + 1.65) * (r - 1), y: C + Math.sin(a + 1.65) * (r - 1) },
      { x: C + Math.cos(a + 2.4) * (r - 4), y: C + Math.sin(a + 2.4) * (r - 4) },
    ];
    drawRootBranch(ctx, ctrl, 6.5, 3, i % 2 === 0);
  }

  const core = ctx.createRadialGradient(C, C, 0, C, C, 12);
  core.addColorStop(0, SAP_PALE);
  core.addColorStop(0.55, rgba(SAP_JADE, 0.95));
  core.addColorStop(1, rgba(SAP_JADE, 0));
  ctx.fillStyle = core;
  ctx.beginPath();
  ctx.arc(C, C, 12, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/** 内收聚灵环：柔光环带 + 24 颗尖朝圆心的玉露（运行时从外圈缩到心口，表现「吸」） */
export function drawDrainConvergeRing(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  ctx.save();
  ctx.clearRect(0, 0, w, h);
  ctx.scale(w / DRAIN_DESIGN.ringSize, h / DRAIN_DESIGN.ringSize);
  const C = DRAIN_DESIGN.ringSize / 2;
  const R = DRAIN_DESIGN.ringR;
  const maxR = DRAIN_DESIGN.ringSize / 2;

  // 径向渐变直接做柔光环带（半径 ~0.922*maxR 处峰值）
  const peak = R / maxR;
  const g = ctx.createRadialGradient(C, C, 0, C, C, maxR);
  g.addColorStop(Math.max(0, peak - 0.09), rgba(SAP_JADE, 0));
  g.addColorStop(Math.max(0, peak - 0.025), rgba(SAP_JADE, 0.32));
  g.addColorStop(peak, rgba(SAP_PALE, 0.72));
  g.addColorStop(Math.min(1, peak + 0.025), rgba(SAP_JADE, 0.32));
  g.addColorStop(Math.min(1, peak + 0.08), rgba(SAP_JADE, 0));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);

  // 24 颗玉露：圆头在外、尖端指向圆心 → 内收方向感
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    const big = i % 3 === 0;
    const rr = R + (big ? 0 : 2);
    const tipR = rr - (big ? 11 : 8);
    const baseR = rr + 2.5;
    const halfAng = (big ? 3.8 : 3.0) / rr;
    ctx.beginPath();
    ctx.moveTo(C + Math.cos(a) * tipR, C + Math.sin(a) * tipR);
    ctx.quadraticCurveTo(
      C + Math.cos(a - halfAng) * (baseR + 2), C + Math.sin(a - halfAng) * (baseR + 2),
      C + Math.cos(a) * (baseR + 3), C + Math.sin(a) * (baseR + 3),
    );
    ctx.quadraticCurveTo(
      C + Math.cos(a + halfAng) * (baseR + 2), C + Math.sin(a + halfAng) * (baseR + 2),
      C + Math.cos(a) * tipR, C + Math.sin(a) * tipR,
    );
    ctx.fillStyle = rgba(big ? SAP_PALE : SAP_JADE, big ? 0.9 : 0.78);
    ctx.fill();
  }
  ctx.restore();
}

/** 灵髓流光水滴：+X 为飞行方向（尾在左、亮核在右） */
export function drawDrainWisp(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  ctx.save();
  ctx.clearRect(0, 0, w, h);
  ctx.scale(w / DRAIN_DESIGN.wispSize, h / DRAIN_DESIGN.wispSize);
  const cy = 18;

  // 拖尾（线性渐隐）
  const tail = ctx.createLinearGradient(2, cy, 22, cy);
  tail.addColorStop(0, rgba(SAP_JADE, 0));
  tail.addColorStop(1, rgba(SAP_JADE, 0.75));
  ctx.beginPath();
  ctx.moveTo(2, cy);
  ctx.quadraticCurveTo(13, cy - 4.2, 23, cy - 3.2);
  ctx.lineTo(23, cy + 3.2);
  ctx.quadraticCurveTo(13, cy + 4.2, 2, cy);
  ctx.fillStyle = tail;
  ctx.fill();

  // 外层柔光 + 亮核
  const glow = ctx.createRadialGradient(23, cy, 0, 23, cy, 10);
  glow.addColorStop(0, rgba(SAP_PALE, 0.95));
  glow.addColorStop(0.38, rgba(SAP_JADE, 0.8));
  glow.addColorStop(1, rgba(SAP_JADE, 0));
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(23, cy, 10, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#f6ffe8';
  ctx.beginPath();
  ctx.arc(23.5, cy, 2.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}
