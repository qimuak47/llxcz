/**
 * 荆棘缠藤 · 破土爆发运行时（「铁棘刑笼 · 爆刺绞锁」）。
 *
 * 与「草根汲取」彻底分开的设计：
 * - 构图：10 条硬折角木刺鞭从四周同时抽刺并统一向一侧反钩，咬合成「荆笼」，不是向四周舒展的草叶；
 * - 地裂与冲击：锯齿闪电地裂 + 翻土岩块底盘 + 一次性 16 齿棘冠冲击环（无圆环法阵）；
 * - 定身证据：每个命中敌人在躯干高度上叠 2–3 道倾斜内勾刺环（depth 8.5，在妖兽之上、血条之下）；
 * - 收尾：定身结束时荆棘向下缩回地面（压扁 scaleY），而非整片淡出。
 *
 * 纹理全部 `bakeCanvasTexture` 烘焙一次，运行时只跑 tween，无每帧重绘。
 * 导出接口 `ThornBurst { bind, destroy }` 与 `spawnThornBurst(...)` 签名保持不变。
 */
import Phaser from 'phaser';
import { WORLD_DEPTH } from '../utils/depth';
import { FIELD_BRIGHTNESS_MUL } from './SpellConstants';
import { bakeCanvasTexture } from '../utils/artCache';
import { EmitParticleFn } from '../utils/fx';
import {
  THORN_ART_VERSION, THORN_SS, THORN_DESIGN,
  drawThornBriar, drawThornCracks, drawThornShockRing, drawThornCoil,
} from './ThornArt';

const BRIAR_COUNT = 10;
const MAX_BOUND_ENEMIES = 24;
const INNER_RATIO = 0.3; // 中心留空扩到 30% 半径：玩家与近身怪群不被鞭身掩埋

export interface ThornBurst {
  /** 在某个被缠住的目标躯干上加荆棘绞索环（爆发后调用有效，自动随本次爆发结束销毁） */
  bind(x: number, y: number, radius: number): void;
  /** 立即清空（幂等） */
  destroy(): void;
}

export function spawnThornBurst(
  scene: Phaser.Scene,
  emit: EmitParticleFn | null,
  x: number, y: number,
  range: number, rootDur: number,
): ThornBurst {
  const ss = THORN_SS;
  const tag = THORN_ART_VERSION;
  const square = (key: string, size: number, draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void): string =>
    bakeCanvasTexture(scene, `thornR/${key}-${tag}`, Math.round(size * ss), Math.round(size * ss), draw);

  const crackTex = square('cracks', THORN_DESIGN.crackSize, drawThornCracks);
  const shockTex = square('shock', THORN_DESIGN.shockSize, drawThornShockRing);
  const coilTex = bakeCanvasTexture(
    scene, `thornR/coil-${tag}`,
    Math.round(THORN_DESIGN.coilW * ss), Math.round(THORN_DESIGN.coilH * ss),
    (ctx, w, h) => drawThornCoil(ctx, w, h),
  );
  const briarTex = [0, 1, 2].map((v) =>
    bakeCanvasTexture(
      scene, `thornR/briar${v}-${tag}`,
      Math.round(THORN_DESIGN.briarW * ss), Math.round(THORN_DESIGN.briarH * ss),
      (ctx, w, h) => drawThornBriar(ctx, w, h, v),
    ),
  );

  const parts: Phaser.GameObjects.GameObject[] = [];
  const timers: Phaser.Time.TimerEvent[] = [];
  let done = false;
  let retracting = false;
  let coilCount = 0;
  const holdMs = Math.max(320, rootDur * 1000);
  const killDelay = Math.max(80, holdMs - 230);

  // ===== 1. 锯齿地裂 + 翻土岩块底盘（GROUND_AURA 在妖兽与玩家之下）=====
  const kCrack = (range / THORN_DESIGN.crackR) / ss;
  const ground = scene.add.image(x, y, crackTex)
    .setDepth(WORLD_DEPTH.GROUND_AURA)
    .setScale(kCrack * 0.76)
    .setAlpha(0);
  parts.push(ground);
  scene.tweens.add({ targets: ground, alpha: 0.98 * FIELD_BRIGHTNESS_MUL, duration: 90, ease: 'Quad.easeOut' });
  scene.tweens.add({ targets: ground, scaleX: kCrack, scaleY: kCrack, duration: 170, ease: 'Cubic.easeOut' });

  // ===== 2. 16 齿棘冠冲击环（一次性外爆尖刺，非圆环）=====
  const kShock = (range / THORN_DESIGN.shockR) / ss;
  const shock = scene.add.image(x, y, shockTex)
    .setDepth(WORLD_DEPTH.FX)
    .setScale(kShock * 0.2)
    .setAlpha(0.95);
  parts.push(shock);
  scene.tweens.add({
    targets: shock,
    scaleX: kShock * 1.06, scaleY: kShock * 1.06, alpha: 0, angle: 14,
    duration: 230, ease: 'Cubic.easeOut',
  });

  // ===== 3. 十条硬刺荆棘鞭：抽刺 → 反钩咬合成笼 → 定身期微颤 =====
  const inner = range * INNER_RATIO;
  const briars: Phaser.GameObjects.Image[] = [];
  const startRot = Math.random() * Math.PI * 2;
  for (let i = 0; i < BRIAR_COUNT; i++) {
    const baseAngle = startRot + (i / BRIAR_COUNT) * Math.PI * 2 + (Math.random() - 0.5) * 0.14;
    // 视觉外沿收敛到逻辑半径的 0.80~0.86（含末端鹰爪钩全长 briarReachPx 精确换算，钩尖绝不越界）
    const reach = 0.80 + Math.random() * 0.06;
    const span = Math.max(40, range * reach - inner);
    const targetSX = (span / THORN_DESIGN.briarReachPx) / ss;
    const targetSY = (0.80 + Math.random() * 0.14) / ss;
    const baseDeg = Phaser.Math.RadToDeg(baseAngle);
    // 统一反钩角（+16°）：保留反钩读感但少向内咬合遮挡中心
    const hookDeg = baseDeg + 16;

    const rootX = x + Math.cos(baseAngle) * inner;
    const rootY = y + Math.sin(baseAngle) * inner;
    const img = scene.add.image(rootX, rootY, briarTex[i % briarTex.length])
      .setDepth(WORLD_DEPTH.WOOD_VINE)
      .setOrigin(THORN_DESIGN.briarRootX / THORN_DESIGN.briarW, 0.5)
      .setAngle(baseDeg - 42)
      .setScale(targetSX * 0.05, targetSY * 0.72)
      .setAlpha(0);
    parts.push(img);
    briars.push(img);

    const delay = (i % 3) * 18;
    scene.tweens.add({ targets: img, alpha: FIELD_BRIGHTNESS_MUL, duration: 65, delay });
    // 抽刺与反钩都在 190ms 内完成（angle 仅在这里写一次 tween）
    scene.tweens.add({
      targets: img,
      scaleX: targetSX, scaleY: targetSY, angle: hookDeg,
      delay, duration: 190, ease: 'Cubic.easeOut',
    });
    }

  // 挣扎微颤统一在 240ms 后启动（与生长 angle tween 时间错开，不抢同一属性）
  const maxGrowEnd = 2 * 18 + 190; // delay 最大 2*18=36ms，生长 190ms → 226ms 全部结束
  const shudderDelay = maxGrowEnd + 18; // 244ms 起微颤，与生长 angle tween 严格不重叠
  for (const img of briars) {
    const midDeg = img.angle; // 直接接生长结束的 hookDeg，微颤起始零角度跳变
    scene.tweens.add({
      targets: img,
      angle: { from: midDeg - 1.6, to: midDeg + 1.6 },
      delay: shudderDelay, duration: 150, yoyo: true, repeat: -1, ease: 'Sine.easeInOut',
    });
  }

  // ===== 4. 破土碎屑（土块 / 树皮 / 骨白刺屑）=====
  if (emit) {
    const soil = 0x3a2c19, bark = 0x5d6c31, bone = 0xf2e5b6;
    for (let i = 0; i < 28; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 120 + Math.random() * 220;
      const c = i % 5 < 2 ? soil : i % 5 < 4 ? bark : bone;
      emit(
        x + Math.cos(a) * (12 + Math.random() * 18),
        y + Math.sin(a) * (12 + Math.random() * 18),
        Math.cos(a) * spd, Math.sin(a) * spd,
        c, 0.32 + Math.random() * 0.26, 0.8 + Math.random() * 0.55,
      );
    }
  }

  // 收尾计时：在 rootDur 前 230ms 启动回缩，结束时正好全部清完
  timers.push(scene.time.delayedCall(killDelay, retract));

  function retract(): void {
    if (done || retracting) return;
    retracting = true;
    for (const t of timers) t.remove(false);
    timers.length = 0;
    // 停掉所有补间后只留回缩段（含 scaleY 与 alpha，其余属性不动）
    for (const p of parts) scene.tweens.killTweensOf(p);
    for (const img of briars) {
      scene.tweens.add({
        targets: img, scaleY: img.scaleY * 0.2, alpha: 0, y: img.y + 5,
        duration: 230, ease: 'Sine.easeIn',
      });
    }
    const fadeOthers = parts.filter((p) => !briars.includes(p as Phaser.GameObjects.Image));
    scene.tweens.add({
      targets: fadeOthers, alpha: 0, duration: 230, ease: 'Sine.easeIn',
      onComplete: () => destroy(),
    });
  }

  function onSceneShutdown(): void {
    destroy();
  }
  scene.events.once('shutdown', onSceneShutdown);

  function destroy(): void {
    if (done) return;
    done = true;
    for (const t of timers) t.remove(false);
    timers.length = 0;
    scene.events.off('shutdown', onSceneShutdown);
    for (const p of parts) {
      scene.tweens.killTweensOf(p);
      if (p.active) p.destroy();
    }
    parts.length = 0;
    briars.length = 0;
  }

  return {
    bind(bx: number, by: number, radius: number): void {
      if (done || retracting) return;
      const rEff = Math.max(15, radius);
      const tiers = rEff >= 22 ? 3 : 2;
      for (let t = 0; t < tiers; t++) {
        if (coilCount >= MAX_BOUND_ENEMIES * 3) break;
        coilCount++;
        const f = tiers === 3 ? [0.96, 0.86, 0.74][t] : [0.95, 0.78][t];
        const baseS = ((rEff * 2.3) / THORN_DESIGN.coilW) * f / ss;
        const offY = -rEff * (tiers === 3 ? 0.16 + t * 0.46 : 0.24 + t * 0.68);
        const tilt = (t % 2 === 0 ? -1 : 1) * (13 + Math.random() * 6);
        const coil = scene.add.image(bx, by + offY, coilTex)
          .setDepth(WORLD_DEPTH.WOOD_VINE)
          .setAngle(tilt + 90) // 从斜甩状态勒紧到倾斜环角
          .setScale(baseS * 1.5)
          .setAlpha(0);
        parts.push(coil);
        scene.tweens.add({ targets: coil, alpha: 0.96 * FIELD_BRIGHTNESS_MUL, duration: 75 });
        scene.tweens.add({
          targets: coil, scaleX: baseS, scaleY: baseS, angle: tilt,
          duration: 150, ease: 'Back.easeOut',
        });
      }
    },
    destroy,
  };
}
