/**
 * 土墙 - 土行厚土壁垒
 * 在玩家周围生成实体墙，阻挡敌人移动
 * 持续一段时间后消失
 *
 * 渲染：
 *   上一版每帧 Graphics 画「一个半径 20 的土球 + 三个深色斑点」，机制却是
 *   「八面土墙拔地而起」—— 玩家看到的是一圈土疙瘩。现改为：
 *   - 三款烘焙石壁纹理（宽 > 高、顶部不规则、带横向岩纹与裂纹），生成时随机取一款并随机微转；
 *   - 生成播一次 scaleY 0.15→1 的「拔起」动画 + 落地尘粒子；
 *   - 运行期不重绘，只在剩余时间不足时改 alpha。
 */
import Phaser from 'phaser';
import { COLORS } from '../utils/colors';
import { bakeArt } from '../utils/artCache';
import { EmitParticleFn } from '../utils/fx';

import { WORLD_DEPTH } from '../utils/depth';

/** 石壁纹理尺寸（宽 > 高，读作「墙」而不是「球」） */
const WALL_W = 58;
const WALL_H = 42;
/**
 * 碰撞半径（与视觉尺寸匹配：宽 50 → 半宽 25，取 20 留一点余量）。
 * 生成、接触判定、以及「被泰山压顶碾碎」的距离判定共用这一个值。
 */
export const WALL_R = 20;
/** 烘焙画布边长（正方形，需大于最长边） */
const WALL_CANVAS = Math.max(WALL_W, WALL_H) + 8;
/** 纹理变体数 */
const WALL_VARIANTS = 3;

/**
 * 烘焙石壁：圆角矩形主体 + 不规则顶部轮廓 + 横向岩纹 + 裂纹。
 * 原点为画布中心。
 */
function wallTexture(scene: Phaser.Scene, variant: number): string {
  return bakeArt(scene, `fx/earthWall/${variant}`, WALL_CANVAS, (g, cx, cy) => {
    const hw = WALL_W / 2;
    const hh = WALL_H / 2;
    // 每个变体的顶部起伏不同
    const peak = [
      [[-hw + 2, 0], [-hw * 0.5, -1.5], [-hw * 0.1, -4], [hw * 0.35, -2], [hw - 2, 0.5]],
      [[-hw + 2, 0.5], [-hw * 0.55, -3.5], [-hw * 0.2, -1], [hw * 0.2, -4.5], [hw - 2, -0.5]],
      [[-hw + 2, -0.5], [-hw * 0.6, -2], [-hw * 0.25, -5], [hw * 0.1, -1.5], [hw * 0.6, -3], [hw - 2, 0]],
    ][variant % WALL_VARIANTS];

    const outline: Phaser.Geom.Point[] = [
      new Phaser.Geom.Point(cx - hw, cy + hh),
      new Phaser.Geom.Point(cx - hw, cy - hh + 6),
      ...peak.map(([px, py]) => new Phaser.Geom.Point(cx + px, cy + py - hh + 6)),
      new Phaser.Geom.Point(cx + hw, cy + hh),
    ];

    // 投影
    g.fillStyle(COLORS.BLACK, 0.4);
    g.fillPoints(outline.map(p => new Phaser.Geom.Point(p.x + 2, p.y + 4)), true);
    // 主体：先用平涂色铺满（Graphics 的渐变填充对多边形不可靠，会渲染成近黑）
    g.fillStyle(0x8d6e63, 1);
    g.fillPoints(outline, true);
    // 下半部压暗，制造「上亮下暗」的体积感
    g.fillStyle(0x3e2723, 0.35);
    g.fillRect(cx - hw + 1.5, cy + 1, WALL_W - 3, hh - 1);
    // 描边
    g.lineStyle(2, 0x4e342e, 0.95);
    g.strokePoints(outline, true, true);

    // 横向岩纹（层理）
    g.lineStyle(1.4, 0x3e2723, 0.5);
    for (let i = 1; i <= 2; i++) {
      const y = cy - hh + 6 + (WALL_H - 6) * (i / 3);
      g.beginPath();
      g.moveTo(cx - hw + 3, y);
      g.lineTo(cx - hw * 0.25, y + (i % 2 ? 1.2 : -1));
      g.lineTo(cx + hw * 0.3, y + (i % 2 ? -0.8 : 1));
      g.lineTo(cx + hw - 3, y);
      g.strokePath();
    }

    // 裂纹：每个变体位置不同
    g.lineStyle(1.2, 0x2b1a16, 0.7);
    const crackX = [-hw * 0.35, hw * 0.2, -hw * 0.05][variant % WALL_VARIANTS];
    g.beginPath();
    g.moveTo(cx + crackX, cy - hh + 6);
    g.lineTo(cx + crackX + 3, cy - 2);
    g.lineTo(cx + crackX - 1.5, cy + 4);
    g.strokePath();

    // 顶部受光面（薄高光）
    g.fillStyle(0xc4a493, 0.5);
    g.fillPoints([
      new Phaser.Geom.Point(cx - hw + 2, cy - hh + 7),
      ...peak.map(([px, py]) => new Phaser.Geom.Point(cx + px, cy + py - hh + 8)),
    ], true);
  });
}

export class EarthWall extends Phaser.Physics.Arcade.Sprite {
  public life: number;
  public maxLife: number;
  /** 可抵挡的投射物次数 */
  public blockCharges: number;
  /** 每秒对贴着墙的敌人造成的伤害（= 本法术的面板伤害，生成时快照） */
  public damage: number;
  /** 接触伤害计时（秒）；生成那一下已有落地伤害，所以首跳从 1 秒后开始 */
  public damageTimer = 1;
  /** 法术身份：接触伤害归到「厚土壁垒」名下，由生成方赋值 */
  public sourceKey: string | null = null;
  public sourceLabel: string | null = null;
  /** 已进入碎裂动画（抵挡次数用尽），避免重复触发 */
  private breaking = false;

  constructor(
    scene: Phaser.Scene, x: number, y: number, duration: number,
    blockCharges = 1, damage = 0, emit?: EmitParticleFn,
  ) {
    const variant = Math.floor(Math.random() * WALL_VARIANTS);
    super(scene, x, y, wallTexture(scene, variant));
    scene.add.existing(this);
    scene.physics.add.existing(this);

    this.life = duration;
    this.maxLife = duration;
    this.blockCharges = blockCharges;
    this.damage = damage;

    // 碰撞体回正到精灵中心（纹理已换成 50×36，不再是 1×1 占位图）
    const body = this.body as Phaser.Physics.Arcade.Body;
    body.setImmovable(true);
    body.setCircle(WALL_R, WALL_CANVAS / 2 - WALL_R, WALL_CANVAS / 2 - WALL_R);
    body.moves = false;

    this.setDepth(WORLD_DEPTH.STRUCTURE);
    // 随机微转 + 「拔地而起」
    this.setRotation((Math.random() - 0.5) * 0.16);
    this.setAlpha(0);
    this.setScale(1, 0.15);
    scene.tweens.add({
      targets: this,
      scaleY: 1,
      alpha: 1,
      duration: 190,
      ease: 'Back.easeOut',
    });

    // 落地尘
    if (emit) {
      for (let i = 0; i < 7; i++) {
        const a = Math.random() * Math.PI * 2;
        emit(
          x + Math.cos(a) * (WALL_R * 0.6), y + Math.sin(a) * 8,
          Math.cos(a) * 42, -6 - Math.random() * 16,
          0xa1887f, 0.4 + Math.random() * 0.2, 1.1, false, 0.75,
        );
      }
    }
  }

  /**
   * 抵挡次数用尽：这面墙已经「碎」了 —— 贴图、碰撞体、接触伤害一起撤掉。
   *
   * 只隐藏贴图而保留 body 会变成一面**看不见的墙**，比现在（过期一起消失）更误导；
   * 所以这里先关 body，再走和「到时间消失」同一条销毁路径。
   * 碎裂用快速压扁 + 散尘，与到期那 0.7 秒的慢淡出区分开。
   */
  breakDown(emit?: EmitParticleFn): void {
    if (this.breaking || !this.active) return;
    this.breaking = true;
    const body = this.body as Phaser.Physics.Arcade.Body | null;
    if (body) body.enable = false;
    if (emit) {
      for (let i = 0; i < 6; i++) {
        const a = Math.random() * Math.PI * 2;
        emit(
          this.x + Math.cos(a) * (WALL_R * 0.5), this.y + Math.sin(a) * 6,
          Math.cos(a) * 70, -10 - Math.random() * 26,
          0x8d6e63, 0.35 + Math.random() * 0.2, 0.9, false, 0.7,
        );
      }
    }
    this.scene.tweens.add({
      targets: this,
      scaleY: 0.25,
      alpha: 0,
      duration: 150,
      ease: 'Quad.easeIn',
      onComplete: () => this.destroy(),
    });
  }

  update(dt: number): void {
    // 碎裂动画期间不再推进寿命：否则可能和 tween 的 onComplete 抢着 destroy
    if (this.breaking) return;
    this.life -= dt;
    if (this.life <= 0) {
      this.destroy();
      return;
    }
    // 末段淡出（只改 alpha，不重绘；生成动画期间不要抢它的 scale）
    if (this.life < 0.7) {
      this.setAlpha(Math.max(0, this.life / 0.7));
    }
  }
}
