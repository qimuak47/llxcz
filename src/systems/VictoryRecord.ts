/**
 * 胜利记录 —— 击败最终决战「神之手」、通关东南山脉时，把这一局的完整构建
 * 落一份到存档，供主菜单「修行战绩 → 胜利次数」回看。
 *
 * 与 `DeathRecord` 同一套约定：
 * - **只存展示要用的值**，不存运行时对象引用（法宝 / 法术 / 属性全部摊平成纯 JSON）；
 * - 数值口径与局内属性面板（`UIScene.showStatsPanel`）同源：防御走
 *   `player.getDefenseTotal()`、五行减伤走 `player.elementReductionTotal`、
 *   法术伤害走 `getSpellDamage` —— 玩家在面板上看到多少，离场回看就是多少；
 * - 存档里每一条都经 `sanitizeVictoryLog` 校验，脏数据只丢那一条，不连累整个列表。
 *
 * 本模块必须 Phaser-free（只做 type-only import），无头验证脚本可直连。
 */
import type { DamageSnapshot, DamageSource, DamageDetailSnapshot } from './DamageStats';
import { DAMAGE_SOURCES } from './DamageStats';
import type { PlayerStats, SpellDef } from './UpgradeSystem';
import { getSpellDamage, getSpellHeal, spellStackCap } from './UpgradeSystem';
import { basicAttackDamageOf } from './PlayerGrowth';
import { SPIRIT_TREASURE_POOL } from './SpiritTreasureSystem';
import type { Treasure } from './TreasureSystem';

/** 存档里保留的胜利记录条数上限（最新在前） */
export const VICTORY_LOG_LIMIT = 20;

/** 完整属性：与局内「老雷 · 修行录」的 11 格数值一一对应 */
export interface VictoryStats {
  hp: number;
  maxHp: number;
  shieldEarth: number;
  shieldFire: number;
  shieldVoid: number;
  defense: number;
  damage: number;
  basicAttackDamage: number;
  attackSpeed: number;
  critChance: number;
  moveSpeed: number;
  hpRegen: number;
  elementReduction: number;
  statusResistance: number;
}

/** 一条五行法术：名称 / 等级 / 面板上那一句数值 */
export interface VictorySpell {
  id: string;
  name: string;
  element: string;
  stacks: number;
  cap: number;
  evolved: boolean;
  /** 如「伤害 183」「治疗 48」「护盾」 */
  valueLabel: string;
}

/** 一条法宝：装备中 / 背包中分开标 */
export interface VictoryTreasure {
  id: string;
  name: string;
  grade: string;
  element: string;
  desc: string;
  equipped: boolean;
}

/** 一条先天灵宝 */
export interface VictorySpirit {
  id: string;
  name: string;
  desc: string;
}

export interface VictoryRecord {
  /** 写入时间戳（毫秒） */
  at: number;
  level: number;
  /** 本局存活秒数 */
  time: number;
  kills: number;
  gems: number;
  stats: VictoryStats;
  spells: VictorySpell[];
  treasures: VictoryTreasure[];
  spiritTreasures: VictorySpirit[];
  damage: DamageSnapshot;
}

/** 组装胜利记录所需的运行时输入（由 GameScene 在胜利瞬间提供） */
export interface VictoryRecordInput {
  level: number;
  time: number;
  kills: number;
  gems: number;
  stats: PlayerStats;
  player: {
    hp: number;
    earthShield?: number;
    fireShield?: number;
    voidShield?: number;
    baseMoveSpeed: number;
    effectiveHpRegen?: number;
    elementReductionTotal?: number;
    getDefenseTotal(): number;
    treasureBasicAttackDamageMul?: number;
    treasureBasicAttackSpeedMul?: number;
  };
  damage: DamageSnapshot;
}

function roundTo(value: number, digits = 0): number {
  const f = 10 ** digits;
  return Math.round(value * f) / f;
}

function safeNum(value: unknown, digits = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? roundTo(value, digits) : 0;
}

/** 从当前局数据生成一条胜利记录（数值口径与属性面板一致） */
export function createVictoryRecord(input: VictoryRecordInput): VictoryRecord {
  const { level, time, kills, gems, stats, player, damage } = input;

  const statsSnap: VictoryStats = {
    hp: Math.ceil(player.hp),
    maxHp: Math.ceil(stats.maxHp),
    shieldEarth: Math.round(player.earthShield ?? 0),
    shieldFire: Math.round(player.fireShield ?? 0),
    shieldVoid: Math.round(player.voidShield ?? 0),
    defense: Math.round(player.getDefenseTotal()),
    damage: Math.round(stats.damage + (stats.desperateDamage ?? 0)),
    basicAttackDamage: Math.round(
      basicAttackDamageOf(stats, level, player.treasureBasicAttackDamageMul ?? 1),
    ),
    attackSpeed: roundTo(stats.attackSpeed * (player.treasureBasicAttackSpeedMul ?? 1), 2),
    critChance: roundTo(stats.critChance ?? 0, 4),
    moveSpeed: Math.round(player.baseMoveSpeed),
    hpRegen: roundTo(player.effectiveHpRegen ?? stats.hpRegen ?? 0, 1),
    elementReduction: roundTo(player.elementReductionTotal ?? stats.elementReduction ?? 0, 4),
    statusResistance: roundTo(stats.statusResistance ?? 0, 4),
  };

  const spells: VictorySpell[] = (stats.spells ?? []).map((sp: SpellDef) => {
    const stacks = stats.spellStacks[sp.id] ?? 0;
    const cap = spellStackCap(sp.id);
    const dmg = getSpellDamage(sp, stats);
    let valueLabel: string;
    if (dmg === null) {
      valueLabel = sp.damageKind === 'heal'
        ? `治疗 ${roundTo(getSpellHeal(sp, stats), 1)}`
        : sp.damageKind === 'special' ? (sp.damageLabel ?? '特殊伤害') : '护盾';
    } else {
      valueLabel = `伤害 ${Math.round(dmg)}`;
    }
    return {
      id: sp.id,
      name: sp.name,
      element: sp.element,
      stacks,
      cap,
      evolved: sp.evolved === true,
      valueLabel,
    };
  });

  const treasures: VictoryTreasure[] = [];
  const pushTreasure = (t: Treasure | null | undefined, equipped: boolean): void => {
    if (!t) return;
    treasures.push({
      id: t.id,
      name: t.name,
      grade: t.grade,
      element: t.element,
      desc: t.desc ?? '',
      equipped,
    });
  };
  for (const t of stats.equippedTreasures ?? []) pushTreasure(t, true);
  for (const t of stats.treasures ?? []) pushTreasure(t, false);

  const spiritTreasures: VictorySpirit[] = (stats.spiritTreasures ?? []).map(id => {
    const def = SPIRIT_TREASURE_POOL.find(s => s.id === id);
    return { id, name: def?.name ?? id, desc: def?.desc ?? '' };
  });

  return {
    at: Date.now(),
    level: safeNum(level),
    time: safeNum(time, 1),
    kills: safeNum(kills),
    gems: safeNum(gems),
    stats: statsSnap,
    spells,
    treasures,
    spiritTreasures,
    damage,
  };
}

/** 胜利记录的时间文本：2026-12-16 20:15 */
export function formatVictoryDate(at: number): string {
  const d = new Date(at);
  const p = (n: number): string => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

// ==================== 存档清洗 ====================

function sanitizeStats(raw: any): VictoryStats {
  const r = raw && typeof raw === 'object' ? raw : {};
  return {
    hp: safeNum(r.hp),
    maxHp: safeNum(r.maxHp),
    shieldEarth: safeNum(r.shieldEarth),
    shieldFire: safeNum(r.shieldFire),
    shieldVoid: safeNum(r.shieldVoid),
    defense: safeNum(r.defense),
    damage: safeNum(r.damage),
    basicAttackDamage: safeNum(r.basicAttackDamage),
    attackSpeed: safeNum(r.attackSpeed, 2),
    critChance: safeNum(r.critChance, 4),
    moveSpeed: safeNum(r.moveSpeed),
    hpRegen: safeNum(r.hpRegen, 1),
    elementReduction: safeNum(r.elementReduction, 4),
    statusResistance: safeNum(r.statusResistance, 4),
  };
}

function sanitizeSpells(raw: unknown): VictorySpell[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(s => s && typeof s === 'object').map((s: any) => ({
    id: String(s.id ?? ''),
    name: String(s.name ?? ''),
    element: String(s.element ?? 'none'),
    stacks: safeNum(s.stacks),
    cap: safeNum(s.cap),
    evolved: s.evolved === true,
    valueLabel: String(s.valueLabel ?? ''),
  }));
}

function sanitizeTreasures(raw: unknown): VictoryTreasure[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(t => t && typeof t === 'object').map((t: any) => ({
    id: String(t.id ?? ''),
    name: String(t.name ?? ''),
    grade: String(t.grade ?? 'mortal'),
    element: String(t.element ?? 'none'),
    desc: String(t.desc ?? ''),
    equipped: t.equipped === true,
  }));
}

function sanitizeSpirits(raw: unknown): VictorySpirit[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(t => t && typeof t === 'object').map((t: any) => ({
    id: String(t.id ?? ''),
    name: String(t.name ?? ''),
    desc: String(t.desc ?? ''),
  }));
}

function sanitizeDetail(raw: any): DamageDetailSnapshot | null {
  if (!raw || typeof raw !== 'object') return null;
  return {
    key: String(raw.key ?? ''),
    label: String(raw.label ?? ''),
    value: safeNum(raw.value),
    boss: safeNum(raw.boss),
    nonBoss: safeNum(raw.nonBoss),
    level: typeof raw.level === 'number' && Number.isFinite(raw.level) ? raw.level : undefined,
  };
}

/** 损坏或缺字段的伤害快照补齐为零值，保证详情页永远能画 */
function sanitizeDamage(raw: any): DamageSnapshot {
  const r = raw && typeof raw === 'object' ? raw : {};
  const details = {} as Record<DamageSource, DamageDetailSnapshot[]>;
  for (const src of DAMAGE_SOURCES) {
    const list = Array.isArray(r.details?.[src]) ? r.details[src] : [];
    details[src] = list
      .map(sanitizeDetail)
      .filter((d: DamageDetailSnapshot | null): d is DamageDetailSnapshot => d !== null);
  }
  const bt = r.byTarget && typeof r.byTarget === 'object' ? r.byTarget : {};
  const targetTotals = (t: any) => ({
    total: safeNum(t?.total),
    basic: safeNum(t?.basic),
    spell: safeNum(t?.spell),
    treasure: safeNum(t?.treasure),
    spirit: safeNum(t?.spirit),
    other: safeNum(t?.other),
  });
  return {
    total: safeNum(r.total),
    basic: safeNum(r.basic),
    spell: safeNum(r.spell),
    treasure: safeNum(r.treasure),
    spirit: safeNum(r.spirit),
    other: safeNum(r.other),
    details,
    byTarget: {
      boss: targetTotals(bt.boss),
      nonBoss: targetTotals(bt.nonBoss),
    },
  };
}

/** 校验并截断存档里的胜利记录（最新在前，最多 VICTORY_LOG_LIMIT 条） */
export function sanitizeVictoryLog(raw: unknown): VictoryRecord[] {
  if (!Array.isArray(raw)) return [];
  const out: VictoryRecord[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const r = item as any;
    if (typeof r.at !== 'number' || !Number.isFinite(r.at)) continue;
    out.push({
      at: r.at,
      level: safeNum(r.level),
      time: safeNum(r.time, 1),
      kills: safeNum(r.kills),
      gems: safeNum(r.gems),
      stats: sanitizeStats(r.stats),
      spells: sanitizeSpells(r.spells),
      treasures: sanitizeTreasures(r.treasures),
      spiritTreasures: sanitizeSpirits(r.spiritTreasures),
      damage: sanitizeDamage(r.damage),
    });
    if (out.length >= VICTORY_LOG_LIMIT) break;
  }
  return out;
}