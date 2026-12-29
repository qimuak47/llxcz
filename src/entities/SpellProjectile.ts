/**
 * 五行法术投射物
 * - 玩家金行庚金剑气：穿透+中毒
 * - 弟子御剑/符箓：敌方投射物
 * - 神使五行攻击：金飞剑/木符箓/水散弹/火锥形燃烧/土石柱
 */
import Phaser from 'phaser';
import { Element, ELEMENT_COLORS } from '../systems/ElementSystem';

import { COLORS } from '../utils/colors';
import { WORLD_DEPTH } from '../utils/depth';
import { boltAuraTexture } from '../systems/SpellFx';
import { bakeArt, bakeCanvasTexture } from '../utils/artCache';

import { BASE_PROJECTILE_HIT_RADIUS, ICE_NEEDLE_HIT_RADIUS, BOUNCE_SWORD } from '../systems/SpellConstants';
import type { DamageSource } from '../systems/DamageStats';

/** 投射物默认的圆形判定半径（纹理 1×1，半径即判定半径） */
const BASE_HIT_RADIUS = BASE_PROJECTILE_HIT_RADIUS;
/**
 * 法术弹体的默认寿命（秒）。
 * 2 → 3：敌方神使 / 精英的弹速普遍只有 250~500，2 秒在玩家拉开距离时
 * 会在半空到期（看起来像"不攻击"）。寿命与出屏边距一起放宽。
 */
const DEFAULT_LIFE = 3.0;
/** 定身寒针判定半径：由 SpellConstants 统一提供，避免运行时与实体各存一份 */
export { ICE_NEEDLE_HIT_RADIUS };

/**
 * 弹体造型。
 *
 * **单帧**：只依赖飞行方向，烘 1 张 + `setRotation(angle2)`；
 * **多帧**：动画来自 `flightTime`，烘 8 帧轮播（`floor(flightTime * fps) % frames`）。
 *
 * 全部造型都走纹理之后，这个类不再持有 Graphics —— 万剑归宗 100 发时
 * 场上不会再出现 100 个逐帧重绘的 Graphics。
 */
type BoltArtKind =
  | 'sword' | 'spike' | 'earthblade' | 'fan' | 'feather' | 'needle' | 'jade' | 'crossbow'
  | 'flame' | 'bigice' | 'bubble' | 'enemywater'
  | 'fireball' | 'pillar' | 'bouncesword' | 'volley' | 'scythe' | 'halberd'
  | 'ancientJian' | 'cyanTalisman';

/**
 * 弹体纹理画布边长（单帧造型）。
 *
 * 取 96 而不是贴合造型：`isBigSword` 会把同一张纹理放大 3 倍（剑身 30 → 90px），
 * 画布太小时放大后会明显糊边。
 */
const BOLT_ART_SIZE = 96;

/** 多帧动画的帧数：8 帧足以让旋转 / 振翅读起来连续，纹理量也可控 */
const BOLT_ANIM_FRAMES = 8;

// ===== 纯色几何造型（Graphics 档）=====
// 武器类造型（宝剑 / 弩箭 / 尖刺 / 夏山刃 / 羽扇 / 冷羽 / 寒针 / 青玉剑）已整体迁到
// 文件下方的 Canvas2D 档 —— 它们需要渐变与软边微光，`generateTexture` 做不到。
// 这批留在 Graphics 档的是「本来就没有细节可丢」的元素弹体与特效弹体，
// 纯色反而更干净、烘焙也更快。

// ===== B 档造型绘制（多帧动画）=====
// 约定与 A 档一致：局部坐标、朝向 +x。`t ∈ [0,1)` 是**动画周期内的相位**，
// 「周期」取造型自身的视觉对称周期（三瓣火焰 120°、六块岩环 60°），
// 这样 8 帧就能均匀铺满一整圈，不会因为对称性出现反向跳帧。

/** 火焰弹：大光晕 + 亮核（半径脉动交给运行时 setScale） */
function drawFlameArt(g: Phaser.GameObjects.Graphics, cx: number, cy: number, color: number): void {
  g.fillStyle(color, 0.5);
  g.fillCircle(cx, cy, 30);
  g.fillStyle(color, 0.9);
  g.fillCircle(cx, cy, 20);
  g.fillStyle(COLORS.LIGHTNING, 1);
  g.fillCircle(cx, cy, 12);
}

/** 巨大黑色冰晶 */
function drawBigIceArt(g: Phaser.GameObjects.Graphics, cx: number, cy: number): void {
  g.fillStyle(COLORS.BLACK, 0.4);
  g.fillCircle(cx, cy, 30);
  g.fillStyle(COLORS.BLACK, 0.8);
  g.fillCircle(cx, cy, 22);
  g.fillStyle(0x1a237e, 1);
  g.fillCircle(cx, cy, 15);
  g.fillStyle(COLORS.INFO, 0.6);
  g.fillCircle(cx - 5, cy - 5, 6);
  g.fillStyle(COLORS.WHITE, 0.4);
  g.fillCircle(cx - 7, cy - 7, 3);
}

/** 丽塔水泡：蓝色泡泡 + 高光（脉动交给运行时 setScale） */
function drawBubbleArt(g: Phaser.GameObjects.Graphics, cx: number, cy: number): void {
  g.fillStyle(COLORS.INFO, 0.3);
  g.fillCircle(cx, cy, 22);
  g.fillStyle(COLORS.INFO, 0.6);
  g.fillCircle(cx, cy, 16);
  g.lineStyle(2, COLORS.WHITE, 0.8);
  g.strokeCircle(cx, cy, 18);
  g.fillStyle(COLORS.WHITE, 0.7);
  g.fillCircle(cx - 5, cy - 5, 4);
}

/** 敌方水弹：黑色圆形水弹 */
function drawEnemyWaterArt(g: Phaser.GameObjects.Graphics, cx: number, cy: number): void {
  g.fillStyle(0x1a237e, 0.5);
  g.fillCircle(cx, cy, 14);
  g.fillStyle(COLORS.BLACK, 0.9);
  g.fillCircle(cx, cy, 10);
  g.fillStyle(COLORS.INFO, 0.6);
  g.fillCircle(cx - 3, cy - 3, 3);
}

/** 火焰漩涡弹：翻滚的三瓣外焰 + 明亮火核（三瓣 120° 对称 ⇒ 一个周期 = 120°） */
function drawFireballArt(g: Phaser.GameObjects.Graphics, cx: number, cy: number, _color: number, t: number): void {
  const r = 22;
  const rot = t * (Math.PI * 2 / 3);
  g.fillStyle(ELEMENT_COLORS.fire, 0.3);
  for (let i = 0; i < 3; i++) {
    const a = rot + (i / 3) * Math.PI * 2;
    g.fillCircle(cx + Math.cos(a) * r * 0.55, cy + Math.sin(a) * r * 0.55, r * 0.62);
  }
  g.fillStyle(ELEMENT_COLORS.fire, 0.85);
  g.fillCircle(cx, cy, r * 0.62);
  g.fillStyle(COLORS.LIGHTNING, 0.9);
  g.fillCircle(cx, cy, r * 0.34);
  g.fillStyle(COLORS.WHITE, 1);
  g.fillCircle(cx, cy, r * 0.16);
}

/** 石柱：6 块岩块绕心旋转（6 块 60° 对称 ⇒ 一个周期 = 60°） */
function drawPillarArt(g: Phaser.GameObjects.Graphics, cx: number, cy: number, color: number, t: number): void {
  const rot = t * (Math.PI / 3);
  g.fillStyle(color, 0.3);
  g.fillCircle(cx, cy, 48);  // 光晕与碰撞体一致
  g.fillStyle(color, 0.6);
  g.fillCircle(cx, cy, 36);
  g.fillStyle(color, 1);
  for (let i = 0; i < 6; i++) {
    const a = rot + (i / 6) * Math.PI * 2;
    g.fillCircle(cx + Math.cos(a) * 16, cy + Math.sin(a) * 16, 14);
  }
  g.fillStyle(0x6d4c41, 1);
  g.fillCircle(cx, cy, 12);
  g.fillStyle(0x8d6e63, 0.8);
  g.fillCircle(cx - 5, cy - 4, 6);
  g.fillCircle(cx + 6, cy + 3, 5);
}

/**
 * 回旋炎波：旋转的三瓣火轮 + 白热核 + 火星拖尾。
 *
 * 拖尾沿**飞行反方向**（局部 -x）落三粒，横向摆动按同一相位折算 ——
 * 整体随 `angle2` 旋转后，"尾巴在后面"自动成立。
 */
function drawBounceSwordArt(g: Phaser.GameObjects.Graphics, cx: number, cy: number, _color: number, t: number): void {
  const period = Math.PI * 2 / 3;
  const rot = t * period;
  // 旋转角速度 17 rad/s ⇒ 用同一相位反推出这一帧对应的飞行时间
  const ft = rot / 17;

  g.fillStyle(ELEMENT_COLORS.fire, 0.14);
  g.fillCircle(cx, cy, 22);
  g.fillStyle(0xffb74d, 0.22);
  g.fillCircle(cx, cy, 15);

  // 火星拖尾：沿 -x 掉三粒，横向随旋转摆动（读得出"在烧"）
  for (let i = 0; i < 3; i++) {
    const tt = 0.4 + i * 0.28;
    const wob = Math.sin(ft * 14 + i * 2.1) * 4;
    g.fillStyle(i === 0 ? 0xffd54f : ELEMENT_COLORS.fire, 0.5 - i * 0.12);
    g.fillCircle(cx - 24 * tt, cy + wob, 3.2 - i * 0.7);
  }

  // 三瓣焰舌：外层暗红打厚度，内层亮橙提亮度
  g.fillStyle(0xd84315, 0.9);
  g.fillCircle(cx, cy, 9);
  for (let i = 0; i < 3; i++) {
    const a = rot + (i / 3) * Math.PI * 2;
    const reach = 17 + Math.sin(ft * 10 + i * 2.1) * 2.5;
    const bx = cx + Math.cos(a) * 4;
    const by = cy + Math.sin(a) * 4;
    const nx = -Math.sin(a) * 5;
    const ny = Math.cos(a) * 5;
    g.fillStyle(0xd84315, 0.95);
    g.fillTriangle(
      cx + Math.cos(a) * reach, cy + Math.sin(a) * reach,
      bx + nx, by + ny, bx - nx, by - ny,
    );
    g.fillStyle(0xffa726, 0.95);
    g.fillTriangle(
      cx + Math.cos(a) * (reach - 2), cy + Math.sin(a) * (reach - 2),
      bx + nx * 0.55, by + ny * 0.55, bx - nx * 0.55, by - ny * 0.55,
    );
  }
  // 内焰 + 白热核
  g.fillStyle(0xffb74d, 0.9);
  g.fillCircle(cx, cy, 7);
  g.fillStyle(0xfff3c4, 0.95);
  g.fillCircle(cx, cy, 4.5);
  g.fillStyle(COLORS.WHITE, 1);
  g.fillCircle(cx, cy, 2.2);
}

/**
 * 千机飞刃：双叶十字飞刃 + 金色中轴 + 风痕拖尾。
 *
 * 为什么不复用默认宝剑：3 秒一轮、每轮 3~10 枚齐射，细剑身在怪潮里
 * 会和庚金剑气糊成一片，玩家读不出「这一波飞出来几枚」。这里给它
 * **更宽的中段（±5）+ 两片横翼（±13）**，横向投影是普通飞剑的三倍。
 *
 * 横翼开合（`sin(flightTime * 26) * 1.2`）是唯一的动画，一个周期即完整开合。
 */
function drawVolleyArt(g: Phaser.GameObjects.Graphics, cx: number, cy: number, _color: number, t: number): void {
  const flap = Math.sin(t * Math.PI * 2) * 1.2;

  // 风痕：远端更淡更宽，近端收窄（1100 px/s 的弹体靠它读速度）
  g.lineStyle(7, COLORS.ELEMENT_METAL, 0.12);
  g.lineBetween(cx - 46, cy, cx - 10, cy);
  g.lineStyle(2.5, COLORS.ELEMENT_METAL, 0.32);
  g.lineBetween(cx - 30, cy, cx - 8, cy);

  // 剑身：先描墨线再填亮色（浅色主体必须有一条墨线，否则在宣纸底上融掉）
  const tipX = cx + 22;
  const baseX = cx - 13;
  const shoulderX = cx + 3;
  for (const s of [1, -1]) {
    g.fillStyle(COLORS.BLACK, 0.85);
    g.fillTriangle(tipX, cy, shoulderX, cy + 6.5 * s, baseX, cy);
    g.fillStyle(COLORS.ENEMY_RABBIT, 1);
    g.fillTriangle(tipX, cy, shoulderX, cy + 5 * s, baseX + 1.5, cy);
  }
  // 中脊高光
  g.lineStyle(1.6, COLORS.WHITE, 0.92);
  g.lineBetween(baseX, cy, tipX, cy);

  // 横翼：左右各一片短刃，飞行中轻微开合（读的是「十字」而不是「一根」）
  for (const s of [1, -1]) {
    const outY = cy + s * (13 + flap);
    g.fillStyle(COLORS.BLACK, 0.8);
    g.fillTriangle(cx + 5, cy, cx - 6, cy, cx, outY + s * 1.5);
    g.fillStyle(COLORS.ENEMY_RABBIT, 0.95);
    g.fillTriangle(cx + 4, cy, cx - 5, cy, cx, outY);
  }

  // 金心 + 高光：整枚飞刃的视觉重心
  g.fillStyle(COLORS.TEXT_GOLD, 1);
  g.fillCircle(cx, cy, 3.2);
  g.fillStyle(COLORS.WHITE, 1);
  g.fillCircle(cx + 1.2, cy, 1.4);
}

/** 造型规格：尺寸、帧数、动画频率、绘制回调 */
interface BoltArtSpec {
  /** 画布边长 */
  size: number;
  /** 帧数；1 = 静态 */
  frames: number;
  /**
   * 纹理轮播帧率。由「视觉周期」换算：`frames / 周期秒数`。
   * 多帧造型必须按**对称周期**计，用整圈算会出现反向跳帧。
   */
  fps: number;
  /** 按五行取色（只有石柱的光晕依赖元素色） */
  tintByElement?: boolean;
  /** Graphics 绘制（纯色填充 / 描边）。与 `drawCtx` 二选一，同时存在时走 Canvas2D */
  draw?: (g: Phaser.GameObjects.Graphics, cx: number, cy: number, color: number, t: number) => void;
  /**
   * Canvas2D 绘制（渐变 / 软边微光 / 圆角矩形）。
   *
   * 坐标原点同样是画布中心，但拿到的是 2D 上下文，绘制指令按**绝对像素**写。
   * 武器这类需要「金属体积感」的造型都走这条；纯色几何仍可用 `draw`。
   */
  drawCtx?: (ctx: Ctx2D, cx: number, cy: number, color: number, t: number) => void;
}

/**
 * 神之手金行「方天画戟」（v0.9.9，替换原来的飞剑造型）。
 *
 * 造型口径：朝 +x 绘制，长杆贯穿弹体中心（剑类造型只在中心一小段），
 * 这样 1300~840 px/s 的高速下读起来是「一根枪捅过来」而不是「一枚小图标在飞」。
 * 主色仍取传入的弹体色（金行 = 金），戟尖与月牙用白色提亮。
 */
function drawHalberdArt(
  g: Phaser.GameObjects.Graphics, cx: number, cy: number, color: number,
): void {
  const tailX = cx - 30;
  const tipX = cx + 34;
  // 长杆：深木色打底 + 浅棕高光，粗一点才撑得住 2.2 倍放大
  g.lineStyle(6, 0x4e342e, 1);
  g.lineBetween(tailX, cy, tipX - 14, cy);
  g.lineStyle(2, 0x8d6e63, 1);
  g.lineBetween(tailX, cy, tipX - 14, cy);
  // 戟尖（白刃）
  g.fillStyle(COLORS.WHITE, 1);
  g.fillTriangle(tipX, cy, tipX - 16, cy - 6, tipX - 16, cy + 6);
  // 单侧月牙（上侧，朝 +x 张开）：外弧 18 / 内弧 12，比剑格更宽的轮廓
  const bx = cx + 4;
  const R = 18;
  const r = 13;
  const pts: Phaser.Types.Math.Vector2Like[] = [];
  const seg = 10;
  for (let i = 0; i <= seg; i++) {
    const a = -Math.PI / 2 + (Math.PI / 2) * (i / seg);
    pts.push({ x: bx + Math.cos(a) * R + 6, y: cy + Math.sin(a) * R });
  }
  for (let i = seg; i >= 0; i--) {
    const a = -Math.PI / 2 + (Math.PI / 2) * (i / seg);
    pts.push({ x: bx + Math.cos(a) * r + 10, y: cy + Math.sin(a) * r + 3 });
  }
  // 月牙本体用白刃色：金底 + 金月牙会糊成一团（截图验证过），
  // 金色只留在「戟杆包箍」上做点缀。
  g.fillStyle(COLORS.WHITE, 1);
  g.fillPoints(pts, true);
  // 月牙刃口冷白高光
  for (let i = 0; i < seg; i++) {
    const a1 = -Math.PI / 2 + (Math.PI / 2) * (i / seg);
    const a2 = -Math.PI / 2 + (Math.PI / 2) * ((i + 1) / seg);
    g.lineBetween(bx + Math.cos(a1) * R + 6, cy + Math.sin(a1) * R,
      bx + Math.cos(a2) * R + 6, cy + Math.sin(a2) * R);
  }
  // 红缨（杆首）
  g.lineStyle(3, 0xc62828, 0.95);
  for (let i = 0; i < 3; i++) {
    const dy = (i - 1) * 4;
    g.lineBetween(cx - 8, cy + dy, cx - 17, cy + dy * 1.8);
  }
  // 杆尾配重 + 杆首包箍（金色点缀）
  g.fillStyle(COLORS.TEXT_GOLD, 1);
  g.fillCircle(tailX, cy, 3);
  g.fillStyle(color, 1);
  g.fillCircle(cx + 2, cy, 3);
}

/**
 * 神之手金行「白镰」：旋转的白色新月刃（v0.9.8）。
 *
 * 新月是「外弧 + 内弧（圆心沿本地 -x 偏移）」两段点列拼出的多边形，
 * 旋转靠**逐点算角度**而不是 canvas 变换 —— 与同文件其它多帧造型同一写法，
 * 不依赖 `translateCanvas/rotateCanvas` 在烘焙管线里的行为。
 */
function drawScytheArt(
  g: Phaser.GameObjects.Graphics, cx: number, cy: number, _color: number, t: number,
): void {
  const rot = t * Math.PI * 2;
  const R = 31;          // 外弧半径
  const r = 26;          // 内弧半径
  const off = 10;        // 内弧圆心沿 -x 的偏移：决定新月「厚度」
  const span = 1.28;     // 半张角（弧度）
  const seg = 14;

  const pts: Phaser.Types.Math.Vector2Like[] = [];
  for (let i = 0; i <= seg; i++) {
    const a = -span + (2 * span * i) / seg + rot;
    pts.push({ x: cx + Math.cos(a) * R, y: cy + Math.sin(a) * R });
  }
  const c2x = cx - Math.cos(rot) * off;
  const c2y = cy - Math.sin(rot) * off;
  for (let i = seg; i >= 0; i--) {
    const a = -span + (2 * span * i) / seg + rot;
    pts.push({ x: c2x + Math.cos(a) * r, y: c2y + Math.sin(a) * r });
  }

  // 外层淡光晕：让白刃压得住金色背景
  g.fillStyle(COLORS.WHITE, 0.12);
  g.fillCircle(cx, cy, R + 6);
  // 刃身
  g.fillStyle(COLORS.WHITE, 1);
  g.fillPoints(pts, true);
  // 刃口冷蓝高光：沿外弧再描一道，读起来是「金属反光」而不是纯白饼
  g.lineStyle(2, 0xbbdefb, 0.85);
  for (let i = 0; i < seg; i++) {
    const a1 = -span + (2 * span * i) / seg + rot;
    const a2 = -span + (2 * span * (i + 1)) / seg + rot;
    g.lineBetween(
      cx + Math.cos(a1) * R, cy + Math.sin(a1) * R,
      cx + Math.cos(a2) * R, cy + Math.sin(a2) * R,
    );
  }
  // 刀毂
  g.fillStyle(COLORS.WHITE, 0.95);
  g.fillCircle(cx, cy, 4);
  g.fillStyle(COLORS.TEXT_GOLD, 0.9);
  g.fillCircle(cx, cy, 2);
}

// ===== Canvas2D 武器造型 =====
//
// 这一档为什么不再用 Graphics：`bakeArt` 走 `generateTexture`，只能纯色填充 + 描边，
// 于是早期武器全靠「一个大 alpha 0.1~0.4 的白色实心圆」冒充光晕 —— 边缘硬切，
// 在宣纸底上读起来就是一团糊。换成 Canvas2D 后可以用线性渐变做金属体积、
// 用极小的径向渐变做尖端反光、用细墨线勾轮廓，同样的占屏面积下细节量高一个档。
//
// 三条纪律（踩过的坑）：
//   1. **先填充后描边**。反过来墨线会被填充盖掉，造型立刻回到「一团色块」；
//   2. 光晕只留「尖端反光」这一种，半径 ≤ 6px。大半径的柔光在宣纸底上就是污渍，
//      远看等于把形状糊掉；
//   3. 轮廓至少 0.9px 墨线。武器是 20~60px 的小物件，没有墨线就没有剪影。
//
// 与 Graphics 档的约定完全一致：局部坐标、中心 cx/cy、**朝 +x** 绘制。

type Ctx2D = CanvasRenderingContext2D;

/** 颜色整数 + alpha → css 字符串 */
function css(c: number, a = 1): string {
  return `rgba(${(c >> 16) & 0xff},${(c >> 8) & 0xff},${c & 0xff},${a})`;
}

/** 墨线：整套武器统一的轮廓色与线宽（比妖兽的 1.3 细一点，武器是小物件） */
const INK = 'rgba(28,18,8,0.92)';
const INK_W = 1.15;

/** 按点列画多边形：**先填充再描边**，顺序错了墨线会被盖掉 */
function poly(ctx: Ctx2D, pts: number[][], fill?: string | CanvasGradient,
  stroke: string | null = INK, lw = INK_W): void {
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
  ctx.closePath();
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw; ctx.lineJoin = 'round'; ctx.stroke(); }
}

/** 圆头短线：武器上的杆 / 脊 / 高光都用它 */
function line(ctx: Ctx2D, x1: number, y1: number, x2: number, y2: number,
  color: string, w: number): void {
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.strokeStyle = color;
  ctx.lineWidth = w;
  ctx.lineCap = 'round';
  ctx.stroke();
}

/** 尖端反光：半径很小（≤6px）的径向渐变，只负责「刃口有光」，不负责「发光」 */
function glint(ctx: Ctx2D, x: number, y: number, r: number, color: number, alpha: number): void {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, css(color, alpha));
  g.addColorStop(0.5, css(color, alpha * 0.4));
  g.addColorStop(1, css(color, 0));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
}

/**
 * 中式长剑（v1.1.18 重画）。
 *
 * 上一版是「短而肥的银白剑身 + 十字护手 + 圆剑首」，读起来是西洋短剑/权杖，
 * 不像中式剑。这次按汉剑的四个特征重画，缺一个就不「中式」：
 *   1. **剑身细长**：全长 34px、最宽处半宽 3.3，八分之一落在剑尖，收势要缓；
 *   2. **双刃带中脊**：上缘亮、下缘暗、中间一条脊线 —— 剑是两面开刃，不是单刃刀；
 *   3. **剑镡（格）要小**：中式剑镡是收在剑身根部的一小片「如意」，不是横贯的十字；
 *   4. **剑首 + 剑穗**：玉环剑首，穗子朝飞行的反方向飘 —— 这缕穗是最好认的辨识点。
 *
 * `color` 只染剑身主色（万剑游匣的彩剑靠它），剑镡/剑首/剑穗不动。
 */
function drawSwordCanvas(ctx: Ctx2D, cx: number, cy: number, color: number): void {
  const tipX = cx + 34;
  const guardX = cx + 1;
  const gripX = guardX - 10;
  const pommelX = guardX - 12.5;

  // ---- 剑穗：先画，压在剑柄之下 ----
  // 三条曲线朝 -x 拖出去，越远越淡；末端打一个结。飞行时它天然朝后飘。
  const tassel = (dy: number, len: number, w: number, alpha: number): void => {
    ctx.beginPath();
    ctx.moveTo(pommelX, cy + dy * 0.3);
    ctx.quadraticCurveTo(pommelX - len * 0.5, cy + dy * 1.6,
      pommelX - len, cy + dy * 2.6);
    ctx.strokeStyle = `rgba(178,34,34,${alpha})`;
    ctx.lineWidth = w;
    ctx.lineCap = 'round';
    ctx.stroke();
  };
  tassel(2.6, 14, 1.15, 0.8);
  tassel(0.8, 17, 0.95, 0.62);
  tassel(-2.2, 12, 0.85, 0.45);
  // 穗根的金色绳结
  ctx.beginPath();
  ctx.arc(pommelX - 1.6, cy, 1.7, 0, Math.PI * 2);
  ctx.fillStyle = css(COLORS.TEXT_GOLD, 1);
  ctx.fill();

  // ---- 剑身：双刃 + 中脊 ----
  const blade: number[][] = [
    [guardX, cy - 3.3], [cx + 16, cy - 3.0], [cx + 27, cy - 1.9],
    [tipX, cy], [cx + 27, cy + 1.9], [cx + 16, cy + 3.0], [guardX, cy + 3.3],
  ];
  ctx.beginPath();
  ctx.moveTo(blade[0][0], blade[0][1]);
  for (let i = 1; i < blade.length; i++) ctx.lineTo(blade[i][0], blade[i][1]);
  ctx.closePath();
  const bg = ctx.createLinearGradient(0, cy - 3.3, 0, cy + 3.3);
  bg.addColorStop(0, 'rgba(255,255,255,1)');      // 上刃：受光
  bg.addColorStop(0.34, css(color, 1));            // 剑身本色
  bg.addColorStop(0.52, 'rgba(214,222,226,1)');    // 中脊所在：最亮的一道
  bg.addColorStop(1, 'rgba(112,126,132,1)');       // 下刃：背光
  ctx.fillStyle = bg;
  ctx.fill();
  ctx.strokeStyle = INK; ctx.lineWidth = INK_W; ctx.lineJoin = 'round'; ctx.stroke();

  // 中脊：一条细墨线 + 一条白高光，读「两面开刃」
  line(ctx, guardX + 0.5, cy + 0.35, tipX - 3, cy + 0.35, 'rgba(58,66,70,0.5)', 0.6);
  line(ctx, guardX + 0.5, cy - 0.5, tipX - 3.5, cy - 0.5, 'rgba(255,255,255,0.95)', 0.9);
  // 剑尖冷光
  glint(ctx, tipX - 1.5, cy, 3.6, 0xffffff, 0.45);

  // 剑身根部两道云纹：中式剑常见的暗纹，也是「这不是白铁片」的细节
  for (const s of [1, -1]) {
    ctx.beginPath();
    ctx.moveTo(guardX + 3, cy + s * 1.4);
    ctx.quadraticCurveTo(guardX + 7, cy + s * 2.6, guardX + 9.5, cy + s * 1.2);
    ctx.strokeStyle = 'rgba(70,82,88,0.42)';
    ctx.lineWidth = 0.6;
    ctx.stroke();
  }

  // ---- 剑镡（格）：一小片如意，收在剑根，不外扩成十字 ----
  poly(ctx, [
    [guardX - 1.4, cy - 2.4], [guardX + 1.0, cy - 3.5], [guardX + 2.6, cy - 1.6],
    [guardX + 2.6, cy + 1.6], [guardX + 1.0, cy + 3.5], [guardX - 1.4, cy + 2.4],
  ], css(COLORS.TEXT_GOLD, 1), INK, INK_W * 0.8);
  // 如意两头的小翘角（朝剑尖方向翘）
  for (const s of [1, -1]) {
    poly(ctx, [
      [guardX + 2.2, cy + s * 1.6], [guardX + 5.0, cy + s * 3.4],
      [guardX + 3.4, cy + s * 1.2],
    ], css(COLORS.TEXT_GOLD, 0.95), null);
  }

  // ---- 剑柄：缠绳（斜向密缠） ----
  poly(ctx, [
    [gripX, cy - 1.9], [guardX - 1.6, cy - 1.9],
    [guardX - 1.6, cy + 1.9], [gripX, cy + 1.9],
  ], 'rgba(62,42,36,1)', INK, INK_W * 0.75);
  for (let i = 0; i < 5; i++) {
    const x = gripX + 0.8 + i * 1.7;
    line(ctx, x, cy - 1.7, x + 1.2, cy + 1.7, 'rgba(170,132,110,0.9)', 0.75);
  }

  // ---- 剑首：玉环（中空圆盘，汉剑常见形制） ----
  ctx.beginPath();
  ctx.arc(pommelX, cy, 2.7, 0, Math.PI * 2);
  ctx.fillStyle = css(COLORS.TEXT_GOLD, 1);
  ctx.fill();
  ctx.strokeStyle = INK; ctx.lineWidth = INK_W * 0.75; ctx.stroke();
  ctx.beginPath();
  ctx.arc(pommelX, cy, 1.1, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(28,18,8,0.85)';
  ctx.fill();
}

/**
 * 弩箭（金行神使副攻击，v1.1.16 替换原「小长枪」）。
 *
 * 为什么整支箭要「头重尾轻」：这一发是**并排双发、中间留一条刚好容下玩家的缝**，
 * 玩家靠横移躲；旧枪身杆粗、缨大，两条弹道在视觉上糊成一条粗横杠，
 * 缝就看不出来了。弩箭用细杆 + 三棱镞 + 两片窄羽，轮廓收窄，
 * 危险区不会被表现放大，同时镞的体积感比原枪尖强得多。
 */
function drawCrossbowBolt(ctx: Ctx2D, cx: number, cy: number): void {
  const tipX = cx + 33;
  const headX = cx + 14;
  const nockX = cx - 28;
  const vaneBackX = cx - 26;
  const vaneFrontX = cx - 12;

  // 速度痕：一条收窄的淡金三角，不铺光晕（光晕会把两发之间的缝糊掉）
  const tg = ctx.createLinearGradient(nockX - 12, 0, cx + 2, 0);
  tg.addColorStop(0, css(COLORS.TEXT_GOLD, 0));
  tg.addColorStop(1, css(COLORS.TEXT_GOLD, 0.28));
  ctx.beginPath();
  ctx.moveTo(nockX - 12, cy);
  ctx.lineTo(cx + 2, cy - 0.9);
  ctx.lineTo(cx + 2, cy + 0.9);
  ctx.closePath();
  ctx.fillStyle = tg;
  ctx.fill();

  // 箭杆：深木色细杆 + 上缘浅高光（细，但足够读出"一根"
  line(ctx, nockX, cy, headX + 1, cy, 'rgba(44,31,24,1)', 2.6);
  line(ctx, nockX + 2, cy - 0.9, headX - 1, cy - 0.9, 'rgba(128,98,76,0.9)', 0.7);

  // 尾羽：上下各一片**窄弧背羽**（前缘外张、后缘内凹）。
  // 用贝塞尔而不是四边形：直角尾羽在 2x 下会读成一个"奶油方块"；
  // 收窄到 ±3.4 之后整支箭才能保持"头重尾轻"的细长轮廓。
  for (const s of [1, -1]) {
    ctx.beginPath();
    ctx.moveTo(vaneFrontX + 3, cy + s * 0.4);
    ctx.quadraticCurveTo(vaneFrontX - 1, cy + s * 3.4, vaneBackX + 3, cy + s * 3.2);
    ctx.quadraticCurveTo(vaneBackX + 0.8, cy + s * 2.6, vaneBackX, cy + s * 0.8);
    ctx.closePath();
    ctx.fillStyle = 'rgba(246,238,220,0.96)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(52,38,26,0.78)';
    ctx.lineWidth = 0.7;
    ctx.lineJoin = 'round';
    ctx.stroke();
    // 羽脉一道，顺着弧背
    line(ctx, vaneBackX + 2, cy + s * 1.2, vaneFrontX + 1.4, cy + s * 2.9,
      css(COLORS.TEXT_GOLD, 0.4), 0.45);
  }

  // 尾端衔口（弩机卡槽）：金箍 + 一道凹口
  poly(ctx, [
    [nockX - 1.2, cy - 1.9], [nockX + 1.6, cy - 1.9],
    [nockX + 1.6, cy + 1.9], [nockX - 1.2, cy + 1.9],
  ], css(COLORS.TEXT_GOLD, 1), INK, 0.65);
  line(ctx, nockX - 3, cy, nockX - 0.6, cy, 'rgba(26,16,6,0.8)', 1.1);

  // 镞后箍
  poly(ctx, [
    [headX - 3, cy - 2.1], [headX - 0.4, cy - 1.9],
    [headX - 0.4, cy + 1.9], [headX - 3, cy + 2.1],
  ], css(COLORS.TEXT_GOLD, 1), INK, 0.65);

  // 三棱箭镞：窄菱形 + 金属渐变 + 中线刃口（尖端必须收成一个点）
  const head: number[][] = [
    [headX, cy - 3.6], [tipX - 9, cy - 2.6], [tipX, cy],
    [tipX - 9, cy + 2.6], [headX, cy + 3.6], [headX - 1, cy],
  ];
  const hg = ctx.createLinearGradient(0, cy - 3.6, 0, cy + 3.6);
  hg.addColorStop(0, 'rgba(126,92,22,1)');
  hg.addColorStop(0.35, css(COLORS.TEXT_GOLD, 1));
  hg.addColorStop(0.52, 'rgba(255,250,222,1)');
  hg.addColorStop(1, 'rgba(136,96,22,1)');
  poly(ctx, head, hg, INK, 0.9);
  line(ctx, headX - 0.5, cy, tipX - 1.5, cy, 'rgba(255,255,255,0.9)', 0.8);
  glint(ctx, tipX - 1, cy, 3.6, 0xfff3c4, 0.4);
}

/**
 * 敌方金行尖刺：细长菱形镖。
 * 旧版是一个 alpha 0.4 的 12px 白圆打底 —— 那才是它糊的主因，现在只留墨线 + 刃口反光。
 */
function drawSpikeCanvas(ctx: Ctx2D, cx: number, cy: number): void {
  // 收腰：最宽处在 cx+4，之后快速收到尖 —— 与弩镞（宽在根部）形成两种剪影
  const pts: number[][] = [
    [cx + 22, cy], [cx + 8, cy - 5], [cx + 2, cy - 2.4], [cx - 13, cy - 2.2],
    [cx - 15, cy], [cx - 13, cy + 2.2], [cx + 2, cy + 2.4], [cx + 8, cy + 5],
  ];
  const g = ctx.createLinearGradient(0, cy - 5, 0, cy + 5);
  g.addColorStop(0, 'rgba(255,250,222,1)');
  g.addColorStop(0.4, 'rgba(226,178,52,1)');
  g.addColorStop(1, 'rgba(120,84,14,1)');
  poly(ctx, pts, g);
  // 上棱反光（贴着上缘，读「金属条」）
  line(ctx, cx - 11, cy - 1.8, cx + 16, cy - 1.2, 'rgba(255,255,255,0.85)', 1);
  glint(ctx, cx + 19, cy, 4, 0xfff3c4, 0.4);
}

/**
 * 夏山刃：黑曜石弯刀 + 土色刃口。
 * 弯度用二次贝塞尔做，比原来「一根黑线」明确得多；刃口亮边是它唯一的辨识点。
 */
function drawEarthBladeCanvas(ctx: Ctx2D, cx: number, cy: number): void {
  const tipX = cx + 22;
  const baseX = cx - 10;

  ctx.beginPath();
  ctx.moveTo(baseX, cy - 3.2);
  ctx.quadraticCurveTo(cx + 6, cy - 8, tipX, cy - 0.4);
  ctx.quadraticCurveTo(cx + 6, cy + 4.6, baseX, cy + 3.2);
  ctx.closePath();
  const g = ctx.createLinearGradient(0, cy - 8, 0, cy + 4.6);
  g.addColorStop(0, 'rgba(64,64,66,1)');
  g.addColorStop(0.5, 'rgba(16,16,18,1)');
  g.addColorStop(1, 'rgba(108,80,60,1)');
  ctx.fillStyle = g;
  ctx.fill();
  ctx.strokeStyle = INK; ctx.lineWidth = INK_W + 0.15; ctx.lineJoin = 'round'; ctx.stroke();

  // 刃口：土色亮边（沿上弧走一段，不是整圈）
  ctx.beginPath();
  ctx.moveTo(baseX + 1.5, cy - 2.8);
  ctx.quadraticCurveTo(cx + 6, cy - 7.2, tipX - 1.5, cy - 0.6);
  ctx.strokeStyle = 'rgba(176,136,96,0.95)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  // 刀背冷线（黑刀要有第二道亮，否则整把是墨点）
  ctx.beginPath();
  ctx.moveTo(baseX + 2, cy + 2.2);
  ctx.quadraticCurveTo(cx + 6, cy + 3.9, tipX - 4, cy + 0.6);
  ctx.strokeStyle = 'rgba(120,120,124,0.55)';
  ctx.lineWidth = 0.9;
  ctx.stroke();
  glint(ctx, tipX - 1, cy - 0.4, 3.5, 0xffffff, 0.5);
}

/**
 * 掠尘听影羽扇：折扇扇面（5 根扇骨）+ 扇柄。
 * 旧版是两圈蓝圆 + 一条线，读不出「扇」；扇面有扇骨才认得出。
 */
function drawFanCanvas(ctx: Ctx2D, cx: number, cy: number): void {
  const px = cx - 10;           // 扇轴
  const R = 21;
  const half = 0.66;            // 半张角（弧度）

  ctx.beginPath();
  ctx.arc(px, cy, R, -half, half);
  ctx.arc(px, cy, 6, half, -half, true);
  ctx.closePath();
  const g = ctx.createRadialGradient(px, cy, 5, px, cy, R);
  g.addColorStop(0, 'rgba(232,248,255,1)');
  g.addColorStop(0.55, css(COLORS.INFO, 0.95));
  g.addColorStop(1, 'rgba(3,84,132,0.97)');
  ctx.fillStyle = g;
  ctx.fill();
  ctx.strokeStyle = INK; ctx.lineWidth = INK_W; ctx.lineJoin = 'round'; ctx.stroke();

  // 扇骨 5 根（首尾两根粗一点，当边骨）
  for (let i = 0; i <= 4; i++) {
    const a = -half + (2 * half * i) / 4;
    line(ctx, px + Math.cos(a) * 6.5, cy + Math.sin(a) * 6.5,
      px + Math.cos(a) * (R - 1), cy + Math.sin(a) * (R - 1),
      'rgba(240,250,255,0.85)', i === 0 || i === 4 ? 1.15 : 0.7);
  }
  // 扇轴 + 扇柄
  line(ctx, px - 8, cy, px - 1, cy, 'rgba(78,52,46,1)', 2.6);
  ctx.beginPath();
  ctx.arc(px, cy, 2.9, 0, Math.PI * 2);
  ctx.fillStyle = css(COLORS.TEXT_GOLD, 1);
  ctx.fill();
  ctx.strokeStyle = INK; ctx.lineWidth = INK_W * 0.7; ctx.stroke();
}

/** 冷羽：羽轴 + 一片侧生羽面（带羽枝刻痕）+ 开叉尾，认得出「羽毛」而不是「橄榄」 */
function drawFeatherCanvas(ctx: Ctx2D, cx: number, cy: number): void {
  const tipX = cx + 22;
  const tailX = cx - 14;

  // 羽面：上缘鼓、下缘平，末端收成尖
  const vane: number[][] = [
    [tailX, cy - 0.4], [cx - 6, cy - 6.6], [cx + 4, cy - 6.2],
    [cx + 14, cy - 3.2], [tipX, cy - 0.2], [cx + 12, cy + 2.2],
    [cx + 2, cy + 3.6], [cx - 7, cy + 4.4], [tailX, cy + 1.4],
  ];
  const g = ctx.createLinearGradient(0, cy - 6.6, 0, cy + 4.4);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.5, 'rgba(206,226,240,0.97)');
  g.addColorStop(1, 'rgba(120,150,172,0.97)');
  poly(ctx, vane, g, INK, 0.95);

  // 羽枝刻痕：从上缘斜向后划三道，读「羽」不读「叶」
  for (let i = 0; i < 3; i++) {
    const x = cx - 2 + i * 6;
    line(ctx, x, cy - 5.4 + i * 0.5, x - 4.5, cy - 0.2, 'rgba(90,104,112,0.45)', 0.6);
  }

  // 羽轴
  line(ctx, tailX, cy + 0.6, tipX - 1, cy - 0.2, 'rgba(255,255,255,0.95)', 1.4);
  // 尾端开叉：两根短羽脚
  line(ctx, tailX, cy + 0.6, tailX - 5, cy + 3.4, 'rgba(255,255,255,0.85)', 1.1);
  line(ctx, tailX, cy - 0.4, tailX - 4.5, cy - 3, 'rgba(255,255,255,0.85)', 1.1);
  glint(ctx, tipX - 0.5, cy - 0.2, 3.5, 0xffffff, 0.45);
}

/** 定身寒针：细长白针 + 四棱冰镞 + 两点冰晶，冷雾走三条细痕 */
function drawNeedleCanvas(ctx: Ctx2D, cx: number, cy: number): void {
  const tipX = cx + 26;
  const tailX = cx - 17;

  // 冷雾：三条逐渐变淡的细痕（不用一根 7px alpha 0.14 的粗线）
  for (let i = 0; i < 3; i++) {
    line(ctx, tailX - 6 + i * 5, cy, cx + 4, cy, css(COLORS.INFO, 0.1 + i * 0.05), 4.4 - i * 1.2);
  }
  // 针身
  line(ctx, tailX, cy, tipX - 7, cy, 'rgba(226,248,252,1)', 2);
  line(ctx, tailX + 2, cy - 0.7, tipX - 9, cy - 0.7, 'rgba(255,255,255,1)', 0.7);
  // 四棱冰镞：扁菱形，尖端收点
  poly(ctx, [
    [tipX, cy], [tipX - 6, cy - 2.6], [tipX - 8.5, cy], [tipX - 6, cy + 2.6],
  ], 'rgba(255,255,255,1)', 'rgba(6,78,116,0.85)', 0.8);
  // 冰晶：两枚四角星
  for (const [sx, sy] of [[tailX + 9, cy - 3.4], [tailX + 17, cy + 3]]) {
    line(ctx, sx - 2.2, sy, sx + 2.2, sy, css(COLORS.INFO, 0.85), 0.9);
    line(ctx, sx, sy - 2.2, sx, sy + 2.2, css(COLORS.INFO, 0.85), 0.9);
  }
  glint(ctx, tipX - 1, cy, 4, 0xb3e5fc, 0.45);
}

/** 青玉飞剑：叶形玉剑 + 玉格 + 玉纹 + 叶脉拖尾 */
function drawJadeCanvas(ctx: Ctx2D, cx: number, cy: number): void {
  const tipX = cx + 22;
  const baseX = cx - 11;
  const midX = cx + 4;

  for (const s of [1, -1]) {
    ctx.beginPath();
    ctx.moveTo(tipX, cy);
    ctx.quadraticCurveTo(midX, cy + s * 6.8, baseX, cy);
    ctx.closePath();
    const g = ctx.createLinearGradient(0, cy, 0, cy + s * 6.8);
    g.addColorStop(0, 'rgba(232,250,214,1)');
    g.addColorStop(1, 'rgba(150,205,138,1)');
    ctx.fillStyle = g;
    ctx.fill();
    ctx.strokeStyle = 'rgba(40,92,50,0.95)';
    ctx.lineWidth = 1.3;
    ctx.lineJoin = 'round';
    ctx.stroke();
  }
  // 中脊玉线 + 玉纹两道
  line(ctx, baseX, cy, tipX, cy, 'rgba(246,255,232,1)', 1.1);
  line(ctx, baseX + 4, cy - 2.2, baseX + 10, cy - 1.8, 'rgba(96,150,96,0.45)', 0.7);
  line(ctx, baseX + 4, cy + 2.2, baseX + 10, cy + 1.8, 'rgba(96,150,96,0.45)', 0.7);
  // 玉格
  line(ctx, baseX, cy - 6.2, baseX, cy + 6.2, 'rgba(143,214,148,1)', 2.6);
  // 叶脉拖尾
  line(ctx, cx - 24, cy, baseX - 1, cy, 'rgba(185,240,168,0.4)', 1.8);
  glint(ctx, tipX - 1.5, cy, 4, 0xffffff, 0.45);
}

/**
 * 金行神使主攻击专属：中国古剑（参考古剑实物照片器型）。
 *
 * 与玩家法术的「中式宝剑」和副攻击的「弩镞/双枪」刻意分开，抓住参考器型的四个特征：
 *   1. **如意卷云剑格（剑镡）**：向两侧大幅张开并回勾云头的宽格，不是小横条；
 *   2. **八面汉剑宽身**：上下分面钢材渐变 + 中脊亮线 + 根部错金云雷蚀刻；
 *   3. **交叉缠绳剑茎 + 圆剑首**：深褐丝绳菱形编纹包柄，尾端金环圆首；
 *   4. **朱红剑穗**：朝飞行反方向飘出，飞剑高速移动时动态感强。
 *
 * 局部朝向 +x，128×128 画布中心在 (cx, cy)，美术全长（含穗）约 84 单位。
 */
function drawAncientJianCanvas(ctx: Ctx2D, cx: number, cy: number): void {
  const tipX = cx + 42;
  const guardX = cx - 2;
  const pommelX = cx - 27;
  const inkCol = 'rgba(24,18,10,0.96)';

  // ---- 1. 剑穗（最底层，压在柄后）----
  ctx.save();
  ctx.lineCap = 'round';
  const tasselPaths: Array<[number, number, string]> = [
    [4.5, 14, 'rgba(212,52,38,0.88)'],
    [1.5, 16, 'rgba(232,82,56,0.72)'],
    [-2.8, 12, 'rgba(166,30,24,0.62)'],
  ];
  for (const [dy, len, col] of tasselPaths) {
    ctx.beginPath();
    ctx.moveTo(pommelX - 2, cy + dy * 0.2);
    ctx.bezierCurveTo(pommelX - len * 0.4, cy + dy * 1.2, pommelX - len * 0.75, cy - dy * 0.4, pommelX - len, cy + dy * 1.4);
    ctx.strokeStyle = col;
    ctx.lineWidth = 1.25;
    ctx.stroke();
  }
  ctx.restore();

  // ---- 2. 圆剑首（金铜环首 + 内孔 + 高光点）----
  ctx.beginPath(); ctx.arc(pommelX, cy, 3.7, 0, Math.PI * 2);
  const pg = ctx.createRadialGradient(pommelX - 1.2, cy - 1.4, 0.4, pommelX, cy, 3.9);
  pg.addColorStop(0, 'rgba(250,232,176,1)');
  pg.addColorStop(0.6, 'rgba(184,146,74,1)');
  pg.addColorStop(1, 'rgba(104,76,32,1)');
  ctx.fillStyle = pg; ctx.fill();
  ctx.strokeStyle = inkCol; ctx.lineWidth = 1.0; ctx.stroke();
  ctx.beginPath(); ctx.arc(pommelX, cy, 1.3, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(38,28,18,1)'; ctx.fill();
  // 穗根珠
  ctx.beginPath(); ctx.arc(pommelX - 2.4, cy, 1.4, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(214,174,96,1)'; ctx.fill();

  // ---- 3. 缠绳剑茎：菱形交叉编绳纹 ----
  const gripStart = guardX - 4.5;
  const gripEnd = pommelX + 2.2;
  const gripGrad = ctx.createLinearGradient(0, cy - 2.8, 0, cy + 2.8);
  gripGrad.addColorStop(0, '#6f5138');
  gripGrad.addColorStop(0.45, '#4a3222');
  gripGrad.addColorStop(1, '#281a11');
  poly(ctx, [
    [gripStart, cy - 2.9], [gripEnd, cy - 2.45],
    [gripEnd, cy + 2.45], [gripStart, cy + 2.9],
  ], gripGrad, inkCol, 1.0);
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(gripStart, cy - 2.6); ctx.lineTo(gripEnd, cy - 2.3);
  ctx.lineTo(gripEnd, cy + 2.3); ctx.lineTo(gripStart, cy + 2.6); ctx.closePath();
  ctx.clip();
  for (let gx = gripEnd - 2; gx <= gripStart + 3; gx += 2.6) {
    line(ctx, gx - 1.4, cy - 3, gx + 1.4, cy + 3, 'rgba(176,140,98,0.72)', 0.75);
    line(ctx, gx - 1.4, cy + 3, gx + 1.4, cy - 3, 'rgba(30,20,12,0.65)', 0.65);
  }
  ctx.restore();

  // ---- 4. 八面汉剑剑身：上下分刃面 + 中脊线 + 根部错金蚀刻 ----
  const bladeBaseX = guardX + 3;
  // 上刃面（受光冷钢）
  const upGrad = ctx.createLinearGradient(0, cy - 5.2, 0, cy);
  upGrad.addColorStop(0, 'rgba(255,254,244,1)');
  upGrad.addColorStop(0.42, 'rgba(222,235,240,1)');
  upGrad.addColorStop(1, 'rgba(134,162,174,1)');
  poly(ctx, [
    [bladeBaseX, cy - 5.2], [tipX - 12, cy - 3.5], [tipX, cy], [bladeBaseX, cy],
  ], upGrad, null, 0);
  // 下刃面（背光青钢）
  const dnGrad = ctx.createLinearGradient(0, cy, 0, cy + 5.2);
  dnGrad.addColorStop(0, 'rgba(168,192,202,1)');
  dnGrad.addColorStop(0.6, 'rgba(92,118,130,1)');
  dnGrad.addColorStop(1, 'rgba(70,90,102,1)');
  poly(ctx, [
    [bladeBaseX, cy], [tipX, cy], [tipX - 12, cy + 3.5], [bladeBaseX, cy + 5.2],
  ], dnGrad, null, 0);

  // 根部错金云雷纹带（参考古剑鞘/身錾刻卷草）
  const bandX = bladeBaseX + 1.5;
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(bandX, cy - 4.8); ctx.lineTo(bandX + 7, cy - 4.4);
  ctx.lineTo(bandX + 7, cy + 4.4); ctx.lineTo(bandX, cy + 4.8); ctx.closePath();
  ctx.fillStyle = 'rgba(198,162,86,0.42)'; ctx.fill();
  ctx.strokeStyle = 'rgba(120,88,32,0.85)'; ctx.lineWidth = 0.65; ctx.stroke();
  ctx.beginPath();
  ctx.arc(bandX + 2.6, cy - 1.8, 1.15, 0.3, Math.PI * 1.7);
  ctx.strokeStyle = 'rgba(244,222,152,0.95)'; ctx.lineWidth = 0.75; ctx.stroke();
  ctx.beginPath();
  ctx.arc(bandX + 4.4, cy + 1.8, 1.15, Math.PI, Math.PI * 2.7);
  ctx.stroke();
  ctx.restore();

  // 剑身整体外轮廓墨线 + 中脊冷光
  poly(ctx, [
    [bladeBaseX, cy - 5.2], [tipX - 12, cy - 3.5], [tipX, cy], [tipX - 12, cy + 3.5], [bladeBaseX, cy + 5.2],
  ], undefined, inkCol, 1.15);
  line(ctx, bladeBaseX + 7, cy, tipX - 2, cy, 'rgba(248,255,255,0.92)', 0.85);
  line(ctx, bladeBaseX + 7.5, cy - 4.6, tipX - 10, cy - 2.9, 'rgba(255,255,255,0.85)', 0.7);

  // ---- 5. 如意卷云大剑格（参考图特征：宽翼外张 + 云头回勾 + 卷草浮雕）----
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(guardX - 4.2, cy - 5.4);
  ctx.bezierCurveTo(guardX - 6.2, cy - 8.2, guardX - 5.2, cy - 12.2, guardX - 2.2, cy - 12.6);
  // 上云头外张尖角与回勾
  ctx.bezierCurveTo(guardX + 1.2, cy - 13.0, guardX + 4.2, cy - 15.2, guardX + 5.4, cy - 13.2);
  ctx.bezierCurveTo(guardX + 6.4, cy - 11.4, guardX + 3.8, cy - 10.2, guardX + 2.6, cy - 10.8);
  ctx.bezierCurveTo(guardX + 3.8, cy - 8.0, guardX + 4.2, cy - 6.2, guardX + 4.4, cy - 4.8);
  // 剑身穿过处底边 → 对称下半边
  ctx.lineTo(guardX + 4.4, cy + 4.8);
  ctx.bezierCurveTo(guardX + 4.2, cy + 6.2, guardX + 3.8, cy + 8.0, guardX + 2.6, cy + 10.8);
  ctx.bezierCurveTo(guardX + 3.8, cy + 10.2, guardX + 6.4, cy + 11.4, guardX + 5.4, cy + 13.2);
  ctx.bezierCurveTo(guardX + 4.2, cy + 15.2, guardX + 1.2, cy + 13.0, guardX - 2.2, cy + 12.6);
  ctx.bezierCurveTo(guardX - 5.2, cy + 12.2, guardX - 6.2, cy + 8.2, guardX - 4.2, cy + 5.4);
  ctx.closePath();
  const gg = ctx.createLinearGradient(guardX - 6, cy - 13, guardX + 6, cy + 13);
  gg.addColorStop(0, 'rgba(248,236,196,1)');
  gg.addColorStop(0.35, 'rgba(198,188,162,1)');
  gg.addColorStop(0.72, 'rgba(124,118,104,1)');
  gg.addColorStop(1, 'rgba(78,72,60,1)');
  ctx.fillStyle = gg; ctx.fill();
  ctx.strokeStyle = inkCol; ctx.lineWidth = 1.2; ctx.lineJoin = 'round'; ctx.stroke();

  // 剑格内卷云浮雕线
  ctx.beginPath();
  ctx.arc(guardX - 1.4, cy - 7.4, 2.2, -Math.PI * 0.8, Math.PI * 0.9);
  ctx.strokeStyle = 'rgba(82,64,32,0.85)'; ctx.lineWidth = 0.85; ctx.stroke();
  ctx.beginPath();
  ctx.arc(guardX - 1.4, cy + 7.4, 2.2, Math.PI * 1.1, Math.PI * 2.8);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(guardX - 1.8, cy - 7.1, 1.5, -Math.PI * 0.6, Math.PI * 0.7);
  ctx.strokeStyle = 'rgba(255,248,220,0.65)'; ctx.lineWidth = 0.55; ctx.stroke();

  // 剑格中心宝石
  ctx.beginPath(); ctx.arc(guardX + 0.4, cy, 2.5, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(226,190,96,1)'; ctx.fill();
  ctx.strokeStyle = inkCol; ctx.lineWidth = 0.8; ctx.stroke();
  const gemG = ctx.createRadialGradient(guardX - 0.4, cy - 0.6, 0.2, guardX + 0.4, cy, 1.8);
  gemG.addColorStop(0, '#fff1d8'); gemG.addColorStop(0.4, '#e84a2c'); gemG.addColorStop(1, '#7e1710');
  ctx.beginPath(); ctx.arc(guardX + 0.4, cy, 1.65, 0, Math.PI * 2);
  ctx.fillStyle = gemG; ctx.fill();
  ctx.restore();

  // 刃尖寒星微光
  glint(ctx, tipX - 2.5, cy, 5.2, 0xfff6d2, 0.42);
}

/**
 * 木行神使主攻击专属：青色符箓（替代原先用默认宝剑贴图占位）。
 *
 * 设计为飞行方向 +x 的长方形符纸：
 *   - **青碧符纸**：青绿→碧青渐变 + 深青墨边 + 内圈描金框，与木行其余绿珠一眼区分；
 *   - **朱砂云篆**：符头三勾、符胆折笔与印点、符脚扫尾全部用朱砂红绘在青纸上（高对比）；
 *   - **青焰尾迹**：纸尾后拖三缕灵火轻烟，读起来是「一张飞符」而不是一块青色方块。
 */
function drawCyanTalismanCanvas(ctx: Ctx2D, cx: number, cy: number): void {
  const x0 = cx - 17;   // 纸尾
  const x1 = cx + 16;   // 纸首
  const halfH = 8.2;

  // 青焰尾迹（画在纸后）
  ctx.save();
  ctx.lineCap = 'round';
  const trails: Array<[number, number, number]> = [
    [0, 20, 0.48], [-4.6, 15, 0.36], [4.6, 15, 0.36],
  ];
  for (const [oy, len, a] of trails) {
    const g = ctx.createLinearGradient(x0, 0, x0 - len, 0);
    g.addColorStop(0, `rgba(104,255,238,${a})`);
    g.addColorStop(1, 'rgba(52,214,205,0)');
    ctx.beginPath();
    ctx.moveTo(x0 + 1, cy + oy);
    ctx.quadraticCurveTo(x0 - len * 0.45, cy + oy - 2.4, x0 - len, cy + oy + 1.8);
    ctx.strokeStyle = g; ctx.lineWidth = 2.4; ctx.stroke();
  }
  ctx.restore();

  // 符纸外形（微弧飘动边缘）
  ctx.beginPath();
  ctx.moveTo(x0, cy - halfH + 1.2);
  ctx.quadraticCurveTo(cx, cy - halfH - 1.4, x1, cy - halfH);
  ctx.lineTo(x1 + 0.6, cy + halfH - 0.8);
  ctx.quadraticCurveTo(cx, cy + halfH + 1.0, x0 - 0.8, cy + halfH - 0.2);
  ctx.closePath();
  const paper = ctx.createLinearGradient(x0, cy - halfH, x1, cy + halfH);
  paper.addColorStop(0, '#16979b');
  paper.addColorStop(0.48, '#2fd4cd');
  paper.addColorStop(1, '#9cfaf0');
  ctx.fillStyle = paper;
  ctx.fill();
  ctx.strokeStyle = 'rgba(8,58,62,0.96)';
  ctx.lineWidth = 1.15;
  ctx.lineJoin = 'round';
  ctx.stroke();

  // 内圈描金细框
  ctx.strokeStyle = 'rgba(248,226,150,0.88)';
  ctx.lineWidth = 0.7;
  ctx.strokeRect(x0 + 2.2, cy - halfH + 2.0, (x1 - x0) - 4.4, halfH * 2 - 4.0);

  // 朱砂符纹：符头三勾 + 符胆折笔 + 印点 + 符脚扫尾
  const red = '#d62820';
  ctx.strokeStyle = red;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 1.45;
  // 符头：靠近纸首（+x）的三个小云勾
  for (const oy of [-3.8, 0, 3.8]) {
    ctx.beginPath();
    ctx.arc(x1 - 5.4, cy + oy, 1.5, Math.PI * 0.5, Math.PI * 1.9, false);
    ctx.stroke();
  }
  // 符胆：中央连贯折笔雷纹
  ctx.lineWidth = 1.35;
  ctx.beginPath();
  ctx.moveTo(x1 - 9.4, cy - 4.6);
  ctx.lineTo(cx + 0.8, cy - 4.6);
  ctx.lineTo(cx - 2.2, cy - 1.4);
  ctx.lineTo(cx + 2.4, cy - 1.4);
  ctx.lineTo(cx - 1.6, cy + 2.2);
  ctx.lineTo(cx + 1.4, cy + 2.2);
  ctx.stroke();
  // 中轴朱砂竖线与圆印点
  line(ctx, cx - 4.2, cy - 5.2, cx - 4.2, cy + 5.2, red, 1.15);
  ctx.beginPath(); ctx.arc(cx - 6.8, cy, 1.25, 0, Math.PI * 2);
  ctx.fillStyle = red; ctx.fill();
  // 符脚：尾部两道外扫撇脚
  ctx.beginPath();
  ctx.moveTo(cx - 9.5, cy - 0.8); ctx.lineTo(x0 + 1.8, cy - 4.4);
  ctx.moveTo(cx - 9.5, cy + 0.8); ctx.lineTo(x0 + 1.6, cy + 4.4);
  ctx.stroke();

  glint(ctx, x1 - 3, cy - 4, 5, 0xbffcf4, 0.32);
}

const BOLT_ART: Record<BoltArtKind, BoltArtSpec> = {
  // ---- 单帧（只依赖飞行方向）----
  sword: { size: BOLT_ART_SIZE, frames: 1, fps: 0, drawCtx: drawSwordCanvas },
  ancientJian: { size: 128, frames: 1, fps: 0, drawCtx: drawAncientJianCanvas },
  cyanTalisman: { size: 96, frames: 1, fps: 0, drawCtx: drawCyanTalismanCanvas },
  halberd: { size: BOLT_ART_SIZE, frames: 1, fps: 0, draw: drawHalberdArt },
  spike: { size: BOLT_ART_SIZE, frames: 1, fps: 0, drawCtx: drawSpikeCanvas },
  earthblade: { size: BOLT_ART_SIZE, frames: 1, fps: 0, drawCtx: drawEarthBladeCanvas },
  fan: { size: BOLT_ART_SIZE, frames: 1, fps: 0, drawCtx: drawFanCanvas },
  feather: { size: BOLT_ART_SIZE, frames: 1, fps: 0, drawCtx: drawFeatherCanvas },
  needle: { size: BOLT_ART_SIZE, frames: 1, fps: 0, drawCtx: drawNeedleCanvas },
  jade: { size: BOLT_ART_SIZE, frames: 1, fps: 0, drawCtx: drawJadeCanvas },
  crossbow: { size: BOLT_ART_SIZE, frames: 1, fps: 0, drawCtx: drawCrossbowBolt },
  // 脉动型：纹理按基准尺寸烘，运行时用 setScale 做呼吸
  flame: { size: 72, frames: 1, fps: 0, draw: drawFlameArt },
  bigice: { size: 96, frames: 1, fps: 0, draw: drawBigIceArt },
  bubble: { size: 64, frames: 1, fps: 0, draw: drawBubbleArt },
  enemywater: { size: 48, frames: 1, fps: 0, draw: drawEnemyWaterArt },
  // ---- 多帧（依赖 flightTime）----
  // 三瓣火焰：周期 = 120° / (6 rad/s) = 0.349 s
  fireball: { size: 80, frames: BOLT_ANIM_FRAMES, fps: BOLT_ANIM_FRAMES / 0.349, draw: drawFireballArt },
  // 六块岩环：周期 = 60° / (8 rad/s) = 0.131 s
  pillar: { size: 128, frames: BOLT_ANIM_FRAMES, fps: BOLT_ANIM_FRAMES / 0.131, tintByElement: true, draw: drawPillarArt },
  // 三瓣火轮：周期 = 120° / (17 rad/s) = 0.123 s
  bouncesword: { size: 64, frames: BOLT_ANIM_FRAMES, fps: BOLT_ANIM_FRAMES / 0.123, draw: drawBounceSwordArt },
  // 振翅：周期 = 2π / 26 = 0.242 s
  volley: { size: 112, frames: BOLT_ANIM_FRAMES, fps: BOLT_ANIM_FRAMES / 0.242, draw: drawVolleyArt },
  // 白镰自转：一圈 0.5 s（1300 px/s 下每转约 650 px，读得出「在转」）
  scythe: { size: 96, frames: 12, fps: 12 / 0.5, draw: drawScytheArt },
};

/**
 * 取（并首次烘焙）某个造型的全部帧纹理。
 *
 * 石柱按元素分色；默认宝剑另按 `swordColor` 分色，供万剑游匣的彩色剑身使用。
 * 未传 `swordColor` 时仍传银白主色，并继续使用预烘的默认纹理。
 */
function boltArtKeys(
  scene: Phaser.Scene, kind: BoltArtKind, element: Element, swordColor?: number,
): string[] {
  const spec = BOLT_ART[kind];
  const color = kind === 'sword'
    ? (swordColor ?? COLORS.ENEMY_RABBIT)
    : ELEMENT_COLORS[element];
  const base = kind === 'sword' && swordColor !== undefined
    ? `spell/bolt/sword/${swordColor.toString(16).padStart(6, '0')}`
    : spec.tintByElement ? `spell/bolt/${kind}/${element}` : `spell/bolt/${kind}`;
  const keys: string[] = [];
  for (let f = 0; f < spec.frames; f++) {
    const key = spec.frames === 1 ? base : `${base}/${f}`;
    const t = spec.frames === 1 ? 0 : f / spec.frames;
    keys.push(spec.drawCtx
      ? bakeCanvasTexture(scene, key, spec.size, spec.size,
        (ctx, w, h) => spec.drawCtx!(ctx, w / 2, h / 2, color, t))
      : bakeArt(scene, key, spec.size, (g, cx, cy) => spec.draw!(g, cx, cy, color, t)));
  }
  return keys;
}

/**
 * 预烘全部弹体纹理（BootScene 调用）。
 *
 * 为什么不懒烘：石柱 / 火球一次要烘 8 帧，第一次出现时会连做 8 次
 * 建画布 + 纹理上传，恰好落在战斗最激烈的那一帧。开局一次性付掉更划算。
 */
export function prewarmBoltArt(scene: Phaser.Scene): void {
  for (const kind of Object.keys(BOLT_ART) as BoltArtKind[]) {
    boltArtKeys(scene, kind, kind === 'pillar' ? 'earth' : 'none');
  }
}

export class SpellProjectile extends Phaser.Physics.Arcade.Sprite {
  public damage: number;
  public element: Element;
  public poisonDps: number;
  public poisonDuration: number;
  /** 已命中敌人集合 */
  private hitSet: Set<Phaser.GameObjects.GameObject> = new Set();
  private life = DEFAULT_LIFE;
  /**
   * 飞行光晕（烘焙软光晕纹理）。
   * 原先弹体的"发光"只是在 Graphics 里叠一个固定 alpha 的实心圆，
   * 边缘是硬切的；换成多层衰减的软光晕后，弹体能从背景里被"提"出来。
   * 放在造型层之前创建，确保渲染在弹体之下。
   */
  private aura: Phaser.GameObjects.Image;
  /** 白镰的光晕已改成冷白微光（只在首帧改一次，避免每帧 setTint） */
  private scytheAuraStyled = false;
  /** 光晕是否已按 swordColor 重染过（该字段在构造之后才由外部设置） */
  private auraRecolored = false;

  /** 造型（标记字段由外部在构造后设置，故首帧解析一次） */
  private artKind: BoltArtKind | null = null;
  private artResolved = false;
  /** 该造型的全部帧纹理 key（单帧造型长度为 1） */
  private artKeys: string[] | null = null;
  private art: Phaser.GameObjects.Image | null = null;
  /** 帧数与轮播帧率；frames = 1 时不切纹理 */
  private artFrames = 1;
  private artFps = 0;
  private artFrame = -1;
  private angle2 = 0;
  /** 飞行时间累计（用于石柱破碎） */
  private flightTime = 0;
  /** 是否已被防御手段抵消（防止同一发弹体重复结算抵消效果） */
  private canceled = false;

  // ===== 标记字段 =====
  // 原先这些字段全部通过 (this as any) 动态挂载，外部访问无法类型检查；
  // 现正式声明，按需由 GameScene / ArenaScene 设置与读取。

  /** 是否由敌方发射：决定命中玩家还是敌人 */
  public fromEnemy = false;
  /** 发射者。混战中用于避免命中自己；受击反击也用它追踪真实伤害来源 */
  public ownerEnemy: object | null = null;
  /**
   * 敌方弹体的招式名（击杀记录归因用）。
   *
   * 必须随对象携带：弹体生成后若干帧才结算，发射栈早已出栈，命中时读不到
   * 「当时是哪个事件建的弹」。由各发射事件在建弹时写死（冷羽 / 御剑 / 白镰 …）。
   */
  public enemyAttackLabel: string | null = null;
  /**
   * 伤害统计的来源分类，随弹体对象走。
   *
   * 必须随对象携带而不是在命中时读「当前上下文」：弹体在生成后若干帧才结算，
   * 那时发射栈早已出栈。默认 `spell`（五行法术），法宝特效生成的飞剑
   * （万剑游匣，见 `GameScene.triggerTreasureSpecial`）由生成方改成 `treasure`；
   * 偏转/镜像分裂出来的己方弹体回到 `spell`（见 `deflect`）。
   */
  public sourceTag: DamageSource = 'spell';
  /**
   * 明细 key / 显示名，随对象走。
   *
   * `null` = 不细分，命中时落该类「未分类」——敌方弹体与死代码通道保持 null；
   * 玩家法术弹体由 `applySpellEffect` 从 `effect.spellId/spellName` 赋值，
   * 万剑游匣用 `t.id/t.name`，化镜为刃在 `deflect` 时重写。
   */
  public sourceKey: string | null = null;
  /** 本次施法是否暴击（伤害已乘好，标记只用于飘字样式） */
  public critHit = false;
  public sourceLabel: string | null = null;

  // --- 视觉类型 ---
  public isFlame = false;
  /**
   * 火焰弹体的视觉/判定放大倍率（1 = 普通火焰弹）。
   * 火行神使的反击是「单发大弹」，没有扇形帮它占画面 —— 不放大就读不出重量差。
   */
  public flameScale = 1;
  public isBigIce = false;
  public isWaterBubble = false;
  public isEnemyWater = false;
  public isEnemyMetal = false;
  public isEarthBlade = false;
  public isWaterFan = false;
  public isBigSword = false;
  /** 金行神使主攻击专属：如意卷云剑格的中国古剑（独立于默认宝剑与方天画戟） */
  public isAncientJian = false;
  /** 神之手金行第二波的旋转白镰（造型 + 纯粹伤害标记） */
  public isScythe = false;
  /** 神之手金行的方天画戟（造型替换飞剑，伤害口径不变） */
  public isHalberd = false;
  public isWhiteLight = false;
  /** 石柱 */
  public isPillar = false;
  /** 金行神使副攻击：白色小型长枪（与主飞剑的银白大剑分开画，读得出是"一对细枪"） */
  public isMetalSpear = false;
  public isWoodTalisman = false;
  /** 定身寒针：细长冰针（原先落到默认分支被画成宝剑，与法术名不符） */
  public isIceNeedle = false;
  /** 雷羽枭的冷羽：细长羽矢（区别于弟子御剑与冰针） */
  public isFeather = false;
  /**
   * 千机飞刃：**双叶十字飞刃**。
   * 与默认的「中式宝剑」分开画，是因为它 3 秒一轮、每轮 3~10 枚齐射 ——
   * 挤在怪潮里时，细剑身会被小怪和粒子埋掉，玩家读不出「这一波飞出来几枚」。
   */
  public isVolleyBlade = false;
  /**
   * 青玉飞剑：剑灵随行发射的弹体。
   * 与默认宝剑的区别只在配色 —— 木行剑灵是青碧的，弹体若还是银白 + 金格，
   * 读起来像「绿色的鸟射出了铁剑」。
   */
  public isJadeBlade = false;
  /** 火焰漩涡弹：翻滚火球（原先是"没接绘制分支"，同样被画成宝剑） */
  public isFireballVisual = false;
  public swordColor?: number;

  // --- 命中效果 ---
  public applySlowOnHit = false;
  public slowMul?: number;
  public slowDuration?: number;
  public freezeOnHit = false;
  public freezeDuration?: number;
  /**
   * 进化（定身寒针）：命中**已处于定身状态**的目标时追加一次同额伤害。
   * 注意判定由场景在 `onHit` **之前**取 —— 这个字段只负责传递意图。
   */
  public bonusVsRooted = false;
  public applyPoisonOnHit = false;
  public poisonRatio?: number;
  public maxPierceOverride?: number;

  // --- 火球 / 漩涡 ---
  public isFireball = false;
  public vortexRange?: number;
  public vortexDuration?: number;
  public vortexDps?: number;
  /** 这一次施法是否是进化后的火焰漩涡（落地时透传给 FireVortex） */
  public vortexEvolved = false;
  public spawnVortexOnHit = false;
  public vortexSize?: number;

  // --- 石柱 ---
  public pillarBreakTime = 0;
  public pillarBreakDmg = 0;
  public pillarImpactDmg = 0;

  // --- 追踪 ---
  public playerPos?: { x: number; y: number };
  public retargetTimer = 0;

  // --- 回旋炎波（A3）---
  /** 剩余反弹次数；0 = 普通弹体（行为与既有法术完全一致） */
  public bouncesLeft = 0;
  /** 同一目标的重复命中冷却（秒）；仅 bouncesLeft > 0 时生效 */
  public rehitCooldown = 0;
  /** 视觉：旋转的三叶刀轮 */
  public isBouncingSword = false;
  /**
   * 进化（回旋炎波）：玩家触碰也能把它拍回去，且每次反弹伤害 ×1.15。
   * 未进化时这两个字段都不生效，玩家从自己法术中间穿过去不会被弹。
   */
  public bounceEvolved = false;
  /**
   * 进化（千机飞刃）：本次命中无视目标防御与五行减伤。
   * 只是「把意图带过去」——真正的减免发生在目标的 takeDamage 里。
   */
  public pierceDefense = false;
  /**
   * 首次反弹后剩余寿命（秒）。
   * `-1` = 还没反弹过（按 `life` 计时）；`>=0` = 已进入「反弹后」阶段，到 0 即销毁。
   * 每次反弹**不重置** —— 见 `BOUNCE_SWORD.postBounceLife` 的注释。
   */
  private postBounceLife = -1;
  /** 被玩家拍回的内置冷却（秒）：重叠会持续几帧，不设冷却会一帧弹好几次 */
  private playerBounceCd = 0;
  /** 出生保护（秒）：见 `BOUNCE_SWORD.playerBounceArmDelay`，出生时就压在玩家中心 */
  private playerBounceArm = 0;
  /**
   * 按目标计时的重复命中冷却。
   * 普通弹体用 `hitSet` 做**永久**去重（同一发打不到同一只第二次），
   * 但回旋炎波的整个机制就是「不同时刻重复命中」，因此两条路径必须分开。
   */
  private rehitTimers: Map<Phaser.GameObjects.GameObject, number> = new Map();

  // --- 敌方投射物对玩家的附加效果 ---
  public applyRust = false;
  public applyStun = false;
  public applyTear = false;
  public applyWeaken = false;
  public applyHealBlock = false;
  public healBlockDuration?: number;
  public applyKnockback = false;
  public knockbackDist?: number;
  public burnDps?: number;
  public burnDuration?: number;

  constructor(
    scene: Phaser.Scene, x: number, y: number, vx: number, vy: number,
    damage: number, element: Element, poisonDps = 0, poisonDuration = 0,
  ) {
    super(scene, x, y, 'proj_body');
    scene.add.existing(this);
    scene.physics.add.existing(this);

    this.damage = damage;
    this.element = element;
    this.poisonDps = poisonDps;
    this.poisonDuration = poisonDuration;
    this.angle2 = Math.atan2(vy, vx);

    this.setCircle(8, -7, -7);  // 纹理1x1，负偏移使碰撞框居中
    this.setVelocity(vx, vy);  // setVelocity必须在setCircle之后，否则会被重置
    this.setDepth(WORLD_DEPTH.PROJECTILE);

    this.aura = scene.add.image(x, y, boltAuraTexture(scene, element))
      .setDepth(WORLD_DEPTH.PROJECTILE)
      .setTint(this.swordColor ?? ELEMENT_COLORS[element])
      .setScale(this.auraScale());
  }

  /**
   * 设置圆形伤害判定半径（构造后调用）。
   *
   * 纹理是 1×1，Phaser 的 `setCircle(radius, offsetX, offsetY)` 里 offset 是
   * 相对**左上角**的，直接用 (0,0) 会把判定圈整体推到右下方 (radius - 0.5) px。
   * 这里统一按 `0.5 - radius` 回正，避免出现「判定圈和弹体错位」。
   * 另外 setCircle 会重建 body 尺寸，速度需重新写一次。
   */
  setHitRadius(radius: number): void {
    const body = this.body as Phaser.Physics.Arcade.Body;
    const vx = body.velocity.x;
    const vy = body.velocity.y;
    this.setCircle(radius, 0.5 - radius, 0.5 - radius);
    body.setVelocity(vx, vy);
  }

  /**
   * 玩家受到这发弹体伤害时的真实来源。
   *
   * 优先取仍存活的发射者当前位置：弹体接触点只代表碰撞位置，不代表敌人方向。
   * 发射者缺失 / 阵亡时退化为弹体来向，与化镜为刃的反向速度口径一致，
   * 避免高速弹体越过玩家中心后把罡气反震的方向带反。
   */
  getDamageOrigin(): { x: number; y: number } {
    const owner = this.ownerEnemy as {
      x?: number; y?: number; active?: boolean; isDead?: boolean;
    } | null;
    if (
      owner && owner.active !== false && owner.isDead !== true
      && typeof owner.x === 'number' && Number.isFinite(owner.x)
      && typeof owner.y === 'number' && Number.isFinite(owner.y)
    ) {
      return { x: owner.x, y: owner.y };
    }

    const body = this.body as Phaser.Physics.Arcade.Body | null;
    const vx = body?.velocity.x ?? 0;
    const vy = body?.velocity.y ?? 0;
    if (Math.abs(vx) > 0.001 || Math.abs(vy) > 0.001) {
      return { x: this.x - vx, y: this.y - vy };
    }
    return { x: this.x, y: this.y };
  }

  /**
   * 设为回旋炎波：可反弹 `bounces` 次，同一目标每 `rehit` 秒最多命中一次。
   *
   * 寿命单独给（默认 3 秒仍偏短，弹体还没来得及弹几次就消失了）。
   * 不设 `maxPierceOverride` 为 999 —— 反弹次数耗尽后它应当被一次命中正常消耗掉，
   * 而不是继续穿透。
   */
  setBouncing(bounces: number, rehit: number, life: number): void {
    this.bouncesLeft = Math.max(0, Math.floor(bounces));
    this.rehitCooldown = Math.max(0, rehit);
    this.life = life;
    this.isBouncingSword = true;
    // 炎波从玩家中心掷出，出生即与玩家重叠：这一段保护期内不认「玩家拍回」
    this.playerBounceArm = BOUNCE_SWORD.playerBounceArmDelay;
  }

  /**
   * 沿「目标 → 弹体」的法线反射速度。
   * 只在该方向确实"撞上去"（v·n < 0）时才翻，否则会出现
   * 「刚弹开又被翻回来」的抖动，弹体会粘在敌人身上。
   */
  private reflectOff(p: { x: number; y: number }): boolean {
    if (this.bouncesLeft <= 0) return false;
    const body = this.body as Phaser.Physics.Arcade.Body | null;
    if (!body) return false;
    let vx = body.velocity.x;
    let vy = body.velocity.y;
    let nx = this.x - p.x;
    let ny = this.y - p.y;
    const nl = Math.hypot(nx, ny);
    if (nl < 0.001) {
      // 正中重叠：直接原路返回。
      // **必须归一化** —— 反射公式 `v - 2(v·n)n` 只有在 |n| = 1 时才是纯反射。
      // 这里若直接拿 `-v` 当法线（|n| = |v| = 1100），得到的是 v × (1 − 2|v|²) ≈ −2.4e6 倍，
      // 速度会被 Arcade 夹到上限 10000 变成一道没人看得见的白光（实测 2 661 998 900 px/s）。
      const vlen = Math.hypot(vx, vy);
      if (vlen < 0.001) return false;
      nx = -vx / vlen;
      ny = -vy / vlen;
    } else {
      nx /= nl;
      ny /= nl;
    }
    const dot = vx * nx + vy * ny;
    if (dot >= 0) return false;
    vx -= 2 * dot * nx;
    vy -= 2 * dot * ny;
    body.setVelocity(vx, vy);
    this.angle2 = Math.atan2(vy, vx);
    this.bouncesLeft--;
    this.armPostBounceLife();
    this.growBounceDamage();
    // 接触点 ≈ 本体沿法线往回退 0.72 个判定半径（随 BOUNCE_SWORD.sizeMul 同步缩放）
    this.bounceBurst(this.x - nx * BOUNCE_SWORD.hitRadius * 0.72, this.y - ny * BOUNCE_SWORD.hitRadius * 0.72);
    return true;
  }

  /**
   * 进化（回旋炎波）：每次反弹（敌人 / 墙 / 被玩家拍回）伤害 ×1.15。
   *
   * 增长写在**反射**里而不是命中里：反弹是「同一发活得更久」，伤害复利是
   * 这条路径唯一的收益曲线 —— 否则玩家主动去拍它只是帮它续命，读不出正反馈。
   */
  private growBounceDamage(): void {
    if (!this.bounceEvolved) return;
    this.damage *= BOUNCE_SWORD.evolvedDamageGrowth;
  }

  /**
   * 进化（回旋炎波）：玩家碰到炎波时把它拍回去。
   *
   * 方向就是「从玩家指向弹体」的法线反射（与撞敌人同一个公式），
   * 所以贴脸时它一定是往外飞的。加 0.25 秒冷却：玩家与弹体重叠会持续几帧，
   * 不设冷却的话同一帧内能被弹三四次，反弹次数瞬间烧光。
   *
   * @returns 是否真的拍到了（false = 反弹次数已耗尽 / 正在冷却 / 本来就在往外飞）
   */
  public bounceOffPlayer(px: number, py: number): boolean {
    if (!this.bounceEvolved) return false;
    if (this.playerBounceArm > 0) return false;
    if (this.bouncesLeft <= 0 || this.playerBounceCd > 0) return false;
    if (!this.reflectOff({ x: px, y: py })) return false;
    this.playerBounceCd = 0.25;
    return true;
  }

  /**
   * 撞墙反弹。
   *
   * 边界取**当前物理世界边界**：平时是地图边界（0,0,WORLD_W,WORLD_H），
   * 天劫降临期间 `GameScene.createTribulationWalls` 会把世界边界改成以玩家为中心的
   * 800×800 封锁框 —— 于是同一个函数也负责「撞天劫封锁墙弹回」，不需要第二条判定。
   *
   * 顺便把弹体夹回界内（只在「一帧的越界量」内夹）：高速弹一帧能越过边界几十像素，
   * 不夹的话下一帧速度已朝内、判定不再成立，它就会挂在墙外飞。
   */
  private reflectOnBounds(): void {
    if (this.bouncesLeft <= 0) return;
    const body = this.body as Phaser.Physics.Arcade.Body | null;
    if (!body) return;
    const b = this.scene.physics.world.bounds;
    const m = BOUNCE_SWORD.wallMargin;
    // 超过这个量说明是边界刚刚变了（天劫墙落下/解除），不要把它硬拖回来
    const maxSnap = 40;
    let vx = body.velocity.x;
    let vy = body.velocity.y;
    let hit = false;
    if (this.x <= b.x + m) {
      if (b.x + m - this.x <= maxSnap) this.setX(b.x + m);
      if (vx < 0) { vx = -vx; hit = true; }
    } else if (this.x >= b.right - m) {
      if (this.x - (b.right - m) <= maxSnap) this.setX(b.right - m);
      if (vx > 0) { vx = -vx; hit = true; }
    }
    if (this.y <= b.y + m) {
      if (b.y + m - this.y <= maxSnap) this.setY(b.y + m);
      if (vy < 0) { vy = -vy; hit = true; }
    } else if (this.y >= b.bottom - m) {
      if (this.y - (b.bottom - m) <= maxSnap) this.setY(b.bottom - m);
      if (vy > 0) { vy = -vy; hit = true; }
    }
    if (!hit) return;
    body.setVelocity(vx, vy);
    this.angle2 = Math.atan2(vy, vx);
    this.bouncesLeft--;
    this.armPostBounceLife();
    this.growBounceDamage();
    this.bounceBurst(this.x, this.y);
  }

  /**
   * 首次反弹时启动 3 秒硬寿命（之后每次反弹都不重置）。
   * 同时把剩余的 `life` 一起压到 3 秒以内 —— 否则会出现「反弹了，但还按 4.2 秒算」，
   * 上限就不是真的上限。
   */
  private armPostBounceLife(): void {
    if (this.postBounceLife >= 0) return;
    this.postBounceLife = BOUNCE_SWORD.postBounceLife;
    this.life = Math.min(this.life, BOUNCE_SWORD.postBounceLife);
  }

  /**
   * 反弹瞬间的火星炸开。
   *
   * 回旋炎波每 0.3 秒就可能无声地改一次方向，只靠弹体转向读不出「它弹了」。
   * 这里在接触点放一圈快速扩散的余烬环 —— 它同时是「这一下反弹已消耗」的反馈。
   * 用一次性 Arc + 补间（不是每帧绘制），反弹次数上限 10，开销可以忽略。
   */
  private bounceBurst(x: number, y: number): void {
    const ring = this.scene.add
      .circle(x, y, 7, ELEMENT_COLORS.fire, 0.22)
      .setStrokeStyle(2, 0xffb74d, 0.85)
      .setDepth(WORLD_DEPTH.PROJECTILE);
    this.scene.tweens.add({
      targets: ring,
      scale: 2.6,
      alpha: 0,
      duration: 220,
      ease: 'Sine.easeOut',
      onComplete: () => ring.destroy(),
    });
  }

  update(dt: number): void {
    this.life -= dt;
    this.flightTime += dt;
    if (this.playerBounceCd > 0) this.playerBounceCd = Math.max(0, this.playerBounceCd - dt);
    if (this.playerBounceArm > 0) this.playerBounceArm = Math.max(0, this.playerBounceArm - dt);

    // 反弹后的硬寿命：撞墙反弹一开，它会在两堵墙之间一直弹，
    // 只看 `life` 会读成「无限反弹」。这条到点直接销毁（不重置、不续命）。
    if (this.postBounceLife >= 0) {
      this.postBounceLife -= dt;
      if (this.postBounceLife <= 0) {
        // 烧尽而不是凭空消失：同一圈余烬环，读作「这一发到头了」
        this.bounceBurst(this.x, this.y);
        this.destroy();
        return;
      }
    }

    // 回旋炎波：先推进重复命中冷却，再处理边界反弹
    if (this.bouncesLeft > 0) {
      if (this.rehitTimers.size > 0) {
        for (const [k, v] of this.rehitTimers) {
          const next = v - dt;
          if (next <= 0) this.rehitTimers.delete(k);
          else this.rehitTimers.set(k, next);
        }
      }
      this.reflectOnBounds();
    }

    // 木行神使符箓追踪：每0.5秒重新瞄准玩家（由GameScene设置retargetTimer和playerPos）
    if (this.isWoodTalisman && this.playerPos) {
      this.retargetTimer += dt;
      if (this.retargetTimer >= 0.5) {
        this.retargetTimer = 0;
        const px = this.playerPos!.x;
        const py = this.playerPos!.y;
        const angle = Math.atan2(py - this.y, px - this.x);
        const speed = 500;
        const body = this.body as Phaser.Physics.Arcade.Body;
        if (body) {
          body.setVelocity(Math.cos(angle) * speed, Math.sin(angle) * speed);
          this.angle2 = angle;
        }
      }
    }

    // 位置由 Arcade 物理引擎驱动（body 已启用），此处不再手动改坐标，
    // 否则 sprite 位置会领先 body 一个 physics step，导致 overlap 判定滞后一帧。

    // 石柱破碎逻辑
    if (this.isPillar && this.flightTime >= this.pillarBreakTime) {
      // 破碎：触发范围伤害事件（带发射者，结算处才知道是谁的石柱）
      this.scene.events.emit(
        'pillar-break', this.x, this.y, this.pillarBreakDmg, this.element, this.ownerEnemy,
      );
      this.destroy();
      return;
    }

    if (this.life <= 0) {
      this.destroy();
      return;
    }
    this.draw();
  }

  /**
   * 被防御手段（土墙 / 缚苍龙）抵消。
   *
   * 与「命中玩家」不同：抵消发生在弹体**当前位置**，因此带特殊结算的弹体
   * 必须在原地触发后续效果，而不是凭空消失：
   *   - 土行神使石柱 → 原地碎裂 AOE（pillar-break）
   *   - 神之手巨大冰晶 → 原地生成水行漩涡（spawn-water-vortex）
   */
  cancel(): void {
    if (this.canceled || !this.active) return;
    this.canceled = true;

    if (this.isPillar && this.pillarBreakDmg > 0) {
      this.scene.events.emit(
        'pillar-break', this.x, this.y, this.pillarBreakDmg, this.element, this.ownerEnemy,
      );
    }
    if (this.spawnVortexOnHit) {
      this.scene.events.emit('spawn-water-vortex', this.x, this.y,
        this.vortexSize ?? 250, this.vortexDuration ?? 3, this.vortexDps ?? 50);
    }

    this.destroy();
  }

  /**
   * 这发弹体能否被偏转（化镜为刃）。
   * 单独抽出来，是为了让调用方在**消费偏转冷却之前**就能判断 ——
   * 否则一发石柱会把这次偏转机会白白吃掉，而它根本不会被弹回去。
   */
  canDeflect(): boolean {
    if (!this.active || this.canceled) return false;
    if (!this.fromEnemy) return false;
    // 命中即触发落地效果（原地碎裂 / 生成漩涡）的弹体不参与偏转：语义会自相矛盾
    if (this.isPillar || this.isFireball || this.spawnVortexOnHit) return false;
    const body = this.body as Phaser.Physics.Arcade.Body | null;
    if (!body) return false;
    return body.velocity.x !== 0 || body.velocity.y !== 0;
  }

  /**
   * 偏转（化镜为刃）：把这发敌方弹体转成己方弹体，沿原速度反向飞回。
   *
   * 与 `cancel()` 的区别是**不销毁对象** —— 结算动词从「抵消」变成「反打」。
   * 三件事必须一起做，否则会出现「命中自己 / 重复命中 / 二次抵消」：
   *   1. `fromEnemy = false` + `ownerEnemy = null`（否则下一帧还会判定命中玩家）
   *   2. `hitSet.clear()`（否则飞回后敌人全在「已命中」集合里，一个都不掉血）
   *   3. `canceled` 复位 + 寿命重算（否则可能刚好到时间瞬间消失）
   *
   * @param damage 偏转后造成的伤害（取自偏转法术自身的面板，而不是敌方弹体的伤害）
   * @returns 是否成功偏转
   */
  deflect(damage: number): boolean {
    if (!this.canDeflect()) return false;

    const body = this.body as Phaser.Physics.Arcade.Body;
    const backVx = -body.velocity.x;
    const backVy = -body.velocity.y;

    this.fromEnemy = false;
    this.ownerEnemy = null;
    this.hitSet.clear();
    this.canceled = false;
    this.life = DEFAULT_LIFE;
    this.damage = damage;
    // 偏转是「化镜为刃」这个法术在打出去：伤害来源改成玩家法术，
    // 不保留敌方弹体原本的归属（否则这一发的战果既不算玩家的，也没人认领）。
    this.sourceTag = 'spell';
    // 五行也跟着改成本法术的土行：弹回去的是「化镜为刃打出的土行飞剑」，
    // 不是「敌人的金行方天画戟」。不改的话，金行弹体弹回去打金行神使会被
    // 同属性吸收（等于帮它回血），水行冰晶打水行神使同理，而伤害却是按土行
    // 算的法宝加成 —— 标签与数值两套口径。
    this.element = 'earth';
    // 光晕纹理是按五行烘焙的（金色 / 靛蓝），换元素后必须换贴图，
    // 只 setTint 改不了色相，会留下「土黄剑身 + 金属光晕」。
    this.aura.setTexture(boltAuraTexture(this.scene, 'earth'));

    // 敌方弹体自带的减益不再有意义（这些字段是「命中玩家时挂什么」，飞回去打敌人时会打到同类身上）
    this.applyPoisonOnHit = false;
    this.applySlowOnHit = false;
    this.freezeOnHit = false;
    this.poisonDps = 0;
    this.isWaterBubble = false;
    this.isEnemyWater = false;
    this.isEnemyMetal = false;
    this.isFeather = false;
    this.isWoodTalisman = false;
    this.isAncientJian = false;

    // 造型随身份一起退化：敌方专属外观（黑冰 / 水泡 / 白枪）不能跟着飞回去打敌人。
    // 原先 B 档造型在标记清空后会落到「没有任何分支」的空绘制（弹体隐形），
    // 现在统一退回默认宝剑。
    if (this.art) {
      this.art.destroy();
      this.art = null;
    }
    this.artKeys = null;
    this.artResolved = false;

    // 判定圈重建会重置速度，所以先设半径再写速度
    this.setHitRadius(14);
    body.setVelocity(backVx, backVy);
    return true;
  }

  /** 命中敌人处理，返回 true 表示已命中过或已销毁（不应再造成伤害） */
  onHit(enemy: Phaser.GameObjects.GameObject): boolean {
    // 回旋炎波走独立的去重路径：命中即反弹，不用永久 hitSet。
    // 冷却中的目标返回 true（让调用方跳过伤害），冷却结束可再次命中。
    if (this.bouncesLeft > 0) {
      const cd = this.rehitTimers.get(enemy) ?? 0;
      if (cd > 0) return true;
      this.rehitTimers.set(enemy, this.rehitCooldown);
      this.reflectOff(enemy as unknown as { x: number; y: number });
      return false;
    }

    if (this.hitSet.has(enemy)) return true;  // 已命中过，返回true阻止重复伤害
    this.hitSet.add(enemy);

    // 水行散弹：命中减速
    if (this.applySlowOnHit && (enemy as any).applySlow) {
      const slowMul = this.slowMul ?? 0.4;
      const slowDur = this.slowDuration ?? 2;
      (enemy as any).applySlow(slowMul, slowDur);
    }
    // 水行寒针：命中定身
    if (this.freezeOnHit && (enemy as any).applySlow) {
      (enemy as any).applySlow(0.01, this.freezeDuration ?? 2.5);  // 定身=极慢
    }
    // 金行符箓：命中玩家中毒
    if (this.applyPoisonOnHit && (enemy as any).applyPoison) {
      (enemy as any).applyPoison(this.poisonRatio ?? 0.03, this.poisonDuration ?? 20);
    }
    // 庚金剑气：命中敌人中毒（按 maxHp 百分比）
    if (this.poisonDps > 0 && this.poisonDps < 1 && (enemy as any).applyPoison) {
      // poisonDps < 1 表示是百分比，按敌人 maxHp 计算
      const enemyMaxHp = (enemy as any).maxHp ?? 100;
      const actualDps = enemyMaxHp * this.poisonDps;
      (enemy as any).applyPoison(actualDps, this.poisonDuration);
    }
    // 火球：命中生成漩涡
    if (this.isFireball) {
      // 身份随弹体传给漩涡：火球与漩涡是两个对象，但伤害都算「火焰漩涡」的。
      // 最后一个参数是**爆炸直伤**（面板 = damageMul × 玩家伤害 × 法宝倍率）：
      // 火球自己不做结算（`return true` 会让调用方跳过 takeDamage），
      // 落地方必须拿这个数走一遍正常的法术伤害路径，否则面板那 2.8 倍等于没写。
      this.scene.events.emit('spawn-fire-vortex', this.x, this.y,
        this.vortexRange ?? 100, this.vortexDuration ?? 4, this.vortexDps ?? 10,
        this.vortexEvolved, this.sourceKey, this.sourceLabel, this.damage);
      this.destroy();
      return true;
    }
    // 巨大冰晶：命中生成蓝色漩涡
    if (this.spawnVortexOnHit) {
      this.scene.events.emit('spawn-water-vortex', this.x, this.y,
        this.vortexSize ?? 250, this.vortexDuration ?? 3, this.vortexDps ?? 50);
      this.destroy();
      return true;
    }

    // 穿透数量：玩家金剑穿透3，神使金飞剑穿透2，定身寒针穿透999，其他1
    const maxPierce = this.maxPierceOverride ?? (this.fromEnemy ? 2 : 3);
    if (this.hitSet.size >= maxPierce) {
      this.destroy();
      return true;
    }
    return false;
  }

  /** 光晕相对弹体的尺寸（基础纹理光晕半径 30px） */
  private auraScale(): number {
    if (this.isAncientJian) return 1.15;
    if (this.isWoodTalisman) return 0.62;
    if (this.isPillar) return 1.7;
    if (this.isBigSword) return 2.4;
    // 白镰本身是环形亮刃，光晕再大就糊成一团白
    if (this.isScythe) return 0.9;
    if (this.isHalberd) return 0.95;
    // 双枪的光晕必须收得比普通弹体小得多：它默认半径 30 × 0.85 = 25 px，
    // 两团光叠在一起会把「中间那条 30 px 的安全缝」在视觉上堵死 ——
    // 玩家读到的危险区会比实际判定大一圈，这条技能的规则就被表现骗了。
    if (this.isMetalSpear) return 0.3;
    if (this.isFlame) return 1.5 * this.flameScale;
    if (this.isBigIce) return 1.4;
    if (this.isIceNeedle) return 0.7;
    if (this.isBouncingSword) return 1.15 * BOUNCE_SWORD.sizeMul;
    // 飞刃每轮 3~10 枚齐射：光晕再放大就是一片黄雾（10 枚 = 十万像素级的面），
    // 所以「显眼」交给刃体本身（三倍宽的十字轮廓 + 金心），光晕只比普通飞剑略大
    if (this.isVolleyBlade) return 1.0;
    if (this.isFireball || this.isFireballVisual) return 1.35;
    return 0.85;
  }

  /**
   * 解析造型。顺序：专属造型优先，默认宝剑兜底 —— 它代表"以上标记都不是"。
   * 标记字段由 GameScene 在构造之后设置，所以首帧解析一次即可。
   */
  private resolveArtKind(): BoltArtKind {
    if (this.isScythe) return 'scythe';
    if (this.isAncientJian) return 'ancientJian';
    if (this.isWoodTalisman) return 'cyanTalisman';
    if (this.isHalberd) return 'halberd';
    if (this.isJadeBlade) return 'jade';
    if (this.isMetalSpear) return 'crossbow';
    if (this.isIceNeedle) return 'needle';
    if (this.isWaterFan) return 'fan';
    if (this.isFeather) return 'feather';
    if (this.isEarthBlade) return 'earthblade';
    if (this.isEnemyMetal) return 'spike';
    if (this.isFlame) return 'flame';
    if (this.isBigIce) return 'bigice';
    if (this.isWaterBubble) return 'bubble';
    if (this.isEnemyWater) return 'enemywater';
    if (this.isFireballVisual) return 'fireball';
    if (this.isBouncingSword) return 'bouncesword';
    if (this.isVolleyBlade) return 'volley';
    if (this.isPillar) return 'pillar';
    return 'sword';
  }

  /** 造型基准缩放：大剑放大 3 倍，火焰按 flameScale（神使反击是单发大弹） */
  private artBaseScale(): number {
    if (this.isAncientJian) return 1.6;
    if (this.isWoodTalisman) return 1.25;
    if (this.isBigSword) return 3;
    // 方天画戟自带贯穿式长杆，3 倍会变成 288px 的巨物；2.2 倍刚好比普通弹体醒目
    if (this.isHalberd) return 2.2;
    if (this.isFlame) return this.flameScale;
    // 回旋炎波：造型与判定同步放大（BOUNCE_SWORD.sizeMul）
    if (this.isBouncingSword) return BOUNCE_SWORD.sizeMul;
    return 1;
  }

  /** 半径脉动：原先作用在圆的半径上，改纹理后等价表达为整体缩放 */
  private artPulse(): number {
    if (this.isFlame) return 1 + Math.sin(this.flightTime * 20) * 0.2;
    if (this.isWaterFan) return 1 + Math.sin(this.flightTime * 12) * 0.2;
    if (this.isWaterBubble) return 1 + Math.sin(this.flightTime * 8) * 0.15;
    if (this.isEnemyWater) return 1 + Math.sin(this.flightTime * 10) * 0.2;
    if (this.isFireballVisual) return 1 + Math.sin(this.flightTime * 18) * 0.12;
    return 1;
  }

  /** 建立造型层（偏转后身份变了要重建，见 deflect） */
  private buildArt(): void {
    this.artResolved = true;
    this.artKind = this.resolveArtKind();
    const spec = BOLT_ART[this.artKind];
    this.artKeys = boltArtKeys(this.scene, this.artKind, this.element, this.swordColor);
    this.artFrames = spec.frames;
    this.artFps = spec.fps;
    this.artFrame = -1;
    this.art = this.scene.add.image(this.x, this.y, this.artKeys[0])
      .setDepth(WORLD_DEPTH.PROJECTILE);
  }

  private draw(): void {
    // 光晕：跟随位置，轻微脉动。用纹理而非每帧画圆，省指令也更柔和。
    // swordColor 由外部在构造后设置（万剑归宗的彩色飞剑），首帧补一次染色
    if (!this.auraRecolored && this.swordColor !== undefined) {
      this.aura.setTint(this.swordColor);
      this.auraRecolored = true;
    }
    // 白镰：金行弹体的金色光晕会把新月糊成一枚金饼（截图验证过），
    // 改成冷白微光，让白色刃身自己承担「显眼」。
    if (this.isScythe && !this.scytheAuraStyled) {
      this.aura.setTint(COLORS.WHITE).setAlpha(0.3);
      this.scytheAuraStyled = true;
    }
    const pulse = 1 + Math.sin(this.flightTime * 11) * 0.08;
    this.aura.setPosition(this.x, this.y);
    this.aura.setScale(this.auraScale() * pulse);

    // ===== 造型层：共享烘焙纹理，每帧只同步位置 / 旋转 / 缩放 / 帧号 =====
    // 造型标记（isIceNeedle 等）由 GameScene 在构造之后设置，因此不能在构造里决定；
    // 首帧解析一次即可 —— 这些标记一旦设置不会中途改变（偏转除外）。
    if (!this.artResolved) this.buildArt();
    if (!this.art || !this.artKeys) return;

    if (this.artFrames > 1) {
      const f = Math.floor(this.flightTime * this.artFps) % this.artFrames;
      if (f !== this.artFrame) {
        this.artFrame = f;
        this.art.setTexture(this.artKeys[f]);
      }
    }
    this.art.setPosition(this.x, this.y);
    this.art.setRotation(this.angle2);
    this.art.setScale(this.artBaseScale() * this.artPulse());
  }

  destroy(fromScene?: boolean): void {
    this.aura.destroy();
    this.art?.destroy();
    super.destroy(fromScene);
  }
}
