/**
 * HpBar —— 主游戏与竞技场共用的「胶囊血条」配方。
 *
 * 为什么抽成组件：竞技场是独立玩法入口，之前它自己写了一套直角 `fillRect` 血条
 * （黑描边方角、文字压条），而主游戏是同款圆角胶囊（投影 + 内轨 + 顶部高光 +
 * 两端金色端帽 + 低血三段压暗）。同一款游戏里两套 HUD 规范，等于两次学习成本。
 *
 * 这里只放**纯绘制**，不持有 GameObject 生命周期：
 * 调用方各自管理 Graphics，静态框体画一次，填充在比例变化时重画。
 */
import Phaser from 'phaser';

import { COLORS } from '../utils/colors';
import { bakeShapes } from '../utils/artCache';

/** 静态框体纹理的外扩余量：左右端帽在 -1.5 / W+1.5，投影向下 2px */
export const HP_BAR_FRAME_PAD = 3;

export interface HpBarStyle {
  width: number;
  height: number;
  /** 描边色（默认主游戏的青色），竞技场同色以保持一致 */
  accent?: number;
  /** 内缩（描边内边距），默认 2 */
  inset?: number;
}

const DEFAULT_INSET = 2;

/** 血量三段色：越少越暗，最后一段是暗红（不用连续渐变，单 Graphic 做真渐变代价高） */
export function hpFillColor(ratio: number): number {
  return ratio > 0.5 ? COLORS.HP_FILL : ratio > 0.25 ? 0xe53935 : COLORS.HP_FILL_LOW;
}

/** 填充宽度（供「宽度没变就跳过重绘」的比较） */
export function hpBarFillWidth(style: HpBarStyle, ratio: number): number {
  const inset = style.inset ?? DEFAULT_INSET;
  return Math.round((style.width - inset * 2) * ratio);
}

/**
 * 静态框体烘焙（替代「常驻 Graphics 画一次」）。
 *
 * 为什么：框体虽然只在创建 / resize 时画一次，但 Phaser **每一帧**都会把它的指令列表
 * 重新三角化 —— 4 个 `fillRoundedRect` + 1 个 `strokeRoundedRect` 实测 322 条指令、
 * **0.86 ms/帧**，是 HUD 上最贵的单个静态对象。烘成纹理后只剩一个四边形。
 *
 * 用法：`add.image(-HP_BAR_FRAME_PAD, -HP_BAR_FRAME_PAD, key).setOrigin(0, 0)`，
 * 条体左上角仍在容器原点（纹理已把端帽 / 投影的外溢留进 pad）。
 */
export function bakeHpBarFrame(scene: Phaser.Scene, style: HpBarStyle): string {
  const W = style.width;
  const H = style.height;
  const pad = HP_BAR_FRAME_PAD;
  return bakeShapes(
    scene,
    `ui/hud/hpframe/${W}x${H}/${style.accent ?? 0}`,
    W + pad * 2, H + pad * 2, pad, pad,
    g => paintHpBarFrame(g, style),
  );
}

/** 静态框体：投影 / 内轨 / 顶部高光 / 描边 / 两端端帽。只需调用一次。 */
export function paintHpBarFrame(g: Phaser.GameObjects.Graphics, style: HpBarStyle): void {
  const W = style.width;
  const H = style.height;
  const accent = style.accent ?? COLORS.PLAYER_GLOW;
  const r = Math.min(6, H / 3);

  // 不要在这里 clear()：`bakeShapes` 的 offset 是一条 `translateCanvas` 指令，
  // clear() 会把它一起清掉，内容就画到纹理原点、再被 image 的 (-pad,-pad) 推成
  // 左上偏 3px —— 「血条比边框偏右下」正是这么来的。Graphics 每次都是新建的，
  // 本来也没有上一帧的残留要清。
  // 投影
  g.fillStyle(COLORS.BLACK, 0.42);
  g.fillRoundedRect(0, 2, W, H, r);
  // 内轨（近黑，让填充色跳出来）
  g.fillStyle(0x0b1220, 0.95);
  g.fillRoundedRect(1, 1, W - 2, H - 2, r - 1);
  // 顶部高光（玻璃感）
  g.fillStyle(COLORS.WHITE, 0.05);
  g.fillRoundedRect(2, 2, W - 4, Math.min(6, H * 0.4), { tl: 4, tr: 4, bl: 0, br: 0 });
  // 描边
  g.lineStyle(1.4, accent, 0.6);
  g.strokeRoundedRect(0.7, 0.7, W - 1.4, H - 1.4, r - 0.4);
  // 左右端帽：竖向金色饰条（`fillRoundedRect` 而不是 `fillRect`，
  // 原来的直角条压在圆角条体上，四角会露出方角）
  g.fillStyle(COLORS.TEXT_GOLD, 0.85);
  g.fillRoundedRect(-1.5, 2, 2.5, H - 4, 1.2);
  g.fillRoundedRect(W - 1, 2, 2.5, H - 4, 1.2);
}

/**
 * 填充层：主体 + 下半压暗 + 顶部高光 + 可选护盾条。
 *
 * @param g     主体 Graphics
 * @param gloss 高光层（可与主体同一对象；分开是为了高光不被下半压暗覆盖）
 */
export function paintHpBarFill(
  g: Phaser.GameObjects.Graphics,
  gloss: Phaser.GameObjects.Graphics,
  style: HpBarStyle,
  ratio: number,
  shieldRatio = 0,
): void {
  const W = style.width;
  const H = style.height;
  const inset = style.inset ?? DEFAULT_INSET;
  g.clear();
  gloss.clear();

  const w = Math.round((W - inset * 2) * ratio);
  const h = H - inset * 2;
  const r = Math.min(4, h / 2);
  if (w >= 2) {
    g.fillStyle(hpFillColor(ratio), 1);
    g.fillRoundedRect(inset, inset, w, h, r);
    // 下半压暗，模拟纵向渐变
    g.fillStyle(COLORS.BLACK, 0.16);
    g.fillRoundedRect(inset, inset + h * 0.52, w, h * 0.48, { tl: 0, tr: 0, bl: r, br: r });
    if (w > 10) {
      gloss.fillStyle(COLORS.WHITE, 0.14);
      gloss.fillRoundedRect(inset + 1, inset + 1, w - 2, Math.min(5, h * 0.5), {
        tl: 3, tr: 3, bl: 0, br: 0,
      });
    }
  }

  // 护盾：贴在条体顶部的一条窄带（竞技场用；主线没有护盾层）
  if (shieldRatio > 0 && h >= 8) {
    const sw = Math.round((W - inset * 2) * Math.min(1, shieldRatio));
    if (sw >= 2) {
      g.fillStyle(COLORS.ELEMENT_EARTH, 0.9);
      g.fillRoundedRect(inset, inset, sw, Math.max(3, h * 0.26), 2);
    }
  }
}
