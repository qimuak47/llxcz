/**
 * CombatResolver —— 战斗目标查询（GameScene 拆分第 3 步）。
 *
 * 这一步只迁「无副作用的目标查询」：遍历快照、四类目标收集、最近 N 个、范围计数。
 * 伤害落地（damageInRadius 等）依赖 onEnemyHit / dispatchDeath，二者又牵着
 * 死亡奖励、雷印引爆、天劫推进，属于下一步（死亡处理拆分 + 事件解环）再迁。
 */
import Phaser from 'phaser';
import { Enemy } from '../entities/Enemy';
import { Disciple } from '../entities/Disciple';
import { Ancestor } from '../entities/Ancestor';
import { Envoy } from '../entities/Envoy';
import { GodHand } from '../entities/GodHand';

/** 四类可伤害目标（不含神之手 / 木行游龙：它们的减伤与不屈规则不同） */
export type SpiritTarget = Enemy | Disciple | Ancestor | Envoy;

export interface CombatHost {
  readonly enemies: Phaser.GameObjects.Group;
  readonly disciples: Phaser.GameObjects.Group;
  readonly ancestors: Phaser.GameObjects.Group;
  readonly envoys: Phaser.GameObjects.Group;
  /** 神之手会在天劫中途生成 / 销毁，必须每次现取 */
  getGodHand(): GodHand | null;
}

export class CombatResolver {
  constructor(private readonly host: CombatHost) {}

  /**
   * 把实体组内容拷一份出来，供「遍历中可能销毁实体」的循环使用。
   *
   * 为什么必须拷贝：Phaser 的 Group.getChildren() 返回内部数组 entries 的引用，
   * destroy() 经 Group.remove → Set.delete → entries.splice 会把后续元素整体前移。
   * 若直接 for...of 遍历该引用，循环索引继续自增，**紧跟被销毁元素之后的那一个
   * 实体会被跳过**。实测：12 只同帧被光环打死只结算 7 只；中毒同帧死亡只清理一半。
   *
   * 为什么**必须每次新建**，不能复用一个缓冲（2026-12-12「满血神使暴毙」的根因）：
   * 复用只在「调用期间」计深度，可调用方真正遍历的是**函数返回之后** —— 那时深度
   * 早已归零。于是循环体里任何一个死亡回调（引雷印殉爆 → damageInRadius、溅射、
   * 连锁）再要一份快照，就会把外层正在遍历的这块缓冲清空重填：外层从当前下标起
   * 读到的全是另一批目标。灭世雷劫 / 召雷符的秒杀循环因此在遍历途中读到了被塞进来
   * 的**神使**，照着「小怪」处理，一句 `isDead = true` 把它满血判死 —— 血条 99%
   * 却出现 destroy/death 的幽灵死亡就是这么来的。租约式复用（用完归还）得让每个
   * 调用点都配 try/finally，漏一处就回到同一个坑，不如直接拷。
   *
   * @param list 实体组返回的内部数组（不复制入参，返回的是它的浅拷贝）
   * @returns 本次调用独占的新数组，调用方怎么遍历都不会被别人改写
   */
  snapshotOf<T>(list: T[]): T[] {
    return list.slice();
  }

  /**
   * 收集四类可伤害目标：妖兽 → 弟子 → 老祖 → 神使。
   * 每次返回**新数组**，调用方可以直接 push 神之手 / 木行游龙，也可以再走 snapshotOf。
   * 顺序与原先各处手写的列表一致，最近目标的并列判定不受影响。
   */
  collectTargets(): SpiritTarget[] {
    const h = this.host;
    return [
      ...h.enemies.getChildren() as Enemy[],
      ...h.disciples.getChildren() as Disciple[],
      ...h.ancestors.getChildren() as Ancestor[],
      ...h.envoys.getChildren() as Envoy[],
    ];
  }

  /**
   * 索敌（**含神之手**）：只回答「往哪打」，不参与伤害结算。
   *
   * 为什么单独开一个：`nearestTargets` 返回的是 `SpiritTarget`（妖兽 / 弟子 /
   * 老祖 / 神使四类），神之手不在这个联合里 —— 它的减伤与「不屈」规则不同，
   * 伤害必须走 `takeDamage` 的独立路径（见 damageGodHandIfInRange）。
   *
   * 但**瞄准**不该受这个限制：千机飞刃、九霄雷引这类「朝最近目标打」的法术，
   * 若用 SpiritTarget 索敌，最终战场上只有神之手时会一枚都不射 ——
   * 法术位等于凭空消失。所以这里只返回坐标，命中判定仍由调用方各自完成。
   */
  nearestAimPoints(
    x: number, y: number, count: number, radius: number,
  ): { x: number; y: number }[] {
    const scored: { x: number; y: number; d: number }[] = [];
    for (const t of this.snapshotOf(this.collectTargets())) {
      if (!t.active || (t as unknown as { isDead?: boolean }).isDead) continue;
      const d = Phaser.Math.Distance.Between(x, y, t.x, t.y);
      if (d < radius) scored.push({ x: t.x, y: t.y, d });
    }
    const gh = this.host.getGodHand();
    if (gh && gh.active && !gh.isDead) {
      const d = Phaser.Math.Distance.Between(x, y, gh.x, gh.y);
      if (d < radius) scored.push({ x: gh.x, y: gh.y, d });
    }
    scored.sort((a, b) => a.d - b.d);
    return scored.slice(0, count).map(o => ({ x: o.x, y: o.y }));
  }

  /** 半径内按距离升序取最近的 count 个存活目标 */
  nearestTargets(x: number, y: number, count: number, radius: number): SpiritTarget[] {
    const scored: { t: SpiritTarget; d: number }[] = [];
    for (const t of this.snapshotOf(this.collectTargets())) {
      if (!t.active || (t as unknown as { isDead?: boolean }).isDead) continue;
      const d = Phaser.Math.Distance.Between(x, y, t.x, t.y);
      if (d < radius) scored.push({ t, d });
    }
    scored.sort((a, b) => a.d - b.d);
    return scored.slice(0, count).map(o => o.t);
  }

  /** 半径内存活目标数（含神之手） */
  countEnemiesInRadius(x: number, y: number, radius: number): number {
    const r2 = radius * radius;
    let n = 0;
    const probe = (e: { active: boolean; isDead?: boolean; x: number; y: number }): void => {
      if (!e.active || e.isDead) return;
      const dx = e.x - x;
      const dy = e.y - y;
      if (dx * dx + dy * dy >= r2) return;
      n++;
    };
    for (const e of this.collectTargets()) probe(e);
    const gh = this.host.getGodHand();
    if (gh) probe(gh);
    return n;
  }
}
