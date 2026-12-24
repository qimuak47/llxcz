/**
 * 石塔 / 碑身 · Sprite Stacking 切片模型与图集（Phaser-free）。
 *
 * 与 `GodHandStackArt.ts` 同一套投影约定：
 * - 模型坐标：x 向右，y 为地面纵深（+y 朝镜头/南），z 为离地高度（向上为正）；
 * - 每层横截面画在图集格里（正交、未压扁），下方多画一段 `wall` 高度的侧壁厚度带；
 * - 运行时按 `uy = (x*sinA + y*cosA)*sinP - z*cosP` 把层四边形底→顶叠放，并绕 z 轴 yaw 转向；
 * - 侧壁厚度 `wall` 与切片间距 dz 满足 `wall*sinP = dz*cosP*WALL_MUL`，因此旋转 yaw 或整体缩放 pitch 倍率时都不会露缝。
 *
 * 防「等高线条纹」：普通塔身/碑身切片只画极淡的侧壁接缝线，墨线集中在台基与密檐挑檐的上下沿。
 */

export const STACK_PITCH_DEG = 32;
const PHI = (STACK_PITCH_DEG * Math.PI) / 180;
const SIN_P = Math.sin(PHI);
const COS_P = Math.cos(PHI);

export const STACK_SCENERY_ART_VERSION = 'v3';

type Pt = [number, number];

export interface PropSliceIsland {
  pts: Pt[];
  fill: string;
  wall: string;
  strokeAlpha: number;
}

/** 45° 菱形（模型平面里的正方形）带切角 → 8 点多边形 */
function diamondPoly(r: number, chamfer = 0.1): Pt[] {
  const c = r * chamfer;
  const k = r - c;
  return [
    [-c, -k], [c, -k], [k, -c], [k, c],
    [c, k], [-c, k], [-k, c], [-k, -c],
  ];
}

/** 横平竖直矩形（碑身板）带切角 */
function rectPoly(hx: number, hy: number, chamfer = 1.4): Pt[] {
  return [
    [-hx + chamfer, -hy], [hx - chamfer, -hy], [hx, -hy + chamfer], [hx, hy - chamfer],
    [hx - chamfer, hy], [-hx + chamfer, hy], [-hx, hy - chamfer], [-hx, -hy + chamfer],
  ];
}

function circlePoly(r: number, n = 14): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    out.push([Math.cos(a) * r, Math.sin(a) * r]);
  }
  return out;
}

const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));

/** 平移模型截面（断碑顶部的斜断口用） */
function shiftPoly(pts: Pt[], dx: number): Pt[] {
  return dx === 0 ? pts : pts.map(([x, y]): Pt => [x + dx, y]);
}

/** 石塔 / 碑身色板（cross-section fill 为顶面/层片色，wall 为侧壁厚度带色） */
export interface StackStonePalette {
  body: string; bodyWall: string;
  eave: string; eaveWall: string;
  eaveLip: string; eaveLipWall: string;
  eaveTop: string;
  plinth: string; plinthWall: string;
  spire: string; spireWall: string;
  breakTop: string;
  inkRgb: string; // 'r,g,b'
}

/** 青灰系三档候选 + 旧暖褐灰（对照用） */
export const STACK_PALETTES: Record<'cyanLight' | 'cyanMid' | 'cyanDeep' | 'warmLegacy', StackStonePalette> = {
  // 浅青灰：更靠近宣纸明度，清淡文气
  cyanLight: {
    body: '#90a5a8', bodyWall: '#627c81',
    eave: '#a2b6b9', eaveWall: '#698288', eaveLip: '#678085', eaveLipWall: '#3b5056',
    eaveTop: '#b8c8ca',
    plinth: '#bccbcb', plinthWall: '#70888d',
    spire: '#cdd8d8', spireWall: '#7b9398',
    breakTop: '#c4d2d3',
    inkRgb: '28,42,46',
  },
  // 中青灰（默认）：冷暖对比适中，青石灰在宣纸上最挺
  cyanMid: {
    body: '#7b9295', bodyWall: '#50696e',
    eave: '#8da4a7', eaveWall: '#577075', eaveLip: '#50666b', eaveLipWall: '#2d4045',
    eaveTop: '#a4b8ba',
    plinth: '#a9b9ba', plinthWall: '#5c7377',
    spire: '#bac7c7', spireWall: '#677e82',
    breakTop: '#b2c1c2',
    inkRgb: '24,36,40',
  },
  // 深黛青：更沉稳压场，剪影对比最强
  cyanDeep: {
    body: '#627d82', bodyWall: '#3d565c',
    eave: '#769297', eaveWall: '#435e64', eaveLip: '#3c565d', eaveLipWall: '#22363c',
    eaveTop: '#93aeb2',
    plinth: '#8ea7ab', plinthWall: '#49656b',
    spire: '#a4babd', spireWall: '#526e74',
    breakTop: '#9cb5b8',
    inkRgb: '18,30,35',
  },
  // 旧暖褐灰（仅对照预览）
  warmLegacy: {
    body: '#827b6c', bodyWall: '#575145',
    eave: '#98907e', eaveWall: '#565044', eaveLip: '#6f685a', eaveLipWall: '#3e392f',
    eaveTop: '#aba391',
    plinth: '#9d9685', plinthWall: '#565044',
    spire: '#bdb5a2', spireWall: '#6d675b',
    breakTop: '#aba391',
    inkRgb: '43,38,29',
  },
};

export const DEFAULT_STACK_PALETTE: StackStonePalette = STACK_PALETTES.cyanMid;

interface Seg {
  z0: number;
  z1: number;
  kind: 'plinth' | 'body' | 'eave' | 'spire' | 'slab';
  r0: number;
  r1: number;
  depthScale?: number; // 碑类用：截面 y 半深相对 r 的比例
}

// ==================== 石塔模型 ====================

export const PAGODA_LAYERS = 44;
const PAGODA_CELL = 90; // 设计像素方格（容纳最大 r≈32 + 余量）

const PAGODA_SEGS: Seg[] = (() => {
  const segs: Seg[] = [];
  let z = 0;
  const push = (h: number, kind: Seg['kind'], r0: number, r1 = r0) => {
    segs.push({ z0: z, z1: z + h, kind, r0, r1 });
    z += h;
  };
  push(5, 'plinth', 31.5);
  push(5, 'plinth', 26.2);
  const bodyR = [19.5, 15.2, 11.8, 9.0];
  const bodyH = [13, 12, 11, 10];
  const roofH = [7, 6.5, 6, 5.5];
  for (let i = 0; i < 4; i++) {
    push(bodyH[i], 'body', bodyR[i]);
    const nextR = i < 3 ? bodyR[i + 1] * 1.12 : 6.2;
    push(roofH[i], 'eave', bodyR[i] * 1.52, nextR);
  }
  push(5, 'plinth', 6.0);
  push(15, 'spire', 3.2, 1.8);
  return segs;
})();

export const PAGODA_Z_MAX = PAGODA_SEGS[PAGODA_SEGS.length - 1].z1;

export function pagodaSliceAt(z: number, pal: StackStonePalette = DEFAULT_STACK_PALETTE): PropSliceIsland {
  for (const s of PAGODA_SEGS) {
    if (z >= s.z0 && z <= s.z1) {
      const t = clamp01((z - s.z0) / Math.max(0.001, s.z1 - s.z0));
      if (s.kind === 'spire') {
        // 塔刹：刹杆 + 两道收分宝珠节
        const bead = Math.exp(-Math.pow((t - 0.28) / 0.14, 2)) * 0.9 + Math.exp(-Math.pow((t - 0.68) / 0.12, 2)) * 0.65;
        const r = (s.r0 + (s.r1 - s.r0) * t) + bead;
        return { pts: circlePoly(r, 12), fill: pal.spire, wall: pal.spireWall, strokeAlpha: 0.22 };
      }
      const r = s.r0 + (s.r1 - s.r0) * t;
      if (s.kind === 'eave') {
        const isLip = t < 0.18;
        return {
          pts: diamondPoly(r, 0.09),
          fill: isLip ? pal.eaveLip : t > 0.8 ? pal.eaveTop : pal.eave,
          wall: isLip ? pal.eaveLipWall : pal.eaveWall,
          strokeAlpha: isLip ? 0.9 : t > 0.8 ? 0.6 : 0.28,
        };
      }
      if (s.kind === 'body') {
        return { pts: diamondPoly(r, 0.12), fill: pal.body, wall: pal.bodyWall, strokeAlpha: 0.2 };
      }
      return { pts: diamondPoly(r, 0.1), fill: pal.plinth, wall: pal.plinthWall, strokeAlpha: 0.72 };
    }
  }
  return { pts: circlePoly(0.01), fill: pal.plinth, wall: pal.plinthWall, strokeAlpha: 0 };
}

// ==================== 碑类模型 ====================

export type SteleVariant = 0 | 1 | 2 | 3;

export interface SteleVariantSpec {
  segments: Seg[];
  zMax: number;
  layers: number;
  /** 正面刻字贴片（可选），贴在碑身前表面 */
  decal?: { kind: 'inscribe' | 'broken'; w: number; h: number; ySurf: number; zCenter: number };
}

export const STELE_VARIANTS: Record<SteleVariant, SteleVariantSpec> = (() => {
  const build = (variant: SteleVariant): SteleVariantSpec => {
    const segs: Seg[] = [];
    let z = 0;
    const pushRect = (h: number, hx0: number, hy: number, hx1 = hx0) => {
      segs.push({ z0: z, z1: z + h, kind: 'slab', r0: hx0, r1: hx1, depthScale: hy / hx0 });
      z += h;
    };
    const pushBox = (h: number, hx: number, hy: number) => {
      segs.push({ z0: z, z1: z + h, kind: 'plinth', r0: hx, r1: hx, depthScale: hy / hx });
      z += h;
    };

    if (variant === 3) {
      pushBox(8.5, 21, 11);
      pushBox(3.5, 15.5, 7.5);
      return { segments: segs, zMax: z, layers: 6 };
    }
    if (variant === 2) {
      // 半埋：浅土座 + 短碑身
      pushBox(3, 19, 10);
      pushRect(18, 13.5, 4.8, 12);
      return { segments: segs, zMax: z, layers: 11 };
    }
    // 完整碑座
    pushBox(8, 21, 11);
    pushBox(3, 15.5, 7.5);

    if (variant === 1) {
      // 断碑：碑身在较低处斜断（顶部段偏移 + 收窄形成斜茬）
      pushRect(15, 14.2, 4.8, 13.8);
      pushRect(6.5, 13.5, 4.6, 8.5);
      return {
        segments: segs, zMax: z, layers: 16,
        decal: { kind: 'broken', w: 19, h: 13, ySurf: 5.25, zCenter: 20 },
      };
    }
    // 0：残字碑（圆首由碑顶两段收窄 + 刻字贴片的碑额弧线共同表现）
    pushRect(27, 14.2, 4.8, 13.8);
    pushRect(5.5, 13.5, 4.6, 9.2);
    return {
      segments: segs, zMax: z, layers: 21,
      decal: { kind: 'inscribe', w: 21, h: 23, ySurf: 5.25, zCenter: 28.5 },
    };
  };
  return { 0: build(0), 1: build(1), 2: build(2), 3: build(3) };
})();

/** 断碑顶部偏移表（斜断口方向） */
function steleSliceOffsetX(variant: SteleVariant, z: number): number {
  if (variant !== 1) return 0;
  const spec = STELE_VARIANTS[1];
  const t = clamp01((z - (spec.zMax - 6.5)) / 6.5);
  return -t * 3.2;
}

export function steleSliceAt(variant: SteleVariant, z: number, pal: StackStonePalette = DEFAULT_STACK_PALETTE): PropSliceIsland {
  const spec = STELE_VARIANTS[variant];
  for (const s of spec.segments) {
    if (z >= s.z0 && z <= s.z1) {
      const t = clamp01((z - s.z0) / Math.max(0.001, s.z1 - s.z0));
      const hx = s.r0 + (s.r1 - s.r0) * t;
      const hy = hx * (s.depthScale ?? 0.35);
      const dx = steleSliceOffsetX(variant, z);
      if (s.kind === 'plinth') {
        return { pts: shiftPoly(rectPoly(hx, hy, 1.8), dx), fill: pal.plinth, wall: pal.plinthWall, strokeAlpha: 0.7 };
      }
      // 碑身：中调石面，切角小；断口顶两片稍亮
      const isBreakTop = variant === 1 && z > spec.zMax - 4.5;
      return {
        pts: shiftPoly(rectPoly(hx, hy, 1.1), dx),
        fill: isBreakTop ? pal.breakTop : pal.body,
        wall: pal.bodyWall,
        strokeAlpha: isBreakTop ? 0.55 : 0.2,
      };
    }
  }
  return { pts: rectPoly(0.01, 0.01), fill: '#7e7768', wall: pal.bodyWall, strokeAlpha: 0 };
}

// ==================== 图集 UV 布局 ====================

export interface StackAtlasSpec {
  width: number;
  height: number;
  ss: number;
  cellW: number;
  cellH: number;
  /** 每个变体对应的一组层 UV 与 z 值；石塔只用 index 0（传 4 层塔统一模型） */
  variantLayers: Array<Array<{ z: number; u0: number; v0: number; u1: number; v1: number }>>;
  decalUVs: Record<string, { u0: number; v0: number; u1: number; v1: number }>;
  pitchDeg: number;
}

const PAD_PX = 2; // 图集纹理像素内缩，防串格
const WALL_MUL = 2.15; // 侧壁厚度余量系数（覆盖 |yaw| ≤ 57° 的视差转角不露缝）

function buildAtlasSpec(
  cellW: number, cellH: number, cols: number,
  groups: Array<Array<{ z: number }>>,
  decals: Array<{ key: string; square?: boolean }>,
): StackAtlasSpec {
  const ss = 1.5;
  const cellsPerGroup: Array<Array<{ u0: number; v0: number; u1: number; v1: number }>> = [];
  let cursor = 0;
  const nextRect = (): { x: number; y: number } => {
    const idx = cursor++;
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    return { x: col * cellW, y: row * cellH };
  };

  const groupsOut: StackAtlasSpec['variantLayers'] = groups.map((g) => {
    const list: Array<{ z: number; u0: number; v0: number; u1: number; v1: number }> = [];
    // 先占位，分配统一在 decals 之后算 rows 才能定死图集宽高
    list.length = g.length;
    return list;
  });

  const groupUVs: Array<Array<{ u0: number; v0: number; u1: number; v1: number }>> = [];
  for (const g of groups) {
    const arr: Array<{ u0: number; v0: number; u1: number; v1: number }> = [];
    for (let i = 0; i < g.length; i++) {
      const r = nextRect();
      arr.push({ u0: r.x, v0: r.y, u1: r.x + cellW, v1: r.y + cellH });
    }
    groupUVs.push(arr);
  }

  const decalRects: Record<string, { u0: number; v0: number; u1: number; v1: number }> = {};
  for (const d of decals) {
    const r = nextRect();
    decalRects[d.key] = { u0: r.x, v0: r.y, u1: r.x + cellW, v1: r.y + cellH };
  }

  const rows = Math.ceil(cursor / cols);
  const width = cols * cellW * ss;
  const height = rows * cellH * ss;
  const norm = (r: { u0: number; v0: number; u1: number; v1: number }) => ({
    u0: (r.u0 * ss + PAD_PX) / width,
    v0: (r.v0 * ss + PAD_PX) / height,
    u1: (r.u1 * ss - PAD_PX) / width,
    v1: (r.v1 * ss - PAD_PX) / height,
  });

  for (let gi = 0; gi < groups.length; gi++) {
    groupsOut[gi] = groups[gi].map((g, i) => ({ z: g.z, ...norm(groupUVs[gi][i]) }));
  }

  const decalUVs: Record<string, { u0: number; v0: number; u1: number; v1: number }> = {};
  for (const [k, r] of Object.entries(decalRects)) {
    if (decals.find((d) => d.key === k)?.square) {
      // 正方形 UV：取格中央正方形区域，画圆/刻字不会按格宽高比拉变形
      const cx = (r.u0 + r.u1) * 0.5;
      const cy = (r.v0 + r.v1) * 0.5;
      const half = Math.min(cellW, cellH) * 0.5 - 1;
      decalUVs[k] = norm({ u0: cx - half, v0: cy - half, u1: cx + half, v1: cy + half });
    } else {
      decalUVs[k] = norm(r);
    }
  }

  return { width, height, ss, cellW, cellH, variantLayers: groupsOut, decalUVs, pitchDeg: STACK_PITCH_DEG };
}

let cachedPagodaAtlas: StackAtlasSpec | null = null;
let cachedSteleAtlas: StackAtlasSpec | null = null;

export function getPagodaStackAtlas(): StackAtlasSpec {
  if (cachedPagodaAtlas) return cachedPagodaAtlas;
  const dz = PAGODA_Z_MAX / PAGODA_LAYERS;
  const zs = Array.from({ length: PAGODA_LAYERS }, (_, k) => ({ z: (k + 0.5) * dz }));
  cachedPagodaAtlas = buildAtlasSpec(PAGODA_CELL, PAGODA_CELL, 7, [zs], []);
  return cachedPagodaAtlas;
}

export function getSteleStackAtlas(): StackAtlasSpec {
  if (cachedSteleAtlas) return cachedSteleAtlas;
  const groups: Array<Array<{ z: number }>> = [];
  const decals: Array<{ key: string; square?: boolean }> = [];
  for (const v of [0, 1, 2, 3] as SteleVariant[]) {
    const spec = STELE_VARIANTS[v];
    const dz = spec.zMax / spec.layers;
    const zs = Array.from({ length: spec.layers }, (_, k) => ({ z: (k + 0.5) * dz }));
    groups.push(zs);
    if (spec.decal) decals.push({ key: `steleDecal${v}`, square: true });
  }
  cachedSteleAtlas = buildAtlasSpec(56, 44, 6, groups, decals);
  return cachedSteleAtlas;
}

// ==================== 图集绘制 ====================

function drawSliceIsland(ctx: CanvasRenderingContext2D, isl: PropSliceIsland, wall: number, inkRgb: string): void {
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  if (wall > 0) {
    ctx.beginPath();
    isl.pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y + wall) : ctx.lineTo(x, y + wall)));
    ctx.closePath();
    ctx.fillStyle = isl.wall;
    ctx.fill();
  }
  ctx.beginPath();
  isl.pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
  ctx.closePath();
  ctx.fillStyle = isl.fill;
  ctx.fill();
  ctx.strokeStyle = `rgba(${inkRgb},${isl.strokeAlpha})`;
  ctx.lineWidth = isl.strokeAlpha > 0.5 ? 1.15 : 0.7;
  ctx.stroke();
}

function drawInscribeDecal(ctx: CanvasRenderingContext2D, broken: boolean, inkRgb: string): void {
  // 在正方形局部坐标 [-32, 32] 内绘制，UV 已取正方形格心
  ctx.save();
  ctx.scale(1, 1);
  ctx.strokeStyle = `rgba(${inkRgb},0.84)`;
  ctx.fillStyle = `rgba(${inkRgb},0.88)`;
  ctx.lineWidth = 2.6;
  ctx.lineCap = 'round';
  if (!broken) {
    ctx.beginPath();
    ctx.arc(0, -15, 13, Math.PI * 1.12, Math.PI * 1.88);
    ctx.stroke();
    for (const colX of [-11, 4]) {
      for (let row = 0; row < 4; row++) {
        const yy = -6 + row * 10;
        const h = row === 3 && colX > 0 ? 5 : 6.5;
        ctx.fillRect(colX, yy, 5.2, h);
      }
    }
  } else {
    for (const colX of [-10, 4]) {
      for (let row = 0; row < 2; row++) {
        ctx.fillRect(colX, -8 + row * 10, 5, 6);
      }
    }
  }
  ctx.restore();
}

export function drawPagodaStackAtlas(
  ctx: CanvasRenderingContext2D, pal: StackStonePalette = DEFAULT_STACK_PALETTE,
): void {
  const spec = getPagodaStackAtlas();
  const dz = PAGODA_Z_MAX / PAGODA_LAYERS;
  const wall = dz * (COS_P / SIN_P) * WALL_MUL;
  for (let k = 0; k < PAGODA_LAYERS; k++) {
    const cell = spec.variantLayers[0][k];
    const uMid = ((cell.u0 + cell.u1) * 0.5) * spec.width;
    const vMid = ((cell.v0 + cell.v1) * 0.5) * spec.height;
    ctx.save();
    ctx.translate(uMid, vMid);
    ctx.scale(spec.ss, spec.ss);
    drawSliceIsland(ctx, pagodaSliceAt(cell.z, pal), wall, pal.inkRgb);
    ctx.restore();
  }
}

export function drawSteleStackAtlas(
  ctx: CanvasRenderingContext2D, pal: StackStonePalette = DEFAULT_STACK_PALETTE,
): void {
  const spec = getSteleStackAtlas();
  for (let v = 0; v < 4; v++) {
    const stSpec = STELE_VARIANTS[v as SteleVariant];
    const dz = stSpec.zMax / stSpec.layers;
    const wall = dz * (COS_P / SIN_P) * WALL_MUL;
    for (const cell of spec.variantLayers[v]) {
      const uMid = ((cell.u0 + cell.u1) * 0.5) * spec.width;
      const vMid = ((cell.v0 + cell.v1) * 0.5) * spec.height;
      ctx.save();
      ctx.translate(uMid, vMid);
      ctx.scale(spec.ss, spec.ss);
      drawSliceIsland(ctx, steleSliceAt(v as SteleVariant, cell.z, pal), wall, pal.inkRgb);
      ctx.restore();
    }
  }
  const drawDecalCell = (key: string, broken: boolean) => {
    const uMid = ((spec.decalUVs[key].u0 + spec.decalUVs[key].u1) * 0.5) * spec.width;
    const vMid = ((spec.decalUVs[key].v0 + spec.decalUVs[key].v1) * 0.5) * spec.height;
    ctx.save();
    ctx.translate(uMid, vMid);
    ctx.scale(spec.ss, spec.ss);
    const half = Math.min(spec.cellW, spec.cellH) * 0.5 - 1;
    ctx.scale(half / 32, half / 32);
    drawInscribeDecal(ctx, broken, pal.inkRgb);
    ctx.restore();
  };
  drawDecalCell('steleDecal0', false);
  drawDecalCell('steleDecal1', true);
}

/** 供 Mesh 初始化使用的图集 key 常量 */
export const PAGODA_STACK_ATLAS_KEY = `propStack/pagodaAtlas-${STACK_SCENERY_ART_VERSION}`;
export const STELE_STACK_ATLAS_KEY = `propStack/steleAtlas-${STACK_SCENERY_ART_VERSION}`;

/** 投影参考常量导出（Mesh 计算共享同一俯角） */
export const STACK_PITCH_SIN = SIN_P;
export const STACK_PITCH_COS = COS_P;

/**
 * 透视缩放倍率（唯一来源）：模型深度 `depth = refDepth − dyWorld`，`s = refDepth / depth`。
 * dyWorld 为构件相对视野中心的世界 y 偏移：越小（越靠屏幕上方/远方）depth 越大、s 越小；
 * 越大（越靠屏幕下方/近处）depth 越小、s 越大 —— 严格与深度成反比。
 */
export function perspectiveScaleForDepthOffset(dyWorld: number, refDepth: number): number {
  return refDepth / Math.max(1, refDepth - dyWorld);
}

/**
 * 把一层四边形的模型局部坐标 (lx, ly) 投到屏幕（相对构件锚点，未乘构件自身 scale）。
 * perspScale 为反比透视倍率，对旋转后的 X 与 Y 统一缩放（XYZ 同步等比，不做单向拉伸）。
 */
export function stackProjectPoint(
  lx: number, ly: number, z: number, yawRad: number, perspScale: number,
): { x: number; y: number } {
  const cosA = Math.cos(yawRad);
  const sinA = Math.sin(yawRad);
  return {
    x: (lx * cosA - ly * sinA) * perspScale,
    y: ((lx * sinA + ly * cosA) * SIN_P - z * COS_P) * perspScale,
  };
}
