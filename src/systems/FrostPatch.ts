/**
 * 残影寒潭 · 冰面场域。
 *
 * 为什么单独成实体而不是「生成时扫一次敌人」：
 * 冰面要能被**后来走进来**的敌人踩到，也要在敌人走出去之后让他恢复速度。
 * 一次性结算会把「地面在持续起作用」这件事抹掉，玩家看到的是
 * 「怪物穿过一片冰，但完全没被减速」。
 *
 * 性能约定：
 *   - 贴图走 bakeArt 全局缓存，同一种外观只烘焙一次；
 *   - 每个冰面只有 1 个 Image，没有逐帧重绘；
 *   - 加减速按 `FROST_TRAIL.patchTick` 结算（5 Hz），不是每帧；
 *   - 同屏数量由调用方按 `FROST_TRAIL.maxPatches` 截断（见 pushFrostPatch）。
 */
import Phaser from 'phaser';
import { WORLD_DEPTH } from '../utils/depth';
import { bakeArt } from '../utils/artCache';
import { FROST_TRAIL, FIELD_BRIGHTNESS_MUL } from './SpellConstants';

/** 冰面判定的目标形状（Enemy / ArenaEnemy 都满足） */
export interface FrostTarget {
  x: number;
  y: number;
  applySlow?(mul: number, duration: number): void;
}

/** 冰面画布边长 */
const ART_SIZE = 160;
/** 画布内冰盘的有效半径 */
const ART_R = 72;

/** 冰面配色：暗边 / 冰体 / 高光 / 裂纹 */
const ICE_DARK = 0x5f8fa6;
const ICE_BODY = 0x9fc9dc;
const ICE_LIGHT = 0xe4f6ff;

function frostTexture(scene: Phaser.Scene): string {
  return bakeArt(scene, 'water/frost/patch', ART_SIZE, (g, cx, cy) => {
    // 冰盘：由外向内叠加（Graphics 没有径向渐变，靠多层低 alpha 圆叠出衰减）
    for (let i = 8; i >= 1; i--) {
      g.fillStyle(ICE_BODY, 0.035);
      g.fillCircle(cx, cy, ART_R * (i / 8));
    }
    // 中心更亮：冰面结得最厚的地方
    g.fillStyle(ICE_LIGHT, 0.12);
    g.fillCircle(cx, cy, ART_R * 0.42);
    g.fillStyle(ICE_LIGHT, 0.1);
    g.fillCircle(cx, cy, ART_R * 0.22);

    // 边缘：两道冷色圈压住"一张蓝纸"的读感
    g.lineStyle(2.5, ICE_DARK, 0.5);
    g.strokeCircle(cx, cy, ART_R);
    g.lineStyle(1.2, ICE_LIGHT, 0.55);
    g.strokeCircle(cx, cy, ART_R - 5);

    // 裂纹：从中心放射的折线，末端分叉，交代"这是冰不是水"
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.32;
      const len = ART_R * (0.55 + (i % 3) * 0.14);
      const p1x = cx + Math.cos(a) * len * 0.45;
      const p1y = cy + Math.sin(a) * len * 0.45;
      const p2x = cx + Math.cos(a + 0.16) * len;
      const p2y = cy + Math.sin(a + 0.16) * len;
      g.lineStyle(i % 2 === 0 ? 1.8 : 1.2, ICE_LIGHT, 0.6);
      g.beginPath();
      g.moveTo(cx, cy);
      g.lineTo(p1x, p1y);
      g.lineTo(p2x, p2y);
      g.strokePath();
      // 末端分叉
      g.lineStyle(1, ICE_LIGHT, 0.4);
      g.lineBetween(p2x, p2y, p2x + Math.cos(a - 0.7) * 9, p2y + Math.sin(a - 0.7) * 9);
    }

    // 霜点：几粒高光，让冰面在宣纸底上有"颗粒感"
    g.fillStyle(0xffffff, 0.75);
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2 + 0.9;
      const r = ART_R * (0.28 + ((i * 37) % 60) / 100);
      g.fillCircle(cx + Math.cos(a) * r, cy + Math.sin(a) * r, 1.6);
    }
  });
}

/**
 * 一块冰面。
 *
 * 寿命走调用方传入的 `update(dt, targets)`，不用 `delayedCall` ——
 * 项目约定：游戏逻辑的时间推进一律走 dt，否则掉帧时冰面的存在时长与
 * 减速的刷新节奏会脱钩（冰已经化了，敌人却还在减速）。
 */
export class FrostPatch {
  public readonly x: number;
  public readonly y: number;
  public readonly radius: number;
  public active = true;
  private readonly slowMul: number;
  /**
   * 融化时的霜爆参数。由施法效果随对象带下来：冰面存活 3 秒，
   * 期间玩家可能升级或换装，融化时回查当前法术会让伤害漂移。
   */
  public readonly damage: number;
  public readonly evolved: boolean;
  public readonly spellId?: string;
  public readonly spellName?: string;
  /** 融化结算只走一次（自然到期与被淘汰可能在同一帧撞上） */
  public melted = false;
  private readonly img: Phaser.GameObjects.Image;
  private life: number;
  private readonly maxLife: number;
  /** 距下次减速结算的剩余时间 */
  private tickAcc = 0;

  constructor(
    scene: Phaser.Scene, x: number, y: number,
    radius: number, duration: number, slowMul: number,
    damage: number, evolved = false, spellId?: string, spellName?: string,
  ) {
    this.x = x;
    this.y = y;
    this.radius = radius;
    this.slowMul = slowMul;
    this.damage = damage;
    this.evolved = evolved;
    this.spellId = spellId;
    this.spellName = spellName;
    this.life = duration;
    this.maxLife = duration;

    const scale = (radius * 2) / (ART_R * 2);
    this.img = scene.add.image(x, y, frostTexture(scene))
      .setDepth(WORLD_DEPTH.GROUND_AURA + 0.1)
      .setScale(scale * 0.82)
      .setAlpha(0);
    // 落冰：快速铺开（Back 回弹给出"结冰膨胀"的读感）
    scene.tweens.add({
      targets: this.img,
      alpha: FIELD_BRIGHTNESS_MUL,
      scaleX: scale,
      scaleY: scale,
      duration: 180,
      ease: 'Back.easeOut',
    });
    // 起手就先结算一次，踩进去立刻有减速
    this.tickAcc = 0;
  }

  /** 推进寿命；到期自行淡出并销毁 */
  update(dt: number, targets: readonly FrostTarget[]): void {
    if (!this.active) return;
    this.life -= dt;
    if (this.life <= 0) {
      this.fadeOut();
      return;
    }

    // 尾段淡出：按剩余寿命提前给视觉提示，避免"冰面突然消失"
    if (this.life < 0.45) {
      this.img.setAlpha(Math.max(0, this.life / 0.45) * FIELD_BRIGHTNESS_MUL);
    }

    this.tickAcc += dt;
    if (this.tickAcc < FROST_TRAIL.patchTick) return;
    this.tickAcc = 0;
    this.applyTo(targets);
  }

  /** 对范围内目标施加减速（减速时长略长于 tick 间隔，走出冰面后仍会拖一小段） */
  private applyTo(targets: readonly FrostTarget[]): void {
    const r2 = this.radius * this.radius;
    // 减速时长写 tick 的 1.2 倍：留一点余量，避免 5Hz 结算产生"一顿一顿"的减速
    const dur = FROST_TRAIL.patchTick * 1.2;
    for (const t of targets) {
      const dx = t.x - this.x;
      const dy = t.y - this.y;
      if (dx * dx + dy * dy > r2) continue;
      t.applySlow?.(this.slowMul, dur);
    }
  }

  private fadeOut(): void {
    if (!this.active) return;
    this.active = false;
    const img = this.img;
    const scene = img.scene;
    scene.tweens.add({
      targets: img,
      alpha: 0,
      duration: Math.min(320, this.maxLife * 1000),
      ease: 'Sine.easeIn',
      onComplete: () => img.destroy(),
    });
  }

  destroy(): void {
    this.active = false;
    // 场景 shutdown 会先销毁显示对象，这里必须判 active，否则重复 destroy 会抛错
    if (this.img.active) this.img.destroy();
  }
}
