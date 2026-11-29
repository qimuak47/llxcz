/**
 * 门派弟子 - 精英怪
 * 比妖兽更强，使用御剑和符箓远程攻击
 * 击败奖励更多经验
 */
import Phaser from 'phaser';
import { COLORS } from '../utils/colors';
import { Element } from '../systems/ElementSystem';
import { DefenseSystem, IDefensible, DamageOptions, DESOLATION_DAMAGE_MUL } from '../systems/DefenseSystem';
import { damageStats, DOT_DETAIL_SLOT } from '../systems/DamageStats';
import { MarkState, createMarkState, tickMarks } from '../systems/MarkSystem';
import { addInkOutline, bakeCanvasTexture } from '../utils/artCache';
import { drawDiscipleArt, eliteArtSize, type DiscipleTier } from './EliteArt';


import { WORLD_DEPTH } from '../utils/depth';

/** 碰撞半径（也是美术比例的唯一基准）；执事整体大一圈 */
const DISCIPLE_RADIUS = 14;
const INNER_DISCIPLE_RADIUS = 17;

/** 内门执事：罡气护盾的恢复间隔与占最大生命的比例 */
const INNER_SHIELD_INTERVAL = 8;
const INNER_SHIELD_RATIO = 0.15;

/** 门派弟子基础属性（图鉴与局内共用；成长在 GameScene.spawnDisciple 按 EnemyStats 结算） */
export const DISCIPLE_STATS = {
  hp: 150,
  damage: 18,
  defense: 8,
  xp: 25,
  moveSpeed: 80,
} as const;

/**
 * 内门执事：外门弟子的强化版。
 *
 * 定位不是"血更厚的弟子"，而是**质变**：
 *   · 御剑变三连扇形（不再单发，走位躲不掉）；
 *   · 每 8 秒自铺一层罡气护盾（必须在他开盾前打完，否则输出全打进盾里）；
 *   · 掉 8 颗灵石 + 人品法宝（掉落品级与外门弟子一致，靠**数量**给收益而非品级）。
 * 数值按"活 8~10 秒、打错顺序会很难受"来定：血 420 / 防 14 / 伤害 26。
 */
export const INNER_DISCIPLE_STATS = {
  hp: 420,
  damage: 26,
  defense: 14,
  xp: 70,
  moveSpeed: 74,
} as const;

/**
 * 图鉴 / 菜单用：取某元素 / 某层级的弟子形象纹理。
 * 与局内共用同一份烘焙缓存（key 含 tier + element），不会重复占显存。
 */
export function disciplePreviewTexture(scene: Phaser.Scene, element: Element, tier: DiscipleTier = 'outer'): string {
  const radius = tier === 'inner' ? INNER_DISCIPLE_RADIUS : DISCIPLE_RADIUS;
  const size = eliteArtSize(radius);
  const base = bakeCanvasTexture(
    scene,
    `elite/disciple/${tier}/${element}`,
    size, size,
    (ctx, w, h) => drawDiscipleArt(ctx, w / 2, h / 2, radius, element, tier),
  );
  return addInkOutline(scene, base, 1.1);
}

export class Disciple extends Phaser.Physics.Arcade.Sprite {
  /** 层级：外门弟子 / 内门执事 */
  public readonly tier: DiscipleTier;
  public hp: number;
  public maxHp: number;
  public damage: number;
  public xp: number;
  public element: Element;
  /** 当前移速（基础值 + 随时间成长的加成，生成时快照） */
  public moveSpeed: number = DISCIPLE_STATS.moveSpeed;
  private radius = DISCIPLE_RADIUS;
  /** 内门执事：罡气护盾的恢复倒计时（外门恒为 0，不参与） */
  private shieldTimer = 0;

  /** 受伤闪烁 */
  private hitFlash = 0;
  /** 攻击计时器 */
  private attackTimer = 2;
  /** 符箓使用计时器（每5秒） */
  private talismanTimer = 5;
  /** 土行护盾值 */
  public earthShield = 0;
  /** 美术层：烘焙纹理，每帧只更新位置与 tint */
  private art: Phaser.GameObjects.Image;
  /** 状态标记层（减速/中毒）：局部坐标，仅状态变化时重绘 */
  private overlay: Phaser.GameObjects.Graphics;
  /** 血条层：局部坐标，仅血量变化时重绘 */
  private hpBar: Phaser.GameObjects.Graphics;
  /** 上一次的状态标记快照，避免每帧重绘 */
  private overlayState = '';
  /** 上一次绘制的血量，避免每帧重绘血条 */
  private lastDrawnHp = -1;
  /** 当前是否处于闪白状态 */
  private tinted = false;

  // 状态效果（与 Enemy 一致）
  public slowMul = 1.0;
  private slowTimer = 0;
  public poisonDps = 0;
  private poisonTimer = 0;
  /**
   * 引雷印状态。人形单位不参与五行反应（设计边界），但引雷印本身
   * 属于「命中叠层」规则，对精英/神使/神之手同样生效。
   */
  public marks: MarkState = createMarkState();
  public thunderPopPending = 0;
  public knockbackVx = 0;
  public knockbackVy = 0;

  constructor(scene: Phaser.Scene, x: number, y: number, hpScale = 1, tier: DiscipleTier = 'outer') {
    super(scene, x, y, 'enemy_body');
    scene.add.existing(this);
    scene.physics.add.existing(this);

    this.tier = tier;
    const stats = tier === 'inner' ? INNER_DISCIPLE_STATS : DISCIPLE_STATS;
    this.radius = tier === 'inner' ? INNER_DISCIPLE_RADIUS : DISCIPLE_RADIUS;

    // 弟子属性（初始能撑约5秒，随时间增长）
    this.maxHp = Math.round(stats.hp * hpScale);
    this.hp = this.maxHp;
    this.damage = stats.damage;
    this.xp = stats.xp;  // 高经验奖励
    this.moveSpeed = stats.moveSpeed;
    // 随机五行属性
    const elems: Element[] = ['metal', 'wood', 'earth', 'water', 'fire'];
    this.element = elems[Math.floor(Math.random() * elems.length)];
    this.defense.defense = stats.defense;
    // 执事的符箓节奏更快一档（5 → 4 秒），压迫感来自"技能更密"
    if (tier === 'inner') {
      this.talismanTimer = 4;
      this.shieldTimer = INNER_SHIELD_INTERVAL * 0.5;   // 出场半程后才第一次开盾
    }

    this.setCircle(this.radius, 0, 0);
    this.setCollideWorldBounds(true);
    this.setDepth(WORLD_DEPTH.ENEMY_BODY);

    this.art = scene.add.image(x, y, this.artTexture()).setDepth(WORLD_DEPTH.ENEMY_BODY);
    this.overlay = scene.add.graphics().setDepth(WORLD_DEPTH.ENEMY_UI);
    this.hpBar = scene.add.graphics().setDepth(WORLD_DEPTH.ENEMY_UI);
    this.drawHpBar();
  }

  /**
   * 取（并首次烘焙）美术纹理。外观只由 element 决定，同元素弟子共用一张。
   *
   * 走 Canvas2D + `addInkOutline`：Canvas 画得出柔和明暗，
   * 墨线则靠剪影膨胀补上（浅色道袍在宣纸底上没有墨线就是一团白）。
   */
  private artTexture(): string {
    return disciplePreviewTexture(this.scene, this.element, this.tier);
  }

  update(dt: number, targetX: number, targetY: number): void {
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
        this.takeDamage(this.poisonDps * dt, true);
      } finally {
        damageStats.restoreTag(prevDot);
      }
      if (this.poisonTimer <= 0) this.poisonDps = 0;
    }
    const markTick = tickMarks(this.marks, dt);
    if (markTick.thunderPop > 0) this.thunderPopPending += markTick.thunderPop;
    // 击退衰减
    if (Math.abs(this.knockbackVx) > 1 || Math.abs(this.knockbackVy) > 1) {
      this.knockbackVx *= 0.85;
      this.knockbackVy *= 0.85;
    } else {
      this.knockbackVx = 0;
      this.knockbackVy = 0;
    }

    // 移动：保持中距离（不像妖兽那样贴脸）
    const dist = Phaser.Math.Distance.Between(this.x, this.y, targetX, targetY);
    const idealDist = 200;
    const angle = Phaser.Math.Angle.Between(this.x, this.y, targetX, targetY);
    let vx = 0, vy = 0;
    // 靠近 / 后退 / 绕圈按基础移速的 100% / 75% / 62.5% 取（原 80 / 60 / 50）
    const spd = this.moveSpeed * this.slowMul;
    if (dist > idealDist + 30) {
      // 太远，靠近
      vx = Math.cos(angle) * spd;
      vy = Math.sin(angle) * spd;
    } else if (dist < idealDist - 30) {
      // 太近，后退
      vx = -Math.cos(angle) * spd * 0.75;
      vy = -Math.sin(angle) * spd * 0.75;
    } else {
      // 侧向移动（绕圈）
      vx = -Math.sin(angle) * spd * 0.625;
      vy = Math.cos(angle) * spd * 0.625;
    }
    this.setVelocity(vx + this.knockbackVx, vy + this.knockbackVy);

    // 攻击：每 2 秒发射御剑
    this.attackTimer -= dt;
    if (this.attackTimer <= 0) {
      this.attackTimer = 2 + Math.random() * 1;
      this.fireAttack(targetX, targetY);
    }

    // 符箓：每 5 秒（执事 4 秒）随机使用一张五行符箓
    this.talismanTimer -= dt;
    if (this.talismanTimer <= 0) {
      this.talismanTimer = this.tier === 'inner' ? 4 : 5;
      this.useTalisman(targetX, targetY);
    }

    // 内门执事：每 8 秒铺一层罡气护盾（不吃任何减伤，直接是白盾）
    if (this.tier === 'inner') {
      this.shieldTimer -= dt;
      if (this.shieldTimer <= 0) {
        this.shieldTimer = INNER_SHIELD_INTERVAL;
        this.earthShield = this.maxHp * INNER_SHIELD_RATIO;
        this.scene.events.emit('inner-disciple-shield', this.x, this.y, INNER_SHIELD_INTERVAL);
      }
    }

    if (this.hitFlash > 0) this.hitFlash -= dt;
    this.syncArt();
  }

  /** 随机使用五行符箓 */
  private useTalisman(tx: number, ty: number): void {
    const talismans: Element[] = ['metal', 'wood', 'water', 'fire', 'earth'];
    const t = talismans[Math.floor(Math.random() * talismans.length)];
    this.scene.events.emit('disciple-talisman', this.x, this.y, tx, ty, t, this.maxHp, this);
  }

  /** 发射御剑或符箓 */
  private fireAttack(tx: number, ty: number): void {
    if (this.tier === 'inner') {
      // 三连御剑：±0.16 弧度的三发扇形，单发伤害 70%（总伤 2.1 倍，但贴脸才会全中）
      const base = Phaser.Math.Angle.Between(this.x, this.y, tx, ty);
      for (const off of [-0.16, 0, 0.16]) {
        const a = base + off;
        this.scene.events.emit(
          'disciple-fire', this.x, this.y,
          this.x + Math.cos(a) * 120, this.y + Math.sin(a) * 120,
          this.element, this.damage * 0.7, this,
        );
      }
      return;
    }
    // 通知场景生成弟子投射物（伤害+50%）
    this.scene.events.emit('disciple-fire', this.x, this.y, tx, ty, this.element, this.damage * 0.9, this);
  }

  /**
   * 同步渲染层。替代原先每帧重绘 Graphics 的实现。
   */
  private syncArt(): void {
    this.art.setPosition(this.x, this.y);

    // 受击闪白
    const flashing = this.hitFlash > 0;
    if (flashing !== this.tinted) {
      this.tinted = flashing;
      if (flashing) this.art.setTintFill(COLORS.WHITE);
      else this.art.clearTint();
    }

    // 状态标记：仅在状态变化时重绘
    const stateKey = `${this.slowMul < 1 ? 's' : ''}${this.poisonDps > 0 ? 'p' : ''}`;
    if (stateKey !== this.overlayState) {
      this.overlayState = stateKey;
      this.drawOverlay();
    }
    if (stateKey) this.overlay.setPosition(this.x, this.y);
    // 无状态效果时隐藏，避免每个弟子各占一个绘制批次
    this.overlay.setVisible(stateKey !== '');

    // 血条：仅在血量变化时重绘，位置每帧跟随
    if (this.hp !== this.lastDrawnHp) {
      this.drawHpBar();
    }
    this.hpBar.setPosition(this.x, this.y);
  }

  /** 绘制状态标记（局部坐标） */
  private drawOverlay(): void {
    const g = this.overlay;
    g.clear();
    const r = this.radius;
    let sx = -r * 0.7;
    const sy = r * 0.7;
    if (this.slowMul < 1.0) {
      g.fillStyle(COLORS.INFO, 1);
      g.fillTriangle(sx, sy - 3, sx - 3, sy + 2, sx + 3, sy + 2);
      sx -= 8;
    }
    if (this.poisonDps > 0) {
      g.fillStyle(COLORS.ENEMY_BAT, 1);
      g.fillCircle(sx, sy, 3);
    }
  }

  /** 绘制血条（局部坐标，位于头顶） */
  private drawHpBar(): void {
    const g = this.hpBar;
    const r = this.radius;
    const bw = this.tier === 'inner' ? 52 : 36;
    const bh = 4;
    const bx = -bw / 2;
    const by = -r - 18;
    g.clear();
    g.fillStyle(COLORS.BLACK, 0.6);
    g.fillRect(bx - 1, by - 1, bw + 2, bh + 2);
    g.fillStyle(COLORS.HP_BG, 1);
    g.fillRect(bx, by, bw, bh);
    const ratio = Math.max(0, this.hp / this.maxHp);
    g.fillStyle(ratio > 0.5 ? 0x4caf50 : ratio > 0.25 ? 0xff9800 : 0xf44336, 1);
    g.fillRect(bx, by, bw * ratio, bh);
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

  /** 是否已死亡 */
  public isDead = false;
  public grievousTimer = 0;
  /** 末法魔化 */
  public magicDesolation = false;
  /** 防御属性 */
  public defense: IDefensible = DefenseSystem.createDefense();

  /** 最近一次实际承受的伤害（含减伤），供飘字系统读取 */
  public lastHitDamage = 0;

  takeDamage(
    amount: number, skipFlash = false, pierceDesolation = false, opts?: DamageOptions,
  ): boolean {
    if (this.isDead) return true;
    // 末法魔化减伤88%（按最大生命百分比结算的法宝特效除外）；护盾反弹连这一层一起无视
    if (this.magicDesolation && !pierceDesolation && !opts?.ignoreAllReduction) amount *= DESOLATION_DAMAGE_MUL;
    // 防御减免（进化飞刃直接跳过这一步）。必须先于护盾：护盾按减伤后的伤害被消耗。
    if (!opts?.ignoreDefense && !opts?.ignoreAllReduction) amount = DefenseSystem.applyDefense(this.defense, amount);
    // 土行护盾抵消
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
    damageStats.recordRaw(amount, this.hp);
    this.hp -= amount;
    this.lastHitDamage = amount;
    if (!skipFlash) this.hitFlash = 0.08;
    if (this.hp <= 0) {
      this.hp = 0;
      this.isDead = true;
      return true;
    }
    return false;
  }

  destroy(fromScene?: boolean): void {
    this.art.destroy();
    this.overlay.destroy();
    this.hpBar.destroy();
    super.destroy(fromScene);
  }
}
