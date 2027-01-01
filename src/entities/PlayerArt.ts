/**
 * 主角（穿越者老雷）美术。
 *
 * 为什么从 Graphics 换成 Canvas2D：
 * 人物需要**渐变**（衣袍受光）、**圆头墨线**（lineJoin/choke）和**裁剪**（发际线），
 * 而 `Graphics` 只有三角化后的平涂多边形与折线，画出来必然是"色块拼图"。
 * 这也是 v0.5 里主角跟水墨背景、矢量妖兽、发光特效并列时最刺眼的原因。
 *
 * 风格锚点（见 docs/老雷幸存者-美术缺陷复查与修改计划.md §四）：
 * 单一墨线勾边（`INK` + 1.3~1.6px）+ 玄黑三阶（`#3b3e46 / #1f2126 / #0c0d10`）
 * + 白色云纹点缀 + 一点朱砂（发带）+ 腰带金线。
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
  ctx.fillStyle = '#17181c';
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
  ctx.fillStyle = '#1b1d22';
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
 * 一朵祥云（白线勾边）：三个云头 + 一条托底云尾。
 *
 * 只勾边、不填色：玄黑袍身上要的是「一点白」，填实心会变成补丁。
 * 造型用「三拱一底」而不是螺旋 —— 螺旋缩到 3px 会读成数字「9」，
 * 三拱的轮廓在 1:1 下仍能认出是云。
 * `s` 是缩放，线宽按 `1/s` 反算，保证任何大小下线宽都是 1px。
 */
function drawCloud(
  ctx: CanvasRenderingContext2D,
  x: number, y: number, s: number, alpha: number,
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s, s);
  ctx.strokeStyle = `rgba(255,255,255,${alpha})`;
  ctx.lineWidth = 1 / s;
  // 三段云头各自 moveTo 起笔：不靠 arc 自动连线，否则弧与弧之间会被补上斜线，
  // 1:1 下整朵云糊成一个白疙瘩。
  const bump = (cx: number, cy: number, r: number, a0: number, a1: number): void => {
    ctx.moveTo(cx + r * Math.cos(a0), cy + r * Math.sin(a0));
    ctx.arc(cx, cy, r, a0, a1);
  };
  ctx.beginPath();
  bump(-2.1, 0.2, 1.3, 1.0 * Math.PI, 1.95 * Math.PI);      // 左云头
  bump(-0.3, -0.7, 1.7, 1.08 * Math.PI, 1.92 * Math.PI);    // 主云头
  bump(1.8, 0.1, 1.4, 1.12 * Math.PI, 2.02 * Math.PI);      // 右云头
  // 托底：从左云头外沿拖到右云头外沿，两端各留一点翘角
  ctx.moveTo(-3.4, 0.9);
  ctx.quadraticCurveTo(-0.4, 2.1, 3.2, 1.3);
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

  /** 袍身轮廓：填充 / 描边 / 云纹裁剪共用同一条路径 */
  const robePath = (): void => {
    ctx.beginPath();
    ctx.moveTo(cx - 9.2, shoulderY);
    ctx.lineTo(cx - 10.8, hemY);
    ctx.quadraticCurveTo(cx - 11.1, hemY + 2.4, cx - 8.4, hemY + 2.6);
    ctx.lineTo(cx + 8.4, hemY + 2.6);
    ctx.quadraticCurveTo(cx + 11.1, hemY + 2.4, cx + 10.8, hemY);
    ctx.lineTo(cx + 9.2, shoulderY);
    ctx.quadraticCurveTo(cx, shoulderY - 2.8, cx - 9.2, shoulderY);
    ctx.closePath();
  };
  robePath();

  const robeGrad = ctx.createLinearGradient(cx - 11, shoulderY, cx + 10, hemY);
  robeGrad.addColorStop(0, '#3b3e46');
  robeGrad.addColorStop(0.42, '#1f2126');
  robeGrad.addColorStop(1, '#0c0d10');
  ctx.fillStyle = robeGrad;
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // 衣褶：两道竖向暗线 + 一道左侧受光
  ctx.strokeStyle = 'rgba(0,0,0,0.42)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(cx - 4.6, shoulderY + 5);
  ctx.quadraticCurveTo(cx - 5.2, shoulderY + 12, cx - 5.6, hemY + 1.6);
  ctx.moveTo(cx + 4.4, shoulderY + 5.4);
  ctx.quadraticCurveTo(cx + 5.0, shoulderY + 12, cx + 5.4, hemY + 1.6);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(170,180,205,0.13)';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(cx - 7.8, shoulderY + 3.5);
  ctx.quadraticCurveTo(cx - 7.8, shoulderY + 11, cx - 8.2, hemY - 1);
  ctx.stroke();

  // 白色云纹：裁在袍身轮廓里，避免云头压到墨线上
  ctx.save();
  robePath();
  ctx.clip();
  // 只放在腰带以下、双手之间的中段：肩胸那块被交领和袖子占满，
  // 画上去只会糊成灰点（1:1 下 2px 的卷根本认不出是云）。
  drawCloud(ctx, cx, y - 11.4, 1.25, 0.9);                  // 袍摆正中：一朵祥云
  ctx.restore();

  // 下摆白边（与云纹同一套白，不再用金线抢戏）
  ctx.strokeStyle = 'rgba(255,255,255,0.34)';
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
 * 魔免护罩（巨门化暗进化）：罩在主角身上的透明淡金色「金钟罩」。
 *
 * 钟形穹顶从头顶扣到脚边，不是一圈细线：填充极淡的暖金渐变、外沿两道金线 +
 * 柔和外发光，左侧留一道弧形高光，底部钟口略微外翻。整张贴图透明底，
 * Player 只负责跟随位置做轻微呼吸缩放与透明度变化。
 */
export function playerMagicBellTexture(scene: Phaser.Scene): string {
  return bakeCanvasTexture(scene, 'player/magic-bell', 96, 112, (ctx, w, _h) => {
    const cx = w / 2;
    const topY = 16;
    const bottomY = 98;
    const lip = 36;
    ctx.save();
    ctx.translate(cx, 0);

    // 钟体路径：圆顶（不是尖锥）→ 两肩饱满外鼓 → 下摆外撇成钟口
    const bellPath = (inset: number): void => {
      const b = bottomY - inset;
      const l = lip - inset;
      ctx.beginPath();
      ctx.moveTo(-15 + inset * 0.5, topY + 7 + inset);
      // 圆顶弧
      ctx.quadraticCurveTo(0, topY - 5 + inset, 15 - inset * 0.5, topY + 7 + inset);
      // 右肩外鼓下收，再外撇到钟口
      ctx.bezierCurveTo(23 - inset * 0.6, topY + 13, 27 - inset * 0.7, 46, 27 - inset * 0.7, 66);
      ctx.quadraticCurveTo(27 - inset * 0.7, 82, l, b - 8);
      ctx.quadraticCurveTo(l + 2, b, l - 6, b);
      ctx.lineTo(-l + 6, b);
      ctx.quadraticCurveTo(-l - 2, b, -l, b - 8);
      // 左肩对称
      ctx.quadraticCurveTo(-27 + inset * 0.7, 82, -27 + inset * 0.7, 66);
      ctx.bezierCurveTo(-27 + inset * 0.7, 46, -23 + inset * 0.6, topY + 13, -15 + inset * 0.5, topY + 7 + inset);
      ctx.closePath();
    };

    // 钟体内部：上淡下浓的透明暖金，像透过琉璃看见里面的人
    const fill = ctx.createLinearGradient(0, topY, 0, bottomY);
    fill.addColorStop(0, 'rgba(255,244,200,0.10)');
    fill.addColorStop(0.38, 'rgba(255,226,140,0.16)');
    fill.addColorStop(0.8, 'rgba(255,214,110,0.24)');
    fill.addColorStop(1, 'rgba(255,232,160,0.16)');
    ctx.fillStyle = fill;
    bellPath(0);
    ctx.fill();

    // 外沿主金线 + 柔和辉光
    ctx.save();
    ctx.shadowColor = 'rgba(255,222,130,0.85)';
    ctx.shadowBlur = 9;
    ctx.strokeStyle = 'rgba(255,238,180,0.88)';
    ctx.lineWidth = 2.2;
    ctx.lineJoin = 'round';
    bellPath(1.2);
    ctx.stroke();
    ctx.restore();

    // 内沿细线（留出壁厚，读作「罩」而不是单层描边）
    ctx.strokeStyle = 'rgba(255,244,205,0.36)';
    ctx.lineWidth = 1;
    bellPath(4.2);
    ctx.stroke();

    // 钟口：两道扁椭圆弧做出外翻的唇边
    ctx.strokeStyle = 'rgba(255,238,180,0.82)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(0, bottomY, lip - 1, 7, 0, 0.04 * Math.PI, 0.96 * Math.PI);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,238,180,0.34)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.ellipse(0, bottomY - 4, lip - 8, 5.5, 0, 0.06 * Math.PI, 0.94 * Math.PI);
    ctx.stroke();

    // 左侧弧形高光 + 右肩淡反光
    const sheen = ctx.createLinearGradient(-22, 22, -14, 82);
    sheen.addColorStop(0, 'rgba(255,255,240,0.0)');
    sheen.addColorStop(0.35, 'rgba(255,255,240,0.45)');
    sheen.addColorStop(1, 'rgba(255,255,240,0.0)');
    ctx.strokeStyle = sheen;
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-13, 32);
    ctx.quadraticCurveTo(-25, 56, -28, 80);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,248,220,0.22)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(15, 32);
    ctx.quadraticCurveTo(24, 54, 26, 75);
    ctx.stroke();

    // 钟顶钮：一圈小圆环 + 一点高光
    ctx.fillStyle = 'rgba(255,232,160,0.28)';
    ctx.strokeStyle = 'rgba(255,240,190,0.85)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(0, topY - 7, 4.4, 0, TAU);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,235,0.6)';
    ctx.beginPath();
    ctx.arc(-1.2, topY - 8.2, 1.1, 0, TAU);
    ctx.fill();

    // 钟身极淡的竖向纹理，增加金属罩的质感
    ctx.strokeStyle = 'rgba(255,236,175,0.12)';
    ctx.lineWidth = 1;
    for (const rx of [-11, 0, 11]) {
      ctx.beginPath();
      ctx.moveTo(rx * 0.75, topY + 10);
      ctx.quadraticCurveTo(rx * 1.35, 56, rx * 1.65, bottomY - 8);
      ctx.stroke();
    }
    ctx.restore();
    ctx.restore();
  });
}

/**
 * 化镜为刃：透明八卦镜贴图（挂在玩家背后，低透明度显示）。
 *
 * 画法要点：
 *   - 琉璃镜面用低 alpha 径向渐变 + 对角弧光反光条，有「铜镜透光」感而不挡视野；
 *   - 外圈先天八卦三爻按正统卦形绘制（乾☰ 兑☱ 离☲ 震☳ 坤☷ 艮☶ 坎☵ 巽☴），
 *     用 `shadowBlur` 做一层克制的金色辉光；
 *   - 中心太极阴阳鱼一金一墨半透叠合，八卦镜整体在游戏内缓转。
 */
export function playerBaguaMirrorTexture(scene: Phaser.Scene): string {
  return bakeCanvasTexture(scene, 'player/bagua-mirror', 160, 160, (ctx, w, h) => {
    const cx = w / 2, cy = h / 2;
    const TAU = Math.PI * 2;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    // 外圈柔光晕
    const aura = ctx.createRadialGradient(0, 0, 48, 0, 0, 76);
    aura.addColorStop(0, 'rgba(120,232,224,0.00)');
    aura.addColorStop(0.55, 'rgba(120,232,224,0.16)');
    aura.addColorStop(0.82, 'rgba(244,212,132,0.22)');
    aura.addColorStop(1, 'rgba(244,212,132,0)');
    ctx.fillStyle = aura;
    ctx.beginPath(); ctx.arc(0, 0, 76, 0, TAU); ctx.fill();

    // 琉璃镜面底盘（通透、微泛青金）
    const glass = ctx.createRadialGradient(-12, -14, 6, 0, 0, 62);
    glass.addColorStop(0, 'rgba(220,252,248,0.10)');
    glass.addColorStop(0.55, 'rgba(128,214,214,0.08)');
    glass.addColorStop(1, 'rgba(238,206,126,0.14)');
    ctx.fillStyle = glass;
    ctx.beginPath(); ctx.arc(0, 0, 62, 0, TAU); ctx.fill();

    // 内外青铜金环 + 24 道刻纹
    ctx.shadowColor = 'rgba(255,214,118,0.75)';
    ctx.shadowBlur = 6;
    for (const [r, lw, a] of [[62, 2.2, 0.92], [56, 1.0, 0.72], [33.5, 1.1, 0.78], [29, 0.8, 0.55]] as Array<[number, number, number]>) {
      ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU);
      ctx.strokeStyle = `rgba(248,222,150,${a})`;
      ctx.lineWidth = lw;
      ctx.stroke();
    }
    ctx.shadowBlur = 0;
    ctx.strokeStyle = 'rgba(248,222,150,0.48)';
    ctx.lineWidth = 0.9;
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * TAU;
      const r0 = i % 3 === 0 ? 57.5 : 59;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * r0, Math.sin(a) * r0);
      ctx.lineTo(Math.cos(a) * 61.2, Math.sin(a) * 61.2);
      ctx.stroke();
    }

    // 八卦三爻（数组第 0 项为下爻，1=阳爻实线，0=阴爻断线）
    const trigrams: number[][] = [
      [1, 1, 1], // 乾 ☰（上）
      [1, 1, 0], // 兑 ☱（上缺）
      [1, 0, 1], // 离 ☲（中虚）
      [1, 0, 0], // 震 ☳（仰盂）
      [0, 0, 0], // 坤 ☷（下）
      [0, 0, 1], // 艮 ☶（覆碗）
      [0, 1, 0], // 坎 ☵（中满）
      [0, 1, 1], // 巽 ☴（下断）
    ];
    ctx.save();
    ctx.shadowColor = 'rgba(255,216,120,0.9)';
    ctx.shadowBlur = 4;
    trigrams.forEach((lines, i) => {
      ctx.save();
      // 每卦外朝上（远离圆心为正上方），三爻由下往上排
      const angle = (i / 8) * TAU;
      ctx.rotate(angle);
      ctx.translate(0, -44.5);
      ctx.fillStyle = 'rgba(255,232,166,0.96)';
      lines.forEach((solid, li) => {
        const y = 3.4 - li * 3.2; // 下爻 y=+3.4，中爻 y=+0.2，上爻 y=-3.0
        if (solid) {
          ctx.fillRect(-5.8, y - 0.95, 11.6, 1.9);
        } else {
          ctx.fillRect(-5.8, y - 0.95, 4.5, 1.9);
          ctx.fillRect(1.3, y - 0.95, 4.5, 1.9);
        }
      });
      ctx.restore();
    });
    ctx.restore();

    // 太极阴阳鱼（金白 + 水墨半透明）
    ctx.save();
    ctx.rotate(-0.45);
    ctx.beginPath(); ctx.arc(0, 0, 27.5, 0, TAU);
    ctx.fillStyle = 'rgba(255,243,208,0.78)';
    ctx.fill();

    ctx.beginPath();
    ctx.arc(0, 0, 27.5, -Math.PI / 2, Math.PI / 2, false);
    // S 形分界：下右 → 上右 → 左上 → 左下
    ctx.arc(0, 13.75, 13.75, Math.PI / 2, -Math.PI / 2, true);
    ctx.arc(0, -13.75, 13.75, Math.PI / 2, (Math.PI * 3) / 2, false);
    ctx.closePath();
    ctx.fillStyle = 'rgba(18,40,48,0.62)';
    ctx.fill();

    ctx.beginPath(); ctx.arc(0, -13.75, 4.1, 0, TAU);
    ctx.fillStyle = 'rgba(18,40,48,0.62)'; ctx.fill();
    ctx.beginPath(); ctx.arc(0, 13.75, 4.1, 0, TAU);
    ctx.fillStyle = 'rgba(255,243,208,0.82)'; ctx.fill();

    ctx.beginPath(); ctx.arc(0, 0, 27.5, 0, TAU);
    ctx.strokeStyle = 'rgba(250,224,156,0.88)'; ctx.lineWidth = 1.2; ctx.stroke();
    ctx.restore();

    // 镜面琉璃反光：左上弯月形高光带 + 右下弱反光，叠在卦纹上才有玻璃镜面感
    ctx.save();
    ctx.beginPath(); ctx.arc(0, 0, 61, 0, TAU); ctx.clip();
    ctx.beginPath();
    ctx.arc(0, 0, 54, Math.PI * 1.08, Math.PI * 1.46, false);
    ctx.arc(0, 0, 42, Math.PI * 1.46, Math.PI * 1.08, true);
    ctx.closePath();
    ctx.fillStyle = 'rgba(240,255,252,0.11)';
    ctx.fill();

    ctx.beginPath();
    ctx.arc(0, 0, 61, Math.PI * 1.05, Math.PI * 1.55, false);
    ctx.strokeStyle = 'rgba(255,252,228,0.65)';
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.restore();

    ctx.restore();
  });
}

/**
 * 化镜为刃就绪特效：单条阴阳鱼贴图（白鱼 / 黑鱼各一张）。
 * 烘焙时把鱼头旋到 +x（游动方向），尾尖在 -x，便于直接按轨道切线角 setRotation。
 */
export function playerTaijiFishTexture(scene: Phaser.Scene, dark: boolean): string {
  return bakeCanvasTexture(scene, dark ? 'player/taiji-fish-black' : 'player/taiji-fish-white', 96, 96, (ctx, w, h) => {
    const R = 23;
    ctx.save();
    ctx.translate(w / 2, h / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.lineJoin = 'round';

    const fishPath = () => {
      ctx.beginPath();
      // 外半圆弧：从尾尖 (0,-R) 经右侧大圆弧到鱼头底 (0,R)
      ctx.arc(0, 0, R, -Math.PI / 2, Math.PI / 2, false);
      // 鱼头外弧（凸向左下）：半圆小弧回中点 (0,0)
      ctx.arc(0, R / 2, R / 2, Math.PI / 2, Math.PI * 1.5, false);
      // 尾部 S 弧（凸向右上）：半圆小弧回到尾尖
      ctx.arc(0, -R / 2, R / 2, Math.PI / 2, -Math.PI / 2, true);
      ctx.closePath();
    };

    // 柔和外辉：白鱼暖金辉、黑鱼冷青金辉，保证在浅纸地与暗色末法地面都看得清
    ctx.shadowColor = dark ? 'rgba(120,200,215,0.55)' : 'rgba(255,222,130,0.85)';
    ctx.shadowBlur = dark ? 7 : 8;
    fishPath();
    const grad = ctx.createLinearGradient(-R, -R * 0.5, R, R);
    if (dark) {
      grad.addColorStop(0, '#2d3c4b');
      grad.addColorStop(0.5, '#141d27');
      grad.addColorStop(1, '#0b1118');
    } else {
      grad.addColorStop(0, '#ffffff');
      grad.addColorStop(0.55, '#fbf4e0');
      grad.addColorStop(1, '#edd9a6');
    }
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.shadowBlur = 0;

    // 描边：白鱼用深金边勾轮廓防融进浅底，黑鱼用浅金边勾轮廓防融进暗底
    ctx.lineWidth = 2.2;
    ctx.strokeStyle = dark ? 'rgba(244,222,162,0.92)' : 'rgba(176,132,58,0.95)';
    ctx.stroke();

    // 鱼眼（白鱼黑睛、黑鱼白睛），位于肥大头部的圆心附近
    const eyeX = R * 0.18, eyeY = R * 0.52;
    ctx.beginPath();
    ctx.arc(eyeX, eyeY, R * 0.16, 0, Math.PI * 2);
    ctx.fillStyle = dark ? '#f8efd2' : '#18232d';
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = dark ? 'rgba(40,50,60,0.8)' : 'rgba(176,132,58,0.7)';
    ctx.stroke();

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
  playerMagicBellTexture(scene);
  playerBaguaMirrorTexture(scene);
  playerTaijiFishTexture(scene, false);
  playerTaijiFishTexture(scene, true);
}
