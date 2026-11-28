/**
 * 主角（老雷）的等级成长曲线 —— 单一事实来源。
 *
 * 背景：`PlayerStats` 里的 damage / auraDamage 只由升级卡改写，
 * 「境界等级」本身（GameScene.level）此前对战斗数值零影响：
 * 升级只是拿卡，等级越高并不会让老雷本身更强，长局里基础输出的占比
 * 会一路掉到可以忽略。这里把「等级 → 基础输出」的换算集中成一处，
 * 避免在 GameScene / Player / Projectile 各写一份数值。
 *
 * 三条曲线：
 *   · 普攻雷弹：线性 +2%/级（乘法）
 *   · 磁场领域（贴身持续伤害）：线性 +8%/级（乘法）
 *   · 普攻电弧 / 雷链（开火那一下 + 跳跃那一下）：**固定值**（加法）
 *       - 电弧：主弹 30% + 每级 +1
 *       - 雷链跳跃：主弹 60% + 每级 +2
 *
 * 磁场领域原本只有 5/s 且不随任何东西成长，倍率给得更高一档才跟得上。
 *
 * 乘法的两条均为**线性叠加**（不是复利），与敌人成长的阶梯加法保持一致：
 *   scale = 1 + (level - 1) * step
 *
 * 雷链为什么用固定值而不是百分比：雷链是「命中后跳到附近敌人」的一次性补伤，
 * 伤害只取主弹的 60%，本身没有任何升级卡可以直接强化它，长局里几乎看不见。
 * 固定值能保证它随境界线性变强，又不会像乘法那样被主弹的伤害卡越放越大。
 */

/**
 * 升级经验需求（境界等级 → 升到下一级所需经验）—— 单一事实来源。
 *
 * 原曲线从 5 起、每级 `round(v × 1.35 + 2)` 复利，前 10 级加起来只要 535 点；
 * 而一名弟子掉 5 颗灵石、每颗 25 点（共 125 点），前期打掉一只弟子就能连跳 4 级，
 * 三选一弹窗连着糊脸，节奏很碎。
 *
 * 处理：**只抬高前 10 级**，第 11 级起完全沿用原复利曲线（数值一字不改）。
 *
 *   等级      1   2   3   4   5   6   7   8   9  10 | 11  12  13  …
 *   原需求    5   9  14  21  30  43  60  83 114 156 | 213 290 394
 *   新需求   18  26  36  48  62  78  96 116 140 170 | 213 290 394
 *
 * 新表每级增量单调放大（+8 → +30），接到原曲线的 213 时增量继续放大（+43、+77），
 * 不会出现「某级突然变便宜」的台阶。前 10 级总需求 790（原 535），
 * 一只弟子（125 点）从 1 级只能升 3 级，不再是 5 级。
 */
export const EARLY_LEVEL_XP: readonly number[] = [18, 26, 36, 48, 62, 78, 96, 116, 140, 170];

/** 原复利曲线的起点与参数（第 11 级起沿用） */
const XP_BASE = 5;
const XP_GROWTH = 1.35;
const XP_FLAT = 2;

/** 原复利曲线在某一级的经验需求（1 级 = 5） */
function baseXpAtLevel(level: number): number {
  let v = XP_BASE;
  for (let lv = 1; lv < level; lv++) v = Math.round(v * XP_GROWTH + XP_FLAT);
  return v;
}

/**
 * 处于 `level` 级时，升到下一级所需的经验。
 *
 * 前 10 级读 EARLY_LEVEL_XP；之后就是原复利曲线（保证中后期节奏与改动前完全一致）。
 * 取 max 只是保险：万一以后调表调低了，也不会低于原曲线。
 */
export function xpNeededAtLevel(level: number): number {
  const lv = Math.max(1, Math.floor(level));
  const base = baseXpAtLevel(lv);
  const early = EARLY_LEVEL_XP[lv - 1];
  return early === undefined ? base : Math.max(early, base);
}

/** 每级提升的普攻雷弹伤害比例 */
export const PLAYER_LEVEL_DAMAGE_GROWTH = 0.02;
/** 每级提升的磁场领域伤害比例 */
export const PLAYER_LEVEL_AURA_GROWTH = 0.08;
/** 雷链伤害相对主弹的比例（跳跃那一下） */
export const CHAIN_DAMAGE_RATIO = 0.6;
/** 雷链每级增加的固定伤害 */
export const CHAIN_LEVEL_FLAT_DAMAGE = 2;
/** 普攻电弧（老雷 → 目标那道闪电）相对主弹的比例 */
export const ARC_DAMAGE_RATIO = 0.3;
/** 普攻电弧每级增加的固定伤害 */
export const ARC_LEVEL_FLAT_DAMAGE = 1;
/** 等级 → 普攻雷弹伤害倍率（1 级 = 1.0） */
export function levelDamageScale(level: number): number {
  return 1 + Math.max(0, level - 1) * PLAYER_LEVEL_DAMAGE_GROWTH;
}

/** 等级 → 磁场领域伤害倍率（1 级 = 1.0） */
export function levelAuraScale(level: number): number {
  return 1 + Math.max(0, level - 1) * PLAYER_LEVEL_AURA_GROWTH;
}

/**
 * 普攻雷弹的**实际伤害**（面板口径）。
 *
 * 玩家真正开火（`Player.fireLightning`）与属性栏「普攻伤害」共用这一处，
 * 避免两边各写一遍公式 —— 以前属性栏只显示 `stats.damage`，
 * 玩家看着 119 却打出 574，读不出等级倍率与拳头强化到底生效了没有。
 *
 * @param stats 取 `damage`（基础伤害）与 `basicAttackDamageMul`（拳头强化）
 * @param level 境界等级，走 `levelDamageScale`
 * @param treasureMul 法宝提供的普攻倍率（无则 1）
 * @param tempMul 临时增益（磁场转动 = 4）；属性栏显示时传 1
 */
export function basicAttackDamageOf(
  stats: { damage: number; basicAttackDamageMul: number },
  level: number,
  treasureMul = 1,
  tempMul = 1,
): number {
  return stats.damage * tempMul * levelDamageScale(level)
    * stats.basicAttackDamageMul * treasureMul;
}

/** 等级 → 雷链的固定伤害加成（1 级 = 0） */
export function chainFlatDamage(level: number): number {
  return Math.max(0, level - 1) * CHAIN_LEVEL_FLAT_DAMAGE;
}

/**
 * 雷链伤害 = 主弹伤害 × 60% + 等级固定加成。
 * 主弹已经吃过磁场转动与伤害卡，这里只额外叠加等级固定值。
 */
export function chainDamageOf(mainDamage: number, level: number): number {
  return mainDamage * CHAIN_DAMAGE_RATIO + chainFlatDamage(level);
}

/**
 * 普攻电弧伤害 = 主弹伤害 × 30% + 每级 +1 固定值。
 *
 * 旧版那道「老雷 → 敌人」的闪电只是表现（player-attack-fx），不掉血，
 * 玩家普遍把它当成雷链。现在让它真的结算一次伤害：开火瞬间打到落点最近的一只，
 * 与随后飞出的雷弹是两段独立伤害。
 */
export function arcDamageOf(mainDamage: number, level: number): number {
  return mainDamage * ARC_DAMAGE_RATIO + Math.max(0, level - 1) * ARC_LEVEL_FLAT_DAMAGE;
}

/**
 * 氪命爆种的时长与冷却（秒）。
 *
 * 放在 Phaser-free 的玩家数值模块，而不是 GameScene：
 * GameScene 会导入 main.ts 的地图常量，UIScene 若再从 GameScene 导入这两个值，
 * 就会串成 `main → GameScene → main → UIScene → GameScene` 的初始化环。
 * 战斗状态与 HUD 冷却环都从这里取同一份定义。
 */
export const MAGNETIC_BURST_DURATION = 15;
export const MAGNETIC_BURST_COOLDOWN = 45;
