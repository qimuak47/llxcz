/**
 * 死亡余韵：池化「击飞残影」+ 地面「水墨晕染贴花」
 *
 * 性能与生命周期约束：
 * - 完全预分配环形池（残影 80 / 贴花 160），运行期不 new Image、不烘焙新纹理、不建 tween；
 * - 所有运动在 `update(dt)` 里手动积分，暂停时不推进，随场景 shutdown 一次性销毁；
 * - 贴花环形覆盖最老槽位（24s 慢淡出），残影 0.46s 抛物线翻滚落地压扁后回池隐藏。
 */
import Phaser from 'phaser';
import { bakeCanvasTexture } from '../utils/artCache';

export const DEATH_AFTERMATH_TUNING = {
  ghostPoolSize: 80,
  decalPoolSize: 160,
  ghostLife: 0.46,
  ghostLaunchSpeed: 235,     // px/s 水平击飞初速
  ghostBossLaunchSpeed: 125, // boss 重，飞不远
  ghostUpSpeed: 135,         // 弹起垂直初速（只作用于视觉高度 h）
  ghostGravity: 980,         // 视觉高度重力 px/s²
  ghostSpinDegPerSec: 420,   // 翻滚角速度
  decalLife: 24,             // 贴花驻留秒数
  decalFadeSeconds: 5,       // 末尾淡出秒数
  decalAlpha: 0.78,
} as const;

/** 贴花深度：地面暗纱（0.05）之上、角色地面光环（GROUND_AURA = 1）之下，被暗纱统一压暗所以不突兀 */
const INK_DECAL_DEPTH = 0.06;
/** 残影深度：妖兽本体（8）之上、血条（9）之下 */
const DEATH_GHOST_DEPTH = 8.4;

/** 水墨飞溅晕染贴花：3 变体（深墨 2 张、墨里透朱 1 张给统领/重击） */
function drawInkDecal(ctx: CanvasRenderingContext2D, w: number, h: number, variant: number): void {
  ctx.clearRect(0, 0, w, h);
  // 可复现伪随机
  let seed = 1337 + variant * 7919;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
  const cx = w / 2, cy = h / 2, R = w * 0.5;

  // 主墨团：12 个偏心叠加的低透明圆 + 不规则多边形，叠出自然洇散边缘
  ctx.fillStyle = variant === 2 ? 'rgba(66,24,18,0.36)' : 'rgba(32,26,20,0.36)';
  for (let i = 0; i < 14; i++) {
    const a = rnd() * Math.PI * 2;
    const d = rnd() * R * 0.38;
    const r = R * (0.2 + rnd() * 0.24);
    ctx.beginPath();
    ctx.arc(cx + Math.cos(a) * d, cy + Math.sin(a) * d, r, 0, Math.PI * 2);
    ctx.fill();
  }
  // 核心浓一点但不死板
  ctx.fillStyle = variant === 2 ? 'rgba(56,20,16,0.56)' : 'rgba(28,23,18,0.58)';
  ctx.beginPath();
  ctx.arc(cx + 2, cy - 1, R * 0.34, 0, Math.PI * 2);
  ctx.fill();

  // 外溅墨点（大小不一，离中心越远越细）
  for (let i = 0; i < 22; i++) {
    const a = rnd() * Math.PI * 2;
    const d = R * (0.42 + rnd() * 0.46);
    const r = 0.9 + rnd() * (1 - d / R) * 4.2;
    ctx.fillStyle = `rgba(30,24,18,${(0.42 + rnd() * 0.3).toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(cx + Math.cos(a) * d, cy + Math.sin(a) * d, Math.max(0.8, r), 0, Math.PI * 2);
    ctx.fill();
  }
}

interface GhostSlot {
  img: Phaser.GameObjects.Image;
  active: boolean;
  age: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  h: number;
  vh: number;
  baseScale: number;
  spin: number;
  rot0: number;
}

interface DecalSlot {
  img: Phaser.GameObjects.Image;
  age: number; // >= decalLife 视为空闲
}

export class DeathAftermathPool {
  private ghosts: GhostSlot[] = [];
  private decals: DecalSlot[] = [];
  private ghostCursor = 0;
  private decalCursor = 0;
  private destroyed = false;

  constructor(private readonly scene: Phaser.Scene) {
    const T = DEATH_AFTERMATH_TUNING;
    const decalKeys = [0, 1, 2].map((v) => bakeCanvasTexture(
      scene, `fx/ink-decal-v2-${v}`, 128, 128, (ctx, w, h) => drawInkDecal(ctx, w, h, v),
    ));
    this.decalKeys = decalKeys;

    for (let i = 0; i < T.decalPoolSize; i++) {
      const img = scene.add.image(0, 0, decalKeys[i % 3])
        .setDepth(INK_DECAL_DEPTH)
        .setAlpha(0)
        .setVisible(false);
      this.decals.push({ img, age: T.decalLife + 1 });
    }
    for (let i = 0; i < T.ghostPoolSize; i++) {
      const img = scene.add.image(0, 0, '__DEFAULT')
        .setDepth(DEATH_GHOST_DEPTH)
        .setVisible(false);
      this.ghosts.push({
        img, active: false, age: 0, x: 0, y: 0, vx: 0, vy: 0, h: 0, vh: 0,
        baseScale: 1, spin: 0, rot0: 0,
      });
    }
  }

  private readonly decalKeys: string[];

  /** 生成一次击杀余韵：贴花留地 + 残影沿受力/远离玩家方向抛起（在 e.destroy() 前调用） */
  spawnEnemyDeath(
    x: number, y: number, texKey: string, baseScale: number, flipX: boolean,
    knockbackVx: number, knockbackVy: number, isBoss: boolean,
    playerX: number, playerY: number, radius: number,
  ): void {
    if (this.destroyed) return;
    const T = DEATH_AFTERMATH_TUNING;

    // 1) 地面墨渍（boss 更大更深）
    const ds = this.decals[this.decalCursor];
    this.decalCursor = (this.decalCursor + 1) % T.decalPoolSize;
    ds.age = 0;
    const dScale = (radius * (isBoss ? 8.5 : 6.4)) / 128 * (0.85 + Math.random() * 0.3);
    ds.img.setTexture(this.decalKeys[isBoss ? 2 : (Math.random() < 0.5 ? 0 : 1)])
      .setPosition(x, y + 2)
      .setRotation(Math.random() * Math.PI * 2)
      .setScale(dScale * 1.18, dScale * 0.92)
      .setAlpha(T.decalAlpha)
      .setVisible(true);

    // 2) 击飞残影
    const gs = this.ghosts[this.ghostCursor];
    this.ghostCursor = (this.ghostCursor + 1) % T.ghostPoolSize;
    // 方向：优先用实体当前击退速度方向；否则用远离玩家的方向（迎面扑来被杀向后飞）
    let dx = knockbackVx, dy = knockbackVy;
    const kLen = Math.hypot(dx, dy);
    if (kLen > 35) { dx /= kLen; dy /= kLen; } else {
      dx = x - playerX; dy = y - playerY;
      const pLen = Math.hypot(dx, dy) || 1;
      dx /= pLen; dy /= pLen;
    }
    const spd = isBoss ? T.ghostBossLaunchSpeed : T.ghostLaunchSpeed * (0.85 + Math.random() * 0.35);
    gs.active = true;
    gs.age = 0;
    gs.x = x; gs.y = y;
    gs.vx = dx * spd;
    gs.vy = dy * spd * 0.7; // 屏幕纵向分量略收，抛物线高度表现更强
    gs.h = 0;
    gs.vh = T.ghostUpSpeed * (0.85 + Math.random() * 0.3) * (isBoss ? 0.65 : 1);
    gs.baseScale = baseScale;
    gs.rot0 = 0;
    gs.spin = (Math.random() < 0.5 ? -1 : 1) * Phaser.Math.DegToRad(T.ghostSpinDegPerSec) * (isBoss ? 0.45 : 1);
    gs.img.setTexture(texKey)
      .setFlipX(flipX)
      .setPosition(x, y)
      .setScale(baseScale)
      .setRotation(0)
      .setAlpha(0.95)
      .setVisible(true);
  }

  update(dt: number): void {
    if (this.destroyed || dt <= 0) return;
    const T = DEATH_AFTERMATH_TUNING;

    for (const gs of this.ghosts) {
      if (!gs.active) continue;
      gs.age += dt;
      const u = gs.age / T.ghostLife;
      if (u >= 1) {
        gs.active = false;
        gs.img.setVisible(false).setAlpha(0);
        continue;
      }
      gs.x += gs.vx * dt;
      gs.y += gs.vy * dt;
      // 水平阻力衰减
      const drag = Math.max(0, 1 - dt * 3.2);
      gs.vx *= drag; gs.vy *= drag;
      // 视觉高度抛物线（不低于地面 0）
      gs.vh -= T.ghostGravity * dt;
      gs.h += gs.vh * dt;
      let landedSquash = 0;
      if (gs.h < 0) { gs.h = 0; gs.vh = 0; landedSquash = Math.min(0.5, (1 - u) * 0.7); }

      // 前段飞行翻滚，后段压扁消散
      const rot = gs.rot0 + gs.spin * gs.age * (u > 0.65 ? 0.3 : 1);
      const fade = u < 0.45 ? 0.95 : 0.95 * (1 - (u - 0.45) / 0.55);
      const sx = gs.baseScale * (1 + landedSquash * 0.5);
      const sy = gs.baseScale * Math.max(0.2, 1 - landedSquash - u * 0.25);
      gs.img.setPosition(gs.x, gs.y - gs.h)
        .setRotation(rot)
        .setScale(sx, sy)
        .setAlpha(Math.max(0, fade));
    }

    for (const ds of this.decals) {
      if (ds.age > T.decalLife) continue;
      ds.age += dt;
      const remain = T.decalLife - ds.age;
      if (remain <= 0) {
        ds.age = T.decalLife + 1;
        ds.img.setVisible(false).setAlpha(0);
      } else if (remain < T.decalFadeSeconds) {
        ds.img.setAlpha(T.decalAlpha * (remain / T.decalFadeSeconds));
      }
    }
  }

  /** 诊断用：当前活跃残影与可见贴花数 */
  getDebugCounts(): { activeGhosts: number; visibleDecals: number } {
    let g = 0, d = 0;
    for (const gs of this.ghosts) if (gs.active) g++;
    for (const ds of this.decals) if (ds.img.visible) d++;
    return { activeGhosts: g, visibleDecals: d };
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    for (const gs of this.ghosts) gs.img.destroy();
    for (const ds of this.decals) ds.img.destroy();
    this.ghosts = [];
    this.decals = [];
  }
}
