/**
 * EventBanner —— 重大事件横幅。
 *
 * 背景：末法时代 / 最终决战 / 天劫馈赠 / 神之手降临四处公告此前各自写
 * 「裸 Text + stroke + yoyo 淡入」，两端再挂 ⚡ 字符；菜单与面板精修到
 * 「投影 → 主体 → 高光 → 描边 → 四角饰线」后，这四处成了最明显的世代断裂。
 *
 * 本组件把横幅收口成一处：骑缝匾额 + 两侧渐隐光带 + 一道横扫亮光 +
 * 元素色角饰；自动销毁且幂等重入（新的公告会顶掉上一条，不会叠字）。
 *
 * 性能：底板走 `bakeArt` 全局烘焙，运行时只有 Container 的 tween，
 * 不逐帧重绘 Graphics。
 */
import Phaser from 'phaser';
import { bakeArt } from '../utils/artCache';
import { COLORS } from '../utils/colors';
import { UI_DEPTH } from '../utils/depth';
import { viewW, viewH } from '../utils/render';

export interface EventBannerOptions {
  /** 主标题（去掉调用方原先自带的 ⚡ 字符） */
  title: string;
  /** 副标题，留空则不占位 */
  subtitle?: string;
  /** 主题色：光带 / 描边 / 角饰 */
  color?: number;
  /** 停留毫秒数（不含淡入淡出），默认 2000 */
  hold?: number;
  /** 垂直中心相对屏幕中心的上移量，默认 80 */
  yOffset?: number;
}

const BANNER_W = 620;
const BANNER_H = 92;

/** 烘焙横幅底板：深色玻璃 + 双描边 + 角饰 + 两侧渐隐光带 */
function bannerTexture(scene: Phaser.Scene, color: number): string {
  const key = `ui/event-banner/${color.toString(16)}`;
  return bakeArt(scene, key, 256, (g, cx, cy) => {
    // 按 256 画布绘制，运行时按 BANNER_W/256 缩放；此处用相对坐标
    const w = 250;
    const h = BANNER_H * (256 / BANNER_W);
    const hw = w / 2;
    const hh = h / 2;
    // 外辉光
    g.fillStyle(color, 0.09);
    g.fillRoundedRect(cx - hw - 3, cy - hh - 3, w + 6, h + 6, 10);
    // 投影 + 主体（上亮下暗）
    g.fillStyle(COLORS.BLACK, 0.55);
    g.fillRoundedRect(cx - hw + 2, cy - hh + 5, w, h, 8);
    g.fillGradientStyle(0x1b2740, 0x1b2740, 0x080d16, 0x080d16, 0.97, 0.97, 0.97, 0.97);
    g.fillRoundedRect(cx - hw, cy - hh, w, h, 8);
    g.fillStyle(COLORS.WHITE, 0.05);
    g.fillRoundedRect(cx - hw, cy - hh, w, h * 0.45, 8);
    // 两侧光带：7 层递减方块模拟渐隐（Graphics 无真渐变）
    for (let i = 0; i < 7; i++) {
      const t = i / 7;
      const a = 0.30 * (1 - t);
      const bw = 3;
      g.fillStyle(color, a);
      g.fillRect(cx - hw + 10 + i * bw, cy - hh + 7, bw, h - 14);
      g.fillRect(cx + hw - 10 - (i + 1) * bw, cy - hh + 7, bw, h - 14);
    }
    // 内描边 + 主描边
    g.lineStyle(1, COLORS.WHITE, 0.09);
    g.strokeRoundedRect(cx - hw + 2, cy - hh + 2, w - 4, h - 4, 7);
    g.lineStyle(2, color, 0.85);
    g.strokeRoundedRect(cx - hw, cy - hh, w, h, 8);
    // 四角饰线
    const cl = 11;
    g.lineStyle(2, color, 0.9);
    for (const sx of [-1, 1]) {
      for (const sy of [-1, 1]) {
        const px = cx + sx * hw;
        const py = cy + sy * hh;
        g.beginPath();
        g.moveTo(px, py + cl * sy);
        g.lineTo(px, py);
        g.lineTo(px + cl * sx, py);
        g.strokePath();
      }
    }
  });
}

/** 雷纹小图标（替代 ⚡ 字符），与横幅共用烘焙缓存 */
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

/** 显示一条横幅；同一 scene 同时只保留一条，新公告会替换旧公告 */
export function showEventBanner(scene: Phaser.Scene, opts: EventBannerOptions): void {
  const color = opts.color ?? COLORS.DANGER;
  const W = viewW(scene);
  const H = viewH(scene);
  // 窄屏收窄，避免两侧切边
  const w = Math.min(BANNER_W, W - 32);
  const scale = w / BANNER_W;
  // 相机居中：Game 的相机跟随玩家，世界坐标原点在屏幕左上（见 utils/render.ts），
  // 因此屏幕中心的世界坐标 = scrollX/Y + 视口一半。旧版直接取 W/2、H/2，
  // 玩家一走横幅就飘到屏幕角落。
  const cam = scene.cameras.main;
  const cx = cam.scrollX + W / 2;
  const cy = cam.scrollY + H / 2 - (opts.yOffset ?? 80);

  // 顶掉上一条：带 tag 查找，避免误伤同一深度的其它公告对象
  scene.children.list
    .filter((o) => o.getData?.('eventBanner') === true)
    .forEach((o) => o.destroy());

  const root = scene.add.container(cx, cy)
    .setDepth(UI_DEPTH.ANNOUNCE)
    .setAlpha(0)
    .setScale(scale * 0.94, scale * 0.94);
  root.setData('eventBanner', true);

  const board = scene.add.image(0, 0, bannerTexture(scene, color))
    .setDisplaySize(w, BANNER_H * scale);
  root.add(board);

  const bolt = scene.add.image(-w / 2 + 34 * scale, 0, boltTexture(scene, color))
    .setDisplaySize(22 * scale, 22 * scale);
  const boltR = scene.add.image(w / 2 - 34 * scale, 0, boltTexture(scene, color))
    .setDisplaySize(22 * scale, 22 * scale).setFlipX(true);
  root.add([bolt, boltR]);

  const title = scene.add.text(0, opts.subtitle ? -10 : 0, opts.title, {
    fontFamily: 'Microsoft YaHei, sans-serif',
    fontSize: `${Math.round(30 * scale)}px`,
    color: '#' + color.toString(16).padStart(6, '0'),
    fontStyle: 'bold',
    stroke: '#000000',
    strokeThickness: 5,
  }).setOrigin(0.5);
  root.add(title);

  if (opts.subtitle) {
    root.add(scene.add.text(0, 20, opts.subtitle, {
      fontFamily: 'Microsoft YaHei, sans-serif',
      fontSize: `${Math.round(14 * scale)}px`,
      color: '#d7c9a8',
      stroke: '#000000',
      strokeThickness: 3,
    }).setOrigin(0.5));
  }

  // 横扫亮光：一次性 tween，从左扫到右后销毁
  const sweep = scene.add.rectangle(-w / 2, 0, 42, BANNER_H * scale - 10, COLORS.WHITE, 0.28)
    .setBlendMode(Phaser.BlendModes.ADD);
  root.add(sweep);
  scene.tweens.add({
    targets: sweep,
    x: w / 2,
    duration: 560,
    ease: 'Sine.easeInOut',
    onComplete: () => sweep.destroy(),
  });

  const hold = opts.hold ?? 2000;
  scene.tweens.add({
    targets: root,
    alpha: 1,
    scaleX: scale,
    scaleY: scale,
    duration: 320,
    ease: 'Back.easeOut',
  });
  scene.tweens.add({
    targets: root,
    alpha: 0,
    y: cy - 18,
    delay: 320 + hold,
    duration: 380,
    ease: 'Sine.easeIn',
    onComplete: () => root.destroy(),
  });
}
