/**
 * ShopArrow —— 坊市指引箭头。
 *
 * 背景：旧实现用一个 Graphics 每帧 clear() 重绘五边形箭头 + 两道尾迹，
 * 是《UI 与法术美化计划书》性能红线点名的反例。本组件把形状烘焙成两张
 * 纹理（箭头本体 / 尾迹），运行时只改 position / rotation / alpha，
 * 零逐帧重绘；同时加一枚落地脉冲环，让"往这里走"更清楚。
 */
import Phaser from 'phaser';
import { bakeArt } from '../utils/artCache';
import { COLORS } from '../utils/colors';
import { UI_DEPTH } from '../utils/depth';

/** 箭头本体：朝 +x，48×36 画布 */
function arrowTexture(scene: Phaser.Scene, color: number): string {
  const key = `ui/shop-arrow/${color.toString(16)}`;
  return bakeArt(scene, key, 48, (g, cx, cy) => {
    // 外发光：同形状放大一圈
    g.fillStyle(color, 0.2);
    g.fillPoints([
      new Phaser.Geom.Point(cx + 24, cy),
      new Phaser.Geom.Point(cx - 12, cy - 16),
      new Phaser.Geom.Point(cx - 12, cy + 16),
    ], true);
    // 墨线底（宣纸底上立得住）
    g.fillStyle(0x1a1208, 0.6);
    g.fillPoints([
      new Phaser.Geom.Point(cx + 21, cy),
      new Phaser.Geom.Point(cx - 12, cy - 13),
      new Phaser.Geom.Point(cx - 4, cy),
      new Phaser.Geom.Point(cx - 12, cy + 13),
    ], true);
    // 主体（尾端内凹的五边形）
    g.fillStyle(color, 1);
    g.fillPoints([
      new Phaser.Geom.Point(cx + 19, cy),
      new Phaser.Geom.Point(cx - 11, cy - 11),
      new Phaser.Geom.Point(cx - 3, cy),
      new Phaser.Geom.Point(cx - 11, cy + 11),
    ], true);
    // 高光：上半片亮色，读出厚度
    g.fillStyle(COLORS.WHITE, 0.38);
    g.fillPoints([
      new Phaser.Geom.Point(cx + 19, cy),
      new Phaser.Geom.Point(cx - 11, cy - 11),
      new Phaser.Geom.Point(cx - 3, cy),
    ], true);
  });
}

/** 尾迹：朝 +x 的一枚双人字折线 */
function trailTexture(scene: Phaser.Scene, color: number): string {
  const key = `ui/shop-trail/${color.toString(16)}`;
  return bakeArt(scene, key, 48, (g, cx, cy) => {
    g.lineStyle(3, color, 0.55);
    g.beginPath();
    g.moveTo(cx - 16, cy - 8);
    g.lineTo(cx + 2, cy);
    g.lineTo(cx - 16, cy + 8);
    g.strokePath();
    g.lineStyle(1.2, COLORS.WHITE, 0.35);
    g.beginPath();
    g.moveTo(cx - 14, cy - 6);
    g.lineTo(cx, cy);
    g.strokePath();
  });
}

export interface ShopArrowHandle {
  root: Phaser.GameObjects.Container;
  /** 更新位置/朝向/呼吸；dist 是玩家到坊市的距离 */
  update(px: number, py: number, angle: number, r: number, dist: number, alpha: number, t: number): void;
  destroy(): void;
}

/** 创建一枚坊市指引箭头（朝外） */
export function createShopArrow(
  scene: Phaser.Scene, color: number,
): ShopArrowHandle {
  const root = scene.add.container(0, 0).setDepth(UI_DEPTH.GUIDE);
  const arrow = scene.add.image(0, 0, arrowTexture(scene, color)).setDisplaySize(52, 39);
  const trailA = scene.add.image(-28, 0, trailTexture(scene, color)).setDisplaySize(34, 26).setAlpha(0.7);
  const trailB = scene.add.image(-52, 0, trailTexture(scene, color)).setDisplaySize(26, 20).setAlpha(0.4);
  const ring = scene.add.image(0, 0, arrowTexture(scene, color))
    .setDisplaySize(20, 15).setAlpha(0.25).setVisible(false);
  root.add([trailB, trailA, arrow, ring]);

  return {
    root,
    update(px, py, angle, r, dist, alpha, t): void {
      root.setPosition(px + Math.cos(angle) * r, py + Math.sin(angle) * r);
      root.setRotation(angle);
      root.setAlpha(alpha);
      // 两道尾迹错相呼吸，读作"朝这个方向流动"
      const flow = Math.sin(t * 7.2 - 0.7) * 0.12;
      trailA.setAlpha(Math.max(0, alpha * (0.72 + flow)));
      trailB.setAlpha(Math.max(0, alpha * (0.42 - flow)));
      // 贴近坊市时收一枚落点脉冲
      const near = dist < 260;
      ring.setVisible(near);
      if (near) {
        ring.setPosition(-r + 8, 0);
        const p = 0.5 + 0.5 * Math.sin(t * 5);
        ring.setScale(0.7 + p * 0.6).setAlpha(alpha * (0.15 + p * 0.2));
      }
    },
    destroy(): void {
      root.destroy(true);
    },
  };
}
