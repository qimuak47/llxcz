/**
 * 法术运行时 —— 机制审计层（第 0 步）
 *
 * 目标：把「触发源 → 选点 → 结算参数 → 施加状态」从两个场景的 switch 里收拢到一处。
 *
 * 现状问题（重构前）：
 *   - 主线 `Player.castSpell` 按 `spell.id` 分发，竞技场 `ArenaScene.castSpell` 按 `spell.type` 分发；
 *     同一个法术在两套代码里语义与表现可以不一致（巨门化暗即为例）。
 *   - `SpellDef.trigger` 从未被消费，全部法术都是 `auto` 计时器。
 *   - 速度、扇形角、漩涡 DPS 系数等「场景差异」散落在两处 switch 里，没有人能一眼看全。
 *
 * 本文件只做三件事：
 *   1. 定义触发源 `SpellTrigger`，并提供 `getTriggerCooldown`（事件型法术的内置冷却，防连锁）。
 *   2. `planSpell` 按 `SpellDef.type` 产出「自身效果」与「世界效果」两组指令；
 *      伤害 / 间隔 / 治疗量复用 `UpgradeSystem` 的单一事实来源。
 *   3. 把场景差异集中为 `SpellTuning`（主线 / 竞技场各一份），不再散落在 case 里。
 *
 * 场景侧只负责把「世界效果」落到自己的实体 API 上；不得再按 `spell.id` 分发。
 */
import { Element } from './ElementSystem';
import {
  SpellDef, PlayerStats,
  getSpellDamage, getSpellHeal, getSpellInterval,
} from './UpgradeSystem';
import { getTreasureSpellBonus } from './TreasureSystem';
import { ICE_NEEDLE_HIT_RADIUS } from './SpellConstants';

/** 触发源：auto 由施法计时器驱动；其余由战斗事件唤起 */
export type SpellTrigger = 'auto' | 'onHit' | 'onDamaged' | 'onKill';

export interface SpellPoint {
  x: number;
  y: number;
}

/** 一次施法的上下文；由 Player / ArenaPlayer 在触发时构造 */
export interface SpellCastContext {
  x: number;
  y: number;
  /** 最近目标；为空时投射物朝右、落点取自身 */
  nearest: SpellPoint | null;
  /** 本次触发来源 */
  source: SpellTrigger;
  /** 事件载荷位置：onDamaged 的攻击者 / onKill 的死亡点 */
  origin?: SpellPoint;
}

/**
 * 场景差异的唯一出处。
 * 主线与竞技场的数值不同属于**既有差异**，这里显式化而不是悄悄统一。
 */
export interface SpellTuning {
  /** 庚金剑气飞行速度 */
  projectileSpeed: number;
  /** 定身寒针飞行速度 */
  iceSpeed: number;
  /** 千机飞刃飞行速度 */
  volleySpeed: number;
  /** 火焰漩涡火球飞行速度 */
  vortexSpeed: number;
  /** 火焰漩涡每秒伤害 / 火球面板伤害 */
  vortexDpsRatio: number;
  /** 杀伐之斧扇形半角（弧度） */
  coneHalfAngle: number;
  /** 坚震甲胄护盾比例是否吃法宝法术伤害加成（主线是、竞技场否） */
  shieldScalesWithBonus: boolean;
}

export const MAIN_SPELL_TUNING: SpellTuning = {
  projectileSpeed: 2000,
  iceSpeed: 1500,
  volleySpeed: 1100,
  vortexSpeed: 630,
  vortexDpsRatio: 0.9,
  coneHalfAngle: 0.35,
  shieldScalesWithBonus: true,
};

export const ARENA_SPELL_TUNING: SpellTuning = {
  projectileSpeed: 700,
  iceSpeed: 600,
  volleySpeed: 900,
  vortexSpeed: 420,
  vortexDpsRatio: 0.25,
  coneHalfAngle: Math.PI / 6,
  shieldScalesWithBonus: false,
};

/** 由施法者自身结算的效果（治疗 / 加速 / 护盾） */
export type SelfSpellEffect =
  | { kind: 'buff'; heal: number; speedMul: number; duration: number }
  | { kind: 'shield'; ratio: number; duration: number };

/** 交给场景落地的效果。场景只读这些字段，不再回查 SpellDef。 */
export type WorldSpellEffect =
  | {
      kind: 'projectile'; x: number; y: number; vx: number; vy: number;
      damage: number; element: Element;
      poisonRatio?: number; poisonDuration?: number; hitRadius?: number;
    }
  | {
      kind: 'aoe'; x: number; y: number; radius: number;
      damage: number; element: Element;
      slow?: { mul: number; duration: number };
      knockback?: number;
      rust?: boolean;
    }
  | {
      kind: 'cone'; x: number; y: number; angle: number; halfAngle: number;
      radius: number; damage: number; element: Element;
    }
  | {
      kind: 'freeze'; x: number; y: number; speed: number;
      damage: number; element: Element;
      freezeDuration: number; hitRadius: number; directions: number;
    }
  | {
      kind: 'volley'; x: number; y: number; damage: number;
      element: Element; count: number; speed: number;
    }
  | {
      kind: 'wall'; x: number; y: number; radius: number; duration: number;
      damage: number; element: Element; charges: number;
    }
  | {
      kind: 'vortex'; x: number; y: number; vx: number; vy: number;
      damage: number; element: Element;
      radius: number; duration: number; hitRadius: number; dpsRatio: number;
    }
  | {
      kind: 'drain'; x: number; y: number; radius: number;
      damage: number; element: Element; ratio: number; duration: number;
    }
  | {
      kind: 'strike'; x: number; y: number; tx: number; ty: number;
      damage: number; element: Element; splash: number; stunDuration: number;
    }
  | {
      kind: 'root'; x: number; y: number; radius: number;
      damage: number; element: Element; rootDuration: number;
    }
  | {
      kind: 'mark'; x: number; y: number; radius: number;
      damage: number; element: Element;
    }
  | { kind: 'buffFx'; x: number; y: number; element: Element; heal: number }
  | { kind: 'shieldFx'; x: number; y: number; element: Element; ratio: number };

export interface SpellPlan {
  spell: SpellDef;
  damage: number;
  interval: number;
  self: SelfSpellEffect[];
  world: WorldSpellEffect[];
}

/**
 * 事件型法术的内置冷却：避免「命中 → 触发法术 → 造成伤害 → 再次命中」无限连锁。
 * 参考 PoE 的 CWDT 内置冷却设计；同时不短于 0.2 秒，防止一次范围伤害刷出多次施法。
 */
export function getTriggerCooldown(spell: SpellDef): number {
  return Math.max(0.2, Math.min(1.5, (spell.interval ?? 3) * 0.5));
}

/** 按法术类型产出施法计划；伤害 / 治疗 / 间隔全部走 UpgradeSystem 的单一公式 */
export function planSpell(
  spell: SpellDef,
  stats: PlayerStats,
  ctx: SpellCastContext,
  tuning: SpellTuning = MAIN_SPELL_TUNING,
): SpellPlan {
  const bonus = getTreasureSpellBonus(stats.equippedTreasures, spell.element);
  const range = (spell.range ?? 1) * bonus.rangeMul;
  const damage = getSpellDamage(spell, stats) ?? 0;
  const element = spell.element;
  const target = ctx.nearest ?? { x: ctx.x + 1, y: ctx.y };
  const angle = Math.atan2(target.y - ctx.y, target.x - ctx.x);

  const self: SelfSpellEffect[] = [];
  const world: WorldSpellEffect[] = [];

  switch (spell.type) {
    case 'projectile': {
      world.push({
        kind: 'projectile',
        x: ctx.x, y: ctx.y,
        vx: Math.cos(angle) * tuning.projectileSpeed,
        vy: Math.sin(angle) * tuning.projectileSpeed,
        damage, element,
        poisonRatio: spell.poisonRatio,
        poisonDuration: spell.duration ?? 3,
      });
      break;
    }
    case 'aoe': {
      // 水行：减速 + 削防；火行：击退。附加状态由元素决定，不再由 id 决定
      world.push({
        kind: 'aoe',
        x: ctx.x, y: ctx.y, radius: range,
        damage, element,
        slow: element === 'water'
          ? { mul: spell.value ?? 0.4, duration: spell.duration ?? 3 }
          : undefined,
        knockback: element === 'fire' ? (spell.value ?? 200) : undefined,
        rust: element === 'water',
      });
      break;
    }
    case 'buff': {
      const heal = getSpellHeal(spell, stats);
      self.push({ kind: 'buff', heal, speedMul: 1.3, duration: spell.duration ?? 4 });
      world.push({ kind: 'buffFx', x: ctx.x, y: ctx.y, element, heal });
      break;
    }
    case 'wall': {
      world.push({
        kind: 'wall',
        x: ctx.x, y: ctx.y, radius: range,
        duration: spell.duration ?? 4,
        damage, element,
        charges: stats.spellStacks['earth'] ?? 1,
      });
      break;
    }
    case 'strike': {
      world.push({
        kind: 'strike',
        x: ctx.x, y: ctx.y, tx: target.x, ty: target.y,
        damage, element,
        splash: range,
        stunDuration: spell.value ?? 0.5,
      });
      break;
    }
    case 'root': {
      world.push({
        kind: 'root',
        x: ctx.x, y: ctx.y, radius: range,
        damage, element,
        rootDuration: spell.value ?? 1.2,
      });
      break;
    }
    case 'melee': {
      world.push({
        kind: 'cone',
        x: ctx.x, y: ctx.y, angle,
        halfAngle: tuning.coneHalfAngle,
        radius: range, damage, element,
      });
      break;
    }
    case 'drain': {
      world.push({
        kind: 'drain',
        x: ctx.x, y: ctx.y, radius: range,
        damage, element,
        ratio: spell.value ?? 0.4,
        duration: spell.duration ?? 4,
      });
      break;
    }
    case 'freeze': {
      world.push({
        kind: 'freeze',
        x: ctx.x, y: ctx.y,
        speed: tuning.iceSpeed,
        damage, element,
        freezeDuration: spell.value ?? 2.5,
        hitRadius: ICE_NEEDLE_HIT_RADIUS,
        directions: 4,
      });
      break;
    }
    case 'vortex': {
      world.push({
        kind: 'vortex',
        x: ctx.x, y: ctx.y,
        vx: Math.cos(angle) * tuning.vortexSpeed,
        vy: Math.sin(angle) * tuning.vortexSpeed,
        damage, element,
        radius: range,
        duration: spell.duration ?? 4,
        hitRadius: 30,
        dpsRatio: tuning.vortexDpsRatio,
      });
      break;
    }
    case 'volley': {
      world.push({
        kind: 'volley',
        x: ctx.x, y: ctx.y,
        damage, element,
        count: Math.max(1, Math.round(spell.value ?? 3)),
        speed: tuning.volleySpeed,
      });
      break;
    }
    case 'shield': {
      const ratio = (spell.value ?? 0.2) * (tuning.shieldScalesWithBonus ? bonus.damageMul : 1);
      self.push({ kind: 'shield', ratio, duration: spell.duration ?? 5 });
      world.push({ kind: 'shieldFx', x: ctx.x, y: ctx.y, element, ratio });
      break;
    }
    case 'mark': {
      world.push({
        kind: 'mark',
        x: target.x, y: target.y, radius: range,
        damage, element,
      });
      break;
    }
  }

  return {
    spell,
    damage,
    interval: getSpellInterval(spell, stats),
    self,
    world,
  };
}
