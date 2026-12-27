/**
 * 第三批「地图纵深与天象」· 纯 Canvas2D 绘制层（无 Phaser 依赖）
 *
 * 包含四组美术：
 *   1. 四围多层水墨远山（paintInkHorizon）：直接画进 2880×1620 地面底图，替换旧的上方正弦波浪山带
 *      与 6px 矩形墨框；四边各三层远近山脊 + 皴擦 + 云雾断山 + 外缘水墨晕染；
 *   2. 流雾 / 薄云贴图（drawMistStrip / drawLowCloud）：低频径向渐变压扁叠加，柔和无硬边；
 *   3. 落叶贴图（drawLeaf）：尖长叶片 + 叶脉，墨线勾边；
 *   4. 屏幕级天色与边缘特效（drawSkyTint / drawSkyRim / drawStormFlashRim）：
 *      中心大面积留白，色彩集中在四周与外圈，保证战斗可读性。
 */

const TAU = Math.PI * 2;

function mulberry(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function smoothMax(a: number, b: number, k: number): number {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.max(a, b) + h * h * k * 0.25;
}

interface Peak { pos: number; halfW: number; height: number }

function makeWashStamp(size: number, rgb: string, maxAlpha: number, seed: number): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  const rnd = mulberry(seed);
  const cx = size / 2, cy = size / 2, R = size * 0.5;
  for (let i = 0; i < 5; i++) {
    const ox = (rnd() - 0.5) * size * 0.12;
    const oy = (rnd() - 0.5) * size * 0.12;
    const r = R * (0.8 + rnd() * 0.2);
    const a = (maxAlpha / 5) * 1.6;
    const g = ctx.createRadialGradient(cx + ox, cy + oy, 0, cx + ox, cy + oy, r);
    g.addColorStop(0, `rgba(${rgb},${a})`);
    g.addColorStop(0.6, `rgba(${rgb},${a * 0.45})`);
    g.addColorStop(1, `rgba(${rgb},0)`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  }
  return c;
}

/**
 * 北边（远方地平线）多层水墨远山 —— 只画北边，不画左右下三边。
 *
 * 空间与透视约定（与 32° Sprite Stacking 石塔/碑林一致：屏幕上 = 远，屏幕下 = 近）：
 * - 山峰朝「上/远方」拔起（y 减小），远峰峰顶伸出画布上缘（y < 0），近处只见巍峨山腰；
 * - 山脚朝「下/近处」（y 增大）渐隐入雾，且严格在 y = 226 之前衰减到 alpha = 0；
 *   北排塔簇已下移至底座 y ≥ 260（碑底座 y ≥ 330），全部干净站在山前的开阔地面上，
 *   绝不存在「石塔站在远山上 / 影子被山盖住」。
 * - 东 / 南 / 西三边不画任何直立山体，保持开阔旷野，靠低空贴地流雾柔化边缘。
 */
function buildNorthCrest(rnd: () => number, minPeakY: number, maxPeakY: number): (x: number) => number {
  const peaks: { x: number; y: number; wl: number; wr: number }[] = [];
  let x = -120 + rnd() * 120;
  while (x < 3000) {
    const env = 0.45 + 0.55 * Math.pow(0.5 + 0.5 * Math.sin(x * 0.0031 + 1.7), 2);
    const y = maxPeakY - (maxPeakY - minPeakY) * (0.35 + 0.65 * rnd()) * env;
    peaks.push({ x, y, wl: 62 + rnd() * 95, wr: 68 + rnd() * 105 });
    x += 82 + rnd() * 120;
  }
  return (px: number): number => {
    // 相邻主峰包络取 min y（越往上越高），形成连绵群峰而非单排等距尖刺
    let y = maxPeakY + 12;
    for (const p of peaks) {
      const d = px < p.x ? (p.x - px) / p.wl : (px - p.x) / p.wr;
      if (d < 1) {
        const py = p.y + (maxPeakY + 12 - p.y) * (d * (0.9 + 0.1 * d));
        if (py < y) y = py;
      }
    }
    return y + Math.sin(px * 0.05) * 2.2 + Math.sin(px * 0.13) * 1.2;
  };
}

export function paintInkHorizon(ctx: CanvasRenderingContext2D, W: number, H: number): void {
  const rnd = mulberry(8099);
  const mistStamp = makeWashStamp(160, '240,235,222', 0.8, 902);
  ctx.save();
  // 上边左右各外扩 60px 绘制余量（贴边相机只裁世界内部分，山峰上段自然伸出画布）
  const xMin = -60, xMax = W + 60;
  const span = xMax - xMin;
  const step = 4;
  const n = Math.ceil(span / step) + 1;

  const MAX_FOOT_Y = 226; // 最北小石塔底座 y≥260，山体在 226 前彻底收净
  const tiers = [
    { rgb: '104,116,122', crestMin: -130, crestMax: 28, footBase: 118, footMax: 134, fade: 44, crestA: 0.36, footA: 0.22 },
    { rgb: '66,78,84', crestMin: -36, crestMax: 72, footBase: 152, footMax: 168, fade: 40, crestA: 0.36, footA: 0.22 },
    { rgb: '44,52,48', crestMin: 76, crestMax: 136, footBase: 182, footMax: 192, fade: 34, crestA: 0.32, footA: 0.18 },
  ];

  for (let t = 0; t < tiers.length; t++) {
    const T = tiers[t];
    const ridgeY = buildNorthCrest(mulberry(8100 + t * 97), T.crestMin, T.crestMax);
    const crest: [number, number][] = [];
    const foot: [number, number][] = [];
    for (let i = 0; i < n; i++) {
      const x = xMin + i * step;
      const yc = ridgeY(x);
      // 山脚线大致跟山脊起伏但平缓得多，且保证高于 fade 终点（严格 ≤ 110）
      const yf = Math.min(T.footMax, Math.max(T.footBase - 16, T.footBase + (yc - T.crestMin) * 0.12 + Math.sin(x * 0.011 + t * 2) * 6));
      crest.push([x, yc]);
      foot.push([x, yf]);
    }

    // 1) 山体主体：自山脊（上，浓）向山脚（下，淡）晕染
    ctx.beginPath();
    ctx.moveTo(crest[0][0], crest[0][1]);
    for (let i = 1; i < n; i++) ctx.lineTo(crest[i][0], crest[i][1]);
    for (let i = n - 1; i >= 0; i--) ctx.lineTo(foot[i][0], foot[i][1]);
    ctx.closePath();
    const g = ctx.createLinearGradient(0, Math.min(T.crestMax, 10) - 20, 0, T.footBase + 6);
    g.addColorStop(0, `rgba(${T.rgb},${T.crestA})`);
    g.addColorStop(0.55, `rgba(${T.rgb},${(T.crestA + T.footA) * 0.5})`);
    g.addColorStop(1, `rgba(${T.rgb},${T.footA})`);
    ctx.fillStyle = g;
    ctx.fill();

    // 2) 山脚向腹地柔化渐隐带（与山脚线平行下延 fade px，终点严格 ≤ 110）
    ctx.beginPath();
    ctx.moveTo(foot[0][0], foot[0][1]);
    for (let i = 1; i < n; i++) ctx.lineTo(foot[i][0], foot[i][1]);
    for (let i = n - 1; i >= 0; i--) ctx.lineTo(foot[i][0], Math.min(MAX_FOOT_Y, foot[i][1] + T.fade));
    ctx.closePath();
    const fg = ctx.createLinearGradient(0, T.footBase - 4, 0, Math.min(MAX_FOOT_Y, T.footBase + T.fade));
    fg.addColorStop(0, `rgba(${T.rgb},${T.footA})`);
    fg.addColorStop(0.5, `rgba(${T.rgb},${T.footA * 0.4})`);
    fg.addColorStop(1, `rgba(${T.rgb},0)`);
    ctx.fillStyle = fg;
    ctx.fill();

    // 3) 山脊焦墨主笔勾线（向上拔起的棱角峰线）
    ctx.beginPath();
    crest.forEach(([x, y], i) => { if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y); });
    ctx.strokeStyle = `rgba(${T.rgb},${T.crestA + 0.12})`;
    ctx.lineWidth = t === 2 ? 1.7 : 1.5;
    ctx.lineJoin = 'round';
    ctx.stroke();

    // 4) 披麻皴：自山腰向山脚方向（+y 向下外坡）拖出的弧形长笔
    const strokes = Math.round(span / 15);
    for (let i = 0; i < strokes; i++) {
      const x = xMin + rnd() * span;
      const idx = Math.min(n - 1, Math.max(0, Math.round((x - xMin) / step)));
      const yTop = crest[idx][1] + 6 + rnd() * Math.max(6, foot[idx][1] - crest[idx][1] - 18);
      const len = 12 + rnd() * 22;
      const yEnd = Math.min(foot[idx][1] + 6, yTop + len);
      if (yEnd <= yTop + 3) continue;
      ctx.strokeStyle = `rgba(${T.rgb},${0.07 + rnd() * 0.1})`;
      ctx.lineWidth = 0.9 + rnd() * 1.1;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(x, yTop);
      ctx.quadraticCurveTo(x + 3, (yTop + yEnd) * 0.5, x + 6, yEnd);
      ctx.stroke();
    }

    // 5) 点苔：山坡上部墨点簇
    for (let gI = 0; gI < span / 95; gI++) {
      const x = xMin + rnd() * span;
      const idx = Math.min(n - 1, Math.max(0, Math.round((x - xMin) / step)));
      const y0 = crest[idx][1] + 8 + rnd() * Math.max(4, (foot[idx][1] - crest[idx][1]) * 0.5);
      ctx.fillStyle = `rgba(${T.rgb},${0.22 + rnd() * 0.14})`;
      for (let k = 0; k < 4; k++) {
        ctx.beginPath();
        ctx.arc(x + (rnd() - 0.5) * 10, y0 + (rnd() - 0.5) * 7, 1 + rnd() * 1.1, 0, TAU);
        ctx.fill();
      }
    }

    // 6) 山谷云气：夹在山腰低处的一条薄云（只润山脚与山谷，不遮主峰）
    if (mistStamp && t < 2) {
      const cnt = Math.round(W / 270);
      const yCloud = t === 0 ? 64 : 118;
      for (let i = 0; i < cnt; i++) {
        const cx = ((i + 0.2 + rnd() * 0.55) / cnt) * W;
        ctx.save();
        ctx.globalAlpha = 0.36;
        ctx.translate(cx, yCloud + (rnd() - 0.5) * 10);
        ctx.scale(2.4, 0.36);
        ctx.drawImage(mistStamp, -80, -80, 160, 160);
        ctx.restore();
      }
    }
  }
  ctx.restore();
  void H;
}

/** 流雾长条贴图（tileable 感：两端渐隐，上下羽化） */
export function drawMistStrip(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  ctx.clearRect(0, 0, w, h);
  const rnd = mulberry(4401);
  for (let i = 0; i < 18; i++) {
    const cx = (0.05 + 0.9 * (i / 17)) * w + (rnd() - 0.5) * 8;
    const cy = h * (0.5 + Math.sin(i * 1.7) * 0.1 + (rnd() - 0.5) * 0.12);
    const rx = w * (0.065 + rnd() * 0.04);
    const ry = h * (0.2 + rnd() * 0.13);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(1, ry / rx);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
    g.addColorStop(0, 'rgba(245,240,226,0.62)');
    g.addColorStop(0.45, 'rgba(238,231,214,0.3)');
    g.addColorStop(1, 'rgba(238,231,214,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, rx, 0, TAU);
    ctx.fill();
    ctx.restore();
  }
  // 椭圆钟形渐隐遮罩：贴图四条边与四角 alpha 严格为 0，相邻流雾拼接/重叠绝不产生矩形接缝
  ctx.save();
  ctx.globalCompositeOperation = 'destination-in';
  ctx.translate(w * 0.5, h * 0.5);
  ctx.scale(1, h / w);
  const mask = ctx.createRadialGradient(0, 0, w * 0.2, 0, 0, w * 0.5);
  mask.addColorStop(0, 'rgba(0,0,0,1)');
  mask.addColorStop(0.62, 'rgba(0,0,0,0.85)');
  mask.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = mask;
  ctx.beginPath();
  ctx.arc(0, 0, w * 0.5, 0, TAU);
  ctx.fill();
  ctx.restore();
  ctx.globalCompositeOperation = 'source-over';
  // 清掉最外 1px 的量化残值（渐变终点四舍五入可能剩 1/255），确保四边 alpha 精确为 0
  ctx.clearRect(0, 0, w, 1);
  ctx.clearRect(0, h - 1, w, 1);
  ctx.clearRect(0, 0, 1, h);
  ctx.clearRect(w - 1, 0, 1, h);
}

/** 低空薄云（柔软扁平云团，无硬轮廓） */
export function drawLowCloud(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  ctx.clearRect(0, 0, w, h);
  const rnd = mulberry(5502);
  for (let i = 0; i < 10; i++) {
    const cx = w * (0.2 + 0.6 * (i / 9)) + (rnd() - 0.5) * 12;
    const cy = h * (0.5 + (rnd() - 0.5) * 0.18);
    const rx = w * (0.13 + rnd() * 0.06);
    const ry = h * (0.2 + rnd() * 0.1);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(1, ry / rx);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
    g.addColorStop(0, 'rgba(246,240,226,0.55)');
    g.addColorStop(0.55, 'rgba(240,233,216,0.26)');
    g.addColorStop(1, 'rgba(240,233,216,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, rx, 0, TAU);
    ctx.fill();
    ctx.restore();
  }
}

/** 落叶单片：枯金 / 朱砂两种叶色，尖椭圆叶身 + 主叶脉 */
export function drawLeaf(ctx: CanvasRenderingContext2D, w: number, h: number, variant: number): void {
  ctx.clearRect(0, 0, w, h);
  ctx.save();
  ctx.translate(w / 2, h / 2);
  const fill = variant === 1 ? '#b44a2e' : '#c39243';
  ctx.beginPath();
  ctx.moveTo(0, -11);
  ctx.bezierCurveTo(6.5, -5, 6.2, 5, 0, 10.5);
  ctx.bezierCurveTo(-6.2, 5, -6.5, -5, 0, -11);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.strokeStyle = 'rgba(46,30,18,0.78)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  // 侧高光半叶
  ctx.beginPath();
  ctx.moveTo(0, -9);
  ctx.bezierCurveTo(4.6, -4, 4.2, 4, 0, 9);
  ctx.closePath();
  ctx.fillStyle = 'rgba(255,226,170,0.28)';
  ctx.fill();
  // 主脉 + 叶柄
  ctx.beginPath();
  ctx.moveTo(0, -10);
  ctx.lineTo(0, 13.5);
  ctx.strokeStyle = 'rgba(54,34,18,0.8)';
  ctx.lineWidth = 1.2;
  ctx.stroke();
  ctx.restore();
}

export type SkyKind = 'trib' | 'strife' | 'desolation' | 'rim-trib' | 'rim-strife' | 'flash';

/**
 * 屏幕级天色（整体色温薄纱，中心极淡）与边缘特效（浓云压顶 / 血色残阳边 / 雷光闪边）。
 */
export function drawSkyTint(ctx: CanvasRenderingContext2D, w: number, h: number, kind: SkyKind): void {
  ctx.clearRect(0, 0, w, h);
  if (kind === 'trib') {
    // 天劫冷青墨蓝薄纱：中心只留极薄冷调（≤0.10），让雷电与法术在冷底上更亮
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, 'rgba(28,42,58,0.78)');
    g.addColorStop(0.3, 'rgba(44,58,76,0.30)');
    g.addColorStop(0.68, 'rgba(46,52,68,0.24)');
    g.addColorStop(1, 'rgba(24,34,48,0.66)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    return;
  }
  if (kind === 'strife') {
    // 死战残阳：铜茶褐暖金渐晕（叠在宣纸上呈古铜琥珀色，不发粉），中心极淡
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, 'rgba(72,36,14,0.86)');
    g.addColorStop(0.28, 'rgba(128,78,28,0.30)');
    g.addColorStop(0.65, 'rgba(110,52,20,0.24)');
    g.addColorStop(1, 'rgba(58,24,10,0.84)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    return;
  }
  if (kind === 'desolation') {
    const g = ctx.createRadialGradient(w / 2, h / 2, h * 0.22, w / 2, h / 2, w * 0.6);
    g.addColorStop(0, 'rgba(24,18,30,0)');
    g.addColorStop(1, 'rgba(20,14,26,0.68)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    return;
  }

  if (kind === 'rim-trib' || kind === 'flash') {
    const g = ctx.createRadialGradient(w / 2, h / 2, h * 0.36, w / 2, h / 2, w * 0.62);
    if (kind === 'rim-trib') {
      g.addColorStop(0, 'rgba(14,24,36,0)');
      g.addColorStop(0.66, 'rgba(20,34,50,0.42)');
      g.addColorStop(1, 'rgba(8,16,26,0.92)');
    } else {
      g.addColorStop(0, 'rgba(220,236,255,0)');
      g.addColorStop(0.7, 'rgba(206,230,255,0.34)');
      g.addColorStop(1, 'rgba(246,252,255,0.96)');
    }
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    if (kind === 'rim-trib') {
      // 压顶雷云：顶部浓淡不一的墨青云团（横向扁椭圆，边缘羽化）
      for (let i = 0; i < 9; i++) {
        const cx = w * ((i + 0.3) / 8.5);
        const rx = w * 0.095;
        const ry = h * (0.13 + (i % 3) * 0.025);
        const cg = ctx.createRadialGradient(cx, -ry * 0.25, ry * 0.1, cx, 0, rx);
        cg.addColorStop(0, 'rgba(14,22,32,0.88)');
        cg.addColorStop(0.6, 'rgba(20,30,44,0.46)');
        cg.addColorStop(1, 'rgba(20,30,44,0)');
        ctx.save();
        ctx.translate(cx, 0);
        ctx.scale(1, ry / rx);
        ctx.fillStyle = cg;
        ctx.beginPath();
        ctx.arc(0, 0, rx, 0, TAU);
        ctx.fill();
        ctx.restore();
      }
    } else {
      // 雷光闪边：四条边外 75px 以内的细电枝（在 960×540 高分辨率纹理上画，细而锐）
      const rnd = mulberry(6612);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      const startPts: [number, number, number, number][] = [
        [w * 0.12, 2, 0, 1], [w * 0.44, 2, 0, 1], [w * 0.78, 2, 0, 1],
        [2, h * 0.25, 1, 0], [2, h * 0.7, 1, 0], [w - 2, h * 0.3, -1, 0], [w - 2, h * 0.74, -1, 0],
        [w * 0.24, h - 2, 0, -1], [w * 0.64, h - 2, 0, -1],
      ];
      for (const [x0, y0, dx, dy] of startPts) {
        let x = x0, y = y0;
        ctx.beginPath();
        ctx.moveTo(x, y);
        for (let st = 0; st < 4; st++) {
          const stepLen = 12 + rnd() * 9;
          const side = (rnd() - 0.5) * 16;
          x += dx * stepLen - dy * side;
          y += dy * stepLen + dx * side;
          ctx.lineTo(x, y);
        }
        ctx.strokeStyle = 'rgba(140,200,255,0.38)';
        ctx.lineWidth = 3.2;
        ctx.stroke();
        ctx.strokeStyle = 'rgba(248,253,255,0.92)';
        ctx.lineWidth = 1.4;
        ctx.stroke();
      }
    }
    return;
  }

  // rim-strife：血色残阳外圈（深绛红浓边 + 铜金内过渡，中心全透）
  const g = ctx.createRadialGradient(w / 2, h / 2, h * 0.34, w / 2, h / 2, w * 0.62);
  g.addColorStop(0, 'rgba(80,14,6,0)');
  g.addColorStop(0.6, 'rgba(128,24,10,0.36)');
  g.addColorStop(0.84, 'rgba(96,16,8,0.76)');
  g.addColorStop(1, 'rgba(42,6,4,0.95)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  // 铜金残阳光晕内环（一圈柔暖金环，把深红与外圈分开）
  const ringG = ctx.createRadialGradient(w / 2, h / 2, h * 0.33, w / 2, h / 2, w * 0.53);
  ringG.addColorStop(0, 'rgba(232,164,72,0)');
  ringG.addColorStop(0.78, 'rgba(232,164,72,0)');
  ringG.addColorStop(0.92, 'rgba(236,172,76,0.16)');
  ringG.addColorStop(1, 'rgba(232,164,72,0)');
  ctx.fillStyle = ringG;
  ctx.fillRect(0, 0, w, h);
}
