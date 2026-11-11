/**
 * 特效通用类型
 */

/**
 * 共享粒子池的发射函数（GameScene.emitParticle）。
 *
 * 实体不直接持有 GameScene，避免实体与场景互相引用；
 * 由场景在构造时把函数传进来，实体只负责「什么时候、在哪里、发什么颜色」。
 */
export type EmitParticleFn = (
  x: number,
  y: number,
  vx: number,
  vy: number,
  color: number,
  life?: number,
  scale?: number,
  grow?: boolean,
  alphaMul?: number,
) => void;
