import { RENDER_SCALE } from './render';
/**
 * 移动端安全区适配（刘海屏 / 底部横条 / 圆角）
 *
 * index.html 已声明 viewport-fit=cover，因此浏览器会把内容延伸到刘海与 Home Indicator 之下。
 * 本模块读取 CSS env(safe-area-inset-*) 的实际像素值，供 HUD 布局避让。
 *
 * 注意：Phaser 的 scale.width/height 是 CSS 像素，与 env() 单位一致，无需换算。
 */

/** 安全区内边距（CSS 像素），不支持的浏览器回退为 0 */
export interface SafeAreaInsets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

const ZERO: SafeAreaInsets = { top: 0, right: 0, bottom: 0, left: 0 };

let cached: SafeAreaInsets | null = null;

/**
 * 读取当前安全区内边距。
 * 优先使用 env(safe-area-inset-*)；浏览器不支持时返回 0。
 */
export function getSafeAreaInsets(): SafeAreaInsets {
  if (cached) return cached;
  if (typeof window === 'undefined' || !window.getComputedStyle) {
    cached = ZERO;
    return cached;
  }
  try {
    const probe = document.createElement('div');
    probe.style.cssText = [
      'position:fixed',
      'top:0', 'left:0',
      'width:0', 'height:0',
      'visibility:hidden',
      'pointer-events:none',
      'padding-top:env(safe-area-inset-top, 0px)',
      'padding-right:env(safe-area-inset-right, 0px)',
      'padding-bottom:env(safe-area-inset-bottom, 0px)',
      'padding-left:env(safe-area-inset-left, 0px)',
    ].join(';');
    document.body.appendChild(probe);
    const cs = window.getComputedStyle(probe);
    const parse = (v: string): number => {
      const n = parseFloat(v);
      return Number.isFinite(n) ? n : 0;
    };
    cached = {
      top: parse(cs.paddingTop),
      right: parse(cs.paddingRight),
      bottom: parse(cs.paddingBottom),
      left: parse(cs.paddingLeft),
    };
    document.body.removeChild(probe);
  } catch {
    cached = ZERO;
  }
  return cached;
}

/** 清除缓存（横竖屏切换后安全区可能变化，需重新读取） */
export function invalidateSafeAreaCache(): void {
  cached = null;
}

/**
 * 安全区感知的屏幕尺寸：扣除安全区后的可用区域。
 * 用于判断「有效可视区域」与布局基准。
 */
export function getSafeViewport(scale: { width: number; height: number }): {
  x: number;
  y: number;
  width: number;
  height: number;
} {
  const insets = getSafeAreaInsets();
  // scale.width/height 是渲染尺寸（CSS × RENDER_SCALE），安全区是 CSS 像素，先换算
  const w = scale.width / RENDER_SCALE;
  const h = scale.height / RENDER_SCALE;
  return {
    x: insets.left,
    y: insets.top,
    width: Math.max(1, w - insets.left - insets.right),
    height: Math.max(1, h - insets.top - insets.bottom),
  };
}
