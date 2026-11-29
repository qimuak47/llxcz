/**
 * 击杀经验表（每 2 分钟一档）—— 经验掉落的单一事实来源。
 *
 * 背景：旧版掉落是写死的常数（小怪 2~10、弟子 125、执事 560、老祖 6000…），
 * 而升级需求是指数曲线，于是「前 3 分钟连升十几级、后 7 分钟几乎不动」。
 * 现在需求换成幂律（见 PlayerGrowth.xpNeededAtLevel），掉落也改成**跟着等级走**：
 *
 *   单只经验 ≈ 占「当前等级需求」的百分比 × 该时段的目标等级需求
 *
 * 于是无论第几分钟，一只老祖大约只值 1/5 级、一只弟子约 1/20 级，
 * 不会再出现「一只老祖连升 6 级」。
 *
 * 数值口径：
 *   · 表里写的是**每次击杀的总经验**，实际发石头时按灵石数量均分（见 xpPerGem）；
 *   · 这是「卡前」数值，玩家带着「悟道通明」的经验倍率时由 gainXP 统一乘上去；
 *   · 10 分钟局（东南山脉最终决战）校准为：不拿经验卡 L24 左右，
 *     平均 3 张（×1.2³）L34~35，满 4 张（×2.07）L37 左右。
 *
 * 档位随存活时间推进，和目标等级曲线（约 24 秒 1 级）对齐：
 *   0~2 分 L1→L7、2~4 分 L7→L14、4~6 分 L14→L21、6~8 分 L21→L28、8~10 分 L28→L34。
 */
import {
  BEAST_DROP_GEMS, BOSS_DROP_GEMS, DISCIPLE_DROP_GEMS, INNER_DISCIPLE_DROP_GEMS,
  ANCESTOR_DROP_GEMS, ENVOY_DROP_GEMS, GOD_HAND_DROP_GEMS,
} from './EnemyStats';

export type XpDropKind =
  | 'rabbit' | 'bat' | 'wolf' | 'snake' | 'owl' | 'crab' | 'toad'
  | 'boss' | 'disciple' | 'inner' | 'ancestor' | 'envoy' | 'godhand';

/** 每一档的时长（秒） */
const BAND_SECONDS = 120;

/** 每个档位、每种敌人的「单次击杀总经验」 */
const BANDS: readonly Record<XpDropKind, number>[] = [
  // 0~2 分
  {
    rabbit: 4, bat: 2, wolf: 6, snake: 8, owl: 8, crab: 12, toad: 9,
    boss: 5, disciple: 1, inner: 3, ancestor: 6, envoy: 5, godhand: 14,
  },
  // 2~4 分
  {
    rabbit: 5, bat: 4, wolf: 9, snake: 13, owl: 13, crab: 18, toad: 15,
    boss: 14, disciple: 4, inner: 8, ancestor: 16, envoy: 14, godhand: 41,
  },
  // 4~6 分
  {
    rabbit: 9, bat: 6, wolf: 14, snake: 20, owl: 20, crab: 29, toad: 23,
    boss: 33, disciple: 10, inner: 20, ancestor: 39, envoy: 33, godhand: 98,
  },
  // 6~8 分
  {
    rabbit: 10, bat: 6, wolf: 16, snake: 22, owl: 22, crab: 32, toad: 26,
    boss: 55, disciple: 16, inner: 33, ancestor: 66, envoy: 55, godhand: 164,
  },
  // 8~10 分（10 分钟以后沿用这一档）
  {
    rabbit: 12, bat: 8, wolf: 20, snake: 29, owl: 29, crab: 41, toad: 33,
    boss: 81, disciple: 24, inner: 49, ancestor: 97, envoy: 81, godhand: 244,
  },
];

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
 * @param kind 敌人种类
 * @param elapsed 本局已存活秒数（决定档位）
 */
export function xpPerGem(kind: XpDropKind, elapsed: number): number {
  const band = Math.min(BANDS.length - 1, Math.max(0, Math.floor(elapsed / BAND_SECONDS)));
  const total = BANDS[band][kind];
  return total / GEM_COUNTS[kind];
}

/** 某只敌人死亡时的总经验（HUD / 结算 / 调参用） */
export function totalXpOf(kind: XpDropKind, elapsed: number): number {
  return xpPerGem(kind, elapsed) * GEM_COUNTS[kind];
}
