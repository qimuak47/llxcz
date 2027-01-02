/**
 * 升级/法术卡的**显示层稀有度**与类别命名（纯函数、无 Phaser、无运行时依赖）。
 *
 * 批次 D（P0-6）解耦原则：
 * - 稀有度只由 `rarity` 决定：凡品（common）/ 灵品（rare）/ 仙品（epic），文案与颜色都不随 `maxStacks` 变化；
 *   叠加上限只由 `stackText` / 卡面「已修习 x/y」表达，不再伪装成「仙品·四阶 / 仙品·八阶」两种品阶。
 * - 每张升级卡同时给出类别前缀（法术 / 心法），避免与法宝的「凡品法宝」同名混淆。
 */

import type { Upgrade } from '../systems/UpgradeSystem';

export type UpgradeRarity = Upgrade['rarity'];

export interface RarityMeta {
  label: string;
  /** 主题色（数字）：卡框顶丝、徽章描边、图标井外圈 */
  color: number;
  /** 徽章文字色（#RRGGBB）：墨底切角牌上的高对比字色 */
  textHex: string;
}

/** 稀有度唯一色表：凡品墨灰金、灵品青瓷色、仙品赤金色（与叠加上限无关） */
export const RARITY_META: Record<UpgradeRarity, RarityMeta> = {
  common: { label: '凡品', color: 0xa89878, textHex: '#e2d8c0' },
  rare: { label: '灵品', color: 0x7ba69b, textHex: '#a8dec9' },
  epic: { label: '仙品', color: 0xd3b170, textHex: '#f0d49a' },
};

function metaOf(rarity: UpgradeRarity): RarityMeta {
  return RARITY_META[rarity] ?? RARITY_META.epic;
}

/** 稀有度徽章文案：只返回 凡品 / 灵品 / 仙品 */
export function rarityLabel(upg: { rarity: UpgradeRarity }): string {
  return metaOf(upg.rarity).label;
}

/** 稀有度主题色（数字）：与 `rarityLabel` 同一份映射 */
export function rarityColor(upg: { rarity: UpgradeRarity }): number {
  return metaOf(upg.rarity).color;
}

/** 稀有度徽章文字色（#RRGGBB）：三选一与坊市货牌共用 */
export function rarityTextColor(upg: { rarity: UpgradeRarity }): string {
  return metaOf(upg.rarity).textHex;
}

/** 卡牌类别前缀：带 `unlockSpell` 的是法术，其余属性/被动强化归为心法，避免裸写「凡品」歧义 */
export function upgradeCategoryLabel(upg: { effect?: { unlockSpell?: unknown } }): string {
  return upg.effect?.unlockSpell ? '法术' : '心法';
}

/** 「已修习 x 次」文案：有上限时带上限，玩家才能判断该不该再拿 */
export function stackText(upg: { maxStacks: number }, taken: number): string {
  return upg.maxStacks > 0 ? `已修习 ${taken} / ${upg.maxStacks} 次` : `已修习 ${taken} 次`;
}

/** 进化触发所需叠层数（与 `UpgradeSystem.applyUpgrade` 的 `stacks === 5` 同源口径） */
export const EVOLUTION_STACK_THRESHOLD = 5;

/** 卡面显示用「当前/上限」短读数：如 `0/4`、`2/8`；无上限显示 `∞` */
export function stackRatioText(upg: { maxStacks: number }, taken: number): string {
  return upg.maxStacks > 0 ? `${taken}/${upg.maxStacks}` : '∞';
}

/**
 * 容量刻度环的分组：按每组最多 4 格均分。
 * 例：4 → `[4]`（一组四格），8 → `[4, 4]`（两组四格，一眼数清不用逐个数 8 个），6 → `[3, 3]`。
 */
export function stackPipGroups(maxStacks: number): number[] {
  if (maxStacks <= 0) return [];
  const groupCount = Math.ceil(maxStacks / 4);
  const base = Math.floor(maxStacks / groupCount);
  const rem = maxStacks % groupCount;
  return Array.from({ length: groupCount }, (_, i) => base + (i < rem ? 1 : 0));
}

/** 「5层进化」小签：仅当法术可叠至进化层数（带 unlockSpell 且上限 >= 5）时返回，否则 null */
export function spellEvolutionTag(
  upg: { maxStacks: number; effect?: { unlockSpell?: unknown } },
): string | null {
  return upg.effect?.unlockSpell && upg.maxStacks >= EVOLUTION_STACK_THRESHOLD
    ? `${EVOLUTION_STACK_THRESHOLD}层进化`
    : null;
}

/** 坊市行卡 meta 行文案：可进化显示「5层进化 · 0/8」，否则「法术/心法 · 0/4」 */
export function shopMetaLabel(
  upg: { maxStacks: number; effect?: { unlockSpell?: unknown } },
  taken: number,
): string {
  const tag = spellEvolutionTag(upg);
  return `${tag ?? upgradeCategoryLabel(upg)} · ${stackRatioText(upg, taken)}`;
}

/** 三选一 / 坊市分隔线内嵌标签：可进化时附「5层进化」，compact 模式省略类别前缀防窄卡超宽 */
export function cardRuleLabel(
  upg: { maxStacks: number; effect?: { unlockSpell?: unknown } },
  opts: { compact?: boolean } = {},
): string {
  const tag = spellEvolutionTag(upg);
  if (!tag) return upgradeCategoryLabel(upg);
  return opts.compact ? tag : `${upgradeCategoryLabel(upg)} · ${tag}`;
}
