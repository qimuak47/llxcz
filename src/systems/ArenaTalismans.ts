/**
 * 论星武会符箓系统 - 消耗品
 * 玩家可使用，可堆叠
 */
import { Element } from './ElementSystem';

export interface ArenaTalismanDef {
  id: string;
  name: string;
  desc: string;
  element: Element;
  /** 效果类型 */
  effectType: 'aoe_fire' | 'single_metal' | 'aoe_water_stun';
  /** 伤害 */
  damage: number;
  /** 范围 */
  range: number;
  /** 减速/定身持续 */
  duration?: number;
  /** 售价 */
  price: number;
  /** 最大堆叠 */
  maxStack: number;
}

/** 符箓池 */
export const ARENA_TALISMANS: ArenaTalismanDef[] = [
  {
    id: 'talisman_baoyan',
    name: '爆炎符',
    desc: '使用后产生火焰爆炸，对周围350范围敌人造成100点火行伤害',
    element: 'fire',
    effectType: 'aoe_fire',
    damage: 100,
    range: 350,
    price: 10,
    maxStack: 9,
  },
  {
    id: 'talisman_zhusi',
    name: '注死符',
    desc: '使用后对最近敌人发射高速白光，造成200点金行伤害',
    element: 'metal',
    effectType: 'single_metal',
    damage: 200,
    range: 9999,
    price: 10,
    maxStack: 9,
  },
  {
    id: 'talisman_dingshen',
    name: '定身符',
    desc: '使用后对周围250范围敌人造成50点水行伤害并定身2秒',
    element: 'water',
    effectType: 'aoe_water_stun',
    damage: 50,
    range: 250,
    duration: 2,
    price: 10,
    maxStack: 9,
  },
];

/** 玩家拥有的符箓（id -> 数量） */
export type TalismanInventory = Record<string, number>;

/** 根据ID获取符箓定义 */
export function getTalisman(id: string): ArenaTalismanDef | undefined {
  return ARENA_TALISMANS.find(t => t.id === id);
}
