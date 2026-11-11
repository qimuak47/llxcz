/**
 * StatChip —— 两段式信息胶囊（左主值 / 右次值）。
 *
 * 主线竖屏用它装「计时 ×击杀」，竞技场用它装「岁铢 · 敌人」。
 * 抽出来的原因：两处都需要同一套「投影 + 深底 + 顶部高光 + 描边 + 中缝」，
 * 而此前竞技场那边是**没有底板的裸文字**（10px、无描边），
 * 同一款游戏出现两种信息密度。
 */
import Phaser from 'phaser';

import { COLORS, COLOR_STR } from '../utils/colors';
import { UI_DEPTH } from '../utils/depth';

export interface StatChipConfig {
  width?: number;
  height?: number;
  /** 注入色（描边），默认主游戏青色 */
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
  const accent = cfg.accent ?? COLORS.PLAYER_GLOW;
  const r = Math.min(7, H / 3);

  const container = scene.add.container(x, y).setDepth(cfg.depth ?? UI_DEPTH.GUIDE);

  const g = scene.add.graphics();
  // 投影
  g.fillStyle(COLORS.BLACK, 0.42);
  g.fillRoundedRect(-hw, -hh + 1.5, W, H, r);
  // 主体（深色玻璃）
  g.fillStyle(0x0b1220, 0.92);
  g.fillRoundedRect(-hw, -hh, W, H, r);
  // 顶部高光
  g.fillStyle(COLORS.WHITE, 0.06);
  g.fillRoundedRect(-hw + 1, -hh + 1, W - 2, H * 0.42, { tl: 5, tr: 5, bl: 0, br: 0 });
  // 描边
  g.lineStyle(1.2, accent, 0.5);
  g.strokeRoundedRect(-hw + 0.6, -hh + 0.6, W - 1.2, H - 1.2, r - 0.6);
  // 中缝：左侧主值 / 右侧次值
  const split = hw - Math.round(W * 0.36);
  g.fillStyle(COLORS.WHITE, 0.12);
  g.fillRect(split, -hh + 4, 1, H - 8);
  container.add(g);

  const left = scene.add.text(-hw + 8, 0, '', {
    fontFamily: 'Microsoft YaHei, sans-serif',
    fontSize: `${Math.max(10, Math.round(H * 0.6))}px`,
    color: COLOR_STR.WHITE,
    fontStyle: 'bold',
  }).setOrigin(0, 0.5);

  const right = scene.add.text(hw - 8, 0, '', {
    fontFamily: 'Microsoft YaHei, sans-serif',
    fontSize: `${Math.max(9, Math.round(H * 0.55))}px`,
    color: COLOR_STR.DIM,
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
