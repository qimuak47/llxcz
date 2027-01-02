/**
 * 玄墨金漆 HUD（方案 A ·「一统碑铭」）。
 *
 * 把原先散在左上角的「名字 / 胶囊血条 / 悬空 Lv 徽章 / 细经验条」和右上角的
 * 「计时 / 击杀 / 灵钱纯文字」收拢成**一块切角墨玉名牌**：
 *   朱漆「雷」字名章 → 宋体名号 + 切角金签等级 → 带 25% 刻度线的血条
 *   → 细金经验条（含流光点）→ 竖线 → 时间 / 击杀 / 灵钱竖栏。
 * 天劫倒计时改成**赤底金框碑牌**（剩余时间条），竖屏缩为紧凑款并常驻右上。
 *
 * 全部静态几何都用 Canvas 烘焙成纹理（渐变 / 投影只有 Canvas 支持），
 * 动态部分（血条填充 / 经验填充 / 文字）才用 Graphics + Text，
 * 与主菜单、石碑面板是同一套「暗石 + 暖金细线 + 切角」语言。
 */
import Phaser from 'phaser';
import { COLORS } from '../utils/colors';
import { formatTime } from '../utils/format';
import { bakeArt, bakeShapes, bakeCanvasTexture } from '../utils/artCache';
import { RENDER_SCALE } from '../utils/render';
import { UI_DEPTH } from '../utils/depth';
import { coinTexture } from './ShopPanel';

import {
  FONT_SANS, FONT_SERIF, PLATE_PAD,
  PLATE_INK, PLATE_RED_ACTIVE as PLATE_RED_URGENT,
  chamferPath, bakePlate,
} from './LacquerStyle';

const SANS = FONT_SANS;
/** 与主菜单标题同谱系的宋体回退栈（设备缺字时逐级退回系统衬线） */
export const HUD_SERIF = FONT_SERIF;

const GOLD = 0xc9a86a;
const GOLD_BRIGHT = 0xf0d49a;
const GOLD_STR = '#f0d49a';
const IVORY_STR = '#f5ecd6';

const SEAL_PAD = 4;

/** 朱漆「雷」字名章底板 */
function bakeSeal(scene: Phaser.Scene, size: number): string {
  const ss = RENDER_SCALE >= 2 ? 2 : 1;
  const pad = SEAL_PAD;
  return bakeCanvasTexture(
    scene, `hud/seal/${size}/${ss}`,
    Math.round((size + pad * 2) * ss), Math.round((size + pad * 2) * ss),
    (ctx) => {
      ctx.scale(ss, ss);
      ctx.translate(pad, pad);

      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,0.5)';
      ctx.shadowBlur = 4;
      ctx.shadowOffsetY = 1.5;
      const cut = Math.round(size * 0.13);
      chamferPath(ctx, 0.5, 0.5, size - 1, size - 1, cut);
      const g = ctx.createLinearGradient(0, 0, size, size);
      g.addColorStop(0, '#b53220');
      g.addColorStop(0.55, '#8c2115');
      g.addColorStop(1, '#5e120c');
      ctx.fillStyle = g;
      ctx.fill();
      ctx.restore();

      // 顶部高光
      ctx.save();
      chamferPath(ctx, 1.4, 1.4, size - 2.8, size - 2.8, Math.max(2, cut - 0.8));
      ctx.clip();
      const gh = ctx.createLinearGradient(0, 0, 0, size * 0.5);
      gh.addColorStop(0, 'rgba(255,214,170,0.22)');
      gh.addColorStop(1, 'rgba(255,214,170,0)');
      ctx.fillStyle = gh;
      ctx.fillRect(0, 0, size, size * 0.5);
      ctx.restore();

      // 金边
      chamferPath(ctx, 1.6, 1.6, size - 3.2, size - 3.2, Math.max(2, cut - 1));
      ctx.strokeStyle = 'rgba(240,212,154,0.82)';
      ctx.lineWidth = 1.1;
      ctx.stroke();
    },
  );
}

/** 血条轨道（凹槽 + 内描边）：静态烘焙，刻度单独画在上面 */
function bakeHpTrack(scene: Phaser.Scene, w: number, h: number): string {
  return bakeShapes(scene, `hud/hp-track/${w}x${h}`, w, h, 0, 0, (g) => {
    g.fillStyle(0x0b0e10, 0.95);
    g.fillRect(0, 0, w, h);
    g.fillStyle(0x050708, 1);
    g.fillRect(1.5, 1.5, w - 3, h - 3);
    g.lineStyle(1, GOLD_BRIGHT, 0.22);
    g.strokeRect(0.5, 0.5, w - 1, h - 1);
  });
}

/** 经验条轨道 */
function bakeXpTrack(scene: Phaser.Scene, w: number, h: number): string {
  return bakeShapes(scene, `hud/xp-track/${w}x${h}`, w, h, 0, 0, (g) => {
    g.fillStyle(0x0b0e10, 0.95);
    g.fillRect(0, 0, w, h);
    g.fillStyle(0x15191a, 1);
    g.fillRect(1, 1, w - 2, h - 2);
    g.lineStyle(1, GOLD_BRIGHT, 0.16);
    g.strokeRect(0.5, 0.5, w - 1, h - 1);
  });
}

/** 低血脉动柔光（红色光晕，包住血条四周） */
function bakeHpGlow(scene: Phaser.Scene, w: number, h: number): string {
  const pad = 8;
  const ss = RENDER_SCALE >= 2 ? 2 : 1;
  return bakeCanvasTexture(
    scene, `hud/hp-glow/${w}x${h}/${ss}`,
    Math.round((w + pad * 2) * ss), Math.round((h + pad * 2) * ss),
    (ctx) => {
      ctx.scale(ss, ss);
      ctx.translate(pad, pad);
      ctx.shadowColor = 'rgba(255,72,48,0.9)';
      ctx.shadowBlur = 9;
      ctx.fillStyle = 'rgba(255,72,48,0.55)';
      ctx.fillRect(0, 0, w, h);
    },
  );
}

/** HUD 竖栏三枚小图标（白色描线，使用时按语义 tint） */
function iconTexture(scene: Phaser.Scene, kind: 'time' | 'kill'): string {
  // v2：单剑斜线在 11~13px 下极像分数斜杠「/」（与上一行时间拼成 0:00 / 0），改成对称交叉双剑
  return bakeArt(scene, `hud/ic/${kind}/v2`, 32, (g, cx, cy) => {
    if (kind === 'time') {
      g.lineStyle(2.8, COLORS.WHITE, 0.96);
      // 日晷 / 钟表：圆盘 + 指针
      g.strokeCircle(cx, cy, 10);
      g.lineBetween(cx, cy - 6, cx, cy);
      g.lineBetween(cx, cy, cx + 5, cy + 3);
    } else {
      // 交叉双剑：两条对角线构成 X，左右对称，缩到 12px 也不会读成斜杠
      g.lineStyle(3.2, COLORS.WHITE, 0.96);
      g.lineBetween(cx - 7, cy + 5, cx + 7, cy - 8);
      g.lineBetween(cx + 7, cy + 5, cx - 7, cy - 8);
      g.lineStyle(2.8, COLORS.WHITE, 0.96);
      g.lineBetween(cx - 9.5, cy + 0.5, cx - 4, cy + 6.5);
      g.lineBetween(cx + 4, cy + 6.5, cx + 9.5, cy + 0.5);
      g.fillStyle(COLORS.WHITE, 0.96);
      g.fillCircle(cx - 8, cy + 7.5, 1.8);
      g.fillCircle(cx + 8, cy + 7.5, 1.8);
    }
  });
}

/* ------------------------------------------------------------------ */
/* 名牌（HUD 左上）                                                    */
/* ------------------------------------------------------------------ */

export interface HudNameplateData {
  hp: number;
  maxHp: number;
  xp: number;
  xpToNext: number;
  level: number;
  time: number;
  kills: number;
  coin: number;
}

export interface HudNameplateHandle {
  portrait: boolean;
  width: number;
  height: number;
  setPosition(x: number, y: number): void;
  update(d: HudNameplateData): void;
  tick(dt: number): void;
  destroy(): void;
}

interface PlateMetrics {
  W: number; H: number; cut: number;
  padL: number; padT: number; padR: number; padB: number;
  seal: number; gap: number; hpW: number; hpH: number; xpGap: number; xpH: number;
  nameFs: number; nameRowH: number; hpTextFs: number;
  statFs: number; statRowH: number; statGap: number; ic: number; statsW: number;
  tagFs: number; tagH: number; tagPadX: number; tagGap: number;
}

/** 两套尺寸：横屏宽名牌 / 竖屏窄名牌（字体同步收一档，绝不 setScale 糊字） */
function metricsFor(portrait: boolean): PlateMetrics {
  if (portrait) {
    return {
      // 宽仍锁 222：与 106 宽的紧凑天劫牌同排，360 宽安卓机也能留出 12px 以上间距；
      // 改为加高到 62、血条略收至 100，换取右栏 13px 行高（>12px 图标）与 11px 血条数字
      W: 222, H: 62, cut: 8,
      padL: 7, padT: 7, padR: 8, padB: 7,
      seal: 34, gap: 7, hpW: 100, hpH: 13, xpGap: 3, xpH: 4,
      nameFs: 15, nameRowH: 17, hpTextFs: 11,
      statFs: 11, statRowH: 13, statGap: 4, ic: 12, statsW: 42,
      tagFs: 10, tagH: 15, tagPadX: 5, tagGap: 5,
    };
  }
  return {
    W: 360, H: 69, cut: 11,
    padL: 10, padT: 9, padR: 12, padB: 9,
    seal: 44, gap: 10, hpW: 206, hpH: 15, xpGap: 4, xpH: 5,
    nameFs: 18, nameRowH: 20, hpTextFs: 12,
    statFs: 13, statRowH: 14, statGap: 4, ic: 13, statsW: 54,
    tagFs: 11, tagH: 18, tagPadX: 6, tagGap: 8,
  };
}

export function createHudNameplate(
  scene: Phaser.Scene, portrait: boolean,
): HudNameplateHandle {
  const M = metricsFor(portrait);
  const root = scene.add.container(0, 0).setDepth(UI_DEPTH.GUIDE);

  // 1. 漆板底板
  const plateTex = bakePlate(
    scene, `hud/plate/${portrait ? 'p' : 'l'}/${M.W}x${M.H}`, M.W, M.H, M.cut, PLATE_INK,
  );
  // 烘焙纹理按超采样倍率放大过：必须用 setDisplaySize 缩回逻辑尺寸（DPR≥2 设备上才不糊也不错位）
  const plateImg = scene.add.image(-PLATE_PAD, -PLATE_PAD, plateTex)
    .setOrigin(0, 0)
    .setDisplaySize(M.W + PLATE_PAD * 2, M.H + PLATE_PAD * 2);
  root.add(plateImg);

  // 2. 朱漆名章
  const sealX = 1.5 + M.padL;
  const sealY = (M.H - M.seal) / 2;
  const sealImg = scene.add.image(sealX - SEAL_PAD, sealY - SEAL_PAD, bakeSeal(scene, M.seal))
    .setOrigin(0, 0)
    .setDisplaySize(M.seal + SEAL_PAD * 2, M.seal + SEAL_PAD * 2);
  root.add(sealImg);
  const sealTxt = scene.add.text(sealX + M.seal / 2, sealY + M.seal / 2 + 0.5, '雷', {
    fontFamily: HUD_SERIF,
    fontSize: `${Math.round(M.seal * 0.5)}px`,
    color: '#fbeed2',
    fontStyle: 'bold',
    shadow: { offsetX: 0, offsetY: 1, color: 'rgba(30,4,2,0.75)', blur: 0, fill: true },
  }).setOrigin(0.5);
  root.add(sealTxt);

  // 3. 名号 + 等级金签
  const mainX = sealX + M.seal + M.gap;
  const mainTop = (M.H - (M.nameRowH + M.xpGap + M.hpH + M.xpGap + M.xpH)) / 2;
  const nameY = mainTop + M.nameRowH / 2;
  const nameText = scene.add.text(mainX, nameY, '老雷', {
    fontFamily: HUD_SERIF,
    fontSize: `${M.nameFs}px`,
    color: IVORY_STR,
    fontStyle: 'bold',
    shadow: { offsetX: 0, offsetY: 1, color: 'rgba(0,0,0,0.65)', blur: 0, fill: true },
  }).setOrigin(0, 0.5);
  root.add(nameText);

  const tagX = mainX + nameText.width + M.tagGap;
  const tagG = scene.add.graphics();
  root.add(tagG);
  const levelText = scene.add.text(tagX + 20, nameY + 0.5, 'Lv.1', {
    fontFamily: SANS,
    fontSize: `${M.tagFs}px`,
    color: GOLD_STR,
    fontStyle: 'bold',
  }).setOrigin(0.5);
  root.add(levelText);
  let lastLevelText = '';
  const paintLevelTag = (): void => {
    const w = Math.max(portrait ? 30 : 38, Math.ceil(levelText.width) + M.tagPadX * 2);
    const h = M.tagH;
    const x = tagX;
    const y = nameY - h / 2;
    const cut = 4;
    levelText.setX(x + w / 2);
    tagG.clear();
    tagG.fillStyle(0x574526, 0.55);
    tagG.fillPoints([
      new Phaser.Geom.Point(x + cut, y), new Phaser.Geom.Point(x + w, y),
      new Phaser.Geom.Point(x + w, y + h - cut), new Phaser.Geom.Point(x + w - cut, y + h),
      new Phaser.Geom.Point(x, y + h), new Phaser.Geom.Point(x, y + cut),
    ], true);
    tagG.lineStyle(1, GOLD, 0.9);
    tagG.strokePoints([
      new Phaser.Geom.Point(x + cut, y), new Phaser.Geom.Point(x + w, y),
      new Phaser.Geom.Point(x + w, y + h - cut), new Phaser.Geom.Point(x + w - cut, y + h),
      new Phaser.Geom.Point(x, y + h), new Phaser.Geom.Point(x, y + cut),
    ], true, true);
  };

  // 4. 血条：低血光晕 → 轨道 → 填充 → 高光 → 刻度 → 数值
  const hpX = mainX;
  const hpY = mainTop + M.nameRowH + M.xpGap;
  const hpGlow = scene.add.image(hpX - 8, hpY - 8, bakeHpGlow(scene, M.hpW, M.hpH))
    .setOrigin(0, 0).setAlpha(0)
    .setDisplaySize(M.hpW + 16, M.hpH + 16);
  root.add(hpGlow);
  const hpTrack = scene.add.image(hpX, hpY, bakeHpTrack(scene, M.hpW, M.hpH)).setOrigin(0, 0);
  root.add(hpTrack);
  const hpFillGfx = scene.add.graphics();
  const hpGlossGfx = scene.add.graphics();
  root.add(hpFillGfx);
  root.add(hpGlossGfx);
  // 25% 刻度线（压在填充之上，形成「四格碑刻」感）
  const hpTicksGfx = scene.add.graphics();
  hpTicksGfx.fillStyle(0x000000, 0.28);
  for (const f of [0.25, 0.5, 0.75]) {
    const tx = Math.round(hpX + 1.5 + (M.hpW - 3) * f);
    hpTicksGfx.fillRect(tx, hpY + 1.5, 1, M.hpH - 3);
  }
  hpTicksGfx.fillStyle(0xffffff, 0.08);
  for (const f of [0.25, 0.5, 0.75]) {
    const tx = Math.round(hpX + 1.5 + (M.hpW - 3) * f) + 1;
    hpTicksGfx.fillRect(tx, hpY + 1.5, 0.6, M.hpH - 3);
  }
  root.add(hpTicksGfx);
  const hpBarText = scene.add.text(hpX + M.hpW / 2, hpY + M.hpH / 2 + 0.5, '', {
    fontFamily: SANS,
    fontSize: `${M.hpTextFs}px`,
    color: '#fff6e8',
    fontStyle: 'bold',
    stroke: '#160707',
    strokeThickness: 2,
  }).setOrigin(0.5);
  root.add(hpBarText);

  // 5. 细金经验条 + 流光点
  const xpX = mainX;
  const xpY = hpY + M.hpH + M.xpGap;
  const xpTrack = scene.add.image(xpX, xpY, bakeXpTrack(scene, M.hpW, M.xpH)).setOrigin(0, 0);
  root.add(xpTrack);
  const xpFillGfx = scene.add.graphics();
  root.add(xpFillGfx);
  const xpFlowGlow = scene.add.circle(0, xpY + M.xpH / 2, M.xpH * 0.85, 0xfff1cf, 0.24)
    .setVisible(false);
  const xpFlowDot = scene.add.circle(0, xpY + M.xpH / 2, Math.max(1.4, M.xpH * 0.36), 0xfff8e8, 0.95)
    .setVisible(false);
  root.add(xpFlowGlow);
  root.add(xpFlowDot);

  // 6. 竖分割线
  const divX = xpX + M.hpW + M.gap;
  const divGfx = scene.add.graphics();
  const divH = M.H - Math.max(18, M.padT * 2 + 4);
  divGfx.fillStyle(GOLD, 0.42);
  divGfx.fillRect(divX, (M.H - divH) / 2, 1, divH);
  divGfx.fillStyle(0x000000, 0.35);
  divGfx.fillRect(divX + 1, (M.H - divH) / 2 + 1, 1, divH - 2);
  root.add(divGfx);

  // 7. 右栏：时间 / 击杀 / 灵钱
  const statsX = divX + (portrait ? 5 : 1 + M.gap);
  const statsTop = (M.H - (M.statRowH * 3 + M.statGap * 2)) / 2;
  const icTexTime = iconTexture(scene, 'time');
  const icTexKill = iconTexture(scene, 'kill');
  const icTexCoin = coinTexture(scene);
  const rowY = (i: number): number => statsTop + M.statRowH / 2 + i * (M.statRowH + M.statGap);

  const mkStat = (i: number, tex: string, tint: number, color: string): Phaser.GameObjects.Text => {
    const cy = rowY(i);
    const ic = scene.add.image(statsX + M.ic / 2, cy + 0.5, tex)
      .setDisplaySize(M.ic, M.ic).setTint(tint);
    root.add(ic);
    const t = scene.add.text(statsX + M.ic + (portrait ? 2 : 3), cy, '', {
      fontFamily: SANS,
      fontSize: `${M.statFs}px`,
      color,
      fontStyle: 'bold',
      shadow: { offsetX: 0, offsetY: 1, color: 'rgba(0,0,0,0.6)', blur: 0, fill: true },
    }).setOrigin(0, 0.5);
    root.add(t);
    return t;
  };
  const timeStatText = mkStat(0, icTexTime, 0xd8c7a2, '#e9e0cd');
  const killStatText = mkStat(1, icTexKill, 0xd8c7a2, '#e9e0cd');
  const coinStatText = mkStat(2, icTexCoin, GOLD_BRIGHT, GOLD_STR);

  // ---- 状态 ----
  let hpRatio = 1;
  let xpRatio = 0;
  let lastHpDrawW = -1;
  let lastXpDrawW = -1;
  let flowPhase = 0;
  // 文本缓存：setText 每次都重渲染 Canvas 文字贴图，值没变就不要写
  let lastHpText = '';
  let lastTimeText = '';
  let lastKillsText = '';
  let lastCoinText = '';
  let lowHp = false;
  let lowTween: Phaser.Tweens.Tween | null = null;

  const paintHpFill = (ratio: number): void => {
    const g = hpFillGfx;
    const gl = hpGlossGfx;
    g.clear();
    gl.clear();
    const innerW = M.hpW - 3;
    const innerH = M.hpH - 3;
    const w = Math.round(innerW * ratio);
    if (w < 1) return;
    const x = hpX + 1.5;
    const y = hpY + 1.5;
    const base = ratio > 0.5 ? 0xe0452f : ratio > 0.25 ? 0xd63a22 : 0xb3261a;
    g.fillStyle(base, 1);
    g.fillRect(x, y, w, innerH);
    // 下半压暗（纵向层次的平涂近似）
    g.fillStyle(0x530d07, 0.42);
    g.fillRect(x, y + innerH * 0.54, w, innerH * 0.46);
    // 顶部高光
    gl.fillStyle(0xffb596, 0.38);
    gl.fillRect(x, y, w, innerH * 0.42);
    // 右端亮边
    if (w > 3) {
      gl.fillStyle(0xfff1df, 0.35);
      gl.fillRect(x + w - 1.5, y, 1.5, innerH);
    }
  };

  const paintXpFill = (ratio: number): void => {
    const g = xpFillGfx;
    g.clear();
    const innerW = M.hpW - 2;
    const innerH = M.xpH - 2;
    const w = Math.round(innerW * ratio);
    if (w < 1) return;
    const x = xpX + 1;
    const y = xpY + 1;
    g.fillStyle(0xd8b474, 1);
    g.fillRect(x, y, w, innerH);
    g.fillStyle(0xfff2cf, 0.65);
    g.fillRect(x, y, w, Math.max(1, innerH * 0.45));
    g.fillStyle(0x8a6d38, 0.5);
    g.fillRect(x, y + innerH * 0.68, w, innerH * 0.32);
  };

  const setLowHp = (low: boolean): void => {
    if (low === lowHp) return;
    lowHp = low;
    if (low) {
      lowTween = scene.tweens.add({
        targets: hpGlow,
        alpha: { from: 0.15, to: 0.7 },
        duration: 620,
        yoyo: true,
        repeat: -1,
        ease: 'Sine.easeInOut',
      });
    } else {
      lowTween?.stop();
      lowTween = null;
      hpGlow.setAlpha(0);
    }
  };

  paintLevelTag();
  paintHpFill(1);
  paintXpFill(0);

  return {
    portrait,
    width: M.W,
    height: M.H,
    setPosition(x: number, y: number): void {
      root.setPosition(x, y);
    },
    update(d: HudNameplateData): void {
      // 血条
      hpRatio = Phaser.Math.Clamp(d.hp / Math.max(1, d.maxHp), 0, 1);
      const hpW = Math.round((M.hpW - 3) * hpRatio);
      if (hpW !== lastHpDrawW) {
        lastHpDrawW = hpW;
        paintHpFill(hpRatio);
      }
      const hpText = `${Math.ceil(d.hp)} / ${Math.ceil(d.maxHp)}`;
      if (hpText !== lastHpText) {
        lastHpText = hpText;
        hpBarText.setText(hpText);
      }
      setLowHp(hpRatio < 0.3 && hpRatio > 0);

      // 经验条
      xpRatio = Phaser.Math.Clamp(d.xp / Math.max(1, d.xpToNext), 0, 1);
      const xpW = Math.round((M.hpW - 2) * xpRatio);
      if (xpW !== lastXpDrawW) {
        lastXpDrawW = xpW;
        paintXpFill(xpRatio);
      }

      // 等级
      const lv = `Lv.${d.level}`;
      if (lv !== lastLevelText) {
        lastLevelText = lv;
        levelText.setText(lv);
        paintLevelTag();
      }

      // 竖栏三项（低频变化文本同样只在不同时写）
      const timeText = formatTime(d.time);
      if (timeText !== lastTimeText) {
        lastTimeText = timeText;
        timeStatText.setText(timeText);
      }
      const killsText = `${d.kills}`;
      if (killsText !== lastKillsText) {
        lastKillsText = killsText;
        killStatText.setText(killsText);
      }
      const coinText = `${d.coin}`;
      if (coinText !== lastCoinText) {
        lastCoinText = coinText;
        coinStatText.setText(coinText);
      }
    },
    tick(dt: number): void {
      if (xpRatio > 0.02) {
        xpFlowDot.setVisible(true);
        xpFlowGlow.setVisible(true);
        flowPhase += dt * 0.5;
        const t = 0.5 - 0.5 * Math.cos(flowPhase * Math.PI * 2);
        const span = (M.hpW - 2) * xpRatio;
        const fx = xpX + 1 + span * t;
        const fy = xpY + M.xpH / 2;
        xpFlowDot.setPosition(fx, fy);
        xpFlowGlow.setPosition(fx, fy);
      } else if (xpFlowDot.visible) {
        xpFlowDot.setVisible(false);
        xpFlowGlow.setVisible(false);
      }
    },
    destroy(): void {
      lowTween?.stop();
      lowTween = null;
      root.destroy(true);
    },
  };
}

/* ------------------------------------------------------------------ */
/* 天劫碑牌（右上 / 顶部中央）                                          */
/* ------------------------------------------------------------------ */

export interface TribWidgetState {
  active: boolean;
  timer: number;
}

export interface TribWidgetHandle {
  width: number;
  height: number;
  setPosition(x: number, y: number): void;
  update(trib?: TribWidgetState): void;
  destroy(): void;
}

interface TribMetrics {
  W: number; H: number; cut: number;
  labelFs: number; timeFs: number; activeFs: number;
  ic: number; gap: number; iconGap: number;
  cy: number; barY: number; barW: number; barH: number;
  compact: boolean;
}

function tribMetrics(portrait: boolean): TribMetrics {
  if (portrait) {
    return {
      W: 106, H: 34, cut: 7,
      labelFs: 11, timeFs: 15, activeFs: 13,
      ic: 11, gap: 5, iconGap: 5,
      cy: -2.5, barY: 11, barW: 84, barH: 2, compact: true,
    };
  }
  return {
    W: 198, H: 42, cut: 9,
    labelFs: 12, timeFs: 21, activeFs: 16,
    ic: 14, gap: 8, iconGap: 8,
    cy: -3, barY: 13.5, barW: 166, barH: 2.5, compact: false,
  };
}

export function createTribWidget(scene: Phaser.Scene, portrait: boolean): TribWidgetHandle {
  const M = tribMetrics(portrait);
  const root = scene.add.container(0, 0).setDepth(UI_DEPTH.GUIDE);

  // 常态用玄墨牌：天劫还有 1~2 分钟时就挂深红牌会提前耗尽警报感；进入 30s 才换朱红牌
  const texNormal = bakePlate(
    scene, `hud/trib/n-ink/${portrait ? 'p' : 'l'}/${M.W}x${M.H}`, M.W, M.H, M.cut, PLATE_INK,
  );
  const texUrgent = bakePlate(
    scene, `hud/trib/u-red/${portrait ? 'p' : 'l'}/${M.W}x${M.H}`, M.W, M.H, M.cut, PLATE_RED_URGENT,
  );
  const bg = scene.add.image(0, 0, texNormal).setOrigin(0.5)
    .setDisplaySize(M.W + PLATE_PAD * 2, M.H + PLATE_PAD * 2);
  root.add(bg);

  const ic = scene.add.image(0, M.cy, iconTexture(scene, 'time'))
    .setDisplaySize(M.ic, M.ic).setTint(GOLD_BRIGHT);
  root.add(ic);

  const labelText = scene.add.text(0, M.cy, '天劫', {
    fontFamily: SANS,
    fontSize: `${M.labelFs}px`,
    color: '#ecd3a2',
    fontStyle: 'bold',
    shadow: { offsetX: 0, offsetY: 1, color: 'rgba(0,0,0,0.6)', blur: 0, fill: true },
  }).setOrigin(0, 0.5);
  root.add(labelText);

  const timeText = scene.add.text(0, M.cy + 1, '2:00', {
    fontFamily: HUD_SERIF,
    fontSize: `${M.timeFs}px`,
    color: '#f5e3bd',
    fontStyle: 'bold',
    shadow: { offsetX: 0, offsetY: 1, color: 'rgba(0,0,0,0.65)', blur: 0, fill: true },
  }).setOrigin(0, 0.5);
  root.add(timeText);

  // 剩余时间条：暗槽 + 赤金填充
  const barTrack = scene.add.graphics();
  barTrack.fillStyle(0x000000, 0.45);
  barTrack.fillRect(-M.barW / 2, M.barY - 0.5, M.barW, M.barH + 1);
  barTrack.fillStyle(0xd3b170, 0.16);
  barTrack.fillRect(-M.barW / 2, M.barY, M.barW, M.barH);
  root.add(barTrack);
  const barFill = scene.add.graphics();
  root.add(barFill);

  let maxTimer = 1;
  let layoutMode = '';
  let lastFrac = -1;

  const paintBar = (frac: number, urgent: boolean): void => {
    barFill.clear();
    const w = Math.round(M.barW * Phaser.Math.Clamp(frac, 0, 1));
    if (w < 1) return;
    barFill.fillStyle(urgent ? 0xff6a4a : 0xc9a86a, 1);
    barFill.fillRect(-M.barW / 2, M.barY, w, M.barH);
    barFill.fillStyle(urgent ? 0xffd9a8 : 0xffe6b8, 0.5);
    barFill.fillRect(-M.barW / 2, M.barY, w, Math.max(1, M.barH * 0.45));
  };

  /** 整行内容水平居中（宽度随文案变化，每次更新重新排一次） */
  const layoutRow = (showIcon: boolean, activeMode: boolean): void => {
    const iconW = showIcon ? M.ic + M.iconGap : 0;
    const labelW = labelText.width;
    const timeW = activeMode ? 0 : timeText.width;
    const rowW = iconW + labelW + (activeMode ? 0 : M.gap + timeW);
    let x = -rowW / 2;
    ic.setVisible(showIcon);
    ic.setX(x + M.ic / 2);
    x += iconW;
    labelText.setX(x);
    x += labelW;
    timeText.setVisible(!activeMode);
    if (!activeMode) timeText.setX(x + M.gap);
  };

  return {
    width: M.W,
    height: M.H,
    setPosition(x: number, y: number): void {
      root.setPosition(x, y);
    },
    update(trib?: TribWidgetState): void {
      if (!trib) {
        layoutMode = 'idle';
        bg.setTexture(texNormal);
        ic.setVisible(true);
        timeText.setVisible(true);
        labelText.setFontSize(M.labelFs).setColor('#ecd3a2').setText('天劫');
        timeText.setColor('#f5e3bd').setText(formatTime(120));
        barFill.clear();
        layoutRow(true, false);
        return;
      }
      if (trib.active) {
        layoutMode = 'active';
        bg.setTexture(texUrgent);
        labelText.setFontSize(M.activeFs).setColor('#ff8a6a').setText('天劫降临');
        timeText.setVisible(false);
        ic.setVisible(false);
        barFill.clear();
        layoutRow(false, true);
        return;
      }
      const t = Math.max(0, trib.timer);
      if (t > maxTimer) maxTimer = t;
      const urgent = t < 30;
      const blink = urgent && Math.floor(t * 4) % 2 === 0;
      const mode = urgent ? 'urgent' : 'calm';
      if (mode !== layoutMode) {
        layoutMode = mode;
        bg.setTexture(urgent ? texUrgent : texNormal);
      }
      const label = '天劫';
      labelText.setFontSize(M.labelFs).setColor(urgent ? (blink ? '#ffd0b8' : '#ffb28a') : '#ecd3a2').setText(label);
      timeText.setColor(urgent && blink ? '#ff8a6a' : '#f5e3bd').setText(formatTime(t));
      layoutRow(true, false);
      const frac = t / Math.max(1, maxTimer);
      if (Math.abs(frac - lastFrac) > 0.001 || urgent) {
        lastFrac = frac;
        paintBar(frac, urgent);
      }
    },
    destroy(): void {
      root.destroy(true);
    },
  };
}

