/**
 * 神之手 - 天劫一轮5神使后降临的最终boss
 * 不限制玩家移动，具有全部五行能力，每3秒轮流使用
 * 血量为土行神使的2倍
 */
import Phaser from 'phaser';
import { COLORS } from '../utils/colors';
import { Element } from '../systems/ElementSystem';
import { DefenseSystem, IDefensible, ElementReductionSystem, DESOLATION_DAMAGE_MUL, DamageOptions } from '../systems/DefenseSystem';
import { damageStats, DOT_DETAIL_SLOT, DamageTargetClass } from '../systems/DamageStats';
import { MarkState, createMarkState, tickMarks } from '../systems/MarkSystem';

import { WORLD_DEPTH } from '../utils/depth';
import { ENEMY_WARNING_STYLE } from '../systems/SpellConstants';
import { bakeArt, bakeCanvasTexture } from '../utils/artCache';
import {
  HAND_STACK_TUNING, STACK_ATLAS_KEY, STACK_HALO_KEY, STACK_SLAP_RING_KEY, STACK_LAYERS, STACK_PITCH_DEG,
  STACK_CELL_W, STACK_CELL_H, createHandGesture, drawStackAtlas, drawStackHalo, drawSlapRing,
  getStackAtlasSize, getStackCells, getSigilUvRect, sampleHandPose,
  type HandGesture, type HandPoseState,
} from './GodHandStackArt';
import { envoyTrace, envoyTraceOn } from '../utils/envoyTrace';
import { ROOT_SLOW_THRESHOLD } from '../utils/statusTuning';

/** 神之手基础参数（图鉴与局内共用） */
export const GOD_HAND_STATS = {
  /** 基础生命（乘天劫时间倍率，上限 hpCap） */
  baseHp: 1800,
  hpCap: 20000,
  /** 基础攻击 */
  damage: 150,
  defense: 50,
  /** 追踪移速 */
  moveSpeed: 60,
  /** 五行减伤率 */
  elementReduction: 0.4,
  /** 不屈：单次受击最多扣除的生命值（不管原始伤害多高） */
  maxHpLossPerHit: 500,
  /** 不屈：每秒最多失去的最大生命比例（v1.1.3：15% → 10%，拖长消耗战） */
  maxHpLossPerSecond: 0.1,
  /** 存在多少秒后狂暴（v1.1.3：60 → 30，提前 30 秒进狂暴） */
  enrageSeconds: 30,
  /** 狂暴伤害倍率（+100%，即在基础攻击上翻倍） */
  enrageDamageMul: 2.0,
  /** 每秒回血比例 */
  regenRatio: 0.03,
} as const;

/**
 * 神之手：土行技能「释放巨石」时的附带冲撞。
 *
 * 参考土行神使的泰山压顶（起手锁向 → 直线冲撞），但这里是**释放石头的同一瞬间**
 * 立刻起冲、持续 1 秒、速度 600 px/s；与神使不同，这次冲撞**不造成任何伤害**，
 * 只作为走位压力与视觉压迫（冲撞速度不吃减速，和泰山压顶同一口径）。
 */
const GOD_HAND_CRUSH = {
  speed: 600,
  duration: 1,
  trailInterval: 0.07,
} as const;

/**
 * 最终决战（第三只）神之手的五行减伤（普通 40% → 决战 60%）。
 *
 * 2026-12-13：80% → 60%。80% 与「死战每层再打 9 折」叠在一起时，
 * 前 3 层就把有效承伤压到 ~7%，火/金这类高爆发流派在决战里读不出正反馈。
 */
export const FINAL_GOD_HAND_ELEMENT_REDUCTION = 0.6;

/** 手掌绘制半径：手掌本体、五指、光晕全部按它换算 */
const PALM_RADIUS = 50;
/**
 * 手掌 + 光晕的烘焙画布边长。
 * 最外沿是光晕 `radius + 25 = 75`，取 160（半宽 80）留 5px 余量。
 */
const PALM_ART_SIZE = 160;
/** 法印画布边长：外圈半径 17.5，旋转时不能裁到边，取 64 */
const SIGIL_ART_SIZE = 64;

function palmTextureKey(flashing: boolean): string {
  return `godhand/palm/${flashing ? 'flash' : 'normal'}`;
}

/**
 * 手掌 + 外层光晕。
 *
 * 原先这部分在 `draw()` 里每帧重画 12 个椭圆 + 2 个光晕，占了 Boss 单帧
 * 绘制指令的三成 —— 而它**只随受击闪白变化**，所以烘成常态 / 闪白两张纹理，
 * 受击时切贴图即可。
 */
function drawPalmArt(g: Phaser.GameObjects.Graphics, cx: number, cy: number, flashing: boolean): void {
  const r = PALM_RADIUS;
  const palmColor = flashing ? COLORS.WHITE : 0xfff8e1;  // 淡黄色
  const palmShadow = flashing ? COLORS.WHITE : COLORS.SKIN;

  // 外层神圣光晕
  g.fillStyle(COLORS.WHITE, 0.08);
  g.fillCircle(cx, cy, r + 25);
  g.fillStyle(COLORS.TEXT_GOLD, 0.12);
  g.fillCircle(cx, cy, r + 15);

  // 手掌主体（竖向椭圆，模拟手掌）
  g.fillStyle(palmColor, 0.95);
  g.fillEllipse(cx, cy + 5, r * 1.4, r * 1.6);
  // 手掌阴影
  g.fillStyle(palmShadow, 0.5);
  g.fillEllipse(cx - 5, cy + 8, r * 1.2, r * 1.4);

  // 无畏印：五指向上张开（食指/中指/无名指/小指+拇指）
  // 拇指（左侧，稍短）
  g.fillStyle(palmColor, 1);
  g.fillEllipse(cx - r * 0.7, cy - r * 0.2, r * 0.35, r * 0.7);
  // 食指（左上，伸直）
  g.fillEllipse(cx - r * 0.45, cy - r * 0.9, r * 0.28, r * 0.9);
  // 中指（中上，最高）
  g.fillEllipse(cx, cy - r * 1.0, r * 0.28, r * 1.0);
  // 无名指（右上）
  g.fillEllipse(cx + r * 0.45, cy - r * 0.9, r * 0.28, r * 0.9);
  // 小指（右侧，稍短）
  g.fillEllipse(cx + r * 0.75, cy - r * 0.5, r * 0.25, r * 0.7);

  // 手指关节高光
  g.fillStyle(COLORS.WHITE, 0.4);
  g.fillEllipse(cx - r * 0.45, cy - r * 1.1, r * 0.1, r * 0.3);
  g.fillEllipse(cx, cy - r * 1.2, r * 0.1, r * 0.3);
  g.fillEllipse(cx + r * 0.45, cy - r * 1.1, r * 0.1, r * 0.3);
}

/**
 * 掌心的旋转法印（金色符文圈 + 8 条放射线 + 中心点）。
 *
 * 烘成一张后运行时只有 `setRotation(phase * 0.3)` —— 圆本身旋转不变，
 * 8 条放射线正好等价于原先"每条线各自加相位"。
 */
function drawSigilArt(g: Phaser.GameObjects.Graphics, cx: number, cy: number): void {
  const r = PALM_RADIUS;
  g.lineStyle(2, COLORS.TEXT_GOLD, 0.9);
  g.strokeCircle(cx, cy, r * 0.35);
  g.lineStyle(1.5, 0xff8f00, 0.7);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    g.lineBetween(cx, cy, cx + Math.cos(a) * r * 0.3, cy + Math.sin(a) * r * 0.3);
  }
  g.fillStyle(COLORS.TEXT_GOLD, 1);
  g.fillCircle(cx, cy, r * 0.12);
}

/**
 * 预烘神之手的切片图集、光晕与兜底立绘纹理（BootScene 调用）。
 *
 * 懒烘的代价出现在「神之手降临」那一刻：横幅 + 震屏的同时还要建两张 160² 画布。
 * 虽然只有几毫秒，但那是整局最该稳的一帧，提前付掉更划算。
 */
export function prewarmGodHandArt(scene: Phaser.Scene): void {
  bakeArt(scene, palmTextureKey(false), PALM_ART_SIZE, (g, cx, cy) => drawPalmArt(g, cx, cy, false));
  bakeArt(scene, palmTextureKey(true), PALM_ART_SIZE, (g, cx, cy) => drawPalmArt(g, cx, cy, true));
  bakeArt(scene, 'godhand/sigil', SIGIL_ART_SIZE, drawSigilArt);
  const size = getStackAtlasSize();
  bakeCanvasTexture(scene, STACK_ATLAS_KEY, size.w, size.h, (ctx, w, h) => drawStackAtlas(ctx, w, h));
  bakeCanvasTexture(scene, STACK_HALO_KEY, 200, 200, (ctx, w, h) => drawStackHalo(ctx, w, h));
  bakeCanvasTexture(scene, STACK_SLAP_RING_KEY, 200, 200, (ctx, w, h) => drawSlapRing(ctx, w, h));
}

export class GodHand extends Phaser.Physics.Arcade.Sprite {
  get damageTargetClass(): DamageTargetClass { return 'boss'; }
  public hp: number;
  public maxHp: number;
  public damage: number;
  /**
   * 场域牵引（火焰漩涡）的残留速度：逐帧按 `vx × dt` 挪一点位置并衰减。
   *
   * 为什么不直接用 `setVelocity`：神之手每帧都会按「追玩家 / 停手」重写一次速度，
   * 写进去的牵引下一帧就被覆盖。所以牵引走独立的位移积分，只影响坐标，不参与追击逻辑。
   */
  private pullVx = 0;
  private pullVy = 0;

  /** 死战 BUFF 倍率（最终决战专用，每 DEATH_STRIFE.interval=11 秒 +0.1，默认 1） */
  public finalBattleDamageMul = 1;
  /** 计入死战 BUFF 后的实际攻击力 */
  public get attackDamage(): number {
    return this.damage * this.finalBattleDamageMul;
  }
  public element: Element = 'none';
  public name = '神之手';
  public radius = PALM_RADIUS;
  /**
   * 手掌渲染有两种模式：
   *   · WebGL（默认）：切片堆叠 Mesh，28 层四边形 + 1 个法印四边形共用一个 draw call；
   *   · Canvas 回退：原来的两张烘焙立绘（Mesh 无 Canvas 渲染器）。
   */
  private useStackMesh = false;
  private stackMesh: Phaser.GameObjects.Mesh | null = null;
  private stackVerts: Phaser.Geom.Mesh.Vertex[] = [];
  private halo: Phaser.GameObjects.Image | null = null;
  /** 法印相位（弧度）：在手掌平面内旋转，切片模式下映射为四边形顶点坐标 */
  private sigilPhase = 0;
  /** 当前出手动作（null = 常态正面朝上） */
  private gesture: HandGesture | null = null;
  private gestureTime = 0;
  private slapWaveFired = false;
  private slapWave: Phaser.GameObjects.Image | null = null;
  private poseState: HandPoseState = { yawDeg: 0, rollDeg: 0, lungeX: 0, lungeY: 0, scaleMul: 1, heightMul: 1, slap: 0 };
  private restCenter: { cx: number; cy: number } | null = null;
  private palm: Phaser.GameObjects.Image | null = null;
  private palmNormalKey = '';
  private palmFlashKey = '';
  private sigil: Phaser.GameObjects.Image | null = null;
  /** 狂暴红环：单个 Arc，只改 alpha，不重建几何 */
  private ring: Phaser.GameObjects.Arc;
  /** 巨石：形状随机 + 自转，无法烘焙；没有巨石时保持清空且不再 clear */
  private rocksGfx: Phaser.GameObjects.Graphics;
  private rocksDrawn = false;
  private hpBar: Phaser.GameObjects.Graphics;
  /** 血条上次绘制时的血量 / 上限：两者都没变就只挪位置，不重绘 */
  private drawnHp = -1;
  private drawnMaxHp = -1;
  /** 当前是否正在用闪白贴图（避免每帧重复 setTexture） */
  private flashing = false;
  private phase = 0;
  private hitFlash = 0;
  /** 当前攻击五行（轮换） */
  private currentAttackIndex = 0;
  private attackTimer = 2;
  /** 巨石列表（土行技能） */
  private rocks: { angle: number; dist: number; spin: number; shape: number[] }[] = [];
  private rockTimer = 0;
  /** 土行冲撞（释放石头同时触发；1 秒 600 速直线冲撞，不造成伤害） */
  private crushTimer = 0;
  private crushDirX = 1;
  private crushDirY = 0;
  private crushTrailTimer = 0;

  public isDead = false;
  /** 末法魔化 */
  public magicDesolation = false;
  /** 末法魔化的移速加成（+50），追击移速 = 基础 + 本项 */
  public speedBonus = 0;

  // ===== 减益状态（与弟子 / 神使同一套语义，见 Envoy.cleanseTimer）=====
  /** 减速剩余时间与倍率 */
  public slowTimer = 0;
  /**
   * 「被定身」计时（秒）：只供 `isRooted` 判定，**不影响移动**。
   *
   * 和不屈一样，这是口径分离：`applySlow` 的 `slowMul` 是**移动税**，Boss 必须被夹到
   * 0.5 才不会钉死；但「有没有吃到定身类控制」是另一个事实，夹取不该把它抹掉。
   * 定身寒针的追伤就是靠这个判定，见 SpellEffectSystem.isRooted。
   */
  public rootedTimer = 0;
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

    // 分层：手掌 / 法印 / 狂暴环 / 巨石 / 血条各自独立。
    // 同一 depth 下按创建顺序叠放，顺序必须与原先单张 Graphics 的绘制顺序一致。
    // 两张手掌纹理一起烘：闪白是最高频的反馈，不能等到第一次挨打才建纹理
    const canUseMesh = scene.sys.renderer.type === Phaser.WEBGL && !!scene.add.mesh;
    if (canUseMesh) {
      this.buildStackMesh(scene, x, y);
    } else {
      this.palmNormalKey = bakeArt(scene, palmTextureKey(false), PALM_ART_SIZE,
        (g, cx, cy) => drawPalmArt(g, cx, cy, false));
      this.palmFlashKey = bakeArt(scene, palmTextureKey(true), PALM_ART_SIZE,
        (g, cx, cy) => drawPalmArt(g, cx, cy, true));
      this.palm = scene.add.image(x, y, this.palmNormalKey).setDepth(WORLD_DEPTH.PLAYER);
      this.sigil = scene.add.image(x, y + 5, bakeArt(scene, 'godhand/sigil', SIGIL_ART_SIZE, drawSigilArt))
        .setDepth(WORLD_DEPTH.PLAYER);
    }
    // 狂暴危险圈：朱砂细线 + 极低填充（原 4px 粗红环），alpha 呼吸整体作用
    this.ring = scene.add.circle(x, y, this.radius + 20)
      .setFillStyle(ENEMY_WARNING_STYLE.color, ENEMY_WARNING_STYLE.fillAlpha)
      .setStrokeStyle(ENEMY_WARNING_STYLE.lineWidth, ENEMY_WARNING_STYLE.color, 1)
      .setDepth(WORLD_DEPTH.PLAYER)
      .setVisible(false);
    this.rocksGfx = scene.add.graphics();
    this.rocksGfx.setDepth(WORLD_DEPTH.PLAYER);
    this.hpBar = scene.add.graphics();
    this.hpBar.setDepth(WORLD_DEPTH.WORLD_TOP_2);

    envoyTrace('godhand-spawn', {
      hp: Math.round(this.hp), maxHp: Math.round(this.maxHp),
      x: Math.round(x), y: Math.round(y),
    });
  }

  /** 诊断：被外部停用（会不会像神使那样「幽灵消失」）—— 连 hp 一起记才分得清死活 */
  setActive(value: boolean): this {
    if (!value) {
      envoyTrace('godhand-setActive(false)', {
        hp: Math.round(this.hp), maxHp: Math.round(this.maxHp),
        isDead: this.isDead, active: this.active,
      });
    }
    return super.setActive(value);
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
    // 定身请求（mul ≤ 0.02）单独记一份：夹取只作用于移动，不抹掉「被定住」这件事
    if (mul <= ROOT_SLOW_THRESHOLD) this.rootedTimer = Math.max(this.rootedTimer, duration);
    this.slowMul = Math.min(this.slowMul, Math.max(0.5, mul));
    this.slowTimer = Math.max(this.slowTimer, duration);
  }

  /**
   * 场域牵引（火焰漩涡）：只记速度，位移在 `update` 里逐帧积分并衰减。
   * 与 `applySlow` 是两件事 —— 牵引改坐标，减速改追击速度。
   */
  applyKnockback(vx: number, vy: number): void {
    this.pullVx = vx;
    this.pullVy = vy;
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
    // 定身计时与减速同源，驱散时一起清 —— 否则会出现「已经驱散了却还能吃寒针追伤」
    this.rootedTimer = 0;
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
    if (this.rootedTimer > 0) this.rootedTimer -= dt;
    if (this.poisonTimer > 0) {
      this.poisonTimer -= dt;
      const prevDot = damageStats.setTagSlot('other', DOT_DETAIL_SLOT);
      try {
        // 中毒无视防御（DoT 逐帧结算，按次扣防御会被放大几十倍）；「不屈」上限照旧
        this.takeDamage(this.poisonDps * dt, true, { ignoreDefense: true, ignoreDesolation: true });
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
      envoyTrace('godhand-enrage', {
        t: Math.round(this.aliveTime * 10) / 10, hp: Math.round(this.hp), maxHp: Math.round(this.maxHp),
      });
      this.damage = Math.round(this.damage * GOD_HAND_STATS.enrageDamageMul);
    }

    // 场域牵引：与自身追击速度互不干扰，逐帧衰减（约 0.3 秒拖完一次推力）
    if (Math.abs(this.pullVx) > 1 || Math.abs(this.pullVy) > 1) {
      this.x += this.pullVx * dt;
      this.y += this.pullVy * dt;
      this.pullVx *= 0.85;
      this.pullVy *= 0.85;
    } else {
      this.pullVx = 0;
      this.pullVy = 0;
    }

    if (this.crushTimer > 0) {
      // 冲撞接管位移：方向在触发瞬间锁定、不再修正；速度不吃减速（同泰山压顶）
      this.crushTimer -= dt;
      this.crushTrailTimer -= dt;
      if (this.crushTrailTimer <= 0) {
        this.crushTrailTimer = GOD_HAND_CRUSH.trailInterval;
        this.scene.events.emit('godhand-crush-trail', this.x, this.y);
      }
      this.setVelocity(
        this.crushDirX * GOD_HAND_CRUSH.speed,
        this.crushDirY * GOD_HAND_CRUSH.speed,
      );
      if (this.crushTimer <= 0) {
        this.crushTimer = 0;
        this.setVelocity(0, 0);
        this.scene.events.emit('godhand-crush-end', this.x, this.y);
      }
    } else {
      // 缓慢移动追踪玩家
      const angle = Phaser.Math.Angle.Between(this.x, this.y, targetX, targetY);
      const dist = Phaser.Math.Distance.Between(this.x, this.y, targetX, targetY);
      if (dist > 250) {
        const sp = (GOD_HAND_STATS.moveSpeed + this.speedBonus) * this.slowMul;
        this.setVelocity(Math.cos(angle) * sp, Math.sin(angle) * sp);
      } else {
        this.setVelocity(0, 0);
      }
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
    this.sigilPhase = this.phase * 0.3;
    if (this.gesture) {
      this.gestureTime += dt;
      if (!this.slapWaveFired && this.gestureTime >= this.gesture.duration * HAND_STACK_TUNING.slapHitRatio) {
        this.slapWaveFired = true;
        this.spawnSlapWave(this.poseState);
        // 敌方拍地只做镜头重击震屏反馈（不给 hitstop，避免玩家躲避时被冻操作）
        this.scene.events.emit('godhand-slap-impact', this.x + this.poseState.lungeX, this.y + this.poseState.lungeY);
      }
      if (this.gestureTime >= this.gesture.duration) this.gesture = null;
    }
    this.draw();
  }

  /** 巨石结束后变成投射物 */
  private launchRocks(tx: number, ty: number): void {
    this.triggerAttackGesture(tx, ty, 'earth');
    for (const r of this.rocks) {
      const rx = this.x + Math.cos(r.angle) * r.dist;
      const ry = this.y + Math.sin(r.angle) * r.dist;
      const angle = Phaser.Math.Angle.Between(rx, ry, tx, ty);
      const speed = 300;
      this.scene.events.emit(
        'godhand-rock-launch', rx, ry,
        Math.cos(angle) * speed, Math.sin(angle) * speed, this.attackDamage * 2, this,
      );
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
    this.triggerAttackGesture(tx, ty, element);
    switch (element) {
      case 'metal':
        this.scene.events.emit('godhand-metal', this.x, this.y, tx, ty, this.attackDamage, this);
        break;
      case 'wood':
        this.scene.events.emit('godhand-wood', this.x, this.y, tx, ty, this.attackDamage * 0.5);
        break;
      case 'water':
        this.scene.events.emit('godhand-water', this.x, this.y, tx, ty, this.attackDamage * 0.6, this);
        break;
      case 'fire':
        this.scene.events.emit('godhand-fire', this.x, this.y, this.attackDamage * 1.5);
        break;
      case 'earth':
        this.summonRocks(6, this.attackDamage);
        // 释放土行石头的同时发起一次 1 秒 600 速直线冲撞（不造成伤害）
        this.startEarthCrush(tx, ty);
        break;
    }
  }

  /**
   * 土行冲撞：朝玩家方向锁定一条直线，持续 1 秒、600 px/s。
   * 只负责位移与表现（事件由 GameScene 播尘土），不接触碰撞、不结算任何伤害。
   */
  private startEarthCrush(tx: number, ty: number): void {
    const a = Math.atan2(ty - this.y, tx - this.x);
    this.crushDirX = Math.cos(a);
    this.crushDirY = Math.sin(a);
    this.crushTimer = GOD_HAND_CRUSH.duration;
    this.crushTrailTimer = 0;
    this.scene.events.emit('godhand-crush-start', this.x, this.y, this.crushDirX, this.crushDirY);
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

  /**
   * 构建 28 层切片 + 1 个法印的 Mesh。
   *
   * 为什么直接写 `vertex.vx / vy` 而不走 `Mesh.preUpdate`：
   * `preUpdate` 会用 `modelPosition / viewMatrix / projectionMatrix` 重算顶点并 `depthSort()`，
   * 切片需要的是「每层独立剪切矩阵 + 固定底→顶绘制顺序」。写 `vx/vy` 后，渲染器里
   * `Face.update → Vertex.update` 仍会正确应用相机矩阵与 GameObject 的 `x/y` 变换。
   */
  private buildStackMesh(scene: Phaser.Scene, x: number, y: number): void {
    const atlasSize = getStackAtlasSize();
    const atlasKey = bakeCanvasTexture(scene, STACK_ATLAS_KEY, atlasSize.w, atlasSize.h,
      (ctx, w, h) => drawStackAtlas(ctx, w, h));
    const haloKey = bakeCanvasTexture(scene, STACK_HALO_KEY, 200, 200,
      (ctx, w, h) => drawStackHalo(ctx, w, h));
    bakeCanvasTexture(scene, STACK_SLAP_RING_KEY, 200, 200, (ctx, w, h) => drawSlapRing(ctx, w, h));

    // 淡金墨线法轮：比手掌略大一圈，画在切片层之下；运行时慢速旋转（第三批 #13 去五彩）
    this.halo = scene.add.image(x, y, haloKey).setDepth(WORLD_DEPTH.PLAYER);
    this.halo.setScale(HAND_STACK_TUNING.haloDisplaySize / this.halo.width);
    const mesh = scene.add.mesh(x, y, atlasKey).setDepth(WORLD_DEPTH.PLAYER);
    mesh.hideCCW = false;
    scene.sys.updateList.remove(mesh);

    const cells = getStackCells();
    const sigUv = getSigilUvRect();
    const hw = STACK_CELL_W / 2, hh = STACK_CELL_H / 2;
    const verts: number[] = [];
    const uvs: number[] = [];
    // 单个四边形拆两个三角形：TL,TR,BL + TR,BR,BL（hideCCW=false，不挑绕序）
    const pushQuad = (halfX: number, halfY: number, u0: number, v0: number, u1: number, v1: number): void => {
      verts.push(
        -halfX, -halfY, halfX, -halfY, -halfX, halfY,
        halfX, -halfY, halfX, halfY, -halfX, halfY,
      );
      uvs.push(u0, v0, u1, v0, u0, v1, u1, v0, u1, v1, u0, v1);
    };
    for (let k = 0; k < STACK_LAYERS; k++) {
      const c = cells[k];
      pushQuad(hw, hh, c.u0, c.v0, c.u1, c.v1);
    }
    // 法印四边形的初始顶点尺寸无所谓（每帧 syncStackArt 都会按 sigilRadius 覆写 vx/vy）
    pushQuad(hw, hh, sigUv.u0, sigUv.v0, sigUv.u1, sigUv.v1);
    mesh.addVertices(verts, uvs, undefined, false);

    this.stackVerts = mesh.vertices.slice() as Phaser.Geom.Mesh.Vertex[];
    this.stackMesh = mesh;
    this.useStackMesh = true;
    this.restCenter = this.computeRestQuadCenter();

    // 开局先摆一次顶点，避免第一帧显示未定位的三角形
    this.syncStackArt();
  }

  /** 常态（yaw=0、roll=0、缩放 1）下所有切片四边形的包围盒中心（未减中心偏移的投影坐标） */
  private computeRestQuadCenter(): { cx: number; cy: number } {
    const phi = (STACK_PITCH_DEG * Math.PI) / 180;
    const sinP = Math.sin(phi), cosP = Math.cos(phi);
    const cells = getStackCells();
    const hw = STACK_CELL_W / 2, hh = STACK_CELL_H / 2;
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (let k = 0; k < STACK_LAYERS; k++) {
      const z = cells[k].z;
      for (const [ox, oy] of [[-hw, -hh], [hw, -hh], [-hw, hh], [hw, hh]]) {
        const px = ox, py = oy;
        const ux = px;
        const uy = py * sinP - (z - 38) * cosP;
        if (ux < minX) minX = ux;
        if (ux > maxX) maxX = ux;
        if (uy < minY) minY = uy;
        if (uy > maxY) maxY = uy;
      }
    }
    return { cx: (minX + maxX) * 0.5, cy: (minY + maxY) * 0.5 };
  }

  /** 每次攻击触发随机倾斜 / 旋转（只在视觉层，不改攻击时序与碰撞） */
  private triggerAttackGesture(targetX: number, targetY: number, element: Element | string): void {
    if (!this.useStackMesh) return;
    this.gesture = createHandGesture(Math.random, targetX - this.x, targetY - this.y, this.enraged, element);
    this.gestureTime = 0;
    this.slapWaveFired = false;
  }

  /** 拍击落掌：放一圈向外扩散的暖金冲击环（一次性补间，不走每帧重绘） */
  private spawnSlapWave(pose: HandPoseState): void {
    if (!this.useStackMesh) return;
    this.slapWave?.destroy();
    const key = bakeCanvasTexture(this.scene, STACK_SLAP_RING_KEY, 200, 200, (ctx, w, h) => drawSlapRing(ctx, w, h));
    const wx = this.x + pose.lungeX * 0.55;
    const wy = this.y + pose.lungeY * 0.55;
    const wave = this.scene.add.image(wx, wy, key)
      .setDepth(WORLD_DEPTH.FX_LOW)
      .setAlpha(0.95);
    const baseS = HAND_STACK_TUNING.slapWaveSize / wave.width;
    wave.setScale(baseS * 0.4);
    this.slapWave = wave;
    this.scene.tweens.add({
      targets: wave,
      scale: baseS * 1.9,
      alpha: 0,
      duration: 450,
      ease: 'Cubic.easeOut',
      onComplete: () => {
        if (this.slapWave === wave) this.slapWave = null;
        wave.destroy();
      },
    });
  }

  /** 诊断 / 探针读取：当前手掌姿态与渲染模式 */
  public getStackPoseDebug(): { mode: 'mesh' | 'flat'; yawDeg: number; rollDeg: number; layers: number; activeGesture: boolean; meshVertices: number } {
    return {
      mode: this.useStackMesh ? 'mesh' : 'flat',
      yawDeg: this.poseState.yawDeg,
      rollDeg: this.poseState.rollDeg,
      layers: STACK_LAYERS,
      activeGesture: this.gesture !== null && this.gestureTime < this.gesture.duration,
      meshVertices: this.stackVerts.length,
    };
  }

  /** 切片模式逐帧同步：只算顶点坐标与 alpha，不重绘 Canvas、不重建纹理 */
  private syncStackArt(): void {
    const mesh = this.stackMesh;
    if (!mesh || this.stackVerts.length < (STACK_LAYERS + 1) * 6) return;
    const T = HAND_STACK_TUNING;
    const pose = sampleHandPose(this.gesture, this.gestureTime, this.poseState);
    const phi = (STACK_PITCH_DEG * Math.PI) / 180;
    const sinP = Math.sin(phi), cosP = Math.cos(phi);
    const alpha = (pose.yawDeg * Math.PI) / 180;
    const cosA = Math.cos(alpha), sinA = Math.sin(alpha);
    const roll = (pose.rollDeg * Math.PI) / 180;
    const cosR = Math.cos(roll), sinR = Math.sin(roll);
    const scale = T.baseScale * pose.scaleMul;
    const zAnchor = 38;
    const rc = this.restCenter ?? { cx: 0, cy: 0 };
    const cells = getStackCells();
    const hw = STACK_CELL_W / 2, hh = STACK_CELL_H / 2;
    const lxArr = [-hw, hw, -hw, hw, hw, -hw];
    const lyArr = [-hh, -hh, hh, -hh, hh, hh];
    const s = scale;
    const hMul = pose.heightMul;

    for (let k = 0; k < STACK_LAYERS; k++) {
      const zOff = (cells[k].z - zAnchor) * cosP * hMul;
      const base = k * 6;
      for (let j = 0; j < 6; j++) {
        const px = lxArr[j], py = lyArr[j];
        const ux = px * cosA - py * sinA - rc.cx;
        const uy = (px * sinA + py * cosA) * sinP - zOff - rc.cy;
        const sx = ux * s, sy = uy * s;
        const v = this.stackVerts[base + j];
        v.vx = sx * cosR - sy * sinR + pose.lungeX;
        v.vy = sx * sinR + sy * cosR + pose.lungeY;
      }
    }

    // 法印：在手掌平面（X 宽 × Z 指高）内旋转相位，再投到屏幕上
    const psi = this.sigilPhase;
    const cosPsi = Math.cos(psi), sinPsi = Math.sin(psi);
    const rSig = T.sigilRadius;
    const sigLocal = [-rSig, -rSig, rSig, -rSig, -rSig, rSig, rSig, -rSig, rSig, rSig, -rSig, rSig];
    const facing = Math.cos(alpha);
    const sigAlpha = facing > 0.12 ? Math.min(0.95, (facing - 0.12) * 1.5) : 0;
    const sigBase = STACK_LAYERS * 6;
    for (let j = 0; j < 6; j++) {
      const su = sigLocal[j * 2], sv = sigLocal[j * 2 + 1];
      const ru = su * cosPsi - sv * sinPsi;
      const rv = su * sinPsi + sv * cosPsi;
      const px = T.sigilX + ru;
      const py = T.sigilSurfaceY;
      const pz = T.sigilZ - rv;
      const ux = px * cosA - py * sinA - rc.cx;
      const uy = (px * sinA + py * cosA) * sinP - (pz - zAnchor) * cosP * hMul - rc.cy;
      const sx = ux * s, sy = uy * s;
      const v = this.stackVerts[sigBase + j];
      v.vx = sx * cosR - sy * sinR + pose.lungeX;
      v.vy = sx * sinR + sy * cosR + pose.lungeY;
      v.alpha = sigAlpha;
    }

    // 呼吸浮动：出手时额外跟着前探方向沉一下；坐标对齐屏幕物理像素，减少层间抖动
    const bob = Math.sin(this.phase * (Math.PI * 2 / (T.bobSeconds * 1.5))) * T.bobAmp;
    const zoom = Math.max(1, this.scene.cameras.main?.zoom || 1);
    const snap = (val: number): number => Math.round(val * zoom) / zoom;
    // 拍击时手掌再往前压出一点余势（包含在 lungeX/Y 里），光晕跟随比例略小显得更有纵深
    const ax = snap(this.x);
    const ay = snap(this.y + T.centerOffsetY + bob);
    mesh.setPosition(ax, ay);

    const flashNow = this.hitFlash > 0;
    (mesh as unknown as { tintFill: number }).tintFill = flashNow ? 1 : 0;

    if (this.halo) {
      this.halo.setPosition(ax + pose.lungeX * 0.8, ay + pose.lungeY * 0.8 + 7);
      // 淡金法轮慢速旋转；拍击命中瞬间法轮放大（slap 包络从 1 快速衰减）
      this.halo.setRotation(this.phase * HAND_STACK_TUNING.haloSpinSpeed);
      // setScale 会覆盖 setDisplaySize，故始终以纹理像素宽为分母显式换算目标像素直径
      const pxSize = HAND_STACK_TUNING.haloDisplaySize
        * HAND_STACK_TUNING.haloBaseScale
        * (1 + Math.sin(this.phase * 2) * 0.05 + (pose.scaleMul - 1) * 2.2 + pose.slap * HAND_STACK_TUNING.haloSlapScaleBoost);
      this.halo.setScale(pxSize / this.halo.width);
      this.halo.setAlpha(flashNow ? 0.6 : 0.85);
    }
  }

  /**
   * 每帧只做「同步」：位置 / 旋转 / 贴图切换，不做任何重绘。
   * 手掌本体与光晕、法印、狂暴红环原先都是每帧 clear 后重画的固定内容，
   * 其中真正在变的只有「闪白与否 / 法印角度 / 红环透明度」。
   */
  private syncArt(): void {
    if (this.useStackMesh) {
      this.syncStackArt();
      this.ring.setPosition(this.x, this.y);
      this.ring.setVisible(this.enraged);
      if (this.enraged) this.ring.setAlpha(0.6 + Math.sin(this.phase * 3) * 0.2);
      return;
    }
    const flashing = this.hitFlash > 0;
    if (flashing !== this.flashing) {
      this.flashing = flashing;
      this.palm?.setTexture(flashing ? this.palmFlashKey : this.palmNormalKey);
    }
    this.palm?.setPosition(this.x, this.y);

    this.sigil?.setPosition(this.x, this.y + 5);
    this.sigil?.setRotation(this.phase * 0.3);

    this.ring.setPosition(this.x, this.y);
    this.ring.setVisible(this.enraged);
    if (this.enraged) this.ring.setAlpha(0.6 + Math.sin(this.phase * 3) * 0.2);
  }

  private draw(): void {
    this.syncArt();
    this.drawRocks();
    this.drawHpBar();
  }

  /**
   * 巨石：七边形岩块（投影 + 暗面 + 亮面 + 裂纹），每块自转 + 环绕。
   * 形状随机、自转相位独立，烘焙不划算；但只在「有巨石」时才重绘，
   * 其余时间保持最后一帧清空后的空 Graphics（Phaser 不会渲染空命令列表）。
   */
  private drawRocks(): void {
    if (this.rocks.length === 0) {
      if (this.rocksDrawn) {
        this.rocksGfx.clear();
        this.rocksDrawn = false;
      }
      return;
    }
    this.rocksDrawn = true;
    this.rocksGfx.clear();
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
      this.rocksGfx.fillStyle(COLORS.BLACK, 0.3);
      this.rocksGfx.fillPoints(pts.map(p => new Phaser.Geom.Point(p.x + 2, p.y + 3)), true);
      // 主体（深赭石，与地面拉开）
      this.rocksGfx.fillStyle(0x6d4c41, 1);
      this.rocksGfx.fillPoints(pts, true);
      // 背光面（左下暗一档）
      const dark = pts.map(p => new Phaser.Geom.Point(rx + (p.x - rx) * 0.66 - 3, ry + (p.y - ry) * 0.66 + 3));
      this.rocksGfx.fillStyle(0x2e1b16, 0.6);
      this.rocksGfx.fillPoints(dark, true);
      // 受光面（右上提亮）
      const lit = pts.map(p => new Phaser.Geom.Point(rx + (p.x - rx) * 0.46 + 4, ry + (p.y - ry) * 0.46 - 4));
      this.rocksGfx.fillStyle(0xc4a493, 0.55);
      this.rocksGfx.fillPoints(lit, true);
      // 裂纹
      this.rocksGfx.lineStyle(1.4, 0x2e1b16, 0.85);
      this.rocksGfx.beginPath();
      this.rocksGfx.moveTo(rx - 6, ry - 8);
      this.rocksGfx.lineTo(rx - 1, ry - 1);
      this.rocksGfx.lineTo(rx - 5, ry + 5);
      this.rocksGfx.strokePath();
      // 外轮廓
      this.rocksGfx.lineStyle(1.6, 0x2e1b16, 0.7);
      this.rocksGfx.strokePoints(pts, true, true);
    }

  }

  /**
   * 血条：黑底红条 + 金色端帽（去掉原先 5 条 1px 手画"五彩边框"）。
   *
   * 位置每帧同步，**内容只在血量或上限变化时重绘** —— 原先每帧 11 次
   * fill/stroke，而血量 99% 的帧是没变的。上限一起比较是因为天劫倍率会改它，
   * 只看 hp 会让比例画错。
   */
  private drawHpBar(): void {
    this.hpBar.setPosition(this.x, this.y - this.radius - 30);
    if (this.hp === this.drawnHp && this.maxHp === this.drawnMaxHp) return;
    this.drawnHp = this.hp;
    this.drawnMaxHp = this.maxHp;

    this.hpBar.clear();
    const bw = 120;
    const bh = 6;
    // 局部坐标：以血条中心为原点，位置由 setPosition 负责
    const bx = -bw / 2;
    const by = -bh / 2;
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
    // 诊断日志（默认关闭）：原始伤害必须在减伤链之前取，否则看不出「是不是一发就秒」
    const trace = envoyTraceOn();
    const rawAmount = amount;
    const hpBefore = this.hp;
    // 本击的五行（`lastAttackElement` 会在结算末尾清成 none，日志要取清之前的值）
    const hitEl = this.lastAttackElement;
    // 末法魔化减伤；护盾反弹连这一层一起无视。
    // **只有** ignoreAllReduction 能跳过它 —— 千机飞刃进化的 ignoreDefense /
    // ignoreElementReduction 刻意不含这一层：末法魔化是阶段规则，不是防御数值。
    if (this.magicDesolation && !opts?.ignoreDesolation && !opts?.ignoreAllReduction) amount *= DESOLATION_DAMAGE_MUL;
    // 五行减伤（进化飞刃直接跳过；护盾反弹连这一层一起无视）
    if (this.lastAttackElement !== 'none'
      && !opts?.ignoreAllReduction && !opts?.ignoreElementReduction) {
      amount = ElementReductionSystem.applyReduction(amount, this.elementReduction);
    }
    // 不屈·单次上限：不管这一击原始伤害多高，本次结算最多按 300 点计算
    // —— 这条**不**受 ignoreAllReduction 影响：它是防一击秒杀的设计底线，
    // 不是「减伤百分比」，护盾反弹若绕过它就变成了处决。
    const beforeSingleCap = amount;
    amount = Math.min(amount, GOD_HAND_STATS.maxHpLossPerHit);
    // 不屈·每秒上限：每秒最多失去固定比例的最大生命
    const maxDamagePerSecond = this.maxHp * GOD_HAND_STATS.maxHpLossPerSecond;
    if (this.damageThisSecond + amount > maxDamagePerSecond) {
      amount = Math.max(0, maxDamagePerSecond - this.damageThisSecond);
    }
    if (amount <= 0) {
      this.lastHitDamage = 0;   // 不屈上限吃满，本秒不再掉血
      // 不屈吃满会**每帧**命中（中毒 DoT 就是这么打的），日志按 500ms 节流，
      // 否则 300 条的环形缓冲会被同一秒的 DoT 刷满，真正的致死一击反而被挤掉。
      if (trace && this.traceSlotFree()) {
        envoyTrace('godhand-hit-blocked', {
          raw: Math.round(rawAmount), afterCap: Math.round(beforeSingleCap),
          hp: Math.round(this.hp), usedThisSecond: Math.round(this.damageThisSecond),
          capPerSecond: Math.round(maxDamagePerSecond),
        });
      }
      return false;
    }
    this.damageThisSecond += amount;
    // 防御减免（进化飞刃直接跳过；护盾反弹连这一层一起无视）
    if (!opts?.ignoreAllReduction && !opts?.ignoreDefense) {
      amount = DefenseSystem.applyDefense(this.defense, amount);
    }
    // 伤害统计：不屈 / 五行减伤 / 防御都已结算完，记录实际扣血
    damageStats.recordRaw(amount, this.hp, this.damageTargetClass);
    if (trace && (!skipFlash || this.traceSlotFree())) {
      const src = damageStats.traceSource;
      envoyTrace('godhand-hit', {
        src: `${src.tag}:${src.key}`,
        raw: Math.round(rawAmount),
        net: Math.round(amount),
        cappedBySingle: Math.round(beforeSingleCap) !== Math.round(rawAmount),
        hpBefore: Math.round(hpBefore),
        hpAfter: Math.round(this.hp - amount),
        dot: skipFlash,
      });
    }
    this.hp -= amount;
    this.lastHitDamage = amount;
    this.lastAttackElement = 'none';
    if (!skipFlash) this.hitFlash = 0.08;
    if (this.hp <= 0) {
      this.hp = 0;
      this.isDead = true;
      envoyTrace('godhand-kill', {
        net: Math.round(amount), hpBefore: Math.round(hpBefore), el: hitEl,
      });
      return true;
    }
    return false;
  }

  /** 诊断节流：同一秒内只在第一次 / 每 500ms 记一条 DoT 类日志 */
  private lastTraceMs = 0;
  private traceSlotFree(): boolean {
    const now = typeof performance !== 'undefined' ? performance.now() : 0;
    if (now - this.lastTraceMs < 500) return false;
    this.lastTraceMs = now;
    return true;
  }

  destroy(fromScene?: boolean): void {
    envoyTrace('godhand-destroy', {
      hp: Math.round(this.hp), maxHp: Math.round(this.maxHp), isDead: this.isDead,
    });
    this.palm?.destroy();
    this.sigil?.destroy();
    this.halo?.destroy();
    this.slapWave?.destroy();
    this.slapWave = null;
    this.stackMesh?.destroy();
    this.stackVerts = [];
    this.ring.destroy();
    this.rocksGfx.destroy();
    this.hpBar.destroy();
    super.destroy(fromScene);
  }
}
