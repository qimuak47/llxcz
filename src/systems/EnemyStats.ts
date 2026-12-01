/**
 * 敌人成长规则 - 单一事实来源
 *
 * 局内生成（GameScene）与图鉴（CodexScene）都从这里取。
 * 图鉴不再自己抄一份「每 N 秒翻倍」之类的文案：
 * 改这里的常量，局内曲线与图鉴说明同时跟着变。
 *
 * 说明：所有加成都按敌人**生成时刻**的 elapsed 快照，已出场的敌人不会继续成长。
 */

// ===== 小妖兽 =====
/** 生命成长周期（秒）—— 与精英统一 180 秒，玩家只要记一个节奏 */
export const ENEMY_HP_GROWTH_SECONDS = 180;
/**
 * 每个成长周期的**生命倍率**（2.5 = 每 180 秒 ×250%，阶梯复利）。
 *
 * 2026-12-01：原为「每 120 秒 +130%（连续线性）」，改为「每 180 秒 ×250%（阶梯）」。
 * 前 180 秒恒定 1×，之后每跨一个 180 秒台阶乘一次 —— 台阶内不来怪变强，跨台阶明显变硬。
 */
export const ENEMY_HP_GROWTH_PER_CYCLE = 2.5;
/** 旧名保留（图鉴 / 外部引用仍可能读到它）：与 `ENEMY_HP_GROWTH_SECONDS` 同值 */
export const ENEMY_HP_DOUBLE_SECONDS = ENEMY_HP_GROWTH_SECONDS;
/**
 * 攻击台阶周期（秒）。
 * 小妖 / 门派弟子 / 宗门老祖**共用**这一个节奏（都在 enemyAtkScale 里取），
 * 要调三者的攻击成长就只动这里。
 */
export const ENEMY_ATK_STEP_SECONDS = 100;
/** 每个攻击台阶的倍率 */
export const ENEMY_ATK_STEP_MULT = 1.4;
/**
 * 防御成长台阶周期（秒）。
 * 小怪 / 精英（弟子、执事、老祖）/ 神使共用：每 DEFENSE_STEP_SECONDS 秒 +DEFENSE_STEP_ADD 防御，
 * 按**生成时刻**的 elapsed 快照（与其它成长一致，已出场的不会继续涨）。
 */
export const DEFENSE_STEP_SECONDS = 50;
/** 每个防御台阶增加的点数 */
export const DEFENSE_STEP_ADD = 1;
/** 移速台阶周期（秒） */
export const SPEED_STEP_SECONDS = 60;
/** 每个移速台阶的固定加成 */
export const SPEED_STEP_ADD = 10;

// ===== 妖兽统领 =====
/** 统领生命翻倍周期（秒） */
export const BOSS_HP_DOUBLE_SECONDS = 120;

// ===== 弟子 / 执事 / 老祖 =====
/** 精英生命成长周期（秒）—— 与小怪统一 180 秒 */
export const ELITE_HP_GROWTH_SECONDS = 180;
/** 每个周期的生命倍率（3.5 = 每 180 秒 ×350%，阶梯复利） */
export const ELITE_HP_GROWTH_PER_CYCLE = 3.5;
/** 旧名保留（图鉴 / 外部引用仍可能读到它）：与 `ELITE_HP_GROWTH_SECONDS` 同值 */
export const ELITE_HP_DOUBLE_SECONDS = ELITE_HP_GROWTH_SECONDS;

// ===== 天劫 =====
/** 天劫全属性台阶周期（秒） */
export const TRIBULATION_SCALE_STEP_SECONDS = 50;
/** 每个台阶的全属性增幅 */
export const TRIBULATION_SCALE_STEP = 0.2;
/** 每经历一次天劫的额外生命倍率 */
export const TRIBULATION_EXTRA_HP_STEP = 0.1;
/** 五行神使每 50 秒的攻击成长步长（与生命成长分离：生命仍为 +20%） */
export const ENVOY_ATK_SCALE_STEP = 0.4;
/** 神使每 N 秒追加固定生命 */
export const ENVOY_BONUS_HP_STEP_SECONDS = 60;
/** 神使每次追加的固定生命 */
export const ENVOY_BONUS_HP_PER_STEP = 300;
/** 每击败一名神使，场上敌人增加的防御 */
export const ENVOY_KILL_DEFENSE_BONUS = 3;

// ===== 出现节奏 =====
/** 灵狼 / 石蟒解锁时间（秒） */
export const ENEMY_WOLF_SNAKE_UNLOCK_SECONDS = 25;
/** 雷羽枭（远程小怪）解锁时间（秒） */
export const ENEMY_OWL_UNLOCK_SECONDS = 25;
/** 玄水蟹（甲壳型肉盾）解锁时间（秒） */
export const ENEMY_CRAB_UNLOCK_SECONDS = 55;
/** 泥沼蟾（死亡毒瘴）解锁时间（秒） */
export const ENEMY_TOAD_UNLOCK_SECONDS = 90;
/** 第三阶段权重切换时间（秒） */
export const ENEMY_TIER3_SECONDS = 55;
/** 弟子刷新间隔（秒） */
export const DISCIPLE_SPAWN_MIN_SECONDS = 12;
export const DISCIPLE_SPAWN_MAX_SECONDS = 18;
/** 妖兽统领刷新间隔（秒） */
export const BOSS_SPAWN_INTERVAL_SECONDS = 90;
/** 每击杀多少名弟子刷新老祖 */
export const ANCESTOR_KILLS_PER_SPAWN = 5;
/** 内门执事首次出现的时间（秒）—— 太早出场玩家还没成型 */
export const INNER_DISCIPLE_UNLOCK_SECONDS = 70;
/** 每击杀多少名弟子刷新一名内门执事 */
export const INNER_DISCIPLE_KILLS_PER_SPAWN = 3;
/** 内门执事的同时存活上限 */
export const MAX_ACTIVE_INNER_DISCIPLES = 2;
/** 天劫一轮需要击败多少名神使 */
export const ENVOYS_PER_ROUND = 5;

// ===== 击杀掉落（灵石数量；总经验见 XpDropTable） =====
/** 小妖兽掉落的灵石数量（总经验按颗数均分） */
export const BEAST_DROP_GEMS = 1;
/** 妖兽统领掉落的灵石数量 */
export const BOSS_DROP_GEMS = 10;
/** 弟子掉落的灵石数量 */
export const DISCIPLE_DROP_GEMS = 5;
/** 内门执事掉落的灵石数量 */
export const INNER_DISCIPLE_DROP_GEMS = 8;
/** 老祖掉落的灵石数量 */
export const ANCESTOR_DROP_GEMS = 10;
/** 神使掉落的灵石数量 */
export const ENVOY_DROP_GEMS = 15;
/** 神之手掉落的灵石数量 */
export const GOD_HAND_DROP_GEMS = 30;

// ===== 派生函数 =====

/**
 * 小妖兽生命倍率：每 `ENEMY_HP_GROWTH_SECONDS` 秒 **×`ENEMY_HP_GROWTH_PER_CYCLE`**（阶梯）。
 *
 * 用复合增长而不是线性：线性在高时长段会被玩家伤害的指数成长彻底甩开，
 * 走到 15 分钟以后怪再多也是一刀一个；阶梯倍率才能让「第 N 个 180 秒」继续有压力。
 */
export function enemyHpScale(elapsed: number): number {
  return Math.pow(ENEMY_HP_GROWTH_PER_CYCLE, Math.floor(elapsed / ENEMY_HP_GROWTH_SECONDS));
}

/** 小妖 / 弟子 / 老祖攻击倍率：每 ENEMY_ATK_STEP_SECONDS 秒 ×1.3（阶梯） */
export function enemyAtkScale(elapsed: number): number {
  return Math.pow(ENEMY_ATK_STEP_MULT, Math.floor(elapsed / ENEMY_ATK_STEP_SECONDS));
}

/** 防御加成：每 DEFENSE_STEP_SECONDS 秒 +DEFENSE_STEP_ADD（阶梯） */
export function defenseBonusAt(elapsed: number): number {
  return Math.floor(elapsed / DEFENSE_STEP_SECONDS) * DEFENSE_STEP_ADD;
}

/** 移速加成：每 60 秒 +SPEED_STEP_ADD（阶梯） */
export function speedBonusAt(elapsed: number): number {
  return Math.floor(elapsed / SPEED_STEP_SECONDS) * SPEED_STEP_ADD;
}

/** 统领生命倍率：每 120 秒 +100%（连续） */
export function bossHpScale(elapsed: number): number {
  return 1 + elapsed / BOSS_HP_DOUBLE_SECONDS;
}

/** 弟子 / 执事 / 老祖生命倍率：每 180 秒 ×350%（阶梯复利，与小怪同节奏、更陡） */
export function eliteHpScale(elapsed: number): number {
  return Math.pow(ELITE_HP_GROWTH_PER_CYCLE, Math.floor(elapsed / ELITE_HP_GROWTH_SECONDS));
}

/** 天劫时间倍率：每 50 秒全属性 +20%（阶梯） */
export function tribulationTimeScale(elapsed: number): number {
  return 1 + Math.floor(elapsed / TRIBULATION_SCALE_STEP_SECONDS) * TRIBULATION_SCALE_STEP;
}

/** 神使生命倍率 = 时间倍率 ×（1 + 10% × 已降临天劫次数） */
export function envoyHpScale(elapsed: number, tribulationCount: number): number {
  return tribulationTimeScale(elapsed) * (1 + tribulationCount * TRIBULATION_EXTRA_HP_STEP);
}

/** 五行神使攻击倍率：每 50 秒 +40%（阶梯，独立于生命成长） */
export function envoyAtkScale(elapsed: number): number {
  return 1 + Math.floor(elapsed / TRIBULATION_SCALE_STEP_SECONDS) * ENVOY_ATK_SCALE_STEP;
}

/** 神使每 60 秒追加的固定生命 */
export function envoyBonusHp(elapsed: number): number {
  return Math.floor(elapsed / ENVOY_BONUS_HP_STEP_SECONDS) * ENVOY_BONUS_HP_PER_STEP;
}

/** 成长说明用的百分比文案（避免各处手写 "20%"） */
export function pct(rate: number): string {
  return `${Math.round(rate * 100)}%`;
}
