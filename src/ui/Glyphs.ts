/**
 * 纹样库 —— 五行 / 法宝 / 分类图标
 *
 * 全部以白色单色烘焙（`bakeArt` 全局缓存），使用时按需 tint 成品级色、五行色或主题色。
 * 统一在 44px 画布上绘制、显示时缩到 16~20px，边缘比直接小尺寸绘制干净。
 *
 * 为什么按「五行」而不是按「法宝类型」：法宝数据里只有 `element` 一个可靠维度
 * （见 TreasureSystem.Treasure），按元素出纹样既能表达属性、又不会出现
 * 「同一件法宝换池子后图标对不上」的问题。无属性法宝用「符」兜底。
 */
import Phaser from 'phaser';
import { bakeArt } from '../utils/artCache';

export type GlyphKind = 'metal' | 'wood' | 'water' | 'fire' | 'earth' | 'none' | 'beast' | 'orb';

const CANVAS = 44;

/** 画布中心为原点，图形控制在 ±13 内 */
function drawGlyph(g: Phaser.GameObjects.Graphics, kind: GlyphKind, cx: number, cy: number): void {
  const W = 0xffffff;

  switch (kind) {
    case 'metal': {
      // 剑：剑身 + 护手 + 柄
      g.fillStyle(W, 0.95);
      g.fillPoints([
        new Phaser.Geom.Point(cx, cy - 13),
        new Phaser.Geom.Point(cx + 3.4, cy - 6),
        new Phaser.Geom.Point(cx + 3.4, cy + 3.4),
        new Phaser.Geom.Point(cx - 3.4, cy + 3.4),
        new Phaser.Geom.Point(cx - 3.4, cy - 6),
      ], true);
      // 护手
      g.fillRoundedRect(cx - 8, cy + 3.4, 16, 3.2, 1.6);
      // 柄
      g.fillRoundedRect(cx - 1.9, cy + 6.6, 3.8, 6.4, 1.4);
      // 剑脊高光
      g.fillStyle(0x000000, 0.25);
      g.fillRect(cx - 0.7, cy - 9, 1.4, 11);
      break;
    }
    case 'wood': {
      // 叶：尖椭圆叶身 + 主脉 + 两道侧脉
      g.fillStyle(W, 0.92);
      g.fillPoints([
        new Phaser.Geom.Point(cx, cy - 13),
        new Phaser.Geom.Point(cx + 7.6, cy - 2),
        new Phaser.Geom.Point(cx + 5.2, cy + 7),
        new Phaser.Geom.Point(cx, cy + 12),
        new Phaser.Geom.Point(cx - 5.2, cy + 7),
        new Phaser.Geom.Point(cx - 7.6, cy - 2),
      ], true);
      g.lineStyle(1.6, 0x000000, 0.32);
      g.beginPath();
      g.moveTo(cx, cy - 10.5);
      g.lineTo(cx, cy + 10);
      g.strokePath();
      for (const [dy, dx] of [[-4, 4.6], [2, 4.2], [-4, -4.6], [2, -4.2]]) {
        g.beginPath();
        g.moveTo(cx, cy + dy);
        g.lineTo(cx + dx, cy + dy - 3.4);
        g.strokePath();
      }
      break;
    }
    case 'water': {
      // 水滴：上尖下圆
      g.fillStyle(W, 0.92);
      g.fillPoints([
        new Phaser.Geom.Point(cx, cy - 13),
        new Phaser.Geom.Point(cx + 6.4, cy + 0.6),
        new Phaser.Geom.Point(cx + 4.2, cy + 8),
        new Phaser.Geom.Point(cx, cy + 10.4),
        new Phaser.Geom.Point(cx - 4.2, cy + 8),
        new Phaser.Geom.Point(cx - 6.4, cy + 0.6),
      ], true);
      // 高光
      g.fillStyle(W, 0.95);
      g.fillCircle(cx - 2.2, cy + 2.4, 1.7);
      break;
    }
    case 'fire': {
      // 火苗：外焰 + 内焰
      g.fillStyle(W, 0.92);
      g.fillPoints([
        new Phaser.Geom.Point(cx + 1.4, cy - 13),
        new Phaser.Geom.Point(cx + 7.2, cy - 2),
        new Phaser.Geom.Point(cx + 6, cy + 6),
        new Phaser.Geom.Point(cx, cy + 11),
        new Phaser.Geom.Point(cx - 6, cy + 6),
        new Phaser.Geom.Point(cx - 7.2, cy - 2),
        new Phaser.Geom.Point(cx - 2.6, cy - 6),
        new Phaser.Geom.Point(cx - 1.2, cy - 10),
      ], true);
      g.fillStyle(0x000000, 0.3);
      g.fillPoints([
        new Phaser.Geom.Point(cx + 0.6, cy - 3),
        new Phaser.Geom.Point(cx + 3.4, cy + 4),
        new Phaser.Geom.Point(cx, cy + 8),
        new Phaser.Geom.Point(cx - 3.4, cy + 4),
      ], true);
      break;
    }
    case 'earth': {
      // 山：主峰 + 侧峰 + 山基
      g.fillStyle(W, 0.92);
      g.fillPoints([
        new Phaser.Geom.Point(cx - 1, cy - 12),
        new Phaser.Geom.Point(cx + 7.4, cy + 2),
        new Phaser.Geom.Point(cx - 9.4, cy + 2),
      ], true);
      g.fillStyle(W, 0.7);
      g.fillPoints([
        new Phaser.Geom.Point(cx + 5.6, cy - 5),
        new Phaser.Geom.Point(cx + 11.6, cy + 2),
        new Phaser.Geom.Point(cx - 0.4, cy + 2),
      ], true);
      g.fillStyle(W, 0.92);
      g.fillRoundedRect(cx - 11, cy + 4, 22, 3.4, 1.7);
      g.fillRoundedRect(cx - 8, cy + 9, 16, 2.6, 1.3);
      break;
    }
    case 'beast': {
      // 妖兽：三道斜向爪痕
      g.lineStyle(3.2, W, 0.95);
      for (const [ox, tilt] of [[-6.5, 0.5], [0, 0.15], [6.5, -0.2]] as [number, number][]) {
        g.beginPath();
        g.moveTo(cx + ox - 2.2, cy - 9);
        g.lineTo(cx + ox + 2.2 + tilt * 4, cy + 9);
        g.strokePath();
      }
      g.lineStyle(1.4, W, 0.5);
      g.beginPath();
      g.moveTo(cx - 11, cy - 11);
      g.lineTo(cx + 11, cy + 4);
      g.strokePath();
      break;
    }
    case 'orb': {
      // 宝珠：外环 + 内芯 + 四道宝光
      g.fillStyle(W, 0.26);
      g.fillCircle(cx, cy, 5.8);
      g.lineStyle(2.6, W, 0.95);
      g.strokeCircle(cx, cy, 8.2);
      g.fillStyle(W, 0.95);
      g.fillCircle(cx, cy, 2.8);
      g.lineStyle(2, W, 0.7);
      for (const [dx, dy] of [[0, -1], [1, 0], [0, 1], [-1, 0]] as [number, number][]) {
        g.beginPath();
        g.moveTo(cx + dx * 10.4, cy + dy * 10.4);
        g.lineTo(cx + dx * 13, cy + dy * 13);
        g.strokePath();
      }
      break;
    }
    case 'none': {
      // 符：竖条符纸 + 顶部系绳 + 朱砂折线
      g.fillStyle(W, 0.9);
      g.fillRoundedRect(cx - 5.6, cy - 10, 11.2, 21, 2);
      g.fillRoundedRect(cx - 7.6, cy - 12.4, 15.2, 3, 1.5);
      g.lineStyle(1.8, 0x000000, 0.42);
      g.beginPath();
      g.moveTo(cx - 2.6, cy - 5.4);
      g.lineTo(cx + 2.6, cy - 2);
      g.lineTo(cx - 2.6, cy + 1.6);
      g.lineTo(cx + 2.6, cy + 5);
      g.strokePath();
      break;
    }
  }
}

/** 取纹样纹理 key（同种纹样全局只烘焙一次） */
export function glyphTexture(scene: Phaser.Scene, kind: GlyphKind): string {
  return bakeArt(scene, `glyph/${kind}`, CANVAS, (g, cx, cy) => drawGlyph(g, kind, cx, cy));
}

/** 无属性兜底：把任意 element 字符串收敛到纹样 kind */
export function toGlyphKind(element?: string): GlyphKind {
  switch (element) {
    case 'metal':
    case 'wood':
    case 'water':
    case 'fire':
    case 'earth':
      return element;
    default:
      return 'none';
  }
}
