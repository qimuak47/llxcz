/**
 * 妖兽身上的状态标记（减速 / 中毒）纹理。
 *
 * 为什么不是 Graphics：Phaser 的 Graphics 每帧渲染时都要把指令列表重新三角化
 * （`batchFillPath` → Earcut）。原来每只妖兽一个 `add.graphics()`，在状态变化时
 * 画一个小三角 + 一个小圆；看起来只有两个图元，但**每一帧**渲染器都要为它跑一次
 * 三角化。实测 400 只全带标记时，单帧渲染从 3.0 ms 涨到 16.4 ms —— 妖兽越多越线性恶化，
 * 这是当前最贵的单点。烘成纹理后只是一张 Image，和其他精灵同一批提交。
 *
 * 布局沿用原来的世界坐标偏移（左上方，`-radius*0.7` 起），锚点见 `STATUS_ICON_ANCHOR`：
 * 三角尖端对齐 (anchorX, 0)，中毒圆点对齐 (anchorX−8, 3)。
 */
import Phaser from 'phaser';

import { COLORS } from '../utils/colors';

/** 一张纹理三种组合：慢 / 毒 / 慢+毒 */
export const STATUS_ICON_KEYS = {
  s: 'enemy/st/s',
  p: 'enemy/st/p',
  sp: 'enemy/st/sp',
} as const;

const W = 18;
const H = 8;
/** Image 用 origin(0,0) 摆放时，锚点相对纹理左上角的偏移（= 三角尖端 / 圆点基线） */
export const STATUS_ICON_ANCHOR = { x: 12, y: 3 };

/** 减速三角：尖端在 (12,0)，底边 y=5、半宽 3 */
function drawSlow(g: Phaser.GameObjects.Graphics, ox: number): void {
  g.fillStyle(COLORS.INFO, 1);
  g.fillTriangle(ox, 0, ox - 3, 5, ox + 3, 5);
}

/** 中毒圆点：半径 3，圆心 (ox,3) */
function drawPoison(g: Phaser.GameObjects.Graphics, ox: number): void {
  g.fillStyle(COLORS.ENEMY_BAT, 1);
  g.fillCircle(ox, 3, 3);
}

/** 三种组合一次性烘好：懒烘会把建画布 + 上传挪到第一次中毒的那一帧 */
export function prewarmStatusIcons(scene: Phaser.Scene): void {
  const bake = (key: string, draw: (g: Phaser.GameObjects.Graphics) => void): void => {
    if (scene.textures.exists(key)) return;
    const g = scene.make.graphics({ x: 0, y: 0 }, false);
    draw(g);
    g.generateTexture(key, W, H);
    g.destroy();
  };
  bake(STATUS_ICON_KEYS.s, g => drawSlow(g, 12));
  // 只有毒时圆点占三角的位置（与原本「没有减速就不左移」一致）
  bake(STATUS_ICON_KEYS.p, g => drawPoison(g, 12));
  bake(STATUS_ICON_KEYS.sp, g => {
    drawSlow(g, 12);
    drawPoison(g, 4);
  });
}
