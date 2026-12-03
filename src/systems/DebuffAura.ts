/**
 * 玩家本体 debuff 附着特效
 *
 * 解决的问题：HUD 上的 debuff 条目只能事后查看，战斗中玩家很难从角色本体
 * 判断「我现在中了什么」。这里给每种 debuff 一个持续的世界层表现，
 * 让状态直接长在人身上。
 *
 * 三种手段，按「信息量 / 开销」排序：
 *   1. **本体色调**（最有效）：给角色纹理乘一个状态色，一眼可辨，
 *      且不遮挡 24px 高的小人轮廓——见 Player.setDebuffTint；
 *   2. **常驻形状**（眩晕星环 / 减速霜环 / 禁疗封印环 / 衰弱紫环）：
 *      一次性创建 Image，每帧只改 position / alpha / scale，不重绘、不新建；
 *   3. **持续喷发**（中毒 / 燃烧 / 撕裂 / 锈蚀 / 衰弱）：按固定频率向
 *      GameScene 的共享粒子池发粒，与命中火花共用同屏上限，池满自动丢弃。
 *
 * 原先 Player.update 里用 glowGfx 每帧重绘的眩晕星 / 撕裂血滴 / 衰弱光环
 * 已迁移到这里（Graphics 每帧重绘同一条指令列表，长期看是性能负债）。
 */
import Phaser from 'phaser';
import type { Player } from '../entities/Player';
import { DebuffSystem } from './DebuffSystem';
import { bakeArt } from '../utils/artCache';
import { COLORS } from '../utils/colors';
import { WORLD_DEPTH } from '../utils/depth';

/** 粒子发射回调，指向 GameScene 的共享粒子池 */
export type AuraParticleEmit = (
  x: number, y: number, vx: number, vy: number, color: number,
  life?: number, scale?: number, grow?: boolean, alphaMul?: number,
) => void;

/** 眩晕星环：3 颗星绕头顶椭圆旋转 */
const STAR_COUNT = 3;
const STAR_RX = 16;          // 椭圆横向半径
const STAR_RY = 5;           // 椭圆纵向半径（压扁才有环绕头部 3D 感）
const STAR_Y = -21;          // 相对玩家中心的头顶高度（小人绘制范围到 -15）
const STAR_SPEED = 3.4;      // 弧度/秒

/** 各种持续粒子的发射间隔（秒）。柔光层已铺出状态色，粒子只做动态点缀 */
const POISON_INTERVAL = 0.55;   // 1.8 粒/秒
const BURN_INTERVAL = 0.14;     // 7 粒/秒
const TEAR_INTERVAL = 0.28;     // 静止时：滴血
/** 撕裂 + 跑动：**每粒**的发射间隔（≈ 150 粒/秒，跑起来背后是一条血线） */
const TEAR_SPRAY_INTERVAL = 0.0065;
/** 单帧最多补发几粒（卡顿时不补整条血线，只丢积压） */
const TEAR_SPRAY_MAX_PER_FRAME = 6;
const RUST_INTERVAL = 0.22;     // 锈屑，层数越高越密
const WEAKEN_INTERVAL = 0.3;    // 紫雾

/** 单帧最多补发几粒（卡顿恢复时避免一次性喷出十几粒） */
const MAX_PARTICLES_PER_FRAME = 4;

type AccKey = 'poison' | 'burn' | 'tear' | 'rust' | 'weaken';

/**
 * 本体状态色调。用接近白的淡色做乘算，只让角色轻微偏色：
 * 越接近纯色，越像「换了个皮肤」而不是「中了状态」，
 * 而且会把同色系的附着粒子吞掉（橙色火苗落在橙色人身上就看不见了）。
 */
const TINT_HEAL_BLOCK = 0xffd6da;
const TINT_POISON = 0xd6ffc8;
const TINT_BURN = 0xffdcc8;
const TINT_SLOW = 0xc8ecff;
const TINT_WEAKEN = 0xdcccf5;
const TINT_RUST = 0xe8d5bd;
const TINT_TEAR = 0xffcccc;
/** 撕裂 + 跑动：本体压得更红，配合血雾一眼可辨 */
const TINT_TEAR_RUNNING = 0xffb3b3;

export class DebuffAura {
  private scene: Phaser.Scene;
  private emit: AuraParticleEmit;

  /** 眩晕星环（3 颗常驻 Image，按需显示） */
  private stars: Phaser.GameObjects.Image[] = [];
  private starAngle = 0;
  /** 减速霜环（脚下压扁椭圆） */
  private frost: Phaser.GameObjects.Image;
  private frostPhase = 0;
  /** 禁疗封印环（贴身脉动） */
  private grieve: Phaser.GameObjects.Image;
  private grievePhase = 0;
  /** 衰弱紫环（原来 Player 里每帧重绘的那一圈） */
  private weakenRing: Phaser.GameObjects.Image;
  private weakenPhase = 0;
  /** 中毒：脚下绿色雾团（柔光，压扁贴地） */
  private poisonMist: Phaser.GameObjects.Image;
  /** 燃烧：贴身橙色火气（柔光，脉动） */
  private burnAura: Phaser.GameObjects.Image;
  private burnPhase = 0;
  /** 撕裂 + 跑动：身后的血雾团（让「在飙血」这件事在平视距离也一眼可见） */
  private tearMist: Phaser.GameObjects.Image | null = null;
  private tearMistPhase = 0;

  /** 各持续特效的发射累加器 */
  private acc: Record<AccKey, number> = {
    poison: 0, burn: 0, tear: 0, rust: 0, weaken: 0,
  };

  /** 撕裂喷洒的独立累加器（与静止滴血分开，切模式时不会互相补帧） */
  private tearSprayAcc = 0;
  /** 上一帧位置，用来在没有物理 body 时兜底判断「是否在移动」 */
  private lastX = Number.NaN;
  private lastY = Number.NaN;
  /** 本帧是否判定为移动（撕裂色调与喷洒共用，避免一帧算两次） */
  private tearRunning = false;

  constructor(scene: Phaser.Scene, emit: AuraParticleEmit) {
    this.scene = scene;
    this.emit = emit;

    const starTex = bakeArt(scene, 'fx/debuff/star', 18, (g, cx, cy) => {
      // 八顶点星形：4 个长角 + 4 个短角，白色烘焙后 tint 上色
      const outer = 7;
      const inner = 2.6;
      g.fillStyle(COLORS.WHITE, 1);
      g.beginPath();
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2 - Math.PI / 2;
        const r = i % 2 === 0 ? outer : inner;
        const px = cx + Math.cos(a) * r;
        const py = cy + Math.sin(a) * r;
        if (i === 0) g.moveTo(px, py);
        else g.lineTo(px, py);
      }
      g.closePath();
      g.fillPath();
      // 中心亮核，让星在小尺寸下也有「发光点」的重心
      g.fillStyle(COLORS.WHITE, 0.85);
      g.fillCircle(cx, cy, 1.7);
    });

    this.stars = [];
    for (let i = 0; i < STAR_COUNT; i++) {
      this.stars.push(
        scene.add.image(0, 0, starTex)
          .setDepth(WORLD_DEPTH.FX)
          .setVisible(false),
      );
    }

    // 霜环：虚线圆 + 内细圈 + 6 道外扩霜棱
    const frostTex = bakeArt(scene, 'fx/debuff/frost', 36, (g, cx, cy) => {
      const r = 13;
      g.lineStyle(2.6, COLORS.WHITE, 0.95);
      const segs = 7;
      for (let i = 0; i < segs; i++) {
        const a0 = (i / segs) * Math.PI * 2;
        const a1 = a0 + ((Math.PI * 2) / segs) * 0.55;
        g.beginPath();
        g.arc(cx, cy, r, a0, a1);
        g.strokePath();
      }
      g.lineStyle(1.2, COLORS.WHITE, 0.45);
      g.strokeCircle(cx, cy, r - 3.5);
      g.lineStyle(2, COLORS.WHITE, 0.85);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
        g.beginPath();
        g.moveTo(cx + Math.cos(a) * (r + 1), cy + Math.sin(a) * (r + 1));
        g.lineTo(cx + Math.cos(a) * (r + 4.5), cy + Math.sin(a) * (r + 4.5));
        g.strokePath();
      }
    });
    this.frost = scene.add.image(0, 0, frostTex)
      .setDepth(WORLD_DEPTH.GROUND_AURA)
      .setTint(0xa7f3ff)
      .setVisible(false);

    // 封印环：双圈，内粗外细。半径略大于本体（宽 14 / 高 28），
    // 让环「箍住人」而不是压在身上挡动作。
    const ringTex = bakeArt(scene, 'fx/debuff/ring', 44, (g, cx, cy) => {
      g.lineStyle(3.2, COLORS.WHITE, 0.6);
      g.strokeCircle(cx, cy, 15);
      g.lineStyle(1.2, COLORS.WHITE, 0.95);
      g.strokeCircle(cx, cy, 17.5);
    });
    this.grieve = scene.add.image(0, 0, ringTex)
      .setDepth(WORLD_DEPTH.PLAYER_GLOW)
      .setTint(0xff1744)
      .setVisible(false);
    this.weakenRing = scene.add.image(0, 0, ringTex)
      .setDepth(WORLD_DEPTH.PLAYER_GLOW)
      .setTint(0x9575cd)
      .setVisible(false);

    /**
     * 柔光圆：8 层同心圆叠出边缘渐隐的光团。
     *
     * 为什么需要它：玩家精灵只有 24px 高，用 3px 半径的粒子和 24px 的身体
     * 做「雾」和「火」，粒子全落在身体内部，只会糊成几个点。
     * 柔光团铺在角色身后（PLAYER_GLOW 层，压在本体之下），
     * 既能把状态色铺开，又完全不遮挡五官与动作帧。
     */
    const glowTex = bakeArt(scene, 'fx/debuff/glow', 64, (g, cx, cy) => {
      for (let i = 8; i >= 1; i--) {
        g.fillStyle(COLORS.WHITE, 0.09);
        g.fillCircle(cx, cy, (i / 8) * 30);
      }
    });
    this.poisonMist = scene.add.image(0, 0, glowTex)
      .setDepth(WORLD_DEPTH.PLAYER_GLOW)
      .setTint(0x7ee88a)
      .setVisible(false);
    this.burnAura = scene.add.image(0, 0, glowTex)
      .setDepth(WORLD_DEPTH.PLAYER_GLOW)
      .setTint(0xff8a52)
      .setVisible(false);
    // 血雾复用同一张柔光纹理，压暗成暗红，跑动时贴在身后
    this.tearMist = scene.add.image(0, 0, glowTex)
      .setDepth(WORLD_DEPTH.PLAYER_GLOW)
      .setTint(0xc62828)
      .setVisible(false);
  }

  /** 每帧推进（由 GameScene.update 调用） */
  update(dt: number, player: Player): void {
    if (!player || !player.active) return;
    // 移动判定每帧只算一次：撕裂的「跑动喷洒」与本体色调都要用
    this.tearRunning = this.isPlayerMoving(player);
    this.updateBodyTint(player);
    this.updateStars(dt, player);
    this.updateFrost(dt, player);
    this.updateGrieve(dt, player);
    this.updateWeakenRing(dt, player);
    this.updateMistAndFlame(dt, player);
    this.updateTearMist(dt, player);
    this.emitPoison(dt, player);
    this.emitBurn(dt, player);
    this.emitTear(dt, player);
    this.emitRust(dt, player);
    this.emitWeaken(dt, player);
  }

  /**
   * 玩家是否在移动。
   *
   * 优先读物理体速度（最准）；没有 body 时退回「帧间位移」，
   * 阈值取得很低（约 24 px/s），因为撕裂的视觉切换只需要区分
   * 「站着滴血」和「跑着喷血」，不需要精确速度。
   */
  private isPlayerMoving(player: Player): boolean {
    const body = player.body as Phaser.Physics.Arcade.Body | null;
    if (body && typeof body.velocity?.x === 'number') {
      if (body.velocity.x * body.velocity.x + body.velocity.y * body.velocity.y > 24 * 24) return true;
    }
    const moved = Number.isNaN(this.lastX)
      ? 0
      : Math.hypot(player.x - this.lastX, player.y - this.lastY);
    this.lastX = player.x;
    this.lastY = player.y;
    return moved > 1.2;
  }

  /** 中毒绿雾 / 燃烧火气：贴在角色身后的柔光团，只改 alpha 与尺寸 */
  private updateMistAndFlame(dt: number, player: Player): void {
    const poisoned = player.poisonTimer > 0;
    this.poisonMist.setVisible(poisoned);
    if (poisoned) {
      // 用时间做呼吸，不用 tween：整局都在的状态开 tween 会反复创建销毁
      const p = 0.5 + 0.5 * Math.sin(player.poisonTimer * 2.6);
      this.poisonMist.setPosition(player.x, player.y + 11);
      this.poisonMist.setScale(0.88 + p * 0.08, 0.38 + p * 0.06);
      this.poisonMist.setAlpha(0.55 + p * 0.35);
    }

    const burning = player.burnTimer > 0;
    this.burnAura.setVisible(burning);
    if (burning) {
      this.burnPhase += dt * 9;
      // 两个不同频率的正弦叠加，避免「一刀一刀」的规律闪烁
      const p = 0.5 + 0.5 * Math.sin(this.burnPhase) * 0.7 + 0.15 * Math.sin(this.burnPhase * 2.7);
      this.burnAura.setPosition(player.x, player.y - 1);
      // 纵向拉长成椭圆，读作往上窜的火舌而不是一圈均匀光晕
      this.burnAura.setScale(0.74 + p * 0.08, 0.92 + p * 0.12);
      this.burnAura.setAlpha(0.55 + p * 0.3);
    }
  }

  /** 撕裂 + 跑动：身后一团脉动的暗红血雾，半径随呼吸轻微涨缩 */
  private updateTearMist(dt: number, player: Player): void {
    const mist = this.tearMist;
    if (!mist) return;
    const show = this.tearRunning && DebuffSystem.hasDebuff(player.debuffContainer, 'tear');
    if (!show) {
      if (mist.visible) mist.setVisible(false);
      return;
    }
    this.tearMistPhase += dt;
    const p = 0.5 + 0.5 * Math.sin(this.tearMistPhase * 11);
    // 往速度反方向偏 8px：血是被甩在身后的，不是缠在身上
    const body = player.body as Phaser.Physics.Arcade.Body | null;
    let bx = 0;
    let by = 0;
    if (body && (body.velocity.x || body.velocity.y)) {
      const len = Math.hypot(body.velocity.x, body.velocity.y) || 1;
      bx = -body.velocity.x / len;
      by = -body.velocity.y / len;
    }
    mist.setVisible(true);
    mist.setPosition(player.x + bx * 8, player.y + by * 8 - 1);
    mist.setScale(0.72 + p * 0.1, 0.6 + p * 0.08);
    mist.setAlpha(0.2 + p * 0.16);
  }

  /**
   * 本体色调：同时中多个状态时只取一个（优先级越高越先判），
   * 否则多个 tint 相乘会把小人压成灰黑。
   */
  private updateBodyTint(player: Player): void {
    let tint: number | null = null;
    if (player.healBlockTimer > 0) tint = TINT_HEAL_BLOCK;
    else if (player.poisonTimer > 0) tint = TINT_POISON;
    else if (player.burnTimer > 0) tint = TINT_BURN;
    else if (player.slowTimer > 0) tint = TINT_SLOW;
    else if (DebuffSystem.hasDebuff(player.debuffContainer, 'weaken')) tint = TINT_WEAKEN;
    else if (((player as unknown as { rustTimer?: number }).rustTimer ?? 0) > 0) tint = TINT_RUST;
    else if (DebuffSystem.hasDebuff(player.debuffContainer, 'tear')) {
      tint = this.tearRunning ? TINT_TEAR_RUNNING : TINT_TEAR;
    }
    player.setDebuffTint(tint);
  }

  /**
   * 累加计时并返回本帧应发射的粒子数。
   * 卡顿时会一次性补发多粒，这里钳到上限并丢弃积压，避免恢复瞬间喷一屏。
   */
  private drain(key: AccKey, dt: number, interval: number, active: boolean): number {
    if (!active) {
      this.acc[key] = 0;
      return 0;
    }
    this.acc[key] += dt;
    const n = Math.min(MAX_PARTICLES_PER_FRAME, Math.floor(this.acc[key] / interval));
    this.acc[key] -= n * interval;
    if (this.acc[key] > interval) this.acc[key] = 0;
    return n;
  }

  /** 眩晕：三颗星绕头顶椭圆旋转，绕到后方时缩小变暗 */
  private updateStars(dt: number, player: Player): void {
    const stunned = DebuffSystem.hasDebuff(player.debuffContainer, 'stun');
    if (!stunned) {
      if (this.stars[0].visible) for (const s of this.stars) s.setVisible(false);
      return;
    }
    this.starAngle += dt * STAR_SPEED;
    for (let i = 0; i < STAR_COUNT; i++) {
      const a = this.starAngle + (i / STAR_COUNT) * Math.PI * 2;
      const front = (Math.sin(a) + 1) * 0.5;   // 0 = 转到脑后，1 = 转到眼前
      const s = this.stars[i];
      s.setVisible(true);
      s.setPosition(player.x + Math.cos(a) * STAR_RX, player.y + STAR_Y + Math.sin(a) * STAR_RY);
      s.setScale(0.5 + front * 0.26);
      s.setAlpha(0.55 + front * 0.45);
      s.setTint(front > 0.5 ? COLORS.TEXT_GOLD : 0xffca28);
    }
  }

  /** 减速：脚下霜环呼吸（压扁成地面椭圆） */
  private updateFrost(dt: number, player: Player): void {
    const slowed = player.slowTimer > 0;
    if (!slowed) {
      if (this.frost.visible) this.frost.setVisible(false);
      return;
    }
    this.frostPhase += dt;
    const p = 0.5 + 0.5 * Math.sin(this.frostPhase * 3.6);
    const sc = 1.0 + p * 0.14;
    this.frost.setVisible(true);
    this.frost.setPosition(player.x, player.y + 12);
    this.frost.setAlpha(0.6 + p * 0.35);
    this.frost.setScale(sc, sc * 0.44);
  }

  /** 禁疗：贴身暗红光环脉动 */
  private updateGrieve(dt: number, player: Player): void {
    const blocked = player.healBlockTimer > 0;
    if (!blocked) {
      if (this.grieve.visible) this.grieve.setVisible(false);
      return;
    }
    this.grievePhase += dt;
    const p = 0.5 + 0.5 * Math.sin(this.grievePhase * 5.2);
    this.grieve.setVisible(true);
    this.grieve.setPosition(player.x, player.y - 2);
    this.grieve.setAlpha(0.34 + p * 0.4);
    this.grieve.setScale(0.92 + p * 0.08);
  }

  /** 衰弱：紫色光环缓慢胀缩（取代 Player 原先每帧重绘的那一圈） */
  private updateWeakenRing(dt: number, player: Player): void {
    const weakened = DebuffSystem.hasDebuff(player.debuffContainer, 'weaken');
    if (!weakened) {
      if (this.weakenRing.visible) this.weakenRing.setVisible(false);
      return;
    }
    this.weakenPhase += dt;
    const p = 0.5 + 0.5 * Math.sin(this.weakenPhase * 4.2);
    this.weakenRing.setVisible(true);
    this.weakenRing.setPosition(player.x, player.y - 1);
    this.weakenRing.setAlpha(0.3 + p * 0.35);
    this.weakenRing.setScale(1.12 + p * 0.1);
  }

  /** 中毒：脚下绿雾向外扩散上浮（低透明度 + 大尺寸读作雾团，不是火星） */
  private emitPoison(dt: number, player: Player): void {
    const n = this.drain('poison', dt, POISON_INTERVAL, player.poisonTimer > 0);
    for (let i = 0; i < n; i++) {
      const ox = (Math.random() - 0.5) * 20;
      this.emit(
        player.x + ox, player.y + 10 + Math.random() * 3,
        // 向外扩散：雾要摊开，不能像烟柱一样往中间收
        ox * 2.2, -13 - Math.random() * 8,
        COLORS.GREEN, 1.4, 2.6, false, 0.6,
      );
    }
  }

  /**
   * 燃烧：脚下往上窜的火苗。
   * vx 只做轻微向心收敛（过强会把所有粒子挤到中线上糊成一坨），
   * 靠 vy / life 的较大随机差拉开长短，读作"一簇跳动的火"。
   */
  private emitBurn(dt: number, player: Player): void {
    const n = this.drain('burn', dt, BURN_INTERVAL, player.burnTimer > 0);
    for (let i = 0; i < n; i++) {
      const ox = (Math.random() - 0.5) * 22;
      const gold = Math.random() < 0.3;
      this.emit(
        player.x + ox, player.y + 7 + Math.random() * 8,
        -ox * 0.55, -14 - Math.random() * 24,
        gold ? COLORS.TEXT_GOLD : 0xff7043,
        0.36 + Math.random() * 0.34, gold ? 0.9 : 1.05 + Math.random() * 0.4, false, 1,
      );
    }
  }

  /**
   * 撕裂：
   *   - 静止：维持原表现，从身上慢慢往下滴血珠（TEAR_INTERVAL）；
   *   - 移动：剧烈喷洒——往后甩出一束高速血珠 + 少量暗红血雾，
   *     频率高一个量级，跑动时背后会拖出一条血线（撕裂本来就是
   *     「按移动距离结算伤害」，视觉上就该越跑越飙血）。
   */
  private emitTear(dt: number, player: Player): void {
    const has = DebuffSystem.hasDebuff(player.debuffContainer, 'tear');
    if (!has) {
      this.acc.tear = 0;
      this.tearSprayAcc = 0;
      return;
    }

    if (!this.tearRunning) {
      // 静止：原样保留滴血，跑动期间积压的喷洒计时一并清零
      this.tearSprayAcc = 0;
      const n = this.drain('tear', dt, TEAR_INTERVAL, true);
      for (let i = 0; i < n; i++) {
        const ox = (Math.random() - 0.5) * 18;
        this.emit(
          player.x + ox, player.y - 6 + Math.random() * 10,
          ox * 0.5, 26 + Math.random() * 12,
          0xe53935, 0.5, 1.1, false, 1,
        );
      }
      return;
    }

    // 移动：滴血累加器归零，避免停下瞬间补出一串血珠
    this.acc.tear = 0;
    this.tearSprayAcc += dt;
    const burst = Math.min(TEAR_SPRAY_MAX_PER_FRAME, Math.floor(this.tearSprayAcc / TEAR_SPRAY_INTERVAL));
    this.tearSprayAcc -= burst * TEAR_SPRAY_INTERVAL;
    // 累加器不许为负，也不留超过两粒的积压（否则停/走切换时会喷一大坨）
    if (this.tearSprayAcc < 0 || this.tearSprayAcc > TEAR_SPRAY_INTERVAL * 2) this.tearSprayAcc = 0;

    // 喷洒方向 = 移动方向的反向（血往后甩，读作「被撕开的口子在漏」）
    const body = player.body as Phaser.Physics.Arcade.Body | null;
    let dx = 0;
    let dy = 1;
    if (body && (body.velocity.x || body.velocity.y)) {
      const len = Math.hypot(body.velocity.x, body.velocity.y) || 1;
      dx = -body.velocity.x / len;
      dy = -body.velocity.y / len;
    }

    for (let i = 0; i < burst; i++) {
      const spread = (Math.random() - 0.5) * 1.5;   // ±43° 扇形
      const cos = Math.cos(spread);
      const sin = Math.sin(spread);
      const speed = 165 + Math.random() * 215;
      const vx = (dx * cos - dy * sin) * speed;
      const vy = (dx * sin + dy * cos) * speed;
      // 亮红为主，掺一成暗红让血束有层次（全亮红会糊成一片粉）
      const dark = Math.random() < 0.18;
      this.emit(
        player.x + (Math.random() - 0.5) * 12,
        player.y - 6 + Math.random() * 13,
        vx + (Math.random() - 0.5) * 60,
        vy + (Math.random() - 0.5) * 60,
        dark ? 0xb71c1c : (Math.random() < 0.35 ? 0xff4d42 : 0xf1231f),
        0.28 + Math.random() * 0.22,
        1.55 + Math.random() * 1.35,
        false,
        1,
      );
    }

    // 每帧补一粒贴身的低速血雾：血束之外还有一团扩散的红，远看也扎眼
    if (burst > 0 && Math.random() < 0.45) {
      this.emit(
        player.x + (Math.random() - 0.5) * 12,
        player.y - 3 + Math.random() * 10,
        -dx * 40 + (Math.random() - 0.5) * 40,
        -dy * 40 + (Math.random() - 0.5) * 40,
        0x8e0000, 0.34, 3.2, true, 0.5,
      );
    }
  }

  /** 锈蚀：向下剥落的锈屑，层数越高越密 */
  private emitRust(dt: number, player: Player): void {
    const anyPlayer = player as unknown as { rustTimer?: number; rustStacks?: number };
    const timer = anyPlayer.rustTimer ?? 0;
    const stacks = anyPlayer.rustStacks ?? 0;
    const interval = stacks >= 3 ? RUST_INTERVAL * 0.45 : RUST_INTERVAL;
    const n = this.drain('rust', dt, interval, timer > 0);
    for (let i = 0; i < n; i++) {
      const ox = (Math.random() - 0.5) * 18;
      this.emit(
        player.x + ox, player.y - 8 + Math.random() * 8,
        ox * 0.7, 18 + Math.random() * 12,
        0xb08a6a, 0.55, 0.85, false, 1,
      );
    }
  }

  /** 衰弱：贴身紫雾缓慢萦绕上升 */
  private emitWeaken(dt: number, player: Player): void {
    const has = DebuffSystem.hasDebuff(player.debuffContainer, 'weaken');
    const n = this.drain('weaken', dt, WEAKEN_INTERVAL, has);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      this.emit(
        player.x + Math.cos(a) * 14, player.y + Math.sin(a) * 10,
        Math.cos(a) * 5, -15 - Math.random() * 9,
        0x9575cd, 0.85, 2.0, false, 0.75,
      );
    }
  }

  /** 场景关闭时回收常驻 Image（场景自身也会销毁，这里保证引用不留悬空） */
  destroy(): void {
    for (const s of this.stars) s.destroy();
    this.stars = [];
    this.frost.destroy();
    this.grieve.destroy();
    this.weakenRing.destroy();
    this.poisonMist.destroy();
    this.burnAura.destroy();
    this.tearMist?.destroy();
    this.tearMist = null;
  }
}
