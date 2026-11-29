/**
 * 实体头顶血条（弟子 / 老祖共用）。
 *
 * 原实现是一个常驻 `Graphics`：底板 + 边框 + 填充三个 `fillRect`，只在掉血时 `clear()` 重画。
 * `fillRect` 不进 Earcut，本身很便宜（实测 0.001~0.01 ms/帧），但它仍然是**每个实体
 * 一个 Graphics 对象**，且几何每帧都要重走一遍命令表。这里换成「烘焙底板 + 1×1 白色
 * 填充纹理按比例缩放并 tint」——零命令列表、零每帧三角化，血条数量再多也只是两个四边形。
 *
 * 坐标约定：`follow(x, yTop)` 的 `yTop` 是**血条上沿**；底板含 1px 外框，向外扩 1px。
 */
import Phaser from 'phaser';

import { COLORS } from '../utils/colors';
import { bakeShapes } from '../utils/artCache';

/** 血量色阶：>50% 绿、>25% 橙、其余红 */
function hpColor(ratio: number): number {
  return ratio > 0.5 ? 0x4caf50 : ratio > 0.25 ? 0xff9800 : 0xf44336;
}

export interface HealthBarParts {
  follow(x: number, yTop: number): void;
  /** 只在比例变化时调用；同色阶不会重复 setTint */
  setRatio(ratio: number): void;
  destroy(): void;
}

export function createHealthBar(
  scene: Phaser.Scene,
  width: number,
  height: number,
  depth: number,
): HealthBarParts {
  const bgKey = bakeShapes(
    scene, `ui/hpbar/${width}x${height}`, width + 2, height + 2, 1, 1,
    g => {
      g.fillStyle(COLORS.BLACK, 0.6);
      g.fillRect(-1, -1, width + 2, height + 2);
      g.fillStyle(COLORS.HP_BG, 1);
      g.fillRect(0, 0, width, height);
    },
  );
  const fillKey = bakeShapes(scene, 'ui/hpbar/fill', 1, 1, 0, 0, g => {
    g.fillStyle(COLORS.WHITE, 1);
    g.fillRect(0, 0, 1, 1);
  });

  const bg = scene.add.image(0, 0, bgKey).setOrigin(0, 0).setDepth(depth);
  const fill = scene.add.image(0, 0, fillKey).setOrigin(0, 0).setDepth(depth);
  fill.setDisplaySize(width, height);
  fill.setTint(hpColor(1));

  let bucket = hpColor(1);
  return {
    follow(x: number, yTop: number): void {
      bg.setPosition(x - width / 2 - 1, yTop - 1);
      fill.setPosition(x - width / 2, yTop);
    },
    setRatio(ratio: number): void {
      const r = Math.max(0, Math.min(1, ratio));
      // 极低血量也留 0.5px，否则整条消失读作「血条没渲染」
      fill.setDisplaySize(Math.max(0.5, width * r), height);
      const c = hpColor(r);
      if (c !== bucket) {
        bucket = c;
        fill.setTint(c);
      }
    },
    destroy(): void {
      bg.destroy();
      fill.destroy();
    },
  };
}
