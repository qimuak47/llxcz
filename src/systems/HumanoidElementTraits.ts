/**
 * 人形怪（外门弟子 / 内门执事 / 宗门老祖）按自身五行获得的特性。
 * 数值集中在这里，实体、投射物与伤害结算共用同一套口径。
 */
import type { Element } from './ElementSystem';

/** 土行：自带 30% 五行减伤（判定口径同神使 / 神之手） */
export const HUMANOID_EARTH_ELEMENT_REDUCTION = 0.3;

/** 木行：每秒恢复 8 + 玩家等级 × 2 点生命 */
export const HUMANOID_WOOD_REGEN_BASE = 8;
export const HUMANOID_WOOD_REGEN_PER_LEVEL = 2;
/** 木行回血在重伤状态下的倍率（与木行神使一致） */
export const HUMANOID_WOOD_GRIEVOUS_REGEN_MUL = 0.2;

/** 火行：每发射一次投射物，自身攻击力永久 +5 */
export const HUMANOID_FIRE_ATTACK_GAIN_PER_PROJECTILE = 5;

/** 水行：自身投射物命中玩家施加 2 秒 30% 减速（移速 × 0.7） */
export const HUMANOID_WATER_SLOW_MUL = 0.7;
export const HUMANOID_WATER_SLOW_DURATION = 2;

/** 给实现了 setAttackElement 的目标记录本次攻击五行（神使 / 神之手 / 弟子 / 老祖） */
export function setTargetAttackElement(target: unknown, element: Element): void {
  const t = target as { setAttackElement?: (el: Element) => void } | null | undefined;
  if (t && typeof t.setAttackElement === 'function') t.setAttackElement(element);
}
