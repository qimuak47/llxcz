/**
 * FxSystem —— GameScene 的纯表现层（从 GameScene 拆出，见 docs/GameScene-split-plan.md 第 1 步）。
 *
 * 管理：命中火花 / 死亡爆裂 / 拾取共用的粒子池、伤害飘字 Text 池、雷电弧光、法术震屏。
 * 不持有任何玩法状态；GameScene 通过同名转发方法调用，外部行为不变。
 */
import Phaser from 'phaser';
import { COLORS } from '../utils/colors';
import { shakeCamera } from './GameSettings';
import { WORLD_DEPTH } from '../utils/depth';
import { bakeArt } from '../utils/artCache';
import { SHAKE_TIERS, ShakeTier, tierForLegacyShake } from './ImpactTuning';

import { FONT_SANS } from '../ui/LacquerStyle';
import {
  FloatPriority, FLOAT_TEXT_MAX as POOL_CAP, DOT_MERGE_WINDOW_S,
  dotFontSizeForTotal, admitFloatText,
} from './FloatTextBudget';
/**
 * 纯色雷纹（暴击飘字的红色闪电）。
 *
 * 不直接打「⚡」字符：它在 Chromium 里按 emoji 渲染，字色（style.color）会被忽略，
 * 填红照样显示成 emoji 的黄色。烘一张 32px 的小图，颜色写进纹理，想多红就多红。
 * 颜色进 key，不同颜色各烘一次。
 */
function boltTexture(scene: Phaser.Scene, color: number): string {
  return bakeArt(scene, `ui/crit-bolt/${color.toString(16)}`, 32, (g, cx, cy) => {
    // 先画一圈黑描边（和飘字数字的描边同色），压在浅色地表上也读得清
    g.fillStyle(0x000000, 0.85);
    g.fillPoints([
      new Phaser.Geom.Point(cx + 7, cy - 15),
      new Phaser.Geom.Point(cx - 9, cy + 2),
      new Phaser.Geom.Point(cx - 2, cy + 2),
      new Phaser.Geom.Point(cx - 5, cy + 15),
      new Phaser.Geom.Point(cx + 10, cy - 3),
      new Phaser.Geom.Point(cx + 2, cy - 3),
    ], true);
    g.fillStyle(color, 1);
    g.fillPoints([
      new Phaser.Geom.Point(cx + 5, cy - 12),
      new Phaser.Geom.Point(cx - 6, cy + 1),
      new Phaser.Geom.Point(cx - 1, cy + 1),
      new Phaser.Geom.Point(cx - 3, cy + 12),
      new Phaser.Geom.Point(cx + 8, cy - 2),
      new Phaser.Geom.Point(cx + 1, cy - 2),
    ], true);
  });
}

/** 法术震屏振幅倍率（只改振幅不改时长） */
export const SPELL_SHAKE_MUL = 0.5;
/** 命中火花参数 */
export const HIT_FX_PER_HIT = 6;
export const HIT_FX_LIFE = 0.3;
export const HIT_FX_MAX = 320;

/** 暴击数字抖动：时长与基础振幅（像素，实际按剩余时间衰减） */
export const SHAKE_DURATION = 0.3;
const SHAKE_BASE_AMP = 5;
/** 飘字池上限（与 FloatTextBudget 同源，供外部诊断读取） */
export const FLOAT_TEXT_MAX = POOL_CAP;

interface HitParticle {
  img: Phaser.GameObjects.Image; vx: number; vy: number;
  life: number; maxLife: number;
  /** 初始缩放倍率 */
  scale: number;
  /** true = 由小放大（拾取脉冲），false = 由大缩小（火花 / 爆裂） */
  grow: boolean;
  /** 透明度上限倍率：硬粒子 1，柔雾 0.3~0.5 */
  alphaMul: number;
}

interface FloatText {
  txt: Phaser.GameObjects.Text;
  /**
   * 与数字刚性绑定的前缀符号（暴击的红色闪电）。
   *
   * Phaser 的 Text 只能整段一个颜色，想把闪电染红、数字留金，就必须拆成两个对象。
   * 拆开后不能让符号自己走位（独立抖动会在数字旁边乱飘），所以它不参与
   * `updateFloatTexts` 的位移/缩放计算，只在每帧末尾**贴到数字左边缘**，
   * 变成一个"挂在数字上的贴纸"。
   */
  sym?: Phaser.GameObjects.Image;
  vy: number; drift: number; life: number; maxLife: number;
  /** 小额伤害合并键（同一目标引用）：同键浮字在 0.5s 窗口内累加数值而不新建 Text */
  mergeKey?: unknown;
  mergeAmount?: number;
  mergeLeft?: number;
  /** 剩余抖动时间（秒）。暴击数字会在 0.3 秒内持续震动 */
  shake: number;
  /** 上一帧施加的抖动偏移，下一帧先减掉再叠新值，避免随机游走把数字带跑 */
  shx: number; shy: number;
  /** 合并伤害后文本待刷新：同一帧内多次命中只重渲染一次文字 */
  mergeDirty?: boolean;
  priority: FloatPriority;
  baseAlpha: number;
  currentSize: number;
  seq: number;
}

export class FxSystem {
  private hitParticles: HitParticle[] = [];
  private hitFxPool: Phaser.GameObjects.Image[] = [];
  private floatTexts: FloatText[] = [];
  private floatTextPool: Phaser.GameObjects.Text[] = [];
  private floatSeq = 0;

  constructor(private readonly scene: Phaser.Scene) {}

  /**
   * 新一局开始时调用。场景 shutdown 已销毁 Text/Image 对象，但池数组仍持有死引用，
   * 不清理会在已销毁的 Text 上 setColor 触发 `drawImage` of null。
   */
  reset(): void {
    for (const f of this.floatTexts) {
      f.sym?.destroy();
      f.txt?.destroy();
    }
    this.floatTexts.length = 0;
    this.floatSeq = 0;
    for (const t of this.floatTextPool) t?.destroy();
    this.floatTextPool.length = 0;
    this.hitParticles.length = 0;
    this.hitFxPool.length = 0;
  }

  drawLightningArc(x1: number, y1: number, x2: number, y2: number, color: number, alpha: number, duration: number): void {
    const fx = this.scene.add.graphics();
    fx.setDepth(WORLD_DEPTH.FX);

    // 折线只生成一次：三层描边共用同一条形状，才读得出「一束电」而不是三条平行的线。
    // 抖动沿「弧线法线」交替偏移（而不是 x/y 各自乱抖），才有雷电的折角感；
    // 两端用 sin 衰减固定住起点与落点，避免电荷飘到目标外面。
    const dist = Phaser.Math.Distance.Between(x1, y1, x2, y2) || 1;
    const segs = Math.max(6, Math.min(14, Math.round(dist / 26)));
    const jitter = Math.min(22, 8 + dist * 0.025);
    const nx = -(y2 - y1) / dist;
    const ny = (x2 - x1) / dist;
    const pts: { x: number; y: number }[] = [{ x: x1, y: y1 }];
    for (let i = 1; i < segs; i++) {
      const t = i / segs;
      const z = (i % 2 === 0 ? 1 : -1) * (0.35 + Math.random() * 0.65) * jitter * Math.sin(Math.PI * t);
      pts.push({
        x: x1 + (x2 - x1) * t + nx * z,
        y: y1 + (y2 - y1) * t + ny * z,
      });
    }
    pts.push({ x: x2, y: y2 });

    const strokePath = (width: number, strokeColor: number, sa: number): void => {
      fx.lineStyle(width, strokeColor, sa);
      fx.beginPath();
      fx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) fx.lineTo(pts[i].x, pts[i].y);
      fx.strokePath();
    };
    // 三层：外余晖 → 主体 → 白亮芯（与主菜单雷霆同一手法，解决「单层 2px 线」的单薄感）
    strokePath(9, color, alpha * 0.2);
    strokePath(3.2, color, alpha * 0.9);
    strokePath(1.4, COLORS.WHITE, alpha);
    // 锚点：起点给一小段亮芯，读作「从法器/指尖射出」
    fx.lineStyle(2.4, COLORS.WHITE, alpha * 0.8);
    fx.lineBetween(x1, y1, x1 + (pts[1].x - x1) * 0.6, y1 + (pts[1].y - y1) * 0.6);

    // 分叉：只有足够长的弧才加，短弧添叉会糊成一团
    if (dist > 120) {
      const base = Math.atan2(y2 - y1, x2 - x1);
      for (const t of [0.35, 0.62]) {
        const bx = x1 + (x2 - x1) * t;
        const by = y1 + (y2 - y1) * t;
        const a = base + (Math.random() < 0.5 ? 1 : -1) * (0.5 + Math.random() * 0.4);
        const len = dist * (0.12 + Math.random() * 0.1);
        const mx = bx + Math.cos(a) * len * 0.55 + (Math.random() - 0.5) * 6;
        const my = by + Math.sin(a) * len * 0.55 + (Math.random() - 0.5) * 6;
        const ex = bx + Math.cos(a) * len;
        const ey = by + Math.sin(a) * len;
        fx.lineStyle(2, color, alpha * 0.45);
        fx.beginPath();
        fx.moveTo(bx, by);
        fx.lineTo(mx, my);
        fx.lineTo(ex, ey);
        fx.strokePath();
        fx.lineStyle(1, COLORS.WHITE, alpha * 0.5);
        fx.lineBetween(bx, by, ex, ey);
      }
    }

    // 落点爆闪：给弧光一个「打到了」的终点反馈
    const impact = this.scene.add.circle(x2, y2, 6, COLORS.WHITE, alpha * 0.9)
      .setDepth(WORLD_DEPTH.FX_TOP);
    this.scene.tweens.add({
      targets: impact, scale: 2.6, alpha: 0, duration: Math.min(240, duration),
      ease: 'Quad.easeOut', onComplete: () => impact.destroy(),
    });

    this.scene.tweens.add({
      targets: fx,
      alpha: 0,
      duration: duration,
      onComplete: () => fx.destroy(),
    });
  }

  drawHitFx(x: number, y: number, color: number): void {
    for (let i = 0; i < HIT_FX_PER_HIT; i++) {
      const a = Math.random() * Math.PI * 2;
      const d = Math.random() * 20 + 5;
      // 原作是 300ms 内从 (x,y) 线性移动到 (x+cos*d, y+sin*d)，等价于恒定速度
      this.emitHitParticle(x, y, (Math.cos(a) * d) / HIT_FX_LIFE, (Math.sin(a) * d) / HIT_FX_LIFE, color);
    }
  }

  hitFxTexture(): string {
    return bakeArt(this.scene, 'fx/hit', 8, (g, cx, cy) => {
      g.fillStyle(COLORS.WHITE, 1);
      g.fillCircle(cx, cy, 3);
    });
  }

  emitHitParticle(
    x: number, y: number, vx: number, vy: number, color: number,
    life: number = HIT_FX_LIFE, scale = 1, grow = false, alphaMul = 1,
  ): void {
    // 同屏粒子上限，保护低端设备不被特效淹没
    if (this.hitParticles.length >= HIT_FX_MAX) return;
    const img = this.hitFxPool.pop() ?? this.scene.add.image(0, 0, this.hitFxTexture());
    img.setDepth(WORLD_DEPTH.FX).setVisible(true).setActive(true);
    img.setPosition(x, y).setAlpha(alphaMul).setScale(scale).setTint(color);
    this.hitParticles.push({ img, vx, vy, life, maxLife: life, scale, grow, alphaMul });
  }

  updateHitParticles(dt: number): void {
    const list = this.hitParticles;
    let w = 0;
    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      p.life -= dt;
      if (p.life <= 0) {
        p.img.setVisible(false).setActive(false);
        this.hitFxPool.push(p.img);
        continue;
      }
      const t = p.life / p.maxLife;   // 1 → 0
      p.img.x += p.vx * dt;
      p.img.y += p.vy * dt;
      p.img.setAlpha(t * p.alphaMul);
      p.img.setScale(p.grow ? p.scale * (1 + (1 - t) * 2) : p.scale * (0.3 + 0.7 * t));
      list[w++] = p;
    }
    list.length = w;
  }

  /** 各档震屏上次触发时刻（scene.time.now），用于限制间隔防止高频重开 shake 变成持续抖动 */
  private lastShakeAt: Record<string, number> = {};

  /** 按档位播放镜头震动（唯一分级实现，带各档最小间隔节流） */
  playShakeTier(tier: ShakeTier): void {
    const cfg = SHAKE_TIERS[tier];
    const now = this.scene.time ? this.scene.time.now : 0;
    const last = this.lastShakeAt[tier] ?? -1e9;
    if (now - last < cfg.minIntervalMs) return;
    this.lastShakeAt[tier] = now;
    shakeCamera(this.scene.cameras.main, cfg.ms, cfg.intensity);
  }

  /** 旧签名兼容入口：自动映射到分级表并套用间隔节流 */
  shakeSpell(durationMs: number, intensity: number): void {
    this.playShakeTier(tierForLegacyShake(durationMs, intensity));
  }

  emitFloatText(
    x: number, y: number, content: string, color: number,
    opts: {
      size?: number; life?: number; vy?: number; drift?: number; shake?: number;
      /**
       * 挂在数字左侧的闪电（暴击标记），值为颜色。
       *
       * 不能用「⚡」字符：它在 Chromium 里按 emoji 渲染，`setColor` 完全无效
       * （实测填 #ff3d3d，采样出来仍是 emoji 自带的黄色）。所以这里烘一张
       * 纯色雷纹贴图，颜色由纹理本身决定。
       */
      boltColor?: number;
      /** 小额跳字合并：同 mergeKey 且剩余合并窗口 > 0 时直接累加到已有数字上 */
      mergeKey?: unknown; mergeAmount?: number;
      /** 文字描边颜色；缺省黑色。残影寒潭「护命」用蓝色描边白字 */
      strokeColor?: number;
      /** 三级优先级：dot 刮伤 / normal 普通 / major 暴击克制；缺省按字号推断 */
      priority?: FloatPriority;
    } = {},
  ): void {
    if (opts.mergeKey !== undefined) {
      const addAmt = opts.mergeAmount ?? 0;
      for (let i = 0; i < this.floatTexts.length; i++) {
        const f = this.floatTexts[i];
        if (f.mergeKey === opts.mergeKey && (f.mergeLeft ?? 0) > 0) {
          f.mergeAmount = (f.mergeAmount ?? 0) + addAmt;
          f.mergeDirty = true;   // 实际 setText 延迟到 updateFloatTexts 每帧一次
          // 滚动续窗：持续 DoT 不再每 0.5s 重冒一个新字，而是攒在同一枚累计数字上
          f.mergeLeft = DOT_MERGE_WINDOW_S;
          return;
        }
      }
    }
    const size = opts.size ?? 13;
    const priority: FloatPriority = opts.priority ?? (size >= 20 ? 'major' : 'normal');
    const admission = admitFloatText(this.floatTexts, priority);
    if (admission.action === 'drop') return;
    if (admission.action === 'evict') {
      const victim = this.floatTexts.splice(admission.index, 1)[0];
      victim.txt.setVisible(false).setActive(false);
      this.floatTextPool.push(victim.txt);
      victim.sym?.destroy();
    }
    const txt = this.floatTextPool.pop() ?? this.scene.add.text(0, 0, '', {
      fontFamily: FONT_SANS,
      fontStyle: 'bold',
    }).setOrigin(0.5).setDepth(WORLD_DEPTH.FX_OVERLAY);

    // Phaser 的 setFontSize / setColor / setStroke 每次都会立刻 updateText()（重绘 Canvas 文字贴图），
    // 池化复用时同一套样式会被重复重渲染 4 次。这里直接改 style 字段缓存样式，再由一次 setText 统一刷新。
    const hex = '#' + color.toString(16).padStart(6, '0');
    const strokeHex = '#' + (opts.strokeColor ?? 0x000000).toString(16).padStart(6, '0');
    const strokeW = priority === 'dot'
      ? Math.max(2, Math.round(size * 0.2))
      : Math.max(3, Math.round(size * (opts.strokeColor !== undefined ? 0.28 : 0.24)));
    const baseAlpha = priority === 'dot' ? 0.78 : 1;
    const styleKey = `${size}|${hex}|${strokeW}|${strokeHex}`;
    const styled = txt as Phaser.GameObjects.Text & { __fxStyle?: string };
    if (styled.__fxStyle !== styleKey) {
      styled.__fxStyle = styleKey;
      txt.style.fontSize = `${size}px`;
      txt.style.color = hex;
      txt.style.stroke = strokeHex;
      txt.style.strokeThickness = strokeW;
    }
    txt.setText(content)
      .setPosition(x, y)
      .setAlpha(baseAlpha)
      .setScale(0.7)
      .setVisible(true)
      .setActive(true);

    // 闪电单独一层：纯色贴图 + 右对齐锚点，贴在数字左边缘
    let sym: Phaser.GameObjects.Image | undefined;
    if (opts.boltColor !== undefined) {
      const h = Math.max(12, Math.round(size * 0.78));
      sym = this.scene.add.image(0, 0, boltTexture(this.scene, opts.boltColor))
        .setOrigin(1, 0.5)
        .setDisplaySize(h * 0.62, h)
        .setDepth(WORLD_DEPTH.FX_OVERLAY)
        .setScale(0.7)
        .setAlpha(1);
      // 出生就贴到位：不能等第一次 update 才对齐（暂停/低帧时会露出一帧「闪电压在数字上」）
      sym.setPosition(x - txt.displayWidth * 0.5, y - 1);
    }

    const life = opts.life ?? 0.6;
    this.floatTexts.push({
      txt,
      sym,
      vy: opts.vy ?? -52,
      drift: opts.drift ?? 0,
      life,
      maxLife: life,
      shake: opts.shake ?? 0,
      shx: 0,
      shy: 0,
      mergeKey: opts.mergeKey,
      mergeAmount: opts.mergeKey !== undefined ? (opts.mergeAmount ?? 0) : undefined,
      mergeLeft: opts.mergeKey !== undefined ? DOT_MERGE_WINDOW_S : undefined,
      priority,
      baseAlpha,
      currentSize: size,
      seq: ++this.floatSeq,
    });
  }

  updateFloatTexts(dt: number): void {
    const list = this.floatTexts;
    let w = 0;
    for (let i = 0; i < list.length; i++) {
      const f = list[i];
      f.life -= dt;
      if (f.mergeLeft !== undefined) f.mergeLeft -= dt;
      if (f.life <= 0) {
        f.txt.setVisible(false).setActive(false);
        this.floatTextPool.push(f.txt);
        f.sym?.destroy();
        continue;
      }
      if (f.mergeDirty) {
        f.mergeDirty = false;
        if (f.priority === 'dot') {
          const nextSize = dotFontSizeForTotal(f.mergeAmount ?? 0);
          if (nextSize !== f.currentSize) {
            f.currentSize = nextSize;
            const styled = f.txt as Phaser.GameObjects.Text & { __fxStyle?: string };
            styled.__fxStyle = undefined;
            f.txt.style.fontSize = `${nextSize}px`;
            f.txt.style.strokeThickness = Math.max(2, Math.round(nextSize * 0.2));
          }
        }
        f.txt.setText(`${f.mergeAmount}`);
      }
      const age = f.maxLife - f.life;
      const t = f.life / f.maxLife;      // 1 → 0
      // 抖动：先把上一帧的偏移撤掉，保证位移基准干净（否则随机偏移会累积成漂移）
      if (f.shx !== 0 || f.shy !== 0) {
        f.txt.x -= f.shx;
        f.txt.y -= f.shy;
        f.shx = 0;
        f.shy = 0;
      }
      f.txt.x += f.drift * dt;
      f.txt.y += f.vy * dt;
      if (f.shake > 0) {
        f.shake = Math.max(0, f.shake - dt);
        // 振幅随剩余时间衰减，收尾自然停下
        const amp = SHAKE_BASE_AMP * (0.35 + 0.65 * (f.shake / SHAKE_DURATION));
        f.shx = (Math.random() - 0.5) * 2 * amp;
        f.shy = (Math.random() - 0.5) * 1.4 * amp;
        f.txt.x += f.shx;
        f.txt.y += f.shy;
      }
      f.txt.setAlpha(Math.min(f.baseAlpha, t * 2.4));
      const s = age < 0.12
        ? 0.7 + (age / 0.12) * 0.45               // 弹出
        : Math.max(1, 1.15 - (age - 0.12) * 0.6); // 回落
      f.txt.setScale(s);
      // 符号是"挂在数字左边缘的贴纸"：位置与缩放都跟数字走，不独立抖动，
      // 否则两个对象各抖各的，看起来像闪电在数字旁边乱飞。
      if (f.sym) {
        f.sym.setPosition(f.txt.x - f.txt.displayWidth * 0.5, f.txt.y - 1)
          .setScale(f.txt.scaleX)
          .setAlpha(f.txt.alpha);
      }
      list[w++] = f;
    }
    list.length = w;
  }
}
