/**
 * 草根汲取 · 地面领域表现。
 *
 * 原实现（GameScene 内联）的问题：
 *   1. 覆盖范围只是一个 `fillCircle(range, 0.2)` 的平涂绿盘，边缘硬、中间空，
 *      读起来像「地上铺了一张半透明绿纸」而不是「地气被抽走」；
 *   2. 8 条触手是 `lineStyle(3)` 的等宽带折线，没有粗细变化、没有枝叶，
 *      旋转时整片一起转，像风扇不像草木；
 *   3. 每 50ms `clear()` 后重绘 8×5 段折线 —— 既是视觉问题也是性能问题
 *      （违反 artCache 的约定：矢量只烘焙一次）。
 *
 * 现改为四层叠加：
 *   土气晕染（烘焙径向盘）+ 根纹法阵（烘焙环形纹样，缓慢自转）
 * + 藤蔓（每个朝向一张烘焙贴图，各自生长 / 各自摇曳 / 各自缩放）
 * + 精气流（每秒一次向内飞向施术者的粒子 + 地面浮起的绿色微尘）。
 *
 * 性能约定：
 *   - 全部纹理走 bakeArt，全局缓存，同种外观只烘焙一次；
 *   - 贴图数量固定（1 晕染 + 1 法阵 + 8 藤蔓），不随敌人数增长；
 *   - 摇曳交给 tween（yoyo），模块内没有每帧重绘代码；
 *   - 粒子走调用方传入的共享池，本模块不新建粒子对象。
 */
import Phaser from 'phaser';
import { ELEMENT_COLORS } from './ElementSystem';
import { WORLD_DEPTH } from '../utils/depth';
import { bakeArt } from '../utils/artCache';
import { EmitParticleFn } from '../utils/fx';

/** 藤蔓贴图边长（根部在左、尖端在右，使用时按 origin 对齐中心点） */
const VINE_CANVAS = 384;
/** 藤蔓根部的画布内缩（留 10px 给描边不被裁） */
const VINE_ROOT = 10;
/** 根部在画布中的实际 x，用作 originX，保证根须正好落在施法点 */
const VINE_ORIGIN_X = VINE_ROOT / VINE_CANVAS;
/** 主藤在画布内的有效长度 */
const VINE_LEN = VINE_CANVAS - VINE_ROOT - 10;
/** 藤蔓条数 */
const VINE_COUNT = 8;
/** 藤蔓变体数量（贴图复用，避免 8 张不同纹理） */
const VINE_VARIANTS = 3;

/** 藤蔓配色：暗描边 / 主体 / 高光 / 嫩尖 */
const VINE_DARK = 0x1f4222;
const VINE_BODY = 0x4caf50;
const VINE_BODY_ALT = 0x43a047;
const VINE_LIGHT = 0xa5d6a7;
const VINE_TIP = 0xdcedc8;
/** 叶面 / 嫩叶（比藤身浅一档，但不能太白，否则在暗底上像碎纸片） */
const LEAF_GREEN = 0x8bc34a;
const LEAF_TIP = 0xaed581;
/** 精气流颜色 */
const MOTE_COLOR = 0xc5e1a5;

/** 参数化路径（可导出，供其它木行藤蔓表现复用） */
export type PathFn = (t: number) => { x: number; y: number };

/**
 * 画一条**由粗到细**的条带（藤蔓 / 根须 / 叶片都靠它）。
 *
 * 与 `leaf` 一起对外导出：荆棘缠藤（ThornBurst）复用同一套笔触，
 * 两处木行藤蔓的粗细过渡与叶形才能一致 —— 各写一份迟早会漂成两种风格。
 *
 * 为什么不用 `lineStyle` 描折线：Phaser 的线宽在一整条 path 上是恒定的，
 * 想要「根部粗、尖端细」只能按法线把中心线加宽成多边形再填充。
 */
export function strand(
  g: Phaser.GameObjects.Graphics, path: PathFn,
  w0: number, w1: number, color: number, alpha: number, steps = 24,
): void {
  const top: Phaser.Types.Math.Vector2Like[] = [];
  const bot: Phaser.Types.Math.Vector2Like[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const p = path(t);
    const prev = path(Math.max(0, t - 0.02));
    const next = path(Math.min(1, t + 0.02));
    const ang = Math.atan2(next.y - prev.y, next.x - prev.x);
    // 宽度按 (1-t)^1.15 收敛，末端保留一点点厚度，避免收成锯齿毛刺
    const half = (w0 * Math.pow(1 - t, 1.15) + w1) * 0.5;
    const nx = Math.cos(ang + Math.PI / 2) * half;
    const ny = Math.sin(ang + Math.PI / 2) * half;
    top.push({ x: p.x + nx, y: p.y + ny });
    bot.push({ x: p.x - nx, y: p.y - ny });
  }
  bot.reverse();
  g.fillStyle(color, alpha);
  g.fillPoints(top.concat(bot), true);
}

/**
 * 叶片：橄榄形（中间最宽）+ 一道叶脉。
 *
 * 第一版用的是「细长条带」，缩到 0.35 倍后只剩 3px 宽的白绿细片，
 * 在暗背景上被读成"飘着的碎片"而不是叶子。改成中间鼓起的透镜形，
 * 叶片才有面积，也能压住深色底。
 */
export function leaf(
  g: Phaser.GameObjects.Graphics,
  x: number, y: number, ang: number, len: number, wid: number,
  color: number, alpha: number,
): void {
  const pts: Phaser.Types.Math.Vector2Like[] = [];
  const cos = Math.cos(ang);
  const sin = Math.sin(ang);
  const nx = Math.cos(ang + Math.PI / 2);
  const ny = Math.sin(ang + Math.PI / 2);
  const N = 8;
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    const w = Math.sin(t * Math.PI) * wid * 0.5;
    pts.push({ x: x + cos * len * t + nx * w, y: y + sin * len * t + ny * w });
  }
  for (let i = N - 1; i >= 1; i--) {
    const t = i / N;
    const w = Math.sin(t * Math.PI) * wid * 0.5;
    pts.push({ x: x + cos * len * t - nx * w, y: y + sin * len * t - ny * w });
  }
  g.fillStyle(color, alpha);
  g.fillPoints(pts, true);
  // 叶脉：压在中轴上，颜色比叶面深一档，缩图后仍能看出"这是一片叶"
  g.lineStyle(1.2, VINE_BODY_ALT, alpha * 0.75);
  g.lineBetween(x, y, x + cos * len * 0.86, y + sin * len * 0.86);
}

/**
 * 绘制一株藤蔓（局部坐标）。
 * 结构：根部短须 → 主藤三层（暗边 / 主体 / 高光）→ 三条侧枝 + 叶 → 顶端嫩芽 + 卷须。
 */
function drawVine(
  g: Phaser.GameObjects.Graphics, cx: number, cy: number, size: number, variant: number,
): void {
  const len = size - VINE_ROOT - 10;
  // 曲率必须够大：藤蔓缩到 range/VINE_LEN（约 0.35 倍）后，
  // 画布上 20px 的波动只剩 7px，看起来就是一根直线，八个方向一齐伸直 → 海星。
  const amp = 34 + variant * 11;
  const phase = variant * 1.9;
  const bow = (variant - 1) * 30;
  const main: PathFn = (t) => ({
    x: VINE_ROOT + len * t,
    y: cy + Math.sin(t * Math.PI * 1.25 + phase) * amp * t + bow * t * t,
  });

  // 根部：三根反向短须，交代「从土里钻出来」
  for (let i = 0; i < 3; i++) {
    const a = Math.PI + (i - 1) * 0.75;
    strand(
      g,
      (t) => ({ x: VINE_ROOT + 2 + Math.cos(a) * 18 * t, y: cy + Math.sin(a) * 18 * t }),
      5, 0.5, VINE_DARK, 0.7, 6,
    );
  }

  // 主藤：暗色描边 → 主体 → 顶部高光（错开 2px 做出圆柱感）
  strand(g, main, 17, 1.8, VINE_DARK, 0.9);
  strand(g, main, 12.5, 1.1, variant === 1 ? VINE_BODY_ALT : VINE_BODY, 1);
  strand(g, (t) => {
    const p = main(t);
    return { x: p.x, y: p.y - 2.6 };
  }, 3.8, 0.4, VINE_LIGHT, 0.5);

  // 沿藤的弯须：只在单侧长，且必须带弧度 —— 直的一小段在缩图后
  // 会被读成"扎在藤上的白色碎片"，弯的才像草木的卷须。
  for (let k = 0; k < 3; k++) {
    const t0 = 0.24 + k * 0.22;
    const p = main(t0);
    const dir = k % 2 === 0 ? 1 : -1;
    const tAng = Math.atan2(main(t0 + 0.02).y - p.y, main(t0 + 0.02).x - p.x) + dir * 1.0;
    strand(g, (t) => {
      const a = tAng + t * 1.5 * dir;
      const r = 20 * t;
      return { x: p.x + Math.cos(a) * r, y: p.y + Math.sin(a) * r };
    }, 3.2, 0.4, VINE_BODY, 0.7, 10);
  }

  // 侧枝 + 叶：左右交替，长度递增，避免"像梳子一样整齐"
  const branchT = [0.32, 0.56, 0.78];
  for (let b = 0; b < branchT.length; b++) {
    const t0 = branchT[b] + variant * 0.02;
    const base = main(t0);
    const dir = b % 2 === 0 ? -1 : 1;
    const blen = 30 + b * 12 + variant * 5;
    const tangent = Math.atan2(main(t0 + 0.02).y - base.y, main(t0 + 0.02).x - base.x);
    const bang = tangent + dir * (0.7 + b * 0.16);
    const bp: PathFn = (t) => ({
      x: base.x + Math.cos(bang) * blen * t,
      y: base.y + Math.sin(bang) * blen * t + t * t * dir * 9,
    });
    strand(g, bp, 9, 0.7, VINE_DARK, 0.85, 12);
    strand(g, bp, 6.5, 0.6, VINE_BODY, 0.95, 12);
    // 枝尖挂叶：叶柄几乎贴着枝端，否则细枝缩到 0.35 倍后看不见，
    // 叶子会被读成"浮在空中的碎片"
    const tip = bp(0.96);
    leaf(g, tip.x, tip.y, bang + dir * 0.35, 30, 15, LEAF_GREEN, 0.88);
  }

  // 顶端：一片嫩叶 + 一条向内卷的须
  const tip = main(1);
  const tipDir = Math.atan2(tip.y - main(0.96).y, tip.x - main(0.96).x);
  leaf(g, tip.x, tip.y, tipDir - 0.3, 32, 16, LEAF_TIP, 0.9);
  strand(g, (t) => {
    const a = tipDir + 0.4 + t * 2.4;
    const r = 16 * (1 - t * 0.55);
    return { x: tip.x + Math.cos(a) * r, y: tip.y + Math.sin(a) * r };
  }, 2.8, 0.4, VINE_LIGHT, 0.6, 12);
}

/** 取（并首次烘焙）藤蔓纹理 */
function vineTexture(scene: Phaser.Scene, variant: number): string {
  return bakeArt(scene, `wood/drain/vine${variant}`, VINE_CANVAS, (g, cx, cy) => {
    drawVine(g, cx, cy, VINE_CANVAS, variant);
  });
}

/**
 * 土气晕染盘：范围内柔和的绿色沉积。
 * Graphics 没有径向渐变，用 8 层同心圆由外向内叠加出衰减（与外圈描边一起压住硬边）。
 */
function fieldTexture(scene: Phaser.Scene): string {
  return bakeArt(scene, 'wood/drain/field', 256, (g, cx, cy) => {
    for (let i = 8; i >= 1; i--) {
      g.fillStyle(0x2f6b32, 0.028);
      g.fillCircle(cx, cy, 120 * (i / 8));
    }
    g.fillStyle(ELEMENT_COLORS.wood, 0.05);
    g.fillCircle(cx, cy, 84);
    g.fillStyle(0x9ccc65, 0.04);
    g.fillCircle(cx, cy, 46);
    // 湿土边：外面压一圈深色，避免"绿饼"边缘
    g.lineStyle(3, 0x33691e, 0.3);
    g.strokeCircle(cx, cy, 120);
    g.lineStyle(1, VINE_LIGHT, 0.16);
    g.strokeCircle(cx, cy, 113);
  });
}

/** 根纹法阵：一圈刻度 + 12 组内折根须，缓慢自转 */
function ringTexture(scene: Phaser.Scene): string {
  return bakeArt(scene, 'wood/drain/ring', 256, (g, cx, cy) => {
    const R = 120;
    g.lineStyle(2, 0x9ccc65, 0.45);
    g.strokeCircle(cx, cy, R);
    g.lineStyle(1, 0x7cb342, 0.3);
    g.strokeCircle(cx, cy, R - 12);
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const long = i % 3 === 0;
      const r0 = R - (long ? 20 : 10);
      // 刻度
      g.lineStyle(long ? 2.4 : 1.4, long ? 0xc5e1a5 : 0x7cb342, 0.55);
      g.lineBetween(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0,
        cx + Math.cos(a) * R, cy + Math.sin(a) * R);
      // 每条刻度根部再分两根小须，往内勾
      const fork = a + (long ? 0.12 : -0.12);
      for (const s of [-1, 1]) {
        g.beginPath();
        g.moveTo(cx + Math.cos(a) * (R - 4), cy + Math.sin(a) * (R - 4));
        g.lineTo(cx + Math.cos(fork + s * 0.09) * (R - 16), cy + Math.sin(fork + s * 0.09) * (R - 16));
        g.strokePath();
      }
      // 外圈小点
      g.fillStyle(0xdcedc8, 0.35);
      g.fillCircle(cx + Math.cos(a + 0.26) * (R - 6), cy + Math.sin(a + 0.26) * (R - 6), 1.6);
    }
  });
}

/** 领域句柄 */
export interface WoodDrainField {
  /** 立即结束并清空所有对象与计时器（幂等） */
  destroy(): void;
}

/**
 * 生成一片草根汲取领域。
 *
 * @param range    作用半径（与法术实际判定一致，玩家靠它判断打到哪）
 * @param duration 持续秒数
 * @param getTarget 吸取目标（一般传玩家），让精气流"流向"目标而不是无方向乱飘
 */
export function spawnWoodDrainField(
  scene: Phaser.Scene,
  emit: EmitParticleFn | null,
  x: number, y: number, range: number, duration: number,
  getTarget?: () => { x: number; y: number } | null,
): WoodDrainField {
  const parts: Phaser.GameObjects.GameObject[] = [];
  const timers: Phaser.Time.TimerEvent[] = [];
  let done = false;

  const diameter = range * 2;

  // ===== 1. 土气晕染（最底：地面层）=====
  const field = scene.add.image(x, y, fieldTexture(scene))
    .setDepth(WORLD_DEPTH.GROUND_AURA)
    .setDisplaySize(diameter, diameter)
    .setAlpha(0);
  parts.push(field);
  scene.tweens.add({ targets: field, alpha: 0.95, duration: 240, ease: 'Sine.easeOut' });
  // 呼吸：淡入结束后才开始，避免与上一条 tween 抢 alpha
  scene.tweens.add({
    targets: field, alpha: { from: 0.95, to: 0.72 },
    delay: 240, duration: 1500, yoyo: true, repeat: -1, ease: 'Sine.easeInOut',
  });

  // ===== 2. 根纹法阵（缓慢自转，交代"法阵已铺开"）=====
  const ringScale = (diameter * 1.02) / 256;
  const ring = scene.add.image(x, y, ringTexture(scene))
    .setDepth(WORLD_DEPTH.GROUND_AURA)
    .setAlpha(0)
    .setScale(ringScale * 0.82);
  parts.push(ring);
  scene.tweens.add({
    targets: ring,
    alpha: 0.9,
    scaleX: ringScale,
    scaleY: ringScale,
    duration: 380,
    ease: 'Back.easeOut',
  });
  scene.tweens.add({
    targets: ring, angle: 360, delay: 380, duration: 14000, repeat: -1,
  });

  // ===== 3. 藤蔓（8 个朝向，各自生长 / 摇曳 / 缩放）=====
  const vines: Phaser.GameObjects.Image[] = [];
  for (let i = 0; i < VINE_COUNT; i++) {
    const variant = i % VINE_VARIANTS;
    // 均分朝向再加抖动，避免正圆对称的"风扇感"
    const baseAngle = (i / VINE_COUNT) * Math.PI * 2 + (Math.random() - 0.5) * 0.5;
    const stretch = 0.86 + Math.random() * 0.3;
    // 长短必须错开：8 条一样长、都顶到判定圈上，就会读成"海星"而不是草丛
    const reach = 0.58 + Math.random() * 0.44;
    const targetScaleX = (range / VINE_LEN) * reach;

    const vine = scene.add.image(x, y, vineTexture(scene, variant))
      .setDepth(WORLD_DEPTH.WOOD_VINE)
      .setOrigin(VINE_ORIGIN_X, 0.5)
      .setAngle(Phaser.Math.RadToDeg(baseAngle))
      .setAlpha(0)
      .setScale(0.12, stretch);
    parts.push(vine);
    vines.push(vine);

    // 生长：先从根部抽出来（scaleX 0.12 → 目标），带一点回弹
    scene.tweens.add({
      targets: vine,
      scaleX: targetScaleX,
      scaleY: stretch,
      alpha: 1,
      delay: 40 + i * 45,
      duration: 360,
      ease: 'Back.easeOut',
    });
    // 摇曳：在朝向附近小幅摆动，各自周期错开
    scene.tweens.add({
      targets: vine,
      angle: { from: Phaser.Math.RadToDeg(baseAngle) - 3.2, to: Phaser.Math.RadToDeg(baseAngle) + 3.2 },
      delay: 420 + i * 40,
      duration: 820 + i * 55,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut',
    });
  }

  // ===== 4. 每秒脉冲：法阵一亮 + 精气流向目标 =====
  let pulseIndex = 0;
  const pulse = (): void => {
    if (done) return;
    const idx = pulseIndex++;
    // 脉冲环：复用 ring 纹理，从 0.9 倍涨到 1.06 倍并淡出
    const pr = scene.add.image(x, y, ringTexture(scene))
      .setDepth(WORLD_DEPTH.GROUND_AURA)
      .setDisplaySize(diameter * 0.9, diameter * 0.9)
      .setAlpha(0.55)
      .setTint(0xdcedc8);
    scene.tweens.add({
      targets: pr,
      scaleX: diameter * 1.06 / 256,
      scaleY: diameter * 1.06 / 256,
      angle: idx % 2 === 0 ? 18 : -18,
      alpha: 0,
      duration: 520,
      ease: 'Cubic.easeOut',
      onComplete: () => pr.destroy(),
    });

    if (!emit) return;
    // 精气流：从领域边缘吸向目标（没有目标时向内收，读作"天地之气归于一处"）
    const target = getTarget?.() ?? { x, y };
    for (let i = 0; i < 5; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = range * (0.55 + Math.random() * 0.42);
      const sx = x + Math.cos(a) * r;
      const sy = y + Math.sin(a) * r;
      const dx = target.x - sx;
      const dy = target.y - sy;
      const d = Math.hypot(dx, dy) || 1;
      const spd = 170 + Math.random() * 90;
      emit(
        sx, sy, (dx / d) * spd, (dy / d) * spd,
        i % 2 === 0 ? MOTE_COLOR : ELEMENT_COLORS.wood,
        0.34 + Math.random() * 0.14, 1.05 + Math.random() * 0.35,
      );
    }
  };

  // 起手就先脉冲一次（与首跳伤害对齐），此后每秒一次
  pulse();
  // 之后还剩 floor(duration)-1 次（最后一次与淡出重合，不补）
  const extraPulse = Math.floor(duration) - 1;
  if (extraPulse > 0) {
    timers.push(scene.time.addEvent({
      delay: 1000,
      repeat: extraPulse - 1,
      callback: pulse,
    }));
  }

  // ===== 5. 地面浮尘：细水长流地冒一点绿气，撑满整段持续时间 =====
  if (emit) {
    timers.push(scene.time.addEvent({
      delay: 150,
      loop: true,
      callback: () => {
        if (done) return;
        const a = Math.random() * Math.PI * 2;
        const r = Math.random() * range * 0.85;
        emit(
          x + Math.cos(a) * r, y + Math.sin(a) * r,
          (Math.random() - 0.5) * 34, -34 - Math.random() * 46,
          ELEMENT_COLORS.wood, 0.55 + Math.random() * 0.4, 0.85, false, 0.55,
        );
      },
    }));
  }

  // ===== 6. 收尾：淡出后销毁 =====
  const fadeOut = (): void => {
    scene.tweens.add({
      targets: [field, ring, ...vines],
      alpha: 0,
      duration: 380,
      ease: 'Sine.easeIn',
      onComplete: () => destroy(),
    });
  };
  timers.push(scene.time.delayedCall(duration * 1000, fadeOut));

  function destroy(): void {
    if (done) return;
    done = true;
    for (const t of timers) t.remove(false);
    timers.length = 0;
    for (const p of parts) {
      if (p.active) p.destroy();
    }
    parts.length = 0;
    vines.length = 0;
  }

  return { destroy };
}
