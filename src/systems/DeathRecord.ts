/**
 * 击杀记录 —— 玩家阵亡时「被谁、用哪一招、打掉多少血」的归因与存档格式。
 *
 * 归因口径（与局内伤害统计一致）：
 * - 伤害数字是**致命一击实际落地的伤害**：已过衰弱增伤 / 五行减伤 / 防御 / 护盾，
 *   但**不按剩余生命夹取** —— 过量伤害照实记，读作「这一下有多重」。
 * - 持续伤害（燃烧 / 中毒 / 撕裂）致死时，敌人取**施加者**，招式取状态名。
 *
 * 命名只有一份来源：敌人显示名与招式名都在本模块，图鉴与击杀记录共用，
 * 改一处两边一起变，不会出现「图鉴叫玄水蟹、记录里叫螃蟹」。
 *
 * 本模块必须 Phaser-free（只做 type-only import），A 道验证脚本可直连。
 */
import type { EnemyKind } from '../entities/Enemy';
import type { Element } from './ElementSystem';
import { ENVOY_CONFIGS } from './EnvoyTuning';

// ==================== 敌人显示名 ====================

/** 妖兽显示名（图鉴与击杀记录共用） */
export const ENEMY_KIND_NAMES: Record<EnemyKind, string> = {
  rabbit: '妖兔',
  snake: '石蟒',
  wolf: '灵狼',
  bat: '妖蝠',
  crab: '玄水蟹',
  owl: '雷羽枭',
  toad: '泥沼蟾',
  boss: '妖兽统领',
};

/** 门派弟子（外门） */
export const DISCIPLE_NAME = '门派弟子';
/** 内门执事（弟子强化版） */
export const INNER_DISCIPLE_NAME = '内门执事';
/** 宗门老祖（复仇 BOSS） */
export const ANCESTOR_NAME = '宗门老祖';
/** 神之手（最终 BOSS） */
export const GOD_HAND_NAME = '神之手';
/** 神之手 / 神使召唤的龙形单位 */
export const DRAGON_NAMES = { wood: '木行游龙', water: '水行蛟龙' } as const;

/** 归因兜底：拿不到施法者 / 招式时用它，绝不出现空名字 */
export const UNKNOWN_ORIGIN: DamageOrigin = { enemy: '未知敌人', attack: '未知伤害' };

/** 妖兽显示名（未知 kind 落兜底名，不抛错） */
export function enemyKindName(kind: EnemyKind): string {
  return ENEMY_KIND_NAMES[kind] ?? UNKNOWN_ORIGIN.enemy;
}

/** 神使显示名（数值表里的唯一来源，`Envoy.name` 与图鉴都读它） */
export function envoyName(element: Element): string {
  const cfg = ENVOY_CONFIGS[element as Exclude<Element, 'none'>];
  return cfg?.name ?? UNKNOWN_ORIGIN.enemy;
}

// ==================== 招式名 ====================

/**
 * 招式名表：每条伤害入口对应一个玩家能认的名字。
 *
 * 粒度到「具体招式」而不是「接触 / 投射物」这类大类 —— 玩家看记录是为了
 * 知道「下次该躲什么」，「被投射物打死」等于没说。
 */
export const ATTACK = {
  // —— 妖兽 ——
  rabbitBite: '扑咬',
  snakeBite: '缠咬',
  wolfBite: '撕咬',
  batDive: '俯冲',
  crabClaw: '钳击',
  owlClaw: '爪击',
  toadPounce: '蛙跳扑击',
  bossRam: '撞击',
  /** 雷羽枭的远程羽矢 */
  feather: '冷羽',
  // —— 弟子 / 老祖 ——
  contact: '接触伤害',
  sword: '御剑',
  metalTalisman: '金行符箓',
  fireTalisman: '火行符箓',
  // —— 神使 ——
  envoySword: '金行飞剑',
  envoySpear: '并排双枪',
  envoyTalisman: '木行符箓',
  envoyShotgun: '水行散弹',
  envoyFlame: '火行火焰锥',
  envoyFireCounter: '反击火焰弹',
  envoyPillar: '土行石柱',
  pillarBreak: '石柱爆裂',
  crush: '泰山压顶',
  // —— 神之手 ——
  halberd: '方天画戟',
  scythe: '白镰',
  iceShard: '水行冰锥',
  bigIce: '巨大冰晶',
  waterVortex: '水行漩涡',
  fireRing: '火行扩散环',
  rock: '巨石',
  // —— 召唤物 ——
  dragonRam: '冲撞',
  // —— 死亡衍生 ——
  bossBurst: '死亡爆发',
  toadCloud: '死亡毒瘴',
  // —— 持续伤害 ——
  burn: '燃烧',
  poison: '中毒',
  tear: '撕裂',
  // —— 兜底 ——
  projectile: '投射物',
} as const;

/** 各类妖兽接触伤害的招式名（接触是同一套代码，招式名按种类区分） */
export const BEAST_CONTACT_ATTACK: Record<EnemyKind, string> = {
  rabbit: ATTACK.rabbitBite,
  snake: ATTACK.snakeBite,
  wolf: ATTACK.wolfBite,
  bat: ATTACK.batDive,
  crab: ATTACK.crabClaw,
  owl: ATTACK.owlClaw,
  toad: ATTACK.toadPounce,
  boss: ATTACK.bossRam,
};

// ==================== 来源与记录 ====================

/** 一次伤害的来源：谁 + 哪一招 */
export interface DamageOrigin {
  /** 敌人显示名 */
  enemy: string;
  /** 招式名 */
  attack: string;
}

/** 一条被击杀记录（存档里存的结构） */
export interface DeathRecord {
  enemy: string;
  attack: string;
  /** 致命一击实际落地伤害（已过减伤 / 防御 / 护盾，不按剩余生命夹取） */
  damage: number;
  /** 阵亡时的境界等级 */
  level: number;
  /** 本局存活秒数 */
  time: number;
  /** 写入时间戳（毫秒） */
  at: number;
}

/** 存档里保留的记录条数上限 */
export const DEATH_LOG_LIMIT = 50;

/** 组装一条记录（`at` 缺省取当前时间） */
export function createDeathRecord(
  source: DamageOrigin,
  damage: number,
  level: number,
  time: number,
  at: number = Date.now(),
): DeathRecord {
  return {
    enemy: source.enemy || UNKNOWN_ORIGIN.enemy,
    attack: source.attack || UNKNOWN_ORIGIN.attack,
    damage: Number.isFinite(damage) ? Math.max(0, damage) : 0,
    level: Number.isFinite(level) ? level : 0,
    time: Number.isFinite(time) ? Math.max(0, time) : 0,
    at: Number.isFinite(at) ? at : 0,
  };
}

/** 结算页与战绩列表共用的那句死因 */
export function formatDeathLine(record: DeathRecord): string {
  const damage = Math.max(1, Math.round(record.damage));
  return `老雷被${record.enemy}的${record.attack}造成${damage}点伤害击杀`;
}

/**
 * 读档清洗：把 localStorage 里的任意 JSON 洗成合法记录。
 *
 * 字段缺失或类型不对的**整条丢弃**（而不是补默认值）—— 一条「未知敌人造成 0 点伤害」
 * 的记录对玩家毫无价值，还会在列表里占一个位置。
 */
export function sanitizeDeathLog(raw: unknown): DeathRecord[] {
  if (!Array.isArray(raw)) return [];
  const out: DeathRecord[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Partial<DeathRecord>;
    if (typeof r.enemy !== 'string' || typeof r.attack !== 'string') continue;
    if (typeof r.damage !== 'number' || !Number.isFinite(r.damage)) continue;
    out.push({
      enemy: r.enemy,
      attack: r.attack,
      damage: r.damage,
      level: typeof r.level === 'number' && Number.isFinite(r.level) ? r.level : 0,
      time: typeof r.time === 'number' && Number.isFinite(r.time) ? r.time : 0,
      at: typeof r.at === 'number' && Number.isFinite(r.at) ? r.at : 0,
    });
    if (out.length >= DEATH_LOG_LIMIT) break;
  }
  return out;
}
