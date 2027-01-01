/**
 * 石碑卡美术 —— 三选一 / 坊市卡片的石板、裂缝溢光与品阶雾气。
 *
 * 全部是 **Canvas2D 纯函数**（不引 Phaser）：只依赖 2D 上下文与尺寸，不闭包 scene、
 * 不读全局状态。因此同一份代码既能经 `bakeCanvasTexture` 烘成游戏纹理，
 * 也能粘进一个独立 HTML 里双击预览（调参时不必开引擎）。
 *
 * 分层（运行时零重绘，只改 alpha / scale）：
 *   · 石板   —— 静态：轮廓 / 体积 / 石纹 / 裂缝暗槽
 *   · 裂缝光 —— 静态烘焙，运行时只改 alpha（呼吸）
 *   · 雾气   —— 静态烘焙，运行时只改 alpha（极缓的明暗起伏，**不漂移**）
 *
 * 坐标约定：绘制回调里 **卡片左上角为原点**（调用方负责把原点平移到雾区 / 投影留白内）。
 */
import { cssColor } from '../utils/canvas';

/**
 * 全部可调参数集中在这里：改完重新打包即可，不必碰绘制代码。
 *
 * 前三项与示例页（`.shot/mock-stele-card.html`）的三个滑块同名同义，
 * 数值可以直接照搬。
 */
export const STELE_TUNING = {
  /** 雾气强度（示例页「雾气」滑块）。0 = 关闭雾气 */
  mist: 1.8,
  /** 裂缝溢光强度（示例页「裂缝光」滑块）。0 = 只留暗槽 */
  crackGlow: 0.8,
  /** 石纹强度（示例页「石纹」滑块）：层理 / 凿痕 / 坑点 / 颗粒 */
  stoneNoise: 1.0,
  /** 雾区外扩（设计像素）：卡面四周留给雾气的宽度 */
  mistPad: 44,
  /** 石板整体压暗（0.10 = 比示例页暗 10%） */
  stoneDarken: 0.1,
  /** 顶部品阶刻线：按决策关掉，品阶只由裂缝光与雾气体现 */
  tierRule: false,
  /** 裂缝光呼吸周期（秒） */
  breathSeconds: 2.4,
  /**
   * 雾气漂移幅度（设计像素）。
   * 默认 0 = 不漂移：整圈雾一起平移会读成「卡片在晃」，而且雾团被雾区边界切掉的那条硬边会跟着扫。
   */
  mistDrift: 0,
  /** 雾气明暗起伏幅度（0 = 完全静止）。只改 alpha，不动位置 */
  mistBreath: 0.1,
  /** 雾气明暗起伏周期（秒） */
  mistBreathSeconds: 5.5,
  /** 石板 / 裂纹变体数：按卡片序号轮换，三张并排不会长一个样 */
  variants: 3,
  /** hover 时雾气的放大倍率 */
  hoverMistScale: 1.06,
  /** hover 时额外叠一层裂缝光的透明度 */
  hoverGlowBoost: 0.35,
};

/** 纹理 key 的版本号：改了上面任何一项又不想清缓存时，把它 +1 */
export const STELE_ART_VERSION = 'v4';

/**
 * 面板（属性 / 法宝 / 伤害统计 / 先天灵宝）的石碑材质参数。
 *
 * 与卡片分开一份：卡片是「一块招牌」，可以整面裂开、裂缝光当品阶标识；
 * 面板里全是正文，裂缝只能缩在四角、石板要压得更暗，否则字就花了。
 */
export const STELE_PANEL_TUNING = {
  /** 雾气强度 */
  mist: 1.25,
  /**
   * 雾气去饱和（0~1）：面板主题色是纯色（亮黄 / 正红），直接当雾会读成霓虹灯管；
   * 往同亮度灰里掺一档，色相不变但服帖。
   */
  mistDesat: 0.3,
  /** 裂缝溢光强度：面板里只留一点微光，主要靠暗槽读出「有缝」 */
  crackGlow: 0.22,
  /** 石纹强度 */
  stoneNoise: 0.85,
  /** 雾区外扩（设计像素）：面板四周留给雾气的宽度 */
  mistPad: 58,
  /** 石板整体压暗：比卡片（0.10）暗一档，正文对比度优先 */
  stoneDarken: 0.3,
  /** 裂缝暗槽不透明度：卡片是 0.58 */
  groove: 0.3,
  /** 裂缝最多伸进面板多少（占短边的比例）—— 只在四角，不穿正文 */
  crackReach: 0.13,
  /** 崩口上限：面板周长长，3 个不够看 */
  chips: 6,
  /** 裂缝光呼吸周期（秒） */
  breathSeconds: 3.4,
  /** 雾气明暗起伏幅度 */
  mistBreath: 0.08,
  /** 雾气明暗起伏周期（秒） */
  mistBreathSeconds: 6.5,
};

/** 面板纹理 key 的版本号 */
export const STELE_PANEL_ART_VERSION = 'p2';

/** 石板投影留白（设计像素）：阴影模糊 14 + 下偏 5，再留一点余量 */
export const STELE_SHADOW_PAD = 26;

const TAU = Math.PI * 2;

export type StelePts = Array<[number, number]>;

export interface SteleCrackSeg {
  x1: number; y1: number; x2: number; y2: number;
  /** 线宽（设计像素） */
  w: number;
  /** 亮度系数：中段最亮、两端渐隐 —— 读作「光从缝里透出来」而不是整条描边 */
  k: number;
  /** 呼吸相位（运行时整层统一呼吸，这里只用于错开同批节点） */
  ph: number;
}

export interface SteleMistBlob {
  x: number; y: number;
  /** 椭圆朝向（弧度）：沿法线 = 向外散发的雾羽，沿切线 = 贴边雾缕 */
  rot: number;
  /** 沿 rot 方向的半径 */
  rMajor: number;
  /** 垂直于 rot 方向的半径 */
  rMinor: number;
  /** 峰值不透明度（很淡，靠叠加成云） */
  a: number;
  ph: number; sp: number;
}

export interface SteleLayers {
  outline: StelePts;
  cracks: SteleCrackSeg[];
  blobs: SteleMistBlob[];
}

export interface SteleDrawOpt {
  /** 烘焙超采样倍率：调用方已 `ctx.scale(s, s)`，阴影模糊要按它换算 */
  s: number;
  /** 品阶色（0xRRGGBB） */
  color: number;
  noise: number;
  glow: number;
  mist: number;
  darken: number;
  tierRule: boolean;
  /** 裂缝暗槽不透明度（默认 0.58）。面板里正文多，暗槽要压淡 */
  groove?: number;
}

/** 可复现的伪随机（同一 seed 每次烘出来一模一样，纹理才能被缓存复用） */
export function mulberry32(seed: number): () => number {
  let a = seed | 0;
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

/** 小卡（竖屏 150 宽）按宽度收一档，避免裂纹 / 雾团比卡还大 */
export function steleScale(w: number): number {
  return clamp(w / 220, 0.62, 1);
}

/** 把 0xRRGGBB 朝白色提亮 k（0~1），返回 `rgba()` 字符串 */
function lighten(color: number, k: number, alpha = 1): string {
  const f = (v: number): number => Math.max(0, Math.min(255, Math.round(v + (255 - v) * k)));
  return `rgba(${f((color >> 16) & 0xff)},${f((color >> 8) & 0xff)},${f(color & 0xff)},${alpha})`;
}

/**
 * 把 0xRRGGBB 朝「同亮度灰」掺 k（0~1），返回新的 0xRRGGBB。
 * 色相不变、饱和度降低：雾气用它，避免纯色主题色在暗底上跳成塑料色。
 */
export function muteColor(color: number, k: number): number {
  const r = (color >> 16) & 0xff;
  const g = (color >> 8) & 0xff;
  const b = color & 0xff;
  const y = Math.round(r * 0.299 + g * 0.587 + b * 0.114);
  const f = (v: number): number => Math.round(v + (y - v) * k);
  return (f(r) << 16) | (f(g) << 8) | f(b);
}

/** 未加凿痕的碑形轮廓：上缘两个大斜角做碑额，底缘小斜角 */
export function steleBaseVerts(w: number, h: number): StelePts {
  const k = steleScale(w);
  const cutTop = 22 * k;
  const cutBot = 9 * k;
  return [
    [cutTop, 0], [w - cutTop, 0], [w, cutTop], [w, h - cutBot],
    [w - cutBot, h], [cutBot, h], [0, h - cutBot], [0, cutTop],
  ];
}

/** 轮廓：碑形 + ±1px 凿痕抖动 + 最多 3 处崩口 */
export function buildOutline(w: number, h: number, rnd: () => number, maxChips = 3): StelePts {
  const k = steleScale(w);
  const verts = steleBaseVerts(w, h);
  const pts: StelePts = [];
  let chips = 0;
  for (let i = 0; i < verts.length; i++) {
    const a = verts[i];
    const b = verts[(i + 1) % verts.length];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const n = Math.max(1, Math.round(len / 13));
    // 指向板心的法线（崩口向内凹）
    const mx = (a[0] + b[0]) / 2 - w / 2;
    const my = (a[1] + b[1]) / 2 - h / 2;
    const ml = Math.hypot(mx, my) || 1;
    const inX = -mx / ml;
    const inY = -my / ml;
    const chipAt = (chips < maxChips && len > 60 && rnd() < 0.55) ? 1 + Math.floor(rnd() * (n - 2)) : -1;
    for (let j = 0; j < n; j++) {
      const t = j / n;
      let px = a[0] + (b[0] - a[0]) * t;
      let py = a[1] + (b[1] - a[1]) * t;
      if (j > 0) {
        const jitter = (rnd() - 0.5) * 2.0 * k;
        px += inX * jitter;
        py += inY * jitter;
      }
      if (j === chipAt) {
        // 崩口：三点点向内凹 4~7px
        const d = (4 + rnd() * 3.5) * k;
        const e = (3.5 + rnd() * 2) * k;
        const ux = (b[0] - a[0]) / len;
        const uy = (b[1] - a[1]) / len;
        pts.push([px - ux * e, py - uy * e]);
        pts.push([px + inX * d, py + inY * d]);
        pts.push([px + ux * e, py + uy * e]);
        chips++;
      } else {
        pts.push([px, py]);
      }
    }
  }
  return pts;
}

/** 裂缝：两条主干 + 少量分叉；每段带线宽与亮度 */
export function buildCracks(w: number, h: number, rnd: () => number): SteleCrackSeg[] {
  const k = steleScale(w);
  const segs: SteleCrackSeg[] = [];
  const walk = (
    x: number, y: number, ang: number, n: number, w0: number, k0: number, depth: number,
  ): void => {
    let a = ang;
    for (let i = 0; i < n; i++) {
      const len = (13 + rnd() * 12) * k;
      const nx = x + Math.cos(a) * len;
      const ny = y + Math.sin(a) * len;
      const mid = 1 - Math.abs((i + 0.5) / n - 0.5) * 2;
      segs.push({
        x1: x, y1: y, x2: nx, y2: ny,
        w: w0 * (1 - (i / n) * 0.5),
        k: k0 * (0.35 + 0.65 * mid),
        ph: rnd() * TAU,
      });
      if (depth < 2 && rnd() < 0.34) {
        const side = rnd() < 0.5 ? -1 : 1;
        walk(nx, ny, a + side * (0.6 + rnd() * 0.4), 2 + Math.floor(rnd() * 2), w0 * 0.6, k0 * 0.6, depth + 1);
      }
      x = nx;
      y = ny;
      a += (rnd() - 0.5) * 0.9;
    }
  };
  walk(w * 0.80, h * 0.09, Math.PI * 0.72, 6, Math.max(1.2, 1.7 * k), 1.0, 0);   // 右上 → 中部偏左
  walk(w * 0.16, h * 0.74, -Math.PI * 0.22, 5, Math.max(1.1, 1.5 * k), 0.85, 0); // 左下 → 中部偏上
  return segs;
}

/**
 * 雾气：沿四边撒点的柔光团，一半向外拉成雾羽、一半贴边拉成雾缕。
 *
 * 三条硬约束：
 *   1. **不描边**：贴边描边 + 模糊会变成一圈发亮的描边（第一版就是这么被否掉的）。
 *   2. **不出雾区**：每团的「中心离边距离 + 沿法线半径」必须 ≤ 雾区，否则会被画布边界切出一条硬边。
 *   3. **够淡**：单团峰值只有 2~7%，靠几十团 `lighter` 叠加成云；单团太实就成了一坨棉花。
 */
export function buildMistBlobs(
  w: number, h: number, rnd: () => number, pad = STELE_TUNING.mistPad,
): SteleMistBlob[] {
  const k = steleScale(w);
  const corner = 16 * k;
  const blobs: SteleMistBlob[] = [];

  // 四条边：起点 / 终点 / 外法线 / 长度（两端各让开一个角，角上单独补）
  const edges = [
    { x1: corner, y1: 0, x2: w - corner, y2: 0, nx: 0, ny: -1, len: w - corner * 2 },
    { x1: w, y1: corner, x2: w, y2: h - corner, nx: 1, ny: 0, len: h - corner * 2 },
    { x1: w - corner, y1: h, x2: corner, y2: h, nx: 0, ny: 1, len: w - corner * 2 },
    { x1: 0, y1: h - corner, x2: 0, y2: corner, nx: -1, ny: 0, len: h - corner * 2 },
  ];

  const push = (x: number, y: number, nx: number, ny: number): void => {
    const d = (2 + rnd() * 17) * k;                                    // 中心离边距离：有近有远才成团
    const rOut = Math.min(pad - d - 2, (16 + rnd() * 22) * k);          // 沿法线半径：不许超出雾区
    if (rOut < 5) return;
    const rTan = rOut * (1.1 + rnd() * 1.0);
    const plume = rnd() < 0.55;                                         // 雾羽（向外）还是雾缕（贴边）
    const normalAng = Math.atan2(ny, nx);
    blobs.push({
      x: x + nx * d,
      y: y + ny * d,
      rot: plume ? normalAng + (rnd() - 0.5) * 0.6 : normalAng + Math.PI / 2 + (rnd() - 0.5) * 0.6,
      rMajor: plume ? rOut : rTan,
      rMinor: plume ? rTan : rOut,
      // 越远越淡：贴边最浓，向外散开时自然衰减
      a: (0.06 + rnd() * 0.09) * (1 - 0.55 * (d / pad)),
      ph: rnd() * TAU,
      sp: 0.75 + rnd() * 0.5,
    });
  };

  for (const e of edges) {
    const n = Math.max(3, Math.round(e.len / (25 * k)));
    for (let i = 0; i < n; i++) {
      const t = (i + 0.15 + rnd() * 0.7) / n;
      const along = (rnd() - 0.5) * 12 * k;
      // 沿边方向抖动：横边抖 x，竖边抖 y
      const px = e.x1 + (e.x2 - e.x1) * t + (e.ny !== 0 ? along : 0);
      const py = e.y1 + (e.y2 - e.y1) * t + (e.nx !== 0 ? along : 0);
      push(px, py, e.nx, e.ny);
    }
  }
  // 四角各补一团（角上最容易露空）
  const diag = Math.SQRT1_2;
  push(0, 0, -diag, -diag);
  push(w, 0, diag, -diag);
  push(0, h, -diag, diag);
  push(w, h, diag, diag);
  return blobs;
}

/**
 * 面板的裂缝：四个角各一条短裂缝，朝板心偏一点，最多伸进 `crackReach`。
 *
 * 与卡片的两条贯穿主干不同 —— 面板中部全是正文，裂缝从中间穿过会把字切碎；
 * 缩在四角既保住「石碑」的读法，又不干扰阅读。
 */
export function buildPanelCracks(w: number, h: number, rnd: () => number): SteleCrackSeg[] {
  const segs: SteleCrackSeg[] = [];
  const reach = Math.min(w, h) * STELE_PANEL_TUNING.crackReach;
  const walk = (
    x: number, y: number, ang: number, n: number, w0: number, k0: number, depth: number,
  ): void => {
    let a = ang;
    for (let i = 0; i < n; i++) {
      const len = (reach / n) * (0.7 + rnd() * 0.5);
      const nx = x + Math.cos(a) * len;
      const ny = y + Math.sin(a) * len;
      // 越往里越暗：裂缝在角上最明显，伸进正文区前就散掉
      const fade = 1 - i / n;
      segs.push({
        x1: x, y1: y, x2: nx, y2: ny,
        w: w0 * (0.55 + 0.45 * fade),
        k: k0 * (0.3 + 0.7 * fade),
        ph: rnd() * TAU,
      });
      if (depth < 1 && i === 1 && rnd() < 0.7) {
        const side = rnd() < 0.5 ? -1 : 1;
        walk(nx, ny, a + side * (0.7 + rnd() * 0.4), 2, w0 * 0.6, k0 * 0.55, depth + 1);
      }
      x = nx;
      y = ny;
      a += (rnd() - 0.5) * 0.8;
    }
  };
  // 四条都贴着左右边缘走（几乎竖直），只占侧边留白：斜着往板心扎会切到正文，
  // 贴着边走则只在留白里留一道细痕。
  walk(w * 0.020, h * 0.11, Math.PI * 0.46, 5, 1.6, 1.0, 0);    // 左上 → 沿左边向下
  walk(w * 0.980, h * 0.13, Math.PI * 0.54, 5, 1.5, 0.9, 0);    // 右上 → 沿右边向下
  walk(w * 0.018, h * 0.92, -Math.PI * 0.46, 4, 1.4, 0.85, 0);  // 左下 → 沿左边向上
  walk(w * 0.982, h * 0.90, -Math.PI * 0.54, 4, 1.4, 0.8, 0);   // 右下 → 沿右边向上
  return segs;
}

/** 面板的三层几何（同 seed 可复现） */
export function buildPanelLayers(
  w: number, h: number, variant = 0, mistPad = STELE_PANEL_TUNING.mistPad,
): SteleLayers {
  const rnd = mulberry32(20261218 + variant * 7919);
  return {
    outline: buildOutline(w, h, rnd, STELE_PANEL_TUNING.chips),
    cracks: buildPanelCracks(w, h, rnd),
    blobs: buildMistBlobs(w, h, rnd, mistPad),
  };
}

/** 按 `STELE_PANEL_TUNING` 组出面板的绘制参数 */
export function stelePanelOpt(color: number, s: number): SteleDrawOpt {
  return {
    s,
    color,
    noise: STELE_PANEL_TUNING.stoneNoise,
    glow: STELE_PANEL_TUNING.crackGlow,
    mist: STELE_PANEL_TUNING.mist,
    darken: STELE_PANEL_TUNING.stoneDarken,
    tierRule: false,
    groove: STELE_PANEL_TUNING.groove,
  };
}

/** 一次性生成三层共用的几何（同 seed 可复现） */
export function buildSteleLayers(
  w: number, h: number, variant: number, mistPad = STELE_TUNING.mistPad,
): SteleLayers {
  const rnd = mulberry32(20261217 + variant * 7919);
  return {
    outline: buildOutline(w, h, rnd),
    cracks: buildCracks(w, h, rnd),
    blobs: buildMistBlobs(w, h, rnd, mistPad),
  };
}

export function traceStelePath(
  ctx: CanvasRenderingContext2D, pts: StelePts, ox = 0, oy = 0,
): void {
  ctx.beginPath();
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    if (i === 0) ctx.moveTo(p[0] + ox, p[1] + oy);
    else ctx.lineTo(p[0] + ox, p[1] + oy);
  }
  ctx.closePath();
}

// ---------- 颗粒图案（每档超采样烘一次，避免逐帧逐像素） ----------
const noiseCache = new Map<number, CanvasPattern | null>();

function noisePattern(ctx: CanvasRenderingContext2D, s: number): CanvasPattern | null {
  if (noiseCache.has(s)) return noiseCache.get(s) ?? null;
  const n = Math.round(96 * s);
  const c = document.createElement('canvas');
  c.width = n;
  c.height = n;
  const g = c.getContext('2d');
  if (!g) return null;
  const img = g.createImageData(n, n);
  const r = mulberry32(20261217);
  for (let i = 0; i < n * n; i++) {
    const dark = r() < 0.5;
    img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = dark ? 0 : 255;
    img.data[i * 4 + 3] = Math.round((dark ? 0.09 : 0.06) * 255 * (0.4 + r() * 0.6));
  }
  g.putImageData(img, 0, 0);
  const pat = ctx.createPattern(c, 'repeat');
  noiseCache.set(s, pat);
  return pat;
}

/**
 * 石板层：投影 + 碑体 + 石纹 + 体积 + 裂缝暗槽。
 *
 * 暗槽画在这一层而不是裂缝光层：裂缝光是整层统一呼吸的，
 * 暗槽跟着一起变淡会让缝看起来「时隐时现」，而石头本身不该呼吸。
 */
export function drawStoneLayer(
  ctx: CanvasRenderingContext2D, w: number, h: number,
  layers: SteleLayers, opt: SteleDrawOpt,
): void {
  const { outline, cracks } = layers;
  const rnd = mulberry32(4242);

  // 投影（shadowBlur 不受 transform 影响，必须自己乘超采样倍率）
  ctx.save();
  // 投影压得很淡：它落在雾最浓的那一圈上，太实会把雾气吃掉
  ctx.shadowColor = 'rgba(0,0,0,0.30)';
  ctx.shadowBlur = 14 * opt.s;
  ctx.shadowOffsetY = 5 * opt.s;
  traceStelePath(ctx, outline);
  ctx.fillStyle = '#20262a';
  ctx.fill();
  ctx.restore();

  ctx.save();
  traceStelePath(ctx, outline);
  ctx.clip();

  // 底色：上亮下暗（石碑受顶光）
  const base = ctx.createLinearGradient(0, 0, 0, h);
  base.addColorStop(0, '#5a626a');
  base.addColorStop(0.18, '#474e55');
  base.addColorStop(0.5, '#33393e');
  base.addColorStop(1, '#1e2225');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, w, h);

  // 低频明暗斑（风化）
  for (let i = 0; i < 6; i++) {
    const x = rnd() * w;
    const y = rnd() * h;
    const r = 40 + rnd() * 70;
    const lightBlot = rnd() < 0.5;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    const a = (0.05 + rnd() * 0.06) * opt.noise;
    g.addColorStop(0, lightBlot ? `rgba(255,255,255,${a})` : `rgba(0,0,0,${a * 1.5})`);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  }

  // 沉积层理：几道很淡的横向带
  for (let i = 0; i < 4; i++) {
    const y = h * (0.15 + rnd() * 0.7);
    ctx.fillStyle = `rgba(0,0,0,${0.06 * opt.noise})`;
    ctx.fillRect(0, y, w, 1 + rnd() * 3);
    ctx.fillStyle = `rgba(255,255,255,${0.035 * opt.noise})`;
    ctx.fillRect(0, y + 2, w, 1);
  }

  // 凿痕：细短斜线
  ctx.lineCap = 'round';
  for (let i = 0; i < 46; i++) {
    const x = rnd() * w;
    const y = rnd() * h;
    const len = 4 + rnd() * 9;
    const a = -0.5 + rnd() * 0.5;
    ctx.strokeStyle = rnd() < 0.6
      ? `rgba(0,0,0,${(0.09 + rnd() * 0.10) * opt.noise})`
      : `rgba(255,255,255,${(0.05 + rnd() * 0.06) * opt.noise})`;
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len);
    ctx.stroke();
  }

  // 稀疏坑点 / 晶点：石头表面的凹坑与反光晶体，比均匀噪点更像石头
  for (let i = 0; i < 140; i++) {
    const x = rnd() * w;
    const y = rnd() * h;
    const r = 0.5 + rnd() * 1.1;
    ctx.fillStyle = rnd() < 0.65
      ? `rgba(0,0,0,${(0.16 + rnd() * 0.20) * opt.noise})`
      : `rgba(255,255,255,${(0.09 + rnd() * 0.12) * opt.noise})`;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.fill();
  }

  // 颗粒
  ctx.globalAlpha = Math.min(1, opt.noise);
  ctx.fillStyle = noisePattern(ctx, opt.s) ?? 'rgba(0,0,0,0)';
  ctx.fillRect(0, 0, w, h);
  ctx.globalAlpha = 1;

  // 体积：左上内缘受光、右下内缘压暗（轮廓平移后描边，落在板外的部分被 clip 掉）
  ctx.lineWidth = 2;
  traceStelePath(ctx, outline, -1.2, -1.2);
  ctx.strokeStyle = 'rgba(255,255,255,0.11)';
  ctx.stroke();
  traceStelePath(ctx, outline, 1.3, 1.3);
  ctx.strokeStyle = 'rgba(0,0,0,0.42)';
  ctx.stroke();

  // 整体压暗（可调）：一整块半透明黑盖在石纹之上
  if (opt.darken > 0) {
    ctx.fillStyle = `rgba(0,0,0,${opt.darken})`;
    ctx.fillRect(0, 0, w, h);
  }

  // 裂缝暗槽（只比亮芯宽一点，否则会把光压掉）
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const groove = opt.groove ?? 0.58;
  for (const s of cracks) {
    ctx.strokeStyle = `rgba(0,0,0,${groove})`;
    ctx.lineWidth = s.w + 0.8;
    ctx.beginPath();
    ctx.moveTo(s.x1, s.y1);
    ctx.lineTo(s.x2, s.y2);
    ctx.stroke();
  }

  // 顶部品阶刻线（默认关）
  if (opt.tierRule) {
    const k = steleScale(w);
    ctx.fillStyle = cssColor(opt.color, 0.55);
    ctx.fillRect(22 * k, 1.5, w - 44 * k, 1.5);
  }

  ctx.restore();
}

/**
 * 裂缝光层：宽晕 + 亮芯 + 节点光斑，裁在碑形轮廓内。
 *
 * 烘焙按满亮度画，呼吸交给运行时 alpha（`STELE_TUNING.breathSeconds`）。
 */
export function drawCrackGlowLayer(
  ctx: CanvasRenderingContext2D, _w: number, _h: number,
  layers: SteleLayers, opt: SteleDrawOpt,
): void {
  if (opt.glow <= 0) return;
  const { outline, cracks } = layers;
  ctx.save();
  traceStelePath(ctx, outline);
  ctx.clip();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // 宽而淡的一层溢光：光从缝里漫出来
  for (const s of cracks) {
    const a = Math.min(1, s.k * opt.glow);
    ctx.shadowColor = cssColor(opt.color, 0.9);
    ctx.shadowBlur = 12 * opt.s;
    ctx.strokeStyle = cssColor(opt.color, 0.46 * a);
    ctx.lineWidth = Math.max(1.6, s.w * 1.7);
    ctx.beginPath();
    ctx.moveTo(s.x1, s.y1);
    ctx.lineTo(s.x2, s.y2);
    ctx.stroke();
  }
  // 亮芯
  for (const s of cracks) {
    const a = Math.min(1, (0.25 + s.k * 0.85) * opt.glow);
    ctx.shadowColor = cssColor(opt.color, 0.85);
    ctx.shadowBlur = 6 * opt.s;
    ctx.strokeStyle = lighten(opt.color, 0.58);
    ctx.globalAlpha = a;
    ctx.lineWidth = Math.max(1.2, s.w * 0.75);
    ctx.beginPath();
    ctx.moveTo(s.x1, s.y1);
    ctx.lineTo(s.x2, s.y2);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
  // 节点光斑：只在最亮的两三段端点
  ctx.shadowBlur = 0;
  for (const s of cracks) {
    if (s.k < 0.72) continue;
    const r = 11 + s.k * 9;
    const g = ctx.createRadialGradient(s.x2, s.y2, 0, s.x2, s.y2, r);
    g.addColorStop(0, lighten(opt.color, 0.66, Math.min(1, 0.86 * opt.glow)));
    g.addColorStop(0.4, cssColor(opt.color, Math.min(1, 0.34 * opt.glow)));
    g.addColorStop(1, cssColor(opt.color, 0));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(s.x2, s.y2, r, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
}

/**
 * 雾气层：几十团极淡的柔光 `lighter` 叠加成云，画在石板之下（不会压到卡内文字）。
 *
 * **不描边**：沿轮廓描一圈再模糊，会得到一圈发亮的描边 —— 那不是雾，是灯管。
 */
export function drawMistLayer(
  ctx: CanvasRenderingContext2D, _w: number, _h: number,
  layers: SteleLayers, opt: SteleDrawOpt,
): void {
  if (opt.mist <= 0) return;
  const { blobs } = layers;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (const b of blobs) {
    const a = Math.min(1, b.a * opt.mist);
    ctx.save();
    ctx.translate(b.x, b.y);
    ctx.rotate(b.rot);
    ctx.scale(b.rMajor, b.rMinor);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    g.addColorStop(0, cssColor(opt.color, a));
    g.addColorStop(0.4, cssColor(opt.color, a * 0.62));
    g.addColorStop(0.75, cssColor(opt.color, a * 0.24));
    g.addColorStop(1, cssColor(opt.color, 0));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, 1, 0, TAU);
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();
}

/** 按 `STELE_TUNING` 组出绘制参数（调用方不必逐项抄） */
export function steleDrawOpt(color: number, s: number): SteleDrawOpt {
  return {
    s,
    color,
    noise: STELE_TUNING.stoneNoise,
    glow: STELE_TUNING.crackGlow,
    mist: STELE_TUNING.mist,
    darken: STELE_TUNING.stoneDarken,
    tierRule: STELE_TUNING.tierRule,
  };
}
