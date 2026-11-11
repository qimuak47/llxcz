/**
 * 主角（穿越者老雷）美术。
 *
 * 为什么从 Graphics 换成 Canvas2D：
 * 人物需要**渐变**（衣袍受光）、**圆头墨线**（lineJoin/choke）和**裁剪**（发际线），
 * 而 `Graphics` 只有三角化后的平涂多边形与折线，画出来必然是"色块拼图"。
 * 这也是 v0.5 里主角跟水墨背景、矢量妖兽、发光特效并列时最刺眼的原因。
 *
 * 风格锚点（见 docs/老雷幸存者-美术缺陷复查与修改计划.md §四）：
 * 单一墨线勾边（`INK` + 1.3~1.6px）+ 石青三阶（`#2f929a / #1f6f78 / #123a41`）
 * + 一点朱砂（发带）+ 腰带金线。
 */
import Phaser from 'phaser';
import { bakeCanvasTexture } from '../utils/artCache';

/** 画布边长（显示 1:1 即 64×64；人物本体约 34×46，四周留墨线余量） */
export const PLAYER_ART_SIZE = 64;
/** 行走帧数（8 fps → 相位步进 2π*8/6） */
export const PLAYER_WALK_FRAMES = 6;
/** 待机帧数（呼吸 ±1px） */
export const PLAYER_IDLE_FRAMES = 2;

/** 脚底在画布中的 y（其余全部以此为准向上排布） */
const FEET_Y = 52;
/** 脚底相对「纹理中心」的偏移：影子 / 磁场环都按这个位置贴地 */
export const PLAYER_FOOT_OFFSET = FEET_Y - PLAYER_ART_SIZE / 2;

const TAU = Math.PI * 2;
const INK = 'rgba(26,18,8,0.82)';
const SKIN = '#f0cda6';
const SKIN_SHADE = '#d9a97c';
const HAIR = '#1b1512';
const GOLD = '#c9a227';
const VERMILION = '#b23a2e';

export interface PlayerPose {
  /** 行走摆动 -1~1（0 = 站立） */
  swing: number;
  /** 全身垂直位移（负值 = 上抬） */
  bob: number;
  /** 发带飘动相位 -1~1 */
  ribbon: number;
}

/** 圆角矩形路径（不依赖 ctx.roundRect，老 Safari 没有） */
function rr(
  ctx: CanvasRenderingContext2D,
  x: number, y: number, w: number, h: number, r: number,
): void {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

/** 一条腿：髋部在 feetY-13，靴底落在 feetY */
function drawLeg(
  ctx: CanvasRenderingContext2D,
  hipX: number, feetY: number, stride: number,
): void {
  ctx.save();
  ctx.translate(hipX + stride * 0.55, feetY - 13);
  ctx.rotate(stride * 0.05);

  rr(ctx, -2.6, -1, 5.2, 10.6, 2.4);
  ctx.fillStyle = '#22313a';
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.3;
  ctx.stroke();

  // 靴（比裤腿略宽，落在地面线上）
  rr(ctx, -3.1, 7.6, 6.2, 5.2, 2);
  ctx.fillStyle = '#6b4a30';
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

/** 一条手臂：肩在 y-24.5，长 12.6，末端是一只手 */
function drawArm(
  ctx: CanvasRenderingContext2D,
  cx: number, y: number, side: -1 | 1, swingArm: number,
): void {
  ctx.save();
  ctx.translate(cx + side * 11, y - 24.6);
  ctx.rotate(side * 0.24 - swingArm * side * 0.15);

  rr(ctx, -2.5, -1, 5, 12.2, 2.4);
  ctx.fillStyle = '#16535c';
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.3;
  ctx.stroke();

  // 袖口（米白，给深色袍身一个断点）
  ctx.fillStyle = '#d9cdb4';
  ctx.fillRect(-2.5, 8.6, 5, 1.7);

  ctx.beginPath();
  ctx.arc(0, 13.4, 2.2, 0, TAU);
  ctx.fillStyle = SKIN;
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

/**
 * 绘制主角本体（不含影子 / 光环 / 护盾）。
 * @param cx     画布中心 x
 * @param feetY  脚底所在 y
 */
export function drawPlayerBody(
  ctx: CanvasRenderingContext2D,
  cx: number, feetY: number, pose: PlayerPose,
): void {
  const { swing, bob, ribbon } = pose;
  const y = feetY + bob;

  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // 全身随步伐侧倾 ±2.6°（绕脚底旋转）。
  // 长袍把腿盖住了，只做腿摆的话在 1:1 下几乎看不出"在走"；
  // 上身侧倾 + 已有的 bob 才是肉眼能抓到的移动信号。
  ctx.translate(cx, y);
  ctx.rotate(swing * 0.045);
  ctx.translate(-cx, -y);

  // ===== 腿（先画，被袍摆压住上半）=====
  const stride = swing * 2.8;
  drawLeg(ctx, cx - 3.7, y, -stride);
  drawLeg(ctx, cx + 3.7, y, stride);

  // ===== 袍身 =====
  const shoulderY = y - 26;
  const hemY = y - 5.5;

  ctx.beginPath();
  ctx.moveTo(cx - 9.2, shoulderY);
  ctx.lineTo(cx - 10.8, hemY);
  ctx.quadraticCurveTo(cx - 11.1, hemY + 2.4, cx - 8.4, hemY + 2.6);
  ctx.lineTo(cx + 8.4, hemY + 2.6);
  ctx.quadraticCurveTo(cx + 11.1, hemY + 2.4, cx + 10.8, hemY);
  ctx.lineTo(cx + 9.2, shoulderY);
  ctx.quadraticCurveTo(cx, shoulderY - 2.8, cx - 9.2, shoulderY);
  ctx.closePath();

  const robeGrad = ctx.createLinearGradient(cx - 11, shoulderY, cx + 10, hemY);
  robeGrad.addColorStop(0, '#2f929a');
  robeGrad.addColorStop(0.42, '#1f6f78');
  robeGrad.addColorStop(1, '#123a41');
  ctx.fillStyle = robeGrad;
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // 衣褶：两道竖向暗线 + 一道左侧受光
  ctx.strokeStyle = 'rgba(8,32,36,0.30)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(cx - 4.6, shoulderY + 5);
  ctx.quadraticCurveTo(cx - 5.2, shoulderY + 12, cx - 5.6, hemY + 1.6);
  ctx.moveTo(cx + 4.4, shoulderY + 5.4);
  ctx.quadraticCurveTo(cx + 5.0, shoulderY + 12, cx + 5.4, hemY + 1.6);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(120,214,220,0.20)';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(cx - 7.8, shoulderY + 3.5);
  ctx.quadraticCurveTo(cx - 7.8, shoulderY + 11, cx - 8.2, hemY - 1);
  ctx.stroke();

  // 下摆金边
  ctx.strokeStyle = 'rgba(201,162,39,0.55)';
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.moveTo(cx - 10.2, hemY + 1.6);
  ctx.quadraticCurveTo(cx, hemY + 3.8, cx + 10.2, hemY + 1.6);
  ctx.stroke();

  // 交领：米白内襟 + 两道襟线
  ctx.beginPath();
  ctx.moveTo(cx - 5.4, shoulderY + 0.4);
  ctx.lineTo(cx, shoulderY + 7.4);
  ctx.lineTo(cx + 5.4, shoulderY + 0.4);
  ctx.closePath();
  ctx.fillStyle = '#e4d9bf';
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.1;
  ctx.stroke();

  // ===== 腰带 =====
  rr(ctx, cx - 9.9, y - 19.4, 19.8, 3.2, 1.3);
  ctx.fillStyle = GOLD;
  ctx.fill();
  ctx.strokeStyle = 'rgba(26,18,8,0.55)';
  ctx.lineWidth = 0.9;
  ctx.stroke();
  // 玉扣
  rr(ctx, cx + 4.6, y - 20.4, 3.2, 5.2, 1.4);
  ctx.fillStyle = '#7fd4c8';
  ctx.fill();
  ctx.strokeStyle = 'rgba(26,18,8,0.6)';
  ctx.stroke();

  // ===== 手臂 =====
  drawArm(ctx, cx, y, -1, swing);
  drawArm(ctx, cx, y, 1, swing);

  // ===== 脖子 =====
  ctx.beginPath();
  ctx.moveTo(cx - 2.6, y - 27.4);
  ctx.lineTo(cx + 2.6, y - 27.4);
  ctx.lineTo(cx + 2.2, y - 23.4);
  ctx.lineTo(cx - 2.2, y - 23.4);
  ctx.closePath();
  ctx.fillStyle = SKIN_SHADE;
  ctx.fill();

  // ===== 头 =====
  const headY = y - 33;
  const headRX = 7.0;
  const headRY = 7.8;
  ctx.beginPath();
  ctx.ellipse(cx, headY, headRX, headRY, 0, 0, TAU);
  const faceGrad = ctx.createLinearGradient(cx - 6, headY - 8, cx + 6, headY + 8);
  faceGrad.addColorStop(0, '#f7dab6');
  faceGrad.addColorStop(1, '#dfb184');
  ctx.fillStyle = faceGrad;
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // 头发：发际线压在眉毛之上，只盖额头。
  // 盖到眼下会变成一个"黑球"，五官全没（第一版就是这样）。
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(cx, headY, headRX, headRY, 0, 0, TAU);
  ctx.clip();
  ctx.fillStyle = HAIR;
  ctx.beginPath();
  ctx.ellipse(cx, headY - 4.0, 7.3, 5.6, 0, 0, TAU);
  ctx.fill();
  // 额前碎发：中分两缕
  for (const side of [-1, 1] as const) {
    ctx.beginPath();
    ctx.moveTo(cx + side * 6.6, headY - 2.4);
    ctx.quadraticCurveTo(cx + side * 3.0, headY + 1.4, cx + side * 0.9, headY - 0.8);
    ctx.lineTo(cx + side * 6.6, headY + 0.8);
    ctx.closePath();
    ctx.fill();
  }
  // 鬓角
  ctx.fillRect(cx - 7.2, headY - 1.4, 2.2, 6.4);
  ctx.fillRect(cx + 5.0, headY - 1.4, 2.2, 6.4);
  // 发丝高光
  ctx.strokeStyle = 'rgba(150,170,200,0.32)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(cx - 4.2, headY - 6.2);
  ctx.quadraticCurveTo(cx, headY - 8.6, cx + 3.6, headY - 6.0);
  ctx.stroke();
  ctx.restore();

  // 发髻 + 金环
  ctx.beginPath();
  ctx.ellipse(cx, headY - 10.2, 3, 3.6, 0, 0, TAU);
  ctx.fillStyle = HAIR;
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.3;
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(cx, headY - 7.6, 2.7, 1.2, 0, 0, TAU);
  ctx.strokeStyle = GOLD;
  ctx.lineWidth = 1.3;
  ctx.stroke();

  // 发带（朱砂）：两条从发髻垂向身后的飘带
  for (const side of [-1, 1] as const) {
    const bx = cx + side * 2.4;
    const by = headY - 10.6;
    const tx = bx + side * (5.4 + ribbon * 1.4);
    const ty = by - 4.6 + side * 1.4 + ribbon * side * 0.9;
    ctx.beginPath();
    ctx.moveTo(bx, by);
    ctx.quadraticCurveTo(bx + side * 4.2, by - 3.4 - ribbon * 1.2, tx, ty);
    ctx.strokeStyle = VERMILION;
    ctx.lineWidth = 2.1;
    ctx.stroke();
  }

  // 五官（小而精：两点眼 + 一点唇）
  ctx.fillStyle = 'rgba(24,16,10,0.9)';
  ctx.beginPath();
  ctx.ellipse(cx - 2.6, headY + 3.0, 1.0, 1.2, 0, 0, TAU);
  ctx.ellipse(cx + 2.6, headY + 3.0, 1.0, 1.2, 0, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = 'rgba(24,16,10,0.5)';
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  ctx.moveTo(cx - 3.6, headY + 0.7);
  ctx.lineTo(cx - 1.6, headY + 0.3);
  ctx.moveTo(cx + 3.6, headY + 0.7);
  ctx.lineTo(cx + 1.6, headY + 0.3);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(150,60,52,0.55)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(cx - 1.0, headY + 5.4);
  ctx.quadraticCurveTo(cx, headY + 6.1, cx + 1.0, headY + 5.4);
  ctx.stroke();

  ctx.restore();
}

/**
 * 取（并首次烘焙）指定帧的纹理。
 * @param frame -1 = 待机第 0 帧，-2 = 待机第 1 帧，>= 0 = 行走帧
 */
export function playerFrameTexture(scene: Phaser.Scene, frame: number): string {
  const key = frame === -1
    ? 'player/idle/0'
    : frame === -2
      ? 'player/idle/1'
      : `player/walk/${frame}`;

  return bakeCanvasTexture(scene, key, PLAYER_ART_SIZE, PLAYER_ART_SIZE, (ctx) => {
    let pose: PlayerPose;
    if (frame < 0) {
      pose = {
        swing: 0,
        bob: frame === -2 ? -1 : 0,
        ribbon: frame === -2 ? 1 : 0.15,
      };
    } else {
      const t = (frame / PLAYER_WALK_FRAMES) * TAU;
      const swing = Math.sin(t);
      pose = {
        swing,
        bob: -Math.abs(swing) * 1.1,
        // 飘带按半速摆：跟步频同相会像"机械臂"
        ribbon: Math.sin(t * 0.5 + 0.7),
      };
    }
    drawPlayerBody(ctx, PLAYER_ART_SIZE / 2, FEET_Y, pose);
  });
}

/** 脚下软投影（单独一张纹理：身体在 bob 时影子必须留在原地） */
export function playerShadowTexture(scene: Phaser.Scene): string {
  return bakeCanvasTexture(scene, 'player/shadow', 52, 24, (ctx, w, h) => {
    ctx.save();
    ctx.translate(w / 2, h / 2);
    ctx.scale(1, 0.4);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, w / 2);
    g.addColorStop(0, 'rgba(26,20,12,0.40)');
    g.addColorStop(0.5, 'rgba(26,20,12,0.20)');
    g.addColorStop(1, 'rgba(26,20,12,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, w / 2, 0, TAU);
    ctx.fill();
    ctx.restore();
  });
}

/**
 * 预热全部主角帧纹理。
 * 首帧烘焙要建 8 张画布 + 一次 GPU 上传，放在开局第一帧会掉帧；
 * 在 BootScene 里提前烘掉，进场就只剩 setTexture。
 */
export function prewarmPlayerArt(scene: Phaser.Scene): void {
  for (let i = 0; i < PLAYER_IDLE_FRAMES; i++) playerFrameTexture(scene, -1 - i);
  for (let i = 0; i < PLAYER_WALK_FRAMES; i++) playerFrameTexture(scene, i);
  playerShadowTexture(scene);
}
