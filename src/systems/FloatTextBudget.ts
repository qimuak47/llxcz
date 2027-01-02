/**
 * 伤害飘字三级配额与 DoT 滚动合并规则（Phaser-free 纯逻辑，可 A 道单测）。
 *
 * 三级优先级：
 *   - `major`（暴击 / 五行克制 / 大额关键伤害）：24–30px，预留至少 20% 池名额，**池满绝不因普通字丢失**；
 *   - `normal`（普通有效命中）：13px，同目标滚动合并，可驱逐更老的 dot 腾位；
 *   - `dot`（刮伤 / DoT 小额 1~3 点）：11px、alpha 0.78，池子或非 major 名额满时直接舍弃新 dot。
 */

export type FloatPriority = 'dot' | 'normal' | 'major';

export const FLOAT_TEXT_MAX = 24;
/** 非 major 最多占用 19 个槽位，固定为 major 预留 5 个（20.8% ≥ 20%） */
export const FLOAT_NON_MAJOR_CAP = 19;
/** 持续伤害合并窗口（秒）：窗口内持续命中同一目标只滚动累加，不重复冒新字 */
export const DOT_MERGE_WINDOW_S = 0.55;

export interface FloatSlotMeta {
  priority: FloatPriority;
  /** 单调递增序号，越大越新，用于找「最老」 */
  seq: number;
}

export type FloatAdmission =
  | { action: 'push' }
  | { action: 'evict'; index: number }
  | { action: 'drop' };

/** 合并累计伤害后 dot 字号阶梯（11 → 13 → 15，上限 15 始终低于 major 24–30） */
export function dotFontSizeForTotal(amount: number): number {
  if (amount >= 120) return 15;
  if (amount >= 40) return 13;
  return 11;
}

function oldestIndexOf(list: readonly FloatSlotMeta[], pred: (p: FloatPriority) => boolean): number {
  let best = -1;
  let bestSeq = Number.POSITIVE_INFINITY;
  for (let i = 0; i < list.length; i++) {
    if (pred(list[i].priority) && list[i].seq < bestSeq) {
      best = i;
      bestSeq = list[i].seq;
    }
  }
  return best;
}

/** 决定一个新飘字能否进池、驱逐谁，或直接丢弃 */
export function admitFloatText(list: readonly FloatSlotMeta[], incoming: FloatPriority): FloatAdmission {
  const nonMajorCount = list.reduce((n, s) => n + (s.priority !== 'major' ? 1 : 0), 0);

  if (incoming === 'major') {
    if (list.length < FLOAT_TEXT_MAX) return { action: 'push' };
    // 池满：优先驱逐最老的 dot，其次最老的 normal；全是大字才放弃新来的
    const idxDot = oldestIndexOf(list, (p) => p === 'dot');
    if (idxDot >= 0) return { action: 'evict', index: idxDot };
    const idxNormal = oldestIndexOf(list, (p) => p === 'normal');
    if (idxNormal >= 0) return { action: 'evict', index: idxNormal };
    return { action: 'drop' };
  }

  // 非 major：先保证总量与非 major 预留配额都不超
  const overTotal = list.length >= FLOAT_TEXT_MAX;
  const overNonMajor = nonMajorCount >= FLOAT_NON_MAJOR_CAP;

  if (incoming === 'dot') {
    // 新 dot 不挤别人，超额直接放弃（避免同位置数字互相闪烁替换）
    if (overTotal || overNonMajor) return { action: 'drop' };
    return { action: 'push' };
  }

  // normal：非 major 超额时优先腾掉一个 dot；没有 dot 可腾且非 major 已满则放弃（不侵占 major 预留位）
  if (overNonMajor) {
    const idxDot = oldestIndexOf(list, (p) => p === 'dot');
    if (idxDot >= 0) return { action: 'evict', index: idxDot };
    return { action: 'drop' };
  }
  if (overTotal) {
    // 理论上 overNonMajor 先触发；兜底再腾 dot
    const idxDot = oldestIndexOf(list, (p) => p === 'dot');
    if (idxDot >= 0) return { action: 'evict', index: idxDot };
    return { action: 'drop' };
  }
  return { action: 'push' };
}
