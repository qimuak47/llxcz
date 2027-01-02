/**
 * ThunderMarkSystem —— 引雷印：叠层、定时引爆、死亡殉爆、传导（GameScene 拆分第 4 步）。
 *
 * 伤害落地与妖兽死亡结算仍由 GameScene 提供（damageInRadius / dispatchDeath），
 * 通过 host 回调注入；这样本系统不反向依赖死亡奖励、掉落、天劫推进。
 */
import Phaser from 'phaser';
import { COLORS } from '../utils/colors';
import { WORLD_DEPTH } from '../utils/depth';
import { Enemy } from '../entities/Enemy';
import { GodHand } from '../entities/GodHand';
import { WoodDragon } from '../entities/WoodDragon';
import { Player } from '../entities/Player';
import { Element, elementMultiplier } from './ElementSystem';
import { setTargetAttackElement } from './HumanoidElementTraits';
import { MARK_TUNING, MarkState, addThunderMark } from './MarkSystem';
import { EVOLVED } from './SpellConstants';
import { damageStats } from './DamageStats';
import { FxSystem } from './FxSystem';
import { CombatResolver, SpiritTarget } from './CombatResolver';

/**
 * 引雷印「死亡殉爆」的伤害系数：伤害 = 定时引爆公式 × 该系数。
 * 0.5 → 0.3（2026-11-21）：殉爆覆盖一整片，且能与定时引爆、传导同时结算，
 * 是引雷印在统计里占比过高的主要来源。
 */
export const THUNDER_DEATH_BLAST_DAMAGE_MUL = 0.3;
/**
 * 引雷印「死亡殉爆」半径相对传导半径的比例。
 * 0.6 → 0.42（削弱 30%）：195 px → 136 px。
 * 小于传导半径是为了避免一次死亡把整屏清空。
 */
export const THUNDER_DEATH_BLAST_RATIO = 0.42;
/** 引雷印「死亡引爆」半径（像素）：传导半径 × 上面的比例 */
export const THUNDER_DEATH_BLAST_RADIUS = Math.round(MARK_TUNING.thunderChainRadius * THUNDER_DEATH_BLAST_RATIO);

/** 可挂引雷印的目标：四类敌人 + 神之手 + 木行游龙 */
export type MarkTarget = SpiritTarget | GodHand | WoodDragon;

export interface ThunderHost {
  add: Phaser.GameObjects.GameObjectFactory;
  tweens: Phaser.Tweens.TweenManager;
  readonly fx: FxSystem;
  combat: CombatResolver;
  getPlayer(): Player | undefined;
  getGodHand(): GodHand | null;
  getWoodDragons(): WoodDragon[];
  dispatchDeath(e: unknown): void;
  damageInRadius(x: number, y: number, radius: number, damage: number, element: Element): number;
  damageGodHandIfInRange(x: number, y: number, radius: number, damage: number, element: Element): number;
  damageWoodDragons(x: number, y: number, radius: number, damage: number, element: Element): number;
}

export class ThunderMarkSystem {
  /** 殉爆闸门：本次殉爆造成的击杀不再触发第二次殉爆 */
  private thunderDeathBlastActive = false;

  constructor(private readonly h: ThunderHost) {}

  /**
   * 引雷印专属爆炸特效。
   *
   * 不再复用 `drawHitFx`（那是每发弹体命中都有的通用火花，只换颜色分不出来）。
   * 这里画「青雷贯心」：中心亮芯 + 6 道放射状折线电弧 + 双层冲击环，
   * 用一个 Graphics 一次性绘制、淡出后销毁，视觉上和所有普通命中都不同。
   */
  drawThunderBurst(x: number, y: number, radius: number): void {
    const g = this.h.add.graphics();
    g.setDepth(WORLD_DEPTH.FX_TOP);
    const core = Math.max(10, radius * 0.28);

    // 中心亮芯：三层同心圆，青雷色向外递减
    g.fillStyle(COLORS.WHITE, 0.95);
    g.fillCircle(x, y, core * 0.32);
    g.fillStyle(COLORS.JADE_LIGHTNING, 0.55);
    g.fillCircle(x, y, core * 0.62);
    g.lineStyle(2, COLORS.JADE_LIGHTNING, 0.85);
    g.strokeCircle(x, y, core);

    // 放射电弧：6 道带折角的青雷，长度按半径取 60%~90%，每道随机偏转
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + Math.random() * 0.3;
      const len = radius * (0.6 + Math.random() * 0.3);
      const midA = a + (Math.random() - 0.5) * 0.5;
      const mx = x + Math.cos(midA) * len * 0.55;
      const my = y + Math.sin(midA) * len * 0.55;
      const ex = x + Math.cos(a) * len;
      const ey = y + Math.sin(a) * len;
      g.lineStyle(3, COLORS.JADE_LIGHTNING, 0.75);
      g.beginPath();
      g.moveTo(x + Math.cos(a) * core, y + Math.sin(a) * core);
      g.lineTo(mx, my);
      g.lineTo(ex, ey);
      g.strokePath();
      g.lineStyle(1, COLORS.WHITE, 0.9);
      g.beginPath();
      g.moveTo(mx, my);
      g.lineTo(ex, ey);
      g.strokePath();
    }

    // 双层冲击环：内环实、外环虚，扩散中淡出
    g.lineStyle(3, COLORS.JADE_LIGHTNING, 0.8);
    g.strokeCircle(x, y, radius * 0.5);
    g.lineStyle(1.5, COLORS.WHITE, 0.5);
    g.strokeCircle(x, y, radius * 0.78);

    this.h.tweens.add({
      targets: g,
      alpha: 0,
      duration: 340,
      ease: 'Quad.easeOut',
      onComplete: () => g.destroy(),
    });
  }

  /**
   * 只挂引雷印，不做五行反应。
   * 精英 / 神使 / 神之手 / 游龙不属于「妖兽」，没有五行印记语义，
   * 但引雷印必须对它们生效 —— 否则这个法术在 BOSS 战里等于不存在。
   */
  applyThunderMark(target: MarkTarget, element: Element): void {
    if (element === 'none') return;
    const host = target as unknown as { marks?: MarkState };
    if (!host.marks) return;
    const thunder = this.h.getPlayer()?.getThunderMarkSpell();
    if (thunder) addThunderMark(host.marks, 1, undefined, this.thunderStackCap(thunder), false);
  }

  /**
   * 引雷印的层数上限：进化后 6 → 15。
   * 上限属于「玩家持有的那个法术」，不属于印记本身 —— 所以由施加点算好再传给
   * `addThunderMark`，`MarkSystem` 不反向依赖 `SpellDef`。
   */
  thunderStackCap(spell: { evolved?: boolean }): number {
    return spell.evolved ? EVOLVED.thunderMaxStacks : MARK_TUNING.thunderMaxStacks;
  }

  /**
   * 进化（引雷印）：老雷的**普通攻击**也叠一层引雷。
   *
   * 普通攻击没有五行，所以它不走 `applyHitMarks`（那里第一行就 `element === 'none'`
   * 返回）—— 印记系统是「五行命中」的产物，而这是升格后的特权。
   * 对妖兽 / 弟子 / 老祖 / 神使 / 神之手 / 游龙都生效；
   * 五行反应仍只对妖兽判定。
   */
  applyBasicAttackThunderMark(e: MarkTarget): void {
    const spell = this.h.getPlayer()?.getThunderMarkSpell();
    if (!spell?.evolved) return;
    if (!e.marks) return;
    // 普攻叠层不刷新引信：层数继续涨，但 1.4 秒倒计时照原样走。
    addThunderMark(e.marks, 1, undefined, this.thunderStackCap(spell), false);
  }

  /**
   * 消费引雷印引爆（每帧由敌人更新循环调用）。
   *
   * 引爆作用于「本体 + 一个邻近目标」：本体按层数吃伤害，邻近目标只被**传导 1 层**
   * 引雷印（1.4 s 后再炸）。传导而不是直接结算，是为了让连锁有节奏地铺开，
   * 而不是一次命中同时炸掉一整片。目标身上已有印记时同样接收（叠加一层并刷新计时）。
   */
  consumeThunderMark(e: MarkTarget): void {
    const stacks = e.thunderPopPending;
    if (stacks <= 0) return;
    e.thunderPopPending = 0;

    const spell = this.h.getPlayer()?.getThunderMarkSpell();
    if (!spell) return;

    const base = this.h.getPlayer()?.stats.damage ?? 20;
    // 引雷印是**木行**伤害：按五行相克结算（木克土 ×2 / 被金克 ×0.5），
    // 与其它木行法术同一把尺子。取 `spell.element` 而不是写死 'wood'，
    // 这样面板上标什么五行，落地就是什么五行。
    const mul = elementMultiplier(spell.element, e.element);
    const damage = base * (spell.damageMul ?? 0.8) * stacks * mul;
    // 引爆发生在每帧的敌人更新循环里（见 update 的 consumeThunderMark 调用点），
    // 早已脱离 spell-effects 的同步栈 —— 必须在这里恢复 `spell`。
    // 明细归「引雷印」本身（spell 就是查出来的那个法术定义）。
    const prevTag = damageStats.setTag('spell', spell.id, spell.name);
    try {
      let dead = false;
      if (e instanceof WoodDragon) {
        dead = e.takeDamage(damage, spell.element);
      } else {
        // 神使 / 神之手 / 弟子 / 老祖的五行减伤都读 lastAttackElement（Enemy 无此方法，helper 自动跳过）
        setTargetAttackElement(e, spell.element);
        dead = e.takeDamage(damage);
      }
      // 引雷专属爆炸：不再复用通用命中火花换色（那效果在每发弹体上都出现）
      this.drawThunderBurst(e.x, e.y, 42);
      // 同目标 0.85s 内只飘一次「引雷 ×N」标签（传导两点互传时每 0.4s 爆一次，原样发会把池子挤满）
      const lbl = e as unknown as { _thunderLblAt?: number };
      const lblNow = performance.now();
      if (lblNow - (lbl._thunderLblAt ?? -1e9) >= 850) {
        lbl._thunderLblAt = lblNow;
        this.h.fx.emitFloatText(e.x, e.y - 48, `引雷 ×${stacks}`, COLORS.JADE_LIGHTNING, {
          size: 14, life: 0.8, vy: -40, priority: 'normal',
        });
      }
      // 非妖兽的死亡由各自 update 循环 / 死亡清理统一处理，避免同一帧二次回调。
      if (dead && e instanceof Enemy) this.h.dispatchDeath(e);
    } finally {
      damageStats.restoreTag(prevTag);
    }

    // 传导：向 325 px 内最近的若干个目标各传 1 层，**不再排除已挂印的目标**
    // （v0.7.8 之后）：命中带印的敌人就是叠加一层并刷新计时，密集怪群里能更快堆到上限。
    //
    // 代价是这条链**不再天然收敛**：A 引爆清空自己 → 传给 B；B 引爆清空自己 → 传回 A。
    // 两个相邻目标就会以 `thunderDuration`（1.4 秒）的节奏一直互相传下去，直到其中一方死亡。
    // 这是「允许叠加」的直接后果，不是 bug：单层引爆基础只有 0.5 系数，读作「引雷在敌群里持续放电」。
    // 传导范围覆盖所有敌人类别；五行反应仍然只挂妖兽。
    const channelR2 = MARK_TUNING.thunderChainRadius ** 2;
    const candidates: { e: MarkTarget; d2: number }[] = [];
    const all: MarkTarget[] = [
      ...this.h.combat.collectTargets(),
      ...(this.h.getGodHand() ? [this.h.getGodHand()!] : []),
      ...this.h.getWoodDragons(),
    ];
    for (const other of this.h.combat.snapshotOf(all)) {
      if (!other.active || other.isDead || other === e) continue;
      const d2 = Phaser.Math.Distance.Between(e.x, e.y, other.x, other.y) ** 2;
      if (d2 > channelR2) continue;
      candidates.push({ e: other, d2 });
    }
    candidates.sort((a, b) => a.d2 - b.d2);
    for (const c of candidates.slice(0, MARK_TUNING.thunderChainTargets)) {
      addThunderMark(c.e.marks, 1, undefined, this.thunderStackCap(spell));
    }
  }

  /**
   * 引雷印 · 死亡引爆（方案 A）。
   *
   * 目标带着未引爆的层数死去时，层数不会随实体销毁蒸发，而是以死亡点为心
   * 兑现成一次范围伤害。这解决的是「引信 1.4 秒 > 杂兵平均寿命」导致层数永远
   * 攒不满的结构性问题 —— 现在杂兵潮也能兑现层数，不必等非死不可的 BOSS。
   *
   * 连锁封顶：本次范围伤害造成的击杀**不再触发第二次死亡引爆**（闸门），
   * 但仍会照常传导层数给邻近目标，让雷链继续以 1.4 秒节奏铺开。
   */
  detonateThunderOnDeath(e: MarkTarget): void {
    if (this.thunderDeathBlastActive) return;
    const stacks = e.marks?.thunder?.stacks ?? 0;
    if (stacks <= 0) return;
    const spell = this.h.getPlayer()?.getThunderMarkSpell();
    if (!spell) return;

    // 先清印记再结算，避免同一次死亡在别的入口被重复引爆
    e.marks!.thunder = null;
    const base = this.h.getPlayer()?.stats.damage ?? 20;
    // 与 1.4 秒定时引爆共用同一条公式：基础伤害 × 每层倍率 × 层数（殉爆另乘 `THUNDER_DEATH_BLAST_DAMAGE_MUL`）。
    // 范围伤害里 damageInRadius 会逐目标乘五行相克，这里不预先乘。
    const damage = base * (spell.damageMul ?? 0.4) * stacks * THUNDER_DEATH_BLAST_DAMAGE_MUL;
    const bx = e.x;
    const by = e.y;
    const prevTag = damageStats.setTag('spell', spell.id, spell.name);
    this.thunderDeathBlastActive = true;
    try {
      this.h.damageInRadius(bx, by, THUNDER_DEATH_BLAST_RADIUS, damage, spell.element);
      this.h.damageGodHandIfInRange(bx, by, THUNDER_DEATH_BLAST_RADIUS, damage, spell.element);
      this.h.damageWoodDragons(bx, by, THUNDER_DEATH_BLAST_RADIUS, damage, spell.element);
      this.drawThunderBurst(bx, by, THUNDER_DEATH_BLAST_RADIUS);
    } finally {
      this.thunderDeathBlastActive = false;
      damageStats.restoreTag(prevTag);
    }

    // 传导：向邻近目标各传 1 层，保持雷链节奏；与定时引爆同一半径与目标数。
    const channelR2 = MARK_TUNING.thunderChainRadius ** 2;
    const all: MarkTarget[] = [
      ...this.h.combat.collectTargets(),
      ...(this.h.getGodHand() ? [this.h.getGodHand()!] : []),
      ...this.h.getWoodDragons(),
    ];
    const candidates: { e: MarkTarget; d2: number }[] = [];
    for (const other of this.h.combat.snapshotOf(all)) {
      if (!other.active || other.isDead || other === e) continue;
      const d2 = Phaser.Math.Distance.Between(bx, by, other.x, other.y) ** 2;
      if (d2 > channelR2) continue;
      candidates.push({ e: other, d2 });
    }
    candidates.sort((a, b) => a.d2 - b.d2);
    for (const c of candidates.slice(0, MARK_TUNING.thunderChainTargets)) {
      addThunderMark(c.e.marks, 1, undefined, this.thunderStackCap(spell));
    }
  }
}
