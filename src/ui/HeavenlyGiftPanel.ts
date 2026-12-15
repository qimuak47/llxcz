/**
 * 天意馈赠 —— 开局三选一：从**凡品**法宝里挑一件作为初始法宝。
 *
 * 与境界三选一同一套电影风材质（切角墨板 + 金细线），因为它和「境界突破」「天劫馈赠」
 * 是同一种交互 —— 停住游戏、三选一。三个弹层如果三种长相，玩家会以为是三个系统。
 *
 * 与升级卡唯一的差别是内容话术：这里是**法宝品级**（凡/人/地/天）+ 五行，
 * 不是卡牌稀有度（凡品/灵品/仙品），所以不直接复用三选一的卡片工厂。
 *
 * 面板只负责画与回调，暂停 / 装备 / 销毁都由 GameScene 决定 —— 与 `ShopPanel` 同一口径。
 */
import Phaser from 'phaser';
import { UI_DEPTH } from '../utils/depth';
import { Treasure, GRADE_COLORS, GRADE_NAMES } from '../systems/TreasureSystem';
import { ELEMENT_NAMES, ELEMENT_COLORS } from '../systems/ElementSystem';
import { wrapByChars } from '../utils/format';
import { treasureIconTexture } from '../entities/TreasureArt';
import {
  CINE_BRIGHT_GOLD, CINE_DIM, CINE_FAINT, CINE_GOLD_HEX, CINE_INK, CINE_IVORY, CINE_MUTED,
  CINE_MUTED_HEX, paintChamfer,
} from './CinematicStyle';

export interface HeavenlyGiftConfig {
  /** 视口中心与尺寸（设计像素，取自 GameScene.getCameraCenter） */
  cx: number;
  cy: number;
  w: number;
  h: number;
  choices: Treasure[];
  /** 选中一件法宝。面板不自行销毁，由调用方决定后续流程 */
  onPick: (t: Treasure) => void;
}

/** 卡宽 / 卡高 / 间距：与境界三选一同档，窄屏自动缩 */
function cardMetrics(viewWidth: number): { cardW: number; cardH: number; gap: number } {
  if (viewWidth < 500) return { cardW: Math.min(140, viewWidth * 0.28), cardH: 210, gap: 10 };
  if (viewWidth < 800) return { cardW: 170, cardH: 250, gap: 16 };
  return { cardW: 210, cardH: 280, gap: 28 };
}

/** 品阶色的暗金版：原色在这块墨板上会跳成塑料色，压一档更服帖 */
function mutedGradeColor(grade: keyof typeof GRADE_COLORS): number {
  const c = GRADE_COLORS[grade];
  const r = Math.round(((c >> 16) & 0xff) * 0.82 + 40);
  const g = Math.round(((c >> 8) & 0xff) * 0.82 + 36);
  const b = Math.round((c & 0xff) * 0.78 + 30);
  return (r << 16) | (g << 8) | b;
}

function buildCard(
  scene: Phaser.Scene, x: number, y: number, cardW: number, cardH: number, t: Treasure,
): Phaser.GameObjects.Container {
  const tint = mutedGradeColor(t.grade as keyof typeof GRADE_COLORS);
  const isSmall = cardH < 250;
  const cut = 10;

  const plate = scene.add.graphics();
  let hovered = false;
  const paint = (): void => {
    plate.clear();
    paintChamfer(plate, -cardW / 2, -cardH / 2, cardW, cardH, {
      cut,
      fill: hovered ? 0x131b1e : CINE_INK,
      fillAlpha: hovered ? 0.98 : 0.95,
      stroke: hovered ? CINE_GOLD_HEX : 0x8f8979,
      strokeAlpha: hovered ? 0.85 : 0.32,
      lineWidth: hovered ? 1.5 : 1,
    });
    // 顶部品阶发丝
    plate.fillStyle(tint, hovered ? 0.95 : 0.5);
    plate.fillRect(-cardW / 2 + cut, -cardH / 2 + 1.5, cardW - cut * 2, 1.5);
    // 左侧竖条
    plate.fillStyle(tint, hovered ? 0.9 : 0.28);
    plate.fillRect(-cardW / 2 + 1.5, -cardH / 2 + 14, 1.6, cardH - 28);
  };
  paint();

  const children: Phaser.GameObjects.GameObject[] = [plate];

  // 品阶 + 分隔线（与升级卡同一读法：右上角小字，一条金细线压住）
  const rarityY = -cardH * 0.39;
  const ruleY = -cardH * 0.345;
  const gradeText = scene.add.text(cardW / 2 - 14, rarityY, GRADE_NAMES[t.grade], {
    fontFamily: 'Microsoft YaHei, sans-serif',
    fontSize: isSmall ? '10px' : '11px',
    color: '#' + tint.toString(16).padStart(6, '0'),
  }).setOrigin(1, 0.5);
  children.push(gradeText);

  const rule = scene.add.graphics();
  rule.lineStyle(1, CINE_GOLD_HEX, 0.16);
  rule.lineBetween(-cardW / 2 + 26, ruleY, cardW / 2 - 14, ruleY);
  rule.fillStyle(tint, 0.85);
  rule.fillPoints([
    new Phaser.Geom.Point(-cardW / 2 + 18, ruleY - 2.4),
    new Phaser.Geom.Point(-cardW / 2 + 20.4, ruleY),
    new Phaser.Geom.Point(-cardW / 2 + 18, ruleY + 2.4),
    new Phaser.Geom.Point(-cardW / 2 + 15.6, ruleY),
  ], true);
  children.push(rule);

  // 图标：背后一圈极淡暖光（与升级卡同一手法），不用方形底牌
  const iconSize = isSmall ? cardW * 0.44 : 58;
  const iconY = -cardH * 0.07;
  const halo = scene.add.graphics();
  halo.fillStyle(CINE_GOLD_HEX, 0.04);
  halo.fillCircle(0, iconY, iconSize * 0.72);
  halo.lineStyle(1, CINE_GOLD_HEX, 0.2);
  halo.strokeCircle(0, iconY, iconSize * 0.62);
  children.push(halo);

  children.push(scene.add.image(0, iconY, treasureIconTexture(scene, t.id))
    .setDisplaySize(iconSize, iconSize));

  // 名称 + 五行
  const nameY = cardH * 0.11;
  const nameText = scene.add.text(0, nameY, t.name, {
    fontFamily: 'Microsoft YaHei, sans-serif',
    fontSize: isSmall ? '16px' : '21px',
    color: CINE_IVORY,
    fontStyle: 'bold',
  }).setOrigin(0.5);
  children.push(nameText);

  const elemKey = t.element as Exclude<Treasure['element'], 'none'>;
  const elemLabel = t.element === 'none' ? '通用' : `${ELEMENT_NAMES[elemKey] ?? ''}行`;
  const elemColor = t.element === 'none'
    ? CINE_MUTED
    : '#' + (ELEMENT_COLORS[elemKey] ?? CINE_MUTED_HEX).toString(16).padStart(6, '0');
  children.push(scene.add.text(0, nameY + (isSmall ? 17 : 21), elemLabel, {
    fontFamily: 'Microsoft YaHei, sans-serif',
    fontSize: isSmall ? '10px' : '12px',
    color: elemColor,
  }).setOrigin(0.5).setAlpha(0.85));

  // 描述：按卡内剩余高度截断（同升级卡，避免溢出卡底被硬切）
  const descFont = isSmall ? 10 : 13;
  const lineH = descFont + 2;
  // 字符数按「真实字宽」估：窄卡上雅黑在真机里 10px 一档其实要 11~12px，
  // 估宽了就会溢出卡边（实测 400 宽手机上描述会横穿到隔壁卡）。
  const descChars = Math.max(5, Math.floor((cardW - (isSmall ? 20 : 40)) / (isSmall ? 12 : 14)));
  const descTop = nameY + (isSmall ? 30 : 34);
  // 卡底要留给「点击选取」：原来留 24，3 行描述会正好压到那行字上
  const descBottom = cardH / 2 - 30;
  const maxLines = Math.max(1, Math.floor((descBottom - descTop) / lineH));
  const allLines = wrapByChars(t.desc, descChars).split('\n');
  let body = allLines.slice(0, maxLines).join('\n');
  if (allLines.length > maxLines) body = body.replace(/[，。、；：,.]$/, '') + '…';
  children.push(scene.add.text(0, descTop, body, {
    fontFamily: 'Microsoft YaHei, sans-serif',
    fontSize: `${descFont}px`,
    color: CINE_MUTED,
    align: 'center',
    lineSpacing: 4,
    // 兜底：手算换行只是控制行数与省略号，最终宽度交给 wordWrap 裁，
    // 否则字体回退（无雅黑的机器）时会横穿出卡。
    wordWrap: { width: cardW - (isSmall ? 20 : 34), useAdvancedWrap: true },
  }).setOrigin(0.5, 0));

  children.push(scene.add.text(0, cardH * 0.455, '点击选取', {
    fontFamily: 'Microsoft YaHei, sans-serif',
    fontSize: isSmall ? '10px' : '11px',
    color: CINE_DIM,
  }).setOrigin(0.5));

  const card = scene.add.container(x, y, children);
  card.setSize(cardW, cardH);
  card.setInteractive({ useHandCursor: true });
  card.setData('style', 'cinematic');
  card.on('pointerover', () => {
    hovered = true;
    paint();
    nameText.setColor(CINE_BRIGHT_GOLD);
    scene.tweens.add({ targets: card, scaleX: 1.015, scaleY: 1.015, duration: 120 });
  });
  card.on('pointerout', () => {
    hovered = false;
    paint();
    nameText.setColor(CINE_IVORY);
    scene.tweens.add({ targets: card, scaleX: 1, scaleY: 1, duration: 120 });
  });
  return card;
}

/**
 * 窄屏用的横版行卡：图标在左、名称+五行一行、描述占剩余宽度。
 *
 * 400 宽的手机上三张竖卡只剩 112px，描述一行放不下 8 个字，只能满屏省略号；
 * 改成三条整宽行卡后描述有 200px 可用，读起来才像"介绍"而不是"标签"。
 */
function buildRow(
  scene: Phaser.Scene, x: number, y: number, rowW: number, rowH: number, t: Treasure,
): Phaser.GameObjects.Container {
  const tint = mutedGradeColor(t.grade as keyof typeof GRADE_COLORS);
  const plate = scene.add.graphics();
  let hovered = false;
  const paint = (): void => {
    plate.clear();
    paintChamfer(plate, -rowW / 2, -rowH / 2, rowW, rowH, {
      cut: 9,
      fill: hovered ? 0x131b1e : CINE_INK,
      fillAlpha: hovered ? 0.98 : 0.94,
      stroke: hovered ? CINE_GOLD_HEX : 0x8f8979,
      strokeAlpha: hovered ? 0.8 : 0.28,
      lineWidth: hovered ? 1.5 : 1,
      shadow: false,
    });
    plate.fillStyle(tint, hovered ? 0.95 : 0.7);
    plate.fillRect(-rowW / 2 + 1.4, -rowH / 2 + 8, 1.8, rowH - 16);
  };
  paint();

  const iconX = -rowW / 2 + 38;
  const iconR = Math.min(22, rowH * 0.3);
  const halo = scene.add.graphics();
  halo.fillStyle(CINE_GOLD_HEX, 0.05);
  halo.fillCircle(iconX, 0, iconR + 2);
  halo.lineStyle(1, CINE_GOLD_HEX, 0.22);
  halo.strokeCircle(iconX, 0, iconR + 2);

  const icon = scene.add.image(iconX, 0, treasureIconTexture(scene, t.id))
    .setDisplaySize(iconR * 1.5, iconR * 1.5);

  const textLeft = iconX + iconR + 14;
  const descW = rowW - (textLeft + rowW / 2) - 26;

  const nameText = scene.add.text(textLeft, -12, t.name, {
    fontFamily: 'Microsoft YaHei, sans-serif',
    fontSize: '17px',
    color: CINE_IVORY,
    fontStyle: 'bold',
  }).setOrigin(0, 0.5);

  const elemKey = t.element as Exclude<Treasure['element'], 'none'>;
  const elemLabel = t.element === 'none' ? '通用' : `${ELEMENT_NAMES[elemKey] ?? ''}行`;
  const elemColor = t.element === 'none'
    ? CINE_MUTED
    : '#' + (ELEMENT_COLORS[elemKey] ?? CINE_MUTED_HEX).toString(16).padStart(6, '0');
  const elemText = scene.add.text(nameText.x + nameText.width + 8, -11, elemLabel, {
    fontFamily: 'Microsoft YaHei, sans-serif',
    fontSize: '11px',
    color: elemColor,
  }).setOrigin(0, 0.5).setAlpha(0.9);

  // 行卡只留一行描述：超出的截断并加 …，避免第二行压到行底边
  const descCols = Math.max(8, Math.floor(Math.max(80, descW) / 12));
  const descLine = wrapByChars(t.desc, descCols).split('\n')[0];
  const descBody = descLine.length < t.desc.length ? descLine + '…' : descLine;
  const descText = scene.add.text(textLeft, 10, descBody, {
    fontFamily: 'Microsoft YaHei, sans-serif',
    fontSize: '11px',
    color: CINE_MUTED,
  }).setOrigin(0, 0);

  const chevron = scene.add.text(rowW / 2 - 16, 0, '›', {
    fontFamily: 'Microsoft YaHei, sans-serif',
    fontSize: '22px',
    color: '#' + tint.toString(16).padStart(6, '0'),
    fontStyle: 'bold',
  }).setOrigin(0.5);

  const row = scene.add.container(x, y, [plate, halo, icon, nameText, elemText, descText, chevron]);
  row.setSize(rowW, rowH);
  row.setInteractive({ useHandCursor: true });
  row.setData('style', 'cinematic');
  row.on('pointerover', () => { hovered = true; paint(); nameText.setColor(CINE_BRIGHT_GOLD); });
  row.on('pointerout', () => { hovered = false; paint(); nameText.setColor(CINE_IVORY); });
  return row;
}

/**
 * 画出「天意馈赠」面板。
 * @returns 面板容器（调用方负责 `destroy(true)`）
 */
export function showHeavenlyGift(
  scene: Phaser.Scene, cfg: HeavenlyGiftConfig,
): Phaser.GameObjects.Container {
  const { cx, cy, w, h, choices, onPick } = cfg;
  const { cardW, cardH, gap } = cardMetrics(w);
  // 窄屏走横版行卡：竖卡在 400px 上把描述挤成省略号，三行更易读
  const asRows = w < 500;
  const rowW = Math.min(400, w - 32);
  const rowH = 80;
  const rowGap = 10;

  // 标题组：与境界突破 / 天劫馈赠同一版式（米白大字 + Georgia 注脚 + 金细线 + 暖灰副题）
  const blockH = 100 + (asRows ? rowH * 3 + rowGap * 2 : cardH) + 28;
  const blockTop = cy - blockH / 2;
  const titleY = blockTop + 14;

  const mask = scene.add.rectangle(cx, cy, w, h, 0x020405, 0.82);
  // 拦住穿透：面板打开时点空白处不该让角色往那边走
  mask.setInteractive();

  const title = scene.add.text(cx, titleY, '天意馈赠', {
    fontFamily: 'Microsoft YaHei, sans-serif',
    fontSize: '34px',
    color: CINE_IVORY,
    fontStyle: 'bold',
  }).setOrigin(0.5);

  const caption = scene.add.text(cx, titleY + 34, 'GIFT OF HEAVEN · CHOOSE ONE', {
    fontFamily: 'Georgia, serif',
    fontSize: '10px',
    color: CINE_FAINT,
  }).setOrigin(0.5);

  const rule = scene.add.graphics();
  rule.lineStyle(1, CINE_GOLD_HEX, 0.22);
  rule.lineBetween(cx - 120, titleY + 50, cx + 120, titleY + 50);
  rule.fillStyle(CINE_GOLD_HEX, 0.5);
  rule.fillPoints([
    new Phaser.Geom.Point(cx - 126, titleY + 47.4),
    new Phaser.Geom.Point(cx - 123.4, titleY + 50),
    new Phaser.Geom.Point(cx - 126, titleY + 52.6),
    new Phaser.Geom.Point(cx - 128.6, titleY + 50),
  ], true);

  const subtitle = scene.add.text(cx, titleY + 66, '初入江湖，天意择一器相赠', {
    fontFamily: 'Microsoft YaHei, sans-serif',
    fontSize: '14px',
    color: CINE_MUTED,
  }).setOrigin(0.5);

  const root = scene.add.container(0, 0, [mask, title, caption, rule, subtitle]);
  root.setDepth(UI_DEPTH.OVERLAY);

  choices.forEach((t, i) => {
    const card = asRows
      ? buildRow(scene, cx, blockTop + 100 + rowH / 2 + i * (rowH + rowGap), rowW, rowH, t)
      : buildCard(scene, cx - (cardW * 3 + gap * 2) / 2 + cardW / 2 + i * (cardW + gap),
        blockTop + 100 + cardH / 2, cardW, cardH, t);
    card.on('pointerdown', () => onPick(t));
    root.add(card);
    // 错峰入场：从下轻轻托起，与三选一同一节奏
    const baseY = card.y;
    card.setAlpha(0);
    card.setY(baseY + 14);
    scene.tweens.add({
      targets: card, alpha: 1, y: baseY, duration: 320, delay: 90 * i, ease: 'Cubic.easeOut',
    });
  });

  return root;
}