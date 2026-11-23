/**
 * Canvas 2D 绘制小工具（烘焙纹理时共用）。
 *
 * 为什么单独一层：`bakeArt` 走 `Graphics.generateTexture()`，它内部是 Canvas 路径，
 * `fillGradientStyle` 这类 WebGL 指令会**静默丢失**（不报错、不崩溃，整块底色直接不见）。
 * 需要渐变 / 阴影的整幅美术必须走 `bakeCanvasTexture`，而那条路给的是裸 2D 上下文，
 * 于是圆角矩形、颜色转换这些「Canvas 端才有」的小工具就落在这里，
 * 供 `ui/EventBanner` 与结算页绶带共用同一份实现。
 */

/** 0xRRGGBB → `rgba()` 字符串（Canvas 的 fillStyle 只认 CSS 颜色） */
export function cssColor(color: number, alpha = 1): string {
  const r = (color >> 16) & 0xff;
  const g = (color >> 8) & 0xff;
  const b = color & 0xff;
  return `rgba(${r},${g},${b},${alpha})`;
}

/**
 * 圆角矩形路径（只建路径，不填充不描边 —— 调用方决定 fill 还是 stroke）。
 *
 * 不直接用 `ctx.roundRect()`：它在 iOS 15 之前的内核上不存在，
 * 而这条路径常是底板骨架，缺了会退化成一块直角色块。
 */
export function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number, y: number, w: number, h: number, r: number,
): void {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.arcTo(x + w, y, x + w, y + rr, rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.arcTo(x + w, y + h, x + w - rr, y + h, rr);
  ctx.lineTo(x + rr, y + h);
  ctx.arcTo(x, y + h, x, y + h - rr, rr);
  ctx.lineTo(x, y + rr);
  ctx.arcTo(x, y, x + rr, y, rr);
  ctx.closePath();
}
