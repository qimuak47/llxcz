/**
 * 神使受击行为的调参常量。
 *
 * 放在这里而不是 `entities/Envoy.ts`，是因为 Envoy 继承 Phaser 精灵、无法在
 * 纯 Node 下被 import —— 而验证脚本要能直接读到这些数字（同一份数，不是抄一份）。
 * 与 `SpellConstants` 同一条规矩：可被验证的数值不放在引了 Phaser 的文件里。
 */

/**
 * 神使的数值表。
 *
 * 与下面的受击行为常量同处一个 Phaser-free 模块：这些是本作里最常被调的
 * 数字（伤害 / 血量 / 攻击间隔 / 防御），验证脚本必须能直接读到，
 * 而不是到继承 Phaser 精灵的 `entities/Envoy` 里正则源码。
 * `entities/Envoy` 与 `scenes/CodexScene` 都从那里 re-export 取用。
 */
import { Element } from './ElementSystem';
import { PLAYER_BODY_RADIUS } from './SpellConstants';
import { levelScaledRatio } from './LevelScaling';

/** 神使攻击模式 */
export type EnvoyAttackType = 'sword' | 'talisman' | 'shotgun' | 'flame' | 'pillar';

export interface EnvoyConfig {
  element: Element;
  name: string;
  hp: number;
  damage: number;
  speed: number;
  radius: number;
  attackType: EnvoyAttackType;
  attackInterval: number;
}

/**
 * 五行神使配置
 *
 * 2026-11-30：金 / 木 / 水三个早期神使基础攻击 −10（35→25、40→30、75→65）。
 * 它们的出场顺序在前，玩家此时 build 还没成型，降的是「前期一击的容错成本」；
 * 火 / 土不动，它们本就设计成后期重压。
 */
export const ENVOY_CONFIGS: Record<Exclude<Element, 'none'>, EnvoyConfig> = {
  metal: {
    // 攻击 25 → 30（2026-12-11）
    element: 'metal', name: '庚金杀神', hp: 600, damage: 30, speed: 70, radius: 30,
    attackType: 'sword', attackInterval: 2.0,
  },
  wood: {
    // 攻击 22 → 27、间隔 0.45 → 0.4（2026-12-11）：连环符箓压得更紧，单发也更疼
    element: 'wood', name: '青木瘟神', hp: 600, damage: 27, speed: 60, radius: 30,
    // 伤害演进：50 → 40（配合间隔 0.256→0.33，单发威胁降下来、压力改为「连绵不断」）
    // → 30（2026-11-30，三个早期神使统一 −10）
    // → 22（2026-12-01，再 −8）
    // 间隔 0.33 → 0.45（2026-11-30 二次调整）：0.33 秒一串符箓配上 3% 回春，
    // 木行神使变成「打不动又打不退」的消耗战；放宽到 0.45 让它落下可读的输出窗口。
    // 生命 900 → 600（2026-12-01，−300）：回春按最大生命百分比走，
    // 900 血 = 27/秒、600 血 = 18/秒 —— 减血顺带把续航一起削了，不再打不动。
    attackType: 'talisman', attackInterval: 0.4,
  },
  water: {
    // 生命 1300 → 1000、防御 25 → 17（2026-12-01）：霰弹压低单发之后它仍然是「最磨人」的一位，
    // 血量与减伤一起收，才让它落在和火 / 土同一条击杀时长线上。
    element: 'water', name: '玄冰霜神', hp: 1000, damage: 50, speed: 65, radius: 30,
    // 伤害 65 → 50、间隔 1.44 → 1.6（2026-12-01）：水行是霰弹多弹丸，单发数字看着不高，
    // 实际一轮贴脸能糊掉半管血；压低单发 + 放宽节奏，给玩家一次拉开的窗口。
    // 间隔 1.6 → 1.2（v1.2.42）。
    attackType: 'shotgun', attackInterval: 1.2,
  },
  fire: {
    // 生命 1600 → 1300（2026-12-02）：火焰弹是持续贴身压制，1600 血让它成为
    // 五个神使里最耗时的一个（土是「血厚但慢」，火是「又疼又耐打」）。
    // 伤害 60 → 55（2026-12-15），与下面的防御 15 → 10 一起：火行是唯一同时具备
    // 「贴身扇形压制 + 按当前生命附加伤害」的一位，攻防都收一点才不至于一进天劫就被压死。
    element: 'fire', name: '烈焰焚神', hp: 1300, damage: 55, speed: 75, radius: 30,
    // 间隔 1.4 → 1.7（2026-12-06）：附加伤害改成「基础 + 等级成长」后，
    // 单发更重，节奏必须放宽，否则 7 发扇形在同一轮里就把人按死。
    attackType: 'flame', attackInterval: 1.7,
  },
  earth: {
    // 基础攻击 100 → 125（2026-12-06）：冲撞提速后它贴脸更频繁，单发石柱要跟上。
    element: 'earth', name: '厚土镇神', hp: 2500, damage: 125, speed: 50, radius: 32,
    attackType: 'pillar', attackInterval: 2.4,
  },
};

/** 同属性攻击被吸收时，按伤害的该比例回血（2026-12-06：0.4 → 0.1） */
export const ENVOY_ABSORB_HEAL_RATIO = 0.1;

/**
 * 火行攻击附加「当前生命」的额外伤害系数，与**撕裂**共用同一条等级曲线
 * （见 `LevelScaling.levelScaledRatio`）：`0.025 + max(1, 等级−10) × 0.0035`。
 *
 * 前 10 级 2.85%，20 级 6%，40 级 13%，60 级 20% —— 惩罚跟着玩家进度走，
 * 而不是跟着「神使血量 × 固定比例」滚雪球。
 */
export { LEVEL_RATIO_BASE as ENVOY_FIRE_BONUS_BASE, LEVEL_RATIO_PER_LEVEL as ENVOY_FIRE_BONUS_PER_LEVEL } from './LevelScaling';

/** 火行攻击附加「当前生命」的比例（按玩家等级取） */
export function envoyFireBonusRatio(playerLevel: number): number {
  return levelScaledRatio(playerLevel);
}

/** 五行神使初始防御（金10 / 木15 / 水17 / 火15 / 土30） */
export const ENVOY_DEFENSE: Record<Exclude<Element, 'none'>, number> = {
  metal: 10,
  wood: 15,
  // 水 17 → 27、土 30 → 40（2026-12-11）：这两位原本靠「磨」吃饭，防御抬起来更耐打
  water: 27,
  // 火 15 → 10（2026-12-15），与它的基础攻击 60 → 55 配套下调
  fire: 10,
  earth: 40,
};

/**
 * 火行神使**普通攻击**弹体的飞行速度（px/s）。
 *
 * 反击弹体的「2 倍速」是在这个值上乘出来的 —— 两处必须取同一个源，
 * 否则调普通攻击的手感时，反击会悄悄变成另一个倍率。
 */
export const ENVOY_FLAME_SPEED = 250;

/**
 * 土行神使石柱飞行速度（px/s）：原 300，2026-12-27 提升 30% 至 **390**。
 *
 * 射程口径：爆裂引信按 `ENVOY_PILLAR_RANGE / speed` 反算（300 / 390 ≈ 0.77s），
 * 因此石柱抵达原 300px 威胁边缘的时间由 1.0s 提前到 0.77s，
 * 而最大飞行射程维持 300px 不变（只提速，不偷偷扩大攻击半径）。
 */
export const ENVOY_PILLAR_SPEED = 390;
/** 石柱自发射到原地爆裂的设计射程（px），与原 300px/s × 1.0s 一致 */
export const ENVOY_PILLAR_RANGE = 300;

/**
 * 火行神使：自动反击。
 *
 * 每损失 5% 最大生命就打出**一发**大火焰弹（不是普通攻击的 7 发扇形）：
 * 伤害 = 基础攻击 + 当前生命 × `hpBonusRatio`，命中附 `burnDuration` 秒燃烧，
 * 弹速是普通火焰弹的 `speedMul` 倍。它**不碰 `attackTimer`** ——
 * 反击与普通攻击是两条独立的时间线，既不会被普通攻击推迟，也不会推迟普通攻击。
 *
 * `maxTriggersPerHit` 是必要的护栏：单次受击若打出 10 次阈值（例如一发暴击），
 * 就是 10 发大弹在同一帧铺满屏幕，既看不清也打不动。
 */
export const ENVOY_FIRE_COUNTER = {
  /** 每损失这个比例的最大生命触发一次 */
  hpRatioPerTrigger: 0.05,
  /** 单次受击最多反击次数，超出部分作废 */
  maxTriggersPerHit: 3,
  /** 附加伤害：火行神使**当前生命** × 该系数（在基础攻击伤害之上叠加） */
  hpBonusRatio: 0.08,
  /** 命中后施加的燃烧时长（秒）；比普通火焰弹短 1 秒，反击的价值在「打得疼」而不是「烧得久」 */
  burnDuration: 1,
  /** 弹速相对普通火焰弹体的倍率 */
  speedMul: 2,
  /**
   * 视觉与判定圈的放大倍率。
   * 单发弹体没有扇形帮它「占画面」，不放大就会被小怪和粒子埋掉，
   * 玩家读不出「这一发不一样」。
   */
  sizeMul: 1.8,
  /** 燃烧 dps 相对弹体伤害的系数（与普通火焰弹同一口径） */
  burnDpsRatio: 0.3,
} as const;

/**
 * 水行神使：受击召唤水行蛟龙。
 * 冷却独立于攻击间隔 —— 它是「被打之后叫帮手」，与开火节奏无关。
 */
export const ENVOY_WATER_SUMMON = {
  /** 召唤冷却（秒），期间受击不重复召唤 */
  cooldown: 1.0,
  /**
   * 场上同时存在的蛟龙上限。
   * 冷却只是节流：持续挨打（DoT / 高频命中）时没有上限，一条神使能刷出几十条龙，
   * 既打不动也会把同屏实体数推爆。到上限就只刷新冷却、不再召唤。
   */
  maxAlive: 6,
} as const;

/**
 * 土行神使：泰山压顶。
 *
 * 每隔 `interval` 秒发起一次**直线冲撞**：起手 `windup` 秒锁定方向，
 * 之后 `duration` 秒内以 `speed` 走直线，**不再修正朝向**。
 * 「发起后不带瞄准」是这条技能的机制格 —— 它逼玩家在起手那半秒里决定往哪躲，
 * 而不是像石柱那样一路追着你走。
 *
 * 冷却按「发起 → 发起」计（起手瞬间就把 `interval` 重新压上）：
 * 一整轮 = 起手 0.5 + 冲撞 1 + 常态 2 秒。写成「冲撞结束后再等 3.5 秒」
 * 会让实际间隔变成 5 秒，与卡面数字对不上。
 */
export const ENVOY_EARTH_CRUSH = {
  /** 两次「发起」之间的间隔（秒） */
  interval: 3.5,
  /** 起手：原地蓄力 + 锁定方向（期间不移动、不发射石柱） */
  windup: 0.5,
  /** 冲撞持续（秒）：1250 × 0.65 = 812 px，比原来略短、但前摇后的第一下更快 */
  duration: 0.65,
  /** 冲撞速度（px/s）；不吃减速 —— 这是体重压在一条直线上，不是走位 */
  speed: 1250,
  /**
   * 撞到玩家的伤害 = 自身**最大生命** × 该比例（不吃攻击力成长）。
   * 12% = 216 点（1800 基础血量）：一次冲撞要读作「必须躲」，
   * 而不是接触伤害的另一种颜色。
   *
   * 冲撞同时**直接碾碎**路径上的厚土壁垒（土墙本来是它唯一的克制手段），
   * 见 `GameScene.crushEarthWalls()`。
   */
  damageHpRatio: 0.1,
  /** 撞到玩家的眩晕时长（秒） */
  stunDuration: 1,
  /**
   * 起手提示线的长度（px）。
   * 只画一小段而不是全程 600 px：它表达的是「朝这边冲」，不是「冲到这里停」——
   * 画满全程会在竖屏里糊住半个战场。
   */
  telegraphLength: 240,
  /** 冲撞途中留尘土的间隔（秒），纯表现 */
  trailInterval: 0.08,
} as const;

/**
 * 金行神使：并排双枪（副攻击）。
 *
 * 主飞剑是一发高伤慢节奏；这套副攻击在**两次主攻击的正中间**补一对平行小长枪，
 * 让金行从「躲一次」变成「躲完还得再站住一次」。
 *
 * 几何就是这条技能的机制格：两枪沿瞄准线的**法线**各偏 `METAL_SPEAR_HALF_GAP`，
 * 内缘间隙刚好比玩家的碰撞圈宽一点点 —— 站定不动时老雷正好卡在缝里，
 * 往两侧走位反而会撞上枪身。于是「这一下该不该动」成为一次真实判断，
 * 而不是又一道「看到弹幕就左右横跳」的题。
 */
export const ENVOY_METAL_SPEAR = {
  /** 在两次主攻击之间的哪个位置触发（0.5 = 正中间） */
  triggerAtRatio: 0.5,
  /**
   * 单发伤害 = 本次普通攻击伤害（含残血狂暴）× 该系数。
   * 0.75 → **0.60**（2026-12-15）：并排双枪在两次主攻击正中间补上，等于把金行
   * 的出手频率翻倍；再按主攻击 75% 算，一轮里「主 + 双枪」的总额就超过了其它四位，
   * 而它偏偏是最难躲的几何（站定不动才躲得过）。压到 60% 后一轮总额 ≈ 1.2 发主攻击。
   */
  damageMul: 0.60,
  /**
   * 弹速（px/s）。800 → 960 → **1152**（2026-11-21，再 +20%）：
   * 主飞剑 840，双枪原本更慢；实战里「并排 + 半程补枪」的压力被速度拖平，
   * 玩家横移一步就能整对躲掉。加快后它才真的逼出「站定不动」这个反直觉答案。
   * 第二次提速是实测「还是太慢」后的追加调整，几何与伤害系数均不变。
   * 第三次 1152 → **1302**（2026-12-12，+150 / 约 +13%）：用户实测仍能整对横移躲掉，
   * 射速再压一档，几何（内缘缝）与伤害系数不动。
   */
  speed: 1302,
  /** 判定半径：细枪身，判定跟着细（内缘间隙按它反算） */
  hitRadius: 6,
  /** 内缘余量（px）：两枪内缘间距 = 玩家直径 + 2×该值 */
  edgeSlack: 1,
} as const;

/**
 * 双枪轨迹相对瞄准线的横向偏移（px）。
 *
 * = 玩家碰撞半径 + 长枪判定半径 + 内缘余量 = 14 + 6 + 1 = **21**。
 * 两枪内缘间距因此是 `2×21 − 2×6 = 30`，玩家碰撞圈直径 28 ——
 * 站定不动差 1 px 不中，横移 2 px 就会被刮到。
 */
export const METAL_SPEAR_HALF_GAP =
  PLAYER_BODY_RADIUS + ENVOY_METAL_SPEAR.hitRadius + ENVOY_METAL_SPEAR.edgeSlack;

/**
 * 水行神使散弹的锈蚀概率：**每发独立判定**。
 * 5 发全中时至少挂 1 层约 83%，单发贴脸 30%（v1.2.42 由 40% 下调）——
 * 与玄水蟹「钳击必中」形成对比，两种水行敌人的压迫感由此分开。
 */
export const ENVOY_WATER_RUST_CHANCE = 0.3;

/**
 * 最终决战「死战」压力递增（死战 BUFF）。
 *
 * 每 `interval` 秒给**存活**的神使与神之手 +`perStack` 伤害，封顶 `maxStacks`。
 * 三个数一起定义的意义：
 *   · 有间隔 —— 它是一口「越拖越紧」的压力，不是每秒刷新的光环；
 *   · 有上限 —— 没上限的话拖到 5 分钟就是 ×7，一局从「打得慢」变成「不可能赢」；
 *   · 不加血、不加速度，玩家靠走位与爆发仍有解，读作「必须在这之前结束」。
 *
 * 作用范围是**攻击伤害倍率** `finalBattleDamageMul`（主攻击 / 副攻击 / 弹体 / 落石）。
 * 泰山压顶按自身最大生命比例结算，原本完全不吃攻击力成长 —— 它在 `crushDamage`
 * 里单独乘一份，否则土行神使在死战里等于没吃到这个 BUFF。
 *
 * 每层同时叠一层 `elementPerStack` 的**五行减伤**（见 `GameScene.deathStrifeElementReduction`）：
 * 它作用在「还没减掉的那部分伤害」上，逐层连乘（`0.9^层数`），
 * 减伤率只会无限逼近 100%、永远不会封满 —— 写成 `1 - 层数 × 0.1` 会在第 10 层
 * 直接给 BOSS 发无敌。与「五行护身（乘算叠加）」同一口径。
 */
export const DEATH_STRIFE = {
  /**
   * 叠一层的间隔（秒）。v1.2.1：7 → 9；2026-12-13：9 → 11；同日再 11 → 12
   * （满层由 110 秒拖到 120 秒）。决战神之手基础减伤同时从 80% 降到 60%，
   * 两条一起动才是「拖得住、打得动」。
   */
  interval: 12,
  /** 每层伤害增幅（0.1 = +10%） */
  perStack: 0.1,
  /** 每层五行减伤增幅（0.1 = 剩余伤害再打 9 折，逐层连乘） */
  elementPerStack: 0.1,
  /** 层数上限（10 层 = 伤害 +100%、五行减伤累计 1-0.9¹⁰ = 65.1% 的额外一层） */
  maxStacks: 10,
} as const;

/**
 * 独狼：场上恰好一名存活五行神使时，每 30 秒叠一层。
 * 不预设上限；脱离单独出战状态后计时与层数一起清零。
 */
export const LONE_WOLF = {
  interval: 30,
  damagePerStack: 0.4,
  attackSpeedPerStack: 0.3,
} as const;

/** 独狼伤害倍率：1 层 +40%，2 层 +80%。 */
export function loneWolfDamageMultiplier(stacks: number): number {
  return 1 + Math.max(0, Math.floor(stacks)) * LONE_WOLF.damagePerStack;
}

/** 独狼攻击频率倍率：1 层 ×1.3，2 层 ×1.6。 */
export function loneWolfAttackSpeedMultiplier(stacks: number): number {
  return 1 + Math.max(0, Math.floor(stacks)) * LONE_WOLF.attackSpeedPerStack;
}

/** 实际攻击间隔倍率；频率 +30% 是 ÷1.3，不是简单把间隔 ×0.7。 */
export function loneWolfIntervalMultiplier(stacks: number): number {
  return 1 / loneWolfAttackSpeedMultiplier(stacks);
}
