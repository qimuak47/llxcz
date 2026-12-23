/**
 * 战场无碰撞装饰物（石塔 / 碑林）—— 纯 Canvas2D 绘制层（Phaser-free）。
 *
 * 用法：在 `GameScene.paintArena` 的第 7 步（地面笔触）之后、第 8 步（四边压暗）之前
 * 调用 `paintSceneryProps(ctx, W, H)`，直接烘进 `bg/world` 地面纹理：
 *   - 0 额外 draw call、0 额外显存、0 每帧 CPU 开销；
 *   - 自动吃到 `battleDim` 地面压暗、天劫 `tribTint` 红罩、魔化变暗与四边压暗；
 *   - 固定深度下角色/妖兽画在其上，采用斜俯视 3/4 顶面投影，走过时读作地面遗迹。
 *
 * 配色纪律：全部低饱和墨灰石色、明度低于妖兽与法术；刻字只做暗槽，不发光。
 */

export const SCENERY_ART_VERSION = 'v1';

const INK = '43,38,29';
const SHADE = '#4f4a3f';
const BODY = '#746e60';
const TOP = '#9a9382';
const RIM = '#bdb5a2';
const GROOVE = '#3d372c';
const MOSS = '#5c624a';

function rgba(rgb: string, a: number): string {
  const s = rgb.startsWith('#') ? rgb.slice(1) : null;
  if (s) {
    const n = parseInt(s, 16);
    return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
  }
  return `rgba(${rgb},${a})`;
}

type Rnd = () => number;

/** 与 paintArena 同风格的确定性线性随机 */
function makeRnd(seed: number): Rnd {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 柔边椭圆墨影（锚定地面） */
function groundShadow(
  ctx: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number, alpha = 0.32,
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(1, ry / rx);
  const g = ctx.createRadialGradient(0, 0, rx * 0.15, 0, 0, rx);
  g.addColorStop(0, rgba(INK, alpha));
  g.addColorStop(0.65, rgba(INK, alpha * 0.55));
  g.addColorStop(1, rgba(INK, 0));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, rx, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function poly(ctx: CanvasRenderingContext2D, pts: Array<[number, number]>): void {
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
  ctx.closePath();
}

/**
 * 斜俯视方块：底面中心在 (x, y)，半宽 halfW，高 h。
 * 菱形顶面 + 左暗右明的两侧壁，所有立碑/石塔的基底构件。
 */
function isoBox(
  ctx: CanvasRenderingContext2D,
  x: number, y: number, halfW: number, h: number,
  topFill: string = TOP, bodyFill: string = BODY, shadeFill: string = SHADE,
): void {
  const d = halfW * 0.42;
  const ty = y - h;
  // 左侧面（背光）
  poly(ctx, [[x - halfW, ty], [x, ty + d], [x, y + d], [x - halfW, y]]);
  ctx.fillStyle = shadeFill;
  ctx.fill();
  // 右侧面（中调）
  poly(ctx, [[x, ty + d], [x + halfW, ty], [x + halfW, y], [x, y + d]]);
  ctx.fillStyle = bodyFill;
  ctx.fill();
  // 顶面（受光）
  poly(ctx, [[x, ty - d], [x + halfW, ty], [x, ty + d], [x - halfW, ty]]);
  ctx.fillStyle = topFill;
  ctx.fill();

  // 墨线轮廓与内棱
  ctx.strokeStyle = rgba(INK, 0.82);
  ctx.lineWidth = 1.4;
  ctx.lineJoin = 'round';
  poly(ctx, [[x - halfW, ty], [x, ty + d], [x + halfW, ty], [x, ty - d]]);
  ctx.stroke();
  poly(ctx, [[x - halfW, ty], [x - halfW, y], [x, y + d], [x + halfW, y], [x + halfW, ty]]);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(x, ty + d);
  ctx.lineTo(x, y + d);
  ctx.stroke();
}

/** 斜俯视出檐层（密檐塔的檐）：外挑宽檐 + 向内收分的斜坡顶面 */
function pagodaEave(
  ctx: CanvasRenderingContext2D, x: number, y: number, halfW: number, thickness: number, rise: number,
): void {
  const d = halfW * 0.42;
  const innerW = halfW * 0.72;
  const ty = y - thickness;
  const peakY = ty - rise;
  // 檐下阴影带（一圈深色线脚，替代 1× 下看不清的斗拱）
  poly(ctx, [[x - halfW, ty], [x, ty + d], [x + halfW, ty], [x + halfW, ty + thickness], [x, ty + thickness + d], [x - halfW, ty + thickness]]);
  ctx.fillStyle = SHADE;
  ctx.fill();

  // 四坡檐顶：左前坡（亮）、右前坡（中亮）
  ctx.fillStyle = TOP;
  poly(ctx, [[x - halfW, ty], [x, ty + d], [x, peakY + innerW * 0.42], [x - innerW, peakY]]);
  ctx.fill();
  ctx.fillStyle = '#aba391';
  poly(ctx, [[x, ty + d], [x + halfW, ty], [x + innerW, peakY], [x, peakY + innerW * 0.42]]);
  ctx.fill();

  ctx.strokeStyle = rgba(INK, 0.85);
  ctx.lineWidth = 1.3;
  ctx.lineJoin = 'round';
  // 外檐轮廓
  poly(ctx, [[x - halfW, ty], [x, ty - d], [x + halfW, ty], [x, ty + d]]);
  ctx.stroke();
  // 内收脊线
  ctx.beginPath();
  ctx.moveTo(x - halfW, ty);
  ctx.lineTo(x - innerW, peakY);
  ctx.moveTo(x + halfW, ty);
  ctx.lineTo(x + innerW, peakY);
  ctx.moveTo(x, ty + d);
  ctx.lineTo(x, peakY + innerW * 0.42);
  ctx.stroke();
  // 檐口一线亮棱
  ctx.strokeStyle = rgba(RIM, 0.55);
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x - halfW + 2, ty);
  ctx.lineTo(x, ty + d - 1);
  ctx.lineTo(x + halfW - 2, ty);
  ctx.stroke();
}

/**
 * 密檐石塔（3–4 层）：斜俯视，底心 (x, y)，scale = 1 时总高约 128px。
 * 体量克制：比角色高出一截但不形成「一堵墙」。
 */
export function drawStonePagoda(
  ctx: CanvasRenderingContext2D, x: number, y: number, scale = 1, tiers = 4, seed = 1,
): void {
  const rnd = makeRnd(seed);
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  const baseX = 0;
  const baseY = 0;

  // 地影向右下投（光源左上）
  groundShadow(ctx, baseX + 14, baseY + 4, 44, 17, 0.34);

  // 两级台基
  isoBox(ctx, 0, 0, 30, 7, '#9d9685', BODY, SHADE);
  isoBox(ctx, 0, -7, 25, 8, TOP, BODY, SHADE);

  let curY = -15;
  let w = 22;
  for (let i = 0; i < tiers; i++) {
    const bodyH = 15 - i * 1.2;
    // 塔身
    isoBox(ctx, 0, curY, w * 0.78, bodyH, TOP, '#7b7567', '#555044');
    // 塔身正面门洞/佛龛暗痕（只在中大层画，够宽才画）
    if (w * 0.78 >= 12) {
      const ty = curY - bodyH;
      // 右前侧面上的竖龛（平行四边形）
      ctx.fillStyle = rgba(GROOVE, 0.75);
      poly(ctx, [[w * 0.39, ty + bodyH * 0.32], [w * 0.39 + 4.5, ty + bodyH * 0.32 - 2.4],
        [w * 0.39 + 4.5, ty + bodyH * 0.32 + 7], [w * 0.39, ty + bodyH * 0.32 + 9.4]]);
      ctx.fill();
    }
    curY -= bodyH;
    // 出檐
    pagodaEave(ctx, 0, curY, w, 4.5, 7.5 - i * 0.5);
    curY -= 4.5 + (7.5 - i * 0.5) * 0.8;
    w *= 0.79;
  }

  // 塔刹：刹座 + 刹杆 + 两枚宝珠（珠径 ≥ 2px，1× 下可读）
  const topW = Math.max(4.5, w * 0.8);
  isoBox(ctx, 0, curY + 2, topW, 5, TOP, BODY, SHADE);
  ctx.strokeStyle = rgba(INK, 0.9);
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(0, curY - 3);
  ctx.lineTo(0, curY - 22);
  ctx.stroke();
  for (const [dy, r] of [[-9, 3.2], [-15, 2.4]] as const) {
    ctx.fillStyle = TOP;
    ctx.strokeStyle = rgba(INK, 0.85);
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(0, curY + dy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  // 台基角落一点苔痕（低对比）
  ctx.fillStyle = rgba(MOSS, 0.35);
  for (let k = 0; k < 3; k++) {
    ctx.beginPath();
    ctx.ellipse(-22 + rnd() * 10, -2 + rnd() * 6, 3 + rnd() * 2, 1.6, 0.3, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/**
 * 残碑 / 断碑 / 半埋碑 / 空碑座。
 * variant: 0 残字碑（圆首）、1 断碑（斜茬 + 碎块）、2 半埋碑（只剩半截露出土面）、3 空碑座。
 */
export function drawSteleMonument(
  ctx: CanvasRenderingContext2D, x: number, y: number,
  variant: 0 | 1 | 2 | 3 = 0, tilt = 0, scale = 1, seed = 1,
): void {
  const rnd = makeRnd(seed);
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);

  groundShadow(ctx, 5, 2, 28, 11, 0.32);

  if (variant === 2) {
    // 半埋碑：没有完整碑座，只有浅浅土墩与半截碑身
    ctx.fillStyle = rgba('#6a5c45', 0.35);
    ctx.beginPath();
    ctx.ellipse(0, 2, 23, 8, 0, 0, Math.PI * 2);
    ctx.fill();
  } else {
    // 碑座石台
    isoBox(ctx, 0, 0, 21, variant === 3 ? 9 : 8, '#9e9786', BODY, SHADE);
    // 座上卯口
    isoBox(ctx, 0, -8, 15, 3, '#8d8675', BODY, SHADE);
  }

  if (variant !== 3) {
    ctx.save();
    ctx.translate(0, variant === 2 ? -4 : -11);
    ctx.rotate(tilt);

    const w = 28;
    const thick = 5.5;
    const h = variant === 0 ? 44 : variant === 1 ? 27 + rnd() * 8 : 21;

    const traceFront = (): void => {
      ctx.beginPath();
      ctx.moveTo(-w / 2, 0);
      ctx.lineTo(-w / 2, -h + (variant === 0 ? 8 : 0));
      if (variant === 0) {
        ctx.quadraticCurveTo(-w / 2, -h, 0, -h);
        ctx.quadraticCurveTo(w / 2, -h, w / 2, -h + 8);
      } else if (variant === 1) {
        ctx.lineTo(-5, -h - 4);
        ctx.lineTo(2, -h + 3);
        ctx.lineTo(9, -h - 2);
        ctx.lineTo(w / 2, -h + 5);
      } else {
        ctx.lineTo(w / 2, -h + 2);
      }
      ctx.lineTo(w / 2, 0);
      ctx.closePath();
    };

    // 背层厚度（整体向右上偏移，随后被正面盖住内半，绝不会冒出角）
    ctx.save();
    ctx.translate(thick, -3);
    traceFront();
    ctx.fillStyle = SHADE;
    ctx.fill();
    ctx.strokeStyle = rgba(INK, 0.8);
    ctx.lineWidth = 1.3;
    ctx.stroke();
    ctx.restore();

    // 正面（圆首/断茬/平头）
    traceFront();
    const grad = ctx.createLinearGradient(0, -h, 0, 0);
    grad.addColorStop(0, '#8c8574');
    grad.addColorStop(1, '#6b6558');
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.strokeStyle = rgba(INK, 0.85);
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // 断口受光新茬面
    if (variant === 1) {
      ctx.strokeStyle = rgba(TOP, 0.85);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-w / 2 + 2, -h + 1);
      ctx.lineTo(-5, -h - 3);
      ctx.lineTo(2, -h + 4);
      ctx.stroke();
    }

    // 碑额阴线 + 两列风化刻字（短竖槽，不发光）
    ctx.strokeStyle = rgba(GROOVE, 0.75);
    ctx.fillStyle = rgba(GROOVE, 0.78);
    if (variant === 0) {
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.arc(0, -h + 10, 6.5, Math.PI * 1.08, Math.PI * 1.92);
      ctx.stroke();
      for (const colX of [-6, 4]) {
        for (let row = 0; row < 4; row++) {
          const yy = -h + 20 + row * 5.5;
          ctx.fillRect(colX, yy, 2.4, 3.4);
        }
      }
    } else {
      for (let row = 0; row < 2; row++) {
        ctx.fillRect(-6, -h + 8 + row * 5.5, 2.2, 3);
      }
    }

    // 左侧受光窄棱
    ctx.strokeStyle = rgba(RIM, 0.5);
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(-w / 2 + 1.5, -3);
    ctx.lineTo(-w / 2 + 1.5, -h + 6);
    ctx.stroke();
    ctx.restore();

    // 断碑周围碎石块
    if (variant === 1 || variant === 2) {
      const chips = variant === 1 ? 3 : 2;
      for (let c = 0; c < chips; c++) {
        const cx = (rnd() - 0.35) * 44;
        const cy = 4 + rnd() * 9;
        const r = 3 + rnd() * 2.5;
        isoBox(ctx, cx, cy, r, r * 0.9, TOP, BODY, SHADE);
      }
    }
  }

  // 苔痕
  ctx.fillStyle = rgba(MOSS, 0.32);
  ctx.beginPath();
  ctx.ellipse(-12, 4, 5, 2.2, 0.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/** 单柄斜插断剑：剑刃朝下插入石中，剑格、剑茎、剑首与短剑穗朝上 */
function stuckSword(
  ctx: CanvasRenderingContext2D, bx: number, by: number, angle: number, len: number,
): void {
  ctx.save();
  ctx.translate(bx, by);
  ctx.rotate(angle); // 0 = 竖直（沿 -Y 向上为剑柄）

  // 剑刃：从石面 (0,2) 向上到剑格 (-len) —— 露在石外的是靠近剑格的一段剑身
  ctx.fillStyle = '#687074';
  poly(ctx, [[-2.6, 3], [-3.2, -len], [3.2, -len], [2.6, 3]]);
  ctx.fill();
  ctx.strokeStyle = rgba(INK, 0.82);
  ctx.lineWidth = 1.1;
  poly(ctx, [[-2.6, 3], [-3.2, -len], [3.2, -len], [2.6, 3]]);
  ctx.stroke();
  // 剑脊高光
  ctx.strokeStyle = rgba('#d5dadc', 0.75);
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(-0.8, 1);
  ctx.lineTo(-0.8, -len + 2);
  ctx.stroke();

  // 剑格（一字宽格，醒目的横向件）
  ctx.fillStyle = '#7a6442';
  ctx.strokeStyle = rgba(INK, 0.88);
  ctx.lineWidth = 1.2;
  ctx.fillRect(-10, -len - 4, 20, 4.5);
  ctx.strokeRect(-10, -len - 4, 20, 4.5);
  ctx.fillStyle = rgba('#c4aa72', 0.7);
  ctx.fillRect(-8, -len - 3.4, 16, 1.4);

  // 剑茎（缠绳两道）+ 剑首圆环
  ctx.fillStyle = '#4a3d2b';
  ctx.fillRect(-2.6, -len - 15, 5.2, 11);
  ctx.strokeRect(-2.6, -len - 15, 5.2, 11);
  ctx.strokeStyle = rgba('#a8926c', 0.65);
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(-2.6, -len - 9); ctx.lineTo(2.6, -len - 9);
  ctx.moveTo(-2.6, -len - 12); ctx.lineTo(2.6, -len - 12);
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(0, -len - 17.5, 3.2, 0, Math.PI * 2);
  ctx.fillStyle = '#8a7250';
  ctx.fill();
  ctx.strokeStyle = rgba(INK, 0.85);
  ctx.stroke();

  // 剑首一缕暗红旧剑穗（小面积点缀，帮助一眼认出「剑柄在上」）
  ctx.strokeStyle = rgba('#8c3b2e', 0.78);
  ctx.lineWidth = 2.2;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(1.5, -len - 19);
  ctx.quadraticCurveTo(7, -len - 18, 10, -len - 11);
  ctx.stroke();

  ctx.restore();
}

/** 剑冢插剑石墩：矮石丘 + 2–3 柄大角度分开的斜插断剑 */
export function drawSwordTombStone(
  ctx: CanvasRenderingContext2D, x: number, y: number, scale = 1, seed = 1,
): void {
  const rnd = makeRnd(seed);
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  groundShadow(ctx, 4, 3, 26, 11, 0.32);

  // 石丘
  ctx.beginPath();
  ctx.moveTo(-22, 3);
  ctx.quadraticCurveTo(-24, -11, -10, -14);
  ctx.quadraticCurveTo(6, -18, 20, -10);
  ctx.quadraticCurveTo(25, -2, 21, 5);
  ctx.quadraticCurveTo(0, 10, -22, 3);
  ctx.fillStyle = BODY;
  ctx.fill();
  ctx.strokeStyle = rgba(INK, 0.82);
  ctx.lineWidth = 1.4;
  ctx.stroke();
  ctx.fillStyle = rgba(TOP, 0.85);
  ctx.beginPath();
  ctx.ellipse(-2, -9, 15, 6, -0.08, 0, Math.PI * 2);
  ctx.fill();

  // rotate(a) 后 (0,-L) 落在 (-L*sin a, -L*cos a)：正角向左倾，负角向右倾
  stuckSword(ctx, -8, -8, 0.46 + rnd() * 0.08, 29 + rnd() * 5);
  stuckSword(ctx, 8, -8, -0.44 - rnd() * 0.08, 30 + rnd() * 5);
  if (rnd() > 0.4) stuckSword(ctx, 0, -11, (rnd() - 0.5) * 0.12, 35 + rnd() * 6);
  // 石丘前沿再压一小笔土痕，盖住剑根交接处
  ctx.strokeStyle = rgba(INK, 0.45);
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(-16, -2);
  ctx.quadraticCurveTo(0, 3, 16, -2);
  ctx.stroke();
  ctx.restore();
}

/**
 * 地面环形石阵广场（纯贴地为主）：
 * 风化残缺的地刻双环 + 8 道刻度 + 一圈低矮石础（高 8px）+ 两块倒伏碑板。
 */
export function drawRuinPlaza(
  ctx: CanvasRenderingContext2D, x: number, y: number, radius = 112, seed = 1,
): void {
  const rnd = makeRnd(seed);
  ctx.save();
  ctx.translate(x, y);

  // 地面极淡暗晕，压出「广场夯土」范围
  groundShadow(ctx, 0, 0, radius * 1.05, radius * 0.98, 0.1);

  // 风化断弧外环（三段断弧，不是规整圆规线）
  const arcs = [[0.15, 1.85], [2.2, 3.95], [4.3, 5.95]];
  for (const [a0, a1] of arcs) {
    ctx.strokeStyle = rgba(GROOVE, 0.26);
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, 0, radius, a0, a1);
    ctx.stroke();
    ctx.strokeStyle = rgba('#f2ebdc', 0.25);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(0, 0, radius - 2.5, a0, a1);
    ctx.stroke();
  }
  // 内刻环（细）
  ctx.strokeStyle = rgba(GROOVE, 0.2);
  ctx.lineWidth = 1.6;
  ctx.setLineDash([14, 9]);
  ctx.beginPath();
  ctx.arc(0, 0, radius * 0.66, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);

  // 八道短刻度
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4 + 0.2;
    ctx.strokeStyle = rgba(GROOVE, 0.25);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * (radius * 0.78), Math.sin(a) * (radius * 0.78));
    ctx.lineTo(Math.cos(a) * (radius * 0.9), Math.sin(a) * (radius * 0.9));
    ctx.stroke();
  }

  // 10 个矮石础围圈（缺 2 个形成残破缺口；2 个换成倒伏平碑板）
  const count = 10;
  for (let i = 0; i < count; i++) {
    if (i === 3 || i === 8) continue;
    const a = (i * Math.PI * 2) / count + 0.12 + (rnd() - 0.5) * 0.06;
    const px = Math.cos(a) * radius;
    const py = Math.sin(a) * radius * 0.94;
    groundShadow(ctx, px + 2, py + 1, 13, 6, 0.24);
    if (i === 5 || i === 1) {
      // 倒伏碑板：平躺在地的厚石板
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(a + 0.5);
      isoBox(ctx, 0, 0, 17, 5, TOP, BODY, SHADE);
      ctx.restore();
    } else {
      isoBox(ctx, px, py, 9 + rnd() * 2, 7 + rnd() * 3, TOP, BODY, SHADE);
    }
  }

  ctx.restore();
}

/** 单塔布局项 */
export interface PagodaLayoutItem { x: number; y: number; scale: number; tiers: number; baseYaw: number }
export interface SteleLayoutItem { x: number; y: number; variant: 0 | 1 | 2 | 3; tilt: number; scale: number; baseYaw: number }
export interface PlazaLayoutItem { x: number; y: number; r: number; seed: number }
export interface SwordLayoutItem { x: number; y: number; scale: number; seed: number }

export interface SceneryLayout {
  pagodas: PagodaLayoutItem[];
  steles: SteleLayoutItem[];
  plazas: PlazaLayoutItem[];
  swords: SwordLayoutItem[];
}

let cachedLayoutKey = '';
let cachedLayout: SceneryLayout | null = null;

/**
 * 全图装饰布局（确定性种子，地面层与 Sprite Stacking 共用同一份坐标）：
 * - 外围密檐石塔带成簇分布；三处聚落（两处碑林 + 溪畔剑冢）；中部零散孤碑/剑墩；
 * - 出生中心 (W/2, H/2) 约 290px 内留白。
 */
export function getSceneryLayout(W: number, H: number): SceneryLayout {
  const key = `${W}x${H}`;
  if (cachedLayout && cachedLayoutKey === key) return cachedLayout;
  const rnd = makeRnd(0x5a17c3);
  const cx0 = W / 2;
  const cy0 = H / 2;

  const pagodas: PagodaLayoutItem[] = [];
  const steles: SteleLayoutItem[] = [];
  const plazas: PlazaLayoutItem[] = [];
  const swords: SwordLayoutItem[] = [];

  const pushPagoda = (x: number, y: number, scale: number, tiers: number) => {
    pagodas.push({ x, y, scale, tiers, baseYaw: (rnd() - 0.5) * 20 });
  };
  const pushStele = (x: number, y: number, variant: 0 | 1 | 2 | 3, tilt: number, scale: number) => {
    steles.push({ x, y, variant, tilt, scale, baseYaw: (rnd() - 0.5) * 22 });
  };
  const pushSword = (x: number, y: number, scale: number) => {
    swords.push({ x, y, scale, seed: Math.floor(rnd() * 1e6) });
  };

  // 1. 外围塔簇
  const clusters: Array<[number, number, number]> = [];
  for (const x of [210, 590, 1050, 1740, 2220, 2680]) clusters.push([x, 158 + rnd() * 22, 1.06]);
  for (const y of [370, 700, 1080, 1410]) {
    clusters.push([74 + rnd() * 30, y, 0.92]);
    clusters.push([W - 74 - rnd() * 30, y + 90, 0.92]);
  }
  for (const x of [360, 940, 1340, 1980, 2480]) clusters.push([x, H - 82 - rnd() * 24, 0.84]);

  for (const [bx, by, bs] of clusters) {
    const dir = bx < 200 ? 1 : bx > W - 200 ? -1 : (rnd() > 0.5 ? 1 : -1);
    pushPagoda(bx, by, bs * (0.95 + rnd() * 0.15), 4);
    pushPagoda(bx + dir * (58 + rnd() * 22), by - 26 - rnd() * 14, bs * 0.64, 3);
    pushStele(bx - dir * (52 + rnd() * 18), by + 30 + rnd() * 12, rnd() > 0.5 ? 1 : 0, (rnd() - 0.5) * 0.3, 0.85);
    if (rnd() > 0.5) pushSword(bx + dir * (30 + rnd() * 14), by + 38, 0.8);
  }

  // 2. 三处聚落
  const plazaDefs: Array<[number, number, number]> = [
    [760, 880, 118],
    [2130, 850, 112],
    [1450, 1250, 96],
  ];
  for (const [px, py, r] of plazaDefs) {
    plazas.push({ x: px, y: py, r, seed: Math.floor(rnd() * 1e6) });
    const count = 6;
    for (let i = 0; i < count; i++) {
      const a = (i * Math.PI * 2) / count + 0.35;
      const sx = px + Math.cos(a) * (r + 30);
      const sy = py + Math.sin(a) * (r * 0.86 + 22);
      const variant = (i % 3 === 0 ? 0 : i % 3 === 1 ? 1 : 2) as 0 | 1 | 2;
      pushStele(sx, sy, variant, (rnd() - 0.5) * 0.34, 0.95 + rnd() * 0.15);
    }
    pushPagoda(px - r * 0.72, py - r * 0.95, 0.78, 4);
    pushPagoda(px + r * 0.78, py - r * 0.88, 0.68, 3);
    pushSword(px - r * 0.25, py + 12, 0.95);
    pushSword(px + r * 0.3, py - 8, 0.85);
  }

  // 3. 零散孤碑 / 剑墩
  let placed = 0;
  let guard = 0;
  while (placed < 22 && guard++ < 300) {
    const x = 260 + rnd() * (W - 520);
    const y = 640 + rnd() * (H - 860);
    if (Math.hypot(x - cx0, y - cy0) < 290) continue;
    if (plazaDefs.some(([px, py, r]) => Math.hypot(x - px, y - py) < r + 95)) continue;
    const roll = rnd();
    if (roll < 0.55) {
      const v = (roll < 0.2 ? 0 : roll < 0.42 ? 1 : roll < 0.55 ? 2 : 3) as 0 | 1 | 2 | 3;
      pushStele(x, y, v, (rnd() - 0.5) * 0.4, 0.85 + rnd() * 0.25);
    } else {
      pushSword(x, y, 0.85 + rnd() * 0.2);
    }
    placed++;
  }

  cachedLayout = { pagodas, steles, plazas, swords };
  cachedLayoutKey = key;
  return cachedLayout;
}

/** 塔在地面上的缩放倍率（石塔与碑身共用布局 scale，再乘各自 stacking 基准倍率） */
export const SCENERY_GROUND_SHADOW = { pagoda: 1.15, stele: 1.1 } as const;

/**
 * 地面装饰层（在 paintArena 第 7 步后、第 8 步四边压暗前调用）：
 * - 始终画：石阵地刻与石础、倒伏碑板、平面剑墩、立碑/石塔的地面投影与苔痕；
 * - `includeFlatBodies = true`（Canvas 回退渲染器）：连石塔/碑身平面立绘一起画进地面；
 * - `includeFlatBodies = false`（WebGL）：石塔/碑身交给运行时 Sprite Stacking Mesh，地面只留投影。
 */
export function paintSceneryGround(
  ctx: CanvasRenderingContext2D, W: number, H: number, includeFlatBodies = false,
): void {
  const layout = getSceneryLayout(W, H);
  for (const pl of layout.plazas) drawRuinPlaza(ctx, pl.x, pl.y, pl.r, pl.seed);

  // 剑墩保持平面
  const swordsSorted = [...layout.swords].sort((a, b) => a.y - b.y);
  for (const s of swordsSorted) drawSwordTombStone(ctx, s.x, s.y, s.scale, s.seed);

  // 立碑与石塔的地面投影 + 底座周围苔点
  for (const p of layout.pagodas) {
    groundShadow(ctx, p.x + 14 * p.scale, p.y + 4 * p.scale, 42 * p.scale, 16 * p.scale, 0.32);
  }
  for (const st of layout.steles) {
    groundShadow(ctx, st.x + 5 * st.scale, st.y + 2 * st.scale, 27 * st.scale, 11 * st.scale, 0.3);
    if (st.variant === 2) {
      ctx.fillStyle = rgba('#6a5c45', 0.35);
      ctx.beginPath();
      ctx.ellipse(st.x, st.y + 2, 23 * st.scale, 8 * st.scale, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  if (includeFlatBodies) {
    type Item = { y: number; draw: () => void };
    const items: Item[] = [];
    layout.pagodas.forEach((p, i) => items.push({ y: p.y, draw: () => drawStonePagoda(ctx, p.x, p.y, p.scale, p.tiers, 100 + i) }));
    layout.steles.forEach((st, i) => items.push({ y: st.y, draw: () => drawSteleMonument(ctx, st.x, st.y, st.variant, st.tilt, st.scale, 200 + i) }));
    items.sort((a, b) => a.y - b.y);
    for (const it of items) it.draw();
  }
}

/** 兼容旧调用：纯平面版本 */
export function paintSceneryProps(ctx: CanvasRenderingContext2D, W: number, H: number): void {
  paintSceneryGround(ctx, W, H, true);
}
