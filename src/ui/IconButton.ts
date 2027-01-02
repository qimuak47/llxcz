/**
 * IconButton —— HUD / 面板通用图标按钮（墨金法器图标 + 切角漆板）
 *
 * v1.2.56 起：
 *   - 图标统一来自 `ArtifactIcons`（自带墨线 + 鎏金 + 局部色），**不再整图 tint**；
 *   - 圆形态（移动端 46×46 令牌）与非圆形态统一用 `LacquerStyle` 切角漆板，
 *     去掉旧版非圆形态的玻璃圆角矩形。
 */
import Phaser from 'phaser';
import { COLORS } from '../utils/colors';
import { playUiClickSound } from '../utils/SoundFx';
import { UI_DEPTH } from '../utils/depth';
import { artifactTexture } from './ArtifactIcons';
import { ArtifactKind } from './ArtifactIconArt';
import { FONT_SANS, PLATE_INK, PLATE_INK_HOVER, PLATE_PAD, lacquerPlateKey } from './LacquerStyle';

export type IconKind = 'spirit' | 'treasure' | 'stats' | 'chart' | 'bolt' | 'clock' | 'talisman';

const ICON_ART: Record<IconKind, ArtifactKind> = {
  spirit: 'hud_spirit',
  treasure: 'hud_treasure',
  stats: 'hud_stats',
  chart: 'hud_chart',
  bolt: 'hud_bolt',
  clock: 'hud_clock',
  talisman: 'hud_talisman',
};

/** 取图标纹理 key（墨金彩色纹理，全局只烘焙一次） */
export function iconTexture(scene: Phaser.Scene, kind: IconKind): string {
  return artifactTexture(scene, ICON_ART[kind]);
}

export interface IconButtonConfig {
  icon: IconKind;
  /** 文字标签，留空则为纯图标按钮 */
  label?: string;
  /** 主题色（保留兼容；墨金漆板仅用于极细顶签，不染图标） */
  color?: number;
  width?: number;
  height?: number;
  depth?: number;
  /** 纯图标令牌（移动端 46×46 切角方牌） */
  round?: boolean;
  onClick: () => void;
}

export interface IconButtonHandle {
  container: Phaser.GameObjects.Container;
  setPosition(x: number, y: number): void;
  destroy(): void;
}

export function createIconButton(
  scene: Phaser.Scene,
  x: number,
  y: number,
  cfg: IconButtonConfig,
): IconButtonHandle {
  const round = cfg.round === true;
  const W = cfg.width ?? (round ? 46 : 76);
  const H = round ? W : (cfg.height ?? 30);
  const hw = W / 2;
  const hh = H / 2;

  const container = scene.add.container(x, y).setDepth(cfg.depth ?? UI_DEPTH.WIDGET);

  const cut = round ? (W >= 44 ? 8 : 6) : Math.min(7, H / 3);
  const keyNormal = lacquerPlateKey(scene, `iconbtn-${W}x${H}`, W, H, cut, PLATE_INK);
  const keyHover = lacquerPlateKey(scene, `iconbtn-${W}x${H}`, W, H, cut, PLATE_INK_HOVER);
  const plateImg = scene.add.image(0, 0, keyNormal)
    .setDisplaySize(W + PLATE_PAD * 2, H + PLATE_PAD * 2);
  container.add(plateImg);

  if (round) {
    // 顶部一道鎏金发丝带，统一墨金材质
    const accent = scene.add.graphics();
    accent.fillStyle(0xd8b474, 0.75);
    accent.fillRect(-hw + cut + 2, -hh + 2.4, W - (cut + 2) * 2, 1.4);
    container.add(accent);

    // 有 label 时在 46×46 内做「上图标 + 下短签」：标签写在牌内而不挂底边外，避免贴屏幕下沿或压邻排
    const icon = scene.add.image(0, cfg.label ? -6 : 1, iconTexture(scene, cfg.icon))
      .setDisplaySize(
        Math.round(W * (cfg.label ? 0.56 : 0.68)),
        Math.round(W * (cfg.label ? 0.56 : 0.68)),
      );
    container.add(icon);
    if (cfg.label) {
      container.add(scene.add.text(0, 15, cfg.label, {
        fontFamily: FONT_SANS,
        fontSize: '11px',
        color: '#f0e6d2',
        fontStyle: 'bold',
      }).setOrigin(0.5));
    }

    const hit = scene.add.rectangle(0, 0, W, H, COLORS.BLACK, 0)
      .setInteractive({ useHandCursor: true });
    container.add(hit);

    hit.on('pointerover', () => plateImg.setTexture(keyHover));
    hit.on('pointerout', () => plateImg.setTexture(keyNormal));
    hit.on('pointerdown', () => {
      playUiClickSound(false);
      container.setScale(0.94);
      scene.tweens.add({ targets: container, scale: 1, duration: 120, ease: 'Back.easeOut' });
      cfg.onClick();
    });

    return {
      container,
      setPosition: (px: number, py: number) => container.setPosition(px, py),
      destroy: () => container.destroy(true),
    };
  }

  // 常规态：切角墨金框 + 左图标 + 右宋体/黑体名号
  const icon = scene.add.image(-hw + 18, 0, iconTexture(scene, cfg.icon))
    .setDisplaySize(22, 22);
  container.add(icon);

  let label: Phaser.GameObjects.Text | undefined;
  if (cfg.label) {
    label = scene.add.text(-hw + 32, 0, cfg.label, {
      fontFamily: FONT_SANS,
      fontSize: '13px',
      color: '#e8e0cf',
      fontStyle: 'bold',
    }).setOrigin(0, 0.5);
    container.add(label);
  }

  const hit = scene.add.rectangle(0, 0, W, H, COLORS.BLACK, 0)
    .setInteractive({ useHandCursor: true });
  container.add(hit);

  hit.on('pointerover', () => {
    plateImg.setTexture(keyHover);
    label?.setColor('#f0d49a');
  });
  hit.on('pointerout', () => {
    plateImg.setTexture(keyNormal);
    label?.setColor('#e8e0cf');
  });
  hit.on('pointerdown', () => {
    playUiClickSound(false);
    container.setScale(0.94);
    scene.tweens.add({
      targets: container,
      scale: 1,
      duration: 120,
      ease: 'Back.easeOut',
    });
    cfg.onClick();
  });

  return {
    container,
    setPosition: (px: number, py: number) => container.setPosition(px, py),
    destroy: () => container.destroy(true),
  };
}
