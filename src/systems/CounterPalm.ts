/**
 * 罡气反震 · 白色手掌。
 *
 * 为什么不用「元素环」：罡气反震的读感是**老雷还手**，不是脚下炸开一圈。
 * 元素环（`aoe` 的通用表现）会把它读成「又一个范围法术」，而玩家需要看到
 * 的是「这一下是打回去的、朝谁打」。所以这里改成一只白色手掌沿着攻击方向
 * 飞出去，飞到掌路尽头再散 —— 方向本身就是信息。
 *
 * 时间推进用补间而不是 `update(dt)`：它是一次性的纯视觉，不参与任何逻辑结算
 * （伤害在场景里瞬时落地，见 `GameScene.damageInRect`），
 * 也不需要在暂停 / 掉帧时与游戏内时间对齐（同 `AxeSwing` / `ThornBurst`）。
 */
import Phaser from 'phaser';
import { WORLD_DEPTH } from '../utils/depth';
import { bakeArt } from '../utils/artCache';
import { COUNTER_PALM } from './SpellConstants';

/** 手掌主色：纯白（用户口径「白色手掌」） */
const PALM_WHITE = 0xffffff;
/**
 * 手掌描边色。
 *
 * 不用墨线：这只手掌是「罡气凝成」的灵体，墨线会把它读成实体道具。
 * 但纯白压在宣纸底 `#ded5c2` 上几乎没有边界，缩到 40px 就散成一团光，
 * 所以用低饱和的青灰做一圈冷边 —— 既保住白色主读，又给出剪影。
 */
const PALM_EDGE = 0x647c86;
/** 起手 / 落点的罡气光（金行偏白青，不抢五行的金色） */
const PALM_AURA = 0xd8f3f0;

/** 贴图边长：与绘制坐标系绑定，改这里要同步 `drawPalm` 里的比例 */
const ART = COUNTER_PALM.artSize;

/**
 * 画一只张开的手掌：掌心在左、五指朝右（+x）。
 *
 * 两遍绘制：先按 `edge` 画放大一号的版本，再按 `fill` 盖回本体 ——
 * 这样多块图元（掌心 + 五指）共享一圈连续外轮廓，不会出现「每根手指各自描边」
 * 的贴纸感。Graphics 逐图元不支持描边，这是最省的等价做法。
 */
function drawPalm(
  g: Phaser.GameObjects.Graphics,
  cx: number, cy: number,
  fill: number,
  edge: number | null,
  scale = 1,
  alpha = 1,
): void {
  const s = scale;
  // 掌心：竖椭圆，略靠左（手指占右侧）
  const palmX = cx - ART * 0.10 * s;
  const palmW = ART * 0.40 * s;
  const palmH = ART * 0.52 * s;
  // 五指：从掌心右缘向右伸出。
  // 指宽刻意收窄到掌宽的 1/4 以下，间距拉到接近指宽 —— 四指糊成三指时
  // 整只手会读成「连指手套」或「一朵云」，而这是唯一能一眼认出「手掌」的特征。
  const fingers: [number, number, number, number][] = [
    [0.19, -0.235, 0.31, 0.115],  // 食指（上）
    [0.25, -0.078, 0.40, 0.115],  // 中指（最长）
    [0.24, 0.078, 0.36, 0.110],   // 无名指
    [0.16, 0.225, 0.27, 0.100],   // 小指（下，最短）
  ];
  // 拇指：从掌心左下角斜向下方伸出（用偏下的横向椭圆近似）
  const thumbX = cx - ART * 0.20 * s;
  const thumbY = cy + ART * 0.26 * s;

  const pass = (color: number, grow: number): void => {
    g.fillStyle(color, alpha);
    g.fillEllipse(palmX, cy, palmW + grow, palmH + grow);
    for (const [dx, dy, w, h] of fingers) {
      g.fillEllipse(
        cx + ART * dx * s, cy + ART * dy * s,
        ART * w * s + grow, ART * h * s + grow,
      );
    }
    g.fillEllipse(thumbX, thumbY, ART * 0.40 * s + grow, ART * 0.22 * s + grow);
  };

  if (edge !== null) pass(edge, ART * 0.045 * s);
  pass(fill, 0);
}

/**
 * 烘焙手掌贴图（key 与外观绑定，同种外观只烘焙一次）。
 * @param ghost 半透明残影版（飞行拖尾用）
 */
function palmTexture(scene: Phaser.Scene, ghost: boolean): string {
  const key = ghost ? 'palm/white-ghost' : 'palm/white';
  return bakeArt(scene, key, ART, (g, cx, cy) => {
    drawPalm(g, cx, cy, PALM_WHITE, PALM_EDGE, 1, ghost ? 0.55 : 1);
    if (ghost) return;
    // 掌心罡气纹：两道极淡的弧，用来区分「掌」与「一团白光」。
    // 只用白色描线（比本体更亮会更糊），所以改成浅青。
    g.lineStyle(Math.max(1, ART * 0.022), PALM_AURA, 0.85);
    g.beginPath();
    g.arc(cx - ART * 0.12, cy, ART * 0.13, Phaser.Math.DegToRad(-120), Phaser.Math.DegToRad(120), false);
    g.strokePath();
    g.beginPath();
    g.arc(cx - ART * 0.04, cy, ART * 0.07, Phaser.Math.DegToRad(-110), Phaser.Math.DegToRad(110), false);
    g.strokePath();
  });
}

export interface CounterPalmOptions {
  /** 起点（老雷脚下） */
  x: number;
  y: number;
  /** 朝攻击者的方向（弧度） */
  angle: number;
  /** 掌路长度 = 判定矩形长度 */
  length: number;
}

/**
 * 播放一次「白掌拍出」。
 *
 * 三层同时发生，缺一层就读不出力度：
 *   1. 起手：脚下炸开一小圈罡气（说明是从身上发出的）；
 *   2. 掌路：主掌 + 一道半透明残影先后飞出，拉开速度感；
 *   3. 落点：掌到尽头时放大淡出并留下一个冲击环（说明打到了「那里」）。
 */
export function spawnCounterPalm(scene: Phaser.Scene, opts: CounterPalmOptions): void {
  const { x, y, angle, length } = opts;
  const tx = x + Math.cos(angle) * length;
  const ty = y + Math.sin(angle) * length;

  // ===== 1. 起手：脚下罡气 =====
  const burst = scene.add.circle(x, y, ART * 0.28, PALM_AURA, 0.5)
    .setStrokeStyle(2, PALM_WHITE, 0.9)
    .setDepth(WORLD_DEPTH.FX);
  scene.tweens.add({
    targets: burst,
    scale: 2.6,
    alpha: 0,
    duration: 260,
    ease: 'Cubic.Out',
    onComplete: () => burst.destroy(),
  });

  // ===== 2. 掌路：主掌 + 残影 =====
  const solid = palmTexture(scene, false);
  const ghost = palmTexture(scene, true);
  for (let i = 0; i < 2; i++) {
    const isGhost = i === 1;
    const img = scene.add.image(x, y, isGhost ? ghost : solid)
      .setDepth(isGhost ? WORLD_DEPTH.FX - 1 : WORLD_DEPTH.FX + 1)
      .setRotation(angle)
      .setAlpha(isGhost ? 0.5 : 1)
      .setScale(isGhost ? 0.82 : 0.72);
    scene.tweens.add({
      targets: img,
      x: tx, y: ty,
      // 主掌先到、残影后到：残影追不上主掌，读作掌风而不是两只手
      delay: isGhost ? 34 : 0,
      scale: isGhost ? 0.62 : 0.95,
      duration: COUNTER_PALM.flyTime * 1000,
      // `Cubic.Out` 在前 1/3 就把位移走完了，手掌会「闪现」到尽头再空等 ——
      // 换成 `Quad.Out` 让它在掌路上更久，玩家才读得清是一只手掌在飞。
      ease: isGhost ? 'Linear' : 'Quad.Out',
      onComplete: () => {
        if (!isGhost) {
          // ===== 3. 落点：冲击环 =====
          const ring = scene.add.circle(tx, ty, ART * 0.2, PALM_WHITE, 0)
            .setStrokeStyle(3, PALM_WHITE, 0.95)
            .setDepth(WORLD_DEPTH.FX);
          scene.tweens.add({
            targets: ring,
            scale: 3.2,
            alpha: 0,
            duration: 240,
            ease: 'Cubic.Out',
            onComplete: () => ring.destroy(),
          });
        }
        img.destroy();
      },
    });
  }
}
