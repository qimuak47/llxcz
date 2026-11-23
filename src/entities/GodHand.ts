/**
 * 神之手 - 天劫一轮5神使后降临的最终boss
 * 不限制玩家移动，具有全部五行能力，每3秒轮流使用
 * 血量为土行神使的2倍
 */
import Phaser from 'phaser';
import { COLORS } from '../utils/colors';
import { Element } from '../systems/ElementSystem';
import { DefenseSystem, IDefensible, ElementReductionSystem, DESOLATION_DAMAGE_MUL, DamageOptions } from '../systems/DefenseSystem';
import { damageStats, DOT_DETAIL_SLOT } from '../systems/DamageStats';
import { MarkState, createMarkState, tickMarks } from '../systems/MarkSystem';

import { WORLD_DEPTH } from '../utils/depth';

/** 神之手基础参数（图鉴与局内共用） */
export const GOD_HAND_STATS = {
  /** 基础生命（乘天劫时间倍率，上限 hpCap） */
  baseHp: 1800,
  hpCap: 20000,
  /** 基础攻击 */
  damage: 80,
  defense: 30,
  /** 追踪移速 */
  moveSpeed: 60,
  /** 五行减伤率 */
  elementReduction: 0.4,
  /** 不屈：单次受击最多扣除的生命值（不管原始伤害多高） */
  maxHpLossPerHit: 300,
  /** 不屈：每秒最多失去的最大生命比例 */
  maxHpLossPerSecond: 0.15,
  /** 存在多少秒后狂暴 */
  enrageSeconds: 60,
  /** 狂暴伤害倍率（+100%，即在基础攻击上翻倍） */
  enrageDamageMul: 2.0,
  /** 每秒回血比例 */
  regenRatio: 0.02,
} as const;

/** 最终决战（第三只）神之手的五行减伤（普通 40% → 决战 80%） */
export const FINAL_GOD_HAND_ELEMENT_REDUCTION = 0.8;

export class GodHand extends Phaser.Physics.Arcade.Sprite {
  public hp: number;
  public maxHp: number;
  public damage: number;
  /** 死战 BUFF 倍率（最终决战专用，每 5 秒 +0.1，默认 1） */
  public finalBattleDamageMul = 1;
  /** 计入死战 BUFF 后的实际攻击力 */
  public get attackDamage(): number {
    return this.damage * this.finalBattleDamageMul;
  }
  public element: Element = 'none';
  public name = '神之手';
  public radius = 50;
  private gfx: Phaser.GameObjects.Graphics;
  private hpBar: Phaser.GameObjects.Graphics;
  private phase = 0;
  private hitFlash = 0;
  /** 当前攻击五行（轮换） */
  private currentAttackIndex = 0;
  private attackTimer = 2;
  /** 巨石列表（土行技能） */
  private rocks: { angle: number; dist: number; spin: number; shape: number[] }[] = [];
  private rockTimer = 0;

  public isDead = false;
  /** 末法魔化 */
  public magicDesolation = false;

  // ===== 减益状态（与弟子 / 神使同一套语义，见 Envoy.cleanseTimer）=====
  /** 减速剩余时间与倍率 */
  public slowTimer = 0;
  public slowMul = 1;
  /** 中毒剩余时间与每秒伤害 */
  public poisonTimer = 0;
  public poisonDps = 0;
  /** 重伤剩余时间（回血被压制） */
  public grievousTimer = 0;
  /** 引雷印状态；五行反应仍只挂妖兽 */
  public marks: MarkState = createMarkState();
  public thunderPopPending = 0;
  /** 自我驱散计时：与土行神使同为 3 秒节奏 */
  private cleanseTimer = 3;

  constructor(scene: Phaser.Scene, x: number, y: number, hp: number) {
    super(scene, x, y, 'enemy_body');
    scene.add.existing(this);
    scene.physics.add.existing(this);

    this.maxHp = hp;
    this.hp = hp;
    this.damage = GOD_HAND_STATS.damage;
    this.defense.defense = GOD_HAND_STATS.defense;

    this.setCircle(this.radius, 0, 0);
    this.setCollideWorldBounds(true);
    this.setDepth(WORLD_DEPTH.PLAYER);

    this.gfx = scene.add.graphics();
    this.gfx.setDepth(WORLD_DEPTH.PLAYER);
    this.hpBar = scene.add.graphics();
    this.hpBar.setDepth(WORLD_DEPTH.WORLD_TOP_2);
  }

  /** 存在时间（用于狂暴） */
  private aliveTime = 0;
  /** 是否狂暴 */
  public enraged = false;

  /**
   * 施加减速。
   *
   * Boss 抗性：减速**最多到 50%**（`slowMul` 不低于 0.5）。
   * 玩家法术里"定身"是用 `applySlow(0, …)` 表达的，直接照搬会把神之手钉在原地；
   * 这里夹到 0.5 后，定身类法术对 Boss 等价于"强减速"，控制链仍然成立但不会锁死。
   */
  applySlow(mul: number, duration: number): void {
    this.slowMul = Math.min(this.slowMul, Math.max(0.5, mul));
    this.slowTimer = Math.max(this.slowTimer, duration);
  }

  /** 施加中毒（dps 为每秒伤害） */
  applyPoison(dps: number, duration: number): void {
    this.poisonDps = Math.max(this.poisonDps, dps);
    this.poisonTimer = Math.max(this.poisonTimer, duration);
  }

  /** 施加重伤（压制回血） */
  applyGrievous(duration: number): void {
    this.grievousTimer = Math.max(this.grievousTimer, duration);
  }

  /**
   * 自我驱散：清空减速 / 中毒 / 重伤，并给一圈金色闪光作为可读反馈。
   *
   * 只在**确实有减益被清掉**时闪光：神之手体积大，若按 3 秒节奏常驻闪光，
   * 会在整场战斗里一直爆黄光（土行神使体积小、且是"标志性被动"，所以常亮）。
   */
  private cleanseSelf(): void {
    const had = this.slowTimer > 0 || this.poisonTimer > 0 || this.grievousTimer > 0;
    this.slowTimer = 0;
    this.slowMul = 1;
    this.poisonTimer = 0;
    this.poisonDps = 0;
    this.grievousTimer = 0;
    if (!had) return;

    this.hitFlash = 0.12;
    const ring = this.scene.add.circle(this.x, this.y, 30, COLORS.LIGHTNING, 0.35)
      .setStrokeStyle(4, COLORS.LIGHTNING, 0.9)
      .setDepth(WORLD_DEPTH.FX_LOW);
    this.scene.tweens.add({
      targets: ring, scale: 2.6, alpha: 0, duration: 420, ease: 'Cubic.out',
      onComplete: () => ring.destroy(),
    });
    this.scene.events.emit('godhand-cleanse', this.x, this.y);
  }

  update(dt: number, targetX: number, targetY: number): void {
    if (this.isDead) return;
    this.phase += dt * 1.5;
    this.aliveTime += dt;
    DefenseSystem.updateDefense(this.defense, dt);

    // 减益衰减
    if (this.slowTimer > 0) {
      this.slowTimer -= dt;
      if (this.slowTimer <= 0) this.slowMul = 1;
    }
    if (this.poisonTimer > 0) {
      this.poisonTimer -= dt;
      const prevDot = damageStats.setTagSlot('other', DOT_DETAIL_SLOT);
      try {
        this.takeDamage(this.poisonDps * dt, true);
      } finally {
        damageStats.restoreTag(prevDot);
      }
      if (this.poisonTimer <= 0) this.poisonDps = 0;
      // 中毒可能把血打空
      if (this.isDead) return;
    }
    if (this.grievousTimer > 0) this.grievousTimer -= dt;
    const markTick = tickMarks(this.marks, dt);
    if (markTick.thunderPop > 0) this.thunderPopPending += markTick.thunderPop;

    // 自我驱散：每 3 秒清空自身全部减益（土行神使同款）
    this.cleanseTimer -= dt;
    if (this.cleanseTimer <= 0) {
      this.cleanseTimer = 3;
      this.cleanseSelf();
    }

    // 不屈：每秒重置伤害计数
    this.damageTimer += dt;
    if (this.damageTimer >= 1.0) {
      this.damageTimer = 0;
      this.damageThisSecond = 0;
    }

    // 存活到达阈值后狂暴：伤害+50%，攻击间隔-50%
    if (!this.enraged && this.aliveTime >= GOD_HAND_STATS.enrageSeconds) {
      this.enraged = true;
      this.damage = Math.round(this.damage * GOD_HAND_STATS.enrageDamageMul);
    }

    // 缓慢移动追踪玩家
    const angle = Phaser.Math.Angle.Between(this.x, this.y, targetX, targetY);
    const dist = Phaser.Math.Distance.Between(this.x, this.y, targetX, targetY);
    if (dist > 250) {
      const sp = GOD_HAND_STATS.moveSpeed * this.slowMul;
      this.setVelocity(Math.cos(angle) * sp, Math.sin(angle) * sp);
    } else {
      this.setVelocity(0, 0);
    }

    // 攻击空档回血（重伤时压到 20%，与木行神使的重伤口径一致）
    const regenMul = this.grievousTimer > 0 ? 0.2 : 1;
    this.hp = Math.min(this.maxHp, this.hp + this.maxHp * GOD_HAND_STATS.regenRatio * regenMul * dt);

    // 攻击轮换：金木水火土，每3秒一次（狂暴后1.5秒）
    this.attackTimer -= dt;
    if (this.attackTimer <= 0) {
      this.attackTimer = this.enraged ? 1.5 : 3;
      const attacks: Element[] = ['metal', 'wood', 'water', 'fire', 'earth'];
      const currentElement = attacks[this.currentAttackIndex % 5];
      this.currentAttackIndex++;
      this.fireAttack(currentElement, targetX, targetY);
    }

    // 巨石旋转更新（旋转加快）
    if (this.rocks.length > 0) {
      this.rockTimer -= dt;
      for (const r of this.rocks) {
        r.angle += dt * 3;  // 旋转加快
        r.spin += dt * 0.7; // 自转
      }
      if (this.rockTimer <= 0) {
        // 巨石变成投射物攻击玩家
        this.launchRocks(targetX, targetY);
        this.rocks = [];
      }
    }

    if (this.hitFlash > 0) this.hitFlash -= dt;
    this.draw();
  }

  /** 巨石结束后变成投射物 */
  private launchRocks(tx: number, ty: number): void {
    for (const r of this.rocks) {
      const rx = this.x + Math.cos(r.angle) * r.dist;
      const ry = this.y + Math.sin(r.angle) * r.dist;
      const angle = Phaser.Math.Angle.Between(rx, ry, tx, ty);
      const speed = 300;
      this.scene.events.emit('godhand-rock-launch', rx, ry, Math.cos(angle) * speed, Math.sin(angle) * speed, this.attackDamage * 2);
    }
  }

  /** 获取巨石位置（用于碰撞检测） */
  getRockPositions(): { x: number; y: number }[] {
    return this.rocks.map(r => ({
      x: this.x + Math.cos(r.angle) * r.dist,
      y: this.y + Math.sin(r.angle) * r.dist,
    }));
  }

  private fireAttack(element: Element, tx: number, ty: number): void {
    switch (element) {
      case 'metal':
        this.scene.events.emit('godhand-metal', this.x, this.y, tx, ty, this.attackDamage);
        break;
      case 'wood':
        this.scene.events.emit('godhand-wood', this.x, this.y, tx, ty, this.attackDamage * 0.5);
        break;
      case 'water':
        this.scene.events.emit('godhand-water', this.x, this.y, tx, ty, this.attackDamage * 0.6);
        break;
      case 'fire':
        this.scene.events.emit('godhand-fire', this.x, this.y, this.attackDamage * 1.5);
        break;
      case 'earth':
        this.summonRocks(6, this.attackDamage);
        break;
    }
  }

  /** 召唤巨石围绕旋转 */
  summonRocks(count: number, _dmg: number): void {
    this.rocks = [];
    for (let i = 0; i < count; i++) {
      this.rocks.push({
        angle: (i / count) * Math.PI * 2,
        dist: 80,
        // 每块石头自转速度略不同，避免整圈同步旋转像贴图
        spin: Math.random() * Math.PI * 2,
        // 七边形轮廓半径：固定下来，逐帧只做旋转，形状保持一致
        shape: Array.from({ length: 7 }, (_, k) => (k % 2 === 0 ? 1 : 0.82) + Math.random() * 0.14),
      });
    }
    this.rockTimer = 10;
  }

  private draw(): void {
    this.gfx.clear();
    const flashing = this.hitFlash > 0;
    const r = this.radius;
    const palmColor = flashing ? COLORS.WHITE : 0xfff8e1;  // 淡黄色
    const palmShadow = flashing ? COLORS.WHITE : COLORS.SKIN;

    // 外层神圣光晕
    this.gfx.fillStyle(COLORS.WHITE, 0.08);
    this.gfx.fillCircle(this.x, this.y, r + 25);
    this.gfx.fillStyle(COLORS.TEXT_GOLD, 0.12);
    this.gfx.fillCircle(this.x, this.y, r + 15);

    // 手掌主体（竖向椭圆，模拟手掌）
    this.gfx.fillStyle(palmColor, 0.95);
    this.gfx.fillEllipse(this.x, this.y + 5, r * 1.4, r * 1.6);
    // 手掌阴影
    this.gfx.fillStyle(palmShadow, 0.5);
    this.gfx.fillEllipse(this.x - 5, this.y + 8, r * 1.2, r * 1.4);

    // 无畏印：五指向上张开（食指/中指/无名指/小指+拇指）
    // 拇指（左侧，稍短）
    this.gfx.fillStyle(palmColor, 1);
    this.gfx.fillEllipse(this.x - r * 0.7, this.y - r * 0.2, r * 0.35, r * 0.7);
    // 食指（左上，伸直）
    this.gfx.fillEllipse(this.x - r * 0.45, this.y - r * 0.9, r * 0.28, r * 0.9);
    // 中指（中上，最高）
    this.gfx.fillEllipse(this.x, this.y - r * 1.0, r * 0.28, r * 1.0);
    // 无名指（右上）
    this.gfx.fillEllipse(this.x + r * 0.45, this.y - r * 0.9, r * 0.28, r * 0.9);
    // 小指（右侧，稍短）
    this.gfx.fillEllipse(this.x + r * 0.75, this.y - r * 0.5, r * 0.25, r * 0.7);

    // 手指关节高光
    this.gfx.fillStyle(COLORS.WHITE, 0.4);
    this.gfx.fillEllipse(this.x - r * 0.45, this.y - r * 1.1, r * 0.1, r * 0.3);
    this.gfx.fillEllipse(this.x, this.y - r * 1.2, r * 0.1, r * 0.3);
    this.gfx.fillEllipse(this.x + r * 0.45, this.y - r * 1.1, r * 0.1, r * 0.3);

    // 手掌中心法印（旋转的金色符文）
    this.gfx.lineStyle(2, COLORS.TEXT_GOLD, 0.9);
    this.gfx.strokeCircle(this.x, this.y + 5, r * 0.35);
    this.gfx.lineStyle(1.5, 0xff8f00, 0.7);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + this.phase * 0.3;
      this.gfx.lineBetween(this.x, this.y + 5, this.x + Math.cos(a) * r * 0.3, this.y + 5 + Math.sin(a) * r * 0.3);
    }
    // 中心点
    this.gfx.fillStyle(COLORS.TEXT_GOLD, 1);
    this.gfx.fillCircle(this.x, this.y + 5, r * 0.12);

    // 狂暴状态：红色光环
    if (this.enraged) {
      this.gfx.lineStyle(4, COLORS.DANGER, 0.6 + Math.sin(this.phase * 3) * 0.2);
      this.gfx.strokeCircle(this.x, this.y, r + 20);
    }

    // 巨石：七边形岩块（投影 + 暗面 + 亮面 + 裂纹），自转
    const ROCK_R = 17;
    for (const rock of this.rocks) {
      const rx = this.x + Math.cos(rock.angle) * rock.dist;
      const ry = this.y + Math.sin(rock.angle) * rock.dist;
      const pts: Phaser.Geom.Point[] = [];
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * Math.PI * 2 + rock.spin;
        const rr = ROCK_R * rock.shape[i];
        pts.push(new Phaser.Geom.Point(rx + Math.cos(a) * rr, ry + Math.sin(a) * rr));
      }
      // 投影
      this.gfx.fillStyle(COLORS.BLACK, 0.3);
      this.gfx.fillPoints(pts.map(p => new Phaser.Geom.Point(p.x + 2, p.y + 3)), true);
      // 主体（深赭石，与地面拉开）
      this.gfx.fillStyle(0x6d4c41, 1);
      this.gfx.fillPoints(pts, true);
      // 背光面（左下暗一档）
      const dark = pts.map(p => new Phaser.Geom.Point(rx + (p.x - rx) * 0.66 - 3, ry + (p.y - ry) * 0.66 + 3));
      this.gfx.fillStyle(0x2e1b16, 0.6);
      this.gfx.fillPoints(dark, true);
      // 受光面（右上提亮）
      const lit = pts.map(p => new Phaser.Geom.Point(rx + (p.x - rx) * 0.46 + 4, ry + (p.y - ry) * 0.46 - 4));
      this.gfx.fillStyle(0xc4a493, 0.55);
      this.gfx.fillPoints(lit, true);
      // 裂纹
      this.gfx.lineStyle(1.4, 0x2e1b16, 0.85);
      this.gfx.beginPath();
      this.gfx.moveTo(rx - 6, ry - 8);
      this.gfx.lineTo(rx - 1, ry - 1);
      this.gfx.lineTo(rx - 5, ry + 5);
      this.gfx.strokePath();
      // 外轮廓
      this.gfx.lineStyle(1.6, 0x2e1b16, 0.7);
      this.gfx.strokePoints(pts, true, true);
    }

    // 血条：黑底红条 + 金色端帽（去掉原先 5 条 1px 手画"五彩边框"）
    this.hpBar.clear();
    const bw = 120;
    const bh = 6;
    const bx = this.x - bw / 2;
    const by = this.y - r - 30;
    const ratio = Math.max(0, this.hp / this.maxHp);
    // 外框
    this.hpBar.fillStyle(COLORS.BLACK, 0.55);
    this.hpBar.fillRoundedRect(bx - 4, by - 4, bw + 8, bh + 8, 3);
    this.hpBar.lineStyle(1, COLORS.TEXT_GOLD, 0.7);
    this.hpBar.strokeRoundedRect(bx - 4, by - 4, bw + 8, bh + 8, 3);
    // 轨道
    this.hpBar.fillStyle(COLORS.HP_BG, 1);
    this.hpBar.fillRect(bx, by, bw, bh);
    // 血量
    this.hpBar.fillStyle(COLORS.DANGER, 1);
    this.hpBar.fillRect(bx, by, bw * ratio, bh);
    // 顶部高光条
    this.hpBar.fillStyle(0xff8a80, 0.8);
    this.hpBar.fillRect(bx, by, bw * ratio, 2);
    // 金色端帽
    this.hpBar.fillStyle(COLORS.TEXT_GOLD, 0.95);
    this.hpBar.fillRect(bx - 3, by - 1, 2, bh + 2);
    this.hpBar.fillRect(bx + bw + 1, by - 1, 2, bh + 2);
  }

  /** 防御属性 */
  public defense: IDefensible = DefenseSystem.createDefense();
  /** 最近一次实际承受的伤害（含减伤），供飘字系统读取 */
  public lastHitDamage = 0;
  /** 五行减伤率（40%） */
  public elementReduction: number = GOD_HAND_STATS.elementReduction;
  private lastAttackElement: Element = 'none';

  setAttackElement(el: Element): void {
    this.lastAttackElement = el;
  }

  /** 不屈：每秒最多失去固定比例的最大生命 */
  private damageThisSecond = 0;
  private damageTimer = 0;

  takeDamage(amount: number, skipFlash = false, opts?: DamageOptions): boolean {
    if (this.isDead) return true;
    // 末法魔化减伤；护盾反弹连这一层一起无视
    if (this.magicDesolation && !opts?.ignoreAllReduction) amount *= DESOLATION_DAMAGE_MUL;
    // 五行减伤（护盾反弹无视）
    if (this.lastAttackElement !== 'none' && !opts?.ignoreAllReduction) {
      amount = ElementReductionSystem.applyReduction(amount, this.elementReduction);
    }
    // 不屈·单次上限：不管这一击原始伤害多高，本次结算最多按 300 点计算
    // —— 这条**不**受 ignoreAllReduction 影响：它是防一击秒杀的设计底线，
    // 不是「减伤百分比」，护盾反弹若绕过它就变成了处决。
    amount = Math.min(amount, GOD_HAND_STATS.maxHpLossPerHit);
    // 不屈·每秒上限：每秒最多失去固定比例的最大生命
    const maxDamagePerSecond = this.maxHp * GOD_HAND_STATS.maxHpLossPerSecond;
    if (this.damageThisSecond + amount > maxDamagePerSecond) {
      amount = Math.max(0, maxDamagePerSecond - this.damageThisSecond);
    }
    if (amount <= 0) {
      this.lastHitDamage = 0;   // 不屈上限吃满，本秒不再掉血
      return false;
    }
    this.damageThisSecond += amount;
    // 防御减免（护盾反弹无视）
    if (!opts?.ignoreAllReduction) amount = DefenseSystem.applyDefense(this.defense, amount);
    // 伤害统计：不屈 / 五行减伤 / 防御都已结算完，记录实际扣血
    damageStats.recordRaw(amount, this.hp);
    this.hp -= amount;
    this.lastHitDamage = amount;
    this.lastAttackElement = 'none';
    if (!skipFlash) this.hitFlash = 0.08;
    if (this.hp <= 0) {
      this.hp = 0;
      this.isDead = true;
      return true;
    }
    return false;
  }

  destroy(fromScene?: boolean): void {
    this.gfx.destroy();
    this.hpBar.destroy();
    super.destroy(fromScene);
  }
}
