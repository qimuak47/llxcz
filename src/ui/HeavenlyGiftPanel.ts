/**
 * 天意馈赠 —— 开局三选一：从**凡品**法宝里挑一件作为初始法宝。
 *
 * 为什么单独一个模块而不是复用 `ui/UpgradeCard`：
 * 那张卡是「境界三选一」的视觉语言 —— 角标写的是壁垒 / 灵品 / 仙品这类**卡牌稀有度**，
 * 而法宝的品级是「凡品 / 人品 / 地品 / 天品」，两套话术硬塞进一张卡会互相打脸
 * （凡品法宝被标成「仙品」）。这里只借用同一套版式比例：顶条取品级色、
 * 名称居中、描述折行，保证玩家一眼认出「这也是一张可点的卡」。
 *
 * 面板只负责画与回调，暂停 / 装备 / 销毁都由 GameScene 决定 —— 与 `ShopPanel` 同一口径。
 */
import Phaser from 'phaser';
import { COLORS, COLOR_STR } from '../utils/colors';
import { UI_DEPTH } from '../utils/depth';
import { Treasure, GRADE_COLORS, GRADE_NAMES } from '../systems/TreasureSystem';
import { ELEMENT_NAMES, ELEMENT_COLORS } from '../systems/ElementSystem';
import { wrapByChars } from '../utils/format';
import { treasureIconTexture } from '../entities/TreasureArt';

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
  if (viewWidth < 500) return { cardW: Math.min(140, viewWidth * 0.28), cardH: 200, gap: 10 };
  if (viewWidth < 800) return { cardW: 170, cardH: 240, gap: 16 };
  return { cardW: 210, cardH: 260, gap: 28 };
}

function buildCard(
  scene: Phaser.Scene, x: number, y: number, cardW: number, cardH: number, t: Treasure,
): Phaser.GameObjects.Container {
  const gradeColor = GRADE_COLORS[t.grade];
  const colorHex = '#' + gradeColor.toString(16).padStart(6, '0');
  const isSmall = cardH < 240;

  const bg = scene.add.rectangle(0, 0, cardW, cardH, COLORS.CARD_BG, 0.96)
    .setStrokeStyle(3, gradeColor, 1);
  // 顶条：品级色，与界内其它卡片同一套「先看顶条再看字」的读法
  const top = scene.add.rectangle(0, -cardH / 2 + 4, cardW - 6, 6, gradeColor, 1);

  const gradeText = scene.add.text(0, -cardH / 2 + (isSmall ? 16 : 22), `[ ${GRADE_NAMES[t.grade]} ]`, {
    fontFamily: 'Microsoft YaHei, sans-serif',
    fontSize: isSmall ? '11px' : '13px',
    color: colorHex,
  }).setOrigin(0.5);

  // 专属图标：卡面唯一的图形元素，玩家靠它记「这件东西长什么样」。
  // 图标坐在一块压暗的小方牌上 —— 卡片底色是深蓝，图标自己的品阶底晕在里面看不见，
  // 没有这块底板时灰色凡品图标会直接融进背景。
  const iconSize = isSmall ? 42 : 56;
  const iconY = -cardH * 0.27;
  const plateH = iconSize + 8;
  const plate = scene.add.rectangle(0, iconY, iconSize + 10, plateH, COLORS.BLACK, 0.28)
    .setStrokeStyle(1, gradeColor, 0.4);
  const icon = scene.add.image(0, iconY, treasureIconTexture(scene, t.id))
    .setDisplaySize(iconSize, iconSize);

  const nameText = scene.add.text(0, -cardH * 0.125, t.name, {
    fontFamily: 'Microsoft YaHei, sans-serif',
    fontSize: isSmall ? '17px' : '21px',
    color: COLOR_STR.WHITE,
    fontStyle: 'bold',
  }).setOrigin(0.5);

  // 五行标签：法宝的 element 是「加成对象」，'none' 表示通用件
  const elemLabel = t.element === 'none' ? '通用' : ELEMENT_NAMES[t.element] + '行';
  const elemColor = t.element === 'none' ? COLOR_STR.DIM : undefined;
  const elemText = scene.add.text(0, -cardH * 0.125 + (isSmall ? 19 : 23), elemLabel, {
    fontFamily: 'Microsoft YaHei, sans-serif',
    fontSize: isSmall ? '11px' : '13px',
    color: elemColor ?? '#' + ELEMENT_COLORS[t.element as Exclude<typeof t.element, 'none'>]
      .toString(16).padStart(6, '0'),
  }).setOrigin(0.5);

  const descCharsPerLine = isSmall
    ? Math.max(6, Math.floor((cardW - 14) / 11))
    : Math.max(6, Math.floor((cardW - 26) / 15));
  const descText = scene.add.text(0, cardH * 0.20, wrapByChars(t.desc, descCharsPerLine), {
    fontFamily: 'Microsoft YaHei, sans-serif',
    fontSize: isSmall ? '11px' : '14px',
    color: COLOR_STR.CYAN,
    align: 'center',
    lineSpacing: 3,
  }).setOrigin(0.5);

  const hint = scene.add.text(0, cardH / 2 - (isSmall ? 15 : 20), '点击选取', {
    fontFamily: 'Microsoft YaHei, sans-serif',
    fontSize: isSmall ? '10px' : '12px',
    color: COLOR_STR.DIM,
  }).setOrigin(0.5);

  const card = scene.add.container(x, y, [bg, top, gradeText, plate, icon, nameText, elemText, descText, hint]);
  card.setSize(cardW, cardH);
  card.setInteractive({ useHandCursor: true });
  card.on('pointerover', () => card.setScale(1.04));
  card.on('pointerout', () => card.setScale(1));
  return card;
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

  const blockH = 36 + 44 + cardH + 40;
  const blockTop = cy - blockH / 2;

  const mask = scene.add.rectangle(cx, cy, w, h, COLORS.BLACK, 0.72);
  // 拦住穿透：面板打开时点空白处不该让角色往那边走
  mask.setInteractive();

  const title = scene.add.text(cx, blockTop + 18, '天意馈赠', {
    fontFamily: 'Microsoft YaHei, sans-serif',
    fontSize: '36px',
    color: COLOR_STR.GOLD,
    fontStyle: 'bold',
    stroke: '#000',
    strokeThickness: 4,
  }).setOrigin(0.5);

  const subtitle = scene.add.text(cx, blockTop + 62, '初入江湖，天意择一器相赠', {
    fontFamily: 'Microsoft YaHei, sans-serif',
    fontSize: '16px',
    color: COLOR_STR.DIM,
  }).setOrigin(0.5);

  const totalW = cardW * 3 + gap * 2;
  const startX = cx - totalW / 2 + cardW / 2;
  const cardY = blockTop + 110 + cardH / 2;

  const root = scene.add.container(0, 0, [mask, title, subtitle]);
  root.setDepth(UI_DEPTH.OVERLAY);

  choices.forEach((t, i) => {
    const card = buildCard(scene, startX + i * (cardW + gap), cardY, cardW, cardH, t);
    card.on('pointerdown', () => onPick(t));
    root.add(card);
    // 错峰入场：三张依次浮起，比一次性出现更容易被注意到
    card.setAlpha(0);
    scene.tweens.add({ targets: card, alpha: 1, y: card.y - 10, duration: 220, delay: 60 * i });
  });

  return root;
}
