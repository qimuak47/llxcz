/**
 * GodHandFireFx —— 神之手火行「拟真火焰扩散环」的运行时池。
 *
 * 表现由 `FireRingArt` 纯函数给出（三层反向错转火浪环 + 30 簇火舌前锋 + 暖墨烟团 + 火星 + 起手闪光 + 地面焦痕），
 * 本类只负责：
 *   · 启动时用 `bakeCanvasTexture`（2× 超采样）各烘一次纹理 —— 需要真渐变，不能用 `bakeArt`；
 *   · 固定 4 组并发槽位预分配 Image，运行期只改 position / scale / alpha / rotation / visible，
 *     零 tween、零逐帧烘焙、零运行时分配；
 *   · `update(dt)` 由 `GameScene.update` 驱动（暂停与 hitstop 自动冻结），`shutdown` 调 `destroy()`。
 *
 * 纹理统一 2× 超采样：`img.setScale` 里显式除以 SS（不使用 setDisplaySize，避免两个缩放来源混用）。
 * 返回贴图 key 一律取 `bakeCanvasTexture` 的返回值（带 `art/` 前缀），绝不自拼 key。
 */
import Phaser from 'phaser';
import { bakeCanvasTexture } from '../utils/artCache';
import { WORLD_DEPTH } from '../utils/depth';
import {
  FIRE_RING_ART_VERSION, FIRE_RING_TEX_SIZE, FLAME_TONGUE_W, FLAME_TONGUE_H,
  FIRE_RING_TUNING, makeTongueSeeds, makeSmokeSeeds, makeSparkSeeds,
  sampleRingBand, sampleTongue, sampleSmoke, sampleSpark, TongueSeed, SmokeSeed, SparkSeed,
  drawFireRingBand, drawFlameTongue, drawSoftSmoke, drawEmber, drawBlastFlash, drawScorchRing,
} from './FireRingArt';

const SS = 2;
/** 火舌贴图锚点：舌根贴在火锋上，scaleY 向外伸长火舌尖 */
const TONGUE_ORIGIN_Y = 0.85;

const FLASH_LIFE = 0.22;
const SCORCH_LIFE = FIRE_RING_TUNING.slotLife;

interface FireRingSlot {
  active: boolean;
  age: number;
  x: number;
  y: number;
  range: number;
  /** 本次槽位使用的火舌种子（池预分配，spawn 不重新分配数组） */
  tongueSeeds: TongueSeed[];
  smokeSeeds: SmokeSeed[];
  sparkSeeds: SparkSeed[];
  scorch: Phaser.GameObjects.Image;
  bands: Phaser.GameObjects.Image[];
  tongues: Phaser.GameObjects.Image[];
  smokes: Phaser.GameObjects.Image[];
  sparks: Phaser.GameObjects.Image[];
  flash: Phaser.GameObjects.Image;
}

export interface GodHandFireFxHooks {
  /** 触发地面火光（复用 GroundLightPool 的暖色 ADD 光斑） */
  groundLight?: (x: number, y: number, radiusPx: number) => void;
}

export interface GodHandFireFxOptions {
  /** 并发槽位数（缺省 4，与神之手原池一致）；玩家烈焰爆裂用 6 槽 */
  maxSlots?: number;
}

export class GodHandFireFx {
  private scene: Phaser.Scene;
  private hooks: GodHandFireFxHooks;
  private slots: FireRingSlot[] = [];
  private readonly maxSlots: number;
  private bandKeys: string[];
  private tongueKeys: string[];
  private smokeKey: string;
  private sparkKey: string;
  private flashKey: string;
  private scorchKey: string;
  private destroyed = false;

  constructor(scene: Phaser.Scene, hooks: GodHandFireFxHooks = {}, options: GodHandFireFxOptions = {}) {
    this.scene = scene;
    this.hooks = hooks;
    this.maxSlots = Math.max(1, Math.floor(options.maxSlots ?? FIRE_RING_TUNING.maxSlots));
    const v = FIRE_RING_ART_VERSION;

    this.bandKeys = ([0, 1, 2] as const).map((variant) =>
      bakeCanvasTexture(scene, `fx/fire-ring-band-v${v}-${variant}`, FIRE_RING_TEX_SIZE * SS, FIRE_RING_TEX_SIZE * SS,
        (ctx, w, h) => drawFireRingBand(ctx, w, h, variant)),
    );
    this.tongueKeys = ([0, 1, 2, 3] as const).map((variant) =>
      bakeCanvasTexture(scene, `fx/fire-tongue-v${v}-${variant}`, FLAME_TONGUE_W * SS, FLAME_TONGUE_H * SS,
        (ctx, w, h) => drawFlameTongue(ctx, w, h, variant)),
    );
    this.smokeKey = bakeCanvasTexture(scene, `fx/fire-smoke-v${v}`, 128 * SS, 128 * SS, drawSoftSmoke);
    this.sparkKey = bakeCanvasTexture(scene, `fx/fire-ember-v${v}`, 32 * SS, 32 * SS, drawEmber);
    this.flashKey = bakeCanvasTexture(scene, `fx/fire-flash-v${v}`, 128 * SS, 128 * SS, drawBlastFlash);
    this.scorchKey = bakeCanvasTexture(scene, `fx/fire-scorch-v${v}`, FIRE_RING_TEX_SIZE * SS, FIRE_RING_TEX_SIZE * SS, drawScorchRing);

    // 主火环只用于模板种子（spawn 时洗牌一次角度偏移与变体），种子对象在构造期建好，之后复用
    const baseTongues = makeTongueSeeds();
    const baseSmokes = makeSmokeSeeds();
    const baseSparks = makeSparkSeeds();

    for (let s = 0; s < this.maxSlots; s++) {
      const addImg = (tex: string, depth: number, blend?: Phaser.BlendModes): Phaser.GameObjects.Image => {
        const img = scene.add.image(0, 0, tex).setDepth(depth).setVisible(false).setActive(false);
        if (blend !== undefined) img.setBlendMode(blend);
        return img;
      };

      const scorch = addImg(this.scorchKey, 0.085);
      // 深度排布：余烬烟环在最底（14.0），橙红翻卷层（14.1），亮金主火冠（14.2）；
      // 全部压在 WORLD_DEPTH.FX(15) 内，不占用更高层
      const bands = [
        addImg(this.bandKeys[2], WORLD_DEPTH.FX_LOW),
        addImg(this.bandKeys[1], WORLD_DEPTH.FX_LOW + 0.1),
        addImg(this.bandKeys[0], WORLD_DEPTH.FX_LOW + 0.2),
      ];
      const tongues = baseTongues.map((sd) => addImg(this.tongueKeys[sd.variant], WORLD_DEPTH.FX));
      tongues.forEach((t) => t.setOrigin(0.5, TONGUE_ORIGIN_Y));
      const smokes = baseSmokes.map(() => addImg(this.smokeKey, WORLD_DEPTH.FX + 0.5));
      const sparks = baseSparks.map(() => addImg(this.sparkKey, WORLD_DEPTH.FX_TOP, Phaser.BlendModes.ADD));
      const flash = addImg(this.flashKey, WORLD_DEPTH.FX_TOP, Phaser.BlendModes.ADD);

      // 每组槽位深拷贝一份种子数组（只在构造期发生一次），避免多槽并发共享被修改
      this.slots.push({
        active: false,
        age: 0,
        x: 0,
        y: 0,
        range: FIRE_RING_TUNING.range,
        tongueSeeds: baseTongues.map((t) => ({ ...t })),
        smokeSeeds: baseSmokes.map((m) => ({ ...m })),
        sparkSeeds: baseSparks.map((p) => ({ ...p })),
        scorch,
        bands,
        tongues,
        smokes,
        sparks,
        flash,
      });
    }
  }

  /**
   * 触发一次火焰扩散；range 默认取伤害判定半径 380（由调用方传入同一 fireRange）。
   * 非默认半径时，火舌尺寸、烟团位置/尺寸、火星扩散半径与起手闪光按 range/380 等比缩放，
   * 使小半径（如玩家烈焰爆裂 range≈225）的三层火环比例与神之手原环完全一致；range=380 时缩放系数恒为 1。
   */
  spawn(x: number, y: number, range: number = FIRE_RING_TUNING.range): void {
    if (this.destroyed || !Number.isFinite(x) || !Number.isFinite(y)) return;
    let slot = this.slots.find((s) => !s.active);
    if (!slot) {
      // 4 组同时占满（极端情况）：复用年龄最大的那一组
      slot = this.slots[0];
      for (const s of this.slots) if (s.age > slot.age) slot = s;
    }

    slot.active = true;
    slot.age = 0;
    slot.x = x;
    slot.y = y;
    slot.range = range;

    // 每次爆发给火舌种子一点新的相位扰动与变体分布（不新建数组，只改字段）
    const rot = Math.random() * Math.PI * 2;
    for (let i = 0; i < slot.tongueSeeds.length; i++) {
      const seed = slot.tongueSeeds[i];
      seed.angle = (i / slot.tongueSeeds.length) * Math.PI * 2 + rot + (Math.random() - 0.5) * 0.16;
      seed.birth = Math.random() * 0.34;
      seed.life = 0.44 + Math.random() * 0.42;
      if (seed.birth + seed.life > 1.32) seed.life = Math.max(0.22, 1.32 - seed.birth);
      seed.variant = Math.floor(Math.random() * 4) as 0 | 1 | 2 | 3;
      slot.tongues[i].setTexture(this.tongueKeys[seed.variant]).setOrigin(0.5, TONGUE_ORIGIN_Y);
    }
    for (const sd of slot.sparkSeeds) {
      sd.angle = Math.random() * Math.PI * 2;
      sd.birth = Math.random() * 0.22;
    }

    this.renderSlot(slot);
    // 地面暖色火光（沿用局部光照池，叠在地面暗纱之上，不洗白角色）
    this.hooks.groundLight?.(x, y, range);
  }

  update(dt: number): void {
    if (this.destroyed || dt <= 0) return;
    for (const s of this.slots) {
      if (!s.active) continue;
      s.age += dt;
      if (s.age >= FIRE_RING_TUNING.slotLife) {
        this.hideSlot(s);
        continue;
      }
      this.renderSlot(s);
    }
  }

  private renderSlot(s: FireRingSlot): void {
    const age = s.age;
    const sizeK = Math.max(0.15, s.range / FIRE_RING_TUNING.range);

    // 地面焦痕环：火锋推开后才淡入，之后缓慢褪去
    const scorchIn = Math.min(1, age / 0.32);
    const scorchOut = age < 1.1 ? 1 : Math.max(0, 1 - (age - 1.1) / (SCORCH_LIFE - 1.1));
    const scorchAlpha = 0.55 * scorchIn * scorchOut;
    if (scorchAlpha > 0.01) {
      const scorchScale = (s.range / 236) / SS;
      s.scorch.setVisible(true).setPosition(s.x, s.y).setScale(scorchScale).setAlpha(scorchAlpha);
    } else {
      s.scorch.setVisible(false);
    }

    // 三层火浪环（0=亮金主火冠, 1=橙红翻卷, 2=余烬烟环）
    for (let layer = 0; layer < 3; layer++) {
      const f = sampleRingBand(age, layer as 0 | 1 | 2, s.range);
      const img = s.bands[layer];
      if (f.alpha <= 0.004) {
        img.setVisible(false);
        continue;
      }
      img.setVisible(true)
        .setPosition(s.x, s.y)
        .setScale(f.scale / SS)
        .setRotation(f.rotation)
        .setAlpha(f.alpha);
    }

    // 火舌前锋
    for (let i = 0; i < s.tongues.length; i++) {
      const img = s.tongues[i];
      const f = sampleTongue(age, s.tongueSeeds[i], s.range);
      if (!f.visible || f.alpha <= 0.004) {
        img.setVisible(false);
        continue;
      }
      img.setVisible(true)
        .setPosition(s.x + Math.cos(s.tongueSeeds[i].angle) * f.r, s.y + Math.sin(s.tongueSeeds[i].angle) * f.r)
        .setScale(f.scaleX * sizeK / SS, f.scaleY * sizeK / SS)
        .setRotation(f.rotation)
        .setAlpha(Math.max(0, Math.min(1, f.alpha)));
    }

    // 暖墨烟团（位置随上飘偏移，不与旋转耦合）
    for (let i = 0; i < s.smokes.length; i++) {
      const img = s.smokes[i];
      const f = sampleSmoke(age, s.smokeSeeds[i]);
      if (!f.visible) {
        img.setVisible(false);
        continue;
      }
      img.setVisible(true)
        .setPosition(s.x + f.x * sizeK, s.y + f.y * sizeK)
        .setScale(f.scale * sizeK / SS)
        .setAlpha(f.alpha);
    }

    // 火星余烬（ADD 小尺寸）
    for (let i = 0; i < s.sparks.length; i++) {
      const img = s.sparks[i];
      const f = sampleSpark(age, s.sparkSeeds[i]);
      if (!f.visible) {
        img.setVisible(false);
        continue;
      }
      img.setVisible(true)
        .setPosition(s.x + f.x * sizeK, s.y + f.y * sizeK)
        .setScale(f.scale * sizeK / SS)
        .setAlpha(f.alpha);
    }

    // 起手中心爆燃闪光（0.22s 快速收掉）
    if (age < FLASH_LIFE) {
      const t = age / FLASH_LIFE;
      const diam = (220 + t * 200) * sizeK; // 直径按比例覆盖内圈爆燃区（range=380 时为 220→420px）
      s.flash.setVisible(true)
        .setPosition(s.x, s.y)
        .setScale(diam / (128 * SS))
        .setAlpha(Math.pow(1 - t, 1.6) * 0.75);
    } else {
      s.flash.setVisible(false);
    }
  }

  private hideSlot(s: FireRingSlot): void {
    s.active = false;
    s.scorch.setVisible(false).setActive(false);
    s.flash.setVisible(false).setActive(false);
    for (const g of s.bands) g.setVisible(false).setActive(false);
    for (const g of s.tongues) g.setVisible(false).setActive(false);
    for (const g of s.smokes) g.setVisible(false).setActive(false);
    for (const g of s.sparks) g.setVisible(false).setActive(false);
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    for (const s of this.slots) {
      this.hideSlot(s);
      s.scorch.destroy();
      s.flash.destroy();
      for (const g of s.bands) g.destroy();
      for (const g of s.tongues) g.destroy();
      for (const g of s.smokes) g.destroy();
      for (const g of s.sparks) g.destroy();
    }
    this.slots.length = 0;
  }
}
