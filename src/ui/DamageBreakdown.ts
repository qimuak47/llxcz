/**
 * 伤害统计明细渲染（局内二级菜单 / 战后明细面板共用）。
 *
 * 总览：全局 Boss / 非Boss 目标构成 + 目标筛选 + 五类来源。
 * 明细：每项一行两段式，第一行总量/类内占比，第二行 Boss / 非Boss 构成。
 * 这里只读 `DamageSnapshot`，不读场景状态；口径与配色保持单一来源。
 */
import Phaser from 'phaser';
import { COLORS, COLOR_STR } from '../utils/colors';
import { fmtNum } from '../utils/format';
import { colorToStr, PanelFrame } from './PanelFrame';
import { spellElementOf } from '../systems/UpgradeSystem';
import { ELEMENT_COLOR_STR } from '../systems/ElementSystem';
import { emblemTexture } from '../entities/ElementEmblem';
import {
  DAMAGE_SOURCE_LABELS, DamageSnapshot, DamageSource, DamageDetailSnapshot,
  DamageTargetClass,
} from '../systems/DamageStats';

import { FONT_SANS } from './LacquerStyle';
import { CINE_GOLD, CINE_GOLD_HEX, CINE_BRIGHT_GOLD, paintChamfer } from './CinematicStyle';
const FONT = FONT_SANS;

/** 目标维度专用色：朱砂 / 素灰，避免荧光红与冷蓝灰跳色。 */
const TARGET_COLORS = { boss: 0xc94f3a, nonBoss: 0x7d7a72 } as const;
const TARGET_COLOR_STR = { boss: '#d98a78', nonBoss: '#a39c8d' } as const;

/**
 * 五类来源展示色：墨金谱系的五色（鎏金 / 青玉 / 紫晶 / 朱砂 / 素灰）。
 * 旧版用了 LIGHTNING(0xffeb3b 柠檬黄)、MAGNETIC(0x7c4dff 电光紫)、DANGER(0xff5252 荧光红)，
 * 在石碑暗底上又亮又刺眼，与鎏金标题和切角金线不同频。
 */
const ROWS: { key: DamageSource; color: number }[] = [
  { key: 'basic', color: 0xd4aa5c },
  { key: 'spell', color: 0x6fa89e },
  { key: 'treasure', color: 0xb68cc9 },
  { key: 'spirit', color: 0xd4624c },
  { key: 'other', color: 0xa8a092 },
];

export type DamageTargetFilter = 'all' | DamageTargetClass;

const TARGET_FILTERS: { key: DamageTargetFilter; label: string }[] = [
  { key: 'all', label: '全部' },
  { key: 'boss', label: 'Boss' },
  { key: 'nonBoss', label: '非Boss' },
];

export interface DamageRowRect {
  source: DamageSource;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface DamagePanelLayout {
  height: number;
  compact: boolean;
  rowH: number;
  totalBlockH: number;
  /** 五类来源占比条高度；紧凑档不画 */
  barBlockH: number;
  /** 目标构成条 + 筛选页签高度；紧凑档保留 */
  targetBlockH: number;
  headerH: number;
  bottomPad: number;
}

const HEADER_H = 78;
const BOTTOM_PAD = 28;

/** 构造 PanelFrame 与绘制必须共用同一份返回值。 */
export function layoutDamagePanel(
  availH: number,
  rowCount = ROWS.length,
): DamagePanelLayout {
  const compact = availH < 350;
  const totalBlockH = compact ? 34 : 46;
  const barBlockH = compact ? 0 : 24;
  const targetBlockH = compact ? 30 : 52;
  const rowH = compact
    ? Phaser.Math.Clamp(
      Math.floor((availH - HEADER_H - totalBlockH - barBlockH - targetBlockH - BOTTOM_PAD) / rowCount),
      18, 23,
    )
    : 34;
  const height = Math.min(
    availH,
    HEADER_H + totalBlockH + barBlockH + targetBlockH + rowH * rowCount + BOTTOM_PAD,
  );
  return {
    height, compact, rowH, totalBlockH, barBlockH, targetBlockH,
    headerH: HEADER_H, bottomPad: BOTTOM_PAD,
  };
}

/** 双段目标条；两段比例固定以传入的 targetTotal 为分母。 */
function paintTargetBar(
  g: Phaser.GameObjects.Graphics,
  x: number,
  y: number,
  w: number,
  h: number,
  boss: number,
  targetTotal: number,
): void {
  g.fillStyle(0x05080a, 0.6);
  g.fillRect(x, y, w, h);
  if (targetTotal > 0) {
    const bossW = Phaser.Math.Clamp(w * boss / targetTotal, 0, w);
    g.fillStyle(TARGET_COLORS.boss, 0.92);
    if (bossW > 0) g.fillRect(x, y, bossW, h);
    g.fillStyle(TARGET_COLORS.nonBoss, 0.85);
    if (w - bossW > 0) g.fillRect(x + bossW, y, w - bossW, h);
  }
  g.lineStyle(1, CINE_GOLD_HEX, 0.25);
  g.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
}

/**
 * 总览。目标占比条始终显示全局构成；筛选只改变总伤害与五类来源值。
 * 返回来源行命中区域，筛选按钮由本函数自行接线。
 */
export function drawDamageBreakdown(
  scene: Phaser.Scene,
  frame: PanelFrame,
  snap: DamageSnapshot,
  layout: DamagePanelLayout,
  onPick?: (source: DamageSource) => void,
  filter: DamageTargetFilter = 'all',
  onFilter?: (filter: DamageTargetFilter) => void,
): DamageRowRect[] {
  const hw = frame.halfW;
  const hh = frame.halfH;
  const left = -hw + 22;
  const rowW = frame.width - 44;
  const contentTop = -hh + layout.headerH;
  const compact = layout.compact;
  const rowH = layout.rowH;
  const hits: DamageRowRect[] = [];
  const total = filter === 'all' ? snap.total : snap.byTarget[filter].total;
  const sourceValue = (source: DamageSource): number => (
    filter === 'all' ? snap[source] : snap.byTarget[filter][source]
  );
  const totalLabel = filter === 'all' ? '总伤害' : filter === 'boss' ? 'Boss 伤害' : '非Boss 伤害';

  frame.add(scene.add.text(left, contentTop, totalLabel, {
    fontFamily: FONT, fontSize: '11px', color: '#a39c8d',
  }));
  frame.add(scene.add.text(left, contentTop + (compact ? 13 : 15), fmtNum(Math.round(total)), {
    fontFamily: FONT, fontSize: compact ? '23px' : '30px',
    color: CINE_BRIGHT_GOLD, fontStyle: 'bold',
  }));
  if (total <= 0) {
    frame.add(scene.add.text(left + rowW, contentTop + 8, '暂无该类伤害', {
      fontFamily: FONT, fontSize: '12px', color: '#7d7a72',
    }).setOrigin(1, 0));
  } else if (onPick) {
    frame.add(scene.add.text(left + rowW, contentTop + 8, '点击分类查看明细 ›', {
      fontFamily: FONT, fontSize: '11px', color: '#a39c8d',
    }).setOrigin(1, 0));
  }

  // ---- 五类来源总占比（紧凑档让位给目标条） ----
  const barY = contentTop + layout.totalBlockH;
  const barH = compact ? 0 : 10;
  if (barH > 0) {
    const barG = scene.add.graphics();
    barG.fillStyle(0x05080a, 0.6);
    barG.fillRect(left, barY, rowW, barH);
    if (total > 0) {
      let acc = 0;
      for (const r of ROWS) {
        const v = sourceValue(r.key);
        if (v <= 0) continue;
        const segW = rowW * (v / total);
        barG.fillStyle(r.color, 0.94);
        barG.fillRect(left + acc, barY, Math.max(1, segW - 2), barH);
        acc += segW;
      }
    }
    barG.lineStyle(1, CINE_GOLD_HEX, 0.3);
    barG.strokeRect(left + 0.5, barY + 0.5, rowW - 1, barH - 1);
    frame.add(barG);
  }

  // ---- 全局目标构成 + 来源筛选 ----
  const targetY = barY + barH + (compact ? 8 : 14);
  const targetG = scene.add.graphics();
  // 图形先入容器：页签底色/目标条不能盖住后加入的文字与命中区。
  frame.add(targetG);
  const tabW = compact ? 70 : 74;
  const tabH = compact ? 16 : 19;
  const tabGap = 6;
  TARGET_FILTERS.forEach((f, i) => {
    const active = filter === f.key;
    const x = left + i * (tabW + tabGap);
    paintChamfer(targetG, x, targetY, tabW, tabH, {
      cut: 4,
      fill: active ? 0x2a2318 : 0x0b0f10,
      fillAlpha: active ? 0.95 : 0.72,
      stroke: CINE_GOLD_HEX,
      strokeAlpha: active ? 0.85 : 0.26,
      lineWidth: active ? 1.2 : 1,
      shadow: false,
    });
    const tab = scene.add.text(x + tabW / 2, targetY + tabH / 2, f.label, {
      fontFamily: FONT, fontSize: compact ? '10px' : '11px',
      color: active ? CINE_BRIGHT_GOLD : '#a39c8d',
      fontStyle: active ? 'bold' : 'normal',
    }).setOrigin(0.5);
    frame.add(tab);
    if (onFilter) {
      const hit = scene.add.rectangle(x + tabW / 2, targetY + tabH / 2, tabW, tabH, COLORS.WHITE, 0)
        .setInteractive({ useHandCursor: true });
      hit.on('pointerdown', () => onFilter(f.key));
      frame.add(hit);
    }
  });
  const bossValue = snap.byTarget.boss.total;
  const nonBossValue = snap.byTarget.nonBoss.total;
  if (!compact) {
    // 页签底 targetY+19 → 标签顶 targetY+23（净距 4px）→ 标签底 ≈targetY+36 → 条顶 targetY+40（净距 ≥4px）
    const labelY = targetY + 23;
    frame.add(scene.add.text(left, labelY, `Boss ${fmtNum(snap.total > 0 ? bossValue / snap.total * 100 : 0, 1)}%`, {
      fontFamily: FONT, fontSize: '11px', color: TARGET_COLOR_STR.boss,
    }));
    frame.add(scene.add.text(left + rowW, labelY, `非Boss ${fmtNum(snap.total > 0 ? nonBossValue / snap.total * 100 : 0, 1)}%`, {
      fontFamily: FONT, fontSize: '11px', color: TARGET_COLOR_STR.nonBoss,
    }).setOrigin(1, 0));
  }
  const targetBarY = targetY + (compact ? 18 : 40);
  paintTargetBar(targetG, left, targetBarY, rowW, compact ? 5 : 7, bossValue, snap.total);

  // ---- 五类来源行 ----
  const listTop = targetY + layout.targetBlockH;
  const nameFont = compact ? 12 : 13;
  const valueFont = compact ? 13 : 14;
  const rowG = scene.add.graphics();
  ROWS.forEach((r, i) => {
    const y = listTop + i * rowH;
    paintChamfer(rowG, left, y, rowW, rowH - (compact ? 2 : 4), {
      cut: 4,
      fill: 0x0b0f10,
      fillAlpha: i % 2 === 0 ? 0.45 : 0.24,
      stroke: CINE_GOLD_HEX,
      strokeAlpha: 0.1,
      lineWidth: 1,
      shadow: false,
    });
    const trackY = y + rowH - (compact ? 5 : 11);
    const trackH = compact ? 3 : 4;
    rowG.fillStyle(0x05080a, 0.65);
    rowG.fillRect(left + 8, trackY, rowW - 16, trackH);
    const v = sourceValue(r.key);
    if (v > 0 && total > 0) {
      rowG.fillStyle(r.color, 0.92);
      rowG.fillRect(left + 8, trackY, Math.max(2, (rowW - 16) * (v / total)), trackH);
    }
  });
  frame.add(rowG);

  ROWS.forEach((r, i) => {
    const y = listTop + i * rowH;
    const v = sourceValue(r.key);
    const pct = total > 0 ? (v / total) * 100 : 0;
    const hasDetail = v > 0 && snap.details[r.key].length > 0;
    frame.add(scene.add.circle(left + 12, y + (compact ? 8 : 10), 3, r.color, 0.95));
    frame.add(scene.add.text(left + 22, y + (compact ? 1 : 3), DAMAGE_SOURCE_LABELS[r.key], {
      fontFamily: FONT, fontSize: `${nameFont}px`, color: '#e8e0cf',
    }));
    const drillable = !!onPick && hasDetail;
    frame.add(scene.add.text(left + rowW - (drillable ? (compact ? 52 : 60) : (compact ? 40 : 48)),
      y + (compact ? 1 : 4), fmtNum(Math.round(v)), {
        fontFamily: FONT, fontSize: `${valueFont}px`,
        color: colorToStr(r.color), fontStyle: 'bold',
      }).setOrigin(1, 0));
    frame.add(scene.add.text(left + rowW - (drillable ? 22 : 8), y + (compact ? 2 : 8), `${fmtNum(pct, 1)}%`, {
      fontFamily: FONT, fontSize: compact ? '10px' : '11px', color: '#a39c8d',
    }).setOrigin(1, 0));
    if (drillable) {
      frame.add(scene.add.text(left + rowW - 8, y + (rowH - (compact ? 2 : 4)) / 2, '›', {
        fontFamily: FONT, fontSize: compact ? '14px' : '16px', color: CINE_GOLD,
      }).setOrigin(1, 0.5));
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

export interface DamageDetailLayout {
  rowH: number;
  viewportH: number;
  listTop: number;
  compact: boolean;
}

/** 顶部增加一条类级目标构成，为下面每个法术提供比较基准。 */
export function layoutDamageDetail(layout: DamagePanelLayout): DamageDetailLayout {
  const compact = layout.compact;
  const totalBlockH = compact ? 94 : 106;
  const listTop = layout.headerH + totalBlockH;
  const viewportH = Math.max(40, layout.height - listTop - BOTTOM_PAD);
  const rowH = compact ? 38 : 46;
  return { rowH, viewportH, listTop, compact };
}

/**
 * 明细页固定展示全部目标：类内占比分母为类总量，目标占比分母为该项总量。
 * 顶部不滚动，列表单独平移并挂几何遮罩。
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
  const left = -frameWidth / 2 + 22;
  const rowW = frameWidth - 44;
  const compact = detail.compact;
  const items = snap.details[source];
  const clsTotal = snap[source];
  const top = -layout.height / 2 + layout.headerH;

  if (onBack) {
    const back = scene.add.text(left, top, '‹ 返回总览', {
      fontFamily: FONT, fontSize: compact ? '11px' : '12px', color: CINE_GOLD,
    }).setInteractive({ useHandCursor: true });
    back.on('pointerover', () => back.setColor(CINE_BRIGHT_GOLD));
    back.on('pointerout', () => back.setColor(CINE_GOLD));
    back.on('pointerdown', () => onBack());
    header.add(back);
  }
  const share = snap.total > 0 ? (clsTotal / snap.total) * 100 : 0;
  header.add(scene.add.text(left + rowW, top,
    `占总量 ${fmtNum(share, 1)}% · ${items.length} 项`, {
      fontFamily: FONT, fontSize: compact ? '10px' : '11px', color: '#a39c8d',
    }).setOrigin(1, 0));
  header.add(scene.add.text(left, top + (compact ? 15 : 18), row.label, {
    fontFamily: FONT, fontSize: '11px', color: '#a39c8d',
  }));
  header.add(scene.add.text(left, top + (compact ? 30 : 34), fmtNum(Math.round(clsTotal)), {
    fontFamily: FONT, fontSize: compact ? '21px' : '25px',
    color: CINE_BRIGHT_GOLD, fontStyle: 'bold',
  }));

  const clsBoss = items.reduce((sum, item) => sum + item.boss, 0);
  const clsNonBoss = items.reduce((sum, item) => sum + item.nonBoss, 0);
  const bossPct = clsTotal > 0 ? clsBoss / clsTotal * 100 : 0;
  const targetLabelY = top + (compact ? 57 : 64);
  header.add(scene.add.text(left, targetLabelY, `Boss ${fmtNum(bossPct, 1)}%`, {
    fontFamily: FONT, fontSize: '10px', color: TARGET_COLOR_STR.boss,
  }));
  header.add(scene.add.text(left + rowW, targetLabelY, `非Boss ${fmtNum(clsTotal > 0 ? clsNonBoss / clsTotal * 100 : 0, 1)}%`, {
    fontFamily: FONT, fontSize: '10px', color: TARGET_COLOR_STR.nonBoss,
  }).setOrigin(1, 0));
  const targetG = scene.add.graphics();
  paintTargetBar(targetG, left, targetLabelY + 15, rowW, compact ? 4 : 5, clsBoss, clsTotal);
  header.add(targetG);
  const divY = top + (compact ? 85 : 95);
  const divG = scene.add.graphics();
  divG.lineStyle(1, row.color, 0.24);
  divG.beginPath(); divG.moveTo(left, divY); divG.lineTo(left + rowW, divY); divG.strokePath();
  header.add(divG);

  if (items.length === 0) {
    list.add(scene.add.text(left, 2, '本局尚未造成该类伤害', {
      fontFamily: FONT, fontSize: '12px', color: '#7d7a72',
    }));
    return { contentH: 0, viewportH: detail.viewportH, rowCount: 0 };
  }

  const rowH = detail.rowH;
  const nameFont = compact ? 12 : 13;
  const valueFont = compact ? 13 : 14;
  const barG = scene.add.graphics();
  items.forEach((item, i) => {
    const y = i * rowH;
    paintChamfer(barG, left, y, rowW, rowH - 3, {
      cut: 4, fill: 0x0b0f10, fillAlpha: i % 2 === 0 ? 0.42 : 0.22,
      stroke: CINE_GOLD_HEX, strokeAlpha: 0.1, lineWidth: 1, shadow: false,
    });
    // 单行类内占比细条：下方单独一行写 Boss/非Boss 百分比，不再把文字叠在目标条上。
    const shareY = y + (compact ? 17 : 21);
    barG.fillStyle(0x05080a, 0.65);
    barG.fillRect(left + 8, shareY, rowW - 16, 2);
    if (clsTotal > 0 && item.value > 0) {
      barG.fillStyle(row.color, 0.88);
      barG.fillRect(left + 8, shareY, Math.max(2, (rowW - 16) * (item.value / clsTotal)), 2);
    }
  });
  list.add(barG);

  items.forEach((item: DamageDetailSnapshot, i: number) => {
    const y = i * rowH;
    const pct = clsTotal > 0 ? (item.value / clsTotal) * 100 : 0;
    const itemBossPct = item.value > 0 ? item.boss / item.value * 100 : 0;
    const itemNonBossPct = item.value > 0 ? item.nonBoss / item.value * 100 : 0;
    const itemEl = source === 'spell' ? spellElementOf(item.key) : 'none';
    const emblemTex = itemEl !== 'none' ? emblemTexture(scene, itemEl) : null;
    if (emblemTex) {
      // v1.2.41：五行法术用统一五行纹章替代色点，形状 + 颜色双区分
      list.add(scene.add.image(left + 12, y + (compact ? 8 : 10), emblemTex)
        .setDisplaySize(compact ? 13 : 15, compact ? 13 : 15));
    } else {
      list.add(scene.add.circle(left + 12, y + (compact ? 8 : 10), 2.5, row.color, 0.9));
    }
    const levelText = source === 'spell' && item.level ? ` Lv.${item.level}` : '';
    // 五行法术明细的条目名用对应五行主色，一眼能看出是哪一系的伤害
    const labelColor = source === 'spell'
      ? (ELEMENT_COLOR_STR[itemEl] ?? '#e8eef5')
      : '#e8eef5';
    list.add(scene.add.text(left + (emblemTex ? 24 : 22), y + (compact ? 1 : 3), item.label + levelText, {
      fontFamily: FONT, fontSize: `${nameFont}px`, color: labelColor === '#e8eef5' ? '#e8e0cf' : labelColor,
    }));
    list.add(scene.add.text(left + rowW - (compact ? 74 : 84), y + (compact ? 1 : 3),
      fmtNum(Math.round(item.value)), {
        fontFamily: FONT, fontSize: `${valueFont}px`,
        color: colorToStr(row.color), fontStyle: 'bold',
      }).setOrigin(1, 0));
    list.add(scene.add.text(left + rowW - 12, y + (compact ? 2 : 4), `${fmtNum(pct, 1)}%`, {
      fontFamily: FONT, fontSize: '10px', color: '#a39c8d',
    }).setOrigin(1, 0));
    const labelY = y + (compact ? 21 : 27);
    list.add(scene.add.text(left + 12, labelY, `Boss ${fmtNum(itemBossPct, 1)}%`, {
      fontFamily: FONT, fontSize: '9px', color: TARGET_COLOR_STR.boss,
    }));
    list.add(scene.add.text(left + rowW - 12, labelY, `非Boss ${fmtNum(itemNonBossPct, 1)}%`, {
      fontFamily: FONT, fontSize: '9px', color: TARGET_COLOR_STR.nonBoss,
    }).setOrigin(1, 0));
  });

  return { contentH: items.length * rowH, viewportH: detail.viewportH, rowCount: items.length };
}

export { ROWS };
