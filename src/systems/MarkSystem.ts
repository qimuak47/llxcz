/**
 * 命中印记系统（第二期：B2 五行反应 + B1 引雷印）
 *
 * 两件事共用同一套基础设施：
 *   · **五行反应**：敌人身上同时挂着两种不同五行的印记时触发一次反应，
 *     消耗掉这两种印记。它不新增法术，而是让现有法术两两组合产生新意义
 *     （构筑决策从「哪个法术数值高」变成「我凑哪两种五行」）。
 *   · **引雷印**：任意法术命中叠层（进化后普攻也可），1.4 秒后按层数引爆并向邻近目标传导一次。
 *     它给现有伤害装引信，不是新的伤害圈。
 *
 * 为什么合成一个文件：两者的施加点、tick 时机、每目标冷却规则完全一致 ——
 * 都是「命中后在敌人身上留一个倒计时状态」。拆成两个文件会让场景在两个地方
 * 各调一次，迟早漏掉一处（这正是第 0 步审计要消灭的模式）。
 *
 * 本文件不引 Phaser：只有纯数据与纯函数，可直接在 Node 下验证。
 */

import { Element } from './ElementSystem';

/** 参与反应 / 印记的五行（'none' 不参与） */
export type MarkElement = Exclude<Element, 'none'>;

/**
 * 印记匹配的固定遍历顺序。
 *
 * 一对元素只对应一条反应，唯一会「一对多」的是水（水+金=导电、水+火=蒸腾）。
 * 敌人同时挂着金、火、水三种印记时，用固定顺序决定先匹配哪一条，避免
 * 结果随对象键插入顺序漂移（那种 bug 只在特定战斗顺序下复现，极难排查）。
 */
const MARK_ELEMENT_ORDER: MarkElement[] = ['metal', 'wood', 'water', 'fire', 'earth'];

// ==================== 五行反应 ====================

export type ReactionKind = 'conduct' | 'steam' | 'blaze' | 'bind' | 'melt';

/**
 * 一条五行反应的定义。
 *
 * 反应效果**独立于五行相克乘区**：它自己带 `damageMul`，结算时不再乘
 * `elementMultiplier`。否则「水打火 ×2.0」再叠一层反应倍率，数值会失控，
 * 而且会让「克制」与「反应」两套设计互相污染。
 */
export interface ReactionDef {
  kind: ReactionKind;
  /** 飘字用的面板名 */
  name: string;
  /** 触发组合，顺序无关 */
  pair: [MarkElement, MarkElement];
  /** 作用半径；0 = 只作用于被命中的目标本体 */
  radius: number;
  /** 伤害倍率（× 玩家基础伤害）；0 = 纯状态反应 */
  damageMul: number;
  /** 伤害与特效的五行归属。只用于配色与文案，不参与相克乘区 */
  element: Element;
  /** 击退速度（像素/秒，由反应中心向外） */
  knockback?: number;
  /** 减速（mul 越小越慢） */
  slow?: { mul: number; duration: number };
  /** 定身秒数（落地时换算为 slow.mul = 0） */
  rootDuration?: number;
  /** 削防：复用锈蚀语义（每层 -4 防御，上限 10 层） */
  rust?: boolean;
  /** 灼烧：每秒按目标最大生命的比例扣血 */
  burnRatio?: number;
  burnDuration?: number;
  /** 除本体外还要连锁的目标数 */
  chainTargets?: number;
  /** 一句话说明（文档 / 图鉴用） */
  desc: string;
}

/**
 * 五条反应表。
 *
 * 只覆盖 5 组元素对 —— 刻意不做满。剩下 5 组（金+木、金+土、木+水、水+土、火+土）
 * 里有两组本身就是相克关系（金克木、土克水），再叠反应只会让乘区更拥挤。
 * 留白也让「凑哪两种五行」有取舍，而不是随便两种都行。
 */
export const REACTIONS: ReactionDef[] = [
  {
    kind: 'conduct', name: '导电', pair: ['water', 'metal'],
    radius: 160, damageMul: 0.8, element: 'metal', chainTargets: 2,
    desc: '水汽被金气引动，向附近 2 名敌人连锁金行伤害',
  },
  {
    kind: 'steam', name: '蒸腾', pair: ['water', 'fire'],
    radius: 85, damageMul: 0.35, element: 'water',
    knockback: 220, slow: { mul: 0.55, duration: 2 },
    desc: '水火相激炸开蒸汽，小范围击退并减速 2 秒',
  },
  {
    kind: 'blaze', name: '燎原', pair: ['wood', 'fire'],
    radius: 120, damageMul: 0, element: 'fire',
    burnRatio: 0.035, burnDuration: 4,
    desc: '木助火势，灼烧蔓延给附近敌人（每秒 3.5% 最大生命，持续 4 秒）',
  },
  {
    kind: 'bind', name: '缠根', pair: ['earth', 'wood'],
    radius: 70, damageMul: 0, element: 'wood',
    rootDuration: 2.4,
    desc: '木克土，藤蔓收紧定身 2.4 秒',
  },
  {
    kind: 'melt', name: '熔金', pair: ['metal', 'fire'],
    radius: 0, damageMul: 0, element: 'fire',
    rust: true,
    desc: '火克金，熔毁护甲（削防，可叠 10 层）',
  },
];

/** 查询两种元素是否构成反应（顺序无关，同元素恒为 null） */
export function findReaction(a: Element, b: Element): ReactionDef | null {
  if (a === 'none' || b === 'none' || a === b) return null;
  for (const def of REACTIONS) {
    const [x, y] = def.pair;
    if ((x === a && y === b) || (x === b && y === a)) return def;
  }
  return null;
}

// ==================== 印记状态 ====================

/** 单个五行印记。只记剩余时间：印记不需要层数，「有没有」就是全部语义 */
export interface ElementMark {
  /** 剩余时间（秒）。同元素再次命中直接重置，不累加 */
  timer: number;
}

/** 引雷印：层数 + 引爆倒计时 */
export interface ThunderMark {
  stacks: number;
  timer: number;
}

/**
 * 印记宿主状态。`Enemy` 与 `ArenaEnemy` 各持有一个实例。
 *
 * 场景只通过本文件的纯函数读写它，不要各自实现一套叠加 / 消耗规则 ——
 * 两套规则漂移之后，「同样的操作在竞技场触发不了」这种问题极难定位。
 */
export interface MarkState {
  /** 已挂的五行印记，同时最多 5 种 */
  elements: Partial<Record<MarkElement, ElementMark>>;
  /** 引雷印；null = 未挂 */
  thunder: ThunderMark | null;
  /** 五行反应的每目标内置冷却（秒） */
  reactionCd: number;
}

export function createMarkState(): MarkState {
  return { elements: {}, thunder: null, reactionCd: 0 };
}

/** 印记系统的共享参数 */
export const MARK_TUNING = {
  /**
   * 五行印记存活时间。
   * 取 5 s 是为了覆盖「两个法术间隔的最大公约数」：商店池间隔多为 4~12 s，
   * 太短会让两法术永远撞不上（反应形同不存在），太长等于每发必反应（没有取舍）。
   */
  elementDuration: 5,
  /** 五行反应的每目标内置冷却，防止高频法术刷屏 */
  reactionCooldown: 0.6,
  /** 引雷印层数上限 */
  thunderMaxStacks: 5,
  /**
   * 引雷印引爆倒计时。
   * 法术 / 普攻叠层不刷新已有引信（首次挂印仍会启动）；传导会刷新。
   * 1.5 → 2 → 1.4 秒：缩短引信，减少层数蒸发。
   */
  thunderDuration: 1.4,
  /** 引雷引爆后向邻近目标传导的半径 */
  thunderChainRadius: 325,
  /**
   * 引雷传导的目标数（不含本体）。
   * 传导**不再排除已挂印的目标**（v0.7.8 之后）：命中带印的目标就是叠加一层并刷新计时，
   * 代价是「两个目标在场时可能互相来回传」—— 见 `GameScene.consumeThunderMark` 的收敛说明。
   */
  thunderChainTargets: 1,
} as const;

export interface ApplyMarkOptions {
  /** 印记存活时间（秒），默认 `MARK_TUNING.elementDuration` */
  duration?: number;
  /** 反应冷却（秒），默认 `MARK_TUNING.reactionCooldown` */
  cooldown?: number;
}

/**
 * 给目标挂一个五行印记，并返回本次触发的反应。
 *
 * 顺序很重要：**先挂再判定**。这样「同一次命中既挂新印记又引爆旧印记」是成立的
 * （比如敌人身上已有水印，这一发金系法术打上去 —— 金印挂上、导电同时炸开）。
 *
 * 反应冷却中不触发反应，但印记照挂：冷却结束后不需要重新铺垫，下一发就能炸。
 *
 * @returns 触发的反应；null = 只挂上了印记
 */
export function applyElementMark(
  state: MarkState,
  element: Element,
  opts: ApplyMarkOptions = {},
): ReactionDef | null {
  if (element === 'none') return null;

  state.elements[element] = { timer: opts.duration ?? MARK_TUNING.elementDuration };

  if (state.reactionCd > 0) return null;

  for (const other of MARK_ELEMENT_ORDER) {
    if (other === element) continue;
    if (!state.elements[other]) continue;
    const def = findReaction(other, element);
    if (!def) continue;
    // 消耗掉参与反应的两种印记。不消耗的话同一对印记会一直留在身上，
    // 之后每一次命中都会再次引爆，反应就退化成「常驻增伤」。
    delete state.elements[other];
    delete state.elements[element];
    state.reactionCd = opts.cooldown ?? MARK_TUNING.reactionCooldown;
    return def;
  }
  return null;
}

/**
 * 叠引雷印层数，返回叠加后的层数。
 * 默认刷新倒计时（传导用）；法术命中与普攻叠层传 refreshTimer=false，
 * 让引信从首次挂印起独立倒计时，不被高频伤害无限推迟。
 *
 * `maxStacks` 由调用方给：进化（引雷印）会把上限从 5 提到 12，
 * 但**上限不是印记本身的属性**，而是「这一局玩家持有的那个法术」的属性 ——
 * 所以由施加点（`GameScene.applyHitMarks`）读 `spell.evolved` 后传进来，
 * 这里不反向依赖 SpellDef。
 */
export function addThunderMark(
  state: MarkState, stacks = 1, duration?: number,
  maxStacks: number = MARK_TUNING.thunderMaxStacks,
  refreshTimer = true,
): number {
  const cur = state.thunder?.stacks ?? 0;
  const next = Math.min(maxStacks, cur + stacks);
  // 进化后的普攻叠层传 false：保留剩余倒计时，不再每次命中都把引信推回满值。
  // 首次挂印（cur=0）无论如何都要启动倒计时，否则印记永远不会引爆。
  const timer = !refreshTimer && cur > 0
    ? state.thunder!.timer
    : (duration ?? MARK_TUNING.thunderDuration);
  state.thunder = { stacks: next, timer };
  return next;
}

export interface MarkTickResult {
  /** 本次到期的引雷印层数；0 = 没有引爆 */
  thunderPop: number;
}

/**
 * 每帧推进印记计时。
 *
 * 引雷引爆只返回层数、不在这里结算伤害：引爆要作用于**其他敌人**，
 * 而实体不该知道场景里还有谁。由场景消费 `thunderPop` 后自行落地。
 */
export function tickMarks(state: MarkState, dt: number): MarkTickResult {
  if (state.reactionCd > 0) state.reactionCd = Math.max(0, state.reactionCd - dt);

  for (const key of MARK_ELEMENT_ORDER) {
    const mark = state.elements[key];
    if (!mark) continue;
    mark.timer -= dt;
    if (mark.timer <= 0) delete state.elements[key];
  }

  let thunderPop = 0;
  if (state.thunder) {
    state.thunder.timer -= dt;
    if (state.thunder.timer <= 0) {
      thunderPop = state.thunder.stacks;
      state.thunder = null;
    }
  }
  return { thunderPop };
}

/** 是否挂着指定五行印记（供 UI / 验证使用） */
export function hasElementMark(state: MarkState, element: Element): boolean {
  if (element === 'none') return false;
  return state.elements[element] !== undefined;
}

/** 当前挂着的五行印记数量 */
export function elementMarkCount(state: MarkState): number {
  return MARK_ELEMENT_ORDER.filter(k => state.elements[k]).length;
}
