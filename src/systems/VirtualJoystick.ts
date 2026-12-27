import { RENDER_SCALE } from '../utils/render';
/**
 * 虚拟摇杆 - 移动端触屏控制
 * 桌面端自动隐藏，移动端左下角出现
 * 也支持键盘 WASD/方向键（桌面端主要输入方式）
 */
import Phaser from 'phaser';
import { getSafeViewport } from '../utils/safeArea';
import { uiScale } from '../utils/responsive';

import { COLORS } from '../utils/colors';
import { UI_DEPTH } from '../utils/depth';
export class VirtualJoystick {
  private scene: Phaser.Scene;
  private container: Phaser.GameObjects.Container;
  private base: Phaser.GameObjects.Arc;
  private stick: Phaser.GameObjects.Arc;
  private touchId: number | null = null;
  private centerX = 0;
  private centerY = 0;
  private active = false;
  private visible = false;
  private suspended = false;

  /** 摇杆输出向量（归一化方向 × 强度 0~1） */
  public vx = 0;
  public vy = 0;

  /** 基准尺寸（按 960×540 横屏基准设计），实际使用时会按视口缩放 */
  private readonly BASE_RADIUS = 60;
  private readonly BASE_BASE_R = 70;
  private readonly BASE_STICK_R = 32;

  /** 实际尺寸（构造函数中依据视口计算） */
  private RADIUS: number;
  private BASE_R: number;
  private STICK_R: number;

  constructor(scene: Phaser.Scene) {
    this.scene = scene;
    // 按视口短边缩放：横屏（短边小）时摇杆整体缩小，避免占满屏幕
    const view = getSafeViewport(scene.scale);
    const k = uiScale(view.width, view.height, 0.62, 1.0);
    this.RADIUS = this.BASE_RADIUS * k;
    this.BASE_R = this.BASE_BASE_R * k;
    this.STICK_R = this.BASE_STICK_R * k;

    // 摇杆默认位置：左下角（屏幕坐标，避开底部横条安全区）
    this.centerX = view.x + 130 * k;
    this.centerY = view.y + view.height - 130 * k;

    // 墨金配色：去原青色摇杆头（原全屏饱和度最高的青色块在宣纸暗纱上极抢戏）
    this.base = scene.add.circle(this.centerX, this.centerY, this.BASE_R, 0x1a1712, 0.26)
      .setStrokeStyle(2, 0xc9a85c, 0.45);
    this.stick = scene.add.circle(this.centerX, this.centerY, this.STICK_R, 0xd8b26a, 0.45)
      .setStrokeStyle(2, 0xf0d08a, 0.75);

    this.container = scene.add.container(0, 0, [this.base, this.stick]);
    this.container.setDepth(UI_DEPTH.INPUT);
    // 关键：摇杆固定在屏幕上，不跟随相机滚动
    this.container.setScrollFactor(0);
    this.base.setScrollFactor(0);
    this.stick.setScrollFactor(0);
    this.container.setVisible(false);

    this.bindEvents();
    this.checkTouchDevice();
  }

  /**
   * 视口变化（横竖屏切换、窗口缩放）时重新计算尺寸与默认位置。
   * 注意：仅在未按下（未激活）时重置中心点，避免打断正在进行的拖拽。
   */
  public relayout(): void {
    // 场景已关闭时图形已被销毁（GameObject.destroy 会把 scene 置为 undefined，
    // Arc 的 geom 随之变 null），此时直接跳过。否则在窗口变化事件里操作已销毁对象
    // 会抛 "Cannot set properties of null"，而该异常会中断同一事件中其它监听器的执行。
    if (!this.base.scene || !this.stick.scene) return;
    const view = getSafeViewport(this.scene.scale);
    const k = uiScale(view.width, view.height, 0.62, 1.0);
    this.RADIUS = this.BASE_RADIUS * k;
    this.BASE_R = this.BASE_BASE_R * k;
    this.STICK_R = this.BASE_STICK_R * k;
    // Graphics 的半径不可直接改，需按新半径重建
    this.base.setRadius(this.BASE_R);
    this.stick.setRadius(this.STICK_R);
    if (!this.active) {
      this.centerX = view.x + 130 * k;
      this.centerY = view.y + view.height - 130 * k;
      this.base.setPosition(this.centerX, this.centerY);
      this.stick.setPosition(this.centerX, this.centerY);
    }
  }

  /** 判断是否触屏设备 */
  private checkTouchDevice(): void {
    const isTouch = ('ontouchstart' in window) || (navigator.maxTouchPoints > 0);
    if (isTouch && !this.suspended) {
      this.visible = true;
      this.container.setVisible(true);
    }
  }

  /**
   * 弹窗 / 暂停期间挂起摇杆：立即清零方向输出、复位摇杆头并隐藏容器。
   * 深度上 INPUT 已低于弹窗 MASK，这里再关掉显示与触控响应，双保险。
   */
  public setSuspended(suspended: boolean): void {
    if (!this.base.scene) return;
    this.suspended = suspended;
    if (suspended) {
      this.touchId = null;
      this.active = false;
      this.vx = 0;
      this.vy = 0;
      this.stick.setPosition(this.centerX, this.centerY);
      this.container.setVisible(false);
    } else {
      this.checkTouchDevice();
    }
  }

  /**
   * 指针 → 设计像素（屏幕坐标）。
   *
   * 摇杆是 `setScrollFactor(0)` 的屏幕固定 UI，坐标空间就是设计像素；
   * 而 `pointer.worldX/worldY` 是**相机世界坐标**（DPR 超采样下 = 相机滚动 + 屏幕坐标 / RENDER_SCALE）。
   * 早先误用 worldX 做「左半屏」判断：世界坐标（此时 ≈1230）必然大于 viewW/2（210），
   * 于是每次触摸都被判定为"右半屏"直接 return，摇杆完全点不亮。
   *
   * `pointer.x/y` 是画布缓冲像素（= 设计像素 × RENDER_SCALE），除回去即可。
   */
  private screenPoint(pointer: Phaser.Input.Pointer): { x: number; y: number } {
    return { x: pointer.x / RENDER_SCALE, y: pointer.y / RENDER_SCALE };
  }

  private bindEvents(): void {
    // 触屏开始：左半屏区域触发摇杆
    this.scene.input.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
      if (this.suspended || !this.visible) return;
      if (this.touchId !== null) return;
      const p = this.screenPoint(pointer);
      // 仅响应左半屏（屏幕坐标，与视口宽度同空间）
      const view = getSafeViewport(this.scene.scale);
      if (p.x > view.x + view.width / 2) return;
      this.touchId = pointer.id;
      this.active = true;
      // 摇杆跟随按下位置
      this.centerX = p.x;
      this.centerY = p.y;
      this.base.setPosition(this.centerX, this.centerY);
      this.stick.setPosition(this.centerX, this.centerY);
    });

    this.scene.input.on('pointermove', (pointer: Phaser.Input.Pointer) => {
      if (this.suspended || !this.active || pointer.id !== this.touchId) return;
      const p = this.screenPoint(pointer);
      const dx = p.x - this.centerX;
      const dy = p.y - this.centerY;
      const dist = Math.sqrt(dx * dx + dy * dy);
      const clampedDist = Math.min(dist, this.RADIUS);
      const angle = Math.atan2(dy, dx);
      const sx = this.centerX + Math.cos(angle) * clampedDist;
      const sy = this.centerY + Math.sin(angle) * clampedDist;
      this.stick.setPosition(sx, sy);
      // 输出向量
      const strength = clampedDist / this.RADIUS;
      this.vx = Math.cos(angle) * strength;
      this.vy = Math.sin(angle) * strength;
    });

    this.scene.input.on('pointerup', (pointer: Phaser.Input.Pointer) => {
      if (pointer.id !== this.touchId) return;
      this.touchId = null;
      this.active = false;
      this.vx = 0;
      this.vy = 0;
      // 回到默认停靠位（与 relayout 同一套安全区/缩放算法，别写死 130）
      const view = getSafeViewport(this.scene.scale);
      const k = uiScale(view.width, view.height, 0.62, 1.0);
      this.centerX = view.x + 130 * k;
      this.centerY = view.y + view.height - 130 * k;
      this.base.setPosition(this.centerX, this.centerY);
      this.stick.setPosition(this.centerX, this.centerY);
    });
  }

  /** 是否启用（触屏设备） */
  isEnabled(): boolean {
    return this.visible && !this.suspended;
  }
}
