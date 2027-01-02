/**
 * 音效类别节流与音高微调（纯逻辑、不依赖 Web Audio / Phaser，可在 Node 中直接单测）。
 *
 * 设计口径（评审报告 P0-1）：
 * - 同一类别设最小发声间隔：命中 ≥40ms、击杀 ≥70ms、受击 ≥110ms、UI ≥45ms、警钟 ≥2500ms、爆种 ≥400ms、心跳 ≥1000ms、进化 ≥600ms；
 * - 同帧多怪命中只发一声，按窗口内累计命中数微调音高（±比例收窄在 1.00~1.24），绝不叠加振幅。
 */

export const SOUND_MIN_INTERVAL_MS = {
  hit: 40,
  kill: 70,
  hurt: 110,
  ui: 45,
  bell: 2500,
  burst: 400,
  /** 天劫 30s 警戒线每秒心跳鼓点（≥1s 节流） */
  heartbeat: 1000,
  /** 法术进化 / 满层上扬音（≥0.6s 节流） */
  evolve: 600,
} as const;

export type SoundChannel = keyof typeof SOUND_MIN_INTERVAL_MS;

export class SoundThrottle {
  private readonly lastPassAt = new Map<SoundChannel, number>();
  private readonly blockedSincePass = new Map<SoundChannel, number>();

  /**
   * 尝试通过一次节流。
   * 放行返回 `{ pass: true, count }`（count = 1 + 距上次放行期间被拦下的次数，封顶 9），拦截返回 `{ pass: false, count: 0 }`。
   */
  check(channel: SoundChannel, nowMs: number): { pass: boolean; count: number } {
    const prev = this.lastPassAt.get(channel) ?? Number.NEGATIVE_INFINITY;
    if (nowMs - prev < SOUND_MIN_INTERVAL_MS[channel]) {
      const n = Math.min(63, (this.blockedSincePass.get(channel) ?? 0) + 1);
      this.blockedSincePass.set(channel, n);
      return { pass: false, count: 0 };
    }
    const count = 1 + Math.min(8, this.blockedSincePass.get(channel) ?? 0);
    this.blockedSincePass.set(channel, 0);
    this.lastPassAt.set(channel, nowMs);
    return { pass: true, count };
  }

  reset(): void {
    this.lastPassAt.clear();
    this.blockedSincePass.clear();
  }
}

/** 同窗口多怪命中时的音高倍率：1.00 起步，最多升到 1.24，不改变振幅 */
export function hitPitchMultiplier(count: number): number {
  const extra = Math.max(0, Math.min(8, Math.floor(count) - 1));
  return 1 + extra * 0.03;
}
