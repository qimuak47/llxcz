/**
 * 妖兽矢量美术（烘焙用）
 *
 * 与 `PlayerArt` 同一套语言：纸本水墨 + 单一墨线勾边 + 明度阶梯。
 *
 * 之所以从 `Enemy.ts` 抽出来：四套造型加起来四百多行纯绘制代码，
 * 混在行为逻辑里既难改也难对比（每次调整都要在 600 行里定位）。
 *
 * 造型原则（见 docs/老雷幸存者-美术缺陷复查与修改计划.md P1-02）：
 *   玩家要在 0.3 秒内判断「该躲谁」，靠的是**剪影**与**主色**，不是细节。
 *   因此四种妖兽在三个维度上互相拉开，任缺一项都会退回「一团浅色 + 两耳」：
 *     1. 轮廓：矮胖长耳 / 瘦长锯齿 / 低伏 S 形 / 宽翼；
 *     2. 主色：暖白 / 冷灰蓝 / 深绿 / 深紫（明度阶梯两两差 ≥ 12%）；
 *     3. 附加：红眼绒尾 / 竖脊前爪 / 鳞纹信子 / 翼膜骨架。
 *
 * 全部为**不透明填充**：`addInkOutline` 会按 alpha > 205 二值化剪影，
 * 任何 alpha < 0.8 的部件都会被排除在墨线之外（表现为边缘缺一段墨）。
 * 需要「半透明感」时用两层不透明色叠出，而不是真的调低 alpha。
 */
import Phaser from 'phaser';

import type { Element } from '../systems/ElementSystem';
import { ELEMENT_COLORS } from '../systems/ElementSystem';
import type { EnemyKind } from './Enemy';

const TAU = Math.PI * 2;

/** 纹理画布边长：需覆盖耳朵 / 翅膀 / 尖刺 / 五行点的最大外扩 */
export function enemyArtSize(radius: number): number {
  return Math.ceil((radius * 1.5 + 22) * 2);
}

/** 每种妖兽的肤色（美术用色，与 COLORS 里的 UI 语义色分开） */
interface Skin {
  base: number;
  light: number;
  dark: number;
  /** 眼睛 */
  eye: number;
}

const SKIN: Record<EnemyKind, Skin> = {
  // 暖白：比纸面再亮一档，靠墨线与红眼抓住视线
  rabbit: { base: 0xe8e4dc, light: 0xf8f5ee, dark: 0xc4bbaa, eye: 0xb3261e },
  // 冷灰蓝：比原 0x90a4ae 压暗 25%，与纸面拉开明度差
  wolf: { base: 0x6b7c8a, light: 0x8ba0b0, dark: 0x3f4a54, eye: 0xff5252 },
  // 深绿：降一档，避免与「木行」的翠绿语义混淆。
  // 0x4e8f4a 的 Y=0.218 与灵狼 0x6b7c8a 的 Y=0.194 只差 10.9%，灰度下会塌成同一个灰，
  // 整体再压一档到 Y=0.153 才够 12%（顺带把「深色妖兽压在纸面上」的对比提到 3.5:1）。
  snake: { base: 0x3f7a3c, light: 0x5c9c57, dark: 0x223f21, eye: 0xffd54f },
  // 深紫：近黑紫，翼膜压得更暗才读得出「膜」
  bat: { base: 0x8e3f9e, light: 0xb06ec0, dark: 0x4a1e57, eye: 0xffd54f },
  // 水青：明度 Y≈0.287，卡在妖兔(0.778)与灵狼(0.194)之间，
  // 与两侧都拉开 30%+，四个近色妖兽不再是"一片中等灰"。
  crab: { base: 0x5f9ab0, light: 0x8fc2d4, dark: 0x35657a, eye: 0xfff176 },
  // 赭金：Y≈0.479，是全套里第二亮的，只有妖兔比它亮 —— 远距先看到"金色一团"。
  owl: { base: 0xd9b44a, light: 0xf0d488, dark: 0x8f6f22, eye: 0xff5252 },
  // 苔绿：Y≈0.229，比石蟒(0.153)亮一档，且体型是蹲坐的宽三角，剪影不会混。
  toad: { base: 0x7d8a3f, light: 0xa3ad63, dark: 0x4a541f, eye: 0xffd54f },
  boss: { base: 0x1f1a1f, light: 0x3a3040, dark: 0x0d0a0e, eye: 0xffd54f },
};

// ==================== 几何小工具 ====================

type Pt = { x: number; y: number };

/**
 * 沿线段展开的锥形四边形（根部宽 w0、尖端宽 w1）。
 *
 * 用于耳朵 / 尾巴 / 爪子 / 尖刺 —— Graphics 的 `lineStyle` 线宽在整条 path 上恒定，
 * 画不出「根粗尖细」；而 Canvas 变换（`save`/`rotateCanvas`）在
 * `generateTexture` 的 Canvas 渲染器里不保证生效，所以一律用解析法线自己算点。
 */
function tapered(x1: number, y1: number, x2: number, y2: number, w0: number, w1: number): Pt[] {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  return [
    { x: x1 + nx * w0 * 0.5, y: y1 + ny * w0 * 0.5 },
    { x: x2 + nx * w1 * 0.5, y: y2 + ny * w1 * 0.5 },
    { x: x2 - nx * w1 * 0.5, y: y2 - ny * w1 * 0.5 },
    { x: x1 - nx * w0 * 0.5, y: y1 - ny * w0 * 0.5 },
  ];
}

/** 把一串「中心线 + 半宽」展开成闭合多边形（根部粗、尖端细的带状体） */
function bandPolygon(pts: { x: number; y: number; w: number }[]): Pt[] {
  const left: Pt[] = [];
  const right: Pt[] = [];
  for (let i = 0; i < pts.length; i++) {
    const prev = pts[Math.max(0, i - 1)];
    const next = pts[Math.min(pts.length - 1, i + 1)];
    let dx = next.x - prev.x;
    let dy = next.y - prev.y;
    const len = Math.hypot(dx, dy) || 1;
    dx /= len;
    dy /= len;
    const nx = -dy;
    const ny = dx;
    left.push({ x: pts[i].x + nx * pts[i].w, y: pts[i].y + ny * pts[i].w });
    right.push({ x: pts[i].x - nx * pts[i].w, y: pts[i].y - ny * pts[i].w });
  }
  return [...left, ...right.reverse()];
}

// ==================== 主入口 ====================

/**
 * 绘制妖兽矢量美术。
 * 全部以传入的中心点 cx/cy 为基准（局部坐标），使同一份代码可直接烘焙成纹理。
 * 美术统一「朝右」，向左移动时由调用方 `setFlipX`。
 *
 * @param phase 动画相位 0~1，替代原先以 time 驱动的项
 */
export function drawEnemyArt(
  g: Phaser.GameObjects.Graphics,
  cx: number, cy: number,
  phase: number,
  kind: EnemyKind,
  radius: number,
  element: Element,
): void {
  // 五行标识：脚下元素色地面光环（先画，压在本体之下）。
  //
  // 不用「绕体描边」是因为各妖兽的轮廓伸出量差异很大（兔耳 ~21px、蛇信 ~24px），
  // 圆环会切进头部或被身体遮掉大半；地面光环位置固定、不会被本体遮挡，
  // 翻转时也天然稳定。
  if (element !== 'none') {
    const elColor = ELEMENT_COLORS[element];
    const gw = radius * 2.1;
    const gh = radius * 0.8;
    const gy = cy + radius * 0.72;
    g.fillStyle(elColor, 0.22);
    g.fillEllipse(cx, gy, gw, gh);
    g.lineStyle(1.4, elColor, 0.75);
    g.strokeEllipse(cx, gy, gw, gh);
  }

  switch (kind) {
    case 'rabbit': drawRabbit(g, cx, cy, phase, radius); break;
    case 'snake': drawSnake(g, cx, cy, phase, radius); break;
    case 'wolf': drawWolf(g, cx, cy, phase, radius); break;
    case 'bat': drawBat(g, cx, cy, phase, radius); break;
    case 'crab': drawCrab(g, cx, cy, phase, radius); break;
    case 'owl': drawOwl(g, cx, cy, phase, radius); break;
    case 'toad': drawToad(g, cx, cy, phase, radius); break;
    case 'boss': drawBoss(g, cx, cy, phase, radius); break;
  }

  // 五行徽记：**已移除**。
  //
  // 旧版在右上角固定画一个半径 6px 的实心球 —— 在 r=9~13 的小妖兽身上，
  // 它和头部一样大，正好盖住最容易辨认的部位，四种妖兽因此都成了
  // 「一团颜色 + 一颗大球」。而它要传达的属性信息，脚下那圈元素色光环
  // 已经全程可见（且不会被本体遮挡、翻转时也稳定），徽记纯属重复。
  //
  // 少一个标记、多一个可辨认的剪影，对「0.3 秒判断该躲谁」更有利。
}

// ==================== 妖兔：矮胖 + 长直耳 ====================

function drawRabbit(g: Phaser.GameObjects.Graphics, cx: number, cy: number, phase: number, r: number): void {
  const s = SKIN.rabbit;
  const breathe = Math.sin(phase * TAU) * 0.5;

  // 后腿团（先画，被身体压住一半，形成前后关系）
  g.fillStyle(s.dark, 1);
  g.fillEllipse(cx - r * 0.46, cy + r * 0.42, r * 1.22, r * 1.1);

  // 躯干：矮胖，宽 > 高
  g.fillStyle(s.base, 1);
  g.fillEllipse(cx + r * 0.04, cy + r * 0.16 + breathe * 0.4, r * 1.56, r * 1.36);
  // 腹部受光（右下），把圆团顶出体积
  g.fillStyle(s.light, 1);
  g.fillEllipse(cx + r * 0.3, cy + r * 0.5 + breathe * 0.4, r * 0.94, r * 0.74);
  // 背脊暗部（左上）
  g.fillStyle(s.dark, 1);
  g.fillEllipse(cx - r * 0.52, cy - r * 0.24 + breathe * 0.4, r * 0.7, r * 0.62);

  // 耳朵（长直，耳高 ≈ 体高 1.0）：后耳略短且暗，前耳长且亮
  g.fillStyle(s.dark, 1);
  g.fillPoints(tapered(cx + r * 0.46, cy - r * 0.62, cx + r * 0.2, cy - r * 1.92, r * 0.38, r * 0.24), true);
  g.fillStyle(s.base, 1);
  g.fillPoints(tapered(cx + r * 0.78, cy - r * 0.66, cx + r * 0.74, cy - r * 2.02, r * 0.4, r * 0.24), true);
  // 耳内粉色（窄一圈，同样不透明）
  g.fillStyle(0xf2b8a8, 1);
  g.fillPoints(tapered(cx + r * 0.78, cy - r * 0.78, cx + r * 0.75, cy - r * 1.84, r * 0.18, r * 0.1), true);

  // 头（偏前上）
  g.fillStyle(s.base, 1);
  g.fillCircle(cx + r * 0.66, cy - r * 0.22, r * 0.58);
  // 口鼻亮部
  g.fillStyle(s.light, 1);
  g.fillEllipse(cx + r * 0.98, cy + r * 0.02, r * 0.62, r * 0.5);

  // 前爪
  g.fillStyle(s.light, 1);
  g.fillEllipse(cx + r * 0.4, cy + r * 0.78, r * 0.62, r * 0.36);
  g.fillEllipse(cx - r * 0.1, cy + r * 0.82, r * 0.56, r * 0.32);

  // 绒球尾（三颗球，比单个圆更像毛）
  g.fillStyle(0xfffdf8, 1);
  g.fillCircle(cx - r * 0.8, cy + r * 0.16, r * 0.3);
  g.fillCircle(cx - r * 0.94, cy + r * 0.42, r * 0.22);
  g.fillCircle(cx - r * 0.66, cy + r * 0.46, r * 0.19);

  // 鼻 / 眼（红眼是唯一的暖色高饱和点，远距即靠它认出妖兔）
  g.fillStyle(0xe08a96, 1);
  g.fillCircle(cx + r * 1.16, cy - r * 0.02, r * 0.11);
  g.fillStyle(s.eye, 1);
  g.fillCircle(cx + r * 0.74, cy - r * 0.34, r * 0.17);
  g.fillStyle(0xffe0dd, 1);
  g.fillCircle(cx + r * 0.79, cy - r * 0.38, r * 0.06);
}

// ==================== 灵狼：瘦长 + 背脊锯齿 ====================

function drawWolf(g: Phaser.GameObjects.Graphics, cx: number, cy: number, phase: number, r: number): void {
  const s = SKIN.wolf;
  const gait = Math.sin(phase * TAU);

  // 尾（后上方扬起；幅度比身体大，是奔跑感的主要来源）
  g.fillStyle(s.dark, 1);
  g.fillPoints(tapered(
    cx - r * 0.92, cy - r * 0.16,
    cx - r * 1.54, cy - r * 0.66 + gait * r * 0.18,
    r * 0.34, r * 0.13,
  ), true);

  // 四条腿：**分开画在身体下方**，不是塞进躯干椭圆里。
  // 侧视剪影里「四根短柱」是四足动物最强的识别特征，比任何细节都有效。
  g.fillStyle(s.dark, 1);
  const legs: [number, number][] = [
    [-r * 0.7, -1], [-r * 0.36, 1], [r * 0.26, -1], [r * 0.54, 1],
  ];
  for (const [lx, dir] of legs) {
    const lift = gait * r * 0.07 * dir;
    g.fillPoints(tapered(
      cx + lx, cy + r * 0.22,
      cx + lx + r * 0.06 * dir, cy + r * 0.66 + lift,
      r * 0.17, r * 0.13,
    ), true);
  }

  // 躯干：长 > 高（瘦长，与妖兔的矮胖互为反相）
  g.fillStyle(s.base, 1);
  g.fillEllipse(cx - r * 0.12, cy - r * 0.06, r * 1.74, r * 0.82);
  // 背脊受光
  g.fillStyle(s.light, 1);
  g.fillEllipse(cx - r * 0.12, cy - r * 0.26, r * 1.42, r * 0.3);
  // 腹部压暗
  g.fillStyle(s.dark, 1);
  g.fillEllipse(cx - r * 0.16, cy + r * 0.16, r * 1.2, r * 0.26);

  // 背脊锯齿 3 枚（涂黑也能认出的特征）
  g.fillStyle(s.dark, 1);
  for (let i = 0; i < 3; i++) {
    const bx = cx - r * 0.62 + i * r * 0.38;
    const by = cy - r * 0.42;
    g.fillTriangle(bx - r * 0.14, by + r * 0.1, bx, by - r * 0.34, bx + r * 0.14, by + r * 0.1);
  }

  // 胸 / 颈（把头和躯干连成一体，否则头像是浮在旁边的球）
  g.fillStyle(s.base, 1);
  g.fillEllipse(cx + r * 0.54, cy - r * 0.16, r * 0.72, r * 0.78);

  // 头 + 长吻（吻部长度是狼与兔的第二个区分点）
  g.fillStyle(s.base, 1);
  g.fillCircle(cx + r * 0.9, cy - r * 0.44, r * 0.36);
  g.fillPoints([
    { x: cx + r * 1.04, y: cy - r * 0.6 },
    { x: cx + r * 1.5, y: cy - r * 0.24 },
    { x: cx + r * 1.02, y: cy - r * 0.12 },
  ], true);
  g.fillStyle(s.dark, 1);
  g.fillCircle(cx + r * 1.46, cy - r * 0.24, r * 0.08);
  // 獠牙
  g.fillStyle(0xf3f0e6, 1);
  g.fillTriangle(
    cx + r * 1.2, cy - r * 0.14,
    cx + r * 1.32, cy - r * 0.14,
    cx + r * 1.25, cy + r * 0.02,
  );

  // 三角耳（两枚，尖朝上后；耳尖是「狼」与「狐/犬」共同的剪影线索）
  g.fillStyle(s.base, 1);
  g.fillTriangle(
    cx + r * 0.66, cy - r * 0.66,
    cx + r * 0.8, cy - r * 1.16,
    cx + r * 0.98, cy - r * 0.62,
  );
  g.fillStyle(s.dark, 1);
  g.fillTriangle(
    cx + r * 0.98, cy - r * 0.62,
    cx + r * 1.1, cy - r * 1.04,
    cx + r * 1.24, cy - r * 0.56,
  );

  // 眼（红，竖条瞳）
  g.fillStyle(s.eye, 1);
  g.fillEllipse(cx + r * 0.98, cy - r * 0.48, r * 0.09, r * 0.15);

  // 吐息线（两段短横，暗示「冷气」）
  g.fillStyle(0xe4ecf2, 1);
  g.fillRect(cx + r * 1.52, cy - r * 0.32, r * 0.26, Math.max(1, r * 0.055));
  g.fillRect(cx + r * 1.54, cy - r * 0.16, r * 0.18, Math.max(1, r * 0.055));
}

// ==================== 石蟒：低伏 S 形 + 鳞纹 + 分叉信子 ====================

function drawSnake(g: Phaser.GameObjects.Graphics, cx: number, cy: number, phase: number, r: number): void {
  const s = SKIN.snake;
  const wave = phase * TAU;

  // 躯干中心线：一个完整正弦周期 = 一个 S。
  // 关键比例（旧版就错在这里）：**体长 2.5r、体厚仅 0.23r**。
  // 旧版把 3 个 8×6 的椭圆并排，厚度接近体长的一半，远看只能读成
  // 「几个气泡连成一排」；细长 + 起伏才是蛇的剪影。
  const x0 = cx - r * 1.5;
  const x1 = cx + r * 0.98;
  const N = 17;
  const spine: { x: number; y: number; w: number }[] = [];
  for (let i = 0; i < N; i++) {
    const t = i / (N - 1);
    spine.push({
      x: x0 + (x1 - x0) * t,
      // 前段起伏成 S，末端抬头（-t² 项），蛇头因此高过身体
      y: cy + r * 0.16
        + Math.sin(t * Math.PI * 2.1 - wave * 0.9) * r * 0.26 * Math.sin(t * Math.PI * 0.9)
        - t * t * r * 0.5,
      w: r * (0.07 + 0.16 * t),
    });
  }

  // 躯体：一条连续带（单个多边形 → 不会出现分段接缝）
  g.fillStyle(s.dark, 1);
  g.fillPoints(bandPolygon(spine.map(p => ({ ...p, w: p.w + r * 0.05 }))), true);
  g.fillStyle(s.base, 1);
  g.fillPoints(bandPolygon(spine), true);
  // 背脊受光：沿中心线上侧压一条更细更亮的带
  g.fillStyle(s.light, 1);
  g.fillPoints(bandPolygon(spine.map(p => ({ x: p.x, y: p.y - p.w * 0.36, w: p.w * 0.3 }))), true);

  // 背部 4 段鳞纹：垂直躯干的短横条，节律均匀才读作「一节一节」
  g.fillStyle(s.dark, 1);
  for (let i = 0; i < 4; i++) {
    const idx = 5 + i * 3;
    const p = spine[Math.min(idx, N - 3)];
    const q = spine[Math.min(idx + 1, N - 2)];
    const dx = q.x - p.x;
    const dy = q.y - p.y;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;
    g.fillPoints(tapered(
      p.x - nx * p.w * 0.85, p.y - ny * p.w * 0.85,
      p.x + nx * p.w * 0.85, p.y + ny * p.w * 0.85,
      Math.max(1.3, r * 0.12), Math.max(1.3, r * 0.12),
    ), true);
  }

  // 头：楔形（后宽前窄），明显大于躯干断面
  const head = spine[N - 1];
  const hx = head.x + r * 0.1;
  const hy = head.y;
  g.fillStyle(s.base, 1);
  g.fillPoints([
    { x: hx - r * 0.16, y: hy - r * 0.24 },
    { x: hx + r * 0.3, y: hy - r * 0.2 },
    { x: hx + r * 0.46, y: hy + r * 0.02 },
    { x: hx + r * 0.28, y: hy + r * 0.2 },
    { x: hx - r * 0.16, y: hy + r * 0.24 },
  ], true);
  g.fillStyle(s.light, 1);
  g.fillEllipse(hx + r * 0.02, hy - r * 0.11, r * 0.4, r * 0.14);

  // 眼（黄底 + 竖瞳）
  g.fillStyle(s.eye, 1);
  g.fillCircle(hx + r * 0.12, hy - r * 0.06, r * 0.09);
  g.fillStyle(0x120c06, 1);
  g.fillRect(hx + r * 0.11, hy - r * 0.12, Math.max(1, r * 0.035), r * 0.12);

  // 分叉信子（蛇类独有，且是唯一的高饱和红）
  const tx = hx + r * 0.46;
  const flick = Math.sin(wave) * r * 0.05;
  g.lineStyle(Math.max(1, r * 0.07), 0xd32f2f, 1);
  g.beginPath();
  g.moveTo(tx, hy);
  g.lineTo(tx + r * 0.2, hy + flick);
  g.strokePath();
  g.beginPath();
  g.moveTo(tx + r * 0.2, hy + flick);
  g.lineTo(tx + r * 0.36, hy - r * 0.11 + flick);
  g.moveTo(tx + r * 0.2, hy + flick);
  g.lineTo(tx + r * 0.36, hy + r * 0.11 + flick);
  g.strokePath();
}

// ==================== 妖蝠：宽翼 + 翼膜骨架 ====================

function drawBat(g: Phaser.GameObjects.Graphics, cx: number, cy: number, phase: number, r: number): void {
  const s = SKIN.bat;
  const flap = Math.sin(phase * TAU);

  // ---- 翼膜：三段扇形（外缘三处凹口，读作「膜」而不是「三角板」）----
  // 翼展 = 2 × 2.4r ≈ 体高的 2.6 倍，远距也能一眼认出「张开的翅膀」。
  const span = r * 2.4;
  const tipY = -r * 0.9 - flap * r * 0.55;
  const shoulderX = r * 0.28;
  const shoulderY = -r * 0.1;

  for (const dir of [1, -1]) {
    const sx = cx + dir * shoulderX;
    const sy = cy + shoulderY;
    const tx = cx + dir * span;
    const ty = cy + tipY;

    // 膜底色（深一档，先把面积铺出来）
    g.fillStyle(s.dark, 1);
    g.fillPoints([
      { x: sx, y: sy },
      { x: tx, y: ty },
      { x: cx + dir * span * 0.86, y: cy + r * 0.16 - flap * r * 0.2 },
      { x: cx + dir * span * 0.62, y: cy + r * 0.52 },
      { x: cx + dir * span * 0.34, y: cy + r * 0.28 - flap * r * 0.1 },
      { x: cx + dir * shoulderX * 0.6, y: cy + r * 0.4 },
    ], true);

    // 膜亮部（内圈留一条，形成「膜中间薄、边缘厚」的错觉）
    g.fillStyle(s.base, 1);
    g.fillPoints([
      { x: sx, y: sy + r * 0.1 },
      { x: cx + dir * span * 0.9, y: ty + r * 0.34 },
      { x: cx + dir * span * 0.76, y: cy + r * 0.2 - flap * r * 0.16 },
      { x: cx + dir * span * 0.54, y: cy + r * 0.46 },
      { x: cx + dir * span * 0.3, y: cy + r * 0.3 },
    ], true);

    // 骨架：肩 → 翼尖，肩 → 两处凹口（2px，比膜亮一档）
    g.lineStyle(Math.max(1.2, r * 0.13), s.light, 1);
    g.beginPath();
    g.moveTo(sx, sy);
    g.lineTo(tx, ty);
    g.strokePath();
    g.beginPath();
    g.moveTo(sx, sy);
    g.lineTo(cx + dir * span * 0.62, cy + r * 0.52);
    g.moveTo(sx, sy);
    g.lineTo(cx + dir * span * 0.34, cy + r * 0.28 - flap * r * 0.1);
    g.strokePath();
    // 爪钩（翼尖上一枚小弯钩）
    g.lineStyle(Math.max(1, r * 0.1), s.base, 1);
    g.beginPath();
    g.moveTo(tx, ty);
    g.lineTo(tx + dir * r * 0.1, ty + r * 0.16);
    g.strokePath();
  }

  // ---- 身体 ----
  g.fillStyle(s.base, 1);
  g.fillEllipse(cx, cy + r * 0.14, r * 0.82, r * 1.12);
  g.fillStyle(s.light, 1);
  g.fillEllipse(cx, cy + r * 0.1, r * 0.4, r * 0.66);
  // 尾膜
  g.fillStyle(s.dark, 1);
  g.fillPoints(tapered(cx, cy + r * 0.6, cx, cy + r * 1.12, r * 0.5, r * 0.12), true);

  // 头 + 尖耳
  g.fillStyle(s.base, 1);
  g.fillCircle(cx, cy - r * 0.56, r * 0.44);
  g.fillTriangle(
    cx - r * 0.4, cy - r * 0.7,
    cx - r * 0.34, cy - r * 1.16,
    cx - r * 0.1, cy - r * 0.78,
  );
  g.fillTriangle(
    cx + r * 0.4, cy - r * 0.7,
    cx + r * 0.34, cy - r * 1.16,
    cx + r * 0.1, cy - r * 0.78,
  );
  // 眼（黄绿，两只靠近，读作「尖脸」）
  g.fillStyle(s.eye, 1);
  g.fillCircle(cx - r * 0.16, cy - r * 0.6, r * 0.1);
  g.fillCircle(cx + r * 0.16, cy - r * 0.6, r * 0.1);
}

// ==================== 玄水蟹：宽甲壳 + 双钳 + 侧步足 ====================

/**
 * 玄水蟹：横宽剪影（宽 ≈ 体高 2 倍）+ 高举的双钳。
 *
 * 它是全套里唯一的「方形/横向」轮廓，和妖兔的竖长耳、灵狼的横向瘦长、
 * 石蟒的 S 形都不一样：远看是一个扁平的壳 + 两根钳子。
 * 也是唯一的甲壳型肉盾（防御 9），造型要读得出"打不动"。
 */
function drawCrab(g: Phaser.GameObjects.Graphics, cx: number, cy: number, phase: number, r: number): void {
  const s = SKIN.crab;
  const scuttle = Math.sin(phase * TAU);

  // ---- 步足：每侧 3 条，先画（被壳体压住根部）----
  // 关节式：先向外上方抬，再折向下，才像蟹而不是"发丝"。
  g.fillStyle(s.dark, 1);
  for (const dir of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      const lift = scuttle * r * 0.05 * (i % 2 === 0 ? 1 : -1);
      const rootX = cx + dir * r * 0.72;
      const rootY = cy + r * 0.12 + i * r * 0.16;
      const kneeX = cx + dir * (r * 1.18 + i * r * 0.12);
      const kneeY = rootY - r * 0.1 + lift;
      const tipX = cx + dir * (r * 1.42 + i * r * 0.16);
      const tipY = kneeY + r * 0.34;
      g.fillPoints(tapered(rootX, rootY, kneeX, kneeY, r * 0.16, r * 0.12), true);
      g.fillPoints(tapered(kneeX, kneeY, tipX, tipY, r * 0.12, r * 0.05), true);
    }
  }

  // ---- 甲壳：横宽椭圆 + 上缘受光 ----
  // 壳宽 2.1r、高 1.15r，与所有其它妖兽的"竖直/均衡"体型反相。
  g.fillStyle(s.dark, 1);
  g.fillEllipse(cx, cy + r * 0.08, r * 2.18, r * 1.26);
  g.fillStyle(s.base, 1);
  g.fillEllipse(cx, cy, r * 2.06, r * 1.12);
  g.fillStyle(s.light, 1);
  g.fillEllipse(cx - r * 0.06, cy - r * 0.3, r * 1.42, r * 0.4);
  // 壳缘三枚小齿（像不像锯齿不重要，重要的是壳边不平滑）
  g.fillStyle(s.dark, 1);
  for (let i = -1; i <= 1; i++) {
    const bx = cx + i * r * 0.52;
    g.fillTriangle(
      bx - r * 0.12, cy - r * 0.52,
      bx + r * 0.12, cy - r * 0.52,
      bx, cy - r * 0.78,
    );
  }

  // ---- 双钳：肩 → 肘 → 钳口，抬起在壳体前上方 ----
  for (const dir of [-1, 1]) {
    const shoulderX = cx + dir * r * 0.86;
    const shoulderY = cy - r * 0.12;
    const elbowX = cx + dir * r * 1.28;
    const elbowY = cy - r * 0.62 + scuttle * r * 0.06;
    // 上臂
    g.fillStyle(s.dark, 1);
    g.fillPoints(tapered(shoulderX, shoulderY, elbowX, elbowY, r * 0.3, r * 0.2), true);
    // 钳掌（外宽内窄的三角）
    g.fillStyle(s.base, 1);
    g.fillPoints([
      { x: elbowX - dir * r * 0.16, y: elbowY + r * 0.16 },
      { x: elbowX + dir * r * 0.42, y: elbowY - r * 0.1 },
      { x: elbowX + dir * r * 0.3, y: elbowY - r * 0.46 },
      { x: elbowX - dir * r * 0.2, y: elbowY - r * 0.3 },
    ], true);
    // 钳口：两枚尖齿夹出一道缺口（蟹钳的识别点）
    g.fillStyle(s.light, 1);
    g.fillTriangle(
      elbowX + dir * r * 0.16, elbowY - r * 0.34,
      elbowX + dir * r * 0.62, elbowY - r * 0.5,
      elbowX + dir * r * 0.3, elbowY - r * 0.16,
    );
    g.fillTriangle(
      elbowX + dir * r * 0.12, elbowY - r * 0.1,
      elbowX + dir * r * 0.56, elbowY + r * 0.02,
      elbowX + dir * r * 0.26, elbowY - r * 0.26,
    );
  }

  // ---- 眼柄：两根短柱 + 黑珠，从壳前缘顶出来 ----
  g.fillStyle(s.dark, 1);
  g.fillRect(cx - r * 0.3, cy - r * 0.86, Math.max(1.6, r * 0.09), r * 0.34);
  g.fillRect(cx + r * 0.3, cy - r * 0.86, Math.max(1.6, r * 0.09), r * 0.34);
  g.fillStyle(s.eye, 1);
  g.fillCircle(cx - r * 0.26, cy - r * 0.9, r * 0.12);
  g.fillCircle(cx + r * 0.34, cy - r * 0.9, r * 0.12);
  g.fillStyle(0x10131a, 1);
  g.fillCircle(cx - r * 0.26, cy - r * 0.9, r * 0.055);
  g.fillCircle(cx + r * 0.34, cy - r * 0.9, r * 0.055);
}

// ==================== 雷羽枭：圆头 + 角羽 + 收拢的双翼 ====================

/**
 * 雷羽枭：偏「竖直圆润」的鸟形 —— 大头、角羽、收拢的翼。
 *
 * 与妖蝠的区分点是关键：妖蝠是**横向张开**的膜翼（宽 4.8r），枭是**竖直收拢**的羽翼，
 * 再加头顶两枚角羽（蝠没有），即使在同屏也一眼能分出"哪个会飞着放冷箭"。
 */
function drawOwl(g: Phaser.GameObjects.Graphics, cx: number, cy: number, phase: number, r: number): void {
  const s = SKIN.owl;
  const beat = Math.sin(phase * TAU);

  // ---- 尾羽：扇形三片，向后下方 ----
  g.fillStyle(s.dark, 1);
  for (let i = -1; i <= 1; i++) {
    g.fillPoints(tapered(
      cx - r * 0.3, cy + r * 0.5,
      cx - r * (0.86 + Math.abs(i) * 0.12), cy + r * (0.86 + i * 0.16),
      r * 0.26, r * 0.1,
    ), true);
  }

  // ---- 双翼：收拢在体侧，随拍翼微微张合 ----
  for (const dir of [-1, 1]) {
    const spread = r * (0.1 + 0.06 * beat) * dir;
    g.fillStyle(s.dark, 1);
    g.fillPoints([
      { x: cx + dir * r * 0.34, y: cy - r * 0.34 },
      { x: cx + dir * (r * 0.82 + spread), y: cy + r * 0.1 },
      { x: cx + dir * r * 0.66, y: cy + r * 0.78 },
      { x: cx + dir * r * 0.26, y: cy + r * 0.5 },
    ], true);
    // 羽层：两段更亮的窄条，读作"羽毛的分层"
    g.fillStyle(s.base, 1);
    g.fillPoints(tapered(
      cx + dir * r * 0.42, cy - r * 0.14,
      cx + dir * (r * 0.74 + spread), cy + r * 0.5,
      r * 0.2, r * 0.1,
    ), true);
    g.fillStyle(s.light, 1);
    g.fillPoints(tapered(
      cx + dir * r * 0.36, cy - r * 0.06,
      cx + dir * (r * 0.6 + spread), cy + r * 0.3,
      r * 0.08, r * 0.04,
    ), true);
  }

  // ---- 躯干：竖椭圆（鸟的重心在下）----
  g.fillStyle(s.base, 1);
  g.fillEllipse(cx, cy + r * 0.12, r * 1.06, r * 1.34);
  g.fillStyle(s.light, 1);
  g.fillEllipse(cx + r * 0.1, cy + r * 0.3, r * 0.6, r * 0.86);

  // ---- 头：与躯干连成一体的大圆（枭的辨识点：头几乎和身体一样大）----
  g.fillStyle(s.base, 1);
  g.fillCircle(cx, cy - r * 0.78, r * 0.78);
  // 面盘：枭特有的浅色圆盘
  g.fillStyle(s.light, 1);
  g.fillEllipse(cx, cy - r * 0.74, r * 1.06, r * 0.9);

  // ---- 角羽：两枚朝上的小三角（蝠没有，狼的耳朵更靠后）----
  g.fillStyle(s.dark, 1);
  g.fillTriangle(
    cx - r * 0.56, cy - r * 1.16,
    cx - r * 0.34, cy - r * 1.74,
    cx - r * 0.14, cy - r * 1.2,
  );
  g.fillTriangle(
    cx + r * 0.56, cy - r * 1.16,
    cx + r * 0.34, cy - r * 1.74,
    cx + r * 0.14, cy - r * 1.2,
  );

  // ---- 眼：两枚大金环 + 竖瞳（枭眼占比大，是第二个识别点）----
  for (const dir of [-1, 1]) {
    g.fillStyle(s.eye, 1);
    g.fillCircle(cx + dir * r * 0.28, cy - r * 0.8, r * 0.22);
    g.fillStyle(0x1a1206, 1);
    g.fillCircle(cx + dir * r * 0.28, cy - r * 0.8, r * 0.1);
    g.fillStyle(0xfff6d8, 1);
    g.fillCircle(cx + dir * r * 0.33, cy - r * 0.86, r * 0.05);
  }
  // 喙：向下的短三角
  g.fillStyle(0xd98d2b, 1);
  g.fillTriangle(
    cx - r * 0.1, cy - r * 0.62,
    cx + r * 0.1, cy - r * 0.62,
    cx, cy - r * 0.4,
  );

  // ---- 爪：底部两枚 ----
  g.fillStyle(0xd98d2b, 1);
  g.fillTriangle(cx - r * 0.3, cy + r * 0.78, cx - r * 0.12, cy + r * 0.78, cx - r * 0.22, cy + r * 0.98);
  g.fillTriangle(cx + r * 0.12, cy + r * 0.78, cx + r * 0.3, cy + r * 0.78, cx + r * 0.22, cy + r * 0.98);
}

// ==================== 泥沼蟾：蹲坐宽体 + 鼓眼 + 背疣 ====================

/**
 * 泥沼蟾：**蹲坐的宽三角**。
 *
 * 全身体宽 ≈ 1.9r、高 ≈ 1.2r，重心压得比蟹还低，但外形是"前圆后方的坐姿"：
 * 与蟹的横向壳、兔的圆团都不同；两枚鼓眼顶在轮廓线上，是它最好认的一处凸点。
 */
function drawToad(g: Phaser.GameObjects.Graphics, cx: number, cy: number, phase: number, r: number): void {
  const s = SKIN.toad;
  const puff = Math.sin(phase * TAU) * 0.5;

  // ---- 后腿：折叠在体侧（先画，被身体压住）----
  g.fillStyle(s.dark, 1);
  for (const dir of [-1, 1]) {
    g.fillPoints([
      { x: cx + dir * r * 0.5, y: cy + r * 0.16 },
      { x: cx + dir * r * 1.02, y: cy + r * 0.3 },
      { x: cx + dir * r * 0.94, y: cy + r * 0.82 },
      { x: cx + dir * r * 0.4, y: cy + r * 0.72 },
    ], true);
    // 蹼足
    g.fillStyle(s.light, 1);
    g.fillPoints(tapered(
      cx + dir * r * 0.9, cy + r * 0.7,
      cx + dir * r * 1.16, cy + r * 0.94,
      r * 0.24, r * 0.34,
    ), true);
    g.fillStyle(s.dark, 1);
  }

  // ---- 身体：蹲坐的宽椭圆，底部略平 ----
  g.fillStyle(s.dark, 1);
  g.fillEllipse(cx, cy + r * 0.2 + puff * 0.3, r * 1.96, r * 1.3);
  g.fillStyle(s.base, 1);
  g.fillEllipse(cx, cy + r * 0.16 + puff * 0.3, r * 1.84, r * 1.16);
  // 腹部亮面（前下方）
  g.fillStyle(s.light, 1);
  g.fillEllipse(cx + r * 0.08, cy + r * 0.52 + puff * 0.3, r * 1.2, r * 0.52);

  // ---- 背疣：6 枚深色小鼓包，只在背部（上缘）----
  g.fillStyle(s.dark, 1);
  const warts: [number, number][] = [
    [-0.66, -0.2], [-0.3, -0.44], [0.08, -0.5], [0.46, -0.36], [0.72, -0.08], [0.2, -0.14],
  ];
  for (const [wx, wy] of warts) {
    g.fillCircle(cx + r * wx, cy + r * wy + puff * 0.3, r * 0.13);
  }

  // ---- 头：与身体连成一体（前端略隆起的宽口）----
  g.fillStyle(s.base, 1);
  g.fillEllipse(cx + r * 0.12, cy - r * 0.16, r * 1.4, r * 0.82);

  // ---- 鼓眼：两枚凸出轮廓的半球（剪影上的关键凸点）----
  for (const dir of [-1, 1]) {
    g.fillStyle(s.dark, 1);
    g.fillCircle(cx + dir * r * 0.44, cy - r * 0.6, r * 0.34);
    g.fillStyle(s.base, 1);
    g.fillCircle(cx + dir * r * 0.44, cy - r * 0.62, r * 0.28);
    g.fillStyle(s.eye, 1);
    g.fillCircle(cx + dir * r * 0.46, cy - r * 0.64, r * 0.17);
    g.fillStyle(0x12100a, 1);
    g.fillEllipse(cx + dir * r * 0.47, cy - r * 0.64, r * 0.09, r * 0.15);
  }

  // ---- 口：一条横向裂缝，跨度大才像蟾 ----
  g.lineStyle(Math.max(1.2, r * 0.1), s.dark, 1);
  g.beginPath();
  g.moveTo(cx - r * 0.4, cy + r * 0.06);
  g.lineTo(cx + r * 0.62, cy + r * 0.02);
  g.strokePath();
  // 喉部鼓起（鸣囊）
  g.fillStyle(s.light, 1);
  g.fillEllipse(cx + r * 0.24, cy + r * 0.24 + puff * 0.6, r * 0.52, r * 0.34);
}

// ==================== 妖兽统领 ====================

function drawBoss(g: Phaser.GameObjects.Graphics, cx: number, cy: number, phase: number, r: number): void {
  const s = SKIN.boss;
  // 外发光（半透明，会被墨线二值化排除，符合预期：光环不该有墨边）
  g.fillStyle(0x7c1f1f, 0.18);
  g.fillCircle(cx, cy, r + 9);

  // 尖刺（随相位旋转）：先画，被本体压住根部
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU + phase * TAU;
    const x1 = cx + Math.cos(a) * r * 0.94;
    const y1 = cy + Math.sin(a) * r * 0.94;
    const x2 = cx + Math.cos(a) * (r + 11);
    const y2 = cy + Math.sin(a) * (r + 11);
    const nx = -Math.sin(a);
    const ny = Math.cos(a);
    g.fillStyle(0x8c1c1c, 1);
    g.fillTriangle(
      x1 + nx * r * 0.13, y1 + ny * r * 0.13,
      x1 - nx * r * 0.13, y1 - ny * r * 0.13,
      x2, y2,
    );
  }

  // 本体：三层同心（外环 / 主体 / 内芯受光）
  g.fillStyle(s.dark, 1);
  g.fillCircle(cx, cy, r);
  g.fillStyle(s.base, 1);
  g.fillCircle(cx, cy - 1, r * 0.92);
  g.fillStyle(s.light, 1);
  g.fillCircle(cx - r * 0.08, cy - r * 0.12, r * 0.6);

  // 胸甲纹（三道弧）
  g.lineStyle(Math.max(1.4, r * 0.07), 0x6b1010, 1);
  for (let i = 0; i < 3; i++) {
    g.beginPath();
    g.arc(cx, cy + r * 0.2, r * (0.3 + i * 0.16), Math.PI * 1.15, Math.PI * 1.85, false);
    g.strokePath();
  }

  // 眼（金环 + 黑瞳）
  g.fillStyle(s.eye, 1);
  g.fillCircle(cx - r * 0.28, cy - r * 0.16, r * 0.12);
  g.fillCircle(cx + r * 0.28, cy - r * 0.16, r * 0.12);
  g.fillStyle(0x120c06, 1);
  g.fillCircle(cx - r * 0.28, cy - r * 0.16, r * 0.06);
  g.fillCircle(cx + r * 0.28, cy - r * 0.16, r * 0.06);
}
