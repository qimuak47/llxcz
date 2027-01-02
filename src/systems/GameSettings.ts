/**
 * 玩家本地设置（音量 / 静音 / 震屏强度）——Phaser 无关层，可在纯 Node 中直接验证。
 *
 * 只有一份内存态与一处 localStorage key；音效（SoundFx）与震屏（shakeCamera）都从这里取值，
 * 修改后立即通知订阅者生效，并持久化到下次启动。
 */

export interface GameSettingsData {
  /** 主音量倍率 0~1（乘在现有 0.22 混音总线之上，不改变原有音色配比） */
  volume: number;
  muted: boolean;
  /** 震屏强度倍率：1 标准 / 0.5 轻柔 / 0 关闭 */
  shakeScale: number;
}

export const DEFAULT_GAME_SETTINGS: GameSettingsData = {
  volume: 1,
  muted: false,
  shakeScale: 1,
};

export const GAME_VOLUME_STEPS: readonly number[] = [1, 0.75, 0.5, 0.25];
export const GAME_SHAKE_STEPS: readonly number[] = [1, 0.5, 0];

export const GAME_SETTINGS_STORAGE_KEY = 'laolei_game_settings_v1';

const clamp01 = (n: number): number => (Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 1);

/** 从持久化字符串还原设置（非法字段逐项回退默认值，不整份丢弃合法项） */
export function loadGameSettings(raw: string | null): GameSettingsData {
  if (!raw) return { ...DEFAULT_GAME_SETTINGS };
  try {
    const obj = JSON.parse(raw) as Partial<Record<keyof GameSettingsData, unknown>>;
    const volume = typeof obj.volume === 'number' ? clamp01(obj.volume) : DEFAULT_GAME_SETTINGS.volume;
    const muted = typeof obj.muted === 'boolean' ? obj.muted : DEFAULT_GAME_SETTINGS.muted;
    const shakeScale = typeof obj.shakeScale === 'number' ? clamp01(obj.shakeScale) : DEFAULT_GAME_SETTINGS.shakeScale;
    return { volume, muted, shakeScale };
  } catch {
    return { ...DEFAULT_GAME_SETTINGS };
  }
}

function storageRead(): string | null {
  try {
    return globalThis.localStorage?.getItem(GAME_SETTINGS_STORAGE_KEY) ?? null;
  } catch {
    return null;
  }
}

function storageWrite(value: string): void {
  try {
    globalThis.localStorage?.setItem(GAME_SETTINGS_STORAGE_KEY, value);
  } catch {
    // 隐私模式 / 存储满：本次会话内设置仍然生效，不抛异常打断游戏
  }
}

let cached: GameSettingsData | null = null;
const listeners = new Set<(s: GameSettingsData) => void>();

export function getGameSettings(): GameSettingsData {
  if (!cached) cached = loadGameSettings(storageRead());
  return cached;
}

export function updateGameSettings(patch: Partial<GameSettingsData>): GameSettingsData {
  const prev = getGameSettings();
  const next: GameSettingsData = {
    volume: patch.volume !== undefined ? clamp01(patch.volume) : prev.volume,
    muted: patch.muted !== undefined ? Boolean(patch.muted) : prev.muted,
    shakeScale: patch.shakeScale !== undefined ? clamp01(patch.shakeScale) : prev.shakeScale,
  };
  cached = next;
  storageWrite(JSON.stringify(next));
  for (const fn of [...listeners]) {
    try { fn({ ...next }); } catch { /* 单个订阅者异常不影响其余订阅者 */ }
  }
  return next;
}

export function onGameSettingsChange(cb: (s: GameSettingsData) => void): () => void {
  listeners.add(cb);
  return () => { listeners.delete(cb); };
}

/** 循环到下一档（用于暂停菜单点击切换，返回新索引对应的值） */
export function cycleStep(steps: readonly number[], current: number): number {
  const i = steps.indexOf(current);
  return steps[(i < 0 ? 0 : i + 1) % steps.length];
}

/** 统一震屏入口：按设置缩放强度；关闭震屏时不调用相机震动 */
export function shakeCamera(
  cam: { shake(duration: number, intensity: number): void },
  durationMs: number,
  intensity: number,
): void {
  const scale = getGameSettings().shakeScale;
  if (scale <= 0) return;
  cam.shake(durationMs, intensity * scale);
}
