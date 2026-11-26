/**
 * 五行法术施放特效。
 *
 * 原实现的表现是「一个描边圆 + 一圈等距散点」，问题在于：
 *   1. 只有单层描边，没有余光与内核，读起来像线框而不是能量；
 *   2. 水行光环只做 scale 1 → 1.2 的补间，几乎看不出扩散；
 *   3. 粒子无方向性、无生命周期差异，像撒了一把圆点；
 *   4. 所有法术共用同一套圆环，五行之间除了颜色没有形态差异。
 *
 * 现改为三层叠加：
 *   符文阵（地面贴图，旋转扩张，五行各有纹样）
 * + 冲击环（余光 / 主环 / 高光三层描边 + 淡填充，带一次回响）
 * + 元素粒子（走 GameScene 的共享粒子池，运动模式按元素区分）
 *
 * 性能约定：
 *   - 符文纹理每种元素只烘焙一次（bakeArt 全局缓存）；
 *   - 粒子全部复用共享池，不新建 GameObject；
 *   - 每次施法只新增 2~4 个短生命周期对象，播完即销毁。
 */
import Phaser from 'phaser';
import { Element, ELEMENT_COLORS } from './ElementSystem';
import { COLORS } from '../utils/colors';
import { WORLD_DEPTH } from '../utils/depth';
import { bakeArt, bakeCanvasTexture } from '../utils/artCache';

/**
 * 粒子发射接口。由 GameScene 传入，对接其对象池（emitHitParticle），
 * 使法术特效与命中火花共用同一份粒子上限与回收逻辑。
 */
export type EmitParticle = (
  x: number, y: number, vx: number, vy: number,
  color: number, life?: number, scale?: number, grow?: boolean,
) => void;

/** 符文阵画布边长 */
const SIGIL_SIZE = 256;
/** 符文阵绘制半径（画布留边，避免描边被裁） */
const SIGIL_R = 116;

/** 冲击环主色 + 高光色 */
const ELEMENT_CORE: Record<Element, number> = {
  none: COLORS.WHITE,
  metal: COLORS.LIGHTNING_CORE,
  wood: 0xb9f6ca,
  earth: 0xd7ccc8,
  water: 0xe1f5fe,
  fire: 0xfff59d,
};

/**
 * 绘制符文阵（局部坐标，画布中心）。
 * 结构：外圈刻度 → 内圈 → 五芒连线（五行意象）→ 元素专属纹样。
 */
function drawSigil(g: Phaser.GameObjects.Graphics, cx: number, cy: number, element: Element): void {
  const color = ELEMENT_COLORS[element] ?? COLORS.TEXT_GOLD;

  // 外圈刻度：每 3 格加长，形成罗盘感
  g.lineStyle(2, color, 0.42);
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2 - Math.PI / 2;
    const inner = i % 3 === 0 ? SIGIL_R - 16 : SIGIL_R - 7;
    g.lineBetween(
      cx + Math.cos(a) * inner, cy + Math.sin(a) * inner,
      cx + Math.cos(a) * SIGIL_R, cy + Math.sin(a) * SIGIL_R,
    );
  }

  // 内圈
  g.lineStyle(1.5, color, 0.3);
  g.strokeCircle(cx, cy, SIGIL_R - 22);

  // 五芒星：五等分顶点隔点相连
  const R5 = SIGIL_R - 30;
  const pts: { x: number; y: number }[] = [];
  for (let i = 0; i < 5; i++) {
    const a = -Math.PI / 2 + (i / 5) * Math.PI * 2;
    pts.push({ x: cx + Math.cos(a) * R5, y: cy + Math.sin(a) * R5 });
  }
  g.lineStyle(1.5, color, 0.45);
  g.beginPath();
  g.moveTo(pts[0].x, pts[0].y);
  for (const step of [2, 4, 1, 3, 0]) {
    g.lineTo(pts[step].x, pts[step].y);
  }
  g.strokePath();

  // ===== 元素专属纹样 =====
  switch (element) {
    case 'metal': {
      // 五道外指锋刃
      for (const p of pts) {
        const a = Math.atan2(p.y - cy, p.x - cx);
        g.fillStyle(color, 0.8);
        g.fillTriangle(
          p.x + Math.cos(a) * 26, p.y + Math.sin(a) * 26,
          p.x + Math.cos(a + 2.4) * 9, p.y + Math.sin(a + 2.4) * 9,
          p.x + Math.cos(a - 2.4) * 9, p.y + Math.sin(a - 2.4) * 9,
        );
      }
      break;
    }
    case 'wood': {
      // 五条内卷的藤须
      g.lineStyle(2, color, 0.55);
      for (let i = 0; i < 5; i++) {
        const a0 = -Math.PI / 2 + (i / 5) * Math.PI * 2;
        g.beginPath();
        for (let k = 0; k <= 10; k++) {
          const t = k / 10;
          const a = a0 + t * 1.7;
          const r = (SIGIL_R - 34) * (1 - t * 0.6);
          const px = cx + Math.cos(a) * r;
          const py = cy + Math.sin(a) * r;
          if (k === 0) g.moveTo(px, py); else g.lineTo(px, py);
        }
        g.strokePath();
      }
      break;
    }
    case 'water': {
      // 三段断环涟漪
      for (let k = 0; k < 3; k++) {
        g.lineStyle(2, color, 0.5 - k * 0.1);
        const rr = 32 + k * 22;
        for (const [s, e] of [[0.12, 0.88], [1.12, 1.88]]) {
          g.beginPath();
          g.arc(cx, cy, rr, Math.PI * s, Math.PI * e);
          g.strokePath();
        }
      }
      break;
    }
    case 'fire': {
      // 五簇外指火舌
      for (const p of pts) {
        const a = Math.atan2(p.y - cy, p.x - cx);
        g.fillStyle(color, 0.65);
        g.fillTriangle(
          p.x + Math.cos(a) * 22, p.y + Math.sin(a) * 22,
          p.x + Math.cos(a + 0.55) * 8, p.y + Math.sin(a + 0.55) * 8,
          p.x + Math.cos(a - 0.55) * 8, p.y + Math.sin(a - 0.55) * 8,
        );
      }
      break;
    }
    case 'earth': {
      // 放射裂纹（带固定角度偏移，避免规整感）
      g.lineStyle(2, color, 0.45);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 + 0.4;
        const wob = Math.sin(i * 2.1) * 0.16;
        const r0 = 18;
        const r1 = SIGIL_R - 34;
        g.beginPath();
        g.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
        g.lineTo(cx + Math.cos(a + wob) * (r0 + (r1 - r0) * 0.55), cy + Math.sin(a + wob) * (r0 + (r1 - r0) * 0.55));
        g.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
        g.strokePath();
      }
      break;
    }
    default: {
      g.lineStyle(1.5, color, 0.4);
      g.strokeCircle(cx, cy, 14);
    }
  }
}

/** 取（并首次烘焙）元素符文阵纹理 */
function sigilTexture(scene: Phaser.Scene, element: Element): string {
  return bakeArt(scene, `spell/sigil/${element}`, SIGIL_SIZE, (g, cx, cy) => {
    drawSigil(g, cx, cy, element);
  });
}

/** 地面符文阵：从下往上淡入、旋转扩张、再淡出 */
function spawnSigil(
  scene: Phaser.Scene, element: Element,
  x: number, y: number, radius: number, delay = 0,
): void {
  // 纹理本身已按元素色绘制，这里不再叠 tint —— 同色相乘会把金色压成橙、
  // 把浅蓝压成深蓝，反而偏离五行配色。
  const img = scene.add.image(x, y, sigilTexture(scene, element))
    .setDepth(WORLD_DEPTH.GROUND_AURA)
    .setScale(((radius * 0.95) / SIGIL_R) * 0.45)
    .setAlpha(0);

  scene.tweens.add({
    targets: img,
    scale: (radius * 0.95) / SIGIL_R,
    alpha: { from: 0.9, to: 0 },
    angle: element === 'water' ? -14 : 16,
    delay,
    duration: 620,
    ease: 'Cubic.easeOut',
    onComplete: () => img.destroy(),
  });
}

/**
 * 冲击环：三层描边（余光 / 主环 / 高光）+ 极淡填充。
 * scale 从 0.55 拉到 1.0，描边随之变粗，形成"扩散"而非"放大图片"的观感。
 */
function spawnRing(
  scene: Phaser.Scene, x: number, y: number, radius: number,
  color: number, core: number,
  opts: { delay?: number; startScale?: number; endScale?: number; alpha?: number; duration?: number } = {},
): void {
  const startScale = opts.startScale ?? 0.55;
  const endScale = opts.endScale ?? 1.02;
  const baseAlpha = opts.alpha ?? 1;
  const duration = opts.duration ?? 430;

  // 以内原点绘制，之后靠容器位置与缩放定位；避免每帧换算世界坐标
  const g = scene.add.graphics().setDepth(WORLD_DEPTH.FX_LOW);
  g.setPosition(x, y);

  // 淡填充：让范围内有"被能量扫过"的氛围
  g.fillStyle(color, 0.05);
  g.fillCircle(0, 0, radius);
  // 余光（宽、低透明）
  g.lineStyle(Math.max(7, radius * 0.055), color, 0.2);
  g.strokeCircle(0, 0, radius);
  // 主环
  g.lineStyle(Math.max(3, radius * 0.017), color, 0.8);
  g.strokeCircle(0, 0, radius);
  // 高光（细、偏白，压在环内侧）
  g.lineStyle(1.5, core, 0.85);
  g.strokeCircle(0, 0, Math.max(1, radius - 2));

  g.setScale(startScale).setAlpha(baseAlpha);
  scene.tweens.add({
    targets: g,
    scale: endScale,
    alpha: 0,
    delay: opts.delay ?? 0,
    duration,
    ease: 'Cubic.easeOut',
    onComplete: () => g.destroy(),
  });
}

/** 中心爆闪：短促的一次亮斑，给施法一个"起手"的力度 */
function spawnFlash(
  scene: Phaser.Scene, x: number, y: number,
  color: number, core: number, size: number,
): void {
  const c = scene.add.circle(x, y, size, core, 0.85)
    .setDepth(WORLD_DEPTH.FX_TOP);
  const halo = scene.add.circle(x, y, size * 2, color, 0.35)
    .setDepth(WORLD_DEPTH.FX_LOW);

  scene.tweens.add({
    targets: [c, halo],
    scale: 2.2,
    alpha: 0,
    duration: 200,
    ease: 'Quad.easeOut',
    onComplete: () => { c.destroy(); halo.destroy(); },
  });
}

/**
 * 元素粒子。运动模式按元素区分：
 *   金 = 高速放射锐片；木 = 缓慢上升叶片；水 = 外溅 + 内收水珠；
 *   火 = 向外上飘的余烬；土 = 慢速外扩尘团。
 */
function spawnElementParticles(
  scene: Phaser.Scene, emit: EmitParticle, element: Element,
  x: number, y: number, radius: number,
): void {
  const color = ELEMENT_COLORS[element] ?? COLORS.TEXT_GOLD;

  switch (element) {
    case 'metal': {
      // 高速放射：短、快、亮，读作"锐气迸散"
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2 + Math.random() * 0.18;
        const spd = 280 + Math.random() * 240;
        emit(x, y, Math.cos(a) * spd, Math.sin(a) * spd,
          i % 3 === 0 ? COLORS.WHITE : color, 0.3, 1.05);
      }
      break;
    }
    case 'wood': {
      // 缓慢上升：像叶片与花粉被托起
      for (let i = 0; i < 14; i++) {
        const a = Math.random() * Math.PI * 2;
        const r = Math.random() * radius * 0.8;
        emit(
          x + Math.cos(a) * r, y + Math.sin(a) * r,
          (Math.random() - 0.5) * 46, -55 - Math.random() * 75,
          color, 0.9 + Math.random() * 0.5, 1.2,
        );
      }
      break;
    }
    case 'water': {
      // 先向外溅射
      for (let i = 0; i < 14; i++) {
        const a = (i / 14) * Math.PI * 2 + Math.random() * 0.2;
        const spd = 190 + Math.random() * 150;
        emit(x, y, Math.cos(a) * spd, Math.sin(a) * spd,
          i % 3 === 0 ? COLORS.WHITE : color, 0.42, 0.95);
      }
      // 再向内收拢：营造"寒意聚拢"的二段节奏
      scene.time.delayedCall(150, () => {
        for (let i = 0; i < 12; i++) {
          const a = (i / 12) * Math.PI * 2;
          const r = radius * 0.9;
          const inward = 0.36;
          emit(
            x + Math.cos(a) * r, y + Math.sin(a) * r,
            (-Math.cos(a) * r) / inward, (-Math.sin(a) * r) / inward,
            COLORS.INFO, inward, 1.0,
          );
        }
      });
      break;
    }
    case 'fire': {
      // 余烬：外扩 + 明显上飘（y 速度为负偏置）
      for (let i = 0; i < 20; i++) {
        const a = Math.random() * Math.PI * 2;
        const spd = 120 + Math.random() * 230;
        emit(x, y, Math.cos(a) * spd, Math.sin(a) * spd - 70,
          i % 3 === 0 ? COLORS.LIGHTNING : color, 0.5 + Math.random() * 0.4,
          1.1 + Math.random() * 0.9);
      }
      break;
    }
    case 'earth': {
      // 尘团：慢、散、体积大，读作"土石崩起"
      for (let i = 0; i < 16; i++) {
        const a = Math.random() * Math.PI * 2;
        const spd = 70 + Math.random() * 110;
        emit(x, y, Math.cos(a) * spd, Math.sin(a) * spd,
          i % 4 === 0 ? color : 0x6d4c41, 0.7 + Math.random() * 0.3,
          1.6 + Math.random() * 1.1);
      }
      break;
    }
    default: {
      for (let i = 0; i < 10; i++) {
        const a = Math.random() * Math.PI * 2;
        emit(x, y, Math.cos(a) * 160, Math.sin(a) * 160, color, 0.4, 1);
      }
    }
  }
}

/**
 * 播放一次法术施放特效。
 *
 * @param radius 特效覆盖半径，应与法术实际作用范围一致（让玩家能凭视觉判断打到哪）
 * @param mode   `full` = 符文阵 + 双层冲击环 + 元素粒子（范围型法术）
 *               `muzzle` = 仅起手爆闪 + 少量粒子（投射型法术，避免遮挡弹体）
 */
export function playElementCast(
  scene: Phaser.Scene, emit: EmitParticle, element: Element,
  x: number, y: number, radius: number,
  mode: 'full' | 'muzzle' = 'full',
): void {
  const color = ELEMENT_COLORS[element] ?? COLORS.TEXT_GOLD;
  const core = ELEMENT_CORE[element] ?? COLORS.WHITE;

  if (mode === 'muzzle') {
    spawnFlash(scene, x, y, color, core, 9);
    // 只取元素粒子的一部分，做出枪口般的喷吐感
    spawnElementParticles(scene, emit, element, x, y, radius * 0.4);
    return;
  }

  // 地面符文阵：比冲击环略晚一点起，形成层次
  spawnSigil(scene, element, x, y, radius, 40);
  // 主冲击环
  spawnRing(scene, x, y, radius, color, core);
  // 回响环：更小、更慢、更淡，制造余韵
  spawnRing(scene, x, y, radius, color, core, {
    delay: 95, startScale: 0.32, endScale: 0.78, alpha: 0.5, duration: 520,
  });
  spawnFlash(scene, x, y, color, core, Math.min(22, radius * 0.13));
  spawnElementParticles(scene, emit, element, x, y, radius);
}

/**
 * 投射型法术的飞行光晕纹理。
 *
 * 弹体本身是在 SpellProjectile 里每帧矢量重绘的，加一层烘焙光晕
 * 比在弹体上叠更多图元更省，也更能把弹体从背景里"提"出来。
 */
// ==================== 升级反馈 ====================

/** 升级主色 / 高光色 */
const LEVEL_UP_COLOR = COLORS.TEXT_GOLD;
const LEVEL_UP_CORE = 0xfff8e1;
/** 光柱画布尺寸（底部对齐玩家，向上生长） */
const BEAM_W = 120;
const BEAM_H = 280;

/**
 * 升级光柱纹理。
 *
 * 必须走 Canvas：柱体是**垂直渐变**（底部亮、顶端透明），
 * `Graphics` 的 `fillGradientStyle` 在 `generateTexture` 走的 Canvas 路径里会被静默丢弃。
 */
export function levelUpBeamTexture(scene: Phaser.Scene): string {
  return bakeCanvasTexture(scene, 'fx/levelup/beam', BEAM_W, BEAM_H, (ctx, w, h) => {
    // 主柱体：下宽上窄的梯形 + 垂直衰减
    const body = ctx.createLinearGradient(0, h, 0, 0);
    body.addColorStop(0, 'rgba(255, 213, 79, 0.72)');
    body.addColorStop(0.35, 'rgba(255, 213, 79, 0.30)');
    body.addColorStop(1, 'rgba(255, 213, 79, 0)');
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.moveTo(w * 0.5 - w * 0.42, h);
    ctx.lineTo(w * 0.5 - w * 0.13, 0);
    ctx.lineTo(w * 0.5 + w * 0.13, 0);
    ctx.lineTo(w * 0.5 + w * 0.42, h);
    ctx.closePath();
    ctx.fill();

    // 中央亮芯：更窄、衰减更快，让柱体有"实体感"
    const core = ctx.createLinearGradient(0, h, 0, 0);
    core.addColorStop(0, 'rgba(255, 255, 240, 0.85)');
    core.addColorStop(0.5, 'rgba(255, 255, 240, 0.35)');
    core.addColorStop(1, 'rgba(255, 255, 240, 0)');
    ctx.fillStyle = core;
    ctx.fillRect(w * 0.5 - 7, 0, 14, h);

    // 两侧细光带：打破纯梯形，增加"能量流动"的质感
    ctx.fillStyle = 'rgba(255, 245, 200, 0.22)';
    ctx.fillRect(w * 0.5 - 26, 0, 3, h);
    ctx.fillRect(w * 0.5 + 23, 0, 3, h);
  });
}

/**
 * 升级瞬间的表现：光柱 + 双层冲击环 + 爆闪 + 上飘金光。
 *
 * 为什么单独做一个函数：升级是这类游戏最高频的成就感节点，
 * 而 `GameScene.gainXP()` 原先只做 `level++` 就弹三选一，玩家感知不到"变强"。
 *
 * 注意 `pauseForOverlay()` 只置 `paused` + 停物理、**不暂停场景时钟**，
 * 所以本函数创建的所有补间在三选一弹出后仍会播完，不需要延迟弹窗。
 */
export function playLevelUpBurst(
  scene: Phaser.Scene, emit: EmitParticle,
  x: number, y: number, radius = 72,
): void {
  const beam = scene.add.image(x, y, levelUpBeamTexture(scene))
    .setOrigin(0.5, 1)
    .setDepth(WORLD_DEPTH.FX_LOW)
    .setAlpha(0)
    .setScale(0.55, 0.18);

  scene.tweens.add({
    targets: beam,
    scaleX: 1.05,
    scaleY: 1,
    alpha: { from: 0.95, to: 0 },
    duration: 780,
    ease: 'Cubic.easeOut',
    onComplete: () => beam.destroy(),
  });

  // 地面冲击环（单环即可，多了会和光柱抢注意力）
  spawnRing(scene, x, y, radius, LEVEL_UP_COLOR, LEVEL_UP_CORE, { duration: 520 });
  spawnFlash(scene, x, y, LEVEL_UP_COLOR, LEVEL_UP_CORE, 18);

  // 上飘金光：y 速度带负偏置，读作"升腾"
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2 + Math.random() * 0.25;
    const spd = 80 + Math.random() * 130;
    emit(
      x, y,
      Math.cos(a) * spd, Math.sin(a) * spd - 170,
      i % 4 === 0 ? COLORS.WHITE : LEVEL_UP_COLOR,
      0.7 + Math.random() * 0.2,
      1.15 + Math.random() * 0.55,
    );
  }
}

export function boltAuraTexture(scene: Phaser.Scene, element: Element): string {
  const color = ELEMENT_COLORS[element] ?? COLORS.TEXT_GOLD;
  return bakeArt(scene, `spell/aura/${element}`, 64, (g, cx, cy) => {
    // 由外到内叠加多圈，模拟柔和径向衰减（Graphics 无真渐变）
    for (let i = 6; i >= 1; i--) {
      const t = i / 6;
      g.fillStyle(color, 0.10 * (1 - t) + 0.03);
      g.fillCircle(cx, cy, 30 * t);
    }
    g.fillStyle(color, 0.22);
    g.fillCircle(cx, cy, 30);
  });
}
