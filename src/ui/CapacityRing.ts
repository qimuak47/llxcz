/**
 * 叠加上限容量刻度环：环绕图标井绘制分段弧，表达「总共能叠几层、已叠几层」。
 *
 * 设计意图（批次 D 后续打磨）：
 * - 用「刻度段数」而不是「石碑底色」区分上限 4 与上限 8，不占用五行色 / 稀有度色的语义通道；
 * - 8 层按 4+4 分成两组弧，组间留更宽的角度缝，一眼按组读出 8，不用逐个数 8 个点；
 * - 已修习段点亮亮金、未修习段为暗金空槽；`maxStacks <= 0` 画完整细环代表「不限层数」。
 */
import Phaser from 'phaser';
import { stackPipGroups } from './UpgradeTier';

const LIT_COLOR = 0xf0d49a;
const EMPTY_COLOR = 0xc9a86a;

export function drawCapacityRing(
  g: Phaser.GameObjects.Graphics,
  cx: number, cy: number, radius: number,
  maxStacks: number, taken: number,
  opts: { lineWidth?: number } = {},
): void {
  if (maxStacks <= 0) {
    g.lineStyle(1.4, EMPTY_COLOR, 0.42);
    g.strokeCircle(cx, cy, radius);
    return;
  }

  const groups = stackPipGroups(maxStacks);
  const extraGroupGap = 0.85; // 组与组之间额外多出的「0.85 个槽位」角宽，拉开分组感
  const totalWeight = maxStacks + extraGroupGap * (groups.length - 1);
  const anglePerWeight = (Math.PI * 2) / totalWeight;
  const lw = opts.lineWidth ?? (radius >= 40 ? 3.6 : 3);

  // 底层极淡整环作轨道底衬，让断弧看起来是一套完整刻度盘
  g.lineStyle(1, EMPTY_COLOR, 0.16);
  g.strokeCircle(cx, cy, radius);

  let cursor = -Math.PI / 2; // 从正上方 12 点方向起顺时针排布
  let slotIndex = 0;
  for (const n of groups) {
    for (let k = 0; k < n; k++) {
      const a0 = cursor;
      const a1 = cursor + anglePerWeight;
      const span = a1 - a0;
      const start = a0 + span * 0.16;
      const end = a1 - span * 0.16;
      const lit = slotIndex < taken;
      g.lineStyle(lit ? lw + 0.8 : lw, lit ? LIT_COLOR : EMPTY_COLOR, lit ? 0.95 : 0.40);
      g.beginPath();
      g.arc(cx, cy, radius, start, end, false);
      g.strokePath();
      cursor = a1;
      slotIndex++;
    }
    cursor += anglePerWeight * extraGroupGap;
  }
}
