/**
 * 草根汲取 · 地面领域运行时（「腐土根网 · 聚灵归元」）。
 *
 * 与旧版的本质区别：
 * - 不再是「刻度法阵 + 8 条放射大藤」的圆形风暴构图，而是双层分叉根网 + 中心交织髓心；
 * - 节拍强调「吸」：聚灵环每秒由外向内收缩，玉髓流光先从外根网汇入髓心、再沿曲线流进主角；
 * - 全部纹理走 `bakeCanvasTexture` 烘焙一次（支持径向渐变柔光），运行时不重绘任何 Graphics；
 * - 流光对象固定 12 枚全程池化复用，位置只在 scene 'update' 一处写入（scene 暂停时自动停走）；
 *   其他贴图只由 tween 驱动，属性不交叉。
 *
 * 签名保持 `spawnWoodDrainField(scene, emit, x, y, range, duration, getTarget?)` 不变。
 */
import Phaser from 'phaser';
import { ELEMENT_COLORS } from './ElementSystem';
import { FIELD_BRIGHTNESS_MUL } from './SpellConstants';
import { WORLD_DEPTH } from '../utils/depth';
import { bakeCanvasTexture } from '../utils/artCache';
import { EmitParticleFn } from '../utils/fx';
import {
  WOOD_DRAIN_ART_VERSION, WOOD_DRAIN_SS, DRAIN_DESIGN,
  drawDrainGround, drawDrainRootWeb, drawDrainHeart, drawDrainConvergeRing, drawDrainWisp,
} from './WoodDrainArt';

const INK_GROUND_AURA = WORLD_DEPTH.GROUND_AURA;
const GATHER_N = 8;
const SEND_N = 6;

export interface WoodDrainField {
  /** 立即结束并清空所有对象与计时器（幂等） */
  destroy(): void;
}

interface WispItem {
  img: Phaser.GameObjects.Image;
  phase: number;
  angle: number;
  radius: number;
  bowSign: number;
}

/** 二次贝塞尔取点 */
function qPoint(p0x: number, p0y: number, pcx: number, pcy: number, p1x: number, p1y: number, t: number): { x: number; y: number } {
  const u = 1 - t;
  return {
    x: u * u * p0x + 2 * u * t * pcx + t * t * p1x,
    y: u * u * p0y + 2 * u * t * pcy + t * t * p1y,
  };
}

function qTangent(p0x: number, p0y: number, pcx: number, pcy: number, p1x: number, p1y: number, t: number): number {
  return Math.atan2(2 * (1 - t) * (pcy - p0y) + 2 * t * (p1y - pcy), 2 * (1 - t) * (pcx - p0x) + 2 * t * (p1x - pcx));
}

export function spawnWoodDrainField(
  scene: Phaser.Scene,
  emit: EmitParticleFn | null,
  x: number, y: number, range: number, duration: number,
  getTarget?: () => { x: number; y: number } | null,
): WoodDrainField {
  const ss = WOOD_DRAIN_SS;
  const tag = WOOD_DRAIN_ART_VERSION;
  const tex = (key: string, size: number, draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void): string =>
    bakeCanvasTexture(scene, `woodDrain/${key}-${tag}`, Math.round(size * ss), Math.round(size * ss), draw);

  const groundTex = tex('ground', DRAIN_DESIGN.fieldSize, drawDrainGround);
  const webTex0 = bakeCanvasTexture(scene, `woodDrain/web0-${tag}`, Math.round(DRAIN_DESIGN.fieldSize * ss), Math.round(DRAIN_DESIGN.fieldSize * ss),
    (ctx, w, h) => drawDrainRootWeb(ctx, w, h, 0));
  const webTex1 = bakeCanvasTexture(scene, `woodDrain/web1-${tag}`, Math.round(DRAIN_DESIGN.fieldSize * ss), Math.round(DRAIN_DESIGN.fieldSize * ss),
    (ctx, w, h) => drawDrainRootWeb(ctx, w, h, 1));
  const heartTex = tex('heart', DRAIN_DESIGN.heartSize, drawDrainHeart);
  const ringTex = tex('ring', DRAIN_DESIGN.ringSize, drawDrainConvergeRing);
  const wispTex = tex('wisp', DRAIN_DESIGN.wispSize, drawDrainWisp);

  const timers: Phaser.Time.TimerEvent[] = [];
  let done = false;
  let fieldAge = 0;
  const pulseTweens: Phaser.Tweens.Tween[] = [];
  const groundDepth = INK_GROUND_AURA;
  const mField = range / DRAIN_DESIGN.fieldR; // 设计半径 → 屏幕半径的倍率
  const kField = mField / ss; // 贴图 scale（烘焙超采样换算）

  // 1. 苔土底盘
  const ground = scene.add.image(x, y, groundTex)
    .setDepth(groundDepth)
    .setScale(kField * 0.72)
    .setAlpha(0);
  scene.tweens.add({ targets: ground, alpha: 0.95 * FIELD_BRIGHTNESS_MUL, duration: 280, ease: 'Sine.easeOut' });
  scene.tweens.add({ targets: ground, scaleX: kField, scaleY: kField, duration: 360, ease: 'Cubic.easeOut' });

  // 2. 双层分叉根网（交错浮现 + 轻微旋转归位，不持续自转，避免风扇感）
  const webA = scene.add.image(x, y, webTex0)
    .setDepth(groundDepth)
    .setScale(kField * 0.86)
    .setAngle(-9)
    .setAlpha(0);
  const webB = scene.add.image(x, y, webTex1)
    .setDepth(groundDepth)
    .setScale(kField * 0.86)
    .setAngle(9)
    .setAlpha(0);
  scene.tweens.add({
    targets: webA, alpha: 0.96 * FIELD_BRIGHTNESS_MUL, scaleX: kField, scaleY: kField, angle: 0,
    delay: 40, duration: 420, ease: 'Cubic.easeOut',
  });
  scene.tweens.add({
    targets: webB, alpha: 0.92 * FIELD_BRIGHTNESS_MUL, scaleX: kField, scaleY: kField, angle: 0,
    delay: 150, duration: 460, ease: 'Cubic.easeOut',
  });

  // 3. 木髓心：弹出 + 缓慢呼吸
  const mHeart = mField * 1.05;
  const kHeart = mHeart / ss;
  const heart = scene.add.image(x, y, heartTex)
    .setDepth(groundDepth + 0.02)
    .setScale(kHeart * 0.3)
    .setAlpha(0);
  scene.tweens.add({
    targets: heart, alpha: FIELD_BRIGHTNESS_MUL, scaleX: kHeart, scaleY: kHeart,
    delay: 90, duration: 380, ease: 'Back.easeOut',
  });

  // 4. 聚灵环池（2 枚交替，向内收缩）
  const rings = [0, 1].map(() => scene.add.image(x, y, ringTex)
    .setDepth(groundDepth + 0.01)
    .setScale(kField)
    .setAlpha(0)
    .setVisible(false));
  let ringCursor = 0;
  const pulse = (): void => {
    if (done) return;
    const ring = rings[ringCursor++ % rings.length];
    scene.tweens.killTweensOf(ring);
    const st = { t: 0 };
    ring.setVisible(true).setScale(kField * 1.14).setAlpha(0);
    pulseTweens.push(scene.tweens.add({
      targets: st, t: 1, duration: 640, ease: 'Sine.easeInOut',
      onUpdate: () => {
        const t = st.t;
        const sc = kField * (1.14 - (1.14 - 0.18) * t);
        ring.setScale(sc).setAlpha(Math.min(1, t / 0.16) * (1 - t) * 0.62 * FIELD_BRIGHTNESS_MUL);
      },
      onComplete: () => ring.setVisible(false).setAlpha(0),
    }));

    // 每次脉冲顺带少量木灵尘向内轻飘（共享粒子池）
    if (emit) {
      for (let i = 0; i < 4; i++) {
        const a = Math.random() * Math.PI * 2;
        const rr = range * (0.55 + Math.random() * 0.35);
        const sx = x + Math.cos(a) * rr, sy = y + Math.sin(a) * rr;
        const spd = 60 + Math.random() * 40;
        emit(sx, sy, -Math.cos(a) * spd, -Math.sin(a) * spd, 0xd6f7b2, 0.7, 0.62, false, 0.75);
      }
    }
  };

  // 5. 流光水滴池：8 枚外根网 → 髓心，4 枚髓心 → 主角（位置只在这里写）
  const wispK = (mField * 1.15) / ss;
  const makeWisp = (): Phaser.GameObjects.Image => scene.add.image(x, y, wispTex)
    .setDepth(groundDepth + 0.04)
    .setOrigin(23 / DRAIN_DESIGN.wispSize, 0.5)
    .setScale(wispK)
    .setAlpha(0);

  const gatherWisps: WispItem[] = [];
  for (let i = 0; i < GATHER_N; i++) {
    gatherWisps.push({
      img: makeWisp(),
      phase: i / GATHER_N,
      angle: (i / GATHER_N) * Math.PI * 2 + 0.4,
      radius: range * (0.68 + (i % 3) * 0.11),
      bowSign: i % 2 === 0 ? 1 : -1,
    });
  }
  const sendWisps: WispItem[] = [];
  for (let i = 0; i < SEND_N; i++) {
    sendWisps.push({
      img: makeWisp(),
      phase: i / SEND_N,
      angle: 0,
      radius: 0,
      bowSign: i % 2 === 0 ? 1 : -1,
    });
  }

  const onFrame = (_time: number, deltaMs: number): void => {
    if (done) return;
    const dt = Math.min(80, deltaMs) / 1000;
    const fadeInK = Math.min(1, fieldAge / 0.45);
    fieldAge += dt;

    for (const w of gatherWisps) {
      w.phase = (w.phase + dt / 1.15) % 1;
      const sx = x + Math.cos(w.angle) * w.radius;
      const sy = y + Math.sin(w.angle) * w.radius;
      const mx = (sx + x) * 0.5, my = (sy + y) * 0.5;
      const perpA = Math.atan2(y - sy, x - sx) + Math.PI / 2;
      const bow = w.bowSign * w.radius * 0.26;
      const pcx = mx + Math.cos(perpA) * bow, pcy = my + Math.sin(perpA) * bow;
      const t = w.phase;
      const p = qPoint(sx, sy, pcx, pcy, x, y, t);
      const ang = qTangent(sx, sy, pcx, pcy, x, y, t);
      const alpha = Math.min(1, t / 0.12) * Math.min(1, (1 - t) / 0.18) * 0.95 * fadeInK * FIELD_BRIGHTNESS_MUL;
      const sc = wispK * (1.08 - 0.4 * t);
      w.img.setPosition(p.x, p.y).setRotation(ang).setScale(sc).setAlpha(alpha);
    }

    const target = getTarget?.() ?? null;
    const tx = target ? target.x : x;
    const ty = target ? target.y : y;
    const dxT = tx - x, dyT = ty - y;
    const distT = Math.hypot(dxT, dyT);
    const closeFade = Math.min(1, distT / 48);
    for (const w of sendWisps) {
      w.phase = (w.phase + dt / 0.92) % 1;
      const t = w.phase;
      const perpA = Math.atan2(dyT, dxT) + Math.PI / 2;
      const bend = w.bowSign * Math.min(74, distT * 0.28);
      const pcx = (x + tx) * 0.5 + Math.cos(perpA) * bend;
      const pcy = (y + ty) * 0.5 + Math.sin(perpA) * bend;
      const p = qPoint(x, y, pcx, pcy, tx, ty, t);
      const ang = qTangent(x, y, pcx, pcy, tx, ty, t);
      const alpha = Math.min(1, t / 0.14) * Math.min(1, (1 - t) / 0.14) * 0.95 * fadeInK * closeFade * FIELD_BRIGHTNESS_MUL;
      const sc = wispK * (0.98 + 0.36 * t);
      w.img.setPosition(p.x, p.y).setRotation(ang).setScale(sc).setAlpha(alpha);
    }
  };
  // 苔土与髓心持续呼吸（不与上面的属性冲突）
  const allStatic = [ground, webA, webB, heart, ...rings, ...gatherWisps.map((w) => w.img), ...sendWisps.map((w) => w.img)];
  scene.tweens.add({
    targets: heart, scaleX: kHeart * 1.12, scaleY: kHeart * 1.12,
    delay: 500, duration: 1200, yoyo: true, repeat: -1, ease: 'Sine.easeInOut',
  });

  scene.events.on('update', onFrame);
  scene.events.once('shutdown', onSceneShutdown);

  pulse();
  const extraPulse = Math.floor(duration) - 1;
  if (extraPulse > 0) {
    timers.push(scene.time.addEvent({ delay: 1000, repeat: extraPulse - 1, callback: pulse }));
  }
  timers.push(scene.time.delayedCall(Math.max(0.2, duration) * 1000, fadeOut));

  function fadeOut(): void {
    if (done) return;
    for (const t of timers) t.remove(false);
    timers.length = 0;
    scene.events.off('update', onFrame);
    // 流光直接熄掉；静态根网层平滑淡出
    for (const w of [...gatherWisps, ...sendWisps]) w.img.setAlpha(0);
    scene.tweens.add({
      targets: [ground, webA, webB, heart], alpha: 0,
      duration: 360, ease: 'Sine.easeIn',
      onComplete: () => destroy(),
    });
  }

  function onSceneShutdown(): void {
    destroy();
  }

  function destroy(): void {
    if (done) return;
    done = true;
    for (const t of timers) t.remove(false);
    timers.length = 0;
    scene.events.off('update', onFrame);
    scene.events.off('shutdown', onSceneShutdown);
    for (const tw of pulseTweens) tw.stop();
    pulseTweens.length = 0;
    for (const obj of allStatic) {
      scene.tweens.killTweensOf(obj);
      if (obj.active) obj.destroy();
    }
  }

  return { destroy };
}
