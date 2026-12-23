/**
 * 杀伐之斧 · 进化溢出溅射表现（Phaser 接线层）。
 *
 * 纯绘制在 `AxeSplashArt.ts`（Phaser-free），这里只做：
 *   1. 三张纹理一次性 `bakeCanvasTexture` 超采样烘焙（全局限一次，带 ART_VERSION）；
 *   2. 三段节拍（法阵扩张 → 两组共 8 片新月金刃错峰甩出 → 回弹淡出）；
 *   3. 沿刃向甩出的金屑火星（共享粒子池 `emit`）。
 *
 * 伤害判定完全在 `SpellEffectSystem.splashOverflow`，本函数纯视觉。
 */
import Phaser from 'phaser';
import { bakeCanvasTexture } from '../utils/artCache';
import { WORLD_DEPTH } from '../utils/depth';
import type { EmitParticleFn } from '../utils/fx';
import {
  AXE_SPLASH_ART_VERSION, AXE_SPLASH_SS, AXE_SPLASH_DESIGN,
  drawAxeCrescent, drawAxeSplashSeal, drawAxeSplashFlash,
} from './AxeSplashArt';

const BLADE_COUNT = 8;

export function spawnAxeSplashFx(
  scene: Phaser.Scene,
  emit: EmitParticleFn | null,
  x: number,
  y: number,
  radius: number,
  color: number,
): void {
  const k = Math.max(0.2, radius / AXE_SPLASH_DESIGN.sealRadius);
  const ss = AXE_SPLASH_SS;
  const v = AXE_SPLASH_ART_VERSION;

  // ===== 烘焙（全局只一次）=====
  const sealSize = AXE_SPLASH_DESIGN.sealSize;
  const sealKey = bakeCanvasTexture(
    scene, `fx/axeSplash/seal-${v}`, Math.round(sealSize * ss), Math.round(sealSize * ss),
    (ctx, w, h) => drawAxeSplashSeal(ctx, w, h),
  );
  const bw = AXE_SPLASH_DESIGN.bladeW;
  const bh = AXE_SPLASH_DESIGN.bladeH;
  const bladeKey = bakeCanvasTexture(
    scene, `fx/axeSplash/blade-${v}`, Math.round(bw * ss), Math.round(bh * ss),
    (ctx, w, h) => drawAxeCrescent(ctx, w, h),
  );
  const fw = AXE_SPLASH_DESIGN.flashSize;
  const flashKey = bakeCanvasTexture(
    scene, `fx/axeSplash/flash-${v}`, Math.round(fw * ss), Math.round(fw * ss),
    (ctx, w, h) => drawAxeSplashFlash(ctx, w, h),
  );

  // ===== 1. 地面斩阵法盘：扩张 → 回弹 → 定格 → 淡出 =====
  const seal = scene.add.image(x, y, sealKey)
    .setDepth(WORLD_DEPTH.FX)
    .setScale(k / ss * 0.15)
    .setAlpha(0.95);
  scene.tweens.add({
    targets: seal,
    scale: k / ss * 1.06,
    duration: 150,
    ease: 'Cubic.easeOut',
    onComplete: () => {
      scene.tweens.add({
        targets: seal,
        scale: k / ss,
        duration: 110,
        ease: 'Sine.easeOut',
      });
    },
  });
  scene.tweens.add({
    targets: seal,
    alpha: 0,
    delay: 320,
    duration: 220,
    ease: 'Sine.easeIn',
    onComplete: () => seal.destroy(),
  });

  // ===== 2. 八道斧刃弧：凸刃朝外、沿切向排成刀环，从中心呈旋涡向外劈开 400 半径 =====
  const baseRot = Math.random() * Math.PI * 2;
  for (let i = 0; i < BLADE_COUNT; i++) {
    const ring = i % 2; // 内外两圈落点半径交错，铺满整个溅射圆盘
    const a0 = baseRot + (i * Math.PI * 2) / BLADE_COUNT;
    const endDist = radius * (ring === 0 ? 0.68 : 0.86);
    const img = scene.add.image(x, y, bladeKey)
      .setDepth(WORLD_DEPTH.FX + 0.2 + ring * 0.01)
      .setOrigin(0.5, 0.5)
      .setScale(k / ss * 0.6)
      .setAlpha(0);
    const st = { t: 0 };
    scene.tweens.add({
      targets: st,
      t: 1,
      delay: (i % 3) * 18,
      duration: 420,
      ease: 'Cubic.easeOut',
      onUpdate: () => {
        const t = st.t;
        const dist = radius * 0.06 + (endDist - radius * 0.06) * t;
        const ang = a0 + 0.3 * t;
        img.setPosition(x + Math.cos(ang) * dist, y + Math.sin(ang) * dist);
        // 凸刃默认朝 +X，随径向角对齐；skew 从 -0.36 甩到 +0.14 读作「横斩甩出」
        img.setRotation(ang - 0.36 + 0.5 * t);
        const sc = (k / ss) * (0.62 + 0.46 * t);
        img.setScale(sc);
        const fadeIn = Math.min(1, t / 0.06);
        const fadeOut = t > 0.6 ? Math.max(0, 1 - (t - 0.6) / 0.4) : 1;
        img.setAlpha(fadeIn * fadeOut);
      },
      onComplete: () => img.destroy(),
    });
  }

  // ===== 3. 中心八芒爆闪（限制半径 ≤115px，不糊半屏）=====
  const flash = scene.add.image(x, y, flashKey)
    .setDepth(WORLD_DEPTH.FX_TOP)
    .setScale(k / ss * 0.35)
    .setAlpha(0.95);
  scene.tweens.add({
    targets: flash,
    scale: k / ss * 1.15,
    alpha: 0,
    duration: 240,
    ease: 'Quad.easeOut',
    onComplete: () => flash.destroy(),
  });

  // ===== 4. 金屑火星：沿 8 个刃向扇形外溅 =====
  if (emit) {
    for (let i = 0; i < 24; i++) {
      const spoke = (i % BLADE_COUNT) * (Math.PI * 2 / BLADE_COUNT) + baseRot;
      const a = spoke + (Math.random() - 0.5) * 0.7;
      const spd = (280 + Math.random() * 260) * (0.7 + 0.3 * k);
      const startR = 12 + Math.random() * 20;
      emit(
        x + Math.cos(a) * startR,
        y + Math.sin(a) * startR,
        Math.cos(a) * spd,
        Math.sin(a) * spd,
        i % 3 === 0 ? 0xfff6d6 : i % 3 === 1 ? color : 0xd98a00,
        0.24 + Math.random() * 0.16,
        0.75 + Math.random() * 0.5,
      );
    }
  }
}
