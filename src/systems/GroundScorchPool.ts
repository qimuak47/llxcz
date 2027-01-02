/**
 * 地面生态残痕池（批次 G / P2-1）—— 让宣纸战场「烧过留焦、雷击留痕」。
 *
 * - 固定池 40 张 Image 环形复用，构造期一次烘焙两张 Canvas 纹理（2× 超采样）；
 * - 世界坐标 `scrollFactor(1)`，depth 0.5（地面底图/局部光之上、GROUND_AURA 与所有单位之下）；
 * - 全用低透明深褐焦墨而非发光色：火漩涡消散留 0.12/8s 焦墨圈，雷击落点留 0.14/5s 焦裂纹；
 * - 运行期零烘焙、零 tween、零 delayedCall，`update(dt)` 由 GameScene 主循环驱动。
 */

import Phaser from 'phaser';
import { bakeCanvasTexture } from '../utils/artCache';
import {
  GROUND_SCORCH_TUNING, sampleScorchEnvelope,
  drawVortexScorch, drawThunderScorch, type GroundScorchKind,
} from './GroundScorchTuning';

export type { GroundScorchKind } from './GroundScorchTuning';
export { GROUND_SCORCH_TUNING, sampleScorchEnvelope } from './GroundScorchTuning';

interface ScorchSlot {
  img: Phaser.GameObjects.Image;
  kind: GroundScorchKind;
  age: number;
  baseScale: number;
}

export class GroundScorchPool {
  private readonly slots: ScorchSlot[] = [];
  private readonly keys: Record<GroundScorchKind, string>;
  private cursor = 0;
  private destroyed = false;

  constructor(scene: Phaser.Scene) {
    // 2× 超采样烘焙（画布尺寸 = 2× 设计尺寸），纹理宽高比严格 1:1，返回 key 自带 `art/` 前缀
    this.keys = {
      vortex: bakeCanvasTexture(scene, 'fx/ground-scorch-vortex-v1', 256, 256, (ctx) => {
        ctx.scale(2, 2);
        drawVortexScorch(ctx, 128, 128);
      }),
      thunder: bakeCanvasTexture(scene, 'fx/ground-scorch-thunder-v1', 192, 192, (ctx) => {
        ctx.scale(2, 2);
        drawThunderScorch(ctx, 96, 96);
      }),
    };
    for (let i = 0; i < GROUND_SCORCH_TUNING.poolSize; i++) {
      const img = scene.add.image(0, 0, this.keys.vortex)
        .setDepth(GROUND_SCORCH_TUNING.depth)
        .setScrollFactor(1)
        .setVisible(false)
        .setAlpha(0);
      this.slots.push({ img, kind: 'vortex', age: 0, baseScale: 1 });
    }
  }

  /** 在世界坐标生成一处残痕；环形游标复用最老槽位，超池不分配新对象 */
  spawn(x: number, y: number, kind: GroundScorchKind, radiusPx = 80): void {
    if (this.destroyed) return;
    const slot = this.slots[this.cursor];
    this.cursor = (this.cursor + 1) % this.slots.length;
    slot.kind = kind;
    slot.age = 0;
    // vortex 纹理焦环在设计半径 0.70*64 ≈ 45px 处：让焦环直径 ≈ 1.75 × 场域半径
    slot.baseScale = kind === 'vortex'
      ? (radiusPx * 2.45) / 128
      : Phaser.Math.Clamp(radiusPx * 1.25, 76, 126) / 96;
    slot.img.setTexture(this.keys[kind])
      .setPosition(x, y)
      .setRotation(Math.random() * Math.PI * 2)
      .setScale(slot.baseScale, slot.baseScale * GROUND_SCORCH_TUNING.ySquash)
      .setAlpha(0)
      .setVisible(true);
  }

  /** 由 GameScene.update 驱动：推进寿命并写 alpha（到期隐藏回收） */
  update(dt: number): void {
    if (this.destroyed) return;
    for (const s of this.slots) {
      if (!s.img.visible) continue;
      s.age += dt;
      const env = sampleScorchEnvelope(s.age, s.kind);
      if (!env.visible) {
        s.img.setVisible(false).setAlpha(0);
      } else {
        s.img.setAlpha(env.alpha);
      }
    }
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    for (const s of this.slots) s.img.destroy();
    this.slots.length = 0;
  }
}
