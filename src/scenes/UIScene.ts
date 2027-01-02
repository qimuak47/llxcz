import { viewW, viewH, applyRenderScale } from '../utils/render';
/**
 * UIScene - HUD 覆盖层
 * 显示：血条、经验条、等级、计时、击杀数、boss 血条、五行法术、天劫倒计时、神使血条
 */
import { paintChamfer, CINE_GOLD, CINE_GOLD_HEX, CINE_BRIGHT_GOLD, CINE_IVORY } from '../ui/CinematicStyle';

/**
 * 电影风小底板：数值格 / 法术卡 / 法宝格 / 详情块共用同一配方。
 *
 * 旧配方是「深蓝玻璃 + 圆角 8 + 亮色描边」，一块块叠在暗金框里像贴了一屏便利贴。
 * 现在统一成切角墨底 + 1px 金细线，颜色只留左侧竖条（元素 / 品级 / 类别），
 * 这样「哪一格是什么」靠一条色带就能读出来，而不是靠整块底发蓝还是发黄。
 */
function paintCinePlate(
  g: Phaser.GameObjects.Graphics,
  x: number, y: number, w: number, h: number,
  opts: { color?: number; cut?: number; selected?: boolean; selectedStroke?: number; bar?: boolean } = {},
): void {
  const cut = Math.min(opts.cut ?? 6, Math.min(w, h) / 3);
  paintChamfer(g, x, y, w, h, {
    cut,
    fill: 0x0b0f10,
    fillAlpha: 0.72,
    stroke: opts.selected ? (opts.selectedStroke ?? 0xffffff) : 0xc9a86a,
    strokeAlpha: opts.selected ? 0.85 : 0.16,
    lineWidth: opts.selected ? 1.4 : 1,
    shadow: false,
  });
  if (opts.color && opts.bar !== false) {
    g.fillStyle(opts.color, opts.selected ? 0.95 : 0.8);
    g.fillRect(x + 1.2, y + Math.min(8, h * 0.18), 1.8, h - Math.min(8, h * 0.18) * 2);
  }
}

import Phaser from 'phaser';
import { MAGNETIC_BURST_COOLDOWN, MAGNETIC_BURST_DURATION, basicAttackDamageOf } from '../systems/PlayerGrowth';
import { COLORS } from '../utils/colors';
import { Element, ELEMENT_COLORS, ELEMENT_NAMES } from '../systems/ElementSystem';
import type { Treasure } from '../systems/TreasureSystem';
import { TREASURE_POOL, GRADE_NAMES, GRADE_COLORS, getTreasureSpellBonus, treasureGradeFullName, isFragileTreasure, FRAGILE_TAG_LABEL } from '../systems/TreasureSystem';
import { createFragileSeal } from '../ui/FragileSeal';
import {
  RECIPES, executeSynthesis, checkSynthesizable,
  pendantSubstituteRecipes, canSubstituteWithPendant, PENDANT_SUBSTITUTE_BASE_IDS,
  PENDANT_TREASURE_ID, Recipe,
} from '../systems/SynthesisSystem';
import { SaveSystem } from '../systems/SaveSystem';
import { COUNTER_PALM, frostMeltRatioForStacks, EVOLVED, DRAIN_LIFESTEAL_CAP_PER_STACK } from '../systems/SpellConstants';
import { SPIRIT_TREASURE_POOL, MELT_VALUES, meltValueOf, SpiritTreasureId } from '../systems/SpiritTreasureSystem';
import { spiritTreasureIconTexture } from '../entities/SpiritTreasureArt';
import {
  getSpellDamage, getSpellHeal, getSpellInterval, spellStackCap, PlayerStats, UPGRADE_POOL,
} from '../systems/UpgradeSystem';
import type { Player } from '../entities/Player';
import { upgradeIcon } from '../ui/UpgradeIcon';
import { bounceCountFor, volleyCountFor, pullDispelIntervalFor, getTriggerCooldown } from '../systems/SpellRuntime';
import { damageStats } from '../systems/DamageStats';
import { layoutDamagePanel } from '../ui/DamageBreakdown';
import { DamagePanelView } from '../ui/DamagePanelView';
import { formatTime, wrapByChars, fmtNum } from '../utils/format';
import { getSafeViewport, invalidateSafeAreaCache } from '../utils/safeArea';
import { createIconButton, IconButtonHandle } from '../ui/IconButton';
import { createKeycap, shouldShowKeyboardHints } from '../ui/Keycap';
import { bakeCanvasTexture } from '../utils/artCache';
import { tryConsumeGuideHint } from '../systems/TutorialHints';
import { sampleMilestoneFx, MILESTONE_FX_TUNING } from '../systems/SpellMilestone';
import type { SpellMilestoneEventPayload } from '../systems/UpgradeCelebration';

/**
 * 纯绘制：屏幕一角五行墨云纹（160×160 设计坐标，左上锚点 (0,0) 向对角 (160,160) 舒展，关于对角线对称）。
 * 全部使用纯白 alpha 笔触绘制，运行时通过 `setTint(元素色)` 精确着色——WebGL 乘色后即为纯正五行色。
 */
function drawMilestoneCloud(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  ctx.clearRect(0, 0, w, h);
  const cx = w / 2, cy = h / 2;
  // 1) 中心柔墨晕（径向渐变）
  const g = ctx.createRadialGradient(cx, cy, 4, cx, cy, w * 0.48);
  g.addColorStop(0, 'rgba(255,255,255,0.55)');
  g.addColorStop(0.55, 'rgba(255,255,255,0.18)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);

  // 2) 四向完全对称的如意云卷（每 90° 一朵，四向旋转对称 ⇒ 四个角图像无需旋转即完全一致）
  for (let k = 0; k < 4; k++) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(k * Math.PI / 2);
    // 单朵朝右上舒展的螺旋卷：围绕局部 (30, -30) 起笔
    ctx.beginPath();
    const steps = 30;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const ang = -Math.PI * 0.2 + t * Math.PI * 2.3;
      const r = 21 * (1 - t * 0.8);
      const x = 30 + Math.cos(ang) * r;
      const y = -30 + Math.sin(ang) * r;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = 'rgba(255,255,255,0.95)';
    ctx.lineWidth = 4.6;
    ctx.lineCap = 'round';
    ctx.stroke();

    // 与相邻云卷相连的细云尾弧
    ctx.beginPath();
    ctx.arc(0, 0, 46, -Math.PI * 0.12, Math.PI * 0.14);
    ctx.strokeStyle = 'rgba(255,255,255,0.72)';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.restore();
  }

  // 3) 中心如意小结（四瓣小菱花）
  ctx.fillStyle = 'rgba(255,255,255,0.88)';
  for (let k = 0; k < 4; k++) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(k * Math.PI / 2);
    ctx.beginPath();
    ctx.moveTo(8, 0); ctx.lineTo(14, -5); ctx.lineTo(20, 0); ctx.lineTo(14, 5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
}
import {
  createHudNameplate, createTribWidget, HudNameplateHandle, TribWidgetHandle,
} from '../ui/HudBeautify';
import { PanelFrame, colorToStr } from '../ui/PanelFrame';
import { spellIconTexture } from '../ui/ArtifactIcons';
import { treasureIconTexture } from '../entities/TreasureArt';

import { UI_DEPTH } from '../utils/depth';
import { FONT_SERIF, FONT_SANS, PLATE_INK, PLATE_RED_ACTIVE, PLATE_PAD, lacquerPlateKey, traceChamfer, PlateStyle } from '../ui/LacquerStyle';
import {
  computeTargetBarsLayout, TARGET_BAR_MAIN, TARGET_BAR_SUB, TARGET_BAR_LABEL_GAP,
  TARGET_BAR_CAP_RADIUS, TOP_HUD_BANNER_KEY,
} from '../ui/TopHudLayout';
import { bakeArt } from '../utils/artCache';

/**
 * 竖屏断点：小于此宽度改用竖屏 HUD（玄墨金漆名牌窄版 + 紧凑天劫牌）。
 * 名牌宽度固定 360（横屏）/ 242（竖屏），420×800 基准竖屏放不下横屏名牌，
 * 竖屏版同步收小名章、字号与血条宽度，而不是把整块 setScale 压糊。
 */
const HUD_PORTRAIT_W = 520;
/**
 * 面板入口圆钮的宫格几何：46 的钮 + 10 的缝 = 102×102，只占右下角一小块。
 * 竖屏 390 宽下，横排 4 个带字长条要 350 宽，正好压在摇杆上 —— 这是改宫格的原因。
 */
const PANEL_BTN = 46;
/** 爆种令牌（玄墨金漆 2A）：58×68 切角朱漆令牌 */
const MAG_W = 58;
const MAG_H = 68;
const MAG_CUT = 9;
/** 爆种（爆发）按钮整体不透明度：原 0.6 把朱砂压成泥褐，提到 0.88 让朱砂与金线立住 */
const MAG_BTN_ALPHA = 0.88;

/** 爆种「朱砂方印」可释放态：深朱砂 0x7a1f1a 漆面 + 暖金切角描边（内 1px 金线由漆板纹理自带） */
const PLATE_BURST_READY: PlateStyle = {
  border: ['#f2d496', '#c48f46', '#e6c17a', '#8a5f2a'],
  fill: ['#8f241c', '#7a1f1a', '#59130e'],
  sheen: 0.07,
};
/** 爆种冷却态：墨灰底 0x232120（去泥褐），暗金灰描边明确表达「暂不可用」 */
const PLATE_BURST_COOLDOWN: PlateStyle = {
  border: ['#8a7c64', '#554c3d', '#6e6352', '#3e372d'],
  fill: ['#2e2c2a', '#232120', '#1a1917'],
  sheen: 0.03,
};

/** 爆种篆刻雷印纹章（96px 高清白描，运行时沿用 magneticIcon 的暖金 setTint，替代缩小后发虚的旧闪电图标） */
function burstRuneTexture(scene: Phaser.Scene): string {
  return bakeArt(scene, 'ui/burst-rune/v1', 96, (g, cx, cy) => {
    // 外切角印框 + 内细框
    const c = 4;
    const box = (half: number, lw: number, alpha: number): void => {
      const pts = [
        new Phaser.Geom.Point(cx - half + c, cy - half),
        new Phaser.Geom.Point(cx + half - c, cy - half),
        new Phaser.Geom.Point(cx + half, cy - half + c),
        new Phaser.Geom.Point(cx + half, cy + half - c),
        new Phaser.Geom.Point(cx + half - c, cy + half),
        new Phaser.Geom.Point(cx - half + c, cy + half),
        new Phaser.Geom.Point(cx - half, cy + half - c),
        new Phaser.Geom.Point(cx - half, cy - half + c),
      ];
      g.lineStyle(lw, 0xffffff, alpha);
      g.strokePoints(pts, true, true);
    };
    box(35, 2.8, 0.95);
    box(30, 1.4, 0.55);
    // 篆意「雷」字：上雨下双田
    g.lineStyle(3.2, 0xffffff, 0.96);
    g.beginPath();
    g.moveTo(cx - 18, cy - 14); g.lineTo(cx + 18, cy - 14);   // 雨顶横
    g.moveTo(cx, cy - 19); g.lineTo(cx, cy - 2);              // 雨脊中竖
    g.moveTo(cx - 18, cy - 14); g.lineTo(cx - 18, cy - 3);    // 左垂
    g.moveTo(cx + 18, cy - 14); g.lineTo(cx + 18, cy - 3);    // 右垂
    g.strokePath();
    g.lineStyle(2.5, 0xffffff, 0.92);
    g.beginPath();
    g.moveTo(cx - 12, cy - 8); g.lineTo(cx - 5, cy - 8);
    g.moveTo(cx + 5, cy - 8); g.lineTo(cx + 12, cy - 8);
    g.strokePath();
    // 下部双田（外框 + 十字格）
    for (const ox of [-9.5, 9.5]) {
      const bx = cx + ox, by = cy + 10, h = 7;
      g.lineStyle(2.6, 0xffffff, 0.96);
      g.strokeRect(bx - h, by - h, h * 2, h * 2);
      g.lineStyle(1.8, 0xffffff, 0.88);
      g.beginPath();
      g.moveTo(bx - h, by); g.lineTo(bx + h, by);
      g.moveTo(bx, by - h); g.lineTo(bx, by + h);
      g.strokePath();
    }
  });
}
const PANEL_GAP = 10;
const PANEL_MARGIN = 16;
/**
 * 法宝面板底部「详情块」占用的总高度（含与网格之间的 8px 间距）。
 * 高度写在这里而不是各算一处：面板定高、网格容量、块本身位置三处必须同源，
 * 否则背包多一件就会把详情块顶出面板。
 */
const TREASURE_DETAIL_H = 108;
/**
 * 矮屏（390 高的横屏手机）专用的详情块高度。
 *
 * 面板高度上限由 PanelFrame 自己再夹一次（`H - 40` = 350），
 * 92 高的详情块 + 一行 68 的装备格 + 背包格在那条线上放不下，
 * 表现是背包格顶穿详情块（改动前就存在）。矮屏把详情块压到 60，
 * 描述降到两行 —— 熔铸按钮仍在里面，功能不减。
 */
const TREASURE_DETAIL_H_SHORT = 60;
/**
 * 法宝详情块右侧给操作按钮让出的单列宽度（含左侧留白）。
 * 手机竖屏的「合成 / 熔铸」上下排列，只占这一列；桌面仍沿用左右双列。
 */
const TREASURE_MELT_COL_W = 84;
/** 详情块右侧「合成」按钮列的预留宽度（含与熔铸按钮的间距） */
const TREASURE_SYNTH_COL_W = 78;


/** HUD 上一个 debuff 条目（图标点 + 名称 + 剩余时间条） */
interface DebuffChip {
  container: Phaser.GameObjects.Container;
  barGfx: Phaser.GameObjects.Graphics;
  label: Phaser.GameObjects.Text;
  /** 右侧剩余秒数（右对齐，宽度预留，避免每秒变宽导致整排抖动） */
  num: Phaser.GameObjects.Text;
  width: number;
  color: number;
  /** 观测到的最大剩余时间，用作时间条满量程（同名 debuff 取最大值） */
  maxTime: number;
  /** 上次写入的秒数，相同则跳过 setText（Text 重排代价高于数值比较） */
  lastNum: number;
}

/** debuff 分类配色：毒=绿、燃=橙、减速/定身=冰蓝、锈蚀=棕、禁疗=暗红、撕裂=血红、衰弱=紫 */
function debuffColor(name: string): number {
  if (name.startsWith('中毒')) return COLORS.GREEN;
  if (name.startsWith('燃烧')) return 0xff7043;
  if (name.startsWith('减速') || name.startsWith('眩晕') || name.startsWith('定身')) return COLORS.INFO;
  if (name.startsWith('锈蚀')) return 0x8d6e63;
  if (name.startsWith('禁疗')) return 0xb71c1c;
  if (name.startsWith('撕裂')) return 0xef5350;
  if (name.startsWith('衰弱')) return 0x9575cd;
  return 0x90a4ae;
}

interface UIData {
  hp: number;
  maxHp: number;
  level: number;
  xp: number;
  xpToNext: number;
  time: number;
  kills: number;
  /** 坊市货币（灵钱） */
  coin: number;
  boss: { hp: number; maxHp: number } | null;
  spells: { id: string; element: Element; name: string }[];
  tribulation?: {
    active: boolean;
    timer: number;
    count: number;
    envoy: { hp: number; maxHp: number; name: string; element: Element; loneWolf?: number } | null;
    /** UI 栏下方固定血条目标：由 GameScene 按当前阶段决定（决战阶段只给神之手） */
    fixedBar?: {
      kind: 'envoy' | 'godhand';
      hp: number;
      maxHp: number;
      name: string;
      element?: Element | null;
      loneWolf?: number;
    } | null;
  };
  debuffs?: { name: string; time: number }[];
}

/** 法宝栏 / 合成页共享的背包结构（类型唯一来源 PlayerStats） */
type TreasureBagStats = Pick<PlayerStats, 'equippedTreasures' | 'treasures'>;

/** UI → GameScene 法宝栏读取桥（最小结构类型，替代裸 as any） */
interface GameTreasureBridge {
  stats?: TreasureBagStats;
}

/** UI → GameScene 手动合成桥：背包读写、结算标记与被动重算入口 */
interface GameSynthesisBridge {
  stats?: TreasureBagStats;
  gameOver?: boolean;
  applyTreasurePassiveStats?(): void;
}

/** 属性面板读取桥：只声明面板用到的 Player / PlayerStats 子集字段 */
interface GameStatsPanelBridge {
  stats?: PlayerStats;
  level?: number;
  kills?: number;
  elapsed?: number;
  player?: Pick<Player,
    | 'baseMoveSpeed' | 'earthShield' | 'effectiveHpRegen' | 'elementReductionTotal'
    | 'fireShield' | 'getDefenseTotal' | 'hp' | 'treasureBasicAttackDamageMul'
    | 'treasureBasicAttackSpeedMul' | 'voidShield'
  > | null;
}

/** 先天灵宝 / 强化页读取桥 */
interface GameSpiritBridge {
  stats?: Pick<PlayerStats, 'spiritTreasures'>;
  takenUpgrades?: Record<string, number>;
}

/** 按调用方声明的最小结构类型取 GameScene 桥，不做裸 as any 透传 */
function getGameBridge<T extends object>(scenePlugin: Phaser.Scenes.ScenePlugin): T | null {
  return (scenePlugin.get('Game') as unknown as T | undefined) ?? null;
}

export class UIScene extends Phaser.Scene {
  /** 尺寸变化处理（保存引用以便 shutdown 时移除监听器） */
  private onScaleResize = (gameSize: Phaser.Structs.Size): void => {
    this.cameras.main.setSize(gameSize.width, gameSize.height);
    this.relayoutForViewport();
  };
  /** 已注册的 DOM 监听器，供场景关闭时移除（否则每次开局都会累积一份） */
  private domListeners: { target: EventTarget; type: string; fn: EventListener }[] = [];

  // ===== HUD：玄墨金漆名牌 + 天劫碑牌（方案 A） =====
  private hudPlate?: HudNameplateHandle;
  private tribWidget?: TribWidgetHandle;
  /** 当前名牌是否为竖屏窄版（横竖屏切换时才重建） */
  private hudPortrait: boolean | null = null;

  // ===== Boss / 神使血条（含掉血白缓冲段） =====
  private bossBar?: Phaser.GameObjects.Container;
  private bossFrameGfx?: Phaser.GameObjects.Graphics;
  private bossBufferGfx?: Phaser.GameObjects.Graphics;
  private bossFillGfx?: Phaser.GameObjects.Graphics;
  private bossNameText?: Phaser.GameObjects.Text;
  private bossHpText?: Phaser.GameObjects.Text;
  private bossRatio = 1;
  private bossBuffer = 1;
  private lastBossDrawW = -1;
  private lastBossBufW = -1;

  private envoyBar?: Phaser.GameObjects.Container;
  private envoyFrameGfx?: Phaser.GameObjects.Graphics;
  private envoyBufferGfx?: Phaser.GameObjects.Graphics;
  private envoyFillGfx?: Phaser.GameObjects.Graphics;
  private envoyNameText?: Phaser.GameObjects.Text;
  private envoyHpText?: Phaser.GameObjects.Text;
  /** debuff 区内容宽高（供血条栅格避让计算，随 syncDebuffs 更新） */
  private debuffContentW = 0;
  private debuffRows = 0;
  /** 法术进化/满层天地异象复用组件（批次 G：只切 alpha/scale/位置，零补间、零重绘） */
  private milestoneClouds: Phaser.GameObjects.Image[] = [];
  private milestonePlaque?: Phaser.GameObjects.Container;
  private milestoneVerdictText?: Phaser.GameObjects.Text;
  private milestoneSubText?: Phaser.GameObjects.Text;
  private milestoneElapsed = 0;
  private milestoneActive = false;
  private envoyRatio = 1;
  private envoyBuffer = 1;
  private envoyElement: Element | null = null;
  private lastEnvoyDrawW = -1;
  private lastEnvoyBufW = -1;
  /** 当前固定血条对应的角色键（切换神使/神之手时重置缓冲段与框色） */
  private fixedBarKey: string | null = null;
  /** 神使/神之手固定血条文字缓存（值不变不 setText，避免 20Hz 重渲染文字贴图） */
  private lastEnvoyBarText = '';

  // ===== debuff 条目（图标点 + 名称 + 时间条） =====
  private debuffGroup!: Phaser.GameObjects.Container;
  private debuffChips = new Map<string, DebuffChip>();

  // 磁场转动按钮
  private magneticBtn!: Phaser.GameObjects.Container;
  private magneticPlate!: Phaser.GameObjects.Image;
  private magneticKeyNormal = '';
  private magneticKeyActive = '';
  private magneticKeyCooldown = '';
  private magneticBtnGfx!: Phaser.GameObjects.Graphics;
  private magneticBtnText!: Phaser.GameObjects.Text;
  private pauseHudBtn?: Phaser.GameObjects.Container;
  private magneticIcon!: Phaser.GameObjects.Image;
  /** 冷却扇形遮罩 + 进度环（仅在冷却期间重绘，100ms 节流） */
  private magneticCdGfx!: Phaser.GameObjects.Graphics;
  private magneticCdTimer = 0;
  /** 上次写入按钮的剩余秒数（相同则跳过 setText） */
  private magneticCdLabel = -1;
  private magneticCooldown = 0;
  private magneticActive = false;
  private magneticActiveTimer = 0;
  // 依赖视口尺寸、需在 resize 时重排的 HUD 元素
  private panelButtons: IconButtonHandle[] = [];
  constructor() {
    super('UI');
  }

  create(): void {
    applyRenderScale(this);
    invalidateSafeAreaCache();
    // 场景实例会被复用（重开一局不是新建对象）：上一次运行留下的引用与计时必须归零，
    // 否则会拿到已销毁的 tween / GameObject，冷却也会带进新局。
    this.hudPortrait = null;
    this.hudPlate = undefined;
    this.tribWidget = undefined;
    this.pauseHudBtn = undefined;
    this.lastBossDrawW = -1;
    this.lastBossBufW = -1;
    this.lastEnvoyDrawW = -1;
    this.lastEnvoyBufW = -1;
    this.bossRatio = 1; this.bossBuffer = 1;
    this.envoyRatio = 1; this.envoyBuffer = 1; this.envoyElement = null; this.fixedBarKey = null;
    this.magneticCooldown = 0; this.magneticActive = false; this.magneticActiveTimer = 0;
    this.magneticCdLabel = -1; this.magneticCdTimer = 0;
    this.debuffChips.clear();
    this.panelButtons = [];
    this.domListeners = [];
    this.statsFrame = null;
    this.treasureFrame = null;
    this.treasureSlots = [];
    this.treasureGlowTweens = [];
    this.treasureSelected = null;
    this.treasureDetailShown = null;
    this.spiritFrame = null;
    this.synthesisFrame = null;
    this.synthesisSlots = [];
    this.synthesisGlowTweens = [];
    this.synthesisSelectedId = null;
    this.synthesisMsg = null;
    this.synthesisCleanup = null;
    this.damageFrame = null;
    // 场景实例是复用的：钻取控制器必须丢弃，否则重开一局会引用上一局的
    // 面板容器与输入监听（那两个对象已经随 PanelFrame 一起销毁）。
    this.damageView = null;

    // ===== 顶部 HUD（玄墨金漆名牌 / 天劫碑牌）在 relayoutForViewport 里按安全区创建 =====

    // ===== Boss 血条（顶部中央，仅 boss 存在时显示） =====
    this.createBossBar();

    // 监听 GameScene 事件。
    // 这些 handler 挂在 Game 场景的事件总线上，UIScene 关闭时不会自动解绑，
    // 若不解绑，每重开一局就会多叠一层 updateUI（同一实例被调用 N 次）。
    const game = this.scene.get('Game');
    const onUiUpdate = (data: UIData): void => this.updateUI(data);
    const onBossSpawn = (): void => this.showBossBar();
    const onBossDead = (): void => this.hideBossBar();
    game.events.on('ui-update', onUiUpdate);
    game.events.on('boss-spawn', onBossSpawn);
    game.events.on('boss-dead', onBossDead);
    const onSpellMilestone = (payload: SpellMilestoneEventPayload): void => this.showSpellMilestone(payload);
    game.events.on('spell-milestone', onSpellMilestone);

    // debuff 条目（血条下方，图标点 + 名称 + 时间条）
    this.debuffGroup = this.add.container(0, 0).setDepth(UI_DEPTH.GUIDE_2);
    this.debuffGroup.setVisible(false);

    // 属性按钮（右下角）
    this.createPanelButtons();

    // 磁场转动按钮（右侧正中，跟随相机）
    this.createMagneticButton();
    this.createPauseHudButton();

    // 神使血条（顶部中央，天劫时显示）
    this.createEnvoyBar();

    // 统一按安全区落一次位（与 relayoutForViewport 同一套坐标，避免 create 与 resize 两处漂移）
    this.relayoutForViewport();

    // 缩放适配：视口变化时同步相机尺寸并重排依赖视口尺寸的 HUD 元素
    this.scale.on('resize', this.onScaleResize);

    // 移动端横竖屏切换：安全区随之变化，且部分浏览器 resize 不触发，需额外监听
    this.bindOrientationEvents();

    // 上述监听器都挂在场景之外（Game 事件总线 / 全局 ScaleManager / window / visualViewport），
    // 场景关闭不会自动清理，必须在 shutdown 时全部卸载，否则反复开局会不断累积。
    this.events.once('shutdown', () => {
      this.scale.off('resize', this.onScaleResize);
      game.events.off('ui-update', onUiUpdate);
      game.events.off('boss-spawn', onBossSpawn);
      game.events.off('boss-dead', onBossDead);
      game.events.off('spell-milestone', onSpellMilestone);
      // 明细页的滚轮/拖拽监听挂在场景 input 上：场景常驻，不显式解绑会累积
      this.damageView?.dispose();
      this.damageView = null;
      for (const l of this.domListeners) l.target.removeEventListener(l.type, l.fn);
      this.domListeners = [];
    });

    // 给所有浅色文字加深色描边（地图背景是淡色，提高可读性）
    this.children.list.forEach(obj => {
      if (obj instanceof Phaser.GameObjects.Text) {
        const style = obj.style;
        // 只给没有描边或描边很浅的文字加描边
        if (!style.strokeThickness || style.strokeThickness < 2) {
          obj.setStroke('#1a1a2e', 3);
        }
      }
    });
  }

  /**
   * 按当前朝向创建（或重建）HUD 名牌与天劫碑牌。
   * 横竖屏版的名章尺寸、字号、血条宽度都不同，切换时整体重建一次（低频操作），
   * 其余 resize 只移动容器位置。
   */
  private ensureHudChrome(portrait: boolean): void {
    if (this.hudPortrait === portrait && this.hudPlate && this.tribWidget) return;
    this.hudPlate?.destroy();
    this.tribWidget?.destroy();
    this.hudPlate = createHudNameplate(this, portrait);
    this.tribWidget = createTribWidget(this, portrait);
    this.tribWidget.update(undefined);
    this.hudPortrait = portrait;
  }

  // ===== debuff 条目 =====

  /** 创建单个 debuff 条目：切角墨金牌 + 左端分类色签 + 名称 + 剩余秒数 + 底部时间条 */
  private createDebuffChip(name: string, color: number): DebuffChip {
    const container = this.add.container(0, 0);
    const label = this.add.text(15, 8, name, {
      fontFamily: FONT_SANS,
      fontSize: '12px',
      color: '#f5ecd6',
      fontStyle: 'bold',
      stroke: '#0a0e1a',
      strokeThickness: 2,
    }).setOrigin(0, 0.5);

    // 宽度：左内边距 + 名称 + 间隔 + 秒数栏（预留 24px，避免每秒变宽抖动）
    const width = Math.max(62, 15 + label.width + 6 + 24 + 6);
    const gfx = this.add.graphics();
    gfx.fillStyle(COLORS.BLACK, 0.42);
    traceChamfer(gfx, width, 20, 5, width / 2, 10.5);
    gfx.fillPath();
    gfx.fillStyle(0x15191b, 0.94);
    traceChamfer(gfx, width, 20, 5, width / 2, 10);
    gfx.fillPath();
    gfx.lineStyle(1, 0xc9a86a, 0.55);
    traceChamfer(gfx, width - 1, 19, 5, width / 2, 10);
    gfx.strokePath();
    // 左端分类色签（方签替圆点，呼应墨金牌）
    gfx.fillStyle(color, 1);
    gfx.fillRect(4.5, 4.5, 3, 11);

    const num = this.add.text(width - 7, 8, '', {
      fontFamily: FONT_SANS,
      fontSize: '11px',
      color: '#' + color.toString(16).padStart(6, '0'),
      fontStyle: 'bold',
      stroke: '#0a0e1a',
      strokeThickness: 2,
    }).setOrigin(1, 0.5);

    const barGfx = this.add.graphics();
    container.add([gfx, barGfx, label, num]);
    this.debuffGroup.add(container);

    return { container, barGfx, label, num, width, color, maxTime: 1, lastNum: -1 };
  }

  /** 同步 debuff 条目：名称集合变化时才增删，其余帧只更新秒数与时间条 */
  private syncDebuffs(list: { name: string; time: number }[]): void {
    const seen = new Set<string>();
    // 窄屏放不下一排时换行，避免条目被推出屏幕外
    const maxW = viewW(this) - 36;
    let x = 0;
    let row = 0;
    let maxRowEndX = 0;
    for (const d of list) {
      if (seen.has(d.name)) continue;
      seen.add(d.name);

      let chip = this.debuffChips.get(d.name);
      if (!chip) {
        chip = this.createDebuffChip(d.name, debuffColor(d.name));
        this.debuffChips.set(d.name, chip);
      }
      if (x > 0 && x + chip.width > maxW) {
        row++;
        x = 0;
      }
      // 首次观测到的剩余时间即视为满量程（同名 debuff 时长固定，取历史最大值以防重挂）
      chip.maxTime = Math.max(chip.maxTime, d.time);
      const ratio = Phaser.Math.Clamp(d.time / Math.max(0.001, chip.maxTime), 0, 1);

      const bw = chip.width - 10;
      const g = chip.barGfx;
      g.clear();
      g.fillStyle(COLORS.BLACK, 0.6);
      g.fillRect(5, 15, bw, 2.6);
      if (ratio > 0) {
        g.fillStyle(chip.color, 0.95);
        g.fillRect(5, 15, Math.max(1.5, bw * ratio), 2.6);
      }

      const secs = Math.max(1, Math.ceil(d.time));
      if (chip.lastNum !== secs) {
        chip.num.setText(`${secs}s`);
        chip.lastNum = secs;
      }
      chip.container.setPosition(x, row * 23);
      x += chip.width + 6;
      maxRowEndX = Math.max(maxRowEndX, x - 6);
    }

    for (const [name, chip] of this.debuffChips) {
      if (!seen.has(name)) {
        chip.container.destroy(true);
        this.debuffChips.delete(name);
      }
    }
    this.debuffGroup.setVisible(list.length > 0);
    const newContentW = list.length > 0 ? maxRowEndX : 0;
    const newRows = list.length > 0 ? row + 1 : 0;
    if (newContentW !== this.debuffContentW || newRows !== this.debuffRows) {
      this.debuffContentW = newContentW;
      this.debuffRows = newRows;
      this.layoutTargetBars();
    }
  }

  /**
   * 绘制磁场按钮外观（以按钮中心为原点，坐标相对中心），
   * 这样按钮只需移动 container 即可完成 resize 重排，无需重绘。
   */
  /**
   * 爆种令牌（v1.2.39 · 玄墨金漆 2A）：右上/右中竖令牌。
   * 普通态 = 朱漆金边；激活态 = 赤金亮边 + 外圈金线；`gfx` 只画外圈补光，不再画圆形渐变。
   */
  private drawMagneticButtonGfx(gfx: Phaser.GameObjects.Graphics, color: number, _scale: number): void {
    const active = color === COLORS.TEXT_GOLD;
    if (this.magneticPlate) {
      this.magneticPlate
        .setTexture(this.currentMagneticPlateKey())
        .setDisplaySize(MAG_W + PLATE_PAD * 2, MAG_H + PLATE_PAD * 2);
    }
    gfx.clear();
    if (active) {
      // 外圈金线补光 + 顶部一道亮金发丝
      traceChamfer(gfx, MAG_W + 4, MAG_H + 4, MAG_CUT + 1);
      gfx.lineStyle(1.6, 0xffe9b0, 0.85);
      gfx.strokePath();
      gfx.fillStyle(0xffe9b0, 0.9);
      gfx.fillRect(-MAG_W / 2 + MAG_CUT + 2, -MAG_H / 2 + 2.2, MAG_W - (MAG_CUT + 2) * 2, 2);
    } else {
      gfx.fillStyle(0xffd6a8, 0.55);
      gfx.fillRect(-MAG_W / 2 + MAG_CUT + 2, -MAG_H / 2 + 2.2, MAG_W - (MAG_CUT + 2) * 2, 1.6);
    }
  }

  /** 当前应显示的方印贴图：就绪朱砂 / 冷却墨灰 / 爆发金漆，唯一入口避免多处分叉 */
  private currentMagneticPlateKey(): string {
    if (this.magneticActive) return this.magneticKeyActive;
    return this.magneticCooldown > 0 ? this.magneticKeyCooldown : this.magneticKeyNormal;
  }

  /** 创建氪命爆种按钮（右侧正中，朱砂方印 + 底部 2px 金色恢复进度细线） */
  /** 触屏可点的暂停入口（右中爆种令牌正上方）：44×44 热区，不挂外凸键帽避免挤压上下邻居 */
  private createPauseHudButton(): void {
    const plate = this.add.image(0, 0, lacquerPlateKey(this, 'hud-pause-plate-v1', 38, 38, 7, PLATE_INK))
      .setDisplaySize(38 + PLATE_PAD * 2, 38 + PLATE_PAD * 2);
    const icon = this.add.graphics();
    icon.fillStyle(0xf0d49a, 0.95);
    icon.fillRect(-5.5, -7.5, 3.6, 15);
    icon.fillRect(1.9, -7.5, 3.6, 15);
    const hit = this.add.rectangle(0, 0, 44, 44, COLORS.BLACK, 0).setInteractive({ useHandCursor: true });
    const items: Phaser.GameObjects.GameObject[] = [plate, icon, hit];
    this.pauseHudBtn = this.add.container(0, 0, items).setDepth(UI_DEPTH.WIDGET);
    hit.on('pointerdown', () => {
      const game = this.scene.get('Game') as unknown as { togglePauseMenu?: () => void } | undefined;
      game?.togglePauseMenu?.();
    });
  }

  private createMagneticButton(): void {
    const view = getSafeViewport(this.scale);
    const btnX = view.x + view.width - 52;
    const btnY = view.y + view.height / 2;

    // 令牌底板：朱漆金边（普通）/ 赤金亮边（激活）；烘焙纹理按 DPR 超采样
    this.magneticKeyNormal = lacquerPlateKey(this, 'burst-seal-ready-v2', MAG_W, MAG_H, MAG_CUT, PLATE_BURST_READY);
    this.magneticKeyActive = lacquerPlateKey(this, 'burst-seal-active-v2', MAG_W, MAG_H, MAG_CUT, PLATE_RED_ACTIVE);
    this.magneticKeyCooldown = lacquerPlateKey(this, 'burst-seal-cooldown-v2', MAG_W, MAG_H, MAG_CUT, PLATE_BURST_COOLDOWN);
    this.magneticPlate = this.add.image(0, 0, this.magneticKeyNormal)
      .setDisplaySize(MAG_W + PLATE_PAD * 2, MAG_H + PLATE_PAD * 2);

    // 外圈补光 / 顶部发丝（状态切换时重绘）
    this.magneticBtnGfx = this.add.graphics();
    this.drawMagneticButtonGfx(this.magneticBtnGfx, COLORS.DANGER, 1);

    // 闪电图标 + 令牌名（宋体，和 HUD 名号同谱系）
    this.magneticIcon = this.add.image(0, -11, burstRuneTexture(this))
      .setDisplaySize(26, 26)
      .setTint(0xfff0d6);

    this.magneticBtnText = this.add.text(0, 16, '爆种', {
      fontFamily: FONT_SERIF,
      fontSize: '13px',
      color: '#f5ecd6',
      fontStyle: 'bold',
      align: 'center',
      stroke: '#1c0a06',
      strokeThickness: 2.5,
    }).setOrigin(0.5);

    // 冷却遮罩 + 底部恢复进度条（压在令牌之上、图标文字之下）
    this.magneticCdGfx = this.add.graphics();

    const hitArea = this.add.rectangle(0, 0, MAG_W, MAG_H, COLORS.BLACK, 0)
      .setInteractive({ useHandCursor: true });

    this.magneticBtn = this.add.container(btnX, btnY, [
      // 顺序：令牌底 → 外圈补光 → 冷却遮罩 → 图标 → 文字 → 命中区
      this.magneticPlate, this.magneticBtnGfx, this.magneticCdGfx,
      this.magneticIcon, this.magneticBtnText, hitArea,
    ]);
    this.magneticBtn.setDepth(UI_DEPTH.WIDGET).setAlpha(MAG_BTN_ALPHA);
    if (shouldShowKeyboardHints()) {
      this.magneticBtn.add(createKeycap(this, 'SPACE', { fontSize: 9, height: 15 }).setPosition(0, MAG_H / 2 + 10));
    }

    hitArea.on('pointerdown', () => {
      this.tryActivateMagnetic();
    });
  }

  /** 触发氪命爆种（点击令牌与 Space / E 快捷键共用）：冷却中、游戏已暂停时忽略 */
  public tryActivateMagnetic(): boolean {
    if (this.magneticCooldown > 0) {
      const tip = this.add.text(0, -54, `经脉尚未平复 · 还需 ${Math.ceil(this.magneticCooldown)} 秒`, {
        fontFamily: FONT_SANS,
        fontSize: '13px',
        color: '#ffb3a3',
        fontStyle: 'bold',
        backgroundColor: '#14191b',
        padding: { x: 8, y: 4 },
      }).setOrigin(0.5).setAlpha(0);
      this.magneticBtn.add(tip);
      this.tweens.add({
        targets: tip, alpha: 1, duration: 160, yoyo: true, hold: 900,
        onComplete: () => tip.destroy(),
      });
      return false;
    }
    // 发出意图事件：扣血、开启爆发、播台词均由 GameScene 处理
    // 注意需转发到 GameScene 的事件总线，UIScene 与 GameScene 的 events 相互独立
    const gameScene = this.scene.get('Game');
    // 必须确认 Game 场景仍在运行：否则会向已关闭的场景发事件，
    // 其残留监听器会在死场景上执行并抛错。
    if (!gameScene || !gameScene.scene.isActive()) return false;
    if ((gameScene as any).isPaused || gameScene.scene.isPaused('Game')) return false;
    gameScene.events.emit('magnetic-burst');
    this.magneticActive = true;
    this.magneticActiveTimer = MAGNETIC_BURST_DURATION;
    this.magneticCooldown = MAGNETIC_BURST_COOLDOWN;
    // 令牌切换为赤金亮边激活态
    this.drawMagneticButtonGfx(this.magneticBtnGfx, COLORS.TEXT_GOLD, 1.15);
    this.magneticBtnText.setText('爆发中');
    this.magneticBtnText.setFontSize(11.5);
    this.magneticBtnText.setPosition(0, 16);
    this.magneticIcon.setTint(0xffe9b0);
    this.tweens.add({ targets: this.magneticBtn, scale: 1.06, duration: 110, yoyo: true });
    // 立即画出满量程冷却条，避免点了之后 100ms 内没有任何反馈
    this.drawMagneticCooldown();
    this.magneticCdTimer = 0.1;

    return true;
  }

  /**
   * 绘制冷却扇形（剩余部分遮暗）+ 已恢复进度环。
   * 只在冷却期间按 100ms 节流重绘，不进每帧绘制路径。
   */
  private drawMagneticCooldown(): void {
    const g = this.magneticCdGfx;
    g.clear();
    if (this.magneticCooldown <= 0) return;
    const remain = Phaser.Math.Clamp(this.magneticCooldown / MAGNETIC_BURST_COOLDOWN, 0, 1);
    // 冷却期间底板切为墨灰（压掉原来偏泥褐的朱漆色），表面只留极薄压暗；
    // 底板切换放在 100ms 节流的这里与状态切换处同时执行，保证即时反馈
    if (this.magneticPlate) {
      this.magneticPlate.setTexture(this.currentMagneticPlateKey());
    }
    if (remain > 0.005) {
      g.fillStyle(0x000000, 0.08);
      traceChamfer(g, MAG_W - 3, MAG_H - 3, MAG_CUT);
      g.fillPath();
    }
    // 底部 2px 金色冷却恢复细线（从左向右长满）
    const barW = MAG_W - 18;
    const bx = -barW / 2;
    const by = MAG_H / 2 - 7;
    g.fillStyle(0x000000, 0.62);
    g.fillRect(bx, by, barW, 2.4);
    const recovered = barW * (1 - remain);
    if (recovered > 0.5) {
      g.fillStyle(0xf0d49a, 0.95);
      g.fillRect(bx, by, recovered, 2);
    }
  }

  /** 将磁场按钮恢复为默认（冷却结束） */
  private resetMagneticButtonAppearance(): void {
    this.drawMagneticButtonGfx(this.magneticBtnGfx, COLORS.DANGER, 1);
    this.magneticBtnText.setText('爆种');
    this.magneticBtnText.setFontSize(13);
    this.magneticBtnText.setPosition(0, 16);
    this.magneticIcon.setTint(0xfff0d6);
    this.magneticCdGfx.clear();
    this.magneticCdLabel = -1;
  }

  /**
   * 右下角面板按钮的几何。
   *
   * 4 个按钮在窄屏上必须一起收缩：旧版三按钮固定 76 宽、步长 80，
   * 直接在最左侧再插一个会让 320 宽设备越界。
   * 约束：leftMargin + 4×宽 + 3×间隙 +（右按钮右缘到屏幕边）≤ 安全区宽度。
   * 960 / 390 / 360 宽下都取默认 76，偏移按「从左到右」返回 [291, 211, 131, 51]；
   * 只有 <341 的安全区才会缩到 56~70。
   */
  /** 面板入口圆钮的边长（宫格按它和间隙推算，四处引用同一份） */
  private panelButtonSlots(): { x: number; y: number }[] {
    const view = getSafeViewport(this.scale);
    const right = view.x + view.width;
    const bottom = view.y + view.height;
    const cxR = right - PANEL_MARGIN - PANEL_BTN / 2;
    const cyB = bottom - PANEL_MARGIN - PANEL_BTN / 2;
    const step = PANEL_BTN + PANEL_GAP;
    // 上排：统计 / 灵宝；下排：法宝 / 属性。
    // 属性放右下角 = 拇指最顺的位置，它也是这四个里最常点的一个。
    return [
      { x: cxR - step, y: cyB - step },  // 统计
      { x: cxR, y: cyB - step },         // 灵宝
      { x: cxR - step, y: cyB },         // 法宝
      { x: cxR, y: cyB },                // 属性
    ];
  }

  private createPanelButtons(): void {
    // 46×46 令牌内置「图标 + 下方两字短签」：不再靠一行外部文字猜对应关系，
    // 也不用靠图标色区分（ArtifactIcons 自带墨金彩色，color 参数不染图标）。
    const opts = { width: PANEL_BTN, round: true as const };
    const damageBtn = createIconButton(this, 0, 0, {
      ...opts, icon: 'chart', label: '统计', color: COLORS.MAGNETIC,
      onClick: () => this.showDamagePanel(),
    });
    const spiritBtn = createIconButton(this, 0, 0, {
      ...opts, icon: 'spirit', label: '灵宝', color: COLORS.DANGER,
      onClick: () => this.showSpiritTreasurePanel(),
    });
    const treasureBtn = createIconButton(this, 0, 0, {
      ...opts, icon: 'treasure', label: '法宝', color: COLORS.TEXT_GOLD,
      onClick: () => this.showTreasurePanel(),
    });
    const statsBtn = createIconButton(this, 0, 0, {
      ...opts, icon: 'stats', label: '属性', color: COLORS.PLAYER,
      onClick: () => this.showStatsPanel(),
    });

    // 顺序必须与 panelButtonSlots 的返回值严格对应
    this.panelButtons = [damageBtn, spiritBtn, treasureBtn, statsBtn];
  }

  // ===== 弹窗（框体统一交给 PanelFrame，ESC / 遮罩关闭都在组件内）=====
  private statsFrame: PanelFrame | null = null;
  private damageFrame: PanelFrame | null = null;
  /**
   * 明细钻取控制器：管「总览 ↔ 明细」切页、滚动与遮罩。
   * 与战后明细面板共用同一份实现（`ui/DamagePanelView`），不各写一套。
   */
  private damageView: DamagePanelView | null = null;
  private treasureFrame: PanelFrame | null = null;
  private treasureSlots: Phaser.GameObjects.GameObject[] = [];
  /** 法宝格呼吸光晕的 tween（不放进 slots：不是 GameObject，只用于关闭/重绘时清理） */
  private treasureGlowTweens: Phaser.Tweens.Tween[] = [];
  private treasureSelected: { type: 'equip' | 'bag'; index: number } | null = null;
  /**
   * 底部详情块当前展示的法宝。
   *
   * 为什么需要它：移动端没有右键，「右键查看详情」这条路径在手机上等于不存在。
   * 现在点任意栏位都会把该法宝写进这里，由 renderTreasureSlots 在面板底部
   * 常驻渲染一块详情（名称 / 品级 / 五行 / 描述），不依赖鼠标。
   */
  private treasureDetailShown: any = null;
  /** 熔铸成功的一次性反馈文案（下一次点栏位即清空），避免为一次提示拉起 toast 系统 */
  private treasureMeltMsg: string | null = null;
  /** 本次打开的面板里详情块占多高：矮屏走压缩档，开面板时定一次，渲染都读它 */
  private treasureDetailH = TREASURE_DETAIL_H - 8;
  private spiritFrame: PanelFrame | null = null;
  /** 手动合成页（从法宝栏进入，关闭后返回法宝栏） */
  private synthesisFrame: PanelFrame | null = null;
  private synthesisSlots: Phaser.GameObjects.GameObject[] = [];
  private synthesisGlowTweens: Phaser.Tweens.Tween[] = [];
  private synthesisSelectedId: string | null = null;
  private synthesisMsg: string | null = null;
  /** 手动合成页下半区滚动监听的清理（重绘 / 关闭时调用） */
  private synthesisCleanup: (() => void) | null = null;

  /**
   * 属性面板（修行录）。
   *
   * 移动端优先的三段式：
   *   1) 数值格：11 项数值 + 第 12 格「五行相克」。竖屏 2 列 × 6 行、横屏 4 列 × 3 行，
   *      两种列数都正好摆满 —— 相克关系原本是战场右下角的两行小字（压在按钮下面、
   *      横屏还会被底边切掉），现在收进面板当一个条目；
   *   2) 五行法术：两行式卡片（名称 / 等级 + 数值），比原来「一行塞名称+等级+数值」
   *      好扫 —— 手机上后者经常要靠省略号断名；
   *   3) **不再列已装备法宝**：法宝有独立面板，这里复述一遍只是白占三行高度。
   */
  /** 供暂停菜单调用：打开属性或伤害面板（PanelFrame 走 pauseScene:'Game'），关闭后触发回调 */
  public openPauseSubPanel(kind: 'stats' | 'damage', onClosed: () => void): boolean {
    if (kind === 'stats') this.showStatsPanel();
    else this.showDamagePanel();
    const frame = kind === 'stats' ? this.statsFrame : this.damageFrame;
    if (!frame) return false;
    frame.setOnClosed(onClosed);
    return true;
  }

  private showStatsPanel(): void {
    // 已开则关（按钮即开关）
    if (this.statsFrame) { this.statsFrame.close(); return; }

    const game = getGameBridge<GameStatsPanelBridge>(this.scene);
    const stats = game?.stats;
    if (!stats) return;

    // 各项均取运行时真实值，避免与实际生效数值脱节：
    //   生命     —— 当前血量/上限（只显示上限看不到当前血量）
    //   防御     —— DefenseSystem 统一计算（基础 + 临时 + 法宝 + 升级）
    //   移速     —— Player.baseMoveSpeed（含法宝加成）
    //   生命回复 —— Player.effectiveHpRegen（含法宝加成）
    //   五行减伤 —— Player.elementReductionTotal（升级卡 + 法宝 + 护盾加成，逐项乘算）
    const player = game.player;
    const level = game.level ?? 1;
    const kills = game.kills ?? 0;
    const elapsed = game.elapsed ?? 0;
    // 防御取 Player.getDefenseTotal：把「坚震甲胄进化 · 护盾存在期间的额外防御」算进去，
    // 否则面板会比实际结算少一截（结算已经在用它了）
    const defense = player ? Math.round(player.getDefenseTotal()) : 0;
    const moveSpeed = Math.round(player ? player.baseMoveSpeed : stats.moveSpeed);
    const hpRegen = (player ? player.effectiveHpRegen : stats.hpRegen).toFixed(1);
    const curHp = Math.ceil(player ? player.hp : 0);
    const maxHp = Math.ceil(stats.maxHp);
    const shield = player ? Math.round(player.earthShield ?? 0) : 0;
    const fireShield = player ? Math.round(player.fireShield ?? 0) : 0;
    const voidShield = player ? Math.round(player.voidShield ?? 0) : 0;
    const shieldParts: string[] = [];
    if (shield > 0) shieldParts.push(`土+${shield}`);
    if (fireShield > 0) shieldParts.push(`火+${fireShield}`);
    if (voidShield > 0) shieldParts.push(`塔+${voidShield}`);
    // 必须读 elementReductionTotal，不能只读 stats.elementReduction：
    // 后者只有升级卡那一条来源，法宝（镇岳神石 35%）与坚震甲胄进化的护盾加成
    // 都记在 Player 上。此前面板少显示这一截，玩家会以为法宝没生效。
    const elemReduce = Math.round(
      (player ? player.elementReductionTotal : (stats.elementReduction ?? 0)) * 100,
    );
    const statusResist = Math.round((stats.statusResistance ?? 0) * 100);
    /**
     * 普攻雷弹的实际伤害（一发打出去的数）。
     *
     * 与 Player.fireLightning 共用 PlayerGrowth.basicAttackDamageOf —— 上面那项
     * 「伤害」是基础值，不含等级倍率（+2%/级）与拳头强化（×1.25/层），
     * 两者差好几倍，只显示基础值玩家会以为升级卡没生效。
     * 磁场转动（×2 / ×3 / ×4，随等级）是临时增益，不计入面板。
     */
    const basicAtk = Math.round(basicAttackDamageOf(
      stats, level, player ? player.treasureBasicAttackDamageMul : 1,
    ));

    // 按属性语义分色：生命朱红、护盾天蓝、防御铜金、伤害炽橙、普攻雷金、攻速青碧、
    // 暴击绯玫、移速嫩绿、生命回复翠绿、五行减伤五色条、状态抗性紫晶。
    // 只染左侧色条 + 标签 + 数值文字，卡底仍保持近黑墨底（不压对比度）。
    const chips = [
      { label: '生命', value: `${curHp}/${maxHp}`, bar: 0xd94b3d, text: '#f57568', labelColor: '#cf9a92' },
      { label: '护盾', value: shieldParts.length ? shieldParts.join(' ') : '—', bar: 0x4a9de0, text: '#80c4ff', labelColor: '#9bbad6' },
      { label: '防御', value: String(defense), bar: 0xb98f45, text: '#eac470', labelColor: '#c7b58d' },
      // 背水一战（残血固定基础伤害）算进这一格：它每次都加在最终伤害上，
      // 只显示裸 stats.damage 会让玩家以为残血时那张卡没生效。
      {
        label: '法术基数',
        value: String(Math.round(stats.damage + (stats.desperateDamage ?? 0))),
        bar: 0xe06e2d, text: '#ff9a5c', labelColor: '#cda285',
      },
      { label: '单次普攻', value: String(basicAtk), bar: 0xdfba32, text: '#ffe066', labelColor: '#c6ba89' },
      {
        label: '攻速',
        // 含法宝的普攻攻速（造化玉碟）：面板与 `Player` 的实际开火间隔同源
        value: `${(stats.attackSpeed * (player ? player.treasureBasicAttackSpeedMul : 1)).toFixed(1)}/s`,
        bar: 0x3dbfb3, text: '#6fe5d8', labelColor: '#94c7c0',
      },
      { label: '暴击率', value: `${Math.round((stats.critChance ?? 0) * 100)}%`, bar: 0xd4538c, text: '#ff85b3', labelColor: '#c598ad' },
      { label: '移速', value: String(moveSpeed), bar: 0x7ac74f, text: '#a6e872', labelColor: '#afc795' },
      { label: '生命回复', value: `${hpRegen}/s`, bar: 0x3dbb6b, text: '#79e6a1', labelColor: '#96c6a8' },
      { label: '五行减伤', value: `${elemReduce}%`, bar: 0xc9a86a, text: '#f0d49a', labelColor: '#bfb8a4' },
      { label: '状态抗性', value: `${statusResist}%`, bar: 0x9a7ce0, text: '#c8a8ff', labelColor: '#b1a3d2' },
    ];

    const spellsAll = stats.spells as any[];

    // ===== 尺寸：全部由条目数算出来，新增一项不会把内容顶出框外 =====
    const frameW0 = Math.min(560, viewW(this) - 56);
    const narrow = frameW0 < 470;
    /**
     * 「矮屏」= 手机横屏（高度 390 上下）。
     *
     * 竖屏有 844 的高度可以竖着堆，横屏只有 390：同样是 12 格数值 + 十来个法术，
     * 按竖屏的尺寸排必然溢出（实测只能露出 3 个法术、剩下写「还有 9 项」）。
     * 矮屏改**压缩档**：数值格 38 高、法术走单行卡（名称 + 数值同一行）、列数加宽到 4，
     * 12 个法术正好 3 行放完。
     */
    const short = viewH(this) < 620;
    // 12 格（11 项数值 + 五行相克）在两种列数下都刚好填满：
    // 竖屏 2 列 × 6 行、横屏 4 列 × 3 行。
    const chipCols = narrow ? 2 : 4;
    const spellCols = short ? 4 : (narrow ? 2 : 3);

    /**
     * 数值格高度：手机竖屏（narrow）再压一档。
     *
     * 竖屏 2 列 × 6 行，44+8 的格子光上半屏就吃掉 312px，法术区被挤到只剩
     * 三四行（小屏机上还会被面板上限裁掉）。压到 34+5 = 234 后腾出约 78px，
     * 正好多出一整行法术卡（2 个法术）；格子还容得下「标签 10px + 数值 14px」。
     */
    const chipCompact = narrow && !short;
    const CHIP_H = short ? 38 : (chipCompact ? 36 : 44);
    const CARD_H = short ? 22 : 34;
    const GAP = short ? 6 : (chipCompact ? 5 : 8);
    const CARD_GAP = short ? 4 : 6;
    const TOP = short ? 64 : (chipCompact ? 68 : 74);   // 标题 + 副标题
    const DIV = short ? 10 : 14;      // 分隔线上下留白
    const SECTION = 22;               // 「五行法术」标题
    const BOTTOM = 34;                // 底部留白（要压住「点击空白处…」那一行）

    /** 格子内部的文字基线随格子高度走：34 高的格子按 44 的排版会顶到边框 */
    const chipDense = CHIP_H < 40;
    const chipLabelDy = chipDense ? 3 : 7;
    const chipValueDy = chipDense ? 17 : 20;
    const chipValueFont = chipDense ? '14px' : '15px';

    const chipRows = Math.ceil((chips.length + 1) / chipCols);
    const spellRows = Math.max(1, Math.ceil(spellsAll.length / spellCols));
    const needH = TOP + chipRows * (CHIP_H + GAP) + DIV + SECTION
      + spellRows * (CARD_H + CARD_GAP) + BOTTOM;
    // PanelFrame 自身还会按 margin 再夹一次（小屏 margin 20），这里用同一档上限
    const availH = viewH(this) - 40;
    const panelH = Phaser.Math.Clamp(needH, 300, availH);

    const frame = new PanelFrame(this, {
      title: '老雷 · 修行录',
      subtitle: `境界 Lv.${level} · 击杀 ${kills} · 存活 ${formatTime(elapsed)}`,
      color: 0xd9b46c,
      material: 'stele',
      width: frameW0,
      height: panelH,
      pauseScene: 'Game',
      onClose: () => { if (this.statsFrame === frame) this.statsFrame = null; },
    });
    this.statsFrame = frame;

    /**
     * 内容层：数值格 + 法术卡全部塞进这个容器。
     * 条目超出面板高度时只滚动它，标题/关闭键保持不动 —— 原来的做法是
     * 按剩余高度截断并写「…还有 N 项」，手机上等于永远看不全自己的法术。
     */
    const content = frame.content;

    const hw = frame.halfW;
    const hh = frame.halfH;
    const padX = 22;
    const startX = -hw + padX;
    const cellW = (frame.width - padX * 2 - GAP * (chipCols - 1)) / chipCols;

    // ===== 数值格 =====
    const chipTop = -hh + TOP;
    const chipsG = this.add.graphics();
    /** 一格底板：投影 + 玻璃底 + 细边 + 左侧类别色条 */
    const paintCell = (cx: number, cy: number, h: number, color: number): void => {
      paintCinePlate(chipsG, cx, cy, cellW, h, { color, cut: 6 });
    };

    chips.forEach((c, i) => {
      const cx = startX + (i % chipCols) * (cellW + GAP);
      const cy = chipTop + Math.floor(i / chipCols) * (CHIP_H + GAP);
      paintCell(cx, cy, CHIP_H, c.bar);
      if (c.label === '五行减伤') {
        // 五行减伤是五行的合并减伤，左侧色条拆成金木水火土五段叠色
        const els: Element[] = ['metal', 'wood', 'water', 'fire', 'earth'];
        const topPad = Math.min(8, CHIP_H * 0.18);
        const segH = (CHIP_H - topPad * 2 - 4) / 5;
        els.forEach((el, k) => {
          chipsG.fillStyle(ELEMENT_COLORS[el], 0.95);
          chipsG.fillRect(cx + 1.2, cy + topPad + k * (segH + 1), 2.4, segH);
        });
      }
    });

    // 第 12 格：五行相克（金→木→土→水→火，相克 ×2）
    const guideIdx = chips.length;
    const gcx = startX + (guideIdx % chipCols) * (cellW + GAP);
    const gcy = chipTop + Math.floor(guideIdx / chipCols) * (CHIP_H + GAP);
    paintCell(gcx, gcy, CHIP_H, CINE_GOLD_HEX);
    content.add(chipsG);

    // 批次 G（P1-4 收尾）：数值与标签不再铺彩虹字色，统一象牙白数值 + 暖灰标签，
    // 属性分类色只由左侧色条承担（五行减伤格保留五段五色竖条）。
    chips.forEach((c, i) => {
      const cx = startX + (i % chipCols) * (cellW + GAP);
      const cy = chipTop + Math.floor(i / chipCols) * (CHIP_H + GAP);
      content.add(this.add.text(cx + 10, cy + chipLabelDy, c.label, {
        fontFamily: FONT_SANS,
        fontSize: '11px',
        color: '#c4baa6',
      }));
      content.add(this.add.text(cx + 10, cy + chipValueDy, c.value, {
        fontFamily: FONT_SANS,
        fontSize: chipValueFont,
        color: '#f2ead6',
        fontStyle: 'bold',
      }));
    });

    // 五行相克：五个小珠按相克顺序排一行，读一次就记住谁克谁
    content.add(this.add.text(gcx + 10, gcy + chipLabelDy, '五行相克 ×2', {
      fontFamily: FONT_SANS,
      fontSize: '11px',
      color: '#bdb4a4',
    }));
    const ELEM_ROW: { el: Element; ch: string }[] = [
      { el: 'metal', ch: '金' },
      { el: 'wood', ch: '木' },
      { el: 'earth', ch: '土' },
      { el: 'water', ch: '水' },
      { el: 'fire', ch: '火' },
    ];
    {
      const R = chipDense ? 6 : 7;
      const usable = cellW - 22 - R * 2;
      const step = Math.min(R * 3.4, usable / (ELEM_ROW.length - 1));
      const orbG = this.add.graphics();
      ELEM_ROW.forEach(({ el, ch }, i) => {
        const ox = gcx + 12 + R + i * step;
        const oy = gcy + (chipDense ? 24 : 30);
        const col = ELEMENT_COLORS[el] ?? COLORS.TEXT_CYAN;
        orbG.fillStyle(col, 0.2);
        orbG.fillCircle(ox, oy, R);
        orbG.lineStyle(1.4, col, 0.9);
        orbG.strokeCircle(ox, oy, R);
        // 相克箭头：两珠之间一道短横，读作「A 克 B」
        if (i < ELEM_ROW.length - 1) {
          orbG.lineStyle(1.2, CINE_GOLD_HEX, 0.45);
          orbG.beginPath();
          orbG.moveTo(ox + R + 2, oy);
          orbG.lineTo(ox + step - R - 2, oy);
          orbG.strokePath();
        }
        content.add(this.add.text(ox, oy, ch, {
          fontFamily: FONT_SANS,
          fontSize: '11px',
          color: colorToStr(col),
          fontStyle: 'bold',
        }).setOrigin(0.5));
      });
      content.add(orbG);
    }

    // ===== 分隔线 =====
    const divY = chipTop + chipRows * (CHIP_H + GAP) + DIV / 2;
    const divG = this.add.graphics();
    divG.lineStyle(1, CINE_GOLD_HEX, 0.26);
    divG.beginPath();
    divG.moveTo(startX, divY);
    divG.lineTo(hw - padX, divY);
    divG.strokePath();
    content.add(divG);

    // ===== 五行法术：两行式卡片 =====
    let cursor = divY + DIV / 2 + 4;
    content.add(this.add.text(startX, cursor, '五行法术', {
      fontFamily: FONT_SERIF,
      fontSize: '14px',
      color: CINE_GOLD,
      fontStyle: 'bold',
    }));
    cursor += SECTION;

    const cardW = (frame.width - padX * 2 - GAP * (spellCols - 1)) / spellCols;
    /** 粗略估宽（CJK 1em / 其余 0.56em）：只用来决定是否截断名称，不必精确 */
    const estWidth = (str: string, fs: number): number => {
      let w = 0;
      for (const ch of str) w += /[\u2e80-\u9fff\uff00-\uffef]/.test(ch) ? fs : fs * 0.56;
      return w;
    };
    const ellipsize = (str: string, fs: number, maxW: number): string => {
      if (maxW <= 0) return '';
      if (estWidth(str, fs) <= maxW) return str;
      let out = '';
      for (const ch of str) {
        if (estWidth(out + ch + '…', fs) > maxW) break;
        out += ch;
      }
      return out + '…';
    };

    if (spellsAll.length === 0) {
      content.add(this.add.text(startX + 6, cursor + 2, '（暂无）', {
        fontFamily: FONT_SANS, fontSize: '12px', color: '#7d7a72',
      }));
    } else {
      // 不再按剩余高度截断：超出部分靠拖动 / 滚轮查看（见函数末尾的滚动配置）
      const visible = spellsAll.length;
      const cardsG = this.add.graphics();
      // **必须先入容器再画**：Graphics 是即时绘制的，层级由它在容器里的位置决定。
      // 原实现把 `content.add(cardsG)` 放在循环之后，整块卡底就盖在了所有文字上面 ——
      // 0.8 不透明度的深底一压，卡片文字自然全线发闷，改颜色、提亮度都治不好。
      content.add(cardsG);

      for (let i = 0; i < visible; i++) {
        const sp = spellsAll[i];
        const stacks = stats.spellStacks[sp.id] ?? 0;
        const cap = spellStackCap(sp.id);
        const lvLabel = cap > 0 ? `Lv.${stacks}/${cap}` : `Lv.${stacks}`;
        // 与施法共用 getSpellDamage，含法宝的五行/全局法术加成
        const dmg = getSpellDamage(sp, stats);
        // getSpellDamage 是「每次结算的单次伤害」基数（非 DPS），按技能定位标清「单次/场域/反伤」，
        // 不再给全部法术笼统写「伤害」（评审报告 P1-4）。
        const dmgTag = (sp.type === 'vortex' || sp.type === 'drain' || sp.type === 'root' || sp.type === 'pullField')
          ? '场域'
          : (sp.type === 'counter' || sp.type === 'deflect') ? '反伤' : '单次';
        const dmgLabel = dmg === null
          ? (sp.damageKind === 'heal'
            ? `治疗 ${fmtNum(getSpellHeal(sp, stats))}`
            : sp.damageKind === 'special'
              ? (sp.type === 'frostTrail'
                ? `斩杀 ${Math.round(frostMeltRatioForStacks(stacks) * 100)}%`
                : (sp.damageLabel ?? '特殊伤害'))
              : '护盾')
          : `${dmgTag} ${Math.round(dmg)}`;
        const ec = ELEMENT_COLORS[sp.element as Element] ?? COLORS.TEXT_CYAN;
        const x = startX + (i % spellCols) * (cardW + GAP);
        const y = cursor + Math.floor(i / spellCols) * (CARD_H + CARD_GAP);

        // 与上方数值格同一套配方：投影 + 玻璃底 + 细边 + 左侧元素色条。
        // 两段用同一配方，面板上下才不会一半亮一半糊；元素色只做「锚点」（色条 + 图标），
        // 不给整块卡底染色 —— 染色会压低文字与底的对比，正是之前看着暗的原因。
        paintCinePlate(cardsG, x, y, cardW, CARD_H, { color: ec, cut: 5 });

        const fullName = sp.name + (sp.evolved ? ' ★' : '');
        if (short) {
          // 压缩档（横屏）：名称与数值挤在同一行，22 高的卡才排得进 3 行
          content.add(this.add.image(x + 11, y + CARD_H / 2, spellIconTexture(this, sp.id))
            .setDisplaySize(14, 14));
          // 压缩档里「伤害 23」这四个字太占宽：只留数字，含义交给颜色与详情弹窗
          const dmgShort = dmg === null
            ? (sp.damageKind === 'heal'
              ? `治${fmtNum(getSpellHeal(sp, stats))}`
              : sp.damageKind === 'special'
                ? (sp.type === 'frostTrail'
                  ? `斩${Math.round(frostMeltRatioForStacks(stacks) * 100)}%`
                  : '已损')
                : '盾')
            : `${Math.round(dmg)}`;
          const tail = `${lvLabel} · ${dmgShort}`;
          const tailW = Math.min(cardW * 0.5, estWidth(tail, 11) + 4);
          content.add(this.add.text(x + cardW - 6, y + CARD_H / 2, tail, {
            fontFamily: FONT_SANS,
            fontSize: '11px',
            color: CINE_BRIGHT_GOLD,
          }).setOrigin(1, 0.5));
          content.add(this.add.text(x + 20, y + CARD_H / 2,
            ellipsize(fullName, 11, cardW - 28 - tailW), {
              fontFamily: FONT_SANS,
              fontSize: '11px',
              color: CINE_IVORY,
            }).setOrigin(0, 0.5));
        } else {
          content.add(this.add.image(x + 13, y + CARD_H / 2, spellIconTexture(this, sp.id))
            .setDisplaySize(18, 18));

          // 三要素分三级视觉重量，和上方数值格同一套读法：
          //   名称 11px 亮白独占一行（不再被等级挤掉）+ 等级 10px 灰（挂件）+ 数值 12px 粗亮色（主信息）
          // 4 列窄卡时若把等级塞进第一行右侧，5 字法术名会被截成「青木…」，所以等级下移到第二行行首。
          content.add(this.add.text(x + 26, y + 3, ellipsize(fullName, 12, cardW - 34), {
            fontFamily: FONT_SANS,
            fontSize: '12px',
            color: CINE_IVORY,
          }));
          const lvW = estWidth(lvLabel, 11);
          content.add(this.add.text(x + 26, y + 18, lvLabel, {
            fontFamily: FONT_SANS,
            fontSize: '11px',
            color: '#bdb4a4',
          }));
          content.add(this.add.text(x + 26 + lvW + 6, y + 18, dmgLabel, {
            fontFamily: FONT_SANS,
            fontSize: '12px',
            color: CINE_BRIGHT_GOLD,
            fontStyle: 'bold',
          }));
        }

        const hit = this.add.rectangle(x + cardW / 2, y + CARD_H / 2, cardW, CARD_H, COLORS.WHITE, 0)
          .setInteractive({ useHandCursor: true });
        hit.on('pointerover', () => hit.setFillStyle(COLORS.WHITE, 0.06));
        hit.on('pointerout', () => hit.setFillStyle(COLORS.WHITE, 0));
        hit.on('pointerdown', () => {
          // 输入不受遮罩约束：卡片滚出可视区后不该还能点开详情
          if (y + content.y < viewTopLocal - 2 || y + content.y + CARD_H > viewBottomLocal + 2) return;
          // desc 是池子里的初始文案，叠加后数值早变了：补一行实时的当前值
          const live = this.spellLiveLine(sp, stats);
          const lvTitle = cap > 0 ? `等级 Lv.${stacks} / ${cap}` : `等级 Lv.${stacks}`;
          this.showPanelPopup(frame, sp.name,
            [`${lvTitle}${sp.evolved ? ' · ★ 已进化' : ''}`, sp.desc, live]
              .filter(s => s).join('\n'), ec);
        });
        content.add(hit);
      }


    }
    // ===== 溢出滚动：拖动 / 滚轮查看剩余法术 =====
    // 内容底边（面板局部坐标）：needH 已含全部条目与底部留白
    const contentEnd = -hh + needH - BOTTOM;
    // 可视区上沿压在副标题下（-hh+TOP-2），下沿停在底部提示行之上：
    // 之前上沿算到了副标题里侧，滚动时格子会从标题字上划过去
    const viewTopLocal = -hh + TOP - 2;
    const viewBottomLocal = hh - BOTTOM;
    const scrollMax = Math.max(0, contentEnd - (viewBottomLocal - 4));
    if (scrollMax > 0) {
      const W = viewW(this);
      const H = viewH(this);
      // 遮罩用世界坐标：内容在 root(屏幕中心) → content → 本容器三层里
      const maskG = this.make.graphics({ x: 0, y: 0 }, false);
      maskG.fillStyle(0xffffff);
      maskG.fillRect(
        W / 2 - hw + 10, H / 2 + viewTopLocal,
        frame.width - 20, viewBottomLocal - viewTopLocal,
      );
      content.setMask(maskG.createGeometryMask());

      let dragging = false;
      let dragStartY = 0;
      let dragStartScroll = 0;
      let moved = 0;
      const applyScroll = (next: number): void => {
        const v = Phaser.Math.Clamp(Math.round(next / 6) * 6, 0, scrollMax);
        if (v !== -content.y) content.y = -v;
      };
      this.input.on('pointerdown', (p: Phaser.Input.Pointer) => {
        // 只接管面板正文区域：标题栏与关闭键不能被拖拽吃掉
        if (p.worldY < H / 2 + viewTopLocal || p.worldY > H / 2 + viewBottomLocal) return;
        if (Math.abs(p.worldX - W / 2) > hw) return;
        dragging = true;
        moved = 0;
        dragStartY = p.worldY;
        dragStartScroll = -content.y;
      });
      this.input.on('pointermove', (p: Phaser.Input.Pointer) => {
        if (!dragging) return;
        const dy = p.worldY - dragStartY;
        if (Math.abs(dy) > moved) moved = Math.abs(dy);
        applyScroll(dragStartScroll - dy);
      });
      const endDrag = (): void => { dragging = false; };
      this.input.on('pointerup', endDrag);
      this.input.on('pointerupoutside', endDrag);
      this.input.on('wheel', (_p: Phaser.Input.Pointer, _o: unknown, _dx: number, dy: number) => {
        applyScroll(-content.y + dy * 0.5);
      });
      void moved;
    }
  }

  /**
   * 伤害统计面板（局内二级菜单）。
   *
   * 数据只读 `DamageStats` 单例：PanelFrame 打开时会 `pause('Game')`，
   * 面板存活期间不会产生新伤害，所以**打开瞬间取一次快照**即可，
   * 不需要挂 `ui-update` 实时刷新（那会变成每帧重绘一块面板）。
   *
   * 五类互斥且之和等于总量，因此占比直接 `value / total`；
   * `total = 0` 时一律显示 0%，不做除法。
   */
  /**
   * 伤害统计面板（局内二级菜单）。
   *
   * 数据只读 `DamageStats` 单例：PanelFrame 打开时会 `pause('Game')`，
   * 面板存活期间不会产生新伤害，所以**打开瞬间取一次快照**即可，
   * 不需要挂 `ui-update` 实时刷新（那会变成每帧重绘一块面板）。
   *
   * 明细的排版与绘制统一在 `ui/DamageBreakdown`：战后明细面板用的是同一份实现，
   * 两处不能各写一套，否则颜色、顺序与紧凑档规则会慢慢分叉。
   */
  private showDamagePanel(): void {
    // 已开则关（按钮即开关）
    if (this.damageFrame) { this.damageFrame.close(); return; }

    // 56 = PanelFrame 宽屏下的上下边距（28×2）：先扣掉，面板高度才不会被二次裁剪
    const layout = layoutDamagePanel(viewH(this) - 56);

    const frame = new PanelFrame(this, {
      title: '伤害统计',
      subtitle: '本局累计 · 五类互斥，合计等于总伤害',
      color: 0xd9b46c,
      material: 'stele',
      steleColor: 0xc9a86a,
      width: Math.min(460, viewW(this) - 40),
      height: layout.height,
      pauseScene: 'Game',
      hint: '统计实际落地伤害 · 点击空白处或 ESC 关闭',
      onClose: () => {
        if (this.damageFrame !== frame) return;
        // 遮罩与场景级输入监听不随框体销毁，必须显式释放
        this.damageView?.dispose();
        this.damageView = null;
        this.damageFrame = null;
      },
    });
    this.damageFrame = frame;
    // 打开瞬间冻结一份快照：Game 已被 pause，切页都读同一份
    const damageSnap = damageStats.snapshot();
    // 五行法术明细附带当前等级（唯一来源 spellStacks，不另存一份）
    const spellStacks = this.game.scene.getScene('Game') as
      { stats?: { spellStacks?: Record<string, number> } } | null;
    for (const d of damageSnap.details.spell) {
      d.level = spellStacks?.stats?.spellStacks?.[d.key];
    }
    this.damageView = new DamagePanelView(this, frame, damageSnap, layout);
    this.damageView.render();
  }

  /**
   * 法术详情里的「当前」一行。
   *
   * 池子里的 `desc` 是**初始**文案（例如「每5秒恢复30生命」），叠加/进化之后
   * 数值早就变了；只显示 desc 会出现「列表里治疗 65.9、弹窗里写 30」的矛盾。
   * 这里按当前法术对象重算一遍，所有数字统一走 fmtNum，避免浮点尾巴。
   */
  private spellLiveLine(sp: any, stats: PlayerStats): string {
    const parts: string[] = [];
    const dmg = getSpellDamage(sp, stats);
    if (dmg !== null) {
      // 焚血符的伤害 = 1.5 倍基础 + **本次实际自损的生命 × 法宝伤害加成**。
      // 自损部分随当前血量浮动，所以面板写出实时加成系数，不能只写「+ 自损生命」。
      const paidHpMul = sp.type === 'sacrifice'
        ? getTreasureSpellBonus(stats.equippedTreasures, sp.element).damageMul
        : 1;
      parts.push(sp.type === 'sacrifice'
        ? `伤害 ${Math.round(dmg)} + 自损 ×${fmtNum(paidHpMul)}`
        : `伤害 ${Math.round(dmg)}`);
    } else if (sp.damageKind === 'special') {
      parts.push(sp.type === 'frostTrail'
        ? `斩杀 ${Math.round(frostMeltRatioForStacks(stats.spellStacks[sp.id] ?? 1) * 100)}%`
        : (sp.damageLabel ?? '特殊伤害'));
    }
    if (sp.damageKind === 'heal') parts.push(`治疗 ${fmtNum(getSpellHeal(sp, stats))}`);
    // 罡气反震：额外那一段 = 已损失生命 × 该系数（含法宝伤害加成），
    // 与焚血符同理 —— 它随当前血量浮动，面板只能写系数、不能写死数字。
    if (sp.type === 'counter') {
      const lostMul = COUNTER_PALM.lostHpRatio
        * getTreasureSpellBonus(stats.equippedTreasures, 'metal').damageMul;
      parts.push(`+ 已损生命 ×${fmtNum(lostMul)}`);
      if (sp.evolved) parts.push(`追伤 当前生命 ×${fmtNum(EVOLVED.counterEvolvedHpRatio)}`);
    }
    if (sp.type === 'drain') {
      parts.push(`吸血上限 ${Math.max(1, stats.spellStacks[sp.id] ?? 1) * DRAIN_LIFESTEAL_CAP_PER_STACK}/秒`);
    }
    // 罡气反震实际判定只看 COUNTER_PALM 掌路长宽，sp.range 仅作其它用途，不能当掌长显示
    if (sp.type === 'counter') parts.push(`掌长 ${COUNTER_PALM.length}`);
    else if (sp.range) parts.push(`范围 ${fmtNum(sp.range)}`);
    // 回旋炎波的反弹次数随叠加层数增长：与 planSpell 取同一个函数，面板不会写成固定的 3 次
    if (sp.type === 'bounce') parts.push(`反弹 ${bounceCountFor(sp, stats)} 次`);
    // 千机飞刃同理：枚数 = 基础枚数 + 层数 − 1
    if (sp.type === 'volley') parts.push(`飞刃 ${volleyCountFor(sp, stats)} 枚`);
    // 沧溟引潮的净化间隔随层数缩短：面板必须写实时值，否则弹窗永远是「3.3 秒」
    if (sp.type === 'pullField') parts.push(`净化 ${fmtNum(pullDispelIntervalFor(sp, stats))} 秒/次`);
    // 受击反震走内置触发冷却 getTriggerCooldown，与自动施法间隔 getSpellInterval 不是同一个数
    if (sp.type === 'counter') parts.push(`冷却 ${fmtNum(getTriggerCooldown(sp))} 秒`);
    else if (sp.interval) parts.push(`间隔 ${fmtNum(getSpellInterval(sp, stats))} 秒`);
    if (sp.duration) parts.push(`持续 ${fmtNum(sp.duration)} 秒`);
    return parts.length ? `当前：${parts.join(' · ')}` : '';
  }

  /**
   * 面板内的详情弹窗。
   * 挂在 `frame.content` 末尾，天然压在面板内容之上；点击任意处关闭，
   * 面板自身关闭时随容器一起销毁，不需要额外清理。
   */
  private showPanelPopup(frame: PanelFrame, title: string, desc: string, color: number): void {
    if (frame.isClosed) return;
    frame.content.getByName('panelPopup')?.destroy();

    const boxW = Math.min(380, frame.width - 56);
    // Phaser 的 wordWrap 只按空格断行，中文长句不会折行 —— 用项目的按字数折行
    const charsPerLine = Math.max(8, Math.floor((boxW - 48) / 13));
    const wrapped = desc.split('\n')
      .map(line => wrapByChars(line, charsPerLine).replace(/\n$/, ''))
      .join('\n');
    const body = this.add.text(0, 0, wrapped, {
      fontFamily: FONT_SANS,
      fontSize: '13px',
      color: '#e8eef5',
      lineSpacing: 6,
    }).setOrigin(0, 0);
    const boxH = 46 + body.height + 30;

    const c = this.add.container(0, 0).setName('panelPopup');
    // 压暗面板其余内容并吞掉点击
    const shade = this.add.rectangle(0, 0, frame.width, frame.height, COLORS.BLACK, 0.62)
      .setInteractive();
    shade.on('pointerdown', () => c.destroy());
    c.add(shade);

    const g = this.add.graphics();
    g.fillStyle(COLORS.BLACK, 0.55);
    traceChamfer(g, boxW, boxH, 11, 0, 4);
    g.fillPath();
    g.fillStyle(0x1b2123, 0.99);
    traceChamfer(g, boxW, boxH, 11);
    g.fillPath();
    g.lineStyle(1.6, 0xc9a86a, 0.85);
    traceChamfer(g, boxW - 1, boxH - 1, 11);
    g.strokePath();
    // 内沿墨线与顶部标题分隔金线
    g.lineStyle(1, 0x05080a, 0.85);
    traceChamfer(g, boxW - 6, boxH - 6, 9);
    g.strokePath();
    g.fillStyle(0xc9a86a, 0.35);
    g.fillRect(-boxW / 2 + 16, -boxH / 2 + 27, boxW - 32, 1);
    c.add(g);

    c.add(this.add.text(-boxW / 2 + 24, -boxH / 2 + 6, title, {
      fontFamily: FONT_SERIF,
      fontSize: '15px',
      color: colorToStr(color),
      fontStyle: 'bold',
    }));
    body.setPosition(-boxW / 2 + 24, -boxH / 2 + 38);
    c.add(body);
    c.add(this.add.text(0, boxH / 2 - 15, '点击关闭', {
      fontFamily: FONT_SANS,
      fontSize: '10px',
      color: '#546e7a',
    }).setOrigin(0.5));

    frame.content.add(c);
  }

  /** 法宝面板：选中 → 交换模式（框体走 PanelFrame） */
  private showTreasurePanel(): void {
    // 已开则关（按钮即开关）
    if (this.treasureFrame) { this.treasureFrame.close(); return; }

    const stats = getGameBridge<GameTreasureBridge>(this.scene)?.stats;
    if (!stats) return;

    // 先按栏位排布算出需要多高，避免背包只有几件时下方留出大片空白
    const frameW = Math.min(580, viewW(this) - 56);
    const bagCount = stats.treasures.length;
    const gap = 8;
    const areaW = frameW - 44;
    const maxH = Math.min(560, viewH(this) - 56);
    // 矮屏压缩档：先按可用高度定详情块高度，再逐档试格子尺寸
    this.treasureDetailH = maxH < 420 ? TREASURE_DETAIL_H_SHORT : TREASURE_DETAIL_H - 8;
    const detailBlockH = this.treasureDetailH;
    let slotSize = 68;
    let panelH = 400;
    for (; slotSize >= 40; slotSize -= 4) {
      const cols = Math.max(1, Math.floor((areaW + gap) / (slotSize + gap)));
      const rows = Math.max(1, Math.ceil(bagCount / cols));
      const gridH = rows * slotSize + (rows - 1) * gap;
      // 末尾多留详情块（熔铸按钮钉在它内部，不吃额外高度）
      panelH = 78 + 24 + slotSize + 16 + 24 + gridH + 44 + detailBlockH + 8;
      // 装备栏固定 5 格，必须也能排进面板宽度（窄屏上这是真正的约束）
      if (slotSize * 5 + gap * 4 <= areaW && panelH <= maxH) break;
    }
    panelH = Math.min(panelH, maxH);

    // 默认展示第一件已装备的法宝：面板一打开就有内容，不用先点
    this.treasureDetailShown = (stats.equippedTreasures as any[]).find(t => t) ?? null;

    const autoOn = SaveSystem.getAutoSynthesis();
    const frame = new PanelFrame(this, {
      title: '法宝 · 装备栏',
      subtitle: autoOn ? '点击栏位查看详情 · 再点其它栏位交换' : '自动合成已关闭 · 点击法宝进入手动合成',
      color: 0xd9b46c,
      material: 'stele',
      width: frameW,
      height: panelH,
      pauseScene: 'Game',
      onClose: () => {
        for (const el of this.treasureSlots) this.tweens.killTweensOf(el);
        for (const tw of this.treasureGlowTweens) tw.remove();
        this.treasureGlowTweens = [];
        this.treasureSlots = [];
        this.treasureSelected = null;
        this.treasureDetailShown = null;
        this.treasureMeltMsg = null;
        if (this.treasureFrame === frame) this.treasureFrame = null;
      },
    });
    this.treasureFrame = frame;
    this.treasureSelected = null;
    this.treasureMeltMsg = null;

    this.renderTreasureSlots(stats);
  }

  /** 渲染法宝栏位（装备栏 + 背包栏），坐标全部为面板局部坐标 */
  private renderTreasureSlots(stats: any): void {
    const frame = this.treasureFrame;
    if (!frame || frame.isClosed) return;

    for (const el of this.treasureSlots) {
      this.tweens.killTweensOf(el);
      el.destroy(true);
    }
    for (const tw of this.treasureGlowTweens) tw.remove();
    this.treasureGlowTweens = [];
    this.treasureSlots = [];

    const hw = frame.halfW;
    const hh = frame.halfH;
    const gap = 8;
    const areaW = frame.width - 44;
    const top = -hh + 78;
    const autoOn = SaveSystem.getAutoSynthesis();
    // 关闭自动合成时：材料齐全、可以手动合成的法宝在格子上加淡金呼吸光晕
    const readyIds = new Set<string>();
    if (!autoOn) {
      const allT = [...(stats.equippedTreasures as any[]).filter(Boolean), ...(stats.treasures as any[]).filter(Boolean)];
      // 手动合成口径：含聚灵佩替代路线，聚灵佩本身也会跟着呼吸
      for (const r of checkSynthesizable(allT)) {
        for (const m of r.materials) readyIds.add(m.id);
      }
      for (const baseId of PENDANT_SUBSTITUTE_BASE_IDS) {
        if (canSubstituteWithPendant(allT, baseId)) {
          readyIds.add(baseId);
          readyIds.add(PENDANT_TREASURE_ID);
        }
      }
    }
    // 底部留出详情块的高度（熔铸按钮就钉在这块里，不额外占高）：网格不允许压进去
    const bottomLimit = hh - 30 - this.treasureDetailH;
    const bag = stats.treasures as any[];

    // 档位自适应：优先 68px，装不下就逐档缩小到 44px，尽量把所有法宝放进一屏
    let size = 68;
    let cols = 1;
    let rows = 1;
    for (; size >= 40; size -= 4) {
      cols = Math.max(1, Math.floor((areaW + gap) / (size + gap)));
      const gridTop = top + 24 + size + 16 + 24;
      // 这里不能 `Math.max(1, ...)` 兜底：矮屏上算出来是 0 行时假装有 1 行，
      // 循环会立刻以 68 的大格子"成功"退出，结果背包格直接压到详情块上（旧版就是这样）。
      rows = Math.floor((bottomLimit - gridTop + gap) / (size + gap));
      if (rows >= 1 && size * 5 + gap * 4 <= areaW && cols * rows >= bag.length) break;
    }
    rows = Math.max(1, rows);
    const capacity = cols * rows;

    // ---- 装备栏 ----
    this.treasureSlots.push(this.add.text(-hw + 22, top, '【装备中】生效中', {
      fontFamily: FONT_SANS,
      fontSize: '13px',
      color: '#d9b46c',
      fontStyle: 'bold',
    }));
    // 业值常驻在这一行右端：熔铸的产物要有地方"落账"，
    // 放段标行而不是新开一行，面板高度一分不涨。
    this.treasureSlots.push(this.add.text(hw - 22, top, `业值 ${stats.karma ?? 0}`, {
      fontFamily: FONT_SANS,
      fontSize: '13px',
      color: '#e8c37a',
      fontStyle: 'bold',
    }).setOrigin(1, 0));

    // ---- 自动合成开关（默认开；关闭后才能点法宝进手动合成页）----
    {
      const bw = 86;
      const bh = 20;
      const bx = 12;
      const by = top + 9;
      const tg = this.add.graphics();
      const paintToggle = (hover: boolean): void => {
        tg.clear();
        paintChamfer(tg, bx - bw / 2, by - bh / 2, bw, bh, {
          cut: 5,
          fill: autoOn ? 0x2a2318 : 0x14181a,
          fillAlpha: hover ? 0.98 : 0.88,
          stroke: autoOn ? 0xf0d49a : 0x8f8979,
          strokeAlpha: hover ? 0.95 : (autoOn ? 0.6 : 0.38),
          lineWidth: 1,
          shadow: false,
        });
      };
      paintToggle(false);
      this.treasureSlots.push(tg);
      this.treasureSlots.push(this.add.text(bx, by, autoOn ? '自动合成 开' : '自动合成 关', {
        fontFamily: FONT_SANS,
        fontSize: '10px',
        color: autoOn ? '#f0d49a' : '#8f8979',
        fontStyle: 'bold',
      }).setOrigin(0.5));
      const tHit = this.add.rectangle(bx, by, bw, bh, COLORS.BLACK, 0)
        .setInteractive({ useHandCursor: true });
      tHit.on('pointerover', () => paintToggle(true));
      tHit.on('pointerout', () => paintToggle(false));
      tHit.on('pointerdown', () => {
        const next = !SaveSystem.getAutoSynthesis();
        SaveSystem.setAutoSynthesis(next);
        frame.subtitleText?.setText(next
          ? '点击栏位查看详情 · 再点其它栏位交换'
          : '自动合成已关闭 · 点击法宝进入手动合成');
        this.renderTreasureSlots(stats);
      });
      this.treasureSlots.push(tHit);
    }

    const equipTotalW = 5 * size + 4 * gap;
    const equipX0 = -equipTotalW / 2 + size / 2;
    const equipCY = top + 24 + size / 2;
    for (let i = 0; i < 5; i++) {
      this.createTreasureSlot(
        equipX0 + i * (size + gap), equipCY, size,
        stats.equippedTreasures[i], 'equip', i, stats,
        !autoOn && !!stats.equippedTreasures[i] && readyIds.has(stats.equippedTreasures[i].id),
      );
    }

    // ---- 背包栏 ----
    const bagTitleY = top + 24 + size + 16;
    this.treasureSlots.push(this.add.text(-hw + 22, bagTitleY, `【背包】${bag.length} 件`, {
      fontFamily: FONT_SANS,
      fontSize: '13px',
      color: '#d9b46c',
      fontStyle: 'bold',
    }));

    // ---- 一键熔铸凡品 ----
    // 凡品是「会碎的消耗品」，攒一堆之后逐件点太啰嗦，给个批量入口。
    // **只扫背包**：装备栏里的凡品（守拙 / 诛邪 / 渡厄）正在给生命上限 / 伤害 / 护盾，
    // 一键把它们融掉等于在玩家没注意时抽走一条被动，那是另一回事。
    // 按钮钉在【背包】标题行右侧，不吃任何额外高度（面板高度是逐格反算出来的）。
    const mortalInBag = bag.filter((t: any) => t && t.grade === 'mortal').length;
    if (mortalInBag > 0) {
      const bw = 118;
      const bh = 22;
      const bx = hw - 22 - bw / 2;
      const by = bagTitleY + 9;
      const bg = this.add.graphics();
      const paintBulk = (hover: boolean): void => {
        bg.clear();
        bg.fillStyle(COLORS.BLACK, 0.45);
        traceChamfer(bg, bw, bh, 5, bx, by + 1.5);
        bg.fillPath();
        bg.fillStyle(hover ? 0x7c1d12 : 0x54160e, 0.95);
        traceChamfer(bg, bw, bh, 5, bx, by);
        bg.fillPath();
        bg.lineStyle(1, 0xd8b474, hover ? 0.95 : 0.65);
        traceChamfer(bg, bw - 1, bh - 1, 5, bx, by);
        bg.strokePath();
      };
      paintBulk(false);
      this.treasureSlots.push(bg);
      this.treasureSlots.push(this.add.text(bx, by, `一键熔铸凡品 ×${mortalInBag}`, {
        fontFamily: FONT_SANS,
        fontSize: '11px',
        color: '#ffffff',
        fontStyle: 'bold',
      }).setOrigin(0.5));
      const bulkHit = this.add.rectangle(bx, by, bw, bh, COLORS.BLACK, 0)
        .setInteractive({ useHandCursor: true });
      bulkHit.on('pointerover', () => paintBulk(true));
      bulkHit.on('pointerout', () => paintBulk(false));
      bulkHit.on('pointerdown', () => {
        const r = this.meltAllMortalTreasures(stats);
        if (r.count <= 0) return;
        this.treasureMeltMsg = `熔铸 ${r.count} 件凡品 · 获得 ${r.karma} 业`;
        this.renderTreasureSlots(stats);
      });
      this.treasureSlots.push(bulkHit);
    }

    const gridTop = bagTitleY + 24;
    const usedCols = Math.max(1, Math.min(cols, bag.length));
    const gridW = usedCols * size + (usedCols - 1) * gap;
    const gridX0 = -gridW / 2 + size / 2;
    const shown = Math.min(bag.length, capacity);
    for (let i = 0; i < shown; i++) {
      const col = i % cols;
      const row = Math.floor(i / cols);
      this.createTreasureSlot(
        gridX0 + col * (size + gap),
        gridTop + row * (size + gap) + size / 2,
        size, bag[i], 'bag', i, stats,
        !autoOn && !!bag[i] && readyIds.has(bag[i].id),
      );
    }
    if (bag.length > shown) {
      this.treasureSlots.push(this.add.text(0, bottomLimit - 2,
        `背包仅显示前 ${shown} 件（合成 / 熔炼后可见其余 ${bag.length - shown} 件）`, {
          fontFamily: FONT_SANS,
          fontSize: '11px',
          color: '#78909c',
        }).setOrigin(0.5, 1));
    }

    // ---- 底部常驻详情 ----
    this.renderTreasureDetail(stats);

    // 统一挂进面板内容层
    frame.add(...this.treasureSlots);
  }

  /**
   * 一键熔铸**背包**里的全部凡品，返回 { 件数, 获得业值 }。
   *
   * 价目与单件熔铸同一份（`MELT_VALUES.mortal`）；装备栏不参与 —— 那里的凡品正生效。
   * 熔完把详情块切回第一件已装备的法宝：原详情可能正指着刚被融掉的那件。
   */
  private meltAllMortalTreasures(stats: any): { count: number; karma: number } {
    const arr = stats.treasures as any[];
    const gain = MELT_VALUES.mortal ?? 0;
    let count = 0;
    for (let i = arr.length - 1; i >= 0; i--) {
      if (arr[i]?.grade !== 'mortal') continue;
      arr.splice(i, 1);
      count++;
    }
    if (count > 0) {
      stats.karma = (stats.karma ?? 0) + gain * count;
      this.treasureSelected = null;
      this.treasureDetailShown = (stats.equippedTreasures as any[]).find(t => t) ?? null;
    }
    return { count, karma: gain * count };
  }

  /** 这件法宝是否就是「当前选中、且还真的在栏位里」的熔铸目标 */
  private isMeltTarget(treasure: any): boolean {
    const sel = this.treasureSelected;
    if (!sel || !treasure) return false;
    const stats = getGameBridge<GameTreasureBridge>(this.scene)?.stats;
    if (!stats) return false;
    const cur = sel.type === 'equip' ? stats.equippedTreasures[sel.index] : stats.treasures[sel.index];
    return cur === treasure;
  }

  /**
   * 详情块右侧的「熔铸」按钮：把当前选中的法宝换成业值（与坊市同一套 `MELT_VALUES`）。
   *
   * 为什么既不铺一片熔铸格、也不单开一行按钮：
   *   · 坊市那套格子是为「一次挑一件卖」设计的，而这里玩家已经在法宝栏里看着它了；
   *   · 面板高度是逐格反算出来的，390 高横屏上再多一行，背包格会直接压到详情块上（实测重叠）。
   * 所以只留这一个按钮，钉在详情块右侧一列，副标签写「得 N 业」——
   * 价目跟着当前选中的法宝走，不用再解释一遍。
   *
   * **只在「详情里这件 == 当前选中件」时画出来**：详情块在选中项被熔掉后会回退去显示别的法宝，
   * 那时按钮如果还在，就等于给了个「熔的和你看到的不是同一件」的入口。
   */
  private renderTreasureMeltButton(
    treasure: any, blockW: number, cy: number, stacked = false,
  ): void {
    const frame = this.treasureFrame;
    if (!frame || frame.isClosed || !treasure) return;
    const stats = getGameBridge<GameTreasureBridge>(this.scene)?.stats;
    if (!stats || !this.isMeltTarget(treasure)) return;

    const gain = meltValueOf(treasure);
    const bw = 72;
    const compact = stacked && this.treasureDetailH <= TREASURE_DETAIL_H_SHORT;
    const bh = compact ? 27 : 34;
    // 竖屏双按钮共用右列：合成在上、熔铸在下；矮屏压缩按钮高度，仍留在详情块内。
    const bx = blockW / 2 - 10 - bw / 2;
    const by = cy + (stacked ? (compact ? 15 : 20) : 4);
    const g = this.add.graphics();
    const paint = (hover: boolean): void => {
      g.clear();
      // 切角小钮：默认只留红色细边（不在暗金板上糊一块红），hover 才压红底
      paintChamfer(g, bx - bw / 2, by - bh / 2, bw, bh, {
        cut: 6,
        fill: 0x2a1113,
        fillAlpha: hover ? 0.98 : 0.55,
        stroke: COLORS.DANGER,
        strokeAlpha: hover ? 0.95 : 0.6,
        lineWidth: 1,
        shadow: false,
      });
    };
    paint(false);
    this.treasureSlots.push(g);
    this.treasureSlots.push(this.add.text(bx, by - 7, '熔铸', {
      fontFamily: FONT_SANS,
      fontSize: '13px',
      color: '#ffffff',
      fontStyle: 'bold',
    }).setOrigin(0.5));
    this.treasureSlots.push(this.add.text(bx, by + 8, `得 ${gain} 业`, {
      fontFamily: FONT_SANS,
      fontSize: '9px',
      color: '#ffe082',
    }).setOrigin(0.5));

    const hit = this.add.rectangle(bx, by, bw, bh, COLORS.BLACK, 0)
      .setInteractive({ useHandCursor: true });
    hit.on('pointerover', () => paint(true));
    hit.on('pointerout', () => paint(false));
    hit.on('pointerdown', () => {
      const v = this.meltSelectedTreasure(stats);
      if (v <= 0) return;
      this.treasureMeltMsg = `熔铸成功 · 获得 ${v} 业`;
      this.renderTreasureSlots(stats);
    });
    this.treasureSlots.push(hit);
  }

  /**
   * 详情块右侧「合成」按钮（熔铸按钮左边）：
   * 仅在关闭自动合成、且详情件 == 当前选中件时出现；点击进入独立的手动合成页。
   */
  private renderTreasureSynthButton(
    treasure: any, blockW: number, cy: number, stacked = false,
  ): void {
    const frame = this.treasureFrame;
    if (!frame || frame.isClosed || !treasure) return;
    const stats = getGameBridge<GameTreasureBridge>(this.scene)?.stats;
    if (!stats || !this.isMeltTarget(treasure)) return;

    const bw = 72;
    const compact = stacked && this.treasureDetailH <= TREASURE_DETAIL_H_SHORT;
    const bh = compact ? 27 : 34;
    const meltBx = blockW / 2 - 10 - bw / 2;
    const bx = stacked ? meltBx : meltBx - bw - 6;
    const by = stacked ? cy - (compact ? 15 : 20) : cy + 4;
    const g = this.add.graphics();
    const paint = (hover: boolean): void => {
      g.clear();
      paintChamfer(g, bx - bw / 2, by - bh / 2, bw, bh, {
        cut: 6,
        fill: 0x2a2318,
        fillAlpha: hover ? 0.98 : 0.55,
        stroke: 0xf0d49a,
        strokeAlpha: hover ? 0.98 : 0.65,
        lineWidth: 1,
        shadow: false,
      });
    };
    paint(false);
    this.treasureSlots.push(g);
    this.treasureSlots.push(this.add.text(bx, by - 7, '合成', {
      fontFamily: FONT_SANS,
      fontSize: '13px',
      color: '#f0d49a',
      fontStyle: 'bold',
    }).setOrigin(0.5));
    this.treasureSlots.push(this.add.text(bx, by + 8, '手动', {
      fontFamily: FONT_SANS,
      fontSize: '9px',
      color: '#c9a86a',
    }).setOrigin(0.5));

    const hit = this.add.rectangle(bx, by, bw, bh, COLORS.BLACK, 0)
      .setInteractive({ useHandCursor: true });
    hit.on('pointerover', () => paint(true));
    hit.on('pointerout', () => paint(false));
    hit.on('pointerdown', () => {
      const id = treasure.id as string;
      this.treasureFrame?.close();
      this.showSynthesisPanel(id);
    });
    this.treasureSlots.push(hit);
  }

  /**
   * 熔铸当前选中的法宝，返回获得的业值（0 = 没熔成）。
   *
   * 与坊市 `ShopSystem.meltTreasure` 保持同一份数据契约：
   *   · 装备栏是定长 5 槽，熔掉只把该槽置 null，不 splice（否则后面的槽位会整体挪位，
   *     玩家刚记住的"第 3 格"就变成了别的东西）；
   *   · 背包是可变长数组，熔掉直接 splice；
   *   · 被动加成（生命上限 / 伤害 / 防御）由 GameScene 每帧的
   *     `applyTreasurePassiveStats()` 差值重算，这里不重复申请，
   *     也不手动改 hp —— 面板打开时 Game 是暂停的，恢复后第一帧就会补上。
   */
  private meltSelectedTreasure(stats: any): number {
    const sel = this.treasureSelected;
    if (!sel) return 0;
    const arr = sel.type === 'equip' ? stats.equippedTreasures : stats.treasures;
    const t = arr[sel.index];
    if (!t) return 0;
    const v = meltValueOf(t);
    if (sel.type === 'equip') arr[sel.index] = null;
    else arr.splice(sel.index, 1);
    stats.karma = (stats.karma ?? 0) + v;
    this.treasureSelected = null;
    return v;
  }

  /**
   * 面板底部的法宝详情块。
   *
   * 移动端没有右键，原先「右键查看详情」等于没有；改成常驻一块：
   * 点任意栏位 → 这里立刻显示该法宝的名称 / 品级 / 五行 / 完整描述。
   * 描述用 wrapByChars 手工折行（按 11px 字宽估算每行字数），
   * 不走 Phaser 的 wordWrap —— 它对纯中文长句的断行点不可控。
   */
  private renderTreasureDetail(stats: any): void {
    const frame = this.treasureFrame;
    if (!frame || frame.isClosed) return;

    const hh = frame.halfH;
    const blockW = frame.width - 44;
    const blockH = this.treasureDetailH;
    const cy = hh - 30 - blockH / 2;

    // 详情目标失效（例如被合成掉了）时回退到第一件已装备法宝
    let t = this.treasureDetailShown;
    const equipped = (stats.equippedTreasures as any[]).filter(x => x);
    const bag = stats.treasures as any[];
    if (t && !equipped.includes(t) && !bag.includes(t)) t = equipped[0] ?? null;
    this.treasureDetailShown = t;

    const g = this.add.graphics();
    paintCinePlate(g, -blockW / 2, cy - blockH / 2, blockW, blockH, {
      color: CINE_GOLD_HEX, cut: 8, bar: !!t,
    });
    this.treasureSlots.push(g);

    if (!t) {
      this.treasureSlots.push(this.add.text(0, cy, '点击任意法宝查看详情', {
        fontFamily: FONT_SANS,
        fontSize: '12px',
        color: '#546e7a',
      }).setOrigin(0.5));
      return;
    }

    const left = -blockW / 2 + 14;
    const elemName = ELEMENT_NAMES[(t.element ?? 'none') as Element] ?? '无';
    const elemLabel = !t.element || t.element === 'none' ? '无相' : `${elemName}行`;
    const isEquipped = equipped.includes(t);
    // 详情里这件 == 当前选中件时，右侧那一列归熔铸按钮，文字全部让开；
    // 自动合成关闭时熔铸按钮左边再多一个「合成」按钮，预留双列
    const showMelt = this.isMeltTarget(t);
    const autoOn = SaveSystem.getAutoSynthesis();
    const showSynth = showMelt && !autoOn;
    // 手机竖屏把「合成 / 熔铸」改为上下排列，只占右侧一列；
    // 左侧描述因此只需让出单列宽，不再被两个横排按钮挤成窄条。
    const stackActions = showSynth && viewW(this) < HUD_PORTRAIT_W;
    const meltReserve = showMelt
      ? (showSynth && !stackActions ? TREASURE_MELT_COL_W + TREASURE_SYNTH_COL_W : TREASURE_MELT_COL_W)
      : 0;

    this.treasureSlots.push(this.add.text(left, cy - blockH / 2 + 9, t.name, {
      fontFamily: FONT_SANS,
      fontSize: '15px',
      color: CINE_BRIGHT_GOLD,
      fontStyle: 'bold',
    }));
    // 右侧状态行：平时报品级 / 五行 / 所在处，刚熔铸过就顶一条金色结果（点下一个栏位即清）
    // 窄屏 + 双按钮时右侧被按钮占满，放不下就整段不画，避免压到法宝名上
    const statusX = blockW / 2 - 12 - meltReserve;
    const estNameW = t.name.length * 15 + 8;
    if (statusX - left > estNameW + 56) {
      this.treasureSlots.push(this.add.text(
        statusX, cy - blockH / 2 + 12,
        this.treasureMeltMsg ?? `${treasureGradeFullName(t.grade)}${isFragileTreasure(t.grade) ? ' · 易碎' : ''} · ${elemLabel}${showMelt ? '' : (isEquipped ? ' · 已装备' : ' · 背包中')}`, {
          fontFamily: FONT_SANS,
          fontSize: '11px',
          color: this.treasureMeltMsg ? '#f0d49a' : (isFragileTreasure(t.grade) ? '#f0a48c' : '#b8b0a2'),
        }).setOrigin(1, 0));
    }

    // 描述：11px 字宽，每行可容纳 (宽度-20)/11 个全角字；
    // 右侧要让出熔铸按钮那一列，否则长描述会从按钮底下穿过去
    const charsPerLine = Math.max(8,
      Math.floor((blockW - 28 - meltReserve) / 11));
    this.treasureSlots.push(this.add.text(left, cy - blockH / 2 + 32,
      wrapByChars(t.desc ?? '', charsPerLine).replace(/\n$/, ''), {
        fontFamily: FONT_SANS,
        fontSize: '11px',
        color: '#d8d2c4',
        lineSpacing: 3,
      }));

    // 选中件才出现：详情里这件 == 当前选中件
    if (showMelt) this.renderTreasureMeltButton(t, blockW, cy, stackActions);
    if (showSynth) this.renderTreasureSynthButton(t, blockW, cy, stackActions);
  }

  /** 创建单个法宝栏位 */
  private createTreasureSlot(
    x: number, y: number, size: number,
    treasure: any, type: 'equip' | 'bag', index: number, stats: any,
    glow = false,
  ): void {
    const frame = this.treasureFrame;
    if (!frame) return;

    const isSelected = this.treasureSelected?.type === type && this.treasureSelected.index === index;
    const gradeColor = treasure
      ? GRADE_COLORS[treasure.grade as keyof typeof GRADE_COLORS]
      : COLORS.HP_BG;

    const c = this.add.container(x, y);
    const g = this.add.graphics();
    const hs = size / 2;
    // 底板：与数值格 / 法术卡同一块「切角墨板 + 金细线」，
    // 品级色收进顶部一道发丝与左下角一个小方点，底色不再整块染色。
    paintCinePlate(g, -hs, -hs, size, size, {
      color: treasure ? undefined : COLORS.HP_BG,
      cut: 7,
      selected: isSelected,
      bar: false,
    });
    if (treasure) {
      g.fillStyle(gradeColor, isSelected ? 0.95 : 0.7);
      g.fillRect(-hs + 7, -hs + 2, size - 14, 1.6);
      g.fillStyle(gradeColor, 0.9);
      g.fillPoints([
        new Phaser.Geom.Point(-hs + 5, -3 + size / 2 - 4),
        new Phaser.Geom.Point(-hs + 9, -3 + size / 2 - 4),
        new Phaser.Geom.Point(-hs + 9, 1 + size / 2 - 4),
        new Phaser.Geom.Point(-hs + 5, 1 + size / 2 - 4),
      ], true);
    }
    c.add(g);

    if (glow) {
      // 关闭自动合成时：可手动合成的法宝挂淡金呼吸光晕（缓慢、不抢品级色）
      const glowG = this.add.graphics();
      // 外圈柔光 + 内圈亮边，叠出淡金光晕
      paintChamfer(glowG, -hs - 3, -hs - 3, size + 6, size + 6, {
        cut: 9, fill: 0xf6e2b0, fillAlpha: 0.05, stroke: 0xf6e2b0, strokeAlpha: 0.35,
        lineWidth: 4, shadow: false,
      });
      paintChamfer(glowG, -hs - 1.5, -hs - 1.5, size + 3, size + 3, {
        cut: 8, fill: 0xf6e2b0, fillAlpha: 0.03, stroke: 0xf6e2b0, strokeAlpha: 1,
        lineWidth: 1.4, shadow: false,
      });
      c.add(glowG);
      glowG.setAlpha(0.2);
      this.treasureGlowTweens.push(this.tweens.add({
        targets: glowG,
        alpha: 0.95,
        duration: 1200,
        yoyo: true,
        repeat: -1,
        ease: 'Sine.easeInOut',
      }));
    }

    if (treasure) {
      // 每件法宝一张专属器物图标（`entities/TreasureArt`）。
      // **不要 setTint**：图标自带材质渐变与深墨勾边，染色会把金属/玉石高光压平。
      const iconSize = Math.max(18, size * 0.5);
      const icon = this.add.image(0, -size * 0.13,
        treasureIconTexture(this, treasure.id as string))
        .setDisplaySize(iconSize, iconSize);
      c.add(icon);

      c.add(this.add.text(0, size * 0.19, treasure.name.slice(0, 4), {
        fontFamily: FONT_SANS,
        fontSize: size >= 56 ? '11px' : '10px',
        color: '#e8eef5',
        fontStyle: 'bold',
      }).setOrigin(0.5));

      if (isFragileTreasure(treasure.grade) && size >= 44) {
        // 凡品格：朱砂「易碎」章骑跨下边框（格间有 8px 间距，章身不侵入法宝名与图标内部空间）
        const seal = createFragileSeal(this, { fontSize: 10, height: 13 });
        seal.setPosition(0, size / 2 - 1);
        c.add(seal);
      } else if (size >= 52) {
        c.add(this.add.text(0, size * 0.36, GRADE_NAMES[treasure.grade as keyof typeof GRADE_NAMES], {
          fontFamily: FONT_SANS,
          fontSize: '10px',
          color: colorToStr(gradeColor),
        }).setOrigin(0.5));
      }
    } else {
      c.add(this.add.text(0, 0, '空', {
        fontFamily: FONT_SANS,
        fontSize: '12px',
        color: '#546e7a',
      }).setOrigin(0.5));
    }

    const hit = this.add.rectangle(0, 0, size, size, COLORS.BLACK, 0)
      .setInteractive({ useHandCursor: true });
    hit.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
      if (pointer.rightButtonDown()) {
        if (treasure) this.showTreasureDetail(treasure);
        return;
      }
      if (treasure || this.treasureSelected) this.handleSlotClick(type, index, stats);
    });
    c.add(hit);

    this.treasureSlots.push(c);
  }

  /** 处理栏位点击（选中 / 取消 / 交换），同时驱动底部详情 */
  private handleSlotClick(type: 'equip' | 'bag', index: number, stats: any): void {
    const pick = (t2: 'equip' | 'bag', i: number): any =>
      (t2 === 'equip' ? stats.equippedTreasures[i] : stats.treasures[i]);
    const clicked = pick(type, index);
    const cur = this.treasureSelected;
    // 换了选中对象，上一次的「熔铸成功」反馈就该退场，否则会挂在条上误导人
    this.treasureMeltMsg = null;

    if (!cur) {
      // 没有选中：选中当前栏位（空栏位不可作为拖动源）
      if (clicked) {
        this.treasureSelected = { type, index };
        // 首次点击就刷新详情 —— 移动端没有右键，这是唯一能读到描述的地方
        this.treasureDetailShown = clicked;
      }
    } else if (cur.type === type && cur.index === index) {
      this.treasureSelected = null;
    } else {
      this.swapTreasures(cur, { type, index }, stats);
      this.treasureSelected = null;
      // 交换后详情跟随「刚点的这个栏位」现在装的东西，符合直觉
      this.treasureDetailShown = pick(type, index) ?? this.treasureDetailShown;
    }
    this.renderTreasureSlots(stats);
  }

  /** 交换两个法宝位置（装备栏 ↔ 背包） */
  private swapTreasures(src: { type: string; index: number }, dst: { type: string; index: number }, stats: any): void {
    const srcTreasure = src.type === 'equip' ? stats.equippedTreasures[src.index] : stats.treasures[src.index];
    const dstTreasure = dst.type === 'equip' ? stats.equippedTreasures[dst.index] : stats.treasures[dst.index];
    if (!srcTreasure) return;

    if (src.type === 'equip' && dst.type === 'equip') {
      stats.equippedTreasures[src.index] = dstTreasure;
      stats.equippedTreasures[dst.index] = srcTreasure;
    } else if (src.type === 'bag' && dst.type === 'bag') {
      stats.treasures[src.index] = dstTreasure;
      stats.treasures[dst.index] = srcTreasure;
    } else if (src.type === 'equip' && dst.type === 'bag') {
      if (dstTreasure) {
        stats.equippedTreasures[src.index] = dstTreasure;
        stats.treasures[dst.index] = srcTreasure;
      } else {
        stats.equippedTreasures[src.index] = null;
        stats.treasures.push(srcTreasure);
      }
    } else if (src.type === 'bag' && dst.type === 'equip') {
      if (dstTreasure) {
        stats.treasures[src.index] = dstTreasure;
        stats.equippedTreasures[dst.index] = srcTreasure;
      } else {
        stats.equippedTreasures[dst.index] = srcTreasure;
        stats.treasures.splice(src.index, 1);
      }
    }
  }

  /** 法宝详情（右键）：复用面板内弹窗 */
  private showTreasureDetail(treasure: any): void {
    const frame = this.treasureFrame;
    if (!frame || frame.isClosed) return;
    const gc = GRADE_COLORS[treasure.grade as keyof typeof GRADE_COLORS];
    const fragile = isFragileTreasure(treasure.grade);
    this.showPanelPopup(
      frame,
      `${treasure.name} · ${treasureGradeFullName(treasure.grade)}${fragile ? ` · ${FRAGILE_TAG_LABEL}` : ''}`,
      fragile ? `${treasure.desc}
（${treasureGradeFullName(treasure.grade)}不可合成、会碎裂，亦可在法宝栏熔铸换业值）` : treasure.desc,
      gc,
    );
  }

  /**
   * 手动合成页：单独一页，从法宝栏（关闭自动合成后）点击法宝进入。
   * 上方列已有法宝（按 id 归并显示拥有数量），点击后下方展示它作为材料的
   * 后续合成路线、每条材料的「已有 / 需要」与可继续合成的下游产物；
   * 材料齐全时点「合成」直接消耗材料并把产物放入空装备栏（无空位则进背包）。
   */
  private showSynthesisPanel(initialId?: string): void {
    if (this.synthesisFrame) { this.synthesisFrame.close(); return; }
    const stats = getGameBridge<GameSynthesisBridge>(this.scene)?.stats;
    if (!stats) return;
    this.synthesisMsg = null;
    this.synthesisSlots = [];

    // 按当前已有法宝与默认选中项的真实行高预估内容净高，让面板高度贴合内容：
    // 材料少 / 后续配方少时不再在下半部空出一大截；条目很多时仍封顶并走原有滚动区。
    const estH = this.estimateSynthesisHeight(stats);
    const frame = new PanelFrame(this, {
      title: '法宝 · 手动合成',
      subtitle: '点击已有法宝查看后续合成 · 材料齐全后点击「合成」',
      color: 0xd9b46c,
      material: 'stele',
      width: Math.min(600, viewW(this) - 40),
      height: estH,
      pauseScene: 'Game',
      onClose: () => {
        this.synthesisCleanup?.();
        this.synthesisCleanup = null;
        for (const el of this.synthesisSlots) this.tweens.killTweensOf(el);
        for (const tw of this.synthesisGlowTweens) tw.remove();
        this.synthesisGlowTweens = [];
        this.synthesisSlots = [];
        this.synthesisSelectedId = null;
        this.synthesisMsg = null;
        if (this.synthesisFrame === frame) this.synthesisFrame = null;
        const g = getGameBridge<GameSynthesisBridge>(this.scene);
        if (g?.stats && !g.gameOver) this.showTreasurePanel();
      },
    });
    this.synthesisFrame = frame;
    this.synthesisSelectedId = initialId ?? null;
    this.renderSynthesisPage(stats);
  }

  /** 与 renderSynthesisPage 同口径预估手动合成面板高度（局部坐标 endY = -hh + 68 + C → 2*hh >= C + 118） */
  private estimateSynthesisHeight(stats: TreasureBagStats): number {
    const maxH = Math.min(580, viewH(this) - 40);
    const frameW = Math.min(600, viewW(this) - 40);
    const areaW = frameW - 40;
    const equipped = stats.equippedTreasures.filter((t): t is Treasure => t !== null && t.grade !== 'mortal');
    const bag = stats.treasures.filter((t): t is Treasure => t !== null && t.grade !== 'mortal');
    const all = [...equipped, ...bag];
    const byId = new Map<string, { treasure: any; count: number }>();
    const order: string[] = [];
    for (const t of all) {
      const cur = byId.get(t.id);
      if (cur) cur.count++;
      else { byId.set(t.id, { treasure: t, count: 1 }); order.push(t.id); }
    }
    const countOf = (id: string): number => byId.get(id)?.count ?? 0;
    const hasInitial = !!this.synthesisSelectedId && byId.has(this.synthesisSelectedId);
    const selId = hasInitial
      ? this.synthesisSelectedId
      : (order.find(id => RECIPES.some(r => r.materials.some(m => m.id === id)
          && r.materials.every(m => countOf(m.id) >= m.count)))
        ?? order.find(id => RECIPES.some(r => r.materials.some(m => m.id === id)))
        ?? order[0] ?? null);

    const gap = 6;
    let slotSize = 52;
    let cols = 1;
    let rows = 1;
    for (; slotSize >= 36; slotSize -= 4) {
      cols = Math.max(1, Math.floor((areaW + gap) / (slotSize + gap)));
      rows = Math.max(1, Math.ceil(order.length / cols));
      if (rows <= 4) break;
    }
    const gridH = rows * slotSize + (rows - 1) * gap;
    let c = 22 + gridH + 10;

    const selEntry = selId ? byId.get(selId) : null;
    if (!selEntry) {
      return Math.round(Math.max(270, Math.min(maxH, c + 60 + 118)));
    }
    const descCpl = Math.max(10, Math.floor((areaW - 24) / 11));
    const descLines = wrapByChars(selEntry.treasure.desc ?? '', descCpl).replace(/\n$/, '').split('\n').length;
    c += 24 + descLines * 15 + 8 + 20;

    const recipes = [...RECIPES, ...pendantSubstituteRecipes(all, selId ?? undefined)]
      .filter(r => r.materials.some(m => m.id === selId));
    if (recipes.length === 0) return Math.round(Math.max(270, Math.min(maxH, c + 24 + 118)));

    const btnW = 74;
    const matMaxX = areaW - btnW - 40;
    for (const r of recipes) {
      const downstream = Array.from(new Set(
        RECIPES.filter(rr => rr.materials.some(m => m.id === r.resultId)).map(rr => rr.resultName),
      ));
      const subBase = r.substituteBaseId ? TREASURE_POOL.find(t => t.id === r.substituteBaseId) : undefined;
      const subNoteH = subBase ? 14 : 0;
      let mx = 2;
      let line = 0;
      for (const m of r.materials) {
        const name = TREASURE_POOL.find(t => t.id === m.id)?.name ?? m.id;
        const w = `${name} ${countOf(m.id)}/${m.count}`.length * 10.2 + 10;
        if (mx + w > matMaxX && mx > 2) { mx = 2; line++; }
        mx += w + 4;
      }
      const cardH = 24 + (line + 1) * 15 + (downstream.length ? 15 : 0) + subNoteH + 10;
      c += cardH + 8;
    }
    return Math.round(Math.max(300, Math.min(maxH, c + 118)));
  }

  /** 渲染手动合成页（选择变化 / 合成成功后整体重绘） */
  private renderSynthesisPage(stats: TreasureBagStats): void {
    const frame = this.synthesisFrame;
    if (!frame || frame.isClosed) return;
    this.synthesisCleanup?.();
    this.synthesisCleanup = null;
    for (const el of this.synthesisSlots) {
      this.tweens.killTweensOf(el);
      el.destroy(true);
    }
    for (const tw of this.synthesisGlowTweens) tw.remove();
    this.synthesisGlowTweens = [];
    this.synthesisSlots = [];
    const fixedSlots: any[] = [];
    const scrollSlots: any[] = [];
    const add = (o: any): any => { fixedSlots.push(o); return o; };
    const addScroll = (o: any): any => { scrollSlots.push(o); return o; };

    const hh = frame.halfH;
    const areaW = frame.width - 40;
    const left = -areaW / 2;
    const right = areaW / 2;
    const top = -hh + 68;
    const bottom = hh - 24;

    // 凡品不参与任何合成配方，手动合成页不展示
    const equipped = stats.equippedTreasures.filter((t): t is Treasure => t !== null && t.grade !== 'mortal');
    const bag = stats.treasures.filter((t): t is Treasure => t !== null && t.grade !== 'mortal');
    const all = [...equipped, ...bag];
    const byId = new Map<string, { treasure: any; count: number }>();
    const order: string[] = [];
    for (const t of all) {
      const cur = byId.get(t.id);
      if (cur) cur.count++;
      else { byId.set(t.id, { treasure: t, count: 1 }); order.push(t.id); }
    }
    const countOf = (id: string): number => byId.get(id)?.count ?? 0;
    const readyIds = new Set<string>();
    const allRecipes = checkSynthesizable(all);
    for (const r of allRecipes) {
      for (const m of r.materials) readyIds.add(m.id);
    }
    // 发光与「点进去一定有可合成路线」对齐：替代路线不受聚灵佩条数截断影响
    for (const baseId of PENDANT_SUBSTITUTE_BASE_IDS) {
      if (canSubstituteWithPendant(all, baseId)) {
        readyIds.add(baseId);
        readyIds.add(PENDANT_TREASURE_ID);
      }
    }

    if (!this.synthesisSelectedId || !byId.has(this.synthesisSelectedId)) {
      this.synthesisSelectedId =
        order.find(id => RECIPES.some(r => r.materials.some(m => m.id === id)
          && r.materials.every(m => countOf(m.id) >= m.count)))
        ?? order.find(id => RECIPES.some(r => r.materials.some(m => m.id === id)))
        ?? order[0] ?? null;
    }
    const selId = this.synthesisSelectedId;

    const capBar = this.add.graphics();
    capBar.fillStyle(0xc94f3a, 0.9);
    capBar.fillRect(left, top + 1, 2, 12);
    add(capBar);
    add(this.add.text(left + 8, top - 1, '已有法宝', {
      fontFamily: FONT_SERIF,
      fontSize: '13px',
      color: '#d9b46c',
    }).setOrigin(0, 0));
    add(this.add.text(left + 82, top + 1.5, `共 ${all.length} 件`, {
      fontFamily: FONT_SANS,
      fontSize: '11px',
      color: '#9b9588',
    }).setOrigin(0, 0));
    add(this.add.text(right, top + 2, '点击法宝查看后续合成', {
      fontFamily: FONT_SANS,
      fontSize: '10.5px',
      color: '#8f8a7c',
    }).setOrigin(1, 0));

    // ---- 已有法宝网格（按 id 归并 + ×数量角标） ----
    const gap = 6;
    let slotSize = 52;
    let cols = 1;
    let rows = 1;
    for (; slotSize >= 36; slotSize -= 4) {
      cols = Math.max(1, Math.floor((areaW + gap) / (slotSize + gap)));
      rows = Math.max(1, Math.ceil(order.length / cols));
      if (rows <= 4) break;
    }
    const gridTop = top + 22;
    const gridH = rows * slotSize + (rows - 1) * gap;
    const gridW = Math.min(cols, Math.max(1, order.length)) * slotSize + (Math.min(cols, Math.max(1, order.length)) - 1) * gap;
    const gx0 = -gridW / 2 + slotSize / 2;
    for (let i = 0; i < order.length; i++) {
      const id = order[i];
      const entry = byId.get(id)!;
      const t = entry.treasure;
      const col = i % cols;
      const row = Math.floor(i / cols);
      const cx = gx0 + col * (slotSize + gap);
      const cy = gridTop + row * (slotSize + gap) + slotSize / 2;
      const gradeColor = GRADE_COLORS[t.grade as keyof typeof GRADE_COLORS] ?? COLORS.HP_BG;
      const c = this.add.container(cx, cy);
      const hs = slotSize / 2;
      const g = this.add.graphics();
      paintCinePlate(g, -hs, -hs, slotSize, slotSize, {
        color: undefined,
        cut: 6,
        selected: id === selId,
        selectedStroke: 0xd9b46c,
        bar: false,
      });
      if (id === selId) {
        g.fillStyle(0xd9b46c, 0.09);
        g.fillRect(-hs + 3, -hs + 4, slotSize - 6, slotSize - 7);
      }
      g.fillStyle(gradeColor, id === selId ? 0.95 : 0.65);
      g.fillRect(-hs + 6, -hs + 2, slotSize - 12, 1.5);
      c.add(g);
      if (readyIds.has(id)) {
        const glowG = this.add.graphics();
        paintChamfer(glowG, -hs - 3, -hs - 3, slotSize + 6, slotSize + 6, {
          cut: 8, fill: 0xf6e2b0, fillAlpha: 0.05, stroke: 0xf6e2b0, strokeAlpha: 0.35,
          lineWidth: 4, shadow: false,
        });
        paintChamfer(glowG, -hs - 1.5, -hs - 1.5, slotSize + 3, slotSize + 3, {
          cut: 7, fill: 0xf6e2b0, fillAlpha: 0.03, stroke: 0xf6e2b0, strokeAlpha: 1,
          lineWidth: 1.4, shadow: false,
        });
        c.add(glowG);
        glowG.setAlpha(0.2);
        this.synthesisGlowTweens.push(this.tweens.add({
          targets: glowG, alpha: 0.95,
          duration: 1200, yoyo: true, repeat: -1, ease: 'Sine.easeInOut',
        }));
      }
      const iconSize = Math.max(16, slotSize * 0.46);
      c.add(this.add.image(0, -slotSize * 0.14, treasureIconTexture(this, id))
        .setDisplaySize(iconSize, iconSize));
      c.add(this.add.text(0, slotSize * 0.22, t.name.slice(0, 4), {
        fontFamily: FONT_SANS,
        fontSize: slotSize >= 46 ? '9px' : '8px',
        color: id === selId ? '#f0d49a' : '#cfc6b4',
      }).setOrigin(0.5));
      c.add(this.add.text(hs - 4, -hs + 3, `×${entry.count}`, {
        fontFamily: 'Georgia, Microsoft YaHei, serif',
        fontSize: '10px',
        color: '#f0d49a',
        fontStyle: 'bold',
      }).setOrigin(1, 0));
      const hit = this.add.rectangle(0, 0, slotSize, slotSize, COLORS.BLACK, 0)
        .setInteractive({ useHandCursor: true });
      hit.on('pointerdown', () => {
        this.synthesisSelectedId = id;
        this.synthesisMsg = null;
        this.renderSynthesisPage(stats);
      });
      c.add(hit);
      add(c);
    }

    // ---- 选中法宝详情 + 后续配方 ----
    let y = gridTop + gridH + 10;
    const detailRoot = this.add.container(0, 0);
    const scrollTop = y;
    /** 把固定区 + 可滚区挂进框体；下半区超出可视高度时启用遮罩 + 拖动/滚轮滚动 */
    const finishPage = (endY: number): void => {
      detailRoot.add(scrollSlots);
      frame.add(...fixedSlots);
      frame.add(detailRoot);
      this.synthesisSlots.push(...fixedSlots, detailRoot);

      const viewBottom = bottom - 12;
      const scrollMax = Math.max(0, endY - viewBottom + 4);
      if (scrollMax <= 0) return;

      const W = viewW(this);
      const H = viewH(this);
      const maskG = this.make.graphics({ x: 0, y: 0 }, false);
      maskG.fillStyle(0xffffff, 1);
      maskG.fillRect(W / 2 + left, H / 2 + scrollTop, areaW, viewBottom - scrollTop);
      detailRoot.setMask(maskG.createGeometryMask());

      const hint = this.add.text(right, bottom - 4, '↕ 上下拖动查看更多', {
        fontFamily: FONT_SANS, fontSize: '10px', color: '#9b9b94',
      }).setOrigin(1, 1);
      frame.add(hint);
      this.synthesisSlots.push(hint);

      let scroll = 0;
      let dragging = false;
      let dragStartY = 0;
      let dragStartScroll = 0;
      const applyScroll = (next: number): void => {
        scroll = Phaser.Math.Clamp(next, 0, scrollMax);
        detailRoot.y = -scroll;
        hint.setText(scroll >= scrollMax - 1 ? '— 已到末尾 —' : '↕ 上下拖动查看剩余合成路线');
      };
      const onDown = (ptr: Phaser.Input.Pointer, over: Phaser.GameObjects.GameObject[]): void => {
        // 按在「合成」按钮上不进入拖拽，避免拖动时误触合成；
        // 不能简单看 over.length —— 面板的整块挡板 bodyHit 永远在 currentlyOver 里
        if (over && over.some((o: any) => o?.getData?.('synthesisAction'))) return;
        if (ptr.worldX < W / 2 + left || ptr.worldX > W / 2 + right) return;
        if (ptr.worldY < H / 2 + scrollTop || ptr.worldY > H / 2 + viewBottom) return;
        dragging = true;
        dragStartY = ptr.worldY;
        dragStartScroll = scroll;
      };
      const onMove = (ptr: Phaser.Input.Pointer): void => {
        if (!dragging) return;
        applyScroll(dragStartScroll + (dragStartY - ptr.worldY));
      };
      const onUp = (): void => { dragging = false; };
      const onWheel = (_ptr: Phaser.Input.Pointer, _over: unknown, _dx: number, dy: number): void => {
        applyScroll(scroll + dy * 0.5);
      };
      this.input.on('pointerdown', onDown);
      this.input.on('pointermove', onMove);
      this.input.on('pointerup', onUp);
      this.input.on('pointerupoutside', onUp);
      this.input.on('wheel', onWheel);
      this.synthesisCleanup = () => {
        this.input.off('pointerdown', onDown);
        this.input.off('pointermove', onMove);
        this.input.off('pointerup', onUp);
        this.input.off('pointerupoutside', onUp);
        this.input.off('wheel', onWheel);
        // PanelFrame.close 会先销毁 root 再回调 onClose，这里要兼容已销毁的状态
        if (detailRoot.active) detailRoot.clearMask();
        if (maskG.active) maskG.destroy();
      };
    };
    const selEntry = selId ? byId.get(selId) : null;
    if (!selEntry) {
      addScroll(this.add.text(0, y + 24, '（暂无已有法宝）', {
        fontFamily: FONT_SANS, fontSize: '12px', color: '#78909c',
      }).setOrigin(0.5));
      finishPage(y + 48);
      return;
    }
    const selT = selEntry.treasure;
    const selColor = GRADE_COLORS[selT.grade as keyof typeof GRADE_COLORS] ?? COLORS.TEXT_GOLD;
    const descCpl = Math.max(10, Math.floor((areaW - 24) / 11));
    const descWrapped = wrapByChars(selT.desc ?? '', descCpl).replace(/\n$/, '');
    const descH = descWrapped.split('\n').length * 15;
    addScroll(this.add.text(left + 2, y + 2, selT.name, {
      fontFamily: FONT_SANS, fontSize: '15px', color: colorToStr(selColor), fontStyle: 'bold',
    }));
    addScroll(this.add.text(left + 2 + Math.max(70, selT.name.length * 15 + 10), y + 6,
      `${GRADE_NAMES[selT.grade as keyof typeof GRADE_NAMES] ?? ''}`, {
        fontFamily: FONT_SANS, fontSize: '11px', color: colorToStr(selColor),
      }));
    addScroll(this.add.text(right, y + 5, `持有 ×${selEntry.count}`, {
      fontFamily: FONT_SANS, fontSize: '11px', color: '#f0d49a',
    }).setOrigin(1, 0));
    addScroll(this.add.text(left + 2, y + 24, descWrapped, {
      fontFamily: FONT_SANS, fontSize: '11px', color: '#a8a296', lineSpacing: 4,
    }));
    y += 24 + descH + 8;

    // 原配方在上、聚灵佩替代路线在下；替代路线只有「2 个同门 + 有聚灵佩」时才进这个列表，
    // 且按当前选中的法宝优先，所以面板上最多多出一条，不会把五个方向一次性摊开
    const recipes = [...RECIPES, ...pendantSubstituteRecipes(all, selId)]
      .filter(r => r.materials.some(m => m.id === selId));
    const subBar = this.add.graphics();
    subBar.fillStyle(0xc9a86a, 0.8);
    subBar.fillRect(left + 2, y + 3, 2, 10);
    addScroll(subBar);
    addScroll(this.add.text(left + 9, y, '后续合成', {
      fontFamily: FONT_SERIF, fontSize: '12.5px', color: '#d9b46c',
    }));
    if (this.synthesisMsg) {
      addScroll(this.add.text(right, y + 1, this.synthesisMsg, {
        fontFamily: FONT_SANS, fontSize: '11px', color: '#f0d49a',
      }).setOrigin(1, 0));
    }
    y += 20;
    if (recipes.length === 0) {
      addScroll(this.add.text(left + 2, y + 4, '这件法宝暂无可继续合成的配方', {
        fontFamily: FONT_SANS, fontSize: '11px', color: '#78909c',
      }));
      finishPage(y + 24);
      return;
    }

    const doSynth = (r: Recipe): void => {
      if (!r.materials.every(m => countOf(m.id) >= m.count)) return;
      executeSynthesis(stats.equippedTreasures, stats.treasures, r);
      const product = TREASURE_POOL.find(t => t.id === r.resultId);
      if (product) {
        const emptyIdx = stats.equippedTreasures.findIndex(t => t === null);
        if (emptyIdx >= 0) stats.equippedTreasures[emptyIdx] = { ...product };
        else stats.treasures.push({ ...product });
      }
      this.synthesisMsg = `合成成功：${r.resultName}`;
      this.synthesisSelectedId = r.resultId;
      try { getGameBridge<GameSynthesisBridge>(this.scene)?.applyTreasurePassiveStats?.(); } catch { /* 恢复后每帧还会重算 */ }
      this.renderSynthesisPage(stats);
    };

    for (let ri = 0; ri < recipes.length; ri++) {
      const r = recipes[ri];
      const prod = TREASURE_POOL.find(t => t.id === r.resultId);
      const pColor = prod ? (GRADE_COLORS[prod.grade] ?? COLORS.TEXT_GOLD) : COLORS.TEXT_GOLD;
      const can = r.materials.every(m => countOf(m.id) >= m.count);
      // 先排版材料片段，算出这条路线要几行
      const chunks: { label: string; ok: boolean; x: number; line: number }[] = [];
      const btnW = 74;
      const matMaxX = areaW - btnW - 40;
      let mx = 2;
      let line = 0;
      for (const m of r.materials) {
        const matT = TREASURE_POOL.find(t => t.id === m.id);
        const name = matT?.name ?? m.id;
        const owned = countOf(m.id);
        const label = `${name} ${owned}/${m.count}`;
        const w = label.length * 10.2 + 10;
        if (mx + w > matMaxX && mx > 2) { mx = 2; line++; }
        chunks.push({ label, ok: owned >= m.count, x: mx, line });
        mx += w + 4;
      }
      const matLines = line + 1;
      const downstream = Array.from(new Set(
        RECIPES.filter(rr => rr.materials.some(m => m.id === r.resultId)).map(rr => rr.resultName),
      ));
      const subBase = r.substituteBaseId
        ? TREASURE_POOL.find(t => t.id === r.substituteBaseId)
        : undefined;
      const subNoteH = subBase ? 14 : 0;
      const cardH = 24 + matLines * 15 + (downstream.length ? 15 : 0) + subNoteH + 10;

      const cg = this.add.graphics();
      paintCinePlate(cg, left, y, areaW, cardH, {
        color: pColor, cut: 6, selected: false, bar: true,
      });
      addScroll(cg);
      const titleT = addScroll(this.add.text(left + 10, y + 5, `→ ${r.resultName}`, {
        fontFamily: FONT_SANS, fontSize: '13px', color: colorToStr(pColor), fontStyle: 'bold',
      }));
      // 替代路线直接在成色标签后挂「聚灵佩替代」，避免和「3 个同门」的老路线混淆
      const prodTag = prod
        ? `${GRADE_NAMES[prod.grade as keyof typeof GRADE_NAMES] ?? ''}${prod.element !== 'none' ? ' · ' + (ELEMENT_NAMES[prod.element as Element] ?? '') + '行' : ''}${subBase ? ' · 聚灵佩替代' : ''}`
        : '';
      if (prodTag) {
        addScroll(this.add.text(titleT.x + titleT.width + 8, y + 8, prodTag, {
          fontFamily: FONT_SANS, fontSize: '10px', color: '#9b9588',
        }));
      }

      // 合成按钮（右对齐）
      const bx = right - 8 - btnW / 2;
      const by = y + 16;
      const btnG = this.add.graphics();
      const paintBtn = (hover: boolean): void => {
        btnG.clear();
        paintChamfer(btnG, bx - btnW / 2, by - 11, btnW, 22, {
          cut: 5,
          fill: can ? (hover ? 0x3a2f1e : 0x2a2318) : 0x14181a,
          fillAlpha: 0.95,
          stroke: can ? 0xf0d49a : 0x6a6f6a,
          strokeAlpha: can ? (hover ? 1 : 0.75) : 0.45,
          lineWidth: 1, shadow: false,
        });
      };
      paintBtn(false);
      addScroll(btnG);
      addScroll(this.add.text(bx, by, can ? '合 成' : '材料不足', {
        fontFamily: FONT_SANS, fontSize: can ? '11px' : '9px',
        color: can ? '#f0d49a' : '#6a6f6a', fontStyle: 'bold',
      }).setOrigin(0.5));
      if (can) {
        const bHit = this.add.rectangle(bx, by, btnW, 22, COLORS.BLACK, 0)
          .setInteractive({ useHandCursor: true })
          .setData('synthesisAction', true);
        bHit.on('pointerover', () => paintBtn(true));
        bHit.on('pointerout', () => paintBtn(false));
        bHit.on('pointerdown', () => doSynth(r));
        addScroll(bHit);
      }
      // 材料数量预览：已有 / 需要，够的亮绿、缺的暗红
      for (const ch of chunks) {
        addScroll(this.add.text(left + 12 + ch.x, y + 26 + ch.line * 15, ch.label, {
          fontFamily: FONT_SANS, fontSize: '10.5px',
          color: ch.ok ? '#8fbf9a' : '#d97b66',
        }));
      }
      if (subBase) {
        addScroll(this.add.text(left + 12, y + 26 + matLines * 15,
          `可用 1 个聚灵佩顶替 1 个${subBase.name}（仅手动合成）`, {
            fontFamily: FONT_SANS, fontSize: '9.5px', color: '#c9a86a',
          }));
      }
      if (downstream.length) {
        addScroll(this.add.text(left + 12, y + 26 + matLines * 15 + subNoteH + 1,
          (() => {
            // 只放一行（卡片高度固定，第二行会压到下一张卡），但截断必须带 …，
            // 否则玩家看到的是半句话，还以为配方就长这样。
            const dl = wrapByChars(`可继续合成：${downstream.join(' / ')}`, Math.max(10, Math.floor((areaW - 24) / 10.5))).split('\n');
            return dl[0] + (dl.length > 1 ? '…' : '');
          })(), {
            fontFamily: FONT_SANS, fontSize: '10px', color: '#8a8f8a',
          }));
      }
      y += cardH + 8;
    }
    finishPage(y);

  }

  /** 先天灵宝面板：上半展示已获得的升级三选一强化奖励，下半保持原有先天灵宝列表功能 */
  private showSpiritTreasurePanel(): void {
    if (this.spiritFrame) { this.spiritFrame.close(); return; }

    const game = getGameBridge<GameSpiritBridge>(this.scene);
    const stats = game?.stats;
    if (!stats) return;

    // ---- 上半数据：三选一/升级强化卡（非法术卡，法术有独立的法术叠层与统计展示） ----
    const taken = (game.takenUpgrades ?? {}) as Record<string, number>;
    const perkEntries = UPGRADE_POOL
      .filter(u => !u.effect.unlockSpell && (taken[u.id] ?? 0) > 0)
      .map(u => ({ u, count: taken[u.id] }));
    const totalPerkPicks = perkEntries.reduce((sum, e) => sum + e.count, 0);

    // ---- 下半数据：原有先天灵宝列表 ----
    const ids = (stats.spiritTreasures ?? []) as string[];
    const wrapW0 = Math.min(520, viewW(this) - 40) - 44 - 88;
    const items = ids
      .map(id => SPIRIT_TREASURE_POOL.find((s2: any) => s2.id === id))
      .filter((t): t is NonNullable<typeof t> => !!t);

    const descFont = items.length > 4 ? 11 : 12;
    const nameFont = items.length > 4 ? 15 : 16;

    const probe = this.add.text(0, 0, '', {
      fontFamily: FONT_SANS, fontSize: `${descFont}px`, lineSpacing: 5,
    }).setVisible(false);
    const wrapToWidth = (text: string, maxW: number): string => {
      let cpl = Math.max(6, Math.floor(maxW / descFont));
      for (let i = 0; i < 10; i++) {
        const wrapped = wrapByChars(text, cpl).replace(/\n$/, '');
        probe.setText(wrapped);
        if (probe.width <= maxW || cpl <= 6) return wrapped;
        cpl--;
      }
      return wrapByChars(text, cpl).replace(/\n$/, '');
    };
    const rows = items.map(t => ({
      t,
      wrapped: wrapToWidth(t.desc ?? '', wrapW0),
    }));
    const measured = rows.map(r => {
      probe.setText(r.wrapped);
      return { ...r, descH: probe.height };
    });
    probe.destroy();

    // 上半网格节奏：4 列小方牌（图标在上，名称 + 金色层数在下）
    const cellH = 52;
    const rowGap = 6;
    const upRows = perkEntries.length > 0 ? Math.ceil(perkEntries.length / 4) : 0;
    const upGridH = upRows > 0 ? upRows * cellH + (upRows - 1) * rowGap : 34;

    // 面板高度按上下两节真实内容高度相加反推，保证底部关闭提示上方始终留出 10px 净距
    const lowGapY = 10;
    const naturalSpiritH = measured.length === 0
      ? 36
      : measured.reduce((sum, m) => sum + Math.max(60, 18 + 6 + m.descH + 20), 0) + lowGapY * (measured.length - 1);

    const UP_HEADER_OFF = 56;
    const UP_GRID_OFF = 80;
    const upBottomOff = UP_GRID_OFF + upGridH;
    const MID_LINE_OFF = upBottomOff + 11;
    const LOW_HEADER_OFF = MID_LINE_OFF + 10;
    const LOW_BODY_OFF = LOW_HEADER_OFF + 24;
    const lowBottomOff = LOW_BODY_OFF + naturalSpiritH;

    const maxH = Math.min(640, viewH(this) - 40);
    const wantH = Math.round(Phaser.Math.Clamp(lowBottomOff + 32, 270, maxH));

    const frame = new PanelFrame(this, {
      title: '灵宝 · 三选一',
      color: 0xd9b46c,
      steleColor: 0xc94f3a,
      material: 'stele',
      width: 520,
      height: wantH,
      pauseScene: 'Game',
      onClose: () => { if (this.spiritFrame === frame) this.spiritFrame = null; },
    });
    this.spiritFrame = frame;

    const hw = frame.halfW;
    const hh = frame.halfH;
    const cardLeft = -hw + 22;
    const cardRight = hw - 22;
    const innerW = cardRight - cardLeft;

    // ================= 上半：升级三选一奖励 =================
    const upHeaderY = -hh + UP_HEADER_OFF;
    const upGridTop = -hh + UP_GRID_OFF;
    {
      const g = this.add.graphics();
      g.fillStyle(0xd9b46c, 0.9);
      g.fillRect(cardLeft, upHeaderY + 1, 2.2, 14);
      frame.add(g);
      frame.add(this.add.text(cardLeft + 9, upHeaderY - 1, '三选一奖励', {
        fontFamily: FONT_SERIF, fontSize: '13px', color: '#d9b46c',
      }).setOrigin(0, 0));
      frame.add(this.add.text(cardRight, upHeaderY + 1,
        perkEntries.length > 0 ? `已选 ${totalPerkPicks} 次 · ${perkEntries.length} 种强化` : '尚未选取强化', {
          fontFamily: FONT_SANS, fontSize: '10.5px', color: '#9b9588',
        }).setOrigin(1, 0));

      if (perkEntries.length === 0) {
        frame.add(this.add.text(0, upGridTop + 6, '升级时从三选一中选取的强化奖励会显示在这里', {
          fontFamily: FONT_SANS, fontSize: '11px', color: '#8f8979',
        }).setOrigin(0.5, 0));
      } else {
        const cols = 4;
        const colGap = 6;
        const cellW = (innerW - colGap * (cols - 1)) / cols;
        perkEntries.forEach(({ u, count }, i) => {
          const col = i % cols;
          const row = Math.floor(i / cols);
          const x = cardLeft + col * (cellW + colGap);
          const y = upGridTop + row * (cellH + rowGap);
          // 稀有度只体现在极淡描边强度与角标色上，保持墨金统一
          const rareStrokeAlpha = u.rarity === 'epic' ? 0.42 : u.rarity === 'rare' ? 0.3 : 0.2;
          const cg = this.add.graphics();
          paintChamfer(cg, x, y, cellW, cellH, {
            cut: 5, fill: 0x0d1214, fillAlpha: 0.82,
            stroke: 0xc9a86a, strokeAlpha: rareStrokeAlpha, lineWidth: 1, shadow: false,
          });
          frame.add(cg);

          const iconRef = upgradeIcon(this, u);
          const iconImg = this.add.image(x + cellW / 2, y + 18, iconRef.tex).setDisplaySize(23, 23);
          if (iconRef.tint !== undefined) iconImg.setTint(iconRef.tint);
          frame.add(iconImg);

          // 底部一行：名称（暖象牙） + 层数 ×N（暖金）居中排在一起
          const nameTxt = this.add.text(0, 0, u.name, {
            fontFamily: FONT_SANS, fontSize: '10px', color: '#e8e0cf',
          }).setOrigin(0, 0);
          const cntTxt = this.add.text(0, 0, `×${count}`, {
            fontFamily: FONT_SANS, fontSize: '10px', color: '#f0d49a', fontStyle: 'bold',
          }).setOrigin(0, 0);
          const pairW = nameTxt.width + 3 + cntTxt.width;
          // 超窄屏极端保护：若名字+层数超格宽则微缩字牌内文本宽度（不会换行外溢）
          const maxPairW = cellW - 6;
          if (pairW > maxPairW) {
            const k = maxPairW / pairW;
            nameTxt.setScale(k);
            cntTxt.setScale(k);
          }
          const realPairW = nameTxt.width + 3 * nameTxt.scaleX + cntTxt.width;
          const startX = x + (cellW - realPairW) / 2;
          nameTxt.setPosition(startX, y + 36);
          cntTxt.setPosition(startX + nameTxt.width + 3 * nameTxt.scaleX, y + 36);
          frame.add(nameTxt);
          frame.add(cntTxt);
        });
      }
    }

    // 中间分隔细金线（带中心小菱形）
    const midLineY = -hh + MID_LINE_OFF;
    {
      const dg = this.add.graphics();
      dg.lineStyle(1, 0xc9a86a, 0.2);
      dg.lineBetween(cardLeft, midLineY, cardRight, midLineY);
      dg.fillStyle(0xc9a86a, 0.5);
      dg.fillPoints([
        new Phaser.Geom.Point(0, midLineY - 3),
        new Phaser.Geom.Point(3.5, midLineY),
        new Phaser.Geom.Point(0, midLineY + 3),
        new Phaser.Geom.Point(-3.5, midLineY),
      ], true);
      frame.add(dg);
    }

    // ================= 下半：原有先天灵宝功能 =================
    const lowHeaderY = -hh + LOW_HEADER_OFF;
    const lowBodyTop = -hh + LOW_BODY_OFF;
    const bottomLimit = hh - 32;
    {
      const lg = this.add.graphics();
      lg.fillStyle(0xc94f3a, 0.9);
      lg.fillRect(cardLeft, lowHeaderY + 1, 2.2, 14);
      frame.add(lg);
      frame.add(this.add.text(cardLeft + 9, lowHeaderY - 1, '先天灵宝', {
        fontFamily: FONT_SERIF, fontSize: '13px', color: '#d9b46c',
      }).setOrigin(0, 0));
      frame.add(this.add.text(cardRight, lowHeaderY + 1,
        ids.length > 0 ? `已获 ${ids.length} 件 · 不占栏位，永久生效` : '尚未寻得 · 红坊业值可兑换', {
          fontFamily: FONT_SANS, fontSize: '10.5px', color: '#9b9588',
        }).setOrigin(1, 0));
    }

    if (ids.length === 0 || measured.length === 0) {
      frame.add(this.add.text(0, lowBodyTop + 4, '在红色坊市使用业值兑换，不占法宝栏位且永久生效', {
        fontFamily: FONT_SANS, fontSize: '12px', color: '#8f8979',
      }).setOrigin(0.5, 0));
      return;
    }

    const availLowH = bottomLimit - lowBodyTop;
    let rowHeights = measured.map(m => Math.max(60, 18 + 6 + m.descH + 20));
    let gapY = 10;
    let rowsH = rowHeights.reduce((a, b) => a + b, 0) + gapY * (rowHeights.length - 1);
    if (rowsH > availLowH) {
      const k = Math.max(0.3, (availLowH - gapY * (rowHeights.length - 1)) / Math.max(1, rowsH - gapY * (rowHeights.length - 1)));
      rowHeights = rowHeights.map(h => Math.max(40, Math.floor(h * k)));
      rowsH = rowHeights.reduce((a, b) => a + b, 0);
      if (rowsH + gapY * (rowHeights.length - 1) > availLowH) {
        gapY = Math.max(4, Math.floor((availLowH - rowsH) / Math.max(1, rowHeights.length - 1)));
      }
    }

    const cardW = cardRight - cardLeft;
    let y = lowBodyTop;
    let drawn = 0;
    let lastCardBottom = lowBodyTop;
    measured.forEach((r, idx) => {
      const rowH = rowHeights[idx];
      if (y + rowH > bottomLimit + 0.5) return; // 防溢出兜底：整张放下才画，绝不压到面板底提示

      const badgeR = Math.min(22, Math.floor(rowH / 2) - 3);
      const badgeX = cardLeft + badgeR + 14;
      const textX = badgeX + badgeR + 12;
      const wrapW = Math.max(80, cardW - (textX - cardLeft) - 18);

      const nameFs = rowH < 50 ? nameFont - 2 : nameFont;
      const name = this.add.text(textX, 0, r.t.name, {
        fontFamily: FONT_SANS,
        fontSize: `${nameFs}px`,
        color: CINE_BRIGHT_GOLD,
        fontStyle: 'bold',
      });

      const desc = this.add.text(textX, 0, '', {
        fontFamily: FONT_SANS,
        fontSize: `${descFont}px`,
        color: '#b5afa2',
        lineSpacing: 4,
      });
      // 用离屏实测真实像素高度逐行裁掉超出的行，保证不会露出半截字压在卡片底线上
      const cpl = Math.max(6, Math.floor((wrapW - 8) / descFont));
      let wrappedTxt = wrapByChars(r.wrapped, cpl).replace(/\n$/, '');
      desc.setText(wrappedTxt);
      const maxDescH = Math.max(descFont + 2, rowH - name.height - 16);
      while (desc.height > maxDescH && desc.text.indexOf('\n') !== -1) {
        const lines = desc.text.split('\n');
        lines.pop();
        wrappedTxt = lines.join('\n');
        const base = lines.join('\n').replace(/[\s，。、；：,.]+$/, '');
        desc.setText(base + (lines.length < r.wrapped.split('\n').length || wrappedTxt.length < r.wrapped.length ? '…' : ''));
        if (desc.text.endsWith('……')) desc.setText(desc.text.slice(0, -2) + '…');
        if (lines.length === 1) break;
      }

      // 若描述本身只有一行但高度仍超过剩余空间（极端压缩），则不画描述，只保留灵宝名称居中
      const showDesc = desc.height <= rowH - name.height - 10;

      const g = this.add.graphics();
      paintChamfer(g, cardLeft, y, cardW, rowH, {
        cut: 8,
        fill: 0x0b0f10,
        fillAlpha: 0.72,
        stroke: 0xc9a86a,
        strokeAlpha: 0.18,
        lineWidth: 1,
        shadow: false,
      });
      g.fillStyle(CINE_GOLD_HEX, 0.65);
      g.fillRect(cardLeft + 1.5, y + Math.min(10, rowH * 0.2), 1.8, Math.max(8, rowH - Math.min(20, rowH * 0.4)));
      frame.add(g);

      const badgeG = this.add.graphics();
      const badgeCy = y + rowH / 2;
      badgeG.fillStyle(0x171310, 0.94);
      badgeG.fillCircle(badgeX, badgeCy, badgeR);
      badgeG.lineStyle(1.2, CINE_GOLD_HEX, 0.78);
      badgeG.strokeCircle(badgeX, badgeCy, badgeR);
      badgeG.lineStyle(1, 0xc94f3a, 0.38);
      badgeG.strokeCircle(badgeX, badgeCy, Math.max(8, badgeR - 3.5));
      frame.add(badgeG);
      const iconSz = Math.round(badgeR * 1.54);
      frame.add(this.add.image(badgeX, badgeCy, spiritTreasureIconTexture(this, r.t.id as SpiritTreasureId))
        .setDisplaySize(iconSz, iconSz));

      if (showDesc) {
        const textH = name.height + 4 + desc.height;
        const textTop = y + Math.max(4, (rowH - textH) / 2);
        name.setPosition(textX, textTop);
        desc.setPosition(textX, textTop + name.height + 4);
        frame.add(desc);
      } else {
        name.setPosition(textX, y + (rowH - name.height) / 2);
        desc.destroy();
      }
      frame.add(name);

      y += rowH + gapY;
      lastCardBottom = y - gapY;
      drawn++;
    });

    if (drawn < measured.length && lastCardBottom + 24 <= bottomLimit + 4) {
      const moreTxt = `…另有 ${measured.length - drawn} 件灵宝可在图鉴中查看`;
      frame.add(this.add.text(cardRight, lastCardBottom + 13, moreTxt, {
        fontFamily: FONT_SANS, fontSize: '10px', color: '#9b9588',
      }).setOrigin(1, 0.5));
    }
  }

  /**
   * 监听横竖屏切换与可视视口变化。
   * iOS Safari 在地址栏收放或旋转时不保证触发 Phaser 的 resize，
   * 而安全区数值只在方向变化后才更新，故需主动重排。
   */
  private bindOrientationEvents(): void {
    if (typeof window === 'undefined') return;

    const relayout = () => {
      // 延后一帧，等待浏览器完成方向与安全区计算
      this.time.delayedCall(50, () => {
        if (!this.scene.isActive()) return;
        this.cameras.main.setSize(this.scale.width, this.scale.height);
        this.relayoutForViewport();
      });
    };

    // 统一登记，便于 shutdown 时卸载
    const add = (target: EventTarget, type: string): void => {
      target.addEventListener(type, relayout, { passive: true });
      this.domListeners.push({ target, type, fn: relayout });
    };
    add(window, 'orientationchange');
    add(window, 'resize');
    // visualViewport 在移动端更贴近真实可视区域（不含地址栏）
    if (window.visualViewport) add(window.visualViewport, 'resize');
  }

  /**
   * 依据当前视口尺寸与移动端安全区重排所有依赖视口的 HUD 元素。
   * 视口变化（横竖屏切换、窗口缩放）时调用，避免元素错位到屏幕外或被刘海/底部横条遮挡。
   */
  private relayoutForViewport(): void {
    // 横竖屏切换会改变安全区，需重新读取
    invalidateSafeAreaCache();
    const view = getSafeViewport(this.scale);
    const left = view.x;
    const top = view.y;
    const right = view.x + view.width;
    const bottom = view.y + view.height;

    // ===== 顶部：玄墨金漆名牌（横屏宽版 / 竖屏窄版）+ 天劫碑牌 =====
    const portrait = view.width < HUD_PORTRAIT_W;
    this.ensureHudChrome(portrait);
    const hudPlate = this.hudPlate!;
    const tribWidget = this.tribWidget!;

    const hudX = left + (portrait ? 10 : 14);
    const hudY = top + (portrait ? 10 : 12);
    hudPlate.setPosition(hudX, hudY);
    const hudBottom = hudY + hudPlate.height;

    const tribRect = this.computeTribRect(portrait);
    tribWidget.setPosition((tribRect.left + tribRect.right) / 2, tribRect.bottom - tribWidget.height / 2);

    // debuff 排在名牌下方
    this.debuffGroup.setPosition(hudX, hudBottom + 6);

    // 右下角四个面板入口：2×2 宫格（顺序对应 panelButtons，短签内置在牌内）。
    // 尺寸固定，resize 只挪位置，不重建。
    const slots = this.panelButtonSlots();
    this.panelButtons.forEach((btn, i) => btn.setPosition(slots[i].x, slots[i].y));

    // 右侧正中：磁场转动按钮
    this.magneticBtn.setPosition(right - 52, (top + bottom) / 2);
    this.pauseHudBtn?.setPosition(right - 52, (top + bottom) / 2 - MAG_H / 2 - 48);

    // 顶部中央：boss 血条 / 神使（神之手）血条统一走纵向堆叠组件，条间距 8px 净距
    this.layoutTargetBars();
    if (this.milestoneActive) this.layoutMilestoneWidgets();
  }

  /** 天劫牌屏幕占位矩形（与 relayoutForViewport 的落位完全一致，供血条避让复用） */
  private computeTribRect(portrait: boolean): { left: number; right: number; bottom: number } {
    const view = getSafeViewport(this.scale);
    const left = view.x;
    const top = view.y;
    const right = view.x + view.width;
    const tribW = this.tribWidget?.width ?? (portrait ? 106 : 198);
    const tribH = this.tribWidget?.height ?? (portrait ? 34 : 42);
    if (portrait) {
      return { left: right - 10 - tribW, right: right - 10, bottom: top + 10 + tribH };
    }
    const hudX = left + 14;
    const hudRight = hudX + (this.hudPlate?.width ?? 360);
    const minX = hudRight + 16 + tribW / 2;
    const maxX = right - 16 - tribW / 2;
    const cx = (left + right) / 2;
    const tribX = maxX >= minX ? Phaser.Math.Clamp(cx, minX, maxX) : maxX;
    return { left: tribX - tribW / 2, right: tribX + tribW / 2, bottom: top + 12 + tribH };
  }

  /**
   * 顶部目标血条固定栅格（批次 E）：
   * - 主条（神使/神之手）占槽 1，统领占槽 2；单条可见时自动回到槽 1；
   * - 文字在框体正上方独立一行，槽位只避让「水平方向重叠」的名牌/天劫牌/debuff；
   * - 同步把横幅顶 Y 写进 game.registry（TOP_HUD_BANNER_KEY），供 GameScene 的 EventBanner 落位。
   */
  private layoutTargetBars(): void {
    const view = getSafeViewport(this.scale);
    const portrait = view.width < HUD_PORTRAIT_W;
    const hudX = view.x + (portrait ? 10 : 14);
    const hudY = view.y + (portrait ? 10 : 12);
    const hudRect = this.hudPlate
      ? { left: hudX, right: hudX + this.hudPlate.width, bottom: hudY + this.hudPlate.height }
      : null;
    const debuffRect = this.debuffGroup?.visible && this.debuffRows > 0
      ? {
          left: this.debuffGroup.x,
          right: this.debuffGroup.x + this.debuffContentW,
          bottom: this.debuffGroup.y + this.debuffRows * 23 - 4,
        }
      : null;

    const layout = computeTargetBarsLayout({
      viewX: view.x,
      viewY: view.y,
      viewW: view.width,
      bossVisible: !!this.bossBar?.visible,
      envoyVisible: !!this.envoyBar?.visible,
      hudRect,
      tribRect: this.computeTribRect(portrait),
      debuffRect,
    });
    this.bossBar?.setScale(layout.boss.scale).setPosition(layout.boss.x, layout.boss.y);
    this.envoyBar?.setScale(layout.envoy.scale).setPosition(layout.envoy.x, layout.envoy.y);
    this.game?.registry.set(TOP_HUD_BANNER_KEY, layout.bannerTopY);
  }

  /**
   * 标签行公共样式（批次 E）：深墨字 + 3px 宣纸浅光晕描边，去掉原 3px 粗黑描边；
   * 文字放在血条框正上方独立一行，任何地面底色下都不骑红/黑交界线。
   */
  private makeTargetBarLabel(originX: 0 | 1, x: number, y: number, isHp: boolean): Phaser.GameObjects.Text {
    return this.add.text(x, y, '', {
      fontFamily: isHp ? FONT_SANS : FONT_SERIF,
      fontSize: isHp ? '12px' : '13px',
      color: isHp ? '#7d1e12' : '#241b10',
      fontStyle: 'bold',
      stroke: '#f2ead6',
      strokeThickness: 2,
    }).setOrigin(originX, 1);
  }

  /** 创建神使/神之手主血条（外框 480×22、内芯 12px，容器原点为框中心） */
  private createEnvoyBar(): void {
    const view = getSafeViewport(this.scale);
    const W = TARGET_BAR_MAIN.W;
    const labelY = -TARGET_BAR_MAIN.H / 2 - TARGET_BAR_LABEL_GAP;
    this.envoyFrameGfx = this.add.graphics();
    this.envoyBufferGfx = this.add.graphics();
    this.envoyFillGfx = this.add.graphics();
    this.envoyNameText = this.makeTargetBarLabel(0, -W / 2, labelY, false);
    this.envoyHpText = this.makeTargetBarLabel(1, W / 2, labelY, true);

    this.envoyBar = this.add.container(
      view.x + view.width / 2, view.y + 118,
      [this.envoyFrameGfx, this.envoyBufferGfx, this.envoyFillGfx, this.envoyNameText, this.envoyHpText],
    );
    this.envoyBar.setDepth(UI_DEPTH.GUIDE_3);
    this.envoyBar.setVisible(false);
    this.paintEnvoyFrame(COLORS.DANGER);
    this.paintEnvoyFill();
  }

  /** 创建统领次血条（外框 400×18、内芯 10px，容器原点为框中心） */
  private createBossBar(): void {
    const view = getSafeViewport(this.scale);
    const W = TARGET_BAR_SUB.W;
    const labelY = -TARGET_BAR_SUB.H / 2 - TARGET_BAR_LABEL_GAP;
    this.bossFrameGfx = this.add.graphics();
    this.bossBufferGfx = this.add.graphics();
    this.bossFillGfx = this.add.graphics();
    this.bossNameText = this.makeTargetBarLabel(0, -W / 2, labelY, false).setText('妖兽统领');
    this.bossHpText = this.makeTargetBarLabel(1, W / 2, labelY, true);

    this.bossBar = this.add.container(
      view.x + view.width / 2, view.y + 118,
      [this.bossFrameGfx, this.bossBufferGfx, this.bossFillGfx, this.bossNameText, this.bossHpText],
    );
    this.bossBar.setDepth(UI_DEPTH.GUIDE);
    this.bossBar.setVisible(false);
    this.paintBossFrame();
    this.paintBossFill();
  }

  /** Boss 次血条静态框体（切角古铜框，局部坐标：原点 (0,0) 为框中心，端帽外半径 6px） */
  private paintBossFrame(): void {
    const g = this.bossFrameGfx;
    if (!g) return;
    const W = TARGET_BAR_SUB.W;
    const H = TARGET_BAR_SUB.H;
    const hw = W / 2;
    const cut = 5;
    g.clear();
    g.fillStyle(COLORS.BLACK, 0.45);
    traceChamfer(g, W, H, cut, 0, 2);
    g.fillPath();
    g.fillStyle(0x14090a, 0.95);
    traceChamfer(g, W, H, cut, 0, 0);
    g.fillPath();
    g.lineStyle(1.2, 0x8f7a52, 0.75);
    traceChamfer(g, W - 0.6, H - 0.6, cut, 0, 0);
    g.strokePath();
    g.lineStyle(1, 0x05080a, 0.9);
    traceChamfer(g, W - 3.5, H - 3.5, Math.max(2, cut - 1), 0, 0);
    g.strokePath();
    g.fillStyle(0x9e7c4e, 0.9);
    for (const sx of [-1, 1]) {
      const dx = sx * (hw + 4);
      g.fillPoints([
        new Phaser.Geom.Point(dx - 5, 0),
        new Phaser.Geom.Point(dx, -TARGET_BAR_CAP_RADIUS),
        new Phaser.Geom.Point(dx + 5, 0),
        new Phaser.Geom.Point(dx, TARGET_BAR_CAP_RADIUS),
      ], true);
    }
  }

  /** Boss 次血条填充 + 掉血白缓冲段（内芯高 10px） */
  private paintBossFill(): void {
    const bg = this.bossBufferGfx;
    const fg = this.bossFillGfx;
    if (!bg || !fg) return;
    const W = TARGET_BAR_SUB.W;
    const inner = W - 8;
    const CORE_H = TARGET_BAR_SUB.CORE_H;
    const CORE_Y = -CORE_H / 2;
    const b = Math.max(0, Math.round(inner * this.bossBuffer));
    const w = Math.max(0, Math.round(inner * this.bossRatio));
    bg.clear();
    fg.clear();
    if (b > 2) {
      bg.fillStyle(0xf0d49a, 0.42);
      bg.fillRect(-inner / 2, CORE_Y, b, CORE_H);
    }
    if (w > 2) {
      fg.fillStyle(0xb82d20, 1);
      fg.fillRect(-inner / 2, CORE_Y, w, CORE_H);
      fg.fillStyle(0xff9a7a, 0.32);
      fg.fillRect(-inner / 2, CORE_Y, w, 2.5);
    }
  }

  /** 神使/神之手主血条静态框体（外框 480×22，切角墨金框 + 五行色内沿） */
  private paintEnvoyFrame(color: number): void {
    const g = this.envoyFrameGfx;
    if (!g) return;
    const W = TARGET_BAR_MAIN.W;
    const H = TARGET_BAR_MAIN.H;
    const hw = W / 2;
    const cut = 6;
    g.clear();
    g.fillStyle(COLORS.BLACK, 0.28);
    traceChamfer(g, W, H, cut, 0, 2);
    g.fillPath();
    g.fillStyle(0x101416, 0.88);
    traceChamfer(g, W, H, cut, 0, 0);
    g.fillPath();
    g.lineStyle(1.5, 0xc9a86a, 0.78);
    traceChamfer(g, W - 0.6, H - 0.6, cut, 0, 0);
    g.strokePath();
    g.lineStyle(1, color, 0.72);
    traceChamfer(g, W - 3.5, H - 3.5, Math.max(2, cut - 1), 0, 0);
    g.strokePath();
    // 两端菱形端帽（外半径 6px，比旧版 9~12px 外扩收敛一半）
    for (const sx of [-1, 1]) {
      const dx = sx * (hw + 4);
      g.fillStyle(0xc9a86a, 0.9);
      g.fillPoints([
        new Phaser.Geom.Point(dx - 5.5, 0),
        new Phaser.Geom.Point(dx, -TARGET_BAR_CAP_RADIUS),
        new Phaser.Geom.Point(dx + 5.5, 0),
        new Phaser.Geom.Point(dx, TARGET_BAR_CAP_RADIUS),
      ], true);
      g.fillStyle(color, 1);
      g.fillPoints([
        new Phaser.Geom.Point(dx - 3, 0),
        new Phaser.Geom.Point(dx, -3.2),
        new Phaser.Geom.Point(dx + 3, 0),
        new Phaser.Geom.Point(dx, 3.2),
      ], true);
    }
  }

  /** 主血条填充 + 白缓冲段（内芯高 12px；文字在框外，填充不再需压暗让字） */
  private paintEnvoyFill(): void {
    const bg = this.envoyBufferGfx;
    const fg = this.envoyFillGfx;
    if (!bg || !fg) return;
    const inner = TARGET_BAR_MAIN.W - 8;
    const CORE_H = TARGET_BAR_MAIN.CORE_H;
    const CORE_Y = -CORE_H / 2;
    const color = this.envoyElement ? ELEMENT_COLORS[this.envoyElement] : COLORS.DANGER;
    const b = Math.max(0, Math.round(inner * this.envoyBuffer));
    const w = Math.max(0, Math.round(inner * this.envoyRatio));
    bg.clear();
    fg.clear();
    if (b > 2) {
      bg.fillStyle(0xf0d49a, 0.34);
      bg.fillRect(-inner / 2, CORE_Y, b, CORE_H);
    }
    if (w > 2) {
      fg.fillStyle(color, this.envoyElement ? 0.86 : 0.95);
      fg.fillRect(-inner / 2, CORE_Y, w, CORE_H);
      fg.fillStyle(COLORS.WHITE, 0.24);
      fg.fillRect(-inner / 2, CORE_Y, w, 2.5);
    }
  }

  /** 只在像素宽度变化时重绘 Boss 条 */
  private drawBossBar(): void {
    const inner = TARGET_BAR_SUB.W - 8;
    const w = Math.round(inner * this.bossRatio);
    const b = Math.round(inner * this.bossBuffer);
    if (w === this.lastBossDrawW && b === this.lastBossBufW) return;
    this.lastBossDrawW = w;
    this.lastBossBufW = b;
    this.paintBossFill();
  }

  /** 只在像素宽度变化时重绘神使条 */
  private drawEnvoyBar(): void {
    const inner = TARGET_BAR_MAIN.W - 8;
    const w = Math.round(inner * this.envoyRatio);
    const b = Math.round(inner * this.envoyBuffer);
    if (w === this.lastEnvoyDrawW && b === this.lastEnvoyBufW) return;
    this.lastEnvoyDrawW = w;
    this.lastEnvoyBufW = b;
    this.paintEnvoyFill();
  }

  private showBossBar(): void {
    this.bossBar?.setVisible(true);
    this.layoutTargetBars();
  }

  private hideBossBar(): void {
    // 重新出现时缓冲段应归位，否则会残留上一只 boss 的白色残影
    this.bossRatio = 1;
    this.bossBuffer = 1;
    this.lastBossDrawW = -1;
    this.lastBossBufW = -1;
    this.paintBossFill();
    this.bossBar?.setVisible(false);
    this.layoutTargetBars();
  }

  private updateUI(data: UIData): void {
    // 玄墨金漆名牌：血条 / 经验 / 等级 / 时间 / 击杀 / 灵钱
    this.hudPlate?.update({
      hp: data.hp,
      maxHp: data.maxHp,
      xp: data.xp,
      xpToNext: data.xpToNext,
      level: data.level,
      time: data.time,
      kills: data.kills,
      coin: data.coin,
    });

    // boss 血条：主条立即生效，白缓冲段在 update() 里延迟追上
    if (data.boss && this.bossBar) {
      this.bossRatio = Phaser.Math.Clamp(data.boss.hp / Math.max(1, data.boss.maxHp), 0, 1);
      if (this.bossRatio > this.bossBuffer) this.bossBuffer = this.bossRatio;
      this.drawBossBar();
      this.bossHpText?.setText(`${Math.round(data.boss.hp)}/${Math.round(data.boss.maxHp)}`);
    }

    // 五行法术不在 HUD 常驻显示，改用属性面板查看

    // debuff 条目
    this.syncDebuffs(data.debuffs ?? []);

    // 天劫倒计时 / 神使血条
    this.updateTribulation(data.tribulation);
  }

  /** 更新天劫 UI（赤底金框碑牌 + UI 栏下方固定血条：神使或神之手共用） */
  private updateTribulation(trib?: UIData['tribulation']): void {
    this.tribWidget?.update(trib);
    this.updateFixedTargetBar(trib?.fixedBar ?? null);
  }

  /** 固定血条绘制：神使按五行着色，神之手用赤金主色；两者同一槽位不会同时叠显 */
  private updateFixedTargetBar(bar: NonNullable<UIData['tribulation']>['fixedBar']): void {
    if (!bar) {
      if (this.envoyBar?.visible) this.envoyBar.setVisible(false);
      if (this.fixedBarKey !== null) {
        this.fixedBarKey = null;
        this.lastEnvoyBarText = '';
        this.envoyBuffer = 1;
        this.envoyRatio = 1;
        this.envoyElement = null;
      }
      this.layoutTargetBars();
      return;
    }

    const key = `${bar.kind}:${bar.name}`;
    const switched = key !== this.fixedBarKey;
    this.envoyBar?.setVisible(true);
    this.envoyRatio = Phaser.Math.Clamp(bar.hp / Math.max(1, bar.maxHp), 0, 1);
    if (switched || this.envoyRatio > this.envoyBuffer) this.envoyBuffer = this.envoyRatio;
    if (switched) {
      this.fixedBarKey = key;
      this.lastEnvoyBarText = '';
      this.lastEnvoyDrawW = -1;
      this.lastEnvoyBufW = -1;
    }

    // 神使描边与填充随五行变化；神之手统一用危险赤色（envoyElement=null 走 COLORS.DANGER）
    const nextEl = bar.kind === 'envoy' && bar.element ? bar.element : null;
    if (switched || this.envoyElement !== nextEl) {
      this.envoyElement = nextEl;
      this.paintEnvoyFrame(nextEl ? ELEMENT_COLORS[nextEl] : COLORS.DANGER);
      this.lastEnvoyDrawW = -1;
      this.lastEnvoyBufW = -1;
    }
    this.drawEnvoyBar();
    const wolf = bar.loneWolf ? ` · 独狼×${bar.loneWolf}` : '';
    const nameLabel = `${bar.name}${wolf}`;
    const hpLabel = `${Math.round(bar.hp)}/${Math.round(bar.maxHp)}`;
    const barText = `${nameLabel}|${hpLabel}`;
    if (barText !== this.lastEnvoyBarText) {
      this.lastEnvoyBarText = barText;
      this.envoyNameText?.setText(nameLabel);
      this.envoyHpText?.setText(hpLabel);
    }
    this.layoutTargetBars();
  }

  update(_time: number, delta: number): void {
    // 限制单帧步长：切后台回来后 delta 可能是几秒，会把冷却/缓冲一次跳完
    const dt = Math.min(delta, 100) / 1000;

    // UIScene 在属性面板 / 图鉴 / 伤害统计 / 三选一 / 坊市 / ESC 暂停期间**依旧运行**，
    // 它不像 GameScene 那样被人 pause。所以爆种的计时必须显式看游戏停了没有：
    //   · 属性面板 / 图鉴 / 伤害统计 → `PanelFrame.pauseScene` 直接 `scene.pause('Game')`
    //   · ESC 暂停 / 三选一 / 坊市 → GameScene.paused（physics.pause + 自己 update 早退）
    // 少判任何一条，都会出现「面板开着，CD 在后台偷偷走完」。
    // 爆发时长与冷却用**同一份** dt 冻结，否则暂停回来会变成「爆发已结束、CD 还剩 30 秒」。
    const game = this.scene.get('Game') as {
      tickMagneticBurst?: (dt: number) => void;
      isPaused?: boolean;
    } | null;
    const frozen = this.scene.isPaused('Game') || game?.isPaused === true;
    const burstDt = frozen ? 0 : dt;
    game?.tickMagneticBurst?.(burstDt);

    // 磁场转动冷却：扇形按 100ms 节流重绘，秒数变化时才改文字
    if (this.magneticCooldown > 0) {
      this.magneticCooldown -= burstDt;
      if (this.magneticCooldown <= 0) {
        this.magneticCooldown = 0;
        this.resetMagneticButtonAppearance();
        if (burstDt > 0 && tryConsumeGuideHint('burst-ready')) {
          this.showBurstReadyGuideHint();
        }
      } else {
        this.magneticCdTimer -= burstDt;
        if (this.magneticCdTimer <= 0) {
          this.magneticCdTimer = 0.1;
          this.drawMagneticCooldown();
          const secs = Math.ceil(this.magneticCooldown);
          if (secs !== this.magneticCdLabel) {
            this.magneticCdLabel = secs;
            // 爆发期间（前 15s）文字固定显示「爆发中」，结束后再切回剩余秒数
            if (!this.magneticActive) this.magneticBtnText.setText(`${secs}秒`);
          }
        }
      }
    }

    // 法术进化/满层天地异象推进（与爆种共用同一份冻结判定：弹层/暂停时不偷跑）
    if (this.milestoneActive) {
      this.milestoneElapsed += burstDt;
      const env = sampleMilestoneFx(this.milestoneElapsed);
      if (this.milestoneElapsed >= MILESTONE_FX_TUNING.plaqueDuration) {
        this.milestoneActive = false;
        this.milestoneClouds.forEach(c => c.setVisible(false));
        this.milestonePlaque?.setVisible(false);
      } else {
        for (const c of this.milestoneClouds) c.setAlpha(env.cloudAlpha).setScale(env.cloudScale * (c.getData('baseScale') as number));
        this.milestonePlaque?.setAlpha(env.plaqueAlpha);
        this.layoutMilestoneWidgets(env.plaqueOffsetY);
      }
    }

    // 磁场转动激活计时（与冷却同一份 burstDt：暂停时一起冻结）
    if (this.magneticActive) {
      this.magneticActiveTimer -= burstDt;
      if (this.magneticActiveTimer <= 0) {
        this.magneticActive = false;
        // 爆发结束但冷却仍在：按钮回到红色，文字切回剩余秒数
        // （战斗状态由 GameScene.tickMagneticBurst() 用同一份 dt 关闭，UI 不直接写战斗状态）
        this.drawMagneticButtonGfx(this.magneticBtnGfx, COLORS.DANGER, 1);
        this.magneticIcon.setTint(COLORS.WHITE);
        this.magneticCdLabel = -1;
        this.magneticBtnText.setText(
          this.magneticCooldown > 0 ? `${Math.ceil(this.magneticCooldown)}秒` : '爆种',
        );
      }
    }

    // 经验条流光：名牌内部相位驱动
    this.hudPlate?.tick(dt);

    // 掉血白缓冲段：按指数逼近目标值（约 0.4s 追上），回血则立即对齐
    if (this.bossBuffer > this.bossRatio + 0.001) {
      this.bossBuffer += (this.bossRatio - this.bossBuffer) * Math.min(1, dt * 6);
      if (this.bossBuffer - this.bossRatio < 0.003) this.bossBuffer = this.bossRatio;
      this.drawBossBar();
    }
    if (this.envoyBuffer > this.envoyRatio + 0.001) {
      this.envoyBuffer += (this.envoyRatio - this.envoyBuffer) * Math.min(1, dt * 6);
      if (this.envoyBuffer - this.envoyRatio < 0.003) this.envoyBuffer = this.envoyRatio;
      this.drawEnvoyBar();
    }
  }

  /** 首次爆种冷却就绪提示小签（3s 淡出，不暂停、不截获输入；文案随键鼠/触屏切换） */
  private showBurstReadyGuideHint(): void {
    if (!this.magneticBtn) return;
    const kb = shouldShowKeyboardHints();
    const text = this.add.text(0, 0, kb ? '耗血爆发 · Space' : '耗血爆发 · 点击释放', {
      fontFamily: FONT_SANS,
      fontSize: '11px',
      color: '#ffe09a',
      fontStyle: 'bold',
    }).setOrigin(0.5);
    const pw = Math.ceil(text.width) + 14;
    const ph = 20;
    const bg = this.add.graphics();
    bg.fillStyle(0x17120c, 0.9);
    traceChamfer(bg, pw, ph, 4, 0, 0);
    bg.fillPath();
    bg.lineStyle(1, 0xe6c27a, 0.85);
    traceChamfer(bg, pw, ph, 4, 0, 0);
    bg.strokePath();
    const tag = this.add.container(-8, MAG_H / 2 + (kb ? 31 : 18), [bg, text]).setAlpha(0);
    this.magneticBtn.add(tag);
    this.tweens.add({ targets: tag, alpha: 1, duration: 160 });
    this.tweens.add({
      targets: tag, alpha: 0, delay: 2500, duration: 440,
      onComplete: () => { if (tag.scene) tag.destroy(); },
    });
  }

  /** 法术进化 / 首次满层非阻塞天地异象（批次 G P2-2：四角五行墨云纹 0.65s + 金色判词小匾 1.2s） */
  private showSpellMilestone(payload: SpellMilestoneEventPayload): void {
    this.ensureMilestoneWidgets();
    // 宣纸底偏浅：把元素色与深墨调和（45% 元素色 + 55% 深墨底），保证亮黄/浅蓝等亮色也呈深墨汁明度
    const rawEl = ELEMENT_COLORS[payload.element] ?? 0xd8b574;
    const r = Math.round(((rawEl >> 16) & 0xff) * 0.45 + 16);
    const gC = Math.round(((rawEl >> 8) & 0xff) * 0.45 + 14);
    const bC = Math.round((rawEl & 0xff) * 0.45 + 10);
    const inkColor = (r << 16) | (gC << 8) | bC;
    for (const img of this.milestoneClouds) {
      img.setTint(inkColor).setVisible(true);
    }
    this.milestoneVerdictText?.setText(`「${payload.verdict}」`);
    this.milestoneSubText?.setText(`${payload.spellName} · ${payload.kind === 'evolve' ? '法术进化' : '修至满层'}`);
    this.milestoneElapsed = 0;
    this.milestoneActive = true;
    this.milestonePlaque?.setVisible(true);
    this.milestoneClouds.forEach(c => c.setScale(c.getData('baseScale') as number));
    this.layoutMilestoneWidgets(-6);
  }

  private ensureMilestoneWidgets(): void {
    if (this.milestonePlaque) return;
    const key = bakeCanvasTexture(this, 'fx/milestone-cloud-v1', 320, 320, (ctx) => {
      ctx.scale(2, 2);
      drawMilestoneCloud(ctx, 160, 160);
    });
    // 纹理为 320×320（2× 超采样），用 setDisplaySize 归一到 156×156 显示尺寸后取真实 scale 作为包络基准；
    // depth 取 GUIDE(50) 之下：云纹只在四角地面层晕染，不压在名牌、天劫牌、血条或按钮之上。
    const size = 156;
    this.milestoneClouds = [0, 1, 2, 3].map(() => {
      const img = this.add.image(0, 0, key)
        .setScrollFactor(0)
        .setDepth(UI_DEPTH.GUIDE - 1)
        .setDisplaySize(size, size);
      const baseScale = img.scaleX;
      return img.setData('baseScale', baseScale).setScale(baseScale).setVisible(false);
    });

    // 金色判词小匾：墨底金漆切角匾 + 四角小菱饰（固定尺寸一次绘制）
    const W = 238;
    const H = 52;
    const g = this.add.graphics().setScrollFactor(0);
    g.fillStyle(0x000000, 0.36);
    traceChamfer(g, W, H, 10, 0, 2);
    g.fillPath();
    g.fillStyle(0x17120b, 0.92);
    traceChamfer(g, W, H, 10, 0, 0);
    g.fillPath();
    g.lineStyle(1.6, 0xe6c27a, 0.95);
    traceChamfer(g, W - 1, H - 1, 10, 0, 0);
    g.strokePath();
    g.lineStyle(1, 0xc9a86a, 0.38);
    traceChamfer(g, W - 8, H - 8, 7, 0, 0);
    g.strokePath();
    for (const sx of [-1, 1]) {
      const dx = sx * (W / 2 - 14);
      g.fillStyle(0xf0d49a, 0.95);
      g.fillTriangle(dx, -5, dx + 5, 0, dx, 5);
      g.fillTriangle(dx, -5, dx - 5, 0, dx, 5);
    }
    this.milestoneVerdictText = this.add.text(0, -8, '', {
      fontFamily: FONT_SERIF,
      fontSize: '17px',
      color: '#ffe09a',
      fontStyle: 'bold',
    }).setOrigin(0.5).setScrollFactor(0);
    this.milestoneSubText = this.add.text(0, 14, '', {
      fontFamily: FONT_SANS,
      fontSize: '11px',
      color: '#d8ccb4',
    }).setOrigin(0.5).setScrollFactor(0);

    this.milestonePlaque = this.add.container(0, 0, [g, this.milestoneVerdictText, this.milestoneSubText])
      .setScrollFactor(0)
      .setDepth(UI_DEPTH.TOAST)
      .setVisible(false);
  }

  private layoutMilestoneWidgets(offsetY = 0): void {
    const view = getSafeViewport(this.scale);
    const l = view.x, t = view.y, r = view.x + view.width, b = view.y + view.height;
    // 按 45° 对角扇形落四角：原点位于图像中心，旋转由纹理内螺旋方向自然展开
    // 四角图心内移 62px：使纹理内主螺旋（局部约 35% 处）落在离屏边约 40px 的干净角落，不贴屏幕外
    // 四向对称云纹章无需旋转：图心统一放在离屏边 92px 处（外圈半径约 68px，四角完整可见不裁边）
    const inset = 92;
    const positions = [
      { x: l + inset, y: t + inset },
      { x: r - inset, y: t + inset },
      { x: r - inset, y: b - inset },
      { x: l + inset, y: b - inset },
    ];
    this.milestoneClouds.forEach((img, i) => {
      const p = positions[i];
      img.setPosition(p.x, p.y).setRotation(0);
    });
    // 判词小匾落在屏幕下方 72% 高度处：避开顶部横幅/血条、30% 处的世界播报队列、屏幕中心玩家与右下四宫格
    this.milestonePlaque?.setPosition(view.x + view.width / 2, view.y + view.height * 0.72 + offsetY);
  }

}
