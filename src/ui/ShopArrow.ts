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
  const key = `ui/shop-arrow/v4/${color.toString(16)}`;
  return bakeArt(scene, key, 48, (g, cx, cy) => {
    const P = (dx: number, dy: number): Phaser.Geom.Point => new Phaser.Geom.Point(cx + dx, cy + dy);
    // 近黑墨线托底（所有部件先画墨底/描边再填色，能在宣纸亮底与同色法术特效上抠出轮廓）
    g.lineStyle(5.5, 0x120c06, 0.92);
    g.beginPath(); g.moveTo(cx - 19, cy); g.lineTo(cx + 5, cy); g.strokePath();
    // 燕尾双箭羽：深墨描边后填主题色，再勾一道暖金线
    const featherTop = [P(-19.5, -2.4), P(-13, -9.2), P(-3.5, -6.8), P(-4.5, -2)];
    const featherBot = [P(-19.5, 2.4), P(-13, 9.2), P(-3.5, 6.8), P(-4.5, 2)];
    for (const f of [featherTop, featherBot]) {
      g.lineStyle(3.4, 0x120c06, 0.95);
      g.strokePoints(f, true, true);
      g.fillStyle(color, 1);
      g.fillPoints(f, true);
      g.lineStyle(0.9, 0xf0d49a, 0.65);
      g.strokePoints(f, true, true);
    }
    // 鎏金箭杆（墨底托金线）
    g.lineStyle(4.2, 0x120c06, 1);
    g.beginPath(); g.moveTo(cx - 19, cy); g.lineTo(cx + 7, cy); g.strokePath();
    g.lineStyle(2.2, 0xd8b574, 1);
    g.beginPath(); g.moveTo(cx - 19, cy); g.lineTo(cx + 7, cy); g.strokePath();
    // 尾部朱砂穗珠（金圈包边）
    g.lineStyle(2.4, 0x120c06, 1);
    g.strokeCircle(cx - 20.5, cy, 2.9);
    g.fillStyle(0xc94f3a, 1);
    g.fillCircle(cx - 20.5, cy, 2.1);
    // 修长古箭簇（锋尖 x=26，箭肩 x=8.5，内收腰至 x=5.5）：先墨描边后填色
    const body = [P(26, 0), P(8.5, -6.8), P(5.5, -2.1), P(5.5, 2.1), P(8.5, 6.8)];
    g.lineStyle(3, 0x120c06, 0.95);
    g.strokePoints(body, true, true);
    g.fillStyle(color, 1);
    g.fillPoints(body, true);
    // 上半金属切面高光 + 中央鎏金脊线 + 镞根金箍
    g.fillStyle(0xffe7b0, 0.3);
    g.fillPoints([P(25, 0), P(8.5, -6), P(5.5, -1.8), P(5.5, 0)], true);
    g.lineStyle(1.1, 0xf5e0aa, 0.8);
    g.beginPath(); g.moveTo(cx + 23, cy); g.lineTo(cx - 17, cy); g.strokePath();
    g.lineStyle(2, 0xe8c982, 0.95);
    g.beginPath(); g.moveTo(cx + 6.5, cy - 3.6); g.lineTo(cx + 6.5, cy + 3.6); g.strokePath();
  });
}

/** 尾迹：朝 +x 的一枚双人字折线 */
function trailTexture(scene: Phaser.Scene, color: number): string {
  const key = `ui/shop-trail/v2/${color.toString(16)}`;
  return bakeArt(scene, key, 48, (g, cx, cy) => {
    // 流金羽纹人字折线：墨底 + 主题色 + 细金芯
    g.lineStyle(4.8, 0x120c06, 0.58);
    g.beginPath();
    g.moveTo(cx - 15, cy - 7);
    g.lineTo(cx, cy);
    g.lineTo(cx - 15, cy + 7);
    g.strokePath();
    g.lineStyle(2.6, color, 0.75);
    g.beginPath();
    g.moveTo(cx - 15, cy - 7);
    g.lineTo(cx, cy);
    g.lineTo(cx - 15, cy + 7);
    g.strokePath();
    g.lineStyle(1, 0xf0d49a, 0.55);
    g.beginPath();
    g.moveTo(cx - 12.5, cy - 5.6);
    g.lineTo(cx - 1.5, cy);
    g.lineTo(cx - 12.5, cy + 5.6);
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
  const key = `ui/shop-ring/v2/${color.toString(16)}`;
  return bakeArt(scene, key, 48, (g, cx, cy) => {
    g.lineStyle(4.2, 0x120c06, 0.55);
    g.strokeCircle(cx, cy, 19);
    g.lineStyle(2.4, color, 1);
    g.strokeCircle(cx, cy, 19);
    g.lineStyle(1, 0xf0d49a, 0.65);
    g.strokeCircle(cx, cy, 15.5);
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
  const trailA = scene.add.image(-34, 0, trailTexture(scene, color)).setDisplaySize(32, 24).setAlpha(0.68);
  const trailB = scene.add.image(-58, 0, trailTexture(scene, color)).setDisplaySize(25, 19).setAlpha(0.38);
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
