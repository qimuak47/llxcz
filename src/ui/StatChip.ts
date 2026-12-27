/**
 * StatChip —— 两段式信息牌（切角墨底鎏金细框：左主值 / 右次值）
 *
 * v1.2.56 起替换胶囊圆角：切角 + 1px 暗金外框 + 墨线内沿 + 金色中缝。
 */
import Phaser from 'phaser';

import { COLORS, COLOR_STR } from '../utils/colors';
import { UI_DEPTH } from '../utils/depth';
import { FONT_SANS, traceChamfer } from './LacquerStyle';

export interface StatChipConfig {
  width?: number;
  height?: number;
  /** 注入色（左侧短签），默认暗金 */
  accent?: number;
  depth?: number;
}

export interface StatChipHandle {
  container: Phaser.GameObjects.Container;
  setLeft(v: string): void;
  setRight(v: string): void;
  setPosition(x: number, y: number): void;
  setVisible(v: boolean): void;
  setAlpha(v: number): void;
}

export function createStatChip(
  scene: Phaser.Scene,
  x: number,
  y: number,
  cfg: StatChipConfig = {},
): StatChipHandle {
  const W = cfg.width ?? 92;
  const H = cfg.height ?? 20;
  const hw = W / 2;
  const hh = H / 2;
  const accent = cfg.accent ?? 0xc9a86a;
  const cut = Math.min(5, Math.max(3, Math.round(H * 0.26)));

  const container = scene.add.container(x, y).setDepth(cfg.depth ?? UI_DEPTH.GUIDE);

  const g = scene.add.graphics();
  g.fillStyle(COLORS.BLACK, 0.45);
  traceChamfer(g, W, H, cut, 0, 2);
  g.fillPath();
  g.fillStyle(0x14191b, 0.94);
  traceChamfer(g, W, H, cut);
  g.fillPath();
  g.lineStyle(1.2, 0xc9a86a, 0.78);
  traceChamfer(g, W - 1, H - 1, cut);
  g.strokePath();
  g.lineStyle(1, 0x05080a, 0.85);
  traceChamfer(g, W - 4, H - 4, Math.max(2, cut - 1));
  g.strokePath();
  // 左端朱砂/主题色小方签
  g.fillStyle(accent, 0.9);
  g.fillRect(-hw + 3, -3, 2.4, 6);
  // 中缝
  const split = hw - Math.round(W * 0.36);
  g.fillStyle(0xc9a86a, 0.32);
  g.fillRect(split, -hh + 4, 1, H - 8);
  container.add(g);

  const left = scene.add.text(-hw + 9, 0, '', {
    fontFamily: FONT_SANS,
    fontSize: `${Math.max(10, Math.round(H * 0.6))}px`,
    color: COLOR_STR.WHITE,
    fontStyle: 'bold',
  }).setOrigin(0, 0.5);

  const right = scene.add.text(hw - 7, 0, '', {
    fontFamily: FONT_SANS,
    fontSize: `${Math.max(9, Math.round(H * 0.55))}px`,
    color: '#d8c7a2',
    fontStyle: 'bold',
  }).setOrigin(1, 0.5);

  container.add([left, right]);

  return {
    container,
    setLeft: (v: string) => left.setText(v),
    setRight: (v: string) => right.setText(v),
    setPosition: (px: number, py: number) => container.setPosition(px, py),
    setVisible: (v: boolean) => container.setVisible(v),
    setAlpha: (v: number) => container.setAlpha(v),
  };
}
