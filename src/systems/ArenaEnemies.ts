/**
 * 论星武会敌人定义 - 独立模块
 * 每个敌人有完整的属性和行为逻辑定义
 * 遵循开闭原则：新增敌人只需在数组里添加
 */
import { Element } from './ElementSystem';

import { COLORS } from '../utils/colors';
/** 敌人等级 */
export type ArenaEnemyTier = 'normal' | 'elite' | 'boss';

/** 敌人行为类型 */
export type ArenaEnemyBehavior =
  | 'guerilla'    // 游击：与最近敌人保持距离，周期远程攻击
  | 'aggressive'  // 进攻：主动进攻500范围内血量最低的敌人
  | 'boss';       // boss：主动进攻，周期强力技能

/** 论星武会敌人定义 */
export interface ArenaEnemyDef {
  id: string;
  name: string;
  tier: ArenaEnemyTier;
  element: Element;
  damage: number;
  spirit: number;      // 灵力值
  hp: number;
  defense: number;
  speed: number;
  behavior: ArenaEnemyBehavior;
  /** 攻击间隔（秒） */
  attackInterval: number;
  /** 使用的法术等级 */
  spellLevel: number;
  /** 使用的法术类型 */
  spellType: 'metal' | 'water' | 'big_ice' | 'kill_axe' | 'crow_flock' | 'fire_aura' | 'summon_dragon';
  /** 外观主题色 */
  color: number;
  /** 外观类型 */
  appearance: 'disciple' | 'ancestor' | 'icosahedron' | 'crow_man' | 'fire_giant' | 'blue_robe' | 'octahedron' | 'dodecahedron' | 'cube' | 'tetrahedron';
}

/** 海选赛敌人池 */
export const ARENA_POOL_BRAWL: ArenaEnemyDef[] = [
  {
    id: 'yangtian_guanzhang',
    name: '养天观长老',
    tier: 'normal',
    element: 'metal',
    damage: 20,
    spirit: 10,
    hp: 300,
    defense: 8,
    speed: 150,
    behavior: 'guerilla',
    attackInterval: 3.5,
    spellLevel: 1,
    spellType: 'metal',
    color: COLORS.ENEMY_RABBIT,
    appearance: 'disciple',
  },
  {
    id: 'yuneng_zhenjun',
    name: '玉能真君',
    tier: 'elite',
    element: 'metal',
    damage: 80,
    spirit: 100,
    hp: 3000,
    defense: 28,
    speed: 200,
    behavior: 'aggressive',
    attackInterval: 3,
    spellLevel: 3,
    spellType: 'metal',
    color: 0xcfd8dc,
    appearance: 'ancestor',
  },
  {
    id: 'duimo_guanzhang',
    name: '兑魔宫长老',
    tier: 'normal',
    element: 'water',
    damage: 30,
    spirit: 15,
    hp: 200,
    defense: 5,
    speed: 180,
    behavior: 'guerilla',
    attackInterval: 3,
    spellLevel: 1,
    spellType: 'water',
    color: COLORS.HP_BG,
    appearance: 'disciple',
  },
  {
    id: 'qu_cheng',
    name: '曲丞',
    tier: 'elite',
    element: 'water',
    damage: 100,
    spirit: 90,
    hp: 2500,
    defense: 20,
    speed: 230,
    behavior: 'aggressive',
    attackInterval: 3,
    spellLevel: 3,
    spellType: 'big_ice',
    color: 0x1565c0,
    appearance: 'ancestor',
  },
];

/** 64强~8强敌人池（精英） */
export const ARENA_POOL_DUEL: ArenaEnemyDef[] = [
  ARENA_POOL_BRAWL[1],  // 玉能真君
  ARENA_POOL_BRAWL[3],  // 曲丞
  {
    id: 'wude_ya',
    name: '无德鸦',
    tier: 'elite',
    element: 'earth',
    damage: 90,
    spirit: 95,
    hp: 2800,
    defense: 25,
    speed: 220,
    behavior: 'aggressive',
    attackInterval: 3,
    spellLevel: 3,
    spellType: 'crow_flock',
    color: COLORS.ENEMY_BOSS,
    appearance: 'crow_man',
  },
  {
    id: 'jiang_yan',
    name: '姜烟',
    tier: 'elite',
    element: 'fire',
    damage: 110,
    spirit: 100,
    hp: 3200,
    defense: 18,
    speed: 200,
    behavior: 'aggressive',
    attackInterval: 1,  // 每秒光环伤害
    spellLevel: 3,
    spellType: 'fire_aura',
    color: 0xff5722,
    appearance: 'fire_giant',
  },
  {
    id: 'donghe_ding',
    name: '东何定',
    tier: 'elite',
    element: 'wood',
    damage: 85,
    spirit: 90,
    hp: 3000,
    defense: 22,
    speed: 210,
    behavior: 'aggressive',
    attackInterval: 5,
    spellLevel: 3,
    spellType: 'summon_dragon',
    color: 0x1565c0,
    appearance: 'blue_robe',
  },
];

/** 半决赛、总决赛敌人池（五行星君BOSS） */
export const ARENA_POOL_FINAL: ArenaEnemyDef[] = [
  {
    id: 'gengjin_xingjun',
    name: '庚金星君',
    tier: 'boss',
    element: 'metal',
    damage: 200,
    spirit: 200,
    hp: 5000,
    defense: 50,
    speed: 300,
    behavior: 'boss',
    attackInterval: 2,
    spellLevel: 5,
    spellType: 'kill_axe',
    color: COLORS.WHITE,
    appearance: 'icosahedron',
  },
  {
    id: 'suimu_xingjun',
    name: '岁木星君',
    tier: 'boss',
    element: 'wood',
    damage: 180,
    spirit: 220,
    hp: 5500,
    defense: 45,
    speed: 280,
    behavior: 'boss',
    attackInterval: 2.5,
    spellLevel: 5,
    spellType: 'kill_axe',
    color: COLORS.GREEN,
    appearance: 'octahedron',
  },
  {
    id: 'chenshui_xingjun',
    name: '辰水星君',
    tier: 'boss',
    element: 'water',
    damage: 170,
    spirit: 240,
    hp: 6000,
    defense: 55,
    speed: 260,
    behavior: 'boss',
    attackInterval: 2.5,
    spellLevel: 5,
    spellType: 'kill_axe',
    color: 0x1a237e,
    appearance: 'dodecahedron',
  },
  {
    id: 'zhentu_xingjun',
    name: '镇土星君',
    tier: 'boss',
    element: 'earth',
    damage: 220,
    spirit: 180,
    hp: 6500,
    defense: 65,
    speed: 240,
    behavior: 'boss',
    attackInterval: 2.5,
    spellLevel: 5,
    spellType: 'kill_axe',
    color: COLORS.TEXT_GOLD,
    appearance: 'cube',
  },
  {
    id: 'henghuo_xingjun',
    name: '衡火星君',
    tier: 'boss',
    element: 'fire',
    damage: 240,
    spirit: 200,
    hp: 5200,
    defense: 40,
    speed: 320,
    behavior: 'boss',
    attackInterval: 2,
    spellLevel: 5,
    spellType: 'kill_axe',
    color: COLORS.DANGER,
    appearance: 'tetrahedron',
  },
];

/** 根据波次获取敌人池 */
export function getArenaPool(waveIndex: number): ArenaEnemyDef[] {
  if (waveIndex === 0) return ARENA_POOL_BRAWL;  // 海选赛
  if (waveIndex === 1) return [ARENA_POOL_BRAWL[1], ARENA_POOL_BRAWL[3]];  // 64强：玉能真君+曲丞
  if (waveIndex >= 5) return ARENA_POOL_FINAL;  // 半决赛、总决赛：五行星君
  return ARENA_POOL_DUEL;  // 32强~8强：精英池
}

/**
 * 海选赛抽取敌人（普通 90% 可重复，精英 10% 不可重复）。
 * @param count 抽取数量，由波次配置决定
 */
export function rollBrawlEnemies(count = 15): ArenaEnemyDef[] {
  const result: ArenaEnemyDef[] = [];
  const usedElites = new Set<string>();
  for (let i = 0; i < count; i++) {
    const isElite = Math.random() < 0.1;
    if (isElite) {
      const availableElites = ARENA_POOL_BRAWL.filter(e => e.tier === 'elite' && !usedElites.has(e.id));
      if (availableElites.length > 0) {
        const pick = availableElites[Math.floor(Math.random() * availableElites.length)];
        usedElites.add(pick.id);
        result.push(pick);
        continue;
      }
    }
    // 普通敌人（可重复）
    const normals = ARENA_POOL_BRAWL.filter(e => e.tier === 'normal');
    result.push(normals[Math.floor(Math.random() * normals.length)]);
  }
  return result;
}

/** 单挑波次抽取1个敌人 */
export function rollDuelEnemy(waveIndex: number): ArenaEnemyDef {
  const pool = getArenaPool(waveIndex);
  return pool[Math.floor(Math.random() * pool.length)];
}
