import { viewW, viewH, applyRenderScale, snapFollowCamera, setFollowBounds } from '../utils/render';
/**
 * GameScene - 主战斗场景
 * 负责：玩家、敌人、投射物、灵石的生成与碰撞
 * 波次系统：随时间推移敌人变多变强，定期出现 boss
 * 升级流程：经验满 → 暂停 → 显示三选一 → 继续
 */
import Phaser from 'phaser';
import { COLORS } from '../utils/colors';
import { Player } from '../entities/Player';
import { Enemy, EnemyKind } from '../entities/Enemy';
import { Projectile } from '../entities/Projectile';
import { XPGem } from '../entities/XPGem';
import { SpellProjectile, ICE_NEEDLE_HIT_RADIUS } from '../entities/SpellProjectile';
import { BOUNCE_SWORD, FROST_TRAIL, BASE_PROJECTILE_HIT_RADIUS, MIRROR_BLADE, EVOLVED, COUNTER_PALM } from '../systems/SpellConstants';
import { EarthWall } from '../entities/EarthWall';
import { Disciple } from '../entities/Disciple';
import {
  Envoy, ENVOY_WATER_RUST_CHANCE, ENVOY_WATER_SUMMON,
  ENVOY_FIRE_COUNTER, ENVOY_FLAME_SPEED, ENVOY_EARTH_CRUSH, ENVOY_METAL_SPEAR,
  ENVOY_ELEMENT_REDUCTION, DEATH_STRIFE,
} from '../entities/Envoy';
import { Ancestor } from '../entities/Ancestor';
import { GodHand, GOD_HAND_STATS, FINAL_GOD_HAND_ELEMENT_REDUCTION } from '../entities/GodHand';
import { WoodDragon, woodDragonStats } from '../entities/WoodDragon';
import { Shop, SHOP_REENTER_CD } from '../entities/Shop';
import { FireVortex, spawnVortexBurst } from '../entities/FireVortex';
import { SwordSpiritGroup } from '../entities/SwordSpirit';
import { PullField, PullTarget } from '../entities/PullField';
import { FrostPatch, FrostTarget } from '../systems/FrostPatch';
import { VirtualJoystick } from '../systems/VirtualJoystick';
import {
  createInitialStats, applyUpgrade, rollUpgrades,
  PlayerStats, Upgrade, SHOP_SPELL_POOL, UPGRADE_POOL, SpellDef,
  findSpellUpgrade, spellStackCap, spellUpgradeCost,
} from '../systems/UpgradeSystem';
import { SaveSystem } from '../systems/SaveSystem';
import { Element, elementMultiplier, ELEMENT_COLORS, ELEMENT_NAMES } from '../systems/ElementSystem';
import { WorldSpellEffect, planVolleyShots } from '../systems/SpellRuntime';
import {
  MARK_TUNING, MarkState, ReactionDef,
  addThunderMark, applyElementMark,
} from '../systems/MarkSystem';
import { Treasure, TreasureGrade, rollTreasure, rollTreasureGrade, TREASURE_DROP, GRADE_NAMES, GRADE_COLORS, canSynthesize, getUpgradedTreasure, TREASURE_POOL, sumTreasurePassiveBonus, getTreasureSpellBonus, GREEN_TIME_FIXED_SPEED } from '../systems/TreasureSystem';
import { bakeArt, bakeCanvasTexture } from '../utils/artCache';
import { FxSystem, HIT_FX_LIFE } from '../systems/FxSystem';
import { PauseController } from '../systems/PauseController';
import { CombatResolver, SpiritTarget } from '../systems/CombatResolver';
import { ThunderMarkSystem, MarkTarget } from '../systems/ThunderMarkSystem';
import { DeathRewardSystem } from '../systems/DeathRewardSystem';
import { LevelUpSystem } from '../systems/LevelUpSystem';
import { ShopSystem } from '../systems/ShopSystem';
import { SpellEffectSystem } from '../systems/SpellEffectSystem';
import { playElementCast, playLevelUpBurst } from '../systems/SpellFx';
import { spawnAxeSwing } from '../systems/AxeSwing';
import { spawnWoodDrainField } from '../systems/WoodDrainField';
import { spawnThornBurst } from '../systems/ThornBurst';
import { spawnCounterPalm } from '../systems/CounterPalm';
import { checkSynthesizable, executeSynthesis, RECIPES, Recipe } from '../systems/SynthesisSystem';
import { DebuffSystem, RUST_DEBUFF, DebuffType } from '../systems/DebuffSystem';
import { DebuffAura } from '../systems/DebuffAura';
import { DefenseSystem } from '../systems/DefenseSystem';
import { damageStats, DamageSnapshot } from '../systems/DamageStats';
import {
  levelAuraScale, xpNeededAtLevel, MAGNETIC_BURST_DURATION,
} from '../systems/PlayerGrowth';
import {
  enemyHpScale, enemyAtkScale, speedBonusAt, defenseBonusAt, bossHpScale, eliteHpScale,
  tribulationTimeScale, envoyHpScale, envoyAtkScale, envoyBonusHp,
  ENVOY_KILL_DEFENSE_BONUS, TRIBULATION_EXTRA_HP_STEP,
  BEAST_DROP_GEMS, BOSS_DROP_GEMS, DISCIPLE_DROP_GEMS, INNER_DISCIPLE_DROP_GEMS, ANCESTOR_DROP_GEMS,
  ENVOY_DROP_GEMS, ENVOY_DROP_GEM_XP, GOD_HAND_DROP_GEMS, GOD_HAND_DROP_XP_PER_SECOND,
  ENEMY_WOLF_SNAKE_UNLOCK_SECONDS, ENEMY_OWL_UNLOCK_SECONDS, ENEMY_CRAB_UNLOCK_SECONDS,
  ENEMY_TOAD_UNLOCK_SECONDS, INNER_DISCIPLE_UNLOCK_SECONDS, INNER_DISCIPLE_KILLS_PER_SPAWN,
  MAX_ACTIVE_INNER_DISCIPLES,
  DISCIPLE_SPAWN_MIN_SECONDS, DISCIPLE_SPAWN_MAX_SECONDS, BOSS_SPAWN_INTERVAL_SECONDS,
  ANCESTOR_KILLS_PER_SPAWN, ENVOYS_PER_ROUND,
} from '../systems/EnemyStats';
import { SpiritTreasureEntity } from '../entities/SpiritTreasureEntity';
import { slashCrescentTexture, spiritTreasureIconTexture } from '../entities/SpiritTreasureArt';
import { SPIRIT_TREASURE_POOL, MELT_VALUES, SpiritTreasureId } from '../systems/SpiritTreasureSystem';
import { upgradeIcon } from '../ui/UpgradeIcon';
import {
  createUpgradeCard as buildUpgradeCard, createUpgradeRow, confirmUpgradeCard as playCardConfirm,
} from '../ui/UpgradeCard';
import { createShopPanel, createSectionTitle, createShopButton, createPager, ShopPanelHandle } from '../ui/ShopPanel';
import { showEventBanner } from '../ui/EventBanner';
import { createShopArrow, ShopArrowHandle } from '../ui/ShopArrow';
import { glyphTexture } from '../ui/Glyphs';
import { wrapByChars, COIN_NAME } from '../utils/format';

/** 主线地图尺寸：放在使用侧，避免入口 main.ts 与 GameScene 互相导入 */
const WORLD_W = 2880;
const WORLD_H = 1620;

/** 商店初始价格（灵钱） */
const SHOP_COST_INIT = 8;
/** 商店每次购买/刷新后的价格倍率 */
const SHOP_COST_GROWTH = 1.5;
/** 商店价格上限（灵钱） */
const SHOP_COST_MAX = 1500;
/** 普通坊市基础刷新间隔（秒） */
const SHOP_SPAWN_INTERVAL = 25;
/** 坊市刷新间隔上限（秒）：消费惩罚累计到此不再增长 */
const SHOP_SPAWN_INTERVAL_MAX = 60;
/** 每在普通坊市消费一次，后续刷新间隔增加（秒） */
const SHOP_BUY_INTERVAL_PENALTY = 1;
/** 氪命爆种扣除的生命比例 */
const MAGNETIC_BURST_COST_RATIO = 0.5;
/**
 * 普攻电弧的落点判定半径（像素）。
 * 电弧在开火瞬间就打到了目标，按落点距离取最近的一只；
 * 给一点余量是因为开火那一帧目标可能刚被击退/牵引。
 */
const ARC_HIT_RADIUS = 44;
/** 土墙接触伤害的判定半径（墙自身半径 20 + 敌人半径余量） */
const EARTH_WALL_DAMAGE_RADIUS = 44;
/** 土墙接触伤害的结算间隔（秒） */
const EARTH_WALL_DAMAGE_INTERVAL = 1;
/** 最终决战的五行神使生命：固定值，不随时间/天劫成长 */
const FINAL_ENVOY_HP = 15000;
/** 妖兽统领死亡爆发的五行伤害基础值 */
const BOSS_DEATH_BURST_BASE = 50;
/** 妖兽统领死亡爆发的五行伤害：每存活 1 秒 +0.3 */
const BOSS_DEATH_BURST_TIME_MUL = 0.3;
/**
 * 灭世雷劫对 BOSS 的最大生命百分比。
 * 0.2 → **0.12**（2026-11-21）：一发 20% 让「打 Boss」变成一个纯计时问题，
 * 玩家构筑的价值被这件法宝吞掉。12% 仍明显强于常规输出，但需要配合。
 */
const ARMAGEDDON_BOSS_RATIO = 0.12;
/** 火焰漩涡（商店火行）每秒伤害相对火球面板伤害的系数 */
const VORTEX_DPS_RATIO = 1.2;
/** 千机飞刃的搜索半径（像素）：超出这个距离就不选它当目标 */
const VOLLEY_SEARCH_RADIUS = 520;
/**
 * 弹体出屏销毁的额外边距（像素）。
 * 60 → 300：敌方神使 / 精英的慢速弹体在玩家拉开距离时，
 * 60px 的视野余量会让它们刚飞出画面就被清掉；放宽到 300px 后，
 * 只要还在弹体寿命内，它就有机会继续追到玩家。
 */
const PROJECTILE_CULL_MARGIN = 300;
/** 泥沼蟾死亡毒瘴：范围（像素）/ 中毒比例（每秒最大生命）/ 持续秒数 */
const TOAD_DEATH_CLOUD_RANGE = 150;
const TOAD_DEATH_POISON_RATIO = 0.02;
const TOAD_DEATH_POISON_SECONDS = 5;
/**
 * 先天灵宝「斩阎罗」每次劈砍削掉的敌人生命上限比例。
 * 0.07 → **0.10**（2026-11-21）：削上限是它唯一不可替代的地方（对 BOSS 也生效），
 * 7% 需要劈 14 刀才砍半，实战里读不出「宝刀」的手感。
 * 注意它削的是**上限**，不是当前血量 —— 只有「当前血量被上限压下来」那段才计入伤害统计。
 */
const ZHAN_YAN_LUO_MAXHP_CUT = 0.1;
/**
 * 先天灵宝「斩阎罗」的攻击半径（像素）。
 * 判定与刀光动画共用这一个值：改半径时月牙刀光、残影、火星按同比例放大，
 * 不会出现「打得远但刀光只到一半」的错位。
 */
const ZHAN_YAN_LUO_RANGE = 400;
/** 刀光美术的标定半径（刀光素材按 300 半径标定），用于换算放大倍数 */
const ZHAN_YAN_LUO_ART_BASE_RANGE = 300;
/**
 * 红色坊市旁边那个普通坊市的中心距。
 * 两个坊市都是贴身体触发（物理体半径 24），130px 时判定圈既不重叠、
 * 也不会出现「站在中间同时弹两个 UI」。
 */
const SHOP_PAIR_GAP = 130;
/**
 * 蓝色坊市的刷新间隔（秒）。
 *
 * 3 分钟一次，独立于普通坊市的 25 秒节奏：普通坊市卖「新法术」，
 * 蓝坊做「已有法术的深度」，两者不是同一类资源，共用一个计时器会互相挤掉。
 */
const BLUE_SHOP_SPAWN_INTERVAL = 180;
/**
 * 蓝色坊市的生成半径（像素）。
 *
 * 需求是「玩家 300 范围附近」，取 240~300：太近会压在身上（判定圈半径 24，
 * 出生即触发），太远则失去「就在附近」的意义。
 */
const BLUE_SHOP_SPAWN_RADIUS = 300;
/**
 * 坊市指引箭头的显示时长（秒）。
 * 坊市从出现到走进去通常要十几秒，5 秒的旧值在这条路走一半就消失了。
 */
const SHOP_ARROW_SECONDS = 15;
/**
 * 指引箭头与玩家的距离（像素）。
 *
 * 固定在 180 而不是原先「出生瞬间的位置」：箭头是**给玩家看的导航**，
 * 应该贴在玩家身边随走随指；写死在最初坐标后，玩家一移动箭头就落在身后。
 */
const SHOP_ARROW_RADIUS = 180;
/** 箭头末段淡出的时长（秒），避免时间到了硬消失 */
const SHOP_ARROW_FADE = 1.2;
/**
 * 绿日光阴（天品法宝）的加速持续秒数。
 * 固定移速值本身在 `TreasureSystem.GREEN_TIME_FIXED_SPEED`（法宝数据所在处），
 * 场景不另存一份 —— 否则主线的 300 与竞技场的 300 会各改各的。
 */
const GREEN_TIME_BUFF_SECONDS = 3;
/**
 * 玩家法术的震屏强度倍率。
 *
 * 法术是**周期性自动释放**的（2~4 秒一轮，另有 4 秒一次的磁暴），
 * 单个 0.004~0.01 的强度看似不重，但几路同时开火时会变成持续抖动，
 * 玩久了晕。这里统一压到 50%，只改振幅不改时长（时长影响"打击感"，振幅影响"晃"）。
 * 受击、Boss 死亡、法宝特效等**非玩家法术**的震屏不走这里。
 */

/**
 * 主流程可被攻击目标的联合类型。
 * 先天灵宝的范围判定需要同时读取坐标、生命上限并施加伤害，
 * 因此这里必须是有这些成员的实体类型，而不是只带 x/y 的结构类型。
 */
/**
 * 可承载「引雷印」的目标。
 * 五行反应仍只挂妖兽（`Enemy`）；引雷印是命中叠层规则，
 * 精英 / 神使 / 神之手 / 游龙也要能叠，否则 BOSS 战里这条法术完全空转。
 */

interface UpgradeChoice {
  upgrade: Upgrade;
  card: Phaser.GameObjects.Container;
}

/** 升级表现的参数 */
const LEVEL_UP_RING_R = 72;        // 地面冲击环半径
const LEVEL_UP_TEXT_RISE = 50;     // 「Lv.N」上浮距离
const LEVEL_UP_FX_MIN_GAP = 250;   // 两次升级表现的最小间隔（毫秒），防连升时多根光柱叠加

/** HUD 连续数值的推送间隔（秒）。离散状态变化仍会立即推送 */
const UI_EMIT_INTERVAL = 0.05;

/**
 * 同屏对象数量上限。
 *
 * 背景：敌人生成速率随时长无界增长（`count = 1 + elapsed/40`、`interval` 下限 0.4s），
 * 约 10 分钟后可达每秒 40 只；弟子每 12~18 秒一个且不会自然消亡。
 * 两者若不封顶，长局后期会累积到玩家无法处理、对象数也无限增长。
 * 达上限时的策略都是「跳过本轮生成」，不改变已有难度手感，清场后自动恢复。
 */
const MAX_ACTIVE_ENEMIES = 200;
const MAX_ACTIVE_DISCIPLES = 60;
/**
 * 灵石软上限。超过后全部强制吸附飞向玩家（经验不损失，只是不再原地等待），
 * 使同屏灵石数量快速回落。灵石本身已有 10 秒生命周期，此上限只防瞬时堆积。
 */
const GEM_SOFT_CAP = 80;

/** 命中火花参数 */

/**
 * 飘字参数。
 * 文本对象比 Image 贵，池上限压低；同一目标两次飘字的最小间隔用于抑制
 * 「多段法术 / 高频命中」时的数字刷屏（视觉噪音比缺失更糟）。
 */
const FLOAT_TEXT_GAP = 0.09;   // 同一目标两次飘字的最小间隔（秒）
/** 回血飘字色：比 COLORS.GREEN 亮一档，暗底上更容易被扫到（与治疗光效同色系） */
const HEAL_TEXT_COLOR = 0x81c784;

/**
 * 火行符箓（门派弟子 / 宗门老祖的五行符箓之一）。
 *
 * 2026-10-25 修的一个**帧率相关 bug**：原实现用 `delayedCall(16)` 自链推进，
 * 每 tick 固定走 `150 * (1/60)` px —— 也就是"速度"取决于定时器被真正跑了多少次。
 * 60fps 下约 150px/s，30fps 下只剩 75px/s，掉帧严重时更低；而爆炸时刻按**真实时间 2 秒**判定。
 * 实测（900×620 无头）符箓 2 秒只飞了 73px，在离玩家 228px（> 220 爆炸半径）的半空炸开，
 * 玩家看到的就是「符箓飘过来、炸了、没伤害」。
 *
 * 现在：飞行与判定全部走 `update(dt)`，速度与帧率无关；爆炸后再留 FIRE_LINGER 秒命中窗口，
 * 覆盖玩家 0.6 秒无敌帧 —— 否则"刚被飞剑擦到、符箓炸在脸上"同样一点伤害都没有。
 */
const FIRE_FLY_TIME = 2;        // 飞行时长（秒）
const FIRE_FLY_SPEED = 150;     // px/s
const FIRE_BLAST_RANGE = 220;   // 爆炸半径
const FIRE_LINGER = 0.65;       // 爆炸后的命中窗口（≥ 玩家 0.6s 无敌帧）
const FIRE_CASTER_FLEE = 180;   // 施法者躲闪速度 px/s

/**
 * 本场景注册的自定义事件名清单。
 *
 * create 时先清空以防场景重启叠加；shutdown 时也必须清空 ——
 * 否则场景已关闭但监听器仍在，一旦外部（例如未一并停止的 UIScene）emit，
 * 就会在「死场景」上执行业务逻辑并抛错（如 cameras.main 为 undefined 后读 scrollX）。
 */
const CUSTOM_SCENE_EVENTS = [
  'player-fire', 'player-attack-fx', 'chain-fx', 'chain-damage',
  'player-storm', 'disciple-fire', 'disciple-talisman',
  'envoy-fire', 'envoy-fire-counter', 'envoy-pillar', 'envoy-summon-dragon', 'pillar-break', 'enemy-shot', 'inner-disciple-shield',
  'envoy-crush-windup', 'envoy-crush-start', 'envoy-crush-trail', 'envoy-crush-end',
  'spawn-fire-vortex', 'godhand-metal', 'godhand-wood', 'godhand-water',
  'godhand-fire', 'godhand-earth', 'godhand-rock-launch',
  'spell-effects',
  'spell-metal', 'spell-wood', 'spell-water', 'spell-fire', 'spell-earth',
  'spell-thunder', 'spell-vine',
  'spell-shop-metal', 'spell-shop-wood', 'spell-shop-water', 'spell-shop-fire', 'spell-shop-earth', 'spell-shop-earth2',
  'earth-shield-reflect', 'fire-shield-absorb',
  'player-hit', 'player-dead',
  /** 法术自损（焚血符）：与 player-hit 分开，避免自损被当成「受伤」触发受击反击 */
  'player-hp-cost',
  'envoy-spawn', 'envoy-update', 'envoy-dead', 'envoy-shared-fate',
  'boss-spawn', 'boss-dead',
  'ui-update', 'magnetic-burst',
];

/**
 * 火行符箓的运行时状态。
 *
 * 存在理由：原实现把 x/y/t 全塞在闭包里，只靠一条定时器链自己续命 ——
 * 既没法按 dt 推进，也没法在场景关闭时清理。
 */
interface FireTalisman {
  gfx: Phaser.GameObjects.Graphics;
  /** 当前位置 */
  x: number;
  y: number;
  /** 已飞行时间（秒） */
  fly: number;
  /** 爆炸后经过的时间；< 0 表示还没炸 */
  blast: number;
  /** 伤害（爆炸瞬间按当时的战局时间结算） */
  dmg: number;
  caster: any;
}

/**
 * 坊市指引箭头的运行时状态。
 *
 * 与旧实现的差别：旧版把箭头坐标在**生成瞬间**算死（player + 150px），
 * 之后只是一个固定在图上的三角形在闪 —— 玩家一走动，箭头就留在原地、
 * 指向也不再跟着坊市。现在只存「坊市坐标 + 剩余寿命」，
 * 每帧按玩家当前位置重算角度与落点（见 updateShopArrows）。
 */
interface ShopArrow {
  /** 烘焙纹理的箭头句柄（运行时只动 transform） */
  handle: ShopArrowHandle;
  /** 指向的目标（坊市坐标） */
  shopX: number;
  shopY: number;
  color: number;
  /** 剩余显示时间（秒） */
  life: number;
  /** 累计显示时间（秒），只用来驱动呼吸脉动 */
  t: number;
}

export class GameScene extends Phaser.Scene {
  // ===== 实体 =====
  private player!: Player;
  private enemies!: Phaser.GameObjects.Group;
  private disciples!: Phaser.GameObjects.Group;   // 门派弟子精英怪
  private envoys!: Phaser.GameObjects.Group;      // 天劫神使
  private ancestors!: Phaser.GameObjects.Group;   // 宗门老祖
  private godHand: GodHand | null = null;         // 神之手
  private projectiles!: Phaser.GameObjects.Group;
  private spellProjectiles!: Phaser.GameObjects.Group;  // 五行法术投射物
  private earthWalls!: Phaser.GameObjects.Group;        // 土墙
  private gems!: Phaser.GameObjects.Group;
  private shops!: Phaser.GameObjects.Group;       // 商店
  private fireVortices!: Phaser.GameObjects.Group; // 火焰漩涡
  /**
   * 龙形召唤物：木行游龙（神之手木行）与水行蛟龙（水行神使受击）共用一个数组。
   * 范围法术、索敌、雷劫都按这一个数组取目标，新增变体不必再改各处的目标收集。
   */
  private woodDragons: WoodDragon[] = [];
  /**
   * 残影寒潭的地面冰面（最多 FROST_TRAIL.maxPatches 块）。
   * 收进数组、create 清空、shutdown 销毁 —— 与所有持续对象同一套约定：
   * Phaser 重开一局复用同一场景实例，不清就会拿着已销毁的贴图。
   */
  private frostPatches: FrostPatch[] = [];
  /**
   * 进化（罡气反震）：目标身上的罡气印记（层数 + 剩余秒数）。
   * 只覆盖 damageInRadius 的四类主体目标；到期整条删除，create/shutdown 清空。
   */
  private counterMarks = new Map<object, { stacks: number; timer: number }>();
  /** 沧溟引潮（牵引场域） */
  private pullFields: PullField[] = [];
  /**
   * 沧溟引潮的净化计时：站在自己的场里，每隔 `field.dispelInterval` 秒
   * 驱散一层 debuff（3.3 秒起，每叠加一层 −0.4 秒）。
   * 只有一份 —— 多个场是「仍然只驱散一次」，不是按场数叠加。
   */
  private pullDispelAcc = 0;
  /**
   * 进化后「草根汲取」的领域记录（只存几何 + 到期时间）。
   * 用来判断「老雷是否站在自己的领域里」→ 获得对敌方投射物的 50% 闪避。
   * 吸血/伤害那段仍走 `spawnWoodDrainField` + delayedCall，这里只是一份位置索引。
   */
  private evolvedDrainZones: {
    x: number; y: number; radius: number; until: number;
    /** 进化的站场回血（每秒），随施法效果下发（4 × 堆叠等级） */
    regenPerSecond: number;
  }[] = [];
  /** 剑灵随行：数量 / 相位 / 清理由宿主类统一管（与竞技场共用同一份实现） */
  private swordSpirits!: SwordSpiritGroup;
  /** 在飞的火行符箓（dt 驱动，见 updateFireTalismans） */
  private fireTalismans: FireTalisman[] = [];
  /** 活着的坊市指引箭头（dt 驱动，见 updateShopArrows） */
  private shopArrows: ShopArrow[] = [];
  private fxGfx!: Phaser.GameObjects.Graphics;
  private desolationOverlay!: Phaser.GameObjects.Rectangle;

  // ===== 输入 =====
  private joystick!: VirtualJoystick;
  /**
   * 视口变化处理。必须保存引用：监听器挂在全局 ScaleManager 上，
   * 场景关闭不会自动移除，需要用同一引用在 shutdown 时卸载。
   */
  private onViewportResize = (): void => {
    // 跟随偏移与视口尺寸相关，窗口变化后必须重算
    applyRenderScale(this, 'follow');
    // 边界补偿量依赖相机尺寸，横竖屏切换后同样要重算，
    // 否则旋转屏幕后会重新出现「上露黑边 / 下看不到底」
    setFollowBounds(this, 0, 0, WORLD_W, WORLD_H);
    snapFollowCamera(this, this.player.x, this.player.y);
    this.joystick?.relayout();
  };
  private cursors!: Phaser.Types.Input.Keyboard.CursorKeys;
  private wasd!: Record<string, Phaser.Input.Keyboard.Key>;

  // ===== 状态 =====
  private stats!: PlayerStats;
  private takenUpgrades: Record<string, number> = {};
  private level = 1;
  private xp = 0;
  /** 升到下一级所需经验（前 10 级查表，之后走原复利曲线，见 PlayerGrowth.xpNeededAtLevel） */
  private xpToNext = xpNeededAtLevel(1);
  private elapsed = 0;          // 存活秒数
  private kills = 0;
  private gemsCollected = 0;
  private spawnTimer = 0;
  private bossTimer = 0;
  private bossSpawned = false;
  private currentBoss: Enemy | null = null;
  /** 暂停 / HUD / ESC 遮罩（见 systems/PauseController.ts）；字段经 getter 转发，外部读法不变 */
  private pauseCtl!: PauseController;
  private get paused(): boolean { return this.pauseCtl.paused; }
  private set paused(v: boolean) { this.pauseCtl.paused = v; }

  /** 纯表现层：粒子池 / 飘字池 / 弧光 / 震屏（见 systems/FxSystem.ts） */
  private fx!: FxSystem;
  /** 死亡处理 / 掉落 / 击杀计数（见 systems/DeathRewardSystem.ts） */
  private deathReward!: DeathRewardSystem;
  /** 升级三选一展示 / 选择结算（见 systems/LevelUpSystem.ts） */
  private levelUp!: LevelUpSystem;
  /** 坊市开店 / 生成 / 箭头 / 购买（见 systems/ShopSystem.ts） */
  private shopSystem!: ShopSystem;
  /** 战斗目标查询（见 systems/CombatResolver.ts） */
  private combat!: CombatResolver;
  /** 引雷印（见 systems/ThunderMarkSystem.ts） */
  private thunder!: ThunderMarkSystem;
  /** 法术 / 法宝效果落地（见 systems/SpellEffectSystem.ts） */
  private spellEffects!: SpellEffectSystem;

  /** 玩家本体 debuff 附着特效（中毒雾 / 眩晕星环 / 减速霜环 等） */
  private debuffAura!: DebuffAura;

  /**
   * 粒子发射器（绑定到共享粒子池）。
   * 供 SpellFx 等外部模块使用，避免它们各自新建 GameObject / 补间。
   */
  private emitParticle = (
    x: number, y: number, vx: number, vy: number,
    color: number, life?: number, scale?: number, grow?: boolean, alphaMul?: number,
  ): void => {
    this.emitHitParticle(x, y, vx, vy, color, life, scale, grow, alphaMul);
  };
  /** 上一次播放升级表现的时间（毫秒），用于连升节流 */
  private lastLevelUpFxAt = -1e9;
  /** 上一次已应用的法宝生命上限加成（差值法记账，避免重复叠加） */
  private lastTreasureMaxHpBonus = 0;
  /** HUD 推送节流计时 */
  private uiEmitTimer = 0;
  /** 上一次推送的离散状态指纹 */
  private lastUiDiscreteKey = '';
  /** 先天灵宝目标缓冲（每帧复用，避免分配） */
  private spiritTargetBuf: SpiritTarget[] = [];
  /** 火焰漩涡目标缓冲（每帧复用，避免分配） */
  private vortexTargetBuf: any[] = [];
  /** 投射物缓冲（每帧复用，供多处碰撞检测共享） */
  private projBuf: (Projectile | SpellProjectile)[] = [];
  private gameOver = false;

  // ===== 天劫系统 =====
  /** 天劫倒计时（秒），到 0 触发神使降临 */
  private tribulationTimer = 60;
  /** 天劫间隔（秒） - 根据当前轮次进度变化 */
  private tribulationInterval = 60;

  /** 根据已击败神使数计算下次天劫倒计时
   * 0个→60秒(金), 1个→50秒(木), 2个→40秒(水), 3个→30秒(火), 4个→20秒(土), 5个→10秒(神之手)
   */
  private getTribulationInterval(): number {
    const kills = this.envoyRoundKills;
    if (kills >= 5) return 10;  // 神之手
    return 60 - kills * 10;  // 60,50,40,30,20
  }
  /** 天劫次数（递增难度） */
  private tribulationCount = 0;
  /** 当前神使 */
  private currentEnvoy: Envoy | null = null;
  /** 天劫进行中（屏幕封锁） */
  private tribulationActive = false;
  /** 屏幕封锁边界视觉 */
  private tribulationWalls: Phaser.GameObjects.Graphics[] = [];
  /** 弟子生成计时 */
  private discipleTimer = 8;
  /** 商店生成计时 */
  private shopTimer = SHOP_SPAWN_INTERVAL;
  /** 蓝色坊市生成计时（每 3 分钟一次，不受普通坊市消费惩罚影响） */
  private blueShopTimer = BLUE_SHOP_SPAWN_INTERVAL;
  /**
   * 蓝坊「现世」提示的两行文字。
   * 提示层级（ANNOUNCE=150）高于坊市面板（OVERLAY=100），玩家若在它淡出前就进店，
   * 两行字会直接压在面板标题上 —— 打开面板时主动收掉。
   */
  private blueShopAnnounce: Phaser.GameObjects.Text[] = [];
  /**
   * 坊市刷新间隔的累计惩罚（秒）。
   * 每在普通坊市消费一次（买卡或刷新）+SHOP_BUY_INTERVAL_PENALTY，
   * 上限 SHOP_SPAWN_INTERVAL_MAX - SHOP_SPAWN_INTERVAL。
   * 效果：逛得越凶，下一座坊市来得越晚。
   */
  private shopIntervalBonus = 0;
  /**
   * 坊市货币（灵钱）。每局重置，获取节奏与击杀一致（每击杀 +1）。
   * 与 this.kills 分开存放 —— 击杀数只用于统计与结算展示，不再参与任何消费。
   */
  private coin = 0;
  /**
   * 商店当前购买/刷新所需灵钱。
   * 初始为 SHOP_COST_INIT，每次购买后乘以 SHOP_COST_GROWTH，上限 SHOP_COST_MAX。
   */
  private shopCost = SHOP_COST_INIT;
  /** 商店提示冷却（防止频繁提示） */
  private shopTipCooldown = 0;
  /** 特殊坊市离开冷却 */
  private specialShopCooldown = 0;
  /** 弟子击杀计数（每10个刷新老祖） */
  private discipleKills = 0;
  /** 当前天劫轮次的神使顺序（金木水火土） */
  private envoyQueue: Element[] = [];
  /** 当前轮次已击败的神使数 */
  private envoyRoundKills = 0;
  /** 法宝稀有特效计时器 */
  private treasureSpecialTimers: Record<string, number> = {};
  /** 法宝自动合成检查计时器 */
  private synthesisTimer = 3;
  /** 击杀回复的飘字合并：待显示的回复量 / 上次飘字时间 */
  /** 回复飘字的合并缓冲（击杀回复 + 吸血共用，0.4 秒一个窗口） */
  private healFloatPending = 0;
  private healFloatAt = 0;
  /** 先天灵宝实体列表 */
  private spiritTreasureEntities: SpiritTreasureEntity[] = [];
  /** 神之手操纵神使的线 */
  private puppetLines: Phaser.GameObjects.Graphics | null = null;
  /** 末法魔化是否开启（第一个神之手被击杀后开启） */
  public magicDesolation = false;
  /** 神之手击杀计数 */
  private godHandKills = 0;
  /** 最终阶段状态 */
  private finalPhase: 'none' | 'finalBattle' | 'victory' = 'none';
  /** 死战 BUFF：最终战累计秒数与已叠层数（每 5 秒 +0.1 伤害） */
  private deathStrifeTime = 0;
  private deathStrifeStacks = 0;

  // ===== 升级 UI =====
  private upgradeOverlay?: Phaser.GameObjects.Container;
  private pendingLevelUps = 0;
  /** 外门弟子击杀数（只用来计算内门执事的刷新进度，与老祖计数分开） */
  private outerDiscipleKills = 0;

  // ===== 暂停 =====
  private get pauseOverlay(): Phaser.GameObjects.Container | undefined { return this.pauseCtl.pauseOverlay; }
  private set pauseOverlay(v: Phaser.GameObjects.Container | undefined) { this.pauseCtl.pauseOverlay = v; }
  /** HUD（UIScene）是否可见；与输入开关联动，见 setHudVisible */
  private get hudVisible(): boolean { return this.pauseCtl.hudVisible; }
  private set hudVisible(v: boolean) { this.pauseCtl.hudVisible = v; }

  constructor() {
    super('Game');
  }

  create(): void {
    this.pauseCtl = new PauseController({
      scene: this.scene, add: this.add, physics: this.physics,
      getCameraCenter: () => this.getCameraCenter(),
      canTogglePause: () => !this.gameOver && !this.upgradeOverlay,
    });
    // 实体组在 create() 后段才创建，host 用 getter 现取，避免捕获到 undefined
    const scene = this;
    this.combat = new CombatResolver({
      get enemies() { return scene.enemies; },
      get disciples() { return scene.disciples; },
      get ancestors() { return scene.ancestors; },
      get envoys() { return scene.envoys; },
      getGodHand: () => this.godHand,
    });
    this.thunder = new ThunderMarkSystem({
      add: this.add, tweens: this.tweens,
      get fx() { return scene.fx; },
      combat: this.combat,
      getPlayer: () => this.player,
      getGodHand: () => this.godHand,
      getWoodDragons: () => this.woodDragons,
      onEnemyDeath: (e) => this.onEnemyDeath(e),
      damageInRadius: (x, y, r, d, el) => this.damageInRadius(x, y, r, d, el),
      damageGodHandIfInRange: (x, y, r, d, el) => this.damageGodHandIfInRange(x, y, r, d, el),
      damageWoodDragons: (x, y, r, d, el) => this.damageWoodDragons(x, y, r, d, el),
    });
    this.spellEffects = new SpellEffectSystem({
      scene: this, add: this.add, tweens: this.tweens, time: this.time, cameras: this.cameras,
      combat: this.combat,
      emitParticle: this.emitParticle,
      getPlayer: () => this.player,
      getStats: () => this.stats,
      getGodHand: () => this.godHand,
      getWoodDragons: () => this.woodDragons,
      getElapsed: () => this.elapsed,
      get enemies() { return scene.enemies; },
      get disciples() { return scene.disciples; },
      get ancestors() { return scene.ancestors; },
      get envoys() { return scene.envoys; },
      get spells() { return scene.spellProjectiles; },
      get earthWalls() { return scene.earthWalls; },
      get fireVortices() { return scene.fireVortices; },
      get swordSpirits() { return scene.swordSpirits; },
      getFrostPatches: () => this.frostPatches,
      getCounterMarks: () => this.counterMarks,
      getPullFields: () => this.pullFields,
      getPullDispelAcc: () => this.pullDispelAcc,
      setPullDispelAcc: (v) => { this.pullDispelAcc = v; },
      getEvolvedDrainZones: () => this.evolvedDrainZones,
      onEnemyHit: (e, color, mul, element) => this.onEnemyHit(e as never, color, mul, element),
      dispatchDeath: (e) => this.dispatchDeath(e),
      applyThunderMark: (target, element) => this.applyThunderMark(target as never, element),
      emitFloatText: (x, y, content, color, opts) => this.emitFloatText(x, y, content, color, opts),
      showHealFloat: (x, y, amount, big) => this.showHealFloat(x, y, amount, big),
      shakeSpell: (d, i) => this.shakeSpell(d, i),
      drawLightningArc: (x1, y1, x2, y2, color, alpha, duration) => this.drawLightningArc(x1, y1, x2, y2, color, alpha, duration),
    });
    this.deathReward = new DeathRewardSystem({
      scene: this, add: this.add, tweens: this.tweens, cameras: this.cameras, time: this.time, events: this.events,
      get fx() { return scene.fx; },
      get thunder() { return scene.thunder; },
      get enemies() { return scene.enemies; },
      get disciples() { return scene.disciples; },
      get ancestors() { return scene.ancestors; },
      get gems() { return scene.gems; },
      getPlayer: () => this.player,
      getStats: () => this.stats,
      getCameraCenter: () => this.getCameraCenter(),
      dropTreasure: (x, y, grade, element) => this.dropTreasure(x, y, grade, element as never),
      spawnAncestor: () => this.spawnAncestor(),
      spawnInnerDisciple: () => this.spawnInnerDisciple(),
      endTribulation: () => this.endTribulation(),
      getTribulationInterval: () => this.getTribulationInterval(),
      get kills() { return scene.kills; }, set kills(v) { scene.kills = v; },
      get coin() { return scene.coin; }, set coin(v) { scene.coin = v; },
      get discipleKills() { return scene.discipleKills; }, set discipleKills(v) { scene.discipleKills = v; },
      get outerDiscipleKills() { return scene.outerDiscipleKills; }, set outerDiscipleKills(v) { scene.outerDiscipleKills = v; },
      get elapsed() { return scene.elapsed; },
      get envoyRoundKills() { return scene.envoyRoundKills; }, set envoyRoundKills(v) { scene.envoyRoundKills = v; },
      get currentBoss() { return scene.currentBoss; }, set currentBoss(v) { scene.currentBoss = v; },
      get bossSpawned() { return scene.bossSpawned; }, set bossSpawned(v) { scene.bossSpawned = v; },
      get currentEnvoy() { return scene.currentEnvoy; }, set currentEnvoy(v) { scene.currentEnvoy = v as never; },
      get tribulationTimer() { return scene.tribulationTimer; }, set tribulationTimer(v) { scene.tribulationTimer = v; },
      get takenUpgrades() { return scene.takenUpgrades; }, set takenUpgrades(v) { scene.takenUpgrades = v; },
      get healFloatPending() { return scene.healFloatPending; }, set healFloatPending(v) { scene.healFloatPending = v; },
      get healFloatAt() { return scene.healFloatAt; }, set healFloatAt(v) { scene.healFloatAt = v; },
    });
    this.levelUp = new LevelUpSystem({
      scene: this, add: this.add, tweens: this.tweens,
      getCameraCenter: () => this.getCameraCenter(),
      pauseForOverlay: () => this.pauseForOverlay(),
      resumeGame: () => this.resumeGame(),
      setHudVisible: (v) => this.setHudVisible(v),
      getStats: () => this.stats,
      getPlayer: () => this.player,
      get level() { return scene.level; },
      get upgradeOverlay() { return scene.upgradeOverlay; }, set upgradeOverlay(v) { scene.upgradeOverlay = v; },
      get takenUpgrades() { return scene.takenUpgrades; }, set takenUpgrades(v) { scene.takenUpgrades = v; },
      get pendingLevelUps() { return scene.pendingLevelUps; }, set pendingLevelUps(v) { scene.pendingLevelUps = v; },
    });
    this.shopSystem = new ShopSystem({
      scene: this, add: this.add, tweens: this.tweens, input: this.input,
      get gameOver() { return scene.gameOver; },
      get paused() { return scene.paused; },
      getPlayer: () => this.player,
      getStats: () => this.stats,
      getCameraCenter: () => this.getCameraCenter(),
      pauseForOverlay: () => this.pauseForOverlay(),
      resumeGame: () => this.resumeGame(),
      setHudVisible: (v) => this.setHudVisible(v),
      get levelUp() { return scene.levelUp; },
      get shops() { return scene.shops; }, set shops(v) { scene.shops = v; },
      get shopArrows() { return scene.shopArrows; }, set shopArrows(v) { scene.shopArrows = v; },
      get blueShopAnnounce() { return scene.blueShopAnnounce; }, set blueShopAnnounce(v) { scene.blueShopAnnounce = v; },
      get shopCost() { return scene.shopCost; }, set shopCost(v) { scene.shopCost = v; },
      get shopTipCooldown() { return scene.shopTipCooldown; }, set shopTipCooldown(v) { scene.shopTipCooldown = v; },
      get specialShopCooldown() { return scene.specialShopCooldown; }, set specialShopCooldown(v) { scene.specialShopCooldown = v; },
      get shopTimer() { return scene.shopTimer; }, set shopTimer(v) { scene.shopTimer = v; },
      get shopIntervalBonus() { return scene.shopIntervalBonus; }, set shopIntervalBonus(v) { scene.shopIntervalBonus = v; },
      get spiritTreasureEntities() { return scene.spiritTreasureEntities; }, set spiritTreasureEntities(v) { scene.spiritTreasureEntities = v; },
      get upgradeOverlay() { return scene.upgradeOverlay; }, set upgradeOverlay(v) { scene.upgradeOverlay = v; },
      get takenUpgrades() { return scene.takenUpgrades; }, set takenUpgrades(v) { scene.takenUpgrades = v; },
      get coin() { return scene.coin; }, set coin(v) { scene.coin = v; },
    });
    const W = WORLD_W;
    const H = WORLD_H;

    // 重置状态
    // 伤害统计：每局独立。必须先清零再启用 —— 上一局结算快照已随 scene.start 传走，
    // 这里清的是模块级单例；竞技场不会走到 create，enabled 保持关闭。
    damageStats.reset();
    damageStats.setEnabled(true);
    // 吸血（吞食天地）：挂到伤害统计的统一埋点上。
    // 只对「玩家造成的伤害」触发 —— `recordRaw` 已把敌方误伤 / 玩家自己挨打
    // 标成 `'none'` 并提前返回，所以这里不必再判来源，也不会出现"被打也回血"。
    damageStats.onLifesteal = (heal) => {
      if (!this.player?.active || this.gameOver) return;
      const before = this.player.hp;
      this.player.heal(heal);   // 内部处理禁疗与上限夹取
      this.queueHealFloat(this.player.hp - before);
    };
    this.stats = createInitialStats();
    this.takenUpgrades = {};
    this.level = 1;
    this.xp = 0;
    this.xpToNext = xpNeededAtLevel(1);
    this.elapsed = 0;
    this.kills = 0;
    this.coin = 0;
    this.gemsCollected = 0;
    this.spawnTimer = 0;
    this.bossTimer = 0;
    this.bossSpawned = false;
    this.currentBoss = null;
    this.paused = false;
    // 上一局的暂停遮罩随场景销毁，这里只清引用，避免 resumeGame 操作已销毁对象
    this.pauseOverlay = undefined;
    this.hudVisible = true;
    this.gameOver = false;
    this.pendingLevelUps = 0;
    this.outerDiscipleKills = 0;
    // 上一局残留的符箓随场景一起销毁了，这里只清引用
    this.fireTalismans.length = 0;
    // 指引箭头同理（Graphics 已随场景销毁，但数组留着会指向死对象）
    this.shopArrows.length = 0;
    // 粒子池 / 飘字池的死引用清理见 FxSystem.reset
    this.fx = new FxSystem(this);
    this.fx.reset();
    // 天劫重置
    this.tribulationTimer = this.getTribulationInterval();
    this.tribulationCount = 0;
    this.currentEnvoy = null;
    this.tribulationActive = false;
    this.tribulationWalls = [];
    this.discipleTimer = 8;
    this.shopTimer = SHOP_SPAWN_INTERVAL;
    this.blueShopTimer = BLUE_SHOP_SPAWN_INTERVAL;
    // 文字对象随场景销毁，这里只清引用
    this.blueShopAnnounce = [];
    this.shopIntervalBonus = 0;
    this.shopCost = SHOP_COST_INIT;
    // 殉爆闸门随 ThunderMarkSystem 每局重建自动复位
    this.discipleKills = 0;
    this.envoyQueue = [];
    this.envoyRoundKills = 0;
    this.treasureSpecialTimers = {};
    this.godHand = null;
    this.magicDesolation = false;
    this.godHandKills = 0;
    this.finalPhase = 'none';
    this.deathStrifeTime = 0;
    this.deathStrifeStacks = 0;
    this.synthesisTimer = 3;
    this.healFloatPending = 0;
    this.healFloatAt = 0;
    this.shopTipCooldown = 0;
    // 清理残留游龙（含上一局水行神使召唤的蛟龙）
    for (const d of this.woodDragons) d.destroy();
    this.woodDragons.length = 0;
    // 清理灵宝实体
    for (const e of this.spiritTreasureEntities) e.destroy();
    this.spiritTreasureEntities = [];

    // 世界边界（大地图）
    this.physics.world.setBounds(0, 0, W, H);

    // 相机跟随玩家，范围限制在世界内。
    // 必须用 setFollowBounds 而不是 setBounds：Phaser 的 clampX/clampY 是按
    // 「scroll 是画面中心」推导的，而超采样下相机原点已挪到左上角，
    // 直接 setBounds 会让可滚范围整体偏移 (height - height/S)/2：
    // 竖屏 420×820 上是 410px —— 上方能滚出世界（露出黑边）、下方 410px 永远看不到。
    setFollowBounds(this, 0, 0, W, H);
    this.cameras.main.setRoundPixels(true);

    // 背景（大地图）
    this.drawArena(W, H);

    // 末法魔化变暗遮罩层
    // 用固定在屏幕的深色矩形，depth设为0.1确保在背景graphics之上
    const vpW = viewW(this);
    const vpH = viewH(this);
    this.desolationOverlay = this.add.rectangle(vpW / 2, vpH / 2, vpW * 3, vpH * 3, COLORS.BLACK, 1);
    this.desolationOverlay.setAlpha(0);  // 初始透明
    this.desolationOverlay.setDepth(WORLD_DEPTH.DESOLATION);
    this.desolationOverlay.setScrollFactor(0);

    // 特效层
    this.fxGfx = this.add.graphics();
    this.fxGfx.setDepth(WORLD_DEPTH.FX_OVERLAY);

    // 玩家（生成在地图中心）
    this.player = new Player(this, W / 2, H / 2, this.stats);
    // 放电伤害按境界等级成长（见 systems/PlayerGrowth.ts）；升级时在 gainXP 里同步
    this.player.level = this.level;
    this.cameras.main.startFollow(this.player, true, 0.1, 0.1);
    // 超采样：相机 zoom = RENDER_SCALE，跟随偏移把目标推回屏幕中心
    applyRenderScale(this, 'follow');
    snapFollowCamera(this, this.player.x, this.player.y);

    // debuff 附着特效（依赖 player 存在，且使用共享粒子池，故在其后创建）
    this.debuffAura = new DebuffAura(this, this.emitParticle);

    // 实体组
    this.enemies = this.add.group();
    this.disciples = this.add.group();
    this.envoys = this.add.group();
    this.ancestors = this.add.group();
    this.projectiles = this.add.group();
    this.spellProjectiles = this.add.group();
    this.earthWalls = this.add.group();
    this.gems = this.add.group();
    this.shops = this.add.group();
    this.fireVortices = this.add.group();
    // 持续对象：数组随场景重建，必须在这里清空
    this.frostPatches.length = 0;
    this.pullFields.length = 0;
    this.pullDispelAcc = 0;
    this.evolvedDrainZones.length = 0;
    this.counterMarks.clear();
    this.swordSpirits = new SwordSpiritGroup(this);

    // 输入
    this.joystick = new VirtualJoystick(this);
    // 视口变化（横竖屏切换、窗口缩放）时重排摇杆尺寸与位置
    // 监听器挂在全局 ScaleManager 上，场景关闭不会自动清理。若不卸载，
    // 离开本场景后每次窗口尺寸变化都会去操作已销毁的摇杆图形而抛错，
    // 且该异常会中断同一 resize 事件里其它监听器（例如菜单的重排）。
    this.scale.on('resize', this.onViewportResize);
    this.events.once('shutdown', () => {
      // 统计只属于当前主线局：场景关闭后立即停写，避免结算页 / 菜单期间
      // 仍有残留回调或其它场景误写到这份单例。数值本身保留到下一局 create 再清零。
      damageStats.setEnabled(false);
      this.scale.off('resize', this.onViewportResize);
      // 卸载本场景注册的自定义事件，避免场景已关闭仍被外部 emit 唤起
      for (const evt of CUSTOM_SCENE_EVENTS) {
        this.events.removeAllListeners(evt);
      }
      // 在飞的符箓：图形随场景销毁，这里只清引用，避免下一局拿着死对象
      for (const t of this.fireTalismans) t.gfx?.destroy();
      this.fireTalismans.length = 0;
      // 指引箭头是 Graphics，主动销毁一次更保险（场景销毁顺序不一定覆盖）
      for (const a of this.shopArrows) a.handle.destroy();
      this.shopArrows.length = 0;
      // 地面场域与召唤物：主动销毁，避免重开一局后拿着已销毁的显示对象
      for (const p of this.frostPatches) p.destroy();
      this.frostPatches.length = 0;
      for (const f of this.pullFields) f.destroy();
      this.pullFields.length = 0;
      this.counterMarks.clear();
      this.swordSpirits.clear();
      // 龙形召唤物（木行游龙 / 水行蛟龙）：与其它持续对象一致，主动销毁并清引用
      for (const d of this.woodDragons) d.destroy();
      this.woodDragons.length = 0;
      this.setHudVisible(true);
      // UIScene 由本场景 launch 启动，必须随之停止。否则它会成为孤儿场景：
      // 仍在响应点击、并向已关闭的 GameScene 发事件，导致运行时报错。
      this.scene.stop('UI');
    });
    if (this.input.keyboard) {
      this.cursors = this.input.keyboard.createCursorKeys();
      this.wasd = this.input.keyboard.addKeys('W,A,S,D') as any;
      // ESC 暂停
      this.input.keyboard.on('keydown-ESC', () => {
        // 有升级/商店/天劫奖励overlay时不响应ESC暂停
        if (this.upgradeOverlay) return;
        // UIScene 的法宝面板打开时不响应
        const ui = this.scene.get('UI') as any;
        if (ui.treasurePanelState) return;
        this.togglePause();
      });
    }

    // 碰撞
    this.setupCollisions();

    // 事件回调
    this.setupEvents();

    // 启动 UI 场景（HUD 覆盖层）
    this.scene.launch('UI');

    // 入场提示
    this.showIntro();
  }

  /** 绘制战场背景：水墨群山风格 */
  /**
   * 背景（大地图）。
   *
   * 原先直接 add.graphics() 绘制：整幅水墨山景约 1900 条绘制指令，
   * Phaser 每帧都要重新三角化一遍（实测占剩余绘制指令的 64%）。
   * 背景是纯静态的，烘焙成一张纹理后每帧只剩一个四边形。
   *
   * 代价：2880×1620 RGBA 纹理约 18MB 显存。
   */
  private drawArena(W: number, H: number): void {
    // 走 Canvas2D（bakeCanvasTexture）而不是 Graphics.generateTexture：
    // 底色是一次线性渐变，而 generateTexture 用的是 Canvas 渲染器，
    // 渐变是 WebGL-only 指令 → 那一笔会静默丢失，整幅纸面变全透明（v0.5 黑底事故）。
    const key = bakeCanvasTexture(this, 'bg/world', W, H, (ctx) => this.paintArena(ctx, W, H));
    this.add.image(0, 0, key).setOrigin(0, 0).setDepth(WORLD_DEPTH.BASE);
  }

  /**
   * 绘制战场背景（只执行一次，烘焙成整幅纹理）。
   *
   * 自下而上分 9 层：纸底 → 纸帘纹 → 低频墨晕 → 三重远山（含湿边）→ 溪流
   * → 地面笔触（碎石 / 草丛 / 枯枝 / 树影）→ 地图边缘压暗 → 世界边界墨线。
   *
   * 全部叠加层 alpha ≤ 0.34：背景只提供**材质与景深**，不参与信息传达，
   * 任何一处细节都不该比场上的妖兽更抢眼。
   */
  private paintArena(ctx: CanvasRenderingContext2D, W: number, H: number): void {
    // 确定性随机：同一版本每次烘焙出同一张图（方便截图比对，也避免"重开一次地面全变"）
    let s = 0x9e3779b9;
    const rnd = (): number => {
      s = (s + 0x6d2b79f5) | 0;
      let t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const pick = (a: number, b: number): number => a + rnd() * (b - a);
    const TAU = Math.PI * 2;

    // ===== 1. 纸底：上浅下深 =====
    const base = ctx.createLinearGradient(0, 0, 0, H);
    base.addColorStop(0, '#efe8d8');
    base.addColorStop(0.42, '#ded5c2');
    base.addColorStop(1, '#a8a090');
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, W, H);

    // ===== 2. 纸纹 =====
    // 只用极淡的横向纤维（不定长线段），不做等距横线：
    // 3px/8px 两种周期叠在一起会拍出 24px 的摩尔纹带，远看像"横格纸"。
    ctx.save();
    ctx.lineWidth = 1;
    ctx.lineCap = 'round';
    for (let i = 0; i < 2600; i++) {
      const y = rnd() * H;
      const x = rnd() * W;
      const len = pick(40, 300);
      ctx.strokeStyle = rnd() > 0.42
        ? `rgba(255,255,255,${pick(0.02, 0.05)})`
        : `rgba(120,102,78,${pick(0.012, 0.03)})`;
      ctx.beginPath();
      ctx.moveTo(x, y + 0.5);
      ctx.lineTo(x + len, y + 0.5);
      ctx.stroke();
    }
    ctx.restore();

    // ===== 3. 低频墨晕：宣纸吸墨后的深浅不匀 =====
    for (let i = 0; i < 16; i++) {
      const bx = rnd() * W;
      const by = rnd() * H;
      const r = pick(280, 620);
      const a = pick(0.014, 0.032);
      const gr = ctx.createRadialGradient(bx, by, 0, bx, by, r);
      gr.addColorStop(0, `rgba(124,104,78,${a})`);
      gr.addColorStop(0.62, `rgba(124,104,78,${a * 0.42})`);
      gr.addColorStop(1, 'rgba(124,104,78,0)');
      ctx.fillStyle = gr;
      ctx.fillRect(bx - r, by - r, r * 2, r * 2);
    }

    // ===== 4. 三重远山 =====
    // 山体自山脊向上渐隐（越往上越淡 = 越远越入雾），山脊再补一道湿边。
    // 湿边是「山」与「雾」的分界：没有它，三层山只会糊成一片灰。
    // 每层三个谐波（低频定走势 + 中频定山头 + 高频定碎石边），只有一个谐波时
    // 波长 2000px 以上，一屏内看到的就是"一个沙丘"。
    const layers = [
      { y: 0.22, a1: 78, f1: 0.0029, a2: 30, f2: 0.0101, a3: 9, f3: 0.027, ph: 0.0, rgb: '150,148,132', body: 0.22, wet: 1.8, trees: 0 },
      { y: 0.32, a1: 60, f1: 0.0046, a2: 26, f2: 0.0126, a3: 8, f3: 0.023, ph: 1.2, rgb: '106,104,86', body: 0.24, wet: 2.2, trees: 46 },
      { y: 0.42, a1: 44, f1: 0.0068, a2: 19, f2: 0.0171, a3: 6, f3: 0.031, ph: 2.6, rgb: '58,54,38', body: 0.24, wet: 2.6, trees: 60 },
    ];
    for (const L of layers) {
      const baseY = H * L.y;
      const bottom = baseY + L.a1 + L.a2 + L.a3;
      const ys: number[] = [];
      for (let x = 0; x <= W; x += 6) {
        ys.push(
          baseY
          + Math.sin(x * L.f1 + L.ph) * L.a1
          + Math.sin(x * L.f2 + L.ph * 1.7) * L.a2
          + Math.sin(x * L.f3 + L.ph * 2.9) * L.a3,
        );
      }

      const grad = ctx.createLinearGradient(0, 0, 0, bottom);
      grad.addColorStop(0, `rgba(${L.rgb},${L.body * 0.10})`);
      grad.addColorStop(0.58, `rgba(${L.rgb},${L.body * 0.44})`);
      grad.addColorStop(1, `rgba(${L.rgb},${L.body})`);

      ctx.beginPath();
      ctx.moveTo(0, ys[0]);
      for (let i = 1; i < ys.length; i++) ctx.lineTo(i * 6, ys[i]);
      ctx.lineTo(W, 0);
      ctx.lineTo(0, 0);
      ctx.closePath();
      ctx.fillStyle = grad;
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(0, ys[0]);
      for (let i = 1; i < ys.length; i++) ctx.lineTo(i * 6, ys[i]);
      ctx.strokeStyle = `rgba(${L.rgb},${L.body * 0.6})`;
      ctx.lineWidth = L.wet;
      ctx.stroke();

      // 山脊上的远树：几笔向上的小竖线，把"平滑色带"读成"山"
      for (let i = 0; i < L.trees; i++) {
        const idx = Math.floor(rnd() * ys.length);
        const x = idx * 6 + pick(-2, 2);
        const y = ys[idx] - 1;
        const th = pick(3, 8);
        ctx.fillStyle = `rgba(${L.rgb},${pick(0.1, 0.22)})`;
        if (rnd() > 0.45) {
          // 针叶：一个细三角
          ctx.beginPath();
          ctx.moveTo(x - 1.6, y);
          ctx.lineTo(x, y - th);
          ctx.lineTo(x + 1.6, y);
          ctx.closePath();
          ctx.fill();
        } else {
          // 圆冠：一小团
          ctx.beginPath();
          ctx.arc(x, y - th * 0.5, th * 0.35, 0, TAU);
          ctx.fill();
        }
      }

      // 山体皴纹：山脊下方一片短横笔（披麻皴的极简化）。
      // 纯渐变的山体远看就是一块色板，加几十笔短线才有"岩面"的质感。
      for (let i = 0; i < Math.round(W / 26); i++) {
        const idx = Math.floor(rnd() * ys.length);
        const x = idx * 6;
        const y = ys[idx] - pick(6, 110);
        const len = pick(5, 20);
        ctx.strokeStyle = `rgba(${L.rgb},${pick(0.05, 0.13)})`;
        ctx.lineWidth = pick(0.8, 1.8);
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.quadraticCurveTo(x + len * 0.5, y - pick(0, 2.5), x + len, y + pick(-1.5, 1.5));
        ctx.stroke();
      }
    }

    // ===== 5. 中景墨点：压扁的径向渐变，像宣纸上落下的墨团 =====
    for (let i = 0; i < 18; i++) {
      const cx = rnd() * W;
      const cy = H * 0.4 + rnd() * H * 0.56;
      const r = pick(30, 96);
      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(1, 0.55);
      const gr = ctx.createRadialGradient(0, 0, r * 0.12, 0, 0, r);
      gr.addColorStop(0, `rgba(74,64,46,${pick(0.045, 0.095)})`);
      gr.addColorStop(1, 'rgba(74,64,46,0)');
      ctx.fillStyle = gr;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, TAU);
      ctx.fill();
      ctx.restore();
    }

    // ===== 6. 溪流：虚线化的淡青带，只在附近可见 =====
    const streamY = (x: number): number =>
      H * 0.72 + Math.sin(x * 0.008) * 26 + Math.sin(x * 0.0031 + 1.4) * 38;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.setLineDash([420, 130]);
    for (const pass of [{ w: 22, a: 0.12, off: 0 }, { w: 7, a: 0.1, off: 40 }]) {
      ctx.strokeStyle = `rgba(108,138,158,${pass.a})`;
      ctx.lineWidth = pass.w;
      ctx.lineDashOffset = pass.off;
      ctx.beginPath();
      for (let x = 0; x <= W; x += 10) {
        if (x === 0) ctx.moveTo(x, streamY(x));
        else ctx.lineTo(x, streamY(x));
      }
      ctx.stroke();
    }
    ctx.restore();

    // ===== 7. 地面笔触 =====
    // 目标不是"画满"，而是让任意一屏（1280×720）里都能数到 50+ 处笔触，
    // 从而读成"有材质的地面"而不是"一块色板"。全部 alpha ≤ 0.16。
    const groundTop = H * 0.38;

    // 碎石：2~4 颗一组，挤压的椭圆
    for (let i = 0; i < 430; i++) {
      const x = rnd() * W;
      const y = groundTop + rnd() * (H - groundTop);
      const n = 1 + Math.floor(rnd() * 3);
      ctx.fillStyle = `rgba(88,76,58,${pick(0.08, 0.19)})`;
      for (let k = 0; k < n; k++) {
        const rx = pick(2, 6);
        ctx.beginPath();
        ctx.ellipse(
          x + (rnd() - 0.5) * 14, y + (rnd() - 0.5) * 8,
          rx, rx * pick(0.45, 0.8), rnd() * Math.PI, 0, TAU,
        );
        ctx.fill();
      }
    }

    // 草丛：3~5 根弧形叶片，从同一点散开
    ctx.save();
    ctx.lineCap = 'round';
    for (let i = 0; i < 540; i++) {
      const x = rnd() * W;
      const y = H * 0.34 + rnd() * (H - H * 0.34);
      const h = pick(7, 18);
      const blades = 3 + Math.floor(rnd() * 3);
      ctx.strokeStyle = `rgba(66,80,48,${pick(0.1, 0.22)})`;
      ctx.lineWidth = pick(1, 1.6);
      ctx.beginPath();
      for (let b = 0; b < blades; b++) {
        const lean = (b - (blades - 1) / 2) * pick(2.0, 3.2);
        ctx.moveTo(x + lean * 0.35, y);
        ctx.quadraticCurveTo(x + lean * 0.8, y - h * 0.62, x + lean * 1.5, y - h);
      }
      ctx.stroke();
    }
    ctx.restore();

    // 枯枝：一段主干 + 一段分叉
    for (let i = 0; i < 90; i++) {
      const x = rnd() * W;
      const y = H * 0.4 + rnd() * (H - H * 0.4);
      const len = pick(16, 40);
      const a = rnd() * TAU;
      const dx = Math.cos(a) * len;
      const dy = Math.sin(a) * len * 0.45;
      ctx.strokeStyle = `rgba(92,72,46,${pick(0.12, 0.24)})`;
      ctx.lineWidth = pick(1.2, 2);
      ctx.beginPath();
      ctx.moveTo(x - dx * 0.5, y - dy * 0.5);
      ctx.lineTo(x + dx * 0.5, y + dy * 0.5);
      ctx.lineTo(x + dx * 0.9 + dy * 0.25, y + dy * 0.9 - dx * 0.12);
      ctx.stroke();
    }

    // 树影 / 灌木影：压扁的柔和暗团，给地面一点"遮挡关系"
    for (let i = 0; i < 16; i++) {
      const x = rnd() * W;
      const y = H * 0.52 + rnd() * H * 0.42;
      const r = pick(30, 54);
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(1.7, 0.6);
      const gr = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
      gr.addColorStop(0, 'rgba(46,56,40,0.20)');
      gr.addColorStop(1, 'rgba(46,56,40,0)');
      ctx.fillStyle = gr;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, TAU);
      ctx.fill();
      ctx.restore();
    }

    // ===== 8. 地图四边压暗 =====
    // 注意这是**地图边界**的暗角，不是相机暗角：相机在大地图里移动，
    // 屏幕级暗角会变成"一块跟着人走的脏斑"。
    const edge = 150;
    const strip = (
      g: CanvasGradient, x: number, y: number, w: number, h: number,
    ): void => { ctx.fillStyle = g; ctx.fillRect(x, y, w, h); };

    let eg = ctx.createLinearGradient(0, 0, 0, edge);
    eg.addColorStop(0, 'rgba(58,48,36,0.34)');
    eg.addColorStop(1, 'rgba(58,48,36,0)');
    strip(eg, 0, 0, W, edge);

    eg = ctx.createLinearGradient(0, H, 0, H - edge);
    eg.addColorStop(0, 'rgba(58,48,36,0.30)');
    eg.addColorStop(1, 'rgba(58,48,36,0)');
    strip(eg, 0, H - edge, W, edge);

    eg = ctx.createLinearGradient(0, 0, edge, 0);
    eg.addColorStop(0, 'rgba(58,48,36,0.30)');
    eg.addColorStop(1, 'rgba(58,48,36,0)');
    strip(eg, 0, 0, edge, H);

    eg = ctx.createLinearGradient(W, 0, W - edge, 0);
    eg.addColorStop(0, 'rgba(58,48,36,0.30)');
    eg.addColorStop(1, 'rgba(58,48,36,0)');
    strip(eg, W - edge, 0, edge, H);

    // ===== 9. 世界边界：一道墨线（原来是品红发光框，在纸面上像 UI 溢出） =====
    ctx.strokeStyle = 'rgba(38,30,20,0.40)';
    ctx.lineWidth = 6;
    ctx.strokeRect(3, 3, W - 6, H - 6);
    ctx.strokeStyle = 'rgba(232,224,208,0.16)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(9, 9, W - 18, H - 18);
  }

  /** 设置碰撞 */
  private setupCollisions(): void {
    // 投射物 vs 敌人（玩家普通雷电攻击，无五行属性）
    this.physics.add.overlap(this.projectiles, this.enemies, (proj, enemy) => {
      const p = proj as Projectile;
      const e = enemy as Enemy;
      const allEnemies = this.enemies.getChildren() as Enemy[];
      const consumed = p.onHit(e, allEnemies);
      if (consumed) return;  // 已命中过，不再造成伤害
      // 造成伤害（普通攻击无五行，倍率1.0）
      // 来源分类随弹体走；退出时恢复进入前的标签，避免污染紧随其后的 DoT / 光环结算。
      const prevTag = damageStats.setTag(p.sourceTag, p.sourceKey ?? undefined, p.sourceLabel ?? undefined);
      try {
        const dead = e.takeDamage(p.damage);
        this.onEnemyHit(e, COLORS.LIGHTNING);
        // 进化（引雷印）：普通攻击也叠一层引雷
        this.applyBasicAttackThunderMark(e);
        if (dead) {
          this.onEnemyDeath(e);
        } else {
          // 进化（火焰漩涡）：普攻命中漩涡内的敌人，追加一次火行伤害
          // （它内部会自行改回 `spell`，所以必须留在本段标签作用域内）
          this.applyVortexBasicBonus(e);
        }
      } finally {
        damageStats.restoreTag(prevTag);
      }
    });

    // 投射物 vs 弟子（精英怪）
    this.physics.add.overlap(this.projectiles, this.disciples, (proj, disc) => {
      const p = proj as Projectile;
      const d = disc as Disciple;
      const consumed = p.onHit(d as any, []);
      if (consumed) return;  // 已命中过，不再造成伤害
      const prevTag = damageStats.setTag(p.sourceTag, p.sourceKey ?? undefined, p.sourceLabel ?? undefined);
      try {
        const dead = d.takeDamage(p.damage);
        this.onEnemyHit(d as any, COLORS.LIGHTNING);
        this.applyBasicAttackThunderMark(d);
        if (dead) this.onDiscipleDeath(d);
        // 进化（火焰漩涡）：普攻命中漩涡内的敌人，追加一次火行伤害
        else this.applyVortexBasicBonus(d);
      } finally {
        damageStats.restoreTag(prevTag);
      }
    });

    // 投射物 vs 神使
    this.physics.add.overlap(this.projectiles, this.envoys, (proj, env) => {
      const p = proj as Projectile;
      const e = env as Envoy;
      const consumed = p.onHit(e as any, []);
      if (consumed) return;
      const prevTag = damageStats.setTag(p.sourceTag, p.sourceKey ?? undefined, p.sourceLabel ?? undefined);
      try {
        e.setAttackElement('none');
        const dead = e.takeDamage(p.damage);
        this.onEnemyHit(e as any, COLORS.LIGHTNING);
        this.applyBasicAttackThunderMark(e);
        if (dead) this.onEnvoyDeath();
        // 进化（火焰漩涡）：普攻命中漩涡内的敌人，追加一次火行伤害
        else this.applyVortexBasicBonus(e);
      } finally {
        damageStats.restoreTag(prevTag);
      }
    });

    // 五行法术投射物 vs 神使
    this.physics.add.overlap(this.spellProjectiles, this.envoys, (proj, env) => {
      const p = proj as SpellProjectile;
      if ((p as any).fromEnemy) return;
      const e = env as Envoy;
      // 追伤判定必须在 `onHit` 之前：onHit 会施加本发的定身。
      const wasRooted = p.freezeOnHit && p.bonusVsRooted && this.isRooted(e);
      const consumed = p.onHit(e as any);
      if (consumed) return;
      const mul = elementMultiplier(p.element, e.element);
      const finalDmg = p.damage * mul;
      const prevTag = damageStats.setTag(p.sourceTag, p.sourceKey ?? undefined, p.sourceLabel ?? undefined);
      try {
        e.setAttackElement(p.element);
        const dead = e.takeDamage(finalDmg, false, this.pierceOpts(p));
        if (p.poisonDps > 0) e.applyPoison(p.poisonDps, p.poisonDuration);
        this.onEnemyHit(e as any, ELEMENT_COLORS[p.element], mul, p.element);
        if (dead) {
          this.onEnvoyDeath();
        } else if (wasRooted && (e.lastHitDamage ?? 0) > 0) {
          // 追伤是第二次独立结算；主伤害被同属性吸收 / 同生共死转嫁时 lastHitDamage 为 0，
          // 不再追加，避免把"吸收回血"结算两次。
          e.setAttackElement(p.element);
          const extraDead = e.takeDamage(finalDmg, false, this.pierceOpts(p));
          this.onEnemyHit(e as any, ELEMENT_COLORS[p.element], mul, p.element);
          this.emitFloatText(e.x, e.y - 40, '寒针追伤', ELEMENT_COLORS[p.element], {
            size: 12, life: 0.6, vy: -42,
          });
          if (extraDead) this.onEnvoyDeath();
        }
        // 回旋炎波：每次撞击在撞击点炸一次土行余波（50% 本次撞击伤害）
        if (p.isBouncingSword) this.bounceEarthBurst(p, finalDmg);
      } finally {
        damageStats.restoreTag(prevTag);
      }
    });

    // 五行法术投射物 vs 敌人（跳过敌方投射物）
    this.physics.add.overlap(this.spellProjectiles, this.enemies, (proj, enemy) => {
      const p = proj as SpellProjectile;
      if ((p as any).fromEnemy) return;
      const e = enemy as Enemy;
      // 定身判定必须在 `onHit` **之前**：onHit 会施加本发的定身，
      // 之后再看就永远是「已定身」，进化追伤会变成每发必触发。
      const wasRooted = p.freezeOnHit && p.bonusVsRooted && this.isRooted(e);
      const consumed = p.onHit(e);
      if (consumed) return;
      const mul = elementMultiplier(p.element, e.element);
      const finalDmg = p.damage * mul;
      // 法术弹体默认 `spell`；万剑游匣的飞剑带着 `treasure` 生成，命中时照它自己的分类记。
      const prevTag = damageStats.setTag(p.sourceTag, p.sourceKey ?? undefined, p.sourceLabel ?? undefined);
      try {
        const dead = e.takeDamage(finalDmg, false, false, this.pierceOpts(p));
        if (p.poisonDps > 0) e.applyPoison(p.poisonDps, p.poisonDuration);
        this.onEnemyHit(e, ELEMENT_COLORS[p.element], mul, p.element);
        if (dead) {
          this.onEnemyDeath(e);
        } else if (wasRooted) {
          // 进化（定身寒针）：打已经定身的目标，追加一次同额寒针伤害
          const extraDead = e.takeDamage(finalDmg);
          this.onEnemyHit(e, ELEMENT_COLORS[p.element], mul, p.element);
          this.emitFloatText(e.x, e.y - 40, '寒针追伤', ELEMENT_COLORS[p.element], {
            size: 12, life: 0.6, vy: -42,
          });
          if (extraDead) this.onEnemyDeath(e);
        }
        // 回旋炎波：每次撞击在撞击点炸一次土行余波（50% 本次撞击伤害）
        if (p.isBouncingSword) this.bounceEarthBurst(p, finalDmg);
      } finally {
        damageStats.restoreTag(prevTag);
      }
    });

    // 五行法术投射物 vs 弟子（跳过敌方投射物）
    this.physics.add.overlap(this.spellProjectiles, this.disciples, (proj, disc) => {
      const p = proj as SpellProjectile;
      if ((p as any).fromEnemy) return;
      const d = disc as Disciple;
      const wasRooted = p.freezeOnHit && p.bonusVsRooted && this.isRooted(d);
      const consumed = p.onHit(d as any);
      if (consumed) return;
      const mul = elementMultiplier(p.element, d.element);
      const finalDmg = p.damage * mul;
      const prevTag = damageStats.setTag(p.sourceTag, p.sourceKey ?? undefined, p.sourceLabel ?? undefined);
      try {
        const dead = d.takeDamage(finalDmg, false, false, this.pierceOpts(p));
        if (p.poisonDps > 0) d.applyPoison(p.poisonDps, p.poisonDuration);
        this.onEnemyHit(d as any, ELEMENT_COLORS[p.element], mul, p.element);
        if (dead) {
          this.onDiscipleDeath(d);
        } else if (wasRooted && (d.lastHitDamage ?? 0) > 0) {
          const extraDead = d.takeDamage(finalDmg, false, false, this.pierceOpts(p));
          this.onEnemyHit(d as any, ELEMENT_COLORS[p.element], mul, p.element);
          this.emitFloatText(d.x, d.y - 40, '寒针追伤', ELEMENT_COLORS[p.element], {
            size: 12, life: 0.6, vy: -42,
          });
          if (extraDead) this.onDiscipleDeath(d);
        }
        // 回旋炎波：每次撞击在撞击点炸一次土行余波（50% 本次撞击伤害）
        if (p.isBouncingSword) this.bounceEarthBurst(p, finalDmg);
      } finally {
        damageStats.restoreTag(prevTag);
      }
    });

    // 敌人 vs 玩家（接触伤害 - 修复版）
    // 小怪 vs 玩家（接触伤害+debuff，有0.5秒冷却防止连续触发）
    this.physics.add.overlap(this.enemies, this.player, (enemy, player) => {
      const e = enemy as Enemy;
      const p = player as Player;
      const now = this.time.now;
      const lastHit = (e as any)._lastDebuffTime ?? 0;
      if (now - lastHit < 500) return;  // 0.5秒冷却
      (e as any)._lastDebuffTime = now;
      p.takeDamage(e.damage, { x: e.x, y: e.y });
      // 根据小怪种类施加debuff
      if (e.kind === 'rabbit') {
        // 缠绕：减速99%，0.6秒
        p.applySlow(0.01, 0.6);
      } else if (e.kind === 'snake') {
        // 眩晕0.2秒
        this.applyPlayerDebuff(p, 'stun', 0.2);
      } else if (e.kind === 'wolf') {
        // 中毒：每秒3%最大生命金行伤害，5秒
        p.applyPoison(0.03, 5);
      } else if (e.kind === 'bat') {
        // 燃烧2秒（dps按玩家最大生命5%）
        p.applyBurn(p.stats.maxHp * 0.05, 2);
      } else if (e.kind === 'crab') {
        // 蟹钳夹住并锈蚀：施加一层锈蚀（减速 + 削防，见 RUST_DEBUFF）。
        // 原先只挂一个 1.2 秒的减速 —— 那与妖兔、雷羽枭的附加效果同构，
        // 玄水蟹作为「水行甲壳肉盾」就只剩下「血厚」这一个特征。
        // 锈蚀是唯一会削玩家防御的 debuff，且可叠到 10 层：
        // 被它钳住几次之后，后续每一次接触伤害都会更痛，逼玩家先清它。
        p.applyRust(1);
      } else if (e.kind === 'owl') {
        // 雷羽枭：贴脸时用爪，0.15 秒僵直
        this.applyPlayerDebuff(p, 'stun', 0.15);
      } else if (e.kind === 'toad') {
        // 泥沼蟾：接触即沾毒，每秒 2% 最大生命，4 秒
        p.applyPoison(0.02, 4);
      }
    });

    // 弟子 vs 玩家（接触伤害）
    this.physics.add.overlap(this.disciples, this.player, (disc, player) => {
      const d = disc as Disciple;
      const p = player as Player;
      p.takeDamage(d.damage, { x: d.x, y: d.y });
    });

    // 神使 vs 玩家（接触伤害，更高）
    this.physics.add.overlap(this.envoys, this.player, (env, player) => {
      const e = env as Envoy;
      const p = player as Player;
      // 泰山压顶：冲撞中的接触是**一次**碾压（自身最大生命 2% + 1 秒眩晕），
      // 同一次冲撞只结算一次；冲刺之外的贴身接触照旧走普通接触伤害。
      if (e.isCharging) {
        if (!e.consumeCrushHit()) return;
        const hit = p.takeDamage(e.crushDamage, { x: e.x, y: e.y });
        // 伤害被无敌帧 / 护盾吃掉时不再追加眩晕：无敌帧本来就该连控制一起挡掉，
        // 否则「挡下了伤害但被定住一秒」会让玩家觉得护盾是负收益。
        if (hit) this.applyPlayerDebuff(p, 'stun', ENVOY_EARTH_CRUSH.stunDuration);
        this.cameras.main.shake(120, 0.007);
        return;
      }
      p.takeDamage(e.damage, { x: e.x, y: e.y });
    });

    // 老祖 vs 玩家（接触伤害）
    this.physics.add.overlap(this.ancestors, this.player, (anc, player) => {
      const a = anc as Ancestor;
      const p = player as Player;
      p.takeDamage(a.damage, { x: a.x, y: a.y });
    });

    // 神之手 vs 玩家（接触伤害）
    // 注意：神之手不封锁移动，用碰撞而非 overlap

    // 投射物 vs 老祖
    this.physics.add.overlap(this.projectiles, this.ancestors, (proj, anc) => {
      const p = proj as Projectile;
      const a = anc as Ancestor;
      const consumed = p.onHit(a as any, []);
      if (consumed) return;
      const prevTag = damageStats.setTag(p.sourceTag, p.sourceKey ?? undefined, p.sourceLabel ?? undefined);
      try {
        const dead = a.takeDamage(p.damage);
        this.onEnemyHit(a as any, COLORS.LIGHTNING);
        this.applyBasicAttackThunderMark(a);
        if (dead) this.onAncestorDeath(a);
        // 进化（火焰漩涡）：普攻命中漩涡内的敌人，追加一次火行伤害
        else this.applyVortexBasicBonus(a);
      } finally {
        damageStats.restoreTag(prevTag);
      }
    });

    // 五行法术投射物 vs 老祖
    this.physics.add.overlap(this.spellProjectiles, this.ancestors, (proj, anc) => {
      const p = proj as SpellProjectile;
      if ((p as any).fromEnemy) return;
      const a = anc as Ancestor;
      const wasRooted = p.freezeOnHit && p.bonusVsRooted && this.isRooted(a);
      const consumed = p.onHit(a as any);
      if (consumed) return;
      const mul = elementMultiplier(p.element, a.element);
      const finalDmg = p.damage * mul;
      const prevTag = damageStats.setTag(p.sourceTag, p.sourceKey ?? undefined, p.sourceLabel ?? undefined);
      try {
        const dead = a.takeDamage(finalDmg, false, false, this.pierceOpts(p));
        if (p.poisonDps > 0) a.applyPoison(p.poisonDps, p.poisonDuration);
        this.onEnemyHit(a as any, ELEMENT_COLORS[p.element], mul, p.element);
        if (dead) {
          this.onAncestorDeath(a);
        } else if (wasRooted && (a.lastHitDamage ?? 0) > 0) {
          const extraDead = a.takeDamage(finalDmg, false, false, this.pierceOpts(p));
          this.onEnemyHit(a as any, ELEMENT_COLORS[p.element], mul, p.element);
          this.emitFloatText(a.x, a.y - 40, '寒针追伤', ELEMENT_COLORS[p.element], {
            size: 12, life: 0.6, vy: -42,
          });
          if (extraDead) this.onAncestorDeath(a);
        }
        // 回旋炎波：每次撞击在撞击点炸一次土行余波（50% 本次撞击伤害）
        if (p.isBouncingSword) this.bounceEarthBurst(p, finalDmg);
      } finally {
        damageStats.restoreTag(prevTag);
      }
    });

    // 神之手 vs 玩家投射物（动态检测，神之手不是 group）
    // 在 update 里手动处理

    // 敌方五行投射物 vs 玩家（弟子/神使/神之手发射的）
    this.physics.add.overlap(this.spellProjectiles, this.player, (proj, player) => {
      const p = proj as SpellProjectile;
      const pl = player as Player;
      if (!(p as any).fromEnemy) {
        // 进化（回旋炎波）：自己的炎波也能被拍回去 —— 玩家成了第二面「墙」。
        // 放在 fromEnemy 的分支里：这只对己方弹体成立，且未进化时 `bounceOffPlayer`
        // 会直接返回 false，其它法术从玩家身上穿过时行为完全不变。
        if (p.isBouncingSword && p.bounceEvolved) {
          if (p.bounceOffPlayer(pl.x, pl.y)) {
            this.emitFloatText(pl.x, pl.y - 46, '反弹', ELEMENT_COLORS.fire, {
              size: 13, life: 0.5, vy: -46,
            });
          }
        }
        return;
      }
      // 进化（草根汲取）：老雷站在自己的草藤领域里时，65% 概率直接闪掉敌方投射物。
      // 判定放在最前面 —— 闪避成功就连「偏转 / 燃烧 / 锈蚀」都不该发生（这次攻击没打中）。
      if (this.playerInEvolvedDrain()) {
        if (Math.random() < EVOLVED.drainProjectileDodge) {
          this.emitFloatText(pl.x, pl.y - 46, '闪避', ELEMENT_COLORS.wood, {
            size: 13, life: 0.55, vy: -46,
          });
          p.destroy();
          return;
        }
      }
      // 化镜为刃：结算动词是「偏转」——弹体变成己方的飞回去反打。
      // 触发时这一发**伤害减半**（MIRROR_BLADE.damageTakenMul）。完全免伤会让它
      // 同时是减伤与输出（等于加强版护盾），一点不减又只是「白送一发」；
      // 减半才是「挡一下、再打回去」。
      // **进化**改的正是这条取舍：它额外付出了「一分为三」的输出，于是免伤成立。
      // 打折必须在 takeDamage **之前**决定，所以这里先 peek 一次可用性
      // （pl.peekDeflectSpell 只查询不消费冷却），真正的消费仍在下面的 tryDeflectProjectile。
      const deflectSpell = p.canDeflect() ? pl.peekDeflectSpell() : null;
      const takenMul = deflectSpell
        ? (deflectSpell.evolved ? MIRROR_BLADE.evolvedDamageTakenMul : MIRROR_BLADE.damageTakenMul)
        : 1;
      // 0 倍时干脆不进 takeDamage：那条路径会塞无敌帧、发 player-hit、闪屏，
      // 「完全免伤」不该顺手给玩家 0.6 秒无敌和一次受击反击。
      if (takenMul > 0) {
        pl.takeDamage(p.damage * takenMul, { x: p.x, y: p.y });
      }
      // 火行投射物附加燃烧
      if ((p as any).burnDps) {
        pl.applyBurn?.((p as any).burnDps, (p as any).burnDuration);
      }
      // 金行神之手兵器附加禁疗
      if ((p as any).applyHealBlock) {
        pl.applyHealBlock((p as any).healBlockDuration ?? 10);
      }
      // 金行符箓附加中毒（每秒3%最大生命，持续20秒）
      if ((p as any).applyPoisonOnHit) {
        pl.applyPoison?.((p as any).poisonRatio ?? 0.03, (p as any).poisonDuration ?? 20);
      }
      // 水行神使散弹：每发独立 50% 几率施加 1 层锈蚀（层数/减速/降防见 RUST_DEBUFF）。
      // 旧标记 applyRust 仍保留为「必中」通道，供玄水蟹以外的来源复用。
      if ((p as any).rustChance && Math.random() < (p as any).rustChance) {
        pl.applyRust(1);
      }
      if ((p as any).applyRust) {
        pl.applyRust(1);
      }
      // 水行神使散弹附加减速（旧逻辑保留给其他用途）
      if ((p as any).applySlowOnHit) {
        const slowMul = (p as any).slowMul ?? 0.4;
        const slowDur = (p as any).slowDuration ?? 2;
        pl.applySlow?.(slowMul, slowDur);
      }
      // 木行神使投射物附加撕裂
      if ((p as any).applyTear) {
        this.applyPlayerDebuff(pl, 'tear', (p as any).tearDuration ?? 3);
      }
      // 木行神使符箓击退玩家（随机方向50距离，平滑推着移动）
      if ((p as any).applyKnockback) {
        const knockAngle = Math.random() * Math.PI * 2;
        const dist = (p as any).knockbackDist ?? 50;
        const targetX = pl.x + Math.cos(knockAngle) * dist;
        const targetY = pl.y + Math.sin(knockAngle) * dist;
        // 用tween平滑推着移动（不是传送）
        this.tweens.add({
          targets: pl,
          x: targetX,
          y: targetY,
          duration: 200,
          ease: 'Quad.easeOut',
        });
      }
      // 土行神使石柱附加眩晕
      if ((p as any).applyStun) {
        this.applyPlayerDebuff(pl, 'stun', (p as any).stunDuration ?? 2);
      }
      // 金行神使飞剑附加衰弱
      if ((p as any).applyWeaken) {
        this.applyPlayerDebuff(pl, 'weaken', (p as any).weakenDuration ?? 5);
      }
      // 巨大冰晶击中玩家：生成蓝色漩涡
      if ((p as any).spawnVortexOnHit) {
        this.events.emit('spawn-water-vortex', pl.x, pl.y,
          (p as any).vortexSize ?? 250, (p as any).vortexDuration ?? 3, (p as any).vortexDps ?? 50);
      }
      // 化镜为刃：附加状态结算完之后再偏转，弹体不销毁而是反向飞回。
      // 偏转成功就不能 destroy()（那是「抵消」的收尾动作，会把刚弹回的弹体吃掉）。
      // 玩家已阵亡时不再偏转：这一发已经结算完毕，没必要再替他反击。
      const deflected = pl.hp <= 0 ? false : this.tryDeflectProjectile(p, pl);
      if (!deflected) p.destroy();
    });

    // 土墙 vs 敌人（阻挡）
    this.physics.add.collider(this.earthWalls, this.enemies);
    this.physics.add.collider(this.earthWalls, this.disciples);
    this.physics.add.collider(this.earthWalls, this.envoys);

    // 灵石 vs 玩家
    this.physics.add.overlap(this.gems, this.player, (gem, player) => {
      const g = gem as XPGem;
      this.collectGem(g);
    });

    // 商店 vs 玩家
    this.physics.add.overlap(this.shops, this.player, (shop, player) => {
      const s = shop as Shop;
      // 刚离开的坊市有 2 秒再进入冷却（见 Shop.SHOP_REENTER_CD）：人还站在上面，
      // 不挡的话物理一恢复就又被弹开一次
      if (s.reenterCd > 0) return;
      if (!s.used) {
        if (s.isBlue) {
          // 与红坊同一套「弹窗互斥 + 离开冷却」守卫：蓝坊没有准入门槛（不花灵钱），
          // 但同样不能在弹窗中/刚离开时重复触发
          if (this.specialShopCooldown > 0 || s.opened) return;
          this.openBlueShop(s);
        } else if (s.isSpecial) {
          if (this.specialShopCooldown > 0 || s.opened) return;
          this.openSpecialShop(s);
        } else {
          this.openShop(s);
        }
      }
    });
  }

  /** 设置事件回调 */
  private setupEvents(): void {
    // 清除旧的自定义事件监听器（防止场景重启时叠加）
    // 注意：不能 removeAllListeners，会清除 Phaser 内部事件
    for (const evt of CUSTOM_SCENE_EVENTS) {
      this.events.removeAllListeners(evt);
    }
    // 玩家发射
    this.events.on('player-fire', (x: number, y: number, vx: number, vy: number, dmg: number, pierce: number, chain: boolean, chainDmg: number) => {
      const proj = new Projectile(this, x, y, vx, vy, dmg, pierce, chain, chainDmg);
      this.projectiles.add(proj);
    });

    // 放电电弧：画一道从老雷打到目标的闪电，并结算落点伤害
    this.events.on('player-attack-fx', (x: number, y: number, tx: number, ty: number, arcDmg: number) => {
      this.drawLightningArc(x, y, tx, ty, COLORS.LIGHTNING, 0.6, 200);
      this.applyArcDamage(tx, ty, arcDmg);
    });

    // 雷链特效
    this.events.on('chain-fx', (x1: number, y1: number, x2: number, y2: number) => {
      this.drawLightningArc(x1, y1, x2, y2, COLORS.MAGNETIC_GLOW, 0.8, 150);
    });

    // 雷链伤害
    // 注意：本事件是在 `Projectile.onHit` 里同步 emit 的，此刻外层正处在普攻的
    // `basic` 标签内 —— 必须显式改标签，否则雷链会被算成普通攻击。
    // 口径：雷链已并入「其他·派生」，明细里仍单列一项「雷链」。
    this.events.on('chain-damage', (target: Enemy, dmg: number) => {
      if (!target.active) return;
      const prevTag = damageStats.setTag('other', 'chain', '雷链');
      try {
        const dead = target.takeDamage(dmg);
        this.onEnemyHit(target);
        if (dead) this.onEnemyDeath(target);
      } finally {
        damageStats.restoreTag(prevTag);
      }
    });

    // 磁暴
    this.events.on('player-storm', (x: number, y: number, range: number, dmg: number) => {
      this.emitStorm(x, y, range, dmg);
    });

    // 弟子发射御剑/符箓
    // 小怪远程攻击（雷羽枭的冷羽）：唯一会主动放投射物的小妖
    this.events.on('enemy-shot', (x: number, y: number, tx: number, ty: number, dmg: number) => {
      const angle = Phaser.Math.Angle.Between(x, y, tx, ty);
      const speed = 620;
      const proj = new SpellProjectile(this, x, y, Math.cos(angle) * speed, Math.sin(angle) * speed, dmg, 'metal', 0, 0);
      (proj as any).fromEnemy = true;
      (proj as any).isFeather = true;   // 细长羽矢造型，与弟子御剑区分
      proj.setHitRadius(10);            // 羽矢很细，判定给一点余量
      this.spellProjectiles.add(proj);
    });

    // 内门执事开罡气：一圈金色收束光环，明确提示"现在打他没用"
    this.events.on('inner-disciple-shield', (x: number, y: number) => {
      const ring = this.add.circle(x, y, 10, COLORS.TEXT_GOLD, 0)
        .setStrokeStyle(4, COLORS.TEXT_GOLD, 0.95);
      ring.setDepth(WORLD_DEPTH.FX);
      this.tweens.add({
        targets: ring, scale: 6, alpha: 0, duration: 420, ease: 'Cubic.out',
        onComplete: () => ring.destroy(),
      });
      const flash = this.add.circle(x, y, 26, COLORS.TEXT_GOLD, 0.35);
      flash.setDepth(WORLD_DEPTH.FX_LOW);
      this.tweens.add({ targets: flash, alpha: 0, duration: 380, onComplete: () => flash.destroy() });
    });

    this.events.on('disciple-fire', (x: number, y: number, tx: number, ty: number, element: Element, dmg: number) => {
      const angle = Phaser.Math.Angle.Between(x, y, tx, ty);
      const speed = 420;  // 原280 ×1.5（+50%）
      const vx = Math.cos(angle) * speed;
      const vy = Math.sin(angle) * speed;
      const proj = new SpellProjectile(this, x, y, vx, vy, dmg, element, 0, 0);
      (proj as any).fromEnemy = true;
      this.spellProjectiles.add(proj);
    });

    // ===== 弟子/老祖五行符箓 =====
    this.events.on('disciple-talisman', (x: number, y: number, tx: number, ty: number, element: Element, maxHp: number, caster: any) => {
      switch (element) {
        case 'metal': {
          // 金行符箓：高速紫色箭支（速度1000），击中中毒20秒（每秒3%最大生命）
          const angle = Phaser.Math.Angle.Between(x, y, tx, ty);
          const speed = 3000;  // 箭速3000
          const proj = new SpellProjectile(this, x, y, Math.cos(angle) * speed, Math.sin(angle) * speed, 15, 'metal', 0, 0);
          (proj as any).fromEnemy = true;
          (proj as any).applyPoisonOnHit = true;
          (proj as any).poisonRatio = 0.03;
          (proj as any).poisonDuration = 12;  // 中毒持续12秒
          this.spellProjectiles.add(proj);
          break;
        }
        case 'wood': {
          // 木行符箓：自身最大生命+100，恢复30%最大生命
          if (caster && caster.hp !== undefined) {
            caster.maxHp = caster.maxHp + 100;
            caster.hp += caster.maxHp * 0.3;
            caster.hp = Math.min(caster.hp, caster.maxHp);
            const ring = this.add.circle(x, y, 20, COLORS.GREEN, 0.4).setStrokeStyle(2, COLORS.GREEN, 1);
            ring.setDepth(WORLD_DEPTH.FX);
            this.tweens.add({ targets: ring, scale: 2, alpha: 0, duration: 500, onComplete: () => ring.destroy() });
          }
          break;
        }
        case 'water': {
          // 水行符箓：周围300距离强烈减速80%，持续2秒
          const dist = Phaser.Math.Distance.Between(x, y, this.player.x, this.player.y);
          if (dist < 300) {
            this.player.applySlow?.(0.2, 2);
          }
          const ring = this.add.circle(x, y, 10, COLORS.INFO, 0.4).setStrokeStyle(3, COLORS.INFO, 1);
          ring.setDepth(WORLD_DEPTH.FX);
          this.tweens.add({ targets: ring, scale: 30, alpha: 0, duration: 600, onComplete: () => ring.destroy() });
          break;
        }
        case 'fire': {
          // 火行符箓：红色长方形符箓 + 黄色符文，朝主角飞行 2 秒后爆炸。
          // 推进 / 判定都在 updateFireTalismans(dt) 里，不再用 delayedCall 自链。
          const gfx = this.add.graphics();
          gfx.setDepth(WORLD_DEPTH.FX);
          this.fireTalismans.push({ gfx, x, y, fly: 0, blast: -1, dmg: 0, caster });
          break;
        }
        case 'earth': {
          // 土行符箓：增加自身10防御，持续10秒
          if (caster && caster.defense) {
            DefenseSystem.applyTempDefense(caster.defense, 10, 10);
            const ring = this.add.circle(x, y, 25, COLORS.ELEMENT_EARTH, 0.3).setStrokeStyle(3, COLORS.ELEMENT_EARTH, 0.8);
            ring.setDepth(WORLD_DEPTH.FX_LOW);
            this.tweens.add({ targets: ring, alpha: 0, duration: 10000, onComplete: () => ring.destroy() });
          }
          break;
        }
      }
    });

    // ===== 神使五行攻击（统一事件，按 type 分发） =====
    this.events.on('envoy-fire', (x: number, y: number, tx: number, ty: number, element: Element, dmg: number, type: string) => {
      const angle = Phaser.Math.Angle.Between(x, y, tx, ty);
      switch (type) {
        case 'sword': {
          // 金：单把高伤飞剑（体积+200%，速度+100%），击中施加衰弱5秒
          const speed = 840;
          const proj = new SpellProjectile(this, x, y, Math.cos(angle) * speed, Math.sin(angle) * speed, dmg, 'metal', 0, 0);
          (proj as any).fromEnemy = true;
          (proj as any).isBigSword = true;
          (proj as any).applyWeaken = true;
          (proj as any).weakenDuration = 5;
          proj.setHitRadius(24);
          this.spellProjectiles.add(proj);
          this.drawHitFx(x, y, ELEMENT_COLORS.metal);
          break;
        }
        case 'spear': {
          // 金：并排双枪（副攻击）。两条弹道的间距由 Envoy 按「刚好容得下玩家」算好
          // （METAL_SPEAR_HALF_GAP），这里只负责落地 —— 站定不动的老雷正好落在缝里，
          // 往两侧走位反而会撞上枪身。
          const speed = ENVOY_METAL_SPEAR.speed;
          const proj = new SpellProjectile(this, x, y, Math.cos(angle) * speed, Math.sin(angle) * speed, dmg, 'metal', 0, 0);
          proj.fromEnemy = true;
          proj.isMetalSpear = true;
          proj.setHitRadius(ENVOY_METAL_SPEAR.hitRadius);
          this.spellProjectiles.add(proj);
          break;
        }
        case 'talisman': {
          // 木：连续低伤高速符箓，击中玩家施加撕裂5秒+随机方向击退50+追踪
          const speed = 500;
          const proj = new SpellProjectile(this, x, y, Math.cos(angle) * speed, Math.sin(angle) * speed, dmg, 'wood', 0, 0);
          (proj as any).fromEnemy = true;
          (proj as any).applyTear = true;
          (proj as any).tearDuration = 5;  // 撕裂持续5秒
          (proj as any).isWoodTalisman = true;  // 标记为木行神使符箓（追踪）
          (proj as any).applyKnockback = true;  // 击退玩家
          (proj as any).knockbackDist = 50;
          (proj as any).retargetTimer = 0;  // 追踪重定向计时器
          this.spellProjectiles.add(proj);
          break;
        }
        case 'shotgun': {
          // 水：散弹低伤减速圆珠（5发扇形）
          // 锈蚀不再「必中」：每发独立判定 50%（判定在命中时做，见玩家受击回调），
          // 5 发全打满时约 97% 至少挂 1 层，但单发贴脸时只剩一半概率 ——
          // 玄水蟹的钳击是必中，两者的压迫感由此拉开。
          const speed = 300;
          for (let i = -2; i <= 2; i++) {
            const a = angle + i * 0.18;
            const proj = new SpellProjectile(this, x, y, Math.cos(a) * speed, Math.sin(a) * speed, dmg, 'water', 0, 0);
            (proj as any).fromEnemy = true;
            (proj as any).rustChance = ENVOY_WATER_RUST_CHANCE;  // 命中时按概率施加 1 层锈蚀
            this.spellProjectiles.add(proj);
          }
          break;
        }
        case 'flame': {
          // 火：中距离锥形火焰（多发扇形）+燃烧
          const speed = ENVOY_FLAME_SPEED;
          for (let i = -3; i <= 3; i++) {
            const a = angle + i * 0.08;  // 锥形7发
            const proj = new SpellProjectile(this, x, y, Math.cos(a) * speed, Math.sin(a) * speed, dmg * 0.5, 'fire', 0, 0);
            (proj as any).fromEnemy = true;
            (proj as any).burnDps = dmg * 0.3;
            // 燃烧时长从 3 秒砍半到 1.5 秒：7 发扇形在同一轮里会多次叠层，
            // 单发挂 3 秒等于「吃满一轮就必须停下来处理」，压迫感过头。
            (proj as any).burnDuration = 1.5;
            (proj as any).isFlame = true;
            this.spellProjectiles.add(proj);
          }
          break;
        }
      }
    });

    // 火行神使反击：单发**大**火焰弹（不是普通攻击的 7 发扇形）。
    // 伤害由 Envoy 按「基础攻击 + 当前生命 × 0.08」算好后传进来；
    // 弹速是普通火焰弹的 2 倍、判定与视觉一并放大，命中附 1 秒燃烧。
    this.events.on('envoy-fire-counter', (x: number, y: number, tx: number, ty: number, dmg: number) => {
      const angle = Phaser.Math.Angle.Between(x, y, tx, ty);
      const speed = ENVOY_FLAME_SPEED * ENVOY_FIRE_COUNTER.speedMul;
      const proj = new SpellProjectile(
        this, x, y, Math.cos(angle) * speed, Math.sin(angle) * speed, dmg, 'fire', 0, 0,
      );
      proj.fromEnemy = true;
      proj.isFlame = true;
      proj.flameScale = ENVOY_FIRE_COUNTER.sizeMul;
      proj.burnDps = dmg * ENVOY_FIRE_COUNTER.burnDpsRatio;
      proj.burnDuration = ENVOY_FIRE_COUNTER.burnDuration;
      // 判定圈跟着视觉走：只放大贴图而判定仍是 8px 会读成「明明命中了却没打中」
      proj.setHitRadius(BASE_PROJECTILE_HIT_RADIUS * ENVOY_FIRE_COUNTER.sizeMul * 2);
      this.spellProjectiles.add(proj);
      // 起手：神使身前炸一圈火星，让「它要打你了」有半拍可读
      this.drawHitFx(x, y, ELEMENT_COLORS.fire);
    });

    // 水行神使受击召唤水行蛟龙：数值与木行游龙同源（woodDragonStats），
    // 只是变体换成 water（蓝色外观 + 水行攻击 + 冲撞挂锈蚀）。
    // 冷却由 Envoy 自己管（2 秒），所以同一次受击最多召唤一只；
    // 这里再判一次存活，避免玩家阵亡后尸体旁继续刷龙。
    this.events.on('envoy-summon-dragon', (x: number, y: number) => {
      if (!this.player?.active) return;
      // 场上同一变体的数量上限（冷却只管节流，管不了「持续挨打刷满屏」）
      const alive = this.woodDragons.filter(d => d.variant === 'water' && !d.isDead).length;
      if (alive >= ENVOY_WATER_SUMMON.maxAlive) return;
      const { hp, damage } = woodDragonStats(this.elapsed);
      const a = Math.random() * Math.PI * 2;
      const sx = x + Math.cos(a) * 46;
      const sy = y + Math.sin(a) * 46;
      const dragon = new WoodDragon(this, sx, sy, hp, damage, x, y, this.emitParticle, 'water');
      dragon.magicDesolation = this.magicDesolation;
      this.woodDragons.push(dragon);
      // 出水特效：水色冲击环（与神之手木行召唤同款，只换色）
      const ring = this.add.circle(sx, sy, 10, ELEMENT_COLORS.water, 0.5).setStrokeStyle(3, COLORS.WHITE, 1);
      ring.setDepth(WORLD_DEPTH.FX);
      this.tweens.add({ targets: ring, scale: 6, alpha: 0, duration: 420, onComplete: () => ring.destroy() });
    });

    // 土：发射石柱（撞击高额伤害不重复，飞1秒后爆裂碎片）
    this.events.on('envoy-pillar', (x: number, y: number, element: Element, dmg: number, tx: number, ty: number) => {
      const angle = Phaser.Math.Angle.Between(x, y, tx, ty);
      const speed = 300;
      const proj = new SpellProjectile(this, x, y, Math.cos(angle) * speed, Math.sin(angle) * speed, dmg, 'earth', 0, 0);
      (proj as any).fromEnemy = true;
      (proj as any).isPillar = true;
      (proj as any).pillarImpactDmg = dmg;
      (proj as any).pillarBreakTime = 1.0;
      (proj as any).pillarBreakDmg = dmg * 0.3;
      (proj as any).applyStun = true;
      (proj as any).stunDuration = 1.5;  // 撞击眩晕1.5秒
      proj.setHitRadius(48);  // 体积+200%（原16→48）
      this.spellProjectiles.add(proj);
    });

    // ===== 泰山压顶（土行神使）：起手 → 冲撞 → 收势 =====
    // 起手必须给提示：600 px/s 的直线冲撞在竖屏里眨眼就到，
    // 没有这半秒的「地裂环 + 方向线」，玩家只会读成「突然被撞飞」。
    this.events.on('envoy-crush-windup', (x: number, y: number, angle: number) => {
      const ring = this.add.circle(x, y, 14, ELEMENT_COLORS.earth, 0.2)
        .setStrokeStyle(3, ELEMENT_COLORS.earth, 0.9);
      ring.setDepth(WORLD_DEPTH.FX_LOW);
      this.tweens.add({
        targets: ring, scale: 2.2, alpha: 0,
        duration: ENVOY_EARTH_CRUSH.windup * 1000, ease: 'Cubic.out',
        onComplete: () => ring.destroy(),
      });
      const len = ENVOY_EARTH_CRUSH.telegraphLength;
      const lane = this.add.rectangle(
        x + Math.cos(angle) * len / 2, y + Math.sin(angle) * len / 2,
        len, 6, ELEMENT_COLORS.earth, 0.22,
      ).setRotation(angle);
      lane.setDepth(WORLD_DEPTH.FX_LOW);
      this.tweens.add({
        targets: lane, alpha: 0,
        duration: ENVOY_EARTH_CRUSH.windup * 1000, ease: 'Cubic.out',
        onComplete: () => lane.destroy(),
      });
    });

    this.events.on('envoy-crush-start', (x: number, y: number, dx: number, dy: number) => {
      this.cameras.main.shake(140, 0.006);
      // 起步溅起的尘土往**身后**飞（方向取反），强调这是它蹬地蹬出来的
      const back = Math.atan2(dy, dx) + Math.PI;
      for (let i = 0; i < 8; i++) {
        const a = back + (Math.random() - 0.5) * 1.6;
        const d = 18 + Math.random() * 26;
        const puff = this.add.circle(x, y, 3 + Math.random() * 3, ELEMENT_COLORS.earth, 0.5);
        puff.setDepth(WORLD_DEPTH.FX_LOW);
        this.tweens.add({
          targets: puff, x: x + Math.cos(a) * d, y: y + Math.sin(a) * d,
          alpha: 0, scale: 0.4, duration: 320, ease: 'Cubic.out',
          onComplete: () => puff.destroy(),
        });
      }
    });

    // 冲撞途中的拖尘：由 Envoy 每 0.08 秒 emit 一次，这里只负责画
    this.events.on('envoy-crush-trail', (x: number, y: number) => {
      const puff = this.add.circle(x, y, 5 + Math.random() * 4, ELEMENT_COLORS.earth, 0.32);
      puff.setDepth(WORLD_DEPTH.FX_LOW);
      this.tweens.add({
        targets: puff, alpha: 0, scale: 1.9, duration: 300,
        onComplete: () => puff.destroy(),
      });
    });

    this.events.on('envoy-crush-end', (x: number, y: number) => {
      const ring = this.add.circle(x, y, 12, ELEMENT_COLORS.earth, 0.18)
        .setStrokeStyle(2, ELEMENT_COLORS.earth, 0.7);
      ring.setDepth(WORLD_DEPTH.FX_LOW);
      this.tweens.add({
        targets: ring, scale: 2.6, alpha: 0, duration: 320,
        onComplete: () => ring.destroy(),
      });
    });

    // 石柱破碎：范围伤害 + 飞溅动画
    this.events.on('pillar-break', (x: number, y: number, dmg: number, element: Element) => {
      // 飞溅碎片动画（更多碎片，更大范围）
      for (let i = 0; i < 20; i++) {
        const a = Math.random() * Math.PI * 2;
        const d = Math.random() * 100 + 20;
        const fx = this.add.circle(x, y, Math.random() * 5 + 2, ELEMENT_COLORS.earth, 1);
        fx.setDepth(WORLD_DEPTH.FX);
        this.tweens.add({
          targets: fx,
          x: x + Math.cos(a) * d,
          y: y + Math.sin(a) * d,
          alpha: 0,
          scale: 0.3,
          duration: 600,
          ease: 'Cubic.out',
          onComplete: () => fx.destroy(),
        });
      }
      // 碎裂冲击波
      const shockwave = this.add.circle(x, y, 10, ELEMENT_COLORS.earth, 0.3)
        .setStrokeStyle(3, COLORS.ELEMENT_EARTH, 0.8);
      shockwave.setDepth(WORLD_DEPTH.FX_LOW);
      this.tweens.add({
        targets: shockwave,
        scale: 20,
        alpha: 0,
        duration: 500,
        onComplete: () => shockwave.destroy(),
      });
      const dist = Phaser.Math.Distance.Between(x, y, this.player.x, this.player.y);
      if (dist < 200) {  // 碎裂范围200
        this.player.takeDamage(dmg, { x, y });
        // 碎裂飞溅眩晕1秒
        this.applyPlayerDebuff(this.player, 'stun', 0.7);  // 碎裂眩晕0.7秒
      }
      this.cameras.main.shake(100, 0.008);
    });

    // ===== 法术世界效果（SpellRuntime → 场景落地）=====
    // 审计后：法术分发统一在 SpellRuntime.planSpell（按 type），场景只按 effect.kind 落地。
    //
    // 伤害统计的 `spell` 边界就在这里：一次 events 同步落地的一整批效果（含范围伤害、
    // 神之手、游龙、印记反应）都算五行法术。脱离这条同步栈的伤害 —— 法术生成的弹体、
    // 土墙、火焰漩涡、沧溟引潮、延迟落雷、引雷引爆 —— 各自在结算处恢复 `spell`。
    // 法宝 / 灵宝的同步特效走它们自己的边界，不继承这里。
    this.events.on('spell-effects', (effects: WorldSpellEffect[]) => {
      // 同一批发出的效果必然属于同一发法术，取批首身份即可（剑灵在 emit 时
      // 也把身份补进了 payload）。缺身份时落该类「未分类」，不会破坏
      // 「每类 = 该类明细之和」这条不变量。
      const head = effects[0];
      const prevTag = damageStats.setTag('spell', head?.spellId, head?.spellName);
      try {
        this.applySpellEffects(effects);
      } finally {
        damageStats.restoreTag(prevTag);
      }
    });

    // ===== 商店五行法术事件 =====
    // 金：杀伐之斧 - 近战范围挥砍
    // 金：杀伐之斧 - 40度扇形朝最近敌人方向
    this.events.on('spell-shop-metal', (x: number, y: number, range: number, dmg: number) => {
      // 施放特效（金）：斧刃是 250ms 的挥砍动画，这里配一层更慢的符文阵衬托起手。
      // 半径略小于判定范围，避免光环边缘与斧刃轨迹互相干扰。
      playElementCast(this, this.emitParticle, 'metal', x, y, range * 0.8);
      // 找最近敌人方向
      const allEnemiesForAxe = [
        ...this.enemies.getChildren() as Enemy[],
        ...this.disciples.getChildren() as Disciple[],
        ...this.envoys.getChildren() as Envoy[],
        ...this.ancestors.getChildren() as Ancestor[],
      ];
      let nearestAng = 0;
      let nearestDist = Infinity;
      for (const e of allEnemiesForAxe) {
        const d = Phaser.Math.Distance.Between(x, y, e.x, e.y);
        if (d < nearestDist) {
          nearestDist = d;
          nearestAng = Phaser.Math.Angle.Between(x, y, e.x, e.y);
        }
      }
      if (this.godHand) {
        const d = Phaser.Math.Distance.Between(x, y, this.godHand.x, this.godHand.y);
        if (d < nearestDist) {
          nearestDist = d;
          nearestAng = Phaser.Math.Angle.Between(x, y, this.godHand.x, this.godHand.y);
        }
      }

      // 40度扇形 = ±0.35弧度
      const halfAngle = 0.35;
      // 斧头劈砍动画：蓄力 → 加速下劈（刀光带）→ 过冲收招 + 落点爆闪
      spawnAxeSwing(this, this.emitParticle, { x, y, angle: nearestAng, halfAngle, range });

      // 对扇形范围内敌人造成一次伤害（不重复）
      const allEnemies = [
        ...allEnemiesForAxe,
      ];
      for (const e of allEnemies) {
        const dist = Phaser.Math.Distance.Between(x, y, e.x, e.y);
        if (dist < range) {
          const ang = Phaser.Math.Angle.Between(x, y, e.x, e.y);
          const angDiff = Math.abs(Phaser.Math.Angle.Wrap(ang - nearestAng));
          if (angDiff <= halfAngle) {
            const mul = elementMultiplier('metal', e.element);
            const dead = e.takeDamage(dmg * mul);
            this.onEnemyHit(e as any, ELEMENT_COLORS.metal, mul, 'metal');
            if (dead) {
              this.dispatchDeath(e);
            }
          }
        }
      }
      // 神之手
      if (this.godHand) {
        const dist = Phaser.Math.Distance.Between(x, y, this.godHand.x, this.godHand.y);
        if (dist < range) {
          const ang = Phaser.Math.Angle.Between(x, y, this.godHand.x, this.godHand.y);
          const angDiff = Math.abs(Phaser.Math.Angle.Wrap(ang - nearestAng));
          if (angDiff <= halfAngle) {
            this.godHand.takeDamage(dmg);
          }
        }
      }
      this.shakeSpell(100, 0.008);
    });

    // 木：草根汲取 - 周围持续伤害+吸血（生成持续领域）
    this.events.on('spell-shop-wood', (x: number, y: number, range: number, dmg: number, drainRatio: number, duration: number) => {
      // 施放特效（木）：符文阵在草藤之下铺开，交代"从地面生长"的源头
      playElementCast(this, this.emitParticle, 'wood', x, y, range * 0.9);
      // 草藤领域：土气晕染 + 根纹法阵 + 8 条藤蔓 + 每秒精气流（视觉层，不含伤害）
      spawnWoodDrainField(
        this, this.emitParticle, x, y, range, duration,
        () => (this.player?.active ? this.player : null),
      );

      // 持续伤害+吸血（每秒）
      const tickCount = Math.floor(duration);
      for (let i = 0; i < tickCount; i++) {
        this.time.delayedCall(i * 1000, () => {
          const allEnemies = this.collectTargets();
          let totalDmg = 0;
          for (const e of this.snapshotOf(allEnemies)) {
            if (!e.active) continue;
            const dist = Phaser.Math.Distance.Between(x, y, e.x, e.y);
            if (dist < range) {
              const mul = elementMultiplier('wood', e.element);
              const dmgPerTick = dmg * mul;  // dmg 是每秒伤害
              // 记录攻击前血量，计算实际造成的伤害
              const hpBefore = e.hp;
              const dead = e.takeDamage(dmgPerTick);
              const actualDmg = Math.max(0, hpBefore - e.hp);
              totalDmg += actualDmg;  // 根据实际伤害吸血
              this.onEnemyHit(e as unknown as Enemy, ELEMENT_COLORS.wood, mul, 'wood');
              if (dead) this.dispatchDeath(e);
            }
          }
          // 吸血：按实际造成的伤害 × 法术吸血系数（spell.value，面板同源）
          if (totalDmg > 0) {
            const hpBefore = this.player.hp;
            this.player.heal(totalDmg * drainRatio);
            this.showHealFloat(this.player.x, this.player.y, this.player.hp - hpBefore);
          }
        });
      }
    });

    // 水：定身寒针 - 发射冰针
    // 水：定身寒针 - 穿透所有敌人，定身+伤害+50%
    this.events.on('spell-shop-water', (x: number, y: number, vx: number, vy: number, dmg: number, freezeDuration: number) => {
      const proj = new SpellProjectile(this, x, y, vx, vy, dmg, 'water', 0, 0);
      (proj as any).fromEnemy = false;
      (proj as any).freezeOnHit = true;
      (proj as any).freezeDuration = freezeDuration;
      proj.isIceNeedle = true;                // 细长冰针造型
      proj.setHitRadius(ICE_NEEDLE_HIT_RADIUS); // 判定 +80%（冰针极细、速度 1500，默认判定会漏）
      (proj as any).maxPierceOverride = 999;  // 穿透所有
      this.spellProjectiles.add(proj);
      playElementCast(this, this.emitParticle, 'water', x, y, 60, 'muzzle');
    });

    // 火：火焰漩涡 - 发射火球，命中生成漩涡
    this.events.on('spell-shop-fire', (x: number, y: number, vx: number, vy: number, dmg: number, range: number, duration: number) => {
      const proj = new SpellProjectile(this, x, y, vx, vy, dmg, 'fire', 0, 0);
      (proj as any).fromEnemy = false;
      (proj as any).isFireball = true;  // 标记为火球（命中生成漩涡）
      (proj as any).isFireballVisual = true;  // 翻滚火球造型（原先未接绘制分支，被画成宝剑）
      (proj as any).vortexRange = range;
      (proj as any).vortexDuration = duration;
      // 漩涡每秒伤害 = 火球面板伤害 × 1.2
      (proj as any).vortexDps = dmg * VORTEX_DPS_RATIO;
      proj.setHitRadius(30);  // 碰撞体积半径30（判定圈与火球本体同心）
      this.spellProjectiles.add(proj);
      playElementCast(this, this.emitParticle, 'fire', x, y, 80, 'muzzle');
    });

    // 土：坚震甲胄 - 生成护盾
    this.events.on('spell-shop-earth', (x: number, y: number, ratio: number, duration: number) => {
      this.player.setEarthShield(ratio, duration);
      // 施放特效（土）：护盾是持续状态，起手用一次完整的符文阵交代"覆甲"
      playElementCast(this, this.emitParticle, 'earth', x, y, 72);
    });

    // 土：巨门化暗 - 标记位置画黑色门扉，1秒后炸成黑气造成范围伤害
    this.events.on('spell-shop-earth2', (tx: number, ty: number, dmg: number, range: number) => {
      // 绘制黑色门扉
      const doorGfx = this.add.graphics();
      doorGfx.setDepth(WORLD_DEPTH.FX);
      const drawDoor = () => {
        doorGfx.clear();
        // 门框
        doorGfx.fillStyle(COLORS.BLACK, 0.8);
        doorGfx.fillRect(tx - 20, ty - 40, 40, 80);
        // 门框边线
        doorGfx.lineStyle(3, COLORS.PLAYER, 0.6);
        doorGfx.strokeRect(tx - 20, ty - 40, 40, 80);
        // 门上符文
        doorGfx.fillStyle(COLORS.PLAYER, 0.4);
        doorGfx.fillCircle(tx, ty - 15, 4);
        doorGfx.fillCircle(tx, ty + 15, 4);
        doorGfx.fillRect(tx - 2, ty - 10, 4, 20);
      };
      drawDoor();

      // 1秒后爆炸
      this.time.delayedCall(1000, () => {
        // 门扉炸成黑气
        doorGfx.destroy();
        // 黑气爆炸特效
        for (let i = 0; i < 20; i++) {
          const a = Math.random() * Math.PI * 2;
          const d = Math.random() * range * 0.8;
          const fx = this.add.circle(tx, ty, Math.random() * 6 + 3, COLORS.BLACK, 0.8);
          fx.setDepth(WORLD_DEPTH.FX_TOP);
          this.tweens.add({
            targets: fx,
            x: tx + Math.cos(a) * d,
            y: ty + Math.sin(a) * d,
            alpha: 0,
            scale: 0.2,
            duration: 600,
            onComplete: () => fx.destroy(),
          });
        }
        // 范围光环
        const ring = this.add.circle(tx, ty, 10, COLORS.BLACK, 0.5)
          .setStrokeStyle(5, COLORS.PLAYER, 0.8);
        ring.setDepth(WORLD_DEPTH.FX);
        this.tweens.add({
          targets: ring,
          scale: range / 10,
          alpha: 0,
          duration: 400,
          onComplete: () => ring.destroy(),
        });

        // 对范围内所有敌人造成土行伤害
        const allTargets = this.collectTargets();
        for (const e of allTargets) {
          const dist = Phaser.Math.Distance.Between(tx, ty, e.x, e.y);
          if (dist < range) {
            const mul = elementMultiplier('earth', e.element);
            if (e instanceof Envoy) e.setAttackElement('earth');
            const dead = e.takeDamage(dmg * mul);
            this.onEnemyHit(e as any, ELEMENT_COLORS.earth, mul, 'earth');
            if (dead) {
              this.dispatchDeath(e);
            }
          }
        }
        // 神之手
        if (this.godHand) {
          const dist = Phaser.Math.Distance.Between(tx, ty, this.godHand.x, this.godHand.y);
          if (dist < range) {
            this.godHand.setAttackElement('earth');
            this.godHand.takeDamage(dmg);
          }
        }
        // 木行游龙
        if (this.woodDragons.length > 0) {
          for (const d of this.woodDragons) {
            const dist = Phaser.Math.Distance.Between(tx, ty, d.x, d.y);
            if (dist < range) {
              d.takeDamage(dmg, 'earth');
            }
          }
        }
        this.shakeSpell(100, 0.008);
      });
    });

    // 火焰护盾吸收（焚血符进化）：盾是「这一发打出去换来的」，
    // 吸收时给一个火色短环，否则玩家只会看到血没掉、不知道为什么。
    this.events.on('fire-shield-absorb', (x: number, y: number, amount: number) => {
      const ring = this.add.circle(x, y, 12, ELEMENT_COLORS.fire, 0)
        .setStrokeStyle(3, ELEMENT_COLORS.fire, 0.9)
        .setDepth(WORLD_DEPTH.FX_TOP);
      this.tweens.add({
        targets: ring, scale: 1.8, alpha: 0, duration: 240,
        onComplete: () => ring.destroy(),
      });
      if (amount >= 1) {
        this.emitFloatText(x, y - 34, `火盾 -${Math.round(amount)}`, ELEMENT_COLORS.fire, {
          size: 12, life: 0.6, vy: -32,
        });
      }
    });

    // 土行护盾反弹伤害
    this.events.on('earth-shield-reflect', (
      x: number, y: number, dmg: number, playFx = true,
    ) => {
      // 对周围敌人造成反弹伤害
      const allEnemies = this.collectTargets();
      // 口径：护盾反弹属于「其他·派生」（它不是玩家主动打出的法术）。
      // 显式设置 —— 反弹由 Player.takeDamage 触发，可能发生在某段带标签的调用栈里。
      const prevTag = damageStats.setTag('other', 'shield_reflect', '护盾反弹');
      // 无视所有减伤：反弹读作「把吃进去的那一份原样还回去」。
      // 不减伤的话，一发 0.4 倍生命的反弹打妖兽只剩 5%（末端 ×0.12 末法魔化再扣防御），
      // 玩家会看到「反弹数字很大、实际掉血很少」。
      const opts = { ignoreAllReduction: true };
      try {
        for (const e of allEnemies) {
          const dist = Phaser.Math.Distance.Between(x, y, e.x, e.y);
          if (dist < 80) {
            // 神使的 takeDamage 签名少一个 pierceDesolation 参数，单独走一支
            const dead = e instanceof Envoy
              ? e.takeDamage(dmg, false, opts)
              : e.takeDamage(dmg, false, false, opts);
            this.onEnemyHit(e as any, ELEMENT_COLORS.earth, 1.0, 'earth');
            if (dead) this.dispatchDeath(e);
          }
        }
      } finally {
        damageStats.restoreTag(prevTag);
      }
      // 动画有独立冷却（`SHIELD_REFLECT.fxCooldown`，播放权由 Player 判定）。
      // 护盾**全吸收**时玩家不掉血、没有 0.6 秒无敌帧，站进敌群里接触伤害可以逐帧
      // 打上来 —— 每发都放一圈白光，0.2 秒就叠成一片白。伤害必须逐发结算（那是护盾的
      // 价值），能省的只有视觉，所以这里只跳过建对象，不失真。
      if (!playFx) return;
      // 反弹特效
      const ring = this.add.circle(x, y, 80, ELEMENT_COLORS.earth, 0.3)
        .setStrokeStyle(3, COLORS.LIGHTNING, 0.8);
      ring.setDepth(WORLD_DEPTH.FX);
      this.tweens.add({
        targets: ring,
        scale: 1.5,
        alpha: 0,
        duration: 400,
        onComplete: () => ring.destroy(),
      });
    });

    // 生成火焰漩涡
    this.events.on('spawn-fire-vortex', (
      x: number, y: number, range: number, duration: number, dps: number, evolved?: boolean,
      sourceKey?: string | null, sourceLabel?: string | null,
    ) => {
      // range 已包含法宝范围加成，漩涡的作用半径与视觉都按它生成
      const vortex = new FireVortex(this, x, y, duration, dps, 'fire', this.emitParticle, range);
      // 进化标记跟着「这一次施法」走：普攻追加火伤只对进化后生成的漩涡生效
      vortex.evolved = evolved === true;
      // 漩涡的持续伤害记在「火焰漩涡」这个法术名下，身份由火球弹体带过来
      vortex.sourceKey = sourceKey ?? null;
      vortex.sourceLabel = sourceLabel ?? null;
      this.fireVortices.add(vortex);
      // 起手：爆闪 + 冲击环 + 抛射余烬（原先只是一个描边圆硬扩散）
      spawnVortexBurst(this, this.emitParticle, x, y, range, 'fire');
    });

    // 水行漩涡：靛蓝漩涡，对玩家持续伤害 + 牵引（敌方手段）
    this.events.on('spawn-water-vortex', (x: number, y: number, size: number, duration: number, dps: number) => {
      // size 是「直径」：与下面爆闪用的 size * 0.5 对齐，否则视觉直径只有判定圈的一半
      const radius = Math.max(60, size * 0.5);
      const vortex = new FireVortex(this, x, y, duration, dps, 'water', this.emitParticle, radius);
      this.fireVortices.add(vortex);
      // 起手同样是爆闪 + 冰环 + 水沫
      spawnVortexBurst(this, this.emitParticle, x, y, Math.max(40, size * 0.5), 'water');
    });

    // ===== 神之手五行攻击 =====
    // 金：并排4把刀剑枪锤镰（空隙增大，击中禁疗8秒，附带灵石 × 0.15 金行伤害）
    this.events.on('godhand-metal', (x: number, y: number, tx: number, ty: number, dmg: number) => {
      const baseAngle = Phaser.Math.Angle.Between(x, y, tx, ty);
      const speed = 840;
      const gemBonus = this.gemsCollected * 0.15;  // 灵石数 × 0.15 的额外伤害
      for (let i = -1; i <= 2; i++) {  // 4个投射物（原5个）
        const a = baseAngle + i * 0.25;
        const proj = new SpellProjectile(this, x, y, Math.cos(a) * speed, Math.sin(a) * speed, dmg + gemBonus, 'metal', 0, 0);
        (proj as any).fromEnemy = true;
        (proj as any).isBigSword = true;
        (proj as any).applyHealBlock = true;
        (proj as any).healBlockDuration = 8;  // 禁疗8秒（原10-2）
        proj.setHitRadius(20);
        this.spellProjectiles.add(proj);
      }
    });
    // 木：召唤5个绿色精怪追击主角
    // 木：召唤4条木行游龙
    this.events.on('godhand-wood', (x: number, y: number, _tx: number, _ty: number, _dmg: number) => {
      const { hp: dragonHp, damage: dragonDmg } = woodDragonStats(this.elapsed);
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2;
        const sx = x + Math.cos(a) * 80;
        const sy = y + Math.sin(a) * 80;
        const dragon = new WoodDragon(this, sx, sy, dragonHp, dragonDmg, x, y, this.emitParticle);
        dragon.magicDesolation = this.magicDesolation;
        this.woodDragons.push(dragon);
      }
      // 召唤特效
      const ring = this.add.circle(x, y, 10, ELEMENT_COLORS.wood, 0.5).setStrokeStyle(3, COLORS.WHITE, 1);
      ring.setDepth(WORLD_DEPTH.FX);
      this.tweens.add({ targets: ring, scale: 8, alpha: 0, duration: 500, onComplete: () => ring.destroy() });
    });
    // 水：密集冰锥（严重减速）
    this.events.on('godhand-water', (x: number, y: number, tx: number, ty: number, dmg: number) => {
      // 第一波：散弹减速弹幕
      const baseAngle = Phaser.Math.Angle.Between(x, y, tx, ty);
      const speed = 600;  // 速度+50%（原400）
      for (let i = -4; i <= 4; i++) {
        const a = baseAngle + i * 0.06;
        const proj = new SpellProjectile(this, x, y, Math.cos(a) * speed, Math.sin(a) * speed, dmg, 'water', 0, 0);
        (proj as any).fromEnemy = true;
        (proj as any).applySlowOnHit = true;
        (proj as any).slowMul = 0.2;
        (proj as any).slowDuration = 3;
        this.spellProjectiles.add(proj);
      }
      // 第二波：1秒后发射4枚巨大黑色冰晶
      this.time.delayedCall(1000, () => {
        if (!this.godHand || this.godHand.isDead) return;
        let iceCount = 0;
        const fireIce = () => {
          if (iceCount >= 4 || !this.godHand || this.godHand.isDead) return;
          iceCount++;
          const px = this.player.x;
          const py = this.player.y;
          const angle = Phaser.Math.Angle.Between(this.godHand.x, this.godHand.y, px, py);
          const iceSpeed = 1000;
          const proj = new SpellProjectile(this, this.godHand.x, this.godHand.y, Math.cos(angle) * iceSpeed, Math.sin(angle) * iceSpeed, dmg * 0.8, 'water', 0, 0);
          (proj as any).fromEnemy = true;
          (proj as any).isBigIce = true;  // 标记为巨大黑色冰晶
          (proj as any).applySlowOnHit = true;
          (proj as any).slowMul = 0.3;
          (proj as any).slowDuration = 2;
          (proj as any).spawnVortexOnHit = true;  // 击中后生成漩涡
          (proj as any).vortexSize = 250;
          (proj as any).vortexDps = 100 + this.elapsed * 0.1;  // 100+时间*0.1（基础 50 + 额外 50）
          (proj as any).vortexDuration = 3;
          proj.setHitRadius(45);  // 碰撞体45（动画不变）
          this.spellProjectiles.add(proj);
          this.time.delayedCall(250, fireIce);
        };
        fireIce();
      });
    });
    // 火：一圈火焰扩散到半屏后缩回（高额+燃烧5秒）
    this.events.on('godhand-fire', (x: number, y: number, dmg: number) => {
      // 扩散环（固定450距离）
      const ring = this.add.circle(x, y, 10, ELEMENT_COLORS.fire, 0.5)
        .setStrokeStyle(8, COLORS.LIGHTNING, 1);
      ring.setDepth(WORLD_DEPTH.FX);
      const fireRange = 380;  // 火行扩散距离380
      this.tweens.add({
        targets: ring,
        scale: fireRange / 10,
        duration: 800,
        yoyo: true,
        onComplete: () => ring.destroy(),
      });
      // 范围伤害+燃烧
      const dist = Phaser.Math.Distance.Between(x, y, this.player.x, this.player.y);
      if (dist < fireRange) {
        this.player.takeDamage(dmg, { x, y });
        this.player.applyBurn?.(dmg * 0.3, 5);
      }
      this.cameras.main.shake(300, 0.015);
    });
    // 土：6块巨石围绕旋转10秒
    this.events.on('godhand-earth', (x: number, y: number, dmg: number) => {
      if (this.godHand) {
        this.godHand.summonRocks(6, dmg);
      }
    });

    // 巨石结束后变成投射物
    this.events.on('godhand-rock-launch', (x: number, y: number, vx: number, vy: number, dmg: number) => {
      const proj = new SpellProjectile(this, x, y, vx, vy, dmg, 'earth', 0, 0);
      (proj as any).fromEnemy = true;
      (proj as any).isPillar = true;
      // 巨石命中玩家附加 0.5 秒眩晕（复用敌方投射物已有的 applyStun 通道）
      (proj as any).applyStun = true;
      (proj as any).stunDuration = 0.5;
      this.spellProjectiles.add(proj);
    });

    // 玩家受击
    // 注意：护盾恢复也复用本事件（只是为了走一次闪烁），因此受击响应必须按 amount 判定。
    // 受击反击**不在这里**触发 —— 它已经收进 `Player.respondToHit`，因为护盾全吸收
    // 的分支根本走不到这里，而从事件里补又会和掉血路径双触发。
    this.events.on('player-hit', (x: number, y: number, amount?: number, _ox?: number, _oy?: number) => {
      this.cameras.main.shake(80, 0.005);
      this.drawHitFx(x, y, COLORS.DANGER);
      // 护盾恢复等场景也会 emit 本事件但不带伤害值，只有真实掉血才飘红字
      if (amount !== undefined && amount >= 1) {
        this.emitFloatText(
          x + (Math.random() - 0.5) * 10, y - 14,
          `-${Math.round(amount)}`, COLORS.DANGER,
          { size: 15, life: 0.7, vy: -58 },
        );
      }
    });

    // 法术自损（焚血符）：单独一条事件，不复用 player-hit
    // —— 自损既不是「受伤」也不该触发受击反击，混用会让罡气反震靠烧血自我循环。
    this.events.on('player-hp-cost', (x: number, y: number, cost: number) => {
      if (cost < 1) return;
      this.emitFloatText(x, y - 14, `-${Math.round(cost)}`, COLORS.ELEMENT_FIRE,
        { size: 14, life: 0.7, vy: -58 });
    });

    // 玩家死亡
    this.events.on('player-dead', () => {
      this.onPlayerDeath();
    });

    // 氪命爆种（由UI层发出意图，战斗状态变更统一在此处理）
    this.events.on('magnetic-burst', () => {
      this.activateMagneticBurst();
    });

    // 同生共死：最终战的神使血条清零但不死，给一次显式反馈
    this.events.on('envoy-shared-fate', (x: number, y: number) => {
      const ring = this.add.circle(x, y, 18, COLORS.MAGNETIC, 0)
        .setStrokeStyle(3, COLORS.MAGNETIC, 0.9)
        .setDepth(WORLD_DEPTH.FX);
      this.tweens.add({ targets: ring, scale: 4, alpha: 0, duration: 700, onComplete: () => ring.destroy() });
      const label = this.add.text(x, y - 46, '同生共死', {
        fontFamily: 'Microsoft YaHei, sans-serif',
        fontSize: '15px',
        color: COLOR_STR.PURPLE,
        fontStyle: 'bold',
        stroke: '#000',
        strokeThickness: 3,
      }).setOrigin(0.5).setDepth(UI_DEPTH.ANNOUNCE).setAlpha(0);
      this.tweens.add({
        targets: label, alpha: 1, y: y - 62,
        duration: 280, yoyo: true, hold: 480, onComplete: () => label.destroy(),
      });
    });

    // ===== 五行法术事件 =====
    // 金行：发射金剑
    // ===== 本批新增法术（全部走 damageInRadius 统一结算）=====

    // 金·九霄雷引：瞬发落雷，落点直击 + 小范围溅射
    this.events.on('spell-thunder', (
      x: number, y: number, tx: number, ty: number, dmg: number, splash: number, stunDur: number,
    ) => {
      // 雷柱：三层折线从画面上方直落到落点。瞬发意味着"没有弹道可以走位躲开"，
      // 这也是它和庚金剑气（飞行金剑）的定位区分。
      for (let i = 0; i < 3; i++) {
        this.drawLightningArc(
          tx + (Math.random() - 0.5) * 18, ty - 420, tx, ty,
          i === 0 ? COLORS.WHITE : COLORS.ELEMENT_METAL,
          i === 0 ? 1 : 0.65,
          160 + i * 60,
        );
      }
      const flash = this.add.circle(tx, ty, 14, COLORS.WHITE, 0.9).setDepth(WORLD_DEPTH.FX_TOP);
      this.tweens.add({ targets: flash, scale: 2.6, alpha: 0, duration: 220, onComplete: () => flash.destroy() });
      const ring = this.add.circle(tx, ty, 10, COLORS.ELEMENT_METAL, 0)
        .setStrokeStyle(4, COLORS.ELEMENT_METAL, 0.95).setDepth(WORLD_DEPTH.FX);
      this.tweens.add({ targets: ring, scale: splash / 10, alpha: 0, duration: 320, onComplete: () => ring.destroy() });

      // 主目标：落点 70px 内最近的一只吃满伤并麻痹；其余只吃 50% 溅射
      const main = this.nearestTargets(tx, ty, 1, 70)[0] ?? null;
      if (main) {
        const mul = elementMultiplier('metal', (main as any).element ?? 'none');
        const dead = main.takeDamage(dmg * mul);
        this.onEnemyHit(main as any, ELEMENT_COLORS.metal, mul, 'metal');
        (main as any).applySlow?.(0.15, stunDur);
        if (dead) {
          this.dispatchDeath(main);
        }
      }
      this.damageInRadius(tx, ty, splash, dmg * 0.5, 'metal', { exclude: main ? [main] : [] });
      this.damageGodHandIfInRange(tx, ty, splash, dmg * 0.5, 'metal');
      this.shakeSpell(90, 0.004);
    });

    // 木·荆棘缠藤：荆棘破土 + 定身
    this.events.on('spell-vine', (x: number, y: number, dmg: number, range: number, rootDur: number) => {
      // 表现四层：翻土底盘 → 冲击环 → 9 簇带刺藤蔓 → 命中目标脚下一圈缠绕环。
      // 旧版是 10 条等宽折线 + 末端圆点，缩到 165px 半径后读作"地上插了几根绿签子"，
      // 且完全没有"敌人被缠住"的可视证据（定身只在数值上生效）。
      playElementCast(this, this.emitParticle, 'wood', x, y, range * 0.8);
      const burst = spawnThornBurst(this, this.emitParticle, x, y, range, rootDur);

      // 定身：slowMul 直接给 0（速度乘 0），比"减速 99%"更彻底，也更好读
      this.damageInRadius(x, y, range, dmg, 'wood', {
        slow: { mul: 0, duration: rootDur },
        onHit: (e) => {
          // 只有真正被缠住的目标才加环；半径按目标体积给，大小怪都贴合
          const r = (e as unknown as { radius?: number }).radius ?? 14;
          burst.bind(e.x, e.y, Math.max(15, r * 1.5));
        },
      });
      this.damageGodHandIfInRange(x, y, range, dmg, 'wood', {
        slow: { mul: 0, duration: rootDur },
      });
    });

    // 千机飞刃的落地在 `applySpellEffect('volley')` 里（SpellRuntime 统一派发）。
    // 旧的 `spell-shop-metal2` 监听器已随第 0 步审计失去发出方，本轮删除 ——
    // 留着它就是第二份「飞刃怎么瞄」的实现，迟早与本轮改的分配规则打架。

    this.events.on('spell-metal', (x: number, y: number, vx: number, vy: number, dmg: number, poisonDps: number, poisonDur: number) => {
      const proj = new SpellProjectile(this, x, y, vx, vy, dmg, 'metal', poisonDps, poisonDur);
      this.spellProjectiles.add(proj);
      // 起手：爆闪 + 金属锐片。投射型法术只用 muzzle 档位，
      // 避免大光环盖住弹体本身的剑光。
      playElementCast(this, this.emitParticle, 'metal', x, y, 70, 'muzzle');
    });

    // 木行：回血光环 + 治疗数字
    this.events.on('spell-wood', (x: number, y: number, healAmount?: number) => {
      // 施放特效：符文阵 + 双层冲击环 + 上升的叶片光点。
      // 半径取 96：比治疗数字略大，形成一圈"生机扩散"的包裹感。
      playElementCast(this, this.emitParticle, 'wood', x, y, 96);
      // 治疗数字
      const txt = this.add.text(x, y - 30, `+${Math.round(healAmount ?? 30)}`, {
        fontFamily: 'Microsoft YaHei, sans-serif',
        fontSize: '16px',
        color: '#66bb6a',
        fontStyle: 'bold',
        stroke: '#000',
        strokeThickness: 3,
      }).setOrigin(0.5).setDepth(WORLD_DEPTH.FX_OVERLAY);
      this.tweens.add({
        targets: txt,
        y: y - 50,
        alpha: 0,
        duration: 800,
        onComplete: () => txt.destroy(),
      });
    });

    // 水行：寒流范围（减速 + 削防）
    this.events.on('spell-water', (x: number, y: number, range: number, slowMul: number, duration: number, dmg: number) => {
      // 施放特效：符文阵 + 双层冲击环 + 水珠外溅后内收。
      // 原实现是 scale 1 → 1.2 的单圈圆环（几乎看不出扩散）+ 12 个等距圆点，
      // 读不出"寒流扩散"的形态；半径直接用实际作用范围，让视觉与判定一致。
      playElementCast(this, this.emitParticle, 'water', x, y, range);
      // 对范围内所有敌人施加减速 + 水行伤害
      const allTargets = this.collectTargets();
      if (this.godHand) allTargets.push(this.godHand as any);
      allTargets.push(...this.woodDragons as any[]);
      for (const e of allTargets) {
        const dist = Phaser.Math.Distance.Between(x, y, e.x, e.y);
        if (dist < range) {
          if (typeof (e as any).applySlow === 'function') (e as any).applySlow(slowMul, duration);
          const mul = elementMultiplier('water', e.element);
          if (e instanceof Envoy) e.setAttackElement('water');
          const dead = e.takeDamage(dmg * mul);
          this.onEnemyHit(e as any, ELEMENT_COLORS.water, mul, 'water');
          // 生锈debuff：降低5点防御，持续10秒，可叠加10次
          const def = (e as any).defense;
          if (def) {
            if ((e as any).rustStacks === undefined) {
              (e as any).rustStacks = 0;
              (e as any).rustBaseDefense = def.defense;
            }
            if ((e as any).rustStacks < 10) {
              (e as any).rustStacks++;
              def.defense = Math.max(0, (e as any).rustBaseDefense - (e as any).rustStacks * 4);
            }
            (e as any).rustTimer = 10;  // 刷新持续时间
          }
          if (dead) {
            this.dispatchDeath(e);
          }
        }
      }
    });

    // 火行：范围爆炸 + 击退
    this.events.on('spell-fire', (x: number, y: number, range: number, dmg: number, knockbackForce: number) => {
      // 施放特效：符文阵 + 双层冲击环 + 上飘的余烬。
      // 原实现是"从 10px 放大到 range"的单圈（放大图片，描边会一起变粗），
      // 加上随机撒布的圆点；现改为按实际半径绘制、靠 scale 0.55→1 模拟扩散。
      playElementCast(this, this.emitParticle, 'fire', x, y, range);
      // 范围伤害 + 击退（对所有敌人）
      const allTargets = this.collectTargets();
      allTargets.push(...this.woodDragons as any[]);
      for (const e of allTargets) {
        const dist = Phaser.Math.Distance.Between(x, y, e.x, e.y);
        if (dist < range) {
          const mul = elementMultiplier('fire', e.element);
          if (e instanceof Envoy) e.setAttackElement('fire');
          const dead = e.takeDamage(dmg * mul);
          // 击退
          const angle = Phaser.Math.Angle.Between(x, y, e.x, e.y);
          if (typeof (e as any).applyKnockback === 'function') {
            (e as any).applyKnockback(Math.cos(angle) * knockbackForce, Math.sin(angle) * knockbackForce);
          }
          this.onEnemyHit(e as any, ELEMENT_COLORS.fire, mul, 'fire');
          if (dead) {
            this.dispatchDeath(e);
          }
        }
      }
      this.shakeSpell(150, 0.01);
    });

    // 土行：生成土墙
    this.events.on('spell-earth', (x: number, y: number, range: number, duration: number, dmg: number, blockCharges?: number) => {
      const charges = blockCharges ?? 1;
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        const wx = x + Math.cos(a) * range;
        const wy = y + Math.sin(a) * range;
        const wall = new EarthWall(this, wx, wy, duration, charges, dmg, this.emitParticle);
        this.earthWalls.add(wall);
        // 生成时对附近敌人造成土行伤害
        // 遍历快照：命中致死会 destroy 并从组里移除（见 snapshotOf 注释）
        for (const e of this.snapshotOf(this.enemies.getChildren() as Enemy[])) {
          const dist = Phaser.Math.Distance.Between(wx, wy, e.x, e.y);
          if (dist < 40) {
            const mul = elementMultiplier('earth', e.element);
            const dead = e.takeDamage(dmg * mul);
            this.onEnemyHit(e, ELEMENT_COLORS.earth, mul, 'earth');
            if (dead) this.onEnemyDeath(e);
          }
        }
      }
      // 落地特效：符文阵 + 尘浪。原先只有一个几乎不动的淡环，
      // 与"八面土墙拔地而起"的力度不匹配。
      playElementCast(this, this.emitParticle, 'earth', x, y, range);
    });
  }

  /**
   * 引雷印专属爆炸特效。
   *
   * 不再复用 `drawHitFx`（那是每发弹体命中都有的通用火花，只换颜色分不出来）。
   * 这里画「青雷贯心」：中心亮芯 + 6 道放射状折线电弧 + 双层冲击环，
   * 用一个 Graphics 一次性绘制、淡出后销毁，视觉上和所有普通命中都不同。
   */
  private drawThunderBurst(x: number, y: number, radius: number): void {
    this.thunder.drawThunderBurst(x, y, radius);
  }

  /** 绘制雷电弧光（短暂特效） */
  private drawLightningArc(x1: number, y1: number, x2: number, y2: number, color: number, alpha: number, duration: number): void {
    this.fx.drawLightningArc(x1, y1, x2, y2, color, alpha, duration);
  }

  /** 受击粒子 */
  /**
   * 命中火花。
   * 原先每次命中新建 6 个 Circle + 6 个 tween，命中频繁时（磁场/多法术/群怪）
   * 每秒会产生上百个 GameObject 与 tween，是主要的 GC 与渲染压力来源。
   * 现改为：单个烘焙纹理 + Image 对象池 + 手工推进，运行期零分配。
   */
  private drawHitFx(x: number, y: number, color: number): void {
    this.fx.drawHitFx(x, y, color);
  }

  /** 取命中火花的粒子纹理（首次烘焙） */
  private hitFxTexture(): string {
    return this.fx.hitFxTexture();
  }

  /** 取一个粒子 Image：优先复用池中对象，池空才新建 */
  /**
   * 从池中取一个粒子。
   * @param life   存活时间（秒）。死亡爆裂比命中火花停留更久，需要逐次指定
   * @param scale  初始缩放倍率（基础纹理半径 3px，原各特效半径 3~9px）
   * @param grow   true = 由小放大（拾取脉冲），false = 由大缩小（火花 / 爆裂）
   */
  private emitHitParticle(
    x: number, y: number, vx: number, vy: number, color: number,
    life: number = HIT_FX_LIFE, scale = 1, grow = false, alphaMul = 1,
  ): void {
    this.fx.emitHitParticle(x, y, vx, vy, color, life, scale, grow, alphaMul);
  }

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
  private snapshotOf<T>(list: T[]): T[] {
    return this.combat.snapshotOf(list);
  }

  /** 填充投射物缓冲（每帧调用一次） */
  private refillProjBuf(): void {
    const buf = this.projBuf;
    buf.length = 0;
    const projs = this.projectiles.getChildren() as Projectile[];
    for (let i = 0; i < projs.length; i++) buf.push(projs[i]);
    const spells = this.spellProjectiles.getChildren() as SpellProjectile[];
    for (let i = 0; i < spells.length; i++) buf.push(spells[i]);
  }

  /** 每帧推进命中火花，到期的回收进池（原地压缩，避免每帧分配数组） */
  private updateHitParticles(dt: number): void {
    this.fx.updateHitParticles(dt);
  }

  /**
   * 发射一条飘字。
   *
   * 设计取舍：
   *   - 只用 Text 池，不每帧新建（否则高频命中时 GC 抖动明显）；
   *   - 弹出用「快起慢落」的缩放曲线（0.7 → 1.15 → 1.0），比线性放大更像打击反馈；
   *   - 透明度只在生命周期最后 40% 衰减，保证数字「看得清」的停留时间。
   */
  /**
   * 玩家法术专用震屏：统一乘 SPELL_SHAKE_MUL。
   * 新增自动法术时请走这里，不要再直接调 cameras.main.shake —— 否则会漏掉衰减。
   */
  private shakeSpell(durationMs: number, intensity: number): void {
    this.fx.shakeSpell(durationMs, intensity);
  }

  private emitFloatText(
    x: number, y: number, content: string, color: number,
    opts: { size?: number; life?: number; vy?: number; drift?: number } = {},
  ): void {
    this.fx.emitFloatText(x, y, content, color, opts);
  }

  /**
   * 回血飘字。
   *
   * 三态处理，避免「特效放了、数字却不见」的困惑：
   *   - 实际回血 ≥ 1 → 绿色 `+N`；
   *   - 禁疗中       → 灰色「禁疗」（法术确实发动了，但生效被拦）；
   *   - 满血 / 无视  → 什么都不飘（本就没发生回血，不必打扰）。
   *
   * @param big 大型回复（法宝触发）用更大的字号与更长的停留时间
   */
  private showHealFloat(x: number, y: number, amount: number, big = false): void {
    if (amount >= 1) {
      this.emitFloatText(x, y - (big ? 36 : 26), `+${Math.round(amount)}`, HEAL_TEXT_COLOR, {
        size: big ? 19 : 13,
        life: big ? 1.05 : 0.72,
        vy: big ? -64 : -46,
      });
      return;
    }
    if (this.player.healBlockTimer > 0) {
      this.emitFloatText(x, y - 26, '禁疗', 0x9e9e9e, { size: 13, life: 0.85, vy: -38 });
    }
  }

  /** 回血光效：脚下两圈绿涟漪 + 一圈上升光尘，让飘字有视觉来源 */
  private playHealBurst(x: number, y: number): void {
    for (let i = 0; i < 2; i++) {
      const halo = this.add.circle(x, y, 16, 0x000000, 0)
        .setStrokeStyle(i === 0 ? 3 : 2, i === 0 ? 0x9ccc65 : 0xdcedc8, i === 0 ? 0.9 : 0.6)
        .setDepth(WORLD_DEPTH.FX_LOW);
      this.tweens.add({
        targets: halo,
        scale: 2.3 + i * 0.7,
        alpha: 0,
        delay: i * 90,
        duration: 480,
        ease: 'Cubic.easeOut',
        onComplete: () => halo.destroy(),
      });
    }
    for (let i = 0; i < 10; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = 5 + Math.random() * 15;
      this.emitParticle(
        x + Math.cos(a) * r, y + Math.sin(a) * r,
        (Math.random() - 0.5) * 42, -58 - Math.random() * 70,
        i % 3 === 0 ? 0xdcedc8 : 0x9ccc65,
        0.5 + Math.random() * 0.4, 1.05, false, 0.8,
      );
    }
  }

  /** 每帧推进飘字，到期回收进池（原地压缩，不分配数组） */
  private updateFloatTexts(dt: number): void {
    this.fx.updateFloatTexts(dt);
  }

  /**
   * 冰面：收一块新冰面，超出上限时淘汰最老的一块（实现见 systems/SpellEffectSystem.ts）。
   */
  private pushFrostPatch(patch: FrostPatch): void {
    this.spellEffects.pushFrostPatch(patch);
  }

  /**
   * 世界效果落地（唯一入口，实现见 systems/SpellEffectSystem.ts）。
   *
   * 审计后：法术分发只发生在 `SpellRuntime.planSpell`（按 type）；
   * 这里不再读取 `spell.id`，只按 effect.kind 调用实体 API。
   * 竞技场用同一套 effect 语义，落地到它自己的实体。
   */
  private applySpellEffects(effects: WorldSpellEffect[]): void {
    this.spellEffects.applySpellEffects(effects);
  }

  private emitStorm(x: number, y: number, range: number, dmg: number): void {
    this.spellEffects.emitStorm(x, y, range, dmg);
  }

  /** 取以 (x,y) 为心、radius 内最近的 count 个可攻击目标（委托 CombatResolver） */
  private nearestTargets(x: number, y: number, count: number, radius: number): SpiritTarget[] {
    return this.combat.nearestTargets(x, y, count, radius);
  }

  private countEnemiesInRadius(x: number, y: number, radius: number): number {
    return this.combat.countEnemiesInRadius(x, y, radius);
  }

  private damageInRadius(
    x: number, y: number, radius: number,
    damage: number, element: Element,
    opts: {
      /** 击退速度（像素/秒，方向由圆心向外） */
      knockback?: number;
      /** 施加减速（mul=0 即完全定身） */
      slow?: { mul: number; duration: number };
      /** 施加锈蚀削防（水行），层数与数值见 applyRust */
      rust?: boolean;
      /** 已单独结算过的目标，避免二次入伤 */
      exclude?: SpiritTarget[];
      onHit?: (e: SpiritTarget) => void;
      /** 本次结算造成的击杀（供「按击杀回血」这类效果使用） */
      onKill?: () => void;
      /** 每个目标**实际**承受的伤害（已过防御 / 减伤 / 护盾） */
      onDamage?: (e: SpiritTarget, dealt: number) => void;
      /** 主伤害结算后、判定死亡前的额外结算（罡气反震进化） */
      afterDamage?: (e: SpiritTarget) => boolean;
      /** 主伤害结算后的额外伤害数值（残影寒潭进化） */
      bonusDamage?: (e: SpiritTarget, hpBefore: number) => number;
    } = {},
  ): number {
    return this.spellEffects.damageInRadius(x, y, radius, damage, element, opts);
  }

  /** 神之手单独吃一发范围伤害（它不在 SpiritTarget 联合里，也不吃击退/减速） */
  private damageGodHandIfInRange(
    x: number, y: number, radius: number, damage: number, element: Element,
    opts: {
      slow?: { mul: number; duration: number };
      bonusDamage?: (e: unknown, hpBefore: number) => number;
    } = {},
  ): number {
    return this.spellEffects.damageGodHandIfInRange(x, y, radius, damage, element, opts);
  }

  /** 木行游龙：不在 SpiritTarget 联合里，范围法术需要单独结算一次（返回实际伤害总和） */
  private damageWoodDragons(
    x: number, y: number, radius: number, damage: number, element: Element,
    opts: {
      slow?: { mul: number; duration: number }; knockback?: number;
      bonusDamage?: (e: unknown, hpBefore: number) => number;
    } = {},
  ): number {
    return this.spellEffects.damageWoodDragons(x, y, radius, damage, element, opts);
  }

  /** 扇形范围伤害（杀伐之斧）：实现见 systems/SpellEffectSystem.ts */
  private damageCone(
    x: number, y: number, angle: number, halfAngle: number, radius: number,
    damage: number, element: Element, evolved = false,
    sourceKey?: string, sourceLabel?: string,
  ): void {
    this.spellEffects.damageCone(x, y, angle, halfAngle, radius, damage, element, evolved, sourceKey, sourceLabel);
  }

  /** 定向矩形范围伤害（罡气反震的掌路）：实现见 systems/SpellEffectSystem.ts */
  private damageInRect(
    x: number, y: number, angle: number, length: number, width: number,
    damage: number, element: Element,
    opts: {
      slow?: { mul: number; duration: number };
      afterDamage?: (e: SpiritTarget) => boolean;
    } = {},
  ): number {
    return this.spellEffects.damageInRect(x, y, angle, length, width, damage, element, opts);
  }

  /** 回旋炎波 · 撞击点的土行余波（实现见 systems/SpellEffectSystem.ts） */
  private bounceEarthBurst(p: SpellProjectile, collisionDamage: number): void {
    this.spellEffects.bounceEarthBurst(p, collisionDamage);
  }

  /** 水行削防（锈蚀）：命中叠 1 层、上限 10 层，每层 -4 防御，持续 10 秒 */
  private applyRust(e: SpiritTarget): void {
    this.spellEffects.applyRust(e);
  }

  /** 火焰漩涡 · 进化：普攻命中漩涡内敌人时追加一次火行伤害 */
  private applyVortexBasicBonus(e: SpiritTarget): void {
    this.spellEffects.applyVortexBasicBonus(e);
  }

  /** 「已处于定身状态」的唯一判定（减速倍率 ≤0.02） */
  private isRooted(e: { slowMul?: number }): boolean {
    return this.spellEffects.isRooted(e);
  }

  /** 老雷是否站在自己（进化后）的草根汲取领域里 —— 决定投射物闪避是否生效 */
  private playerInEvolvedDrain(): boolean {
    return this.spellEffects.playerInEvolvedDrain();
  }

  /** 进化（草根汲取）：站在自己的领域里每秒回血（实现见 systems/SpellEffectSystem.ts） */
  private tickEvolvedDrainRegen(dt: number): void {
    this.spellEffects.tickEvolvedDrainRegen(dt);
  }

  /** 给玩家挂 debuff 的唯一入口：魔免只挡「新施加」，不清已有的 */
  private applyPlayerDebuff(p: Player, type: DebuffType, duration: number): void {
    this.spellEffects.applyPlayerDebuff(p, type, duration);
  }

  /** 沧溟引潮：站在自己的场里周期性驱散一层 debuff */
  private updatePullFieldDispel(dt: number): void {
    this.spellEffects.updatePullFieldDispel(dt);
  }

  /** 冰面融化：在原位结算一次霜爆伤害（实现见 systems/SpellEffectSystem.ts） */
  private meltFrostPatch(p: FrostPatch): void {
    this.spellEffects.meltFrostPatch(p);
  }

  /**
   * 收集四类可伤害目标：妖兽 → 弟子 → 老祖 → 神使（GameScene 拆分第 3 步）。
   *
   * 每次返回**新数组**，调用方可以直接 push 神之手 / 木行游龙，也可以再走 snapshotOf。
   * 顺序与原先各处手写的列表一致，最近目标的并列判定不受影响。
   * 不含神之手与木行游龙：它们的减伤 / 不屈规则不同，需要的地方各自显式追加。
   */
  private collectTargets(): SpiritTarget[] {
    return this.combat.collectTargets();
  }

  /**
   * 按目标类型分派死亡结算（GameScene 拆分第 3 步）。
   *
   * 原先多处各手写一份 `instanceof Enemy / Disciple / Ancestor / Envoy` 四连分支，
   * 新增敌种时必须逐处补齐，漏一处就是「击杀不计数 / 不掉落」。现在统一收在这里。
   * 神之手不走这里：它自带不屈与死亡接管（见 onGodHandDeath）。
   */
  private dispatchDeath(e: unknown): void {
    if (e instanceof Enemy) this.onEnemyDeath(e);
    else if (e instanceof Disciple) this.onDiscipleDeath(e);
    else if (e instanceof Ancestor) this.onAncestorDeath(e);
    else if (e instanceof Envoy) this.onEnvoyDeath();
  }

  private onEnemyHit(e: MarkTarget, color: number = COLORS.LIGHTNING, mul = 1.0, element?: Element): void {
    this.drawHitFx(e.x, e.y, color);

    /**
     * 伤害飘字。
     * 数值取实体 takeDamage 记录的 lastHitDamage（已过防御/减伤），
     * 而非回调参数里的面板值——否则「护盾全挡」「同属性吸收」时会飘出假数字。
     * 同一目标 90ms 内只飘一次：高频多段伤害只保留代表值，避免数字刷屏盖住本体。
     */
    const dealt = (e as unknown as { lastHitDamage?: number }).lastHitDamage ?? 0;
    const now = this.time.now;
    const carrier = e as unknown as { _floatAt?: number };
    const lastAt = carrier._floatAt ?? -1e9;
    if (dealt >= 1 && now - lastAt >= FLOAT_TEXT_GAP * 1000) {
      carrier._floatAt = now;
      const crit = mul >= 2.0;
      this.emitFloatText(
        e.x + (Math.random() - 0.5) * 14, e.y - 18,
        `${Math.round(dealt)}`,
        crit ? COLORS.TEXT_GOLD : COLORS.WHITE,
        { size: crit ? 17 : 13, life: crit ? 0.72 : 0.6, vy: crit ? -62 : -50 },
      );
      if (crit) {
        // 相克提示与伤害数字错开高度；金色读作「奖励」，比原来的红色警告更贴合克制语义
        this.emitFloatText(e.x, e.y - 40, '克制!', COLORS.LIGHTNING, {
          size: 15, life: 0.78, vy: -34,
        });
      }
    }

    // 命中触发：法术声明 onHit 时在此唤起（内置冷却见 SpellRuntime）
    this.player?.notifySpellTrigger('onHit', { x: e.x, y: e.y });

    // 命中印记（五行反应 / 引雷印）。
    // 只有显式标注了攻击五行的命中才挂印记 —— 雷劫、法宝特效这类「无属性」伤害
    // 不该参与五行反应，否则它们会免费帮玩家凑组合，构筑决策就没了。
    // 五行反应仍只挂妖兽；引雷印对所有敌人生效。
    if (element) {
      if (e instanceof Enemy) this.applyHitMarks(e, element);
      else this.applyThunderMark(e, element);
    }
  }

  /**
   * 命中印记：挂本次元素 → 判定五行反应 → 叠引雷印。
   *
   * 这是**唯一的施加点**。所有玩家对妖兽的伤害最终都会经过 `onEnemyHit`，
   * 所以不需要在 17 个法术事件里各写一遍 —— 那正是第 0 步审计要消灭的病根。
   */
  private applyHitMarks(e: Enemy, element: Element): void {
    if (element === 'none') return;
    const host = e as unknown as { marks?: MarkState };
    if (!host.marks) return;

    const reaction = applyElementMark(host.marks, element);
    if (reaction) this.resolveReaction(e, reaction);

    // 引雷印：玩家持有该常驻法术时，任意命中都会叠一层。
    // 法术叠层同样不刷新引信 —— 火焰漩涡这类每秒 tick 的高频伤害
    // 否则会把倒计时永久推回满值，让层数永远等不到引爆。
    const thunder = this.player?.getThunderMarkSpell();
    if (thunder) addThunderMark(host.marks, 1, undefined, this.thunderStackCap(thunder), false);
  }

  /**
   * 只挂引雷印，不做五行反应。
   * 精英 / 神使 / 神之手 / 游龙不属于「妖兽」，没有五行印记语义，
   * 但引雷印必须对它们生效 —— 否则这个法术在 BOSS 战里等于不存在。
   */
  private applyThunderMark(target: MarkTarget, element: Element): void {
    this.thunder.applyThunderMark(target, element);
  }

  /**
   * 引雷印的层数上限：进化后 5 → 12。
   * 上限属于「玩家持有的那个法术」，不属于印记本身 —— 所以由施加点算好再传给
   * `addThunderMark`，`MarkSystem` 不反向依赖 `SpellDef`。
   */
  private thunderStackCap(spell: { evolved?: boolean }): number {
    return this.thunder.thunderStackCap(spell);
  }

  /**
   * 进化（引雷印）：老雷的**普通攻击**也叠一层引雷。
   *
   * 普通攻击没有五行，所以它不走 `applyHitMarks`（那里第一行就 `element === 'none'`
   * 返回）—— 印记系统是「五行命中」的产物，而这是升格后的特权。
   * 对妖兽 / 弟子 / 老祖 / 神使 / 神之手 / 游龙都生效；
   * 五行反应仍只对妖兽判定。
   */
  private applyBasicAttackThunderMark(e: MarkTarget): void {
    this.thunder.applyBasicAttackThunderMark(e);
  }

  /**
   * 千机飞刃（进化）：这一发无视防御与五行减伤。
   * 返回 `undefined` 时目标走原来的全额减免路径 —— 普通弹体零额外开销，
   * 也不需要每个 takeDamage 内部认识「法术进化」这件事。
   */
  private pierceOpts(
    p: SpellProjectile,
  ): { ignoreDefense: boolean; ignoreElementReduction: boolean } | undefined {
    if (!p.pierceDefense) return undefined;
    return { ignoreDefense: true, ignoreElementReduction: true };
  }

  /**
   * 五行反应落地。
   *
   * 两条硬规则：
   *   1. **不吃五行相克**：`damage` 直接用倍率乘玩家基础伤害，不再乘
   *      `elementMultiplier`。反应是独立乘区，否则「水打火 ×2.0」再叠反应倍率会失控。
   *   2. **不二次挂印记**：结算走 `takeDamage` + 不带 element 的 `onEnemyHit`，
   *      否则反应会连锁出新的反应，一次命中能炸满屏。
   */
  private resolveReaction(target: Enemy, def: ReactionDef): void {
    const base = this.player?.stats.damage ?? 20;
    const damage = base * def.damageMul;
    const color = ELEMENT_COLORS[def.element] ?? COLORS.LIGHTNING;
    const cx = target.x;
    const cy = target.y;

    // 受影响的目标：radius=0 只打本体；chainTargets 有值时按距离取最近的若干个「其他」目标，
    // 否则半径内全部命中。
    const others: Enemy[] = [];
    if (def.radius > 0) {
      for (const e of this.snapshotOf(this.enemies.getChildren() as Enemy[])) {
        if (!e.active || e.isDead || e === target) continue;
        if (Phaser.Math.Distance.Between(cx, cy, e.x, e.y) > def.radius) continue;
        others.push(e);
      }
    }
    let picked: Enemy[];
    if (def.chainTargets !== undefined) {
      picked = others
        .sort((a, b) =>
          Phaser.Math.Distance.Between(cx, cy, a.x, a.y) -
          Phaser.Math.Distance.Between(cx, cy, b.x, b.y))
        .slice(0, def.chainTargets);
    } else {
      picked = others;
    }

    // 五行反应是「命中派生」的独立乘区，归「其他·派生」并单列一项（阶段 6 口径）。
    // 即使触发它的是一发法宝飞剑，反应也不挂在法宝名下 —— 它既不是法宝特效本身，
    // 也不属于某一个具体法术（普攻、法术、法宝都可能触发），单列最透明。
    // 整段一次 set/restore，不在逐目标循环内设标签。
    const prevTag = damageStats.setTag('other', 'reaction', '五行反应');
    try {
      for (const v of [target, ...picked]) {
        if (!v.active || v.isDead) continue;
        let dead = false;
        if (damage > 0) {
          dead = v.takeDamage(damage);
          this.onEnemyHit(v, color, 1.0);
        }
        if (def.rootDuration !== undefined) v.applySlow(0, def.rootDuration);
        else if (def.slow) v.applySlow(def.slow.mul, def.slow.duration);
        if (def.knockback) {
          const a = Phaser.Math.Angle.Between(cx, cy, v.x, v.y);
          v.applyKnockback(Math.cos(a) * def.knockback, Math.sin(a) * def.knockback);
        }
        if (def.burnRatio) v.applyPoison(v.maxHp * def.burnRatio, def.burnDuration ?? 3);
        if (def.rust) this.applyRust(v);
        if (dead) this.onEnemyDeath(v);
      }
    } finally {
      damageStats.restoreTag(prevTag);
    }

    this.emitFloatText(cx, cy - 40, def.name, color, { size: 14, life: 0.9, vy: -38 });
    playElementCast(this, this.emitParticle, def.element, cx, cy, Math.max(56, def.radius));
  }

  /**
   * 消费引雷印引爆（每帧由敌人更新循环调用）。
   *
   * 引爆作用于「本体 + 一个邻近目标」：本体按层数吃伤害，邻近目标只被**传导 1 层**
   * 引雷印（1.4 s 后再炸）。传导而不是直接结算，是为了让连锁有节奏地铺开，
   * 而不是一次命中同时炸掉一整片。目标身上已有印记时同样接收（叠加一层并刷新计时）。
   */
  private consumeThunderMark(e: MarkTarget): void {
    this.thunder.consumeThunderMark(e);
  }

  /**
   * 引雷印 · 死亡引爆（方案 A）。
   *
   * 目标带着未引爆的层数死去时，层数不会随实体销毁蒸发，而是以死亡点为心
   * 兑现成一次范围伤害。这解决的是「引信 1.4 秒 > 杂兵平均寿命」导致层数永远
   * 攒不满的结构性问题 —— 现在杂兵潮也能兑现层数，不必等非死不可的 BOSS。
   *
   * 连锁封顶：本次范围伤害造成的击杀**不再触发第二次死亡引爆**（闸门），
   * 但仍会照常传导层数给邻近目标，让雷链继续以 1.4 秒节奏铺开。
   */
  private detonateThunderOnDeath(e: MarkTarget): void {
    this.thunder.detonateThunderOnDeath(e);
  }

  /**
   * 普攻电弧的落点伤害。
   *
   * 「老雷 → 目标」那道闪电（player-attack-fx）原本只是纯表现，玩家普遍把它当成雷链。
   * 现在它在**开火瞬间**真的结算一次伤害：落在目标当时的坐标上，只打最近的一只。
   * 与随后飞出的雷弹是两段独立伤害（雷弹还要飞一段才命中），所以手感是
   * 「先电一下，再吃一发弹」。
   */
  private applyArcDamage(tx: number, ty: number, dmg: number): void {
    if (dmg <= 0) return;

    // 用对象持有结果：目标是在闭包里选出来的，直接 let 变量会被 TS 收窄成 null
    const picked: { target: SpiritTarget | GodHand | null } = { target: null };
    let bestD = ARC_HIT_RADIUS * ARC_HIT_RADIUS;

    const consider = (list: Phaser.GameObjects.GameObject[]): void => {
      for (const obj of list) {
        const t = obj as unknown as { x: number; y: number; active: boolean };
        if (!t.active) continue;
        const dx = t.x - tx;
        const dy = t.y - ty;
        const d2 = dx * dx + dy * dy;
        if (d2 < bestD) {
          bestD = d2;
          picked.target = obj as unknown as SpiritTarget;
        }
      }
    };
    consider(this.enemies.getChildren());
    consider(this.disciples.getChildren());
    consider(this.ancestors.getChildren());
    consider(this.envoys.getChildren());
    if (this.godHand && this.godHand.active) {
      const dx = this.godHand.x - tx;
      const dy = this.godHand.y - ty;
      const d2 = dx * dx + dy * dy;
      if (d2 < bestD) {
        bestD = d2;
        picked.target = this.godHand;
      }
    }
    if (!picked.target) return;

    const target = picked.target;
    // 口径：开火电弧属于普通攻击（方案 3.3）。显式设置 —— 它由 Player 在
    // `player-attack-fx` 里 emit，而那次 emit 可能发生在某段带标签的调用栈内。
    const prevTag = damageStats.setTag('basic', 'arc', '开火电弧');
    try {
      // 神之手自带不屈与减伤，死亡由它自己接管，这里不接死亡回调（与其它伤害点一致）
      if (target instanceof GodHand) {
        target.takeDamage(dmg);
        return;
      }
      const dead = target.takeDamage(dmg);
      this.onEnemyHit(target as unknown as Enemy, COLORS.LIGHTNING);
      if (!dead) return;
      this.dispatchDeath(target);
    } finally {
      damageStats.restoreTag(prevTag);
    }
  }

  /**
   * 化镜为刃的落地：尝试把一发敌方弹体偏转回敌方。
   *
   * 两个入口共用这一处（玩家被打中 / 土墙拦下弹体），保证「偏转」只有一种手感：
   *   - 玩家被弹体命中 → **本次伤害照吃**，之后弹体反向飞回（偏转不免疫伤害）
   *   - 土墙拦截弹体 → 墙照常消耗一次抵挡次数，但弹体不是消失而是被弹回去
   *
   * 弹体类型不支持偏转时（石柱 / 火球 / 冰晶）返回 false，调用方继续走原有逻辑。
   */
  private tryDeflectProjectile(p: SpellProjectile, pl: Player): boolean {
    // 先判断能否偏转，再消费冷却 —— 否则一发石柱会把这次机会白白吃掉。
    // peek 在消费之前取：消费之后冷却已写回，就查不到「这一发是哪个形态」了。
    const spell = pl.peekDeflectSpell();
    if (!p.canDeflect()) return false;
    const damage = pl.consumeDeflectCharge();
    if (damage === null) return false;
    if (!p.deflect(damage)) return false;
    // 偏转后的本体记在「化镜为刃」名下：身份从发起偏转的法术取，
    // 不在场景里写死 id（法术 id 的单一来源在 UpgradeSystem）。
    // 敌方弹体自己不带 key，若在这里不重写，这一发会落进「未分类」。
    p.sourceTag = 'spell';
    p.sourceKey = spell?.id ?? null;
    p.sourceLabel = spell?.name ?? null;
    // 进化：反弹的飞剑一分为三（本体居中 + 两侧并排）
    if (spell?.evolved) this.spawnMirrorShards(p, damage, spell.id, spell.name);
    // 偏转反馈：土黄色冲击环 + 弹体被「推」回去的方向感
    const fx = this.add.circle(p.x, p.y, 8, COLORS.ELEMENT_EARTH, 0)
      .setStrokeStyle(3, COLORS.ELEMENT_EARTH, 0.95)
      .setDepth(WORLD_DEPTH.FX_TOP);
    this.tweens.add({
      targets: fx, scale: 3.2, alpha: 0, duration: 260,
      onComplete: () => fx.destroy(),
    });
    playElementCast(this, this.emitParticle, 'earth', p.x, p.y, 60, 'muzzle');
    return true;
  }

  /**
   * 化镜为刃（进化）：把偏转出的飞剑补成**并排三把**。
   *
   * 本体已经在 `deflect()` 里飞回去了，这里只在它两侧各加一把「同速同伤」的
   * 平行飞剑 —— 所以计数是 `evolvedBladeCount - 1`，不是三把全新建。
   * 偏移沿**垂直于飞行方向**取：并排读起来是「镜面裂成三道」，
   * 沿飞行方向错开就会读成「一发接一发」，反而像射速变快。
   *
   * 生成的是普通玩家弹体（`fromEnemy = false`，空 hitSet），
   * 因此它们和偏转本体一样能吃到五行相克、穿透与暴击判定。
   */
  private spawnMirrorShards(
    src: SpellProjectile, damage: number,
    sourceKey: string | null, sourceLabel: string | null,
  ): void {
    const body = src.body as Phaser.Physics.Arcade.Body | null;
    const vx = body?.velocity.x ?? 0;
    const vy = body?.velocity.y ?? 0;
    const speed = Math.hypot(vx, vy);
    if (speed < 1) return;
    const nx = -vy / speed;
    const ny = vx / speed;
    const gap = MIRROR_BLADE.evolvedBladeGap;
    const extra = Math.max(0, MIRROR_BLADE.evolvedBladeCount - 1);
    for (let i = 0; i < extra; i++) {
      // 2 把时取 ±1；将来若改成 4 把则自动摊成 -1.5 / -0.5 / +0.5 / +1.5
      const off = (i - (extra - 1) / 2) * gap * 2;
      const shard = new SpellProjectile(
        this, src.x + nx * off, src.y + ny * off,
        vx, vy, damage, src.element, 0, 0,
      );
      // 分剑与本体同属「化镜为刃」，身份由调用方传下来
      shard.sourceKey = sourceKey;
      shard.sourceLabel = sourceLabel;
      shard.setHitRadius(14);
      this.spellProjectiles.add(shard);
    }
  }

  /**
   * 土墙接触伤害：对贴着墙的敌人结算一次「本法术面板伤害」。
   * 只打被墙真正拦住的三个组（妖兽 / 弟子 / 神使），与 collider 接线保持一致。
   */
  private dealEarthWallDamage(w: EarthWall): void {
    // 土墙是法术生成的持续实体，接触伤害在 update 循环里结算 —— 不在 spell-effects
    // 的同步栈内，因此在这里恢复 `spell`。整段一次 set/restore，不在逐目标循环内设标签。
    const prevTag = damageStats.setTag('spell', w.sourceKey ?? undefined, w.sourceLabel ?? undefined);
    try {
      const hit = (list: Phaser.GameObjects.GameObject[], onDeath: (e: any) => void): void => {
        for (const item of this.snapshotOf(list)) {
          const e = item as any;
          if (!e.active) continue;
          if (Phaser.Math.Distance.Between(w.x, w.y, e.x, e.y) > EARTH_WALL_DAMAGE_RADIUS) continue;
          const dead = e.takeDamage(w.damage);
          this.onEnemyHit(e, COLORS.ELEMENT_EARTH);
          if (dead) onDeath(e);
        }
      };
      hit(this.enemies.getChildren(), (e) => this.onEnemyDeath(e));
      hit(this.disciples.getChildren(), (e) => this.onDiscipleDeath(e));
      hit(this.envoys.getChildren(), () => this.onEnvoyDeath());
    } finally {
      damageStats.restoreTag(prevTag);
    }
  }

  /**
   * 同生共死：把打在「已空血」神使身上的伤害，等分转嫁给还没空血的同门与神之手。
   *
   * - 每个目标各自走自己的 `takeDamage`，所以神之手的「不屈」照常生效
   *   （单次 300 / 每秒 15% 两道上限都会正确地削掉分摊过来的那部分）。
   * - 5 个神使全部空血后，目标列表只剩神之手，伤害就全部由它承担。
   * - 已经在同生共死里的神使不再作为受让方，避免伤害在空血个体之间来回传。
   */
  private distributeSharedFateDamage(source: Envoy, amount: number): void {
    if (this.finalPhase !== 'finalBattle' || amount <= 0) return;

    const targets: (Envoy | GodHand)[] = [];
    for (const e of this.envoys.getChildren() as Envoy[]) {
      if (e === source || !e.active || e.isDead || e.sharedFate) continue;
      targets.push(e);
    }
    const gh = this.godHand;
    if (gh && gh.active && !gh.isDead) targets.push(gh);
    if (targets.length === 0) return;

    const share = amount / targets.length;
    for (const t of targets) {
      if (!t.active) continue;
      const dead = t.takeDamage(share);
      if (t instanceof GodHand) {
        // 神之手的死亡由 update 里的 isDead 检测接管，这里只补飘字反馈
        continue;
      }
      this.onEnemyHit(t as unknown as Enemy, COLORS.MAGNETIC);
      // 受让方也可能被这一击打到空血 → 由它自己的 takeDamage 转入同生共死
      if (dead) this.onEnvoyDeath();
    }
  }

  /**
   * 记一次击杀：击杀数只作统计，灵钱是坊市货币。
   * 两者必须一起加 —— 统一入口可避免以后新增击杀点只加统计不加钱。
   */
  private addKill(): void {
    this.deathReward.addKill();
  }

  /**
   * 击杀回复（噬魂幡 / 移花接木龛）。
   *
   * 数据来源是**已装备法宝的 effect 字段**，不在这里另写一份数值：
   *   · `healPerKill`    固定值（噬魂幡 1 点）
   *   · `healPerKillPct` 生命上限百分比（移花接木龛 1%）
   *
   * 飘字做了合并：后期 AoE 一秒能清一片，逐个飘 "+1" 会糊屏且吃掉飘字池，
   * 所以按 0.4 秒的窗口聚合，只显示这段时间累计回复量。
   */
  private healOnKill(): void {
    this.deathReward.healOnKill();
  }

  /**
   * 回复飘字入队：击杀回复与吸血共用同一个 0.4 秒窗口。
   *
   * 两条来源如果各飘一次，满屏 AoE + 吸血时绿色数字会盖住血条；
   * 合并成「这段时间一共回了多少」既省飘字池，读数也更像"总量"而不是抖动。
   */
  private queueHealFloat(gained: number): void {
    this.deathReward.queueHealFloat(gained);
  }

  /** 敌人死亡 */
  private onEnemyDeath(e: Enemy): void {
    this.deathReward.onEnemyDeath(e);
  }

  /** 弟子死亡 */
  private onDiscipleDeath(d: Disciple): void {
    this.deathReward.onDiscipleDeath(d);
  }

  /** 生成宗门老祖 */
  private spawnAncestor(): void {
    const pos = this.spawnPosAtEdge();
    const hpScale = eliteHpScale(this.elapsed);
    const ancestor = new Ancestor(this, pos.x, pos.y, hpScale);
    // 攻击成长与妖兽一致：每 ENEMY_ATK_STEP_SECONDS 秒 ×1.2（见 systems/EnemyStats.ts）
    ancestor.damage = Math.round(ancestor.damage * enemyAtkScale(this.elapsed));
    // 移速随时间成长（见 EnemyStats.SPEED_STEP_ADD）
    ancestor.moveSpeed += speedBonusAt(this.elapsed);
    ancestor.defense.defense += defenseBonusAt(this.elapsed);
    this.ancestors.add(ancestor);

    // 老祖入场提示
    const { cx, cy } = this.getCameraCenter();
    const text = this.add.text(cx, cy - 80,
      '⚠ 宗门老祖出关 · 前来复仇 ⚠', {
        fontFamily: 'Microsoft YaHei, sans-serif',
        fontSize: '28px',
        color: '#b388ff',
        fontStyle: 'bold',
        stroke: '#000',
        strokeThickness: 5,
      }).setOrigin(0.5).setAlpha(0).setDepth(UI_DEPTH.ANNOUNCE);
    this.tweens.add({
      targets: text,
      alpha: 1,
      duration: 400,
      yoyo: true,
      hold: 1800,
      onComplete: () => text.destroy(),
    });
    this.cameras.main.shake(300, 0.012);
  }

  /** 老祖死亡 */
  private onAncestorDeath(a: Ancestor): void {
    this.deathReward.onAncestorDeath(a);
  }

  /**
   * 神使馈赠：从 UPGRADE_POOL 里随机挑一项**没有叠满**的升级直接给玩家。
   *
   * 复用 `rollUpgrades(taken, 1)` 而不是另写一份随机：它已经处理了
   * `maxStacks` 过滤与稀有度权重，与正常升级三选一同口径；整池叠满时返回空数组，
   * 这里静默跳过（不弹窗、不报错）。
   *
   * 必须调 `player.onUpgrade(maxHpBefore)`：它不是境界升级，**不给**固定成长，
   * 只把「生命上限变化」同步到当前血量，避免拿了 +生命上限的奖励反而显得更虚。
   */
  private grantEnvoyReward(x: number, y: number): void {
    this.deathReward.grantEnvoyReward(x, y);
  }

  /** 神使死亡：天劫解除 + 随机馈赠一项普通升级 + 现有点数结算 */
  private onEnvoyDeath(): void {
    this.deathReward.onEnvoyDeath();
  }

  /** 神之手死亡 */
  private onGodHandDeath(): void {
    if (!this.godHand) return;
    this.detonateThunderOnDeath(this.godHand);
    const gh = this.godHand;
    // 神之手同样计入击杀回复（与神使一致，不走 addKill）
    this.healOnKill();
    // 大量爆裂特效
    const burstColors = [COLORS.DANGER, COLORS.TEXT_GOLD, COLORS.WHITE, COLORS.PLAYER];
    for (let i = 0; i < 60; i++) {
      const a = Math.random() * Math.PI * 2;
      const dist = Math.random() * 100 + 10;
      this.emitHitParticle(
        gh.x, gh.y, (Math.cos(a) * dist) / 1.2, (Math.sin(a) * dist) / 1.2,
        burstColors[i % 4], 1.2, 1 + Math.random() * 2,
      );
    }
    // 掉落大量灵石（总经验 ≈ 当前秒数 × 系数，均分到各颗）
    for (let i = 0; i < GOD_HAND_DROP_GEMS; i++) {
      const ox = (Math.random() - 0.5) * 80;
      const oy = (Math.random() - 0.5) * 80;
      const gemXp = Math.round(this.elapsed * GOD_HAND_DROP_XP_PER_SECOND / GOD_HAND_DROP_GEMS);
      const gem = new XPGem(this, gh.x + ox, gh.y + oy, gemXp);
      this.gems.add(gem);
    }
    // 掉落天品法宝
    this.dropTreasure(gh.x, gh.y, 'heaven');
    this.cameras.main.shake(800, 0.03);

    // 天劫结束 - 清除限制框
    this.endTribulation();
    this.tribulationActive = false;
    // 清除操纵线
    if (this.puppetLines) { this.puppetLines.destroy(); this.puppetLines = null; }
    this.godHand.destroy();
    this.godHand = null;
    this.envoyRoundKills = 0;
    this.godHandKills++;
    this.events.emit('envoy-dead');

    if (this.godHandKills === 1) this.enterDesolationAge(gh);
    else if (this.godHandKills === 2) this.enterFinalBattle(gh);
    else if (this.godHandKills >= 3) this.winRun();
  }

  /** 第一个神之手被击杀：开启末法魔化 + 特殊坊市 + 天劫奖励 */
  private enterDesolationAge(gh: GodHand): void {
    // 第一个神之手被击杀：开启末法魔化 + 特殊坊市
    this.magicDesolation = true;
    // 背景变暗渐变（2秒过渡）
    if (this.desolationOverlay) {
      this.tweens.add({ targets: this.desolationOverlay, alpha: 0.7, duration: 2000, ease: 'Sine.easeInOut' });
    }
    // 同时改变相机背景色为深色
    this.cameras.main.setBackgroundColor('#0a0a1a');
    showEventBanner(this, {
      title: '末法时代降临 · 敌人魔化', subtitle: '妖邪沾染魔气，谨慎应对', color: COLORS.DANGER, yOffset: 80,
    });
    this.tribulationTimer = this.getTribulationInterval();
    this.time.delayedCall(2500, () => this.showTribulationReward());
    this.scheduleGodHandShops(gh.x, gh.y);
  }

  /** 第二个神之手被击杀：停止所有刷新 + 特殊坊市 + 独立最终波（五行神使 → 决战神之手） */
  private enterFinalBattle(gh: GodHand): void {
    // 第二个神之手被击杀：停止所有刷新 + 特殊坊市 + 独立最终波
    this.finalPhase = 'finalBattle';
    this.deathStrifeTime = 0;
    this.deathStrifeStacks = 0;
    showEventBanner(this, {
      title: '末法终章 · 最终决战', subtitle: '五行齐至，了结此局', color: COLORS.TEXT_GOLD, yOffset: 80,
    });
    this.scheduleGodHandShops(gh.x, gh.y);
    // 3秒后5个五行神使一起出现
    this.time.delayedCall(6000, () => this.spawnFinalEnvoys());
    // 再过3秒第三个神之手出现
    this.time.delayedCall(9000, () => this.spawnFinalGodHand());
  }

  /** 最终决战第一波：五名五行神使，同生共死，固定生命 */
  private spawnFinalEnvoys(): void {
    if (this.finalPhase !== 'finalBattle') return;
    const elements: Element[] = ['metal', 'wood', 'water', 'fire', 'earth'];
    for (const el of elements) {
      const cam = this.cameras.main;
      const x = Phaser.Math.Clamp(this.player.x + (Math.random() - 0.5) * 400, 50, WORLD_W - 50);
      const y = Phaser.Math.Clamp(cam.scrollY - 60, 50, WORLD_H - 50);
      // 最终决战：五名神使统一 15000 生命，不随时间 / 天劫次数成长
      const envoy = new Envoy(this, x, y, el, 1);
      envoy.maxHp = FINAL_ENVOY_HP;
      envoy.hp = FINAL_ENVOY_HP;
      envoy.damage = Math.round(envoy.damage * envoyAtkScale(this.elapsed));
      envoy.defense.defense += this.envoyRoundKills * ENVOY_KILL_DEFENSE_BONUS;
      envoy.defense.defense += defenseBonusAt(this.elapsed);
      envoy.magicDesolation = this.magicDesolation;
      // 死战 BUFF 继承：这 5 只比「最终决战」晚 6 秒才生成，若等下一个 5 秒节拍再补，
      // 它们会从 +0% 直接跳到 +20%（中间整整哑掉一档）。生成时就对齐当前层数。
      // 五行减伤同理，否则这一批会比先出生的神之手「皮薄」一档。
      envoy.finalBattleDamageMul = this.deathStrifeMul();
      envoy.elementReduction = this.deathStrifeElementReduction(ENVOY_ELEMENT_REDUCTION);
      // 同生共死：血条清零后不死，受到的伤害转嫁给其余神使与神之手
      envoy.canShareFate = true;
      envoy.onSharedDamage = (dmg) => this.distributeSharedFateDamage(envoy, dmg);
      this.envoys.add(envoy);
    }
    this.tribulationActive = true;
    this.createTribulationWalls(1500);
  }

  /** 最终决战第二波：决战神之手（固定生命，继承当前死战层数） */
  private spawnFinalGodHand(): void {
    if (this.finalPhase !== 'finalBattle') return;
    const timeScale = tribulationTimeScale(this.elapsed);
    // 最终决战的神之手固定 20000 生命（= 不屈血量上限）
    const hp = GOD_HAND_STATS.hpCap;
    const cam = this.cameras.main;
    const x = Phaser.Math.Clamp(this.player.x, 100, WORLD_W - 100);
    const y = Phaser.Math.Clamp(cam.scrollY + 100, 100, WORLD_H - 100);
    this.godHand = new GodHand(this, x, y, hp);
    this.godHand.magicDesolation = this.magicDesolation;
    this.godHand.damage = Math.round(this.godHand.damage * timeScale);
    this.godHand.finalBattleDamageMul = this.deathStrifeMul();
    // 决战神之手基础减伤 80%，再叠当前死战层数（生成时可能已经有 1 层）
    this.godHand.elementReduction = this.deathStrifeElementReduction(FINAL_GOD_HAND_ELEMENT_REDUCTION);
  }

  /** 第三个神之手被击杀：胜利 */
  private winRun(): void {
    // 第三个神之手被击杀：胜利
    this.finalPhase = 'victory';
    this.showVictory();
  }

  /** 神之手死亡 3 秒后：死亡点生成特殊坊市（持续 30 秒）+ 并排一个普通坊市 + 红色指引箭头 */
  private scheduleGodHandShops(x: number, y: number): void {
    this.time.delayedCall(3000, () => {
      const specialShop = new Shop(this, x, y, true);
      this.shops.add(specialShop);
      this.showShopArrow(x, y, COLORS.DANGER);
      this.spawnShopBeside(x, y);
    });
  }

  /** 显示胜利 */
  private showVictory(): void {
    this.pauseForOverlay();
    SaveSystem.addStats({ totalKills: this.kills, totalRuns: 1, totalGems: this.gemsCollected });
    SaveSystem.updateBest(this.level, this.elapsed);
    // 快照在停场景之前取：scene.start 会 shutdown GameScene，单例随后被禁用
    const damage = this.snapshotDamageWithLevels();
    this.time.delayedCall(1500, () => {
      this.scene.stop('UI');
      this.scene.start('GameOver', {
        level: this.level,
        kills: this.kills,
        time: this.elapsed,
        gems: this.gemsCollected,
        victory: true,
        damage,
      });
    });
  }

  /** 掉落法宝 */
  private dropTreasure(x: number, y: number, grade: TreasureGrade, element?: Element | 'none'): void {
    const treasure = rollTreasure(grade, element);
    // 创建法宝拾取物（用 XPGem 的机制简化，直接获得）
    const fx = this.add.circle(x, y, 8, GRADE_COLORS[grade], 1)
      .setStrokeStyle(2, COLORS.WHITE, 0.8);
    fx.setDepth(WORLD_DEPTH.FX_TOP);
    // 浮动动画
    this.tweens.add({
      targets: fx,
      y: y - 10,
      duration: 600,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut',
    });
    // 1秒后自动拾取
    this.time.delayedCall(1000, () => {
      this.collectTreasure(treasure, x, y);
      fx.destroy();
    });
  }

  /** 收集法宝 */
  private collectTreasure(treasure: Treasure, x: number, y: number): void {
    // 先尝试自动装备到空栏位
    const emptySlot = this.stats.equippedTreasures.findIndex(t => t === null);
    if (emptySlot >= 0) {
      this.stats.equippedTreasures[emptySlot] = treasure;
    } else {
      // 装备栏满了，放入背包
      this.stats.treasures.push(treasure);
    }
    // 检查合成（背包里3个相同法宝）
    this.trySynthesize();

    // 显示获得提示
    const { cx, cy } = this.getCameraCenter();
    const gradeColor = '#' + GRADE_COLORS[treasure.grade].toString(16).padStart(6, '0');
    const text1 = this.add.text(cx, cy - 60,
      `获得【${GRADE_NAMES[treasure.grade]}法宝】`, {
        fontFamily: 'Microsoft YaHei, sans-serif',
        fontSize: '22px',
        color: gradeColor,
        fontStyle: 'bold',
        stroke: '#000',
        strokeThickness: 4,
      }).setOrigin(0.5).setAlpha(0).setDepth(UI_DEPTH.ANNOUNCE);
    const text2 = this.add.text(cx, cy - 20,
      treasure.name, {
        fontFamily: 'Microsoft YaHei, sans-serif',
        fontSize: '28px',
        color: '#ffffff',
        fontStyle: 'bold',
        stroke: '#000',
        strokeThickness: 4,
      }).setOrigin(0.5).setAlpha(0).setDepth(UI_DEPTH.ANNOUNCE);
    const text3 = this.add.text(cx, cy + 20,
      treasure.desc, {
        fontFamily: 'Microsoft YaHei, sans-serif',
        fontSize: '14px',
        color: '#b0bec5',
      }).setOrigin(0.5).setAlpha(0).setDepth(UI_DEPTH.ANNOUNCE);
    this.tweens.add({ targets: [text1, text2, text3], alpha: 1, duration: 400, yoyo: true, hold: 2500, onComplete: () => { text1.destroy(); text2.destroy(); text3.destroy(); } });
  }

  /** 尝试合成法宝（背包里3个相同→高品级） */
  private trySynthesize(): void {
    const result = canSynthesize(this.stats.treasures);
    if (!result) return;
    const upgraded = getUpgradedTreasure(result.treasure);
    if (!upgraded) return;
    // 移除3个相同法宝
    const key = result.treasure.id + '_' + result.treasure.grade;
    let removed = 0;
    this.stats.treasures = this.stats.treasures.filter(t => {
      if (removed < 3 && t.id === result.treasure.id && t.grade === result.treasure.grade) {
        removed++;
        return false;
      }
      return true;
    });
    // 添加高品级法宝到背包
    this.stats.treasures.push({ ...upgraded });
    // 提示
    const { cx, cy } = this.getCameraCenter();
    const text = this.add.text(cx, cy + 60,
      `★ 法宝合成 ★ ${upgraded.name}（${GRADE_NAMES[upgraded.grade]}）`, {
        fontFamily: 'Microsoft YaHei, sans-serif',
        fontSize: '20px',
        color: '#ffd54f',
        fontStyle: 'bold',
        stroke: '#000',
        strokeThickness: 4,
      }).setOrigin(0.5).setAlpha(0).setDepth(UI_DEPTH.ANNOUNCE);
    this.tweens.add({ targets: text, alpha: 1, duration: 400, yoyo: true, hold: 2000, onComplete: () => text.destroy() });
    // 递归检查是否还能合成
    this.trySynthesize();
  }

  /** 天劫奖励：特殊法术三选一 */
  private showTribulationReward(): void {
    if (this.gameOver) return;
    // 已有其它弹窗（升级三选一 / 坊市）时延后：直接接管会销毁它，玩家会丢一次选择
    if (this.upgradeOverlay) {
      this.time.delayedCall(500, () => this.showTribulationReward());
      return;
    }

    // 弹窗接管暂停：清掉 ESC 暂停遮罩，避免关闭弹窗后留下孤儿黑罩
    this.pauseForOverlay();

    const { cx, cy, w, h } = this.getCameraCenter();

    // 半透明遮罩
    const mask = this.add.rectangle(cx, cy, w, h, COLORS.BLACK, 0.8);

    // 标题
    showEventBanner(this, {
      title: '天劫馈赠 · 仙法抉择', subtitle: '神使陨落，天道降下仙法秘卷', color: COLORS.TEXT_GOLD, yOffset: 180,
    });


    // 生成三个特殊法术
    const tribulationUpgrades = this.rollTribulationUpgrades();
    const { cardW, cardH, gap } = this.levelUp.calcCardSize();
    const totalW = cardW * 3 + gap * 2;
    const startX = cx - totalW / 2 + cardW / 2;
    const cardY = cy + 40;

    const cards: UpgradeChoice[] = tribulationUpgrades.map((upg, i) => {
      const x = startX + i * (cardW + gap);
      const card = this.levelUp.createUpgradeCard(x, cardY, cardW, cardH, upg, i);
      card.setDepth(UI_DEPTH.OVERLAY_2);
      return { upgrade: upg, card };
    });

    this.upgradeOverlay = this.add.container(0, 0, [mask, ...cards.map(c => c.card)]);
    this.upgradeOverlay.setDepth(UI_DEPTH.OVERLAY);

    for (const choice of cards) {
      choice.card.on('pointerdown', () => {
        this.levelUp.confirmUpgradeCard(choice.card, () => this.selectTribulationUpgrade(choice.upgrade));
      });
    }
  }

  /** 选择天劫奖励（不消耗 pendingLevelUps，选完后发经验触发普通升级） */
  private selectTribulationUpgrade(upg: Upgrade): void {
    // 天劫奖励不是境界升级，不给固定成长；只同步生命上限变化
    const maxHpBefore = this.stats.maxHp;
    applyUpgrade(this.stats, upg);
    this.takenUpgrades[upg.id] = (this.takenUpgrades[upg.id] ?? 0) + 1;
    this.player.onUpgrade(maxHpBefore);

    // 销毁天劫奖励 UI
    this.upgradeOverlay?.destroy(true);
    this.upgradeOverlay = undefined;

    // 恢复游戏
    this.resumeGame();

    // 天劫奖励选完后，再发放经验（此时会正常触发普通升级三选一）
    // 用 delayedCall 确保当前帧完成后再触发，避免 overlay 冲突
    const bigXp = 100 + (this.tribulationCount - 1) * 50;
    this.time.delayedCall(100, () => {
      this.gainXP(bigXp);
    });
  }

  /** 生成天劫特殊法术（强力版） */
  private rollTribulationUpgrades(): Upgrade[] {
    const pool: Upgrade[] = [
      { id: 'trib_dmg', name: '天雷灌体', desc: '基础伤害 +70%', rarity: 'epic', maxStacks: 5, effect: { damageMul: 1.7 } },
      { id: 'trib_aspd', name: '风雷急迅', desc: '攻击速度 +130%', rarity: 'epic', maxStacks: 5, effect: { attackSpeedMul: 2.3 } },
      { id: 'trib_hp', name: '金刚不坏', desc: '最大生命 +600', rarity: 'epic', maxStacks: 5, effect: { maxHpAdd: 600 } },
      { id: 'trib_regen', name: '造化回春', desc: '每秒恢复 40 点生命', rarity: 'epic', maxStacks: 3, effect: { hpRegenAdd: 40 } },
      { id: 'trib_proj', name: '万剑归宗', desc: '同时多发射 4 道雷电', rarity: 'epic', maxStacks: 2, effect: { projectileAdd: 4 } },
      { id: 'trib_move', name: '御风神行', desc: '移动速度 +40%', rarity: 'epic', maxStacks: 3, effect: { moveSpeedMul: 1.4 } },
      { id: 'trib_elem', name: '五行护身', desc: '五行减伤 +40%（乘算叠加）', rarity: 'epic', maxStacks: 3, effect: { elementReductionAdd: 0.4 } },
    ];
    const shuffled = [...pool].sort(() => Math.random() - 0.5);
    return shuffled.slice(0, 3);
  }

  /** 法宝稀有特效触发（只对已装备的法宝生效） */
  private updateTreasureSpecials(dt: number): void {
    for (const t of this.stats.equippedTreasures) {
      if (!t || !t.effect.special) continue;
      const id = t.id + '_eq';
      if (this.treasureSpecialTimers[id] === undefined) {
        this.treasureSpecialTimers[id] = t.effect.specialCooldown ?? 10;
      }
      this.treasureSpecialTimers[id] -= dt;
      if (this.treasureSpecialTimers[id] <= 0) {
        this.treasureSpecialTimers[id] = t.effect.specialCooldown ?? 10;
        this.triggerTreasureSpecial(t);
      }
    }
  }

  /**
   * 触发法宝稀有特效。
   *
   * 这里是伤害统计的 `treasure` 边界：斩妖符 / 召雷符 / 灭世雷劫 / 万剑游匣的
   * 伤害本体都算「法宝」。万剑游匣的飞剑要飞若干帧才命中，所以它另外随弹体
   * 携带 `sourceTag = 'treasure'`；本边界只覆盖同步结算的那部分。
   * 法宝 `damageMul` 加成照旧融在对应法术/普攻里，不在这里另记一份。
   */
  private triggerTreasureSpecial(t: Treasure): void {
    const x = this.player.x;
    const y = this.player.y;
    // 触发提示文字
    this.showTreasureTriggerTip(t.name + '发动');

    // 明细归具体法宝：`t.id` 是稳定的明细 key，显示名用 `t.name`。
    const prevTag = damageStats.setTag('treasure', t.id, t.name);
    try {
      this.runTreasureSpecial(t, x, y);
    } finally {
      damageStats.restoreTag(prevTag);
    }
  }

  /** 法宝特效的实际落地；调用方已把来源标签设为 `treasure`。 */
  private runTreasureSpecial(t: Treasure, x: number, y: number): void {
    switch (t.effect.special) {
      case 'kill_minions': {
        // 斩妖符：秒杀600范围内小怪
        const range = t.effect.specialValue ?? 600;
        // 遍历快照：秒杀会 destroy 并从组里移除（见 snapshotOf 注释）
        for (const e of this.snapshotOf(this.enemies.getChildren() as Enemy[])) {
          const d = Phaser.Math.Distance.Between(x, y, e.x, e.y);
          if (d < range && e.kind !== 'boss') {
            // 秒杀没有数值伤害：按**剩余血量**折算成法宝输出（口径 5）。
            // 必须在置 isDead 之前取 —— 之后实体可能被 destroy，hp 不再可信。
            damageStats.recordDealt(e.hp, 'treasure', t.id, t.name);
            e.isDead = true;
            this.onEnemyDeath(e);
          }
        }
        const ring = this.add.circle(x, y, 10, COLORS.DANGER, 0.6).setStrokeStyle(4, COLORS.WHITE, 1);
        ring.setDepth(WORLD_DEPTH.FX);
        this.tweens.add({ targets: ring, scale: range / 10, alpha: 0, duration: 500, onComplete: () => ring.destroy() });
        break;
      }
      case 'thunder_tribulation': {
        // 召雷符：秒杀700范围内小怪+对弟子老祖造成40%最大生命伤害，蓝色闪电特效
        const range = t.effect.specialValue ?? 700;
        // 遍历快照：秒杀会 destroy 并从组里移除（见 snapshotOf 注释）
        for (const e of this.snapshotOf(this.enemies.getChildren() as Enemy[])) {
          const d = Phaser.Math.Distance.Between(x, y, e.x, e.y);
          if (d < range && e.kind !== 'boss') {
            // 蓝色闪电特效
            this.drawLightningArc(x, y - 200, e.x, e.y, COLORS.INFO, 0.9, 200);
            // 秒杀按剩余血量折算（口径 5），取值必须在 isDead / destroy 之前
            damageStats.recordDealt(e.hp, 'treasure', t.id, t.name);
            e.isDead = true;
            this.onEnemyDeath(e);
          }
        }
        // 对弟子老祖造成40%最大生命伤害
        // 有意不含神使：按最大生命百分比的伤害不打天劫 BOSS（2026-11-27 核查确认）
        const elites = [
          ...this.disciples.getChildren() as Disciple[],
          ...this.ancestors.getChildren() as Ancestor[],
        ];
        for (const e of elites) {
          if (!e.active || e.isDead) continue;
          const d = Phaser.Math.Distance.Between(x, y, e.x, e.y);
          if (d < range) {
            this.drawLightningArc(x, y - 200, e.x, e.y, COLORS.INFO, 0.9, 200);
            // 40% 最大生命是描述里写死的，穿透末法魔化（否则末法时代只剩 2%）
            const dead = e.takeDamage(e.maxHp * 0.4, false, true);
            this.onEnemyHit(e as unknown as Enemy, COLORS.INFO);
            if (dead) this.dispatchDeath(e);
          }
        }
        const ring = this.add.circle(x, y, 10, COLORS.INFO, 0.5).setStrokeStyle(5, COLORS.WHITE, 1);
        ring.setDepth(WORLD_DEPTH.FX);
        this.tweens.add({ targets: ring, scale: range / 10, alpha: 0, duration: 600, onComplete: () => ring.destroy() });
        this.cameras.main.shake(200, 0.01);
        break;
      }
      case 'armageddon': {
        // 灭世雷劫：范围+50%（1500→2250），秒杀小怪+对弟子老祖80%最大生命伤害+对游龙80%最大生命伤害
        const range = (t.effect.specialValue ?? 1500) * 1.5;
        // 遍历快照：秒杀会 destroy 并从组里移除（见 snapshotOf 注释）
        for (const e of this.snapshotOf(this.enemies.getChildren() as Enemy[])) {
          const d = Phaser.Math.Distance.Between(x, y, e.x, e.y);
          if (d >= range) continue;
          this.drawLightningArc(x, y - 300, e.x, e.y, COLORS.DANGER, 1, 250);
          if (e.kind === 'boss') {
            // 描述里的「对BOSS造成12%HP伤害」此前根本没实现 —— BOSS 一个字都不掉
            const dead = e.takeDamage(e.maxHp * ARMAGEDDON_BOSS_RATIO, false, true);
            this.onEnemyHit(e, COLORS.DANGER);
            if (dead) this.onEnemyDeath(e);
            continue;
          }
          // 秒杀按剩余血量折算（口径 5）
          damageStats.recordDealt(e.hp, 'treasure', t.id, t.name);
          e.isDead = true;
          this.onEnemyDeath(e);
        }
        // 有意不含神使：按最大生命百分比的伤害不打天劫 BOSS（2026-11-27 核查确认）
        const elites = [
          ...this.disciples.getChildren() as Disciple[],
          ...this.ancestors.getChildren() as Ancestor[],
        ];
        for (const e of elites) {
          if (!e.active || e.isDead) continue;
          const d = Phaser.Math.Distance.Between(x, y, e.x, e.y);
          if (d < range) {
            this.drawLightningArc(x, y - 300, e.x, e.y, COLORS.DANGER, 1, 250);
            // 80% 最大生命同上：穿透末法魔化，否则观感等于没伤害
            const dead = e.takeDamage(e.maxHp * 0.8, false, true);
            this.onEnemyHit(e as unknown as Enemy, COLORS.DANGER);
            if (dead) this.dispatchDeath(e);
          }
        }
        // 对木行游龙造成80%最大生命伤害
        if (this.woodDragons.length > 0) {
          for (const d of this.woodDragons) {
            const dd = Phaser.Math.Distance.Between(x, y, d.x, d.y);
            if (dd < range) {
              this.drawLightningArc(x, y - 300, d.x, d.y, COLORS.DANGER, 1, 250);
              d.takeDamage(d.maxHp * 0.8, 'none');
            }
          }
        }
        // 对神使造成12%最大生命伤害（绕过末法魔化减伤）
        for (const e of this.envoys.getChildren() as Envoy[]) {
          if (!e.active || e.isDead) continue;
          const d = Phaser.Math.Distance.Between(x, y, e.x, e.y);
          if (d < range) {
            this.drawLightningArc(x, y - 300, e.x, e.y, COLORS.DANGER, 1, 250);
            // 直接扣血，绕过减伤
            const hpBefore = e.hp;
            e.hp -= e.maxHp * 0.12;
            (e as any).hitFlash = 0.08;
            if (e.hp <= 0) {
              e.hp = 0;
              // 直伤不经 takeDamage：按实际血量变化折算（口径 5）。
              // 紧随其后的 enterSharedFate() 只接管死亡流程，不会放大这一段。
              damageStats.recordDealt(hpBefore, 'treasure', t.id, t.name);
              // 最终战的神使即使被绕过减伤的直伤打空，也只转入同生共死
              if (!e.enterSharedFate()) { e.isDead = true; this.onEnvoyDeath(); }
            } else {
              damageStats.recordDealt(hpBefore - e.hp, 'treasure', t.id, t.name);
            }
          }
        }
        // 对神之手造成12%最大生命伤害（绕过不屈和末法魔化减伤）
        if (this.godHand && !this.godHand.isDead) {
          const d = Phaser.Math.Distance.Between(x, y, this.godHand.x, this.godHand.y);
          if (d < range) {
            this.drawLightningArc(x, y - 300, this.godHand.x, this.godHand.y, COLORS.DANGER, 1, 250);
            // 直接扣血，绕过不屈限制
            const hpBefore = this.godHand.hp;
            this.godHand.hp -= this.godHand.maxHp * 0.12;
            (this.godHand as any).hitFlash = 0.08;
            if (this.godHand.hp <= 0) this.godHand.hp = 0;
            // 同神使：直伤按实际血量变化折算（口径 5）
            damageStats.recordDealt(hpBefore - this.godHand.hp, 'treasure', t.id, t.name);
            if (this.godHand.hp <= 0) { this.godHand.isDead = true; this.onGodHandDeath(); }
          }
        }
        // 只保留震屏效果，去掉火焰爆炸
        this.cameras.main.shake(300, 0.015);
        break;
      }
      case 'freeze_area': {
        const range = 1000;  // 停云风波锁范围1000
        const all = this.collectTargets();
        for (const e of all) {
          const d = Phaser.Math.Distance.Between(x, y, e.x, e.y);
          if (d < range) e.applySlow(0.01, 3);
        }
        const ring = this.add.circle(x, y, 10, COLORS.INFO, 0.5).setStrokeStyle(4, COLORS.WHITE, 1);
        ring.setDepth(WORLD_DEPTH.FX);
        this.tweens.add({ targets: ring, scale: 100, alpha: 0, duration: 600, onComplete: () => ring.destroy() });
        break;
      }
      case 'heal_burst': {
        this.player.heal(this.stats.maxHp * 0.3);
        const ring = this.add.circle(x, y, 10, COLORS.GREEN, 0.5).setStrokeStyle(4, COLORS.WHITE, 1);
        ring.setDepth(WORLD_DEPTH.FX);
        this.tweens.add({ targets: ring, scale: 15, alpha: 0, duration: 500, onComplete: () => ring.destroy() });
        break;
      }
      case 'lightning_storm': {
        const range = 300;
        const all = this.collectTargets();
        for (const e of this.snapshotOf(all)) {
          if (!e.active) continue;
          const d = Phaser.Math.Distance.Between(x, y, e.x, e.y);
          if (d < range) {
            const dead = e.takeDamage(this.stats.damage * 3);
            this.onEnemyHit(e as any, COLORS.LIGHTNING);
            if (dead) this.dispatchDeath(e);
          }
        }
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2;
          const tx = x + Math.cos(a) * range;
          const ty = y + Math.sin(a) * range;
          this.drawLightningArc(x, y, tx, ty, COLORS.LIGHTNING, 0.8, 300);
        }
        this.cameras.main.shake(200, 0.01);
        break;
      }
      case 'sword_circle': {
        // 万剑游匣：对全屏敌人（含神使/游龙/神之手）发射彩色飞剑，28倍伤害
        const dmgMul = t.effect.specialValue ?? 50;
        const dmg = this.stats.damage * dmgMul;
        const colors = [COLORS.DANGER, COLORS.LIGHTNING, COLORS.GREEN, COLORS.INFO, COLORS.MAGNETIC_GLOW, 0xff80ab, COLORS.PLAYER, COLORS.TEXT_GOLD];
        const allTargets = this.collectTargets();
        if (this.godHand) allTargets.push(this.godHand as any);
        allTargets.push(...this.woodDragons as any[]);
        // 按距离排序，最多发射20把飞剑（防止性能问题）
        const sorted = allTargets
          .filter(t => t.active && !(t as any).isDead)
          .map(t => ({ t, d: Phaser.Math.Distance.Between(x, y, t.x, t.y) }))
          .sort((a, b) => a.d - b.d)
          .slice(0, 100);
        for (const { t: target } of sorted) {
          const angle = Phaser.Math.Angle.Between(x, y, target.x, target.y);
          const speed = 500;
          const proj = new SpellProjectile(this, x, y, Math.cos(angle) * speed, Math.sin(angle) * speed, dmg, 'metal', 0, 0);
          (proj as any).swordColor = colors[Math.floor(Math.random() * colors.length)];
          // 飞剑要飞若干帧才命中，那时早已离开 triggerTreasureSpecial 的调用栈 ——
          // 来源随弹体携带，否则这 50 倍伤害会被误记成五行法术。
          proj.sourceTag = 'treasure';
          proj.sourceKey = t.id;
          proj.sourceLabel = t.name;
          this.spellProjectiles.add(proj);
        }
        break;
      }
      case 'stun_all': {
        // 绿日光阴：每6秒眩晕3000范围内所有敌人2秒（神之手除外）
        // + 恢复「100 + 5% 生命上限」+ 3 秒固定移速（值见 GREEN_TIME_FIXED_SPEED）
        const range = 3000;
        const stunDuration = t.effect.specialValue ?? 2;
        const ring = this.add.circle(x, y, 10, COLORS.GREEN, 0.3).setStrokeStyle(5, COLORS.GREEN, 0.8);
        ring.setDepth(WORLD_DEPTH.FX);
        this.tweens.add({ targets: ring, scale: 300, alpha: 0, duration: 600, onComplete: () => ring.destroy() });
        // 恢复量随生命上限成长：固定值在后期会变得可有可无，5% 才能跟上血量曲线
        // 先记血量再结算，飘字只报**实际**回复量（满血 / 禁疗时不会虚报）
        const hpBefore = this.player.hp;
        this.player.heal(100 + this.stats.maxHp * 0.05);
        this.showHealFloat(this.player.x, this.player.y, this.player.hp - hpBefore, true);
        this.playHealBurst(this.player.x, this.player.y);
        // 3 秒固定移速：覆盖减速/加速（旧版是 ×1.9 倍率，被减速乘掉就没了）
        this.player.applyFixedSpeed(GREEN_TIME_FIXED_SPEED, GREEN_TIME_BUFF_SECONDS);
        const allTargets = this.collectTargets();
        allTargets.push(...this.woodDragons as any[]);
        for (const e of allTargets) {
          if (!e.active || (e as any).isDead) continue;
          if ((e as any) === this.godHand) continue;  // 神之手免疫
          const d = Phaser.Math.Distance.Between(x, y, e.x, e.y);
          if (d < range) {
            if ((e as any).slowTimer !== undefined) {
              (e as any).slowTimer = Math.max((e as any).slowTimer, stunDuration);
              (e as any).slowMul = 0.01;  // 眩晕=极慢
            }
          }
        }
        this.cameras.main.shake(200, 0.01);
        break;
      }
    }
  }

  /** 法宝触发提示（玩家位置，1秒淡出） */
  private showTreasureTriggerTip(text: string): void {
    const tip = this.add.text(this.player.x, this.player.y - 40, text, {
      fontFamily: 'Microsoft YaHei, sans-serif',
      fontSize: '14px',
      color: '#ffd54f',
      backgroundColor: '#000000',
      padding: { x: 8, y: 4 },
    }).setOrigin(0.5).setAlpha(0.9).setDepth(UI_DEPTH.TOAST);
    this.tweens.add({
      targets: tip,
      alpha: 0,
      y: this.player.y - 60,
      duration: 1000,
      onComplete: () => tip.destroy(),
    });
  }

  /** 自动合成检查（每3秒） */
  private checkAutoSynthesis(): void {
    const available = checkSynthesizable([...this.stats.equippedTreasures.filter(t => t !== null) as any, ...this.stats.treasures]);
    for (const recipe of available) {
      // 执行合成
      const result = executeSynthesis(this.stats.equippedTreasures, this.stats.treasures, recipe);
      // 清理 bag 中的 null
      this.stats.treasures = this.stats.treasures.filter(t => t !== null);
      // 查找产物法宝对象
      if (result) {
        const product = TREASURE_POOL.find(t => t.id === result.id);
        if (product) {
          // 自动装备到空栏位，否则放背包
          const emptySlot = this.stats.equippedTreasures.findIndex(t => t === null);
          if (emptySlot >= 0) {
            this.stats.equippedTreasures[emptySlot] = { ...product };
          } else {
            this.stats.treasures.push({ ...product });
          }
          // 合成提示
          this.showSynthesisTip(product.name);
        }
      }
    }
  }

  /** 合成提示（主角位置，2秒淡出） */
  private showSynthesisTip(name: string): void {
    const tip = this.add.text(this.player.x, this.player.y - 50, `★ 法宝合成：${name}`, {
      fontFamily: 'Microsoft YaHei, sans-serif',
      fontSize: '14px',
      color: '#b388ff',
      backgroundColor: '#000000',
      padding: { x: 8, y: 4 },
    }).setOrigin(0.5).setAlpha(0.9).setDepth(UI_DEPTH.TOAST);
    this.tweens.add({
      targets: tip,
      alpha: 0,
      y: this.player.y - 70,
      duration: 2000,
      onComplete: () => tip.destroy(),
    });
  }

  /** 应用法宝常驻属性（移速/防御/生命上限/生命恢复） */
  private applyTreasurePassiveStats(): void {
    // 汇总逻辑与竞技场共用，见 TreasureSystem.sumTreasurePassiveBonus
    const bonus = sumTreasurePassiveBonus(this.stats.equippedTreasures);
    this.player.treasureDefenseBonus = bonus.defense;
    this.player.treasureMoveSpeedBonus = bonus.moveSpeed;
    // 生命上限加成：用差值法，只应用变化量，避免重复叠加
    const oldBonus = this.lastTreasureMaxHpBonus;
    const diff = bonus.maxHp - oldBonus;
    if (diff !== 0) {
      this.stats.maxHp += diff;
      // 装备法宝时增加对应生命，卸下时只扣上限不扣当前血量（但不超过新上限）
      if (diff > 0) {
        this.player.hp = Math.min(this.stats.maxHp, this.player.hp + diff);
      } else {
        this.player.hp = Math.min(this.player.hp, this.stats.maxHp);
      }
      this.lastTreasureMaxHpBonus = bonus.maxHp;
    }
    // 生命恢复加成
    this.player.treasureHpRegenBonus = bonus.hpRegen;
    // 普攻雷弹倍率：随装备变化重算写入，幂等（汇总函数返回的是全量倍率）
    this.player.treasureBasicAttackDamageMul = bonus.basicAttackDamageMul;
    // 状态抗性：只影响 debuff 时长，夹到 0.9 防止把控制完全免疫
    this.stats.statusResistance = Math.min(0.9, bonus.statusResistance);
    // 吸血：写进伤害统计的单一埋点，普攻 / 法术 / 法宝 / 灵宝 / DoT 自动全吃
    damageStats.lifestealRatio = bonus.lifestealRatio;
  }

  /**
   * 更新先天灵宝。
   *
   * @param nearest 本帧的最近目标，由 update() 的扫描统一算出后传入。
   *   这里原先自己又扫了一遍 enemies/disciples/ancestors/envoys（还额外
   *   把四组 push 进临时缓冲再遍历），与 update() 的扫描输入完全相同、
   *   结果也完全相同，属于每帧白做的重复工作。现在改为复用调用方结果。
   * @param allEnemies 本帧全部目标（敌人/弟子/老祖/神使）的复用缓冲，
   *   供战炎罗扇形与缚苍龙螺旋线做范围判定。同样由 update() 填好传入，
   *   避免本方法再收集一次。
   */
  private updateSpiritTreasures(
    dt: number,
    nearest: { x: number; y: number } | null,
    allEnemies: SpiritTarget[],
  ): void {
    // 先天灵宝的伤害单独一类（口径 1：只算「能直接造成伤害」的灵宝本体）。
    // 缚苍龙扫击与斩阎罗刀光都在本帧的 update 里结算，整段一次 set/restore。
    const prevTag = damageStats.setTag('spirit');
    try {
      this.runSpiritTreasures(dt, nearest, allEnemies);
    } finally {
      damageStats.restoreTag(prevTag);
    }
  }

  /** 灵宝逐帧落地的实现；调用方已把来源标签设为 `spirit`。 */
  private runSpiritTreasures(
    dt: number,
    nearest: { x: number; y: number } | null,
    allEnemies: SpiritTarget[],
  ): void {

    for (const entity of this.spiritTreasureEntities) {
      // 缚苍龙：螺旋线碰撞检测抵消投射物
      if (entity.id === 'fu_cang_long') {
        const spellProjs = this.spellProjectiles.getChildren() as SpellProjectile[];
        for (const p of spellProjs) {
          if (!(p as any).fromEnemy) continue;
          if (!p.active) continue;
          // 检查投射物是否碰到螺旋线
          if (entity.isPointNearScanLine(p.x, p.y, 12)) {
            const fx = this.add.circle(p.x, p.y, 6, COLORS.TEXT_GOLD, 0.8);
            fx.setDepth(WORLD_DEPTH.FX_TOP);
            this.tweens.add({ targets: fx, scale: 2, alpha: 0, duration: 300, onComplete: () => fx.destroy() });
            p.cancel();
          }
        }
      }
      const result = entity.update(dt, this.player.x, this.player.y, nearest);

      // 缚苍龙：金索扫击。**每帧**检测，同一目标 1 秒内只吃一次（dpsHitSet 每秒清空）。
      // 原先只在每秒那一帧采样：金索 2 秒转一圈，采样点一旦错过，整秒就白扫
      // （半径 200 处一次扫过只占约 0.05 秒，命中率约 5%），看起来像"完全没有伤害"。
      if (entity.id === 'fu_cang_long') {
        // 明细归「缚苍龙」：外层只兜底 `spirit`，这里指定到具体灵宝。
        const prev = damageStats.setTag('spirit', entity.id, entity.name);
        try {
          for (const e of this.snapshotOf(allEnemies)) {
            if (entity.dpsHitSet.has(e)) continue;
            if (!entity.isPointNearScanLine(e.x, e.y, 15)) continue;
            entity.dpsHitSet.add(e);
            const dead = e.takeDamage(this.stats.damage * 45);
            (e as any).grievousTimer = 5;
            this.onEnemyHit(e as any, COLORS.DANGER);
            if (dead) this.dispatchDeath(e);
          }
        } finally {
          damageStats.restoreTag(prev);
        }
      }

      if (!result) continue;
      if (result.action === 'zhan_yan_luo_slash' && nearest) {
        const tx = result.targetX!, ty = result.targetY!;
        const slashAngle = Phaser.Math.Angle.Between(entity.x, entity.y, tx, ty);
        const halfAngle = Math.PI / 3;
        const range = ZHAN_YAN_LUO_RANGE;
        // 刀光素材按 300 半径标定，攻击半径变大时整套表现等比放大
        const artMul = range / ZHAN_YAN_LUO_ART_BASE_RANGE;
        // 红色刀刃劈砍：烘焙月牙刀光 + 延迟残影 + 火星 + 轻震
        const slashKey = slashCrescentTexture(this);
        const slash = this.add.image(entity.x, entity.y, slashKey)
          .setDepth(WORLD_DEPTH.FX_TOP)
          .setRotation(slashAngle)
          .setScale(0.92 * artMul)
          .setAlpha(0.95);
        this.tweens.add({
          targets: slash,
          scale: 1.18 * artMul,
          alpha: 0,
          duration: 280,
          ease: 'Cubic.out',
          onComplete: () => slash.destroy(),
        });
        // 第二道残影：稍晚、稍小、反向偏 0.1 弧度，读作"刀光扫过后的余痕"
        this.time.delayedCall(50, () => {
          const ghost = this.add.image(entity.x, entity.y, slashKey)
            .setDepth(WORLD_DEPTH.FX)
            .setRotation(slashAngle - 0.1)
            .setScale(0.84 * artMul)
            .setAlpha(0.45);
          this.tweens.add({
            targets: ghost,
            scale: 1.05 * artMul,
            alpha: 0,
            duration: 240,
            ease: 'Cubic.out',
            onComplete: () => ghost.destroy(),
          });
        });
        // 沿刀光外缘飞散的火星
        for (let i = 0; i < 12; i++) {
          const a = slashAngle - halfAngle + (i / 11) * halfAngle * 2;
          const r = (90 + Math.random() * 150) * artMul;
          this.emitHitParticle(
            entity.x + Math.cos(a) * r, entity.y + Math.sin(a) * r,
            Math.cos(a) * 90 * artMul, Math.sin(a) * 90 * artMul,
            i % 2 === 0 ? COLORS.DANGER : COLORS.WHITE, 0.35, 1.1,
          );
        }
        this.cameras.main.shake(80, 0.003);
        // 遍历快照：命中致死会 destroy 实体并从组里移除（见 snapshotOf 注释）
        for (const e of this.snapshotOf(allEnemies)) {
          const d = Phaser.Math.Distance.Between(entity.x, entity.y, e.x, e.y);
          if (d < range) {
            const ang = Phaser.Math.Angle.Between(entity.x, entity.y, e.x, e.y);
            if (Math.abs(Phaser.Math.Angle.Wrap(ang - slashAngle)) <= halfAngle) {
              // 明细归「斩阎罗」：削上限与刀光都记在它名下
              const prevSpirit = damageStats.setTag('spirit', entity.id, entity.name);
              try {
                // 削上限本身不是伤害：只有「当前血量被上限压下来」的那一段才算输出。
                // 取值必须在改 maxHp **之前**，否则算出来永远是 0。
                const hpBeforeCut = e.hp;
                e.maxHp -= e.maxHp * ZHAN_YAN_LUO_MAXHP_CUT;
                if (e.hp > e.maxHp) e.hp = e.maxHp;
                damageStats.recordDealt(hpBeforeCut - e.hp, 'spirit', entity.id, entity.name);
                const dead = e.takeDamage(this.stats.damage * 60);  // 60倍无属性伤害
                this.onEnemyHit(e as any, COLORS.DANGER);
                if (dead) this.dispatchDeath(e);
              } finally {
                damageStats.restoreTag(prevSpirit);
              }
            }
          }
        }
      } else if (result.action === 'bu_gu_po_fa_cleanse') {        this.player.debuffContainer.debuffs = [];
        this.player.healBlockTimer = 0; this.player.poisonTimer = 0; this.player.poisonDpsRatio = 0;
        this.player.clearBurn(); this.player.slowTimer = 0; this.player.slowMul = 1.0;
        // 清理锈蚀：必须走统一入口，否则只会复位一半字段。
        // 原先这里漏了 rustSlowMul，导致移速被永久按 0.08*层数 乘下去，
        // 而 debuff 栏只看 rustTimer（已被清空），玩家看到的是"无 debuff 但极慢"。
        this.player.clearRust();
        // 金光一闪特效（多层）
        const flash1 = this.add.circle(this.player.x, this.player.y, 20, COLORS.TEXT_GOLD, 0.8); flash1.setDepth(WORLD_DEPTH.FX);
        this.tweens.add({ targets: flash1, scale: 3, alpha: 0, duration: 500, onComplete: () => flash1.destroy() });
        const flash2 = this.add.circle(this.player.x, this.player.y, 15, COLORS.WHITE, 0.9); flash2.setDepth(WORLD_DEPTH.FX_TOP);
        this.tweens.add({ targets: flash2, scale: 2.5, alpha: 0, duration: 400, onComplete: () => flash2.destroy() });
        // 金色光环
        const ring = this.add.circle(this.player.x, this.player.y, 10, COLORS.TEXT_GOLD, 0).setStrokeStyle(3, COLORS.TEXT_GOLD, 0.9); ring.setDepth(WORLD_DEPTH.FX);
        this.tweens.add({ targets: ring, scale: 3, alpha: 0, duration: 600, onComplete: () => ring.destroy() });
      }
    }
  }

  /** 购买先天灵宝（见 systems/ShopSystem.ts） */
  private buySpiritTreasure(id: SpiritTreasureId): boolean {
    return this.shopSystem.buySpiritTreasure(id);
  }

  /** 打开特殊坊市（见 systems/ShopSystem.ts） */
  private openSpecialShop(shop: Shop): void {
    this.shopSystem.openSpecialShop(shop);
  }

  /** 打开蓝色坊市（见 systems/ShopSystem.ts） */
  private openBlueShop(shop: Shop): void {
    this.shopSystem.openBlueShop(shop);
  }

  /** 收集灵石 */
  private collectGem(g: XPGem): void {
    this.gemsCollected++;
    this.gainXP(g.xp);
    // 拾取特效：放大脉冲（grow=true，走统一粒子池）
    this.emitHitParticle(g.x, g.y, 0, 0, COLORS.GEM_GLOW, 0.25, 1.35, true);
    g.destroy();
  }

  /** 获得经验 */
  private gainXP(amount: number): void {
    this.xp += Math.round(amount * this.stats.xpMul);
    const levelBefore = this.level;
    while (this.xp >= this.xpToNext) {
      this.xp -= this.xpToNext;
      this.level++;
      this.xpToNext = xpNeededAtLevel(this.level);
      this.pendingLevelUps++;
    }
    // 升级表现：必须在 showUpgradeChoices 之前创建，
    // 三选一只做 paused + physics.pause，不暂停场景时钟，所以补间仍会播完
    if (this.level > levelBefore) this.playLevelUpFx(levelBefore, this.level);
    // 等级影响基础输出（放电 / 磁场领域），见 systems/PlayerGrowth.ts
    this.player.level = this.level;
    // 境界成长：每涨一级 +15 生命 / +0.5 防御 / +1 伤害 / +10 拾取范围。
    // 连升多级时逐级结算（血量按每级各补一次），与单级升级的口径完全一致。
    // 注意：拿卡 / 买法术 / 神使馈赠**不走这里**，只调 player.onUpgrade() 做血量同步。
    for (let lv = levelBefore; lv < this.level; lv++) this.player.onLevelUp();
    if (this.pendingLevelUps > 0 && !this.paused) {
      this.showUpgradeChoices();
    }
  }

  /**
   * 升级瞬间的表现：光柱 + 冲击环 + 爆闪 + 上飘金光 + 「Lv.N」浮字。
   *
   * 节流说明：一帧内可能连吃多颗灵石连续升级，若不节流会叠出多根光柱。
   * 250ms 内的后续升级只加等级、不重复播视觉（浮字已由第一次的跨级文本覆盖）。
   */
  private playLevelUpFx(fromLevel: number, toLevel: number): void {
    const now = this.time.now;
    if (now - this.lastLevelUpFxAt < LEVEL_UP_FX_MIN_GAP) return;
    this.lastLevelUpFxAt = now;

    const x = this.player.x;
    const y = this.player.y;
    playLevelUpBurst(this, this.emitParticle, x, y, LEVEL_UP_RING_R);
    // 轻金闪：只做屏幕级提示，不叠加震屏（紧接着就要弹三选一，震动会显得紊乱）
    this.cameras.main.flash(110, 255, 235, 160, false);

    const label = toLevel - fromLevel > 1
      ? `Lv.${fromLevel} → Lv.${toLevel}`
      : `Lv.${toLevel}`;
    const txt = this.add.text(x, y - 34, label, {
      fontFamily: 'Microsoft YaHei, sans-serif',
      fontSize: '20px',
      color: '#ffd54f',
      fontStyle: 'bold',
      stroke: '#3b2a00',
      strokeThickness: 4,
    }).setOrigin(0.5).setDepth(WORLD_DEPTH.FX_OVERLAY).setScale(0.6);

    // scale 与 alpha 分两个补间：同一属性被两个补间同时驱动会互相抢值
    this.tweens.add({ targets: txt, scale: 1, duration: 160, ease: 'Back.easeOut' });
    this.tweens.add({
      targets: txt,
      y: y - 34 - LEVEL_UP_TEXT_RISE,
      alpha: 0,
      delay: 220,
      duration: 520,
      ease: 'Cubic.easeOut',
      onComplete: () => txt.destroy(),
    });
  }
  /** 显示升级三选一（见 systems/LevelUpSystem.ts） */
  private showUpgradeChoices(): void {
    this.levelUp.showUpgradeChoices();
  }

  /** 选择升级（见 systems/LevelUpSystem.ts） */
  private selectUpgrade(upg: Upgrade): void {
    this.levelUp.selectUpgrade(upg);
  }

  /** 获取玩家当前 debuff 列表 */
  private getPlayerDebuffs(): { name: string; time: number }[] {
    const debuffs: { name: string; time: number }[] = [];
    if (this.player.healBlockTimer > 0) debuffs.push({ name: '禁疗', time: this.player.healBlockTimer });
    if (this.player.poisonTimer > 0) debuffs.push({ name: '中毒', time: this.player.poisonTimer });
    // 燃烧可叠 3 层、撕裂可叠 5 层：层数写进名字，时间取最晚到期的一层
    if (this.player.burnTimer > 0) {
      const stacks = this.player.burnStackCount;
      debuffs.push({ name: stacks > 1 ? `燃烧×${stacks}` : '燃烧', time: this.player.burnTimer });
    }
    if (this.player.slowTimer > 0) debuffs.push({ name: '减速', time: this.player.slowTimer });
    // 锈蚀debuff单独显示
    if (this.player.rustTimer !== undefined && this.player.rustTimer > 0) {
      debuffs.push({ name: `锈蚀${this.player.rustStacks ?? 0}`, time: this.player.rustTimer });
    }
    if (DebuffSystem.hasDebuff(this.player.debuffContainer, 'tear')) {
      const tears = this.player.debuffContainer.debuffs.filter(d => d.type === 'tear');
      const longest = tears.reduce((m, d) => Math.max(m, d.remaining), 0);
      debuffs.push({ name: tears.length > 1 ? `撕裂×${tears.length}` : '撕裂', time: longest });
    }
    if (DebuffSystem.hasDebuff(this.player.debuffContainer, 'stun')) {
      const db = this.player.debuffContainer.debuffs.find(d => d.type === 'stun');
      if (db) debuffs.push({ name: '眩晕', time: db.remaining });
    }
    if (DebuffSystem.hasDebuff(this.player.debuffContainer, 'weaken')) {
      const db = this.player.debuffContainer.debuffs.find(d => d.type === 'weaken');
      if (db) debuffs.push({ name: '衰弱', time: db.remaining });
    }
    return debuffs;
  }

  /**
   * 坊市是整屏弹窗，HUD（血条 / 缓钟按钮 / 倒计时）画在 UIScene 上，
   * 层级永远压过 GameScene 的遮罩 —— 不隐藏就会出现"按钮浮在面板上"。
   * 这里用场景级 visible 开关，比逐个 setVisible 干净，也不会丢 UI 状态。
   */
  /**
   * 显隐 HUD。
   *
   * **注意**：`scene.setVisible` 只影响渲染，不影响输入。UIScene 排在 GameScene 之后
   * （渲染与拾取都在上层），三选一/坊市这类盖在 GameScene 里的弹层即使把 HUD 隐藏了，
   * UIScene 的「爆种」按钮依旧能吃到点击 —— 移动端点右侧奖励会顺手爆种、掉一半血。
   * 所以这里必须连输入一起关。
   */
  private setHudVisible(v: boolean): void {
    this.pauseCtl.setHudVisible(v);
  }

  /** 根据「HUD 是否显示 + 是否有暂停遮罩」同步 UIScene 的输入开关 */
  private applyUiInput(): void {
    this.pauseCtl.applyUiInput();
  }

  /**
   * 取伤害快照并补上法术等级。
   * 等级的唯一来源是 `stats.spellStacks`：`DamageStats` 刻意不认识 `UpgradeSystem`，
   * 由两个结算入口（胜利 / 死亡）在快照上补一层再交给 `GameOverScene`。
   */
  private snapshotDamageWithLevels(): DamageSnapshot {
    const snap = damageStats.snapshot();
    for (const d of snap.details.spell) {
      d.level = this.stats.spellStacks[d.key];
    }
    return snap;
  }

  /** 获取相机视野中心（世界坐标），用于 UI 定位 */
  private getCameraCenter(): { cx: number; cy: number; w: number; h: number } {
    const cam = this.cameras.main;
    return {
      cx: cam.scrollX + viewW(this) / 2,
      cy: cam.scrollY + viewH(this) / 2,
      w: viewW(this),
      h: viewH(this),
    };
  }

  /**
   * 氪命爆种（磁场转动）：由 UIScene 发出意图事件，此处负责实际战斗状态变更。
   * 扣除 50% 当前生命，换取 15 秒内普通攻击 300% 伤害加成。
   */
  private activateMagneticBurst(): void {
    if (!this.player || this.gameOver) return;
    // 扣除50%当前生命
    this.player.hp -= this.player.hp * MAGNETIC_BURST_COST_RATIO;
    this.player.magneticBoost = true;
    this.player.magneticBoostTimer = MAGNETIC_BURST_DURATION;
    // 台词显示在屏幕上方
    const { cx, cy } = this.getCameraCenter();
    const line = this.add.text(cx, cy - 100, '他妈的25万匹力量！给我强化普通攻击！', {
      fontFamily: 'Microsoft YaHei, sans-serif',
      fontSize: '20px',
      color: '#ff5252',
      fontStyle: 'bold',
      stroke: '#000',
      strokeThickness: 4,
    }).setOrigin(0.5).setAlpha(0).setDepth(UI_DEPTH.ANNOUNCE);
    this.tweens.add({
      targets: line, alpha: 1, duration: 300, yoyo: true, hold: 1700,
      onComplete: () => line.destroy(),
    });
  }

  /**
   * 死战 BUFF 的当前倍率。
   *
   * 层数由 `update` 按 `DEATH_STRIFE.interval` 累加并封顶，倍率只有这一处算法：
   * 节拍刷新、最终波生成继承、神之手生成继承都读它 —— 三处各写一份 `1 + n × 0.1`，
   * 是这类「同一数值多处乘算」最容易漂的地方。
   */
  private deathStrifeMul(): number {
    return 1 + this.deathStrifeStacks * DEATH_STRIFE.perStack;
  }

  /**
   * 死战 BUFF 的五行减伤。
   *
   * 每层把「还没减掉的那部分伤害」再打 `1 - elementPerStack` 折，**逐层连乘**：
   *   `taken = (1 - base) × 0.9^层数`
   * 减伤率因此只会无限逼近 100%，永远不会等于 100% —— 这正是要连乘而不是
   * `1 - 层数 × 0.1` 的原因：后者第 10 层直接封满，等于给 BOSS 发无敌。
   *   神之手（基础 0.8）：3 层 85.4% → 6 层 89.4% → 10 层 93.0%（仍吃 7% 伤害）
   *   神使（基础 0.25）：10 层 73.9%
   *
   * 只有这一处算法：节拍刷新与生成时继承都读它，避免两处各推一遍。
   */
  private deathStrifeElementReduction(base: number): number {
    const takenMul = Math.pow(1 - DEATH_STRIFE.elementPerStack, this.deathStrifeStacks);
    return 1 - (1 - base) * takenMul;
  }

  /**
   * 死战减伤「叠上去的那一层」的累计值：`1 - 0.9^层数`。
   * 只用于提示文案 —— 两种 BOSS 的基础减伤不同（25% / 80%），
   * 报合成后的减伤率必然有一边是错的，所以报共同的那部分增量。
   */
  private deathStrifeElementLayer(): number {
    return 1 - Math.pow(1 - DEATH_STRIFE.elementPerStack, this.deathStrifeStacks);
  }

  /**
   * 推进氪命爆种的战斗持续时间。
   *
   * 由 UIScene.update(dt) 每帧调用，而不是挂在 GameScene.update() 里：
   * 三选一 / 坊市 / 暂停 / 属性面板都会冻结战斗循环，但按钮冷却按真实界面时间继续走，
   * 爆发时长也必须走同一份 dt，否则按钮显示「冷却中」时 `magneticBoost` 仍可能残留。
   * 这里只改战斗状态，冷却与按钮外观仍由 UIScene 管理。
   */
  public tickMagneticBurst(dt: number): void {
    if (!this.player || this.gameOver || this.player.magneticBoostTimer <= 0) return;
    this.player.magneticBoostTimer -= dt;
    if (this.player.magneticBoostTimer <= 0) {
      this.player.magneticBoostTimer = 0;
      this.player.magneticBoost = false;
    }
  }

  /**
   * 推进单个实体的生锈（rust）debuff 计时，到期后恢复防御与层数。
   * 各实体类未正式声明这些字段，故按约定以 any 访问。
   */
  private tickRustDebuff(entity: unknown, dt: number): void {
    const e = entity as any;
    if (e.rustTimer === undefined) return;
    e.rustTimer -= dt;
    if (e.rustTimer <= 0) {
      e.rustStacks = 0;
      e.defense.defense = e.rustBaseDefense;
      e.rustTimer = undefined;
    }
  }

  /**
   * 清掉 ESC 暂停遮罩（不改变 paused）。
   *
   * 弹窗接管暂停时若还留着这层遮罩，关闭弹窗只会恢复游戏、留下半透明黑罩，
   * 就是「按 ESC 出现遮罩但游戏仍在跑」的成因。
   */
  private clearPauseOverlay(): void {
    this.pauseCtl.clearPauseOverlay();
  }

  /** 弹窗接管暂停：先收掉 ESC 暂停遮罩，避免两层遮罩叠在一起 */
  private pauseForOverlay(): void {
    this.pauseCtl.pauseForOverlay();
  }

  /**
   * 是否处于「暂停」（ESC 暂停 / 三选一 / 坊市这类由 GameScene 自己接管的暂停）。
   *
   * **注意**：属性面板 / 图鉴 / 伤害统计走的是另一条路 —— `PanelFrame.pauseScene`
   * 直接 `scene.pause('Game')`，`this.paused` 并不会被置位。要判断「游戏是否真的停了」，
   * 必须同时看 `ScenePlugin.isPaused('Game')` 与本 getter（UIScene 里就是这么用的）。
   */
  public get isPaused(): boolean {
    return this.paused;
  }

  /** 恢复游戏：所有弹窗关闭统一走这里，保证不留下孤儿暂停遮罩 */
  private resumeGame(): void {
    this.pauseCtl.resumeGame();
  }

  /** 切换暂停 */
  private togglePause(): void {
    this.pauseCtl.togglePause();
  }

  /** 入场提示 */
  private showIntro(): void {
    const { cx, cy } = this.getCameraCenter();
    const text = this.add.text(cx, cy - 80, '群山之中，妖兽来袭……', {
      fontFamily: 'Microsoft YaHei, sans-serif',
      fontSize: '28px',
      color: COLOR_STR.CYAN,
      fontStyle: 'bold',
      stroke: '#000',
      strokeThickness: 4,
    }).setOrigin(0.5).setAlpha(0).setDepth(UI_DEPTH.ANNOUNCE);

    this.tweens.add({
      targets: text,
      alpha: 1,
      duration: 500,
      yoyo: true,
      hold: 1000,
      onComplete: () => text.destroy(),
    });
  }

  /** 玩家死亡 */
  private onPlayerDeath(): void {
    if (this.gameOver) return;
    this.gameOver = true;
    this.paused = true;
    this.physics.pause();
    // 死亡结算优先：收掉可能存在的 ESC 暂停遮罩，避免压住死亡表现
    this.clearPauseOverlay();

    // 死亡特效
    for (let i = 0; i < 20; i++) {
      const a = Math.random() * Math.PI * 2;
      const d = Math.random() * 60 + 10;
      const fx = this.add.circle(this.player.x, this.player.y, 5, COLORS.DANGER, 1);
      fx.setDepth(UI_DEPTH.GUIDE);
      this.tweens.add({
        targets: fx,
        x: this.player.x + Math.cos(a) * d,
        y: this.player.y + Math.sin(a) * d,
        alpha: 0,
        scale: 0.2,
        duration: 800,
        onComplete: () => fx.destroy(),
      });
    }
    this.cameras.main.shake(500, 0.02);

    // 保存元进度
    SaveSystem.addStats({ totalKills: this.kills, totalRuns: 1, totalGems: this.gemsCollected });
    SaveSystem.updateBest(this.level, this.elapsed);

    // 快照在停场景之前取：scene.start 会 shutdown GameScene，单例随后被禁用
    const damage = this.snapshotDamageWithLevels();

    // 延迟跳转结算
    this.time.delayedCall(1200, () => {
      this.scene.stop('UI');
      this.scene.start('GameOver', {
        level: this.level,
        kills: this.kills,
        time: this.elapsed,
        gems: this.gemsCollected,
        damage,
      });
    });
  }

  /** 获取相机视野范围（用于敌人生成） */
  private getCameraView(): { x: number; y: number; w: number; h: number } {
    const cam = this.cameras.main;
    return { x: cam.scrollX, y: cam.scrollY, w: viewW(this), h: viewH(this) };
  }

  /** 在相机视野外缘生成坐标 */
  private spawnPosAtEdge(): { x: number; y: number } {
    const view = this.getCameraView();
    const margin = 40;
    const side = Math.floor(Math.random() * 4);
    let x = 0, y = 0;
    switch (side) {
      case 0: x = view.x + Math.random() * view.w; y = view.y - margin; break;
      case 1: x = view.x + view.w + margin; y = view.y + Math.random() * view.h; break;
      case 2: x = view.x + Math.random() * view.w; y = view.y + view.h + margin; break;
      case 3: x = view.x - margin; y = view.y + Math.random() * view.h; break;
    }
    // 限制在世界范围内
    x = Phaser.Math.Clamp(x, 20, WORLD_W - 20);
    y = Phaser.Math.Clamp(y, 20, WORLD_H - 20);
    return { x, y };
  }

  /** 生成敌人 */
  private spawnEnemy(): void {
    const pos = this.spawnPosAtEdge();

    // 根据时间决定敌人类型权重（难度曲线放缓）
    const t = this.elapsed;
    const roll = Math.random();
    let kind: EnemyKind;
    const hpScale = enemyHpScale(t);
    const speedBonus = speedBonusAt(t);

    // 四段权重表：每段只新增一种「需要换打法」的怪，避免一次性糊上来
    //   0~25s   基础两种（纯贴脸，教玩家躲）
    //   25~55s  + 雷羽枭（远程，逼玩家主动贴脸）
    //   55~90s  + 玄水蟹（甲壳肉盾，逼玩家堆输出）
    //   90s+    + 泥沼蟾（死亡毒瘴，逼玩家考虑清怪顺序）
    if (t < ENEMY_WOLF_SNAKE_UNLOCK_SECONDS) {
      kind = roll < 0.7 ? 'rabbit' : 'bat';
    } else if (t < ENEMY_CRAB_UNLOCK_SECONDS) {
      if (roll < 0.32) kind = 'rabbit';
      else if (roll < 0.56) kind = 'bat';
      else if (roll < 0.76) kind = 'wolf';
      else if (roll < 0.90) kind = 'snake';
      else kind = 'owl';
    } else if (t < ENEMY_TOAD_UNLOCK_SECONDS) {
      if (roll < 0.24) kind = 'rabbit';
      else if (roll < 0.44) kind = 'bat';
      else if (roll < 0.64) kind = 'wolf';
      else if (roll < 0.80) kind = 'snake';
      else if (roll < 0.90) kind = 'owl';
      else kind = 'crab';
    } else {
      if (roll < 0.20) kind = 'rabbit';
      else if (roll < 0.36) kind = 'bat';
      else if (roll < 0.54) kind = 'wolf';
      else if (roll < 0.70) kind = 'snake';
      else if (roll < 0.82) kind = 'owl';
      else if (roll < 0.93) kind = 'crab';
      else kind = 'toad';
    }

    const enemy = new Enemy(this, pos.x, pos.y, kind, hpScale);
    enemy.magicDesolation = this.magicDesolation;
    // 小怪攻击力按 ENEMY_ATK_STEP_SECONDS 台阶成长（×1.2/台阶）
    const atkScale = enemyAtkScale(this.elapsed);
    enemy.damage = Math.round(enemy.damage * atkScale);
    enemy.moveSpeed += speedBonus;
    // 防御随存活时间成长：每 DEFENSE_STEP_SECONDS 秒 +1（生成时快照）
    enemy.defense.defense += defenseBonusAt(this.elapsed);
    this.enemies.add(enemy);
  }

  /** 生成门派弟子（精英怪） */
  private spawnDisciple(): void {
    const pos = this.spawnPosAtEdge();
    // 弟子难度随时间增长（比妖兽更慢的增速，但基础更强）
    const hpScale = eliteHpScale(this.elapsed);
    const disciple = new Disciple(this, pos.x, pos.y, hpScale);
    disciple.magicDesolation = this.magicDesolation;
    // 攻击成长与妖兽一致：每 ENEMY_ATK_STEP_SECONDS 秒 ×1.2（见 systems/EnemyStats.ts）
    disciple.damage = Math.round(disciple.damage * enemyAtkScale(this.elapsed));
    // 移速随时间成长（见 EnemyStats.SPEED_STEP_ADD）
    disciple.moveSpeed += speedBonusAt(this.elapsed);
    // 防御随时间成长（每 50 秒 +1）
    disciple.defense.defense += defenseBonusAt(this.elapsed);
    this.disciples.add(disciple);
  }

  /**
   * 生成内门执事（弟子中的精英）。
   *
   * 与弟子共用一个分组：这样普攻/法术/灵宝/召雷符等所有既有链路都不用改，
   * 差异全部收敛在实体内部（三连御剑 / 罡气护盾 / 更大的体型与血条）。
   */
  private spawnInnerDisciple(): void {
    const pos = this.spawnPosAtEdge();
    const hpScale = eliteHpScale(this.elapsed);
    const inner = new Disciple(this, pos.x, pos.y, hpScale, 'inner');
    inner.magicDesolation = this.magicDesolation;
    inner.damage = Math.round(inner.damage * enemyAtkScale(this.elapsed));
    inner.moveSpeed += speedBonusAt(this.elapsed);
    inner.defense.defense += defenseBonusAt(this.elapsed);
    this.disciples.add(inner);
    // 入场提示：执事是"值得优先处理"的目标，必须有名字飘出来
    const { cx, cy } = this.getCameraCenter();
    const text = this.add.text(cx, cy - 70, '⚠ 内门执事现身 ⚠', {
      fontFamily: 'Microsoft YaHei, sans-serif',
      fontSize: '22px',
      color: '#8fd6ff',
      fontStyle: 'bold',
      stroke: '#000',
      strokeThickness: 5,
    }).setOrigin(0.5).setAlpha(0).setDepth(UI_DEPTH.ANNOUNCE);
    this.tweens.add({ targets: text, alpha: 1, duration: 400, yoyo: true, hold: 1200, onComplete: () => text.destroy() });
  }

  /** 显示坊市指引箭头（见 systems/ShopSystem.ts） */
  private showShopArrow(shopX: number, shopY: number, color: number): void {
    this.shopSystem.showShopArrow(shopX, shopY, color);
  }

  /** 在指定位置旁边开一个普通坊市（见 systems/ShopSystem.ts） */
  private spawnShopBeside(x: number, y: number): void {
    this.shopSystem.spawnShopBeside(x, y);
  }

  /** 更新坊市指引箭头（见 systems/ShopSystem.ts） */
  private updateShopArrows(dt: number): void {
    this.shopSystem.updateShopArrows(dt);
  }

  /** 生成商店（见 systems/ShopSystem.ts） */
  private spawnShop(): void {
    this.shopSystem.spawnShop();
  }

  /** 生成蓝色商店（见 systems/ShopSystem.ts） */
  private spawnBlueShop(): void {
    this.shopSystem.spawnBlueShop();
  }

  /** 打开商店（见 systems/ShopSystem.ts） */
  private openShop(shop: Shop): void {
    this.shopSystem.openShop(shop);
  }

  /** 生成 boss（妖兽统领，保留原逻辑） */
  private spawnBoss(): void {
    const pos = this.spawnPosAtEdge();
    const boss = new Enemy(this, pos.x, pos.y, 'boss', bossHpScale(this.elapsed));
    // 移速随时间成长（见 EnemyStats.SPEED_STEP_ADD）
    boss.moveSpeed += speedBonusAt(this.elapsed);
    this.enemies.add(boss);
    this.currentBoss = boss;
    this.bossSpawned = true;
    this.events.emit('boss-spawn');

    // boss 入场提示（跟随相机）
    const cam = this.cameras.main;
    const text = this.add.text(cam.scrollX + viewW(this) / 2, cam.scrollY + viewH(this) / 2 - 100, '⚠ 妖兽统领降临 ⚠', {
      fontFamily: 'Microsoft YaHei, sans-serif',
      fontSize: '32px',
      color: '#ff5252',
      fontStyle: 'bold',
      stroke: '#000',
      strokeThickness: 5,
    }).setOrigin(0.5).setAlpha(0).setDepth(UI_DEPTH.ANNOUNCE);
    this.tweens.add({
      targets: text,
      alpha: 1,
      duration: 400,
      yoyo: true,
      hold: 1500,
      onComplete: () => text.destroy(),
    });
  }

  /** 触发天劫：神使降临 */
  /** 触发天劫：神使降临（按金木水火土顺序，每次天劫一个） */
  private spawnEnvoy(): void {
    // 按已击败数量选五行：0=金, 1=木, 2=水, 3=火, 4=土
    const order: Element[] = ['metal', 'wood', 'water', 'fire', 'earth'];
    const element = order[this.envoyRoundKills % 5];
    // 生命成长：每 50 秒 +20%；攻击成长：每 50 秒 +40%（独立于生命）
    const hpScale = envoyHpScale(this.elapsed, this.tribulationCount);
    const cam = this.cameras.main;
    const x = Phaser.Math.Clamp(this.player.x + (Math.random() - 0.5) * 200, 50, WORLD_W - 50);
    const y = Phaser.Math.Clamp(cam.scrollY - 60, 50, WORLD_H - 50);

    const envoy = new Envoy(this, x, y, element, hpScale);
    // 应用攻击成长到伤害
    envoy.damage = Math.round(envoy.damage * envoyAtkScale(this.elapsed));
    // 每60秒额外增加300生命
    const bonusHp = envoyBonusHp(this.elapsed);
    envoy.maxHp = Math.round(envoy.maxHp + bonusHp);
    envoy.hp = envoy.maxHp;
    // 新神使按已击杀神使数获得累计防御（场上其它敌人已在死亡时各 +3）
    envoy.defense.defense += this.envoyRoundKills * ENVOY_KILL_DEFENSE_BONUS;
    // 防御随存活时间成长（每 50 秒 +1）：神使越晚出现越硬
    envoy.defense.defense += defenseBonusAt(this.elapsed);
    envoy.magicDesolation = this.magicDesolation;
    this.envoys.add(envoy);
    this.currentEnvoy = envoy;
    this.tribulationActive = true;
    this.tribulationCount++;

    // 屏幕封锁
    this.createTribulationWalls(800);  // 神使限制框800x800

    // 神使入场提示（横幅自带屏幕居中，不再需要 getCameraCenter）
    showEventBanner(this, {
      title: `天劫降临 · ${ELEMENT_NAMES[element]}行神使`,
      subtitle: envoy.name, color: ELEMENT_COLORS[element], yOffset: 60,
    });

    this.events.emit('envoy-spawn', { name: envoy.name, hp: envoy.hp, maxHp: envoy.maxHp, element });
    this.cameras.main.shake(400, 0.015);
  }

  /** 召唤神之手（5神使一轮后） */
  private spawnGodHand(): void {
    const cam = this.cameras.main;
    const x = Phaser.Math.Clamp(this.player.x, 100, WORLD_W - 100);
    const y = Phaser.Math.Clamp(cam.scrollY + 100, 100, WORLD_H - 100);
    // 神之手血量 = 基础 1800 × 时间缩放 ×（1 + 10% × 天劫次数），上限 20000
    const timeScale = tribulationTimeScale(this.elapsed);
    const hp = Math.min(
      GOD_HAND_STATS.hpCap,
      Math.round(GOD_HAND_STATS.baseHp * timeScale * (1 + this.tribulationCount * TRIBULATION_EXTRA_HP_STEP)),
    );
    this.godHand = new GodHand(this, x, y, hp);
    this.godHand.magicDesolation = this.magicDesolation;
    // 应用时间缩放到伤害
    this.godHand.damage = Math.round(this.godHand.damage * timeScale);
    this.tribulationActive = true;
    this.createTribulationWalls(1500);  // 神之手限制框1500x1500

    // 神之手入场提示（横幅自带屏幕居中，不再需要 getCameraCenter）
    showEventBanner(this, {
      title: '神之手降临', subtitle: '五行齐发，天劫终章', color: COLORS.DANGER,
    });

    this.events.emit('envoy-spawn', { name: '神之手', hp: this.godHand.hp, maxHp: this.godHand.maxHp, element: 'none' as Element });
    this.cameras.main.shake(600, 0.02);
  }

  /** 创建天劫封锁墙（视觉 + 物理边界） */
  /** 创建天劫封锁墙（以主角为中心的固定大小） */
  private createTribulationWalls(size: number = 800): void {
    // 清理旧墙
    for (const w of this.tribulationWalls) w.destroy();
    this.tribulationWalls = [];

    // 以主角为中心的固定大小限制框
    const half = size / 2;
    const x1 = this.player.x - half;
    const y1 = this.player.y - half;
    const x2 = this.player.x + half;
    const y2 = this.player.y + half;

    const wallColor = COLORS.DANGER;
    const g = this.add.graphics();
    g.setDepth(UI_DEPTH.WIDGET);
    g.lineStyle(6, wallColor, 0.9);
    g.fillStyle(wallColor, 0.15);
    // 四面墙
    g.fillRect(x1 - 10, y1 - 30, size + 20, 30);  // 上
    g.fillRect(x1 - 10, y2, size + 20, 30);        // 下
    g.fillRect(x1 - 30, y1 - 10, 30, size + 20);   // 左
    g.fillRect(x2, y1 - 10, 30, size + 20);         // 右
    // 边线发光
    g.lineStyle(4, COLORS.WHITE, 0.8);
    g.strokeRect(x1, y1, size, size);
    this.tribulationWalls.push(g);

    // 设置玩家物理边界
    this.physics.world.setBounds(x1, y1, size, size);
  }

  /** 天劫结束：解除封锁 */
  private endTribulation(): void {
    this.tribulationActive = false;
    this.currentEnvoy = null;
    // 清理墙
    for (const w of this.tribulationWalls) w.destroy();
    this.tribulationWalls = [];
    // 恢复世界边界
    this.physics.world.setBounds(0, 0, WORLD_W, WORLD_H);
    // 重置天劫倒计时
    this.tribulationTimer = this.getTribulationInterval();
    // 隐藏神使血条
    this.events.emit('envoy-dead');
  }

  // ==================== 火行符箓 ====================

  /**
   * 火行符箓推进：飞行 → 爆炸 → 命中窗口。
   *
   * 关键是**用 dt 推进**：原实现每 tick 固定 1/60 步长，速度实际由定时器频率决定，
   * 掉帧时符箓会在半空就炸（见 FIRE_FLY_TIME 处的注释）。
   */
  private updateFireTalismans(dt: number): void {
    if (this.fireTalismans.length === 0) return;

    for (let i = this.fireTalismans.length - 1; i >= 0; i--) {
      const t = this.fireTalismans[i];

      // ---- 爆炸后：等玩家脱离无敌帧再结算（只结算一次）----
      if (t.blast >= 0) {
        t.blast += dt;
        const inRange = Phaser.Math.Distance.Between(t.x, t.y, this.player.x, this.player.y) < FIRE_BLAST_RANGE;
        // takeDamage 返回 true 表示"这一下被吃掉了"（掉血 or 护盾吸收），可以移除；
        // 返回 false 说明玩家还在无敌帧里，留到下帧再判。
        if (inRange && this.player.takeDamage(t.dmg, { x: t.x, y: t.y })) {
          this.removeFireTalisman(i);
          continue;
        }
        if (t.blast >= FIRE_LINGER) this.removeFireTalisman(i);
        continue;
      }

      // ---- 飞行 ----
      t.fly += dt;
      const ang = Phaser.Math.Angle.Between(t.x, t.y, this.player.x, this.player.y);
      t.x += Math.cos(ang) * FIRE_FLY_SPEED * dt;
      t.y += Math.sin(ang) * FIRE_FLY_SPEED * dt;

      // 施法者躲闪（原逻辑：符箓靠近时自己往外挪）
      if (t.caster && !t.caster.isDead) {
        const dCaster = Phaser.Math.Distance.Between(t.caster.x, t.caster.y, t.x, t.y);
        if (dCaster < FIRE_BLAST_RANGE + 50) {
          const esc = Phaser.Math.Angle.Between(t.x, t.y, t.caster.x, t.caster.y);
          t.caster.x += Math.cos(esc) * FIRE_CASTER_FLEE * dt;
          t.caster.y += Math.sin(esc) * FIRE_CASTER_FLEE * dt;
        }
      }

      if (t.fly >= FIRE_FLY_TIME) {
        this.detonateFireTalisman(t);
        continue;
      }
      this.drawFireTalisman(t);
    }
  }

  /** 爆炸：对其它敌人即时结算（敌方符箓会误伤自己人，保留原行为），对玩家走命中窗口 */
  private detonateFireTalisman(t: FireTalisman): void {
    t.blast = 0;
    t.dmg = 60 + this.elapsed * 0.4;
    t.gfx.clear();

    // 冲击环的可见时长与命中窗口对齐，避免出现"看不见的第二段判定"
    const ring = this.add.circle(t.x, t.y, 10, COLORS.ELEMENT_FIRE, 0.6)
      .setStrokeStyle(5, COLORS.LIGHTNING, 1);
    ring.setDepth(WORLD_DEPTH.FX);
    this.tweens.add({
      targets: ring,
      scale: FIRE_BLAST_RANGE / 10,
      alpha: 0,
      duration: FIRE_LINGER * 1000,
      onComplete: () => ring.destroy(),
    });

    // 有意不含神使：天劫战场里的神使不该被小怪的符箓误伤（2026-11-27 核查确认）
    const allEnemies = [
      ...this.enemies.getChildren() as Enemy[],
      ...this.disciples.getChildren() as Disciple[],
      ...this.ancestors.getChildren() as Ancestor[],
    ];
    // 敌方符箓误伤自己人：不是玩家造成的伤害，整段排除（标 `none` 而不是靠默认
    // 的 `other` —— 默认值只负责兜底，不能替敌方伤害顶包）。
    const prevTag = damageStats.setTag('none');
    try {
      for (const e of allEnemies) {
        const d = Phaser.Math.Distance.Between(t.x, t.y, e.x, e.y);
        if (d < FIRE_BLAST_RANGE) {
          const dead = e.takeDamage(t.dmg);
          if (dead) this.dispatchDeath(e);
        }
      }
    } finally {
      damageStats.restoreTag(prevTag);
    }
  }

  /** 绘制符箓本体（红色长方形 + 黄色符文 + 光晕） */
  private drawFireTalisman(t: FireTalisman): void {
    const g = t.gfx;
    const w = 16, h = 22;
    g.clear();
    g.fillStyle(COLORS.DANGER, 1);
    g.fillRect(t.x - w / 2, t.y - h / 2, w, h);
    g.lineStyle(1, COLORS.LIGHTNING, 0.8);
    g.strokeRect(t.x - w / 2, t.y - h / 2, w, h);
    // 黄色符文（上横 / 下横 / 中竖）
    g.fillStyle(COLORS.LIGHTNING, 1);
    g.fillRect(t.x - 2, t.y - 6, 4, 2);
    g.fillRect(t.x - 2, t.y + 4, 4, 2);
    g.fillRect(t.x - 1, t.y - 4, 2, 8);
    // 光晕
    g.fillStyle(COLORS.ELEMENT_FIRE, 0.3);
    g.fillCircle(t.x, t.y, 14);
  }

  private removeFireTalisman(index: number): void {
    this.fireTalismans[index].gfx.destroy();
    this.fireTalismans.splice(index, 1);
  }

  update(time: number, delta: number): void {
    if (this.paused || this.gameOver) return;
    const dt = delta / 1000;
    this.elapsed += dt;
    // 死战 BUFF：最终决战开始后每 DEATH_STRIFE.interval 秒，存活的神使 / 神之手伤害 +10%，
    // 同时叠一层 10% 五行减伤。封顶 maxStacks：没有上限的话拖到 5 分钟就是 ×7，
    // 一局从「打得慢」变成「不可能赢」。
    if (this.finalPhase === 'finalBattle') {
      this.deathStrifeTime += dt;
      while (this.deathStrifeTime >= DEATH_STRIFE.interval) {
        this.deathStrifeTime -= DEATH_STRIFE.interval;
        if (this.deathStrifeStacks >= DEATH_STRIFE.maxStacks) {
          // 到顶：不再累层，也不必再计时（少一个每帧判断）
          this.deathStrifeTime = 0;
          break;
        }
        this.deathStrifeStacks++;
        const mul = this.deathStrifeMul();
        const envoyCut = this.deathStrifeElementReduction(ENVOY_ELEMENT_REDUCTION);
        for (const e of this.envoys.getChildren() as Envoy[]) {
          if (!e.active || e.isDead) continue;
          e.finalBattleDamageMul = mul;
          e.elementReduction = envoyCut;
        }
        if (this.godHand?.active && !this.godHand.isDead) {
          this.godHand.finalBattleDamageMul = mul;
          this.godHand.elementReduction = this.deathStrifeElementReduction(FINAL_GOD_HAND_ELEMENT_REDUCTION);
        }
        const pct = Math.round(this.deathStrifeStacks * DEATH_STRIFE.perStack * 100);
        // 减伤报的是「叠上去的那一层」的累计值，不报合成后的减伤率：
        // 神使与神之手基础减伤不同（25% / 80%），报同一个合成值必然有一边是错的。
        const cutPct = Math.round(this.deathStrifeElementLayer() * 100);
        this.emitFloatText(this.player.x, this.player.y - 92,
          `死战 · 敌方伤害 +${pct}% · 五行减伤 +${cutPct}%`, COLORS.DANGER,
          { size: 15, life: 1.1, vy: -30 });
      }
    }

    // 罡气印记（罡气反震进化）：5 秒不到就过期，到期整条删除。
    // 层数不随时间衰减 —— 断档就得从 1 层重新叠，这是「连续命中」的奖励。
    for (const [k, m] of this.counterMarks) {
      m.timer -= dt;
      if (m.timer <= 0) this.counterMarks.delete(k);
    }

    // 过期领域索引：只影响「闪避是否生效」，到点就丢，不让数组无限长
    if (this.evolvedDrainZones.length > 0) {
      for (let i = this.evolvedDrainZones.length - 1; i >= 0; i--) {
        if (this.elapsed > this.evolvedDrainZones[i].until) this.evolvedDrainZones.splice(i, 1);
      }
      // 进化（草根汲取）：站在自己的领域里持续回血
      this.tickEvolvedDrainRegen(dt);
    }

    // 输入
    let mx = 0, my = 0;
    if (this.cursors.left.isDown || this.wasd.A.isDown) mx -= 1;
    if (this.cursors.right.isDown || this.wasd.D.isDown) mx += 1;
    if (this.cursors.up.isDown || this.wasd.W.isDown) my -= 1;
    if (this.cursors.down.isDown || this.wasd.S.isDown) my += 1;
    // 摇杆输入叠加
    if (this.joystick.isEnabled()) {
      mx += this.joystick.vx;
      my += this.joystick.vy;
    }

    // 找最近敌人（含妖兽、弟子、神使、老祖、神之手）
    const enemies = this.enemies.getChildren() as Enemy[];
    const disciples = this.disciples.getChildren() as Disciple[];
    const envoys = this.envoys.getChildren() as Envoy[];
    const ancestors = this.ancestors.getChildren() as Ancestor[];
    // 五类目标同权重，取平方距离最小者（平方比较等价于距离比较，省开方）。
    // 这里刻意不再把四组展开成一个临时数组：目标数可达数百，每帧复制一次数组
    // 会产生可观的分配与遍历开销。
    const px = this.player.x;
    const py = this.player.y;
    // 最近目标用标量暂存，循环结束后只构造一次 Vector2。
    // 原实现在每次刷新最近目标时都 new 一个 Vector2，目标按距离递增排列时
    // 一帧可达目标数次分配（上限 200+）。
    let nearestX = 0;
    let nearestY = 0;
    let nearestDist = Infinity;

    // 一次遍历同时完成两件事：收集本帧全部目标（供先天灵宝做范围判定），
    // 并求出最近目标（供玩家瞄准）。原实现把这两件事分开做了两遍，
    // 而且 updateSpiritTreasures 内部还又扫了一遍，等于每帧对同一批实体遍历三次。
    const allTargets = this.spiritTargetBuf;
    allTargets.length = 0;
    const consider = (list: SpiritTarget[]): void => {
      for (let i = 0; i < list.length; i++) {
        const t = list[i];
        allTargets.push(t);
        const dx = t.x - px;
        const dy = t.y - py;
        const d = dx * dx + dy * dy;
        if (d < nearestDist) {
          nearestDist = d;
          nearestX = t.x;
          nearestY = t.y;
        }
      }
    };
    consider(enemies);
    consider(disciples);
    consider(envoys);
    consider(ancestors);
    // 神之手不加入 allTargets：灵宝的范围判定原本就不含它，保持行为不变
    if (this.godHand) {
      const gh = this.godHand;
      const dx = gh.x - px;
      const dy = gh.y - py;
      const d = dx * dx + dy * dy;
      if (d < nearestDist) {
        nearestDist = d;
        nearestX = gh.x;
        nearestY = gh.y;
      }
    }
    const nearest = nearestDist === Infinity ? null : new Phaser.Math.Vector2(nearestX, nearestY);

    // 更新玩家
    this.player.update(dt, mx, my, nearest);

    // 剑灵随行：绕玩家转 + 自动索敌开火。
    // 放在玩家更新之后，是为了让剑灵跟的是**这一帧**的位置而不是上一帧的。
    this.swordSpirits.update(dt, this.player.x, this.player.y, nearest);
    // 进化（剑灵随行）：低于 10% 生命时献祭一只回 20%，可以连续触发到一只不剩
    const spiritHealed = this.swordSpirits.tickEvolution(
      this.player.hp / Math.max(1, this.player.stats.maxHp),
      this.player.stats.maxHp,
      (amount) => {
        const before = this.player.hp;
        this.player.heal(amount);
        return this.player.hp - before;
      },
    );
    if (spiritHealed > 0) {
      this.emitFloatText(
        this.player.x, this.player.y - 68, `剑灵献祭 +${Math.round(spiritHealed)}`,
        ELEMENT_COLORS.wood, { size: 13, life: 0.8, vy: -42 },
      );
    }

    // 氪命爆种的战斗持续时间由 UIScene 按界面 dt 推进（暂停 / 弹窗期间也不脱钩）。

    // 火行符箓（飞行 / 爆炸 / 命中窗口）—— 与帧率无关
    this.updateFireTalismans(dt);

    // 更新敌人
    for (const e of enemies) {
      e.update(dt, this.player.x, this.player.y);
      // 生锈debuff倒计时
      this.tickRustDebuff(e, dt);
      // 引雷印到期引爆（必须在 update 之后：倒计时是在 update 里推进的）
      this.consumeThunderMark(e);
    }
    // 更新弟子
    for (const d of disciples) {
      d.update(dt, this.player.x, this.player.y);
      this.tickRustDebuff(d, dt);
      this.consumeThunderMark(d);
    }
    // 更新神使
    for (const en of envoys) {
      en.update(dt, this.player.x, this.player.y);
      this.tickRustDebuff(en, dt);
      this.consumeThunderMark(en);
    }

    // 死亡清理：中毒/燃烧等持续伤害致死的情况。
    // 必须遍历快照：onEnemyDeath/onDiscipleDeath 会 destroy 实体并从组里移除，
    // 直接遍历组内部数组会因 splice 前移而跳过紧随其后的死亡实体（同帧只清理一半）。
    for (const e of this.snapshotOf(enemies)) {
      if (e.isDead) this.onEnemyDeath(e);
    }
    for (const d of this.snapshotOf(disciples)) {
      if (d.isDead) this.onDiscipleDeath(d);
    }
    if (this.currentEnvoy && this.currentEnvoy.isDead) {
      this.onEnvoyDeath();
    }
    // 老祖更新和死亡检测
    const ancestorList = this.ancestors.getChildren() as Ancestor[];
    for (const a of ancestorList) {
      a.update(dt, this.player.x, this.player.y);
      this.consumeThunderMark(a);
      if (a.isDead) this.onAncestorDeath(a);
    }
    // 神之手更新和死亡检测
    if (this.godHand) {
      this.godHand.update(dt, this.player.x, this.player.y);
      // 生锈debuff倒计时
      this.tickRustDebuff(this.godHand, dt);
      this.consumeThunderMark(this.godHand);
      if (this.godHand.isDead) {
        this.onGodHandDeath();
      } else {
        // 绘制神之手操纵五行神使的线
        if (!this.puppetLines) {
          this.puppetLines = this.add.graphics();
          this.puppetLines.setDepth(WORLD_DEPTH.ENEMY_BODY);
        }
        this.puppetLines.clear();
        const lineColors: Record<Element, number> = {
          metal: COLORS.WHITE, wood: COLORS.GREEN, water: COLORS.BLACK,
          fire: COLORS.DANGER, earth: COLORS.TEXT_GOLD, none: COLORS.WHITE,
        };
        for (const envoy of this.envoys.getChildren() as Envoy[]) {
          if (!envoy.active || envoy.isDead) continue;
          const color = lineColors[envoy.element] ?? COLORS.WHITE;
          this.puppetLines.lineStyle(2, color, 0.6);
          this.puppetLines.beginPath();
          this.puppetLines.moveTo(this.godHand.x, this.godHand.y);
          this.puppetLines.lineTo(envoy.x, envoy.y);
          this.puppetLines.strokePath();
        }
        // 更新神之手血条
        this.events.emit('envoy-update', { hp: this.godHand.hp, maxHp: this.godHand.maxHp });
        // 巨石碰撞玩家
        const rockPositions = this.godHand.getRockPositions();
        for (const rp of rockPositions) {
          const d = Phaser.Math.Distance.Between(rp.x, rp.y, this.player.x, this.player.y);
          if (d < 20) {
            const hit = this.player.takeDamage(this.godHand.damage * 2, { x: rp.x, y: rp.y });
            // 伤害被无敌帧/护盾吃掉时不追加眩晕，否则「挡下了却还被定住」
            if (hit) this.applyPlayerDebuff(this.player, 'stun', 0.5);
          }
        }
        // 手动检测投射物命中神之手
        const gh = this.godHand;
        for (const p of this.projBuf) {
          if (!(p as any).active) continue;
          if ((p as any).fromEnemy) continue;
          const d = Phaser.Math.Distance.Between(p.x, p.y, gh.x, gh.y);
          if (d < gh.radius) {
            // 神之手的命中在 update 里手动检测，早已脱离弹体发射时的调用栈 ——
            // 来源按弹体自带分类（普攻 / 法术 / 万剑游匣飞剑）。
            if (p instanceof SpellProjectile) {
              const wasRooted = p.freezeOnHit && p.bonusVsRooted && this.isRooted(gh);
              const prevTag = damageStats.setTag(p.sourceTag, p.sourceKey ?? undefined, p.sourceLabel ?? undefined);
              try {
                p.onHit(gh as any);
                gh.setAttackElement(p.element);
                const dead = gh.takeDamage(p.damage);
                this.onEnemyHit(gh as any, ELEMENT_COLORS[p.element], 1.0, p.element);
                if (!dead && wasRooted && (gh.lastHitDamage ?? 0) > 0) {
                  gh.setAttackElement(p.element);
                  gh.takeDamage(p.damage);
                  this.onEnemyHit(gh as any, ELEMENT_COLORS[p.element], 1.0, p.element);
                  this.emitFloatText(gh.x, gh.y - 60, '寒针追伤', ELEMENT_COLORS[p.element], {
                    size: 12, life: 0.6, vy: -42,
                  });
                }
              } finally {
                damageStats.restoreTag(prevTag);
              }
            } else {
              const prevTag = damageStats.setTag(p.sourceTag, p.sourceKey ?? undefined, p.sourceLabel ?? undefined);
              try {
                (p as Projectile).onHit(gh as any, []);
                gh.setAttackElement('none');
                gh.takeDamage((p as Projectile).damage);
                this.onEnemyHit(gh as any, COLORS.LIGHTNING);
                this.applyBasicAttackThunderMark(gh);
              } finally {
                damageStats.restoreTag(prevTag);
              }
            }
          }
        }
      }
    }

    // 每帧填充一次投射物缓冲，供神之手 / 游龙 / 石柱等碰撞检测复用
    this.refillProjBuf();

    // 法宝稀有特效触发
    this.updateTreasureSpecials(dt);

    // 法宝自动合成检查（每3秒）
    this.synthesisTimer -= dt;
    if (this.synthesisTimer <= 0) {
      this.synthesisTimer = 3;
      this.checkAutoSynthesis();
    }

    // 法宝移速/防御属性应用（每帧更新）
    this.applyTreasurePassiveStats();

    // 先天灵宝更新（复用本帧已算好的最近目标与目标列表，不再重复扫描）
    this.updateSpiritTreasures(dt, nearest, allTargets);

    // 龙形召唤物更新（木行游龙 / 水行蛟龙共用同一个数组与同一套逻辑）
    if (this.woodDragons.length > 0) {
      const dragons = this.woodDragons;
      for (let i = dragons.length - 1; i >= 0; i--) {
        const d = dragons[i];
        if (d.isDead) {
          d.destroy();
          dragons.splice(i, 1);
          continue;
        }
        if (this.godHand) d.updateHome(this.godHand.x, this.godHand.y);
        d.update(dt, this.player.x, this.player.y);
        // 生锈debuff倒计时
        this.tickRustDebuff(d, dt);
        this.consumeThunderMark(d);
        if (d.isDead) {
          d.destroy();
          dragons.splice(i, 1);
          continue;
        }
        // 冲撞碰撞：伤害 +5 是「冲撞」本身的固定值，附加状态按变体分流 ——
        // 木行游龙挂 2 秒撕裂，水行蛟龙挂 1 层锈蚀（护甲越打越薄，与它主人同一条线）
        const dist = Phaser.Math.Distance.Between(d.x, d.y, this.player.x, this.player.y);
        if (dist < 20 && !d.hitPlayer) {
          this.player.takeDamage(d.damage + 5, { x: d.x, y: d.y });
          if (d.variant === 'water') {
            this.player.applyRust(1);
          } else {
            this.applyPlayerDebuff(this.player, 'tear', 2);
          }
          d.hitPlayer = true;
        }
        // 玩家投射物 vs 游龙（复用同一帧缓冲，原实现在每条游龙内重建一次数组）
        for (const p of this.projBuf) {
          if (!(p as any).active || (p as any).scene === null) continue;
          if ((p as any).fromEnemy) continue;
          const pd = Phaser.Math.Distance.Between(p.x, p.y, d.x, d.y);
          if (pd < 16) {
            // 同神之手：命中判定在 update 里，来源取弹体自带分类
            if (p instanceof SpellProjectile) {
              // 免疫项由 WoodDragon 自己维护：木行游龙 = 木/土，水行蛟龙 = 水
              if (d.isImmuneTo(p.element)) continue;
              // 追伤判定必须在 `onHit` 之前：onHit 会施加本发的定身。
              const wasRooted = p.freezeOnHit && p.bonusVsRooted && this.isRooted(d);
              const projDmg = p.damage;  // 先保存伤害值
              const projDead = p.onHit(d as any);
              const mul = elementMultiplier(p.element, d.element);
              const prevTag = damageStats.setTag(p.sourceTag, p.sourceKey ?? undefined, p.sourceLabel ?? undefined);
              let dead = false;
              try {
                dead = d.takeDamage(projDmg * mul, p.element);
                if (!dead && wasRooted) {
                  const extraDead = d.takeDamage(projDmg * mul, p.element);
                  if (extraDead) dead = true;
                }
                if (!dead) this.applyThunderMark(d, p.element);
              } finally {
                damageStats.restoreTag(prevTag);
              }
              if (dead) { d.isDead = true; break; }
              if (projDead) continue;  // 投射物已销毁，跳过后续
            } else if (p instanceof Projectile) {
              const projDmg = (p as Projectile).damage;
              (p as Projectile).onHit(d as any, []);
              const prevTag = damageStats.setTag(p.sourceTag, p.sourceKey ?? undefined, p.sourceLabel ?? undefined);
              let dead = false;
              try {
                dead = d.takeDamage(projDmg);
                if (!dead) this.applyBasicAttackThunderMark(d);
              } finally {
                damageStats.restoreTag(prevTag);
              }
              if (dead) { d.isDead = true; break; }
            }
          }
        }
      }
    }

    // 商店提示冷却
    if (this.shopTipCooldown > 0) this.shopTipCooldown -= dt;
    // 特殊坊市离开冷却
    if (this.specialShopCooldown > 0) this.specialShopCooldown -= dt;

    // 更新投射物（出界判断改用相机视野 + 边距）
    const cam = this.cameras.main;
    const outMinX = cam.scrollX - PROJECTILE_CULL_MARGIN, outMaxX = cam.scrollX + viewW(this) + PROJECTILE_CULL_MARGIN;
    const outMinY = cam.scrollY - PROJECTILE_CULL_MARGIN, outMaxY = cam.scrollY + viewH(this) + PROJECTILE_CULL_MARGIN;
    const projs = this.projectiles.getChildren() as Projectile[];
    for (const p of projs) {
      p.update(dt, enemies);
      if (p.active && (p.x < outMinX || p.x > outMaxX || p.y < outMinY || p.y > outMaxY)) {
        p.destroy();
      }
    }

    // 更新五行法术投射物
    const spellProjs = this.spellProjectiles.getChildren() as SpellProjectile[];
    for (const p of spellProjs) {
      // 给木行神使符箓设置玩家位置（用于追踪）
      if ((p as any).isWoodTalisman) {
        (p as any).playerPos = { x: this.player.x, y: this.player.y };
      }
      p.update(dt);
      // 回旋炎波要能一直飞到地图墙 / 天劫封锁墙再弹回来 —— 「视野 + 300px」这条
      // 会在地图墙之前把它销毁，于是「撞墙反弹」永远看不到。它有自己的硬寿命
      // （首次反弹后 3 秒），不需要这条兜底。
      if (!p.isBouncingSword
        && p.active && (p.x < outMinX || p.x > outMaxX || p.y < outMinY || p.y > outMaxY)) {
        p.destroy();
      }
    }

    // 更新土墙 + 抵挡敌方投射物
    const walls = this.earthWalls.getChildren() as EarthWall[];
    for (const w of walls) {
      w.update(dt);
      // 接触伤害：贴着墙的敌人每秒吃一次「本法术面板伤害」
      if (w.damage > 0) {
        w.damageTimer -= dt;
        if (w.damageTimer <= 0) {
          w.damageTimer = EARTH_WALL_DAMAGE_INTERVAL;
          this.dealEarthWallDamage(w);
        }
      }
      // 检测敌方投射物碰撞
      if (w.blockCharges > 0) {
        const spellProjs = this.spellProjectiles.getChildren() as SpellProjectile[];
        for (const p of spellProjs) {
          if (!(p as any).fromEnemy) continue;
          if (!p.active) continue;
          const d = Phaser.Math.Distance.Between(w.x, w.y, p.x, p.y);
          if (d < 24) {
            // 抵挡特效
            const fx = this.add.circle(p.x, p.y, 6, COLORS.ELEMENT_EARTH, 0.8);
            fx.setDepth(WORLD_DEPTH.FX_TOP);
            this.tweens.add({ targets: fx, scale: 2, alpha: 0, duration: 300, onComplete: () => fx.destroy() });
            // 有化镜为刃时，这一发不是消失而是被弹回去（墙照样消耗一次抵挡次数）
            const deflected = this.player ? this.tryDeflectProjectile(p, this.player) : false;
            if (!deflected) p.cancel();
            w.blockCharges--;
            break;
          }
        }
      }
    }

    // 更新商店
    const shops = this.shops.getChildren() as Shop[];
    for (const s of shops) {
      s.update(dt);
    }

    // 坊市指引箭头：按玩家当前位置重算朝向与落点
    this.updateShopArrows(dt);

    // 更新火焰漩涡
    const vortices = this.fireVortices.getChildren() as FireVortex[];
    // 复用缓冲区，避免每帧新建数组
    const allEnemiesForVortex = this.vortexTargetBuf;
    allEnemiesForVortex.length = 0;
    for (let i = 0; i < enemies.length; i++) allEnemiesForVortex.push(enemies[i]);
    for (let i = 0; i < disciples.length; i++) allEnemiesForVortex.push(disciples[i]);
    for (let i = 0; i < envoys.length; i++) allEnemiesForVortex.push(envoys[i]);
    for (const v of vortices) {
      v.update(dt);
      if (v.kind === 'water') {
        // 水行漩涡是神之手留下的场地危险：打玩家、拖玩家（玩家没有统计 sink）
        v.applyEffectToPlayer(this.player, dt);
      } else {
        // 火焰漩涡是法术落地后的持续场域，逐帧在 update 里结算，不在 spell-effects
        // 的同步栈内 —— 每个漩涡每帧设一次标签，退出即恢复。
        const prevTag = damageStats.setTag('spell', v.sourceKey ?? undefined, v.sourceLabel ?? undefined);
        try {
          v.applyEffect(allEnemiesForVortex, dt);
        } finally {
          damageStats.restoreTag(prevTag);
        }
      }
    }

    // 地面场域（冰面 / 沧溟引潮）：有效期与结算全走 update(dt)。
    // 目标列表直接复用上面那一份 —— 同一帧内敌人集合没有变化，不必再收集一次。
    for (const p of this.frostPatches) p.update(dt, allEnemiesForVortex as FrostTarget[]);
    // 冰面到期后自行淡出并把 active 置 false；剔除时结算融化霜爆。
    // 场景 shutdown 时 frostPatches 直接清空、不走这里，因此不会在退场时误伤。
    for (let i = this.frostPatches.length - 1; i >= 0; i--) {
      const p = this.frostPatches[i];
      if (p.active) continue;
      this.frostPatches.splice(i, 1);
      this.meltFrostPatch(p);
    }
    for (const f of this.pullFields) f.update(dt, allEnemiesForVortex);
    for (let i = this.pullFields.length - 1; i >= 0; i--) {
      if (!this.pullFields[i].active) this.pullFields.splice(i, 1);
    }
    // 沧溟引潮：站在场内按层数节奏驱散 debuff（基础机制，不需要进化）
    this.updatePullFieldDispel(dt);

    // 更新灵石。**倒序遍历**：贴脸必收会当场销毁并移出组，
    // 正序循环在 `setActive(false)` 之外还会跳过后继元素。
    // 超过软上限时全部强制吸附，快速回落到上限内（经验不会损失）。
    const gems = this.gems.getChildren() as XPGem[];
    const gemsOverCap = gems.length > GEM_SOFT_CAP;
    for (let i = gems.length - 1; i >= 0; i--) {
      const g = gems[i];
      if (!g.active) continue;
      if (gemsOverCap) g.forceAttract();
      if (g.update(dt, this.player.x, this.player.y, this.stats.pickupRange)) {
        this.collectGem(g);
      }
    }

    // 命中火花推进与回收
    this.updateHitParticles(dt);
    // 伤害飘字推进与回收
    this.updateFloatTexts(dt);
    // 玩家身上的 debuff 附着特效（常驻形状只改属性，粒子走上面这个共享池）
    this.debuffAura.update(dt, this.player);

    // 磁场领域持续伤害（对妖兽、弟子、老祖、神使都生效；伤害随境界等级成长）
    const auraDmg = this.stats.auraDamage * levelAuraScale(this.level) * dt;
    if (auraDmg > 0) {
      /**
       * 对一组实体施加磁场范围伤害。
       * @param list 实体数组
       * @param damage 施加的伤害
       * @param onDeath 死亡回调，接收死亡的实体
       * @param ignoreReduction 是否无视减伤（神使专用）
       */
      const applyAura = (
        list: unknown[],
        damage: number,
        onDeath: (entity: never) => void,
        ignoreReduction = false,
      ) => {
        // 遍历快照：onDeath 会 destroy 实体并从组内部数组 splice 掉（见 snapshotOf 注释）
        for (const item of this.snapshotOf(list)) {
          const ent = item as { x: number; y: number; takeDamage: (a: number, b?: boolean) => boolean };
          const d = Phaser.Math.Distance.Between(this.player.x, this.player.y, ent.x, ent.y);
          if (d >= this.stats.auraRange) continue;
          const dead = ignoreReduction ? ent.takeDamage(damage, true) : ent.takeDamage(damage);
          if (dead) onDeath(item as never);
        }
      };
      // 口径：磁场领域光环是每帧的被动光环，归「其他·派生」（不是普攻弹体，
      // 也不是雷链）。整段一次 set/restore，上界 200 敌 × 60Hz 也不产生额外闭包。
      const prevTag = damageStats.setTag('other', 'aura', '磁场光环');
      try {
        applyAura(enemies, auraDmg, (e) => this.onEnemyDeath(e));
        applyAura(disciples, auraDmg, (d) => this.onDiscipleDeath(d));
        applyAura(ancestors, auraDmg, (a) => this.onAncestorDeath(a));
        // 神使的 takeDamage 第二参数表示无视减伤
        applyAura(envoys, auraDmg, () => this.onEnvoyDeath(), true);
      } finally {
        damageStats.restoreTag(prevTag);
      }
    }

    // ===== 敌人生成（天劫期间/最终阶段停止普通生成） =====
    if (!this.tribulationActive && this.finalPhase === 'none') {
      this.spawnTimer -= dt;
      if (this.spawnTimer <= 0) {
        // 生成间隔随时间缩短（放缓：原 60s 下限，改 90s）
        const interval = Math.max(0.4, 1.8 - this.elapsed / 90);
        this.spawnTimer = interval;
        // 一次生成数量（放缓：原 30s +1，改 40s +1）
        const count = 1 + Math.floor(this.elapsed / 40);
        // 达上限则跳过本轮（不清空计时器，下个周期继续尝试）
        for (let i = 0; i < count; i++) {
          if (this.enemies.countActive() >= MAX_ACTIVE_ENEMIES) break;
          this.spawnEnemy();
        }
      }

      // 弟子生成（每 12~18 秒一个，天劫期间不生成）
      this.discipleTimer -= dt;
      if (this.discipleTimer <= 0) {
        this.discipleTimer = DISCIPLE_SPAWN_MIN_SECONDS
          + Math.random() * (DISCIPLE_SPAWN_MAX_SECONDS - DISCIPLE_SPAWN_MIN_SECONDS);
        // 弟子不会自然消亡，长局会持续累积，故同样封顶
        if (this.disciples.countActive() < MAX_ACTIVE_DISCIPLES) this.spawnDisciple();
      }

      // boss 生成（每 90 秒，天劫期间不生成）
      this.bossTimer += dt;
      if (this.bossTimer >= BOSS_SPAWN_INTERVAL_SECONDS && !this.bossSpawned) {
        this.bossTimer = 0;
        this.spawnBoss();
      }

      // 商店生成（基础间隔 + 消费惩罚，天劫期间不生成）
      this.shopTimer -= dt;
      if (this.shopTimer <= 0) {
        this.shopTimer = SHOP_SPAWN_INTERVAL + this.shopIntervalBonus;
        this.spawnShop();
      }

      // 蓝色坊市生成（固定 3 分钟，不吃普通坊市的消费惩罚：它卖的不是同一类东西）
      this.blueShopTimer -= dt;
      if (this.blueShopTimer <= 0) {
        this.blueShopTimer = BLUE_SHOP_SPAWN_INTERVAL;
        this.spawnBlueShop();
      }
    }

    // ===== 天劫系统（最终阶段停止天劫）=====
    if (this.finalPhase === 'none') {
      if (!this.tribulationActive) {
        this.tribulationTimer -= dt;
        if (this.tribulationTimer <= 0) {
          if (this.envoyRoundKills >= ENVOYS_PER_ROUND) {
            this.spawnGodHand();
          } else {
            this.spawnEnvoy();
          }
        }
      } else {
        if (this.currentEnvoy && !this.currentEnvoy.active) {
          this.onEnvoyDeath();
        } else if (this.currentEnvoy) {
          this.events.emit('envoy-update', { hp: this.currentEnvoy.hp, maxHp: this.currentEnvoy.maxHp });
        }
      }
    }

    // 同步 UI 数据。
    // 原实现每帧全量推送（含 spells.map / getPlayerDebuffs 的分配），
    // 现改为：等级/击杀/法术等离散状态变化时立即推送，其余连续值按固定频率节流。
    const discreteKey = `${this.level}|${this.kills}|${this.coin}|${this.tribulationActive}|${this.tribulationCount}`
      + `|${this.currentBoss ? 1 : 0}|${this.stats.spells.length}|${this.finalPhase}`;
    this.uiEmitTimer -= dt;
    if (discreteKey === this.lastUiDiscreteKey && this.uiEmitTimer > 0) {
      return;
    }
    this.uiEmitTimer = UI_EMIT_INTERVAL;
    this.lastUiDiscreteKey = discreteKey;

    this.events.emit('ui-update', {
      hp: this.player.hp,
      maxHp: this.stats.maxHp,
      level: this.level,
      xp: this.xp,
      xpToNext: this.xpToNext,
      time: this.elapsed,
      kills: this.kills,
      coin: this.coin,
      boss: this.currentBoss ? { hp: this.currentBoss.hp, maxHp: this.currentBoss.maxHp } : null,
      spells: this.stats.spells.map(s => ({ id: s.id, element: s.element, name: s.name })),
      debuffs: this.getPlayerDebuffs(),
      tribulation: {
        active: this.tribulationActive,
        timer: Math.max(0, this.tribulationTimer),
        count: this.tribulationCount,
        envoy: this.currentEnvoy ? {
          hp: this.currentEnvoy.hp,
          maxHp: this.currentEnvoy.maxHp,
          name: this.currentEnvoy.name,
          element: this.currentEnvoy.element,
        } : null,
      },
    });
  }
}

// 引入颜色字符串（用于升级卡）
import { COLOR_STR } from '../utils/colors';

import { WORLD_DEPTH, UI_DEPTH } from '../utils/depth';