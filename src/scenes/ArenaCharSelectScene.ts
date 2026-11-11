import { viewW, viewH, applyRenderScale } from '../utils/render';
/**
 * 论星武会角色选择场景
 *
 * 角色数据与初始装备由 ArenaCharacters 统一提供（createArenaStartState），
 * 本场景只负责展示与写入 registry，不再自己拼装法宝对象。
 */
import Phaser from 'phaser';
import { ARENA_CHARACTERS, ArenaCharacterDef, createArenaStartState } from '../systems/ArenaCharacters';
import { SaveSystem } from '../systems/SaveSystem';
import { getSafeViewport, invalidateSafeAreaCache } from '../utils/safeArea';
import { uiScale, scaledFont, scaledStroke } from '../utils/responsive';

import { COLORS } from '../utils/colors';
import { UI_DEPTH } from '../utils/depth';
export class ArenaCharSelectScene extends Phaser.Scene {
  constructor() {
    super('ArenaCharSelect');
  }

  create(): void {
    applyRenderScale(this);
    invalidateSafeAreaCache();
    const W = viewW(this);
    const H = viewH(this);
    const k = uiScale(W, H);
    const view = getSafeViewport(this.scale);

    this.add.rectangle(W / 2, H / 2, W, H, 0x1a0a2e).setDepth(0);

    this.add.text(view.x + view.width / 2, view.y + view.height * 0.13, '选择角色', {
      fontFamily: 'Microsoft YaHei, sans-serif',
      fontSize: scaledFont(36, k),
      color: '#ce93d8',
      fontStyle: 'bold',
      stroke: '#000',
      strokeThickness: scaledStroke(4, k),
    }).setOrigin(0.5).setDepth(UI_DEPTH.OVERLAY);

    // 历史战绩
    const rec = SaveSystem.getArenaRecord();
    const recText = rec.arenaRuns > 0
      ? `参赛 ${rec.arenaRuns} 次 · 通关 ${rec.arenaWins} 次 · 最远第 ${rec.arenaBestWave} 波 · 累计击杀 ${rec.arenaKills}`
      : '尚无战绩，初次参战';
    this.add.text(view.x + view.width / 2, view.y + view.height * 0.13 + 34 * k, recText, {
      fontFamily: 'Microsoft YaHei, sans-serif',
      fontSize: scaledFont(13, k),
      color: '#90a4ae',
    }).setOrigin(0.5).setDepth(UI_DEPTH.OVERLAY);

    // 角色卡片
    const cardW = 200 * k;
    const cardH = 300 * k;
    const gap = 30 * k;
    const totalW = ARENA_CHARACTERS.length * cardW + (ARENA_CHARACTERS.length - 1) * gap;
    const startX = view.x + view.width / 2 - totalW / 2 + cardW / 2;
    const cy = view.y + view.height * 0.5;

    ARENA_CHARACTERS.forEach((char, i) => {
      const cx = startX + i * (cardW + gap);
      this.buildCard(char, cx, cy, cardW, cardH, k);
    });

    // 返回
    const backBtn = this.add.text(view.x + view.width / 2, view.y + view.height * 0.92, '✕ 返回', {
      fontFamily: 'Microsoft YaHei, sans-serif',
      fontSize: scaledFont(18, k),
      color: '#ff5252',
      fontStyle: 'bold',
      backgroundColor: '#37474f',
      padding: { x: 16, y: 6 },
    }).setOrigin(0.5).setDepth(UI_DEPTH.OVERLAY_2).setInteractive({ useHandCursor: true });
    backBtn.on('pointerdown', () => this.scene.start('Menu'));
  }

  private buildCard(
    char: ArenaCharacterDef, cx: number, cy: number,
    cardW: number, cardH: number, k: number,
  ): void {
    const card = this.add.rectangle(cx, cy, cardW, cardH, 0x2a1a4e, 0.9)
      .setStrokeStyle(3, char.color, 0.8);
    card.setDepth(UI_DEPTH.OVERLAY_2).setInteractive({ useHandCursor: true });

    this.add.text(cx, cy - cardH / 2 + 26 * k, char.name, {
      fontFamily: 'Microsoft YaHei, sans-serif',
      fontSize: scaledFont(24, k), color: '#ffffff', fontStyle: 'bold',
    }).setOrigin(0.5).setDepth(UI_DEPTH.CONTENT);

    this.drawCharPreview(cx, cy - 26 * k, char, k);

    this.add.text(cx, cy + 58 * k, char.desc, {
      fontFamily: 'Microsoft YaHei, sans-serif',
      fontSize: scaledFont(13, k), color: '#b0bec5',
    }).setOrigin(0.5).setDepth(UI_DEPTH.CONTENT);

    const stats = char.createStats();
    const statText = [
      `伤害 ${stats.damage}　灵力 ${char.maxSpirit}`,
      `生命 ${stats.maxHp}　防御 ${stats.defenseAdd}`,
      `移速 ${stats.moveSpeed}　法宝槽 ${char.treasureSlots}`,
    ].join('\n');
    this.add.text(cx, cy + 106 * k, statText, {
      fontFamily: 'Microsoft YaHei, sans-serif',
      fontSize: scaledFont(12, k), color: '#ffd54f', align: 'center', lineSpacing: 4,
    }).setOrigin(0.5).setDepth(UI_DEPTH.CONTENT);

    card.on('pointerover', () => {
      card.setFillStyle(0x3a2a6e, 0.95);
      card.setStrokeStyle(4, char.color, 1);
    });
    card.on('pointerout', () => {
      card.setFillStyle(0x2a1a4e, 0.9);
      card.setStrokeStyle(3, char.color, 0.8);
    });
    card.on('pointerdown', () => this.startRun(char));
  }

  /** 开始一局：初始化属性与初始装备，清掉上一局的进度 */
  private startRun(char: ArenaCharacterDef): void {
    const { stats, talismans } = createArenaStartState(char);
    this.registry.set('arenaCharId', char.id);
    this.registry.set('arenaStats', stats);
    this.registry.set('arenaTalismans', talismans);
    this.registry.set('arenaWave', 0);
    this.registry.set('arenaKills', 0);
    this.registry.set('arenaTaken', {});
    this.registry.remove('arenaHp');
    this.registry.remove('arenaSpirit');
    this.scene.start('Arena');
  }

  /** 绘制角色像素预览 */
  private drawCharPreview(cx: number, cy: number, char: ArenaCharacterDef, k: number): void {
    const gfx = this.add.graphics();
    gfx.setDepth(UI_DEPTH.CONTENT);
    const px = 4 * k;

    if (char.appearance === 'leijueyun') {
      gfx.fillStyle(COLORS.SKIN, 1);
      gfx.fillRect(cx - 3 * px, cy - 8 * px, 6 * px, 5 * px);
      gfx.fillStyle(char.color, 1);
      gfx.fillRect(cx - 3 * px, cy - 9 * px, 6 * px, 2 * px);
      gfx.fillRect(cx - 4 * px, cy - 7 * px, 1 * px, 2 * px);
      gfx.fillRect(cx + 3 * px, cy - 7 * px, 1 * px, 2 * px);
      gfx.fillStyle(COLORS.BLACK, 1);
      gfx.fillRect(cx - 2 * px, cy - 6 * px, 1 * px, 1 * px);
      gfx.fillRect(cx + 1 * px, cy - 6 * px, 1 * px, 1 * px);
      gfx.fillStyle(COLORS.HP_FILL_LOW, 1);
      gfx.fillRect(cx - 4 * px, cy - 3 * px, 8 * px, 6 * px);
      gfx.fillStyle(COLORS.TEXT_GOLD, 1);
      gfx.fillRect(cx - 4 * px, cy, 8 * px, 1 * px);
      gfx.fillStyle(COLORS.SKIN, 1);
      gfx.fillRect(cx - 5 * px, cy - 2 * px, 1 * px, 3 * px);
      gfx.fillRect(cx + 4 * px, cy - 2 * px, 1 * px, 3 * px);
      gfx.fillStyle(0x1a237e, 1);
      gfx.fillRect(cx - 3 * px, cy + 3 * px, 2 * px, 4 * px);
      gfx.fillRect(cx + 1 * px, cy + 3 * px, 2 * px, 4 * px);
    } else if (char.appearance === 'lita') {
      gfx.fillStyle(COLORS.ENEMY_BOSS, 1);
      gfx.fillRect(cx - 4 * px, cy - 3 * px, 8 * px, 6 * px);
      gfx.fillRect(cx - 3 * px, cy - 4 * px, 6 * px, 1 * px);
      gfx.fillRect(cx - 3 * px, cy + 3 * px, 6 * px, 1 * px);
      gfx.fillStyle(COLORS.TEXT_GOLD, 1);
      gfx.fillRect(cx - 2 * px, cy - 1 * px, 4 * px, 3 * px);
      gfx.fillStyle(COLORS.ENEMY_BOSS, 1);
      gfx.fillRect(cx - 3 * px, cy - 7 * px, 6 * px, 4 * px);
      gfx.fillStyle(COLORS.TEXT_GOLD, 1);
      gfx.fillRect(cx - 2 * px, cy - 6 * px, 4 * px, 2 * px);
      gfx.fillStyle(COLORS.BLACK, 1);
      gfx.fillRect(cx - 2 * px, cy - 6 * px, 1 * px, 1 * px);
      gfx.fillRect(cx + 1 * px, cy - 6 * px, 1 * px, 1 * px);
      gfx.fillStyle(COLORS.DANGER, 1);
      gfx.fillRect(cx, cy - 5 * px, 1 * px, 1 * px);
      gfx.fillStyle(COLORS.ENEMY_BOSS, 1);
      gfx.fillRect(cx - 3 * px, cy - 8 * px, 1 * px, 1 * px);
      gfx.fillRect(cx + 2 * px, cy - 8 * px, 1 * px, 1 * px);
      gfx.fillRect(cx + 4 * px, cy, 3 * px, 2 * px);
      gfx.fillStyle(COLORS.TEXT_GOLD, 1);
      gfx.fillRect(cx + 6 * px, cy, 1 * px, 2 * px);
    }
  }
}
