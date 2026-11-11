/**
 * 论星武会角色定义
 * 新增角色只需在 ARENA_CHARACTERS 里添加。
 *
 * 初始法宝直接引用 TreasureSystem.TREASURE_POOL 的真实条目，
 * 保证效果与主线一致（此前竞技场自建的"空 effect"法宝实际零加成）。
 */
import { PlayerStats } from './UpgradeSystem';
import { TREASURE_POOL, Treasure } from './TreasureSystem';

import { COLORS } from '../utils/colors';
/** 角色外观类型 */
export type ArenaCharAppearance = 'laolei' | 'leijueyun' | 'lita';

export interface ArenaCharacterDef {
  id: string;
  name: string;
  desc: string;
  /** 创建初始属性 */
  createStats: () => PlayerStats;
  /** 灵力值上限（丽塔的核心放大器） */
  maxSpirit: number;
  /** 角色主题色 */
  color: number;
  /** 外观类型 */
  appearance: ArenaCharAppearance;
  /** 可装备法宝数量 */
  treasureSlots: number;
  /** 基础攻击间隔（秒）。实际间隔 = attackInterval × (初始攻速 / 当前攻速) */
  attackInterval: number;
  /** 攻击方式 */
  attackType: 'punch' | 'water_bubble';
  /** 初始法宝 id 列表（须存在于 TREASURE_POOL） */
  startingTreasures: string[];
  /** 初始符箓（id -> 数量） */
  startingTalismans: Record<string, number>;
}

/**
 * 按 id 取法宝并返回副本。
 * 取不到时抛出明确错误而非静默产出空效果；
 * 返回副本以免运行时改动污染全局法宝池。
 */
function requireTreasure(id: string): Treasure {
  const t = TREASURE_POOL.find(tp => tp.id === id);
  if (!t) throw new Error(`[Arena] 初始法宝不存在于 TREASURE_POOL: ${id}`);
  return { ...t, effect: { ...t.effect } };
}

/**
 * 生成初始属性。
 * 注意：equippedTreasures 的长度由角色 treasureSlots 决定，
 * 此前两个角色各自硬编码 5/10 个 null，与 treasureSlots 字段存在双份事实。
 */
function baseStats(treasureSlots: number, defenseAdd: number, overrides: Partial<PlayerStats>): PlayerStats {
  return {
    damage: 20,
    attackSpeed: 1.5,
    moveSpeed: 150,
    maxHp: 200,
    auraRange: 80,
    auraDamage: 5,
    pickupRange: 240,
    xpMul: 1.0,
    hpRegen: 0.5,
    projectileCount: 1,
    pierce: 0,
    hasChain: false,
    hasStorm: false,
    hasShield: false,
    elementReduction: 0,
    defenseAdd,
    spells: [],
    spellStacks: {},
    treasures: [],
    equippedTreasures: new Array(treasureSlots).fill(null),
    spiritTreasures: [],
    karma: 0,
    ...overrides,
  };
}

/** 雷决云：高伤害低灵力，5 个装备槽 */
const leijueyun: ArenaCharacterDef = {
  id: 'leijueyun',
  name: '雷决云',
  desc: '刚猛武者，伤害惊人',
  maxSpirit: 60,
  color: COLORS.DANGER,
  appearance: 'leijueyun',
  treasureSlots: 5,
  attackInterval: 1.5,
  attackType: 'punch',
  startingTreasures: ['h4', 'h5'],   // 庚金钉（金行频率）、厚土印（土行范围 + 防御）
  startingTalismans: {},
  createStats: () => baseStats(5, 10, {
    damage: 100,
    maxHp: 300,
    moveSpeed: 150,
  }),
};

/** 丽塔：低伤害高灵力，10 个装备槽 */
const lita: ArenaCharacterDef = {
  id: 'lita',
  name: '丽塔',
  desc: '灵力深厚的海獭，装备众多',
  maxSpirit: 100,
  color: COLORS.TEXT_GOLD,
  appearance: 'lita',
  treasureSlots: 10,
  attackInterval: 2,
  attackType: 'water_bubble',
  startingTreasures: ['h2', 'h1'],   // 寒冰玉（水行范围 + 生命）、青木符（木行伤害 + 移速 + 回血）
  startingTalismans: {
    talisman_baoyan: 3,
    talisman_zhusi: 2,
    talisman_dingshen: 1,
  },
  createStats: () => baseStats(10, 5, {
    damage: 60,
    maxHp: 200,
    moveSpeed: 200,
  }),
};

/** 角色池 */
export const ARENA_CHARACTERS: ArenaCharacterDef[] = [leijueyun, lita];

/** 根据 ID 获取角色 */
export function getArenaCharacter(id: string): ArenaCharacterDef {
  return ARENA_CHARACTERS.find(c => c.id === id) ?? leijueyun;
}

/**
 * 创建角色的初始属性：填入初始法宝与符箓。
 * 供所有进入竞技场的入口复用，避免在选角场景里重复拼装。
 */
export function createArenaStartState(char: ArenaCharacterDef): {
  stats: PlayerStats;
  talismans: Record<string, number>;
} {
  const stats = char.createStats();
  char.startingTreasures.forEach((id, i) => {
    if (i < stats.equippedTreasures.length) {
      stats.equippedTreasures[i] = requireTreasure(id);
    }
  });
  return { stats, talismans: { ...char.startingTalismans } };
}
