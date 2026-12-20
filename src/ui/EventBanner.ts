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
 * ============ 四条实现约束（2026-11-23 修） ============
 *
 * 1. **底板必须走 `bakeCanvasTexture` 而不是 `bakeArt`**。
 *    `bakeArt` 内部是 `Graphics.generateTexture()`，它用 Canvas 路径出图，
 *    而 `fillGradientStyle` 是 WebGL 专属指令 —— Canvas 端**静默丢失**（不报错），
 *    整块主体底色会直接消失，只剩投影与描边。`bakeCanvasTexture` 直接给 2D 上下文，
 *    渐变是真的。
 *
 * 2. **烘焙画布必须就是底板的宽高比（620×92）**。
 *    旧版把 620 宽的内容画进 256×256 的画布，再用 `setDisplaySize(620, 92)`
 *    把整张 256 的高度拉成 92 —— 内容只占画布高度的 1/6，实际渲染成一条 21 px 的细条。
 *
 * 3. **缩放只有一个来源**。子对象已按 `scale` 算好尺寸（宽度 / 字号 / 图标），
 *    容器就不能再乘一次 `scale`，否则手机上（scale≈0.58）会被二次缩小
 *    （194 px 宽、9 px 字）。容器的 scale 只用来做弹出动画（0.94 → 1）。
 *
 * 4. **横幅固定在屏幕上**：`setScrollFactor(0)` + 屏幕坐标。
 *    它是「公告」而不是场景里的物件 —— 跟随相机下的世界对象在播放的 2.6 秒里
 *    会随玩家移动漂走（旧版只把出生点摆到画面中心，所以看起来还是会飘）。
 *
 * 性能：底板与雷纹走烘焙缓存，运行时只有 Container 的 tween，不逐帧重绘 Graphics。
 */
import Phaser from 'phaser';
import { bakeArt, bakeCanvasTexture } from '../utils/artCache';
import { cssColor, roundRectPath } from '../utils/canvas';
import { COLORS } from '../utils/colors';
import { UI_DEPTH } from '../utils/depth';
import { viewW, viewH } from '../utils/render';
import { FONT_SANS, FONT_SERIF } from './LacquerStyle';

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

/**
 * 烘焙超采样倍率。
 * 手机上 `RENDER_SCALE = 2`（1 设计像素 = 2 设备像素），1× 纹理会被放大两倍渲染，
 * 描边与角饰会明显发糊；按 2× 出图后与同屏的矢量面板观感一致。
 */
const BAKE_SCALE = 2;

/** 烘焙横幅底板：深色玻璃 + 双描边 + 角饰 + 两侧渐隐光带（画布 = 底板实际宽高比） */
function bannerTexture(scene: Phaser.Scene, color: number): string {
  const key = `ui/event-banner/${color.toString(16)}`;
  return bakeCanvasTexture(scene, key, BANNER_W * BAKE_SCALE, BANNER_H * BAKE_SCALE, (ctx) => {
    // 逻辑坐标一律按 620×92 写，超采样靠一次 scale 抹平
    ctx.save();
    ctx.scale(BAKE_SCALE, BAKE_SCALE);

    // 本体四周留出外辉光（3）与投影（+5）的余量
    const x = 6;
    const y = 5;
    const w = BANNER_W - 12;
    const h = BANNER_H - 12;   // 底边 85，+5 投影 = 90 < 92，不会被裁

    // 外辉光
    ctx.fillStyle = cssColor(color, 0.09);
    roundRectPath(ctx, x - 3, y - 3, w + 6, h + 6, 10);
    ctx.fill();

    // 投影
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    roundRectPath(ctx, x + 2, y + 5, w, h, 8);
    ctx.fill();

    // 主体：上亮下暗的竖向渐变（真渐变 —— 这正是不能用 bakeArt 的原因）
    const grad = ctx.createLinearGradient(0, y, 0, y + h);
    grad.addColorStop(0, cssColor(0x1b2740, 0.97));
    grad.addColorStop(1, cssColor(0x080d16, 0.97));
    ctx.fillStyle = grad;
    roundRectPath(ctx, x, y, w, h, 8);
    ctx.fill();

    // 上半片高光：让玻璃有一点厚度
    ctx.save();
    roundRectPath(ctx, x, y, w, h, 8);
    ctx.clip();
    const hi = ctx.createLinearGradient(0, y, 0, y + h * 0.55);
    hi.addColorStop(0, 'rgba(255,255,255,0.09)');
    hi.addColorStop(1, 'rgba(255,255,255,0.00)');
    ctx.fillStyle = hi;
    ctx.fillRect(x, y, w, h * 0.55);
    ctx.restore();

    // 两侧光带：7 层递减，模拟向中间渐隐
    for (let i = 0; i < 7; i++) {
      const t = i / 7;
      ctx.fillStyle = cssColor(color, 0.3 * (1 - t));
      const bw = 3;
      ctx.fillRect(x + 10 + i * bw, y + 7, bw, h - 14);
      ctx.fillRect(x + w - 10 - (i + 1) * bw, y + 7, bw, h - 14);
    }

    // 内描边 + 主描边
    ctx.strokeStyle = 'rgba(255,255,255,0.09)';
    ctx.lineWidth = 1;
    roundRectPath(ctx, x + 2, y + 2, w - 4, h - 4, 7);
    ctx.stroke();

    ctx.strokeStyle = cssColor(color, 0.85);
    ctx.lineWidth = 2;
    roundRectPath(ctx, x, y, w, h, 8);
    ctx.stroke();

    // 四角饰线
    const cl = 11;
    ctx.strokeStyle = cssColor(color, 0.9);
    ctx.lineWidth = 2;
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

/** 雷纹小图标（替代 ⚡ 字符），纯色多边形，与横幅共用烘焙缓存 */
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

  // 顶掉上一条：带 tag 查找，避免误伤同一深度的其它公告对象
  scene.children.list
    .filter((o) => o.getData?.('eventBanner') === true)
    .forEach((o) => o.destroy());

  // 屏幕坐标 + scrollFactor 0：公告不随镜头走。
  // 子对象按 scale 算尺寸，容器静止时 scale 恒为 1（弹出动画从 0.94 起）。
  const root = scene.add.container(W / 2, H / 2 - (opts.yOffset ?? 80))
    .setDepth(UI_DEPTH.ANNOUNCE)
    .setAlpha(0)
    .setScale(0.94)
    .setScrollFactor(0);
  root.setData('eventBanner', true);

  const board = scene.add.image(0, 0, bannerTexture(scene, color))
    .setDisplaySize(w, BANNER_H * scale);
  root.add(board);

  const bolt = scene.add.image(-w / 2 + 34 * scale, 0, boltTexture(scene, color))
    .setDisplaySize(22 * scale, 22 * scale);
  const boltR = scene.add.image(w / 2 - 34 * scale, 0, boltTexture(scene, color))
    .setDisplaySize(22 * scale, 22 * scale).setFlipX(true);
  root.add([bolt, boltR]);

  // 字号跟 scale 走，但给下限：390 宽的手机上 subtitle 若按 14×0.577 = 8px 就没法读了
  const titleSize = Math.max(16, Math.round(30 * scale));
  const subSize = Math.max(11, Math.round(14 * scale));
  const title = scene.add.text(0, opts.subtitle ? -10 : 0, opts.title, {
    fontFamily: FONT_SERIF,
    fontSize: `${titleSize}px`,
    color: '#' + color.toString(16).padStart(6, '0'),
    fontStyle: 'bold',
    stroke: '#000000',
    strokeThickness: 5,
  }).setOrigin(0.5);
  root.add(title);

  if (opts.subtitle) {
    root.add(scene.add.text(0, 20, opts.subtitle, {
      fontFamily: FONT_SANS,
      fontSize: `${subSize}px`,
      color: '#d7c9a8',
      stroke: '#000000',
      strokeThickness: 3,
    }).setOrigin(0.5));
  }

  // 横扫亮光：一次性 tween，从左扫到右后销毁
  const sweep = scene.add.rectangle(-w / 2, 0, 42, BANNER_H * scale - 10, COLORS.WHITE, 0.28)
    .setBlendMode(Phaser.BlendModes.ADD);
  root.add(sweep);

  // 容器的 scrollFactor **不会**传给子对象：Phaser 渲染容器时，
  // 每个子对象仍会按自己的 scrollFactor 再减一次相机滚动（`multiplyWithOffset`）。
  // 只给 root 设 0 的话，子对象会被反向拉走一整个 scroll —— 必须逐个压平。
  root.list.forEach((c) => (c as Phaser.GameObjects.Image).setScrollFactor(0));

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
    scaleX: 1,
    scaleY: 1,
    duration: 320,
    ease: 'Back.easeOut',
  });
  scene.tweens.add({
    targets: root,
    alpha: 0,
    y: root.y - 18,
    delay: 320 + hold,
    duration: 380,
    ease: 'Sine.easeIn',
    onComplete: () => root.destroy(),
  });
}
