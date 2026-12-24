/**
 * 战场石塔 / 碑身 · Sprite Stacking 运行时管理器。
 *
 * 与 `GodHand` 同一套写法：
 * - 每种构件一张 `bakeCanvasTexture` 图集（全局只烘一次）；
 * - 每个立碑一个 `Mesh`（同变体共享 UV 表），直接写 `vertex.vx/vy` 局部坐标，
 *   移出 `updateList` 不走 Phaser 自带矩阵重算与 depthSort，`hideCCW=false`；
 * - 相机视差：按相对视野中心横向偏移映射 yaw（±46°）；按纵向偏移做反比深度透视缩放（整体等比 XYZ），
 *   角度收敛后（玩家站定）不再写顶点；视野外构件 `setVisible(false)`，不产生 draw call；
 * - Canvas 渲染器回退：不创建任何 Mesh（地面 `bg/world` 已烘好平面版本）。
 *
 * 深度统一 `WORLD_DEPTH.STRUCTURE`（在妖兽与玩家之下，保持无碰撞纯装饰的定位），
 * 创建顺序按世界 y 从远到近，同深度下近处碑塔自然盖住远处。
 */
import Phaser from 'phaser';
import { WORLD_DEPTH } from '../utils/depth';
import { bakeCanvasTexture } from '../utils/artCache';
import { getSceneryLayout, SCENERY_GROUND_SHADOW } from '../systems/SceneryArt';
import {
  PAGODA_LAYERS, STELE_VARIANTS,
  getPagodaStackAtlas, getSteleStackAtlas,
  drawPagodaStackAtlas, drawSteleStackAtlas,
  PAGODA_STACK_ATLAS_KEY, STELE_STACK_ATLAS_KEY,
  STACK_PITCH_SIN, STACK_PITCH_COS, perspectiveScaleForDepthOffset,
  type StackAtlasSpec,
} from './PropStackArt';

const YAW_RANGE_DEG = 46;
/** 反比透视参考深度（世界 px）：s = D / (D − Δy)，可见 540 高度上下缘约 0.88× ~ 1.17× */
const PERSP_REF_DEPTH = 1900;
const PERSP_DY_LIMIT = 360;
const VIEW_REF_X = 460;
const CULL_MARGIN = 240;

interface StackItem {
  mesh: Phaser.GameObjects.Mesh;
  verts: Phaser.Geom.Mesh.Vertex[];
  x: number;
  y: number;
  scale: number;
  baseYawDeg: number;
  yawCurDeg: number;
  perspCur: number;
  lastRenderedYawDeg: number;
  lastRenderedPersp: number;
  layerZ: number[];
  hw: number;
  hh: number;
  /** 仅带刻字贴片的碑有：附加四边形在 verts 中的起始下标与参数 */
  decal?: { startIdx: number; w: number; h: number; ySurf: number; zCenter: number };
}

export class SceneryStackGroup {
  private items: StackItem[] = [];
  public readonly enabled: boolean;

  constructor(scene: Phaser.Scene, worldW: number, worldH: number) {
    this.enabled = scene.sys.renderer.type === Phaser.WEBGL && !!scene.add.mesh;
    if (!this.enabled) return;

    const pagSpec = getPagodaStackAtlas();
    const steleSpec = getSteleStackAtlas();
    // 注意：bakeCanvasTexture 内部会在 key 前加 `art/`，必须用它的返回值去取纹理
    const pagTexKey = bakeCanvasTexture(scene, PAGODA_STACK_ATLAS_KEY, pagSpec.width, pagSpec.height,
      (ctx) => drawPagodaStackAtlas(ctx));
    const steleTexKey = bakeCanvasTexture(scene, STELE_STACK_ATLAS_KEY, steleSpec.width, steleSpec.height,
      (ctx) => drawSteleStackAtlas(ctx));

    const layout = getSceneryLayout(worldW, worldH);
    type Pending = { y: number; build: () => void };
    const pending: Pending[] = [];

    for (const p of layout.pagodas) {
      pending.push({
        y: p.y,
        build: () => {
          const scale = p.scale * SCENERY_GROUND_SHADOW.pagoda;
          const item = this.makeMeshItem(
            scene, pagTexKey, p.x, p.y, scale, p.baseYaw,
            pagSpec, 0, pagSpec.variantLayers[0].length, false,
          );
          this.items.push(item);
        },
      });
    }

    for (const st of layout.steles) {
      pending.push({
        y: st.y,
        build: () => {
          const scale = st.scale * SCENERY_GROUND_SHADOW.stele;
          const hasDecal = !!STELE_VARIANTS[st.variant].decal;
          const item = this.makeMeshItem(
            scene, steleTexKey, st.x, st.y, scale, st.baseYaw,
            steleSpec, st.variant, steleSpec.variantLayers[st.variant].length, hasDecal,
          );
          this.items.push(item);
        },
      });
    }

    // 创建顺序 = 显示列表顺序（同 depth 下后面的先画在上层）→ 按世界 y 从远到近排
    pending.sort((a, b) => a.y - b.y);
    for (const p of pending) p.build();

    // 初始先按相机中心摆一次顶点（首帧即便在暂停界面后也能直接看到正确形态）
    this.update(scene.cameras.main, true);
  }

  private makeMeshItem(
    scene: Phaser.Scene, textureKey: string, x: number, y: number, scale: number, baseYawDeg: number,
    spec: StackAtlasSpec, variantIndex: number, layerCount: number, hasDecal: boolean,
  ): StackItem {
    const mesh = scene.add.mesh(x, y, textureKey).setDepth(WORLD_DEPTH.STRUCTURE);
    mesh.hideCCW = false;
    scene.sys.updateList.remove(mesh);

    // 直接由 UV 实际跨度推四边形局部半宽（扣除内缩后的精确模型尺寸，不依赖常量）
    const firstCell = spec.variantLayers[variantIndex][0];
    const hw = ((firstCell.u1 - firstCell.u0) * spec.width) / (2 * spec.ss);
    const hh = ((firstCell.v1 - firstCell.v0) * spec.height) / (2 * spec.ss);
    const verts: number[] = [];
    const uvs: number[] = [];
    const pushQuad = (hx: number, hy: number, u0: number, v0: number, u1: number, v1: number) => {
      verts.push(-hx, -hy, hx, -hy, -hx, hy, hx, -hy, hx, hy, -hx, hy);
      uvs.push(u0, v0, u1, v0, u0, v1, u1, v0, u1, v1, u0, v1);
    };

    const layers = spec.variantLayers[variantIndex];
    const layerZ: number[] = [];
    for (let k = 0; k < layerCount; k++) {
      const c = layers[k];
      pushQuad(hw, hh, c.u0, c.v0, c.u1, c.v1);
      layerZ.push(c.z);
    }

    let decal: StackItem['decal'];
    let decalStart = 0;
    if (hasDecal) {
      const d = STELE_VARIANTS[variantIndex as 0 | 1].decal!;
      const uv = spec.decalUVs[`steleDecal${variantIndex}`];
      decalStart = verts.length / 3;
      pushQuad(d.w / 2, d.h / 2, uv.u0, uv.v0, uv.u1, uv.v1);
      decal = { startIdx: decalStart, w: d.w, h: d.h, ySurf: d.ySurf, zCenter: d.zCenter };
    }

    mesh.addVertices(verts, uvs, undefined, false);
    return {
      mesh,
      verts: mesh.vertices.slice() as Phaser.Geom.Mesh.Vertex[],
      x, y, scale, baseYawDeg,
      yawCurDeg: baseYawDeg,
      perspCur: 1,
      lastRenderedYawDeg: NaN,
      lastRenderedPersp: NaN,
      layerZ,
      hw, hh,
      decal,
    };
  }

  /** 每帧由 GameScene.update 调用：只更新相机附近可见构件，角度稳定后零写入 */
  public update(cam: Phaser.Cameras.Scene2D.Camera, force = false): void {
    if (!this.enabled || this.items.length === 0) return;
    const view = cam.worldView;
    if (!view) return;
    const vx0 = view.x - CULL_MARGIN;
    const vy0 = view.y - CULL_MARGIN;
    const vx1 = view.right + CULL_MARGIN;
    const vy1 = view.bottom + CULL_MARGIN;
    const cx = view.centerX;
    const cy = view.centerY;
    const zoom = Math.max(1, cam.zoom || 1);

    const sinP = STACK_PITCH_SIN;
    const cosP = STACK_PITCH_COS;

    for (const it of this.items) {
      const inRange = it.x >= vx0 && it.x <= vx1 && it.y >= vy0 && it.y <= vy1;
      if (!inRange) {
        if (it.mesh.visible) it.mesh.setVisible(false);
        continue;
      }
      if (!it.mesh.visible) it.mesh.setVisible(true);

      const dxNorm = Math.max(-1, Math.min(1, (it.x - cx) / VIEW_REF_X));
      // 世界 y 越大越靠近镜头（depth 越小）→ 倍率越大；越靠上越远 → 倍率越小
      const dyClamped = Math.max(-PERSP_DY_LIMIT, Math.min(PERSP_DY_LIMIT, it.y - cy));
      const targetYaw = it.baseYawDeg + dxNorm * YAW_RANGE_DEG;
      const targetPersp = perspectiveScaleForDepthOffset(dyClamped, PERSP_REF_DEPTH);

      // 阻尼跟随相机，减少快速移动时的硬跳感
      it.yawCurDeg += (targetYaw - it.yawCurDeg) * 0.22;
      it.perspCur += (targetPersp - it.perspCur) * 0.22;

      if (!force
        && Math.abs(it.yawCurDeg - it.lastRenderedYawDeg) < 0.04
        && Math.abs(it.perspCur - it.lastRenderedPersp) < 0.0015) {
        continue;
      }
      it.lastRenderedYawDeg = it.yawCurDeg;
      it.lastRenderedPersp = it.perspCur;

      const yaw = (it.yawCurDeg * Math.PI) / 180;
      const cosA = Math.cos(yaw), sinA = Math.sin(yaw);
      const pm = it.perspCur;
      const s = it.scale * pm;
      const verts = it.verts;
      const nLayers = it.layerZ.length;

      for (let k = 0; k < nLayers; k++) {
        const zOff = it.layerZ[k] * cosP;
        const base = k * 6;
        for (let j = 0; j < 6; j++) {
          const lx = j === 0 || j === 2 || j === 5 ? -it.hw : it.hw;
          const ly = j === 0 || j === 1 || j === 3 ? -it.hh : it.hh;
          // 与 stackProjectPoint 同式：整体等比乘 pm（锚点在地面基座 it.x,it.y）
          const ux = lx * cosA - ly * sinA;
          const uy = (lx * sinA + ly * cosA) * sinP - zOff;
          const v = verts[base + j];
          v.vx = ux * s;
          v.vy = uy * s;
        }
      }

      if (it.decal) {
        const d = it.decal;
        const hwD = d.w / 2, hhD = d.h / 2;
        for (let j = 0; j < 6; j++) {
          const lx = j === 0 || j === 2 || j === 5 ? -hwD : hwD;
          const ly = j === 0 || j === 1 || j === 3 ? -hhD : hhD;
          // UV 顶 (v0) 对应 ly=-hhD → 模型高度 zCenter - ly（向上）
          const px = lx;
          const py = d.ySurf;
          const pz = d.zCenter - ly;
          const ux = px * cosA - py * sinA;
          const uy = (px * sinA + py * cosA) * sinP - pz * cosP;
          const v = verts[d.startIdx + j];
          v.vx = ux * s;
          v.vy = uy * s;
        }
      }

      // 对齐屏幕物理像素，降低多层边缘相对抖动
      it.mesh.setPosition(Math.round(it.x * zoom) / zoom, Math.round(it.y * zoom) / zoom);
    }
  }

  public getDebugInfo(): { enabled: boolean; totalMeshes: number; visibleMeshes: number; layers: number } {
    return {
      enabled: this.enabled,
      totalMeshes: this.items.length,
      visibleMeshes: this.items.reduce((n, it) => n + (it.mesh.visible ? 1 : 0), 0),
      layers: PAGODA_LAYERS,
    };
  }

  public destroy(): void {
    for (const it of this.items) it.mesh.destroy();
    this.items.length = 0;
  }
}
