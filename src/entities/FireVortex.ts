/**
 * 火焰漩涡 / 水漩涡 - 五行商店法术
 * 持续对周围敌人造成伤害并旋转牵引，并把敌人卷向中心。
 *
 * 渲染演进（第三版）：
 *   第一版：每帧 `fillCircle` 铺一层底色 + 4 条 `lineStyle` 直线段拼的"旋臂"，
 *          旋臂等宽、颜色只有两档，转动时像四根扫帚在转。
 *   第二版：底色改成烘焙同心圆，旋臂仍然逐帧重绘（4×13 段直线）。
 *   本版：全部改为**烘焙纹理 + 旋转**——
 *     · 底色：14 层同心圆叠加出径向衰减，另加一圈热浪描边压住硬边；
 *     · 外旋层：3 条对数螺线臂，沿线由粗到细、由橙到金逐段渐变，
 *               前缘压一道亮边，读得出"卷"的方向；
 *     · 内旋层：2 条更紧的螺线，反向旋转 → 两层对转才像被搅动的流体；
 *     · 火核：白热核 + 周期性爆闪；
 *     · 边缘余烬：断续的弧形余烬环，缓慢同向爬行；
 *     · 吸入流线：6 条逐帧重绘的短流线，从外缘被"吸"进核心（唯一逐帧部分）。
 *
 * 为什么不再逐帧画旋臂：一条旋臂 18 段 × 3 条 × 60fps 的三角化在多个漩涡同时存在时
 * 会明显吃 CPU，而旋臂形状本身是**刚体旋转**，烘焙一次 + 改变 rotation 即可，
 * 视觉上还比逐帧重算更平滑（没有段间的接缝抖动）。
 */
import Phaser from 'phaser';
import { COLORS } from '../utils/colors';
import { bakeArt } from '../utils/artCache';
import { EmitParticleFn } from '../utils/fx';

import { WORLD_DEPTH } from '../utils/depth';
import type { Player } from './Player';
import type { DamageOrigin } from '../systems/DeathRecord';
import { Element, elementMultiplier } from '../systems/ElementSystem';
import { FIELD_BRIGHTNESS_MUL } from '../systems/SpellConstants';

/**
 * 火焰漩涡每帧结算的目标（结构型，不绑定实体类）。
 *
 * 为什么不用 `SpiritTarget`：法阵还要打**神之手**和**木行游龙**，它们不在那个联合里；
 * 而这里需要的只有「坐标 + 掉血 + 击退 + 记五行」四件事。
 */
export interface VortexTarget {
  x: number;
  y: number;
  /** 目标的五行（相克用）。缺省 none = 不乘相克 */
  element?: Element;
  active?: boolean;
  isDead?: boolean;
  takeDamage: (d: number) => void;
  applyKnockback?: (vx: number, vy: number) => void;
  /** 结算前把本次攻击的五行记到目标上（神使 / 神之手需要，否则按无属性白吃全额） */
  setAttackElement?: (el: Element) => void;
  /** 牵引比例：神之手与老祖压到 0.3（质量大，只被轻微拖拽） */
  pullScale?: number;
}

/** 漩涡作用半径（同时用于绘制与伤害判定，保持视觉与数值一致） */
const VORTEX_RADIUS = 100;
/**
 * 牵引强度：径向（朝中心）速度基准，按「离中心越近拉得越狠」线性衰减。
 * 60 → 90（+50%）：原来的牵引只是让敌人"稍微偏一点"，
 * 150+ 移速的精英根本看不出被卷。
 */
const VORTEX_PULL_FORCE = 90;
/** 切向（旋转）相对径向的倍率，决定敌人是"被吸进去"还是"绕圈" */
const VORTEX_TANGENT_MUL = 1.5;
/**
 * 火行漩涡对敌人的伤害结算间隔（秒）。
 *
 * 0.5 秒一跳（每秒两跳）。为什么不像牵引那样逐帧：
 * `takeDamage` 每次都要减一遍**防御**，逐帧 = 每秒扣几十次护甲，
 * 高防目标会把整段 DoT 压到「每帧 1 点」的下限；同时帧率越高伤害越高。
 */
const VORTEX_DAMAGE_TICK = 0.5;

/**
 * 水行漩涡对玩家的伤害结算间隔（秒）。
 * 玩家受伤后自带 0.6s 无敌帧，逐帧结算几乎全被吃掉，所以按整跳结算。
 */
const VORTEX_PLAYER_DAMAGE_TICK = 1;
/** 旋臂画布边长 / 有效半径 */
const ART_SIZE = 256;
const ART_R = 120;

export type VortexKind = 'fire' | 'water';

interface Palette {
  /** 底色由外到内的 5 档 */
  body: [number, number, number, number, number];
  /** 旋臂由外到内 */
  armOuter: number;
  armInner: number;
  /** 旋臂前缘的亮边 */
  armEdge: number;
  /** 核心色 / 白热色 */
  core: number;
  hot: number;
  /** 余烬 / 吸入流线 */
  ember: number;
  ambient: number;
}

const PALETTE: Record<VortexKind, Palette> = {
  fire: {
    body: [0xff5722, 0xff7043, 0xffa726, 0xffd54f, 0xfff3c4],
    armOuter: 0xff5722,
    armInner: 0xffd54f,
    armEdge: 0xfff3c4,
    core: 0xffd54f,
    hot: 0xffffff,
    ember: 0xff8a50,
    ambient: 0xff7043,
  },
  water: {
    body: [0x0d2b6b, 0x1a237e, 0x1565c0, 0x2196f3, 0x80deea],
    armOuter: 0x1976d2,
    armInner: 0x80deea,
    armEdge: 0xd7f5ff,
    core: 0x9be7ff,
    hot: 0xffffff,
    ember: 0x4fc3f7,
    ambient: 0x4fc3f7,
  },
};

/** 颜色插值（0..1），用于旋臂"外橙内金"的逐段渐变 */
function mixColor(a: number, b: number, t: number): number {
  const ar = (a >> 16) & 0xff, ag = (a >> 8) & 0xff, ab = a & 0xff;
  const br = (b >> 16) & 0xff, bg = (b >> 8) & 0xff, bb = b & 0xff;
  const r = Math.round(ar + (br - ar) * t);
  const g = Math.round(ag + (bg - ag) * t);
  const bl = Math.round(ab + (bb - ab) * t);
  return (r << 16) | (g << 8) | bl;
}

/** 底色五档色带的插值取色（t=0 外圈，1 核心） */
function rampColor(body: Palette['body'], t: number): number {
  const seg = Math.min(3, Math.floor(t * 4));
  const local = t * 4 - seg;
  return mixColor(body[seg], body[seg + 1], local);
}

/** 烘焙漩涡底色：由外向内逐层提亮的同心圆（层数多、单层 alpha 低 → 看不出色阶） */
function bodyTexture(scene: Phaser.Scene, kind: VortexKind): string {
  const p = PALETTE[kind];
  return bakeArt(scene, `fx/vortex2/${kind}/body`, VORTEX_RADIUS * 2 + 8, (g, cx, cy) => {
    const N = 26;
    for (let i = 0; i < N; i++) {
      const k = 1 - i / (N - 1);          // 1 → 0（外 → 内）
      g.fillStyle(rampColor(p.body, 1 - k), 0.052);
      g.fillCircle(cx, cy, VORTEX_RADIUS * (0.12 + 0.88 * k));
    }
    // 核心再压两层白热
    g.fillStyle(p.body[4], 0.16);
    g.fillCircle(cx, cy, VORTEX_RADIUS * 0.2);
    g.fillStyle(p.hot, 0.14);
    g.fillCircle(cx, cy, VORTEX_RADIUS * 0.11);
    // 热浪外缘：一圈极淡的描边，避免"色块边缘"被看成圆规画的圈
    g.lineStyle(6, p.body[0], 0.05);
    g.strokeCircle(cx, cy, VORTEX_RADIUS);
    g.lineStyle(1.6, p.body[2], 0.14);
    g.strokeCircle(cx, cy, VORTEX_RADIUS - 2);
  });
}

/**
 * 旋臂：对数螺线带状条。
 * 参数化 t：半径由 rMax 收到 rMin，角度同步转过 TURN，宽度由粗到细。
 */
export function drawSwirl(
  g: Phaser.GameObjects.Graphics, cx: number, cy: number,
  pal: Palette, opts: {
    arms: number; turn: number; rMax: number; rMin: number;
    w0: number; w1: number; phase?: number; steps?: number;
  },
): void {
  const { arms, turn, rMax, rMin, w0, w1 } = opts;
  const steps = opts.steps ?? 56;
  const phase = opts.phase ?? 0;

  const mid = mixColor(pal.armOuter, pal.armInner, 0.45);
  // 外端压暗：加法混合下「暗」= 不发光，等于天然的衰减，比逐段改 alpha 更平滑
  // （半透明分段相邻处会出现抗锯齿接缝，缩图后就是一道道"台阶"）
  const dark = mixColor(pal.armOuter, 0x000000, 0.66);

  for (let arm = 0; arm < arms; arm++) {
    const base = (arm / arms) * Math.PI * 2;
    // 每条臂的外端错开一点半径，避免三条臂叠成一个正圆边界
    const armMax = rMax * (0.93 + ((arm * 7) % 3) * 0.035);
    const wAt = (t: number): number => w0 * Math.pow(1 - t, 0.72) + w1;

    for (let s = 0; s < steps; s++) {
      const t0 = s / steps;
      const t1 = (s + 1) / steps;
      const tm = (t0 + t1) * 0.5;
      const a0 = base + phase + t0 * turn;
      const a1 = base + phase + t1 * turn;
      const r0 = armMax + (rMin - armMax) * t0;
      const r1 = armMax + (rMin - armMax) * t1;
      const q0x = cx + Math.cos(a0) * r0;
      const q0y = cy + Math.sin(a0) * r0;
      const q1x = cx + Math.cos(a1) * r1;
      const q1y = cy + Math.sin(a1) * r1;

      const half0 = wAt(t0) * 0.5;
      const half1 = wAt(t1) * 0.5;
      const nx = q1y - q0y;
      const ny = -(q1x - q0x);
      const nl = Math.hypot(nx, ny) || 1;
      const ux = nx / nl;
      const uy = ny / nl;

      const color = tm < 0.4
        ? mixColor(dark, pal.armOuter, tm / 0.4)
        : tm < 0.75
          ? mixColor(pal.armOuter, pal.armInner, (tm - 0.4) / 0.35)
          : mixColor(pal.armInner, pal.armEdge, (tm - 0.75) / 0.25);
      g.fillStyle(color, 1);
      g.fillPoints([
        new Phaser.Geom.Point(q0x + ux * half0, q0y + uy * half0),
        new Phaser.Geom.Point(q1x + ux * half1, q1y + uy * half1),
        new Phaser.Geom.Point(q1x - ux * half1, q1y - uy * half1),
        new Phaser.Geom.Point(q0x - ux * half0, q0y - uy * half0),
      ], true);

      // 内半段的芯线：越靠中心越亮，撑住"能量汇聚"的读感
      if (tm > 0.4) {
        g.lineStyle(1 + 3 * (1 - tm), pal.armEdge, 0.5 * (tm - 0.4) / 0.6);
        g.beginPath();
        g.moveTo(q0x, q0y);
        g.lineTo(q1x, q1y);
        g.strokePath();
      }
    }
  }
}

/** 外旋层（3 臂，粗，主导旋转方向） */
function swirlOuterTexture(scene: Phaser.Scene, kind: VortexKind): string {
  const p = PALETTE[kind];
  return bakeArt(scene, `fx/vortex2/${kind}/swirlA`, ART_SIZE, (g, cx, cy) => {
    drawSwirl(g, cx, cy, p, {
      arms: 3, turn: 3.1, rMax: ART_R, rMin: ART_R * 0.14,
      w0: 30, w1: 2.6, steps: 72,
    });
    // 臂间的碎光：几缕短弧，避免三条臂之间太空
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2 + 0.4;
      const r = ART_R * (0.42 + (i % 3) * 0.18);
      g.lineStyle(2.4, p.armInner, 0.22);
      g.beginPath();
      g.arc(cx, cy, r, a, a + 0.5);
      g.strokePath();
    }
  });
}

/** 内旋层（2 臂，紧，反向转） */
function swirlInnerTexture(scene: Phaser.Scene, kind: VortexKind): string {
  const p = PALETTE[kind];
  return bakeArt(scene, `fx/vortex2/${kind}/swirlB`, ART_SIZE, (g, cx, cy) => {
    drawSwirl(g, cx, cy, p, {
      arms: 2, turn: 3.6, rMax: ART_R * 0.62, rMin: 6,
      w0: 34, w1: 1.8, phase: 1.1, steps: 64,
    });
  });
}

/** 余烬环：断续的弧，缓慢爬行 */
function rimTexture(scene: Phaser.Scene, kind: VortexKind): string {
  const p = PALETTE[kind];
  return bakeArt(scene, `fx/vortex2/${kind}/rim`, ART_SIZE, (g, cx, cy) => {
    for (let i = 0; i < 9; i++) {
      const a0 = (i / 9) * Math.PI * 2;
      const span = 0.16 + (i % 3) * 0.06;
      const r = ART_R * (0.93 + (i % 2) * 0.035);
      // 主弧
      g.lineStyle(4.5 - (i % 3) * 1.0, i % 3 === 0 ? p.armEdge : p.ember, 0.28 + (i % 3) * 0.1);
      g.beginPath();
      g.arc(cx, cy, r, a0, a0 + span);
      g.strokePath();
      // 弧头的小亮点
      g.fillStyle(p.armEdge, 0.5);
      g.fillCircle(cx + Math.cos(a0 + span) * r, cy + Math.sin(a0 + span) * r, 2.2);
    }
  });
}

/** 核心：白热小球 + 柔光 */
function coreTexture(scene: Phaser.Scene, kind: VortexKind): string {
  const p = PALETTE[kind];
  return bakeArt(scene, `fx/vortex2/${kind}/core`, 96, (g, cx, cy) => {
    for (let i = 8; i >= 1; i--) {
      g.fillStyle(p.core, 0.05);
      g.fillCircle(cx, cy, 22 * (i / 8));
    }
    g.fillStyle(p.core, 0.9);
    g.fillCircle(cx, cy, 9);
    g.fillStyle(p.hot, 0.95);
    g.fillCircle(cx, cy, 4.6);
  });
}

export class FireVortex extends Phaser.Physics.Arcade.Sprite {
  public life: number;
  public maxLife: number;
  public damage: number;  // 每秒伤害
  /** 作用半径（同时用于绘制与伤害判定；受法术 range / 法宝范围加成影响） */
  public radius: number;
  private gfx: Phaser.GameObjects.Graphics;
  private bodyArt: Phaser.GameObjects.Image;
  private swirlA: Phaser.GameObjects.Image;
  private swirlB: Phaser.GameObjects.Image;
  private rim: Phaser.GameObjects.Image;
  private core: Phaser.GameObjects.Image;
  /** 自转累计角度（弧度） */
  private spin = 0;
  /** 已存在时长，用于淡入 */
  private age = 0;
  /** 核心爆闪计时 */
  private flare = 0;
  /** 类型对外只读：GameScene 需要按「火打敌人 / 水打玩家」分流结算 */
  public readonly kind: VortexKind;
  /**
   * 是否由**进化后**的火焰漩涡生成。
   * 进化机制「漩涡内敌人被攻击时暴击率 +30%」只认这个标记：
   * 场景不去查玩家的 `spell.id`（那会让「同一个漩涡」的有效性随法术列表漂移），
   * 漩涡自己记住它出生的那一次施法是不是进化的。
   */
  public evolved = false;
  /**
   * 法术身份（源弹体带过来）。持续伤害记在具体法术名下而不是「未分类」；
   * `null` 表示来源不明（敌方水漩涡等）。
   */
  public sourceKey: string | null = null;
  public sourceLabel: string | null = null;
  /** 法阵的作用属性：火。每帧结算时用它做相克，并记到神使 / 神之手身上 */
  public element: Element = 'fire';
  private pal: Palette;
  private fx?: EmitParticleFn;
  /** 余烬 / 水沫的发射计时 */
  private emberAcc = 0;
  /** 水行漩涡对玩家的伤害累计（玩家有 0.6s 无敌帧，逐帧结算会被吃掉） */
  private playerHitAcc = 0;
  /** 火行漩涡自身 DoT 的跳点累加器（见 VORTEX_DAMAGE_TICK） */
  private dotAcc = 0;

  constructor(
    scene: Phaser.Scene, x: number, y: number, duration: number, dps: number,
    kind: VortexKind = 'fire', emit?: EmitParticleFn,
    radius = VORTEX_RADIUS,
  ) {
    super(scene, x, y, 'proj_body');
    scene.add.existing(this);
    scene.physics.add.existing(this);

    this.life = duration;
    this.maxLife = duration;
    this.damage = dps;
    this.radius = radius;
    this.kind = kind;
    this.pal = PALETTE[kind];
    this.fx = emit;

    const body = this.body as Phaser.Physics.Arcade.Body;
    // 纹理 1×1，圆形碰撞体需回正到精灵中心
    body.setCircle(this.radius, -(this.radius - 1), -(this.radius - 1));
    body.setImmovable(true);
    body.moves = false;

    this.setDepth(WORLD_DEPTH.PROJECTILE);
    // 先建底、后建臂：同深度下按创建顺序渲染，旋臂压在底光之上
    const depth = WORLD_DEPTH.PROJECTILE;
    const mk = (tex: string): Phaser.GameObjects.Image => scene.add.image(x, y, tex)
      .setDepth(depth)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setAlpha(0);

    this.bodyArt = mk(bodyTexture(scene, kind))
      .setDisplaySize(this.radius * 2.12, this.radius * 2.12);
    this.swirlA = mk(swirlOuterTexture(scene, kind))
      .setDisplaySize(this.radius * 2.16, this.radius * 2.16);
    this.swirlB = mk(swirlInnerTexture(scene, kind))
      .setDisplaySize(this.radius * 1.5, this.radius * 1.5);
    this.rim = mk(rimTexture(scene, kind))
      .setDisplaySize(this.radius * 2.24, this.radius * 2.24);
    this.core = mk(coreTexture(scene, kind))
      .setDisplaySize(72 * this.radius / VORTEX_RADIUS, 72 * this.radius / VORTEX_RADIUS);

    this.gfx = scene.add.graphics();
    this.gfx.setDepth(depth + 0.2).setBlendMode(Phaser.BlendModes.ADD);
  }

  update(dt: number): void {
    this.life -= dt;
    if (this.life <= 0) {
      this.destroy();
      return;
    }
    this.age += dt;
    this.spin += dt * (this.kind === 'water' ? 1.4 : 1.1);
    this.flare = (this.flare + dt) % 1.15;
    this.draw(dt);
    this.emitAmbient(dt);
  }

  /**
   * 对范围内目标造成伤害 + 牵引（由 GameScene 每帧调用）。
   *
   * 伤害口径与其他法术一致：**火行**、走五行相克、结算前把属性记到目标上。
   *
   * **伤害按 `VORTEX_DAMAGE_TICK`（0.5 秒）一跳，牵引仍逐帧**：
   * 逐帧结算时每一次 `takeDamage` 都要减一遍防御，40~60 fps 等于把护甲扣了
   * 几十次 —— 高防 / 末法魔化的目标上一帧 74 点税前会被 26 点防御压到 1 点，
   * 整段 DoT 直接消失，而且打多少还取决于帧率。改成一秒两跳后，
   * 每秒伤害 = `dps × 相克 − 防御 × 2`，与帧率无关；牵引必须留在逐帧，
   * 否则敌人会 0.5 秒被拽一下，手感变成瞬移。
   */
  applyEffect(targets: VortexTarget[], dt: number): void {
    const range = this.radius;
    // 本帧是否到了结算点（一跳的伤害 = dps × 0.5）
    this.dotAcc += dt;
    // 容差 1e-4：60 帧 × 1/60 累加会停在 0.49999999，差一点点就不跳，等于 1 秒少一跳
    const tick = this.dotAcc >= VORTEX_DAMAGE_TICK - 1e-4;
    if (tick) this.dotAcc -= VORTEX_DAMAGE_TICK;
    for (const t of targets) {
      if (t.active === false || t.isDead) continue;
      const dist = Phaser.Math.Distance.Between(this.x, this.y, t.x, t.y);
      if (dist >= range) continue;
      if (tick) {
        // 相克：火打金 ×2、打水 ×0.5；目标没有五行时按 1 倍
        const mul = elementMultiplier(this.element, t.element ?? 'none');
        // 神使 / 神之手的「同属性吸收」「五行减伤」都读 lastAttackElement，
        // 不记的话整段 DoT 会被当成无属性（前者不吸收、后者不减伤）
        t.setAttackElement?.(this.element);
        t.takeDamage(this.damage * VORTEX_DAMAGE_TICK * mul);
      }

      const pullScale = t.pullScale ?? 1;
      if (pullScale <= 0 || !t.applyKnockback) continue;
      // 旋转牵引：朝漩涡中心 + 切线方向
      const angle = Phaser.Math.Angle.Between(t.x, t.y, this.x, this.y);
      const pullForce = VORTEX_PULL_FORCE * (1 - dist / range) * pullScale;
      const tangentAngle = angle + Math.PI / 2;
      t.applyKnockback(
        Math.cos(angle) * pullForce + Math.cos(tangentAngle) * pullForce * VORTEX_TANGENT_MUL,
        Math.sin(angle) * pullForce + Math.sin(tangentAngle) * pullForce * VORTEX_TANGENT_MUL,
      );
    }
  }

  /**
   * 水行漩涡（神之手冰晶留下）：对**玩家**造成伤害 + 牵引。
   *
   * 与火焰漩涡正好相反 —— 那个是玩家的法术打敌人，这个是敌方的场地危险。
   * 两者共用同一套外观与牵引手感，但目标不同，必须分开结算：
   * 之前水漩涡也被丢进「打敌人」的那条循环里，结果是漩涡在帮玩家打怪，
   * 玩家自己站在里面既不掉血也不被拖。
   *
   * 伤害按 1 秒一跳：玩家的 takeDamage 会写 0.6s 无敌帧，
   * 逐帧结算的话几乎全被无敌帧吃掉，看起来像「漩涡没伤害」。
   */
  applyEffectToPlayer(player: Player, dt: number, source?: DamageOrigin): void {
    const dist = Phaser.Math.Distance.Between(this.x, this.y, player.x, player.y);
    if (dist >= this.radius) {
      this.playerHitAcc = 0;
      return;
    }

    // 牵引：朝中心 + 切向，和敌方版本同一套公式
    const angle = Phaser.Math.Angle.Between(player.x, player.y, this.x, this.y);
    const pull = VORTEX_PULL_FORCE * (1 - dist / this.radius);
    const tangent = angle + Math.PI / 2;
    const body = player.body as Phaser.Physics.Arcade.Body | null;
    if (body) {
      // 叠加在玩家本帧的输入速度上，不剥夺操作权（仍然能走出去，只是变慢）
      body.velocity.x += Math.cos(angle) * pull + Math.cos(tangent) * pull * VORTEX_TANGENT_MUL;
      body.velocity.y += Math.sin(angle) * pull + Math.sin(tangent) * pull * VORTEX_TANGENT_MUL;
    }

    // 伤害：每秒一跳
    this.playerHitAcc += dt;
    if (this.playerHitAcc >= VORTEX_PLAYER_DAMAGE_TICK) {
      this.playerHitAcc -= VORTEX_PLAYER_DAMAGE_TICK;
      player.takeDamage(this.damage * VORTEX_PLAYER_DAMAGE_TICK, undefined, { source });
    }
  }

  /** 余烬（火）/ 水沫（水）：走共享粒子池，不新建 GameObject */
  private emitAmbient(dt: number): void {
    if (!this.fx) return;
    this.emberAcc += dt;
    const interval = this.kind === 'fire' ? 0.11 : 0.18;
    while (this.emberAcc >= interval) {
      this.emberAcc -= interval;
      const a = Math.random() * Math.PI * 2;
      const r = this.radius * (0.35 + Math.random() * 0.6);
      if (this.kind === 'fire') {
        // 沿切线甩出 + 上飘：读作"被卷起来又烧上去"
        const gold = Math.random() < 0.32;
        this.fx!(
          this.x + Math.cos(a) * r, this.y + Math.sin(a) * r * 0.86,
          -Math.sin(a) * 46 - Math.cos(a) * 16, Math.cos(a) * 46 - 34 - Math.random() * 30,
          gold ? this.pal.core : this.pal.ambient,
          0.5 + Math.random() * 0.32, gold ? 1 : 1.35, false, 0.85,
        );
      } else {
        this.fx!(
          this.x + Math.cos(a) * r, this.y + Math.sin(a) * r,
          -Math.sin(a) * 40, Math.cos(a) * 40,
          this.pal.ember, 0.45, 0.9, false, 0.7,
        );
      }
    }
  }

  private draw(dt: number): void {
    // 淡入 0.18s；最后 0.35s 淡出
    const inMul = Math.min(1, this.age / 0.18);
    const outMul = Math.min(1, this.life / 0.35);
    const fade = Math.min(inMul, outMul) * FIELD_BRIGHTNESS_MUL;
    const grow = 0.9 + 0.1 * inMul;   // 起手从 90% 涨到 100%

    const sway = Math.sin(this.age * 2.2) * 0.025;

    this.bodyArt.setPosition(this.x, this.y);
    this.bodyArt.setAlpha(fade * 0.95);
    this.bodyArt.setScale((this.radius * 2.12) / (VORTEX_RADIUS * 2 + 8) * grow * (1 + sway));

    this.swirlA.setPosition(this.x, this.y);
    this.swirlA.setAlpha(fade * 0.92);
    this.swirlA.setScale((this.radius * 2.16) / ART_SIZE * grow);
    this.swirlA.setRotation(this.spin);

    this.swirlB.setPosition(this.x, this.y);
    this.swirlB.setAlpha(fade * 0.85);
    this.swirlB.setScale((this.radius * 1.5) / ART_SIZE * grow * (1 - sway));
    this.swirlB.setRotation(-this.spin * 1.75);

    this.rim.setPosition(this.x, this.y);
    this.rim.setAlpha(fade * 0.8 * (0.75 + 0.25 * Math.sin(this.age * 3.1)));
    this.rim.setScale((this.radius * 2.24) / ART_SIZE * grow);
    this.rim.setRotation(this.spin * 0.32);

    // 火核：呼吸 + 每 1.15s 一次爆闪
    const pulse = 1 + Math.sin(this.age * 5.4) * 0.08;
    const flareK = this.flare < 0.22 ? Math.sin((this.flare / 0.22) * Math.PI) : 0;
    this.core.setPosition(this.x, this.y);
    this.core.setAlpha(fade * (0.8 + 0.2 * flareK));
    this.core.setScale(((72 * this.radius / VORTEX_RADIUS + 26 * flareK) / 96) * grow * pulse);

    // ===== 吸入流线（唯一逐帧重绘的部分）=====
    this.gfx.clear();
    const streakAlpha = fade * 0.5;
    for (let i = 0; i < 6; i++) {
      const t = ((this.age * 0.85 + i / 6) % 1);
      const a = this.spin * 0.8 + i * 1.047;
      const r0 = this.radius * (0.22 + 0.78 * (1 - t));
      const r1 = r0 * 0.72;
      const w = 3.4 * (1 - t) + 0.6;
      this.gfx.lineStyle(w, i % 2 === 0 ? this.pal.armEdge : this.pal.armInner, streakAlpha * (0.25 + 0.75 * t));
      this.gfx.beginPath();
      this.gfx.moveTo(this.x + Math.cos(a) * r0, this.y + Math.sin(a) * r0);
      this.gfx.lineTo(this.x + Math.cos(a + 0.22) * r1, this.y + Math.sin(a + 0.22) * r1);
      this.gfx.strokePath();
    }
    // 爆闪时补一圈外扩光环
    if (flareK > 0.01) {
      const rr = this.radius * (0.32 + 0.42 * (this.flare / 0.22));
      this.gfx.lineStyle(2.6, this.pal.core, 0.5 * flareK * fade);
      this.gfx.strokeCircle(this.x, this.y, rr);
    }
  }

  destroy(fromScene?: boolean): void {
    this.gfx.destroy();
    this.bodyArt.destroy();
    this.swirlA.destroy();
    this.swirlB.destroy();
    this.rim.destroy();
    this.core.destroy();
    super.destroy(fromScene);
  }
}

/**
 * 漩涡生成瞬间的爆炸表现：
 * 爆闪（径向光）→ 冲击环 → 向外抛射的余烬，然后再把漩涡本体亮起来。
 * 原来只有「一个 5px 描边圆 scale 到 range」的硬扩散，读起来像 UI 动画。
 */
export function spawnVortexBurst(
  scene: Phaser.Scene,
  emit: EmitParticleFn | null,
  x: number, y: number, radius: number, kind: VortexKind = 'fire',
): void {
  const p = PALETTE[kind];

  const flash = scene.add.image(x, y, bodyTexture(scene, kind))
    .setDepth(WORLD_DEPTH.FX_TOP)
    .setBlendMode(Phaser.BlendModes.ADD)
    .setDisplaySize(radius * 0.8, radius * 0.8)
    .setAlpha(0.95);
  scene.tweens.add({
    targets: flash,
    displayWidth: radius * 2.7,
    displayHeight: radius * 2.7,
    alpha: 0,
    duration: 340,
    ease: 'Cubic.easeOut',
    onComplete: () => flash.destroy(),
  });

  const ring = scene.add.circle(x, y, radius * 0.35, p.armInner, 0)
    .setStrokeStyle(4, p.armEdge, 0.9)
    .setDepth(WORLD_DEPTH.FX_TOP)
    .setBlendMode(Phaser.BlendModes.ADD);
  scene.tweens.add({
    targets: ring,
    scale: 2.6,
    alpha: 0,
    duration: 380,
    ease: 'Cubic.easeOut',
    onComplete: () => ring.destroy(),
  });

  const core = scene.add.circle(x, y, radius * 0.22, p.hot, 0.9)
    .setDepth(WORLD_DEPTH.FX_TOP)
    .setBlendMode(Phaser.BlendModes.ADD);
  scene.tweens.add({
    targets: core,
    scale: 2.4,
    alpha: 0,
    duration: 260,
    ease: 'Quad.easeOut',
    onComplete: () => core.destroy(),
  });

  if (!emit) return;
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * Math.PI * 2 + Math.random() * 0.2;
    const spd = 180 + Math.random() * 260;
    emit(
      x + Math.cos(a) * radius * 0.2, y + Math.sin(a) * radius * 0.2,
      Math.cos(a) * spd, Math.sin(a) * spd - 60,
      i % 4 === 0 ? p.hot : i % 3 === 0 ? p.core : p.ambient,
      0.4 + Math.random() * 0.35, 1.1 + Math.random() * 0.9,
    );
  }
}
