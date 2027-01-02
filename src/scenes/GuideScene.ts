/**
 * 说明场景 —— 主菜单「图鉴」与「记录」之间的玩法 / 减益说明。
 *
 * 为什么单独做一个场景而不是弹窗：
 *   正文有 17 段、手机上超过两屏，弹窗要么被裁掉要么套一层滚动，
 *   不如直接给一页可滚动的「手册」，和图鉴同一套电影风版式，切换时视觉连续。
 *
 * 数值一律从系统常量读（TEAR_DEBUFF / RUST_DEBUFF / DESOLATION_DAMAGE_MUL …），
 * 平衡改动后说明页自动跟随；只有「进化倍率」这类写在 UpgradeSystem 里的一次性数字
 * 才在文案里显式标注（见 EVOLVE_TEXT）。
 */
import Phaser from 'phaser';
import { viewW, viewH, applyRenderScale } from '../utils/render';
import { returnToPreferredMenu } from '../systems/MenuPreference';
import {
  CINE_FONT, CINE_DISPLAY_FONT, CINE_EN_FONT,
  CINE_IVORY, CINE_GOLD, CINE_BRIGHT_GOLD,
  CINE_GOLD_HEX, CINE_BRIGHT_GOLD_HEX, CINE_INK,
  bakeCinematicBackdrop, paintChamfer,
} from '../ui/CinematicStyle';
import { bakeArt, bakeCanvasTexture } from '../utils/artCache';
import { UI_DEPTH } from '../utils/depth';
import { COLORS } from '../utils/colors';
import { createStelePanelBackdrop } from '../ui/StelePanel';
import { TEAR_DEBUFF, BURN_DEBUFF, RUST_DEBUFF } from '../systems/DebuffSystem';
import { DESOLATION_DAMAGE_MUL } from '../systems/DefenseSystem';
import { MELT_VALUES } from '../systems/SpiritTreasureSystem';
import { ENVOYS_PER_ROUND } from '../systems/EnemyStats';

/** 进化倍率（与 UpgradeSystem.applyUpgrade 里的 stacks === 5 分支同步） */
const EVOLVE_TEXT = '第 5 层进化：数值大幅上升，并且解锁新的专属机制。';

interface GuideBlock {
  kind: 'section' | 'entry';
  title?: string;
  body?: string;
  /** 减益条目图标用朱砂色，玩法条目图标用暖金色，标题与对齐完全统一 */
  accent?: 'gold' | 'danger';
  /** 小图标 key（section 与 entry 都有） */
  icon?: string;
}

const P = (cx: number, cy: number, ...c: number[]): Phaser.Geom.Point[] => {
  const a: Phaser.Geom.Point[] = [];
  for (let i = 0; i < c.length; i += 2) a.push(new Phaser.Geom.Point(cx + c[i], cy + c[i + 1]));
  return a;
};

/** 五行沉稳小色（用于五色小环与相克图解，保留五行色相又压掉荧光感） */
const GUIDE_ELEM: Array<{ key: string; label: string; color: number }> = [
  { key: 'metal', label: '金', color: 0xd8b574 },
  { key: 'wood', label: '木', color: 0x6fae7c },
  { key: 'earth', label: '土', color: 0xb09168 },
  { key: 'water', label: '水', color: 0x5ea4cc },
  { key: 'fire', label: '火', color: 0xd86c4f },
];

/** 玩法 / 说明页白描小图标（单色烘焙，运行时 setTint） */
function guideIconTexture(scene: Phaser.Scene, kind: string): string {
  return bakeArt(scene, `guide/icon/v1/${kind}`, 48, (g, cx, cy) => {
    const white = 0xffffff;
    g.lineStyle(3.2, white, 1);
    g.fillStyle(white, 1);

    switch (kind) {
      case 'scroll':
        for (const dx of [-12, -6, 0, 6, 12]) {
          g.fillRect(cx + dx - 1.8, cy - 13, 3.6, 26);
        }
        g.fillRect(cx - 15, cy - 8, 30, 3);
        g.fillRect(cx - 15, cy + 5, 30, 3);
        break;
      case 'curse':
        g.strokePoints(P(cx, cy, 0, -15, 13, 0, 0, 15, -13, 0), true, true);
        g.fillPoints(P(cx, cy, 0, -5, 4.5, 0, 0, 5, -4.5, 0), true);
        g.lineStyle(2.4, white, 1);
        g.beginPath(); g.moveTo(cx, cy - 10); g.lineTo(cx, cy - 7); g.strokePath();
        g.beginPath(); g.moveTo(cx, cy + 7); g.lineTo(cx, cy + 10); g.strokePath();
        break;
      case 'target':
        g.beginPath(); g.moveTo(cx - 9, cy - 15); g.lineTo(cx - 9, cy + 15); g.strokePath();
        g.fillPoints(P(cx, cy, -7, -14, 12, -9, -7, -3), true);
        g.beginPath(); g.moveTo(cx - 15, cy + 15); g.lineTo(cx - 3, cy + 15); g.strokePath();
        break;
      case 'upgrade':
        g.fillPoints(P(cx, cy, 0, -14, 9, -4, 0, 6, -9, -4), true);
        g.fillPoints(P(cx, cy, -13, 4, -6, 11, -13, 18, -20, 11), true);
        g.fillPoints(P(cx, cy, 13, 4, 20, 11, 13, 18, 6, 11), true);
        break;
      case 'evolve':
        for (const y of [-10, -1, 8]) {
          g.beginPath();
          g.moveTo(cx - 13, cy + y + 6); g.lineTo(cx, cy + y - 3); g.lineTo(cx + 13, cy + y + 6);
          g.strokePath();
        }
        break;
      case 'treasure':
        g.lineStyle(4, white, 1);
        g.strokeCircle(cx, cy, 13);
        g.lineStyle(3, white, 1);
        g.strokeRect(cx - 5, cy - 5, 10, 10);
        break;
      case 'tribulation':
        g.fillCircle(cx - 8, cy - 4, 6);
        g.fillCircle(cx + 1, cy - 9, 8);
        g.fillCircle(cx + 9, cy - 3, 6);
        g.fillRect(cx - 8, cy - 4, 17, 8);
        g.fillPoints(P(cx, cy, -1, 5, 7, 5, 3, 10, 8, 10, -4, 19, -1, 12, -6, 12), true);
        break;
      case 'control':
        g.lineStyle(2.6, white, 1);
        g.strokeCircle(cx, cy, 12);
        g.lineStyle(3, white, 1);
        for (const [dx, dy] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) {
          g.beginPath();
          g.moveTo(cx + dx * 13, cy + dy * 13); g.lineTo(cx + dx * 17, cy + dy * 17);
          g.strokePath();
        }
        g.fillPoints(P(cx, cy, 0, -5, 5, 0, 0, 5, -5, 0), true);
        break;
      case 'tear':
        for (const dx of [-8, 0, 8]) {
          g.beginPath(); g.moveTo(cx + dx - 4, cy + 11); g.lineTo(cx + dx + 4, cy - 11); g.strokePath();
        }
        break;
      case 'burn':
        g.fillPoints(P(cx, cy, 0, -16, 5, -8, 10, -2, 11, 5, 7, 11, 0, 14, -7, 11, -11, 5, -10, -2, -4, -8, -2, -2), true);
        break;
      case 'poison':
        g.fillPoints(P(cx, cy, 0, -16, 6, -6, 10, 1, 10, 7, 5, 12, -5, 12, -10, 7, -10, 1, -6, -6), true);
        break;
      case 'slow':
        g.lineStyle(2.8, white, 1);
        for (const deg of [0, 60, 120]) {
          const r = deg * Math.PI / 180;
          const dx = Math.cos(r) * 13, dy = Math.sin(r) * 13;
          g.beginPath(); g.moveTo(cx - dx, cy - dy); g.lineTo(cx + dx, cy + dy); g.strokePath();
        }
        g.fillCircle(cx, cy, 3.4);
        break;
      case 'stun':
        g.fillPoints(P(cx, cy, 0, -15, 4, -4, 15, 0, 4, 4, 0, 15, -4, 4, -15, 0, -4, -4), true);
        break;
      case 'rust': {
        const pts: number[] = [];
        for (let i = 0; i < 32; i++) {
          const a = (i / 32) * Math.PI * 2;
          const r = i % 4 < 2 ? 14.5 : 10.5;
          pts.push(Math.cos(a) * r, Math.sin(a) * r);
        }
        g.fillPoints(P(cx, cy, ...pts), true);
        break;
      }
      case 'weak':
        g.lineStyle(2.8, white, 1);
        g.strokePoints(P(cx, cy, 0, -14, 12, -10, 12, 0, 8, 9, 0, 14, -8, 9, -12, 0, -12, -10), true, true);
        g.lineStyle(2.4, white, 1);
        g.beginPath();
        g.moveTo(cx + 2, cy - 10); g.lineTo(cx - 3, cy - 3); g.lineTo(cx + 3, cy + 1); g.lineTo(cx - 1, cy + 9);
        g.strokePath();
        break;
      case 'noheal':
        g.lineStyle(3, white, 1);
        g.strokeCircle(cx, cy, 13);
        g.beginPath(); g.moveTo(cx - 9, cy + 9); g.lineTo(cx + 9, cy - 9); g.strokePath();
        g.lineStyle(2.4, white, 1);
        g.beginPath();
        g.moveTo(cx - 4.5, cy); g.lineTo(cx + 4.5, cy);
        g.moveTo(cx, cy - 4.5); g.lineTo(cx, cy + 4.5);
        g.strokePath();
        break;
      case 'wound':
      default:
        g.fillPoints(P(cx, cy, 0, -17, 4.5, -11, 4.5, 5, -4.5, 5, -4.5, -11), true);
        g.fillRect(cx - 11, cy + 4, 22, 3.6);
        g.fillRect(cx - 2, cy + 7, 4, 8);
        g.fillPoints(P(cx, cy, 0, 15, 3.2, 18, 0, 21, -3.2, 18), true);
        break;
    }
  });
}

/** 五行五色小环（不染色，保留五色辨识度） */
function guideFiveRingTexture(scene: Phaser.Scene): string {
  return bakeArt(scene, 'guide/five-ring/v1', 48, (g, cx, cy) => {
    g.lineStyle(1.4, 0xc9a86a, 0.45);
    g.strokeCircle(cx, cy, 11);
    // 圆环按相生方位排布（金生水、水生木、木生火、火生土、土生金）
    const order = [GUIDE_ELEM[0], GUIDE_ELEM[3], GUIDE_ELEM[1], GUIDE_ELEM[4], GUIDE_ELEM[2]];
    order.forEach((e, i) => {
      const a = -Math.PI / 2 + (i / 5) * Math.PI * 2;
      const x = cx + Math.cos(a) * 11, y = cy + Math.sin(a) * 11;
      g.fillStyle(0x141614, 1);
      g.fillCircle(x, y, 5.9);
      g.fillStyle(e.color, 1);
      g.fillCircle(x, y, 4.6);
    });
  });
}

/** 三色坊市小旗（暖金普通坊市 / 朱砂灵宝坊市 / 石青自选坊市） */
function guideShopFlagsTexture(scene: Phaser.Scene): string {
  return bakeArt(scene, 'guide/shop-flags/v1', 48, (g, cx, cy) => {
    const flags = [0xd8b574, 0xc94f3a, 0x4a86ad];
    flags.forEach((col, i) => {
      const x = cx - 15 + i * 11;
      g.lineStyle(2, 0xd8c49a, 1);
      g.beginPath(); g.moveTo(x, cy - 13); g.lineTo(x, cy + 14); g.strokePath();
      g.fillStyle(col, 1);
      g.fillRect(x + 1, cy - 12, 9, 8);
      g.lineStyle(1, 0x0e1113, 0.8);
      g.strokeRect(x + 1, cy - 12, 9, 8);
    });
  });
}

function guideEntryIcon(scene: Phaser.Scene, icon: string, accent: 'gold' | 'danger', x: number, y: number, size: number): Phaser.GameObjects.Image {
  let img: Phaser.GameObjects.Image;
  if (icon === 'five') {
    img = scene.add.image(x, y, guideFiveRingTexture(scene)).setDisplaySize(size + 2, size + 2);
  } else if (icon === 'shop') {
    img = scene.add.image(x, y, guideShopFlagsTexture(scene)).setDisplaySize(size + 3, size + 3);
  } else {
    img = scene.add.image(x, y, guideIconTexture(scene, icon))
      .setDisplaySize(size, size)
      .setTint(accent === 'danger' ? 0xc94f3a : 0xd9b46c);
  }
  return img.setOrigin(0.5);
}

/** 五行相克闭环小图解：金 → 木 → 土 → 水 → 火，底部弧线回指「金」体现首尾相衔 */
function drawFiveCycleRow(scene: Phaser.Scene, container: Phaser.GameObjects.Container, x: number, y: number, availW: number): number {
  const step = Math.min(54, (availW - 110) / 4);
  const xs = Array.from({ length: 5 }, (_, i) => x + 14 + i * step);
  // 相克顺序：金克木、木克土、土克水、水克火、火克金（火在末尾回指金）
  const orderIdx = [0, 1, 2, 3, 4]; // GUIDE_ELEM 顺序即 metal/wood/earth/water/fire（正好是相克环顺序！）
  const cy = y + 13;

  const lineG = scene.add.graphics();
  lineG.lineStyle(1.3, CINE_GOLD_HEX, 0.65);
  for (let i = 0; i < 4; i++) {
    const ax = xs[i] + 12, bx = xs[i + 1] - 12;
    lineG.beginPath(); lineG.moveTo(ax, cy); lineG.lineTo(bx, cy); lineG.strokePath();
    lineG.fillPoints([new Phaser.Geom.Point(bx, cy), new Phaser.Geom.Point(bx - 4, cy - 3), new Phaser.Geom.Point(bx - 4, cy + 3)], true);
  }
  // 底部闭环弧线：从最后一枚「火」下方绕回第一枚「金」下方
  const midX = (xs[0] + xs[4]) / 2;
  const rx = (xs[4] - xs[0]) / 2;
  lineG.lineStyle(1, CINE_GOLD_HEX, 0.32);
  lineG.beginPath();
  for (let i = 0; i <= 24; i++) {
    const a = (i / 24) * Math.PI;
    const px = midX + Math.cos(a) * rx;
    const py = cy + 13 + Math.sin(a) * 10;
    if (i === 0) lineG.moveTo(px, py); else lineG.lineTo(px, py);
  }
  lineG.strokePath();
  lineG.fillStyle(CINE_GOLD_HEX, 0.55);
  lineG.fillPoints([
    new Phaser.Geom.Point(xs[0], cy + 13),
    new Phaser.Geom.Point(xs[0] - 3, cy + 19),
    new Phaser.Geom.Point(xs[0] + 3, cy + 19),
  ], true);
  container.add(lineG);

  orderIdx.forEach((idx, i) => {
    const el = GUIDE_ELEM[idx];
    const g = scene.add.graphics();
    g.fillStyle(el.color, 1);
    g.fillCircle(xs[i], cy, 9.5);
    g.lineStyle(1, 0x111412, 0.7);
    g.strokeCircle(xs[i], cy, 9.5);
    container.add(g);
    container.add(scene.add.text(xs[i], cy, el.label, {
      fontFamily: CINE_DISPLAY_FONT, fontSize: '10px', color: '#141310', fontStyle: 'bold',
    }).setOrigin(0.5));
  });

  const note = scene.add.text(xs[4] + 16, cy, 'A → B 即 A 克 B', {
    fontFamily: CINE_FONT, fontSize: '10px', color: CINE_GOLD,
  }).setOrigin(0, 0.5);
  container.add(note);
  return 38;
}

/** 百分比 */
const pct = (v: number): string => `${Math.round(v * 100)}%`;

/**
 * 按 canvas 实测字宽换行。
 *
 * 为什么不用 `wrapByChars`（按字数估）：中文标点占满全角，
 * 估算一偏就会「右侧被遮罩切掉」，还会留下单独一个句号占一行。
 * 这里用与 Phaser 相同的 font 字符串逐字测量，并处理最基础的禁则 ——
 * 行首不能是收尾标点（把上一行最后一个字挪下来），避免孤字。
 */
const NO_LINE_START = '，。、；：！？）」』】》,.;:!?)';
function wrapSmart(text: string, maxWidth: number, font: string): string {
  const ctx = document.createElement('canvas').getContext('2d');
  if (!ctx) return text;
  ctx.font = font;
  const lines: string[] = [];
  let line = '';
  let width = 0;
  for (const ch of [...text]) {
    if (ch === '\n') {
      lines.push(line);
      line = '';
      width = 0;
      continue;
    }
    const w = ctx.measureText(ch).width;
    if (line && width + w > maxWidth) {
      if (NO_LINE_START.includes(ch) && line.length > 1) {
        // 禁则：把上一行末字挪到下一行，和标点作伴
        const chars = [...line];
        const last = chars.pop() ?? '';
        lines.push(chars.join(''));
        line = last + ch;
        width = ctx.measureText(line).width;
      } else {
        lines.push(line);
        line = ch;
        width = w;
      }
    } else {
      line += ch;
      width += w;
    }
  }
  if (line) lines.push(line);
  return lines.join('\n');
}

export class GuideScene extends Phaser.Scene {
  private content: Phaser.GameObjects.Container | null = null;
  private contentMask: Phaser.Display.Masks.GeometryMask | null = null;
  private scrollBar: Phaser.GameObjects.Graphics | null = null;
  private scrollOffset = 0;
  private scrollMax = 0;
  private viewTop = 0;
  private viewHeight = 0;
  private contentHeight = 0;
  /** 正文面板的屏幕范围（滚动条定位复用） */
  private panelX = 0;
  private panelW = 0;
  private dragging = false;
  private dragStartY = 0;
  private dragStartScroll = 0;
  private fadeTop: Phaser.GameObjects.Image | null = null;
  private fadeBottom: Phaser.GameObjects.Image | null = null;

  constructor() {
    super({ key: 'Guide' });
  }

  create(): void {
    this.build();
    // 手机上必须切到超采样相机（画布是 CSS×2、相机 zoom 反向补回），
    // 漏掉这一步整页会按 1/2 尺寸缩在左上角 —— 图鉴同理，见 CodexScene。
    applyRenderScale(this);
    // 横竖屏切换 / 窗口缩放：版式是纯静态文本，直接重建最省事
    const onResize = (): void => {
      if (this.scene.isActive()) this.scene.restart();
    };
    this.scale.on('resize', onResize);
    this.events.once('shutdown', () => this.scale.off('resize', onResize));
  }

  // ================= 版式 =================

  private build(): void {
    const W = viewW(this);
    const H = viewH(this);
    const isMobile = W < 700;

    // 背景：与图鉴同一张雷暴山脉（压暗到适合读长文）
    const key = bakeCinematicBackdrop(this, 'guide', W, H, { dim: 0.3, moon: 0.2 });
    this.add.image(W / 2, H / 2, key)
      .setDisplaySize(W, H)
      .setDepth(UI_DEPTH.OVERLAY);

    // 上下 4px 电影画幅
    const bars = this.add.graphics().setDepth(UI_DEPTH.OVERLAY);
    bars.fillStyle(0x000000, 0.82);
    bars.fillRect(0, 0, W, 4);
    bars.fillRect(0, H - 4, W, 4);
    bars.lineStyle(1, CINE_GOLD_HEX, 0.15);
    bars.lineBetween(18, 16, W - 18, 16);

    // ---- 标题 ----
    this.add.text(W / 2, 8, '玩 法 说 明   /   H O W   T O   P L A Y', {
      fontFamily: CINE_EN_FONT,
      fontSize: '9px',
      color: CINE_GOLD,
    }).setOrigin(0.5, 0).setDepth(UI_DEPTH.CONTENT);

    const title = this.add.text(W / 2, 22, '说  明', {
      fontFamily: CINE_DISPLAY_FONT,
      fontSize: isMobile ? '21px' : '24px',
      color: CINE_IVORY,
      stroke: '#4d402d',
      strokeThickness: 1,
    }).setOrigin(0.5, 0).setShadow(0, 3, '#000000', 10).setDepth(UI_DEPTH.CONTENT);

    const deco = this.add.graphics().setDepth(UI_DEPTH.CONTENT);
    const halfGap = title.width / 2 + 18;
    for (const sx of [-1, 1]) {
      const x0 = W / 2 + sx * halfGap;
      const x1 = W / 2 + sx * (halfGap + 54);
      deco.lineStyle(1, CINE_GOLD_HEX, 0.32);
      deco.lineBetween(x0, 36, x1, 36);
      deco.fillStyle(CINE_GOLD_HEX, 0.7);
      deco.fillTriangle(x1 + sx * 2, 36, x1 + sx * 8, 32.5, x1 + sx * 8, 39.5);
    }

    // ---- 正文面板 ----
    const padX = isMobile ? 10 : 24;
    const panelX = isMobile ? padX : Math.max(padX, (W - 760) / 2);
    const panelW = W - panelX * 2;
    this.panelX = panelX;
    this.panelW = panelW;
    const panelTop = 52;
    const panelH = H - panelTop - 44;

    // 石碑材质（v1.2.34）：说明页原来是一块近黑墨板，和局内四个石碑面板不是一套东西。
    // 雾用金色 —— 说明页是「书」，不抢任何一项玩法的主题色。
    const panelBackdrop = createStelePanelBackdrop(this, Math.round(panelW), Math.round(panelH), COLORS.TEXT_GOLD);
    for (const part of panelBackdrop.parts) {
      (part as Phaser.GameObjects.Image)
        .setPosition(panelX + panelW / 2, panelTop + panelH / 2)
        // 背景图在 OVERLAY(100)，石板必须压在它上面；正文在 CONTENT(102)
        .setDepth(UI_DEPTH.OVERLAY_2 - 0.5);
    }
    this.events.once('shutdown', () => panelBackdrop.dispose());

    // 可滚动视口
    const gutter = 18;                        // 右侧给滚动条留的位置
    const innerPad = isMobile ? 14 : 24;
    const textW = panelW - innerPad * 2 - gutter;
    const viewBottom = panelTop + panelH - (isMobile ? 15 : 17);
    this.viewTop = panelTop + (isMobile ? 15 : 17);
    this.viewHeight = viewBottom - this.viewTop;

    const contentX = panelX + innerPad;
    const content = this.add.container(contentX, this.viewTop).setDepth(UI_DEPTH.CONTENT);
    this.content = content;

    const fontSize = isMobile ? 12 : 13;
    const lineSpacing = isMobile ? 4 : 5;
    const bodyFont = `${fontSize}px ${CINE_FONT}`;

    let cursor = 0;
    for (const block of this.makeBlocks()) {
      if (block.kind === 'section') {
        cursor += cursor === 0 ? 0 : (isMobile ? 15 : 19);
        // 统一大节制式：金竖条 + 专属小纹章 + 暖金宋体标题 + 随文字宽度延伸的细金线
        const danger = block.accent === 'danger';
        const bar = this.add.graphics();
        bar.fillStyle(danger ? 0xc94f3a : CINE_GOLD_HEX, 0.9);
        bar.fillRect(0, cursor + 2, 2.5, 15);
        content.add(bar);
        if (block.icon) {
          const iconImg = guideEntryIcon(this, block.icon, 'gold', 14, cursor + 9.5, 18);
          if (danger) iconImg.setTint(0xc94f3a);
          content.add(iconImg);
        }
        const label = this.add.text(28, cursor, block.title ?? '', {
          fontFamily: CINE_DISPLAY_FONT,
          fontSize: isMobile ? '14px' : '15px',
          color: CINE_BRIGHT_GOLD,
        }).setOrigin(0, 0);
        content.add(label);
        const lineG = this.add.graphics();
        lineG.lineStyle(1, CINE_GOLD_HEX, 0.22);
        lineG.lineBetween(label.x + label.width + 12, cursor + 9.5, textW, cursor + 9.5);
        content.add(lineG);
        cursor += (isMobile ? 26 : 28);
        continue;
      }

      const accent = block.accent ?? 'gold';
      // 玩法与减益条目同一制式：左侧小图标 + 同字号同色标题 + 正文与标题左对齐
      const iconX = 8.5;
      const textX = 23;
      const wrapW = textW - textX;
      if (block.icon) {
        content.add(guideEntryIcon(this, block.icon, accent, iconX, cursor + 8, 16));
      }
      const name = this.add.text(textX, cursor, block.title ?? '', {
        fontFamily: CINE_FONT,
        fontSize: `${fontSize + 1}px`,
        color: CINE_IVORY,
        fontStyle: 'bold',
      }).setOrigin(0, 0);
      content.add(name);

      const bodyText = wrapSmart(block.body ?? '', wrapW, bodyFont);
      const body = this.add.text(textX, cursor + (fontSize + 6), bodyText, {
        fontFamily: CINE_FONT,
        fontSize: `${fontSize}px`,
        color: '#a7a399',
        lineSpacing,
      }).setOrigin(0, 0);
      content.add(body);

      cursor += (fontSize + 6) + body.height + 5;
      if (block.icon === 'five') {
        // 五行相克专属图解：用真实相克顺序画闭环小链，一眼胜过读三行字
        cursor += drawFiveCycleRow(this, content, textX, cursor, wrapW) + 4;
      } else {
        cursor += 11;
      }
    }

    this.contentHeight = cursor + 6;
    this.scrollMax = Math.max(0, this.contentHeight - this.viewHeight);

    // 遮罩：严格对齐可视视口边界（不再上下外扩像素导致框线上露出半行字）
    const maskG = this.make.graphics({ x: 0, y: 0 }, false);
    maskG.fillStyle(0xffffff);
    maskG.fillRect(panelX + 4, this.viewTop, panelW - 14, this.viewHeight);
    this.contentMask = maskG.createGeometryMask();
    content.setMask(this.contentMask);

    // 顶底「同色羽化」遮罩：颜色取自石碑顶部/底部渐变底色，盖住滚动到边缘时的半行切口；
    // 停在首端/末端时自动收起，保证第一行与最后一行完整干净。
    const fadeW = textW + 4;
    const fadeH = 24;
    const topKey = `guide/fade-top/v2/${Math.round(panelW)}x${Math.round(panelH)}`;
    const botKey = `guide/fade-bot/v2/${Math.round(panelW)}x${Math.round(panelH)}`;
    const sampleStoneRGB = (pyWorld: number, pyTexSampleOffset = 0): string => {
      try {
        const stoneImg = panelBackdrop.parts[1] as Phaser.GameObjects.Image;
        const srcImg = stoneImg.texture.getSourceImage() as HTMLCanvasElement;
        const tmp = document.createElement('canvas');
        tmp.width = 64; tmp.height = 2;
        const c2 = tmp.getContext('2d')!;
        const kx = srcImg.width / stoneImg.displayWidth;
        const ky = srcImg.height / stoneImg.displayHeight;
        const leftWorld = stoneImg.x - stoneImg.displayWidth / 2;
        const topWorld = stoneImg.y - stoneImg.displayHeight / 2;
        const sx = (panelX + panelW * 0.25 - leftWorld) * kx;
        const sw = panelW * 0.5 * kx;
        const sy = (pyWorld + pyTexSampleOffset - topWorld) * ky;
        c2.drawImage(srcImg, sx, sy, sw, Math.max(1, 4 * ky), 0, 0, 64, 2);
        const d = c2.getImageData(0, 0, 64, 2).data;
        let r = 0, g = 0, b = 0, n = 0;
        for (let i = 0; i < d.length; i += 4) { r += d[i]; g += d[i + 1]; b += d[i + 2]; n++; }
        return `${Math.round(r / n)},${Math.round(g / n)},${Math.round(b / n)}`;
      } catch {
        return '54,60,66';
      }
    };
    // 顶羽化：取 viewTop 上方 2px 处石碑底色（即紧贴切口的背景色），向下柔和淡出
    const topRgb = sampleStoneRGB(this.viewTop, -3);
    const topTexKey = bakeCanvasTexture(this, topKey, 16, 64, (ctx) => {
      const gr = ctx.createLinearGradient(0, 0, 0, 64);
      gr.addColorStop(0, `rgba(${topRgb},0.97)`);
      gr.addColorStop(0.5, `rgba(${topRgb},0.76)`);
      gr.addColorStop(1, `rgba(${topRgb},0)`);
      ctx.fillStyle = gr;
      ctx.fillRect(0, 0, 16, 64);
    });
    // 底羽化：取 viewBottom 下方 2px 处石碑底色，向上柔和淡出
    const botRgb = sampleStoneRGB(viewBottom, 2);
    const botTexKey = bakeCanvasTexture(this, botKey, 16, 64, (ctx) => {
      const gr = ctx.createLinearGradient(0, 0, 0, 64);
      gr.addColorStop(0, `rgba(${botRgb},0)`);
      gr.addColorStop(0.5, `rgba(${botRgb},0.76)`);
      gr.addColorStop(1, `rgba(${botRgb},0.97)`);
      ctx.fillStyle = gr;
      ctx.fillRect(0, 0, 16, 64);
    });
    // 滚动条与全部输入监听（原代码漏了实例化与 bindInput 调用，导致说明页无法滚动、ESC 无效）
    this.scrollBar = this.add.graphics().setDepth(UI_DEPTH.CONTENT_2);
    this.drawScrollBar(this.panelX + this.panelW - 8, this.viewTop, this.panelW, 18);
    this.bindInput();
    this.fadeTop = this.add.image(contentX - 2, this.viewTop, topTexKey)
      .setOrigin(0, 0).setDisplaySize(fadeW, fadeH).setDepth(UI_DEPTH.CONTENT_2).setAlpha(0);
    this.fadeBottom = this.add.image(contentX - 2, viewBottom - fadeH, botTexKey)
      .setOrigin(0, 0).setDisplaySize(fadeW, fadeH).setDepth(UI_DEPTH.CONTENT_2).setAlpha(this.scrollMax > 0 ? 1 : 0);

    // 底部预留的 44px 条带放返回按钮（与图鉴底部返回按钮同制式；ESC 同样可返回）
    this.drawReturnButton(W / 2, H - 22, 148, 28);
  }

  /** 底部返回按钮：独立高层级绘制与透明热区，不被正文遮罩 / 拖拽吃掉 */
  private drawReturnButton(x: number, y: number, w: number, h: number): void {
    const g = this.add.graphics().setDepth(UI_DEPTH.CONTENT_2);
    const paint = (hover: boolean): void => {
      g.clear();
      paintChamfer(g, x - w / 2, y - h / 2, w, h, {
        cut: 8,
        fill: CINE_INK,
        fillAlpha: hover ? 0.98 : 0.92,
        stroke: hover ? CINE_GOLD_HEX : 0x8f8979,
        strokeAlpha: hover ? 0.9 : 0.45,
        lineWidth: hover ? 1.4 : 1,
      });
      g.fillStyle(hover ? CINE_BRIGHT_GOLD_HEX : CINE_GOLD_HEX, hover ? 1 : 0.75);
      g.fillRect(x - w / 2, y - h / 2 + 7, 2.4, h - 14);
    };
    paint(false);

    const t = this.add.text(x, y, '返回主菜单', {
      fontFamily: CINE_FONT,
      fontSize: '13px',
      color: CINE_IVORY,
      fontStyle: 'bold',
    }).setOrigin(0.5).setDepth(UI_DEPTH.CONTENT_3);

    const hit = this.add.rectangle(x, y, w, h, COLORS.BLACK, 0)
      .setDepth(UI_DEPTH.CONTENT_3 + 1)
      .setInteractive({ useHandCursor: true });
    hit.on('pointerover', () => { paint(true); t.setColor(CINE_BRIGHT_GOLD); });
    hit.on('pointerout', () => { paint(false); t.setColor(CINE_IVORY); });
    hit.on('pointerdown', () => { returnToPreferredMenu(this); });
  }

  /** 顶/底停在边缘时隐藏对应羽化，滚动中途显示以柔化半行切口 */
  private updateEdgeFades(): void {
    if (this.fadeTop) this.fadeTop.setAlpha(this.scrollOffset > 6 ? 1 : 0);
    if (this.fadeBottom) this.fadeBottom.setAlpha(this.scrollOffset < this.scrollMax - 6 ? 1 : 0);
  }

  private drawScrollBar(x: number, top: number, panelW: number, gutter: number): void {
    if (!this.scrollBar) return;
    const g = this.scrollBar;
    g.clear();
    const trackH = this.viewHeight;
    g.fillStyle(0xffffff, 0.06);
    g.fillRect(x, top, 2, trackH);
    const ratio = this.viewHeight / this.contentHeight;
    const thumbH = Math.max(28, trackH * ratio);
    const t = this.scrollMax > 0 ? this.scrollOffset / this.scrollMax : 0;
    const thumbY = top + (trackH - thumbH) * t;
    g.fillStyle(CINE_GOLD_HEX, 0.5);
    g.fillRect(x - 1, thumbY, 4, thumbH);
    void panelW;
    void gutter;
  }

  // ================= 交互 =================

  private bindInput(): void {
    const scrollBy = (delta: number): void => {
      if (this.scrollMax <= 0 || !this.content) return;
      const next = Phaser.Math.Clamp(this.scrollOffset + delta, 0, this.scrollMax);
      if (next === this.scrollOffset) return;
      this.scrollOffset = next;
      this.content.y = this.viewTop - this.scrollOffset;
      this.updateEdgeFades();
      this.drawScrollBar(this.panelX + this.panelW - 8, this.viewTop, this.panelW, 18);
    };

    this.input.on('wheel', (_p: Phaser.Input.Pointer, _o: unknown, _dx: number, dy: number) => {
      scrollBy(dy * 0.55);
    });

    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => {
      if (this.scrollMax <= 0) return;
      // 只接管正文区域：底部返回按钮的点击不能被拖拽吃掉
      if (p.worldY < this.viewTop - 6 || p.worldY > this.viewTop + this.viewHeight + 6) return;
      this.dragging = true;
      this.dragStartY = p.worldY;
      this.dragStartScroll = this.scrollOffset;
    });
    this.input.on('pointermove', (p: Phaser.Input.Pointer) => {
      if (!this.dragging) return;
      // 8px 量化：避免每个像素都改一次容器坐标
      const next = Phaser.Math.Clamp(
        Math.round((this.dragStartScroll - (p.worldY - this.dragStartY)) / 8) * 8,
        0, this.scrollMax,
      );
      if (next !== this.scrollOffset) {
        this.scrollOffset = next;
        if (this.content) this.content.y = this.viewTop - this.scrollOffset;
        this.updateEdgeFades();
        this.drawScrollBar(this.panelX + this.panelW - 8, this.viewTop, this.panelW, 18);
      }
    });
    const endDrag = (): void => {
      if (!this.dragging) return;
      this.dragging = false;
      this.drawScrollBar(this.panelX + this.panelW - 8, this.viewTop, this.panelW, 18);
    };
    this.input.on('pointerup', endDrag);
    this.input.on('pointerupoutside', endDrag);

    this.input.keyboard?.on('keydown-ESC', () => returnToPreferredMenu(this));
    this.input.keyboard?.on('keydown-UP', () => scrollBy(-44));
    this.input.keyboard?.on('keydown-DOWN', () => scrollBy(44));
    this.input.keyboard?.on('keydown-PAGEUP', () => scrollBy(-this.viewHeight * 0.85));
    this.input.keyboard?.on('keydown-PAGEDOWN', () => scrollBy(this.viewHeight * 0.85));
    this.input.keyboard?.on('keydown-HOME', () => scrollBy(-this.contentHeight));
    this.input.keyboard?.on('keydown-END', () => scrollBy(this.contentHeight));
  }

  // ================= 文案 =================

  private makeBlocks(): GuideBlock[] {
    return [
      { kind: 'section', title: '玩  法', icon: 'scroll' },

      {
        kind: 'entry', icon: 'target', title: '目标 · 活下去',
        body: '妖兽会随时间不断变强、变多。撑过一轮又一轮天劫，最后击败终章的神之手，'
          + '中途倒下则留下这一局的战绩。',
      },
      {
        kind: 'entry', icon: 'upgrade', title: '升级与三选一',
        body: '击杀敌人掉落经验灵石，靠近吸附拾取。每次升级从随机的三种奖励中选一个：'
          + '较弱的五行法术、属性强化（生命 / 伤害 / 防御 / 移速 / 回血等）。',
      },
      {
        kind: 'entry', icon: 'five', title: '五行生克',
        body: '金克木、木克土、土克水、水克火、火克金。克制时伤害 ×2，被克时 ×0.5。'
          + '注意：神使对同属性伤害完全免疫，别以为堆高单种法术的等级就稳赢。',
      },
      {
        kind: 'entry', icon: 'evolve', title: '法术叠加与进化',
        body: `同一法术可以多次选择强化，层层叠加数值。${EVOLVE_TEXT}法术品阶（凡品 / 灵品 / 仙品）只代表稀有度，与可叠加上限无关。`,
      },
      {
        kind: 'entry', icon: 'treasure', title: '法宝与业值',
        body: `法宝分凡、人、地、天四品，用不上的法宝可以在法宝栏熔铸成业值：`
          + `凡品 ${MELT_VALUES.mortal}、人品 ${MELT_VALUES.human}、地品 ${MELT_VALUES.earth}、天品 ${MELT_VALUES.heaven}，`
          + '（极少数特殊法宝另有定价）；'
          + '业值能在蓝色和红色坊市换奖励。法宝栏里有「一键熔铸凡品」可以一次清掉背包里的凡品。'
          + '注意：凡品法宝带「易碎」章，会碎裂且不可合成，只作开局过渡，与法术的「凡品」稀有度不是一回事。',
      },
      {
        kind: 'entry', icon: 'shop', title: '坊市',
        body: '场上会定时刷出坊市，屏幕边缘的箭头会指向它。普通坊市卖常规法术，红色坊市卖先天灵宝；'
          + '蓝色坊市则可以使用业力自选升级已有的法术。',
      },
      {
        kind: 'entry', icon: 'tribulation', title: '天劫与末法魔化',
        body: `天劫按金、木、水、火、土轮流降下神使，击败 ${ENVOYS_PER_ROUND} 名后神之手登场。`
          + `神之手陨落之后，世界进入「末法魔化」：敌人受到的所有伤害减少 ${pct(1 - DESOLATION_DAMAGE_MUL)}。`
          + '如果你的数值不够，或许该考虑带上秒杀小怪类法宝。',
      },
      {
        kind: 'entry', icon: 'control', title: '操作',
        body: '移动：WASD / 方向键，手机上是左侧虚拟摇杆。攻击与法术全自动，玩家只需要负责走位。ESC 暂停并查看属性。',
      },

      { kind: 'section', title: '减  益', accent: 'danger', icon: 'curse' },

      {
        kind: 'entry', accent: 'danger', icon: 'tear', title: '撕裂',
        body: `移动时会根据玩家的生命恢复速度造成伤害，每层结算一次忽略护盾的纯粹伤害，`
          + `上限 ${TEAR_DEBUFF.maxStacks} 层，满层时刷新最早到期的一层。`
          + '静止则不受撕裂伤害，移动时伤口会有剧烈喷血特效作为提示。',
      },
      {
        kind: 'entry', accent: 'danger', icon: 'burn', title: '燃烧',
        body: `分层独立结算，最多 ${BURN_DEBUFF.maxStacks} 层。满层时新火焰会替换「剩余总伤害最低」的那一层；`
          + '燃烧伤害无视防御，会被五行减伤和护盾减免。',
      },
      {
        kind: 'entry', accent: 'danger', icon: 'poison', title: '中毒',
        body: '每秒按最大生命的一定比例直接扣血；不同来源的毒比例不同。'
          + '中毒伤害无视防御、五行减伤，且忽略护盾。',
      },
      {
        kind: 'entry', accent: 'danger', icon: 'slow', title: '减速 / 定身',
        body: '同时中多个减速只取最强的一档；定身是减速的极端形态，移速直接归零。',
      },
      {
        kind: 'entry', accent: 'danger', icon: 'stun', title: '眩晕',
        body: '完全失去行动：不能移动、不能攻击、不能施法。',
      },
      {
        kind: 'entry', accent: 'danger', icon: 'rust', title: '锈蚀',
        body: `每层移速 -${pct(RUST_DEBUFF.slowPerStack)}、防御 -${pct(RUST_DEBUFF.defensePerStack)}`
          + `（按当前全部防御来源合计算）、生命恢复 -${pct(RUST_DEBUFF.regenPerStack)}，`
          + `持续 ${RUST_DEBUFF.duration} 秒，上限 ${RUST_DEBUFF.maxStacks} 层。`,
      },
      {
        kind: 'entry', accent: 'danger', icon: 'weak', title: '衰弱',
        body: '受到的伤害 ×1.5。',
      },
      {
        kind: 'entry', accent: 'danger', icon: 'noheal', title: '禁疗',
        body: '期间任何治疗与生命恢复都不生效。',
      },
      {
        kind: 'entry', accent: 'danger', icon: 'wound', title: '重伤',
        body: '目标的回血效率降低 70%。',
      },
    ];
  }
}
