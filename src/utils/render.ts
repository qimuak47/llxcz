/**
 * 渲染缩放（DPR 超采样）。
 *
 * 问题：Phaser 3.90 没有 `resolution` 配置，`Scale.RESIZE` 会把 canvas 的后备缓冲
 * 直接设成父容器的 **CSS 像素**。在 DPR=2/3 的手机上，这等于用 1/2~1/3 的设备分辨率
 * 渲染，再交给系统合成器放大 —— 全画面（尤其是小字号）都会发虚。
 *
 * 做法：把画布放大 `RENDER_SCALE` 倍，同时让相机的 zoom 反向缩放同样倍数，
 * 于是：
 *   · canvas 后备缓冲 = CSS × S（每 1 个设计像素 = S 个设备像素）
 *   · canvas CSS 尺寸 = CSS（布局观感不变）
 *   · 相机可视世界范围 = (CSS × S) / S = CSS（世界单位仍等于设计像素）
 *
 * 因此**游戏内坐标体系不变**：所有布局常量、字号仍然按设计像素写。
 * 代价是 `scene.scale.width/height` 变成 CSS × S，读视口要改用下面的
 * `viewW()/viewH()`（等价于旧版 `scale.width/height`）。
 *
 * 相机原点选 (0,0)：这样「世界坐标 0,0 = 屏幕左上角」，
 * scrollFactor=0 的 HUD 与 scrollFactor=1 的世界对象映射一致，
 * 不必再为两种对象分别补偿。跟随相机的居中由 `followOffset` 补回来。
 */

/**
 * 超采样倍率：最高 1.5×。
 *
 * 原为 2×（3× 在中端手机上发热与掉帧明显）；小红书小工具的 WebGL 绘制预算要求
 * DPR ≤ min(devicePixelRatio, 1.5)、绘制缓冲 ≤ 约 200 万像素，故压到 1.5。
 * 代价是高 DPR 手机上的小字号略软；收益是填充率与显存占用直接降一档。
 */
export const RENDER_SCALE = Math.min(1.5, Math.max(1, window.devicePixelRatio || 1));

/** 视口宽度（设计像素）。取代旧的 `scene.scale.width` */
export function viewW(scene: Phaser.Scene): number {
  return scene.scale.width / RENDER_SCALE;
}

/** 视口高度（设计像素）。取代旧的 `scene.scale.height` */
export function viewH(scene: Phaser.Scene): number {
  return scene.scale.height / RENDER_SCALE;
}

/**
 * 相机工作模式：
 * - `static`：画面不跟随（菜单、图鉴、HUD、结算……），世界 0,0 就是屏幕左上角；
 * - `follow`：由 `startFollow` 驱动（主线、论星武会），用 followOffset 保持目标居中。
 */
export type CameraMode = 'static' | 'follow';

/**
 * 把一个场景的主相机切到超采样模式。
 * 必须在该场景 `create()` 里**相机配置完成之后**调用（`follow` 模式要在 startFollow 之后）。
 */
export function applyRenderScale(scene: Phaser.Scene, mode: CameraMode = 'static'): void {
  // 桌面（DPR=1）保持 Phaser 默认行为：不碰 origin / zoom / followOffset。
  // 一旦把 origin 改成 (0,0)，跟随的居中语义会跟着变，S=1 下反而会把角色顶到左上角。
  if (RENDER_SCALE === 1) return;

  const cam = scene.cameras.main;
  cam.setOrigin(0, 0);
  cam.setZoom(RENDER_SCALE);

  if (mode === 'static') {
    cam.setScroll(0, 0);
  } else {
    // 原点在左上角后，scroll 就是可视区域左上角（world = scroll + screen/zoom）。
    // 跟随默认令 scroll = target - offset，要让它等于 target - CSS/2 ⇒ offset = CSS/2。
    cam.setFollowOffset(viewW(scene) / 2, viewH(scene) / 2);
  }
}

/** 窗口尺寸变化后重新套用（相机尺寸会被 ScaleManager 重置） */
export function refreshRenderScale(scene: Phaser.Scene, mode: CameraMode = 'static'): void {
  applyRenderScale(scene, mode);
}

/**
 * 立刻把跟随相机对准目标（跳过 startFollow 的初始滑动）。
 *
 * 不调用的话，开局相机会从世界原点滑到玩家身上（lerp 0.1/帧，约 1 秒）。
 * 这期间弹出的坊市/三选一是按「当时的相机中心」摆进世界坐标的，
 * 相机会继续滑 → 弹窗在屏幕上横向漂移。直接对齐可以一并消掉这个老问题。
 */
export function snapFollowCamera(scene: Phaser.Scene, x: number, y: number): void {
  const cam = scene.cameras.main;
  cam.setScroll(x - viewW(scene) / 2, y - viewH(scene) / 2);
}

/**
 * 给跟随相机设置世界边界（替代 `camera.setBounds`）。
 *
 * Phaser 的 clampX/clampY 是按「scroll 是画面中心」推导的（默认 origin 0.5），
 * 我们把原点挪到左上角后，可滚范围会整体偏移 (height - height/S)/2，
 * 表现为相机能滚出边界、角色被顶到画面下缘。这里把边界反向平移同样的量抵消掉。
 */
export function setFollowBounds(scene: Phaser.Scene, x: number, y: number, w: number, h: number): void {
  const cam = scene.cameras.main;
  const offX = (cam.width - cam.width / RENDER_SCALE) / 2;
  const offY = (cam.height - cam.height / RENDER_SCALE) / 2;
  cam.setBounds(x + offX, y + offY, w, h);
}
