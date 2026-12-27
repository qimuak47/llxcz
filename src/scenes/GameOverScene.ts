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
import { iconTexture } from '../ui/IconButton';
import { glyphTexture } from '../ui/Glyphs';
import { PanelFrame, colorToStr } from '../ui/PanelFrame';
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
      { tex: iconTexture(this, 'stats'), tint: 0xffffff, label: '境界', value: `Lv.${data.level}` },
      { tex: glyphTexture(this, 'beast'), tint: COLORS.DANGER, label: '击杀', value: `${data.kills} 只妖兽` },
      { tex: iconTexture(this, 'clock'), tint: 0xffffff, label: '存活', value: formatTime(data.time) },
      { tex: iconTexture(this, 'spirit'), tint: 0xffffff, label: '灵石', value: `${data.gems} 颗` },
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

    // 五行时把行高压到 40：多一行也不会把「历史最佳」与按钮顶出屏幕
    const rowH = hasDeathRow ? 40 : 46;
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

    // ---- 右上：伤害摘要（独立小卡，不参与战绩卡与按钮的垂直排布）----
    // 放在战绩卡之后创建：同层（OVERLAY）下后创建者绘制在上，
    // 极矮屏落到右下时不会被卡面压住；打开明细面板时遮罩更晚创建，仍会盖住它。
    this.createDamageSummary(W, H, this.damageSnap.total);

    // ---- 历史最佳 ----
    const isNewBestLevel = data.level >= save.bestLevel && save.bestLevel > 0;
    const isNewBestTime = data.time >= save.bestTime && save.bestTime > 0;
    const bestY = frameY + frameH / 2 + 30;
    const hasBestRecord = save.bestTime > 0;
    const bestText = hasBestRecord
      ? `历史最佳：Lv.${save.bestLevel}  ·  ${formatTime(save.bestTime)}`
      : '尚无战绩 · 且待此行';
    // 第三批 #16：0x0b0d0e alpha 0.45 圆角暗底托，让这一行不再直接压在远山轮廓上
    const bestPlateW = hasBestRecord ? 236 : 196;
    const bestPlate = this.add.graphics().setDepth(UI_DEPTH.OVERLAY);
    bestPlate.fillStyle(0x0b0d0e, 0.45);
    bestPlate.fillRoundedRect(W / 2 - bestPlateW / 2, bestY - 12, bestPlateW, 24, 6);
    this.add.text(W / 2, bestY, bestText,
      {
        fontFamily: FONT_SANS,
        fontSize: '14px',
        color: hasBestRecord ? COLOR_STR.DIM : '#c4bcae',
      }).setOrigin(0.5).setDepth(UI_DEPTH.OVERLAY);

    if (isNewBestLevel || isNewBestTime) {
      this.createRecordBadge(W / 2, bestY + 35);
    }

    // ---- 按钮 ----
    // 夹到屏幕内：540 高的横屏里「历史最佳 + 绶带 + 按钮」本来就会溢出十几像素
    const btnY = Math.min(Math.max(bestY + 92, H * 0.865), H - 30);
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
   * 右上角伤害摘要（总伤害 + 「明细 ›」入口）。
   *
   * 为什么不塞进战绩卡：`createResultPanel` 是定高（64 + rows×rowH + 14），
   * 多一行会让「历史最佳」与底部按钮在 540 高横屏下被顶出屏幕。
   * 这里做成独立小卡，只占右上角空白，既有元素坐标完全不动。
   *
   * 位置要避开标题的可见字形：标题居中且字号随屏宽收缩，本卡右对齐、
   * 宽高按文本实测反算，320 宽下也不会压到「陨 落」。
   *
   * 极矮视口（H < 420，例如 568×320）里战绩卡本身就已经占满整屏（既有布局限制），
   * 右上角会与卡面重叠；这时改贴右下：卡底与「历史最佳」之外仍有空白，
   * 既不加一层遮挡，也不丢明细入口。
   */
  private createDamageSummary(W: number, H: number, total: number): void {
    const margin = W < 520 ? 12 : 20;
    const label = this.add.text(0, 0, '总伤害', {
      fontFamily: FONT_SANS,
      fontSize: '10px',
      color: '#90a4ae',
    });
    const value = this.add.text(0, 0, fmtNum(Math.round(total)), {
      fontFamily: FONT_SANS,
      fontSize: '20px',
      color: COLOR_STR.GOLD,
      fontStyle: 'bold',
    });
    const link = this.add.text(0, 0, '明细 ›', {
      fontFamily: FONT_SANS,
      fontSize: '10px',
      color: colorToStr(COLORS.PLAYER),
    });

    const padX = 10;
    const padY = 6;
    const rowGap = 2;
    const topRowH = Math.max(label.height, link.height);
    // 上排「总伤害 + 明细」与下排大数字都要放得下，取两者较宽者
    const chipW = Math.max(
      96,
      Math.ceil(Math.max(label.width + link.width + 14, value.width) + padX * 2),
    );
    const chipH = padY + topRowH + rowGap + value.height + padY;

    const chip = this.add.container(
      W - margin - chipW / 2,
      // 常规：贴右上；极矮屏：贴右下（见方法注释）
      H < 420 ? H - margin - chipH / 2 : margin + chipH / 2,
    ).setDepth(UI_DEPTH.OVERLAY).setName('damageSummary');

    const g = this.add.graphics();
    const paint = (hover: boolean): void => {
      g.clear();
      // 深色玻璃底 + 左侧主题色条，与 HUD 的 IconButton 同一套语言
      g.fillStyle(COLORS.BLACK, hover ? 0.52 : 0.4);
      g.fillRoundedRect(-chipW / 2, -chipH / 2, chipW, chipH, 9);
      g.lineStyle(1.2, COLORS.LIGHTNING, hover ? 0.95 : 0.45);
      g.strokeRoundedRect(-chipW / 2, -chipH / 2, chipW, chipH, 9);
      g.fillStyle(COLORS.LIGHTNING, hover ? 1 : 0.7);
      g.fillRoundedRect(-chipW / 2 + 1, -chipH / 2 + 8, 2, chipH - 16, 1);
    };
    paint(false);
    chip.add(g);

    label.setPosition(-chipW / 2 + padX, -chipH / 2 + padY);
    link.setPosition(chipW / 2 - padX, -chipH / 2 + padY).setOrigin(1, 0);
    value.setPosition(-chipW / 2 + padX, -chipH / 2 + padY + topRowH + rowGap);
    chip.add([label, link, value]);

    const hit = this.add.rectangle(0, 0, chipW, chipH, COLORS.BLACK, 0)
      .setInteractive({ useHandCursor: true });
    chip.add(hit);
    hit.on('pointerover', () => {
      paint(true);
      link.setColor('#ffffff');
    });
    hit.on('pointerout', () => {
      paint(false);
      link.setColor(colorToStr(COLORS.PLAYER));
    });
    hit.on('pointerdown', () => this.showDamageDetail());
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
      color: COLORS.LIGHTNING,
      material: 'stele',
      steleColor: COLORS.PURPLE,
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

    const sub = this.add.text(W / 2, title.y + title.height / 2 + 12,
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

  /** 新纪录绶带：烘焙底纹 + 落入场 + 一次金色爆闪 */
  private createRecordBadge(x: number, y: number): void {
    const w = 156;
    const h = 34;
    // 必须走 Canvas 烘焙：绶带主体是竖向渐变，而 `Graphics.generateTexture()` 内部是
    // Canvas 路径，`fillGradientStyle` 会被静默吞掉 —— 只剩投影与金边，读作一块黑牌。
    const key = bakeCanvasTexture(this, 'ui/record-badge', w * 2, (h + 8) * 2, (ctx) => {
      ctx.save();
      ctx.scale(2, 2);   // 2× 超采样：手机上（RENDER_SCALE=2）不发虚
      // 投影
      ctx.fillStyle = cssColor(0x4a3300, 0.55);
      roundRectPath(ctx, 0, 2, w, h - 2, 8);
      ctx.fill();
      // 主体：上亮下暗
      const grad = ctx.createLinearGradient(0, 1, 0, h - 3);
      grad.addColorStop(0, '#6b4e08');
      grad.addColorStop(1, '#2a1d02');
      ctx.fillStyle = grad;
      roundRectPath(ctx, 1, 1, w - 2, h - 4, 7);
      ctx.fill();
      // 金边
      ctx.strokeStyle = cssColor(COLORS.TEXT_GOLD, 0.9);
      ctx.lineWidth = 2;
      roundRectPath(ctx, 1, 1, w - 2, h - 4, 7);
      ctx.stroke();
      // 两端燕尾
      ctx.fillStyle = '#6b4e08';
      ctx.beginPath();
      ctx.moveTo(6, 4);
      ctx.lineTo(0, h + 6);
      ctx.lineTo(18, h - 5);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(w - 6, 4);
      ctx.lineTo(w, h + 6);
      ctx.lineTo(w - 18, h - 5);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    });
    // 层级：胜利页的日轮 / 远山是 depth 1，绶带若留在 0 会被山体压成一层暗色
    const root = this.add.container(x, y - 30).setAlpha(0).setDepth(UI_DEPTH.OVERLAY);
    root.add(this.add.image(0, 0, key));
    root.add(this.add.text(0, -1, '★ 新纪录 ★', {
      fontFamily: FONT_SERIF,
      fontSize: '16px',
      color: COLOR_STR.GOLD,
      fontStyle: 'bold',
      stroke: '#4a3300',
      strokeThickness: 3,
    }).setOrigin(0.5));
    this.tweens.add({ targets: root, y, alpha: 1, duration: 420, ease: 'Back.easeOut' });
    this.tweens.add({
      targets: root, scale: 1.06, duration: 900, yoyo: true, repeat: -1,
      ease: 'Sine.easeInOut',
    });
    // 一次性爆闪
    const flash = this.add.circle(x, y, 20, COLORS.TEXT_GOLD, 0.6)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setDepth(UI_DEPTH.OVERLAY);
    this.tweens.add({
      targets: flash, scale: 3.2, alpha: 0, duration: 520,
      ease: 'Quad.easeOut', onComplete: () => flash.destroy(),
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
