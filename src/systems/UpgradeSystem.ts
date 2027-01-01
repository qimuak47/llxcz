/**
 * 升级系统 - 肉鸽核心
 * 每次升级三选一，包含属性强化和新能力解锁
 * 主题：磁场转动修炼路线 + 五行法术
 */
import { Element } from './ElementSystem';
import { BASE_CRIT_CHANCE } from './CritSystem';
import { getTreasureSpellBonus } from './TreasureSystem';
import { SACRIFICE_HP_COST_RATIO, MIRROR_BLADE, SWORD_SPIRIT, FROST_TRAIL } from './SpellConstants';
import { getSpiritTreasurePassive } from './SpiritTreasureSystem';

export type UpgradeRarity = 'common' | 'rare' | 'epic';

export interface UpgradeEffect {
  /** 伤害加成（乘数，1.2 = +20%） */
  damageMul?: number;
  /** 普攻雷弹伤害加成（乘数）。只作用于雷弹本体，不进电弧 / 雷链 / 法术 */
  basicAttackDamageMul?: number;
  /** 攻速加成（乘数） */
  attackSpeedMul?: number;
  /** 移速加成（乘数，特殊三选一用） */
  moveSpeedMul?: number;
  /** 移速加成（固定数值，普通三选一用） */
  moveSpeedAdd?: number;
  /** 最大生命加成（加法） */
  maxHpAdd?: number;
  /** 磁场范围加成（乘数） */
  auraRangeMul?: number;
  /** 拾取范围加成（乘数） */
  pickupRangeMul?: number;
  /** 经验加成（乘数） */
  xpMul?: number;
  /** 生命再生（每秒） */
  hpRegenAdd?: number;
  /** 弹射数量加成 */
  projectileAdd?: number;
  /** 弹射穿透加成 */
  pierceAdd?: number;
  /** 解锁新能力 */
  unlock?: 'chain' | 'storm' | 'shield';
  /** 五行减伤加成（乘算叠加） */
  elementReductionAdd?: number;
  /** 防御加成（固定数值） */
  defenseAdd?: number;
  /** 状态抗性加成（**乘算叠加**：`1-(1-a)(1-b)`，与法宝同一条口径） */
  statusResistanceAdd?: number;
  /**
   * 背水一战：每层的**固定**基础伤害（35）。
   * 只在血量低于一半时计入。对法术伤害，它并入基础伤害后同样吃
   * 法宝 / 灵宝的法术增伤（见 `getSpellDamage`）。
   */
  desperateFlatPerStack?: number;
  /** 解锁五行法术 */
  unlockSpell?: SpellDef;
}

/**
 * 触发源：`auto` 由施法计时器驱动，`onHit / onDamaged / onKill` 由战斗事件唤起，
 * `passive` 既不走计时器也不走事件 —— 它是一条常驻规则，由引擎在对应时机查询
 * （见 `SpellRuntime.findDeflectSpell`）。
 * 定义放在这里（而非 SpellRuntime）是为了让 `SpellDef.trigger` 能直接引用，
 * 避免 SpellRuntime ↔ UpgradeSystem 的运行时循环依赖。
 */
export type SpellTrigger = 'auto' | 'onHit' | 'onDamaged' | 'onKill' | 'passive';

/** 五行法术定义 */
export interface SpellDef {
  id: string;
  element: Element;
  name: string;
  /**
   * 触发方式。
   * - `auto`：按 `interval` 周期触发（当前多数法术）。
   * - `onHit` / `onDamaged` / `onKill`：由 `Player.notifySpellTrigger` 唤起，
   *   并受 `getTriggerCooldown()` 的内置冷却与 `triggerDepth` 连锁守卫约束。
   * - `passive`：常驻规则，不施法（如「化镜为刃」改写弹体命中结果）。
   */
  trigger: SpellTrigger;
  /** 自动触发间隔（秒）；`onDamaged` 等事件触发时用于推算内置冷却 */
  interval?: number;
  /** 法术类型 */
  type:
    | 'aoe' | 'projectile' | 'buff' | 'wall' | 'melee' | 'drain' | 'freeze'
    | 'vortex' | 'shield' | 'mark'
    /** 瞬发落雷：无飞行时间，落点结算（九霄雷引） */
    | 'strike'
    /** 地面定身：范围伤害 + 完全定身（荆棘缠藤） */
    | 'root'
    /** 多目标点射：向最近的多个目标各射一发（千机飞刃） */
    | 'volley'
    /** 受击反击：落点取攻击者位置而非自身（罡气反震） */
    | 'counter'
    /** 常驻偏转：敌方弹体命中时反向飞回（本次伤害照常结算，化镜为刃） */
    | 'deflect'
    /** 自损爆发：先扣自身生命，再对全场结算（焚血符） */
    | 'sacrifice'
    /**
     * 常驻印记：任意命中给敌人叠「引雷」层，延迟按层数引爆并传导（引雷印）。
     * 自身不施法、不产出效果，只在命中点被查询。
     */
    | 'thunderMark'
    /**
     * 移动即施法：走位决定形态（残影寒潭）。
     * 节奏不走 `interval`，由施法者按自身位移状态调用。
     */
    | 'frostTrail'
    /** 回旋投射物：撞边界或敌人反弹，同一发弹体可多次命中（回旋炎波） */
    | 'bounce'
    /** 召唤物：维持若干随行单位，数量随叠加层数增长（剑灵随行） */
    | 'summon'
    /** 牵引场域：把敌人拉向场心，每秒附带水行伤害 + 站在场内周期净化（沧溟引潮） */
    | 'pullField';
  /** 伤害（基于玩家伤害的倍率） */
  damageMul?: number;
  /**
   * 这条法术「结算什么」—— 决定它是否走伤害公式，也决定面板显示哪一类数值。
   * - `damage`（缺省）：走 `getSpellDamage` 的伤害公式；
   * - `heal`：治疗，施法造成 0 伤害（面板显示治疗量，取 `value`）；
   * - `shield`：护盾，施法造成 0 伤害（面板显示「护盾」）。
   * - `special`：伤害不按面板系数结算（如残影寒潭按敌人已损失生命），
   *   面板与图鉴改显示 `damageLabel`，不再展示 `damageMul`。
   *
   * 放在数据上而不是在 UI / 公式里按 id 判 `wood` / `shop_earth`：
   * 新增一个治疗类或护盾类法术时，不用再回来改两处 `if`。
   */
  damageKind?: 'damage' | 'heal' | 'shield' | 'special';
  /** `damageKind === 'special'` 时面板 / 图鉴显示的伤害说明 */
  damageLabel?: string;
  /**
   * 每层固定伤害（`90×层数` 里的 90）。
   *
   * 与 `damageMul` 那一半相加后**整条**乘法宝增伤，否则固定项会随法宝成长
   * 相对缩水，同一个法术的两半变成两套成长曲线。
   */
  flatDamagePerStack?: number;
  /**
   * 每额外一层（Lv.1 之后）追加的伤害系数（`化镜为刃`：2.6 + (层数−1)×1.2）。
   * 与 `damageMul` 同源相加，不再按 id 写分支。
   */
  damageMulPerStack?: number;
  /** 范围（像素） */
  range?: number;
  /** 持续时间（秒） */
  duration?: number;
  /** 数值参数（减速倍率/击退力/治疗量等，语义见各法术） */
  value?: number;
/**
 * `value` 的叠加方向：
 * - 'up'（默认）：数值越大越强，叠加时乘倍率。
 * - 'down'：数值越小越强（减速倍率），叠加时改为除倍率，
 *   否则层数越高控制反而越弱。
 * - 'fixed'：数值是**数量**（千机飞刃的枚数），叠加时不动它 ——
 *   数量按「基础 + 叠加层数」线性增长，乘 1.3 会跳着涨、面板也说不清。
 */
valueScale?: 'up' | 'down' | 'fixed';
  /**
   * 图鉴里 `value` 这一行的中文名。
   *
   * `value` 的语义按法术而变（一次回血量 / 定身时长 / 飞刃枚数 / 吸血比例…），
   * 字段名本身对玩家没有意义 —— 图鉴早先直接把 `value` 印出来，玩家看到的是
   * 「value：0.4」。每个法术自己声明这一行的名字，留空则图鉴整行不显示
   * （宁可少一行，也不要露出字段名）。
   */
  valueLabel?: string;
  /** value 是 0~1 的比例时置 true：图鉴按百分比显示（0.2 → 20%） */
  valuePercent?: boolean;
  /** 命中中毒：每秒按目标最大生命的比例扣血（0.03 = 3%/秒），时长复用 duration */
  poisonRatio?: number;
  /** 中毒持续时间每叠加一层增加多少秒（庚金剑气：+1 秒/级） */
  durationPerStack?: number;
  /**
   * 施法消耗自身**当前**生命的比例（0.15 = 15%）。
   * 该扣血绕过无敌帧与土行护盾 —— 护盾不为法术付代价，且不会把玩家扣死（保底 1 点）。
   * 仅 `type: 'sacrifice'` 使用。
   */
  hpCostRatio?: number;
  /** 本次施法每击杀 1 名敌人回复的最大生命比例（0.0075 = 0.75%）。仅 `type: 'sacrifice'` 使用 */
  healOnKillRatio?: number;
  /** 描述 */
  desc: string;
  /** 是否已进化（5次叠加后） */
  evolved?: boolean;
}

export interface Upgrade {
  id: string;
  name: string;
  desc: string;
  rarity: UpgradeRarity;
  /** 可叠加次数上限，0=无限 */
  maxStacks: number;
  effect: UpgradeEffect;
}

/** 全部升级池 */
export const UPGRADE_POOL: Upgrade[] = [
  // ===== 放电强化 =====
  {
    id: 'dmg1', name: '雷霆万钧', desc: '基础伤害 +20%',
    rarity: 'common', maxStacks: 6,
    effect: { damageMul: 1.20 },
  },
  {
    id: 'spd1', name: '电光石火', desc: '攻击速度 +25%',
    rarity: 'common', maxStacks: 6,
    effect: { attackSpeedMul: 1.25 },
  },
  {
    id: 'proj1', name: '磁暴分流', desc: '同时多发射 1 道雷电',
    rarity: 'rare', maxStacks: 2,
    effect: { projectileAdd: 1 },
  },
  {
    // 雷链：命中后跳到最近的敌人补一发。伤害 = 主弹 60% + 每级固定值
    // （见 systems/PlayerGrowth.ts），本身没有其它升级卡能强化。
    id: 'unlock_chain', name: '雷链', desc: '解锁：雷弹命中后连锁跳跃 3 次至附近敌人（跳跃伤害随境界提升）',
    rarity: 'rare', maxStacks: 1,
    effect: { unlock: 'chain' },
  },
  {
    id: 'def1', name: '超厚脸皮', desc: '防御 +10',
    rarity: 'common', maxStacks: 4,
    effect: { defenseAdd: 10 },
  },
  {
    // 状态抗性走**乘法**（`1-(1-a)(1-b)`）：四层是 1-0.88^4 ≈ 40%，若改成加法叠加
    // 会变成 48%，和法宝那条口径分叉 —— 抗性是「时长打折」，本就该连乘。
    id: 'resist1', name: '霸体锻炼', desc: '状态抗性 +12%（与其他来源乘算叠加）',
    rarity: 'rare', maxStacks: 4,
    effect: { statusResistanceAdd: 0.12 },
  },

  // ===== 磁场领域 =====
  {
    id: 'aura1', name: '磁场扩张', desc: '磁场领域范围 +60%',
    rarity: 'common', maxStacks: 2,
    effect: { auraRangeMul: 1.6 },
  },

  // ===== 肉身强化 =====
  {
    id: 'hp1', name: '铜皮铁骨', desc: '最大生命 +100',
    rarity: 'common', maxStacks: 8,
    effect: { maxHpAdd: 100 },
  },
  {
    id: 'regen1', name: '生生不息', desc: '每秒恢复 8 点生命',
    rarity: 'rare', maxStacks: 5,
    effect: { hpRegenAdd: 8 },
  },
  {
    // 只放大普攻打出的那颗雷弹；电弧 / 雷链是独立结算，不吃这张卡。
    id: 'fist1', name: '拳头强化', desc: '普攻雷弹伤害 +33%',
    rarity: 'rare', maxStacks: 5,
    effect: { basicAttackDamageMul: 1.33 },
  },
  {
    id: 'move1', name: '御风而行', desc: '移动速度 +30',
    rarity: 'common', maxStacks: 4,
    effect: { moveSpeedAdd: 30 },
  },
  {
    // 残血补偿：血量 < 50% 时按层数给固定基础伤害（35/层）。
    // 对法术伤害：并入基础伤害后同样吃法宝 / 灵宝的法术增伤；
    // 对普攻雷弹：仍是独立相加，不吃等级 / 法宝倍率。
    id: 'last1', name: '背水一战', desc: '生命低于一半时，基础伤害 +35（可叠加，法术伤害吃法术增伤）',
    rarity: 'rare', maxStacks: 3,
    effect: { desperateFlatPerStack: 35 },
  },

  // ===== 灵石收集 =====
  {
    id: 'pickup1', name: '磁吸之力', desc: '灵石拾取范围 +75%',
    rarity: 'common', maxStacks: 1,
    effect: { pickupRangeMul: 1.75 },
  },
  {
    // 经验倍率与「等级」的换算是幂律关系（累计经验 ≈ 1.93 × L^2.8，见 PlayerGrowth.xpNeededAtLevel），
    // 经验 ×f 只换来 L × f^(1/2.8)：×1.20 ≈ +6.7% 等级，×1.80 ≈ +23%，
    // 满 4 层（×2.07）≈ +29%。单张收益不大，叠满才有明确体感。
    //
    // 单只经验是固定值（见 systems/XpDropTable.ts），倍率只放大「整局经验总量」，
    // 不会随清怪效率二次复利；叠加上限从 5 收到 4，避免 4 张卡把终局等级顶穿。
    id: 'xp1', name: '悟道通明', desc: '经验获取 +30%',
    rarity: 'common', maxStacks: 3,
    effect: { xpMul: 1.30 },
  },

  // ===== 史诗新能力 =====
  {
    id: 'elem_reduction', name: '五行护身', desc: '五行减伤 +33%（乘算叠加）',
    rarity: 'epic', maxStacks: 3,
    effect: { elementReductionAdd: 0.33 },
  },
  {
    id: 'unlock_shield', name: '磁场护体', desc: '解锁：受伤时生成磁场护盾',
    rarity: 'epic', maxStacks: 1,
    effect: { unlock: 'shield' },
  },

  // ===== 五行法术（每个法术可叠加 3 次增强） =====
  // 金行：高伤 + 中毒
  {
    id: 'spell_metal', name: '庚金剑气', desc: '解锁金行：周期发射金剑，命中中毒',
    rarity: 'epic', maxStacks: 4,
    effect: { unlockSpell: {
      id: 'metal', element: 'metal', name: '庚金剑气',
      trigger: 'auto', interval: 3, type: 'projectile',
      // 中毒初始 2 秒，每叠加一层 +1 秒（`durationPerStack`，见 SpellRuntime.planSpell）
      damageMul: 2.2, poisonRatio: 0.03, duration: 2, durationPerStack: 1,
      desc: '发射金剑，造成伤害并中毒 2 秒（每升一级 +1 秒，每秒 3% 最大生命）',
    } },
  },
  // 木行：加速 + 回血
  {
    id: 'spell_wood', name: '青木长生诀', desc: '每5秒恢复30生命，移速 +30% 持续 2.5 秒',
    rarity: 'epic', maxStacks: 4,
    effect: { unlockSpell: {
      id: 'wood', element: 'wood', name: '青木长生诀',
      trigger: 'auto', interval: 5, type: 'buff',
      damageKind: 'heal',
      // 2026-12-01：25 → 30。5 秒一跳的节奏没变，只是单跳值抬高
      // duration = 移速加成持续时间（固定 2.5 秒）
      value: 30, duration: 2.5, valueLabel: '单次恢复生命',
      desc: '每5秒恢复生命，移速 +30% 持续 2.5 秒',
    } },
  },
  // 水行：减速敌人
  {
    id: 'spell_water', name: '玄冰寒流', desc: '解锁水行：周期寒流，范围减速并施加「劣甲」',
    rarity: 'epic', maxStacks: 4,
    effect: { unlockSpell: {
      id: 'water', element: 'water', name: '玄冰寒流',
      trigger: 'auto', interval: 1.7, type: 'aoe',
      range: 162, value: 0.4, valueScale: 'down', duration: 3, damageMul: 0.8,
      valueLabel: '减速（移速降至）', valuePercent: true,
      desc: '对周围敌人造成低伤害，施加减速和「劣甲」（上限 10 层，每层 -8 防御，每层持续 10 秒）',
    } },
  },
  // 火行：AOE + 击退
  {
    id: 'spell_fire', name: '烈焰爆裂', desc: '解锁火行：周期范围爆炸+击退',
    rarity: 'epic', maxStacks: 4,
    effect: { unlockSpell: {
      id: 'fire', element: 'fire', name: '烈焰爆裂',
      trigger: 'auto', interval: 3.2, type: 'aoe',
      range: 225, damageMul: 2.0, value: 200, valueLabel: '击退力度',
      desc: '范围爆炸，造成中等伤害+击退',
    } },
  },
  // 金：九霄雷引 —— 与庚金剑气的区别是「瞬时命中」，没有弹道可躲
  {
    id: 'spell_thunder', name: '九霄雷引', desc: '解锁金行：引落天雷，瞬发直击并波及周围',
    rarity: 'epic', maxStacks: 4,
    effect: { unlockSpell: {
      id: 'thunder', element: 'metal', name: '九霄雷引',
      trigger: 'auto', interval: 2.8, type: 'strike',
      // value = 麻痹时长。控制时长不参与数值叠加（否则满级变成六秒的群体麻痹）
      damageMul: 1.7, range: 135, value: 1.0, valueScale: 'fixed',
      valueLabel: '麻痹时长（秒）',
      desc: '引落天雷，直击最近敌人并波及周围，麻痹1秒',
    } },
  },
  // 木：荆棘缠藤 —— 唯一的「硬控」升级法术，用来打断贴脸节奏
  {
    id: 'spell_vine', name: '荆棘缠藤', desc: '解锁木行：荆棘破土，定身并造成伤害',
    rarity: 'epic', maxStacks: 4,
    effect: { unlockSpell: {
      id: 'vine', element: 'wood', name: '荆棘缠藤',
      trigger: 'auto', interval: 4.5, type: 'root',
      // 定身 1.6 秒 + 范围 220（260 → -40）：起手距离收回来一档，
      // 定位仍是「贴脸前的一脚刹车」，damageMul 保持 0.9。
      // value = 定身时长。控制时长**不参与**升级/进化的 ×1.3 / ×1.5 / ×1.2：
      // 那是给伤害、范围、间隔的缩放，套到控制上会让满级定身十几秒。
      damageMul: 0.9, range: 220, value: 1.6, valueScale: 'fixed',
      valueLabel: '定身时长（秒）',
      desc: '荆棘破土，范围内敌人定身1.6秒并造成低伤害',
    } },
  },
  // 土行：阻挡墙
  {
    id: 'spell_earth', name: '厚土壁垒', desc: '周期性在周围生成土墙，阻挡敌人和投射物',
    rarity: 'epic', maxStacks: 4,
    effect: { unlockSpell: {
      id: 'earth', element: 'earth', name: '厚土壁垒',
      trigger: 'auto', interval: 6, type: 'wall',
      range: 100, duration: 3.3, damageMul: 1.2,
      desc: '周期性在周围生成土墙，阻挡敌人和投射物',
    } },
  },
];

/**
 * 巨门化暗的固定伤害项：每层 125（`125 × 层数`，不再追加面板倍率伤害）。
 *
 * 定义在这里是为了让**卡面文案与数据字段同源** —— 以前 90 同时出现在
 * 描述字符串和伤害公式的 `case 'shop_earth2'` 里，改一个忘一个；
 * 现在 125 只出现在本常量和 `flatDamagePerStack` 字段。
 */
const DARK_DOOR_FLAT_PER_STACK = 125;

/** 商店专属五行法术（用击杀数购买，更强力） */
export const SHOP_SPELL_POOL: Upgrade[] = [
  // 金：杀伐之斧 - 近战慢挥砍，范围高伤
  {
    id: 'shop_metal', name: '杀伐之斧', desc: '金行：近战挥砍，范围高伤',
    rarity: 'epic', maxStacks: 8,
    effect: { unlockSpell: {
      id: 'shop_metal', element: 'metal', name: '杀伐之斧',
      trigger: 'auto', interval: 3, type: 'melee',  // 初始冷却 3 秒（原 2.4）
      range: 103.5, damageMul: 4.0,  // 范围+15%（原90→103.5）
      desc: '挥砍对较近范围内敌人造成高额伤害；进化后击杀溢出伤害可溅射',
    } },
  },
  // 木：草根汲取 - 周围持续伤害+回血
  {
    id: 'shop_wood', name: '草根汲取', desc: '落下草藤造成伤害并吸血',
    rarity: 'epic', maxStacks: 8,
    effect: { unlockSpell: {
      id: 'shop_wood', element: 'wood', name: '草根汲取',
      trigger: 'auto', interval: 8, type: 'drain',
      // damageMul = 每秒伤害系数；value = 吸血系数（按实际造成的伤害回血）
      range: 130, damageMul: 0.8, value: 0.18, duration: 6,
      valueLabel: '吸血（按伤害的）', valuePercent: true,
      desc: '落下草藤，持续造成伤害并吸血（每秒吸血恢复上限 = 堆叠次数 × 20 生命）；进化后在区域内获得闪避',
    } },
  },
  // 水：定身寒针 - 发射冰针定身
  {
    id: 'shop_water', name: '定身寒针', desc: '水行：发射穿透冰针，命中定身',
    rarity: 'epic', maxStacks: 8,
    effect: { unlockSpell: {
      id: 'shop_water', element: 'water', name: '定身寒针',
      trigger: 'auto', interval: 2.5, type: 'freeze',
      // value = 定身时长：配置 1.5 就固定 1.5，不随等级膨胀
      damageMul: 2.0, value: 1.5, valueScale: 'fixed',
      valueLabel: '定身时长（秒）',
      desc: '4方向发射冰针，造成中等伤害和定身1.5秒；进化后8方向发射并且对已定身目标有追伤',
    } },
  },
  // 火：火焰漩涡 - 火球爆炸生成持续漩涡
  {
    id: 'shop_fire', name: '火焰漩涡', desc: '火行：火球爆炸生成持续漩涡',
    rarity: 'epic', maxStacks: 8,
    effect: { unlockSpell: {
      id: 'shop_fire', element: 'fire', name: '火焰漩涡',
      trigger: 'auto', interval: 6, type: 'vortex',
      range: 135, damageMul: 2.8, duration: 3,  // 初始range 135（175 → 135，配合牵引增强）
      desc: '发射火球，爆炸生成火焰漩涡；进化后漩涡内敌人被攻击时暴击率 +30%（多个漩涡不叠加）',
    } },
  },
  // 金：千机飞刃 - 多点齐射。
  // 数量**每 2 层 +1 枚**：基础 3 枚，Lv.3 / Lv.5 / Lv.7 各多一枚（满 8 层 = 6 枚）。
  // 每层 +1 会让它在 8 层时变成 10 枚 × 1.5 倍，单卡就能顶掉整条金行主线；
  // 因此 `valueScale: 'fixed'` —— 数量型参数不参与叠加的 ×1.3（否则会跳着涨，
  // 面板也说不清「升一级多几枚」）。目标不足时剩下的飞刃全部压给最近那名，
  // 见 `SpellRuntime.planVolleyShots`。
  {
    id: 'shop_metal2', name: '千机飞刃', desc: '金行：瞄准敌人发射3枚飞刃',
    rarity: 'epic', maxStacks: 8,
    effect: { unlockSpell: {
      id: 'shop_metal2', element: 'metal', name: '千机飞刃',
      trigger: 'auto', interval: 3.5, type: 'volley',
      damageMul: 1.5, value: 3, valueScale: 'fixed',
      valueLabel: '飞刃数量（枚）',
      desc: '射出数枚中低伤害飞刃（初始3，每 2 级 +1）；进化后无视防御和部分减伤',
    } },
  },
  // 土：坚震甲胄 - 护盾抵消伤害+反弹
  {
    id: 'shop_earth', name: '坚震甲胄', desc: '土行：生成护盾，抵消伤害并反弹',
    rarity: 'epic', maxStacks: 8,
    effect: { unlockSpell: {
      id: 'shop_earth', element: 'earth', name: '坚震甲胄',
      trigger: 'auto', interval: 12, type: 'shield',
      damageKind: 'shield',
      value: 0.2, duration: 5,
      valueLabel: '护盾（占最大生命）', valuePercent: true,
      desc: '生成最大生命 20% 的护盾，抵消伤害并反弹（护盾上限为最大生命 120%），破碎后 5 秒恢复；进化后护盾获得额外防御和减伤',
    } },
  },
  // 土：巨门化暗 - 标记最近敌人，1 秒后只造成 125×层数的固定伤害。
  // damageMul 必须显式为 0：getSpellDamage 的缺省倍率是 1，删字段会误带回一份面板伤害。
  // 固定项写在 `flatDamagePerStack` 上，公式里不再按 id 判。
  {
    id: 'shop_earth2', name: '巨门化暗', desc: `土行：${DARK_DOOR_FLAT_PER_STACK}×层数伤害，无视末法魔化`,
    rarity: 'epic', maxStacks: 8,
    effect: { unlockSpell: {
      id: 'shop_earth2', element: 'earth', name: '巨门化暗',
      trigger: 'auto', interval: 4, type: 'mark',
      range: 250, damageMul: 0, flatDamagePerStack: DARK_DOOR_FLAT_PER_STACK,
      desc: `化气为暗，对最近敌人造成 ${DARK_DOOR_FLAT_PER_STACK}×层数伤害（无视末法魔化）；进化后击杀非首领单位、击中首领时获得魔免`,
    } },
  },
  // ===== 差异化机制批次（设计文档第一期 B3 / A2 / A4）=====
  // 金：罡气反震 —— 打破「全部法术都是 auto 计时器」这个最大公约数：
  // 它不是周期施法，而是玩家**受伤**才触发，且落点取攻击者位置而不是自身。
  // interval 只用于推算内置冷却（getTriggerCooldown → 1.5 s），不驱动施法。
  {
    id: 'shop_metal3', name: '罡气反震', desc: '金行：受击时向攻击者反震',
    rarity: 'epic', maxStacks: 8,
    effect: { unlockSpell: {
      id: 'shop_metal3', element: 'metal', name: '罡气反震',
      trigger: 'onDamaged', interval: 3, type: 'counter',
      range: 200, damageMul: 3.0,
      // 成长：普通叠加 damageMul ×1.3、interval ×0.9（内置冷却 getTriggerCooldown = clamp(interval×0.5, 0.2, 1.5)），
      // 第 5 层进化 damageMul ×2、interval ×0.8；第 6～8 层 damageMul 再 ×1.2。
      desc: '受击向攻击方向反震（基础内置冷却 1.5 秒，叠加缩短），造成 3 倍基础伤害 + 自身已损失生命 60% 的额外伤害（叠加提升伤害）；进化后每损失 5% 最大生命额外反击一次（单次受伤最多 3 次），并对命中敌人附加其当前生命 20% 的金行伤害',
    } },
  },
  // 土：化镜为刃 —— 打破「结算动词只有伤害 / 控制」这个公约数：
  // 它不免疫伤害（只是**减半**），也不加减速，而是把敌方弹体**变成己方弹体**反向飞回。
  // 早期版本让偏转连带全额免伤，结果它同时是减伤与输出，等于一个加强版护盾 ——
  // 「结算动词被替换」这件事只有在这一发「仍然疼、但没那么疼」时才成立。
  // passive：不进 auto 计时器，也不被战斗事件唤起，由场景在弹体命中玩家时查询。
  {
    id: 'shop_earth3', name: '化镜为刃', desc: '土行：弹体命中时减伤并化为己方飞剑反打',
    rarity: 'epic', maxStacks: 8,
    effect: { unlockSpell: {
      id: 'shop_earth3', element: 'earth', name: '化镜为刃',
      trigger: 'passive', interval: 3, type: 'deflect',
      // 反弹飞剑 = 2.6 + (层数−1) × 1.2；每层增量写在数据字段上，公式里不按 id 判
      damageMul: 2.6, damageMulPerStack: MIRROR_BLADE.stackDamageBonus,
      desc: '敌方弹体命中时本次伤害减半，然后反弹为己方飞剑；进化后免疫触发时的伤害并返回3把飞剑',
    } },
  },
  // 火：焚血符 —— 打破「法术不花资源」这个公约数：
  // 施法先扣自己的血，击杀再把血赚回来。hpCostRatio 是「当前生命」的比例，
  // 所以越残血代价越小、收益占比越高，天然形成「搏命」的决策曲线。
  // 伤害 = **1.5 倍基础 + 本次实际自损的生命**：烧掉多少就打出去多少，
  // 让「血条」直接成为伤害资源（不再是「扣一点血换一发固定伤害」）。
  {
    id: 'shop_fire3', name: '焚血符', desc: '火行：燃血成符，造成全场伤害',
    rarity: 'epic', maxStacks: 8,
    effect: { unlockSpell: {
      id: 'shop_fire3', element: 'fire', name: '焚血符',
      trigger: 'auto', interval: 8, type: 'sacrifice',
      range: 9999,  // 全屏：战场 2880×1620，取一个远大于对角线的半径
      damageMul: 1.5, hpCostRatio: SACRIFICE_HP_COST_RATIO, healOnKillRatio: 0.0075,
      desc: `每8秒燃血成符，消耗当前生命${SACRIFICE_HP_COST_RATIO * 100}%，对全场敌人造成1.5倍火行伤害+本次消耗的生命；每击杀1名敌人回复0.75%最大生命；进化后造成的伤害可获得护盾`,
    } },
  },
  // 木：引雷印 —— 不是新的伤害圈，而是给**现有伤害装引信**：
  // 任意法术命中叠 1 层，1.4 秒后按层数引爆，并向 325 px 内 1 名敌人传导 1 层
  // （目标身上已有引雷印时同样接收：叠一层 + 刷新计时）。
  // 它重新排序了「高频小伤害」与「大范围」两类法术的价值：前者能快速叠满 6 层，
  // 后者能一次给一群敌人各挂 1 层。passive：不进计时器，只在命中点被查询。
  //
  // 属性是**木**（id 仍叫 shop_metal4：事件名 / 存档 / 场景分支都不依赖显示名与五行，
  // 改 id 只会让旧存档里的层数认不出来）。木行意味着引爆吃 木克土 ×2 / 被金克 ×0.5，
  // 雷色因此从亮黄（玩家放电主色）换成青碧，见 COLORS.JADE_LIGHTNING。
  //
  // 不设 interval：引爆倒计时由 MarkSystem 的 MARK_TUNING.thunderDuration 统一管，
  // 若写在这里会被叠加逻辑的 ×0.85 改小，面板与实际就会脱钩。
  {
    id: 'shop_metal4', name: '引雷印', desc: '木行：法术命中叠层，延迟引爆并传导',
    rarity: 'epic', maxStacks: 8,
    effect: { unlockSpell: {
      id: 'shop_metal4', element: 'wood', name: '引雷印',
      trigger: 'passive', type: 'thunderMark',
      // 每层引爆倍率（× 玩家基础伤害）。1 级基础 0.4；叠层与进化会改写 damageMul，
      // 因此实际倍率必须读当前法术实例，不能用 0.4 × 层数直接推算。
      // 进化还额外打开「普通攻击也叠层」，且普攻叠层**不刷新**引爆倒计时。
      // 0.8 → 0.5 → 0.4：引雷印在伤害统计里长期占比过高（定时引爆 + 死亡殉爆 + 传导三条链
      // 同时在跑），把单体倍率压回 0.4、殉爆另压到 0.3。
      damageMul: 0.4,
      desc: '任意法术命中叠1层引雷（上限6），1.4秒后按层数引爆并传导给附近1名敌人；进化后普攻可叠层，上限15层',
    } },
  },
  // ===== 差异化机制批次 · 第三期（设计文档 A5 / A3 / B5 / C3）=====
  // 水：残影寒潭 —— 节奏由**走位**切换，interval 不参与（所以是 passive）。
  // 移动铺冰面（只减速，融化时按敌人已损失生命值结算一次水行伤害）把跑位变成地图控制；
  // 静止获得护命（实际单次受伤超过当前生命 60% 时按 60% + 层数×4% 抵消），站桩换生存；
  // 进化后无需静止，护命常驻。无基础伤害（damageKind: special，不走 damageMul）。
  {
    id: 'shop_water3', name: '残影寒潭', desc: '水行：静则护命，动则斩敌。',
    rarity: 'epic', maxStacks: 8,
    effect: { unlockSpell: {
      id: 'shop_water3', element: 'water', name: '残影寒潭',
      trigger: 'passive', type: 'frostTrail',
      // 实际判定半径与融化系数在 SpellConstants.FROST_TRAIL 里；这里给图鉴/面板用同一来源
      range: FROST_TRAIL.patchRadius,
      damageKind: 'special',
      damageLabel: '按敌人已损失生命结算水行伤害',
      desc: '移动时留下冰面，冰爆按敌人已损失生命值造成一次水行伤害；静止时获得护命：单次实际受伤超过当前生命60%时，抵消60%+层数×4%；进化后无需静止常驻护命',
    } },
  },
  // 火：回旋炎波 —— 打破「穿透 = 一次打穿多个」这个唯一的弹道成长方式：
  // 同一发弹体撞墙 / 撞敌人各反弹一次，基础 3 次，**每叠加 1 层 +1 次**，
  // 因此能**在不同时刻重复命中同一目标**。
  // 对单体的总伤害远高于面板，代价是打不满站桩靶（弹体会飞走）。
  //
  // 属性是**火**（初版是金行的「回旋飞剑」，改五行时一并改名；id 保留 shop_metal5）：
  // 机制的读感是「一团烧着的炎波来回碾」，不是「一柄冷兵器的弹跳」——
  // 冰霜 / 剑气型弹体已经在 千机飞刃 / 定身寒针 / 庚金剑气 里各有一套，
  // 火行此前只有「范围爆发」一种形状，缺少一个能持续压着单体的东西。
  {
    id: 'shop_metal5', name: '回旋炎波', desc: '火行：炎波回旋反弹，每叠加1层反弹次数+1',
    rarity: 'epic', maxStacks: 8,
    effect: { unlockSpell: {
      id: 'shop_metal5', element: 'fire', name: '回旋炎波',
      trigger: 'auto', interval: 2.2, type: 'bounce',
      damageMul: 1.6,
      desc: '每2.2秒掷出回旋炎波，撞墙或敌人反弹（每升级一次+1）；进化后玩家触碰也可反弹，且每次反弹增加伤害',
    } },
  },
  // 木：剑灵随行 —— 打破「层数只加数值」这个公约数：
  // 叠层只增加剑灵数量（1 级 2 柄，每 2 级 +1，上限 5），单发伤害不变。成长方向从「更高的数字」
  // 换成「更多的输出点」，与「千机飞刃」的多目标点射区分开：
  // 飞刃是每次施法摊开，剑灵是**常驻**地持续开火。
  //
  // 属性是**木**（id 保留 shop_metal6）：与引雷印同一个理由 —— 这批改的是
  // 「商店池的五行分布」（金过多、木/火偏少），id 与事件名不该跟着漂。
  {
    id: 'shop_metal6', name: '剑灵随行', desc: '木行：召唤剑灵随行，自动索敌',
    rarity: 'epic', maxStacks: 8,
    effect: { unlockSpell: {
      id: 'shop_metal6', element: 'wood', name: '剑灵随行',
      // 间隔即「补员 / 刷新」节奏，寿命是另一个数（`SWORD_SPIRIT.duration = 30`）：
      // 30 > 12 意味着进化后每轮都是满员，间隔只决定「献祭掉的那只多久补回来」。
      trigger: 'auto', interval: SWORD_SPIRIT.summonInterval, type: 'summon',
      damageMul: 0.85,
      desc: '召唤剑灵随行，自动向附近敌人发射飞剑；1级2柄、每2级+1柄，上限5；进化后低血量时自动献祭剑灵回血',
    } },
  },
  // 水：沧溟引潮 —— 机制格子是「牵引」，DPS 只是附带代价。
  // 早期版本写成「零伤害」，但 getSpellDamage 对没有 damageMul 的法术会退回
  // `stats.damage × 1`，属性面板因此显示 20 点伤害，与卡面「零伤害」直接打架。
  // 现在把这份「面板上本来就在的伤害」坐实：damageMul = 每秒 0.5 系数，
  // 与 drain 同口径（damageMul 即每秒倍率），文案、面板、实际结算三者对齐。
  // 场域按 0.2s tick 结算且不挂五行印记 —— 5 Hz 挂印记会让玩家白嫖满屏反应。
  // 净化是**基础机制**（1 层 3.3 秒、每层 −0.4 秒）；进化换成落地时按人数爆发。
  {
    id: 'shop_water4', name: '沧溟引潮', desc: '水行：牵引敌人聚成一团附带低伤害，在场内净化负面状态',
    rarity: 'epic', maxStacks: 8,
    effect: { unlockSpell: {
      id: 'shop_water4', element: 'water', name: '沧溟引潮',
      trigger: 'auto', interval: 7, type: 'pullField',
      // 每秒伤害系数（× 玩家基础伤害），不是单次命中伤害
      damageMul: 0.5,
      desc: '在最近敌群处生成水阵，把敌人拉向场心并造成低伤害（造成伤害时施加重伤 4 秒）；'
        + '玩家在水阵内每 3.3 秒驱散一层减益，每升1级减少0.4秒；'
        + '进化后按范围内敌人数量造成高额伤害',
    } },
  },
];

/** 玩家运行时属性（受升级影响） */
export interface PlayerStats {
  damage: number;
  /** 普攻雷弹独立倍率（升级卡提供，初始 1） */
  basicAttackDamageMul: number;
  attackSpeed: number;     // 每秒攻击次数
  moveSpeed: number;
  maxHp: number;
  auraRange: number;
  auraDamage: number;
  pickupRange: number;
  xpMul: number;
  /** 暴击率（基础 5% + 法宝加成，见 systems/CritSystem.ts） */
  critChance: number;
  hpRegen: number;
  projectileCount: number;
  pierce: number;
  hasChain: boolean;
  hasStorm: boolean;
  hasShield: boolean;
  /** 五行减伤率（乘算叠加：1-(1-A)*(1-B)...） */
  elementReduction: number;
  /**
   * 状态抗性：施加到玩家身上的**所有 debuff 时长**按 `1 - 抗性` 缩短。
   * 只缩短时长，不降层数、不降强度 —— 与「魔免（不受新 debuff）」是两回事。
   */
  statusResistance: number;
  /**
   * 状态抗性里**由升级卡提供**的那一份（乘算累积，0.12 一张 / 最多四张）。
   * 与法宝来源分开存：`statusResistance` 是给玩法读的总值，
   * 每次重算法宝属性都会把总值重写一遍，升级那份必须留在自己的账上。
   */
  upgradeStatusResistance: number;
  /** 防御加成（升级提供） */
  defenseAdd: number;
  /**
   * 背水一战累计的固定基础伤害（层数 × 35）。
   * 只是「账」，是否生效看 `desperateDamage`。
   */
  desperateDamageAdd: number;
  /**
   * 背水一战当前生效值：血量 < 50% 时 = `desperateDamageAdd`，否则 0。
   * 由 `GameScene` 每帧同步（血量在 Player 实体上，公式拿不到），
   * 伤害公式只读这一个字段，避免面板与实际结算各算一套。
   */
  desperateDamage: number;
  /** 已解锁的五行法术列表 */
  spells: SpellDef[];
  /** 各法术叠加次数（用于增强） */
  spellStacks: Record<string, number>;
  /** 已获得法宝列表（背包） */
  treasures: import('./TreasureSystem').Treasure[];
  /** 装备中的法宝（最多5个） */
  equippedTreasures: (import('./TreasureSystem').Treasure | null)[];
  /** 已获得的先天灵宝 ID 列表 */
  spiritTreasures: string[];
  /** 业值（用于兑换先天灵宝） */
  karma: number;
}

/** 初始属性 */
export function createInitialStats(): PlayerStats {
  return {
    damage: 23,           // 18 → 23（2026-11-30 初始伤害 +5）
    basicAttackDamageMul: 1,
    attackSpeed: 1.5,
    moveSpeed: 165,       // 150 → 165（走位余量，贴身战更从容）
    maxHp: 325,           // 275 → 325（2026-11-30 初始生命 +50；此前 200→275）
    auraRange: 80,
    auraDamage: 5,
    pickupRange: 312,     // 240 → 312（2026-11-30 初始吸附半径 +30%；更早 140→240）
    xpMul: 1.0,
    critChance: BASE_CRIT_CHANCE,
    hpRegen: 5.0,         // 3.0 → 5.0（基础回血上调：前期站桩容错）
    projectileCount: 1,
    pierce: 0,
    hasChain: false,
    hasStorm: false,
    hasShield: false,
    elementReduction: 0,
    statusResistance: 0,
    upgradeStatusResistance: 0,
    defenseAdd: 1,        // 初始防御 +1
    desperateDamageAdd: 0,
    desperateDamage: 0,
    spells: [],
    spellStacks: {},
    treasures: [],
    equippedTreasures: [null, null, null, null, null],
    spiritTreasures: [],
    karma: 0,
  };
}

/**
 * 按 `value` 的语义方向缩放法术数值。
 * 'up'（默认）：数值越大越强，乘倍率；'down'：数值越小越强，除倍率。
 * 减速倍率与引爆延迟属于后者 —— 乘倍率会让高层数的控制反而变弱。
 */
function scaleSpellValue(spell: SpellDef, factor: number): void {
  if (spell.value === undefined) return;
  // 'fixed'：数量型参数不参与叠加（枚数由「基础 + 层数」单独算）
  if (spell.valueScale === 'fixed') return;
  spell.value = spell.valueScale === 'down' ? spell.value / factor : spell.value * factor;
}

/** 应用升级到属性 */
export function applyUpgrade(stats: PlayerStats, upgrade: Upgrade): void {
  const e = upgrade.effect;
  if (e.damageMul) stats.damage *= e.damageMul;
  if (e.basicAttackDamageMul) stats.basicAttackDamageMul *= e.basicAttackDamageMul;
  if (e.attackSpeedMul) stats.attackSpeed *= e.attackSpeedMul;
  if (e.moveSpeedMul) stats.moveSpeed *= e.moveSpeedMul;
  if (e.moveSpeedAdd) stats.moveSpeed += e.moveSpeedAdd;
  if (e.maxHpAdd) stats.maxHp += e.maxHpAdd;
  if (e.auraRangeMul) stats.auraRange *= e.auraRangeMul;
  if (e.pickupRangeMul) stats.pickupRange *= e.pickupRangeMul;
  if (e.xpMul) stats.xpMul *= e.xpMul;
  if (e.hpRegenAdd) stats.hpRegen += e.hpRegenAdd;
  if (e.projectileAdd) stats.projectileCount += e.projectileAdd;
  if (e.pierceAdd) stats.pierce += e.pierceAdd;
  if (e.unlock === 'chain') stats.hasChain = true;
  if (e.unlock === 'storm') stats.hasStorm = true;
  if (e.unlock === 'shield') stats.hasShield = true;
  // 五行减伤（乘算叠加：1-(1-A)*(1-B)...）
  if (e.elementReductionAdd) {
    stats.elementReduction = 1 - (1 - stats.elementReduction) * (1 - e.elementReductionAdd);
  }
  // 防御加成
  if (e.defenseAdd) stats.defenseAdd += e.defenseAdd;
  // 背水一战：只累积「账」，生效值由 GameScene 按血量每帧写 desperateDamage
  if (e.desperateFlatPerStack) stats.desperateDamageAdd += e.desperateFlatPerStack;
  // 状态抗性（乘算）。这里只累积**升级来源**那一份，法宝那份由
  // GameScene.applyTreasurePassiveStats 汇总，两边最后合成一次 ——
  // 如果这里直接写 stats.statusResistance，会被法宝重算整个覆盖掉。
  if (e.statusResistanceAdd) {
    stats.upgradeStatusResistance = 1 - (1 - stats.upgradeStatusResistance) * (1 - e.statusResistanceAdd);
  }
  // 五行法术解锁/强化
  if (e.unlockSpell) {
    const spell = e.unlockSpell;
    const existing = stats.spells.find(s => s.id === spell.id);
    if (!existing) {
      // 首次解锁：复制一份（避免修改池中原始对象）
      stats.spells.push({ ...spell });
      stats.spellStacks[spell.id] = 1;
    } else {
      // 已有：叠加增强
      const stacks = (stats.spellStacks[spell.id] ?? 1) + 1;
      stats.spellStacks[spell.id] = stacks;
      // 进化判定：5次后进化为彩色技能（机制 + 数值同时抬一档）
      if (stacks === 5 && !existing.evolved) {
        existing.evolved = true;
        // 进化数值（第13轮削弱）：伤害 ×2、范围 ×1.2、value ×1.5、
        // 间隔 ×0.8）、持续 ×1.3。
        // 原先 ×3 / ×1.3 / ×2 / 减半 / ×1.5 叠上新增机制后过强。
        if (existing.damageMul) existing.damageMul *= 2;
        if (existing.range) existing.range *= 1.2;
        scaleSpellValue(existing, 1.5);
        if (existing.interval) existing.interval = Math.max(0.5, existing.interval * 0.8);
        if (existing.duration) existing.duration *= 1.3;
      } else if (stacks > 5) {
        // 进化后继续叠加（小幅增长）
        if (existing.damageMul) existing.damageMul *= 1.2;
        if (existing.range) existing.range *= 1.1;
        scaleSpellValue(existing, 1.2);
      } else {
        // 普通叠加：伤害×1.3，范围×1.1
        if (existing.damageMul) existing.damageMul *= 1.3;
        if (existing.range) existing.range *= 1.1;
        scaleSpellValue(existing, 1.3);
        if (existing.interval) existing.interval = Math.max(1, existing.interval * 0.9);
      }
    }
  }
}

/**
 * 计算法术单次命中的伤害（不含五行相克倍率）。
 *
 * 与 `Player.castSpell` 共用同一函数：面板显示与实际伤害不会因两处公式而漂移。
 *
 * 全部法术走**同一条**公式，特例来自数据字段而不是 `switch (spell.id)`：
 * ```text
 * (stats.damage × (damageMul + (层数−1) × damageMulPerStack) + flatDamagePerStack × 层数) × 法宝增伤
 * ```
 * - `damageMulPerStack`：每额外一层追加的系数（化镜为刃 1.2）；
 * - `flatDamagePerStack`：每层固定伤害（巨门化暗 125）；
 * - `damageKind !== 'damage'`：治疗 / 护盾类不造成伤害，返回 null。
 *
 * 整条乘法宝增伤是有意为之：只乘倍率那半会让固定项相对缩水，
 * 同一个法术的两半裂成两套成长曲线。
 *
 * @returns null 表示该法术不造成伤害（治疗 / 护盾类）
 */
export function getSpellDamage(spell: SpellDef, stats: PlayerStats): number | null {
  if ((spell.damageKind ?? 'damage') !== 'damage') return null;
  const treasureBonus = getTreasureSpellBonus(stats.equippedTreasures, spell.element);
  // 灵宝（斩阎罗）+20% 与法宝加成**乘算**：与「所有法术伤害」的描述同口径，
  // 面板（UIScene 读 getSpellDamage）与实战因此不可能各算一套
  const spiritBonus = getSpiritTreasurePassive(stats.spiritTreasures).spellDamageMul;
  const stacks = Math.max(1, Math.floor(stats.spellStacks[spell.id] ?? 1));
  const mul = (spell.damageMul ?? 1) + (stacks - 1) * (spell.damageMulPerStack ?? 0);
  const flat = (spell.flatDamagePerStack ?? 0) * stacks;
  // 背水一战提供的基础伤害也并入法术基础伤害，与倍率、固定项一起乘法宝 / 灵宝增伤；
  // 不能像普攻那样放在乘法之外，否则「法术伤害 +X%」对它完全不生效。
  return (stats.damage * mul + flat + stats.desperateDamage)
    * treasureBonus.damageMul * spiritBonus;
}

/**
 * 法术实际作用范围（像素），包含法宝的范围倍率。
 *
 * 自动施法的范围判断与 planSpell 落地必须共用这一处，避免「看见在范围内却仍挥空」。
 */
export function getSpellRange(spell: SpellDef, stats: PlayerStats): number {
  const bonus = getTreasureSpellBonus(stats.equippedTreasures, spell.element);
  return (spell.range ?? 1) * bonus.rangeMul;
}

/**
 * 法术实际触发间隔（秒）。
 *
 * 法宝描述里的「频率 +X%」统一落到这里：间隔 = 基础间隔 / 频率倍率。
 * 主线 Player 与竞技场 ArenaPlayer 共用，避免一边生效一边不生效。
 *
 * **例外：进化后的剑灵随行锁死 12 秒**（`SWORD_SPIRIT.summonInterval`）。
 * 它是「重生 CD」而不是「输出频率」—— 剑灵本身的射速由
 * `SWORD_SPIRIT.fireInterval` 决定，与这条完全无关。让施法间隔吃冷却缩减，
 * 等于每隔几秒把 5 只剑灵全部补满：数量上限和「献祭一只」的代价
 * 都会被「永不掉员」盖过去。
 */
export function getSpellInterval(spell: SpellDef, stats: PlayerStats): number {
  if (spell.type === 'summon' && spell.evolved) return SWORD_SPIRIT.summonInterval;
  const bonus = getTreasureSpellBonus(stats.equippedTreasures, spell.element);
  return Math.max(0.5, (spell.interval ?? 3) / Math.max(0.01, bonus.speedMul));
}

/**
 * 治疗类法术的实际治疗量。
 *
 * 与 `getSpellDamage` 同口径：法术的 value 吃法宝的木行 / 全局法术伤害加成。
 * 属性面板显示的治疗值与实际施法都走这里，避免「面板写 30、实际回 36」的脱节。
 */
export function getSpellHeal(spell: SpellDef, stats: PlayerStats): number {
  const bonus = getTreasureSpellBonus(stats.equippedTreasures, spell.element);
  return (spell.value ?? 30) * bonus.damageMul;
}

/**
 * 反查某个法术对应的升级条目。
 *
 * `SpellDef` 只存战斗参数，`maxStacks` / 卡面文案都挂在 `Upgrade` 上 ——
 * 商店池与普通升级池共用这一张反查表，UI 不要自己拼第三份。
 */
export function findSpellUpgrade(spellId: string): Upgrade | undefined {
  for (const pool of [UPGRADE_POOL, SHOP_SPELL_POOL]) {
    for (const u of pool) {
      if (u.effect.unlockSpell?.id === spellId) return u;
    }
  }
  return undefined;
}

/** 按法术 id 反查五行属性（伤害统计明细着色用；查不到落 'none'） */
export function spellElementOf(spellId: string): Element {
  return findSpellUpgrade(spellId)?.effect.unlockSpell?.element ?? 'none';
}

/**
 * 法术的堆叠上限（`spellStacks` 的封顶值）。
 *
 * 面板要显示 `Lv.3 / 4`，但 `spellStacks` 按**法术 id** 存、上限却写在
 * `Upgrade.maxStacks` 上 —— 在这里做一次反查，别让 UI 自己拼第三张表。
 * 找不到时返回 0（表示「无上限 / 非法术」，显示端回落到不带上限）。
 */
export function spellStackCap(spellId: string): number {
  return findSpellUpgrade(spellId)?.maxStacks ?? 0;
}

/** 蓝色坊市升阶的业值步长：每一级 15 业 */
export const SPELL_UPGRADE_KARMA_STEP = 15;
/** 4 → 5 是进化，额外收的业值 */
export const SPELL_UPGRADE_EVOLVE_KARMA = 50;
/** 蓝色坊市升阶统一加收的基础业值 */
export const SPELL_UPGRADE_KARMA_BASE = 10;

/**
 * 蓝色坊市里「把法术从 `fromLevel` 升到 `fromLevel + 1`」的业值消耗。
 *
 * 1→2 = 25、2→3 = 40、3→4 = 55、5→6 = 85……
 * 4→5 是进化档，额外 +50，所以是 60 + 50 + 10 = 120。
 * 只认「当前等级」，不读 `spellStacks` —— 面板显示与实际扣费必须共用这一处。
 */
export function spellUpgradeCost(fromLevel: number): number {
  if (fromLevel < 1) return 0;
  return fromLevel * SPELL_UPGRADE_KARMA_STEP
    + (fromLevel === 4 ? SPELL_UPGRADE_EVOLVE_KARMA : 0)
    + SPELL_UPGRADE_KARMA_BASE;
}

/** 随机抽取 N 个升级（考虑稀有度和叠加次数） */
export function rollUpgrades(taken: Record<string, number>, count: number): Upgrade[] {
  // 过滤掉已满叠加次数的
  const available = UPGRADE_POOL.filter(u => {
    const takenCount = taken[u.id] ?? 0;
    return u.maxStacks === 0 || takenCount < u.maxStacks;
  });
  // 按稀有度加权
  const weighted: Upgrade[] = [];
  for (const u of available) {
    const weight = u.rarity === 'common' ? 10 : u.rarity === 'rare' ? 4 : 1.5;
    for (let i = 0; i < weight; i++) weighted.push(u);
  }
  // 随机抽取不重复
  const result: Upgrade[] = [];
  const used = new Set<string>();
  let attempts = 0;
  while (result.length < count && attempts < 200 && weighted.length > 0) {
    const idx = Math.floor(Math.random() * weighted.length);
    const u = weighted[idx];
    if (!used.has(u.id)) {
      used.add(u.id);
      result.push(u);
    }
    attempts++;
  }
  return result;
}
