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
const TEAR_INTERVAL = 0.28;     // 滴血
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

  /** 各持续特效的发射累加器 */
  private acc: Record<AccKey, number> = {
    poison: 0, burn: 0, tear: 0, rust: 0, weaken: 0,
  };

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
  }

  /** 每帧推进（由 GameScene.update 调用） */
  update(dt: number, player: Player): void {
    if (!player || !player.active) return;
    this.updateBodyTint(player);
    this.updateStars(dt, player);
    this.updateFrost(dt, player);
    this.updateGrieve(dt, player);
    this.updateWeakenRing(dt, player);
    this.updateMistAndFlame(dt, player);
    this.emitPoison(dt, player);
    this.emitBurn(dt, player);
    this.emitTear(dt, player);
    this.emitRust(dt, player);
    this.emitWeaken(dt, player);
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
    else if (DebuffSystem.hasDebuff(player.debuffContainer, 'tear')) tint = TINT_TEAR;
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

  /** 撕裂：从身上往下滴落的血珠 */
  private emitTear(dt: number, player: Player): void {
    const has = DebuffSystem.hasDebuff(player.debuffContainer, 'tear');
    const n = this.drain('tear', dt, TEAR_INTERVAL, has);
    for (let i = 0; i < n; i++) {
      const ox = (Math.random() - 0.5) * 18;
      this.emit(
        player.x + ox, player.y - 6 + Math.random() * 10,
        ox * 0.5, 26 + Math.random() * 12,
        0xe53935, 0.5, 1.1, false, 1,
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
  }
}
