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
  hpRatio: 0.30,
  /** 判定半径（px） */
  hitRadius: 26,
} as const;
