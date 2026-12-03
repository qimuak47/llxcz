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
  /** 到手即生效的常驻属性（不需要操作） */
  passive?: { maxHp?: number };
}

/** 不顾破法之责的自动驱散间隔（秒） */
export const BU_GU_PO_FA_CLEANSE_INTERVAL = 3;
/**
 * 缚苍龙金索扫击的伤害系数（× 玩家基础伤害）。
 * v1.1.3：45 → 31.5（-30%）；v1.1.4 再压到 20 —— 它是「抵消投射物 + 减疗」
 * 的功能型灵宝，不该同时兼任最高单次伤害来源。
 */
export const FU_CANG_LONG_DAMAGE_MUL = 20;
/** 不顾破法之责的被动生命上限加成 */
export const BU_GU_PO_FA_BONUS_HP = 200;

/** 先天灵宝池 */
export const SPIRIT_TREASURE_POOL: SpiritTreasure[] = [
  {
    id: 'zhan_yan_luo',
    name: '斩阎罗',
    desc: '老雷头最爱の宝刀，劈砍减少敌人10%hp上限，并造成高额伤害',
    price: 200,
  },
  {
    id: 'bu_gu_po_fa',
    name: '不顾破法之责',
    desc: `老雷在木星买的神秘短棍，每 ${BU_GU_PO_FA_CLEANSE_INTERVAL} 秒自动驱散自身 debuff，生命上限 +${BU_GU_PO_FA_BONUS_HP}`,
    price: 250,
    passive: { maxHp: BU_GU_PO_FA_BONUS_HP },
  },
  {
    id: 'fu_cang_long',
    name: '缚苍龙',
    desc: '神必赤色金索，可以抵消敌人投射物和施加减疗',
    price: 150,
  },
];

/** 法宝熔铸为业的数值 */
export const MELT_VALUES: Record<string, number> = {
  // 凡品是「会碎的消耗品」，熔铸只值 4 业值 —— 它不该成为业值来源，
  // 否则玩家会专门刷凡品来换钱，把「会碎」的风险变成收益。
  mortal: 4,
  human: 10,
  earth: 30,
  heaven: 100,
};

/** 获取灵宝名称 */
export function getSpiritTreasureName(id: SpiritTreasureId): string {
  const t = SPIRIT_TREASURE_POOL.find(t => t.id === id);
  return t ? t.name : '';
}
