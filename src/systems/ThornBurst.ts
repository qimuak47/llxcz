/**
 * 荆棘缠藤 · 破土爆发表现。
 *
 * 原实现（GameScene 内联）的问题：
 *   1. 10 条 `lineStyle(4)` 的等宽两段折线 + 末端一个圆点 —— 没有粗细过渡、
 *      没有刺、没有叶，缩到 165px 半径后就是「地上插了几根绿签子」；
 *   2. 整体只做了一次 alpha 淡出，没有"破土"这个动作，读不出爆发感；
 *   3. 定身是纯数值（slowMul = 0），画面上没有任何「敌人被缠住」的证据。
 *
 * 现在的结构（四层 + 一层反馈）：
 *   翻土（烘焙：土色沉积 + 放射裂纹 + 木行法阵外环）
 *   → 冲击环 ×2（快环白、慢环绿）
 *   → 荆棘簇 ×9（烘焙 3 变体，每簇：主藤三层 + 交错棘刺 + 侧枝带叶 + 顶端三叉）
 *   → 命中目标脚下的缠绕环（按目标体积缩放，收缩一次再随爆发一起消失）
 *   → 破土碎屑粒子（走调用方共享池）
 *
 * 性能约定（与 WoodDrainField 一致）：
 *   - 全部纹理走 bakeArt，全局缓存，同种外观只烘焙一次；
 *   - 贴图数量固定（1 翻土 + 3 荆棘变体 + 1 缠绕环），不随持续时间增长；
 *   - 没有每帧重绘：生长 / 收缩 / 淡出全部交给 tween。
 */
import Phaser from 'phaser';
import { ELEMENT_COLORS } from './ElementSystem';
import { WORLD_DEPTH } from '../utils/depth';
import { bakeArt } from '../utils/artCache';
import { EmitParticleFn } from '../utils/fx';
import { strand, leaf, type PathFn } from './WoodDrainField';

/** 荆棘簇画布边长（根部在左、尖端在右） */
const CLUSTER_CANVAS = 320;
/** 根部在画布内的缩进（留白给描边） */
const CLUSTER_ROOT = 12;
/** 根部在画布中的实际比例，用作 originX，保证根部正好落在施法点 */
const CLUSTER_ORIGIN_X = CLUSTER_ROOT / CLUSTER_CANVAS;
/** 主荆棘在画布内的有效长度 */
const CLUSTER_LEN = CLUSTER_CANVAS - CLUSTER_ROOT - 12;
/** 一圈插几簇 */
const CLUSTER_COUNT = 9;
/** 变体数量（贴图复用，避免 9 张不同纹理） */
const CLUSTER_VARIANTS = 3;
/**
 * 荆棘的「内圈起点」相对作用半径的比例。
 *
 * 不能从 0 开始长：那样每根藤都从施术者脚下钻出来，人物会被完全埋掉
 * （实测在 165 半径下主角只剩一个脑袋露在藤里）。留出 18% 的空地，
 * 画面读作「荆棘在四周炸开、中间站着自己」，也不会挡血条与走位视线。
 */
const CLUSTER_INNER_RATIO = 0.18;

/**
 * 配色。
 *
 * 底色是宣纸 `#ded5c2`（相对亮度 ≈ 0.67），所以荆棘必须「墨线 + 中调绿 + 亮尖」
 * 三段式：只靠绿色填充会和纸底糊在一起（这套结论在妖兽美术里已验证过）。
 */
const THORN_INK = 0x1b3218;
const THORN_BODY = 0x6f9b3c;
const THORN_BODY_ALT = 0x5d8a33;
const THORN_LIGHT = 0xb9d97e;
const THORN_TIP = 0xe6f2c2;
const LEAF_BODY = 0x86b54a;
/** 翻起的泥土 / 裂纹 */
const SOIL = 0x3a2a18;

/**
 * 一根刺：墨线三角打底 + 主体三角 + 尖端高光。
 *
 * 刻意画成「底宽、尖长、略微后掠」——正视的等边三角形会读成"小旗"，
 * 后掠 0.22 弧度之后才有倒钩的意味。
 */
function thorn(
  g: Phaser.GameObjects.Graphics,
  x: number, y: number, ang: number, len: number, wid: number,
): void {
  const cos = Math.cos(ang);
  const sin = Math.sin(ang);
  const nx = -sin;
  const ny = cos;
  const sweep = -0.22;
  const tipX = x + Math.cos(ang + sweep) * len;
  const tipY = y + Math.sin(ang + sweep) * len;

  // 墨线：整体放大一圈垫在下面
  g.fillStyle(THORN_INK, 0.9);
  g.fillTriangle(
    tipX + cos * 1.6, tipY + sin * 1.6,
    x + nx * (wid * 0.5 + 1.1), y + ny * (wid * 0.5 + 1.1),
    x - nx * (wid * 0.5 + 1.1), y - ny * (wid * 0.5 + 1.1),
  );
  // 主体
  g.fillStyle(THORN_BODY_ALT, 1);
  g.fillTriangle(
    tipX, tipY,
    x + nx * wid * 0.5, y + ny * wid * 0.5,
    x - nx * wid * 0.5, y - ny * wid * 0.5,
  );
  // 尖：只在靠尖端那一小块，避免整根刺发白
  g.fillStyle(THORN_TIP, 0.95);
  g.fillTriangle(
    tipX, tipY,
    x + cos * len * 0.52 + nx * wid * 0.22, y + sin * len * 0.52 + ny * wid * 0.22,
    x + cos * len * 0.52 - nx * wid * 0.22, y + sin * len * 0.52 - ny * wid * 0.22,
  );
}

/**
 * 绘制一簇荆棘（局部坐标，根部在画布左侧）。
 *
 * 结构：根部短须 → 主藤三层（墨线 / 主体 / 受光）→ 6 根交错棘刺
 *      → 2 条侧枝（各挂 2 刺 + 1 叶）→ 顶端三叉尖 + 一卷须。
 */
function drawThornCluster(
  g: Phaser.GameObjects.Graphics,
  cx: number, cy: number,
  size: number, variant: number,
): void {
  const len = size - CLUSTER_ROOT - 12;
  const phase = variant * 2.1;
  // 曲率：缩到 0.3 倍后 26px 的波动只剩 8px，太小会读成直线
  const amp = 26 + variant * 13;
  const main: PathFn = (t) => ({
    x: CLUSTER_ROOT + len * t,
    y: cy + Math.sin(t * Math.PI * 1.15 + phase) * amp * t,
  });

  // ---- 根部：三根反向短须，交代「从土里崩出来」----
  for (let i = 0; i < 3; i++) {
    const a = Math.PI + (i - 1) * 0.8;
    strand(
      g,
      (t) => ({ x: CLUSTER_ROOT + 2 + Math.cos(a) * 16 * t, y: cy + Math.sin(a) * 16 * t }),
      6, 0.6, THORN_INK, 0.75, 6,
    );
  }

  // ---- 主藤：墨线 → 主体 → 顶部受光 ----
  strand(g, main, 15, 1.6, THORN_INK, 0.95);
  strand(g, main, 10.5, 1.0, variant === 1 ? THORN_BODY_ALT : THORN_BODY, 1);
  strand(g, (t) => {
    const p = main(t);
    return { x: p.x, y: p.y - 2.2 };
  }, 3.2, 0.4, THORN_LIGHT, 0.45);

  // ---- 棘刺：沿主藤左右交错，长度有长短才不像梳子 ----
  for (let k = 0; k < 6; k++) {
    const t0 = 0.13 + k * 0.14;
    const p = main(t0);
    const q = main(Math.min(1, t0 + 0.02));
    const tang = Math.atan2(q.y - p.y, q.x - p.x);
    const dir = k % 2 === 0 ? 1 : -1;
    thorn(g, p.x, p.y, tang + dir * (1.02 + (k % 3) * 0.14), 15 + (k % 3) * 7, 6.5);
  }

  // ---- 侧枝：左右交替，末端挂叶 ----
  for (let b = 0; b < 2; b++) {
    const t0 = 0.4 + b * 0.28;
    const base = main(t0);
    const q = main(Math.min(1, t0 + 0.02));
    const tang = Math.atan2(q.y - base.y, q.x - base.x);
    const dir = b % 2 === 0 ? -1 : 1;
    const blen = 44 + b * 16 + variant * 6;
    const bang = tang + dir * (0.86 + b * 0.12);
    const bp: PathFn = (t) => ({
      x: base.x + Math.cos(bang) * blen * t,
      y: base.y + Math.sin(bang) * blen * t + t * t * dir * 10,
    });
    strand(g, bp, 9, 0.8, THORN_INK, 0.92, 12);
    strand(g, bp, 6, 0.5, THORN_BODY_ALT, 0.98, 12);
    for (let k = 0; k < 2; k++) {
      const tt = 0.34 + k * 0.3;
      const p = bp(tt);
      thorn(g, p.x, p.y, bang + (k % 2 === 0 ? 1.1 : -1.1), 12 + k * 4, 5);
    }
    const tip = bp(0.94);
    leaf(g, tip.x, tip.y, bang + dir * 0.4, 26, 13, LEAF_BODY, 0.9);
  }

  // ---- 顶端：三叉尖 + 一卷须 ----
  const tipP = main(1);
  const prev = main(0.97);
  const tipDir = Math.atan2(tipP.y - prev.y, tipP.x - prev.x);
  for (const off of [-0.52, 0, 0.52]) {
    thorn(g, tipP.x, tipP.y, tipDir + off, off === 0 ? 26 : 17, 6);
  }
  strand(g, (t) => {
    const a = tipDir + 0.6 + t * 2.2;
    const r = 18 * (1 - t * 0.5);
    return { x: tipP.x + Math.cos(a) * r, y: tipP.y + Math.sin(a) * r };
  }, 2.6, 0.4, THORN_LIGHT, 0.7, 12);
}

/** 取（并首次烘焙）荆棘簇纹理 */
function clusterTexture(scene: Phaser.Scene, variant: number): string {
  return bakeArt(scene, `thorn/cluster${variant}`, CLUSTER_CANVAS, (g, cx, cy) => {
    drawThornCluster(g, cx, cy, CLUSTER_CANVAS, variant);
  });
}

/**
 * 翻土底盘：土色沉积 + 放射裂纹 + 木行法阵外环。
 *
 * 必须有这一层：没有它，9 簇荆棘看着是「浮在地面上的贴纸」；
 * 有了翻起的土和裂纹，才读作「地面被顶开」。
 */
function groundTexture(scene: Phaser.Scene): string {
  return bakeArt(scene, 'thorn/ground', 256, (g, cx, cy) => {
    // 沉积：由外向内叠 6 层，做出柔和的衰减（Graphics 没有径向渐变）
    for (let i = 6; i >= 1; i--) {
      g.fillStyle(SOIL, 0.045);
      g.fillCircle(cx, cy, 122 * (i / 6));
    }
    // 裂纹：三节折线，越往外越细
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 + 0.3;
      const len = 72 + Math.random() * 44;
      g.lineStyle(i % 3 === 0 ? 3 : 1.8, SOIL, 0.5);
      g.beginPath();
      g.moveTo(cx + Math.cos(a) * 16, cy + Math.sin(a) * 16);
      g.lineTo(cx + Math.cos(a + 0.18) * len * 0.58, cy + Math.sin(a + 0.18) * len * 0.58);
      g.lineTo(cx + Math.cos(a - 0.1) * len, cy + Math.sin(a - 0.1) * len);
      g.strokePath();
      // 裂纹末端一枚小土块，避免线条"凭空断掉"
      g.fillStyle(SOIL, 0.42);
      g.fillCircle(cx + Math.cos(a - 0.1) * len, cy + Math.sin(a - 0.1) * len, 2.4);
    }
    // 木行法阵外环：一圈刻度，交代「这是法术不是野草」
    g.lineStyle(2, ELEMENT_COLORS.wood, 0.34);
    g.strokeCircle(cx, cy, 118);
    g.lineStyle(1, THORN_LIGHT, 0.22);
    g.strokeCircle(cx, cy, 110);
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const long = i % 4 === 0;
      g.lineStyle(long ? 2.2 : 1.2, long ? THORN_LIGHT : ELEMENT_COLORS.wood, 0.4);
      g.lineBetween(
        cx + Math.cos(a) * (118 - (long ? 14 : 7)), cy + Math.sin(a) * (118 - (long ? 14 : 7)),
        cx + Math.cos(a) * 118, cy + Math.sin(a) * 118,
      );
    }
  });
}

/** 缠绕环：被定身的目标脚下那一圈带刺的椭圆 */
function bindTexture(scene: Phaser.Scene): string {
  return bakeArt(scene, 'thorn/bind', 128, (g, cx, cy) => {
    g.lineStyle(5, THORN_INK, 0.8);
    g.strokeEllipse(cx, cy, 106, 72);
    g.lineStyle(2.6, THORN_BODY, 0.95);
    g.strokeEllipse(cx, cy, 106, 72);
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      const ex = cx + Math.cos(a) * 51;
      const ey = cy + Math.sin(a) * 34;
      thorn(g, ex, ey, a, 12, 5);
    }
  });
}

/** 爆发句柄 */
export interface ThornBurst {
  /** 在某个被缠住的目标脚下加一圈荆棘（爆发之后再调用也有效） */
  bind(x: number, y: number, radius: number): void;
  /** 立即清空（幂等） */
  destroy(): void;
}

/**
 * 生成一次荆棘缠藤的破土爆发。
 *
 * @param range    作用半径（与判定一致：玩家靠它判断打到了哪）
 * @param rootDur  定身秒数（藤蔓存活时间与之对齐，敌人解控时藤蔓正好消失）
 */
export function spawnThornBurst(
  scene: Phaser.Scene,
  emit: EmitParticleFn | null,
  x: number, y: number,
  range: number, rootDur: number,
): ThornBurst {
  const parts: Phaser.GameObjects.GameObject[] = [];
  let done = false;

  // ===== 1. 翻土底盘 =====
  // 深度取 GROUND_AURA（地表层）：它是地面贴花，必须压在妖兽 / 玩家之下。
  // 用 FX_LOW 会整片盖在敌人身上（半透明黑土蒙住所有人）。
  const groundScale = (range * 2.1) / 256;
  const ground = scene.add.image(x, y, groundTexture(scene))
    .setDepth(WORLD_DEPTH.GROUND_AURA)
    .setAlpha(0)
    .setScale(groundScale * 0.6);
  parts.push(ground);
  scene.tweens.add({ targets: ground, alpha: 0.9, duration: 200, ease: 'Sine.easeOut' });
  scene.tweens.add({
    targets: ground,
    scaleX: groundScale,
    scaleY: groundScale,
    duration: 300,
    ease: 'Cubic.easeOut',
  });

  // ===== 2. 冲击环 ×2（快环白、慢环绿）=====
  for (let i = 0; i < 2; i++) {
    const ring = scene.add.circle(x, y, 12, ELEMENT_COLORS.wood, 0)
      .setStrokeStyle(6 - i * 3, i === 0 ? THORN_TIP : ELEMENT_COLORS.wood, 0.9 - i * 0.3)
      .setDepth(WORLD_DEPTH.FX);
    parts.push(ring);
    scene.tweens.add({
      targets: ring,
      scale: (range / 12) * (i === 0 ? 1 : 0.8),
      alpha: 0,
      duration: 300 + i * 200,
      ease: 'Cubic.easeOut',
    });
  }

  // ===== 3. 荆棘簇 ×9 =====
  const inner = range * CLUSTER_INNER_RATIO;
  for (let i = 0; i < CLUSTER_COUNT; i++) {
    const variant = i % CLUSTER_VARIANTS;
    // 均分朝向再加抖动：正圆对称会读成"太阳"
    const baseAngle = (i / CLUSTER_COUNT) * Math.PI * 2 + (Math.random() - 0.5) * 0.34;
    // 长短错开：一样长、都顶到判定圈上就成"海星"
    const reach = 0.62 + Math.random() * 0.34;
    const stretch = 0.9 + Math.random() * 0.24;
    // 根部落在内圈上，伸出的长度扣掉内圈（尖端仍然对齐到 range × reach）
    const targetScaleX = Math.max(0.12, (range * reach - inner) / CLUSTER_LEN);
    const rootX = x + Math.cos(baseAngle) * inner;
    const rootY = y + Math.sin(baseAngle) * inner;

    const img = scene.add.image(rootX, rootY, clusterTexture(scene, variant))
      .setDepth(WORLD_DEPTH.WOOD_VINE)
      .setOrigin(CLUSTER_ORIGIN_X, 0.5)
      .setAngle(Phaser.Math.RadToDeg(baseAngle))
      .setScale(0.08, stretch)
      .setAlpha(0);
    parts.push(img);
    scene.tweens.add({
      targets: img,
      scaleX: targetScaleX,
      alpha: 1,
      delay: i * 24,
      duration: 300,
      ease: 'Back.easeOut',
    });
  }

  // ===== 4. 破土碎屑 =====
  if (emit) {
    for (let i = 0; i < 24; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 90 + Math.random() * 190;
      const isSoil = i % 3 === 0;
      emit(
        x + Math.cos(a) * 14, y + Math.sin(a) * 14,
        Math.cos(a) * spd, Math.sin(a) * spd,
        isSoil ? SOIL : (i % 3 === 1 ? ELEMENT_COLORS.wood : THORN_LIGHT),
        0.42 + Math.random() * 0.3,
        1 + Math.random() * 0.7,
      );
    }
  }

  // ===== 5. 收尾：与定身同时结束 =====
  const fadeOut = (): void => {
    if (done) return;
    scene.tweens.add({
      targets: parts,
      alpha: 0,
      duration: 340,
      ease: 'Sine.easeIn',
      onComplete: () => destroy(),
    });
  };
  scene.time.delayedCall(Math.max(500, rootDur * 1000), fadeOut);

  function destroy(): void {
    if (done) return;
    done = true;
    for (const p of parts) {
      if (p.active) p.destroy();
    }
    parts.length = 0;
  }

  return {
    bind(bx: number, by: number, radius: number): void {
      if (done) return;
      const ring = scene.add.image(bx, by, bindTexture(scene))
        .setDepth(WORLD_DEPTH.WOOD_VINE)
        .setDisplaySize(radius * 2.6, radius * 2.6)
        .setAlpha(0)
        .setAngle(-24 + Math.random() * 48);
      parts.push(ring);
      scene.tweens.add({ targets: ring, alpha: 0.95, duration: 110, ease: 'Sine.easeOut' });
      // 收紧一下：读作"被缠住"，而不是"脚下贴了张图"
      scene.tweens.add({
        targets: ring,
        scaleX: ring.scaleX * 0.84,
        scaleY: ring.scaleY * 0.84,
        delay: 120,
        duration: 240,
        ease: 'Sine.easeInOut',
      });
    },
    destroy,
  };
}
