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

/** 五行神使配置 */
export const ENVOY_CONFIGS: Record<Exclude<Element, 'none'>, EnvoyConfig> = {
  metal: {
    element: 'metal', name: '庚金杀神', hp: 800, damage: 45, speed: 70, radius: 30,
    attackType: 'sword', attackInterval: 2.0,
  },
  wood: {
    element: 'wood', name: '青木瘟神', hp: 900, damage: 40, speed: 60, radius: 30,
    // 伤害 50→40、间隔 0.256→0.33：单发威胁降下来，压力改为「连绵不断」
    attackType: 'talisman', attackInterval: 0.33,
  },
  water: {
    element: 'water', name: '玄冰霜神', hp: 1300, damage: 75, speed: 65, radius: 30,
    attackType: 'shotgun', attackInterval: 1.44,
  },
  fire: {
    element: 'fire', name: '烈焰焚神', hp: 1100, damage: 60, speed: 75, radius: 30,
    attackType: 'flame', attackInterval: 1.4,
  },
  earth: {
    element: 'earth', name: '厚土镇神', hp: 1800, damage: 80, speed: 50, radius: 32,
    attackType: 'pillar', attackInterval: 2.4,
  },
};

/** 五行神使初始防御（金10 / 木15 / 水25 / 火15 / 土30） */
export const ENVOY_DEFENSE: Record<Exclude<Element, 'none'>, number> = {
  metal: 10,
  wood: 15,
  water: 25,
  fire: 15,
  earth: 30,
};

/**
 * 火行神使**普通攻击**弹体的飞行速度（px/s）。
 *
 * 反击弹体的「2 倍速」是在这个值上乘出来的 —— 两处必须取同一个源，
 * 否则调普通攻击的手感时，反击会悄悄变成另一个倍率。
 */
export const ENVOY_FLAME_SPEED = 250;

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
  cooldown: 2,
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
 * 一整轮 = 起手 0.5 + 冲撞 1.5 + 常态 1.5 秒。写成「冲撞结束后再等 3.5 秒」
 * 会让实际间隔变成 5.5 秒，与卡面数字对不上。
 */
export const ENVOY_EARTH_CRUSH = {
  /** 两次「发起」之间的间隔（秒） */
  interval: 3.5,
  /** 起手：原地蓄力 + 锁定方向（期间不移动、不发射石柱） */
  windup: 0.5,
  /** 冲撞持续（秒）：600 × 1.5 = 900 px，接近一屏 */
  duration: 1.5,
  /** 冲撞速度（px/s） */
  speed: 600,
  /** 撞到玩家的伤害 = 自身**最大生命** × 该比例（不吃攻击力成长） */
  damageHpRatio: 0.02,
  /** 撞到玩家的眩晕时长（秒） */
  stunDuration: 1,
  /**
   * 起手提示线的长度（px）。
   * 只画一小段而不是全程 900 px：它表达的是「朝这边冲」，不是「冲到这里停」——
   * 画满全程会在竖屏里糊住半个战场。
   */
  telegraphLength: 240,
  /** 冲撞途中留尘土的间隔（秒），纯表现 */
  trailInterval: 0.08,
} as const;

/**
 * 水行神使散弹的锈蚀概率：**每发独立判定**。
 * 5 发全中时至少挂 1 层约 97%，单发贴脸只剩 50% ——
 * 与玄水蟹「钳击必中」形成对比，两种水行敌人的压迫感由此分开。
 */
export const ENVOY_WATER_RUST_CHANCE = 0.5;
