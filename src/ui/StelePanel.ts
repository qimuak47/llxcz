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
  const layers = buildPanelLayers(w, h, 0);
  const opt = stelePanelOpt(color, ss);
  const sp = STELE_SHADOW_PAD;
  const mp = STELE_PANEL_TUNING.mistPad;
  const base = `stele-panel/${STELE_PANEL_ART_VERSION}/${w}x${h}/s${ss}`;
  const hex = color.toString(16).padStart(6, '0');
  const mistColor = muteColor(color, STELE_PANEL_TUNING.mistDesat);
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
    },
  );

  const mistImg = scene.add.image(0, 0, mist).setDisplaySize(w + mp * 2, h + mp * 2);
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
      targets: mistImg, alpha: { from: 1 - mistBreath, to: 1 },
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
