/**
 * EventBanner —— 重大事件横幅（顶部窄绶带版）。
 *
 * 由原先居中偏上的 620×92 大匾额改为顶部非中心窄绶带：
 * - 放在天劫牌 + Boss/神使血条堆叠之下：读取 UIScene 写入 registry 的动态横幅顶 Y
 *   （`TOP_HUD_BANNER_KEY`，无血条时为 `view.y + 118`，双血条时自动下移到血条框底 +10），远离屏幕中心玩家；
 * - 高 ≤ 52px（逻辑宽 560），主标题用内嵌宋体暖金字，副标题收成同行右侧小字，超宽自动只留主标题；
 * - 同时只保留一条，登记进 WorldAnnounce（频道 `'banner'`），弹窗 `pauseForOverlay` 时统一回收。
 *
 * 实现约束（沿用历史踩坑结论）：
 * 1. 底板渐变走 `bakeCanvasTexture`（`bakeArt` 的 Canvas 路径会丢 WebGL 渐变）；
 * 2. 烘焙画布宽高比 = 逻辑宽高比（560×52），超采样 2×（适配手机 RENDER_SCALE=2）；
 * 3. 子对象按 `scale` 算尺寸，容器 scale 只用于弹出动画（0.96 → 1）；
 * 4. 容器 `scrollFactor(0)` 不会传给子对象，必须对每个子对象单独压平。
 */
import Phaser from 'phaser';
import { bakeArt, bakeCanvasTexture } from '../utils/artCache';
import { cssColor, roundRectPath } from '../utils/canvas';
import { COLORS } from '../utils/colors';
import { UI_DEPTH } from '../utils/depth';
import { viewW } from '../utils/render';
import { getSafeViewport } from '../utils/safeArea';
import { FONT_SANS, FONT_SERIF } from './LacquerStyle';
import { trackWorldAnnounce } from './WorldAnnounce';
import { TOP_HUD_BANNER_KEY, TOP_HUD_BANNER_MIN_TOP } from './TopHudLayout';

export interface EventBannerOptions {
  /** 主标题（去掉调用方原先自带的 ⚡ 字符） */
  title: string;
  /** 副标题（同行右侧小字；宽度不够时自动省略），留空则不显示 */
  subtitle?: string;
  /** 主题色：描边 / 光带 / 角饰 / 雷纹图标 */
  color?: number;
  /** 停留毫秒数（不含淡入淡出），默认 1400 */
  hold?: number;
  /** 相对顶部绶带默认锚点的纵向偏移（向下为正），默认 0 */
  yOffset?: number;
}

const BANNER_W = 560;
const BANNER_H = 52;
const BAKE_SCALE = 2;
const TEX_VERSION = 'top-v1';

/** 烘焙横幅底板：深墨漆底 + 主题色细线框 + 两侧窄光带与角饰 */
function bannerTexture(scene: Phaser.Scene, color: number): string {
  const key = `ui/event-banner/${TEX_VERSION}/${color.toString(16)}`;
  return bakeCanvasTexture(scene, key, BANNER_W * BAKE_SCALE, BANNER_H * BAKE_SCALE, (ctx) => {
    ctx.save();
    ctx.scale(BAKE_SCALE, BAKE_SCALE);

    const x = 6;
    const y = 4;
    const w = BANNER_W - 12;   // 548
    const h = BANNER_H - 12;   // 40（底边 44，+4 投影 = 48 < 52）

    // 外圈极淡主题雾（收敛在 2px 内，不做大霓虹晕）
    ctx.fillStyle = cssColor(color, 0.06);
    roundRectPath(ctx, x - 2, y - 2, w + 4, h + 4, 8);
    ctx.fill();

    // 投影
    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    roundRectPath(ctx, x + 1, y + 4, w, h, 6);
    ctx.fill();

    // 深墨暖灰主体渐变（透明度收敛在 0.86，玩家余光仍能感知边缘动态）
    const grad = ctx.createLinearGradient(0, y, 0, y + h);
    grad.addColorStop(0, cssColor(0x1c1915, 0.86));
    grad.addColorStop(1, cssColor(0x100e0c, 0.88));
    ctx.fillStyle = grad;
    roundRectPath(ctx, x, y, w, h, 6);
    ctx.fill();

    // 两侧短光带（4 道渐隐，只占两端各 22px，不铺整条竖色柱）
    for (let i = 0; i < 4; i++) {
      ctx.fillStyle = cssColor(color, 0.34 * (1 - i / 4));
      ctx.fillRect(x + 8 + i * 4, y + 6, 3, h - 12);
      ctx.fillRect(x + w - 11 - i * 4, y + 6, 3, h - 12);
    }

    // 内金细线 + 主朱砂/主题细线
    ctx.strokeStyle = 'rgba(232,204,138,0.20)';
    ctx.lineWidth = 1;
    roundRectPath(ctx, x + 2, y + 2, w - 4, h - 4, 5);
    ctx.stroke();

    ctx.strokeStyle = cssColor(color, 0.78);
    ctx.lineWidth = 1.4;
    roundRectPath(ctx, x, y, w, h, 6);
    ctx.stroke();

    // 四角短饰线
    const cl = 7;
    ctx.strokeStyle = cssColor(color, 0.9);
    ctx.lineWidth = 1.8;
    for (const sx of [-1, 1]) {
      for (const sy of [-1, 1]) {
        const px = sx < 0 ? x : x + w;
        const py = sy < 0 ? y : y + h;
        ctx.beginPath();
        ctx.moveTo(px, py + cl * sy);
        ctx.lineTo(px, py);
        ctx.lineTo(px + cl * sx, py);
        ctx.stroke();
      }
    }

    ctx.restore();
  });
}

/** 雷纹小图标（纯色多边形，替代 ⚡ 字符） */
function boltTexture(scene: Phaser.Scene, color: number): string {
  const key = `ui/event-bolt/${color.toString(16)}`;
  return bakeArt(scene, key, 32, (g, cx, cy) => {
    g.fillStyle(color, 1);
    g.fillPoints([
      new Phaser.Geom.Point(cx + 5, cy - 13),
      new Phaser.Geom.Point(cx - 7, cy + 1),
      new Phaser.Geom.Point(cx - 1, cy + 1),
      new Phaser.Geom.Point(cx - 4, cy + 13),
      new Phaser.Geom.Point(cx + 8, cy - 2),
      new Phaser.Geom.Point(cx + 1, cy - 2),
    ], true);
  });
}

/** 显示一条横幅；同一 scene 同时只保留一条，新公告顶掉旧公告 */
export function showEventBanner(scene: Phaser.Scene, opts: EventBannerOptions): void {
  const color = opts.color ?? COLORS.DANGER;
  const W = viewW(scene);
  const view = getSafeViewport(scene.scale);

  const w = Math.min(BANNER_W, W - 24);
  const scale = w / BANNER_W;
  const boardH = BANNER_H * scale;

  // 动态栅格锚点：registry 里存的是横幅顶边 Y（UIScene.layoutTargetBars 每次重排都会刷新）；
  // 容器原点在横幅中心，需补 boardH/2（烘焙板体四周另有约 4px 透明边，落位后视觉间距只会更宽）
  const bannerTopY = (scene.game?.registry.get(TOP_HUD_BANNER_KEY) as number | undefined)
    ?? (view.y + TOP_HUD_BANNER_MIN_TOP);
  const baseY = bannerTopY + boardH / 2 + (opts.yOffset ?? 0);

  // 顶掉上一条（兼容无标签旧实例）
  scene.children.list
    .filter((o) => o.getData?.('eventBanner') === true)
    .forEach((o) => o.destroy());

  const root = scene.add.container(W / 2, baseY)
    .setDepth(UI_DEPTH.ANNOUNCE)
    .setAlpha(0)
    .setScale(0.96)
    .setScrollFactor(0);
  root.setData('eventBanner', true);

  const board = scene.add.image(0, 0, bannerTexture(scene, color))
    .setDisplaySize(w, boardH);
  root.add(board);

  const boltSize = 16 * scale;
  const boltX = w / 2 - 24 * scale;
  const bolt = scene.add.image(-boltX, 0, boltTexture(scene, color))
    .setDisplaySize(boltSize, boltSize);
  const boltR = scene.add.image(boltX, 0, boltTexture(scene, color))
    .setDisplaySize(boltSize, boltSize).setFlipX(true);
  root.add([bolt, boltR]);

  // 主副标题成组居中；总宽超出两侧雷纹内净空时省略副标题，保证任何屏宽都不压边
  const titleSize = Math.max(15, Math.round(21 * scale));
  const title = scene.add.text(0, 0, opts.title, {
    fontFamily: FONT_SERIF,
    fontSize: `${titleSize}px`,
    color: '#f3d28a',
    fontStyle: 'bold',
    stroke: '#0d0a07',
    strokeThickness: 3,
  }).setOrigin(0, 0.5);

  const maxGroupW = w - 84 * scale;
  let subtitle: Phaser.GameObjects.Text | null = null;
  let divider: Phaser.GameObjects.Rectangle | null = null;
  let gapTitleSub = 0;
  if (opts.subtitle) {
    const st = scene.add.text(0, 1, opts.subtitle, {
      fontFamily: FONT_SANS,
      fontSize: `${Math.max(11, Math.round(12 * scale))}px`,
      color: '#cbbd9c',
      stroke: '#0d0a07',
      strokeThickness: 2,
    }).setOrigin(0, 0.5);
    const sepW = 12 * scale;
    if (title.width + sepW * 2 + 1 + st.width <= maxGroupW) {
      subtitle = st;
      gapTitleSub = sepW;
      divider = scene.add.rectangle(0, 0, 1, 13 * scale, color, 0.45);
    } else {
      st.destroy();
    }
  }

  const groupW = title.width + (subtitle ? gapTitleSub * 2 + 1 + subtitle.width : 0);
  title.setX(-groupW / 2);
  root.add(title);
  if (subtitle && divider) {
    divider.setX(-groupW / 2 + title.width + gapTitleSub);
    subtitle.setX(-groupW / 2 + title.width + gapTitleSub * 2 + 1);
    root.add([divider, subtitle]);
  }

  // 横扫亮光：一次性 tween，从左扫到右后销毁（只限板内窄条）
  const sweep = scene.add.rectangle(-w / 2 + 6, 0, 30 * scale, boardH - 14, COLORS.WHITE, 0.20)
    .setBlendMode(Phaser.BlendModes.ADD);
  root.add(sweep);

  // 容器 scrollFactor 不传给子对象，逐个压平
  root.list.forEach((c) => (c as Phaser.GameObjects.GameObject & { setScrollFactor?: (v: number) => unknown }).setScrollFactor?.(0));

  trackWorldAnnounce(scene, root, 'banner');

  scene.tweens.add({
    targets: sweep,
    x: w / 2 - 6 - 30 * scale,
    duration: 460,
    ease: 'Sine.easeInOut',
    onComplete: () => { if (sweep.scene) sweep.destroy(); },
  });

  // 存活期间逐帧跟随血条栅格的横幅顶 Y：新血条亮出（在 spawn 之后几十 ms）时横幅自动下移让位。
  // root.y 只由本同步器写，补间只写 alpha / scale（去掉原退出补间的 y 漂移，避免与栅格写同一属性）。
  const syncBannerY = (): void => {
    if (!root.scene) return;
    const topY = (scene.game?.registry.get(TOP_HUD_BANNER_KEY) as number | undefined)
      ?? (view.y + TOP_HUD_BANNER_MIN_TOP);
    const targetCenterY = topY + boardH / 2 + (opts.yOffset ?? 0);
    if (Math.abs(root.y - targetCenterY) > 0.5) root.setY(targetCenterY);
  };
  const cleanup = (): void => {
    scene.events.off('update', syncBannerY);
  };
  scene.events.on('update', syncBannerY);
  root.once('destroy', cleanup);
  scene.events.once(Phaser.Scenes.Events.SHUTDOWN, cleanup);

  const hold = opts.hold ?? 1400;
  scene.tweens.add({
    targets: root,
    alpha: 1,
    scaleX: 1,
    scaleY: 1,
    duration: 220,
    ease: 'Cubic.easeOut',
  });
  scene.tweens.add({
    targets: root,
    alpha: 0,
    delay: 220 + hold,
    duration: 260,
    ease: 'Sine.easeIn',
    onComplete: () => { if (root.scene) root.destroy(); },
  });
}
