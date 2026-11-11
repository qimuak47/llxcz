/**
 * 论星武会配置
 *
 * 商店数据完全复用主线系统：
 *   - 属性升级  → UpgradeSystem.UPGRADE_POOL
 *   - 五行法术  → UpgradeSystem.SHOP_SPELL_POOL
 *   - 法宝      → TreasureSystem.TREASURE_POOL
 * 本文件只保留竞技场独有的波次编排、地图尺寸、定价与灵力规则，
 * 避免与主线重复定义同一份数值。
 */
import { Upgrade, UPGRADE_POOL, SHOP_SPELL_POOL } from './UpgradeSystem';
import { Treasure, TreasureGrade, TREASURE_POOL } from './TreasureSystem';

/** 波次结构：1 场海选混战 + 6 场淘汰单挑 */
export interface ArenaWaveDef {
  name: string;
  type: 'brawl' | 'duel';
  /** 该波敌人数量 */
  enemyCount: number;
}

export const ARENA_WAVES: ArenaWaveDef[] = [
  { name: '海选赛', type: 'brawl', enemyCount: 15 },
  { name: '64强', type: 'duel', enemyCount: 1 },
  { name: '32强', type: 'duel', enemyCount: 1 },
  { name: '16强', type: 'duel', enemyCount: 1 },
  { name: '8强', type: 'duel', enemyCount: 1 },
  { name: '半决赛', type: 'duel', enemyCount: 1 },
  { name: '总决赛', type: 'duel', enemyCount: 1 },
];

/** 论星武会地图尺寸 */
export const ARENA_W = 1200;
export const ARENA_H = 1200;

// ===== 商店商品（全部复用主线池）=====

/**
 * 竞技场商店的属性类商品：从主线升级池中挑选无解锁副作用的纯属性项。
 * 用法术解锁类条目会引入主线专属的法术系统耦合，故不纳入。
 */
const ARENA_ATTR_UPGRADE_IDS = [
  'dmg1', 'spd1', 'proj1', 'def1', 'aura1', 'hp1', 'regen1', 'move1',
];

/** 属性类商品 */
export const ARENA_SHOP_ATTRS: Upgrade[] = ARENA_ATTR_UPGRADE_IDS
  .map(id => UPGRADE_POOL.find(u => u.id === id))
  .filter((u): u is Upgrade => u !== undefined);

/** 法术类商品（直接复用主线商店法术池） */
export const ARENA_SHOP_SPELLS: Upgrade[] = SHOP_SPELL_POOL;

/**
 * 法宝类商品：只售卖人品与地品。
 * 天品为通关级强度，不应在武会中途买到。
 */
export const ARENA_SHOP_TREASURE_GRADES: TreasureGrade[] = ['human', 'earth'];

export const ARENA_SHOP_TREASURES: Treasure[] = TREASURE_POOL.filter(
  t => ARENA_SHOP_TREASURE_GRADES.includes(t.grade),
);

// ===== 定价（岁铢）=====

/** 竞技场商品定价，集中管理便于调整 */
export const ARENA_PRICE = {
  attr: 60,
  spell: 80,
  treasureHuman: 60,
  treasureEarth: 150,
} as const;

/** 按品级取法宝售价 */
export function treasurePrice(grade: TreasureGrade): number {
  return grade === 'human' ? ARENA_PRICE.treasureHuman : ARENA_PRICE.treasureEarth;
}

// ===== 灵力规则（丽塔的核心放大器）=====

/**
 * 灵力每秒回复量，按其上限的比例计算。
 * 上限越高回复越快，因此丽塔（50）的持续输出显著高于雷决云（10）。
 */
export const ARENA_SPIRIT_REGEN_RATIO = 0.04;

/** 击杀敌人获得的灵力 */
export const ARENA_SPIRIT_PER_KILL = {
  normal: 1,
  elite: 5,
  boss: 20,
} as const;

/** 岁铢击杀奖励（按敌人等级） */
export const ARENA_KARMA_PER_KILL = {
  normal: 25,
  elite: 100,
  boss: 1000,
} as const;
