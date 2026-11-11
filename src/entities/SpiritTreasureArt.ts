/**
 * 先天灵宝美术：斩阎罗的红色刀刃弧光 + 三件灵宝的静态图标。
 *
 * 局内实体仍然用 Graphics 逐帧画动态部分（旋转、拖尾、符文环），
 * 这里只烘焙两类"每次都要重画会很贵"的东西：
 *   1. 斩阎罗劈砍的月牙刀光（512×512，一次性烘焙，之后只做 setScale / setAlpha）
 *   2. 坊市 / 图鉴用的灵宝图标（96×96，三件各一张）
 */
import Phaser from 'phaser';
import { bakeCanvasTexture } from '../utils/artCache';
import { SpiritTreasureId } from '../systems/SpiritTreasureSystem';

/** 圆角矩形路径（不用 ctx.roundRect，避免旧 WebView 不支持） */
function roundRectPath(
  ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number,
): void {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

/** 在画布上沿半径函数描一段弧 */
function arcPath(
  ctx: CanvasRenderingContext2D, cx: number, cy: number,
  rFn: (t: number) => number, a0: number, a1: number, steps = 48,
): void {
  for (let i = 0; i <= steps; i++) {
    const k = i / steps;
    const t = -1 + 2 * k;
    const a = a0 + (a1 - a0) * k;
    const r = rFn(t);
    const x = cx + Math.cos(a) * r;
    const y = cy + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
}

/**
 * 斩阎罗劈砍刀光：开口朝 +x 的红色月牙。
 * 外缘近乎白热、向内迅速衰减到透明，两端收窄，读作"刀刃扫过"而不是"霓虹圆弧"。
 */
export function slashCrescentTexture(scene: Phaser.Scene): string {
  return bakeCanvasTexture(scene, 'spirit/slash-crescent', 512, 512, (ctx, w, h) => {
    const cx = w / 2;
    const cy = h / 2;
    const a0 = -Math.PI / 3;
    const a1 = Math.PI / 3;
    // 刃带厚度：中央约 40px，两端收到近乎尖锋
    const outer = (t: number) => 238 - 28 * Math.pow(Math.abs(t), 1.6);
    const inner = (t: number) => 198 + 10 * Math.pow(Math.abs(t), 1.3);

    // 外层红光
    ctx.save();
    ctx.shadowColor = 'rgba(255, 38, 28, 0.9)';
    ctx.shadowBlur = 34;
    ctx.beginPath();
    arcPath(ctx, cx, cy, outer, a0, a1);
    for (let i = 48; i >= 0; i--) {
      const k = i / 48;
      const t = -1 + 2 * k;
      const a = a0 + (a1 - a0) * k;
      const r = inner(t);
      ctx.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
    }
    ctx.closePath();
    const grad = ctx.createRadialGradient(cx, cy, 130, cx, cy, 252);
    grad.addColorStop(0, 'rgba(255, 30, 20, 0)');
    grad.addColorStop(0.56, 'rgba(255, 40, 30, 0)');
    grad.addColorStop(0.66, 'rgba(214, 24, 20, 0.45)');
    grad.addColorStop(0.84, 'rgba(244, 54, 42, 0.95)');
    grad.addColorStop(0.94, 'rgba(255, 210, 190, 1)');
    grad.addColorStop(1, 'rgba(255, 120, 100, 0)');
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.restore();

    // 刃口白热细线
    ctx.beginPath();
    arcPath(ctx, cx, cy, (t) => outer(t) - 8, a0 + 0.04, a1 - 0.04, 42);
    ctx.strokeStyle = 'rgba(255, 246, 238, 0.9)';
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.stroke();

    // 后方余痕（两道更淡、更短的弧）
    for (let k = 1; k <= 2; k++) {
      ctx.beginPath();
      arcPath(ctx, cx, cy, (t) => outer(t) - 18 - k * 12, a0 + 0.10 + k * 0.12, a1 - 0.18, 32);
      ctx.strokeStyle = `rgba(255, 70, 55, ${0.22 / k})`;
      ctx.lineWidth = 9 - k * 3;
      ctx.lineCap = 'round';
      ctx.stroke();
    }

    // 刃口两端的火星
    for (let i = 0; i < 14; i++) {
      const side = i % 2 === 0 ? 1 : -1;
      const a = side > 0 ? a1 : a0;
      const r = outer(side) + 6 + Math.random() * 24;
      const x = cx + Math.cos(a + (Math.random() - 0.5) * 0.12) * r;
      const y = cy + Math.sin(a + (Math.random() - 0.5) * 0.12) * r;
      ctx.fillStyle = i % 3 === 0 ? 'rgba(255,255,255,0.95)' : 'rgba(255,90,70,0.85)';
      ctx.beginPath();
      ctx.arc(x, y, 1.4 + Math.random() * 1.8, 0, Math.PI * 2);
      ctx.fill();
    }
  });
}

/** 三件灵宝的静态图标（坊市卡片 / 图鉴预览共用） */
export function spiritTreasureIconTexture(scene: Phaser.Scene, id: SpiritTreasureId): string {
  return bakeCanvasTexture(scene, `spirit/icon/${id}`, 96, 96, (ctx) => {
    ctx.clearRect(0, 0, 96, 96);
    ctx.save();
    ctx.translate(48, 48);
    if (id === 'zhan_yan_luo') drawBladeIcon(ctx);
    else if (id === 'bu_gu_po_fa') drawRodIcon(ctx);
    else drawRopeIcon(ctx);
    ctx.restore();
  });
}

/** 斩阎罗：斜向红色长刀 */
function drawBladeIcon(ctx: CanvasRenderingContext2D): void {
  ctx.rotate(-Math.PI / 4);
  ctx.shadowColor = 'rgba(255, 40, 30, 0.85)';
  ctx.shadowBlur = 12;

  // 刀身（略带弧度的六边形）
  const blade: [number, number][] = [
    [-12, -4], [8, -5.5], [24, -2.5], [34, 6], [10, 4], [-12, 4],
  ];
  ctx.beginPath();
  blade.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
  ctx.closePath();
  const g = ctx.createLinearGradient(-12, 0, 34, 0);
  g.addColorStop(0, '#7f0000');
  g.addColorStop(0.65, '#d32f2f');
  g.addColorStop(1, '#ff8a80');
  ctx.fillStyle = g;
  ctx.fill();

  // 刃口高光
  ctx.shadowBlur = 0;
  ctx.beginPath();
  ctx.moveTo(8, -5.5);
  ctx.lineTo(24, -2.5);
  ctx.lineTo(34, 6);
  ctx.strokeStyle = 'rgba(255, 245, 238, 0.95)';
  ctx.lineWidth = 2;
  ctx.lineCap = 'round';
  ctx.stroke();

  // 护手
  ctx.beginPath();
  ctx.moveTo(-14, -10);
  ctx.lineTo(-14, 10);
  ctx.strokeStyle = '#ffd54f';
  ctx.lineWidth = 5;
  ctx.stroke();

  // 刀柄
  ctx.beginPath();
  ctx.moveTo(-14, 0);
  ctx.lineTo(-32, 0);
  ctx.strokeStyle = '#3e2723';
  ctx.lineWidth = 7;
  ctx.lineCap = 'round';
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255, 213, 79, 0.55)';
  ctx.lineWidth = 1.4;
  for (let x = -29; x <= -17; x += 5) {
    ctx.beginPath();
    ctx.moveTo(x, -3);
    ctx.lineTo(x + 2, 3);
    ctx.stroke();
  }

  // 刀首 + 红缨
  ctx.fillStyle = '#ffd54f';
  ctx.beginPath();
  ctx.arc(-33, 0, 3, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#d32f2f';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(-33, 0);
  ctx.quadraticCurveTo(-44, 8, -40, 18);
  ctx.stroke();
}

/** 不顾破法之责：银色短棍 + 金色符文环 */
function drawRodIcon(ctx: CanvasRenderingContext2D): void {
  // 符文环
  ctx.strokeStyle = 'rgba(255, 213, 79, 0.55)';
  ctx.lineWidth = 1.6;
  for (let i = 0; i < 3; i++) {
    ctx.beginPath();
    ctx.arc(0, 0, 30, i * 2.1, i * 2.1 + 1.1);
    ctx.stroke();
  }
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    ctx.fillStyle = 'rgba(255, 243, 196, 0.8)';
    ctx.beginPath();
    ctx.arc(Math.cos(a) * 30, Math.sin(a) * 30, 1.8, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.rotate(-Math.PI / 4);
  // 棍身描边 + 银面 + 高光
  ctx.fillStyle = '#37474f';
  roundRectPath(ctx, -22, -6, 44, 12, 6);
  ctx.fill();
  ctx.fillStyle = '#cfd8dc';
  roundRectPath(ctx, -21, -4.5, 42, 9, 4.5);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.65)';
  roundRectPath(ctx, -18, -2.8, 34, 2, 1);
  ctx.fill();

  // 两端金帽
  for (const x of [-22, 22]) {
    ctx.fillStyle = '#ffd54f';
    ctx.beginPath();
    ctx.arc(x, 0, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fff8e1';
    ctx.beginPath();
    ctx.arc(x - 1, -1.5, 1.8, 0, Math.PI * 2);
    ctx.fill();
  }
}

/** 缚苍龙：赤金绳索 + 龙首 */
function drawRopeIcon(ctx: CanvasRenderingContext2D): void {
  const pts: [number, number][] = [];
  for (let i = 0; i <= 24; i++) {
    const t = i / 24;
    const x = -34 + t * 64;
    const y = Math.sin(t * Math.PI * 2.2) * 14 + 8 - t * 18;
    pts.push([x, y]);
  }
  ctx.shadowColor = 'rgba(255, 213, 79, 0.7)';
  ctx.shadowBlur = 8;
  for (let i = 0; i < pts.length - 1; i++) {
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[i + 1];
    ctx.strokeStyle = i % 2 === 0 ? '#ffd54f' : '#d32f2f';
    ctx.lineWidth = 4.2 - (i / pts.length) * 1.4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  }
  ctx.shadowBlur = 0;

  // 龙首（朝右上）
  const [hx, hy] = pts[pts.length - 1];
  ctx.save();
  ctx.translate(hx, hy);
  ctx.rotate(-0.55);
  ctx.fillStyle = '#b71c1c';
  ctx.beginPath();
  ctx.moveTo(12, 0);
  ctx.lineTo(2, -7);
  ctx.lineTo(-8, -5);
  ctx.lineTo(-6, 0);
  ctx.lineTo(-8, 5);
  ctx.lineTo(2, 7);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = '#ffd54f';
  ctx.lineWidth = 1.4;
  ctx.stroke();
  // 角
  ctx.beginPath();
  ctx.moveTo(-2, -6);
  ctx.lineTo(-8, -13);
  ctx.strokeStyle = '#ffd54f';
  ctx.lineWidth = 2;
  ctx.stroke();
  // 眼
  ctx.fillStyle = '#fff8e1';
  ctx.beginPath();
  ctx.arc(3, -2, 1.8, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}
