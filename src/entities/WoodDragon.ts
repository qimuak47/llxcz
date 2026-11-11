/**
 * 木行游龙 - 神之手木行召唤
 * 免疫木行和土行伤害，青色长条龙形
 * 快速朝主角冲撞，成功后返回神之手旁等待1秒继续
 *
 * 渲染：
 *   上一版是每帧 Graphics 画「椭圆龙身 + 圆头 + 黄点眼」，
 *   且 fillEllipse 不能旋转 —— 算了 angle 却只用于头/尾两个圆点的定位，
 *   斜向冲撞时龙身横着、龙头却在另一个方向，读作「绿色香肠 + 一颗浮空的头」。
 *
 *   现改为：整条龙（含头、角、鳞、尾鳍）按朝向烘焙成一张横向纹理，
 *   精灵本体做 `setRotation(angle)` 整体旋转；受击闪白走 tintFill，
 *   冲撞时在身后撒残影粒子。
 */
import Phaser from 'phaser';
import { COLORS } from '../utils/colors';
import { Element } from '../systems/ElementSystem';
import { DefenseSystem, IDefensible } from '../systems/DefenseSystem';
import { bakeArt } from '../utils/artCache';
import { EmitParticleFn } from '../utils/fx';

import { WORLD_DEPTH } from '../utils/depth';

/** 龙纹理画布边长（含角与尾鳍的外扩） */
const DRAGON_ART = 76;
/** 碰撞半径 */
const DRAGON_R = 12;

/** 木行游龙基础参数（图鉴与局内共用） */
export const WOOD_DRAGON_STATS = {
  defense: 5,
  baseHp: 300,
  hpPerSecond: 1.3,
  baseDamage: 10,
  damagePerSecond: 0.1,
} as const;

/** 按战局时间结算游龙的生命与冲撞伤害 */
export function woodDragonStats(elapsed: number): { hp: number; damage: number } {
  return {
    hp: WOOD_DRAGON_STATS.baseHp + elapsed * WOOD_DRAGON_STATS.hpPerSecond,
    damage: WOOD_DRAGON_STATS.baseDamage + elapsed * WOOD_DRAGON_STATS.damagePerSecond,
  };
}

/**
 * 侧视龙形，头朝 +x 方向绘制（这样 setRotation 后头部正好指向速度方向）。
 * 全部以画布中心为原点，纵向控制在 ±16 内。
 */
function dragonTexture(scene: Phaser.Scene): string {
  return bakeArt(scene, 'enemy/woodDragon', DRAGON_ART, (g, cx, cy) => {
    const body: [number, number, number][] = [
      [-24, 0, 3.2],
      [-19, -1.2, 4.4],
      [-13, -2.4, 5.4],
      [-7, -1.6, 6.0],
      [-1, 0.6, 6.2],
      [5, 2.0, 5.8],
      [10, 1.6, 5.4],
      [14, 0.4, 5.2],
    ];

    // 外层柔光（圆对称，不随旋转失真）
    g.fillStyle(COLORS.GREEN, 0.12);
    g.fillCircle(cx, cy, 17);

    // 尾鳍：向后张开的两片
    g.fillStyle(0x2e7d32, 0.95);
    g.fillPoints([
      new Phaser.Geom.Point(cx - 26, cy),
      new Phaser.Geom.Point(cx - 34, cy - 8),
      new Phaser.Geom.Point(cx - 30, cy + 1),
    ], true);
    g.fillPoints([
      new Phaser.Geom.Point(cx - 26, cy + 1),
      new Phaser.Geom.Point(cx - 33, cy + 9),
      new Phaser.Geom.Point(cx - 28, cy + 3),
    ], true);

    // 背鳍：三片小三角
    g.fillStyle(0x43a047, 0.9);
    for (const [bx, by, h] of [[-8, -1.6, 7], [-1, 0.6, 8], [6, 2.0, 6]] as [number, number, number][]) {
      g.fillPoints([
        new Phaser.Geom.Point(cx + bx - 3, cy + by),
        new Phaser.Geom.Point(cx + bx + 1, cy + by - h),
        new Phaser.Geom.Point(cx + bx + 3.4, cy + by + 0.4),
      ], true);
    }

    // 龙身：由细到粗再略收的圆串，尾绿头亮
    for (let i = 0; i < body.length; i++) {
      const [bx, by, r] = body[i];
      const t = i / (body.length - 1);
      const col = Phaser.Display.Color.Interpolate.ColorWithColor(
        Phaser.Display.Color.ValueToColor(0x2e7d32),
        Phaser.Display.Color.ValueToColor(0x8bc34a),
        10,
        Math.round(t * 10),
      );
      g.fillStyle(Phaser.Display.Color.GetColor(col.r, col.g, col.b), 1);
      g.fillCircle(cx + bx, cy + by, r);
    }

    // 腹甲：沿身体下缘的浅色短弧（用扁圆点近似）
    g.fillStyle(0xc5e1a5, 0.55);
    for (let i = 2; i < body.length - 1; i++) {
      const [bx, by, r] = body[i];
      g.fillEllipse(cx + bx, cy + by + r * 0.62, r * 1.25, r * 0.5);
    }

    // 头部：略大的圆 + 前伸的吻部
    g.fillStyle(0x8bc34a, 1);
    g.fillCircle(cx + 17, cy - 0.5, 6.4);
    g.fillEllipse(cx + 22.5, cy + 0.6, 8.5, 5.6);

    // 双角：向后掠
    g.lineStyle(2.4, 0x33691e, 1);
    g.beginPath();
    g.moveTo(cx + 17, cy - 4.6);
    g.lineTo(cx + 11, cy - 12);
    g.lineTo(cx + 8.6, cy - 13.4);
    g.strokePath();
    g.beginPath();
    g.moveTo(cx + 18.6, cy - 5.4);
    g.lineTo(cx + 14.6, cy - 13.6);
    g.strokePath();

    // 鬃毛：头后两缕
    g.lineStyle(1.8, 0x2e7d32, 0.9);
    g.beginPath();
    g.moveTo(cx + 12, cy - 3.6);
    g.lineTo(cx + 4, cy - 7.6);
    g.strokePath();
    g.beginPath();
    g.moveTo(cx + 12.6, cy + 2.4);
    g.lineTo(cx + 4.6, cy + 6.4);
    g.strokePath();

    // 龙须
    g.lineStyle(1.2, 0xdcedc8, 0.8);
    g.beginPath();
    g.moveTo(cx + 25.4, cy - 1.4);
    g.lineTo(cx + 31, cy - 5.6);
    g.strokePath();
    g.beginPath();
    g.moveTo(cx + 25.4, cy + 1.6);
    g.lineTo(cx + 30.6, cy + 6);
    g.strokePath();

    // 眼：黄底 + 深色竖瞳（龙相）
    g.fillStyle(COLORS.LIGHTNING, 1);
    g.fillCircle(cx + 20, cy - 2.6, 2.5);
    g.fillStyle(0x1b2a12, 1);
    g.fillEllipse(cx + 20.4, cy - 2.6, 1.1, 3);
  });
}

export class WoodDragon extends Phaser.Physics.Arcade.Sprite {
  public hp: number;
  public maxHp: number;
  public damage: number;
  public element: Element = 'wood';
  public isDead = false;
  /** 末法魔化 */
  public magicDesolation = false;
  public defense: IDefensible = DefenseSystem.createDefense();

  private phase = 0;
  private hitFlash = 0;
  /** 状态：charging冲撞中, returning返回中, waiting等待中 */
  public state: 'charging' | 'returning' | 'waiting' = 'waiting';
  private stateTimer = 1;
  /** 神之手位置（返回目标） */
  private homeX: number;
  private homeY: number;
  /** 冲撞速度 */
  private speed = 600;
  /** 已命中标记（防止冲撞重复伤害） */
  public hitPlayer = false;
  /** 当前朝向（弧度），静止时保留上一次朝向，避免松手回正 */
  private facing = 0;
  /** 残影发射计时 */
  private trailAcc = 0;
  private fx?: EmitParticleFn;

  constructor(
    scene: Phaser.Scene, x: number, y: number, hp: number, damage: number,
    homeX: number, homeY: number, emit?: EmitParticleFn,
  ) {
    super(scene, x, y, dragonTexture(scene));
    scene.add.existing(this);
    scene.physics.add.existing(this);

    this.maxHp = hp;
    this.hp = hp;
    this.damage = damage;
    this.defense.defense = WOOD_DRAGON_STATS.defense;
    this.homeX = homeX;
    this.homeY = homeY;
    this.fx = emit;

    // 纹理已放大到 76×76，圆形碰撞体需回正到精灵中心
    const body = this.body as Phaser.Physics.Arcade.Body;
    body.setCircle(DRAGON_R, DRAGON_ART / 2 - DRAGON_R, DRAGON_ART / 2 - DRAGON_R);
    this.setCollideWorldBounds(true);
    this.setDepth(WORLD_DEPTH.ENEMY_UI);
  }

  /** 更新 home 位置（神之手移动时） */
  updateHome(x: number, y: number): void {
    this.homeX = x;
    this.homeY = y;
  }

  update(dt: number, targetX: number, targetY: number): void {
    if (this.isDead) return;
    this.phase += dt * 5;
    DefenseSystem.updateDefense(this.defense, dt);
    this.stateTimer -= dt;
    if (this.hitFlash > 0) this.hitFlash -= dt;
    // 减速/定身处理
    if (this.slowTimer > 0) {
      this.slowTimer -= dt;
      if (this.slowTimer <= 0) this.slowMul = 1;
    }

    switch (this.state) {
      case 'waiting': {
        this.setVelocity(0, 0);
        if (this.stateTimer <= 0) {
          this.state = 'charging';
          this.hitPlayer = false;
        }
        break;
      }
      case 'charging': {
        // 朝主角冲撞（受减速影响）
        const angle = Phaser.Math.Angle.Between(this.x, this.y, targetX, targetY);
        this.setVelocity(Math.cos(angle) * this.speed * this.slowMul, Math.sin(angle) * this.speed * this.slowMul);
        // 命中玩家后切换返回状态（伤害由 GameScene 处理）
        const dist = Phaser.Math.Distance.Between(this.x, this.y, targetX, targetY);
        if (dist < 20) {
          this.state = 'returning';
        }
        // 冲太远也返回
        const distFromHome = Phaser.Math.Distance.Between(this.x, this.y, this.homeX, this.homeY);
        if (distFromHome > 600) {
          this.state = 'returning';
        }
        break;
      }
      case 'returning': {
        const angle = Phaser.Math.Angle.Between(this.x, this.y, this.homeX, this.homeY);
        this.setVelocity(Math.cos(angle) * this.speed * this.slowMul, Math.sin(angle) * this.speed * this.slowMul);
        const dist = Phaser.Math.Distance.Between(this.x, this.y, this.homeX, this.homeY);
        if (dist < 40) {
          this.state = 'waiting';
          this.stateTimer = 1;
          this.setVelocity(0, 0);
        }
        break;
      }
    }

    this.draw(dt);
  }

  /** 检查是否冲撞命中玩家 */
  checkHit(targetX: number, targetY: number): boolean {
    if (this.state === 'charging' && !this.hitPlayer) {
      const dist = Phaser.Math.Distance.Between(this.x, this.y, targetX, targetY);
      if (dist < 20) {
        this.hitPlayer = true;
        this.state = 'returning';
        return true;
      }
    }
    return false;
  }

  takeDamage(amount: number, attackElement: Element = 'none', skipFlash = false): boolean {
    if (this.isDead) return true;
    // 免疫木行和土行伤害
    if (attackElement === 'wood' || attackElement === 'earth') {
      return false;
    }
    // 末法魔化减伤
    if (this.magicDesolation) amount *= 0.05;
    amount = DefenseSystem.applyDefense(this.defense, amount);
    this.hp -= amount;
    if (!skipFlash) this.hitFlash = 0.08;
    if (this.hp <= 0) {
      this.hp = 0;
      this.isDead = true;
      return true;
    }
    return false;
  }

  /** 减速（游龙用 slowTimer + slowMul 实现） */
  public slowTimer = 0;
  public slowMul = 1;
  applySlow(mul: number, duration: number): void {
    this.slowTimer = Math.max(this.slowTimer, duration);
    this.slowMul = Math.min(this.slowMul, mul);
  }

  /** 击退（游龙忽略击退，只播放受击特效） */
  applyKnockback(_vx: number, _vy: number): void {
    this.hitFlash = 0.08;
  }

  /** 每帧只改朝向 / tint / 一点点缩放，不重绘图形 */
  private draw(dt: number): void {
    const vx = this.body?.velocity?.x ?? 0;
    const vy = this.body?.velocity?.y ?? 0;
    if (vx * vx + vy * vy > 400) {
      this.facing = Math.atan2(vy, vx);
    }
    this.setRotation(this.facing);
    // 待机时轻微呼吸，冲撞时身体拉长一点点（读作「发力」）
    const charging = this.state === 'charging';
    const breathe = 1 + Math.sin(this.phase) * 0.03;
    this.setScale(charging ? 1.06 * breathe : breathe, breathe);

    if (this.hitFlash > 0) this.setTintFill(COLORS.WHITE);
    else if (this.magicDesolation) this.setTint(0xd1c4e9);
    else this.clearTint();

    // 冲撞残影：走共享粒子池
    if (charging && this.fx) {
      this.trailAcc += dt;
      if (this.trailAcc >= 0.055) {
        this.trailAcc = 0;
        this.fx!(
          this.x - Math.cos(this.facing) * 16,
          this.y - Math.sin(this.facing) * 16 - 2,
          0, 0,
          COLORS.GREEN, 0.28, 2.2, false, 0.35,
        );
      }
    }
  }
}
