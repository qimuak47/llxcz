/**
 * ResultBadges —— 结算战绩卡四枚专属墨金徽记
 *
 * 替代原先语义含糊的通用图标（三斜杠=击杀、紫药水瓶=灵石、文档条=境界、暗淡闹钟=存活）：
 *   realm  境界：金莲台托金丹
 *   kills  击杀：朱砂斩光与古金剑
 *   time   存活：鎏金日晷
 *   spirit 灵石：青玉灵晶簇
 * 全部用 Canvas 贝塞尔曲线 2× 超采样烘焙，不做单色 tint，保留多色器物层次。
 */
import type Phaser from 'phaser';
import { bakeCanvasTexture } from '../utils/artCache';

export type ResultBadgeKind = 'realm' | 'kills' | 'time' | 'spirit';

const SIZE = 64;
const SS = 2;

export function resultBadgeTexture(scene: Phaser.Scene, kind: ResultBadgeKind): string {
  const key = `ui/result-badge/v1/${kind}`;
  return bakeCanvasTexture(scene, key, SIZE * SS, SIZE * SS, (ctx) => {
    ctx.save();
    ctx.scale(SS, SS);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    const ink = '#1c140a';

    if (kind === 'realm') {
      // 背环柔光
      const glow = ctx.createRadialGradient(32, 25, 2, 32, 25, 24);
      glow.addColorStop(0, 'rgba(240,212,154,0.24)');
      glow.addColorStop(1, 'rgba(240,212,154,0)');
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, 64, 64);
      // 顶珠火焰金冠
      ctx.beginPath();
      ctx.moveTo(32, 9);
      ctx.bezierCurveTo(38, 15, 38, 20, 32, 21);
      ctx.bezierCurveTo(26, 20, 26, 15, 32, 9);
      ctx.fillStyle = '#d8b574';
      ctx.fill();
      ctx.lineWidth = 1;
      ctx.strokeStyle = ink;
      ctx.stroke();
      // 金莲瓣（左外 / 右外 / 左内 / 右内 / 中）
      const petal = (dx: number, tipY: number, halfW: number, col: string): void => {
        ctx.beginPath();
        ctx.moveTo(32 + dx, tipY);
        ctx.bezierCurveTo(32 + dx - halfW * 1.3, tipY + 7, 32 + dx - halfW, 41, 32, 43);
        ctx.bezierCurveTo(32 + dx + halfW, 41, 32 + dx + halfW * 1.3, tipY + 7, 32 + dx, tipY);
        ctx.fillStyle = col;
        ctx.fill();
        ctx.lineWidth = 1;
        ctx.strokeStyle = ink;
        ctx.stroke();
      };
      petal(-12, 28, 6.5, '#b68d44');
      petal(12, 28, 6.5, '#b68d44');
      petal(-6.5, 27, 6, '#dcb76c');
      petal(6.5, 27, 6, '#dcb76c');
      petal(0, 26, 5.5, '#f0d49a');
      // 莲台托底横云
      ctx.beginPath();
      ctx.moveTo(13, 43);
      ctx.quadraticCurveTo(32, 48, 51, 43);
      ctx.quadraticCurveTo(48, 49, 32, 50);
      ctx.quadraticCurveTo(16, 49, 13, 43);
      ctx.fillStyle = '#8f6a2d';
      ctx.fill();
      ctx.lineWidth = 1;
      ctx.strokeStyle = ink;
      ctx.stroke();
      // 丹珠（置莲心）
      const pearl = ctx.createRadialGradient(30, 22, 1, 32, 24, 8);
      pearl.addColorStop(0, '#fff8dc');
      pearl.addColorStop(0.55, '#e9c576');
      pearl.addColorStop(1, '#a87c32');
      ctx.beginPath();
      ctx.arc(32, 24, 7.2, 0, Math.PI * 2);
      ctx.fillStyle = pearl;
      ctx.fill();
      ctx.lineWidth = 1.2;
      ctx.strokeStyle = ink;
      ctx.stroke();
    } else if (kind === 'kills') {
      // 两道朱砂斜斩光（左上→右下弧月刀痕）
      const slash = (yOff: number, w: number, col: string): void => {
        ctx.beginPath();
        ctx.moveTo(12, 20 + yOff);
        ctx.quadraticCurveTo(32, 24 + yOff, 53, 44 + yOff);
        ctx.quadraticCurveTo(34, 30 + yOff, 12, (20 + yOff) + w);
        ctx.closePath();
        ctx.fillStyle = col;
        ctx.fill();
      };
      slash(0, 5.5, 'rgba(201,79,58,0.95)');
      slash(10, 4.2, 'rgba(212,98,76,0.75)');
      // 斜置古金剑（左下柄 → 右上锋）
      ctx.save();
      ctx.translate(32, 31);
      ctx.rotate(-Math.PI / 4);
      // 剑身
      ctx.beginPath();
      ctx.moveTo(0, -23);
      ctx.lineTo(4.6, -14);
      ctx.lineTo(4.6, 10);
      ctx.lineTo(-4.6, 10);
      ctx.lineTo(-4.6, -14);
      ctx.closePath();
      const bg = ctx.createLinearGradient(-4.6, 0, 4.6, 0);
      bg.addColorStop(0, '#c59b4c');
      bg.addColorStop(0.5, '#f7e6b5');
      bg.addColorStop(1, '#b5893d');
      ctx.fillStyle = bg;
      ctx.fill();
      ctx.lineWidth = 1.2;
      ctx.strokeStyle = ink;
      ctx.stroke();
      // 中脊血槽
      ctx.beginPath();
      ctx.moveTo(0, -18);
      ctx.lineTo(0, 9);
      ctx.strokeStyle = 'rgba(120,84,30,0.7)';
      ctx.lineWidth = 1;
      ctx.stroke();
      // 剑格吞口
      ctx.beginPath();
      ctx.moveTo(-10, 9);
      ctx.lineTo(10, 9);
      ctx.lineTo(8, 13);
      ctx.lineTo(-8, 13);
      ctx.closePath();
      ctx.fillStyle = '#e5c37a';
      ctx.fill();
      ctx.lineWidth = 1.2;
      ctx.strokeStyle = ink;
      ctx.stroke();
      // 柄与剑首
      ctx.fillStyle = '#5b3b1d';
      ctx.fillRect(-2.4, 13, 4.8, 9);
      ctx.strokeRect(-2.4, 13, 4.8, 9);
      ctx.beginPath();
      ctx.arc(0, 24, 3.2, 0, Math.PI * 2);
      ctx.fillStyle = '#c94f3a';
      ctx.fill();
      ctx.strokeStyle = ink;
      ctx.stroke();
      ctx.restore();
    } else if (kind === 'time') {
      // 晷针投影
      ctx.save();
      ctx.beginPath();
      ctx.ellipse(33, 37, 21, 11.5, -0.12, 0, Math.PI * 2);
      ctx.fillStyle = '#1b1610';
      ctx.fill();
      ctx.lineWidth = 2.2;
      ctx.strokeStyle = '#d8b574';
      ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(33, 37, 16, 8, -0.12, 0, Math.PI * 2);
      ctx.lineWidth = 1;
      ctx.strokeStyle = 'rgba(216,181,116,0.5)';
      ctx.stroke();
      // 十二时辰刻度
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2 - 0.12;
        const x1 = 33 + Math.cos(a) * 18.5;
        const y1 = 37 + Math.sin(a) * 9.8;
        const x2 = 33 + Math.cos(a) * 20.4;
        const y2 = 37 + Math.sin(a) * 11;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.strokeStyle = '#e8cd8c';
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }
      // 晷针（三角立刃）
      ctx.beginPath();
      ctx.moveTo(33, 37);
      ctx.lineTo(28, 12);
      ctx.lineTo(38, 35);
      ctx.closePath();
      const gg = ctx.createLinearGradient(28, 12, 38, 35);
      gg.addColorStop(0, '#fff0c2');
      gg.addColorStop(1, '#c59b4c');
      ctx.fillStyle = gg;
      ctx.fill();
      ctx.lineWidth = 1.2;
      ctx.strokeStyle = ink;
      ctx.stroke();
      // 顶珠
      ctx.beginPath();
      ctx.arc(28, 11.5, 2.4, 0, Math.PI * 2);
      ctx.fillStyle = '#f0d49a';
      ctx.fill();
      ctx.restore();
    } else {
      // 青玉灵晶簇：左晶、右晶、主晶（切面明暗）
      const crystal = (pts: number[][], top: number[][], right: number[][], bodyCol: string, topCol: string, sideCol: string): void => {
        ctx.beginPath();
        pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
        ctx.closePath();
        ctx.fillStyle = bodyCol;
        ctx.fill();
        ctx.beginPath();
        top.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
        ctx.closePath();
        ctx.fillStyle = topCol;
        ctx.fill();
        ctx.beginPath();
        right.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
        ctx.closePath();
        ctx.fillStyle = sideCol;
        ctx.fill();
        ctx.beginPath();
        pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
        ctx.closePath();
        ctx.lineWidth = 1.2;
        ctx.strokeStyle = '#132823';
        ctx.stroke();
      };
      // 左晶
      crystal([[15, 43], [12, 25], [20, 19], [24, 41]], [[12, 25], [18, 27], [20, 19]], [[18, 27], [24, 41], [15, 43], [12, 25]], '#7db8aa', '#b4ddd1', '#548b7e');
      // 右晶
      crystal([[41, 42], [44, 22], [52, 29], [49, 44]], [[44, 22], [47, 28], [52, 29]], [[47, 28], [49, 44], [41, 42]], '#6fa89e', '#a4d3c5', '#4b7f73');
      // 主晶
      crystal([[23, 44], [25, 16], [32, 9], [39, 16], [41, 44]], [[25, 16], [32, 21], [32, 9]], [[32, 21], [41, 44], [32, 44], [32, 21], [39, 16]], '#79b6a7', '#d2eee4', '#4f877a');
      // 金座托底
      ctx.beginPath();
      ctx.moveTo(13, 44);
      ctx.lineTo(51, 44);
      ctx.lineTo(46, 50);
      ctx.lineTo(18, 50);
      ctx.closePath();
      const gb = ctx.createLinearGradient(0, 44, 0, 50);
      gb.addColorStop(0, '#e8c782');
      gb.addColorStop(1, '#9c7635');
      ctx.fillStyle = gb;
      ctx.fill();
      ctx.lineWidth = 1.2;
      ctx.strokeStyle = ink;
      ctx.stroke();
    }
    ctx.restore();
  });
}
