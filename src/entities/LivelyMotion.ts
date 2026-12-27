/**
 * 活物化运动与动态环境暗纱（纯函数 + 参数表，不 import Phaser）
 *
 * 原则：
 * - 所有形变只作用于「可见渲染层」（Enemy.art / Player.bodyArt），绝不改物理 body 或实体坐标；
 * - 所有曲线末端严格归零，阻尼曲线自带过冲回弹；
 * - 参数集中在这里，后续调手感只改本文件。
 */
import type { EnemyKind } from './Enemy';

export const LIVELY_TUNING = {
  /** 环境暗纱（battleDim）：空场基础 alpha、满怪潮额外 alpha、天劫/魔化目标 alpha、每秒收敛速率 */
  dimBaseAlpha: 0.16,
  dimCrowdExtra: 0.09,
  dimCrowdRefCount: 110,
  dimCrisisAlpha: 0.36,
  dimSmoothRate: 1.8,

  /** 妖兽受击挤压时长（秒）与冷却（秒）：带冷却防高频连击/DoT 把怪压成永久薄片 */
  enemyHitDur: 0.14,
  enemyHitCooldown: 0.11,
  enemyHitPower: 0.24,

  /** 妖兽步态：不同移动方式的最大压缩/拉伸幅度 */
  gaitAmpRunner: 0.08,   // 兔 / 狼：奔袭两拍弹跳
  gaitAmpFlyer: 0.05,    // 蝠 / 枭：悬浮振翅
  gaitAmpCrawler: 0.05,  // 蛇 / 蟹：贴地蠕动
  gaitAmpBoss: 0.04,     // 统领：重体慢压

  /** 主角受击挤压时长（秒）、峰值幅度与纯视觉后撤距离（像素） */
  playerHitDur: 0.16,
  playerHitSquash: 0.14,
  playerHitPushBack: 4.5,
} as const;

/** 妖兽步态姿态（相对基准缩放的乘子与像素偏移） */
export interface GaitPose {
  sx: number;
  sy: number;
  dy: number;
  rot: number;
}

/**
 * 计算一类妖兽在步态相位 `phase`（弧度）、归一移动强度 `moveFactor`（0~1）下的步态形变。
 * 只做纯函数计算，不依赖 Phaser；'toad' 在跳跃窗口内传 `inHopWindow = true`。
 */
export function sampleEnemyGait(
  kind: EnemyKind,
  phase: number,
  moveFactor: number,
  inHopWindow: boolean,
  out: GaitPose,
): GaitPose {
  const T = LIVELY_TUNING;
  const m = Math.max(0, Math.min(1, moveFactor));
  out.sx = 1; out.sy = 1; out.dy = 0; out.rot = 0;
  switch (kind) {
    case 'rabbit':
    case 'wolf': {
      // 四足奔袭：两拍起伏（一周期两次触地），腾起时拉长、落地时压扁
      const s = Math.sin(phase);
      out.sx = 1 - s * T.gaitAmpRunner * 0.85 * m;
      out.sy = 1 + s * T.gaitAmpRunner * m;
      out.dy = -Math.abs(Math.cos(phase)) * 3.2 * m;
      out.rot = s * 0.035 * m;
      return out;
    }
    case 'bat':
    case 'owl': {
      // 飞行悬浮：整体上下浮 + 身体微倾 + 翼面轻微收放，不做落地压扁
      const s = Math.sin(phase);
      out.sx = 1 + s * T.gaitAmpFlyer * m;
      out.sy = 1 - s * T.gaitAmpFlyer * 0.8 * m;
      out.dy = Math.sin(phase * 0.5) * 2.8 * m;
      out.rot = Math.sin(phase * 0.5) * 0.07 * m;
      return out;
    }
    case 'snake':
    case 'crab': {
      // 贴地蠕动 / 横行：横向伸缩为主、纵向微伏，蟹带左右摇摆
      const s = Math.sin(phase);
      out.sx = 1 + s * T.gaitAmpCrawler * m;
      out.sy = 1 - s * T.gaitAmpCrawler * 0.7 * m;
      out.dy = -Math.abs(s) * 0.8 * m;
      out.rot = kind === 'crab' ? s * 0.075 * m : s * 0.025 * m;
      return out;
    }
    case 'toad': {
      // 蛙跳：非跳跃窗蓄力微蹲，跳跃窗身体拔高拉长（把原有 hopWindow 节奏演出来）
      if (inHopWindow) {
        out.sx = 0.93; out.sy = 1.12; out.dy = -2.5;
      } else {
        out.sx = 1.04; out.sy = 0.95; out.dy = 0.6;
      }
      return out;
    }
    case 'boss':
    default: {
      const s = Math.sin(phase);
      out.sx = 1 - s * T.gaitAmpBoss * m;
      out.sy = 1 + s * T.gaitAmpBoss * m;
      out.dy = -Math.abs(s) * 1.4 * m;
      return out;
    }
  }
}

/** 各类妖兽步态相位推进速度（rad/s，满速时） */
export function gaitAngularSpeed(kind: EnemyKind): number {
  switch (kind) {
    case 'rabbit': return 18;
    case 'wolf': return 20;
    case 'bat': return 22;
    case 'owl': return 12;
    case 'snake': return 9;
    case 'crab': return 10;
    case 'toad': return 6;
    case 'boss': return 7;
  }
}

/**
 * 受击阻尼回弹振幅：u = 已进行比例（0..1）。
 * 起始于 `power`（压扁最大），随后过冲反向拉伸、指数包络衰减，u ≥ 1 严格返回 0。
 */
export function dampedHitImpulse(u: number, power: number): number {
  if (u <= 0) return power;
  if (u >= 1) return 0;
  return power * (1 - u) * (1 - u) * Math.cos(u * Math.PI * 2.2);
}

/** 动态地面暗纱目标 alpha（唯一算法）：随怪潮密度在 base~base+extra 缓变，天劫/魔化压到 crisis 值 */
export function battleDimTargetAlpha(input: {
  enemyCount: number; tribulation: boolean; desolation: boolean;
}): number {
  const T = LIVELY_TUNING;
  const crowd = Math.max(0, Math.min(1, input.enemyCount / T.dimCrowdRefCount));
  const normal = T.dimBaseAlpha + crowd * T.dimCrowdExtra;
  return (input.tribulation || input.desolation) ? Math.max(normal, T.dimCrisisAlpha) : normal;
}
