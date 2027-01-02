/**
 * 一次性情境微引导标记（批次 G / P2-3）。
 *
 * 纯逻辑、零 Phaser 依赖，可在 Node 中用内存 storage 直接单测。
 * 通过 `localStorage` 持久化「每类提示账号生涯只弹 1 次」：
 * 读取或写入异常（隐私模式 / 沙箱禁用存储）一律静默降级为「只按内存去重、绝不抛错打断游戏」。
 */

export type GuideHintId = 'shop-first' | 'burst-ready' | 'mortal-fragile';

export const GUIDE_HINTS_STORAGE_KEY = 'laolei_guide_hints_v1';

export interface KeyValueStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** 无持久存储时的进程内兜底（同一局内也不会重复弹） */
const memoryFallback = new Set<GuideHintId>();

function resolveStorage(explicit?: KeyValueStorageLike | null): KeyValueStorageLike | null {
  if (explicit) return explicit;
  try {
    const g = globalThis as { localStorage?: KeyValueStorageLike };
    return g.localStorage ?? null;
  } catch {
    return null;
  }
}

function readShownSet(storage: KeyValueStorageLike | null): Set<string> {
  const set = new Set<string>(memoryFallback);
  if (!storage) return set;
  try {
    const raw = storage.getItem(GUIDE_HINTS_STORAGE_KEY);
    if (!raw) return set;
    const arr = JSON.parse(raw);
    if (Array.isArray(arr)) for (const id of arr) if (typeof id === 'string') set.add(id);
  } catch { /* 损坏 JSON 视为未展示 */ }
  return set;
}

export function hasShownGuideHint(id: GuideHintId, storage?: KeyValueStorageLike | null): boolean {
  return readShownSet(resolveStorage(storage)).has(id);
}

/** 标记已展示；返回 true 表示这是本次「首次」展示（可用于触发提示，false 则直接跳过） */
export function tryConsumeGuideHint(id: GuideHintId, storage?: KeyValueStorageLike | null): boolean {
  const store = resolveStorage(storage);
  const shown = readShownSet(store);
  if (shown.has(id)) return false;
  shown.add(id);
  memoryFallback.add(id);
  if (store) {
    try {
      // 只持久化已知合法 id，避免外部脏数据无限膨胀
      const valid = [...shown].filter(v => v === 'shop-first' || v === 'burst-ready' || v === 'mortal-fragile');
      store.setItem(GUIDE_HINTS_STORAGE_KEY, JSON.stringify(valid));
    } catch { /* 存储已满或禁用：内存兜底已记录 */ }
  }
  return true;
}
