/**
 * DeathRewardSystem —— 死亡处理 / 掉落 / 击杀计数（GameScene 拆分第 4 步）。
 *
 * 五种死亡处理、击杀回血、神使馈赠都迁到这里；伤害落地、雷印殉爆、法宝掉落、
 * 天劫推进、所有计数字段仍由 GameScene 持有，通过 host 读写注入 ——
 * 这样不新建一套平行状态，HUD、存档等原有读写路径不用改。
 */
import Phaser from 'phaser';
import { COLORS } from '../utils/colors';
import { WORLD_DEPTH, UI_DEPTH } from '../utils/depth';
import { trackWorldAnnounce } from '../ui/WorldAnnounce';
import { shakeCamera } from './GameSettings';
import { Enemy } from '../entities/Enemy';
import { Disciple } from '../entities/Disciple';
import { Envoy } from '../entities/Envoy';
import { Ancestor } from '../entities/Ancestor';
import { Player } from '../entities/Player';
import { XPGem } from '../entities/XPGem';
import { PlayerStats, rollUpgrades, applyUpgrade } from './UpgradeSystem';
import { TreasureGrade, rollTreasureGrade, TREASURE_DROP, MORTAL_FALLBACK_GRADE } from './TreasureSystem';
import { ELEMENT_NAMES, ELEMENT_COLORS } from './ElementSystem';
import { ATTACK, enemyKindName } from './DeathRecord';
import {
  BOSS_DROP_GEMS, BEAST_DROP_GEMS, DISCIPLE_DROP_GEMS, INNER_DISCIPLE_DROP_GEMS,
  ANCESTOR_DROP_GEMS, ENVOY_DROP_GEMS,
  ANCESTOR_KILLS_PER_SPAWN, INNER_DISCIPLE_KILLS_PER_SPAWN, INNER_DISCIPLE_UNLOCK_SECONDS,
  MAX_ACTIVE_INNER_DISCIPLES, ENVOYS_PER_ROUND,
} from './EnemyStats';
import { xpPerGem } from './XpDropTable';
import { FxSystem } from './FxSystem';
import { ThunderMarkSystem } from './ThunderMarkSystem';

import { FONT_SANS } from '../ui/LacquerStyle';
/** 妖兽统领死亡爆发的五行伤害基础值 */
const BOSS_DEATH_BURST_BASE = 50;
/** 妖兽统领死亡爆发的五行伤害：每存活 1 秒 +0.3 */
const BOSS_DEATH_BURST_TIME_MUL = 0.3;
/**
 * 泥沼蟾死亡毒瘴：
 * - 半径（像素）：150 → 185（v0.8.9）→ **160**（v0.9.4，回收一圈，逼玩家绕一步而不是绕半屏）；
 * - 存在时长（秒）：与视觉环的播放时长同源，残留期间**走进去照样中毒**；
 * - 中毒：每秒最大生命的 2%，持续 **2.5 秒**（v1.1.16，3.5 → 2.5；合计约 5% 最大生命）；
 * - 附带减速：0.7（移速 −30%），2.5 秒。
 */
const TOAD_DEATH_CLOUD_RANGE = 160;
const TOAD_DEATH_CLOUD_SECONDS = 0.7;
const TOAD_DEATH_POISON_RATIO = 0.02;
const TOAD_DEATH_POISON_SECONDS = 2.5;
const TOAD_DEATH_SLOW_MUL = 0.7;
const TOAD_DEATH_SLOW_SECONDS = 2.5;

/**
 * 一片仍在生效的死亡毒瘴。
 *
 * 它是**区域**而不是「死亡那一帧的一次判定」：死亡瞬间开始计时 `remaining`，
 * 到期前玩家走进去仍会中毒；`consumed` 保证同一片毒瘴对玩家只结算一次 ——
 * 否则站在里面每帧都会把 5 秒中毒刷满，变成「站一下就毒到死」。
 */
interface PoisonCloud {
  x: number;
  y: number;
  radius: number;
  remaining: number;
  consumed: boolean;
}

export interface DeathRewardHost {
  scene: Phaser.Scene;
  add: Phaser.GameObjects.GameObjectFactory;
  tweens: Phaser.Tweens.TweenManager;
  cameras: Phaser.Cameras.Scene2D.CameraManager;
  time: Phaser.Time.Clock;
  events: Phaser.Events.EventEmitter;
  readonly fx: FxSystem;
  readonly thunder: ThunderMarkSystem;
  readonly enemies: Phaser.GameObjects.Group;
  readonly disciples: Phaser.GameObjects.Group;
  readonly ancestors: Phaser.GameObjects.Group;
  readonly gems: Phaser.GameObjects.Group;
  getPlayer(): Player;
  getStats(): PlayerStats;
  getCameraCenter(): { cx: number; cy: number; w: number; h: number };
  dropTreasure(x: number, y: number, grade: TreasureGrade, element?: unknown): void;
  /** 一次击杀已结算：凡品「诛邪·烬世」在这里掷碎裂（装备栏侧，见 GameScene） */
  onMortalTreasureKill(): void;
  spawnAncestor(): void;
  spawnInnerDisciple(): void;
  endTribulation(): void;
  getTribulationInterval(): number;
  /** 以下字段仍存于 GameScene（HUD / 存档已有读写路径），这里只是透传 */
  kills: number;
  coin: number;
  discipleKills: number;
  outerDiscipleKills: number;
  readonly elapsed: number;
  envoyRoundKills: number;
  currentBoss: Enemy | null;
  bossSpawned: boolean;
  currentEnvoy: Envoy | null;
  tribulationTimer: number;
  takenUpgrades: Record<string, number>;
  healFloatPending: number;
  healFloatAt: number;
}

export class DeathRewardSystem {
  /** 仍在生效的死亡毒瘴（逐帧推进，见 update） */
  private poisonClouds: PoisonCloud[] = [];

  constructor(private readonly h: DeathRewardHost) {}

  /** 敌人死亡 */
  onEnemyDeath(e: Enemy): void {
    this.h.thunder.detonateThunderOnDeath(e);
    this.h.getPlayer()?.notifySpellTrigger('onKill', { x: e.x, y: e.y });
    this.addKill();
    // 妖兽统领死亡：400 范围黑色爆发（v1.1.5 起由 500 收窄），对玩家施加3秒80%减速+3秒禁疗
    if (e.kind === 'boss') {
      const burstRange = 400;
      // 黑色爆发特效
      const burst = this.h.add.circle(e.x, e.y, 10, COLORS.BLACK, 0.8).setStrokeStyle(8, COLORS.ENEMY_BOSS, 1);
      burst.setDepth(WORLD_DEPTH.FX);
      this.h.tweens.add({ targets: burst, scale: burstRange / 10, alpha: 0, duration: 600, onComplete: () => burst.destroy() });
      // 黑色粒子（走统一粒子池）
      for (let i = 0; i < 20; i++) {
        const a = Math.random() * Math.PI * 2;
        const d = Math.random() * burstRange * 0.8;
        this.h.fx.emitHitParticle(
          e.x, e.y, (Math.cos(a) * d) / 0.8, (Math.sin(a) * d) / 0.8,
          COLORS.BLACK, 0.8, 1 + Math.random() * 1.6,
        );
      }
      // 对范围内玩家施加debuff + 一发对应五行的爆发伤害
      const dist = Phaser.Math.Distance.Between(e.x, e.y, this.h.getPlayer().x, this.h.getPlayer().y);
      if (dist < burstRange) {
        this.h.getPlayer().applySlow(0.2, 3);  // 80%减速3秒
        this.h.getPlayer().applyHealBlock(3);  // 禁疗3秒
        // 五行爆发：50 + 存活秒数 × 0.3（走 takeDamage，五行减伤 / 防御 / 无敌帧照常生效）
        const burstDamage = BOSS_DEATH_BURST_BASE + this.h.elapsed * BOSS_DEATH_BURST_TIME_MUL;
        this.h.getPlayer().takeDamage(burstDamage, undefined, {
          source: { enemy: enemyKindName(e.kind), attack: ATTACK.bossBurst },
        });
        // 元素飘字：让「挨了一下五行爆发」有明确归因，而不是只看到血条掉
        this.h.fx.emitFloatText(
          this.h.getPlayer().x, this.h.getPlayer().y - 42,
          `${ELEMENT_NAMES[e.element]}行爆发 ${Math.round(burstDamage)}`,
          ELEMENT_COLORS[e.element],
          { size: 14, life: 0.9, vy: -40 },
        );
      }
    }
    // 泥沼蟾死亡：喷出 0.7 秒的毒瘴（区域内中毒 + 减速）—— 让「清怪顺序」变成需要判断的事
    if (e.kind === 'toad') {
      const cloudRange = TOAD_DEATH_CLOUD_RANGE;
      const cloud = this.h.add.circle(e.x, e.y, 12, COLORS.ELEMENT_WOOD, 0.35)
        .setStrokeStyle(3, COLORS.ELEMENT_WOOD, 0.85);
      cloud.setDepth(WORLD_DEPTH.FX);
      // 视觉与判定同源：两边都读 TOAD_DEATH_CLOUD_SECONDS，改时长只改一处
      this.h.tweens.add({
        targets: cloud, scale: cloudRange / 12, alpha: 0, duration: TOAD_DEATH_CLOUD_SECONDS * 1000, ease: 'Cubic.out',
        onComplete: () => cloud.destroy(),
      });
      for (let i = 0; i < 16; i++) {
        const a = Math.random() * Math.PI * 2;
        const d = Math.random() * cloudRange * 0.7;
        this.h.fx.emitHitParticle(
          e.x, e.y, (Math.cos(a) * d) / 0.7, (Math.sin(a) * d) / 0.7,
          COLORS.ELEMENT_WOOD, 0.7, 1 + Math.random() * 0.8,
        );
      }
      // 不再当场判距离：登记成一片区域，由 update 逐帧判定（走进去也算）
      this.poisonClouds.push({
        x: e.x, y: e.y, radius: cloudRange,
        remaining: TOAD_DEATH_CLOUD_SECONDS, consumed: false,
      });
    }
    // 死亡爆裂特效（走统一粒子池：原先每次击杀新建 8 个对象 + 8 个补间）
    const deathColor = e.kind === 'boss' ? COLORS.DANGER : COLORS.LIGHTNING;
    for (let i = 0; i < 8; i++) {
      const a = Math.random() * Math.PI * 2;
      const d = Math.random() * 25 + 5;
      this.h.fx.emitHitParticle(e.x, e.y, (Math.cos(a) * d) / 0.4, (Math.sin(a) * d) / 0.4, deathColor, 0.4, 1.1);
    }
    // 掉落灵石
    const gemCount = e.kind === 'boss' ? BOSS_DROP_GEMS : BEAST_DROP_GEMS;
    for (let i = 0; i < gemCount; i++) {
      const ox = (Math.random() - 0.5) * 20;
      const oy = (Math.random() - 0.5) * 20;
      const gem = new XPGem(this.h.scene, e.x + ox, e.y + oy, xpPerGem(e.kind));
      this.h.gems.add(gem);
    }
    // boss 死亡
    if (e.kind === 'boss') {
      this.h.currentBoss = null;
      this.h.bossSpawned = false;
      shakeCamera(this.h.cameras.main, 300, 0.015);
      this.h.events.emit('boss-dead');
    }
    e.destroy();
  }

  /**
   * 逐帧推进死亡毒瘴（由 `GameScene.update` 调用）。
   *
   * 判定用「圆心到玩家的距离」而不是物理体相交：毒瘴不属于任何碰撞组，
   * 也不需要被弹体 / 土墙拦截。玩家死亡（`hp <= 0`）时不再施加，
   * 避免在结算画面里挂一层永远看不到的中毒。
   */
  update(dt: number): void {
    if (this.poisonClouds.length === 0) return;
    const player = this.h.getPlayer();
    for (const c of this.poisonClouds) {
      c.remaining -= dt;
      if (c.consumed || c.remaining <= 0 || !player || player.hp <= 0) continue;
      if (Phaser.Math.Distance.Between(c.x, c.y, player.x, player.y) < c.radius) {
        player.applyPoison(TOAD_DEATH_POISON_RATIO, TOAD_DEATH_POISON_SECONDS, {
          enemy: enemyKindName('toad'), attack: ATTACK.toadCloud,
        });
        player.applySlow(TOAD_DEATH_SLOW_MUL, TOAD_DEATH_SLOW_SECONDS);
        c.consumed = true;
      }
    }
    this.poisonClouds = this.poisonClouds.filter(c => c.remaining > 0);
  }

  /** 重开一局时清空残留毒瘴：上一局死在地图中间的蟾不该在新局生效 */
  clearHazards(): void {
    this.poisonClouds.length = 0;
  }

  /** 弟子死亡 */
  onDiscipleDeath(d: Disciple): void {
    this.h.thunder.detonateThunderOnDeath(d);
    this.addKill();
    this.h.discipleKills++;
    const isInner = d.tier === 'inner';
    if (!isInner) this.h.outerDiscipleKills++;
    // 死亡爆裂特效（金色，比普通敌人更华丽；走统一粒子池）
    // 执事额外补一圈青蓝：一眼能分清"死的是普通弟子还是执事"
    const burstCount = isInner ? 22 : 14;
    for (let i = 0; i < burstCount; i++) {
      const a = Math.random() * Math.PI * 2;
      const dist = Math.random() * (isInner ? 48 : 35) + 5;
      const color = isInner && i % 2 === 0 ? COLORS.INFO : COLORS.TEXT_GOLD;
      this.h.fx.emitHitParticle(d.x, d.y, (Math.cos(a) * dist) / 0.6, (Math.sin(a) * dist) / 0.6, color, 0.6, 1.35);
    }
    // 掉落更多灵石：执事 8 颗（总经验 17，每颗 2.125，见 XpDropTable）
    const gemCount = isInner ? INNER_DISCIPLE_DROP_GEMS : DISCIPLE_DROP_GEMS;
    for (let i = 0; i < gemCount; i++) {
      const ox = (Math.random() - 0.5) * 30;
      const oy = (Math.random() - 0.5) * 30;
      const gem = new XPGem(this.h.scene, d.x + ox, d.y + oy, xpPerGem(isInner ? 'inner' : 'disciple'));
      this.h.gems.add(gem);
    }
    // 掉落法宝：弟子 40% 人品 / 5% 地品、执事 45% / 5%（见 TREASURE_DROP）；
    // 掷空时兜底一件**凡品**——「空手」在这个阶段只会让开局更枯燥，
    // 而凡品会碎、不能合成，给一件既补手感又不会堆出滚雪球。
    const discipleDrop = rollTreasureGrade(isInner ? TREASURE_DROP.innerDisciple : TREASURE_DROP.disciple);
    this.h.dropTreasure(d.x, d.y, discipleDrop ?? MORTAL_FALLBACK_GRADE);
    shakeCamera(this.h.cameras.main, isInner ? 200 : 120, isInner ? 0.009 : 0.006);
    d.destroy();

    // 每击杀 ANCESTOR_KILLS_PER_SPAWN（6）个弟子刷新宗门老祖
    if (this.h.discipleKills % ANCESTOR_KILLS_PER_SPAWN === 0) {
      this.h.time.delayedCall(1500, () => this.h.spawnAncestor());
    }
    // 每击杀 3 名外门弟子刷新一名内门执事（70 秒后才开始，同场上限 2 名）
    if (this.h.outerDiscipleKills % INNER_DISCIPLE_KILLS_PER_SPAWN === 0
      && this.h.elapsed >= INNER_DISCIPLE_UNLOCK_SECONDS) {
      const aliveInner = this.h.disciples.getChildren()
        .filter(c => c.active && (c as Disciple).tier === 'inner').length;
      if (aliveInner < MAX_ACTIVE_INNER_DISCIPLES) {
        this.h.time.delayedCall(1200, () => this.h.spawnInnerDisciple());
      }
    }
  }

  /** 老祖死亡 */
  onAncestorDeath(a: Ancestor): void {
    this.h.thunder.detonateThunderOnDeath(a);
    this.addKill();
    // 死亡爆裂特效（紫色华丽；走统一粒子池）
    for (let i = 0; i < 25; i++) {
      const ang = Math.random() * Math.PI * 2;
      const dist = Math.random() * 50 + 10;
      this.h.fx.emitHitParticle(
        a.x, a.y, (Math.cos(ang) * dist) / 0.8, (Math.sin(ang) * dist) / 0.8,
        i % 2 ? COLORS.MAGNETIC_GLOW : COLORS.TEXT_GOLD, 0.8, 1.65,
      );
    }
    // 掉落大量灵石
    for (let i = 0; i < ANCESTOR_DROP_GEMS; i++) {
      const ox = (Math.random() - 0.5) * 40;
      const oy = (Math.random() - 0.5) * 40;
      const gem = new XPGem(this.h.scene, a.x + ox, a.y + oy, xpPerGem('ancestor'));
      this.h.gems.add(gem);
    }
    // 掉落法宝：25% 人品 / 70% 地品 / 5% 天品（合计 100%，必掉）
    const ancestorDrop = rollTreasureGrade(TREASURE_DROP.ancestor);
    if (ancestorDrop) this.h.dropTreasure(a.x, a.y, ancestorDrop);
    shakeCamera(this.h.cameras.main, 300, 0.015);
    a.destroy();
  }

  /** 神使死亡：天劫解除 + 随机馈赠一项普通升级 + 现有点数结算 */
  onEnvoyDeath(): void {
    if (this.h.currentEnvoy) this.h.thunder.detonateThunderOnDeath(this.h.currentEnvoy);
    const envoy = this.h.currentEnvoy;
    if (!envoy) return;
    // 神使也是「敌人」：击杀回复照算（不走 addKill —— 神使不计入妖兽击杀数）
    this.healOnKill();
    this.h.envoyRoundKills++;
    // 每击败一个神使，当前存活的妖兽 / 弟子 / 老祖 +3 防御；
    // 新神使在 spawnEnvoy 里按已击杀神使数获得累计防御。
    const allEnemies = [
      ...this.h.enemies.getChildren() as Enemy[],
      ...this.h.disciples.getChildren() as Disciple[],
      ...this.h.ancestors.getChildren() as Ancestor[],
    ];
    for (const e of allEnemies) {
      if (e.defense) e.defense.defense += 3;
    }
    // 死亡爆裂特效
    const elemColor = ELEMENT_COLORS[envoy.element];
    for (let i = 0; i < 40; i++) {
      const a = Math.random() * Math.PI * 2;
      const dist = Math.random() * 60 + 10;
      this.h.fx.emitHitParticle(
        envoy.x, envoy.y, (Math.cos(a) * dist) / 0.9, (Math.sin(a) * dist) / 0.9,
        i % 2 ? elemColor : COLORS.WHITE, 0.9, 1 + Math.random() * 1.6,
      );
    }
    // 掉落灵石
    for (let i = 0; i < ENVOY_DROP_GEMS; i++) {
      const ox = (Math.random() - 0.5) * 50;
      const oy = (Math.random() - 0.5) * 50;
      const gem = new XPGem(this.h.scene, envoy.x + ox, envoy.y + oy, xpPerGem('envoy'));
      this.h.gems.add(gem);
    }
    shakeCamera(this.h.cameras.main, 600, 0.025);

    // 掉落对应五行的地品法宝（rollTreasure 内部按 element 过滤，无匹配时回退按品级随机）
    this.h.dropTreasure(envoy.x, envoy.y, 'earth', envoy.element);

    // 神使馈赠：白送一项尚未叠满的 UPGRADE_POOL 升级（不弹三选一、不发经验）
    this.grantEnvoyReward(envoy.x, envoy.y);

    // 解除封锁
    this.h.endTribulation();
    this.h.currentEnvoy = null;
    envoy.destroy();

    // 判断是否本轮神使都击败
    if (this.h.envoyRoundKills >= ENVOYS_PER_ROUND) {
      // 5 名神使清空：只重置天劫倒计时，下次天劫抽到「神之手」。
      // 这里**不发横幅** —— 神之手要等倒计时结束才真正生成，提前喊一次「神之手降临」
      // 会让玩家以为它已经在场（0.8.1 的回归，横幅由 spawnGodHand 独占）。
      this.h.tribulationTimer = this.h.getTribulationInterval();
    } else {
      // 未集齐5个，等下次天劫生成下一个神使
      const { cx, cy } = this.h.getCameraCenter();
      const text = this.h.add.text(cx, cy - 80,
        `神使陨落 · 余 ${5 - this.h.envoyRoundKills} 位`, {
          fontFamily: FONT_SANS,
          fontSize: '24px',
          color: '#ffd54f',
          fontStyle: 'bold',
          stroke: '#000',
          strokeThickness: 4,
        }).setOrigin(0.5).setAlpha(0).setDepth(UI_DEPTH.ANNOUNCE);
      trackWorldAnnounce(text.scene, text, 'notice');
      this.h.tweens.add({
        targets: text,
        alpha: 1,
        duration: 400,
        yoyo: true,
        hold: 1200,
        onComplete: () => text.destroy(),
      });
      // 重置天劫倒计时，等下次天劫
      this.h.tribulationTimer = this.h.getTribulationInterval();
    }
  }

  /**
   * 记一次击杀：击杀数只作统计，灵钱是坊市货币。
   * 两者必须一起加 —— 统一入口可避免以后新增击杀点只加统计不加钱。
   */
  addKill(): void {
    this.h.kills++;
    this.h.coin++;
    this.healOnKill();
    // 凡品「诛邪·烬世」的碎裂判定挂在「击杀」上：这里是一次击杀的唯一收口
    // （普攻 / 法术 / 法宝 / 灵宝 / DoT 的击杀都会经过 addKill）。
    this.h.onMortalTreasureKill();
  }

  /**
   * 击杀回复（噬魂幡 / 移花接木龛）。
   *
   * 数据来源是**已装备法宝的 effect 字段**，不在这里另写一份数值：
   *   · `healPerKill`    固定值（噬魂幡 1 点）
   *   · `healPerKillPct` 生命上限百分比（移花接木龛 1%）
   *
   * 飘字做了合并：后期 AoE 一秒能清一片，逐个飘 "+1" 会糊屏且吃掉飘字池，
   * 所以按 0.4 秒的窗口聚合，只显示这段时间累计回复量。
   */
  healOnKill(): void {
    let flat = 0;
    let pct = 0;
    for (const t of this.h.getStats().equippedTreasures) {
      if (!t) continue;
      if (t.effect.healPerKill) flat += t.effect.healPerKill;
      if (t.effect.healPerKillPct) pct += t.effect.healPerKillPct;
    }
    if (flat <= 0 && pct <= 0) return;
    const amount = flat + this.h.getStats().maxHp * pct;
    if (amount <= 0) return;

    const before = this.h.getPlayer().hp;
    // heal 内部会处理禁疗与上限夹取，这里只按「实际回复量」做反馈
    this.h.getPlayer().heal(amount);
    const gained = this.h.getPlayer().hp - before;
    if (gained <= 0) return;

    this.queueHealFloat(gained);
  }

  /**
   * 回复飘字入队：击杀回复与吸血共用同一个 0.4 秒窗口。
   *
   * 两条来源如果各飘一次，满屏 AoE + 吸血时绿色数字会盖住血条；
   * 合并成「这段时间一共回了多少」既省飘字池，读数也更像"总量"而不是抖动。
   */
  queueHealFloat(gained: number): void {
    if (gained <= 0) return;
    this.h.healFloatPending += gained;
    const now = this.h.time.now;
    if (now - this.h.healFloatAt < 400) return;
    this.h.healFloatAt = now;
    const total = Math.round(this.h.healFloatPending);
    this.h.healFloatPending = 0;
    if (total <= 0) return;
    if (!this.h.getPlayer()?.active) return;
    this.h.fx.emitFloatText(
      this.h.getPlayer().x + (Math.random() - 0.5) * 14, this.h.getPlayer().y - 34,
      `+${total}`, COLORS.GREEN,
      { size: 12, life: 0.62, vy: -40, drift: 8 },
    );
  }

  /**
   * 神使馈赠：从 UPGRADE_POOL 里随机挑一项**没有叠满**的升级直接给玩家。
   *
   * 复用 `rollUpgrades(taken, 1)` 而不是另写一份随机：它已经处理了
   * `maxStacks` 过滤与稀有度权重，与正常升级三选一同口径；整池叠满时返回空数组，
   * 这里静默跳过（不弹窗、不报错）。
   *
   * 必须调 `player.onUpgrade(maxHpBefore)`：它不是境界升级，**不给**固定成长，
   * 只把「生命上限变化」同步到当前血量，避免拿了 +生命上限的奖励反而显得更虚。
   */
  grantEnvoyReward(x: number, y: number): void {
    const reward = rollUpgrades(this.h.takenUpgrades, 1)[0];
    if (!reward) return;
    // 神使馈赠不是境界升级，不给固定成长；只同步生命上限变化
    const maxHpBefore = this.h.getStats().maxHp;
    applyUpgrade(this.h.getStats(), reward);
    this.h.takenUpgrades[reward.id] = (this.h.takenUpgrades[reward.id] ?? 0) + 1;
    this.h.getPlayer().onUpgrade(maxHpBefore);

    const { cx, cy } = this.h.getCameraCenter();
    const title = this.h.add.text(cx, cy - 150, `神使馈赠 · ${reward.name}`, {
      fontFamily: FONT_SANS,
      fontSize: '22px', color: '#ffd54f', fontStyle: 'bold',
      stroke: '#000', strokeThickness: 5,
    }).setOrigin(0.5).setAlpha(0).setDepth(UI_DEPTH.ANNOUNCE);
    const sub = this.h.add.text(cx, cy - 118, reward.desc, {
      fontFamily: FONT_SANS,
      fontSize: '14px', color: '#efe8d8',
      stroke: '#000', strokeThickness: 4,
    }).setOrigin(0.5).setAlpha(0).setDepth(UI_DEPTH.ANNOUNCE);
    trackWorldAnnounce(title.scene, title);
    trackWorldAnnounce(sub.scene, sub);
    this.h.tweens.add({
      targets: [title, sub],
      alpha: 1,
      duration: 380,
      yoyo: true,
      hold: 1900,
      onComplete: () => {
        if (title.active) title.destroy();
        if (sub.active) sub.destroy();
      },
    });
    // 陨落点再飘一次名字：镜头跟着玩家走时，中央公告可能已经滑出视野
    this.h.fx.emitFloatText(x, y - 40, reward.name, 0xffd54f, { size: 16, life: 1.4 });
  }
}
