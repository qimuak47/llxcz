/**
 * 第三批 #15 · 镜头可选包（前瞻偏移 + 大招轻推近，纯计算 Phaser-free）
 *
 * 规则口径（美术评审报告 #15）：
 * - 移动方向前瞻偏移 15~20px：指数阻尼平滑跟随，低速回中阈值 + 残差吸附防抖；
 * - 大招释放时 zoom 倍率 1 → 1.03 → 1（400ms 正弦往返）；
 * - 与震屏强度互斥：震屏强度达到 heavy 档及以上时跳过推近，推近途中触发 heavy 也立即收回；
 * - 超采样兼容（S = RENDER_SCALE）：
 *   S = 1 时相机 origin = 0.5、baseZoom = 1、baseFollowOffset = (0, 0)；
 *   S > 1 时相机 origin = 0、baseZoom = S、baseFollowOffset = (viewW/2, viewH/2)。
 *   实测映射关系下取 `zoom = baseZoom * zMul`、`followOffset = (baseOffset - lookAhead) / zMul`，
 *   玩家屏幕坐标始终只随 lookAhead 平移（不随 zMul 漂移），超采样前后所见一致。
 */

export const CAMERA_PACK_TUNING = {
  lookAheadEnabled: true,
  /** 前瞻最大偏移（px，报告口径 15~20） */
  lookAheadMaxPx: 18,
  /** 开始给前瞻的最小移动速度（px/s），低于视为停步回中 */
  lookAheadMinSpeed: 28,
  /** 指数阻尼速率（1/s），越大跟得越快 */
  lookAheadDamping: 8,
  /** 回中残差吸附阈值（px），小于该值直接归零防微抖 */
  lookAheadSnapPx: 0.12,
  ultZoomPushEnabled: true,
  ultZoomPeak: 1.03,
  ultZoomDurationMs: 400,
  /** heavy 档震屏强度阈值：低于它的小抖动不阻挡推近 */
  heavyShakeIntensity: 0.0055,
  /** 低于 heavy 强度但持续时长达到该值（ms）也视为重震屏（对齐 tierForLegacyShake） */
  heavyShakeDurationMs: 130,
  /** heavy/ultimate 震屏触发后的互斥冷却窗（ms），防止刚震完又补推近打架 */
  shakeSuppressWindowMs: 320,
} as const;

export interface CameraVec2 { x: number; y: number }

/** 移动速度 → 前瞻目标偏移（未阻尼的目标值；方向与速度方向一致） */
export function lookAheadTarget(
  vx: number, vy: number,
  maxPx = CAMERA_PACK_TUNING.lookAheadMaxPx,
  minSpeed = CAMERA_PACK_TUNING.lookAheadMinSpeed,
): CameraVec2 {
  const sp = Math.hypot(vx, vy);
  if (!(sp > 0) || sp < minSpeed) return { x: 0, y: 0 };
  return { x: (vx / sp) * maxPx, y: (vy / sp) * maxPx };
}

/** 单帧阻尼推进前瞻偏移（dtSec 秒，指数平滑与帧率无关） */
export function stepLookAhead(
  cur: CameraVec2, target: CameraVec2, dtSec: number,
  damping = CAMERA_PACK_TUNING.lookAheadDamping,
  snapPx = CAMERA_PACK_TUNING.lookAheadSnapPx,
): CameraVec2 {
  if (dtSec <= 0) return { x: cur.x, y: cur.y };
  const a = 1 - Math.exp(-damping * dtSec);
  let x = cur.x + (target.x - cur.x) * a;
  let y = cur.y + (target.y - cur.y) * a;
  if (target.x === 0 && target.y === 0 && Math.hypot(x, y) < snapPx) {
    x = 0;
    y = 0;
  }
  return { x, y };
}

/** 大招推近倍率：1 → peak → 1（正弦往返），起止严格为 1 */
export function ultZoomMultiplier(
  elapsedMs: number,
  durationMs = CAMERA_PACK_TUNING.ultZoomDurationMs,
  peak = CAMERA_PACK_TUNING.ultZoomPeak,
): number {
  if (durationMs <= 0 || elapsedMs < 0 || elapsedMs >= durationMs) return 1;
  return 1 + (peak - 1) * Math.sin(Math.PI * (elapsedMs / durationMs));
}

/** 判断实时震屏特效是否达到 heavy 档及以上（Phaser Shake.intensity 为 Vector2，传其 x 分量） */
export function isHeavyShakeEffect(
  running: boolean, intensityX: number, durationMs: number,
  cfg = CAMERA_PACK_TUNING,
): boolean {
  if (!running) return false;
  return intensityX >= cfg.heavyShakeIntensity || durationMs >= cfg.heavyShakeDurationMs;
}

/** 合成相机 followOffset（前瞻世界 px 与推近倍率解耦，S=1 与 S>1 通用） */
export function composeFollowOffset(
  baseOffX: number, baseOffY: number, lookX: number, lookY: number, zMul: number,
): CameraVec2 {
  const z = zMul > 0 ? zMul : 1;
  return { x: (baseOffX - lookX) / z, y: (baseOffY - lookY) / z };
}
