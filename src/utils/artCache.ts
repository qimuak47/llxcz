/**
 * 矢量美术烘焙缓存
 *
 * 背景：Phaser 的 Graphics 会把绘制指令存成命令列表，并在**每帧渲染时重新三角化**。
 * 一个实体若每帧 clear() 后重绘 20~50 个图元，命令列表就会被反复处理，
 * 单位一多即成瓶颈（实测 100 个妖兽时占满一帧渲染耗时的 85%）。
 *
 * 做法：把矢量绘制在构建期烘焙成 GPU 纹理，实体退化为单个四边形渲染。
 * 纹理按 key 全局缓存，同种外观只烘焙一次。
 */
import Phaser from 'phaser';

/** 已烘焙的纹理 key，避免重复检查 textures.exists */
const baked = new Set<string>();

/**
 * 将一次矢量绘制烘焙为纹理。
 *
 * @param scene   任意场景（仅用于创建离屏 Graphics 与注册纹理）
 * @param key     逻辑 key，需包含所有影响外观的参数
 * @param size    纹理边长（正方形画布）
 * @param draw    绘制回调，参数为画布中心点（局部坐标，非世界坐标）
 * @returns       可直接用于 setTexture 的纹理 key
 */
export function bakeArt(
  scene: Phaser.Scene,
  key: string,
  size: number,
  draw: (g: Phaser.GameObjects.Graphics, cx: number, cy: number) => void,
): string {
  const textureKey = `art/${key}`;
  if (baked.has(textureKey) || scene.textures.exists(textureKey)) {
    baked.add(textureKey);
    return textureKey;
  }

  // addToScene=false：离屏绘制，不进入显示列表
  const g = scene.make.graphics({ x: 0, y: 0 }, false);
  draw(g, size / 2, size / 2);
  g.generateTexture(textureKey, size, size);
  g.destroy();

  baked.add(textureKey);
  return textureKey;
}

/**
 * 将一次矢量绘制烘焙为**任意尺寸**纹理（矩形画布）。
 *
 * `bakeArt` 是正方形 + 中心坐标；UI 底板 / 血条这类「长宽比悬殊、左上角为原点」的
 * 图元用它会把大量空白烘进纹理。这里额外提供 `offsetX/offsetY`：
 * 绘制回调仍按**局部坐标**写（可以出现负数），烘焙时整体平移进画布。
 *
 * 注意：走 `generateTexture`（Canvas 渲染器），只支持纯色填充 / 描边；
 * 渐变请看 `bakeCanvasTexture`。
 */
export function bakeShapes(
  scene: Phaser.Scene,
  key: string,
  width: number,
  height: number,
  offsetX: number,
  offsetY: number,
  draw: (g: Phaser.GameObjects.Graphics) => void,
): string {
  const textureKey = `art/${key}`;
  if (baked.has(textureKey) || scene.textures.exists(textureKey)) {
    baked.add(textureKey);
    return textureKey;
  }

  const g = scene.make.graphics({ x: 0, y: 0 }, false);
  g.translateCanvas(offsetX, offsetY);
  draw(g);
  g.generateTexture(textureKey, Math.ceil(width), Math.ceil(height));
  g.destroy();

  baked.add(textureKey);
  return textureKey;
}

/**
 * 将一次 **Canvas2D** 绘制烘焙为任意尺寸纹理。
 *
 * 为什么需要它：`bakeArt` / `bakeArtRect` 走 `Graphics.generateTexture()`，
 * 而 `generateTexture` 内部使用的是 **Canvas 渲染器**。WebGL 专属指令
 * （`fillGradientStyle`、`fillGradientPath` 等）在 Canvas 端根本没有实现，
 * 那几笔会**静默丢失且不报错**——整幅底色就这么消失了（v0.5 战场黑底事故）。
 *
 * 判据：**需要渐变 / 图案 / 阴影 / 混合模式的整幅美术，一律走这里**；
 * 纯色图元（`fillStyle` + 多边形）才可以用 `bakeArt`。
 *
 * @param draw 直接拿到 2D 上下文，坐标系以纹理**左上角**为原点（不是中心）
 */
export function bakeCanvasTexture(
  scene: Phaser.Scene,
  key: string,
  width: number,
  height: number,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
): string {
  const textureKey = `art/${key}`;
  if (baked.has(textureKey) || scene.textures.exists(textureKey)) {
    baked.add(textureKey);
    return textureKey;
  }

  const canvas = scene.textures.createCanvas(textureKey, width, height);
  if (!canvas) {
    // 只有 key 已存在时才会返回 null，而上面已提前返回；走到这里说明契约被破坏
    throw new Error(`bakeCanvasTexture: 无法创建纹理 ${textureKey}`);
  }
  draw(canvas.context, width, height);
  // refresh() 才会把画布内容上传到 GPU（WebGL 下漏掉这步就是一张空白纹理）
  canvas.refresh();

  baked.add(textureKey);
  return textureKey;
}

/**
 * 注意：曾有一个 `bakeArtRect`（同样走 `generateTexture` 的任意尺寸版本），
 * 已随战场背景改造删除 —— 它唯一的调用方就是那张整幅背景，
 * 而正是它把渐变底色吃掉了。留着只会让人再踩一次，需要非正方形纹理请直接用
 * {@link bakeCanvasTexture}。
 */

/** 清除烘焙缓存（仅用于热更新/调试，正常流程不需要） */
export function clearArtCache(): void {
  baked.clear();
}

/**
 * 给一张已烘焙的纹理套一圈墨线（剪影膨胀法），返回新纹理 key。
 *
 * 为什么需要：妖兽的主色是按种类定的，妖兔是 `0xe0e0e0`（近白）、灵狼是浅灰蓝，
 * 在宣纸底（≈`#ded5c2`）上亮度差不到 5%，缩到 11px 半径就是一团看不见的白。
 * 统一描边是保证"剪影可读"的最低成本方案，也正好落在风格锚点的
 * 「单一墨线勾边」上。
 *
 * 做法：
 *   1. 把原图复制到离屏画布，`source-in` 涂成墨色 → 得到剪影；
 *   2. **按 alpha 阈值二值化** —— 妖兽脚下有半透明的五行光环、Boss 有外发光，
 *      不二值化的话这些柔光也会被膨胀成一圈脏边；
 *   3. 剪影沿 8 个方向各偏移 1.3px 叠一层，再把原图盖回中心。
 *
 * 只在烘焙期执行一次（每帧一次 canvas 操作），运行时零成本。
 */
export function addInkOutline(
  scene: Phaser.Scene,
  srcKey: string,
  width = 1.3,
  ink = { r: 26, g: 18, b: 8 },
): string {
  const outKey = `${srcKey}-ink`;
  if (scene.textures.exists(outKey)) return outKey;

  const src = scene.textures.get(srcKey).getSourceImage() as CanvasImageSource & {
    width: number;
    height: number;
  };
  const w = src.width;
  const h = src.height;

  // ===== 1. 剪影 =====
  const sil = document.createElement('canvas');
  sil.width = w;
  sil.height = h;
  const sctx = sil.getContext('2d');
  if (!sctx) return srcKey;
  sctx.drawImage(src, 0, 0);
  sctx.globalCompositeOperation = 'source-in';
  sctx.fillStyle = `rgb(${ink.r},${ink.g},${ink.b})`;
  sctx.fillRect(0, 0, w, h);

  // ===== 2. 二值化：只保留实心本体，丢掉半透明柔光 =====
  // 阈值取 205：本体（alpha 1.0，蝠翼与尾部绒球 0.85~0.9）留下；
  // 脚下五行光环的描边（0.75）与 Boss 外发光（0.2）被丢掉 ——
  // 否则那圈柔光会被膨胀成一圈围着脚的脏环。
  const img = sctx.getImageData(0, 0, w, h);
  const d = img.data;
  for (let i = 3; i < d.length; i += 4) {
    d[i] = d[i] > 205 ? 255 : 0;
  }
  sctx.putImageData(img, 0, 0);

  // ===== 3. 膨胀 + 回贴原图 =====
  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  const octx = out.getContext('2d');
  if (!octx) return srcKey;
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    octx.drawImage(sil, Math.cos(a) * width, Math.sin(a) * width);
  }
  octx.drawImage(src, 0, 0);

  scene.textures.addCanvas(outKey, out);
  baked.add(outKey);
  return outKey;
}
