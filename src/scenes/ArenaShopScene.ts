import { viewW, viewH, applyRenderScale } from '../utils/render';
/**
 * 论星武会商店场景
 *
 * 三个货架，数据全部来自主线系统：
 *   属性 → ArenaConfig.ARENA_SHOP_ATTRS（取自 UPGRADE_POOL）
 *   法术 → ArenaConfig.ARENA_SHOP_SPELLS（取自 SHOP_SPELL_POOL）
 *   法宝 → ArenaConfig.ARENA_SHOP_TREASURES（取自 TREASURE_POOL）
 *   符箓 → ArenaTalismans.ARENA_TALISMANS（竞技场独有消耗品）
 *
 * 购买一律走 UpgradeSystem.applyUpgrade，因此法术会自动叠加升级甚至进化，
 * 不再出现"买两次同一个法术 = 两个独立法术条目"的问题。
 */
import Phaser from 'phaser';
import { PlayerStats, Upgrade, applyUpgrade } from '../systems/UpgradeSystem';
import {
  ARENA_WAVES, ARENA_SHOP_ATTRS, ARENA_SHOP_SPELLS, ARENA_SHOP_TREASURES,
  ARENA_PRICE, treasurePrice,
} from '../systems/ArenaConfig';
import { ARENA_TALISMANS, TalismanInventory, getTalisman } from '../systems/ArenaTalismans';
import { Treasure, GRADE_COLORS } from '../systems/TreasureSystem';
import { invalidateSafeAreaCache } from '../utils/safeArea';
import { uiScale, scaledFont } from '../utils/responsive';
import { wrapByChars } from '../utils/format';
import { glyphTexture, toGlyphKind } from '../ui/Glyphs';
import { upgradeIcon, UpgradeIconRef } from '../ui/UpgradeIcon';
import { rarityColor } from '../ui/UpgradeCard';
import { ELEMENT_COLORS } from '../systems/ElementSystem';

import { COLORS } from '../utils/colors';
import { UI_DEPTH } from '../utils/depth';
type ShopTab = 'attr' | 'spell' | 'treasure' | 'talisman';

/** 商品行高 */
const ROW_H = 54;

/** 页签视图（选中态靠重绘 graphics 表达，而不是切 backgroundColor） */
interface TabView {
  id: ShopTab;
  g: Phaser.GameObjects.Graphics;
  label: Phaser.GameObjects.Text;
  x: number;
  y: number;
  w: number;
  h: number;
}

export class ArenaShopScene extends Phaser.Scene {
  private stats!: PlayerStats;
  private currentWave = 0;
  private talismanInventory: TalismanInventory = {};
  /** 已购买次数（用于属性/法术的叠加上限判定） */
  private taken: Record<string, number> = {};
  private currentTab: ShopTab = 'attr';
  private page = 0;

  private panel!: Phaser.GameObjects.Container;
  private coinText!: Phaser.GameObjects.Text;
  private pageText!: Phaser.GameObjects.Text;
  private tabViews: TabView[] = [];

  constructor() {
    super('ArenaShop');
  }

  create(): void {
    applyRenderScale(this);
    invalidateSafeAreaCache();
    const k = uiScale(viewW(this), viewH(this));

    this.stats = this.registry.get('arenaStats') as PlayerStats;
    this.currentWave = (this.registry.get('arenaWave') as number) ?? 0;
    this.talismanInventory = (this.registry.get('arenaTalismans') as TalismanInventory) ?? {};
    this.taken = (this.registry.get('arenaTaken') as Record<string, number>) ?? {};

    const W = viewW(this);
    const H = viewH(this);
    this.add.rectangle(W / 2, H / 2, W, H, 0x1a0a2e, 0.95).setDepth(UI_DEPTH.OVERLAY);
    this.panel = this.add.container(0, 0).setDepth(UI_DEPTH.OVERLAY_2);

    // 标题：显示刚通过的波次
    const clearedName = ARENA_WAVES[this.currentWave - 1]?.name ?? '';
    this.panel.add(this.buildText(
      W / 2, 26,
      `论星武会 · 休整${clearedName ? `（${clearedName}已通过）` : ''}`,
      scaledFont(20, k), '#ce93d8',
    ));

    // 岁铢
    const coinIcon = this.add.graphics();
    coinIcon.fillStyle(COLORS.PLAYER, 1); coinIcon.fillCircle(W / 2 - 52, 58, 10);
    coinIcon.fillStyle(COLORS.PLAYER_AURA, 1); coinIcon.fillCircle(W / 2 - 52, 58, 7);
    coinIcon.lineStyle(1, COLORS.WHITE, 0.6); coinIcon.strokeCircle(W / 2 - 52, 58, 10);
    this.panel.add(coinIcon);
    this.coinText = this.add.text(W / 2 - 36, 58, `${this.stats.karma}`, {
      fontFamily: 'Microsoft YaHei, sans-serif', fontSize: scaledFont(18, k),
      color: '#4dd0e1', fontStyle: 'bold',
    }).setOrigin(0, 0.5);
    this.panel.add(this.coinText);

    // 标签
    const tabs: { id: ShopTab; label: string }[] = [
      { id: 'attr', label: '属性' },
      { id: 'spell', label: '法术' },
      { id: 'treasure', label: '法宝' },
      { id: 'talisman', label: '符箓' },
    ];
    const tabW = Math.min(96, (W - 40) / tabs.length);
    const tabH = 34;
    this.tabViews = [];
    tabs.forEach((tab, i) => {
      const tx = W / 2 + (i - (tabs.length - 1) / 2) * (tabW + 8);
      const g = this.add.graphics();
      const label = this.add.text(tx, 92, tab.label, {
        fontFamily: 'Microsoft YaHei, sans-serif', fontSize: scaledFont(16, k),
        color: '#ffffff', fontStyle: 'bold',
      }).setOrigin(0.5);
      const hit = this.add.rectangle(tx, 92, tabW, tabH, COLORS.BLACK, 0)
        .setInteractive({ useHandCursor: true });
      hit.on('pointerdown', () => {
        if (this.currentTab === tab.id) return;
        this.currentTab = tab.id;
        this.page = 0;
        this.paintTabs();
        this.refreshGoods();
      });
      this.tabViews.push({ id: tab.id, g, label, x: tx, y: 92, w: tabW, h: tabH });
      this.panel.add([g, label, hit]);
    });
    this.paintTabs();

    // 翻页控件
    const prev = this.add.text(W / 2 - 70, H - 78, '◀', {
      fontFamily: 'Microsoft YaHei, sans-serif', fontSize: scaledFont(20, k),
      color: '#ffffff', fontStyle: 'bold', backgroundColor: '#37474f', padding: { x: 10, y: 4 },
    }).setOrigin(0.5).setInteractive({ useHandCursor: true });
    const next = this.add.text(W / 2 + 70, H - 78, '▶', {
      fontFamily: 'Microsoft YaHei, sans-serif', fontSize: scaledFont(20, k),
      color: '#ffffff', fontStyle: 'bold', backgroundColor: '#37474f', padding: { x: 10, y: 4 },
    }).setOrigin(0.5).setInteractive({ useHandCursor: true });
    this.pageText = this.add.text(W / 2, H - 78, '', {
      fontFamily: 'Microsoft YaHei, sans-serif', fontSize: scaledFont(13, k), color: '#b0bec5',
    }).setOrigin(0.5);
    prev.on('pointerdown', () => { this.page = Math.max(0, this.page - 1); this.refreshGoods(); });
    next.on('pointerdown', () => { this.page += 1; this.refreshGoods(); });
    this.panel.add([prev, next, this.pageText]);

    // 继续
    const continueBtn = this.add.text(W / 2, H - 34, '▶ 继续战斗', {
      fontFamily: 'Microsoft YaHei, sans-serif', fontSize: scaledFont(20, k),
      color: '#ffffff', fontStyle: 'bold', backgroundColor: '#7b1fa2', padding: { x: 20, y: 8 },
    }).setOrigin(0.5).setInteractive({ useHandCursor: true });
    continueBtn.on('pointerdown', () => {
      this.registry.set('arenaStats', this.stats);
      this.registry.set('arenaTalismans', this.talismanInventory);
      this.registry.set('arenaTaken', this.taken);
      this.scene.start('Arena');
    });
    this.panel.add(continueBtn);

    this.refreshGoods();
  }

  /**
   * 重绘页签。
   * 此前切 tab 只改 `currentTab` 与商品列表，按钮样式完全没变——用户看不出自己在哪一页。
   * 现在的选中态：底色提亮 + 2px 亮描边 + 顶部高光 + 底部小三角。
   */
  private paintTabs(): void {
    for (const v of this.tabViews) {
      const on = v.id === this.currentTab;
      const g = v.g;
      const left = v.x - v.w / 2;
      const top = v.y - v.h / 2;
      g.clear();
      // 投影
      g.fillStyle(COLORS.BLACK, 0.35);
      g.fillRoundedRect(left, top + 2, v.w, v.h, 7);
      // 主体
      g.fillStyle(on ? 0x7b1fa2 : 0x4a148c, on ? 0.95 : 0.38);
      g.fillRoundedRect(left, top, v.w, v.h, 7);
      if (on) {
        g.fillStyle(COLORS.WHITE, 0.14);
        g.fillRoundedRect(left, top, v.w, v.h * 0.48, 7);
      }
      // 描边
      g.lineStyle(on ? 2 : 1, on ? 0xce93d8 : 0x7b1fa2, on ? 1 : 0.55);
      g.strokeRoundedRect(left, top, v.w, v.h, 7);
      // 选中指示三角
      if (on) {
        g.fillStyle(0xce93d8, 1);
        g.fillTriangle(v.x - 5, top + v.h + 1, v.x + 5, top + v.h + 1, v.x, top + v.h + 7);
      }
      v.label.setColor(on ? '#ffffff' : '#b39ddb');
    }
  }

  private buildText(
    x: number, y: number, content: string, fontSize: string, color: string,
  ): Phaser.GameObjects.Text {
    return this.add.text(x, y, content, {
      fontFamily: 'Microsoft YaHei, sans-serif', fontSize, color,
      fontStyle: 'bold', stroke: '#000', strokeThickness: 4,
    }).setOrigin(0.5);
  }

  /** 当前货架的商品（统一成统一结构，便于分页渲染） */
  private currentGoods(): ShopItem[] {
    switch (this.currentTab) {
      case 'attr':
        return ARENA_SHOP_ATTRS.map(u => this.upgradeToItem(u, ARENA_PRICE.attr));
      case 'spell':
        return ARENA_SHOP_SPELLS.map(u => this.upgradeToItem(u, ARENA_PRICE.spell));
      case 'treasure':
        return ARENA_SHOP_TREASURES.map(t => ({
          id: t.id,
          name: t.name,
          desc: t.desc,
          price: treasurePrice(t.grade),
          maxed: false,
          // 已装备同名法宝不可重复购买
          disabled: this.isTreasureOwned(t.id),
          accent: GRADE_COLORS[t.grade],
          // 图标按五行出纹样（法宝数据里 element 是最可靠的分类维度），边框仍用品质色
          icon: {
            tex: glyphTexture(this, toGlyphKind(t.element)),
            tint: ELEMENT_COLORS[t.element] ?? GRADE_COLORS[t.grade],
          },
          onBuy: () => this.buyTreasure(t),
        }));
      case 'talisman':
        return ARENA_TALISMANS.map(t => {
          const owned = this.talismanInventory[t.id] ?? 0;
          return {
            id: t.id,
            name: t.name,
            desc: t.desc,
            price: t.price,
            maxed: owned >= t.maxStack,
            disabled: false,
            label: `${t.name}（${owned}/${t.maxStack}）`,
            accent: 0xce93d8,
            icon: { tex: glyphTexture(this, 'none'), tint: 0xffd54f },
            onBuy: () => this.buyTalisman(t.id),
          };
        });
    }
  }

  private upgradeToItem(u: Upgrade, price: number): ShopItem {
    const bought = this.taken[u.id] ?? 0;
    const maxed = u.maxStacks > 0 && bought >= u.maxStacks;
    return {
      id: u.id,
      name: u.name,
      desc: u.desc,
      price,
      maxed,
      disabled: false,
      label: u.maxStacks > 0 ? `${u.name}（${bought}/${u.maxStacks}）` : u.name,
      // 与三选一卡片共用同一份品阶色（四阶紫 / 八阶金），别再各写一份三目
      accent: rarityColor(u),
      icon: upgradeIcon(this, u),
      onBuy: () => this.buyUpgrade(u, price),
    };
  }

  // ===== 购买 =====

  private buyUpgrade(u: Upgrade, price: number): void {
    if (this.stats.karma < price) return;
    const bought = this.taken[u.id] ?? 0;
    if (u.maxStacks > 0 && bought >= u.maxStacks) return;
    this.stats.karma -= price;
    // 主线逻辑：自动处理叠加、进化与属性累加
    applyUpgrade(this.stats, u);
    this.taken[u.id] = bought + 1;
    this.afterPurchase();
  }

  private buyTreasure(t: Treasure): void {
    const price = treasurePrice(t.grade);
    if (this.stats.karma < price) return;
    if (this.isTreasureOwned(t.id)) return;
    this.stats.karma -= price;
    // 优先装入空槽，槽位满则进背包
    const empty = this.stats.equippedTreasures.findIndex(slot => slot === null);
    // 克隆池中对象，避免运行时改动污染 TREASURE_POOL
    const owned: Treasure = { ...t, effect: { ...t.effect } };
    if (empty >= 0) this.stats.equippedTreasures[empty] = owned;
    else this.stats.treasures.push(owned);
    this.afterPurchase();
  }

  private buyTalisman(id: string): void {
    const t = getTalisman(id);
    if (!t) return;
    const owned = this.talismanInventory[id] ?? 0;
    if (owned >= t.maxStack) return;
    if (this.stats.karma < t.price) return;
    this.stats.karma -= t.price;
    this.talismanInventory[id] = owned + 1;
    this.afterPurchase();
  }

  /** 是否已持有该法宝（装备中或背包内） */
  private isTreasureOwned(id: string): boolean {
    return this.stats.equippedTreasures.some(s => s?.id === id)
      || this.stats.treasures.some(t => t.id === id);
  }

  private afterPurchase(): void {
    this.coinText.setText(`${this.stats.karma}`);
    this.refreshGoods();
  }

  // ===== 渲染 =====

  private refreshGoods(): void {
    const W = viewW(this);
    const H = viewH(this);

    // 清掉上一次的货架
    for (const obj of this.panel.list.filter(o => o.name === 'goods')) {
      this.panel.remove(obj, true);
    }

    const goods = this.currentGoods();
    const startY = 124;
    const available = H - startY - 96;
    const perPage = Math.max(1, Math.floor(available / (ROW_H + 5)));
    const pageCount = Math.max(1, Math.ceil(goods.length / perPage));
    this.page = Phaser.Math.Clamp(this.page, 0, pageCount - 1);
    this.pageText.setText(`${this.page + 1} / ${pageCount}`);

    const slice = goods.slice(this.page * perPage, (this.page + 1) * perPage);
    slice.forEach((item, i) => this.drawItem(W / 2, startY + i * (ROW_H + 5), item));
  }

  private drawItem(x: number, y: number, item: ShopItem): void {
    const k = uiScale(viewW(this), viewH(this));
    const W = viewW(this);
    const rowW = W - 40;

    const affordable = this.stats.karma >= item.price && !item.maxed && !item.disabled;
    const accent = item.accent ?? COLORS.PLAYER;

    const bg = this.add.rectangle(x, y, rowW, ROW_H, 0x2a1a4e, 0.8)
      .setStrokeStyle(1, 0x7b1fa2, 0.5).setName('goods');
    this.panel.add(bg);

    // 左端分类色条：扫一眼就能分出属性 / 法术 / 法宝 / 符箓
    const bar = this.add.rectangle(
      x - rowW / 2 + 2.5, y, 3, ROW_H - 6, accent, affordable ? 0.95 : 0.35,
    ).setName('goods');
    this.panel.add(bar);

    // 图标位：30px 圆角槽 + 分类色描边
    const slotX = x - rowW / 2 + 34;
    const slot = this.add.graphics().setName('goods');
    slot.fillStyle(COLORS.BLACK, 0.32);
    slot.fillRoundedRect(slotX - 15, y - 15, 30, 30, 7);
    slot.lineStyle(1, accent, affordable ? 0.6 : 0.25);
    slot.strokeRoundedRect(slotX - 15, y - 15, 30, 30, 7);
    this.panel.add(slot);
    if (item.icon) {
      const img = this.add.image(slotX, y, item.icon.tex)
        .setDisplaySize(24, 24).setName('goods');
      if (item.icon.tint !== undefined) img.setTint(item.icon.tint);
      if (!affordable) img.setAlpha(0.4);
      this.panel.add(img);
    }

    const textX = x - rowW / 2 + 56;
    const name = this.add.text(textX, y - 12, item.label ?? item.name, {
      fontFamily: 'Microsoft YaHei, sans-serif', fontSize: scaledFont(14, k),
      color: affordable ? '#ffd54f' : '#9e9e9e', fontStyle: 'bold',
    }).setName('goods');
    this.panel.add(name);

    // 描述：按可用宽度折行，超出一行就用省略号收尾（原来直接铺满会撞到右侧按钮）
    const descCols = Math.max(8, Math.floor((rowW - 56 - 100) / 12));
    const descLines = wrapByChars(item.desc, descCols).split('\n');
    const descLine = descLines.length > 1 ? descLines[0].replace(/[。，、]$/, '') + '…' : descLines[0];
    const desc = this.add.text(textX, y + 7, descLine, {
      fontFamily: 'Microsoft YaHei, sans-serif', fontSize: scaledFont(11, k), color: '#b0bec5',
    }).setName('goods');
    if (!affordable) desc.setAlpha(0.6);
    this.panel.add(desc);

    const btnLabel = item.maxed ? '已满' : `${item.price}岁铢`;
    const btnColor = item.maxed ? '#546e7a' : affordable ? '#4a148c' : '#37474f';
    const btn = this.add.text(x + rowW / 2 - 46, y, btnLabel, {
      fontFamily: 'Microsoft YaHei, sans-serif', fontSize: scaledFont(13, k),
      color: '#ffffff', fontStyle: 'bold', backgroundColor: btnColor, padding: { x: 8, y: 4 },
    }).setOrigin(0.5).setName('goods');
    if (!item.maxed && !item.disabled) {
      btn.setInteractive({ useHandCursor: true });
      btn.on('pointerdown', item.onBuy);
    }
    this.panel.add(btn);
  }
}

/** 统一的商品展示结构 */
interface ShopItem {
  id: string;
  name: string;
  desc: string;
  price: number;
  maxed: boolean;
  disabled: boolean;
  /** 覆盖显示名（含进度） */
  label?: string;
  /** 分类色（左端色条 + 图标槽描边） */
  accent?: number;
  /** 32px 图标位（属性/法术走升级图标，法宝/符箓走纹样） */
  icon?: UpgradeIconRef;
  onBuy: () => void;
}
