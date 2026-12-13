/**
 * 防御系统 - 独立模块，通过组合方式扩展实体防御属性
 * 遵循开闭原则：不修改现有类，通过接口扩展
 *
 * 防御效果：每次受到伤害时先减去防御值再进行后续计算
 * 伤害 = max(1, 原始伤害 - 防御值)
 */

/**
 * 末法魔化：伤害通过率。
 *
 * 减伤 92% ⇒ `amount * 0.08`（更早是 `0.05` 即 95%、`0.12` 即 88%）。
 * 六类主线实体（`Enemy` / `Disciple` / `Ancestor` / `Envoy` / `GodHand` / `WoodDragon`）
 * 都在 `takeDamage` 里用它，抽到此处保证改一处生效、不会两边不一致。
 * 按最大生命百分比结算的法宝特效走 `pierceDesolation`，跳过这一步。
 */
export const DESOLATION_DAMAGE_MUL = 0.08;

/**
 * 单次伤害的可选项。由**攻击方**带来（不是目标的属性），
 * 因此作为参数传给 `takeDamage`，而不是塞进实体字段等下一次命中来读。
 */
export interface DamageOptions {
  /**
   * 无视防御（千机飞刃进化）。
   * 只跳过「减去防御」这一步：末法魔化、五行减伤、同属性吸收都不在这里，
   * 它们分别由目标的 `pierceDesolation` / `lastAttackElement` 控制。
   */
  ignoreDefense?: boolean;
  /**
   * 无视五行减伤与**同属性吸收**（千机飞刃进化）。
   *
   * 吸收也算「五行防御」：如果只跳过减伤、保留吸收，进化飞刃打在同属性的
   * 神使身上反而会给他回血 —— 玩家看到的是「我的进化伤害变成了治疗」。
   * 末法魔化不在这里（那由 `pierceDesolation` 单独控制）。
   */
  ignoreElementReduction?: boolean;
  /**
   * 无视**全部**减伤（坚震甲胄的护盾破碎反弹）。
   *
   * 一次跳过三件事：末法魔化、五行减伤 / 同属性吸收、防御。
   * 它们是「同一份伤害被逐层削薄」，反弹要读作「把吃进去的那一份原样还回去」，
   * 所以三层必须一起跳 —— 只跳其中一层会出现「打妖兽 40 点、打弟子 5 点」
   * 这种同一发伤害两套结果的口径分裂。
   *
   * **不覆盖**的三类，它们是生存闸门而不是减伤数值：
   *   · 神之手的「不屈」（单次 / 每秒上限）—— 这是防一击秒杀的设计底线，
   *     绕过它等于让护盾反弹变成处决；
   *   · 游龙的本行 / 土行免疫 —— 免疫是「打不中」，不是「打得轻」；
   *   · 目标的护盾吸收 —— 已由上层的护盾结算独立处理，与减伤不同源。
   */
  ignoreAllReduction?: boolean;
  /**
   * 无视**末法魔化**（92% 减伤）这一层，其余减伤（五行 / 防御）照旧。
   *
   * 与 `pierceDesolation` 的区别只是入口：那个是各实体 `takeDamage` 的位置参数，
   * 只有 `Enemy/Disciple/Ancestor` 有；中毒是「按每秒结算的 DoT」，
   * 六个实体都要能穿透，统一走 opts 才不会出现「妖兽穿、神使不穿」。
   *
   * 为什么中毒该穿透：它是按最大生命百分比结算的消耗，
   * 魔化期被压到 0.24%/秒等于这个 debuff 整段失效。
   */
  ignoreDesolation?: boolean;
}

/** 防御属性持有者接口 */
export interface IDefensible {
  /** 当前防御值 */
  defense: number;
  /** 临时防御加成（土行符箓等） */
  tempDefense: number;
  /** 临时防御持续时间 */
  tempDefenseTimer: number;
  /**
   * 额外固定防御加成（法宝、升级等），恒定生效不随 tempDefenseTimer 衰减。
   * 默认 0，以兼容仅实现原有三字段的既有实体。
   */
  extraDefense?: number;
}

/** 防御系统工具类 */
export class DefenseSystem {
  /**
   * 创建初始防御属性
   * @param baseDefense 初始基础防御值
   * @param extraDefense 额外固定加成（如法宝加成、升级加成），不参与临时防御衰减
   */
  static createDefense(baseDefense = 0, extraDefense = 0): IDefensible {
    return {
      defense: baseDefense,
      tempDefense: 0,
      tempDefenseTimer: 0,
      extraDefense,
    };
  }

  /** 计算实际防御值（基础 + 临时 + 额外固定加成） */
  static getEffectiveDefense(d: IDefensible): number {
    return d.defense + d.tempDefense + (d.extraDefense ?? 0);
  }

  /** 应用伤害减免，返回实际伤害值 */
  static applyDefense(d: IDefensible, rawDamage: number): number {
    return Math.max(1, rawDamage - DefenseSystem.getEffectiveDefense(d));
  }

  /** 更新临时防御计时器 */
  static updateDefense(d: IDefensible, dt: number): void {
    if (d.tempDefenseTimer > 0) {
      d.tempDefenseTimer -= dt;
      if (d.tempDefenseTimer <= 0) {
        d.tempDefense = 0;
      }
    }
  }

  /** 施加临时防御 */
  static applyTempDefense(d: IDefensible, amount: number, duration: number): void {
    d.tempDefense = Math.max(d.tempDefense, amount);
    d.tempDefenseTimer = Math.max(d.tempDefenseTimer, duration);
  }
}

/** 五行减伤系统 - 神使/神之手专用 */
export class ElementReductionSystem {
  /** 计算五行减伤后的伤害 */
  static applyReduction(rawDamage: number, reductionRate: number): number {
    return rawDamage * (1 - reductionRate);
  }

  /** 判断是否同属性吸收（返回 true 表示吸收，不掉血且回血） */
  static isSameElementAbsorb(attackElement: string, defenderElement: string): boolean {
    return attackElement === defenderElement && attackElement !== 'none';
  }
}
