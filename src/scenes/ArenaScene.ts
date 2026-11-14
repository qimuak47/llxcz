import { viewW, viewH, applyRenderScale, snapFollowCamera, setFollowBounds } from '../utils/render';
/**
 * 论星武会场景
 *
 * 固定 1200×1200 单屏竞技场，7 波淘汰赛（1 场海选混战 + 6 场单挑），每波后进入商店。
 *
 * 与主线的复用关系：
 *   - 属性/法术/法宝数据全部来自主线系统（UpgradeSystem / TreasureSystem）
 *   - 法术由 ArenaPlayer 按 SpellDef 触发，本场景只负责"按 type 落地成具体效果"
 *   - 法宝常驻属性与法术加成的计算在 TreasureSystem，本场景只做幂等刷新
 *   - 法宝主动特效读取 TreasureEffect.special + specialCooldown，与主线同构
 *
 * 竞技场独有：混战（敌人互相攻击）、符箓（消耗品）、七波淘汰赛结构、灵力机制。
 */
import Phaser from 'phaser';
import { ArenaPlayer } from '../entities/ArenaPlayer';
import { ArenaEnemy } from '../entities/ArenaEnemy';
import { SpellProjectile } from '../entities/SpellProjectile';
import { FireVortex, spawnVortexBurst } from '../entities/FireVortex';
import { SwordSpiritGroup } from '../entities/SwordSpirit';
import { PullField, PullTarget } from '../entities/PullField';
import { FrostPatch, FrostTarget } from '../systems/FrostPatch';
import { BOUNCE_SWORD, FROST_TRAIL, MIRROR_BLADE } from '../systems/SpellConstants';
import { PlayerStats } from '../systems/UpgradeSystem';
import {
  ARENA_WAVES, ARENA_W, ARENA_H, ARENA_SPIRIT_PER_KILL, ARENA_KARMA_PER_KILL,
} from '../systems/ArenaConfig';
import { getArenaCharacter, ArenaCharacterDef } from '../systems/ArenaCharacters';
import { rollBrawlEnemies, rollDuelEnemy, ArenaEnemyDef } from '../systems/ArenaEnemies';
import { VirtualJoystick } from '../systems/VirtualJoystick';
import { Element, ELEMENT_COLORS, elementMultiplier } from '../systems/ElementSystem';
import { WorldSpellEffect, planVolleyShots } from '../systems/SpellRuntime';
import {
  MARK_TUNING, ReactionDef,
  addThunderMark, applyElementMark,
} from '../systems/MarkSystem';
import { spawnWoodDrainField } from '../systems/WoodDrainField';
import { TalismanInventory, getTalisman } from '../systems/ArenaTalismans';
import { Treasure, GREEN_TIME_FIXED_SPEED } from '../systems/TreasureSystem';
import { SaveSystem } from '../systems/SaveSystem';
import { getSafeViewport, invalidateSafeAreaCache } from '../utils/safeArea';
import { uiScale, scaledFont } from '../utils/responsive';

import { COLORS } from '../utils/colors';
import { WORLD_DEPTH, UI_DEPTH } from '../utils/depth';
import { bakeCanvasTexture } from '../utils/artCache';
import { createIconButton, IconButtonHandle } from '../ui/IconButton';
import { hpBarFillWidth, paintHpBarFill, paintHpBarFrame } from '../ui/HpBar';
import { createStatChip, StatChipHandle } from '../ui/StatChip';
/** 敌人贴身接触伤害系数（每秒，乘敌人伤害） */
const CONTACT_DAMAGE_RATE = 0.3;
/** 敌人贴身判定距离 */
const CONTACT_RANGE = 40;
/** 雷决云拳击参数（近战手感调参集中于此） */
const PUNCH_RANGE = 150;         // 触达距离
const PUNCH_WIDTH = 50;          // 判定宽度
const PUNCH_KNOCKBACK = 260;     // 命中后对敌人的击退初速度
const PUNCH_LUNGE_SPEED = 240;   // 命中后自身前冲初速度
const PUNCH_LUNGE_TIME = 0.1;    // 前冲持续时间（秒）

/** 混战重选目标间隔（秒）——降低 O(n²) 目标搜索的频率 */
const RETARGET_INTERVAL = 0.25;

export class ArenaScene extends Phaser.Scene {
  private player!: ArenaPlayer;
  private stats!: PlayerStats;
  private char!: ArenaCharacterDef;
  private enemies!: Phaser.Physics.Arcade.Group;
  private spellProjectiles!: Phaser.Physics.Arcade.Group;
  /** 火焰漩涡（商店法术「火焰漩涡」命中后生成） */
  private fireVortices!: Phaser.GameObjects.Group;
  /** 残影寒潭的冰面 / 聚引场 / 剑灵：持续对象，create 清空、shutdown 销毁 */
  private frostPatches: FrostPatch[] = [];
  private pullFields: PullField[] = [];
  private swordSpirits!: SwordSpiritGroup;
  private currentWave = 0;
  private waveActive = false;
  private kills = 0;
  private joystick!: VirtualJoystick;
  /** 视口变化处理（保存引用以便 shutdown 时移除监听器） */
  private onViewportResize = (): void => {
    applyRenderScale(this, 'follow');
    setFollowBounds(this, 0, 0, ARENA_W, ARENA_H);
    snapFollowCamera(this, this.player.x, this.player.y);
    this.joystick?.relayout();
    this.relayoutHud();
  };
  private isTouch = false;
  private characterId = 'leijueyun';
  private paused = false;

  /** 法宝主动特效冷却计时（key = 法宝 id） */
  private treasureSpecialTimers: Record<string, number> = {};
  /** 混战目标缓存，按 RETARGET_INTERVAL 刷新 */
  private enemyTargets = new Map<ArenaEnemy, { x: number; y: number }>();
  private retargetTimer = 0;

  /** 太极：烘焙成一张纹理后按贴图整体旋转（原来每帧重画 10 条 arc + 两个大填充） */
  private taijiImg!: Phaser.GameObjects.Image;
  /** 太极外圈（静态，只画一次） */
  private taijiRings!: Phaser.GameObjects.Graphics;
  /** 太极外圈刻度（随太极以 0.2 倍速旋转，靠 Graphics.setRotation 实现，不重绘） */
  private taijiTicks!: Phaser.GameObjects.Graphics;
  private borderGfx!: Phaser.GameObjects.Graphics;
  private borderPhase = 0;
  private taijiPhase = 0;

  // ===== HUD =====
  private waveText!: Phaser.GameObjects.Text;
  /** 血条：静态框体 + 填充 + 高光三层，填充只在比例变化时重绘 */
  private hpFrame!: Phaser.GameObjects.Graphics;
  private hpFill!: Phaser.GameObjects.Graphics;
  private hpGloss!: Phaser.GameObjects.Graphics;
  private hpText!: Phaser.GameObjects.Text;
  /** 右上角「岁铢 / 敌人」胶囊（与主线竖屏同一组件） */
  private topChip!: StatChipHandle;
  private spiritText!: Phaser.GameObjects.Text;
  private hudButtons: IconButtonHandle[] = [];
  /** 上次绘制的血条宽度，用于跳过重复重绘 */
  private lastHpDrawW = -1;
  private lastShieldDrawW = -1;
  private uiPanel: Phaser.GameObjects.Container | null = null;

  private talismanInventory: TalismanInventory = {};

  constructor() {
    super('Arena');
    this.isTouch = typeof window !== 'undefined'
      && (('ontouchstart' in window) || navigator.maxTouchPoints > 0);
  }

  create(): void {
    invalidateSafeAreaCache();

    // 注意字段初始化顺序：先确定角色，再校验 stats，否则无法在缺失时按角色补默认值
    this.characterId = (this.registry.get('arenaCharId') as string) ?? 'leijueyun';
    this.char = getArenaCharacter(this.characterId);
    this.currentWave = (this.registry.get('arenaWave') as number) ?? 0;
    this.kills = (this.registry.get('arenaKills') as number) ?? 0;
    this.talismanInventory = (this.registry.get('arenaTalismans') as TalismanInventory) ?? {};

    // 未经选角直接进入时按当前角色初始化，避免空引用
    this.stats = (this.registry.get('arenaStats') as PlayerStats | undefined) ?? this.char.createStats();

    this.physics.world.setBounds(0, 0, ARENA_W, ARENA_H);
    // 边界等相机切到超采样后再设（setFollowBounds 需要知道缩放后的尺寸）

    this.cameras.main.setBackgroundColor('#1a0a2e');

    // 背景层
    this.createTaiji();
    this.borderGfx = this.add.graphics().setDepth(1);

    // 玩家
    this.player = new ArenaPlayer(
      this, ARENA_W / 2, ARENA_H / 2, this.stats,
      this.characterId, this.char.appearance, this.char.maxSpirit,
      this.char.attackInterval, this.char.attackType,
    );
    this.player.hp = (this.registry.get('arenaHp') as number) ?? this.player.effectiveMaxHp;
    this.player.spirit = (this.registry.get('arenaSpirit') as number) ?? 0;
    // 法宝加成幂等应用一次（后续装备变化时再刷新）
    this.player.refreshTreasureBonuses();
    this.cameras.main.startFollow(this.player, true, 0.1, 0.1);
    applyRenderScale(this, 'follow');
    setFollowBounds(this, 0, 0, ARENA_W, ARENA_H);
    snapFollowCamera(this, this.player.x, this.player.y);

    // 实体组
    this.enemies = this.physics.add.group();
    this.spellProjectiles = this.physics.add.group();
    this.fireVortices = this.add.group();
    // 持续对象：数组随场景重建，必须在这里清空
    this.frostPatches.length = 0;
    this.pullFields.length = 0;
    this.swordSpirits = new SwordSpiritGroup(this);

    this.setupOverlaps();

    // 摇杆（自行判定是否触屏设备显示）
    this.joystick = new VirtualJoystick(this);
    // 同 GameScene：全局监听器需在 shutdown 显式卸载，否则场景关闭后仍会触发
    this.scale.on('resize', this.onViewportResize);
    this.events.once('shutdown', () => {
      this.scale.off('resize', this.onViewportResize);
      // 持续对象主动销毁：Phaser 复用同一场景实例，留着就是拿着已销毁的贴图
      for (const p of this.frostPatches) p.destroy();
      this.frostPatches.length = 0;
      for (const f of this.pullFields) f.destroy();
      this.pullFields.length = 0;
      this.swordSpirits.clear();
    });

    this.createHud();
    this.createEvents();

    this.startWave();
  }

  // ==================== 碰撞 ====================

  private setupOverlaps(): void {
    // ===== 实体互相推挤 =====
    // 原先只有 overlap（穿透判定），没有任何 collider —— 所有单位可以叠在同一点。
    // 这里给「敌人之间」和「玩家 vs 敌人」加实心碰撞；玩家 body 是 immovable，
    // 撞上去是把对方推开，不会被小怪卡住走位。
    // 已死亡的敌人还在播放死亡特效时不应挡路，用 processCallback 过滤。
    const alive = (o: unknown): boolean => !(o as ArenaEnemy).isDead;
    this.physics.add.collider(this.enemies, this.enemies, undefined,
      (a, b) => alive(a) && alive(b));
    this.physics.add.collider(this.player, this.enemies, undefined,
      (_p, e) => alive(e));

    // 玩家投射物 → 敌人
    this.physics.add.overlap(this.spellProjectiles, this.enemies, (proj, enemy) => {
      const p = proj as SpellProjectile;
      const e = enemy as ArenaEnemy;
      if (p.fromEnemy) return;
      if (!e.active || e.isDead) return;
      // 定身判定先于 onHit：onHit 会施加本发的定身，之后再看就永远是「已定身」
      const wasRooted = p.freezeOnHit && p.bonusVsRooted && e.slowMul <= 0.02;
      // onHit 内部按 hitSet 去重，并施加减速/定身/中毒等命中效果
      if (p.onHit(e)) return;
      const dmg = p.damage * elementMultiplier(p.element, e.element as Element);
      e.takeDamage(dmg);
      // 进化（定身寒针）：打已定身的目标追加一次同额伤害（死亡由 resolveDeaths 统一结算）
      if (wasRooted && !e.isDead) {
        e.takeDamage(dmg);
        this.showFloatText(e.x, e.y - 34, '寒针追伤', '#4fc3f7');
      }
      this.drawHitFx(e.x, e.y, ELEMENT_COLORS[p.element]);
      this.applyHitMarks(e, p.element);
      p.destroy();  // 竞技场维持原行为：命中即消失（不穿透）
    });

    // 敌方投射物 → 玩家
    this.physics.add.overlap(this.spellProjectiles, this.player, (proj) => {
      const p = proj as SpellProjectile;
      if (!p.fromEnemy) return;
      if (this.player.isDead) return;
      // 化镜为刃：触发时这一发**伤害减半**，结算完之后弹体反向飞回。
      // 打折必须先于 takeDamage 决定 → 先 peek 一次可用性（不消费冷却），
      // 真正的消费在下面的 tryDeflectProjectile。
      const raw = p.damage * elementMultiplier(p.element, this.player.element);
      const guarded = p.canDeflect() && this.player.canDeflect();
      this.player.takeDamage(
        guarded ? raw * MIRROR_BLADE.damageTakenMul : raw,
        { x: p.x, y: p.y },
      );
      this.drawHitFx(this.player.x, this.player.y, ELEMENT_COLORS[p.element]);
      if (!this.player.isDead) {
        if (this.tryDeflectProjectile(p)) return;
      }
      p.destroy();
    });

    // 敌方投射物 → 敌人（混战）
    this.physics.add.overlap(this.spellProjectiles, this.enemies, (proj, enemy) => {
      const p = proj as SpellProjectile;
      const e = enemy as ArenaEnemy;
      if (!p.fromEnemy) return;
      if (p.ownerEnemy === e) return;  // 不打自己
      if (!e.active || e.isDead) return;
      if (p.onHit(e)) return;
      e.takeDamage(p.damage * elementMultiplier(p.element, e.element as Element));
      this.drawHitFx(e.x, e.y, ELEMENT_COLORS[p.element]);
      p.destroy();
    });
  }

  /**
   * 化镜为刃的落地（竞技场）：把敌方弹体偏转回敌方。
   * 调用方已经先结算过本次伤害 —— 偏转只改写弹体归属，不免伤。
   * 与主线同名方法保持同一手感；竞技场没有土墙，只有「命中玩家」这一个入口。
   */
  private tryDeflectProjectile(p: SpellProjectile): boolean {
    // 先判断能否偏转，再消费冷却
    if (!p.canDeflect()) return false;
    const damage = this.player.consumeDeflectCharge();
    if (damage === null) return false;
    if (!p.deflect(damage)) return false;
    this.drawRingFx(p.x, p.y, 40, COLORS.ELEMENT_EARTH);
    this.showFloatText(this.player.x, this.player.y - 34, '化镜为刃', '#a1887f');
    return true;
  }

  // ==================== 事件 ====================

  private createEvents(): void {
    // 清除上一次进入本场景时注册的自定义事件。
    // Phaser 的 scene.start 重建场景时不会自动移除用户监听器，
    // 每通过一波都会重进本场景，不清理会导致监听器线性累积
    // （第 N 波时一次敌方施法会发射 N 发投射物）。
    // 注意不能 removeAllListeners() 全清，会连带清掉 Phaser 内部事件。
    const customEvents = [
      'arena-enemy-spell', 'arena-player-attack',
      'arena-enemy-aura', 'arena-enemy-summon', 'spawn-fire-vortex',
      'arena-hp-cost',
    ];
    for (const evt of customEvents) {
      this.events.removeAllListeners(evt);
    }

    // 敌人施法
    this.events.on('arena-enemy-spell', (
      x: number, y: number, vx: number, vy: number,
      dmg: number, element: string, projectileCount: number, ownerEnemy: unknown,
    ) => {
      for (let i = 0; i < Math.max(1, projectileCount); i++) {
        const spread = projectileCount > 1 ? (i - (projectileCount - 1) / 2) * 0.2 : 0;
        const a = Math.atan2(vy, vx) + spread;
        const speed = Math.hypot(vx, vy);
        const proj = new SpellProjectile(
          this, x, y, Math.cos(a) * speed, Math.sin(a) * speed, dmg, element as Element,
        );
        proj.fromEnemy = true;
        proj.ownerEnemy = ownerEnemy as ArenaEnemy;
        if (element === 'water') proj.isEnemyWater = true;
        else if (element === 'metal') proj.isEnemyMetal = true;
        this.addProjectile(proj, Math.cos(a) * speed, Math.sin(a) * speed);
      }
      this.drawCastFx(x, y, element);
    });

    // 玩家普通攻击
    this.events.on('arena-player-attack', (
      x: number, y: number, dirX: number, dirY: number, dmg: number, attackType: string,
    ) => {
      if (attackType === 'punch') this.doPunchAttack(x, y, dirX, dirY, dmg);
      else if (attackType === 'water_bubble') this.doWaterBubble(x, y, dirX, dirY, dmg);
    });

    // 玩家五行法术：ArenaPlayer 已通过 SpellRuntime 算好效果，场景只负责落地
    this.events.on('spell-effects', (effects: WorldSpellEffect[]) => {
      this.applySpellEffects(effects);
    });

    // 法术自损（焚血符）：单独一条事件，不与「受伤」混用
    this.events.on('arena-hp-cost', (x: number, y: number, cost: number) => {
      if (cost < 1) return;
      this.showFloatText(x, y - 14, `-${Math.round(cost)}`, '#ff7043');
    });

    // 火焰漩涡：火球命中后在爆点生成持续漩涡（range 已含法宝范围加成）
    this.events.on('spawn-fire-vortex', (
      x: number, y: number, range: number, duration: number, dps: number,
    ) => {
      const vortex = new FireVortex(this, x, y, duration, dps, 'fire', undefined, range);
      this.fireVortices.add(vortex);
      spawnVortexBurst(this, null, x, y, range, 'fire');
    });

    // 敌人光环
    this.events.on('arena-enemy-aura', (x: number, y: number, range: number, dmg: number, element: string) => {
      const d = Phaser.Math.Distance.Between(x, y, this.player.x, this.player.y);
      if (d < range && !this.player.isDead) {
        this.player.takeDamage(
          dmg * elementMultiplier(element as Element, this.player.element),
          { x, y },
        );
        this.drawHitFx(this.player.x, this.player.y, COLORS.DANGER);
      }
      const ring = this.add.circle(x, y, 10, 0xff5722, 0.3).setStrokeStyle(3, COLORS.LIGHTNING, 0.6).setDepth(12);
      this.tweens.add({ targets: ring, scale: range / 10, alpha: 0, duration: 500, onComplete: () => ring.destroy() });
    });

    // 敌人召唤
    this.events.on('arena-enemy-summon', (x: number, y: number) => {
      const summons: { name: string; element: Element; color: number; ox: number }[] = [
        { name: '铁脊虬龙', element: 'wood', color: 0x2e7d32, ox: 60 },
        { name: '七炁奎娄', element: 'metal', color: 0xb0bec5, ox: -60 },
      ];
      for (const s of summons) {
        const def: ArenaEnemyDef = {
          id: 'summon_' + s.name,
          name: s.name,
          tier: 'normal',
          element: s.element,
          damage: 40,
          spirit: 30,
          hp: 500,
          defense: 10,
          speed: 200,
          behavior: 'aggressive',
          attackInterval: 2,
          spellLevel: 1,
          spellType: 'metal',
          color: s.color,
          appearance: 'disciple',
        };
        const summon = new ArenaEnemy(this, x + s.ox, y, def);
        summon.isSummon = true;
        this.enemies.add(summon);
      }
      const ring = this.add.circle(x, y, 10, COLORS.GREEN, 0.5).setStrokeStyle(4, COLORS.WHITE, 0.8).setDepth(WORLD_DEPTH.FX);
      this.tweens.add({ targets: ring, scale: 5, alpha: 0, duration: 600, onComplete: () => ring.destroy() });
    });
  }

  // ==================== 法术派发 ====================

  /**
   * 世界效果落地：不再按 spell.id / type 分发，只按 effect.kind 执行。
   * 法术的"打什么、打多远、打几次"全部由 SpellRuntime.planSpell 决定，
   * 本场景只保留竞技场这一侧的表现差异（单屏尺度、墙降级为 AOE、标记发黑刀等）。
   */
  private applySpellEffects(effects: WorldSpellEffect[]): void {
    for (const effect of effects) this.applySpellEffect(effect);
  }

  private applySpellEffect(effect: WorldSpellEffect): void {
    const element = effect.element;
    switch (effect.kind) {
      case 'projectile': {
        const proj = new SpellProjectile(
          this, effect.x, effect.y, effect.vx, effect.vy, effect.damage, element,
        );
        if (element === 'metal') proj.maxPierceOverride = 3;
        // 回旋炎波：两场景同一份实现（反弹次数 / 重复命中冷却都在弹体上）
        if (effect.bounces && effect.bounces > 0) {
          proj.setHitRadius(BOUNCE_SWORD.hitRadius);
          proj.setBouncing(effect.bounces, effect.rehitCooldown ?? 0, BOUNCE_SWORD.life);
        } else if (effect.hitRadius) {
          proj.setHitRadius(effect.hitRadius);
        }
        // 青玉飞剑（剑灵随行的弹体）：配色跟着剑灵走，与主线同一条规则
        if (effect.jadeBlade) proj.isJadeBlade = true;
        this.addProjectile(proj, effect.vx, effect.vy);
        break;
      }
      case 'aoe': {
        this.aoeDamage(effect.x, effect.y, effect.radius, effect.damage, element);
        for (const e of this.livingEnemies()) {
          if (Phaser.Math.Distance.Between(effect.x, effect.y, e.x, e.y) >= effect.radius) continue;
          if (effect.slow) e.applySlow(effect.slow.mul, effect.slow.duration);
          if (effect.knockback) {
            const a = Phaser.Math.Angle.Between(effect.x, effect.y, e.x, e.y);
            e.applyKnockback(Math.cos(a) * effect.knockback, Math.sin(a) * effect.knockback);
          }
        }
        this.drawRingFx(effect.x, effect.y, effect.radius, ELEMENT_COLORS[element]);
        break;
      }
      case 'cone': {
        this.coneDamage(
          effect.x, effect.y, effect.angle, effect.radius, effect.halfAngle,
          effect.damage, element,
        );
        const fx = this.add.graphics().setDepth(WORLD_DEPTH.FX);
        fx.fillStyle(ELEMENT_COLORS[element], 0.35);
        fx.slice(
          effect.x, effect.y, effect.radius,
          effect.angle - effect.halfAngle, effect.angle + effect.halfAngle, false,
        );
        fx.fillPath();
        this.tweens.add({ targets: fx, alpha: 0, duration: 250, onComplete: () => fx.destroy() });
        this.cameras.main.shake(80, 0.004);
        break;
      }
      case 'freeze': {
        for (let i = 0; i < effect.directions; i++) {
          const a = (i / effect.directions) * Math.PI * 2;
          const proj = new SpellProjectile(
            this, effect.x, effect.y,
            Math.cos(a) * effect.speed, Math.sin(a) * effect.speed,
            effect.damage, element,
          );
          proj.freezeOnHit = true;
          proj.freezeDuration = effect.freezeDuration;
          proj.isIceNeedle = true;
          proj.bonusVsRooted = effect.bonusVsRooted === true;
          proj.setHitRadius(effect.hitRadius);
          proj.maxPierceOverride = 99;
          this.addProjectile(proj, Math.cos(a) * effect.speed, Math.sin(a) * effect.speed);
        }
        break;
      }
      case 'volley': {
        // 与主线同一套分配规则（planVolleyShots）：先一名一发，
        // 目标不够时剩下的全部压给最近那名 —— 单体战里层数才真正兑现。
        const targets = this.livingEnemies()
          .map(e => ({ e, d: Phaser.Math.Distance.Between(effect.x, effect.y, e.x, e.y) }))
          .sort((a, b) => a.d - b.d)
          .slice(0, effect.count);
        if (targets.length === 0) break;
        for (const shot of planVolleyShots(targets.length, effect.count)) {
          const e = targets[shot.targetIndex].e;
          const angle = Phaser.Math.Angle.Between(effect.x, effect.y, e.x, e.y) + shot.angleOffset;
          const proj = new SpellProjectile(
            this, effect.x, effect.y,
            Math.cos(angle) * effect.speed, Math.sin(angle) * effect.speed,
            effect.damage, element,
          );
          proj.setHitRadius(effect.hitRadius);
          proj.isVolleyBlade = true;
          this.addProjectile(proj, Math.cos(angle) * effect.speed, Math.sin(angle) * effect.speed);
        }
        break;
      }
      case 'wall': {
        // 竞技场单屏：土墙降级为一次土行范围伤害（既有差异）
        this.aoeDamage(effect.x, effect.y, effect.radius, effect.damage, element);
        this.drawRingFx(effect.x, effect.y, effect.radius, ELEMENT_COLORS[element]);
        break;
      }
      case 'vortex': {
        const proj = new SpellProjectile(
          this, effect.x, effect.y, effect.vx, effect.vy, effect.damage, element,
        );
        proj.isFireball = true;
        proj.isFireballVisual = true;
        proj.vortexRange = effect.radius;
        proj.vortexDuration = effect.duration;
        proj.vortexDps = effect.damage * effect.dpsRatio;
        this.addProjectile(proj, effect.vx, effect.vy);
        break;
      }
      case 'drain': {
        const dealt = this.aoeDamage(effect.x, effect.y, effect.radius, effect.damage, element);
        spawnWoodDrainField(
          this, null, effect.x, effect.y, effect.radius, effect.duration, () => this.player,
        );
        if (dealt > 0) {
          const before = this.player.hp;
          this.player.heal(dealt * effect.ratio);
          const healed = this.player.hp - before;
          if (healed >= 1) {
            this.showFloatText(this.player.x, this.player.y - 36, `+${Math.round(healed)}`, '#81c784');
          }
        }
        break;
      }
      case 'strike': {
        this.drawLightning(effect.tx, effect.ty - 220, effect.tx, effect.ty, COLORS.ELEMENT_METAL);
        this.aoeDamage(effect.tx, effect.ty, effect.splash, effect.damage, element);
        for (const e of this.livingEnemies()) {
          if (Phaser.Math.Distance.Between(effect.tx, effect.ty, e.x, e.y) < effect.splash) {
            e.applySlow(0.15, effect.stunDuration);
          }
        }
        this.drawRingFx(effect.tx, effect.ty, effect.splash, ELEMENT_COLORS[element]);
        break;
      }
      case 'root': {
        this.aoeDamage(effect.x, effect.y, effect.radius, effect.damage, element);
        for (const e of this.livingEnemies()) {
          if (Phaser.Math.Distance.Between(effect.x, effect.y, e.x, e.y) < effect.radius) {
            e.applySlow(0, effect.rootDuration);
          }
        }
        this.drawRingFx(effect.x, effect.y, effect.radius, ELEMENT_COLORS[element]);
        break;
      }
      case 'mark': {
        // 竞技场既有差异：发射一枚黑色刀锋（主线是延迟落点 AOE）
        const angle = Math.atan2(effect.y - this.player.y, effect.x - this.player.x);
        const speed = 900;
        const proj = new SpellProjectile(
          this, this.player.x, this.player.y,
          Math.cos(angle) * speed, Math.sin(angle) * speed,
          effect.damage, element,
        );
        proj.maxPierceOverride = 1;
        proj.isEarthBlade = true;
        this.addProjectile(proj, Math.cos(angle) * speed, Math.sin(angle) * speed);
        break;
      }
      case 'buffFx': {
        this.showFloatText(this.player.x, this.player.y - 34, `+${Math.round(effect.heal)}`, '#66bb6a');
        break;
      }
      case 'shieldFx': {
        const amount = this.player.effectiveMaxHp * effect.ratio;
        this.showFloatText(this.player.x, this.player.y - 34, `护盾 ${Math.round(amount)}`, '#a1887f');
        break;
      }
      case 'sacrifice': {
        // 自损爆发：屏幕级表现（竞技场单屏，全屏 = 整个战场）
        this.cameras.main.flash(160, 255, 96, 32, false);
        this.cameras.main.shake(180, 0.012);
        let kills = 0;
        for (const e of this.livingEnemies()) {
          if (Phaser.Math.Distance.Between(effect.x, effect.y, e.x, e.y) >= effect.radius) continue;
          e.takeDamage(effect.damage * elementMultiplier(effect.element, e.element as Element));
          if (e.isDead) kills++;
          this.drawHitFx(e.x, e.y, ELEMENT_COLORS[element]);
          this.applyHitMarks(e, effect.element);
        }
        if (kills > 0) {
          const before = this.player.hp;
          this.player.heal(this.player.effectiveMaxHp * effect.healOnKillRatio * kills);
          const healed = this.player.hp - before;
          if (healed >= 1) {
            this.showFloatText(this.player.x, this.player.y - 36, `+${Math.round(healed)}`, '#81c784');
          }
        }
        break;
      }
      case 'frostPatch': {
        if (this.frostPatches.length >= FROST_TRAIL.maxPatches) {
          this.frostPatches.shift()?.destroy();
        }
        this.frostPatches.push(new FrostPatch(
          this, effect.x, effect.y, effect.radius, effect.duration, effect.slowMul,
        ));
        break;
      }
      case 'summon': {
        this.swordSpirits.summon(
          effect.x, effect.y, effect.count, effect.damage, effect.element, effect.duration,
        );
        break;
      }
      case 'pullField': {
        this.pullFields.push(new PullField(
          this, effect.x, effect.y, effect.radius, effect.duration,
          effect.pull, effect.tangentMul, null,
          effect.dps, this.pullFieldDamage,
        ));
        break;
      }
    }
    // 冰面每秒铺 4 块，每次再叠一圈施法光效会把地面糊成一片 —— 它自带落冰动画
    if (effect.kind !== 'frostPatch') {
      this.drawCastFx(
        effect.kind === 'mark' ? this.player.x : effect.x,
        effect.kind === 'mark' ? this.player.y : effect.y,
        element,
      );
    }
  }

  /**
   * 命中印记：挂本次元素 → 判定五行反应 → 叠引雷印。
   *
   * 与主线 `GameScene.applyHitMarks` 同源（都走 MarkSystem）。竞技场没有全局
   * `onEnemyHit`，所以在各个伤害入口显式调用 —— 但规则只有一份，不在这里另写。
   */
  private applyHitMarks(e: ArenaEnemy, element: Element): void {
    if (element === 'none') return;
    const reaction = applyElementMark(e.marks, element);
    if (reaction) this.resolveReaction(e, reaction);
    if (this.player.getThunderMarkSpell()) addThunderMark(e.marks);
  }

  /** 五行反应落地：不吃五行相克、不二次挂印记（与主线同一套规则） */
  private resolveReaction(target: ArenaEnemy, def: ReactionDef): void {
    const damage = this.player.stats.damage * def.damageMul;
    const color = ELEMENT_COLORS[def.element] ?? COLORS.LIGHTNING;
    const cx = target.x;
    const cy = target.y;

    const others: ArenaEnemy[] = [];
    if (def.radius > 0) {
      for (const e of this.livingEnemies()) {
        if (e === target) continue;
        if (Phaser.Math.Distance.Between(cx, cy, e.x, e.y) > def.radius) continue;
        others.push(e);
      }
    }
    const picked = def.chainTargets !== undefined
      ? others
        .sort((a, b) =>
          Phaser.Math.Distance.Between(cx, cy, a.x, a.y) -
          Phaser.Math.Distance.Between(cx, cy, b.x, b.y))
        .slice(0, def.chainTargets)
      : others;

    for (const v of [target, ...picked]) {
      if (v.isDead) continue;
      if (damage > 0) {
        v.takeDamage(damage);
        this.drawHitFx(v.x, v.y, color);
      }
      if (def.rootDuration !== undefined) v.applySlow(0, def.rootDuration);
      else if (def.slow) v.applySlow(def.slow.mul, def.slow.duration);
      if (def.knockback) {
        const a = Phaser.Math.Angle.Between(cx, cy, v.x, v.y);
        v.applyKnockback(Math.cos(a) * def.knockback, Math.sin(a) * def.knockback);
      }
      if (def.burnRatio) v.applyPoison(v.maxHp * def.burnRatio, def.burnDuration ?? 3);
      if (def.rust) v.applyRust();
    }

    this.showFloatText(cx, cy - 34, def.name, '#ffd54f');
    this.drawRingFx(cx, cy, Math.max(40, def.radius), color);
  }

  /** 消费引雷印引爆（每帧由 updateEnemies 调用）：本体按层数吃伤害，邻近目标传导 1 层 */
  private consumeThunderMark(e: ArenaEnemy): void {
    const stacks = e.thunderPopPending;
    if (stacks <= 0) return;
    e.thunderPopPending = 0;

    const spell = this.player.getThunderMarkSpell();
    if (!spell) return;

    // 引雷印是木行伤害：吃五行相克（与主线同口径，取 spell.element 而不是写死）
    const mul = elementMultiplier(spell.element, e.element as Element);
    e.takeDamage(this.player.stats.damage * (spell.damageMul ?? 0.4) * stacks * mul);
    // 青雷：与玩家放电的亮黄区分开
    this.drawHitFx(e.x, e.y, COLORS.JADE_LIGHTNING);
    this.showFloatText(e.x, e.y - 40, `引雷 ×${stacks}`, '#3fd8c8');

    const channelR2 = MARK_TUNING.thunderChainRadius ** 2;
    const candidates: { e: ArenaEnemy; d2: number }[] = [];
    for (const other of this.livingEnemies()) {
      if (other === e || other.marks.thunder) continue;
      const d2 = Phaser.Math.Distance.Between(e.x, e.y, other.x, other.y) ** 2;
      if (d2 > channelR2) continue;
      candidates.push({ e: other, d2 });
    }
    candidates.sort((a, b) => a.d2 - b.d2);
    for (const c of candidates.slice(0, MARK_TUNING.thunderChainTargets)) {
      addThunderMark(c.e.marks, 1);
    }
  }

  /** 圆形范围伤害，返回实际造成的总伤害 */
  /**
   * 聚引场 tick 伤害的落地。走 `tickDot` 而不是 `takeDamage`：
   * 后者有「每次至少 1 点」保底，按帧/高频结算会把低倍率 DoT 放大成直伤。
   * 同样不挂五行印记（场域 DoT 不参与五行反应），死亡由 `resolveDeaths` 统一结算。
   */
  private pullFieldDamage = (t: PullTarget, amount: number): void => {
    const e = t as ArenaEnemy;
    if (!e.active || e.isDead) return;
    e.tickDot(amount * elementMultiplier('water', e.element as Element));
  };

  private aoeDamage(x: number, y: number, range: number, dmg: number, element: Element): number {
    let dealt = 0;
    for (const e of this.livingEnemies()) {
      if (Phaser.Math.Distance.Between(x, y, e.x, e.y) < range) {
        const mul = elementMultiplier(element, e.element as Element);
        e.takeDamage(dmg * mul);
        dealt += dmg * mul;
        this.drawHitFx(e.x, e.y, ELEMENT_COLORS[element]);
        this.applyHitMarks(e, element);
      }
    }
    return dealt;
  }

  /** 扇形范围伤害，返回命中数 */
  private coneDamage(
    x: number, y: number, angle: number, range: number, halfAngle: number,
    dmg: number, element: Element,
  ): number {
    let hits = 0;
    for (const e of this.livingEnemies()) {
      const d = Phaser.Math.Distance.Between(x, y, e.x, e.y);
      if (d >= range) continue;
      const a = Phaser.Math.Angle.Between(x, y, e.x, e.y);
      if (Math.abs(Phaser.Math.Angle.Wrap(a - angle)) > halfAngle) continue;
      e.takeDamage(dmg * elementMultiplier(element, e.element as Element));
      this.drawHitFx(e.x, e.y, ELEMENT_COLORS[element]);
      this.applyHitMarks(e, element);
      hits++;
    }
    return hits;
  }

  // ==================== 法宝主动特效（数据驱动）====================

  /**
   * 遍历已装备法宝，按 TreasureEffect.special + specialCooldown 触发。
   * 与主线 GameScene.updateTreasureSpecials 同构；此处只实现单屏竞技场有意义的特效。
   */
  private updateTreasureSpecials(dt: number): void {
    for (const t of this.stats.equippedTreasures) {
      if (!t || !t.effect.special) continue;
      const key = t.id;
      if (this.treasureSpecialTimers[key] === undefined) {
        this.treasureSpecialTimers[key] = t.effect.specialCooldown ?? 10;
      }
      this.treasureSpecialTimers[key] -= dt;
      if (this.treasureSpecialTimers[key] > 0) continue;
      this.treasureSpecialTimers[key] = t.effect.specialCooldown ?? 10;
      this.triggerTreasureSpecial(t);
    }
  }

  private triggerTreasureSpecial(t: Treasure): void {
    const px = this.player.x;
    const py = this.player.y;
    this.showFloatText(px, py - 44, `${t.name} 发动`, '#ffd54f');

    switch (t.effect.special) {
      case 'kill_minions': {
        // 斩妖符：只秒杀小怪（精英 / BOSS 不受影响，与主线一致）
        const range = t.effect.specialValue ?? 600;
        for (const e of this.livingEnemies()) {
          if (Phaser.Math.Distance.Between(px, py, e.x, e.y) < range && e.def.tier === 'normal') {
            e.kill();
          }
        }
        this.drawRingFx(px, py, range, COLORS.DANGER);
        break;
      }
      case 'thunder_tribulation': {
        // 雷劫符：秒杀小怪；精英只吃 40% 最大生命；BOSS 不受影响（与主线一致）
        const range = t.effect.specialValue ?? 1000;
        for (const e of this.livingEnemies()) {
          if (Phaser.Math.Distance.Between(px, py, e.x, e.y) >= range) continue;
          this.drawLightning(px, py, e.x, e.y, COLORS.INFO);
          if (e.def.tier === 'normal') e.kill();
          else if (e.def.tier === 'elite') e.takeDamage(e.maxHp * 0.4);
        }
        this.drawRingFx(px, py, range, COLORS.INFO);
        break;
      }
      case 'armageddon': {
        // 灭世雷劫：对精英与 boss 造成最大生命百分比伤害，小怪直接清除
        const ratio = 0.8;
        const bossRatio = 0.2;
        for (const e of this.livingEnemies()) {
          this.drawLightning(px, py, e.x, e.y, COLORS.TEXT_GOLD);
          // 与主线一致：小怪直接清除，精英/BOSS 按最大生命百分比受伤（防御仍然生效）
          if (e.def.tier === 'boss') e.takeDamage(e.maxHp * bossRatio);
          else if (e.def.tier === 'elite') e.takeDamage(e.maxHp * ratio);
          else e.kill();
        }
        this.cameras.main.shake(300, 0.01);
        break;
      }
      case 'sword_circle': {
        // 万剑游匣：向四周发射飞剑
        const count = 12;
        const dmg = this.stats.damage * (t.effect.specialValue ?? 10);
        for (let i = 0; i < count; i++) {
          const a = (i / count) * Math.PI * 2;
          const speed = 600;
          const proj = new SpellProjectile(this, px, py, Math.cos(a) * speed, Math.sin(a) * speed, dmg, 'metal');
          proj.isBigSword = true;
          proj.maxPierceOverride = 3;
          this.addProjectile(proj, Math.cos(a) * speed, Math.sin(a) * speed);
        }
        break;
      }
      case 'stun_all': {
        // 绿日光阴：范围定身 + 回血 + 短暂加速
        const duration = t.effect.specialValue ?? 2;
        const range = 500;
        for (const e of this.livingEnemies()) {
          if (Phaser.Math.Distance.Between(px, py, e.x, e.y) < range) {
            e.applySlow(0.01, duration);
          }
        }
        // 与主线同一口径：100 + 5% 生命上限；加速是固定值而不是倍率
        const hpBefore = this.player.hp;
        this.player.heal(100 + this.player.effectiveMaxHp * 0.05);
        const healed = this.player.hp - hpBefore;
        if (healed >= 1) {
          this.showFloatText(this.player.x, this.player.y - 40, `+${Math.round(healed)}`, '#81c784');
        }
        this.player.applyFixedSpeed(GREEN_TIME_FIXED_SPEED, 3);
        this.drawRingFx(px, py, range, COLORS.GREEN);
        break;
      }
      case 'freeze_area': {
        // 停云风波锁：中范围冻住敌人
        const duration = t.effect.specialValue ?? 3;
        const range = 350;
        for (const e of this.livingEnemies()) {
          if (Phaser.Math.Distance.Between(px, py, e.x, e.y) < range) {
            e.applySlow(0.01, duration);
          }
        }
        this.drawRingFx(px, py, range, COLORS.INFO);
        break;
      }
      default:
        // 未在竞技场实现的稀有特效：仅提示，不产生副作用
        break;
    }
  }

  // ==================== 攻击 ====================

  /**
   * 雷决云拳击：身前 PUNCH_RANGE × PUNCH_WIDTH 的矩形范围。
   *
   * 视觉严格按同一矩形绘制。
   * 原实现只在矩形中心画一个小圆（半径 20），玩家看到的范围与实际判定
   * （身前 150 长的矩形）完全不符——这是"攻击显示别扭"的主因。
   */
  private doPunchAttack(x: number, y: number, dirX: number, dirY: number, dmg: number): void {
    const angle = Math.atan2(dirY, dirX);
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const hw = PUNCH_WIDTH / 2;

    // 把局部坐标（沿攻击方向为 x）换算回世界坐标
    const toWorld = (lx: number, ly: number) => ({
      x: x + lx * cos - ly * sin,
      y: y + lx * sin + ly * cos,
    });

    // 拳风：按真实判定区域绘制，短促淡出
    const fx = this.add.graphics().setDepth(WORLD_DEPTH.FX);
    const a = toWorld(0, -hw);
    const b = toWorld(PUNCH_RANGE, -hw);
    const c = toWorld(PUNCH_RANGE, hw);
    const d = toWorld(0, hw);
    fx.fillStyle(COLORS.DANGER, 0.16);
    fx.beginPath();
    fx.moveTo(a.x, a.y); fx.lineTo(b.x, b.y); fx.lineTo(c.x, c.y); fx.lineTo(d.x, d.y);
    fx.closePath(); fx.fillPath();
    fx.lineStyle(2, COLORS.LIGHTNING, 0.7);
    fx.beginPath();
    fx.moveTo(a.x, a.y); fx.lineTo(b.x, b.y); fx.lineTo(c.x, c.y); fx.lineTo(d.x, d.y);
    fx.closePath(); fx.strokePath();
    // 拳锋：落在最远端，指示打击方向与距离
    const tip = toWorld(PUNCH_RANGE, 0);
    fx.fillStyle(COLORS.LIGHTNING, 0.8);
    fx.fillCircle(tip.x, tip.y, 9);
    this.tweens.add({ targets: fx, alpha: 0, duration: 180, onComplete: () => fx.destroy() });

    // 判定：矩形范围内，并把敌人半径计入，避免边缘目标被漏掉
    let hits = 0;
    for (const e of this.livingEnemies()) {
      const dx = e.x - x;
      const dy = e.y - y;
      const localX = dx * cos + dy * sin;
      const localY = -dx * sin + dy * cos;
      const er = e.hitRadius;
      if (localX > -er && localX < PUNCH_RANGE + er && Math.abs(localY) < hw + er) {
        e.takeDamage(dmg);
        this.drawHitFx(e.x, e.y, COLORS.DANGER);
        // 击退：沿攻击方向推开，给出打击反馈
        e.applyKnockback(cos * PUNCH_KNOCKBACK, sin * PUNCH_KNOCKBACK);
        hits++;
      }
    }

    // 命中才有回馈：轻屏震 + 前冲；空挥不位移，避免"空推"
    if (hits > 0) {
      this.cameras.main.shake(70, 0.0025);
      this.player.applyLunge(cos, sin, PUNCH_LUNGE_SPEED, PUNCH_LUNGE_TIME);
    }
  }

  /** 丽塔水泡：朝最近敌人发射（方向由 ArenaPlayer 给出） */
  private doWaterBubble(x: number, y: number, dx: number, dy: number, dmg: number): void {
    if (dx === 0 && dy === 0) return;
    const angle = Math.atan2(dy, dx);
    const speed = 400;
    const proj = new SpellProjectile(this, x, y, Math.cos(angle) * speed, Math.sin(angle) * speed, dmg, 'water');
    proj.isWaterBubble = true;
    proj.setHitRadius(20);
    this.addProjectile(proj, Math.cos(angle) * speed, Math.sin(angle) * speed);
  }

  // ==================== 波次 ====================

  private startWave(): void {
    const wave = ARENA_WAVES[this.currentWave];
    if (!wave) {
      this.onAllWavesCleared();
      return;
    }
    this.waveText.setText(`第${this.currentWave + 1}波 · ${wave.name}`);
    this.waveActive = true;
    this.enemyTargets.clear();
    this.retargetTimer = 0;

    if (wave.type === 'brawl') {
      for (const def of rollBrawlEnemies(wave.enemyCount)) {
        const a = Math.random() * Math.PI * 2;
        const dist = 300 + Math.random() * 200;
        const x = Phaser.Math.Clamp(ARENA_W / 2 + Math.cos(a) * dist, 60, ARENA_W - 60);
        const y = Phaser.Math.Clamp(ARENA_H / 2 + Math.sin(a) * dist, 60, ARENA_H - 60);
        this.enemies.add(new ArenaEnemy(this, x, y, def));
      }
    } else {
      for (let i = 0; i < wave.enemyCount; i++) {
        const def = rollDuelEnemy(this.currentWave);
        const a = (i / wave.enemyCount) * Math.PI * 2 + Math.random() * 0.5;
        const x = Phaser.Math.Clamp(ARENA_W / 2 + Math.cos(a) * 400, 60, ARENA_W - 60);
        const y = Phaser.Math.Clamp(ARENA_H / 2 + Math.sin(a) * 400, 60, ARENA_H - 60);
        this.enemies.add(new ArenaEnemy(this, x, y, def));
      }
    }
  }

  /** 存活敌人列表（多处遍历复用，避免重复过滤） */
  private livingEnemies(): ArenaEnemy[] {
    return (this.enemies.getChildren() as ArenaEnemy[]).filter(e => e.active && !e.isDead);
  }

  /** 找最近敌人（供玩家攻击/法术选靶） */
  private findNearestEnemy(x: number, y: number): Phaser.Math.Vector2 | null {
    let best: ArenaEnemy | null = null;
    let bestDist = Infinity;
    for (const e of this.livingEnemies()) {
      const d = Phaser.Math.Distance.Squared(x, y, e.x, e.y);
      if (d < bestDist) { bestDist = d; best = e; }
    }
    return best ? new Phaser.Math.Vector2(best.x, best.y) : null;
  }

  private onWaveComplete(): void {
    const cleared = this.currentWave + 1;
    this.registry.set('arenaStats', this.stats);
    this.registry.set('arenaWave', cleared);
    this.registry.set('arenaHp', this.player.hp);
    this.registry.set('arenaSpirit', this.player.spirit);
    this.registry.set('arenaTalismans', this.talismanInventory);
    this.registry.set('arenaKills', this.kills);

    if (cleared >= ARENA_WAVES.length) {
      this.onAllWavesCleared();
    } else {
      this.scene.start('ArenaShop');
    }
  }

  /** 通关：写存档并进入胜利结算 */
  private onAllWavesCleared(): void {
    SaveSystem.recordArenaRun(ARENA_WAVES.length, this.kills, true);
    this.registry.set('arenaResultChar', this.char.name);
    this.registry.set('arenaResultKills', this.kills);
    this.registry.set('arenaResultWave', ARENA_WAVES.length);
    this.registry.set('arenaResultWin', true);
    this.scene.start('ArenaVictory');
  }

  /** 失败：写存档并进入失败结算 */
  private onDefeat(): void {
    SaveSystem.recordArenaRun(this.currentWave, this.kills, false);
    this.registry.set('arenaResultChar', this.char.name);
    this.registry.set('arenaResultKills', this.kills);
    this.registry.set('arenaResultWave', this.currentWave);
    this.registry.set('arenaResultWin', false);
    this.scene.start('ArenaDefeat');
  }

  // ==================== 主循环 ====================

  update(_time: number, delta: number): void {
    const dt = Math.min(delta / 1000, 0.05);
    if (this.paused || !this.player) return;
    // 死亡结算必须优先于 isDead 的提前返回，否则玩家阵亡后不会进入失败流程
    if (this.player.hp <= 0) {
      this.onDefeat();
      return;
    }
    if (this.player.isDead) return;

    // 背景：太极已是贴图，只改旋转；外圈刻度 0.2 倍速同向
    this.taijiPhase += dt * 0.3;
    this.taijiImg.setRotation(this.taijiPhase);
    this.taijiTicks.setRotation(this.taijiPhase * 0.2);
    this.borderPhase += dt * 0.5;
    this.drawBorder();

    // 输入
    let dx = 0, dy = 0;
    if (this.joystick && this.joystick.isEnabled()) {
      dx = this.joystick.vx;
      dy = this.joystick.vy;
    }
    if (dx === 0 && dy === 0) {
      const kb = this.input.keyboard;
      if (kb) {
        if (kb.addKey('A').isDown || kb.addKey('LEFT').isDown) dx -= 1;
        if (kb.addKey('D').isDown || kb.addKey('RIGHT').isDown) dx += 1;
        if (kb.addKey('W').isDown || kb.addKey('UP').isDown) dy -= 1;
        if (kb.addKey('S').isDown || kb.addKey('DOWN').isDown) dy += 1;
      }
    }
    const len = Math.sqrt(dx * dx + dy * dy);
    if (len > 0) { dx /= len; dy /= len; }

    const nearest = this.findNearestEnemy(this.player.x, this.player.y);
    this.player.update(dt, dx, dy, nearest);

    // 剑灵随行：绕玩家转 + 自动索敌（与主线共用同一份实现）
    this.swordSpirits.update(dt, this.player.x, this.player.y, nearest);

    // 法宝主动特效
    this.updateTreasureSpecials(dt);

    // 混战：按固定间隔重选目标（原实现每帧对每个敌人做全量搜索）
    this.retargetTimer -= dt;
    if (this.retargetTimer <= 0) {
      this.retargetTimer = RETARGET_INTERVAL;
      this.refreshEnemyTargets();
    }
    this.updateEnemies(dt);

    // 清理死亡敌人并结算奖励
    this.resolveDeaths();

    // UI
    this.updateHud();

    // 投射物更新（碰撞交给 physics.overlap）
    for (const p of this.spellProjectiles.getChildren() as SpellProjectile[]) {
      if (p.active) p.update(dt);
    }

    // 火焰漩涡：持续伤害 + 牵引
    for (const v of this.fireVortices.getChildren() as FireVortex[]) {
      if (!v.active) continue;
      v.update(dt);
      if (v.active) v.applyEffect(this.livingEnemies(), dt);
    }

    // 地面场域（冰面 / 聚引场）：有效期与结算全走 update(dt)
    const fieldTargets = this.livingEnemies();
    for (const p of this.frostPatches) p.update(dt, fieldTargets as FrostTarget[]);
    for (let i = this.frostPatches.length - 1; i >= 0; i--) {
      if (!this.frostPatches[i].active) this.frostPatches.splice(i, 1);
    }
    for (const f of this.pullFields) f.update(dt, fieldTargets);
    for (let i = this.pullFields.length - 1; i >= 0; i--) {
      if (!this.pullFields[i].active) this.pullFields.splice(i, 1);
    }

    // 波次完成（玩家死亡已在方法开头结算）
    if (this.waveActive && this.enemies.countActive() === 0) {
      this.waveActive = false;
      this.onWaveComplete();
    }
  }

  /** 重算混战目标：每个敌人取"玩家或其它敌人"中最近者 */
  private refreshEnemyTargets(): void {
    const alive = this.livingEnemies();
    const combatants: { x: number; y: number }[] = [
      { x: this.player.x, y: this.player.y },
      ...alive,
    ];
    this.enemyTargets.clear();
    for (const e of alive) {
      let bestX = this.player.x;
      let bestY = this.player.y;
      let bestDist = Infinity;
      for (const c of combatants) {
        if (c === e) continue;
        const d = Phaser.Math.Distance.Squared(e.x, e.y, c.x, c.y);
        if (d < bestDist) { bestDist = d; bestX = c.x; bestY = c.y; }
      }
      this.enemyTargets.set(e, { x: bestX, y: bestY });
    }
  }

  private updateEnemies(dt: number): void {
    for (const e of this.livingEnemies()) {
      const target = this.enemyTargets.get(e) ?? { x: this.player.x, y: this.player.y };
      // 目标可能已死亡，指向玩家兜底
      e.update(dt, target.x, target.y, this.player.x, this.player.y);
      // 引雷印到期引爆（倒计时在 update 里推进，所以必须在其之后消费）
      this.consumeThunderMark(e);
      // 贴身接触伤害
      const d = Phaser.Math.Distance.Between(e.x, e.y, this.player.x, this.player.y);
      if (d < CONTACT_RANGE) {
        this.player.takeDamage(e.damage * dt * CONTACT_DAMAGE_RATE, { x: e.x, y: e.y });
      }
    }
  }

  /** 结算死亡敌人：岁铢 + 灵力 + 击杀数 */
  private resolveDeaths(): void {
    for (const e of this.enemies.getChildren() as ArenaEnemy[]) {
      if (!e.isDead) continue;
      const tier = e.def.tier;
      this.stats.karma += ARENA_KARMA_PER_KILL[tier];
      this.player.addSpirit(ARENA_SPIRIT_PER_KILL[tier]);
      this.kills++;
      this.enemies.remove(e, true, true);
      this.enemyTargets.delete(e);
    }
  }

  // ==================== 符箓 ====================

  private useTalisman(id: string): void {
    const t = getTalisman(id);
    if (!t || (this.talismanInventory[id] ?? 0) <= 0) return;
    this.talismanInventory[id]--;
    const px = this.player.x;
    const py = this.player.y;

    if (t.effectType === 'aoe_fire') {
      this.aoeDamage(px, py, t.range, t.damage, 'fire');
      this.drawRingFx(px, py, t.range, COLORS.DANGER);
    } else if (t.effectType === 'single_metal') {
      const nearest = this.findNearestEnemy(px, py);
      if (nearest) {
        this.drawLightning(px, py, nearest.x, nearest.y, COLORS.WHITE);
        const e = this.livingEnemies().find(en => en.x === nearest.x && en.y === nearest.y);
        if (e) {
          e.takeDamage(t.damage * elementMultiplier('metal', e.element as Element));
          this.drawHitFx(e.x, e.y, COLORS.WHITE);
        }
      }
    } else if (t.effectType === 'aoe_water_stun') {
      for (const e of this.livingEnemies()) {
        if (Phaser.Math.Distance.Between(px, py, e.x, e.y) < t.range) {
          e.takeDamage(t.damage * elementMultiplier('water', e.element as Element));
          e.applySlow(0.01, t.duration ?? 2);
        }
      }
      this.drawRingFx(px, py, t.range, COLORS.INFO);
    }
  }

  // ==================== 特效 ====================

  private addProjectile(proj: SpellProjectile, vx: number, vy: number): void {
    this.spellProjectiles.add(proj);
    const body = proj.body as Phaser.Physics.Arcade.Body;
    if (body) {
      body.setVelocity(vx, vy);
      body.enable = true;
    }
  }

  private drawCastFx(x: number, y: number, element: string): void {
    const color = ELEMENT_COLORS[element as Element] ?? COLORS.DANGER;
    const fx = this.add.circle(x, y, 8, color, 0.6).setStrokeStyle(3, color, 1).setDepth(WORLD_DEPTH.FX);
    this.tweens.add({ targets: fx, scale: 3, alpha: 0, duration: 300, onComplete: () => fx.destroy() });
  }

  private drawHitFx(x: number, y: number, color: number): void {
    const fx = this.add.circle(x, y, 6, color, 0.8).setDepth(WORLD_DEPTH.FX_TOP);
    this.tweens.add({ targets: fx, scale: 2, alpha: 0, duration: 200, onComplete: () => fx.destroy() });
  }

  private drawRingFx(x: number, y: number, range: number, color: number): void {
    const ring = this.add.circle(x, y, 10, color, 0.4).setStrokeStyle(5, color, 1).setDepth(WORLD_DEPTH.FX);
    this.tweens.add({ targets: ring, scale: range / 10, alpha: 0, duration: 450, onComplete: () => ring.destroy() });
  }

  private drawLightning(x1: number, y1: number, x2: number, y2: number, color: number): void {
    const gfx = this.add.graphics().setDepth(17);
    gfx.lineStyle(3, color, 0.9);
    gfx.lineBetween(x1, y1, x2, y2);
    this.tweens.add({ targets: gfx, alpha: 0, duration: 250, onComplete: () => gfx.destroy() });
  }

  private showFloatText(x: number, y: number, text: string, color: string): void {
    const t = this.add.text(x, y, text, {
      fontFamily: 'Microsoft YaHei, sans-serif',
      fontSize: '14px',
      color,
      fontStyle: 'bold',
      stroke: '#000',
      strokeThickness: 3,
    }).setOrigin(0.5).setDepth(30);
    this.tweens.add({ targets: t, y: y - 26, alpha: 0, duration: 900, onComplete: () => t.destroy() });
  }

  // ==================== HUD ====================

  /** 竞技场血条几何（重排时按视口改宽度） */
  private get hpStyle(): { width: number; height: number } {
    return { width: this.hpBarW, height: 18 };
  }
  private hpBarW = 180;

  private createHud(): void {
    const k = uiScale(viewW(this), viewH(this));
    const view = getSafeViewport(this.scale);

    this.waveText = this.add.text(view.x + view.width / 2, view.y + 30, '', {
      fontFamily: 'Microsoft YaHei, sans-serif',
      fontSize: scaledFont(20, k),
      color: '#ce93d8',
      fontStyle: 'bold',
      stroke: '#000',
      strokeThickness: 4,
    }).setOrigin(0.5).setDepth(UI_DEPTH.OVERLAY).setScrollFactor(0);

    // 血条三层：静态框体 / 填充 / 高光。与主线共用 ui/HpBar 的同一份配方，
    // 填充只在比例变化时重绘（原来每帧 clear + 5 次 fillRect）。
    this.hpFrame = this.add.graphics().setDepth(UI_DEPTH.OVERLAY).setScrollFactor(0);
    this.hpFill = this.add.graphics().setDepth(UI_DEPTH.OVERLAY).setScrollFactor(0);
    this.hpGloss = this.add.graphics().setDepth(UI_DEPTH.OVERLAY).setScrollFactor(0);

    // 血量文字压在条体中央（原来贴在条左侧，和深色内轨重叠，几乎读不清）
    this.hpText = this.add.text(0, 0, '', {
      fontFamily: 'Microsoft YaHei, sans-serif',
      fontSize: scaledFont(11, k),
      color: '#ffffff',
      fontStyle: 'bold',
      stroke: '#0a0e1a',
      strokeThickness: 2,
    }).setOrigin(0.5).setDepth(UI_DEPTH.OVERLAY_2).setScrollFactor(0);

    // 右上角：岁铢 / 敌人（与主线竖屏的「计时 ×击杀」同一组件，不再是裸文字）
    this.topChip = createStatChip(this, view.x + view.width - 10, view.y + 10, {
      width: 116,
      height: 22,
      depth: UI_DEPTH.OVERLAY,
    });
    this.topChip.container.setScrollFactor(0);

    this.spiritText = this.add.text(view.x + 10, view.y + 50, '', {
      fontFamily: 'Microsoft YaHei, sans-serif',
      fontSize: scaledFont(12, k),
      color: '#b388ff',
      stroke: '#000',
      strokeThickness: 2,
    }).setOrigin(0, 0).setDepth(UI_DEPTH.OVERLAY).setScrollFactor(0);

    this.createUiButtons();
    this.relayoutHud();
  }

  /** 视口变化后重排 HUD */
  private relayoutHud(): void {
    invalidateSafeAreaCache();
    const view = getSafeViewport(this.scale);
    const cx = view.x + view.width / 2;
    const right = view.x + view.width;
    const bottom = view.y + view.height;

    // 血条：宽度跟着屏宽走（竖屏 420 下 180 → 176，横屏上限 220）
    const barX = view.x + 10;
    const barY = view.y + 10;
    const w = Math.max(140, Math.min(220, view.width * 0.46));
    // 窄屏上血条会顶到画面中央，波次标题必须让到血条 / 灵力两行之下
    // （原来是 +66，和「灵力」只隔 6px，两行小字挤成一块；给到 +72 后是 12px）
    const portrait = view.width < 520;
    this.waveText.setPosition(cx, view.y + (portrait ? 72 : 30));
    if (Math.abs(w - this.hpBarW) > 0.5) {
      this.hpBarW = w;
      this.lastHpDrawW = -1;
      this.lastShieldDrawW = -1;
    }
    for (const g of [this.hpFrame, this.hpFill, this.hpGloss]) g.setPosition(barX, barY);
    paintHpBarFrame(this.hpFrame, this.hpStyle);
    this.hpText.setPosition(barX + this.hpBarW / 2, barY + 9);
    this.spiritText.setPosition(barX, barY + 24);

    this.topChip.setPosition(right - 10 - 58, view.y + 21);

    // 面板按钮：一行三个，贴右下。
    // 不再放左下 —— 触屏摇杆原点固定在 (view.x + 130k, bottom - 130k)，
    // 左下这一排在手机上正好压在摇杆上；右下这块区域本来是空的。
    const n = this.hudButtons.length;
    for (let i = 0; i < n; i++) {
      this.hudButtons[i].setPosition(right - 10 - 38 - (n - 1 - i) * 84, bottom - 46);
    }
  }

  private createUiButtons(): void {
    const labels = ['属性', '法宝', '符箓'];
    const colors = [COLORS.PLAYER, COLORS.TEXT_GOLD, COLORS.MAGNETIC_GLOW];
    const icons: ('stats' | 'treasure' | 'talisman')[] = ['stats', 'treasure', 'talisman'];
    this.hudButtons = [];
    for (let i = 0; i < labels.length; i++) {
      const btn = createIconButton(this, 0, 0, {
        icon: icons[i],
        label: labels[i],
        color: colors[i],
        width: 76,
        height: 30,
        depth: UI_DEPTH.OVERLAY,
        onClick: () => this.openPanel(i),
      });
      // HUD 固定在屏幕上，不随相机滚动
      btn.container.setScrollFactor(0);
      this.hudButtons.push(btn);
    }
  }

  private updateHud(): void {
    const maxHp = this.player.effectiveMaxHp;
    const ratio = Phaser.Math.Clamp(this.player.hp / maxHp, 0, 1);
    const shieldRatio = this.player.shield > 0
      ? Phaser.Math.Clamp(this.player.shield / maxHp, 0, 1)
      : 0;

    const w = hpBarFillWidth(this.hpStyle, ratio);
    const sw = Math.round((this.hpBarW - 4) * shieldRatio);
    if (w !== this.lastHpDrawW || sw !== this.lastShieldDrawW) {
      this.lastHpDrawW = w;
      this.lastShieldDrawW = sw;
      paintHpBarFill(this.hpFill, this.hpGloss, this.hpStyle, ratio, shieldRatio);
    }
    this.hpText.setText(`${Math.ceil(this.player.hp)}/${Math.round(maxHp)}`);

    this.topChip.setLeft(`岁铢 ${this.stats.karma}`);
    this.topChip.setRight(`敌 ${this.enemies.countActive()}`);
    this.spiritText.setText(`灵力：${Math.floor(this.player.spirit)}/${Math.round(this.player.maxSpirit)}`);
  }

  // ==================== 面板 ====================

  private openPanel(type: number): void {
    if (this.uiPanel) { this.uiPanel.destroy(true); this.uiPanel = null; }
    this.paused = true;
    const view = getSafeViewport(this.scale);
    const k = uiScale(viewW(this), viewH(this));
    const isPortrait = viewW(this) < viewH(this);
    const panel = this.add.container(0, 0).setDepth(UI_DEPTH.TOP).setScrollFactor(0);
    this.uiPanel = panel;

    const mask = this.add.rectangle(
      view.x + view.width / 2, view.y + view.height / 2,
      viewW(this), viewH(this), COLORS.BLACK, 0.6,
    ).setInteractive().setScrollFactor(0);
    panel.add(mask);

    const panelW = Math.min(view.width - 40, isPortrait ? 360 : 600);
    const panelH = Math.min(view.height - 80, isPortrait ? 480 : 420);
    const panelX = view.x + view.width / 2;
    const panelY = view.y + view.height / 2;
    panel.add(this.add.rectangle(panelX, panelY, panelW, panelH, 0x1a0a2e, 0.95)
      .setStrokeStyle(2, 0x7b1fa2, 0.8));

    const titles = ['角色属性', '法宝背包', '符箓背包'];
    panel.add(this.add.text(panelX, panelY - panelH / 2 + 25, titles[type], {
      fontFamily: 'Microsoft YaHei, sans-serif', fontSize: scaledFont(20, k),
      color: '#ce93d8', fontStyle: 'bold', stroke: '#000', strokeThickness: 3,
    }).setOrigin(0.5));

    const closeBtn = this.add.text(panelX + panelW / 2 - 20, panelY - panelH / 2 + 25, '✕', {
      fontFamily: 'Microsoft YaHei, sans-serif', fontSize: scaledFont(20, k),
      color: '#ff5252', fontStyle: 'bold',
    }).setOrigin(0.5).setInteractive({ useHandCursor: true });
    closeBtn.on('pointerdown', () => { panel.destroy(true); this.uiPanel = null; this.paused = false; });
    panel.add(closeBtn);

    const contentY = panelY - panelH / 2 + 55;
    const contentH = panelH - 70;

    if (type === 0) this.buildStatsPanel(panel, panelX, contentY, panelW, isPortrait, k);
    else if (type === 1) this.buildTreasurePanel(panel, panelX, contentY, panelW, isPortrait, k);
    else this.buildTalismanPanel(panel, panelX, panelY, contentY, contentH, panelW, isPortrait, k);

    // 统一固定到屏幕
    panel.list.forEach((obj: Phaser.GameObjects.GameObject) => {
      (obj as unknown as { setScrollFactor?: (v: number) => void }).setScrollFactor?.(0);
    });
  }

  private buildStatsPanel(
    panel: Phaser.GameObjects.Container, panelX: number, contentY: number,
    panelW: number, isPortrait: boolean, k: number,
  ): void {
    const rows: { label: string; value: string; color: string }[] = [
      { label: '角色', value: this.char.name, color: '#ce93d8' },
      { label: '伤害', value: `${Math.round(this.stats.damage)}`, color: '#ff5252' },
      { label: '灵力', value: `${Math.floor(this.player.spirit)}/${Math.round(this.player.maxSpirit)}`, color: '#b388ff' },
      { label: '生命', value: `${Math.ceil(this.player.hp)}/${Math.round(this.player.effectiveMaxHp)}`, color: '#4caf50' },
      { label: '防御', value: `${Math.round(this.player.defense.defense + (this.player.defense.extraDefense ?? 0))}`, color: '#90a4ae' },
      { label: '速度', value: `${Math.round(this.player.effectiveMoveSpeed)}`, color: '#4dd0e1' },
      { label: '攻速', value: `${this.stats.attackSpeed.toFixed(2)}`, color: '#ffd54f' },
      { label: '法术', value: `${this.stats.spells.length}`, color: '#ff80ab' },
    ];
    const cols = isPortrait ? 2 : 4;
    const itemW = (panelW - 40) / cols;
    const itemH = 50;
    for (let i = 0; i < rows.length; i++) {
      const col = i % cols;
      const row = Math.floor(i / cols);
      const x = panelX - panelW / 2 + 20 + col * itemW + itemW / 2;
      const y = contentY + row * itemH + itemH / 2;
      panel.add(this.add.rectangle(x, y, itemW - 8, itemH - 6, 0x2a1a4e, 0.8)
        .setStrokeStyle(1, 0x4a148c, 0.5));
      panel.add(this.add.text(x, y - 8, rows[i].label, {
        fontFamily: 'Microsoft YaHei, sans-serif', fontSize: scaledFont(11, k), color: '#90a4ae',
      }).setOrigin(0.5));
      panel.add(this.add.text(x, y + 8, rows[i].value, {
        fontFamily: 'Microsoft YaHei, sans-serif', fontSize: scaledFont(15, k),
        color: rows[i].color, fontStyle: 'bold',
      }).setOrigin(0.5));
    }
  }

  private buildTreasurePanel(
    panel: Phaser.GameObjects.Container, panelX: number, contentY: number,
    panelW: number, isPortrait: boolean, k: number,
  ): void {
    const all = [...this.stats.equippedTreasures.filter((t): t is Treasure => !!t), ...this.stats.treasures];
    if (all.length === 0) {
      panel.add(this.add.text(panelX, contentY + 20, '暂无法宝', {
        fontFamily: 'Microsoft YaHei, sans-serif', fontSize: scaledFont(18, k), color: '#888',
      }).setOrigin(0.5));
      return;
    }
    const cols = isPortrait ? 3 : 4;
    const cardW = (panelW - 30) / cols - 6;
    const cardH = 70;
    for (let i = 0; i < all.length && i < 16; i++) {
      const t = all[i];
      const col = i % cols;
      const row = Math.floor(i / cols);
      const x = panelX - panelW / 2 + 15 + col * (cardW + 6) + cardW / 2;
      const y = contentY + 10 + row * (cardH + 6) + cardH / 2;
      const gradeColor = t.grade === 'heaven' ? COLORS.TEXT_GOLD : t.grade === 'earth' ? COLORS.PLAYER : COLORS.ENEMY_WOLF;
      panel.add(this.add.rectangle(x, y, cardW, cardH, 0x2a1a4e, 0.9)
        .setStrokeStyle(2, gradeColor, 0.7));
      panel.add(this.add.text(x, y - 14, t.name, {
        fontFamily: 'Microsoft YaHei, sans-serif', fontSize: scaledFont(12, k),
        color: '#fff', fontStyle: 'bold',
      }).setOrigin(0.5));
      panel.add(this.add.text(x, y + 8, t.desc.slice(0, 9), {
        fontFamily: 'Microsoft YaHei, sans-serif', fontSize: scaledFont(9, k), color: '#aaa',
      }).setOrigin(0.5));
    }
  }

  private buildTalismanPanel(
    panel: Phaser.GameObjects.Container, panelX: number, panelY: number,
    contentY: number, contentH: number, panelW: number, isPortrait: boolean, k: number,
  ): void {
    const owned = Object.keys(this.talismanInventory).filter(id => this.talismanInventory[id] > 0);
    if (owned.length === 0) {
      panel.add(this.add.text(panelX, panelY, '暂无符箓', {
        fontFamily: 'Microsoft YaHei, sans-serif', fontSize: scaledFont(18, k), color: '#888',
      }).setOrigin(0.5));
      return;
    }
    let selectedId = owned[0];
    panel.add(this.add.rectangle(panelX, contentY + contentH - 80, panelW - 30, 100, 0x2a1a4e, 0.8)
      .setStrokeStyle(1, COLORS.MAGNETIC_GLOW, 0.4));
    const detailText = this.add.text(panelX, contentY + contentH - 100, '', {
      fontFamily: 'Microsoft YaHei, sans-serif', fontSize: scaledFont(14, k),
      color: '#fff', align: 'center', lineSpacing: 6,
    }).setOrigin(0.5);
    panel.add(detailText);
    const useBtn = this.add.text(panelX, contentY + contentH - 35, '使用', {
      fontFamily: 'Microsoft YaHei, sans-serif', fontSize: scaledFont(18, k),
      color: '#fff', fontStyle: 'bold', backgroundColor: '#7b1fa2', padding: { x: 24, y: 8 },
    }).setOrigin(0.5).setInteractive({ useHandCursor: true });
    panel.add(useBtn);

    const updateDetail = () => {
      const t = getTalisman(selectedId);
      if (!t) return;
      detailText.setText(`${t.name} ×${this.talismanInventory[selectedId]}\n${t.desc}`);
    };
    useBtn.on('pointerdown', () => {
      this.useTalisman(selectedId);
      if (this.talismanInventory[selectedId] <= 0) {
        panel.destroy(true); this.uiPanel = null; this.paused = false;
        this.openPanel(2);
        return;
      }
      updateDetail();
    });

    const cols = isPortrait ? 3 : 4;
    const cardW = (panelW - 30) / cols - 6;
    const cardH = 70;
    for (let i = 0; i < owned.length; i++) {
      const id = owned[i];
      const t = getTalisman(id);
      if (!t) continue;
      const col = i % cols;
      const row = Math.floor(i / cols);
      const x = panelX - panelW / 2 + 15 + col * (cardW + 6) + cardW / 2;
      const y = contentY + 10 + row * (cardH + 6) + cardH / 2;
      const card = this.add.rectangle(x, y, cardW, cardH, 0x2a1a4e, 0.9)
        .setStrokeStyle(2, COLORS.MAGNETIC_GLOW, 0.6).setInteractive({ useHandCursor: true });
      panel.add(card);
      panel.add(this.add.text(x, y - 12, t.name, {
        fontFamily: 'Microsoft YaHei, sans-serif', fontSize: scaledFont(12, k),
        color: '#fff', fontStyle: 'bold',
      }).setOrigin(0.5));
      panel.add(this.add.text(x, y + 10, `×${this.talismanInventory[id]}`, {
        fontFamily: 'Microsoft YaHei, sans-serif', fontSize: scaledFont(16, k),
        color: '#b388ff', fontStyle: 'bold',
      }).setOrigin(0.5));
      card.on('pointerdown', () => { selectedId = id; updateDetail(); });
    }
    updateDetail();
  }

  // ==================== 背景绘制 ====================

  /**
   * 太极图：**烘焙成一张 Canvas 纹理**，之后每帧只改 `rotation`。
   *
   * 原来的实现每帧 `clear()` 后重画 2 个大填充 + 10 条 arc（r=400，
   * 直径 800px，占满 1200×900 的场地），是场景里最贵的一段每帧指令；
   * 而且两个半圆都用 alpha 0.18 叠在 `#1a0a2e` 上，灰度对比只有 1.8:1，
   * 远看是「一大一小两个灰圆」，S 形根本读不出来。
   *
   * 现在：阳鱼走径向渐变（中心亮、贴边暗，像被月光照亮的一侧），
   * 阴鱼压到近黑，两鱼交界补一条**金色 S 线** —— 阅读 S 形靠的是这条线，
   * 而不是两侧填充的明度差，所以背景不必整体提亮。
   */
  private createTaiji(): void {
    const R = 400;
    const pad = 6;
    const size = (R + pad) * 2;
    const key = bakeCanvasTexture(this, 'arena/taiji', size, size, (ctx, w) => {
      const c = w / 2;
      const TAU = Math.PI * 2;

      // ---- 阴鱼：整盘先铺暗底 ----
      const gDark = ctx.createRadialGradient(c - R * 0.2, c - R * 0.2, R * 0.05, c, c, R);
      gDark.addColorStop(0, 'rgba(14,10,22,0.90)');
      gDark.addColorStop(1, 'rgba(6,5,11,0.80)');
      ctx.beginPath();
      ctx.arc(c, c, R, 0, TAU);
      ctx.fillStyle = gDark;
      ctx.fill();

      // ---- 阳鱼：右半 + 上半凸 + 下半凹（标准太极 S 分割）----
      const lightFish = (): void => {
        ctx.beginPath();
        ctx.moveTo(c, c - R);
        ctx.arc(c, c, R, -Math.PI / 2, Math.PI / 2, false);
        ctx.arc(c, c + R / 2, R / 2, Math.PI / 2, -Math.PI / 2, true);
        ctx.arc(c, c - R / 2, R / 2, Math.PI / 2, -Math.PI / 2, false);
        ctx.closePath();
      };
      lightFish();
      const gLight = ctx.createRadialGradient(c + R * 0.34, c - R * 0.1, R * 0.04, c + R * 0.16, c, R * 1.02);
      // 三档 alpha 的取值依据：与阴鱼的灰度对比要 ≥ 3:1（大色块可读阈值），
      // 实测 0.42/0.34/0.26 时阴阳两鱼为 3.0:1，再低就退回"两个灰圆"。
      gLight.addColorStop(0, 'rgba(242,234,216,0.42)');
      gLight.addColorStop(0.62, 'rgba(216,207,188,0.34)');
      gLight.addColorStop(1, 'rgba(198,188,168,0.26)');
      ctx.fillStyle = gLight;
      ctx.fill();

      // ---- 鱼眼 ----
      const eyeR = R / 8;
      // 上：阳鱼头里的阴眼
      ctx.beginPath();
      ctx.arc(c, c - R / 2, eyeR, 0, TAU);
      ctx.fillStyle = 'rgba(10,8,16,0.92)';
      ctx.fill();
      ctx.lineWidth = 1.6;
      ctx.strokeStyle = 'rgba(201,162,39,0.55)';
      ctx.stroke();
      // 下：阴鱼头里的阳眼
      ctx.beginPath();
      ctx.arc(c, c + R / 2, eyeR, 0, TAU);
      ctx.fillStyle = 'rgba(236,228,210,0.68)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(201,162,39,0.45)';
      ctx.stroke();

      // ---- S 分界线：从下鱼头穿过中心到上鱼头 ----
      ctx.beginPath();
      ctx.arc(c, c + R / 2, R / 2, Math.PI / 2, -Math.PI / 2, true);
      ctx.arc(c, c - R / 2, R / 2, Math.PI / 2, -Math.PI / 2, false);
      ctx.lineCap = 'round';
      ctx.lineWidth = 3.4;
      ctx.strokeStyle = 'rgba(201,162,39,0.42)';
      ctx.stroke();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = 'rgba(244,238,222,0.55)';
      ctx.stroke();

      // ---- 外环 ----
      ctx.beginPath();
      ctx.arc(c, c, R - 1, 0, TAU);
      ctx.lineWidth = 2.4;
      ctx.strokeStyle = 'rgba(201,162,39,0.5)';
      ctx.stroke();
    });

    const cx = ARENA_W / 2;
    const cy = ARENA_H / 2;
    // Image 的旋转绕自身中心，正好等于太极圆心
    this.taijiImg = this.add.image(cx, cy, key).setDepth(0);

    // 外圈两道静态圆环：画在局部坐标里，整块只需定位一次
    this.taijiRings = this.add.graphics().setDepth(0).setPosition(cx, cy);
    this.taijiRings.lineStyle(3, 0x7b1fa2, 0.3);
    this.taijiRings.strokeCircle(0, 0, R + 50);
    this.taijiRings.lineStyle(2, 0x9c27b0, 0.2);
    this.taijiRings.strokeCircle(0, 0, R + 80);

    // 刻度：8 条，同样在局部坐标里画一次，靠 setRotation 转（0.2 倍速）
    this.taijiTicks = this.add.graphics().setDepth(0).setPosition(cx, cy);
    this.taijiTicks.lineStyle(4, 0xce93d8, 0.4);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      this.taijiTicks.lineBetween(
        Math.cos(a) * (R + 50), Math.sin(a) * (R + 50),
        Math.cos(a) * (R + 80), Math.sin(a) * (R + 80),
      );
    }
  }

  private drawBorder(): void {
    const gfx = this.borderGfx;
    gfx.clear();
    const margin = 20;
    const w = ARENA_W;
    const h = ARENA_H;

    gfx.lineStyle(8, COLORS.TEXT_GOLD, 0.3);
    gfx.strokeRect(margin - 4, margin - 4, w - margin * 2 + 8, h - margin * 2 + 8);
    gfx.lineStyle(4, COLORS.TEXT_GOLD, 0.9);
    gfx.strokeRect(margin, margin, w - margin * 2, h - margin * 2);

    const pulse = 0.7 + Math.sin(this.borderPhase * 2) * 0.3;
    for (const c of [
      { x: margin, y: margin }, { x: w - margin, y: margin },
      { x: margin, y: h - margin }, { x: w - margin, y: h - margin },
    ]) {
      gfx.lineStyle(3, COLORS.TEXT_GOLD, pulse);
      for (let i = 0; i < 3; i++) gfx.strokeCircle(c.x, c.y, 15 + i * 8);
      gfx.fillStyle(COLORS.LIGHTNING, pulse);
      gfx.fillCircle(c.x, c.y, 5);
    }
  }
}
