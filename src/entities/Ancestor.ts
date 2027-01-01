/**
 * 宗门老祖 - 每击杀10个弟子刷新一个来复仇
 * 全属性是当前时间门派弟子的5倍
 * 掉落地品法宝
 */
import Phaser from 'phaser';
import { COLORS } from '../utils/colors';
import { HIT_FLASH_TIME, HIT_FLASH_COOLDOWN, HIT_FLASH_ALPHA } from '../utils/hitFlash';
import { Element } from '../systems/ElementSystem';
import { DefenseSystem, ElementReductionSystem, IDefensible, DamageOptions, DESOLATION_DAMAGE_MUL } from '../systems/DefenseSystem';
import {
  HUMANOID_EARTH_ELEMENT_REDUCTION, HUMANOID_WOOD_REGEN_BASE, HUMANOID_WOOD_REGEN_PER_LEVEL,
  HUMANOID_WOOD_GRIEVOUS_REGEN_MUL, HUMANOID_FIRE_ATTACK_GAIN_PER_PROJECTILE,
} from '../systems/HumanoidElementTraits';
import { damageStats, DOT_DETAIL_SLOT, DamageTargetClass } from '../systems/DamageStats';
import { MarkState, createMarkState, tickMarks } from '../systems/MarkSystem';
import { addInkOutline, bakeCanvasTexture } from '../utils/artCache';
import { ELITE_BAKE_SS, drawAncestorArt, drawAncestorRing, eliteArtSize, eliteRingSize } from './EliteArt';
import { createHealthBar, type HealthBarParts } from '../ui/HealthBar';

import { WORLD_DEPTH } from '../utils/depth';

/** 碰撞半径（也是美术比例的唯一基准） */
const ANCESTOR_RADIUS = 22;

/** 宗门老祖基础属性（图鉴与局内共用；成长在 GameScene.spawnAncestor 按 EnemyStats 结算） */
export const ANCESTOR_STATS = {
  // 2026-12-01：1000 → 700（−300）。老祖同时吃 eliteHpScale 的阶梯成长，
  // 初值不压下来，第二个老祖就是一座打不动的墙。
  hp: 700,
  // 2026-12-01：90 → 75 → 60。老祖还会乘 enemyAtkScale 成长，90 起步在第二个老祖
  // （约 8 分钟）就已经能两下带走同血量的玩家；75 实测仍偏硬，再 −15 到 60。
  damage: 72,
  defense: 12,
  moveSpeed: 90,
} as const;

/**
 * 图鉴 / 菜单用：取某元素的老祖形象纹理。
 * 与局内共用同一份烘焙缓存（key 只含 element），不会重复占显存。
 */
export function ancestorPreviewTexture(scene: Phaser.Scene, element: Element): string {
  const size = eliteArtSize(ANCESTOR_RADIUS);
  return addInkOutline(
    scene,
    bakeCanvasTexture(scene, `elite-v2/ancestor/${element}`, size, size,
      (ctx, w, h) => drawAncestorArt(ctx, w / 2, h / 2, ANCESTOR_RADIUS, element)),
    1.05 * ELITE_BAKE_SS,
  );
}

export class Ancestor extends Phaser.Physics.Arcade.Sprite {
  get damageTargetClass(): DamageTargetClass { return 'nonBoss'; }
  public hp: number;
  public maxHp: number;
  public damage: number;
  public element: Element;
  /** 当前移速（基础值 + 随时间成长的加成，生成时快照） */
  public moveSpeed = ANCESTOR_STATS.moveSpeed;
  private radius = ANCESTOR_RADIUS;

  private hitFlash = 0;
  /** 闪白冷却：避免高频伤害把闪白刷成常亮（见 utils/hitFlash.ts） */
  private flashCooldown = 0;
  private attackTimer = 1.5;
  private talismanTimer = 3.5;  // 老祖符箓间隔3.5秒
  public earthShield = 0;
  /** 美术层：烘焙贴图（本体 / 背后符环 / 血条），不再每帧重画 */
  private art: Phaser.GameObjects.Image;
  private ring: Phaser.GameObjects.Image;
  private hpBar: HealthBarParts;
  private phase = 0;
  /** 受击闪白状态，避免每帧重复 setTintFill */
  private tinted = false;
  /** 上一次绘制的血量，血条只在掉血时重画 */
  private lastDrawnHp = -1;

  public slowMul = 1.0;
  private slowTimer = 0;
  public poisonDps = 0;
  private poisonTimer = 0;
  /** 引雷印状态；五行反应仍只挂妖兽 */
  public marks: MarkState = createMarkState();
  public thunderPopPending = 0;
  public knockbackVx = 0;
  public knockbackVy = 0;
  public isDead = false;
  public grievousTimer = 0;
  /** 末法魔化 */
  public magicDesolation = false;

  constructor(scene: Phaser.Scene, x: number, y: number, hpScale = 1) {
    super(scene, x, y, 'enemy_body');
    scene.add.existing(this);
    scene.physics.add.existing(this);

    // 老祖属性 = 弟子的高倍率版本，再乘时间系数
    this.maxHp = Math.round(ANCESTOR_STATS.hp * hpScale);
    this.hp = this.maxHp;
    this.damage = ANCESTOR_STATS.damage;
    const elems: Element[] = ['metal', 'wood', 'earth', 'water', 'fire'];
    this.element = elems[Math.floor(Math.random() * elems.length)];
    this.defense.defense = ANCESTOR_STATS.defense;

    this.setCircle(this.radius, 0, 0);
    this.setCollideWorldBounds(true);
    this.setDepth(WORLD_DEPTH.ENEMY_UI);

    // 符环在下、本体在上：符环跟着 phase 转，本体只做极轻微的呼吸位移。
    // 两枚都是烘焙纹理，运行时只有 setPosition / setRotation / setTintFill 三种操作。
    const artKey = ancestorPreviewTexture(scene, this.element);
    const ringSize = eliteRingSize(this.radius);
    const ringKey = bakeCanvasTexture(scene, `elite-v2/ancestor-ring/${this.element}`, ringSize, ringSize,
      (ctx, w, h) => drawAncestorRing(ctx, w / 2, h / 2, this.radius, this.element));

    this.ring = scene.add.image(x, y, ringKey).setScale(1 / ELITE_BAKE_SS).setDepth(WORLD_DEPTH.ENEMY_BODY);
    this.art = scene.add.image(x, y, artKey).setScale(1 / ELITE_BAKE_SS).setDepth(WORLD_DEPTH.ENEMY_UI);
    this.hpBar = createHealthBar(scene, 50, 5, WORLD_DEPTH.WORLD_TOP);
    this.syncHpBar();
  }

  update(dt: number, targetX: number, targetY: number, playerLevel = 1): void {
    if (this.isDead) return;
    // 重伤计时器（用于木行回血压制）
    if (this.grievousTimer > 0) this.grievousTimer -= dt;
    // 木行特性：每秒恢复 8 + 玩家等级 × 2 点生命（重伤时 ×0.2）
    if (this.element === 'wood' && this.hp > 0) {
      const perSec = (HUMANOID_WOOD_REGEN_BASE + playerLevel * HUMANOID_WOOD_REGEN_PER_LEVEL)
        * (this.grievousTimer > 0 ? HUMANOID_WOOD_GRIEVOUS_REGEN_MUL : 1);
      this.hp = Math.min(this.maxHp, this.hp + perSec * dt);
    }
    this.phase += dt * 2;
    DefenseSystem.updateDefense(this.defense, dt);

    if (this.slowTimer > 0) {
      this.slowTimer -= dt;
      if (this.slowTimer <= 0) this.slowMul = 1.0;
    }
    if (this.poisonTimer > 0) {
      this.poisonTimer -= dt;
      const prevDot = damageStats.setTagSlot('other', DOT_DETAIL_SLOT);
      try {
        // 中毒无视防御：DoT 逐帧结算，按次减防御等于每秒扣几十次护甲
        // （庚金剑气对高防目标会掉到 1 点/帧），且打多少随帧率浮动
        this.takeDamage(this.poisonDps * dt, true, false, { ignoreDefense: true, ignoreDesolation: true });
      } finally {
        damageStats.restoreTag(prevDot);
      }
      if (this.poisonTimer <= 0) this.poisonDps = 0;
    }
    const markTick = tickMarks(this.marks, dt);
    if (markTick.thunderPop > 0) this.thunderPopPending += markTick.thunderPop;
    if (Math.abs(this.knockbackVx) > 1 || Math.abs(this.knockbackVy) > 1) {
      this.knockbackVx *= 0.85;
      this.knockbackVy *= 0.85;
    } else {
      this.knockbackVx = 0;
      this.knockbackVy = 0;
    }

    // 移动：保持中距离
    const dist = Phaser.Math.Distance.Between(this.x, this.y, targetX, targetY);
    const idealDist = 180;
    const angle = Phaser.Math.Angle.Between(this.x, this.y, targetX, targetY);
    let vx = 0, vy = 0;
    const baseSpeed = this.moveSpeed * this.slowMul;
    if (dist > idealDist + 30) {
      vx = Math.cos(angle) * baseSpeed;
      vy = Math.sin(angle) * baseSpeed;
    } else if (dist < idealDist - 30) {
      vx = -Math.cos(angle) * baseSpeed * 0.7;
      vy = -Math.sin(angle) * baseSpeed * 0.7;
    } else {
      vx = -Math.sin(angle) * baseSpeed * 0.6;
      vy = Math.cos(angle) * baseSpeed * 0.6;
    }
    this.setVelocity(vx + this.knockbackVx, vy + this.knockbackVy);

    // 攻击：每1.5秒发射多发符箓
    this.attackTimer -= dt;
    if (this.attackTimer <= 0) {
      this.attackTimer = 1.5 + Math.random() * 0.5;
      this.fireAttack(targetX, targetY);
    }

    // 五行符箓：每5秒随机使用
    this.talismanTimer -= dt;
    if (this.talismanTimer <= 0) {
      this.talismanTimer = 3.5;
      const talismans: Element[] = ['metal', 'wood', 'water', 'fire', 'earth'];
      const t = talismans[Math.floor(Math.random() * talismans.length)];
      this.scene.events.emit('disciple-talisman', this.x, this.y, targetX, targetY, t, this.maxHp, this);
    }

    if (this.hitFlash > 0) this.hitFlash -= dt;
    if (this.flashCooldown > 0) this.flashCooldown -= dt;
    this.syncArt();
  }

  private fireAttack(tx: number, ty: number): void {
    // 发射3发扇形符箓
    const baseAngle = Phaser.Math.Angle.Between(this.x, this.y, tx, ty);
    const dmg = this.damage * 0.5;
    for (let i = -1; i <= 1; i++) {
      const a = baseAngle + i * 0.2;
      this.scene.events.emit('disciple-fire', this.x, this.y,
        this.x + Math.cos(a) * 100, this.y + Math.sin(a) * 100,
        this.element, dmg, this);
    }
    // 火行特性：每发射一次投射物，攻击力永久 +5（三连 = 3 发）
    if (this.element === 'fire') this.damage += HUMANOID_FIRE_ATTACK_GAIN_PER_PROJECTILE * 3;
  }

  /**
   * 同步渲染层（替代原来每帧 `gfx.clear()` + 十几次绘制）。
   *
   * 本体与符环都是烘焙纹理：本体只做 ±5% 半径的呼吸位移，符环整体绕本体旋转
   * （`setRotation` 只改四顶点变换，不重建几何）。
   */
  private syncArt(): void {
    const bob = Math.sin(this.phase * 0.9) * this.radius * 0.05;
    this.art.setPosition(this.x, this.y + bob);
    this.ring.setPosition(this.x, this.y);
    this.ring.setRotation(this.phase * 0.55);

    // 受击闪白：只在状态切换时改一次，别每帧 setTintFill
    const flashing = this.hitFlash > 0;
    if (flashing !== this.tinted) {
      this.tinted = flashing;
      for (const img of [this.art, this.ring]) {
        if (flashing) img.setTintFill(COLORS.WHITE).setAlpha(HIT_FLASH_ALPHA);
        else img.clearTint().setAlpha(1);
      }
    }

    // 血条只在掉血时重设比例，位置每帧跟随
    if (this.hp !== this.lastDrawnHp) this.syncHpBar();
    this.hpBar.follow(this.x, this.y - this.radius - 24);
  }

  /** 同步血条比例（色阶与极低血量由血条自己处理） */
  private syncHpBar(): void {
    this.hpBar.setRatio(this.maxHp > 0 ? this.hp / this.maxHp : 0);
    this.lastDrawnHp = this.hp;
  }

  applySlow(mul: number, duration: number): void {
    if (mul < this.slowMul) this.slowMul = mul;
    this.slowTimer = Math.max(this.slowTimer, duration);
  }
  applyPoison(dps: number, duration: number): void {
    this.poisonDps = Math.max(this.poisonDps, dps);
    this.poisonTimer = Math.max(this.poisonTimer, duration);
  }
  applyKnockback(vx: number, vy: number): void {
    this.knockbackVx = vx;
    this.knockbackVy = vy;
  }

  /** 防御属性 */
  public defense: IDefensible = DefenseSystem.createDefense();

  /** 最近一次实际承受的伤害（含减伤），供飘字系统读取 */
  public lastHitDamage = 0;
  /** 最近一次攻击的五行（土行 30% 五行减伤读取，判定口径同神使 / 神之手） */
  private lastAttackElement: Element = 'none';

  /** 记录本次攻击的五行（伤害结算末尾复位为 none） */
  setAttackElement(el: Element): void {
    this.lastAttackElement = el;
  }

  takeDamage(
    amount: number, skipFlash = false, pierceDesolation = false, opts?: DamageOptions,
  ): boolean {
    if (this.isDead) return true;
    // 末法魔化减伤92%（按最大生命百分比结算的法宝特效除外）；护盾反弹连这一层一起无视
    if (this.magicDesolation && !pierceDesolation && !opts?.ignoreDesolation && !opts?.ignoreAllReduction) amount *= DESOLATION_DAMAGE_MUL;
    // 土行特性：自带 30% 五行减伤（仅对五行攻击生效，普通攻击 / 无属性不减伤）
    if (this.element === 'earth' && this.lastAttackElement !== 'none'
      && !opts?.ignoreElementReduction && !opts?.ignoreAllReduction) {
      amount = ElementReductionSystem.applyReduction(amount, HUMANOID_EARTH_ELEMENT_REDUCTION);
    }
    this.lastAttackElement = 'none';
    // 防御减免（进化飞刃直接跳过这一步）。必须先于护盾：护盾按减伤后的伤害被消耗。
    if (!opts?.ignoreDefense && !opts?.ignoreAllReduction) amount = DefenseSystem.applyDefense(this.defense, amount);
    if (this.earthShield > 0) {
      if (amount >= this.earthShield) {
        amount -= this.earthShield;
        this.earthShield = 0;
      } else {
        this.earthShield -= amount;
        this.lastHitDamage = 0;   // 全被护盾吸收，不掉血
        return false;
      }
    }
    // 伤害统计：在 hp -= 前记录实际落地值（已过魔化 / 护盾 / 防御）
    damageStats.recordRaw(amount, this.hp, this.damageTargetClass);
    this.hp -= amount;
    this.lastHitDamage = amount;
    if (!skipFlash && this.flashCooldown <= 0) {
      this.hitFlash = HIT_FLASH_TIME;
      this.flashCooldown = HIT_FLASH_COOLDOWN;
    }
    if (this.hp <= 0) {
      this.hp = 0;
      this.isDead = true;
      return true;
    }
    return false;
  }

  destroy(fromScene?: boolean): void {
    this.art.destroy();
    this.ring.destroy();
    this.hpBar.destroy();
    super.destroy(fromScene);
  }
}
