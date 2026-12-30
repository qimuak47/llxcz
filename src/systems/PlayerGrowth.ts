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
 * 设计目标不是「每级固定多少点」，而是「每级要吃多少只怪」：
 *   · 开局没法术、清怪慢，门槛必须低：L1 10、L2 24、L3 44；
 *   · 中后期拿到 build、清怪效率成倍提升，门槛要涨得更快；
 *   · 增长必须连续，不能某一级突然翻倍，也不能一只怪连升多级。
 *
 * 曲线：`req(L) = round(5 + 5.4 × L^1.8)`
 *
 *   等级      1    2    3    5    8   10   12   15   18   20   25   30   34
 *   需求     10   24   44  103  233  346  478  712  986 1191 1778 2467 3089
 *
 * 按整局平均约 2.5 点/只折算，每级需要：
 *   L1 约 4 只、L10 约 138 只、L20 约 476 只、L34 约 1236 只。
 * 前期十几只小怪 + 两名弟子即可到 L3；后期清怪再快，也要上千只才升一级。
 *
 * 校准：7016 击杀、3 张「悟道通明」约 L34~35，2 张约 L31，无卡约 L26。
 * （v0.9.9 卡改为 ×1.30 / 上限 3 层，总倍率 ×2.197，略高于旧 4 层 ×2.074。）
 * 单只经验固定值见 systems/XpDropTable.ts，不再随存活时长加价。
 */
export function xpNeededAtLevel(level: number): number {
  const lv = Math.max(1, Math.floor(level));
  return Math.round(5 + 5.4 * Math.pow(lv, 1.8));
}

/** 每级提升的普攻雷弹伤害比例 */
export const PLAYER_LEVEL_DAMAGE_GROWTH = 0.02;
/**
 * 每级增加的每秒生命恢复（固定值，2026-11-30 新增）。
 *
 * 它加在 `stats.hpRegen` 上而不是 `Player.onUpgrade`：只有真正涨境界才给，
 * 拿卡 / 坊市买法术不送续航 —— 与「+15 生命 / +1 防御」同一口径。
 */
export const PLAYER_LEVEL_REGEN_GROWTH = 0.5;
/** 每级提升的磁场领域伤害比例 */
export const PLAYER_LEVEL_AURA_GROWTH = 0.08;
/** 雷链伤害相对主弹的比例（跳跃那一下） */
export const CHAIN_DAMAGE_RATIO = 0.6;

/**
 * 雷链跳跃**次数**（v0.9.9：1 → 3）。
 *
 * 原来的实现是「只在第一次命中时跳一次」（`hitSet.size === 1` 里取最近的一个），
 * 所以「雷链」实际只是一次额外的点击，跟名字里的「链」不符。
 * 现在按跳数推进：每一跳都从**上一跳的目标**身上找最近的未命中敌人，
 * 于是 3 跳会拉出一条看得见的折线；跳跃距离仍限 200px，避免一条链清掉半屏。
 */
export const CHAIN_JUMPS = 3;

/** 单次跳跃的最大距离（px） */
export const CHAIN_JUMP_RANGE = 200;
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
 * @param tempMul 临时增益（磁场转动按等级 ×2 / ×3 / ×4，由 magneticBurstMul 给出）；属性栏显示时传 1
 */
export function basicAttackDamageOf(
  stats: { damage: number; basicAttackDamageMul: number; desperateDamage?: number },
  level: number,
  treasureMul = 1,
  tempMul = 1,
): number {
  // `desperateDamage`（背水一战）对普攻雷弹仍在乘法之外相加：
  // 不吃等级 / 普攻法宝 / 临时倍率；法术伤害则在 getSpellDamage 里并入基础项吃法术增伤。
  return stats.damage * tempMul * levelDamageScale(level)
    * stats.basicAttackDamageMul * treasureMul
    + (stats.desperateDamage ?? 0);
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

/** 爆种普攻「额外增加倍数」的等级门槛（高门槛在前，便于查表） */
export const MAGNETIC_BURST_TIERS = [
  { minLevel: 20, bonus: 3 },
  { minLevel: 10, bonus: 2 },
  { minLevel: 1, bonus: 1 },
] as const;

/**
 * 氪命爆种（磁场转动）给普攻带来的**额外伤害倍数**（1 = +1 倍 = +100%）：
 * 1–9 级 +1 倍、10–19 级 +2 倍、20 级及以上 +3 倍。
 */
export function magneticBurstBonus(level: number): number {
  const lv = Math.max(1, Math.floor(level));
  for (const tier of MAGNETIC_BURST_TIERS) {
    if (lv >= tier.minLevel) return tier.bonus;
  }
  return 1;
}

/** 爆种期间普攻总倍率 = 1 + 额外倍数（×2 / ×3 / ×4） */
export function magneticBurstMul(level: number): number {
  return 1 + magneticBurstBonus(level);
}
