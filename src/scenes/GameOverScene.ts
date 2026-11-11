import { viewW, viewH, applyRenderScale } from '../utils/render';
/**
 * GameOverScene - 死亡 / 通关结算
 *
 * 视觉层次：
 *   背景渐变 → 氛围层（胜利=烟花，失败=红雾+裂地+断剑剪影）→ 标题 →
 *   战绩卡（PanelFrame 非模态）→ 历史最佳 → 操作按钮（ActionButton）
 *
 * 战绩不再是一列裸文字：四项各自带图标、左右分栏、隔行底色，
 * 让「本局成绩」在低注意力状态下也能扫读。
 */
import Phaser from 'phaser';
import { COLORS, COLOR_STR } from '../utils/colors';
import { SaveSystem } from '../systems/SaveSystem';
import { formatTime } from '../utils/format';
import { createResultPanel, ResultRow } from '../ui/ResultPanel';
import { createActionButton } from '../ui/ActionButton';
import { iconTexture } from '../ui/IconButton';
import { glyphTexture } from '../ui/Glyphs';

import { UI_DEPTH } from '../utils/depth';

interface GameOverData {
  level: number;
  kills: number;
  time: number;
  gems: number;
  victory?: boolean;
}

/** 上升弹 */
interface Shell {
  x: number; y: number; vx: number; vy: number;
  t: number; life: number; color: number;
  trail: { x: number; y: number }[];
}

/** 爆点粒子（带上一帧位置，用于拖尾） */
interface Spark {
  x: number; y: number; px: number; py: number;
  vx: number; vy: number; life: number; maxLife: number; color: number;
}

/** 爆闪 */
interface Flash { x: number; y: number; color: number; t: number; }

export class GameOverScene extends Phaser.Scene {
  private fwGfx?: Phaser.GameObjects.Graphics;
  private shells: Shell[] = [];
  private sparks: Spark[] = [];
  private flashes: Flash[] = [];
  private fwTimer = 0.35;

  private fogGfx?: Phaser.GameObjects.Graphics;
  private fogT = 0;

  constructor() {
    super('GameOver');
  }

  create(data: GameOverData): void {
    applyRenderScale(this);
    const W = viewW(this);
    const H = viewH(this);
    const isVictory = data.victory === true;

    this.shells = [];
    this.sparks = [];
    this.flashes = [];
    this.fwTimer = 0.35;
    this.fwGfx = undefined;
    this.fogGfx = undefined;
    this.fogT = 0;

    // ---- 背景 ----
    const bg = this.add.graphics().setDepth(0);
    if (isVictory) {
      bg.fillGradientStyle(0x1a2a00, 0x1a2a00, COLORS.BG_DARK, COLORS.BG_DARK, 1);
    } else {
      bg.fillGradientStyle(0x1a0000, 0x1a0000, COLORS.BG_DARK, COLORS.BG_DARK, 1);
    }
    bg.fillRect(0, 0, W, H);
    // 上下压暗：用渐变收边（平涂色块会留下一条明显的分界横线）
    bg.fillGradientStyle(COLORS.BLACK, COLORS.BLACK, COLORS.BLACK, COLORS.BLACK, 0.5, 0.5, 0, 0);
    bg.fillRect(0, 0, W, H * 0.26);
    bg.fillGradientStyle(COLORS.BLACK, COLORS.BLACK, COLORS.BLACK, COLORS.BLACK, 0, 0, 0.45, 0.45);
    bg.fillRect(0, H * 0.74, W, H * 0.26);

    if (isVictory) {
      this.fwGfx = this.add.graphics().setDepth(UI_DEPTH.GUIDE);
    } else {
      this.drawDefeatBackdrop(W, H);
      this.fogGfx = this.add.graphics().setDepth(UI_DEPTH.MASK);
    }

    // ---- 标题 ----
    this.buildTitle(W, H, isVictory);

    // ---- 战绩卡 ----
    const save = SaveSystem.load();
    const rows: ResultRow[] = [
      { tex: iconTexture(this, 'stats'), tint: COLORS.TEXT_CYAN, label: '境界', value: `Lv.${data.level}` },
      { tex: glyphTexture(this, 'beast'), tint: COLORS.DANGER, label: '击杀', value: `${data.kills} 只妖兽` },
      { tex: iconTexture(this, 'clock'), tint: COLORS.TEXT_GOLD, label: '存活', value: formatTime(data.time) },
      { tex: iconTexture(this, 'spirit'), tint: COLORS.GEM, label: '灵石', value: `${data.gems} 颗` },
    ];

    const rowH = 46;
    const frameH = 64 + rows.length * rowH + 14;
    const topReserve = H * 0.31;
    const bottomReserve = 170;
    const frameY = topReserve + Math.max(0, (H - topReserve - bottomReserve) / 2);

    createResultPanel(this, {
      title: isVictory ? '功成身退' : '身死道消',
      color: isVictory ? COLORS.TEXT_GOLD : COLORS.DANGER,
      rows,
      width: 420,
      y: frameY,
      rowHeight: rowH,
    });

    // ---- 历史最佳 ----
    const isNewBestLevel = data.level >= save.bestLevel && save.bestLevel > 0;
    const isNewBestTime = data.time >= save.bestTime && save.bestTime > 0;
    const bestY = frameY + frameH / 2 + 30;
    this.add.text(W / 2, bestY,
      `历史最佳：Lv.${save.bestLevel}  ·  ${formatTime(save.bestTime)}`,
      {
        fontFamily: 'Microsoft YaHei, sans-serif',
        fontSize: '14px',
        color: COLOR_STR.DIM,
      }).setOrigin(0.5);

    if (isNewBestLevel || isNewBestTime) {
      const badge = this.add.text(W / 2, bestY + 24, '★ 新纪录 ★', {
        fontFamily: 'Microsoft YaHei, sans-serif',
        fontSize: '18px',
        color: COLOR_STR.GOLD,
        fontStyle: 'bold',
        stroke: '#4a3300',
        strokeThickness: 4,
      }).setOrigin(0.5);
      this.tweens.add({
        targets: badge, scale: 1.12, duration: 700, yoyo: true, repeat: -1, ease: 'Sine.easeInOut',
      });
    }

    // ---- 按钮 ----
    const btnY = Math.max(bestY + 92, H * 0.865);
    const btnW = Math.min(190, (W - 56) / 2);
    const gap = Math.min(28, W * 0.03);

    createActionButton(this, W / 2 - btnW / 2 - gap / 2, btnY, {
      label: '再 入 凡 尘', color: COLORS.PLAYER, width: btnW, height: 52,
      primary: true, fontSize: 18, depth: UI_DEPTH.OVERLAY_2,
      onClick: () => this.scene.start('Game'),
    });
    createActionButton(this, W / 2 + btnW / 2 + gap / 2, btnY, {
      label: '回 到 山 门', color: 0x607d8b, width: btnW, height: 52,
      fontSize: 18, depth: UI_DEPTH.OVERLAY_2,
      onClick: () => this.scene.start('Menu'),
    });
  }

  /** 标题 + 副标题 + 光环 */
  private buildTitle(W: number, H: number, isVictory: boolean): void {
    const big = Math.min(isVictory ? 80 : 72, W * 0.16);
    const title = this.add.text(W / 2, H * 0.16, isVictory ? '胜  利' : '陨  落', {
      fontFamily: 'Microsoft YaHei, sans-serif',
      fontSize: `${big}px`,
      color: isVictory ? '#ffd54f' : '#ef5350',
      fontStyle: 'bold',
      stroke: isVictory ? '#4a3300' : '#000000',
      strokeThickness: 8,
      // 阴影模糊需要额外留白，否则会被文字纹理边界裁成一块硬边矩形
      padding: { x: 40, y: 26 },
    }).setOrigin(0.5)
      .setShadow(0, 0, isVictory ? '#ffd54f' : '#ef5350', 22, true, true)
      .setDepth(UI_DEPTH.OVERLAY)
      .setScale(0);

    this.tweens.add({ targets: title, scale: 1, duration: 800, ease: 'Back.easeOut' });

    const sub = this.add.text(W / 2, title.y + title.height / 2 + 12,
      isVictory ? '神之手陨落，东南山脉重归太平……' : '磁场溃散，老雷倒在了群山之间……', {
        fontFamily: 'Microsoft YaHei, sans-serif',
        fontSize: '17px',
        color: '#b0bec5',
      }).setOrigin(0.5).setDepth(UI_DEPTH.OVERLAY).setAlpha(0);
    this.tweens.add({ targets: sub, alpha: 1, duration: 320, delay: 260 });

    const ring = this.add.circle(W / 2, title.y, 60, isVictory ? COLORS.TEXT_GOLD : COLORS.DANGER, 0)
      .setStrokeStyle(4, isVictory ? COLORS.TEXT_GOLD : COLORS.DANGER, 0.55)
      .setDepth(UI_DEPTH.MASK);
    this.tweens.add({
      targets: ring, scale: 5.5, alpha: 0, duration: 2200, repeat: -1, ease: 'Sine.easeOut',
    });
  }

  /** 失败页背景：地面裂纹 + 断剑剪影（一次性绘制，不进每帧循环） */
  private drawDefeatBackdrop(W: number, H: number): void {
    const g = this.add.graphics().setDepth(1);

    // 贴地暗红，压出"焦土"感
    g.fillStyle(0x3a0a0a, 0.5);
    g.fillEllipse(W / 2, H * 1.02, W * 1.5, H * 0.42);

    // 裂纹：三条主干 + 随机分叉
    const seeds: [number, number][] = [
      [W * 0.5, H * 0.94], [W * 0.16, H * 1.0], [W * 0.84, H * 0.97],
    ];
    for (const [sx, sy] of seeds) {
      let x = sx;
      let y = sy;
      let a = -Math.PI / 2 + (Math.random() - 0.5) * 0.5;
      g.lineStyle(2, 0x120404, 0.9);
      g.beginPath();
      g.moveTo(x, y);
      for (let i = 0; i < 13; i++) {
        a += (Math.random() - 0.5) * 0.85;
        const len = 16 + Math.random() * 26;
        x += Math.cos(a) * len;
        y += Math.sin(a) * len * 0.5;
        g.lineTo(x, y);
      }
      g.strokePath();
    }

    // 断剑剪影（左下，低对比，不抢标题）
    const bx = W * 0.13;
    const by = H * 0.9;
    g.save();
    g.translateCanvas(bx, by);
    g.rotateCanvas(-0.38);
    g.scaleCanvas(1.35, 1.35);
    const blade: Phaser.Geom.Point[] = [
      new Phaser.Geom.Point(-3, -108), new Phaser.Geom.Point(9, -86),
      new Phaser.Geom.Point(13, -12), new Phaser.Geom.Point(-13, -12),
      new Phaser.Geom.Point(-11, -76), new Phaser.Geom.Point(-8, -92),
    ];
    g.fillStyle(0x2f353d, 0.42);
    g.fillPoints(blade, true);
    g.fillStyle(0x59636e, 0.22);
    g.fillPoints([
      new Phaser.Geom.Point(9, -86), new Phaser.Geom.Point(13, -12),
      new Phaser.Geom.Point(4, -12), new Phaser.Geom.Point(6, -80),
    ], true);
    // 护手 + 柄 + 剑首
    g.fillStyle(0x2a2f36, 0.5);
    g.fillRoundedRect(-28, -12, 56, 9, 3);
    g.fillRoundedRect(-5.5, -3, 11, 34, 3);
    g.fillStyle(0x3a4149, 0.5);
    g.fillCircle(0, 36, 7);
    g.restore();
  }

  update(_time: number, delta: number): void {
    const dt = Math.min(delta, 50) / 1000;
    if (this.fwGfx) this.updateFireworks(dt);
    if (this.fogGfx) this.updateFog(dt);
  }

  // ===== 烟花 =====

  private updateFireworks(dt: number): void {
    const g = this.fwGfx!;
    const W = viewW(this);
    const H = viewH(this);

    // 发射
    this.fwTimer -= dt;
    if (this.fwTimer <= 0 && this.shells.length < 4) {
      this.fwTimer = 0.5 + Math.random() * 0.5;
      const palette = [COLORS.DANGER, COLORS.LIGHTNING, COLORS.GREEN, COLORS.INFO, 0xce93d8, 0xff80ab, COLORS.TEXT_GOLD];
      this.shells.push({
        x: W * (0.1 + Math.random() * 0.8),
        y: H * 1.02,
        vx: (Math.random() - 0.5) * 50,
        // 抬到上半屏炸开（低处会炸在面板背后，浪费表现力）
        vy: -H * (1.1 + Math.random() * 0.3),
        t: 0,
        life: 0.5 + Math.random() * 0.18,
        color: palette[Math.floor(Math.random() * palette.length)],
        trail: [],
      });
    }

    // 上升弹
    for (let i = this.shells.length - 1; i >= 0; i--) {
      const s = this.shells[i];
      s.t += dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.vy += 140 * dt;
      s.trail.push({ x: s.x, y: s.y });
      if (s.trail.length > 7) s.trail.shift();
      if (s.t >= s.life) {
        this.burst(s.x, s.y, s.color);
        this.shells.splice(i, 1);
      }
    }

    // 爆点粒子
    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const p = this.sparks[i];
      p.px = p.x;
      p.py = p.y;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      const damp = Math.max(0, 1 - 1.7 * dt);
      p.vx *= damp;
      p.vy = p.vy * damp + 135 * dt;
      p.life -= dt;
      if (p.life <= 0) this.sparks.splice(i, 1);
    }

    // ---- 绘制 ----
    g.clear();

    // 上升弹尾焰
    for (const s of this.shells) {
      for (let i = 0; i < s.trail.length; i++) {
        const t = i / s.trail.length;
        g.fillStyle(s.color, 0.08 + t * 0.5);
        g.fillCircle(s.trail[i].x, s.trail[i].y, 1.2 + t * 3.2);
      }
      g.fillStyle(s.color, 0.7);
      g.fillCircle(s.x, s.y, 6.5);
      g.fillStyle(COLORS.WHITE, 1);
      g.fillCircle(s.x, s.y, 3.2);
    }

    // 爆点：先画尾迹线，再画亮芯，读作"带重力拖尾的火花"
    for (const p of this.sparks) {
      const a = Math.max(0, p.life / p.maxLife);
      g.lineStyle(3, p.color, a * 0.75);
      g.beginPath();
      g.moveTo(p.px, p.py);
      g.lineTo(p.x, p.y);
      g.strokePath();
    }
    for (const p of this.sparks) {
      const a = Math.max(0, p.life / p.maxLife);
      g.fillStyle(p.color, a * 0.9);
      g.fillCircle(p.x, p.y, 4.4);
      g.fillStyle(COLORS.WHITE, a);
      g.fillCircle(p.x, p.y, 2.3);
    }

    // 爆闪 + 冲击环
    for (let i = this.flashes.length - 1; i >= 0; i--) {
      const f = this.flashes[i];
      f.t += dt;
      const k = f.t / 0.3;
      if (k >= 1) {
        this.flashes.splice(i, 1);
        continue;
      }
      g.fillStyle(f.color, (1 - k) * 0.55);
      g.fillCircle(f.x, f.y, 10 + k * 40);
      g.fillStyle(COLORS.WHITE, (1 - k) * 0.75);
      g.fillCircle(f.x, f.y, 4 + k * 11);
      g.lineStyle(2, f.color, (1 - k) * 0.7);
      g.strokeCircle(f.x, f.y, 6 + k * 62);
    }
  }

  private burst(x: number, y: number, color: number): void {
    const n = 22 + Math.floor(Math.random() * 6);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + Math.random() * 0.3;
      const sp = 95 + Math.random() * 165;
      this.sparks.push({
        x, y, px: x, py: y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        life: 0.9 + Math.random() * 0.4,
        maxLife: 1.3,
        color,
      });
    }
    // 上限保护：结算页可能长时间停留
    if (this.sparks.length > 300) this.sparks.splice(0, this.sparks.length - 300);
    this.flashes.push({ x, y, color, t: 0 });
  }

  // ===== 红雾 =====

  private updateFog(dt: number): void {
    const g = this.fogGfx!;
    const W = viewW(this);
    const H = viewH(this);
    this.fogT += dt;
    g.clear();
    // 底部血雾：整块渐变，避免椭圆边缘在地上留下一条硬横线
    g.fillGradientStyle(0x6a1010, 0x6a1010, 0x6a1010, 0x6a1010, 0, 0, 0.18, 0.18);
    g.fillRect(0, H * 0.6, W, H * 0.4);
    // 两团缓慢漂移的浓雾（叠在渐变上，只负责"动"）
    for (let i = 0; i < 2; i++) {
      const drift = Math.sin(this.fogT * 0.3 + i * 2.1) * W * 0.08;
      g.fillStyle(0x8a1a1a, 0.05);
      g.fillEllipse(W * (0.3 + i * 0.4) + drift, H * 0.92, W * 0.8, 150);
    }
  }
}
