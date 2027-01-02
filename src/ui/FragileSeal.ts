/**
 * 朱砂「易碎」小章：凡品法宝专属标识（会碎裂、不可合成）。
 *
 * 单独成组件的理由：馈赠卡、背包格、详情行都要用同一枚朱砂章，不能各画各的红色块。
 */
import Phaser from 'phaser';
import { FONT_SANS } from './LacquerStyle';
import { paintChamfer } from './CinematicStyle';
import { FRAGILE_TAG_LABEL } from '../systems/TreasureSystem';

/** 生成一枚居中锚点的朱砂小章；`container.width` 即徽章外宽，便于左/右对齐计算 */
export function createFragileSeal(
  scene: Phaser.Scene, opts: { fontSize?: number; height?: number } = {},
): Phaser.GameObjects.Container {
  const fontSize = opts.fontSize ?? 11;
  const bh = opts.height ?? (fontSize >= 11 ? 20 : 16);
  const txt = scene.add.text(0, 0, FRAGILE_TAG_LABEL, {
    fontFamily: FONT_SANS,
    fontSize: `${fontSize}px`,
    color: '#ffe9df',
    fontStyle: 'bold',
  }).setOrigin(0.5);
  const bw = Math.ceil(txt.width) + 12;
  const g = scene.add.graphics();
  paintChamfer(g, -bw / 2, -bh / 2, bw, bh, {
    cut: 3,
    fill: 0x9c2a20, fillAlpha: 0.96,
    stroke: 0xe88a70, strokeAlpha: 0.88, lineWidth: 1,
    shadow: false,
  });
  const c = scene.add.container(0, 0, [g, txt]);
  c.setSize(bw, bh);
  return c;
}
