/**
 * 剑灵随行 · 召唤单位。
 *
 * 机制定位（设计文档 B5）：**成长方向是「更多输出点」，不是「更高的数字」**。
 * 叠加层数只增加剑灵数量（上限 3），每一发的伤害固定。
 * 因此它和「千机飞刃」的差别不是数值而是形状：飞刃每次施法摊开一次，
 * 剑灵是常驻在场上持续开火 —— 玩家可以继续走位，输出不停。
 *
 * 生命周期：
 *   - 由场景持有的 SwordSpiritGroup 统一 `update(dt)`；
 *   - 到期由自己淡出并销毁贴图，`active=false` 后由宿主从数组里剔除；
 *   - 场景 shutdown 时宿主调 `destroy()`（幂等）。
 *
 * 时间推进一律走 dt：不用 `delayedCall` 排开火节奏，否则掉帧时
 * 射速会随帧率下降（项目已有过一次同类事故，见火行符箓注释）。
 */
import Phaser from 'phaser';
import { Element } from '../systems/ElementSystem';
import { WORLD_DEPTH } from '../utils/depth';
import { addInkOutline, bakeArt } from '../utils/artCache';
import { SWORD_SPIRIT, EVOLVED } from '../systems/SpellConstants';

/** 剑灵纹理画布边长 */
const ART_SIZE = 96;
/** 剑体朝向：画布内向右 */
const ART_HALF = ART_SIZE / 2;

/**
 * 剑灵配色：木行青碧。
 *
 * 初版是金行（银白剑身 + 金色剑格），与庚金剑气、弟子御剑同色系，
 * 三者在怪潮里读成一批；改木行后统一换成青碧：剑身淡青白、剑格青玉、
 * 灵尾翠青。低饱和是刻意的 —— 它常驻在玩家身边 10 秒，太艳会盖住血条。
 */
const SPIRIT_BLADE = 0xdff3c6;
const SPIRIT_EDGE = 0x7fb069;
const SPIRIT_JADE = 0x8fd694;
const SPIRIT_WISP = 0x8ef0b8;

/**
 * 绘制一把「灵体飞剑」：剑尖朝右。
 *
 * 与小尺寸人形一样，细节必须收敛：这枚贴图在屏幕上只显示约 28px，
 * 多一根飘带就变成一团白点。可读的部分只有三块 ——
 * 尖（三角）、身（渐窄的长条）、尾（两条向内卷的灵尾）。
 */
function drawSpirit(g: Phaser.GameObjects.Graphics, cx: number, cy: number): void {
  const tipX = cx + 30;
  const guardX = cx - 4;
  const tailX = cx - 18;

  // 灵尾：两条向后卷的淡青飘带（先画，压在剑身之下）
  for (const s of [-1, 1]) {
    const pts: Phaser.Types.Math.Vector2Like[] = [];
    for (let i = 0; i <= 12; i++) {
      const t = i / 12;
      pts.push({
        x: tailX - 22 * t,
        y: cy + s * (2 + Math.sin(t * Math.PI * 1.3) * 7) + s * t * 4,
      });
    }
    g.lineStyle(3.2, SPIRIT_WISP, 0.55);
    g.beginPath();
    g.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) g.lineTo(pts[i].x, pts[i].y);
    g.strokePath();
  }

  // 剑身：从剑格到剑尖逐渐收窄的四边形
  const halfW = 5.2;
  g.fillStyle(SPIRIT_BLADE, 1);
  g.fillPoints([
    { x: guardX, y: cy - halfW },
    { x: tipX, y: cy },
    { x: guardX, y: cy + halfW },
    { x: guardX - 3, y: cy },
  ], true);
  // 中脊：一道暗边，让它不像一根白棍
  g.lineStyle(1.4, SPIRIT_EDGE, 0.9);
  g.lineBetween(guardX, cy, tipX - 3, cy);

  // 剑格：斜置的短玉条（正面看是菱形）
  g.fillStyle(SPIRIT_JADE, 1);
  g.fillPoints([
    { x: guardX + 2, y: cy - 9 },
    { x: guardX + 6, y: cy },
    { x: guardX + 2, y: cy + 9 },
    { x: guardX - 2, y: cy },
  ], true);

  // 剑柄 + 剑首
  g.fillStyle(SPIRIT_EDGE, 1);
  g.fillRect(tailX, cy - 2, guardX - tailX - 1, 4);
  g.fillStyle(SPIRIT_JADE, 1);
  g.fillCircle(tailX - 1, cy, 3.2);
}

function spiritTexture(scene: Phaser.Scene): string {
  const base = bakeArt(scene, 'wood/swordSpirit', ART_SIZE, (g, cx, cy) => {
    drawSpirit(g, cx, cy);
  });
  return addInkOutline(scene, base);
}

/** 一把剑灵。由 SwordSpiritGroup 统一管理与更新 */
export class SwordSpirit {
  public active = true;

  private readonly scene: Phaser.Scene;
  private readonly img: Phaser.GameObjects.Image;
  private readonly damage: number;
  private readonly element: Element;
  /**
   * 法术身份（剑灵随行的 id / 显示名）。
   * 飞剑走 `spell-effects` 通道发射，场景据此把伤害记到具体法术的明细项；
   * 由召唤方下发而不是在这里写死 `shop_metal6` —— 法术 id 的单一来源在
   * `UpgradeSystem`，各写一份迟早对不上。
   */
  private readonly sourceId: string;
  private readonly sourceName: string;

  private life: number;
  private readonly maxLife: number;
  /** 环绕相位（弧度） */
  private phase: number;
  /** 实际位置（对玩家位置做平滑跟随，避免瞬移） */
  private x: number;
  private y: number;
  private fireTimer: number;
  private bob: number;

  constructor(
    scene: Phaser.Scene, px: number, py: number,
    damage: number, element: Element, duration: number, slot: number, total: number,
    sourceId = '', sourceName = '',
  ) {
    this.scene = scene;
    this.damage = damage;
    this.element = element;
    this.sourceId = sourceId;
    this.sourceName = sourceName;
    this.life = duration;
    this.maxLife = duration;
    // 槽位错开相位：三只剑灵齐刷刷叠在一个角度上会读成"一把大剑"
    this.phase = (slot / Math.max(1, total)) * Math.PI * 2;
    this.x = px + Math.cos(this.phase) * SWORD_SPIRIT.orbitRadius;
    this.y = py + Math.sin(this.phase) * SWORD_SPIRIT.orbitRadius;
    // 首发错峰：刚召唤出来不要三只同时开火
    this.fireTimer = SWORD_SPIRIT.fireInterval * (0.35 + slot * 0.22);
    this.bob = Math.random() * Math.PI * 2;

    this.img = scene.add.image(this.x, this.y, spiritTexture(scene))
      .setDepth(WORLD_DEPTH.FX_TOP)
      .setScale(0);
    // 出现：从 0 放大 + 轻微回弹
    scene.tweens.add({
      targets: this.img, scale: 1, duration: 260, ease: 'Back.easeOut',
    });
  }

  /** 续命（重复施法时刷新，而不是再叠一只新的） */
  refresh(duration: number): void {
    this.life = Math.max(this.life, duration);
  }

  /** 重排环绕相位（剑灵数量变化时调用） */
  setSlot(slot: number, total: number): void {
    this.phase = (slot / Math.max(1, total)) * Math.PI * 2;
  }

  /**
   * @param px,py    玩家位置（剑灵绕它转）
   * @param target   最近的敌方目标；null 表示不出手
   */
  update(dt: number, px: number, py: number, target: { x: number; y: number } | null): void {
    if (!this.active) return;

    this.life -= dt;
    if (this.life <= 0) {
      this.die();
      return;
    }

    // 环绕：相位匀速推进，半径固定。加减速交给平滑跟随，
    // 于是玩家跑动时剑灵会"拖"在后面，停下时追上来 —— 读起来像活的。
    this.phase += SWORD_SPIRIT.orbitSpeed * dt;
    this.bob += dt * 2.4;
    const tx = px + Math.cos(this.phase) * SWORD_SPIRIT.orbitRadius;
    // 漂浮在身体上方一点：剑灵不该像贴地法阵那样趴在地上
    const ty = py - 16 + Math.sin(this.phase) * SWORD_SPIRIT.orbitRadius * 0.72 + Math.sin(this.bob) * 3;
    const k = Math.min(1, dt * 7);
    this.x += (tx - this.x) * k;
    this.y += (ty - this.y) * k;

    // 尾段淡出
    const fade = this.life < 0.7 ? this.life / 0.7 : 1;
    this.img.setAlpha(fade);
    this.img.setPosition(this.x, this.y);

    // 朝向：优先看目标，没有目标就看飞行方向
    const faceX = target ? target.x - this.x : Math.cos(this.phase + Math.PI / 2);
    const faceY = target ? target.y - this.y : Math.sin(this.phase + Math.PI / 2);
    if (Math.abs(faceX) + Math.abs(faceY) > 0.01) {
      this.img.setRotation(Math.atan2(faceY, faceX));
    }

    this.fireTimer -= dt;
    if (this.fireTimer > 0 || !target) return;
    const dx = target.x - this.x;
    const dy = target.y - this.y;
    if (dx * dx + dy * dy > SWORD_SPIRIT.searchRadius * SWORD_SPIRIT.searchRadius) return;

    this.fireTimer = SWORD_SPIRIT.fireInterval;
    const a = Math.atan2(dy, dx);
    // 走场景已有的 spell-effects 通道：剑灵的飞剑与其它法术弹体是同一种东西，
    // 不需要为它单开一条命中/结算路径。
    this.scene.events.emit('spell-effects', [{
      kind: 'projectile' as const,
      x: this.x, y: this.y,
      vx: Math.cos(a) * SWORD_SPIRIT.boltSpeed,
      vy: Math.sin(a) * SWORD_SPIRIT.boltSpeed,
      damage: this.damage,
      element: this.element,
      hitRadius: SWORD_SPIRIT.boltHitRadius,
      // 剑灵不经 planSpell，身份由召唤方随对象下发后在这里补回；
      // 缺省会落「未分类」，不会崩，但面板上就读不出是剑灵打的。
      spellId: this.sourceId,
      spellName: this.sourceName,
      // 青玉飞剑：剑灵的青碧配色必须跟着弹体走，否则「绿色的剑灵射出银白飞剑」
      // 会读成两件不相干的东西（默认宝剑绘制是银白身 + 金剑格）。
      jadeBlade: true,
    }]);
  }

  private die(): void {
    if (!this.active) return;
    this.active = false;
    const img = this.img;
    const scene = this.scene;
    scene.tweens.add({
      targets: img,
      alpha: 0,
      scale: 0.4,
      duration: Math.min(260, this.maxLife * 1000),
      ease: 'Sine.easeIn',
      onComplete: () => { if (img.active) img.destroy(); },
    });
  }

  destroy(): void {
    this.active = false;
    if (this.img.active) this.img.destroy();
  }
}

/**
 * 剑灵宿主：把「维持 N 只、刷新寿命、每帧更新、场景关闭清理」的样板
 * 收在一处，两个场景各持一个实例即可。
 *
 * 不把这段逻辑复制进两个场景，是因为它包含一条容易写错的状态机：
 * 数量变化时要**重排所有剑灵的相位**，否则从 1 只涨到 3 只时，
 * 前两只不会让位，新来的那只只能挤在旧相位上。
 */
export class SwordSpiritGroup {
  private list: SwordSpirit[] = [];
  private readonly scene: Phaser.Scene;
  /** 进化状态：由 summon 的 maxCount / evolved 参数下发，竞技场不传 → 保持未进化 */
  private evolved = false;
  private maxCount: number = SWORD_SPIRIT.maxCount;
  /** 本轮施法希望维持的数量（献祭只减实际数量，不改它） */
  private desired = 0;
  /** 补回被献祭剑灵时用的施法参数（不需要玩家重新施法） */
  private lastSpawn: {
    damage: number; element: Element; duration: number;
    sourceId: string; sourceName: string;
  } | null = null;
  /** 每只被献祭剑灵的补回倒计时 */
  private respawnTimers: number[] = [];
  /** 献祭内置节奏：与「15 秒补回」同步，避免低血时被连续抽干 */
  private sacrificeCooldown = 0;

  constructor(scene: Phaser.Scene) {
    this.scene = scene;
  }

  /** 按召唤效果维持指定数量（幂等：重复召唤只刷新寿命与数量） */
  summon(
    px: number, py: number,
    count: number, damage: number, element: Element, duration: number,
    maxCount: number = SWORD_SPIRIT.maxCount, evolved = false,
    sourceId = '', sourceName = '',
  ): void {
    this.evolved = evolved;
    this.maxCount = Math.max(1, maxCount);
    this.lastSpawn = { damage, element, duration, sourceId, sourceName };
    const want = Math.max(1, Math.min(this.maxCount, count));
    this.desired = want;
    // 进化献祭中被抽走的槽位在 15 秒内不补 —— 否则「重复施法」会立刻把
    // 刚献祭的剑灵变回来，15 秒代价形同不存在。
    const effective = this.evolved
      ? Math.max(1, want - this.respawnTimers.length)
      : want;
    // 多余的淡出（不直接销毁，避免"凭空消失"）
    while (this.list.length > effective) {
      this.list.pop()!.destroy();
    }
    while (this.list.length < effective) {
      this.list.push(new SwordSpirit(
        this.scene, px, py, damage, element, duration, this.list.length, want,
        sourceId, sourceName,
      ));
    }
    for (const s of this.list) s.refresh(duration);
    // 数量变化后重排相位（总数按 desired 排，献祭期间空出的槽位留白）
    this.list.forEach((s, i) => s.setSlot(i, this.desired));
  }

  /**
   * 进化（剑灵随行）：老雷生命低于 10% 时销毁一只剑灵，回复 20% 最大生命，
   * 被销毁的那只 15 秒后自动补回。
   *
   * 放在宿主而不是场景里：宿主才知道「实际有几只、应有几只、哪些在补回队列里」。
   * 场景只提供血量比例与治疗回调，不碰剑灵内部状态。
   *
   * @returns 本帧是否发生献祭（供场景飘字）
   */
  tickEvolution(
    dt: number, px: number, py: number,
    hpRatio: number, maxHp: number, heal: (amount: number) => void,
  ): boolean {
    if (!this.evolved) return false;

    // 补回：到点就按上次的施法参数重新生成一只，不需要玩家再按一次法术
    for (let i = this.respawnTimers.length - 1; i >= 0; i--) {
      this.respawnTimers[i] -= dt;
      if (this.respawnTimers[i] > 0) continue;
      this.respawnTimers.splice(i, 1);
      if (this.lastSpawn && this.list.length < this.desired) {
        this.list.push(new SwordSpirit(
          this.scene, px, py,
          this.lastSpawn.damage, this.lastSpawn.element, this.lastSpawn.duration,
          this.list.length, this.desired,
          this.lastSpawn.sourceId, this.lastSpawn.sourceName,
        ));
      }
    }

    if (this.sacrificeCooldown > 0) {
      this.sacrificeCooldown -= dt;
      return false;
    }
    if (hpRatio >= EVOLVED.spiritSacrificeHpRatio || this.list.length === 0) return false;

    this.list.pop()!.destroy();
    heal(maxHp * EVOLVED.spiritSacrificeHeal);
    this.respawnTimers.push(EVOLVED.spiritRespawnDelay);
    this.sacrificeCooldown = EVOLVED.spiritRespawnDelay;
    this.list.forEach((s, i) => s.setSlot(i, this.desired));
    return true;
  }

  update(dt: number, px: number, py: number, target: { x: number; y: number } | null): void {
    if (this.list.length === 0) return;
    for (const s of this.list) s.update(dt, px, py, target);
    // 到期的剑灵自行淡出，这里只把它从管理列表里剔除
    for (let i = this.list.length - 1; i >= 0; i--) {
      if (!this.list[i].active) this.list.splice(i, 1);
    }
  }

  /** 场景 shutdown 时调用（幂等） */
  clear(): void {
    for (const s of this.list) s.destroy();
    this.list.length = 0;
    this.respawnTimers.length = 0;
    this.desired = 0;
    this.sacrificeCooldown = 0;
    this.lastSpawn = null;
  }
}
