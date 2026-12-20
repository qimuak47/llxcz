/**
 * IconButton —— HUD / 面板通用图标按钮
 *
 * 替代此前「emoji + backgroundColor 的 Text 按钮」：
 *   - emoji 在不同平台字形差异极大（Windows 彩色、iOS 扁平、部分安卓直接缺字），
 *     且无法参与主题描边，放在 HUD 上非常出戏；
 *   - Text 背景色只能画纯色方块，做不出圆角、顶部高光与角饰。
 *
 * 这里改为「烘焙矢量图标 + 圆角底板」，与主菜单 CinematicMenuScene.createButton 同一套视觉语言：
 * 投影 → 主体 → 顶部高光 → 描边 → 四角饰线。
 *
 * 性能：底板**烘焙成两张纹理**（常态 / 悬停），运行期只换纹理引用。
 * 原先底板是一个常驻 Graphics：虽然只在 hover 时重绘一次，但 Phaser **每帧**都要
 * 把它的指令列表重新三角化（`fillRoundedRect` 进 Earcut）。实测单个 76×30 按钮
 * 约 320 条指令、0.55~0.83 ms/帧，HUD 上六颗按钮合计约 3.5 ms/帧 —— 这是全场最贵的
 * 静态开销之一。图标沿用全局缓存纹理（白色烘焙、按需 tint）。
 */
import Phaser from 'phaser';
import { COLORS } from '../utils/colors';
import { bakeArt, bakeShapes } from '../utils/artCache';
import { UI_DEPTH } from '../utils/depth';
import { PLATE_INK, PLATE_INK_HOVER, PLATE_PAD, lacquerPlateKey } from './LacquerStyle';

export type IconKind = 'spirit' | 'treasure' | 'stats' | 'chart' | 'bolt' | 'clock' | 'talisman';

/** 图标画布边长：按 2 倍尺寸烘焙，显示时缩小，边缘更干净 */
const ICON_CANVAS = 44;

/**
 * 矢量图标绘制（白色单色，使用时 tint 成主题色）。
 * 坐标以画布中心为原点，图形控制在 ±13 内，缩到 17px 后仍可辨。
 */
function drawIcon(g: Phaser.GameObjects.Graphics, kind: IconKind, cx: number, cy: number): void {
  const W = 0xffffff;
  switch (kind) {
    case 'spirit': {
      // 宝石：上宽下尖的菱形 + 台面刻线，17px 下轮廓仍清楚（葫芦在此尺寸会糊成一团）
      g.fillStyle(W, 0.3);
      g.fillPoints([
        new Phaser.Geom.Point(cx, cy + 11),
        new Phaser.Geom.Point(cx + 10, cy - 1),
        new Phaser.Geom.Point(cx + 5.5, cy - 8),
        new Phaser.Geom.Point(cx - 5.5, cy - 8),
        new Phaser.Geom.Point(cx - 10, cy - 1),
      ], true);
      g.lineStyle(2.2, W, 0.95);
      g.strokePoints([
        new Phaser.Geom.Point(cx, cy + 11),
        new Phaser.Geom.Point(cx + 10, cy - 1),
        new Phaser.Geom.Point(cx + 5.5, cy - 8),
        new Phaser.Geom.Point(cx - 5.5, cy - 8),
        new Phaser.Geom.Point(cx - 10, cy - 1),
      ], true, true);
      // 台面刻线
      g.lineStyle(1.6, W, 0.7);
      g.beginPath();
      g.moveTo(cx - 10, cy - 1);
      g.lineTo(cx + 10, cy - 1);
      g.strokePath();
      // 高光点
      g.fillStyle(W, 0.95);
      g.fillCircle(cx - 3.5, cy - 4.5, 1.8);
      break;
    }
    case 'treasure': {
      // 宝珠：外环 + 内芯 + 四道宝光
      g.fillStyle(W, 0.28);
      g.fillCircle(cx, cy, 5.6);
      g.lineStyle(2.6, W, 0.95);
      g.strokeCircle(cx, cy, 7.4);
      g.fillStyle(W, 0.95);
      g.fillCircle(cx, cy, 2.6);
      g.lineStyle(2, W, 0.75);
      const rays: number[][] = [[0, -1], [1, 0], [0, 1], [-1, 0]];
      for (const [dx, dy] of rays) {
        g.beginPath();
        g.moveTo(cx + dx * 9.8, cy + dy * 9.8);
        g.lineTo(cx + dx * 12.8, cy + dy * 12.8);
        g.strokePath();
      }
      break;
    }
    case 'stats': {
      // 卷轴：轴身 + 上下轴头 + 两行条文，读作「修行录」
      g.lineStyle(2.4, W, 0.92);
      g.strokeRoundedRect(cx - 7.6, cy - 8.4, 15.2, 16.8, 2.4);
      g.fillStyle(W, 0.95);
      g.fillRoundedRect(cx - 10.6, cy - 11.6, 21.2, 3.6, 1.8);
      g.fillRoundedRect(cx - 10.6, cy + 8, 21.2, 3.6, 1.8);
      g.lineStyle(1.9, W, 0.72);
      g.beginPath();
      g.moveTo(cx - 4.6, cy - 2.8);
      g.lineTo(cx + 4.6, cy - 2.8);
      g.strokePath();
      g.beginPath();
      g.moveTo(cx - 4.6, cy + 1.6);
      g.lineTo(cx + 2.6, cy + 1.6);
      g.strokePath();
      break;
    }
    case 'chart': {
      // 柱状图：三根递高的柱子 + 底线，17px 下读作「统计」
      // 柱宽 4.2 / 间隙 2.6：再细会在缩放采样后糊成一片
      g.fillStyle(W, 0.9);
      const bars: number[][] = [
        [cx - 9.4, cy + 9.4, 9.4],   // [左边缘, 底部, 高度]
        [cx - 2.6, cy + 9.4, 15.2],
        [cx + 4.2, cy + 9.4, 20.6],
      ];
      for (const [bx, by, bh] of bars) {
        g.fillRoundedRect(bx, by - bh, 4.2, bh, 1.1);
      }
      // 底线：把三根柱子收在同一个基座上
      g.lineStyle(1.8, W, 0.7);
      g.beginPath();
      g.moveTo(cx - 12.2, cy + 11);
      g.lineTo(cx + 12.2, cy + 11);
      g.strokePath();
      break;
    }
    case 'bolt': {
      // 闪电：两段折角，用于氪命爆种
      g.fillStyle(W, 0.98);
      g.beginPath();
      g.moveTo(cx + 3.6, cy - 12.4);
      g.lineTo(cx - 6.6, cy + 1.6);
      g.lineTo(cx - 0.6, cy + 1.6);
      g.lineTo(cx - 3.6, cy + 12.4);
      g.lineTo(cx + 6.6, cy - 1.6);
      g.lineTo(cx + 0.6, cy - 1.6);
      g.closePath();
      g.fillPath();
      break;
    }
    case 'talisman': {
      // 符箓：竖长纸条 + 顶部横批 + 中间一道朱砂符胆 + 底部印
      g.fillStyle(W, 0.22);
      g.fillRoundedRect(cx - 6.4, cy - 11, 12.8, 22, 2);
      g.lineStyle(2, W, 0.95);
      g.strokeRoundedRect(cx - 6.4, cy - 11, 12.8, 22, 2);
      // 顶部横批
      g.fillStyle(W, 0.95);
      g.fillRect(cx - 4.4, cy - 8.6, 8.8, 2.2);
      // 符胆：一笔折线（点到为止，17px 下再多就糊了）
      g.lineStyle(2.2, W, 0.9);
      g.beginPath();
      g.moveTo(cx - 1.8, cy - 3.4);
      g.lineTo(cx + 2.2, cy - 0.6);
      g.lineTo(cx - 2.2, cy + 2.2);
      g.lineTo(cx + 1.8, cy + 5);
      g.strokePath();
      // 底部印
      g.fillStyle(W, 0.85);
      g.fillRoundedRect(cx - 3.4, cy + 6.6, 6.8, 2.6, 0.8);
      break;
    }
    case 'clock': {
      // 时辰：外环 + 十二刻度 + 指针（结算页"存活时长"用）
      g.lineStyle(2.4, W, 0.95);
      g.strokeCircle(cx, cy, 11);
      g.lineStyle(1.6, W, 0.6);
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        const r0 = i % 3 === 0 ? 6.6 : 8.4;
        g.beginPath();
        g.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
        g.lineTo(cx + Math.cos(a) * 9.4, cy + Math.sin(a) * 9.4);
        g.strokePath();
      }
      // 指针：时针朝上、分针朝右下
      g.lineStyle(2.6, W, 1);
      g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx, cy - 6.4); g.strokePath();
      g.lineStyle(2.2, W, 0.85);
      g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + 5.6, cy + 3.2); g.strokePath();
      g.fillStyle(W, 1);
      g.fillCircle(cx, cy, 1.8);
      break;
    }
  }
}

/** 取图标纹理 key（同种图标全局只烘焙一次） */
export function iconTexture(scene: Phaser.Scene, kind: IconKind): string {
  return bakeArt(scene, `icon/${kind}`, ICON_CANVAS, (g, cx, cy) => drawIcon(g, kind, cx, cy));
}

export interface IconButtonConfig {
  icon: IconKind;
  /** 文字标签，留空则为纯图标按钮 */
  label?: string;
  /** 主题色（描边 / 角饰 / 悬停辉光） */
  color?: number;
  width?: number;
  height?: number;
  depth?: number;
  /**
   * 圆形按钮：图标居中、无文字。
   *
   * 移动端 HUD 的四个面板入口用它 —— 圆钮只占 46×46，四个收成宫格也不会
   * 把底边铺满（横排 4 个带字长条要 350 宽，正好压在摇杆上）。
   */
  round?: boolean;
  onClick: () => void;
}

export interface IconButtonHandle {
  container: Phaser.GameObjects.Container;
  setPosition(x: number, y: number): void;
  destroy(): void;
}

/**
 * 创建一个图标按钮。
 *
 * - 圆形态（round=true）：v1.2.39 起改成「玄墨金漆」切角令牌 —— 墨漆底 + 金边 +
 *   顶部主题色发丝，图标按主题色染色，和 HUD 名牌 / 坊市 / 弹窗同一套材质；
 * - 常规态：保留原有圆角矩形（图标左置 + 文字右置）。
 *
 * 命中区使用独立透明矩形，避免容器内文字/图形各自注册交互导致的事件穿透问题。
 */
export function createIconButton(
  scene: Phaser.Scene,
  x: number,
  y: number,
  cfg: IconButtonConfig,
): IconButtonHandle {
  const round = cfg.round === true;
  const W = cfg.width ?? (round ? 46 : 76);
  const H = round ? W : (cfg.height ?? 30);
  const hw = W / 2;
  const hh = H / 2;
  const color = cfg.color ?? COLORS.PLAYER;

  const container = scene.add.container(x, y).setDepth(cfg.depth ?? UI_DEPTH.WIDGET);

  // ==================== 圆形位：玄墨金漆切角令牌 ====================
  if (round) {
    const cut = W >= 44 ? 8 : 6;
    const keyNormal = lacquerPlateKey(scene, `iconbtn-${W}`, W, H, cut, PLATE_INK);
    const keyHover = lacquerPlateKey(scene, `iconbtn-${W}`, W, H, cut, PLATE_INK_HOVER);
    const plateImg = scene.add.image(0, 0, keyNormal)
      .setDisplaySize(W + PLATE_PAD * 2, H + PLATE_PAD * 2);
    container.add(plateImg);

    // 顶部一道主题色发丝：四颗按钮靠颜色区分（统计紫 / 灵宝红 / 法宝金 / 属性青）
    const accent = scene.add.graphics();
    accent.fillStyle(color, 0.78);
    accent.fillRect(-hw + cut + 2, -hh + 2.2, W - (cut + 2) * 2, 1.6);
    container.add(accent);

    const icon = scene.add.image(0, 0, iconTexture(scene, cfg.icon))
      .setDisplaySize(Math.round(W * 0.5), Math.round(W * 0.5))
      .setTint(color);
    container.add(icon);

    const hit = scene.add.rectangle(0, 0, W, H, COLORS.BLACK, 0)
      .setInteractive({ useHandCursor: true });
    container.add(hit);

    hit.on('pointerover', () => {
      plateImg.setTexture(keyHover);
      icon.setTint(0xf5ecd6);
    });
    hit.on('pointerout', () => {
      plateImg.setTexture(keyNormal);
      icon.setTint(color);
    });
    hit.on('pointerdown', () => {
      container.setScale(0.94);
      scene.tweens.add({ targets: container, scale: 1, duration: 120, ease: 'Back.easeOut' });
      cfg.onClick();
    });

    return {
      container,
      setPosition: (px: number, py: number) => container.setPosition(px, py),
      destroy: () => container.destroy(true),
    };
  }

  // ==================== 常规态：沿用原圆角矩形按钮 ====================
  const r = 8;
  // 底板烘焙：投影向下溢 3px，描边 ±2，留 PAD 余量
  const PAD = 4;
  const texW = W + PAD * 2;
  const texH = H + 8;
  const paint = (g: Phaser.GameObjects.Graphics, hover: boolean): void => {
    // 投影
    g.fillStyle(COLORS.BLACK, 0.42);
    g.fillRoundedRect(-hw, -hh + 3, W, H, r);
    // 主体（深色玻璃底 + 主题色薄染）
    g.fillStyle(COLORS.BG_DARK, 0.72);
    g.fillRoundedRect(-hw, -hh, W, H, r);
    g.fillStyle(color, hover ? 0.26 : 0.13);
    g.fillRoundedRect(-hw, -hh, W, H, r);
    // 顶部高光
    g.fillStyle(COLORS.WHITE, hover ? 0.12 : 0.07);
    g.fillRoundedRect(-hw, -hh, W, H * 0.45, r);
    // 描边
    g.lineStyle(hover ? 2 : 1.4, color, hover ? 1 : 0.72);
    g.strokeRoundedRect(-hw, -hh, W, H, r);
    // 四角饰线
    const cl = 6;
    g.lineStyle(1.6, color, hover ? 0.95 : 0.45);
    const corners: number[][] = [
      [-hw, -hh, 1, 1], [hw, -hh, -1, 1], [-hw, hh, 1, -1], [hw, hh, -1, -1],
    ];
    for (const [px, py, sx, sy] of corners) {
      g.beginPath();
      g.moveTo(px, py + cl * sy);
      g.lineTo(px, py);
      g.lineTo(px + cl * sx, py);
      g.strokePath();
    }
  };
  const bakePlate = (hover: boolean): string => bakeShapes(
    scene,
    `ui/iconbtn/q${W}x${H}/${color.toString(16)}/${hover ? 1 : 0}`,
    texW, texH, hw + PAD, hh + PAD,
    g => paint(g, hover),
  );
  const plate = scene.add.image(-hw - PAD, -hh - PAD, bakePlate(false)).setOrigin(0, 0);
  container.add(plate);

  const icon = scene.add.image(-15, 0, iconTexture(scene, cfg.icon))
    .setDisplaySize(17, 17)
    .setTint(color);
  container.add(icon);

  let label: Phaser.GameObjects.Text | undefined;
  if (cfg.label) {
    label = scene.add.text(-2, 0, cfg.label, {
      fontFamily: 'Microsoft YaHei, sans-serif',
      fontSize: '13px',
      color: '#e8eef5',
      fontStyle: 'bold',
    }).setOrigin(0, 0.5);
    container.add(label);
  }

  const hit = scene.add.rectangle(0, 0, W, H, COLORS.BLACK, 0)
    .setInteractive({ useHandCursor: true });
  container.add(hit);

  hit.on('pointerover', () => {
    plate.setTexture(bakePlate(true));
    icon.setTint(COLORS.WHITE);
    label?.setColor('#ffffff');
  });
  hit.on('pointerout', () => {
    plate.setTexture(bakePlate(false));
    icon.setTint(color);
    label?.setColor('#e8eef5');
  });
  hit.on('pointerdown', () => {
    container.setScale(0.94);
    scene.tweens.add({
      targets: container,
      scale: 1,
      duration: 120,
      ease: 'Back.easeOut',
    });
    cfg.onClick();
  });

  return {
    container,
    setPosition: (px: number, py: number) => container.setPosition(px, py),
    destroy: () => container.destroy(true),
  };
}
