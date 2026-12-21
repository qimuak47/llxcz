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
  CINE_IVORY, CINE_MUTED, CINE_GOLD, CINE_BRIGHT_GOLD,
  CINE_INK, CINE_GOLD_HEX,
  bakeCinematicBackdrop, paintChamfer,
} from '../ui/CinematicStyle';
import { UI_DEPTH } from '../utils/depth';
import { COLORS } from '../utils/colors';
import { createStelePanelBackdrop } from '../ui/StelePanel';
import { TEAR_DEBUFF, BURN_DEBUFF, RUST_DEBUFF } from '../systems/DebuffSystem';
import { LEVEL_RATIO_BASE, LEVEL_RATIO_PER_LEVEL, LEVEL_RATIO_START } from '../systems/LevelScaling';
import { DESOLATION_DAMAGE_MUL } from '../systems/DefenseSystem';
import { MELT_VALUES } from '../systems/SpiritTreasureSystem';
import { ENVOYS_PER_ROUND } from '../systems/EnemyStats';

/** 进化倍率（与 UpgradeSystem.applyUpgrade 里的 stacks === 5 分支同步） */
const EVOLVE_TEXT = '第 5 层进化：数值大幅上升，并且解锁新的专属机制。';

interface GuideBlock {
  kind: 'section' | 'entry';
  title?: string;
  body?: string;
  /** 减益条目用暗红竖条，玩法条目用金竖条 */
  accent?: 'gold' | 'danger';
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
  private backdrop: Phaser.GameObjects.Image | null = null;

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
    this.backdrop = this.add.image(W / 2, H / 2, key)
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
    this.viewTop = panelTop + (isMobile ? 12 : 16);
    this.viewHeight = panelH - (isMobile ? 22 : 30);

    const contentX = panelX + innerPad;
    const content = this.add.container(contentX, this.viewTop).setDepth(UI_DEPTH.CONTENT);
    this.content = content;

    const fontSize = isMobile ? 12 : 13;
    const lineSpacing = isMobile ? 4 : 5;
    const bodyFont = `${fontSize}px ${CINE_FONT}`;

    let cursor = 0;
    for (const block of this.makeBlocks()) {
      if (block.kind === 'section') {
        cursor += cursor === 0 ? 0 : (isMobile ? 16 : 20);
        // 竖条 + 标题 + 右侧细线
        const bar = this.add.graphics();
        bar.fillStyle(CINE_GOLD_HEX, 0.85);
        bar.fillRect(0, cursor + 2, 2, 13);
        bar.lineStyle(1, CINE_GOLD_HEX, 0.22);
        bar.lineBetween(74, cursor + 8, textW, cursor + 8);
        content.add(bar);
        const label = this.add.text(9, cursor, block.title ?? '', {
          fontFamily: CINE_DISPLAY_FONT,
          fontSize: isMobile ? '14px' : '15px',
          color: CINE_BRIGHT_GOLD,
        }).setOrigin(0, 0);
        content.add(label);
        cursor += (isMobile ? 24 : 26);
        continue;
      }

      const danger = block.accent === 'danger';
      if (danger) {
        const bar = this.add.graphics();
        bar.fillStyle(0xc62828, 0.75);
        bar.fillRect(0, cursor + 3, 2, 11);
        content.add(bar);
      }
      const name = this.add.text(danger ? 9 : 0, cursor, block.title ?? '', {
        fontFamily: CINE_FONT,
        fontSize: `${fontSize + 1}px`,
        color: danger ? '#e57373' : CINE_IVORY,
      }).setOrigin(0, 0);
      content.add(name);

      const bodyText = wrapSmart(block.body ?? '', textW, bodyFont);
      const body = this.add.text(danger ? 9 : 0, cursor + (fontSize + 6), bodyText, {
        fontFamily: CINE_FONT,
        fontSize: `${fontSize}px`,
        color: CINE_MUTED,
        lineSpacing,
      }).setOrigin(0, 0);
      content.add(body);

      cursor += (fontSize + 6) + body.height + (danger ? 15 : 17);
    }

    this.contentHeight = cursor + 8;

    // 遮罩：只显示面板内的部分
    const maskG = this.make.graphics({ x: 0, y: 0 }, false);
    maskG.fillStyle(0xffffff);
    maskG.fillRect(panelX + 2, this.viewTop - 2, panelW - 4, this.viewHeight + 4);
    this.contentMask = maskG.createGeometryMask();
    content.setMask(this.contentMask);

    // 滚动条（内容超出时才有）
    this.scrollMax = Math.max(0, this.contentHeight - this.viewHeight);
    if (this.scrollMax > 0) {
      this.scrollBar = this.add.graphics().setDepth(UI_DEPTH.CONTENT);
      this.drawScrollBar(panelX + panelW - 8, this.viewTop, panelW, gutter);
    }

    // ---- 底部：返回 + 操作提示 ----
    this.createBackButton(W / 2, H - 22, isMobile);
    this.add.text(W - 14, H - 22, this.scrollMax > 0 ? '拖动 / 滚轮浏览' : 'ESC 返回', {
      fontFamily: CINE_FONT,
      fontSize: '9px',
      color: CINE_MUTED,
    }).setOrigin(1, 0.5).setAlpha(0.7).setDepth(UI_DEPTH.CONTENT);

    this.bindInput();

    // 首次进入时把位置拉回顶部（restart 时字段会保留旧值）
    this.scrollOffset = Phaser.Math.Clamp(this.scrollOffset, 0, this.scrollMax);
    content.y = this.viewTop - this.scrollOffset;
  }

  private createBackButton(x: number, y: number, isMobile: boolean): void {
    const w = isMobile ? 96 : 108;
    const h = 28;
    const c = this.add.container(x, y).setDepth(UI_DEPTH.CONTENT);
    const g = this.add.graphics();
    paintChamfer(g, -w / 2, -h / 2, w, h, {
      cut: 7,
      fill: CINE_INK,
      fillAlpha: 0.85,
      stroke: CINE_GOLD_HEX,
      strokeAlpha: 0.4,
      lineWidth: 1,
    });
    c.add(g);
    const label = this.add.text(0, 0, '返  回', {
      fontFamily: CINE_FONT,
      fontSize: '12px',
      color: CINE_IVORY,
    }).setOrigin(0.5);
    c.add(label);
    const hit = this.add.zone(0, 0, w, h).setOrigin(0.5).setInteractive({ useHandCursor: true });
    c.add(hit);
    hit.on('pointerover', () => label.setColor(CINE_BRIGHT_GOLD));
    hit.on('pointerout', () => label.setColor(CINE_IVORY));
    hit.on('pointerdown', () => returnToPreferredMenu(this));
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
      { kind: 'section', title: '玩  法' },

      {
        kind: 'entry', title: '目标 · 活下去',
        body: '妖兽会随时间不断变强、变多。撑过一轮又一轮天劫，最后击败终章的神之手，'
          + '中途倒下则留下这一局的战绩。',
      },
      {
        kind: 'entry', title: '升级与三选一',
        body: '击杀敌人掉落经验灵石，靠近吸附拾取。每次升级从随机的三种奖励中选一个：'
          + '较弱的五行法术、属性强化（生命 / 伤害 / 防御 / 移速 / 回血等）。',
      },
      {
        kind: 'entry', title: '五行生克',
        body: '金克木、木克土、土克水、水克火、火克金。克制时伤害 ×2，被克时 ×0.5。'
          + '注意：神使对同属性伤害完全免疫，别以为堆高单种法术的等级就稳赢。',
      },
      {
        kind: 'entry', title: '法术叠加与进化',
        body: `同一法术可以多次选择强化，层层叠加数值。${EVOLVE_TEXT}`,
      },
      {
        kind: 'entry', title: '法宝与业值',
        body: `法宝分凡、人、地、天四品，用不上的法宝可以在法宝栏熔铸成业值：`
          + `凡品 ${MELT_VALUES.mortal}、人品 ${MELT_VALUES.human}、地品 ${MELT_VALUES.earth}、天品 ${MELT_VALUES.heaven}，`
          + '（极少数特殊法宝另有定价）；'
          + '业值能在蓝色和红色坊市换奖励。法宝栏里有「一键熔铸凡品」可以一次清掉背包里的凡品。',
      },
      {
        kind: 'entry', title: '坊市',
        body: '场上会定时刷出坊市，屏幕边缘的箭头会指向它。普通坊市卖常规法术，红色坊市卖先天灵宝；'
          + '蓝色坊市则可以使用业力自选升级已有的法术。',
      },
      {
        kind: 'entry', title: '天劫与末法魔化',
        body: `天劫按金、木、水、火、土轮流降下神使，击败 ${ENVOYS_PER_ROUND} 名后神之手登场。`
          + `神之手陨落之后，世界进入「末法魔化」：敌人受到的所有伤害减少 ${pct(1 - DESOLATION_DAMAGE_MUL)}。`
          + '如果你的数值不够，或许该考虑带上秒杀小怪类法宝。',
      },
      {
        kind: 'entry', title: '操作',
        body: '移动：WASD / 方向键，手机上是左侧虚拟摇杆。攻击与法术全自动，玩家只需要负责走位。ESC 暂停并查看属性。',
      },

      { kind: 'section', title: '减  益' },

      {
        kind: 'entry', accent: 'danger', title: '撕裂',
        body: `移动时会根据玩家的生命恢复速度造成伤害，每层结算一次忽略护盾的纯粹伤害，`
          + `上限 ${TEAR_DEBUFF.maxStacks} 层，满层时刷新最早到期的一层。`
          + '静止则不受撕裂伤害，移动时伤口会有剧烈喷血特效作为提示。',
      },
      {
        kind: 'entry', accent: 'danger', title: '燃烧',
        body: `分层独立结算，最多 ${BURN_DEBUFF.maxStacks} 层。满层时新火焰会替换「剩余总伤害最低」的那一层；`
          + '燃烧伤害无视防御，会被五行减伤和护盾减免。',
      },
      {
        kind: 'entry', accent: 'danger', title: '中毒',
        body: '每秒按最大生命的一定比例直接扣血；不同来源的毒比例不同。'
          + '中毒伤害无视防御、五行减伤，且忽略护盾。',
      },
      {
        kind: 'entry', accent: 'danger', title: '减速 / 定身',
        body: '同时中多个减速只取最强的一档；定身是减速的极端形态，移速直接归零。',
      },
      {
        kind: 'entry', accent: 'danger', title: '眩晕',
        body: '完全失去行动：不能移动、不能攻击、不能施法。',
      },
      {
        kind: 'entry', accent: 'danger', title: '锈蚀',
        body: `每层移速 -${pct(RUST_DEBUFF.slowPerStack)}、防御 -${pct(RUST_DEBUFF.defensePerStack)}`
          + `（按当前全部防御来源合计算）、生命恢复 -${pct(RUST_DEBUFF.regenPerStack)}，`
          + `持续 ${RUST_DEBUFF.duration} 秒，上限 ${RUST_DEBUFF.maxStacks} 层。`,
      },
      {
        kind: 'entry', accent: 'danger', title: '衰弱',
        body: '受到的伤害 ×1.5。',
      },
      {
        kind: 'entry', accent: 'danger', title: '禁疗',
        body: '期间任何治疗与生命恢复都不生效。',
      },
      {
        kind: 'entry', accent: 'danger', title: '重伤',
        body: '目标的回血效率降低 70%。',
      },
    ];
  }
}
