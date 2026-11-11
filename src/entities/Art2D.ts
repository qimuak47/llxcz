/**
 * Canvas2D 绘制小工具（精英人形 / 神使共用）。
 *
 * 为什么抽这一层：这些文件全部是「烘焙期的 Canvas 绘制」，只用得到
 * 多边形填充、墨线、细线、地面光环这几件事。各写一份的结果是同一条墨线
 * 在三套美术里出现三种宽度算法 —— 风格就是这样散掉的。
 *
 * 约定：
 *   - 坐标系以纹理**左上角**为原点（Phaser `createCanvas` 的惯例），
 *     调用方自己把 cx/cy 传到中心；
 *   - 精灵尺寸一律用 `radius` 的倍数表达，换尺寸时不用改绘制代码；
 *   - 线宽有最小值（0.8px），否则小尺寸下墨线会碎成虚线。
 */
export const TAU = Math.PI * 2;

/** 墨色（与 PlayerArt / EnemyArt 同一支笔） */
export const INK = '#1a1208';
export const INK_RGB = 0x1a1208;
export const GOLD = 0xc9a227;
/** 肤色 / 须发 / 符纸 */
export const SKIN = 0xf2d6b8;
export const SKIN_SHADOW = 0xd9b795;
export const HAIR = 0x2a2230;
export const BEARD = 0xe9e4da;
export const PAPER = 0xf7f2e4;

export type Pt = [number, number];

export const hexOf = (c: number): string => '#' + c.toString(16).padStart(6, '0');

export const rgba = (c: number, a: number): string =>
  `rgba(${(c >> 16) & 255},${(c >> 8) & 255},${c & 255},${a})`;

export function polyPath(ctx: CanvasRenderingContext2D, pts: Pt[]): void {
  ctx.beginPath();
  for (let i = 0; i < pts.length; i++) {
    const [x, y] = pts[i];
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

export function fillPoly(ctx: CanvasRenderingContext2D, pts: Pt[], fill: string): void {
  polyPath(ctx, pts);
  ctx.fillStyle = fill;
  ctx.fill();
}

/** 给多边形描一条墨线（默认 0.92 不透明，压住形体的边） */
export function inkPoly(ctx: CanvasRenderingContext2D, pts: Pt[], lw: number, alpha = 0.92): void {
  polyPath(ctx, pts);
  ctx.strokeStyle = rgba(INK_RGB, alpha);
  ctx.lineWidth = lw;
  ctx.lineJoin = 'round';
  ctx.stroke();
}

export function line(
  ctx: CanvasRenderingContext2D,
  x1: number, y1: number, x2: number, y2: number,
  color: string, lw: number,
): void {
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.strokeStyle = color;
  ctx.lineWidth = lw;
  ctx.lineCap = 'round';
  ctx.stroke();
}

/** 圆弧路径（用于头盔、护肩、法相这类圆形部件） */
export function arcPath(
  ctx: CanvasRenderingContext2D,
  cx: number, cy: number, r: number,
  from = 0, to = TAU,
): void {
  ctx.beginPath();
  ctx.arc(cx, cy, r, from, to);
}

/** 脚下五行光环：椭圆贴地，不用整身发光（纸面上会糊成色斑） */
export function groundAura(
  ctx: CanvasRenderingContext2D,
  cx: number, cy: number, r: number,
  color: number,
  rx = 1.12, ry = 0.34,
): void {
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(cx, cy + r * 0.78, r * rx, r * ry, 0, 0, TAU);
  ctx.fillStyle = rgba(color, 0.22);
  ctx.fill();
  ctx.strokeStyle = rgba(color, 0.8);
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.restore();
}

/** 正多边形顶点（八边形甲片 / 法相刻度都用它，避免各处手写循环） */
export function ngon(cx: number, cy: number, r: number, sides: number, rot = -Math.PI / 2): Pt[] {
  const pts: Pt[] = [];
  for (let i = 0; i < sides; i++) {
    const a = rot + (i / sides) * TAU;
    pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
  }
  return pts;
}
