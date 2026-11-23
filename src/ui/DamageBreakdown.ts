/**
 * 伤害统计明细渲染（局内二级菜单 / 战后明细面板共用）。
 *
 * 为什么抽出来：两处展示的内容完全一致——总伤害、五类占比条、五行明细与行内分享条。
 * 如果各写一份，颜色、顺序、紧凑档规则迟早会分叉；而「五类互斥、之和等于总量」
 * 这类口径又必须处处一致。这里只认 `DamageSnapshot`，不读场景状态：
 * 调用方各自负责「什么时候取快照」以及「框体打开/关闭」。
 *
 * 阶段 6 起多一层：总览的每一行可点进「该类明细」（哪个法术 / 哪个法宝 / 哪种派生）。
 * 两页共用同一套骨架与配色，切页只重建内容，不重建 `PanelFrame`。
 */
import Phaser from 'phaser';
import { COLORS, COLOR_STR } from '../utils/colors';
import { fmtNum } from '../utils/format';
import { colorToStr, PanelFrame } from './PanelFrame';
import {
  DAMAGE_SOURCE_LABELS, DamageSnapshot, DamageSource, DamageDetailSnapshot,
} from '../systems/DamageStats';

/** 五类固定顺序与展示色（颜色取自各来源在战斗中的主色） */
const ROWS: { key: DamageSource; color: number }[] = [
  { key: 'basic', color: COLORS.LIGHTNING },
  { key: 'spell', color: COLORS.MAGNETIC },
  { key: 'treasure', color: COLORS.TEXT_GOLD },
  { key: 'spirit', color: COLORS.DANGER },
  { key: 'other', color: 0x90a4ae },
];

/** 总览一行的可点击区域（面板局部坐标，原点 = 面板中心） */
export interface DamageRowRect {
  source: DamageSource;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface DamagePanelLayout {
  /** 面板总高（已按可用高度收缩） */
  height: number;
  /** 紧凑档：去掉顶部占比条、压低行高 */
  compact: boolean;
  rowH: number;
  /** 总伤害块高度 */
  totalBlockH: number;
  /** 占比条块高度（紧凑档不画条，仅留间距） */
  barBlockH: number;
  /** 面板顶部到内容起点的固定留白（标题骑缝 + 副标题） */
  headerH: number;
  bottomPad: number;
}

/** 面板顶部固定留白：与属性/法宝面板一致的 78px */
const HEADER_H = 78;
/**
 * 底部留白。
 *
 * 不能只留 14：`PanelFrame` 的页脚提示画在 `halfH - 16`（11px 字形，顶边约
 * `halfH - 21.5`），14px 会让最后一行**压到提示上** —— 紧凑档行高只有 23px 时
 * 肉眼非常明显。28 让内容底边落在 `halfH - 28`，与提示留出约 6px 间隙。
 */
const BOTTOM_PAD = 28;

/**
 * 依据可用高度算出面板高度与行高。
 *
 * - 常规：行高 34，顶部画占比条；
 * - 可用高 < 350（例如 568×320）：行高 23、去掉占比条；
 * - 更矮时按剩余空间反算行高，下限 18 —— 宁可挤，不可把行裁出面板。
 *
 * **构造 PanelFrame 与绘制必须共用同一份返回值**，否则高度与内容会各算一套。
 */
export function layoutDamagePanel(
  availH: number,
  rowCount = ROWS.length,
): DamagePanelLayout {
  const compact = availH < 350;
  const totalBlockH = compact ? 34 : 46;
  const barBlockH = compact ? 8 : 24;
  const rowH = compact
    ? Phaser.Math.Clamp(
      Math.floor((availH - HEADER_H - totalBlockH - barBlockH - BOTTOM_PAD) / rowCount),
      18, 23,
    )
    : 34;
  const height = Math.min(
    availH,
    HEADER_H + totalBlockH + barBlockH + rowH * rowCount + BOTTOM_PAD,
  );
  return { height, compact, rowH, totalBlockH, barBlockH, headerH: HEADER_H, bottomPad: BOTTOM_PAD };
}

/**
 * 把「总伤害 + 占比条 + 五行明细」画进 `frame.content`（坐标原点 = 面板中心）。
 *
 * 只读快照：`total = 0` 时显示空态提示，五行占比强制 0%，不做除零。
 * 传入 `onPick` 时每行可点击（进入该类明细），并返回五行的命中区域；
 * 不传时保持纯展示。
 */
export function drawDamageBreakdown(
  scene: Phaser.Scene,
  frame: PanelFrame,
  snap: DamageSnapshot,
  layout: DamagePanelLayout,
  onPick?: (source: DamageSource) => void,
): DamageRowRect[] {
  const total = snap.total;
  const hw = frame.halfW;
  const hh = frame.halfH;
  const left = -hw + 22;
  const rowW = frame.width - 44;
  const contentTop = -hh + layout.headerH;
  const compact = layout.compact;
  const rowH = layout.rowH;
  const hits: DamageRowRect[] = [];

  // ---- 总伤害 ----
  frame.add(scene.add.text(left, contentTop, '总伤害', {
    fontFamily: 'Microsoft YaHei, sans-serif',
    fontSize: '11px',
    color: '#78909c',
  }));
  frame.add(scene.add.text(left, contentTop + (compact ? 13 : 15), fmtNum(Math.round(total)), {
    fontFamily: 'Microsoft YaHei, sans-serif',
    fontSize: compact ? '23px' : '30px',
    color: COLOR_STR.GOLD,
    fontStyle: 'bold',
  }));
  if (total <= 0) {
    frame.add(scene.add.text(left + rowW, contentTop + 8, '本局尚未造成伤害', {
      fontFamily: 'Microsoft YaHei, sans-serif',
      fontSize: '12px',
      color: '#546e7a',
    }).setOrigin(1, 0));
  } else if (onPick) {
    // 有数据才提示可下钻；空局点进去只会看到六个空列表
    frame.add(scene.add.text(left + rowW, contentTop + 8, '点击分类查看明细 ›', {
      fontFamily: 'Microsoft YaHei, sans-serif',
      fontSize: '11px',
      color: '#78909c',
    }).setOrigin(1, 0));
  }

  // ---- 占比条：一眼看出伤害结构 ----
  const barY = contentTop + layout.totalBlockH;
  const barH = compact ? 0 : 10;
  if (barH > 0) {
    const barG = scene.add.graphics();
    barG.fillStyle(COLORS.BLACK, 0.45);
    barG.fillRoundedRect(left, barY, rowW, barH, 5);
    if (total > 0) {
      let acc = 0;
      for (const r of ROWS) {
        const v = snap[r.key];
        if (v <= 0) continue;
        const segW = rowW * (v / total);
        // 段间留 1px 视觉缝；最后一段直接贴右端，避免累计误差留下空隙
        barG.fillStyle(r.color, 0.92);
        barG.fillRect(left + acc, barY, Math.max(1, segW - 1), barH);
        acc += segW;
      }
    }
    barG.lineStyle(1, COLORS.WHITE, 0.12);
    barG.strokeRoundedRect(left, barY, rowW, barH, 5);
    frame.add(barG);
  }

  // ---- 五行明细 ----
  const listTop = barY + barH + (compact ? 8 : 14);
  const nameFont = compact ? 12 : 13;
  const valueFont = compact ? 13 : 14;
  const rowG = scene.add.graphics();
  ROWS.forEach((r, i) => {
    const y = listTop + i * rowH;
    // 斑马底：6 行读成一张表，而不是六段散字
    rowG.fillStyle(COLORS.WHITE, i % 2 === 0 ? 0.04 : 0.015);
    rowG.fillRoundedRect(left, y, rowW, rowH - (compact ? 2 : 4), 6);
    // 行内分享条：条长 = 该分类占比
    const trackY = y + rowH - (compact ? 5 : 11);
    const trackH = compact ? 3 : 4;
    rowG.fillStyle(COLORS.BLACK, 0.35);
    rowG.fillRoundedRect(left + 8, trackY, rowW - 16, trackH, trackH / 2);
    const v = snap[r.key];
    if (v > 0 && total > 0) {
      rowG.fillStyle(r.color, 0.9);
      rowG.fillRoundedRect(left + 8, trackY, Math.max(2, (rowW - 16) * (v / total)), trackH, trackH / 2);
    }
  });
  frame.add(rowG);

  ROWS.forEach((r, i) => {
    const y = listTop + i * rowH;
    const v = snap[r.key];
    const pct = total > 0 ? (v / total) * 100 : 0;
    const hasDetail = v > 0 && snap.details[r.key].length > 0;

    // 左侧色点（分类色单一来源就是这里的 r.color）
    frame.add(scene.add.circle(left + 12, y + (compact ? 8 : 10), 3, r.color, 0.95));

    frame.add(scene.add.text(left + 22, y + (compact ? 1 : 3), DAMAGE_SOURCE_LABELS[r.key], {
      fontFamily: 'Microsoft YaHei, sans-serif',
      fontSize: `${nameFont}px`,
      color: '#e8eef5',
    }));
    // 可下钻的行：数值与百分比整体左移，给右侧箭头让出位置
    const drillable = !!onPick && hasDetail;
    frame.add(scene.add.text(left + rowW - (drillable ? (compact ? 52 : 60) : (compact ? 40 : 48)),
      y + (compact ? 1 : 4), fmtNum(Math.round(v)), {
        fontFamily: 'Microsoft YaHei, sans-serif',
        fontSize: `${valueFont}px`,
        color: colorToStr(r.color),
        fontStyle: 'bold',
      }).setOrigin(1, 0));
    frame.add(scene.add.text(left + rowW - (drillable ? 22 : 8), y + (compact ? 2 : 8), `${fmtNum(pct, 1)}%`, {
      fontFamily: 'Microsoft YaHei, sans-serif',
      fontSize: compact ? '10px' : '11px',
      color: '#90a4ae',
    }).setOrigin(1, 0));

    if (drillable) {
      frame.add(scene.add.text(left + rowW - 8, y + (rowH - (compact ? 2 : 4)) / 2, '›', {
        fontFamily: 'Microsoft YaHei, sans-serif',
        fontSize: compact ? '14px' : '16px',
        color: '#b0bec5',
      }).setOrigin(1, 0.5));
      // 透明命中区放在最上层：默认 alpha 0，hover 才浮一层极淡白，不影响文字
      const hit = scene.add.rectangle(
        left + rowW / 2, y + (rowH - (compact ? 2 : 4)) / 2,
        rowW, rowH - (compact ? 2 : 4), COLORS.WHITE, 0,
      ).setInteractive({ useHandCursor: true });
      hit.on('pointerover', () => hit.setFillStyle(COLORS.WHITE, 0.06));
      hit.on('pointerout', () => hit.setFillStyle(COLORS.WHITE, 0));
      hit.on('pointerdown', () => onPick(r.key));
      frame.add(hit);
      hits.push({ source: r.key, x: left, y, w: rowW, h: rowH - (compact ? 2 : 4) });
    }
  });

  return hits;
}

/** 明细页的排版参数 */
export interface DamageDetailLayout {
  /** 行高（明细项通常一屏放不下，比总览更紧一档） */
  rowH: number;
  /** 列表可视区高度 */
  viewportH: number;
  /** 列表在容器内的起始 y（顶部留白之后） */
  listTop: number;
  compact: boolean;
}

/**
 * 算明细页排版。
 *
 * 顶部固定留白与总览一致，下面依次是「返回行 / 类名 / 该类总量」，再是列表。
 * 列表可视高 = 面板下半部剩余空间，由调用方据此决定要不要开滚动。
 */
export function layoutDamageDetail(layout: DamagePanelLayout): DamageDetailLayout {
  const compact = layout.compact;
  const totalBlockH = compact ? 62 : 68;
  const listTop = layout.headerH + totalBlockH;
  // 底部留 28px：与总览的 BOTTOM_PAD 同量级，正好让开 `halfH - 16` 的页脚提示
  const viewportH = Math.max(40, layout.height - listTop - 28);
  const rowH = compact ? 22 : 28;
  return { rowH, viewportH, listTop, compact };
}

/**
 * 把某一类的明细画出来。
 *
 * 分两个容器：
 * - `header`：返回按钮 / 占比 / 类名 / 总量，**不滚动也不进遮罩**；
 * - `list`：明细行，由调用方平移 `list.y` 实现滚动，并对它挂几何遮罩。
 *
 * 之所以拆开：滚动时整块内容上移会把顶部总量一起滚走，遮罩也只能盖住列表区。
 *
 * 百分比的分母是**该类总量**（不是总伤害）—— 进到这一页就是看类内构成。
 */
export function drawDamageDetailList(
  scene: Phaser.Scene,
  header: Phaser.GameObjects.Container,
  list: Phaser.GameObjects.Container,
  snap: DamageSnapshot,
  source: DamageSource,
  row: { color: number; label: string },
  frameWidth: number,
  layout: DamagePanelLayout,
  detail: DamageDetailLayout,
  onBack?: () => void,
): { contentH: number; viewportH: number; rowCount: number } {
  const halfW = frameWidth / 2;
  const left = -halfW + 22;
  const rowW = frameWidth - 44;
  const compact = detail.compact;
  const items = snap.details[source];
  const clsTotal = snap[source];
  const total = snap.total;
  const top = -layout.height / 2 + layout.headerH;

  // ---- 返回行：左「‹ 返回总览」，右「占总量 x% · N 项」 ----
  if (onBack) {
    const back = scene.add.text(left, top, '‹ 返回总览', {
      fontFamily: 'Microsoft YaHei, sans-serif',
      fontSize: compact ? '11px' : '12px',
      color: '#90a4ae',
    }).setInteractive({ useHandCursor: true });
    back.on('pointerover', () => back.setColor('#e8eef5'));
    back.on('pointerout', () => back.setColor('#90a4ae'));
    back.on('pointerdown', () => onBack());
    header.add(back);
  }
  const share = total > 0 ? (clsTotal / total) * 100 : 0;
  header.add(scene.add.text(left + rowW, top,
    `占总量 ${fmtNum(share, 1)}% · ${items.length} 项`, {
      fontFamily: 'Microsoft YaHei, sans-serif',
      fontSize: compact ? '10px' : '11px',
      color: '#90a4ae',
    }).setOrigin(1, 0));

  // ---- 类名 + 该类总量 ----
  header.add(scene.add.text(left, top + (compact ? 17 : 20), row.label, {
    fontFamily: 'Microsoft YaHei, sans-serif',
    fontSize: '11px',
    color: '#78909c',
  }));
  header.add(scene.add.text(left, top + (compact ? 29 : 33), fmtNum(Math.round(clsTotal)), {
    fontFamily: 'Microsoft YaHei, sans-serif',
    fontSize: compact ? '21px' : '25px',
    color: colorToStr(row.color),
    fontStyle: 'bold',
  }));

  // 分隔线：与总览的占比条同位置，视觉上是「同一块区域换了个内容」
  const divY = top + (compact ? 54 : 61);
  const divG = scene.add.graphics();
  divG.lineStyle(1, row.color, 0.24);
  divG.beginPath();
  divG.moveTo(left, divY);
  divG.lineTo(left + rowW, divY);
  divG.strokePath();
  header.add(divG);

  if (items.length === 0) {
    list.add(scene.add.text(left, 2, '本局尚未造成该类伤害', {
      fontFamily: 'Microsoft YaHei, sans-serif',
      fontSize: '12px',
      color: '#546e7a',
    }));
    return { contentH: 0, viewportH: detail.viewportH, rowCount: 0 };
  }

  const rowH = detail.rowH;
  const nameFont = compact ? 12 : 13;
  const valueFont = compact ? 13 : 14;
  const barG = scene.add.graphics();

  items.forEach((item: DamageDetailSnapshot, i: number) => {
    const y = i * rowH;
    barG.fillStyle(COLORS.WHITE, i % 2 === 0 ? 0.04 : 0.015);
    barG.fillRoundedRect(left, y, rowW, rowH - 3, 5);

    // 行内分享条：分母是**该类**总量
    const trackY = y + rowH - (compact ? 4 : 9);
    const trackH = compact ? 2 : 3;
    barG.fillStyle(COLORS.BLACK, 0.35);
    barG.fillRoundedRect(left + 8, trackY, rowW - 16, trackH, trackH / 2);
    if (clsTotal > 0 && item.value > 0) {
      barG.fillStyle(row.color, 0.9);
      barG.fillRoundedRect(left + 8, trackY, Math.max(2, (rowW - 16) * (item.value / clsTotal)), trackH, trackH / 2);
    }
  });
  list.add(barG);

  items.forEach((item: DamageDetailSnapshot, i: number) => {
    const y = i * rowH;
    const pct = clsTotal > 0 ? (item.value / clsTotal) * 100 : 0;
    list.add(scene.add.circle(left + 12, y + (compact ? 7 : 9), 2.5, row.color, 0.9));
    // 五行法术页显示当前等级：等级由快照注入，避免 UI 依赖 UpgradeSystem
    const levelText = source === 'spell' && item.level ? ` Lv.${item.level}` : '';
    list.add(scene.add.text(left + 22, y + (compact ? 0 : 2), item.label + levelText, {
      fontFamily: 'Microsoft YaHei, sans-serif',
      fontSize: `${nameFont}px`,
      color: '#e8eef5',
    }));
    list.add(scene.add.text(left + rowW - (compact ? 38 : 46), y + (compact ? 0 : 3),
      fmtNum(Math.round(item.value)), {
        fontFamily: 'Microsoft YaHei, sans-serif',
        fontSize: `${valueFont}px`,
        color: colorToStr(row.color),
        fontStyle: 'bold',
      }).setOrigin(1, 0));
    list.add(scene.add.text(left + rowW - 6, y + (compact ? 1 : 6), `${fmtNum(pct, 1)}%`, {
      fontFamily: 'Microsoft YaHei, sans-serif',
      fontSize: compact ? '10px' : '11px',
      color: '#90a4ae',
    }).setOrigin(1, 0));
  });

  return { contentH: items.length * rowH, viewportH: detail.viewportH, rowCount: items.length };
}

export { ROWS };
