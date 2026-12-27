/**
 * 世界播报登记与清理。
 *
 * 背景：世界公告统一在 `UI_DEPTH.ANNOUNCE`（低于弹窗遮罩 MASK=99）。
 * 打开三选一 / 坊市 / 暂停时，未播完的播报会被弹窗遮罩挡住，但补间与引用仍在跑；
 * 且同类文字播报各自 setAlpha(0) 淡入，容易在同坐标叠成两行字。
 *
 * 这里用 WeakMap 按场景登记在播对象：
 * - 传 `channel`（如 `'notice'`）时，同频道新播报顶掉旧播报，杜绝同坐标叠字；
 * - 同一组标题+副标题两行字不传 `channel`，只登记回收、互不顶替；
 * - `clearWorldAnnounces(scene, channel?)` 在 `pauseForOverlay` 统一停补间并销毁。
 */
import Phaser from 'phaser';

const registry = new WeakMap<Phaser.Scene, Set<Phaser.GameObjects.GameObject>>();

export function trackWorldAnnounce<T extends Phaser.GameObjects.GameObject>(
  scene: Phaser.Scene,
  obj: T,
  channel?: string,
): T {
  if (!obj.scene) return obj;
  if (channel) clearWorldAnnounces(scene, channel);

  let set = registry.get(scene);
  if (!set) {
    set = new Set();
    registry.set(scene, set);
  }
  set.add(obj);
  if (typeof obj.setData === 'function') {
    obj.setData('worldAnnounceChannel', channel);
  }
  obj.once('destroy', () => {
    set.delete(obj);
  });
  return obj;
}

export function clearWorldAnnounces(scene: Phaser.Scene, channel?: string): void {
  const set = registry.get(scene);
  if (!set) return;
  for (const obj of [...set]) {
    if (!obj.active) {
      set.delete(obj);
      continue;
    }
    if (channel !== undefined && (obj.getData?.('worldAnnounceChannel') ?? undefined) !== channel) {
      continue;
    }
    scene.tweens?.killTweensOf(obj);
    obj.destroy();
    set.delete(obj);
  }
}
