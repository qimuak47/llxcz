/**
 * 先天灵宝系统 - 独立模块
 * 获得后自动行动，不需要玩家操作
 */

export type SpiritTreasureId = 'zhan_yan_luo' | 'bu_gu_po_fa' | 'fu_cang_long';

export interface SpiritTreasure {
  id: SpiritTreasureId;
  name: string;
  desc: string;
  price: number;  // 业值
  /**
   * 到手即生效的常驻属性（不需要操作）。
   *
   * 这里只放**纯属性**：买下即进汇总，不需要场景每帧维护。
   * 有行为的灵宝（斩阎罗的劈砍、缚苍龙的抵消投射物）走实体逻辑，不在这里加字段。
   */
  passive?: {
    maxHp?: number;
    /** 法术伤害乘算倍率（1.2 = +20%），与法宝的法术加成乘算叠加 */
    spellDamageMul?: number;
    /** 普攻伤害乘算倍率（1.3 = +30%），与法宝的普攻倍率乘算叠加 */
    basicAttackDamageMul?: number;
    /** 状态抗性（0.2 = +20%），与其他来源**乘算**叠加（`1-(1-a)(1-b)`） */
    statusResistance?: number;
  };
}

/** 不顾破法之责的自动驱散间隔（秒） */
export const BU_GU_PO_FA_CLEANSE_INTERVAL = 3;
/** 斩阎罗的劈砍间隔（秒）。就绪后范围内没有可命中目标时保持就绪，不空劈、不重置冷却 */
export const ZHAN_YAN_LUO_INTERVAL = 4;
/**
 * 斩阎罗的攻击半径（像素）。
 * 待敌判定、实际命中与刀光动画共用这一个值：改半径时月牙刀光、残影、火星按同比例放大，
 * 不会出现「打得远但刀光只到一半」的错位。
 */
export const ZHAN_YAN_LUO_RANGE = 400;
/** 刀光美术的标定半径（刀光素材按 300 半径标定），用于换算放大倍数 */
export const ZHAN_YAN_LUO_ART_BASE_RANGE = 300;
/**
 * 缚苍龙金索扫击的伤害系数（× 玩家基础伤害）。
 * v1.1.3：45 → 31.5（-30%）；v1.1.4 再压到 20 —— 它是「抵消投射物 + 减疗」
 * 的功能型灵宝，不该同时兼任最高单次伤害来源。
 */
export const FU_CANG_LONG_DAMAGE_MUL = 20;
/** 不顾破法之责的被动生命上限加成（2026-12-13：200 → 400） */
export const BU_GU_PO_FA_BONUS_HP = 400;

/** 先天灵宝池 */
export const SPIRIT_TREASURE_POOL: SpiritTreasure[] = [
  {
    id: 'zhan_yan_luo',
    name: '斩阎罗',
    desc: '老雷头最爱の宝刀，劈砍减少敌人 10% 生命上限，并造成高额伤害；所有法术伤害 +20%，普攻伤害 +30%',
    price: 200,
    passive: { spellDamageMul: 1.2, basicAttackDamageMul: 1.3 },
  },
  {
    id: 'bu_gu_po_fa',
    name: '不顾破法之责',
    desc: `老雷在木星买的神秘短棍，每 ${BU_GU_PO_FA_CLEANSE_INTERVAL} 秒自动驱散自身全部减益，生命上限 +${BU_GU_PO_FA_BONUS_HP}`,
    price: 250,
    passive: { maxHp: BU_GU_PO_FA_BONUS_HP },
  },
  {
    id: 'fu_cang_long',
    name: '缚苍龙',
    desc: '神必赤色金索，可以抵消敌人投射物和施加减疗；状态抗性 +20%',
    price: 150,
    passive: { statusResistance: 0.2 },
  },
];

/** 已拥有灵宝提供的常驻属性汇总（纯函数，面板与实战共用这一处） */
export interface SpiritTreasurePassive {
  /** 生命上限（加法，购买时就已写进 `stats.maxHp`，这里只做回显/校验） */
  maxHp: number;
  /** 法术伤害乘算倍率（初始 1） */
  spellDamageMul: number;
  /** 普攻伤害乘算倍率（初始 1） */
  basicAttackDamageMul: number;
  /** 状态抗性（0~1，同源之间也乘算） */
  statusResistance: number;
}

/**
 * 汇总已拥有灵宝的常驻属性。
 *
 * 为什么不把这些值在购买时直接写进 `stats`：
 * 写进去之后就没有「重算」的入口 —— 换装、读档、面板刷新各要记一份，
 * 迟早出现「买了但面板没变」。这里按 id 现算，任何调用方读到的都是同一份。
 */
export function getSpiritTreasurePassive(owned: readonly string[]): SpiritTreasurePassive {
  let maxHp = 0;
  let spellMul = 1;
  let basicMul = 1;
  let resistRemain = 1;
  for (const id of owned) {
    const p = SPIRIT_TREASURE_POOL.find(t => t.id === id)?.passive;
    if (!p) continue;
    if (p.maxHp) maxHp += p.maxHp;
    if (p.spellDamageMul) spellMul *= p.spellDamageMul;
    if (p.basicAttackDamageMul) basicMul *= p.basicAttackDamageMul;
    if (p.statusResistance) resistRemain *= 1 - p.statusResistance;
  }
  return {
    maxHp, spellDamageMul: spellMul, basicAttackDamageMul: basicMul,
    statusResistance: 1 - resistRemain,
  };
}

/** 法宝熔铸为业的数值（按品级的基准价） */
export const MELT_VALUES: Record<string, number> = {
  // 凡品是「会碎的消耗品」，熔铸只值 4 业值 —— 它不该成为业值来源，
  // 否则玩家会专门刷凡品来换钱，把「会碎」的风险变成收益。
  mortal: 4,
  human: 10,
  earth: 30,
  heaven: 100,
};

/**
 * 单件法宝的熔铸价覆盖（按 id，优先于品级基准价）。
 *
 * 加这条的理由：万剑游匣是一次全屏齐射、造化玉碟是无属性全能件、万灵宝匣是合成链
 * 上游的枢纽 —— 三件都比同品级的"普通件"明显更值钱。按品级一刀切（地 30 / 天 100），
 * 玩家会顺手把枢纽件当零钱熔掉，之后再想合成就得重新刷。
 *
 * 2026-12-15 回调：万灵宝匣 40→30、造化玉碟 120→100，与品级基准同值。
 * 两条保留成**显式覆盖**而不是删掉 —— 之后要再单独调这两件枢纽件的价，
 * 直接在这里改数就行，不用回头找品级表。
 */
export const MELT_OVERRIDES: Record<string, number> = {
  e6: 30,   // 万灵宝匣（地品，= 品级基准）
  t8: 150,  // 万剑游匣（天品）
  t6: 100,  // 造化玉碟（天品，= 品级基准）
};

/**
 * 一件法宝能熔出多少业值：先查单件覆盖，再退回品级基准价。
 * 所有熔铸入口（坊市格子 / 坊市结算 / 法宝栏按钮 / 法宝栏结算）都必须走这里，
 * 否则「格子上写 40、真熔完到账 30」这种漂移一定会出现。
 */
export function meltValueOf(t?: { id?: string; grade?: string } | null): number {
  if (!t) return 0;
  const over = t.id ? MELT_OVERRIDES[t.id] : undefined;
  if (typeof over === 'number') return over;
  return MELT_VALUES[t.grade ?? ''] ?? 10;
}

/** 获取灵宝名称 */
export function getSpiritTreasureName(id: SpiritTreasureId): string {
  const t = SPIRIT_TREASURE_POOL.find(t => t.id === id);
  return t ? t.name : '';
}
