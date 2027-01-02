/**
 * 商店 - 普通坊市每 25 秒刷新（消费会延长间隔），持续 1 分钟。
 * 接触后出售 2 个商店池法术 + 1 个普通池法术，用灵钱购买；
 * 购买一次后该坊市消失。
 */
import Phaser from 'phaser';
import { COLORS } from '../utils/colors';
import { ELEMENT_COLORS } from '../systems/ElementSystem';
import type { Upgrade } from '../systems/UpgradeSystem';

import { WORLD_DEPTH } from '../utils/depth';
import { tryConsumeGuideHint } from '../systems/TutorialHints';
import { FONT_SANS } from '../ui/LacquerStyle';

/**
 * 离开坊市后的**再进入冷却**（秒）。
 *
 * 只挡「碰撞触发开面板」，不影响坊市本身的寿命 —— 红坊 30 秒 / 蓝坊 40 秒，
 * 玩家点了「离开」之后它还在原地，两秒后可以走回去再开。
 * 早先的做法是离开即淡出销毁（`life = 0.45`），等于把「这次机会」直接没收；
 * 而门开着的时候玩家常常只是想先清完身边的怪再回来。
 */
export const SHOP_REENTER_CD = 2;

/**
 * 坊市与玩家的碰撞判定半径（像素）。
 * 旧值 24 嫌小（玩家常常擦边走过却不开门），统一放大 30% 到 31；
 * 视觉绘制半径与物理体共用这一个常量，两者不会各自漂移。
 */
export const SHOP_HIT_RADIUS = 31;

/** 普通坊市每次开店的免费刷新次数（跨「离开 → 再进」保留，用完转收费刷新） */
export const SHOP_FREE_REFRESH_MAX = 2;

export class Shop extends Phaser.Physics.Arcade.Sprite {
  public life: number;
  public maxLife: number;
  private gfx: Phaser.GameObjects.Graphics;
  private phase = 0;
  public used = false;
  /** 是否为特殊坊市（红色外观） */
  public isSpecial = false;
  /**
   * 是否为蓝色坊市。
   *
   * 与红色坊市并列的第三种入口：不卖灵宝，只做「熔铸法宝换业 + 业值升阶法术」。
   * 用独立布尔而不是把 `isSpecial` 改成枚举：`isSpecial` 是红坊的语义标签
   * （30 秒 / 红色 / 卖先天灵宝），蓝坊与普通坊市一样「离开不销毁、只挂再进入冷却」，
   * 但寿命是 40 秒，不是普通坊市的 60 秒。混进同一个字段反而会让两边都要判两次。
   */
  public isBlue = false;
  /**
   * 是否正在被打开（面板还挂着）。
   * 红/蓝坊市开门时置位、关面板时清掉：它只防「面板没关就被再弹一次」，
   * **不再表示「一次性」** —— 普通坊市的一次性由 `used`（买走）负责；
   * 红/蓝坊不销毁入口。
   */
  public opened = false;
  /** 再进入冷却（秒）：> 0 时碰撞不会开面板，见 `SHOP_REENTER_CD` */
  public reenterCd = 0;
  /**
   * 本次开店的货架。
   *
   * 普通坊市「离开不销毁、2 秒后可再进」之后，若每次开门都重掷，
   * 「走出去再进来」就等于一次免费刷新（免费刷新次数也会一起回满）。
   * 货架挂在坊市对象上：只有买走（`used`）或寿终（`life`）才随之消失。
   */
  public stock: Upgrade[] | null = null;
  /** 本次开店剩余的免费刷新次数 —— 必须跨「离开 → 再进」保留 */
  public freeRefreshRemaining = SHOP_FREE_REFRESH_MAX;

  /** 首见普通坊市头顶一次性引导小签（批次 G：3.5s 自动消隐、不暂停） */
  private guideTag: Phaser.GameObjects.Container | null = null;
  private guideTagTimer = 0;

  constructor(scene: Phaser.Scene, x: number, y: number, isSpecial = false, isBlue = false) {
    super(scene, x, y, 'proj_body');
    scene.add.existing(this);
    scene.physics.add.existing(this);

    this.isSpecial = isSpecial;
    this.isBlue = isBlue;
    // 红坊 30 秒（一波爆发窗口）；蓝坊 40 秒（每 3 分钟才来一次）；普通坊市 60 秒
    this.life = isSpecial ? 30 : isBlue ? 40 : 60;
    this.maxLife = this.life;

    // 普通坊市首次出现时挂 3.5s 头顶引导小签（localStorage 记录生涯只弹一次）
    if (!isSpecial && !isBlue && tryConsumeGuideHint('shop-first')) {
      const label = scene.add.text(0, 0, '踏入开启坊市 · 灵钱购买', {
        fontFamily: FONT_SANS,
        fontSize: '11px',
        color: '#f3e5bd',
        fontStyle: 'bold',
      }).setOrigin(0.5);
      const pw = Math.ceil(label.width) + 16;
      const ph = 21;
      const g = scene.add.graphics();
      g.fillStyle(0x16120c, 0.88);
      g.fillRoundedRect(-pw / 2, -ph / 2, pw, ph, 5);
      g.fillPath();
      g.lineStyle(1, 0xd8b574, 0.85);
      g.strokeRoundedRect(-pw / 2, -ph / 2, pw, ph, 5);
      g.fillStyle(0x16120c, 0.92);
      g.fillTriangle(-4, ph / 2, 4, ph / 2, 0, ph / 2 + 4);
      this.guideTag = scene.add.container(x, y - SHOP_HIT_RADIUS - 30, [g, label]).setDepth(WORLD_DEPTH.WORLD_TOP);
      this.guideTagTimer = 0;
      this.once('destroy', () => {
        if (this.guideTag && this.guideTag.scene) this.guideTag.destroy();
        this.guideTag = null;
      });
    }

    const body = this.body as Phaser.Physics.Arcade.Body;
    // 碰撞判定半径 24 → 31（+30%）。视觉圈同步放大，避免「看着没碰到却开门」。
    // proj_body 是 1×1 纹理，offset 用 0.5-r 才能让圆心对齐精灵中心（同 Player / SpellProjectile）。
    body.setCircle(
      SHOP_HIT_RADIUS,
      0.5 - SHOP_HIT_RADIUS,
      0.5 - SHOP_HIT_RADIUS,
    );
    body.setImmovable(true);
    body.moves = false;

    this.setDepth(WORLD_DEPTH.STRUCTURE);
    this.gfx = scene.add.graphics();
    this.gfx.setDepth(WORLD_DEPTH.STRUCTURE);
  }

  update(dt: number): void {
    this.life -= dt;
    this.phase += dt * 2;
    if (this.reenterCd > 0) this.reenterCd = Math.max(0, this.reenterCd - dt);
    if (this.life <= 0 || this.used) {
      this.destroy();
      return;
    }
    this.draw();

    if (this.guideTag && this.guideTag.scene) {
      this.guideTagTimer += dt;
      const dur = 3.5;
      if (this.guideTagTimer >= dur) {
        this.guideTag.destroy();
        this.guideTag = null;
      } else {
        const fadeIn = Math.min(1, this.guideTagTimer / 0.2);
        const fadeOut = Math.min(1, (dur - this.guideTagTimer) / 0.6);
        this.guideTag.setPosition(this.x, this.y - SHOP_HIT_RADIUS - 30);
        this.guideTag.setAlpha(Math.min(fadeIn, fadeOut));
      }
    }
  }

  private draw(): void {
    this.gfx.clear();
    const pulse = 1 + Math.sin(this.phase) * 0.1;
    const r = SHOP_HIT_RADIUS * pulse;
    const fadeRatio = this.life < 10 ? this.life / 10 : 1;
    // 特殊坊市用红色、蓝色坊市用深蓝，普通坊市用金色
    const mainColor = this.isBlue
      ? COLORS.SHOP_BLUE
      : this.isSpecial ? COLORS.DANGER : COLORS.TEXT_GOLD;
    const glowColor = mainColor;

    this.gfx.fillStyle(glowColor, 0.2 * fadeRatio);
    this.gfx.fillCircle(this.x, this.y, r + 12);
    this.gfx.fillStyle(glowColor, 0.4 * fadeRatio);
    this.gfx.fillCircle(this.x, this.y, r + 6);

    this.gfx.fillStyle(0x6d4c41, 0.9 * fadeRatio);
    this.gfx.fillRect(this.x - 18, this.y - 4, 36, 20);
    this.gfx.fillStyle(mainColor, 0.95 * fadeRatio);
    this.gfx.fillTriangle(
      this.x, this.y - r - 4,
      this.x - 22, this.y - 4,
      this.x + 22, this.y - 4,
    );
    this.gfx.fillStyle(this.isBlue ? COLORS.SHOP_BLUE : 0xe53935, fadeRatio);
    this.gfx.fillRect(this.x - 1, this.y - r - 14, 2, 12);
    this.gfx.fillTriangle(
      this.x + 1, this.y - r - 14,
      this.x + 8, this.y - r - 11,
      this.x + 1, this.y - r - 8,
    );

    // 五行符号（中央旋转的彩色圆点）
    const elems: number[] = [
      ELEMENT_COLORS.metal, ELEMENT_COLORS.wood, ELEMENT_COLORS.water,
      ELEMENT_COLORS.fire, ELEMENT_COLORS.earth,
    ];
    for (let i = 0; i < 5; i++) {
      const a = this.phase + (i / 5) * Math.PI * 2;
      const px = this.x + Math.cos(a) * 10;
      const py = this.y + 6 + Math.sin(a) * 4;
      this.gfx.fillStyle(elems[i], fadeRatio);
      this.gfx.fillCircle(px, py, 3);
    }

    // "商"字
    // 用文字对象更清晰，这里用图形近似
    this.gfx.fillStyle(COLORS.WHITE, fadeRatio);
    this.gfx.fillRect(this.x - 4, this.y + 2, 8, 2);
    this.gfx.fillRect(this.x - 4, this.y + 6, 8, 2);

    // 剩余时间提示（最后10秒）
    if (this.life < 10) {
      // 闪烁警示
      if (Math.floor(this.life * 4) % 2 === 0) {
        this.gfx.lineStyle(3, COLORS.DANGER, 1);
        this.gfx.strokeCircle(this.x, this.y, r + 16);
      }
    }
  }

  destroy(fromScene?: boolean): void {
    this.gfx.destroy();
    super.destroy(fromScene);
  }
}
