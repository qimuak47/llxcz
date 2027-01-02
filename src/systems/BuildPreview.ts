/**
 * 构筑卡机制胶囊与「当前 → 选后」增益预览（纯函数，Phaser-free，供 A 道直测）。
 *
 * 数值口径严格与实战同源：
 * - 心法 / 法术叠加都先在 `PlayerStats` 深拷贝上调用 `applyUpgrade`，不另写公式；
 * - 法术伤害读 `getSpellDamage`、治疗读 `getSpellHeal`、范围读 `getSpellRange`、间隔读 `getSpellInterval`；
 * - 深拷贝包含 `spells.map(s => ({ ...s }))` 与 `spellStacks` 副本，确保预览绝不污染玩家真实法术对象。
 *
 * 标签生成只按数据字段映射（`Record` 查表 + 字段存在性判断），不新增 `switch (spell.type)`。
 */
import type { Upgrade, UpgradeEffect, PlayerStats } from './UpgradeSystem';
import { applyUpgrade, getSpellDamage, getSpellHeal, getSpellRange, getSpellInterval } from './UpgradeSystem';
import { ELEMENT_NAMES } from './ElementSystem';
import type { Element } from './ElementSystem';
import { spellEvolutionTag } from '../ui/UpgradeTier';

export interface CapsuleTag {
  label: string;
  kind: 'evolution' | 'element' | 'mechanic';
}

export interface BuildInfoOptions {
  /** 窄卡紧凑模式（手机竖屏 124px 宽）：胶囊最多 2 枚、文案用紧凑短标签 */
  compact?: boolean;
}

/* ============================================================================
 * 一、机制胶囊标签
 * ==========================================================================*/

/** 法术形态标签查表（只放数据映射，不写 switch） */
const SPELL_FORM_TAG: Record<string, string> = {
  projectile: '弹道',
  volley: '多目标',
  bounce: '回旋弹道',
  strike: '瞬发落雷',
  aoe: '范围爆发',
  vortex: '持续场域',
  drain: '持续场域',
  root: '定身场域',
  pullField: '牵引场域',
  wall: '壁垒',
  melee: '近战',
  freeze: '控制',
  shield: '护盾',
  buff: '增益',
  summon: '召唤',
  mark: '印记',
  thunderMark: '印记',
  counter: '反伤',
  deflect: '偏转',
  sacrifice: '自损爆发',
  frostTrail: '走位流',
};

const SPELL_FORM_TAG_SHORT: Record<string, string> = {
  vortex: '场域',
  drain: '场域',
  root: '场域',
  pullField: '牵引',
  sacrifice: '自损',
  strike: '落雷',
  aoe: '范围',
  bounce: '弹道',
};

const TRIGGER_TAG: Record<string, { full: string; short: string }> = {
  onHit: { full: '命中触发', short: '命中' },
  onDamaged: { full: '受击触发', short: '受击' },
  onKill: { full: '击杀触发', short: '击杀' },
};

const UNLOCK_LABEL: Record<string, string> = {
  chain: '雷链',
  storm: '雷暴',
  shield: '雷盾',
};

/** 心法机制标签映射：按字段是否存在依序匹配（越靠前的越能代表这张卡的 build 路线） */
const HEART_TAG_RULES: Array<{ match: (e: UpgradeEffect) => boolean; label: string; short: string }> = [
  { match: e => e.projectileAdd !== undefined, label: '弹道+', short: '弹道+' },
  { match: e => e.pierceAdd !== undefined, label: '穿透+', short: '穿透+' },
  { match: e => e.unlock !== undefined, label: '', short: '' },
  { match: e => e.desperateFlatPerStack !== undefined, label: '残血爆发', short: '残血' },
  { match: e => e.damageMul !== undefined, label: '伤害强化', short: '伤害' },
  { match: e => e.basicAttackDamageMul !== undefined, label: '普攻强化', short: '普攻' },
  { match: e => e.attackSpeedMul !== undefined, label: '攻速强化', short: '攻速' },
  { match: e => e.maxHpAdd !== undefined, label: '生命强化', short: '生命' },
  { match: e => e.hpRegenAdd !== undefined, label: '回复强化', short: '回复' },
  { match: e => e.defenseAdd !== undefined, label: '防御强化', short: '防御' },
  { match: e => e.elementReductionAdd !== undefined, label: '五行减伤', short: '减伤' },
  { match: e => e.statusResistanceAdd !== undefined, label: '抗性强化', short: '抗性' },
  { match: e => e.auraRangeMul !== undefined, label: '磁场范围', short: '磁场' },
  { match: e => e.pickupRangeMul !== undefined, label: '拾取范围', short: '拾取' },
  { match: e => e.moveSpeedMul !== undefined || e.moveSpeedAdd !== undefined, label: '移速强化', short: '移速' },
  { match: e => e.xpMul !== undefined, label: '经验获取', short: '经验' },
];

/** 返回 1～3 枚胶囊标签（窄卡最多 2 枚；可进化法术首枚固定「5层进化」） */
export function cardCapsuleTags(
  upg: { effect: UpgradeEffect; maxStacks: number },
  opts: BuildInfoOptions = {},
): CapsuleTag[] {
  const compact = !!opts.compact;
  const maxCount = compact ? 2 : 3;
  const out: CapsuleTag[] = [];
  const pushUnique = (t: CapsuleTag): void => {
    if (out.length >= maxCount) return;
    if (out.some(x => x.label === t.label)) return;
    out.push(t);
  };

  const evo = spellEvolutionTag(upg);
  if (evo) pushUnique({ label: evo, kind: 'evolution' });

  const e = upg.effect;
  const spell = e.unlockSpell;
  if (spell) {
    const el = spell.element as Element;
    if (el && el !== 'none' && ELEMENT_NAMES[el]) {
      pushUnique({ label: `${ELEMENT_NAMES[el]}行`, kind: 'element' });
    }
    if (spell.damageKind === 'heal') pushUnique({ label: '治疗', kind: 'mechanic' });
    else if (spell.damageKind === 'shield') pushUnique({ label: '护盾', kind: 'mechanic' });

    if (spell.trigger && spell.trigger !== 'auto' && spell.trigger !== 'passive') {
      const tg = TRIGGER_TAG[spell.trigger];
      if (tg) pushUnique({ label: compact ? tg.short : tg.full, kind: 'mechanic' });
    }
    const form = (compact && SPELL_FORM_TAG_SHORT[spell.type]) || SPELL_FORM_TAG[spell.type];
    if (form) pushUnique({ label: form, kind: 'mechanic' });
    if (spell.trigger === 'passive') pushUnique({ label: compact ? '被动' : '被动常驻', kind: 'mechanic' });
  } else {
    for (const rule of HEART_TAG_RULES) {
      if (out.length >= maxCount) break;
      if (!rule.match(e)) continue;
      if (e.unlock) {
        const label = UNLOCK_LABEL[e.unlock];
        if (label) pushUnique({ label, kind: 'mechanic' });
        continue;
      }
      if (e.projectileAdd !== undefined || e.pierceAdd !== undefined) {
        const v = e.projectileAdd ?? e.pierceAdd ?? 0;
        pushUnique({ label: `${rule.short}${v}`, kind: 'mechanic' });
        continue;
      }
      pushUnique({ label: compact ? rule.short : rule.label, kind: 'mechanic' });
      // 心法第二张可再补一条副机制（如伤害+移速双修卡），由下方第二轮遍历补齐
    }
    // 若主标签只有 1 枚（例如解锁雷链），允许补足第 2 枚副标签让胶囊行不空荡
    if (!compact && out.length < maxCount) {
      for (const rule of HEART_TAG_RULES) {
        if (out.length >= maxCount) break;
        if (rule.match(e) && !e.unlock && rule.label) {
          pushUnique({ label: rule.label, kind: 'mechanic' });
        }
      }
    }
  }

  // 极端情况兜底：永不让胶囊行完全空白（例如未识别的新字段卡）
  if (out.length === 0) {
    out.push({ label: '心法', kind: 'mechanic' });
  }
  return out;
}

/* ============================================================================
 * 二、增益对比文案（当前 → 选后）
 * ==========================================================================*/

/** 安全克隆：applyUpgrade 会改法术对象字段，必须连 spells 内元素一起拷贝 */
function cloneStatsForPreview(stats: PlayerStats): PlayerStats {
  return {
    ...stats,
    spells: stats.spells.map(s => ({ ...s })),
    spellStacks: { ...stats.spellStacks },
  };
}

interface StatPreviewRule {
  match: (e: UpgradeEffect) => boolean;
  label: string;
  short: string;
  read: (s: PlayerStats) => number;
  fmt: (v: number) => string;
}

const STAT_PREVIEW_RULES: StatPreviewRule[] = [
  {
    match: e => e.projectileAdd !== undefined,
    label: '弹道数', short: '弹道',
    read: s => s.projectileCount, fmt: v => String(Math.round(v)),
  },
  {
    match: e => e.pierceAdd !== undefined,
    label: '穿透数', short: '穿透',
    read: s => s.pierce, fmt: v => String(Math.round(v)),
  },
  {
    match: e => e.damageMul !== undefined,
    label: '基础伤害', short: '伤害',
    read: s => s.damage, fmt: v => String(Math.round(v)),
  },
  {
    match: e => e.basicAttackDamageMul !== undefined,
    label: '普攻加成', short: '普攻',
    read: s => s.basicAttackDamageMul * 100, fmt: v => `${Math.round(v)}%`,
  },
  {
    match: e => e.attackSpeedMul !== undefined,
    label: '攻速', short: '攻速',
    read: s => s.attackSpeed, fmt: v => v.toFixed(2),
  },
  {
    match: e => e.maxHpAdd !== undefined,
    label: '生命上限', short: '生命',
    read: s => s.maxHp, fmt: v => String(Math.round(v)),
  },
  {
    match: e => e.moveSpeedAdd !== undefined || e.moveSpeedMul !== undefined,
    label: '移动速度', short: '移速',
    read: s => s.moveSpeed, fmt: v => String(Math.round(v)),
  },
  {
    match: e => e.hpRegenAdd !== undefined,
    label: '生命回复', short: '回复',
    read: s => s.hpRegen, fmt: v => v.toFixed(1),
  },
  {
    match: e => e.defenseAdd !== undefined,
    label: '防御加成', short: '防御',
    read: s => s.defenseAdd, fmt: v => `+${Math.round(v)}`,
  },
  {
    match: e => e.elementReductionAdd !== undefined,
    label: '五行减伤', short: '减伤',
    read: s => s.elementReduction * 100, fmt: v => `${Math.round(v)}%`,
  },
  {
    match: e => e.statusResistanceAdd !== undefined,
    label: '状态抗性', short: '抗性',
    read: s => s.upgradeStatusResistance * 100, fmt: v => `${Math.round(v)}%`,
  },
  {
    match: e => e.desperateFlatPerStack !== undefined,
    label: '残血伤害', short: '残血',
    read: s => s.desperateDamageAdd, fmt: v => `+${Math.round(v)}`,
  },
  {
    match: e => e.auraRangeMul !== undefined,
    label: '磁场范围', short: '范围',
    read: s => s.auraRange, fmt: v => String(Math.round(v)),
  },
  {
    match: e => e.pickupRangeMul !== undefined,
    label: '拾取范围', short: '拾取',
    read: s => s.pickupRange, fmt: v => String(Math.round(v)),
  },
  {
    match: e => e.xpMul !== undefined,
    label: '经验加成', short: '经验',
    read: s => s.xpMul * 100, fmt: v => `${Math.round(v)}%`,
  },
];

function pairText(label: string, v0: string, v1: string, compact: boolean): string {
  return compact ? `${label} ${v0}→${v1}` : `${label} ${v0} → ${v1}`;
}

/** 法术卡增益对比：未习得显示首层预览，已习得显示叠加前后核心指标变化 */
function spellGainPreview(
  upg: Upgrade,
  stats: PlayerStats | null | undefined,
  taken: number,
  compact: boolean,
): string {
  const spell = upg.effect.unlockSpell!;
  if (!stats) {
    if (taken === 0) return compact ? '新法术 · 首层' : '首次修习 · 解锁新法术';
    const next = taken + 1;
    if (next === 5 && upg.maxStacks >= 5) return compact ? '第5层 · 进化翻倍' : '第5层进化 · 伤害翻倍';
    return compact ? `Lv.${taken}→${next} 叠加` : `本次叠加至 Lv.${next}`;
  }

  const beforeStats = cloneStatsForPreview(stats);
  const afterStats = cloneStatsForPreview(stats);
  applyUpgrade(afterStats, upg);

  const afterSpell = afterStats.spells.find(s => s.id === spell.id) ?? { ...spell };
  const beforeSpell = beforeStats.spells.find(s => s.id === spell.id);
  const curStacks = Math.max(1, Math.floor(beforeStats.spellStacks[spell.id] ?? taken ?? 1));

  // 首次解锁：预览第 1 层的核心收益数值
  if (!beforeSpell) {
    if (afterSpell.damageKind === 'heal') {
      const heal = Math.round(getSpellHeal(afterSpell, afterStats));
      return compact ? `首层治疗 ${heal}` : `首层治疗量 ${heal}`;
    }
    const dmg = getSpellDamage(afterSpell, afterStats);
    if (dmg !== null) {
      const d = Math.round(dmg);
      return compact ? `首层伤害 ${d}` : `首层单次伤害 ${d}`;
    }
    if (afterSpell.damageKind === 'shield') return compact ? '首层护盾 · 新得' : '首层护盾 · 新解锁法术';
    return afterSpell.valueLabel && afterSpell.value !== undefined
      ? compact ? `首层${afterSpell.valueLabel} ${afterSpell.value}` : `首层${afterSpell.valueLabel} ${afterSpell.value}`
      : (compact ? '新法术 · 修习 1 层' : '首次修习 · 解锁新法术');
  }

  // 已修习：同源公式对比叠加前后
  const d0 = getSpellDamage(beforeSpell, beforeStats);
  const d1 = getSpellDamage(afterSpell, afterStats);
  if (d0 !== null && d1 !== null) {
    const a = Math.round(d0);
    const b = Math.round(d1);
    if (b !== a) return pairText(compact ? '伤害' : '单次伤害', String(a), String(b), compact);
  }
  if (afterSpell.damageKind === 'heal') {
    const h0 = Math.round(getSpellHeal(beforeSpell, beforeStats));
    const h1 = Math.round(getSpellHeal(afterSpell, afterStats));
    if (h0 !== h1) return pairText('治疗', String(h0), String(h1), compact);
  }
  if (afterSpell.value !== undefined && afterSpell.valueLabel && afterSpell.value !== beforeSpell.value) {
    const vl = compact && afterSpell.valueLabel.length > 3
      ? afterSpell.valueLabel.slice(0, 3)
      : afterSpell.valueLabel;
    const fmtV = (v: number): string => (afterSpell.valuePercent ? `${Math.round(v * 100)}%` : (Number.isInteger(v) ? String(v) : v.toFixed(1)));
    return pairText(vl, fmtV(beforeSpell.value ?? 0), fmtV(afterSpell.value ?? 0), compact);
  }
  const r0 = Math.round(getSpellRange(beforeSpell, beforeStats));
  const r1 = Math.round(getSpellRange(afterSpell, afterStats));
  if (r0 !== r1) return pairText('范围', String(r0), String(r1), compact);
  const i0 = getSpellInterval(beforeSpell, beforeStats);
  const i1 = getSpellInterval(afterSpell, afterStats);
  if (Math.abs(i1 - i0) >= 0.05) return pairText('间隔', i0.toFixed(1), i1.toFixed(1), compact);
  return pairText('层数', `Lv.${curStacks}`, `Lv.${curStacks + 1}`, compact);
}

/**
 * 增益对比行文案（纯函数）：
 * - 传入 `stats` 时给出精确的「当前 → 选后」数值；不传时给出「本次再 +X%」等保守文案；
 * - `compact` 为窄卡紧凑版（去箭头两侧空格、用短标签），保证 11～12px 字在窄卡内单行放下。
 */
export function buildGainPreview(
  upg: Upgrade,
  stats?: PlayerStats | null,
  taken = 0,
  opts: BuildInfoOptions = {},
): string {
  const compact = !!opts.compact;
  if (upg.effect.unlockSpell) return spellGainPreview(upg, stats, taken, compact);

  const e = upg.effect;
  if (e.unlock) {
    const label = UNLOCK_LABEL[e.unlock] ?? '新能力';
    return compact ? `解锁 ${label}` : `新机制 · 解锁${label}`;
  }

  if (!stats) {
    if (e.damageMul) return `本次再 +${Math.round((e.damageMul - 1) * 100)}% 伤害`;
    if (e.attackSpeedMul) return `本次再 +${Math.round((e.attackSpeedMul - 1) * 100)}% 攻速`;
    if (e.maxHpAdd) return `本次再 +${Math.round(e.maxHpAdd)} 生命`;
    if (e.moveSpeedAdd) return `本次再 +${Math.round(e.moveSpeedAdd)} 移速`;
    return compact ? '本次强化已选效果' : '本次强化 · 叠加已选效果';
  }

  const rule = STAT_PREVIEW_RULES.find(r => r.match(e));
  if (!rule) return compact ? '本次强化 · 叠加效果' : '本次强化 · 叠加已选效果';
  const before = cloneStatsForPreview(stats);
  const after = cloneStatsForPreview(stats);
  applyUpgrade(after, upg);
  return pairText(compact ? rule.short : rule.label, rule.fmt(rule.read(before)), rule.fmt(rule.read(after)), compact);
}
