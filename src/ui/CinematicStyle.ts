/**
 * 电影风格视觉语言（《电影风格主菜单》那一套）。
 *
 * 为什么单独抽一层：图鉴要跟主菜单「同一个世界」，靠的不是各自调色，
 * 而是同一套**材质**：
 *   · 近黑的墨底（#05080a ~ #11171a），不做蓝色玻璃拟态；
 *   · 象牙白正文 + 两种金（#c9a86a 暗金 / #f0d49a 亮金），没有纯白纯黄；
 *   · 楷体做标题、Georgia 做英文小字，中文正文仍是黑体（可读性优先）；
 *   · 切角板块（左上/右下各切一刀）+ 1 道极细的金线，代替圆角卡片；
 *   · 背景是烘焙出来的雷暴山脉（冷光、蚀月、云带、山脊、胶片颗粒 + 暗角）。
 *
 * 主菜单里的同名实现是历史代码，暂时没动它（那块屏幕是全游戏第一印象，
 * 不为统一代码去冒回归风险）；新场景从这里取。两边若要合并，以本文件为准。
 */
import Phaser from 'phaser';
import { bakeCanvasTexture } from '../utils/artCache';
import { FONT_SANS, FONT_SERIF } from './LacquerStyle';

export const CINE_FONT = FONT_SANS;
/** 标题 / 名号统一为宋体栈（与 HUD 名牌、坊市、弹窗同一谱系） */
export const CINE_DISPLAY_FONT = FONT_SERIF;
export const CINE_EN_FONT = 'Georgia, serif';

export const CINE_IVORY = '#e8e0cf';
export const CINE_MUTED = '#9b9b94';
export const CINE_MUTED_HEX = 0x9b9b94;
/** 英文注脚用的最暗一档灰 */
export const CINE_FAINT = '#686d68';
export const CINE_DIM = '#7d7a72';
export const CINE_GOLD = '#c9a86a';
export const CINE_BRIGHT_GOLD = '#f0d49a';

/** 板块底色（不透明值由调用方给） */
export const CINE_INK = 0x0b0f10;
export const CINE_INK_DEEP = 0x05080a;
export const CINE_GOLD_HEX = 0xc9a86a;
export const CINE_BRIGHT_GOLD_HEX = 0xf0d49a;

const TAU = Math.PI * 2;

export function cineRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

/**
 * 切角板块：左上与右下各切一刀的六边形，代替圆角。
 *
 * 只画填充与描边，不建容器 —— 调用方仍按原坐标排版，
 * 这样把旧卡片换成电影风时，布局代码一行都不用动。
 */
export function paintChamfer(
  g: Phaser.GameObjects.Graphics,
  x: number, y: number, w: number, h: number,
  opts: {
    cut?: number;
    fill?: number;
    fillAlpha?: number;
    stroke?: number;
    strokeAlpha?: number;
    lineWidth?: number;
    shadow?: boolean;
  } = {},
): void {
  const cut = Math.min(opts.cut ?? 8, Math.min(w, h) / 3);
  const draw = (ox: number, oy: number): void => {
    g.beginPath();
    g.moveTo(x + ox + cut, y + oy);
    g.lineTo(x + ox + w, y + oy);
    g.lineTo(x + ox + w, y + oy + h - cut);
    g.lineTo(x + ox + w - cut, y + oy + h);
    g.lineTo(x + ox, y + oy + h);
    g.lineTo(x + ox, y + oy + cut);
    g.closePath();
  };
  if (opts.shadow !== false) {
    g.fillStyle(0x000000, 0.42);
    draw(1, 3);
    g.fillPath();
  }
  const fill = opts.fill ?? CINE_INK;
  g.fillStyle(fill, opts.fillAlpha ?? 0.88);
  draw(0, 0);
  g.fillPath();
  if (opts.stroke !== undefined || opts.strokeAlpha !== undefined) {
    g.lineStyle(opts.lineWidth ?? 1, opts.stroke ?? CINE_GOLD_HEX, opts.strokeAlpha ?? 0.28);
    draw(0, 0);
    g.strokePath();
  }
}

/** 远处山脊：一条折线，峰谷混着正弦与噪声，避免机械重复 */
function paintMountainLayer(
  ctx: CanvasRenderingContext2D,
  w: number, h: number,
  baseY: number, amplitude: number, segments: number,
  random: () => number, color: string,
): void {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(0, h);
  for (let i = 0; i <= segments; i++) {
    const x = (i / segments) * w;
    const peak = Math.sin(i * 1.73) * amplitude * 0.24 + random() * amplitude;
    ctx.lineTo(x, baseY - peak);
  }
  ctx.lineTo(w, h);
  ctx.closePath();
  ctx.fill();
}

/** 孤峰上的小殿宇：三级檐 + 台基，只作为远处的尺度参照 */
function paintPagoda(ctx: CanvasRenderingContext2D, x: number, y: number, size: number): void {
  ctx.fillStyle = '#050a0b';
  ctx.fillRect(x - size * 0.10, y - size * 0.9, size * 0.20, size * 0.9);
  for (let level = 0; level < 3; level++) {
    const ly = -level * size * 0.48;
    const lw = size * (1.35 - level * 0.25);
    ctx.beginPath();
    ctx.moveTo(x - lw, y + ly);
    ctx.quadraticCurveTo(x, y + ly - size * 0.26, x + lw, y + ly);
    ctx.quadraticCurveTo(x, y + ly - size * 0.06, x - lw, y + ly);
    ctx.fill();
  }
  ctx.fillRect(x - size * 0.55, y, size * 1.1, size * 0.1);
}

/**
 * 烘焙一张电影风背景（雷暴山脉）。
 *
 * @param dim 额外整体压暗（0~1）。图鉴要在上面铺满文字面板，用 0.5 左右；
 *   主菜单那种"美术就是主角"的场景给 0。
 * @returns 纹理 key（可直接 `scene.add.image(..., key)`）
 */
export function bakeCinematicBackdrop(
  scene: Phaser.Scene,
  keyPrefix: string,
  W: number,
  H: number,
  opts: { dim?: number; temple?: boolean; seed?: number; moon?: number } = {},
): string {
  const scale = Math.min(1.2, 1400 / W, 900 / H);
  const bw = Math.max(2, Math.round(W * scale));
  const bh = Math.max(2, Math.round(H * scale));
  const key = `${keyPrefix}/storm-${bw}x${bh}-${Math.round((opts.dim ?? 0) * 100)}-m${Math.round((opts.moon ?? 1) * 100)}`;
  return bakeCanvasTexture(scene, key, bw, bh, (ctx, w, h) => {
    const random = cineRng((opts.seed ?? 7419) + bw * 3 + bh);
    const portrait = h > w * 1.12;

    const sky = ctx.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, '#03070c');
    sky.addColorStop(0.46, '#111a20');
    sky.addColorStop(1, '#171914');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);

    // 雷云背后的冷色光域。
    const stormX = w * (portrait ? 0.72 : 0.74);
    const stormY = h * 0.22;
    const stormR = Math.min(w, h) * 0.56;
    const coldGlow = ctx.createRadialGradient(stormX, stormY, 0, stormX, stormY, stormR);
    coldGlow.addColorStop(0, 'rgba(153,183,190,0.26)');
    coldGlow.addColorStop(0.35, 'rgba(83,111,122,0.12)');
    coldGlow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = coldGlow;
    ctx.fillRect(0, 0, w, h);

    // 蚀月：亮外圈 + 暗核 + 横云。
    // 图鉴这种「面板铺满屏幕」的界面用 lowMoon 压掉它 —— 一轮大月亮从正文背后
    // 透出来会被读成一块脏斑；留一点点轮廓就够了。
    const moonAlpha = opts.moon ?? 1;
    const moonR = Math.min(w, h) * (portrait ? 0.17 : 0.19);
    if (moonAlpha > 0) {
      ctx.save();
      ctx.globalAlpha = moonAlpha;
      const halo = ctx.createRadialGradient(stormX, stormY, moonR * 0.4, stormX, stormY, moonR * 1.8);
      halo.addColorStop(0, 'rgba(226,218,184,0.25)');
      halo.addColorStop(0.55, 'rgba(185,179,149,0.10)');
      halo.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = halo;
      ctx.fillRect(stormX - moonR * 2, stormY - moonR * 2, moonR * 4, moonR * 4);
      const moon = ctx.createRadialGradient(
        stormX - moonR * 0.25, stormY - moonR * 0.28, moonR * 0.08,
        stormX, stormY, moonR,
      );
      moon.addColorStop(0, '#e4dfca');
      moon.addColorStop(0.68, '#a9aa9c');
      moon.addColorStop(1, '#5f6c6c');
      ctx.fillStyle = moon;
      ctx.beginPath();
      ctx.arc(stormX, stormY, moonR, 0, TAU);
      ctx.fill();
      ctx.fillStyle = 'rgba(5,11,15,0.70)';
      ctx.beginPath();
      ctx.arc(stormX + moonR * 0.32, stormY - moonR * 0.12, moonR * 0.91, 0, TAU);
      ctx.fill();

      for (let i = 0; i < 9; i++) {
        const y = stormY - moonR * 0.8 + i * moonR * 0.22;
        const cloud = ctx.createLinearGradient(stormX - moonR * 1.6, y, stormX + moonR * 1.6, y);
        cloud.addColorStop(0, 'rgba(5,10,14,0)');
        cloud.addColorStop(0.45, `rgba(6,12,16,${0.10 + random() * 0.16})`);
        cloud.addColorStop(1, 'rgba(5,10,14,0)');
        ctx.fillStyle = cloud;
        ctx.fillRect(stormX - moonR * 1.7, y, moonR * 3.4, moonR * (0.10 + random() * 0.08));
      }
      ctx.restore();
    }

    // 云缝里的天光。
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    for (let i = 0; i < 4; i++) {
      const x = stormX + (i - 1.5) * moonR * 0.42;
      const ray = ctx.createLinearGradient(x, stormY, x - w * 0.12, h * 0.82);
      ray.addColorStop(0, 'rgba(184,194,178,0.08)');
      ray.addColorStop(1, 'rgba(184,194,178,0)');
      ctx.fillStyle = ray;
      ctx.beginPath();
      ctx.moveTo(x - moonR * 0.10, stormY + moonR * 0.2);
      ctx.lineTo(x + moonR * 0.10, stormY + moonR * 0.2);
      ctx.lineTo(x - w * 0.02, h * 0.82);
      ctx.lineTo(x - w * 0.22, h * 0.82);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    paintMountainLayer(ctx, w, h, h * 0.54, h * 0.15, 15, random, '#1b292d');
    paintMountainLayer(ctx, w, h, h * 0.63, h * 0.19, 13, random, '#142023');
    paintMountainLayer(ctx, w, h, h * 0.74, h * 0.20, 11, random, '#0d1719');
    if (opts.temple !== false) {
      paintPagoda(ctx, w * (portrait ? 0.26 : 0.58), h * 0.60, Math.min(w, h) * 0.05);
    }
    paintMountainLayer(ctx, w, h, h * 0.94, h * 0.15, 9, random, '#060b0c');

    const dim = opts.dim ?? 0;
    if (dim > 0) {
      ctx.fillStyle = `rgba(3,5,6,${Math.min(0.92, dim)})`;
      ctx.fillRect(0, 0, w, h);
    }

    const vignette = ctx.createRadialGradient(
      w * 0.54, h * 0.46, Math.min(w, h) * 0.2,
      w * 0.54, h * 0.46, Math.max(w, h) * 0.72,
    );
    vignette.addColorStop(0, 'rgba(0,0,0,0)');
    vignette.addColorStop(0.72, 'rgba(0,0,0,0.18)');
    vignette.addColorStop(1, 'rgba(0,0,0,0.76)');
    ctx.fillStyle = vignette;
    ctx.fillRect(0, 0, w, h);

    // 静态胶片颗粒：平滑渐变会有塑料感，这一层把它压回"胶片"。
    ctx.fillStyle = 'rgba(225,220,198,0.05)';
    const grains = Math.min(4200, Math.floor(w * h / 420));
    for (let i = 0; i < grains; i++) {
      const s = random() > 0.94 ? 1.3 : 0.6;
      ctx.fillRect(random() * w, random() * h, s, s);
    }
  });
}
