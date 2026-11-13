/**
 * 天劫神使 - 天兵天将造型
 * 五行属性决定外形色调和远程攻击方式：
 * - 金：单把高伤飞剑
 * - 木：连续低伤高速自机狙绿色符箓
 * - 水：散弹低伤减速圆珠
 * - 火：近距慢速锥形高伤+持续燃烧
 * - 土：中距慢速石柱，1秒后破碎小范围碎裂伤害
 */
import Phaser from 'phaser';
import { COLORS } from '../utils/colors';
import { Element } from '../systems/ElementSystem';
import { DefenseSystem, IDefensible, ElementReductionSystem } from '../systems/DefenseSystem';
import { addInkOutline, bakeCanvasTexture } from '../utils/artCache';
import { drawEnvoyArt, drawEnvoyHalo, envoyArtSize, envoyHaloSize } from './EnvoyArt';

import { WORLD_DEPTH } from '../utils/depth';
import { ENVOY_FIRE_COUNTER, ENVOY_WATER_SUMMON } from '../systems/EnvoyTuning';
/** 神使攻击模式 */
export type EnvoyAttackType = 'sword' | 'talisman' | 'shotgun' | 'flame' | 'pillar';

interface EnvoyConfig {
  element: Element;
  name: string;
  hp: number;
  damage: number;
  speed: number;
  radius: number;
  attackType: EnvoyAttackType;
  attackInterval: number;
}

/** 五行神使配置 */
export const ENVOY_CONFIGS: Record<Exclude<Element, 'none'>, EnvoyConfig> = {
  metal: {
    element: 'metal', name: '庚金杀神', hp: 800, damage: 45, speed: 70, radius: 30,
    attackType: 'sword', attackInterval: 2.0,
  },
  wood: {
    element: 'wood', name: '青木瘟神', hp: 900, damage: 50, speed: 60, radius: 30,
    attackType: 'talisman', attackInterval: 0.256,  // 攻击频率+25%（原0.32）
  },
  water: {
    element: 'water', name: '玄冰霜神', hp: 1300, damage: 75, speed: 65, radius: 30,
    attackType: 'shotgun', attackInterval: 1.44,
  },
  fire: {
    element: 'fire', name: '烈焰焚神', hp: 1100, damage: 60, speed: 75, radius: 30,
    attackType: 'flame', attackInterval: 1.4,
  },
  earth: {
    element: 'earth', name: '厚土镇神', hp: 1800, damage: 80, speed: 50, radius: 32,
    attackType: 'pillar', attackInterval: 2.4,
  },
};

/** 五行神使初始防御（金10 / 木15 / 水25 / 火15 / 土30） */
export const ENVOY_DEFENSE: Record<Exclude<Element, 'none'>, number> = {
  metal: 10,
  wood: 15,
  water: 25,
  fire: 15,
  earth: 30,
};

/** 五行减伤率（仅对五行攻击生效，普通攻击不减伤） */
export const ENVOY_ELEMENT_REDUCTION = 0.25;

/** 同属性攻击被吸收时，按伤害的该比例回血 */
export const ENVOY_ABSORB_HEAL_RATIO = 0.5;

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

/** 木行每秒回血比例 */
export const ENVOY_WOOD_REGEN_RATIO = 0.02;
/** 木行重伤（grievous）时的回血倍率 */
export const ENVOY_WOOD_GRIEVOUS_REGEN_MUL = 0.2;

/** 火行攻击附加「当前生命」的额外伤害比例 */
export const ENVOY_FIRE_BONUS_RATIO = 0.1;

/** 受击行为的调参常量放在 Phaser-free 模块里（验证脚本要能直接读到） */
export { ENVOY_FIRE_COUNTER, ENVOY_WATER_SUMMON, ENVOY_WATER_RUST_CHANCE } from '../systems/EnvoyTuning';

/**
 * 图鉴 / 菜单用：取某元素神使的形象纹理。
 * 与局内共用同一份烘焙缓存（key 只含 element），不会重复占显存。
 */
export function envoyPreviewTexture(scene: Phaser.Scene, element: Element): string {
  const r = ENVOY_CONFIGS[element as Exclude<Element, 'none'>].radius;
  const size = envoyArtSize(r);
  return addInkOutline(
    scene,
    bakeCanvasTexture(scene, `elite/envoy/${element}`, size, size,
      (ctx, w, h) => drawEnvoyArt(ctx, w / 2, h / 2, r, element)),
    1.4,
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
  const haloKey = bakeCanvasTexture(scene, `elite/envoy-halo/${element}`, envoyHaloSize(r), envoyHaloSize(r),
    (ctx, w, h) => drawEnvoyHalo(ctx, w / 2, h / 2, r, element));
  const body = scene.textures.get(bodyKey).getSourceImage() as HTMLCanvasElement;
  const halo = scene.textures.get(haloKey).getSourceImage() as HTMLCanvasElement;
  // 法相轮缩到 0.85 再合：原尺寸合成后包围盒被轮子撑满，图鉴里本体只剩六成
  const hs = 0.85;
  const hw = halo.width * hs;
  const hh = halo.height * hs;
  const size = Math.max(body.width, hw) + 8;
  return bakeCanvasTexture(scene, `elite/envoy-codex/${element}`, size, size, (ctx) => {
    ctx.drawImage(halo, (size - hw) / 2, (size - hh) / 2, hw, hh);
    ctx.drawImage(body, (size - body.width) / 2, (size - body.height) / 2);
  });
}

export class Envoy extends Phaser.Physics.Arcade.Sprite {
  public hp: number;
  public maxHp: number;
  /** 最近一次实际承受的伤害（含减伤），供飘字系统读取 */
  public lastHitDamage = 0;
  public damage: number;
  public element: Element;
  public name: string;
  private radius: number;
  private config: EnvoyConfig;

  private hitFlash = 0;
  private attackTimer = 1.5;  // 首次攻击延迟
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

  // 状态效果（与 Enemy/Disciple 一致接口）
  public slowMul = 1.0;
  private slowTimer = 0;
  public poisonDps = 0;
  private poisonTimer = 0;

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
    // 防御按五行拆分 + 每击败一个神使所有敌人+5防御（由 GameScene 设置）
    this.defense.defense = ENVOY_DEFENSE[element as Exclude<Element, 'none'>] ?? 15;

    this.setCircle(this.radius, 0, 0);
    this.setCollideWorldBounds(true);
    this.setDepth(WORLD_DEPTH.ENEMY_UI);

    // 法相轮在下、本体在上；两枚都是烘焙纹理，运行时只有 setPosition / setRotation /
    // setTintFill 三种操作（原来这里每帧 clear() 重画二十多个图元）。
    const haloSize = envoyHaloSize(this.radius);
    const haloKey = bakeCanvasTexture(scene, `elite/envoy-halo/${element}`, haloSize, haloSize,
      (ctx, w, h) => drawEnvoyHalo(ctx, w / 2, h / 2, this.radius, element));
    this.halo = scene.add.image(x, y, haloKey).setDepth(WORLD_DEPTH.ENEMY_BODY);
    this.art = scene.add.image(x, y, envoyPreviewTexture(scene, element)).setDepth(WORLD_DEPTH.ENEMY_UI);
    this.hpBar = scene.add.graphics();
    this.hpBar.setDepth(WORLD_DEPTH.WORLD_TOP);
    this.hpBar.setPosition(x, y);
    this.drawHpBar();
  }

  update(dt: number, targetX: number, targetY: number): void {
    // 记录目标位置：受击反击要用它算朝向（反击可能发生在两帧之间）
    this.lastTargetX = targetX;
    this.lastTargetY = targetY;
    this.hasTarget = true;
    if (this.summonCd > 0) this.summonCd -= dt;
    // 重伤计时器衰减
    if (this.grievousTimer > 0) this.grievousTimer -= dt;
    // 木行神使回春被动：每秒恢复2%最大生命（重伤降低70%）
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
      this.takeDamage(this.poisonDps * dt, true);
      if (this.poisonTimer <= 0) this.poisonDps = 0;
    }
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

    // 移动：绕玩家中距离巡逻（受减速影响，增强进攻性）
    this.patrolAngle += dt * 0.6;
    const idealDist = 150;  // 从220降低到150，更靠近玩家
    const patrolX = targetX + Math.cos(this.patrolAngle) * idealDist;
    const patrolY = targetY + Math.sin(this.patrolAngle) * idealDist;
    const angle = Phaser.Math.Angle.Between(this.x, this.y, patrolX, patrolY);
    const sp = this.config.speed * this.slowMul;
    this.setVelocity(Math.cos(angle) * sp, Math.sin(angle) * sp);

    // 攻击
    this.attackTimer -= dt;
    if (this.attackTimer <= 0) {
      this.attackTimer = this.config.attackInterval * this.attackIntervalMul();
      this.fireAttack(targetX, targetY);
    }

    if (this.hitFlash > 0) this.hitFlash -= dt;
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

  /** 发射攻击（按五行类型） */
  private fireAttack(tx: number, ty: number): void {
    const type = this.config.attackType;
    const angle = Phaser.Math.Angle.Between(this.x, this.y, tx, ty);
    const event = (name: string, ...args: any[]) => this.scene.events.emit(name, ...args);

    // 金行神使残血伤害提升：半血+50%，1/3血+100%
    let dmg = this.damage;
    if (this.element === 'metal') {
      const hpRatio = this.hp / this.maxHp;
      if (hpRatio <= ENVOY_METAL_BERSERK.lowHpRatio) dmg *= ENVOY_METAL_BERSERK.lowHpMul;
      else if (hpRatio <= ENVOY_METAL_BERSERK.halfHpRatio) dmg *= ENVOY_METAL_BERSERK.halfHpMul;
    }
    // 火行神使攻击附加当前生命一定比例的额外伤害
    if (this.element === 'fire') {
      dmg += this.hp * ENVOY_FIRE_BONUS_RATIO;
    }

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
        // 火：近距锥形高伤（短射程，带燃烧）
        const speed = 200;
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
   * - 火：按累计伤害每满 5% 最大生命打一发火焰锥（与普通攻击同一条路径）
   * - 水：召唤一只水行蛟龙（2 秒冷却）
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

  /** 火行反击：累计受击伤害，每满一个阈值打一发，单次受击最多 maxTriggersPerHit 发 */
  private triggerFireCounter(amount: number): void {
    const per = this.maxHp * ENVOY_FIRE_COUNTER.hpRatioPerTrigger;
    if (per <= 0) return;
    this.counterPool += amount;
    let fired = 0;
    while (this.counterPool >= per && fired < ENVOY_FIRE_COUNTER.maxTriggersPerHit) {
      this.counterPool -= per;
      fired++;
      // 与普通攻击共用 fireAttack：同一套扇形、同一套伤害公式（含燃烧与当前生命加成）
      if (this.hasTarget) this.fireAttack(this.lastTargetX, this.lastTargetY);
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
        if (flashing) img.setTintFill(COLORS.WHITE);
        else if (this.sharedFate && img === this.halo) img.setTint(COLORS.MAGNETIC);
        else img.clearTint();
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

  /** 是否已死亡 */
  public isDead = false;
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
   * 除了 takeDamage，绕过减伤的直接扣血（雷劫符等）也要走这里，否则会绕过同生共死。
   */
  public enterSharedFate(): boolean {
    if (!this.canShareFate) return false;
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

  takeDamage(amount: number, skipFlash = false): boolean {
    if (this.isDead) return true;
    // 末法魔化减伤
    if (this.magicDesolation) amount *= 0.05;
    // 同属性吸收：不掉血且按比例回血
    if (ElementReductionSystem.isSameElementAbsorb(this.lastAttackElement, this.element)) {
      this.hp = Math.min(this.maxHp, this.hp + amount * ENVOY_ABSORB_HEAL_RATIO);
      this.lastAttackElement = 'none';
      this.lastHitDamage = 0;   // 未掉血，飘字系统不应显示数字
      return false;
    }
    // 五行减伤（仅对五行攻击生效，普通攻击不减伤）
    if (this.lastAttackElement !== 'none') {
      amount = ElementReductionSystem.applyReduction(amount, this.elementReduction);
    }
    // 防御减免
    amount = DefenseSystem.applyDefense(this.defense, amount);
    this.lastAttackElement = 'none';

    // 同生共死：这具身体的血条已经空了，伤害全部转嫁给同门与神之手。
    // 走的是「已经过末法魔化 / 五行减伤 / 防御」之后的净值，和正常掉血同口径。
    if (this.sharedFate) {
      this.lastHitDamage = 0;   // 自己不掉血，不飘字
      if (!skipFlash) this.hitFlash = 0.08;
      this.onSharedDamage?.(amount);
      return false;
    }

    this.hp -= amount;
    this.lastHitDamage = amount;
    if (!skipFlash) this.hitFlash = 0.08;
    // 受击响应（火行反击 / 水行召龙）：只在仍存活时触发，致命一击不再追加
    if (this.hp > 0) this.handleHitReactions(amount);
    if (this.hp <= 0) {
      this.hp = 0;
      // 最终战：血条清空不死亡，转入同生共死
      if (this.enterSharedFate()) return false;
      this.isDead = true;
      return true;
    }
    return false;
  }

  destroy(fromScene?: boolean): void {
    this.halo.destroy();
    this.art.destroy();
    this.hpBar.destroy();
    super.destroy(fromScene);
  }
}
