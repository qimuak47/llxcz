/**
 * ActionButton —— 结果页 / 低频页面的统一按钮
 *
 * 背景：结算页此前三种写法并存——GameOver 用「半透明矩形 + 描边 + 独立文字」，
 * 武会胜利/失败用 Text 直接挂 `backgroundColor`（纯色方块、无圆角、无层次），
 * 与主菜单的「投影 → 主体 → 顶部高光 → 描边 → 四角饰线 → 左右箭头」完全不同的视觉语言。
 *
 * 本组件把主菜单那套视觉语言抽出来复用，供三个结算场景统一调用。
 * 底板只在 hover 时重绘一次；`primary` 额外挂一圈缓慢呼吸的光晕。
 */
import Phaser from 'phaser';
import { COLORS } from '../utils/colors';
import { UI_DEPTH } from '../utils/depth';

export interface ActionButtonConfig {
  label: string;
  /** 主题色（描边 / 角饰 / 主体染色） */
  color?: number;
  width?: number;
  height?: number;
  /** 主按钮：额外一圈呼吸光晕 */
  primary?: boolean;
  fontSize?: number;
  depth?: number;
  onClick: () => void;
}

export interface ActionButtonHandle {
  container: Phaser.GameObjects.Container;
  setPosition(x: number, y: number): void;
  setLabel(text: string): void;
  destroy(): void;
}

export function createActionButton(
  scene: Phaser.Scene,
  x: number,
  y: number,
  cfg: ActionButtonConfig,
): ActionButtonHandle {
  const BW = cfg.width ?? 200;
  const BH = cfg.height ?? 52;
  const r = 10;
  const hw = BW / 2;
  const hh = BH / 2;
  const color = cfg.color ?? COLORS.PLAYER;

  const container = scene.add.container(x, y).setDepth(cfg.depth ?? UI_DEPTH.OVERLAY_2);

  // 呼吸光晕（主按钮）：垫在最底层，只做 alpha 往返，不重建几何
  if (cfg.primary) {
    const glow = scene.add.graphics();
    glow.fillStyle(color, 0.16);
    glow.fillRoundedRect(-hw - 5, -hh - 5, BW + 10, BH + 10, r + 4);
    glow.setAlpha(0.25);
    scene.tweens.add({
      targets: glow,
      alpha: 0.85,
      duration: 1300,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut',
    });
    container.add(glow);
  }

  const gfx = scene.add.graphics();
  container.add(gfx);

  const paint = (hover: boolean): void => {
    gfx.clear();
    // 投影
    gfx.fillStyle(COLORS.BLACK, 0.38);
    gfx.fillRoundedRect(-hw, -hh + 4, BW, BH, r);
    // 主体
    gfx.fillStyle(color, hover ? 0.3 : 0.15);
    gfx.fillRoundedRect(-hw, -hh, BW, BH, r);
    // 顶部高光（玻璃质感）
    gfx.fillStyle(COLORS.WHITE, hover ? 0.1 : 0.06);
    gfx.fillRoundedRect(-hw, -hh, BW, BH * 0.46, r);
    // 描边
    gfx.lineStyle(hover ? 2.5 : 1.5, color, hover ? 1 : 0.8);
    gfx.strokeRoundedRect(-hw, -hh, BW, BH, r);
    // 四角饰线
    const cl = 12;
    gfx.lineStyle(2, color, hover ? 0.95 : 0.55);
    const corners: number[][] = [
      [-hw, -hh, 1, 1], [hw, -hh, -1, 1], [-hw, hh, 1, -1], [hw, hh, -1, -1],
    ];
    for (const [px, py, sx, sy] of corners) {
      gfx.beginPath();
      gfx.moveTo(px, py + cl * sy);
      gfx.lineTo(px, py);
      gfx.lineTo(px + cl * sx, py);
      gfx.strokePath();
    }
    // 左右箭头（指示可进入）
    gfx.fillStyle(color, hover ? 0.9 : 0.5);
    gfx.fillTriangle(-hw + 16, -7, -hw + 16, 7, -hw + 26, 0);
    gfx.fillTriangle(hw - 16, -7, hw - 16, 7, hw - 26, 0);
  };
  paint(false);

  const label = scene.add.text(0, 0, cfg.label, {
    fontFamily: 'Microsoft YaHei, sans-serif',
    fontSize: `${cfg.fontSize ?? 18}px`,
    color: '#ffffff',
    fontStyle: 'bold',
  }).setOrigin(0.5);
  container.add(label);

  const hit = scene.add.rectangle(0, 0, BW, BH, COLORS.BLACK, 0)
    .setInteractive({ useHandCursor: true });
  container.add(hit);

  hit.on('pointerover', () => {
    paint(true);
    label.setColor('#ffffff');
  });
  hit.on('pointerout', () => {
    paint(false);
    label.setColor('#e8eef5');
  });
  hit.on('pointerdown', () => {
    container.setScale(0.96);
    scene.tweens.add({ targets: container, scale: 1, duration: 130, ease: 'Back.easeOut' });
    cfg.onClick();
  });

  return {
    container,
    setPosition: (px: number, py: number) => container.setPosition(px, py),
    setLabel: (text: string) => label.setText(text),
    destroy: () => container.destroy(true),
  };
}
