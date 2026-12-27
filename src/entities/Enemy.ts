/**
 * 妖兽 - 修仙界弱小敌人
 * 多种类型：妖兔/石蟒/灵狼/妖蝠/统领
 * 简单 AI：朝玩家移动接触造成伤害
 * 每种妖兽有五行属性，相克影响伤害
 *
 * 渲染说明：
 * 原先每帧 gfx.clear() 后用世界坐标重绘 20~50 个图元，Phaser 会在渲染时
 * 反复三角化这段指令列表，单位一多即成为瓶颈（实测 100 只时占满一帧渲染耗时的 85%）。
 * 现改为：矢量绘制在首次使用时烘焙成纹理（utils/artCache），
 * 每帧只更新 Image 的位置 / 动画帧号 / 闪白 tint；
 * 五行属性点因 element 由 kind 唯一决定，一并烘焙进纹理；
 * 减速、中毒标记同样烘成纹理（entities/StatusIcon）：早先每只妖兽一个 Graphics，
 * 每帧都要被渲染器重新三角化，400 只带标记时单帧渲染从 3.0 ms 涨到 16.4 ms。
 */
import Phaser from 'phaser';
import { COLORS } from '../utils/colors';
import { HIT_FLASH_TIME, HIT_FLASH_COOLDOWN, HIT_FLASH_ALPHA } from '../utils/hitFlash';
import { Element, ELEMENT_COLORS } from '../systems/ElementSystem';
import { DefenseSystem, IDefensible, DamageOptions, DESOLATION_DAMAGE_MUL } from '../systems/DefenseSystem';
import { damageStats, DOT_DETAIL_SLOT, DamageTargetClass } from '../systems/DamageStats';
import { MarkState, createMarkState, tickMarks } from '../systems/MarkSystem';
import { addInkOutline, bakeCanvasTexture } from '../utils/artCache';
import { ENEMY_BAKE_SS, drawEnemyArt, enemyArtSize } from './EnemyArt';
import { LIVELY_TUNING, sampleEnemyGait, gaitAngularSpeed, dampedHitImpulse, type GaitPose } from './LivelyMotion';
import { STATUS_ICON_ANCHOR, STATUS_ICON_KEYS } from './StatusIcon';

import { WORLD_DEPTH } from '../utils/depth';
export type EnemyKind = 'rabbit' | 'snake' | 'wolf' | 'bat' | 'crab' | 'owl' | 'toad' | 'boss';

const TAU = Math.PI * 2;
const BASE_ART_SCALE = 1 / ENEMY_BAKE_SS;

/**
 * 雷羽枭：偏好距离 / 射程 / 开火间隔。
 *
 * 距离定在 150 而不是更远：竖屏可视半宽只有 210（420 宽的画布），
 * 站在 260 处它整个人在屏幕外，冷羽一出生就被"出界清理"删掉，
 * 玩家只会看到"屏幕外莫名其妙飞来的伤害"。150 让它始终在视野内、看得见在拉弓。
 */
const OWL_PREFERRED_DIST = 150;
const OWL_SHOT_RANGE = 380;
const OWL_SHOT_INTERVAL = 3.4;
/** 泥沼蟾：蛙跳节奏（间隔 / 冲刺窗 / 窗口内提速倍数） */
const TOAD_HOP_INTERVAL = 2.6;
const TOAD_HOP_WINDOW = 0.26;
const TOAD_HOP_MUL = 2.6;

interface EnemyDef {
  hp: number;
  speed: number;
  damage: number;     // 接触伤害（每次命中）
  radius: number;
  color: number;
  score: number;
  element: Element;   // 五行属性
}

/** 各类妖兽的基础防御（小怪 3 / 统领 8），图鉴与局内共用 */
export const ENEMY_DEFENSE: Record<EnemyKind, number> = {
  rabbit: 3, snake: 3, wolf: 3, bat: 3,
  // 玄水蟹是唯一的「甲壳型」小怪：防御 9，配慢速高血，逼玩家换输出手法
  crab: 9,
  owl: 3,
  toad: 5,
  boss: 8,
};

export const ENEMY_DEFS: Record<EnemyKind, EnemyDef> = {
  // 血量沿革：初始值 → v0.7.0 翻倍 → v0.7.3 下调 35% → v0.9.1 再统一 ×0.7（取整，boss 不变）。
  // 统领（boss）不在此列：它不是「小怪」，血量单独定。
  rabbit: { hp: 29,  speed: 120, damage: 18, radius: 11, color: COLORS.ENEMY_RABBIT, score: 1, element: 'wood' },
  snake:  { hp: 76,  speed: 65,  damage: 27, radius: 13, color: COLORS.ENEMY_SNAKE,  score: 2, element: 'earth' },
  wolf:   { hp: 51,  speed: 140, damage: 24, radius: 12, color: COLORS.ENEMY_WOLF,   score: 2, element: 'metal' },
  bat:    { hp: 22,  speed: 155, damage: 15, radius: 9,  color: COLORS.ENEMY_BAT,    score: 1, element: 'fire' },
  // 玄水蟹：慢、厚、接触伤害高，甲壳型肉盾（水行妖兽的「墙」）。基础 200 血 + 防 9
  // 2026-12-01：200 → 180（−20），和泥沼蟾一起压一档，水行小怪别太拖时间。
  crab:   { hp: 180, speed: 54,  damage: 32, radius: 16, color: COLORS.ENEMY_CRAB,   score: 3, element: 'water' },
  // 雷羽枭：唯一的远程小怪，保持距离放冷羽，逼玩家主动贴脸
  owl:    { hp: 55,  speed: 112, damage: 17, radius: 12, color: COLORS.ENEMY_OWL,    score: 2, element: 'metal' },
  // 泥沼蟾：蛙跳逼近，死亡喷毒瘴（见 GameScene.onEnemyDeath）
  // 2026-12-01：113 → 93（−20）。
  toad:   { hp: 93,  speed: 76,  damage: 25, radius: 14, color: COLORS.ENEMY_TOAD,   score: 2, element: 'wood' },
  boss:   { hp: 400, speed: 55, damage: 34, radius: 28, color: COLORS.ENEMY_BOSS,   score: 50, element: 'water' },
};

/**
 * 每种妖兽的动画参数。
 * frames：烘焙的动画帧数；freq：每秒循环次数。
 * freq 取值与原 time 驱动公式严格等价：
 *   snake 原为 sin(t*3)      → 3/2π
 *   wolf  原为 sin(t*4)      → 4/2π
 *   bat   原为 sin(t*8)      → 8/2π
 *   boss  原为 time/500 弧度 → 1/π
 */
const ENEMY_ANIM: Record<EnemyKind, { frames: number; freq: number }> = {
  rabbit: { frames: 1, freq: 0 },
  snake:  { frames: 8, freq: 3 / TAU },
  wolf:   { frames: 8, freq: 4 / TAU },
  bat:    { frames: 8, freq: 8 / TAU },
  // 蟹足交替划水：6 帧、约 0.55 秒一轮
  crab:   { frames: 6, freq: 2 / TAU },
  // 枭翼慢拍：6 帧、约 1.1 秒一轮，比妖蝠慢一档，远距也能分清
  owl:    { frames: 6, freq: 3 / TAU },
  // 蟾呼吸/鼓腮：4 帧、约 2 秒一轮，节奏最慢
  toad:   { frames: 4, freq: 1.2 / TAU },
  boss:   { frames: 8, freq: 1 / Math.PI },
};

/**
 * 图鉴 / 菜单用：取某类妖兽的静态形象纹理。
 * 与局内共用同一份烘焙缓存（key 为 `enemy-v3/<kind>/<frame>`，第三批 #14 兔毛与描边版本号 +1），不会重复占显存。
 */
/** 外圈墨描边宽度（画布像素）：兔毛描边收细 12%（0.9×0.88 = 0.792），其余保持不变 */
function enemyOutlinePx(kind: EnemyKind): number {
  return (kind === 'rabbit' ? 0.792 : 0.9) * ENEMY_BAKE_SS;
}

export function enemyPreviewTexture(scene: Phaser.Scene, kind: EnemyKind): string {
  const def = ENEMY_DEFS[kind];
  const size = enemyArtSize(def.radius);
  const base = bakeCanvasTexture(scene, `enemy-v3/${kind}/0`, size, size, (ctx, w, h) => {
    drawEnemyArt(ctx, w / 2, h / 2, 0, kind, def.radius, def.element);
  });
  // 与局内共用同一条墨线（2× 超采样画布上 1.8px = 世界 0.9px），图鉴按内容包围盒自适应缩放
  return addInkOutline(scene, base, enemyOutlinePx(kind));
}

export class Enemy extends Phaser.Physics.Arcade.Sprite {
  get damageTargetClass(): DamageTargetClass { return this.kind === 'boss' ? 'boss' : 'nonBoss'; }
  public kind: EnemyKind;
  public hp: number;
  public maxHp: number;
  public damage: number;
  /** 当前移速（基础速度 + 随时间成长的加成，生成时快照） */
  public moveSpeed: number;
  /**
   * 最近一次「实际承受」的伤害（已过防御/减伤）。
   * 供 GameScene 的飘字系统读取：命中回调里无需再算一遍数值，
   * 也不会在「同属性吸收/护盾全挡」时显示错误的伤害数字。
   */
  public lastHitDamage = 0;
  public score: number;
  public element: Element;       // 五行属性
  private radius: number;
  private color: number;

  /** 受伤闪烁计时 */
  private hitFlash = 0;
  /** 闪白冷却：避免高频伤害把闪白刷成常亮（见 utils/hitFlash.ts） */
  private flashCooldown = 0;
  /** 美术层：烘焙纹理，每帧只更新位置 / 帧号 / tint */
  private art: Phaser.GameObjects.Image;
  /** 状态标记层（减速 / 中毒）：一张共享纹理的 Image，仅状态变化时换纹理 */
  private statusIcon: Phaser.GameObjects.Image;
  /** 上一次的状态标记快照，避免每帧重复设置纹理 / 位置 */
  private overlayState = '';
  /** 上一次使用的动画帧号 */
  private lastFrame = -1;
  /** 当前是否处于闪白状态，避免每帧重复设置 tint */
  private tinted = false;
  /** 步态相位（随机初相避免同屏妖兽整齐摆腿）与受击挤压计时（只写 this.art，不碰物理圈） */
  private gaitPhase = Math.random() * TAU;
  private hitSquashTimer = 0;
  private hitSquashCooldown = 0;
  private readonly gaitPose: GaitPose = { sx: 1, sy: 1, dy: 0, rot: 0 };

  // ===== 状态效果 =====
  /** 减速倍率（0.5=半速），随时间衰减 */
  public slowMul = 1.0;
  private slowTimer = 0;
  /**
   * 命中印记（五行反应 / 引雷印）。
   *
   * 妖兽（含统领）参与五行反应；人形单位同样携带 `marks`，但只用于引雷印，
   * 不参与妖气层面的五行反应 —— 这是有意的设计边界。
   */
  public marks: MarkState = createMarkState();
  /**
   * 引雷印已到期、等待场景引爆的层数。
   *
   * 引爆要作用于**其他敌人**，实体不该知道场景里还有谁，所以这里只记录层数，
   * 由 GameScene 每帧消费后清零。
   */
  public thunderPopPending = 0;
  /** 中毒：每秒掉血，持续 N 秒 */
  public poisonDps = 0;
  private poisonTimer = 0;
  /** 击退速度（外部设置，自然衰减） */
  public knockbackVx = 0;
  public knockbackVy = 0;
  /** 雷羽枭：下次放冷羽的倒计时（首轮随机化，避免整屏同时开火） */
  private shotTimer = 0;
  /** 泥沼蟾：距下次蛙跳的时间 / 当前冲刺窗剩余 */
  private hopTimer = 0;
  private hopWindow = 0;

  constructor(scene: Phaser.Scene, x: number, y: number, kind: EnemyKind, hpScale = 1) {
    super(scene, x, y, 'enemy_body');
    scene.add.existing(this);
    scene.physics.add.existing(this);

    const def = ENEMY_DEFS[kind];
    this.kind = kind;
    this.maxHp = Math.round(def.hp * hpScale);
    this.hp = this.maxHp;
    this.damage = def.damage;
    this.moveSpeed = def.speed;
    this.score = def.score;
    this.radius = def.radius;
    this.color = def.color;
    this.element = def.element;
    this.defense.defense = ENEMY_DEFENSE[kind];

    this.setCircle(def.radius, 0, 0);
    this.setCollideWorldBounds(true);
    this.setDepth(WORLD_DEPTH.ENEMY_BODY);

    this.art = scene.add.image(x, y, this.frameTexture(0)).setScale(BASE_ART_SCALE).setDepth(WORLD_DEPTH.ENEMY_BODY);
    // 状态标记：一张 Image（纹理在 BootScene 预烘），origin 放在左上角，
    // 位置按 STATUS_ICON_ANCHOR 对齐到原来的世界偏移。不用 Graphics——
    // 那会让每只妖兽每帧都跑一次路径三角化。
    this.statusIcon = scene.add.image(x, y, STATUS_ICON_KEYS.sp)
      .setOrigin(0, 0)
      .setDepth(WORLD_DEPTH.ENEMY_UI)
      .setVisible(false);
    this.lastFrame = 0;

    // 行为计时器错峰：否则同屏 10 只雷羽枭会整齐地齐射，像一个人在开火
    this.shotTimer = OWL_SHOT_INTERVAL * (0.35 + Math.random() * 0.65);
    this.hopTimer = TOAD_HOP_INTERVAL * (0.4 + Math.random() * 0.6);
  }

  /** 取（并首次烘焙）指定动画帧的纹理 key */
  private frameTexture(index: number): string {
    const anim = ENEMY_ANIM[this.kind];
    // 外观只由 kind / 帧号决定，因此同一纹理可在所有同种妖兽间共享。
    // 底色是宣纸（≈#ded5c2），而妖兔 0xe0e0e0 几乎同亮度 —— 必须统一加一圈墨线，
    // 否则浅色妖兽在纸面上直接"消失"。
    const size = enemyArtSize(this.radius);
    const base = bakeCanvasTexture(
      this.scene,
      `enemy-v3/${this.kind}/${index}`,
      size,
      size,
      (ctx, w, h) => {
        drawEnemyArt(ctx, w / 2, h / 2, index / anim.frames, this.kind, this.radius, this.element);
      },
    );
    return addInkOutline(this.scene, base, enemyOutlinePx(this.kind));
  }

  /** 每帧更新：朝目标移动 + 状态效果 */
  update(dt: number, targetX: number, targetY: number): void {
    // 状态效果衰减
    DefenseSystem.updateDefense(this.defense, dt);
    if (this.slowTimer > 0) {
      this.slowTimer -= dt;
      if (this.slowTimer <= 0) { this.slowMul = 1.0; }
    }
    if (this.poisonTimer > 0) {
      this.poisonTimer -= dt;
      const prevDot = damageStats.setTagSlot('other', DOT_DETAIL_SLOT);
      try {
        // 中毒无视防御：DoT 逐帧结算，按次减防御等于每秒扣几十次护甲
        // （庚金剑气对高防目标会掉到 1 点/帧），且打多少随帧率浮动
        this.takeDamage(this.poisonDps * dt, true, false, { ignoreDefense: true, ignoreDesolation: true });  // 中毒伤害不触发五行
      } finally {
        damageStats.restoreTag(prevDot);
      }
      if (this.poisonTimer <= 0) { this.poisonDps = 0; }
    }

    // 命中印记倒计时（五行印记自然消退 / 反应冷却 / 引雷印引爆）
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

    // 朝目标移动（受减速影响）；移速取实例快照值，随战局时间成长
    this.moveToward(dt, targetX, targetY);

    if (this.hitFlash > 0) this.hitFlash -= dt;
    if (this.flashCooldown > 0) this.flashCooldown -= dt;
    if (this.hitSquashTimer > 0) this.hitSquashTimer = Math.max(0, this.hitSquashTimer - dt);
    if (this.hitSquashCooldown > 0) this.hitSquashCooldown -= dt;
    // 步态相位推进速度随当前移速与减速倍率缩放（冻住时趋近停步，不原地疯摆）
    const spdRatio = Math.max(0.35, Math.min(1.5, (this.moveSpeed * this.slowMul) / 120));
    this.gaitPhase = (this.gaitPhase + dt * gaitAngularSpeed(this.kind) * spdRatio) % TAU;

    this.syncArt(dt);
  }

  /**
   * 移动策略（按种类分流）。
   *
   * 其余小怪都是「直线贴脸」，这两种必须区别对待，否则新怪只是换皮：
   *   · 雷羽枭：保持 200~320 的中距离绕飞并周期放冷羽 —— 解法是玩家主动缩短距离，
   *     贴到 200 以内它会后退（但后退速度只有 85%），贴脸后它基本丧失输出；
   *   · 泥沼蟾：追击中每 2.6 秒一次 0.26 秒的蛙跳（瞬时 2.6 倍速），
   *     压迫感来自节奏而不是基础移速，读起来像"一下一下扑过来"。
   */
  private moveToward(dt: number, targetX: number, targetY: number): void {
    const angle = Phaser.Math.Angle.Between(this.x, this.y, targetX, targetY);
    const sp = this.moveSpeed * this.slowMul;
    let vx = 0;
    let vy = 0;

    if (this.kind === 'owl') {
      const dist = Phaser.Math.Distance.Between(this.x, this.y, targetX, targetY);
      if (dist > OWL_PREFERRED_DIST + 50) {
        vx = Math.cos(angle) * sp;
        vy = Math.sin(angle) * sp;
      } else if (dist < OWL_PREFERRED_DIST - 50) {
        vx = -Math.cos(angle) * sp * 0.85;
        vy = -Math.sin(angle) * sp * 0.85;
      } else {
        vx = -Math.sin(angle) * sp * 0.55;
        vy = Math.cos(angle) * sp * 0.55;
      }
      this.shotTimer -= dt;
      if (this.shotTimer <= 0 && dist < OWL_SHOT_RANGE) {
        this.shotTimer = OWL_SHOT_INTERVAL;
        // 冷羽伤害取接触伤害的 90%：远程已经占了便宜，单发不该等同于贴脸
        this.scene.events.emit('enemy-shot', this.x, this.y, targetX, targetY, this.damage * 0.9, this);
      }
    } else if (this.kind === 'toad') {
      this.hopTimer -= dt;
      if (this.hopTimer <= 0) {
        this.hopTimer = TOAD_HOP_INTERVAL;
        this.hopWindow = TOAD_HOP_WINDOW;
      }
      let hopMul = 1;
      if (this.hopWindow > 0) {
        this.hopWindow -= dt;
        hopMul = TOAD_HOP_MUL;
      }
      vx = Math.cos(angle) * sp * hopMul;
      vy = Math.sin(angle) * sp * hopMul;
    } else {
      vx = Math.cos(angle) * sp;
      vy = Math.sin(angle) * sp;
    }

    this.setVelocity(vx + this.knockbackVx, vy + this.knockbackVy);
  }

  /**
   * 同步渲染层。
   * 这是原先每帧重绘 Graphics 的替代实现：现在只做纹理切换与位置赋值。
   */
  private syncArt(dt: number): void {
    void dt;
    const anim = ENEMY_ANIM[this.kind];

    // 动画帧号：相位按 kind 的固有频率推进，与原先 time 驱动等价
    if (anim.frames > 1) {
      const t = this.scene.time.now / 1000;
      const frame = Math.floor(((t * anim.freq) % 1) * anim.frames) % anim.frames;
      if (frame !== this.lastFrame) {
        this.art.setTexture(this.frameTexture(frame));
        this.lastFrame = frame;
      }
    }

    // 活物形变（单一写入点：this.art 的 scale/rotation/位置只在这里写）：
    // 步态摆幅 + 受击阻尼挤压回弹；物理 body 与逻辑坐标 this.x/y 完全不变
    const bodyVel = (this.body as Phaser.Physics.Arcade.Body | null)?.velocity;
    const velMag = bodyVel ? Math.hypot(bodyVel.x, bodyVel.y) : 0;
    const moveFactor = this.kind === 'toad' ? (this.hopWindow > 0 ? 1 : 0.35) : Math.min(1, velMag / 115);
    const g = sampleEnemyGait(this.kind, this.gaitPhase, moveFactor, this.hopWindow > 0, this.gaitPose);
    const u = 1 - this.hitSquashTimer / LIVELY_TUNING.enemyHitDur;
    const imp = this.hitSquashTimer > 0 ? dampedHitImpulse(u, LIVELY_TUNING.enemyHitPower) : 0;
    this.art.setScale(BASE_ART_SCALE * g.sx * (1 - imp), BASE_ART_SCALE * g.sy * (1 + imp * 0.85));
    this.art.setPosition(this.x, this.y + g.dy);
    this.art.setRotation(g.rot);

    // 朝向：美术统一按「朝右」绘制，向左移动时水平翻转。
    // 之前完全没有翻转，敌人从右侧逼近时是在倒着走。
    // 加死区避免速度抖动导致左右反复闪。
    const body = this.body as Phaser.Physics.Arcade.Body | null;
    if (body && Math.abs(body.velocity.x) > 6) {
      this.art.setFlipX(body.velocity.x < 0);
    }

    // 受击闪白：整张纹理填充白色，与原先"各部件绘制为白色"视觉一致
    const flashing = this.hitFlash > 0;
    if (flashing !== this.tinted) {
      this.tinted = flashing;
      if (flashing) {
        // 压一点透明度：高频伤害下是「被打得发白」，不是整只变成白色模型
        this.art.setTintFill(COLORS.WHITE).setAlpha(HIT_FLASH_ALPHA);
      } else {
        this.art.clearTint().setAlpha(1);
      }
    }

    // 状态标记：仅在状态变化时换纹理（减速 / 中毒都很少变动）
    const stateKey = `${this.slowMul < 1 ? 's' : ''}${this.poisonDps > 0 ? 'p' : ''}`;
    if (stateKey !== this.overlayState) {
      this.overlayState = stateKey;
      if (stateKey) this.statusIcon.setTexture(STATUS_ICON_KEYS[stateKey as 's' | 'p' | 'sp']);
      this.statusIcon.setVisible(stateKey !== '');
    }
    // 无状态效果时隐藏：不可见的 Image 会被渲染器整批跳过。
    if (stateKey) {
      this.statusIcon.setPosition(
        this.x - this.radius * 0.7 - STATUS_ICON_ANCHOR.x,
        this.y - this.radius * 0.7 - STATUS_ICON_ANCHOR.y,
      );
    }
  }

  /** 施加减速 */
  applySlow(mul: number, duration: number): void {
    // 取更强的减速
    if (mul < this.slowMul) {
      this.slowMul = mul;
    }
    this.slowTimer = Math.max(this.slowTimer, duration);
  }

  /** 施加中毒 */
  applyPoison(dps: number, duration: number): void {
    this.poisonDps = Math.max(this.poisonDps, dps);
    this.poisonTimer = Math.max(this.poisonTimer, duration);
  }

  /** 死亡余韵读取当前可见贴图快照（纯表现，供击飞残影池复制纹理与翻转） */
  getDeathGhostSnapshot(): { texKey: string; scale: number; flipX: boolean } {
    return { texKey: this.art.texture.key, scale: this.art.scaleX, flipX: this.art.flipX };
  }

  /** 施加击退 */
  applyKnockback(vx: number, vy: number): void {
    this.knockbackVx = vx;
    this.knockbackVy = vy;
  }

  /** 是否已死亡（待 GameScene 清理） */
  public isDead = false;
  public grievousTimer = 0;
  /** 防御属性 */
  public defense: IDefensible = DefenseSystem.createDefense();

  /** 末法魔化（受到的所有伤害减少92%） */
  public magicDesolation = false;

  /** 受伤
   * @param amount 伤害值（已含五行倍率）
   * @param skipFlash 是否跳过闪烁（中毒等持续伤害）
   * @param pierceDesolation 是否无视末法魔化 —— 按「最大生命百分比」结算的法宝特效
   *        （召雷符 / 灭世雷劫）走 true，否则末法时代 80% 会被压成 4%，与描述不符
   */
  /**
   * @param opts.ignoreDefense 无视防御（千机飞刃进化）；末法魔化与五行相克照旧
   */
  takeDamage(
    amount: number, skipFlash = false, pierceDesolation = false, opts?: DamageOptions,
  ): boolean {
    if (this.isDead) return true;
    // 末法魔化减伤92%（按百分比结算的特效除外）；护盾反弹连这一层一起无视
    if (this.magicDesolation && !pierceDesolation && !opts?.ignoreDesolation && !opts?.ignoreAllReduction) amount *= DESOLATION_DAMAGE_MUL;
    // 防御减免（进化飞刃直接跳过这一步）
    if (!opts?.ignoreDefense && !opts?.ignoreAllReduction) amount = DefenseSystem.applyDefense(this.defense, amount);
    // 伤害统计：在 hp -= 前记录实际落地值（已过魔化 / 防御 / 护盾）
    damageStats.recordRaw(amount, this.hp, this.damageTargetClass);
    this.hp -= amount;
    this.lastHitDamage = amount;
    if (!skipFlash && this.flashCooldown <= 0) {
      this.hitFlash = HIT_FLASH_TIME;
      this.flashCooldown = HIT_FLASH_COOLDOWN;
    }
    // 受击挤压：独立冷却，中毒 DoT（skipFlash=true）与高频多段伤害都不会把怪压成永久薄片
    if (!skipFlash && amount >= 1 && this.hitSquashCooldown <= 0 && this.hp > 0) {
      this.hitSquashTimer = LIVELY_TUNING.enemyHitDur;
      this.hitSquashCooldown = LIVELY_TUNING.enemyHitCooldown;
    }
    if (this.hp <= 0) {
      this.hp = 0;
      this.isDead = true;
      return true;
    }
    return false;
  }

  destroy(fromScene?: boolean): void {
    this.art.destroy();
    this.statusIcon.destroy();
    super.destroy(fromScene);
  }
}
