/**
 * 法术运行时 —— 机制审计层（第 0 步）
 *
 * 目标：把「触发源 → 选点 → 结算参数 → 施加状态」从两个场景的 switch 里收拢到一处。
 *
 * 现状问题（重构前）：
 *   - 主线 `Player.castSpell` 按 `spell.id` 分发，竞技场 `ArenaScene.castSpell` 按 `spell.type` 分发；
 *     同一个法术在两套代码里语义与表现可以不一致（巨门化暗即为例）。
 *   - `SpellDef.trigger` 从未被消费，全部法术都是 `auto` 计时器。
 *   - 速度、扇形角、漩涡 DPS 系数等「场景差异」散落在两处 switch 里，没有人能一眼看全。
 *
 * 本文件只做三件事：
 *   1. 定义触发源 `SpellTrigger`，并提供 `getTriggerCooldown`（事件型法术的内置冷却，防连锁）。
 *   2. `planSpell` 按 `SpellDef.type` 产出「自身效果」与「世界效果」两组指令；
 *      伤害 / 间隔 / 治疗量复用 `UpgradeSystem` 的单一事实来源。
 *   3. 把场景差异集中为 `SpellTuning`（主线 / 竞技场各一份），不再散落在 case 里。
 *
 * 场景侧只负责把「世界效果」落到自己的实体 API 上；不得再按 `spell.id` 分发。
 */
import { Element } from './ElementSystem';
import {
  SpellDef, PlayerStats, SpellTrigger,
  getSpellDamage, getSpellHeal, getSpellInterval, getSpellRange,
} from './UpgradeSystem';
import {
  ICE_NEEDLE_HIT_RADIUS, FROST_TRAIL, BOUNCE_SWORD, SWORD_SPIRIT, PULL_FIELD, VOLLEY, EVOLVED,
  SACRIFICE_HP_COST_RATIO, COUNTER_PALM,
} from './SpellConstants';
import { getTreasureSpellBonus } from './TreasureSystem';
import { rollCritMultiplier } from './CritSystem';

/** 触发源（单一事实来源在 `UpgradeSystem.SpellTrigger`，此处转出给场景侧用） */
export type { SpellTrigger };

export interface SpellPoint {
  x: number;
  y: number;
}

/** 一次施法的上下文；由 Player / ArenaPlayer 在触发时构造 */
export interface SpellCastContext {
  x: number;
  y: number;
  /** 最近目标；为空时投射物朝右、落点取自身 */
  nearest: SpellPoint | null;
  /** 本次触发来源 */
  source: SpellTrigger;
  /** 事件载荷位置：onDamaged 的攻击者 / onKill 的死亡点 */
  origin?: SpellPoint;
  /**
   * 施法者当前**已损失**的生命（`maxHp - hp`，>0）。
   *
   * 只有罡气反震读它：它把「血条空了多少」直接当伤害资源。
   * 由施法方（`Player.castSpell`）填写，缺省 0 → 退回纯基础伤害。
   */
  lostHp?: number;
  /**
   * 施法者当前是否在移动。
   * 只有「残影寒潭」这类**形态由走位决定**的法术会读它：
   * 移动 → 铺冰面，静止 → 炸霜爆。缺省按「移动」处理（铺冰面），
   * 因为静止形态是特例，而铺冰面是它的常态。
   */
  moving?: boolean;
  /**
   * 本次施法的**额外暴击率**（加法），由施法方按「目标是否站在进化火焰漩涡内」给出。
   * 缺省 0 —— 掷骰仍是 `rollCritMultiplier(stats.critChance + critBonus)`。
   */
  critBonus?: number;
}

/**
 * 场景差异的唯一出处。
 * 主线与竞技场的数值不同属于**既有差异**，这里显式化而不是悄悄统一。
 */
export interface SpellTuning {
  /** 庚金剑气飞行速度 */
  projectileSpeed: number;
  /** 定身寒针飞行速度 */
  iceSpeed: number;
  /** 千机飞刃飞行速度 */
  volleySpeed: number;
  /** 火焰漩涡火球飞行速度 */
  vortexSpeed: number;
  /**
   * 火焰漩涡每秒伤害 / 火球面板伤害。
   * v1.1.2：1.2 → 1.6；2026-12-13：1.6 → 1.2 —— 同一天把「爆炸直伤 2.8 倍」补了回来，
   * 单次施法总量 = 爆炸 2.8 + 持续 3 秒 × 1.2 = 6.4 倍面板（此前是 4.8 倍）。
   */
  vortexDpsRatio: number;
  /** 杀伐之斧扇形半角（弧度） */
  coneHalfAngle: number;
  /** 坚震甲胄护盾比例是否吃法宝法术伤害加成（主线是、竞技场否） */
  shieldScalesWithBonus: boolean;
}

export const MAIN_SPELL_TUNING: SpellTuning = {
  projectileSpeed: 2000,
  iceSpeed: 1500,
  volleySpeed: 1100,
  vortexSpeed: 630,
  vortexDpsRatio: 1.2,
  coneHalfAngle: 0.35,
  shieldScalesWithBonus: true,
};

export const ARENA_SPELL_TUNING: SpellTuning = {
  projectileSpeed: 700,
  iceSpeed: 600,
  volleySpeed: 900,
  vortexSpeed: 420,
  vortexDpsRatio: 0.25,
  coneHalfAngle: Math.PI / 6,
  shieldScalesWithBonus: false,
};

/** 由施法者自身结算的效果（治疗 / 加速 / 护盾 / 自损） */
export type SelfSpellEffect =
  | { kind: 'buff'; heal: number; speedMul: number; duration: number }
  | {
      kind: 'shield'; ratio: number; duration: number;
      /**
       * 进化（坚震甲胄）后的额外防御：护盾存在期间生效。
       * 数值在 `planSpell` 里按「法术等级 × `EVOLVED.shieldDefensePerLevel`」算好再下发 ——
       * 施法者只负责「有没有护盾」，不该自己反查 UpgradeSystem 的等级表。
       */
      defenseBonus?: number;
      /**
       * 进化（坚震甲胄）后的额外五行减伤：护盾**存在期间**生效，
       * 与其他来源乘算叠加。与 `defenseBonus` 同一生命周期 ——
       * 护盾碎了就一起失效，自动恢复时不需要重新施法。
       */
      elementReduction?: number;
    }
  /**
   * 自损：按**当前生命**比例扣血。
   * 必须绕过 invuln 与土行护盾 —— 否则护盾会替法术付代价，而「付代价」正是这个法术的机制本身。
   */
  | { kind: 'hpCost'; ratio: number };

/** 效果本体：场景按 `kind` 落地，不关心是哪个法术打出来的。 */
type SpellEffectBody =
  | {
      kind: 'projectile'; x: number; y: number; vx: number; vy: number;
      damage: number; element: Element;
      poisonRatio?: number; poisonDuration?: number; hitRadius?: number;
      /**
       * 回旋次数（缺省 0 = 普通弹体，命中即按穿透规则消失）。
       * >0 时弹体撞到世界边界或敌人会反弹，且**不**用永久命中集合去重 ——
       * 改用 `rehitCooldown` 的按目标计时。
       */
      bounces?: number;
      /** 同一目标的重复命中冷却（秒）；仅 `bounces > 0` 时有意义 */
      rehitCooldown?: number;
      /**
       * 青玉飞剑外观（剑灵随行的弹体）。
       * 默认宝剑是银白身 + 金剑格，与木行剑灵的青碧配色对不上；
       * 不按 `element === 'wood'` 隐式判断，是因为「配色」是表现层的独立决定，
       * 将来再加一个木行弹道法术时应当能自己选画成什么样。
       */
      jadeBlade?: boolean;
      /**
       * 进化（回旋炎波）：玩家触碰到这道炎波时也能把它拍回去，
       * 且**每次反弹**伤害 ×`BOUNCE_SWORD.evolvedDamageGrowth`。
       */
      bounceEvolved?: boolean;
    }
  | {
      kind: 'aoe'; x: number; y: number; radius: number;
      damage: number; element: Element;
      slow?: { mul: number; duration: number };
      knockback?: number;
      /** 施加「劣甲」减防（玄冰寒流） */
      pojia?: boolean;
      /**
       * 进化（罡气反震）：命中时追加一次「目标当前生命 × EVOLVED.counterEvolvedHpRatio」
       * 的金行伤害。逐目标读当前血量，所以由场景走一条专用结算，
       * 而不是复用普通范围伤害。
       */
      counterEvolved?: boolean;
      /**
       * 命中时施加的重伤秒数（残影寒潭的霜爆）：压制目标回血，同缚苍龙。
       */
      grievous?: number;
      /**
       * 进化（残影寒潭）：本次 aoe **造成伤害时**对每个命中目标附加一次
       * 「命中前缺失血量 × EVOLVED.frostBurstMissingHpMul」的水行伤害。
       * 只有静止霜爆会下发（移动冰面是零伤害场域，触发不了「造成伤害」）。
       */
      frostBurstBonus?: boolean;
    }
  | {
      kind: 'cone'; x: number; y: number; angle: number; halfAngle: number;
      radius: number; damage: number; element: Element;
      /**
       * 进化（杀伐之斧）：本技能**击杀**目标时，把溢出伤害溅射给
       * 400 范围内所有敌人；溅射造成的击杀不再溅射（不递归）。
       */
      evolved?: boolean;
    }
  | {
      /**
       * 罡气反震：从老雷脚下朝**伤害来源**拍出的一条定向矩形掌路。
       *
       * 它不复用 `aoe`，因为差异不只是形状：`aoe` 以受力点为圆心，
       * 会把侧后方围上来的怪一并卷进去；掌路的起点固定在 `x / y`（老雷自己），
       * 方向取攻击者 —— 「贴脸打来的必中、背后的不吃」这条手感全在这里。
       */
      kind: 'counterPalm';
      x: number; y: number;
      /** 朝攻击者的方向（弧度）；拿不到攻击者时退化为最近敌人 */
      angle: number;
      /** 掌路长度（长边，沿 `angle` 方向） */
      length: number;
      /** 掌路宽度（短边，垂直方向的完整宽度） */
      width: number;
      damage: number; element: Element;
      slow?: { mul: number; duration: number };
      /** 进化：按罡气印记层数追加金行伤害，并给目标叠一层印记 */
      counterEvolved?: boolean;
    }
  | {
      kind: 'freeze'; x: number; y: number; speed: number;
      damage: number; element: Element;
      freezeDuration: number; hitRadius: number; directions: number;
      /**
       * 进化（定身寒针）：命中**已处于定身状态**的目标时，追加一次同额寒针伤害。
       * 判定必须在 `onHit`（施加本次定身）之前取，否则「本次挂上的定身」会
       * 被当成「已经定身」，每一发都无条件追伤。
       */
      bonusVsRooted?: boolean;
    }
  | {
      kind: 'volley'; x: number; y: number; damage: number;
      element: Element; count: number; speed: number;
      /** 判定半径（`VOLLEY.hitRadius`，两场景共用） */
      hitRadius: number;
      /**
       * 进化（千机飞刃）：飞刃伤害无视敌方防御与五行减伤。
       * 「末法魔化」的 95% 减伤**照旧生效** —— 那是世界规则级的压制，
       * 不是目标身上的防御属性，被一发金属飞刃绕过去就说不通了。
       */
      evolved?: boolean;
    }
  | {
      kind: 'wall'; x: number; y: number; radius: number; duration: number;
      damage: number; element: Element; charges: number;
    }
  | {
      kind: 'vortex'; x: number; y: number; vx: number; vy: number;
      damage: number; element: Element;
      radius: number; duration: number; hitRadius: number; dpsRatio: number;
      /** 进化（火焰漩涡）：标记这个场是否由进化后的施法生成（供暴击加成判定） */
      evolved?: boolean;
    }
  | {
      kind: 'drain'; x: number; y: number; radius: number;
      damage: number; element: Element; ratio: number; duration: number;
      /** 进化（草根汲取）：站在领域内时对敌方投射物有 65% 闪避 */
      evolved?: boolean;
      /**
       * 进化（草根汲取）：站在领域内时每秒回复的生命。
       * 数值 = `4 × 堆叠等级`，在 `planSpell` 里算好随效果下发 ——
       * 领域一旦落地就不该再回查 `spellStacks`（中途升级会让同一个场两套数值）。
       */
      regenPerSecond?: number;
    }
  | {
      kind: 'strike'; x: number; y: number; tx: number; ty: number;
      damage: number; element: Element; splash: number; stunDuration: number;
    }
  | {
      kind: 'root'; x: number; y: number; radius: number;
      damage: number; element: Element; rootDuration: number;
    }
  | {
      kind: 'mark'; x: number; y: number; radius: number;
      damage: number; element: Element;
      /** 进化（巨门化暗）：本发击杀 → 按击杀数叠加魔免时间 */
      evolved?: boolean;
    }
  | { kind: 'buffFx'; x: number; y: number; element: Element; heal: number }
  | { kind: 'shieldFx'; x: number; y: number; element: Element; ratio: number }
  /**
   * 自损爆发：全屏范围伤害，并按「本次击杀数」回血。
   * 与 `aoe` 分开是因为它的表现是屏幕级（闪红 + 震屏），
   * 而不是从落点扩散的元素环 —— 半径写 9999 去套 aoe 会让扩散动画失真。
   */
  | {
      kind: 'sacrifice'; x: number; y: number; radius: number;
      damage: number; element: Element;
      /** 每击杀 1 名敌人回复的最大生命比例 */
      healOnKillRatio: number;
      /**
       * 施法实际扣除的生命会**叠加进伤害**。
       * 焚血符的语义是「烧掉多少血，就打出去多少」——
       * 1.5 倍基础伤害只是底子，真正随血量滚动的是这一部分。
       * 由施法者在扣血之后填进 `damage`（见 `Player.castSpell`）。
       */
      damagePlusPaidHp: true;
      /**
       * 自损附加段与基础伤害共用法宝的 damageMul（含全局与本法术五行的加成）。
       * 在 planSpell 里下发，避免 Player / ArenaPlayer 各自再查装备、重复乘算。
       */
      paidHpDamageMul: number;
      /**
       * 进化（焚血符）：把本发**实际造成**的伤害按目标档位折成火焰护盾。
       * 系数见 `EVOLVED.sacrificeShieldRatio`（小怪 5% / 精英 15% / 神使与神之手 50%）。
       */
      evolved?: boolean;
    }
  /**
   * 冰面（残影寒潭的移动形态）：贴地场域，存活期零伤害、只减速；
   * 到期融化时在原位结算一次霜爆伤害（由场景消费）。
   * 单独一种 kind 而不是复用 `aoe`，因为它是**持续 3 秒的地面**，
   * 而不是一次扩散结算 —— 套 aoe 会让「离开冰面就不再减速」这个关键手感丢失。
   */
  | {
      kind: 'frostPatch'; x: number; y: number;
      element: Element; radius: number; duration: number; slowMul: number;
      /**
       * 冰面融化时的霜爆伤害（× 玩家基础伤害）。
       * 随效果下发、再随冰面对象保存 —— 冰面活 3 秒，期间玩家可能升级，
       * 融化时回查当前法术会让伤害漂移。
       */
      damage: number;
      /** 进化标记：融化霜爆同样带「缺失血量 ×0.8」的附加伤害 */
      evolved?: boolean;
    }
  /**
   * 召唤（剑灵随行）：在施法者身边维持 `count` 只剑灵。
   * 数量来自叠加层数，**伤害不随层数成长** —— 这是它区别于其它法术的成长方向。
   */
  | {
      kind: 'summon'; x: number; y: number;
      count: number; element: Element; duration: number;
      /**
       * 本次施法掷出的暴击倍率（无暴击为 1）。
       *
       * 伤害基数不随效果下发 —— 剑灵开火时由宿主实时取
       * （`SwordSpiritGroup.baseDamageOf`），只有暴击是「一次施法整批共享」，
       * 所以单独传这一格。
       */
      critMul: number;
      /** 数量上限（进化与未进化同一口径，`SWORD_SPIRIT.maxCount`） */
      maxCount: number;
      /** 进化（剑灵随行）：生命低于 10% 时献祭一只剑灵回血，15 秒后补回 */
      evolved?: boolean;
    }
  /**
   * 沧溟引潮（原名「聚引场」，C3）：把敌人拉向场心，同时按 `dps` 每秒结算水行伤害。
   * 牵引是它的机制格子；dps 只是「站在场里要付的代价」，不喧宾夺主。
   */
  | {
      kind: 'pullField'; x: number; y: number;
      element: Element; radius: number; duration: number;
      pull: number; tangentMul: number;
      /** 每秒伤害（= SpellDef.damageMul × 玩家伤害 × 法宝加成） */
      dps: number;
      /**
       * 净化间隔（秒）：基础机制，站在自己的场里每隔这么久驱散**一层** debuff。
       * 由 `pullDispelIntervalFor` 统一算（3.3 − 0.4 × (层数−1)），场景不自己算。
       */
      dispelInterval: number;
      /**
       * 进化（沧溟引潮）：落地瞬间按半径内的敌人数量结算一次爆发
       * （`EVOLVED.pullBurstBase + 数量 × pullBurstPerEnemy`）。
       * 净化不再依赖这个标记 —— 未进化的场同样净化。
       */
      evolved?: boolean;
    };

/**
 * 交给场景落地的效果。场景只读这些字段，不再回查 SpellDef。
 *
 * `spellId` / `spellName` 由 `planSpell` 在返回前统一附加（20 个分支一处不改），
 * 剑灵这类手动 emit 的通道在 emit 时自行补上。两者都是**可选**：
 * 缺省只会让伤害落到该类的「未分类」，不会崩，也不会破坏
 * 「每类 = 该类明细之和」这条不变量。
 */
export type WorldSpellEffect = SpellEffectBody & {
  /** 产生这一发效果的法术 id；与 `SpellDef.id` 一致，进化不改 id */
  spellId?: string;
  /** 法术显示名，直接用作明细项文案 */
  spellName?: string;
};

export interface SpellPlan {
  spell: SpellDef;
  damage: number;
  interval: number;
  self: SelfSpellEffect[];
  world: WorldSpellEffect[];
}

/**
 * 事件型法术的内置冷却：避免「命中 → 触发法术 → 造成伤害 → 再次命中」无限连锁。
 * 参考 PoE 的 CWDT 内置冷却设计；同时不短于 0.2 秒，防止一次范围伤害刷出多次施法。
 */
export function getTriggerCooldown(spell: SpellDef): number {
  return Math.max(0.2, Math.min(1.5, (spell.interval ?? 3) * 0.5));
}

/**
 * 偏转的冷却。与 `getTriggerCooldown` 同源思路，但这里直接把 `interval` 当作用户可读的
 * 「每 N 秒可偏转一次」，不再做 0.5 倍压缩 —— 面板文案与实际节奏必须一致。
 */
export function getDeflectCooldown(spell: SpellDef): number {
  return Math.max(0.3, spell.interval ?? 3);
}

/**
 * 取一个「可用的」偏转法术（化镜为刃）。
 *
 * 冷却与事件触发类法术共用 `triggerCooldowns`，但仍由施法者自己递减，
 * 保证「游戏逻辑时间只走 update(dt)」这条约定不被打破。
 */
export function findDeflectSpell(
  stats: PlayerStats,
  cooldowns: Record<string, number>,
): SpellDef | null {
  for (const spell of stats.spells) {
    if (spell.type !== 'deflect') continue;
    if ((cooldowns[spell.id] ?? 0) > 0) continue;
    return spell;
  }
  return null;
}

/**
 * 回旋炎波的反弹次数 = 基础次数 + (叠加层数 − 1)。
 *
 * 单独抽出来是为了让**属性面板与施法取同一个数**：面板（`UIScene` 的
 * 「当前：反弹 N 次」）与 `planSpell` 都调它。面板写 3 次而实际弹 8 次，
 * 正是这套代码里最该避免的那种漂移。
 */
export function bounceCountFor(spell: SpellDef, stats: PlayerStats): number {
  const stacks = Math.max(1, Math.floor(stats.spellStacks[spell.id] ?? 1));
  return BOUNCE_SWORD.bounces + (stacks - 1);
}

/**
 * 千机飞刃的飞刃枚数 = 基础枚数 + ⌊(叠加层数 − 1) / 2⌋。
 *
 * 与 `bounceCountFor` 同一条规矩：面板（「当前：飞刃 N 枚」）与 `planSpell` 共用。
 * 基础枚数取 `spell.value`（`valueScale: 'fixed'`，叠加不会改它）。
 *
 * **每 2 层才 +1 枚**（v0.10.0）：基础 3 枚 → Lv.3 四枚 → Lv.5 五枚 → Lv.7 六枚。
 * 原来每层 +1、满层 10 枚，配上 1.5 倍伤害就是单卡压过整条金行主线。
 */
export function volleyCountFor(spell: SpellDef, stats: PlayerStats): number {
  const base = Math.max(1, Math.round(spell.value ?? 3));
  const stacks = Math.max(1, Math.floor(stats.spellStacks[spell.id] ?? 1));
  return base + Math.floor((stacks - 1) / 2);
}

/**
 * 沧溟引潮的净化间隔（秒）= 3.3 − 0.4 × (叠加层数 − 1)，下限 0.5。
 *
 * 净化是**基础机制**（不需要进化），所以这里只看层数、不看 `spell.evolved`：
 * 1 层 3.3 秒、5 层 1.7 秒、8 层满 0.5 秒。场景读这个值、卡面文案也写这个值，
 * 两处不同步就会出现「面板说 1.7 秒、实际 3.3 秒」。
 */
export function pullDispelIntervalFor(spell: SpellDef, stats: PlayerStats): number {
  const stacks = Math.max(1, Math.floor(stats.spellStacks[spell.id] ?? 1));
  return Math.max(
    PULL_FIELD.dispelMinInterval,
    PULL_FIELD.dispelBaseInterval - PULL_FIELD.dispelPerStack * (stacks - 1),
  );
}

/**
 * 把 `shots` 发飞刃分给 `targetCount` 个目标（目标已按距离升序）。
 *
 * 规则：**先一名一发，剩下的全部压给最近那名**，同一目标上的多发按
 * `VOLLEY.fanSpread` 做**对称**小扇形。
 *
 * 为什么需要这条规则：原实现是 `slice(0, count)`，场上只有一个 boss 时
 * 只射一枚 —— 叠到 8 层也还是那一枚，飞刃的全部层数在单体战里等于消失。
 * 扇形是为了「读得出多枚」而不是「散到打不中」：1.3° 在 200 px 处只错开 4 px。
 */
export function planVolleyShots(
  targetCount: number, shots: number, fanSpread = VOLLEY.fanSpread,
): { targetIndex: number; angleOffset: number }[] {
  if (targetCount <= 0 || shots <= 0) return [];
  const used = Math.min(targetCount, shots);
  const counts = new Array<number>(used).fill(1);
  for (let i = used; i < shots; i++) counts[0]++;
  const out: { targetIndex: number; angleOffset: number }[] = [];
  for (let t = 0; t < used; t++) {
    const c = counts[t];
    for (let j = 0; j < c; j++) {
      out.push({ targetIndex: t, angleOffset: (j - (c - 1) / 2) * fanSpread });
    }
  }
  return out;
}

/** 按法术类型产出施法计划；伤害 / 治疗 / 间隔全部走 UpgradeSystem 的单一公式 */
/**
 * 罡气反震的「已损失生命」那一段伤害。
 *
 * 单独抽出来是为了让口径只写一遍：它必须与基础伤害一样吃法宝 / 五行伤害加成，
 * 否则同一发反震的两个数字会在换了法宝之后开始分叉。
 *
 * @param damageMul 法宝伤害倍率（`getSpellDamage` 里乘的是同一个数）
 * @param lostHp    施法者已损失的生命；缺省视为 0
 */
function lostHpDamage(damageMul: number, lostHp: number | undefined): number {
  const lost = Math.max(0, lostHp ?? 0);
  return lost * COUNTER_PALM.lostHpRatio * damageMul;
}

export function planSpell(
  spell: SpellDef,
  stats: PlayerStats,
  ctx: SpellCastContext,
  tuning: SpellTuning = MAIN_SPELL_TUNING,
): SpellPlan {
  // 范围公式与自动施法的「待敌」判断共用 `getSpellRange`；法宝伤害倍率仍要单独取，
  // 供护盾 / 焚血符这类「按面板比例」结算的效果使用。
  const range = getSpellRange(spell, stats);
  const bonus = getTreasureSpellBonus(stats.equippedTreasures, spell.element);
  // 暴击：每次施法掷一次，该次施法的所有弹体共用结果（见 systems/CritSystem.ts）
  const critMul = rollCritMultiplier(stats.critChance + (ctx.critBonus ?? 0));
  const crit = critMul > 1;
  const damage = (getSpellDamage(spell, stats) ?? 0) * critMul;
  const element = spell.element;
  const target = ctx.nearest ?? { x: ctx.x + 1, y: ctx.y };
  const angle = Math.atan2(target.y - ctx.y, target.x - ctx.x);

  const self: SelfSpellEffect[] = [];
  const world: WorldSpellEffect[] = [];

  switch (spell.type) {
    case 'projectile': {
      world.push({
        kind: 'projectile',
        x: ctx.x, y: ctx.y,
        vx: Math.cos(angle) * tuning.projectileSpeed,
        vy: Math.sin(angle) * tuning.projectileSpeed,
        damage, element,
        poisonRatio: spell.poisonRatio,
        // 中毒时长 = 基础 + 每层增量（庚金剑气：2 秒起，每级 +1 秒）
        poisonDuration: (spell.duration ?? 3) + (Math.max(1, Math.floor(stats.spellStacks[spell.id] ?? 1)) - 1) * (spell.durationPerStack ?? 0),
      });
      break;
    }
    case 'aoe': {
      // 水行：减速 + 劣甲（玄冰寒流专属减防）；火行：击退。附加状态由元素决定，不再由 id 决定
      world.push({
        kind: 'aoe',
        x: ctx.x, y: ctx.y, radius: range,
        damage, element,
        slow: element === 'water'
          ? { mul: spell.value ?? 0.4, duration: spell.duration ?? 3 }
          : undefined,
        knockback: element === 'fire' ? (spell.value ?? 200) : undefined,
        pojia: element === 'water',
      });
      break;
    }
    case 'buff': {
      const heal = getSpellHeal(spell, stats);
      self.push({ kind: 'buff', heal, speedMul: 1.3, duration: spell.duration ?? 4 });
      world.push({ kind: 'buffFx', x: ctx.x, y: ctx.y, element, heal });
      break;
    }
    case 'wall': {
      world.push({
        kind: 'wall',
        x: ctx.x, y: ctx.y, radius: range,
        duration: spell.duration ?? 4,
        damage, element,
        charges: stats.spellStacks['earth'] ?? 1,
      });
      break;
    }
    case 'strike': {
      world.push({
        kind: 'strike',
        x: ctx.x, y: ctx.y, tx: target.x, ty: target.y,
        damage, element,
        splash: range,
        stunDuration: spell.value ?? 0.5,
      });
      break;
    }
    case 'root': {
      world.push({
        kind: 'root',
        x: ctx.x, y: ctx.y, radius: range,
        damage, element,
        rootDuration: spell.value ?? 1.2,
      });
      break;
    }
    case 'melee': {
      world.push({
        kind: 'cone',
        x: ctx.x, y: ctx.y, angle,
        halfAngle: tuning.coneHalfAngle,
        radius: range, damage, element,
        // 进化后才开启「溢出溅射」；未进化时字段缺省，场景零分支
        evolved: spell.evolved === true,
      });
      break;
    }
    case 'drain': {
      // 进化（草根汲取）：站场回血按「法术堆叠等级」缩放，与闪避同一条进化分支
      const drainLevel = stats.spellStacks[spell.id] ?? 1;
      world.push({
        kind: 'drain',
        x: ctx.x, y: ctx.y, radius: range,
        damage, element,
        ratio: spell.value ?? 0.25,
        duration: spell.duration ?? 4,
        evolved: spell.evolved === true,
        regenPerSecond: spell.evolved ? drainLevel * EVOLVED.drainRegenPerStack : 0,
      });
      break;
    }
    case 'freeze': {
      world.push({
        kind: 'freeze',
        x: ctx.x, y: ctx.y,
        speed: tuning.iceSpeed,
        damage, element,
        freezeDuration: spell.value ?? 2.5,
        hitRadius: ICE_NEEDLE_HIT_RADIUS,
        // 进化：四向 → 八向（45° 间隔），并追加对已定身目标的伤害
        directions: spell.evolved ? EVOLVED.iceNeedleDirections : 4,
        bonusVsRooted: spell.evolved === true,
      });
      break;
    }
    case 'vortex': {
      world.push({
        kind: 'vortex',
        x: ctx.x, y: ctx.y,
        vx: Math.cos(angle) * tuning.vortexSpeed,
        vy: Math.sin(angle) * tuning.vortexSpeed,
        damage, element,
        radius: range,
        duration: spell.duration ?? 4,
        hitRadius: 30,
        dpsRatio: tuning.vortexDpsRatio,
        evolved: spell.evolved === true,
      });
      break;
    }
    case 'volley': {
      world.push({
        kind: 'volley',
        x: ctx.x, y: ctx.y,
        damage, element,
        count: volleyCountFor(spell, stats),
        speed: tuning.volleySpeed,
        hitRadius: VOLLEY.hitRadius,
        // 进化：飞刃无视防御与五行减伤（末法魔化仍生效）
        evolved: spell.evolved === true,
      });
      break;
    }
    case 'shield': {
      const ratio = (spell.value ?? 0.2) * (tuning.shieldScalesWithBonus ? bonus.damageMul : 1);
      // 进化（坚震甲胄）：护盾存在期间额外防御 = 法术等级 × EVOLVED.shieldDefensePerLevel。
      // 等级取 `spellStacks[spell.id]`（进化时至少 5，最高 8），在这里算好随效果下发。
      const level = stats.spellStacks[spell.id] ?? 1;
      self.push({
        kind: 'shield', ratio, duration: spell.duration ?? 5,
        defenseBonus: spell.evolved ? level * EVOLVED.shieldDefensePerLevel : 0,
        elementReduction: spell.evolved ? EVOLVED.shieldElementReduction : 0,
      });
      world.push({ kind: 'shieldFx', x: ctx.x, y: ctx.y, element, ratio });
      break;
    }
    case 'mark': {
      world.push({
        kind: 'mark',
        x: target.x, y: target.y, radius: range,
        damage, element,
        // 进化：击杀 → 魔免（每杀 +0.2s，上限 10s）
        evolved: spell.evolved === true,
      });
      break;
    }
    case 'counter': {
      // 起点是**老雷自己**、方向指向攻击者：这是「受力后还手」，
      // 不是「在攻击者身上炸一圈」。攻击者缺失（脚本伤害 / 环境伤害）时
      // 退化为最近敌人 —— 至少手掌仍有朝向，不会朝脚下拍。
      const at = ctx.origin ?? { x: target.x, y: target.y };
      world.push({
        kind: 'counterPalm',
        x: ctx.x, y: ctx.y,
        angle: Math.atan2(at.y - ctx.y, at.x - ctx.x),
        length: COUNTER_PALM.length,
        width: COUNTER_PALM.width,
        // 主伤害 = 基础伤害（3.0 倍，含暴击）+ 自身已损失生命 × lostHpRatio × 法宝伤害加成。
        // 两段同口径吃加成，所以「血条越空、反击越痛」；见 SpellConstants.COUNTER_PALM。
        damage: damage + lostHpDamage(bonus.damageMul, ctx.lostHp),
        element,
        // v0.10.0：**去掉定身**。反震的输出改由「已损失生命」承担，
        // 再带控制会让它同时是伤害与控制，压过同价位其它金行法术。
        // 进化：命中追加「目标当前生命 × 10%」的金行伤害
        counterEvolved: spell.evolved === true,
      });
      break;
    }
    case 'deflect': {
      // 常驻规则，没有「施法」这一动作：不产出任何 self / world 指令。
      // 场景在敌方弹体命中玩家时调用 findDeflectSpell() 查询并消费冷却。
      break;
    }
    case 'thunderMark': {
      // 常驻规则：任意命中叠「引雷」层，由 MarkSystem 计时、场景在命中点施加。
      // 本方法不产出任何指令 —— 它没有「放出去」的东西。
      break;
    }
    case 'sacrifice': {
      self.push({ kind: 'hpCost', ratio: spell.hpCostRatio ?? SACRIFICE_HP_COST_RATIO });
      world.push({
        kind: 'sacrifice',
        x: ctx.x, y: ctx.y, radius: range,
        damage, element,
        healOnKillRatio: spell.healOnKillRatio ?? 0.0075,
        damagePlusPaidHp: true,
        paidHpDamageMul: bonus.damageMul,
        // 进化：本发实际伤害按目标档位折成火焰护盾
        evolved: spell.evolved === true,
      });
      break;
    }
    case 'frostTrail': {
      // 同一件法术的两种形态，由**走位**而不是计时器决定：
      //   移动 → 脚下留一块持续 3 s 的冰面（零伤害，只减速）
      //   静止 → 一次环形霜爆（吃面板伤害 + 更强减速）
      // 这就是它「移动即施法」的机制格：节奏来自玩家的走位，不是 interval。
      if (ctx.moving === false) {
        world.push({
          kind: 'aoe',
          x: ctx.x, y: ctx.y, radius: range,
          damage, element,
          slow: { mul: FROST_TRAIL.burstSlowMul, duration: FROST_TRAIL.burstSlowDuration },
          // 基础效果：被霜爆击中的敌人施加 3 秒重伤（回血被压制，同缚苍龙）
          grievous: FROST_TRAIL.burstGrievousDuration,
          // 进化：静止霜爆造成伤害时附加一次「缺失血量 ×0.8」的水行伤害
          frostBurstBonus: spell.evolved === true,
        });
      } else {
        world.push({
          kind: 'frostPatch',
          x: ctx.x, y: ctx.y, element,
          radius: FROST_TRAIL.patchRadius,
          duration: FROST_TRAIL.patchDuration,
          slowMul: FROST_TRAIL.patchSlowMul,
          // 融化伤害随对象走；范围仍用冰面半径，不用静止霜爆的 `range`
          damage,
          evolved: spell.evolved === true,
        });
      }
      break;
    }
    case 'bounce': {
      // 速度取「千机飞刃」那一档：2000 的庚金剑气弹速下，一发弹体在屏幕上
      // 停留不到 0.3 秒，反弹三次等于看不见轨迹。
      world.push({
        kind: 'projectile',
        x: ctx.x, y: ctx.y,
        vx: Math.cos(angle) * tuning.volleySpeed,
        vy: Math.sin(angle) * tuning.volleySpeed,
        damage, element,
        bounces: bounceCountFor(spell, stats),
        rehitCooldown: BOUNCE_SWORD.rehitCooldown,
        // 进化：玩家触碰也能反弹，且每次反弹伤害 ×1.1
        bounceEvolved: spell.evolved === true,
      });
      break;
    }
    case 'summon': {
      // 数量随**法术等级**走：1 级 2 柄，之后每 2 级 +1（3 级 3 / 5 级 4 / 7 级 5）。
      // 进化不再换数量，只保留「献祭一只换回血」那一条 —— 上限两边同一个值。
      const level = stats.spellStacks[spell.id] ?? 1;
      const maxCount = SWORD_SPIRIT.maxCount;
      const count = Math.max(1, Math.min(
        maxCount,
        SWORD_SPIRIT.baseCount + Math.floor((level - 1) / SWORD_SPIRIT.countLevelStep),
      ));
      world.push({
        kind: 'summon',
        x: ctx.x, y: ctx.y,
        count, element,
        duration: SWORD_SPIRIT.duration,
        critMul,
        maxCount,
        evolved: spell.evolved === true,
      });
      break;
    }
    case 'pullField': {
      // 落点取最近敌人：那是怪群最密的方向。
      // 没有目标时落在身前 —— 不要用 `target` 的 +1 兜底（会落在脚下，等于没放）。
      const at = ctx.nearest
        ? { x: ctx.nearest.x, y: ctx.nearest.y }
        : {
            x: ctx.x + Math.cos(angle) * PULL_FIELD.fallbackDistance,
            y: ctx.y + Math.sin(angle) * PULL_FIELD.fallbackDistance,
          };
      world.push({
        kind: 'pullField',
        x: at.x, y: at.y, element,
        radius: PULL_FIELD.radius,
        duration: PULL_FIELD.duration,
        pull: PULL_FIELD.pull,
        tangentMul: PULL_FIELD.tangentMul,
        dps: damage,
        // 净化是基础机制：间隔只随叠加层数变，与是否进化无关
        dispelInterval: pullDispelIntervalFor(spell, stats),
        // 进化：落地瞬间按范围内敌人数量爆发一次
        evolved: spell.evolved === true,
      });
      break;
    }
  }

  // 统一把法术身份附到本批每个效果上：20 个分支一处不改，
  // 且是原地改字段（不 map、不建新对象）。场景侧据此把伤害记到
  // 具体法术的明细项，而不是笼统的「五行法术」。
  for (const w of world) {
    w.spellId = spell.id;
    w.spellName = spell.name;
  }

  // 暴击标记随效果下发：投射物要拿它决定飘字样式（伤害已经乘过，这里只带标记）
  for (const w of world) (w as { crit?: boolean }).crit = crit;

  return {
    spell,
    damage,
    interval: getSpellInterval(spell, stats),
    self,
    world,
  };
}
