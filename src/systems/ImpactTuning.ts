/**
 * 打击感统一参数：分级震屏表 + 命中停顿（hitstop）时长与节流（Phaser-free）
 *
 * 约定：
 * - 震屏强度直接传给 `cameras.main.shake(ms, intensity)`，此处已是乘完衰减后的最终生效值；
 * - 普攻不震屏（尤其近战杀伐之斧普攻、高频落雷等），只有重击 / 大招才走这里；
 * - hitstop 只发生在「玩家主动打出重伤害」的瞬间（暴击 / 进化溢出 / 暗爆），
 *   绝不在敌方技能命中玩家或 BOSS 出手时冻结玩家操作（会影响闪避微操）；
 * - hitstop 全局带最小间隔冷却，防止雷链等高频暴击把画面卡成幻灯片。
 */

export const SHAKE_TIERS = {
  /** 轻击重音（重法术落点、闷响，约 2.5px） */
  light: { ms: 80, intensity: 0.0028, minIntervalMs: 200 },
  /** 重击（杀伐之斧进化溢出、神之手拍地、巨门爆，约 6.5px） */
  heavy: { ms: 150, intensity: 0.007, minIntervalMs: 120 },
  /** 大招 / 天劫 / BOSS 降临（约 11px，短促有力不长抖） */
  ultimate: { ms: 260, intensity: 0.012, minIntervalMs: 80 },
} as const;

export type ShakeTier = keyof typeof SHAKE_TIERS;

export const HITSTOP_TUNING = {
  /** 全局最小触发间隔（毫秒） */
  cooldownMs: 260,
  /** 普通暴击轻顿（毫秒，约 1.5~2 帧） */
  critMs: 26,
  /** 重击命中顿（杀伐之斧溢出、巨门暗爆，毫秒） */
  heavyMs: 38,
} as const;

export const IMPACT_FIELD_TUNING = {
  /** 持续场域视觉外沿上限（相对逻辑判定半径） */
  fieldVisualRadiusRatioMax: 1.1,
  /** 持续场域中心 70% 区域的建议填充 alpha 上限 */
  fieldCenterAlphaMax: 0.18,
  /** 爆发性特效目标最长寿命（毫秒） */
  burstEffectMaxLifeMs: 500,
} as const;

export function tierForLegacyShake(durationMs: number, intensity: number): ShakeTier {
  const eff = intensity * 0.5; // 旧 SPELL_SHAKE_MUL = 0.5 口径
  if (eff >= 0.011 || durationMs >= 380) return 'ultimate';
  if (eff >= 0.005 || durationMs >= 130) return 'heavy';
  return 'light';
}
