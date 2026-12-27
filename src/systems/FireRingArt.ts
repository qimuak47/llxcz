/**
 * FireRingArt —— 神之手「火行火环」的纯 Canvas2D 绘制与节拍包络（零 Phaser 依赖）。
 *
 * 设计目标：替换原先「一圈朱砂细线」的抽象圆环，改为有层次、有湍流、有余烬的拟真火焰扩散：
 *   1. 三张多谐波犬牙火浪环（亮金橙主火冠 / 橙红翻卷内火 / 暗红余烬烟环），内外缘 alpha 均收 0；
 *   2. 四款独立火舌贴图（S 形长舌 / 双叉舌 / 翻卷宽舌 / 小火苗），锚点 (0.5, 0.85) 舌根贴火锋；
 *   3. 暖墨软烟团、火星光点、地面焦痕环。
 * 所有随机量走确定性伪随机（mulberry32），烘焙结果跨设备一致。
 */

export const FIRE_RING_ART_VERSION = 3;
/** 主火环纹理设计边长与外缘纹理半径（画布 512×512） */
export const FIRE_RING_TEX_SIZE = 512;
export const FIRE_RING_TEX_R = 236;
/** 火舌设计尺寸 */
export const FLAME_TONGUE_W = 128;
export const FLAME_TONGUE_H = 192;

export const FIRE_RING_TUNING = {
  /** 伤害与扩散目标半径（与原 fireRange 一致） */
  range: 380,
  /** 整个槽位最长寿命（焦痕尾段） */
  slotLife: 2.4,
  /** 火锋从起爆半径冲到 range 的时间 */
  expandTime: 0.44,
  startRadius: 42,
  /** 主火环三层的熄灭时间 */
  bandLife: [0.98, 1.24, 1.38] as const,
  tongueCount: 30,
  smokeCount: 22,
  sparkCount: 38,
  /** 槽位并发数（神之手火环间隔远大于 2.4s，4 组绰绰有余） */
  maxSlots: 4,
} as const;

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

/** 生成一组整数谐波系数，保证 2π 闭合无缝 */
function makeHarmonics(rnd: () => number, orders: readonly number[], amp: number): Array<{ n: number; amp: number; ph: number }> {
  return orders.map((n) => ({
    n,
    amp: amp * (0.55 + rnd() * 0.45),
    ph: rnd() * Math.PI * 2,
  }));
}

function sumHarmonics(h: Array<{ n: number; amp: number; ph: number }>, th: number): number {
  let s = 0;
  for (const k of h) s += Math.sin(th * k.n + k.ph) * k.amp;
  return s;
}

/**
 * 火浪环纯绘制：在 512×512 设计坐标系内画一条「内外皆羽化、外冠犬牙状」的湍流火环。
 * variant:
 *   0 —— 主火冠（橙红底 + 金黄亮芯 + 白炽火丝，最亮）
 *   1 —— 翻卷内火（更深一档橙红，错位谐波，叠出翻滚层次）
 *   2 —— 余烬烟环（暗红炭火底 + 碎裂亮纹，负责尾段冷却）
 */
export function drawFireRingBand(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  variant: 0 | 1 | 2,
): void {
  ctx.clearRect(0, 0, w, h);
  const s = w / FIRE_RING_TEX_SIZE;
  ctx.save();
  ctx.scale(s, s);
  const cx = FIRE_RING_TEX_SIZE / 2;
  const cy = FIRE_RING_TEX_SIZE / 2;
  const rnd = mulberry32(9109 + variant * 7919);

  const outerH = makeHarmonics(rnd, [5, 8, 13, 21, 34], variant === 0 ? 11 : 9.5);
  const innerH = makeHarmonics(rnd, [5, 13, 23, 37], 8);

  // 外半径均值与内半径均值（比例决定火环厚度与内圈镂空大小）
  const outerMean = variant === 1 ? 214 : 218;
  const innerMean = variant === 2 ? 160 : 168;

  const outerR = (th: number): number => outerMean + sumHarmonics(outerH, th);
  const innerR = (th: number): number => innerMean + sumHarmonics(innerH, th);

  // ① 贴在外缘外侧的贝塞尔火舌瓣剪影（长短悬殊：少量 40px 大舌 + 大量 14~26px 小舌）
  //    直接画在 clip 外，决定火环的「火焰轮廓」而不是多边形锯齿。
  const drawLicks = (count: number, rBase: number, minLen: number, spanLen: number, alphaMul: number) => {
    for (let i = 0; i < count; i++) {
      const th = (i / count) * Math.PI * 2 + (rnd() - 0.5) * (Math.PI * 2 / count) * 1.4;
      const len = minLen + Math.pow(rnd(), 1.8) * spanLen;
      const halfW = (5 + rnd() * 8) * (0.7 + len / 60);
      const bend = (rnd() - 0.5) * 0.42;
      const cos = Math.cos(th), sin = Math.sin(th);
      // 局部坐标：u 沿径向外，v 沿切向
      const ux = cos, uy = sin, vx = -sin, vy = cos;
      const pt = (u: number, v: number) => `${(cx + ux * (rBase + u) + vx * v).toFixed(2)},${(cy + uy * (rBase + u) + vy * v).toFixed(2)}`;
      const tipU = len;
      const tipV = Math.sin(bend) * len * 0.85;
      ctx.beginPath();
      const a = pt(-8, -halfW);
      ctx.moveTo(Number(a.split(',')[0]), Number(a.split(',')[1]));
      // 左侧鼓腹 → 尖
      ctx.bezierCurveTo(
        cx + ux * (rBase + len * 0.34) + vx * (-halfW * 1.25), cy + uy * (rBase + len * 0.34) + vy * (-halfW * 1.25),
        cx + ux * (rBase + len * 0.72) + vx * (tipV * 0.45 - halfW * 0.42), cy + uy * (rBase + len * 0.72) + vy * (tipV * 0.45 - halfW * 0.42),
        cx + ux * (rBase + tipU) + vx * tipV, cy + uy * (rBase + tipU) + vy * tipV,
      );
      // 右侧鼓腹 → 根
      ctx.bezierCurveTo(
        cx + ux * (rBase + len * 0.74) + vx * (tipV * 0.5 + halfW * 0.5), cy + uy * (rBase + len * 0.74) + vy * (tipV * 0.5 + halfW * 0.5),
        cx + ux * (rBase + len * 0.28) + vx * (halfW * 1.15), cy + uy * (rBase + len * 0.28) + vy * (halfW * 1.15),
        cx + ux * (rBase - 8) + vx * halfW, cy + uy * (rBase - 8) + vy * halfW,
      );
      ctx.closePath();
      const gx0 = cx + ux * (rBase - 6), gy0 = cy + uy * (rBase - 6);
      const gx1 = cx + ux * (rBase + tipU) + vx * tipV, gy1 = cy + uy * (rBase + tipU) + vy * tipV;
      const lg = ctx.createLinearGradient(gx0, gy0, gx1, gy1);
      if (variant === 2) {
        lg.addColorStop(0, `rgba(96,24,14,${0.85 * alphaMul})`);
        lg.addColorStop(0.45, `rgba(196,48,16,${0.82 * alphaMul})`);
        lg.addColorStop(0.85, `rgba(238,92,22,${0.38 * alphaMul})`);
        lg.addColorStop(1, 'rgba(238,92,22,0)');
      } else if (variant === 1) {
        lg.addColorStop(0, `rgba(164,34,12,${0.9 * alphaMul})`);
        lg.addColorStop(0.4, `rgba(238,84,18,${0.92 * alphaMul})`);
        lg.addColorStop(0.76, `rgba(255,158,44,${0.68 * alphaMul})`);
        lg.addColorStop(1, 'rgba(255,170,60,0)');
      } else {
        lg.addColorStop(0, `rgba(216,56,14,${0.92 * alphaMul})`);
        lg.addColorStop(0.38, `rgba(252,126,26,${0.95 * alphaMul})`);
        lg.addColorStop(0.74, `rgba(255,206,86,${0.8 * alphaMul})`);
        lg.addColorStop(1, 'rgba(255,214,110,0)');
      }
      ctx.fillStyle = lg;
      ctx.fill();
      // 舌瓣内部亮芯丝：从舌根沿脊柱拉到 72% 高度，让舌瓣内部有火光流动感而非实心三角
      ctx.strokeStyle = variant === 2 ? `rgba(238,78,22,${0.32 * alphaMul})` : `rgba(255,222,128,${0.62 * alphaMul})`;
      ctx.lineWidth = Math.max(1.4, halfW * 0.46);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(cx + ux * (rBase + 2), cy + uy * (rBase + 2));
      ctx.quadraticCurveTo(
        cx + ux * (rBase + len * 0.45) + vx * (tipV * 0.18), cy + uy * (rBase + len * 0.45) + vy * (tipV * 0.18),
        cx + ux * (rBase + tipU * 0.74) + vx * (tipV * 0.7), cy + uy * (rBase + tipU * 0.74) + vy * (tipV * 0.7),
      );
      ctx.stroke();
    }
  };

  // 后层大舌瓣（先画外舌再画主环带，根部被主环盖住，过渡自然）
  drawLicks(variant === 2 ? 56 : 78, outerMean - 12, 14, variant === 0 ? 44 : 38, variant === 2 ? 0.85 : 1);

  // ② 主环带本体（内外皆羽化，椭圆角无硬边）
  const traceBand = () => {
    ctx.beginPath();
    ctx.arc(cx, cy, outerMean + 12, 0, Math.PI * 2, false);
    // 内缘用低频谐波闭合点列而非正圆，消除内圈「圆规弧线」感
    for (let i = 360; i >= 0; i--) {
      const th = (i / 360) * Math.PI * 2;
      const r = innerR(th) - 6;
      ctx.lineTo(cx + Math.cos(th) * r, cy + Math.sin(th) * r);
    }
    ctx.closePath();
  };
  traceBand();
  ctx.save();
  ctx.clip();

  // 径向主色带：内缘透明 → 深红烟底 → 橙红 → 亮橙 → 金黄芯（偏外前缘）→ 外尖透明
  const g = ctx.createRadialGradient(cx, cy, 146, cx, cy, 242);
  if (variant === 0) {
    g.addColorStop(0.00, 'rgba(140,30,10,0)');
    g.addColorStop(0.16, 'rgba(186,44,12,0.18)');
    g.addColorStop(0.32, 'rgba(232,74,16,0.62)');
    g.addColorStop(0.50, 'rgba(252,134,26,0.90)');
    g.addColorStop(0.68, 'rgba(255,196,68,0.96)');
    g.addColorStop(0.84, 'rgba(255,214,108,0.80)');
    g.addColorStop(0.96, 'rgba(236,102,20,0.32)');
    g.addColorStop(1.00, 'rgba(200,56,12,0)');
  } else if (variant === 1) {
    g.addColorStop(0.00, 'rgba(110,26,10,0)');
    g.addColorStop(0.16, 'rgba(150,34,12,0.2)');
    g.addColorStop(0.34, 'rgba(214,58,16,0.62)');
    g.addColorStop(0.62, 'rgba(246,112,24,0.92)');
    g.addColorStop(0.82, 'rgba(254,172,56,0.78)');
    g.addColorStop(0.95, 'rgba(214,62,14,0.3)');
    g.addColorStop(1.00, 'rgba(160,32,10,0)');
  } else {
    g.addColorStop(0.00, 'rgba(40,22,18,0)');
    g.addColorStop(0.18, 'rgba(66,28,20,0.5)');
    g.addColorStop(0.42, 'rgba(120,30,16,0.68)');
    g.addColorStop(0.66, 'rgba(168,44,16,0.62)');
    g.addColorStop(0.86, 'rgba(92,28,18,0.32)');
    g.addColorStop(1.00, 'rgba(48,22,16,0)');
  }
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, FIRE_RING_TEX_SIZE, FIRE_RING_TEX_SIZE);

  // 放射状火舌纹理丝：从环内拉向环外的不规则弯曲亮丝
  ctx.globalCompositeOperation = 'lighter';
  const streaks = variant === 2 ? 60 : 120;
  for (let i = 0; i < streaks; i++) {
    const th = rnd() * Math.PI * 2;
    const r0 = innerMean + (rnd() - 0.3) * 22;
    const r1 = outerMean + rnd() * 20;
    const bend = (rnd() - 0.5) * 0.07;
    const x0 = cx + Math.cos(th) * r0;
    const y0 = cy + Math.sin(th) * r0;
    const xm = cx + Math.cos(th + bend) * ((r0 + r1) * 0.5);
    const ym = cy + Math.sin(th + bend) * ((r0 + r1) * 0.5);
    const x1 = cx + Math.cos(th + bend * 1.8) * r1;
    const y1 = cy + Math.sin(th + bend * 1.8) * r1;
    const sg = ctx.createLinearGradient(x0, y0, x1, y1);
    if (variant === 2) {
      sg.addColorStop(0, 'rgba(220,50,10,0)');
      sg.addColorStop(0.5, `rgba(255,${80 + Math.floor(rnd() * 50)},20,${0.1 + rnd() * 0.16})`);
      sg.addColorStop(1, 'rgba(180,40,10,0)');
    } else {
      sg.addColorStop(0, 'rgba(255,80,10,0)');
      sg.addColorStop(0.35, `rgba(255,${130 + Math.floor(rnd() * 60)},40,${0.2 + rnd() * 0.24})`);
      sg.addColorStop(0.7, `rgba(255,${200 + Math.floor(rnd() * 40)},110,${0.22 + rnd() * 0.26})`);
      sg.addColorStop(1, 'rgba(255,140,30,0)');
    }
    ctx.strokeStyle = sg;
    ctx.lineWidth = 1.8 + rnd() * 4.6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.quadraticCurveTo(xm, ym, x1, y1);
    ctx.stroke();
  }
  ctx.globalCompositeOperation = 'source-over';

  // 炭火碎点
  for (let i = 0; i < 360; i++) {
    const th = rnd() * Math.PI * 2;
    const r = innerMean + rnd() * (outerMean - innerMean);
    const x = cx + Math.cos(th) * r;
    const y = cy + Math.sin(th) * r;
    const hot = rnd() > (variant === 2 ? 0.45 : 0.72);
    ctx.fillStyle = hot
      ? `rgba(255,${150 + Math.floor(rnd() * 80)},60,${0.22 + rnd() * 0.36})`
      : `rgba(70,18,10,${0.16 + rnd() * 0.24})`;
    ctx.beginPath();
    ctx.arc(x, y, 0.8 + rnd() * 1.8, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore(); // 解除 clip
  // ③ 前层短亮舌：填补外舌之间的缝隙，大小明显小于后层长舌，形成层次
  drawLicks(variant === 2 ? 70 : 110, outerMean - 6, 8, 22, variant === 2 ? 0.75 : 0.85);
  // ④ 内缘不规则消隐：destination-out 软斑咬碎内边界，消除「手镯内圈线」
  ctx.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 96; i++) {
    const th = (i / 96) * Math.PI * 2 + (rnd() - 0.5) * 0.06;
    const rr = innerMean - 12 + rnd() * 18;
    const bx = cx + Math.cos(th) * rr;
    const by = cy + Math.sin(th) * rr;
    const br = 15 + rnd() * 20;
    const eg = ctx.createRadialGradient(bx, by, 0, bx, by, br);
    eg.addColorStop(0, `rgba(0,0,0,${0.55 + rnd() * 0.4})`);
    eg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = eg;
    ctx.beginPath();
    ctx.arc(bx, by, br, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalCompositeOperation = 'source-over';
  ctx.restore();
}

/**
 * 独立火舌纯绘制：画布 128×192，舌根在 y = 192*0.85 ≈ 163，舌尖向 -Y（上方）伸展。
 * 调用方用 setOrigin(0.5, 0.85) + rotation = angle + π/2 即可让舌尖朝径向外侧。
 */
export function drawFlameTongue(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  variant: 0 | 1 | 2 | 3,
): void {
  ctx.clearRect(0, 0, w, h);
  ctx.save();
  ctx.scale(w / FLAME_TONGUE_W, h / FLAME_TONGUE_H);
  const cx = FLAME_TONGUE_W / 2;
  const baseY = FLAME_TONGUE_H * 0.85;
  const rnd = mulberry32(3301 + variant * 4507);

  // 底部外围暖光晕（NORMAL 混合下的柔和外发光，避免硬边剪纸感）
  const halo = ctx.createRadialGradient(cx, baseY - 26, 4, cx, baseY - 34, 66);
  halo.addColorStop(0, 'rgba(255,110,24,0.34)');
  halo.addColorStop(0.55, 'rgba(230,60,16,0.16)');
  halo.addColorStop(1, 'rgba(200,40,10,0)');
  ctx.fillStyle = halo;
  ctx.fillRect(0, 0, FLAME_TONGUE_W, FLAME_TONGUE_H);

  // 外舌轮廓：4 款细长 S 弯舌（高宽比约 4:1，尖端收细并带风偏）
  const bodyPath = () => {
    ctx.beginPath();
    if (variant === 0) {
      ctx.moveTo(cx - 22, baseY + 4);
      ctx.bezierCurveTo(cx - 28, baseY - 34, cx - 14, baseY - 86, cx + 16, baseY - 152);
      ctx.bezierCurveTo(cx + 8, baseY - 104, cx + 30, baseY - 78, cx + 20, baseY - 34);
      ctx.bezierCurveTo(cx + 16, baseY - 10, cx + 10, baseY + 6, cx - 22, baseY + 4);
    } else if (variant === 1) {
      // 主舌 + 侧分小叉（侧叉细、主舌长，不分叉成对称 Y）
      ctx.moveTo(cx - 22, baseY + 4);
      ctx.bezierCurveTo(cx - 28, baseY - 30, cx - 26, baseY - 72, cx - 16, baseY - 122);
      ctx.bezierCurveTo(cx - 8, baseY - 92, cx - 4, baseY - 78, cx - 2, baseY - 66);
      ctx.bezierCurveTo(cx + 6, baseY - 98, cx + 12, baseY - 128, cx + 20, baseY - 158);
      ctx.bezierCurveTo(cx + 24, baseY - 104, cx + 28, baseY - 56, cx + 20, baseY - 22);
      ctx.bezierCurveTo(cx + 16, baseY - 4, cx + 8, baseY + 6, cx - 22, baseY + 4);
    } else if (variant === 2) {
      // 翻卷内扣舌
      ctx.moveTo(cx - 26, baseY + 6);
      ctx.bezierCurveTo(cx - 32, baseY - 26, cx - 20, baseY - 72, cx + 6, baseY - 118);
      ctx.bezierCurveTo(cx + 14, baseY - 132, cx + 24, baseY - 138, cx + 28, baseY - 140);
      ctx.bezierCurveTo(cx + 18, baseY - 118, cx + 26, baseY - 84, cx + 24, baseY - 44);
      ctx.bezierCurveTo(cx + 22, baseY - 14, cx + 14, baseY + 6, cx - 26, baseY + 6);
    } else {
      ctx.moveTo(cx - 20, baseY + 4);
      ctx.bezierCurveTo(cx - 25, baseY - 22, cx - 10, baseY - 58, cx + 8, baseY - 98);
      ctx.bezierCurveTo(cx + 15, baseY - 66, cx + 24, baseY - 36, cx + 18, baseY - 10);
      ctx.bezierCurveTo(cx + 14, baseY + 4, cx + 8, baseY + 6, cx - 20, baseY + 4);
    }
    ctx.closePath();
  };

  bodyPath();
  const topY = variant === 0 ? baseY - 152 : variant === 1 ? baseY - 158 : variant === 2 ? baseY - 140 : baseY - 98;
  const g = ctx.createLinearGradient(0, baseY + 10, 0, topY);
  g.addColorStop(0.00, 'rgba(156,30,12,0.86)');
  g.addColorStop(0.22, 'rgba(228,62,14,0.94)');
  g.addColorStop(0.50, 'rgba(252,126,24,0.9)');
  g.addColorStop(0.76, 'rgba(255,186,62,0.66)');
  g.addColorStop(1.00, 'rgba(255,204,100,0)');
  ctx.fillStyle = g;
  ctx.fill();

  // 内部亮黄白炽火芯（比外舌更短、偏下）
  ctx.save();
  ctx.translate(cx, baseY);
  ctx.scale(0.52, 0.72);
  ctx.translate(-cx, -baseY);
  bodyPath();
  const cg = ctx.createLinearGradient(0, baseY + 8, 0, topY);
  cg.addColorStop(0.00, 'rgba(255,160,50,0.75)');
  cg.addColorStop(0.35, 'rgba(255,214,104,0.92)');
  cg.addColorStop(0.68, 'rgba(255,240,178,0.88)');
  cg.addColorStop(1.00, 'rgba(255,236,160,0)');
  ctx.fillStyle = cg;
  ctx.fill();
  ctx.restore();

  // 根部少量暗红炭粒
  for (let i = 0; i < 14; i++) {
    ctx.fillStyle = `rgba(120,24,10,${0.25 + rnd() * 0.25})`;
    ctx.beginPath();
    ctx.arc(cx + (rnd() - 0.5) * 52, baseY - rnd() * 30, 1.2 + rnd() * 1.8, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/** 暖墨软烟团：128×128 设计，五团叠合径向羽化，四边 alpha 精确为 0 */
export function drawSoftSmoke(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  ctx.clearRect(0, 0, w, h);
  const s = w / 128;
  ctx.save();
  ctx.scale(s, s);
  const puffs = [
    { x: 64, y: 64, r: 58, a: 0.34 },
    { x: 40, y: 54, r: 42, a: 0.24 },
    { x: 88, y: 50, r: 40, a: 0.23 },
    { x: 48, y: 88, r: 40, a: 0.22 },
    { x: 84, y: 84, r: 38, a: 0.22 },
  ];
  for (const p of puffs) {
    const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r);
    g.addColorStop(0, `rgba(46,34,28,${p.a})`);
    g.addColorStop(0.42, `rgba(58,42,32,${p.a * 0.42})`);
    g.addColorStop(1, 'rgba(60,44,34,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
  }
  ctx.restore();
}

/** 火星光点：32×32 设计，中心白黄、外圈橙光快速羽化（配合 ADD 混合） */
export function drawEmber(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  ctx.clearRect(0, 0, w, h);
  const cx = w / 2, cy = h / 2, r = w / 2;
  const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
  g.addColorStop(0, 'rgba(255,244,196,1)');
  g.addColorStop(0.24, 'rgba(255,196,80,0.88)');
  g.addColorStop(0.55, 'rgba(246,108,22,0.36)');
  g.addColorStop(1, 'rgba(220,60,10,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
}

/** 中心爆燃闪光：128×128 设计，暖白芯 → 金橙 → 透明 */
export function drawBlastFlash(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  ctx.clearRect(0, 0, w, h);
  const cx = w / 2, cy = h / 2, r = w / 2;
  const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
  g.addColorStop(0, 'rgba(255,246,210,0.95)');
  g.addColorStop(0.28, 'rgba(255,198,88,0.78)');
  g.addColorStop(0.62, 'rgba(246,112,24,0.30)');
  g.addColorStop(1, 'rgba(220,60,12,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
}

/** 地面焦痕环：512×512 设计，外径 236 处一圈断续熏黑痕迹（NORMAL 低 alpha 慢退） */
export function drawScorchRing(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  ctx.clearRect(0, 0, w, h);
  const s = w / FIRE_RING_TEX_SIZE;
  ctx.save();
  ctx.scale(s, s);
  const cx = 256, cy = 256;
  const rnd = mulberry32(7717);
  const h1 = makeHarmonics(rnd, [9, 19, 31], 5);
  for (let i = 0; i < 240; i++) {
    const th = (i / 240) * Math.PI * 2;
    const r = 228 + sumHarmonics(h1, th) + (rnd() - 0.5) * 10;
    const x = cx + Math.cos(th) * r;
    const y = cy + Math.sin(th) * r;
    const g = ctx.createRadialGradient(x, y, 0, x, y, 12 + rnd() * 10);
    g.addColorStop(0, `rgba(30,20,14,${0.32 + rnd() * 0.2})`);
    g.addColorStop(1, 'rgba(30,20,14,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, 22, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

// ======================== 运行期包络（纯函数，A 道可直连断言） ========================

/** 火锋当前外径：前 expandTime 内 easeOutCubic 从 startRadius 推到 range，之后微幅呼吸 */
export function fireFrontRadius(age: number, range: number = FIRE_RING_TUNING.range): number {
  if (age <= 0) return FIRE_RING_TUNING.startRadius;
  const u = clamp01(age / FIRE_RING_TUNING.expandTime);
  const ease = 1 - Math.pow(1 - u, 3);
  const r = FIRE_RING_TUNING.startRadius + (range - FIRE_RING_TUNING.startRadius) * ease;
  if (u >= 1) return range + Math.sin((age - FIRE_RING_TUNING.expandTime) * 7) * 2.5;
  return r;
}

export interface BandFrame {
  scale: number;
  alpha: number;
  rotation: number;
}

/** 三层火浪环包络：layer 0 最亮先退，layer 1 橙红次之，layer 2 余烬烟环最后退 */
export function sampleRingBand(age: number, layer: 0 | 1 | 2, range: number = FIRE_RING_TUNING.range): BandFrame {
  const life = FIRE_RING_TUNING.bandLife[layer];
  if (age < 0 || age >= life) return { scale: 0, alpha: 0, rotation: 0 };
  const r = fireFrontRadius(age, range);
  // 贴图外冠峰值在纹理半径约 232px 处（见 drawFireRingBand outerMean 228 + 谐波）
  const texPeakR = layer === 2 ? 226 : 232;
  const scaleMul = layer === 1 ? 1.035 : layer === 2 ? 0.97 : 1;
  const scale = (r / texPeakR) * scaleMul;
  const peakAlpha = layer === 0 ? 0.94 : layer === 1 ? 0.86 : 0.72;
  const fadeStart = life * 0.42;
  const rise = Math.min(1, age / 0.06);
  let alpha: number;
  if (age < fadeStart) {
    alpha = peakAlpha * rise;
  } else {
    const t = (age - fadeStart) / (life - fadeStart);
    alpha = peakAlpha * Math.pow(1 - t, layer === 2 ? 1.35 : 1.65);
  }
  // 反向缓转：角速度随时间衰减，叠出内外两层搓揉翻滚而非整张贴图死转
  const spinRate = layer === 0 ? 0.52 : layer === 1 ? -0.44 : 0.18;
  const rotation = spinRate * age / (1 + age * 1.6);
  return { scale, alpha: Math.max(0, alpha), rotation };
}

export interface TongueSeed {
  angle: number;
  birth: number;
  life: number;
  leap: number;
  scale: number;
  tilt: number;
  wobblePhase: number;
  variant: 0 | 1 | 2 | 3;
}

export function makeTongueSeeds(): TongueSeed[] {
  const rnd = mulberry32(60613);
  const out: TongueSeed[] = [];
  const N = FIRE_RING_TUNING.tongueCount;
  for (let i = 0; i < N; i++) {
    const birth = rnd() * 0.34;
    out.push({
      angle: (i / N) * Math.PI * 2 + (rnd() - 0.5) * 0.16,
      birth,
      life: 0.44 + rnd() * 0.42,
      leap: 18 + rnd() * 26,
      scale: 0.32 + rnd() * 0.19, // 相对 192px 设计高的缩放：峰值火舌长约 52~82px（细长形）
      tilt: (rnd() - 0.5) * 0.38,
      wobblePhase: rnd() * Math.PI * 2,
      variant: (Math.floor(rnd() * 4)) as 0 | 1 | 2 | 3,
    });
  }
  // 火舌寿命封顶不超过 1.32s，避免尾段火环熄灭后还有孤立高亮火苗
  for (const t of out) {
    if (t.birth + t.life > 1.32) t.life = Math.max(0.22, 1.32 - t.birth);
  }
  return out;
}

export interface TongueFrame {
  visible: boolean;
  r: number;
  scaleX: number;
  scaleY: number;
  alpha: number;
  rotation: number;
}

export function sampleTongue(age: number, seed: TongueSeed, range: number = FIRE_RING_TUNING.range): TongueFrame {
  const ta = age - seed.birth;
  if (ta < 0 || ta >= seed.life) {
    return { visible: false, r: 0, scaleX: 0, scaleY: 0, alpha: 0, rotation: 0 };
  }
  const u = ta / seed.life;
  // 高度包络：前 22% 快速窜高，后 78% 翻卷塌缩
  const env = u < 0.22
    ? Math.sin((u / 0.22) * (Math.PI / 2))
    : Math.pow(Math.cos(((u - 0.22) / 0.78) * (Math.PI / 2)), 1.35);
  const grow = 1 - Math.pow(1 - clamp01(ta / 0.3), 3);
  // 火舌根贴火锋外侧，随时间向外跃出一段距离后随火锋消散
  // 舌根埋在火墙内侧（0.86×火锋半径），从火焰内部向外翻卷窜出，消除贴片感
  const r = fireFrontRadius(age, range) * 0.86 + (1 - Math.pow(1 - u, 2.2)) * seed.leap;
  const scaleY = seed.scale * (0.35 + 0.85 * env);
  const scaleX = seed.scale * (0.95 + 0.22 * grow) * (1 - 0.16 * u);
  const alpha = Math.pow(Math.sin(Math.PI * clamp01(u * 0.92 + 0.08)), 0.75) * Math.min(1, ta / 0.045) * 0.96;
  const rotation = seed.angle + Math.PI / 2 + seed.tilt + Math.sin(age * 15 + seed.wobblePhase) * 0.16;
  return { visible: true, r, scaleX, scaleY, alpha, rotation };
}

export interface SmokeSeed {
  angle: number;
  r0: number;
  birth: number;
  life: number;
  size: number;
  riseVy: number;
  drift: number;
}

export function makeSmokeSeeds(): SmokeSeed[] {
  const rnd = mulberry32(8813);
  const out: SmokeSeed[] = [];
  for (let i = 0; i < FIRE_RING_TUNING.smokeCount; i++) {
    const birth = 0.3 + rnd() * 0.42;
    out.push({
      angle: (i / FIRE_RING_TUNING.smokeCount) * Math.PI * 2 + (rnd() - 0.5) * 0.25,
      r0: 210 + rnd() * 125,
      birth,
      life: Math.min(1.05, 1.58 - birth),
      size: 0.75 + rnd() * 0.65,
      riseVy: 26 + rnd() * 28,
      drift: 14 + rnd() * 22,
    });
  }
  return out;
}

export interface SmokeFrame {
  visible: boolean;
  x: number;
  y: number;
  scale: number;
  alpha: number;
}

export function sampleSmoke(age: number, seed: SmokeSeed): SmokeFrame {
  const ta = age - seed.birth;
  if (ta < 0 || ta >= seed.life) return { visible: false, x: 0, y: 0, scale: 0, alpha: 0 };
  const u = ta / seed.life;
  const r = seed.r0 + u * seed.drift;
  const x = Math.cos(seed.angle) * r;
  const y = Math.sin(seed.angle) * r - ta * seed.riseVy;
  // 峰值 alpha 严格 ≤ 0.22，不遮玩家与弹幕
  const env = u < 0.25 ? (u / 0.25) : Math.pow(1 - (u - 0.25) / 0.75, 1.4);
  const alpha = 0.22 * env * Math.min(1, ta / 0.06);
  const scale = seed.size * (0.62 + u * 0.85);
  return { visible: alpha > 0.002, x, y, scale, alpha };
}

export interface SparkSeed {
  angle: number;
  speed: number;
  birth: number;
  life: number;
  size: number;
  drag: number;
}

export function makeSparkSeeds(): SparkSeed[] {
  const rnd = mulberry32(42417);
  const out: SparkSeed[] = [];
  for (let i = 0; i < FIRE_RING_TUNING.sparkCount; i++) {
    out.push({
      angle: rnd() * Math.PI * 2,
      speed: 260 + rnd() * 340,
      birth: rnd() * 0.22,
      life: 0.42 + rnd() * 0.58,
      size: 0.42 + rnd() * 0.48,
      drag: 2.6 + rnd() * 1.6,
    });
  }
  return out;
}

export interface SparkFrame {
  visible: boolean;
  x: number;
  y: number;
  scale: number;
  alpha: number;
}

export function sampleSpark(age: number, seed: SparkSeed): SparkFrame {
  const ta = age - seed.birth;
  if (ta < 0 || ta >= seed.life) return { visible: false, x: 0, y: 0, scale: 0, alpha: 0 };
  const u = ta / seed.life;
  // 阻尼减速位移积分：v(t) = v0 * exp(-drag*t) ⇒ x(t) = v0/drag * (1 - exp(-drag*t))
  const dist = (seed.speed / seed.drag) * (1 - Math.exp(-seed.drag * ta)) + 40;
  const x = Math.cos(seed.angle) * dist;
  const y = Math.sin(seed.angle) * dist - ta * 18;
  const alpha = Math.pow(1 - u, 1.5);
  const scale = seed.size * (1 - 0.55 * u);
  return { visible: alpha > 0.01, x, y, scale, alpha };
}
