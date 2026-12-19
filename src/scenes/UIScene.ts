import { viewW, viewH, applyRenderScale } from '../utils/render';
/**
 * UIScene - HUD 覆盖层
 * 显示：血条、经验条、等级、计时、击杀数、boss 血条、五行法术、天劫倒计时、神使血条
 */
import { paintChamfer } from '../ui/CinematicStyle';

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
  opts: { color?: number; cut?: number; selected?: boolean; bar?: boolean } = {},
): void {
  const cut = Math.min(opts.cut ?? 6, Math.min(w, h) / 3);
  paintChamfer(g, x, y, w, h, {
    cut,
    fill: 0x0b0f10,
    fillAlpha: 0.72,
    stroke: opts.selected ? 0xffffff : 0xc9a86a,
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
import { COLORS, COLOR_STR } from '../utils/colors';
import { Element, ELEMENT_COLORS, ELEMENT_NAMES } from '../systems/ElementSystem';
import { TREASURE_POOL, GRADE_NAMES, GRADE_COLORS, getTreasureSpellBonus } from '../systems/TreasureSystem';
import {
  RECIPES, executeSynthesis, checkSynthesizable, checkManualSynthesizable,
  pendantSubstituteRecipes, canSubstituteWithPendant, PENDANT_SUBSTITUTE_BASE_IDS,
  PENDANT_TREASURE_ID, Recipe,
} from '../systems/SynthesisSystem';
import { SaveSystem } from '../systems/SaveSystem';
import { COUNTER_PALM } from '../systems/SpellConstants';
import { SPIRIT_TREASURE_POOL, MELT_VALUES, meltValueOf } from '../systems/SpiritTreasureSystem';
import {
  getSpellDamage, getSpellHeal, getSpellInterval, spellStackCap, PlayerStats,
} from '../systems/UpgradeSystem';
import { bounceCountFor, volleyCountFor, pullDispelIntervalFor } from '../systems/SpellRuntime';
import { damageStats } from '../systems/DamageStats';
import { layoutDamagePanel, DamagePanelLayout } from '../ui/DamageBreakdown';
import { DamagePanelView } from '../ui/DamagePanelView';
import { formatTime, wrapByChars, fmtNum, COIN_NAME } from '../utils/format';
import { getSafeViewport, invalidateSafeAreaCache } from '../utils/safeArea';
import { createIconButton, iconTexture, IconButtonHandle } from '../ui/IconButton';
import { hpBarFillWidth, paintHpBarFill, bakeHpBarFrame, HP_BAR_FRAME_PAD } from '../ui/HpBar';
import { bakeShapes } from '../utils/artCache';
import { createStatChip, StatChipHandle } from '../ui/StatChip';
import { PanelFrame, colorToStr } from '../ui/PanelFrame';
import { glyphTexture, toGlyphKind, GlyphKind } from '../ui/Glyphs';
import { treasureIconTexture } from '../entities/TreasureArt';

import { UI_DEPTH } from '../utils/depth';

/** HUD 血条 / 经验条几何（create 与 relayout 共用，避免两处硬编码漂移） */
const HUD_BAR_W = 280;
const HUD_BAR_H = 18;
const HUD_XP_H = 8;
const HUD_XP_GAP = 4;
/**
 * 面板入口圆钮的宫格几何：46 的钮 + 10 的缝 = 102×102，只占右下角一小块。
 * 竖屏 390 宽下，横排 4 个带字长条要 350 宽，正好压在摇杆上 —— 这是改宫格的原因。
 */
const PANEL_BTN = 46;
const PANEL_GAP = 10;
const PANEL_MARGIN = 16;
/** 经验条顶部 Y（相对血条容器） */
const HUD_XP_Y = HUD_BAR_H + HUD_XP_GAP;
/** 低血光晕纹理的外扩余量（光晕比条体四周各宽 4px，再留 4px 柔和边） */
const HP_GLOW_PAD = 8;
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

/**
 * 竖屏断点：小于此宽度改为两行布局。
 *
 * 420×800（基准竖屏）下单行放不下 —— 血条 280 + 名称 + Lv 徽章 + 右上计时，
 * 三块互相压在一起。两行不是"缩小"，而是**重新分组**：
 *   第 1 行  身份 + 生命（名称 / 血条 / 等级）
 *   第 2 行  成长 + 战况（经验条 / 计时·击杀胶囊）
 * 这样任意两个元素的包围盒都不会相交，也不需要把字缩到看不清。
 */
const HUD_PORTRAIT_W = 520;
/** 竖屏两侧安全边距 */
const PORTRAIT_MARGIN = 12;
/** 竖屏「老雷」名字列宽（固定，不按 Text.width 反算 —— 字号来回切换后测量值会差几像素） */
const PORTRAIT_NAME_W = 26;
/** 竖屏等级徽章尺寸（横屏是 54×23） */
const PORTRAIT_BADGE_W = 34;
const PORTRAIT_BADGE_H = 20;
/** 竖屏「计时 / 击杀」胶囊尺寸 */
// 竖屏胶囊宽 104：右侧要放「灵钱123」这种 3~4 字符的次值，
// 92 会压到中缝。加宽的 12px 从经验条里扣，视觉上几乎无感。
const PORTRAIT_CHIP_W = 104;
const PORTRAIT_CHIP_H = 20;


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
  };
  debuffs?: { name: string; time: number }[];
}

/**
 * 元素色提亮（向白插值 t）。
 *
 * 五行原色是给**填充块 / 粒子 / 描边**用的饱和色，直接拿去画 10px 小字，
 * 压在 BG_DARK(0.72) 上亮度不够 —— 土行 #a1887f 相对亮度仅 0.28，实测几乎糊进底里。
 * 只提亮不换色相，五行辨识还在。
 */
function brightenHex(color: number, t = 0.42): string {
  const r = (color >> 16) & 0xff;
  const g = (color >> 8) & 0xff;
  const b = color & 0xff;
  const mix = (v: number): string => Math.round(v + (255 - v) * t).toString(16).padStart(2, '0');
  return `#${mix(r)}${mix(g)}${mix(b)}`;
}

export class UIScene extends Phaser.Scene {
  /** 尺寸变化处理（保存引用以便 shutdown 时移除监听器） */
  private onScaleResize = (gameSize: Phaser.Structs.Size): void => {
    this.cameras.main.setSize(gameSize.width, gameSize.height);
    this.relayoutForViewport();
  };
  /** 已注册的 DOM 监听器，供场景关闭时移除（否则每次开局都会累积一份） */
  private domListeners: { target: EventTarget; type: string; fn: EventListener }[] = [];

  // ===== HUD：血条 / 经验条 / 等级徽章（整体装在容器里，resize 只移动容器） =====
  private hudBars!: Phaser.GameObjects.Container;
  private hpLabel!: Phaser.GameObjects.Text;
  private hpFrameImg!: Phaser.GameObjects.Image;
  private hpFillGfx!: Phaser.GameObjects.Graphics;
  private hpGlossGfx!: Phaser.GameObjects.Graphics;
  private hpDangerGlow!: Phaser.GameObjects.Image;
  private hpBarText!: Phaser.GameObjects.Text;
  private xpFrameImg!: Phaser.GameObjects.Image;
  private xpFillGfx!: Phaser.GameObjects.Graphics;
  private xpFlowDot!: Phaser.GameObjects.Arc;
  private levelBadge!: Phaser.GameObjects.Container;
  private levelBadgeBg!: Phaser.GameObjects.Image;
  private levelText!: Phaser.GameObjects.Text;
  /** 当前血条宽度（横屏固定 280，竖屏按屏宽反算 —— 所有绘制/数值都读它） */
  private barW = HUD_BAR_W;
  /** 当前经验条宽度（竖屏比血条窄，给右侧「计时/击杀」胶囊让位） */
  private xpW = HUD_BAR_W;
  /** 当前是否竖屏两行布局 */
  private portraitHud = false;
  /** 竖屏专用：计时 + 击杀合一的胶囊（横屏用右上角的大字） */
  private infoChip!: StatChipHandle;
  /** 上次绘制的填充像素宽：无变化就跳过重绘（UI 每秒 20 次推送，多数帧无变化） */
  private lastHpDrawW = -1;
  private lastXpDrawW = -1;
  private hpRatio = 1;
  private xpRatio = 0;
  /** 经验条流光相位（0~1，前后往返） */
  private xpFlowPhase = 0;
  private hpLowTween: Phaser.Tweens.Tween | null = null;

  private timeText!: Phaser.GameObjects.Text;
  private killsText!: Phaser.GameObjects.Text;
  /** 坊市货币（灵钱）。与击杀分离后必须单独显示，否则玩家攒了钱看不到余额 */
  private coinText!: Phaser.GameObjects.Text;

  // ===== Boss / 神使血条（含掉血白缓冲段） =====
  private bossBar?: Phaser.GameObjects.Container;
  private bossFrameGfx?: Phaser.GameObjects.Graphics;
  private bossBufferGfx?: Phaser.GameObjects.Graphics;
  private bossFillGfx?: Phaser.GameObjects.Graphics;
  private bossBarText?: Phaser.GameObjects.Text;
  private bossRatio = 1;
  private bossBuffer = 1;
  private lastBossDrawW = -1;
  private lastBossBufW = -1;

  private envoyBar?: Phaser.GameObjects.Container;
  private envoyFrameGfx?: Phaser.GameObjects.Graphics;
  private envoyBufferGfx?: Phaser.GameObjects.Graphics;
  private envoyFillGfx?: Phaser.GameObjects.Graphics;
  private envoyBarText?: Phaser.GameObjects.Text;
  private envoyRatio = 1;
  private envoyBuffer = 1;
  private envoyElement: Element | null = null;
  private lastEnvoyDrawW = -1;
  private lastEnvoyBufW = -1;

  // ===== debuff 条目（图标点 + 名称 + 时间条） =====
  private debuffGroup!: Phaser.GameObjects.Container;
  private debuffChips = new Map<string, DebuffChip>();

  // 磁场转动按钮
  private magneticBtn!: Phaser.GameObjects.Container;
  private magneticBtnGfx!: Phaser.GameObjects.Graphics;
  private magneticBtnText!: Phaser.GameObjects.Text;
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
  /**
   * 面板入口宫格的首次使用提示（一行小字，5 秒后淡出，只出现一次）。
   *
   * 四个入口改成纯图标圆钮后少了一次「文字标签」的自我说明，
   * 所以第一局给一次带字段的提示，之后靠图标记忆 —— 比常驻文字省地方。
   */
  private panelHint?: Phaser.GameObjects.Text;
  // 天劫 UI
  private tribulationTimerText!: Phaser.GameObjects.Text;
  private tribulationTimerBg!: Phaser.GameObjects.Rectangle;

  constructor() {
    super('UI');
  }

  create(): void {
    applyRenderScale(this);
    invalidateSafeAreaCache();
    // 场景实例会被复用（重开一局不是新建对象）：上一次运行留下的引用与计时必须归零，
    // 否则会拿到已销毁的 tween / GameObject，冷却也会带进新局。
    this.hpLowTween = null;
    this.lastHpDrawW = -1;
    this.lastXpDrawW = -1;
    this.lastBossDrawW = -1;
    this.lastBossBufW = -1;
    this.lastEnvoyDrawW = -1;
    this.lastEnvoyBufW = -1;
    this.bossRatio = 1; this.bossBuffer = 1;
    this.envoyRatio = 1; this.envoyBuffer = 1; this.envoyElement = null;
    this.hpRatio = 1; this.xpRatio = 0; this.xpFlowPhase = 0;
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

    const view = getSafeViewport(this.scale);
    const top = view.y;
    const right = view.x + view.width;

    // ===== 顶部血条 + 经验条 + 等级徽章（避开刘海）=====
    this.createHudBars();

    // ===== 右上：计时 + 击杀 =====
    // 计时 / 击杀：底色从纯黑换成宣纸后，原来的「纯白 28px + 冷灰 14px」
    // 在纸面上几乎看不见（白 on 米 ≈ 1.3:1）。改暖墨字 + 米色描边，
    // 压到山脊（Y≈0.25）时也有 3.5:1。
    this.timeText = this.add.text(right - 20, top + 12, '0:00', {
      fontFamily: 'Microsoft YaHei, sans-serif',
      fontSize: '28px',
      color: '#2b2418',
      fontStyle: 'bold',
      stroke: '#f5eedf',
      strokeThickness: 3,
    }).setOrigin(1, 0);

    this.killsText = this.add.text(right - 20, top + 50, '击杀 0', {
      fontFamily: 'Microsoft YaHei, sans-serif',
      fontSize: '14px',
      color: '#3b3428',
      stroke: '#f2ebdc',
      strokeThickness: 2,
    }).setOrigin(1, 0);

    this.coinText = this.add.text(right - 20, top + 74, `${COIN_NAME} 0`, {
      fontFamily: 'Microsoft YaHei, sans-serif',
      fontSize: '14px',
      color: '#8a6414',
      stroke: '#f2ebdc',
      strokeThickness: 2,
      fontStyle: 'bold',
    }).setOrigin(1, 0);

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

    // debuff 条目（血条下方，图标点 + 名称 + 时间条）
    this.debuffGroup = this.add.container(0, 0).setDepth(UI_DEPTH.GUIDE_2);
    this.debuffGroup.setVisible(false);

    // 属性按钮（右下角）
    this.createPanelButtons();

    // 磁场转动按钮（右侧正中，跟随相机）
    this.createMagneticButton();

    // 天劫倒计时（顶部中央，醒目）
    this.createTribulationTimer();

    // 神使血条（顶部中央，天劫时显示）
    this.createEnvoyBar();

    // 面板入口宫格的首次提示（只出现一次）
    this.createPanelHint();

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
   * 顶部 HUD：血条 + 经验条 + 等级徽章。
   *
   * 全部装进容器、坐标用局部值（容器左上 = 血条左上）：
   * resize 时只需移动容器，不必重算每个子对象位置，也不会漏掉新增的子元素。
   *
   * 宽度不写死：`this.barW` 由 {@link relayoutForViewport} 按视口算出，
   * 绘制与数值更新全部读它，避免"create 用一套尺寸、resize 后另一套"的漂移。
   */
  private createHudBars(): void {
    const view = getSafeViewport(this.scale);
    const barX = view.x + 18;
    const barY = view.y + 20;

    this.hpLabel = this.add.text(barX, barY - 9, '老雷', {
      fontFamily: 'Microsoft YaHei, sans-serif',
      fontSize: '13px',
      color: COLOR_STR.CYAN,
      fontStyle: 'bold',
    }).setOrigin(0, 0.5).setDepth(UI_DEPTH.GUIDE_2);
    this.hudBars = this.add.container(barX, barY).setDepth(UI_DEPTH.GUIDE);

    // 低血脉动光晕（压在条下面，仅 <30% 时呼吸）—— 烘焙纹理 + alpha 补间
    this.hpDangerGlow = this.add.image(-HP_GLOW_PAD, -HP_GLOW_PAD, this.bakeHpGlow(HUD_BAR_W))
      .setOrigin(0, 0);
    this.hpDangerGlow.setAlpha(0);
    this.hudBars.add(this.hpDangerGlow);

    // 血条框体 / 经验条槽底也都是烘焙纹理：它们是静态几何，
    // 留在 Graphics 里等于每帧替 322 条指令跑一次三角化。
    this.hpFrameImg = this.add.image(-HP_BAR_FRAME_PAD, -HP_BAR_FRAME_PAD,
      bakeHpBarFrame(this, { width: HUD_BAR_W, height: HUD_BAR_H })).setOrigin(0, 0);
    this.hpFillGfx = this.add.graphics();
    this.hpGlossGfx = this.add.graphics();
    this.hpBarText = this.add.text(HUD_BAR_W / 2, HUD_BAR_H / 2, '', {
      fontFamily: 'Microsoft YaHei, sans-serif',
      fontSize: '11px',
      color: COLOR_STR.WHITE,
      fontStyle: 'bold',
      stroke: '#0a0e1a',
      strokeThickness: 2,
    }).setOrigin(0.5);

    this.xpFrameImg = this.add.image(0, 0, this.bakeXpFrame(HUD_BAR_W)).setOrigin(0, 0);
    this.xpFillGfx = this.add.graphics();
    // 经验流光点：沿填充段前后往返，让「在涨经验」这件事有存在感
    this.xpFlowDot = this.add.circle(0, HUD_XP_Y + HUD_XP_H / 2, 2.2, COLORS.WHITE, 0.9);
    this.xpFlowDot.setVisible(false);

    this.hudBars.add([
      this.hpFrameImg, this.hpFillGfx, this.hpGlossGfx, this.hpBarText,
      this.xpFrameImg, this.xpFillGfx, this.xpFlowDot,
    ]);

    // 等级徽章（血条右侧）
    this.levelBadge = this.add.container(barX + HUD_BAR_W + 36, barY + HUD_BAR_H / 2)
      .setDepth(UI_DEPTH.GUIDE);
    this.levelBadgeBg = this.add.image(0, 0, this.bakeLevelBadge(54, 23))
      .setOrigin(0, 0);
    this.levelBadge.add(this.levelBadgeBg);
    this.levelText = this.add.text(0, -1, 'Lv.1', {
      fontFamily: 'Microsoft YaHei, sans-serif',
      fontSize: '13px',
      color: COLOR_STR.GOLD,
      fontStyle: 'bold',
      stroke: '#1a1a2e',
      strokeThickness: 2,
    }).setOrigin(0.5);
    this.levelBadge.add(this.levelText);
    this.paintLevelBadge(54, 23);

    // 竖屏「计时 / 击杀」胶囊（横屏隐藏在右上角用大字）
    this.infoChip = createStatChip(this, 0, 0, {
      width: PORTRAIT_CHIP_W,
      height: PORTRAIT_CHIP_H,
      depth: UI_DEPTH.GUIDE,
    });
    this.infoChip.setVisible(false);

    this.paintHudFrames();
    this.paintHpFill(1);
    this.paintXpFill(0);
  }

  /**
   * 重绘等级徽章（横屏 54×23 / 竖屏 34×20）。
   * 不用 `setScale` 缩放：文字会跟着放大缩小，13px 缩到 8px 就糊了。
   */
  private paintLevelBadge(w: number, h: number): void {
    this.levelBadgeBg.setTexture(this.bakeLevelBadge(w, h));
    this.levelBadgeBg.setPosition(-(w / 2 + 1), -(h / 2 + 2));
    this.levelText.setFontSize(w < 44 ? 10 : 13);
    this.levelText.setY(h < 22 ? -0.5 : -1);
  }

  /** 等级徽章底板烘焙（尺寸只有横屏 54×23 / 竖屏 34×20 两种，纹理命中缓存） */
  private bakeLevelBadge(w: number, h: number): string {
    return bakeShapes(this, `ui/hud/badge/${w}x${h}`, w + 2, h + 5, w / 2 + 1, h / 2 + 2.5, g => {
      const hw = w / 2;
      g.fillStyle(COLORS.BLACK, 0.42);
      g.fillRoundedRect(-hw, -h / 2 + 2, w, h, 6);
      g.fillStyle(COLORS.BG_DARK, 0.75);
      g.fillRoundedRect(-hw, -h / 2, w, h - 1, 6);
      g.fillStyle(COLORS.TEXT_GOLD, 0.1);
      g.fillRoundedRect(-hw, -h / 2, w, h * 0.46, { tl: 6, tr: 6, bl: 0, br: 0 });
      g.lineStyle(1.4, COLORS.TEXT_GOLD, 0.75);
      g.strokeRoundedRect(-hw + 0.5, -h / 2 + 0.5, w - 1, h - 2, 6);
    });
  }

  /** 低血光晕纹理：条体外扩 4px 的圆角光斑（宽度变了才需要重烘） */
  private bakeHpGlow(w: number): string {
    return bakeShapes(this, `ui/hud/hpglow/${w}`, w + HP_GLOW_PAD * 2, HUD_BAR_H + HP_GLOW_PAD * 2,
      HP_GLOW_PAD, HP_GLOW_PAD, g => {
        g.fillStyle(COLORS.DANGER, 0.55);
        g.fillRoundedRect(-4, -4, w + 8, HUD_BAR_H + 8, 9);
      });
  }

  /** 经验条空槽纹理（含凹槽内阴影与外沿墨线） */
  private bakeXpFrame(w: number): string {
    return bakeShapes(this, `ui/hud/xpframe/${w}`, w + 2, HUD_XP_Y + HUD_XP_H + 2, 0, 0, g => {
      // 槽底提亮到 0x1c2740 + 内描边：近黑槽底与 HUD 内轨只差 1.1:1，条一空整条就消失
      g.fillStyle(0x1c2740, 1);
      g.fillRoundedRect(0, HUD_XP_Y, w, HUD_XP_H, 4);
      g.fillStyle(COLORS.BLACK, 0.30);
      g.fillRoundedRect(1, HUD_XP_Y + 1, w - 2, HUD_XP_H * 0.5, { tl: 3, tr: 3, bl: 0, br: 0 });
      g.lineStyle(1, 0x2f4160, 0.55);
      g.strokeRoundedRect(1.5, HUD_XP_Y + 1.5, w - 3, HUD_XP_H - 3, 3);
      // 外沿墨线：HUD 压在宣纸底上，浅灰槽没有边界线会和纸面糊在一起
      g.lineStyle(1, 0x0d1420, 0.45);
      g.strokeRoundedRect(0.5, HUD_XP_Y + 0.5, w - 1, HUD_XP_H - 1, 3.5);
    });
  }

  /** 切换血条 / 经验条宽度（只有真的变了才重绘，resize 事件里不必每次重画） */
  private setBarWidth(hpW: number, xpWidth = hpW): void {
    const same = Math.abs(this.barW - hpW) < 0.5 && Math.abs(this.xpW - xpWidth) < 0.5;
    if (same) return;
    this.barW = hpW;
    this.xpW = xpWidth;
    this.lastHpDrawW = -1;
    this.lastXpDrawW = -1;
    this.hpDangerGlow.setTexture(this.bakeHpGlow(hpW));
    this.hpBarText.setPosition(hpW / 2, HUD_BAR_H / 2);
    this.paintHudFrames();
    this.paintHpFill(this.hpRatio);
    this.paintXpFill(this.xpRatio);
  }

  /** 重烘 HUD 静态框体 —— 配方在 ui/HpBar，竞技场共用同一份 */
  private paintHudFrames(): void {
    this.hpFrameImg.setTexture(bakeHpBarFrame(this, { width: this.barW, height: HUD_BAR_H }));
    this.xpFrameImg.setTexture(this.bakeXpFrame(this.xpW));
  }

  /** 重绘血条填充（低血三段压暗 + 顶部高光） */
  private paintHpFill(ratio: number): void {
    paintHpBarFill(this.hpFillGfx, this.hpGlossGfx, { width: this.barW, height: HUD_BAR_H }, ratio);
  }

  /** 重绘经验条填充 */
  private paintXpFill(ratio: number): void {
    const g = this.xpFillGfx;
    g.clear();
    const w = Math.round((this.xpW - 2) * ratio);
    const h = HUD_XP_H - 2;
    if (w < 2) return;
    g.fillStyle(COLORS.XP_FILL, 1);
    g.fillRoundedRect(1, HUD_XP_Y + 1, w, h, 3);
    g.fillStyle(COLORS.WHITE, 0.22);
    g.fillRoundedRect(1, HUD_XP_Y + 1, w, h * 0.45, { tl: 3, tr: 3, bl: 0, br: 0 });
  }

  /** 低血呼吸光晕：进入/退出只切换一次 tween，不做每帧判断重绘 */
  private setLowHpState(low: boolean): void {
    if (low) {
      if (this.hpLowTween) return;
      this.hpLowTween = this.tweens.add({
        targets: this.hpDangerGlow,
        alpha: { from: 0.12, to: 0.55 },
        duration: 620,
        yoyo: true,
        repeat: -1,
        ease: 'Sine.easeInOut',
      });
    } else if (this.hpLowTween) {
      this.hpLowTween.stop();
      this.hpLowTween = null;
      this.hpDangerGlow.setAlpha(0);
    }
  }

  // ===== debuff 条目 =====

  /** 创建单个 debuff 条目：底板 + 左端分类色点 + 名称 + 剩余秒数 + 底部时间条 */
  private createDebuffChip(name: string, color: number): DebuffChip {
    const container = this.add.container(0, 0);
    const label = this.add.text(16, 8, name, {
      fontFamily: 'Microsoft YaHei, sans-serif',
      fontSize: '12px',
      color: '#ffffff',
      fontStyle: 'bold',
      stroke: '#0a0e1a',
      strokeThickness: 2,
    }).setOrigin(0, 0.5);

    // 宽度：左内边距 + 名称 + 间隔 + 秒数栏（预留 24px，避免每秒变宽抖动）
    const width = Math.max(62, 16 + label.width + 6 + 24 + 6);
    const gfx = this.add.graphics();
    gfx.fillStyle(COLORS.BLACK, 0.45);
    gfx.fillRoundedRect(0, 0, width, 20, 9);
    gfx.fillStyle(color, 0.16);
    gfx.fillRoundedRect(0, 0, width, 20, 9);
    gfx.lineStyle(1.2, color, 0.8);
    gfx.strokeRoundedRect(0.6, 0.6, width - 1.2, 18.8, 9);
    // 分类色点
    gfx.fillStyle(color, 1);
    gfx.fillCircle(9, 8, 3.4);
    gfx.fillStyle(COLORS.WHITE, 0.35);
    gfx.fillCircle(8, 7, 1.2);

    const num = this.add.text(width - 7, 8, '', {
      fontFamily: 'Microsoft YaHei, sans-serif',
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
      g.fillStyle(COLORS.BLACK, 0.5);
      g.fillRoundedRect(5, 15, bw, 3, 1.5);
      if (ratio > 0) {
        g.fillStyle(chip.color, 0.95);
        g.fillRoundedRect(5, 15, Math.max(1.5, bw * ratio), 3, 1.5);
      }

      const secs = Math.max(1, Math.ceil(d.time));
      if (chip.lastNum !== secs) {
        chip.num.setText(`${secs}s`);
        chip.lastNum = secs;
      }
      chip.container.setPosition(x, row * 23);
      x += chip.width + 6;
    }

    for (const [name, chip] of this.debuffChips) {
      if (!seen.has(name)) {
        chip.container.destroy(true);
        this.debuffChips.delete(name);
      }
    }
    this.debuffGroup.setVisible(list.length > 0);
  }

  /**
   * 绘制磁场按钮外观（以按钮中心为原点，坐标相对中心），
   * 这样按钮只需移动 container 即可完成 resize 重排，无需重绘。
   */
  private drawMagneticButtonGfx(gfx: Phaser.GameObjects.Graphics, color: number, scale: number): void {
    gfx.clear();
    // 外圈光晕
    gfx.fillStyle(color, 0.15);
    gfx.fillCircle(0, 0, 35 * scale);
    // 按钮主体
    gfx.fillStyle(color, 0.8);
    gfx.fillCircle(0, 0, 28 * scale);
    // 高光
    gfx.fillStyle(COLORS.WHITE, 0.25);
    gfx.fillCircle(-8 * scale, -8 * scale, 12 * scale);
    // 边框
    gfx.lineStyle(3, COLORS.WHITE, 0.6);
    gfx.strokeCircle(0, 0, 28 * scale);
    // 内圈装饰
    gfx.lineStyle(1, COLORS.WHITE, 0.3);
    gfx.strokeCircle(0, 0, 22 * scale);
  }

  /** 创建氪命爆种按钮（右侧正中，仿真按钮样式 + 冷却扇形） */
  private createMagneticButton(): void {
    const view = getSafeViewport(this.scale);
    const btnX = view.x + view.width - 55;
    const btnY = view.y + view.height / 2;

    // 仿真按钮：圆形渐变+高光+边框（相对中心绘制，便于 resize 重排）
    this.magneticBtnGfx = this.add.graphics();
    this.drawMagneticButtonGfx(this.magneticBtnGfx, COLORS.DANGER, 1);

    // 闪电图标替代「氪命爆种」四字（圆形内塞四字太挤，图标更快识别）
    this.magneticIcon = this.add.image(0, -8, iconTexture(this, 'bolt'))
      .setDisplaySize(24, 24)
      .setTint(COLORS.WHITE);

    this.magneticBtnText = this.add.text(0, 13, '爆种', {
      fontFamily: 'Microsoft YaHei, sans-serif',
      fontSize: '11px',
      color: '#ffffff',
      fontStyle: 'bold',
      align: 'center',
      // 显式给 2px 描边：create() 末尾的统一描边只处理 <2 的文字，
      // 否则 11px 字被套 3px 描边会糊成一团
      stroke: '#1a1a2e',
      strokeThickness: 2,
    }).setOrigin(0.5);

    // 冷却扇形遮罩 + 进度环（压在按钮之上、命中区之下）
    this.magneticCdGfx = this.add.graphics();

    const hitArea = this.add.rectangle(0, 0, 70, 70, COLORS.BLACK, 0)
      .setInteractive({ useHandCursor: true });

    this.magneticBtn = this.add.container(btnX, btnY, [
      // 顺序：底 → 冷却遮罩 → 图标 → 文字 → 命中区
      // 遮罩只压暗底盘，闪电与剩余秒数保持可读
      this.magneticBtnGfx, this.magneticCdGfx, this.magneticIcon, this.magneticBtnText, hitArea,
    ]);
    this.magneticBtn.setDepth(UI_DEPTH.WIDGET);

    hitArea.on('pointerdown', () => {
      if (this.magneticCooldown > 0) {
        // 提示挂在容器内（原实现用绝对坐标 -80,0，实际飘在屏幕左上角外）
        const tip = this.add.text(0, -52, `经脉尚未平复 · 还需 ${Math.ceil(this.magneticCooldown)} 秒`, {
          fontFamily: 'Microsoft YaHei, sans-serif',
          fontSize: '13px',
          color: '#ff8a80',
          fontStyle: 'bold',
          backgroundColor: '#0a0e1a',
          padding: { x: 8, y: 4 },
        }).setOrigin(0.5).setAlpha(0);
        this.magneticBtn.add(tip);
        this.tweens.add({
          targets: tip, alpha: 1, duration: 160, yoyo: true, hold: 900,
          onComplete: () => tip.destroy(),
        });
        return;
      }
      // 发出意图事件：扣血、开启爆发、播台词均由 GameScene 处理
      // 注意需转发到 GameScene 的事件总线，UIScene 与 GameScene 的 events 相互独立
      const gameScene = this.scene.get('Game');
      // 必须确认 Game 场景仍在运行：否则会向已关闭的场景发事件，
      // 其残留监听器会在死场景上执行并抛错。
      if (!gameScene || !gameScene.scene.isActive()) return;
      gameScene.events.emit('magnetic-burst');
      this.magneticActive = true;
      this.magneticActiveTimer = MAGNETIC_BURST_DURATION;
      this.magneticCooldown = MAGNETIC_BURST_COOLDOWN;
      // 按钮变金色
      this.drawMagneticButtonGfx(this.magneticBtnGfx, COLORS.TEXT_GOLD, 1.15);
      this.magneticBtnText.setText('爆发中');
      this.magneticBtnText.setPosition(0, 13);
      this.magneticIcon.setTint(COLORS.TEXT_GOLD);
      // 立即画出满量程冷却环，避免点了之后 100ms 内没有任何反馈
      this.drawMagneticCooldown();
      this.magneticCdTimer = 0.1;
    });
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
    const start = -Math.PI / 2;
    const end = start + Math.PI * 2 * remain;
    // 剩余时间扇形（顺时针收缩，像表盘在倒走）
    if (remain > 0.005) {
      g.fillStyle(0x000000, 0.58);
      g.slice(0, 0, 29, start, end, false);
      g.fillPath();
    }
    // 快好时进度环转成金色，给「马上能用」的正反馈
    const ringColor = remain < 0.25 ? COLORS.TEXT_GOLD : COLORS.WHITE;
    if (remain < 0.999) {
      g.lineStyle(2.5, ringColor, 0.8);
      g.beginPath();
      g.arc(0, 0, 31.5, end, start + Math.PI * 2, false);
      g.strokePath();
    }
  }

  /** 将磁场按钮恢复为默认（冷却结束） */
  private resetMagneticButtonAppearance(): void {
    this.drawMagneticButtonGfx(this.magneticBtnGfx, COLORS.DANGER, 1);
    this.magneticBtnText.setText('爆种');
    this.magneticBtnText.setPosition(0, 13);
    this.magneticIcon.setTint(COLORS.WHITE);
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
    // 纯图标圆钮：四个 46×46 收成 102×102 的宫格。
    // 原先是 4 个 30 高的带字长条横排（合计 350 宽），在 390 宽的竖屏上
    // 左端会压到摇杆，右端还要给五行小字让位 —— 底边整条被占满。
    const opts = { width: PANEL_BTN, round: true as const };
    const damageBtn = createIconButton(this, 0, 0, {
      // 统计固定用紫色：其余三颗（灵宝红 / 法宝金 / 属性青）都是暖或中性色，
      // 紫色与它们区分度最高，也不会和任何五行元素色撞。
      ...opts, icon: 'chart', color: COLORS.MAGNETIC,
      onClick: () => this.showDamagePanel(),
    });
    const spiritBtn = createIconButton(this, 0, 0, {
      ...opts, icon: 'spirit', color: COLORS.DANGER,
      onClick: () => this.showSpiritTreasurePanel(),
    });
    const treasureBtn = createIconButton(this, 0, 0, {
      ...opts, icon: 'treasure', color: COLORS.TEXT_GOLD,
      onClick: () => this.showTreasurePanel(),
    });
    const statsBtn = createIconButton(this, 0, 0, {
      ...opts, icon: 'stats', color: COLORS.PLAYER,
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
  private showStatsPanel(): void {
    // 已开则关（按钮即开关）
    if (this.statsFrame) { this.statsFrame.close(); return; }

    const game = this.scene.get('Game') as any;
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
    // 后者只有升级卡那一条来源，法宝（镇岳神石 40%）与坚震甲胄进化的护盾加成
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
     * 磁场转动（×4）是临时增益，不计入面板。
     */
    const basicAtk = Math.round(basicAttackDamageOf(
      stats, level, player ? player.treasureBasicAttackDamageMul : 1,
    ));

    const chips = [
      { label: '生命', value: `${curHp}/${maxHp}`, color: COLORS.HP_FILL },
      { label: '护盾', value: shieldParts.length ? shieldParts.join(' ') : '—', color: COLORS.ELEMENT_EARTH },
      { label: '防御', value: String(defense), color: 0x90a4ae },
      // 背水一战（残血固定基础伤害）算进这一格：它每次都加在最终伤害上，
      // 只显示裸 stats.damage 会让玩家以为残血时那张卡没生效。
      {
        label: '伤害',
        value: String(Math.round(stats.damage + (stats.desperateDamage ?? 0))),
        color: COLORS.LIGHTNING,
      },
      { label: '普攻伤害', value: String(basicAtk), color: COLORS.LIGHTNING },
      {
        label: '攻速',
        // 含法宝的普攻攻速（造化玉碟）：面板与 `Player` 的实际开火间隔同源
        value: `${(stats.attackSpeed * (player ? player.treasureBasicAttackSpeedMul : 1)).toFixed(1)}/s`,
        color: COLORS.LIGHTNING,
      },
      { label: '暴击率', value: `${Math.round((stats.critChance ?? 0) * 100)}%`, color: COLORS.LIGHTNING },
      { label: '移速', value: String(moveSpeed), color: COLORS.PLAYER },
      { label: '生命回复', value: `${hpRegen}/s`, color: COLORS.GREEN },
      { label: '五行减伤', value: `${elemReduce}%`, color: COLORS.MAGNETIC },
      { label: '状态抗性', value: `${statusResist}%`, color: COLORS.INFO },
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
    const CHIP_H = short ? 38 : (chipCompact ? 34 : 44);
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
    const chipValueDy = chipDense ? 15 : 20;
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
      color: COLORS.PLAYER,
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
      paintCell(cx, cy, CHIP_H, c.color);
    });

    // 第 12 格：五行相克（金→木→土→水→火，相克 ×2）
    const guideIdx = chips.length;
    const gcx = startX + (guideIdx % chipCols) * (cellW + GAP);
    const gcy = chipTop + Math.floor(guideIdx / chipCols) * (CHIP_H + GAP);
    paintCell(gcx, gcy, CHIP_H, COLORS.MAGNETIC);
    content.add(chipsG);

    chips.forEach((c, i) => {
      const cx = startX + (i % chipCols) * (cellW + GAP);
      const cy = chipTop + Math.floor(i / chipCols) * (CHIP_H + GAP);
      content.add(this.add.text(cx + 10, cy + chipLabelDy, c.label, {
        fontFamily: 'Microsoft YaHei, sans-serif',
        fontSize: '10px',
        color: '#78909c',
      }));
      content.add(this.add.text(cx + 10, cy + chipValueDy, c.value, {
        fontFamily: 'Microsoft YaHei, sans-serif',
        fontSize: chipValueFont,
        color: colorToStr(c.color),
        fontStyle: 'bold',
      }));
    });

    // 五行相克：五个小珠按相克顺序排一行，读一次就记住谁克谁
    content.add(this.add.text(gcx + 10, gcy + chipLabelDy, '五行相克 ×2', {
      fontFamily: 'Microsoft YaHei, sans-serif',
      fontSize: '10px',
      color: '#9fa8da',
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
          orbG.lineStyle(1.2, 0xc5cae9, 0.45);
          orbG.beginPath();
          orbG.moveTo(ox + R + 2, oy);
          orbG.lineTo(ox + step - R - 2, oy);
          orbG.strokePath();
        }
        content.add(this.add.text(ox, oy, ch, {
          fontFamily: 'Microsoft YaHei, sans-serif',
          fontSize: '10px',
          color: colorToStr(col),
          fontStyle: 'bold',
        }).setOrigin(0.5));
      });
      content.add(orbG);
    }

    // ===== 分隔线 =====
    const divY = chipTop + chipRows * (CHIP_H + GAP) + DIV / 2;
    const divG = this.add.graphics();
    divG.lineStyle(1, COLORS.PLAYER, 0.16);
    divG.beginPath();
    divG.moveTo(startX, divY);
    divG.lineTo(hw - padX, divY);
    divG.strokePath();
    content.add(divG);

    // ===== 五行法术：两行式卡片 =====
    let cursor = divY + DIV / 2 + 4;
    content.add(this.add.text(startX, cursor, '五行法术', {
      fontFamily: 'Microsoft YaHei, sans-serif',
      fontSize: '13px',
      color: colorToStr(COLORS.TEXT_CYAN),
      fontStyle: 'bold',
    }));
    cursor += SECTION;

    const cardW = (frame.width - padX * 2 - GAP * (spellCols - 1)) / spellCols;
    const bottomLimit = hh - BOTTOM;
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
        fontFamily: 'Microsoft YaHei, sans-serif', fontSize: '12px', color: '#546e7a',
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
        const dmgLabel = dmg === null
          // 治疗量会随叠加反复乘 1.1 / 1.3，还要吃法宝的木行加成：走同一函数并格式化
          ? (sp.damageKind === 'heal' ? `治疗 ${fmtNum(getSpellHeal(sp, stats))}` : '护盾')
          : `伤害 ${Math.round(dmg)}`;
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
          content.add(this.add.image(x + 10, y + CARD_H / 2, glyphTexture(this, toGlyphKind(sp.element)))
            .setDisplaySize(11, 11).setTint(ec));
          // 压缩档里「伤害 23」这四个字太占宽：只留数字，含义交给颜色与详情弹窗
          const dmgShort = dmg === null
            ? (sp.damageKind === 'heal' ? `治${fmtNum(getSpellHeal(sp, stats))}` : '盾')
            : `${Math.round(dmg)}`;
          const tail = `${lvLabel} · ${dmgShort}`;
          const tailW = Math.min(cardW * 0.5, estWidth(tail, 10) + 4);
          content.add(this.add.text(x + cardW - 6, y + CARD_H / 2, tail, {
            fontFamily: 'Microsoft YaHei, sans-serif',
            fontSize: '10px',
            color: brightenHex(ec, 0.55),
          }).setOrigin(1, 0.5));
          content.add(this.add.text(x + 18, y + CARD_H / 2,
            ellipsize(fullName, 11, cardW - 24 - tailW), {
              fontFamily: 'Microsoft YaHei, sans-serif',
              fontSize: '11px',
              color: '#e8eef5',
            }).setOrigin(0, 0.5));
        } else {
          content.add(this.add.image(x + 12, y + CARD_H / 2, glyphTexture(this, toGlyphKind(sp.element)))
            .setDisplaySize(13, 13).setTint(ec));

          // 三要素分三级视觉重量，和上方数值格同一套读法：
          //   名称 11px 亮白独占一行（不再被等级挤掉）+ 等级 10px 灰（挂件）+ 数值 12px 粗亮色（主信息）
          // 4 列窄卡时若把等级塞进第一行右侧，5 字法术名会被截成「青木…」，所以等级下移到第二行行首。
          content.add(this.add.text(x + 24, y + 5, ellipsize(fullName, 11, cardW - 32), {
            fontFamily: 'Microsoft YaHei, sans-serif',
            fontSize: '11px',
            color: '#e8eef5',
          }));
          const lvW = estWidth(lvLabel, 10);
          content.add(this.add.text(x + 24, y + 19, lvLabel, {
            fontFamily: 'Microsoft YaHei, sans-serif',
            fontSize: '10px',
            color: '#8fa6b8',
          }));
          const dmgFs = estWidth(dmgLabel, 12) + lvW + 30 > cardW ? 11 : 12;
          content.add(this.add.text(x + 24 + lvW + 6, y + (dmgFs === 12 ? 17 : 18), dmgLabel, {
            fontFamily: 'Microsoft YaHei, sans-serif',
            fontSize: `${dmgFs}px`,
            color: brightenHex(ec, 0.5),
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
      color: COLORS.LIGHTNING,
      material: 'stele',
      steleColor: COLORS.PURPLE,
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
    }
    if (sp.damageKind === 'heal') parts.push(`治疗 ${fmtNum(getSpellHeal(sp, stats))}`);
    // 罡气反震：额外那一段 = 已损失生命 × 该系数（含法宝伤害加成），
    // 与焚血符同理 —— 它随当前血量浮动，面板只能写系数、不能写死数字。
    if (sp.type === 'counter') {
      const lostMul = COUNTER_PALM.lostHpRatio
        * getTreasureSpellBonus(stats.equippedTreasures, 'metal').damageMul;
      parts.push(`+ 已损生命 ×${fmtNum(lostMul)}`);
    }
    if (sp.range) parts.push(`范围 ${fmtNum(sp.range)}`);
    // 回旋炎波的反弹次数随叠加层数增长：与 planSpell 取同一个函数，面板不会写成固定的 3 次
    if (sp.type === 'bounce') parts.push(`反弹 ${bounceCountFor(sp, stats)} 次`);
    // 千机飞刃同理：枚数 = 基础枚数 + 层数 − 1
    if (sp.type === 'volley') parts.push(`飞刃 ${volleyCountFor(sp, stats)} 枚`);
    // 沧溟引潮的净化间隔随层数缩短：面板必须写实时值，否则弹窗永远是「3.3 秒」
    if (sp.type === 'pullField') parts.push(`净化 ${fmtNum(pullDispelIntervalFor(sp, stats))} 秒/次`);
    if (sp.interval) parts.push(`间隔 ${fmtNum(getSpellInterval(sp, stats))} 秒`);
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
      fontFamily: 'Microsoft YaHei, sans-serif',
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
    g.fillRoundedRect(-boxW / 2 + 2, -boxH / 2 + 4, boxW, boxH, 10);
    g.fillGradientStyle(0x1b2740, 0x1b2740, 0x0b111c, 0x0b111c, 0.99, 0.99, 0.99, 0.99);
    g.fillRoundedRect(-boxW / 2, -boxH / 2, boxW, boxH, 10);
    g.lineStyle(2, color, 0.85);
    g.strokeRoundedRect(-boxW / 2, -boxH / 2, boxW, boxH, 10);
    // 顶部色条
    g.fillStyle(color, 0.16);
    g.fillRoundedRect(-boxW / 2, -boxH / 2, boxW, 26, 10);
    c.add(g);

    c.add(this.add.text(-boxW / 2 + 24, -boxH / 2 + 7, title, {
      fontFamily: 'Microsoft YaHei, sans-serif',
      fontSize: '15px',
      color: colorToStr(color),
      fontStyle: 'bold',
    }));
    body.setPosition(-boxW / 2 + 24, -boxH / 2 + 38);
    c.add(body);
    c.add(this.add.text(0, boxH / 2 - 15, '点击关闭', {
      fontFamily: 'Microsoft YaHei, sans-serif',
      fontSize: '10px',
      color: '#546e7a',
    }).setOrigin(0.5));

    frame.content.add(c);
  }

  /** 法宝面板：选中 → 交换模式（框体走 PanelFrame） */
  private showTreasurePanel(): void {
    // 已开则关（按钮即开关）
    if (this.treasureFrame) { this.treasureFrame.close(); return; }

    const game = this.scene.get('Game') as any;
    const stats = game?.stats;
    if (!stats) return;

    // 先按栏位排布算出需要多高，避免背包只有几件时下方留出大片空白
    const frameW = Math.min(580, viewW(this) - 56);
    const bagCount = (stats.treasures as any[]).length;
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
      color: COLORS.TEXT_GOLD,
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
      fontFamily: 'Microsoft YaHei, sans-serif',
      fontSize: '13px',
      color: colorToStr(COLORS.TEXT_GOLD),
      fontStyle: 'bold',
    }));
    // 业值常驻在这一行右端：熔铸的产物要有地方"落账"，
    // 放段标行而不是新开一行，面板高度一分不涨。
    this.treasureSlots.push(this.add.text(hw - 22, top, `业值 ${stats.karma ?? 0}`, {
      fontFamily: 'Microsoft YaHei, sans-serif',
      fontSize: '13px',
      color: '#ffd54f',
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
        fontFamily: 'Microsoft YaHei, sans-serif',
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
      fontFamily: 'Microsoft YaHei, sans-serif',
      fontSize: '13px',
      color: colorToStr(COLORS.TEXT_CYAN),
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
        bg.fillStyle(COLORS.BLACK, 0.4);
        bg.fillRoundedRect(bx - bw / 2 + 1, by - bh / 2 + 2, bw, bh, 7);
        bg.fillStyle(COLORS.DANGER, hover ? 0.9 : 0.62);
        bg.fillRoundedRect(bx - bw / 2, by - bh / 2, bw, bh, 7);
        bg.lineStyle(1, COLORS.TEXT_GOLD, hover ? 0.9 : 0.5);
        bg.strokeRoundedRect(bx - bw / 2, by - bh / 2, bw, bh, 7);
      };
      paintBulk(false);
      this.treasureSlots.push(bg);
      this.treasureSlots.push(this.add.text(bx, by, `一键熔铸凡品 ×${mortalInBag}`, {
        fontFamily: 'Microsoft YaHei, sans-serif',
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
          fontFamily: 'Microsoft YaHei, sans-serif',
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
    const stats = (this.scene.get('Game') as any)?.stats;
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
    const stats = (this.scene.get('Game') as any)?.stats;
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
      fontFamily: 'Microsoft YaHei, sans-serif',
      fontSize: '13px',
      color: '#ffffff',
      fontStyle: 'bold',
    }).setOrigin(0.5));
    this.treasureSlots.push(this.add.text(bx, by + 8, `得 ${gain} 业`, {
      fontFamily: 'Microsoft YaHei, sans-serif',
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
    const stats = (this.scene.get('Game') as any)?.stats;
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
      fontFamily: 'Microsoft YaHei, sans-serif',
      fontSize: '13px',
      color: '#f0d49a',
      fontStyle: 'bold',
    }).setOrigin(0.5));
    this.treasureSlots.push(this.add.text(bx, by + 8, '手动', {
      fontFamily: 'Microsoft YaHei, sans-serif',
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

    const hw = frame.halfW;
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
    const accent = t ? GRADE_COLORS[t.grade as keyof typeof GRADE_COLORS] : COLORS.HP_BG;
    paintCinePlate(g, -blockW / 2, cy - blockH / 2, blockW, blockH, {
      color: accent, cut: 8, bar: !!t,
    });
    this.treasureSlots.push(g);

    if (!t) {
      this.treasureSlots.push(this.add.text(0, cy, '点击任意法宝查看详情', {
        fontFamily: 'Microsoft YaHei, sans-serif',
        fontSize: '12px',
        color: '#546e7a',
      }).setOrigin(0.5));
      return;
    }

    const left = -blockW / 2 + 14;
    const gradeName = GRADE_NAMES[t.grade as keyof typeof GRADE_NAMES];
    const elemName = ELEMENT_NAMES[(t.element ?? 'none') as Element] ?? '无';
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
      fontFamily: 'Microsoft YaHei, sans-serif',
      fontSize: '15px',
      color: colorToStr(accent),
      fontStyle: 'bold',
    }));
    // 右侧状态行：平时报品级 / 五行 / 所在处，刚熔铸过就顶一条金色结果（点下一个栏位即清）
    // 窄屏 + 双按钮时右侧被按钮占满，放不下就整段不画，避免压到法宝名上
    const statusX = blockW / 2 - 12 - meltReserve;
    const estNameW = t.name.length * 15 + 8;
    if (statusX - left > estNameW + 56) {
      this.treasureSlots.push(this.add.text(
        statusX, cy - blockH / 2 + 12,
        this.treasureMeltMsg ?? `${gradeName} · ${elemName}行${showMelt ? '' : (isEquipped ? ' · 已装备' : ' · 背包中')}`, {
          fontFamily: 'Microsoft YaHei, sans-serif',
          fontSize: '11px',
          color: this.treasureMeltMsg ? '#ffd54f' : '#90a4ae',
        }).setOrigin(1, 0));
    }

    // 描述：11px 字宽，每行可容纳 (宽度-20)/11 个全角字；
    // 右侧要让出熔铸按钮那一列，否则长描述会从按钮底下穿过去
    const charsPerLine = Math.max(8,
      Math.floor((blockW - 28 - meltReserve) / 11));
    this.treasureSlots.push(this.add.text(left, cy - blockH / 2 + 32,
      wrapByChars(t.desc ?? '', charsPerLine).replace(/\n$/, ''), {
        fontFamily: 'Microsoft YaHei, sans-serif',
        fontSize: '11px',
        color: '#cfd8dc',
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
      // **不要 setTint**：图标主色就是品阶色，再染一遍会把渐变与高光压平成一块色板。
      const iconSize = Math.max(18, size * 0.5);
      const icon = this.add.image(0, -size * 0.13,
        treasureIconTexture(this, treasure.id as string))
        .setDisplaySize(iconSize, iconSize);
      c.add(icon);

      c.add(this.add.text(0, size * 0.19, treasure.name.slice(0, 4), {
        fontFamily: 'Microsoft YaHei, sans-serif',
        fontSize: size >= 56 ? '11px' : '10px',
        color: '#e8eef5',
        fontStyle: 'bold',
      }).setOrigin(0.5));

      if (size >= 52) {
        c.add(this.add.text(0, size * 0.36, GRADE_NAMES[treasure.grade as keyof typeof GRADE_NAMES], {
          fontFamily: 'Microsoft YaHei, sans-serif',
          fontSize: '9px',
          color: colorToStr(gradeColor),
        }).setOrigin(0.5));
      }
    } else {
      c.add(this.add.text(0, 0, '空', {
        fontFamily: 'Microsoft YaHei, sans-serif',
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
    const gradeName = GRADE_NAMES[treasure.grade as keyof typeof GRADE_NAMES];
    this.showPanelPopup(frame, `${treasure.name} · ${gradeName}`, treasure.desc, gc);
  }

  /** 关闭法宝面板 */
  private closeTreasurePanel(): void {
    this.treasureFrame?.close();
  }

  /**
   * 手动合成页：单独一页，从法宝栏（关闭自动合成后）点击法宝进入。
   * 上方列已有法宝（按 id 归并显示拥有数量），点击后下方展示它作为材料的
   * 后续合成路线、每条材料的「已有 / 需要」与可继续合成的下游产物；
   * 材料齐全时点「合成」直接消耗材料并把产物放入空装备栏（无空位则进背包）。
   */
  private showSynthesisPanel(initialId?: string): void {
    if (this.synthesisFrame) { this.synthesisFrame.close(); return; }
    const game = this.scene.get('Game') as any;
    const stats = game?.stats;
    if (!stats) return;
    this.synthesisMsg = null;
    this.synthesisSlots = [];

    const frame = new PanelFrame(this, {
      title: '法宝 · 手动合成',
      subtitle: '点击已有法宝查看后续合成 · 材料齐全后点击「合成」',
      color: COLORS.TEXT_GOLD,
      material: 'stele',
      width: Math.min(600, viewW(this) - 40),
      height: Math.min(580, viewH(this) - 40),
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
        const g = this.scene.get('Game') as any;
        if (g?.stats && !g.gameOver) this.showTreasurePanel();
      },
    });
    this.synthesisFrame = frame;
    this.synthesisSelectedId = initialId ?? null;
    this.renderSynthesisPage(stats);
  }

  /** 渲染手动合成页（选择变化 / 合成成功后整体重绘） */
  private renderSynthesisPage(stats: any): void {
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

    const hw = frame.halfW;
    const hh = frame.halfH;
    const areaW = frame.width - 40;
    const left = -areaW / 2;
    const right = areaW / 2;
    const top = -hh + 68;
    const bottom = hh - 24;

    // 凡品不参与任何合成配方，手动合成页不展示
    const equipped = (stats.equippedTreasures as any[]).filter((t: any) => t && t.grade !== 'mortal');
    const bag = (stats.treasures as any[]).filter((t: any) => t && t.grade !== 'mortal');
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

    add(this.add.text(left, top, `【已有法宝】${all.length} 件 · 点击查看后续合成`, {
      fontFamily: 'Microsoft YaHei, sans-serif',
      fontSize: '12px',
      color: colorToStr(COLORS.TEXT_GOLD),
      fontStyle: 'bold',
    }).setOrigin(0, 0));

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
        bar: false,
      });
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
        fontFamily: 'Microsoft YaHei, sans-serif',
        fontSize: slotSize >= 46 ? '9px' : '8px',
        color: id === selId ? '#ffffff' : '#cfd8dc',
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
        fontFamily: 'Microsoft YaHei, sans-serif', fontSize: '10px', color: '#9b9b94',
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
        fontFamily: 'Microsoft YaHei, sans-serif', fontSize: '12px', color: '#78909c',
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
      fontFamily: 'Microsoft YaHei, sans-serif', fontSize: '15px', color: colorToStr(selColor), fontStyle: 'bold',
    }));
    addScroll(this.add.text(left + 2 + Math.max(70, selT.name.length * 15 + 10), y + 6,
      `${GRADE_NAMES[selT.grade as keyof typeof GRADE_NAMES] ?? ''}`, {
        fontFamily: 'Microsoft YaHei, sans-serif', fontSize: '11px', color: colorToStr(selColor),
      }));
    addScroll(this.add.text(right, y + 5, `持有 ×${selEntry.count}`, {
      fontFamily: 'Microsoft YaHei, sans-serif', fontSize: '11px', color: '#f0d49a',
    }).setOrigin(1, 0));
    addScroll(this.add.text(left + 2, y + 24, descWrapped, {
      fontFamily: 'Microsoft YaHei, sans-serif', fontSize: '11px', color: '#9fa8a8', lineSpacing: 4,
    }));
    y += 24 + descH + 8;

    // 原配方在上、聚灵佩替代路线在下；替代路线只有「2 个同门 + 有聚灵佩」时才进这个列表，
    // 且按当前选中的法宝优先，所以面板上最多多出一条，不会把五个方向一次性摊开
    const recipes = [...RECIPES, ...pendantSubstituteRecipes(all, selId)]
      .filter(r => r.materials.some(m => m.id === selId));
    addScroll(this.add.text(left + 2, y, '后 续 合 成', {
      fontFamily: 'Microsoft YaHei, sans-serif', fontSize: '12px', color: colorToStr(COLORS.TEXT_GOLD), fontStyle: 'bold',
    }));
    if (this.synthesisMsg) {
      addScroll(this.add.text(right, y + 1, this.synthesisMsg, {
        fontFamily: 'Microsoft YaHei, sans-serif', fontSize: '11px', color: '#ffd54f', fontStyle: 'bold',
      }).setOrigin(1, 0));
    }
    y += 20;
    if (recipes.length === 0) {
      addScroll(this.add.text(left + 2, y + 4, '这件法宝暂无可继续合成的配方', {
        fontFamily: 'Microsoft YaHei, sans-serif', fontSize: '11px', color: '#78909c',
      }));
      finishPage(y + 24);
      return;
    }

    const doSynth = (r: Recipe): void => {
      if (!r.materials.every(m => countOf(m.id) >= m.count)) return;
      executeSynthesis(stats.equippedTreasures, stats.treasures, r);
      stats.treasures = (stats.treasures as any[]).filter(t => t !== null);
      const product = TREASURE_POOL.find(t => t.id === r.resultId);
      if (product) {
        const emptyIdx = (stats.equippedTreasures as any[]).findIndex(t => t === null);
        if (emptyIdx >= 0) (stats.equippedTreasures as any[])[emptyIdx] = { ...product };
        else (stats.treasures as any[]).push({ ...product });
      }
      this.synthesisMsg = `合成成功：${r.resultName}`;
      this.synthesisSelectedId = r.resultId;
      try { (this.scene.get('Game') as any)?.applyTreasurePassiveStats?.(); } catch { /* 恢复后每帧还会重算 */ }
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
        fontFamily: 'Microsoft YaHei, sans-serif', fontSize: '13px', color: colorToStr(pColor), fontStyle: 'bold',
      }));
      // 替代路线直接在成色标签后挂「聚灵佩替代」，避免和「3 个同门」的老路线混淆
      const prodTag = prod
        ? `${GRADE_NAMES[prod.grade as keyof typeof GRADE_NAMES] ?? ''}${prod.element !== 'none' ? ' · ' + (ELEMENT_NAMES[prod.element as Element] ?? '') + '行' : ''}${subBase ? ' · 聚灵佩替代' : ''}`
        : '';
      if (prodTag) {
        addScroll(this.add.text(titleT.x + titleT.width + 8, y + 8, prodTag, {
          fontFamily: 'Microsoft YaHei, sans-serif', fontSize: '10px', color: '#90a4ae',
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
        fontFamily: 'Microsoft YaHei, sans-serif', fontSize: can ? '11px' : '9px',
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
          fontFamily: 'Microsoft YaHei, sans-serif', fontSize: '10.5px',
          color: ch.ok ? '#8fd694' : '#e57373',
        }));
      }
      if (subBase) {
        addScroll(this.add.text(left + 12, y + 26 + matLines * 15,
          `可用 1 个聚灵佩顶替 1 个${subBase.name}（仅手动合成）`, {
            fontFamily: 'Microsoft YaHei, sans-serif', fontSize: '9.5px', color: '#c9a86a',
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
            fontFamily: 'Microsoft YaHei, sans-serif', fontSize: '10px', color: '#8a8f8a',
          }));
      }
      y += cardH + 8;
    }
    finishPage(y);

  }

  /** 先天灵宝面板题不再用绝对坐标） */
  private showSpiritTreasurePanel(): void {
    if (this.spiritFrame) { this.spiritFrame.close(); return; }

    const game = this.scene.get('Game') as any;
    const stats = game?.stats;
    if (!stats) return;

    const ids = (stats.spiritTreasures ?? []) as string[];
    const wrapW0 = Math.min(520, viewW(this) - 40) - 44 - 82; // 与 PanelFrame 同口径的先验宽度
    const items = ids
      .map(id => SPIRIT_TREASURE_POOL.find((s2: any) => s2.id === id))
      .filter((t): t is NonNullable<typeof t> => !!t);

    // 行高先量后排：**不要用 Phaser 的 wordWrap** —— 它按空格断行，中文长句
    // （比如缚苍龙那句 26 个字没有一个空格）在窄屏上根本不折行，会直接横穿出卡片右缘，
    // 跟下一行字叠在一起。这里统一走 wrapByChars（按全角字宽估算每行字数），
    // 先折行量出真实高度，再反推面板高度，短描述的行不会被撑高、长描述也不会压边。
    const descFont = items.length > 4 ? 11 : 12;
    const nameFont = items.length > 4 ? 15 : 16;

    // 面板高度：标题带 70 + 每行 (名称 18 + 间距 6 + 描述 + 上下内边距 20) + 行距 + 底部提示 30
    const probe = this.add.text(0, 0, '', {
      fontFamily: 'Microsoft YaHei, sans-serif', fontSize: `${descFont}px`, lineSpacing: 5,
    }).setVisible(false);
    /**
     * 按真实像素宽折行：wrapByChars 按「全角 1 / 半角 0.5」估宽，数字与 % 这类
     * 半角字符实际比 0.5em 宽，估出来刚好卡在边界时会长出卡片右缘。
     * 用离屏 probe 量一遍，超宽就逐字减列重排，直到最宽一行落在 wrapW 内。
     */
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
    const rows: { t: (typeof items)[number]; wrapped: string }[] = items.map(t => ({
      t,
      wrapped: wrapToWidth(t.desc ?? '', wrapW0),
    }));

    const measured = rows.map(r => {
      probe.setText(r.wrapped);
      return { ...r, descH: probe.height };
    });
    probe.destroy();
    const gapY = 10;
    const rowHeights = measured.map(m => Math.max(60, 18 + 6 + m.descH + 20));
    const totalH = rowHeights.reduce((a, b) => a + b, 0) + gapY * Math.max(0, measured.length - 1);
    // 空态也要给足高度：subtitle 落在「面板顶 54px」处，正文必须排在它下方。
    // 旧实现空态只给 110 高（halfH=55），subtitle 的 y = -55+54 = -1，
    // 而「（暂无先天灵宝）」被放在 (0,0) 面板中心 —— 两行字完全叠在一起。
    const wantH = ids.length === 0 ? 176 : Math.min(460, 70 + totalH + 40);

    const frame = new PanelFrame(this, {
      title: '先天灵宝',
      subtitle: ids.length > 0
        ? `已获 ${ids.length} 件 · 不占法宝栏位，永久生效`
        : '尚未寻得先天灵宝',
      color: COLORS.DANGER,
      material: 'stele',
      width: 520,
      height: wantH,
      pauseScene: 'Game',
      onClose: () => { if (this.spiritFrame === frame) this.spiritFrame = null; },
    });
    this.spiritFrame = frame;

    const hw = frame.halfW;
    const hh = frame.halfH;

    if (ids.length === 0) {
      // 正文只给「怎么拿到」，不再重复一句「暂无」（subtitle 已经说了）。
      // 位置相对面板顶部（-hh+94），与 subtitle（-hh+54）和底部 hint（+hh-16）
      // 都留出固定间距，窄屏被压高度时也不会互相压字。
      frame.add(this.add.text(0, -hh + 94, '在红色坊市可用业值兑换', {
        fontFamily: 'Microsoft YaHei, sans-serif',
        fontSize: '15px',
        color: '#8f8979',
      }).setOrigin(0.5));
      return;
    }
    if (measured.length === 0) return;

    const cardLeft = -hw + 22;
    const cardRight = hw - 22;
    const cardW = cardRight - cardLeft;
    const badgeX = cardLeft + 34;
    const textX = cardLeft + 66;
    const wrapW = cardW - 82;
    const topMost = -hh + 74;
    const bottomMost = hh - 30;
    const availH = bottomMost - topMost;

    // 极端情况（灵宝多到装不下）：按可用高度等比压行高，超出部分不画描述行也只截文字尾部
    let rowsH = rowHeights.reduce((a, b) => a + b, 0) + gapY * (measured.length - 1);
    if (rowsH > availH) {
      const k = availH / rowsH;
      for (let i = 0; i < rowHeights.length; i++) rowHeights[i] = Math.max(48, Math.floor(rowHeights[i] * k));
      rowsH = rowHeights.reduce((a, b) => a + b, 0) + gapY * (measured.length - 1);
    }

    let y = topMost + Math.max(0, (availH - rowsH) / 2);
    measured.forEach((r, idx) => {
      const rowH = rowHeights[idx];
      const desc = this.add.text(textX, 0, r.wrapped, {
        fontFamily: 'Microsoft YaHei, sans-serif',
        fontSize: `${descFont}px`,
        color: '#a8a396',
        lineSpacing: 5,
      });
      // 描述比行内可用高度还高（极端压缩）：按行数裁掉多余行并加省略号
      const maxDescH = Math.max(descFont, rowH - 44);
      if (desc.height > maxDescH) {
        const lines = r.wrapped.split('\n');
        const keep = Math.max(1, Math.floor(maxDescH / (descFont + 5)));
        desc.setText(lines.slice(0, keep).join('\n').replace(/[，。、；：,.]$/, '') + (lines.length > keep ? '…' : ''));
      }

      const name = this.add.text(textX, 0, r.t.name, {
        fontFamily: 'Microsoft YaHei, sans-serif',
        fontSize: `${nameFont}px`,
        color: colorToStr(COLORS.TEXT_GOLD),
        fontStyle: 'bold',
      });

      // 行底板：切角 + 墨底 + 金细线，主题色只留左竖条与圆牌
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
      g.fillStyle(COLORS.DANGER, 0.75);
      g.fillRect(cardLeft + 1.5, y + 10, 1.8, rowH - 20);
      frame.add(g);

      // 纹样圆牌（垂直居中）
      const badgeG = this.add.graphics();
      const badgeCy = y + rowH / 2;
      badgeG.fillStyle(COLORS.DANGER, 0.10);
      badgeG.fillCircle(badgeX, badgeCy, 19);
      badgeG.lineStyle(1, COLORS.DANGER, 0.5);
      badgeG.strokeCircle(badgeX, badgeCy, 19);
      frame.add(badgeG);
      frame.add(this.add.image(badgeX, badgeCy, glyphTexture(this, 'none'))
        .setDisplaySize(22, 22).setTint(0xff8a80));

      // 文字块整体垂直居中：名称在上、描述在下
      const textH = name.height + 6 + desc.height;
      const textTop = y + Math.max(8, (rowH - textH) / 2);
      name.setPosition(textX, textTop);
      desc.setPosition(textX, textTop + name.height + 6);
      frame.add(name);
      frame.add(desc);

      y += rowH + gapY;
    });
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
    const cx = (left + right) / 2;

    // ===== 顶部：横屏单行 / 竖屏两行 =====
    const portrait = view.width < HUD_PORTRAIT_W;
    this.portraitHud = portrait;

    if (portrait) {
      // ---- 第 1 行：名称 + 血条 + 等级徽章 ----
      const m = PORTRAIT_MARGIN;
      const row1Y = top + 6;
      this.hpLabel.setFontSize(11);
      const barX = left + m + PORTRAIT_NAME_W + 6;
      // 血条右侧留给「间距 8 + 徽章 34 + 边距 12」，宽度由屏宽反算
      const barW = Math.max(150, right - m - PORTRAIT_BADGE_W - 8 - barX);
      this.setBarWidth(barW);
      this.hudBars.setPosition(barX, row1Y);
      this.hpLabel.setPosition(left + m, row1Y + HUD_BAR_H / 2);
      this.levelBadge.setPosition(right - m - PORTRAIT_BADGE_W / 2, row1Y + HUD_BAR_H / 2);
      this.paintLevelBadge(PORTRAIT_BADGE_W, PORTRAIT_BADGE_H);
      this.levelText.setY(0);

      // ---- 第 2 行：经验条 + 计时/击杀胶囊 ----
      const row2Top = row1Y + HUD_BAR_H + 6;
      const chipCy = row2Top + PORTRAIT_CHIP_H / 2;
      const xpW = Math.max(120, right - m - PORTRAIT_CHIP_W - 8 - barX);
      this.setBarWidth(barW, xpW);
      this.infoChip.setVisible(true);
      this.infoChip.setPosition(right - m - PORTRAIT_CHIP_W / 2, chipCy);
      this.timeText.setVisible(false);
      this.killsText.setVisible(false);
      this.coinText.setVisible(false);

      // 横屏的「天劫倒计时常驻条」在竖屏会压住第 2 行：整块下移到第 2 行下方
      this.tribulationTimerBg.setPosition(cx, row2Top + PORTRAIT_CHIP_H + 22);
      this.tribulationTimerText.setPosition(cx, row2Top + PORTRAIT_CHIP_H + 22);

      // debuff 排在第 2 行下方
      this.debuffGroup.setPosition(left + m, row2Top + PORTRAIT_CHIP_H + 8);
    } else {
      // ---- 横屏：维持单行 ----
      const barX = left + 18;
      const barY = top + 20;
      this.hpLabel.setFontSize(13);
      this.setBarWidth(HUD_BAR_W);
      this.hudBars.setPosition(barX, barY);
      this.hpLabel.setPosition(barX, barY - 9);
      this.levelBadge.setPosition(barX + this.barW + 36, barY + HUD_BAR_H / 2);
      this.paintLevelBadge(54, 23);
      this.levelText.setY(-1);
      this.infoChip.setVisible(false);
      this.timeText.setVisible(true);
      this.killsText.setVisible(true);
      this.coinText.setVisible(true);
      this.debuffGroup.setPosition(barX, barY + HUD_BAR_H + 18);

      // 天劫倒计时：居中，但要避开左侧等级徽章与右上角计时。
      // 900 宽的"窄横屏"下 cx 会正好压在 Lv 徽章上（640 宽以上才够位置），
      // 因此按两侧的可用区间夹一次。
      const badgeRight = barX + this.barW + 36 + 27;
      const tribX = Phaser.Math.Clamp(cx, badgeRight + 104, right - 20 - 130);
      this.tribulationTimerBg.setPosition(tribX, top + 48);
      this.tribulationTimerText.setPosition(tribX, top + 48);
    }

    // 右上：计时 + 击杀 + 灵钱（避开右侧刘海；竖屏已隐藏）
    this.timeText.setPosition(right - 20, top + 12);
    this.killsText.setPosition(right - 20, top + 50);
    this.coinText.setPosition(right - 20, top + 74);

    // 右下角四个面板入口：2×2 宫格（顺序对应 panelButtons）。
    // 尺寸固定，resize 只挪位置，不重建 —— 无文字标签就没有「宽度档位」要处理。
    const slots = this.panelButtonSlots();
    this.panelButtons.forEach((btn, i) => btn.setPosition(slots[i].x, slots[i].y));
    // 居中对齐整组宫格（右列单点居中会把文字顶出屏外）
    this.panelHint?.setPosition((slots[0].x + slots[1].x) / 2, slots[1].y - PANEL_BTN / 2 - 20);

    // 右侧正中：磁场转动按钮
    this.magneticBtn.setPosition(right - 55, (top + bottom) / 2);

    // 顶部中央：boss 血条 / 神使血条（容器整体移动，子对象用局部坐标）
    this.bossBar?.setPosition(cx, top + 70);
    this.envoyBar?.setPosition(cx, top + 90);
  }

  /**
   * 面板入口宫格的一次性提示。
   *
   * 四个入口改成纯图标后不再自带文字，第一局给 5 秒「图标 = 什么」的对照，
   * 看过一次就写入 localStorage，之后不再出现 —— 常驻说明才是底边拥挤的根因。
   */
  private createPanelHint(): void {
    const KEY = 'lao_lei_hud_panel_hint_v1';
    let seen = false;
    try {
      seen = localStorage.getItem(KEY) === '1';
    } catch {
      seen = true; // 存储不可用（隐私模式）时不打扰玩家
    }
    if (seen) return;
    // 只在**真正播完**之后才落标记：UI 场景在对局启动时可能被重建一次，
    // 建好就写标记会让第二个实例直接跳过，玩家一次都看不到。
    const markSeen = (): void => {
      try { localStorage.setItem(KEY, '1'); } catch { /* 存不下就下次再提示一遍 */ }
    };

    const txt = this.add.text(0, 0, '统计 · 灵宝 · 法宝 · 属性', {
      fontFamily: 'Microsoft YaHei, sans-serif',
      fontSize: '11px',
      color: '#ffe9a8',
      stroke: '#1a1a2e',
      strokeThickness: 3,
    }).setOrigin(0.5, 1).setDepth(UI_DEPTH.GUIDE_2).setAlpha(0);
    this.panelHint = txt;
    // 自己先落一次位：create 期间 relayout 也在跑，但外部（重建/自测）单独调用时
    // 没有这一步会让文字留在 (0,0) 被顶栏压住。
    const slots = this.panelButtonSlots();
    txt.setPosition((slots[0].x + slots[1].x) / 2, slots[1].y - PANEL_BTN / 2 - 20);
    this.tweens.add({ targets: txt, alpha: 1, duration: 260, delay: 900 });
    this.tweens.add({
      targets: txt,
      alpha: 0,
      duration: 700,
      delay: 5200,
      onComplete: () => {
        markSeen();
        txt.destroy();
        if (this.panelHint === txt) this.panelHint = undefined;
      },
    });
  }

  /** 创建天劫倒计时（顶部中央醒目） */
  private createTribulationTimer(): void {
    const view = getSafeViewport(this.scale);
    const cx = view.x + view.width / 2;
    const y = view.y + 48;
    // 背景
    this.tribulationTimerBg = this.add.rectangle(cx, y, 200, 32, COLORS.BLACK, 0.6)
      .setStrokeStyle(2, COLORS.DANGER, 0.8);
    this.tribulationTimerBg.setDepth(UI_DEPTH.GUIDE);
    // 文字
    this.tribulationTimerText = this.add.text(cx, y, '', {
      fontFamily: 'Microsoft YaHei, sans-serif',
      fontSize: '15px',
      color: '#ff5252',
      fontStyle: 'bold',
      stroke: '#000',
      strokeThickness: 3,
    }).setOrigin(0.5).setDepth(UI_DEPTH.GUIDE_2);
  }

  /** 创建神使血条（顶部中央，天劫时显示；描边/填充随神使五行变色） */
  private createEnvoyBar(): void {
    const view = getSafeViewport(this.scale);
    this.envoyFrameGfx = this.add.graphics();
    this.envoyBufferGfx = this.add.graphics();
    this.envoyFillGfx = this.add.graphics();
    this.envoyBarText = this.add.text(0, 9, '', {
      fontFamily: 'Microsoft YaHei, sans-serif',
      fontSize: '13px',
      color: COLOR_STR.WHITE,
      fontStyle: 'bold',
      stroke: '#000',
      strokeThickness: 2,
    }).setOrigin(0.5);

    this.envoyBar = this.add.container(
      view.x + view.width / 2, view.y + 90,
      [this.envoyFrameGfx, this.envoyBufferGfx, this.envoyFillGfx, this.envoyBarText],
    );
    this.envoyBar.setDepth(UI_DEPTH.GUIDE_3);
    this.envoyBar.setVisible(false);
    this.paintEnvoyFrame(COLORS.DANGER);
    this.paintEnvoyFill();
  }

  private createBossBar(): void {
    const view = getSafeViewport(this.scale);
    this.bossFrameGfx = this.add.graphics();
    this.bossBufferGfx = this.add.graphics();
    this.bossFillGfx = this.add.graphics();
    this.bossBarText = this.add.text(0, 7, '妖兽统领', {
      fontFamily: 'Microsoft YaHei, sans-serif',
      fontSize: '12px',
      color: COLOR_STR.WHITE,
      fontStyle: 'bold',
      stroke: '#000',
      strokeThickness: 2,
    }).setOrigin(0.5);

    this.bossBar = this.add.container(
      view.x + view.width / 2, view.y + 70,
      [this.bossFrameGfx, this.bossBufferGfx, this.bossFillGfx, this.bossBarText],
    );
    this.bossBar.setDepth(UI_DEPTH.GUIDE);
    this.bossBar.setVisible(false);
    this.paintBossFrame();
    this.paintBossFill();
  }

  /** Boss 血条静态框体（局部坐标：x 以中心为 0，y 从 0 到 H） */
  private paintBossFrame(): void {
    const g = this.bossFrameGfx;
    if (!g) return;
    const W = 400;
    const H = 14;
    const hw = W / 2;
    g.clear();
    // 投影
    g.fillStyle(COLORS.BLACK, 0.45);
    g.fillRoundedRect(-hw, 2, W, H, 7);
    // 内轨
    g.fillStyle(0x140508, 0.95);
    g.fillRoundedRect(-hw, 0, W, H, 7);
    // 顶部高光
    g.fillStyle(COLORS.WHITE, 0.05);
    g.fillRoundedRect(-hw + 2, 1, W - 4, 5, { tl: 5, tr: 5, bl: 0, br: 0 });
    // 描边
    g.lineStyle(1.4, 0xe53935, 0.9);
    g.strokeRoundedRect(-hw + 0.7, 0.7, W - 1.4, H - 1.4, 6.3);
    // 两端菱形端帽
    g.fillStyle(COLORS.TEXT_GOLD, 0.85);
    for (const sx of [-1, 1]) {
      const dx = sx * (hw + 8);
      g.fillPoints([
        new Phaser.Geom.Point(dx - 5, H / 2),
        new Phaser.Geom.Point(dx, H / 2 - 5),
        new Phaser.Geom.Point(dx + 5, H / 2),
        new Phaser.Geom.Point(dx, H / 2 + 5),
      ], true);
    }
  }

  /** Boss 血条填充 + 掉血白缓冲段（缓冲段画在填充段之下） */
  private paintBossFill(): void {
    const bg = this.bossBufferGfx;
    const fg = this.bossFillGfx;
    if (!bg || !fg) return;
    const W = 400;
    const H = 14;
    const inner = W - 4;
    const b = Math.max(0, Math.round(inner * this.bossBuffer));
    const w = Math.max(0, Math.round(inner * this.bossRatio));
    bg.clear();
    fg.clear();
    if (b > 2) {
      bg.fillStyle(COLORS.WHITE, 0.45);
      bg.fillRoundedRect(-W / 2 + 2, 2, b, H - 4, 5);
    }
    if (w > 2) {
      fg.fillStyle(0xe53935, 1);
      fg.fillRoundedRect(-W / 2 + 2, 2, w, H - 4, 5);
      fg.fillStyle(COLORS.BLACK, 0.16);
      fg.fillRoundedRect(-W / 2 + 2, 2 + (H - 4) * 0.52, w, (H - 4) * 0.48, { tl: 0, tr: 0, bl: 5, br: 5 });
    }
  }

  /** 神使血条静态框体（颜色随五行） */
  private paintEnvoyFrame(color: number): void {
    const g = this.envoyFrameGfx;
    if (!g) return;
    const W = 500;
    const H = 18;
    const hw = W / 2;
    g.clear();
    g.fillStyle(COLORS.BLACK, 0.5);
    g.fillRoundedRect(-hw, 3, W, H, 9);
    g.fillStyle(0x0a0e1a, 0.95);
    g.fillRoundedRect(-hw, 0, W, H, 9);
    g.fillStyle(COLORS.WHITE, 0.05);
    g.fillRoundedRect(-hw + 2, 1, W - 4, 7, { tl: 6, tr: 6, bl: 0, br: 0 });
    g.lineStyle(1.6, color, 0.95);
    g.strokeRoundedRect(-hw + 0.8, 0.8, W - 1.6, H - 1.6, 8.2);
    // 端帽
    g.fillStyle(color, 0.9);
    for (const sx of [-1, 1]) {
      const dx = sx * (hw + 9);
      g.fillPoints([
        new Phaser.Geom.Point(dx - 6, H / 2),
        new Phaser.Geom.Point(dx, H / 2 - 6),
        new Phaser.Geom.Point(dx + 6, H / 2),
        new Phaser.Geom.Point(dx, H / 2 + 6),
      ], true);
    }
  }

  /** 神使血条填充 + 白缓冲段 */
  private paintEnvoyFill(): void {
    const bg = this.envoyBufferGfx;
    const fg = this.envoyFillGfx;
    if (!bg || !fg) return;
    const W = 500;
    const H = 18;
    const inner = W - 4;
    const color = this.envoyElement ? ELEMENT_COLORS[this.envoyElement] : COLORS.DANGER;
    const b = Math.max(0, Math.round(inner * this.envoyBuffer));
    const w = Math.max(0, Math.round(inner * this.envoyRatio));
    bg.clear();
    fg.clear();
    if (b > 2) {
      bg.fillStyle(COLORS.WHITE, 0.45);
      bg.fillRoundedRect(-W / 2 + 2, 2, b, H - 4, 7);
    }
    if (w > 2) {
      fg.fillStyle(color, 1);
      fg.fillRoundedRect(-W / 2 + 2, 2, w, H - 4, 7);
      fg.fillStyle(COLORS.BLACK, 0.16);
      fg.fillRoundedRect(-W / 2 + 2, 2 + (H - 4) * 0.52, w, (H - 4) * 0.48, { tl: 0, tr: 0, bl: 7, br: 7 });
    }
  }

  /** 只在像素宽度变化时重绘 Boss 条 */
  private drawBossBar(): void {
    const inner = 400 - 4;
    const w = Math.round(inner * this.bossRatio);
    const b = Math.round(inner * this.bossBuffer);
    if (w === this.lastBossDrawW && b === this.lastBossBufW) return;
    this.lastBossDrawW = w;
    this.lastBossBufW = b;
    this.paintBossFill();
  }

  /** 只在像素宽度变化时重绘神使条 */
  private drawEnvoyBar(): void {
    const inner = 500 - 4;
    const w = Math.round(inner * this.envoyRatio);
    const b = Math.round(inner * this.envoyBuffer);
    if (w === this.lastEnvoyDrawW && b === this.lastEnvoyBufW) return;
    this.lastEnvoyDrawW = w;
    this.lastEnvoyBufW = b;
    this.paintEnvoyFill();
  }

  private showBossBar(): void {
    this.bossBar?.setVisible(true);
  }

  private hideBossBar(): void {
    // 重新出现时缓冲段应归位，否则会残留上一只 boss 的白色残影
    this.bossRatio = 1;
    this.bossBuffer = 1;
    this.lastBossDrawW = -1;
    this.lastBossBufW = -1;
    this.paintBossFill();
    this.bossBar?.setVisible(false);
  }

  private updateUI(data: UIData): void {
    // 血条
    const hpRatio = Phaser.Math.Clamp(data.hp / Math.max(1, data.maxHp), 0, 1);
    this.hpRatio = hpRatio;
    const hpW = hpBarFillWidth({ width: this.barW, height: HUD_BAR_H }, hpRatio);
    if (hpW !== this.lastHpDrawW) {
      this.lastHpDrawW = hpW;
      this.paintHpFill(hpRatio);
    }
    this.hpBarText.setText(`${Math.ceil(data.hp)} / ${Math.ceil(data.maxHp)}`);
    this.setLowHpState(hpRatio < 0.3 && hpRatio > 0);

    // 经验条
    const xpRatio = Phaser.Math.Clamp(data.xp / Math.max(1, data.xpToNext), 0, 1);
    this.xpRatio = xpRatio;
    const xpW = Math.round((this.xpW - 2) * xpRatio);
    if (xpW !== this.lastXpDrawW) {
      this.lastXpDrawW = xpW;
      this.paintXpFill(xpRatio);
    }

    // 等级
    this.levelText.setText(`Lv.${data.level}`);

    // 时间 / 击杀：横屏是大字（右上角），竖屏是同一个胶囊（第 2 行右端）
    const timeStr = formatTime(data.time);
    this.timeText.setText(timeStr);
    this.infoChip.setLeft(timeStr);
    this.killsText.setText(`击杀 ${data.kills}`);
    this.coinText.setText(`${COIN_NAME} ${data.coin}`);
    // 竖屏只有一处次值位（胶囊右侧，约 33px 宽），优先放货币 ——
    // 击杀已降级为纯统计，可在结算页与横屏 HUD 查看。
    this.infoChip.setRight(`${COIN_NAME}${data.coin}`);

    // boss 血条：主条立即生效，白缓冲段在 update() 里延迟追上
    if (data.boss && this.bossBar) {
      this.bossRatio = Phaser.Math.Clamp(data.boss.hp / Math.max(1, data.boss.maxHp), 0, 1);
      if (this.bossRatio > this.bossBuffer) this.bossBuffer = this.bossRatio;
      this.drawBossBar();
    }

    // 五行法术不在 HUD 常驻显示，改用属性面板查看

    // debuff 条目
    this.syncDebuffs(data.debuffs ?? []);

    // 天劫倒计时 / 神使血条
    this.updateTribulation(data.tribulation);
  }

  /**
   * 天劫倒计时的显隐。
   *
   * 竖屏顶栏只有两行，常驻的 200×32 倒计时条一定会压住经验条；
   * 而它在开局很长一段时间内都是「2:00 → 0:30」这种无信息量的常驻，
   * 因此竖屏只在 **最后 10 秒** 出现，天劫进行中由神使血条接管。
   */
  private setTribTimerVisible(v: boolean): void {
    this.tribulationTimerBg.setVisible(v);
    this.tribulationTimerText.setVisible(v);
  }

  /** 更新天劫 UI */
  private updateTribulation(trib?: UIData['tribulation']): void {
    if (!trib) {
      this.tribulationTimerText.setText('天劫 2:00');
      this.envoyBar?.setVisible(false);
      this.setTribTimerVisible(!this.portraitHud);
      return;
    }
    if (trib.active) {
      // 天劫进行中：显示神使血条，隐藏倒计时
      this.tribulationTimerText.setText('「天劫降临」');
      // 竖屏：神使血条已经带了名字与血量，倒计时条只会撞它，直接收起
      this.setTribTimerVisible(!this.portraitHud);
      this.tribulationTimerText.setColor('#ff5252');
      this.tribulationTimerBg.setStrokeStyle(2, COLORS.DANGER, 1);
      if (trib.envoy) {
        this.envoyBar?.setVisible(true);
        this.envoyRatio = Phaser.Math.Clamp(trib.envoy.hp / Math.max(1, trib.envoy.maxHp), 0, 1);
        if (this.envoyRatio > this.envoyBuffer) this.envoyBuffer = this.envoyRatio;
        // 描边与填充随神使五行变化，一眼能看出这一劫是什么属性
        if (this.envoyElement !== trib.envoy.element) {
          this.envoyElement = trib.envoy.element;
          this.paintEnvoyFrame(ELEMENT_COLORS[trib.envoy.element]);
          this.lastEnvoyDrawW = -1;
          this.lastEnvoyBufW = -1;
        }
        this.drawEnvoyBar();
        const wolf = trib.envoy.loneWolf ? ` · 独狼×${trib.envoy.loneWolf}` : '';
        this.envoyBarText?.setText(
          `${trib.envoy.name}  ${Math.round(trib.envoy.hp)}/${Math.round(trib.envoy.maxHp)}${wolf}`,
        );
      }
    } else {
      // 倒计时阶段
      this.envoyBar?.setVisible(false);
      // 神使血条下次出现时从头计起（否则会残留上一只的白色缓冲段）
      this.envoyBuffer = 1;
      this.envoyRatio = 1;
      this.envoyElement = null;
      const t = Math.max(0, trib.timer);
      const timeStr = formatTime(t);
      this.setTribTimerVisible(!this.portraitHud || t <= 10);
      // 最后 30 秒闪烁警示
      if (t < 30) {
        const blink = Math.floor(t * 4) % 2 === 0;
        this.tribulationTimerText.setText(`天劫 ${timeStr}`);
        this.tribulationTimerText.setColor(blink ? '#ff5252' : '#ffffff');
        this.tribulationTimerBg.setFillStyle(0x4a0000, 0.8);
        this.tribulationTimerBg.setStrokeStyle(3, COLORS.DANGER, 1);
      } else {
        this.tribulationTimerText.setText(`天劫倒计时 ${timeStr}`);
        this.tribulationTimerText.setColor('#ffb74d');
        this.tribulationTimerBg.setFillStyle(COLORS.BLACK, 0.6);
        this.tribulationTimerBg.setStrokeStyle(2, COLORS.DANGER, 0.8);
      }
    }
  }

  update(time: number, delta: number): void {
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

    // 经验条流光：沿已填充段前后往返（相位驱动，不新建 tween）
    if (this.xpRatio > 0.02) {
      this.xpFlowDot.setVisible(true);
      this.xpFlowPhase += dt * 0.5;
      const t = 0.5 - 0.5 * Math.cos(this.xpFlowPhase * Math.PI * 2);
      const span = (this.xpW - 2) * this.xpRatio;
      this.xpFlowDot.setPosition(1 + span * t, HUD_XP_Y + HUD_XP_H / 2);
    } else if (this.xpFlowDot.visible) {
      this.xpFlowDot.setVisible(false);
    }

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
}
