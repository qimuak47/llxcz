import { viewW, viewH, applyRenderScale } from '../utils/render';
/**
 * 论星武会失败结算场景
 * 战绩由 ArenaScene 写入 registry 与 SaveSystem，此处只做展示。
 *
 * 美化-4：原来是最简陋的一页——纯色底 + 三段文字 + 一个按钮，零图形元素。
 * 现在补上暗红雾带、地面裂纹、断裂的擂台石柱剪影，战绩收进统一结果卡。
 */
import Phaser from 'phaser';
import { ARENA_WAVES } from '../systems/ArenaConfig';
import { SaveSystem } from '../systems/SaveSystem';
import { getSafeViewport, invalidateSafeAreaCache } from '../utils/safeArea';
import { uiScale, scaledFont, scaledStroke } from '../utils/responsive';
import { createResultPanel, ResultRow } from '../ui/ResultPanel';
import { createActionButton } from '../ui/ActionButton';
import { iconTexture } from '../ui/IconButton';
import { glyphTexture } from '../ui/Glyphs';

import { COLORS } from '../utils/colors';
import { UI_DEPTH } from '../utils/depth';

export class ArenaDefeatScene extends Phaser.Scene {
  private fogGfx!: Phaser.GameObjects.Graphics;
  private fogT = 0;

  constructor() {
    super('ArenaDefeat');
  }

  create(): void {
    applyRenderScale(this);
    invalidateSafeAreaCache();
    const W = viewW(this);
    const H = viewH(this);
    const k = uiScale(W, H);
    const view = getSafeViewport(this.scale);
    const cx = view.x + view.width / 2;
    this.fogT = 0;

    this.add.rectangle(W / 2, H / 2, W, H, 0x140708).setDepth(0);
    this.drawBackdrop(W, H);

    this.fogGfx = this.add.graphics().setDepth(2);

    // 标题
    const titleY = view.y + view.height * 0.2;
    const title = this.add.text(cx, titleY, '武会落败', {
      fontFamily: 'Microsoft YaHei, sans-serif',
      fontSize: scaledFont(52, k),
      color: '#ff5252',
      fontStyle: 'bold',
      stroke: '#000',
      strokeThickness: scaledStroke(8, k),
    }).setOrigin(0.5).setDepth(UI_DEPTH.OVERLAY).setScale(0);
    this.tweens.add({ targets: title, scale: 1, duration: 700, ease: 'Back.easeOut' });

    const charName = (this.registry.get('arenaResultChar') as string) ?? '挑战者';
    const kills = (this.registry.get('arenaResultKills') as number) ?? 0;
    const wave = (this.registry.get('arenaResultWave') as number) ?? 0;
    const reachedName = wave > 0
      ? (ARENA_WAVES[wave - 1]?.name ?? `第 ${wave} 波`)
      : '海选赛未过';

    const descY = titleY + title.height / 2 + 22;
    const desc = this.add.text(
      cx, descY,
      `${charName}在论星武会中败下阵来……`, {
        fontFamily: 'Microsoft YaHei, sans-serif',
        fontSize: scaledFont(16, k),
        color: '#e0b0b0',
        align: 'center',
      },
    ).setOrigin(0.5).setDepth(UI_DEPTH.OVERLAY).setAlpha(0);
    this.tweens.add({ targets: desc, alpha: 1, duration: 320, delay: 200 });

    // ---- 战绩卡 ----
    const rec = SaveSystem.getArenaRecord();
    const rows: ResultRow[] = [
      { tex: iconTexture(this, 'stats'), tint: COLORS.DANGER, label: '止步', value: reachedName },
      { tex: glyphTexture(this, 'beast'), tint: 0xff8a80, label: '本局击杀', value: `${kills}` },
      { tex: iconTexture(this, 'clock'), tint: COLORS.TEXT_DIM, label: '参赛次数', value: `${rec.arenaRuns}` },
      { tex: iconTexture(this, 'spirit'), tint: 0xce93d8, label: '历史最远', value: `第 ${rec.arenaBestWave} 波` },
    ];
    const rowH = 46;
    const frameH = 64 + rows.length * rowH + 14;
    const frameY = descY + 30 + frameH / 2;

    createResultPanel(this, {
      title: '武会战绩',
      color: COLORS.DANGER,
      rows,
      width: 410,
      y: frameY,
      rowHeight: rowH,
    });

    createActionButton(this, cx, Math.max(frameY + frameH / 2 + 74, view.y + view.height * 0.88), {
      label: '返 回 主 菜 单', color: 0x546e7a,
      width: Math.min(240, W - 60), height: 52,
      fontSize: 18, depth: UI_DEPTH.OVERLAY_2,
      onClick: () => this.scene.start('Menu'),
    });
  }

  /** 背景：焦土、地面裂纹、断裂石柱剪影（一次性绘制） */
  private drawBackdrop(W: number, H: number): void {
    const g = this.add.graphics().setDepth(1);

    // 顶部暗红余晖：竖向渐变（原来用一个大椭圆，边界会被看成"一个椭圆"）
    g.fillGradientStyle(0x7f1d1d, 0x7f1d1d, 0x140708, 0x140708, 0.45, 0.45, 0, 0);
    g.fillRect(0, 0, W, H * 0.6);
    // 焦土
    g.fillStyle(0x3a0f0f, 0.6);
    g.fillEllipse(W / 2, H * 1.04, W * 1.6, H * 0.4);

    // 两侧断裂石柱（擂台残骸）
    const pillar = (px: number, py: number, w: number, h: number, lean: number): void => {
      g.save();
      g.translateCanvas(px, py);
      g.rotateCanvas(lean);
      g.fillStyle(0x2b2226, 0.85);
      g.fillPoints([
        new Phaser.Geom.Point(-w / 2, 0),
        new Phaser.Geom.Point(-w / 2 + 3, -h),
        new Phaser.Geom.Point(-w / 2 + 10, -h + 9),
        new Phaser.Geom.Point(w / 2 - 8, -h + 3),
        new Phaser.Geom.Point(w / 2 - 2, -h + 14),
        new Phaser.Geom.Point(w / 2, 0),
      ], true);
      // 受光面
      g.fillStyle(0x4d3a40, 0.5);
      g.fillPoints([
        new Phaser.Geom.Point(w / 2 - 8, -h + 3),
        new Phaser.Geom.Point(w / 2, 0),
        new Phaser.Geom.Point(w * 0.16, 0),
        new Phaser.Geom.Point(w * 0.16, -h + 8),
      ], true);
      // 断口
      g.lineStyle(2, 0x120b0d, 0.9);
      g.beginPath();
      g.moveTo(-w / 2 + 3, -h);
      g.lineTo(-w / 2 + 10, -h + 9);
      g.lineTo(w / 2 - 8, -h + 3);
      g.strokePath();
      // 基座（否则读作一块悬空的深色矩形）
      g.fillStyle(0x231b1e, 0.92);
      g.fillRoundedRect(-w / 2 - 6, -7, w + 12, 14, 3);
      g.fillStyle(0x3a2e33, 0.55);
      g.fillRoundedRect(-w / 2 - 6, -7, w + 12, 5, 2);
      g.restore();
    };
    pillar(W * 0.1, H * 0.9, 34, 150, -0.06);
    pillar(W * 0.9, H * 0.92, 30, 118, 0.09);

    // 地面裂纹
    const seeds: [number, number][] = [[W * 0.5, H * 0.98], [W * 0.24, H * 1.02], [W * 0.76, H * 1.0]];
    for (const [sx, sy] of seeds) {
      let x = sx;
      let y = sy;
      let a = -Math.PI / 2 + (Math.random() - 0.5) * 0.5;
      g.lineStyle(2, 0x0d0505, 0.9);
      g.beginPath();
      g.moveTo(x, y);
      for (let i = 0; i < 12; i++) {
        a += (Math.random() - 0.5) * 0.85;
        const len = 14 + Math.random() * 24;
        x += Math.cos(a) * len;
        y += Math.sin(a) * len * 0.5;
        g.lineTo(x, y);
      }
      g.strokePath();
    }
  }

  update(_time: number, delta: number): void {
    const dt = Math.min(delta, 50) / 1000;
    this.fogT += dt;
    const W = viewW(this);
    const H = viewH(this);

    this.fogGfx.clear();
    // 底部血雾：渐变打底 + 两团漂移浓雾（纯椭圆会在底部留下明显硬边）
    this.fogGfx.fillGradientStyle(0x7a1010, 0x7a1010, 0x7a1010, 0x7a1010, 0, 0, 0.16, 0.16);
    this.fogGfx.fillRect(0, H * 0.6, W, H * 0.4);
    for (let i = 0; i < 2; i++) {
      const drift = Math.sin(this.fogT * 0.28 + i * 2.1) * W * 0.08;
      this.fogGfx.fillStyle(0x8a1a1a, 0.045);
      this.fogGfx.fillEllipse(W * (0.3 + i * 0.4) + drift, H * 0.93, W * 0.8, 150);
    }
  }
}
