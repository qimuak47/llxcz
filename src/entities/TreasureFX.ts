/**
 * TreasureFX —— 法宝「发动动画」的专用表现层。
 *
 * 原先八种法宝特效的收尾都是一句
 *   `add.circle(x, y, 10, 色, 0.5).setStrokeStyle(4, 白, 1)` + `scale: range / 10`
 * ——同一个「空心圆从脚下炸开」用了五次（斩妖符 / 召雷符 / 停云风波锁 / 回春诀 /
 * 绿日光阴），玩家只能靠颜色区分是哪件法宝在响。这一版按「法宝各自的意象」
 * 重做成五种互不相似的动画，保留原动画唯一做对的一件事：**范围可读**
 * （每种仍有一圈贴着真实判定半径的淡环，且都在 400ms 内走完）。
 *
 * 分工：
 *   · 静态造型（云纹锁环、日晷盘、雷柱、斩痕、叶芽……）走 Canvas2D 烘一次纹理，
 *     渐变与细描边是 Graphics 画不出来的；
 *   · 运动（旋转、收束、飞散、指针扫盘）走 tween，与帧率无关；
 *   · 本模块只画，不改任何数值与目标筛选 —— 命中谁由 TreasureSpecials 决定。
 */
import Phaser from 'phaser';
import { COLORS } from '../utils/colors';
import { WORLD_DEPTH } from '../utils/depth';
import { bakeCanvasTexture } from '../utils/artCache';

export type TreasureFxKind =
  /** 斩妖符：朱笔断符 */
  | 'slay'
  /** 召雷符：云雷落顶 */
  | 'thunder'
  /** 停云风波锁：霜云扣锁 */
  | 'freeze'
  /** 回春诀：藤芽生发 */
  | 'heal'
  /** 绿日光阴：日晷停辰 */
  | 'chrono';

/** 发动动画的总时长（毫秒）：三种「场」类特效共用这个节奏，避免快慢不一 */
const FIELD_MS = 640;

/**
 * 绿日光阴的配色（2026-12-12 改为「明亮的青金」）。
 *
 * 亮青做环与芒尖、金只给指针：全金会跟斩妖符/召雷符的暖调撞在一起，
 * 全青又会和停云风波锁的霜蓝糊成一片 —— 各占一半才在宣纸底上认得出是日晷。
 */
const CHRONO_JADE = 0x8cf6d6;
const CHRONO_GOLD = 0xffd45e;

/* ============================ 纹理烘焙 ============================ */

/** 斩妖符的两道交叉斩痕（宣纸上的朱笔 + 白芯） */
function bakeSlash(scene: Phaser.Scene): string {
  return bakeCanvasTexture(scene, 'treasureFx/slash', 180, 180, (ctx, w, h) => {
    const cx = w / 2;
    const cy = h / 2;
    const blade = (angle: number, len: number) => {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(angle);
      // 枣核形刃身：中间最宽，两端收成尖 —— 比直线更像「一挥」
      const grad = ctx.createLinearGradient(0, 0, len, 0);
      grad.addColorStop(0, 'rgba(255,90,80,0.05)');
      grad.addColorStop(0.45, 'rgba(255,82,82,0.85)');
      grad.addColorStop(1, 'rgba(255,235,220,0.95)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(0, -6.5);
      ctx.quadraticCurveTo(len * 0.55, -3.2, len, 0);
      ctx.quadraticCurveTo(len * 0.55, 3.2, 0, 6.5);
      ctx.quadraticCurveTo(6, 0, 0, -6.5);
      ctx.fill();
      // 白芯：一击的「锋」
      ctx.strokeStyle = 'rgba(255,255,255,0.9)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(6, 0);
      ctx.lineTo(len * 0.96, 0);
      ctx.stroke();
      ctx.restore();
    };
    blade(-Math.PI * 0.32, 82);
    blade(Math.PI * 0.30, 78);
  });
}

/** 召雷符的落雷柱：一条主雷 + 两条分叉，白芯黄边 */
function bakeThunderColumn(scene: Phaser.Scene, variant: number): string {
  return bakeCanvasTexture(scene, `treasureFx/thunder${variant}`, 110, 380, (ctx, w, h) => {
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, 'rgba(255,214,0,0.25)');
    grad.addColorStop(0.4, 'rgba(255,206,0,1)');
    grad.addColorStop(1, 'rgba(255,246,200,1)');
    /** 折线雷：`width` 是线宽，`jag` 是横向抖动幅度 */
    const bolt = (x0: number, width: number, jag: number, stops: number, seed: number) => {
      const pts: [number, number][] = [];
      // 固定种子式抖动：同一张纹理每次都一样（烘焙只做一次），但三张变体互不相同
      let rnd = seed;
      const next = () => { rnd = (rnd * 9301 + 49297) % 233280; return rnd / 233280; };
      for (let i = 0; i <= stops; i++) {
        const t = i / stops;
        const sway = (i === 0 || i === stops) ? 0 : (next() * 2 - 1) * jag;
        pts.push([x0 + sway, t * h]);
      }
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (const p of pts.slice(1)) ctx.lineTo(p[0], p[1]);
      ctx.strokeStyle = grad;
      ctx.lineWidth = width;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.stroke();
    };
    bolt(w / 2, 15, 11, 9, 1000 + variant * 977);
    bolt(w / 2, 4, 11, 9, 1000 + variant * 977);   // 白芯压在黄雷上
    ctx.globalAlpha = 0.7;
    bolt(w / 2 + 17, 3.5, 14, 5, 2000 + variant * 613);   // 分叉
    bolt(w / 2 - 16, 3, 13, 5, 3000 + variant * 419);
    ctx.globalAlpha = 1;
  });
}

/** 召雷符的雷云：压在头顶的一团，紫灰渐变（云团全部收在画布内，避免露矩形边） */
function bakeStormCloud(scene: Phaser.Scene): string {
  return bakeCanvasTexture(scene, 'treasureFx/cloud', 300, 150, (ctx, w, h) => {
    const puffs: [number, number, number][] = [
      [0.26, 0.6, 0.2], [0.44, 0.44, 0.24], [0.62, 0.5, 0.22], [0.74, 0.62, 0.18], [0.4, 0.7, 0.18], [0.56, 0.72, 0.16],
    ];
    for (const [px, py, pr] of puffs) {
      const g = ctx.createRadialGradient(px * w, py * h, 2, px * w, py * h, pr * w);
      // 宣纸底色很亮，云必须**压暗**才读得出来（浅灰紫在这里等于不存在）
      g.addColorStop(0, 'rgba(74,66,96,0.96)');
      g.addColorStop(0.55, 'rgba(52,46,72,0.9)');
      g.addColorStop(1, 'rgba(38,33,54,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(px * w, py * h, pr * w, 0, Math.PI * 2);
      ctx.fill();
    }
    // 云底一道冷黄：落雷前的蓄势。只画在椭圆遮罩内，不留直边
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(w / 2, h * 0.62, w * 0.36, h * 0.17, 0, 0, Math.PI * 2);
    ctx.clip();
    const under = ctx.createLinearGradient(0, h * 0.45, 0, h * 0.8);
    under.addColorStop(0, 'rgba(255,225,90,0)');
    under.addColorStop(1, 'rgba(255,225,90,0.6)');
    ctx.fillStyle = under;
    ctx.fillRect(0, h * 0.45, w, h * 0.4);
    ctx.restore();
  });
}

/**
 * 停云风波锁的「霜云锁环」：三重六边锁框 + 八段卷云纹。
 *
 * 这是这一件的专属记号 —— 其它法宝都是圆形，只有它画成**
 * 带锁扣的六边形环**，玩家一眼能认出是「锁」在响。
 */
function bakeLockRing(scene: Phaser.Scene): string {
  return bakeCanvasTexture(scene, 'treasureFx/lockRing', 240, 240, (ctx, w, h) => {
    const cx = w / 2;
    const cy = h / 2;
    ctx.translate(cx, cy);
    // 冰蓝压深一档：`127,216,255` 放在宣纸底上几乎和背景同亮度
    const ice = 'rgba(26,132,180,';
    // 六边锁框（双线）
    for (const [r, lw, a] of [[98, 2.4, 0.95], [88, 1.2, 0.55]] as const) {
      ctx.beginPath();
      for (let i = 0; i <= 6; i++) {
        const ang = (i / 6) * Math.PI * 2 - Math.PI / 2;
        const x = Math.cos(ang) * r;
        const y = Math.sin(ang) * r;
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = `${ice}${a})`;
      ctx.lineWidth = lw * 2;
      ctx.stroke();
      ctx.strokeStyle = `rgba(235,250,255,${a * 0.85})`;
      ctx.lineWidth = lw * 0.7;
      ctx.stroke();
    }
    // 六个锁扣（顶点上的小方块）
    for (let i = 0; i < 6; i++) {
      const ang = (i / 6) * Math.PI * 2 - Math.PI / 2;
      ctx.save();
      ctx.translate(Math.cos(ang) * 98, Math.sin(ang) * 98);
      ctx.rotate(ang + Math.PI / 4);
      ctx.fillStyle = 'rgba(210,245,255,0.95)';
      ctx.fillRect(-4, -4, 8, 8);
      ctx.restore();
    }
    // 八段卷云纹：每段是「两个反向小弧」，中式云头的写法
    ctx.strokeStyle = `${ice}0.9)`;
    ctx.lineWidth = 3.4;
    for (let i = 0; i < 8; i++) {
      ctx.save();
      ctx.rotate((i / 8) * Math.PI * 2);
      ctx.beginPath();
      ctx.arc(70, 0, 9, Math.PI * 0.15, Math.PI * 1.35);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(78, 3, 5.5, Math.PI * 0.9, Math.PI * 2.05);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(235,250,255,0.8)';
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.arc(70, 0, 9, Math.PI * 0.15, Math.PI * 1.35);
      ctx.stroke();
      ctx.strokeStyle = `${ice}0.9)`;
      ctx.lineWidth = 3.4;
      ctx.restore();
    }
    // 内侧冷雾：让环「有厚度」
    const fog = ctx.createRadialGradient(0, 0, 60, 0, 0, 100);
    fog.addColorStop(0, 'rgba(140,220,250,0)');
    fog.addColorStop(1, 'rgba(140,220,250,0.3)');
    ctx.fillStyle = fog;
    ctx.beginPath();
    ctx.arc(0, 0, 100, 0, Math.PI * 2);
    ctx.fill();
  });
}

/** 停云风波锁的挂锁剪影（发动瞬间从中心浮起的那枚锁） */
function bakeLockBody(scene: Phaser.Scene): string {
  return bakeCanvasTexture(scene, 'treasureFx/lock', 56, 68, (ctx, w, h) => {
    ctx.strokeStyle = 'rgba(210,245,255,0.95)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(w / 2, 28, 14, Math.PI, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = 'rgba(127,216,255,0.9)';
    // 圆角矩形手写路径：旧 WebView 没有 `ctx.roundRect`（项目里其它烘焙代码同口径）
    const l = 8, t = 28, rw = w - 16, rh = h - 36, rad = 5;
    ctx.beginPath();
    ctx.moveTo(l + rad, t);
    ctx.lineTo(l + rw - rad, t);
    ctx.quadraticCurveTo(l + rw, t, l + rw, t + rad);
    ctx.lineTo(l + rw, t + rh - rad);
    ctx.quadraticCurveTo(l + rw, t + rh, l + rw - rad, t + rh);
    ctx.lineTo(l + rad, t + rh);
    ctx.quadraticCurveTo(l, t + rh, l, t + rh - rad);
    ctx.lineTo(l, t + rad);
    ctx.quadraticCurveTo(l, t, l + rad, t);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.lineWidth = 1.6;
    ctx.stroke();
    // 锁孔
    ctx.fillStyle = 'rgba(20,40,60,0.9)';
    ctx.beginPath();
    ctx.arc(w / 2, 44, 3.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillRect(w / 2 - 1.4, 44, 2.8, 8);
  });
}

/**
 * 召雷符的地面焦痕：软边的焦黑斑，跟着雷一起淡出。
 *
 * 第一版用 `add.ellipse(..., 0x2a1f14, 0.5)` 直接铺一块实心褐椭圆 ——
 * 在宣纸底色上读起来像「地上破了个洞」，而不像「刚被雷劈过」。
 * 改成径向渐变：边缘化开、中间留一点余烬的暖色。
 */
function bakeCharMark(scene: Phaser.Scene): string {
  return bakeCanvasTexture(scene, 'treasureFx/char', 220, 130, (ctx, w, h) => {
    const g = ctx.createRadialGradient(w / 2, h / 2, 4, w / 2, h / 2, w * 0.5);
    g.addColorStop(0, 'rgba(58,40,24,0.62)');
    g.addColorStop(0.55, 'rgba(48,34,22,0.34)');
    g.addColorStop(1, 'rgba(40,30,20,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(w / 2, h / 2, w * 0.5, h * 0.5, 0, 0, Math.PI * 2);
    ctx.fill();
    // 余烬：几点暖色亮点，交代「刚劈下来」
    ctx.fillStyle = 'rgba(255,150,60,0.55)';
    for (let i = 0; i < 7; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = Math.random() * w * 0.3;
      ctx.beginPath();
      ctx.arc(w / 2 + Math.cos(a) * r, h / 2 + Math.sin(a) * r * 0.6, 1.6 + Math.random() * 1.6, 0, Math.PI * 2);
      ctx.fill();
    }
  });
}

/** 冰晶：六向雪花，向四方飘散用 */
function bakeIceShard(scene: Phaser.Scene): string {
  return bakeCanvasTexture(scene, 'treasureFx/ice', 24, 24, (ctx, w, h) => {
    ctx.translate(w / 2, h / 2);
    ctx.strokeStyle = 'rgba(220,248,255,0.95)';
    ctx.lineWidth = 1.6;
    for (let i = 0; i < 3; i++) {
      ctx.save();
      ctx.rotate((i / 3) * Math.PI);
      ctx.beginPath();
      ctx.moveTo(-10, 0);
      ctx.lineTo(10, 0);
      ctx.moveTo(6, 0);
      ctx.lineTo(10, -3.2);
      ctx.moveTo(6, 0);
      ctx.lineTo(10, 3.2);
      ctx.moveTo(-6, 0);
      ctx.lineTo(-10, -3.2);
      ctx.moveTo(-6, 0);
      ctx.lineTo(-10, 3.2);
      ctx.stroke();
      ctx.restore();
    }
  });
}

/** 回春诀的叶芽：一片带叶脉的嫩叶，沿半径向外生长 */
function bakeLeaf(scene: Phaser.Scene): string {
  return bakeCanvasTexture(scene, 'treasureFx/leaf', 52, 62, (ctx, w, h) => {
    // 叶子要**胖**：第一版是细长条，在宣纸底上远看只是一根浅绿毛刺
    const cx = w / 2;
    const grad = ctx.createLinearGradient(cx, h, cx, 0);
    grad.addColorStop(0, 'rgba(46,110,52,1)');
    grad.addColorStop(0.55, 'rgba(92,168,80,1)');
    grad.addColorStop(1, 'rgba(180,214,120,1)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(cx, h - 3);
    ctx.quadraticCurveTo(w - 3, h * 0.66, cx, 3);
    ctx.quadraticCurveTo(3, h * 0.66, cx, h - 3);
    ctx.fill();
    ctx.strokeStyle = 'rgba(28,64,32,0.85)';
    ctx.lineWidth = 2.2;
    ctx.stroke();
    // 主脉 + 三条侧脉：亮到能读出「这是一片叶子」
    ctx.strokeStyle = 'rgba(226,244,196,0.95)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx, h - 6);
    ctx.lineTo(cx, 8);
    ctx.stroke();
    ctx.lineWidth = 1.5;
    for (let i = 1; i <= 3; i++) {
      const t = i / 4;
      const y = h - 8 - (h - 18) * t;
      ctx.beginPath();
      ctx.moveTo(cx, y);
      ctx.lineTo(cx + (w * 0.28) * (1 - t * 0.5), y - 7);
      ctx.moveTo(cx, y);
      ctx.lineTo(cx - (w * 0.28) * (1 - t * 0.5), y - 7);
      ctx.stroke();
    }
  });
}

/**
 * 绿日光阴的日晷盘：24 刻度（12 长 12 短）+ 内圈云纹 + 中心孔。
 *
 * 与停云风波锁的六边形刻意区分：它是**正圆 + 计时刻度**，
 * 「时间」这件事必须靠刻度读出来，光一个圆环读不出日晷。
 */
function bakeSundial(scene: Phaser.Scene): string {
  return bakeCanvasTexture(scene, 'treasureFx/sundial', 300, 300, (ctx, w, h) => {
    const cx = w / 2;
    const cy = h / 2;
    /**
     * 一根线画两遍：深青打底 + 亮青金压芯（宣纸底上单色细线对比不足）。
     * 绿日光阴的主色是**青金**：青是「光阴流转」的冷调，金留给指针与芒尖，
     * 两者都不够深或不够亮时先加深/提亮底芯，而不是往画面里加第三种颜色。
     */
    const twoTone = (
      x1: number, y1: number, x2: number, y2: number, dark: number, bright: number,
    ) => {
      ctx.strokeStyle = 'rgba(9,78,86,0.94)';
      ctx.lineWidth = dark;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(136,246,214,1)';
      ctx.lineWidth = bright;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    };
    const ring = (r: number, dark: number, bright: number) => {
      ctx.strokeStyle = 'rgba(9,78,86,0.94)';
      ctx.lineWidth = dark;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(136,246,214,1)';
      ctx.lineWidth = bright;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
    };
    ring(126, 9, 5);
    ring(100, 4, 2);
    // 内圈描一道金：青是主体，但要有一笔金压住中心，否则在宣纸底上只剩一片荧光青
    ctx.strokeStyle = 'rgba(198,142,26,0.9)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(cx, cy, 62, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,214,94,1)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, 62, 0, Math.PI * 2);
    ctx.stroke();
    // 24 道刻度：极坐标直接算端点（不靠 ctx.rotate —— 上一版靠 rotate 画，纹理里刻度整个丢了）
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2 - Math.PI / 2;
      const long = i % 2 === 0;
      const r1 = long ? 122 : 118;
      const r2 = long ? 103 : 110;
      twoTone(
        cx + Math.cos(a) * r1, cy + Math.sin(a) * r1,
        cx + Math.cos(a) * r2, cy + Math.sin(a) * r2,
        long ? 7 : 4, long ? 3.4 : 1.8,
      );
    }
    // 十二辰位的小点
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2 - Math.PI / 2;
      const px = cx + Math.cos(a) * 84;
      const py = cy + Math.sin(a) * 84;
      // 辰位点用金：十二个亮点是「时刻」的锚，也是青金里那一半金
      ctx.fillStyle = 'rgba(240,186,48,0.95)';
      ctx.beginPath();
      ctx.arc(px, py, 3.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,241,180,1)';
      ctx.beginPath();
      ctx.arc(px, py, 1.9, 0, Math.PI * 2);
      ctx.fill();
    }
    const core = ctx.createRadialGradient(cx, cy, 0, cx, cy, 66);
    core.addColorStop(0, 'rgba(255,226,130,0.5)');
    core.addColorStop(0.55, 'rgba(240,180,40,0.18)');
    core.addColorStop(1, 'rgba(240,180,40,0)');
    ctx.fillStyle = core;
    ctx.beginPath();
    ctx.arc(cx, cy, 66, 0, Math.PI * 2);
    ctx.fill();
  });
}

/** 范围可读环：贴着真实判定半径的一圈淡环，400ms 内走完（所有特效共用） */
function rangeRing(
  scene: Phaser.Scene, x: number, y: number, radius: number, color: number, alpha = 0.55,
): void {
  const ring = scene.add.circle(x, y, radius, color, 0)
    .setStrokeStyle(3, color, alpha)
    .setDepth(WORLD_DEPTH.FX_LOW);
  ring.setScale(0.08);
  scene.tweens.add({
    targets: ring, scale: 1, alpha: 0, duration: 420, ease: 'Cubic.easeOut',
    onComplete: () => ring.destroy(),
  });
}

/** 斩妖符：朱笔断符 —— 交叉斩痕 + 符纸碎片四散 */
function playSlay(scene: Phaser.Scene, x: number, y: number, radius: number): void {
  rangeRing(scene, x, y, radius, COLORS.DANGER, 0.6);
  const slash = scene.add.image(x, y, bakeSlash(scene))
    .setDepth(WORLD_DEPTH.FX)
    .setBlendMode(Phaser.BlendModes.ADD);
  slash.setScale(0.55, 0.35).setAlpha(0);
  scene.tweens.add({
    targets: slash, scaleX: 1.25, scaleY: 1.25, alpha: 0.95,
    duration: 90, ease: 'Back.easeOut',
  });
  scene.tweens.add({
    targets: slash, alpha: 0, duration: 260, delay: 220,
    onComplete: () => slash.destroy(),
  });
  // 符纸碎片：只做 10 片，且全部在 380ms 内飞完 —— 这是「斩符」不是「放烟花」
  for (let i = 0; i < 10; i++) {
    const ang = (i / 10) * Math.PI * 2 + Math.random() * 0.5;
    const dist = radius * (0.16 + Math.random() * 0.22);
    const slip = scene.add.rectangle(x, y, 5 + Math.random() * 4, 9 + Math.random() * 5, 0xd8342a)
      .setDepth(WORLD_DEPTH.FX)
      .setStrokeStyle(0.8, 0xffe9c8, 0.85);
    slip.setRotation(ang);
    scene.tweens.add({
      targets: slip,
      x: x + Math.cos(ang) * dist,
      y: y + Math.sin(ang) * dist,
      rotation: ang + Math.PI * (1.2 + Math.random()),
      alpha: 0,
      duration: 320 + Math.random() * 120,
      ease: 'Cubic.easeOut',
      onComplete: () => slip.destroy(),
    });
  }
}

/** 召雷符：云雷落顶 —— 头顶聚云 + 三道落雷 + 地面焦痕 */
function playThunder(scene: Phaser.Scene, x: number, y: number, radius: number): void {
  rangeRing(scene, x, y, radius, COLORS.INFO, 0.5);
  // 雷云：压在头顶（不遮住脚下的范围环）
  const cloud = scene.add.image(x, y - 132, bakeStormCloud(scene))
    .setDepth(WORLD_DEPTH.FX_TOP).setAlpha(0).setScale(1.05, 0.95);
  scene.tweens.add({ targets: cloud, alpha: 0.9, scaleX: 0.78, duration: 120, ease: 'Quad.easeOut' });
  scene.tweens.add({
    targets: cloud, alpha: 0, duration: 260, delay: 260, onComplete: () => cloud.destroy(),
  });
  // 三道落雷，错开 60ms 落下，落点横向铺开
  for (let i = 0; i < 3; i++) {
    const dx = (i - 1) * 46 + (Math.random() * 2 - 1) * 16;
    const bolt = scene.add.image(x + dx, y - 90, bakeThunderColumn(scene, i))
      .setDepth(WORLD_DEPTH.FX)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setOrigin(0.5, 1)
      .setScale(1, 0.2)
      .setAlpha(0);
    scene.tweens.add({
      targets: bolt, scaleY: 1, alpha: 1, duration: 70, delay: i * 55, ease: 'Quad.easeOut',
    });
    scene.tweens.add({
      targets: bolt, alpha: 0, duration: 150, delay: i * 55 + 110,
      onComplete: () => bolt.destroy(),
    });
  }
  // 地面焦痕：软边焦黑斑（半径的 0.3 倍左右，不遮住范围环）
  const scorch = scene.add.image(x, y, bakeCharMark(scene))
    .setDepth(WORLD_DEPTH.FX_LOW)
    .setAlpha(0)
    .setScale(Math.min(1.1, radius / 900));
  scene.tweens.add({ targets: scorch, alpha: 1, duration: 90 });
  scene.tweens.add({ targets: scorch, alpha: 0, duration: 480, delay: 180, onComplete: () => scorch.destroy() });
}

/** 停云风波锁：霜云扣锁 —— 挂锁浮起 + 三重锁环「内收」 + 冰晶四散 */
function playFreeze(scene: Phaser.Scene, x: number, y: number, radius: number): void {
  rangeRing(scene, x, y, radius, 0x7fd8ff, 0.45);
  // 三重锁环：外环外扩、中环内收、内环快转 —— 只有这一件是「收」而不是「炸」。
  // 尺寸一开始就摆到终值，只补 alpha 与旋转：让它「现形」而不是「长大」，
  // 读起来是「锁扣合上」，和其余四件的「从中心炸开」在运动上区分开。
  const layers: Array<{ scale: number; rot: number; delay: number; alpha: number }> = [
    { scale: 1.35, rot: 0.4, delay: 0, alpha: 0.45 },
    { scale: 0.72, rot: -0.35, delay: 40, alpha: 1 },
    { scale: 0.95, rot: 0.7, delay: 90, alpha: 0.8 },
  ];
  for (const L of layers) {
    const ring = scene.add.image(x, y, bakeLockRing(scene))
      .setDepth(WORLD_DEPTH.FX)
      .setScale(L.scale)
      .setRotation(L.rot * 0.5)
      .setAlpha(0);
    scene.tweens.add({
      targets: ring, alpha: L.alpha, rotation: L.rot,
      duration: 220, delay: L.delay, ease: 'Cubic.easeOut',
    });
    scene.tweens.add({
      targets: ring, alpha: 0, duration: 280, delay: 380 + L.delay,
      onComplete: () => ring.destroy(),
    });
  }
  // 挂锁：在中心上方现形后淡出，交代「被锁住了」
  const lock = scene.add.image(x, y - 46, bakeLockBody(scene))
    .setDepth(WORLD_DEPTH.FX_TOP).setScale(1.5).setAlpha(0);
  scene.tweens.add({ targets: lock, alpha: 1, duration: 160, delay: 60, ease: 'Quad.easeOut' });
  scene.tweens.add({
    targets: lock, alpha: 0, duration: 240, delay: 460, onComplete: () => lock.destroy(),
  });
  // 冰晶四散：8 片，向外飘的同时自转
  for (let i = 0; i < 8; i++) {
    const ang = (i / 8) * Math.PI * 2 + Math.random() * 0.4;
    const dist = radius * (0.14 + Math.random() * 0.16);
    const shard = scene.add.image(x, y, bakeIceShard(scene))
      .setDepth(WORLD_DEPTH.FX).setAlpha(0.9).setScale(0.7 + Math.random() * 0.5);
    scene.tweens.add({
      targets: shard,
      x: x + Math.cos(ang) * dist,
      y: y + Math.sin(ang) * dist,
      rotation: Math.random() * Math.PI,
      alpha: 0,
      duration: 460 + Math.random() * 120,
      ease: 'Sine.easeOut',
      onComplete: () => shard.destroy(),
    });
  }
}

/** 回春诀：藤芽生发 —— 叶芽沿半径长出 + 光点上升 */
function playHealFx(scene: Phaser.Scene, x: number, y: number, radius: number): void {
  rangeRing(scene, x, y, radius, COLORS.GREEN, 0.4);
  // 六片叶芽：**先摆到终位**再逐个「现形」。
  // 第一版是从中心一边飞一边变大，实测在 1× 视距下前几帧几乎读不到（叶芽本来就细），
  // 现在的读法是「一圈叶子依次点亮」，更像草药在长出来。
  for (let i = 0; i < 6; i++) {
    const ang = (i / 6) * Math.PI * 2 - Math.PI / 2;
    const dist = radius * 0.72;
    const leaf = scene.add.image(
      x + Math.cos(ang) * dist, y + Math.sin(ang) * dist, bakeLeaf(scene),
    )
      .setDepth(WORLD_DEPTH.FX)
      .setScale(1.45)
      .setRotation(ang + Math.PI / 2)
      .setAlpha(0);
    scene.tweens.add({
      targets: leaf, alpha: 1, duration: 160, delay: i * 40, ease: 'Quad.easeOut',
    });
    scene.tweens.add({
      targets: leaf, alpha: 0, duration: 280, delay: 320 + i * 40,
      onComplete: () => leaf.destroy(),
    });
  }
  // 上升光点：只做 8 粒，负责「气」的方向感
  for (let i = 0; i < 8; i++) {
    const ang = Math.random() * Math.PI * 2;
    const r = radius * Math.random() * 0.5;
    const mote = scene.add.circle(x + Math.cos(ang) * r, y + Math.sin(ang) * r, 2.2, 0xdcedc8, 0.9)
      .setDepth(WORLD_DEPTH.FX).setBlendMode(Phaser.BlendModes.ADD);
    scene.tweens.add({
      targets: mote, y: mote.y - 40 - Math.random() * 30, alpha: 0,
      duration: 520 + Math.random() * 200, ease: 'Sine.easeOut',
      onComplete: () => mote.destroy(),
    });
  }
}

function playChrono(scene: Phaser.Scene, x: number, y: number, radius: number): void {
  // 主色青金：环用亮青，指针与外芒用金 —— 冷暖各占一半才读得出「青金」
  rangeRing(scene, x, y, radius, CHRONO_JADE, 0.42);
  const dial = scene.add.image(x, y, bakeSundial(scene))
    .setDepth(WORLD_DEPTH.FX_TOP)
    .setScale(0.25)
    .setAlpha(0);
  scene.tweens.add({
    targets: dial, scale: 1.2, rotation: -1.2, alpha: 1,
    duration: 240, ease: 'Cubic.easeOut',
  });
  scene.tweens.add({
    targets: dial, scale: 1.38, alpha: 0, duration: 420, delay: 300,
    onComplete: () => dial.destroy(),
  });
  // 指针：一根白金色的「辰针」扫过近一整圈 —— 时间被拨动的核心读点
  const needle = scene.add.rectangle(x, y, 3, 108, CHRONO_GOLD, 1)
    .setOrigin(0.5, 1)
    .setDepth(WORLD_DEPTH.FX_TOP)
    .setRotation(-1.2);
  needle.setY(y);
  scene.tweens.add({
    targets: needle, rotation: Math.PI * 1.4, alpha: 0,
    duration: 620, ease: 'Cubic.easeInOut', onComplete: () => needle.destroy(),
  });
  // 八向光针：向外射出的短芒
  for (let i = 0; i < 8; i++) {
    const ang = (i / 8) * Math.PI * 2;
    const spike = scene.add.rectangle(x, y, 3, 40, CHRONO_JADE, 0.9)
      .setOrigin(0.5, 1)
      .setDepth(WORLD_DEPTH.FX)
      .setRotation(ang)
      .setAlpha(0);
    scene.tweens.add({
      targets: spike,
      x: x + Math.cos(ang) * radius * 0.35,
      y: y + Math.sin(ang) * radius * 0.35,
      alpha: 0.9, duration: 160, delay: i * 12, ease: 'Quad.easeOut',
    });
    scene.tweens.add({
      targets: spike, alpha: 0, duration: 260, delay: 200 + i * 12,
      onComplete: () => spike.destroy(),
    });
  }
}

/**
 * 播放一件法宝的发动动画。
 * `radius` 只用于「范围可读环」和碎片的飞行距离，不参与任何判定。
 */
export function playTreasureFx(
  scene: Phaser.Scene, kind: TreasureFxKind, x: number, y: number, radius: number,
): void {
  const r = Math.max(40, radius);
  switch (kind) {
    case 'slay': playSlay(scene, x, y, r); break;
    case 'thunder': playThunder(scene, x, y, r); break;
    case 'freeze': playFreeze(scene, x, y, r); break;
    case 'heal': playHealFx(scene, x, y, r); break;
    case 'chrono': playChrono(scene, x, y, r); break;
  }
}
