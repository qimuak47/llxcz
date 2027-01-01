/**
 * 法宝合成表系统 - 独立模块
 * 遵循开闭原则：不修改现有类，通过组合方式扩展
 *
 * 合成规则：
 * 3青木符 → 1灵山竹杖
 * 3寒冰玉 → 1玄冰寒玉
 * 3烈火珠 → 1九转火丹
 * 3庚金钉 → 1天罡金剑
 * 3厚土印 → 1地脉灵珠
 * (2聚灵佩+1疾风环) → 1万灵宝匣
 * (1疾风环+2雷鸣指环) → 1风雷拳套
 * 3斩妖符 → 1召雷符
 * 3噬魂幡 → 1移花接木龛
 * 3灵山竹杖 → 1月彩花芍氅
 * 3玄冰寒玉 → 1混沌玄冰
 * 3九转火丹 → 1焚天火莲
 * 3天罡金剑 → 1诛仙金锋
 * 3地脉灵珠 → 1镇岳神石
 * 3召雷符 → 1灭世雷劫
 * (2万灵宝匣+1风雷拳套) → 1造化玉碟
 * (2风雷拳套+1召雷符) → 1太虚交翦
 * (1灵山竹杖+1玄冰寒玉+1九转火丹+1天罡金剑+1地脉灵珠) → 1万剑归宗
 */
import type { Treasure } from './TreasureSystem';

/** 合成配方 */
export interface Recipe {
  /** 需要的材料：{ id: 数量 } */
  materials: { id: string; count: number }[];
  /** 合成产物 id */
  resultId: string;
  /** 合成产物名称 */
  resultName: string;
  /**
   * 聚灵佩替代路线专用：被替代的那一种五行人品法宝 id。
   * 有值 = 这条配方只在**手动合成页**出现，且用了 1 个聚灵佩顶替 1 个该材料。
   */
  substituteBaseId?: string;
}

/**
 * 合成执行结果摘要。
 * 只承诺产物的 id 与显示名；完整法宝属性由调用方按 `id` 从 `TREASURE_POOL` 查表获得。
 */
export interface SynthesisResult {
  id: string;
  name: string;
}

/** 全部合成配方 */
export const RECIPES: Recipe[] = [
  { materials: [{ id: 'h1', count: 3 }], resultId: 'e1', resultName: '灵山竹杖' },
  { materials: [{ id: 'h2', count: 3 }], resultId: 'e2', resultName: '玄冰寒玉' },
  { materials: [{ id: 'h3', count: 3 }], resultId: 'e3', resultName: '九转火丹' },
  { materials: [{ id: 'h4', count: 3 }], resultId: 'e4', resultName: '天罡金剑' },
  { materials: [{ id: 'h5', count: 3 }], resultId: 'e5', resultName: '地脉灵珠' },
  { materials: [{ id: 'h6', count: 2 }, { id: 'h7', count: 1 }], resultId: 'e6', resultName: '万灵宝匣' },
  { materials: [{ id: 'h8', count: 3 }], resultId: 'e8', resultName: '召雷符' },
  // 普攻攻速线：1 疾风环 + 2 雷鸣指环 → 1 风雷拳套（同时也是造化玉碟的材料）
  { materials: [{ id: 'h7', count: 1 }, { id: 'h10', count: 2 }], resultId: 'e10', resultName: '风雷拳套' },
  { materials: [{ id: 'e1', count: 3 }], resultId: 't1', resultName: '月彩花芍氅' },
  { materials: [{ id: 'e2', count: 3 }], resultId: 't2', resultName: '混沌玄冰' },
  { materials: [{ id: 'e3', count: 3 }], resultId: 't3', resultName: '焚天火莲' },
  { materials: [{ id: 'e4', count: 3 }], resultId: 't4', resultName: '诛仙金锋' },
  { materials: [{ id: 'e5', count: 3 }], resultId: 't5', resultName: '镇岳神石' },
  { materials: [{ id: 'e8', count: 3 }], resultId: 't7', resultName: '灭世雷劫' },
  // 万灵宝匣线与普攻攻速线合流：把「匣」的普攻伤害与「拳套」的攻速并到天品件上
  { materials: [{ id: 'e6', count: 2 }, { id: 'e10', count: 1 }], resultId: 't6', resultName: '造化玉碟' },
  // 风雷拳套线与召雷符合流：雷弹流终点件（攻速 + 法术频率 + 普攻斩杀）
  { materials: [{ id: 'e10', count: 2 }, { id: 'e8', count: 1 }], resultId: 't11', resultName: '太虚交翦' },
  { materials: [{ id: 'e7', count: 2 }, { id: 'e1', count: 1 }], resultId: 't9', resultName: '绿日光阴' },
  // 击杀回复线：3 面噬魂幡 → 1 座移花接木龛（固定回复 → 百分比回复）
  { materials: [{ id: 'h9', count: 3 }], resultId: 'e9', resultName: '移花接木龛' },
  // 击杀回复线的终点：3 座移花接木龛 → 1 件吞食天地（百分比回复 → 全伤害吸血）
  { materials: [{ id: 'e9', count: 3 }], resultId: 't10', resultName: '吞食天地' },
  { materials: [
    { id: 'e1', count: 1 }, { id: 'e2', count: 1 }, { id: 'e3', count: 1 },
    { id: 'e4', count: 1 }, { id: 'e5', count: 1 },
  ], resultId: 't8', resultName: '万剑归宗' },
];

/** 聚灵佩（人品·无五行）：手动合成时可顶替 1 个五行人品法宝 */
export const PENDANT_TREASURE_ID = 'h6';
/** 可被聚灵佩替代的五行人品法宝（青木符 / 寒冰玉 / 烈火珠 / 庚金钉 / 厚土印） */
export const PENDANT_SUBSTITUTE_BASE_IDS = ['h1', 'h2', 'h3', 'h4', 'h5'] as const;

/**
 * 聚灵佩的替代合成路线（**仅手动合成**使用）。
 *
 * 原配方是「3 个同门人品法宝 → 1 个五行地品法宝」，这里把其中 1 个换成聚灵佩：
 * 「2 个同门人品法宝 + 1 个聚灵佩 → 同一个地品法宝」。
 *
 * 三条硬约束：
 * - 必须真的有 2 个同门法宝（第 3 个才由聚灵佩顶），手里只有 1 个时不成立；
 * - 每条路线消耗 1 个聚灵佩，所以最多只列出「持有聚灵佩数量」条 ——
 *   否则玩家会以为一条聚灵佩能把 5 个方向全合一遍；
 * - 自动合成不走这里（`checkSynthesizable` 只读 `RECIPES`），聚灵佩在自动合成里
 *   仍然只按原配方当万灵宝匣的材料。
 */
export function pendantSubstituteRecipes(allTreasures: Treasure[], preferId?: string): Recipe[] {
  const countOf = (id: string): number =>
    allTreasures.filter(t => t && t.id === id && t.grade !== 'mortal').length;
  const pendants = countOf(PENDANT_TREASURE_ID);
  if (pendants <= 0) return [];

  const routes: Recipe[] = [];
  for (const baseId of PENDANT_SUBSTITUTE_BASE_IDS) {
    // 原配方（单一材料、3 个）就是这条替代路线的产物来源
    const base = RECIPES.find(r => r.materials.length === 1
      && r.materials[0].id === baseId && r.materials[0].count === 3);
    if (!base) continue;
    const owned = countOf(baseId);
    // 同门法宝够 3 个时走原配方就行，不必烧掉一个聚灵佩
    if (owned >= base.materials[0].count) continue;
    // 必须真有 2 个同门法宝（第 3 个才由聚灵佩顶）
    if (owned < 2) continue;
    routes.push({
      materials: [{ id: baseId, count: 2 }, { id: PENDANT_TREASURE_ID, count: 1 }],
      resultId: base.resultId,
      resultName: base.resultName,
      substituteBaseId: baseId,
    });
  }
  // 玩家正点着哪一种法宝，就先给哪一种；剩下的再按每条路线各烧 1 个聚灵佩截断，
  // 避免一条聚灵佩看起来能把五个方向全合一遍
  if (preferId) routes.sort((a, b) => (a.substituteBaseId === preferId ? -1 : 0) - (b.substituteBaseId === preferId ? -1 : 0));
  return routes.slice(0, pendants);
}

/**
 * 某种五行人品法宝能不能用「2 个同门 + 1 个聚灵佩」顶替合成（不受聚灵佩条数截断影响）。
 * 用于法宝栏呼吸光晕：发光的法宝点进去一定能看到那条替代路线。
 */
export function canSubstituteWithPendant(allTreasures: Treasure[], baseId: string): boolean {
  if (!(PENDANT_SUBSTITUTE_BASE_IDS as readonly string[]).includes(baseId)) return false;
  const count = allTreasures.filter(t => t && t.id === baseId && t.grade !== 'mortal').length;
  const pendants = allTreasures.filter(t => t && t.id === PENDANT_TREASURE_ID && t.grade !== 'mortal').length;
  return count === 2 && pendants > 0;
}

/**
 * 检查是否可以合成，返回可合成的配方列表
 * @param allTreasures 所有法宝（装备栏+背包）
 */
export function checkSynthesizable(allTreasures: Treasure[]): Recipe[] {
  const result: Recipe[] = [];
  for (const recipe of RECIPES) {
    let canSynth = true;
    for (const mat of recipe.materials) {
      // 凡品不能当任何配方的材料（它们没有升阶件，也不该被当成垫料）
      const count = allTreasures.filter(t => t.id === mat.id && t.grade !== 'mortal').length;
      if (count < mat.count) {
        canSynth = false;
        break;
      }
    }
    if (canSynth) result.push(recipe);
  }
  return result;
}

/**
 * 手动合成页专用：原配方 + 聚灵佩替代路线（自动合成**不要**用这个）。
 * @param allTreasures 所有法宝（装备栏+背包）
 */
export function checkManualSynthesizable(allTreasures: Treasure[], preferId?: string): Recipe[] {
  return [...checkSynthesizable(allTreasures), ...pendantSubstituteRecipes(allTreasures, preferId)];
}

/**
 * 执行合成：从法宝列表中移除材料并原地压缩背包，返回产物摘要（`SynthesisResult`，非空）。
 *
 * 调用契约（重要）：
 * - **调用前必须保证材料充足**（先过 `checkSynthesizable` / `countOf` 或手动实时复检）。
 *   本函数保持原内部规则、不做材料不足拒绝；若材料不足，只会移除实际找到的非凡品材料并仍返回摘要。
 * - 凡品（`grade: 'mortal'`）不作为材料消耗。
 * - 背包原地压缩，数组引用不变；装备栏空位写 `null`。
 * - 调用方拿到 `result.id` 后自行从 `TREASURE_POOL` 查完整 `Treasure` 对象。
 */
export function executeSynthesis(
  equipped: (Treasure | null)[],
  bag: Treasure[],
  recipe: Recipe,
): SynthesisResult {
  // 收集所有法宝的引用（装备栏+背包），按 id 分组
  const allSlots: { treasure: Treasure; source: 'equip' | 'bag'; index: number }[] = [];
  for (let i = 0; i < equipped.length; i++) {
    if (equipped[i]) allSlots.push({ treasure: equipped[i]!, source: 'equip', index: i });
  }
  for (let i = 0; i < bag.length; i++) {
    allSlots.push({ treasure: bag[i], source: 'bag', index: i });
  }

  // 按配方移除材料
  const toRemove: { source: 'equip' | 'bag'; index: number }[] = [];
  for (const mat of recipe.materials) {
    let remaining = mat.count;
    for (const slot of allSlots) {
      if (remaining <= 0) break;
      if (toRemove.some(r => r.source === slot.source && r.index === slot.index)) continue;
      if (slot.treasure.id === mat.id && slot.treasure.grade !== 'mortal') {
        toRemove.push({ source: slot.source, index: slot.index });
        remaining--;
      }
    }
  }

  // 用 (Treasure | null)[] 视图承接背包空位（Treasure[] 可直接赋值，无需 as 强转）
  const bagSlots: (Treasure | null)[] = bag;

  // 执行移除
  for (const r of toRemove) {
    if (r.source === 'equip') {
      equipped[r.index] = null;
    } else {
      bagSlots[r.index] = null;
    }
  }
  // 原地压缩背包：保持数组引用，两个调用方不必再各自 filter 一次。
  let write = 0;
  for (const treasure of bagSlots) {
    if (treasure !== null) bagSlots[write++] = treasure;
  }
  bagSlots.length = write;

  // 返回产物摘要（调用方按 id 从 TREASURE_POOL 查找完整法宝）
  return { id: recipe.resultId, name: recipe.resultName };
}
