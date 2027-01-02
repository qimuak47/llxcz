/**
 * ShopSystem —— 坊市 / 特殊坊市 / 蓝坊市的开店、生成、箭头指引与购买结算（GameScene 拆分第 6 步）。
 *
 * 开店三件套（红/蓝/特殊）、坊市与箭头生成、法宝购买与熔铸、法术升阶购买迁到这里；
 * 坊市计时器、冷却、箭头列表、法宝实体等字段仍由 GameScene 持有，通过 host 读写注入 ——
 * update() 循环与物理碰撞回调不用改。
 */
import Phaser from 'phaser';
import { COLORS } from '../utils/colors';
import { UI_DEPTH } from '../utils/depth';
import { PlayerStats, Upgrade, findSpellUpgrade, spellStackCap, SHOP_SPELL_POOL, UPGRADE_POOL, SpellDef } from './UpgradeSystem';
import { applyUpgradeWithCelebration } from './UpgradeCelebration';
import { clearWorldAnnounces } from '../ui/WorldAnnounce';
import { SPIRIT_TREASURE_POOL, meltValueOf, SpiritTreasureId } from './SpiritTreasureSystem';
import { GRADE_COLORS } from './TreasureSystem';
import { spellUpgradeCost } from './UpgradeSystem';
import { ELEMENT_COLORS } from './ElementSystem';
import { SHOP_REENTER_CD } from '../entities/Shop';
import { SpiritTreasureEntity } from '../entities/SpiritTreasureEntity';
import { spiritTreasureIconTexture } from '../entities/SpiritTreasureArt';
import { Player } from '../entities/Player';
import { Shop } from '../entities/Shop';
import {
  createShopPanel, createSectionTitle, createShopButton, createPager, shopFooterHeight, ShopPanelHandle,
} from '../ui/ShopPanel';
import { createShopGoodsCard } from '../ui/ShopGoodsCard';
import { playUiClickSound } from '../utils/SoundFx';
import { createKeycap, shouldShowKeyboardHints, bindNumberKeysForOverlay } from '../ui/Keycap';
import { createSteleBackdrop, SteleBackdrop, STELE_TEXT_SHADOW } from '../ui/CinematicCard';
import { FONT_SANS, FONT_SERIF, traceChamfer } from '../ui/LacquerStyle';
import { CINE_BRIGHT_GOLD, CINE_BRIGHT_GOLD_HEX, CINE_GOLD_HEX, CINE_IVORY, CINE_MUTED, paintChamfer } from '../ui/CinematicStyle';
import { createShopArrow, ShopArrowHandle } from '../ui/ShopArrow';
import { showEventBanner } from '../ui/EventBanner';
import { wrapByChars, COIN_NAME } from '../utils/format';
import { LevelUpSystem } from './LevelUpSystem';

const SHOP_ARROW_SECONDS = 15;
const SHOP_ARROW_RADIUS = 180;
const SHOP_ARROW_FADE = 1.2;
/** 普通坊市基础刷新间隔（秒）：唯一来源，GameScene 从本模块导入 */
export const SHOP_SPAWN_INTERVAL = 15;
/** 坊市刷新间隔上限（秒） */
export const SHOP_SPAWN_INTERVAL_MAX = 60;
/** 每次在普通坊市消费后，后续间隔增加（秒） */
export const SHOP_BUY_INTERVAL_PENALTY = 2;
const BLUE_SHOP_SPAWN_RADIUS = 300;
const SHOP_PAIR_GAP = 130;
const SHOP_COST_MAX = 1500;
const SHOP_COST_GROWTH = 1.5;
const WORLD_W = 2880;
const WORLD_H = 1620;

interface ShopArrowItem {
  handle: ShopArrowHandle;
  shopX: number;
  shopY: number;
  color: number;
  life: number;
  t: number;
  /** 额外往玩家方向拉近的距离（普通坊市 50，其余 0） */
  pullIn?: number;
}

interface UpgradeChoice {
  upgrade: Upgrade;
  card: Phaser.GameObjects.Container;
}

export interface ShopHost {
  scene: Phaser.Scene;
  add: Phaser.GameObjects.GameObjectFactory;
  tweens: Phaser.Tweens.TweenManager;
  input: Phaser.Input.InputPlugin;
  readonly gameOver: boolean;
  readonly paused: boolean;
  getPlayer(): Player;
  getStats(): PlayerStats;
  getCameraCenter(): { cx: number; cy: number; w: number; h: number };
  pauseForOverlay(): void;
  resumeGame(): void;
  setHudVisible(visible: boolean): void;
  readonly levelUp: LevelUpSystem;
  shops: Phaser.GameObjects.Group;
  shopArrows: ShopArrowItem[];
  blueShopAnnounce: Phaser.GameObjects.Text[];
  shopCost: number;
  shopTipCooldown: number;
  specialShopCooldown: number;
  shopTimer: number;
  shopIntervalBonus: number;
  spiritTreasureEntities: SpiritTreasureEntity[];
  upgradeOverlay?: Phaser.GameObjects.Container;
  takenUpgrades: Record<string, number>;
  coin: number;
}

/** 货架卡雾区：卡间距只有 10px，雾区收到 18 才不会压到邻居的石面 */
const SHOP_CARD_MIST_PAD = 18;

export class ShopSystem {
  constructor(private readonly host: ShopHost) {}

  buySpiritTreasure(id: SpiritTreasureId): boolean {
    const t = SPIRIT_TREASURE_POOL.find(t => t.id === id);
    if (!t || this.host.getStats().spiritTreasures.includes(id) || this.host.getStats().karma < t.price) return false;
    this.host.getStats().karma -= t.price;
    this.host.getStats().spiritTreasures.push(id);
    this.host.spiritTreasureEntities.push(new SpiritTreasureEntity(this.host.scene, this.host.getPlayer().x, this.host.getPlayer().y, id));
    playUiClickSound(true);
    // 常驻被动（例如不顾破法之责的生命上限）：到手即生效
    const bonusHp = t.passive?.maxHp ?? 0;
    if (bonusHp > 0) {
      this.host.getStats().maxHp += bonusHp;
      this.host.getPlayer().hp = Math.min(this.host.getStats().maxHp, this.host.getPlayer().hp + bonusHp);
    }
    return true;
  }

  /** 熔铸法宝为业 */
  private meltTreasure(source: 'equip' | 'bag', index: number): number {
    let t: any;
    if (source === 'equip') { t = this.host.getStats().equippedTreasures[index]; if (!t) return 0; this.host.getStats().equippedTreasures[index] = null; }
    else { t = this.host.getStats().treasures[index]; if (!t) return 0; this.host.getStats().treasures.splice(index, 1); }
    const v = meltValueOf(t);
    this.host.getStats().karma += v;
    return v;
  }

  /**
   * 红色坊市「一键熔铸」：把装备栏与背包里**除天品外**的法宝全部熔为业值，天品保留。
   * 与单件熔铸走同一个 `meltTreasure` 出口（清槽 / splice / 价目 / 计业一致）。
   */
  private meltAllBelowHeaven(): { count: number; karma: number } {
    const stats = this.host.getStats();
    let count = 0;
    let karma = 0;
    for (let i = 0; i < stats.equippedTreasures.length; i++) {
      const t: any = stats.equippedTreasures[i];
      if (!t || t.grade === 'heaven') continue;
      const v = this.meltTreasure('equip', i);
      if (v > 0) { count++; karma += v; }
    }
    for (let i = stats.treasures.length - 1; i >= 0; i--) {
      const t: any = stats.treasures[i];
      if (!t || t.grade === 'heaven') continue;
      const v = this.meltTreasure('bag', i);
      if (v > 0) { count++; karma += v; }
    }
    return { count, karma };
  }

  /**
   * 打开特殊坊市（熔铸灵宝）。
   *
   * **残留 UI 的成因**（本次修复）：本方法原先没有任何「已经在弹窗中」的守卫，
   * 而 `physics.overlap` 的回调在同一帧内可能被触发两次（两个红色坊市重叠站位，
   * 或暂停在 physics 步进末尾才生效）。于是会叠出两层面板，
   * 而「离开」只销毁了自己那一层 —— 剩下的一层就是玩家看到的"残留坊市 UI"。
   * 现在：① 有 `paused / gameOver / upgradeOverlay` 三重守卫；
   *       ② 面板统一挂到 `this.host.upgradeOverlay`（与升级三选一共用同一个"有弹窗"标记，
   *          ESC 暂停、天劫奖励都会正确让路）；③ 关闭时同步销毁，不再延迟 10ms。
   */
  openSpecialShop(shop: Shop): void {
    if (this.host.paused || this.host.gameOver || this.host.upgradeOverlay) return;
    shop.opened = true;

    this.host.pauseForOverlay();
    this.host.setHudVisible(false);

    const { cx, cy, w, h } = this.host.getCameraCenter();
    const portrait = w < 520;
    const accent = COLORS.DANGER;

    // ===== 先按内容反算框体高度，再建框 =====
    // 旧版固定 600 高：宽屏下熔铸区下面空掉近 200px，竖屏则要拉满 740 高才勉强放下，
    // 而实际内容只有三张灵宝卡 + 一行熔铸格，两边都不合身。
    const available = SPIRIT_TREASURE_POOL.filter(t => !this.host.getStats().spiritTreasures.includes(t.id));
    const gap = 10;
    const tCardH = portrait ? 78 : 100;
    // 竖屏用「整行横卡」：420 宽下三张 126px 的竖卡会把描述挤成两行省略号
    const cols = portrait ? 1 : Math.max(1, Math.min(3, available.length || 1));
    const tRows = available.length === 0 ? 0 : Math.ceil(available.length / cols);
    const cardsH = tRows === 0 ? 24 : tRows * tCardH + (tRows - 1) * gap;

    const mCols = portrait ? 4 : 8;
    const meltCount = this.host.getStats().equippedTreasures.filter(Boolean).length + this.host.getStats().treasures.length;
    const meltRows = meltCount > mCols ? 2 : 1;
    const meltH = Math.max(56, meltRows * 46 + (meltRows - 1) * 8 + 8);
    const footerH = shopFooterHeight(portrait);
    // 88 标题带+副标题 / 34 段标到卡 / 22 卡到熔铸段标 / 16 段标到格子 / 6 底距 / 8 页脚上距
    const wantedH = 88 + 34 + cardsH + 22 + 16 + meltH + 6 + footerH + 8;

    const panel = createShopPanel(this.host.scene, {
      cx, cy, w, h,
      height: wantedH,
      accent,
      title: '特殊坊市 · 熔铸灵宝',
      subtitle: '点击灵宝购买 · 选中法宝后熔铸',
      currency: `业值 ${this.host.getStats().karma}`,
      portrait,
    });
    this.host.upgradeOverlay = panel.root;

    const contentW = panel.width - 32;
    const left = cx - contentW / 2;

    // ===== 先天灵宝 =====
    panel.add(createSectionTitle(this.host.scene, left, panel.contentTop + 10, '先天灵宝', CINE_GOLD_HEX));
    const tCardW = portrait ? contentW : (contentW - gap * (cols - 1)) / cols;
    const tRowY = panel.contentTop + 34 + tCardH / 2;
    available.forEach((t, i) => {
      const tx = portrait ? cx : left + tCardW / 2 + (i % cols) * (tCardW + gap);
      const ty = tRowY + Math.floor(i / cols) * (tCardH + gap);
      const card = this.createTreasureCard(tx, ty, tCardW, tCardH, t, () => {
        if (this.host.getStats().karma >= t.price) {
          this.buySpiritTreasure(t.id);
          panel.setCurrency(`业值 ${this.host.getStats().karma}`);
          panel.tip(this.host.scene, `获得先天灵宝：${t.name}`);
          card.setSold();
        } else {
          panel.tip(this.host.scene, `业值不足：需要 ${t.price}，当前 ${this.host.getStats().karma}`);
        }
      }, portrait, i);
      panel.add(card.container);
    });
    if (available.length === 0) {
      panel.add(this.host.add.text(cx, panel.contentTop + 34 + 12, '本期先天灵宝已售罄', {
        fontFamily: FONT_SANS,
        fontSize: '12px',
        color: '#546e7a',
      }).setOrigin(0.5));
    }

    // ===== 法宝熔铸 =====
    const meltTop = panel.contentTop + 34 + cardsH + 22;
    panel.add(createSectionTitle(this.host.scene, left, meltTop, '法宝熔铸', CINE_GOLD_HEX));
    const melt = this.createMeltSection(panel, cx, left, contentW, {
      top: meltTop, portrait, subtitle: '点击灵宝购买 · 选中法宝后熔铸',
    });

    // ===== 页脚 =====
    // 红色坊市三个按钮：熔铸选中 / 一键熔铸 / 离开坊市。
    // 竖屏一行三列（内容区宽 - 两侧留白），桌面仍每枚 200 宽；不再像两按钮版那样居中留空。
    const gapB = portrait ? 8 : 12;
    const bw = portrait ? (contentW - gapB * 2 - 8) / 3 : 200;
    const step = bw + gapB;
    const btnFont = portrait ? 13 : 16;
    const meltBtn = createShopButton(this.host.scene, cx - step, panel.footerY, {
      label: '熔铸选中', width: bw, fontSize: btnFont, color: COLORS.DANGER, primary: true,
      onClick: () => { melt.meltSelected(); },
    });
    panel.add(meltBtn.container);

    const meltAllBtn = createShopButton(this.host.scene, cx, panel.footerY, {
      label: '一键熔铸', width: bw, fontSize: btnFont, color: CINE_GOLD_HEX,
      onClick: () => {
        // 战利品里除天品外全部熔成业值（装备栏 + 背包都参与，天品保留）。
        const r = this.meltAllBelowHeaven();
        if (r.count <= 0) {
          panel.tip(this.host.scene, '没有可熔铸的非天品法宝（天品保留）');
          return;
        }
        panel.setCurrency(`业值 ${this.host.getStats().karma}`);
        panel.tip(this.host.scene, `已熔铸 ${r.count} 件非天品 · 获得 ${r.karma} 业（天品保留）`);
        melt.refresh();
      },
    });
    panel.add(meltAllBtn.container);

    let closed = false;
    const closeShop = (): void => {
      if (closed) return;
      closed = true;
      this.host.input.keyboard?.off('keydown-ESC', closeShop);
      this.closeSpecialShop(shop);
    };
    const leaveBtn = createShopButton(this.host.scene, cx + step, panel.footerY, {
      label: '× 离开坊市', width: bw, fontSize: btnFont, color: 0x9b9078,
      onClick: closeShop,
    });
    panel.add(leaveBtn.container);
    this.bindShopEscClose(this.host.upgradeOverlay, closeShop);
  }

  /**
   * 关闭红 / 蓝坊市面板。
   *
   * **不销毁坊市**：它按自己的寿命继续挂在场上（红 30 s / 蓝 40 s），
   * 只挂 `SHOP_REENTER_CD` 秒的再进入冷却 —— 玩家常会先清完身边的怪再回来，
   * 「离开即没收这次机会」不是代价，是手感事故。
   */
  private closeSpecialShop(shop: Shop): void {
    // 同步销毁：原来延迟 10ms 再 destroy，期间若再次打开就会叠层
    this.host.upgradeOverlay?.destroy(true);
    this.host.upgradeOverlay = undefined;
    this.host.resumeGame();
    this.host.setHudVisible(true);
    // 两层冷却：场景级（跨坊市，防「关掉这座又撞上另一座」）+ 坊市自身（贴着这一座）
    this.host.specialShopCooldown = SHOP_REENTER_CD;
    shop.opened = false;
    shop.reenterCd = SHOP_REENTER_CD;
  }

  /**
   * 打开蓝色坊市：熔铸法宝换业 + 用业值升阶**已获得**的五行法术。
   *
   * 与红坊的差别只有「卖什么」：
   *   · 红坊卖先天灵宝，业值只出不进（除非熔铸）；
   *   · 蓝坊不卖新东西，只把已有法术往深里做，熔铸与升阶共用同一条业值。
   * 所以熔铸区直接复用 `createMeltSection`，法术升阶是这里独有的上半区。
   */
  openBlueShop(shop: Shop): void {
    if (this.host.paused || this.host.gameOver || this.host.upgradeOverlay) return;
    shop.opened = true;

    // 玩家可能在看板出现后两秒内就冲进来，先把「现世」提示收掉再铺面板
    this.clearBlueShopAnnounce();
    this.host.pauseForOverlay();
    this.host.setHudVisible(false);

    const { cx, cy, w, h } = this.host.getCameraCenter();
    const portrait = w < 520;
    // 蓝坊辨识色收敛为「石青矿蓝」：只留在石碑雾气 / 顶部发丝 / 小菱形上，
    // 标题、货币签与页脚按钮回到鎏金墨金石碑制式（旧值 COLORS.INFO 0x4fc3f7 太像霓虹灯管）。
    const accent = 0x4a86ad;

    /**
     * 可升阶法术 = 身上已有 + 反查得到上限 + 还没叠满。
     * 每次重建都重新取：升到上限后这一行必须立刻消失，不能留在列表里点不动。
     */
    const collectUpgradable = (): { spell: SpellDef; upg: Upgrade; stacks: number; cap: number }[] =>
      this.host.getStats().spells
        .map(spell => ({
          spell,
          upg: findSpellUpgrade(spell.id),
          stacks: this.host.getStats().spellStacks[spell.id] ?? 1,
          cap: spellStackCap(spell.id),
        }))
        .filter((x): x is { spell: SpellDef; upg: Upgrade; stacks: number; cap: number } =>
          x.upg !== undefined && x.cap > 0 && x.stacks < x.cap);
    let upgradable = collectUpgradable();

    // ===== 先按内容反算框体高度 =====
    const rowH = portrait ? 38 : 34;
    const mCols = portrait ? 4 : 8;
    const meltCount = this.host.getStats().equippedTreasures.filter(Boolean).length + this.host.getStats().treasures.length;
    const meltRows = meltCount > mCols ? 2 : 1;
    const meltH = Math.max(56, meltRows * 46 + (meltRows - 1) * 8 + 8);
    const footerH = shopFooterHeight(portrait);
    /**
     * 168 = 88（标题带 + 副标题）+ 10（段标上距）+ 22（段标到列表）
     *     + 18（段距）+ 16（段标到格子）+ 6（底距）+ 8（页脚上距）。
     * 与下面的 layout 一起改动，别只改一边 —— 改错的表现是熔铸格子被页脚压住。
     */
    const maxPanelH = h - (portrait ? 16 : 48);
    const fitRows = Math.max(1, Math.floor((maxPanelH - meltH - footerH - 168) / rowH));
    // 一屏最多 4 行；再高就只能靠翻页（坊市面板不做滚动，与熔铸区同一套做法）
    const perPage = Math.max(1, Math.min(4, fitRows));
    const shownRows = Math.min(perPage, Math.max(1, upgradable.length));
    const wantedH = meltH + footerH + 168 + shownRows * rowH;

    const panel = createShopPanel(this.host.scene, {
      cx, cy, w, h,
      height: wantedH,
      accent,
      title: '自选坊市',
      subtitle: '熔铸法宝得业 · 业值升阶法术',
      currency: `业值 ${this.host.getStats().karma}`,
      titleColor: '#d9b46c',
      currencyColorHex: CINE_GOLD_HEX,
      currencyColor: '#e8c37a',
      portrait,
    });
    this.host.upgradeOverlay = panel.root;

    const contentW = panel.width - 32;
    const left = cx - contentW / 2;
    const right = left + contentW;

    // ===== 法术升阶 =====
    const spellTop = panel.contentTop + 10;
    panel.add(createSectionTitle(this.host.scene, left, spellTop, '法术升阶', CINE_GOLD_HEX));
    const listTop = spellTop + 22;
    const listH = shownRows * rowH;
    const spellContainer = this.host.add.container(0, 0);
    panel.add(spellContainer);
    let page = 0;

    // 石碑行卡的循环补间句柄：重绘前必须 dispose，否则会一直挂在已销毁的对象上
    const rowBackdrops: SteleBackdrop[] = [];
    const rebuildSpells = (): void => {
      for (const b of rowBackdrops) b.dispose();
      rowBackdrops.length = 0;
      spellContainer.removeAll(true);
      upgradable = collectUpgradable();
      const pages = Math.max(1, Math.ceil(upgradable.length / perPage));
      page = Phaser.Math.Clamp(page, 0, pages - 1);

      if (upgradable.length === 0) {
        spellContainer.add(this.host.add.text(cx, listTop + listH / 2, '身上没有可升阶的五行法术', {
          fontFamily: FONT_SANS,
          fontSize: '12px',
          color: '#546e7a',
        }).setOrigin(0.5));
        return;
      }

      const items = upgradable.slice(page * perPage, page * perPage + perPage);
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        const y = listTop + rowH / 2 + i * rowH;
        const cost = spellUpgradeCost(it.stacks);
        const elemColor = ELEMENT_COLORS[it.spell.element] ?? COLORS.TEXT_DIM;
        const isEvolve = it.stacks + 1 === 5;
        const affordable = this.host.getStats().karma >= cost;
        const chipW = 58;
        const chipX = right - 8 - chipW;

        // 石碑材质（v1.2.34）：雾色 = 这条法术的五行色，和三选一 / 坊市卡同一套
        const rowBackdrop = createSteleBackdrop(
          this.host.scene, Math.round(contentW), Math.round(rowH - 4), elemColor, i,
          { mistPad: SHOP_CARD_MIST_PAD, style: 'panel' },
        );
        for (const part of rowBackdrop.parts) {
          (part as Phaser.GameObjects.Image).setPosition(left + contentW / 2, y);
        }
        rowBackdrops.push(rowBackdrop);

        const g = this.host.add.graphics();
        const paint = (hovered: boolean): void => {
          g.clear();
          rowBackdrop.setHover(hovered);
          // 悬停：漆板切角边缘压一圈亮金细线（材质本身不重绘）
          if (hovered) {
            g.lineStyle(1.4, CINE_BRIGHT_GOLD_HEX, 0.7);
            traceChamfer(g, contentW - 6, rowH - 8, 8, left + contentW / 2, y);
            g.strokePath();
          }
          // 五行色左条：一眼分清这条是哪个属性的法术
          g.fillStyle(elemColor, hovered ? 1 : 0.8);
          g.fillRect(left + 4, y - rowH / 2 + 7, 1.8, rowH - 18);
          // 业值徽标：窄切角签，买不起时转红
          paintChamfer(g, chipX, y - 10, chipW, 20, {
            cut: 5,
            fill: affordable ? CINE_GOLD_HEX : COLORS.DANGER,
            fillAlpha: affordable ? 0.12 : 0.1,
            stroke: affordable ? CINE_GOLD_HEX : COLORS.DANGER,
            strokeAlpha: affordable ? 0.55 : 0.5,
            lineWidth: 1,
            shadow: false,
          });
        };
        paint(false);

        const name = this.host.add.text(left + 16, y, it.spell.name, {
          fontFamily: FONT_SERIF,
          fontSize: portrait ? '14px' : '15px',
          color: CINE_IVORY,
          fontStyle: 'bold',
        }).setOrigin(0, 0.5);
        const parts: Phaser.GameObjects.GameObject[] = [...rowBackdrop.parts, g, name];
        if (isEvolve) {
          parts.push(this.host.add.text(left + 16 + name.width + 8, y, '进化', {
            fontFamily: FONT_SANS,
            fontSize: '10px',
            color: '#b388ff',
            fontStyle: 'bold',
          }).setOrigin(0, 0.5));
        }
        parts.push(this.host.add.text(chipX - 10, y, `Lv.${it.stacks}/${it.cap}`, {
          fontFamily: FONT_SANS,
          fontSize: '11px',
          color: '#90a4ae',
        }).setOrigin(1, 0.5));
        parts.push(this.host.add.text(chipX + chipW / 2, y, `${cost} 业`, {
          fontFamily: FONT_SANS,
          fontSize: '12px',
          color: affordable ? '#f0d49a' : '#d98a78',
          fontStyle: 'bold',
        }).setOrigin(0.5));

        const hit = this.host.add.rectangle(left + contentW / 2, y, contentW, rowH - 4, COLORS.BLACK, 0)
          .setInteractive({ useHandCursor: true });
        hit.on('pointerover', () => paint(true));
        hit.on('pointerout', () => paint(false));
        hit.on('pointerdown', () => {
          // 以**点击当下**的层数计价：同一帧里连点两次也不会按旧价多买一层
          const before = this.host.getStats().spellStacks[it.spell.id] ?? 1;
          const price = spellUpgradeCost(before);
          if (this.host.getStats().karma < price) {
            panel.tip(this.host.scene, `业值不足：需要 ${price}，当前 ${this.host.getStats().karma}`);
            return;
          }
          this.host.getStats().karma -= price;
          playUiClickSound(true);
          applyUpgradeWithCelebration(this.host.scene, this.host.getStats(), it.upg);
          // 与普通坊市 / 升级三选一共用同一套计数：商店池按 takenUpgrades 过滤，
          // 不同步的话蓝坊升满的法术还会在普通坊市里按「未满」再出现一次
          this.host.takenUpgrades[it.upg.id] = (this.host.takenUpgrades[it.upg.id] ?? 0) + 1;
          panel.setCurrency(`业值 ${this.host.getStats().karma}`);
          panel.tip(this.host.scene, `${it.spell.name} 升至 Lv.${before + 1}${before + 1 === 5 ? ' · 进化' : ''}`);
          rebuildSpells();
        });
        parts.push(hit);
        spellContainer.add(parts);
      }

      if (pages > 1) {
        spellContainer.add(createPager(this.host.scene, right, spellTop, page, pages,
          () => { page--; rebuildSpells(); },
          () => { page++; rebuildSpells(); }));
      }
    };
    rebuildSpells();

    // ===== 法宝熔铸（与红坊同一份实现）=====
    const meltTop = listTop + listH + 18;
    panel.add(createSectionTitle(this.host.scene, left, meltTop, '法宝熔铸', CINE_GOLD_HEX));
    const melt = this.createMeltSection(panel, cx, left, contentW, {
      top: meltTop, portrait, subtitle: '选中法宝后点页脚熔铸',
    });

    // ===== 页脚 =====
    const bw = portrait ? (contentW - 12) / 2 : 200;
    const gapB = 12;
    const meltBtn = createShopButton(this.host.scene, cx - (bw + gapB) / 2, panel.footerY, {
      label: '熔铸选中', width: bw, color: CINE_GOLD_HEX, primary: true,
      onClick: () => { melt.meltSelected(); },
    });
    panel.add(meltBtn.container);

    let closed = false;
    const closeShop = (): void => {
      if (closed) return;
      closed = true;
      this.host.input.keyboard?.off('keydown-ESC', closeShop);
      this.closeSpecialShop(shop);
    };
    const leaveBtn = createShopButton(this.host.scene, cx + (bw + gapB) / 2, panel.footerY, {
      label: '× 离开坊市', width: bw, color: 0x9b9078,
      onClick: closeShop,
    });
    panel.add(leaveBtn.container);
    this.bindShopEscClose(this.host.upgradeOverlay, closeShop);
  }

  /**
   * 法宝熔铸区（红色坊市与蓝色坊市共用）。
   *
   * 抽出来的理由：两处面板的网格、翻页、选中态与熔铸提示完全一致，
   * 各写一份必然分叉 —— 红坊「翻页后才看得见后面的法宝」这个修复，
   * 蓝坊再抄一遍就等于把这个 bug 也抄一遍。
   *
   * 宿主只给出段标位置与默认副标题；选中态 / 页码 / 重绘都在内部，
   * 对外只暴露「重绘」与「熔铸选中」两个动作。
   */
  private createMeltSection(
    panel: ShopPanelHandle, cx: number, left: number, contentW: number,
    cfg: { top: number; portrait: boolean; subtitle: string },
  ): { refresh(): void; meltSelected(): boolean } {
    const { top: meltTop, portrait, subtitle } = cfg;
    const mCols = portrait ? 4 : 8;
    const container = this.host.add.container(0, 0);
    panel.add(container);
    const areaTop = meltTop + 16;
    const areaH = Math.max(50, panel.contentBottom - areaTop - 6);
    let selSrc: 'equip' | 'bag' | null = null;
    let selIdx = -1;
    /** 当前页：超出一屏的法宝按页切，旧实现会把它们藏起来 */
    let page = 0;
    let selRepaint: ((on: boolean) => void) | null = null;

    // 石碑格子的循环补间句柄：重绘前必须 dispose，否则会一直挂在已销毁的对象上
    const cellBackdrops: SteleBackdrop[] = [];
    const refresh = (): void => {
      for (const b of cellBackdrops) b.dispose();
      cellBackdrops.length = 0;
      container.removeAll(true);
      selSrc = null; selIdx = -1; selRepaint = null;
      // 重绘即代表「没有选中项」（翻页 / 熔铸后都会重置），副标题同步回落，
      // 否则翻页后还会停在「已选中：XXX」
      panel.setSubtitle(subtitle);
      const allT: { treasure: any; source: 'equip' | 'bag'; index: number }[] = [];
      for (let i = 0; i < this.host.getStats().equippedTreasures.length; i++) {
        if (this.host.getStats().equippedTreasures[i]) {
          allT.push({ treasure: this.host.getStats().equippedTreasures[i], source: 'equip', index: i });
        }
      }
      for (let i = 0; i < this.host.getStats().treasures.length; i++) {
        allT.push({ treasure: this.host.getStats().treasures[i], source: 'bag', index: i });
      }
      if (allT.length === 0) {
        container.add(this.host.add.text(cx, areaTop + areaH / 2, '暂无可熔铸的法宝', {
          fontFamily: FONT_SANS,
          fontSize: '12px',
          color: '#546e7a',
        }).setOrigin(0.5));
        return;
      }
      // 单元格尺寸按可用区域算，竖屏 4 列、横屏 8 列，最多两行；超出部分翻页
      const mGap = 8;
      const cellW = Math.min(84, (contentW - mGap * (mCols - 1)) / mCols);
      const rows = Math.max(1, Math.min(2, Math.floor(areaH / 52)));
      const cellH = Math.min(46, (areaH - mGap * (rows - 1)) / rows);
      const perPage = Math.max(1, mCols * rows);
      const pageCount = Math.max(1, Math.ceil(allT.length / perPage));
      page = Phaser.Math.Clamp(page, 0, pageCount - 1);
      const pageStart = page * perPage;
      const pageItems = allT.slice(pageStart, pageStart + perPage);
      for (let i = 0; i < pageItems.length; i++) {
        const t = pageItems[i];
        const mv = meltValueOf(t.treasure);
        const gc = GRADE_COLORS[t.treasure.grade as keyof typeof GRADE_COLORS];
        const mx = left + cellW / 2 + (i % mCols) * (cellW + mGap);
        const my = areaTop + cellH / 2 + Math.floor(i / mCols) * (cellH + mGap);

        // 石碑材质（v1.2.34）：雾色 = 这件法宝的品阶色
        const cellBackdrop = createSteleBackdrop(
          this.host.scene, Math.round(cellW), Math.round(cellH), gc, i,
          { mistPad: 14, style: 'panel' },
        );
        for (const part of cellBackdrop.parts) {
          (part as Phaser.GameObjects.Image).setPosition(mx, my);
        }
        cellBackdrops.push(cellBackdrop);

        const g = this.host.add.graphics();
        const paint = (on: boolean): void => {
          g.clear();
          cellBackdrop.setHover(on);
          // 选中：石板边缘压一圈亮金细线（材质本身不重绘）
          if (on) {
            g.lineStyle(1.5, CINE_BRIGHT_GOLD_HEX, 0.85);
            g.strokeRect(mx - cellW / 2 + 2, my - cellH / 2 + 2, cellW - 4, cellH - 4);
          }
          g.fillStyle(gc, on ? 1 : 0.6);
          g.fillRect(mx - cellW / 2 + 4, my - cellH / 2 + 6, 1.6, cellH - 12);
        };
        paint(false);
        const name = this.host.add.text(mx, my - cellH * 0.14, t.treasure.name.slice(0, 4), {
          fontFamily: FONT_SANS,
          fontSize: '10px',
          color: CINE_IVORY,
        }).setOrigin(0.5);
        const val = this.host.add.text(mx, my + cellH * 0.26, `${mv}业`, {
          fontFamily: FONT_SANS,
          fontSize: '9px',
          color: CINE_BRIGHT_GOLD,
        }).setOrigin(0.5);
        const hit = this.host.add.rectangle(mx, my, cellW, cellH, COLORS.BLACK, 0)
          .setInteractive({ useHandCursor: true });
        hit.on('pointerdown', () => {
          if (selRepaint) selRepaint(false);
          selSrc = t.source; selIdx = t.index; selRepaint = paint;
          paint(true);
          panel.setSubtitle(`已选中：${t.treasure.name}（熔铸得 ${mv} 业）`);
        });
        container.add([...cellBackdrop.parts, g, name, val, hit]);
      }

      // ---- 分页器（只有装不下时才出现；与段标同一行，不额外吃高度）----
      if (pageCount > 1) {
        container.add(createPager(this.host.scene, left + contentW, meltTop, page, pageCount,
          () => { page--; refresh(); },
          () => { page++; refresh(); }));
      }
    };
    refresh();

    return {
      refresh,
      meltSelected: (): boolean => {
        if (!selSrc || selIdx < 0) { panel.tip(this.host.scene, '请先选择要熔铸的法宝'); return false; }
        const v = this.meltTreasure(selSrc, selIdx);
        if (v <= 0) { panel.tip(this.host.scene, '熔铸失败'); return false; }
        panel.setCurrency(`业值 ${this.host.getStats().karma}`);
        panel.setSubtitle(subtitle);
        panel.tip(this.host.scene, `熔铸成功，获得 ${v} 业`);
        refresh();
        return true;
      },
    };
  }

  /**
   * 先天灵宝商品卡（特殊坊市上区）。
   * 竖屏下每张只有 118px 宽，所以采用「图标 → 名称 → 价格 → 两行描述」的纵向排布，
   * 描述按卡宽折行后只取两行，超出用省略号，避免像旧版那样直接截断成 6 个字。
   */
  private createTreasureCard(
    x: number, y: number, w: number, h: number,
    t: { id: string; name: string; desc: string; price: number },
    onBuy: () => void,
    row = false,
    index = 0,
  ): { container: Phaser.GameObjects.Container; setSold: () => void } {
    const accent = COLORS.DANGER;
    // 石碑材质（与三选一 / 面板同一套）：雾 / 石板 / 裂缝光，雾色用红坊识别色
    const backdrop = createSteleBackdrop(
      this.host.scene, Math.round(w), Math.round(h), accent, index, { mistPad: SHOP_CARD_MIST_PAD, style: 'panel' },
    );

    if (row) {
      // ===== 竖屏行卡：图标在左、名称+价格一行、描述占满剩余宽度 =====
      const iconX = -w / 2 + 32;
      const iconR = 17;
      const tray = this.host.add.graphics();
      tray.fillStyle(COLORS.TEXT_GOLD, 0.05);
      tray.fillCircle(iconX, 0, iconR + 1);
      tray.lineStyle(1, COLORS.TEXT_GOLD, 0.4);
      tray.strokeCircle(iconX, 0, iconR + 1);

      const textLeft = iconX + iconR + 12;
      const name = this.host.add.text(textLeft, -h / 2 + 21, t.name, {
        fontFamily: FONT_SERIF,
        fontSize: '15px',
        color: CINE_IVORY,
        fontStyle: 'bold',
        shadow: STELE_TEXT_SHADOW,
      }).setOrigin(0, 0.5);
      const price = this.host.add.text(w / 2 - 14, -h / 2 + 21, `${t.price} 业`, {
        fontFamily: FONT_SANS,
        fontSize: '12px',
        color: CINE_BRIGHT_GOLD,
        fontStyle: 'bold',
      }).setOrigin(1, 0.5);
      const descCols = Math.max(8, Math.floor((w / 2 - 14 - textLeft) / 11));
      const lines = wrapByChars(t.desc, descCols).split('\n');
      const desc = this.host.add.text(textLeft, -h / 2 + 36, lines.slice(0, 2).join('\n') + (lines.length > 2 ? '…' : ''), {
        fontFamily: FONT_SANS,
        fontSize: '11px',
        color: CINE_MUTED,
        lineSpacing: 2,
        shadow: STELE_TEXT_SHADOW,
      }).setOrigin(0, 0);

      const icon = this.host.add.image(iconX, 0, spiritTreasureIconTexture(this.host.scene, t.id as SpiritTreasureId))
        .setDisplaySize(30, 30);
      const hit = this.host.add.rectangle(0, 0, w, h, COLORS.BLACK, 0).setInteractive({ useHandCursor: true });
      hit.on('pointerover', () => backdrop.setHover(true));
      hit.on('pointerout', () => backdrop.setHover(false));
      hit.on('pointerdown', onBuy);

      const c = this.host.add.container(x, y, [...backdrop.parts, tray, icon, name, price, desc, hit]);
      c.once(Phaser.GameObjects.Events.DESTROY, () => backdrop.dispose());
      c.setDepth(UI_DEPTH.OVERLAY_2);
      c.setSize(w, h);
      return {
        container: c,
        setSold: () => {
          backdrop.setHover(false);
          hit.disableInteractive();
          price.setText('已获得').setColor('#66bb6a');
          c.setAlpha(0.45);
        },
      };
    }

    const icon = this.host.add.image(0, -h / 2 + 16, spiritTreasureIconTexture(this.host.scene, t.id as SpiritTreasureId))
      .setDisplaySize(24, 24);
    const name = this.host.add.text(0, -h / 2 + 33, t.name, {
      fontFamily: FONT_SERIF,
      fontSize: '13px',
      color: CINE_IVORY,
      fontStyle: 'bold',
      shadow: STELE_TEXT_SHADOW,
    }).setOrigin(0.5);
    const price = this.host.add.text(0, -h / 2 + 50, `${t.price} 业`, {
      fontFamily: FONT_SANS,
      fontSize: '11px',
      color: CINE_BRIGHT_GOLD,
      fontStyle: 'bold',
    }).setOrigin(0.5);
    const descCols = Math.max(5, Math.floor((w - 14) / 9.5));
    const descLines = wrapByChars(t.desc, descCols).split('\n');
    const desc = this.host.add.text(0, h / 2 - 22, descLines.slice(0, 2).join('\n') + (descLines.length > 2 ? '…' : ''), {
      fontFamily: FONT_SANS,
      fontSize: '9px',
      color: CINE_MUTED,
      align: 'center',
      lineSpacing: 2,
      shadow: STELE_TEXT_SHADOW,
    }).setOrigin(0.5);

    const hit = this.host.add.rectangle(0, 0, w, h, COLORS.BLACK, 0).setInteractive({ useHandCursor: true });
    hit.on('pointerover', () => backdrop.setHover(true));
    hit.on('pointerout', () => backdrop.setHover(false));
    hit.on('pointerdown', onBuy);

    const c = this.host.add.container(x, y, [...backdrop.parts, icon, name, price, desc, hit]);
    c.once(Phaser.GameObjects.Events.DESTROY, () => backdrop.dispose());
    c.setDepth(UI_DEPTH.OVERLAY_2);
    c.setSize(w, h);

    return {
      container: c,
      // 已购卡：整卡压暗 + 撤掉点击区域（容器本身不可交互，真正吃点击的是 hit 矩形）
      setSold: () => {
        backdrop.setHover(false);
        hit.disableInteractive();
        price.setText('已获得').setColor('#66bb6a');
        c.setAlpha(0.45);
      },
    };
  }

  /**
   * 开一支指向坊市的箭头。
   *
   * @param pullIn 把箭头从「玩家 + 半径」的位置再往玩家方向拉近多少像素。
   *   普通坊市给 50：180 的半径配上 52 宽箭头，手机上箭头贴在屏幕边缘，
   *   玩家第一眼往往只看到它的一半，反而认不出指向哪里；拉近 50 后整枚箭头落在
   *   视野内更好读。红色坊市不开（它的箭头已经和坊市重叠，再拉近会指到玩家脚下）。
   */
  showShopArrow(shopX: number, shopY: number, color: number, pullIn = 0): void {
    this.host.shopArrows.push({
      handle: createShopArrow(this.host.scene, color),
      shopX, shopY, color,
      life: SHOP_ARROW_SECONDS,
      t: 0,
      pullIn,
    });
  }

  /**
   * 撤掉指向某个坐标的箭头（坊市被买走时立即用，省掉一帧延迟）。
   * 容差 8px：同一位置不会有两个坊市，不必更精细。
   * 其它消失路径（过期 / 红色坊市打开后淡出）由 `updateShopArrows` 的目标校验兜底。
   */
  private clearShopArrowAt(x: number, y: number): void {
    for (let i = this.host.shopArrows.length - 1; i >= 0; i--) {
      const a = this.host.shopArrows[i];
      if (Math.hypot(a.shopX - x, a.shopY - y) < 8) {
        a.handle.destroy();
        this.host.shopArrows.splice(i, 1);
      }
    }
  }

  /**
   * 坊市箭头每帧推进：先校验目标还在 → 重算落点 → 重绘 → 到点销毁。
   *
   * 用 dt 而不是 delayedCall：暂停 / 掉帧时箭头的存活时间与游戏内时间一致，
   * 不会出现"暂停回来箭头已经过期"（与火行符箓同一套约定）。
   *
   * 目标校验是**唯一**的消失收口：红色坊市打开后 life 被压到 0.45s 淡出、
   * 坊市自然过期、used 被买走后销毁，都会让 group 里不再有这个坐标的活坊市，
   * 箭头随之在**同一帧**撤掉（坊市 s.update(dt) 在 update 里先于本方法执行）。
   * 不在每个销毁点各补一次 clearShopArrowAt，避免漏掉某条路径又指着空地闪 15 秒。
   */
  updateShopArrows(dt: number): void {
    if (this.host.shopArrows.length === 0) return;
    const shops = this.host.shops.getChildren() as Shop[];
    for (let i = this.host.shopArrows.length - 1; i >= 0; i--) {
      const a = this.host.shopArrows[i];
      let targetAlive = false;
      for (const s of shops) {
        if (!s.active) continue;
        // 与 clearShopArrowAt 同容差：同一位置不会有两个坊市
        if (Math.hypot(s.x - a.shopX, s.y - a.shopY) < 8) { targetAlive = true; break; }
      }
      if (!targetAlive) {
        a.handle.destroy();
        this.host.shopArrows.splice(i, 1);
        continue;
      }
      a.life -= dt;
      if (a.life <= 0) {
        a.handle.destroy();
        this.host.shopArrows.splice(i, 1);
        continue;
      }
      a.t += dt;
      this.updateShopArrowTransform(a);
    }
  }

  /** 只更新箭头的 transform（纹理已烘焙，不再每帧 clear 重绘） */
  private updateShopArrowTransform(a: ShopArrowItem): void {
    const dx = a.shopX - this.host.getPlayer().x;
    const dy = a.shopY - this.host.getPlayer().y;
    const dist = Math.hypot(dx, dy);
    // 已经站在坊市判定圈里：透明度归零（不再指方向）
    if (dist < 70) {
      a.handle.root.setAlpha(0);
      return;
    }
    const ang = Math.atan2(dy, dx);
    // 固定 180；坊市更近时收在两者之间，避免"指过头"。
    // pullIn 是各坊市自己的附加内缩（普通坊市 50）：在「两者之间」之后再往玩家挪，
    // 下限 56 是箭头本体（52 宽）不压到玩家身上的最小距离。
    const r = Math.max(56,
      Math.min(SHOP_ARROW_RADIUS, dist - 50) - (a.pullIn ?? 0));
    const fade = a.life < SHOP_ARROW_FADE ? a.life / SHOP_ARROW_FADE : 1;
    // 呼吸而非硬闪：0.78~1.0 之间正弦脉动，约 1.15Hz
    const pulse = 0.78 + 0.22 * Math.sin(a.t * 7.2);
    a.handle.update(this.host.getPlayer().x, this.host.getPlayer().y, ang, r, dist, fade * pulse, a.t);
  }

  /**
   * 在指定位置旁边开一个普通坊市（红色坊市专属位不留空）。
   *
   * 横向错开 SHOP_PAIR_GAP；靠世界右边界放不下就翻到左边，
   * 两端都被夹取时取「离红坊市更远」的那一侧，保证两个判定圈不重叠。
   */
  spawnShopBeside(x: number, y: number): void {
    const clampX = (v: number): number => Phaser.Math.Clamp(v, 80, WORLD_W - 80);
    const right = clampX(x + SHOP_PAIR_GAP);
    const left = clampX(x - SHOP_PAIR_GAP);
    const px = Math.abs(right - x) >= Math.abs(left - x) ? right : left;
    const py = Phaser.Math.Clamp(y, 80, WORLD_H - 80);
    this.host.shops.add(new Shop(this.host.scene, px, py));
    // 不再单独给普通坊市画箭头：两个坊市只差 130px，两支箭头会叠在同一方向显得像 bug，
    // 红色箭头指过去就能同时看到它们。
  }

  /** 生成商店（随机地点，距玩家适中） */
  spawnShop(): void {
    // 在玩家周围 400 像素左右生成（350~450）：比原先 300~600 更集中，
    // 避免坊市刷在视野外导致玩家来回空跑。
    const angle = Math.random() * Math.PI * 2;
    const dist = 350 + Math.random() * 100;
    let x = this.host.getPlayer().x + Math.cos(angle) * dist;
    let y = this.host.getPlayer().y + Math.sin(angle) * dist;
    x = Phaser.Math.Clamp(x, 80, WORLD_W - 80);
    y = Phaser.Math.Clamp(y, 80, WORLD_H - 80);
    const shop = new Shop(this.host.scene, x, y);
    this.host.shops.add(shop);
    // 金色闪烁箭头指示方向（pullIn 50：箭头整体往玩家挪近，手机上不再贴屏幕边缘）
    this.showShopArrow(x, y, COLORS.TEXT_GOLD, 50);

    // 坊市播报：统一走项目墨金细金线窄绶带 EventBanner（位于顶部血条堆叠下方，不挡屏幕中心玩家；
    // 登记在 WorldAnnounce 'banner' 频道，打开坊市面板时随 pauseForOverlay 自动回收）
    showEventBanner(this.host.scene, {
      title: '坊市现世',
      subtitle: '灵钱购法 · 红坊熔宝换业',
      color: 0xd8b574,
      hold: 1300,
    });
  }

  /**
   * 生成蓝色坊市：玩家周围 300 像素内，蓝色箭头指引。
   *
   * 不合并进 `spawnShop`：两者的距离策略（300 内 vs 300~600）、时长与提示文案都不同，
   * 合在一起后每个分支都要再判一次「这次是哪一种」。
   */
  spawnBlueShop(): void {
    const angle = Math.random() * Math.PI * 2;
    // 240~300：落在「300 范围附近」，又不至于贴脸出生直接触发
    const dist = BLUE_SHOP_SPAWN_RADIUS * (0.8 + Math.random() * 0.2);
    const x = Phaser.Math.Clamp(this.host.getPlayer().x + Math.cos(angle) * dist, 80, WORLD_W - 80);
    const y = Phaser.Math.Clamp(this.host.getPlayer().y + Math.sin(angle) * dist, 80, WORLD_H - 80);
    this.host.shops.add(new Shop(this.host.scene, x, y, false, true));
    this.showShopArrow(x, y, COLORS.SHOP_BLUE);

    this.clearBlueShopAnnounce();
    clearWorldAnnounces(this.host.scene, 'notice');
    showEventBanner(this.host.scene, {
      title: '自选坊市现世',
      subtitle: '熔铸法宝得业 · 业值升阶法术',
      color: 0x6fa8c7,
      hold: 1500,
    });
    // 横幅生命周期由 EventBanner 自管理并挂在 'banner' 频道，不再往旧 Text[] 容器里塞引用
    this.host.blueShopAnnounce = [];
  }

  /**
   * 收掉「自选坊市现世」提示。
   *
   * 提示在 ANNOUNCE(150) 层，坊市面板在 OVERLAY(100)：玩家在提示淡出前走进坊市时，
   * 字会压在面板标题上。打开面板时先杀补间再销毁，避免补间继续操作已销毁对象。
   */
  private clearBlueShopAnnounce(): void {
    clearWorldAnnounces(this.host.scene, 'banner');
    if (this.host.blueShopAnnounce.length === 0) return;
    this.host.tweens.killTweensOf(this.host.blueShopAnnounce);
    for (const t of this.host.blueShopAnnounce) { if (t.active) t.destroy(); }
    this.host.blueShopAnnounce = [];
  }

  /**
   * 记录一次「在普通坊市消费」。
   *
   * 每次消费把后续坊市的刷新间隔 +1 秒，并把**当前**倒计时也推后 1 秒，
   * 让惩罚当场兑现（否则要等下一轮重置才生效，玩家感知不到因果）。
   * 累计值封顶 SHOP_SPAWN_INTERVAL_MAX - SHOP_SPAWN_INTERVAL。
   */
  private addShopIntervalPenalty(): void {
    const cap = SHOP_SPAWN_INTERVAL_MAX - SHOP_SPAWN_INTERVAL;
    if (this.host.shopIntervalBonus >= cap) return;
    this.host.shopIntervalBonus = Math.min(cap, this.host.shopIntervalBonus + SHOP_BUY_INTERVAL_PENALTY);
    this.host.shopTimer += SHOP_BUY_INTERVAL_PENALTY;
  }

  /**
   * 打开坊市（普通：两个五行法术 + 一个普通法术三选一）。
   * 竖屏改成「三条横向商品行」：420px 宽下三张竖卡每张只剩 117px，
   * 名称要折行、描述挤到卡外，而横版行卡能把整行宽度让给文字。
   */
  openShop(shop: Shop): void {
    if (this.host.paused || this.host.gameOver || this.host.upgradeOverlay) return;
    if (this.host.shopTipCooldown > 0) return;

    const { cx, cy, w, h } = this.host.getCameraCenter();
    const portrait = w < 520;

    if (this.host.coin < this.host.shopCost) {
      this.host.shopTipCooldown = 3;
      showEventBanner(this.host.scene, {
        title: `${COIN_NAME}不足`,
        subtitle: `需要 ${this.host.shopCost} · 当前持有 ${this.host.coin}`,
        color: 0xc94f3a,
        hold: 1000,
      });
      return;
    }

    this.host.pauseForOverlay();
    this.host.setHudVisible(false);

    // 竖屏：1 列 × 3 行横版行卡；横屏：3 列竖版卡。
    // 先按卡片算面板高度，让框体紧贴内容 —— 固定 600 高会在 720p 上顶到 HUD 血条。
    const gap = portrait ? 12 : 16;
    // 竖屏行高随屏高浮动：800 高的手机上 100px 的行只占屏幕三分之一，上下各空一百多 px，
    // 看着像"没铺满"；按可用高度反算并夹在 92~124，小屏不至于挤、大屏不至于飘。
    const cardH = portrait
      ? Math.round(Math.min(124, Math.max(92, (h - 292) / 3)))
      : Math.min(300, h - 300);
    const rowsH = portrait ? cardH * 3 + gap * 2 : cardH;
    const panel = createShopPanel(this.host.scene, {
      cx, cy, w, h,
      height: 88 + rowsH + 26 + shopFooterHeight(portrait),
      accent: COLORS.TEXT_GOLD,
      title: '坊　市',
      subtitle: `每件 ${this.host.shopCost} ${COIN_NAME} · 购得后本坊市即散`,
      currency: `${COIN_NAME} ${this.host.coin}`,
      portrait,
    });
    this.host.upgradeOverlay = panel.root;

    const contentW = panel.width - 32;
    const contentH = panel.contentBottom - panel.contentTop;
    const cardW = portrait ? contentW : Math.min(224, (contentW - 32) / 3);

    const cards: UpgradeChoice[] = [];

    const rollChoices = (): Upgrade[] => {
      const shopAvailable = SHOP_SPELL_POOL.filter(u => (this.host.takenUpgrades[u.id] ?? 0) < u.maxStacks);
      const normalSpellPool = UPGRADE_POOL.filter(u => {
        if (!u.effect.unlockSpell) return false;
        return (this.host.takenUpgrades[u.id] ?? 0) < u.maxStacks;
      });
      return [
        ...[...shopAvailable].sort(() => Math.random() - 0.5).slice(0, 2),
        ...[...normalSpellPool].sort(() => Math.random() - 0.5).slice(0, 1),
      ];
    };

    const bindCardClick = (choice: UpgradeChoice): void => {
      choice.card.on('pointerdown', () => {
        if (this.host.coin < this.host.shopCost) {
          panel.tip(this.host.scene, `${COIN_NAME}不足：需要 ${this.host.shopCost}，当前 ${this.host.coin}`);
          return;
        }
        this.host.levelUp.confirmUpgradeCard(choice.card, () => {
          this.host.coin -= this.host.shopCost;
          playUiClickSound(true);
          this.host.shopCost = Math.min(SHOP_COST_MAX, Math.ceil(this.host.shopCost * SHOP_COST_GROWTH));
          this.addShopIntervalPenalty();
          this.selectShopUpgrade(choice.upgrade);
          shop.used = true;
          // 坊市被买走：指向它的箭头立刻撤掉，否则会指着空地继续闪十来秒
          this.clearShopArrowAt(shop.x, shop.y);
          shop.destroy();
        });
      });
    };

    const addCard = (upg: Upgrade, i: number, total: number): void => {
      let card: Phaser.GameObjects.Container;
      const base = {
        w: cardW,
        h: cardH,
        upg,
        taken: this.host.takenUpgrades[upg.id] ?? 0,
        stats: this.host.getStats(),
        index: i,
        portrait,
        price: this.host.shopCost,
        coin: this.host.coin,
        depth: UI_DEPTH.OVERLAY_2,
      };
      if (portrait) {
        // 按实际货数在行区居中：不足 3 件时不留底部空格
        const usedH = cardH * total + gap * Math.max(0, total - 1);
        const top = panel.contentTop + Math.max(0, (contentH - usedH) / 2);
        const y = top + cardH / 2 + i * (cardH + gap);
        card = createShopGoodsCard(this.host.scene, { ...base, x: cx, y });
      } else {
        // 按实际货数计算总宽并水平居中（修复 2 件货偏左留第 3 格空洞）
        const totalW = cardW * total + gap * Math.max(0, total - 1);
        const sx = cx - totalW / 2 + cardW / 2 + i * (cardW + gap);
        card = createShopGoodsCard(this.host.scene, {
          ...base, x: sx, y: panel.contentTop + contentH / 2,
        });
      }
      if (!portrait && shouldShowKeyboardHints()) {
        // 键帽放在底部购买键内左端：与居中的价格文字互不挤压
        card.add(createKeycap(this.host.scene, String(i + 1)).setPosition(-cardW / 2 + 35, cardH / 2 - 30));
      }
      panel.add(card);
      const choice: UpgradeChoice = { upgrade: upg, card };
      cards.push(choice);
      bindCardClick(choice);
    };

    // 货架复用：首次开门才掷，离开再进沿用同一批。
    // 0.7.8 起普通坊市「离开不销毁」，若每次开门都重掷，走出去再进来就是一次免费刷新。
    if (!shop.stock) shop.stock = rollChoices();
    // 期间被神使馈赠 / 三选一升到上限的卡要剔掉；全被剔空才重掷（属于补货，不是刷新）
    const keptStock = shop.stock.filter(u => (this.host.takenUpgrades[u.id] ?? 0) < u.maxStacks);
    const stock = keptStock.length > 0 ? keptStock : rollChoices();
    shop.stock = stock;
    stock.forEach((upg, i) => addCard(upg, i, stock.length));
    if (this.host.upgradeOverlay) {
      bindNumberKeysForOverlay(this.host.scene, this.host.upgradeOverlay, () => cards.map((c) => c.card));
    }

    // ===== 页脚按钮 =====
    // 每座普通坊市给 SHOP_FREE_REFRESH_MAX 次免费刷新；用完后同一按钮切换为收费刷新。
    // 收费刷新只换货不涨价：收「当前售价的三分之一」。
    // 与购买同价（旧值）会让"刷三次"等于"买两次"，刷新几乎没有性价比；
    // 三分之一让玩家愿意为「等一张想要的卡」付出小代价。
    const refreshCost = Math.ceil(this.host.shopCost / 3);
    const bw = portrait ? (contentW - 12) / 2 : 200;
    const gapB = 12;
    const refreshBtn = createShopButton(this.host.scene, cx - (bw + gapB) / 2, panel.footerY, {
      // 免费刷新剩余次数跨「离开 → 再进」保留（挂在 shop 上），否则重进就能白嫖
      label: shop.freeRefreshRemaining > 0 ? `免费刷新 (${shop.freeRefreshRemaining})` : `刷新 (${refreshCost})`,
      width: bw,
      color: CINE_GOLD_HEX,
      primary: true,
      onClick: () => {
        const freeRefresh = shop.freeRefreshRemaining > 0;
        if (!freeRefresh && this.host.coin < refreshCost) {
          panel.tip(this.host.scene, `刷新需要 ${refreshCost} ${COIN_NAME}，当前 ${this.host.coin}`);
          return;
        }
        const next = rollChoices();
        if (next.length === 0) return;
        shop.stock = next;
        if (freeRefresh) {
          shop.freeRefreshRemaining -= 1;
          refreshBtn.setLabel(shop.freeRefreshRemaining > 0
            ? `免费刷新 (${shop.freeRefreshRemaining})`
            : `刷新 (${refreshCost})`);
        } else {
          this.host.coin -= refreshCost;
          this.addShopIntervalPenalty();
          panel.setCurrency(`${COIN_NAME} ${this.host.coin}`);
        }
        for (const c of cards) {
          (c.card.getData('updateShopState') as ((p: number, n: number) => void) | undefined)?.(
            this.host.shopCost, this.host.coin,
          );
        }
        for (const c of cards) c.card.destroy(true);
        cards.length = 0;
        next.forEach((upg, i) => addCard(upg, i, next.length));
        refreshBtn.container.setAlpha(0.6);
        this.host.tweens.add({ targets: refreshBtn.container, alpha: 1, duration: 220 });
      },
    });
    panel.add(refreshBtn.container);

    const closeShop = (): void => {
      this.host.input.keyboard?.off('keydown-ESC', closeShop);
      this.host.upgradeOverlay?.destroy(true);
      this.host.upgradeOverlay = undefined;
      this.host.resumeGame();
      this.host.setHudVisible(true);
      // 离开后给 1.5s 冷却：否则人还站在坊市上，物理一恢复就又被弹开一次
      this.host.shopTipCooldown = 1.5;
    };
    const closeBtn = createShopButton(this.host.scene, cx + (bw + gapB) / 2, panel.footerY, {
      label: '× 离开坊市',
      width: bw,
      color: 0x9b9078,
      onClick: closeShop,
    });
    panel.add(closeBtn.container);
    this.bindShopEscClose(this.host.upgradeOverlay, closeShop);
  }

  /**
   * 坊市 ESC 离开绑定：监听生命周期严格跟随坊市弹层容器（弹层销毁或场景关闭即自动解绑）。
   *
   * 不能只靠 closeShop 函数内部 `off`：购买成交走 selectShopUpgrade 会直接销毁 upgradeOverlay，
   * 不经过 closeShop，残留的 ESC 监听会在下一次按 ESC 时再次执行 resumeGame，
   * 把 GameScene 刚打开的暂停菜单关掉（同一份 ShopSystem 上屡买一次就多一个残留监听）。
   */
  private bindShopEscClose(overlay: Phaser.GameObjects.Container | undefined, closeFn: () => void): void {
    const kb = this.host.input.keyboard;
    if (!kb || !overlay) return;
    let disposed = false;
    const cleanup = (): void => {
      if (disposed) return;
      disposed = true;
      kb.off('keydown-ESC', onEsc);
      overlay.off('destroy', cleanup);
      this.host.scene.events.off('shutdown', cleanup);
    };
    const onEsc = (): void => {
      if (disposed) return;
      // 防御：若弹层已失效但不是当前主弹层，静默自清理，绝不触碰暂停/恢复状态
      if (!overlay.active || this.host.upgradeOverlay !== overlay) { cleanup(); return; }
      closeFn();
      cleanup();
    };
    kb.on('keydown-ESC', onEsc);
    overlay.once('destroy', cleanup);
    this.host.scene.events.once('shutdown', cleanup);
  }

  /** 选择商店法术 */
  private selectShopUpgrade(upg: Upgrade): void {
    // 坊市买法术是「换构筑」，不给境界成长；只把生命上限的变化同步到当前血量
    const maxHpBefore = this.host.getStats().maxHp;
    applyUpgradeWithCelebration(this.host.scene, this.host.getStats(), upg);
    this.host.takenUpgrades[upg.id] = (this.host.takenUpgrades[upg.id] ?? 0) + 1;
    this.host.getPlayer().onUpgrade(maxHpBefore);

    this.host.upgradeOverlay?.destroy(true);
    this.host.upgradeOverlay = undefined;
    this.host.resumeGame();
    this.host.setHudVisible(true);
  }
}
