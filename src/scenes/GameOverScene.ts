import { viewW, viewH, applyRenderScale } from '../utils/render';
import { FONT_SERIF, FONT_SANS } from '../ui/LacquerStyle';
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
import { returnToPreferredMenu } from '../systems/MenuPreference';
import { formatTime, fmtNum } from '../utils/format';
import { createResultPanel, ResultRow } from '../ui/ResultPanel';
import { bakeInkMountainTexture } from '../ui/InkMenuDecor';
import { createActionButton } from '../ui/ActionButton';
import { resultBadgeTexture } from '../ui/ResultBadges';
import { paintChamfer } from '../ui/CinematicStyle';
import { PanelFrame } from '../ui/PanelFrame';
import { layoutDamagePanel } from '../ui/DamageBreakdown';
import { DamagePanelView } from '../ui/DamagePanelView';
import { createEmptyDamageSnapshot, DamageSnapshot } from '../systems/DamageStats';
import { DeathRecord, formatDeathLine } from '../systems/DeathRecord';
import { bakeCanvasTexture } from '../utils/artCache';
import { cssColor, roundRectPath } from '../utils/canvas';

import { UI_DEPTH } from '../utils/depth';

interface GameOverData {
  level: number;
  kills: number;
  time: number;
  gems: number;
  victory?: boolean;
  /**
   * 本局伤害快照（值拷贝）。
   *
   * 必须传值而不是引用单例：`scene.start` 会停止 GameScene，单例随后被
   * `setEnabled(false)`；快照在 `GameScene` 里取好再传，结算页只读这一份。
   * 缺省（旧调用 / 直接启动结算页）时使用全 0 快照。
   */
  damage?: DamageSnapshot;
  /**
   * 本局死因（谁 + 哪一招 + 实际落地伤害）。
   *
   * 由 `GameScene.onPlayerDeath` 组装并已写入存档，结算页只负责显示。
   * 通关（victory）与旧调用点不传，失败页则退化为只有氛围副标题。
   */
  death?: DeathRecord;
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

  /** 伤害明细面板（独立弹窗；本场景没有 Game 可暂停，不传 pauseScene） */
  private damageFrame: PanelFrame | null = null;
  /** 明细钻取控制器：与局内面板共用同一份切页/滚动实现 */
  private damageView: DamagePanelView | null = null;
  /** 本局伤害快照：由 GameScene 通过 data 传入，缺省全 0 */
  private damageSnap: DamageSnapshot = createEmptyDamageSnapshot();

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
    // 场景实例会复用：面板引用、钻取控制器与上一局的快照都必须先清掉
    this.damageView?.dispose();
    this.damageView = null;
    this.damageFrame = null;
    this.damageSnap = data.damage ?? createEmptyDamageSnapshot();

    // ---- 背景 ----
    const bg = this.add.graphics().setDepth(0);
    if (isVictory) {
      bg.fillGradientStyle(0x241a0c, 0x241a0c, COLORS.BG_DARK, COLORS.BG_DARK, 1);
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
      this.drawVictoryBackdrop(W, H);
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
      { tex: resultBadgeTexture(this, 'realm'), label: '境界', value: `Lv.${data.level}` },
      { tex: resultBadgeTexture(this, 'kills'), label: '击杀', value: `${data.kills} 只妖兽` },
      { tex: resultBadgeTexture(this, 'time'), label: '存活', value: formatTime(data.time) },
      { tex: resultBadgeTexture(this, 'spirit'), label: '灵石', value: `${data.gems} 颗` },
    ];
    // 失败页多一行死因：放进卡内做通栏行，而不是标题下方 —— 540 高的横屏里
    // 副标题本来就被卡面盖住，标题区再加一行必然看不见。
    const hasDeathRow = !isVictory && data.death !== undefined;
    if (hasDeathRow) {
      rows.push({
        tex: '', label: '', wide: true, color: '#ff8a80',
        value: formatDeathLine(data.death!),
      });
    }

    // 矮屏（540 横屏）压紧行高与碑底附加区，保证死因行、总伤害、历史最佳与按钮全部同框不溢出
    const compactScreen = H < 620;
    const rowH = hasDeathRow ? (compactScreen ? 31 : 40) : (compactScreen ? 35 : 44);
    const footerH = compactScreen ? 42 : 48;
    const frameH = 64 + rows.length * rowH + footerH + 14;
    const topMin = compactScreen ? H * 0.30 : H * 0.275;
    const maxCardBottom = H - (compactScreen ? 84 : 88);
    const slack = Math.max(0, maxCardBottom - topMin - frameH);
    const cardTop = topMin + slack * 0.35;
    const frameY = cardTop + frameH / 2;

    const panel = createResultPanel(this, {
      title: isVictory ? '功成身退' : '身死道消',
      color: isVictory ? 0xd9b46c : 0xc94f3a,
      rows,
      width: 420,
      y: frameY,
      rowHeight: rowH,
      footerH,
    });

    // ---- 碑内底部：总伤害明细入口 + 历史最佳（收进卡内，去掉右上浮空小胶囊与卡外黑托）----
    const cardBottom = frameY + panel.height / 2;
    const fw = Math.min(420, W - 48);
    const left = -fw / 2, right = fw / 2;
    const rowsEndY = -panel.height / 2 + 58 + rows.length * rowH;
    const footRule = this.add.graphics();
    footRule.lineStyle(1, 0xc9a86a, 0.16);
    footRule.lineBetween(left + 24, rowsEndY + 4, right - 24, rowsEndY + 4);
    panel.frame.content.add(footRule);

    const boxTop = rowsEndY + 9;
    const boxH = compactScreen ? 24 : 28;
    const boxCy = boxTop + boxH / 2;
    const boxG = this.add.graphics();
    const paintDamageRow = (hover: boolean): void => {
      boxG.clear();
      paintChamfer(boxG, left + 20, boxTop, fw - 40, boxH, {
        cut: 5,
        fill: hover ? 0x1e1912 : 0x0c0b09,
        fillAlpha: hover ? 0.72 : 0.55,
        stroke: 0xc9a86a,
        strokeAlpha: hover ? 0.58 : 0.24,
        lineWidth: 1,
        shadow: false,
      });
    };
    paintDamageRow(false);
    panel.frame.content.add(boxG);

    const dmgLabel = this.add.text(left + 32, boxCy, '本局总伤害', {
      fontFamily: FONT_SANS, fontSize: '12px', color: '#b8ae99',
    }).setOrigin(0, 0.5);
    const totalDmg = Math.round(this.damageSnap.total);
    const totalLabel = totalDmg >= 1e8
      ? `${(totalDmg / 1e8).toFixed(2).replace(/\.?0+$/, '')}亿`
      : totalDmg >= 1e5
        ? `${(totalDmg / 1e4).toFixed(1).replace(/\.0$/, '')}万`
        : totalDmg.toLocaleString('en-US');
    const dmgValue = this.add.text(left + 98, boxCy, totalLabel, {
      fontFamily: FONT_SANS, fontSize: compactScreen ? '13px' : '14px', color: '#f0d49a', fontStyle: 'bold',
    }).setOrigin(0, 0.5);
    const dmgLink = this.add.text(right - 30, boxCy, '查看明细 ›', {
      fontFamily: FONT_SANS, fontSize: '12px', color: '#d9b46c',
    }).setOrigin(1, 0.5);
    panel.frame.content.add([dmgLabel, dmgValue, dmgLink]);

    const dmgHit = this.add.rectangle(0, boxCy, fw - 40, boxH, 0xffffff, 0)
      .setInteractive({ useHandCursor: true });
    dmgHit.on('pointerover', () => { paintDamageRow(true); dmgLink.setColor('#f0d49a'); });
    dmgHit.on('pointerout', () => { paintDamageRow(false); dmgLink.setColor('#d9b46c'); });
    dmgHit.on('pointerdown', () => this.showDamageDetail());
    panel.frame.content.add(dmgHit);

    const hasBestRecord = save.bestTime > 0;
    const bestText = hasBestRecord
      ? `历史最佳  Lv.${save.bestLevel} · ${formatTime(save.bestTime)}`
      : '尚无过往战绩 · 此行首刻碑铭';
    panel.frame.content.add(this.add.text(0, boxTop + boxH + (compactScreen ? 11 : 12), bestText, {
      fontFamily: FONT_SERIF,
      fontSize: '12px',
      color: hasBestRecord ? '#a8a091' : '#9c9483',
    }).setOrigin(0.5));

    // 新纪录：改在碑额右上角压一枚小巧朱印（去掉厚描边绶带、无限呼吸缩放与闪光爆圈）
    const isNewBestLevel = data.level >= save.bestLevel && save.bestLevel > 0;
    const isNewBestTime = data.time >= save.bestTime && save.bestTime > 0;
    if (isNewBestLevel || isNewBestTime) {
      this.createRecordBadge(panel.frame.root.x + right - 48, frameY - panel.height / 2 + 31);
    }

    // ---- 按钮 ----
    // 紧贴卡底排布并夹到屏内（按钮半高 26）：保证与卡底留距、下沿始终留在屏幕内
    const btnY = Math.min(Math.max(cardBottom + (compactScreen ? 42 : 48), H * 0.80), H - 38);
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
      onClick: () => returnToPreferredMenu(this),
    });
  }

  /**
   * 战后伤害明细面板。
   *
   * 本场景没有运行中的 GameScene，**不传 `pauseScene`**；只需要遮罩、
   * 右上 X 与 ESC 关闭（三者都由 PanelFrame 负责，ESC 用同一函数引用注销）。
   * 内容与局内面板共用 `drawDamageBreakdown`，两处口径与配色不会分叉。
   */
  private showDamageDetail(): void {
    if (this.damageFrame) { this.damageFrame.close(); return; }

    const layout = layoutDamagePanel(viewH(this) - 56);
    const frame = new PanelFrame(this, {
      title: '伤害明细',
      subtitle: '本局累计 · 点击分类查看具体来源',
      color: 0xd9b46c,
      material: 'stele',
      steleColor: 0xc9a86a,
      width: Math.min(460, viewW(this) - 40),
      height: layout.height,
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
    // 与局内面板共用同一个控制器：切页、滚动、遮罩只有一份实现
    this.damageView = new DamagePanelView(this, frame, this.damageSnap, layout);
    this.damageView.render();
  }

  /** 标题 + 副标题 + 光环 */
  private buildTitle(W: number, H: number, isVictory: boolean): void {
    const big = Math.min(isVictory ? 80 : 72, W * 0.16);
    const title = this.add.text(W / 2, H * 0.16, isVictory ? '胜利' : '陨落', {
      fontFamily: FONT_SERIF,
      fontSize: `${big}px`,
      letterSpacing: 10,
      color: isVictory ? '#f2c968' : '#ef5350',
      fontStyle: 'bold',
      stroke: isVictory ? '#1a1208' : '#000000',
      strokeThickness: 5,
      // 阴影模糊需要额外留白，否则会被文字纹理边界裁成一块硬边矩形
      padding: { x: 40, y: 26 },
    }).setOrigin(0.5)
      .setShadow(0, 0, isVictory ? '#e8bc58' : '#ef5350', isVictory ? 10 : 12, true, true)
      .setDepth(UI_DEPTH.OVERLAY)
      .setScale(0);

    this.tweens.add({ targets: title, scale: 1, duration: 800, ease: 'Back.easeOut' });

    const subY = title.y + (H < 620 ? big * 0.56 : title.height / 2) + 10;
    const sub = this.add.text(W / 2, subY,
      isVictory ? '神之手陨落，东南山脉重归太平……' : '磁场溃散，老雷倒在了群山之间……', {
        fontFamily: FONT_SANS,
        fontSize: '17px',
        color: '#b0bec5',
      }).setOrigin(0.5).setDepth(UI_DEPTH.OVERLAY).setAlpha(0);
    this.tweens.add({ targets: sub, alpha: 1, duration: 320, delay: 260 });

    // 开场一次细环余韵（不无限循环）+ 常驻暗金分割线（替换旧 4px 粗环无限扩散）
    const ring = this.add.circle(W / 2, title.y, 60, isVictory ? COLORS.TEXT_GOLD : COLORS.DANGER, 0)
      .setStrokeStyle(1.5, isVictory ? COLORS.TEXT_GOLD : COLORS.DANGER, 0.5)
      .setDepth(UI_DEPTH.MASK);
    this.tweens.add({
      targets: ring, scale: 4.2, alpha: 0, duration: 1100, ease: 'Sine.easeOut',
      onComplete: () => ring.destroy(),
    });
    // 标题左右两侧对称暗金分割线（按字号推标题字宽间距，不受 Text padding 影响；各屏高不被卡片遮挡）
    const rule = this.add.graphics().setDepth(UI_DEPTH.OVERLAY);
    const inner = big * 1.28;
    const outer = Math.min(inner + 112, W / 2 - 26);
    if (outer - inner > 30) {
      const cy = title.y + 2;
      rule.lineStyle(1, 0xc9a86a, 0.5);
      rule.lineBetween(W / 2 - outer, cy, W / 2 - inner, cy);
      rule.lineBetween(W / 2 + inner, cy, W / 2 + outer, cy);
      rule.lineStyle(1.2, 0xe8d5a2, 0.8);
      rule.lineBetween(W / 2 - inner - (outer - inner) * 0.48, cy, W / 2 - inner, cy);
      rule.lineBetween(W / 2 + inner, cy, W / 2 + inner + (outer - inner) * 0.48, cy);
      rule.fillStyle(0xd8b474, 0.9);
      for (const sx of [-1, 1]) {
        const dx = W / 2 + sx * (outer - 2);
        rule.fillTriangle(dx - 3.5, cy, dx, cy - 3.5, dx, cy + 3.5);
        rule.fillTriangle(dx + 3.5, cy, dx, cy - 3.5, dx, cy + 3.5);
      }
    }
  }

  /** 胜利页背景：日轮 + 霞光 + 三层远山（与失败页剪影对称，一次性绘制） */
  private drawVictoryBackdrop(W: number, H: number): void {
    const g = this.add.graphics().setDepth(1);
    const hx = W * 0.5;
    const hy = H * 0.46;
    // 日轮柔光：Graphics 叠同心圆会留下一圈硬边阶梯（且白圆心卡在卡顶上沿很突兀），
    // 改用 bakeCanvasTexture 真径向渐变一次性烘出暖金柔光，外缘精确收 0
    const haloKey = bakeCanvasTexture(this, 'ui/gameover-sun-halo-v2', 256, 256, (ctx, w, h) => {
      const cx = w / 2, cy = h / 2, r = w / 2;
      const rg = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
      rg.addColorStop(0, 'rgba(255,232,176,0.42)');
      rg.addColorStop(0.18, 'rgba(244,206,120,0.28)');
      rg.addColorStop(0.45, 'rgba(232,188,88,0.12)');
      rg.addColorStop(0.75, 'rgba(214,164,70,0.035)');
      rg.addColorStop(1, 'rgba(214,164,70,0)');
      ctx.fillStyle = rg;
      ctx.fillRect(0, 0, w, h);
    });
    this.add.image(hx, hy, haloKey).setDisplaySize(360, 360).setDepth(1);
    // 霞光：12 道从日轮向外发散的淡金射线
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2 + 0.12;
      const len = Math.min(W, H) * 0.46;
      g.lineStyle(2, COLORS.TEXT_GOLD, 0.1);
      g.beginPath();
      g.moveTo(hx + Math.cos(a) * 40, hy + Math.sin(a) * 40);
      g.lineTo(hx + Math.cos(a) * len, hy + Math.sin(a) * len);
      g.strokePath();
    }
    // 水墨远山长卷底纹（替换旧 16 折正弦波色带）：三层墨山 + 金雾，与主菜单黑金语言呼应
    const vw = Math.round(W), vh = Math.round(H * 0.52);
    const key = bakeInkMountainTexture(this, `ui/gameover-ink-gold-${vw}x${vh}`, vw * 2, vh * 2, 'gold');
    this.add.image(0, H - vh, key).setOrigin(0, 0)
      .setDisplaySize(W, H * 0.52).setDepth(1);
  }

  /** 新纪录小朱印：切角朱漆底 + 暖金细线 + 宋体小字，一次性淡入不闪烁 */
  private createRecordBadge(x: number, y: number): void {
    const w = 60;
    const h = 22;
    const root = this.add.container(x, y).setAlpha(0).setDepth(UI_DEPTH.OVERLAY + 1);
    const g = this.add.graphics();
    paintChamfer(g, -w / 2, -h / 2, w, h, {
      cut: 5,
      fill: 0x8a241c,
      fillAlpha: 0.88,
      stroke: 0xe2c07c,
      strokeAlpha: 0.85,
      lineWidth: 1,
      shadow: false,
    });
    root.add(g);
    root.add(this.add.text(0, 0.5, '新纪录', {
      fontFamily: FONT_SERIF,
      fontSize: '11px',
      color: '#f3d8a0',
      fontStyle: 'bold',
    }).setOrigin(0.5));
    this.tweens.add({ targets: root, alpha: 1, duration: 320, delay: 320, ease: 'Sine.easeOut' });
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

    // 水墨远山长卷底纹（与胜利页同款构图、换朱砂冷雾），垫在裂地/断剑剪影之下
    const vw = Math.round(W), vh = Math.round(H * 0.52);
    const key = bakeInkMountainTexture(this, `ui/gameover-ink-crimson-${vw}x${vh}`, vw * 2, vh * 2, 'crimson');
    this.add.image(0, H - vh, key).setOrigin(0, 0)
      .setDisplaySize(W, H * 0.52).setDepth(0.8);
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
