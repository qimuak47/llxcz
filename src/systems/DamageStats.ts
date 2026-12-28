/**
 * 伤害统计聚合（无 Phaser 依赖）。
 *
 * 设计约束：
 * - 埋点位于实体 `takeDamage` / `tickDot` 的 `hp -=` 之前，记录的是**已经过**
 *   五行相克、防御、减伤、护盾与不屈后的实际落地值，并裁剪到命中前剩余血量；
 * - `recordRaw` 运行在高频路径（磁场光环上界约 12,000 次/秒），
 *   因此只做数值累加，不 emit、不建对象、不存逐条明细；
 * - 来源标签由结算边界设置。弹体、场域、土墙等对象要自带 `sourceTag`，
 *   `delayedCall` 等回调必须在执行边界恢复发射时捕获的来源，不能依赖上一帧残留；
 * - 五类互斥，之和等于 `total`。无法确认来源的伤害落到 `other`，
 *   非玩家造成的伤害用 `'none'` 整段跳过。
 *
 * 第二层维度（明细）：
 * - 五类之下再按「明细项」聚合（哪个法术 / 哪个法宝 / 哪个灵宝 / 哪种派生）；
 * - 两条不变量同时成立：**五类之和 = total**，且**每类 = 该类明细之和**。
 *   因此除 `'none'` 外，当前明细槽位永远有效 —— 没有 key 就落到该类的
 *   `unknown` 槽位，绝不出现「只进类槽、不进明细槽」；
 * - 槽位号在 `setTag` 时解析并缓存为整数，`recordRaw` 仍是「数组索引 + 浮点加」；
 *   字符串查找只发生在低频的 `setTag` 侧。唯一的高频例外是中毒 DoT，
 *   由 `registerDetail` 预注册槽位 + `setTagSlot` 直接使用，不做哈希。
 */

/**
 * 五类来源。
 *
 * 雷链不再是独立分类：它的量级与「普通攻击 / 五行法术」差一个数量级，
 * 单列一行只会挤占版面（六行里最没信息量的一行）。
 * 现在归入 `other`，明细里仍保留「雷链」这一项 —— 想追根因的人点进
 * 「其他·派生」就能看到它，不想看的人少读一行。
 */
export const DAMAGE_SOURCES = ['basic', 'spell', 'treasure', 'spirit', 'other'] as const;

export type DamageSource = typeof DAMAGE_SOURCES[number];

/** `'none'` = 非玩家造成的伤害，整段跳过统计。 */
export type DamageTag = DamageSource | 'none';

export const DAMAGE_SOURCE_LABELS: Record<DamageSource, string> = {
  basic: '普通攻击',
  spell: '五行法术',
  treasure: '法宝',
  spirit: '先天灵宝',
  other: '其他·派生',
};

/** 未携带明细 key 时的显示名；作为每类预置槽位存在，不是「不记录」的分支。 */
export const UNKNOWN_DETAIL_LABEL = '未分类';

/** 目标分类与来源维度正交；分类由受击实体声明，不由伤害发射方猜测。 */
export type DamageTargetClass = 'boss' | 'nonBoss';

export interface DamageTargetTotals {
  total: number;
  basic: number;
  spell: number;
  treasure: number;
  spirit: number;
  other: number;
}

/** 明细数据项：只在快照里构造，内部不存对象。 */
export interface DamageDetailSnapshot {
  key: string;
  label: string;
  value: number;
  /** 目标构成：分母固定为该项 `value`，两项之和 = value。 */
  boss: number;
  nonBoss: number;
  /** 法术当前等级（由面板构造方从 spellStacks 注入，非法术来源留空） */
  level?: number;
}

export interface DamageSnapshot {
  total: number;
  basic: number;
  spell: number;
  treasure: number;
  spirit: number;
  other: number;
  /**
   * 每类明细：按 `value` 降序、同值按槽位序（= 首次出现顺序）；
   * 已过滤 `value <= 0`，无数据时为空数组。
   */
  details: Record<DamageSource, DamageDetailSnapshot[]>;
  /** 目标维度：boss + nonBoss 的每个来源值都等于对应总来源值。 */
  byTarget: Record<DamageTargetClass, DamageTargetTotals>;
}

/**
 * `setTag` 的不透明返回值：把 tag 与明细槽位编码进一个 number。
 * 用它替代 `{ tag, detailIdx }` 对象，避免每次设标签分配。
 * 低 8 位 = 槽位号 + 1（0 表示无明细，仅 `'none'`），高 3 位 = tag 码。
 */
export type TagSnapshot = number;

const IDX = {
  total: 0,
  basic: 1,
  spell: 2,
  treasure: 3,
  spirit: 4,
  other: 5,
} as const;

const SLOT_COUNT = 6;

/** 每个目标类各存 total + 五类来源；运行时是两组 Float64Array。 */
const TARGET_SLOT_COUNT = SLOT_COUNT * 2;

/** 明细槽位上限：法术 20 + 法宝 4 + 灵宝 2 + 派生约 10，留一倍余量。 */
const MAX_DETAIL_SLOTS = 96;

/** 类别在 `DAMAGE_SOURCES` / `unknownSlot` 中的下标（与 `IDX` 不同，注意区分）。 */
const SRC_IDX: Record<DamageSource, number> = {
  basic: 0,
  spell: 1,
  treasure: 2,
  spirit: 3,
  other: 4,
};

const TAG_CODE: Record<DamageTag, number> = {
  none: 0, basic: 1, spell: 2, treasure: 3, spirit: 4, other: 5,
};

const CODE_TAG: DamageTag[] = ['none', 'basic', 'spell', 'treasure', 'spirit', 'other'];

const TAG_SHIFT = 256;

function emptyDetails(): Record<DamageSource, DamageDetailSnapshot[]> {
  return { basic: [], spell: [], treasure: [], spirit: [], other: [] };
}

function emptyTargetTotals(): DamageTargetTotals {
  return { total: 0, basic: 0, spell: 0, treasure: 0, spirit: 0, other: 0 };
}

/** 空快照：UI 在缺省数据或 `total = 0` 时使用，避免每个展示入口各写一份零值对象。 */
export function createEmptyDamageSnapshot(): DamageSnapshot {
  return {
    total: 0,
    basic: 0,
    spell: 0,
    treasure: 0,
    spirit: 0,
    other: 0,
    details: emptyDetails(),
    byTarget: { boss: emptyTargetTotals(), nonBoss: emptyTargetTotals() },
  };
}

export class DamageStats {
  private totals = new Float64Array(SLOT_COUNT);
  private enabled = false;
  /**
   * 当前结算来源。默认 `other` 只负责兜底：
   * 法术生成的持续/延迟/派生伤害必须由调用边界显式恢复 `spell`。
   */
  private tag: DamageTag = 'other';

  // ===== 目标维度 =====
  // 布局：[boss 的 total/basic/spell/treasure/spirit/other][nonBoss 同六项]
  private targetTotals = new Float64Array(TARGET_SLOT_COUNT);

  // ===== 明细维度 =====
  private detailTotals = new Float64Array(MAX_DETAIL_SLOTS);
  private detailBossTotals = new Float64Array(MAX_DETAIL_SLOTS);
  private detailNonBossTotals = new Float64Array(MAX_DETAIL_SLOTS);
  private detailKey: string[] = [];
  private detailLabel: string[] = [];
  private detailSource: DamageSource[] = [];
  private detailSlotOf = new Map<string, number>();
  private detailCount = 0;
  /** 每类预置的「未分类」槽位；构造时注册，之后不变。 */
  private unknownSlot = new Int16Array(DAMAGE_SOURCES.length);
  /** 当前明细槽位；只在 `'none'` 时可为 -1。 */
  private detailIdx = -1;

  /**
   * 吸血系数（0 = 关闭）。由 `GameScene.applyTreasurePassiveStats()` 按已装备法宝写入。
   *
   * 挂在这里而不是各 `takeDamage` 里，是因为 `recordRaw` 已经是**玩家造成伤害的唯一
   * 统一记录点**：它拿到的 `dealt` 是扣除五行/防御/减伤/护盾后的实际落地值，
   * 而且 `'none'` 标签（敌方误伤、玩家自己受伤）在此**已被提前排除**。
   * 于是「所有伤害都能吸血」天然成立，不需要在每个法术里各写一遍。
   */
  public lifestealRatio = 0;
  /** 吸血回调：参数为本次应回复的生命（已乘系数）。无回调时只累加不生效。 */
  public onLifesteal: ((heal: number) => void) | null = null;
  /**
   * 吸血抑制深度（>0 时不触发吸血，伤害统计照常记录）。
   * 用于「同生共死」转嫁：打在已空血神使身上的伤害被等分转给同门 / 神之手，
   * 受让方的 takeDamage 会正常记账，但这不是玩家直接打出的伤害，不能借此吸血。
   */
  private lifestealSuppressDepth = 0;

  /** 在 fn 执行期间临时关闭吸血（可嵌套），结束后恢复 */
  withoutLifesteal<T>(fn: () => T): T {
    this.lifestealSuppressDepth++;
    try {
      return fn();
    } finally {
      this.lifestealSuppressDepth--;
    }
  }

  constructor() {
    // 先注册每类的 unknown：保证任何没带 key 的伤害都有落点，
    // 「类值 = 明细之和」不依赖调用方是否补齐 key。
    for (const s of DAMAGE_SOURCES) {
      this.unknownSlot[SRC_IDX[s]] = this.registerDetail(s, 'unknown', UNKNOWN_DETAIL_LABEL);
    }
    this.detailIdx = this.unknownSlot[SRC_IDX.other];
  }

  /** 清空六项数值与全部明细数值；保留槽位注册表（key/label 不会丢）。 */
  reset(): void {
    this.totals.fill(0);
    this.targetTotals.fill(0);
    this.detailTotals.fill(0);
    this.detailBossTotals.fill(0);
    this.detailNonBossTotals.fill(0);
    this.tag = 'other';
    this.detailIdx = this.unknownSlot[SRC_IDX.other];
    // 吸血是「这一局的装备状态」，不跟统计快照走；新的一局必须从 0 开始
    this.lifestealRatio = 0;
  }

  setEnabled(value: boolean): void {
    this.enabled = value;
  }

  /**
   * 注册一个明细槽位并返回槽位号。
   *
   * 同一个 `(source, key)` 重复注册返回同一号，因此多个实体各写一次模块级常量
   * （如中毒 DoT）不会产生多个明细项。超过槽位上限时复用该类的 `unknown`，
   * 保证不变量仍成立而不是抛错或丢数据。
   */
  registerDetail(source: DamageSource, key: string, label: string): number {
    const mapKey = `${source}\u0000${key}`;
    const hit = this.detailSlotOf.get(mapKey);
    if (hit !== undefined) return hit;

    const slot = this.detailCount;
    if (slot >= MAX_DETAIL_SLOTS) return this.unknownSlot[SRC_IDX[source]];

    this.detailCount = slot + 1;
    this.detailKey[slot] = key;
    this.detailLabel[slot] = label;
    this.detailSource[slot] = source;
    this.detailSlotOf.set(mapKey, slot);
    return slot;
  }

  /**
   * 设置当前来源并返回可传给 `restoreTag` 的快照。
   *
   * - 传 `key`：注册/命中该明细项；
   * - 不传 `key`：落到该类的 `unknown`，**不会**出现类值与明细之和不等；
   * - `'none'`：整段跳过，明细槽位置 -1。
   */
  setTag(tag: DamageTag, key?: string, label?: string): TagSnapshot {
    const prev = this.encodeCurrent();
    this.tag = tag;
    if (tag === 'none') {
      this.detailIdx = -1;
    } else if (key !== undefined) {
      this.detailIdx = this.registerDetail(tag, key, label ?? key);
    } else {
      this.detailIdx = this.unknownSlot[SRC_IDX[tag]];
    }
    return prev;
  }

  /**
   * 用预注册槽位号设标签，不做字符串查找。
   * 用于中毒 DoT 这类每帧结算的高频路径（上界 200 目标 × 60Hz）。
   */
  setTagSlot(tag: DamageTag, slot: number): TagSnapshot {
    const prev = this.encodeCurrent();
    this.tag = tag;
    this.detailIdx = tag === 'none' ? -1 : slot;
    return prev;
  }

  /** 同时恢复 tag 与明细槽位；只恢复 tag 会让后续伤害记到上一层明细。 */
  restoreTag(snap: TagSnapshot): void {
    const code = Math.floor(snap / TAG_SHIFT);
    this.tag = CODE_TAG[code] ?? 'other';
    this.detailIdx = (snap % TAG_SHIFT) - 1;
  }

  /**
   * 诊断用只读快照：当前生效的来源分类与明细名。
   *
   * 只给神使日志（`utils/envoyTrace`）用，不参与结算。
   * 取的是 `detailKey` 而不是 label：label 是中文展示名，日志里两者都要看。
   */
  get traceSource(): { tag: DamageTag; key: string } {
    return { tag: this.tag, key: this.detailIdx >= 0 ? this.detailKey[this.detailIdx] : '' };
  }

  /** 低频便捷版；逐目标/逐帧循环内不要调用，避免每次创建闭包。 */
  withTag<T>(tag: DamageTag, fn: () => T): T {
    const prev = this.setTag(tag);
    try {
      return fn();
    } finally {
      this.restoreTag(prev);
    }
  }

  /**
   * sink 埋点：传入 `hp -=` 前的 `amount` 与 `hp`。
   *
   * 过量击杀按剩余血量裁剪；非有限数/非正伤害不写入，
   * 避免一次异常数值把整套统计污染成 NaN。
   * `target` 由受击实体传入，必填以防新实体漏掉目标维度。
   */
  recordRaw(amount: number, hpBefore: number, target: DamageTargetClass): void {
    if (!this.enabled) return;
    const tag = this.tag;
    if (tag === 'none') return;

    // 必须在裁剪前校验：Infinity 会被 min(amount, hpBefore) 裁成有限值，
    // 若先裁剪再判断，异常输入会以「剩余血量」的额度混入统计。
    if (!Number.isFinite(amount) || !Number.isFinite(hpBefore)) return;

    const dealt = Math.min(Math.max(0, amount), Math.max(0, hpBefore));
    if (!Number.isFinite(dealt) || dealt <= 0) return;
    this.addDealt(dealt, tag, this.detailIdx, target);
  }

  /**
   * 直伤 / 秒杀折算后调用。
   *
   * `target` 是实际掉血的目标，必填；`t` 只覆盖分类，不绕过 `enabled` 与 `'none'`：
   * 例如同生共死的受让方继承原始来源，而敌方误伤仍必须被排除。
   * `key` 决定明细归项；不传时继承当前明细（`t` 缺省）或落到该类的 `unknown`。
   */
  recordDealt(dealt: number, target: DamageTargetClass, t?: DamageSource, key?: string, label?: string): void {
    if (!this.enabled) return;
    const current = this.tag;
    if (current === 'none') return;
    if (!Number.isFinite(dealt) || dealt <= 0) return;

    if (key !== undefined) {
      const source = t ?? (current as DamageSource);
      this.addDealt(dealt, source, this.registerDetail(source, key, label ?? key), target);
      return;
    }
    if (t === undefined) {
      this.addDealt(dealt, current as DamageSource, this.detailIdx, target);
      return;
    }
    this.addDealt(dealt, t, this.unknownSlot[SRC_IDX[t]], target);
  }

  snapshot(): DamageSnapshot {
    const details = emptyDetails();
    for (let i = 0; i < this.detailCount; i++) {
      const v = this.detailTotals[i];
      if (v <= 0) continue;
      const src = this.detailSource[i];
      // 按槽位序 push；`Array#sort` 自 ES2019 起稳定，同值会保持这个顺序。
      details[src].push({
        key: this.detailKey[i], label: this.detailLabel[i], value: v,
        boss: this.detailBossTotals[i], nonBoss: this.detailNonBossTotals[i],
      });
    }
    for (const s of DAMAGE_SOURCES) details[s].sort((a, b) => b.value - a.value);
    const readTarget = (offset: number): DamageTargetTotals => ({
      total: this.targetTotals[offset + IDX.total],
      basic: this.targetTotals[offset + IDX.basic],
      spell: this.targetTotals[offset + IDX.spell],
      treasure: this.targetTotals[offset + IDX.treasure],
      spirit: this.targetTotals[offset + IDX.spirit],
      other: this.targetTotals[offset + IDX.other],
    });

    return {
      total: this.totals[IDX.total],
      basic: this.totals[IDX.basic],
      spell: this.totals[IDX.spell],
      treasure: this.totals[IDX.treasure],
      spirit: this.totals[IDX.spirit],
      other: this.totals[IDX.other],
      details,
      byTarget: { boss: readTarget(0), nonBoss: readTarget(SLOT_COUNT) },
    };
  }

  private encodeCurrent(): TagSnapshot {
    return TAG_CODE[this.tag] * TAG_SHIFT + this.detailIdx + 1;
  }

  /**
   * 记账 + 吸血。两条落地路径（`recordRaw` / `recordDealt`）共用一个出口，
   * 否则「秒杀折算」那一路（灭世雷劫 / 召雷符）会静默不吃吸血。
   */
  private addDealt(dealt: number, tag: DamageSource, slot: number, target: DamageTargetClass): void {
    this.add(dealt, tag, slot, target);
    // 高频路径：ratio 为 0 或处于转嫁抑制期间时只多一次浮点比较
    if (this.lifestealSuppressDepth === 0 && this.lifestealRatio > 0 && this.onLifesteal) {
      this.onLifesteal(dealt * this.lifestealRatio);
    }
  }

  private add(dealt: number, tag: DamageSource, slot: number, target: DamageTargetClass): void {
    const targetOffset = target === 'boss' ? 0 : SLOT_COUNT;
    this.totals[IDX.total] += dealt;
    this.totals[IDX[tag]] += dealt;
    this.targetTotals[targetOffset + IDX.total] += dealt;
    this.targetTotals[targetOffset + IDX[tag]] += dealt;
    // 兜底：只有异常路径会拿到 -1（例如外部直接改字段），
    // 正常路径由 setTag / reset 保证有效。落到 unknown 也不丢数据。
    const idx = slot >= 0 ? slot : this.unknownSlot[SRC_IDX[tag]];
    this.detailTotals[idx] += dealt;
    if (target === 'boss') this.detailBossTotals[idx] += dealt;
    else this.detailNonBossTotals[idx] += dealt;
  }
}

/** 模块级单例：由 GameScene.create() reset + enable，shutdown 时 disable。 */
export const damageStats = new DamageStats();

/**
 * 中毒持续伤害的预注册明细槽位。
 *
 * 五类实体（`Enemy` / `Disciple` / `Ancestor` / `Envoy` / `GodHand`）都走同一条
 * 每帧 tick，上界 200 目标 × 60Hz。槽位在这里注册一次、各实体直接复用：
 * 既保证只产生一个「持续伤害」明细项，也避免每帧做字符串查找。
 */
export const DOT_DETAIL_SLOT = damageStats.registerDetail('other', 'dot', '持续伤害');
