/**
 * 内嵌碑刻宋体（思源宋体 / Noto Serif SC Regular 400 + Bold 700 子集，SIL Open Font License 1.1）
 *
 * 为什么不用纯系统字体栈：Windows 常退回宋体点阵 / 微软雅黑，手机端各机型衬线字体也不一致。
 * 两个字重子集使用**完全相同的字符集**（全项目字符串字面量汉字 + 常用标点/干支/五行字，各约 205KB woff2），
 * 由 fontTools 实例化可变字体 wght=400 / wght=700 生成：
 *   - Regular 注册 weight '400' → `fontFamily: FONT_SERIF` 且不设粗体的正文、诗句、副标题；
 *   - Bold    注册 weight '600 900' → `fontStyle: 'bold'` 的标题、卡名、大字。
 * 在 Phaser 创建任何 Text 之前加载（`main.ts` 带超时兜底 await），杜绝开局后字体跳变。
 */
import fontRegularUrl from '../assets/fonts/llxcz-serif-regular.woff2';
import fontBoldUrl from '../assets/fonts/llxcz-serif-bold.woff2';

export const SERIF_FAMILY_NAME = 'LLXCZ Serif';
export const EMBEDDED_SERIF_STACK = `"${SERIF_FAMILY_NAME}", "Noto Serif CJK SC", "Noto Serif SC", "Songti SC", SimSun, serif`;

let loadPromise: Promise<boolean> | null = null;

/** 幂等加载两个字重；超时或环境不支持时返回 false 并静默回退到系统宋体，绝不阻塞开局 */
export function loadEmbeddedSerifFont(timeoutMs = 3000): Promise<boolean> {
  if (loadPromise) return loadPromise;
  loadPromise = (async () => {
    try {
      if (typeof FontFace === 'undefined' || typeof document === 'undefined' || !document.fonts) {
        return false;
      }
      const mkFace = (url: string, weight: string): Promise<boolean> =>
        new FontFace(SERIF_FAMILY_NAME, `url("${url}") format("woff2")`, { weight, style: 'normal', display: 'block' })
          .load()
          .then((loaded) => {
            document.fonts.add(loaded);
            return true;
          });
      const loadTask = Promise.all([
        mkFace(fontRegularUrl, '400'),
        mkFace(fontBoldUrl, '600 900'),
      ]).then((results) => results.every(Boolean));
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
