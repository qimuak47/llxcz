import { viewW, viewH, applyRenderScale } from '../utils/render';
/**
 * ResultPanel —— 结算页战绩卡
 *
 * 三个结算场景（主线陨落/胜利、武会胜/负）原本各写一套「标题 + 若干行裸文字」，
 * 行距、字号、颜色都不同；抽到这里之后只有一份排版：
 *   面板（PanelFrame 非模态）→ 隔行底色 → 图标底座 → 标签（左）/ 数值（右）→ 行分隔线
 *
 * 图标统一 30px 显示、36px 底座：
 * 纹样/图标画布都是 44px 且内容只占 ±13，直接按 24px 显示时实际图形只有 14px，
 * 在深色面板上会糊成一个小点。按 30px 显示才能压出 18px 的清晰图形。
 */
import Phaser from 'phaser';
import { COLORS } from '../utils/colors';
import { PanelFrame } from './PanelFrame';
import { traceChamfer, FONT_SANS } from './LacquerStyle';
import { drawInkGoldRule } from './InkMenuDecor';

export interface ResultRow {
  /** 已烘焙的图标/纹样纹理 key（通栏行可不给） */
  tex: string;
  /** 单色纹理的染色 */
  tint?: number;
  label: string;
  value: string;
  /**
   * 通栏行：只画 `value`（左对齐、无图标与标签），用于死因这类一整句的长文本。
   * 高度仍占一个 `rowHeight`，因此卡面定高公式不变。
   */
  wide?: boolean;
  /** 通栏行的文字色（缺省白色） */
  color?: string;
}

export interface ResultPanelOptions {
  /** 框体材质：默认 `stele`（石碑），传 `ink` 退回旧墨板 */
  material?: 'ink' | 'stele';
  title: string;
  color: number;
  rows: ResultRow[];
  width?: number;
  /** 面板垂直中心 */
  y: number;
  rowHeight?: number;
  /** 卡内底部附加区高度（如结算页把总伤害入口与历史最佳收进碑内）；由调用方在 frame.content 内绘制 */
  footerH?: number;
}

export interface ResultPanelHandle {
  frame: PanelFrame;
  /** 面板实际高度，便于外部排布「历史最佳」「按钮」等后续元素 */
  height: number;
}

const PLATE = 36;
const ICON = 30;

export function createResultPanel(
  scene: Phaser.Scene,
  opts: ResultPanelOptions,
): ResultPanelHandle {
  const W = viewW(scene);
  const rowH = opts.rowHeight ?? 46;
  const frameW = Math.min(opts.width ?? 420, W - 48);
  const frameH = 64 + opts.rows.length * rowH + (opts.footerH ?? 0) + 14;

  const frame = new PanelFrame(scene, {
    title: opts.title,
    color: opts.color,
    width: frameW,
    height: frameH,
    y: opts.y,
    mask: false,
    closable: false,
    hint: null,
    // 结算卡与局内四面板同一套石碑材质（石板 + 四角裂缝 + 主题色雾）
    material: opts.material ?? 'stele',
  });

  const left = -frameW / 2;
  const right = frameW / 2;
  const startY = -frameH / 2 + 58;

  // 标题下方的暗金分割线：去掉表格的冷白线语言
  const headerRule = scene.add.graphics();
  drawInkGoldRule(headerRule, 0, -frameH / 2 + 46, Math.min(frameW * 0.32, 124));
  frame.content.add(headerRule);

  opts.rows.forEach((row, i) => {
    const ry = startY + i * rowH + rowH / 2;

    // 隔行底色
    if (i % 2 === 0) {
      const band = scene.add.graphics();
      band.fillStyle(0xc9a86a, 0.045);
      traceChamfer(band, frameW - 20, rowH - 6, 5, 0, ry);
      band.fillPath();
      frame.content.add(band);
    }

    // 图标底座 + 图标
    const plate = scene.add.graphics();
    const coloredTint = row.tint !== undefined && row.tint !== 0xffffff ? row.tint : undefined;
    const accent = coloredTint ?? 0xc9a86a;
    if (row.wide === true) {
      // 通栏行：一句长文本（死因），居中于卡宽。
      // 左对齐时它会比上面几行的标签列（left+50）还靠左，宽屏上读作“没对齐”；
      // 居中后与卡片标题、历史最佳等共享同一条中轴。
      frame.content.add(scene.add.text(0, ry, row.value, {
        fontFamily: FONT_SANS,
        fontSize: '13px',
        color: row.color ?? '#ffffff',
        fontStyle: 'bold',
        align: 'center',
        wordWrap: { width: frameW - 44, useAdvancedWrap: true },
      }).setOrigin(0.5, 0.5));
    } else {
      plate.fillStyle(COLORS.BLACK, 0.42);
      traceChamfer(plate, PLATE, PLATE, 6, left + 22, ry);
      plate.fillPath();
      plate.lineStyle(1, 0xc9a86a, 0.42);
      traceChamfer(plate, PLATE - 1, PLATE - 1, 6, left + 22, ry);
      plate.strokePath();
      frame.content.add(plate);

      const icon = scene.add.image(left + 22, ry, row.tex).setDisplaySize(ICON, ICON);
      if (coloredTint !== undefined) icon.setTint(coloredTint);
      frame.content.add(icon);

      frame.content.add(scene.add.text(left + 50, ry, row.label, {
        fontFamily: FONT_SANS,
        fontSize: '14px',
        color: '#c8bfa8',
      }).setOrigin(0, 0.5));

      frame.content.add(scene.add.text(right - 24, ry, row.value, {
        fontFamily: FONT_SANS,
        fontSize: '18px',
        color: '#f2ead8',
        fontStyle: 'bold',
      }).setOrigin(1, 0.5));
    }

    // 行分隔线
    if (i < opts.rows.length - 1) {
      const line = scene.add.graphics();
      line.lineStyle(1, 0xc9a86a, 0.12);
      line.beginPath();
      line.moveTo(left + 50, ry + rowH / 2);
      line.lineTo(right - 24, ry + rowH / 2);
      line.strokePath();
      frame.content.add(line);
    }
  });

  return { frame, height: frameH };
}
