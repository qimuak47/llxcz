/**
 * 五行纹章（统一图标）—— 坊市 / 升级卡角标 / 图鉴 / 伤害明细 / 掉落与获得提示共用。
 *
 * 设计原则「形状 + 颜色双区分」：
 *   金 = 菱形，木 = 六边形，水 = 水滴，火 = 尖三角，土 = 切角方印；
 *   内部再嵌该五行的传统纹样（剑 / 叶 / 滴 / 焰 / 山），以深墨色压在元素色印面上。
 *
 * 色弱或缩到 14px 时，单靠颜色会糊成一片；五种外轮廓 + 内部纹样仍然能一眼分开。
 * 印面走「亮面元素色 + 墨线外框 + 金细边」，在宣纸战场与玄墨 UI 两种底上都立得住。
 */
import Phaser from 'phaser';
import { Element, ELEMENT_COLORS } from '../systems/ElementSystem';
import { bakeCanvasTexture } from '../utils/artCache';

const TAU = Math.PI * 2;

export type EmblemElement = Exclude<Element, 'none'>;

function hex(n: number): string {
  return '#' + (n >>> 0).toString(16).padStart(6, '0');
}

function mix(a: number, b: number, t: number): number {
  const ar = (a >> 16) & 255, ag = (a >> 8) & 255, ab = a & 255;
  const br = (b >> 16) & 255, bg = (b >> 8) & 255, bb = b & 255;
  const r = Math.round(ar + (br - ar) * t);
  const g = Math.round(ag + (bg - ag) * t);
  const bl = Math.round(ab + (bb - ab) * t);
  return (r << 16) | (g << 8) | bl;
}

/** 按五行描出纹章外轮廓（局部坐标，size = 外接半径） */
function traceSeal(ctx: CanvasRenderingContext2D, cx: number, cy: number, s: number, el: EmblemElement): void {
  ctx.beginPath();
  switch (el) {
    case 'metal': {
      // 菱形（金）
      ctx.moveTo(cx, cy - s);
      ctx.lineTo(cx + s * 0.84, cy);
      ctx.lineTo(cx, cy + s);
      ctx.lineTo(cx - s * 0.84, cy);
      ctx.closePath();
      break;
    }
    case 'wood': {
      // 六边形（木）
      for (let i = 0; i < 6; i++) {
        const a = -Math.PI / 2 + (i * TAU) / 6;
        const x = cx + Math.cos(a) * s;
        const y = cy + Math.sin(a) * s;
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.closePath();
      break;
    }
    case 'water': {
      // 水滴（水）：上尖下圆
      ctx.moveTo(cx, cy - s);
      ctx.bezierCurveTo(cx + s * 0.16, cy - s * 0.52, cx + s * 0.92, cy - s * 0.04, cx + s * 0.92, cy + s * 0.36);
      ctx.arc(cx, cy + s * 0.36, s * 0.92, 0, Math.PI);
      ctx.bezierCurveTo(cx - s * 0.92, cy - s * 0.04, cx - s * 0.16, cy - s * 0.52, cx, cy - s);
      ctx.closePath();
      break;
    }
    case 'fire': {
      // 尖三角火焰（火）：尖顶 + 宽底 + 底缘内凹
      ctx.moveTo(cx + s * 0.04, cy - s);
      ctx.quadraticCurveTo(cx + s * 0.94, cy + s * 0.16, cx + s * 0.92, cy + s * 0.82);
      ctx.quadraticCurveTo(cx, cy + s * 0.56, cx - s * 0.92, cy + s * 0.82);
      ctx.quadraticCurveTo(cx - s * 0.94, cy + s * 0.16, cx + s * 0.04, cy - s);
      ctx.closePath();
      break;
    }
    case 'earth': {
      // 切角方印（土）
      const c = s * 0.3;
      ctx.moveTo(cx - s + c, cy - s);
      ctx.lineTo(cx + s - c, cy - s);
      ctx.lineTo(cx + s, cy - s + c);
      ctx.lineTo(cx + s, cy + s - c);
      ctx.lineTo(cx + s - c, cy + s);
      ctx.lineTo(cx - s + c, cy + s);
      ctx.lineTo(cx - s, cy + s - c);
      ctx.lineTo(cx - s, cy - s + c);
      ctx.closePath();
      break;
    }
  }
}

/** 纹章内部的小纹样（与 `Glyphs.ts` 的五行纹样同源，改用 Canvas2D 直接绘制） */
function drawInnerGlyph(ctx: CanvasRenderingContext2D, cx: number, cy: number, g: number, el: EmblemElement): void {
  ctx.save();
  ctx.fillStyle = 'rgba(24, 16, 8, 0.88)';
  ctx.strokeStyle = 'rgba(24, 16, 8, 0.72)';
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  switch (el) {
    case 'metal': {
      // 剑：剑身 + 护手 + 柄
      ctx.beginPath();
      ctx.moveTo(cx, cy - g);
      ctx.lineTo(cx + g * 0.24, cy - g * 0.46);
      ctx.lineTo(cx + g * 0.24, cy + g * 0.24);
      ctx.lineTo(cx - g * 0.24, cy + g * 0.24);
      ctx.lineTo(cx - g * 0.24, cy - g * 0.46);
      ctx.closePath();
      ctx.fill();
      ctx.fillRect(cx - g * 0.56, cy + g * 0.22, g * 1.12, g * 0.2);
      ctx.fillRect(cx - g * 0.14, cy + g * 0.42, g * 0.28, g * 0.5);
      break;
    }
    case 'wood': {
      // 叶：叶身 + 主脉
      ctx.beginPath();
      ctx.moveTo(cx, cy - g);
      ctx.quadraticCurveTo(cx + g * 0.8, cy - g * 0.1, cx, cy + g);
      ctx.quadraticCurveTo(cx - g * 0.8, cy - g * 0.1, cx, cy - g);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = 'rgba(255, 248, 228, 0.6)';
      ctx.fillRect(cx - g * 0.07, cy - g * 0.72, g * 0.14, g * 1.4);
      break;
    }
    case 'water': {
      // 水滴 + 高光
      ctx.beginPath();
      ctx.moveTo(cx, cy - g * 0.88);
      ctx.bezierCurveTo(cx + g * 0.1, cy - g * 0.46, cx + g * 0.62, cy - g * 0.08, cx + g * 0.62, cy + g * 0.26);
      ctx.arc(cx, cy + g * 0.26, g * 0.62, 0, Math.PI);
      ctx.bezierCurveTo(cx - g * 0.62, cy - g * 0.08, cx - g * 0.1, cy - g * 0.46, cx, cy - g * 0.88);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = 'rgba(255, 250, 235, 0.72)';
      ctx.beginPath();
      ctx.arc(cx - g * 0.24, cy + g * 0.2, g * 0.14, 0, TAU);
      ctx.fill();
      break;
    }
    case 'fire': {
      // 火苗：外焰 + 内焰留白
      ctx.beginPath();
      ctx.moveTo(cx + g * 0.12, cy - g);
      ctx.quadraticCurveTo(cx + g * 0.7, cy - g * 0.14, cx + g * 0.58, cy + g * 0.44);
      ctx.quadraticCurveTo(cx + g * 0.42, cy + g * 0.86, cx, cy + g * 0.9);
      ctx.quadraticCurveTo(cx - g * 0.42, cy + g * 0.86, cx - g * 0.58, cy + g * 0.44);
      ctx.quadraticCurveTo(cx - g * 0.7, cy - g * 0.14, cx - g * 0.2, cy - g * 0.44);
      ctx.quadraticCurveTo(cx - g * 0.18, cy - g * 0.2, cx + g * 0.12, cy - g);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = 'rgba(255, 245, 220, 0.62)';
      ctx.beginPath();
      ctx.moveTo(cx + g * 0.08, cy - g * 0.08);
      ctx.quadraticCurveTo(cx + g * 0.3, cy + g * 0.36, cx, cy + g * 0.64);
      ctx.quadraticCurveTo(cx - g * 0.3, cy + g * 0.36, cx + g * 0.08, cy - g * 0.08);
      ctx.closePath();
      ctx.fill();
      break;
    }
    case 'earth': {
      // 山：主峰 + 侧峰 + 山基
      ctx.beginPath();
      ctx.moveTo(cx - g * 0.08, cy - g * 0.88);
      ctx.lineTo(cx + g * 0.62, cy + g * 0.24);
      ctx.lineTo(cx - g * 0.74, cy + g * 0.24);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(cx + g * 0.5, cy - g * 0.36);
      ctx.lineTo(cx + g * 0.94, cy + g * 0.24);
      ctx.lineTo(cx + g * 0.02, cy + g * 0.24);
      ctx.closePath();
      ctx.fill();
      ctx.fillRect(cx - g * 0.9, cy + g * 0.34, g * 1.8, g * 0.26);
      ctx.fillRect(cx - g * 0.66, cy + g * 0.7, g * 1.32, g * 0.22);
      break;
    }
  }
  ctx.restore();
}

export interface ElementEmblemOpts {
  /** 是否加一圈金细边（神使护心 / 高端 UI） */
  goldRim?: boolean;
  /** 印面整体透明度，默认 1 */
  alpha?: number;
}

/**
 * 在 Canvas2D 上直接绘制一枚五行纹章（用于世界内的实体美术烘焙）。
 * `size` 为纹章外接半径。
 */
export function drawElementEmblem(
  ctx: CanvasRenderingContext2D,
  cx: number, cy: number,
  size: number,
  el: Element | 'none',
  opts: ElementEmblemOpts = {},
): void {
  if (el === 'none') return;
  const base = ELEMENT_COLORS[el];
  const light = mix(base, 0xffffff, 0.34);
  const dark = mix(base, 0x1b1209, 0.28);
  const s = size * 0.86; // 给外框 / 金边留出半径
  ctx.save();
  ctx.globalAlpha *= opts.alpha ?? 1;

  // 印面：左上亮、右下沉，读作一块有厚度的小印章
  traceSeal(ctx, cx, cy, s, el);
  const g = ctx.createLinearGradient(cx - s * 0.7, cy - s * 0.8, cx + s * 0.6, cy + s * 0.85);
  g.addColorStop(0, hex(light));
  g.addColorStop(0.55, hex(base));
  g.addColorStop(1, hex(dark));
  ctx.fillStyle = g;
  ctx.fill();

  // 内圈亮边：贴轮廓收一圈，让印面像压过漆
  ctx.save();
  traceSeal(ctx, cx, cy, s, el);
  ctx.clip();
  ctx.strokeStyle = 'rgba(255, 250, 232, 0.55)';
  ctx.lineWidth = Math.max(1, size * 0.09);
  traceSeal(ctx, cx, cy, s - size * 0.1, el);
  ctx.stroke();
  ctx.restore();

  // 内部纹样
  drawInnerGlyph(ctx, cx, cy + size * 0.02, size * 0.52, el);

  // 金细边（可选）+ 墨线外框
  if (opts.goldRim) {
    traceSeal(ctx, cx, cy, s + size * 0.12, el);
    ctx.strokeStyle = '#e2c07a';
    ctx.lineWidth = Math.max(1.2, size * 0.11);
    ctx.lineJoin = 'round';
    ctx.stroke();
  }
  traceSeal(ctx, cx, cy, s, el);
  ctx.strokeStyle = 'rgba(26, 18, 8, 0.92)';
  ctx.lineWidth = Math.max(1, size * 0.14);
  ctx.lineJoin = 'round';
  ctx.stroke();

  ctx.restore();
}

const EMBLEM_CANVAS = 96;

/** 烘焙五行纹章纹理（96px 画布，显示时用 setDisplaySize 缩到 14~28px） */
export function emblemTexture(scene: Phaser.Scene, el: Element | 'none'): string | null {
  if (el === 'none') return null;
  return bakeCanvasTexture(scene, `emblem/${el}`, EMBLEM_CANVAS, EMBLEM_CANVAS, (ctx) => {
    drawElementEmblem(ctx, EMBLEM_CANVAS / 2, EMBLEM_CANVAS / 2, EMBLEM_CANVAS * 0.4, el, { goldRim: true });
  });
}

/** 快捷创建一个纹章 Image（自动居中、给定显示边长） */
export function emblemImage(
  scene: Phaser.Scene, x: number, y: number, el: Element | 'none', size: number,
): Phaser.GameObjects.Image | null {
  const tex = emblemTexture(scene, el);
  if (!tex) return null;
  return scene.add.image(x, y, tex).setDisplaySize(size, size);
}