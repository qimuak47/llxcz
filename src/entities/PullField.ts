/**
 * 沧溟引潮（原名「聚引场」，设计文档 C3）· 牵引场域 + 持续水行伤害 + 净化。
 *
 * 它的机制格子是**改变敌人的位置**：把散开的怪潮收成一坨，于是下一次范围法术 /
 * 一次五行反应能覆盖的目标数直接翻倍。DPS 只是「站在场里要付的代价」，
 * 每秒 0.5 系数（见 `SpellDef.damageMul`），不喧宾夺主。
 *
 * 牵引公式与 `FireVortex` 同源（径向 + 切向），但参数方向相反：
 *   · 漩涡要"卷" —— 切向倍率 1.5，敌人绕着走；
 *   · 沧溟引潮要"聚" —— 切向倍率 0.35，敌人基本是直线被吸进去，且拉力更强。
 *
 * 伤害按 `PULL_FIELD.damageTick` 结算而不是每帧（0.2 → 1 秒 / 跳）：
 * 进场后满 1 秒结算第一跳、之后每秒一跳；走出去的解掉。
 * 每帧结算则会把「每秒倍率」变成「每帧倍率」。
 * **不走 `onEnemyHit`、不挂五行印记** —— 5 Hz 的场域挂印记会让玩家白嫖满屏反应。
 *
 * 净化（驱散一层 debuff）是**基础机制**，间隔随叠加层数缩短（4 → 0.5 秒），
 * 由场景统一判定「玩家是否站在自己的场里」，场域自己只携带那个间隔。
 *
 * 性能约定：贴图烘焙一次 + 只改 rotation；逐帧只重绘 8 条吸入流线。
 */
import Phaser from 'phaser';
import { WORLD_DEPTH } from '../utils/depth';
import { bakeArt } from '../utils/artCache';
import { EmitParticleFn } from '../utils/fx';
import { PULL_FIELD, FIELD_BRIGHTNESS_MUL } from '../systems/SpellConstants';

/** 画布边长 / 有效半径 */
const ART_SIZE = 256;
const ART_R = 118;

/** 配色：水行深青，比火焰漩涡的蓝更冷一档，避免被读成"水漩涡" */
const FIELD_DEEP = 0x123c5a;
const FIELD_BODY = 0x2f7fa8;
const FIELD_EDGE = 0x9fe4ff;

/** 被牵引目标的形状（Enemy / ArenaEnemy 都满足） */
export interface PullTarget {
  x: number;
  y: number;
  /** 牵引比例：神之手与老祖压到 0.3（质量大，只被轻微拖拽），缺省 1 */
  pullScale?: number;
  applyKnockback?(vx: number, vy: number): void;
}

/**
 * 单次 tick 的伤害落地，由场景提供：两场景的敌人类型、五行乘算与击杀回调不同。
 * 场域只决定「谁在范围内 / 该扣多少」，不碰实体内部状态。
 */
export type PullDamageFn = (target: PullTarget, amount: number, field: PullField) => void;

function fieldTexture(scene: Phaser.Scene): string {
  return bakeArt(scene, 'water/pull/field', ART_SIZE, (g, cx, cy) => {
    // 场体：由内向外叠（中心深、边缘淡），读作"一口被压下去的井"
    for (let i = 1; i <= 10; i++) {
      g.fillStyle(FIELD_DEEP, 0.05);
      g.fillCircle(cx, cy, ART_R * (i / 10));
    }
    g.fillStyle(FIELD_BODY, 0.06);
    g.fillCircle(cx, cy, ART_R * 0.62);
    // 井心：最深的一点，交代"东西被拉到这里"
    g.fillStyle(0x081f2e, 0.22);
    g.fillCircle(cx, cy, ART_R * 0.16);
    // 边：两道冷色圈压住硬边
    g.lineStyle(2.6, FIELD_BODY, 0.55);
    g.strokeCircle(cx, cy, ART_R);
    g.lineStyle(1.2, FIELD_EDGE, 0.45);
    g.strokeCircle(cx, cy, ART_R - 7);
  });
}

function ringTexture(scene: Phaser.Scene): string {
  return bakeArt(scene, 'water/pull/ring', ART_SIZE, (g, cx, cy) => {
    // 外圈刻度：长短交替，全部朝内 —— 指向性是"引潮"唯一的视觉线索
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      const long = i % 3 === 0;
      const rOut = ART_R - 4;
      const rIn = ART_R - (long ? 24 : 13);
      g.lineStyle(long ? 2.2 : 1.3, long ? FIELD_EDGE : FIELD_BODY, long ? 0.6 : 0.42);
      g.lineBetween(cx + Math.cos(a) * rIn, cy + Math.sin(a) * rIn,
        cx + Math.cos(a) * rOut, cy + Math.sin(a) * rOut);
      // 尖端再补一个朝内的小箭头（两道斜线），缩图后仍能看出"往里收"
      if (long) {
        g.lineStyle(1.6, FIELD_EDGE, 0.5);
        g.lineBetween(cx + Math.cos(a) * rIn, cy + Math.sin(a) * rIn,
          cx + Math.cos(a + 0.07) * (rIn - 7), cy + Math.sin(a + 0.07) * (rIn - 7));
        g.lineBetween(cx + Math.cos(a) * rIn, cy + Math.sin(a) * rIn,
          cx + Math.cos(a - 0.07) * (rIn - 7), cy + Math.sin(a - 0.07) * (rIn - 7));
      }
    }
    // 内圈虚线环
    for (let i = 0; i < 36; i++) {
      const a = (i / 36) * Math.PI * 2;
      if (i % 2 === 0) continue;
      g.lineStyle(1.4, FIELD_BODY, 0.35);
      g.lineBetween(cx + Math.cos(a) * (ART_R * 0.56), cy + Math.sin(a) * (ART_R * 0.56),
        cx + Math.cos(a) * (ART_R * 0.62), cy + Math.sin(a) * (ART_R * 0.62));
    }
  });
}

/** 一道沧溟引潮 */
export class PullField {
  public active = true;
  public readonly x: number;
  public readonly y: number;
  public readonly radius: number;
  /**
   * 净化间隔（秒）：基础机制，站在场上时每隔这么久驱散一层 debuff。
   * 随叠加层数缩短（4 − 0.5 × (层数−1)），由 `planSpell` 下发 ——
   * 场域自己不知道玩家在哪，也不该知道「debuff 是什么」。
   */
  public readonly dispelInterval: number;
  /** 法术身份：每秒伤害归到「沧溟引潮」名下，由生成方赋值 */
  public sourceKey: string | null = null;
  public sourceLabel: string | null = null;

  private readonly scene: Phaser.Scene;
  private readonly disc: Phaser.GameObjects.Image;
  private readonly ring: Phaser.GameObjects.Image;
  private readonly gfx: Phaser.GameObjects.Graphics;
  private readonly emit: EmitParticleFn | null;
  private readonly pull: number;
  private readonly tangentMul: number;
  private readonly dps: number;
  private readonly onDamage: PullDamageFn;

  private life: number;
  private readonly maxLife: number;
  private age = 0;
  private spin = 0;
  private emberAcc = 0;
  /** 距下次伤害结算的累计时间 */
  private damageAcc = 0;

  constructor(
    scene: Phaser.Scene, x: number, y: number,
    radius: number, duration: number, pull: number, tangentMul: number,
    emit: EmitParticleFn | null,
    dps: number, dispelInterval: number, onDamage: PullDamageFn,
  ) {
    this.scene = scene;
    this.x = x;
    this.y = y;
    this.radius = radius;
    this.dispelInterval = dispelInterval;
    this.life = duration;
    this.maxLife = duration;
    this.pull = pull;
    this.tangentMul = tangentMul;
    this.emit = emit;
    this.dps = dps;
    this.onDamage = onDamage;

    const scale = (radius * 2) / (ART_R * 2);
    this.disc = scene.add.image(x, y, fieldTexture(scene))
      .setDepth(WORLD_DEPTH.GROUND_AURA + 0.3)
      .setScale(scale * 0.8)
      .setAlpha(0);
    this.ring = scene.add.image(x, y, ringTexture(scene))
      .setDepth(WORLD_DEPTH.GROUND_AURA + 0.4)
      .setScale(scale * 0.9)
      .setAlpha(0);

    // 只补间缩放：alpha 交给 update() 统一按 age / life 算。
    // 两处都写 alpha 会互相覆盖 —— 补间还没跑完，update 就把 alpha 拉满了。
    scene.tweens.add({
      targets: [this.disc, this.ring],
      scaleX: scale,
      scaleY: scale,
      duration: 220,
      ease: 'Cubic.easeOut',
    });

    this.gfx = scene.add.graphics().setDepth(WORLD_DEPTH.FX);
  }

  /**
   * 推进寿命、牵引与伤害结算，全走 `dt`。
   * `targets` 由场景每帧传入（与冰面共用同一份敌人快照，不重复收集）。
   */
  update(dt: number, targets: readonly PullTarget[]): void {
    if (!this.active) return;
    this.life -= dt;
    if (this.life <= 0) {
      this.fadeOut();
      return;
    }
    this.age += dt;
    this.spin += dt * 1.9;

    // 淡入 0.18s / 尾段 0.4s 淡出
    const inMul = Math.min(1, this.age / 0.18);
    const outMul = this.life < 0.4 ? this.life / 0.4 : 1;
    const fade = inMul * outMul * FIELD_BRIGHTNESS_MUL;
    this.disc.setAlpha(fade * 0.95);
    this.ring.setAlpha(fade * (0.8 + 0.2 * Math.sin(this.age * 3.4)));
    this.ring.setRotation(this.spin * 0.55);

    // 吸入流线：从外缘向中心收（唯一逐帧重绘的部分）
    this.gfx.clear();
    for (let i = 0; i < 8; i++) {
      const t = (this.age * 0.7 + i / 8) % 1;
      const a = this.spin * 0.3 + i * 0.785;
      const r0 = this.radius * (0.92 - 0.72 * t);
      const r1 = r0 * 0.86;
      const w = 2.6 * (1 - t) + 0.5;
      this.gfx.lineStyle(w, i % 2 === 0 ? FIELD_EDGE : FIELD_BODY, fade * (0.16 + 0.5 * t));
      this.gfx.beginPath();
      this.gfx.moveTo(this.x + Math.cos(a) * r0, this.y + Math.sin(a) * r0);
      this.gfx.lineTo(this.x + Math.cos(a + 0.1) * r1, this.y + Math.sin(a + 0.1) * r1);
      this.gfx.strokePath();
    }

    // 牵引每帧结算（施加的是击退速度，与伤害的 tick 节奏无关）
    this.applyPull(targets);
    // 伤害按固定 tick（每秒一跳）：掉帧时补齐欠下的 tick，但每帧最多补 3 次，
    // 避免长时间卡顿后一次性把整段寿命的伤害全打出去。
    if (this.dps > 0) {
      this.damageAcc += dt;
      let ticks = 0;
      while (this.damageAcc >= PULL_FIELD.damageTick && ticks < 3) {
        this.damageAcc -= PULL_FIELD.damageTick;
        this.applyDamageTick(targets);
        ticks++;
      }
      if (ticks >= 3) this.damageAcc = 0;
    }

    this.emitAmbient(dt, fade);
  }

  /** 把范围内目标拉向场心（径向 + 切向），不造成伤害 */
  private applyPull(enemies: readonly PullTarget[]): void {
    const range = this.radius;
    const r2 = range * range;
    for (const e of enemies) {
      const dx = this.x - e.x;
      const dy = this.y - e.y;
      const d2 = dx * dx + dy * dy;
      if (d2 > r2 || d2 < 1) continue;
      const dist = Math.sqrt(d2);
      // 离中心越近拉得越狠：边缘几乎不拽，避免把整屏都拖住
      // pullScale 与火焰漩涡同口径：神之手 / 老祖只按 0.3 倍被拖拽
      const force = this.pull * (1 - dist / range) * (e.pullScale ?? 1);
      const nx = dx / dist;
      const ny = dy / dist;
      // 切向 = 径向逆时针 90°；倍率小，读作"被吸进去"而不是"绕圈"
      e.applyKnockback?.(
        nx * force - ny * force * this.tangentMul,
        ny * force + nx * force * this.tangentMul,
      );
    }
  }

  /** 一次 tick 的水行伤害：金额 = 每秒 dps × tick 间隔，落地交给场景 */
  private applyDamageTick(enemies: readonly PullTarget[]): void {
    const amount = this.dps * PULL_FIELD.damageTick;
    const r2 = this.radius * this.radius;
    for (const e of enemies) {
      const dx = e.x - this.x;
      const dy = e.y - this.y;
      if (dx * dx + dy * dy > r2) continue;
      // 把场域自己传回去：伤害落账要读它携带的法术身份（明细归项）
      this.onDamage(e, amount, this);
    }
  }

  private emitAmbient(dt: number, fade: number): void {
    if (!this.emit) return;
    this.emberAcc += dt;
    while (this.emberAcc >= 0.12) {
      this.emberAcc -= 0.12;
      const a = Math.random() * Math.PI * 2;
      const r = this.radius * (0.7 + Math.random() * 0.28);
      // 速度指向中心：粒子本身就是"被吸进去"的读感来源
      const spd = 120 + Math.random() * 90;
      this.emit(
        this.x + Math.cos(a) * r, this.y + Math.sin(a) * r,
        -Math.cos(a) * spd, -Math.sin(a) * spd,
        FIELD_EDGE, 0.35 + Math.random() * 0.2, 0.9 * fade, false, 0.7,
      );
    }
  }

  private fadeOut(): void {
    if (!this.active) return;
    this.active = false;
    const targets = [this.disc, this.ring];
    this.gfx.destroy();
    this.scene.tweens.add({
      targets,
      alpha: 0,
      duration: Math.min(300, this.maxLife * 1000),
      ease: 'Sine.easeIn',
      onComplete: () => {
        for (const t of targets) if (t.active) t.destroy();
      },
    });
  }

  destroy(): void {
    this.active = false;
    if (this.gfx.active) this.gfx.destroy();
    if (this.disc.active) this.disc.destroy();
    if (this.ring.active) this.ring.destroy();
  }
}
