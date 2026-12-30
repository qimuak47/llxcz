/**
 * 结算页 / 图鉴共享的水墨远山底纹与暗金分割线（呼应主菜单「黑金墨山」语言）。
 *
 * 绘制核心为纯 Canvas2D 函数（不闭包 scene、不读全局），可在独立静态页预览；
 * 纹理烘焙统一走 `bakeCanvasTexture`（返回带 `art/` 前缀的真实 key），
 * 画布宽高比严格等于最终显示宽高比，避免 setDisplaySize 拉伸变形。
 */
import type Phaser from 'phaser';
import { bakeCanvasTexture } from '../utils/artCache';

export type InkScrollStyle = 'gold' | 'crimson' | 'pedestal';

const TAU = Math.PI * 2;

function mulberry(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 连绵远山脊线：主峰群圆柔包络 + 极低频山势起伏（去掉高频正弦锯齿，避免读成黑色剪纸尖三角） */
function ridgeFn(rnd: () => number, count: number, widthScale = 1): (u: number) => number {
  // u ∈ [0, 1] → 峰高权重 0..1
  const peaks: { x: number; h: number; w: number }[] = [];
  for (let i = 0; i < count; i++) {
    peaks.push({
      x: ((i + 0.15 + rnd() * 0.7) / count),
      h: 0.45 + rnd() * 0.55,
      w: (0.085 + rnd() * 0.09) * widthScale,
    });
  }
  return (u: number): number => {
    let h = 0.04;
    for (const p of peaks) {
      const d = Math.abs(u - p.x) / p.w;
      if (d < 1) {
        // 圆顶峰形 (1-d^2)^1.35：峰顶导数为 0 不扎眼，山腰坡势自然舒缓
        const v = p.h * Math.pow(1 - d * d, 1.35);
        if (v > h) h = v;
      }
    }
    return h + Math.sin(u * 47) * 0.006 + Math.sin(u * 19) * 0.008;
  };
}

/** 水墨远山横卷 / 方幅底纹（山峰向上、山体向下延伸出画布底边，云雾留白） */
export function drawInkMountainScroll(
  ctx: CanvasRenderingContext2D, w: number, h: number, style: InkScrollStyle,
): void {
  ctx.clearRect(0, 0, w, h);
  const rnd = mulberry(style === 'gold' ? 9101 : style === 'crimson' ? 9203 : 9307);

  // 底部雾光底晕：给远山提供一层可读的亮雾，避免黑山融进黑底
  const mistRgb = style === 'gold' ? '214,186,120' : style === 'crimson' ? '220,112,88' : '201,168,106';
  const mg = ctx.createRadialGradient(w * 0.5, h * 0.62, h * 0.05, w * 0.5, h * 0.62, w * 0.48);
  mg.addColorStop(0, `rgba(${mistRgb},${style === 'pedestal' ? 0.10 : 0.13})`);
  mg.addColorStop(0.55, `rgba(${mistRgb},0.05)`);
  mg.addColorStop(1, `rgba(${mistRgb},0)`);
  ctx.save();
  ctx.translate(0, 0);
  ctx.scale(1, h / w);
  // 渐变在缩放坐标系中画椭圆，抵消之前的 createRadialGradient 圆形比例
  ctx.restore();
  ctx.fillStyle = mg;
  ctx.fillRect(0, 0, w, h);

  // 三层配置：由远及近，峰位越来越低、色越来越深（暗底上用暖灰远峰 + 墨黑近峦）
  const layers = style === 'pedestal'
    ? [
        { crestMin: 0.16, crestMax: 0.44, body: 'rgba(138,146,148,0.16)', ridge: 'rgba(201,168,106,0.20)', lineW: 1.0 },
        { crestMin: 0.34, crestMax: 0.62, body: 'rgba(46,56,62,0.56)', ridge: 'rgba(201,168,106,0.18)', lineW: 1.0 },
        { crestMin: 0.56, crestMax: 0.80, body: 'rgba(12,16,20,0.86)', ridge: 'rgba(201,168,106,0.15)', lineW: 1.1 },
      ]
    : [
        { crestMin: 0.10, crestMax: 0.36, body: style === 'gold' ? 'rgba(154,146,126,0.20)' : 'rgba(148,124,118,0.18)', ridge: `rgba(${mistRgb},0.32)`, lineW: 1.2 },
        { crestMin: 0.28, crestMax: 0.54, body: style === 'gold' ? 'rgba(48,54,54,0.72)' : 'rgba(52,34,36,0.72)', ridge: `rgba(${mistRgb},0.26)`, lineW: 1.2 },
        { crestMin: 0.50, crestMax: 0.74, body: 'rgba(12,15,18,0.90)', ridge: `rgba(${mistRgb},0.20)`, lineW: 1.4 },
      ];

  for (let i = 0; i < layers.length; i++) {
    const L = layers[i];
    const fn = ridgeFn(rnd, style === 'pedestal' ? 3 + i : 11 + i * 3, style === 'pedestal' ? 2.7 : 1);
    const pts: [number, number][] = [];
    const step = Math.max(2, w / 420);
    const n = Math.ceil(w / step);
    for (let k = 0; k <= n; k++) {
      const u = k / n;
      const weight = fn(u);
      // weight ∈ [0,1]：越大峰越高（y 越小）
      const y = h * (L.crestMax - (L.crestMax - L.crestMin) * weight);
      pts.push([u * w, y]);
    }
    // 山体填充（自底部到脊线）
    ctx.beginPath();
    ctx.moveTo(0, h);
    for (const [x, y] of pts) ctx.lineTo(x, y);
    ctx.lineTo(w, h);
    ctx.closePath();
    ctx.fillStyle = L.body;
    ctx.fill();

    // 山脊一线描金/浅墨勾线
    ctx.beginPath();
    pts.forEach(([x, y], idx) => { if (idx === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y); });
    ctx.strokeStyle = L.ridge;
    ctx.lineWidth = L.lineW;
    ctx.lineJoin = 'round';
    ctx.stroke();

    // 层间薄雾带：柔和衔接下一层山脚
    if (i < 2) {
      const bandY = h * (L.crestMax + 0.08);
      const bg = ctx.createLinearGradient(0, bandY - h * 0.05, 0, bandY + h * 0.05);
      bg.addColorStop(0, `rgba(${mistRgb},0)`);
      bg.addColorStop(0.5, `rgba(${mistRgb},${style === 'pedestal' ? 0.05 : 0.07})`);
      bg.addColorStop(1, `rgba(${mistRgb},0)`);
      ctx.fillStyle = bg;
      ctx.fillRect(0, bandY - h * 0.05, w, h * 0.1);
    }
  }

  // 山脚水墨留雾：底部 36% 渐隐部分墨色，避免近山在近黑底上压成一排硬黑底边（尤其结算按钮背后）
  ctx.save();
  ctx.globalCompositeOperation = 'destination-out';
  const footFade = ctx.createLinearGradient(0, h * 0.62, 0, h);
  footFade.addColorStop(0, 'rgba(0,0,0,0)');
  footFade.addColorStop(1, 'rgba(0,0,0,0.52)');
  ctx.fillStyle = footFade;
  ctx.fillRect(0, h * 0.62, w, h * 0.38);
  ctx.restore();
}

function buildGoldRuleGeometry(cx: number, y: number, halfSpan: number) {
  const gap = 10;
  const mainLines: [number, number, number, number][] = [
    [cx - halfSpan, y, cx - gap, y],
    [cx + gap, y, cx + halfSpan, y],
  ];
  // 靠中心一小段亮金副线，形成向中心汇聚的收束感
  const innerStart = halfSpan * 0.48;
  const accentLines: [number, number, number, number][] = [
    [cx - innerStart, y, cx - gap, y],
    [cx + gap, y, cx + innerStart, y],
  ];
  const diamonds: { x: number; y: number; r: number }[] = [
    { x: cx, y, r: 3.2 },
    { x: cx - halfSpan, y, r: 2.0 },
    { x: cx + halfSpan, y, r: 2.0 },
  ];
  return { mainLines, accentLines, diamonds };
}

/** 暗金分割线（纯 Canvas 版，供静态预览与烘焙纹理使用） */
export function drawInkGoldRuleCanvas(
  ctx: CanvasRenderingContext2D, cx: number, y: number, halfSpan: number, alpha = 1,
): void {
  const { mainLines, accentLines, diamonds } = buildGoldRuleGeometry(cx, y, halfSpan);
  ctx.save();
  ctx.lineWidth = 1;
  ctx.strokeStyle = `rgba(201,168,106,${0.42 * alpha})`;
  for (const [x0, y0, x1, y1] of mainLines) {
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
  }
  ctx.strokeStyle = `rgba(232,213,162,${0.78 * alpha})`;
  for (const [x0, y0, x1, y1] of accentLines) {
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
  }
  ctx.fillStyle = `rgba(216,180,116,${0.9 * alpha})`;
  for (const d of diamonds) {
    ctx.beginPath();
    ctx.moveTo(d.x - d.r, d.y);
    ctx.lineTo(d.x, d.y - d.r);
    ctx.lineTo(d.x + d.r, d.y);
    ctx.lineTo(d.x, d.y + d.r);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

/** 暗金分割线（Phaser Graphics 版，与 Canvas 版共用同一份几何数据） */
export function drawInkGoldRule(
  g: Phaser.GameObjects.Graphics, cx: number, y: number, halfSpan: number, alpha = 1,
): void {
  const { mainLines, accentLines, diamonds } = buildGoldRuleGeometry(cx, y, halfSpan);
  g.lineStyle(1, 0xc9a86a, 0.42 * alpha);
  for (const [x0, y0, x1, y1] of mainLines) g.lineBetween(x0, y0, x1, y1);
  g.lineStyle(1, 0xe8d5a2, 0.78 * alpha);
  for (const [x0, y0, x1, y1] of accentLines) g.lineBetween(x0, y0, x1, y1);
  for (const d of diamonds) {
    g.fillStyle(0xd8b474, 0.9 * alpha);
    g.fillTriangle(d.x - d.r, d.y, d.x, d.y - d.r, d.x, d.y + d.r);
    g.fillTriangle(d.x + d.r, d.y, d.x, d.y - d.r, d.x, d.y + d.r);
  }
}

/** 烘焙远山底纹纹理并返回带 'art/' 前缀的真实 key（画布尺寸与显示宽高比必须一致） */
export function bakeInkMountainTexture(
  scene: Phaser.Scene, key: string, pixelW: number, pixelH: number, style: InkScrollStyle,
): string {
  return bakeCanvasTexture(scene, key, Math.round(pixelW), Math.round(pixelH), (ctx, w, h) => {
    drawInkMountainScroll(ctx, w, h, style);
    void TAU;
  });
}
