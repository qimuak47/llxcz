/**
 * 天品法宝「开袋」演出（v1.2.34）。
 *
 * 触发：敌人掉落**天品**法宝时（神之手必掉；内门弟子 / 老祖按掉落表也有小概率）。
 * 流程（总长 2 秒，整段期间游戏暂停）：
 *   0.00s  压暗全场，储物袋从上方落下
 *   0.35s  袋子左右抖动蓄力，袋口透出金光
 *   0.90s  **开袋**：袋口张开 → 白光炸开 → 金色光芒旋转 → 法宝图标弹出
 *   1.00s  火花四散，法宝悬浮
 *   2.00s  光效收尾，调用 `onDone()`（GameScene 恢复游戏并显示「获得法宝」提示）
 *
 * 美术全部用 Canvas2D 烘成纹理（与石碑 / 卡片同一套 `bakeCanvasTexture`），
 * 不引入外部图片；纹理按 key 缓存，一个会话只画一次。
 */
import Phaser from 'phaser';
import { bakeCanvasTexture } from '../utils/artCache';
import { UI_DEPTH } from '../utils/depth';
import { treasureIconTexture } from '../entities/TreasureArt';

/** 演出总时长（毫秒）—— 与「暂停 2 秒」一致 */
export const BAG_FX_MS = 2000;

// 自带全屏遮罩的模态开箱演出：走独立 MODAL_FX(140)，不随世界播报 ANNOUNCE(95) 降到弹窗之下
const DEPTH = UI_DEPTH.MODAL_FX;

/** 储物袋（闭合 / 张开两种状态） */
function bagTexture(scene: Phaser.Scene, open: boolean): string {
  return bakeCanvasTexture(scene, `fx/treasure-bag/${open ? 'open' : 'closed'}`, 128, 150, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    const cx = w / 2;
    const top = open ? 46 : 54;
    const bottom = h - 8;
    const mouth = open ? 38 : 19;

    // 袋身：上窄下圆的一只布袋
    const body = () => {
      ctx.beginPath();
      ctx.moveTo(cx - mouth, top);
      ctx.bezierCurveTo(cx - 60, top + 28, cx - 56, bottom - 12, cx - 28, bottom);
      ctx.lineTo(cx + 28, bottom);
      ctx.bezierCurveTo(cx + 56, bottom - 12, cx + 60, top + 28, cx + mouth, top);
      ctx.closePath();
    };
    const g = ctx.createLinearGradient(0, top, 0, bottom);
    g.addColorStop(0, '#96633a');
    g.addColorStop(0.45, '#5f3620');
    g.addColorStop(1, '#2a150d');
    body();
    ctx.fillStyle = g;
    ctx.fill();

    ctx.save();
    body();
    ctx.clip();
    // 左上高光
    const hl = ctx.createRadialGradient(cx - 20, top + 38, 2, cx - 20, top + 38, 46);
    hl.addColorStop(0, 'rgba(255,224,178,0.34)');
    hl.addColorStop(1, 'rgba(255,224,178,0)');
    ctx.fillStyle = hl;
    ctx.fillRect(0, 0, w, h);
    // 袋身云纹（和主角袍子同一套白祥云，画淡一点免得抢法宝）
    ctx.strokeStyle = 'rgba(255,240,210,0.22)';
    ctx.lineWidth = 2.2;
    ctx.lineCap = 'round';
    const cloud = (ox: number, oy: number, r: number) => {
      ctx.beginPath();
      ctx.arc(ox, oy, r, Math.PI * 0.15, Math.PI * 1.55);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(ox + r * 1.25, oy + r * 0.2, r * 0.72, Math.PI * 0.2, Math.PI * 1.5);
      ctx.stroke();
    };
    cloud(cx - 22, top + 56, 9);
    cloud(cx + 12, top + 74, 7);
    // 袋底暗影
    const sh = ctx.createLinearGradient(0, bottom - 26, 0, bottom);
    sh.addColorStop(0, 'rgba(0,0,0,0)');
    sh.addColorStop(1, 'rgba(0,0,0,0.45)');
    ctx.fillStyle = sh;
    ctx.fillRect(0, bottom - 26, w, 26);
    ctx.restore();

    body();
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#1b0d07';
    ctx.stroke();

    if (!open) {
      // 束口：麻绳 + 结 + 两条绳尾
      ctx.strokeStyle = '#d9b56a';
      ctx.lineWidth = 4;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(cx - mouth - 3, top + 7);
      ctx.quadraticCurveTo(cx, top + 13, cx + mouth + 3, top + 7);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx + 4, top + 10);
      ctx.quadraticCurveTo(cx + 16, top + 22, cx + 13, top + 34);
      ctx.moveTo(cx - 2, top + 10);
      ctx.quadraticCurveTo(cx - 12, top + 24, cx - 8, top + 36);
      ctx.stroke();
      ctx.fillStyle = '#f0cf85';
      ctx.beginPath();
      ctx.arc(cx, top + 9, 5.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = '#7a5a22';
      ctx.stroke();
      // 袋口褶皱
      ctx.strokeStyle = 'rgba(20,10,6,0.55)';
      ctx.lineWidth = 2;
      for (const dx of [-9, 0, 9]) {
        ctx.beginPath();
        ctx.moveTo(cx + dx, top - 2);
        ctx.lineTo(cx + dx * 0.7, top + 5);
        ctx.stroke();
      }
    } else {
      // 张开的袋口：椭圆开口 + 内部透出的金光
      ctx.beginPath();
      ctx.ellipse(cx, top, mouth, 13, 0, 0, Math.PI * 2);
      ctx.fillStyle = '#1a0d07';
      ctx.fill();
      const inner = ctx.createRadialGradient(cx, top, 2, cx, top, mouth);
      inner.addColorStop(0, 'rgba(255,246,200,0.95)');
      inner.addColorStop(0.55, 'rgba(255,213,79,0.55)');
      inner.addColorStop(1, 'rgba(255,213,79,0)');
      ctx.fillStyle = inner;
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#ffd54f';
      ctx.stroke();
    }
  });
}

/** 柔光圆斑 */
function glowTexture(scene: Phaser.Scene): string {
  return bakeCanvasTexture(scene, 'fx/treasure-bag/glow', 220, 220, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    const g = ctx.createRadialGradient(w / 2, h / 2, 4, w / 2, h / 2, w / 2);
    g.addColorStop(0, 'rgba(255,255,255,0.95)');
    g.addColorStop(0.35, 'rgba(255,236,170,0.5)');
    g.addColorStop(1, 'rgba(255,213,79,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  });
}

/** 放射光芒 */
function raysTexture(scene: Phaser.Scene): string {
  return bakeCanvasTexture(scene, 'fx/treasure-bag/rays', 420, 420, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    ctx.save();
    ctx.translate(w / 2, h / 2);
    const R = w / 2;
    const n = 16;
    for (let i = 0; i < n; i++) {
      const a0 = (i / n) * Math.PI * 2;
      const a1 = a0 + ((Math.PI * 2) / n) * (i % 2 === 0 ? 0.42 : 0.24);
      const g = ctx.createRadialGradient(0, 0, 12, 0, 0, R);
      g.addColorStop(0, 'rgba(255,250,220,0.9)');
      g.addColorStop(0.5, 'rgba(255,213,79,0.42)');
      g.addColorStop(1, 'rgba(255,213,79,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, R, a0, a1);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  });
}

/** 四角星火花 */
function sparkTexture(scene: Phaser.Scene): string {
  return bakeCanvasTexture(scene, 'fx/treasure-bag/spark', 28, 28, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    ctx.save();
    ctx.translate(w / 2, h / 2);
    const r = w / 2 - 2;
    const star = (k: number) => {
      ctx.beginPath();
      for (let i = 0; i < 4; i++) {
        const a = (i * Math.PI) / 2;
        ctx.lineTo(Math.cos(a) * r * k, Math.sin(a) * r * k);
        const a2 = a + Math.PI / 4;
        ctx.lineTo(Math.cos(a2) * r * 0.26 * k, Math.sin(a2) * r * 0.26 * k);
      }
      ctx.closePath();
    };
    // 先描一圈深色，再画白芯：火花落在金色光芒上也能读出来
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(60,30,0,0.85)';
    ctx.lineWidth = 4;
    star(1);
    ctx.stroke();
    ctx.fillStyle = '#fffbe6';
    star(1);
    ctx.fill();
    ctx.restore();
  });
}

export interface BagFxOptions {
  /** 视口中心（世界坐标）与视口尺寸 */
  cx: number;
  cy: number;
  viewW: number;
  viewH: number;
  /** 法宝 id（决定弹出的图标）与品阶色（决定光晕色调） */
  treasureId: string;
  gradeColor: number;
  /** 演出结束（2 秒后）回调：恢复游戏 + 显示获得提示 */
  onDone: () => void;
}

/**
 * 播放开袋演出。调用方负责先暂停游戏；本函数只管画面，结束回调里再恢复。
 */
export function playTreasureBagOpen(scene: Phaser.Scene, opts: BagFxOptions): void {
  const { cx, cy, viewW, viewH, treasureId, gradeColor, onDone } = opts;
  const closedTex = bagTexture(scene, false);
  const openTex = bagTexture(scene, true);
  const glowTex = glowTexture(scene);
  const raysTex = raysTexture(scene);
  const sparkTex = sparkTexture(scene);

  const parts: Phaser.GameObjects.GameObject[] = [];
  const keep = <T extends Phaser.GameObjects.GameObject>(o: T): T => { parts.push(o); return o; };

  // 注意：Shape 的 fillAlpha 与对象 alpha 是两笔，fillAlpha=0 时再 tween alpha 也照样看不见
  const mask = keep(scene.add.rectangle(cx, cy, viewW, viewH, 0x020405, 1).setAlpha(0).setDepth(DEPTH));
  const glow = keep(scene.add.image(cx, cy + 6, glowTex).setDepth(DEPTH + 1).setScale(0.4).setAlpha(0).setTint(gradeColor));
  const rays = keep(scene.add.image(cx, cy - 44, raysTex).setDepth(DEPTH + 2).setScale(0.3).setAlpha(0));
  const bag = keep(scene.add.image(cx, cy - 6, closedTex).setDepth(DEPTH + 3).setScale(0.2).setAlpha(0));
  const iconImg = scene.add.image(cx, cy - 4, treasureIconTexture(scene, treasureId)).setDepth(DEPTH + 4).setAlpha(0);
  // 新图标贴图为 128px（旧版 96px），按纹理像素宽折算倍率，屏幕上最终大小与旧版完全一致
  const iconK = 96 / Math.max(1, iconImg.width);
  const icon = keep(iconImg.setScale(0.1 * iconK));
  const flash = keep(scene.add.circle(cx, cy - 24, 26, 0xffffff, 1).setAlpha(0).setDepth(DEPTH + 5));
  const ring = keep(scene.add.circle(cx, cy - 44, 40, 0xffffff, 0)
    .setStrokeStyle(5, 0xffe082, 1).setAlpha(0).setDepth(DEPTH + 5));

  // 0.00s：压暗 + 袋子落下
  scene.tweens.add({ targets: mask, alpha: 0.68, duration: 260, ease: 'Sine.easeOut' });
  scene.tweens.add({ targets: bag, alpha: 1, scale: 1.15, y: cy + 38, duration: 340, ease: 'Back.easeOut' });

  // 0.35s：抖动蓄力 + 袋口透光
  scene.tweens.add({
    targets: bag, angle: { from: -9, to: 9 }, duration: 130, delay: 360, yoyo: true, repeat: 3, ease: 'Sine.easeInOut',
  });
  scene.tweens.add({ targets: glow, alpha: 0.5, scale: 1.1, duration: 520, delay: 380, ease: 'Sine.easeIn' });

  // 0.90s：开袋
  scene.time.delayedCall(900, () => {
    if (!bag.scene) return;
    bag.setTexture(openTex);
    scene.tweens.add({ targets: bag, scaleX: 1.3, scaleY: 0.98, duration: 110, yoyo: true, ease: 'Quad.easeOut' });
    scene.tweens.add({ targets: bag, alpha: 0.9, y: cy + 50, duration: 520, delay: 120, ease: 'Sine.easeOut' });

    flash.setAlpha(0.95);
    scene.tweens.add({ targets: flash, scale: 6.5, alpha: 0, duration: 430, ease: 'Cubic.easeOut' });
    ring.setAlpha(0.9);
    scene.tweens.add({ targets: ring, scale: 4.2, alpha: 0, duration: 620, ease: 'Cubic.easeOut' });

    scene.tweens.add({ targets: rays, alpha: 0.72, scale: 1, duration: 320, ease: 'Back.easeOut' });
    scene.tweens.add({ targets: rays, angle: 210, duration: 1100, ease: 'Linear' });
    scene.tweens.add({ targets: glow, alpha: 0.85, scale: 1.9, duration: 300, ease: 'Cubic.easeOut' });

    scene.tweens.add({ targets: icon, alpha: 1, scale: 2.2 * iconK, y: cy - 50, duration: 380, ease: 'Back.easeOut' });
    scene.tweens.add({ targets: icon, scale: 1.9 * iconK, duration: 200, delay: 380, ease: 'Sine.easeInOut' });
    scene.tweens.add({ targets: icon, y: cy - 60, duration: 650, delay: 520, yoyo: true, ease: 'Sine.easeInOut' });

    for (let i = 0; i < 20; i++) {
      const a = (i / 20) * Math.PI * 2 + Math.random() * 0.3;
      const dist = 120 + Math.random() * 130;
      const sp = keep(scene.add.image(cx, cy - 46, sparkTex)
        .setDepth(DEPTH + 4).setScale(0.8 + Math.random() * 0.8).setAlpha(0));
      const delay = 60 + i * 18;
      scene.tweens.add({ targets: sp, alpha: 1, duration: 90, delay });
      scene.tweens.add({
        targets: sp,
        x: cx + Math.cos(a) * dist,
        y: cy - 46 + Math.sin(a) * dist,
        angle: 180,
        duration: 700 + Math.random() * 300,
        delay,
        ease: 'Cubic.easeOut',
      });
      scene.tweens.add({ targets: sp, alpha: 0, scale: 0.2, duration: 300, delay: delay + 480 });
    }
  });

  // 1.75s：光效收尾
  scene.time.delayedCall(1750, () => {
    if (!bag.scene) return;
    scene.tweens.add({ targets: [rays, glow], alpha: 0, duration: 240, ease: 'Sine.easeIn' });
    scene.tweens.add({ targets: bag, alpha: 0, duration: 240, ease: 'Sine.easeIn' });
  });

  // 2.00s：结束
  scene.time.delayedCall(BAG_FX_MS, () => {
    for (const p of parts) p.destroy();
    onDone();
  });
}
