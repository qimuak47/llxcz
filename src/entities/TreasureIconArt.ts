/**
 * 法宝专属器物图标 · 纯 Canvas2D 绘制层（Phaser-free，可独立断言/出静态对照图）
 *
 * 重做口径（替代旧 v1.1.18 品阶整件染色版）：
 * - 风格对齐项目「墨与金」与 `ArtifactIconArt`：深墨勾边 `#18120c`、鎏金 / 寒钢 / 美玉 / 朱砂 / 古铜材质渐变，
 *   五行与品阶色只做局部宝石、灵纹、印泥点缀，不再把整件器物染成一块紫或黄；
 * - 器物主剪影饱满（约 ±24~26 逻辑 px），**稀有度识别内置到图标自身**：器物下层烘入品阶灵气底色与专属背环
 *   （凡品暖石灰哑光薄托 / 人品翠青双环灵晕 / 地品紫晶菱形灵环 / 天品鎏金佛光日轮放射背光），单独拿出或放任何底色上都认得出品阶；
 * - 坐标以器物中心为原点，逻辑画布 64×64；由 `TreasureArt.ts` 以 2× 超采样烘成 128×128。
 */

export type TCtx = CanvasRenderingContext2D;
type Pt = [number, number];

export const TREASURE_ICON_ART_IDS = [
  'm1', 'm2', 'm3', 'm4', 'm5', 'm6',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'h7', 'h8', 'h9', 'h10',
  'e1', 'e2', 'e3', 'e4', 'e5', 'e6', 'e7', 'e8', 'e9', 'e10',
  't1', 't2', 't3', 't4', 't5', 't6', 't7', 't8', 't9', 't10', 't11',
] as const;

const INK = '#18120c';
const IVORY = '#f5eedb';
const CIN = '#d13824';
const CIN_D = '#7d1c11';
const GOLD_HI = '#fae8b2';
const GOLD_M = '#d7ad58';
const GOLD_D = '#8d652b';
const STEEL_L = '#eef5f8';
const STEEL_M = '#b7c6d2';
const STEEL_D = '#5d6d7b';
const JADE_L = '#c9f2d8';
const JADE_M = '#72c596';
const JADE_D = '#2d7554';
const PAPER_L = '#fcf5e0';
const PAPER_M = '#efdfb6';
const PAPER_D = '#cdb27a';
const CORD = '#c63824';

function hexRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
export function rgba(hex: string, a: number): string {
  const [r, g, b] = hexRgb(hex);
  return `rgba(${r},${g},${b},${a})`;
}

function lg(ctx: TCtx, x0: number, y0: number, x1: number, y1: number, stops: [number, string][]): CanvasGradient {
  const g = ctx.createLinearGradient(x0, y0, x1, y1);
  for (const [p, c] of stops) g.addColorStop(p, c);
  return g;
}
function rg(ctx: TCtx, x0: number, y0: number, r0: number, x1: number, y1: number, r1: number, stops: [number, string][]): CanvasGradient {
  const g = ctx.createRadialGradient(x0, y0, r0, x1, y1, r1);
  for (const [p, c] of stops) g.addColorStop(p, c);
  return g;
}

const gold = (ctx: TCtx) => lg(ctx, -20, -24, 22, 24, [[0, GOLD_HI], [0.45, GOLD_M], [1, GOLD_D]]);
const steel = (ctx: TCtx) => lg(ctx, -16, -22, 16, 22, [[0, STEEL_L], [0.55, STEEL_M], [1, STEEL_D]]);
const jade = (ctx: TCtx) => lg(ctx, -18, -22, 18, 22, [[0, JADE_L], [0.5, JADE_M], [1, JADE_D]]);
const cinn = (ctx: TCtx) => lg(ctx, -14, -18, 14, 18, [[0, '#f5825c'], [0.5, CIN], [1, CIN_D]]);
const paper = (ctx: TCtx) => lg(ctx, -10, -24, 12, 24, [[0, PAPER_L], [0.6, PAPER_M], [1, PAPER_D]]);
const bronze = (ctx: TCtx) => lg(ctx, -18, -20, 20, 22, [[0, '#e7c88f'], [0.4, '#b88b4e'], [0.8, '#7d5a2d'], [1, '#523819']]);
const wood = (ctx: TCtx) => lg(ctx, -20, -20, 20, 20, [[0, '#7a4830'], [0.5, '#4f2d1d'], [1, '#2a170e']]);

type Style = string | CanvasGradient;

function tracePoly(ctx: TCtx, pts: Pt[], close = true): void {
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
  if (close) ctx.closePath();
}

function poly(ctx: TCtx, pts: Pt[], fill?: Style, lw = 1.7, stroke: Style | null = INK): void {
  tracePoly(ctx, pts);
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke && lw > 0) {
    ctx.strokeStyle = stroke; ctx.lineWidth = lw;
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    ctx.stroke();
  }
}

function circ(ctx: TCtx, x: number, y: number, r: number, fill?: Style, lw = 1.7, stroke: Style | null = INK): void {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke && lw > 0) { ctx.strokeStyle = stroke; ctx.lineWidth = lw; ctx.stroke(); }
}

function ell(ctx: TCtx, x: number, y: number, rx: number, ry: number, fill?: Style, lw = 1.7, rot = 0): void {
  ctx.beginPath();
  ctx.ellipse(x, y, Math.max(0.1, rx), Math.max(0.1, ry), rot, 0, Math.PI * 2);
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (lw > 0) { ctx.strokeStyle = INK; ctx.lineWidth = lw; ctx.stroke(); }
}

function ring2(ctx: TCtx, x: number, y: number, rOut: number, rIn: number, fill: Style, lw = 1.6): void {
  ctx.beginPath();
  ctx.arc(x, y, rOut, 0, Math.PI * 2);
  ctx.arc(x, y, rIn, 0, Math.PI * 2, true);
  ctx.fillStyle = fill;
  ctx.fill('evenodd');
  circ(ctx, x, y, rOut, undefined, lw);
  circ(ctx, x, y, rIn, undefined, lw);
}

function rrect(ctx: TCtx, x: number, y: number, w: number, h: number, r: number, fill?: Style, lw = 1.7): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (lw > 0) { ctx.strokeStyle = INK; ctx.lineWidth = lw; ctx.lineJoin = 'round'; ctx.stroke(); }
}

/** 曲线平滑插值线（流苏、电弧、云纹、丝带） */
function spline(ctx: TCtx, pts: Pt[], col: Style, lw: number, inkUnder = 0): void {
  if (pts.length < 2) return;
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length - 1; i++) {
    const mx = (pts[i][0] + pts[i + 1][0]) / 2;
    const my = (pts[i][1] + pts[i + 1][1]) / 2;
    ctx.quadraticCurveTo(pts[i][0], pts[i][1], mx, my);
  }
  const last = pts[pts.length - 1];
  ctx.lineTo(last[0], last[1]);
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  if (inkUnder > 0) {
    ctx.strokeStyle = INK; ctx.lineWidth = lw + inkUnder; ctx.stroke();
  }
  ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.stroke();
}

function line(ctx: TCtx, x1: number, y1: number, x2: number, y2: number, col: Style, lw = 1.4): void {
  ctx.beginPath();
  ctx.moveTo(x1, y1); ctx.lineTo(x2, y2);
  ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.lineCap = 'round'; ctx.stroke();
}

/** 朱砂符篆粗笔（带细墨底衬，黄表纸上像笔写上去的云篆） */
function rune(ctx: TCtx, pts: Pt[], col: Style = CIN, w = 2.1): void {
  spline(ctx, pts, col, w, 0.5);
}

function glint(ctx: TCtx, x: number, y: number, r = 3.2, col = '#fff9e3'): void {
  poly(ctx, [[x, y - r], [x + r * 0.26, y - r * 0.26], [x + r, y], [x + r * 0.26, y + r * 0.26],
    [x, y + r], [x - r * 0.26, y + r * 0.26], [x - r, y], [x - r * 0.26, y - r * 0.26]], col, 0, null);
}

function star(ctx: TCtx, x: number, y: number, ro: number, ri: number, n: number, fill: Style, lw = 1.2): void {
  const pts: Pt[] = [];
  for (let i = 0; i < n * 2; i++) {
    const r = i % 2 === 0 ? ro : ri;
    const a = -Math.PI / 2 + (i / (n * 2)) * Math.PI * 2;
    pts.push([x + Math.cos(a) * r, y + Math.sin(a) * r]);
  }
  poly(ctx, pts, fill, lw);
}

/** 红色剑穗 / 流苏：金箍 + 绳结 + 分股丝线 */
function tassel(ctx: TCtx, x: number, y: number, s = 1, col: Style = cinn(ctx)): void {
  spline(ctx, [[x, y - 3 * s], [x - 1.5 * s, y - 1 * s], [x, y + 1 * s]], CORD, 1.6 * s, 0.7);
  rrect(ctx, x - 2.4 * s, y, 4.8 * s, 3.2 * s, 1.2 * s, gold(ctx), 1.1);
  for (let i = -2; i <= 2; i++) {
    const bx = x + i * 0.95 * s;
    spline(ctx, [[x + i * 0.5 * s, y + 3 * s], [bx + i * 0.35 * s, y + 8 * s], [bx + i * 0.7 * s, y + 12.5 * s]], col, 1.35 * s, 0.55);
  }
}

/** 如意卷云小纹 */
function cloudCurl(ctx: TCtx, x: number, y: number, s: number, col: Style, lw = 1.3): void {
  spline(ctx, [
    [x - 5 * s, y + 2 * s], [x - 1 * s, y + 2.5 * s], [x + 3.5 * s, y + 1 * s],
    [x + 4 * s, y - 2 * s], [x + 1 * s, y - 2.5 * s], [x - 0.5 * s, y - 0.5 * s], [x + 1 * s, y],
  ], col, lw);
}

/** 多面宝石 */
function gem(ctx: TCtx, x: number, y: number, rx: number, ry: number, cols: [string, string, string], rot = 0): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  poly(ctx, [[0, -ry], [rx, -ry * 0.25], [rx * 0.62, ry], [-rx * 0.62, ry], [-rx, -ry * 0.25]], cols[1], 1.5);
  poly(ctx, [[0, -ry], [-rx, -ry * 0.25], [0, ry * 0.1]], cols[0], 0, null);
  poly(ctx, [[0, -ry], [rx, -ry * 0.25], [rx * 0.62, ry], [0, ry * 0.1]], cols[0], 0.9);
  tracePoly(ctx, [[0, -ry], [rx, -ry * 0.25], [rx * 0.62, ry], [-rx * 0.62, ry], [-rx, -ry * 0.25]]);
  ctx.strokeStyle = INK; ctx.lineWidth = 1.5; ctx.stroke();
  ctx.restore();
}

/** 朱砂小方印 */
function redSeal(ctx: TCtx, x: number, y: number, s = 5): void {
  rrect(ctx, x - s / 2, y - s / 2, s, s, 0.8, cinn(ctx), 0.9);
  line(ctx, x - s * 0.28, y - s * 0.1, x + s * 0.28, y - s * 0.1, GOLD_HI, 0.9);
  line(ctx, x, y - s * 0.3, x, y + s * 0.3, GOLD_HI, 0.9);
}

// ==================== 剑类共用件 ====================

/** 剑柄（圆首 + 缠绳柄 + 护手 + 红穗），方向已在外部 rotate 处理 */
function hilt(ctx: TCtx, guardY: number, guardW: number, handleLen: number, pommelStyle: 'round' | 'ruyi' = 'round'): void {
  // 柄身
  rrect(ctx, -2.4, guardY + 1, 4.8, handleLen, 1.4, lg(ctx, -2, 0, 2, 0, [[0, '#9d4230'], [1, '#4c1b12']]), 1.5);
  for (let yy = guardY + 3; yy < guardY + handleLen - 1; yy += 3.2) {
    line(ctx, -2, yy, 2, yy + 1.4, GOLD_M, 1.05);
  }
  if (pommelStyle === 'round') {
    circ(ctx, 0, guardY + handleLen + 2.2, 3.6, gold(ctx), 1.5);
    circ(ctx, 0, guardY + handleLen + 2.2, 1.3, cinn(ctx), 0.8);
  } else {
    poly(ctx, [[-5, guardY + handleLen], [5, guardY + handleLen], [4, guardY + handleLen + 4], [0, guardY + handleLen + 6], [-4, guardY + handleLen + 4]], gold(ctx), 1.5);
    tassel(ctx, 0, guardY + handleLen + 5.5, 0.85);
  }
  // 如意云头金格
  ctx.beginPath();
  ctx.moveTo(-guardW / 2, guardY - 3);
  ctx.quadraticCurveTo(-guardW / 2 - 2, guardY, -guardW / 2 + 1.5, guardY + 2.4);
  ctx.lineTo(-4, guardY + 2.2);
  ctx.lineTo(4, guardY + 2.2);
  ctx.lineTo(guardW / 2 - 1.5, guardY + 2.4);
  ctx.quadraticCurveTo(guardW / 2 + 2, guardY, guardW / 2, guardY - 3);
  ctx.quadraticCurveTo(0, guardY - 6.5, -guardW / 2, guardY - 3);
  ctx.closePath();
  ctx.fillStyle = gold(ctx); ctx.fill();
  ctx.strokeStyle = INK; ctx.lineWidth = 1.6; ctx.stroke();
  gem(ctx, 0, guardY - 1.5, 2, 2.2, ['#ff9c88', '#d13824', '#7d1c11']);
}

// ==================== 33 件专属器物 ====================

/** m1 猪鲜剑：厚背宽刃古铁剑（厚脊切肉重剑感，粗豪朴拙） */
function drawM1(ctx: TCtx): void {
  ctx.save();
  ctx.rotate(0.55);
  // 红穗在尾端
  // 厚背阔刃（刀尖斜杀，背厚刃薄）
  poly(ctx, [[-5.2, 2], [-5.2, -22], [5.6, -26], [5.6, 2]], steel(ctx), 1.8);
  poly(ctx, [[-5.2, -22], [-3.2, -20], [-3.2, 2], [-5.2, 2]], '#3f4c58', 0, null); // 厚背暗面
  line(ctx, -2.2, -19, -2.2, 0, rgba('#ffffff', 0.55), 1.2); // 血槽高光
  line(ctx, 3.8, -21, 3.8, 0, rgba('#ffffff', 0.75), 1); // 开刃亮锋
  hilt(ctx, 2, 16, 12, 'round');
  ctx.restore();
  glint(ctx, 11, -14, 3.2);
}

/** m2 富硒琴：深赭木纹七弦古琴 */
function drawM2(ctx: TCtx): void {
  ctx.save();
  ctx.rotate(-0.32);
  // 朱砂流苏在琴尾
  tassel(ctx, -22, 8, 0.75);
  // 琴身（一头略宽的古琴轮廓）
  ctx.beginPath();
  ctx.moveTo(-24, -5.5);
  ctx.quadraticCurveTo(-25.5, -7, -21, -7.2);
  ctx.lineTo(21, -6.2);
  ctx.quadraticCurveTo(26, -6, 25, 0);
  ctx.quadraticCurveTo(25.5, 6, 20, 6.8);
  ctx.lineTo(-21, 7.5);
  ctx.quadraticCurveTo(-25.5, 7.5, -24, 4);
  ctx.quadraticCurveTo(-22.5, 0, -24, -5.5);
  ctx.closePath();
  ctx.fillStyle = wood(ctx); ctx.fill();
  ctx.strokeStyle = INK; ctx.lineWidth = 1.8; ctx.stroke();
  // 金徽 7 点 + 琴弦 7 根
  for (let i = 0; i < 7; i++) {
    const yy = -4.8 + i * 1.6;
    line(ctx, -21, yy, 22, yy, rgba('#f8e6b6', 0.88), 0.72);
  }
  for (let i = 0; i < 7; i++) {
    circ(ctx, -15 + i * 5.5, -5.6 + i * 0.06, 0.85, GOLD_HI, 0.5, null);
  }
  // 龙池凤沼暗音孔 & 岳山金条
  rrect(ctx, -21.5, -6, 3, 12.4, 0.8, gold(ctx), 1);
  ell(ctx, 5, 0, 3.2, 2, '#24120b', 0.8);
  ell(ctx, 14, 0, 2, 1.5, '#24120b', 0.8);
  ctx.restore();
  cloudCurl(ctx, 16, -13, 0.9, GOLD_M);
  glint(ctx, -15, -10, 2.6);
}

/** m3 好甜塔：白玉琥珀三层玲珑宝塔 */
function drawM3(ctx: TCtx): void {
  const jadeWhite = lg(ctx, -14, -20, 14, 20, [[0, '#fffaf0'], [0.55, '#f2dfb6'], [1, '#c79d57']]);
  // 塔刹宝珠与相轮
  line(ctx, 0, -25, 0, -17, INK, 2.4);
  line(ctx, 0, -25, 0, -17, GOLD_M, 1.3);
  circ(ctx, 0, -24.5, 2.8, cinn(ctx), 1.2);
  for (const yy of [-20.5, -18.5, -16.5]) rrect(ctx, -3.2, yy - 0.8, 6.4, 1.5, 0.5, gold(ctx), 0.8);
  // 三层塔身与飞檐
  const tiers = [
    { y: -13, bw: 12, ew: 19 },
    { y: -3, bw: 15, ew: 23 },
    { y: 8, bw: 19, ew: 27 },
  ];
  for (const t of tiers) {
    // 塔身
    rrect(ctx, -t.bw / 2, t.y, t.bw, 8, 1.2, jadeWhite, 1.5);
    line(ctx, 0, t.y + 1, 0, t.y + 7, GOLD_D, 1); // 壶门暗线
    rrect(ctx, -2.2, t.y + 2.5, 4.4, 5, 1.2, '#7c4b22', 0.8);
    // 鎏金飞檐（两端上翘）
    ctx.beginPath();
    ctx.moveTo(-t.ew / 2 - 2, t.y - 3);
    ctx.quadraticCurveTo(-t.ew / 4, t.y + 0.5, 0, t.y - 0.5);
    ctx.quadraticCurveTo(t.ew / 4, t.y + 0.5, t.ew / 2 + 2, t.y - 3);
    ctx.lineTo(t.ew / 2 + 1, t.y + 1.5);
    ctx.quadraticCurveTo(0, t.y + 4, -t.ew / 2 - 1, t.y + 1.5);
    ctx.closePath();
    ctx.fillStyle = gold(ctx); ctx.fill();
    ctx.strokeStyle = INK; ctx.lineWidth = 1.4; ctx.stroke();
  }
  // 须弥底座
  poly(ctx, [[-14, 18], [14, 18], [17, 24], [-17, 24]], gold(ctx), 1.6);
  rrect(ctx, -12, 21.5, 24, 2.6, 0.5, GOLD_D, 0.8);
  glint(ctx, 13, -12, 3);
}

/** m4 吃油壶：酱金釉古提梁油壶 */
function drawM4(ctx: TCtx): void {
  // 壶流（左弯嘴）
  spline(ctx, [[-11, 4], [-18, 0], [-20, -8], [-23, -11]], '#b88b4e', 5.2, 3.2);
  line(ctx, -14, 3, -21, -9, GOLD_HI, 1.2);
  // 壶把（右耳）
  ell(ctx, 14, 1, 7, 9, undefined, 1.8);
  ell(ctx, 14, 1, 5.2, 7.2, undefined, 1.5);
  // 壶身（饱满垂腹）
  ctx.beginPath();
  ctx.moveTo(-9, -8);
  ctx.bezierCurveTo(-22, -5, -22, 14, -11, 19);
  ctx.lineTo(11, 19);
  ctx.bezierCurveTo(22, 14, 22, -5, 9, -8);
  ctx.closePath();
  ctx.fillStyle = lg(ctx, -14, -8, 15, 20, [[0, '#f1cf86'], [0.45, '#c58e3e'], [1, '#6e4317']]);
  ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 1.8; ctx.stroke();
  // 酱釉弦纹与祥云浮雕
  line(ctx, -17, 3, 17, 3, GOLD_D, 1.3);
  line(ctx, -17.5, 5, 17.5, 5, GOLD_HI, 0.9);
  cloudCurl(ctx, -5, 11, 1.1, '#f8dfa0');
  cloudCurl(ctx, 6, 12, 0.9, '#f8dfa0');
  ell(ctx, -8, -1, 4, 5.5, rgba('#fff6d6', 0.28), 0);
  // 壶盖与提梁
  ell(ctx, 0, -8, 11, 3.2, gold(ctx), 1.5);
  rrect(ctx, -7, -13, 14, 4, 1.5, bronze(ctx), 1.4);
  circ(ctx, 0, -15.5, 3.6, cinn(ctx), 1.4);
  glint(ctx, 9, -4, 2.8);
}

/** m5 馄饨钟：青铜乳钉古钟（钟口波浪花唇暗合「馄饨褶」） */
/** m5 馄饨钟：青铜乳钉古钟（鼓腹弧线钟壁 + 金口花唇，暗合馄饨褶） */
/** m5 馄饨钟：青铜梵钟（方格乳钉面板 + 竖区脊 + 宽金唇口，花唇微浪扣馄饨意） */
function drawM5(ctx: TCtx): void {
  // 顶部蒲牢钮
  rrect(ctx, -5, -25, 10, 6, 2.5, bronze(ctx), 1.6);
  circ(ctx, 0, -25, 4, gold(ctx), 1.3);
  // 钟体：平肩、微外弧钟壁
  ctx.beginPath();
  ctx.moveTo(-12, -20);
  ctx.quadraticCurveTo(-18, -18, -18.5, -8);
  ctx.quadraticCurveTo(-19.5, 4, -22.5, 16);
  ctx.quadraticCurveTo(0, 20, 22.5, 16);
  ctx.quadraticCurveTo(19.5, 4, 18.5, -8);
  ctx.quadraticCurveTo(18, -18, 12, -20);
  ctx.closePath();
  ctx.fillStyle = lg(ctx, -20, -20, 22, 20, [[0, '#e6d7a4'], [0.35, '#b8a05e'], [0.75, '#7a6a36'], [1, '#50431e']]);
  ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 1.8; ctx.lineJoin = 'round'; ctx.stroke();
  // 上部旋部金箍带
  rrect(ctx, -17.2, -16.5, 34.4, 4.2, 1.2, gold(ctx), 1.1);
  // 两列三枚乳钉方格面板（梵钟 3 枚一组鼓部制式：3 列 × 2 行）
  for (const cx of [-10.5, 0, 10.5]) {
    rrect(ctx, cx - 4.4, -9.5, 8.8, 15.5, 1, rgba('#3f3516', 0.22), 0.9);
    for (const yy of [-6, -1.5, 3]) circ(ctx, cx, yy, 1.45, gold(ctx), 0.7);
  }
  // 底部宽鎏金唇口带（带微浪曲边）
  ctx.beginPath();
  ctx.moveTo(-22.5, 13);
  ctx.quadraticCurveTo(0, 17, 22.5, 13);
  ctx.lineTo(23.2, 18);
  ctx.quadraticCurveTo(0, 23, -23.2, 18);
  ctx.closePath();
  ctx.fillStyle = gold(ctx); ctx.fill();
  ctx.strokeStyle = INK; ctx.lineWidth = 1.5; ctx.stroke();
  // 受光面亮带
  poly(ctx, [[-16, -15], [-12.5, -15], [-13.5, 12], [-17.5, 12]], rgba('#ffffff', 0.16), 0, null);
  glint(ctx, 12, -18, 3);
}


function drawM6(ctx: TCtx): void {
  // 外金盾缘（十二瓣微花边形）
  const pts: Pt[] = [];
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    const r = i % 2 === 0 ? 24 : 22.6;
    pts.push([Math.cos(a) * r, Math.sin(a) * r]);
  }
  poly(ctx, pts, gold(ctx), 1.8);
  circ(ctx, 0, 0, 19.5, lg(ctx, -14, -16, 16, 18, [[0, '#fff9e2'], [0.55, '#f4dc96'], [1, '#c79c45']]), 1.6);
  ring2(ctx, 0, 0, 18, 15.8, rgba('#8d652b', 0.35), 1.1);
  // 内圈四叶乳纹 + 铆钉
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    circ(ctx, Math.cos(a) * 14.2, Math.sin(a) * 14.2, 1.8, gold(ctx), 0.9);
    const a2 = a + Math.PI / 8;
    circ(ctx, Math.cos(a2) * 11, Math.sin(a2) * 11, 2.1, rgba('#d9a948', 0.55), 0.8);
  }
  // 中央半球盾心
  circ(ctx, 0, 0, 7.2, rg(ctx, -2.5, -3, 0.5, 0, 0, 8, [[0, '#ffffff'], [0.35, GOLD_HI], [0.8, GOLD_M], [1, GOLD_D]]), 1.6);
  circ(ctx, 0, 0, 3, cinn(ctx), 1.1);
  glint(ctx, -3, -3.2, 3);
}

/** 符箓共用纸基（带回纹符框与顶部金孔） */
function talismanPaper(ctx: TCtx, paperFill: Style, borderCol: Style): void {
  // 顶部悬挂红绳结
  circ(ctx, 0, -25.5, 2.2, CORD, 1.1);
  ctx.beginPath();
  ctx.moveTo(-9.5, -22);
  ctx.lineTo(9.5, -22);
  ctx.lineTo(9.5, 18);
  ctx.lineTo(0, 24);
  ctx.lineTo(-9.5, 18);
  ctx.closePath();
  ctx.fillStyle = paperFill; ctx.fill();
  ctx.strokeStyle = INK; ctx.lineWidth = 1.7; ctx.lineJoin = 'round'; ctx.stroke();
  // 内符框
  ctx.beginPath();
  ctx.moveTo(-7.2, -19.5); ctx.lineTo(7.2, -19.5); ctx.lineTo(7.2, 17); ctx.lineTo(0, 21); ctx.lineTo(-7.2, 17); ctx.closePath();
  ctx.strokeStyle = borderCol; ctx.lineWidth = 0.9; ctx.stroke();
  circ(ctx, 0, -20, 1.5, gold(ctx), 0.8);
}

/** h1 青木符：黄表纸木行青绿云篆 + 金结 */
function drawH1(ctx: TCtx): void {
  ctx.save();
  ctx.rotate(0.06);
  talismanPaper(ctx, paper(ctx), '#b3261e');
  // 三清符头
  rune(ctx, [[-5, -15], [-2.5, -12.5], [-4.5, -10]], '#b3261e', 1.6);
  rune(ctx, [[0, -16], [0, -11]], '#b3261e', 1.6);
  rune(ctx, [[5, -15], [2.5, -12.5], [4.5, -10]], '#b3261e', 1.6);
  // 青木主篆（木字云头变体）
  rune(ctx, [[-5.5, -6], [5.5, -6]], '#2e7d4f', 2.1);
  rune(ctx, [[0, -9], [0, 12]], '#2e7d4f', 2.3);
  rune(ctx, [[-4.8, -3.5], [0, 2.5], [4.8, -3.5]], '#2e7d4f', 1.9);
  // 符脚双勾
  rune(ctx, [[-5, 13], [-2.5, 16], [0, 13.5], [2.5, 16], [5, 13]], '#b3261e', 1.5);
  redSeal(ctx, 4.2, 7.5, 3.8);
  ctx.restore();
  glint(ctx, -11, -10, 2.4, '#c9f2d8');
}

/** h2 寒冰玉：冰种青玉坠（玉牌 + 金镶花扣 + 红绳） */
function drawH2(ctx: TCtx): void {
  tassel(ctx, 0, 14, 0.8);
  // 红挂绳
  spline(ctx, [[-4, -18], [0, -26], [4, -18]], CORD, 1.6, 0.7);
  // 水滴形青玉
  ctx.beginPath();
  ctx.moveTo(0, -20);
  ctx.bezierCurveTo(15, -12, 17, 8, 0, 14);
  ctx.bezierCurveTo(-17, 8, -15, -12, 0, -20);
  ctx.closePath();
  ctx.fillStyle = rg(ctx, -4, -6, 2, 0, 0, 22, [[0, '#f0fffa'], [0.4, '#9ce2dc'], [1, '#378e8e']]);
  ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 1.8; ctx.stroke();
  // 冰裂纹与内雕莲瓣
  poly(ctx, [[0, -12], [6, -2], [0, 8], [-6, -2]], rgba('#ffffff', 0.3), 1.2, rgba('#1d6666', 0.65));
  spline(ctx, [[-9, 2], [-4, -4], [2, -8]], rgba('#ffffff', 0.75), 1.2);
  spline(ctx, [[3, 4], [7, -1], [5, -9]], rgba('#1d6666', 0.4), 1);
  // 金镶如意花扣
  poly(ctx, [[-7, -17], [0, -23], [7, -17], [5, -13], [-5, -13]], gold(ctx), 1.5);
  circ(ctx, 0, -17.5, 2, cinn(ctx), 1);
  glint(ctx, -7, -5, 3.2);
}

/** h3 烈火珠：内焰宝珠 + 鎏金火托 */
/** h3 烈火珠：内焰宝珠 + 弧形火舌（柔和火瓣而非皇冠尖刺） */
/** h3 烈火珠：赤火灵珠 + 盘珠火纹飘带（龙珠戏珠式灵动火弧，不画对称耳尖） */
function drawH3(ctx: TCtx): void {
  // 后层盘珠而上的大火弧（从左下绕到右上方甩出火尾）
  ctx.beginPath();
  ctx.moveTo(-16, 13);
  ctx.bezierCurveTo(-25, -1, -14, -21, 5, -23);
  ctx.bezierCurveTo(16, -24, 24, -18, 25, -10);
  ctx.bezierCurveTo(20, -15, 12, -14, 8, -9);
  ctx.bezierCurveTo(-2, -12, -14, -2, -11, 9);
  ctx.closePath();
  ctx.fillStyle = lg(ctx, -20, 12, 24, -22, [[0, '#a32014'], [0.45, '#ee5a28'], [1, '#ffd56b']]);
  ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 1.6; ctx.stroke();
  // 火弧内亮金丝
  spline(ctx, [[-17, 8], [-17, -7], [-5, -17], [10, -19], [20, -14]], rgba('#ffe99c', 0.9), 1.5);
  // 金托莲座
  poly(ctx, [[-15, 15], [-8, 10], [0, 14], [8, 10], [15, 15], [9, 20.5], [-9, 20.5]], gold(ctx), 1.5);
  // 主珠（火灵珠内旋丹纹）
  circ(ctx, 0, 2, 14.2, rg(ctx, -4, -3, 1, 0, 2, 15, [[0, '#fff4b8'], [0.32, '#ff853e'], [0.78, '#cf291c'], [1, '#65110b']]), 1.8);
  spline(ctx, [[-8, 5], [-3, -3], [6, -3], [8, 5], [1, 9], [-2, 4], [3, 2]], rgba('#ffe08a', 0.92), 1.7);
  ell(ctx, -5, -4, 3.5, 2.1, rgba('#ffffff', 0.55), 0, -0.6);
  // 前方跃出的小火星苗
  spline(ctx, [[13, 9], [21, 4], [22, -3]], '#ff9d3c', 2.4, 0.9);
  glint(ctx, 5, -7, 3.4);
}


function drawH4(ctx: TCtx): void {
  ctx.save();
  ctx.rotate(0.62);
  // 尾端飘红绸
  spline(ctx, [[0, 17], [5, 21], [2, 25], [7, 26]], CORD, 2.4, 0.9);
  // 三棱锥尖（左暗右亮切面）
  poly(ctx, [[0, -27], [-5, 6], [0, 10], [5, 6]], steel(ctx), 1.6);
  poly(ctx, [[0, -27], [0, 10], [5, 6]], lg(ctx, 0, 0, 6, 0, [[0, '#ffffff'], [1, '#7c8d9a']]), 0.8);
  line(ctx, 0, -24, 0, 9, INK, 1.1);
  // 金箍座与柄
  rrect(ctx, -5.2, 6, 10.4, 4, 1, gold(ctx), 1.4);
  rrect(ctx, -3.2, 10, 6.4, 8, 1.2, wood(ctx), 1.4);
  line(ctx, -2.5, 12, 2.5, 13.5, GOLD_M, 1);
  line(ctx, -2.5, 15, 2.5, 16.5, GOLD_M, 1);
  poly(ctx, [[-4.5, 18], [4.5, 18], [2.5, 21], [-2.5, 21]], gold(ctx), 1.3);
  ctx.restore();
  star(ctx, 14, -18, 4.5, 1.3, 4, GOLD_HI, 0.9);
}

/** h5 厚土印：赭玉方玺（三维面）+ 鎏金兽钮 + 朱砂印泥 */
function drawH5(ctx: TCtx): void {
  // 印泥底影
  ell(ctx, 0, 21.5, 20, 3.4, rgba('#c93824', 0.55), 0);
  // 玺身三面（顶、左、右）
  poly(ctx, [[-17, 2], [0, -6], [17, 2], [0, 10]], lg(ctx, -10, -6, 12, 8, [[0, '#f8e4ad'], [1, '#d2a65c']]), 1.6);
  poly(ctx, [[-17, 2], [0, 10], [0, 23], [-17, 15]], lg(ctx, -17, 0, 0, 20, [[0, '#e4bf77'], [1, '#b5853c']]), 1.6);
  poly(ctx, [[17, 2], [0, 10], [0, 23], [17, 15]], lg(ctx, 0, 5, 17, 22, [[0, '#c69647'], [1, '#7e5720']]), 1.6);
  // 印身阳文回纹线
  line(ctx, -14, 6, -3, 11, GOLD_D, 1);
  line(ctx, -14, 9.5, -3, 14.5, GOLD_D, 1);
  line(ctx, 3, 13, 14, 7, GOLD_HI, 1);
  line(ctx, 3, 17, 14, 11, GOLD_HI, 1);
  // 印顶金狮/瑞兽钮
  rrect(ctx, -7, -13, 14, 8, 2, gold(ctx), 1.4);
  circ(ctx, -2, -17, 5, gold(ctx), 1.4);
  poly(ctx, [[-7, -17], [-5, -23], [-1, -20], [4, -23], [6, -17]], gold(ctx), 1.4);
  circ(ctx, -3.5, -17, 1, INK, 0);
  line(ctx, -8, -12, 8, -12, GOLD_D, 1);
  glint(ctx, 8, -6, 2.8);
}

/** h6 聚灵佩：青白玉璧 + 金镶云扣 + 双穗 */
/** h6 聚灵佩：青白玉璧 + 金镶云扣 + 双穗 */
function drawH6(ctx: TCtx): void {
  tassel(ctx, 0, 14.5, 0.78);
  spline(ctx, [[0, -25], [-3, -21], [0, -17]], CORD, 1.5, 0.7);
  ring2(ctx, 0, -1, 18.5, 6.4, jade(ctx), 1.7);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + 0.2;
    circ(ctx, Math.cos(a) * 12.3, -1 + Math.sin(a) * 12.3, 1.45, rgba('#e9fff1', 0.75), 0.8, rgba('#215c40', 0.6));
  }
  ring2(ctx, 0, -1, 18.5, 16.6, rgba('#e8c468', 0.45), 0.9);
  ring2(ctx, 0, -1, 8.2, 6.4, rgba('#e8c468', 0.5), 0.8);
  poly(ctx, [[-6, -16.5], [6, -16.5], [4.5, -11], [-4.5, -11]], gold(ctx), 1.3);
  glint(ctx, -10, -9, 3);
}

function drawH7(ctx: TCtx): void {
  ctx.save();
  ctx.rotate(-0.28);
  // 后层风带
  spline(ctx, [[-24, -6], [-14, -14], [2, -18], [18, -12], [25, -4]], rgba('#6ad4b0', 0.75), 3.4, 1.4);
  ring2(ctx, 0, 0, 19, 12.5, gold(ctx), 1.8);
  ring2(ctx, 0, 0, 17, 14.2, rgba('#fff2c2', 0.45), 0.8);
  // 环上镶嵌青珠
  for (const a of [-Math.PI / 2, 0, Math.PI, Math.PI / 2]) {
    circ(ctx, Math.cos(a) * 15.7, Math.sin(a) * 15.7, 2, jade(ctx), 1.1);
  }
  // 前层穿环而过的疾风流线
  spline(ctx, [[-26, 9], [-15, 6], [-4, 9], [10, 14], [24, 11]], '#5ccfa6', 3.2, 1.2);
  spline(ctx, [[-20, 15], [-6, 14], [12, 19]], GOLD_HI, 1.6, 0.6);
  ctx.restore();
  cloudCurl(ctx, -16, -17, 1, '#3f9b7c');
  cloudCurl(ctx, 16, 18, 0.9, '#3f9b7c');
  glint(ctx, 10, -13, 3);
}

/** h8 斩妖符：朱砂「斩」字重笔符 + 敕令红框 */
function drawH8(ctx: TCtx): void {
  ctx.save();
  ctx.rotate(-0.05);
  talismanPaper(ctx, paper(ctx), CIN);
  // 符头「勅令」云纹横笔
  rune(ctx, [[-5.5, -15], [5.5, -15]], CIN, 2);
  rune(ctx, [[-4, -12], [4, -12]], CIN, 1.6);
  // 斩字风格化主符：斜长刀笔破中
  rune(ctx, [[-5, -7], [5, -7]], CIN, 2.2);
  rune(ctx, [[-3.5, -10], [-3.5, 4], [-6, 7]], CIN, 2.2);
  rune(ctx, [[3.5, -10], [3.5, 4]], CIN, 2.2);
  rune(ctx, [[-4.5, 5], [4.5, 5]], CIN, 1.9);
  rune(ctx, [[6.5, -6], [-5, 14]], CIN_D, 2.4); // 破邪斜斩
  rune(ctx, [[-4, 17], [0, 14], [4, 17]], CIN, 1.7);
  ctx.restore();
  // 三道朱砂剑气细丝
  line(ctx, 15, -10, 22, -2, rgba('#d13824', 0.8), 1.4);
  line(ctx, 16, -5, 23, 3, rgba('#d13824', 0.6), 1.1);
  glint(ctx, -12, -12, 2.4);
}

/** h9 噬魂幡：玄铁幡杆 + 金缨枪尖 + 幽紫燕尾幡 */
function drawH9(ctx: TCtx): void {
  // 幡杆（微斜）
  line(ctx, -7, -21, -12, 25, INK, 4.2);
  line(ctx, -7, -21, -12, 25, '#4c3a2c', 2.2);
  // 金色枪缨顶
  poly(ctx, [[-7, -30], [-10, -22], [-4, -22]], steel(ctx), 1.4);
  tassel(ctx, -7, -22, 0.65, lg(ctx, 0, 0, 0, 10, [[0, '#b68ad9'], [1, '#57307d']]));
  // 燕尾幡旗（向右下方垂展）
  ctx.beginPath();
  ctx.moveTo(-6, -19);
  ctx.quadraticCurveTo(10, -21, 23, -13);
  ctx.lineTo(17, -2);
  ctx.lineTo(24, 7);
  ctx.quadraticCurveTo(8, 12, -9, 9);
  ctx.closePath();
  ctx.fillStyle = lg(ctx, -6, -20, 22, 12, [[0, '#433054'], [0.5, '#2a1d38'], [1, '#181022']]);
  ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 1.7; ctx.stroke();
  // 金边与引魂篆文
  spline(ctx, [[-5, -16.5], [9, -17], [20, -12]], GOLD_M, 1.2);
  spline(ctx, [[-8, 6.5], [7, 9], [18, 6]], GOLD_M, 1.2);
  // 幡面骨白纹章（噬魂旋纹）
  circ(ctx, 6, -4, 5.2, undefined, 1.3, GOLD_HI);
  spline(ctx, [[4, -4], [7, -6], [8, -2], [5, 0], [3, -2]], GOLD_HI, 1.2);
  // 幽魂气丝
  spline(ctx, [[22, -3], [27, -7], [25, -13], [28, -17]], rgba('#b58ae0', 0.8), 1.5);
  spline(ctx, [[20, 13], [26, 11], [29, 6]], rgba('#b58ae0', 0.6), 1.3);
}

/** h10 雷鸣指环：立体鎏金戒指 + 紫雷宝石 */
function drawH10(ctx: TCtx): void {
  ctx.save();
  ctx.rotate(-0.2);
  // 戒圈（外椭圆 + 内孔，错位上下环出立体感）
  ring2(ctx, 0, 5, 16, 10.2, gold(ctx), 1.8);
  // 内壁暗金加深立体
  ctx.beginPath();
  ctx.ellipse(0, 5, 10.2, 10.2, 0, Math.PI * 1.08, Math.PI * 1.92, false);
  ctx.strokeStyle = GOLD_D; ctx.lineWidth = 2.6; ctx.stroke();
  // 戒面托爪与紫宝石
  poly(ctx, [[-8, -7], [8, -7], [6, -12], [-6, -12]], gold(ctx), 1.5);
  gem(ctx, 0, -13, 8, 8, ['#e8c2ff', '#9d5cd6', '#512678']);
  // 四枚金爪
  for (const [x, y] of [[-7, -14], [7, -14], [-4, -20], [4, -20]] as Pt[]) circ(ctx, x, y, 1.2, GOLD_HI, 0.7);
  ctx.restore();
  // 电弧金芒
  poly(ctx, [[-17, -15], [-12, -19], [-14, -23], [-6, -26], [-8, -21], [-11, -21]], '#ffe28a', 1.1);
  poly(ctx, [[14, -23], [19, -19], [16, -15], [23, -11], [15, -12], [17, -17]], '#ffe28a', 1.1);
  glint(ctx, 2, -15, 3.4);
}

/** e1 灵山竹杖：碧玉竹节杖 + 灵竹叶 */
/** e1 灵山竹杖：碧玉竹节杖 + 灵竹叶（收拢在画布安全边距内） */
function drawE1(ctx: TCtx): void {
  ctx.save();
  ctx.scale(0.93, 0.93);
  ctx.rotate(0.5);
  rrect(ctx, -4, -25, 8, 50, 3, jade(ctx), 1.8);
  line(ctx, -1.4, -22, -1.4, 22, rgba('#effff2', 0.6), 1.3);
  for (const yy of [-11, 4, 18]) rrect(ctx, -4.8, yy - 1.6, 9.6, 3.2, 1, gold(ctx), 1.2);
  poly(ctx, [[-7, -24], [-4, -28], [0, -26], [4, -28], [7, -24], [4, -21], [-4, -21]], gold(ctx), 1.4);
  spline(ctx, [[2, -16], [9, -18], [15, -22]], '#2d7554', 1.8, 0.8);
  poly(ctx, [[9, -18], [21, -21], [13, -14]], lg(ctx, 0, -22, 20, -13, [[0, '#b8f2c8'], [1, '#3c9665']]), 1.3);
  poly(ctx, [[12, -21], [23, -26], [18, -17]], lg(ctx, 0, -26, 22, -17, [[0, '#d7fbe0'], [1, '#4aa873']]), 1.3);
  ctx.restore();
  tassel(ctx, -5, 19, 0.66, cinn(ctx));
  glint(ctx, -7, -18, 3);
}

function drawE2(ctx: TCtx): void {
  const iceFill = (c1: string, c2: string) => lg(ctx, -12, -24, 12, 20, [[0, c1], [0.45, c2], [1, '#1e5b8c']]);
  // 后层小晶
  const shards: { pts: Pt[]; top: Pt; face: Pt[] }[] = [
    { pts: [[-21, 13], [-18, -7], [-12, -11], [-8, 12]], top: [-15, -16], face: [[-18, -7], [-15, -16], [-12, -11]] },
    { pts: [[10, 13], [14, -11], [20, -6], [22, 14]], top: [16, -17], face: [[14, -11], [16, -17], [20, -6]] },
  ];
  // 左右侧晶
  poly(ctx, [[-21, 13], [-22, -4], [-14, -14], [-9, 11]], iceFill('#c9f5ff', '#5cbde8'), 1.6);
  poly(ctx, [[9, 11], [14, -15], [22, -5], [21, 13]], iceFill('#d9f8ff', '#62c4ee'), 1.6);
  poly(ctx, [[-22, -4], [-14, -14], [-15, 10]], rgba('#ffffff', 0.35), 0, null);
  poly(ctx, [[14, -15], [16, 10], [21, 13]], rgba('#173f6e', 0.3), 0, null);
  void shards;
  // 主晶柱（六棱柱）
  poly(ctx, [[-10, 14], [-11, -15], [0, -27], [11, -15], [10, 14]], iceFill('#dffbff', '#6ccaf0'), 1.8);
  poly(ctx, [[0, -27], [11, -15], [10, 14], [2, 14]], rgba('#1c5d96', 0.38), 1, rgba('#1c5d96', 0.4));
  poly(ctx, [[0, -27], [-11, -15], [-10, 14], [-2, 14]], rgba('#ffffff', 0.45), 0, null);
  line(ctx, -2, 13, -1, -19, '#ffffff', 1.3);
  // 底部金托座
  poly(ctx, [[-18, 13], [18, 13], [14, 21], [-14, 21]], gold(ctx), 1.6);
  line(ctx, -14, 16.5, 14, 16.5, GOLD_D, 1);
  glint(ctx, 4, -19, 3.8);
  glint(ctx, -13, -6, 2.6);
}

/** e3 九转火丹：金丹旋纹 + 九星环绕 + 莲座 */
function drawE3(ctx: TCtx): void {
  // 背后金色椭圆轨道与九颗星砂
  ctx.save();
  ctx.rotate(-0.35);
  ell(ctx, 0, 1, 25, 11, undefined, 1.2);
  ctx.restore();
  circ(ctx, 0, 2, 15, rg(ctx, -4, -3, 1, 0, 2, 16, [[0, '#fff8d0'], [0.3, '#ffd166'], [0.7, '#e65c22'], [1, '#8c1b12']]), 1.8);
  // 丹体九转金旋纹
  spline(ctx, [[-12, -2], [-5, -8], [6, -7], [11, 0], [6, 8], [-5, 9], [-9, 4], [-2, 0], [4, 1]], rgba('#fff1b8', 0.92), 1.8);
  // 九颗星砂点
  for (let i = 0; i < 9; i++) {
    const a = -Math.PI * 0.85 + (i / 8) * Math.PI * 1.7;
    const x = Math.cos(a) * 23, y = 2 + Math.sin(a) * 13;
    circ(ctx, x, y, 1.9, GOLD_HI, 0.9);
  }
  // 金托云座
  poly(ctx, [[-16, 18], [-8, 14], [0, 17], [8, 14], [16, 18], [11, 23], [-11, 23]], gold(ctx), 1.5);
  glint(ctx, -5, -5, 4);
}

/** e4 天罡金剑：鎏金阔剑 + 北斗七星刻 */
function drawE4(ctx: TCtx): void {
  ctx.save();
  ctx.rotate(-0.58);
  // 金剑身（双面开刃 + 中脊）
  poly(ctx, [[0, -28], [6.5, -19], [6.5, 3], [-6.5, 3], [-6.5, -19]], gold(ctx), 1.8);
  poly(ctx, [[0, -28], [0, 3], [6.5, 3], [6.5, -19]], lg(ctx, 0, 0, 7, 0, [[0, rgba('#ffffff', 0.45)], [1, rgba('#6e4718', 0.3)]]), 0, null);
  line(ctx, 0, -25, 0, 2, '#8a5c1e', 1.1);
  // 北斗七星小金点沿中脊错落
  const stars: Pt[] = [[0, -21], [-2.2, -17.5], [1.8, -14], [0, -10.5], [-2.2, -6.5], [2, -3.5], [0, 0]];
  for (const [sx, sy] of stars) circ(ctx, sx, sy, 1.05, '#fff8dc', 0.6);
  hilt(ctx, 3, 18, 12, 'ruyi');
  ctx.restore();
  glint(ctx, 12, -20, 3.6);
  star(ctx, -15, -12, 3.4, 1.1, 4, GOLD_HI, 0.8);
}

/** e5 地脉灵珠：赭玉灵珠 + 金色地脉纹 */
function drawE5(ctx: TCtx): void {
  // 环绕金砂流带
  spline(ctx, [[-25, 8], [-12, -14], [12, -16], [25, -4]], rgba('#d7ad58', 0.65), 2.2, 1);
  circ(ctx, 0, 1, 16.5, rg(ctx, -5, -5, 2, 0, 1, 18, [[0, '#fbe6ae'], [0.4, '#c9a04e'], [0.85, '#7a5826'], [1, '#473112']]), 1.8);
  // 发光地脉金纹脉络
  const veins: Pt[][] = [
    [[-13, -2], [-6, -1], [-2, 4], [5, 5], [12, 1]],
    [[-2, 4], [-4, 11], [-1, 16]],
    [[-6, -1], [-8, -9], [-3, -14]],
    [[5, 5], [8, 11]],
  ];
  for (const v of veins) spline(ctx, v, '#ffe699', 1.6, 0.8);
  // 两颗悬浮金土碎石
  poly(ctx, [[-25, -11], [-19, -14], [-17, -8], [-22, -6]], gold(ctx), 1.2);
  poly(ctx, [[19, 15], [25, 13], [26, 19], [21, 21]], gold(ctx), 1.2);
  ell(ctx, -6, -7, 4, 2.4, rgba('#ffffff', 0.4), 0, -0.5);
  glint(ctx, 7, -10, 3);
}

/** e6 万灵宝匣：朱漆描金错金兽面宝匣 */
function drawE6(ctx: TCtx): void {
  // 匣盖顶面（等距）
  poly(ctx, [[-22, -8], [-12, -19], [14, -19], [23, -8], [0, 0]], wood(ctx), 1.6);
  // 匣盖正面与侧面
  poly(ctx, [[-22, -8], [0, 0], [23, -8], [23, 1], [0, 10], [-22, 1]], lg(ctx, -20, -10, 20, 8, [[0, '#9c3c26'], [1, '#5e1c12']]), 1.6);
  // 下箱体正面 + 侧面
  poly(ctx, [[-22, 1], [0, 10], [0, 24], [-22, 15]], lg(ctx, -22, 0, 0, 24, [[0, '#7d2c1d'], [1, '#47150d']]), 1.7);
  poly(ctx, [[23, 1], [0, 10], [0, 24], [23, 15]], lg(ctx, 0, 10, 23, 15, [[0, '#5e2016'], [1, '#2f0e08']]), 1.7);
  // 鎏金包角与箍带
  poly(ctx, [[-22, -8], [-18, -6.6], [-18, 2.2], [-14, 3.8], [-14, 16.5], [-22, 13]], gold(ctx), 1.1);
  poly(ctx, [[23, -8], [19, -6.6], [19, 2.2], [15, 3.8], [15, 16.5], [23, 13]], gold(ctx), 1.1);
  line(ctx, -12, -18, 8, -18, GOLD_M, 1.5);
  // 正面兽面锁扣牌
  ctx.save();
  ctx.transform(1, 0.38, 0, 1, 0, 0); // 贴合等距正面斜率
  rrect(ctx, -7, -1, 14, 12, 2, gold(ctx), 1.4);
  circ(ctx, -3, 3, 1.3, INK, 0); circ(ctx, 3, 3, 1.3, INK, 0);
  rrect(ctx, -2, 5.5, 4, 4.2, 0.8, INK, 0.8);
  ctx.restore();
  // 顶面云纹
  cloudCurl(ctx, -3, -11, 1, GOLD_M);
  cloudCurl(ctx, 7, -12, 0.85, GOLD_M);
  glint(ctx, -16, -13, 2.6);
}

/** e7 停云风波锁：如意金锁 + 青波珐琅 */
function drawE7(ctx: TCtx): void {
  // 顶部金链环
  ring2(ctx, 0, -23, 5.5, 3, gold(ctx), 1.3);
  // 如意云头锁体
  ctx.beginPath();
  ctx.moveTo(0, -14);
  ctx.bezierCurveTo(8, -22, 22, -18, 22, -7);
  ctx.bezierCurveTo(22, 4, 14, 13, 0, 20);
  ctx.bezierCurveTo(-14, 13, -22, 4, -22, -7);
  ctx.bezierCurveTo(-22, -18, -8, -22, 0, -14);
  ctx.closePath();
  ctx.fillStyle = gold(ctx); ctx.fill();
  ctx.strokeStyle = INK; ctx.lineWidth = 1.8; ctx.stroke();
  // 内嵌碧波珐琅心形/如意形
  ctx.beginPath();
  ctx.moveTo(0, -9.5);
  ctx.bezierCurveTo(6, -16, 17, -13, 17, -6);
  ctx.bezierCurveTo(17, 2, 10, 9, 0, 15);
  ctx.bezierCurveTo(-10, 9, -17, 2, -17, -6);
  ctx.bezierCurveTo(-17, -13, -6, -16, 0, -9.5);
  ctx.closePath();
  ctx.fillStyle = lg(ctx, -14, -14, 14, 14, [[0, '#7fe3d8'], [0.5, '#2d9c9b'], [1, '#175468']]);
  ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 1.2; ctx.stroke();
  // 波峰纹
  spline(ctx, [[-13, -2], [-8, -6], [-3, -2], [2, -6], [7, -2], [12, -5]], rgba('#d8fff8', 0.85), 1.5);
  spline(ctx, [[-11, 5], [-5, 1], [0, 5], [5, 1], [11, 5]], rgba('#d8fff8', 0.7), 1.3);
  // 锁孔金片与下坠金铃
  rrect(ctx, -3.5, -2, 7, 7, 1.5, gold(ctx), 1.2);
  poly(ctx, [[-1.2, -0.5], [1.2, -0.5], [1.8, 3.5], [-1.8, 3.5]], INK, 0, null);
  circ(ctx, 0, 24, 3.4, gold(ctx), 1.3);
  glint(ctx, -12, -11, 3);
}

/** e8 召雷符：紫霄雷符（紫金云篆 + 环绕电蛇） */
function drawE8(ctx: TCtx): void {
  // 环绕小电蛇
  poly(ctx, [[-17, -12], [-11, -16], [-14, -7], [-9, -9], [-15, 2]], '#ffe27a', 1.1);
  poly(ctx, [[16, -9], [11, -13], [13, -5], [9, -7], [14, 4]], '#ffe27a', 1.1);
  ctx.save();
  ctx.rotate(0.07);
  const purplePaper = lg(ctx, -10, -22, 10, 22, [[0, '#5c3b85'], [0.55, '#3f245f'], [1, '#251438']]);
  talismanPaper(ctx, purplePaper, GOLD_M);
  // 金色雷篆「雨」头田字云篆
  rune(ctx, [[-5, -14], [5, -14]], GOLD_HI, 1.7);
  rune(ctx, [[-4.5, -12], [-4.5, -5], [4.5, -5], [4.5, -12]], GOLD_HI, 1.5);
  line(ctx, -3, -8.5, 3, -8.5, GOLD_HI, 1.1);
  // 五雷号令竖勾主笔
  rune(ctx, [[0, -13], [0, 14], [-3, 12]], GOLD_HI, 2.1);
  rune(ctx, [[-5, -1], [5, -1]], '#e8b95a', 1.7);
  rune(ctx, [[-5, 4], [5, 4], [4, 9], [-3, 9]], '#e8b95a', 1.6);
  redSeal(ctx, 0, 16, 3.6);
  ctx.restore();
  glint(ctx, 12, -16, 2.8, '#ffe27a');
}

/** e9 移花接木龛：朱漆描金小神龛，内供灵枝新花 */
function drawE9(ctx: TCtx): void {
  // 后壁朱漆龛室
  rrect(ctx, -15, -9, 30, 28, 1.5, lg(ctx, -15, -9, 15, 19, [[0, '#8c2a1b'], [1, '#4a140c']]), 1.6);
  rrect(ctx, -11, -5, 22, 20, 2, '#24130e', 1.2);
  // 龛顶飞檐（金顶朱椽）
  poly(ctx, [[-25, -7], [-18, -17], [18, -17], [25, -7], [16, -9], [-16, -9]], gold(ctx), 1.7);
  poly(ctx, [[-19, -17], [-12, -24], [12, -24], [19, -17]], lg(ctx, -12, -24, 12, -17, [[0, '#f0cf7c'], [1, '#a4762c']]), 1.5);
  circ(ctx, 0, -24.5, 2.6, cinn(ctx), 1.1);
  // 两根描金红柱
  for (const x of [-14, 11]) {
    rrect(ctx, x, -8, 3, 26, 0.8, cinn(ctx), 1.1);
  }
  // 底座须弥台
  poly(ctx, [[-19, 17], [19, 17], [22, 24], [-22, 24]], gold(ctx), 1.6);
  // 龛内灵木枝 + 青绿叶 + 月白小花
  spline(ctx, [[-4, 14], [-1, 7], [2, -1], [5, -3]], '#8a5a32', 2.1, 0.8);
  spline(ctx, [[0, 6], [-6, 2], [-8, -2]], '#8a5a32', 1.6, 0.6);
  poly(ctx, [[-3, 5], [-11, 7], [-8, 1]], jade(ctx), 1.1);
  poly(ctx, [[2, 0], [10, 2], [7, -4]], jade(ctx), 1.1);
  // 接木新生花（两朵五瓣暖金花）
  for (const [cx, cy] of [[-7, -4], [5, -6]] as Pt[]) {
    for (let p = 0; p < 5; p++) {
      const a = (p / 5) * Math.PI * 2 - Math.PI / 2;
      circ(ctx, cx + Math.cos(a) * 2.6, cy + Math.sin(a) * 2.6, 2.1, IVORY, 0.7);
    }
    circ(ctx, cx, cy, 1.4, GOLD_M, 0.5);
  }
  glint(ctx, 0, -10, 2.4);
}

/** e10 风雷拳套：鎏金分节铠甲拳套 */
/** e10 风雷拳套：鎏金分节铠甲拳套（指峰圆弧贴合拳背） */
function drawE10(ctx: TCtx): void {
  ctx.save();
  ctx.scale(0.95, 0.95);
  ctx.rotate(-0.3);
  poly(ctx, [[-15, 3], [13, 3], [16, 21], [-13, 23]], bronze(ctx), 1.8);
  poly(ctx, [[-12, 7], [11, 7], [12, 19], [-11, 20]], gold(ctx), 1.2);
  gem(ctx, 0, 13.5, 4.2, 4.4, ['#d8fff4', '#46c99e', '#1b6b52']);
  // 拳背主甲块（圆润一体）
  rrect(ctx, -16.5, -11, 31, 15.5, 4.5, gold(ctx), 1.8);
  // 四枚圆顶指峰甲片（底部叠进拳背内，不分家）
  for (let i = 0; i < 4; i++) {
    const x = -12.4 + i * 7.3;
    ctx.beginPath();
    ctx.moveTo(x - 3.4, -4);
    ctx.lineTo(x - 3.4, -11);
    ctx.quadraticCurveTo(x - 3.4, -15, x, -15);
    ctx.quadraticCurveTo(x + 3.4, -15, x + 3.4, -11);
    ctx.lineTo(x + 3.4, -4);
    ctx.closePath();
    ctx.fillStyle = lg(ctx, x - 3, -15, x + 3, -5, [[0, '#fff3c8'], [1, '#c89942']]);
    ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 1.4; ctx.stroke();
    line(ctx, x - 1.2, -12.5, x + 0.8, -12.5, '#fff8e0', 1.1);
  }
  line(ctx, -14, -4.5, 12, -4.5, GOLD_D, 1.2);
  // 握拳拇指侧甲
  ctx.beginPath();
  ctx.moveTo(12, -3);
  ctx.quadraticCurveTo(23, -5, 22.5, 6);
  ctx.quadraticCurveTo(21, 14, 13, 13);
  ctx.closePath();
  ctx.fillStyle = gold(ctx); ctx.fill();
  ctx.strokeStyle = INK; ctx.lineWidth = 1.6; ctx.stroke();
  ctx.restore();
  poly(ctx, [[-23, -17], [-17, -20], [-19, -25], [-10, -28], [-13, -21]], '#9ef2d4', 1);
  poly(ctx, [[19, -22], [23, -18], [20, -15], [27, -10], [19, -11]], '#ffe48a', 1);
  glint(ctx, -10, -6, 3);
}

function drawT1(ctx: TCtx): void {
  // 披风主体（飘逸月白银紫绸缎）
  ctx.beginPath();
  ctx.moveTo(-11, -20);
  ctx.quadraticCurveTo(0, -25, 11, -20);
  ctx.bezierCurveTo(19, -10, 25, 8, 26, 19);
  ctx.quadraticCurveTo(14, 15, 8, 22);
  ctx.quadraticCurveTo(0, 15, -9, 22);
  ctx.quadraticCurveTo(-16, 16, -26, 20);
  ctx.bezierCurveTo(-24, 6, -18, -11, -11, -20);
  ctx.closePath();
  ctx.fillStyle = lg(ctx, -20, -22, 24, 22, [[0, '#fbf8ff'], [0.38, '#e8e0f5'], [0.7, '#bfb2d8'], [1, '#8e7fb0']]);
  ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 1.8; ctx.stroke();
  // 披风垂褶线
  spline(ctx, [[-6, -15], [-11, 2], [-13, 17]], rgba('#6c5c92', 0.55), 1.2);
  spline(ctx, [[7, -15], [12, 1], [15, 15]], rgba('#6c5c92', 0.5), 1.2);
  spline(ctx, [[1, -15], [2, 2], [1, 15]], rgba('#ffffff', 0.7), 1.3);
  // 下摆与边襟金绣滚边
  spline(ctx, [[-25, 16.5], [-15, 13.5], [-8, 19], [0, 12.8], [8, 19], [15, 13.5], [25, 16.5]], GOLD_M, 2.1, 0.6);
  spline(ctx, [[-10, -18], [-14, 2], [-20, 16]], GOLD_M, 1.6);
  spline(ctx, [[10, -18], [15, 2], [21, 16]], GOLD_M, 1.6);
  // 金线芍药绣花（左下摆一朵重瓣）
  const px = -6, py = 4;
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    ell(ctx, px + Math.cos(a) * 3.6, py + Math.sin(a) * 3.2, 3.2, 2.3, '#f3d68a', 0.8, a);
  }
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + 0.3;
    circ(ctx, px + Math.cos(a) * 1.8, py + Math.sin(a) * 1.6, 1.9, '#f6b8a8', 0.6);
  }
  circ(ctx, px, py, 1.4, CIN, 0.5);
  // 月白领扣 + 月珠
  poly(ctx, [[-12, -20], [0, -13], [12, -20], [7, -24], [-7, -24]], gold(ctx), 1.5);
  circ(ctx, 0, -16, 4.2, rg(ctx, -1, -17, 0.3, 0, -16, 4.5, [[0, '#ffffff'], [0.6, '#d5f3ea'], [1, '#7bb3a8']]), 1.3);
  glint(ctx, 8, -6, 3);
}

/** t2 混沌玄冰：深玄冰晶核 + 鎏金封印环链 */
/** t2 混沌玄冰：深玄冰晶核 + 鎏金封印束带与链扣 */
function drawT2(ctx: TCtx): void {
  for (const [x, y] of [[-24, -8], [23, -11], [-22, 15], [22, 14]] as Pt[]) {
    star(ctx, x, y, 2.8, 0.9, 4, '#bdeef8', 0.8);
  }
  // 玄冰巨晶（略收比例留足顶边）
  poly(ctx, [[-11, 19], [-14, -7], [0, -25], [14, -7], [11, 19], [0, 24]], lg(ctx, -14, -25, 14, 24, [[0, '#b8f0ff'], [0.35, '#3d8fb5'], [0.75, '#253b6b'], [1, '#171c3a']]), 1.8);
  circ(ctx, 0, 0, 7, rg(ctx, 0, 0, 1, 0, 0, 7.5, [[0, '#080614'], [0.6, '#4c246e'], [1, 'rgba(76,36,110,0)']]), 0);
  poly(ctx, [[0, -25], [-14, -7], [-11, 19], [-4, 16], [-3, -13]], rgba('#d6f8ff', 0.32), 0, null);
  // 两道斜交鎏金封印束带（宽 4.5 金带 + 铆钉 + 中央交叉金印扣）
  ctx.save();
  ctx.rotate(0.52);
  rrect(ctx, -24, -2.4, 48, 4.8, 1, gold(ctx), 1.4);
  for (const x of [-17, -10, 10, 17]) circ(ctx, x, 0, 0.9, INK, 0.4);
  ctx.restore();
  ctx.save();
  ctx.rotate(-0.52);
  rrect(ctx, -23, -2.4, 46, 4.8, 1, gold(ctx), 1.4);
  for (const x of [-16, -9, 9, 16]) circ(ctx, x, 0, 0.9, INK, 0.4);
  ctx.restore();
  // 中心金印方扣
  ctx.save();
  ctx.rotate(Math.PI / 4);
  rrect(ctx, -5.2, -5.2, 10.4, 10.4, 2, gold(ctx), 1.5);
  ctx.restore();
  circ(ctx, 0, 0, 3, cinn(ctx), 1.1);
  // 顶部朱砂封印符签（收在安全边距内）
  ctx.save();
  ctx.translate(4, -19); ctx.rotate(0.25);
  rrect(ctx, -3.6, -6, 7.2, 12, 1, paper(ctx), 1.2);
  line(ctx, -1.8, -2.5, 1.8, -2.5, CIN, 1.2);
  line(ctx, 0, -4, 0, 3.5, CIN, 1.3);
  line(ctx, -1.8, 1.8, 1.8, 1.8, CIN, 1.1);
  ctx.restore();
  glint(ctx, -6, -14, 3.4);
}

function drawT3(ctx: TCtx): void {
  const petal = (angle: number, len: number, wid: number, fill: Style) => {
    ctx.save();
    ctx.rotate(angle);
    ctx.beginPath();
    ctx.moveTo(0, 3);
    ctx.bezierCurveTo(-wid, -len * 0.3, -wid * 0.65, -len * 0.85, 0, -len);
    ctx.bezierCurveTo(wid * 0.65, -len * 0.85, wid, -len * 0.3, 0, 3);
    ctx.closePath();
    ctx.fillStyle = fill; ctx.fill();
    ctx.strokeStyle = INK; ctx.lineWidth = 1.4; ctx.stroke();
    line(ctx, 0, -2, 0, -len * 0.78, rgba('#ffe9a8', 0.7), 1);
    ctx.restore();
  };
  // 外层 8 瓣朱砂红莲
  for (let i = 0; i < 8; i++) {
    petal((i / 8) * Math.PI * 2 + Math.PI / 8, 27, 8.5, lg(ctx, 0, 2, 0, -26, [[0, '#7d160e'], [0.45, '#d93622'], [1, '#ff8c3b']]));
  }
  // 内层 6 瓣金红火瓣
  for (let i = 0; i < 6; i++) {
    petal((i / 6) * Math.PI * 2, 19, 6.8, lg(ctx, 0, 2, 0, -18, [[0, '#c92b18'], [0.6, '#f57b2e'], [1, '#ffd26e']]));
  }
  // 中央金丹莲心
  circ(ctx, 0, 0, 7.6, gold(ctx), 1.5);
  circ(ctx, 0, 0, 4.4, rg(ctx, -1, -1, 0.5, 0, 0, 5, [[0, '#ffffff'], [0.4, '#ffe08a'], [1, '#e0581c']]), 1.1);
  // 金色莲台底座
  poly(ctx, [[-15, 22], [15, 22], [11, 26], [-11, 26]], gold(ctx), 1.3);
  glint(ctx, -12, -14, 2.8);
  glint(ctx, 14, -12, 2.6);
}

/** t4 诛仙金锋：上古阔刃诛仙剑（古篆剑铭 + 断金纹） */
function drawT4(ctx: TCtx): void {
  ctx.save();
  ctx.rotate(0.62);
  // 阔厚古剑刃（上宽微收腰 + 锐利剑尖）
  poly(ctx, [[0, -30], [8.2, -20], [7, 4], [-7, 4], [-8.2, -20]], lg(ctx, -9, -24, 9, 4, [[0, '#f6f9fb'], [0.45, '#cbd6df'], [0.55, '#9fb0bd'], [1, '#596977']]), 1.9);
  // 中脊血槽 + 朱砂古篆剑铭三道
  rrect(ctx, -2.4, -18, 4.8, 21, 1.2, rgba('#3e4c59', 0.28), 0.9);
  rune(ctx, [[-1.4, -14], [1.4, -14]], CIN, 1.2);
  rune(ctx, [[0, -16], [0, -9]], CIN, 1.3);
  rune(ctx, [[-1.5, -6], [1.5, -6]], CIN, 1.2);
  rune(ctx, [[-1.2, -3], [1.2, -1], [-1, 1]], CIN, 1.2);
  // 金纹裂隙（神剑封印裂金线）
  poly(ctx, [[-6, -12], [-3.5, -10], [-5, -7.5]], GOLD_HI, 0.7, null);
  // 兽面鎏金宽剑格（獠牙护手的古剑制式）
  poly(ctx, [[-13, 1], [-8, -2], [0, -4], [8, -2], [13, 1], [10, 7], [4, 5], [-4, 5], [-10, 7]], gold(ctx), 1.8);
  circ(ctx, -6, 1.5, 1.4, INK, 0); circ(ctx, 6, 1.5, 1.4, INK, 0);
  gem(ctx, 0, 1, 2.4, 2.6, ['#ff9e88', '#c92d1e', '#6b130b']);
  // 玄色缠柄与金环剑首
  rrect(ctx, -3, 5, 6, 13, 1.4, lg(ctx, -3, 0, 3, 0, [[0, '#34302c'], [1, '#171412']]), 1.6);
  for (let yy = 7; yy < 17; yy += 3) line(ctx, -2.8, yy, 2.8, yy + 1.4, GOLD_M, 1.1);
  ring2(ctx, 0, 21.5, 4.6, 2, gold(ctx), 1.4);
  ctx.restore();
  // 剑气细丝与星芒
  line(ctx, -15, 12, -22, 20, rgba('#e8d5a2', 0.65), 1.2);
  glint(ctx, 15, -18, 4.2);
}

/** t5 镇岳神石：五岳奇峰 + 金脉 + 封山黄符 */
function drawT5(ctx: TCtx): void {
  // 三峰层叠奇石（中峰最高）
  poly(ctx, [[-23, 15], [-19, -4], [-13, -11], [-8, -4], [-4, 15]], lg(ctx, -20, -12, -4, 16, [[0, '#6f827d'], [1, '#2c3b39']]), 1.6);
  poly(ctx, [[5, 15], [11, -6], [17, -13], [21, -3], [24, 15]], lg(ctx, 8, -14, 22, 15, [[0, '#5d7472'], [1, '#22302f']]), 1.6);
  poly(ctx, [[-15, 17], [-11, -10], [0, -26], [12, -9], [15, 17]], lg(ctx, -12, -26, 12, 16, [[0, '#8ea39d'], [0.5, '#526b67'], [1, '#263836']]), 1.8);
  // 金脉岩纹
  spline(ctx, [[0, -22], [-3, -10], [1, -2], [-3, 10]], GOLD_HI, 1.5, 0.6);
  spline(ctx, [[-11, -7], [-14, 2], [-12, 12]], GOLD_M, 1.2);
  spline(ctx, [[10, -6], [8, 3], [11, 11]], GOLD_M, 1.2);
  // 山顶封岳朱砂黄符
  ctx.save();
  ctx.translate(0, -13); ctx.rotate(0.08);
  rrect(ctx, -4.5, -8, 9, 17, 1, paper(ctx), 1.3);
  rune(ctx, [[-2.5, -4], [2.5, -4]], CIN, 1.3);
  rune(ctx, [[0, -6], [0, 6]], CIN, 1.4);
  rune(ctx, [[-2.2, 1], [2.2, 1]], CIN, 1.2);
  ctx.restore();
  // 须弥金石座
  poly(ctx, [[-22, 16], [22, 16], [25, 24], [-25, 24]], gold(ctx), 1.7);
  line(ctx, -19, 20, 19, 20, GOLD_D, 1.1);
  glint(ctx, -7, -19, 2.8);
}

/** t6 造化玉碟：白玉圆碟 + 太极阴阳 + 外圈八卦爻 */
function drawT6(ctx: TCtx): void {
  circ(ctx, 0, 0, 26, gold(ctx), 1.8);
  circ(ctx, 0, 0, 23, lg(ctx, -18, -20, 18, 20, [[0, '#fffdf6'], [0.6, '#efe7d2'], [1, '#c8b994']]), 1.4);
  // 外圈八卦爻纹（乾兑离震巽坎艮坤）
  const trigrams = [
    [1, 1, 1], [1, 1, 0], [1, 0, 1], [1, 0, 0],
    [0, 1, 1], [0, 1, 0], [0, 0, 1], [0, 0, 0],
  ];
  for (let i = 0; i < 8; i++) {
    ctx.save();
    ctx.rotate((i / 8) * Math.PI * 2);
    const tri = trigrams[i];
    for (let b = 0; b < 3; b++) {
      const yy = -19.6 + b * 2.2;
      if (tri[b]) rrect(ctx, -3.1, yy - 0.65, 6.2, 1.35, 0.3, INK, 0);
      else {
        rrect(ctx, -3.1, yy - 0.65, 2.5, 1.35, 0.25, INK, 0);
        rrect(ctx, 0.6, yy - 0.65, 2.5, 1.35, 0.25, INK, 0);
      }
    }
    ctx.restore();
  }
  // 中央太极（精确几何 S 鱼）
  circ(ctx, 0, 0, 13.2, '#fbf6e8', 1.3);
  ctx.save();
  ctx.rotate(0.35);
  ctx.beginPath();
  ctx.arc(0, 0, 12.6, -Math.PI / 2, Math.PI / 2, false);
  ctx.closePath();
  ctx.fillStyle = '#1c1610'; ctx.fill();
  circ(ctx, 0, 6.3, 6.3, '#1c1610', 0, null);
  circ(ctx, 0, -6.3, 6.3, '#fbf6e8', 0, null);
  circ(ctx, 0, 6.3, 2.1, '#fbf6e8', 0, null);
  circ(ctx, 0, -6.3, 2.1, '#1c1610', 0, null);
  ctx.restore();
  circ(ctx, 0, 0, 13.2, undefined, 1.3);
  glint(ctx, -13, -13, 2.6);
}

/** t7 灭世雷劫：紫霄雷云 + 金雷劫珠 + 雷霆下击 */
/** t7 灭世雷劫：紫霄雷云 + 三股粗金雷霆下击 */
function drawT7(ctx: TCtx): void {
  const bolt = (pts: Pt[], fill: Style) => poly(ctx, pts, fill, 1.6);
  // 三道粗金闪电（先画后层两侧，再画中轴主雷）
  bolt([[-14, 2], [-21, 11], [-16, 11], [-23, 24], [-11, 12], [-16, 12], [-9, 2]], GOLD_M);
  bolt([[14, 2], [21, 11], [16, 11], [23, 24], [11, 12], [16, 12], [9, 2]], GOLD_M);
  bolt([[1, 0], [-9, 12], [-2, 12], [-10, 28], [10, 10], [3, 10], [9, 0]], gold(ctx));
  line(ctx, 2, 3, -5, 12, '#fff7cc', 1.4);
  // 紫霄雷云（扁宽层叠云团）
  const cloudFill = lg(ctx, -22, -23, 22, 8, [[0, '#e0c2f8'], [0.35, '#965ec4'], [0.8, '#532d80'], [1, '#2d1848']]);
  circ(ctx, -15, -4, 9.5, cloudFill, 1.5);
  circ(ctx, -7, -13, 11, cloudFill, 1.5);
  circ(ctx, 6, -14, 11.5, cloudFill, 1.5);
  circ(ctx, 16, -4, 9.5, cloudFill, 1.5);
  rrect(ctx, -19, -9, 38, 13, 6.5, cloudFill, 1.5);
  // 云团底部金边勾云纹（简练古卷云，不画成五官）
  spline(ctx, [[-17, 1], [-8, 2.5], [0, 1.5], [8, 2.5], [17, 1]], GOLD_M, 1.4);
  cloudCurl(ctx, -10, -9, 0.95, GOLD_HI, 1.4);
  cloudCurl(ctx, 10, -10, 0.9, GOLD_HI, 1.3);
  // 云间紫金电核光
  circ(ctx, 0, -3, 8, rg(ctx, 0, -3, 0.5, 0, -3, 8.5, [[0, '#ffffff'], [0.4, '#ffe58f'], [1, 'rgba(240,168,44,0)']]), 0);
  glint(ctx, 0, -3, 6, '#fff5c8');
}

function drawT8(ctx: TCtx): void {
  // 5 柄小剑从匣口呈扇面飞出（从左到右展开）
  const angles = [-0.78, -0.38, 0, 0.38, 0.78];
  for (const a of angles) {
    ctx.save();
    ctx.translate(0, -2);
    ctx.rotate(a);
    // 小剑身
    poly(ctx, [[0, -26], [2.8, -21], [2.8, -10], [-2.8, -10], [-2.8, -21]], steel(ctx), 1.2);
    line(ctx, 0, -23, 0, -11, '#ffffff', 0.8);
    // 小金格与小柄
    rrect(ctx, -4.8, -10.5, 9.6, 2.4, 0.8, gold(ctx), 1);
    rrect(ctx, -1.6, -8.2, 3.2, 5.5, 0.8, cinn(ctx), 0.9);
    ctx.restore();
  }
  // 剑匣后壁（匣口上沿）
  poly(ctx, [[-17, -7], [17, -7], [15, 20], [-15, 20]], wood(ctx), 1.7);
  // 打开翻起的匣盖（向左后方斜立）
  poly(ctx, [[-19, -8], [-26, -22], [-19, -24], [-12, -8]], lg(ctx, -25, -22, -12, -8, [[0, '#c84b33'], [1, '#6e2015']]), 1.5);
  line(ctx, -22, -19, -15, -8, GOLD_M, 1.2);
  // 匣身正面金镶与云纹
  rrect(ctx, -15.5, -5, 31, 23, 2.5, lg(ctx, -15, -5, 15, 18, [[0, '#b83e2a'], [1, '#5a190f']]), 1.5);
  rrect(ctx, -12, -1, 24, 15, 1.8, wood(ctx), 1.2);
  // 匣面鎏金八卦扣与描金线
  cloudCurl(ctx, -6, 6.5, 0.95, GOLD_M, 1.2);
  cloudCurl(ctx, 6, 6.5, 0.95, GOLD_M, 1.2);
  circ(ctx, 0, 6.5, 3.2, gold(ctx), 1.1);
  line(ctx, -13, -5, 13, -5, GOLD_HI, 1.5);
  glint(ctx, 12, -23, 3);
}

/** t9 绿日光阴：青铜日晷 + 碧绿日轮 + 金晷针 */
function drawT9(ctx: TCtx): void {
  // 晷针（三角金圭表斜指）
  poly(ctx, [[-3, -6], [2, -25], [8, 2]], gold(ctx), 1.5);
  // 晷盘（立体扁圆盘）
  ell(ctx, 0, 6, 25, 15.5, lg(ctx, -24, -10, 24, 20, [[0, '#f0d28c'], [0.5, '#c99c48'], [1, '#76521f']]), 1.8);
  ell(ctx, 0, 6, 20, 12, lg(ctx, -18, 0, 18, 16, [[0, '#5f8275'], [1, '#2e4f46']]), 1.4);
  // 晷面时刻刻度金线
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    line(ctx, Math.cos(a) * 14.5, 6 + Math.sin(a) * 8.6, Math.cos(a) * 19, 6 + Math.sin(a) * 11.4, GOLD_HI, 1.2);
  }
  // 碧绿日轮悬浮于晷盘上方
  circ(ctx, 0, -13, 10, rg(ctx, -2, -15, 1, 0, -13, 10.5, [[0, '#eaffb8'], [0.35, '#6ef29b'], [0.8, '#22a365'], [1, '#0f5e3b']]), 1.6);
  // 碧绿日晕光环（无填充圆线）
  circ(ctx, 0, -13, 13.5, undefined, 1.2, rgba('#8cf7b6', 0.75));
  glint(ctx, -3, -16, 4);
  glint(ctx, -15, 4, 2.4);
}

/** t10 吞食天地：错金饕餮纹青铜鼎 */
function drawT10(ctx: TCtx): void {
  // 三足鼎立
  for (const [x0, x1] of [[-15, -17], [0, 0], [15, 17]] as [number, number][]) {
    poly(ctx, [[x0 - 4, 13], [x0 + 4, 13], [x1 + 2.6, 27], [x1 - 2.6, 27]], bronze(ctx), 1.6);
  }
  // 双立耳
  rrect(ctx, -18, -20, 7, 11, 3, gold(ctx), 1.5);
  rrect(ctx, 11, -20, 7, 11, 3, gold(ctx), 1.5);
  // 鼎腹圆浑（青铜渐变）
  ctx.beginPath();
  ctx.moveTo(-20, -10);
  ctx.bezierCurveTo(-25, 4, -18, 15, 0, 16);
  ctx.bezierCurveTo(18, 15, 25, 4, 20, -10);
  ctx.closePath();
  ctx.fillStyle = lg(ctx, -20, -10, 20, 16, [[0, '#8fa88e'], [0.3, '#6d7f62'], [0.75, '#49573c'], [1, '#2c361f']]);
  ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 1.8; ctx.stroke();
  // 口沿金箍与弦纹
  rrect(ctx, -21.5, -12.5, 43, 4.5, 1.5, gold(ctx), 1.4);
  line(ctx, -20, 9, 20, 9, GOLD_D, 1.2);
  // 饕餮兽面金纹（对称几何角、目、鼻、卷纹）
  poly(ctx, [[-12, -3], [-6, -6], [-2, -3], [-5, -1]], gold(ctx), 1); // 左眉
  poly(ctx, [[12, -3], [6, -6], [2, -3], [5, -1]], gold(ctx), 1); // 右眉
  ell(ctx, -6, 1.5, 2.6, 1.8, GOLD_HI, 0.9);
  ell(ctx, 6, 1.5, 2.6, 1.8, GOLD_HI, 0.9);
  rrect(ctx, -2, -2, 4, 9, 1, gold(ctx), 0.9); // 鼻梁扉棱
  // 左右卷云角纹
  cloudCurl(ctx, -14, 4, 0.8, GOLD_HI, 1.2);
  cloudCurl(ctx, 14, 4, 0.8, GOLD_HI, 1.2);
  // 鼎口升腾金色宝气（扣「吞食天地」）
  spline(ctx, [[-5, -15], [-10, -20], [-3, -25], [2, -23]], rgba('#f8dc8c', 0.85), 2.2, 0.8);
  spline(ctx, [[4, -14], [10, -19], [7, -25], [12, -27]], rgba('#f8dc8c', 0.65), 1.8, 0.7);
  glint(ctx, -12, -8, 2.5);
}

/** t11 太虚交翦：交错开合的鎏金仙剪 + 太极柄环 */
/** t11 太虚交翦：X 形对称交剪的鎏金仙剪 + 双圆指环 */
function drawT11(ctx: TCtx): void {
  const half = (ang: number, zFront: boolean) => {
    ctx.save();
    ctx.translate(0, 2);
    ctx.rotate(ang);
    // 长刃（银钢渐变，刀尖朝 -y）
    poly(ctx, [[0, 5], [3.4, -6], [2.2, -26], [0, -30], [-1.8, -24], [-2.6, -5]], steel(ctx), 1.6);
    line(ctx, -0.2, -7, 0.4, -26, '#ffffff', 1.1);
    // 鎏金剪股（从交点连向下方圆指环）
    ctx.beginPath();
    ctx.moveTo(-3.2, -2);
    ctx.lineTo(3.2, -2);
    ctx.lineTo(4.4, 17);
    ctx.lineTo(-4.4, 17);
    ctx.closePath();
    ctx.fillStyle = gold(ctx); ctx.fill();
    ctx.strokeStyle = INK; ctx.lineWidth = 1.5; ctx.stroke();
    line(ctx, -1, 1, -1.6, 14, rgba('#fff6d2', 0.65), 1);
    // 圆指环（外金环 + 内孔）
    ring2(ctx, 0, 22, 7.6, 3.8, gold(ctx), 1.6);
    ctx.restore();
    void zFront;
  };
  // 左半（尖端朝左上、柄朝右下）画在底层；右半（尖朝右上、柄朝左下）叠在上层
  half(-0.5, false);
  half(0.5, true);
  // 太虚金轴铆钉
  circ(ctx, 0, 2, 4.2, gold(ctx), 1.5);
  circ(ctx, 0, 2, 1.6, cinn(ctx), 0.8);
  // 两侧淡墨金弧呼应「太虚」
  spline(ctx, [[-26, -6], [-23, -17], [-15, -25]], rgba('#d7ad58', 0.6), 1.4);
  spline(ctx, [[26, 10], [23, 20], [15, 26]], rgba('#d7ad58', 0.5), 1.4);
  glint(ctx, -13, -21, 3);
  glint(ctx, 13, -21, 3);
}

/** id → 专属器物绘制函数（33 件全部专属，无兜底问号） */
const DRAWERS: Record<string, (ctx: TCtx) => void> = {
  m1: drawM1, m2: drawM2, m3: drawM3, m4: drawM4, m5: drawM5, m6: drawM6,
  h1: drawH1, h2: drawH2, h3: drawH3, h4: drawH4, h5: drawH5, h6: drawH6,
  h7: drawH7, h8: drawH8, h9: drawH9, h10: drawH10,
  e1: drawE1, e2: drawE2, e3: drawE3, e4: drawE4, e5: drawE5,
  e6: drawE6, e7: drawE7, e8: drawE8, e9: drawE9, e10: drawE10,
  t1: drawT1, t2: drawT2, t3: drawT3, t4: drawT4, t5: drawT5,
  t6: drawT6, t7: drawT7, t8: drawT8, t9: drawT9, t10: drawT10, t11: drawT11,
};

export type TreasureGradeName = 'mortal' | 'human' | 'earth' | 'heaven';

export function treasureGradeOfId(id: string): TreasureGradeName {
  const c = id.charAt(0);
  if (c === 'm') return 'mortal';
  if (c === 'h') return 'human';
  if (c === 'e') return 'earth';
  return 'heaven';
}

/**
 * 稀有度内置底衬（画在器物之下，半径收在 ±30 内不裁切）：
 * 不用平涂色块盖住器物材质，而是用「光晕浓度 + 背环几何制式 + 明度差」三重信号区分四档，
 * 即使去掉文字与外部卡框，只看图标也能一眼认出凡/人/地/天。
 */
export function drawTreasureGradeAura(ctx: TCtx, grade: TreasureGradeName): void {
  ctx.save();
  if (grade === 'mortal') {
    // 凡品：暖石灰/哑光素托，无强光，单圈细暖灰环（低饱和，与翠青的人品拉开色度差）
    circ(ctx, 0, 0, 27.5, rg(ctx, 0, 0, 2, 0, 0, 28, [
      [0, 'rgba(214,207,190,0.34)'], [0.65, 'rgba(190,183,166,0.22)'], [1, 'rgba(170,164,148,0)'],
    ]), 0, null);
    circ(ctx, 0, 0, 27, undefined, 1.3, 'rgba(20,16,12,0.55)');
    circ(ctx, 0, 0, 27, undefined, 0.85, 'rgba(206,198,180,0.72)');
    // 底部一道素石弧托
    ctx.beginPath();
    ctx.arc(0, 0, 24.5, Math.PI * 0.22, Math.PI * 0.78);
    ctx.strokeStyle = 'rgba(206,198,180,0.5)'; ctx.lineWidth = 1.1; ctx.stroke();
  } else if (grade === 'human') {
    // 人品：翠青碧光晕 + 青玉双环 + 四正位圆灵珠
    circ(ctx, 0, 0, 30, rg(ctx, 0, 0, 4, 0, 0, 30, [
      [0, 'rgba(36,214,158,0.30)'], [0.62, 'rgba(36,214,158,0.28)'], [0.86, 'rgba(46,230,168,0.34)'], [1, 'rgba(46,230,168,0)'],
    ]), 0, null);
    circ(ctx, 0, 0, 27.5, undefined, 2.4, 'rgba(16,14,10,0.62)');
    circ(ctx, 0, 0, 27.5, undefined, 1.35, '#3ce6b0');
    circ(ctx, 0, 0, 24.2, undefined, 2.0, 'rgba(16,14,10,0.5)');
    circ(ctx, 0, 0, 24.2, undefined, 0.95, 'rgba(135,255,214,0.85)');
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 - Math.PI / 4;
      circ(ctx, Math.cos(a) * 27.5, Math.sin(a) * 27.5, 2.3, '#7effd2', 1.1);
    }
  } else if (grade === 'earth') {
    // 地品：紫霄灵晕 + 紫金灵环 + 八枚菱形晶座
    circ(ctx, 0, 0, 30, rg(ctx, 0, 0, 4, 0, 0, 30, [
      [0, 'rgba(166,86,255,0.34)'], [0.6, 'rgba(166,86,255,0.34)'], [0.86, 'rgba(196,120,255,0.42)'], [1, 'rgba(196,120,255,0)'],
    ]), 0, null);
    circ(ctx, 0, 0, 27.2, undefined, 2.6, 'rgba(16,12,20,0.65)');
    circ(ctx, 0, 0, 27.2, undefined, 1.5, '#c987ff');
    circ(ctx, 0, 0, 23.8, undefined, 1.0, 'rgba(226,186,255,0.7)');
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 - Math.PI / 2;
      const x = Math.cos(a) * 27.2, y = Math.sin(a) * 27.2;
      poly(ctx, [[x, y - 3.1], [x + 3.1, y], [x, y + 3.1], [x - 3.1, y]], '#e2b8ff', 1.05);
    }
  } else {
    // 天品：鎏金日轮佛光背光（造像式放射金芒 + 双金环 + 浓金灵晕）
    circ(ctx, 0, 0, 31, rg(ctx, 0, 0, 4, 0, 0, 31, [
      [0, 'rgba(255,196,64,0.34)'], [0.58, 'rgba(255,190,54,0.38)'], [0.85, 'rgba(255,210,92,0.52)'], [1, 'rgba(255,210,92,0)'],
    ]), 0, null);
    // 24 道放射佛光短芒（长短相间）
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      const r0 = 24.8, r1 = i % 2 === 0 ? 30.2 : 28.0;
      line(ctx, Math.cos(a) * r0, Math.sin(a) * r0, Math.cos(a) * r1, Math.sin(a) * r1, 'rgba(24,18,12,0.6)', 2.3);
      line(ctx, Math.cos(a) * r0, Math.sin(a) * r0, Math.cos(a) * r1, Math.sin(a) * r1, i % 2 === 0 ? '#ffd86b' : '#f3b938', 1.2);
    }
    circ(ctx, 0, 0, 24.8, undefined, 2.8, 'rgba(24,18,12,0.72)');
    circ(ctx, 0, 0, 24.8, undefined, 1.7, '#ffd86b');
    circ(ctx, 0, 0, 22.4, undefined, 1.1, 'rgba(255,234,168,0.85)');
  }
  ctx.restore();
}

/**
 * 在已平移到中心的 64×64 逻辑坐标系中画某件法宝图标。
 * 未知 id 走一个精致的通用金印兜底（绝不返回 `?`）。
 */
export function drawTreasureIconArt(ctx: TCtx, id: string, grade?: TreasureGradeName): void {
  ctx.save();
  ctx.lineJoin = 'round';
  // 先铺品阶底色灵晕与专属背环（器物画在上层，器型大小与材质完全不变）
  drawTreasureGradeAura(ctx, grade ?? treasureGradeOfId(id));
  ctx.lineCap = 'round';
  const fn = DRAWERS[id];
  if (fn) fn(ctx);
  else {
    rrect(ctx, -14, -14, 28, 28, 4, gold(ctx), 1.8);
    circ(ctx, 0, 0, 7, cinn(ctx), 1.4);
  }
  ctx.restore();
}
