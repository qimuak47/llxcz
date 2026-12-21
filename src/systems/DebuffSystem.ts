/**
 * Debuff 系统 - 独立模块
 * 遵循开闭原则：通过组合方式扩展实体 debuff
 *
 * 支持的 debuff：
 * - 撕裂：每移动20距离受到「玩家每秒生命恢复 × 等级系数」无视防御的伤害，
 *   最多叠 10 层（每层独立计时与位移累计）
 * - 眩晕：无法进行任何行动（攻击/法术/移动）
 */

import type { DamageOrigin } from './DeathRecord';
import { levelScaledRatio } from './LevelScaling';

/** Debuff 类型 */
export type DebuffType = 'tear' | 'stun' | 'weaken' | 'grievous';

/**
 * 撕裂每层的伤害系数：每移动 20 距离，按玩家**当前每秒生命恢复 × 该系数**结算。
 *
 * 挂在「每秒回复」上而不是固定值：固定 15 点在开局是致命的（玩家每秒回复只有个位数），
 * 到后期又毫无存在感（回血几千、血量上万）。挂到回复上，它自动跟着续航成长，
 * 始终是「逼你停步」而不是「一刀砍死」或「挠痒」。
 *
 * 系数本身再随玩家等级成长，与火行神使的「附加当前生命」共用同一条曲线
 * （`LevelScaling.levelScaledRatio`）：前 10 级 2.85%，20 级 6%，40 级 13%。
 * 两处同源是刻意的 —— 它们都是「惩罚随玩家变强而加重」。
 */
export function tearRegenRatio(playerLevel: number): number {
  return levelScaledRatio(playerLevel);
}

/**
 * 撕裂（作用于玩家）：可叠加的距离触发伤害。
 *
 * 每一层是**独立实例**（各自的剩余时间与已累计位移），所以 3 层就是
 * 「每移动 20 距离吃 3 份伤害」。层数上限 10；
 * 满层时不再新增，改为**刷新剩余时间最短的那一层** ——
 * 否则高频低时长的撕裂会把层数顶满却全部只剩 1 秒，
 * 玩家看到满层却几乎吃不到伤害。
 */
export const TEAR_DEBUFF = {
  maxStacks: 10,
} as const;

/**
 * 燃烧（作用于玩家）：**分层独立结算**。
 *
 * 每一层记录自己的 dps 与剩余时间，逐层推进、逐层移除 ——
 * 不同来源（妖蝠接触、火行神使弹体、火行范围法术）与不同时长互不影响，
 * 3 层小火叠加就是 3 份 dps 同时跳。
 * 满层时用「剩余总伤害最低」的那一层做替换（新层更弱则直接丢弃），
 * 避免一次廉价小火把叠好的高伤层顶掉。
 */
export const BURN_DEBUFF = {
  maxStacks: 3,
} as const;

/** 燃烧的一层：自己的 dps 与剩余时间，逐层推进、逐层移除 */
export interface BurnStack {
  dps: number;
  remaining: number;
  /** 施加者 + 招式（击杀记录归因用；缺省表示旧调用点未标注） */
  source?: DamageOrigin;
}

/**
 * 施加一层燃烧。
 * 满层时不新增，而是替换「剩余总伤害（dps × 剩余时间）最低」的一层；
 * 新层连最弱的一层都不如时直接丢弃 —— 否则一次廉价小火会把叠好的高伤层顶掉。
 */
export function addBurnStack(
  stacks: BurnStack[], dps: number, duration: number, source?: DamageOrigin,
): void {
  if (dps <= 0 || duration <= 0) return;
  if (stacks.length < BURN_DEBUFF.maxStacks) {
    stacks.push({ dps, remaining: duration, source });
    return;
  }
  let idx = 0;
  let lowest = Infinity;
  for (let i = 0; i < stacks.length; i++) {
    const total = stacks[i].dps * stacks[i].remaining;
    if (total < lowest) {
      lowest = total;
      idx = i;
    }
  }
  if (dps * duration <= lowest) return;
  stacks[idx] = { dps, remaining: duration, source };
}

/**
 * 取当前「贡献最大的一层」的来源（击杀记录归因用）。
 *
 * 一帧的燃烧伤害是各层相加，谁是「凶手」本身无解；取 dps 最高的那一层最接近
 * 玩家的直觉（烧得最狠的那把火）。只在生命归零那一刻调用一次，不进每帧路径。
 */
export function burnDominantSource(stacks: readonly BurnStack[]): DamageOrigin | undefined {
  let best: BurnStack | undefined;
  for (const s of stacks) {
    if (!s.source) continue;
    if (!best || s.dps > best.dps) best = s;
  }
  return best?.source;
}

/**
 * 推进一帧：逐层扣时、到期移除，返回该帧应结算的总伤害。
 * 返回值是**相加**而不是取最大值 —— 这正是「独立叠层」与「取最强」的区别。
 */
export function tickBurnStacks(stacks: BurnStack[], dt: number): number {
  if (stacks.length === 0) return 0;
  let damage = 0;
  for (let i = stacks.length - 1; i >= 0; i--) {
    const s = stacks[i];
    s.remaining -= dt;
    if (s.remaining <= 0) {
      stacks.splice(i, 1);
      continue;
    }
    damage += s.dps * dt;
  }
  return damage;
}

/** 当前燃烧总 dps（面板 / 光环用） */
export function burnTotalDps(stacks: readonly BurnStack[]): number {
  let total = 0;
  for (const s of stacks) total += s.dps;
  return total;
}

/** 最晚到期的一层剩余时间（只用于「是否燃烧」与倒计时显示） */
export function burnLongestRemaining(stacks: readonly BurnStack[]): number {
  let longest = 0;
  for (const s of stacks) longest = Math.max(longest, s.remaining);
  return longest;
}

/**
 * 锈蚀（作用于玩家）：层叠式削防 + 减速。
 *
 * 施加方有三处：水行神使的散弹、玄水蟹的钳击，以及任何想复用同一套语义的敌人。
 * 参数放在这里而不是某个实体文件里，是因为它是**玩家侧的 debuff 模型**，
 * 图鉴文案、Player.applyRust 与各施加点必须读同一份数，否则改一处漏一处。
 *
 * 防御削减按**当前全部防御来源合计**（基础 + 临时 + 法宝 + 升级卡 + 护盾加成）
 * 每层 -10% 实时计算，不是固定值，也不记中锈蚀前的基准快照 ——
 * 否则后期防御成长或中途获得额外防御后，锈蚀会变成毫无意义的挠痒。
 */
export const RUST_DEBUFF = {
  /** 层数上限 */
  maxStacks: 10,
  /** 每层移速 -8%（10 层 = 只剩 20% 速度） */
  slowPerStack: 0.08,
  /** 每层防御 -10%（作用于当前全部防御来源合计） */
  defensePerStack: 0.1,
  /**
   * 每层每秒生命恢复 -5%（10 层 = 恢复量减半）。
   *
   * 同样直接作用在 `Player.effectiveHpRegen` 的**当前值**上 ——
   * 恢复来源（升级 / 法宝 / 卡）随时在变，不记基准快照，后续加成也一并参与削减。
   */
  regenPerStack: 0.05,
  /** 持续时间（秒）；每次叠层刷新 */
  duration: 15,
} as const;

/** Debuff 实例 */
export interface DebuffInstance {
  type: DebuffType;
  remaining: number;  // 剩余秒数
  /** 撕裂专用：上次记录的位置 */
  lastX?: number;
  lastY?: number;
  /** 撕裂累计距离 */
  accDist?: number;
  /** 施加者 + 招式（击杀记录归因用；只有撕裂会打死人，其余状态留着不影响） */
  source?: DamageOrigin;
}

/** Debuff 持有者接口 */
export interface IDebuffable {
  debuffs: DebuffInstance[];
}

/** Debuff 系统工具类 */
export class DebuffSystem {
  /** 创建初始 debuff 容器 */
  static createDebuffs(): IDebuffable {
    return { debuffs: [] };
  }

  /**
   * 施加 debuff。
   * - 撕裂：最多 10 层，每层独立；满层时刷新剩余时间最短的一层
   * - 眩晕 / 衰弱 / 重伤：同类取最长持续时间
   *
   * `source` 只用于击杀记录归因（谁挂的），不参与任何数值结算。
   */
  static applyDebuff(
    d: IDebuffable, type: DebuffType, duration: number, source?: DamageOrigin,
  ): void {
    if (type === 'tear') {
      const tears = d.debuffs.filter(db => db.type === 'tear');
      if (tears.length < TEAR_DEBUFF.maxStacks) {
        d.debuffs.push({ type, remaining: duration, accDist: 0, source });
        return;
      }
      // 满层：刷新最早到期的一层，不新增实例
      let soonest = tears[0];
      for (const t of tears) if (t.remaining < soonest.remaining) soonest = t;
      soonest.remaining = Math.max(soonest.remaining, duration);
      // 刷新的是「刚被重新挂上的那一层」，归因跟着最新施加者走
      if (source) soonest.source = source;
      return;
    }
    const existing = d.debuffs.find(db => db.type === type);
    if (existing) {
      existing.remaining = Math.max(existing.remaining, duration);
      if (source) existing.source = source;
    } else {
      d.debuffs.push({ type, remaining: duration, accDist: 0, source });
    }
  }

  /** 撕裂当前层数（HUD 与验证脚本共用） */
  static tearStacks(d: IDebuffable): number {
    return d.debuffs.filter(db => db.type === 'tear').length;
  }

  /** 检查是否有指定 debuff */
  static hasDebuff(d: IDebuffable, type: DebuffType): boolean {
    return d.debuffs.some(db => db.type === type);
  }

  /** 检查是否有重伤（治疗降低70%） */
  static hasGrievous(d: IDebuffable): boolean {
    return d.debuffs.some(db => db.type === 'grievous');
  }

  /**
   * 更新 debuff（返回撕裂造成的伤害）。
   *
   * @param tearDamagePer20px 单层撕裂「每移动 20 距离」的伤害。
   *   由持有者按**当前**每秒生命恢复算出（`effectiveHpRegen × TEAR_DEBUFF.regenRatio`），
   *   每帧现取 —— 回血被锈蚀 / 装备变化时，撕裂的伤害也跟着变，
   *   不会出现「面板回血掉了，撕裂还在按旧值扣」。
   */
  static updateDebuffs(
    d: IDebuffable, dt: number, currentX: number, currentY: number,
    tearDamagePer20px = 0,
  ): { tearDamage: number; tearSource?: DamageOrigin } {
    let tearDamage = 0;
    let tearSource: DamageOrigin | undefined;
    for (let i = d.debuffs.length - 1; i >= 0; i--) {
      const db = d.debuffs[i];
      db.remaining -= dt;
      if (db.remaining <= 0) {
        d.debuffs.splice(i, 1);
        continue;
      }
      // 撕裂：累计移动距离
      if (db.type === 'tear') {
        if (db.lastX !== undefined && db.lastY !== undefined) {
          const dx = currentX - db.lastX;
          const dy = currentY - db.lastY;
          const dist = Math.sqrt(dx * dx + dy * dy);
          db.accDist = (db.accDist ?? 0) + dist;
          // 每 20 距离结算一次撕裂伤害（单层份数由调用方按回复算出）
          while (db.accDist >= 20) {
            db.accDist -= 20;
            tearDamage += tearDamagePer20px;
            // 归因取「本帧最后一个真正结算了伤害的实例」
            if (db.source) tearSource = db.source;
          }
        }
        db.lastX = currentX;
        db.lastY = currentY;
      }
    }
    return { tearDamage, tearSource };
  }
}
