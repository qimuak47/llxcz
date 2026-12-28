/**
 * 法宝图标 · Phaser 烘焙与查询层（v2 重做）
 *
 * 33 件法宝全部使用专属器物绘制（`./TreasureIconArt.ts`），不再按品阶整件染色、内置分级灵气底色与背环：
 * - 深墨勾边 + 鎏金 / 寒钢 / 美玉 / 朱砂 / 古铜材质渐变 + 局部五行灵纹，风格与 `ArtifactIconArt` 一致；
 * - 全部 33 件均有专属条目（含补齐旧版漏配、掉进问号兜底的 `m6 奶酪盾`）；
 * - 2× 超采样烘成 128×128；缓存 key 带 `v2` 版本号，避免旧贴图缓存残留。
 */
import Phaser from 'phaser';
import { bakeCanvasTexture } from '../utils/artCache';
import { drawTreasureIconArt } from './TreasureIconArt';

/** 烘焙像素尺寸（逻辑坐标为 64×64，2× 超采样） */
const ICON_SIZE = 128;
const LOGICAL = 64;
const TREASURE_ICON_TEX_VERSION = 'v3';

/**
 * 取（并首次烘焙）某件法宝的图标纹理。
 * 纹理本身已带墨线与配色，调用方直接 `add.image` / `setTexture` 即可，**不要 setTint**。
 */
export function treasureIconTexture(scene: Phaser.Scene, id: string): string {
  return bakeCanvasTexture(
    scene,
    `treasure/icon/${TREASURE_ICON_TEX_VERSION}/${id}`,
    ICON_SIZE,
    ICON_SIZE,
    (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h);
      ctx.save();
      ctx.scale(w / LOGICAL, h / LOGICAL);
      ctx.translate(LOGICAL / 2, LOGICAL / 2);
      drawTreasureIconArt(ctx, id);
      ctx.restore();
    },
  );
}
