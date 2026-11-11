/**
 * 三选一 / 坊市商品卡
 *
 * 背景：这套卡片原先写在 GameScene 里（`createUpgradeCard`），只有「竖版大卡」一种形态。
 * 坊市在手机竖屏下三张竖卡并排只剩 117px 宽，名称要换行、描述只剩两三个字；
 * 而卡片又同时被「境界突破」「天劫赏赐」「坊市」「刷新商品」四处复用，
 * 每加一种形态就得在场景里再抄一遍。
 *
 * 这里把卡片收口成一个模块，提供两种形态：
 *   - `createUpgradeCard`：竖版卡（桌面 / 横屏的三选一与坊市）
 *   - `createUpgradeRow` ：横版行卡（竖屏坊市，图标在左、名称与描述在右）
 * 两者共用同一套稀有度配色、图标库与入场节奏，保证同一件商品换形态后仍是同一个视觉语言。
 */
import Phaser from 'phaser';
import { COLORS, COLOR_STR } from '../utils/colors';
import { UI_DEPTH } from '../utils/depth';
import { Upgrade } from '../systems/UpgradeSystem';
import { upgradeIcon } from './UpgradeIcon';
import { wrapByChars } from '../utils/format';

/** 稀有度主题色 / 标签，卡片与行卡共用 */
export function rarityColor(upg: Upgrade): number {
  return upg.rarity === 'common' ? COLORS.ENEMY_WOLF
    : upg.rarity === 'rare' ? COLORS.PLAYER : COLORS.TEXT_GOLD;
}

export function rarityLabel(upg: Upgrade): string {
  return upg.rarity === 'common' ? '凡品' : upg.rarity === 'rare' ? '灵品' : '仙品';
}

export interface UpgradeCardConfig {
  x: number;
  y: number;
  w: number;
  h: number;
  upg: Upgrade;
  /** 已修习次数（>0 时卡底显示） */
  taken?: number;
  /** 错峰入场序号 */
  index?: number;
  depth?: number;
}

/** 竖版卡：图标居中、名称居中、描述在下方 */
export function createUpgradeCard(
  scene: Phaser.Scene, cfg: UpgradeCardConfig,
): Phaser.GameObjects.Container {
  const { x, y, w, h, upg } = cfg;
  const taken = cfg.taken ?? 0;
  const index = cfg.index ?? 0;
  const color = rarityColor(upg);

  // 仙品：外圈金色呼吸描边（垫在卡片主体之下，只做 alpha 往返）
  let glow: Phaser.GameObjects.Graphics | undefined;
  if (upg.rarity === 'epic') {
    glow = scene.add.graphics();
    glow.lineStyle(3, COLORS.TEXT_GOLD, 0.5);
    glow.strokeRoundedRect(-w / 2 - 5, -h / 2 - 5, w + 10, h + 10, 12);
    glow.fillStyle(COLORS.TEXT_GOLD, 0.05);
    glow.fillRoundedRect(-w / 2 - 5, -h / 2 - 5, w + 10, h + 10, 12);
    glow.setAlpha(0.35);
  }

  const bg = scene.add.rectangle(0, 0, w, h, COLORS.CARD_BG, 0.95)
    .setStrokeStyle(3, color, 1);

  // 顶部色条
  const top = scene.add.rectangle(0, -h / 2 + 4, w - 6, 6, color, 1);

  // 稀有度角标（灵品 / 仙品在四角加短饰线，不再只靠顶条区分）
  let corners: Phaser.GameObjects.Graphics | undefined;
  if (upg.rarity !== 'common') {
    corners = scene.add.graphics();
    corners.lineStyle(2.4, color, upg.rarity === 'epic' ? 0.95 : 0.7);
    const cl = upg.rarity === 'epic' ? 18 : 13;
    const hw = w / 2 - 5;
    const hh = h / 2 - 5;
    for (const [px, py, sx, sy] of [
      [-hw, -hh, 1, 1], [hw, -hh, -1, 1], [-hw, hh, 1, -1], [hw, hh, -1, -1],
    ] as number[][]) {
      corners.beginPath();
      corners.moveTo(px, py + cl * sy);
      corners.lineTo(px, py);
      corners.lineTo(px + cl * sx, py);
      corners.strokePath();
    }
  }

  // 根据卡片高度动态计算文字位置（避免重叠）
  const isSmall = h < 250;
  const fontSize = isSmall ? '11px' : '13px';
  const nameFontSize = isSmall ? '16px' : '22px';
  const descFontSize = isSmall ? '11px' : '15px';

  const rarityY = -h / 2 + (isSmall ? 18 : 24);
  // 图标/名称/描述三件套：小卡按高度取比例，大卡在「稀有度」与「已修习」之间整体居中。
  // 旧版大卡写死 -40 / 20 / 60，300 高的卡下面会空出近 90px，看着像没排满。
  let iconY: number;
  let nameY: number;
  let descY: number;
  if (isSmall) {
    iconY = -h * 0.22;
    nameY = h * 0.02;
    descY = h * 0.18;
  } else {
    const bodyTop = rarityY + 26;
    const bodyBottom = h / 2 - (taken > 0 ? 36 : 16);
    const mid = (bodyTop + bodyBottom) / 2;
    iconY = mid - 38;
    nameY = mid + 18;
    descY = mid + 58;
  }
  const stackY = h / 2 - (isSmall ? 16 : 24);

  const rarityText = scene.add.text(0, rarityY, `[ ${rarityLabel(upg)} ]`, {
    fontFamily: 'Microsoft YaHei, sans-serif',
    fontSize,
    color: '#' + color.toString(16).padStart(6, '0'),
  }).setOrigin(0.5);

  // 图标：烘焙纹理（与商店行共用同一张图）
  const iconRef = upgradeIcon(scene, upg);
  const iconSize = isSmall ? w * 0.5 : 56;
  const iconImg = scene.add.image(0, iconY, iconRef.tex).setDisplaySize(iconSize, iconSize);
  if (iconRef.tint !== undefined) iconImg.setTint(iconRef.tint);

  const nameText = scene.add.text(0, nameY, upg.name, {
    fontFamily: 'Microsoft YaHei, sans-serif',
    fontSize: nameFontSize,
    color: COLOR_STR.WHITE,
    fontStyle: 'bold',
  }).setOrigin(0.5);

  // 描述按卡宽折行：字号≈汉字宽度，非汉字按半宽计（6 字固定换行会把「+25%」拆成两行）
  // 小卡（竖屏 117px 宽）留边要更小，否则「磁场领域范围 +35%」会只剩一个 % 掉到第二行
  const descCharsPerLine = isSmall
    ? Math.max(6, Math.floor((w - 14) / 11))
    : Math.max(6, Math.floor((w - 26) / 15));
  const descText = scene.add.text(0, descY, wrapByChars(upg.desc, descCharsPerLine), {
    fontFamily: 'Microsoft YaHei, sans-serif',
    fontSize: descFontSize,
    color: COLOR_STR.CYAN,
    align: 'center',
  }).setOrigin(0.5);

  const stackText = taken > 0 ? scene.add.text(0, stackY, `已修习 ${taken} 次`, {
    fontFamily: 'Microsoft YaHei, sans-serif',
    fontSize: isSmall ? '10px' : '12px',
    color: COLOR_STR.DIM,
  }).setOrigin(0.5) : null;

  const children: Phaser.GameObjects.GameObject[] = [];
  if (glow) children.push(glow);
  children.push(bg, top);
  if (corners) children.push(corners);
  children.push(rarityText, iconImg, nameText, descText);
  if (stackText) children.push(stackText);

  const c = scene.add.container(x, y, children);
  c.setDepth(cfg.depth ?? UI_DEPTH.OVERLAY_2);
  c.setSize(w, h);
  c.setInteractive({ useHandCursor: true });

  // 仙品呼吸：整圈亮度往返 + 图标极缓浮动
  if (glow) {
    scene.tweens.add({
      targets: glow,
      alpha: 0.95,
      duration: 1200,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut',
    });
  }

  // 入场：错峰弹入（三张卡依次出现，避免硬切）
  c.setAlpha(0);
  c.setScale(0.82);
  const enter = scene.tweens.add({
    targets: c,
    alpha: 1,
    scale: 1,
    duration: 260,
    delay: index * 110,
    ease: 'Back.easeOut',
  });
  c.setData('enterTween', enter);

  // hover
  c.on('pointerover', () => {
    (c.getData('enterTween') as Phaser.Tweens.Tween | undefined)?.stop();
    c.setAlpha(1);
    bg.setFillStyle(COLORS.CARD_HOVER, 0.95);
    c.setScale(1.05);
  });
  c.on('pointerout', () => {
    bg.setFillStyle(COLORS.CARD_BG, 0.95);
    c.setScale(1);
  });

  return c;
}

export interface UpgradeRowConfig {
  x: number;
  y: number;
  w: number;
  h: number;
  upg: Upgrade;
  taken?: number;
  index?: number;
  depth?: number;
}

/**
 * 横版行卡（竖屏坊市用）。
 *
 * 三张竖卡在 420px 宽的手机上每张只剩 117px：图标 58px、名称要折行、描述挤出卡外。
 * 换成「图标在左、文字在右」的行卡后，宽度全部用来放文字，一屏三行也比三列更好点。
 */
export function createUpgradeRow(
  scene: Phaser.Scene, cfg: UpgradeRowConfig,
): Phaser.GameObjects.Container {
  const { x, y, w, h, upg } = cfg;
  const taken = cfg.taken ?? 0;
  const index = cfg.index ?? 0;
  const color = rarityColor(upg);
  const r = 10;

  const plate = scene.add.graphics();
  let hovered = false;
  const paint = (): void => {
    plate.clear();
    // 投影
    plate.fillStyle(COLORS.BLACK, 0.35);
    plate.fillRoundedRect(-w / 2, -h / 2 + 3, w, h, r);
    // 主体
    plate.fillStyle(hovered ? COLORS.CARD_HOVER : COLORS.CARD_BG, hovered ? 0.9 : 0.94);
    plate.fillRoundedRect(-w / 2, -h / 2, w, h, r);
    // 顶部薄高光
    plate.fillStyle(COLORS.WHITE, 0.05);
    plate.fillRoundedRect(-w / 2, -h / 2, w, h * 0.46, r);
    // 左端品阶色条
    plate.fillStyle(color, 0.95);
    plate.fillRoundedRect(-w / 2 + 1, -h / 2 + 6, 4, h - 12, 2);
    // 描边
    plate.lineStyle(hovered ? 2 : 1.4, color, hovered ? 1 : 0.6);
    plate.strokeRoundedRect(-w / 2, -h / 2, w, h, r);
  };
  paint();

  // 图标底座（圆形，像柜台上的托盘）
  const iconX = -w / 2 + 42;
  const iconR = Math.min(24, h * 0.3);
  const plateIco = scene.add.graphics();
  plateIco.fillStyle(COLORS.BLACK, 0.4);
  plateIco.fillCircle(iconX, 0, iconR + 3);
  plateIco.fillStyle(color, 0.14);
  plateIco.fillCircle(iconX, 0, iconR + 1);
  plateIco.lineStyle(1.6, color, 0.6);
  plateIco.strokeCircle(iconX, 0, iconR + 1);

  const iconRef = upgradeIcon(scene, upg);
  const iconImg = scene.add.image(iconX, 0, iconRef.tex).setDisplaySize(iconR * 1.55, iconR * 1.55);
  if (iconRef.tint !== undefined) iconImg.setTint(iconRef.tint);

  const textLeft = iconX + iconR + 14;

  // 描述两行封顶：行卡高度有限，多出来的用 ⋯ 收尾
  const descCols = Math.max(10, Math.floor((w - (textLeft + w / 2) - 26) / 12));
  const lines = wrapByChars(upg.desc, descCols).split('\n');
  const descBody = lines.slice(0, 2).join('\n') + (lines.length > 2 ? '…' : '');
  const descLines = Math.min(2, lines.length);

  // 文字块整体垂直居中（行高在 84~100 之间浮动，写死偏移会让下方留一大块空）
  const blockH = 18 + 4 + descLines * 15;
  const blockTop = -blockH / 2;

  const nameText = scene.add.text(textLeft, blockTop + 9, upg.name, {
    fontFamily: 'Microsoft YaHei, sans-serif',
    fontSize: '16px',
    color: COLOR_STR.WHITE,
    fontStyle: 'bold',
  }).setOrigin(0, 0.5);

  const rareText = scene.add.text(nameText.x + nameText.width + 8, blockTop + 10, rarityLabel(upg), {
    fontFamily: 'Microsoft YaHei, sans-serif',
    fontSize: '10px',
    color: '#' + color.toString(16).padStart(6, '0'),
  }).setOrigin(0, 0.5);

  const descText = scene.add.text(textLeft, blockTop + 22, descBody, {
    fontFamily: 'Microsoft YaHei, sans-serif',
    fontSize: '12px',
    color: '#90a4ae',
    lineSpacing: 3,
  }).setOrigin(0, 0);

  // 右端：已修习次数 + 指示箭头
  const stackText = taken > 0 ? scene.add.text(w / 2 - 30, h / 2 - 15, `已修习 ${taken}`, {
    fontFamily: 'Microsoft YaHei, sans-serif',
    fontSize: '10px',
    color: COLOR_STR.DIM,
  }).setOrigin(1, 0.5) : null;

  const chevron = scene.add.text(w / 2 - 16, 0, '›', {
    fontFamily: 'Microsoft YaHei, sans-serif',
    fontSize: '24px',
    color: '#' + color.toString(16).padStart(6, '0'),
    fontStyle: 'bold',
  }).setOrigin(0.5);

  const children: Phaser.GameObjects.GameObject[] = [plate, plateIco, iconImg, nameText, rareText, descText, chevron];
  if (stackText) children.push(stackText);

  const c = scene.add.container(x, y, children);
  c.setDepth(cfg.depth ?? UI_DEPTH.OVERLAY_2);
  c.setSize(w, h);
  c.setInteractive({ useHandCursor: true });

  c.setAlpha(0);
  c.setX(x + 26);
  const enter = scene.tweens.add({
    targets: c,
    alpha: 1,
    x,
    duration: 240,
    delay: index * 90,
    ease: 'Cubic.easeOut',
  });
  c.setData('enterTween', enter);

  c.on('pointerover', () => {
    (c.getData('enterTween') as Phaser.Tweens.Tween | undefined)?.stop();
    c.setAlpha(1);
    hovered = true;
    paint();
    chevron.setX(w / 2 - 12);
  });
  c.on('pointerout', () => {
    hovered = false;
    paint();
    chevron.setX(w / 2 - 16);
  });

  return c;
}

/**
 * 选中反馈：先播 200ms 放大 + 白光扫过，再结算。
 * 直接硬切会让"点了没反应"的错觉出现（尤其连点无效时），加一段短反馈能明确确认输入。
 */
export function confirmUpgradeCard(
  scene: Phaser.Scene, card: Phaser.GameObjects.Container, onConfirm: () => void,
): void {
  if (card.getData('confirming')) return;
  card.setData('confirming', true);
  card.disableInteractive();

  const w = card.width || 200;
  const h = card.height || 260;

  const flash = scene.add.rectangle(0, 0, w, h, COLORS.WHITE, 0).setOrigin(0.5);
  const bar = scene.add.rectangle(0, 0, w * 0.9, 5, COLORS.WHITE, 0.95)
    .setOrigin(0.5).setScale(0.12, 1);
  card.add([flash, bar]);

  scene.tweens.add({ targets: card, scale: 1.08, duration: 150, ease: 'Cubic.easeOut' });
  scene.tweens.add({ targets: flash, alpha: 0.72, duration: 95, yoyo: true, ease: 'Quad.easeOut' });
  scene.tweens.add({
    targets: bar, scaleX: 1.15, alpha: 0, duration: 220, ease: 'Quad.easeOut',
  });

  scene.time.delayedCall(200, onConfirm);
}
