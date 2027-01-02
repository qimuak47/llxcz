/**
 * 法术进化 / 首次满层里程碑判定与异象包络（批次 G / P2-2）。
 *
 * 纯函数、不 import Phaser（含 `import type`），A 道可在 Node 直接断言。
 * 里程碑判定完全基于 `applyUpgrade` 之后的真实 `PlayerStats` 结果（`evolved` 翻转与层数越限），
 * 不写死「必须 5 层」或具体法术 id，不触碰 `applyUpgrade` 本体。
 */

import type { PlayerStats, Upgrade, SpellDef } from './UpgradeSystem';

export type SpellMilestoneKind = 'evolve' | 'max';

export interface SpellMilestoneInfo {
  kind: SpellMilestoneKind;
  spell: SpellDef;
  verdict: string;
  stacks: number;
  maxStacks: number;
}

/** 五行进化判词（四字诀） */
export const EVOLVE_VERDICTS: Record<string, string> = {
  metal: '庚金淬锋',
  wood: '青木逢春',
  water: '玄水通灵',
  fire: '离火燎原',
  earth: '厚土镇岳',
  none: '万法归一',
};

/** 五行满层判词（未进化但修至上限的法术，如 4 层基础法术满层） */
export const MAX_VERDICTS: Record<string, string> = {
  metal: '百剑归宗',
  wood: '万象森罗',
  water: '百川归海',
  fire: '赤炎焚天',
  earth: '山岳不朽',
  none: '登峰造极',
};

export function spellMilestoneVerdict(element: string | undefined, kind: SpellMilestoneKind): string {
  const key = element ?? 'none';
  return kind === 'evolve' ? (EVOLVE_VERDICTS[key] ?? '万法归一') : (MAX_VERDICTS[key] ?? '炉火纯青');
}

export interface SpellStackSnapshot {
  stacks: number;
  evolved: boolean;
}

/** 在调用 `applyUpgrade` 之前抓取层数与进化快照（只读、不修改 stats） */
export function snapshotSpellStacks(stats: PlayerStats, spellId: string): SpellStackSnapshot {
  const spell = stats.spells.find(s => s.id === spellId);
  const fallback = stats.spellStacks[spellId];
  return {
    stacks: typeof fallback === 'number' ? fallback : (spell ? 1 : 0),
    evolved: spell?.evolved === true,
  };
}

/**
 * 对比快照与 `applyUpgrade` 后的 stats，判断本次是否达成新里程碑：
 * - 首次进化（`evolved` 由 false → true）优先级最高（即便 maxStacks 恰为 5 也不会同帧双报满层）；
 * - 首次修至 `upg.maxStacks`（且不是进化那一帧）判为 `'max'`。
 * 同一层重复施放、预览克隆（无新跨越）均返回 null，不会反复刷。
 */
export function detectSpellMilestone(
  upg: Upgrade, before: SpellStackSnapshot, stats: PlayerStats,
): SpellMilestoneInfo | null {
  const spellId = upg.effect.unlockSpell?.id;
  if (!spellId) return null;
  const spell = stats.spells.find(s => s.id === spellId);
  if (!spell) return null;
  const afterStacks = stats.spellStacks[spellId] ?? before.stacks + 1;

  let kind: SpellMilestoneKind | null = null;
  if (!before.evolved && spell.evolved === true) kind = 'evolve';
  else if (upg.maxStacks > 1 && afterStacks >= upg.maxStacks && before.stacks < upg.maxStacks) kind = 'max';

  if (!kind) return null;
  return {
    kind,
    spell,
    verdict: spellMilestoneVerdict(spell.element, kind),
    stacks: afterStacks,
    maxStacks: upg.maxStacks,
  };
}

/** 批次 G 天地异象手感参数集中定义，方便试玩后一句话微调 */
export const MILESTONE_FX_TUNING = {
  /** 屏幕四角五行墨云纹总时长（秒） */
  cloudDuration: 0.65,
  /** 墨云纹峰值 alpha（0 → 0.35 → 0） */
  cloudPeakAlpha: 0.35,
  /** 金色判词小匾总停留时长（秒） */
  plaqueDuration: 1.2,
  /** 云纹淡入秒数 */
  cloudFadeIn: 0.16,
  /** 判词匾淡入 / 淡出秒数 */
  plaqueFadeIn: 0.14,
  plaqueFadeOut: 0.28,
} as const;

export interface MilestoneFxSample {
  cloudAlpha: number;
  cloudScale: number;
  plaqueAlpha: number;
  /** 相对基准位的纵向偏移（淡入时由 -6 收至 0） */
  plaqueOffsetY: number;
}

/** 天地异象双包络纯函数：elapsed ≥ 各段总时长后精确归零 */
export function sampleMilestoneFx(elapsed: number): MilestoneFxSample {
  const t = MILESTONE_FX_TUNING;
  let cloudAlpha = 0;
  if (elapsed > 0 && elapsed < t.cloudDuration) {
    cloudAlpha = elapsed < t.cloudFadeIn
      ? (elapsed / t.cloudFadeIn) * t.cloudPeakAlpha
      : t.cloudPeakAlpha * (1 - (elapsed - t.cloudFadeIn) / (t.cloudDuration - t.cloudFadeIn));
  }
  const progress = Math.max(0, Math.min(1, elapsed / t.cloudDuration));

  let plaqueAlpha = 0;
  let plaqueOffsetY = -6;
  if (elapsed > 0 && elapsed < t.plaqueDuration) {
    if (elapsed < t.plaqueFadeIn) {
      const k = elapsed / t.plaqueFadeIn;
      plaqueAlpha = k;
      plaqueOffsetY = -6 * (1 - k);
    } else if (elapsed > t.plaqueDuration - t.plaqueFadeOut) {
      plaqueAlpha = Math.max(0, (t.plaqueDuration - elapsed) / t.plaqueFadeOut);
      plaqueOffsetY = 0;
    } else {
      plaqueAlpha = 1;
      plaqueOffsetY = 0;
    }
  }
  return { cloudAlpha, cloudScale: 0.94 + 0.1 * progress, plaqueAlpha, plaqueOffsetY };
}
