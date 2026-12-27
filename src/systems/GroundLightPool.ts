/**
 * 局部地面光照池（局部光照遮罩）—— 让重爆发法术「照亮脚下的地面」，而不是浮在纸上的贴纸。
 *
 * 设计边界（美术品质诊断 §1 方案 B 窄范围版）：
 * - 白名单窄触发：只挂九霄雷引落雷（strike）、烈焰爆裂（火属性 aoe）、巨门暗爆（mark 暗门塌缩）；
 *   持续场域与全法术不挂，避免地面常亮降低预警圈对比度；
 * - 纯地面层：scrollFactor(1) 世界坐标，depth = 0.055（环境暗纱 battleDim 0.05 之上、墨渍 0.06 之下，
 *   让墨渍 MULTIPLY 最后压在暖光上：墨在暖光里仍是黑墨；天劫朱罩 0.08 / GROUND_AURA 1 之下），ADD 暖光不洗白角色；
 * - 全预分配：固定 12 槽 Image 池，静态烘焙 3 张径向光斑（bakeCanvasTexture 128×128），
 *   运行期只改 position / scale / alpha，零烘焙、零 tween，update(dt) 手动积分；
 *   暂停与 hitstop 时随 GameScene.update 一起冻结（hitstop 停顿时光斑凝在冲击帧，正好增强落点感）。
 */
import Phaser from 'phaser';
import { bakeCanvasTexture } from '../utils/artCache';

export type GroundLightKind = 'thunder' | 'fire' | 'dark';

export const GROUND_LIGHT_TUNING = {
  poolSize: 12,
  depth: 0.055,
  ySquash: 0.88,
  riseRatio: 0.2,          // 前 20% 时间升到峰值亮度
  specs: {
    thunder: { life: 0.45, peakAlpha: 0.17, scaleMin: 0.86, scaleMax: 1.06, minD: 150, maxD: 340, radiusMul: 2.2 },
    fire:    { life: 0.52, peakAlpha: 0.16, scaleMin: 0.85, scaleMax: 1.08, minD: 160, maxD: 480, radiusMul: 2.15 },
    dark:    { life: 0.60, peakAlpha: 0.18, scaleMin: 0.80, scaleMax: 1.10, minD: 170, maxD: 480, radiusMul: 2.3 },
  },
} as const;

const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));

/** 光斑亮度包络：快起（前 20%）慢落（后 80% 幂次衰减），age ≥ life 精确为 0 */
export function sampleGroundLight(age: number, life: number, peakAlpha: number): { alpha: number; scaleK: number } {
  if (age >= life || life <= 0) return { alpha: 0, scaleK: 1 };
  const u = clamp01(age / life);
  const rise = 0.2;
  let env: number;
  if (u < rise) {
    const t = u / rise;
    env = t * t * (3 - 2 * t);
  } else {
    const t = (u - rise) / (1 - rise);
    env = Math.pow(1 - t, 1.65);
  }
  // 光晕外扩： easeOutCubic 由 0 走到 1
  const grow = 1 - Math.pow(1 - u, 3);
  return { alpha: peakAlpha * env, scaleK: grow };
}

/** 径向光斑纯函数：中心实、平方级衰减羽化，四边与四角 alpha 严格为 0 */
export function drawGroundLight(ctx: CanvasRenderingContext2D, w: number, h: number, kind: GroundLightKind): void {
  ctx.clearRect(0, 0, w, h);
  const cx = w * 0.5, cy = h * 0.5, R = w * 0.5;
  // 光色：蓝分量刻意压低，ADD 到宣纸上呈暖琥珀而不烧白；dark 用幽冥冷青贴合暗门冷光
  const rgb = kind === 'thunder' ? '255,198,96' : kind === 'fire' ? '255,158,42' : '110,200,220';
  const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, R);
  // 按幂次曲线 (1-t)^2.4 取 10 级密集色标：外圈柔散无分段硬边，圆盘感消掉
  for (let i = 0; i <= 10; i++) {
    const t = i / 10;
    const a = Math.pow(1 - t, 2.4);
    g.addColorStop(t, `rgba(${rgb},${a.toFixed(4)})`);
  }
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
}

interface LightSlot {
  img: Phaser.GameObjects.Image;
  age: number;
  life: number;
  peakAlpha: number;
  baseScale: number;
  kind: GroundLightKind;
}

export class GroundLightPool {
  private slots: LightSlot[] = [];
  private cursor = 0;
  private destroyed = false;
  private readonly keys: Record<GroundLightKind, string>;

  constructor(private readonly scene: Phaser.Scene) {
    // bakeCanvasTexture 返回带 'art/' 前缀的真实 key，必须接返回值
    this.keys = {
      thunder: bakeCanvasTexture(scene, 'fx/ground-light-thunder-v1', 128, 128, (ctx, w, h) => drawGroundLight(ctx, w, h, 'thunder')),
      fire: bakeCanvasTexture(scene, 'fx/ground-light-fire-v1', 128, 128, (ctx, w, h) => drawGroundLight(ctx, w, h, 'fire')),
      dark: bakeCanvasTexture(scene, 'fx/ground-light-dark-v1', 128, 128, (ctx, w, h) => drawGroundLight(ctx, w, h, 'dark')),
    };
    for (let i = 0; i < GROUND_LIGHT_TUNING.poolSize; i++) {
      const img = scene.add.image(0, 0, this.keys.fire)
        .setBlendMode(Phaser.BlendModes.ADD)
        .setDepth(GROUND_LIGHT_TUNING.depth)
        .setAlpha(0)
        .setVisible(false);
      this.slots.push({ img, age: 1, life: 1, peakAlpha: 0, baseScale: 1, kind: 'fire' });
    }
  }

  spawn(x: number, y: number, kind: GroundLightKind, radiusPx: number): void {
    if (this.destroyed || !Number.isFinite(x) || !Number.isFinite(y)) return;
    const spec = GROUND_LIGHT_TUNING.specs[kind];
    // 优先找空闲槽；全满再环覆盖最老的一槽，避免频繁连发时挤掉刚亮起的光
    let slot: LightSlot | null = null;
    for (let n = 0; n < this.slots.length; n++) {
      const idx = (this.cursor + n) % this.slots.length;
      if (this.slots[idx].age >= this.slots[idx].life) {
        slot = this.slots[idx];
        this.cursor = (idx + 1) % this.slots.length;
        break;
      }
    }
    if (!slot) {
      slot = this.slots[this.cursor];
      this.cursor = (this.cursor + 1) % this.slots.length;
    }

    const d = Math.max(spec.minD, Math.min(spec.maxD, radiusPx * spec.radiusMul));
    slot.age = 0;
    slot.kind = kind;
    slot.life = spec.life;
    slot.peakAlpha = spec.peakAlpha;
    // 纹理半径 R=w/2=64，光斑主亮区在半径 0.45R 内，按直径 d 铺满时视觉亮核约 0.45d，符合光斑自然衰减
    slot.baseScale = d / 128;
    slot.img.setTexture(this.keys[kind])
      .setPosition(x, y)
      .setScale(slot.baseScale * spec.scaleMin, slot.baseScale * spec.scaleMin * GROUND_LIGHT_TUNING.ySquash)
      .setAlpha(0)
      .setVisible(true);
  }

  update(dt: number): void {
    if (this.destroyed || dt <= 0) return;
    for (const s of this.slots) {
      if (s.age >= s.life) continue;
      s.age += dt;
      if (s.age >= s.life) {
        s.img.setVisible(false).setAlpha(0);
        continue;
      }
      const spec = GROUND_LIGHT_TUNING.specs[s.kind];
      const k = sampleGroundLight(s.age, s.life, s.peakAlpha);
      const scaleMul = spec.scaleMin + (spec.scaleMax - spec.scaleMin) * k.scaleK;
      s.img.setScale(s.baseScale * scaleMul, s.baseScale * scaleMul * GROUND_LIGHT_TUNING.ySquash)
        .setAlpha(k.alpha);
    }
  }

  /** 诊断用：当前可见光斑数 */
  getVisibleCount(): number {
    let n = 0;
    for (const s of this.slots) if (s.img.visible) n++;
    return n;
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    for (const s of this.slots) s.img.destroy();
    this.slots = [];
  }
}
