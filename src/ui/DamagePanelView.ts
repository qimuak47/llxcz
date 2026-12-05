/**
 * 伤害统计面板的「总览 ↔ 明细」控制器。
 *
 * 局内二级菜单与战后明细面板共用：两处的内容、配色、切页与滚动完全一致，
 * 各写一份必然分叉（这也是 `DamageBreakdown` 被抽出来的同一个理由）。
 *
 * 职责边界：
 * - 只管「画内容」与「切页 / 滚动」；
 * - **不创建、不关闭 `PanelFrame`** —— 暂停哪个场景、什么时候销毁框体，由宿主决定；
 * - 宿主关闭面板时必须调用 `dispose()`：遮罩、遮罩形状与场景级输入监听都不在
 *   `frame.content` 里，`content.removeAll(true)` 不会替宿主清理它们。
 */
import Phaser from 'phaser';
import { COLORS } from '../utils/colors';
import { PanelFrame } from './PanelFrame';
import {
  drawDamageBreakdown, drawDamageDetailList, layoutDamageDetail,
  DamagePanelLayout, DamageDetailLayout, DamageTargetFilter, ROWS,
} from './DamageBreakdown';
import { DamageSnapshot, DamageSource, DAMAGE_SOURCE_LABELS } from '../systems/DamageStats';

export class DamagePanelView {
  private drill: DamageSource | null = null;
  /** 总览目标筛选；进入明细后仍固定展示全部目标，返回时保留选择。 */
  private targetFilter: DamageTargetFilter = 'all';
  /** 明细页顶部块（不滚动、不进遮罩） */
  private header: Phaser.GameObjects.Container | null = null;
  /** 明细页列表块（平移 y 实现滚动，挂几何遮罩） */
  private list: Phaser.GameObjects.Container | null = null;
  private listBaseY = 0;
  private scroll = 0;
  private scrollMax = 0;
  /** 列表可视区（屏幕坐标），拖拽判定与遮罩共用 */
  private rect = { x: 0, y: 0, w: 0, h: 0 };
  private mask: Phaser.Display.Masks.GeometryMask | null = null;
  private maskShape: Phaser.GameObjects.Graphics | null = null;
  private scrollBar: Phaser.GameObjects.Graphics | null = null;
  private dragY = 0;
  private dragScroll = 0;
  private dragging = false;
  private bound = false;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly frame: PanelFrame,
    private readonly snap: DamageSnapshot,
    private readonly layout: DamagePanelLayout,
  ) {}

  /** 当前明细页对应的类别；`null` = 总览 */
  get current(): DamageSource | null {
    return this.drill;
  }

  /** 首次绘制 / 刷新（按当前 `drill` 状态决定画哪一页） */
  render(): void {
    this.closeDetail();
    this.frame.content.removeAll(true);
    if (this.drill) this.renderDetail(this.drill);
    else drawDamageBreakdown(
      this.scene, this.frame, this.snap, this.layout,
      s => this.drillInto(s), this.targetFilter,
      filter => {
        if (this.targetFilter === filter) return;
        this.targetFilter = filter;
        this.render();
      },
    );
  }

  drillInto(source: DamageSource): void {
    if (this.drill === source) return;
    this.drill = source;
    this.render();
  }

  back(): void {
    if (!this.drill) return;
    this.drill = null;
    this.render();
  }

  /** 宿主关闭面板时调用：解绑监听、销毁遮罩，避免下一局点击异常 */
  dispose(): void {
    this.unbindInput();
    this.dragging = false;
    this.scroll = 0;
    this.scrollMax = 0;
    this.mask?.destroy();
    this.mask = null;
    this.maskShape?.destroy();
    this.maskShape = null;
    this.header = null;
    this.list = null;
    this.scrollBar = null;
    this.drill = null;
    this.rect = { x: 0, y: 0, w: 0, h: 0 };
  }

  // ===== 绘制 =====

  private renderDetail(source: DamageSource): void {
    const row = ROWS.find(r => r.key === source);
    if (!row) return;
    const detail = layoutDamageDetail(this.layout);
    const header = this.scene.add.container(0, 0);
    const listY = -this.frame.halfH + detail.listTop;
    const list = this.scene.add.container(0, listY);
    this.frame.add(header);
    this.frame.add(list);

    this.header = header;
    this.list = list;
    this.listBaseY = listY;
    this.scroll = 0;

    const meta = drawDamageDetailList(
      this.scene, header, list, this.snap, source,
      { color: row.color, label: DAMAGE_SOURCE_LABELS[source] },
      this.frame.width, this.layout, detail,
      () => this.back(),
    );

    this.scrollMax = Math.max(0, meta.contentH - meta.viewportH);
    if (this.scrollMax <= 0) return;

    // 遮罩用世界坐标：`content` 是面板局部坐标，直接填局部值会偏出屏幕
    const mx = this.frame.root.x - this.frame.halfW + 12;
    const my = this.frame.root.y - this.frame.halfH + detail.listTop;
    const mw = this.frame.width - 24;
    const mh = detail.viewportH;
    const shape = this.scene.make.graphics({ x: 0, y: 0 }, false);
    shape.fillStyle(0xffffff);
    shape.fillRect(mx, my, mw, mh);
    const mask = shape.createGeometryMask();
    list.setMask(mask);
    this.maskShape = shape;
    this.mask = mask;
    this.rect = { x: mx, y: my, w: mw, h: mh };
    this.bindInput();
    this.paintScrollBar(detail);
  }

  private paintScrollBar(detail: DamageDetailLayout): void {
    if (!this.scrollBar) {
      this.scrollBar = this.scene.add.graphics();
      this.frame.add(this.scrollBar);
    }
    const g = this.scrollBar;
    g.clear();
    if (this.scrollMax <= 0) return;
    const trackX = this.frame.halfW - 14;
    const trackY = -this.frame.halfH + detail.listTop;
    const trackH = detail.viewportH;
    g.fillStyle(COLORS.BLACK, 0.35);
    g.fillRoundedRect(trackX, trackY, 3, trackH, 1.5);
    const viewRatio = detail.viewportH / (detail.viewportH + this.scrollMax);
    const thumbH = Math.max(18, trackH * viewRatio);
    const offset = (trackH - thumbH) * (this.scroll / this.scrollMax);
    g.fillStyle(COLORS.WHITE, 0.35);
    g.fillRoundedRect(trackX, trackY + offset, 3, thumbH, 1.5);
  }

  // ===== 滚动 =====

  private setScroll(next: number): void {
    const clamped = Phaser.Math.Clamp(next, 0, this.scrollMax);
    if (clamped === this.scroll) return;
    this.scroll = clamped;
    if (this.list) this.list.y = this.listBaseY - clamped;
    this.paintScrollBar(layoutDamageDetail(this.layout));
  }

  private bindInput(): void {
    if (this.bound) return;
    this.bound = true;
    this.scene.input.on('wheel', this.onWheel);
    this.scene.input.on('pointerdown', this.onDown);
    this.scene.input.on('pointermove', this.onMove);
    this.scene.input.on('pointerup', this.onUp);
  }

  private unbindInput(): void {
    if (!this.bound) return;
    this.bound = false;
    this.scene.input.off('wheel', this.onWheel);
    this.scene.input.off('pointerdown', this.onDown);
    this.scene.input.off('pointermove', this.onMove);
    this.scene.input.off('pointerup', this.onUp);
  }

  private onWheel = (
    _p: Phaser.Input.Pointer, _o: unknown, _dx: number, dy: number,
  ): void => {
    if (this.scrollMax <= 0) return;
    this.setScroll(this.scroll + (dy > 0 ? 30 : -30));
  };

  private onDown = (p: Phaser.Input.Pointer): void => {
    if (this.scrollMax <= 0) return;
    // 用**世界坐标**，不要用 `p.x / p.y`：后者是画布缓冲像素，
    // DPR ≥ 2 的手机上等于「设计像素 × RENDER_SCALE」（相机的 zoom 是同一倍率），
    // 而 `rect` 是设计像素 —— 直接比较会整块落在列表外，移动端因此完全拖不动。
    // `worldX/worldY` 已经过相机矩阵反算（静态相机下 = 设计像素，与 rect 同尺度）。
    const px = p.worldX;
    const py = p.worldY;
    const r = this.rect;
    // 面板内其它区域（返回按钮、关闭按钮）的点击不进入拖拽
    if (px < r.x || px > r.x + r.w || py < r.y || py > r.y + r.h) return;
    this.dragging = true;
    this.dragY = py;
    this.dragScroll = this.scroll;
  };

  private onMove = (p: Phaser.Input.Pointer): void => {
    if (!this.dragging) return;
    this.setScroll(this.dragScroll + (this.dragY - p.worldY));
  };

  private onUp = (): void => {
    this.dragging = false;
  };

  /** 清滚动状态与遮罩（切页/关闭都走这里，幂等） */
  private closeDetail(): void {
    this.unbindInput();
    this.dragging = false;
    this.scroll = 0;
    this.scrollMax = 0;
    this.mask?.destroy();
    this.mask = null;
    this.maskShape?.destroy();
    this.maskShape = null;
    this.header = null;
    this.list = null;
    this.scrollBar = null;
    this.rect = { x: 0, y: 0, w: 0, h: 0 };
  }
}
