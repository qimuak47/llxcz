/**
 * 天劫神使 - 天兵天将造型
 * 五行属性决定外形色调和远程攻击方式：
 * - 金：单把高伤飞剑（两次飞剑之间再补一对并排的长枪）
 * - 木：连续低伤高速自机狙绿色符箓
 * - 水：散弹低伤减速圆珠
 * - 火：近距慢速锥形高伤+持续燃烧
 * - 土：中距慢速石柱，1秒后破碎小范围碎裂伤害
 */
import Phaser from 'phaser';
import { COLORS } from '../utils/colors';
import { HIT_FLASH_TIME, HIT_FLASH_COOLDOWN, HIT_FLASH_ALPHA } from '../utils/hitFlash';
import { Element } from '../systems/ElementSystem';
import { DefenseSystem, IDefensible, ElementReductionSystem, DamageOptions, DESOLATION_DAMAGE_MUL } from '../systems/DefenseSystem';
import { damageStats, DOT_DETAIL_SLOT, DamageTargetClass } from '../systems/DamageStats';
import { envoyTrace, envoyTraceOn, traceStack } from '../utils/envoyTrace';
import { MarkState, createMarkState, tickMarks } from '../systems/MarkSystem';
import { addInkOutline, bakeCanvasTexture } from '../utils/artCache';
import { drawEnvoyArt, drawEnvoyHalo, envoyArtSize, envoyHaloSize, ENVOY_BAKE_SS } from './EnvoyArt';

import { WORLD_DEPTH } from '../utils/depth';
import {
  ENVOY_FIRE_COUNTER, ENVOY_WATER_SUMMON, ENVOY_FLAME_SPEED, ENVOY_EARTH_CRUSH,
  ENVOY_METAL_SPEAR, METAL_SPEAR_HALF_GAP,
  ENVOY_CONFIGS, ENVOY_DEFENSE, type EnvoyConfig,
  ENVOY_FIRE_BONUS_BASE, ENVOY_FIRE_BONUS_PER_LEVEL, envoyFireBonusRatio,
  LONE_WOLF, loneWolfDamageMultiplier, loneWolfIntervalMultiplier,
} from '../systems/EnvoyTuning';
/**
 * 五行神使的数值表与受击行为常量都在 `systems/EnvoyTuning`（无 Phaser 依赖）：
 * 验证脚本要能直接读到这些数字，不该在继承 Phaser 精灵的文件里正则源码。
 * 这里 re-export，场景侧照旧从 `entities/Envoy` 取。
 */
export {
  ENVOY_CONFIGS, ENVOY_DEFENSE, type EnvoyConfig, type EnvoyAttackType,
} from '../systems/EnvoyTuning';

/** 五行减伤率（仅对五行攻击生效，普通攻击不减伤） */
export const ENVOY_ELEMENT_REDUCTION = 0.25;

/** 金行残血增伤：半血 ×1.5，1/3 血 ×2 */
export const ENVOY_METAL_BERSERK = {
  halfHpRatio: 0.5,
  lowHpRatio: 1 / 3,
  halfHpMul: 1.5,
  lowHpMul: 2,
  /** 半血时攻击间隔缩短 30%（倍率 0.7） */
  halfHpIntervalMul: 0.7,
  /** 1/3 血时攻击间隔缩短 60%（倍率 0.4） */
  lowHpIntervalMul: 0.4,
} as const;

/**
 * 木行每秒回血比例（占最大生命）。
 * 2026-11-30：2% → 3%，配合攻击间隔 0.33 → 0.45 —— 输出窗口放宽，但窗口内
 * 它回得更凶，逼玩家在「压血」和「躲符箓」之间做取舍，而不是站着磨。
 */
export const ENVOY_WOOD_REGEN_RATIO = 0.03;
/** 木行重伤（grievous）时的回血倍率 */
export const ENVOY_WOOD_GRIEVOUS_REGEN_MUL = 0.2;

/** 受击行为的调参常量放在 Phaser-free 模块里（验证脚本要能直接读到） */
export {
  ENVOY_FIRE_COUNTER, ENVOY_WATER_SUMMON, ENVOY_WATER_RUST_CHANCE, ENVOY_FLAME_SPEED,
  ENVOY_EARTH_CRUSH, ENVOY_METAL_SPEAR, METAL_SPEAR_HALF_GAP, DEATH_STRIFE,
  ENVOY_FIRE_BONUS_BASE, ENVOY_FIRE_BONUS_PER_LEVEL, envoyFireBonusRatio,
  LONE_WOLF, loneWolfDamageMultiplier, loneWolfAttackSpeedMultiplier,
} from '../systems/EnvoyTuning';

/**
 * 图鉴 / 菜单用：取某元素神使的形象纹理。
 * 与局内共用同一份烘焙缓存（key 只含 element），不会重复占显存。
 */
export function envoyPreviewTexture(scene: Phaser.Scene, element: Element): string {
  const r = ENVOY_CONFIGS[element as Exclude<Element, 'none'>].radius;
  const size = envoyArtSize(r);
  return addInkOutline(
    scene,
    bakeCanvasTexture(scene, `elite/envoy-mw/${element}`, size, size,
      (ctx, w, h) => drawEnvoyArt(ctx, w / 2, h / 2, r, element)),
    1.4 * ENVOY_BAKE_SS,
  );
}

/**
 * 图鉴专用：把法相轮和本体**合成一张**。
 *
 * 局内两者是分开的（法相轮要 `setRotation`），但图鉴是静态的 —— 少了背后那圈轮，
 * 神使看起来就只是个"穿甲的人"，辨识度掉一半。
 */
export function envoyCodexTexture(scene: Phaser.Scene, element: Element): string {
  const r = ENVOY_CONFIGS[element as Exclude<Element, 'none'>].radius;
  const bodyKey = envoyPreviewTexture(scene, element);
  const hsSize = envoyHaloSize(r);
  const haloKey = bakeCanvasTexture(scene, `elite/envoy-halo-mw/${element}`, hsSize, hsSize,
    (ctx, w, h) => drawEnvoyHalo(ctx, w / 2, h / 2, r, element));
  const body = scene.textures.get(bodyKey).getSourceImage() as HTMLCanvasElement;
  const halo = scene.textures.get(haloKey).getSourceImage() as HTMLCanvasElement;
  // 明王本体与法轮按同一尺度烘焙，1:1 同心合成即可让外焰环绕在舟形背光外侧
  const size = Math.max(body.width, halo.width) + 8 * ENVOY_BAKE_SS;
  return bakeCanvasTexture(scene, `elite/envoy-codex-mw/${element}`, size, size, (ctx) => {
    ctx.drawImage(halo, (size - halo.width) / 2, (size - halo.height) / 2);
    ctx.drawImage(body, (size - body.width) / 2, (size - body.height) / 2);
  });
}

export class Envoy extends Phaser.Physics.Arcade.Sprite {
  get damageTargetClass(): DamageTargetClass { return 'boss'; }
  public hp: number;
  public maxHp: number;
  /** 最近一次实际承受的伤害（含减伤），供飘字系统读取 */
  public lastHitDamage = 0;
  public damage: number;
  /** 死战 BUFF 倍率（最终决战专用，每 DEATH_STRIFE.interval=11 秒 +0.1，默认 1） */
  public finalBattleDamageMul = 1;
  /** 独狼：已叠层数、距下一层的计时 */
  private soloStacks = 0;
  private soloTimer = 0;

  /** 独狼层数（0 = 未生效）。UI 与文案读它，不各自再算一遍。 */
  public get loneWolfStacks(): number {
    return this.soloStacks;
  }

  /** 独狼伤害倍率：1 + 0.4 × 层数 */
  public get loneWolfDamageMul(): number {
    return loneWolfDamageMultiplier(this.soloStacks);
  }
  public element: Element;
  public name: string;
  private radius: number;
  private config: EnvoyConfig;

  private hitFlash = 0;
  /** 闪白冷却：避免高频伤害把闪白刷成常亮（见 utils/hitFlash.ts） */
  private flashCooldown = 0;
  private attackTimer = 1.5;  // 首次攻击延迟
  /**
   * 金行副攻击（并排双枪）是否已在本轮主攻击间隔里打出。
   * 靠 `attackTimer` 越过 `interval × triggerAtRatio` 触发一次，主攻击时复位 ——
   * 不用第二个计时器，是为了让两条节奏永远跟着同一个 interval（含残血狂暴）走。
   *
   * 初值 `true`：刚落地时它上一次「主攻击」并不存在，第一发应当是飞剑。
   * 否则双枪会比飞剑早 1 秒打出来，正好落在天劫入场横幅还盖着屏幕的时候。
   */
  private secondaryFired = true;
  private cleanseTimer = 3;  // 土行神使驱散计时器
  /** 美术层：法相轮（旋转）/ 本体 / 血条（掉血才重画） */
  private halo: Phaser.GameObjects.Image;
  private art: Phaser.GameObjects.Image;
  private hpBar: Phaser.GameObjects.Graphics;
  /** 动画相位：法相轮旋转与本体呼吸都读它 */
  private phase = 0;
  private tinted = false;
  private lastDrawnHp = -1;
  /** 移动目标点（绕玩家巡逻） */
  private patrolAngle = 0;
  /** 火行反击：已累计但未满一个阈值的受击伤害 */
  private counterPool = 0;
  /** 最近一次已知的玩家位置（反击用它算朝向） */
  private lastTargetX = 0;
  private lastTargetY = 0;
  private hasTarget = false;
  /** 水行召龙冷却（秒） */
  private summonCd = 0;

  /**
   * 泰山压顶（土行）：`idle` 常态 → `windup` 起手锁向 → `charging` 直线冲撞。
   * 三个相位都在 `update(dt)` 里推进，不用定时器链：掉帧时不会出现
   * 「冲撞还在跑、冷却已经走完」的错位。
   */
  private crushPhase: 'idle' | 'windup' | 'charging' = 'idle';
  /** 当前相位剩余时间 */
  private crushTimer = 0;
  /** 下一次起手的倒计时（按「发起 → 发起」计时） */
  private crushCd = ENVOY_EARTH_CRUSH.interval;
  /** 冲撞方向：起手瞬间锁定，之后不再修正 */
  private crushDirX = 1;
  private crushDirY = 0;
  /** 本次冲撞是否已经撞到过玩家（一次冲撞只结算一次） */
  private crushHitPlayer = false;
  /** 冲撞尘土的发射节流 */
  private crushTrailTimer = 0;

  // 状态效果（与 Enemy/Disciple 一致接口）
  public slowMul = 1.0;
  private slowTimer = 0;
  public poisonDps = 0;
  private poisonTimer = 0;
  /** 引雷印状态；五行反应仍只挂妖兽，引雷印对神使照常叠层 */
  public marks: MarkState = createMarkState();
  public thunderPopPending = 0;
  /**
   * 玩家当前等级（由 GameScene 每帧同步）。
   *
   * 只给火行「附加当前生命」用：那个系数是 `0.025 + 等级 × 0.0025`，
   * 神使自己读不到玩家状态，也不能反向依赖 GameScene 的字段布局。
   */
  public playerLevel = 1;

  constructor(scene: Phaser.Scene, x: number, y: number, element: Element, hpScale = 1) {
    super(scene, x, y, 'enemy_body');
    scene.add.existing(this);
    scene.physics.add.existing(this);

    this.config = ENVOY_CONFIGS[element as Exclude<Element, 'none'>];
    this.element = element;
    this.name = this.config.name;
    this.maxHp = Math.round(this.config.hp * hpScale);
    this.hp = this.maxHp;
    this.damage = this.config.damage;
    this.radius = this.config.radius;
    // 防御按五行拆分；每击败一个神使，新神使额外获得累计 +3 防御（由 GameScene 设置）
    this.defense.defense = ENVOY_DEFENSE[element as Exclude<Element, 'none'>] ?? 15;

    this.setCircle(this.radius, 0, 0);
    this.setCollideWorldBounds(true);
    this.setDepth(WORLD_DEPTH.ENEMY_UI);

    // 法相轮在下、本体在上；两枚都是 2 倍超采样烘焙纹理，按 1/2 缩放显示提升锐度。
    // 注意：art / halo 是独立叠加的 Image，Sprite 物理体本身仍用 'enemy_body' 贴图与
    // setCircle(this.radius) 碰撞圆 —— 这里的缩放绝不触碰碰撞体积与判定。
    const haloSize = envoyHaloSize(this.radius);
    const haloKey = bakeCanvasTexture(scene, `elite/envoy-halo-mw/${element}`, haloSize, haloSize,
      (ctx, w, h) => drawEnvoyHalo(ctx, w / 2, h / 2, this.radius, element));
    this.halo = scene.add.image(x, y, haloKey).setScale(1 / ENVOY_BAKE_SS).setDepth(WORLD_DEPTH.ENEMY_BODY);
    this.art = scene.add.image(x, y, envoyPreviewTexture(scene, element)).setScale(1 / ENVOY_BAKE_SS).setDepth(WORLD_DEPTH.ENEMY_UI);
    this.hpBar = scene.add.graphics();
    this.hpBar.setDepth(WORLD_DEPTH.WORLD_TOP);
    this.hpBar.setPosition(x, y);
    this.drawHpBar();
  }

  update(dt: number, targetX: number, targetY: number, solo = false): void {
    // 诊断：判死标志已置真、血条却仍有血 —— 「满血暴毙」的现场就是这个形状。
    // 只报一次；真正是谁置真的，看同一时刻那条 `isDead-set` 的调用栈。
    if (this._isDead && this.hp > 0 && !this.deadAliveReported && envoyTraceOn()) {
      this.deadAliveReported = true;
      envoyTrace('isDead-with-hp', {
        el: this.element, hp: Math.round(this.hp), maxHp: Math.round(this.maxHp), active: this.active,
      });
    }
    this.updateLoneWolf(dt, solo);
    // 记录目标位置：受击反击要用它算朝向（反击可能发生在两帧之间）
    this.lastTargetX = targetX;
    this.lastTargetY = targetY;
    this.hasTarget = true;
    if (this.summonCd > 0) this.summonCd -= dt;
    // 重伤计时器衰减
    if (this.grievousTimer > 0) this.grievousTimer -= dt;
    // 木行神使回春被动：每秒恢复 3% 最大生命（重伤时 ×0.2，即 0.6%/秒）
    if (this.element === 'wood' && this.hp > 0) {
      const regenRate = this.grievousTimer > 0
        ? ENVOY_WOOD_REGEN_RATIO * ENVOY_WOOD_GRIEVOUS_REGEN_MUL
        : ENVOY_WOOD_REGEN_RATIO;
      this.hp = Math.min(this.maxHp, this.hp + this.maxHp * regenRate * dt);
    }
    // 状态效果衰减
    DefenseSystem.updateDefense(this.defense, dt);
    if (this.slowTimer > 0) {
      this.slowTimer -= dt;
      if (this.slowTimer <= 0) this.slowMul = 1.0;
    }
    if (this.poisonTimer > 0) {
      this.poisonTimer -= dt;
      const prevDot = damageStats.setTagSlot('other', DOT_DETAIL_SLOT);
      try {
        // 中毒无视防御（理由同 Enemy：DoT 逐帧结算，按次扣防御会被放大几十倍）
        this.takeDamage(this.poisonDps * dt, true, { ignoreDefense: true, ignoreDesolation: true });
      } finally {
        damageStats.restoreTag(prevDot);
      }
      if (this.poisonTimer <= 0) this.poisonDps = 0;
    }
    const markTick = tickMarks(this.marks, dt);
    if (markTick.thunderPop > 0) this.thunderPopPending += markTick.thunderPop;
    // 土行神使每3秒自动驱散自身debuff+黄色闪光
    if (this.element === 'earth' && this.hp > 0) {
      this.cleanseTimer -= dt;
      if (this.cleanseTimer <= 0) {
        this.cleanseTimer = 3;
        this.slowTimer = 0; this.slowMul = 1.0;
        this.poisonTimer = 0; this.poisonDps = 0;
        this.grievousTimer = 0;
        this.hitFlash = 0.15;  // 黄色闪光
        // 黄色闪光特效
        const flash = this.scene.add.circle(this.x, this.y, 20, COLORS.LIGHTNING, 0.8);
        flash.setDepth(WORLD_DEPTH.FX_LOW);
        this.scene.tweens.add({ targets: flash, scale: 2.5, alpha: 0, duration: 400, onComplete: () => flash.destroy() });
      }
    }

    // 泰山压顶（土行）：状态机必须先于移动推进 —— 冲撞期间它接管 velocity，
    // 与「绕玩家巡逻」是互斥的两套位移，谁也不能每帧覆盖对方。
    // 用 `!isDead` 而不是 `hp > 0`：同生共死状态下血条已空但仍在场，
    // 它照常放石柱，也就该照常冲撞 —— 两种行为不能一条规则两种口径。
    if (this.element === 'earth' && !this.isDead) {
      this.updateEarthCrush(dt, targetX, targetY);
    }

    // 移动：绕玩家中距离巡逻（受减速影响，增强进攻性）
    if (this.crushPhase === 'charging') {
      // 冲撞速度**不吃减速**：这是「体重压在一条直线上」的位移，不是走位。
      // 让冰面把 600 削成 300，泰山压顶就会退化成一次慢吞吞的贴脸，
      // 玩家也再没有「侧移躲开起手」的动机。
      this.setVelocity(
        this.crushDirX * ENVOY_EARTH_CRUSH.speed,
        this.crushDirY * ENVOY_EARTH_CRUSH.speed,
      );
    } else if (this.crushPhase === 'windup') {
      // 起手原地蓄力：这时候还能看见它、也还躲得开
      this.setVelocity(0, 0);
    } else {
      this.patrolAngle += dt * 0.6;
      const idealDist = 150;  // 从220降低到150，更靠近玩家
      const patrolX = targetX + Math.cos(this.patrolAngle) * idealDist;
      const patrolY = targetY + Math.sin(this.patrolAngle) * idealDist;
      const angle = Phaser.Math.Angle.Between(this.x, this.y, patrolX, patrolY);
      const sp = (this.config.speed + this.speedBonus) * this.slowMul;
      this.setVelocity(Math.cos(angle) * sp, Math.sin(angle) * sp);
    }

    // 攻击：**冲撞期间也照常施法**（2026-11-21 起）。
    // 旧版把 attackTimer 一起停掉，理由是「它把整个身体当武器」；
    // 实机读感是「泰山压顶」只剩位移，缺少石柱的连段压力 —— 冲撞锁的是身体，不是术法。
    this.attackTimer -= dt;
    const interval = this.currentAttackInterval();
    // 金行副攻击：主攻击间隔的**正中间**补一对并排长枪。
    // 先判后打（`secondaryFired`）而不是「每当倒计时经过中点就打」——
    // 掉帧时倒计时会一次跨过中点，判断会不会漏是一回事，补三发是另一回事。
    if (this.element === 'metal' && !this.secondaryFired
      && this.attackTimer <= interval * ENVOY_METAL_SPEAR.triggerAtRatio) {
      this.secondaryFired = true;
      this.fireSpearPair(targetX, targetY);
    }
    if (this.attackTimer <= 0) {
      this.attackTimer = interval;
      this.secondaryFired = false;
      this.fireAttack(targetX, targetY);
    }

    if (this.hitFlash > 0) this.hitFlash -= dt;
    if (this.flashCooldown > 0) this.flashCooldown -= dt;
    this.phase += dt * 0.6;
    this.syncArt();
  }

  /** 施加减速 */
  applySlow(mul: number, duration: number): void {
    if (mul < this.slowMul) this.slowMul = mul;
    this.slowTimer = Math.max(this.slowTimer, duration);
  }

  /** 施加击退（神使较重，击退效果减半） */
  applyKnockback(vx: number, vy: number): void {
    // 神使质量大，击退效果减半
    this.slowTimer = Math.max(this.slowTimer, 0.2);
    this.slowMul = Math.min(this.slowMul, 0.8);
  }

  /** 施加中毒 */
  applyPoison(dps: number, duration: number): void {
    this.poisonDps = Math.max(this.poisonDps, dps);
    this.poisonTimer = Math.max(this.poisonTimer, duration);
  }

  /**
   * 泰山压顶（土行神使）：起手锁向 → 直线冲撞。
   *
   * 方向在**起手瞬间**锁定，冲撞开始后不再修正（`crushDir` 只在 windup 入口写一次）：
   * 这是它与石柱（自机狙）最根本的区别 —— 石柱会追着你拐弯，冲撞只认起手那一刻的方位。
   * 玩家因此可以在 0.5 秒的蓄力里侧移躲开，而不是被一路黏着碾。
   */
  private updateEarthCrush(dt: number, tx: number, ty: number): void {
    if (this.crushPhase === 'idle') {
      this.crushCd -= dt;
      if (this.crushCd > 0) return;
      // 起手：此刻锁死方向，并把下一次起手的倒计时压上（3.5 秒按「发起 → 发起」计）
      this.crushCd = ENVOY_EARTH_CRUSH.interval;
      this.crushPhase = 'windup';
      this.crushTimer = ENVOY_EARTH_CRUSH.windup;
      const a = Math.atan2(ty - this.y, tx - this.x);
      this.crushDirX = Math.cos(a);
      this.crushDirY = Math.sin(a);
      this.crushHitPlayer = false;
      this.setVelocity(0, 0);
      this.scene.events.emit('envoy-crush-windup', this.x, this.y, a);
      return;
    }

    this.crushTimer -= dt;

    if (this.crushPhase === 'windup') {
      if (this.crushTimer > 0) return;
      this.crushPhase = 'charging';
      this.crushTimer = ENVOY_EARTH_CRUSH.duration;
      this.crushTrailTimer = 0;
      this.scene.events.emit('envoy-crush-start', this.x, this.y, this.crushDirX, this.crushDirY);
      return;
    }

    // charging：尘土按固定间隔撒，不每帧 emit
    this.crushTrailTimer -= dt;
    if (this.crushTrailTimer <= 0) {
      this.crushTrailTimer = ENVOY_EARTH_CRUSH.trailInterval;
      this.scene.events.emit('envoy-crush-trail', this.x, this.y);
    }
    if (this.crushTimer > 0) return;
    this.crushPhase = 'idle';
    this.setVelocity(0, 0);
    this.scene.events.emit('envoy-crush-end', this.x, this.y);
  }

  /** 泰山压顶：是否正在冲撞（场景的接触判定据此改走冲撞伤害） */
  public get isCharging(): boolean {
    return this.crushPhase === 'charging';
  }

  /** 碰撞半径：场景做「撞穿土墙」这类距离判定时读它，不再各写一份数字 */
  public get bodyRadius(): number {
    return this.radius;
  }

  /**
   * 泰山压顶：撞到玩家的伤害（自身最大生命的固定比例，不吃攻击力成长）。
   *
   * 死战 BUFF 单独乘一份：它加的是「最终决战的敌方伤害」，与攻击力成长无关，
   * 不乘的话土行神使在死战里唯一的近身手段完全不随时间加压。
   */
  public get crushDamage(): number {
    return this.maxHp * ENVOY_EARTH_CRUSH.damageHpRatio
      * this.finalBattleDamageMul * this.loneWolfDamageMul;
  }

  /**
   * 领取本次冲撞的命中。一次冲撞只结算一次 ——
   * 否则整整 1 秒的接触会把玩家按在「12% 生命 + 1 秒眩晕」里反复结算。
   */
  public consumeCrushHit(): boolean {
    if (this.crushPhase !== 'charging' || this.crushHitPlayer) return false;
    this.crushHitPlayer = true;
    return true;
  }

  /**
   * 独狼：场上只剩这一名五行神使时，每 `LONE_WOLF.interval` 秒叠一层。
   *
   * 「单独出战」由场景按存活神使数判定后传进来 —— 最终决战五神使同场时
   * 这个条件不成立，谁都不该叠层。条件一旦不成立，层数与计时一起清零：
   * 留一半进度会让「多一只神使」变成可反复横跳的开关。
   */
  private updateLoneWolf(dt: number, solo: boolean): void {
    if (!solo) {
      this.soloStacks = 0;
      this.soloTimer = 0;
      return;
    }
    this.soloTimer += dt;
    while (this.soloTimer >= LONE_WOLF.interval) {
      this.soloTimer -= LONE_WOLF.interval;
      this.soloStacks++;
      // 飘字文案在场景侧统一拼；这里只报「发生了什么」
      this.scene.events.emit('envoy-lone-wolf', this.x, this.y, this.soloStacks);
    }
  }

  /**
   * 攻击间隔倍率。金行神使残血不只是加伤害，还提升攻速：
   * 半血 −30%，1/3 血 −60%（与伤害倍率同一档阈值）。
   */
  private attackIntervalMul(): number {
    if (this.element !== 'metal') return 1;
    const hpRatio = this.hp / this.maxHp;
    if (hpRatio <= ENVOY_METAL_BERSERK.lowHpRatio) return ENVOY_METAL_BERSERK.lowHpIntervalMul;
    if (hpRatio <= ENVOY_METAL_BERSERK.halfHpRatio) return ENVOY_METAL_BERSERK.halfHpIntervalMul;
    return 1;
  }

  /**
   * 当前攻击间隔（含金行残血狂暴与独狼攻速）：主攻击与副攻击共用这一个数。
   *
   * 独狼的「频率 +30%」是除以 1.3，不是把间隔乘 0.7 ——
   * 后者会随层数叠成「间隔趋近于 0」，与「频率线性叠加」不是同一个函数。
   */
  private currentAttackInterval(): number {
    return this.config.attackInterval
      * this.attackIntervalMul()
      * loneWolfIntervalMultiplier(this.soloStacks);
  }

  /**
   * 本次普通攻击的伤害。
   *
   * 金行的残血狂暴、火行的「当前生命 ×0.1」都在这一处结算 ——
   * 副攻击要把「金行神使攻击的 75%」算准，就不能自己再抄一份倍率表。
   */
  private currentAttackDamage(): number {
    let dmg = this.damage * this.finalBattleDamageMul * this.loneWolfDamageMul;
    if (this.element === 'metal') {
      const hpRatio = this.hp / this.maxHp;
      if (hpRatio <= ENVOY_METAL_BERSERK.lowHpRatio) dmg *= ENVOY_METAL_BERSERK.lowHpMul;
      else if (hpRatio <= ENVOY_METAL_BERSERK.halfHpRatio) dmg *= ENVOY_METAL_BERSERK.halfHpMul;
    }
    if (this.element === 'fire') {
      dmg += this.hp * envoyFireBonusRatio(this.playerLevel);
    }
    return dmg;
  }

  /**
   * 金行副攻击：并排双枪。
   *
   * 沿「神使 → 玩家」这条瞄准线的**法线**各偏 `METAL_SPEAR_HALF_GAP`，
   * 于是两条弹道严格平行、中点仍是玩家。站定不动时老雷正好卡在缝里，
   * 往两侧走位反而会撞上枪身 —— 几何见 `ENVOY_METAL_SPEAR`。
   *
   * 起点也一起偏移：两枪从两侧"同时刺出"，读起来才是一对，
   * 而不是从同一个点散开的两发散弹。
   */
  private fireSpearPair(tx: number, ty: number): void {
    const angle = Phaser.Math.Angle.Between(this.x, this.y, tx, ty);
    const nx = -Math.sin(angle);
    const ny = Math.cos(angle);
    const dmg = this.currentAttackDamage() * ENVOY_METAL_SPEAR.damageMul;
    for (const s of [-1, 1]) {
      const ox = nx * s * METAL_SPEAR_HALF_GAP;
      const oy = ny * s * METAL_SPEAR_HALF_GAP;
      this.scene.events.emit(
        'envoy-fire',
        this.x + ox, this.y + oy,
        tx + ox, ty + oy,
        this.element, dmg, 'spear', this,
      );
    }
  }

  /** 发射攻击（按五行类型） */
  private fireAttack(tx: number, ty: number): void {
    const type = this.config.attackType;
    const angle = Phaser.Math.Angle.Between(this.x, this.y, tx, ty);
    const event = (name: string, ...args: any[]) => this.scene.events.emit(name, ...args, this);

    // 金行残血狂暴 / 火行生命加成统一在 currentAttackDamage 里结算
    const dmg = this.currentAttackDamage();

    switch (type) {
      case 'sword': {
        // 金：单把高伤飞剑（直线高速）
        const speed = 400;
        event('envoy-fire', this.x, this.y,
          this.x + Math.cos(angle) * speed, this.y + Math.sin(angle) * speed,
          this.element, dmg, 'sword');
        break;
      }
      case 'talisman': {
        // 木：连续低伤高速自机狙（朝玩家方向连发）
        const speed = 480;
        event('envoy-fire', this.x, this.y,
          this.x + Math.cos(angle) * speed, this.y + Math.sin(angle) * speed,
          this.element, dmg, 'talisman');
        break;
      }
      case 'shotgun': {
        // 水：散弹（5发扇形低速圆珠，带减速）
        const speed = 260;
        const spread = 0.5;
        for (let i = -2; i <= 2; i++) {
          const a = angle + i * spread / 4;
          event('envoy-fire', this.x, this.y,
            this.x + Math.cos(a) * speed, this.y + Math.sin(a) * speed,
            this.element, dmg, 'shotgun');
        }
        break;
      }
      case 'flame': {
        // 火：近距锥形高伤（短射程，带燃烧）。实际弹速在 GameScene 用
        // ENVOY_FLAME_SPEED 落地，这里只借它取一个方向端点。
        const speed = ENVOY_FLAME_SPEED;
        event('envoy-fire', this.x, this.y,
          this.x + Math.cos(angle) * speed, this.y + Math.sin(angle) * speed,
          this.element, dmg, 'flame');
        break;
      }
      case 'pillar': {
        // 土：发射石柱朝玩家方向
        event('envoy-pillar', this.x, this.y, this.element, dmg, tx, ty);
        break;
      }
    }
  }

  /**
   * 受击响应：**唯一入口**（只有 takeDamage 会调）。
   * - 火：按累计伤害每满 5% 最大生命打一发**大火焰弹**（独立事件，不同于普通攻击的扇形）
   * - 水：召唤一只水行蛟龙（1 秒冷却）
   * 其余元素没有受击行为。
   */
  private handleHitReactions(amount: number): void {
    if (amount <= 0.01) return;
    if (this.element === 'fire') this.triggerFireCounter(amount);
    if (this.element === 'water' && this.summonCd <= 0) {
      this.summonCd = ENVOY_WATER_SUMMON.cooldown;
      this.scene.events.emit('envoy-summon-dragon', this.x, this.y);
    }
  }

  /**
   * 火行反击：累计受击伤害，每满一个阈值打出一发**大火焰弹**。
   *
   * 与普通攻击的区别是刻意的：普通攻击是 7 发扇形（覆盖面），反击是 1 发大弹
   * （可躲、可读、单发重）。伤害 = 基础攻击 + **当前生命** × `hpBonusRatio` ——
   * 血量越低越弱，修掉了「残血反而最能打」的反直觉。
   */
  private triggerFireCounter(amount: number): void {
    const per = this.maxHp * ENVOY_FIRE_COUNTER.hpRatioPerTrigger;
    if (per <= 0) return;
    this.counterPool += amount;
    let fired = 0;
    while (this.counterPool >= per && fired < ENVOY_FIRE_COUNTER.maxTriggersPerHit) {
      this.counterPool -= per;
      fired++;
      if (!this.hasTarget) continue;
      // 基础攻击 + 当前生命的附加伤害（不含普通攻击自带的 0.1 生命加成，避免叠两次）
      const dmg = this.damage * this.finalBattleDamageMul * this.loneWolfDamageMul
        + this.hp * ENVOY_FIRE_COUNTER.hpBonusRatio;
      this.scene.events.emit(
        'envoy-fire-counter',
        this.x, this.y, this.lastTargetX, this.lastTargetY, dmg, this,
      );
    }
    // 超过单次上限的余量直接作废，避免下一次小额伤害把攒下的阈值一次倾泻出来
    if (this.counterPool >= per) this.counterPool = 0;
  }

  /**
   * 同步渲染层（替代原来每帧 `gfx.clear()` + 二十多个图元）。
   *
   * 法相轮自转、本体做 ±3% 半径的呼吸位移、血条只在掉血时重画。
   * 闪白也只在状态切换时改一次 tint —— 每帧 `setTintFill` 会让 WebGL 每帧重传 batch。
   */
  private syncArt(): void {
    const bob = Math.sin(this.phase * 1.1) * this.radius * 0.03;
    this.art.setPosition(this.x, this.y + bob);
    this.halo.setPosition(this.x, this.y);
    this.halo.setRotation(this.phase * 0.5);

    const flashing = this.hitFlash > 0;
    if (flashing !== this.tinted) {
      this.tinted = flashing;
      for (const img of [this.art, this.halo]) {
        if (flashing) {
          img.setTintFill(COLORS.WHITE).setAlpha(HIT_FLASH_ALPHA);
        } else {
          img.setAlpha(1);
          if (this.sharedFate && img === this.halo) img.setTint(COLORS.MAGNETIC);
          else img.clearTint();
        }
      }
    }

    if (this.hp !== this.lastDrawnHp) this.drawHpBar();
    this.hpBar.setPosition(this.x, this.y);
  }

  /** 血条（局部坐标，宽度大于普通敌人，位于头盔之上） */
  private drawHpBar(): void {
    const g = this.hpBar;
    const r = this.radius;
    const bw = 80;
    const bh = 6;
    const bx = -bw / 2;
    const by = -r - 34;
    g.clear();
    g.fillStyle(COLORS.BLACK, 0.7);
    g.fillRect(bx - 2, by - 2, bw + 4, bh + 4);
    g.fillStyle(COLORS.HP_BG, 1);
    g.fillRect(bx, by, bw, bh);
    const ratio = Math.max(0, this.hp / this.maxHp);
    g.fillStyle(ratio > 0.5 ? 0x4caf50 : ratio > 0.25 ? 0xff9800 : 0xf44336, 1);
    g.fillRect(bx, by, bw * ratio, bh);
    // 同生共死：血条空但不死 —— 紫色描边 + 底部一条满宽细线，读作"仍在场、只是打不动"
    if (this.sharedFate) {
      g.lineStyle(2, COLORS.MAGNETIC, 0.95);
      g.strokeRect(bx - 2.5, by - 2.5, bw + 5, bh + 5);
      g.fillStyle(COLORS.MAGNETIC, 0.9);
      g.fillRect(bx, by + bh + 4, bw, 2);
    }
    this.lastDrawnHp = this.hp;
  }

  /**
   * 是否已死亡。
   *
   * 用访问器而不是裸字段（2026-12-12）：现场日志里出现过 `hp 3938 / maxHp 3942` 却
   * `isDead: true` 的自相矛盾状态，而静态读下来全项目只有 `takeDamage` 的 `hp <= 0`
   * 分支会置真、那条路又必然留下一条 `hit` —— 说明还有一条没读到的写入。访问器在
   * **置真的那一刻**把血量与调用栈一起记下来，下次复现就能直接点名。
   * trace 关闭时这里只有一个布尔比较，读路径不受影响。
   */
  private _isDead = false;
  get isDead(): boolean {
    return this._isDead;
  }
  set isDead(v: boolean) {
    if (v && !this._isDead && envoyTraceOn()) {
      envoyTrace('isDead-set', {
        el: this.element,
        hp: Math.round(this.hp),
        maxHp: Math.round(this.maxHp),
        sharedFate: this.sharedFate,
        stack: traceStack(8),
      });
    }
    this._isDead = v;
  }
  /** 诊断：`isDead-with-hp` 只报一次，避免每帧刷屏 */
  private deadAliveReported = false;
  /**
   * 是否参与「同生共死」（只有最终决战的五行神使开启）。
   * 开启后血条归零不会死亡，而是转入 sharedFate 继续在场。
   */
  public canShareFate = false;
  /**
   * 同生共死状态：血条已空但仍在场。
   * 此时受到的所有伤害都会转嫁给其余还没空血的神使与神之手（见 GameScene）。
   */
  public sharedFate = false;
  /** 伤害转嫁入口，由 GameScene 注入（实体本身不知道场上还有谁） */
  public onSharedDamage?: (amount: number) => void;
  public grievousTimer = 0;
  /** 末法魔化 */
  public magicDesolation = false;
  /** 末法魔化的移速加成（+50） */
  public speedBonus = 0;
  /** 防御属性 */
  public defense: IDefensible = DefenseSystem.createDefense();
  /** 五行减伤率 */
  public elementReduction: number = ENVOY_ELEMENT_REDUCTION;
  /** 最近攻击的五行（用于同属性吸收判断） */
  private lastAttackElement: Element = 'none';

  /** 设置攻击五行（用于同属性吸收判断） */
  setAttackElement(el: Element): void {
    this.lastAttackElement = el;
  }

  /**
   * 血量归零后的收尾：能进「同生共死」就转入该状态（不死），否则返回 false 让调用方照常判死。
   * 除了 takeDamage，绕过减伤的直接扣血（召雷符等）也要走这里，否则会绕过同生共死。
   */
  public enterSharedFate(): boolean {
    if (!this.canShareFate) return false;
    envoyTrace('enter-shared-fate', { el: this.element, hp: Math.round(this.hp) });
    this.hp = 0;
    if (!this.sharedFate) {
      this.sharedFate = true;
      // 持续性标记：光环染紫 + 血条改紫色描边（命中闪白后由 syncArt 还原）
      this.halo.setTint(COLORS.MAGNETIC);
      this.drawHpBar();
      this.scene.events.emit('envoy-shared-fate', this.x, this.y);
    }
    return true;
  }

  takeDamage(amount: number, skipFlash = false, opts?: DamageOptions): boolean {
    if (this.isDead) return true;
    // 诊断日志（默认关闭）：原始伤害必须在减伤链之前取，否则看不出「是不是一发就秒」
    const trace = envoyTraceOn();
    const rawAmount = amount;
    const hpBefore = this.hp;

    // 同生共死：这具身体的血条已经空了，伤害全部转嫁给同门与神之手。
    // 转嫁按**原始伤害**等分，受让方各自走一遍完整减伤（末法魔化 / 五行减伤与吸收 / 防御），
    // 只在各自结算时吃一次；不能先在本体减完再转嫁，否则同一份伤害会被减两遍。
    // 因此必须在末法魔化 / 同属性吸收 / 五行减伤 / 防御之前分流：本体已经空血，
    // 不该再按它的属性把伤害吞掉或打折。
    if (this.sharedFate) {
      this.lastAttackElement = 'none';
      this.lastHitDamage = 0;   // 自己不掉血，不飘字
      if (!skipFlash && this.flashCooldown <= 0) {
        this.hitFlash = HIT_FLASH_TIME;
        this.flashCooldown = HIT_FLASH_COOLDOWN;
      }
      if (trace) envoyTrace('shared-fate-transfer', { el: this.element, raw: Math.round(rawAmount), net: Math.round(rawAmount), hp: 0 });
      this.onSharedDamage?.(rawAmount);
      return false;
    }

    // 末法魔化减伤；护盾反弹连这一层一起无视
    if (this.magicDesolation && !opts?.ignoreDesolation && !opts?.ignoreAllReduction) amount *= DESOLATION_DAMAGE_MUL;
    // 同属性吸收：不掉血（不再回血）
    // （进化飞刃连这条一起无视，护盾反弹同样无视，见 DamageOptions）
    if (!opts?.ignoreElementReduction && !opts?.ignoreAllReduction
      && ElementReductionSystem.isSameElementAbsorb(this.lastAttackElement, this.element)) {
      this.lastAttackElement = 'none';
      this.lastHitDamage = 0;   // 未掉血，飘字系统不应显示数字
      if (trace) envoyTrace('absorb', { el: this.element, raw: Math.round(rawAmount), hp: Math.round(this.hp) });
      return false;
    }
    // 五行减伤（仅对五行攻击生效，普通攻击不减伤；进化飞刃 / 护盾反弹无视）
    if (this.lastAttackElement !== 'none' && !opts?.ignoreElementReduction && !opts?.ignoreAllReduction) {
      amount = ElementReductionSystem.applyReduction(amount, this.elementReduction);
    }
    // 防御减免（进化飞刃直接跳过这一步）
    if (!opts?.ignoreDefense && !opts?.ignoreAllReduction) amount = DefenseSystem.applyDefense(this.defense, amount);
    this.lastAttackElement = 'none';

    // 伤害统计：同生共死分支已在上面返回，本体不掉血时不会记录；
    // 转嫁由受让方自己的 takeDamage 记录，不需要在这里补记。
    damageStats.recordRaw(amount, this.hp, this.damageTargetClass);
    if (trace) {
      const src = damageStats.traceSource;
      envoyTrace('hit', {
        el: this.element,
        src: `${src.tag}:${src.key}`,
        raw: Math.round(rawAmount),
        net: Math.round(amount),
        hpBefore: Math.round(hpBefore),
        hpAfter: Math.round(this.hp - amount),
      });
    }
    this.hp -= amount;
    this.lastHitDamage = amount;
    if (!skipFlash && this.flashCooldown <= 0) {
      this.hitFlash = HIT_FLASH_TIME;
      this.flashCooldown = HIT_FLASH_COOLDOWN;
    }
    // 受击响应（火行反击 / 水行召龙）：只在仍存活时触发，致命一击不再追加
    if (this.hp > 0) this.handleHitReactions(amount);
    if (this.hp <= 0) {
      this.hp = 0;
      // 最终战：血条清空不死亡，转入同生共死
      if (this.enterSharedFate()) return false;
      // 诊断：这一发就是致命伤，把「原始值 / 净值 / 来源标签」一起留下
      if (trace) {
        const src = damageStats.traceSource;
        envoyTrace('envoy-lethal', {
          el: this.element, src: `${src.tag}:${src.key}`,
          raw: Math.round(rawAmount), net: Math.round(amount), hpBefore: Math.round(hpBefore),
        });
      }
      this.isDead = true;
      return true;
    }
    return false;
  }

  /** 诊断：被外部停用（幽灵死亡的主要嫌疑路径）时留痕；正常死亡 `active` 也会变 false，故连 hp 一起记。 */
  setActive(value: boolean): this {
    if (!value) {
      envoyTrace('setActive(false)', {
        el: this.element, hp: Math.round(this.hp), maxHp: Math.round(this.maxHp),
        isDead: this.isDead, stack: traceStack(6),
      });
    }
    return super.setActive(value);
  }

  destroy(fromScene?: boolean): void {
    envoyTrace('destroy', {
      el: this.element, hp: Math.round(this.hp), isDead: this.isDead,
      sharedFate: this.sharedFate, stack: traceStack(8),
    });
    this.halo.destroy();
    this.art.destroy();
    this.hpBar.destroy();
    super.destroy(fromScene);
  }
}
