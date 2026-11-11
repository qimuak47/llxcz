import { viewW, viewH, applyRenderScale } from '../utils/render';
/**
 * 论星武会胜利结算场景
 * 战绩由 ArenaScene 写入 registry 与 SaveSystem，此处只做展示。
 *
 * 美化-4：原先的金色"光点"是 `(i*137 + t*50) % W` 的取模公式，
 * 规律性极强、像屏保；改成每个光点自带速度与相位、缓慢上飘并各自闪烁。
 * 战绩也收进统一的结果卡（左右分栏 + 图标），不再是一段居中多行文字。
 */
import Phaser from 'phaser';
import { SaveSystem } from '../systems/SaveSystem';
import { getSafeViewport, invalidateSafeAreaCache } from '../utils/safeArea';
import { uiScale, scaledFont, scaledStroke } from '../utils/responsive';
import { createResultPanel, ResultRow } from '../ui/ResultPanel';
import { createActionButton } from '../ui/ActionButton';
import { iconTexture } from '../ui/IconButton';
import { glyphTexture } from '../ui/Glyphs';

import { COLORS } from '../utils/colors';
import { UI_DEPTH } from '../utils/depth';

interface Mote {
  x: number; y: number; vx: number; vy: number;
  r: number; phase: number; speed: number;
}

export class ArenaVictoryScene extends Phaser.Scene {
  private particles!: Phaser.GameObjects.Graphics;
  private motes: Mote[] = [];
  private time_ = 0;

  constructor() {
    super('ArenaVictory');
  }

  create(): void {
    applyRenderScale(this);
    invalidateSafeAreaCache();
    const W = viewW(this);
    const H = viewH(this);
    const k = uiScale(W, H);
    const view = getSafeViewport(this.scale);
    const cx = view.x + view.width / 2;

    // 背景
    this.add.rectangle(W / 2, H / 2, W, H, 0x1a0a2e).setDepth(0);
    const bg = this.add.graphics().setDepth(1);
    bg.fillStyle(0x4a148c, 0.3);
    bg.fillCircle(W / 2, H / 2, Math.max(W, H));
    // 中心柔光，把注意力压在标题上
    bg.fillStyle(0x7b1fa2, 0.16);
    bg.fillEllipse(cx, view.y + view.height * 0.24, W * 0.9, view.height * 0.42);

    // 光尘：各自速度 + 相位（替代原来的取模运动）
    this.motes = Array.from({ length: 36 }, () => ({
      x: Math.random() * W,
      y: Math.random() * H,
      vx: (Math.random() - 0.6) * 12,
      vy: -(6 + Math.random() * 22),
      r: 1.2 + Math.random() * 2.2,
      phase: Math.random() * Math.PI * 2,
      speed: 0.6 + Math.random() * 1.6,
    }));
    this.particles = this.add.graphics().setDepth(UI_DEPTH.GUIDE);

    // 主标题
    const titleY = view.y + view.height * 0.18;
    const title = this.add.text(cx, titleY, '论星武会', {
      fontFamily: 'Microsoft YaHei, sans-serif',
      fontSize: scaledFont(64, k),
      color: '#ffd54f',
      fontStyle: 'bold',
      stroke: '#4a148c',
      strokeThickness: scaledStroke(10, k),
    }).setOrigin(0.5).setDepth(UI_DEPTH.OVERLAY).setScale(0);
    this.tweens.add({ targets: title, scale: 1, duration: 800, ease: 'Back.easeOut' });

    // 副标题：按标题实际高度下排，避免不同字号下压字（用 height，title 还在 scale 0 动画中）
    const subtitleY = titleY + title.height / 2 + 18;
    const subtitle = this.add.text(cx, subtitleY, '武 会 冠 军', {
      fontFamily: 'Microsoft YaHei, sans-serif',
      fontSize: scaledFont(30, k),
      color: '#e1bee7',
      fontStyle: 'bold',
      stroke: '#2a0a3a',
      strokeThickness: scaledStroke(4, k),
    }).setOrigin(0.5).setDepth(UI_DEPTH.OVERLAY).setAlpha(0);
    this.tweens.add({ targets: subtitle, alpha: 1, duration: 320, delay: 140 });

    const charName = (this.registry.get('arenaResultChar') as string) ?? '挑战者';
    const kills = (this.registry.get('arenaResultKills') as number) ?? 0;
    const descY = subtitleY + subtitle.height / 2 + 16;
    const desc = this.add.text(
      cx, descY,
      `${charName}力压群雄，技冠全场，夺得魁首`, {
        fontFamily: 'Microsoft YaHei, sans-serif',
        fontSize: scaledFont(16, k),
        color: '#d1c4e9',
        align: 'center',
      },
    ).setOrigin(0.5).setDepth(UI_DEPTH.OVERLAY).setAlpha(0);
    this.tweens.add({ targets: desc, alpha: 1, duration: 340, delay: 300 });

    // ---- 战绩卡 ----
    const rec = SaveSystem.getArenaRecord();
    const rows: ResultRow[] = [
      { tex: iconTexture(this, 'stats'), tint: COLORS.TEXT_GOLD, label: '魁首', value: charName },
      { tex: glyphTexture(this, 'beast'), tint: COLORS.DANGER, label: '本局击杀', value: `${kills}` },
      { tex: iconTexture(this, 'clock'), tint: COLORS.TEXT_CYAN, label: '参赛次数', value: `${rec.arenaRuns}` },
      { tex: iconTexture(this, 'spirit'), tint: COLORS.GEM, label: '累计击杀', value: `${rec.arenaKills}` },
    ];
    const rowH = 46;
    const frameH = 64 + rows.length * rowH + 14;
    const frameY = descY + 30 + frameH / 2;

    createResultPanel(this, {
      title: '武会战绩',
      color: COLORS.TEXT_GOLD,
      rows,
      width: 410,
      y: frameY,
      rowHeight: rowH,
    });

    // 返回
    createActionButton(this, cx, Math.max(frameY + frameH / 2 + 74, view.y + view.height * 0.88), {
      label: '返 回 主 菜 单', color: 0x7b1fa2,
      width: Math.min(240, W - 60), height: 52,
      primary: true, fontSize: 18, depth: UI_DEPTH.OVERLAY_2,
      onClick: () => this.scene.start('Menu'),
    });

    // 光环
    const ring = this.add.circle(cx, titleY, 50, COLORS.TEXT_GOLD, 0)
      .setStrokeStyle(4, COLORS.TEXT_GOLD, 0.65).setDepth(UI_DEPTH.MASK);
    this.tweens.add({ targets: ring, scale: 7, alpha: 0, duration: 2200, repeat: -1, ease: 'Sine.easeOut' });
  }

  update(_time: number, delta: number): void {
    const dt = Math.min(delta, 50) / 1000;
    const W = viewW(this);
    const H = viewH(this);
    this.time_ += dt;

    this.particles.clear();
    for (const m of this.motes) {
      m.x += m.vx * dt;
      m.y += m.vy * dt;
      if (m.y < -10) { m.y = H + 10; m.x = Math.random() * W; }
      if (m.x < -10) m.x = W + 10;
      if (m.x > W + 10) m.x = -10;

      const twinkle = 0.28 + Math.sin(this.time_ * m.speed * 2 + m.phase) * 0.22;
      this.particles.fillStyle(COLORS.TEXT_GOLD, Math.max(0.06, twinkle));
      this.particles.fillCircle(m.x, m.y, m.r);
      // 亮芯
      this.particles.fillStyle(COLORS.WHITE, Math.max(0.05, twinkle * 0.5));
      this.particles.fillCircle(m.x, m.y, m.r * 0.45);
    }
  }
}
