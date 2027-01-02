/**
 * SpellEffectSystem —— 法宝 / 法术的效果落地（GameScene 拆分第 7 步）。
 *
 * 迁入的是一整块「效果怎么算」的逻辑：
 *   - 世界效果分发 applySpellEffects / applySpellEffect（SpellRuntime.planSpell 的下游）；
 *   - 四类范围结算落点 damageInRadius / damageCone / damageInRect / damageGodHandIfInRange；
 *   - 派生伤害 emitStorm / splashOverflow / bounceEarthBurst / damageWoodDragons；
 *   - 状态与进化附加 applyRust / applyPlayerDebuff / evolvedCounterBonus；
 *   - 场域与冰面 pushFrostPatch / meltFrostPatch / pullFieldDamage / pullFieldBurst /
 *     playerInEvolvedDrain / tickEvolvedDrainRegen / updatePullFieldDispel；
 *   - 普攻与漩涡联动 evolvedVortexCritBonusAt / isRooted。
 *
 * 边界：本系统只负责「算多少、打谁、按什么顺序结算」。受击反馈、死亡分派、
 * 掉落与统计仍由 GameScene 提供，经 host 回调注入 —— 与 ThunderMarkSystem 同一口径，
 * 这样本模块不会反向依赖死亡奖励 / 天劫推进。
 *
 * 字段归属：frostPatches / pullFields / pullDispelAcc / evolvedDrainZones
 * 仍留在 GameScene（create / shutdown 要清空它们，与其它持续对象同一套约定），
 * 这里通过 host 的 getter 读写。
 */
import Phaser from 'phaser';
import { COLORS } from '../utils/colors';
import { WORLD_DEPTH } from '../utils/depth';
import { Enemy } from '../entities/Enemy';
import { Disciple } from '../entities/Disciple';
import { Ancestor } from '../entities/Ancestor';
import { Envoy } from '../entities/Envoy';
import { GodHand } from '../entities/GodHand';
import { WoodDragon } from '../entities/WoodDragon';
import { Player } from '../entities/Player';
import { ROOT_SLOW_THRESHOLD } from '../utils/statusTuning';
import { EarthWall } from '../entities/EarthWall';
import { SpellProjectile } from '../entities/SpellProjectile';
import { FireVortex } from '../entities/FireVortex';
import { PullField, PullTarget } from '../entities/PullField';
import { XPGem } from '../entities/XPGem';
import { FrostPatch } from './FrostPatch';
import { SwordSpiritGroup } from '../entities/SwordSpirit';
import { Element, elementMultiplier, ELEMENT_COLORS } from './ElementSystem';
import { setTargetAttackElement } from './HumanoidElementTraits';
import { BOUNCE_SWORD, FROST_TRAIL, EVOLVED, POJIA_DEBUFF, PULL_FIELD, DRAIN_LIFESTEAL_CAP_PER_STACK } from './SpellConstants';
import { WorldSpellEffect, planVolleyShots } from './SpellRuntime';
import { getTreasureSpellBonus } from './TreasureSystem';
import { damageStats } from './DamageStats';
import type { DamageOrigin } from './DeathRecord';
import { CombatResolver, SpiritTarget } from './CombatResolver';
import type { DamageOptions } from './DefenseSystem';
import { playElementCast } from './SpellFx';
import { playDarkDoor, burstDark, type DarkDoorHost } from './DarkDoorFx';
import type { GroundLightKind } from './GroundLightPool';
import { spawnAxeSwing } from './AxeSwing';
import { spawnAxeSplashFx } from './AxeSplashFx';
import { HITSTOP_TUNING } from './ImpactTuning';
import { spawnWoodDrainField } from './WoodDrainField';
import { spawnThornBurst } from './ThornBurst';
import { spawnCounterPalm } from './CounterPalm';
import { DebuffType } from './DebuffSystem';

/** 千机飞刃的索敌半径（像素）：超出这个距离就不选它当目标 */
export const VOLLEY_SEARCH_RADIUS = 520;

/**
 * 施加「重伤」（压制回血）。同类取更长的那个，不叠加。
 *
 * 神之手自带 `applyGrievous`（会走自己的计时/表现），其余四类主体实体
 * （妖兽 / 弟子 / 执事 / 老祖 / 神使 / 游龙）统一读 `grievousTimer`。
 * 缚苍龙与残影寒潭共用这一处，避免两套「怎么算重伤」的写法。
 */
export function applyGrievousTo(target: unknown, seconds: number): void {
  const t = target as {
    applyGrievous?: (d: number) => void;
    grievousTimer?: number;
  };
  if (typeof t.applyGrievous === 'function') {
    t.applyGrievous(seconds);
    return;
  }
  if (typeof t.grievousTimer === 'number') {
    t.grievousTimer = Math.max(t.grievousTimer, seconds);
  }
}

export interface SpellEffectHost {
  scene: Phaser.Scene;
  add: Phaser.GameObjects.GameObjectFactory;
  tweens: Phaser.Tweens.TweenManager;
  time: Phaser.Time.Clock;
  cameras: Phaser.Cameras.Scene2D.CameraManager;

  readonly combat: CombatResolver;
  /** 粒子发射（绑定共享粒子池），供 SpellFx / 斧光 / 荆棘等外部模块使用 */
  emitParticle: (
    x: number, y: number, vx: number, vy: number,
    color: number, life?: number, scale?: number, grow?: boolean, alphaMul?: number,
  ) => void;

  getPlayer(): Player;
  getStats(): { damage: number; equippedTreasures: unknown[] };
  getGodHand(): GodHand | null;
  getWoodDragons(): WoodDragon[];
  /** 存活秒数（草根汲取领域到期判定） */
  getElapsed(): number;
  readonly enemies: Phaser.GameObjects.Group;
  readonly disciples: Phaser.GameObjects.Group;
  readonly ancestors: Phaser.GameObjects.Group;
  readonly envoys: Phaser.GameObjects.Group;
  readonly spells: Phaser.GameObjects.Group;
  readonly earthWalls: Phaser.GameObjects.Group;
  readonly fireVortices: Phaser.GameObjects.Group;
  readonly swordSpirits: SwordSpiritGroup;
  /** 地上的灵石：焚血符击杀后要把这一发掉落的灵石直接吸过来 */
  readonly gems: Phaser.GameObjects.Group;

  /** 冰面 / 牵引场域 / 草根汲取领域：字段仍在 GameScene */
  getFrostPatches(): FrostPatch[];
  getPullFields(): PullField[];
  getPullDispelAcc(): number;
  setPullDispelAcc(v: number): void;
  getEvolvedDrainZones(): { x: number; y: number; radius: number; until: number; regenPerSecond: number }[];

  onEnemyHit(e: unknown, color?: number, mul?: number, element?: Element): void;
  dispatchDeath(e: unknown): void;
  applyThunderMark(target: unknown, element: Element): void;
  emitFloatText(
    x: number, y: number, content: string, color: number,
    opts?: { size?: number; life?: number; vy?: number; drift?: number; shake?: number },
  ): void;
  showHealFloat(x: number, y: number, amount: number, big?: boolean): void;
  shakeSpell(durationMs: number, intensity: number): void;
  /** 玩家重击命中停顿（可选，由 GameScene 提供，自带全局冷却） */
  hitstop?(durationMs: number): void;
  /** 局部地面光照（可选，由 GameScene 注入池化光斑；只挂白名单重爆发源） */
  groundLight?(x: number, y: number, kind: GroundLightKind, radiusPx: number): void;
  /** 雷击落点地面焦裂纹（批次 G P2-1，可选钩子） */
  groundScorch?(x: number, y: number, radiusPx: number): void;
  /** 玩家「烈焰爆裂」拟真火环（与神之手火行火环同款美术，独立池实例） */
  fireRingBurst?(x: number, y: number, radius: number): void;
  drawLightningArc(
    x1: number, y1: number, x2: number, y2: number,
    color: number, alpha: number, duration: number,
  ): void;
}

export class SpellEffectSystem {
  /** 草根汲取吸血的每秒预算窗口（跨重叠领域合计，防止多个场同秒结算叠出上限） */
  private drainHealWindowStart = -999;
  private drainHealUsed = 0;

  constructor(private readonly h: SpellEffectHost) {}

  // ==================== 世界效果分发 ====================

  /**
   * 巨门化暗的结算（门塌缩的那一刻执行）。
   *
   * 与表现分离：`DarkDoorFx` 只管画，这里只管打。延迟 1 秒后已脱离
   * spell-effects 的同步栈，所以来源标签要在本方法内部恢复。
   */
  private resolveDarkBurst(effect: Extract<WorldSpellEffect, { kind: 'mark' }>): void {
    const h = this.h;
    // 进化（巨门化暗）：本发击杀 → 每杀 +0.2 秒魔免（上限 4 秒）；
    // 命中神使 / 神之手 → 额外的 0.75 秒（独立一格，只存在一层）。
    let darkKills = 0;
    let darkEliteHit = false;
    // 神之手不在 SpiritTarget 联合里，命中判定与 damageGodHandIfInRange 同口径
    const gh = h.getGodHand();
    if (gh && gh.active && !gh.isDead
      && Phaser.Math.Distance.Between(effect.x, effect.y, gh.x, gh.y) < effect.radius) {
      darkEliteHit = true;
    }
    const prevTag = damageStats.setTag('spell', effect.spellId, effect.spellName);
    try {
      // 巨门化暗：层数固定伤害无视末法魔化（五行 / 防御等其余减伤照常结算）
      this.damageInRadius(effect.x, effect.y, effect.radius, effect.damage, effect.element, {
        ignoreDesolation: true,
        onKill: () => { darkKills++; },
        onHit: (e) => { if (e instanceof Envoy) darkEliteHit = true; },
      });
      this.damageGodHandIfInRange(effect.x, effect.y, effect.radius, effect.damage, effect.element, { ignoreDesolation: true });
      this.damageWoodDragons(effect.x, effect.y, effect.radius, effect.damage, effect.element, { ignoreDesolation: true });
    } finally {
      damageStats.restoreTag(prevTag);
    }
    // 巨门暗爆：重击震屏（heavy 档）+ 玩家重击 hitstop
    h.shakeSpell(150, 0.014);
    h.hitstop?.(HITSTOP_TUNING.heavyMs);
    h.groundLight?.(effect.x, effect.y, 'dark', effect.radius);
    const player = h.getPlayer();
    if (effect.evolved && player?.active) {
      let darkShielded = false;
      if (darkKills > 0) {
        player.addMagicImmunity(EVOLVED.darkKillImmunity * darkKills);
        darkShielded = true;
      }
      if (darkEliteHit) {
        // 命中强敌的 1 秒：走独立计时器，不与击杀池相加（多打几个也只有 1 秒）
        player.addDarkHitImmunity(EVOLVED.darkHitImmunity);
        darkShielded = true;
      }
      if (darkShielded) {
        h.emitFloatText(player.x, player.y - 58, '魔免', COLORS.PLAYER, {
          size: 13, life: 0.7, vy: -42,
        });
      }
    }
  }

  /** 世界效果落地（唯一入口）：只按 effect.kind 调用实体 API，不读 spell.id。 */
  applySpellEffects(effects: WorldSpellEffect[]): void {
    for (const effect of effects) this.applySpellEffect(effect);
  }

  applySpellEffect(effect: WorldSpellEffect): void {
    // 本次施法是否暴击（planSpell 已把标记盖在效果上；伤害本身早就乘过了）
    const castCrit = (effect as { crit?: boolean }).crit === true;
    const h = this.h;
    switch (effect.kind) {
      case 'projectile': {
        const proj = new SpellProjectile(
          h.scene, effect.x, effect.y, effect.vx, effect.vy,
          effect.damage, effect.element, effect.poisonRatio ?? 0, effect.poisonDuration ?? 0,
        );
        // 法术身份随弹体走：命中在若干帧之后，那时 emit 栈早已出栈
        proj.sourceKey = effect.spellId ?? null;
        proj.sourceLabel = effect.spellName ?? null;
        // 回旋炎波：反弹次数 + 重复命中冷却。这两个字段缺省为 0，
        // 因此所有既有法术仍走原来的「永久去重 + 穿透数」路径。
        if (effect.bounces && effect.bounces > 0) {
          proj.setHitRadius(BOUNCE_SWORD.hitRadius);
          proj.setBouncing(effect.bounces, effect.rehitCooldown ?? 0, BOUNCE_SWORD.life);
          // 进化：玩家触碰也能拍回，且每次反弹伤害 ×1.15
          proj.bounceEvolved = effect.bounceEvolved === true;
        } else if (effect.hitRadius) {
          proj.setHitRadius(effect.hitRadius);
        }
        // 青玉飞剑（剑灵随行的弹体）：配色跟着剑灵走，不跟 element 隐式绑定
        if (effect.jadeBlade) proj.isJadeBlade = true;
        proj.critHit = castCrit;
        h.spells.add(proj);
        playElementCast(h.scene, h.emitParticle, effect.element, effect.x, effect.y, 70, 'muzzle');
        break;
      }
      case 'aoe': {
        if (effect.element === 'fire' && h.fireRingBurst) {
          // 烈焰爆裂（唯一的火属性 aoe）：用神之手同款拟真火焰扩散环替换原通用符文阵+细线圆环，
          // 火环池回调内已含暖色地面火光，半径严格传入逻辑判定半径 effect.radius。
          h.fireRingBurst(effect.x, effect.y, effect.radius);
        } else {
          playElementCast(h.scene, h.emitParticle, effect.element, effect.x, effect.y, effect.radius);
          // 局部地面光照白名单：只给火属性爆裂挂暖焰地面光（走上面专用火环池时不重复触发），水系寒流/霜爆不挂
          if (effect.element === 'fire') h.groundLight?.(effect.x, effect.y, 'fire', effect.radius);
          const ring = h.add.circle(effect.x, effect.y, 12, ELEMENT_COLORS[effect.element], 0)
            .setStrokeStyle(2.2, ELEMENT_COLORS[effect.element], 0.9)
            .setDepth(WORLD_DEPTH.FX);
          h.tweens.add({
            targets: ring, scale: effect.radius / 12, alpha: 0, duration: 300, ease: 'Cubic.easeOut',
            onComplete: () => ring.destroy(),
          });
        }
        this.damageInRadius(effect.x, effect.y, effect.radius, effect.damage, effect.element, {
          slow: effect.slow, knockback: effect.knockback, pojia: effect.pojia,
          grievous: effect.grievous,
          // 进化（罡气反震）：主伤害后追加「目标当前生命 ×20%」的金行伤害
          afterDamage: effect.counterEvolved
            ? (e) => this.evolvedCounterBonus(e, effect.spellId, effect.spellName)
            : undefined,
        });
        // 神之手不在 SpiritTarget 联合里，单独结算一次（水行寒流 / 火行烈焰爆裂同口径）
        this.damageGodHandIfInRange(effect.x, effect.y, effect.radius, effect.damage, effect.element, {
          slow: effect.slow, grievous: effect.grievous,
        });
        this.damageWoodDragons(effect.x, effect.y, effect.radius, effect.damage, effect.element, {
          slow: effect.slow, knockback: effect.knockback,
        });
        break;
      }
      case 'counterPalm': {
        // 白色手掌：从老雷脚下朝攻击者拍出。视觉与判定共用同一组参数
        // （起点 / 朝向 / 长度），所以「看到的掌路」就是「实际打到的范围」。
        spawnCounterPalm(h.scene, {
          x: effect.x, y: effect.y,
          angle: effect.angle, length: effect.length,
        });
        // 判定在出手瞬间结算，不等掌飞到：与其它法术同一口径，
        // 玩家读到的因果是「被打了 → 还手」，而不是「掌飞到哪伤害到哪」。
        this.damageInRect(
          effect.x, effect.y, effect.angle, effect.length, effect.width,
          effect.damage, effect.element,
          {
            slow: effect.slow,
            // 进化（罡气反震）：主伤害后追加「目标当前生命 ×20%」的金行伤害
            afterDamage: effect.counterEvolved
              ? (e) => this.evolvedCounterBonus(e, effect.spellId, effect.spellName)
              : undefined,
          },
        );
        break;
      }
      case 'cone': {
        playElementCast(h.scene, h.emitParticle, effect.element, effect.x, effect.y, effect.radius * 0.8);
        spawnAxeSwing(h.scene, h.emitParticle, {
          x: effect.x, y: effect.y, angle: effect.angle,
          halfAngle: effect.halfAngle, range: effect.radius,
        });
        this.damageCone(
          effect.x, effect.y, effect.angle, effect.halfAngle, effect.radius,
          effect.damage, effect.element, effect.evolved === true,
          effect.spellId, effect.spellName,
        );
        // 近战普攻不震屏（旧版每挥一斧震 100ms，高攻速下持续抖屏显廉价）
        break;
      }
      case 'freeze': {
        for (let i = 0; i < effect.directions; i++) {
          const a = (i / effect.directions) * Math.PI * 2;
          const proj = new SpellProjectile(
            h.scene, effect.x, effect.y,
            Math.cos(a) * effect.speed, Math.sin(a) * effect.speed,
            effect.damage, effect.element, 0, 0,
          );
          proj.sourceKey = effect.spellId ?? null;
          proj.sourceLabel = effect.spellName ?? null;
          proj.freezeOnHit = true;
          proj.freezeDuration = effect.freezeDuration;
          proj.isIceNeedle = true;
          // 进化：对「命中前就已定身」的目标追加一次伤害（判定在 onHit 之前取，见弹体侧注释）
          proj.bonusVsRooted = effect.bonusVsRooted === true;
          proj.setHitRadius(effect.hitRadius);
          proj.maxPierceOverride = 999;
          proj.critHit = castCrit;
          h.spells.add(proj);
        }
        playElementCast(h.scene, h.emitParticle, effect.element, effect.x, effect.y, 60, 'muzzle');
        break;
      }
      case 'volley': {
        // 分配规则见 SpellRuntime.planVolleyShots：先一名一发，**目标不够时
        // 剩下的全部压给最近那名**。原实现只取 count 名目标各射一枚，
        // 场上只有 boss 时叠到 8 层也只飞出一枚 —— 层数在单体战里等于消失。
        // 用 nearestAimPoints 而不是 nearestTargets：后者只认 SpiritTarget 四类，
        // 神之手不在其中 —— 最终战只有神之手时 targets 为空，飞刃一枚都不射。
        // 这里只要「往哪打」，命中判定由各自的目标侧完成（神之手见 updateGodHand）。
        const targets = h.combat.nearestAimPoints(effect.x, effect.y, effect.count, VOLLEY_SEARCH_RADIUS);
        if (targets.length === 0) break;
        playElementCast(h.scene, h.emitParticle, effect.element, effect.x, effect.y, 70, 'muzzle');
        for (const shot of planVolleyShots(targets.length, effect.count)) {
          const t = targets[shot.targetIndex];
          const a = Phaser.Math.Angle.Between(effect.x, effect.y, t.x, t.y) + shot.angleOffset;
          const proj = new SpellProjectile(
            h.scene, effect.x, effect.y,
            Math.cos(a) * effect.speed, Math.sin(a) * effect.speed,
            effect.damage, effect.element, 0, 0,
          );
          proj.sourceKey = effect.spellId ?? null;
          proj.sourceLabel = effect.spellName ?? null;
          // 默认穿透 3；不要写 1（见 SpellProjectile.onHit 的 hitSet 判定）。
          // 判定半径由 effect 带下来（VOLLEY.hitRadius），两场景同一口径。
          proj.setHitRadius(effect.hitRadius);
          proj.isVolleyBlade = true;
          // 进化：这一发无视防御与五行减伤（末法魔化仍生效，见各 takeDamage）
          proj.pierceDefense = effect.evolved === true;
          proj.critHit = castCrit;
          h.spells.add(proj);
        }
        break;
      }
      case 'wall': {
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2;
          const wx = effect.x + Math.cos(a) * effect.radius;
          const wy = effect.y + Math.sin(a) * effect.radius;
          const wall = new EarthWall(
            h.scene, wx, wy, effect.duration, effect.charges, effect.damage, h.emitParticle,
          );
          // 接触伤害在后续帧结算，身份随墙携带（归「厚土壁垒」）
          wall.sourceKey = effect.spellId ?? null;
          wall.sourceLabel = effect.spellName ?? null;
          h.earthWalls.add(wall);
          // 落地瞬伤走与其它范围法术完全相同的路径：collectTargets（妖兽 + 弟子 +
          // 神使 + 老祖）→ 相克 → 神使记五行 → 印记。原先这里手写循环只扫 `enemies`，
          // 神使 / 神之手 / 老祖站在刚落地的墙上根本不掉血，飘字也没有。
          this.damageInRadius(wx, wy, 40, effect.damage, effect.element);
          // 神之手 / 游龙不在 SpiritTarget 联合里，各自单独结算一次
          this.damageGodHandIfInRange(wx, wy, 40, effect.damage, effect.element);
          this.damageWoodDragons(wx, wy, 40, effect.damage, effect.element);
        }
        playElementCast(h.scene, h.emitParticle, effect.element, effect.x, effect.y, effect.radius);
        break;
      }
      case 'vortex': {
        const proj = new SpellProjectile(
          h.scene, effect.x, effect.y, effect.vx, effect.vy,
          effect.damage, effect.element, 0, 0,
        );
        proj.sourceKey = effect.spellId ?? null;
        proj.sourceLabel = effect.spellName ?? null;
        proj.isFireball = true;
        proj.isFireballVisual = true;
        proj.vortexRange = effect.radius;
        proj.vortexDuration = effect.duration;
        proj.vortexDps = effect.damage * effect.dpsRatio;
        // 进化标记随弹体带到落地的漩涡上（普攻追加火行伤害只认这个）
        proj.vortexEvolved = effect.evolved === true;
        proj.setHitRadius(effect.hitRadius);
        proj.critHit = castCrit;
        h.spells.add(proj);
        playElementCast(h.scene, h.emitParticle, effect.element, effect.x, effect.y, 80, 'muzzle');
        break;
      }      case 'drain': {
        // 轻量起手闪光：不再叠通用符文法阵与双冲击环，主视觉交给根网领域的内收聚灵
        playElementCast(h.scene, h.emitParticle, effect.element, effect.x, effect.y, effect.radius * 0.5, 'muzzle');
        spawnWoodDrainField(
          h.scene, h.emitParticle, effect.x, effect.y, effect.radius, effect.duration,
          () => (h.getPlayer()?.active ? h.getPlayer() : null),
        );
        // 进化：登记这块领域的位置，用来判断「老雷是否站在自己的领域里」→ 投射物闪避
        if (effect.evolved) {
          h.getEvolvedDrainZones().push({
            x: effect.x, y: effect.y, radius: effect.radius,
            until: h.getElapsed() + effect.duration,
            regenPerSecond: effect.regenPerSecond ?? 0,
          });
        }
        // 持续伤害 + 吸血：沿用既有每秒 tick 实现（TODO：后续改为 update(dt) 驱动的场域实体）
        const tickCount = Math.floor(effect.duration);
        for (let i = 0; i < tickCount; i++) {
          h.time.delayedCall(i * 1000, () => {
            const allEnemies = h.combat.collectTargets();
            // 草根汲取的每秒 tick 走计时器，不属于 spell-effects 的同步栈：
            // 在回调边界恢复 spell，否则整段持续伤害会落进「其他·派生」。
            const prevTag = damageStats.setTag('spell', effect.spellId, effect.spellName);
            let totalDmg = 0;
            try {
              for (const e of h.combat.snapshotOf(allEnemies)) {
                if (!e.active) continue;
                const dist = Phaser.Math.Distance.Between(effect.x, effect.y, e.x, e.y);
                if (dist >= effect.radius) continue;
                const mul = elementMultiplier(effect.element, e.element);
                const hpBefore = e.hp;
                setTargetAttackElement(e, effect.element);
                const dead = e.takeDamage(effect.damage * mul);
                totalDmg += Math.max(0, hpBefore - e.hp);
                h.onEnemyHit(e, ELEMENT_COLORS[effect.element], mul, effect.element);
                if (dead) h.dispatchDeath(e);
              }
              // 神之手不在 SpiritTarget 联合里，单独结算一次；返回实际扣血（含不屈上限后的净值），
              // 与其它目标同口径计入吸血总量
              totalDmg += this.damageGodHandIfInRange(effect.x, effect.y, effect.radius, effect.damage, effect.element);
              totalDmg += this.damageWoodDragons(effect.x, effect.y, effect.radius, effect.damage, effect.element);
            } finally {
              damageStats.restoreTag(prevTag);
            }
            if (totalDmg > 0) {
              const player = h.getPlayer();
              if (!player?.active) return;
              // 吸血每秒上限：1 秒窗口内所有草根汲取领域合计最多恢复「堆叠次数 × 20」；
              // 只按实际恢复的生命扣预算（满血溢出不吃额度），站场进化回血走另一路不受影响。
              const now = h.getElapsed();
              if (now - this.drainHealWindowStart >= 1) {
                this.drainHealWindowStart = now;
                this.drainHealUsed = 0;
              }
              const capPerSec = effect.lifestealCapPerSecond ?? DRAIN_LIFESTEAL_CAP_PER_STACK;
              const budget = Math.max(0, capPerSec - this.drainHealUsed);
              const wantHeal = Math.min(totalDmg * effect.ratio, budget);
              if (wantHeal > 0) {
                const hpBefore = player.hp;
                player.heal(wantHeal);
                const restored = player.hp - hpBefore;
                this.drainHealUsed += Math.max(0, restored);
                if (restored > 0) h.showHealFloat(player.x, player.y, restored);
              }
            }
          });
        }
        break;
      }
      case 'strike': {
        for (let i = 0; i < 3; i++) {
          h.drawLightningArc(
            effect.tx + (Math.random() - 0.5) * 18, effect.ty - 420, effect.tx, effect.ty,
            i === 0 ? COLORS.WHITE : COLORS.ELEMENT_METAL,
            i === 0 ? 1 : 0.65,
            160 + i * 60,
          );
        }
        const flash = h.add.circle(effect.tx, effect.ty, 14, COLORS.WHITE, 0.9)
          .setDepth(WORLD_DEPTH.FX_TOP);
        h.tweens.add({
          targets: flash, scale: 2.6, alpha: 0, duration: 220,
          onComplete: () => flash.destroy(),
        });
        const ring = h.add.circle(effect.tx, effect.ty, 10, COLORS.ELEMENT_METAL, 0)
          .setStrokeStyle(2.2, COLORS.ELEMENT_METAL, 0.92).setDepth(WORLD_DEPTH.FX);
        h.tweens.add({
          targets: ring, scale: effect.splash / 10, alpha: 0, duration: 320,
          onComplete: () => ring.destroy(),
        });
        // 主目标：落点 70px 内最近的一只吃满伤并麻痹；其余只吃 50% 溅射。
        // 神之手同样可以当主目标 —— 它不在 SpiritTarget 联合里，所以单独比一次距离，
        // 取两者中更近的那个。否则最终战里落雷的主伤害对神之手永远打不中。
        const main = h.combat.nearestTargets(effect.tx, effect.ty, 1, 70)[0] ?? null;
        const mainDist = main
          ? Phaser.Math.Distance.Between(effect.tx, effect.ty, main.x, main.y)
          : Infinity;
        const gh = h.getGodHand();
        const ghDist = gh && gh.active && !gh.isDead
          ? Phaser.Math.Distance.Between(effect.tx, effect.ty, gh.x, gh.y)
          : Infinity;
        // 木行游龙同样不在 SpiritTarget 联合里：先找落点 70px 内最近的一只非免疫游龙，
        // 和 SpiritTarget / 神之手一起比距离争主目标（否则游龙永远只能吃 50% 溅射）
        let mainDragon: WoodDragon | null = null;
        let dragonDist = Infinity;
        for (const d of [...h.getWoodDragons()]) {
          if (!d.active || d.isDead) continue;
          if (d.isImmuneTo(effect.element)) continue;
          const dist = Phaser.Math.Distance.Between(effect.tx, effect.ty, d.x, d.y);
          if (dist < 70 && dist < dragonDist) {
            dragonDist = dist;
            mainDragon = d;
          }
        }
        // 神之手当主目标：满伤 + 麻痹，且不再吃下面那一发 50% 溅射（否则等于双重结算）
        const godHandIsMain = !!gh && ghDist < 70 && ghDist < mainDist && ghDist <= dragonDist;
        // 游龙当主目标：同样满伤 + 麻痹，溅射时用 exclude 排除
        const dragonIsMain = !!mainDragon && dragonDist < 70 && dragonDist < mainDist && dragonDist < ghDist;
        if (godHandIsMain && gh) {
          const mul = elementMultiplier(effect.element, 'none');
          this.damageGodHand(gh, effect.damage * mul, effect.element);
          h.onEnemyHit(gh, ELEMENT_COLORS[effect.element], mul, effect.element);
          if (!gh.isDead) gh.applySlow(0.15, effect.stunDuration);
        }
        if (dragonIsMain && mainDragon) {
          const mul = elementMultiplier(effect.element, mainDragon.element);
          mainDragon.takeDamage(effect.damage * mul, effect.element);
          h.onEnemyHit(mainDragon as unknown as SpiritTarget, ELEMENT_COLORS[effect.element], mul, effect.element);
          if (!mainDragon.isDead) mainDragon.applySlow(0.15, effect.stunDuration);
        }
        if (main) {
          const mul = elementMultiplier(effect.element, (main as unknown as { element?: Element }).element ?? 'none');
          setTargetAttackElement(main, effect.element);
          const dead = main.takeDamage(effect.damage * mul);
          h.onEnemyHit(main, ELEMENT_COLORS[effect.element], mul, effect.element);
          (main as unknown as { applySlow?: (m: number, d: number) => void })
            .applySlow?.(0.15, effect.stunDuration);
          if (dead) h.dispatchDeath(main);
        }
        this.damageInRadius(
          effect.tx, effect.ty, effect.splash, effect.damage * 0.5, effect.element,
          { exclude: main ? [main] : [] },
        );
        this.damageWoodDragons(effect.tx, effect.ty, effect.splash, effect.damage * 0.5, effect.element, {
          exclude: mainDragon ? [mainDragon] : [],
        });
        if (!godHandIsMain) {
          this.damageGodHandIfInRange(effect.tx, effect.ty, effect.splash, effect.damage * 0.5, effect.element);
        }
        h.shakeSpell(90, 0.004);
        h.groundLight?.(effect.tx, effect.ty, 'thunder', effect.splash);
        h.groundScorch?.(effect.tx, effect.ty, effect.splash);
        break;
      }
      case 'root': {
        // 轻量起手闪光：冲击感由专属棘冠冲击环与地裂承担，不再叠通用符文法阵与双圆环
        playElementCast(h.scene, h.emitParticle, effect.element, effect.x, effect.y, effect.radius * 0.5, 'muzzle');
        const burst = spawnThornBurst(
          h.scene, h.emitParticle, effect.x, effect.y, effect.radius, effect.rootDuration,
        );
        this.damageInRadius(effect.x, effect.y, effect.radius, effect.damage, effect.element, {
          slow: { mul: 0, duration: effect.rootDuration },
          onHit: (e) => {
            const r = (e as unknown as { radius?: number }).radius ?? 14;
            burst.bind(e.x, e.y, Math.max(15, r * 1.5));
          },
        });
        this.damageGodHandIfInRange(
          effect.x, effect.y, effect.radius, effect.damage, effect.element,
          { slow: { mul: 0, duration: effect.rootDuration } },
        );
        this.damageWoodDragons(
          effect.x, effect.y, effect.radius, effect.damage, effect.element,
          { slow: { mul: 0, duration: effect.rootDuration } },
        );
        break;
      }
      case 'mark': {
        // 暗门 + 暗爆走专属表现（DarkDoorFx）：门立 1 秒，塌缩那一刻才结算。
        // 时序与旧实现一致（1000 ms），换的是观感 —— 旧版是 40×80 黑方块 + 青描边。
        const fxHost: DarkDoorHost = {
          scene: h.scene, add: h.add, tweens: h.tweens, time: h.time,
          emitParticle: h.emitParticle,
        };
        playDarkDoor(fxHost, effect.x, effect.y, () => {
          burstDark(fxHost, effect.x, effect.y, effect.radius);
          this.resolveDarkBurst(effect);
        });
        break;
      }
      case 'buffFx': {
        playElementCast(h.scene, h.emitParticle, effect.element, effect.x, effect.y, 96);
        h.showHealFloat(effect.x, effect.y, effect.heal);
        break;
      }
      case 'shieldFx': {
        playElementCast(h.scene, h.emitParticle, effect.element, effect.x, effect.y, 72);
        break;
      }
      case 'sacrifice': {
        // 自损爆发：屏幕级表现，不做「从落点扩散的元素环」（半径是全屏，扩散动画会失真）
        h.cameras.main.flash(160, 255, 96, 32, false);
        h.shakeSpell(180, 0.012);
        playElementCast(h.scene, h.emitParticle, effect.element, effect.x, effect.y, 260);
        // 回血按「本次结算的击杀数」算，不走全局击杀计数：
        // 它必须是这一发焚血符的战果，否则余烬里的补刀也会给回血。
        let kills = 0;
        // 进化：把**实际**造成的伤害按目标档位折成火焰护盾
        let shieldGain = 0;
        const shieldRatio = (t: unknown): number => {
          if (t instanceof Envoy) return EVOLVED.sacrificeShieldRatio.envoy;
          if (t instanceof Disciple || t instanceof Ancestor) {
            return EVOLVED.sacrificeShieldRatio.elite;
          }
          return EVOLVED.sacrificeShieldRatio.minion;
        };
        // 焚血符的特殊待遇：它烧的是自己的血，战果要当场落袋 ——
        // 这一发打死的目标掉出来的灵石无视拾取半径，直接飞向玩家。
        // 做法是「结算前后对比地上的灵石集合」：死亡掉落发生在 takeDamage →
        // dispatchDeath 的同步栈里，新增的那些就是本次爆发的战果；
        // 不去改掉落逻辑，也不会把先前散落在场的灵石一起白送（那是另一笔账）。
        const gemsBefore = new Set<Phaser.GameObjects.GameObject>(h.gems.getChildren());
        this.damageInRadius(effect.x, effect.y, effect.radius, effect.damage, effect.element, {
          onKill: () => { kills++; },
          onDamage: (t, dealt) => { shieldGain += dealt * shieldRatio(t); },
        });
        const godHandDealt = this.damageGodHandIfInRange(
          effect.x, effect.y, effect.radius, effect.damage, effect.element,
        );
        shieldGain += godHandDealt * EVOLVED.sacrificeShieldRatio.envoy;
        const dragonDealt = this.damageWoodDragons(
          effect.x, effect.y, effect.radius, effect.damage, effect.element,
        );
        shieldGain += dragonDealt * EVOLVED.sacrificeShieldRatio.minion;
        // 本发新掉落的灵石：forceAttract 会去掉阻尼并跳过距离判定，
        // 之后由 updatePickupsAndFx 每帧推进、贴脸即收（远在屏幕外的也会一路飞过来）。
        for (const g of h.gems.getChildren()) {
          if (gemsBefore.has(g)) continue;
          (g as XPGem).forceAttract();
        }
        const player = h.getPlayer();
        if (kills > 0 && player?.active) {
          const before = player.hp;
          player.heal(player.stats.maxHp * effect.healOnKillRatio * kills);
          const healed = player.hp - before;
          if (healed >= 1) h.showHealFloat(player.x, player.y, healed);
        }
        if (effect.evolved && shieldGain >= 1 && player?.active) {
          const beforeShield = player.fireShield;
          player.applyFireShield(shieldGain);
          const gained = Math.round(player.fireShield - beforeShield);
          if (gained >= 1) {
            h.emitFloatText(
              player.x, player.y - 62, `火盾 +${gained}`,
              ELEMENT_COLORS.fire, { size: 13, life: 0.7, vy: -40 },
            );
          }
          playElementCast(h.scene, h.emitParticle, 'fire', player.x, player.y, 90);
        }
        break;
      }
      case 'frostPatch': {
        // 冰面：贴地场域，存活期只减速；**融化瞬间**按敌人已损失生命值结算一次水行伤害。
        // 同屏上限由 pushFrostPatch 统一截断，系数随对象快照带走。
        this.pushFrostPatch(new FrostPatch(
          h.scene, effect.x, effect.y, effect.radius, effect.duration, effect.slowMul,
          effect.missingHpMul, effect.spellId, effect.spellName,
        ));
        break;
      }
      case 'summon': {
        playElementCast(h.scene, h.emitParticle, effect.element, effect.x, effect.y, 110);
        h.swordSpirits.summon(
          effect.x, effect.y, effect.count, effect.element, effect.duration,
          effect.maxCount, effect.evolved === true,
          // 剑灵飞剑不经 planSpell，身份在这里随对象下发（供伤害明细归项）
          effect.spellId ?? '', effect.spellName ?? '',
          // 伤害基数不再随效果下发：宿主每次开火现算，只有暴击沿用本次施法的掷果
          effect.critMul,
        );
        break;
      }
      case 'pullField': {
        playElementCast(h.scene, h.emitParticle, effect.element, effect.x, effect.y, effect.radius * 0.8);
        const field = new PullField(
          h.scene, effect.x, effect.y, effect.radius, effect.duration,
          effect.pull, effect.tangentMul, h.emitParticle,
          effect.dps, effect.dispelInterval, this.pullFieldDamage,
        );
        // 5 Hz tick 在后续帧结算，身份随场域携带（归「沧溟引潮」）
        field.sourceKey = effect.spellId ?? null;
        field.sourceLabel = effect.spellName ?? null;
        h.getPullFields().push(field);
        // 进化（沧溟引潮）：落地一瞬间按范围内敌人数量爆发一次
        if (effect.evolved) {
          this.pullFieldBurst(
            effect.x, effect.y, effect.radius, effect.element,
            effect.spellId, effect.spellName,
          );
        }
        break;
      }
    }
  }

  // ==================== 冰面 ====================

  /**
   * 收下一块冰面，并按上限淘汰最老的一块。
   *
   * 实测正常节奏下同屏只有约 12 块（0.25 秒一块 × 3 秒存活），到不了 24；
   * 这个上限是防御性的 —— 万一某一帧 dt 异常，也不会让数组无限增长。
   */
  pushFrostPatch(patch: FrostPatch): void {
    const patches = this.h.getFrostPatches();
    if (patches.length >= FROST_TRAIL.maxPatches) {
      const oldest = patches.shift();
      if (oldest) {
        this.meltFrostPatch(oldest);
        oldest.destroy();
      }
    }
    patches.push(patch);
  }

  /**
   * 冰面融化：在原位对范围内每个目标结算**一次**水行伤害。
   *
   * 伤害 = 目标已损失生命值（`maxHp - hp`，命中前快照）× 冰面生成时快照的
   * `missingHpMul`（0.40 + 残影寒潭叠加层数 × 0.07）× 水行相克倍率。
   * 不再有基础伤害、不再施加重伤；满血目标吃 0 伤害，但仍会被冰面的减速覆盖。
   *
   * 目标覆盖与其它范围法术同口径：四类主目标（妖兽 / 弟子 / 老祖 / 神使）+
   * 神之手 + 木行游龙。每个目标单独取自己的缺失血量，不能复用一个固定 damage 值。
   * `melted` 防止自然到期与淘汰同帧撞车时结算两次。
   */
  meltFrostPatch(p: FrostPatch): void {
    if (p.melted) return;
    p.melted = true;
    const element: Element = 'water';
    const ratio = p.missingHpMul;
    if (!(ratio > 0)) return;
    const h = this.h;
    const slow = { mul: FROST_TRAIL.burstSlowMul, duration: FROST_TRAIL.burstSlowDuration };

    const prevTag = damageStats.setTag('spell', p.spellId, p.spellName);
    try {
      // 四类主目标
      const all: SpiritTarget[] = h.combat.collectTargets();
      for (const e of h.combat.snapshotOf(all)) {
        if (!e.active || (e as unknown as { isDead?: boolean }).isDead) continue;
        if (Phaser.Math.Distance.Between(p.x, p.y, e.x, e.y) >= p.radius) continue;
        const raw = e as unknown as { hp?: number; maxHp?: number; element?: Element };
        const targetEl = raw.element ?? 'none';
        const mul = elementMultiplier(element, targetEl);
        const missing = Math.max(0, (raw.maxHp ?? 0) - (raw.hp ?? 0));
        const amount = missing * ratio * mul;
        if (amount > 0) {
          // 神使要记录本次攻击的五行，同属性吸收 / 五行减伤才读得到
          setTargetAttackElement(e, element);
          const dead = e.takeDamage(amount);
          h.onEnemyHit(e, ELEMENT_COLORS[element], mul, element);
          (e as unknown as { applySlow?: (m: number, d: number) => void })
            .applySlow?.(slow.mul, slow.duration);
          if (dead) h.dispatchDeath(e);
        } else {
          (e as unknown as { applySlow?: (m: number, d: number) => void })
            .applySlow?.(slow.mul, slow.duration);
        }
      }

      // 神之手：缺失血量 × 系数（水行对无属性 = 1.0）
      const gh = h.getGodHand();
      if (gh && gh.active && !gh.isDead
        && Phaser.Math.Distance.Between(p.x, p.y, gh.x, gh.y) < p.radius) {
        const missing = Math.max(0, (gh.maxHp ?? 0) - (gh.hp ?? 0));
        const amount = missing * ratio;
        if (amount > 0) {
          this.damageGodHand(gh, amount, element);
          h.onEnemyHit(gh, ELEMENT_COLORS[element], 1.0, element);
        }
        if (!gh.isDead) gh.applySlow?.(slow.mul, slow.duration);
      }

      // 木行游龙（水行蛟龙免疫水行，由 takeDamage 内部挡下）
      for (const d of [...h.getWoodDragons()]) {
        if (!d.active || d.isDead) continue;
        if (Phaser.Math.Distance.Between(p.x, p.y, d.x, d.y) >= p.radius) continue;
        const missing = Math.max(0, d.maxHp - d.hp);
        const mul = elementMultiplier(element, d.element ?? 'none');
        const amount = missing * ratio * mul;
        if (amount > 0) {
          d.takeDamage(amount, element);
          if (!d.isDead && !d.isImmuneTo(element)) h.applyThunderMark(d, element);
        }
        if (!d.isDead) d.applySlow(slow.mul, slow.duration);
      }
    } finally {
      damageStats.restoreTag(prevTag);
    }

    playElementCast(h.scene, h.emitParticle, element, p.x, p.y, p.radius);
  }
  // ==================== 牵引场域（沧溟引潮） ====================

  /**
   * 沧溟引潮 tick 伤害的落地：五行乘算 + 击杀回调，但**不挂五行印记**。
   * 场域是每秒一跳的持续伤害，若每次 tick 都算一次「显式五行命中」，
   * 玩家只要站进场里就能白嫖满屏五行反应（见 GameScene.applyHitMarks 的语义约束）。
   */
  pullFieldDamage = (t: PullTarget, amount: number, field: PullField): void => {
    const e = t as unknown as SpiritTarget & { isDead?: boolean; element?: Element };
    if (!e.active || e.isDead) return;
    const mul = elementMultiplier('water', e.element ?? 'none');
    // 沧溟引潮的每秒 tick 由场域自己的 update 唤起，早已脱离 spell-effects 的同步栈，
    // 所以来源要在这里恢复。它虽然是「场域」，但确实是沧溟引潮这个法术在持续输出。
    const prevTag = damageStats.setTag('spell', field.sourceKey ?? undefined, field.sourceLabel ?? undefined);
    try {
      // 沧溟引潮无视防御值，但**五行减伤与同属性吸收照常生效**（那两个不在 ignoreDefense 里）。
      const opts = { ignoreDefense: true };
      const raw: unknown = t;
      // 神使：同属性吸收 / 五行减伤读 lastAttackElement，且 takeDamage 无 pierceDesolation 参数
      if (raw instanceof Envoy) {
        raw.setAttackElement('water');
        const dead = raw.takeDamage(amount * mul, false, opts);
        if (!raw.isDead) applyGrievousTo(raw, PULL_FIELD.grievousDuration);
        if (dead) this.h.dispatchDeath(raw);
        return;
      }
      // 神之手：先记五行再结算；不屈上限 / 五行减伤照常生效
      if (raw instanceof GodHand) {
        raw.setAttackElement('water');
        raw.takeDamage(amount * mul, false, opts);
        if (!raw.isDead) applyGrievousTo(raw, PULL_FIELD.grievousDuration);
        return;
      }
      // 木行游龙：takeDamage 第二参是攻击五行（水行蛟龙免疫水行，木行游龙吃 1.0 倍）
      if (raw instanceof WoodDragon) {
        const hpB = raw.hp;
        raw.takeDamage(amount * mul, 'water', false, opts);
        if (raw.hp < hpB) applyGrievousTo(raw, PULL_FIELD.grievousDuration);
        return;
      }
      // Enemy / Disciple / Ancestor 的 takeDamage 前三参一致
      setTargetAttackElement(e, 'water');
      const hpBefore = e.hp;
      const dead = (e as unknown as { takeDamage: (a: number, b?: boolean, c?: boolean, d?: typeof opts) => boolean })
        .takeDamage(amount * mul, false, false, opts);
      if (!dead && e.hp < hpBefore) applyGrievousTo(e, PULL_FIELD.grievousDuration);
      if (dead) this.h.dispatchDeath(e);
    } finally {
      damageStats.restoreTag(prevTag);
    }
  };

  /**
   * 进化（沧溟引潮）：场域落地的瞬间结算一次范围爆发。
   *
   * 每个敌人承受 `EVOLVED.pullBurstBase + 范围内敌人数量 × pullBurstPerEnemy`
   * —— **绝对值**，不吃玩家攻击力 / 法术倍率，但**吃水行法宝的伤害加成**，
   * 也吃五行相克与防御。它衡量的是「这一网兜住了多少」，不是「这一局面板多高」。
   *
   * 数量在结算**之前**统计：结算本身会打死人，边打边数会让同一发伤害
   * 因为顺手秒掉几只而变小（密度越高反而越弱，与设计相反）。
   */
  pullFieldBurst(
    x: number, y: number, radius: number, element: Element,
    sourceKey?: string, sourceLabel?: string,
  ): void {
    const count = this.h.combat.countEnemiesInRadius(x, y, radius);
    // 仍不吃攻击力与法术倍率，但吃**水行法宝伤害加成** —— 固定 1000 在成型期会被面板甩开，
    // 让进化收益跟着构筑走，才不至于在 8 分钟后变成一张废卡。
    const treasureMul = getTreasureSpellBonus(this.h.getStats().equippedTreasures as never, element).damageMul;
    const amount = (EVOLVED.pullBurstBase + count * EVOLVED.pullBurstPerEnemy) * treasureMul;
    const prevTag = damageStats.setTag('spell', sourceKey, sourceLabel);
    try {
      const grievOpts = { grievous: PULL_FIELD.grievousDuration };
      this.damageInRadius(x, y, radius, amount, element, grievOpts);
      // 神之手 / 游龙都不在 SpiritTarget 联合里，范围伤害要各自单独结算一次
      this.damageGodHandIfInRange(x, y, radius, amount, element, grievOpts);
      this.damageWoodDragons(x, y, radius, amount, element, grievOpts);
    } finally {
      damageStats.restoreTag(prevTag);
    }
    this.h.emitFloatText(x, y - 34, `潮涌 ${Math.round(amount)}`, ELEMENT_COLORS[element], {
      size: 15, life: 0.8, vy: -46,
    });
  }

  /**
   * 沧溟引潮：老雷站在**自己的**场里时，每隔 `field.dispelInterval` 秒
   * 随机驱散一层 debuff（1 层 3.3 秒，每叠加一层 −0.4 秒，8 层满 0.5 秒）。
   * **基础机制，不需要进化** —— 进化换成了落地爆发（见 pullFieldBurst）。
   *
   * 判定是布尔量（「是否站在任意一个场里」）而不是按场累加计时器 ——
   * 两个场叠在一起仍然只有一份节奏，否则连放两次就能把 debuff 瞬间清空。
   * 离场时计时清零：再进去要重新等满一个间隔，不能靠进出刷驱散。
   */
  updatePullFieldDispel(dt: number): void {
    const h = this.h;
    const player = h.getPlayer();
    const fields = h.getPullFields();
    if (!player?.active || fields.length === 0) {
      h.setPullDispelAcc(0);
      return;
    }
    let interval = 0;
    const px = player.x;
    const py = player.y;
    for (const f of fields) {
      if (!f.active) continue;
      if (Phaser.Math.Distance.Between(f.x, f.y, px, py) > f.radius) continue;
      // 所有场都来自同一个法术、同一份叠加层数，间隔本来相同；
      // 取最小值只是「万一以后出现两种场」时不至于突然变慢。
      interval = interval === 0 ? f.dispelInterval : Math.min(interval, f.dispelInterval);
    }
    if (interval <= 0) {
      h.setPullDispelAcc(0);
      return;
    }
    const acc = h.getPullDispelAcc() + dt;
    if (acc < interval) {
      h.setPullDispelAcc(acc);
      return;
    }
    h.setPullDispelAcc(acc - interval);
    if (player.dispelOneDebuff()) {
      h.emitFloatText(px, py - 48, '净化', ELEMENT_COLORS.water, {
        size: 13, life: 0.6, vy: -44,
      });
    }
  }

  // ==================== 草根汲取（进化） ====================

  /** 老雷是否站在自己（进化后）的草根汲取领域里 —— 决定投射物闪避是否生效 */
  playerInEvolvedDrain(): boolean {
    const h = this.h;
    const zones = h.getEvolvedDrainZones();
    if (zones.length === 0) return false;
    const player = h.getPlayer();
    if (!player) return false;
    const px = player.x;
    const py = player.y;
    const elapsed = h.getElapsed();
    for (const z of zones) {
      if (elapsed > z.until) continue;
      if (Phaser.Math.Distance.Between(z.x, z.y, px, py) <= z.radius) return true;
    }
    return false;
  }

  /**
   * 进化（草根汲取）：站在自己的领域里每秒回复 `4 × 堆叠等级` 的生命。
   *
   * 多个领域重叠时取**最大值**而不是相加：一次施法只铺一个场，
   * 连续施法叠在一起就变成「站原地回血翻倍」，那不是这条进化想卖的东西。
   * 回血走 `Player.heal`，因此禁疗照常生效。
   */
  tickEvolvedDrainRegen(dt: number): void {
    const player = this.h.getPlayer();
    if (!player?.active) return;
    const px = player.x;
    const py = player.y;
    const elapsed = this.h.getElapsed();
    let regen = 0;
    for (const z of this.h.getEvolvedDrainZones()) {
      if (elapsed > z.until) continue;
      if (Phaser.Math.Distance.Between(z.x, z.y, px, py) > z.radius) continue;
      if (z.regenPerSecond > regen) regen = z.regenPerSecond;
    }
    if (regen <= 0) return;
    player.heal(regen * dt);
  }
  // ==================== 进化附加 ====================

  /**
   * 进化（罡气反震）：追加一次「目标**当前**生命 × `EVOLVED.counterEvolvedHpRatio`（当前 20%）」的金行伤害。
   *
   * 旧设计是「按罡气印记层数追伤，再给目标叠一层印记」，印记要在场景里维护
   * 一张 Map、按 5 秒过期，断档就得从 1 层重来。现在直接读命中后的当前血量，
   * 不需要任何跨帧状态：一发一结，结算的是「这一下打完还剩多少血」。
   *
   * 金行相克照常吃；追加伤害是独立乘区，不二次挂五行印记、不吃减速击退。
   */
  evolvedCounterBonus(
    e: SpiritTarget, sourceKey?: string, sourceLabel?: string,
  ): boolean {
    if ((e as unknown as { isDead?: boolean }).isDead) return false;
    const hpNow = Math.max(0, (e as unknown as { hp?: number }).hp ?? 0);
    if (hpNow <= 0) return false;
    const mul = elementMultiplier('metal', (e as unknown as { element?: Element }).element ?? 'none');
    // 追伤由法术命中派生（damageInRadius 的 afterDamage 回调），归五行法术；
    // 显式恢复标签，避免「法术的追伤被记到触发它的那一发法宝/普攻上」。
    const prevTag = damageStats.setTag('spell', sourceKey, sourceLabel);
    try {
      setTargetAttackElement(e, 'metal');
      return e.takeDamage(hpNow * EVOLVED.counterEvolvedHpRatio * mul);
    } finally {
      damageStats.restoreTag(prevTag);
    }
  }

  /**
   * 进化（火焰漩涡）：目标是否站在**已进化**的火焰漩涡内。
   *
   * 命中多个漩涡也只返回一次加成 —— 这是「增伤场域」，不是可以叠三层的增益；
   * 叠起来会让三连漩涡变成 +90% 暴击率，等于把暴击率这条属性整个抹掉。
   */
  evolvedVortexCritBonusAt(x: number, y: number): number {
    for (const v of this.h.fireVortices.getChildren() as FireVortex[]) {
      if (!v.active || v.kind !== 'fire' || !v.evolved) continue;
      if (Phaser.Math.Distance.Between(v.x, v.y, x, y) <= v.radius) return EVOLVED.vortexCritBonus;
    }
    return 0;
  }

  /** 老雷的 debuff 入口：状态抗性的时长缩短在 Player 侧，这里只转发。 */
  applyPlayerDebuff(p: Player, type: DebuffType, duration: number, source?: DamageOrigin): void {
    p.applyControlDebuff(type, duration, source);
  }

  /**
   * 「已处于定身状态」的唯一判定。
   * 本项目两种定身写法都落在减速倍率上：applySlow(0, …)（完全停住）与
   * applySlow(0.01, …)（定身寒针 / 99% 减速，玩法上等价），所以统一按 ≤0.02 判。
   *
   * 神之手是唯一的例外：它把移动倍率夹在 0.5（不能把 Boss 钉死），倍率永远达不到阈值。
   * 因此它另外用一个 `rootedTimer` 记录「收到过定身请求」，判定时优先读它 ——
   * 夹取只该影响移动，不该抹掉「被定住」这个事实。
   */
  isRooted(e: { slowMul?: number; rootedTimer?: number }): boolean {
    if ((e.rootedTimer ?? 0) > 0) return true;
    return (e.slowMul ?? 1) <= ROOT_SLOW_THRESHOLD;
  }
  // ==================== 范围结算落点 ====================

  /**
   * 对圆范围内的可攻击目标统一结算一次元素伤害。
   *
   * 抽成一处的原因：新法术有 6 个，每个都要走「遍历 → 距离 → 五行倍率 → takeDamage →
   * 命中飘字 → 死亡回调」这套二十行；各写一遍迟早会有分支漏掉死亡回调（历史上漏过）。
   *
   * 神之手不在范围内处理：它不是 SpiritTarget，走 damageGodHandIfInRange。
   *
   * @returns 实际结算到的目标数
   */
  damageInRadius(
    x: number, y: number, radius: number,
    damage: number, element: Element,
    opts: {
      /** 击退速度（像素/秒，方向由圆心向外） */
      knockback?: number;
      /** 施加减速（mul=0 即完全定身） */
      slow?: { mul: number; duration: number };
      /** 施加「劣甲」减防（玄冰寒流专属），层数与数值见 applyPojia */
      pojia?: boolean;
      /** 施加重伤（秒）：压制目标回血，同缚苍龙。同类取更长的那个 */
      grievous?: number;
      /** 已单独结算过的目标，避免二次入伤 */
      exclude?: SpiritTarget[];
      onHit?: (e: SpiritTarget) => void;
      /** 本次结算造成的击杀（供「按击杀回血」这类效果使用） */
      onKill?: () => void;
      /**
       * 每个目标**实际**承受的伤害（取 lastHitDamage，已过防御 / 减伤 / 护盾）。
       * 焚血符进化按它折火焰护盾 —— 用面板值会把「被护盾挡掉的部分」也算成输出。
       */
      onDamage?: (e: SpiritTarget, dealt: number) => void;
      /**
       * 主伤害结算后、判定死亡前的额外结算（罡气反震进化）。
       * 返回「该目标是否因此死亡」，让击杀回调只走一次。
       */
      afterDamage?: (e: SpiritTarget) => boolean;
      /**
       * 主伤害结算后的**额外伤害数值**（残影寒潭进化）。
       * 传入命中前的 hp，回调据此用「缺失血量」快照算数；返回 0 表示不追加。
       * 落地（takeDamage）与击杀合并统一由本函数做，回调只负责算数 ——
       * 三个伤害落点因此可以共用同一份算法，不会出现两套「附加多少」的规则。
       */
      bonusDamage?: (e: SpiritTarget, hpBefore: number) => number;
      /** 无视末法魔化（巨门化暗）：只跳过 92% 魔化减伤，五行 / 防御照旧 */
      ignoreDesolation?: boolean;
    } = {},
  ): number {
    const h = this.h;
    const all: SpiritTarget[] = h.combat.collectTargets();
    let hits = 0;
    for (const e of h.combat.snapshotOf(all)) {
      if (!e.active || (e as unknown as { isDead?: boolean }).isDead) continue;
      if (opts.exclude && opts.exclude.includes(e)) continue;
      if (Phaser.Math.Distance.Between(x, y, e.x, e.y) >= radius) continue;
      hits++;
      const targetEl = (e as unknown as { element?: Element }).element ?? 'none';
      const mul = elementMultiplier(element, targetEl);
      // 神使要记录本次攻击的五行，否则同属性吸收 / 五行减伤判定会用到上一次的元素
      setTargetAttackElement(e, element);
      // 命中前血量快照：附加伤害按「当前缺失血量」算，不能把这一发主伤害
      // 刚打掉的血也算进去，否则附加伤害会跟着主伤害一起变大（隐含二次加成）。
      const hpBefore = (e as unknown as { hp?: number }).hp ?? 0;
      const mainDead = opts.ignoreDesolation
        ? this.forceDamageTarget(e, damage * mul)
        : e.takeDamage(damage * mul);
      h.onEnemyHit(e, ELEMENT_COLORS[element], mul, element);
      if (opts.onDamage) {
        const dealt = (e as unknown as { lastHitDamage?: number }).lastHitDamage ?? 0;
        opts.onDamage(e, dealt);
      }
      // 附加伤害是独立乘区、不二次挂印记（不调 onEnemyHit）；但击杀必须合并，
      // 否则「被补刀打死」的目标不会走死亡结算，玩家拿不到经验。
      let bonusDead = false;
      if (opts.bonusDamage && !(e as unknown as { isDead?: boolean }).isDead) {
        const bonus = opts.bonusDamage(e, hpBefore);
        // 主伤结算已把 lastAttackElement 复位成 'none'，附加伤害要重新记一次五行，
        // 否则水行神使会把「残影寒潭追伤」当成无属性白吃
        if (bonus > 0) {
          setTargetAttackElement(e, element);
          bonusDead = opts.ignoreDesolation
            ? this.forceDamageTarget(e, bonus)
            : e.takeDamage(bonus);
        }
      }
      const extraDead = opts.afterDamage?.(e) ?? false;
      const dead = mainDead || bonusDead || extraDead;
      if (opts.pojia) this.applyPojia(e);
      if (opts.grievous) applyGrievousTo(e, opts.grievous);
      if (opts.slow) (e as unknown as { applySlow?: (m: number, d: number) => void }).applySlow?.(opts.slow.mul, opts.slow.duration);
      if (opts.knockback) {
        const a = Phaser.Math.Angle.Between(x, y, e.x, e.y);
        (e as unknown as { applyKnockback?: (vx: number, vy: number) => void })
          .applyKnockback?.(Math.cos(a) * opts.knockback, Math.sin(a) * opts.knockback);
      }
      opts.onHit?.(e);
      if (dead) {
        opts.onKill?.();
        h.dispatchDeath(e);
      }
    }
    return hits;
  }

  /** 对可攻击目标结算无视末法魔化的伤害（Enemy / Disciple / Ancestor / Envoy 参数形态不同） */
  private forceDamageTarget(e: SpiritTarget, amount: number): boolean {
    const opts: DamageOptions = { ignoreDesolation: true };
    if (e instanceof Envoy) return e.takeDamage(amount, false, opts);
    return (e as unknown as {
      takeDamage: (a: number, b?: boolean, c?: boolean, d?: DamageOptions) => boolean;
    }).takeDamage(amount, false, false, opts);
  }

  /** 神之手单独吃一发范围伤害（它不在 SpiritTarget 联合里，也不吃击退/减速） */
  /**
   * 打神之手：**先记五行，再结算**。
   *
   * `GodHand` 的五行减伤判的是 `lastAttackElement`，而它每次 `takeDamage` 结尾都会把
   * 这个字段复位成 `'none'`。所以谁漏了 `setAttackElement`，这一发就被当成「无属性」，
   * 40%（决战 80%）减伤整段跳过 —— 范围法术以前正是这么漏的：只有弹体命中在
   * `GameScene` 里显式设过五行，AoE / 掌路 / 扇形 / 雷链五个落点全都没设。
   *
   * 所有对神之手的伤害都必须走这里，不要再直接 `gh.takeDamage(...)`。
   * 返回实际扣血（`lastHitDamage`），供需要累加总伤害的调用方使用。
   */
  damageGodHand(gh: GodHand, amount: number, element: Element, opts?: DamageOptions): number {
    gh.setAttackElement(element);
    gh.takeDamage(amount, false, opts);
    return gh.lastHitDamage ?? 0;
  }

  damageGodHandIfInRange(
    x: number, y: number, radius: number, damage: number, element: Element,
    opts: {
      slow?: { mul: number; duration: number };
      bonusDamage?: (e: unknown, hpBefore: number) => number;
      grievous?: number;
      /** 无视末法魔化（巨门化暗） */
      ignoreDesolation?: boolean;
    } = {},
  ): number {
    const h = this.h;
    const gh = h.getGodHand();
    if (!gh || !gh.active || gh.isDead) return 0;
    if (Phaser.Math.Distance.Between(x, y, gh.x, gh.y) >= radius) return 0;
    const hpBefore = (gh as unknown as { hp?: number }).hp ?? 0;
    const dmgOpts = opts.ignoreDesolation ? { ignoreDesolation: true } : undefined;
    let dealt = this.damageGodHand(gh, damage * elementMultiplier(element, 'none'), element, dmgOpts);
    if (opts.bonusDamage && !gh.isDead) {
      const bonus = opts.bonusDamage(gh, hpBefore);
      // 附加伤害同样是五行伤害：主伤害结算已把 lastAttackElement 复位，这里要重新记一次
      if (bonus > 0) dealt += this.damageGodHand(gh, bonus, element, dmgOpts);
    }
    // 控制类法术对 Boss 也生效（神之手自身会每 3 秒驱散，见 GodHand.cleanseSelf）。
    // 减速幅度在 GodHand.applySlow 里夹到 50%，定身不会把 Boss 钉死。
    if (opts.slow) gh.applySlow(opts.slow.mul, opts.slow.duration);
    if (opts.grievous) applyGrievousTo(gh, opts.grievous);
    h.onEnemyHit(gh, ELEMENT_COLORS[element], 1.0, element);
    return dealt;
  }

  /** 木行游龙：不在 SpiritTarget 联合里，范围法术需要单独结算一次（返回实际伤害总和） */
  damageWoodDragons(
    x: number, y: number, radius: number, damage: number, element: Element,
    opts: {
      slow?: { mul: number; duration: number }; knockback?: number;
      bonusDamage?: (e: unknown, hpBefore: number) => number;
      /** 无视末法魔化（巨门化暗） */
      ignoreDesolation?: boolean;
      /** 已按主目标单独结算过的游龙，溅射时跳过（避免双重结算） */
      exclude?: unknown[];
      grievous?: number;
    } = {},
  ): number {
    const h = this.h;
    const dragons = h.getWoodDragons();
    if (dragons.length === 0) return 0;
    let dealt = 0;
    for (const d of [...dragons]) {
      if (!d.active) continue;
      if (opts.exclude?.includes(d)) continue;
      if (Phaser.Math.Distance.Between(x, y, d.x, d.y) >= radius) continue;
      const hpBefore = d.hp;
      const dmgOpts = opts.ignoreDesolation ? { ignoreDesolation: true } : undefined;
      d.takeDamage(damage, element, false, dmgOpts);
      // WoodDragon 没有 lastHitDamage：用血量差取实际伤害。
      // 免疫本行 / 土行时 takeDamage 直接返回，差值为 0，与「没打中」同义。
      dealt += Math.max(0, hpBefore - d.hp);
      if (opts.bonusDamage && !d.isDead) {
        const bonus = opts.bonusDamage(d, hpBefore);
        if (bonus > 0) {
          const hp2 = d.hp;
          // 附加伤害是水行：水行蛟龙免疫水行，这里会和主伤害一样被正确挡下
          d.takeDamage(bonus, 'water', false, dmgOpts);
          dealt += Math.max(0, hp2 - d.hp);
        }
      }
      if (!d.isDead && !d.isImmuneTo(element)) h.applyThunderMark(d, element);
      if (opts.grievous && dealt > 0 && !d.isImmuneTo(element)) applyGrievousTo(d, opts.grievous);
      if (opts.slow) {
        (d as unknown as { applySlow?: (m: number, dur: number) => void })
          .applySlow?.(opts.slow.mul, opts.slow.duration);
      }
      if (opts.knockback) {
        const a = Phaser.Math.Angle.Between(x, y, d.x, d.y);
        (d as unknown as { applyKnockback?: (vx: number, vy: number) => void })
          .applyKnockback?.(Math.cos(a) * opts.knockback, Math.sin(a) * opts.knockback);
      }
    }
    return dealt;
  }
  /** 扇形范围伤害（杀伐之斧）：含神之手，命中判定与视觉共用同一半角 */
  damageCone(
    x: number, y: number, angle: number, halfAngle: number, radius: number,
    damage: number, element: Element, evolved = false,
    sourceKey?: string, sourceLabel?: string,
  ): void {
    const h = this.h;
    const all = [
      ...h.enemies.getChildren() as Enemy[],
      ...h.disciples.getChildren() as Disciple[],
      ...h.envoys.getChildren() as Envoy[],
      ...h.ancestors.getChildren() as Ancestor[],
    ];
    for (const e of all) {
      if (!e.active) continue;
      // 溢出溅射可能在这一轮里提前打死后面的目标，已死的不再结算（否则会二次计击杀）
      if ((e as unknown as { isDead?: boolean }).isDead) continue;
      if (Phaser.Math.Distance.Between(x, y, e.x, e.y) >= radius) continue;
      const ang = Phaser.Math.Angle.Between(x, y, e.x, e.y);
      if (Math.abs(Phaser.Math.Angle.Wrap(ang - angle)) > halfAngle) continue;
      const mul = elementMultiplier(element, (e as unknown as { element?: Element }).element ?? 'none');
      const hpBefore = Math.max(0, (e as unknown as { hp: number }).hp);
      // 神使的「同属性吸收」读的是实体上的 lastAttackElement，必须在结算前设。
      // 近战（cone）此前没设，等于把金行斧当成无属性砍 —— 金行神使既不吸收还照常掉血，
      // 同一函数里对神之手走 damageGodHand 是设过的，这里漏了。
      setTargetAttackElement(e, element);
      const dead = e.takeDamage(damage * mul);
      h.onEnemyHit(e, ELEMENT_COLORS[element], mul, element);
      if (dead) {
        // 进化（杀伐之斧）：溢出伤害溅射 400 范围。
        // 溢出量 = 实际打进去的伤害 − 击杀前剩余生命；lastHitDamage 已经过防御，
        // 用它算才不会把「被防御削掉的那部分」也当成溢出。
        if (evolved) {
          const dealt = (e as unknown as { lastHitDamage?: number }).lastHitDamage ?? 0;
          const overkill = dealt - hpBefore;
          if (overkill > 0.5) this.splashOverflow(e.x, e.y, overkill, element, sourceKey, sourceLabel);
        }
        h.dispatchDeath(e);
      }
    }
    // 游龙不在 SpiritTarget 联合里，扇形要单独扫一遍（同样受半角约束，
    // 不能图省事用 damageWoodDragons 的整圆，否则背后那只也会挨刀）
    for (const d of [...h.getWoodDragons()]) {
      if (!d.active || d.isDead) continue;
      if (Phaser.Math.Distance.Between(x, y, d.x, d.y) >= radius) continue;
      const dAng = Phaser.Math.Angle.Between(x, y, d.x, d.y);
      if (Math.abs(Phaser.Math.Angle.Wrap(dAng - angle)) > halfAngle) continue;
      const dMul = elementMultiplier(element, d.element);
      d.takeDamage(damage * dMul, element);
      h.onEnemyHit(d as unknown as SpiritTarget, ELEMENT_COLORS[element], dMul, element);
    }
    const gh = h.getGodHand();
    if (gh && gh.active && !gh.isDead) {
      const d = Phaser.Math.Distance.Between(x, y, gh.x, gh.y);
      if (d < radius) {
        const ang = Phaser.Math.Angle.Between(x, y, gh.x, gh.y);
        if (Math.abs(Phaser.Math.Angle.Wrap(ang - angle)) <= halfAngle) {
          this.damageGodHand(gh, damage, element);
          if (!gh.isDead) h.applyThunderMark(gh, element);
        }
      }
    }
  }

  /**
   * 定向矩形范围伤害（罡气反震的掌路）。
   *
   * 判定方式：把目标相对起点的位移分解成「沿掌路」与「垂直掌路」两个分量，
   * 前者在 [0, length]、后者绝对值不超过 width / 2 即命中。
   * 比「先算夹角再比距离」精确：扇形在贴脸处几乎必然漏判（角度抖动被距离放大），
   * 而贴脸正是罡气反震最主要的触发场景。
   *
   * 目标判定沿用项目既有口径 = **中心点**（与 damageInRadius / damageCone 一致），
   * 不按碰撞半径放宽 —— 否则会按碰撞半径把实际宽度放大，玩家读不出「宽」这个数。
   *
   * 结算顺序与 damageInRadius 保持一致：相克 → takeDamage → 受击反馈 →
   * 进化追伤 → 减速 → 击杀回调。主循环覆盖妖兽 / 弟子 / 老祖 / 神使；
   * 神之手 / 游龙在主循环之后单独结算，但不走 afterDamage ——
   * 罡气印记只对四类主目标生效，神之手 / 游龙只吃主伤害。
   */
  damageInRect(
    x: number, y: number, angle: number, length: number, width: number,
    damage: number, element: Element,
    opts: {
      slow?: { mul: number; duration: number };
      afterDamage?: (e: SpiritTarget) => boolean;
    } = {},
  ): number {
    const h = this.h;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const halfW = width / 2;
    const inside = (tx: number, ty: number): boolean => {
      const dx = tx - x;
      const dy = ty - y;
      const along = dx * cos + dy * sin;
      const perp = -dx * sin + dy * cos;
      return along >= 0 && along <= length && Math.abs(perp) <= halfW;
    };

    const all: SpiritTarget[] = h.combat.collectTargets();
    let hits = 0;
    for (const e of h.combat.snapshotOf(all)) {
      if (!e.active || (e as unknown as { isDead?: boolean }).isDead) continue;
      if (!inside(e.x, e.y)) continue;
      hits++;
      const targetEl = (e as unknown as { element?: Element }).element ?? 'none';
      const mul = elementMultiplier(element, targetEl);
      // 神使要记录本次攻击的五行，否则同属性吸收 / 五行减伤判定会用到上一次的元素
      setTargetAttackElement(e, element);
      const mainDead = e.takeDamage(damage * mul);
      h.onEnemyHit(e, ELEMENT_COLORS[element], mul, element);
      const extraDead = opts.afterDamage?.(e) ?? false;
      const dead = mainDead || extraDead;
      if (opts.slow) {
        (e as unknown as { applySlow?: (m: number, d: number) => void })
          .applySlow?.(opts.slow.mul, opts.slow.duration);
      }
      if (dead) h.dispatchDeath(e);
    }

    const gh = h.getGodHand();
    if (gh && gh.active && !gh.isDead && inside(gh.x, gh.y)) {
      hits++;
      this.damageGodHand(gh, damage, element);
      // 派生追加伤害（罡气反震进化）对神之手同样生效：它不在 SpiritTarget 联合里，
      // 少这一次调用就等于「打 Boss 时进化不存在」。追加伤害的算法与四类目标同源。
      if (opts.afterDamage && !gh.isDead) {
        gh.setAttackElement(element);   // 主伤害结算已把该字段复位，追伤要重新记一次
        opts.afterDamage(gh as unknown as SpiritTarget);
      }
      if (opts.slow && !gh.isDead) gh.applySlow?.(opts.slow.mul, opts.slow.duration);
    }

    for (const d of [...h.getWoodDragons()]) {
      if (!d.active || d.isDead) continue;
      if (!inside(d.x, d.y)) continue;
      hits++;
      d.takeDamage(damage, element);
      // 同上：游龙也是独立落点，追加伤害不能漏
      opts.afterDamage?.(d as unknown as SpiritTarget);
      if (opts.slow && !d.isDead) d.applySlow(opts.slow.mul, opts.slow.duration);
    }
    return hits;
  }

  // ==================== 派生伤害 ====================

  /** 按「基础防御 − 锈蚀削防 − 劣甲削防」重算目标当前防御（两类 debuff 可同时在身）。 */
  private refreshArmorDebuffDefense(e: unknown): void {
    const c = e as any;
    if (typeof c.armorDebuffBase !== 'number' || !c.defense) return;
    const rustCut = (c.rustStacks ?? 0) * 4;
    const pojiaStacks = Array.isArray(c.pojiaTimers) ? c.pojiaTimers.length : 0;
    const pojiaCut = pojiaStacks * POJIA_DEBUFF.defensePerStack;
    c.defense.defense = Math.max(0, c.armorDebuffBase - rustCut - pojiaCut);
  }

  /** 熔金反应的削防（沿用旧「锈蚀」口径：上限 10 层、每层 -4 防御、整体刷新 10 秒）。 */
  applyRust(e: SpiritTarget): void {
    const def = (e as unknown as { defense?: { defense: number } }).defense;
    if (!def) return;
    const carrier = e as unknown as {
      rustStacks?: number;
      rustBaseDefense?: number;
      rustTimer?: number;
      armorDebuffBase?: number;
    };
    if (carrier.armorDebuffBase === undefined) {
      carrier.armorDebuffBase = def.defense;
    }
    if (carrier.rustStacks === undefined) carrier.rustStacks = 0;
    if (carrier.rustStacks < 10) carrier.rustStacks++;
    carrier.rustTimer = 10;
    this.refreshArmorDebuffDefense(e);
  }

  /**
   * 玄冰寒流专属减防「劣甲」：命中叠 1 层，上限 10 层，
   * 每层 -8 防御，每层各自持续 10 秒（独立计时，逐层到期）。
   * 满层时新的一层替换最早到期的那层。
   */
  applyPojia(e: SpiritTarget): void {
    const def = (e as unknown as { defense?: { defense: number } }).defense;
    if (!def) return;
    const carrier = e as unknown as {
      pojiaTimers?: number[];
      pojiaStacks?: number;
      armorDebuffBase?: number;
    };
    if (carrier.armorDebuffBase === undefined) {
      carrier.armorDebuffBase = def.defense;
    }
    const timers = carrier.pojiaTimers ?? [];
    if (timers.length < POJIA_DEBUFF.maxStacks) {
      timers.push(POJIA_DEBUFF.duration);
    } else {
      let oldestIdx = 0;
      for (let i = 1; i < timers.length; i++) {
        if (timers[i] < timers[oldestIdx]) oldestIdx = i;
      }
      timers[oldestIdx] = POJIA_DEBUFF.duration;
    }
    carrier.pojiaTimers = timers;
    carrier.pojiaStacks = timers.length;
    this.refreshArmorDebuffDefense(e);
  }
  /**
   * 磁暴冲击波。
   *
   * 视觉：主环（三层描边）+ 回响环 + 中心爆闪 + 电弧碎屑 + 边缘粒子，
   * 与 SpellFx 的冲击环共用同一套视觉语言（原实现只有一个 circle + strokeStyle）。
   */
  emitStorm(x: number, y: number, range: number, dmg: number): void {
    const h = this.h;
    const ring = (
      start: number, end: number, alpha: number,
      dur: number, delay: number, width: number,
    ): void => {
      const g = h.add.graphics().setDepth(WORLD_DEPTH.FX);
      g.setPosition(x, y);
      // 极淡填充：中心通透只留体感
      g.fillStyle(COLORS.MAGNETIC, 0.035);
      g.fillCircle(0, 0, range);
      // 余光收窄（旧版 14~30px 宽色带遮挡怪群）
      g.lineStyle(Math.max(8, range * 0.045), COLORS.MAGNETIC, 0.15);
      g.strokeCircle(0, 0, range);
      // 主环
      g.lineStyle(width, COLORS.MAGNETIC_GLOW, 0.95);
      g.strokeCircle(0, 0, range);
      // 白芯（压在环内侧）
      g.lineStyle(2, COLORS.WHITE, 0.95);
      g.strokeCircle(0, 0, Math.max(1, range - 4));
      g.setScale(start).setAlpha(alpha);
      h.tweens.add({
        targets: g, scale: end, alpha: 0, delay, duration: dur,
        ease: 'Cubic.easeOut', onComplete: () => g.destroy(),
      });
    };
    ring(0.42, 1.02, 1, 460, 0, Math.max(6, range * 0.03));
    // 回响环：更小、更慢、更淡，制造余韵
    ring(0.18, 0.74, 0.5, 560, 90, 2.5);

    // 中心爆闪（两层：亮核 + 迟到的余晖，读作一次「炸开」而非一个圆淡出）
    const flash = h.add.circle(x, y, 22, COLORS.WHITE, 0.95).setDepth(WORLD_DEPTH.FX_TOP);
    h.tweens.add({
      targets: flash, scale: 2.6, alpha: 0, duration: 200,
      ease: 'Quad.easeOut', onComplete: () => flash.destroy(),
    });
    const halo = h.add.circle(x, y, 34, COLORS.MAGNETIC_GLOW, 0.5).setDepth(WORLD_DEPTH.FX);
    h.tweens.add({
      targets: halo, scale: 3.2, alpha: 0, duration: 320, delay: 60,
      ease: 'Cubic.easeOut', onComplete: () => halo.destroy(),
    });

    // 电弧碎屑：从圆心向外的短折线，一次性绘制后整体淡出
    const sparks = h.add.graphics().setDepth(WORLD_DEPTH.FX);
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 + Math.random() * 0.4;
      const len = 40 + Math.random() * range * 0.35;
      const segs = 3;
      const pts: number[][] = [[x, y]];
      for (let k = 1; k <= segs; k++) {
        const t = k / segs;
        pts.push([
          x + Math.cos(a) * len * t + (Math.random() - 0.5) * 14,
          y + Math.sin(a) * len * t + (Math.random() - 0.5) * 14,
        ]);
      }
      sparks.lineStyle(3.5, COLORS.MAGNETIC_GLOW, 0.7);
      sparks.beginPath();
      sparks.moveTo(pts[0][0], pts[0][1]);
      for (let k = 1; k < pts.length; k++) sparks.lineTo(pts[k][0], pts[k][1]);
      sparks.strokePath();
      sparks.lineStyle(1.4, COLORS.WHITE, 0.9);
      sparks.beginPath();
      sparks.moveTo(pts[0][0], pts[0][1]);
      for (let k = 1; k < pts.length; k++) sparks.lineTo(pts[k][0], pts[k][1]);
      sparks.strokePath();
    }
    h.tweens.add({
      targets: sparks, alpha: 0, duration: 280,
      onComplete: () => sparks.destroy(),
    });

    // 边缘碎屑粒子（走共享池，不新建 GameObject）
    for (let i = 0; i < 22; i++) {
      const a = (i / 22) * Math.PI * 2 + Math.random() * 0.2;
      const r = range * (0.8 + Math.random() * 0.18);
      const spd = 60 + Math.random() * 90;
      h.emitParticle(
        x + Math.cos(a) * r, y + Math.sin(a) * r,
        Math.cos(a) * spd, Math.sin(a) * spd,
        i % 3 === 0 ? COLORS.WHITE : COLORS.MAGNETIC_GLOW, 0.42, 1.15,
      );
    }

    // 范围伤害
    // 口径：磁暴既不是普攻弹体也不是雷链，归「其他·派生」。显式设置而不是依赖
    // 默认值 —— player-storm 可能在某段已带标签的调用栈里被 Player emit。
    const prevTag = damageStats.setTag('other', 'storm', '磁暴');
    try {
      // 遍历快照：命中致死会 destroy 并从组里移除（见 CombatResolver.snapshotOf 注释）
      for (const e of h.combat.snapshotOf(h.enemies.getChildren() as Enemy[])) {
        const dist = Phaser.Math.Distance.Between(x, y, e.x, e.y);
        if (dist < range) {
          const dead = e.takeDamage(dmg);
          h.onEnemyHit(e);
          if (dead) h.dispatchDeath(e);
        }
      }
      // 磁暴是无属性伤害：传 'none' 让游龙按普通伤害吃（本行免疫不成立）
      this.damageWoodDragons(x, y, range, dmg, 'none');
    } finally {
      damageStats.restoreTag(prevTag);
    }
    h.shakeSpell(120, 0.008);
  }

  /**
   * 回旋炎波 · 每次撞击的土行余波。
   *
   * 口径：在撞击点炸一次半径 150 的【土行】伤害，数值 = **本次撞击伤害的 50%**。
   * 三条边界：
   * - 只在**命中目标**时结算（撞墙 / 被玩家拍回不结算）：墙角两帧一弹，
   *   墙也炸的话一圈墙就是常驻 AoE，反弹次数会从「活得更久」变成「刷伤害」。
   * - **按土行相克结算**：余波是土行（土克水 ×2 / 木克土 ×0.5），与主撞击的
   *   火行相克是两个独立乘区 —— 主伤算「火打这个目标」，余波算「土打这个目标」，
   *   各用各的尺子。所以余波不是「同一份伤害结算两次」，而是另一发土行伤害。
   *   （早期版本这里固定 1.0，结果自称土行却只有土行神使会吸收，对水行不吃 ×2。）
   * - 吃防御 / 末法魔化 / 同属性吸收（走 takeDamage），与其它派生伤害一致。
   */
  bounceEarthBurst(p: SpellProjectile, collisionDamage: number): void {
    const h = this.h;
    // 撞击点取弹体当前位置：物理步进还没把速度写成位移，这一帧的坐标就是接触点。
    // 不取被打目标的坐标 —— 目标可能已被主伤害打死并销毁。
    const x = p.x;
    const y = p.y;
    const r = BOUNCE_SWORD.earthBurstRadius;
    const dmg = collisionDamage * BOUNCE_SWORD.earthBurstRatio;
    if (dmg < 1) return;
    const color = ELEMENT_COLORS.earth;
    // 表现：一圈土色冲击环。150 px 半径接近半个屏幕宽，落点必须有反馈，
    // 否则玩家只会看到主目标掉血，读不出「这一发还带了范围」。
    const ring = h.add.circle(x, y, 10, color, 0)
      .setStrokeStyle(4, color, 0.8)
      .setDepth(WORLD_DEPTH.FX);
    h.tweens.add({
      targets: ring, scale: r / 10, alpha: 0, duration: 260,
      onComplete: () => ring.destroy(),
    });

    const all: SpiritTarget[] = h.combat.collectTargets();
    // 归父法术（回旋炎波）：身份从弹体取，不写死 id
    const prevTag = damageStats.setTag('spell', p.sourceKey ?? undefined, p.sourceLabel ?? undefined);
    try {
      for (const e of h.combat.snapshotOf(all)) {
        if (!e.active || (e as unknown as { isDead?: boolean }).isDead) continue;
        if (Phaser.Math.Distance.Between(x, y, e.x, e.y) >= r) continue;
        // 余波是**土行**伤害：相克按土行与目标五行判（土克水 ×2 / 木克土 ×0.5）。
        // 它与主撞击的火行相克是两个独立乘区 —— 主伤算的是「火打这个目标」，
        // 余波算的是「土打这个目标」，各用各的尺子，不是对同一份伤害结算两次。
        const el = (e as unknown as { element?: Element }).element ?? 'none';
        const mul = elementMultiplier('earth', el);
        setTargetAttackElement(e, 'earth');
        const dead = e.takeDamage(dmg * mul);
        h.onEnemyHit(e, color, mul, 'earth');
        if (dead) h.dispatchDeath(e);
      }
      this.damageGodHandIfInRange(x, y, r, dmg, 'earth');
      this.damageWoodDragons(x, y, r, dmg, 'earth');
    } finally {
      damageStats.restoreTag(prevTag);
    }
  }

  /**
   * 杀伐之斧 · 进化：溢出伤害溅射。
   *
   * 只在「本技能击杀」时被调用一次，且**不递归** —— 这里打死的目标不会再触发溅射，
   * 对应文档里的「溢出伤害击杀不再溅射」。所以它是一个独立函数而不是把
   * damageInRadius 再调一遍：后者会带上相克乘区与二次溅射的可能。
   *
   * 溅射量直接用溢出值（已经过防御的实际伤害），不再乘五行相克 ——
   * 再乘一次等于对同一份伤害做两次相克结算。
   */
  splashOverflow(
    x: number, y: number, amount: number, element: Element,
    sourceKey?: string, sourceLabel?: string,
  ): void {
    const h = this.h;
    const r = EVOLVED.axeOverflowRadius;
    const color = ELEMENT_COLORS[element];
    // 表现：金纹斩阵法盘 + 8 片新月金刃错峰甩出 + 八芒爆闪（AxeSplashFx）
    spawnAxeSplashFx(h.scene, h.emitParticle, x, y, r, color);
    // 重击反馈（hitstop 与震屏内部均有全局节流，单次挥斧多段溢出只触发一次）
    h.hitstop?.(HITSTOP_TUNING.heavyMs);
    h.shakeSpell(150, 0.014);
    h.emitFloatText(x, y - 30, `溢出 ${Math.round(amount)}`, color, {
      size: 13, life: 0.7, vy: -44,
    });

    const all = [
      ...h.enemies.getChildren() as Enemy[],
      ...h.disciples.getChildren() as Disciple[],
      ...h.envoys.getChildren() as Envoy[],
      ...h.ancestors.getChildren() as Ancestor[],
    ];
    // 溢出溅射由杀伐之斧派生，即便调用栈已回到别的标签，也必须记 spell。
    // 明细归父法术，身份沿 damageCone 透传下来。
    const prevTag = damageStats.setTag('spell', sourceKey, sourceLabel);
    try {
      for (const e of h.combat.snapshotOf(all)) {
        if (!e.active) continue;
        if ((e as unknown as { isDead?: boolean }).isDead) continue;
        if (Phaser.Math.Distance.Between(x, y, e.x, e.y) >= r) continue;
        // 溢出溅射仍是这一发的金行伤害：不记五行，金行神使会白吃全额
        setTargetAttackElement(e, element);
        const dead = e.takeDamage(amount);
        h.onEnemyHit(e, color, 1, element);
        if (dead) h.dispatchDeath(e);
      }
      this.damageWoodDragons(x, y, r, amount, element);
      const gh = h.getGodHand();
      if (gh && gh.active && !gh.isDead
        && Phaser.Math.Distance.Between(x, y, gh.x, gh.y) < r) {
        this.damageGodHand(gh, amount, element);
        if (!gh.isDead) h.applyThunderMark(gh, element);
      }
    } finally {
      damageStats.restoreTag(prevTag);
    }
  }
}
