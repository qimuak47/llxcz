/**
 * 论星武会玩家角色实体
 *
 * 与主线的差异只在"攻击方式由角色决定"，
 * 其余全部复用主线的 DefenseSystem / DebuffSystem / TreasureSystem 计算逻辑：
 *   - 减伤走 DefenseSystem
 *   - 法宝对法术的加成走 TreasureSystem.getTreasureSpellBonus
 *   - 法宝常驻属性走 TreasureSystem.sumTreasurePassiveBonus（幂等重算，非累加）
 */
import Phaser from 'phaser';
import { PlayerStats, SpellDef, getSpellInterval, getSpellDamage } from '../systems/UpgradeSystem';
import {
  planSpell, ARENA_SPELL_TUNING, getTriggerCooldown, getDeflectCooldown,
  findDeflectSpell,
  SelfSpellEffect, SpellPoint, SpellTrigger,
} from '../systems/SpellRuntime';
import { ArenaCharAppearance } from '../systems/ArenaCharacters';
import { DefenseSystem, IDefensible } from '../systems/DefenseSystem';
import { DebuffSystem, IDebuffable } from '../systems/DebuffSystem';
import { Element } from '../systems/ElementSystem';
import { sumTreasurePassiveBonus, TreasurePassiveBonus } from '../systems/TreasureSystem';
import { ARENA_SPIRIT_REGEN_RATIO } from '../systems/ArenaConfig';
import { FROST_TRAIL } from '../systems/SpellConstants';
import { PLAYER_FOOT_OFFSET } from './PlayerArt';

import { COLORS } from '../utils/colors';
import { WORLD_DEPTH } from '../utils/depth';
/** 攻速基准值：stats.attackSpeed 等于该值时，攻击间隔即为角色的 attackInterval */
/** 玩家碰撞半径（视觉躯干宽 24~27，取半径 13） */
const ARENA_PLAYER_RADIUS = 13;

const BASE_ATTACK_SPEED = 1.5;

/** 攻击前冲的衰减速率（每秒） */
const LUNGE_DAMPING = 10;

export class ArenaPlayer extends Phaser.Physics.Arcade.Sprite {
  public stats: PlayerStats;
  public hp: number;
  /** 灵力：丽塔的核心伤害放大器，随时间回复并在击杀时获得 */
  public spirit: number;
  public characterId: string;
  public appearance: ArenaCharAppearance;
  public defense: IDefensible;
  public debuffContainer: IDebuffable;
  /** 自身五行（用于敌方攻击的相克计算，竞技场玩家无属性） */
  public element: Element = 'none';
  public isDead = false;

  /** 护盾值（坚震甲胄等提供），优先于生命吸收伤害 */
  public shield = 0;
  private shieldTimer = 0;
  /** 坚震甲胄进化后的护盾期防御（护盾存在时才生效） */
  private shieldDefenseBonus = 0;

  /** 法宝常驻加成（由 refreshTreasureBonuses 幂等重算） */
  private treasureBonus: TreasurePassiveBonus = {
    moveSpeed: 0, defense: 0, maxHp: 0, hpRegen: 0, damage: 0, spirit: 0,
  };
  /** 角色基础灵力上限 */
  private baseMaxSpirit: number;

  private gfx: Phaser.GameObjects.Graphics;
  private attackTimer = 0;
  /** 基础攻击间隔（秒），由角色定义 */
  private baseAttackInterval: number;
  private attackType: 'punch' | 'water_bubble';
  private phase = 0;
  private spellTimers: Record<string, number> = {};
  /** 最近目标缓存：事件型法术取靶用 */
  private lastNearest: Phaser.Math.Vector2 | null = null;
  /** 事件型法术内置冷却（按 spell.id） */
  private triggerCooldowns: Record<string, number> = {};
  /** 触发深度：防止事件型法术自我连锁 */
  private triggerDepth = 0;
  private moveDirX = 1;  // 默认朝右
  private moveDirY = 0;
  /** 攻击前冲速度与剩余时间（强化近战"挥拳推进"的体感） */
  private lungeVx = 0;
  private lungeVy = 0;
  private lungeTimer = 0;
  /** 临时移速倍率（青木长生诀等） */
  private speedBuffMul = 1;
  private speedBuffTimer = 0;
  /** 固定移速（绿日光阴）：>0 时覆盖一切乘算修正 */
  private fixedSpeedTimer = 0;
  private fixedSpeedValue = 0;
  /** 残影寒潭：距下一块冰面的剩余时间 / 已静止时长（秒） */
  private frostStepTimer = 0;
  private frostIdleTimer = 0;

  constructor(
    scene: Phaser.Scene, x: number, y: number, stats: PlayerStats,
    characterId: string, appearance: ArenaCharAppearance,
    maxSpirit: number, baseAttackInterval: number, attackType: 'punch' | 'water_bubble',
  ) {
    super(scene, x, y, 'player_body');
    scene.add.existing(this);
    scene.physics.add.existing(this);

    this.stats = stats;
    this.hp = this.effectiveMaxHp;
    this.spirit = 0;
    this.characterId = characterId;
    this.appearance = appearance;
    this.baseMaxSpirit = maxSpirit;
    this.baseAttackInterval = baseAttackInterval;
    this.attackType = attackType;
    this.defense = DefenseSystem.createDefense();
    this.defense.defense = stats.defenseAdd;
    this.debuffContainer = DebuffSystem.createDebuffs();

    const body = this.body as Phaser.Physics.Arcade.Body;
    body.setCollideWorldBounds(true);
    body.enable = true;
    // 碰撞体按视觉主体给：雷决云躯干 24 宽、丽塔身体 27 宽，取半径 13。
    // 原先没设过，body 一直是 1×1 纹理的默认尺寸 —— 既穿模又会漏判投射物。
    const r = ARENA_PLAYER_RADIUS;
    body.setCircle(r, -(r - 1), -(r - 1));
    // 玩家视为"重物"：撞上敌人时把对方推开而不是自己被顶住。
    // 竞技场靠走位躲技能，被小怪卡住比穿模更影响手感。
    body.setImmovable(true);

    this.gfx = scene.add.graphics();
    this.gfx.setDepth(WORLD_DEPTH.FX);
    this.setDepth(WORLD_DEPTH.FX);
  }

  // ===== 派生属性（升级修改 stats，法宝加成独立叠加，互不覆盖）=====

  /** 生命上限 = 升级后的基础值 + 法宝加成 */
  get effectiveMaxHp(): number {
    return this.stats.maxHp + this.treasureBonus.maxHp;
  }

  /** 灵力上限 = 角色基础 + 法宝加成 */
  get maxSpirit(): number {
    return this.baseMaxSpirit + this.treasureBonus.spirit;
  }

  /** 移速 = 升级后的基础值 + 法宝加成，再乘临时增益 */
  get effectiveMoveSpeed(): number {
    if (this.fixedSpeedTimer > 0) return this.fixedSpeedValue;
    return (this.stats.moveSpeed + this.treasureBonus.moveSpeed) * this.speedBuffMul;
  }

  /** 每秒生命恢复 */
  get effectiveHpRegen(): number {
    return this.stats.hpRegen + this.treasureBonus.hpRegen;
  }

  /**
   * 依据当前已装备法宝重算加成。
   * 幂等：反复调用结果一致，不会像原先那样每进一次商店就叠加一次。
   */
  refreshTreasureBonuses(): void {
    this.treasureBonus = sumTreasurePassiveBonus(this.stats.equippedTreasures);
    // 防御的常驻部分交给 DefenseSystem 的 extraDefense，
    // stats.defenseAdd（角色基础 + 升级）作为基础防御
    this.defense.defense = this.stats.defenseAdd;
    this.defense.extraDefense = this.treasureBonus.defense;
    // 生命上限变化后夹紧当前血量
    this.hp = Math.min(this.hp, this.effectiveMaxHp);
    this.spirit = Math.min(this.spirit, this.maxSpirit);
  }

  /**
   * 触发一次短促前冲，用于近战命中的推进感。
   * 由场景在判定命中后调用，避免空挥也在向前位移。
   */
  applyLunge(dirX: number, dirY: number, speed: number, duration: number): void {
    this.lungeVx = dirX * speed;
    this.lungeVy = dirY * speed;
    this.lungeTimer = Math.max(this.lungeTimer, duration);
  }

  /** 获得灵力（击杀奖励等） */
  addSpirit(amount: number): void {
    this.spirit = Math.min(this.maxSpirit, this.spirit + amount);
  }

  /** 设置护盾（吸收伤害，不反弹）；defenseBonus 为坚震甲胄进化后的护盾期防御 */
  setShield(amount: number, duration: number, defenseBonus = 0): void {
    this.shield = Math.max(this.shield, amount);
    this.shieldTimer = Math.max(this.shieldTimer, duration);
    this.shieldDefenseBonus = Math.max(0, defenseBonus);
  }

  /** 当前有效防御（护盾存在期间计入坚震甲胄进化的额外防御） */
  getDefenseTotal(): number {
    const bonus = this.shield > 0 ? this.shieldDefenseBonus : 0;
    return DefenseSystem.getEffectiveDefense(this.defense) + bonus;
  }

  update(dt: number, moveX: number, moveY: number, nearestEnemy: Phaser.Math.Vector2 | null): void {
    if (this.isDead) return;
    this.lastNearest = nearestEnemy;
    this.phase += dt;
    for (const id in this.triggerCooldowns) {
      if (this.triggerCooldowns[id] > 0) this.triggerCooldowns[id] -= dt;
    }

    // 记录移动方向（用于拳击朝向）
    if (moveX !== 0 || moveY !== 0) {
      const len = Math.sqrt(moveX * moveX + moveY * moveY);
      this.moveDirX = moveX / len;
      this.moveDirY = moveY / len;
    }

    // 移动由玩家实体统一施加（含法宝移速加成与临时增益）
    let velX = moveX * this.effectiveMoveSpeed;
    let velY = moveY * this.effectiveMoveSpeed;
    // 攻击前冲：叠加在常规移动之上，短促衰减
    if (this.lungeTimer > 0) {
      this.lungeTimer -= dt;
      velX += this.lungeVx;
      velY += this.lungeVy;
      const damp = Math.min(1, dt * LUNGE_DAMPING);
      this.lungeVx -= this.lungeVx * damp;
      this.lungeVy -= this.lungeVy * damp;
    } else if (this.lungeVx !== 0 || this.lungeVy !== 0) {
      this.lungeVx = 0;
      this.lungeVy = 0;
    }
    this.setVelocity(velX, velY);

    // 灵力回复：按上限比例，上限越高回复越快（丽塔的持续输出来源）
    if (this.spirit < this.maxSpirit) {
      this.addSpirit(this.maxSpirit * ARENA_SPIRIT_REGEN_RATIO * dt);
    }
    // 生命回复
    const regen = this.effectiveHpRegen;
    if (regen > 0 && this.hp < this.effectiveMaxHp) {
      this.heal(regen * dt);
    }
    // 护盾计时
    if (this.shieldTimer > 0) {
      this.shieldTimer -= dt;
      if (this.shieldTimer <= 0) this.shield = 0;
    }
    // 临时移速增益
    if (this.speedBuffTimer > 0) {
      this.speedBuffTimer -= dt;
      if (this.speedBuffTimer <= 0) this.speedBuffMul = 1;
    }
    if (this.fixedSpeedTimer > 0) this.fixedSpeedTimer -= dt;

    // 普通攻击（间隔受攻速影响）
    this.attackTimer -= dt;
    if (this.attackTimer <= 0) {
      const speedRatio = this.stats.attackSpeed / BASE_ATTACK_SPEED;
      this.attackTimer = this.baseAttackInterval / Math.max(0.1, speedRatio);
      this.doAttack(nearestEnemy);
    }

    // 五行法术自动触发
    for (const spell of this.stats.spells) {
      if (spell.trigger !== 'auto') continue;
      const id = spell.id;
      if (this.spellTimers[id] === undefined) this.spellTimers[id] = getSpellInterval(spell, this.stats);
      this.spellTimers[id] -= dt;
      if (this.spellTimers[id] <= 0) {
        this.spellTimers[id] = getSpellInterval(spell, this.stats);
        this.castSpell(spell, nearestEnemy);
      }
    }

    // 移动即施法（残影寒潭）：与主线同一套节奏判定
    this.updateFrostTrail(dt, nearestEnemy, moveX * moveX + moveY * moveY > 0.02);

    this.draw();
  }

  /** 普通攻击：按角色类型分派 */
  private doAttack(nearest: Phaser.Math.Vector2 | null): void {
    if (this.attackType === 'punch') {
      // 雷决云：身前矩形拳击。
      // 朝向优先取最近敌人而非移动方向——近战若跟着移动方向出拳，
      // 站桩或背向敌人时会朝空气挥拳，是手感别扭的主要来源之一。
      let dirX = this.moveDirX;
      let dirY = this.moveDirY;
      if (nearest) {
        const dx = nearest.x - this.x;
        const dy = nearest.y - this.y;
        const d = Math.sqrt(dx * dx + dy * dy);
        if (d > 0.001) {
          dirX = dx / d;
          dirY = dy / d;
        }
      }
      this.scene.events.emit(
        'arena-player-attack', this.x, this.y,
        dirX, dirY, this.stats.damage, 'punch',
      );
    } else {
      // 丽塔：朝最近敌人发射水泡，伤害吃灵力系数
      if (!nearest) return;
      const dmg = this.stats.damage * 0.5 + this.spirit * 0.5;
      const dx = nearest.x - this.x;
      const dy = nearest.y - this.y;
      this.scene.events.emit('arena-player-attack', this.x, this.y, dx, dy, dmg, 'water_bubble');
    }
  }

  /**
   * 施放五行法术。
   * 伤害 = 基础伤害 × 法术倍率 × 法宝五行加成，灵力型法术再吃灵力系数。
   */
  private castSpell(
    spell: SpellDef,
    nearest: Phaser.Math.Vector2 | null,
    source: SpellTrigger = 'auto',
    origin?: SpellPoint,
    opts?: { moving?: boolean; yOffset?: number },
  ): void {
    const plan = planSpell(spell, this.stats, {
      x: this.x, y: this.y + (opts?.yOffset ?? 0),
      nearest, source, origin, moving: opts?.moving,
    }, ARENA_SPELL_TUNING);

    // 与主线同一口径：自损类先扣血，实际代价乘法宝伤害加成后追加进本发伤害
    let paidHp = 0;
    for (const effect of plan.self) paidHp += this.applySelfSpellEffect(effect);
    if (paidHp > 0) {
      for (const w of plan.world) {
        if (w.kind === 'sacrifice' && w.damagePlusPaidHp) {
          w.damage += paidHp * w.paidHpDamageMul;
        }
      }
    }
    if (plan.world.length > 0) this.scene.events.emit('spell-effects', plan.world);
  }

  /**
   * 残影寒潭：走位决定形态（移动铺冰面 / 静止炸霜爆）。
   * 与主线 Player.updateFrostTrail 同一套规则，只是位移来源不同
   * （竞技场由摇杆给的单位向量判断，主线由动画相位自带的 animMoving 判断）。
   */
  private updateFrostTrail(
    dt: number, nearest: Phaser.Math.Vector2 | null, moving: boolean,
  ): void {
    const spell = this.stats.spells.find(s => s.type === 'frostTrail');
    if (!spell) {
      this.frostStepTimer = 0;
      this.frostIdleTimer = 0;
      return;
    }
    if (moving) {
      this.frostIdleTimer = 0;
      this.frostStepTimer -= dt;
      if (this.frostStepTimer > 0) return;
      this.frostStepTimer = FROST_TRAIL.stepInterval;
      this.castSpell(spell, nearest, 'passive', undefined, {
        moving: true, yOffset: PLAYER_FOOT_OFFSET,
      });
      return;
    }
    this.frostStepTimer = 0;
    this.frostIdleTimer += dt;
    if (this.frostIdleTimer < FROST_TRAIL.idleDelay) return;
    this.frostIdleTimer = 0;
    this.castSpell(spell, nearest, 'passive', undefined, {
      moving: false, yOffset: PLAYER_FOOT_OFFSET,
    });
  }

  /**
   * 自身类法术效果：与主线同一套语义，只是落地到 ArenaPlayer 的 API。
   * @returns 本次实际扣掉的生命（焚血符把它原样加进伤害）
   */
  private applySelfSpellEffect(effect: SelfSpellEffect): number {
    switch (effect.kind) {
      case 'buff':
        this.heal(effect.heal);
        this.applySpeedBuff(effect.speedMul, effect.duration);
        return 0;
      case 'shield':
        this.setShield(
          this.effectiveMaxHp * effect.ratio, effect.duration, effect.defenseBonus ?? 0,
        );
        return 0;
      case 'hpCost': {
        // 与主线同一口径：绕过护盾、绕过无敌帧、保底 1 点
        const cost = Math.min(this.hp * effect.ratio, Math.max(0, this.hp - 1));
        if (cost <= 0) return 0;
        this.hp -= cost;
        this.scene.events.emit('arena-hp-cost', this.x, this.y, cost);
        return cost;
      }
    }
    return 0;
  }

  /**
   * 化镜为刃：当前是否有可用的偏转 —— 只查询，不消费冷却。
   * 场景在结算伤害前调用它，决定这一发要不要按 `MIRROR_BLADE.damageTakenMul` 打折。
   */
  public canDeflect(): boolean {
    return findDeflectSpell(this.stats, this.triggerCooldowns) !== null;
  }

  /**
   * 化镜为刃：尝试消费一次偏转。返回本次偏转的伤害（null = 没有该法术或正在冷却）。
   */
  public consumeDeflectCharge(): number | null {
    const spell = findDeflectSpell(this.stats, this.triggerCooldowns);
    if (!spell) return null;
    this.triggerCooldowns[spell.id] = getDeflectCooldown(spell);
    return getSpellDamage(spell, this.stats) ?? 0;
  }

  /** 引雷印：持有该常驻法术时返回其定义（每层引爆倍率在 damageMul 里） */
  public getThunderMarkSpell(): SpellDef | undefined {
    return this.stats.spells.find(s => s.type === 'thunderMark');
  }

  /** 事件型法术统一入口（onHit / onDamaged / onKill），与主线同构 */
  public notifySpellTrigger(source: SpellTrigger, origin?: SpellPoint): void {
    if (this.triggerDepth > 0) return;
    // 已阵亡不再触发（与主线同口径）
    if (this.isDead || this.hp <= 0) return;
    if (!this.stats.spells.some(s => s.trigger === source)) return;

    this.triggerDepth++;
    try {
      for (const spell of this.stats.spells) {
        if (spell.trigger !== source) continue;
        if ((this.triggerCooldowns[spell.id] ?? 0) > 0) continue;
        this.triggerCooldowns[spell.id] = getTriggerCooldown(spell);
        this.castSpell(spell, this.lastNearest, source, origin);
      }
    } finally {
      this.triggerDepth--;
    }
  }

  /**
   * 造成伤害经过护盾与防御减免。
   * `origin` 为攻击来源坐标，供受击响应类法术（罡气反震）取朝向。
   */
  takeDamage(amount: number, origin?: SpellPoint): void {
    if (this.isDead) return;
    let remain = amount;
    // 护盾优先吸收
    if (this.shield > 0) {
      const absorbed = Math.min(this.shield, remain);
      this.shield -= absorbed;
      remain -= absorbed;
      if (this.shield <= 0) this.shieldTimer = 0;
    }
    if (remain > 0) {
      const reduced = Math.max(1, remain - this.getDefenseTotal());
      this.hp -= reduced;
      if (this.hp <= 0) {
        this.hp = 0;
        this.isDead = true;
      } else {
        // 只有真的掉血才触发受击响应；护盾全吸收不算「受伤」
        this.notifySpellTrigger('onDamaged', origin);
      }
    }
  }

  heal(amount: number): void {
    this.hp = Math.min(this.effectiveMaxHp, this.hp + amount);
  }

  /** 施加临时移速增益 */
  applySpeedBuff(mul: number, duration: number): void {
    this.speedBuffMul = Math.max(this.speedBuffMul, mul);
    this.speedBuffTimer = Math.max(this.speedBuffTimer, duration);
  }

  /** 固定移速：覆盖而非乘算（绿日光阴），期间不受减速影响 */
  applyFixedSpeed(value: number, duration: number): void {
    this.fixedSpeedValue = value;
    this.fixedSpeedTimer = Math.max(this.fixedSpeedTimer, duration);
  }

  private draw(): void {
    this.gfx.clear();
    const x = this.x, y = this.y;
    const px = 3;  // 像素大小

    if (this.appearance === 'leijueyun') {
      // 雷决云：精细16位像素风格人形（红衣武者）
      // 头发（黑色）
      this.gfx.fillStyle(COLORS.ENEMY_BOSS, 1);
      this.gfx.fillRect(x - 4 * px, y - 9 * px, 8 * px, 2 * px);
      this.gfx.fillRect(x - 5 * px, y - 8 * px, 2 * px, 2 * px);
      this.gfx.fillRect(x + 3 * px, y - 8 * px, 2 * px, 2 * px);
      // 脸部
      this.gfx.fillStyle(COLORS.SKIN, 1);
      this.gfx.fillRect(x - 4 * px, y - 7 * px, 8 * px, 4 * px);
      // 眼睛
      this.gfx.fillStyle(COLORS.BLACK, 1);
      this.gfx.fillRect(x - 3 * px, y - 6 * px, 1 * px, 2 * px);
      this.gfx.fillRect(x + 2 * px, y - 6 * px, 1 * px, 2 * px);
      // 嘴
      this.gfx.fillStyle(COLORS.HP_FILL_LOW, 1);
      this.gfx.fillRect(x - 1 * px, y - 4 * px, 2 * px, 1 * px);
      // 身体（红色武者服）
      this.gfx.fillStyle(0xc62828, 1);
      this.gfx.fillRect(x - 4 * px, y - 3 * px, 8 * px, 6 * px);
      // 腰带（金色）
      this.gfx.fillStyle(COLORS.TEXT_GOLD, 1);
      this.gfx.fillRect(x - 4 * px, y, 8 * px, 1 * px);
      // 手臂
      this.gfx.fillStyle(0xc62828, 1);
      this.gfx.fillRect(x - 6 * px, y - 2 * px, 2 * px, 4 * px);
      this.gfx.fillRect(x + 4 * px, y - 2 * px, 2 * px, 4 * px);
      // 拳头
      this.gfx.fillStyle(COLORS.SKIN, 1);
      this.gfx.fillRect(x - 6 * px, y + 2 * px, 2 * px, 2 * px);
      this.gfx.fillRect(x + 4 * px, y + 2 * px, 2 * px, 2 * px);
      // 腿
      this.gfx.fillStyle(COLORS.ENEMY_BOSS, 1);
      this.gfx.fillRect(x - 3 * px, y + 3 * px, 2 * px, 4 * px);
      this.gfx.fillRect(x + 1 * px, y + 3 * px, 2 * px, 4 * px);
      // 靴子
      this.gfx.fillStyle(0x4a148c, 1);
      this.gfx.fillRect(x - 3 * px, y + 6 * px, 2 * px, 1 * px);
      this.gfx.fillRect(x + 1 * px, y + 6 * px, 2 * px, 1 * px);
    } else if (this.appearance === 'lita') {
      // 丽塔：精细16位像素风格黑金色海獭
      // 尾巴（黑色带金尖）
      this.gfx.fillStyle(COLORS.ENEMY_BOSS, 1);
      this.gfx.fillRect(x + 4 * px, y - 1 * px, 4 * px, 3 * px);
      this.gfx.fillStyle(COLORS.TEXT_GOLD, 1);
      this.gfx.fillRect(x + 7 * px, y - 1 * px, 1 * px, 3 * px);
      // 身体（黑色椭圆）
      this.gfx.fillStyle(COLORS.ENEMY_BOSS, 1);
      this.gfx.fillRect(x - 5 * px, y - 3 * px, 9 * px, 7 * px);
      this.gfx.fillRect(x - 4 * px, y - 4 * px, 7 * px, 1 * px);
      this.gfx.fillRect(x - 4 * px, y + 4 * px, 7 * px, 1 * px);
      // 金色腹部
      this.gfx.fillStyle(COLORS.TEXT_GOLD, 1);
      this.gfx.fillRect(x - 3 * px, y - 1 * px, 5 * px, 4 * px);
      this.gfx.fillRect(x - 2 * px, y - 2 * px, 3 * px, 1 * px);
      // 头部
      this.gfx.fillStyle(COLORS.ENEMY_BOSS, 1);
      this.gfx.fillRect(x - 5 * px, y - 8 * px, 8 * px, 5 * px);
      this.gfx.fillRect(x - 4 * px, y - 9 * px, 6 * px, 1 * px);
      // 金色脸部
      this.gfx.fillStyle(COLORS.TEXT_GOLD, 1);
      this.gfx.fillRect(x - 4 * px, y - 7 * px, 6 * px, 3 * px);
      // 眼睛
      this.gfx.fillStyle(COLORS.BLACK, 1);
      this.gfx.fillRect(x - 3 * px, y - 6 * px, 1 * px, 2 * px);
      this.gfx.fillRect(x + 1 * px, y - 6 * px, 1 * px, 2 * px);
      // 眼睛高光
      this.gfx.fillStyle(COLORS.WHITE, 1);
      this.gfx.fillRect(x - 3 * px, y - 6 * px, 1 * px, 1 * px);
      this.gfx.fillRect(x + 1 * px, y - 6 * px, 1 * px, 1 * px);
      // 鼻子
      this.gfx.fillStyle(COLORS.DANGER, 1);
      this.gfx.fillRect(x - 1 * px, y - 5 * px, 2 * px, 1 * px);
      // 耳朵
      this.gfx.fillStyle(COLORS.ENEMY_BOSS, 1);
      this.gfx.fillRect(x - 5 * px, y - 9 * px, 1 * px, 2 * px);
      this.gfx.fillRect(x + 3 * px, y - 9 * px, 1 * px, 2 * px);
      // 小爪子
      this.gfx.fillStyle(COLORS.TEXT_GOLD, 1);
      this.gfx.fillRect(x - 6 * px, y + 1 * px, 2 * px, 2 * px);
      this.gfx.fillRect(x + 4 * px, y + 1 * px, 2 * px, 2 * px);
    }

    // 护盾光环
    if (this.shield > 0) {
      const pulse = 1 + Math.sin(this.phase * 6) * 0.08;
      this.gfx.lineStyle(2, COLORS.ELEMENT_EARTH, 0.8);
      this.gfx.strokeCircle(x, y, 26 * pulse);
    }
  }

  destroy(fromScene?: boolean): void {
    this.gfx.destroy();
    super.destroy(fromScene);
  }
}
