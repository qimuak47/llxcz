/**
 * 商店 - 每20秒随机地点刷新，持续1分钟
 * 接触后出售三选一五行法术，用击杀数购买
 * 购买一次后商店消失
 */
import Phaser from 'phaser';
import { COLORS } from '../utils/colors';
import { ELEMENT_COLORS } from '../systems/ElementSystem';

import { WORLD_DEPTH } from '../utils/depth';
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
   * （一次性 / 30 秒 / 红色），蓝坊在时长与生命周期上跟普通坊市一致，
   * 只在颜色与打开的面板不同 —— 混进同一个字段反而会让两边都要判两次。
   */
  public isBlue = false;
  /**
   * 是否已经被打开过。
   * 红色坊市是一次性的：开门即置位，避免玩家离开后原地站 2 秒冷却结束又被同一个坊市弹一次
   * （表现上就是"离开后坊市 UI 又冒出来"）。
   */
  public opened = false;

  constructor(scene: Phaser.Scene, x: number, y: number, isSpecial = false, isBlue = false) {
    super(scene, x, y, 'proj_body');
    scene.add.existing(this);
    scene.physics.add.existing(this);

    this.isSpecial = isSpecial;
    this.isBlue = isBlue;
    // 红坊 30 秒（一波爆发窗口）；蓝坊 60 秒（每 3 分钟才来一次，太短会白跑）
    this.life = isSpecial ? 30 : 60;
    this.maxLife = this.life;

    const body = this.body as Phaser.Physics.Arcade.Body;
    body.setCircle(24, 0, 0);
    body.setImmovable(true);
    body.moves = false;

    this.setDepth(WORLD_DEPTH.STRUCTURE);
    this.gfx = scene.add.graphics();
    this.gfx.setDepth(WORLD_DEPTH.STRUCTURE);
  }

  update(dt: number): void {
    this.life -= dt;
    this.phase += dt * 2;
    if (this.life <= 0 || this.used) {
      this.destroy();
      return;
    }
    this.draw();
  }

  private draw(): void {
    this.gfx.clear();
    const pulse = 1 + Math.sin(this.phase) * 0.1;
    const r = 24 * pulse;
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
