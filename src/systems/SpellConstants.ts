/**
 * 法术判定常量（无 Phaser 依赖）。
 *
 * 单独成文件的原因：`SpellRuntime` 需要在纯 Node 环境做数值验证，
 * 不能因为一个判定半径常量就把 Phaser / 渲染层拖进依赖图。
 * `SpellProjectile` 从这里取同一个值，保持单一事实来源。
 */

/** 投射物默认判定半径（纹理 1×1，半径即判定圈） */
export const BASE_PROJECTILE_HIT_RADIUS = 8;

/**
 * 定身寒针的伤害判定半径：基础 8 → 14.4（+80%）。
 * 冰针本体只有几像素宽、飞行速度 1500，判定过小会直接从怪身上"穿过去"。
 */
export const ICE_NEEDLE_HIT_RADIUS = BASE_PROJECTILE_HIT_RADIUS * 1.8;
