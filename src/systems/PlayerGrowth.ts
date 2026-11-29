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
 * 旧曲线是 `round(v × 1.35 + 2)` 复利（前 10 级手写表垫高）：需求一路翻倍，
 * 而掉落是写死的常数，于是「前 3 分钟连升 19 级、后 7 分钟几乎不动」——
 * 一次老祖（6000 点）在 12 级直接 +6 级，后期升一级却要清几千只小怪。
 *
 * 现改为幂律：`req(L) = round(20 + 2.6 × L^1.65)`
 *
 *   等级      1    3    5    8   10   12   15   18   20   25   30
 *   旧需求   18   36   62  116  170  290  723 1787 3261 14640 65666
 *   新需求   23   36   57  100  136  177  247  326  384   547   732
 *
 * 每级成本只涨 22% → 6%（增幅递减），全程平滑，不会在第 11 级突然变成天堑。
 * 配合 systems/XpDropTable.ts 的「按当前等级百分比」掉落，10 分钟局（东南山脉
 * 最终决战）平均 3 张经验卡可到 L34~35，不拿经验卡也有 L24 左右。
 */
export function xpNeededAtLevel(level: number): number {
  const lv = Math.max(1, Math.floor(level));
  return Math.round(20 + 2.6 * Math.pow(lv, 1.65));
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
