/**
 * 颜色调色板 - 修仙界主题
 * 所有 UI 和实体颜色集中管理，方便统一调整风格
 * 五行色值的单一来源为 systems/ElementSystem（相克表与色值同处一文件）
 */
import { ELEMENT_COLORS, ELEMENT_COLOR_STR } from '../systems/ElementSystem';

export const COLORS = {
  // 背景
  BG_DARK: 0x0a0e1a,
  BG_MID: 0x141b2e,
  BG_LIGHT: 0x1e2a44,

  // 玩家老雷 - 磁场转动主题（青蓝色系）
  PLAYER: 0x4dd0e1,
  PLAYER_GLOW: 0x00e5ff,
  PLAYER_AURA: 0x80deea,
  PLAYER_DASH: 0xffffff,

  // 放电（雷电）
  LIGHTNING: 0xffeb3b,
  LIGHTNING_CORE: 0xffffff,
  LIGHTNING_GLOW: 0xfff176,

  /**
   * 引雷印的青雷。
   *
   * 引雷印改木行后不能再用 `LIGHTNING`（亮黄）= 玩家的放电主色：
   * 同屏出现两套黄雷时，「哪一道是引雷印炸的」就分不出来。
   * 青碧色与木行主色（`ELEMENT_COLORS.wood` 的 #66bb6a）同族但更冷，
   * 压在宣纸底 `#ded5c2` 上仍然读得出，也不会和玩家的青蓝系撞色。
   */
  JADE_LIGHTNING: 0x3fd8c8,

  // 磁场领域
  MAGNETIC: 0x7c4dff,
  MAGNETIC_GLOW: 0xb388ff,

  // 妖兽
  ENEMY_RABBIT: 0xe0e0e0,   // 妖兔 - 灰白
  ENEMY_SNAKE: 0x66bb6a,    // 石蟒 - 绿
  ENEMY_WOLF: 0x90a4ae,     // 灵狼 - 钢灰
  ENEMY_BAT: 0xab47bc,      // 妖蝠 - 紫
  ENEMY_BOSS: 0x1a1a1a,     // 妖兽统领 - 黑色
  ENEMY_CRAB: 0x5f9ab0,     // 玄水蟹 - 水青（概念色，实际用 EnemyArt.SKIN）
  ENEMY_OWL: 0xd9b44a,      // 雷羽枭 - 赭金
  ENEMY_TOAD: 0x7d8a3f,     // 泥沼蟾 - 苔绿

  // 灵石（经验）
  GEM: 0x26c6da,
  GEM_GLOW: 0x80deea,

  // UI
  WHITE: 0xffffff,
  BLACK: 0x000000,
  /** 危险 / 伤害类强调红（与血条填充色 HP_FILL 不同值，勿混用） */
  DANGER: 0xff5252,

  /**
   * 统计面板的雾 / 裂缝光主色（紫）。
   * 伤害统计原本用亮黄（LIGHTNING），和法宝的金色雾在并排时分不清；紫与两者都拉得开。
   * 数值与 `COLOR_STR.PURPLE` 同源。
   */
  PURPLE: 0xb388ff,
  /** 信息类浅蓝（提示文字、护盾类特效） */
  INFO: 0x4fc3f7,
  /**
   * 蓝色坊市的实体与指引箭头色。
   * 比 `INFO` 深两档：坊市画在宣纸底 `#ded5c2` 上，浅蓝压在这个底色上几乎看不见；
   * 面板内部仍用 `INFO`（深色底需要更亮的蓝才读得清）。
   */
  SHOP_BLUE: 0x1565c0,
  /** 通用正向绿（回复、成功） */
  GREEN: 0x66bb6a,
  /** 皮肤色（像素小人） */
  SKIN: 0xffe0b2,
  HP_BG: 0x37474f,
  HP_FILL: 0xef5350,
  HP_FILL_LOW: 0xd32f2f,
  XP_BG: 0x37474f,
  XP_FILL: 0x26c6da,
  TEXT: 0xffffff,
  TEXT_DIM: 0xb0bec5,
  TEXT_GOLD: 0xffd54f,
  /** 暴击飘字的前缀闪电：正红（数字仍是金色，符号要跳出来才读得出「这一发暴了」） */
  CRIT_SYMBOL: 0xff3d3d,
  TEXT_CYAN: 0x4dd0e1,
  /**
   * 「仙品 · 四阶」的品阶色（紫）。
   * 与八阶仙品的金色成对出现：两者 rarity 都是 epic，靠这一色区分
   * 「只能叠 4 次」与「能叠 8 次」，见 `ui/UpgradeCard.rarityColor`。
   */
  TEXT_TIER4: 0xb388ff,

  // 升级卡
  CARD_BG: 0x1e2a44,
  CARD_BORDER: 0x4dd0e1,
  CARD_HOVER: 0x3949ab,

  // 地形
  MOUNTAIN: 0x263238,
  MOUNTAIN_LIGHT: 0x37474f,
  GRID: 0x1a2332,

  // ===== 五行 =====
  // 单一来源为 ElementSystem（相克表与色值同处一文件），此处派生避免重复定义
  ELEMENT_NONE: ELEMENT_COLORS.none,
  ELEMENT_METAL: ELEMENT_COLORS.metal,   // 金 - 金黄
  ELEMENT_WOOD: ELEMENT_COLORS.wood,     // 木 - 翠绿
  ELEMENT_EARTH: ELEMENT_COLORS.earth,   // 土 - 赭石
  ELEMENT_WATER: ELEMENT_COLORS.water,   // 水 - 湛蓝
  ELEMENT_FIRE: ELEMENT_COLORS.fire,     // 火 - 烈焰橙
} as const;

/** 主题色字符串版本（用于 Phaser 文本 fill） */
export const COLOR_STR = {
  WHITE: '#ffffff',
  CYAN: '#4dd0e1',
  GOLD: '#ffd54f',
  RED: '#ef5350',
  GREEN: '#66bb6a',
  PURPLE: '#b388ff',
  DIM: '#b0bec5',
  METAL: ELEMENT_COLOR_STR.metal,
  WOOD: ELEMENT_COLOR_STR.wood,
  EARTH: ELEMENT_COLOR_STR.earth,
  WATER: ELEMENT_COLOR_STR.water,
  FIRE: ELEMENT_COLOR_STR.fire,
};
