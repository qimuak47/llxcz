/**
 * 五行法术投射物
 * - 玩家金行庚金剑气：穿透+中毒
 * - 弟子御剑/符箓：敌方投射物
 * - 神使五行攻击：金飞剑/木符箓/水散弹/火锥形燃烧/土石柱
 */
import Phaser from 'phaser';
import { Element, ELEMENT_COLORS } from '../systems/ElementSystem';

import { COLORS } from '../utils/colors';
import { WORLD_DEPTH } from '../utils/depth';
import { boltAuraTexture } from '../systems/SpellFx';

import { BASE_PROJECTILE_HIT_RADIUS, ICE_NEEDLE_HIT_RADIUS, BOUNCE_SWORD } from '../systems/SpellConstants';
import type { DamageSource } from '../systems/DamageStats';

/** 投射物默认的圆形判定半径（纹理 1×1，半径即判定半径） */
const BASE_HIT_RADIUS = BASE_PROJECTILE_HIT_RADIUS;
/**
 * 法术弹体的默认寿命（秒）。
 * 2 → 3：敌方神使 / 精英的弹速普遍只有 250~500，2 秒在玩家拉开距离时
 * 会在半空到期（看起来像"不攻击"）。寿命与出屏边距一起放宽。
 */
const DEFAULT_LIFE = 3.0;
/** 定身寒针判定半径：由 SpellConstants 统一提供，避免运行时与实体各存一份 */
export { ICE_NEEDLE_HIT_RADIUS };

export class SpellProjectile extends Phaser.Physics.Arcade.Sprite {
  public damage: number;
  public element: Element;
  public poisonDps: number;
  public poisonDuration: number;
  /** 已命中敌人集合 */
  private hitSet: Set<Phaser.GameObjects.GameObject> = new Set();
  private life = DEFAULT_LIFE;
  private gfx: Phaser.GameObjects.Graphics;
  /**
   * 飞行光晕（烘焙软光晕纹理）。
   * 原先弹体的"发光"只是在 Graphics 里叠一个固定 alpha 的实心圆，
   * 边缘是硬切的；换成多层衰减的软光晕后，弹体能从背景里被"提"出来。
   * 放在 gfx 之前创建，确保渲染在弹体之下。
   */
  private aura: Phaser.GameObjects.Image;
  /** 光晕是否已按 swordColor 重染过（该字段在构造之后才由外部设置） */
  private auraRecolored = false;
  private angle2 = 0;
  /** 飞行时间累计（用于石柱破碎） */
  private flightTime = 0;
  /** 是否已被防御手段抵消（防止同一发弹体重复结算抵消效果） */
  private canceled = false;

  // ===== 标记字段 =====
  // 原先这些字段全部通过 (this as any) 动态挂载，外部访问无法类型检查；
  // 现正式声明，按需由 GameScene / ArenaScene 设置与读取。

  /** 是否由敌方发射：决定命中玩家还是敌人 */
  public fromEnemy = false;
  /** 发射者。混战中用于避免命中自己 */
  public ownerEnemy: object | null = null;
  /**
   * 伤害统计的来源分类，随弹体对象走。
   *
   * 必须随对象携带而不是在命中时读「当前上下文」：弹体在生成后若干帧才结算，
   * 那时发射栈早已出栈。默认 `spell`（五行法术），法宝特效生成的飞剑
   * （万剑游匣，见 `GameScene.triggerTreasureSpecial`）由生成方改成 `treasure`；
   * 偏转/镜像分裂出来的己方弹体回到 `spell`（见 `deflect`）。
   */
  public sourceTag: DamageSource = 'spell';
  /**
   * 明细 key / 显示名，随对象走。
   *
   * `null` = 不细分，命中时落该类「未分类」——敌方弹体与死代码通道保持 null；
   * 玩家法术弹体由 `applySpellEffect` 从 `effect.spellId/spellName` 赋值，
   * 万剑游匣用 `t.id/t.name`，化镜为刃在 `deflect` 时重写。
   */
  public sourceKey: string | null = null;
  public sourceLabel: string | null = null;

  // --- 视觉类型 ---
  public isFlame = false;
  /**
   * 火焰弹体的视觉/判定放大倍率（1 = 普通火焰弹）。
   * 火行神使的反击是「单发大弹」，没有扇形帮它占画面 —— 不放大就读不出重量差。
   */
  public flameScale = 1;
  public isBigIce = false;
  public isWaterBubble = false;
  public isEnemyWater = false;
  public isEnemyMetal = false;
  public isEarthBlade = false;
  public isWaterFan = false;
  public isBigSword = false;
  public isWhiteLight = false;
  /** 石柱 */
  public isPillar = false;
  /** 金行神使副攻击：白色小型长枪（与主飞剑的银白大剑分开画，读得出是"一对细枪"） */
  public isMetalSpear = false;
  public isWoodTalisman = false;
  /** 定身寒针：细长冰针（原先落到默认分支被画成宝剑，与法术名不符） */
  public isIceNeedle = false;
  /** 雷羽枭的冷羽：细长羽矢（区别于弟子御剑与冰针） */
  public isFeather = false;
  /**
   * 千机飞刃：**双叶十字飞刃**。
   * 与默认的「中式宝剑」分开画，是因为它 3 秒一轮、每轮 3~10 枚齐射 ——
   * 挤在怪潮里时，细剑身会被小怪和粒子埋掉，玩家读不出「这一波飞出来几枚」。
   */
  public isVolleyBlade = false;
  /**
   * 青玉飞剑：剑灵随行发射的弹体。
   * 与默认宝剑的区别只在配色 —— 木行剑灵是青碧的，弹体若还是银白 + 金格，
   * 读起来像「绿色的鸟射出了铁剑」。
   */
  public isJadeBlade = false;
  /** 火焰漩涡弹：翻滚火球（原先是"没接绘制分支"，同样被画成宝剑） */
  public isFireballVisual = false;
  public swordColor?: number;

  // --- 命中效果 ---
  public applySlowOnHit = false;
  public slowMul?: number;
  public slowDuration?: number;
  public freezeOnHit = false;
  public freezeDuration?: number;
  /**
   * 进化（定身寒针）：命中**已处于定身状态**的目标时追加一次同额伤害。
   * 注意判定由场景在 `onHit` **之前**取 —— 这个字段只负责传递意图。
   */
  public bonusVsRooted = false;
  public applyPoisonOnHit = false;
  public poisonRatio?: number;
  public maxPierceOverride?: number;

  // --- 火球 / 漩涡 ---
  public isFireball = false;
  public vortexRange?: number;
  public vortexDuration?: number;
  public vortexDps?: number;
  /** 这一次施法是否是进化后的火焰漩涡（落地时透传给 FireVortex） */
  public vortexEvolved = false;
  public spawnVortexOnHit = false;
  public vortexSize?: number;

  // --- 石柱 ---
  public pillarBreakTime = 0;
  public pillarBreakDmg = 0;
  public pillarImpactDmg = 0;

  // --- 追踪 ---
  public playerPos?: { x: number; y: number };
  public retargetTimer = 0;

  // --- 回旋炎波（A3）---
  /** 剩余反弹次数；0 = 普通弹体（行为与既有法术完全一致） */
  public bouncesLeft = 0;
  /** 同一目标的重复命中冷却（秒）；仅 bouncesLeft > 0 时生效 */
  public rehitCooldown = 0;
  /** 视觉：旋转的三叶刀轮 */
  public isBouncingSword = false;
  /**
   * 进化（回旋炎波）：玩家触碰也能把它拍回去，且每次反弹伤害 ×1.1。
   * 未进化时这两个字段都不生效，玩家从自己法术中间穿过去不会被弹。
   */
  public bounceEvolved = false;
  /**
   * 进化（千机飞刃）：本次命中无视目标防御与五行减伤。
   * 只是「把意图带过去」——真正的减免发生在目标的 takeDamage 里。
   */
  public pierceDefense = false;
  /**
   * 首次反弹后剩余寿命（秒）。
   * `-1` = 还没反弹过（按 `life` 计时）；`>=0` = 已进入「反弹后」阶段，到 0 即销毁。
   * 每次反弹**不重置** —— 见 `BOUNCE_SWORD.postBounceLife` 的注释。
   */
  private postBounceLife = -1;
  /** 被玩家拍回的内置冷却（秒）：重叠会持续几帧，不设冷却会一帧弹好几次 */
  private playerBounceCd = 0;
  /**
   * 按目标计时的重复命中冷却。
   * 普通弹体用 `hitSet` 做**永久**去重（同一发打不到同一只第二次），
   * 但回旋炎波的整个机制就是「不同时刻重复命中」，因此两条路径必须分开。
   */
  private rehitTimers: Map<Phaser.GameObjects.GameObject, number> = new Map();

  // --- 敌方投射物对玩家的附加效果 ---
  public applyRust = false;
  public applyStun = false;
  public applyTear = false;
  public applyWeaken = false;
  public applyHealBlock = false;
  public healBlockDuration?: number;
  public applyKnockback = false;
  public knockbackDist?: number;
  public burnDps?: number;
  public burnDuration?: number;

  constructor(
    scene: Phaser.Scene, x: number, y: number, vx: number, vy: number,
    damage: number, element: Element, poisonDps = 0, poisonDuration = 0,
  ) {
    super(scene, x, y, 'proj_body');
    scene.add.existing(this);
    scene.physics.add.existing(this);

    this.damage = damage;
    this.element = element;
    this.poisonDps = poisonDps;
    this.poisonDuration = poisonDuration;
    this.angle2 = Math.atan2(vy, vx);

    this.setCircle(8, -7, -7);  // 纹理1x1，负偏移使碰撞框居中
    this.setVelocity(vx, vy);  // setVelocity必须在setCircle之后，否则会被重置
    this.setDepth(WORLD_DEPTH.PROJECTILE);

    this.aura = scene.add.image(x, y, boltAuraTexture(scene, element))
      .setDepth(WORLD_DEPTH.PROJECTILE)
      .setTint(this.swordColor ?? ELEMENT_COLORS[element])
      .setScale(this.auraScale());

    this.gfx = scene.add.graphics();
    this.gfx.setDepth(WORLD_DEPTH.PROJECTILE);
  }

  /**
   * 设置圆形伤害判定半径（构造后调用）。
   *
   * 纹理是 1×1，Phaser 的 `setCircle(radius, offsetX, offsetY)` 里 offset 是
   * 相对**左上角**的，直接用 (0,0) 会把判定圈整体推到右下方 (radius - 0.5) px。
   * 这里统一按 `0.5 - radius` 回正，避免出现「判定圈和弹体错位」。
   * 另外 setCircle 会重建 body 尺寸，速度需重新写一次。
   */
  setHitRadius(radius: number): void {
    const body = this.body as Phaser.Physics.Arcade.Body;
    const vx = body.velocity.x;
    const vy = body.velocity.y;
    this.setCircle(radius, 0.5 - radius, 0.5 - radius);
    body.setVelocity(vx, vy);
  }

  /**
   * 设为回旋炎波：可反弹 `bounces` 次，同一目标每 `rehit` 秒最多命中一次。
   *
   * 寿命单独给（默认 3 秒仍偏短，弹体还没来得及弹几次就消失了）。
   * 不设 `maxPierceOverride` 为 999 —— 反弹次数耗尽后它应当被一次命中正常消耗掉，
   * 而不是继续穿透。
   */
  setBouncing(bounces: number, rehit: number, life: number): void {
    this.bouncesLeft = Math.max(0, Math.floor(bounces));
    this.rehitCooldown = Math.max(0, rehit);
    this.life = life;
    this.isBouncingSword = true;
  }

  /**
   * 沿「目标 → 弹体」的法线反射速度。
   * 只在该方向确实"撞上去"（v·n < 0）时才翻，否则会出现
   * 「刚弹开又被翻回来」的抖动，弹体会粘在敌人身上。
   */
  private reflectOff(p: { x: number; y: number }): boolean {
    if (this.bouncesLeft <= 0) return false;
    const body = this.body as Phaser.Physics.Arcade.Body | null;
    if (!body) return false;
    let vx = body.velocity.x;
    let vy = body.velocity.y;
    let nx = this.x - p.x;
    let ny = this.y - p.y;
    const nl = Math.hypot(nx, ny);
    if (nl < 0.001) {
      // 正中重叠（理论上进不来，因为判定圈有半径）：直接原路返回
      nx = -vx;
      ny = -vy;
    } else {
      nx /= nl;
      ny /= nl;
    }
    const dot = vx * nx + vy * ny;
    if (dot >= 0) return false;
    vx -= 2 * dot * nx;
    vy -= 2 * dot * ny;
    body.setVelocity(vx, vy);
    this.angle2 = Math.atan2(vy, vx);
    this.bouncesLeft--;
    this.armPostBounceLife();
    this.growBounceDamage();
    // 接触点 ≈ 本体沿法线往回退一个判定半径（14 px 的圈，取 10 读起来正好贴着目标）
    this.bounceBurst(this.x - nx * 10, this.y - ny * 10);
    return true;
  }

  /**
   * 进化（回旋炎波）：每次反弹（敌人 / 墙 / 被玩家拍回）伤害 ×1.1。
   *
   * 增长写在**反射**里而不是命中里：反弹是「同一发活得更久」，伤害复利是
   * 这条路径唯一的收益曲线 —— 否则玩家主动去拍它只是帮它续命，读不出正反馈。
   */
  private growBounceDamage(): void {
    if (!this.bounceEvolved) return;
    this.damage *= BOUNCE_SWORD.evolvedDamageGrowth;
  }

  /**
   * 进化（回旋炎波）：玩家碰到炎波时把它拍回去。
   *
   * 方向就是「从玩家指向弹体」的法线反射（与撞敌人同一个公式），
   * 所以贴脸时它一定是往外飞的。加 0.25 秒冷却：玩家与弹体重叠会持续几帧，
   * 不设冷却的话同一帧内能被弹三四次，反弹次数瞬间烧光。
   *
   * @returns 是否真的拍到了（false = 反弹次数已耗尽 / 正在冷却 / 本来就在往外飞）
   */
  public bounceOffPlayer(px: number, py: number): boolean {
    if (!this.bounceEvolved) return false;
    if (this.bouncesLeft <= 0 || this.playerBounceCd > 0) return false;
    if (!this.reflectOff({ x: px, y: py })) return false;
    this.playerBounceCd = 0.25;
    return true;
  }

  /**
   * 撞墙反弹。
   *
   * 边界取**当前物理世界边界**：平时是地图边界（0,0,WORLD_W,WORLD_H），
   * 天劫降临期间 `GameScene.createTribulationWalls` 会把世界边界改成以玩家为中心的
   * 800×800 封锁框 —— 于是同一个函数也负责「撞天劫封锁墙弹回」，不需要第二条判定。
   *
   * 顺便把弹体夹回界内（只在「一帧的越界量」内夹）：高速弹一帧能越过边界几十像素，
   * 不夹的话下一帧速度已朝内、判定不再成立，它就会挂在墙外飞。
   */
  private reflectOnBounds(): void {
    if (this.bouncesLeft <= 0) return;
    const body = this.body as Phaser.Physics.Arcade.Body | null;
    if (!body) return;
    const b = this.scene.physics.world.bounds;
    const m = BOUNCE_SWORD.wallMargin;
    // 超过这个量说明是边界刚刚变了（天劫墙落下/解除），不要把它硬拖回来
    const maxSnap = 40;
    let vx = body.velocity.x;
    let vy = body.velocity.y;
    let hit = false;
    if (this.x <= b.x + m) {
      if (b.x + m - this.x <= maxSnap) this.setX(b.x + m);
      if (vx < 0) { vx = -vx; hit = true; }
    } else if (this.x >= b.right - m) {
      if (this.x - (b.right - m) <= maxSnap) this.setX(b.right - m);
      if (vx > 0) { vx = -vx; hit = true; }
    }
    if (this.y <= b.y + m) {
      if (b.y + m - this.y <= maxSnap) this.setY(b.y + m);
      if (vy < 0) { vy = -vy; hit = true; }
    } else if (this.y >= b.bottom - m) {
      if (this.y - (b.bottom - m) <= maxSnap) this.setY(b.bottom - m);
      if (vy > 0) { vy = -vy; hit = true; }
    }
    if (!hit) return;
    body.setVelocity(vx, vy);
    this.angle2 = Math.atan2(vy, vx);
    this.bouncesLeft--;
    this.armPostBounceLife();
    this.growBounceDamage();
    this.bounceBurst(this.x, this.y);
  }

  /**
   * 首次反弹时启动 3 秒硬寿命（之后每次反弹都不重置）。
   * 同时把剩余的 `life` 一起压到 3 秒以内 —— 否则会出现「反弹了，但还按 4.2 秒算」，
   * 上限就不是真的上限。
   */
  private armPostBounceLife(): void {
    if (this.postBounceLife >= 0) return;
    this.postBounceLife = BOUNCE_SWORD.postBounceLife;
    this.life = Math.min(this.life, BOUNCE_SWORD.postBounceLife);
  }

  /**
   * 反弹瞬间的火星炸开。
   *
   * 回旋炎波每 0.3 秒就可能无声地改一次方向，只靠弹体转向读不出「它弹了」。
   * 这里在接触点放一圈快速扩散的余烬环 —— 它同时是「这一下反弹已消耗」的反馈。
   * 用一次性 Arc + 补间（不是每帧绘制），反弹次数上限 10，开销可以忽略。
   */
  private bounceBurst(x: number, y: number): void {
    const ring = this.scene.add
      .circle(x, y, 7, ELEMENT_COLORS.fire, 0.22)
      .setStrokeStyle(2, 0xffb74d, 0.85)
      .setDepth(WORLD_DEPTH.PROJECTILE);
    this.scene.tweens.add({
      targets: ring,
      scale: 2.6,
      alpha: 0,
      duration: 220,
      ease: 'Sine.easeOut',
      onComplete: () => ring.destroy(),
    });
  }

  update(dt: number): void {
    this.life -= dt;
    this.flightTime += dt;
    if (this.playerBounceCd > 0) this.playerBounceCd = Math.max(0, this.playerBounceCd - dt);

    // 反弹后的硬寿命：撞墙反弹一开，它会在两堵墙之间一直弹，
    // 只看 `life` 会读成「无限反弹」。这条到点直接销毁（不重置、不续命）。
    if (this.postBounceLife >= 0) {
      this.postBounceLife -= dt;
      if (this.postBounceLife <= 0) {
        // 烧尽而不是凭空消失：同一圈余烬环，读作「这一发到头了」
        this.bounceBurst(this.x, this.y);
        this.destroy();
        return;
      }
    }

    // 回旋炎波：先推进重复命中冷却，再处理边界反弹
    if (this.bouncesLeft > 0) {
      if (this.rehitTimers.size > 0) {
        for (const [k, v] of this.rehitTimers) {
          const next = v - dt;
          if (next <= 0) this.rehitTimers.delete(k);
          else this.rehitTimers.set(k, next);
        }
      }
      this.reflectOnBounds();
    }

    // 木行神使符箓追踪：每0.5秒重新瞄准玩家（由GameScene设置retargetTimer和playerPos）
    if (this.isWoodTalisman && this.playerPos) {
      this.retargetTimer += dt;
      if (this.retargetTimer >= 0.5) {
        this.retargetTimer = 0;
        const px = this.playerPos!.x;
        const py = this.playerPos!.y;
        const angle = Math.atan2(py - this.y, px - this.x);
        const speed = 500;
        const body = this.body as Phaser.Physics.Arcade.Body;
        if (body) {
          body.setVelocity(Math.cos(angle) * speed, Math.sin(angle) * speed);
          this.angle2 = angle;
        }
      }
    }

    // 位置由 Arcade 物理引擎驱动（body 已启用），此处不再手动改坐标，
    // 否则 sprite 位置会领先 body 一个 physics step，导致 overlap 判定滞后一帧。

    // 石柱破碎逻辑
    if (this.isPillar && this.flightTime >= this.pillarBreakTime) {
      // 破碎：触发范围伤害事件
      this.scene.events.emit('pillar-break', this.x, this.y, this.pillarBreakDmg, this.element);
      this.destroy();
      return;
    }

    if (this.life <= 0) {
      this.destroy();
      return;
    }
    this.draw();
  }

  /**
   * 被防御手段（土墙 / 缚苍龙）抵消。
   *
   * 与「命中玩家」不同：抵消发生在弹体**当前位置**，因此带特殊结算的弹体
   * 必须在原地触发后续效果，而不是凭空消失：
   *   - 土行神使石柱 → 原地碎裂 AOE（pillar-break）
   *   - 神之手巨大冰晶 → 原地生成水行漩涡（spawn-water-vortex）
   */
  cancel(): void {
    if (this.canceled || !this.active) return;
    this.canceled = true;

    if (this.isPillar && this.pillarBreakDmg > 0) {
      this.scene.events.emit('pillar-break', this.x, this.y, this.pillarBreakDmg, this.element);
    }
    if (this.spawnVortexOnHit) {
      this.scene.events.emit('spawn-water-vortex', this.x, this.y,
        this.vortexSize ?? 250, this.vortexDuration ?? 3, this.vortexDps ?? 50);
    }

    this.destroy();
  }

  /**
   * 这发弹体能否被偏转（化镜为刃）。
   * 单独抽出来，是为了让调用方在**消费偏转冷却之前**就能判断 ——
   * 否则一发石柱会把这次偏转机会白白吃掉，而它根本不会被弹回去。
   */
  canDeflect(): boolean {
    if (!this.active || this.canceled) return false;
    if (!this.fromEnemy) return false;
    // 命中即触发落地效果（原地碎裂 / 生成漩涡）的弹体不参与偏转：语义会自相矛盾
    if (this.isPillar || this.isFireball || this.spawnVortexOnHit) return false;
    const body = this.body as Phaser.Physics.Arcade.Body | null;
    if (!body) return false;
    return body.velocity.x !== 0 || body.velocity.y !== 0;
  }

  /**
   * 偏转（化镜为刃）：把这发敌方弹体转成己方弹体，沿原速度反向飞回。
   *
   * 与 `cancel()` 的区别是**不销毁对象** —— 结算动词从「抵消」变成「反打」。
   * 三件事必须一起做，否则会出现「命中自己 / 重复命中 / 二次抵消」：
   *   1. `fromEnemy = false` + `ownerEnemy = null`（否则下一帧还会判定命中玩家）
   *   2. `hitSet.clear()`（否则飞回后敌人全在「已命中」集合里，一个都不掉血）
   *   3. `canceled` 复位 + 寿命重算（否则可能刚好到时间瞬间消失）
   *
   * @param damage 偏转后造成的伤害（取自偏转法术自身的面板，而不是敌方弹体的伤害）
   * @returns 是否成功偏转
   */
  deflect(damage: number): boolean {
    if (!this.canDeflect()) return false;

    const body = this.body as Phaser.Physics.Arcade.Body;
    const backVx = -body.velocity.x;
    const backVy = -body.velocity.y;

    this.fromEnemy = false;
    this.ownerEnemy = null;
    this.hitSet.clear();
    this.canceled = false;
    this.life = DEFAULT_LIFE;
    this.damage = damage;
    // 偏转是「化镜为刃」这个法术在打出去：伤害来源改成玩家法术，
    // 不保留敌方弹体原本的归属（否则这一发的战果既不算玩家的，也没人认领）。
    this.sourceTag = 'spell';

    // 敌方弹体自带的减益不再有意义（这些字段是「命中玩家时挂什么」，飞回去打敌人时会打到同类身上）
    this.applyPoisonOnHit = false;
    this.applySlowOnHit = false;
    this.freezeOnHit = false;
    this.poisonDps = 0;
    this.isWaterBubble = false;
    this.isEnemyWater = false;
    this.isEnemyMetal = false;
    this.isFeather = false;
    this.isWoodTalisman = false;

    // 判定圈重建会重置速度，所以先设半径再写速度
    this.setHitRadius(14);
    body.setVelocity(backVx, backVy);
    return true;
  }

  /** 命中敌人处理，返回 true 表示已命中过或已销毁（不应再造成伤害） */
  onHit(enemy: Phaser.GameObjects.GameObject): boolean {
    // 回旋炎波走独立的去重路径：命中即反弹，不用永久 hitSet。
    // 冷却中的目标返回 true（让调用方跳过伤害），冷却结束可再次命中。
    if (this.bouncesLeft > 0) {
      const cd = this.rehitTimers.get(enemy) ?? 0;
      if (cd > 0) return true;
      this.rehitTimers.set(enemy, this.rehitCooldown);
      this.reflectOff(enemy as unknown as { x: number; y: number });
      return false;
    }

    if (this.hitSet.has(enemy)) return true;  // 已命中过，返回true阻止重复伤害
    this.hitSet.add(enemy);

    // 水行散弹：命中减速
    if (this.applySlowOnHit && (enemy as any).applySlow) {
      const slowMul = this.slowMul ?? 0.4;
      const slowDur = this.slowDuration ?? 2;
      (enemy as any).applySlow(slowMul, slowDur);
    }
    // 水行寒针：命中定身
    if (this.freezeOnHit && (enemy as any).applySlow) {
      (enemy as any).applySlow(0.01, this.freezeDuration ?? 2.5);  // 定身=极慢
    }
    // 金行符箓：命中玩家中毒
    if (this.applyPoisonOnHit && (enemy as any).applyPoison) {
      (enemy as any).applyPoison(this.poisonRatio ?? 0.03, this.poisonDuration ?? 20);
    }
    // 庚金剑气：命中敌人中毒（按 maxHp 百分比）
    if (this.poisonDps > 0 && this.poisonDps < 1 && (enemy as any).applyPoison) {
      // poisonDps < 1 表示是百分比，按敌人 maxHp 计算
      const enemyMaxHp = (enemy as any).maxHp ?? 100;
      const actualDps = enemyMaxHp * this.poisonDps;
      (enemy as any).applyPoison(actualDps, this.poisonDuration);
    }
    // 火球：命中生成漩涡
    if (this.isFireball) {
      // 身份随弹体传给漩涡：火球与漩涡是两个对象，但伤害都算「火焰漩涡」的。
      this.scene.events.emit('spawn-fire-vortex', this.x, this.y,
        this.vortexRange ?? 100, this.vortexDuration ?? 4, this.vortexDps ?? 10,
        this.vortexEvolved, this.sourceKey, this.sourceLabel);
      this.destroy();
      return true;
    }
    // 巨大冰晶：命中生成蓝色漩涡
    if (this.spawnVortexOnHit) {
      this.scene.events.emit('spawn-water-vortex', this.x, this.y,
        this.vortexSize ?? 250, this.vortexDuration ?? 3, this.vortexDps ?? 50);
      this.destroy();
      return true;
    }

    // 穿透数量：玩家金剑穿透3，神使金飞剑穿透2，定身寒针穿透999，其他1
    const maxPierce = this.maxPierceOverride ?? (this.fromEnemy ? 2 : 3);
    if (this.hitSet.size >= maxPierce) {
      this.destroy();
      return true;
    }
    return false;
  }

  /** 光晕相对弹体的尺寸（基础纹理光晕半径 30px） */
  private auraScale(): number {
    if (this.isPillar) return 1.7;
    if (this.isBigSword) return 2.4;
    // 双枪的光晕必须收得比普通弹体小得多：它默认半径 30 × 0.85 = 25 px，
    // 两团光叠在一起会把「中间那条 30 px 的安全缝」在视觉上堵死 ——
    // 玩家读到的危险区会比实际判定大一圈，这条技能的规则就被表现骗了。
    if (this.isMetalSpear) return 0.3;
    if (this.isFlame) return 1.5 * this.flameScale;
    if (this.isBigIce) return 1.4;
    if (this.isIceNeedle) return 0.7;
    if (this.isBouncingSword) return 1.15;
    // 飞刃每轮 3~10 枚齐射：光晕再放大就是一片黄雾（10 枚 = 十万像素级的面），
    // 所以「显眼」交给刃体本身（三倍宽的十字轮廓 + 金心），光晕只比普通飞剑略大
    if (this.isVolleyBlade) return 1.0;
    if (this.isFireball || this.isFireballVisual) return 1.35;
    return 0.85;
  }

  private draw(): void {
    // 光晕：跟随位置，轻微脉动。用纹理而非每帧画圆，省指令也更柔和。
    // swordColor 由外部在构造后设置（万剑归宗的彩色飞剑），首帧补一次染色
    if (!this.auraRecolored && this.swordColor !== undefined) {
      this.aura.setTint(this.swordColor);
      this.auraRecolored = true;
    }
    const pulse = 1 + Math.sin(this.flightTime * 11) * 0.08;
    this.aura.setPosition(this.x, this.y);
    this.aura.setScale(this.auraScale() * pulse);

    this.gfx.clear();
    const color = ELEMENT_COLORS[this.element];
    const isFlame = this.isFlame;
    const isPillar = this.isPillar;

    if (isFlame) {
      // 火焰：大光晕 + 脉动（半径 30 × flameScale；普通 1.0，神使反击放大）
      const s = this.flameScale;
      const pulse = 1 + Math.sin(this.flightTime * 20) * 0.2;
      this.gfx.fillStyle(color, 0.5);
      this.gfx.fillCircle(this.x, this.y, 30 * s * pulse);
      this.gfx.fillStyle(color, 0.9);
      this.gfx.fillCircle(this.x, this.y, 20 * s * pulse);
      this.gfx.fillStyle(COLORS.LIGHTNING, 1);
      this.gfx.fillCircle(this.x, this.y, 12 * s);
    } else if (this.isBigIce) {
      // 巨大黑色冰晶
      this.gfx.fillStyle(COLORS.BLACK, 0.4);
      this.gfx.fillCircle(this.x, this.y, 30);
      this.gfx.fillStyle(COLORS.BLACK, 0.8);
      this.gfx.fillCircle(this.x, this.y, 22);
      this.gfx.fillStyle(0x1a237e, 1);
      this.gfx.fillCircle(this.x, this.y, 15);
      this.gfx.fillStyle(COLORS.INFO, 0.6);
      this.gfx.fillCircle(this.x - 5, this.y - 5, 6);
      this.gfx.fillStyle(COLORS.WHITE, 0.4);
      this.gfx.fillCircle(this.x - 7, this.y - 7, 3);
    } else if (this.isWaterBubble) {
      // 丽塔水泡：蓝色泡泡
      const pulse = 1 + Math.sin(this.flightTime * 8) * 0.15;
      this.gfx.fillStyle(COLORS.INFO, 0.3);
      this.gfx.fillCircle(this.x, this.y, 22 * pulse);
      this.gfx.fillStyle(COLORS.INFO, 0.6);
      this.gfx.fillCircle(this.x, this.y, 16 * pulse);
      this.gfx.lineStyle(2, COLORS.WHITE, 0.8);
      this.gfx.strokeCircle(this.x, this.y, 18 * pulse);
      // 高光
      this.gfx.fillStyle(COLORS.WHITE, 0.7);
      this.gfx.fillCircle(this.x - 5, this.y - 5, 4);
    } else if (this.isEnemyWater) {
      // 敌方水弹：黑色圆形水弹
      const pulse = 1 + Math.sin(this.flightTime * 10) * 0.2;
      this.gfx.fillStyle(0x1a237e, 0.5);
      this.gfx.fillCircle(this.x, this.y, 14 * pulse);
      this.gfx.fillStyle(COLORS.BLACK, 0.9);
      this.gfx.fillCircle(this.x, this.y, 10 * pulse);
      this.gfx.fillStyle(COLORS.INFO, 0.6);
      this.gfx.fillCircle(this.x - 3, this.y - 3, 3);
    } else if (this.isEnemyMetal) {
      // 敌方金行尖刺：白色尖刺
      this.gfx.fillStyle(COLORS.WHITE, 0.4);
      this.gfx.fillCircle(this.x, this.y, 12);
      this.gfx.fillStyle(COLORS.WHITE, 1);
      // 尖刺形状（沿飞行方向）
      const len = 14;
      const tx = this.x + Math.cos(this.angle2) * len;
      const ty = this.y + Math.sin(this.angle2) * len;
      const bx = this.x - Math.cos(this.angle2) * len * 0.5;
      const by = this.y - Math.sin(this.angle2) * len * 0.5;
      this.gfx.lineStyle(5, COLORS.WHITE, 1);
      this.gfx.lineBetween(bx, by, tx, ty);
      this.gfx.lineStyle(2, COLORS.TEXT_GOLD, 0.8);
      this.gfx.lineBetween(bx, by, tx, ty);
    } else if (this.isEarthBlade) {
      // 夏山刃：黑色刀锋（沿飞行方向）
      const len = 18;
      const tx = this.x + Math.cos(this.angle2) * len;
      const ty = this.y + Math.sin(this.angle2) * len;
      const bx = this.x - Math.cos(this.angle2) * len * 0.4;
      const by = this.y - Math.sin(this.angle2) * len * 0.4;
      // 光晕
      this.gfx.fillStyle(0x6d4c41, 0.3);
      this.gfx.fillCircle(this.x, this.y, 12);
      // 刀锋主体
      this.gfx.lineStyle(6, COLORS.BLACK, 1);
      this.gfx.lineBetween(bx, by, tx, ty);
      this.gfx.lineStyle(2, 0x8d6e63, 0.8);
      this.gfx.lineBetween(bx, by, tx, ty);
      // 刀尖高光
      this.gfx.fillStyle(COLORS.WHITE, 0.6);
      this.gfx.fillCircle(tx, ty, 2);
    } else if (this.isWaterFan) {
      // 掠尘听影羽扇：蓝色弧形弹幕
      const pulse = 1 + Math.sin(this.flightTime * 12) * 0.2;
      this.gfx.fillStyle(COLORS.INFO, 0.3);
      this.gfx.fillCircle(this.x, this.y, 16 * pulse);
      this.gfx.fillStyle(COLORS.INFO, 0.7);
      this.gfx.fillCircle(this.x, this.y, 10 * pulse);
      // 弧形拖尾
      const trailLen = 20;
      const tx = this.x - Math.cos(this.angle2) * trailLen;
      const ty = this.y - Math.sin(this.angle2) * trailLen;
      this.gfx.lineStyle(4, COLORS.INFO, 0.6);
      this.gfx.lineBetween(this.x, this.y, tx, ty);
      this.gfx.lineStyle(2, COLORS.WHITE, 0.4);
      this.gfx.lineBetween(this.x, this.y, tx, ty);
    } else if (this.isFeather) {
      // 冷羽：一根细长羽矢 + 尾羽开叉 + 金色羽轴
      const cosA = Math.cos(this.angle2);
      const sinA = Math.sin(this.angle2);
      const tipX = this.x + cosA * 20;
      const tipY = this.y + sinA * 20;
      const tailX = this.x - cosA * 14;
      const tailY = this.y - sinA * 14;
      const nx = -sinA;
      const ny = cosA;
      // 拖尾
      this.gfx.lineStyle(6, COLORS.ELEMENT_METAL, 0.16);
      this.gfx.lineBetween(tailX - cosA * 22, tailY - sinA * 22, this.x, this.y);
      // 尾羽：两片不对称的小三角
      this.gfx.fillStyle(COLORS.ELEMENT_METAL, 0.95);
      this.gfx.fillTriangle(
        tailX + nx * 7, tailY + ny * 7,
        tailX - cosA * 9, tailY - sinA * 9,
        tailX - nx * 2, tailY - ny * 2,
      );
      this.gfx.fillTriangle(
        tailX - nx * 7, tailY - ny * 7,
        tailX - cosA * 9, tailY - sinA * 9,
        tailX + nx * 2, tailY + ny * 2,
      );
      // 羽轴
      this.gfx.lineStyle(2.4, 0xfff3c4, 0.95);
      this.gfx.lineBetween(tailX, tailY, tipX, tipY);
      // 羽尖高光
      this.gfx.fillStyle(COLORS.WHITE, 0.85);
      this.gfx.fillCircle(tipX, tipY, 2);
    } else if (this.isIceNeedle) {
      // 定身寒针：细长冰针 + 冷雾拖尾
      const cosA = Math.cos(this.angle2);
      const sinA = Math.sin(this.angle2);
      const tipX = this.x + cosA * 26;
      const tipY = this.y + sinA * 26;
      const tailX = this.x - cosA * 16;
      const tailY = this.y - sinA * 16;
      // 拖尾：远端更淡更宽，近端收窄
      this.gfx.lineStyle(7, COLORS.INFO, 0.14);
      this.gfx.lineBetween(tailX - cosA * 20, tailY - sinA * 20, this.x, this.y);
      this.gfx.lineStyle(3, COLORS.INFO, 0.4);
      this.gfx.lineBetween(tailX, tailY, this.x, this.y);
      // 针身
      this.gfx.lineStyle(3, COLORS.WHITE, 0.95);
      this.gfx.lineBetween(tailX, tailY, tipX, tipY);
      this.gfx.lineStyle(1, COLORS.INFO, 1);
      this.gfx.lineBetween(tailX, tailY, tipX, tipY);
      // 针尖
      this.gfx.fillStyle(COLORS.WHITE, 1);
      this.gfx.fillCircle(tipX, tipY, 2.2);
      // 针身两侧的冰晶碎点（固定偏移，避免每帧乱跳）
      this.gfx.fillStyle(COLORS.INFO, 0.7);
      for (let i = 0; i < 3; i++) {
        const t = 0.25 + i * 0.25;
        const bx = this.x + cosA * (26 * t) - sinA * (4 + (i % 2) * 2);
        const by = this.y + sinA * (26 * t) + cosA * (4 + (i % 2) * 2);
        this.gfx.fillCircle(bx, by, 1.4);
      }
    } else if (this.isFireballVisual) {
      // 火焰漩涡弹：翻滚的三瓣外焰 + 明亮火核
      const pulse = 1 + Math.sin(this.flightTime * 18) * 0.12;
      const r = 22 * pulse;
      const rot = this.flightTime * 6;
      this.gfx.fillStyle(ELEMENT_COLORS.fire, 0.3);
      for (let i = 0; i < 3; i++) {
        const a = rot + (i / 3) * Math.PI * 2;
        this.gfx.fillCircle(this.x + Math.cos(a) * r * 0.55, this.y + Math.sin(a) * r * 0.55, r * 0.62);
      }
      this.gfx.fillStyle(ELEMENT_COLORS.fire, 0.85);
      this.gfx.fillCircle(this.x, this.y, r * 0.62);
      this.gfx.fillStyle(COLORS.LIGHTNING, 0.9);
      this.gfx.fillCircle(this.x, this.y, r * 0.34);
      this.gfx.fillStyle(COLORS.WHITE, 1);
      this.gfx.fillCircle(this.x, this.y, r * 0.16);
    } else if (this.isBouncingSword) {
      // 回旋炎波：旋转的三瓣火轮 + 白热核 + 火星拖尾。
      // 用旋转而不是沿飞行方向画剑身 —— 它每 0.3 秒就可能改一次方向，
      // 画成"剑尖朝前"会读成抽搐。
      const rot = this.flightTime * 17;
      const cosA = Math.cos(this.angle2);
      const sinA = Math.sin(this.angle2);
      // 外焰：一圈低透明度的火光，把弹体从宣纸底上"烘"出来
      this.gfx.fillStyle(ELEMENT_COLORS.fire, 0.14);
      this.gfx.fillCircle(this.x, this.y, 22);
      this.gfx.fillStyle(0xffb74d, 0.22);
      this.gfx.fillCircle(this.x, this.y, 15);
      // 火星拖尾：沿飞行反方向掉三粒，横向随旋转摆动（读得出"在烧"）
      for (let i = 0; i < 3; i++) {
        const t = 0.4 + i * 0.28;
        const wob = Math.sin(this.flightTime * 14 + i * 2.1) * 4;
        this.gfx.fillStyle(i === 0 ? 0xffd54f : ELEMENT_COLORS.fire, 0.5 - i * 0.12);
        this.gfx.fillCircle(
          this.x - cosA * 24 * t - sinA * wob,
          this.y - sinA * 24 * t + cosA * wob,
          3.2 - i * 0.7,
        );
      }
      // 三瓣焰舌：外层暗红打厚度，内层亮橙提亮度（都走不透明填充）
      // 长度做轻微脉动、根部加一个小圆把三瓣连成火盘 —— 三根等长三角形会读成「橙色三叉星」
      this.gfx.fillStyle(0xd84315, 0.9);
      this.gfx.fillCircle(this.x, this.y, 9);
      for (let i = 0; i < 3; i++) {
        const a = rot + (i / 3) * Math.PI * 2;
        const reach = 17 + Math.sin(this.flightTime * 10 + i * 2.1) * 2.5;
        const bx = this.x + Math.cos(a) * 4;
        const by = this.y + Math.sin(a) * 4;
        const nx = -Math.sin(a) * 5;
        const ny = Math.cos(a) * 5;
        this.gfx.fillStyle(0xd84315, 0.95);
        this.gfx.fillTriangle(
          this.x + Math.cos(a) * reach, this.y + Math.sin(a) * reach,
          bx + nx, by + ny, bx - nx, by - ny,
        );
        this.gfx.fillStyle(0xffa726, 0.95);
        this.gfx.fillTriangle(
          this.x + Math.cos(a) * (reach - 2), this.y + Math.sin(a) * (reach - 2),
          bx + nx * 0.55, by + ny * 0.55, bx - nx * 0.55, by - ny * 0.55,
        );
      }
      // 内焰 + 白热核
      this.gfx.fillStyle(0xffb74d, 0.9);
      this.gfx.fillCircle(this.x, this.y, 7);
      this.gfx.fillStyle(0xfff3c4, 0.95);
      this.gfx.fillCircle(this.x, this.y, 4.5);
      this.gfx.fillStyle(COLORS.WHITE, 1);
      this.gfx.fillCircle(this.x, this.y, 2.2);
    } else if (this.isVolleyBlade) {
      // 千机飞刃：双叶十字飞刃 + 金色中轴 + 风痕拖尾。
      // 为什么不复用默认宝剑：3 秒一轮、每轮 3~10 枚齐射，细剑身在怪潮里
      // 会和庚金剑气糊成一片，玩家读不出「这一波飞出来几枚」。这里给它
      // **更宽的中段（±5）+ 两片横翼（±13）**，横向投影是普通飞剑的三倍。
      const cosA = Math.cos(this.angle2);
      const sinA = Math.sin(this.angle2);
      const nx = -sinA;
      const ny = cosA;

      // 风痕：远端更淡更宽，近端收窄（1100 px/s 的弹体靠它读速度）
      this.gfx.lineStyle(7, COLORS.ELEMENT_METAL, 0.12);
      this.gfx.lineBetween(
        this.x - cosA * 46, this.y - sinA * 46,
        this.x - cosA * 10, this.y - sinA * 10,
      );
      this.gfx.lineStyle(2.5, COLORS.ELEMENT_METAL, 0.32);
      this.gfx.lineBetween(
        this.x - cosA * 30, this.y - sinA * 30,
        this.x - cosA * 8, this.y - sinA * 8,
      );

      // 剑身：先描墨线再填亮色（浅色主体必须有一条墨线，否则在宣纸底上融掉）
      const tipX = this.x + cosA * 22;
      const tipY = this.y + sinA * 22;
      const baseX = this.x - cosA * 13;
      const baseY = this.y - sinA * 13;
      const shoulderX = this.x + cosA * 3;
      const shoulderY = this.y + sinA * 3;
      for (const s of [1, -1]) {
        this.gfx.fillStyle(COLORS.BLACK, 0.85);
        this.gfx.fillTriangle(
          tipX, tipY,
          shoulderX + nx * 6.5 * s, shoulderY + ny * 6.5 * s,
          baseX, baseY,
        );
        this.gfx.fillStyle(COLORS.ENEMY_RABBIT, 1);
        this.gfx.fillTriangle(
          tipX, tipY,
          shoulderX + nx * 5 * s, shoulderY + ny * 5 * s,
          baseX + cosA * 1.5, baseY + sinA * 1.5,
        );
      }
      // 中脊高光
      this.gfx.lineStyle(1.6, COLORS.WHITE, 0.92);
      this.gfx.lineBetween(baseX, baseY, tipX, tipY);

      // 横翼：左右各一片短刃，飞行中轻微开合（读的是「十字」而不是「一根」）
      const flap = Math.sin(this.flightTime * 26) * 1.2;
      for (const s of [1, -1]) {
        const outX = this.x + nx * s * (13 + flap);
        const outY = this.y + ny * s * (13 + flap);
        this.gfx.fillStyle(COLORS.BLACK, 0.8);
        this.gfx.fillTriangle(
          this.x + cosA * 5, this.y + sinA * 5,
          this.x - cosA * 6, this.y - sinA * 6,
          outX + nx * s * 1.5, outY + ny * s * 1.5,
        );
        this.gfx.fillStyle(COLORS.ENEMY_RABBIT, 0.95);
        this.gfx.fillTriangle(
          this.x + cosA * 4, this.y + sinA * 4,
          this.x - cosA * 5, this.y - sinA * 5,
          outX, outY,
        );
      }

      // 金心 + 高光：整枚飞刃的视觉重心
      this.gfx.fillStyle(COLORS.TEXT_GOLD, 1);
      this.gfx.fillCircle(this.x, this.y, 3.2);
      this.gfx.fillStyle(COLORS.WHITE, 1);
      this.gfx.fillCircle(this.x + cosA * 1.2, this.y + sinA * 1.2, 1.4);
    } else if (this.isJadeBlade) {
      // 青玉飞剑（剑灵随行）：叶形淡青剑身 + 玉色剑格 + 叶脉拖尾。
      // 默认宝剑是银白身 + 金剑格，与青碧剑灵对不上；这里连轮廓一起换成墨绿，
      // 淡青主体压在宣纸底 `#ded5c2` 上才不会融进背景。
      const cosA = Math.cos(this.angle2);
      const sinA = Math.sin(this.angle2);
      const nx = -sinA;
      const ny = cosA;
      const tipX = this.x + cosA * 20;
      const tipY = this.y + sinA * 20;
      const baseX = this.x - cosA * 11;
      const baseY = this.y - sinA * 11;
      const midX = this.x + cosA * 4;
      const midY = this.y + sinA * 4;

      // 叶脉拖尾
      this.gfx.lineStyle(6, ELEMENT_COLORS.wood, 0.14);
      this.gfx.lineBetween(
        this.x - cosA * 34, this.y - sinA * 34,
        this.x - cosA * 6, this.y - sinA * 6,
      );
      this.gfx.lineStyle(2.4, 0xb9f0a8, 0.5);
      this.gfx.lineBetween(
        this.x - cosA * 22, this.y - sinA * 22,
        this.x - cosA * 6, this.y - sinA * 6,
      );

      // 剑身：叶形（中段最宽，向两端收成尖）。先墨绿打底当轮廓，再压淡青
      for (const s of [1, -1]) {
        this.gfx.fillStyle(0x2f6b3a, 0.9);
        this.gfx.fillTriangle(tipX, tipY, midX + nx * 6 * s, midY + ny * 6 * s, baseX, baseY);
      }
      for (const s of [1, -1]) {
        this.gfx.fillStyle(0xdff3c6, 1);
        this.gfx.fillTriangle(tipX, tipY, midX + nx * 4.4 * s, midY + ny * 4.4 * s, baseX, baseY);
      }
      // 中脊
      this.gfx.lineStyle(1.4, 0xf3ffe4, 0.95);
      this.gfx.lineBetween(baseX, baseY, tipX, tipY);
      // 剑格：青玉短条
      this.gfx.lineStyle(3, 0x8fd694, 1);
      this.gfx.lineBetween(
        baseX + nx * 6, baseY + ny * 6,
        baseX - nx * 6, baseY - ny * 6,
      );
      // 剑尖一点灵光
      this.gfx.fillStyle(COLORS.WHITE, 0.9);
      this.gfx.fillCircle(tipX - cosA * 2, tipY - sinA * 2, 1.8);
    } else if (this.isMetalSpear) {
      // 金行神使副攻击：白色小长枪。
      // 与主飞剑刻意分开画：主剑是银白大剑 + 金格，这对枪要读成「细、快、成对」，
      // 所以枪身只有主剑的三分之一宽，没有剑格与剑首，只有一段短缨。
      // 白色主体在宣纸底 `#ded5c2` 上会融掉 —— 先描一道低饱和墨线再压白色。
      const cosA = Math.cos(this.angle2);
      const sinA = Math.sin(this.angle2);
      const nx = -sinA;
      const ny = cosA;
      const tipX = this.x + cosA * 26;
      const tipY = this.y + sinA * 26;
      const buttX = this.x - cosA * 12;
      const buttY = this.y - sinA * 12;
      const shoulderX = this.x + cosA * 10;
      const shoulderY = this.y + sinA * 10;
      // 风痕：远端更淡更宽
      this.gfx.lineStyle(4, COLORS.WHITE, 0.1);
      this.gfx.lineBetween(
        this.x - cosA * 40, this.y - sinA * 40,
        this.x - cosA * 4, this.y - sinA * 4,
      );
      // 墨线打底
      this.gfx.lineStyle(5.2, 0x37474f, 0.5);
      this.gfx.lineBetween(buttX, buttY, shoulderX, shoulderY);
      // 枪杆
      this.gfx.lineStyle(3, COLORS.WHITE, 1);
      this.gfx.lineBetween(buttX, buttY, shoulderX, shoulderY);
      // 枪尖：细长三角（外层墨线 + 内层白）
      this.gfx.fillStyle(0x37474f, 0.55);
      this.gfx.fillTriangle(
        tipX + cosA * 1.6, tipY + sinA * 1.6,
        shoulderX + nx * 4.8, shoulderY + ny * 4.8,
        shoulderX - nx * 4.8, shoulderY - ny * 4.8,
      );
      this.gfx.fillStyle(COLORS.WHITE, 1);
      this.gfx.fillTriangle(
        tipX, tipY,
        shoulderX + nx * 3.6, shoulderY + ny * 3.6,
        shoulderX - nx * 3.6, shoulderY - ny * 3.6,
      );
      // 枪尾短缨：两片小白羽反向张开（读作「枪」而不是「针」）
      this.gfx.fillStyle(COLORS.WHITE, 0.8);
      this.gfx.fillTriangle(
        buttX, buttY,
        buttX - cosA * 8 + nx * 4, buttY - sinA * 8 + ny * 4,
        buttX + nx * 1.4, buttY + ny * 1.4,
      );
      this.gfx.fillTriangle(
        buttX, buttY,
        buttX - cosA * 8 - nx * 4, buttY - sinA * 8 - ny * 4,
        buttX - nx * 1.4, buttY - ny * 1.4,
      );
    } else if (isPillar) {
      // 石柱：旋转的岩石块（视觉大小与碰撞体48一致）
      const rot = this.flightTime * 8;
      this.gfx.fillStyle(color, 0.3);
      this.gfx.fillCircle(this.x, this.y, 48);  // 光晕与碰撞体一致
      this.gfx.fillStyle(color, 0.6);
      this.gfx.fillCircle(this.x, this.y, 36);
      this.gfx.fillStyle(color, 1);
      for (let i = 0; i < 6; i++) {
        const a = rot + (i / 6) * Math.PI * 2;
        this.gfx.fillCircle(this.x + Math.cos(a) * 16, this.y + Math.sin(a) * 16, 14);
      }
      this.gfx.fillStyle(0x6d4c41, 1);
      this.gfx.fillCircle(this.x, this.y, 12);
      this.gfx.fillStyle(0x8d6e63, 0.8);
      this.gfx.fillCircle(this.x - 5, this.y - 4, 6);
      this.gfx.fillCircle(this.x + 6, this.y + 3, 5);
    } else {
      // 默认：中式宝剑形状
      const isBigSword = this.isBigSword;
      const swordColor = this.swordColor ?? color;  // 万剑归宗彩色飞剑
      const scale = isBigSword ? 3 : 1;
      const ang = this.angle2;
      const cosA = Math.cos(ang), sinA = Math.sin(ang);
      // 剑尖方向（前方）
      const tipX = this.x + cosA * 18 * scale;
      const tipY = this.y + sinA * 18 * scale;
      // 剑柄方向（后方）
      const hiltX = this.x - cosA * 12 * scale;
      const hiltY = this.y - sinA * 12 * scale;
      // 剑身（银白色长条，从剑柄到剑尖）
      this.gfx.lineStyle(5 * scale, COLORS.ENEMY_RABBIT, 1);
      this.gfx.lineBetween(hiltX, hiltY, tipX, tipY);
      // 剑刃高光（中间细线）
      this.gfx.lineStyle(2 * scale, COLORS.WHITE, 1);
      this.gfx.lineBetween(hiltX, hiltY, tipX, tipY);
      // 剑尖（三角形）
      this.gfx.fillStyle(COLORS.WHITE, 1);
      this.gfx.beginPath();
      this.gfx.moveTo(tipX, tipY);
      this.gfx.lineTo(tipX - cosA * 6 * scale + sinA * 3 * scale, tipY - sinA * 6 * scale - cosA * 3 * scale);
      this.gfx.lineTo(tipX - cosA * 6 * scale - sinA * 3 * scale, tipY - sinA * 6 * scale + cosA * 3 * scale);
      this.gfx.closePath();
      this.gfx.fillPath();
      // 剑格（护手，金色横条）
      const guardX = this.x - cosA * 2 * scale;
      const guardY = this.y - sinA * 2 * scale;
      this.gfx.lineStyle(3 * scale, COLORS.TEXT_GOLD, 1);
      this.gfx.lineBetween(guardX + sinA * 6 * scale, guardY - cosA * 6 * scale, guardX - sinA * 6 * scale, guardY + cosA * 6 * scale);
      // 剑柄（棕色）
      this.gfx.lineStyle(3 * scale, 0x8d6e63, 1);
      this.gfx.lineBetween(guardX, guardY, hiltX, hiltY);
      // 剑首（金色圆球）
      this.gfx.fillStyle(COLORS.TEXT_GOLD, 1);
      this.gfx.fillCircle(hiltX, hiltY, 3 * scale);
    }
  }

  destroy(fromScene?: boolean): void {
    this.aura.destroy();
    this.gfx.destroy();
    super.destroy(fromScene);
  }
}
