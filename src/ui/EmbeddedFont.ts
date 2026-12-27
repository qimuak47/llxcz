/**
 * 内嵌碑刻宋体（思源宋体 Bold 子集，SIL Open Font License 1.1）
 *
 * 为什么不用纯系统字体栈：Windows 常退回宋体点阵 / 微软雅黑，手机端各机型衬线字体也不一致；
 * 子集只含游戏内字符串出现的汉字 + ASCII（约 197KB woff2），在 Phaser 创建任何 Text 之前加载。
 */
import fontUrl from '../assets/fonts/llxcz-serif-bold.woff2';

export const SERIF_FAMILY_NAME = 'LLXCZ Serif';
export const EMBEDDED_SERIF_STACK = `"${SERIF_FAMILY_NAME}", "Noto Serif CJK SC", "Noto Serif SC", "Songti SC", SimSun, serif`;

let loadPromise: Promise<boolean> | null = null;

/** 幂等加载；超时或环境不支持时返回 false 并静默回退到系统宋体，绝不阻塞开局 */
export function loadEmbeddedSerifFont(timeoutMs = 2500): Promise<boolean> {
  if (loadPromise) return loadPromise;
  loadPromise = (async () => {
    try {
      if (typeof FontFace === 'undefined' || typeof document === 'undefined' || !document.fonts) {
        return false;
      }
      const face = new FontFace(
        SERIF_FAMILY_NAME,
        `url("${fontUrl}") format("woff2")`,
        { weight: '400 900', style: 'normal', display: 'block' },
      );
      const loadTask = face.load().then((loaded) => {
        document.fonts.add(loaded);
        return true;
      });
      const timeoutTask = new Promise<boolean>((resolve) => {
        setTimeout(() => resolve(false), timeoutMs);
      });
      return await Promise.race([loadTask, timeoutTask]);
    } catch {
      return false;
    }
  })();
  return loadPromise;
}
