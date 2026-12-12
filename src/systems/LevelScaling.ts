/**
 * 「随玩家等级成长的惩罚系数」—— 火行神使的附加生命伤害、撕裂的每层伤害共用这一条公式。
 *
 * `0.025 + max(1, 等级 − 10) × 0.0035`
 *
 * 前 10 级固定 **2.85%**（`max(1, …)` 兜底，保证不会掉到 0 甚至负数），
 * 11 级起线性增长：20 级 6%、40 级 13%、60 级 20%。
 *
 * 两处共用同一个函数而不是各写一份常量：这两种机制都是「惩罚随玩家变强而加重」，
 * 分开维护迟早会漂移成两套口径 —— 而它们的设计意图本来就是同一条曲线。
 */

/** 基础系数（前 10 级的固定值） */
export const LEVEL_RATIO_BASE = 0.025;
/** 11 级起每级增量 */
export const LEVEL_RATIO_PER_LEVEL = 0.0035;
/** 起始等级：这一级之前不再递减 */
export const LEVEL_RATIO_START = 10;

/**
 * 取当前等级对应的系数。
 *
 * 等级先取整；非有限值（NaN / Infinity）按 1 级处理 —— 宁可给最低档，
 * 也不要让一个坏数据把伤害放大成 NaN 或无穷。
 */
export function levelScaledRatio(playerLevel: number): number {
  const lv = Number.isFinite(playerLevel) ? Math.floor(playerLevel) : 1;
  return LEVEL_RATIO_BASE + Math.max(1, lv - LEVEL_RATIO_START) * LEVEL_RATIO_PER_LEVEL;
}
