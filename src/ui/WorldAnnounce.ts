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
import { UI_DEPTH } from '../utils/depth';
import { getSafeViewport } from '../utils/safeArea';
import { FONT_SANS, FONT_SERIF } from './LacquerStyle';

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

/* ============================================================================
 * 世界文字播报统一队列（批次 E，修复「不传 channel 的两行字互不顶替叠同坐标」）
 *
 * - 同屏最多 2 组；超出时最老的一组立即让位销毁（严格保证任何时刻可见组数 ≤ 2）；
 * - 行距固定 26px（单行组占位 26，双行组占位 52），组间距 10px，自上而下竖排堆叠；
 * - 单层容器结构（与 EventBanner 一致，避免嵌套容器矩阵错位）：alpha 补间作用于 root，位置只瞬时 setPosition；
 * - 登记进 trackWorldAnnounce 时不传 channel，由 pauseForOverlay 的 clearWorldAnnounces 统一回收。
 * ==========================================================================*/

export interface WorldNoticeOptions {
  title: string;
  subtitle?: string;
  /** 主标题颜色（CSS 色值），默认暖金 */
  color?: string;
  /** 主标题字号，默认 20 */
  fontSize?: number;
  /** 停留毫秒数（不含淡入淡出），默认 1400 */
  hold?: number;
}

interface WorldNoticeItem {
  root: Phaser.GameObjects.Container;
  inner: Phaser.GameObjects.Container;
  height: number;
  title: string;
}

const MAX_WORLD_NOTICES = 2;
const NOTICE_LINE_PITCH = 26;
const NOTICE_GROUP_GAP = 10;
const noticeQueues = new WeakMap<Phaser.Scene, WorldNoticeItem[]>();

function relayoutNoticeQueue(scene: Phaser.Scene, items: WorldNoticeItem[]): void {
  const view = getSafeViewport(scene.scale);
  const x = view.x + view.width / 2;
  let cursorTop = view.y + view.height * 0.3;
  for (const item of items) {
    const targetY = cursorTop + item.height / 2;
    cursorTop += item.height + NOTICE_GROUP_GAP;
    // 槽位瞬时落位、不做 y 滑动补间：否则旧组滑向新槽时新组已落在目标槽，两组会在途中短暂穿插重叠
    if (item.root.scene) item.root.setPosition(x, targetY);
  }
}

/** 显示一条世界文字播报（单行或标题+副标题一组），进入统一的两槽队列 */
export function showWorldNotice(scene: Phaser.Scene, opts: WorldNoticeOptions): void {
  if (!scene?.sys || scene.sys.settings.status === Phaser.Scenes.SHUTDOWN) return;
  let items = noticeQueues.get(scene);
  if (!items) {
    items = [];
    noticeQueues.set(scene, items);
  }

  // 同主标题在播时直接顶掉旧实例，避免连续刷同名提示挤占两槽
  for (const old of [...items]) {
    if (old.title === opts.title) old.root.destroy();
  }

  const view = getSafeViewport(scene.scale);
  const fontSize = opts.fontSize ?? 20;
  const titleColor = opts.color ?? '#f3d28a';
  const hasSub = !!opts.subtitle;

  const maxLineW = view.width - 28;
  const root = scene.add.container(view.x + view.width / 2, view.y + view.height * 0.3)
    .setDepth(UI_DEPTH.ANNOUNCE)
    .setScrollFactor(0)
    .setAlpha(0);
  root.setData('worldNotice', true);
  root.setData('worldNoticeTitle', opts.title);

  const title = scene.add.text(0, hasSub ? -NOTICE_LINE_PITCH / 2 : 0, opts.title, {
    fontFamily: FONT_SERIF,
    fontSize: `${fontSize}px`,
    color: titleColor,
    fontStyle: 'bold',
    stroke: '#12100d',
    strokeThickness: 3,
  }).setOrigin(0.5).setScrollFactor(0);
  if (title.width > maxLineW) title.setFontSize(Math.max(12, Math.floor(fontSize * (maxLineW / title.width))));
  root.add(title);
  if (hasSub) {
    const sub = scene.add.text(0, NOTICE_LINE_PITCH / 2, opts.subtitle!, {
      fontFamily: FONT_SANS,
      fontSize: '13px',
      color: '#e6dcc4',
      stroke: '#12100d',
      strokeThickness: 2,
    }).setOrigin(0.5).setScrollFactor(0);
    if (sub.width > maxLineW) sub.setFontSize(Math.max(11, Math.floor(13 * (maxLineW / sub.width))));
    root.add(sub);
  }

  const height = hasSub ? NOTICE_LINE_PITCH * 2 : NOTICE_LINE_PITCH;
  const item: WorldNoticeItem = { root, inner: root, height, title: opts.title };
  items.push(item);

  root.once('destroy', () => {
    scene.tweens?.killTweensOf(root);
    const list = noticeQueues.get(scene);
    if (!list) return;
    const idx = list.indexOf(item);
    if (idx >= 0) list.splice(idx, 1);
    if (scene.sys && scene.sys.settings.status !== Phaser.Scenes.DESTROYED) {
      relayoutNoticeQueue(scene, list);
    }
  });

  trackWorldAnnounce(scene, root);
  // 超上限最老组立即让位（保证同屏严格 ≤ MAX_WORLD_NOTICES）
  while (items.length > MAX_WORLD_NOTICES) {
    const oldest = items[0];
    if (!oldest) break;
    oldest.root.destroy();
  }

  relayoutNoticeQueue(scene, items);

  scene.tweens.add({ targets: root, alpha: 1, duration: 200, ease: 'Cubic.easeOut' });
  scene.tweens.add({
    targets: root,
    alpha: 0,
    delay: 200 + (opts.hold ?? 1400),
    duration: 240,
    ease: 'Sine.easeIn',
    onComplete: () => { if (root.scene) root.destroy(); },
  });
}
