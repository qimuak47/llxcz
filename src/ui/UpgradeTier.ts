/**
 * 升级卡的**显示层**品阶：由 `rarity` + `maxStacks` 派生，不参与抽取权重。
 *
 * 单独成文件的理由与 `SpellConstants` 同一条：`ui/UpgradeCard` 引了 Phaser，
 * 验证脚本没法在纯 Node 下读它；而「四阶紫 / 八阶金」这组映射是要能被断言的数值。
 */
import { COLORS } from '../utils/colors';
import { Upgrade } from '../systems/UpgradeSystem';

/**
 * 堆叠上限档的标签。
 *
 * 池子里 7 个元素法术上限 4 次、商店法术上限 8 次，两者的 `rarity` 都是 epic ——
 * 只靠稀有度读不出「这张只能再叠 2 次」与「这张还能叠 5 次」的区别。
 */
export function stackTierLabel(upg: Upgrade): string | null {
  if (upg.rarity !== 'epic' || upg.maxStacks <= 0) return null;
  if (upg.maxStacks <= 4) return '仙品·四阶';
  if (upg.maxStacks >= 8) return '仙品·八阶';
  return null;
}

/** 品阶主题色：四阶紫、八阶金，凡品/灵品沿用原色 */
export function rarityColor(upg: Upgrade): number {
  if (upg.rarity === 'epic' && upg.maxStacks > 0 && upg.maxStacks <= 4) return COLORS.TEXT_TIER4;
  return upg.rarity === 'common' ? COLORS.ENEMY_WOLF
    : upg.rarity === 'rare' ? COLORS.PLAYER : COLORS.TEXT_GOLD;
}

export function rarityLabel(upg: Upgrade): string {
  return stackTierLabel(upg)
    ?? (upg.rarity === 'common' ? '凡品' : upg.rarity === 'rare' ? '灵品' : '仙品');
}

/** 「已修习 x 次」文案：有上限时带上限，玩家才能判断该不该再拿 */
export function stackText(upg: Upgrade, taken: number): string {
  return upg.maxStacks > 0 ? `已修习 ${taken} / ${upg.maxStacks} 次` : `已修习 ${taken} 次`;
}
