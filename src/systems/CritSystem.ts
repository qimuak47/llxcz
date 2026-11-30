/**
 * 暴击系统 —— 单一事实来源。
 *
 * 规则：玩家的**普攻雷弹**与**五行法术**命中时按暴击率判定，暴击则伤害 ×1.5。
 * 磁场领域（贴身持续伤害）与雷链 / 电弧不吃暴击：前者是每秒跳伤，
 * 后者是一发多段的派生伤害，逐段掷骰会让面板数字对不上实际输出。
 *
 * 暴击率来源：
 *   · 基础 5%（见 UpgradeSystem.createInitialStats）
 *   · 法宝加成（加法叠加：九转火丹 +10%、焚天火莲 +25%、万剑游宗 +12%）
 *
 * 掷骰位置：
 *   · 普攻：`Player.fireLightning` 每颗雷弹各掷一次（多发时按发结算）
 *   · 法术：`SpellRuntime.cast` 每次施法掷一次，该次施法的所有弹体共享结果
 */

/** 基础暴击率 */
export const BASE_CRIT_CHANCE = 0.05;

/** 暴击伤害倍率 */
export const CRIT_DAMAGE_MUL = 1.5;

/**
 * 掷一次暴击判定，返回本发伤害要乘的倍率（1 或 1.5）。
 *
 * @param critChance 当前暴击率（基础 + 法宝），会被夹到 [0, 1]
 */
export function rollCritMultiplier(critChance: number): number {
  const chance = Math.max(0, Math.min(1, critChance));
  return Math.random() < chance ? CRIT_DAMAGE_MUL : 1;
}
