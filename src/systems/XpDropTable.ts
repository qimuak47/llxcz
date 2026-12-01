/**
 * 击杀经验表 —— 经验掉落的单一事实来源。
 *
 * 经验改成**固定值**，不再按存活时长加价。
 *
 * 旧表随时间把单只经验翻数倍，等于给已经成型的 build 再叠一层复利：
 * 清怪越快、单只又更值钱，等级自然起飞。现在节奏只由
 * `PlayerGrowth.xpNeededAtLevel` 控制：
 *   · 前期门槛低（L1 10、L2 24、L3 44）：十几只小怪 + 两名弟子即可到 L3；
 *   · 后期门槛按 L^1.8 成长（L34 约 3089）：清怪效率再高，也要上千只才升一级。
 *
 * 校准口径：7016 击杀、3 张「悟道通明」约 L34~35；2 张约 L31；无卡约 L26。
 * （v0.9.9：卡 ×1.30 / 上限 3 层，总倍率 ×2.197。）
 * 单只经验是「卡前」值，悟道通明由 `GameScene.gainXP` 统一乘上去。
 */
import {
  BEAST_DROP_GEMS, BOSS_DROP_GEMS, DISCIPLE_DROP_GEMS, INNER_DISCIPLE_DROP_GEMS,
  ANCESTOR_DROP_GEMS, ENVOY_DROP_GEMS, GOD_HAND_DROP_GEMS,
} from './EnemyStats';

export type XpDropKind =
  | 'rabbit' | 'bat' | 'wolf' | 'snake' | 'owl' | 'crab' | 'toad'
  | 'boss' | 'disciple' | 'inner' | 'ancestor' | 'envoy' | 'godhand';

/**
 * 单次击杀的总经验（卡前）。
 *
 * 小怪 1~5 点，按「血厚 / 危险」递增；精英与 BOSS 给一次性大额，
 * 但都低于同阶段升一级的门槛，避免一只怪连升数级。
 *
 * 2026-11-30：弟子 5→10、执事 12→17、老祖 25→30（各 +5）——
 * 三种人形精英是玩家主要的「主动收益来源」，前期靠它们抬等级、后期靠它们补节奏；
 * 小怪与 BOSS 档不动，避免把「清杂兵」也一起抬价。
 *
 * 同日二次调整：**神使 40 → 100**。神使是每轮天劫的节点，一场 30 分钟只打几十只，
 * 40 点在任何阶段都不够看；100 点让它真正成为「打掉一名神使 = 换一段等级」的回报。
 */
const BASE_XP: Record<XpDropKind, number> = {
  rabbit: 1, bat: 1, wolf: 2, snake: 3, owl: 3, crab: 5, toad: 4,
  boss: 20, disciple: 10, inner: 17, ancestor: 30, envoy: 100, godhand: 120,
};

/** 每种敌人掉几颗灵石（总经验按这个数量均分） */
const GEM_COUNTS: Record<XpDropKind, number> = {
  rabbit: BEAST_DROP_GEMS, bat: BEAST_DROP_GEMS, wolf: BEAST_DROP_GEMS,
  snake: BEAST_DROP_GEMS, owl: BEAST_DROP_GEMS, crab: BEAST_DROP_GEMS, toad: BEAST_DROP_GEMS,
  boss: BOSS_DROP_GEMS,
  disciple: DISCIPLE_DROP_GEMS,
  inner: INNER_DISCIPLE_DROP_GEMS,
  ancestor: ANCESTOR_DROP_GEMS,
  envoy: ENVOY_DROP_GEMS,
  godhand: GOD_HAND_DROP_GEMS,
};

/**
 * 某只敌人死亡时，**每颗灵石**应带的经验。
 *
 * 经验是固定值：不读存活时长，也不读怪物自身字段。
 * 后期压力由等级门槛（`PlayerGrowth.xpNeededAtLevel`）而不是掉落数值承担。
 */
export function xpPerGem(kind: XpDropKind): number {
  return BASE_XP[kind] / GEM_COUNTS[kind];
}
