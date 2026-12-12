/**
 * 神之手「金行白镰」第二波的调参常量。
 *
 * 与 `EnvoyTuning` 同一条规矩：可被验证的数值不放在引了 Phaser 的文件里
 * （`entities/GodHand.ts` 继承精灵、Node 下 import 不了），验证脚本在这里读数。
 */
export const GODHAND_SCYTHE = {
  /** 第一波 4 把飞剑出膛后多久放第二波（毫秒） */
  delayMs: 500,
  /** 镰刀弹速（px/s） */
  speed: 1300,
  /** 三把镰刀的夹角（弧度）：-spread / 0 / +spread */
  spread: 0.26,
  /** 命中时按玩家**当前生命**的比例结算（纯粹伤害） */
  /** v1.1.16：0.30 → 0.40，金镰从「警告」变成真正躲不过就掉三成血 */
  hpRatio: 0.40,
  /** 判定半径（px） */
  hitRadius: 26,
} as const;

/**
 * 神之手「水行漩涡」（巨大冰晶落地后留下的场地伤害）的每秒伤害。
 *
 * dps = base + elapsed × growth（elapsed 为战局秒数）：
 * base 100 → 150、growth 0.1 → 0.3（v0.9.9，基础 +50、成长 +0.2）。
 * 单拎出来是因为它同时被「冰晶命中」与「被土墙 / 缚苍龙抵消时原地生成」两条路径用，
 * 各抄一份迟早会漂移。
 */
export const GODHAND_WATER_VORTEX = {
  baseDps: 150,
  dpsPerSecond: 0.3,
  /** 漩涡作用半径（px） */
  size: 250,
  /** 漩涡持续（秒） */
  duration: 3,
} as const;

/** 按当前战局时间算水行漩涡的每秒伤害 */
export function godHandVortexDps(elapsed: number): number {
  return GODHAND_WATER_VORTEX.baseDps + elapsed * GODHAND_WATER_VORTEX.dpsPerSecond;
}
