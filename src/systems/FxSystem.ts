/**
 * FxSystem —— GameScene 的纯表现层（从 GameScene 拆出，见 docs/GameScene-split-plan.md 第 1 步）。
 *
 * 管理：命中火花 / 死亡爆裂 / 拾取共用的粒子池、伤害飘字 Text 池、雷电弧光、法术震屏。
 * 不持有任何玩法状态；GameScene 通过同名转发方法调用，外部行为不变。
 */
import Phaser from 'phaser';
import { COLORS } from '../utils/colors';
import { WORLD_DEPTH } from '../utils/depth';
import { bakeArt } from '../utils/artCache';

/** 法术震屏振幅倍率（只改振幅不改时长） */
export const SPELL_SHAKE_MUL = 0.5;
/** 命中火花参数 */
export const HIT_FX_PER_HIT = 6;
export const HIT_FX_LIFE = 0.3;
export const HIT_FX_MAX = 320;

/** 暴击数字抖动：时长与基础振幅（像素，实际按剩余时间衰减） */
export const SHAKE_DURATION = 0.3;
const SHAKE_BASE_AMP = 5;
/** 飘字池上限 */
export const FLOAT_TEXT_MAX = 24;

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
  vy: number; drift: number; life: number; maxLife: number;
  /** 剩余抖动时间（秒）。暴击数字会在 0.3 秒内持续震动 */
  shake: number;
  /** 上一帧施加的抖动偏移，下一帧先减掉再叠新值，避免随机游走把数字带跑 */
  shx: number; shy: number;
}

export class FxSystem {
  private hitParticles: HitParticle[] = [];
  private hitFxPool: Phaser.GameObjects.Image[] = [];
  private floatTexts: FloatText[] = [];
  private floatTextPool: Phaser.GameObjects.Text[] = [];

  constructor(private readonly scene: Phaser.Scene) {}

  /**
   * 新一局开始时调用。场景 shutdown 已销毁 Text/Image 对象，但池数组仍持有死引用，
   * 不清理会在已销毁的 Text 上 setColor 触发 `drawImage` of null。
   */
  reset(): void {
    for (const f of this.floatTexts) f.txt?.destroy();
    this.floatTexts.length = 0;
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

  shakeSpell(durationMs: number, intensity: number): void {
    this.scene.cameras.main.shake(durationMs, intensity * SPELL_SHAKE_MUL);
  }

  emitFloatText(
    x: number, y: number, content: string, color: number,
    opts: { size?: number; life?: number; vy?: number; drift?: number; shake?: number } = {},
  ): void {
    if (this.floatTexts.length >= FLOAT_TEXT_MAX) return;
    const size = opts.size ?? 13;
    const txt = this.floatTextPool.pop() ?? this.scene.add.text(0, 0, '', {
      fontFamily: 'Microsoft YaHei, sans-serif',
      fontStyle: 'bold',
    }).setOrigin(0.5).setDepth(WORLD_DEPTH.FX_OVERLAY);

    txt.setText(content)
      .setPosition(x, y)
      .setFontSize(size)
      .setColor('#' + color.toString(16).padStart(6, '0'))
      .setStroke('#000000', Math.max(3, Math.round(size * 0.24)))
      .setAlpha(1)
      .setScale(0.7)
      .setVisible(true)
      .setActive(true);

    const life = opts.life ?? 0.6;
    this.floatTexts.push({
      txt,
      vy: opts.vy ?? -52,
      drift: opts.drift ?? 0,
      life,
      maxLife: life,
      shake: opts.shake ?? 0,
      shx: 0,
      shy: 0,
    });
  }

  updateFloatTexts(dt: number): void {
    const list = this.floatTexts;
    let w = 0;
    for (let i = 0; i < list.length; i++) {
      const f = list[i];
      f.life -= dt;
      if (f.life <= 0) {
        f.txt.setVisible(false).setActive(false);
        this.floatTextPool.push(f.txt);
        continue;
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
      f.txt.setAlpha(Math.min(1, t * 2.4));
      const s = age < 0.12
        ? 0.7 + (age / 0.12) * 0.45               // 弹出
        : Math.max(1, 1.15 - (age - 0.12) * 0.6); // 回落
      f.txt.setScale(s);
      list[w++] = f;
    }
    list.length = w;
  }
}
