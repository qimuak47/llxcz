/**
 * 死亡余韵：池化「击飞残影」+ 地面「宣纸洇墨贴花」
 *
 * 性能与生命周期约束：
 * - 完全预分配环形池（残影 80 / 贴花 160 组），运行期不 new Image、不烘焙新纹理、不建 tween；
 * - 贴花用 3 张静态烘焙层（水晕 / 淡墨 / 浓墨）在 update(dt) 里手动改 scale 与 alpha 模拟宣纸化开，
 *   全程严格 5.0s：落墨显色 → 三层差速外扩洇散 → 变淡归零消失；
 * - 贴花环覆盖最老槽位，随场景 shutdown 一次性销毁。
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
  decalLife: 5,              // 洇墨总时长（秒）：落墨 → 化开 → 淡去，共 5 秒整
  coreAlphaPeak: 0.95,       // 浓墨层峰值 alpha
  washAlphaPeak: 0.72,       // 淡墨层峰值 alpha
  haloAlphaPeak: 0.62,       // 水晕层峰值 alpha
} as const;

/** 贴花深度：地面暗纱（0.05）之上、角色地面光环（GROUND_AURA = 1）之下 */
const INK_DECAL_DEPTH = 0.06;
/** 残影深度：妖兽本体（8）之上、血条（9）之下 */
const DEATH_GHOST_DEPTH = 8.4;

const TAU = Math.PI * 2;
const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const smoothstep = (a: number, b: number, x: number): number => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const easeOutCubic = (t: number): number => 1 - Math.pow(1 - clamp01(t), 3);

export interface InkBleedSample {
  haloScale: number; haloAlpha: number;
  washScale: number; washAlpha: number;
  coreScale: number; coreAlpha: number;
}

/** 洇墨 5 秒时间曲线（引擎 update 与静态预览共用同一份，保证所见即所得） */
export function sampleInkBleed(ageSeconds: number): InkBleedSample {
  const T = DEATH_AFTERMATH_TUNING;
  const t = Math.max(0, Math.min(T.decalLife, ageSeconds));
  return {
    // 水晕：扩散最快、铺得最大，先在 4.0s 前退掉，只留下化开的墨
    haloScale: lerp(0.50, 1.52, easeOutCubic(t / 2.6)) + 0.10 * easeOutCubic(t / 5),
    haloAlpha: T.haloAlphaPeak * smoothstep(0, 0.12, t) * (1 - smoothstep(0.30, 4.0, t)),
    // 淡墨：持续向外化开，直到第 5.0s 精确归零
    washScale: lerp(0.62, 1.32, easeOutCubic(t / 4.6)),
    washAlpha: T.washAlphaPeak * smoothstep(0, 0.10, t) * (1 - smoothstep(0.25, T.decalLife, t)),
    // 浓墨核心：落墨 0.07s 内快速显色，随后缓慢外扩并稀释，4.0s 化进淡墨里
    coreScale: lerp(0.68, 1.06, easeOutCubic(t / 3.6)),
    coreAlpha: T.coreAlphaPeak * smoothstep(0, 0.07, t) * (1 - smoothstep(0.40, 4.0, t)),
  };
}

/** 每个变体共享一组低频谐波，使同变体的水晕 / 淡墨 / 浓墨轮廓同心嵌套 */
function lobeProfile(variant: number): (theta: number) => number {
  const phases = [0.7, 2.1, 4.3, 1.4, 3.3, 5.1].map((p) => p + variant * 1.93);
  return (theta: number): number =>
    1
    + 0.085 * Math.cos(2 * theta + phases[0])
    + 0.070 * Math.cos(3 * theta + phases[1])
    + 0.042 * Math.cos(5 * theta + phases[2])
    + 0.028 * Math.cos(7 * theta + phases[3])
    + 0.020 * Math.cos(12 * theta + phases[4]) // 细密毛细触须，让洇散边缘像水顺着纸纤维爬
    + 0.014 * Math.cos(17 * theta + phases[5]);
}

function traceBlob(ctx: CanvasRenderingContext2D, cx: number, cy: number, R: number, lobe: (t: number) => number): void {
  const N = 120;
  ctx.beginPath();
  for (let i = 0; i <= N; i++) {
    const th = (i / N) * TAU;
    const r = R * lobe(th);
    const x = cx + Math.cos(th) * r;
    const y = cy + Math.sin(th) * r;
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

/**
 * 宣纸洇墨贴图（纯 Canvas2D，无 Phaser 依赖）：
 * layer 0 = 水晕（带宣纸毛细水渍边，外圈略深一线再羽化到 0）；
 * layer 1 = 淡墨（化开的中层墨衣）；layer 2 = 浓墨（松烟墨蓝黑核心，轮廓带毛细洇散触须、无离散脏点）。
 * 所有墨团最外半径均 ≤ 60px（画布半宽 64px），绝不碰贴图边缘。
 */
export function drawInkBleedLayer(
  ctx: CanvasRenderingContext2D, w: number, h: number, layer: 0 | 1 | 2, variant: number,
): void {
  ctx.clearRect(0, 0, w, h);
  const lobe = lobeProfile(variant);
  const cx = w * 0.5, cy = h * 0.5;
  let seed = 7331 + variant * 104729;
  const rnd = (): number => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };

  if (layer === 0) {
    const R = 49;
    traceBlob(ctx, cx, cy, R, lobe);
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, R * 1.24);
    g.addColorStop(0, 'rgba(56,66,80,0.42)');
    g.addColorStop(0.52, 'rgba(56,66,80,0.50)');
    g.addColorStop(0.74, 'rgba(46,56,70,0.72)'); // 宣纸水渍外沿毛细浓边
    g.addColorStop(0.86, 'rgba(46,56,70,0.48)');
    g.addColorStop(1, 'rgba(46,56,70,0)');
    ctx.fillStyle = g;
    ctx.fill();
    return;
  }

  if (layer === 1) {
    const R = 39;
    traceBlob(ctx, cx, cy, R, lobe);
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, R * 1.27);
    g.addColorStop(0, 'rgba(22,30,40,0.80)');
    g.addColorStop(0.45, 'rgba(24,32,44,0.60)');
    g.addColorStop(0.78, 'rgba(28,38,50,0.26)');
    g.addColorStop(1, 'rgba(30,40,52,0)');
    ctx.fillStyle = g;
    ctx.fill();
    return;
  }

  // 浓墨核心：松烟墨蓝黑（去褐去土黄），中心实、边缘宽羽化融进淡墨层，无离散小点
  const R = 28;
  traceBlob(ctx, cx, cy, R, lobe);
  const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, R * 1.46);
  g.addColorStop(0, 'rgba(11,16,22,1)');
  g.addColorStop(0.42, 'rgba(14,20,28,0.94)');
  g.addColorStop(0.7, 'rgba(20,28,38,0.52)');
  g.addColorStop(1, 'rgba(26,34,44,0)');
  ctx.fillStyle = g;
  ctx.fill();
}

interface DecalSlot {
  container: Phaser.GameObjects.Container;
  halo: Phaser.GameObjects.Image;
  wash: Phaser.GameObjects.Image;
  core: Phaser.GameObjects.Image;
  age: number; // > decalLife 视为空闲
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


export class DeathAftermathPool {
  private ghosts: GhostSlot[] = [];
  private decals: DecalSlot[] = [];
  private ghostCursor = 0;
  private decalCursor = 0;
  private destroyed = false;
  private readonly decalKeys: string[][]; // [layer][variant]，bakeCanvasTexture 返回的真实带前缀 key

  constructor(private readonly scene: Phaser.Scene) {
    const T = DEATH_AFTERMATH_TUNING;
    // 3 层 × 4 变体静态烘焙一次（纹理全局缓存，跨局复用）
    this.decalKeys = ([0, 1, 2] as const).map((layer) =>
      [0, 1, 2, 3].map((variant) => bakeCanvasTexture(
        scene, `fx/ink-bleed-v4-${layer}-${variant}`, 128, 128,
        (ctx, w, h) => drawInkBleedLayer(ctx, w, h, layer, variant),
      )),
    );

    for (let i = 0; i < T.decalPoolSize; i++) {
      const container = scene.add.container(0, 0)
        .setDepth(INK_DECAL_DEPTH)
        .setVisible(false);
      // 子对象各自设 MULTIPLY：正片叠底让宣纸纤维透进墨里，多层叠压也不发灰
      const mk = (key: string): Phaser.GameObjects.Image =>
        scene.add.image(0, 0, key)
          .setBlendMode(Phaser.BlendModes.MULTIPLY)
          .setAlpha(0);
      const halo = mk(this.decalKeys[0][i % 4]);
      const wash = mk(this.decalKeys[1][i % 4]);
      const core = mk(this.decalKeys[2][i % 4]);
      container.add([halo, wash, core]);
      this.decals.push({ container, halo, wash, core, age: T.decalLife + 1 });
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

  /** 生成一次击杀余韵：地面洇墨（5 秒）+ 残影沿受力/远离玩家方向抛起（在 e.destroy() 前调用） */
  spawnEnemyDeath(
    x: number, y: number, texKey: string, baseScale: number, flipX: boolean,
    knockbackVx: number, knockbackVy: number, isBoss: boolean,
    playerX: number, playerY: number, radius: number,
  ): void {
    if (this.destroyed) return;
    const T = DEATH_AFTERMATH_TUNING;

    // 1) 地面洇墨（同一变体三层嵌套，浓墨核心直径 ~55px、最大水晕外扩约 130px，boss 更大）
    const ds = this.decals[this.decalCursor];
    this.decalCursor = (this.decalCursor + 1) % T.decalPoolSize;
    const variant = Math.floor(Math.random() * 4) % 4;
    ds.age = 0;
    ds.halo.setTexture(this.decalKeys[0][variant]);
    ds.wash.setTexture(this.decalKeys[1][variant]);
    ds.core.setTexture(this.decalKeys[2][variant]);
    const unitScale = (radius / 20) * (isBoss ? 1.55 : 1.0) * (0.88 + Math.random() * 0.24);
    ds.container
      .setPosition(x, y + 2)
      .setRotation((Math.random() - 0.5) * 0.9) // 落墨后方向固定，洇散只改缩放不改旋转
      .setScale(unitScale, unitScale * 0.88)   // 纵向压扁贴合地面透视
      .setVisible(true);
    this.applyDecalVisual(ds, 0);

    // 2) 击飞残影（保持原逻辑不变）
    const gs = this.ghosts[this.ghostCursor];
    this.ghostCursor = (this.ghostCursor + 1) % T.ghostPoolSize;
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
    gs.vy = dy * spd * 0.7;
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

  private applyDecalVisual(ds: DecalSlot, age: number): void {
    const s = sampleInkBleed(age);
    ds.halo.setScale(s.haloScale).setAlpha(s.haloAlpha);
    ds.wash.setScale(s.washScale).setAlpha(s.washAlpha);
    ds.core.setScale(s.coreScale).setAlpha(s.coreAlpha);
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
      const drag = Math.max(0, 1 - dt * 3.2);
      gs.vx *= drag; gs.vy *= drag;
      gs.vh -= T.ghostGravity * dt;
      gs.h += gs.vh * dt;
      let landedSquash = 0;
      if (gs.h < 0) { gs.h = 0; gs.vh = 0; landedSquash = Math.min(0.5, (1 - u) * 0.7); }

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
      if (ds.age >= T.decalLife) {
        ds.age = T.decalLife + 1;
        ds.container.setVisible(false);
        ds.halo.setAlpha(0); ds.wash.setAlpha(0); ds.core.setAlpha(0);
      } else {
        this.applyDecalVisual(ds, ds.age);
      }
    }
  }

  /** 诊断用：当前活跃残影与可见贴花数 */
  getDebugCounts(): { activeGhosts: number; visibleDecals: number } {
    let g = 0, d = 0;
    for (const gs of this.ghosts) if (gs.active) g++;
    for (const ds of this.decals) if (ds.container.visible) d++;
    return { activeGhosts: g, visibleDecals: d };
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    for (const gs of this.ghosts) gs.img.destroy();
    for (const ds of this.decals) ds.container.destroy(true);
    this.ghosts = [];
    this.decals = [];
  }
}
