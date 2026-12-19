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

/** 全角字符（汉字 + 中文标点 + 全角符号）：宽度按 1 个汉字算 */
const FULL_WIDTH = /[\u2e80-\u9fff\uf900-\ufaff\uff00-\uffef]/;
/** 收尾标点：绝不能出现在行首，粘到前一个 token 后面 */
const CLOSERS = /[，。、；：！？）」』】》〉·]/;
/** 起始标点：绝不能出现在行尾，和后一个 token 合并 */
const OPENERS = /[（「『【《〈]/;
/** 数字 / 英文 / 百分号：连续串不拆（「每 15 秒」不能断成「每 1 / 5 秒」） */
const RUN = /[0-9A-Za-z.%+\-]/;

/** 估算一段文字的宽度（全角 1 / 半角 0.5） */
function estWidth(s: string): number {
  let w = 0;
  for (const ch of s) w += FULL_WIDTH.test(ch) ? 1 : 0.5;
  return w;
}

/**
 * 按「全角 1 / 半角 0.5」估算宽度做折行（中文文本在固定宽度下的手工折行）。
 *
 * v1.2.34 起从「数够字数就硬断」改成 token 折行，三条规矩：
 *   1. **数字 / 英文连续串不拆**：「每 15 秒」断成「每 1 / 5 秒」读起来像错字；
 *   2. **标点不落错边**：收尾标点（，。）」）跟前一字走，起始标点（（「）跟后一字走，
 *      不会出现「，不受…」这种行首逗号；
 *   3. **不留孤字行**：末行只剩一两个字时，从上一行匀一个 token 下来。
 *
 * 旧实现把中文标点也按半角（0.5）估宽：一行 12 字里夹 4 个全角标点就多出 2 个字的
 * 宽度，描述会顶到卡片边缘甚至溢出 —— 这就是「文字过长 / 看起来没分行」的来源。
 *
 * 文本里自带的 `\n` 会被保留：先按它切段，再逐段折行。
 */
export function wrapByChars(text: string, charsPerLine: number): string {
  const out: string[] = [];
  for (const seg of text.split('\n')) {
    const chars = [...seg];
    // 1) 切 token
    const tokens: string[] = [];
    for (let i = 0; i < chars.length; i++) {
      const ch = chars[i];
      const last = tokens[tokens.length - 1];
      if (last !== undefined) {
        const prevCh = last[last.length - 1];
        if (RUN.test(ch) && RUN.test(prevCh)) { tokens[tokens.length - 1] = last + ch; continue; }
        if (CLOSERS.test(ch)) { tokens[tokens.length - 1] = last + ch; continue; }
      }
      if (OPENERS.test(ch) && i + 1 < chars.length) { tokens.push(ch + chars[i + 1]); i++; continue; }
      tokens.push(ch);
    }
    // 2) 贪心装行
    const lines: string[][] = [];
    let cur: string[] = [];
    let curW = 0;
    for (const tk of tokens) {
      const w = estWidth(tk);
      if (cur.length > 0 && curW + w > charsPerLine + 1e-6) {
        lines.push(cur);
        cur = [tk];
        curW = w;
      } else {
        cur.push(tk);
        curW += w;
      }
    }
    if (cur.length > 0) lines.push(cur);
    // 3) 末行回补：末行短于半行就从前一行匀 token（不留「成影响）」这种孤字行）
    const minLast = Math.max(3, charsPerLine * 0.5);
    for (let i = lines.length - 1; i >= 1; i--) {
      for (let guard = 0; guard < 4; guard++) {
        const last = lines[i];
        const prev = lines[i - 1];
        if (estWidth(last.join('')) >= minLast || prev.length <= 1) break;
        const moved = prev[prev.length - 1];
        if (estWidth(prev.slice(0, -1).join('')) < 4) break;
        prev.pop();
        last.unshift(moved);
      }
    }
    out.push(...lines.map(l => l.join('').trim()));
  }
  return out.join('\n');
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
