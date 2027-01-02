/**
 * 顶部首领血条与事件横幅的垂直栅格（纯函数，Phaser-free，便于 A 道单测）。
 *
 * 判据（批次 E）：
 * - 主条（神使/神之手）外框 480×22、内芯 12px；次条（统领）400×18、内芯 10px；端帽外半径 ≤6px。
 * - 文字放在框体正上方独立一行（左名字、右 HP），文字底距框顶 `LABEL_GAP`，不再骑红/黑交界线。
 * - 槽位只避开「水平方向真正重叠」的遮挡物（名牌、天劫牌、debuff 区），常规横屏紧凑、窄屏自动下移。
 * - 横幅顶 = max(viewY + 118, 最低可见血条框底 + 10)，不再写死屏幕中心上方 184。
 */

export interface RectBounds {
  left: number;
  right: number;
  bottom: number;
}

export interface BarSlotPlacement {
  x: number;
  y: number;
  scale: number;
}

export const TARGET_BAR_MAIN = { W: 480, H: 22, CORE_H: 12 } as const;
export const TARGET_BAR_SUB = { W: 400, H: 18, CORE_H: 10 } as const;

/** 标签行底距血条框顶的净距 */
export const TARGET_BAR_LABEL_GAP = 3;
/** 标签行占位高（13px 宋体实际渲染高约 15～16px） */
export const TARGET_BAR_LABEL_H = 16;
/** 相邻两槽框中心的纵向节距 */
export const TARGET_BAR_SLOT_PITCH = 44;
/** 端帽菱形外半径上限 */
export const TARGET_BAR_CAP_RADIUS = 6;
/** 血条与上方被避让 HUD 的净距 */
export const TARGET_BAR_TOP_GAP = 10;

export const TOP_HUD_BANNER_MIN_TOP = 118;
export const TOP_HUD_BANNER_GAP = 10;
/** UIScene 写入最新横幅顶 Y 的 game.registry 键（供 GameScene 的 EventBanner 读取） */
export const TOP_HUD_BANNER_KEY = 'topHudBannerTopY';

export interface TargetBarsLayoutInput {
  viewX: number;
  viewY: number;
  viewW: number;
  bossVisible: boolean;
  /** 主条：神使 / 神之手 */
  envoyVisible: boolean;
  hudRect?: RectBounds | null;
  tribRect?: RectBounds | null;
  debuffRect?: RectBounds | null;
}

export interface TargetBarsLayoutResult {
  boss: BarSlotPlacement;
  envoy: BarSlotPlacement;
  /** 最低可见血条框底的屏幕 Y（无可见条时为 null） */
  bottom: number | null;
  /** 横幅可见区顶边的屏幕 Y */
  bannerTopY: number;
}

function overlapsX(l1: number, r1: number, l2: number, r2: number): boolean {
  return l1 < r2 - 1 && l2 < r1 - 1;
}

/** 框中心到文字顶的局部纵向距离 */
export function labelTopOffsetFromCenter(kind: 'main' | 'sub'): number {
  const H = kind === 'main' ? TARGET_BAR_MAIN.H : TARGET_BAR_SUB.H;
  return H / 2 + TARGET_BAR_LABEL_GAP + TARGET_BAR_LABEL_H;
}

export function computeTargetBarsLayout(input: TargetBarsLayoutInput): TargetBarsLayoutResult {
  const { viewX, viewY, viewW } = input;
  const cx = viewX + viewW / 2;
  const bossScale = Math.min(1, (viewW - 32) / (TARGET_BAR_SUB.W + 24));
  const envoyScale = Math.min(1, (viewW - 28) / (TARGET_BAR_MAIN.W + 24));

  // 主条（神使/神之手）在槽 1，统领在槽 2；只有一条可见时自动占槽 1，不留空档
  const mainFirst = input.envoyVisible;
  const firstKind: 'main' | 'sub' = mainFirst ? 'main' : 'sub';
  const firstSpec = mainFirst ? TARGET_BAR_MAIN : TARGET_BAR_SUB;
  const firstScale = mainFirst ? envoyScale : bossScale;
  const firstHalfW = (firstSpec.W * firstScale) / 2;

  const obstacles = [input.hudRect, input.tribRect, input.debuffRect];
  let textTop = viewY + 40;
  for (const ob of obstacles) {
    if (!ob) continue;
    if (overlapsX(cx - firstHalfW, cx + firstHalfW, ob.left, ob.right)) {
      textTop = Math.max(textTop, ob.bottom + TARGET_BAR_TOP_GAP);
    }
  }

  const slot1Y = textTop + labelTopOffsetFromCenter(firstKind);
  const slot2Y = slot1Y + TARGET_BAR_SLOT_PITCH;

  const envoyPos: BarSlotPlacement = {
    x: cx,
    y: mainFirst ? slot1Y : slot2Y,
    scale: envoyScale,
  };
  const bossPos: BarSlotPlacement = {
    x: cx,
    y: mainFirst ? slot2Y : slot1Y,
    scale: bossScale,
  };

  let bottom: number | null = null;
  if (input.envoyVisible) bottom = envoyPos.y + (TARGET_BAR_MAIN.H * envoyScale) / 2;
  if (input.bossVisible) {
    const b = bossPos.y + (TARGET_BAR_SUB.H * bossScale) / 2;
    bottom = bottom === null ? b : Math.max(bottom, b);
  }

  const bannerTopY = bottom !== null
    ? Math.max(viewY + TOP_HUD_BANNER_MIN_TOP, bottom + TOP_HUD_BANNER_GAP)
    : viewY + TOP_HUD_BANNER_MIN_TOP;

  return { boss: bossPos, envoy: envoyPos, bottom, bannerTopY };
}
