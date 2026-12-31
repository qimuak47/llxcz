/**
 * 雷电投射物 - 老雷的普攻「雷弹」
 * 直线飞行，命中敌人造成伤害，可穿透
 * 解锁雷链后命中可跳跃到附近敌人（跳跃伤害由等级决定，见 systems/PlayerGrowth.ts）
 */
import Phaser from 'phaser';
import { COLORS } from '../utils/colors';
import { bakeArt } from '../utils/artCache';
import { CHAIN_DAMAGE_RATIO, CHAIN_JUMPS, CHAIN_JUMP_RANGE } from '../systems/PlayerGrowth';
import type { DamageSource } from '../systems/DamageStats';

/** 光弹画布边长（弹体半径 10 + 拖尾 14） */
const BOLT_ART_SIZE = 48;
/** 拖尾形态数量：烘焙几种随机锯齿，创建时随机取一种（避免每帧抖动） */
const BOLT_VARIANTS = 3;

/** 固定伪随机，保证同一 variant 每次烘焙结果一致 */
function boltJitter(variant: number, i: number): number {
  const v = Math.sin((variant * 17 + i) * 12.9898) * 43758.5453;
  return v - Math.floor(v);
}

/** 绘制雷电光弹本体（局部坐标，拖尾朝 -x，运行时按飞行角度旋转） */
function drawBolt(g: Phaser.GameObjects.Graphics, cx: number, cy: number, variant: number, boosted = false): void {
  // 磁场转动（氪命爆种）期间：普攻雷弹变为绯红雷，弹体大小与碰撞半径保持不变
  const cMain = boosted ? 0xff2b2b : COLORS.LIGHTNING;
  const cGlow = boosted ? 0xff3d33 : COLORS.LIGHTNING_GLOW;
  const cCore = boosted ? 0xffd2c9 : COLORS.LIGHTNING_CORE;
  const tailLen = 14;
  g.lineStyle(2, cMain, boosted ? 0.88 : 0.7);
  g.beginPath();
  g.moveTo(cx, cy);
  const segs = 4;
  for (let i = 1; i <= segs; i++) {
    const t = i / segs;
    const px = cx - tailLen * t;
    const py = cy + (boltJitter(variant, i) - 0.5) * 4;
    g.lineTo(px, py);
  }
  g.strokePath();

  // 弹体三层（外发光 → 亮芯）
  g.fillStyle(cGlow, boosted ? 0.46 : 0.4);
  g.fillCircle(cx, cy, 10);
  g.fillStyle(cMain, boosted ? 0.95 : 0.9);
  g.fillCircle(cx, cy, 6);
  g.fillStyle(cCore, 1);
  g.fillCircle(cx, cy, 3);
}

/** 取（并首次烘焙）光弹纹理 */
function boltTexture(scene: Phaser.Scene, variant: number, boosted = false): string {
  return bakeArt(scene, boosted ? `proj/bolt-red/${variant}` : `proj/bolt/${variant}`, BOLT_ART_SIZE, (g, cx, cy) => {
    drawBolt(g, cx, cy, variant, boosted);
  });
}

export class Projectile extends Phaser.Physics.Arcade.Sprite {
  public damage: number;
  public pierce: number;
  public hasChain: boolean;
  /**
   * 伤害统计的来源分类，随弹体对象走。
   *
   * 普攻弹体一律是 `basic`，本来也可以由碰撞回调写死；但让它随对象携带，
   * 「这一发是什么」就只有一个答案，碰撞回调不必各自知道自己的语境
   * （见 `SpellProjectile.sourceTag` 的同类说明）。
   * 注意：`onHit` 里打出的雷链要另行标 `chain`，不能继承这个值。
   */
  public sourceTag: DamageSource = 'basic';
  /**
   * 明细 key / 显示名。普攻固定是「雷电弹体」，所以直接写常量；
   * 开火电弧走 `applyArcDamage`，是另一个明细项（见 `GameScene`）。
   */
  public sourceKey = 'bolt';
  public sourceLabel = '雷电弹体';
  /**
   * 雷链跳跃那一发的伤害。
   * 由 Player 按「主弹 × 60% + 等级固定加成」算好后传入；
   * 不传时退回旧行为（主弹 60%），避免其它调用点漏改。
   */
  public chainDamage: number;
  /** 这一发是否暴击（伤害已乘好，标记只用于飘字样式） */
  public critHit = false;
  /** 已命中敌人集合（防止穿透时重复命中） */
  private hitSet: Set<Enemy> = new Set();
  /** 雷链已经跳过的目标（与 hitSet 分开：写进 hitSet 会让穿透计数提前满足、弹体自毁） */
  private chainVisited: Set<Enemy> = new Set();
  /** 生命周期（秒） */
  private life = 2.0;
  /** 视觉：共享烘焙纹理的 Image（同纹理可合批，替代每个投射物一个 Graphics） */
  private art: Phaser.GameObjects.Image;
  /** 是否为磁场转动爆发状态下的强化红雷弹（仅外观标记，不影响判定） */
  public readonly boosted: boolean;
  /** 飞行角度 */
  private angle2 = 0;

  constructor(
    scene: Phaser.Scene, x: number, y: number, vx: number, vy: number,
    damage: number, pierce: number, hasChain: boolean, chainDamage?: number,
    boosted = false,
  ) {
    super(scene, x, y, 'proj_body');
    scene.add.existing(this);
    scene.physics.add.existing(this);

    this.damage = damage;
    this.pierce = pierce;
    this.hasChain = hasChain;
    this.chainDamage = chainDamage ?? damage * CHAIN_DAMAGE_RATIO;
    this.angle2 = Math.atan2(vy, vx);

    this.setVelocity(vx, vy);
    this.setCircle(6, 0, 0);
    this.setDepth(WORLD_DEPTH.PROJECTILE);

    this.boosted = boosted;
    const variant = Math.floor(Math.random() * BOLT_VARIANTS);
    this.art = scene.add.image(x, y, boltTexture(scene, variant, boosted))
      .setDepth(WORLD_DEPTH.PROJECTILE)
      .setRotation(this.angle2);
  }

  update(dt: number, enemies: any[]): void {
    this.life -= dt;
    if (this.life <= 0) {
      this.destroy();
      return;
    }
    this.art.setPosition(this.x, this.y);

    // 检测命中（由场景的 physics collider 处理，这里只做穿透逻辑）
    // 实际命中回调通过 setHitCallback 或场景 collider 处理
  }

  /** 命中敌人处理，返回 true 表示已命中过或已销毁（不应再造成伤害） */
  onHit(enemy: any, allEnemies: any[]): boolean {
    if (this.hitSet.has(enemy)) return true;  // 已命中过，返回true阻止重复伤害
    this.hitSet.add(enemy);

    // 雷链：从首个命中目标起连环跳 CHAIN_JUMPS 次。
    // 每一跳的起点是**上一跳的目标**，所以 3 跳会拉出一条折线，
    // 而不是「同一个点散出三条线」——后者读起来像一次 AOE，不像链。
    if (this.hasChain) {
      let from: any = enemy;
      for (let hop = 0; hop < CHAIN_JUMPS; hop++) {
        let target: any = null;
        let best = CHAIN_JUMP_RANGE;
        for (const e of allEnemies) {
          if (!e || !e.active || e === from || this.hitSet.has(e) || this.chainVisited.has(e)) continue;
          const d = Phaser.Math.Distance.Between(from.x, from.y, e.x, e.y);
          if (d < best) { best = d; target = e; }
        }
        if (!target) break;
        this.chainVisited.add(target);
        this.scene.events.emit('chain-fx', from.x, from.y, target.x, target.y);
        this.scene.events.emit('chain-damage', target, this.chainDamage);
        from = target;
      }
    }

    if (this.hitSet.size > this.pierce + 1) {
      this.destroy();
      return true;
    }
    return false;  // 首次命中，应造成伤害
  }

  destroy(fromScene?: boolean): void {
    this.art.destroy();
    super.destroy(fromScene);
  }
}

import { Enemy } from './Enemy';

import { WORLD_DEPTH } from '../utils/depth';