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
  /** 遍历快照缓冲（depth 0） */
  private iterBuf: unknown[] = [];
  /** 嵌套快照用的次级缓冲（按深度惰性创建） */
  private iterBufs: unknown[][] = [];
  /** 当前快照嵌套深度 */
  private iterDepth = 0;

  constructor(private readonly host: CombatHost) {}

  /**
   * 把实体组内容拷进复用快照缓冲，供「遍历中可能销毁实体」的循环使用。
   *
   * 为什么必须这样做：Phaser 的 Group.getChildren() 返回内部数组 entries 的引用，
   * destroy() 经 Group.remove → Set.delete → entries.splice 会把后续元素整体前移。
   * 若直接 for...of 遍历该引用，循环索引继续自增，**紧跟被销毁元素之后的那一个
   * 实体会被跳过**。实测：12 只同帧被光环打死只结算 7 只；中毒同帧死亡只清理一半。
   *
   * 缓冲按调用深度分配（depth 0 用 iterBuf，更深用 iterBufs），
   * 因此**允许嵌套调用**：外层遍历中若经死亡回调再次触发另一个快照循环，
   * 内层会拿到另一块缓冲，不会清掉外层的遍历内容。
   *
   * @param list 实体组返回的内部数组（不复制）
   * @returns 复用缓冲；同层连续调用会互相覆盖，遍历完再调用下一次
   */
  snapshotOf<T>(list: T[]): T[] {
    const depth = this.iterDepth++;
    try {
      const buf = (depth === 0
        ? this.iterBuf
        : (this.iterBufs[depth - 1] ??= [])) as T[];
      buf.length = 0;
      for (let i = 0; i < list.length; i++) buf.push(list[i]);
      return buf;
    } finally {
      this.iterDepth--;
    }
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
