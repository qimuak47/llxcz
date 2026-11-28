/**
 * LevelUpSystem —— 升级三选一展示 / 选择结算（GameScene 拆分第 5 步）。
 *
 * 卡片尺寸计算、三选一弹层（含免费刷新）、选中后的属性结算与连续升级链路
 * 迁到这里；玩家属性对象、已选升级计数、升级遮罩容器仍由 GameScene 持有，
 * 通过 host 读写注入 —— HUD、存档等原有读写路径不用改。
 */
import Phaser from 'phaser';
import { viewW } from '../utils/render';
import { COLORS, COLOR_STR } from '../utils/colors';
import { UI_DEPTH } from '../utils/depth';
import { createShopButton } from '../ui/ShopPanel';
import {
  createUpgradeCard as buildUpgradeCard, confirmUpgradeCard as playCardConfirm,
} from '../ui/UpgradeCard';
import { PlayerStats, Upgrade, rollUpgrades, applyUpgrade } from './UpgradeSystem';
import { Player } from '../entities/Player';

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
      return { cardW: Math.min(150, screenW * 0.28), cardH: 220, gap: 12 };
    } else if (screenW < 800) {
      return { cardW: 180, cardH: 260, gap: 16 };
    }
    return { cardW: 220, cardH: 300, gap: 30 };
  }

  createUpgradeCard(
    x: number, y: number, w: number, h: number, upg: Upgrade, index = 0,
  ): Phaser.GameObjects.Container {
    return buildUpgradeCard(this.h.scene, {
      x, y, w, h, upg, index,
      taken: this.h.takenUpgrades[upg.id] ?? 0,
      depth: UI_DEPTH.OVERLAY_2,
    });
  }

  confirmUpgradeCard(card: Phaser.GameObjects.Container, onConfirm: () => void): void {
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
    const blockH = 36 + 44 + 52 + cardH + 52;
    const blockTop = cy - blockH / 2;

    const mask = h.add.rectangle(cx, cy, w, viewHgt, COLORS.BLACK, 0.7);

    const title = h.add.text(cx, blockTop + 18, `境界突破 · 筑基 ${h.level} 层`, {
      fontFamily: 'Microsoft YaHei, sans-serif',
      fontSize: '36px',
      color: COLOR_STR.GOLD,
      fontStyle: 'bold',
      stroke: '#000',
      strokeThickness: 4,
    }).setOrigin(0.5).setDepth(UI_DEPTH.OVERLAY_2);

    const subtitle = h.add.text(cx, blockTop + 62, '三选其一，凝练磁场之道', {
      fontFamily: 'Microsoft YaHei, sans-serif',
      fontSize: '16px',
      color: COLOR_STR.DIM,
    }).setOrigin(0.5).setDepth(UI_DEPTH.OVERLAY_2);

    const totalW = cardW * 3 + gap * 2;
    const startX = cx - totalW / 2 + cardW / 2;
    const cardY = blockTop + 132 + cardH / 2;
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
        const choice: UpgradeChoice = { upgrade: upg, card };
        cards.push(choice);
        h.upgradeOverlay?.add(card);
        bindCardClick(choice);
      });
    };

    const refreshBtn = createShopButton(h.scene, cx, blockTop + 132 + cardH + 26, {
      label: '↻ 免费刷新 (1)',
      width: Math.min(220, w - 40),
      color: COLORS.INFO,
      primary: true,
      fontSize: w < 500 ? 14 : 16,
      onClick: () => {
        if (!freeRefreshAvailable || !h.upgradeOverlay) return;
        const next = rollUpgrades(h.takenUpgrades, initialChoices.length);
        if (next.length === 0) return;
        freeRefreshAvailable = false;
        rebuildCards(next);
        h.tweens.add({
          targets: refreshBtn.container,
          alpha: 0,
          duration: 180,
          onComplete: () => refreshBtn.container.destroy(true),
        });
      },
    });

    h.upgradeOverlay = h.add.container(0, 0, [mask, title, subtitle, refreshBtn.container]);
    h.upgradeOverlay.setDepth(UI_DEPTH.OVERLAY);
    rebuildCards(initialChoices);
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
    applyUpgrade(h.getStats(), upg);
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
