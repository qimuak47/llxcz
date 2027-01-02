/**
 * 法宝系统 - 凡 / 人 / 地 / 天四品级
 * 凡品：开局天意馈赠 · 弟子/执事掉落兜底；不可合成、会碎裂、熔铸只值 4 业值
 * 人品：门派弟子掉落
 * 地品：宗门老祖掉落
 * 天品：神之手掉落
 * 大部分增加五行法术效果，少数稀有特效
 */
import { Element } from './ElementSystem';

export type TreasureGrade = 'mortal' | 'human' | 'earth' | 'heaven';

export interface TreasureEffect {
  /** 法术伤害加成（乘数） */
  spellDamageMul?: number;
  /** 法术范围加成（乘数） */
  spellRangeMul?: number;
  /** 法术频率加成（乘数，越大越快） */
  spellSpeedMul?: number;
  /** 特定五行法术加成 */
  elementBonus?: Partial<Record<Element, { damageMul?: number; rangeMul?: number; speedMul?: number }>>;
  /** 移速加成（固定数值） */
  moveSpeedAdd?: number;
  /** 防御加成（固定数值） */
  defenseAdd?: number;
  /** 生命恢复加成（每秒） */
  hpRegenAdd?: number;
  /** 生命上限加成（固定数值） */
  maxHpAdd?: number;
  /** 伤害加成（固定数值） */
  damageAdd?: number;
  /** 普攻雷弹伤害加成（乘数）。只作用于普攻雷弹，不影响法术与电弧 / 雷链 */
  basicAttackDamageMul?: number;
  /**
   * 普攻**攻速**加成（乘数，1.3 = +30%）。
   * 与 `basicAttackDamageMul` 同构：只放大普攻的射速（`1 / stats.attackSpeed`），
   * 不影响法术频率，也不写进 `stats.attackSpeed`（那是升级卡的累积值，写进去会重复累乘）。
   */
  basicAttackSpeedMul?: number;
  /** 暴击率加成（加法叠加，0.10 = +10%） */
  critChance?: number;
  /** 灵力加成（固定数值） */
  spiritAdd?: number;
  /**
   * 击杀回复：每击杀 1 个敌人恢复的**固定**生命（噬魂幡）。
   * 与 `hpRegenAdd`（每秒回复）分开：一个跟时间走，一个跟击杀走。
   */
  healPerKill?: number;
  /**
   * 击杀回复：每击杀 1 个敌人恢复的**生命上限百分比**（移花接木龛，0.01 = 1%）。
   * 后期生命上限涨到上千时，按百分比结算才不会随强度失效。
   */
  healPerKillPct?: number;
  /**
   * 状态抗性（0.15 = 15%）：玩家身上**所有 debuff 的时长**按 `1 - 抗性` 缩短。
   * 与五行减伤分开：一个管「掉多少」，一个管「难受多久」。
   */
  statusResistance?: number;
  /** 五行减伤（乘算叠加，与升级卡同一口径） */
  elementReduction?: number;
  /**
   * 吸血系数（0.1 = 实际伤害的 10% 转化为生命）。
   * 挂在 `DamageStats` 的统一埋点上，所以普攻 / 法术 / 法宝 / 灵宝 / DoT 全都吃。
   */
  lifestealRatio?: number;
  /** 稀有特效 ID */
  special?: string;
  /**
   * 太虚交翦：普通雷弹附带斩杀 —— 有 50% 几率秒杀非 BOSS 单位，
   * 对 BOSS 额外造成其最大生命 1% 的伤害（见 TAIXU_BOLT_EXEC_BOSS_RATIO）。
   */
  boltExecute?: boolean;
  /** 稀有特效参数 */
  specialValue?: number;
  /** 稀有特效冷却（秒） */
  specialCooldown?: number;
  /**
   * 碎裂时净化**全部** debuff（奶酪盾）。
   * 与 `shatterOnHitBelowHpRatio` 搭配使用：门槛到了、挨打、碎了、清状态。
   */
  shatterCleanse?: boolean;
  /** 碎裂时恢复的生命值（绝对值，走 `Player.heal`） */
  shatterHeal?: number;
  /**
   * 只能合成获得，不进任何掉落池。
   * 用于「由 3 件 X 合成」的进阶件：它在图鉴里要有条目，但不该把天品掉落池稀释掉。
   */
  synthesizeOnly?: boolean;
  /**
   * 凡品专属：每次**击杀**触发一次 `chance` 概率的碎裂判定（0.01 = 1%）。
   * 只对已装备的凡品生效 —— 放在背包里挨不着击杀。
   */
  shatterOnKillChance?: number;
  /**
   * 凡品专属：每次**实际受到伤害**触发一次 `chance` 概率的碎裂判定。
   * 「实际受伤」以 `player-hit` 且伤害 ≥ 1 为准，护盾全吸收不算。
   */
  shatterOnHitChance?: number;
  /**
   * 凡品专属：受击碎裂的**生命门槛**（0.5 = 半血以下才掷）。
   * 只对 `shatterOnHitChance` 生效；不填 = 满血也会掷。
   * 吃油壶用它把「漏油」做成残血时的额外风险，而不是全程 1.2% 的慢性磨损。
   */
  shatterOnHitBelowHpRatio?: number;
  /** 凡品专属：装备后提供的临时护盾值（可被消耗、按 `VOID_SHIELD_REFRESH` 回满） */
  voidShield?: number;
}

export interface Treasure {
  id: string;
  name: string;
  grade: TreasureGrade;
  element: Element | 'none';
  desc: string;
  effect: TreasureEffect;
}

/**
 * 绿日光阴的**固定**移速（不是倍率，是覆盖值）。
 *
 * 语义是「覆盖」：期间减速 / 锈蚀 / 木行加速一概不参与，
 * 所以不能写成倍率（×1.9 会被减速乘掉，玩家在读秒里仍是爬）。
 *
 * 定义在这里而不是某个场景里：供场景与法宝逻辑统一引用，
 * 避免两边各写一份数值造成「改一处漏一处」的老病根。
 */
export const GREEN_TIME_FIXED_SPEED = 400;

/**
 * 凡品「渡厄·忘川」的护盾回满间隔（秒）。
 *
 * 冷却与数值都放在数据层：GameScene 只负责按秒推进计时，
 * 图鉴文案与卡面说明读同一份，避免「文案写 15 秒、代码 12 秒」。
 */
export const VOID_SHIELD_REFRESH = 15;
/** 凡品「渡厄·忘川」的单件护盾值（v1.1.4：200 → 150） */
export const VOID_SHIELD_VALUE = 150;

/** 太虚交翦：普通雷弹对 BOSS 额外造成其最大生命 1% 的伤害 */
export const TAIXU_BOLT_EXEC_BOSS_RATIO = 0.01;
/** 太虚交翦：普通雷弹秒杀非 BOSS 单位的触发几率 */
export const TAIXU_BOLT_EXEC_NONBOSS_CHANCE = 0.5;

/** 法宝池 */
export const TREASURE_POOL: Treasure[] = [
  // ===== 凡品法宝（开局馈赠 / 弟子执事掉落兜底）=====
  // 凡品不可合成、会碎裂：它们只在「还没有 build」的阶段有用，
  // 用来把开局的空白期填上，而不是又一条能滚雪球的成长线。
  {
    id: 'm1', name: '猪鲜剑', grade: 'mortal', element: 'none',
    desc: '基础伤害 +15；每次击杀有 0.6% 几率碎裂',
    effect: { damageAdd: 15, shatterOnKillChance: 0.006 },
  },
  {
    id: 'm2', name: '富硒琴', grade: 'mortal', element: 'none',
    desc: '生命上限 +125；每次受伤有 0.8% 几率碎裂',
    effect: { maxHpAdd: 125, shatterOnHitChance: 0.008 },
  },
  {
    id: 'm3', name: '好甜塔', grade: 'mortal', element: 'none',
    desc: `获得 ${VOID_SHIELD_VALUE} 点护盾，每 ${VOID_SHIELD_REFRESH} 秒回满；护盾被打空则碎裂`,
    effect: { voidShield: VOID_SHIELD_VALUE },
  },
  {
    // 吃油壶：持续回血，但**只在半血以下**才可能漏底 —— 玩家残血苟活时要多担一层风险
    id: 'm4', name: '吃油壶', grade: 'mortal', element: 'none',
    desc: '每秒生命恢复 +7；生命低于 50% 时，每次受伤有 1.2% 几率碎裂',
    effect: { hpRegenAdd: 7, shatterOnHitChance: 0.012, shatterOnHitBelowHpRatio: 0.5 },
  },
  {
    // 馄饨钟：纯防御件，碎裂是它唯一的代价（1.1% 高于富硒琴的 0.8%，因为防御比血上限更泛用）
    id: 'm5', name: '馄饨钟', grade: 'mortal', element: 'none',
    desc: '防御 +11；每次受伤有 1.1% 几率碎裂',
    effect: { defenseAdd: 11, shatterOnHitChance: 0.011 },
  },

  {
    // 奶酪盾：残血救命件。必碎（chance = 1）是有意的 —— 它不是「有几率掉」的磨损，
    // 而是「用掉一次就没了」的保险，所以门槛（40%）比几率更重要。
    id: 'm6', name: '奶酪盾', grade: 'mortal', element: 'none',
    desc: '生命低于 40% 时受到攻击则碎裂：净化全部减益并恢复 300 生命',
    effect: {
      shatterOnHitChance: 1,
      shatterOnHitBelowHpRatio: 0.4,
      shatterCleanse: true,
      shatterHeal: 300,
    },
  },

  // ===== 人品法宝（弟子掉落，法术伤害/频率加成减半）=====
  {
    id: 'h1', name: '青木符', grade: 'human', element: 'wood',
    desc: '木行法术伤害 +10%，移速 +10，每秒生命恢复 +3.5',
    effect: { elementBonus: { wood: { damageMul: 1.1 } }, moveSpeedAdd: 10, hpRegenAdd: 3.5 },
  },
  {
    id: 'h2', name: '寒冰玉', grade: 'human', element: 'water',
    desc: '水行法术频率 +10%',
    effect: { elementBonus: { water: { speedMul: 1.10 } } },
  },
  {
    id: 'h3', name: '烈火珠', grade: 'human', element: 'fire',
    desc: '火行法术伤害 +10%',
    effect: { elementBonus: { fire: { damageMul: 1.1 } } },
  },
  {
    id: 'h4', name: '庚金钉', grade: 'human', element: 'metal',
    desc: '金行法术频率 +10%',
    effect: { elementBonus: { metal: { speedMul: 1.1 } } },
  },
  {
    id: 'h5', name: '厚土印', grade: 'human', element: 'earth',
    desc: '土行法术范围 +8%，防御 +8',
    effect: { elementBonus: { earth: { rangeMul: 1.08 } }, defenseAdd: 8 },
  },
  {
    id: 'h6', name: '聚灵佩', grade: 'human', element: 'none',
    desc: '所有法术伤害 +6%',
    effect: { spellDamageMul: 1.06 },
  },
  {
    id: 'h7', name: '疾风环', grade: 'human', element: 'none',
    desc: '所有法术频率 +7.5%',
    effect: { spellSpeedMul: 1.075 },
  },
  // 人品稀有特效
  {
    id: 'h8', name: '斩妖符', grade: 'human', element: 'none',
    desc: '稀有：每12秒秒杀600范围内的小怪',
    effect: { special: 'kill_minions', specialValue: 600, specialCooldown: 12 },
  },
  // 人品·击杀回复：清怪流派的核心续航，越到后期小怪越密、收益越高
  {
    id: 'h9', name: '噬魂幡', grade: 'human', element: 'none',
    desc: '每击杀 1 个敌人恢复 1 点生命；',
    effect: { healPerKill: 1 },
  },
  // 人品·普攻攻速：雷弹流的补强件，也是「风雷拳套」的两份材料
  {
    id: 'h10', name: '雷鸣指环', grade: 'human', element: 'none',
    desc: '普攻攻速 +12%；',
    effect: { basicAttackSpeedMul: 1.12 },
  },

  // ===== 地品法宝（老祖掉落，法术伤害/频率加成减30%）=====
  {
    id: 'e1', name: '灵山竹杖', grade: 'earth', element: 'wood',
    desc: '木行法术伤害 +25%，范围 +12%，移速 +25，每秒生命恢复 +10',
    effect: { elementBonus: { wood: { damageMul: 1.25, rangeMul: 1.12 } }, moveSpeedAdd: 25, hpRegenAdd: 10 },
  },
  {
    id: 'e2', name: '玄冰寒玉', grade: 'earth', element: 'water',
    desc: '水行法术伤害 +26%，频率 +10%，状态抗性 +15%',
    effect: { elementBonus: { water: { damageMul: 1.26, speedMul: 1.1 } }, statusResistance: 0.15 },
  },
  {
    id: 'e3', name: '九转火丹', grade: 'earth', element: 'fire',
    desc: '火行法术伤害 +33%，范围 +13%，暴击率 +15%',
    effect: { elementBonus: { fire: { damageMul: 1.33, rangeMul: 1.13 } }, critChance: 0.15 },
  },
  {
    id: 'e4', name: '天罡金剑', grade: 'earth', element: 'metal',
    desc: '金行法术伤害 +30%，频率 +12%，普攻雷弹伤害 +25%',
    effect: { elementBonus: { metal: { damageMul: 1.3, speedMul: 1.12 } }, basicAttackDamageMul: 1.25 },
  },
  {
    id: 'e5', name: '地脉灵珠', grade: 'earth', element: 'earth',
    desc: '土行法术伤害 +20%，范围 +10%，防御 +30',
    effect: { elementBonus: { earth: { damageMul: 1.2, rangeMul: 1.1 } }, defenseAdd: 30 },
  },
  {
    id: 'e6', name: '万灵宝匣', grade: 'earth', element: 'none',
    desc: '所有法术伤害 +16%，频率 +10%，普攻伤害 +20%',
    effect: { spellDamageMul: 1.16, spellSpeedMul: 1.1, basicAttackDamageMul: 1.2 },
  },
  // 地品稀有特效
  {
    id: 'e7', name: '停云风波锁', grade: 'earth', element: 'water',
    desc: '稀有：每7秒冻住中等范围敌人3秒',
    effect: { special: 'freeze_area', specialValue: 3, specialCooldown: 7 },
  },
  {
    id: 'e8', name: '召雷符', grade: 'earth', element: 'none',
    desc: '稀有：每10秒秒杀700范围内小怪，对精英造成40%最大生命伤害',
    effect: { special: 'thunder_tribulation', specialValue: 700, specialCooldown: 10 },
  },
  // 地品·击杀回复：3 面噬魂幡合成而来，也作为老祖掉落的地品之一
  {
    id: 'e9', name: '移花接木龛', grade: 'earth', element: 'none',
    desc: '每击杀 1 个敌人恢复 1 点生命 + 0.5% 生命上限；',
    effect: { healPerKill: 1, healPerKillPct: 0.005 },
  },
  // 地品·普攻攻速：1 疾风环 + 2 雷鸣指环 合成，攻速与法术频率双修
  {
    id: 'e10', name: '风雷拳套', grade: 'earth', element: 'none',
    desc: '普攻攻速 +25%，所有法术频率 +9%；',
    effect: { basicAttackSpeedMul: 1.25, spellSpeedMul: 1.09 },
  },

  // ===== 天品法宝（神之手掉落）=====
  {
    id: 't1', name: '月彩花芍氅', grade: 'heaven', element: 'wood',
    desc: '木行法术伤害 +60%，范围 +22%，频率 +15%，移速 +60，每秒生命恢复 +35，生命上限 +300',
    effect: {
      elementBonus: { wood: { damageMul: 1.6, rangeMul: 1.22, speedMul: 1.15 } },
      moveSpeedAdd: 60, hpRegenAdd: 35, maxHpAdd: 300,
    },
  },
  {
    id: 't2', name: '混沌玄冰', grade: 'heaven', element: 'water',
    desc: '水行法术伤害 +65%，范围 +15%，频率 +22%，状态抗性 +40%',
    effect: { elementBonus: { water: { damageMul: 1.65, rangeMul: 1.15, speedMul: 1.22 } }, statusResistance: 0.40 },
  },
  {
    id: 't3', name: '焚天火莲', grade: 'heaven', element: 'fire',
    desc: '火行法术伤害 +75%，范围 +30%，频率 +13%，暴击率 +40%',
    effect: { elementBonus: { fire: { damageMul: 1.75, rangeMul: 1.3, speedMul: 1.13 } }, critChance: 0.40 },
  },
  {
    id: 't4', name: '诛仙金锋', grade: 'heaven', element: 'metal',
    desc: '金行法术伤害 +70%，频率 +30%，普攻雷弹伤害 +60%',
    effect: { elementBonus: { metal: { damageMul: 1.7, speedMul: 1.3 } }, basicAttackDamageMul: 1.6 },
  },
  {
    id: 't5', name: '镇岳神石', grade: 'heaven', element: 'earth',
    desc: '土行法术伤害 +66%，范围 +30%，防御 +100，五行减伤 +35%',
    effect: { elementBonus: { earth: { damageMul: 1.66, rangeMul: 1.3 } }, defenseAdd: 100, elementReduction: 0.35 },
  },
  {
    id: 't6', name: '造化玉碟', grade: 'heaven', element: 'none',
    desc: '所有法术伤害 +44%，范围 +15%，频率 +22%，普攻伤害 +50%，普攻攻速 +35%；',
    effect: {
      spellDamageMul: 1.44, spellRangeMul: 1.15, spellSpeedMul: 1.22,
      basicAttackDamageMul: 1.5, basicAttackSpeedMul: 1.35,
    },
  },
  {
    id: 't11', name: '太虚交翦', grade: 'heaven', element: 'none',
    desc: '普攻攻速 +70%，所有法术频率 +15%；普通雷弹有 50% 几率秒杀非 BOSS 单位，并对 BOSS 额外造成其最大生命 1% 的伤害；',
    effect: { basicAttackSpeedMul: 1.7, spellSpeedMul: 1.15, boltExecute: true, synthesizeOnly: true },
  },
  // 天品稀有特效
  {
    id: 't7', name: '灭世雷劫', grade: 'heaven', element: 'none',
    desc: '稀有：每 8 秒秒杀小怪，对精英造成其生命上限 80% 的伤害，对首领造成生命上限 18% 的伤害',
    effect: { special: 'armageddon', specialValue: 1500, specialCooldown: 8 },
  },
  {
    id: 't8', name: '万剑游匣', grade: 'heaven', element: 'metal',
    desc: '每6秒全屏发射彩色飞剑，伤害系数 = 玩家等级/2。所有法术伤害+25%，每秒生命恢复+15，防御+12，移速+30，状态抗性+18%，暴击率+20%，普攻雷弹伤害+35%',
    effect: { special: 'sword_circle', specialCooldown: 6, spellDamageMul: 1.25, hpRegenAdd: 15, defenseAdd: 12, moveSpeedAdd: 30, statusResistance: 0.18, critChance: 0.20, basicAttackDamageMul: 1.35 },
  },
  {
    id: 't9', name: '绿日光阴', grade: 'heaven', element: 'wood',
    desc: `每6秒停止大范围敌人行动 2 秒，恢复「200 + 6% 生命上限」，并获得 3 秒固定 ${GREEN_TIME_FIXED_SPEED} 移速`,
    effect: { special: 'stun_all', specialValue: 2, specialCooldown: 6 },
  },
  {
    // 唯一的「合成专用」天品：只能由 3 件移花接木龛合成，不进任何掉落表
    id: 't10', name: '吞食天地', grade: 'heaven', element: 'none',
    desc: '击杀恢复 1 点 + 2% 生命；造成伤害吸血 10% ',
    effect: { healPerKill: 1, healPerKillPct: 0.02, lifestealRatio: 0.1, synthesizeOnly: true },
  },
];

/**
 * 随机抽取指定品级法宝
 * @param grade 品级
 * @param element 可选的五行过滤：传入后只从该五行的法宝中抽取；
 *                若该品级下无对应五行法宝，回退为按品级随机
 */
export function rollTreasure(grade: TreasureGrade, element?: Element | 'none'): Treasure {
  // 合成专用件不参与抽取：否则「3 件移花接木龛合成」就成了一句废话，
  // 神之手直接掉一件反而更快。过滤后池子空了才回退（防呆）。
  let pool = TREASURE_POOL.filter(t => t.grade === grade && !t.effect.synthesizeOnly);
  if (pool.length === 0) pool = TREASURE_POOL.filter(t => t.grade === grade);
  if (element && element !== 'none') {
    const matched = pool.filter(t => t.element === element);
    if (matched.length > 0) return matched[Math.floor(Math.random() * matched.length)];
  }
  return pool[Math.floor(Math.random() * pool.length)];
}

/**
 * 天意馈赠：开局三选一的**凡品**法宝候选。
 *
 * 凡品目前 6 件，所以「三选一」是**从 6 件里随机摆 3 张**（不重复）：
 * 这是开局唯一的初始法宝，作用是把「还没有任何 build」的前两分钟垫起来。
 * 5 选 3 而不是全摆，是为了让开局有一点构筑差异 —— 吃油壶 / 馄饨钟
 * 一个偏续航、一个偏防御，抽到哪个决定了前两分钟的容错来自哪里。
 *
 * 不重复、不含 `synthesizeOnly`（合成专用件本来就不该被白送）。
 * 抽不满时回退到整池随机（正常不会触发）。
 */
export function rollInitialTreasureChoices(count = 3): Treasure[] {
  const pool = TREASURE_POOL.filter(t => t.grade === 'mortal' && !t.effect.synthesizeOnly);
  const source = pool.length >= count ? pool : TREASURE_POOL.filter(t => t.grade === 'mortal');
  const picked: Treasure[] = [];
  const remain = [...source];
  while (picked.length < count && remain.length > 0) {
    const i = Math.floor(Math.random() * remain.length);
    picked.push(remain.splice(i, 1)[0]);
  }
  return picked;
}

/** 凡品判定：凡是「不可合成 / 会碎裂 / 熔铸只值 2」的规则都以它为准 */
export function isMortalTreasure(t: Treasure): boolean {
  return t.grade === 'mortal';
}

/** 法宝品级名称 */
export const GRADE_NAMES: Record<TreasureGrade, string> = {
  // ⚠ 值里**已经带「品」**（凡品 / 人品 / 地品 / 天品），拼文案时直接接「法宝」，
  // 不要再写 `${GRADE_NAMES[g]}品法宝` —— 那就是「人品品法宝」。
  mortal: '凡品',
  human: '人品',
  earth: '地品',
  heaven: '天品',
};

/** 凡品法宝专属角标：会碎裂、不可合成 */
export const FRAGILE_TAG_LABEL = '易碎';

/** 带「法宝」类别的完整品级名（如「凡品法宝」），与法术的「凡品」区分 */
export function treasureGradeFullName(grade: TreasureGrade): string {
  return `${GRADE_NAMES[grade] ?? GRADE_NAMES.mortal}法宝`;
}

/** 是否为会碎裂的凡品法宝（显示层可直接调用，纯函数） */
export function isFragileTreasure(gradeOrObj: TreasureGrade | { grade: TreasureGrade }): boolean {
  const g = typeof gradeOrObj === 'string' ? gradeOrObj : gradeOrObj.grade;
  return g === 'mortal';
}

/**
 * 法宝品级颜色 —— 四阶一套色（凡 → 人 → 地 → 天）。
 *
 * 2026-12-01 重做：旧配色是「凡品钢灰 / 人品狼灰 / 地品青 / 天品金」，
 * 凡与人都是灰系，在五格装备栏里根本分不出来，玩家只能靠数格子认品阶。
 * 新配色同时拉开**色相**与**亮度**两条轴，任一条都能单独认出来：
 *
 * | 阶 | 色值 | 色相 | 直觉 |
 * | --- | --- | --- | --- |
 * | 凡品 | `0x8fa3ad` 冷灰 | 200° 低饱和 | 素、随手可得 |
 * | 人品 | `0x4db6ac` 青碧 | 174° | 有了点灵气 |
 * | 地品 | `0x7e57c2` 玄紫 | 262° | 压手、厚重 |
 * | 天品 | `0xffca28` 琥珀金 | 43° | 最高亮、最扎眼 |
 *
 * 避让：不取五行主色（金 `#ffd54f` / 木 `#66bb6a` / 水 `#4fc3f7` / 火橙 / 土赭）——
 * 人品特意选了偏蓝的 teal 而不是木行的黄绿，地品选了紫而不是水行蓝。
 * 天品的金与金行同族，但品阶文案永远带「天品法宝」四字，不会读错。
 */
export const GRADE_COLORS: Record<TreasureGrade, number> = {
  mortal: 0x8fa3ad,
  human: 0x4db6ac,
  earth: 0x7e57c2,
  heaven: 0xffca28,
};

/** 法宝品级升级路径：人→地→天；凡品没有升阶（不可合成） */
export const GRADE_UPGRADE: Record<TreasureGrade, TreasureGrade | null> = {
  mortal: null,
  human: 'earth',
  earth: 'heaven',
  heaven: null,
};

/** 掉落表的一项：品阶 + 概率（0~1） */
export interface TreasureDropEntry {
  grade: TreasureGrade;
  chance: number;
}

/**
 * 人形敌人的法宝掉落表 —— 单一事实来源（局内结算与图鉴文案共用一份）。
 *
 * 概率化之前是「弟子必定人品 / 老祖必定地品」：弟子每 12~18 秒刷一只、每只必掉，
 * 十分钟内 5 个装备栏与背包会被灌满，法宝与「三合一」合成线彻底失去稀缺性。
 * 改成概率表后，法宝重新变成「需要等的资源」，而不是击杀计时器的附属品。
 *
 * 表里没列到的部分就是**不掉落**；所以只有概率之和 < 1 才会出现空手。
 *
 * 注意：弟子与执事的「空手」并不是真的空手 —— `DeathRewardSystem` 会在
 * 掷空时兜底掉一件**凡品**（见 `MORTAL_FALLBACK_GRADE`）。老祖表已合计 100%，
 * 不会走到兜底分支。
 */
export const TREASURE_DROP: Record<'disciple' | 'innerDisciple' | 'ancestor', readonly TreasureDropEntry[]> = {
  /** 门派弟子：40% 人品 / 5% 地品 / 55% 兜底凡品 */
  disciple: [
    { grade: 'human', chance: 0.40 },
    { grade: 'earth', chance: 0.05 },
  ],
  /** 内门执事：45% 人品 / 5% 地品 / 50% 兜底凡品 */
  innerDisciple: [
    { grade: 'human', chance: 0.45 },
    { grade: 'earth', chance: 0.05 },
  ],
  /** 宗门老祖：25% 人品 / 70% 地品 / 5% 天品 —— 合计 100%，必掉 */
  ancestor: [
    { grade: 'human', chance: 0.25 },
    { grade: 'earth', chance: 0.70 },
    { grade: 'heaven', chance: 0.05 },
  ],
};

/** 弟子 / 执事掷空时兜底掉落的品阶 */
export const MORTAL_FALLBACK_GRADE: TreasureGrade = 'mortal';

/**
 * 按掉落表掷一次。
 * @returns 掉落的品阶；`null` = 这一只没掉到人 / 地 / 天品（由调用方决定是否兜底凡品）
 */
export function rollTreasureGrade(table: readonly TreasureDropEntry[]): TreasureGrade | null {
  let r = Math.random();
  for (const e of table) {
    if (r < e.chance) return e.grade;
    r -= e.chance;
  }
  return null;
}

/**
 * 图鉴文案：例如「人品法宝 30% · 地品法宝 5%」。
 * 传入 `fallback` 时追加「其余凡品法宝」，让图鉴和实际掉落一致
 * （弟子 / 执事掷空会兜底凡品，不写出来玩家会以为真的空手）。
 */
export function treasureDropText(table: readonly TreasureDropEntry[], fallback?: TreasureGrade): string {
  const base = table.map(e => `${GRADE_NAMES[e.grade]}法宝 ${Math.round(e.chance * 100)}%`).join(' · ');
  return fallback ? `${base} · 其余${GRADE_NAMES[fallback]}法宝` : base;
}

/** 合成表：3个相同id法宝合成更高品级 */
export function canSynthesize(treasures: Treasure[]): { index: number; treasure: Treasure } | null {
  // 统计每个id+品级的数量
  const counts: Record<string, { indices: number[]; treasure: Treasure }> = {};
  for (let i = 0; i < treasures.length; i++) {
    const t = treasures[i];
    // 凡品不参与任何合成：它没有升阶件，也不该被当成「3 个相同」的垫料
    if (isMortalTreasure(t)) continue;
    const key = t.id + '_' + t.grade;
    if (!counts[key]) counts[key] = { indices: [], treasure: t };
    counts[key].indices.push(i);
  }
  // 找到3个相同的，且有更高品级版本
  // ⚠ 注意：法宝池里**没有任何 id 横跨两个品级**（人 h* / 地 e* / 天 t* 前缀不同），
  // 所以这条「同 id 升级」规则现在恒为 false —— 真正生效的合成表在
  // `SynthesisSystem.RECIPES`（按 id 数量匹配、可跨 id 产出）。这段保留是因为
  // `trySynthesize()` 仍是收集法宝后的兜底调用，删掉会连带改动调用方。
  for (const key in counts) {
    if (counts[key].indices.length >= 3) {
      const t = counts[key].treasure;
      const higherGrade = GRADE_UPGRADE[t.grade];
      if (higherGrade) {
        const higherExists = TREASURE_POOL.some(
          tp => tp.id === t.id && tp.grade === higherGrade
        );
        if (higherExists) {
          return { index: counts[key].indices[0], treasure: t };
        }
      }
    }
  }
  return null;
}

/** 获取合成后的高品级法宝 */
export function getUpgradedTreasure(t: Treasure): Treasure | null {
  const higherGrade = GRADE_UPGRADE[t.grade];
  if (!higherGrade) return null;
  const upgraded = TREASURE_POOL.find(tp => tp.id === t.id && tp.grade === higherGrade);
  return upgraded ?? null;
}

/**
 * 计算已装备法宝对指定五行法术的加成倍率（乘算叠加）。
 * 法宝法术加成唯一汇总入口，避免多套实现漂移。
 */
export function getTreasureSpellBonus(
  equipped: (Treasure | null)[],
  element: Element,
): { damageMul: number; rangeMul: number; speedMul: number } {
  let damageMul = 1;
  let rangeMul = 1;
  let speedMul = 1;
  for (const t of equipped) {
    if (!t) continue;
    const e = t.effect;
    // 全局法术加成
    if (e.spellDamageMul) damageMul *= e.spellDamageMul;
    if (e.spellRangeMul) rangeMul *= e.spellRangeMul;
    if (e.spellSpeedMul) speedMul *= e.spellSpeedMul;
    // 特定五行加成
    const eb = e.elementBonus?.[element];
    if (eb) {
      if (eb.damageMul) damageMul *= eb.damageMul;
      if (eb.rangeMul) rangeMul *= eb.rangeMul;
      if (eb.speedMul) speedMul *= eb.speedMul;
    }
  }
  return { damageMul, rangeMul, speedMul };
}

/** 法宝提供的常驻属性加成汇总 */
export interface TreasurePassiveBonus {
  moveSpeed: number;
  defense: number;
  maxHp: number;
  hpRegen: number;
  damage: number;
  spirit: number;
  /** 普攻雷弹倍率（乘算叠加，初始 1） */
  basicAttackDamageMul: number;
  /** 普攻攻速倍率（乘算叠加，初始 1） */
  basicAttackSpeedMul: number;
  /** 暴击率（加法叠加，0.10 + 0.25 = 0.35） */
  critChance: number;
  /**
   * 状态抗性（**乘法叠加**：`1 - (1-a)(1-b)`）。
   *
   * 15% + 33% 得到 43.05%，不是 48% —— 抗性是「时长打折」，两件一起穿的效果
   * 本来就该是连乘而不是相加；加法会让三件不同的抗性件轻松堆到 60% 以上，
   * 变成「控制几乎无效」，与单件 15%~33% 的设计意图不符。
   */
  statusResistance: number;
  /** 五行减伤（加法汇总；落到玩家身上按乘算叠加，见 Player.elementReductionTotal） */
  elementReduction: number;
  /** 吸血系数（加法叠加；多件吸血法宝相加） */
  lifestealRatio: number;
  /** 太虚交翦：普通雷弹斩杀是否生效 */
  boltExecute: boolean;
}

/**
 * 汇总已装备法宝提供的常驻属性加成。
 * 纯函数、可重复调用，调用方据此做幂等重算（避免累加式叠加）。
 */
export function sumTreasurePassiveBonus(equipped: (Treasure | null)[]): TreasurePassiveBonus {
  const total: TreasurePassiveBonus = {
    moveSpeed: 0, defense: 0, maxHp: 0, hpRegen: 0, damage: 0, spirit: 0, basicAttackDamageMul: 1,
    basicAttackSpeedMul: 1,
    statusResistance: 0, critChance: 0, lifestealRatio: 0, elementReduction: 0, boltExecute: false,
  };
  /** 状态抗性的剩余比例（连乘）；循环结束换算成 `1 - 剩余` */
  let resistRemain = 1;
  for (const t of equipped) {
    if (!t) continue;
    const e = t.effect;
    if (e.moveSpeedAdd) total.moveSpeed += e.moveSpeedAdd;
    if (e.defenseAdd) total.defense += e.defenseAdd;
    if (e.maxHpAdd) total.maxHp += e.maxHpAdd;
    if (e.hpRegenAdd) total.hpRegen += e.hpRegenAdd;
    if (e.damageAdd) total.damage += e.damageAdd;
    if (e.spiritAdd) total.spirit += e.spiritAdd;
    if (e.basicAttackDamageMul) total.basicAttackDamageMul *= e.basicAttackDamageMul;
    if (e.basicAttackSpeedMul) total.basicAttackSpeedMul *= e.basicAttackSpeedMul;
    if (e.critChance) total.critChance += e.critChance;
    // 乘法叠加：先累乘「未被削减的剩余时长比例」，循环外再换算回抗性
    if (e.statusResistance) resistRemain *= 1 - e.statusResistance;
    if (e.elementReduction) total.elementReduction += e.elementReduction;
    if (e.lifestealRatio) total.lifestealRatio += e.lifestealRatio;
    if (e.boltExecute) total.boltExecute = true;
  }
  total.statusResistance = 1 - resistRemain;
  return total;
}
