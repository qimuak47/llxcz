/**
 * 玄墨金漆 · 统一视觉语言（v1.2.39 美化分支）。
 *
 * HUD 名牌 / 坊市货牌 / 碑铭弹窗 / 卡片 / 行动令牌全部共用这一份：
 *   - 字体：标题宋体（FONT_SERIF），正文无衬线（FONT_SANS）；
 *   - 漆板：切角（左上 / 右下）+ 金边渐变 + 顶部斜高光 + 内沿金细线；
 *   - 色值：墨底（PLATE_INK）/ 朱漆（PLATE_RED）/ 赤金高亮（PLATE_RED_ACTIVE）。
 *
 * 所有静态几何都按 RENDER_SCALE 超采样烘焙成纹理，使用时必须 setDisplaySize
 * 缩回逻辑尺寸（DPR≥2 时就不会糊、也不会错位）。
 */
import Phaser from 'phaser';
import { bakeCanvasTexture } from '../utils/artCache';
import { RENDER_SCALE } from '../utils/render';

import { EMBEDDED_SERIF_STACK } from './EmbeddedFont';

/** 标题 / 名号宋体栈：首选内嵌思源宋体 Bold 子集（各平台一致），缺字再回退系统宋体 */
export const FONT_SERIF = EMBEDDED_SERIF_STACK;
/** 正文无衬线栈 */
export const FONT_SANS = '"PingFang SC", "Noto Sans CJK SC", "Microsoft YaHei", sans-serif';

/** 纹理外扩：投影 / 柔光需要的留白 */
export const PLATE_PAD = 10;

/** 切角尺寸（弹窗 / 卡片默认档） */
export const PLATE_CUT = 12;

export interface PlateStyle {
  /** 金边渐变：亮 → 暗 → 亮 → 暗 */
  border: [string, string, string, string];
  /** 板面纵向渐变：上 / 中 / 下 */
  fill: [string, string, string];
  /** 顶部斜向高光强度（0~1） */
  sheen?: number;
}

/** 墨漆（默认面板 / 卡片 / 图标令牌） */
export const PLATE_INK: PlateStyle = {
  border: ['#f2dca8', '#a98648', '#e2c384', '#7d6435'],
  fill: ['#2f3638', '#1d2325', '#121618'],
  sheen: 0.075,
};

/** 墨漆 · 悬停 / 选中态（边框与板面提亮一档） */
export const PLATE_INK_HOVER: PlateStyle = {
  border: ['#ffeec2', '#d0aa63', '#f5d998', '#9b7b42'],
  fill: ['#3b4446', '#242c2e', '#161c1e'],
  sheen: 0.11,
};

/** 朱漆（爆发按钮 / 警示） */
export const PLATE_RED: PlateStyle = {
  border: ['#ffd9a8', '#b4442a', '#ffb27a', '#7e2a17'],
  fill: ['#4d1711', '#330e0a', '#200705'],
  sheen: 0.09,
};

/** 朱漆 · 爆发激活态（更亮的赤金边 + 更亮的漆面） */
export const PLATE_RED_ACTIVE: PlateStyle = {
  border: ['#fff1c9', '#e8a94f', '#ffd689', '#b1792a'],
  fill: ['#6b2116', '#47120b', '#2b0805'],
  sheen: 0.14,
};

/** 切角矩形路径：左上、右下各切一刀（与主菜单按钮同款） */
export function chamferPath(
  ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, cut: number,
): void {
  ctx.beginPath();
  ctx.moveTo(x + cut, y);
  ctx.lineTo(x + w, y);
  ctx.lineTo(x + w, y + h - cut);
  ctx.lineTo(x + w - cut, y + h);
  ctx.lineTo(x, y + h);
  ctx.lineTo(x, y + cut);
  ctx.closePath();
}

/** 烘焙一块切角漆板（带投影 / 金边 / 渐变板面 / 顶部斜高光 / 内金线） */
export function bakePlate(
  scene: Phaser.Scene, key: string, w: number, h: number, cut: number, style: PlateStyle,
): string {
  const ss = RENDER_SCALE >= 2 ? 2 : 1;
  const pad = PLATE_PAD;
  return bakeCanvasTexture(
    scene, `${key}/${ss}`,
    Math.round((w + pad * 2) * ss), Math.round((h + pad * 2) * ss),
    (ctx) => {
      ctx.scale(ss, ss);
      ctx.translate(pad, pad);

      // 外框（金边）+ 投影
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,0.55)';
      ctx.shadowBlur = 7;
      ctx.shadowOffsetY = 3;
      const gb = ctx.createLinearGradient(0, 0, w, h);
      gb.addColorStop(0, style.border[0]);
      gb.addColorStop(0.36, style.border[1]);
      gb.addColorStop(0.68, style.border[2]);
      gb.addColorStop(1, style.border[3]);
      chamferPath(ctx, 0.75, 0.75, w - 1.5, h - 1.5, cut);
      ctx.fillStyle = gb;
      ctx.fill();
      ctx.restore();

      // 板面
      const inset = 1.6;
      ctx.save();
      chamferPath(ctx, inset, inset, w - inset * 2, h - inset * 2, Math.max(2, cut - 1.1));
      const gf = ctx.createLinearGradient(0, 0, 0, h);
      gf.addColorStop(0, style.fill[0]);
      gf.addColorStop(0.52, style.fill[1]);
      gf.addColorStop(1, style.fill[2]);
      ctx.fillStyle = gf;
      ctx.fill();
      ctx.clip();

      // 顶部斜高光（左上最亮，向右下淡出）
      const sheen = style.sheen ?? 0.07;
      const gs = ctx.createLinearGradient(0, 0, w * 0.7, h * 0.9);
      gs.addColorStop(0, `rgba(255,255,255,${sheen})`);
      gs.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = gs;
      ctx.fillRect(0, 0, w, h);
      ctx.restore();

      // 内沿金细线
      ctx.save();
      chamferPath(ctx, 3.2, 3.2, w - 6.4, h - 6.4, Math.max(2, cut - 2.1));
      ctx.strokeStyle = 'rgba(240,212,154,0.13)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.restore();
    },
  );
}

/** 取（或烘焙）一块漆板纹理 key */
export function lacquerPlateKey(
  scene: Phaser.Scene, prefix: string, w: number, h: number, cut: number, style: PlateStyle,
): string {
  // 色板档位写进缓存 key：墨漆 / 墨漆悬停 / 朱漆 / 赤金激活 必须各烘一张，
  // 否则仅凭尺寸同 key 会命中旧纹理（hover 永远不亮）。
  const tag = style === PLATE_INK ? 'ink'
    : style === PLATE_INK_HOVER ? 'ink-h'
    : style === PLATE_RED ? 'red'
    : style === PLATE_RED_ACTIVE ? 'red-a'
    : 'custom';
  return bakePlate(scene, `lacquer/${prefix}/${w}x${h}/${cut}/${tag}`, Math.round(w), Math.round(h), cut, style);
}

/**
 * 生成一张居中的漆板图（纹理已含投影/柔光留白）。
 * 传入逻辑尺寸 w/h，返回对象已 setDisplaySize 回逻辑尺寸 + 2×PLATE_PAD。
 */
export function createLacquerPlate(
  scene: Phaser.Scene, prefix: string, w: number, h: number, cut: number, style: PlateStyle,
): Phaser.GameObjects.Image {
  const key = lacquerPlateKey(scene, prefix, w, h, cut, style);
  return scene.add.image(0, 0, key).setDisplaySize(w + PLATE_PAD * 2, h + PLATE_PAD * 2);
}

/** 在 Graphics 上画一个以 (cx,cy) 为中心的切角多边形路径（仅 beginPath/closePath，由调用方 fill/stroke） */
export function traceChamfer(
  g: Phaser.GameObjects.Graphics, w: number, h: number, cut: number, cx = 0, cy = 0,
): void {
  const hw = w / 2;
  const hh = h / 2;
  g.beginPath();
  g.moveTo(cx - hw + cut, cy - hh);
  g.lineTo(cx + hw, cy - hh);
  g.lineTo(cx + hw, cy + hh - cut);
  g.lineTo(cx + hw - cut, cy + hh);
  g.lineTo(cx - hw, cy + hh);
  g.lineTo(cx - hw, cy - hh + cut);
  g.closePath();
}

/** 直接画一块切角多边形（填充 / 描边由调用方随后设置样式或传入） */
export function fillChamfer(
  g: Phaser.GameObjects.Graphics, w: number, h: number, cut: number,
  color: number, alpha: number, cx = 0, cy = 0,
): void {
  g.fillStyle(color, alpha);
  traceChamfer(g, w, h, cut, cx, cy);
  g.fillPath();
}

export function strokeChamfer(
  g: Phaser.GameObjects.Graphics, w: number, h: number, cut: number,
  color: number, alpha: number, lineWidth: number, cx = 0, cy = 0,
): void {
  g.lineStyle(lineWidth, color, alpha);
  traceChamfer(g, w, h, cut, cx, cy);
  g.strokePath();
}