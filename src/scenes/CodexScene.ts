import { viewW, viewH, applyRenderScale } from '../utils/render';
/**
 * 图鉴场景 - 独立模块，查看所有敌人和物品
 *
 * 本轮改造（U6）：
 *   - 顶部四枚分类页签（妖兽 / 法宝 / 先天灵宝 / 五行法术），不再靠 `[敌]` 前缀区分混排；
 *   - 详情区加形象预览窗：妖兽直接复用局内的烘焙纹理（enemyPreviewTexture），
 *     法宝 / 灵宝用五行纹样 + 品级色；
 *   - 列表右侧加细滚动条，替换原来只在移动端显示的「↑↓滑动 (1/3)」文字；
 *   - 修掉键盘导航的 `once` 误用：原来第一次按 ↑ 之后监听器就被注销，再也按不动。
 */
import Phaser from 'phaser';
import { COLORS } from '../utils/colors';
import { returnToPreferredMenu } from '../systems/MenuPreference';
import { ELEMENT_NAMES, ELEMENT_COLORS, OVERCOMES, Element } from '../systems/ElementSystem';
import { GRADE_NAMES, GRADE_COLORS, TREASURE_POOL, TreasureGrade, TREASURE_DROP, treasureDropText, MORTAL_FALLBACK_GRADE } from '../systems/TreasureSystem';
import { ENEMY_DEFS, ENEMY_DEFENSE, EnemyKind, enemyPreviewTexture } from '../entities/Enemy';
import { disciplePreviewTexture, DISCIPLE_STATS, INNER_DISCIPLE_STATS } from '../entities/Disciple';
import { ancestorPreviewTexture, ANCESTOR_STATS } from '../entities/Ancestor';
import { envoyCodexTexture } from '../entities/Envoy';
import {
  ENVOY_CONFIGS, ENVOY_DEFENSE, ENVOY_ELEMENT_REDUCTION,
  ENVOY_METAL_BERSERK, ENVOY_WOOD_REGEN_RATIO, ENVOY_WOOD_GRIEVOUS_REGEN_MUL,
  ENVOY_FIRE_BONUS_BASE, ENVOY_FIRE_BONUS_PER_LEVEL, ENVOY_FIRE_COUNTER, ENVOY_WATER_SUMMON, ENVOY_WATER_RUST_CHANCE,
  ENVOY_EARTH_CRUSH, ENVOY_METAL_SPEAR,
} from '../entities/Envoy';
import { RUST_DEBUFF } from '../systems/DebuffSystem';
import {
  enemyKindName, DISCIPLE_NAME, INNER_DISCIPLE_NAME, ANCESTOR_NAME, GOD_HAND_NAME, DRAGON_NAMES,
} from '../systems/DeathRecord';
import { GOD_HAND_STATS, FINAL_GOD_HAND_ELEMENT_REDUCTION } from '../entities/GodHand';
import { WOOD_DRAGON_STATS, woodDragonStats, dragonPreviewTexture } from '../entities/WoodDragon';
import {
  ENEMY_HP_GROWTH_SECONDS, ENEMY_HP_GROWTH_PER_CYCLE, ENEMY_ATK_STEP_SECONDS, ENEMY_ATK_STEP_MULT,
  SPEED_STEP_SECONDS, SPEED_STEP_ADD, DEFENSE_STEP_SECONDS, DEFENSE_STEP_ADD,
  BOSS_HP_DOUBLE_SECONDS, ELITE_HP_GROWTH_SECONDS, ELITE_HP_GROWTH_PER_CYCLE,
  TRIBULATION_SCALE_STEP_SECONDS, TRIBULATION_SCALE_STEP, TRIBULATION_EXTRA_HP_STEP, ENVOY_ATK_SCALE_STEP,
  ENVOY_BONUS_HP_STEP_SECONDS, ENVOY_BONUS_HP_PER_STEP, ENVOY_KILL_DEFENSE_BONUS,
  BEAST_DROP_GEMS, BOSS_DROP_GEMS, DISCIPLE_DROP_GEMS, INNER_DISCIPLE_DROP_GEMS, ANCESTOR_DROP_GEMS,
  ENVOY_DROP_GEMS, GOD_HAND_DROP_GEMS,
  ENEMY_WOLF_SNAKE_UNLOCK_SECONDS, ENEMY_OWL_UNLOCK_SECONDS, ENEMY_CRAB_UNLOCK_SECONDS,
  ENEMY_TOAD_UNLOCK_SECONDS, INNER_DISCIPLE_KILLS_PER_SPAWN, INNER_DISCIPLE_UNLOCK_SECONDS,
  DISCIPLE_SPAWN_MIN_SECONDS, DISCIPLE_SPAWN_MAX_SECONDS,
  BOSS_SPAWN_INTERVAL_SECONDS, ANCESTOR_KILLS_PER_SPAWN, ENVOYS_PER_ROUND, pct,
} from '../systems/EnemyStats';
import { SPIRIT_TREASURE_POOL, SpiritTreasureId, meltValueOf } from '../systems/SpiritTreasureSystem';
import { UPGRADE_POOL, SHOP_SPELL_POOL } from '../systems/UpgradeSystem';
import type { Upgrade } from '../systems/UpgradeSystem';
import { spiritTreasureIconTexture } from '../entities/SpiritTreasureArt';
import { treasureIconTexture } from '../entities/TreasureArt';
import { RECIPES } from '../systems/SynthesisSystem';
import { wrapByChars, fmtNum } from '../utils/format';
import { glyphTexture, toGlyphKind, GlyphKind } from '../ui/Glyphs';
import { bakeArt } from '../utils/artCache';
import { upgradeIcon } from '../ui/UpgradeIcon';
import { emblemTexture } from '../entities/ElementEmblem';
import {
  CINE_FONT, CINE_DISPLAY_FONT, CINE_EN_FONT,
  CINE_IVORY, CINE_MUTED, CINE_DIM, CINE_GOLD, CINE_BRIGHT_GOLD,
  CINE_INK, CINE_INK_DEEP, CINE_GOLD_HEX, CINE_BRIGHT_GOLD_HEX,
  bakeCinematicBackdrop, paintChamfer,
} from '../ui/CinematicStyle';

import { UI_DEPTH } from '../utils/depth';
import { createStelePanelBackdrop, StelePanelBackdrop } from '../ui/StelePanel';

type CodexCategory = 'enemy' | 'item' | 'spirit' | 'spell';

interface CodexEntry {
  id: string;
  /** 法术对应的升级定义（含 unlockSpell）：图鉴列表与详情据此取专属法器图标 */
  upg?: Upgrade;
  name: string;
  category: CodexCategory;
  details: string[];
  /** 五行（妖兽 / 法宝有，灵宝没有） */
  element?: Element;
  /** 品级（法宝有） */
  grade?: TreasureGrade;
  /** 出没阶段（敌人有）：取自 GameScene 的刷新规则，不写死在前端文案里 */
  spawn?: string;
  /** 掉落（敌人有）：数量与经验取自 EnemyStats / 各实体基础属性 */
  drop?: string;
  /** 成长曲线说明：由 EnemyStats 的常量拼出，随玩法数值同步 */
  growth?: string;
  /** 底部额外信息行（法宝真实来源与熔铸价、灵宝业值获取途径等，钉在详情底部） */
  foot?: string[];
}

/** 分类页签定义 */
const TABS: { key: CodexCategory; label: string; color: number; glyph: GlyphKind }[] = [
  { key: 'enemy', label: '妖兽', color: COLORS.DANGER, glyph: 'beast' },
  { key: 'item', label: '法宝', color: COLORS.TEXT_GOLD, glyph: 'orb' },
  { key: 'spirit', label: '先天灵宝', color: 0xc94f3a, glyph: 'none' },
  { key: 'spell', label: '法术', color: COLORS.MAGNETIC, glyph: 'metal' },
];

const ROW_H = 30; // 第三批 #14：列表行高 26 → 30，图标清晰不糊

/**
 * 顶部 4 枚分类专属纹章（白色单色烘焙 32px，运行时随选中态 setTint 暖金 / 暖石灰）。
 * 替代原先混用 beast 三斜爪、orb 圆点、none 方条、metal 剑纹造成的识别混乱：
 *   妖兽 = 兽爪印；法宝 = 宝葫芦；先天灵宝 = 灵晶；法术 = 雷符箓。
 */
function tabIconTexture(scene: Phaser.Scene, key: CodexCategory): string {
  return bakeArt(scene, `ui/codex-tab-icon/v1/${key}`, 32, (g, cx, cy) => {
    g.fillStyle(0xffffff, 1);
    if (key === 'enemy') {
      g.fillEllipse(cx, cy + 4.5, 12, 8.5);
      for (const [dx, dy] of [[-7.5, -3.5], [-2.7, -7.5], [2.7, -7.5], [7.5, -3.5]]) {
        g.fillCircle(cx + dx, cy + dy, 2.6);
      }
    } else if (key === 'item') {
      g.fillRect(cx - 1.2, cy - 11.5, 2.4, 2.5);
      g.fillCircle(cx, cy - 5, 4.5);
      g.fillCircle(cx, cy + 4.5, 6.8);
      g.fillRect(cx - 5.5, cy - 0.8, 11, 2);
    } else if (key === 'spirit') {
      const P = (x: number, y: number): Phaser.Geom.Point => new Phaser.Geom.Point(cx + x, cy + y);
      g.lineStyle(2.2, 0xffffff, 1);
      g.strokePoints([P(0, -12), P(9, -4.5), P(5.5, 9), P(-5.5, 9), P(-9, -4.5)], true, true);
      g.fillPoints([P(0, -5), P(4, 0), P(0, 5), P(-4, 0)], true);
    } else {
      const P = (x: number, y: number): Phaser.Geom.Point => new Phaser.Geom.Point(cx + x, cy + y);
      g.lineStyle(1.9, 0xffffff, 0.95);
      g.strokePoints([P(-7, -11), P(7, -11), P(7, 11), P(-7, 11)], true, true);
      g.lineStyle(2.2, 0xffffff, 1);
      g.beginPath();
      g.moveTo(cx - 3, cy - 5); g.lineTo(cx + 4, cy - 5);
      g.lineTo(cx - 1.5, cy + 1); g.lineTo(cx + 3.5, cy + 1);
      g.lineTo(cx - 3, cy + 7);
      g.strokePath();
    }
  });
}

/**
 * 进「2 列 × 3 行」属性网格的短字段。
 * 其余字段（特性 / 描述 / 合成配方 / 可用于合成…）是长文案，仍走正文段落。
 */
const GRID_KEYS = new Set([
  '种类', '五行', '品级', '类型', '售价',
  '生命', '伤害', '速度', '经验', '防御',
  '五行减伤', '同属性吸收',
  '触发', '间隔', '范围', '持续', '叠加',
]);

export class CodexScene extends Phaser.Scene {
  private entries: CodexEntry[] = [];
  private filtered: CodexEntry[] = [];
  private category: CodexCategory = 'enemy';
  private selectedIndex = 0;
  private elements: Phaser.GameObjects.GameObject[] = [];
  /** 石碑面板的循环补间句柄：重绘前必须 dispose，否则会一直挂在已销毁的对象上 */
  private backdrops: StelePanelBackdrop[] = [];
  private scrollOffset = 0;
  private dragStartY = 0;
  private dragStartScroll = 0;
  private isDragging = false;
  /** 当前拖拽的是列表还是移动端详情正文 */
  private draggingDetail = false;
  /** 移动端详情正文的可滚动范围与滚动位置 */
  private detailScrollOffset = 0;
  private detailScrollMax = 0;
  /** 列表区域（屏幕坐标），滚动判定用；每次 drawList 更新 */
  private listRect = { x: 0, y: 0, w: 0, h: 0, cols: 1, visibleRows: 1 };
  /** 详情正文可视窗口（屏幕坐标），用于区分滚轮 / 拖拽目标 */
  private detailRect = { x: 0, y: 0, w: 0, h: 0 };
  /** 防止重复注册全局 input 监听 */
  private inputRegistered = false;
  /** 横竖屏切换 / 窗口缩放时重算移动端布局 */
  private onViewportResize = (): void => {
    applyRenderScale(this);
    this.scrollOffset = 0;
    this.detailScrollOffset = 0;
    this.drawList();
  };

  constructor() {
    super('Codex');
  }

  create(): void {
    applyRenderScale(this);
    this.buildEntries();
    this.applyFilter('enemy');
    this.registerInput();
    this.drawList();
    this.scale.on('resize', this.onViewportResize);
    this.events.once('shutdown', () => {
      this.scale.off('resize', this.onViewportResize);
      this.inputRegistered = false;
    });
  }

  private buildEntries(): void {
    this.entries = [];

    // 出没阶段：与 GameScene.spawnEnemy 的时间闸门一一对应
    // （<25s 只出妖兔/妖蝠；≥25s 才轮到灵狼/石蟒；统领 90 秒刷新且需先击败上一只）
    const ENEMY_SPAWN: Record<EnemyKind, string> = {
      rabbit: '全程 · 0 秒起',
      bat: '全程 · 0 秒起',
      wolf: `${ENEMY_WOLF_SNAKE_UNLOCK_SECONDS} 秒后`,
      snake: `${ENEMY_WOLF_SNAKE_UNLOCK_SECONDS} 秒后`,
      owl: `${ENEMY_OWL_UNLOCK_SECONDS} 秒后 · 远程`,
      crab: `${ENEMY_CRAB_UNLOCK_SECONDS} 秒后 · 甲壳型`,
      toad: `${ENEMY_TOAD_UNLOCK_SECONDS} 秒后 · 死亡留毒瘴`,
      boss: `${BOSS_SPAWN_INTERVAL_SECONDS} 秒刷新 · 需先击败上一只`,
    };
    // 顺序即图鉴列表顺序：按出场时间排，玩家查的时候和实际遭遇顺序一致
    const enemyKinds: EnemyKind[] = ['rabbit', 'bat', 'wolf', 'snake', 'owl', 'crab', 'toad', 'boss'];
    for (const kind of enemyKinds) {
      const def = ENEMY_DEFS[kind];
      const isBoss = kind === 'boss';
      this.entries.push({
        id: 'enemy_' + kind,
        name: this.getEnemyName(kind),
        category: 'enemy',
        element: def.element,
        spawn: ENEMY_SPAWN[kind],
        drop: `经验灵石 ×${isBoss ? BOSS_DROP_GEMS : BEAST_DROP_GEMS}（固定经验，不随等级变化）`,
        growth: isBoss
          ? `生命每 ${BOSS_HP_DOUBLE_SECONDS} 秒翻倍；移速每 ${SPEED_STEP_SECONDS} 秒 +${SPEED_STEP_ADD}（攻击 / 防御不成长）`
          : `生命每 ${ENEMY_HP_GROWTH_SECONDS} 秒 ×${pct(ENEMY_HP_GROWTH_PER_CYCLE)}；攻击每 ${ENEMY_ATK_STEP_SECONDS} 秒 +${pct(ENEMY_ATK_STEP_MULT - 1)}；`
            + `移速每 ${SPEED_STEP_SECONDS} 秒 +${SPEED_STEP_ADD}；防御每 ${DEFENSE_STEP_SECONDS} 秒 +${DEFENSE_STEP_ADD}`,
        details: [
          `种类：${this.getEnemyName(kind)}`,
          `五行：${ELEMENT_NAMES[def.element]}`,
          `生命：${def.hp}`,
          `伤害：${def.damage}`,
          `速度：${def.speed}`,
          `经验：固定值（按种类区分）`,
          `防御：${ENEMY_DEFENSE[kind]}`,
          // 特性只写「与其它妖兽不同」的那一条：全都是同一句「接触造成伤害」等于没写。
          // 数值从 RUST_DEBUFF 取，改平衡时图鉴自动跟随。
          ...(kind === 'crab'
            ? [`特性：钳击施加 1 层锈蚀（上限 ${RUST_DEBUFF.maxStacks} 层，每层减速 `
              + `${pct(RUST_DEBUFF.slowPerStack)}、降防 ${pct(RUST_DEBUFF.defensePerStack)}，`
              + `持续 ${RUST_DEBUFF.duration} 秒）`]
            : []),
        ],
      });
    }
    this.entries.push({
      id: 'disciple', name: DISCIPLE_NAME, category: 'enemy',
      spawn: `每 ${DISCIPLE_SPAWN_MIN_SECONDS}~${DISCIPLE_SPAWN_MAX_SECONDS} 秒`,
      drop: `经验灵石 ×${DISCIPLE_DROP_GEMS}（固定经验）· ${treasureDropText(TREASURE_DROP.disciple, MORTAL_FALLBACK_GRADE)}`,
      growth: `生命每 ${ELITE_HP_GROWTH_SECONDS} 秒 ×${pct(ELITE_HP_GROWTH_PER_CYCLE)}；攻击每 ${ENEMY_ATK_STEP_SECONDS} 秒 +${pct(ENEMY_ATK_STEP_MULT - 1)}；`
        + `移速每 ${SPEED_STEP_SECONDS} 秒 +${SPEED_STEP_ADD}；防御每 ${DEFENSE_STEP_SECONDS} 秒 +${DEFENSE_STEP_ADD}`,
      details: [
        `种类：${DISCIPLE_NAME}（精英怪）`,
        '五行：随机',
        `生命：${DISCIPLE_STATS.hp}`,
        `伤害：${DISCIPLE_STATS.damage}`,
        `速度：${DISCIPLE_STATS.moveSpeed}`,
        `防御：${DISCIPLE_STATS.defense}`,
        `经验：固定值（按种类区分）`,
        '特性：每 2~3 秒发射御剑，每 5 秒随机五行符箓',
      ],
    });
    this.entries.push({
      id: 'inner_disciple', name: INNER_DISCIPLE_NAME, category: 'enemy',
      spawn: `${INNER_DISCIPLE_UNLOCK_SECONDS} 秒后 · 每击杀 ${INNER_DISCIPLE_KILLS_PER_SPAWN} 名外门弟子`,
      drop: `经验灵石 ×${INNER_DISCIPLE_DROP_GEMS}（固定经验）· ${treasureDropText(TREASURE_DROP.innerDisciple, MORTAL_FALLBACK_GRADE)}`,
      growth: `生命每 ${ELITE_HP_GROWTH_SECONDS} 秒 ×${pct(ELITE_HP_GROWTH_PER_CYCLE)}；攻击每 ${ENEMY_ATK_STEP_SECONDS} 秒 +${pct(ENEMY_ATK_STEP_MULT - 1)}；`
        + `移速每 ${SPEED_STEP_SECONDS} 秒 +${SPEED_STEP_ADD}；防御每 ${DEFENSE_STEP_SECONDS} 秒 +${DEFENSE_STEP_ADD}`,
      details: [
        `种类：${INNER_DISCIPLE_NAME}（精英怪 · 弟子强化版）`,
        '五行：随机',
        `生命：${INNER_DISCIPLE_STATS.hp}`,
        `伤害：${INNER_DISCIPLE_STATS.damage}`,
        `速度：${INNER_DISCIPLE_STATS.moveSpeed}`,
        `防御：${INNER_DISCIPLE_STATS.defense}`,
        `经验：固定值（按种类区分）`,
        '特性：御剑三连扇形；每 8 秒铺一层 15% 最大生命的罡气护盾；符箓 4 秒一张',
      ],
    });
    this.entries.push({
      id: 'ancestor', name: ANCESTOR_NAME, category: 'enemy',
      spawn: `每击杀 ${ANCESTOR_KILLS_PER_SPAWN} 名弟子`,
      drop: `经验灵石 ×${ANCESTOR_DROP_GEMS}（固定经验）· ${treasureDropText(TREASURE_DROP.ancestor)}`,
      growth: `生命每 ${ELITE_HP_GROWTH_SECONDS} 秒 ×${pct(ELITE_HP_GROWTH_PER_CYCLE)}；攻击每 ${ENEMY_ATK_STEP_SECONDS} 秒 +${pct(ENEMY_ATK_STEP_MULT - 1)}；`
        + `移速每 ${SPEED_STEP_SECONDS} 秒 +${SPEED_STEP_ADD}；防御每 ${DEFENSE_STEP_SECONDS} 秒 +${DEFENSE_STEP_ADD}`,
      details: [
        `种类：${ANCESTOR_NAME}（复仇首领）`,
        '五行：随机',
        `生命：${ANCESTOR_STATS.hp}`,
        `伤害：${ANCESTOR_STATS.damage}`,
        `速度：${ANCESTOR_STATS.moveSpeed}`,
        `防御：${ANCESTOR_STATS.defense}`,
        `经验：固定值（按种类区分）`,
        '特性：每 1.5~2 秒扇形三连符箓，每 3.5 秒随机五行符箓',
      ],
    });
    const envoyElems = ['metal', 'wood', 'water', 'fire', 'earth'] as const;
    for (const el of envoyElems) {
      const cfg = ENVOY_CONFIGS[el];
      const def = ENVOY_DEFENSE[el];
      const traits: string[] = [];
      if (el === 'metal') {
        traits.push(
          `残血狂暴：半血伤害 ×${ENVOY_METAL_BERSERK.halfHpMul}、攻击间隔 ×${ENVOY_METAL_BERSERK.halfHpIntervalMul}；`
          + `${pct(ENVOY_METAL_BERSERK.lowHpRatio)} 血伤害 ×${ENVOY_METAL_BERSERK.lowHpMul}、`
          + `攻击间隔 ×${ENVOY_METAL_BERSERK.lowHpIntervalMul}`,
          `并排双枪：飞剑攻击的间隔会射出两把平行长枪`,
        );
      }
      if (el === 'wood') {
        traits.push(
          `被动回春：每秒恢复 ${pct(ENVOY_WOOD_REGEN_RATIO)} 最大生命`
          + `（重伤时回血效率降至 ${pct(ENVOY_WOOD_GRIEVOUS_REGEN_MUL)}）`,
        );
      }
      if (el === 'water') {
        traits.push(
          `锈蚀散弹：每发 ${pct(ENVOY_WATER_RUST_CHANCE)} 几率施加 1 层锈蚀`
          + `（上限 ${RUST_DEBUFF.maxStacks} 层，每层减速 ${pct(RUST_DEBUFF.slowPerStack)}、`
          + `降防 ${pct(RUST_DEBUFF.defensePerStack)}，持续 ${RUST_DEBUFF.duration} 秒）`,
          `受击召唤：召唤水行蛟龙（冷却 ${ENVOY_WATER_SUMMON.cooldown} 秒，场上最多 ${ENVOY_WATER_SUMMON.maxAlive} 条）`,
        );
      }
      if (el === 'fire') {
        traits.push(
          `灼烧附加：攻击附加神使当前生命值的一定比例伤害`,
          `受击反击：每损失 ${pct(ENVOY_FIRE_COUNTER.hpRatioPerTrigger)} 最大生命`
          + `自动打出一发火焰锥（与普通攻击同效，不占用攻击间隔）`,
        );
      }
      if (el === 'earth') {
        traits.push(
          '每 3 秒驱散自身全部负面状态',
          `泰山压顶：每 ${ENVOY_EARTH_CRUSH.interval} 秒锁定方向直线冲撞，`
          + `撞到造成 ${pct(ENVOY_EARTH_CRUSH.damageHpRatio)} 自身最大生命伤害并眩晕 ${ENVOY_EARTH_CRUSH.stunDuration} 秒，`
          + '冲撞无视路径上的厚土壁垒',
        );
      }
      this.entries.push({
        id: 'envoy_' + el, name: cfg.name, category: 'enemy',
        element: el,
        spawn: '天劫降临 · 按金木水火土轮流',
        drop: `经验灵石 ×${ENVOY_DROP_GEMS}（固定经验）· 对应五行地品法宝 · 随机馈赠一项未叠满的普通升级`,
        growth: `生命每 ${TRIBULATION_SCALE_STEP_SECONDS} 秒 +${pct(TRIBULATION_SCALE_STEP)}；`
          + `攻击每 ${TRIBULATION_SCALE_STEP_SECONDS} 秒 +${pct(ENVOY_ATK_SCALE_STEP)}；`
          + `每 ${ENVOY_BONUS_HP_STEP_SECONDS} 秒额外 +${ENVOY_BONUS_HP_PER_STEP} 生命；`
          + `每击败 1 名神使防御 +${ENVOY_KILL_DEFENSE_BONUS}；`
          + `每 ${DEFENSE_STEP_SECONDS} 秒防御 +${DEFENSE_STEP_ADD}`,
        details: [
          `种类：${cfg.name}（天劫神使）`,
          `五行：${ELEMENT_NAMES[el]}`,
          `生命：${cfg.hp}`,
          `伤害：${cfg.damage}`,
          `速度：${cfg.speed}`,
          `防御：${def}`,
          `五行减伤：${pct(ENVOY_ELEMENT_REDUCTION)}`,
          `同属性吸收：是（同属性伤害不受伤）`,
          `攻击方式：${this.getAttackTypeName(cfg.attackType)} · 每 ${Math.round(cfg.attackInterval * 100) / 100} 秒`,
          ...traits,
        ],
      });
    }
    this.entries.push({
      id: 'godhand', name: GOD_HAND_NAME, category: 'enemy',
      spawn: `${ENVOYS_PER_ROUND} 名神使陨落后 · 天劫终章`,
      drop: `经验灵石 ×${GOD_HAND_DROP_GEMS}（固定经验，见击杀经验表）· 天品法宝`,
      growth: `每 ${TRIBULATION_SCALE_STEP_SECONDS} 秒生命与伤害 +${pct(TRIBULATION_SCALE_STEP)}；`
        + `每经历一次天劫生命倍率 +${pct(TRIBULATION_EXTRA_HP_STEP)}；上限 ${GOD_HAND_STATS.hpCap} 生命`,
      details: [
        `种类：${GOD_HAND_NAME}（最终首领）`,
        '五行：全',
        `生命：${GOD_HAND_STATS.baseHp}`,
        `伤害：${GOD_HAND_STATS.damage}`,
        `速度：${GOD_HAND_STATS.moveSpeed}`,
        `防御：${GOD_HAND_STATS.defense}`,
        `五行减伤：${pct(GOD_HAND_STATS.elementReduction)}`,
        `不屈：单次最多 ${GOD_HAND_STATS.maxHpLossPerHit} 伤害，每秒最多失去 ${pct(GOD_HAND_STATS.maxHpLossPerSecond)} 最大生命`,
        `回血：每秒 ${pct(GOD_HAND_STATS.regenRatio)} 最大生命`,
        `狂暴：存活 ${GOD_HAND_STATS.enrageSeconds} 秒后伤害 ×${GOD_HAND_STATS.enrageDamageMul}、攻击间隔减半`,
        '特性：金木水火土五行能力每 3 秒轮流',
        `最终决战：五行减伤提升至 ${pct(FINAL_GOD_HAND_ELEMENT_REDUCTION)}`,
      ],
    });
    const dragonBase = woodDragonStats(0);
    this.entries.push({
      id: 'wooddragon', name: DRAGON_NAMES.wood, category: 'enemy',
      element: 'wood',
      spawn: '神之手木行法术召唤 · 每次 4 条',
      drop: '无',
      growth: `生命 = ${WOOD_DRAGON_STATS.baseHp} + 时间 × ${WOOD_DRAGON_STATS.hpPerSecond}；`
        + `伤害 = ${WOOD_DRAGON_STATS.baseDamage} + 时间 × ${WOOD_DRAGON_STATS.damagePerSecond}`,
      details: [
        `种类：${DRAGON_NAMES.wood}（神之手召唤）`,
        '五行：木',
        `生命：${fmtNum(dragonBase.hp)}`,
        `伤害：${fmtNum(dragonBase.damage)}`,
        `防御：${WOOD_DRAGON_STATS.defense}`,
        '特性：免疫木行 / 土行伤害；冲撞后返回神之手',
      ],
    });
    // 水行蛟龙：同一实体的水行变体（数值完全一致，只换配色 / 五行 / 附加状态）
    this.entries.push({
      id: 'waterdragon', name: DRAGON_NAMES.water, category: 'enemy',
      element: 'water',
      spawn: `玄冰霜神受击召唤 · 冷却 ${ENVOY_WATER_SUMMON.cooldown} 秒、场上最多 ${ENVOY_WATER_SUMMON.maxAlive} 条`,
      drop: '无',
      growth: '与木行游龙同源：生命与伤害随战局时间线性成长（见木行游龙）',
      details: [
        `种类：${DRAGON_NAMES.water}（水行神使召唤）`,
        '五行：水',
        `生命：${fmtNum(dragonBase.hp)}（基础值，随战局时间成长）`,
        `伤害：${fmtNum(dragonBase.damage)}（基础值，随战局时间成长）`,
        `防御：${WOOD_DRAGON_STATS.defense}`,
        '特性：免疫水行伤害；冲撞附加 1 层锈蚀',
      ],
    });

    for (const t of TREASURE_POOL) {
      const details = [
        `名称：${t.name}`,
        `品级：${GRADE_NAMES[t.grade]}`,
        `五行：${t.element === 'none' ? '无相' : (ELEMENT_NAMES[t.element as Element] ?? '无')}`,
        `描述：${t.desc}`,
      ];
      const recipe = RECIPES.find(r => r.resultId === t.id);
      if (recipe) {
        const materials = recipe.materials.map(m => {
          const mat = TREASURE_POOL.find(tp => tp.id === m.id);
          return `${m.count}×${mat?.name ?? m.id}`;
        }).join(' + ');
        details.push(`合成配方：${materials}`);
      }
      const usedIn = RECIPES.filter(r => r.materials.some(m => m.id === t.id));
      if (usedIn.length > 0) {
        const targets = usedIn.map(r => {
          const result = TREASURE_POOL.find(tp => tp.id === r.resultId);
          return result?.name ?? r.resultId;
        }).join('、');
        details.push(`可用于合成：${targets}`);
      }
      this.entries.push({
        id: 'treasure_' + t.id, name: t.name, category: 'item',
        element: t.element as Element,
        grade: t.grade,
        details,
        foot: [
          t.grade === 'mortal'
            ? '来源：开局天意馈赠三选一 · 弟子/执事掉落兜底'
            : '来源：门派弟子 / 内门执事 / 宗门老祖概率掉落',
          `熔铸：特殊坊市可熔为 ${meltValueOf({ grade: t.grade })} 业值`,
        ],
      });
    }

    for (const st of SPIRIT_TREASURE_POOL) {
      this.entries.push({
        id: 'spirit_' + st.id, name: st.name, category: 'spirit',
        details: [
          `名称：${st.name}`,
          '类型：先天灵宝',
          `售价：${st.price}业`,
          `简介：${st.desc}`,
        ],
        foot: [
          `获取：红坊（特殊坊市）以 ${st.price} 业值购入`,
          '限制：每件唯一 · 持有后不再上架',
        ],
      });
    }

    // ===== 五行法术（数据驱动）=====
    // 条目直接读升级池 / 坊市池：新增或删除法术时不需要再改图鉴。
    const SPELL_TRIGGER_LABEL: Record<string, string> = {
      auto: '周期', onHit: '命中', onDamaged: '受击', onKill: '击杀', passive: '常驻',
    };
    /**
     * 法术 `type` 的中文名。
     *
     * 这一列原本直接印 `spell.type`，图鉴里因此出现「类型：projectile」「类型：aoe」。
     * 交付给玩家看的界面不该露出内部枚举 —— 表里没收录的新类型一律落到「特殊」，
     * 不把原始字符串漏出去。
     */
    const SPELL_TYPE_LABEL: Record<string, string> = {
      projectile: '飞射弹体', volley: '齐射', bounce: '弹射', freeze: '寒针',
      aoe: '范围爆发', strike: '定点雷击', cone: '近战扇形', melee: '近战',
      vortex: '漩涡场域', wall: '土墙', root: '定身藤蔓', mark: '标记引爆',
      drain: '汲取场域', pullField: '牵引场域', frostTrail: '冰面',
      sacrifice: '自损爆发', counter: '受击反震', counterPalm: '掌路反击',
      deflect: '偏转反弹', shield: '护盾', buff: '增益', summon: '召唤',
      thunderMark: '印记', heal: '治疗',
    };
    for (const [pool, source] of [
      [UPGRADE_POOL, '升级三选一'],
      [SHOP_SPELL_POOL, '坊市'],
    ] as const) {
      for (const u of pool) {
        const spell = u.effect.unlockSpell;
        if (!spell) continue;
        const damageLine = spell.damageKind === 'special'
          ? `伤害：${spell.damageLabel ?? '特殊结算'}`
          : `伤害：${spell.damageMul === undefined ? '—' : `${fmtNum(spell.damageMul)}×`}`;
        const details: string[] = [
          `五行：${ELEMENT_NAMES[spell.element]}`,
          `触发：${SPELL_TRIGGER_LABEL[spell.trigger] ?? '特殊'}`,
          `类型：${SPELL_TYPE_LABEL[spell.type] ?? '特殊'}`,
          `间隔：${spell.interval === undefined ? '—' : `${fmtNum(spell.interval)} 秒`}`,
          damageLine,
        ];
        if (spell.range !== undefined) details.push(`范围：${fmtNum(spell.range)} 像素`);
        if (spell.duration !== undefined) details.push(`持续：${fmtNum(spell.duration)} 秒`);
        // value 的语义每个法术不同（回血量 / 定身时长 / 枚数…），中文名由法术自己声明；
        // 没声明就整行不显示 —— 绝不把 `value` 这个字段名印到玩家脸上。
        if (spell.value !== undefined && spell.valueLabel) {
          const scale = spell.valueScale === 'down'
            ? '（越叠越强）'
            : spell.valueScale === 'fixed' ? '（不随等级变化）' : '';
          const shown = spell.valuePercent
            ? `${fmtNum(spell.value * 100)}%`
            : fmtNum(spell.value);
          details.push(`${spell.valueLabel}：${shown}${scale}`);
        }
        details.push(`叠加：${u.maxStacks} 层`);
        if (spell.poisonRatio !== undefined) {
          details.push(`中毒：每秒 ${fmtNum(spell.poisonRatio * 100)}% 最大生命`);
        }
        if (spell.hpCostRatio !== undefined) {
          details.push(`自损：当前生命 ${fmtNum(spell.hpCostRatio * 100)}%`);
        }
        if (spell.healOnKillRatio !== undefined) {
          details.push(`击杀回血：${fmtNum(spell.healOnKillRatio * 100)}% 最大生命`);
        }
        details.push(`描述：${spell.desc}`);

        this.entries.push({
          id: 'spell_' + u.id,
          upg: u,
          name: spell.name,
          category: 'spell',
          element: spell.element,
          spawn: source,
          growth: u.maxStacks >= 5
            ? `叠加上限 ${u.maxStacks}；第 5 层进化`
            : `叠加上限 ${u.maxStacks}（当前无法进化）`,
          details,
        });
      }
    }
  }

  private getEnemyName(kind: EnemyKind): string {
    return enemyKindName(kind);
  }

  private getAttackTypeName(type: string): string {
    const names: Record<string, string> = {
      sword: '金行飞剑', talisman: '木行符箓连发', shotgun: '水行散弹', flame: '火行锥形火焰', pillar: '土行石柱',
    };
    return names[type] || type;
  }

  private applyFilter(cat: CodexCategory): void {
    this.category = cat;
    this.filtered = this.entries.filter(e => e.category === cat);
    this.selectedIndex = 0;
    this.scrollOffset = 0;
    this.detailScrollOffset = 0;
  }

  // ================= 绘制 =================

  private drawList(): void {
    for (const e of this.elements) e.destroy();
    this.elements = [];
    for (const b of this.backdrops) b.dispose();
    this.backdrops = [];

    const W = viewW(this);
    const H = viewH(this);
    const isMobile = W < 700;

    // ---- 背景：与电影风主菜单同一张雷暴山脉（整体压暗，供阅读）----
    // 烘焙纹理按窗口尺寸缓存，旋转屏幕会得到新 key，不会糊。
    const backdrop = bakeCinematicBackdrop(this, 'codex', W, H, { dim: 0.34, moon: 0.22 });
    const bg = this.add.image(W / 2, H / 2, backdrop).setDisplaySize(W, H);
    bg.setDepth(UI_DEPTH.OVERLAY);
    this.elements.push(bg);

    // 上下黑边（电影画幅）：只留 4px，多了会吃掉本就紧张的高度
    const bars = this.add.graphics().setDepth(UI_DEPTH.OVERLAY);
    bars.fillStyle(0x000000, 0.82);
    bars.fillRect(0, 0, W, 4);
    bars.fillRect(0, H - 4, W, 4);
    this.elements.push(bars);

    // ---- 标题：金线细眉题 + 楷体大字 ----
    const eyebrow = this.add.text(W / 2, 8, '万 法 图 鉴   /   T H E   C O D E X', {
      fontFamily: CINE_EN_FONT,
      fontSize: '9px',
      color: CINE_GOLD,
    }).setOrigin(0.5, 0).setDepth(UI_DEPTH.CONTENT);
    this.elements.push(eyebrow);

    const title = this.add.text(W / 2, 22, '图鉴', {
      fontFamily: CINE_DISPLAY_FONT,
      letterSpacing: 10,
      fontSize: '24px',
      color: CINE_IVORY,
      stroke: '#4d402d',
      strokeThickness: 1,
    }).setOrigin(0.5, 0).setShadow(0, 3, '#000000', 10).setDepth(UI_DEPTH.CONTENT);
    this.elements.push(title);
    const deco = this.add.graphics().setDepth(UI_DEPTH.CONTENT);
    // 标题两侧：一道金线 + 末端菱形，与主菜单 title 下那条横线同一语言
    const halfGap = title.width / 2 + 18;
    for (const sx of [-1, 1]) {
      const x0 = W / 2 + sx * halfGap;
      const x1 = W / 2 + sx * (halfGap + 54);
      deco.lineStyle(1, CINE_GOLD_HEX, 0.32);
      deco.beginPath();
      deco.moveTo(x0, 36);
      deco.lineTo(x1, 36);
      deco.strokePath();
      deco.fillStyle(CINE_GOLD_HEX, 0.78);
      deco.fillPoints([
        new Phaser.Geom.Point(x1, 32.8),
        new Phaser.Geom.Point(x1 + 3.2, 36),
        new Phaser.Geom.Point(x1, 39.2),
        new Phaser.Geom.Point(x1 - 3.2, 36),
      ], true);
    }
    this.elements.push(deco);

    // ---- 分类页签 ----
    // 竖屏 4 个页签挤在 390px 里：页签宽度按「屏宽 − 边距 − 间隙」分摊，
    // 且留 16px 边距 —— 否则选中的切角板会顶到屏幕边上，看着像被切掉了。
    const tabY = 62;
    const tabGap = isMobile ? 8 : 10;
    const tabW = isMobile
      ? Math.min(96, (W - 32 - (TABS.length - 1) * tabGap) / TABS.length)
      : 104;
    const tabTotal = TABS.length * tabW + (TABS.length - 1) * tabGap;
    TABS.forEach((tab, i) => {
      const tx = W / 2 - tabTotal / 2 + tabW / 2 + i * (tabW + tabGap);
      this.drawTab(tx, tabY, tabW, 30, tab, this.category === tab.key);
    });

    // ---- 主体 ----
    const panelTop = isMobile ? 88 : 92;
    const panelBottom = H - 48;
    if (isMobile) {
      // 旧版列表固定吃 250px，详情只剩约 400px，却要把预览、六项数值、
      // 数行特性、成长与出没信息全塞进去。列表改成约四分之一屏，
      // 剩余高度让给可滚动的详情区，文字不再互相压叠。
      const listRatio = H < 700 ? 0.22 : 0.26;
      const listH = Math.round(Math.min(210, Math.max(136, H * listRatio)));
      this.drawListPanel(10, panelTop, W - 20, listH, 2);
      this.drawDetailPanel(10, panelTop + listH + 10, W - 20, panelBottom - (panelTop + listH + 10));
    } else {
      const listW = Math.min(320, Math.max(230, W * 0.28));
      this.drawListPanel(24, panelTop, listW, panelBottom - panelTop, 1);
      this.drawDetailPanel(24 + listW + 16, panelTop, W - 24 - (24 + listW + 16), panelBottom - panelTop);
    }

    // ---- 返回按钮 ----
    this.drawButton(W / 2, H - 24, 108, 32, '返回', COLORS.DANGER, () => returnToPreferredMenu(this));
  }

  /**
   * 图鉴的两块大板：石碑材质（v1.2.34）。
   *
   * 以前是近黑墨底 + 切角金线，和局内属性 / 法宝 / 统计 / 灵宝四个石碑面板不是一套东西。
   * 雾与裂缝光用当前页签的主题色（妖兽红 / 法宝金 / 灵宝红 / 法术青），换页签时跟着换。
   */
  private addStelePlate(x: number, y: number, w: number, h: number): void {
    const tint = TABS.find(t => t.key === this.category)?.color ?? COLORS.TEXT_GOLD;
    const backdrop = createStelePanelBackdrop(this, Math.round(w), Math.round(h), tint);
    for (const part of backdrop.parts) {
      (part as Phaser.GameObjects.Image)
        .setPosition(x + w / 2, y + h / 2)
        .setDepth(UI_DEPTH.OVERLAY_2 - 0.5);
      this.elements.push(part);
    }
    this.backdrops.push(backdrop);
  }

  /**
   * 分类页签：切角板块 + 极细金线。
   *
   * 电影风的层级只靠「金线粗细 / 亮金 vs 暗金」表达，不用色块铺底：
   * 选中 = 暗金边(0.7) + 左侧亮金竖条 + 亮金文字；未选中 = 灰边(0.18) + 灰字。
   */
  private drawTab(x: number, y: number, w: number, h: number, tab: typeof TABS[number], active: boolean): void {
    const g = this.add.graphics().setDepth(UI_DEPTH.CONTENT);
    const hw = w / 2;
    const hh = h / 2;
    paintChamfer(g, x - hw, y - hh, w, h, {
      cut: 7,
      fill: CINE_INK,
      fillAlpha: active ? 0.92 : 0.66,
      stroke: active ? CINE_GOLD_HEX : 0x6f6a5f,
      strokeAlpha: active ? 0.72 : 0.18,
      lineWidth: active ? 1.3 : 1,
    });
    if (active) {
      // 左侧亮金竖条：与主菜单按钮的左侧竖条同一读法（"这是当前项"）
      g.fillStyle(CINE_BRIGHT_GOLD_HEX, 0.95);
      g.fillRect(x - hw, y - hh + 7, 2.4, h - 14);
    }
    this.elements.push(g);

    const compactTab = w < 92;
    const icon = this.add.image(x - hw + (compactTab ? 12 : 18), y, tabIconTexture(this, tab.key))
      .setDisplaySize(compactTab ? 13 : 15, compactTab ? 13 : 15)
      .setTint(active ? CINE_BRIGHT_GOLD_HEX : 0x9a9488)
      .setDepth(UI_DEPTH.CONTENT_2);
    this.elements.push(icon);

    const t = this.add.text(x - hw + (compactTab ? 24 : 30), y, tab.label, {
      fontFamily: CINE_FONT,
      fontSize: compactTab ? '11px' : '13px',
      color: active ? CINE_BRIGHT_GOLD : CINE_DIM,
      fontStyle: active ? 'bold' : 'normal',
    }).setOrigin(0, 0.5).setDepth(UI_DEPTH.CONTENT_2);
    this.elements.push(t);

    const hit = this.add.rectangle(x, y, w, h, COLORS.BLACK, 0)
      .setDepth(UI_DEPTH.CONTENT_3).setInteractive({ useHandCursor: true });
    hit.on('pointerdown', () => {
      if (this.category !== tab.key) {
        this.applyFilter(tab.key);
        this.drawList();
      }
    });
    this.elements.push(hit);
  }

  /** 通用按钮：切角板块 + 左侧亮金竖条 + 悬停提亮（与主菜单按钮同一套） */
  private drawButton(x: number, y: number, w: number, h: number, label: string, color: number, onClick: () => void): void {
    const g = this.add.graphics().setDepth(UI_DEPTH.CONTENT);
    const paint = (hover: boolean): void => {
      g.clear();
      paintChamfer(g, x - w / 2, y - h / 2, w, h, {
        cut: 8,
        fill: CINE_INK,
        fillAlpha: hover ? 0.98 : 0.9,
        stroke: hover ? CINE_GOLD_HEX : 0x8f8979,
        strokeAlpha: hover ? 0.9 : 0.42,
        lineWidth: hover ? 1.4 : 1,
      });
      g.fillStyle(hover ? CINE_BRIGHT_GOLD_HEX : CINE_GOLD_HEX, hover ? 1 : 0.72);
      g.fillRect(x - w / 2, y - h / 2 + 8, 2.4, h - 16);
      // 悬停时板内一层极淡的金色斜光，不改变文字对比
      if (hover) {
        g.fillStyle(CINE_GOLD_HEX, 0.10);
        g.fillTriangle(
          x - w / 2 + 3, y - h / 2,
          x + w / 2, y - h / 2,
          x - w / 2 + 3, y + h / 2,
        );
      }
      void color;
    };
    paint(false);
    this.elements.push(g);

    const t = this.add.text(x, y, label, {
      fontFamily: CINE_FONT,
      fontSize: '14px',
      color: CINE_IVORY,
      fontStyle: 'bold',
    }).setOrigin(0.5).setDepth(UI_DEPTH.CONTENT_2);
    this.elements.push(t);

    const hit = this.add.rectangle(x, y, w, h, COLORS.BLACK, 0)
      .setDepth(UI_DEPTH.CONTENT_3).setInteractive({ useHandCursor: true });
    hit.on('pointerover', () => { paint(true); t.setColor(CINE_BRIGHT_GOLD); });
    hit.on('pointerout', () => { paint(false); t.setColor(CINE_IVORY); });
    hit.on('pointerdown', onClick);
    this.elements.push(hit);
  }

  /** 列表区：切角墨板 + 金线，行选中用左侧亮金竖条（不再是圆角高亮块） */
  private drawListPanel(x: number, y: number, w: number, h: number, cols: number): void {
    this.addStelePlate(x, y, w, h);

    const pad = 8;
    const innerW = w - pad * 2;
    const innerH = h - pad * 2;
    const visibleRows = Math.max(1, Math.floor(innerH / ROW_H));
    const maxScroll = Math.max(0, Math.ceil(this.filtered.length / cols) - visibleRows);
    this.scrollOffset = Phaser.Math.Clamp(this.scrollOffset, 0, maxScroll);
    this.listRect = { x, y, w, h, cols, visibleRows };

    const colW = innerW / cols;
    const start = this.scrollOffset * cols;
    const total = Math.min(this.filtered.length, start + visibleRows * cols);

    for (let i = start; i < total; i++) {
      const entry = this.filtered[i];
      const rel = i - start;
      const col = rel % cols;
      const row = Math.floor(rel / cols);
      const ix = x + pad + col * colW;
      const iy = y + pad + row * ROW_H;
      const selected = i === this.selectedIndex;

      const rowG = this.add.graphics().setDepth(UI_DEPTH.CONTENT);
      if (selected) {
        paintChamfer(rowG, ix + 2, iy + 2, colW - 6, ROW_H - 4, {
          cut: 5,
          fill: 0x1b1a15,
          fillAlpha: 0.95,
          stroke: CINE_GOLD_HEX,
          strokeAlpha: 0.6,
          lineWidth: 1,
          shadow: false,
        });
        rowG.fillStyle(CINE_BRIGHT_GOLD_HEX, 0.95);
        rowG.fillRect(ix + 2, iy + 5, 2.2, ROW_H - 10);
      } else {
        // 未选中不铺底色：一整列色块会把金线体系压成"蓝玻璃卡片"，
        // 只用一条极淡的分隔线定位行。
        rowG.fillStyle(COLORS.WHITE, 0.035);
        rowG.fillRect(ix + 2, iy + ROW_H - 3, colW - 6, 1);
      }
      this.elements.push(rowG);

      // 列表行图标：法术用专属法器图、法宝/灵宝用专属器物图（替代无五行白圆点与灵宝紫圆点），
      // 妖兽有五行挂五行纹章，无五行门派精英用暖金小剑纹替代红点。
      const spellUpg = entry.category === 'spell' ? entry.upg : undefined;
      const entryEmblem = entry.element && entry.element !== 'none'
        ? emblemTexture(this, entry.element) : null;
      let textX = ix + 28;
      if (spellUpg) {
        const icon = this.add.image(ix + 17, iy + ROW_H / 2, upgradeIcon(this, spellUpg).tex)
          .setDisplaySize(20, 20)
          .setAlpha(selected ? 1 : 0.88)
          .setDepth(UI_DEPTH.CONTENT_2);
        this.elements.push(icon);
        textX = ix + 31;
      } else if (entry.category === 'item' && entry.id.startsWith('treasure_')) {
        const icon = this.add.image(ix + 17, iy + ROW_H / 2, treasureIconTexture(this, entry.id.slice('treasure_'.length)))
          .setDisplaySize(20, 20)
          .setAlpha(selected ? 1 : 0.9)
          .setDepth(UI_DEPTH.CONTENT_2);
        this.elements.push(icon);
        textX = ix + 31;
      } else if (entry.category === 'spirit' && entry.id.startsWith('spirit_')) {
        const icon = this.add.image(ix + 17, iy + ROW_H / 2, spiritTreasureIconTexture(this, entry.id.slice('spirit_'.length) as SpiritTreasureId))
          .setDisplaySize(21, 21)
          .setAlpha(selected ? 1 : 0.92)
          .setDepth(UI_DEPTH.CONTENT_2);
        this.elements.push(icon);
        textX = ix + 32;
      } else if (entryEmblem) {
        const seal = this.add.image(ix + 15, iy + ROW_H / 2, entryEmblem)
          .setDisplaySize(18, 18)
          .setAlpha(selected ? 1 : 0.78)
          .setDepth(UI_DEPTH.CONTENT_2);
        this.elements.push(seal);
      } else {
        const swordIcon = this.add.image(ix + 15, iy + ROW_H / 2, glyphTexture(this, 'metal'))
          .setDisplaySize(14, 14)
          .setTint(0xc9a86a)
          .setAlpha(selected ? 0.95 : 0.65)
          .setDepth(UI_DEPTH.CONTENT_2);
        this.elements.push(swordIcon);
      }

      const t = this.add.text(textX, iy + ROW_H / 2, entry.name, {
        fontFamily: CINE_FONT,
        fontSize: cols > 1 ? '12px' : '13px',
        color: selected ? CINE_BRIGHT_GOLD : '#c9c4b5',
        fontStyle: selected ? 'bold' : 'normal',
      }).setOrigin(0, 0.5).setDepth(UI_DEPTH.CONTENT_2);
      this.elements.push(t);

      const hit = this.add.rectangle(ix + colW / 2, iy + ROW_H / 2, colW - 6, ROW_H - 4, COLORS.BLACK, 0)
        .setDepth(UI_DEPTH.CONTENT_3).setInteractive({ useHandCursor: true });
      hit.on('pointerdown', () => {
        this.selectedIndex = i;
        this.detailScrollOffset = 0;
        this.drawList();
      });
      this.elements.push(hit);
    }

    // 滚动条：暗金细轨
    if (maxScroll > 0) {
      const trackH = innerH - 8;
      const trackX = x + w - 6;
      const thumbH = Math.max(24, trackH * (visibleRows / Math.ceil(this.filtered.length / cols)));
      const thumbY = y + pad + 4 + (trackH - thumbH) * (this.scrollOffset / maxScroll);
      const sb = this.add.graphics().setDepth(UI_DEPTH.CONTENT_2);
      sb.fillStyle(0x000000, 0.4);
      sb.fillRect(trackX - 1, y + pad + 4, 2, trackH);
      sb.fillStyle(CINE_GOLD_HEX, 0.6);
      sb.fillRect(trackX - 1.5, thumbY, 3, thumbH);
      this.elements.push(sb);
    }
  }

  /**
   * 详情区：预览窗 + 名称 + 属性网格 + 正文 + 出没/掉落。
   *
   * 改造前是一列「种类 / 五行 / 生命 / 伤害 / …」的纯文本，七行字占掉左半边，
   * 右半边和下半屏全空（桌面端下方约 200px 空白），预览框 96×96 里主体只占 40%。
   * 现在：
   *   1. 预览 140×140（纹理是烘焙位图，放大只是 setScale，不会糊）；
   *   2. 数值属性进 2×3 网格（短字段），长文案（特性 / 配方 / 描述）仍走正文；
   *   3. 右下角补「出没 / 掉落」两行 —— 数据来自 GameScene 的刷新与掉落逻辑。
   */
  private drawDetailPanel(x: number, y: number, w: number, h: number): void {
    this.addStelePlate(x, y, w, h);

    const entry = this.filtered[this.selectedIndex];
    if (!entry) return;

    const accent = this.entryColor(entry);
    const isWide = w > 420;
    const padX = isWide ? 20 : 14;
    const padY = isWide ? 20 : 12;
    // 矮屏再把预览压到 76：多出的约 20px 给正文首屏，不缩列表可读性。
    const compact = !isWide && h < 380;
    const previewSize = Math.min(isWide ? 160 : (compact ? 76 : 96), h - 40);

    // 右下「出没 / 掉落」预留高度。移动端按实际折行数计算并左对齐，
    // 不再让长掉落文案一行顶到面板外或压住正文。
    const rawFootRows: string[] = [];
    if (entry.spawn) rawFootRows.push(`出没：${entry.spawn}`);
    if (entry.drop) rawFootRows.push(`掉落：${entry.drop}`);
    if (entry.foot) rawFootRows.push(...entry.foot);
    const footCols = Math.max(14, Math.floor((w - padX * 2) / (11 * 1.08)));
    const footRows = isWide
      ? rawFootRows
      : rawFootRows.flatMap(row => wrapByChars(row, footCols).split('\n'));
    const footLineH = isWide ? 17 : 14;
    const footH = footRows.length > 0 ? footRows.length * footLineH + 12 : 0;
    // 桌面端成长说明单独占一条；移动端并入可滚动正文，避免底部信息堆两层。
    const growthCols = Math.max(12, Math.floor((w - padX * 2) / (10 * 1.08)));
    let growthLines: string[] = [];
    if (isWide && entry.growth) {
      const raw = wrapByChars(`※ 成长：${entry.growth}`, growthCols).split('\n');
      growthLines = raw.slice(0, 2);
      if (raw.length > growthLines.length) growthLines[growthLines.length - 1] += '…';
    }
    const growthH = growthLines.length > 0 ? growthLines.length * 13 + 6 : 0;
    const footTop = y + h - 12 - footH - growthH;

    // 背景水印已去掉：法宝/妖兽的美术底是深色块，tint 之后像一片脏斑；
    // 电影风靠背景的月、山脊与胶片颗粒撑质感就够了。

    // ---- 预览窗：切角墨盒 + 金线，底部一层元素色地台 ----
    const pvX = x + padX;
    const pvY = y + padY;
    const pv = this.add.graphics().setDepth(UI_DEPTH.CONTENT);
    // 妖兽 / 人形怪 / 神使预览窗统一用宣纸底，与它们在战场上的真实背景一致；
    // 暗底只留给法宝 / 法术（亮色图标）。
    const onPaper = entry.category === 'enemy';
    paintChamfer(pv, pvX, pvY, previewSize, previewSize, {
      cut: 9,
      fill: onPaper ? 0xd8ceb8 : 0x080c0d,
      fillAlpha: onPaper ? 0.97 : 0.92,
      stroke: CINE_GOLD_HEX,
      strokeAlpha: onPaper ? 0.55 : 0.34,
      lineWidth: 1,
      shadow: false,
    });
    // 底部元素色地台
    pv.fillStyle(accent, onPaper ? 0.12 : 0.16);
    pv.fillEllipse(pvX + previewSize / 2, pvY + previewSize - 16, previewSize * 0.62, 12);
    // 左上角一道元素色短饰线：五行身份的唯一彩色锚点
    pv.fillStyle(accent, 0.8);
    pv.fillRect(pvX + 1, pvY + 8, 2.2, previewSize * 0.34);
    // 法宝 / 灵宝 / 法术深色预览框：不铺黑三角墨山（曾把宝刀衬得像插在土坡上），改画墨金双环法阵地台
    if (!onPaper) {
      const rcx = pvX + previewSize / 2;
      const rcy = pvY + previewSize / 2 - 2;
      pv.lineStyle(1, CINE_GOLD_HEX, 0.24);
      pv.strokeCircle(rcx, rcy, previewSize * 0.36);
      pv.lineStyle(1, CINE_GOLD_HEX, 0.13);
      pv.strokeCircle(rcx, rcy, previewSize * 0.29);
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2;
        pv.fillStyle(CINE_GOLD_HEX, k % 2 === 0 ? 0.42 : 0.24);
        pv.fillCircle(rcx + Math.cos(a) * previewSize * 0.36, rcy + Math.sin(a) * previewSize * 0.36, 1.4);
      }
    }
    this.elements.push(pv);

    const pvCenterX = pvX + previewSize / 2;
    const art = this.previewArt(entry);
    const img = this.add.image(pvCenterX, pvY, art.texture)
      .setDepth(UI_DEPTH.CONTENT_2)
      .setTint(art.tint);
    // 按**可见内容**的包围盒缩放，而不是按纹理尺寸：
    // 妖兽纹理为了容纳耳朵/翅膀留了 40% 透明边，按纹理缩放时主体只占框内 4 成，
    // 看起来像「框很大、兽很小」。地台之上对齐内容底边。
    const box = this.artBox(art.texture);
    const fit = previewSize * (entry.category === 'spirit' ? 0.92 : entry.category === 'item' ? 0.86 : 0.8);
    const s = Math.min(fit / box.w, fit / box.h);
    img.setScale(s);
    img.setPosition(
      pvCenterX - box.cx * s,
      pvY + previewSize - 18 - (box.cy + box.h / 2) * s,
    );
    this.elements.push(img);

    // ---- 名称与分类 ----
    const textX = pvX + previewSize + 18;
    const name = this.add.text(textX, pvY + (isWide ? 0 : -2), entry.name, {
      fontFamily: CINE_DISPLAY_FONT,
      fontSize: isWide ? '26px' : (compact ? '19px' : '23px'),
      color: CINE_BRIGHT_GOLD,
    }).setShadow(0, 2, '#000000', 8).setDepth(UI_DEPTH.CONTENT_2);
    this.elements.push(name);

    const tags: { text: string; color: number; element?: Element }[] = [];
    if (entry.element) tags.push({ text: entry.element === 'none' ? '无相' : (ELEMENT_NAMES[entry.element] ?? ''), color: entry.element === 'none' ? 0x9a9488 : ELEMENT_COLORS[entry.element], element: entry.element });
    if (entry.grade) tags.push({ text: GRADE_NAMES[entry.grade], color: GRADE_COLORS[entry.grade] });
    if (entry.category === 'spirit') tags.push({ text: '先天灵宝', color: 0xd8b574 });
    if (entry.id.startsWith('envoy_')) tags.push({ text: '天劫神使', color: COLORS.DANGER });
    if (tags.length === 0) {
      // 没有五行 / 品级的条目：按身份给标签
      const label =
        entry.id === 'disciple' ? '门派精英'
          : entry.id === 'inner_disciple' ? '内门执事'
          : entry.id === 'ancestor' ? '复仇首领'
            : entry.id === 'godhand' ? '最终首领'
              : entry.id === 'wooddragon' ? '召唤物'
                : '';
      if (label) tags.push({ text: label, color: COLORS.DANGER });
    }

    let tagX = textX;
    const tagY = pvY + (compact ? 34 : 40);
    for (const tag of tags) {
      if (!tag.text) continue;
      const isElemTag = !!tag.element && tag.element !== 'none';
      const emblemW = isElemTag ? 22 : 0;
      const tw = tag.text.length * 13 + 16 + emblemW;
      const tg = this.add.graphics().setDepth(UI_DEPTH.CONTENT_2);
      // 标签也从圆角胶囊改成切角小牌：整屏不能只有它还是"圆角"语言
      paintChamfer(tg, tagX, tagY, tw, 20, {
        cut: 5,
        fill: tag.color,
        fillAlpha: 0.12,
        stroke: tag.color,
        strokeAlpha: 0.55,
        lineWidth: 1,
        shadow: false,
      });
      this.elements.push(tg);
      if (isElemTag) {
        const tex = emblemTexture(this, tag.element!);
        if (tex) {
          this.elements.push(this.add.image(tagX + 14, tagY + 10, tex)
            .setDisplaySize(16, 16).setDepth(UI_DEPTH.CONTENT_2));
        }
      }
      this.elements.push(this.add.text(tagX + emblemW + (tw - emblemW) / 2, tagY + 10, tag.text, {
        fontFamily: CINE_FONT,
        fontSize: '11px',
        color: '#' + tag.color.toString(16).padStart(6, '0'),
      }).setOrigin(0.5).setDepth(UI_DEPTH.CONTENT_2));
      tagX += tw + 8;
    }

    // ---- 拆分 details：短字段进网格，长文案进正文 ----
    // 全部条目都是「键：值」格式；没有冒号的行整行当正文。
    const pairs: { key: string; value: string }[] = [];
    for (const d of entry.details) {
      const i = d.indexOf('：');
      if (i > 0) pairs.push({ key: d.slice(0, i), value: d.slice(i + 1) });
      else pairs.push({ key: '', value: d });
    }
    // 「种类：妖兔」「种类：神之手（最终首领）」这类与标题重复的，直接丢
    const kept = pairs.filter(p => !(
      (p.key === '种类' || p.key === '名称')
      && (p.value === entry.name || p.value.startsWith(entry.name))
    ));
    // 长值（如「门派弟子（精英怪）」）留在正文，塞进网格会顶到隔壁列
    const gridItems = kept.filter(p => GRID_KEYS.has(p.key) && p.value.length <= 6).slice(0, 6);
    // 被克属性：反查 OVERCOMES（谁的克对象是它）。纯派生值，不另写文案。
    if (entry.category === 'enemy' && entry.element && entry.element !== 'none' && gridItems.length < 6) {
      const eater = (Object.keys(OVERCOMES) as (keyof typeof OVERCOMES)[]).find(k => OVERCOMES[k] === entry.element);
      if (eater) gridItems.push({ key: '被克', value: ELEMENT_NAMES[eater] });
    }
    const bareTreasureId = entry.category === 'item' && entry.id.startsWith('treasure_')
      ? entry.id.slice('treasure_'.length) : '';
    const craftRecipe = bareTreasureId ? RECIPES.find(r => r.resultId === bareTreasureId) : undefined;
    const usedInRecipes = bareTreasureId
      ? RECIPES.filter(r => r.materials.some(m => m.id === bareTreasureId)) : [];
    const bodyLines = kept
      .filter(p => !gridItems.includes(p)
        && !(p.key === '合成配方' && !!craftRecipe)
        && !(p.key === '可用于合成' && usedInRecipes.length > 0))
      .map(p => (p.key ? `${p.key}：${p.value}` : p.value));
    if (!isWide && entry.growth) bodyLines.push(`※ 成长：${entry.growth}`);

    const fontSize = isWide ? 14 : 12;
    const lineSpacing = isWide ? 8 : 6;
    const lineH = fontSize * 1.35 + lineSpacing;
    // 1.08 而不是 1.02：中文标点与字母数字混排时，按字号正好乘出来的列宽会把行尾顶到边框上
    const wrapCols = Math.max(8, Math.floor((w - padX * 2) / (fontSize * 1.08)));
    const wrapped: string[] = [];
    for (const t of bodyLines) wrapped.push(...wrapByChars(t, wrapCols).split('\n'));

    const headerGap = compact ? 10 : 14;
    const divY = pvY + previewSize + headerGap;
    const dv = this.add.graphics().setDepth(UI_DEPTH.CONTENT);
    dv.lineStyle(1, CINE_GOLD_HEX, 0.18);
    dv.beginPath();
    dv.moveTo(x + padX, divY);
    dv.lineTo(x + w - padX, divY);
    dv.strokePath();
    this.elements.push(dv);

    // 右下「出没 / 掉落」预留高度（上面已算好 footRows / footH / footTop）
    const contentTop = divY + headerGap;
    // 移动端始终把详情正文装进带裁剪窗口的容器，独立滚动；
    // 桌面端格子和文字仍直接按固定面板排布，不改动原来的视觉层次。
    const detailContent = isWide ? null : this.add.container(0, 0).setDepth(UI_DEPTH.CONTENT);
    const addContent = (obj: Phaser.GameObjects.GameObject): void => {
      if (detailContent) detailContent.add(obj);
      else this.elements.push(obj);
    };

    // 网格：桌面 3 列，窄屏 2 列（每格约 160px，标签 + 数值不再互相挤压）。
    const cols = isWide ? (w >= 380 ? 3 : 2) : 2;
    const cellW = (w - padX * 2) / cols;
    const rowH = isWide ? 32 : (compact ? 26 : 28);
    const gridRows = Math.ceil(gridItems.length / cols);
    const gridH = gridRows > 0 ? gridRows * rowH : 0;
    const availH = footTop - contentTop;
    // 桌面正文放不下时退回纯文本；移动端有独立滚动，保留表格结构。
    const useGrid = gridItems.length >= 2
      && (!isWide || gridH + 10 + lineH <= availH || wrapped.length <= 2);

    // 退回纯文本时必须把网格字段并回正文 —— 否则生命 / 伤害等数值会整块消失
    if (!useGrid) {
      wrapped.length = 0;
      const lines = [
        ...gridItems.map(p => (p.key ? `${p.key}：${p.value}` : p.value)),
        ...bodyLines,
      ];
      for (const t of lines) wrapped.push(...wrapByChars(t, wrapCols).split('\n'));
    }

    let bodyTop = contentTop;
    if (useGrid) {
      const gridGfx = this.add.graphics().setDepth(UI_DEPTH.CONTENT);
      for (let r = 1; r < gridRows; r++) {
        const ly = contentTop + r * rowH - 3;
        gridGfx.lineStyle(1, CINE_GOLD_HEX, 0.10);
        gridGfx.beginPath();
        gridGfx.moveTo(x + padX, ly);
        gridGfx.lineTo(x + w - padX, ly);
        gridGfx.strokePath();
      }
      addContent(gridGfx);

      gridItems.forEach((item, i) => {
        const col = i % cols;
        const row = Math.floor(i / cols);
        const cxx = x + padX + col * cellW;
        const cyy = contentTop + row * rowH;
        const labelDy = rowH >= 32 ? 8 : 6;
        const valueDy = rowH >= 32 ? 4 : 2;
        addContent(this.add.text(cxx, cyy + labelDy, item.key, {
          fontFamily: CINE_FONT,
          fontSize: '10px',
          color: CINE_DIM,
        }).setDepth(UI_DEPTH.CONTENT));
        addContent(this.add.text(cxx + 54, cyy + valueDy, item.value, {
          fontFamily: CINE_FONT,
          fontSize: isWide ? '16px' : '14px',
          color: CINE_IVORY,
          fontStyle: 'bold',
        }).setDepth(UI_DEPTH.CONTENT_2));
      });
      bodyTop = contentTop + gridH + 10;
    }

    // ---- 正文（特性 / 描述 / 配方…）----
    let contentBottom = bodyTop;
    if (wrapped.length > 0) {
      let shown = wrapped;
      if (isWide) {
        const maxLines = Math.max(1, Math.floor((footTop - 6 - bodyTop) / lineH));
        shown = wrapped.slice(0, Math.max(1, maxLines));
        if (wrapped.length > shown.length) {
          shown = [...shown];
          shown[shown.length - 1] = shown[shown.length - 1].replace(/。?$/, '') + '…';
        }
      }
      addContent(this.add.text(x + padX, bodyTop, shown.join('\n'), {
        fontFamily: CINE_FONT,
        fontSize: `${fontSize}px`,
        color: '#c9c4b5',
        lineSpacing,
      }).setDepth(UI_DEPTH.CONTENT));
      contentBottom = bodyTop + shown.length * lineH;
    }

    if (bareTreasureId) {
      const boxW = w - padX * 2;
      const innerL = x + padX;

      if (isWide) {
        // 横屏：把谱系卡放进图标右侧「标签下方 → 分隔线上方」的留白区，正文与描述完全不被挤压
        const textX = pvX + previewSize + 18;
        const visX = textX;
        const visW = (x + w - padX) - visX;
        const visY = tagY + 28;
        const cardH = Math.min(78, divY - 8 - visY);
        const l1 = entry.grade === 'mortal' ? '凡品法宝 · 不参与三才合成' : '天品法宝 · 合成谱系的终点';
        const l2 = entry.grade === 'mortal' ? '可开局过渡装备，亦可在特殊坊市熔铸换业值。' : '属性凝练已臻圆满，可留作主力佩戴。';

        if (cardH >= 54) {
          const bg = this.add.graphics().setDepth(UI_DEPTH.CONTENT);
          paintChamfer(bg, visX, visY, visW, cardH, {
            cut: 6, fill: 0x0c0b09, fillAlpha: 0.46, stroke: CINE_GOLD_HEX, strokeAlpha: 0.26, lineWidth: 1, shadow: false,
          });
          addContent(bg);

          if (craftRecipe) {
            bg.fillStyle(0xc94f3a, 0.88);
            bg.fillRect(visX + 8, visY + 8, 2, 11);
            addContent(this.add.text(visX + 14, visY + 7, '合成配方', {
              fontFamily: CINE_FONT, fontSize: '10px', color: CINE_GOLD, fontStyle: 'bold',
            }).setOrigin(0, 0).setDepth(UI_DEPTH.CONTENT_2));

            const mats = craftRecipe.materials;
            const cy = visY + 37;
            // 中部器物链：材料图 + 加号 → 产物金框图 + 产物名
            const rawNeed = mats.length * 25 + (mats.length - 1) * 13 + 32 + 30 + 8 + craftRecipe.resultName.length * 12;
            const unit = Math.min(1, (visW - 24) / rawNeed);
            let cx = visX + 13 + Math.max(0, (visW - 24 - rawNeed * unit) / 2);
            mats.forEach((m, idx) => {
              addContent(this.add.image(cx + 12.5 * unit, cy, treasureIconTexture(this, m.id))
                .setDisplaySize(24 * unit, 24 * unit).setDepth(UI_DEPTH.CONTENT_2));
              cx += 25 * unit;
              if (idx < mats.length - 1) {
                addContent(this.add.text(cx + 6.5 * unit, cy, '+', {
                  fontFamily: CINE_FONT, fontSize: `${Math.max(10, Math.round(12 * unit))}px`, color: CINE_GOLD,
                }).setOrigin(0.5).setDepth(UI_DEPTH.CONTENT_2));
                cx += 13 * unit;
              }
            });
            const arG = this.add.graphics().setDepth(UI_DEPTH.CONTENT_2);
            arG.lineStyle(1.5, CINE_BRIGHT_GOLD_HEX, 0.9);
            const arY = cy;
            arG.beginPath();
            arG.moveTo(cx + 2 * unit, arY); arG.lineTo(cx + 18 * unit, arY);
            arG.moveTo(cx + 13 * unit, arY - 4); arG.lineTo(cx + 18 * unit, arY); arG.lineTo(cx + 13 * unit, arY + 4);
            arG.strokePath();
            addContent(arG);
            cx += 32 * unit;
            const ringG = this.add.graphics().setDepth(UI_DEPTH.CONTENT);
            paintChamfer(ringG, cx, cy - 15, 30, 30, {
              cut: 5, fill: 0x1b160d, fillAlpha: 0.95, stroke: CINE_BRIGHT_GOLD_HEX, strokeAlpha: 0.8, lineWidth: 1.2, shadow: false,
            });
            addContent(ringG);
            addContent(this.add.image(cx + 15, cy, treasureIconTexture(this, craftRecipe.resultId))
              .setDisplaySize(25, 25).setDepth(UI_DEPTH.CONTENT_2));
            const resName = TREASURE_POOL.find(tp => tp.id === craftRecipe.resultId)?.name ?? craftRecipe.resultName;
            addContent(this.add.text(cx + 34, cy, resName, {
              fontFamily: CINE_FONT, fontSize: '11.5px', color: CINE_BRIGHT_GOLD, fontStyle: 'bold',
            }).setOrigin(0, 0.5).setDepth(UI_DEPTH.CONTENT_2));

            // 底部左侧材料名清单，右侧可合产物小牌（若两者同时存在则同行左右分区）
            const names = mats.map(m => `${m.count}×${TREASURE_POOL.find(tp => tp.id === m.id)?.name ?? m.id}`).join(' ');
            addContent(this.add.text(visX + 12, visY + cardH - 20, names, {
              fontFamily: CINE_FONT, fontSize: '10px', color: '#bdb4a0',
            }).setOrigin(0, 0).setDepth(UI_DEPTH.CONTENT_2));

            if (usedInRecipes.length > 0) {
              let rx = visX + visW - 10;
              // 右侧紧凑放一个「可合」chip 防止与左侧材料名重叠
              const r0 = usedInRecipes[0];
              const rn0 = TREASURE_POOL.find(tp => tp.id === r0.resultId)?.name ?? r0.resultName;
              const cw = Math.ceil(rn0.length * 10 + 40);
              const chipX = Math.max(rx - cw - 34, visX + visW * 0.56);
              if (chipX > visX + names.length * 10 + 18) {
                addContent(this.add.text(chipX - 32, visY + cardH - 19, '可合', {
                  fontFamily: CINE_FONT, fontSize: '10px', color: CINE_GOLD,
                }).setOrigin(0, 0).setDepth(UI_DEPTH.CONTENT_2));
                const cg = this.add.graphics().setDepth(UI_DEPTH.CONTENT);
                paintChamfer(cg, chipX, visY + cardH - 22, cw - 4, 18, {
                  cut: 4, fill: 0x12100c, fillAlpha: 0.7, stroke: CINE_GOLD_HEX, strokeAlpha: 0.26, lineWidth: 1, shadow: false,
                });
                addContent(cg);
                addContent(this.add.image(chipX + 11, visY + cardH - 13, treasureIconTexture(this, r0.resultId))
                  .setDisplaySize(14, 14).setDepth(UI_DEPTH.CONTENT_2));
                addContent(this.add.text(chipX + 20, visY + cardH - 13, rn0, {
                  fontFamily: CINE_FONT, fontSize: '10px', color: '#e2d8c0',
                }).setOrigin(0, 0.5).setDepth(UI_DEPTH.CONTENT_2));
              }
            }
          } else if (usedInRecipes.length > 0) {
            bg.fillStyle(0xc94f3a, 0.88);
            bg.fillRect(visX + 8, visY + 10, 2, 11);
            addContent(this.add.text(visX + 14, visY + 9, '可用于合成', {
              fontFamily: CINE_FONT, fontSize: '10.5px', color: CINE_GOLD, fontStyle: 'bold',
            }).setOrigin(0, 0).setDepth(UI_DEPTH.CONTENT_2));
            let cx0 = visX + 14;
            const chipCy = visY + cardH * 0.62;
            for (const r of usedInRecipes.slice(0, 3)) {
              const name = TREASURE_POOL.find(tp => tp.id === r.resultId)?.name ?? r.resultName;
              const cw = Math.ceil(name.length * 11 + 42);
              if (cx0 + cw > visX + visW - 8) break;
              const cg = this.add.graphics().setDepth(UI_DEPTH.CONTENT);
              paintChamfer(cg, cx0, chipCy - 13, cw, 26, {
                cut: 5, fill: 0x12100c, fillAlpha: 0.7, stroke: CINE_GOLD_HEX, strokeAlpha: 0.26, lineWidth: 1, shadow: false,
              });
              addContent(cg);
              addContent(this.add.image(cx0 + 16, chipCy, treasureIconTexture(this, r.resultId))
                .setDisplaySize(20, 20).setDepth(UI_DEPTH.CONTENT_2));
              addContent(this.add.text(cx0 + 30, chipCy, name, {
                fontFamily: CINE_FONT, fontSize: '11px', color: '#e2d8c0',
              }).setOrigin(0, 0.5).setDepth(UI_DEPTH.CONTENT_2));
              cx0 += cw + 10;
            }
          } else {
            bg.fillStyle(0xc94f3a, 0.85);
            bg.fillRect(visX + 8, visY + 12, 2, cardH - 24);
            addContent(this.add.text(visX + 20, visY + 11, l1, {
              fontFamily: CINE_FONT, fontSize: '11.5px', color: CINE_GOLD, fontStyle: 'bold',
            }).setOrigin(0, 0).setDepth(UI_DEPTH.CONTENT_2));
            addContent(this.add.text(visX + 20, visY + 34, l2, {
              fontFamily: CINE_FONT, fontSize: '10.5px', color: '#c6bda7',
            }).setOrigin(0, 0).setDepth(UI_DEPTH.CONTENT_2));
          }
        }
      } else {
    // ---- 法宝合成谱系图解 / 可合成产物牌 / 品阶札记（真实 RECIPES 驱动，器物图直观可读）----
      const boxW = w - padX * 2;
      const innerL = x + padX;

      // A. 合成配方图解卡：材料器物小图标 + 加号 → 本法宝金框图标，下方附材料名称行
      if (craftRecipe) {
        const names = craftRecipe.materials.map(m => {
          const mat = TREASURE_POOL.find(tp => tp.id === m.id);
          return `${m.count}×${mat?.name ?? m.id}`;
        }).join('  ');
        const nameCols = Math.max(8, Math.floor((boxW - 26) / (10 * 1.08)));
        const nameLines = wrapByChars(names, nameCols).split('\n').slice(0, 2);
        const chainH = 50 + nameLines.length * 14 + 6;
        const topY = contentBottom + 6;
        if (!isWide || topY + chainH <= footTop - 6) {
          const bg = this.add.graphics().setDepth(UI_DEPTH.CONTENT);
          paintChamfer(bg, innerL, topY, boxW, chainH, {
            cut: 6, fill: 0x0c0b09, fillAlpha: 0.46, stroke: CINE_GOLD_HEX, strokeAlpha: 0.26, lineWidth: 1, shadow: false,
          });
          bg.fillStyle(0xc94f3a, 0.88);
          bg.fillRect(innerL + 8, topY + 8, 2, 11);
          addContent(bg);
          addContent(this.add.text(innerL + 14, topY + 7, '合成配方', {
            fontFamily: CINE_FONT, fontSize: '10px', color: CINE_GOLD, fontStyle: 'bold',
          }).setOrigin(0, 0).setDepth(UI_DEPTH.CONTENT_2));

          const mats = craftRecipe.materials;
          const availW = boxW - 28;
          const rawNeed = mats.length * 26 + (mats.length - 1) * 14 + 34 + 28;
          const unit = Math.min(1, availW / rawNeed);
          const needW = rawNeed * unit;
          let curX = innerL + 14 + Math.max(0, (availW - needW) / 2);
          const iconCy = topY + 34;
          mats.forEach((m, idx) => {
            const cxIcon = curX + 13 * unit;
            const mi = this.add.image(cxIcon, iconCy, treasureIconTexture(this, m.id))
              .setDisplaySize(24 * unit, 24 * unit).setDepth(UI_DEPTH.CONTENT_2);
            addContent(mi);
            curX += 26 * unit;
            if (idx < mats.length - 1) {
              const lx = curX + 7 * unit;
              const plus = this.add.graphics().setDepth(UI_DEPTH.CONTENT_2);
              plus.lineStyle(1.4, CINE_GOLD_HEX, 0.85);
              plus.beginPath();
              plus.moveTo(lx - 3.5, iconCy); plus.lineTo(lx + 3.5, iconCy);
              plus.moveTo(lx, iconCy - 3.5); plus.lineTo(lx, iconCy + 3.5);
              plus.strokePath();
              addContent(plus);
              curX += 14 * unit;
            }
          });
          // 金线箭号 → 产物
          const arX0 = curX + 5;
          const arY = iconCy;
          const arG = this.add.graphics().setDepth(UI_DEPTH.CONTENT_2);
          arG.lineStyle(1.5, CINE_BRIGHT_GOLD_HEX, 0.9);
          arG.beginPath();
          arG.moveTo(arX0, arY); arG.lineTo(arX0 + 16, arY);
          arG.moveTo(arX0 + 12, arY - 4); arG.lineTo(arX0 + 16, arY); arG.lineTo(arX0 + 12, arY + 4);
          arG.strokePath();
          addContent(arG);
          curX += 34 * unit;
          const resX = curX + 14;
          const ringG = this.add.graphics().setDepth(UI_DEPTH.CONTENT);
          paintChamfer(ringG, curX, iconCy - 15, 30, 30, {
            cut: 5, fill: 0x1b160d, fillAlpha: 0.95, stroke: CINE_BRIGHT_GOLD_HEX, strokeAlpha: 0.8, lineWidth: 1.2, shadow: false,
          });
          addContent(ringG);
          addContent(this.add.image(resX, iconCy, treasureIconTexture(this, craftRecipe.resultId))
            .setDisplaySize(25, 25).setDepth(UI_DEPTH.CONTENT_2));

          addContent(this.add.text(innerL + 13, topY + 48, nameLines.join('\n'), {
            fontFamily: CINE_FONT, fontSize: '10px', color: '#bdb4a0', lineSpacing: 2,
          }).setDepth(UI_DEPTH.CONTENT_2));
          contentBottom = topY + chainH;
        }
      }

      // B. 可用于合成：一枚小标签 + 横向产物牌（图标 + 名称）
      if (usedInRecipes.length > 0) {
        const chipsH = 28;
        const rowHNeed = 24 + chipsH + 8;
        const topY = contentBottom + 6;
        if (!isWide || topY + rowHNeed <= footTop - 6) {
          addContent(this.add.text(innerL + 2, topY + 5, '可用于合成', {
            fontFamily: CINE_FONT, fontSize: '10px', color: CINE_GOLD, fontStyle: 'bold',
          }).setDepth(UI_DEPTH.CONTENT_2));
          let cx0 = innerL + 68;
          const maxRight = innerL + boxW - 6;
          usedInRecipes.slice(0, 3).forEach((r) => {
            const name = TREASURE_POOL.find(tp => tp.id === r.resultId)?.name ?? r.resultName;
            const cw = Math.ceil(name.length * 10.5 + 40);
            if (cx0 + cw > maxRight) return;
            const cg = this.add.graphics().setDepth(UI_DEPTH.CONTENT);
            paintChamfer(cg, cx0, topY + 1, cw, chipsH, {
              cut: 5, fill: 0x12100c, fillAlpha: 0.62, stroke: CINE_GOLD_HEX, strokeAlpha: 0.24, lineWidth: 1, shadow: false,
            });
            addContent(cg);
            addContent(this.add.image(cx0 + 15, topY + 1 + chipsH / 2, treasureIconTexture(this, r.resultId))
              .setDisplaySize(20, 20).setDepth(UI_DEPTH.CONTENT_2));
            addContent(this.add.text(cx0 + 29, topY + 1 + chipsH / 2, name, {
              fontFamily: CINE_FONT, fontSize: '10.5px', color: '#e2d8c0',
            }).setOrigin(0, 0.5).setDepth(UI_DEPTH.CONTENT_2));
            cx0 += cw + 8;
          });
          contentBottom = topY + rowHNeed;
        }
      }

      // C. 无配方、无下游（凡品与终极天品等）：品阶札记切角小牌填补下半空位
      if (!craftRecipe && usedInRecipes.length === 0) {
        const l1 = entry.grade === 'mortal' ? '凡品法宝 · 不参与三才合成' : '天品法宝 · 合成谱系的终点';
        const l2 = entry.grade === 'mortal'
          ? '可作开局过渡装备，亦可在特殊坊市熔铸换业值。'
          : '属性凝练已臻圆满，可留作主力佩戴。';
        const cols2 = Math.max(10, Math.floor((boxW - 26) / (11 * 1.08)));
        const wrapped2 = `${l1}\n${l2}`.split('\n')
          .flatMap(s => wrapByChars(s, cols2).split('\n'));
        const noteH = 16 + wrapped2.length * 16 + 10;
        const topY = contentBottom + 6;
        if (!isWide || topY + noteH <= footTop - 6) {
          const ng = this.add.graphics().setDepth(UI_DEPTH.CONTENT);
          paintChamfer(ng, innerL, topY, boxW, noteH, {
            cut: 6, fill: 0x0c0b09, fillAlpha: 0.4, stroke: CINE_GOLD_HEX, strokeAlpha: 0.22, lineWidth: 1, shadow: false,
          });
          ng.fillStyle(0xc94f3a, 0.85);
          ng.fillRect(innerL + 8, topY + 10, 2, noteH - 20);
          addContent(ng);
          addContent(this.add.text(innerL + 17, topY + 8, wrapped2.join('\n'), {
            fontFamily: CINE_FONT, fontSize: '11px', color: '#c6bda7', lineSpacing: 4,
          }).setDepth(UI_DEPTH.CONTENT_2));
          contentBottom = topY + noteH;
        }
      }
      }
    }
    if (detailContent) {
      const viewportTop = contentTop - 4;
      const viewportH = Math.max(60, footTop - 10 - viewportTop);
      const totalH = contentBottom - contentTop + 10;
      this.detailScrollMax = Math.max(0, totalH - viewportH);
      this.detailScrollOffset = Phaser.Math.Clamp(this.detailScrollOffset, 0, this.detailScrollMax);
      detailContent.y = -this.detailScrollOffset;

      const maskShape = this.make.graphics({}, false);
      maskShape.fillStyle(0xffffff, 1);
      maskShape.fillRect(x + padX - 6, viewportTop, w - padX * 2 + 12, viewportH);
      detailContent.setMask(maskShape.createGeometryMask());
      this.elements.push(detailContent, maskShape);
      this.detailRect = {
        x: x + padX - 6, y: viewportTop, w: w - padX * 2 + 12, h: viewportH,
      };

      if (this.detailScrollMax > 0) {
        this.elements.push(this.add.text(x + w - padX, divY - 10, '↕ 滑动', {
          fontFamily: CINE_FONT,
          fontSize: '10px',
          color: CINE_DIM,
        }).setOrigin(1, 0.5).setDepth(UI_DEPTH.CONTENT_2));
        const sb = this.add.graphics().setDepth(UI_DEPTH.CONTENT_2);
        const trackX = x + w - 5;
        sb.fillStyle(0x000000, 0.4);
        sb.fillRect(trackX - 1, viewportTop, 2, viewportH);
        const thumbH = Math.max(24, viewportH * (viewportH / totalH));
        const thumbY = viewportTop + (viewportH - thumbH)
          * (this.detailScrollOffset / this.detailScrollMax);
        sb.fillStyle(CINE_GOLD_HEX, 0.6);
        sb.fillRect(trackX - 1.5, thumbY, 3, thumbH);
        this.elements.push(sb);
      }
    } else {
      this.detailScrollMax = 0;
      this.detailScrollOffset = 0;
      this.detailRect = { x: 0, y: 0, w: 0, h: 0 };
    }

    // ---- 左下：成长曲线（桌面端独立一条，正文被截断也不影响）----
    if (growthLines.length > 0) {
      this.elements.push(this.add.text(x + padX, footTop + 6, growthLines.join('\n'), {
        fontFamily: CINE_FONT,
        fontSize: '10px',
        color: CINE_DIM,
        lineSpacing: 3,
      }).setDepth(UI_DEPTH.CONTENT));
    }

    // ---- 底部：出没 / 掉落（桌面右对齐；移动端折行后左对齐）----
    if (footRows.length > 0) {
      const fl = this.add.graphics().setDepth(UI_DEPTH.CONTENT);
      fl.lineStyle(1, CINE_GOLD_HEX, 0.14);
      fl.beginPath();
      fl.moveTo(x + padX, footTop + 2);
      fl.lineTo(x + w - padX, footTop + 2);
      fl.strokePath();
      this.elements.push(fl);
      const footText = this.add.text(
        isWide ? x + w - padX : x + padX,
        y + h - 12,
        footRows.join('\n'), {
          fontFamily: CINE_FONT,
          fontSize: isWide ? '11px' : '10px',
          color: '#a9a49a',
          align: isWide ? 'right' : 'left',
          lineSpacing: isWide ? 6 : 2,
        },
      ).setOrigin(isWide ? 1 : 0, 1).setDepth(UI_DEPTH.CONTENT);
      this.elements.push(footText);
    }

  }

  /**
   * 纹理的**可见内容**包围盒（跳过全透明外圈）。
   *
   * 妖兽纹理按 `(radius*1.5+22)*2` 开画布，四周留了很宽的透明边（耳/翼/尖刺要放得下），
   * 直接按纹理尺寸缩放，主体只占框内 40%，预览框看着像空的。
   * 量一次缓存起来：只在切换条目时读一次 alpha 通道，不参与每帧。
   */
  private artBoxCache = new Map<string, { w: number; h: number; cx: number; cy: number }>();

  private artBox(key: string): { w: number; h: number; cx: number; cy: number } {
    const hit = this.artBoxCache.get(key);
    if (hit) return hit;
    let box: { w: number; h: number; cx: number; cy: number } | null = null;
    const src = this.textures.get(key)?.getSourceImage() as HTMLCanvasElement | undefined;
    if (src && src.width) {
      const cv = document.createElement('canvas');
      cv.width = src.width;
      cv.height = src.height;
      const ctx = cv.getContext('2d');
      if (ctx) {
        ctx.drawImage(src, 0, 0);
        const d = ctx.getImageData(0, 0, cv.width, cv.height).data;
        let minX = cv.width, minY = cv.height, maxX = -1, maxY = -1;
        for (let yy = 0; yy < cv.height; yy++) {
          for (let xx = 0; xx < cv.width; xx++) {
            if (d[(yy * cv.width + xx) * 4 + 3] > 8) {
              if (xx < minX) minX = xx;
              if (xx > maxX) maxX = xx;
              if (yy < minY) minY = yy;
              if (yy > maxY) maxY = yy;
            }
          }
        }
        if (maxX >= minX && maxY >= minY) {
          box = {
            w: maxX - minX + 1,
            h: maxY - minY + 1,
            cx: (minX + maxX) / 2 - cv.width / 2,
            cy: (minY + maxY) / 2 - cv.height / 2,
          };
        }
      }
    }
    if (!box) box = { w: 1, h: 1, cx: 0, cy: 0 };
    this.artBoxCache.set(key, box);
    return box;
  }

  /** 条目配色：妖兽按五行、法宝按品级、灵宝紫 */
  private entryColor(entry: CodexEntry): number {
    if (entry.category === 'spirit') return 0xc94f3a;
    if (entry.grade) return GRADE_COLORS[entry.grade];
    if (entry.element) return ELEMENT_COLORS[entry.element] ?? COLORS.DANGER;
    return COLORS.DANGER;
  }

  /** 预览纹理：妖兽 / 精英人形用局内烘焙形象，其余用五行纹样 */
  private previewArt(entry: CodexEntry): { texture: string; tint: number; isArt: boolean } {
    if (entry.id.startsWith('enemy_')) {
      const kind = entry.id.slice('enemy_'.length) as EnemyKind;
      if (ENEMY_DEFS[kind]) {
        return { texture: enemyPreviewTexture(this, kind), tint: 0xffffff, isArt: true };
      }
    }
    // 弟子 / 老祖：元素是随机刷的，图鉴里固定用金行（金腰带、金幡）当代表
    if (entry.id === 'disciple') {
      return { texture: disciplePreviewTexture(this, 'metal'), tint: 0xffffff, isArt: true };
    }
    if (entry.id === 'inner_disciple') {
      return { texture: disciplePreviewTexture(this, 'metal', 'inner'), tint: 0xffffff, isArt: true };
    }
    if (entry.id === 'ancestor') {
      return { texture: ancestorPreviewTexture(this, 'metal'), tint: 0xffffff, isArt: true };
    }
    // 龙形召唤物：两种变体都是局内同一份烘焙纹理，只差配色
    if (entry.id === 'wooddragon') {
      return { texture: dragonPreviewTexture(this, 'wood'), tint: 0xffffff, isArt: true };
    }
    if (entry.id === 'waterdragon') {
      return { texture: dragonPreviewTexture(this, 'water'), tint: 0xffffff, isArt: true };
    }
    // 五行使者：各自一套形象（甲色 + 兵器 + 法相轮都不同）
    if (entry.id.startsWith('envoy_') && entry.element) {
      return { texture: envoyCodexTexture(this, entry.element), tint: 0xffffff, isArt: true };
    }
    if (entry.category === 'spell') {
      // 法术详情图与三选一卡面同源：墨金专属法器图标，不再用单色五行纹样
      return {
        texture: upgradeIcon(this, entry.upg ?? { id: entry.id.slice('spell_'.length) }).tex,
        tint: 0xffffff, isArt: true,
      };
    }
    if (entry.category === 'item') {
      // 法宝（`treasure_<id>`）用专属器物图标；其余 item 仍走五行纹样
      if (entry.id.startsWith('treasure_')) {
        return {
          texture: treasureIconTexture(this, entry.id.slice('treasure_'.length)),
          tint: 0xffffff, isArt: true,
        };
      }
      return { texture: glyphTexture(this, toGlyphKind(entry.element)), tint: this.entryColor(entry), isArt: false };
    }
    if (entry.category === 'spirit') {
      // 先天灵宝：用与局内一致的真实形象，而不是统一的紫色符文占位
      const id = entry.id.replace('spirit_', '') as SpiritTreasureId;
      return { texture: spiritTreasureIconTexture(this, id), tint: 0xffffff, isArt: true };
    }
    // 弟子 / 老祖 / 神之手 / 游龙：元素纹样 + 主题色
    const tint = entry.element ? (ELEMENT_COLORS[entry.element] ?? 0xff8a80) : 0xff8a80;
    return { texture: glyphTexture(this, toGlyphKind(entry.element)), tint, isArt: false };
  }

  /** 全局 input 只注册一次：滚轮 / 拖拽 / 键盘 */
  private registerInput(): void {
    if (this.inputRegistered) return;
    this.inputRegistered = true;

    const inRect = (px: number, py: number, r: { x: number; y: number; w: number; h: number }): boolean => (
      px >= r.x && px <= r.x + r.w && py >= r.y && py <= r.y + r.h
    );

    this.input.on('wheel', (pointer: Phaser.Input.Pointer, _o: unknown, _dx: number, dy: number) => {
      // 移动端：鼠标停在可滚动详情区时滚详情，其余位置仍滚列表。
      if (this.detailScrollMax > 0 && inRect(pointer.worldX, pointer.worldY, this.detailRect)) {
        const next = Phaser.Math.Clamp(
          this.detailScrollOffset + (dy > 0 ? 24 : -24), 0, this.detailScrollMax,
        );
        if (next !== this.detailScrollOffset) {
          this.detailScrollOffset = next;
          this.drawList();
        }
        return;
      }
      this.scrollBy(dy > 0 ? 1 : -1);
    });

    this.input.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
      this.draggingDetail = false;
      if (inRect(pointer.worldX, pointer.worldY, this.listRect)) {
        this.dragStartY = pointer.worldY;
        this.dragStartScroll = this.scrollOffset;
        this.isDragging = true;
        return;
      }
      if (this.detailScrollMax > 0 && inRect(pointer.worldX, pointer.worldY, this.detailRect)) {
        this.dragStartY = pointer.worldY;
        this.dragStartScroll = this.detailScrollOffset;
        this.isDragging = true;
        this.draggingDetail = true;
      }
    });
    this.input.on('pointermove', (pointer: Phaser.Input.Pointer) => {
      if (!this.isDragging) return;
      if (this.draggingDetail) {
        // 按 8px 量化，避免每移动一像素就重建整页对象。
        const next = Phaser.Math.Clamp(
          Math.round((this.dragStartScroll - (pointer.worldY - this.dragStartY)) / 8) * 8,
          0, this.detailScrollMax,
        );
        if (next !== this.detailScrollOffset) {
          this.detailScrollOffset = next;
          this.drawList();
        }
        return;
      }
      const deltaRows = Math.round(-(pointer.worldY - this.dragStartY) / ROW_H);
      const next = this.dragStartScroll + deltaRows;
      if (next !== this.scrollOffset) {
        this.scrollOffset = Math.max(0, next);
        this.drawList();
      }
    });
    const endDrag = (): void => { this.isDragging = false; this.draggingDetail = false; };
    this.input.on('pointerup', endDrag);
    this.input.on('pointerupoutside', endDrag);

    // 键盘：用 on 而不是 once，否则第一次按键后导航就永久失效
    this.input.keyboard?.on('keydown-UP', () => this.moveSelection(-1));
    this.input.keyboard?.on('keydown-DOWN', () => this.moveSelection(1));
    this.input.keyboard?.on('keydown-LEFT', () => this.moveSelection(-1));
    this.input.keyboard?.on('keydown-RIGHT', () => this.moveSelection(1));
    this.input.keyboard?.on('keydown-TAB', () => this.cycleTab(1));
    this.input.keyboard?.on('keydown-ESC', () => returnToPreferredMenu(this));
  }

  /** 顶部/底部页签切换 */
  private cycleTab(dir: number): void {
    const idx = TABS.findIndex(t => t.key === this.category);
    const next = TABS[(idx + dir + TABS.length) % TABS.length];
    this.applyFilter(next.key);
    this.drawList();
  }

  private moveSelection(delta: number): void {
    const max = this.filtered.length - 1;
    if (max < 0) return;
    const next = Phaser.Math.Clamp(this.selectedIndex + delta, 0, max);
    if (next === this.selectedIndex) return;
    this.selectedIndex = next;
    this.detailScrollOffset = 0;
    // 选中项滚出可视区时跟随
    const rows = Math.ceil(this.filtered.length / this.listRect.cols);
    const row = Math.floor(next / this.listRect.cols);
    if (row < this.scrollOffset) this.scrollOffset = row;
    if (row >= this.scrollOffset + this.listRect.visibleRows) {
      this.scrollOffset = row - this.listRect.visibleRows + 1;
    }
    this.drawList();
  }

  private scrollBy(delta: number): void {
    const max = Math.max(0, Math.ceil(this.filtered.length / this.listRect.cols) - this.listRect.visibleRows);
    const next = Phaser.Math.Clamp(this.scrollOffset + delta, 0, max);
    if (next !== this.scrollOffset) {
      this.scrollOffset = next;
      this.drawList();
    }
  }
}
