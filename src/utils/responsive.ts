/**
 * 响应式尺寸工具
 * 以 960×540 为横屏基准，按视口尺寸缩放固定像素的字号与图形尺寸，
 * 使 UI 在窄屏（竖屏手机）与宽屏（桌面）下都保持合理比例。
 */

/** 横屏基准尺寸 */
export const BASE_W = 960;
export const BASE_H = 540;

/**
 * 计算 UI 缩放系数。
 * 取视口短边与基准短边的比值，并夹在合理区间内，
 * 避免超宽屏把元素放得过大、过窄屏缩得过小。
 */
export function uiScale(width: number, height: number, min = 0.55, max = 1.25): number {
  const shortSide = Math.min(width, height);
  return Math.max(min, Math.min(max, shortSide / BASE_H));
}

/** 按缩放系数计算字号（像素） */
export function scaledFont(basePx: number, scale: number): string {
  return `${Math.round(basePx * scale)}px`;
}

/** 按缩放系数计算描边宽度 */
export function scaledStroke(basePx: number, scale: number): number {
  return Math.max(1, Math.round(basePx * scale));
}
