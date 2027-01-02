/**
 * 玄墨金漆获取提示横幅（v1.2.39 · 条目 4）。
 *
 * 替换原先直接飘在战场上的无底板描边字：
 *   获得【凡品法宝】 → 切角墨漆牌 + 金边 + 品阶色眉题 + 宋体名号 + 无衬线说明
 * 与 HUD 名牌 / 坊市货牌 / 碑铭弹窗同一套材质量，屏中心固定，不随镜头移动。
 */
import Phaser from 'phaser';
import { UI_DEPTH } from '../utils/depth';
import { wrapByChars } from '../utils/format';
import { viewW, viewH } from '../utils/render';
import { getSafeViewport } from '../utils/safeArea';
import { Element } from '../systems/ElementSystem';
import { emblemTexture } from '../entities/ElementEmblem';
import {
  FONT_SANS, FONT_SERIF, PLATE_INK, PLATE_PAD,
  createLacquerPlate,
} from './LacquerStyle';
import { trackWorldAnnounce } from './WorldAnnounce';

export interface AcquireBannerOptions {
  /** 眉题（如「获得 · 凡品法宝」），建议带品阶色 */
  eyebrow: string;
  /** 主名号（法宝名 / 合成结果），宋体 */
  title: string;
  /** 说明文字（无衬线小字），可省略 */
  desc?: string;
  /** 额外朱砂警示行（如首次拾取凡品法宝的「易碎」提醒），字号 11.5px */
  warnLine?: string;
  /** 眉题 / 顶部发丝 / 角饰的主题色 */
  accent?: number;
  /** 停留时长（毫秒），默认 2400 */
  holdMs?: number;
  /** 相对屏幕中心的纵向偏移（向上为负），默认 -10 */
  yOffset?: number;
  /** 法宝五行：传入时在眉题左侧挂统一五行纹章 */
  element?: Element | 'none';
  /**
   * 摆放位置：`center`（默认，屏幕中央）或 `topLeft`（左上角 HUD 名牌正下方左对齐）。
   * 获得法宝提示走 `topLeft`，避免挡住战场中心；合成提示保留居中。
   */
  placement?: 'center' | 'topLeft';
  /** 背景漆板不透明度（仅底图，文字始终不透明）。默认：topLeft 0.3，center 1。 */
  bgAlpha?: number;
}

const ACCENT_GOLD = 0xd8b574;

export function showAcquireBanner(scene: Phaser.Scene, opts: AcquireBannerOptions): void {
  // 同场景同时只保留一条：新提示顶掉旧提示
  scene.children.list
    .filter((o) => o.getData?.('acquireBanner') === true)
    .forEach((o) => o.destroy());

  const W = viewW(scene);
  const H = viewH(scene);
  const w = Math.round(Math.min(356, W - 36));
  const accent = opts.accent ?? ACCENT_GOLD;
  const accentStr = '#' + accent.toString(16).padStart(6, '0');

  // 描述自动折行（每行按宽度留 44px 内边距）
  const descFs = 12.5;
  const descLineGap = 4;
  const descLines = opts.desc
    ? wrapByChars(opts.desc, Math.max(8, Math.floor((w - 52) / descFs))).split('\n').slice(0, 3)
    : [];
  const descH = descLines.length
    ? 10 + descLines.length * descFs + (descLines.length - 1) * descLineGap
    : 0;

  // 高度：上下留白 + 眉题 14 + 间距 7 + 名号 28 + 说明
  const warnH = opts.warnLine ? 20 : 0;
  const h = Math.round(24 + 14 + 7 + 30 + descH + warnH + 22);

  // 位置：默认屏幕中央；topLeft 时贴着左上角 HUD 名牌下沿、与名牌左缘对齐。
  // 尺寸与 UIScene.relayoutForViewport 的 HUD 常量保持一致（横屏 360×69 / 竖屏 222×56）。
  let rootX = W / 2;
  let rootY = H / 2 + (opts.yOffset ?? -10);
  if (opts.placement === 'topLeft') {
    const view = getSafeViewport(scene.scale);
    const portrait = view.width < 520;
    const hudX = view.x + (portrait ? 10 : 14);
    const hudY = view.y + (portrait ? 10 : 12);
    const hudH = portrait ? 56 : 69;
    rootX = hudX + w / 2;
    rootY = hudY + hudH + 12 + h / 2;
  }
  const root = scene.add.container(rootX, rootY)
    .setDepth(UI_DEPTH.ANNOUNCE)
    .setAlpha(0)
    .setScale(0.94)
    .setScrollFactor(0);
  root.setData('acquireBanner', true);
  trackWorldAnnounce(scene, root, 'acquire');

  // 漆板底（带投影 / 金边 / 内金线）。获得法宝提示底图压到约 0.3 透明度减少遮挡，文字不加透明。
  const plateAlpha = opts.bgAlpha ?? (opts.placement === 'topLeft' ? 0.3 : 1);
  const plate = createLacquerPlate(scene, 'acquire', w, h, 12, PLATE_INK)
    .setDisplaySize(w + PLATE_PAD * 2, h + PLATE_PAD * 2)
    .setAlpha(plateAlpha);
  root.add(plate);

  // 主题色装饰：顶部发丝 + 两侧小菱角 + 底部短托线
  const decor = scene.add.graphics();
  decor.fillStyle(accent, 0.75);
  decor.fillRect(-w / 2 + 12, -h / 2 + 2.2, w - 24, 1.6);
  // 两侧切角处各点一颗小菱形
  for (const sx of [-1, 1]) {
    const dx = sx * (w / 2 - 18);
    const dy = -h / 2 + 16;
    decor.fillStyle(accent, 0.85);
    decor.fillTriangle(dx, dy - 3, dx + 3, dy, dx, dy + 3);
    decor.fillTriangle(dx, dy - 3, dx - 3, dy, dx, dy + 3);
    // 两侧短竖线
    decor.lineStyle(1, accent, 0.34);
    decor.lineBetween(sx * (w / 2 - 18), dy + 9, sx * (w / 2 - 18), h / 2 - 16);
  }
  // 名号与说明之间的短分隔线
  if (descLines.length > 0) {
    const ruleY = -h / 2 + 24 + 14 + 7 + 30 + 4;
    decor.lineStyle(1, 0xc9a86a, 0.32);
    decor.lineBetween(-w / 2 + 46, ruleY, w / 2 - 46, ruleY);
  }
  root.add(decor);

  // 眉题（品阶 / 来源）
  const eyebrow = scene.add.text(0, -h / 2 + 24 + 7, opts.eyebrow, {
    fontFamily: FONT_SANS,
    fontSize: '11px',
    color: accentStr,
    fontStyle: 'bold',
    letterSpacing: 1.5,
  }).setOrigin(0.5);
  root.add(eyebrow);
  const elemTex = opts.element && opts.element !== 'none' ? emblemTexture(scene, opts.element) : null;
  if (elemTex) {
    // v1.2.41：五行纹章与眉题成组居中（不挤压主名号）
    const sz = 20;
    const total = sz + 6 + eyebrow.width;
    eyebrow.setX(total / 2 - eyebrow.width / 2);
    root.add(scene.add.image(-total / 2 + sz / 2, eyebrow.y, elemTex).setDisplaySize(sz, sz));
  }

  // 主名号（宋体）
  const title = scene.add.text(0, -h / 2 + 24 + 14 + 7 + 15, opts.title, {
    fontFamily: FONT_SERIF,
    fontSize: '23px',
    color: '#f5ecd6',
    fontStyle: 'bold',
    stroke: '#1a1209',
    strokeThickness: 2,
  }).setOrigin(0.5);
  root.add(title);

  // 说明（无衬线）：加深色描边保证半透明底板下文字依旧清晰（文字本身不加透明）
  if (descLines.length > 0) {
    const descTop = -h / 2 + 24 + 14 + 7 + 30 + 10;
    const desc = scene.add.text(0, descTop, descLines.join('\n'), {
      fontFamily: FONT_SANS,
      fontSize: `${descFs}px`,
      color: plateAlpha < 1 ? '#e2dac8' : '#b9b09d',
      stroke: plateAlpha < 1 ? '#10151b' : '#000000',
      strokeThickness: plateAlpha < 1 ? 2.5 : 0,
      align: 'center',
      lineSpacing: descLineGap,
    }).setOrigin(0.5, 0);
    root.add(desc);
  }
  if (opts.warnLine) {
    const warnTop = descLines.length > 0
      ? (-h / 2 + 24 + 14 + 7 + 30 + 10) + descLines.length * descFs + (descLines.length - 1) * descLineGap + 6
      : (-h / 2 + 24 + 14 + 7 + 30 + 6);
    const warn = scene.add.text(0, warnTop, opts.warnLine, {
      fontFamily: FONT_SANS,
      fontSize: '11.5px',
      color: '#e86a54',
      fontStyle: 'bold',
      stroke: '#10151b',
      strokeThickness: plateAlpha < 1 ? 2.5 : 1.5,
    }).setOrigin(0.5, 0);
    root.add(warn);
  }

  // 容器 scrollFactor 不会自动传给子对象，必须逐个压平（与 EventBanner 同一处理）
  root.list.forEach((c) => (c as Phaser.GameObjects.Image).setScrollFactor(0));

  // 入场：轻托起；停留后上浮淡出
  const hold = opts.holdMs ?? 2400;
  scene.tweens.add({
    targets: root,
    alpha: 1,
    scaleX: 1,
    scaleY: 1,
    duration: 260,
    ease: 'Cubic.easeOut',
  });
  scene.tweens.add({
    targets: root,
    alpha: 0,
    y: root.y - 16,
    delay: 260 + hold,
    duration: 360,
    ease: 'Sine.easeIn',
    onComplete: () => root.destroy(),
  });
}

/**
 * 合成成功横幅（与获得提示同款，只是眉题换成「法宝合成」）。
 */
export function showSynthesisBanner(
  scene: Phaser.Scene, title: string, desc?: string, accent = 0xf0d49a,
  element?: Element | 'none',
): void {
  showAcquireBanner(scene, { eyebrow: '法 宝 合 成', title, desc, accent, holdMs: 2200, element });
}
