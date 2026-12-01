/**
 * 通用文本与时间格式化工具
 * 统一原先散落在各场景中的重复实现
 */

/**
 * 坊市货币名称（单一来源）。
 *
 * 与「击杀数」彻底分离：击杀只作统计，坊市消费只认这个货币。
 * 主流程 HUD 与坊市面板都从这里取名字，改名只需改这一处。
 */
export const COIN_NAME = '灵钱';

/**
 * 按汉字数量换行（2个非汉字算1个汉字）
 * 用于中文文本在固定宽度下的手动折行
 */
export function wrapByChars(text: string, charsPerLine: number): string {
  let result = '';
  let count = 0;
  const chars = [...text];
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    result += ch;
    if (/[\u4e00-\u9fff]/.test(ch)) {
      count += 1;
    } else {
      count += 0.5;
    }
    if (count >= charsPerLine) {
      // 不在数字 / 英文词中间断行：「每 15 秒」被拆成「每 1 / 5 秒」读起来像错字。
      // 允许这一行多放一两个半角字符，等这串连续字符结束再换行。
      const next = chars[i + 1];
      if (next && /[0-9A-Za-z.%]/.test(ch) && /[0-9A-Za-z.%]/.test(next)) continue;
      result += '\n';
      count = 0;
    }
  }
  return result;
}

/**
 * 将秒数格式化为 m:ss
 * @param sec 秒数
 * @param padMinutes 是否将分钟补足两位（默认 false，60分钟显示为 60:00 而非 1:00:00）
 */
export function formatTime(sec: number, padMinutes = false): string {
  const total = Math.max(0, Math.floor(sec));
  const m = Math.floor(total / 60);
  const s = total % 60;
  if (padMinutes) {
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  }
  return `${m}:${s.toString().padStart(2, '0')}`;
}

/**
 * 数值文本：压掉浮点尾数，整数不带小数点。
 *
 * 为什么需要它：法术的 value / range 会随着叠加反复相乘（×1.1、×1.3…），
 * 直接插进模板字符串就会出现「治疗 65.90000000000001」这种尾巴；
 * 玩家看到的应该是 65.9。UI 里凡是「把算出来的数写进文本」的地方都走这里，
 * 不要各自 `toFixed`——`toFixed` 会把整数 30 显示成 30.00。
 *
 * @param value  原始数值
 * @param digits 最多保留的小数位（默认 2，够表达所有倍率；末尾的 0 会被去掉）
 */
export function fmtNum(value: number, digits = 2): string {
  if (!Number.isFinite(value)) return '∞';
  const factor = 10 ** digits;
  const rounded = Math.round(value * factor) / factor;
  const s = rounded.toFixed(digits);
  if (!s.includes('.')) return s;
  return s.replace(/0+$/, '').replace(/\.$/, '');
}
