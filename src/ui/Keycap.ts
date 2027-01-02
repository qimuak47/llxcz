/**
 * 键盘键帽小方牌与数字键选牌绑定（三选一 / 天意馈赠 / 坊市共用一份实现）。
 *
 * 纯触屏设备不画键帽（避免占卡面空间），但仍保留 1/2/3 监听以兼容外接键盘的设备。
 */
import Phaser from 'phaser';
import { FONT_SANS } from './LacquerStyle';

/** 非纯触屏设备（桌面鼠标键盘、触屏笔记本）显示键帽提示 */
export function shouldShowKeyboardHints(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  const coarse = window.matchMedia?.('(pointer: coarse)')?.matches ?? false;
  const touchCapable = ('ontouchstart' in window) || (navigator.maxTouchPoints > 0);
  return !(coarse && touchCapable);
}

/**
 * 画一枚立体小键帽（上亮下暗底沿，像实体按键），本地原点居中。
 * @param label 例如 `'1'`、`'SPACE'`
 */
export function createKeycap(
  scene: Phaser.Scene,
  label: string,
  opts: { fontSize?: number; height?: number } = {},
): Phaser.GameObjects.Container {
  const fs = opts.fontSize ?? 11;
  const h = opts.height ?? 20;
  const txt = scene.add.text(0, -0.5, label, {
    fontFamily: FONT_SANS,
    fontSize: `${fs}px`,
    fontStyle: 'bold',
    color: '#f0e2be',
  }).setOrigin(0.5);
  const w = Math.max(h, Math.ceil(txt.width) + 11);
  const hw = w / 2;
  const hh = h / 2;
  const g = scene.add.graphics();
  // 底部键程阴影边
  g.fillStyle(0x070605, 0.95);
  g.fillRoundedRect(-hw, -hh + 1.5, w, h, 3);
  // 键帽体
  g.fillStyle(0x242320, 0.96);
  g.fillRoundedRect(-hw, -hh, w, h - 1.5, 3);
  g.lineStyle(1, 0xc9a86a, 0.8);
  g.strokeRoundedRect(-hw + 0.5, -hh + 0.5, w - 1, h - 2, 3);
  return scene.add.container(0, 0, [g, txt]);
}

function keyIndexFromEvent(ev: KeyboardEvent): number {
  const c = ev.code || '';
  if (c === 'Digit1' || c === 'Numpad1') return 0;
  if (c === 'Digit2' || c === 'Numpad2') return 1;
  if (c === 'Digit3' || c === 'Numpad3') return 2;
  const k = ev.key || '';
  if (k === '1') return 0;
  if (k === '2') return 1;
  if (k === '3') return 2;
  return -1;
}

/**
 * 把数字键 1/2/3 选牌绑定到某个弹层容器的生命周期上（弹层销毁或场景 shutdown 即解绑）。
 *
 * 复用卡片自身的 `pointerdown` 业务链路：扣费、防连点、确认扫光等规则不另写一份。
 * 任意一张卡正处于确认动效（`confirming`）期间忽略后续按键，防止 190ms 内连选两张。
 */
export function bindNumberKeysForOverlay(
  scene: Phaser.Scene,
  overlay: Phaser.GameObjects.Container,
  getCards: () => Array<Phaser.GameObjects.Container | undefined>,
): void {
  const kb = scene.input?.keyboard;
  if (!kb) return;
  let disposed = false;
  const onKey = (ev: KeyboardEvent): void => {
    if (disposed || !overlay.active) return;
    const idx = keyIndexFromEvent(ev);
    if (idx < 0) return;
    const cards = getCards();
    if (cards.some((c) => c && c.active && c.getData('confirming'))) return;
    const target = cards[idx];
    if (!target || !target.active) return;
    target.emit('pointerdown');
  };
  const cleanup = (): void => {
    if (disposed) return;
    disposed = true;
    kb.off('keydown', onKey);
    scene.events.off('shutdown', cleanup);
  };
  kb.on('keydown', onKey);
  overlay.once('destroy', cleanup);
  scene.events.once('shutdown', cleanup);
}
