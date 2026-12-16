/**
 * 法宝图标（v1.1.18 全套重画）。
 *
 * 上一版没有图标：所有法宝共用一枚「五行纹样」字形，再用品阶色染一下 ——
 * 结果就是青木符和召雷符长得一模一样，凡品和天品只差一层染色。
 *
 * 这一版给 33 件法宝各画一个专属器物形象，配色规则是：
 *   · **品阶色 = 主体色调**（凡品灰青 / 人品青绿 / 地品紫 / 天品金），
 *     这样在格子墙里扫一眼就知道哪几件是同品阶；
 *   · 每件再用自己的「个性色」做点缀（火丹赤、寒玉青、竹杖绿），
 *     避免同品阶内部也糊成一片；
 *   · 统一 1px 冷墨勾边 + 上缘受光，和妖兽 / 武器的墨线语言对齐。
 *
 * 为什么走 Canvas2D：法宝图标是「小物件靠轮廓认」的典型，需要渐变、圆角、
 * 阴影这类 `generateTexture` 给不了的东西；而且图标只在开店 / 开面板时烘一次，
 * 96×96 的画布 × 33 件成本可以忽略。
 */
import Phaser from 'phaser';
import { bakeCanvasTexture } from '../utils/artCache';
import { GRADE_COLORS, TREASURE_POOL, TreasureGrade } from '../systems/TreasureSystem';

/** id → 品阶：图标主色由它决定，避免在每张图上手抄一遍颜色 */
const GRADE_OF = new Map<string, TreasureGrade>(TREASURE_POOL.map(t => [t.id, t.grade]));

/** 图标画布边长（与灵宝图标同档，UI 里按 0.42×格子 缩放） */
const ICON_SIZE = 96;

type Ctx2D = CanvasRenderingContext2D;

// ===== 基础笔法 =====

function css(c: number, a = 1): string {
  return `rgba(${(c >> 16) & 0xff},${(c >> 8) & 0xff},${c & 0xff},${a})`;
}

/** 朝目标色插值：k=0 原色，k=1 目标色 */
function mix(c: number, target: number, k: number): number {
  const ch = (shift: number): number => {
    const a = (c >> shift) & 0xff;
    const b = (target >> shift) & 0xff;
    return Math.round(a + (b - a) * k) & 0xff;
  };
  return (ch(16) << 16) | (ch(8) << 8) | ch(0);
}

const lighten = (c: number, k: number): number => mix(c, 0xffffff, k);
const darken = (c: number, k: number): number => mix(c, 0x000000, k);

/** 器物统一墨线（比武器深一点：图标背景是暗色面板，靠亮面反衬） */
const INK = 'rgba(12,9,6,0.64)';

function path(ctx: Ctx2D, pts: number[][], close = true): void {
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
  if (close) ctx.closePath();
}

function fill(ctx: Ctx2D, pts: number[][], style: string | CanvasGradient,
  stroke: string | null = INK, lw = 1): void {
  path(ctx, pts);
  ctx.fillStyle = style;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lw;
    ctx.lineJoin = 'round';
    ctx.stroke();
  }
}

function bar(ctx: Ctx2D, x1: number, y1: number, x2: number, y2: number,
  color: string, w: number): void {
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.strokeStyle = color;
  ctx.lineWidth = w;
  ctx.lineCap = 'round';
  ctx.stroke();
}

function disc(ctx: Ctx2D, x: number, y: number, r: number,
  style: string | CanvasGradient, stroke: string | null = INK, lw = 1): void {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = style;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lw;
    ctx.stroke();
  }
}

/** 圆角矩形路径（不用 ctx.roundRect，旧 WebView 不支持） */
function roundRect(ctx: Ctx2D, x: number, y: number, w: number, h: number, r: number): void {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

/** 器物主色：上亮下暗的竖向渐变，`c` 是品阶色 */
function bodyGrad(ctx: Ctx2D, y0: number, y1: number, c: number): CanvasGradient {
  const g = ctx.createLinearGradient(0, y0, 0, y1);
  g.addColorStop(0, css(lighten(c, 0.72), 1));
  g.addColorStop(0.48, css(lighten(c, 0.16), 1));
  g.addColorStop(1, css(darken(c, 0.36), 1));
  return g;
}

/** 品阶底晕：让图标从暗色格子里「浮」出来，也能看出品阶 */
function gradeGlow(ctx: Ctx2D, c: number, r = 33): void {
  const g = ctx.createRadialGradient(0, 3, 0, 0, 3, r);
  g.addColorStop(0, css(c, 0.46));
  g.addColorStop(0.6, css(c, 0.18));
  g.addColorStop(1, css(c, 0));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 3, r, 0, Math.PI * 2);
  ctx.fill();
}

/** 局部加亮：给金属 / 玉器点一道高光 */
function glint(ctx: Ctx2D, x: number, y: number, r: number, a = 0.55, c = 0xffffff): void {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, css(c, a));
  g.addColorStop(1, css(c, 0));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
}

// ===== 各法宝图标 =====
// 约定：局部坐标原点 = 画布中心，Y 向下，尺寸控制在 ±30 内（留出投影余量）。

/** m1 猪鲜剑：竖置短剑（剑穗在柄下） */
function iconJian(ctx: Ctx2D, c: number): void {
  // 穗
  for (const [dx, a] of [[7, 0.8], [3, 0.55]] as [number, number][]) {
    ctx.beginPath();
    ctx.moveTo(0, 20);
    ctx.quadraticCurveTo(dx * 0.6, 26, dx + 2, 30);
    ctx.strokeStyle = `rgba(178,34,34,${a})`;
    ctx.lineWidth = 1.6;
    ctx.lineCap = 'round';
    ctx.stroke();
  }
  // 剑身
  fill(ctx, [[-3, 2], [3, 2], [2.4, -14], [0, -27], [-2.4, -14]], bodyGrad(ctx, -27, 3, c));
  bar(ctx, 0, -26, 0, 2, 'rgba(255,255,255,0.75)', 0.9);
  bar(ctx, 0.9, -22, 0.9, 0, 'rgba(10,8,6,0.35)', 0.6);
  glint(ctx, 0, -25, 4, 0.5);
  // 剑镡（如意小格）
  fill(ctx, [[-7, 1], [7, 1], [5, 5], [-5, 5]], css(lighten(c, 0.35), 1));
  // 柄 + 剑首
  fill(ctx, [[-2.4, 5], [2.4, 5], [2.4, 15], [-2.4, 15]], 'rgba(62,42,36,1)');
  for (let i = 0; i < 4; i++) bar(ctx, -2.2, 7 + i * 2.2, 2.2, 8.4 + i * 2.2, 'rgba(176,138,116,0.9)', 0.8);
  disc(ctx, 0, 17.5, 2.8, css(lighten(c, 0.4), 1));
}

/** m2 富硒琴：七弦琴（收腰琴身 + 岳山 + 雁足） */
function iconQin(ctx: Ctx2D, c: number): void {
  // 琴身：上下缘中段内收（古琴的「腰」），两端略宽
  ctx.beginPath();
  ctx.moveTo(-27, -7);
  ctx.quadraticCurveTo(-14, -9.6, 0, -6.6);
  ctx.quadraticCurveTo(14, -9.6, 27, -7);
  ctx.lineTo(26, 7);
  ctx.quadraticCurveTo(14, 5.2, 0, 8.6);
  ctx.quadraticCurveTo(-14, 5.2, -27, 7);
  ctx.closePath();
  const g = ctx.createLinearGradient(0, -9.6, 0, 8.6);
  g.addColorStop(0, css(lighten(c, 0.62), 1));
  g.addColorStop(0.45, css(c, 1));
  g.addColorStop(1, css(darken(c, 0.5), 1));
  ctx.fillStyle = g;
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1;
  ctx.lineJoin = 'round';
  ctx.stroke();

  // 岳山（右端琴桥）+ 龙龈（左端）
  fill(ctx, [[18, -7.6], [22.6, -7.2], [22.2, 7.4], [17.6, 7.8]], css(darken(c, 0.55), 1), null);
  fill(ctx, [[-24, -7.4], [-20.4, -7.6], [-20.4, 7.6], [-24, 7.4]], css(darken(c, 0.5), 1), null);
  // 七弦
  for (let i = 0; i < 7; i++) {
    const y = -5.4 + i * 1.9;
    bar(ctx, -20.4, y, 22.2, y, 'rgba(255,250,232,0.8)', 0.65);
  }
  // 两枚雁足（琴底支撑，画在琴面下缘）
  for (const x of [-8, 7]) disc(ctx, x, 10.2, 1.8, css(darken(c, 0.35), 1), null);
  // 上缘受光
  ctx.beginPath();
  ctx.moveTo(-26, -6.4);
  ctx.quadraticCurveTo(-14, -8.8, 0, -5.8);
  ctx.quadraticCurveTo(14, -8.8, 26, -6.4);
  ctx.strokeStyle = 'rgba(255,255,255,0.55)';
  ctx.lineWidth = 1.1;
  ctx.stroke();
}

/** m3 好甜塔：三层塔（亮檐 + 收腰塔身 + 塔刹） */
function iconPagoda(ctx: Ctx2D, c: number): void {
  const g = ctx.createLinearGradient(0, -28, 0, 22);
  g.addColorStop(0, css(lighten(c, 0.78), 1));
  g.addColorStop(0.55, css(lighten(c, 0.25), 1));
  g.addColorStop(1, css(darken(c, 0.35), 1));

  // 塔刹：刹杆 + 三颗相轮 + 宝珠
  bar(ctx, 0, -30, 0, -20, css(lighten(c, 0.6), 1), 1.4);
  for (const [y, r] of [[-28, 1.8], [-25, 2.2], [-22, 1.8]] as [number, number][]) {
    ctx.beginPath();
    ctx.ellipse(0, y, r * 1.6, r * 0.7, 0, 0, Math.PI * 2);
    ctx.fillStyle = css(lighten(c, 0.7), 1);
    ctx.fill();
  }

  for (let i = 0; i < 3; i++) {
    const top = -18 + i * 12.4;
    const halfW = 21 - i * 5;
    const eaveH = 5;
    // 檐：两端起翘的弧顶（用两点贝塞尔拼一条曲檐）
    ctx.beginPath();
    ctx.moveTo(-halfW, top + eaveH);
    ctx.quadraticCurveTo(-halfW * 0.72, top - 0.6, 0, top);
    ctx.quadraticCurveTo(halfW * 0.72, top - 0.6, halfW, top + eaveH);
    ctx.lineTo(halfW - 4.4, top + eaveH + 0.6);
    ctx.quadraticCurveTo(halfW * 0.5, top + 2.6, 0, top + 3.4);
    ctx.quadraticCurveTo(-halfW * 0.5, top + 2.6, -halfW + 4.4, top + eaveH + 0.6);
    ctx.closePath();
    ctx.fillStyle = g;
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 0.9;
    ctx.lineJoin = 'round';
    ctx.stroke();

    // 塔身
    const bh = 8.4;
    fill(ctx, [
      [-halfW + 5.2, top + eaveH], [halfW - 5.2, top + eaveH],
      [halfW - 6.4, top + eaveH + bh], [-halfW + 6.4, top + eaveH + bh],
    ], css(darken(c, 0.18), 1), 'rgba(12,9,6,0.55)', 0.8);
    // 拱门（暗）
    ctx.beginPath();
    ctx.moveTo(-2.2, top + eaveH + bh - 0.6);
    ctx.lineTo(-2.2, top + eaveH + 2.4);
    ctx.quadraticCurveTo(0, top + eaveH + 0.9, 2.2, top + eaveH + 2.4);
    ctx.lineTo(2.2, top + eaveH + bh - 0.6);
    ctx.closePath();
    ctx.fillStyle = 'rgba(16,12,8,0.62)';
    ctx.fill();
  }
  // 塔基
  fill(ctx, [[-14, 18], [14, 18], [16, 23], [-16, 23]], css(darken(c, 0.42), 1), INK, 0.9);
}

/** m4 吃油壶：提梁油壶 + 壶嘴挂一滴油 */
function iconOilPot(ctx: Ctx2D, c: number): void {
  // 提梁
  ctx.beginPath();
  ctx.arc(2, -2, 12, Math.PI * 1.05, Math.PI * 1.95);
  ctx.strokeStyle = css(darken(c, 0.35), 1);
  ctx.lineWidth = 3;
  ctx.stroke();
  // 壶身
  ctx.beginPath();
  ctx.ellipse(0, 8, 16, 14, 0, 0, Math.PI * 2);
  ctx.fillStyle = bodyGrad(ctx, -6, 22, c);
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1;
  ctx.stroke();
  // 肩 / 颈 / 盖
  fill(ctx, [[-7, -4], [7, -4], [6, -9], [-6, -9]], css(darken(c, 0.3), 1));
  disc(ctx, 0, -11, 5.4, css(lighten(c, 0.3), 1));
  disc(ctx, 0, -12.6, 1.6, css(darken(c, 0.5), 1), null);
  // 壶嘴（朝右上方）
  ctx.beginPath();
  ctx.moveTo(11, 2);
  ctx.quadraticCurveTo(20, -6, 24, -12);
  ctx.strokeStyle = css(darken(c, 0.25), 1);
  ctx.lineWidth = 5;
  ctx.lineCap = 'round';
  ctx.stroke();
  ctx.strokeStyle = css(lighten(c, 0.35), 0.8);
  ctx.lineWidth = 1.8;
  ctx.stroke();
  // 一滴油
  ctx.beginPath();
  ctx.moveTo(25, -13);
  ctx.quadraticCurveTo(28.5, -8, 25, -6);
  ctx.quadraticCurveTo(21.5, -8, 25, -13);
  ctx.fillStyle = css(0xffd54f, 0.95);
  ctx.fill();
  // 壶身油光
  ctx.beginPath();
  ctx.ellipse(-5, 5, 4.4, 6, -0.4, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(255,255,255,0.28)';
  ctx.fill();
}

/** m5 馄饨钟：古钟（钟钮 + 圆肩 + 外撇钟裙 + 乳钉） */
function iconBell(ctx: Ctx2D, c: number): void {
  // 钟钮：一个提环
  ctx.beginPath();
  ctx.arc(0, -23, 4.6, Math.PI, 0);
  ctx.strokeStyle = css(darken(c, 0.3), 1);
  ctx.lineWidth = 3;
  ctx.stroke();
  // 钮座
  fill(ctx, [[-7, -20], [7, -20], [5.4, -16], [-5.4, -16]], css(lighten(c, 0.2), 1));

  // 钟体：圆肩 → 直腹 → 钟裙外撇
  ctx.beginPath();
  ctx.moveTo(-5.6, -16);
  ctx.quadraticCurveTo(-13, -12, -12.4, 0);
  ctx.lineTo(-13.6, 10);
  ctx.quadraticCurveTo(-19, 15, -19, 18);
  ctx.lineTo(19, 18);
  ctx.quadraticCurveTo(19, 15, 13.6, 10);
  ctx.lineTo(12.4, 0);
  ctx.quadraticCurveTo(13, -12, 5.6, -16);
  ctx.closePath();
  const g = ctx.createLinearGradient(-19, 0, 19, 0);
  g.addColorStop(0, css(darken(c, 0.5), 1));
  g.addColorStop(0.3, css(lighten(c, 0.5), 1));
  g.addColorStop(0.55, css(c, 1));
  g.addColorStop(1, css(darken(c, 0.55), 1));
  ctx.fillStyle = g;
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1;
  ctx.stroke();

  // 钟口厚唇
  fill(ctx, [[-19.6, 18], [19.6, 18], [18.4, 22], [-18.4, 22]], css(darken(c, 0.5), 1), INK, 0.85);
  // 两道弦纹
  bar(ctx, -12.2, 2, 12.2, 2, 'rgba(12,9,6,0.4)', 1);
  bar(ctx, -13, 8, 13, 8, 'rgba(12,9,6,0.3)', 0.9);
  // 乳钉两排
  for (let i = 0; i < 3; i++) {
    for (const s of [-1, 1]) {
      disc(ctx, s * (4 + i * 3), -3.4, 1.25, css(lighten(c, 0.62), 1), null);
      disc(ctx, s * (4 + i * 3), 5, 1.1, css(lighten(c, 0.45), 0.95), null);
    }
  }
  // 左侧受光
  bar(ctx, -7.4, -12, -8.6, 6, 'rgba(255,255,255,0.35)', 1.8);
}

/** h1 青木符：竖条符纸（朱纹 + 木行边） */
function iconTalismanPaper(ctx: Ctx2D, c: number, rune: (ctx: Ctx2D) => void): void {
  fill(ctx, [[-10, -25], [10, -25], [10, 21], [0, 27], [-10, 21]],
    'rgba(238,229,206,0.98)', 'rgba(20,14,8,0.75)', 1);
  // 符头朱带
  fill(ctx, [[-10, -25], [10, -25], [10, -18], [-10, -18]], css(0xb03a2e, 0.92), null);
  // 两侧木行描边
  bar(ctx, -8.4, -15, -8.4, 18, css(c, 0.55), 1);
  bar(ctx, 8.4, -15, 8.4, 18, css(c, 0.55), 1);
  rune(ctx);
}

/** h1 青木符 */
function iconWoodTalisman(ctx: Ctx2D, c: number): void {
  iconTalismanPaper(ctx, c, (g) => {
    g.strokeStyle = 'rgba(40,30,20,0.85)';
    g.lineWidth = 1.4;
    g.lineCap = 'round';
    // 「木」形朱纹
    g.beginPath();
    g.moveTo(-5, -12); g.lineTo(5, -12);
    g.moveTo(0, -14); g.lineTo(0, 0);
    g.moveTo(-4.4, -6); g.lineTo(-7, 2);
    g.moveTo(4.4, -6); g.lineTo(7, 2);
    g.stroke();
    // 下方灵光点
    for (let i = 0; i < 3; i++) disc(g, -4 + i * 4, 8 + (i % 2) * 2, 1.1, css(c, 0.85), null);
  });
}

/** h8 斩妖符：符纸上画一柄小剑 */
function iconSlayTalisman(ctx: Ctx2D, c: number): void {
  iconTalismanPaper(ctx, c, (g) => {
    g.strokeStyle = 'rgba(40,30,20,0.85)';
    g.lineWidth = 1.4;
    g.lineCap = 'round';
    // 剑形
    g.beginPath();
    g.moveTo(0, -14); g.lineTo(0, 6);
    g.moveTo(-3.4, -10); g.lineTo(3.4, -10);
    g.moveTo(-2.6, 6); g.lineTo(2.6, 6);
    g.stroke();
    // 剑尖 + 斩痕
    g.beginPath();
    g.moveTo(-3, -15); g.lineTo(0, -17); g.lineTo(3, -15);
    g.stroke();
    g.beginPath();
    g.moveTo(-6, 12); g.lineTo(6, 9);
    g.strokeStyle = css(0xb03a2e, 0.9);
    g.stroke();
  });
}

/** h2 寒冰玉：玉牌 + 冰裂 */
function iconIceJade(ctx: Ctx2D, c: number): void {
  // 系绳
  bar(ctx, 0, -25, 0, -19, 'rgba(120,90,60,0.9)', 1.6);
  // 玉牌
  roundRect(ctx, -13, -19, 26, 36, 6);
  const g = ctx.createLinearGradient(-13, -19, 13, 17);
  g.addColorStop(0, 'rgba(255,255,255,0.98)');
  g.addColorStop(0.5, css(lighten(c, 0.6), 1));
  g.addColorStop(1, css(c, 1));
  ctx.fillStyle = g;
  ctx.fill();
  ctx.strokeStyle = 'rgba(12,9,6,0.75)';
  ctx.lineWidth = 1;
  ctx.stroke();
  // 冰裂纹
  ctx.strokeStyle = 'rgba(255,255,255,0.75)';
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  ctx.moveTo(-9, -14); ctx.lineTo(-2, -6); ctx.lineTo(-6, 2); ctx.lineTo(2, 10);
  ctx.moveTo(-2, -6); ctx.lineTo(7, -9); ctx.lineTo(10, -3);
  ctx.stroke();
  glint(ctx, -5, -10, 6, 0.5);
}

/** h3 烈火珠：火珠（背后一朵上升焰，珠体带流火纹） */
function iconFireBead(ctx: Ctx2D, c: number): void {
  // 背后的大焰：两条不对称侧缘 + 三个尖，重心朝右上
  ctx.beginPath();
  ctx.moveTo(-11, 2);
  ctx.quadraticCurveTo(-13, -12, -2, -16);
  ctx.quadraticCurveTo(0, -24, 4, -18);
  ctx.quadraticCurveTo(12, -20, 10, -8);
  ctx.quadraticCurveTo(8, 0, 2, 3);
  ctx.closePath();
  const fg = ctx.createLinearGradient(0, -24, 0, 4);
  fg.addColorStop(0, 'rgba(255,206,96,0.95)');
  fg.addColorStop(0.55, 'rgba(232,104,36,0.95)');
  fg.addColorStop(1, 'rgba(176,40,20,0.9)');
  ctx.fillStyle = fg;
  ctx.fill();
  // 焰心
  ctx.beginPath();
  ctx.moveTo(-4, 0);
  ctx.quadraticCurveTo(-5, -9, 1, -12);
  ctx.quadraticCurveTo(6, -9, 4, 0);
  ctx.closePath();
  ctx.fillStyle = 'rgba(255,244,196,0.85)';
  ctx.fill();

  // 珠体压住焰的下半
  const g = ctx.createRadialGradient(-5, 4, 2, 0, 10, 16);
  g.addColorStop(0, 'rgba(255,250,228,1)');
  g.addColorStop(0.42, css(lighten(c, 0.45), 1));
  g.addColorStop(1, css(darken(c, 0.5), 1));
  disc(ctx, 0, 10, 13.4, g, INK, 1.1);
  // 流火纹
  ctx.strokeStyle = 'rgba(255,246,205,0.5)';
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.arc(0, 10, 8.2, 0.7, 2.7);
  ctx.stroke();
  glint(ctx, -5, 5, 5, 0.5);
}

/** h4 庚金钉：斜置金钉（扁平钉帽 + 长锥钉身） */
function iconNail(ctx: Ctx2D, c: number): void {
  ctx.save();
  ctx.rotate(-Math.PI / 4);
  // 钉身：从帽下一直收到尖
  fill(ctx, [[-6, -3.4], [10, -2.2], [22, 0], [10, 2.2], [-6, 3.4]],
    bodyGrad(ctx, -3.4, 3.4, c));
  // 扁平钉帽（圆盘侧看）
  ctx.beginPath();
  ctx.ellipse(-9, 0, 4.2, 8.6, 0, 0, Math.PI * 2);
  ctx.fillStyle = css(lighten(c, 0.35), 1);
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(-9.6, 0, 2, 6.6, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  ctx.fill();
  // 钉身棱线
  bar(ctx, -6, -0.2, 20, -0.2, 'rgba(255,255,255,0.6)', 0.9);
  bar(ctx, -6, 1.6, 16, 1.6, 'rgba(12,9,6,0.3)', 0.8);
  ctx.restore();
  glint(ctx, 17, 0, 4, 0.45);
}

/** h5 厚土印：方形印章（覆斗钮 + 印面刻「田」） */
function iconSeal(ctx: Ctx2D, c: number): void {
  // 覆斗钮：正梯形（印章最典型的钮形，和挂锁的圆拱一眼分开）
  fill(ctx, [[-8.4, -8], [8.4, -8], [5, -20], [-5, -20]],
    css(darken(c, 0.22), 1), INK, 0.95);
  bar(ctx, -7.4, -9.4, 7.4, -9.4, 'rgba(255,255,255,0.3)', 1);
  // 印身
  fill(ctx, [[-16, -6], [16, -6], [16, 20], [-16, 20]], bodyGrad(ctx, -6, 20, c));
  // 印面「田」刻纹（占满正面，是它最强的辨识特征）
  ctx.strokeStyle = 'rgba(255,246,214,0.92)';
  ctx.lineWidth = 1.6;
  ctx.strokeRect(-9, 2, 18, 10);
  bar(ctx, 0, 2, 0, 12, 'rgba(255,246,214,0.92)', 1.6);
  // 印身上缘阴影 + 左右受光
  bar(ctx, -16, -5.2, 16, -5.2, 'rgba(12,9,6,0.4)', 1.1);
  bar(ctx, -14.6, -2, -14.6, 18, 'rgba(255,255,255,0.22)', 1.4);
  // 底座
  fill(ctx, [[-16, 20], [16, 20], [14.6, 23], [-14.6, 23]], css(darken(c, 0.5), 1), null);
}

/** h6 聚灵佩：圆形玉佩（中孔 + 云纹 + 穗） */
function iconPendant(ctx: Ctx2D, c: number): void {
  bar(ctx, 0, -27, 0, -20, 'rgba(150,110,70,0.9)', 1.6);
  const g = ctx.createRadialGradient(-6, -8, 2, 0, 0, 24);
  g.addColorStop(0, css(lighten(c, 0.65), 1));
  g.addColorStop(0.6, css(c, 1));
  g.addColorStop(1, css(darken(c, 0.4), 1));
  disc(ctx, 0, 0, 20, g, 'rgba(12,9,6,0.8)', 1.1);
  disc(ctx, 0, 0, 6.4, 'rgba(10,8,6,0.72)', 'rgba(255,255,255,0.35)', 0.8);
  // 云纹
  ctx.strokeStyle = 'rgba(255,255,255,0.5)';
  ctx.lineWidth = 1.1;
  for (const a of [-0.7, 0.5, 2.2, 3.6]) {
    ctx.beginPath();
    ctx.arc(Math.cos(a) * 12.6, Math.sin(a) * 12.6, 3.6, a, a + 2.1);
    ctx.stroke();
  }
  // 穗
  for (const dx of [-2.4, 1.6]) {
    ctx.beginPath();
    ctx.moveTo(0, 20);
    ctx.quadraticCurveTo(dx, 25, dx * 1.6, 28);
    ctx.strokeStyle = 'rgba(178,34,34,0.75)';
    ctx.lineWidth = 1.4;
    ctx.stroke();
  }
  glint(ctx, -6, -8, 7, 0.4);
}

/** h7 疾风环：环 + 风痕 */
function iconWindRing(ctx: Ctx2D, c: number): void {
  // 风痕（三条弧，越远越淡）
  for (const [r, a, w] of [[26, 0.5, 1.4], [29, 0.3, 1.1], [23, 0.65, 1]] as [number, number, number][]) {
    ctx.beginPath();
    ctx.arc(0, 2, r, -2.5, -0.6);
    ctx.strokeStyle = css(c, a);
    ctx.lineWidth = w;
    ctx.lineCap = 'round';
    ctx.stroke();
  }
  // 环
  ctx.beginPath();
  ctx.arc(0, 2, 15, 0, Math.PI * 2);
  ctx.strokeStyle = css(darken(c, 0.35), 1);
  ctx.lineWidth = 6;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, 2, 15, 0, Math.PI * 2);
  ctx.strokeStyle = css(c, 0.95);
  ctx.lineWidth = 3.4;
  ctx.stroke();
  // 环上一道高光
  ctx.beginPath();
  ctx.arc(0, 2, 15, -2.5, -1.2);
  ctx.strokeStyle = 'rgba(255,255,255,0.75)';
  ctx.lineWidth = 1.4;
  ctx.stroke();
  // 环心风旋
  ctx.beginPath();
  ctx.arc(0, 2, 5.4, 0.4, 4.4);
  ctx.strokeStyle = css(lighten(c, 0.4), 0.9);
  ctx.lineWidth = 1.5;
  ctx.stroke();
}

/** h9 噬魂幡：幡杆 + 飘幡 + 魂点 */
function iconBanner(ctx: Ctx2D, c: number): void {
  // 杆
  bar(ctx, -16, -26, -16, 22, 'rgba(78,52,46,1)', 2.6);
  bar(ctx, -16.8, -25, -16.8, 20, 'rgba(150,116,100,0.8)', 0.9);
  disc(ctx, -16, -27, 2.4, css(lighten(c, 0.4), 1), null);
  // 幡布（左接杆、右侧飘起）
  ctx.beginPath();
  ctx.moveTo(-14, -22);
  ctx.quadraticCurveTo(6, -26, 22, -16);
  ctx.quadraticCurveTo(10, -6, 20, 4);
  ctx.quadraticCurveTo(2, 2, -14, 6);
  ctx.closePath();
  const g = ctx.createLinearGradient(-14, -22, 22, 4);
  g.addColorStop(0, css(darken(c, 0.45), 1));
  g.addColorStop(0.6, css(c, 0.95));
  g.addColorStop(1, css(darken(c, 0.2), 0.9));
  ctx.fillStyle = g;
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1;
  ctx.stroke();
  // 幡上魂纹
  ctx.strokeStyle = 'rgba(255,255,255,0.55)';
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.moveTo(-6, -14); ctx.quadraticCurveTo(4, -12, 10, -6);
  ctx.moveTo(-6, -6); ctx.quadraticCurveTo(1, -4, 6, 0);
  ctx.stroke();
  // 逸出的魂点
  for (const [x, y, r] of [[10, 8, 1.7], [16, 12, 1.3], [6, 14, 1.1]] as [number, number, number][]) {
    disc(ctx, x, y, r, css(lighten(c, 0.6), 0.85), null);
  }
}

/** e1 灵山竹杖：竹杖（带节与竹叶） */
function iconBamboo(ctx: Ctx2D, c: number): void {
  ctx.save();
  ctx.rotate(0.28);
  // 竹节段（三段，节处略粗）
  const segs: [number, number][] = [[-24, -8], [-6, 10], [12, 28]];
  for (const [y0, y1] of segs) {
    fill(ctx, [[-4.2, y0], [4.2, y0], [4.2, y1], [-4.2, y1]], bodyGrad(ctx, y0, y1, c));
    // 高光
    bar(ctx, -1.6, y0 + 1.5, -1.6, y1 - 1.5, 'rgba(255,255,255,0.32)', 1.6);
    // 节环
    bar(ctx, -5.4, y0, 5.4, y0, css(darken(c, 0.45), 1), 2);
  }
  // 竹叶两片
  for (const [x, y, rot] of [[4, -10, -0.5], [7, -3, 0.35]] as [number, number, number][]) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    ctx.beginPath();
    ctx.ellipse(6, 0, 9, 3, 0, 0, Math.PI * 2);
    ctx.fillStyle = css(c, 0.92);
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 0.8;
    ctx.stroke();
    ctx.restore();
  }
  ctx.restore();
}

/** e2 玄冰寒玉：深色冰晶（六棱柱 + 内部寒芯） */
function iconDarkIceJade(ctx: Ctx2D, c: number): void {
  // 背后冰棱（两根细碎，压暗）
  for (const [x, h] of [[-17, 13], [15, 16]] as [number, number][]) {
    fill(ctx, [[x - 3, 12], [x + 3, 12], [x, 12 - h]], css(lighten(c, 0.4), 0.6), null);
  }
  // 主晶体：上尖下方的六棱
  const crystal: number[][] = [
    [0, -27], [12, -12], [12, 10], [0, 22], [-12, 10], [-12, -12],
  ];
  fill(ctx, crystal, bodyGrad(ctx, -27, 22, c), 'rgba(6,10,18,0.9)', 1.2);
  // 三个棱面：左暗右亮，中面留空 → 读「有厚度」
  fill(ctx, [[0, -27], [-12, -12], [-12, 10], [0, 22]], 'rgba(10,20,34,0.42)', null);
  fill(ctx, [[0, -27], [12, -12], [12, 10], [0, 22]], 'rgba(255,255,255,0.16)', null);
  // 内部寒芯 + 冰裂
  ctx.beginPath();
  ctx.moveTo(0, -18);
  ctx.lineTo(3.6, -6);
  ctx.lineTo(-1, 2);
  ctx.lineTo(2, 12);
  ctx.strokeStyle = 'rgba(226,250,255,0.85)';
  ctx.lineWidth = 1.3;
  ctx.stroke();
  glint(ctx, -3, -10, 8, 0.4);
  glint(ctx, 4, 6, 5, 0.25);
}

/** e3 九转火丹：丹丸（九转螺旋 + 外绕丹气） */
function iconFirePill(ctx: Ctx2D, c: number): void {
  // 丹气：两道上扬的弧（不是火苗，避免和烈火珠撞）
  for (const [r, a0, a1, w, al] of [
    [20, 3.4, 5.4, 2.2, 0.3], [23, 3.2, 5, 1.4, 0.18],
  ] as [number, number, number, number, number][]) {
    ctx.beginPath();
    ctx.arc(0, 4, r, a0, a1);
    ctx.strokeStyle = css(lighten(c, 0.5), al);
    ctx.lineWidth = w;
    ctx.lineCap = 'round';
    ctx.stroke();
  }
  // 丹丸
  const g = ctx.createRadialGradient(-5, -1, 2, 0, 4, 19);
  g.addColorStop(0, 'rgba(255,250,226,1)');
  g.addColorStop(0.4, css(lighten(c, 0.45), 1));
  g.addColorStop(1, css(darken(c, 0.55), 1));
  disc(ctx, 0, 4, 16, g, 'rgba(40,10,4,0.8)', 1.2);
  // 九转螺旋（丹纹）
  ctx.beginPath();
  for (let i = 0; i <= 64; i++) {
    const t = i / 64;
    const a = t * Math.PI * 4.2 + 0.6;
    const r = 3 + t * 11;
    const x = Math.cos(a) * r;
    const y = 4 + Math.sin(a) * r * 0.86;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.strokeStyle = 'rgba(126,26,12,0.48)';
  ctx.lineWidth = 1.3;
  ctx.stroke();
  // 火气上浮的三点
  for (const [x, y] of [[-8, -16], [3, -21], [11, -13]] as [number, number][]) {
    disc(ctx, x, y, 1.2, 'rgba(255,214,110,0.8)', null);
  }
  glint(ctx, -6, 0, 5, 0.5);
}

/** e4 天罡金剑：长剑 + 七星 */
function iconStarSword(ctx: Ctx2D, c: number): void {
  ctx.save();
  ctx.rotate(-0.62);
  // 剑身
  fill(ctx, [[-3.4, -10], [3.4, -10], [2.6, 20], [0, 29], [-2.6, 20]], bodyGrad(ctx, -10, 29, c));
  bar(ctx, 0, 26, 0, -9, 'rgba(255,255,255,0.65)', 1);
  // 七星
  for (let i = 0; i < 7; i++) {
    const y = 24 - i * 5;
    const x = (i % 2 ? 1.2 : -1.2);
    disc(ctx, x, y, 1.05, 'rgba(255,255,255,0.9)', null);
  }
  // 剑镡 + 柄 + 首
  fill(ctx, [[-8, -12], [8, -12], [7, -9], [-7, -9]], css(lighten(c, 0.35), 1));
  fill(ctx, [[-2.6, -12], [2.6, -12], [2.6, -21], [-2.6, -21]], 'rgba(62,42,36,1)');
  disc(ctx, 0, -23, 2.6, css(lighten(c, 0.45), 1));
  ctx.restore();
}

/** e5 地脉灵珠：土珠（珠面刻山脊，外绕两道地脉） */
function iconEarthOrb(ctx: Ctx2D, c: number): void {
  const g = ctx.createRadialGradient(-6, -5, 3, 0, 3, 21);
  g.addColorStop(0, css(lighten(c, 0.7), 1));
  g.addColorStop(0.5, css(c, 1));
  g.addColorStop(1, css(darken(c, 0.5), 1));
  disc(ctx, 0, 1, 18, g, 'rgba(24,16,8,0.85)', 1.2);
  // 珠面山脊：三峰，峰线朝上、底部压暗
  ctx.beginPath();
  ctx.moveTo(-13, 8);
  ctx.lineTo(-6.5, -3);
  ctx.lineTo(-2, 3.5);
  ctx.lineTo(3, -7);
  ctx.lineTo(12, 8);
  ctx.strokeStyle = 'rgba(46,28,12,0.7)';
  ctx.lineWidth = 1.5;
  ctx.lineJoin = 'round';
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(-13, 8);
  ctx.lineTo(-6.5, -3);
  ctx.lineTo(-2, 3.5);
  ctx.lineTo(3, -7);
  ctx.lineTo(12, 8);
  ctx.strokeStyle = 'rgba(255,236,190,0.65)';
  ctx.lineWidth = 0.7;
  ctx.stroke();
  // 外绕地脉：两道不闭合的环
  for (const [r, a] of [[24, 0.55], [27, 0.3]] as [number, number][]) {
    ctx.beginPath();
    ctx.ellipse(0, 3, r, r * 0.42, -0.42, 0.3, 3.3);
    ctx.strokeStyle = css(lighten(c, 0.35), a);
    ctx.lineWidth = 1.4;
    ctx.stroke();
  }
  glint(ctx, -6, -5, 6, 0.4);
}

/** e6 万灵宝匣：宝匣（开盖 + 溢出灵光） */
function iconChest(ctx: Ctx2D, c: number): void {
  // 灵光
  for (const [x, y] of [[-8, -20], [3, -24], [10, -18]] as [number, number][]) {
    ctx.beginPath();
    ctx.moveTo(x, y - 5);
    ctx.lineTo(x + 3.4, y);
    ctx.lineTo(x, y + 5);
    ctx.lineTo(x - 3.4, y);
    ctx.closePath();
    ctx.fillStyle = css(lighten(c, 0.7), 0.85);
    ctx.fill();
  }
  // 箱体
  fill(ctx, [[-17, 0], [17, 0], [17, 19], [-17, 19]], bodyGrad(ctx, 0, 19, c));
  // 箱盖（后倾）
  fill(ctx, [[-17, 0], [-10, -9], [18, -9], [17, 0]], css(lighten(c, 0.4), 1));
  // 金属包边 + 锁扣
  for (const x of [-11, 11]) fill(ctx, [[x - 1.6, 0], [x + 1.6, 0], [x + 1.6, 19], [x - 1.6, 19]],
    css(lighten(c, 0.55), 0.9), null);
  fill(ctx, [[-3, -3], [3, -3], [3, 6], [-3, 6]], css(lighten(c, 0.6), 1), INK, 0.8);
  disc(ctx, 0, 1.4, 1.4, 'rgba(40,28,10,0.8)', null);
  bar(ctx, -17, 0.6, 17, 0.6, 'rgba(12,9,6,0.45)', 1.1);
}

/** e7 停云风波锁：云纹挂锁（放大到与其他器物同量级） */
function iconLock(ctx: Ctx2D, c: number): void {
  // 锁梁
  ctx.beginPath();
  ctx.arc(0, -11, 11, Math.PI * 1.02, Math.PI * 1.98);
  ctx.strokeStyle = css(darken(c, 0.45), 1);
  ctx.lineWidth = 4;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, -11, 11, Math.PI * 1.1, Math.PI * 1.8);
  ctx.strokeStyle = css(lighten(c, 0.45), 0.8);
  ctx.lineWidth = 1.4;
  ctx.stroke();
  // 锁体（上窄下宽的梯形，中式挂锁的形制）
  fill(ctx, [[-12, -6], [12, -6], [16, 20], [-16, 20]], bodyGrad(ctx, -6, 20, c));
  // 锁面云纹（两朵卷云对称）
  ctx.strokeStyle = 'rgba(255,255,255,0.62)';
  ctx.lineWidth = 1.3;
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.arc(s * 8.4, 5, 5, s > 0 ? 1.2 : -1.4, s > 0 ? 5.4 : 2.4);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(s * 8.4, 5, 2, s > 0 ? 2.6 : 0.2, s > 0 ? 6.2 : 3.4);
    ctx.stroke();
  }
  // 锁孔（匙孔：圆 + 竖槽）
  disc(ctx, 0, 4.4, 3, 'rgba(14,10,6,0.85)', null);
  fill(ctx, [[-1.2, 5.6], [1.2, 5.6], [1.9, 12], [-1.9, 12]], 'rgba(14,10,6,0.85)', null);
  bar(ctx, -11.4, -5.2, 11.4, -5.2, 'rgba(255,255,255,0.5)', 1.3);
}

/** e8 召雷符：符纸 + 雷纹 */
function iconThunderTalisman(ctx: Ctx2D, c: number): void {
  iconTalismanPaper(ctx, c, (g) => {
    // 闪电
    g.beginPath();
    g.moveTo(2, -15);
    g.lineTo(-4.5, -1);
    g.lineTo(0.5, -1);
    g.lineTo(-2.5, 10);
    g.lineTo(5, -3);
    g.lineTo(0.4, -3);
    g.lineTo(4, -15);
    g.closePath();
    g.fillStyle = css(lighten(c, 0.55), 0.95);
    g.fill();
    g.strokeStyle = 'rgba(30,22,12,0.7)';
    g.lineWidth = 0.9;
    g.stroke();
    // 雷点
    for (const [x, y] of [[-5.4, 13], [5.2, 14]] as [number, number][]) {
      disc(g, x, y, 1.2, css(lighten(c, 0.5), 0.9), null);
    }
  });
}

/** e9 移花接木龛：小神龛（双檐 + 拱门 + 新芽） */
function iconShrine(ctx: Ctx2D, c: number): void {
  // 屋顶两层瓦檐
  fill(ctx, [[-20, -6], [-13, -14], [13, -14], [20, -6]], css(darken(c, 0.35), 1), INK, 1);
  fill(ctx, [[-16, -13], [-10, -20], [10, -20], [16, -13]], css(lighten(c, 0.25), 1), INK, 1);
  bar(ctx, 0, -25, 0, -20, css(lighten(c, 0.5), 1), 1.6);
  // 龛体
  fill(ctx, [[-15, -5], [15, -5], [15, 20], [-15, 20]], bodyGrad(ctx, -5, 20, c));
  // 拱门（内凹暗部 + 圆拱顶）
  ctx.beginPath();
  ctx.moveTo(-8.4, 19);
  ctx.lineTo(-8.4, 0);
  ctx.quadraticCurveTo(0, -9, 8.4, 0);
  ctx.lineTo(8.4, 19);
  ctx.closePath();
  ctx.fillStyle = css(darken(c, 0.6), 1);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.3)';
  ctx.lineWidth = 0.9;
  ctx.stroke();
  // 龛里的新芽（茎 + 两叶）
  bar(ctx, 0, 17, 0, 6, 'rgba(126,196,116,1)', 1.6);
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.ellipse(s * 4.2, 7 + (s > 0 ? 2 : 0), 5, 2.3, s * 0.52, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(152,222,132,0.95)';
    ctx.fill();
  }
  // 基座
  fill(ctx, [[-18, 20], [18, 20], [18, 24], [-18, 24]], css(darken(c, 0.5), 1), null);
}

/** t1 月彩花芍氅：披氅（双袖外张 + 交领 + 下摆褶皱 + 花饰 + 月） */
function iconCloak(ctx: Ctx2D, c: number): void {
  // 月（右上角，压在氅外）
  disc(ctx, 17, -19, 6, css(lighten(c, 0.78), 0.95), null);
  disc(ctx, 20.4, -21.4, 5.2, 'rgba(18,14,24,0.92)', null);

  // 氅身：肩线 → 双袖 → 下摆（外扩、带两道褶）
  ctx.beginPath();
  ctx.moveTo(-7, -20);
  ctx.quadraticCurveTo(-14, -16, -22, -2);   // 左袖外缘
  ctx.lineTo(-15, 3);                        // 左袖口
  ctx.quadraticCurveTo(-18, 12, -17, 22);    // 左侧下摆
  ctx.quadraticCurveTo(0, 26, 17, 22);
  ctx.quadraticCurveTo(18, 12, 15, 3);
  ctx.lineTo(22, -2);                        // 右袖口
  ctx.quadraticCurveTo(14, -16, 7, -20);
  ctx.closePath();
  const g = ctx.createLinearGradient(0, -22, 0, 24);
  g.addColorStop(0, css(lighten(c, 0.6), 1));
  g.addColorStop(0.5, css(c, 1));
  g.addColorStop(1, css(darken(c, 0.48), 1));
  ctx.fillStyle = g;
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.1;
  ctx.lineJoin = 'round';
  ctx.stroke();

  // 交领（V 字，右衽：右片压左片）
  ctx.beginPath();
  ctx.moveTo(-7, -20);
  ctx.lineTo(1.4, -3);
  ctx.lineTo(9, -20);
  ctx.strokeStyle = 'rgba(255,255,255,0.75)';
  ctx.lineWidth = 1.6;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(1.4, -3);
  ctx.lineTo(3.4, 14);
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.lineWidth = 1.2;
  ctx.stroke();

  // 下摆褶皱
  for (const x of [-9, 0, 9]) {
    bar(ctx, x, 6, x + (x > 0 ? 1.6 : x < 0 ? -1.6 : 0), 21, 'rgba(255,255,255,0.22)', 1.1);
  }

  // 花饰（三朵芍药，沿左襟排布）
  for (const [x, y, r] of [[-6, 2, 3.6], [-2, 10, 2.8], [-10, 10, 2.4]] as [number, number, number][]) {
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      disc(ctx, x + Math.cos(a) * r * 0.6, y + Math.sin(a) * r * 0.6, r * 0.5,
        'rgba(255,244,252,0.9)', null);
    }
    disc(ctx, x, y, 1.1, css(0xffe082, 1), null);
  }
}

/** t2 混沌玄冰：冰晶簇（暗紫芯 + 品阶金边） */
function iconChaosIce(ctx: Ctx2D, c: number): void {
  // 背后混沌气
  glint(ctx, 0, 2, 26, 0.5, 0x2a1f3d);

  const shards: [number, number, number, number, number][] = [
    [-13, 18, -9, -20, 0.9], [1, 20, 2, -27, 1.1], [14, 18, 10, -14, 0.8],
  ];
  for (const [x0, y0, x1, y1, k] of shards) {
    const hw = 6.6 * k;
    // 晶体：外轮廓填暗紫，边缘用品阶色描一圈「光边」
    const pts: number[][] = [
      [x0 - hw, y0], [x0 + hw, y0], [x1 + hw * 0.42, y1 + 5], [x1, y1], [x1 - hw * 0.42, y1 + 5],
    ];
    const g = ctx.createLinearGradient(x0, y0, x1, y1);
    g.addColorStop(0, 'rgba(18,12,28,0.98)');
    g.addColorStop(0.55, 'rgba(52,32,78,0.98)');
    g.addColorStop(1, 'rgba(90,60,130,0.95)');
    fill(ctx, pts, g, css(c, 0.9), 1.2);
    // 棱面高光
    bar(ctx, x0 - hw * 0.4, y0 - 2, x1 - hw * 0.3, y1 + 3, 'rgba(214,196,255,0.5)', 1.2);
  }
  // 中心寒光
  glint(ctx, 2, -14, 7, 0.55, 0xd9c9ff);
  glint(ctx, 1, 6, 5, 0.3, 0xd9c9ff);
}

/** t3 焚天火莲：火莲（宽尖瓣两层 + 焰心） */
function iconFireLotus(ctx: Ctx2D, c: number): void {
  // 底层焰
  for (const [x, h] of [[-15, 11], [0, 15], [15, 10]] as [number, number][]) {
    ctx.beginPath();
    ctx.moveTo(x - 6, 8);
    ctx.quadraticCurveTo(x, 8 - h, x + 6, 8);
    ctx.closePath();
    ctx.fillStyle = 'rgba(206,64,26,0.6)';
    ctx.fill();
  }

  const petal = (x: number, y: number, w: number, len: number, rot: number, col: string): void => {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(-w * 1.35, -len * 0.5, 0, -len);
    ctx.quadraticCurveTo(w * 1.35, -len * 0.5, 0, 0);
    ctx.closePath();
    ctx.fillStyle = col;
    ctx.fill();
    ctx.strokeStyle = 'rgba(24,10,4,0.5)';
    ctx.lineWidth = 0.8;
    ctx.stroke();
    // 瓣中脉
    ctx.beginPath();
    ctx.moveTo(0, -2);
    ctx.lineTo(0, -len * 0.82);
    ctx.strokeStyle = 'rgba(255,235,190,0.35)';
    ctx.lineWidth = 0.8;
    ctx.stroke();
    ctx.restore();
  };
  // 外瓣 5（张角宽，重心在下）
  for (let i = 0; i < 5; i++) {
    const a = -Math.PI / 2 + (i - 2) * 0.78;
    petal(Math.cos(a) * 7, 7 + Math.sin(a) * 2.6, 5.6, 19, a + Math.PI / 2,
      css(lighten(c, 0.22), 0.95));
  }
  // 内瓣 3（短、亮、更竖直）
  for (let i = 0; i < 3; i++) {
    const a = -Math.PI / 2 + (i - 1) * 0.6;
    petal(Math.cos(a) * 3.4, 6 + Math.sin(a) * 1.2, 4.2, 12, a + Math.PI / 2,
      css(lighten(c, 0.7), 1));
  }
  disc(ctx, 0, 6, 2.6, 'rgba(255,242,186,1)', null);
  glint(ctx, 0, 4, 6, 0.5, 0xffd166);
  bar(ctx, -16, 13.4, 16, 13.4, css(c, 0.45), 1.3);
}

/** t4 诛仙金锋：一截利刃（厚刃背 + 血槽 + 锋芒外发） */
function iconBladeEdge(ctx: Ctx2D, c: number): void {
  ctx.save();
  ctx.rotate(-0.62);
  // 刃身：平背 + 外弧刃口，尖端收在右上
  ctx.beginPath();
  ctx.moveTo(-8, -10);
  ctx.lineTo(10, -10);
  ctx.quadraticCurveTo(22, -5, 27, 3);
  ctx.quadraticCurveTo(8, 8, -8, 10);
  ctx.quadraticCurveTo(-11, 0, -8, -10);
  ctx.closePath();
  const g = ctx.createLinearGradient(-8, -10, 24, 6);
  g.addColorStop(0, css(lighten(c, 0.68), 1));
  g.addColorStop(0.5, css(c, 1));
  g.addColorStop(1, css(darken(c, 0.5), 1));
  ctx.fillStyle = g;
  ctx.fill();
  ctx.strokeStyle = 'rgba(12,9,6,0.88)';
  ctx.lineWidth = 1.1;
  ctx.lineJoin = 'round';
  ctx.stroke();
  // 刃背：一条深色厚边（有它才读成「刃」而不是「面」）
  ctx.beginPath();
  ctx.moveTo(-8, -9.4);
  ctx.lineTo(10, -9.4);
  ctx.quadraticCurveTo(19, -5.4, 24, 1.4);
  ctx.strokeStyle = 'rgba(52,34,10,0.7)';
  ctx.lineWidth = 2.4;
  ctx.stroke();
  // 血槽
  ctx.beginPath();
  ctx.moveTo(-6, 0);
  ctx.quadraticCurveTo(9, -2, 19, 1.2);
  ctx.strokeStyle = 'rgba(30,18,6,0.45)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  // 刃口白线
  ctx.beginPath();
  ctx.moveTo(-8, 8.4);
  ctx.quadraticCurveTo(10, 5.6, 25, 2.4);
  ctx.strokeStyle = 'rgba(255,255,255,0.85)';
  ctx.lineWidth = 1.1;
  ctx.stroke();
  // 锋芒：三道外发锐线
  for (let i = 0; i < 3; i++) {
    bar(ctx, 2 + i * 5, -12 - i * 1.4, 13 + i * 5, -20 - i * 1.6,
      css(lighten(c, 0.6), 0.5 - i * 0.1), 1.1);
  }
  ctx.restore();
  glint(ctx, 16, -10, 6, 0.5);
}

/** t5 镇岳神石：石碑（山纹） */
function iconStone(ctx: Ctx2D, c: number): void {
  // 山形背景
  fill(ctx, [[-26, 16], [-14, -6], [-4, 6], [6, -12], [22, 16]],
    css(darken(c, 0.55), 0.55), null);
  // 石碑
  fill(ctx, [[-11, 20], [-11, -14], [-7, -20], [7, -20], [11, -14], [11, 20]],
    bodyGrad(ctx, -20, 20, c));
  // 碑面山纹
  ctx.strokeStyle = 'rgba(255,255,255,0.55)';
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.moveTo(-6, 8); ctx.lineTo(-2, -2); ctx.lineTo(2, 4); ctx.lineTo(6, -6);
  ctx.stroke();
  bar(ctx, -6, 12, 6, 12, 'rgba(255,255,255,0.4)', 1);
  // 基座
  fill(ctx, [[-16, 20], [16, 20], [18, 24], [-18, 24]], css(darken(c, 0.45), 1));
}

/** t6 造化玉碟：玉碟（厚沿 + 中心太极涡 + 刻点） */
function iconJadeDisc(ctx: Ctx2D, c: number): void {
  // 外沿
  disc(ctx, 0, 1, 24, css(darken(c, 0.5), 1), 'rgba(10,8,6,0.85)', 1.2);
  // 盘面
  const g = ctx.createRadialGradient(-6, -7, 3, 0, 1, 22);
  g.addColorStop(0, css(lighten(c, 0.65), 1));
  g.addColorStop(0.6, css(c, 1));
  g.addColorStop(1, css(darken(c, 0.28), 1));
  disc(ctx, 0, 1, 20.5, g, null);

  // 中心太极涡：外圆 + S 分界 + 两点
  disc(ctx, 0, 1, 11, 'rgba(24,16,6,0.62)', 'rgba(255,246,210,0.5)', 0.9);
  ctx.beginPath();
  ctx.arc(0, 1, 5.5, -Math.PI / 2, Math.PI / 2);
  ctx.arc(0, -4.5, 2.75, Math.PI / 2, -Math.PI / 2, true);
  ctx.arc(0, 6.5, 2.75, -Math.PI / 2, Math.PI / 2, true);
  ctx.closePath();
  ctx.fillStyle = 'rgba(255,248,220,0.92)';
  ctx.fill();
  disc(ctx, 0, -4.5, 1.3, 'rgba(24,16,6,0.8)', null);
  disc(ctx, 0, 6.5, 1.3, 'rgba(255,248,220,1)', null);

  // 盘面刻点一圈
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 + 0.16;
    disc(ctx, Math.cos(a) * 16.4, 1 + Math.sin(a) * 16.4, 0.95, css(lighten(c, 0.75), 0.7), null);
  }
  glint(ctx, -7, -8, 8, 0.45);
}

/** t7 灭世雷劫：雷云（受光云顶 + 双闪电） */
function iconThunderCloud(ctx: Ctx2D, c: number): void {
  // 云团：暗底 + 顶部受光
  const cloud = (x: number, y: number, r: number): void => {
    const g = ctx.createLinearGradient(x, y - r, x, y + r);
    g.addColorStop(0, css(lighten(c, 0.35), 1));
    g.addColorStop(0.55, css(darken(c, 0.55), 1));
    g.addColorStop(1, css(darken(c, 0.72), 1));
    disc(ctx, x, y, r, g, 'rgba(10,8,14,0.7)', 0.9);
  };
  cloud(-12, -7, 9.4);
  cloud(4, -11, 12);
  cloud(15, -4, 7.6);
  cloud(-1, -2, 11);
  // 云底
  bar(ctx, -20, 6, 20, 6, 'rgba(12,10,16,0.55)', 2.4);

  // 双闪电
  const bolt = (x0: number, s: number, h: number): void => {
    ctx.beginPath();
    ctx.moveTo(x0, 6);
    ctx.lineTo(x0 - 5 * s, 6 + h * 0.45);
    ctx.lineTo(x0 - 0.6 * s, 6 + h * 0.45);
    ctx.lineTo(x0 - 4 * s, 6 + h);
    ctx.lineTo(x0 + 5 * s, 6 + h * 0.3);
    ctx.lineTo(x0 - 0.4 * s, 6 + h * 0.3);
    ctx.lineTo(x0 + 3 * s, 6);
    ctx.closePath();
    ctx.fillStyle = css(lighten(c, 0.9), 0.98);
    ctx.fill();
    ctx.strokeStyle = 'rgba(70,46,10,0.55)';
    ctx.lineWidth = 0.7;
    ctx.stroke();
  };
  bolt(-6, 1, 19);
  bolt(8, -1, 14);
}

/** t8 万剑游匣：剑匣（三柄带镡的剑呈扇形插出） */
function iconSwordBox(ctx: Ctx2D, c: number): void {
  // 三柄剑：先画两侧再画中，形成扇形
  for (const [a, len, w] of [[-0.46, 22, 2.6], [0.46, 22, 2.6], [0, 27, 3]] as [number, number, number][]) {
    ctx.save();
    ctx.rotate(a);
    // 剑身
    fill(ctx, [[-w, 4], [w, 4], [w * 0.7, 4 - len], [0, 6 - len], [-w * 0.7, 4 - len]],
      css(lighten(c, 0.62), 0.97), 'rgba(12,9,6,0.6)', 0.7);
    bar(ctx, 0, 3 - len, 0, 3, 'rgba(255,255,255,0.7)', 0.7);
    // 剑镡（小横片）
    fill(ctx, [[-w - 1.6, 4.6], [w + 1.6, 4.6], [w + 1.6, 6.4], [-w - 1.6, 6.4]],
      css(darken(c, 0.45), 1), null);
    ctx.restore();
  }
  // 匣体
  fill(ctx, [[-15, 5], [15, 5], [13, 22], [-13, 22]], bodyGrad(ctx, 5, 22, c));
  // 匣口（插剑的暗槽）
  fill(ctx, [[-11, 3], [11, 3], [10, 5.6], [-10, 5.6]], 'rgba(12,8,4,0.75)', null);
  // 横箍 + 云纹 + 锁扣
  bar(ctx, -14, 12, 14, 12, css(lighten(c, 0.5), 1), 1.5);
  bar(ctx, -13.6, 17, 13.6, 17, 'rgba(12,9,6,0.4)', 1);
  disc(ctx, 0, 14.6, 1.7, css(lighten(c, 0.7), 1), null);
}

/** t9 绿日光阴：日轮 + 日晷环 */
function iconSunDial(ctx: Ctx2D, c: number): void {
  // 日轮
  glint(ctx, 0, 0, 26, 0.35, c);
  disc(ctx, 0, 0, 15, bodyGrad(ctx, -15, 15, c), 'rgba(10,12,8,0.8)', 1.1);
  // 光芒（12 道，长短交替）
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const r0 = 17;
    const r1 = i % 2 ? 22 : 26;
    bar(ctx, Math.cos(a) * r0, Math.sin(a) * r0, Math.cos(a) * r1, Math.sin(a) * r1,
      css(lighten(c, 0.5), 0.8), 1.4);
  }
  // 晷针（斜插 + 投影）
  bar(ctx, -1, -9, 1.6, 9, 'rgba(255,255,255,0.85)', 1.6);
  ctx.beginPath();
  ctx.moveTo(1.6, 9);
  ctx.lineTo(9, 3.4);
  ctx.strokeStyle = 'rgba(20,30,14,0.6)';
  ctx.lineWidth = 1.2;
  ctx.stroke();
  disc(ctx, 0, 0, 2, 'rgba(20,30,14,0.7)', null);
}

/** t10 吞食天地：饕餮面（巨口 + 双目） */
function iconTaotie(ctx: Ctx2D, c: number): void {
  // 面轮廓
  fill(ctx, [
    [-22, -16], [-10, -24], [10, -24], [22, -16],
    [19, 4], [10, 20], [0, 24], [-10, 20], [-19, 4],
  ], bodyGrad(ctx, -24, 24, c));
  // 双角
  for (const s of [-1, 1]) {
    fill(ctx, [[s * 9, -22], [s * 20, -30], [s * 17, -18]], css(lighten(c, 0.35), 1));
  }
  // 双目（重环）
  for (const s of [-1, 1]) {
    disc(ctx, s * 9, -8, 5.6, 'rgba(255,250,225,0.95)', INK, 0.9);
    disc(ctx, s * 9, -8, 2.2, 'rgba(20,14,8,0.9)', null);
  }
  // 巨口（上下齿）
  fill(ctx, [[-13, 4], [13, 4], [13, 12], [-13, 12]], 'rgba(18,12,8,0.92)', INK, 0.8);
  for (let i = 0; i < 5; i++) {
    const x = -10 + i * 5;
    fill(ctx, [[x - 1.6, 4], [x + 1.6, 4], [x, 8]], 'rgba(255,248,225,0.9)', null);
    fill(ctx, [[x - 1.6, 12], [x + 1.6, 12], [x, 9]], 'rgba(255,248,225,0.75)', null);
  }
  // 云雷纹（面颊）
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.lineWidth = 0.9;
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(s * 15, -14);
    ctx.lineTo(s * 18, -10);
    ctx.lineTo(s * 15, -6);
    ctx.stroke();
  }
}

/** h10 雷鸣指环：银环 + 环顶雷纹小龛 */
function iconThunderRing(ctx: Ctx2D, c: number): void {
  // 环（外描深色、内描主色：两道同径圆自然做出金工感）
  ctx.beginPath();
  ctx.arc(0, 3, 16, 0, Math.PI * 2);
  ctx.strokeStyle = css(darken(c, 0.42), 1);
  ctx.lineWidth = 6.4;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, 3, 16, 0, Math.PI * 2);
  ctx.strokeStyle = css(c, 0.95);
  ctx.lineWidth = 3.6;
  ctx.stroke();
  // 环肩高光
  ctx.beginPath();
  ctx.arc(0, 3, 16, -2.6, -1.1);
  ctx.strokeStyle = 'rgba(255,255,255,0.7)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  // 环顶的雷符：一道折线闪电
  ctx.beginPath();
  ctx.moveTo(-4.6, -22);
  ctx.lineTo(2.6, -22);
  ctx.lineTo(-1.4, -13);
  ctx.lineTo(4.2, -13);
  ctx.lineTo(-3.4, -1);
  ctx.strokeStyle = css(lighten(c, 0.55), 1);
  ctx.lineWidth = 2.2;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.stroke();
  glint(ctx, -7, -3, 6, 0.35);
}

/** e10 风雷拳套：拳背朝上的护手 —— 四指节 + 拇指 + 腕口束带，拳面一道雷痕 */
function iconThunderGauntlet(ctx: Ctx2D, c: number): void {
  // 拳体（略偏右上，给左下腕口留位）
  roundRect(ctx, -11, -13, 25, 24, 8);
  ctx.fillStyle = bodyGrad(ctx, -20, 18, c);
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1;
  ctx.stroke();
  // 四指节（顶缘四个圆，让轮廓一眼是拳套而不是砖块）
  for (let i = 0; i < 4; i++) {
    disc(ctx, -7.5 + i * 6.2, -13, 3.6, css(lighten(c, 0.3 - i * 0.04), 1), INK, 0.9);
  }
  // 拇指（左下斜出）
  roundRect(ctx, -19, 2, 11, 9, 4.5);
  ctx.fillStyle = css(lighten(c, 0.16), 1);
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 0.9;
  ctx.stroke();
  // 腕口束带
  roundRect(ctx, -13, 11, 29, 8, 3);
  ctx.fillStyle = css(darken(c, 0.45), 1);
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 0.9;
  ctx.stroke();
  bar(ctx, -11, 15, 14, 15, 'rgba(255,255,255,0.32)', 1.2);
  // 拳面雷痕（白色折线，小而亮）
  ctx.beginPath();
  ctx.moveTo(-2, -9);
  ctx.lineTo(4.4, -3.4);
  ctx.lineTo(-0.6, -3.4);
  ctx.lineTo(5, 3);
  ctx.strokeStyle = 'rgba(255,255,255,0.9)';
  ctx.lineWidth = 1.9;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.stroke();
  glint(ctx, -7, -5, 6, 0.35);
}

/** t11 太虚交翦：交叉的两柄剪刃 + 指环柄，刃口一道雷光 */
function iconVoidScissors(ctx: Ctx2D, c: number): void {
  for (const s of [-1, 1]) {
    // 剪刃（从左上/右上交叉到对侧，形成 X）
    ctx.save();
    ctx.translate(0, 0);
    ctx.rotate(s * 0.62);
    ctx.beginPath();
    ctx.moveTo(-4.6, -4);
    ctx.lineTo(-2.4, -24);
    ctx.lineTo(2.2, -27);
    ctx.lineTo(4.6, -4);
    ctx.closePath();
    ctx.fillStyle = bodyGrad(ctx, -26, 0, c);
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1;
    ctx.stroke();
    // 刃口高光
    ctx.strokeStyle = 'rgba(255,255,255,0.75)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(-1.8, -6);
    ctx.lineTo(-1.2, -23);
    ctx.stroke();
    // 指环柄（底端圆环）
    ctx.beginPath();
    ctx.arc(0, 10.5, 6.6, 0, Math.PI * 2);
    ctx.strokeStyle = css(darken(c, 0.35), 1);
    ctx.lineWidth = 4.4;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 10.5, 6.6, 0, Math.PI * 2);
    ctx.strokeStyle = css(c, 0.95);
    ctx.lineWidth = 2.2;
    ctx.stroke();
    ctx.restore();
  }
  // 交轴铆钉
  disc(ctx, 0, -4, 3.4, css(lighten(c, 0.45), 1), INK, 0.9);
  disc(ctx, 0, -4, 1.4, 'rgba(30,22,10,0.9)', null);
  // 雷光
  ctx.beginPath();
  ctx.moveTo(9, -22);
  ctx.lineTo(14, -26);
  ctx.lineTo(11.6, -20.4);
  ctx.lineTo(16, -17.4);
  ctx.strokeStyle = 'rgba(255,255,255,0.9)';
  ctx.lineWidth = 1.5;
  ctx.lineJoin = 'round';
  ctx.stroke();
}

/** 兜底：万一新增法宝忘了配图，给一个带问号的玉牌，不要崩也不要空白 */
function iconFallback(ctx: Ctx2D, c: number): void {
  roundRect(ctx, -14, -18, 28, 36, 5);
  ctx.fillStyle = bodyGrad(ctx, -18, 18, c);
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.8)';
  ctx.font = 'bold 18px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('?', 0, 1);
}

const ICONS: Record<string, (ctx: Ctx2D, c: number) => void> = {
  m1: iconJian, m2: iconQin, m3: iconPagoda, m4: iconOilPot, m5: iconBell,
  h1: iconWoodTalisman, h2: iconIceJade, h3: iconFireBead, h4: iconNail, h5: iconSeal,
  h6: iconPendant, h7: iconWindRing, h8: iconSlayTalisman, h9: iconBanner,
  h10: iconThunderRing,
  e1: iconBamboo, e2: iconDarkIceJade, e3: iconFirePill, e4: iconStarSword, e5: iconEarthOrb,
  e6: iconChest, e7: iconLock, e8: iconThunderTalisman, e9: iconShrine,
  e10: iconThunderGauntlet,
  t1: iconCloak, t2: iconChaosIce, t3: iconFireLotus, t4: iconBladeEdge, t5: iconStone,
  t6: iconJadeDisc, t7: iconThunderCloud, t8: iconSwordBox, t9: iconSunDial, t10: iconTaotie,
  t11: iconVoidScissors,
};

/**
 * 取（并首次烘焙）某件法宝的图标纹理。
 *
 * 主色 = 品阶色，所以同一件法宝的图标永远和它的品级同色，
 * 不依赖调用方再 setTint（染色会把渐变压平，反而丢掉体积感）。
 */
export function treasureIconTexture(scene: Phaser.Scene, id: string): string {
  return bakeCanvasTexture(scene, `treasure/icon/${id}`, ICON_SIZE, ICON_SIZE, (ctx) => {
    ctx.clearRect(0, 0, ICON_SIZE, ICON_SIZE);
    ctx.save();
    ctx.translate(ICON_SIZE / 2, ICON_SIZE / 2);
    const grade = GRADE_OF.get(id) ?? 'mortal';
    const c = GRADE_COLORS[grade];
    gradeGlow(ctx, c);
    (ICONS[id] ?? iconFallback)(ctx, c);
    ctx.restore();
  });
}
