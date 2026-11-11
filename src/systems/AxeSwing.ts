/**
 * 杀伐之斧 · 挥砍表现。
 *
 * 原实现（GameScene 内联的 `drawAxe`）每帧 `clear()` 后重画：
 *   `lineBetween` 当斧柄 + 一段 `arc()` 当斧刃 + 一个半透明圆当光晕。
 * 问题：
 *   1. 斧刃是**半圆**，读起来像「棒子上插了个扇子」，没有斧头的体量；
 *   2. 斧头只是从 A 角平移到 B 角，没有蓄力、没有加速度、没有收招，
 *      250ms 匀速划过 → 像指针扫过表盘，不像劈砍；
 *   3. 刀光只有一条 3px 弧线，没有宽窄与明暗变化，读不出"挥"的方向；
 *   4. 每帧重绘 10+ 图元，违反 artCache「矢量只烘焙一次」的约定。
 *
 * 现改为：
 *   烘焙斧头贴图（木柄 + 缠绳 + 红缨 + 斧銎 + 扇形宽刃 + 刃口高光 + 金铆钉）
 *   + 三段节奏（蓄力后拉 → 加速下劈 → 过冲收招）
 *   + 逐段变亮变宽的刀光带（尾巴暗、刀口白）
 *   + 落点爆闪 / 冲击环 / 沿切线飞散的火星。
 *
 * 性能：斧头与光晕各一张烘焙纹理；只有刀光带在挥砍的 165ms 内逐帧重绘（16 段四边形），
 * 收招后全部销毁。
 */
import Phaser from 'phaser';
import { COLORS } from '../utils/colors';
import { WORLD_DEPTH } from '../utils/depth';
import { bakeArt } from '../utils/artCache';
import { EmitParticleFn } from '../utils/fx';

/** 贴图边长 */
const CANVAS = 192;
/** 旋转支点（握把末端）在贴图中的位置 */
const PIVOT_X = 38;
const PIVOT_Y = 96;
/** 斧柄有效长度（贴图像素） */
const HAFT_LEN = 104;
/** 斧刃扇形圆心（斧銎中心） */
const BLADE_CX = PIVOT_X + HAFT_LEN + 2;
const BLADE_CY = PIVOT_Y;
/** 斧刃外半径（正下方） */
const BLADE_R = 58;
/** 扇形半张角：±62°，再宽就会顶出画布 */
const BLADE_SPAN = 1.08;

/** 钢面配色 */
const STEEL_DARK = 0x546e7a;
const STEEL = 0x90a4ae;
const STEEL_LIGHT = 0xcfd8dc;
const WOOD = 0x6d4c41;
const WOOD_DARK = 0x2b1a12;
const WOOD_LIGHT = 0x9c7863;
const GOLD = 0xffd54f;
const GOLD_DARK = 0xc9a227;
const TASSEL = 0xd32f2f;

/** 蓄力时向后多拉的角度 */
const WINDUP = 0.44;

/** 斧刃外缘半径：正下方最宽，两侧斧角收窄（否则就是个扇形而不是斧头） */
function bladeOuterR(cosT: number): number {
  return BLADE_R * (1 - 0.30 * Math.pow(Math.abs(cosT), 1.6));
}

/** 斧刃内缘半径：中央贴住斧銎，靠斧角一侧抬起来，让刃身中间厚、两角薄 */
function bladeInnerR(cosT: number): number {
  return 15 + 11 * Math.pow(Math.abs(cosT), 1.2);
}

/** 沿刃口采样一条弧（θ 从 +X 起算，y 向下） */
function bladeArc(
  rFn: (cosT: number) => number, a0: number, a1: number, steps = 20,
): Phaser.Geom.Point[] {
  const pts: Phaser.Geom.Point[] = [];
  for (let i = 0; i <= steps; i++) {
    const th = a0 + (a1 - a0) * (i / steps);
    const r = rFn(Math.cos(th));
    pts.push(new Phaser.Geom.Point(BLADE_CX + Math.cos(th) * r, BLADE_CY + Math.sin(th) * r));
  }
  return pts;
}

/** 由内外两条弧围成的刃身多边形 */
function bladeBody(
  outerR: (cosT: number) => number,
  innerR: (cosT: number) => number,
  a0: number, a1: number, steps = 20,
): Phaser.Geom.Point[] {
  const outer = bladeArc(outerR, a0, a1, steps);
  const inner = bladeArc(innerR, a0, a1, steps).reverse();
  return outer.concat(inner);
}

/**
 * 绘制斧头（局部坐标，握把末端在 PIVOT，斧柄指向 +X，刃口朝 +Y）。
 * 刃口朝 +Y 的原因：旋转时 +Y 正好是切线方向，也就是挥砍的前进方向。
 */
function drawAxe(g: Phaser.GameObjects.Graphics): void {
  const px = PIVOT_X;
  const py = PIVOT_Y;
  const tipX = px + HAFT_LEN;

  // ===== 红缨（画在最底层，从柄尾向后散开）=====
  for (let i = 0; i < 3; i++) {
    const tilt = (i - 1) * 0.34;
    const len = 26 + i * 5;
    const ex = px - 4 - Math.cos(tilt) * len;
    const ey = py + 2 + Math.sin(tilt) * len;
    g.fillStyle(i === 1 ? TASSEL : 0xb71c1c, 0.92);
    g.fillPoints([
      new Phaser.Geom.Point(px - 4, py - 2),
      new Phaser.Geom.Point(px - 4, py + 5),
      new Phaser.Geom.Point(ex, ey + 2.5),
      new Phaser.Geom.Point(ex, ey - 1.5),
    ], true);
  }

  // ===== 斧柄 =====
  g.fillStyle(WOOD_DARK, 0.95);
  g.fillRoundedRect(px - 6, py - 6.4, HAFT_LEN + 12, 12.8, 5);
  g.fillStyle(WOOD, 1);
  g.fillRoundedRect(px - 4, py - 4.8, HAFT_LEN + 8, 9.6, 4);
  g.fillStyle(WOOD_LIGHT, 0.9);
  g.fillRoundedRect(px - 2, py - 4.4, HAFT_LEN + 6, 3.2, 1.6);
  g.fillStyle(WOOD_DARK, 0.35);
  g.fillRoundedRect(px - 2, py + 2.2, HAFT_LEN + 6, 2.4, 1.2);

  // 缠绳：四道，压出"手握过"的质感
  for (let i = 0; i < 4; i++) {
    const bx = px + 10 + i * 14;
    g.fillStyle(0x3b2416, 0.95);
    g.fillRect(bx, py - 5.4, 5, 10.8);
    g.fillStyle(WOOD_LIGHT, 0.45);
    g.fillRect(bx, py - 5.4, 5, 1.6);
  }

  // 柄尾金箍
  g.fillStyle(WOOD_DARK, 0.9);
  g.fillRoundedRect(px - 10, py - 7.6, 12, 15.2, 4);
  g.fillStyle(GOLD_DARK, 1);
  g.fillRoundedRect(px - 9, py - 6.6, 10, 13.2, 3.4);
  g.fillStyle(GOLD, 0.95);
  g.fillRoundedRect(px - 8, py - 5.6, 8, 4.6, 2);

  // ===== 斧銎（套在柄端的钢块）=====
  g.fillStyle(0x263238, 1);
  g.fillRoundedRect(tipX - 16, py - 20, 30, 40, 7);
  g.fillStyle(STEEL_DARK, 1);
  g.fillRoundedRect(tipX - 14, py - 18, 26, 36, 6);
  g.fillStyle(STEEL, 1);
  g.fillRoundedRect(tipX - 13, py - 17, 20, 34, 5);
  g.fillStyle(STEEL_LIGHT, 0.55);
  g.fillRoundedRect(tipX - 11, py - 15, 7, 30, 3.5);

  // 斧銎上的金铆钉留到刃身之后画（否则会被刃根盖住）

  // ===== 后配重尖刺（朝 -Y，让斧头不是"单边扇子"）=====
  g.fillStyle(0x263238, 1);
  g.fillPoints([
    new Phaser.Geom.Point(tipX - 8, py - 16),
    new Phaser.Geom.Point(tipX + 12, py - 16),
    new Phaser.Geom.Point(tipX + 2, py - 32),
  ], true);
  g.fillStyle(STEEL, 1);
  g.fillPoints([
    new Phaser.Geom.Point(tipX - 5, py - 16),
    new Phaser.Geom.Point(tipX + 9, py - 16),
    new Phaser.Geom.Point(tipX + 2, py - 28),
  ], true);
  g.fillStyle(STEEL_LIGHT, 0.7);
  g.fillPoints([
    new Phaser.Geom.Point(tipX - 3, py - 16),
    new Phaser.Geom.Point(tipX + 1, py - 16),
    new Phaser.Geom.Point(tipX + 1.4, py - 25),
  ], true);

  // ===== 斧刃（宽刃钺：中段最厚，两角收窄并微微上挑）=====
  const a0 = Math.PI / 2 - BLADE_SPAN;
  const a1 = Math.PI / 2 + BLADE_SPAN;
  const outer = (c: number): number => bladeOuterR(c);
  const inset = (d: number) => (c: number): number => bladeOuterR(c) - d;

  // 刃身外轮廓（暗描边）
  g.fillStyle(0x1b2429, 1);
  g.fillPoints(bladeBody(inset(-1.8), (c) => bladeInnerR(c) - 1, a0, a1), true);
  // 主体钢面
  g.fillStyle(STEEL_DARK, 1);
  g.fillPoints(bladeBody(outer, bladeInnerR, a0, a1), true);
  g.fillStyle(STEEL, 1);
  g.fillPoints(bladeBody(inset(3), (c) => bladeInnerR(c) + 2, a0, a1), true);
  // 上半侧受光：刃身上半段压一层亮钢（判断光源在左上）
  g.fillStyle(0x78909c, 0.55);
  g.fillPoints(bladeBody(inset(4), (c) => bladeInnerR(c) + 4, Math.PI / 2 + 0.05, a1 - 0.04), true);
  // 刃口：外层一道亮银带 + 最外一道白
  g.fillStyle(STEEL_LIGHT, 0.95);
  g.fillPoints(bladeBody(inset(7), inset(2), a0, a1), true);
  g.lineStyle(2.6, COLORS.WHITE, 0.95);
  g.strokePoints(bladeArc(inset(1.4), a0, a1), false);
  // 刃口内一条金线，交代"法宝"而非凡铁
  g.lineStyle(1.2, GOLD, 0.5);
  g.strokePoints(bladeArc(inset(11), a0 + 0.02, a1 - 0.02), false);

  // 磨刃纹：三条由銎向刃口发散的暗线
  g.lineStyle(1.2, 0x37474f, 0.38);
  for (const t of [-0.45, 0, 0.45]) {
    const th = Math.PI / 2 + t * BLADE_SPAN;
    const c = Math.cos(th);
    g.lineBetween(
      BLADE_CX + Math.cos(th) * (bladeInnerR(c) + 3), BLADE_CY + Math.sin(th) * (bladeInnerR(c) + 3),
      BLADE_CX + Math.cos(th) * (bladeOuterR(c) - 13), BLADE_CY + Math.sin(th) * (bladeOuterR(c) - 13),
    );
  }

  // 刃根阴影：让刃与銎之间有厚度
  g.fillStyle(0x263238, 0.4);
  g.fillPoints(bladeArc((c) => bladeInnerR(c) + 4, a0 + 0.05, a1 - 0.05).concat(
    bladeArc(bladeInnerR, a1 - 0.05, a0 + 0.05).reverse(),
  ), true);

  // ===== 斧銎上的金铆钉（最后画，压在刃根之上）=====
  for (const dy of [-11, 0, 11]) {
    g.fillStyle(GOLD_DARK, 1);
    g.fillCircle(tipX - 1, py + dy, 3.6);
    g.fillStyle(GOLD, 1);
    g.fillCircle(tipX - 1.2, py + dy - 0.7, 2.4);
    g.fillStyle(0xfff8e1, 0.9);
    g.fillCircle(tipX - 2, py + dy - 1.4, 1);
  }
}

/** 斧刃处的金色灵光（加法混合） */
function drawGlow(g: Phaser.GameObjects.Graphics, cx: number, cy: number): void {
  for (let i = 8; i >= 1; i--) {
    g.fillStyle(0xffd54f, 0.028);
    g.fillCircle(cx, cy, 30 * (i / 8));
  }
  g.fillStyle(0xfff3c4, 0.06);
  g.fillCircle(cx, cy, 14);
}

function axeTexture(scene: Phaser.Scene): string {
  return bakeArt(scene, 'fx/axe/body', CANVAS, (g) => drawAxe(g));
}

function glowTexture(scene: Phaser.Scene): string {
  return bakeArt(scene, 'fx/axe/glow', 64, (g, cx, cy) => drawGlow(g, cx, cy));
}

export interface AxeSwingOptions {
  x: number;
  y: number;
  /** 扇形中心方向（弧度） */
  angle: number;
  /** 半张角（弧度） */
  halfAngle: number;
  /** 判定半径（与伤害范围一致） */
  range: number;
  /** 是否补落点冲击（默认 true） */
  impact?: boolean;
}

/**
 * 播放一次杀伐之斧的挥砍表现（纯视觉，不含伤害判定）。
 */
export function spawnAxeSwing(
  scene: Phaser.Scene,
  emit: EmitParticleFn | null,
  opts: AxeSwingOptions,
): void {
  const { x, y, angle, halfAngle } = opts;
  const range = Math.max(30, opts.range);
  // 刀口（不是握把）落在判定半径上：贴图里刀口到支点是 HAFT_LEN + BLADE_R，
  // 按这个比例缩放，视觉范围才和伤害范围对得上。
  const reach = range * 0.98;
  const s = reach / (HAFT_LEN + BLADE_R);
  const axeLen = reach;

  const a0 = angle - halfAngle;
  const a1 = angle + halfAngle;

  // ===== 刀光带（先建 → 压在斧头之下）=====
  const trail = scene.add.graphics().setDepth(WORLD_DEPTH.FX);
  trail.setPosition(x, y);
  trail.setBlendMode(Phaser.BlendModes.ADD);

  // ===== 斧头 rig（容器旋转，承载斧体与刃口灵光）=====
  const rig = scene.add.container(x, y).setDepth(WORLD_DEPTH.FX + 0.1);
  const glowSize = (BLADE_R * 0.8 * s) / 30;
  const glow = scene.add.image((BLADE_CX - PIVOT_X) * s, (BLADE_CY - PIVOT_Y) * s, glowTexture(scene))
    .setBlendMode(Phaser.BlendModes.ADD)
    .setScale(glowSize * 0.7)
    .setAlpha(0);
  const axe = scene.add.image(0, 0, axeTexture(scene))
    .setOrigin(PIVOT_X / CANVAS, PIVOT_Y / CANVAS)
    .setScale(s * 0.86)
    .setAlpha(0);
  rig.add([glow, axe]);

  const rIn = axeLen * 0.48;
  const rOut = axeLen;

  /** 重绘刀光带：from → to。形状是一条"新月"——两端收细、中段最厚 */
  const drawTrail = (from: number, to: number): void => {
    trail.clear();
    const span = to - from;
    if (span <= 0.004) return;
    const steps = 16;
    const band = rOut - rIn;

    // 1) 外层柔光：比主体更厚更淡，压出一圈"刃气"
    for (let i = 0; i < steps; i++) {
      const t0 = i / steps;
      const t1 = (i + 1) / steps;
      const angA = from + span * t0;
      const angB = from + span * t1;
      const thA = band * 1.55 * Math.pow(Math.sin(Math.PI * t0), 0.55);
      const thB = band * 1.55 * Math.pow(Math.sin(Math.PI * t1), 0.55);
      trail.fillStyle(0xffa726, 0.16 * Math.pow(t1, 0.7));
      trail.fillPoints([
        new Phaser.Geom.Point(Math.cos(angA) * (rOut - thA), Math.sin(angA) * (rOut - thA)),
        new Phaser.Geom.Point(Math.cos(angA) * rOut, Math.sin(angA) * rOut),
        new Phaser.Geom.Point(Math.cos(angB) * rOut, Math.sin(angB) * rOut),
        new Phaser.Geom.Point(Math.cos(angB) * (rOut - thB), Math.sin(angB) * (rOut - thB)),
      ], true);
    }

    // 2) 主体：两端薄、中间厚
    for (let i = 0; i < steps; i++) {
      const t0 = i / steps;
      const t1 = (i + 1) / steps;
      const angA = from + span * t0;
      const angB = from + span * t1;
      const thA = band * Math.pow(Math.sin(Math.PI * t0), 0.65);
      const thB = band * Math.pow(Math.sin(Math.PI * t1), 0.65);
      const fade = Math.pow(t1, 1.25);
      const color = fade > 0.8 ? 0xfffdf0 : fade > 0.45 ? 0xffe082 : 0xffb300;
      trail.fillStyle(color, 0.14 + fade * 0.6);
      trail.fillPoints([
        new Phaser.Geom.Point(Math.cos(angA) * (rOut - thA), Math.sin(angA) * (rOut - thA)),
        new Phaser.Geom.Point(Math.cos(angA) * rOut, Math.sin(angA) * rOut),
        new Phaser.Geom.Point(Math.cos(angB) * rOut, Math.sin(angB) * rOut),
        new Phaser.Geom.Point(Math.cos(angB) * (rOut - thB), Math.sin(angB) * (rOut - thB)),
      ], true);
    }

    // 3) 外缘细亮线 + 中段白热芯：把"挥"的方向钉死
    trail.lineStyle(2.6, 0xfff3c4, 0.7);
    trail.beginPath();
    trail.arc(0, 0, rOut, Math.max(from, to - 0.75), to);
    trail.strokePath();
    const mid0 = from + span * 0.42;
    const mid1 = from + span * 0.88;
    trail.lineStyle(3.4, COLORS.WHITE, 0.55);
    trail.beginPath();
    trail.arc(0, 0, rOut - band * 0.34, mid0, mid1);
    trail.strokePath();

    // 4) 速度线：几条沿径向的细线，读作"被劈开的气"
    for (let k = 0; k < 5; k++) {
      const t = 0.18 + k * 0.17;
      if (t > 0.95) break;
      const a = from + span * t;
      const r0 = rOut - band * (0.2 + 0.55 * Math.sin(Math.PI * t));
      trail.lineStyle(1.6, 0xfff3c4, 0.24 * Math.sin(Math.PI * t));
      trail.beginPath();
      trail.moveTo(Math.cos(a) * r0, Math.sin(a) * r0);
      trail.lineTo(Math.cos(a) * (rOut - 4), Math.sin(a) * (rOut - 4));
      trail.strokePath();
    }
  };

  // ===== 落点表现 =====
  const onImpact = (): void => {
    const ix = x + Math.cos(a1) * axeLen;
    const iy = y + Math.sin(a1) * axeLen;

    // 爆闪 + 冲击环
    const flash = scene.add.circle(ix, iy, 16 * s, COLORS.WHITE, 0.9)
      .setDepth(WORLD_DEPTH.FX_TOP)
      .setBlendMode(Phaser.BlendModes.ADD);
    const ring = scene.add.circle(ix, iy, 10, GOLD, 0).setStrokeStyle(3, GOLD, 0.9)
      .setDepth(WORLD_DEPTH.FX_TOP);
    scene.tweens.add({
      targets: flash, scale: 2.4, alpha: 0, duration: 220, ease: 'Quad.easeOut',
      onComplete: () => flash.destroy(),
    });
    scene.tweens.add({
      targets: ring, scale: 4.6, alpha: 0, duration: 300, ease: 'Cubic.easeOut',
      onComplete: () => ring.destroy(),
    });

    // 沿切线飞散的火星：读作"刃口把东西劈开了"
    if (emit) {
      const tang = a1 + Math.PI / 2;
      for (let i = 0; i < 14; i++) {
        const spread = (Math.random() - 0.5) * 1.5;
        const spd = 220 + Math.random() * 260;
        const a = tang + spread;
        emit(
          ix, iy, Math.cos(a) * spd, Math.sin(a) * spd,
          i % 3 === 0 ? COLORS.WHITE : i % 3 === 1 ? GOLD : 0xffb300,
          0.22 + Math.random() * 0.18, 0.9 + Math.random() * 0.6,
        );
      }
    }
  };

  // ===== 收敛：过冲一点再回摆，最后淡出 =====
  const finish = (): void => {
    rig.setRotation(a1 + 0.06);
    if (opts.impact !== false) onImpact();
    scene.tweens.add({ targets: trail, alpha: 0, duration: 220, ease: 'Sine.easeOut' });
    scene.tweens.add({
      targets: rig,
      rotation: a1 - 0.01,
      duration: 150,
      ease: 'Quad.easeOut',
    });
    scene.tweens.add({
      targets: [axe, glow],
      alpha: 0,
      delay: 40,
      duration: 190,
      ease: 'Sine.easeIn',
      onComplete: () => {
        trail.destroy();
        rig.destroy(true);
      },
    });
  };

  // ===== 1. 蓄力：斧头向后拉开、放大、灵光亮起 =====
  rig.setRotation(a0 - WINDUP);
  const st = { k: 0 };
  scene.tweens.add({
    targets: st,
    k: 1,
    duration: 105,
    ease: 'Sine.easeOut',
    onUpdate: () => {
      const k = st.k;
      rig.setRotation(a0 - WINDUP * (1 - k));
      axe.setScale(s * (0.86 + 0.2 * k));
      axe.setAlpha(Math.min(1, k * 1.5));
      glow.setAlpha(0.3 * k);
      glow.setScale(glowSize * (0.5 + 0.4 * k));
    },
    onComplete: () => {
      // ===== 2. 挥砍：加速下劈，刀光跟着长出来 =====
      const swing = { k: 0 };
      const from = a0 - WINDUP;
      const to = a1 + 0.06;
      scene.tweens.add({
        targets: swing,
        k: 1,
        duration: 165,
        ease: 'Cubic.easeIn',
        onUpdate: () => {
          const k = swing.k;
          const cur = from + (to - from) * k;
          rig.setRotation(cur);
          // 挥到中后段刃口灵光最亮
          glow.setAlpha(0.28 + 0.34 * Math.sin(Math.PI * Math.min(1, k * 1.1)));
          drawTrail(a0, cur);
        },
        onComplete: finish,
      });
    },
  });
}
