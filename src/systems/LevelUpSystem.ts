/**
 * LevelUpSystem —— 升级三选一展示 / 选择结算（GameScene 拆分第 5 步）。
 *
 * 卡片尺寸计算、三选一弹层（含免费刷新）、选中后的属性结算与连续升级链路
 * 迁到这里；玩家属性对象、已选升级计数、升级遮罩容器仍由 GameScene 持有，
 * 通过 host 读写注入 —— HUD、存档等原有读写路径不用改。
 */
import Phaser from 'phaser';
import { viewW, viewH } from '../utils/render';

import { UI_DEPTH } from '../utils/depth';
import {
  createUpgradeCard as buildUpgradeCard, confirmUpgradeCard as playCardConfirm,
} from '../ui/UpgradeCard';
import {
  CINE, createCineCard, createCineButton, confirmCineCard, cineRule,
} from '../ui/CinematicCard';
import { createKeycap, shouldShowKeyboardHints, bindNumberKeysForOverlay } from '../ui/Keycap';
import { PlayerStats, Upgrade, rollUpgrades } from './UpgradeSystem';
import { applyUpgradeWithCelebration } from './UpgradeCelebration';
import { Player } from '../entities/Player';
import { FONT_SERIF, FONT_SANS } from '../ui/LacquerStyle';

interface UpgradeChoice {
  upgrade: Upgrade;
  card: Phaser.GameObjects.Container;
}

export interface LevelUpHost {
  scene: Phaser.Scene;
  add: Phaser.GameObjects.GameObjectFactory;
  tweens: Phaser.Tweens.TweenManager;
  getCameraCenter(): { cx: number; cy: number; w: number; h: number };
  pauseForOverlay(): void;
  resumeGame(): void;
  setHudVisible(visible: boolean): void;
  getStats(): PlayerStats;
  getPlayer(): Player;
  readonly level: number;
  upgradeOverlay?: Phaser.GameObjects.Container;
  takenUpgrades: Record<string, number>;
  pendingLevelUps: number;
}

export class LevelUpSystem {
  constructor(private readonly h: LevelUpHost) {}

  calcCardSize(): { cardW: number; cardH: number; gap: number } {
    const screenW = viewW(this.h.scene);
    if (screenW < 500) {
      // 手机三选一：两侧各留 14px、卡间距 10px，卡宽可达 120~124px；卡高按屏高 33% 弹性伸缩（225~285）
      const gap = 10;
      const cardW = Math.min(124, Math.floor((screenW - 28 - gap * 2) / 3));
      const cardH = Math.round(Math.min(285, Math.max(225, viewH(this.h.scene) * 0.33)));
      return { cardW, cardH, gap };
    } else if (screenW < 800) {
      return { cardW: 180, cardH: 260, gap: 16 };
    }
    return { cardW: 220, cardH: 300, gap: 30 };
  }

  /**
   * 建一张升级卡。
   *
   * `style` 默认 `'cinematic'`：三选一（境界突破 / 天劫馈赠）都走主菜单那套暗金切角板。
   * 坊市货架也统一到电影风卡（v1.2.22）：亮蓝圆角卡塞进暗金切角框里像贴纸，
   * `'shop'` 分支保留但已无调用点，留给需要亮色货卡的场景；
   * 但同一处弹层里不允许出现两种语言，所以调用方必须显式选边。
   */
  createUpgradeCard(
    x: number, y: number, w: number, h: number, upg: Upgrade, index = 0,
    style: 'cinematic' | 'shop' = 'cinematic',
  ): Phaser.GameObjects.Container {
    if (style === 'shop') {
      return buildUpgradeCard(this.h.scene, {
        x, y, w, h, upg, index,
        taken: this.h.takenUpgrades[upg.id] ?? 0,
        depth: UI_DEPTH.OVERLAY_2,
      });
    }
    return createCineCard(this.h.scene, {
      x, y, w, h, upg, index,
      taken: this.h.takenUpgrades[upg.id] ?? 0,
      stats: this.h.getStats(),
      depth: UI_DEPTH.OVERLAY_2,
    });
  }

  confirmUpgradeCard(card: Phaser.GameObjects.Container, onConfirm: () => void): void {
    // 两种卡各用自己那套确认反馈：暗金板配金线扫过，亮色卡配白光闪
    if (card.getData('style') === 'cinematic') {
      confirmCineCard(this.h.scene, card, onConfirm);
      return;
    }
    playCardConfirm(this.h.scene, card, onConfirm);
  }

  showUpgradeChoices(): void {
    const h = this.h;
    h.upgradeOverlay?.destroy(true);
    h.upgradeOverlay = undefined;

    h.pauseForOverlay();
    h.setHudVisible(false);

    const initialChoices = rollUpgrades(h.takenUpgrades, 3);
    if (initialChoices.length === 0) {
      h.pendingLevelUps--;
      h.resumeGame();
      h.setHudVisible(true);
      if (h.pendingLevelUps > 0) this.showUpgradeChoices();
      return;
    }

    const { cx, cy, w, h: viewHgt } = h.getCameraCenter();

    const { cardW, cardH, gap } = this.calcCardSize();
    const compact = w < 500;
    const headerH = compact ? 110 : 148;
    const blockH = headerH + cardH + (compact ? 62 : 56);
    const blockTop = cy - blockH / 2;

    // 遮罩：比旧版更深更冷，贴近主菜单的底色（0x020405），不抢卡片
    const mask = h.add.rectangle(cx, cy, w, viewHgt, 0x020405, 0.82);

    // 标题：米白大字 + Georgia 小注脚，下面一道金细线（主菜单的标题组同款）
    const title = h.add.text(cx, blockTop + (compact ? 22 : 10), `境界突破 · 筑基 ${h.level} 层`, {
      fontFamily: FONT_SERIF,
      fontSize: compact ? '28px' : '34px',
      color: CINE.ivory,
      fontStyle: 'bold',
    }).setOrigin(0.5).setDepth(UI_DEPTH.OVERLAY_2);

    const caption = h.add.text(cx, blockTop + (compact ? 50 : 44), `BREAKTHROUGH · LEVEL ${h.level}`, {
      fontFamily: 'Georgia, serif',
      fontSize: '11px',
      color: CINE.muted,
    }).setOrigin(0.5).setDepth(UI_DEPTH.OVERLAY_2);

    const rule = cineRule(h.scene, cx - 120, blockTop + (compact ? 65 : 60), 240, 0.22);
    rule.setDepth(UI_DEPTH.OVERLAY_2);

    const subtitle = h.add.text(cx, blockTop + (compact ? 85 : 76), '三选其一，凝练磁场之道', {
      fontFamily: FONT_SANS,
      fontSize: '15px',
      color: '#e4dac4',
    }).setOrigin(0.5).setDepth(UI_DEPTH.OVERLAY_2);

    const totalW = cardW * 3 + gap * 2;
    const startX = cx - totalW / 2 + cardW / 2;
    const cardY = blockTop + headerH + cardH / 2;
    const cards: UpgradeChoice[] = [];
    let freeRefreshAvailable = true;

    const bindCardClick = (choice: UpgradeChoice): void => {
      choice.card.on('pointerdown', () => {
        this.confirmUpgradeCard(choice.card, () => this.selectUpgrade(choice.upgrade));
      });
    };
    const rebuildCards = (upgrades: Upgrade[]): void => {
      for (const old of cards) old.card.destroy(true);
      cards.length = 0;
      upgrades.forEach((upg, i) => {
        const x = startX + i * (cardW + gap);
        const card = this.createUpgradeCard(x, cardY, cardW, cardH, upg, i);
        card.setDepth(UI_DEPTH.OVERLAY_2);
        if (!compact && shouldShowKeyboardHints()) {
          card.add(createKeycap(h.scene, String(i + 1)).setPosition(0, -cardH / 2 + 14));
        }
        const choice: UpgradeChoice = { upgrade: upg, card };
        cards.push(choice);
        h.upgradeOverlay?.add(card);
        bindCardClick(choice);
      });
    };

    const refreshBtn = createCineButton(
      h.scene,
      cx, blockTop + headerH + cardH + 30,
      Math.min(196, w - 40), w < 500 ? 38 : 42,
      '免费刷新 (1)',
      () => {
        if (!freeRefreshAvailable || !h.upgradeOverlay) return;
        const next = rollUpgrades(h.takenUpgrades, initialChoices.length);
        if (next.length === 0) return;
        freeRefreshAvailable = false;
        rebuildCards(next);
        h.tweens.add({
          targets: refreshBtn,
          alpha: 0,
          duration: 180,
          onComplete: () => refreshBtn.destroy(true),
        });
      },
      { centered: true },
    ).setDepth(UI_DEPTH.OVERLAY_2);

    h.upgradeOverlay = h.add.container(0, 0, [mask, title, caption, rule, subtitle, refreshBtn]);
    h.upgradeOverlay.setDepth(UI_DEPTH.OVERLAY);
    rebuildCards(initialChoices);
    bindNumberKeysForOverlay(h.scene, h.upgradeOverlay, () => cards.map((c) => c.card));
  }

  /**
   * 选择升级卡。
   *
   * 境界成长（+15 生命 / +0.5 防御 / +1 伤害 / +10 拾取）**不在这里**：
   * 它挂在真正涨境界的 GameScene.gainXP 上。这里只调 onUpgrade 做血量同步，
   * 保证「加生命上限的卡」不会让玩家看起来更虚。
   */
  selectUpgrade(upg: Upgrade): void {
    const h = this.h;
    const maxHpBefore = h.getStats().maxHp;
    applyUpgradeWithCelebration(h.scene, h.getStats(), upg);
    h.takenUpgrades[upg.id] = (h.takenUpgrades[upg.id] ?? 0) + 1;
    h.getPlayer().onUpgrade(maxHpBefore);

    h.upgradeOverlay?.destroy(true);
    h.upgradeOverlay = undefined;
    h.pendingLevelUps--;

    if (h.pendingLevelUps > 0) {
      this.showUpgradeChoices();
    } else {
      h.resumeGame();
      h.setHudVisible(true);
    }
  }
}
