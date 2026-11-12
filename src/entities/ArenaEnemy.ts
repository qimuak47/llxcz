/**
 * 论星武会敌人实体 - 独立于旧模块
 * 根据 ArenaEnemyDef 创建敌人，有独立的行为逻辑
 */
import Phaser from 'phaser';
import { ArenaEnemyDef } from '../systems/ArenaEnemies';
import { ELEMENT_COLORS } from '../systems/ElementSystem';
import { DefenseSystem, IDefensible } from '../systems/DefenseSystem';
import { MarkState, createMarkState, tickMarks } from '../systems/MarkSystem';

import { COLORS } from '../utils/colors';
import { WORLD_DEPTH } from '../utils/depth';
/** 击退衰减速率（每秒），越大衰减越快、推得越短促 */
const KNOCKBACK_DAMPING = 9;

/**
 * 各外观的碰撞半径。
 *
 * 原先统一 20（icosahedron 40），与视觉完全错位：
 * 多面体类视觉半径 35~40，碰撞只有 20 —— 看起来重叠了一大半；
 * 人形类视觉 12~14，碰撞 20 反而比身体大，会"隔空碰撞"。
 *
 * 取值 = 视觉主体外接半径 × 0.8：
 * 不取满是因为视觉含头部、翅膀、火焰光晕等装饰，用满会显得碰不到就弹开；
 * 也不取太小，否则又回到"叠在一起"。光晕、翅膀这类纯特效不计入。
 */
const HIT_RADIUS_BY_APPEARANCE: Record<ArenaEnemyDef['appearance'], number> = {
  disciple: 12,        // 长袍三角 ±12
  ancestor: 14,        // 下摆/袖口 ±14
  crow_man: 12,        // 黑袍 24 宽（翅膀是特效，不计）
  fire_giant: 16,      // 身体椭圆 28×36
  blue_robe: 12,       // 蓝袍 24 宽
  icosahedron: 28,     // 视觉 r=35
  octahedron: 30,      // 视觉 r=38
  dodecahedron: 30,    // 视觉 r=38
  cube: 29,            // 视觉 r=36
  tetrahedron: 32,     // 视觉 r=40
};

export class ArenaEnemy extends Phaser.Physics.Arcade.Sprite {
  public def: ArenaEnemyDef;
  public hp: number;
  public maxHp: number;
  public damage: number;
  public defense: IDefensible;
  public element: string;
  public isDead = false;
  /** 是否为召唤物（东何定的召唤技能生成） */
  public isSummon = false;
  /** 碰撞半径。近战判定需要把敌人体积计入，否则边缘目标会被漏掉 */
  public hitRadius: number;
  /** 被击退的速度：叠加在 AI 速度之上并自然衰减 */
  private knockbackVx = 0;
  private knockbackVy = 0;
  public spirit: number;
  public maxSpirit: number;
  /** 移动速度倍率，1.0 = 未减速 */
  public slowMul = 1.0;
  /** 减速剩余时间 */
  public slowTimer = 0;
  /** 命中印记（五行反应 / 引雷印），与主线共用 MarkSystem 的规则 */
  public marks: MarkState = createMarkState();
  /** 引雷印已到期、等待 ArenaScene 引爆的层数 */
  public thunderPopPending = 0;

  private gfx: Phaser.GameObjects.Graphics;
  private attackTimer = 0;
  private phase = 0;
  private targetX = 0;
  private targetY = 0;
  private bossFlashTimer = 0;

  constructor(scene: Phaser.Scene, x: number, y: number, def: ArenaEnemyDef) {
    super(scene, x, y, 'proj_body');
    scene.add.existing(this);
    scene.physics.add.existing(this);

    this.def = def;
    this.hp = def.hp;
    this.maxHp = def.hp;
    this.damage = def.damage;
    this.element = def.element;
    this.spirit = def.spirit;
    this.maxSpirit = def.spirit;
    this.defense = DefenseSystem.createDefense();
    this.defense.defense = def.defense;

    const body = this.body as Phaser.Physics.Arcade.Body;
    const r = HIT_RADIUS_BY_APPEARANCE[def.appearance] ?? 20;
    body.setCircle(r, -(r - 1), -(r - 1));  // 纹理1x1，负偏移使碰撞框居中
    this.hitRadius = r;
    body.setCollideWorldBounds(true);
    // 质量按体积给：大个子推小个子，避免小怪把巨物顶开
    body.setMass(Math.max(1, Math.round(r / 8)));

    this.gfx = scene.add.graphics();
    this.gfx.setDepth(WORLD_DEPTH.PLAYER);
    this.setDepth(WORLD_DEPTH.PLAYER);
  }

  update(dt: number, targetX: number, targetY: number, _playerX: number, _playerY: number): void {
    if (this.isDead) return;
    this.phase += dt;
    this.attackTimer -= dt;
    if (this.bossFlashTimer > 0) this.bossFlashTimer -= dt;

    // 减速计时：取所有来源中最严格的倍率，计时取最长
    if (this.slowTimer > 0) {
      this.slowTimer -= dt;
      if (this.slowTimer <= 0) {
        this.slowTimer = 0;
        this.slowMul = 1.0;
      }
    }

    // 命中印记倒计时（五行印记消退 / 反应冷却 / 引雷印引爆）。
    // 引爆只记层数，由 ArenaScene 消费 —— 实体不该知道场上还有谁。
    const markTick = tickMarks(this.marks, dt);
    if (markTick.thunderPop > 0) this.thunderPopPending += markTick.thunderPop;

    // 灼烧 / 中毒
    if (this.poisonTimer > 0) {
      this.poisonTimer -= dt;
      this.tickDot(this.poisonDps * dt);
      if (this.poisonTimer <= 0) this.poisonDps = 0;
    }

    // 削防复原
    if (this.rustTimer > 0) {
      this.rustTimer -= dt;
      if (this.rustTimer <= 0 && this.rustStacks > 0) {
        this.rustStacks = 0;
        this.defense.defense = this.rustBaseDefense;
      }
    }
    const sp = this.def.speed * this.slowMul;

    const dist = Phaser.Math.Distance.Between(this.x, this.y, targetX, targetY);

    // 行为逻辑：先算出 AI 期望速度，最后统一叠加击退后一次性 setVelocity。
    // （原实现在每个分支里直接 setVelocity，会立刻覆盖掉击退速度）
    let vx = 0;
    let vy = 0;

    if (this.def.behavior === 'guerilla') {
      // 游击：保持距离300，周期远程攻击
      const angle = Phaser.Math.Angle.Between(targetX, targetY, this.x, this.y);
      if (dist < 300) {
        vx = Math.cos(angle) * sp;
        vy = Math.sin(angle) * sp;
      } else if (dist > 400) {
        vx = -Math.cos(angle) * sp;
        vy = -Math.sin(angle) * sp;
      }
      if (this.attackTimer <= 0) {
        this.attackTimer = this.def.attackInterval;
        this.castSpell(targetX, targetY);
      }
    } else if (this.def.behavior === 'aggressive') {
      if (dist > 50) {
        const angle = Phaser.Math.Angle.Between(this.x, this.y, targetX, targetY);
        vx = Math.cos(angle) * sp;
        vy = Math.sin(angle) * sp;
      }
      if (this.attackTimer <= 0) {
        this.attackTimer = this.def.attackInterval;
        this.castSpell(targetX, targetY);
      }
    } else if (this.def.behavior === 'boss') {
      if (dist > 80) {
        const angle = Phaser.Math.Angle.Between(this.x, this.y, targetX, targetY);
        vx = Math.cos(angle) * sp;
        vy = Math.sin(angle) * sp;
      }
      if (this.attackTimer <= 0.5 && this.attackTimer > 0) {
        this.bossFlashTimer = 0.1;
      }
      if (this.attackTimer <= 0) {
        this.attackTimer = this.def.attackInterval;
        this.castSpell(targetX, targetY);
      }
    }

    // 击退衰减（与帧率无关的指数衰减）
    if (this.knockbackVx !== 0 || this.knockbackVy !== 0) {
      const damp = Math.min(1, dt * KNOCKBACK_DAMPING);
      this.knockbackVx -= this.knockbackVx * damp;
      this.knockbackVy -= this.knockbackVy * damp;
      if (Math.abs(this.knockbackVx) < 1 && Math.abs(this.knockbackVy) < 1) {
        this.knockbackVx = 0;
        this.knockbackVy = 0;
      }
      vx += this.knockbackVx;
      vy += this.knockbackVy;
    }

    this.setVelocity(vx, vy);

    // 强制限制在地图边界内
    const bounds = this.scene.physics.world.bounds;
    const margin = 30;
    if (this.x < bounds.x + margin) { this.x = bounds.x + margin; }
    if (this.x > bounds.x + bounds.width - margin) { this.x = bounds.x + bounds.width - margin; }
    if (this.y < bounds.y + margin) { this.y = bounds.y + margin; }
    if (this.y > bounds.y + bounds.height - margin) { this.y = bounds.y + bounds.height - margin; }

    this.draw();
  }

  /**
   * 施加击退。
   * 取更强的一次而非累加，避免连续命中把敌人推到失控。
   */
  applyKnockback(vx: number, vy: number): void {
    if (Math.abs(vx) > Math.abs(this.knockbackVx)) this.knockbackVx = vx;
    if (Math.abs(vy) > Math.abs(this.knockbackVy)) this.knockbackVy = vy;
  }

  /** 施加减速：倍率取更严格的一个，持续时间取更长的一方 */
  applySlow(mul: number, duration: number): void {
    if (mul < this.slowMul) this.slowMul = mul;
    this.slowTimer = Math.max(this.slowTimer, duration);
  }

  /** 灼烧 / 中毒：每秒掉血，持续 N 秒（五行反应「燎原」等 DoT 使用） */
  public poisonDps = 0;
  private poisonTimer = 0;

  applyPoison(dps: number, duration: number): void {
    this.poisonDps = Math.max(this.poisonDps, dps);
    this.poisonTimer = Math.max(this.poisonTimer, duration);
  }

  /** 削防（锈蚀 / 五行反应「熔金」）：每层 -4 防御，上限 10 层，10 秒后复原 */
  public rustStacks = 0;
  private rustBaseDefense = 0;
  private rustTimer = 0;

  applyRust(): void {
    if (this.rustStacks === 0) this.rustBaseDefense = this.defense.defense;
    if (this.rustStacks < 10) {
      this.rustStacks++;
      this.defense.defense = Math.max(0, this.rustBaseDefense - this.rustStacks * 4);
    }
    this.rustTimer = 10;
  }

  /**
   * 持续伤害结算。
   *
   * 不能复用 `takeDamage`：后者有「每次至少 1 点」的保底（防高防目标免疫普攻），
   * 按帧调用就变成每秒 60 点起步，DoT 会比直伤还猛。DoT 也不吃防御 ——
   * 它按目标最大生命比例定标，再过一次减防会让高防目标几乎免疫。
   */
  /**
   * 持续伤害（中毒 / 场域 DoT）专用：直接扣 hp、不吃防御、不触发受击事件。
   * 公开给场景的场域实体调用；死亡只置 isDead，由 `ArenaScene.resolveDeaths` 统一结算。
   * 不能复用 `takeDamage` —— 它的「每次至少 1 点」保底在按帧结算时会变成每秒 60 点。
   */
  tickDot(amount: number): void {
    if (this.isDead || amount <= 0) return;
    this.hp -= amount;
    if (this.hp <= 0) {
      this.hp = 0;
      this.isDead = true;
      this.setActive(false);
      this.setVisible(false);
      this.gfx.clear();
    }
  }

  /**
   * 立即击杀，无视防御。
   * 用于"秒杀"语义的法宝特效（斩妖符 / 雷劫符 / 灭世雷劫）。
   * 不能复用 takeDamage：后者会先扣减防御，hp + 1 - defense 无法击杀防御 ≥ 1 的敌人。
   */
  kill(): void {
    if (this.isDead) return;
    this.hp = 0;
    this.isDead = true;
    this.setActive(false);
    this.setVisible(false);
    this.gfx.clear();
  }

  /** 施放法术：根据spellType发射不同投射物 */
  private castSpell(targetX: number, targetY: number): void {
    // 定身（极慢）期间无法施法
    if (this.slowMul <= 0.05) return;
    const angle = Phaser.Math.Angle.Between(this.x, this.y, targetX, targetY);
    const speed = 600;

    if (this.def.spellType === 'crow_flock') {
      // 无德鸦：乌斗魁罡经，发出10只黑白乌鸦追击
      const dmg = (this.damage + this.def.spirit) * 0.3 * this.def.spellLevel;
      for (let i = 0; i < 10; i++) {
        const a = angle + (i - 4.5) * 0.15;  // 扇形分布
        const vx = Math.cos(a) * speed;
        const vy = Math.sin(a) * speed;
        this.scene.events.emit('arena-enemy-spell', this.x, this.y, vx, vy, dmg, 'earth', this);
      }
    } else if (this.def.spellType === 'fire_aura') {
      // 姜烟：每秒对周围300范围造成灵力值火行伤害（通过事件通知场景）
      this.scene.events.emit('arena-enemy-aura', this.x, this.y, 300, this.def.spirit, 'fire', this);
    } else if (this.def.spellType === 'summon_dragon') {
      // 东何定：召唤铁脊虬龙和七炁奎娄强兵（通过事件通知场景）
      this.scene.events.emit('arena-enemy-summon', this.x, this.y, this);
    } else if (this.def.spellType === 'kill_axe') {
      // BOSS金行：发射3个并排斧头
      const dmg = this.damage * 1.5;
      for (let i = -1; i <= 1; i++) {
        const a = angle + i * 0.2;
        const vx = Math.cos(a) * speed;
        const vy = Math.sin(a) * speed;
        this.scene.events.emit('arena-enemy-spell', this.x, this.y, vx, vy, dmg, this.def.element, this);
      }
    } else {
      // 默认：单个投射物
      const element = this.def.spellType === 'water' || this.def.spellType === 'big_ice' ? 'water' : this.def.element;
      const vx = Math.cos(angle) * speed;
      const vy = Math.sin(angle) * speed;
      this.scene.events.emit('arena-enemy-spell', this.x, this.y, vx, vy, this.damage, element, this);
    }
  }

  takeDamage(amount: number): boolean {
    if (this.isDead) return false;
    // 防御减伤
    const reduced = Math.max(1, amount - this.defense.defense);
    this.hp -= reduced;
    if (this.hp <= 0) {
        this.isDead = true;
      this.setActive(false);
      this.setVisible(false);
      this.gfx.clear();
    }
    return this.isDead;
  }

  private draw(): void {
    this.gfx.clear();
    const x = this.x, y = this.y;
    const color = this.def.color;
    const flashAlpha = this.bossFlashTimer > 0 ? 0.8 : 0;

    if (this.def.appearance === 'disciple') {
      // 门派弟子人形外观
      // 身体（长袍）
      this.gfx.fillStyle(color, 0.9);
      this.gfx.fillTriangle(x - 12, y + 18, x + 12, y + 18, x, y - 5);
      // 头部
      this.gfx.fillStyle(COLORS.SKIN, 1);
      this.gfx.fillCircle(x, y - 12, 8);
      // 头发/冠
      this.gfx.fillStyle(color, 1);
      this.gfx.fillTriangle(x - 8, y - 14, x + 8, y - 14, x, y - 22);
      // 五行元素光晕
      this.gfx.lineStyle(2, ELEMENT_COLORS[this.element as keyof typeof ELEMENT_COLORS] ?? COLORS.WHITE, 0.6);
      this.gfx.strokeCircle(x, y, 22);
      // 手中的法器（小光点）
      this.gfx.fillStyle(ELEMENT_COLORS[this.element as keyof typeof ELEMENT_COLORS] ?? COLORS.WHITE, 0.8);
      this.gfx.fillCircle(x + 10, y + 8, 3);
    } else if (this.def.appearance === 'ancestor') {
      // 宗门老祖拟真人形（接近现实人类比例：头身比约1:7）
      // 身体（长袍，从肩到脚）
      this.gfx.fillStyle(color, 0.9);
      // 肩部
      this.gfx.fillEllipse(x, y - 8, 22, 8);
      // 躯干（上衣）
      this.gfx.fillTriangle(x - 11, y - 6, x + 11, y - 6, x - 9, y + 10);
      this.gfx.fillTriangle(x + 11, y - 6, x + 9, y + 10, x - 9, y + 10);
      // 腰带（金色）
      this.gfx.fillStyle(COLORS.TEXT_GOLD, 0.9);
      this.gfx.fillRect(x - 10, y + 8, 20, 3);
      // 下摆（长袍裙摆）
      this.gfx.fillStyle(color, 0.85);
      this.gfx.fillTriangle(x - 9, y + 10, x + 9, y + 10, x - 14, y + 30);
      this.gfx.fillTriangle(x + 9, y + 10, x + 14, y + 30, x - 14, y + 30);
      // 袖子（宽大）
      this.gfx.fillStyle(color, 0.8);
      this.gfx.fillTriangle(x - 11, y - 6, x - 18, y + 12, x - 12, y + 8);
      this.gfx.fillTriangle(x + 11, y - 6, x + 18, y + 12, x + 12, y + 8);
      // 手（从袖子伸出）
      this.gfx.fillStyle(COLORS.SKIN, 1);
      this.gfx.fillCircle(x - 16, y + 12, 3);
      this.gfx.fillCircle(x + 16, y + 12, 3);
      // 脖子
      this.gfx.fillStyle(COLORS.SKIN, 1);
      this.gfx.fillRect(x - 3, y - 14, 6, 6);
      // 头部（椭圆，更拟真）
      this.gfx.fillStyle(COLORS.SKIN, 1);
      this.gfx.fillEllipse(x, y - 18, 14, 16);
      // 头发（黑色）
      this.gfx.fillStyle(COLORS.ENEMY_BOSS, 1);
      this.gfx.fillEllipse(x, y - 24, 15, 10);
      this.gfx.fillTriangle(x - 7, y - 22, x - 9, y - 16, x - 5, y - 18);
      this.gfx.fillTriangle(x + 7, y - 22, x + 9, y - 16, x + 5, y - 18);
      // 眼睛
      this.gfx.fillStyle(COLORS.BLACK, 1);
      this.gfx.fillRect(x - 4, y - 18, 2, 2);
      this.gfx.fillRect(x + 2, y - 18, 2, 2);
      // 嘴
      this.gfx.fillStyle(0x8d6e63, 1);
      this.gfx.fillRect(x - 2, y - 13, 4, 1);
      // 华丽头冠（金色发冠）
      this.gfx.fillStyle(COLORS.TEXT_GOLD, 1);
      this.gfx.fillRect(x - 6, y - 26, 12, 3);
      this.gfx.fillCircle(x, y - 28, 3);
      this.gfx.fillStyle(COLORS.DANGER, 1);
      this.gfx.fillCircle(x, y - 28, 1.5);
      // 五行元素光环（旋转）
      const ringAngle = this.phase * 2;
      this.gfx.lineStyle(2, ELEMENT_COLORS[this.element as keyof typeof ELEMENT_COLORS] ?? COLORS.WHITE, 0.6);
      this.gfx.strokeCircle(x, y, 35);
      // 环绕的3个光点
      for (let i = 0; i < 3; i++) {
        const a = ringAngle + (i / 3) * Math.PI * 2;
        const elemColor = ELEMENT_COLORS[this.element as keyof typeof ELEMENT_COLORS] ?? COLORS.WHITE;
        this.gfx.fillStyle(elemColor, 0.9);
        this.gfx.fillCircle(x + Math.cos(a) * 38, y + Math.sin(a) * 38, 5);
        this.gfx.fillStyle(COLORS.WHITE, 0.5);
        this.gfx.fillCircle(x + Math.cos(a) * 38, y + Math.sin(a) * 38, 2);
      }
    } else if (this.def.appearance === 'icosahedron') {
      // 正二十面体（boss）
      const rot = this.phase * 0.5;
      const r = 35;
      this.gfx.fillStyle(color, 0.8);
      this.gfx.lineStyle(2, COLORS.TEXT_GOLD, 1);
      for (let i = 0; i < 3; i++) {
        const baseAngle = rot + (i / 3) * Math.PI * 2;
        this.gfx.beginPath();
        for (let j = 0; j < 3; j++) {
          const a = baseAngle + (j / 3) * Math.PI * 2;
          const px = x + Math.cos(a) * r;
          const py = y + Math.sin(a) * r;
          if (j === 0) this.gfx.moveTo(px, py);
          else this.gfx.lineTo(px, py);
        }
        this.gfx.closePath();
        this.gfx.fillPath();
        this.gfx.strokePath();
      }
    } else if (this.def.appearance === 'crow_man') {
      // 无德鸦：黑袍鸟人（雷震子风格）
      // 黑袍身体
      this.gfx.fillStyle(COLORS.ENEMY_BOSS, 0.95);
      this.gfx.fillEllipse(x, y + 5, 24, 30);
      // 翅膀（拍动）
      const wing = Math.sin(this.phase * 8) * 8;
      this.gfx.fillTriangle(x - 12, y, x - 28, y - 6 + wing, x - 22, y + 10);
      this.gfx.fillTriangle(x + 12, y, x + 28, y - 6 + wing, x + 22, y + 10);
      // 头部
      this.gfx.fillStyle(COLORS.ENEMY_BOSS, 1);
      this.gfx.fillCircle(x, y - 14, 10);
      // 鸟喙
      this.gfx.fillStyle(COLORS.TEXT_GOLD, 1);
      this.gfx.fillTriangle(x, y - 12, x + 8, y - 10, x, y - 8);
      // 眼睛（红色）
      this.gfx.fillStyle(0xff1744, 1);
      this.gfx.fillCircle(x - 3, y - 15, 2);
      this.gfx.fillCircle(x + 3, y - 15, 2);
      // 头顶羽毛（雷震子风格）
      this.gfx.fillStyle(0x424242, 1);
      this.gfx.fillTriangle(x - 4, y - 22, x - 2, y - 30, x, y - 22);
      this.gfx.fillTriangle(x, y - 22, x + 2, y - 30, x + 4, y - 22);
    } else if (this.def.appearance === 'fire_giant') {
      // 姜烟：巨大火焰人形
      const flicker = 1 + Math.sin(this.phase * 10) * 0.1;
      // 火焰光晕
      this.gfx.fillStyle(0xff5722, 0.3);
      this.gfx.fillCircle(x, y, 40 * flicker);
      this.gfx.fillStyle(COLORS.LIGHTNING, 0.2);
      this.gfx.fillCircle(x, y, 30 * flicker);
      // 身体（火焰）
      this.gfx.fillStyle(COLORS.DANGER, 0.9);
      this.gfx.fillEllipse(x, y + 5, 28, 36);
      // 头部
      this.gfx.fillStyle(COLORS.ELEMENT_FIRE, 1);
      this.gfx.fillCircle(x, y - 16, 12);
      // 眼睛
      this.gfx.fillStyle(COLORS.WHITE, 1);
      this.gfx.fillCircle(x - 4, y - 17, 2);
      this.gfx.fillCircle(x + 4, y - 17, 2);
      // 火焰头发
      this.gfx.fillStyle(COLORS.LIGHTNING, 0.8);
      this.gfx.fillTriangle(x - 8, y - 24, x - 4, y - 36, x, y - 24);
      this.gfx.fillTriangle(x, y - 24, x + 4, y - 36, x + 8, y - 24);
      this.gfx.fillTriangle(x - 4, y - 24, x, y - 40, x + 4, y - 24);
    } else if (this.def.appearance === 'blue_robe') {
      // 东何定：蓝袍修士
      // 蓝袍身体
      this.gfx.fillStyle(0x1565c0, 0.95);
      this.gfx.fillEllipse(x, y + 5, 24, 32);
      this.gfx.fillTriangle(x - 12, y + 5, x + 12, y + 5, x - 10, y + 22);
      this.gfx.fillTriangle(x + 12, y + 5, x + 10, y + 22, x - 10, y + 22);
      // 腰带
      this.gfx.fillStyle(COLORS.WHITE, 0.8);
      this.gfx.fillRect(x - 11, y + 2, 22, 3);
      // 头部
      this.gfx.fillStyle(COLORS.SKIN, 1);
      this.gfx.fillCircle(x, y - 14, 9);
      // 头发
      this.gfx.fillStyle(COLORS.ENEMY_BOSS, 1);
      this.gfx.fillEllipse(x, y - 20, 12, 8);
      // 眼睛
      this.gfx.fillStyle(COLORS.BLACK, 1);
      this.gfx.fillRect(x - 4, y - 15, 2, 2);
      this.gfx.fillRect(x + 2, y - 15, 2, 2);
      // 蓝色光环
      this.gfx.lineStyle(2, COLORS.INFO, 0.5);
      this.gfx.strokeCircle(x, y, 30);
    } else if (this.def.appearance === 'octahedron') {
      // 正八面体（岁木星君）
      const rot = this.phase * 0.5;
      const r = 38;
      this.gfx.fillStyle(color, 0.8);
      this.gfx.lineStyle(2, COLORS.WHITE, 1);
      // 上下两个金字塔
      this.gfx.beginPath();
      this.gfx.moveTo(x, y - r);
      this.gfx.lineTo(x + r * 0.7, y);
      this.gfx.lineTo(x, y + r);
      this.gfx.lineTo(x - r * 0.7, y);
      this.gfx.closePath();
      this.gfx.fillPath();
      this.gfx.strokePath();
      // 中间横线
      this.gfx.lineStyle(2, COLORS.GREEN, 1);
      this.gfx.strokeEllipse(x, y, r * 1.4, r * 0.4);
    } else if (this.def.appearance === 'dodecahedron') {
      // 正十二面体（辰水星君）
      const rot = this.phase * 0.4;
      const r = 38;
      this.gfx.fillStyle(color, 0.8);
      this.gfx.lineStyle(2, COLORS.INFO, 1);
      // 画5边形+内部五角星
      this.gfx.beginPath();
      for (let i = 0; i < 5; i++) {
        const a = rot + (i / 5) * Math.PI * 2 - Math.PI / 2;
        const px = x + Math.cos(a) * r;
        const py = y + Math.sin(a) * r;
        if (i === 0) this.gfx.moveTo(px, py);
        else this.gfx.lineTo(px, py);
      }
      this.gfx.closePath();
      this.gfx.fillPath();
      this.gfx.strokePath();
      // 内部五角星
      this.gfx.beginPath();
      for (let i = 0; i < 5; i++) {
        const a = rot + (i * 2 / 5) * Math.PI * 2 - Math.PI / 2;
        const px = x + Math.cos(a) * r * 0.7;
        const py = y + Math.sin(a) * r * 0.7;
        if (i === 0) this.gfx.moveTo(px, py);
        else this.gfx.lineTo(px, py);
      }
      this.gfx.closePath();
      this.gfx.strokePath();
    } else if (this.def.appearance === 'cube') {
      // 正六面体（镇土星君）
      const rot = this.phase * 0.3;
      const r = 36;
      this.gfx.fillStyle(color, 0.85);
      this.gfx.lineStyle(2, COLORS.WHITE, 1);
      // 画旋转的立方体（用菱形模拟3D）
      const cosR = Math.cos(rot), sinR = Math.sin(rot);
      const p1 = { x: x + cosR * r - sinR * r * 0.4, y: y - r * 0.4 - sinR * r * 0.3 };
      const p2 = { x: x + cosR * r + sinR * r * 0.4, y: y + r * 0.4 - sinR * r * 0.3 };
      const p3 = { x: x - cosR * r + sinR * r * 0.4, y: y + r * 0.4 + sinR * r * 0.3 };
      const p4 = { x: x - cosR * r - sinR * r * 0.4, y: y - r * 0.4 + sinR * r * 0.3 };
      this.gfx.beginPath();
      this.gfx.moveTo(p1.x, p1.y);
      this.gfx.lineTo(p2.x, p2.y);
      this.gfx.lineTo(p3.x, p3.y);
      this.gfx.lineTo(p4.x, p4.y);
      this.gfx.closePath();
      this.gfx.fillPath();
      this.gfx.strokePath();
    } else if (this.def.appearance === 'tetrahedron') {
      // 正四面体（衡火星君）
      const rot = this.phase * 0.6;
      const r = 40;
      this.gfx.fillStyle(color, 0.85);
      this.gfx.lineStyle(2, COLORS.LIGHTNING, 1);
      // 画旋转的三角形
      this.gfx.beginPath();
      for (let i = 0; i < 3; i++) {
        const a = rot + (i / 3) * Math.PI * 2 - Math.PI / 2;
        const px = x + Math.cos(a) * r;
        const py = y + Math.sin(a) * r;
        if (i === 0) this.gfx.moveTo(px, py);
        else this.gfx.lineTo(px, py);
      }
      this.gfx.closePath();
      this.gfx.fillPath();
      this.gfx.strokePath();
      // 中心点
      this.gfx.fillStyle(COLORS.LIGHTNING, 1);
      this.gfx.fillCircle(x, y, 6);
    }

    // boss红光闪烁
    if (flashAlpha > 0) {
      this.gfx.fillStyle(COLORS.DANGER, flashAlpha);
      this.gfx.fillCircle(x, y, 40);
    }

    // 血条
    const bw = this.def.tier === 'boss' ? 100 : 50;
    const bh = 5;
    const bx = x - bw / 2;
    const by = y - (this.def.appearance === 'icosahedron' ? 50 : 30);
    this.gfx.fillStyle(COLORS.BLACK, 0.7);
    this.gfx.fillRect(bx - 1, by - 1, bw + 2, bh + 2);
    this.gfx.fillStyle(COLORS.HP_BG, 1);
    this.gfx.fillRect(bx, by, bw, bh);
    const ratio = Math.max(0, this.hp / this.maxHp);
    this.gfx.fillStyle(ratio > 0.5 ? 0x4caf50 : ratio > 0.25 ? 0xff9800 : 0xf44336, 1);
    this.gfx.fillRect(bx, by, bw * ratio, bh);
  }

  destroy(fromScene?: boolean): void {
    this.gfx.destroy();
    super.destroy(fromScene);
  }
}
