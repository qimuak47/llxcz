/**
 * 地图纵深与天象 · 运行时控制层（第三批 ①②③）
 *
 * 只管「位置 / 旋转 / alpha」同步，不做逐帧 Graphics 重绘：
 *   - ① 流雾遮边：世界坐标 12 条长雾带贴四边内侧，漂移 + 呼吸；不在视野附近时 setVisible(false)；
 *   - ② 低空薄云：6 片 scrollFactor(0) 软云，按相机滚动 0.88 倍速偏移（略慢于地面 → 悬浮高度感），
 *      放在地面层 depth 2.5（灵石与实体之下，绝不遮走位）；
 *      落叶：10 片 scrollFactor(0) 小叶，按相机滚动 1.18 倍速偏移（快于地面 → 前景高度感），
 *      depth 46 且单叶只有 9~13px，alpha ≤0.54；
 *   - ③ 天劫 / 死战 / 末法天色与边缘特效：烘焙全屏贴图，dt 指数平滑交叉淡化 + 天劫柔和雷光外圈脉冲。
 *
 * 所有屏幕固定贴图都显式 `setScrollFactor(0)`（贴图各自身上都设，不依赖父容器继承）。
 */
import Phaser from 'phaser';
import { bakeCanvasTexture } from '../utils/artCache';
import { viewW, viewH } from '../utils/render';
import { drawMistStrip, drawLowCloud, drawLeaf, drawSkyTint } from './InkHorizonArt';

const V1 = 'v5';
const KEY = {
  mist: `atmo/mist-${V1}`,
  cloud: `atmo/low-cloud-${V1}`,
  leafAmber: `atmo/leaf-amber-${V1}`,
  leafRed: `atmo/leaf-red-${V1}`,
  skyTrib: `atmo/sky-trib-${V1}`,
  skyStrife: `atmo/sky-strife-${V1}`,
  skyDes: `atmo/sky-des-${V1}`,
  rimTrib: `atmo/rim-trib-${V1}`,
  rimStrife: `atmo/rim-strife-${V1}`,
  flash: `atmo/flash-${V1}`,
};

export interface SkyFrameInput {
  camX: number;
  camY: number;
  camW: number;
  camH: number;
  tribulation: boolean;
  finalBattle: boolean;
  strifeStacks: number;
  strifeMaxStacks: number;
  desolation: boolean;
}

interface MistItem {
  img: Phaser.GameObjects.Image;
  side: 0 | 1 | 2 | 3; // 0上 1右 2下 3左
  u: number;
  phase: number;
  baseAlpha: number;
}

interface CloudItem {
  img: Phaser.GameObjects.Image;
  ratioX: number;
  ratioY: number;
  drift: number;
  baseAlpha: number;
}

interface LeafItem {
  img: Phaser.GameObjects.Image;
  u: number; v: number;
  vy: number; vx: number;
  swayAmp: number; swayFreq: number; phase: number;
  rotBase: number; rotSpeed: number;
  alpha: number;
}

function wrap(v: number, m: number): number {
  return ((v % m) + m) % m;
}

export class BattleAtmosphere {
  private mists: MistItem[] = [];
  private clouds: CloudItem[] = [];
  private leaves: LeafItem[] = [];
  private skyTrib: Phaser.GameObjects.Image;
  private skyStrife: Phaser.GameObjects.Image;
  private skyDes: Phaser.GameObjects.Image;
  private rimTrib: Phaser.GameObjects.Image;
  private rimStrife: Phaser.GameObjects.Image;
  private flashImg: Phaser.GameObjects.Image;

  private time = 0;
  private aTrib = 0;
  private aStrife = 0;
  private aDes = 0;
  private aRimTrib = 0;
  private aRimStrife = 0;
  private aFlash = 0;

  private wasTrib = false;
  /** 云 / 叶的 tint 只在状态切换时写入，避免每帧 setTint 触碰着色管线状态 */
  private cloudTrib = false;
  private leafWarm = false;
  private flashTimer = 1.2;
  private flashElapsed = -1;
  private flashDur = 0.24;
  private flashPeak = 0.6;
  private destroyed = false;

  private tex: Record<keyof typeof KEY, string>;

  constructor(private readonly scene: Phaser.Scene, private readonly worldW: number, private readonly worldH: number) {
    // bakeCanvasTexture 返回带 'art/' 前缀的真实纹理 key，必须全部用返回值
    this.tex = {
      mist: bakeCanvasTexture(scene, KEY.mist, 256, 96, (ctx, w, h) => drawMistStrip(ctx, w, h)),
      cloud: bakeCanvasTexture(scene, KEY.cloud, 192, 80, (ctx, w, h) => drawLowCloud(ctx, w, h)),
      leafAmber: bakeCanvasTexture(scene, KEY.leafAmber, 32, 32, (ctx, w, h) => drawLeaf(ctx, w, h, 0)),
      leafRed: bakeCanvasTexture(scene, KEY.leafRed, 32, 32, (ctx, w, h) => drawLeaf(ctx, w, h, 1)),
      skyTrib: bakeCanvasTexture(scene, KEY.skyTrib, 480, 270, (ctx, w, h) => drawSkyTint(ctx, w, h, 'trib')),
      skyStrife: bakeCanvasTexture(scene, KEY.skyStrife, 480, 270, (ctx, w, h) => drawSkyTint(ctx, w, h, 'strife')),
      skyDes: bakeCanvasTexture(scene, KEY.skyDes, 480, 270, (ctx, w, h) => drawSkyTint(ctx, w, h, 'desolation')),
      rimTrib: bakeCanvasTexture(scene, KEY.rimTrib, 480, 270, (ctx, w, h) => drawSkyTint(ctx, w, h, 'rim-trib')),
      rimStrife: bakeCanvasTexture(scene, KEY.rimStrife, 480, 270, (ctx, w, h) => drawSkyTint(ctx, w, h, 'rim-strife')),
      flash: bakeCanvasTexture(scene, KEY.flash, 960, 540, (ctx, w, h) => drawSkyTint(ctx, w, h, 'flash')),
    };

    this.createMists();
    this.createClouds();
    this.createLeaves();

    const vw = viewW(scene), vh = viewH(scene);
    this.skyDes = scene.add.image(vw / 2, vh / 2, this.tex.skyDes).setScrollFactor(0).setDepth(43.4).setAlpha(0);
    this.skyTrib = scene.add.image(vw / 2, vh / 2, this.tex.skyTrib).setScrollFactor(0).setDepth(43.5).setAlpha(0);
    this.skyStrife = scene.add.image(vw / 2, vh / 2, this.tex.skyStrife).setScrollFactor(0).setDepth(43.6).setAlpha(0);
    this.rimTrib = scene.add.image(vw / 2, vh / 2, this.tex.rimTrib).setScrollFactor(0).setDepth(44.0).setAlpha(0);
    this.rimStrife = scene.add.image(vw / 2, vh / 2, this.tex.rimStrife).setScrollFactor(0).setDepth(44.1).setAlpha(0);
    this.flashImg = scene.add.image(vw / 2, vh / 2, this.tex.flash).setScrollFactor(0).setDepth(44.2).setAlpha(0);
    // 6 张全屏贴图常态 alpha=0：直接不参与渲染（WebGL 下 alpha=0 仍会走一遍全屏片元混合）
    for (const im of [this.skyDes, this.skyTrib, this.skyStrife, this.rimTrib, this.rimStrife, this.flashImg]) {
      im.setVisible(false);
    }
    this.resize();
  }

  /** 全屏叠加层的统一显隐：alpha→0 时隐藏，非 0 时才可见并写 alpha */
  private setOverlayAlpha(im: Phaser.GameObjects.Image, a: number): void {
    if (a < 0.002) {
      if (im.visible) im.setVisible(false);
      if (im.alpha !== 0) im.setAlpha(0);
      return;
    }
    if (!im.visible) im.setVisible(true);
    if (Math.abs(im.alpha - a) > 0.0015) im.setAlpha(a);
  }

  /** 视口尺寸变化：全屏贴图重设 displaySize 并居中；云与叶用取模坐标自适应 */
  resize(): void {
    if (this.destroyed) return;
    const vw = viewW(this.scene), vh = viewH(this.scene);
    for (const im of [this.skyDes, this.skyTrib, this.skyStrife, this.rimTrib, this.rimStrife, this.flashImg]) {
      im.setPosition(vw / 2, vh / 2).setDisplaySize(vw, vh);
    }
  }

  /** 外部雷暴/天劫事件可主动触发一次外圈雷光（纯表现，不改伤害与震屏） */
  triggerLightningFlash(peak = 0.7): void {
    this.flashElapsed = 0;
    this.flashPeak = peak;
    this.flashDur = 0.24;
  }

  update(dt: number, input: SkyFrameInput): void {
    if (this.destroyed || dt <= 0) return;
    this.time += dt;
    this.updateMists(input);
    this.updateClouds(input.camW, input.camH, input.tribulation && !input.finalBattle);
    this.updateLeaves(input.camW, input.camH, input.finalBattle);
    this.updateSky(dt, input);
  }

  /* ---------------- ① 四边流雾（世界坐标） ---------------- */

  private createMists(): void {
    const perSide = 3;
    for (let side = 0 as 0 | 1 | 2 | 3; side < 4; side = (side + 1) as 0 | 1 | 2 | 3) {
      const span = side % 2 === 0 ? this.worldW : this.worldH;
      const segLen = span / perSide;
      for (let i = 0; i < perSide; i++) {
        const u = (i + 0.5) * segLen;
        const north = side === 0;
        const inset = north ? 156 + (i % 2) * 10 : 92 + (i % 2) * 20;
        const pos = this.sidePoint(side, u, inset);
        const img = this.scene.add.image(pos.x, pos.y, this.tex.mist)
          .setDepth(2.6)
          .setScrollFactor(1)
          .setAlpha(0)
          .setDisplaySize(north ? 780 : 660, north ? 136 : 175);
        if (side % 2 === 1) img.setAngle(90);
        this.mists.push({ img, side, u, phase: i * 1.9 + side * 0.7, baseAlpha: north ? 0.56 : 0.56 });
      }
    }
  }

  private sidePoint(side: 0 | 1 | 2 | 3, u: number, inset: number): { x: number; y: number } {
    if (side === 0) return { x: u, y: inset };
    if (side === 1) return { x: this.worldW - inset, y: u };
    if (side === 2) return { x: u, y: this.worldH - inset };
    return { x: inset, y: u };
  }

  private updateMists(input: SkyFrameInput): void {
    const reach = 430;
    for (const m of this.mists) {
      const along = m.u + Math.sin(this.time * 0.11 + m.phase) * 46;
      const inset = (m.side === 0 ? 156 : 92) + Math.sin(this.time * 0.17 + m.phase) * (m.side === 0 ? 10 : 14);
      const p = this.sidePoint(m.side, along, inset);
      m.img.setPosition(p.x, p.y);

      // 视野剔除：只算该边法向距离（流雾带宽 680，留 340 半径 + 90 余量）
      const inView = m.side % 2 === 0
        ? Math.abs(input.camY - p.y) < input.camH * 0.5 + reach
        : Math.abs(input.camX - p.x) < input.camW * 0.5 + reach;
      if (!inView) {
        if (m.img.visible) m.img.setVisible(false);
        continue;
      }
      if (!m.img.visible) m.img.setVisible(true);
      const breathe = 0.72 + 0.28 * (0.5 + 0.5 * Math.sin(this.time * 0.48 + m.phase));
      m.img.setAlpha(m.baseAlpha * breathe);
    }
  }

  /* ---------------- ② 低空薄云 + 前景落叶（屏幕空间视差） ---------------- */

  private createClouds(): void {
    const specs = [
      { rx: 0.12, ry: 0.18, w: 230, h: 96, drift: 7.5, a: 0.19 },
      { rx: 0.38, ry: 0.72, w: 260, h: 108, drift: 6.0, a: 0.17 },
      { rx: 0.62, ry: 0.30, w: 210, h: 88, drift: 8.2, a: 0.18 },
      { rx: 0.86, ry: 0.64, w: 240, h: 100, drift: 6.8, a: 0.17 },
      { rx: 0.25, ry: 0.48, w: 190, h: 80, drift: 9.0, a: 0.16 },
      { rx: 0.75, ry: 0.88, w: 220, h: 92, drift: 7.0, a: 0.17 },
    ];
    for (const s of specs) {
      const img = this.scene.add.image(0, 0, this.tex.cloud)
        .setScrollFactor(0)
        .setDepth(2.5)
        .setDisplaySize(s.w, s.h)
        .setAlpha(s.a);
      this.clouds.push({ img, ratioX: s.rx, ratioY: s.ry, drift: s.drift, baseAlpha: s.a });
    }
  }

  private updateClouds(vw: number, vh: number, trib: boolean): void {
    const padX = 180, padY = 90;
    const spanX = vw + padX * 2;
    const spanY = vh + padY * 2;
    const cam = this.scene.cameras.main;
    for (const c of this.clouds) {
      const x = wrap(c.ratioX * spanX - cam.scrollX * 0.88 - this.time * c.drift, spanX) - padX;
      const y = wrap(c.ratioY * spanY - cam.scrollY * 0.88, spanY) - padY;
      c.img.setPosition(x, y);
    }
    if (trib !== this.cloudTrib) {
      this.cloudTrib = trib;
      for (const c of this.clouds) c.img.setTint(trib ? 0xb6bac2 : 0xffffff);
    }
  }

  private createLeaves(): void {
    for (let i = 0; i < 10; i++) {
      const key = i % 3 === 1 ? this.tex.leafRed : this.tex.leafAmber;
      const size = 9 + (i * 7 % 5);
      const img = this.scene.add.image(0, 0, key)
        .setScrollFactor(0)
        .setDepth(46)
        .setDisplaySize(size, size);
      const leafAlpha = 0.42 + (i % 3) * 0.05;
      img.setAlpha(leafAlpha);
      this.leaves.push({
        img,
        u: (i + 0.37) * 173,
        v: (i * 0.618) * 311,
        vy: 24 + (i * 3.1) % 12,
        vx: -12 - (i % 4) * 4,
        swayAmp: 10 + (i % 3) * 4,
        swayFreq: 0.9 + (i % 4) * 0.25,
        phase: i * 1.37,
        rotBase: i * 0.8,
        rotSpeed: (i % 2 === 0 ? 1 : -1) * (0.35 + (i % 3) * 0.18),
        alpha: 0.42 + (i % 3) * 0.05,
      });
    }
  }

  private updateLeaves(vw: number, vh: number, warm: boolean): void {
    const pad = 90;
    const spanX = vw + pad * 2;
    const spanY = vh + pad * 2;
    const cam = this.scene.cameras.main;
    for (const l of this.leaves) {
      const x = wrap(l.u + this.time * l.vx - cam.scrollX * 1.18, spanX) - pad
        + Math.sin(this.time * l.swayFreq + l.phase) * l.swayAmp;
      const y = wrap(l.v + this.time * l.vy - cam.scrollY * 1.18, spanY) - pad;
      l.img.setPosition(x, y);
      l.img.setRotation(l.rotBase + this.time * l.rotSpeed);
    }
    if (warm !== this.leafWarm) {
      this.leafWarm = warm;
      for (const l of this.leaves) l.img.setTint(warm ? 0xffc2a0 : 0xffffff);
    }
  }

  /* ---------------- ③ 天劫 / 死战 / 末法 天色与边缘特效 ---------------- */

  private updateSky(dt: number, input: SkyFrameInput): void {
    const k = Math.min(1, dt * 1.9); // ~1.2s 平滑收敛
    const strifeActive = input.finalBattle;
    const tribOnly = input.tribulation && !strifeActive;
    const desOnly = input.desolation && !strifeActive && !tribOnly;

    const strifeRatio = Phaser.Math.Clamp(input.strifeStacks / Math.max(1, input.strifeMaxStacks), 0, 1);
    const targetStrife = strifeActive ? 0.34 + 0.22 * strifeRatio : 0;
    const targetTrib = tribOnly ? 0.38 : 0;
    const targetDes = desOnly ? 0.52 : 0;
    const rimTribTarget = tribOnly ? 0.52 + 0.07 * Math.sin(this.time * 1.7) : 0;
    const rimStrifeTarget = strifeActive
      ? 0.42 + 0.26 * strifeRatio + 0.05 * Math.sin(this.time * 2.3)
      : 0;

    this.aTrib += (targetTrib - this.aTrib) * k;
    this.aStrife += (targetStrife - this.aStrife) * k;
    this.aDes += (targetDes - this.aDes) * k;
    this.aRimTrib += (rimTribTarget - this.aRimTrib) * k;
    this.aRimStrife += (rimStrifeTarget - this.aRimStrife) * k;

    this.setOverlayAlpha(this.skyTrib, this.aTrib);
    this.setOverlayAlpha(this.skyStrife, this.aStrife);
    this.setOverlayAlpha(this.skyDes, this.aDes);
    this.setOverlayAlpha(this.rimTrib, this.aRimTrib);
    this.setOverlayAlpha(this.rimStrife, this.aRimStrife);

    // 天劫柔和雷光外圈脉冲（禁全屏白闪：只在外圈纹理上做正弦包络）
    if (tribOnly && !this.wasTrib) this.flashTimer = 1.1;
    this.wasTrib = tribOnly;
    if (tribOnly) {
      this.flashTimer -= dt;
      if (this.flashTimer <= 0) {
        this.flashTimer = 4.5 + (Math.sin(this.time * 12.9898) * 0.5 + 0.5) * 3.5;
        this.flashElapsed = 0;
        this.flashDur = 0.24;
        this.flashPeak = 0.62;
      }
    }
    if (this.flashElapsed >= 0) {
      this.flashElapsed += dt;
      const p = this.flashElapsed / this.flashDur;
      if (p >= 1) {
        this.flashElapsed = -1;
        this.aFlash = 0;
      } else {
        this.aFlash = Math.sin(Math.PI * p) * this.flashPeak * 0.42;
      }
    }
    this.setOverlayAlpha(this.flashImg, this.aFlash);
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    for (const m of this.mists) m.img.destroy();
    for (const c of this.clouds) c.img.destroy();
    for (const l of this.leaves) l.img.destroy();
    this.mists.length = 0;
    this.clouds.length = 0;
    this.leaves.length = 0;
    for (const im of [this.skyTrib, this.skyStrife, this.skyDes, this.rimTrib, this.rimStrife, this.flashImg]) {
      im?.destroy();
    }
  }
}
