/**
 * ActionButton —— 结算页 / 低频页面的统一按钮（切角墨金漆板）
 *
 * v1.2.56 起改用 `LacquerStyle` 烘焙切角漆板：左上/右下切角 + 鎏金渐变框 +
 * 墨漆板面 + 内沿金细线，替换旧的玻璃圆角矩形；字号只走补间缩放，不重建几何。
 */
import Phaser from 'phaser';
import { COLORS } from '../utils/colors';
import { playUiClickSound } from '../utils/SoundFx';
import { UI_DEPTH } from '../utils/depth';
import { FONT_SERIF, PLATE_INK, PLATE_INK_HOVER, PLATE_RED, PLATE_RED_ACTIVE, PLATE_PAD, lacquerPlateKey, traceChamfer } from './LacquerStyle';

export interface ActionButtonConfig {
  label: string;
  /** 保留字段（主按钮改用朱漆赤金，次按钮墨漆鎏金） */
  color?: number;
  width?: number;
  height?: number;
  /** 主按钮：朱漆赤金板 + 外圈缓慢呼吸光晕 */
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
  const cut = Math.min(12, Math.round(BH * 0.24));
  const style = cfg.primary ? PLATE_RED : PLATE_INK;
  const styleHover = cfg.primary ? PLATE_RED_ACTIVE : PLATE_INK_HOVER;
  const keyNormal = lacquerPlateKey(scene, `action-${BW}x${BH}-${cfg.primary ? 'r' : 'i'}`, BW, BH, cut, style);
  const keyHover = lacquerPlateKey(scene, `action-${BW}x${BH}-${cfg.primary ? 'r' : 'i'}`, BW, BH, cut, styleHover);

  const container = scene.add.container(x, y).setDepth(cfg.depth ?? UI_DEPTH.OVERLAY_2);

  if (cfg.primary) {
    const glow = scene.add.graphics();
    glow.lineStyle(3, 0xf0d49a, 0.45);
    traceChamfer(glow, BW + 10, BH + 10, cut + 4);
    glow.strokePath();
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

  const plate = scene.add.image(0, 0, keyNormal)
    .setDisplaySize(BW + PLATE_PAD * 2, BH + PLATE_PAD * 2);
  container.add(plate);

  const label = scene.add.text(0, 0, cfg.label, {
    fontFamily: FONT_SERIF,
    fontSize: `${cfg.fontSize ?? 18}px`,
    color: '#f5ecd6',
    fontStyle: 'bold',
  }).setOrigin(0.5);
  container.add(label);

  const hit = scene.add.rectangle(0, 0, BW, BH, COLORS.BLACK, 0)
    .setInteractive({ useHandCursor: true });
  container.add(hit);

  hit.on('pointerover', () => {
    plate.setTexture(keyHover);
    label.setColor('#fff6dc');
  });
  hit.on('pointerout', () => {
    plate.setTexture(keyNormal);
    label.setColor('#f5ecd6');
  });
  hit.on('pointerdown', () => {
    playUiClickSound(false);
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
