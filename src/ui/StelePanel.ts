/**
 * 面板石碑材质层（雾 / 石板 / 裂缝光）—— Phaser 胶水。
 *
 * 纯绘制在 `SteleArt`（不引 Phaser，能直接粘进静态页预览）；这里只负责
 * 烘焙成纹理、按顺序叠层，以及运行时的呼吸补间（零重绘）。
 *
 * 叠放顺序：雾气在最底下 → 石板盖住板内部分（雾不会压到正文）→ 裂缝光裁在碑形内。
 * 与 `CinematicCard.createSteleBackdrop` 是同一套做法，区别只在参数档位：
 * 面板石板更暗、裂缝只在四角、雾色去饱和（见 `STELE_PANEL_TUNING`）。
 */
import Phaser from 'phaser';
import { bakeCanvasTexture } from '../utils/artCache';
import { RENDER_SCALE } from '../utils/render';
import {
  STELE_PANEL_TUNING, STELE_PANEL_ART_VERSION, STELE_SHADOW_PAD,
  buildPanelLayers, drawStoneLayer, drawCrackGlowLayer, drawMistLayer,
  stelePanelOpt, muteColor,
} from './SteleArt';

/** 弹窗面板外雾去饱和（区别于坊市行卡 'panel' 档的 0.3：行卡保留品阶色雾，弹窗面板改墨金暖雾） */
const FRAME_MIST_DESAT = 0.78;
/** 弹窗面板雾区外扩（58 → 38），配合雾贴图外沿 12px 羽化，四边精确收 0 */
const FRAME_MIST_PAD = 38;
/** 弹窗外雾整体透明度系数 */
const FRAME_MIST_ALPHA = 0.7;

/** 非红 / 金主题色在 0.78 去饱和后再掺 45% 暖灰金 0x9a8a6a，去掉青/紫霓虹余相 */
function frameMistColor(color: number): number {
  const r = (color >> 16) & 0xff;
  const g = (color >> 8) & 0xff;
  const b = color & 0xff;
  const isWarmTheme = (r > g * 1.22 && r > b * 1.3) || (r > 165 && g > 125 && b < g * 0.82);
  const base = muteColor(color, FRAME_MIST_DESAT);
  if (isWarmTheme) return base;
  const br = (base >> 16) & 0xff;
  const bg = (base >> 8) & 0xff;
  const bb = base & 0xff;
  const k = 0.45;
  const mr = Math.round(br + (0x9a - br) * k);
  const mg = Math.round(bg + (0x8a - bg) * k);
  const mb = Math.round(bb + (0x6a - bb) * k);
  return (mr << 16) | (mg << 8) | mb;
}

export interface StelePanelBackdrop {
  /** 按顺序加进面板容器：雾气 → 石板 → 裂缝光 */
  parts: Phaser.GameObjects.GameObject[];
  /** 面板关闭时调用：停掉循环补间，否则会一直挂在已销毁的对象上 */
  dispose(): void;
}

/**
 * 烘一张石碑面板的三层纹理并叠好。
 *
 * 纹理按「尺寸 + 超采样 + 颜色」缓存，同款只烘一次；面板高度随内容变，
 * 所以 key 里带尺寸 —— 同一尺寸的第二次打开直接复用。
 *
 * 裂缝光与雾气固定 1× 烘：两者都是柔光，2× 看不出差别，却要多占 3 倍纹理内存
 * （面板比卡片大得多，这一档省得比卡片更值）。
 */
export function createStelePanelBackdrop(
  scene: Phaser.Scene, w: number, h: number, color: number,
): StelePanelBackdrop {
  const ss = RENDER_SCALE >= 2 ? 2 : 1;
  const mp = FRAME_MIST_PAD;
  const layers = buildPanelLayers(w, h, 0, mp);
  const opt = stelePanelOpt(color, ss);
  const sp = STELE_SHADOW_PAD;
  const base = `stele-panel/${STELE_PANEL_ART_VERSION}/${w}x${h}/s${ss}`;
  const hex = color.toString(16).padStart(6, '0');
  const mistColor = frameMistColor(color);
  const mistHex = mistColor.toString(16).padStart(6, '0');

  const stone = bakeCanvasTexture(
    scene, `${base}/stone`,
    Math.round((w + sp * 2) * ss), Math.round((h + sp * 2) * ss),
    (ctx) => {
      ctx.scale(ss, ss);
      ctx.translate(sp, sp);
      drawStoneLayer(ctx, w, h, layers, opt);
    },
  );
  const crack = bakeCanvasTexture(
    scene, `${base}/crack-${hex}`, w, h,
    (ctx) => { drawCrackGlowLayer(ctx, w, h, layers, { ...opt, s: 1 }); },
  );
  const mist = bakeCanvasTexture(
    scene, `${base}/mist-${mistHex}`, w + mp * 2, h + mp * 2,
    (ctx) => {
      ctx.translate(mp, mp);
      drawMistLayer(ctx, w, h, layers, { ...opt, s: 1, color: mistColor });
      // 雾贴图最外 12px 做 destination-in 线性羽化，彻底杜绝软雾被画布边切成方框硬边
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      const mw = w + mp * 2;
      const mh = h + mp * 2;
      const f = 12;
      ctx.globalCompositeOperation = 'destination-in';
      const strips = [
        [0, 0, f, 0, 0, 0, f, mh],
        [mw, 0, mw - f, 0, mw - f, 0, f, mh],
        [0, 0, 0, f, 0, 0, mw, f],
        [0, mh, 0, mh - f, 0, mh - f, mw, f],
      ];
      for (const [x0, y0, x1, y1, rx, ry, rw, rh] of strips) {
        const lg = ctx.createLinearGradient(x0, y0, x1, y1);
        lg.addColorStop(0, 'rgba(0,0,0,0)');
        lg.addColorStop(1, 'rgba(0,0,0,1)');
        ctx.fillStyle = lg;
        ctx.fillRect(rx, ry, rw, rh);
      }
      ctx.globalCompositeOperation = 'source-over';
    },
  );

  const mistImg = scene.add.image(0, 0, mist).setDisplaySize(w + mp * 2, h + mp * 2).setAlpha(FRAME_MIST_ALPHA);
  const stoneImg = scene.add.image(0, 0, stone).setDisplaySize(w + sp * 2, h + sp * 2);
  const crackImg = scene.add.image(0, 0, crack).setDisplaySize(w, h);

  const loops: Phaser.Tweens.Tween[] = [];
  const breath = Math.max(200, STELE_PANEL_TUNING.breathSeconds * 1000);
  loops.push(scene.tweens.add({
    targets: crackImg, alpha: { from: 0.7, to: 1 },
    duration: breath / 2, yoyo: true, repeat: -1, ease: 'Sine.easeInOut',
  }));
  const mistBreath = STELE_PANEL_TUNING.mistBreath;
  if (mistBreath > 0) {
    const dur = Math.max(400, STELE_PANEL_TUNING.mistBreathSeconds * 1000);
    loops.push(scene.tweens.add({
      targets: mistImg, alpha: { from: FRAME_MIST_ALPHA * (1 - mistBreath), to: FRAME_MIST_ALPHA },
      duration: dur / 2, yoyo: true, repeat: -1, ease: 'Sine.easeInOut',
    }));
  }

  return {
    parts: [mistImg, stoneImg, crackImg],
    dispose(): void {
      for (const t of loops) t.stop();
    },
  };
}
