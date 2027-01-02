/**
 * 玩家 - 穿越者老雷
 * 能力：磁场转动（放电 + 磁场领域 + 肉身强化）
 * 自动攻击最近敌人，移动靠键盘/摇杆
 * 五行法术：解锁后周期自动触发
 */
import Phaser from 'phaser';
import { COLORS } from '../utils/colors';
import { PlayerStats, SpellDef, getSpellInterval, getSpellDamage, getSpellRange } from '../systems/UpgradeSystem';
import {
  levelDamageScale, chainDamageOf, arcDamageOf, basicAttackDamageOf, PLAYER_LEVEL_REGEN_GROWTH, magneticBurstMul,
} from '../systems/PlayerGrowth';
import { rollCritMultiplier } from '../systems/CritSystem';
import { DefenseSystem, IDefensible } from '../systems/DefenseSystem';
import {
  DebuffSystem, IDebuffable, RUST_DEBUFF, tearRegenRatio, DebuffType,
  BurnStack, addBurnStack, tickBurnStacks, burnTotalDps, burnLongestRemaining,
  burnDominantSource,
} from '../systems/DebuffSystem';
import { DamageOrigin, UNKNOWN_ORIGIN } from '../systems/DeathRecord';
import {
  planSpell, MAIN_SPELL_TUNING, getTriggerCooldown, getDeflectCooldown,
  findDeflectSpell,
  SelfSpellEffect, SpellPoint, SpellTrigger,
} from '../systems/SpellRuntime';
import { FROST_TRAIL, EVOLVED, SHIELD_REFLECT, PLAYER_BODY_RADIUS } from '../systems/SpellConstants';

import { WORLD_DEPTH } from '../utils/depth';
import { LIVELY_TUNING, dampedHitImpulse } from './LivelyMotion';
import {
  PLAYER_FOOT_OFFSET,
  PLAYER_WALK_FRAMES,
  playerFrameTexture,
  playerShadowTexture,
  playerMagicBellTexture,
  playerBaguaMirrorTexture,
  playerTaijiFishTexture,
} from './PlayerArt';

const TAU = Math.PI * 2;

/** 坚震甲胄：土行护盾上限（占最大生命比例） */
export const EARTH_SHIELD_MAX_HP_RATIO = 1.2;

export class Player extends Phaser.Physics.Arcade.Sprite {
  public stats: PlayerStats;
  /**
   * 当前境界等级（由 GameScene 在创建与升级时写入）。
   * 只影响「放电」的基础伤害成长，见 systems/PlayerGrowth.ts。
   */
  public level = 1;
  public hp: number;
  /** 法宝提供的移速加成（由 GameScene 在装备变化时写入） */
  public treasureMoveSpeedBonus = 0;
  /** 法宝提供的每秒生命恢复加成 */
  public treasureHpRegenBonus = 0;
  /** 法宝提供的五行减伤（镇岳神石），与升级卡乘算叠乘，见 elementReductionTotal */
  public treasureElementReductionBonus = 0;
  /** 法宝提供的普攻雷弹倍率（由 GameScene 在装备变化时写入，初始 1） */
  public treasureBasicAttackDamageMul = 1;
  /**
   * 凡品「渡厄·忘川」的临时护盾（当前值 / 上限）。
   *
   * 与土行护盾（按生命上限、破碎后恢复）不同：它是**固定值（v1.1.4 起 150 点）、
   * 每 15 秒回满**的一次性资源，且归零就意味着法宝碎裂（由 GameScene 处理）。
   * 上限由 GameScene 按「已装备的忘川件数」写入 —— 两件就是 400，
   * 一件碎掉时上限跟着掉，不会凭空留下护盾。
   */
  public voidShield = 0;
  private voidShieldMax = 0;

  // ===== 锈蚀（水行神使散弹附加）=====
  // 这些字段原先全部通过 (this as any) 动态挂载，外部无法类型检查，
  // 也正是因为分散在多处，才出现了「只清了一部分」的漏项（见 clearRust 注释）。

  /** 锈蚀层数（≤10）；undefined 表示当前未中锈蚀 */
  public rustStacks?: number;
  /** 锈蚀剩余时间（秒）；undefined 表示未中锈蚀 */
  public rustTimer?: number;
  /** 锈蚀造成的移速乘子（每层 -8%）。必须与 rustTimer 同步复位 */
  public rustSlowMul = 1.0;
  /** 攻击计时器（秒） */
  private attackTimer = 0;
  /** 残影寒潭：距下一块冰面的剩余时间（秒） */
  private frostStepTimer = 0;
  /** 残影寒潭·护命：当前是否生效（静止获得；进化后常驻） */
  public frostWardActive = false;
  /** 残影寒潭·护命：当前叠加层数（每帧随法术状态刷新） */
  public frostWardStacks = 0;
  /** 磁暴计时器（秒） */
  private stormTimer = 0;
  /** 受伤无敌时间 */
  private invuln = 0;
  /**
   * 濒死插队（剑灵随行进化：献祭一只剑灵回血）。
   *
   * 由场景注册，入参是「这一发还差多少血才打不死人」，返回实际补进来的血量。
   * 调用点在扣血**之前** —— 这是整件事的关键：等到帧末再查「血量低于 10%」时，
   * 玩家已经 hp<=0 被判死，献祭只能算「死后回血」，救不了人。
   */
  public onLethalRescue?: (need: number) => number;
  /** 磁场护盾冷却 */
  private shieldCooldown = 0;
  /** 是否处于护盾状态 */
  public shieldActive = false;
  private shieldTimer = 0;
  /** 五行法术计时器（按 spell.id 索引） */
  private spellTimers: Record<string, number> = {};
  /** 最近目标缓存：事件型法术（onHit/onDamaged/onKill）没有 update 入参，用它取靶 */
  private lastNearest: Phaser.Math.Vector2 | null = null;
  /** 事件型法术的内置冷却（按 spell.id），见 SpellRuntime.getTriggerCooldown */
  private triggerCooldowns: Record<string, number> = {};
  /** 触发深度：防止事件型法术造成伤害后再次触发自己，形成无限连锁 */
  private triggerDepth = 0;
  /** 进化（罡气反震）：累计的生命损失（每满 5% 最大生命自动反震一次） */
  private counterHpLossAcc = 0;
  /** 进化（罡气反震）：自动反震的重入守卫（反击的伤害结算里不该再攒一次） */
  private counterBursting = false;
  /** 木行加速 buff 计时 */
  private woodBuffTimer = 0;
  /** 木行加速倍率 */
  private woodSpeedMul = 1.0;
  /**
   * 固定移速状态（绿日光阴）：
   * 生效期间移动速度**直接等于** `fixedSpeedValue`，不吃木行加速 / 减速 / 锈蚀。
   * 与 `woodSpeedMul` 分开是必须的 —— 后者是乘算倍率，会被减速乘掉，
   * 而「固定 300」的语义是覆盖，不是叠加。
   */
  private fixedSpeedTimer = 0;
  private fixedSpeedValue = 0;
  /** 绿日光阴加速期间移动留影：累计距离 */
  private shadowDistAccum = 0;
  private shadowLastX = 0;
  private shadowLastY = 0;
  /**
   * 燃烧状态：**分层独立**（层上限见 `BURN_DEBUFF.maxStacks`）。
   * 每层记自己的 dps 与剩余时间，互不覆盖 —— 不同来源、不同时长同时生效，
   * 逐层推进、逐层移除。原先用单一 burnDps/burnTimer 取 max，
   * 结果「妖蝠 5%/s × 2s」会被「神使 3 倍 × 5s」整层吃掉，小火等于白挂。
   */
  private burnStacks: BurnStack[] = [];
  /**
   * 当前燃烧总 dps（派生值，UI / 光环只读）。
   *
   * 这里返回的是**减伤后**的数值：燃烧是火行伤害，五行减伤对它同样生效
   * （见 `update` 里的结算）。显示层若直接读原始 dps，就会比实际掉血高一截。
   */
  public get burnDps(): number {
    return burnTotalDps(this.burnStacks) * this.burnTakenMul;
  }
  /** 燃烧的受击倍率：唯一的减伤口径，结算与展示共用 */
  private get burnTakenMul(): number {
    return Math.max(0, 1 - this.elementReductionTotal);
  }
  /** 燃烧剩余时间取**最晚到期的一层**（派生值，只用于「是否燃烧」与倒计时显示） */
  public get burnTimer(): number {
    return burnLongestRemaining(this.burnStacks);
  }
  /** 燃烧层数（HUD 显示 xN） */
  public get burnStackCount(): number {
    return this.burnStacks.length;
  }
  /** 土行护盾（商店法术）：抵消伤害+反弹 */
  public earthShield = 0;       // 当前护盾值
  public earthShieldMax = 0;    // 护盾上限
  /**
   * 火焰护盾（焚血符进化）：把焚血符造成的实际伤害折成的临时护盾。
   * 上限是面板伤害 × 6（v1.1.5 起，原为最大生命 80%），10 秒内烧尽 —— 它是「这一发打出去多少」的即时回馈，
   * 不是可以攒起来慢慢用的第二条命。
   */
  public fireShield = 0;
  public fireShieldTimer = 0;
  public fireShieldMax = 0;
  /**
   * 魔免（巨门化暗进化）：期间不接受任何**新**的 debuff，已有 debuff 的效果暂停。
   * 状态与计时照常保留、推进，不是净化；直接伤害与特殊扣血不归魔免拦截。
   */
  public magicImmuneTimer = 0;
  /**
   * 魔免（巨门化暗进化）的第二格：**命中神使 / 神之手**换来的 0.75 秒。
   *
   * 与击杀池分开存，是因为两者的叠加规则不同：击杀可以一直累到 4 秒上限，
   * 而这一格**只存在一层**（连打三名神使也只有 0.75 秒，绝不累成 2.25 秒）。
   * 生效时间取两者的并集 —— 击杀攒的 3 秒不会被一次命中"压回" 0.75 秒，
   * 命中给的 0.75 秒也不会把击杀池续上。
   */
  public darkHitImmuneTimer = 0;
  /** 坚震甲胄进化后的额外防御（护盾存在期间才生效） */
  private shieldDefenseBonus = 0;
  /** 坚震甲胄进化后的额外五行减伤（护盾存在期间才生效，与其它来源乘算） */
  private shieldElementReduction = 0;
  private earthShieldCooldown = 0;  // 护盾破碎后冷却
  /** 护盾破碎后恢复所需秒数：取自 spell.duration，不再写死 5 秒 */
  private earthShieldRecoverTime = 5;
  /** 禁疗状态（神之手金行攻击） */
  public healBlockTimer = 0;
  /** 中毒状态（弟子金行符箓，每秒最大生命3%） */
  public poisonTimer = 0;
  public poisonDpsRatio = 0;
  /** 中毒的施加者（毒只有一条状态，取最近一次施加；击杀记录归因用） */
  private poisonSource?: DamageOrigin;

  /**
   * 致命一击的来源与实际落地伤害。
   *
   * 在生命归零那一刻登记，**只记第一次**：同一帧里后续的伤害入口不该把
   * 「谁打死的老雷」改掉。数值是已过减伤 / 防御 / 护盾的落地值，
   * 与局内伤害统计同一口径。
   */
  public lethal: { source: DamageOrigin; damage: number } | null = null;

  /** 行走/待机动画相位 */
  private animPhase = 0;
  /** 本帧是否在移动（驱动动画幅度） */
  private animMoving = false;

  /** 本体（烘焙纹理，替代原先每帧约 40 次 fillRect） */
  private bodyArt: Phaser.GameObjects.Image;
  /** 本体墨线外描边底衬（同纹理 tintFill 放大，跟随 bodyArt 位置/形变，不碰物理圈） */
  private bodyRim: Phaser.GameObjects.Image;
  /** 脚下软投影（不随身体呼吸上下浮动） */
  private shadow: Phaser.GameObjects.Image;
  /** 当前纹理 key / 闪白状态，避免每帧重复设置 */
  private lastBodyTex = '';
  private bodyFlashing = false;
  /** 上次设置过的影子缩放，避免每帧写 scale */
  private shadowScale = 1;
  /** 当前减益色调（由 DebuffAura 写入，null = 无） */
  private debuffTint: number | null = null;

  /** 坚震甲胄：反弹动画的剩余冷却（秒）。伤害照常结算，只限制视觉，防止贴身时白光刷屏 */
  private shieldReflectFxCd = 0;

  /** 视觉元素 */
  private auraGfx: Phaser.GameObjects.Graphics;
  /** glowGfx 是否留有上一帧命令（没有土盾时不需要每帧 clear 一个空的 Graphics） */
  private glowDirty = false;
  /** 磁场环自转角（秒） */
  private auraSpin = 0;
  private glowGfx: Phaser.GameObjects.Graphics;
  private shieldGfx: Phaser.GameObjects.Arc;
  /** 魔免期间的淡金色金钟罩（透明底烘焙贴图，随本体呼吸） */
  private magicBellArt: Phaser.GameObjects.Image;
  /** 护盾特效：身上数值护盾（土行/忘川/火盾）总和大于 0 时，在玩家背后显示半透明八卦镜 */
  private shieldBaguaArt: Phaser.GameObjects.Image;
  private shieldBaguaAlpha = 0;
  private shieldBaguaTime = 0;
  /** 受击挤压与视觉后撤计时（只写 bodyArt，不碰物理圈和逻辑坐标） */
  private hitSquashTimer = 0;
  private hitPushTimer = 0;
  private hitPushDirX = 0;
  private hitPushDirY = -1;

  /** 化镜为刃冷却就绪：一白一黑两条分开的阴阳鱼环绕玩家游动 */
  private yinFishWhite: Phaser.GameObjects.Image;
  private yinFishBlack: Phaser.GameObjects.Image;
  private yinFishAlpha = 0;
  private yinFishAngle = 0;

  constructor(scene: Phaser.Scene, x: number, y: number, stats: PlayerStats) {
    // 使用一个隐藏的 1x1 纹理作为 sprite 基底，实际用 Graphics 绘制
    super(scene, x, y, 'player_body');
    scene.add.existing(this);
    scene.physics.add.existing(this);
    this.setCircle(
      PLAYER_BODY_RADIUS,
      0.5 - PLAYER_BODY_RADIUS,
      0.5 - PLAYER_BODY_RADIUS,
    );
    this.setCollideWorldBounds(true);

    this.stats = stats;
    this.hp = stats.maxHp;
    this.defense.defense = 2;  // 初始防御2

    // 脚下软投影：先于光环创建，压在光环之下，让角色"踩"在纸面上
    this.shadow = scene.add.image(x, y + PLAYER_FOOT_OFFSET, playerShadowTexture(scene))
      .setDepth(WORLD_DEPTH.GROUND_AURA - 0.2);

    // 磁场领域：贴地椭圆双环（只画线不填充，见 drawAura）
    this.auraGfx = scene.add.graphics();
    this.auraGfx.setDepth(WORLD_DEPTH.GROUND_AURA);

    // 墨线外描边底衬：置于本体下一层、普通敌人 UI 之上，让黑衣角色在暗场与场域线里也有干净轮廓
    this.bodyRim = scene.add.image(x, y, playerFrameTexture(scene, -1))
      .setDepth(WORLD_DEPTH.PLAYER - 0.05)
      .setTintFill(0x140f0a)
      .setAlpha(0.88);

    // 本体：6 帧行走 + 2 帧待机（64×64 画布，显示 1:1，本体约 34×46）
    this.bodyArt = scene.add.image(x, y, playerFrameTexture(scene, -1));
    this.bodyArt.setDepth(WORLD_DEPTH.PLAYER);
    this.lastBodyTex = this.bodyArt.texture.key;

    // 发光层
    this.glowGfx = scene.add.graphics();
    this.glowGfx.setDepth(WORLD_DEPTH.PLAYER_GLOW);

    // 护盾
    this.shieldGfx = scene.add.circle(x, y, 22, COLORS.WHITE, 0)
      .setStrokeStyle(2, COLORS.MAGNETIC_GLOW, 0);
    this.shieldGfx.setDepth(WORLD_DEPTH.STRUCTURE);

    // 魔免金钟罩：罩在本体之上（半透明不会遮挡人物），默认隐藏
    this.magicBellArt = scene.add.image(x, y, playerMagicBellTexture(scene))
      .setDepth(WORLD_DEPTH.PLAYER + 0.5)
      .setVisible(false);

    // 护盾八卦镜：层级在角色本体（bodyArt 位于 PLAYER）之下、地面光环之上，真正「在玩家背后」
    this.shieldBaguaArt = scene.add.image(x, y, playerBaguaMirrorTexture(scene))
      .setDepth(WORLD_DEPTH.PLAYER - 0.15)
      .setAlpha(0)
      .setVisible(false);

    // 化镜为刃黑白双鱼：环绕在角色周围游动，初始透明隐藏
    this.yinFishWhite = scene.add.image(x, y, playerTaijiFishTexture(scene, false))
      .setDepth(WORLD_DEPTH.PLAYER + 0.15)
      .setAlpha(0)
      .setVisible(false);
    this.yinFishBlack = scene.add.image(x, y, playerTaijiFishTexture(scene, true))
      .setDepth(WORLD_DEPTH.PLAYER + 0.16)
      .setAlpha(0)
      .setVisible(false);

    this.setDepth(WORLD_DEPTH.PLAYER);
  }

  /** 每帧更新 */
  update(dt: number, moveX: number, moveY: number, nearestEnemy: Phaser.Math.Vector2 | null): void {
    this.lastNearest = nearestEnemy;
    // 行走动画相位：移动时按步频推进，静止时缓慢呼吸
    this.animMoving = moveX * moveX + moveY * moveY > 0.02;
    this.animPhase = (this.animPhase + dt * (this.animMoving ? 8.4 : 2.2)) % (Math.PI * 2);

    // 坚震甲胄：反弹动画冷却。走 dt 而不是 Date.now —— 暂停时它应该一起停，
    // 否则「暂停回来冷却已经好了」会让这个指示器说谎。
    if (this.shieldReflectFxCd > 0) {
      this.shieldReflectFxCd = Math.max(0, this.shieldReflectFxCd - dt);
    }

    // 木行加速 buff 衰减
    if (this.woodBuffTimer > 0) {
      this.woodBuffTimer -= dt;
      if (this.woodBuffTimer <= 0) this.woodSpeedMul = 1.0;
    }
    // 固定移速状态衰减（绿日光阴）
    if (this.fixedSpeedTimer > 0) this.fixedSpeedTimer -= dt;

    // 加速期间移动留影：木行加速 / 绿日光阴任一在生效即可。
    // 上一次坐标**每帧都更新**：否则刚开 buff 的那一帧会把"上次 buff 结束以来"的
    // 全部位移一次性算进来，凭空冒出一串残影。
    const moveDx = this.x - this.shadowLastX;
    const moveDy = this.y - this.shadowLastY;
    this.shadowLastX = this.x;
    this.shadowLastY = this.y;
    if (this.woodBuffTimer > 0 || this.fixedSpeedTimer > 0) {
      this.shadowDistAccum += Math.sqrt(moveDx * moveDx + moveDy * moveDy);
      if (this.shadowDistAccum >= 50) {
        this.shadowDistAccum = 0;
        this.spawnGreenShadow();
      }
    } else {
      this.shadowDistAccum = 0;
    }

    // 锈蚀debuff倒计时（水行神使施加）；到期走统一清理，避免只复位一半字段
    if (this.rustTimer !== undefined) {
      this.rustTimer -= dt;
      if (this.rustTimer <= 0) this.clearRust();
    }

    // 火行燃烧伤害（无视无敌帧，持续掉血）：逐层结算，层与层之间互不影响。
    // 五行减伤对它同样生效 —— 燃烧是火行伤害，没有理由比「火行弹体」多穿一层减免；
    // 但**不吃防御**（防御是物理口径，DoT 一律不比直伤更痛）。
    {
      // tickBurnStacks 必须照常推进 —— 魔免是「暂停效果」不是「清空 debuff」，
      // 否则一开魔免，身上已挂的燃烧层就永远烧不完。
      const burnRaw = tickBurnStacks(this.burnStacks, dt);
      const burn = this.magicImmune ? 0 : burnRaw * this.burnTakenMul;
      // v1.0.5：燃烧先吃护盾。DoT 不再是「护盾挡不住的那一段」——
      // 它和直伤走同一层资源，玩家拿卡换来的护盾对持续伤害同样有效。
      const burnToHp = burn > 0 ? this.absorbDotByShields(burn) : 0;
      if (burnToHp > 0) {
        this.hp -= burnToHp;
        if (this.hp <= 0) {
          this.hp = 0;
          this.noteLethal(burnDominantSource(this.burnStacks), burnToHp);
          this.scene.events.emit('player-dead');
        }
      }
    }

    // 土行护盾冷却恢复
    if (this.earthShieldCooldown > 0) {
      this.earthShieldCooldown -= dt;
      if (this.earthShieldCooldown <= 0 && this.earthShieldMax > 0) {
        this.earthShield = this.earthShieldMax;
        this.scene.events.emit('player-hit', this.x, this.y);
      }
    }
    // 火焰护盾（焚血符进化）：到点烧尽，盾值一起清零
    if (this.fireShieldTimer > 0) {
      this.fireShieldTimer -= dt;
      if (this.fireShieldTimer <= 0) {
        this.fireShieldTimer = 0;
        this.fireShield = 0;
      }
    }
    // 魔免（巨门化暗进化）：击杀池与命中池各自倒计时，生效时间取并集
    if (this.magicImmuneTimer > 0) {
      this.magicImmuneTimer -= dt;
      if (this.magicImmuneTimer < 0) this.magicImmuneTimer = 0;
    }
    if (this.darkHitImmuneTimer > 0) {
      this.darkHitImmuneTimer -= dt;
      if (this.darkHitImmuneTimer < 0) this.darkHitImmuneTimer = 0;
    }
    // 禁疗倒计时
    if (this.healBlockTimer > 0) {
      this.healBlockTimer -= dt;
    }
    // 中毒（每秒最大生命3%）
    if (this.poisonTimer > 0) {
      this.poisonTimer -= dt;
      const poisonDamage = this.magicImmune ? 0 : this.stats.maxHp * this.poisonDpsRatio * dt;
      if (poisonDamage > 0) this.hp -= poisonDamage;
      if (this.hp <= 0) {
        this.hp = 0;
        this.noteLethal(this.poisonSource, poisonDamage);
        this.scene.events.emit('player-dead');
      }
      if (this.poisonTimer <= 0) {
        this.poisonDpsRatio = 0;
        this.poisonSource = undefined;
      }
    }
    // 减速衰减
    if (this.slowTimer > 0) {
      this.slowTimer -= dt;
      if (this.slowTimer <= 0) this.slowMul = 1.0;
    }
    // 防御更新
    DefenseSystem.updateDefense(this.defense, dt);
    // Debuff 更新
    // 撕裂的单层伤害按「当前实际每秒生命恢复 × 6%」现算：
    // 回血是本作唯一跟着 build 一起成长的续航指标，撕裂挂在它上面，
    // 开局不会一刀砍死、后期也不会变成挠痒。
    const tearDamagePer20px = Math.max(0, this.effectiveHpRegen) * tearRegenRatio(this.level);
    const debuffResult = DebuffSystem.updateDebuffs(
      this.debuffContainer, dt, this.x, this.y, tearDamagePer20px,
    );
    if (debuffResult.tearDamage > 0 && !this.magicImmune) {
      this.hp -= debuffResult.tearDamage;  // 无视防御
      if (this.hp <= 0) {
        this.hp = 0;
        this.noteLethal(debuffResult.tearSource, debuffResult.tearDamage);
        this.scene.events.emit('player-dead');
      }
    }

    // 眩晕：无法移动/攻击/法术
    const isStunned = !this.magicImmune && DebuffSystem.hasDebuff(this.debuffContainer, 'stun');

    // 移动（受木行加速、减速、法宝移速加成、眩晕影响）
    const len = Math.sqrt(moveX * moveX + moveY * moveY);
    if (isStunned) {
      this.setVelocity(0, 0);
    } else if (len > 0.1) {
      const nx = moveX / (len > 1 ? len : 1);
      const ny = moveY / (len > 1 ? len : 1);
      // 魔免期间已有减速 / 锈蚀减速都不生效（计时照走、状态不清）
      const rustSlow = this.magicImmune ? 1 : this.rustSlowMul;
      const slowMul = this.magicImmune ? 1 : this.slowMul;
      // 固定移速优先：绿日光阴期间钉在固定值，减速 / 加速一概不参与
      const spd = this.fixedSpeedTimer > 0
        ? this.fixedSpeedValue
        : this.baseMoveSpeed * this.woodSpeedMul * slowMul * rustSlow;
      this.setVelocity(nx * spd, ny * spd);
    } else {
      this.setVelocity(0, 0);
    }

    // 计时器
    for (const id in this.triggerCooldowns) {
      if (this.triggerCooldowns[id] > 0) this.triggerCooldowns[id] -= dt;
    }
    if (this.invuln > 0) this.invuln -= dt;
    if (this.hitSquashTimer > 0) this.hitSquashTimer = Math.max(0, this.hitSquashTimer - dt);
    if (this.hitPushTimer > 0) this.hitPushTimer = Math.max(0, this.hitPushTimer - dt);
    if (this.shieldCooldown > 0) this.shieldCooldown -= dt;
    if (this.shieldTimer > 0) {
      this.shieldTimer -= dt;
      if (this.shieldTimer <= 0) this.shieldActive = false;
    }

    // 生命再生（禁疗时无效）；基础回复与法宝加成合并为一次结算
    const hpRegen = this.effectiveHpRegen;
    if (hpRegen > 0 && this.hp < this.stats.maxHp && (this.healBlockTimer <= 0 || this.magicImmune)) {
      this.hp = Math.min(this.stats.maxHp, this.hp + hpRegen * dt);
    }

    // 自动攻击（眩晕时无法攻击）
    if (!isStunned) {
      this.attackTimer -= dt;
      if (this.attackTimer <= 0 && nearestEnemy) {
        // 法宝普攻攻速（造化玉碟）在这里并入：`stats.attackSpeed` 只含升级卡
        this.attackTimer = 1 / (this.stats.attackSpeed * this.treasureBasicAttackSpeedMul);
        this.fireLightning(nearestEnemy);
      }
    }

    // 磁暴领域（解锁后周期性释放，眩晕时无法释放）
    if (!isStunned && this.stats.hasStorm) {
      this.stormTimer -= dt;
      if (this.stormTimer <= 0) {
        this.stormTimer = 4;  // 每 4 秒一次
        this.emitStorm();
      }
    }

    // 残影寒潭·护命状态：静止获得，进化后无需静止也常驻。
    // 独立于「能否施法」，眩晕时也要照常刷新，避免状态残留。
    this.updateFrostWardState();

    // 五行法术触发（眩晕时无法释放）
    // `trigger !== 'auto'` 同时排除了事件触发型与 `passive`（化镜为刃等常驻规则）法术
    if (!isStunned) {
      for (const spell of this.stats.spells) {
        if (spell.trigger !== 'auto') continue;
        const id = spell.id;
        if (this.spellTimers[id] === undefined) this.spellTimers[id] = getSpellInterval(spell, this.stats);
        this.spellTimers[id] -= dt;
        if (this.spellTimers[id] <= 0) {
          // 近战挥砍只在 CD 就绪后增加「待敌」判断；CD 期间的推进完全沿用原逻辑。
          // 最近目标就是本发瞄准目标：它未进范围时不挥空，进入范围的这一帧立即出手。
          if (spell.type === 'melee' && !this.meleeTargetInRange(spell, nearestEnemy)) {
            this.spellTimers[id] = 0;
            continue;
          }
          this.spellTimers[id] = getSpellInterval(spell, this.stats);
          this.castSpell(spell, nearestEnemy);
        }
      }
      // 移动即施法（残影寒潭）：节奏由位移状态决定，不看 interval
      this.updateFrostTrail(dt, nearestEnemy);
    } else {
      // 眩晕期间不铺冰；解控后按正常的移动节奏重新起步
      this.frostStepTimer = 0;
    }

    // 更新视觉
    this.updateVisual(dt);
  }

  /**
   * 施加锈蚀（层叠式）：每层减速 8%、削防 10%，持续 15 秒，上限 10 层。
   *
   * 这是唯一的施加入口 —— 水行神使散弹与玄水蟹钳击都必须调它。
   * 之前这段逻辑内联在 GameScene 的弹体命中回调里，第二个施加方（玄水蟹）
   * 要么复制一份、要么改不动；复制一份就意味着「记录基准防御」的时机
   * 与 `clearRust` 的复位口径迟早会对不上。
   *
   * @param stacks 本次叠加层数（默认 1）
   */
  public applyRust(stacks = 1): void {
    // 魔免（巨门化暗进化）期间不接受任何新 debuff
    if (this.magicImmune) return;
    if (this.rustStacks === undefined) {
      this.rustStacks = 0;
    }
    const next = Math.min(RUST_DEBUFF.maxStacks, this.rustStacks + Math.max(1, Math.floor(stacks)));
    this.rustStacks = next;
    // 扣减是**派生值**，不改写任何防御字段，也不需要记录基准快照：
    // getDefenseTotal 会按当前全部防御来源实时计算削减（见 rustDefenseCut）。
    this.rustTimer = this.debuffDuration(RUST_DEBUFF.duration);
    this.rustSlowMul = 1 - RUST_DEBUFF.slowPerStack * next;
  }

  /**
   * 锈蚀当前削减的防御量（派生值，不改写任何字段）。
   *
   * 以**当前全部防御来源的合计**为基数（基础 + 临时 + 法宝 + 升级卡 + 护盾加成），
   * 乘以 每层比例 × 层数，且不超过该合计本身；魔免期间整段不生效。
   *
   * 必须实时按当前合计计算、不记基准快照、不写回字段：
   * 锈蚀期间新获得或失效的额外防御（三选一 / 法宝 / 法术临时防御 / 护盾）都要同步参与削防，
   * 同时避免旧版「写回基础防御再反算」导致的负数 / 防御归零问题。
   */
  private rustDefenseCut(rawTotal: number): number {
    if (this.rustStacks === undefined || this.magicImmune) return 0;
    return Math.min(rawTotal, rawTotal * RUST_DEBUFF.defensePerStack * this.rustStacks);
  }

  /**
   * 清除锈蚀：层数 / 计时 / 移速乘子 / 防御一次性全部复位。
   *
   * 必须作为唯一入口 —— 之前的「不顾破法之责」驱散逻辑只清了层数、计时与防御，
   * 漏掉 rustSlowMul，导致移速被永久乘 0.08*层数（10 层即 0.2 倍）。
   * 而且 debuff 栏与角色身上状态都只看 rustTimer，计时被清后就不再显示，
   * 玩家看到的是「没有任何 debuff，但走路极慢」，很难自行定位。
   *
   * 幂等：无论当前是否处于锈蚀态都可安全调用。
   */
  public clearRust(): void {
    // 防御不需要「恢复」：扣减一直是派生的（见 rustDefenseCut），清除状态即自动复原，
    // 所以锈蚀期间境界升级 / 选卡 / 换装带来的防御变化都不会被旧基准抹掉。
    this.rustStacks = undefined;
    this.rustTimer = undefined;
    this.rustSlowMul = 1.0;
  }

  /**
   * 减一层锈蚀（沧溟引潮的净化）。
   *
   * 与 `clearRust` 的分工：`clearRust` 是「驱散全部」，这里是「拿走一层」。
   * 层数归零时必须回落到 `clearRust`，把 `rustStacks/rustTimer/rustSlowMul` 一并复位。
   */
  private removeRustStacks(count = 1): void {
    const cur = this.rustStacks ?? 0;
    const next = cur - count;
    if (next <= 0) {
      this.clearRust();
      return;
    }
    this.rustStacks = next;
    // 同上：扣减是派生值，这里只改层数与移速乘子
    this.rustSlowMul = 1 - RUST_DEBUFF.slowPerStack * next;
    // 计时不刷新：净化是「少一层」，不是「重新中一次」
  }

  /**
   * 随机驱散**一层**负面状态，返回是否真的驱散到了什么（飘字用）。
   *
   * 「一层」是字面意思：撕裂 / 燃烧 / 锈蚀都是独立实例或独立层数，
   * 一次只拿走其中一层。直接 `clearRust()` / 清空 `burnStacks` 会把 10 层撕裂、
   * 3 层燃烧一次全抹掉 —— 那不是「驱散一层」而是「一键净化」，
   * 10 层撕裂的惩罚会在一个 tick 里归零，这个进化就变成了免疫。
   *
   * 候选池把「每种状态按层数摊平」：10 层撕裂 + 1 层锈蚀 → 11 个候选，
   * 于是层数越多的状态越可能被抽到，读起来符合直觉。
   */
  public dispelOneDebuff(): boolean {
    const slots: { remove: () => void }[] = [];

    // 撕裂 / 眩晕 / 衰弱 / 重伤：每条实例就是一层
    for (let i = 0; i < this.debuffContainer.debuffs.length; i++) {
      slots.push({ remove: () => this.debuffContainer.debuffs.splice(i, 1) });
    }
    // 燃烧：每层独立（不同来源互不影响，所以每层都能单独被拿走）
    for (let i = 0; i < this.burnStacks.length; i++) {
      slots.push({ remove: () => this.burnStacks.splice(i, 1) });
    }
    // 锈蚀：只减一层
    if ((this.rustStacks ?? 0) > 0) {
      slots.push({ remove: () => this.removeRustStacks(1) });
    }
    // 中毒 / 禁疗 / 减速：单条状态，各自算一层
    if (this.poisonTimer > 0) {
      slots.push({ remove: () => { this.poisonTimer = 0; this.poisonDpsRatio = 0; } });
    }
    if (this.healBlockTimer > 0) {
      slots.push({ remove: () => { this.healBlockTimer = 0; } });
    }
    if (this.slowTimer > 0) {
      slots.push({ remove: () => { this.slowTimer = 0; this.slowMul = 1; } });
    }

    if (slots.length === 0) return false;
    slots[Math.floor(Math.random() * slots.length)].remove();
    return true;
  }

  /**
   * 基础实际移速 = 升级/初始移速 + 法宝加成。
   * 不含木行加速、减速等临时状态，属性面板展示的即为此值。
   */
  get baseMoveSpeed(): number {
    return this.stats.moveSpeed + this.treasureMoveSpeedBonus;
  }

  /**
   * 施加固定移速（绿日光阴）。
   *
   * 与 `applySpeedBuff` 语义不同：这里是**覆盖**而不是乘算，
   * 期间玩家不受减速 / 锈蚀影响（眩晕仍然生效 —— 那是控制，不是速度修正）。
   */
  applyFixedSpeed(value: number, duration: number): void {
    this.fixedSpeedValue = value;
    this.fixedSpeedTimer = Math.max(this.fixedSpeedTimer, duration);
  }

  /** 是否处于固定移速状态 */
  get fixedSpeedActive(): boolean {
    return this.fixedSpeedTimer > 0;
  }

  /** 杀伐之斧：最近目标是否已进入本次挥砍的实际半径（含法宝范围加成）。 */
  private meleeTargetInRange(spell: SpellDef, nearest: Phaser.Math.Vector2 | null): boolean {
    if (!nearest) return false;
    const range = getSpellRange(spell, this.stats);
    const dx = nearest.x - this.x;
    const dy = nearest.y - this.y;
    return dx * dx + dy * dy <= range * range;
  }

  /**
   * 实际每秒生命恢复 =（基础回复 + 法宝加成）× 锈蚀衰减。
   *
   * 锈蚀每层 -5%（`RUST_DEBUFF.regenPerStack`），10 层正好减半。
   * 衰减是**乘**在总量上的派生值，不额外存状态：层数一变就自动跟着变，
   * 不会出现「层数清了但恢复量还挂着」这种要手动复位的字段。
   * 状态栏显示的也是这个值，玩家能直接看到回血变慢。
   */
  get effectiveHpRegen(): number {
    const base = this.stats.hpRegen + this.treasureHpRegenBonus;
    const stacks = this.rustStacks ?? 0;
    if (stacks <= 0) return base;
    return base * Math.max(0, 1 - RUST_DEBUFF.regenPerStack * stacks);
  }

  /** 施放五行法术：分发统一走 SpellRuntime（按 type），场景只负责落地表现 */
  private castSpell(
    spell: SpellDef,
    nearest: Phaser.Math.Vector2 | null,
    source: SpellTrigger = 'auto',
    origin?: SpellPoint,
    opts?: { moving?: boolean; yOffset?: number },
  ): void {
    const plan = planSpell(spell, this.stats, {
      x: this.x,
      // 贴地类法术（冰面 / 霜爆）要落在脚下而不是身体中心：
      // 判定圈与视觉必须同一个圆心，否则玩家会觉得"冰结在半空中"
      y: this.y + (opts?.yOffset ?? 0),
      nearest, source, origin, moving: opts?.moving,
      // 罡气反震用：把「血条空了多少」当作伤害资源
      lostHp: Math.max(0, this.stats.maxHp - this.hp),
      // 进化（火焰漩涡）：这一发打的目标在漩涡里 → 本次施法掷骰 +30% 暴击率
      critBonus: nearest
        ? ((this.scene as unknown as {
          critChanceBonusAt?: (x: number, y: number) => number;
        }).critChanceBonusAt?.(nearest.x, nearest.y) ?? 0)
        : 0,
    }, MAIN_SPELL_TUNING);

    // 自身效果先结算：自损类（焚血符）必须在世界效果之前扣血，
    // 实际扣掉的生命乘 planSpell 下发的法宝伤害加成后追加进本发伤害。
    let paidHp = 0;
    for (const effect of plan.self) paidHp += this.applySelfSpellEffect(effect);
    if (paidHp > 0) {
      for (const w of plan.world) {
        if (w.kind === 'sacrifice' && w.damagePlusPaidHp) {
          w.damage += paidHp * w.paidHpDamageMul;
        }
      }
    }
    if (plan.world.length > 0) this.scene.events.emit('spell-effects', plan.world);
  }

  /**
   * 残影寒潭·护命状态刷新。
   *
   * 静止 → 获得护命（单次实际受伤 > 当前生命 60% 时抵消 60% + 层数 × 4%）；
   * 进化 → 不需要保持静止，护命常驻。
   * 层数实时读 `spellStacks`，升级后立刻按新层数结算，不等下一块冰面。
   */
  private updateFrostWardState(): void {
    const spell = this.stats.spells.find(s => s.type === 'frostTrail');
    if (!spell) {
      this.frostWardActive = false;
      this.frostWardStacks = 0;
      return;
    }
    this.frostWardStacks = Math.max(1, Math.floor(this.stats.spellStacks[spell.id] ?? 1));
    this.frostWardActive = spell.evolved === true || !this.animMoving;
  }

  /**
   * 残影寒潭的铺冰节奏：**走位驱动**。
   *
   * 移动 → 每 `stepInterval` 秒在脚下留一块冰面（存活期只减速，融化时按敌人已损失生命值
   * 结算一次水行伤害）；静止 → 不铺冰，改为由 `updateFrostWardState` 授予护命。
   */
  private updateFrostTrail(dt: number, nearest: Phaser.Math.Vector2 | null): void {
    const spell = this.stats.spells.find(s => s.type === 'frostTrail');
    if (!spell) {
      this.frostStepTimer = 0;
      return;
    }
    if (!this.animMoving) {
      // 静止：重置铺冰节奏（护命状态在 updateFrostWardState 中维护）
      this.frostStepTimer = 0;
      return;
    }
    this.frostStepTimer -= dt;
    if (this.frostStepTimer > 0) return;
    // 起步的第一帧 timer 为 0（或负），会立刻落第一块 —— 这是有意的：
    // 起步延迟 0.25 秒会让玩家觉得「刚走的那一步漏了」。
    this.frostStepTimer = FROST_TRAIL.stepInterval;
    this.castSpell(spell, nearest, 'passive', undefined, {
      moving: true, yOffset: PLAYER_FOOT_OFFSET,
    });
  }

  /**
   * 自身类法术效果（治疗 / 加速 / 护盾 / 自损）由施法者结算，场景只负责表现。
   *
   * @returns 本次实际扣掉的生命（其它效果返回 0）。
   * 焚血符要把这份代价原样加进伤害，所以这里必须回传**实际值**而不是比例 ——
   * 保底 1 点、残血时扣不满，都会让「按比例反算」得到错误的数字。
   */
  private applySelfSpellEffect(effect: SelfSpellEffect): number {
    switch (effect.kind) {
      case 'buff': {
        const before = this.hp;
        this.heal(effect.heal);
        this.woodSpeedMul = effect.speedMul;
        this.woodBuffTimer = effect.duration;
        // 治疗数字由场景的 buffFx 分支统一显示（effect.heal 为实际治疗量口径）
        void before;
        return 0;
      }
      case 'shield':
        this.setEarthShield(
          effect.ratio, effect.duration, effect.defenseBonus ?? 0, effect.elementReduction ?? 0,
        );
        return 0;
      case 'hpCost': {
        // 直接改 hp：不经 takeDamage，因此不吃无敌帧、不吃土行护盾/火焰护盾、不触发受击事件。
        // 焚血符进化出的火盾只能挡「敌人打进来」的伤害，不能替法术付自己的代价 ——
        // 否则一边扣血攒盾、一边用盾把扣血挡回去，等于零成本白嫖全屏伤害。
        // 「护盾替法术付代价」会让消耗类法术彻底失去意义，也会让 onDamaged 反击自我循环。
        // 保底 1 点：法术可以把自己逼到残血，但不该直接替玩家按下死亡。
        const cost = Math.min(this.hp * effect.ratio, Math.max(0, this.hp - 1));
        if (cost <= 0) return 0;
        this.hp -= cost;
        this.scene.events.emit('player-hp-cost', this.x, this.y, cost);
        return cost;
      }
    }
    return 0;
  }

  /**
   * 化镜为刃：当前是否有可用的偏转 —— **只查询，不消费冷却**。
   *
   * 场景在结算伤害**之前**调用它：触发偏转的这一发伤害要按
   * `MIRROR_BLADE.damageTakenMul` 打折，所以必须先知道「这次会不会弹回去」。
   * 真正的消费仍走 `consumeDeflectCharge`，两处共用 `findDeflectSpell`，
   * 冷却口径只有一份。
   */
  public canDeflect(): boolean {
    return this.peekDeflectSpell() !== null;
  }

  /**
   * 化镜为刃：返回当前可用的偏转法术（`null` = 没有该法术或还在冷却）。
   *
   * 与 `canDeflect` 的区别只在于「把那个法术本身也交出来」：进化后的偏转
   * 是**免伤 + 一分为三**，场景需要读 `spell.evolved` 才知道这一发打几折、
   * 弹几把回去。冷却口径仍然只有 `findDeflectSpell` 一处。
   */
  public peekDeflectSpell(): SpellDef | null {
    return findDeflectSpell(this.stats, this.triggerCooldowns);
  }

  /**
   * 化镜为刃：尝试消费一次偏转。
   * 成功时返回本次偏转应有的伤害（0 表示没有该法术或还在冷却）。
   * 冷却写在 `triggerCooldowns` 里，与事件型法术共用同一份 update(dt) 递减。
   */
  public consumeDeflectCharge(): number | null {
    const spell = findDeflectSpell(this.stats, this.triggerCooldowns);
    if (!spell) return null;
    this.triggerCooldowns[spell.id] = getDeflectCooldown(spell);
    return getSpellDamage(spell, this.stats) ?? 0;
  }

  /**
   * 引雷印：持有该常驻法术时返回其定义（每层引爆倍率写在 `damageMul` 里）。
   *
   * 与化镜为刃同属「常驻规则、不施法」一类：场景在命中时查询它，
   * 而不是让法术自己进计时器跑空计划。
   */
  public getThunderMarkSpell(): SpellDef | undefined {
    return this.stats.spells.find(s => s.type === 'thunderMark');
  }

  /**
   * 事件型法术的统一入口（onHit / onDamaged / onKill）。
   *
   * `triggerDepth` + 每法术内置冷却防止「触发 → 造成伤害 → 再次触发」的无限连锁。
   */
  public notifySpellTrigger(source: SpellTrigger, origin?: SpellPoint): void {
    if (this.triggerDepth > 0) return;
    // 已经死了就别再触发：`player-hit` 是在判定死亡之前 emit 的，
    // 不加这一条会让「致命一击」顺带放一次反击，在死亡动画里留下孤儿特效。
    if (this.hp <= 0) return;
    if (!this.stats.spells.some(s => s.trigger === source)) return;

    this.triggerDepth++;
    try {
      for (const spell of this.stats.spells) {
        if (spell.trigger !== source) continue;
        if ((this.triggerCooldowns[spell.id] ?? 0) > 0) continue;
        this.triggerCooldowns[spell.id] = getTriggerCooldown(spell);
        this.castSpell(spell, this.lastNearest, source, origin);
      }
    } finally {
      this.triggerDepth--;
    }
  }

  /** 发射雷电 */
  /** 绿日光阴加速期间生成绿色影子（持续0.5秒） */
  private spawnGreenShadow(): void {
    // 画主角剪影形状（绿色半透明像素小人）
    const shadow = this.scene.add.graphics();
    shadow.setDepth(WORLD_DEPTH.STRUCTURE);
    const px = this.x;
    const py = this.y;
    shadow.fillStyle(COLORS.GREEN, 0.6);
    // 头部
    shadow.fillRect(px - 4, py - 14, 8, 7);
    shadow.fillRect(px - 5, py - 15, 10, 3);
    shadow.fillRect(px - 5, py - 14, 2, 4);
    shadow.fillRect(px + 3, py - 14, 2, 4);
    // 躯干
    shadow.fillRect(px - 7, py - 7, 14, 10);
    // 手臂
    shadow.fillRect(px - 10, py - 6, 3, 11);
    shadow.fillRect(px + 7, py - 6, 3, 11);
    // 腿部
    shadow.fillRect(px - 5, py + 5, 4, 8);
    shadow.fillRect(px + 1, py + 5, 4, 8);
    // 靴子
    shadow.fillRect(px - 5, py + 11, 4, 2);
    shadow.fillRect(px + 1, py + 11, 4, 2);
    // 淡出消失
    this.scene.tweens.add({
      targets: shadow,
      alpha: 0,
      duration: 500,
      onComplete: () => shadow.destroy(),
    });
  }

  private fireLightning(target: Phaser.Math.Vector2): void {
    const angle = Phaser.Math.Angle.Between(this.x, this.y, target.x, target.y);
    const count = this.stats.projectileCount;
    const spread = count > 1 ? 0.25 : 0;
    // 磁场转动（爆种）：普攻按境界等级 +1 / +2 / +3 倍（总倍率 ×2 / ×3 / ×4）
    const magneticBoost = this.magneticBoost ? magneticBurstMul(this.level) : 1.0;
    // 普攻雷弹伤害随境界等级成长（见 systems/PlayerGrowth.ts）
    // 注意：基础 dmg 同时是电弧 / 雷链的输入，那两者不吃雷弹专属倍率，
    // 因此只在 emit 的弹体伤害上乘，不在这里改 dmg 本身。
    const dmg = this.stats.damage * magneticBoost * levelDamageScale(this.level);
    // 雷弹伤害与属性栏「普攻伤害」共用同一处公式（PlayerGrowth.basicAttackDamageOf），
    // 面板与实际打出不可能各算一套
    const boltDmg = basicAttackDamageOf(
      this.stats, this.level, this.treasureBasicAttackDamageMul, magneticBoost,
    );
    // 电弧：开火瞬间打到目标那一下，是真的伤害（旧版只是装饰）
    const arcDmg = arcDamageOf(dmg, this.level);
    // 雷链：主弹的 60% + 每级固定值（雷链没有任何升级卡能强化，只能靠等级补）
    const chainDmg = chainDamageOf(dmg, this.level);
    // 进化（火焰漩涡）：目标站在漩涡里时，普攻的暴击率 +30%（多个漩涡只算一次）。
    // 判定按**目标**位置取，不按老雷自己的位置 —— 加成属于「被打的人关在火场里」。
    const critBonus = (this.scene as unknown as {
      critChanceBonusAt?: (x: number, y: number) => number;
    }).critChanceBonusAt?.(target.x, target.y) ?? 0;
    for (let i = 0; i < count; i++) {
      const a = angle + (i - (count - 1) / 2) * spread;
      const vx = Math.cos(a) * 420;
      const vy = Math.sin(a) * 420;
      // 暴击：每颗雷弹各掷一次（见 systems/CritSystem.ts）
      const critMul = rollCritMultiplier(this.stats.critChance + critBonus);
      this.scene.events.emit(
        'player-fire', this.x, this.y, vx, vy, boltDmg * critMul, this.stats.pierce,
        this.stats.hasChain, chainDmg, critMul > 1,
      );
    }
    this.scene.events.emit('player-attack-fx', this.x, this.y, target.x, target.y, arcDmg);
  }

  /** 磁暴冲击波 */
  private emitStorm(): void {
    this.scene.events.emit('player-storm', this.x, this.y, this.stats.auraRange * 1.5, this.stats.damage * 2);
  }

  /**
   * 更新视觉：影子 / 磁场环 / 本体帧 / 护盾。
   *
   * 本体的静态形态早已烘焙（见 PlayerArt），这里每帧只做三件事：
   * 换纹理、写位置、按状态改色调。
   */
  private updateVisual(dt: number): void {
    this.auraSpin += dt;

    const footY = this.y + PLAYER_FOOT_OFFSET;
    this.shadow.setPosition(this.x, footY);
    // 行走时影子略收（重心前压），幅度 4%，肉眼几乎不可见但能去掉"滑步"感
    const targetShadowScale = this.animMoving ? 0.96 : 1;
    if (targetShadowScale !== this.shadowScale) {
      this.shadowScale = targetShadowScale;
      this.shadow.setScale(targetShadowScale);
    }

    this.drawAura();

    // 帧选择：行走 6 帧循环；待机 2 帧交替（呼吸 ±1px，约 0.7s 一换）
    const frame = this.animMoving
      ? Math.floor(((this.animPhase / TAU) % 1) * PLAYER_WALK_FRAMES) % PLAYER_WALK_FRAMES
      : (Math.floor(this.animPhase * 1.4) % 2 === 0 ? -1 : -2);
    const tex = playerFrameTexture(this.scene, frame);
    if (tex !== this.lastBodyTex) {
      this.bodyArt.setTexture(tex);
      this.lastBodyTex = tex;
    }
    // 活物化形变（只写 bodyArt）：行走两拍微挤压与重心起伏、待机微呼吸、受击阻尼回弹与后撤
    const stepS = Math.sin(this.animPhase * 2);
    const walkSx = this.animMoving ? 1 + stepS * 0.04 : 1;
    const walkSy = this.animMoving ? 1 - stepS * 0.035 : 1 + Math.sin(this.animPhase) * 0.016;
    const walkDy = this.animMoving ? -Math.abs(Math.cos(this.animPhase)) * 1.8 : 0;
    const imp = this.hitSquashTimer > 0
      ? dampedHitImpulse(1 - this.hitSquashTimer / LIVELY_TUNING.playerHitDur, LIVELY_TUNING.playerHitSquash)
      : 0;
    const pushK = this.hitPushTimer > 0 ? Math.pow(this.hitPushTimer / LIVELY_TUNING.playerHitDur, 2) : 0;
    const pushX = this.hitPushDirX * LIVELY_TUNING.playerHitPushBack * pushK;
    const pushY = this.hitPushDirY * LIVELY_TUNING.playerHitPushBack * pushK;
    this.bodyArt.setScale(walkSx * (1 - imp), walkSy * (1 + imp * 0.9));
    this.bodyArt.setPosition(this.x + pushX, this.y + walkDy + pushY);

    const flashing = this.invuln > 0 && Math.floor(this.invuln * 20) % 2 === 0;
    if (flashing !== this.bodyFlashing) {
      this.bodyFlashing = flashing;
      if (flashing) this.bodyArt.setTintFill(COLORS.WHITE);
      else this.applyBodyTint();
    }
    this.bodyRim.setTexture(tex);
    this.bodyRim.setPosition(this.bodyArt.x, this.bodyArt.y + 0.5);
    this.bodyRim.setScale(this.bodyArt.scaleX * 1.14, this.bodyArt.scaleY * 1.12);
    this.bodyRim.setAlpha(flashing ? 0 : 0.88);

    // 护盾
    this.shieldGfx.setPosition(this.x, this.y);
    if (this.shieldActive) {
      this.shieldGfx.setStrokeStyle(3, COLORS.MAGNETIC_GLOW, 0.8);
    } else {
      this.shieldGfx.setStrokeStyle(2, COLORS.MAGNETIC_GLOW, 0);
    }

    // 护盾八卦镜：任意数值护盾（土行法术护盾 / 忘川法宝护盾 / 火焰护盾）总值大于 0 时显示，清空后淡出
    const hasShield = (this.earthShield + this.voidShield + this.fireShield) > 0.01;
    this.shieldBaguaAlpha = Phaser.Math.Clamp(
      this.shieldBaguaAlpha + (hasShield ? dt * 5.5 : -dt * 4.5), 0, 1,
    );
    this.shieldBaguaTime += dt;
    if (this.shieldBaguaAlpha <= 0.005) {
      if (this.shieldBaguaArt.visible) this.shieldBaguaArt.setVisible(false);
    } else {
      this.shieldBaguaArt
        .setVisible(true)
        .setPosition(this.x, this.y - 5)
        .setRotation(this.shieldBaguaTime * 0.28)
        .setScale(0.92 + Math.sin(this.shieldBaguaTime * 2.6) * 0.025)
        .setAlpha(this.shieldBaguaAlpha * 0.85);
    }

    // 化镜为刃：冷却就绪时一白一黑两条阴阳鱼首尾相追逐，相隔 180° 绕玩家圆周游动（只读状态不消费冷却）
    const deflectReady = this.canDeflect();
    this.yinFishAlpha = Phaser.Math.Clamp(
      this.yinFishAlpha + (deflectReady ? dt * 5.5 : -dt * 4.5), 0, 1,
    );
    if (this.yinFishAlpha > 0.005) this.yinFishAngle = (this.yinFishAngle + dt * 2.5) % TAU;
    if (this.yinFishAlpha <= 0.005) {
      if (this.yinFishWhite.visible) {
        this.yinFishWhite.setVisible(false);
        this.yinFishBlack.setVisible(false);
      }
    } else {
      const orbitR = 39;
      const a1 = this.yinFishAngle;
      const a2 = a1 + Math.PI;
      const alpha = this.yinFishAlpha * 0.94;
      const fishScale = 0.76 + Math.sin(this.shieldBaguaTime * 3.2) * 0.015;
      this.yinFishWhite
        .setVisible(true)
        .setPosition(this.x + Math.cos(a1) * orbitR, this.y - 2 + Math.sin(a1) * orbitR)
        .setRotation(a1 + Math.PI / 2)
        .setScale(fishScale)
        .setAlpha(alpha);
      this.yinFishBlack
        .setVisible(true)
        .setPosition(this.x + Math.cos(a2) * orbitR, this.y - 2 + Math.sin(a2) * orbitR)
        .setRotation(a2 + Math.PI / 2)
        .setScale(fishScale)
        .setAlpha(alpha);
    }

    // 土行护盾（商店法术）：棕色光环 + 内圈「反弹冷却」
    if (this.earthShield > 0 || this.glowDirty) {
      this.glowGfx.clear();
      this.glowDirty = this.earthShield > 0;
    }
    if (this.earthShield > 0) {
      const ratio = this.earthShield / this.earthShieldMax;
      this.glowGfx.lineStyle(3, COLORS.ELEMENT_EARTH, 0.7 * ratio);
      this.glowGfx.strokeCircle(this.x, this.y, 24 + Math.sin(Date.now() / 200) * 2);
      // 内圈 = 反弹 CD：冷却中只画「已充能」的那一段，整圈亮起时下一次挨打会反弹。
      // 这是战斗里唯一能看见的 CD 指示 —— 属性面板要打开才看得到，等于没有。
      const readyRatio = Math.max(0, Math.min(1,
        1 - this.shieldReflectFxCd / SHIELD_REFLECT.fxCooldown));
      this.glowGfx.lineStyle(2, COLORS.LIGHTNING, 0.35 + 0.45 * readyRatio);
      if (readyRatio >= 0.999) {
        this.glowGfx.strokeCircle(this.x, this.y, 20);
      } else {
        // 从 12 点方向顺时针补满：读作「充能条」而不是「掉血环」
        const start = -Math.PI / 2;
        this.glowGfx.beginPath();
        this.glowGfx.arc(this.x, this.y, 20, start, start + Math.PI * 2 * readyRatio, false);
        this.glowGfx.strokePath();
      }
    }

    // 魔免：淡金色金钟罩，随 auraSpin 做轻微呼吸（暂停时随 dt 停住，不撒谎）
    if (this.magicImmune) {
      const pulse = 0.5 + 0.5 * Math.sin(this.auraSpin * 5.2);
      this.magicBellArt
        .setVisible(true)
        .setPosition(this.x, this.y - 2)
        .setAlpha(0.76 + 0.18 * pulse)
        .setScale(0.985 + 0.025 * pulse);
    } else if (this.magicBellArt.visible) {
      this.magicBellArt.setVisible(false);
    }

    // 撕裂 / 眩晕 / 衰弱的附着表现统一由 DebuffAura 接管
    // （原先在这里每帧重绘 Graphics，既与 DebuffAura 重复，也违反烘焙/池化约定）
  }

  /**
   * 磁场领域：贴地椭圆双环。
   *
   * 原实现是半径 80 的**实心**紫圆（alpha .08）+ 1px 描边 + 两层内圈：
   * 在 420 宽屏上占 38% 屏宽，把主角和脚下的妖兽一起盖住，边界又像 UI 控件。
   * 现在只画线不填色 —— 内环 3 段顺时针、外环 3 段逆时针，各留 20° 缺口，
   * 外加 8 条径向刻线：范围读得出来，但没有任何东西被遮住。
   */
  private drawAura(): void {
    const g = this.auraGfx;
    g.clear();

    const r = this.stats.auraRange;
    const cy = this.y + PLAYER_FOOT_OFFSET;
    const ry = r * 0.42;
    const color = this.auraColor();

    this.drawAuraRing(g, r * 0.8, ry * 0.8, this.auraSpin * 0.6, color, 0.18, 1.4);
    this.drawAuraRing(g, r, ry, -this.auraSpin * 0.9, color, 0.12, 1.3);

    // 径向刻线：长度随光环半径缩放，不会在小屏上糊成一点
    const tick = Math.max(3, r * 0.075);
    g.lineStyle(1.3, color, 0.20);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU + this.auraSpin * 0.18;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      g.beginPath();
      g.moveTo(this.x + ca * r * 0.995, cy + sa * ry * 0.995);
      g.lineTo(this.x + ca * (r + tick), cy + sa * (ry + tick * 0.45));
      g.strokePath();
    }

    // 主角贴身暖金足环（极淡暖晕 + 墨线底衬 + 实金线）：固定贴脚小半径，不随磁吸范围变大，10% 缩略图下作暖亮锚点
    const footRx = 20;
    const footRy = 8.5;
    g.fillStyle(0xffd56a, 0.14);
    g.fillEllipse(this.x, cy, footRx * 2.4, footRy * 2.4);
    g.lineStyle(6, 0x120e0a, 0.9);
    g.strokeEllipse(this.x, cy, (footRx + 1) * 2, (footRy + 0.5) * 2);
    g.lineStyle(2.4, 0xffd56a, 1);
    g.strokeEllipse(this.x, cy, footRx * 2, footRy * 2);
    // 四向墨金短刻度：即使站在强火漩涡暖光正中也一眼定位脚下锚点
    g.lineStyle(2.4, 0x120e0a, 0.9);
    g.lineBetween(this.x - footRx - 7, cy, this.x - footRx - 2, cy);
    g.lineBetween(this.x + footRx + 2, cy, this.x + footRx + 7, cy);
    g.lineStyle(1.6, 0xffd56a, 0.95);
    g.lineBetween(this.x - footRx - 7, cy, this.x - footRx - 2, cy);
    g.lineBetween(this.x + footRx + 2, cy, this.x + footRx + 7, cy);
  }

  /** 一条带状椭圆弧（Phaser 没有椭圆弧，按参数方程采样成折线） */
  private drawAuraRing(
    g: Phaser.GameObjects.Graphics,
    rx: number, ry: number, phase: number,
    color: number, alpha: number, width: number,
  ): void {
    const cx = this.x;
    const cy = this.y + PLAYER_FOOT_OFFSET;
    const gap = 0.35;  // 20°
    const spans: ReadonlyArray<readonly [number, number]> = [
      [0, TAU * 0.4 - gap * 0.5],
      [TAU * 0.4 + gap * 0.5, TAU * 0.75 - gap * 0.5],
      [TAU * 0.75 + gap * 0.5, TAU],
    ];
    g.lineStyle(width, color, alpha);
    for (const [a0, a1] of spans) {
      const s0 = a0 + phase;
      const s1 = a1 + phase;
      const steps = 10;
      g.beginPath();
      for (let i = 0; i <= steps; i++) {
        const a = s0 + (s1 - s0) * (i / steps);
        const px = cx + Math.cos(a) * rx;
        const py = cy + Math.sin(a) * ry;
        if (i === 0) g.moveTo(px, py);
        else g.lineTo(px, py);
      }
      g.strokePath();
    }
  }

  /** 磁场环颜色只随状态变，不改形状、不改填充 */
  private auraColor(): number {
    if (this.woodBuffTimer > 0) return COLORS.ELEMENT_WOOD;
    if (this.earthShield > 0) return COLORS.ELEMENT_EARTH;
    if (this.shieldActive) return COLORS.MAGNETIC_GLOW;
    if (this.hp / this.stats.maxHp < 0.3) return COLORS.DANGER;
    return COLORS.MAGNETIC;
  }

  /**
   * 设置本体状态色调（由 DebuffAura 每帧写入，null = 无减益）。
   *
   * 用色调而非叠一层半透明色块，是因为玩家精灵只有 24px 高：
   * 任何覆盖物都会盖住五官与动作帧，而乘算色调只在原色上偏移，
   * 既保留轮廓又能让人一眼看出「我在中毒 / 我在着火」。
   * 受击闪白期间色调让位（闪白是更紧急的反馈），闪白结束后恢复。
   */
  public setDebuffTint(color: number | null): void {
    if (color === this.debuffTint) return;
    this.debuffTint = color;
    if (!this.bodyFlashing) this.applyBodyTint();
  }

  /** 按当前状态落地 tint（受击闪白由另一条分支独占 tint） */
  private applyBodyTint(): void {
    if (this.debuffTint === null) this.bodyArt.clearTint();
    else this.bodyArt.setTint(this.debuffTint);
  }

  /**
   * 登记致命一击（生命归零那一刻调用）。
   *
   * 只记第一次：死亡后的同一帧里还可能有别的伤害入口进来（弹体、DoT、接触），
   * 它们都不是「凶手」。`source` 缺省时落 `UNKNOWN_ORIGIN`，绝不留下空名字。
   */
  private noteLethal(source: DamageOrigin | undefined, damage: number): void {
    if (this.lethal) return;
    this.lethal = { source: source ?? UNKNOWN_ORIGIN, damage: Math.max(0, damage) };
  }

  /**
   * 一次「挨打」的完整回应：受击反击法术 + 进化累积反震。
   *
   * **掉血与被护盾全吸收都走这里**。护盾挡住的是伤害，不是「被打」这个事实 ——
   * 少了这一处，学了坚震甲胄之后罡气反震就等于被关掉了（两个法术互相抵消，
   * 而玩家花了两张卡）。同理，火焰护盾（焚血符进化）全吸收时也走这里。
   *
   * @param loss   实际掉血；被护盾全吸收时传 0，因此不会推进「每 5% 生命」的进化计数
   * @param origin 攻击来源坐标，决定反击朝向
   */
  private respondToHit(loss: number, origin?: SpellPoint): void {
    this.notifySpellTrigger('onDamaged', origin);
    this.checkCounterEvolution(loss, origin);
  }

  /**
   * 取一次**反弹动画**的播放权。
   *
   * 只限流视觉，不限流伤害：护盾全吸收时玩家不掉血、也就没有 0.6 秒无敌帧，
   * 站进敌群里接触伤害能逐帧打上来 —— 每发都放一圈白光会把战场糊成一片白。
   * 冷却时长见 `SHIELD_REFLECT.fxCooldown`，玩家从护盾内圈的充能弧上能看到状态。
   *
   * @returns true = 这一发可以播完整特效
   */
  private takeReflectFxSlot(force = false): boolean {
    if (!force && this.shieldReflectFxCd > 0) return false;
    this.shieldReflectFxCd = SHIELD_REFLECT.fxCooldown;
    return true;
  }

  /**
   * 受伤。
   * `origin` 为攻击者 / 攻击来源的位置，仅供受击响应类法术（罡气反震）取朝向。
   * 拿不到时留空，由 `lastNearest` 兜底。
   */
  /**
   * DoT 专用的护盾吸收：火盾 → 忘川 → 土行护盾，返回穿透到生命的那部分。
   *
   * 为什么不复用 `takeDamage`：燃烧是**逐帧**结算的（一 tick 常常只有零点几点），
   * 照搬直伤流程会每一帧 emit 一次 `earth-shield-reflect` —— 反弹伤害变成持续免费输出，
   * 屏幕上还会糊一层白光。所以这里只扣护盾值：打空照样进入冷却恢复、忘川照样碎裂，
   * 但**不结算反弹**（反弹属于「挨了一发」的奖励，不属于每秒十几跳的 DoT）。
   */
  private absorbDotByShields(amount: number): number {
    let left = amount;
    if (this.fireShield > 0) {
      const a = Math.min(this.fireShield, left);
      this.fireShield -= a;
      left -= a;
    }
    if (left > 0 && this.voidShield > 0) {
      const a = Math.min(this.voidShield, left);
      this.voidShield -= a;
      left -= a;
      if (this.voidShield <= 0.001) {
        this.voidShield = 0;
        this.scene.events.emit('void-shield-broken');
      }
    }
    if (left > 0 && this.earthShield > 0) {
      const a = Math.min(this.earthShield, left);
      this.earthShield -= a;
      left -= a;
      if (this.earthShield <= 0.001) {
        this.earthShield = 0;
        this.earthShieldCooldown = this.earthShieldRecoverTime;
      }
    }
    return Math.max(0, left);
  }

  takeDamage(
    amount: number,
    origin?: SpellPoint,
    opts?: {
      /**
       * 跳过五行减伤（`elementReductionTotal` 那一层乘算）。
       *
       * 使用者：金行神使的主 / 副攻击（金行定位「破防」）、雷羽枭的攻击（爪击与冷羽）。
       * 只跳过五行减伤这一项 —— 防御减免、衰弱增伤、护盾吸收与无敌帧都不动。
       */
      ignoreElementReduction?: boolean;
      /**
       * 纯粹伤害（神之手白镰）：跳过衰弱增伤、五行减伤、防御减免，
       * 只保留无敌帧与护盾吸收。
       *
       * 为什么护盾还留着：护盾在本作是一层独立可消耗的「额外血条」，
       * 而不是减伤系数（它按已过减伤的量被吃掉）。纯粹伤害若连护盾都穿，
       * 玩家花卡换来的整套防御在镰刀面前全部作废，只剩无敌帧可读。
       */
      pure?: boolean;
      /**
       * 这一发的来源（谁 + 哪一招），只用于阵亡时的击杀记录归因，
       * 不参与任何数值结算。缺省时死亡记录落「未知敌人 / 未知伤害」。
       */
      source?: DamageOrigin;
    },
  ): boolean {
    // 魔免只作用于 debuff 及其持续伤害，不是通用伤害免疫：本入口故意不检查 magicImmune。
    // 投射物、接触、泰山压顶与其它直接伤害仍走各自既有的无敌帧 / 护盾 / 防御结算。
    if (this.invuln > 0) return false;
    // 磁场护体：触发护盾抵挡一次
    if (this.stats.hasShield && this.shieldCooldown <= 0 && !this.shieldActive) {
      this.shieldActive = true;
      this.shieldTimer = 1.5;
      this.shieldCooldown = 8;
      // 0.3 → 0.6（v0.9.9）：护盾触发点正是「被贴脸打中」的时刻，
      // 0.3 秒不够走出包围圈，玩家常常在护盾消失的同一帧再吃一发。
      this.invuln = 0.6;
      return false;
    }
    if (this.shieldActive) return false;

    // 衰弱增伤50%（纯粹伤害不吃增伤，也不吃减伤 —— 它按面值落地）
    if (!opts?.pure && !this.magicImmune && DebuffSystem.hasDebuff(this.debuffContainer, 'weaken')) amount *= 1.5;
    // 五行减伤（升级 + 法宝 + 坚震甲胄进化的护盾加成，逐项乘算）
    const elemCut = this.elementReductionTotal;
    if (!opts?.pure && !opts?.ignoreElementReduction && elemCut > 0) amount *= (1 - elemCut);
    // 防御减免（基础+临时+法宝加成+升级加成 + 坚震甲胄进化的护盾防御）。
    // 必须先于护盾：护盾按「已过防御与五行减伤」的伤害被消耗，
    // 否则高防御/高减伤对护盾完全不生效，护盾的实际价值会低于面板。
    if (!opts?.pure) amount = Math.max(1, amount - this.getDefenseTotal());

    // 本次受击被护盾吸收的总伤害：汇总三层护盾（火盾 / 忘川 / 土行护盾）统一抛一次吸收事件，
    // 场景层只据此显示一条「护盾-xx」飘字，避免不同来源各飘各的或漏飘。
    let shieldAbsorbedSum = 0;
    const flushShieldAbsorb = () => {
      if (shieldAbsorbedSum > 0.001) {
        this.scene.events.emit('player-shield-absorb', this.x, this.y, shieldAbsorbedSum);
        shieldAbsorbedSum = 0;
      }
    };

    // 火焰护盾（焚血符进化）：先于土行护盾吸收。
    // 它是 10 秒内会烧尽的临时资源，而土行护盾会自己恢复 —— 先烧临时那层，
    // 土行护盾的「破碎反弹」才不会被白白消耗。
    if (this.fireShield > 0) {
      const absorbed = Math.min(this.fireShield, amount);
      this.fireShield -= absorbed;
      amount -= absorbed;
      shieldAbsorbedSum += absorbed;
      this.scene.events.emit('fire-shield-absorb', this.x, this.y, absorbed);
      // 全吸收：不掉血，但**仍然算挨了一次打** —— 受击反击不该被护盾关掉
      if (amount <= 0.001) {
        flushShieldAbsorb();
        this.respondToHit(0, origin);
        return true;
      }
    }

    // 凡品「渡厄·忘川」：固定 150 点的临时护盾（VOID_SHIELD_VALUE），每 15 秒回满。
    // 排在火盾之后、土行护盾之前 —— 它是最廉价的一层（白送、可再刷），
    // 该先替玩家吃掉伤害；打空即碎，所以「剩多少」是玩家能读到的资源。
    if (this.voidShield > 0) {
      const absorbed = Math.min(this.voidShield, amount);
      this.voidShield -= absorbed;
      amount -= absorbed;
      shieldAbsorbedSum += absorbed;
      this.scene.events.emit('void-shield-absorb', this.x, this.y, absorbed);
      if (this.voidShield <= 0.001) {
        this.voidShield = 0;
        // 碎裂判定交给场景：法宝槽、被动重算都归它管，玩家这里只报事实
        this.scene.events.emit('void-shield-broken');
      }
      // 全吸收：不掉血，但**仍然算挨了一次打**（受击反击照常）
      if (amount <= 0.001) {
        flushShieldAbsorb();
        this.respondToHit(0, origin);
        return true;
      }
    }

    // 土行护盾（商店法术）：抵消伤害+反弹
    if (this.earthShield > 0) {
      if (amount >= this.earthShield) {
        const reflect = this.earthShield;
        shieldAbsorbedSum += reflect;
        this.earthShield = 0;
        this.earthShieldCooldown = this.earthShieldRecoverTime;
        this.invuln = 0.3;
        // 破碎后还有溢出伤害要继续结算，受击反击交给函数末尾统一触发。
        // 破碎动画**强制播放**：这是玩家最需要看到的一下（护盾碎了 + 反弹翻倍），
        // 不能因为刚吸收过一发就把它跳掉。
        this.scene.events.emit(
          'earth-shield-reflect', this.x, this.y, reflect * 2, this.takeReflectFxSlot(true),
        );
        amount -= reflect;
      } else {
        shieldAbsorbedSum += amount;
        this.earthShield -= amount;
        this.scene.events.emit(
          'earth-shield-reflect', this.x, this.y, amount, this.takeReflectFxSlot(),
        );
        // 护盾全吸收：不掉血，但**仍然算挨了一次打**。
        // loss 传 0 —— 「每损失 5% 生命」的进化计数不该因为护盾挨打而推进。
        flushShieldAbsorb();
        this.respondToHit(0, origin);
        return true;
      }
    }
    // 部分吸收后溢出打到生命的情况（如护盾被打穿）：也先统一结算本条护盾吸收飘字
    flushShieldAbsorb();

    // 残影寒潭·护命：必须排在所有减伤 / 防御 / 护盾之后、濒死救援与扣血之前。
    // 此时 `amount` 才是这一发**实际将要扣除的生命**；被护盾完全吸收的分支上面已提前
    // return，不会触发护命，也就不会白白消耗一次抵消。
    // 触发条件：实际伤害严格大于当前生命的 60%；抵消比例 = 60% + 层数 × 4%。
    if (this.frostWardActive && this.hp > 0
      && amount > this.hp * FROST_TRAIL.wardTriggerHpRatio) {
      const wardRatio = Math.min(
        0.95,
        FROST_TRAIL.wardBase
          + Math.max(1, this.frostWardStacks) * FROST_TRAIL.wardPerStack,
      );
      const offset = amount * wardRatio;
      if (offset > 0) {
        amount -= offset;
        this.scene.events.emit('player-frost-ward', this.x, this.y, offset);
      }
    }

    // 濒死插队（剑灵随行）：这一发能把人打死时，先把献祭回血打进来再结算伤害。
    // 只补「差的那一点」：缺 100 血就只烧到够活下来为止，不会为了挡 100 点伤害
    // 把整排剑灵烧光。禁疗 / 已无剑灵时回调返回 0，照常被打死。
    if (this.onLethalRescue && this.hp - amount <= 0) {
      this.onLethalRescue(Math.max(0, amount - Math.max(0, this.hp)));
    }

    this.hp -= amount;
    // 纯表现受击反馈：身体微缩 + 沿远离来源方向的纯视觉后撤（0.6s 无敌帧天然节流）
    this.hitSquashTimer = LIVELY_TUNING.playerHitDur;
    this.hitPushTimer = LIVELY_TUNING.playerHitDur;
    if (origin && Math.hypot(this.x - origin.x, this.y - origin.y) > 1) {
      const len = Math.hypot(this.x - origin.x, this.y - origin.y);
      this.hitPushDirX = (this.x - origin.x) / len;
      this.hitPushDirY = (this.y - origin.y) / len;
    } else {
      this.hitPushDirX = 0; this.hitPushDirY = -0.8;
    }
    this.invuln = 0.6;  // 0.6秒无敌帧，防止被围攻瞬秒
    // 全屏闪红：给受伤一个屏幕级反馈（原先只有自身闪烁）。
    // 只在「较重的一击」（≥3% 最大生命）时触发，避免被杂兵持续擦血时满屏频闪。
    if (amount >= this.stats.maxHp * 0.03) {
      this.scene.cameras.main.flash(100, 255, 59, 59, false);
    }
    // 第三个参数为实际掉血量，仅供飘字系统；护盾恢复等其他 emit 不传，不会显示数字。
    // 第 4/5 个参数是攻击来源坐标，已由本方法的 `respondToHit` 消费（反击方向）。
    this.scene.events.emit('player-hit', this.x, this.y, amount, origin?.x, origin?.y);
    // 受击反击（罡气反震的 onDamaged 触发）+ 进化累积反震（每 5% 生命）
    this.respondToHit(amount, origin);
    if (this.hp <= 0) {
      this.hp = 0;
      // 归因必须在这里登记：amount 是过完减伤 / 防御 / 护盾后真正扣掉的那一份
      this.noteLethal(opts?.source, amount);
      this.scene.events.emit('player-dead');
    }
    return true;
  }

  /** 设置土行护盾（商店法术）；recoverTime 为破碎后的恢复秒数，取自 spell.duration */
  setEarthShield(ratio: number, recoverTime = 5, defenseBonus = 0, elementReduction = 0): void {
    // 护盾上限封顶为最大生命的 120%：护盾值吃法术伤害加成，
    // 后期加成叠高后不加顶会让护盾变成比血条还厚的第二生命条。
    const cap = Math.round(this.stats.maxHp * EARTH_SHIELD_MAX_HP_RATIO);
    this.earthShieldMax = Math.min(cap, Math.round(this.stats.maxHp * ratio));
    this.earthShield = this.earthShieldMax;
    this.earthShieldCooldown = 0;
    this.earthShieldRecoverTime = recoverTime;
    // 进化（坚震甲胄）：护盾存在期间额外防御 / 五行减伤，见 getDefenseTotal 与 elementReductionTotal
    this.shieldDefenseBonus = Math.max(0, defenseBonus);
    this.shieldElementReduction = Math.max(0, Math.min(1, elementReduction));
  }

  /**
   * 同步「渡厄·忘川」的护盾上限（由 GameScene 按已装备件数写入）。
   *
   * 上限只能通过这里改：直接写 `voidShield` 会让「两件 400 → 一件碎掉」
   * 之后仍挂着 400 中的剩余值。上限降低时当前值跟着夹取。
   */
  setVoidShieldMax(max: number): void {
    this.voidShieldMax = Math.max(0, max);
    if (this.voidShield > this.voidShieldMax) this.voidShield = this.voidShieldMax;
  }

  /** 忘川回到满值（每 15 秒一次；没有装备时上限为 0，不做任何事） */
  refreshVoidShield(): void {
    if (this.voidShieldMax > 0) this.voidShield = this.voidShieldMax;
  }

  /** 当前忘川护盾上限（HUD / 验证脚本读它，不直接碰私有字段） */
  get voidShieldCap(): number {
    return this.voidShieldMax;
  }

  /**
   * 当前五行减伤总额（含坚震甲胄进化的护盾加成）。
   *
   * 逐项乘算 `1-(1-升级减伤)(1-护盾减伤)`：两条来源都描述「剩下的伤害再打个折」，
   * 相加会在满层五行护身时把伤害压到接近 0。燃烧与直接伤害共用这一处口径。
   */
  get elementReductionTotal(): number {
    const shield = this.earthShield > 0 ? this.shieldElementReduction : 0;
    // 法宝（镇岳神石）是第三条来源，同样逐项乘算：加到 `stats.elementReduction`
    // 会在每次 applyTreasurePassiveStats 时重复累加，反而把卡片的层数算乱。
    return 1 - (1 - this.stats.elementReduction) * (1 - this.treasureElementReductionBonus) * (1 - shield);
  }

  /**
   * 当前有效防御（面板与结算共用）。
   * 坚震甲胄进化后的加成只在护盾**存在**期间生效 —— 护盾碎了就一起消失，
   * 但数值本身留在 `shieldDefenseBonus` 上，护盾自动恢复时不需要重新施法。
   */
  getDefenseTotal(): number {
    const shieldBonus = this.earthShield > 0 ? this.shieldDefenseBonus : 0;
    // 实时合成，**不读** `defense.extraDefense` 缓存：
    // 选超厚脸皮只改 `stats.defenseAdd`，旧实现要等下一次 applyTreasurePassiveStats
    // 才把这个变化写进 extraDefense —— 表现就是「选了两层，只有一层生效」。
    const extra = this._treasureDefense + this.stats.defenseAdd;
    const rawTotal = this.defense.defense + this.defense.tempDefense + extra + shieldBonus;
    // 锈蚀按「当前全部防御来源合计」实时削减，额外防御同样参与，不依赖快照、不写回字段。
    return Math.max(0, rawTotal - this.rustDefenseCut(rawTotal));
  }

  /**
   * 进化（焚血符）：把本发造成的实际伤害折成火焰护盾。
   *
   * 叠加而不是覆盖（同一发打中一群怪会调用很多次），上限是**面板伤害 × 6**（v1.1.5 起）；
   * 每次获取都**刷新** 10 秒计时 —— 它的含义是「刚打出去的那一发还在烧」。
   */
  public applyFireShield(amount: number): void {
    if (amount <= 0) return;
    this.fireShieldMax = this.stats.damage * EVOLVED.sacrificeShieldCapDamageMul;
    this.fireShield = Math.min(this.fireShieldMax, this.fireShield + amount);
    this.fireShieldTimer = EVOLVED.sacrificeShieldDuration;
  }

  /**
   * 魔免是否生效（巨门化暗进化）。
   * 语义是「暂停已有 debuff 的效果 + 拒绝新的施加」：不清空状态、计时照走，
   * 所以魔免结束时残余的燃烧 / 中毒 / 减速会接着生效，它不等于一键净化。
   */
  public get magicImmune(): boolean {
    return this.magicImmuneTimer > 0 || this.darkHitImmuneTimer > 0;
  }

  /** 叠加魔免时间（每次击杀 +0.2s，上限 10s） */
  public addMagicImmunity(seconds: number): void {
    if (seconds <= 0) return;
    this.magicImmuneTimer = Math.min(
      EVOLVED.darkKillImmunityCap, this.magicImmuneTimer + seconds,
    );
  }

  /**
   * 命中强敌换来的 0.75 秒魔免（巨门化暗进化）。
   * **只刷新不累加**：这一格永远是「最多 0.75 秒」，连打三名神使也不会堆成 2.25 秒。
   */
  public addDarkHitImmunity(seconds: number): void {
    if (seconds <= 0) return;
    this.darkHitImmuneTimer = Math.max(this.darkHitImmuneTimer, seconds);
  }

  /**
   * 进化（罡气反震）：每损失 5% 最大生命自动触发一次反震。
   *
   * 与「受击触发」的正牌反震是两条独立路径：这里**不受** `spell.interval` 的内置冷却
   * 限制，否则高伤连击下「每 5% 一次」的节奏会被冷却整段吞掉。
   *
   * 一次受伤最多补 3 次：单发致命伤害不该同时刷出一屏反击；
   * 超过 3 次的余量直接丢弃，而不是留到下一次受伤继续爆。
   */
  private checkCounterEvolution(loss: number, origin?: SpellPoint): void {
    if (this.counterBursting) return;
    if (this.hp <= 0) return;
    const spell = this.stats.spells.find(s => s.type === 'counter' && s.evolved);
    if (!spell) return;
    const step = this.stats.maxHp * EVOLVED.counterHpLossStep;
    if (step <= 0) return;
    this.counterHpLossAcc += loss;
    if (this.counterHpLossAcc < step) return;
    this.counterBursting = true;
    try {
      let casts = 0;
      while (this.counterHpLossAcc >= step && casts < 3) {
        this.counterHpLossAcc -= step;
        casts++;
        this.castSpell(spell, this.lastNearest, 'onDamaged', origin);
      }
      if (casts >= 3) this.counterHpLossAcc = 0;
    } finally {
      this.counterBursting = false;
    }
  }

  /** 治疗（禁疗状态下无效） */
  heal(amount: number): void {
    // 魔免期间连「已挂上的禁疗」也不生效 —— 与「不受 debuff 影响」同口径
    if (this.healBlockTimer > 0 && !this.magicImmune) return;
    this.hp = Math.min(this.stats.maxHp, this.hp + amount);
  }

  /**
   * 状态抗性：把「施加时长」按 `1 - 抗性` 缩短。
   *
   * 这里是**所有** debuff 时长的唯一来源（禁疗 / 中毒 / 减速 / 燃烧 / 锈蚀 /
   * 眩晕类容器），新增 debuff 只要从这里取时长就自动吃抗性，不会再出现
   * 「某一种状态忘了缩」这种只在特定敌人身上才发现的漏。
   */
  private debuffDuration(duration: number): number {
    return duration * (1 - this.stats.statusResistance);
  }

  /** 施加禁疗 */
  applyHealBlock(duration: number): void {
    if (this.magicImmune) return;
    this.healBlockTimer = Math.max(this.healBlockTimer, this.debuffDuration(duration));
  }

  /**
   * 施加控制类 debuff（眩晕 / 撕裂 / 衰弱 / 重伤）。
   *
   * 与其余 debuff 方法一样在 Player 里收口：`GameScene.applyPlayerDebuff` 只做转发，
   * 时长缩短不会散落到场景代码里，也就不会漏掉某一条施加路径。
   *
   * @param source 施加者 + 招式（击杀记录归因用；只有撕裂会打死人）
   */
  applyControlDebuff(type: DebuffType, duration: number, source?: DamageOrigin): void {
    if (this.magicImmune) return;
    DebuffSystem.applyDebuff(this.debuffContainer, type, this.debuffDuration(duration), source);
  }

  /** 施加中毒（每秒扣除 ratio × maxHp） */
  applyPoison(ratio: number, duration: number, source?: DamageOrigin): void {
    if (this.magicImmune) return;
    this.poisonDpsRatio = Math.max(this.poisonDpsRatio, ratio);
    this.poisonTimer = Math.max(this.poisonTimer, this.debuffDuration(duration));
    if (source) this.poisonSource = source;
  }

  /** 施加减速（水行符箓） */
  public slowMul = 1.0;
  public slowTimer = 0;
  /** 磁场转动（氪命爆种）是否生效：普攻按等级额外增加 1 / 2 / 3 倍伤害（magneticBurstMul） */
  public magneticBoost = false;
  /**
   * 法宝提供的**普攻攻速**倍率（造化玉碟 +30%）。
   * 与 `treasureBasicAttackDamageMul` 同构：单存一份、由 GameScene 写入，
   * 不并进 `stats.attackSpeed`（那是升级卡累积乘算出来的值，并进去会重复累乘）。
   */
  public treasureBasicAttackSpeedMul = 1;
  /** 太虚交翦：普通雷弹是否带斩杀（50% 几率秒杀非 BOSS / BOSS 额外 1% 最大生命） */
  public boltExecute = false;
  /** 磁场转动剩余时间 */
  public magneticBoostTimer = 0;
  /** 防御属性（每升一级+1；extraDefense 汇总法宝带来的常驻加成） */
  public defense: IDefensible = DefenseSystem.createDefense();
  /**
   * 法宝与升级提供的常驻防御加成。
   * 底层存放在 defense.extraDefense，由 DefenseSystem 统一参与减伤计算，
   * 避免额外维护一份与 defense 脱节的数值。
   */
  public get treasureDefenseBonus(): number {
    return this._treasureDefense;
  }
  public set treasureDefenseBonus(v: number) {
    this._treasureDefense = v;
    // extraDefense 只作镜像值，供不掌握 `stats.defenseAdd` 的通用读取者使用；
    // 玩家自己的结算一律走 getDefenseTotal 的实时合成，不依赖这里的缓存是否新鲜。
    this.defense.extraDefense = v + this.stats.defenseAdd;
  }
  /** 法宝常驻防御（不含升级卡的 `stats.defenseAdd`） */
  private _treasureDefense = 0;
  /** Debuff 容器 */
  public debuffContainer: IDebuffable = DebuffSystem.createDebuffs();
  applySlow(mul: number, duration: number): void {
    if (this.magicImmune) return;
    if (mul < this.slowMul) this.slowMul = mul;
    this.slowTimer = Math.max(this.slowTimer, this.debuffDuration(duration));
  }

  /**
   * 施加一层燃烧（火行神使攻击 / 妖蝠接触 / 火行范围法术）。
   *
   * 每次调用都是**新的一层**：层内保留自己的 dps 与时长，各自倒计时、各自结算，
   * 所以「2 秒的小火」不会把「5 秒的大火」覆盖掉，两者会同时跳伤害。
   * 满层（`BURN_DEBUFF.maxStacks`）后按「剩余总伤害最低」替换；
   * 新层连最弱的一层都不如时直接丢弃，避免廉价小火反复顶掉高伤层。
   *
   * @param source 施加者 + 招式（击杀记录归因用，随层保存）
   */
  applyBurn(dps: number, duration: number, source?: DamageOrigin): void {
    if (this.magicImmune) return;
    addBurnStack(this.burnStacks, dps, this.debuffDuration(duration), source);
  }

  /** 清空全部燃烧层（净化类效果走这里，避免只清掉一半状态） */
  clearBurn(): void {
    this.burnStacks.length = 0;
  }

  /**
   * 净化**全部** debuff（凡品「奶酪盾」碎裂时触发）。
   *
   * 与沧溟引潮的「按层驱散」不同：这里一次性清空。触发条件本身就是「残血挨打」，
   * 玩家用一整件法宝换来的救命窗口，只清一层没有意义。
   * 覆盖：撕裂 / 眩晕 / 衰弱 / 重伤（debuffContainer）、燃烧层、中毒、减速、禁疗、锈蚀。
   *
   * **必须先净化再回血**：禁疗还在时 `heal()` 会被直接挡掉，奶酪盾的 300 就白给了。
   */
  cleanseAllDebuffs(): void {
    this.debuffContainer.debuffs.length = 0;
    this.clearBurn();
    this.poisonTimer = 0;
    this.poisonDpsRatio = 0;
    this.slowTimer = 0;
    this.slowMul = 1;
    this.healBlockTimer = 0;
    if (this.rustTimer !== undefined || this.rustStacks !== undefined) this.clearRust();
  }

  /**
   * 境界升级：每涨一级的固定成长。
   *
   * **只有真正涨境界时才调**（GameScene.gainXP 里 level 自增的那一处）。
   * 拿升级卡 / 天劫奖励 / 坊市买法术 / 神使馈赠都**不再**走这里 ——
   * 那些是「换构筑」，不该顺带白送生命、防御、伤害与拾取范围，
   * 否则买得越多、属性涨得越离谱，与境界等级彻底脱钩。
   */
  onLevelUp(): void {
    const hpRatio = this.hp / this.stats.maxHp;
    // 每级 +15 最大生命，并按「当前比例 +10%」补一口血
    this.stats.maxHp += 15;
    this.hp = this.stats.maxHp * Math.min(1, hpRatio + 0.1);
    // 每级 +1 防御
    this.defense.defense += 1;
    // 每级 +1 基础伤害
    this.stats.damage += 1;
    // 每级 +10 拾取范围
    this.stats.pickupRange += 10;
    // 每级 +0.5 每秒生命恢复（让等级本身也承担续航，不只是数值）
    this.stats.hpRegen += PLAYER_LEVEL_REGEN_GROWTH;
  }

  /**
   * 拿到升级卡 / 天劫奖励 / 坊市法术后的同步（**不含**境界成长）。
   *
   * 派生值本身每帧现读 stats（光环半径、拾取范围、防御汇总见
   * GameScene.applyTreasurePassiveStats），这里只处理「上限变了，当前血量要跟上」：
   * 加生命上限的卡不该让玩家凭空变虚 —— 与法宝同一口径，只补差额。
   *
   * @param maxHpBefore 应用这张卡之前的生命上限；不传则只做上限夹取
   */
  onUpgrade(maxHpBefore?: number): void {
    if (maxHpBefore !== undefined) {
      const diff = this.stats.maxHp - maxHpBefore;
      if (diff > 0) this.hp += diff;
    }
    this.hp = Math.min(this.hp, this.stats.maxHp);
  }

  /** 销毁 */
  destroy(fromScene?: boolean): void {
    this.auraGfx.destroy();
    this.shadow.destroy();
    this.bodyArt.destroy();
    this.bodyRim.destroy();
    this.glowGfx.destroy();
    this.shieldGfx.destroy();
    this.magicBellArt.destroy();
    this.shieldBaguaArt.destroy();
    this.yinFishWhite.destroy();
    this.yinFishBlack.destroy();
    super.destroy(fromScene);
  }
}
