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
    const body = [
      new Phaser.Geom.Point(cx + 19, cy),
      new Phaser.Geom.Point(cx - 11, cy - 11),
      new Phaser.Geom.Point(cx - 3, cy),
      new Phaser.Geom.Point(cx - 11, cy + 11),
    ];
    // 外圈描边：深墨粗线，**先描边后填充**。
    // 三种坊市（金 / 蓝 / 红）的箭头都贴在世界层，底下随时可能压着同色系的法术特效
    // （烈焰爆裂的红、霜爆的蓝、引雷印的黄），只靠同色填充会被整片吃掉。
    // 近黑描边不吃任何元素色，能在亮特效上把轮廓「抠」出来。
    // 顺序不能反：描边是居中线，先画后填充只会外露 1.6 px 的黑边；
    // 反过来（填充后描边）黑线会盖进箭头内部，把窄处的彩色整条吃掉。
    g.lineStyle(3.2, 0x120c06, 0.95);
    g.strokePoints(body, true, true);
    g.fillStyle(color, 1);
    g.fillPoints(body, true);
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
    // 尾迹同样压一道暗底：它比箭头更细，落在同色特效里最先消失
    g.lineStyle(5.4, 0x120c06, 0.55);
    g.beginPath();
    g.moveTo(cx - 16, cy - 8);
    g.lineTo(cx + 2, cy);
    g.lineTo(cx - 16, cy + 8);
    g.strokePath();
    g.lineStyle(3, color, 0.62);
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

/**
 * 落点脉冲环：细圆环，落在**坊市**上，不是玩家脚下。
 *
 * 用独立的圆环纹理而不是复用箭头纹理 —— 后者缩到 20~40 px 是一枚半透明大箭头，
 * 会让玩家以为那个方向还指了一次。
 */
function ringTexture(scene: Phaser.Scene, color: number): string {
  const key = `ui/shop-ring/${color.toString(16)}`;
  return bakeArt(scene, key, 48, (g, cx, cy) => {
    g.lineStyle(3, color, 1);
    g.strokeCircle(cx, cy, 19);
    // 内沿高光：一道细白圈让圆环在宣纸上立得住
    g.lineStyle(1, COLORS.WHITE, 0.5);
    g.strokeCircle(cx, cy, 19);
  });
}

/** 环的纹理边长与基准显示直径（设计像素）—— 脉冲靠改 scale，不改 displaySize */
const RING_TEX = 48;
const RING_BASE = 24;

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
  const ring = scene.add.image(0, 0, ringTexture(scene, color))
    .setScale(RING_BASE / RING_TEX).setAlpha(0.25).setVisible(false);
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
      // 贴近坊市时收一枚落点脉冲。
      // 位置：容器在「玩家 + r×方向」处、且已旋转到朝向坊市，所以坊市的本地 x = dist − r。
      // 旧版写 `-r + 8`（换算到世界是玩家前方 8 px），脉冲一直画在玩家脚下。
      const near = dist < 260;
      ring.setVisible(near);
      if (near) {
        ring.setPosition(dist - r, 0);
        const p = 0.5 + 0.5 * Math.sin(t * 5);
        // 只改 scale，且以 RING_TEX 为基数换算 —— 不能先 setDisplaySize 再 setScale，
        // 后者会把显示尺寸直接覆盖成纹理原始尺寸（48 px 的环变成 62 px 的盘子）。
        ring.setScale((RING_BASE * (0.8 + p * 0.55)) / RING_TEX);
        ring.setAlpha(alpha * (0.18 + p * 0.22));
      }
    },
    destroy(): void {
      root.destroy(true);
    },
  };
}
